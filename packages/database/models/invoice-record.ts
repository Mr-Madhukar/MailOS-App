import {
  index,
  numeric,
  pgTable,
  real,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { usersTable } from "./user";

/**
 * Structured invoice/receipt records extracted via Vision OCR or text PDF reading.
 * Strictly tenant-scoped and deduplicated per `(userId, messageId, attachmentId)`.
 */
export const invoiceRecordsTable = pgTable(
  "invoice_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    threadId: varchar("thread_id", { length: 128 }),
    messageId: varchar("message_id", { length: 128 }).notNull(),
    attachmentId: varchar("attachment_id", { length: 512 }).notNull(),
    filename: varchar("filename", { length: 200 }).notNull(),
    vendor: varchar("vendor", { length: 160 }).notNull(),
    invoiceNumber: varchar("invoice_number", { length: 80 }),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 }),
    currency: varchar("currency", { length: 12 }).notNull().default("USD"),
    dueDate: timestamp("due_date"),
    confidence: real("confidence").notNull().default(0.7),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("invoice_records_unique").on(table.userId, table.messageId, table.attachmentId),
    index("invoice_records_user_due_idx").on(table.userId, table.dueDate),
  ],
);

export type SelectInvoiceRecord = typeof invoiceRecordsTable.$inferSelect;
export type InsertInvoiceRecord = typeof invoiceRecordsTable.$inferInsert;
