import {
  index,
  pgTable,
  real,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { usersTable } from "./user";

export type CommitmentDirection = "owed_by_me" | "owed_to_me";
export type CommitmentStatus = "open" | "done" | "dismissed";

/**
 * Extracted promises & deadlines from synced email threads.
 * Strictly tenant-scoped and deduplicated by `(userId, messageId, summaryHash)`.
 */
export const emailCommitmentsTable = pgTable(
  "email_commitments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    threadId: varchar("thread_id", { length: 128 }).notNull(),
    messageId: varchar("message_id", { length: 128 }).notNull(),
    summaryHash: varchar("summary_hash", { length: 64 }).notNull(),
    direction: varchar("direction", { length: 16 }).$type<CommitmentDirection>().notNull(),
    counterparty: varchar("counterparty", { length: 320 }).notNull(),
    summary: varchar("summary", { length: 280 }).notNull(),
    dueDate: timestamp("due_date"),
    confidence: real("confidence").notNull().default(0.7),
    status: varchar("status", { length: 16 }).$type<CommitmentStatus>().notNull().default("open"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("email_commitments_unique").on(table.userId, table.messageId, table.summaryHash),
    index("email_commitments_user_status_due_idx").on(table.userId, table.status, table.dueDate),
  ],
);

export type SelectEmailCommitment = typeof emailCommitmentsTable.$inferSelect;
export type InsertEmailCommitment = typeof emailCommitmentsTable.$inferInsert;
