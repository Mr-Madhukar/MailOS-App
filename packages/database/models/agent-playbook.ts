import {
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { usersTable } from "./user";

export type PlaybookTriggerKind = "sent_no_reply";
export type PlaybookActionKind = "queue_followup_draft" | "queue_calendar_block";

/**
 * Multi-day autonomous playbooks (always Queue-gated — never send without HITL approval).
 */
export const agentPlaybooksTable = pgTable(
  "agent_playbooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    triggerKind: varchar("trigger_kind", { length: 32 })
      .$type<PlaybookTriggerKind>()
      .notNull()
      .default("sent_no_reply"),
    waitDays: integer("wait_days").notNull().default(3),
    actionKind: varchar("action_kind", { length: 32 })
      .$type<PlaybookActionKind>()
      .notNull()
      .default("queue_followup_draft"),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("agent_playbooks_user_enabled_idx").on(table.userId, table.enabled)],
);

export type SelectAgentPlaybook = typeof agentPlaybooksTable.$inferSelect;
export type InsertAgentPlaybook = typeof agentPlaybooksTable.$inferInsert;
