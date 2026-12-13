-- ============================================================================
-- GREAT HOMES V2 — POI REMEDIATION STAGE 1 — BATCH 1A (METADATA-ONLY)
-- Preserved-Coordinate Governance Alignment (4 Existing POIs ONLY)
--
-- STATUS:             AUTHORIZED FOR NEON PREVIEW EXECUTION
-- TARGET ENVIRONMENT: Neon Preview test_DB ONLY (ep-falling-thunder-b36ql61c)
-- LOGICAL DATABASE:   greathomes-production
-- PREREQUISITE:       drizzle/0017_location_connectivity_governance.sql applied
-- SOURCE OF TRUTH:    docs/poi-remediation-stage1-batch1-verified-facility-refs.sql (Part 2)
--
-- SCOPE SUMMARY (4 OF 18 EXISTING POIs — ZERO COORDINATE CHANGES):
--   1. Netaji Subhash Chandra Bose International Airport (CCU)
--      UUID: 603e0015-71e0-461c-87b5-502a0608cab7
--   2. Karunamoyee Central Bus Terminus
--      UUID: 05ab7f10-2a11-4326-be47-3c6b9ffcb715
--   3. Eco Park (New Town)
--      UUID: 2af115b3-06b3-4f16-baae-e6f2689d0567
--   4. Chinar Park Metro Station
--      UUID: 5f9ee42f-828f-4ea5-bfca-b7ead736bf0d
--      [PRESERVES operational_status = 'UNDER_CONSTRUCTION' & coordinates]
--
-- STRICT EXCLUSIONS:
--   * Batch 1B (3 Class B coordinate-changing POIs) — EXCLUDED
--   * Batch 2 (6 admin-review candidate POIs) — EXCLUDED
--   * City Centre 2 Rajarhat (handled in separate safety-hold transaction) — EXCLUDED
--   * All other 4 held POIs — EXCLUDED
--   * ZERO coordinate mutations; ZERO route-cache mutations
-- ============================================================================

BEGIN;

-- 1. Capture BEFORE snapshot (including exact decimal text representations)
CREATE TEMP TABLE _poi_stage1_batch1a_audit (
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

INSERT INTO _poi_stage1_batch1a_audit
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
WHERE id IN (
  '603e0015-71e0-461c-87b5-502a0608cab7'::uuid,
  '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid,
  '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid,
  '5f9ee42f-828f-4ea5-bfca-b7ead736bf0d'::uuid
);

-- 2. Execute precondition-guarded metadata-only updates + post-update invariants
DO $$
DECLARE
  v_db_name          TEXT;
  v_total_places     INTEGER;
  v_audit_before     INTEGER;
  v_updated          INTEGER;
  v_total_updated    INTEGER := 0;
  v_invariant_breaks INTEGER := 0;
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
  FROM _poi_stage1_batch1a_audit
  WHERE audit_phase = 'BEFORE';
  IF v_audit_before <> 4 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 4 Batch 1A target UUIDs in places, found %', v_audit_before;
  END IF;

  -- 1/4: Netaji Subhash Chandra Bose International Airport (CCU) — metadata-only
  UPDATE places
  SET
    corridor         = 'dum-dum',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=TERMINAL_FORECOURT] Stored 22.6547,88.4467 within ~0.12 km of Terminal 2 forecourt (airport-data.com reference); coordinates unchanged; official AAI verification pending',
    updated_at       = NOW()
  WHERE id = '603e0015-71e0-461c-87b5-502a0608cab7'::uuid
    AND name = 'Netaji Subhash Chandra Bose International Airport (CCU)'
    AND latitude::text  = '22.654700'
    AND longitude::text = '88.446700'
    AND corridor IS NULL
    AND operational_status = 'OPERATIONAL'
    AND importance_tier = 'PRIMARY'
    AND source_provider = 'LEGACY_SEED'
    AND is_verified = true
    AND last_verified_at IS NULL
    AND data_provenance IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for CCU Airport (603e0015-71e0-461c-87b5-502a0608cab7): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 2/4: Karunamoyee Central Bus Terminus — metadata-only
  UPDATE places
  SET
    corridor         = 'salt-lake',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=TRANSIT_HUB] Stored 22.5867,88.4208 within ~0.08 km of Karunamoyee hub (Wikipedia reference); coordinates unchanged',
    updated_at       = NOW()
  WHERE id = '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid
    AND name = 'Karunamoyee Central Bus Terminus'
    AND latitude::text  = '22.586700'
    AND longitude::text = '88.420800'
    AND corridor IS NULL
    AND operational_status = 'OPERATIONAL'
    AND importance_tier = 'PRIMARY'
    AND source_provider = 'LEGACY_SEED'
    AND is_verified = true
    AND last_verified_at IS NULL
    AND data_provenance IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Karunamoyee Central Bus Terminus (05ab7f10-2a11-4326-be47-3c6b9ffcb715): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 3/4: Eco Park (New Town) — metadata-only
  UPDATE places
  SET
    corridor         = 'action-area-2',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=PARK_FACILITY] Stored 22.6022,88.4674 within ~0.07 km of audited reference; coordinates unchanged',
    updated_at       = NOW()
  WHERE id = '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid
    AND name = 'Eco Park (New Town)'
    AND latitude::text  = '22.602200'
    AND longitude::text = '88.467400'
    AND corridor IS NULL
    AND operational_status = 'OPERATIONAL'
    AND importance_tier = 'PRIMARY'
    AND source_provider = 'LEGACY_SEED'
    AND is_verified = true
    AND last_verified_at IS NULL
    AND data_provenance IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Eco Park (2af115b3-06b3-4f16-baae-e6f2689d0567): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 4/4: Chinar Park Metro Station — PRESERVE UNDER_CONSTRUCTION & coords; set corridor = chinar-park
  UPDATE places
  SET
    corridor           = 'chinar-park',
    operational_status = 'UNDER_CONSTRUCTION',
    importance_tier    = 'PRIMARY',
    source_provider    = 'OFFICIAL_TRANSIT',
    data_provenance    = '[PRESERVED_COORDS] [UNDER_CONSTRUCTION] Kolkata Metro Orange Line Airport extension — under construction; coordinates unchanged until commercial opening and station box confirmation',
    updated_at         = NOW()
  WHERE id = '5f9ee42f-828f-4ea5-bfca-b7ead736bf0d'::uuid
    AND name = 'Chinar Park Metro Station'
    AND latitude::text  = '22.625000'
    AND longitude::text = '88.441000'
    AND corridor IS NULL
    AND operational_status = 'UNDER_CONSTRUCTION'
    AND importance_tier = 'PRIMARY'
    AND source_provider = 'OFFICIAL_TRANSIT'
    AND is_verified = true
    AND last_verified_at IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Chinar Park Metro Station (5f9ee42f-828f-4ea5-bfca-b7ead736bf0d): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  IF v_total_updated <> 4 THEN
    RAISE EXCEPTION 'ASSERTION FAILED: expected exactly 4 updated rows in Batch 1A, got %', v_total_updated;
  END IF;

  -- Capture AFTER snapshot inside the transaction to verify strict invariants before COMMIT
  INSERT INTO _poi_stage1_batch1a_audit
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
  WHERE id IN (
    '603e0015-71e0-461c-87b5-502a0608cab7'::uuid,
    '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid,
    '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid,
    '5f9ee42f-828f-4ea5-bfca-b7ead736bf0d'::uuid
  );

  -- Assert ZERO drift on coordinates or unauthorized columns across all 4 rows
  SELECT COUNT(*) INTO v_invariant_breaks
  FROM _poi_stage1_batch1a_audit b
  JOIN _poi_stage1_batch1a_audit a
    ON a.place_id = b.place_id
   AND b.audit_phase = 'BEFORE'
   AND a.audit_phase = 'AFTER'
  WHERE b.latitude_txt IS DISTINCT FROM a.latitude_txt
     OR b.longitude_txt IS DISTINCT FROM a.longitude_txt
     OR b.name IS DISTINCT FROM a.name
     OR b.category IS DISTINCT FROM a.category
     OR b.category_display IS DISTINCT FROM a.category_display
     OR b.address IS DISTINCT FROM a.address
     OR b.locality IS DISTINCT FROM a.locality
     OR b.city IS DISTINCT FROM a.city
     OR b.is_verified IS DISTINCT FROM a.is_verified
     OR b.operational_status IS DISTINCT FROM a.operational_status
     OR b.source_provider IS DISTINCT FROM a.source_provider
     OR b.external_provider_id IS DISTINCT FROM a.external_provider_id
     OR b.last_verified_at IS DISTINCT FROM a.last_verified_at
     OR b.created_at IS DISTINCT FROM a.created_at;

  IF v_invariant_breaks <> 0 THEN
    RAISE EXCEPTION 'INVARIANT FAILED: % row(s) had unexpected coordinate or protected-column mutation', v_invariant_breaks;
  END IF;

  RAISE NOTICE 'Batch 1A assertions passed: % metadata-only places updated; 0 coordinate mutations; 0 protected-column mutations.',
    v_total_updated;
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
  b.importance_tier     AS before_tier,
  a.importance_tier     AS after_tier,
  b.source_provider     AS before_provider,
  a.source_provider     AS after_provider,
  b.operational_status  AS before_status,
  a.operational_status  AS after_status,
  b.is_verified         AS before_verified,
  a.is_verified         AS after_verified,
  b.last_verified_at    AS before_last_verified_at,
  a.last_verified_at    AS after_last_verified_at,
  b.data_provenance     AS before_provenance,
  a.data_provenance     AS after_provenance
FROM _poi_stage1_batch1a_audit b
JOIN _poi_stage1_batch1a_audit a
  ON a.place_id = b.place_id
 AND b.audit_phase = 'BEFORE'
 AND a.audit_phase = 'AFTER'
ORDER BY b.name;

COMMIT;
