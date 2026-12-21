import { index, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { usersTable } from "./user";

/** Reusable email snippets / templates per user with {{variable}} interpolation. */
export const userSnippetsTable = pgTable(
  "user_snippets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    shortcut: varchar("shortcut", { length: 32 }).notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
  },
  (table) => [
    uniqueIndex("user_snippets_user_shortcut_unique").on(table.userId, table.shortcut),
    index("user_snippets_user_idx").on(table.userId),
  ],
);

export type SelectUserSnippet = typeof userSnippetsTable.$inferSelect;
export type InsertUserSnippet = typeof userSnippetsTable.$inferInsert;
