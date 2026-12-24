/**
 * Provider-agnostic AI router for OpenAI-compatible Chat Completions APIs.
 * Supports OpenAI, OpenRouter, Groq, Gemini, HuggingFace Inference Router,
 * and a validated custom endpoint (e.g. Ollama / vLLM).
 *
 * Strictly backward-compatible with OPENAI_API_KEY / OPENROUTER_API_KEY / OPENAI_MODEL.
 */
import { ServiceError } from "../errors";
import { recordAiUsage, type AiUsageStatus } from "./telemetry";

export type AiProviderId =
  | "openai"
  | "openrouter"
  | "groq"
  | "gemini"
  | "huggingface"
  | "custom";

export type AiTaskTier = "fast" | "smart" | "creative" | "json";

export type AiProviderTarget = {
  provider: AiProviderId;
  endpoint: string;
  apiKey: string;
  model: string;
  headers: Record<string, string>;
};

export type AiCallMeta = {
  task?: AiTaskTier;
  tenantId?: string | null;
  feature?: string;
};

export type AiUsageCounts = {
  promptTokens: number;
  completionTokens: number;
};

const DEFAULT_PROVIDER_ORDER: readonly AiProviderId[] = [
  "openai",
  "openrouter",
  "groq",
  "gemini",
  "huggingface",
  "custom",
];

const LOCAL_CUSTOM_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * SSRF-safe validation for AI_CUSTOM_BASE_URL.
 * Allows https:// anywhere or http:// strictly on loopback hosts (local Ollama/vLLM).
 */
export function normalizeCustomEndpoint(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" && LOCAL_CUSTOM_HOSTS.has(parsed.hostname.toLowerCase());
  if (!isHttps && !isLocalHttp) return null;

  let pathEnd = parsed.pathname.length;
  while (pathEnd > 0 && parsed.pathname[pathEnd - 1] === "/") {
    pathEnd -= 1;
  }
  const cleanPath = parsed.pathname.slice(0, pathEnd);
  const finalPath = cleanPath.endsWith("/chat/completions")
    ? cleanPath
    : `${cleanPath || "/v1"}/chat/completions`;
  return `${parsed.origin}${finalPath}`;
}

function readTierModelOverride(task: AiTaskTier): string | undefined {
  if (task === "fast") return process.env.AI_FAST_MODEL?.trim() || undefined;
  if (task === "creative") return process.env.AI_CREATIVE_MODEL?.trim() || undefined;
  if (task === "smart" || task === "json") return process.env.AI_SMART_MODEL?.trim() || undefined;
  return undefined;
}

type StandardProviderId = Exclude<AiProviderId, "custom">;

type ProviderSpec = {
  endpoint: string;
  apiKeyEnv: string;
  modelEnv?: string;
  defaultModel: (task: AiTaskTier) => string;
  extraHeaders?: () => Record<string, string>;
};

const PROVIDER_SPECS: Record<StandardProviderId, ProviderSpec> = {
  openai: {
    endpoint: "https://api.openai.com/v1/chat/completions",
    apiKeyEnv: "OPENAI_API_KEY",
    defaultModel: () => "gpt-4o-mini",
  },
  openrouter: {
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    apiKeyEnv: "OPENROUTER_API_KEY",
    defaultModel: () => "openai/gpt-4o-mini",
    extraHeaders: () => ({
      "HTTP-Referer": process.env.CLIENT_URL || "https://mailos.mrmadhukar.in",
      "X-Title": "MailOS",
    }),
  },
  groq: {
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    apiKeyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    defaultModel: (task) => (task === "fast" ? "llama-3.1-8b-instant" : "llama-3.3-70b-versatile"),
  },
  gemini: {
    endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    apiKeyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    defaultModel: () => "gemini-3.5-flash-lite",
  },
  huggingface: {
    endpoint: "https://router.huggingface.co/v1/chat/completions",
    apiKeyEnv: "HUGGINGFACE_API_KEY",
    modelEnv: "HUGGINGFACE_MODEL",
    defaultModel: () => "Qwen/Qwen2.5-7B-Instruct",
  },
};

function createJsonHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

function buildCustomTarget(): AiProviderTarget | null {
  const endpoint = normalizeCustomEndpoint(process.env.AI_CUSTOM_BASE_URL);
  const model = process.env.AI_CUSTOM_MODEL?.trim();
  if (!endpoint || !model) return null;
  const apiKey = process.env.AI_CUSTOM_API_KEY?.trim() || "local";
  return {
    provider: "custom",
    endpoint,
    apiKey,
    model,
    headers: createJsonHeaders(apiKey),
  };
}

function buildTarget(provider: AiProviderId, task: AiTaskTier): AiProviderTarget | null {
  if (provider === "custom") return buildCustomTarget();

  const spec = PROVIDER_SPECS[provider];
  const apiKey = process.env[spec.apiKeyEnv]?.trim();
  if (!apiKey) return null;

  const tierOverride = readTierModelOverride(task);
  const modelOverride = spec.modelEnv
    ? process.env[spec.modelEnv]?.trim()
    : process.env.OPENAI_MODEL?.trim();

  return {
    provider,
    endpoint: spec.endpoint,
    apiKey,
    model: modelOverride || tierOverride || spec.defaultModel(task),
    headers: createJsonHeaders(apiKey, spec.extraHeaders?.()),
  };
}

function parseProviderOrder(): AiProviderId[] {
  const raw = process.env.AI_PROVIDER_ORDER?.trim();
  if (!raw) return [...DEFAULT_PROVIDER_ORDER];

  const valid = new Set<string>(DEFAULT_PROVIDER_ORDER);
  const parsed = raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item): item is AiProviderId => valid.has(item));

  // Deduplicate while preserving configured order
  return Array.from(new Set(parsed.length > 0 ? parsed : DEFAULT_PROVIDER_ORDER));
}

export function resolveProviderChain(task: AiTaskTier = "smart"): AiProviderTarget[] {
  const chain: AiProviderTarget[] = [];
  for (const id of parseProviderOrder()) {
    const target = buildTarget(id, task);
    if (target) chain.push(target);
  }
  return chain;
}

export function getConfiguredProviderIds(): AiProviderId[] {
  return resolveProviderChain("smart").map((t) => t.provider);
}

export function isAnyAiProviderConfigured(): boolean {
  return resolveProviderChain("smart").length > 0;
}

export class ProviderRequestError extends Error {
  readonly statusCode: number;
  readonly retryNextProvider: boolean;

  constructor(message: string, statusCode: number, retryNextProvider: boolean) {
    super(message);
    this.name = "ProviderRequestError";
    this.statusCode = statusCode;
    this.retryNextProvider = retryNextProvider;
  }
}

export function shouldFailoverStatus(status: number): boolean {
  // Never fail over on 400 (bad request payload) — it will fail on every provider.
  return status === 401 || status === 402 || status === 404 || status === 408 || status === 429 || status >= 500;
}

function classifyErrorStatus(error: unknown): AiUsageStatus {
  if (error instanceof Error && error.name === "AbortError") return "timeout";
  if (error instanceof ServiceError && /timed out/i.test(error.message)) return "timeout";
  return "error";
}

function canFailoverError(error: unknown): boolean {
  if (error instanceof ProviderRequestError) return error.retryNextProvider;
  if (error instanceof ServiceError && error.code === "PRECONDITION_FAILED") return false;
  return true;
}

/**
 * Shared provider failover runner used by both single-turn chat completions
 * and streaming tool loops. Records privacy-safe telemetry automatically.
 */
export async function executeWithProviderFallback<T>(
  meta: AiCallMeta,
  execute: (target: AiProviderTarget) => Promise<{ value: T; usage?: AiUsageCounts }>,
): Promise<T> {
  const task: AiTaskTier = meta.task ?? "smart";
  const feature = meta.feature ?? "chat_completion";
  const chain = resolveProviderChain(task);

  if (chain.length === 0) {
    throw new ServiceError(
      "PRECONDITION_FAILED",
      "AI is not configured. Set OPENAI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, or HUGGINGFACE_API_KEY.",
    );
  }

  let lastError: unknown;
  for (let idx = 0; idx < chain.length; idx += 1) {
    const target = chain[idx]!;
    const usedFallback = idx > 0;
    const startedAt = Date.now();

    try {
      const outcome = await execute(target);
      recordAiUsage({
        userId: meta.tenantId ?? null,
        feature,
        provider: target.provider,
        model: target.model,
        taskTier: task,
        promptTokens: outcome.usage?.promptTokens ?? 0,
        completionTokens: outcome.usage?.completionTokens ?? 0,
        latencyMs: Date.now() - startedAt,
        usedFallback,
        status: "ok",
      });
      return outcome.value;
    } catch (error) {
      lastError = error;
      recordAiUsage({
        userId: meta.tenantId ?? null,
        feature,
        provider: target.provider,
        model: target.model,
        taskTier: task,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Date.now() - startedAt,
        usedFallback,
        status: classifyErrorStatus(error),
      });

      if (!canFailoverError(error) || idx === chain.length - 1) {
        break;
      }
    }
  }

  if (lastError instanceof ServiceError) throw lastError;
  if (lastError instanceof ProviderRequestError) {
    throw new ServiceError("INTERNAL", lastError.message);
  }
  if (lastError instanceof Error && lastError.name === "AbortError") {
    throw new ServiceError("INTERNAL", "AI request timed out.");
  }
  throw new ServiceError("INTERNAL", "AI request failed. Try again shortly.");
}
