import { index, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { usersTable } from "./user";

/** Server-backed snoozed Gmail threads — restored to INBOX when snoozedUntil expires. */
export const snoozedThreadsTable = pgTable(
  "snoozed_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    threadId: varchar("thread_id", { length: 128 }).notNull(),
    subject: text("subject"),
    fromName: text("from_name"),
    fromAddress: varchar("from_address", { length: 320 }),
    snippet: text("snippet"),
    snoozedUntil: timestamp("snoozed_until").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("snoozed_threads_user_thread_unique").on(table.userId, table.threadId),
    index("snoozed_threads_due_idx").on(table.snoozedUntil),
    index("snoozed_threads_user_until_idx").on(table.userId, table.snoozedUntil),
  ],
);

export type SelectSnoozedThread = typeof snoozedThreadsTable.$inferSelect;
export type InsertSnoozedThread = typeof snoozedThreadsTable.$inferInsert;
