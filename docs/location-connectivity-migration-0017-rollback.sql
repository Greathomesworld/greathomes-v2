-- ============================================================================
-- GREAT HOMES V2 — ROLLBACK SCRIPT FOR MIGRATION 0017
-- Target Migration: drizzle/0017_location_connectivity_governance.sql
-- STATUS: STANDALONE ROLLBACK ARTIFACT (DO NOT EXECUTE UNLESS REVERTING 0017)
--
-- EXACT SCHEMA CORRESPONDENCE:
--   * Drops 3 indexes + table `project_place_routes` (created by 0017).
--   * Drops 3 indexes + 7 columns on `places` (added by 0017).
--   * Drops 1 index + 7 columns on `projects` (added by 0017; `projects.address`
--     did not exist prior to 0017).
--
-- DATA IMPACT & POST-MIGRATION DATA LOSS WARNING:
--   * PRESERVED: All pre-0017 tables, rows, and existing project/POI/location
--     latitude & longitude values remain intact.
--   * PERMANENTLY LOST ON ROLLBACK: Any data recorded AFTER 0017 was applied in
--     `projects.address`, `coordinate_source`, `coordinate_verification_status`,
--     `coordinate_verified_at`, `coordinate_verified_by`, `coordinate_notes`,
--     `coordinate_evidence_url`, the 7 `places` governance/provenance columns,
--     and all cached rows in `project_place_routes`.
--   * LEDGER NOTE: Rolling back schema objects does not remove the 0017 entry
--     from `drizzle.__drizzle_migrations`; reconcile the ledger entry before
--     re-applying 0017.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS "idx_project_place_routes_place_invalidation";
DROP INDEX IF EXISTS "idx_project_place_routes_project_lookup";
DROP INDEX IF EXISTS "idx_project_place_routes_unique_key";
DROP TABLE IF EXISTS "project_place_routes";

DROP INDEX IF EXISTS "idx_places_source_external_id_unique";
DROP INDEX IF EXISTS "idx_places_corridor";
DROP INDEX IF EXISTS "idx_places_verified_operational_geo";
ALTER TABLE "places"
  DROP COLUMN IF EXISTS "data_provenance",
  DROP COLUMN IF EXISTS "last_verified_at",
  DROP COLUMN IF EXISTS "external_provider_id",
  DROP COLUMN IF EXISTS "source_provider",
  DROP COLUMN IF EXISTS "importance_tier",
  DROP COLUMN IF EXISTS "operational_status",
  DROP COLUMN IF EXISTS "corridor";

DROP INDEX IF EXISTS "idx_projects_coordinate_verification_status";
ALTER TABLE "projects"
  DROP COLUMN IF EXISTS "coordinate_evidence_url",
  DROP COLUMN IF EXISTS "coordinate_notes",
  DROP COLUMN IF EXISTS "coordinate_verified_by",
  DROP COLUMN IF EXISTS "coordinate_verified_at",
  DROP COLUMN IF EXISTS "coordinate_verification_status",
  DROP COLUMN IF EXISTS "coordinate_source",
  DROP COLUMN IF EXISTS "address";

COMMIT;
