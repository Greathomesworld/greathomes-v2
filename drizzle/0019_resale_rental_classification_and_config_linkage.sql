-- Migration 0019: Resale & Rental Classification Alignment (Typology, Fractional BHK, Project Configuration Linkage)
-- Reuses canonical ConfigurationTypology values and half-step BHK rules from Migration 0014.
-- Targets Preview only; zero data deletion; preserves all existing rows and project_id references.

-- 1. Convert bedroom_count from integer to numeric(4,1) to support half-step fractional BHK (1.0..99.5, step 0.5) & NULL (Studio/Plot)
ALTER TABLE "public"."resale_listings"
  ALTER COLUMN "bedroom_count" TYPE numeric(4, 1)
  USING CASE WHEN "bedroom_count" IS NULL THEN NULL ELSE "bedroom_count"::numeric(4, 1) END;
--> statement-breakpoint
ALTER TABLE "public"."rental_listings"
  ALTER COLUMN "bedroom_count" TYPE numeric(4, 1)
  USING CASE WHEN "bedroom_count" IS NULL THEN NULL ELSE "bedroom_count"::numeric(4, 1) END;
--> statement-breakpoint

-- 2. Add typology column (nullable first for deterministic backfill, then NOT NULL with default 'APARTMENT')
ALTER TABLE "public"."resale_listings"
  ADD COLUMN IF NOT EXISTS "typology" text;
--> statement-breakpoint
ALTER TABLE "public"."rental_listings"
  ADD COLUMN IF NOT EXISTS "typology" text;
--> statement-breakpoint

-- 3. Deterministic backfill of typology from canonical property_type (mirrors mapProjectPropertyTypeToDefaultTypology)
UPDATE "public"."resale_listings"
SET "typology" = CASE "property_type"::text
  WHEN 'APARTMENT' THEN 'APARTMENT'
  WHEN 'FLAT' THEN 'APARTMENT'
  WHEN 'VILLA' THEN 'VILLA'
  WHEN 'DUPLEX' THEN 'DUPLEX'
  WHEN 'PENTHOUSE' THEN 'PENTHOUSE'
  WHEN 'INDEPENDENT_HOUSE' THEN 'BUNGALOW'
  WHEN 'PLOT' THEN 'OTHER'
  ELSE 'APARTMENT'
END
WHERE "typology" IS NULL;
--> statement-breakpoint
UPDATE "public"."rental_listings"
SET "typology" = CASE "property_type"::text
  WHEN 'APARTMENT' THEN 'APARTMENT'
  WHEN 'FLAT' THEN 'APARTMENT'
  WHEN 'VILLA' THEN 'VILLA'
  WHEN 'DUPLEX' THEN 'DUPLEX'
  WHEN 'PENTHOUSE' THEN 'PENTHOUSE'
  WHEN 'INDEPENDENT_HOUSE' THEN 'BUNGALOW'
  WHEN 'PLOT' THEN 'OTHER'
  ELSE 'APARTMENT'
END
WHERE "typology" IS NULL;
--> statement-breakpoint
ALTER TABLE "public"."resale_listings"
  ALTER COLUMN "typology" SET DEFAULT 'APARTMENT',
  ALTER COLUMN "typology" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "public"."rental_listings"
  ALTER COLUMN "typology" SET DEFAULT 'APARTMENT',
  ALTER COLUMN "typology" SET NOT NULL;
--> statement-breakpoint

-- 4. Add nullable project_configuration_id linkage column (uuid matching project_configurations.id; standalone listings keep NULL)
ALTER TABLE "public"."resale_listings"
  ADD COLUMN IF NOT EXISTS "project_configuration_id" uuid;
--> statement-breakpoint
ALTER TABLE "public"."rental_listings"
  ADD COLUMN IF NOT EXISTS "project_configuration_id" uuid;
--> statement-breakpoint

-- 5. Idempotent CHECK constraints (typology domain, half-step BHK range, BHK completeness, companion project_id guard)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_typology') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_typology"
      CHECK ("typology" IN ('APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_typology') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_typology"
      CHECK ("typology" IN ('APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_bedroom_count_half_step') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_bedroom_count_half_step"
      CHECK (
        "bedroom_count" IS NULL
        OR (
          "bedroom_count" >= 1.0
          AND "bedroom_count" <= 99.5
          AND MOD(("bedroom_count" * 2)::numeric, 1) = 0
        )
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_bedroom_count_half_step') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_bedroom_count_half_step"
      CHECK (
        "bedroom_count" IS NULL
        OR (
          "bedroom_count" >= 1.0
          AND "bedroom_count" <= 99.5
          AND MOD(("bedroom_count" * 2)::numeric, 1) = 0
        )
      );
  END IF;

  -- BHK completeness: STUDIO and PLOT require bedroom_count IS NULL; all other residential listings require bedroom_count IS NOT NULL
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_bedroom_completeness') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_bedroom_completeness"
      CHECK (
        CASE
          WHEN "typology" = 'STUDIO' OR "property_type"::text = 'PLOT'
            THEN "bedroom_count" IS NULL
          ELSE "bedroom_count" IS NOT NULL
        END
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_bedroom_completeness') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_bedroom_completeness"
      CHECK (
        CASE
          WHEN "typology" = 'STUDIO' OR "property_type"::text = 'PLOT'
            THEN "bedroom_count" IS NULL
          ELSE "bedroom_count" IS NOT NULL
        END
      );
  END IF;

  -- Required companion guard for SQL MATCH SIMPLE composite FKs so project_configuration_id can never be set when project_id IS NULL
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_config_requires_project') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_config_requires_project"
      CHECK ("project_configuration_id" IS NULL OR "project_id" IS NOT NULL);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_config_requires_project') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_config_requires_project"
      CHECK ("project_configuration_id" IS NULL OR "project_id" IS NOT NULL);
  END IF;
END $$;
--> statement-breakpoint

-- 6. Composite Foreign Keys to project_configurations(project_id, id) with column-targeted ON DELETE SET NULL ("project_configuration_id")
-- Verified supported on Preview PostgreSQL 18.7 (PG 15+ feature). Preserves project_id and listing row when a configuration is deleted.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_resale_listings_project_configuration') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "fk_resale_listings_project_configuration"
      FOREIGN KEY ("project_id", "project_configuration_id")
      REFERENCES "public"."project_configurations" ("project_id", "id")
      ON DELETE SET NULL ("project_configuration_id")
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_rental_listings_project_configuration') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "fk_rental_listings_project_configuration"
      FOREIGN KEY ("project_id", "project_configuration_id")
      REFERENCES "public"."project_configurations" ("project_id", "id")
      ON DELETE SET NULL ("project_configuration_id")
      ON UPDATE NO ACTION;
  END IF;
END $$;
--> statement-breakpoint

-- 7. Supporting indexes for typology filtering & project-configuration lookups
CREATE INDEX IF NOT EXISTS "idx_resale_listings_typology"
  ON "public"."resale_listings" ("typology");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rental_listings_typology"
  ON "public"."rental_listings" ("typology");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_resale_listings_project_config"
  ON "public"."resale_listings" ("project_id", "project_configuration_id")
  WHERE "project_configuration_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rental_listings_project_config"
  ON "public"."rental_listings" ("project_id", "project_configuration_id")
  WHERE "project_configuration_id" IS NOT NULL;
