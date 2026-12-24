/**
 * Provider-agnostic 384-dim embeddings adapter for Hybrid Inbox RAG.
 * Supports Gemini (`gemini-embedding-001`), HuggingFace (`BAAI/bge-small-en-v1.5`),
 * OpenAI (`text-embedding-3-small`), and OpenRouter (`openai/text-embedding-3-small`).
 *
 * All providers output exact 384-dim float vectors so switching providers never
 * requires a schema migration. Degrades gracefully to null (FTS-only) when unconfigured.
 */
import { recordAiUsage } from "./telemetry";

export const EMBEDDING_DIMENSIONS = 384;

export type EmbedProviderId = "gemini" | "huggingface" | "openai" | "openrouter";

type EmbedTarget = {
  provider: EmbedProviderId;
  endpoint: string;
  apiKey: string;
  model: string;
};

const DEFAULT_EMBED_ORDER: readonly EmbedProviderId[] = [
  "huggingface",
  "gemini",
  "openai",
  "openrouter",
];

function buildEmbedTarget(provider: EmbedProviderId): EmbedTarget | null {
  if (provider === "huggingface") {
    const apiKey = process.env.HUGGINGFACE_API_KEY?.trim();
    if (!apiKey) return null;
    const model = process.env.AI_EMBED_MODEL?.trim() || "BAAI/bge-small-en-v1.5";
    return {
      provider,
      endpoint: `https://router.huggingface.co/hf-inference/models/${encodeURIComponent(model).replaceAll("%2F", "/")}/pipeline/feature-extraction`,
      apiKey,
      model,
    };
  }
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      provider,
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/embeddings",
      apiKey,
      model: process.env.AI_EMBED_MODEL?.trim() || "gemini-embedding-001",
    };
  }
  if (provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      provider,
      endpoint: "https://api.openai.com/v1/embeddings",
      apiKey,
      model: process.env.AI_EMBED_MODEL?.trim() || "text-embedding-3-small",
    };
  }
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    provider: "openrouter",
    endpoint: "https://openrouter.ai/api/v1/embeddings",
    apiKey,
    model: process.env.AI_EMBED_MODEL?.trim() || "openai/text-embedding-3-small",
  };
}

export function resolveEmbeddingChain(): EmbedTarget[] {
  const override = process.env.AI_EMBED_PROVIDER?.trim().toLowerCase();
  if (override === "disabled" || override === "none") return [];

  const order: EmbedProviderId[] = override && DEFAULT_EMBED_ORDER.includes(override as EmbedProviderId)
    ? [override as EmbedProviderId, ...DEFAULT_EMBED_ORDER.filter((p) => p !== override)]
    : [...DEFAULT_EMBED_ORDER];

  const targets: EmbedTarget[] = [];
  for (const id of order) {
    const target = buildEmbedTarget(id);
    if (target) targets.push(target);
  }
  return targets;
}

export function isEmbeddingsConfigured(): boolean {
  return resolveEmbeddingChain().length > 0;
}

function normalizeVector(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  // HuggingFace may nest [[...]] for single input; unwrap if needed
  const arr = Array.isArray(raw[0]) ? (raw[0] as unknown[]) : raw;
  if (arr.length !== EMBEDDING_DIMENSIONS) return null;
  const nums: number[] = [];
  for (const val of arr) {
    if (typeof val !== "number" || !Number.isFinite(val)) return null;
    nums.push(val);
  }
  return nums;
}

async function callSingleEmbedder(
  target: EmbedTarget,
  texts: string[],
): Promise<{ vectors: number[][]; promptTokens: number } | null> {
  const isHf = target.provider === "huggingface";
  const body = isHf
    ? { inputs: texts }
    : { model: target.model, input: texts, dimensions: EMBEDDING_DIMENSIONS };

  const res = await fetch(target.endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${target.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) return null;
  const payload: unknown = await res.json();

  if (isHf) {
    if (!Array.isArray(payload)) return null;
    const rawList = texts.length === 1 && typeof payload[0] === "number" ? [payload] : payload;
    const vectors = rawList.map(normalizeVector).filter((v): v is number[] => v !== null);
    return vectors.length === texts.length ? { vectors, promptTokens: 0 } : null;
  }

  const data = (payload as {
    data?: Array<{ embedding?: unknown; index?: number }>;
    usage?: { prompt_tokens?: number };
  });
  if (!Array.isArray(data.data) || data.data.length !== texts.length) return null;
  const sorted = [...data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const vectors = sorted
    .map((item) => normalizeVector(item.embedding))
    .filter((v): v is number[] => v !== null);
  if (vectors.length !== texts.length) return null;

  return {
    vectors,
    promptTokens: data.usage?.prompt_tokens ?? 0,
  };
}

/** Embeds a bounded batch of texts with automatic provider failover. Returns null if unavailable. */
export async function embedTexts(
  texts: string[],
  opts?: { tenantId?: string | null; feature?: string },
): Promise<number[][] | null> {
  const cleaned = texts.map((t) => t.trim().slice(0, 4000));
  if (cleaned.length === 0) return [];
  const chain = resolveEmbeddingChain();
  if (chain.length === 0) return null;

  for (let idx = 0; idx < chain.length; idx += 1) {
    const target = chain[idx]!;
    const startedAt = Date.now();
    try {
      const result = await callSingleEmbedder(target, cleaned);
      if (result) {
        recordAiUsage({
          userId: opts?.tenantId ?? null,
          feature: opts?.feature ?? "embeddings",
          provider: target.provider,
          model: target.model,
          taskTier: "embed",
          promptTokens: result.promptTokens,
          completionTokens: 0,
          latencyMs: Date.now() - startedAt,
          usedFallback: idx > 0,
          status: "ok",
        });
        return result.vectors;
      }
      recordAiUsage({
        userId: opts?.tenantId ?? null,
        feature: opts?.feature ?? "embeddings",
        provider: target.provider,
        model: target.model,
        taskTier: "embed",
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Date.now() - startedAt,
        usedFallback: idx > 0,
        status: "error",
      });
    } catch {
      recordAiUsage({
        userId: opts?.tenantId ?? null,
        feature: opts?.feature ?? "embeddings",
        provider: target.provider,
        model: target.model,
        taskTier: "embed",
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Date.now() - startedAt,
        usedFallback: idx > 0,
        status: "timeout",
      });
    }
  }
  return null;
}

export async function embedSingleText(
  text: string,
  opts?: { tenantId?: string | null; feature?: string },
): Promise<number[] | null> {
  const result = await embedTexts([text], opts);
  return result?.[0] ?? null;
}
