-- ============================================================================
-- Great Homes V2 — Location & Connectivity Governance Architecture
-- Migration: 0017_location_connectivity_governance.sql
--
-- STATUS: BLOCKED_PENDING_APPROVAL — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.
--         Execute transactionally via approved migration runner against
--         Neon Preview branch test_DB first after human sign-off.
--
-- Safety:
--   - Strictly additive & idempotent (ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
--     CREATE INDEX IF NOT EXISTS, CREATE UNIQUE INDEX IF NOT EXISTS).
--   - Zero DROP, TRUNCATE, DELETE, or column type rewrites.
--   - Preserves all existing project and POI latitude/longitude values untouched.
--   - Fully reversible via docs/location-connectivity-migration-0017-rollback.sql.
-- ============================================================================

-- 1. Project Coordinate Foundation & Provenance (`projects`)
ALTER TABLE "projects"
  ADD COLUMN IF NOT EXISTS "address" text,
  ADD COLUMN IF NOT EXISTS "coordinate_source" varchar(40) DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "coordinate_verification_status" varchar(40) DEFAULT 'LOCATION_PENDING',
  ADD COLUMN IF NOT EXISTS "coordinate_verified_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "coordinate_verified_by" text,
  ADD COLUMN IF NOT EXISTS "coordinate_notes" text,
  ADD COLUMN IF NOT EXISTS "coordinate_evidence_url" text;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_projects_coordinate_verification_status"
  ON "projects" ("coordinate_verification_status");
--> statement-breakpoint

-- Safe non-destructive coordinate provenance backfill:
-- * Flags exact locality centroid copies (within ~25m) as APPROXIMATE_LOCATION.
-- * Flags non-centroid legacy coordinates without provenance as UNVERIFIED_COORDINATES.
UPDATE "projects" p
SET
  "coordinate_verification_status" = CASE
    WHEN p."latitude" IS NULL OR p."longitude" IS NULL THEN
      CASE
        WHEN l."latitude" IS NOT NULL AND l."longitude" IS NOT NULL THEN 'APPROXIMATE_LOCATION'
        ELSE 'LOCATION_PENDING'
      END
    WHEN l."latitude" IS NOT NULL AND l."longitude" IS NOT NULL
      AND ABS(p."latitude" - l."latitude") <= 0.00023
      AND ABS(p."longitude" - l."longitude") <= 0.00025
      THEN 'APPROXIMATE_LOCATION'
    ELSE 'UNVERIFIED_COORDINATES'
  END,
  "coordinate_source" = CASE
    WHEN p."latitude" IS NULL OR p."longitude" IS NULL THEN
      CASE
        WHEN l."latitude" IS NOT NULL AND l."longitude" IS NOT NULL THEN 'LOCALITY_CENTROID_FALLBACK'
        ELSE 'NONE'
      END
    WHEN l."latitude" IS NOT NULL AND l."longitude" IS NOT NULL
      AND ABS(p."latitude" - l."latitude") <= 0.00023
      AND ABS(p."longitude" - l."longitude") <= 0.00025
      THEN 'LOCALITY_CENTROID_FALLBACK'
    ELSE 'LEGACY_UNVERIFIED'
  END
FROM "locations" l
WHERE p."location_id" = l."id"
  AND (p."coordinate_verification_status" IS NULL OR p."coordinate_verification_status" = 'LOCATION_PENDING');
--> statement-breakpoint

-- 2. POI Governance & Provenance (`places`)
ALTER TABLE "places"
  ADD COLUMN IF NOT EXISTS "corridor" varchar(80),
  ADD COLUMN IF NOT EXISTS "operational_status" varchar(32) DEFAULT 'OPERATIONAL' NOT NULL,
  ADD COLUMN IF NOT EXISTS "importance_tier" varchar(24) DEFAULT 'PRIMARY' NOT NULL,
  ADD COLUMN IF NOT EXISTS "source_provider" varchar(40) DEFAULT 'LEGACY_SEED' NOT NULL,
  ADD COLUMN IF NOT EXISTS "external_provider_id" varchar(120),
  ADD COLUMN IF NOT EXISTS "last_verified_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "data_provenance" text;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_places_verified_operational_geo"
  ON "places" ("is_verified", "operational_status", "category", "latitude", "longitude");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_places_corridor"
  ON "places" ("corridor");
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "idx_places_source_external_id_unique"
  ON "places" ("source_provider", "external_provider_id")
  WHERE "external_provider_id" IS NOT NULL;
--> statement-breakpoint

-- Data integrity safeguard: Chinar Park Metro Station is UNDER_CONSTRUCTION
UPDATE "places"
SET
  "operational_status" = 'UNDER_CONSTRUCTION',
  "source_provider" = 'OFFICIAL_TRANSIT',
  "data_provenance" = 'Kolkata Metro Orange Line Airport extension — under construction'
WHERE LOWER(TRIM("name")) = 'chinar park metro station';
--> statement-breakpoint

-- 3. Persistent Coordinate-Hashed Project-to-Place Route Cache (`project_place_routes`)
CREATE TABLE IF NOT EXISTS "project_place_routes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "place_id" uuid NOT NULL REFERENCES "places"("id") ON DELETE CASCADE,
  "profile" varchar(32) DEFAULT 'driving-car' NOT NULL,
  "origin_coord_hash" varchar(40) NOT NULL,
  "destination_coord_hash" varchar(40) NOT NULL,
  "route_distance_km" double precision,
  "estimated_duration_seconds" double precision,
  "route_geometry_geojson" jsonb,
  "routing_provider" varchar(40) DEFAULT 'OPENROUTESERVICE' NOT NULL,
  "route_status" varchar(40) DEFAULT 'ROUTE_AVAILABLE' NOT NULL,
  "attribution" text,
  "computed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + interval '30 days') NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "idx_project_place_routes_unique_key"
  ON "project_place_routes" ("project_id", "place_id", "profile", "origin_coord_hash", "destination_coord_hash");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_project_place_routes_project_lookup"
  ON "project_place_routes" ("project_id", "expires_at");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_project_place_routes_place_invalidation"
  ON "project_place_routes" ("place_id");
