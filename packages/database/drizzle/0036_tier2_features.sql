-- Tier 2 features: Public booking link settings on users + plain-English auto-triage rules.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_slug" varchar(64);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_title" varchar(120);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "booking_duration_minutes" integer DEFAULT 30 NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "users_booking_slug_unique" ON "users" ("booking_slug");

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
CREATE INDEX IF NOT EXISTS "user_mail_rules_user_enabled_idx"
  ON "user_mail_rules" ("user_id", "enabled");
