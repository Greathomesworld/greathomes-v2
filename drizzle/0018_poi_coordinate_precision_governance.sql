-- ============================================================================
-- Great Homes V2 — POI Coordinate Precision Governance
-- Migration: 0018_poi_coordinate_precision_governance.sql
--
-- STATUS: BLOCKED_PENDING_APPROVAL — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.
--         Execute transactionally via approved Drizzle migration runner against
--         Neon Preview branch test_DB first after human sign-off.
--
-- Safety & Governance Guarantees:
--   - Strictly additive & idempotent (ADD COLUMN IF NOT EXISTS + guarded CHECK).
--   - Existing rows receive DEFAULT 'UNVERIFIED_LEGACY_COORDINATE' automatically.
--   - Zero automatic promotion to VERIFIED_ENTRANCE or facility reference.
--   - Does NOT infer entrance verification from is_verified, source_provider,
--     data_provenance, or last_verified_at.
--   - Zero mutations to existing project or POI coordinates, is_verified flags,
--     City Centre 2 safety hold, Chinar Park Metro UNDER_CONSTRUCTION status,
--     or any existing POI metadata.
--   - Fully reversible via docs/poi-coordinate-precision-migration-0018-rollback.sql.
-- ============================================================================

ALTER TABLE "places"
  ADD COLUMN IF NOT EXISTS "coordinate_precision_status" varchar(48) DEFAULT 'UNVERIFIED_LEGACY_COORDINATE' NOT NULL;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_places_coordinate_precision_status'
      AND conrelid = 'public.places'::regclass
  ) THEN
    ALTER TABLE "places"
      ADD CONSTRAINT "chk_places_coordinate_precision_status"
      CHECK (
        "coordinate_precision_status" IN (
          'VERIFIED_ENTRANCE',
          'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
          'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
          'UNVERIFIED_LEGACY_COORDINATE'
        )
      );
  END IF;
END $$;
