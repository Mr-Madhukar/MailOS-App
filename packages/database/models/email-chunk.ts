import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";
import { usersTable } from "./user";

export const EMAIL_EMBEDDING_DIMENSIONS = 384;

export type EmailChunkMetadata = {
  subject?: string;
  from?: string;
  date?: string;
  category?: string;
};

/**
 * Chunked email + attachment store for Hybrid RAG (pgvector cosine + Postgres FTS).
 * Strictly tenant-scoped by `userId`. Content-hash gated to avoid redundant re-embedding.
 */
export const emailChunksTable = pgTable(
  "email_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    threadId: varchar("thread_id", { length: 128 }).notNull(),
    sourceType: varchar("source_type", { length: 16 }).notNull(),
    sourceRef: varchar("source_ref", { length: 256 }).notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    contentText: text("content_text").notNull(),
    embedding: vector("embedding", { dimensions: EMAIL_EMBEDDING_DIMENSIONS }),
    metadata: jsonb("metadata").$type<EmailChunkMetadata>().notNull().default({}),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("email_chunks_source_unique").on(
      table.userId,
      table.sourceType,
      table.sourceRef,
      table.chunkIndex,
    ),
    index("email_chunks_user_thread_idx").on(table.userId, table.threadId),
  ],
);

export type SelectEmailChunk = typeof emailChunksTable.$inferSelect;
export type InsertEmailChunk = typeof emailChunksTable.$inferInsert;
