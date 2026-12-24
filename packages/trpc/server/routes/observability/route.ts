import { z } from "zod";
import db, { and, desc, eq, gte } from "@repo/database";
import { aiUsageLogsTable } from "@repo/database/schema";
import { getConfiguredProviderIds } from "@repo/services/ai/providers";
import { getSharedCounters } from "@repo/services/observability/counters";

import { mapServiceError, protectedProcedure, router } from "../../trpc";

const aiUsageSummaryOutput = z.object({
  configuredProviders: z.array(z.string()),
  totalCalls: z.number().int(),
  errorCalls: z.number().int(),
  fallbackCalls: z.number().int(),
  totalPromptTokens: z.number().int(),
  totalCompletionTokens: z.number().int(),
  totalCostUsd: z.number(),
  avgLatencyMs: z.number().int(),
  p95LatencyMs: z.number().int(),
  timeline: z.array(
    z.object({
      date: z.string(),
      calls: z.number().int(),
      tokens: z.number().int(),
    }),
  ),
  byFeature: z.array(
    z.object({
      feature: z.string(),
      calls: z.number().int(),
      tokens: z.number().int(),
      costUsd: z.number(),
      avgLatencyMs: z.number().int(),
    }),
  ),
  byProvider: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      calls: z.number().int(),
      fallbacks: z.number().int(),
    }),
  ),
});

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

export const observabilityRouter = router({
  summary: protectedProcedure
    .input(z.object({}))
    .output(
      z.object({
        counters: z.record(z.string(), z.number().int()),
        inboxCacheHits: z.number().int(),
        mcpToolCalls: z.number().int(),
      }),
    )
    .query(() => {
      const counters = getSharedCounters();
      const mcpToolCalls = Object.entries(counters)
        .filter(([key]) => key.startsWith("mcp.tool."))
        .reduce((sum, [, value]) => sum + value, 0);

      return {
        counters,
        inboxCacheHits: counters["inbox.cache_hit"] ?? 0,
        mcpToolCalls,
      };
    }),

  aiUsageSummary: protectedProcedure
    .input(z.object({ days: z.number().int().min(1).max(90).default(14) }).default({ days: 14 }))
    .output(aiUsageSummaryOutput)
    .query(async ({ ctx, input }) => {
      try {
        const since = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
        const rows = await db
          .select({
            feature: aiUsageLogsTable.feature,
            provider: aiUsageLogsTable.provider,
            model: aiUsageLogsTable.model,
            promptTokens: aiUsageLogsTable.promptTokens,
            completionTokens: aiUsageLogsTable.completionTokens,
            latencyMs: aiUsageLogsTable.latencyMs,
            estimatedCostUsd: aiUsageLogsTable.estimatedCostUsd,
            usedFallback: aiUsageLogsTable.usedFallback,
            status: aiUsageLogsTable.status,
            createdAt: aiUsageLogsTable.createdAt,
          })
          .from(aiUsageLogsTable)
          .where(
            and(
              eq(aiUsageLogsTable.userId, ctx.user.id),
              gte(aiUsageLogsTable.createdAt, since),
            ),
          )
          .orderBy(desc(aiUsageLogsTable.createdAt))
          .limit(2000);

        let errorCalls = 0;
        let fallbackCalls = 0;
        let totalPromptTokens = 0;
        let totalCompletionTokens = 0;
        let totalCostUsd = 0;
        const latencies: number[] = [];

        const dayMap = new Map<string, { calls: number; tokens: number }>();
        const featureMap = new Map<
          string,
          { calls: number; tokens: number; costUsd: number; latencySum: number }
        >();
        const providerMap = new Map<
          string,
          { provider: string; model: string; calls: number; fallbacks: number }
        >();

        for (const row of rows) {
          const tokens = row.promptTokens + row.completionTokens;
          const cost = row.estimatedCostUsd ? Number(row.estimatedCostUsd) : 0;

          if (row.status !== "ok") errorCalls += 1;
          if (row.usedFallback) fallbackCalls += 1;
          totalPromptTokens += row.promptTokens;
          totalCompletionTokens += row.completionTokens;
          totalCostUsd += Number.isFinite(cost) ? cost : 0;
          latencies.push(row.latencyMs);

          const dateKey = row.createdAt.toISOString().slice(0, 10);
          const day = dayMap.get(dateKey) ?? { calls: 0, tokens: 0 };
          day.calls += 1;
          day.tokens += tokens;
          dayMap.set(dateKey, day);

          const feat = featureMap.get(row.feature) ?? {
            calls: 0,
            tokens: 0,
            costUsd: 0,
            latencySum: 0,
          };
          feat.calls += 1;
          feat.tokens += tokens;
          feat.costUsd += Number.isFinite(cost) ? cost : 0;
          feat.latencySum += row.latencyMs;
          featureMap.set(row.feature, feat);

          const provKey = `${row.provider}::${row.model}`;
          const prov = providerMap.get(provKey) ?? {
            provider: row.provider,
            model: row.model,
            calls: 0,
            fallbacks: 0,
          };
          prov.calls += 1;
          if (row.usedFallback) prov.fallbacks += 1;
          providerMap.set(provKey, prov);
        }

        const sortedLat = [...latencies].sort((a, b) => a - b);
        const avgLatencyMs =
          latencies.length > 0
            ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length)
            : 0;

        const timeline = Array.from(dayMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, stats]) => ({ date, calls: stats.calls, tokens: stats.tokens }));

        const byFeature = Array.from(featureMap.entries())
          .map(([feature, stats]) => ({
            feature,
            calls: stats.calls,
            tokens: stats.tokens,
            costUsd: Number(stats.costUsd.toFixed(6)),
            avgLatencyMs: Math.round(stats.latencySum / stats.calls),
          }))
          .sort((a, b) => b.calls - a.calls);

        const byProvider = Array.from(providerMap.values()).sort((a, b) => b.calls - a.calls);

        return {
          configuredProviders: getConfiguredProviderIds(),
          totalCalls: rows.length,
          errorCalls,
          fallbackCalls,
          totalPromptTokens,
          totalCompletionTokens,
          totalCostUsd: Number(totalCostUsd.toFixed(6)),
          avgLatencyMs,
          p95LatencyMs: percentile(sortedLat, 95),
          timeline,
          byFeature,
          byProvider,
        };
      } catch (error) {
        mapServiceError(error);
      }
    }),
});
