-- ============================================================================
-- GREAT HOMES V2 — ROLLBACK SCRIPT FOR MIGRATION 0018
-- Target Migration: drizzle/0018_poi_coordinate_precision_governance.sql
-- STATUS: STANDALONE ROLLBACK ARTIFACT (DO NOT EXECUTE UNLESS REVERTING 0018)
--
-- EXACT SCHEMA CORRESPONDENCE:
--   * Drops CHECK constraint `chk_places_coordinate_precision_status` on `places`.
--   * Drops column `coordinate_precision_status` on `places`.
--   * Touches ZERO other columns, constraints, indexes, or tables.
--
-- DATA IMPACT & POST-MIGRATION DATA LOSS WARNING:
--   * PRESERVED:
--       - All pre-0018 tables, rows, and Migration 0017 columns remain intact.
--       - All existing project and POI latitude/longitude values remain intact.
--       - Existing `places.is_verified`, `operational_status`, `corridor`,
--         `importance_tier`, `source_provider`, `last_verified_at`, and
--         `data_provenance` values remain untouched (including City Centre 2
--         `is_verified = false` and Chinar Park Metro `UNDER_CONSTRUCTION`).
--   * PERMANENTLY LOST ON ROLLBACK:
--       - Every `places.coordinate_precision_status` classification populated
--         after Migration 0018 was applied (`VERIFIED_ENTRANCE`,
--         `VERIFIED_FACILITY_OR_CAMPUS_REFERENCE`,
--         `CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW`, and any explicit
--         `UNVERIFIED_LEGACY_COORDINATE` assignments) will be permanently
--         dropped and cannot be recovered unless backed up prior to rollback.
--       - Application code falling back on missing column will classify all
--         POIs as `UNVERIFIED_LEGACY_COORDINATE` until re-migrated and
--         re-classified by authorized administrators.
--   * LEDGER NOTE:
--       - Executing this rollback removes the schema column and constraint
--         only; it does NOT delete the 0018 record from
--         `drizzle.__drizzle_migrations`. Reconcile the Drizzle migration
--         ledger before re-applying Migration 0018.
-- ============================================================================

BEGIN;

ALTER TABLE "places"
  DROP CONSTRAINT IF EXISTS "chk_places_coordinate_precision_status";

ALTER TABLE "places"
  DROP COLUMN IF EXISTS "coordinate_precision_status";

COMMIT;
