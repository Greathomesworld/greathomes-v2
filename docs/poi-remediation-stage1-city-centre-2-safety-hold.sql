-- ============================================================================
-- GREAT HOMES V2 — POI REMEDIATION STAGE 1 — CITY CENTRE 2 SAFETY HOLD
-- Public Discovery & Routing Suppression Without Coordinate or Metadata Drift
--
-- STATUS:             AUTHORIZED FOR NEON PREVIEW EXECUTION
-- TARGET ENVIRONMENT: Neon Preview test_DB ONLY (ep-falling-thunder-b36ql61c)
-- LOGICAL DATABASE:   greathomes-production
-- PREREQUISITE:       drizzle/0017_location_connectivity_governance.sql applied
--
-- SCOPE SUMMARY (1 OF 18 EXISTING POIs ONLY):
--   * City Centre 2 Rajarhat
--     UUID: 594e4cc2-e0b8-4f52-a059-e27d2c962d5d
--   * Authorized change: is_verified = false (plus updated_at = NOW())
--   * Preserved byte-for-byte / exact:
--       - latitude (22.628800), longitude (88.448500)
--       - name, category, category_display, address, locality, corridor, city
--       - operational_status (OPERATIONAL)
--       - importance_tier (PRIMARY)
--       - source_provider (LEGACY_SEED)
--       - external_provider_id (NULL)
--       - last_verified_at (NULL)
--       - data_provenance (NULL)
--       - created_at
--   * Scoped route-cache invalidation:
--       DELETE FROM project_place_routes WHERE place_id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid
-- ============================================================================

BEGIN;

-- 1. Capture BEFORE snapshot
CREATE TEMP TABLE _poi_stage1_cc2_hold_audit (
  audit_phase          TEXT NOT NULL,
  place_id             UUID NOT NULL,
  name                 TEXT NOT NULL,
  category             TEXT NOT NULL,
  category_display     TEXT,
  latitude_txt         TEXT NOT NULL,
  longitude_txt        TEXT NOT NULL,
  address              TEXT,
  locality             TEXT,
  corridor             TEXT,
  city                 TEXT NOT NULL,
  is_verified          BOOLEAN NOT NULL,
  operational_status   TEXT NOT NULL,
  importance_tier      TEXT NOT NULL,
  source_provider      TEXT NOT NULL,
  external_provider_id TEXT,
  last_verified_at     TIMESTAMPTZ,
  data_provenance      TEXT,
  created_at           TIMESTAMPTZ NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL
) ON COMMIT DROP;

INSERT INTO _poi_stage1_cc2_hold_audit
SELECT
  'BEFORE',
  id,
  name,
  category,
  category_display,
  latitude::text,
  longitude::text,
  address,
  locality,
  corridor,
  city,
  is_verified,
  operational_status,
  importance_tier,
  source_provider,
  external_provider_id,
  last_verified_at,
  data_provenance,
  created_at,
  updated_at
FROM places
WHERE id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid;

-- 2. Execute precondition-guarded safety hold + scoped route-cache invalidation + invariants
DO $$
DECLARE
  v_db_name                  TEXT;
  v_total_places             INTEGER;
  v_audit_before             INTEGER;
  v_updated                  INTEGER;
  v_invariant_breaks         INTEGER := 0;
  v_routes_before_unrelated  INTEGER := 0;
  v_routes_after_unrelated   INTEGER := 0;
  v_routes_deleted           INTEGER := 0;
BEGIN
  -- Database identity check
  SELECT current_database() INTO v_db_name;
  IF v_db_name <> 'greathomes-production' THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: unexpected logical database %', v_db_name;
  END IF;

  -- Global baseline sanity check
  SELECT COUNT(*) INTO v_total_places FROM places;
  IF v_total_places <> 18 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 18 rows in places, found %', v_total_places;
  END IF;

  SELECT COUNT(*) INTO v_audit_before
  FROM _poi_stage1_cc2_hold_audit
  WHERE audit_phase = 'BEFORE';
  IF v_audit_before <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 1 target row for City Centre 2 Rajarhat, found %', v_audit_before;
  END IF;

  SELECT COUNT(*) INTO v_routes_before_unrelated
  FROM project_place_routes
  WHERE place_id <> '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid;

  -- Authorized safety hold: ONLY is_verified = false (plus updated_at = NOW())
  UPDATE places
  SET
    is_verified = false,
    updated_at  = NOW()
  WHERE id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid
    AND name = 'City Centre 2 Rajarhat'
    AND latitude::text  = '22.628800'
    AND longitude::text = '88.448500'
    AND corridor IS NULL
    AND operational_status = 'OPERATIONAL'
    AND importance_tier = 'PRIMARY'
    AND source_provider = 'LEGACY_SEED'
    AND is_verified = true
    AND last_verified_at IS NULL
    AND data_provenance IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for City Centre 2 Rajarhat (594e4cc2-e0b8-4f52-a059-e27d2c962d5d): updated % rows, expected 1', v_updated;
  END IF;

  -- Capture AFTER snapshot inside the transaction
  INSERT INTO _poi_stage1_cc2_hold_audit
  SELECT
    'AFTER',
    id,
    name,
    category,
    category_display,
    latitude::text,
    longitude::text,
    address,
    locality,
    corridor,
    city,
    is_verified,
    operational_status,
    importance_tier,
    source_provider,
    external_provider_id,
    last_verified_at,
    data_provenance,
    created_at,
    updated_at
  FROM places
  WHERE id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid;

  -- Assert ONLY is_verified changed to false and EVERY other column is preserved
  SELECT COUNT(*) INTO v_invariant_breaks
  FROM _poi_stage1_cc2_hold_audit b
  JOIN _poi_stage1_cc2_hold_audit a
    ON a.place_id = b.place_id
   AND b.audit_phase = 'BEFORE'
   AND a.audit_phase = 'AFTER'
  WHERE a.is_verified IS DISTINCT FROM false
     OR b.latitude_txt IS DISTINCT FROM a.latitude_txt
     OR b.longitude_txt IS DISTINCT FROM a.longitude_txt
     OR b.name IS DISTINCT FROM a.name
     OR b.category IS DISTINCT FROM a.category
     OR b.category_display IS DISTINCT FROM a.category_display
     OR b.address IS DISTINCT FROM a.address
     OR b.locality IS DISTINCT FROM a.locality
     OR b.corridor IS DISTINCT FROM a.corridor
     OR b.city IS DISTINCT FROM a.city
     OR b.operational_status IS DISTINCT FROM a.operational_status
     OR b.importance_tier IS DISTINCT FROM a.importance_tier
     OR b.source_provider IS DISTINCT FROM a.source_provider
     OR b.external_provider_id IS DISTINCT FROM a.external_provider_id
     OR b.last_verified_at IS DISTINCT FROM a.last_verified_at
     OR b.data_provenance IS DISTINCT FROM a.data_provenance
     OR b.created_at IS DISTINCT FROM a.created_at;

  IF v_invariant_breaks <> 0 THEN
    RAISE EXCEPTION 'INVARIANT FAILED: City Centre 2 safety hold mutated an unauthorized column or failed to set is_verified = false';
  END IF;

  -- Scoped route-cache invalidation ONLY for City Centre 2
  DELETE FROM project_place_routes
  WHERE place_id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid;
  GET DIAGNOSTICS v_routes_deleted = ROW_COUNT;

  SELECT COUNT(*) INTO v_routes_after_unrelated
  FROM project_place_routes
  WHERE place_id <> '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid;

  IF v_routes_after_unrelated <> v_routes_before_unrelated THEN
    RAISE EXCEPTION 'INVARIANT FAILED: unrelated project_place_routes rows changed (before=%, after=%)',
      v_routes_before_unrelated, v_routes_after_unrelated;
  END IF;

  RAISE NOTICE 'City Centre 2 safety hold assertions passed: % place updated (is_verified=false); % scoped route-cache row(s) deleted; % unrelated route-cache row(s) preserved.',
    v_updated, v_routes_deleted, v_routes_after_unrelated;
END $$;

-- 3. Emit paired BEFORE/AFTER audit output
SELECT
  b.place_id,
  b.name,
  b.latitude_txt        AS before_lat,
  a.latitude_txt        AS after_lat,
  b.longitude_txt       AS before_lng,
  a.longitude_txt       AS after_lng,
  b.corridor            AS before_corridor,
  a.corridor            AS after_corridor,
  b.operational_status  AS before_status,
  a.operational_status  AS after_status,
  b.importance_tier     AS before_tier,
  a.importance_tier     AS after_tier,
  b.source_provider     AS before_provider,
  a.source_provider     AS after_provider,
  b.is_verified         AS before_verified,
  a.is_verified         AS after_verified,
  b.last_verified_at    AS before_last_verified_at,
  a.last_verified_at    AS after_last_verified_at,
  b.data_provenance     AS before_provenance,
  a.data_provenance     AS after_provenance
FROM _poi_stage1_cc2_hold_audit b
JOIN _poi_stage1_cc2_hold_audit a
  ON a.place_id = b.place_id
 AND b.audit_phase = 'BEFORE'
 AND a.audit_phase = 'AFTER';

COMMIT;
