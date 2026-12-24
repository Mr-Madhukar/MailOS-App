-- Phase 1 AI Upgrade: Privacy-safe AI usage, latency, fallback & cost telemetry.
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
