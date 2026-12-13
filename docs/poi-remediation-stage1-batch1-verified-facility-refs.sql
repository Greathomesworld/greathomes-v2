-- ============================================================================
-- GREAT HOMES V2 — POI REMEDIATION STAGE 1 — BATCH 1
-- Verified Facility / Campus Reference Corrections + Preserved POI Governance Alignment
--
-- STATUS:             BLOCKED_PENDING_APPROVAL (DO NOT EXECUTE WITHOUT EXPLICIT SIGN-OFF)
-- TARGET ENVIRONMENT: Neon Preview test_DB ONLY (ep-falling-thunder-b36ql61c)
-- PREREQUISITE:       drizzle/0017_location_connectivity_governance.sql applied
-- SOURCE OF TRUTH:    docs/location-verification-ledger-and-proposals.md (Section 2)
--
-- SCOPE SUMMARY (7 OF 18 EXISTING POIs):
--   * 3 Coordinate + Governance Updates (Class B: VERIFIED_FACILITY_OR_CAMPUS_REFERENCE):
--       1. The Newtown School                   (129765c2-7ab4-43c4-9fc2-507b342db922)
--       2. Tata Medical Center                  (b7184d1f-2274-493c-84ba-7663e87d39a1)
--       3. St. Xavier's University New Town     (7aeb8ab1-00fe-41be-be27-4fd532b17fff)
--   * 4 Preserved-Coordinate Metadata-Only Updates (ZERO coordinate mutation):
--       4. Netaji Subhash Chandra Bose International Airport (CCU) (603e0015-71e0-461c-87b5-502a0608cab7)
--       5. Karunamoyee Central Bus Terminus     (05ab7f10-2a11-4326-be47-3c6b9ffcb715)
--       6. Eco Park (New Town)                  (2af115b3-06b3-4f16-baae-e6f2689d0567)
--       7. Chinar Park Metro Station            (5f9ee42f-828f-4ea5-bfca-b7ead736bf0d)
--          [PRESERVES operational_status = 'UNDER_CONSTRUCTION' & coordinates]
--
-- EXPLICITLY EXCLUDED FROM THIS FILE (11 OF 18 EXISTING POIs):
--   * Batch 2 (6 Candidate Coordinates Requiring Admin Review — separate SQL file):
--       945a9ed3-09ba-49de-8b31-641ffc48442e  Salt Lake Sector V Metro Station
--       9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8  Biswa Bangla Gate (Kolkata Gate)
--       603ade66-85c9-4b28-ba28-36b9c0413c41  Axis Mall New Town
--       826eb3f1-e588-4d03-8adc-f42b76e74cf0  Apollo Multispeciality Hospitals
--       2b8cf5a9-6aff-4d7c-8837-a512ec697daf  TCS Gitanjali Park SEZ
--       a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf  Mother's Wax Museum
--   * Held Records (5 Records Excluded Pending Manual Verification):
--       594e4cc2-e0b8-4f52-a059-e27d2c962d5d  City Centre 2 Rajarhat (NEEDS_MANUAL_VERIFICATION)
--       2bdb15c0-758d-4ece-9614-2f8b56571f1c  DLF IT Park New Town (DLF 1 vs DLF 2 identity)
--       8261f18c-e005-425e-af9e-b1a62403f37d  Ecospace Business Park (campus vs MAR entrance)
--       d01e5349-1ac4-4b86-ab32-7c0ac87ca163  Bhagirathi Neotia Woman & Child Care Centre (entrance/identity)
--       d0e0b498-c337-44de-94ec-795bcc3855a7  DPS New Town (Delhi Public School) (entrance/identity)
--
-- GOVERNANCE SAFEGUARDS:
--   * Strictly transactional (BEGIN ... COMMIT); ANY precondition or row-count mismatch
--     raises an exception and rolls back the entire batch automatically.
--   * Does NOT set last_verified_at = NOW(); preserves NULL until field/entrance admin sign-off.
--   * Does NOT assign CURATED_VERIFIED to any third-party/aggregator-sourced coordinate.
--   * Invalidates project_place_routes ONLY for the 3 UUIDs whose coordinates change.
-- ============================================================================

BEGIN;

-- 1. Capture BEFORE snapshot for audit trail
CREATE TEMP TABLE _poi_stage1_batch1_audit (
  audit_phase        TEXT NOT NULL,
  place_id           UUID NOT NULL,
  name               TEXT NOT NULL,
  change_type        TEXT NOT NULL,
  latitude           DOUBLE PRECISION NOT NULL,
  longitude          DOUBLE PRECISION NOT NULL,
  corridor           TEXT,
  operational_status TEXT,
  importance_tier    TEXT,
  source_provider    TEXT,
  is_verified        BOOLEAN,
  last_verified_at   TIMESTAMPTZ,
  data_provenance    TEXT
) ON COMMIT DROP;

INSERT INTO _poi_stage1_batch1_audit
SELECT
  'BEFORE',
  id,
  name,
  CASE
    WHEN id IN (
      '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid,
      'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid,
      '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid
    ) THEN 'COORD_AND_METADATA'
    ELSE 'METADATA_ONLY_COORDS_PRESERVED'
  END,
  latitude,
  longitude,
  corridor,
  operational_status,
  importance_tier,
  source_provider,
  is_verified,
  last_verified_at,
  data_provenance
FROM places
WHERE id IN (
  '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid,
  'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid,
  '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid,
  '603e0015-71e0-461c-87b5-502a0608cab7'::uuid,
  '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid,
  '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid,
  '5f9ee42f-828f-4ea5-bfca-b7ead736bf0d'::uuid
);

-- 2. Execute precondition-guarded updates with strict row-count assertions (rollback on any mismatch)
DO $$
DECLARE
  v_total_places     INTEGER;
  v_audit_before     INTEGER;
  v_updated          INTEGER;
  v_total_updated    INTEGER := 0;
  v_routes_deleted   INTEGER := 0;
BEGIN
  -- Global baseline sanity check
  SELECT COUNT(*) INTO v_total_places FROM places;
  IF v_total_places <> 18 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 18 rows in places, found %', v_total_places;
  END IF;

  SELECT COUNT(*) INTO v_audit_before FROM _poi_stage1_batch1_audit WHERE audit_phase = 'BEFORE';
  IF v_audit_before <> 7 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 7 Batch 1 target UUIDs in places, found %', v_audit_before;
  END IF;

  -- --------------------------------------------------------------------------
  -- PART 1: 3 Coordinate + Governance Updates (Class B: VERIFIED_FACILITY_OR_CAMPUS_REFERENCE)
  -- --------------------------------------------------------------------------

  -- 1/7: The Newtown School (~1.22 km S fix -> Plot DD 257, Action Area I)
  UPDATE places
  SET
    latitude         = 22.570910,
    longitude        = 88.468766,
    corridor         = 'action-area-1',
    importance_tier  = 'PRIMARY',
    source_provider  = 'OFFICIAL_INSTITUTION',
    data_provenance  = '[CLASS=B:VERIFIED_FACILITY_OR_CAMPUS_REFERENCE] [REF=CAMPUS_PLOT] Premises 01-0279, Plot DD 257, Action Area I, New Town (ntskolkata.org + Wikipedia; main gate pin pending admin entrance survey)',
    updated_at       = NOW()
  WHERE id = '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid
    AND name = 'The Newtown School'
    AND ABS(latitude  - 22.581500) < 0.000001
    AND ABS(longitude - 88.465500) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for The Newtown School (129765c2-7ab4-43c4-9fc2-507b342db922): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 2/7: Tata Medical Center (~1.91 km WSW fix -> 14 MAR E-W, New Town)
  UPDATE places
  SET
    latitude         = 22.576100,
    longitude        = 88.473100,
    corridor         = 'action-area-1',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'OFFICIAL_INSTITUTION',
    data_provenance  = '[CLASS=B:VERIFIED_FACILITY_OR_CAMPUS_REFERENCE] [REF=HOSPITAL_CAMPUS] 14 Major Arterial Road (E-W), New Town, Kolkata 700160 (TMC official address + Wikipedia; vehicle entrance pin pending admin entrance survey)',
    updated_at       = NOW()
  WHERE id = 'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid
    AND name = 'Tata Medical Center'
    AND ABS(latitude  - 22.583500) < 0.000001
    AND ABS(longitude - 88.489900) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Tata Medical Center (b7184d1f-2274-493c-84ba-7663e87d39a1): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 3/7: St. Xavier's University New Town (~3.97 km S fix + corridor action-area-3)
  UPDATE places
  SET
    latitude         = 22.561900,
    longitude        = 88.487500,
    corridor         = 'action-area-3',
    importance_tier  = 'PRIMARY',
    source_provider  = 'OFFICIAL_INSTITUTION',
    data_provenance  = '[CLASS=B:VERIFIED_FACILITY_OR_CAMPUS_REFERENCE] [REF=UNIVERSITY_CAMPUS] Action Area IIIB, New Town, Kolkata 700160 (sxuk.edu.in + Wikipedia; main gate pin pending admin entrance survey)',
    updated_at       = NOW()
  WHERE id = '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid
    AND name = 'St. Xavier''s University New Town'
    AND ABS(latitude  - 22.597500) < 0.000001
    AND ABS(longitude - 88.490500) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for St. Xavier''s University New Town (7aeb8ab1-00fe-41be-be27-4fd532b17fff): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- --------------------------------------------------------------------------
  -- PART 2: 4 Preserved-Coordinate Metadata-Only Updates (ZERO coordinate changes)
  -- --------------------------------------------------------------------------

  -- 4/7: Netaji Subhash Chandra Bose International Airport (CCU) — preserve coords (~0.12 km from T2 forecourt)
  UPDATE places
  SET
    corridor         = 'dum-dum',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=TERMINAL_FORECOURT] Stored 22.6547,88.4467 within ~0.12 km of Terminal 2 forecourt (airport-data.com reference); coordinates unchanged; official AAI verification pending',
    updated_at       = NOW()
  WHERE id = '603e0015-71e0-461c-87b5-502a0608cab7'::uuid
    AND name = 'Netaji Subhash Chandra Bose International Airport (CCU)'
    AND ABS(latitude  - 22.654700) < 0.000001
    AND ABS(longitude - 88.446700) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for CCU Airport (603e0015-71e0-461c-87b5-502a0608cab7): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 5/7: Karunamoyee Central Bus Terminus — preserve coords (~0.08 km alignment)
  UPDATE places
  SET
    corridor         = 'salt-lake',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=TRANSIT_HUB] Stored 22.5867,88.4208 within ~0.08 km of Karunamoyee hub (Wikipedia reference); coordinates unchanged',
    updated_at       = NOW()
  WHERE id = '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid
    AND name = 'Karunamoyee Central Bus Terminus'
    AND ABS(latitude  - 22.586700) < 0.000001
    AND ABS(longitude - 88.420800) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Karunamoyee Central Bus Terminus (05ab7f10-2a11-4326-be47-3c6b9ffcb715): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 6/7: Eco Park (New Town) — preserve coords (~0.07 km alignment)
  UPDATE places
  SET
    corridor         = 'action-area-2',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[PRESERVED_COORDS] [REF=PARK_FACILITY] Stored 22.6022,88.4674 within ~0.07 km of audited reference; coordinates unchanged',
    updated_at       = NOW()
  WHERE id = '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid
    AND name = 'Eco Park (New Town)'
    AND ABS(latitude  - 22.602200) < 0.000001
    AND ABS(longitude - 88.467400) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Eco Park (2af115b3-06b3-4f16-baae-e6f2689d0567): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 7/7: Chinar Park Metro Station — PRESERVE UNDER_CONSTRUCTION & coords; set corridor = chinar-park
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
    AND ABS(latitude  - 22.625000) < 0.000001
    AND ABS(longitude - 88.441000) < 0.000001
    AND operational_status = 'UNDER_CONSTRUCTION';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Chinar Park Metro Station (5f9ee42f-828f-4ea5-bfca-b7ead736bf0d): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  IF v_total_updated <> 7 THEN
    RAISE EXCEPTION 'ASSERTION FAILED: expected exactly 7 updated rows in Batch 1, got %', v_total_updated;
  END IF;

  -- --------------------------------------------------------------------------
  -- PART 3: Scoped Route-Cache Invalidation (ONLY for the 3 coordinate-changing UUIDs)
  -- --------------------------------------------------------------------------
  DELETE FROM project_place_routes
  WHERE place_id IN (
    '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid, -- The Newtown School
    'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid, -- Tata Medical Center
    '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid  -- St. Xavier's University New Town
  );
  GET DIAGNOSTICS v_routes_deleted = ROW_COUNT;

  RAISE NOTICE 'Batch 1 assertions passed: % places updated (3 coord fixes, 4 metadata-only preserved); % cached routes invalidated.',
    v_total_updated, v_routes_deleted;
END $$;

-- 3. Capture AFTER snapshot & emit paired before/after audit output
INSERT INTO _poi_stage1_batch1_audit
SELECT
  'AFTER',
  id,
  name,
  CASE
    WHEN id IN (
      '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid,
      'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid,
      '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid
    ) THEN 'COORD_AND_METADATA'
    ELSE 'METADATA_ONLY_COORDS_PRESERVED'
  END,
  latitude,
  longitude,
  corridor,
  operational_status,
  importance_tier,
  source_provider,
  is_verified,
  last_verified_at,
  data_provenance
FROM places
WHERE id IN (
  '129765c2-7ab4-43c4-9fc2-507b342db922'::uuid,
  'b7184d1f-2274-493c-84ba-7663e87d39a1'::uuid,
  '7aeb8ab1-00fe-41be-be27-4fd532b17fff'::uuid,
  '603e0015-71e0-461c-87b5-502a0608cab7'::uuid,
  '05ab7f10-2a11-4326-be47-3c6b9ffcb715'::uuid,
  '2af115b3-06b3-4f16-baae-e6f2689d0567'::uuid,
  '5f9ee42f-828f-4ea5-bfca-b7ead736bf0d'::uuid
);

SELECT
  b.place_id,
  b.name,
  b.change_type,
  b.latitude          AS before_lat,
  b.longitude         AS before_lng,
  a.latitude          AS after_lat,
  a.longitude         AS after_lng,
  b.corridor          AS before_corridor,
  a.corridor          AS after_corridor,
  b.importance_tier   AS before_tier,
  a.importance_tier   AS after_tier,
  b.source_provider   AS before_provider,
  a.source_provider   AS after_provider,
  a.operational_status,
  a.is_verified,
  a.last_verified_at,
  a.data_provenance
FROM _poi_stage1_batch1_audit b
JOIN _poi_stage1_batch1_audit a
  ON a.place_id = b.place_id
 AND b.audit_phase = 'BEFORE'
 AND a.audit_phase = 'AFTER'
ORDER BY b.change_type, b.name;

COMMIT;
