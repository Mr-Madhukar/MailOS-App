-- Tier 1 features: Scheduled/Undo Send, Snooze, Split Inbox bundles, Unsubscribe cache flag, User Snippets.

-- 1. Queue scheduled_at + 'scheduled' status
ALTER TABLE "thread_queue_items" ADD COLUMN IF NOT EXISTS "scheduled_at" timestamp;
ALTER TABLE "thread_queue_items" DROP CONSTRAINT IF EXISTS "thread_queue_items_status_check";
ALTER TABLE "thread_queue_items" ADD CONSTRAINT "thread_queue_items_status_check"
  CHECK ("status" IN ('pending', 'scheduled', 'processing', 'approved', 'dismissed', 'failed'));
CREATE INDEX IF NOT EXISTS "thread_queue_items_due_scheduled_idx"
  ON "thread_queue_items" ("status", "scheduled_at");

-- 2. Split Inbox category + has_unsubscribe on mail cache
ALTER TABLE "thread_mail_cache" ADD COLUMN IF NOT EXISTS "category" varchar(24);
ALTER TABLE "thread_mail_cache" ADD COLUMN IF NOT EXISTS "has_unsubscribe" boolean DEFAULT false NOT NULL;
CREATE INDEX IF NOT EXISTS "thread_mail_cache_user_category_idx"
  ON "thread_mail_cache" ("user_id", "category", "last_message_at");

-- 3. Server-backed snoozed threads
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
CREATE UNIQUE INDEX IF NOT EXISTS "snoozed_threads_user_thread_unique"
  ON "snoozed_threads" ("user_id", "thread_id");
CREATE INDEX IF NOT EXISTS "snoozed_threads_due_idx"
  ON "snoozed_threads" ("snoozed_until");
CREATE INDEX IF NOT EXISTS "snoozed_threads_user_until_idx"
  ON "snoozed_threads" ("user_id", "snoozed_until");

-- 4. User reusable snippets / templates
CREATE TABLE IF NOT EXISTS "user_snippets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "shortcut" varchar(32) NOT NULL,
  "title" varchar(120) NOT NULL,
  "body" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_snippets_user_shortcut_unique"
  ON "user_snippets" ("user_id", "shortcut");
CREATE INDEX IF NOT EXISTS "user_snippets_user_idx"
  ON "user_snippets" ("user_id");
