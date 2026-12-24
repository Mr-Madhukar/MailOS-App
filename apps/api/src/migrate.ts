import { runJournalMigrations } from "@repo/database/migrate";
import { createPgClient, getMigrationDatabaseUrl } from "@repo/database/pg";

/**
 * Idempotent safety patches applied after journal migrations. Kept intentionally
 * small: only the auth columns Thread actually relies on. Schema for queues,
 * Corsair and the mail cache lives in versioned drizzle migrations.
 */
const ENSURE_SCHEMA_SQL = `
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role" varchar(20) DEFAULT 'user' NOT NULL;
ALTER TABLE "users" ALTER COLUMN "reset_password_otp" TYPE varchar(64);
ALTER TABLE "users" ALTER COLUMN "two_factor_otp" TYPE varchar(64);

-- Idempotent: create brief_dismissals if the drizzle journal migration hasn't run yet.
CREATE TABLE IF NOT EXISTS brief_dismissals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id text NOT NULL,
  dismissed_at timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS brief_dismissals_user_thread_idx ON brief_dismissals (user_id, thread_id);

-- Brief daily cache — one row per user per date.
CREATE TABLE IF NOT EXISTS brief_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_key text NOT NULL,
  brief_json text NOT NULL,
  generated_at timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS brief_cache_user_date_idx ON brief_cache (user_id, date_key);

-- Queue kind: draft_send (send existing Gmail draft via HITL).
ALTER TABLE "thread_queue_items" DROP CONSTRAINT IF EXISTS "thread_queue_items_kind_check";
ALTER TABLE "thread_queue_items" ADD CONSTRAINT "thread_queue_items_kind_check" CHECK ("kind" IN ('email_send', 'email_draft', 'draft_send', 'calendar_invite', 'meeting_bundle', 'calendar_archive', 'calendar_delete', 'calendar_update'));

-- Tier 1: Queue scheduled send / undo send support.
ALTER TABLE "thread_queue_items" ADD COLUMN IF NOT EXISTS "scheduled_at" timestamp;
ALTER TABLE "thread_queue_items" DROP CONSTRAINT IF EXISTS "thread_queue_items_status_check";
ALTER TABLE "thread_queue_items" ADD CONSTRAINT "thread_queue_items_status_check" CHECK ("status" IN ('pending', 'scheduled', 'processing', 'approved', 'dismissed', 'failed'));
CREATE INDEX IF NOT EXISTS "thread_queue_items_due_scheduled_idx" ON "thread_queue_items" ("status", "scheduled_at");

-- Tier 1: Split inbox category + unsubscribe hint on mail cache.
ALTER TABLE "thread_mail_cache" ADD COLUMN IF NOT EXISTS "category" varchar(24);
ALTER TABLE "thread_mail_cache" ADD COLUMN IF NOT EXISTS "has_unsubscribe" boolean DEFAULT false NOT NULL;
CREATE INDEX IF NOT EXISTS "thread_mail_cache_user_category_idx" ON "thread_mail_cache" ("user_id", "category", "last_message_at");

-- Tier 1: Server-backed snoozed threads.
CREATE TABLE IF NOT EXISTS "snoozed_threads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "thread_id" varchar(128) NOT NULL,
  "subject" text,
  "from_name" text,
  "from_address" varchar(320),
  "snippet" text,
  "snoozed_until" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "snoozed_threads_user_thread_unique" ON "snoozed_threads" ("user_id", "thread_id");
CREATE INDEX IF NOT EXISTS "snoozed_threads_due_idx" ON "snoozed_threads" ("snoozed_until");
CREATE INDEX IF NOT EXISTS "snoozed_threads_user_until_idx" ON "snoozed_threads" ("user_id", "snoozed_until");

-- Tier 1: User reusable snippets / templates.
CREATE TABLE IF NOT EXISTS "user_snippets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "shortcut" varchar(32) NOT NULL,
  "title" varchar(120) NOT NULL,
  "body" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_snippets_user_shortcut_unique" ON "user_snippets" ("user_id", "shortcut");
CREATE INDEX IF NOT EXISTS "user_snippets_user_idx" ON "user_snippets" ("user_id");

-- Tier 2: Public booking link fields on users.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_slug" varchar(64);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_title" varchar(120);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_duration_minutes" integer DEFAULT 30 NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_booking_slug_unique" ON "users" ("booking_slug");

-- Tier 2: Plain-English auto-triage rules.
CREATE TABLE IF NOT EXISTS "user_mail_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "plain_text" text NOT NULL,
  "conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "actions" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "user_mail_rules_user_enabled_idx" ON "user_mail_rules" ("user_id", "enabled");

-- Phase 1 AI Upgrade: Privacy-safe AI usage telemetry.
CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "feature" varchar(48) NOT NULL,
  "provider" varchar(32) NOT NULL,
  "model" varchar(120) NOT NULL,
  "task_tier" varchar(16) NOT NULL,
  "prompt_tokens" integer DEFAULT 0 NOT NULL,
  "completion_tokens" integer DEFAULT 0 NOT NULL,
  "latency_ms" integer DEFAULT 0 NOT NULL,
  "estimated_cost_usd" numeric(10, 6),
  "used_fallback" boolean DEFAULT false NOT NULL,
  "status" varchar(16) NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "ai_usage_logs_user_created_idx" ON "ai_usage_logs" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_usage_logs_feature_created_idx" ON "ai_usage_logs" ("feature", "created_at");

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

-- Phase 3 AI Upgrade: Multi-Day Playbooks & Vision OCR Invoice Ledger.
CREATE TABLE IF NOT EXISTS "agent_playbooks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "trigger_kind" varchar(32) DEFAULT 'sent_no_reply' NOT NULL,
  "wait_days" integer DEFAULT 3 NOT NULL,
  "action_kind" varchar(32) DEFAULT 'queue_followup_draft' NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "last_run_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "agent_playbooks_user_enabled_idx" ON "agent_playbooks" ("user_id", "enabled");

CREATE TABLE IF NOT EXISTS "invoice_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "thread_id" varchar(128),
  "message_id" varchar(128) NOT NULL,
  "attachment_id" varchar(512) NOT NULL,
  "filename" varchar(200) NOT NULL,
  "vendor" varchar(160) NOT NULL,
  "invoice_number" varchar(80),
  "total_amount" numeric(12, 2),
  "currency" varchar(12) DEFAULT 'USD' NOT NULL,
  "due_date" timestamp,
  "confidence" real DEFAULT 0.7 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_records_unique" ON "invoice_records" ("user_id", "message_id", "attachment_id");
CREATE INDEX IF NOT EXISTS "invoice_records_user_due_idx" ON "invoice_records" ("user_id", "due_date");
`;

export async function runMigrations() {
  const databaseUrl = getMigrationDatabaseUrl();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run migrations");
  }

  // Journal migrations may fail on existing DBs where tables were created
  // incrementally but the drizzle journal is out of sync. Never crash the
  // server for that — fall through to idempotent ENSURE_SCHEMA_SQL patches.
  try {
    await runJournalMigrations(databaseUrl);
  } catch (err) {
    console.warn(
      "[migrate] Drizzle journal migrations skipped:",
      err instanceof Error ? err.message : String(err),
    );
  }

  const client = await createPgClient(databaseUrl);
  try {
    await client.query(ENSURE_SCHEMA_SQL);
  } finally {
    await client.end();
  }
}
