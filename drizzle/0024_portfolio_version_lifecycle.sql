-- Migration 0024: Portfolio Version Lifecycle & Concurrency Protection (Phase 4, Stage 2)
-- Strictly additive & idempotent schema extension for public.portfolio_versions.
-- Preserves all existing records, relationships, and Phase 1–3 behavior.
--
-- Rollback Considerations:
--   Because this migration is purely additive (nullable metadata columns, safe default updated_at,
--   additive CHECK constraints, and additive indexes), rollback is non-destructive for existing
--   Phase 1–3 data if no Stage 2+ code depends on the new columns:
--     1. DROP INDEX IF EXISTS "public"."idx_portfolio_versions_generating_started";
--     2. DROP INDEX IF EXISTS "public"."idx_portfolio_versions_portfolio_status_ver";
--     3. DROP INDEX IF EXISTS "public"."uq_portfolio_versions_single_generating";
--     4. ALTER TABLE "public"."portfolio_versions"
--          DROP CONSTRAINT IF EXISTS "chk_portfolio_versions_superseded_at_only_superseded",
--          DROP CONSTRAINT IF EXISTS "chk_portfolio_versions_completed_after_started",
--          DROP CONSTRAINT IF EXISTS "chk_portfolio_versions_failure_reason_length",
--          DROP CONSTRAINT IF EXISTS "chk_portfolio_versions_failure_reason_only_failed";
--     5. ALTER TABLE "public"."portfolio_versions"
--          DROP COLUMN IF EXISTS "updated_at",
--          DROP COLUMN IF EXISTS "superseded_at",
--          DROP COLUMN IF EXISTS "generation_completed_at",
--          DROP COLUMN IF EXISTS "generation_started_at",
--          DROP COLUMN IF EXISTS "failure_reason",
--          DROP COLUMN IF EXISTS "generator_version",
--          DROP COLUMN IF EXISTS "template_version";
--   Warning: Dropping columns permanently discards recorded generation lifecycle telemetry
--   (template/generator version provenance, failure diagnostics, and superseded timestamps).
--   Always verify zero active GENERATING rows before rolling back.

ALTER TABLE "public"."portfolio_versions"
  ADD COLUMN IF NOT EXISTS "template_version" text,
  ADD COLUMN IF NOT EXISTS "generator_version" text,
  ADD COLUMN IF NOT EXISTS "failure_reason" text,
  ADD COLUMN IF NOT EXISTS "generation_started_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "generation_completed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "superseded_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone NOT NULL DEFAULT now();
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_failure_reason_only_failed') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_failure_reason_only_failed"
      CHECK ("failure_reason" IS NULL OR "version_status" = 'FAILED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_failure_reason_length') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_failure_reason_length"
      CHECK ("failure_reason" IS NULL OR (BTRIM("failure_reason") <> '' AND CHAR_LENGTH("failure_reason") <= 1000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_completed_after_started') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_completed_after_started"
      CHECK ("generation_started_at" IS NULL OR "generation_completed_at" IS NULL OR "generation_completed_at" >= "generation_started_at");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_portfolio_versions_superseded_at_only_superseded') THEN
    ALTER TABLE "public"."portfolio_versions"
      ADD CONSTRAINT "chk_portfolio_versions_superseded_at_only_superseded"
      CHECK ("superseded_at" IS NULL OR "version_status" = 'SUPERSEDED');
  END IF;
END $$;
--> statement-breakpoint

-- Enforce at most ONE active GENERATING version per portfolio at the database level.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_portfolio_versions_single_generating"
  ON "public"."portfolio_versions" ("portfolio_id")
  WHERE "version_status" = 'GENERATING';
--> statement-breakpoint

-- Fast lookup for latest READY / SUPERSEDED / FAILED versions per portfolio.
CREATE INDEX IF NOT EXISTS "idx_portfolio_versions_portfolio_status_ver"
  ON "public"."portfolio_versions" ("portfolio_id", "version_status", "version_number" DESC);
--> statement-breakpoint

-- Fast scan for active GENERATING records during staleness monitoring and safe recovery.
CREATE INDEX IF NOT EXISTS "idx_portfolio_versions_generating_started"
  ON "public"."portfolio_versions" ("generation_started_at")
  WHERE "version_status" = 'GENERATING';
