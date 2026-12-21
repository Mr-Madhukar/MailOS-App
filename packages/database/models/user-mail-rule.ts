import { boolean, index, jsonb, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

import { usersTable } from "./user";

export type MailRuleConditions = {
  fromIncludes?: string;
  subjectIncludes?: string;
  keyword?: string;
  hasUnsubscribe?: boolean;
  category?: "primary" | "vip" | "team" | "finance" | "newsletters" | "updates";
};

export type MailRuleActions = {
  archive?: boolean;
  markRead?: boolean;
  star?: boolean;
  applyLabelName?: string;
  markCategory?: "primary" | "vip" | "team" | "finance" | "newsletters" | "updates";
};

/** User-defined plain-English auto-triage rules evaluated deterministically (zero eval/ReDoS). */
export const userMailRulesTable = pgTable(
  "user_mail_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    plainText: text("plain_text").notNull(),
    conditions: jsonb("conditions").$type<MailRuleConditions>().notNull().default({}),
    actions: jsonb("actions").$type<MailRuleActions>().notNull().default({}),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
  },
  (table) => [
    index("user_mail_rules_user_enabled_idx").on(table.userId, table.enabled),
  ],
);

export type SelectUserMailRule = typeof userMailRulesTable.$inferSelect;
export type InsertUserMailRule = typeof userMailRulesTable.$inferInsert;
