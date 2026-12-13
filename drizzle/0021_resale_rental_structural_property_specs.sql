-- Migration 0021: Resale & Rental Structural Property Specifications (Phase 2E)
-- Additive nullable columns and canonical domain CHECK constraints for both public.resale_listings and public.rental_listings.
-- Preserves all existing rows and values; zero data fabrication; zero default values on tri-state booleans or integers.

-- 1. Add 8 nullable structural columns to public.resale_listings
ALTER TABLE "public"."resale_listings"
  ADD COLUMN IF NOT EXISTS "bathroom_count" integer,
  ADD COLUMN IF NOT EXISTS "balcony_count" integer,
  ADD COLUMN IF NOT EXISTS "covered_parking" integer,
  ADD COLUMN IF NOT EXISTS "open_parking" integer,
  ADD COLUMN IF NOT EXISTS "property_age_years" integer,
  ADD COLUMN IF NOT EXISTS "total_floors" integer,
  ADD COLUMN IF NOT EXISTS "is_corner_plot" boolean,
  ADD COLUMN IF NOT EXISTS "headline" varchar(200);
--> statement-breakpoint

-- 2. Add 8 nullable structural columns to public.rental_listings
ALTER TABLE "public"."rental_listings"
  ADD COLUMN IF NOT EXISTS "bathroom_count" integer,
  ADD COLUMN IF NOT EXISTS "balcony_count" integer,
  ADD COLUMN IF NOT EXISTS "covered_parking" integer,
  ADD COLUMN IF NOT EXISTS "open_parking" integer,
  ADD COLUMN IF NOT EXISTS "property_age_years" integer,
  ADD COLUMN IF NOT EXISTS "total_floors" integer,
  ADD COLUMN IF NOT EXISTS "is_corner_plot" boolean,
  ADD COLUMN IF NOT EXISTS "headline" varchar(200);
--> statement-breakpoint

-- 3. Idempotent CHECK constraints on public.resale_listings
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_bathroom_count_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_bathroom_count_bounds"
      CHECK ("bathroom_count" IS NULL OR ("bathroom_count" >= 1 AND "bathroom_count" <= 30));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_bathroom_count_plot_null') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_bathroom_count_plot_null"
      CHECK (
        CASE
          WHEN "property_type"::text = 'PLOT' THEN "bathroom_count" IS NULL
          ELSE TRUE
        END
      );
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_balcony_count_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_balcony_count_bounds"
      CHECK ("balcony_count" IS NULL OR ("balcony_count" >= 0 AND "balcony_count" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_covered_parking_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_covered_parking_bounds"
      CHECK ("covered_parking" IS NULL OR ("covered_parking" >= 0 AND "covered_parking" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_open_parking_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_open_parking_bounds"
      CHECK ("open_parking" IS NULL OR ("open_parking" >= 0 AND "open_parking" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_property_age_years_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_property_age_years_bounds"
      CHECK ("property_age_years" IS NULL OR ("property_age_years" >= 0 AND "property_age_years" <= 200));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_total_floors_bounds') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_total_floors_bounds"
      CHECK (
        "total_floors" IS NULL
        OR (
          "total_floors" >= 0
          AND "total_floors" <= 200
          AND (
            ("property_type"::text = 'PLOT' AND "total_floors" = 0)
            OR ("property_type"::text <> 'PLOT' AND "total_floors" >= 1)
          )
        )
      );
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_resale_listings_corner_plot_applicability') THEN
    ALTER TABLE "public"."resale_listings"
      ADD CONSTRAINT "chk_resale_listings_corner_plot_applicability"
      CHECK (
        "is_corner_plot" IS NULL
        OR (
          ("property_type"::text = 'PLOT' AND "typology" = 'OTHER')
          OR (
            "property_type"::text IN ('INDEPENDENT_HOUSE', 'VILLA')
            AND "typology" IN ('VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER')
          )
          OR (
            "property_type"::text = 'DUPLEX'
            AND "typology" IN ('VILLA', 'BUNGALOW')
          )
        )
      );
  END IF;
END $$;
--> statement-breakpoint

-- 4. Idempotent CHECK constraints on public.rental_listings
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_bathroom_count_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_bathroom_count_bounds"
      CHECK ("bathroom_count" IS NULL OR ("bathroom_count" >= 1 AND "bathroom_count" <= 30));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_bathroom_count_plot_null') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_bathroom_count_plot_null"
      CHECK (
        CASE
          WHEN "property_type"::text = 'PLOT' THEN "bathroom_count" IS NULL
          ELSE TRUE
        END
      );
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_balcony_count_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_balcony_count_bounds"
      CHECK ("balcony_count" IS NULL OR ("balcony_count" >= 0 AND "balcony_count" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_covered_parking_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_covered_parking_bounds"
      CHECK ("covered_parking" IS NULL OR ("covered_parking" >= 0 AND "covered_parking" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_open_parking_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_open_parking_bounds"
      CHECK ("open_parking" IS NULL OR ("open_parking" >= 0 AND "open_parking" <= 20));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_property_age_years_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_property_age_years_bounds"
      CHECK ("property_age_years" IS NULL OR ("property_age_years" >= 0 AND "property_age_years" <= 200));
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_total_floors_bounds') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_total_floors_bounds"
      CHECK (
        "total_floors" IS NULL
        OR (
          "total_floors" >= 0
          AND "total_floors" <= 200
          AND (
            ("property_type"::text = 'PLOT' AND "total_floors" = 0)
            OR ("property_type"::text <> 'PLOT' AND "total_floors" >= 1)
          )
        )
      );
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rental_listings_corner_plot_applicability') THEN
    ALTER TABLE "public"."rental_listings"
      ADD CONSTRAINT "chk_rental_listings_corner_plot_applicability"
      CHECK (
        "is_corner_plot" IS NULL
        OR (
          ("property_type"::text = 'PLOT' AND "typology" = 'OTHER')
          OR (
            "property_type"::text IN ('INDEPENDENT_HOUSE', 'VILLA')
            AND "typology" IN ('VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER')
          )
          OR (
            "property_type"::text = 'DUPLEX'
            AND "typology" IN ('VILLA', 'BUNGALOW')
          )
        )
      );
  END IF;
END $$;
