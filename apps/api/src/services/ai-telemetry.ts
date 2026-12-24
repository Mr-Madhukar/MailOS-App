/**
 * Database recorder for privacy-safe AI usage telemetry.
 * Registered in `api-bootstrap.ts` via `registerAiUsageRecorder`.
 */
import db from "@repo/database";
import { aiUsageLogsTable } from "@repo/database/schema";
import type { AiUsageEvent } from "@repo/services/ai/telemetry";

export async function recordAiUsageToDb(event: AiUsageEvent): Promise<void> {
  await db.insert(aiUsageLogsTable).values({
    userId: event.userId ?? null,
    feature: event.feature,
    provider: event.provider,
    model: event.model,
    taskTier: event.taskTier,
    promptTokens: event.promptTokens,
    completionTokens: event.completionTokens,
    latencyMs: event.latencyMs,
    estimatedCostUsd: event.estimatedCostUsd === null ? null : event.estimatedCostUsd.toFixed(6),
    usedFallback: event.usedFallback,
    status: event.status,
  });
}
