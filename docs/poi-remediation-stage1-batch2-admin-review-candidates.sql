-- ============================================================================
-- GREAT HOMES V2 — POI REMEDIATION STAGE 1 — BATCH 2
-- Candidate Coordinate Corrections Requiring Authorized Admin Review
--
-- STATUS:             BLOCKED_PENDING_APPROVAL + REQUIRES_ADMIN_REVIEW
--                     (DO NOT AUTO-EXECUTE; AUTHORIZED ADMIN SIGN-OFF REQUIRED)
-- TARGET ENVIRONMENT: Neon Preview test_DB ONLY (ep-falling-thunder-b36ql61c)
-- PREREQUISITE:       drizzle/0017_location_connectivity_governance.sql applied
-- SOURCE OF TRUTH:    docs/location-verification-ledger-and-proposals.md (Section 2)
--
-- RATIONALE FOR SEPARATION FROM BATCH 1:
--   Each of the 6 POIs below exhibits clear coordinate drift (~0.66 km to ~1.02 km)
--   in the legacy seed, but its proposed replacement coordinate in Section 2.2 is
--   backed ONLY by a single third-party or crowd-mapped reference (Wikipedia,
--   Mapcarta, Wikimapia, maptons.com, or museumsofindia.org) without direct
--   official-site coordinate confirmation or entrance verification.
--
--   Per Stage 1 Governance Rules:
--     * Classified as C: CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW.
--     * source_provider MUST remain 'LEGACY_SEED' (NEVER assigned 'CURATED_VERIFIED'
--       or 'OFFICIAL_*' based solely on Wikipedia/Mapcarta/Wikimapia/maptons).
--     * last_verified_at MUST remain NULL until an authorized admin confirms
--       each pin against authoritative evidence.
--     * Invalidates project_place_routes ONLY for the 6 coordinate-changing UUIDs.
--
-- SCOPE SUMMARY (6 OF 18 EXISTING POIs):
--   1. Salt Lake Sector V Metro Station   (945a9ed3-09ba-49de-8b31-641ffc48442e)
--   2. Biswa Bangla Gate (Kolkata Gate)   (9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8)
--   3. Axis Mall New Town                 (603ade66-85c9-4b28-ba28-36b9c0413c41)
--   4. Apollo Multispeciality Hospitals   (826eb3f1-e588-4d03-8adc-f42b76e74cf0)
--   5. TCS Gitanjali Park SEZ             (2b8cf5a9-6aff-4d7c-8837-a512ec697daf)
--   6. Mother's Wax Museum                (a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf)
--
-- EXPLICITLY EXCLUDED HELD RECORDS (NEVER TOUCHED BY THIS FILE):
--   * 594e4cc2-e0b8-4f52-a059-e27d2c962d5d  City Centre 2 Rajarhat (NEEDS_MANUAL_VERIFICATION)
--   * 2bdb15c0-758d-4ece-9614-2f8b56571f1c  DLF IT Park New Town (DLF 1 vs DLF 2)
--   * 8261f18c-e005-425e-af9e-b1a62403f37d  Ecospace Business Park (campus vs MAR entrance)
--   * d01e5349-1ac4-4b86-ab32-7c0ac87ca163  Bhagirathi Neotia Woman & Child Care Centre
--   * d0e0b498-c337-44de-94ec-795bcc3855a7  DPS New Town (Delhi Public School)
-- ============================================================================

BEGIN;

-- 1. Capture BEFORE snapshot for audit trail
CREATE TEMP TABLE _poi_stage1_batch2_audit (
  audit_phase        TEXT NOT NULL,
  place_id           UUID NOT NULL,
  name               TEXT NOT NULL,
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

INSERT INTO _poi_stage1_batch2_audit
SELECT
  'BEFORE',
  id,
  name,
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
  '945a9ed3-09ba-49de-8b31-641ffc48442e'::uuid,
  '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8'::uuid,
  '603ade66-85c9-4b28-ba28-36b9c0413c41'::uuid,
  '826eb3f1-e588-4d03-8adc-f42b76e74cf0'::uuid,
  '2b8cf5a9-6aff-4d7c-8837-a512ec697daf'::uuid,
  'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf'::uuid
);

-- 2. Execute precondition-guarded candidate updates with strict row-count assertions
DO $$
DECLARE
  v_total_places     INTEGER;
  v_audit_before     INTEGER;
  v_updated          INTEGER;
  v_total_updated    INTEGER := 0;
  v_routes_deleted   INTEGER := 0;
BEGIN
  SELECT COUNT(*) INTO v_total_places FROM places;
  IF v_total_places <> 18 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 18 rows in places, found %', v_total_places;
  END IF;

  SELECT COUNT(*) INTO v_audit_before FROM _poi_stage1_batch2_audit WHERE audit_phase = 'BEFORE';
  IF v_audit_before <> 6 THEN
    RAISE EXCEPTION 'PRECONDITION FAILED: expected 6 Batch 2 target UUIDs in places, found %', v_audit_before;
  END IF;

  -- 1/6: Salt Lake Sector V Metro Station (~0.66 km NNW; Wikipedia only)
  UPDATE places
  SET
    latitude         = 22.581310,
    longitude        = 88.429820,
    corridor         = 'sector-v',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=STATION_BOX] Kolkata Metro Green Line Sector V Station (Wikipedia 22d34m53sN 88d25m47sE only; confirm station entry gate & official KMRCL datum)',
    updated_at       = NOW()
  WHERE id = '945a9ed3-09ba-49de-8b31-641ffc48442e'::uuid
    AND name = 'Salt Lake Sector V Metro Station'
    AND ABS(latitude  - 22.576000) < 0.000001
    AND ABS(longitude - 88.432800) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Salt Lake Sector V Metro Station (945a9ed3-09ba-49de-8b31-641ffc48442e): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 2/6: Biswa Bangla Gate (Kolkata Gate) (~1.02 km SSE; Wikipedia only)
  UPDATE places
  SET
    latitude         = 22.579400,
    longitude        = 88.472200,
    corridor         = 'action-area-1',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=LANDMARK_INTERSECTION] Major Arterial Road Narkelbagan Crossing (Wikipedia only; pending admin visual pin check)',
    updated_at       = NOW()
  WHERE id = '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8'::uuid
    AND name = 'Biswa Bangla Gate (Kolkata Gate)'
    AND ABS(latitude  - 22.587800) < 0.000001
    AND ABS(longitude - 88.468200) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Biswa Bangla Gate (9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 3/6: Axis Mall New Town (~0.66 km S; Mapcarta only)
  UPDATE places
  SET
    latitude         = 22.579600,
    longitude        = 88.459900,
    corridor         = 'action-area-1',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=BUILDING_FOOTPRINT] Block CF, Action Area I, New Town (Mapcarta only; vehicle drop-off entrance pending admin review)',
    updated_at       = NOW()
  WHERE id = '603ade66-85c9-4b28-ba28-36b9c0413c41'::uuid
    AND name = 'Axis Mall New Town'
    AND ABS(latitude  - 22.585500) < 0.000001
    AND ABS(longitude - 88.459200) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Axis Mall New Town (603ade66-85c9-4b28-ba28-36b9c0413c41): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 4/6: Apollo Multispeciality Hospitals (~0.67 km NNW; maptons.com only)
  UPDATE places
  SET
    latitude         = 22.573300,
    longitude        = 88.401000,
    corridor         = 'salt-lake',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=FACILITY_REFERENCE] 58 Canal Circular Rd, Kadapara (maptons.com only; main hospital entrance on Canal Circular Rd pending admin review)',
    updated_at       = NOW()
  WHERE id = '826eb3f1-e588-4d03-8adc-f42b76e74cf0'::uuid
    AND name = 'Apollo Multispeciality Hospitals'
    AND ABS(latitude  - 22.568200) < 0.000001
    AND ABS(longitude - 88.404500) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Apollo Multispeciality Hospitals (826eb3f1-e588-4d03-8adc-f42b76e74cf0): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 5/6: TCS Gitanjali Park SEZ (~0.86 km NE + corridor action-area-2; Wikimapia only)
  UPDATE places
  SET
    latitude         = 22.582200,
    longitude        = 88.485300,
    corridor         = 'action-area-2',
    importance_tier  = 'MAJOR_HUB',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=CAMPUS_CENTROID] Action Area II, New Town (Wikimapia only; SEZ security entrance gate pending admin review)',
    updated_at       = NOW()
  WHERE id = '2b8cf5a9-6aff-4d7c-8837-a512ec697daf'::uuid
    AND name = 'TCS Gitanjali Park SEZ'
    AND ABS(latitude  - 22.577200) < 0.000001
    AND ABS(longitude - 88.478900) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for TCS Gitanjali Park SEZ (2b8cf5a9-6aff-4d7c-8837-a512ec697daf): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  -- 6/6: Mother's Wax Museum (~0.82 km E + corridor action-area-2; museumsofindia.org only)
  UPDATE places
  SET
    latitude         = 22.599400,
    longitude        = 88.472100,
    corridor         = 'action-area-2',
    importance_tier  = 'PRIMARY',
    source_provider  = 'LEGACY_SEED',
    data_provenance  = '[CLASS=C:CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW] [REF=FACILITY_REFERENCE] Action Area II beside Eco Park (museumsofindia.org only; public entrance gate pending admin review)',
    updated_at       = NOW()
  WHERE id = 'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf'::uuid
    AND name = 'Mother''s Wax Museum'
    AND ABS(latitude  - 22.601500) < 0.000001
    AND ABS(longitude - 88.464500) < 0.000001
    AND operational_status = 'OPERATIONAL';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PRECONDITION/ROW-COUNT MISMATCH for Mother''s Wax Museum (a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf): updated % rows, expected 1', v_updated;
  END IF;
  v_total_updated := v_total_updated + v_updated;

  IF v_total_updated <> 6 THEN
    RAISE EXCEPTION 'ASSERTION FAILED: expected exactly 6 updated rows in Batch 2, got %', v_total_updated;
  END IF;

  -- --------------------------------------------------------------------------
  -- PART 3: Scoped Route-Cache Invalidation (ONLY for these 6 coordinate-changing UUIDs)
  -- --------------------------------------------------------------------------
  DELETE FROM project_place_routes
  WHERE place_id IN (
    '945a9ed3-09ba-49de-8b31-641ffc48442e'::uuid, -- Salt Lake Sector V Metro Station
    '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8'::uuid, -- Biswa Bangla Gate (Kolkata Gate)
    '603ade66-85c9-4b28-ba28-36b9c0413c41'::uuid, -- Axis Mall New Town
    '826eb3f1-e588-4d03-8adc-f42b76e74cf0'::uuid, -- Apollo Multispeciality Hospitals
    '2b8cf5a9-6aff-4d7c-8837-a512ec697daf'::uuid, -- TCS Gitanjali Park SEZ
    'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf'::uuid  -- Mother's Wax Museum
  );
  GET DIAGNOSTICS v_routes_deleted = ROW_COUNT;

  RAISE NOTICE 'Batch 2 assertions passed: % candidate places updated (all LEGACY_SEED, last_verified_at preserved NULL); % cached routes invalidated.',
    v_total_updated, v_routes_deleted;
END $$;

-- 3. Capture AFTER snapshot & emit paired before/after audit output
INSERT INTO _poi_stage1_batch2_audit
SELECT
  'AFTER',
  id,
  name,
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
  '945a9ed3-09ba-49de-8b31-641ffc48442e'::uuid,
  '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8'::uuid,
  '603ade66-85c9-4b28-ba28-36b9c0413c41'::uuid,
  '826eb3f1-e588-4d03-8adc-f42b76e74cf0'::uuid,
  '2b8cf5a9-6aff-4d7c-8837-a512ec697daf'::uuid,
  'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf'::uuid
);

SELECT
  b.place_id,
  b.name,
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
  a.is_verified,
  a.last_verified_at,
  a.data_provenance
FROM _poi_stage1_batch2_audit b
JOIN _poi_stage1_batch2_audit a
  ON a.place_id = b.place_id
 AND b.audit_phase = 'BEFORE'
 AND a.audit_phase = 'AFTER'
ORDER BY b.name;

COMMIT;
