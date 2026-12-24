import { relations } from "drizzle-orm";

import { agentChatHistoryTable } from "./models/agent-chat-history";
import { agentChatSessionsTable } from "./models/agent-chat-session";
import { briefDismissalsTable } from "./models/brief-dismissals";
import { threadMailCacheTable } from "./models/mail-cache";
import { threadQueueItemsTable } from "./models/queue-item";
import { threadContactsTable } from "./models/thread-contact";
import { snoozedThreadsTable } from "./models/snoozed-thread";
import { userSnippetsTable } from "./models/user-snippet";
import { userMailRulesTable } from "./models/user-mail-rule";
import { aiUsageLogsTable } from "./models/ai-usage-log";
import { emailChunksTable } from "./models/email-chunk";
import { emailCommitmentsTable } from "./models/email-commitment";
import { agentPlaybooksTable } from "./models/agent-playbook";
import { invoiceRecordsTable } from "./models/invoice-record";
import { usersTable } from "./models/user";

export const usersRelations = relations(usersTable, ({ many, one }) => ({
  queueItems: many(threadQueueItemsTable),
  contacts: many(threadContactsTable),
  mailCache: many(threadMailCacheTable),
  briefDismissals: many(briefDismissalsTable),
  agentChatHistory: one(agentChatHistoryTable, {
    fields: [usersTable.id],
    references: [agentChatHistoryTable.userId],
  }),
  agentChatSessions: many(agentChatSessionsTable),
  snoozedThreads: many(snoozedThreadsTable),
  snippets: many(userSnippetsTable),
  mailRules: many(userMailRulesTable),
  aiUsageLogs: many(aiUsageLogsTable),
  emailChunks: many(emailChunksTable),
  emailCommitments: many(emailCommitmentsTable),
  agentPlaybooks: many(agentPlaybooksTable),
  invoiceRecords: many(invoiceRecordsTable),
}));

export const threadQueueItemsRelations = relations(threadQueueItemsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [threadQueueItemsTable.userId],
    references: [usersTable.id],
  }),
}));

export const threadContactsRelations = relations(threadContactsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [threadContactsTable.userId],
    references: [usersTable.id],
  }),
}));

export const threadMailCacheRelations = relations(threadMailCacheTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [threadMailCacheTable.userId],
    references: [usersTable.id],
  }),
}));

export const agentChatHistoryRelations = relations(agentChatHistoryTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [agentChatHistoryTable.userId],
    references: [usersTable.id],
  }),
}));

export const agentChatSessionsRelations = relations(agentChatSessionsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [agentChatSessionsTable.userId],
    references: [usersTable.id],
  }),
}));

export const briefDismissalsRelations = relations(briefDismissalsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [briefDismissalsTable.userId],
    references: [usersTable.id],
  }),
}));

export const snoozedThreadsRelations = relations(snoozedThreadsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [snoozedThreadsTable.userId],
    references: [usersTable.id],
  }),
}));

export const userSnippetsRelations = relations(userSnippetsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [userSnippetsTable.userId],
    references: [usersTable.id],
  }),
}));

export const userMailRulesRelations = relations(userMailRulesTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [userMailRulesTable.userId],
    references: [usersTable.id],
  }),
}));

export const aiUsageLogsRelations = relations(aiUsageLogsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [aiUsageLogsTable.userId],
    references: [usersTable.id],
  }),
}));

export const emailChunksRelations = relations(emailChunksTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [emailChunksTable.userId],
    references: [usersTable.id],
  }),
}));

export const emailCommitmentsRelations = relations(emailCommitmentsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [emailCommitmentsTable.userId],
    references: [usersTable.id],
  }),
}));

export const agentPlaybooksRelations = relations(agentPlaybooksTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [agentPlaybooksTable.userId],
    references: [usersTable.id],
  }),
}));

export const invoiceRecordsRelations = relations(invoiceRecordsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [invoiceRecordsTable.userId],
    references: [usersTable.id],
  }),
}));
