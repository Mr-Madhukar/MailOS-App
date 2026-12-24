-- Phase 2 AI Upgrade: Hybrid Semantic Inbox RAG (pgvector) & Commitment Radar.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS "email_chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "thread_id" varchar(128) NOT NULL,
  "source_type" varchar(16) NOT NULL,
  "source_ref" varchar(256) NOT NULL,
  "chunk_index" integer NOT NULL,
  "content_hash" varchar(64) NOT NULL,
  "content_text" text NOT NULL,
  "embedding" vector(384),
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_chunks_source_unique" ON "email_chunks" ("user_id", "source_type", "source_ref", "chunk_index");
CREATE INDEX IF NOT EXISTS "email_chunks_user_thread_idx" ON "email_chunks" ("user_id", "thread_id");
CREATE INDEX IF NOT EXISTS "email_chunks_embedding_hnsw_idx" ON "email_chunks" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX IF NOT EXISTS "email_chunks_fts_idx" ON "email_chunks" USING gin (to_tsvector('english', "content_text"));

CREATE TABLE IF NOT EXISTS "email_commitments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "thread_id" varchar(128) NOT NULL,
  "message_id" varchar(128) NOT NULL,
  "summary_hash" varchar(64) NOT NULL,
  "direction" varchar(16) NOT NULL,
  "counterparty" varchar(320) NOT NULL,
  "summary" varchar(280) NOT NULL,
  "due_date" timestamp,
  "confidence" real DEFAULT 0.7 NOT NULL,
  "status" varchar(16) DEFAULT 'open' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_commitments_unique" ON "email_commitments" ("user_id", "message_id", "summary_hash");
CREATE INDEX IF NOT EXISTS "email_commitments_user_status_due_idx" ON "email_commitments" ("user_id", "status", "due_date");
