# Great Homes V2 — Location Verification Ledger & SQL Remediation Proposals

**Status:** `BLOCKED_PENDING_APPROVAL` (READ-ONLY AUDIT — ZERO DATABASE WRITES EXECUTED)  
**Target Environment:** Neon Preview `test_DB` first; Production only after explicit human sign-off  
**Audit Source:** Live Preview server (`http://127.0.0.1:3000`) read-only endpoints + repository seed inspection + cited external coordinate verification  
**Prerequisite Schema Migration:** `drizzle/0017_location_connectivity_governance.sql` (`BLOCKED_PENDING_APPROVAL`)

---

## Executive Summary

| Domain | Count Audited | Key Findings |
|---|---:|---|
| **Published Projects** | **47** | `0` verified (`VERIFIED_PROJECT_LOCATION`), `16` unverified project coords (`UNVERIFIED_COORDINATES`), `28` centroid-derived (`APPROXIMATE_LOCATION`, including `1` centroid copy: `Vinayak Amara`), `3` missing coordinates (`LOCATION_UNAVAILABLE`, linked to `west-bengal`). Cross-river anomaly flagged on `Merlin imperia` (`22.691696, 88.35672` places site east of Hooghly River vs Konnagar `22.7032, 88.3185`). |
| **Existing POIs** | **18** | `17` operational POIs visible via `/api/places/nearby`; `1` POI (`Chinar Park Metro Station`) excluded at runtime as `UNDER_CONSTRUCTION`. Verified coordinate drift ranges from `~0.1 km` to `~1.9 km` (including **City Centre 2 Rajarhat** ~1.0 km SSE drift and **The Newtown School** ~1.2 km S drift; **Tata Medical Center** ~1.9 km WSW drift). |
| **Locations (Howrah & Hooghly)** | **3 existing** | `howrah` (`08114d7f-8464-4cfc-b1e9-e003bf6eceeb`) and `hooghly` (`5e257781-8f81-4da8-89df-81b3d799dec2`) have `parent_id = NULL` instead of `west-bengal` (`2317bf56-2d2d-49e8-8b92-e013e55e6269`), and `hooghly` has `NULL, NULL` centroid coordinates. Only `konnagar` exists beneath `hooghly`. |

---

## Section 1 — Published Projects Coordinate Audit (All 47 Projects)

### 1.1 Breakdown by 4-State Governance Status (`locationStatus`)

1. **`VERIFIED_PROJECT_LOCATION`:** `0` projects (none have verified provenance fields yet; legacy `latitude`/`longitude` are never auto-promoted).
2. **`UNVERIFIED_COORDINATES` (`coordSource = PROJECT` without verification):** `16` projects.
3. **`APPROXIMATE_LOCATION` (`coordSource = LOCATION` or centroid copy):** `28` projects (`27` null project coords falling back to locality centroid + `1` exact centroid copy: `Vinayak Amara`).
4. **`LOCATION_UNAVAILABLE` (`coordSource = NONE`):** `3` projects (`Sansara`, `Srijan Spacia`, `DTC Good Earth`, all linked to `west-bengal` with `NULL, NULL`).

### 1.2 Complete 47-Project Ledger

| # | Project Name | Slug | UUID | Locality Slug | Stored Project Coords | Locality Coords | Runtime Status | Audit Flag / Next Action |
|---:|---|---|---|---|---|---|---|---|
| 1 | Ascon Advika | `ascon-advika` | `6dbfeada-95fe-48f2-88fe-e0263543a3a9` | `new-town` | `null, null` (resolved `22.5958, 88.4797`) | `22.5958, 88.4797` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 2 | Loharuka Urban Vista | `loharuka-urban-vista` | `89f3ab64-ba06-4991-a423-8312240fb903` | `rajarhat` | `null, null` (resolved `22.622, 88.473`) | `22.622, 88.473` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 3 | Diamond Empyrean | `diamond-empyrean` | `2495ad09-c005-436b-a2b1-a1ac89775b0c` | `alipore` | `null, null` (resolved `22.53, 88.329`) | `22.53, 88.329` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 4 | PS Aroha | `ps-aroha` | `dbc833ab-6083-4b8d-b123-6b8773300e36` | `new-town` | `22.581934, 88.505969` | `22.5958, 88.4797` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 5 | Merlin Elements | `merlin-element` | `553d37fc-55b8-41b7-89e0-3f79375c832f` | `tollygunge` | `null, null` (resolved `22.499, 88.345`) | `22.499, 88.345` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 6 | Forum Estates | `forum-estates` | `30bda0de-7f92-4579-8f14-3d479f0b5537` | `new-town` | `22.608132, 88.478587` | `22.5958, 88.4797` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 7 | Loharuka Green Dale | `loharuka-green-dale` | `e3adb8a7-83fd-44a2-92e5-76e6855438be` | `action-area-2` | `22.624551, 88.468312` | `22.584, 88.486` | `UNVERIFIED_COORDINATES` | Coords sit ~4.9 km NW of Action Area II centroid (Rajarhat border); review pin & locality |
| 8 | Ananta at Dream Gurukul | `ananta-at-dream-gurukul` | `eb2797f0-9228-4c4b-a6da-3661389b7889` | `madhyamgram` | `22.677191, 88.458804` | `22.6894, 88.4459` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 9 | Merlin 5th Avenue | `merlin-5th-avenue` | `c741d4fe-6052-4f9a-a831-f873e4331a03` | `sector-v` | `22.565646, 88.448117` | `22.575, 88.434` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 10 | PS The Balmoral | `ps-the-balmoral` | `0b2ac1c4-9930-43b2-9812-f1ae2c51af40` | `elgin` | `22.546725, 88.353051` | `22.53894, 88.350545` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 11 | Antares | `antares` | `8348a43f-da97-46db-a00d-9f76481fd70d` | `rashbehari` | `null, null` (resolved `22.524, 88.349`) | `22.524, 88.349` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 12 | Jade Grove | `jade-grove` | `5c7a1e4e-e964-4d77-b84f-4d1445f4216e` | `central-kolkata` | `null, null` (resolved `22.566, 88.351`) | `22.566, 88.351` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 13 | Sansara | `sansara` | `bcd69fe9-5e87-4926-84a5-f7bfd70e2199` | `west-bengal` | `null, null` | `null, null` | `LOCATION_UNAVAILABLE` | Assign specific Howrah/Kolkata locality + verified project pin |
| 14 | Quintessa | `quintessa` | `21edd415-010a-4ca6-b519-96b9c334c53d` | `kankurgachi` | `null, null` (resolved `22.578, 88.397`) | `22.578, 88.397` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 15 | Merlin Niyasa | `merlin-niyasa` | `5b14916c-c6b7-49f9-a7cb-31027615da25` | `em-bypass` | `null, null` (resolved `22.513, 88.4`) | `22.513, 88.4` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 16 | Merlin Ivy | `merlin-ivy` | `2f97d794-74d8-4a33-a444-8c2cd444b9c5` | `em-bypass` | `null, null` (resolved `22.513, 88.4`) | `22.513, 88.4` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 17 | Merlin Arama | `merlin-arama` | `6d9e1c6f-62ad-4938-bed0-83796f55d3af` | `new-alipore-block-a` | `null, null` (resolved `22.515, 88.323`) | `22.515, 88.323` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 18 | Merlin Azure | `merlin-azure` | `e75b02f0-20bc-4c03-b1b5-9fa2d8a59292` | `park-street` | `null, null` (resolved `22.553, 88.352`) | `22.553, 88.352` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 19 | Merlin imperia | `merlin-imperia` | `57b00b72-a91f-40b2-a262-28564435e372` | `konnagar` | `22.691696, 88.35672` | `22.7032, 88.3185` | `UNVERIFIED_COORDINATES` | **CRITICAL ANOMALY (`NEEDS_MANUAL_VERIFICATION`):** `88.35672` sits east of Hooghly River (~4.1 km ESE of Konnagar GT Road). Verify GT Road Konnagar site coords before publishing pin. |
| 20 | Merlin Skygaze | `merlin-skygaze` | `08bbfc66-150d-4336-98bd-1a4336e02487` | `sonarpur` | `null, null` (resolved `22.448, 88.391`) | `22.448, 88.391` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 21 | Merlin Serenia | `merlin-serenia` | `a32dd893-5282-46d8-9bb2-22d2c9742529` | `sinthee` | `null, null` (resolved `22.634, 88.378`) | `22.634, 88.378` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 22 | Merlin Lakescape | `merlin-lakescape` | `884be12e-f2b0-4270-aaca-6d13a4f0740d` | `rajarhat` | `null, null` (resolved `22.622, 88.473`) | `22.622, 88.473` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 23 | Merlin Avana | `merlin-avana` | `02744a20-2615-4827-8d67-a72db0694140` | `tollygunge-metro` | `null, null` (resolved `22.498, 88.346`) | `22.498, 88.346` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 24 | Vinayak Amara | `vinayak-amara` | `aaeae29f-9689-4ba9-9a7d-2ac1ca3f0ce8` | `action-area-2` | `22.584, 88.486` (**centroid copy**) | `22.584, 88.486` | `APPROXIMATE_LOCATION` | **CENTROID COPY DETECTED:** Runtime downgrades to `APPROXIMATE_LOCATION`; replace with real site pin |
| 25 | Peerless Trayam | `peerless-trayam` | `f1281204-d564-4772-affc-e49186789338` | `action-area-1` | `null, null` (resolved `22.589, 88.468`) | `22.589, 88.468` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 26 | PS One 10 | `ps-one-10` | `ee91afa8-da9a-468a-86d5-01b9f316eb68` | `action-area-1` | `null, null` (resolved `22.589, 88.468`) | `22.589, 88.468` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 27 | Park Unizen | `park-unizen` | `8214ce25-7bf3-4714-b4a6-0ebb239bb87d` | `em-bypass` | `null, null` (resolved `22.513, 88.4`) | `22.513, 88.4` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 28 | Ambuja Uttalika | `ambuja-uttalika` | `dce12a40-e32d-4d5f-80d9-f8f9a21f7dd1` | `em-bypass` | `null, null` (resolved `22.513, 88.4`) | `22.513, 88.4` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 29 | Ambuja Urvisha | `ambuja-urvisha` | `3636e4d9-cb73-49bf-973d-485dee8834c0` | `action-area-1` | `22.5842, 88.4472` | `22.589, 88.468` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 30 | Ambuja Utpalaa | `ambuja-utpalaa` | `308bf654-abee-428e-99bb-306487b0d907` | `em-bypass` | `22.522357, 88.411694` | `22.513, 88.4` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 31 | Ambuja Udyatt | `ambuja-udyatt` | `fc90aa85-d862-49ae-9698-db5c22d93b6f` | `em-bypass` | `null, null` (resolved `22.513, 88.4`) | `22.513, 88.4` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 32 | Srijan Spacia | `srijan-spacia` | `d8914b08-041b-42cd-9e17-ea21bdf35a2e` | `west-bengal` | `null, null` | `null, null` | `LOCATION_UNAVAILABLE` | Assign specific locality + verified project pin |
| 33 | DTC Good Earth | `dtc-good-earth` | `001257e1-9673-4fc0-8df7-2d5917a80318` | `west-bengal` | `null, null` | `null, null` | `LOCATION_UNAVAILABLE` | Assign specific locality + verified project pin |
| 34 | Soham Pravya | `soham-pravya` | `014dc797-fc7a-4759-a523-6edb7f4552ae` | `rajarhat` | `null, null` (resolved `22.622, 88.473`) | `22.622, 88.473` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 35 | Salarpuria Inspire | `salarpuria-inspire` | `a17a029f-0581-4924-a388-dd61654889c9` | `new-town` | `22.630858, 88.453511` | `22.5958, 88.4797` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure; currently gated from nearby/routing |
| 36 | The Preserve | `the-preserve` | `2d43bcb5-7909-4469-a10f-43689ce84f94` | `new-town` | `null, null` (resolved `22.5958, 88.4797`) | `22.5958, 88.4797` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 37 | DTC Downtown | `dtc-downtown` | `75a6b127-1afb-4e11-85e9-dfa327a96067` | `rajarhat` | `22.628462, 88.524129` | `22.622, 88.473` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 38 | Bhawani Paraiso | `bhawani-paraiso` | `cc8fec99-5163-4764-aeae-45229cd06b8e` | `rajarhat` | `22.631304, 88.466049` | `22.622, 88.473` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 39 | Srijan Optima | `srijan-optima` | `b1510030-374f-49e0-a7e0-5e9ef358ad18` | `rajarhat-chowmatha` | `22.630562, 88.486239` | `22.624, 88.475` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 40 | Siddha Serena | `siddha-serena` | `938a12f8-4edf-4fde-8154-315fc2287a18` | `kalikarpur` | `null, null` (resolved `22.584793, 88.505306`) | `22.584793, 88.505306` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 41 | Vinayak 21 Acres | `vinayak-21-acres` | `a248c4ce-6123-4692-a7e1-ad708d58585d` | `action-area-3b` | `null, null` (resolved `22.598, 88.499`) | `22.598, 88.499` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 42 | Town Square | `town-square` | `f15c41ce-d264-4325-a556-20ad5715bd1e` | `action-area-1d` | `null, null` (resolved `22.579, 88.482`) | `22.579, 88.482` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 43 | Sugam Crown | `sugam-crown` | `b089cedf-dd13-4490-84e2-2438fab4169c` | `sector-v` | `null, null` (resolved `22.575, 88.434`) | `22.575, 88.434` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 44 | Orbit Urban Park | `orbit-urban-park` | `9bfe2de2-1859-48c0-aaf1-9caf86091944` | `action-area-2` | `22.582212, 88.489366` | `22.584, 88.486` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 45 | Merlin F Residences | `merlin-f-residences` | `f1c33f8a-6a09-4a0f-babe-610dbc85204c` | `rajarhat` | `22.635979, 88.461694` | `22.622, 88.473` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |
| 46 | Merlin The Fourth | `merlin-the-fourth` | `0502200a-a1de-462b-876c-d3fad13ff214` | `new-town` | `null, null` (resolved `22.5958, 88.4797`) | `22.5958, 88.4797` | `APPROXIMATE_LOCATION` | Verify site pin & backfill provenance |
| 47 | Merlin Rise | `merlin-rise` | `3e799924-d53a-4f41-bdfa-86928f959f39` | `rajarhat` | `22.625274, 88.51089` | `22.622, 88.473` | `UNVERIFIED_COORDINATES` | Confirm site pin via RERA/official brochure before verifying |

### 1.3 Proposed Project Provenance Backfill SQL (`BLOCKED_PENDING_APPROVAL`)

```sql
-- ============================================================================
-- BLOCKED_PENDING_APPROVAL — DO NOT EXECUTE WITHOUT SIGN-OFF
-- Precondition: drizzle/0017_location_connectivity_governance.sql already applied
-- Notes:
--   * Never auto-promotes legacy coordinates to VERIFIED_PROJECT_LOCATION.
--   * Flags Vinayak Amara (exact locality centroid copy) as APPROXIMATE_LOCATION.
--   * Flags Merlin imperia coordinate discrepancy for mandatory manual verification.
-- ============================================================================
BEGIN;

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
  END,
  updated_at = NOW()
FROM locations l
WHERE p.location_id = l.id
  AND (p.coordinate_verification_status IS NULL OR p.coordinate_verification_status = 'LOCATION_PENDING');

UPDATE projects
SET
  coordinate_notes = 'NEEDS_MANUAL_VERIFICATION: stored longitude 88.35672 sits east of Hooghly River (~4.1 km ESE of Konnagar GT Road centroid 22.7032, 88.3185).',
  updated_at = NOW()
WHERE id = '57b00b72-a91f-40b2-a262-28564435e372';

UPDATE projects
SET
  coordinate_notes = 'CENTROID_COPY_AUDIT: stored coordinates match action-area-2 centroid (22.584, 88.486) verbatim; treated as APPROXIMATE_LOCATION until site pin verified.',
  updated_at = NOW()
WHERE id = 'aaeae29f-9689-4ba9-9a7d-2ac1ca3f0ce8';

COMMIT;
```

---

## Section 2 — Complete POI Coordinate Verification Audit (All 18 Existing POIs)

### 2.1 Root Cause Investigation — City Centre 2 (Part 6.3), The Newtown School & Special Cases (Part 6.4)

1. **City Centre 2 Rajarhat (`594e4cc2-e0b8-4f52-a059-e27d2c962d5d`) — `NEEDS_MANUAL_VERIFICATION`:**
   - **Stored `test_DB` coords:** `22.6288, 88.4485` (legacy seed; sits ~0.8–1.0 km NNW of the mall near Kaikhali/Rajarhat Main Rd).
   - **Mall / building footprint reference:** `~22.6225, 88.4501` (City Centre 2 complex in Action Area IID).
   - **Metro / Major Arterial Road frontage reference:** `~22.62103, 88.45338` (nearby City Centre 2 Metro / MAR road frontage — **distinct from the mall complex**).
   - **Main vehicle entrance:** **UNVERIFIED** — exact public vehicle drop-off/entry coordinate has not yet been field-confirmed.
   - **Governance decision (Part 6.3):** **Marked `NEEDS_MANUAL_VERIFICATION`.** We explicitly **DO NOT** substitute the Metro/MAR frontage (`22.62103, 88.45338`) for the mall POI. Retain under manual review until an authorized admin verifies the exact mall main entrance pin and approves the SQL correction.

2. **The Newtown School (`129765c2-7ab4-43c4-9fc2-507b342db922`):**
   - **Stored `test_DB` coords:** `22.5815, 88.4655`.
   - **Independent verified coords:** **`22.570910, 88.468766`** (Premises 01-0279, Plot DD 257, Action Area I, New Town, Kolkata 700156; cited via `ntskolkata.org` & Wikipedia).
   - **Discrepancy:** Stored coordinate sits **~1.2 km north** of Plot DD 257. Any historical mismatch between card distance and external Google Maps link stemmed from seeded POI coordinate drift plus mixing geodesic/cached distances against destination pin coordinates; fixed in application code (`UNVERIFIED_COORDINATES` gating + unified canonical destination coordinate plumbing + route cache invalidation) and pending POI coordinate correction below.

3. **Part 6.4 Special-Case POI Verification Governance:**
   - **DLF IT Park New Town (`2bdb15c0-758d-4ece-9614-2f8b56571f1c`):** Distinguish **DLF IT Park 1** (Block AF, Action Area I, Major Arterial Road, `~22.5825, 88.4489`) from **DLF IT Park 2** (Action Area II). Confirm exact Phase 1 vs Phase 2 identity and vehicle entrance before final sign-off (`NEEDS_MANUAL_VERIFICATION` for gate pin).
   - **Ecospace Business Park (`8261f18c-e005-425e-af9e-b1a62403f37d`):** Stored coords (`22.5840, 88.4760`) misclassify corridor as `action-area-1` (~1.4 km W of campus). True campus sits in **`action-area-2`** (`~22.5843, 88.4895`); distinguish campus centroid vs main vehicle entrance off Major Arterial Road before sign-off.
   - **Chinar Park Metro Station:** **MUST REMAIN `UNDER_CONSTRUCTION`** (Orange Line Airport Extension); excluded from operational public nearby discovery until official commercial opening.
   - **Netaji Subhash Chandra Bose International Airport (CCU):** Stored `22.6547, 88.4467` aligns within ~120 m of Terminal 2 (`22.65401, 88.44765`); keep terminal passenger forecourt reference (never aerodrome runway centroid).
   - **Bhagirathi Neotia Woman & Child Care Centre (`d01e5349-1ac4-4b86-ab32-7c0ac87ca163`):** Action Area 1D (`~22.5796, 88.4756`, ~1.25 km E of stored seed); confirm main hospital gate prior to execution.
   - **DPS New Town (`d0e0b498-c337-44de-94ec-795bcc3855a7`):** Block DG/3, Action Area I (`~22.5851, 88.4531`, ~2.09 km W of stored seed); confirm school gate prior to execution.
   - **St. Xavier's University New Town (`7aeb8ab1-00fe-41be-be27-4fd532b17fff`):** Action Area IIIB (`~22.5619, 88.4875`, ~3.97 km S of stored seed); correct corridor from `action-area-1` to **`action-area-3`**.

### 2.2 Complete 18-POI Audit Table

*Note: `Chinar Park Metro Station` is filtered out of public `/api/places/nearby` at runtime by `isEligibleOperationalPlace()` because its status resolves to `UNDER_CONSTRUCTION`; its runtime DB UUID is only exposed to staff-authenticated admin endpoints or direct DB queries (`test_DB` CLI access not exported in shell).*

| # | POI Name | UUID | Category | Stored Coords | Corridor / Locality | Operational Status | Governance Source | Verified Coords & Drift | Citation / Recommended Action |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | Netaji Subhash Chandra Bose International Airport (CCU) | `603e0015-71e0-461c-87b5-502a0608cab7` | `AIRPORT` | `22.6547, 88.4467` | `dum-dum` | `OPERATIONAL` | `OFFICIAL_TRANSIT` | `22.65401, 88.44765` (~0.12 km) | `airport-data.com` — OK (Terminal 2 forecourt alignment) |
| 2 | Chinar Park Metro Station | *Runtime-hidden (`UNDER_CONSTRUCTION`)* | `METRO` | `22.6250, 88.4410` | `rajarhat` / Rajarhat Main Rd | `UNDER_CONSTRUCTION` | `OFFICIAL_TRANSIT` | `22.6244, 88.4388` (Chinar Park intersection) | **KEEP `UNDER_CONSTRUCTION`** — Orange Line Phase 2 under construction; confirm final station box on opening |
| 3 | Salt Lake Sector V Metro Station | `945a9ed3-09ba-49de-8b31-641ffc48442e` | `METRO` | `22.5760, 88.4328` | `sector-v` | `OPERATIONAL` | `OFFICIAL_TRANSIT` | `22.58131, 88.42982` (~0.66 km NNW) | Wikipedia (`22°34'53"N 88°25'47"E`) — **Update coords** |
| 4 | Karunamoyee Central Bus Terminus | `05ab7f10-2a11-4326-be47-3c6b9ffcb715` | `TRANSIT` | `22.5867, 88.4208` | `salt-lake` | `OPERATIONAL` | `LEGACY_SEED` | `22.58638, 88.42153` (~0.08 km) | Wikipedia (Karunamoyee hub) — OK / set provenance |
| 5 | City Centre 2 Rajarhat | `594e4cc2-e0b8-4f52-a059-e27d2c962d5d` | `RETAIL` | `22.6288, 88.4485` | `rajarhat` / `action-area-2` | `OPERATIONAL` | `LEGACY_SEED` | **Mall ~`22.6225, 88.4501`; Metro/MAR frontage ~`22.62103, 88.45338`; main entrance UNVERIFIED** | **`NEEDS_MANUAL_VERIFICATION`** — Do NOT substitute Metro/frontage for mall; verify exact mall entrance pin before SQL update |
| 6 | Axis Mall New Town | `603ade66-85c9-4b28-ba28-36b9c0413c41` | `RETAIL` | `22.5855, 88.4592` | `action-area-1` | `OPERATIONAL` | `LEGACY_SEED` | **`22.5796, 88.4599`** (~0.66 km S) | Mapcarta — **Update coords** |
| 7 | Tata Medical Center | `b7184d1f-2274-493c-84ba-7663e87d39a1` | `HEALTHCARE` | `22.5835, 88.4899` | `action-area-1` (MAR E-W) | `OPERATIONAL` | `OFFICIAL_INSTITUTION` | **`22.5761, 88.4731`** (**~1.91 km WSW**) | Wikipedia (14 MAR E-W) — **CRITICAL UPDATE** |
| 8 | Apollo Multispeciality Hospitals | `826eb3f1-e588-4d03-8adc-f42b76e74cf0` | `HEALTHCARE` | `22.5682, 88.4045` | `salt-lake` | `OPERATIONAL` | `OFFICIAL_INSTITUTION` | `22.5733, 88.4010` (~0.67 km NNW) | `maptons.com` (58 Canal Circular Rd) — **Update coords** |
| 9 | Bhagirathi Neotia Woman & Child Care Centre | `d01e5349-1ac4-4b86-ab32-7c0ac87ca163` | `HEALTHCARE` | `22.5788, 88.4635` | `action-area-1` (Action Area 1D) | `OPERATIONAL` | `LEGACY_SEED` | `22.5796, 88.4756` (~1.25 km E) | `neotiahospital.com` (Action Area 1D) — **Verify gate & update** |
| 10 | DPS New Town (Delhi Public School) | `d0e0b498-c337-44de-94ec-795bcc3855a7` | `EDUCATION` | `22.5855, 88.4735` | `action-area-1` | `OPERATIONAL` | `LEGACY_SEED` | `22.5851, 88.4531` (~2.09 km W) | `dpsnewtownkolkata.com` (Block DG/3) — **Verify gate & update** |
| 11 | The Newtown School | `129765c2-7ab4-43c4-9fc2-507b342db922` | `EDUCATION` | `22.5815, 88.4655` | `action-area-1` | `OPERATIONAL` | `LEGACY_SEED` | **`22.570910, 88.468766`** (**~1.22 km S**) | `ntskolkata.org` / Wikipedia (Plot DD 257) — **CRITICAL UPDATE** |
| 12 | St. Xavier's University New Town | `7aeb8ab1-00fe-41be-be27-4fd532b17fff` | `EDUCATION` | `22.5975, 88.4905` | `action-area-1` (true corridor: `action-area-3`) | `OPERATIONAL` | `LEGACY_SEED` | **`22.5619, 88.4875`** (**~3.97 km S**) | Wikipedia / `sxuk.edu.in` (Action Area IIIB) — **CRITICAL UPDATE + corridor `action-area-3`** |
| 13 | DLF IT Park New Town | `2bdb15c0-758d-4ece-9614-2f8b56571f1c` | `COMMERCIAL` | `22.5801, 88.4552` | `action-area-1` | `OPERATIONAL` | `CURATED_VERIFIED` | `22.5825, 88.4489` (DLF 1, Block AF MAR; distinct from DLF 2 in AA-II) | **Verify DLF 1 gate vs DLF 2 identity before sign-off** |
| 14 | Ecospace Business Park | `8261f18c-e005-425e-af9e-b1a62403f37d` | `COMMERCIAL` | `22.5840, 88.4760` | `action-area-1` (true corridor: `action-area-2`) | `OPERATIONAL` | `CURATED_VERIFIED` | **`22.5843, 88.4895`** (campus center; confirm MAR main entrance) | **CRITICAL UPDATE + corridor `action-area-2` (confirm gate pin)** |
| 15 | TCS Gitanjali Park SEZ | `2b8cf5a9-6aff-4d7c-8837-a512ec697daf` | `COMMERCIAL` | `22.5772, 88.4789` | `action-area-1` (true corridor: `action-area-2`) | `OPERATIONAL` | `CURATED_VERIFIED` | `22.5822, 88.4853` (~0.86 km NE) | Wikimapia (Action Area II) — **Update coords + corridor `action-area-2`** |
| 16 | Eco Park (New Town) | `2af115b3-06b3-4f16-baae-e6f2689d0567` | `RECREATION` | `22.6022, 88.4674` | `action-area-2` | `OPERATIONAL` | `LEGACY_SEED` | `22.6023, 88.4667` (~0.07 km) | Verified — OK |
| 17 | Biswa Bangla Gate (Kolkata Gate) | `9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8` | `LANDMARK` | `22.5878, 88.4682` | `action-area-1` | `OPERATIONAL` | `LEGACY_SEED` | **`22.5794, 88.4722`** (~1.02 km SSE) | Wikipedia (Narkelbagan Crossing) — **CRITICAL UPDATE** |
| 18 | Mother's Wax Museum | `a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf` | `LANDMARK` | `22.6015, 88.4645` | `action-area-1` (true corridor: `action-area-2`) | `OPERATIONAL` | `LEGACY_SEED` | `22.5994, 88.4721` (~0.82 km E) | `museumsofindia.org` / Action Area II — **Update coords + corridor `action-area-2`** |

### 2.3 Proposed POI Coordinate & Corridor Remediation SQL (`BLOCKED_PENDING_APPROVAL`)

```sql
-- ============================================================================
-- BLOCKED_PENDING_APPROVAL — DO NOT EXECUTE WITHOUT SIGN-OFF
-- Precondition: drizzle/0017_location_connectivity_governance.sql already applied
-- Notes:
--   * Corrects verified coordinate & corridor drift across existing seeded POIs.
--   * City Centre 2 Rajarhat is INTENTIONALLY HELD as NEEDS_MANUAL_VERIFICATION
--     (do NOT substitute Metro/MAR frontage 22.62103, 88.45338 for the mall complex).
--   * Invalidates cached routes in project_place_routes for modified places.
-- ============================================================================
BEGIN;

-- City Centre 2 Rajarhat — HELD FOR MANUAL ENTRANCE VERIFICATION (Part 6.3)
-- Stored: 22.6288, 88.4485 | Mall footprint ~22.6225, 88.4501 | Metro/MAR frontage ~22.62103, 88.45338
-- Action: Annotate provenance & flag unverified until exact mall vehicle entrance is verified by admin.
UPDATE places
SET is_verified = false,
    corridor = 'rajarhat',
    source_provider = 'LEGACY_SEED',
    data_provenance = 'NEEDS_MANUAL_VERIFICATION: stored 22.6288,88.4485 drifts NNW; mall complex ~22.6225,88.4501 vs Metro frontage ~22.62103,88.45338; verify main mall entrance before re-enabling.',
    updated_at = NOW()
WHERE id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d';

-- The Newtown School (~1.2 km S fix)
UPDATE places
SET latitude = 22.570910, longitude = 88.468766,
    corridor = 'action-area-1', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = 'Premises 01-0279, Plot DD 257, Action Area I (ntskolkata.org / Wikipedia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '129765c2-7ab4-43c4-9fc2-507b342db922';

-- Tata Medical Center (~1.9 km WSW fix)
UPDATE places
SET latitude = 22.576100, longitude = 88.473100,
    corridor = 'action-area-1', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = '14 Major Arterial Road (E-W), New Town (Wikipedia / TMC)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = 'b7184d1f-2274-493c-84ba-7663e87d39a1';

-- St. Xavier's University New Town (~4.0 km S + corridor action-area-3)
UPDATE places
SET latitude = 22.561900, longitude = 88.487500,
    corridor = 'action-area-3', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = 'Action Area IIIB, New Town (sxuk.edu.in / Wikipedia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '7aeb8ab1-00fe-41be-be27-4fd532b17fff';

-- Ecospace Business Park (~1.4 km E + corridor action-area-2)
UPDATE places
SET latitude = 22.584300, longitude = 88.489500,
    corridor = 'action-area-2', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Action Area II, New Town (Mapcarta)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '8261f18c-e005-425e-af9e-b1a62403f37d';

-- TCS Gitanjali Park SEZ (+ corridor action-area-2)
UPDATE places
SET latitude = 22.582200, longitude = 88.485300,
    corridor = 'action-area-2', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Action Area II, New Town (Wikimapia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '2b8cf5a9-6aff-4d7c-8837-a512ec697daf';

-- Biswa Bangla Gate (Narkelbagan crossing ~1.0 km SSE)
UPDATE places
SET latitude = 22.579400, longitude = 88.472200,
    corridor = 'action-area-1', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Major Arterial Road Narkelbagan Crossing (Wikipedia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8';

-- Axis Mall New Town (~0.66 km S)
UPDATE places
SET latitude = 22.579600, longitude = 88.459900,
    corridor = 'action-area-1', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Block CF, Action Area I (Mapcarta)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '603ade66-85c9-4b28-ba28-36b9c0413c41';

-- Bhagirathi Neotia Woman & Child Care Centre (Action Area 1D)
UPDATE places
SET latitude = 22.579600, longitude = 88.475600,
    corridor = 'action-area-1', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = 'Action Area 1D, New Town (neotiahospital.com / maptons)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = 'd01e5349-1ac4-4b86-ab32-7c0ac87ca163';

-- DPS New Town (Block DG/3, Action Area I)
UPDATE places
SET latitude = 22.585100, longitude = 88.453100,
    corridor = 'action-area-1', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = 'Block DG/3, Action Area I (dpsnewtownkolkata.com)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = 'd0e0b498-c337-44de-94ec-795bcc3855a7';

-- DLF IT Park New Town (Block AF, MAR)
UPDATE places
SET latitude = 22.582500, longitude = 88.448900,
    corridor = 'action-area-1', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Block AF, Action Area I, MAR (Wikimapia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '2bdb15c0-758d-4ece-9614-2f8b56571f1c';

-- Salt Lake Sector V Metro Station
UPDATE places
SET latitude = 22.581310, longitude = 88.429820,
    corridor = 'sector-v', source_provider = 'OFFICIAL_TRANSIT',
    data_provenance = 'Kolkata Metro Green Line Sector V Station (Wikipedia)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '945a9ed3-09ba-49de-8b31-641ffc48442e';

-- Apollo Multispeciality Hospitals
UPDATE places
SET latitude = 22.573300, longitude = 88.401000,
    corridor = 'salt-lake', source_provider = 'OFFICIAL_INSTITUTION',
    data_provenance = '58 Canal Circular Rd, Kadapara (maptons)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = '826eb3f1-e588-4d03-8adc-f42b76e74cf0';

-- Mother's Wax Museum (Action Area II)
UPDATE places
SET latitude = 22.599400, longitude = 88.472100,
    corridor = 'action-area-2', source_provider = 'CURATED_VERIFIED',
    data_provenance = 'Action Area II beside Eco Park (museumsofindia.org)',
    last_verified_at = NOW(), updated_at = NOW()
WHERE id = 'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf';

-- Enforce UNDER_CONSTRUCTION governance on Chinar Park Metro Station
UPDATE places
SET
  corridor = 'rajarhat',
  operational_status = 'UNDER_CONSTRUCTION',
  importance_tier = 'PRIMARY',
  source_provider = 'OFFICIAL_TRANSIT',
  data_provenance = 'Kolkata Metro Orange Line Airport Extension — under construction',
  updated_at = NOW()
WHERE LOWER(TRIM(name)) = 'chinar park metro station';

-- Invalidate any stale L2 cached routes referencing updated places
DELETE FROM project_place_routes
WHERE place_id IN (
  '594e4cc2-e0b8-4f52-a059-e27d2c962d5d',
  '129765c2-7ab4-43c4-9fc2-507b342db922',
  'b7184d1f-2274-493c-84ba-7663e87d39a1',
  '7aeb8ab1-00fe-41be-be27-4fd532b17fff',
  '8261f18c-e005-425e-af9e-b1a62403f37d',
  '2b8cf5a9-6aff-4d7c-8837-a512ec697daf',
  '9eacd3cd-4cc5-4d4d-8c3a-9f21d1a9c5a8',
  '603ade66-85c9-4b28-ba28-36b9c0413c41',
  'd01e5349-1ac4-4b86-ab32-7c0ac87ca163',
  'd0e0b498-c337-44de-94ec-795bcc3855a7',
  '2bdb15c0-758d-4ece-9614-2f8b56571f1c',
  '945a9ed3-09ba-49de-8b31-641ffc48442e',
  '826eb3f1-e588-4d03-8adc-f42b76e74cf0',
  'a465eeeb-545d-41e9-a4ba-dbb45ad4a2cf'
);

COMMIT;
```

---

## Section 3 — Howrah & Hooghly Hierarchy Fix, Localities, Curated POIs & 6 Hooghly Bridges SQL Proposal (`BLOCKED_PENDING_APPROVAL`)

All coordinates below are grounded in official municipal/Wikipedia/Mapcarta records gathered during verification (no guessed coordinates). Six Hooghly bridges match `src/domain/places/hooghlyCrossings.ts` (`HOOGHLY_BRIDGES_CATALOG`).

```sql
-- ============================================================================
-- BLOCKED_PENDING_APPROVAL — DO NOT EXECUTE WITHOUT SIGN-OFF
-- Precondition: drizzle/0017_location_connectivity_governance.sql already applied
-- Scope:
--   1. Fix orphaned parent_id on Howrah & Hooghly -> West Bengal
--   2. Backfill Hooghly district headquarters centroid (Chinsurah: 22.8883, 88.4012)
--   3. Idempotent INSERT of verified Howrah & Hooghly localities
--   4. Idempotent INSERT of core Howrah/Hooghly POIs & 6 Hooghly River bridges
-- ============================================================================
BEGIN;

-- 1. Link orphaned Howrah (CITY) and Hooghly (DISTRICT) to West Bengal (STATE)
UPDATE locations
SET parent_id = '2317bf56-2d2d-49e8-8b92-e013e55e6269',
    updated_at = NOW()
WHERE id IN (
  '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', -- howrah
  '5e257781-8f81-4da8-89df-81b3d799dec2'  -- hooghly
)
  AND parent_id IS NULL;

-- Backfill Hooghly district headquarters centroid (Chinsurah)
UPDATE locations
SET latitude = 22.888300,
    longitude = 88.401200,
    updated_at = NOW()
WHERE id = '5e257781-8f81-4da8-89df-81b3d799dec2'
  AND (latitude IS NULL OR longitude IS NULL);

-- 2. Complete Howrah (10 core localities + sub-hubs) & Hooghly (14 localities) (ON CONFLICT slug DO NOTHING)
INSERT INTO locations (name, slug, type, parent_id, latitude, longitude, status, featured)
VALUES
  -- Howrah localities (parent: 08114d7f-8464-4cfc-b1e9-e003bf6eceeb)
  ('Shibpur', 'shibpur', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.566700, 88.300000, 'PUBLISHED', false),
  ('Botanical Garden (B. Garden)', 'botanical-garden', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.559400, 88.306500, 'PUBLISHED', false),
  ('Howrah Maidan', 'howrah-maidan', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.581970, 88.333310, 'PUBLISHED', false),
  ('Santragachi', 'santragachi', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.580200, 88.269600, 'PUBLISHED', false),
  ('Liluah', 'liluah', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.621100, 88.339400, 'PUBLISHED', false),
  ('Bally', 'bally', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.650000, 88.340000, 'PUBLISHED', false),
  ('Belur', 'belur', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.636290, 88.338280, 'PUBLISHED', false),
  ('Kona Expressway / Salap', 'kona-expressway', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.603900, 88.282500, 'PUBLISHED', false),
  ('Salkia', 'salkia', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.601500, 88.347400, 'PUBLISHED', false),
  ('Dasnagar', 'dasnagar', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.596500, 88.308500, 'PUBLISHED', false),
  ('Uluberia', 'uluberia', 'AREA', '08114d7f-8464-4cfc-b1e9-e003bf6eceeb', 22.470000, 88.110000, 'PUBLISHED', false),
  -- Hooghly localities (parent: 5e257781-8f81-4da8-89df-81b3d799dec2; konnagar already exists)
  ('Uttarpara', 'uttarpara', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.670000, 88.350000, 'PUBLISHED', false),
  ('Hindmotor', 'hindmotor', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.683200, 88.348200, 'PUBLISHED', false),
  ('Rishra', 'rishra', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.710000, 88.350000, 'PUBLISHED', false),
  ('Serampore', 'serampore', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.752800, 88.342200, 'PUBLISHED', false),
  ('Sheoraphuli', 'sheoraphuli', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.766700, 88.316700, 'PUBLISHED', false),
  ('Baidyabati', 'baidyabati', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.805300, 88.319800, 'PUBLISHED', false),
  ('Bhadreswar', 'bhadreswar', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.830000, 88.350000, 'PUBLISHED', false),
  ('Champdani', 'champdani', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.804000, 88.344000, 'PUBLISHED', false),
  ('Chandannagar', 'chandannagar', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.855900, 88.358300, 'PUBLISHED', false),
  ('Chinsurah', 'chinsurah', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.888300, 88.401200, 'PUBLISHED', false),
  ('Bandel', 'bandel', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.922700, 88.379500, 'PUBLISHED', false),
  ('Dankuni', 'dankuni', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.681000, 88.297100, 'PUBLISHED', false),
  ('Mogra', 'mogra', 'AREA', '5e257781-8f81-4da8-89df-81b3d799dec2', 22.987000, 88.368000, 'PUBLISHED', false)
ON CONFLICT (slug) DO NOTHING;

-- Note on affected projects (HELD FOR MANUAL ADMIN VERIFICATION VIA ADMIN PIN WORKFLOW):
-- * Sansara (bcd69fe9-5e87-4926-84a5-f7bfd70e2199): currently linked to west-bengal with NULL coords;
--   assign verified Howrah (Botanical Garden / Shibpur riverfront) locality + RERA/site-verified pin via Admin Pin Verification.
-- * Merlin Imperia (57b00b72-a91f-40b2-a262-28564435e372): Konnagar project whose stored longitude 88.35672 sits east of the Hooghly River;
--   re-verify GT Road Konnagar site pin via Admin Pin Verification.
-- * Srijan Spacia (d8914b08-041b-42cd-9e17-ea21bdf35a2e) & DTC Good Earth (001257e1-9673-4fc0-8df7-2d5917a80318):
--   currently linked to west-bengal with NULL coords; assign verified locality + site pin via Admin Pin Verification.

-- 3. Core Howrah & Hooghly POIs + 6 Hooghly River Crossings (Idempotent via unique (source_provider, external_provider_id))
INSERT INTO places (
  name, category, category_display, latitude, longitude, address, locality, corridor, city,
  is_verified, operational_status, importance_tier, source_provider, external_provider_id,
  last_verified_at, data_provenance
)
VALUES
  -- Howrah Major Hubs & POIs
  ('Howrah Junction Railway Station', 'TRANSIT', 'Railway Terminus', 22.582900, 88.342800, 'Station Rd, Howrah 711101', 'Howrah', 'howrah', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'OFFICIAL_TRANSIT', 'gh:in:wb:howrah-junction', NOW(), 'Eastern & South Eastern Railway terminal'),
  ('Howrah Maidan Metro Station', 'METRO', 'Metro Station', 22.583800, 88.334000, 'Grand Trunk Rd, Howrah Maidan', 'Howrah Maidan', 'howrah', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'OFFICIAL_TRANSIT', 'gh:in:wb:howrah-maidan-metro', NOW(), 'Kolkata Metro Green Line Howrah Maidan'),
  ('Santragachi Junction Railway Station', 'TRANSIT', 'Railway Station', 22.580200, 88.269600, 'Santragachi, Howrah 711112', 'Santragachi', 'santragachi', 'Howrah', true, 'OPERATIONAL', 'PRIMARY', 'OFFICIAL_TRANSIT', 'gh:in:wb:santragachi-junction', NOW(), 'South Eastern Railway Santragachi coaching terminal'),
  ('Avani Riverside Mall', 'RETAIL', 'Shopping Mall', 22.563200, 88.323700, '32 Jagat Banerjee Ghat Rd, Choura Bustee, Shibpur', 'Shibpur', 'shibpur', 'Howrah', true, 'OPERATIONAL', 'PRIMARY', 'CURATED_VERIFIED', 'gh:in:wb:avani-riverside-mall', NOW(), 'Verified Shibpur mall landmark'),
  ('Belur Math', 'LANDMARK', 'Cultural & Heritage Landmark', 22.632400, 88.356400, 'Belur, Howrah 711202', 'Belur', 'belur', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:belur-math', NOW(), 'Ramakrishna Math & Mission HQ'),
  -- 6 Hooghly River Bridges (Cross-River Connectivity Anchors)
  ('Vidyasagar Setu (Second Hooghly Bridge)', 'TRANSIT', 'River Bridge / Expressway', 22.557100, 88.327800, 'NH-12 / Kona Expressway Link, Shibpur-Hastings', 'Shibpur', 'shibpur', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:bridge-vidyasagar-setu', NOW(), 'Hooghly bridge: Shibpur / Kona Expy <-> AJC Bose Rd'),
  ('Rabindra Setu (Howrah Bridge)', 'TRANSIT', 'River Bridge', 22.585100, 88.346900, 'Strand Rd <-> Howrah Station Approach', 'Howrah', 'howrah', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:bridge-howrah-bridge', NOW(), 'Hooghly bridge: Howrah Station <-> Burrabazar / Central Kolkata'),
  ('Nivedita Setu (Second Vivekananda Bridge)', 'TRANSIT', 'River Bridge / NH-16', 22.652300, 88.353300, 'Belghoria Expressway / NH-16, Bally', 'Bally', 'bally', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:bridge-nivedita-setu', NOW(), 'Hooghly bridge: Bally / Dankuni <-> Dakshineswar / Airport'),
  ('Vivekananda Setu (Bally Bridge)', 'TRANSIT', 'River Bridge', 22.653200, 88.353300, 'Grand Trunk Rd, Bally <-> Dakshineswar', 'Bally', 'bally', 'Howrah', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:bridge-vivekananda-setu', NOW(), 'Hooghly bridge: Bally <-> Dakshineswar / Dunlop'),
  ('Jubilee Bridge / Sampreeti Rail & Bandel Corridor', 'TRANSIT', 'River Crossing Corridor', 22.888500, 88.414000, 'Chinsurah-Garifa River Crossing Corridor', 'Chinsurah', 'chinsurah', 'Hooghly', true, 'OPERATIONAL', 'PRIMARY', 'CURATED_VERIFIED', 'gh:in:wb:bridge-jubilee', NOW(), 'Hooghly crossing: Hooghly Ghat / Bandel <-> Naihati / Garifa'),
  ('Ishwar Gupta Setu', 'TRANSIT', 'River Bridge', 22.967200, 88.407500, 'Kalyani Expressway Link, Bansberia-Kalyani', 'Bandel', 'bandel', 'Hooghly', true, 'OPERATIONAL', 'MAJOR_HUB', 'CURATED_VERIFIED', 'gh:in:wb:bridge-ishwar-gupta-setu', NOW(), 'Hooghly bridge: Bandel / Mogra <-> Kalyani')
ON CONFLICT (source_provider, external_provider_id) WHERE external_provider_id IS NOT NULL DO NOTHING;

COMMIT;
```
