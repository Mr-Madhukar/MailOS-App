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
