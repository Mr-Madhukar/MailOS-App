/**
 * Privacy-safe AI usage telemetry registry & cost estimation.
 * No database imports — API bootstrap registers the Postgres recorder via
 * `registerAiUsageRecorder`, keeping unit tests completely offline & decoupled.
 */

export type AiUsageStatus = "ok" | "error" | "timeout";

export type AiUsageEvent = {
  userId?: string | null;
  feature: string;
  provider: string;
  model: string;
  taskTier: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCostUsd: number | null;
  usedFallback: boolean;
  status: AiUsageStatus;
};

export type AiUsageRecorder = (event: AiUsageEvent) => Promise<void> | void;

let recorder: AiUsageRecorder | null = null;

export function registerAiUsageRecorder(next: AiUsageRecorder | null): void {
  recorder = next;
}

export function getAiUsageRecorder(): AiUsageRecorder | null {
  return recorder;
}

/** USD per 1M tokens (approximate list prices; unknown models return null). */
const MODEL_PRICING_PER_MILLION: ReadonlyArray<{
  match: string;
  input: number;
  output: number;
}> = [
  { match: "gpt-4o-mini", input: 0.15, output: 0.6 },
  { match: "gpt-4o", input: 2.5, output: 10 },
  { match: "gemini-2.0-flash", input: 0.1, output: 0.4 },
  { match: "gemini-1.5-flash", input: 0.075, output: 0.3 },
  { match: "llama-3.1-8b-instant", input: 0.05, output: 0.08 },
  { match: "llama-3.3-70b-versatile", input: 0.59, output: 0.79 },
  { match: "qwen2.5-7b-instruct", input: 0.08, output: 0.2 },
  { match: "claude-3-5-haiku", input: 0.8, output: 4 },
  { match: "claude-3-5-sonnet", input: 3, output: 15 },
];

export function estimateAiCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number | null {
  const safePrompt = Math.max(0, Number.isFinite(promptTokens) ? promptTokens : 0);
  const safeCompletion = Math.max(0, Number.isFinite(completionTokens) ? completionTokens : 0);
  if (safePrompt === 0 && safeCompletion === 0) return 0;

  const lower = model.toLowerCase();
  const pricing = MODEL_PRICING_PER_MILLION.find((entry) => lower.includes(entry.match));
  if (!pricing) return null;

  const usd = (safePrompt * pricing.input + safeCompletion * pricing.output) / 1_000_000;
  return Number(usd.toFixed(6));
}

/** Fire-and-forget recorder — telemetry failures must never block or fail AI responses. */
export function recordAiUsage(event: Omit<AiUsageEvent, "estimatedCostUsd">): void {
  if (!recorder) return;
  const fullEvent: AiUsageEvent = {
    ...event,
    feature: event.feature.slice(0, 48),
    provider: event.provider.slice(0, 32),
    model: event.model.slice(0, 120),
    taskTier: event.taskTier.slice(0, 16),
    promptTokens: Math.max(0, Math.round(event.promptTokens)),
    completionTokens: Math.max(0, Math.round(event.completionTokens)),
    latencyMs: Math.max(0, Math.round(event.latencyMs)),
    estimatedCostUsd: estimateAiCostUsd(event.model, event.promptTokens, event.completionTokens),
  };

  try {
    const result = recorder(fullEvent);
    if (result && typeof (result as Promise<void>).catch === "function") {
      void (result as Promise<void>).catch(() => {
        // Silently swallow telemetry write errors
      });
    }
  } catch {
    // Never disrupt primary AI path
  }
}
