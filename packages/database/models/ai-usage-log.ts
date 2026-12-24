import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { usersTable } from "./user";

/**
 * Privacy-safe AI usage telemetry.
 * Stores metadata only (tokens, latency, provider, model, cost, status) —
 * never prompts, completions, or email bodies.
 */
export const aiUsageLogsTable = pgTable(
  "ai_usage_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
    feature: varchar("feature", { length: 48 }).notNull(),
    provider: varchar("provider", { length: 32 }).notNull(),
    model: varchar("model", { length: 120 }).notNull(),
    taskTier: varchar("task_tier", { length: 16 }).notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 10, scale: 6 }),
    usedFallback: boolean("used_fallback").notNull().default(false),
    status: varchar("status", { length: 16 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ai_usage_logs_user_created_idx").on(table.userId, table.createdAt),
    index("ai_usage_logs_feature_created_idx").on(table.feature, table.createdAt),
  ],
);

export type SelectAiUsageLog = typeof aiUsageLogsTable.$inferSelect;
export type InsertAiUsageLog = typeof aiUsageLogsTable.$inferInsert;
