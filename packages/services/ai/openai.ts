/**
 * High-level chat completion entrypoint backed by the provider-agnostic router.
 * Preserves all existing exports (`isOpenAiConfigured`, `getOpenAiModel`,
 * `getOpenAiApiKey`, `getOpenAiEndpoint`, `createChatCompletion`) for full compatibility.
 */
import { fetchOpenAi } from "./openai-fetch";
import {
  executeWithProviderFallback,
  isAnyAiProviderConfigured,
  ProviderRequestError,
  resolveProviderChain,
  shouldFailoverStatus,
  type AiCallMeta,
} from "./providers";

const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 60_000;

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatCompletionOptions = AiCallMeta & {
  temperature?: number;
  jsonObject?: boolean;
};

export function isOpenAiConfigured() {
  return isAnyAiProviderConfigured();
}

export function getOpenAiModel() {
  const first = resolveProviderChain("smart")[0];
  return first?.model ?? process.env.OPENAI_MODEL?.trim() ?? DEFAULT_MODEL;
}

export function getOpenAiApiKey() {
  return resolveProviderChain("smart")[0]?.apiKey ?? null;
}

export function getOpenAiEndpoint() {
  return resolveProviderChain("smart")[0]?.endpoint ?? "https://api.openai.com/v1/chat/completions";
}

export async function createChatCompletion(
  messages: ChatMessage[],
  opts?: ChatCompletionOptions,
) {
  const task = opts?.task ?? (opts?.jsonObject ? "json" : "smart");

  return executeWithProviderFallback<string>(
    {
      task,
      tenantId: opts?.tenantId ?? null,
      feature: opts?.feature ?? "chat_completion",
    },
    async (target) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

      try {
        const response = await fetchOpenAi(
          target.endpoint,
          {
            method: "POST",
            headers: target.headers,
            body: JSON.stringify({
              model: target.model,
              messages,
              temperature: opts?.temperature ?? 0.2,
              ...(opts?.jsonObject ? { response_format: { type: "json_object" } } : {}),
            }),
            signal: controller.signal,
          },
          { label: `${target.provider}.chat.completions`, maxAttempts: 2 },
        );

        const payload = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          choices?: Array<{ message?: { content?: string | null } }>;
        };

        if (!response.ok) {
          throw new ProviderRequestError(
            payload.error?.message?.trim() || "AI request failed. Try again shortly.",
            response.status,
            shouldFailoverStatus(response.status),
          );
        }

        const content = payload.choices?.[0]?.message?.content?.trim();
        if (!content) {
          throw new ProviderRequestError("AI returned an empty response.", 502, true);
        }

        return {
          value: content,
          usage: {
            promptTokens: payload.usage?.prompt_tokens ?? 0,
            completionTokens: payload.usage?.completion_tokens ?? 0,
          },
        };
      } finally {
        clearTimeout(timeout);
      }
    },
  );
}
