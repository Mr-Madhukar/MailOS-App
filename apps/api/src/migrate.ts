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
