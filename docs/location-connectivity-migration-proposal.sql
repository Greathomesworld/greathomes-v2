-- ============================================================================
-- GREAT HOMES V2 — LOCATION & CONNECTIVITY INTELLIGENCE
-- SCHEMA MIGRATION PROPOSAL (BLOCKED_PENDING_APPROVAL — DO NOT AUTO-EXECUTE)
-- Target Environment: Neon Preview test_DB first, then Production only after sign-off
-- Synced with: drizzle/0017_location_connectivity_governance.sql
-- ============================================================================
-- Safety notes:
--   * Strictly additive (ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS)
--   * Zero destructive drops or column type rewrites
--   * Fully reversible via docs/location-connectivity-migration-0017-rollback.sql
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. WORKSTREAM 1 — Project Coordinate Foundation & Provenance (`projects`)
-- ----------------------------------------------------------------------------
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS coordinate_source VARCHAR(40) DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS coordinate_verification_status VARCHAR(40) DEFAULT 'LOCATION_PENDING',
  ADD COLUMN IF NOT EXISTS coordinate_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS coordinate_verified_by TEXT,
  ADD COLUMN IF NOT EXISTS coordinate_notes TEXT,
  ADD COLUMN IF NOT EXISTS coordinate_evidence_url TEXT;

CREATE INDEX IF NOT EXISTS idx_projects_coordinate_verification_status
  ON projects (coordinate_verification_status);

-- Safe non-destructive backfill for existing rows with coordinates:
-- * Preserves all existing latitude/longitude values untouched.
-- * Flags exact locality centroid copies (within ~25m) as APPROXIMATE_LOCATION.
-- * Keeps all non-centroid legacy coordinates without provenance as UNVERIFIED_COORDINATES
--   with coordinate_source = 'LEGACY_UNVERIFIED' (NEVER automatically verified).
UPDATE projects p
SET
  coordinate_verification_status = CASE
    WHEN p.latitude IS NULL OR p.longitude IS NULL THEN
      CASE
        WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL THEN 'APPROXIMATE_LOCATION'
        ELSE 'LOCATION_PENDING'
      END
    WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL
      AND ABS(p.latitude - l.latitude) <= 0.00023
      AND ABS(p.longitude - l.longitude) <= 0.00025
      THEN 'APPROXIMATE_LOCATION'
    ELSE 'UNVERIFIED_COORDINATES'
  END,
  coordinate_source = CASE
    WHEN p.latitude IS NULL OR p.longitude IS NULL THEN
      CASE
        WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL THEN 'LOCALITY_CENTROID_FALLBACK'
        ELSE 'NONE'
      END
    WHEN l.latitude IS NOT NULL AND l.longitude IS NOT NULL
      AND ABS(p.latitude - l.latitude) <= 0.00023
      AND ABS(p.longitude - l.longitude) <= 0.00025
      THEN 'LOCALITY_CENTROID_FALLBACK'
    ELSE 'LEGACY_UNVERIFIED'
  END
FROM locations l
WHERE p.location_id = l.id
  AND (p.coordinate_verification_status IS NULL OR p.coordinate_verification_status = 'LOCATION_PENDING');

-- ----------------------------------------------------------------------------
-- 2. WORKSTREAM 2 — City-Wide POI Governance & Provenance (`places`)
-- ----------------------------------------------------------------------------
ALTER TABLE places
  ADD COLUMN IF NOT EXISTS corridor VARCHAR(80),
  ADD COLUMN IF NOT EXISTS operational_status VARCHAR(32) NOT NULL DEFAULT 'OPERATIONAL',
  ADD COLUMN IF NOT EXISTS importance_tier VARCHAR(24) NOT NULL DEFAULT 'PRIMARY',
  ADD COLUMN IF NOT EXISTS source_provider VARCHAR(40) NOT NULL DEFAULT 'LEGACY_SEED',
  ADD COLUMN IF NOT EXISTS external_provider_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS data_provenance TEXT;

CREATE INDEX IF NOT EXISTS idx_places_verified_operational_geo
  ON places (is_verified, operational_status, category, latitude, longitude);

CREATE INDEX IF NOT EXISTS idx_places_corridor
  ON places (corridor);

CREATE UNIQUE INDEX IF NOT EXISTS idx_places_source_external_id_unique
  ON places (source_provider, external_provider_id)
  WHERE external_provider_id IS NOT NULL;

-- Explicit data integrity safeguard:
-- Chinar Park Metro Station (Kolkata Metro Orange Line Phase 2) must NEVER be marked OPERATIONAL
UPDATE places
SET
  operational_status = 'UNDER_CONSTRUCTION',
  source_provider = 'OFFICIAL_TRANSIT',
  data_provenance = 'Kolkata Metro Orange Line Airport extension — under construction'
WHERE LOWER(TRIM(name)) = 'chinar park metro station';

-- ----------------------------------------------------------------------------
-- 3. WORKSTREAM 5 — Persistent Coordinate-Hashed Route Cache (`project_place_routes`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_place_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  place_id UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  profile VARCHAR(32) NOT NULL DEFAULT 'driving-car',
  origin_coord_hash VARCHAR(40) NOT NULL,
  destination_coord_hash VARCHAR(40) NOT NULL,
  route_distance_km DOUBLE PRECISION,
  estimated_duration_seconds DOUBLE PRECISION,
  route_geometry_geojson JSONB,
  routing_provider VARCHAR(40) NOT NULL DEFAULT 'OPENROUTESERVICE',
  route_status VARCHAR(40) NOT NULL DEFAULT 'ROUTE_AVAILABLE',
  attribution TEXT,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_place_routes_unique_key
  ON project_place_routes (project_id, place_id, profile, origin_coord_hash, destination_coord_hash);

CREATE INDEX IF NOT EXISTS idx_project_place_routes_project_lookup
  ON project_place_routes (project_id, expires_at);

CREATE INDEX IF NOT EXISTS idx_project_place_routes_place_invalidation
  ON project_place_routes (place_id);

COMMIT;

-- ============================================================================
-- ROLLBACK SCRIPT REFERENCE (Canonical file: docs/location-connectivity-migration-0017-rollback.sql)
-- WARNING — POST-MIGRATION DATA LOSS:
--   * Preserves all pre-0017 tables, rows, and existing latitude/longitude values.
--   * Permanently discards all POST-0017 data stored in the dropped columns/table:
--     projects.address, coordinate provenance/verification status/timestamps/notes/evidence URLs,
--     places governance/provenance columns, and project_place_routes L2 cache rows.
--   * If rolling back, also reconcile the 0017 record in drizzle.__drizzle_migrations before re-running.
-- ============================================================================
-- BEGIN;
-- DROP INDEX IF EXISTS idx_project_place_routes_place_invalidation;
-- DROP INDEX IF EXISTS idx_project_place_routes_project_lookup;
-- DROP INDEX IF EXISTS idx_project_place_routes_unique_key;
-- DROP TABLE IF EXISTS project_place_routes;
-- DROP INDEX IF EXISTS idx_places_source_external_id_unique;
-- DROP INDEX IF EXISTS idx_places_corridor;
-- DROP INDEX IF EXISTS idx_places_verified_operational_geo;
-- ALTER TABLE places
--   DROP COLUMN IF EXISTS data_provenance,
--   DROP COLUMN IF EXISTS last_verified_at,
--   DROP COLUMN IF EXISTS external_provider_id,
--   DROP COLUMN IF EXISTS source_provider,
--   DROP COLUMN IF EXISTS importance_tier,
--   DROP COLUMN IF EXISTS operational_status,
--   DROP COLUMN IF EXISTS corridor;
-- DROP INDEX IF EXISTS idx_projects_coordinate_verification_status;
-- ALTER TABLE projects
--   DROP COLUMN IF EXISTS coordinate_evidence_url,
--   DROP COLUMN IF EXISTS coordinate_notes,
--   DROP COLUMN IF EXISTS coordinate_verified_by,
--   DROP COLUMN IF EXISTS coordinate_verified_at,
--   DROP COLUMN IF EXISTS coordinate_verification_status,
--   DROP COLUMN IF EXISTS coordinate_source,
--   DROP COLUMN IF EXISTS address;
-- COMMIT;
