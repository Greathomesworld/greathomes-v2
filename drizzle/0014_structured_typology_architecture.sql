-- ============================================================================
-- Great Homes V2 — Phase 3: Structured Typology Architecture
-- Migration: 0014_structured_typology_architecture.sql
--
-- STATUS: PENDING REVIEW AND EXPLICIT APPROVAL — DO NOT EXECUTE AUTOMATICALLY.
--
-- Purpose:
--   1. Widen project_configurations.bedroom_count from integer to numeric(4,1)
--      to support half-bedroom increments (e.g. 1.5, 2.5, 3.5, 4.5, 5.5) and
--      preserve NULL for STUDIO configurations.
--   2. Add independent project_configurations.typology column constrained to
--      canonical residential typologies (APARTMENT, STUDIO, DUPLEX, PENTHOUSE,
--      VILLA, BUNGALOW, OTHER) using text + CHECK for safe future extension.
--   3. Populate NULL typology values on existing rows deterministically from
--      parent projects.property_type ONLY (never guessing from config.name and
--      never mutating existing bedroom_count, name, price, area, UUIDs, or FKs).
--   4. Add database-level CHECK constraints and a composite discovery index.
--
-- Notes:
--   - All existing UUIDs, project_id FKs, project_media.configuration_id FKs,
--     and project_configuration_availabilities composite FKs remain untouched.
--   - Targeted data remediation (e.g. fractional BHKs embedded in legacy names
--     or mixed-typology penthouses) is intentionally NOT performed here and
--     remains a separate human-reviewed operational step.
-- ============================================================================

-- 1. Widen bedroom_count from integer to numeric(4,1) losslessly
ALTER TABLE "project_configurations"
  ALTER COLUMN "bedroom_count" TYPE numeric(4, 1)
  USING "bedroom_count"::numeric(4, 1);
--> statement-breakpoint

-- 2. Add independent typology column (nullable first for safe additive rollout)
ALTER TABLE "project_configurations"
  ADD COLUMN IF NOT EXISTS "typology" text;
--> statement-breakpoint

-- 3. Deterministic baseline population for existing rows where typology IS NULL,
--    strictly derived from parent projects.property_type (zero name-parsing).
UPDATE "project_configurations" AS pc
SET "typology" = CASE p."property_type"::text
  WHEN 'APARTMENT' THEN 'APARTMENT'
  WHEN 'FLAT' THEN 'APARTMENT'
  WHEN 'VILLA' THEN 'VILLA'
  WHEN 'DUPLEX' THEN 'DUPLEX'
  WHEN 'PENTHOUSE' THEN 'PENTHOUSE'
  WHEN 'INDEPENDENT_HOUSE' THEN 'BUNGALOW'
  WHEN 'PLOT' THEN 'OTHER'
  ELSE 'APARTMENT'
END
FROM "projects" AS p
WHERE pc."project_id" = p."id"
  AND pc."typology" IS NULL;
--> statement-breakpoint

-- Safety fallback in case any orphaned row still has NULL typology
UPDATE "project_configurations"
SET "typology" = 'APARTMENT'
WHERE "typology" IS NULL;
--> statement-breakpoint

-- 4. Enforce NOT NULL and default on typology
ALTER TABLE "project_configurations"
  ALTER COLUMN "typology" SET DEFAULT 'APARTMENT',
  ALTER COLUMN "typology" SET NOT NULL;
--> statement-breakpoint

-- 5. Add idempotent CHECK constraint for canonical typology values
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_project_configurations_typology'
      AND conrelid = 'public.project_configurations'::regclass
  ) THEN
    ALTER TABLE "project_configurations"
      ADD CONSTRAINT "chk_project_configurations_typology"
      CHECK ("typology" IN ('APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER'));
  END IF;
END $$;
--> statement-breakpoint

-- 6. Add idempotent CHECK constraint for half-bedroom increments (1.0 .. 99.5, step 0.5, or NULL)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_project_configurations_bedroom_count_half_step'
      AND conrelid = 'public.project_configurations'::regclass
  ) THEN
    ALTER TABLE "project_configurations"
      ADD CONSTRAINT "chk_project_configurations_bedroom_count_half_step"
      CHECK (
        "bedroom_count" IS NULL
        OR (
          "bedroom_count" >= 1.0
          AND "bedroom_count" <= 99.5
          AND MOD(("bedroom_count" * 2)::numeric, 1) = 0
        )
      );
  END IF;
END $$;
--> statement-breakpoint

-- 7. Composite index supporting typology + fractional BHK discovery and admin filtering
CREATE INDEX IF NOT EXISTS "idx_project_configurations_typology_bhk"
  ON "project_configurations" ("typology", "bedroom_count");
