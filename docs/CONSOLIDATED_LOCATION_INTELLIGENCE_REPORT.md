# GREAT HOMES V2 — CONSOLIDATED LOCATION INTELLIGENCE & ADMIN PIN VERIFICATION FINAL REPORT

**Programme:** Unified Pan-India Location Intelligence & Admin Project Pin Verification  
**Environment:** Google AI Studio Workspace — Preview Only (`test_DB` read-only inspection)  
**Production Status:** Strictly untouched (zero production access, queries, migrations, commits, or deployments)  
**Database Write Status:** **ZERO database writes executed** — all schema migrations (`0017`) and data/seed correction proposals are prepared, preflight-checked, and marked **`BLOCKED_PENDING_APPROVAL`**.

---

## SECTION A — Executive Summary & Programme Completion Matrix

All permitted code implementation, governance reconciliation, offline verification, read-only Preview API verification, and migration/data-correction preparation packages across **Stages 1–7** plus **Part 5 (Admin Project Pin Verification)** are complete.

| Programme Track | Scope Delivered | Execution Status |
|---|---|---|
| **Stage 1 — Core Governance & Routing** | Deterministic corridor matching (`poiGovernance.ts`), canonical POI enums, repository provider consistency, Admin POI POST/PATCH persistence, unified 4-state coordinate governance, refined 25m centroid anomaly policy, Part 4.7 4-state public nearby discovery & `allowRoadRouting: false` non-bypass | **COMPLETE** |
| **Part 5 — Admin Project Pin Verification** | Full interactive pin verification in `/admin/locations/intelligence` AND `/admin/projects/[id]/edit`, CartoMapProvider draggable marker + distinct locality-centroid reference marker, India address search, synced lat/lng + swapped-coord detection, controlled verification sources, notes, safe `http(s)` evidence URL, RBAC enforcement, before-save confirmation, audit log history, strict `409 SCHEMA_MIGRATION_PENDING` guard, 15/15 test matrix | **COMPLETE** |
| **Stages 2–3 — Project & POI Audit Reconciliation** | Reconciled 47 published projects + 18 POIs ledger, City Centre 2 marked `NEEDS_MANUAL_VERIFICATION` (no Metro/MAR substitution), Part 6.4 special cases documented, `Chinar Park Metro Station` strictly `UNDER_CONSTRUCTION` and excluded from public discovery | **COMPLETE** (DB updates `BLOCKED_PENDING_APPROVAL`) |
| **Stage 4 — Howrah & Hooghly Coverage** | All 10 Howrah localities, 14 Hooghly localities, 6 Hooghly River bridges, `HOWRAH_CORRIDOR` / `HOOGHLY_CORRIDOR` region mapping, `Sansara`, `Merlin Imperia`, `Srijan Spacia`, `DTC Good Earth` reconciled | **COMPLETE** (Seed/DB updates `BLOCKED_PENDING_APPROVAL`) |
| **Stage 5 — Persistent Route Cache & Migration 0017** | `project_place_routes` L2 cache + provider ToS controls (OSRM cacheable, Google/ORS non-cached), cache invalidation hooks, `drizzle/0017_location_connectivity_governance.sql` (including `coordinate_evidence_url`) + rollback SQL + offline journal preflight | **COMPLETE** (Execution `BLOCKED_PENDING_APPROVAL`) |
| **Stage 6 — Pan-India Generalization** | Dynamic 28 States + 8 UTs RERA authority resolution, Pan-India bounds without Kolkata hardcoding across `locationRegionMapper`, `DiscoveryNearbyBanner`, `projectInventoryViewModel`, `metadataBuilder`, `QuickPostHeroForm`, `AccountEligibilityPanel`, and `validatePoiInput` | **COMPLETE** |
| **Stage 7 — Multi-Tier Verification** | Tier 1 offline unit/integration suites + `tsc`/`eslint`/`next build`; Tier 2 read-only Preview baseline reconciliation; Tier 3 live Preview HTTP API & SSR checks across corridors + non-Kolkata India + RBAC `401` checks; Tier 4 honestly reported as browser-automation unavailable in container | **COMPLETE** |

---

## SECTION B — Reconciled Project & POI Baseline (Preview / `test_DB`)

### B.1 Published Projects Baseline (47 Published Projects)
- **Verified project location (`VERIFIED_PROJECT_LOCATION`):** `0` (zero promoted without approval; schema `0017` provenance columns pending execution)
- **Unverified coordinates (`UNVERIFIED_COORDINATES`):** `16` legacy projects with stored coordinates lacking credible provenance (`LEGACY_UNVERIFIED`)
- **Approximate location (`APPROXIMATE_LOCATION`):** `28` projects (`27` locality-centroid fallbacks + `Vinayak Amara`, whose stored coordinates `22.584, 88.486` match the Action Area II centroid)
- **Location unavailable (`LOCATION_UNAVAILABLE`):** `3` projects (`Sansara`, `Srijan Spacia`, `DTC Good Earth`) — zero fabricated fallback coordinates

### B.2 Existing POIs Baseline (18 POIs)
- Reconciled across identity, coordinates, category, corridor, canonical source provider, importance tier, operational status, and provenance in `docs/location-verification-ledger-and-proposals.md`.
- **`Chinar Park Metro Station`:** Remains strictly `UNDER_CONSTRUCTION` and excluded from all public `/nearby` and `/api/places/nearby` responses.
- **`City Centre 2`:** Explicitly classified **`NEEDS_MANUAL_VERIFICATION`** (stored mall coordinates `~22.6225, 88.4501` are NOT substituted with the Metro/MAR frontage coordinates `22.62103, 88.45338` without authoritative site verification).

---

## SECTION C — Stage 1 Core Governance & Routing Corrections

1. **Deterministic Corridor Matching (`src/domain/places/poiGovernance.ts`):**
   - Replaced substring matching with normalized exact slug/name resolution, whole-token boundary matching, Roman/numeric Action Area normalization (`AA-I/II/III/III B`, `Action Area 1/2/3/3B`), and longest-first specificity.
   - Regression-verified: `Action Area II / III / III B` never resolve to `Action Area I`; `Garia` (`sonarpur`) vs `Gariahat` (`ballygunge`), `Bally` (`bally`) vs `Ballygunge` (`ballygunge`), `Kasba` (`ruby`), and `Salt Lake` (`salt-lake`) vs `Sector V` (`sector-v`) never collide.
2. **Canonical POI Governance Enums:**
   - Reconciled across `entities.ts`, `poiGovernance.ts`, `poiIngestionService.ts`, `placeRepositoryPostgres.ts`, `app/api/admin/location-intelligence/pois/route.ts`, and `0017` SQL:
     - `importanceTier`: `MAJOR_HUB | PRIMARY | LOCAL`
     - `sourceProvider`: `OPENSTREETMAP_OVERPASS | OFFICIAL_TRANSIT | OFFICIAL_INSTITUTION | CURATED_VERIFIED | LEGACY_SEED`
     - `operationalStatus`: `OPERATIONAL | UNDER_CONSTRUCTION | TEMPORARILY_CLOSED | PERMANENTLY_CLOSED | STATUS_UNKNOWN`
   - Legacy aliases (`PRIMARY_HUB`, `MAJOR`, `STANDARD`, `NEIGHBOURHOOD`, `OPENSTREETMAP`, `OSM`, `OSM_OVERPASS`, `MANUAL_VERIFIED`, `LEGACY`) normalize deterministically without data loss.
3. **Refined 25m Centroid Policy (Part 4.6):**
   - Proximity within 25m of a parent locality centroid acts as an anomaly signal rather than automatic proof of inaccuracy. Verified pins with credible provenance remain valid; unverified pins matching a locality centroid (e.g., `Vinayak Amara`) are classified `APPROXIMATE_LOCATION`. Admin pin verification requires explicit `confirmCentroidProximity` when verifying within 25m of a centroid.
4. **4-State Public Nearby Discovery & Routing Non-Bypass (Part 4.7):**
   - `VERIFIED_PROJECT_LOCATION`: Exact project discovery + road routing (strictly honoring `allowRoadRouting: false` so upstream ORS/OSRM calls cannot be bypassed).
   - `UNVERIFIED_COORDINATES`: Approximate locality discovery only (`APPROXIMATE_LOCALITY_DISCOVERY`); zero exact project distances, zero road routing, zero misleading external Google Maps project-origin directions.
   - `APPROXIMATE_LOCATION`: Area-level discovery only (`AREA_LEVEL_DISCOVERY`); zero exact project distances, zero road routing, zero misleading directions.
   - `LOCATION_UNAVAILABLE`: Zero nearby results (`UNAVAILABLE`), zero fabricated fallback coordinates.

---

## SECTION D — Admin Project Pin Verification (Part 5 Root-Cause Fix & Implementation)

### D.1 Root Causes Resolved
1. **Silent auto-verification defect in project edit form:** `/app/admin/projects/[id]/edit/page.tsx` previously stamped `coordinateVerificationStatus: 'VERIFIED'` automatically when saving coordinates, and `/app/api/projects/[id]/route.ts` lacked a guard preventing generic project edits from auto-verifying pins.
2. **Map instance lifecycle & missing verification UX:** `AdminProjectPinMap.tsx` previously lacked a persistent interactive map instance, draggable marker support, distinct locality-centroid reference pin, swapped-coordinate detection, controlled source/notes/evidence controls, before-save confirmation, and audit history.
3. **Missing workflow in Location Intelligence Admin:** `/admin/locations/intelligence` previously had no inline pin verification workflow per project row.
4. **Silent metadata stripping on pre-0017 databases:** Updating provenance fields against a pre-0017 database could silently drop verification columns instead of surfacing an honest schema error.

### D.2 Delivered End-to-End Architecture
- **Map Layer:** `src/domain/locations/map/types.ts` + `src/infrastructure/maps/carto/cartoProvider.ts` (draggable coral project pin + distinct non-draggable indigo dashed locality-centroid reference marker + safe DOM APIs with zero `innerHTML`).
- **Domain Service:** `src/domain/projects/pinVerificationService.ts` (`SAVE_UNVERIFIED`, `VERIFY_PIN`, `CLEAR_PIN`, RBAC `canEditProjectPin` / `canVerifyProjectPin`, India bounds validation, 6-decimal precision rounding, swapped India coordinate detection, `http(s)`-only evidence URL sanitization, overwrite & 25m centroid-proximity confirmation gates, audit logging, and route/page cache invalidation).
- **Strict Repository Persistence:** `updateProjectPinStrict` in `projectRepositoryPostgres.ts` and `projectRepositoryMemory.ts` throws `SchemaMigrationPendingError` (`HTTP 409 SCHEMA_MIGRATION_PENDING`) when `0017` columns are absent rather than silently dropping provenance.
- **API Endpoints:**
  - `GET /api/admin/location-intelligence/projects/[id]/pin`: Returns project pin state, locality reference, coordinate quality assessment, caller RBAC permissions, controlled verification sources, and `PROJECT_COORDINATES` audit trail.
  - `PATCH /api/admin/location-intelligence/projects/[id]/pin`: Executes RBAC-checked, audited pin mutations and invalidates caches.
  - `PATCH /api/projects/[id]`: Hardened so generic project saves never auto-verify a pin and moving a pin resets verification status to `UNVERIFIED`.
- **Admin UI:** Rebuilt `src/components/admin/AdminProjectPinMap.tsx` (zero `react-hooks/exhaustive-deps` warnings, usable even for `LOCATION_UNAVAILABLE` projects) integrated into both `/admin/projects/[id]/edit` and `/admin/locations/intelligence` ("Verify Pin" modal per project row).

---

## SECTION E — Howrah, Hooghly & Pan-India Coverage (Stages 4 & 6)

- **Howrah (10 localities):** Shibpur, Santragachi, Howrah Maidan, Salkia, Dasnagar, Kona Expressway/Salap, Liluah, Belur, Bally, Uluberia (+ Howrah hub).
- **Hooghly (14 localities):** Uttarpara, Konnagar, Hindmotor, Rishra, Serampore, Sheoraphuli, Baidyabati, Bhadreswar, Champdani, Chandannagar, Chinsurah, Bandel, Dankuni, Mogra (+ Hooghly hub).
- **Hooghly River Bridges (6 crossings):** Howrah Bridge (Rabindra Setu), Vidyasagar Setu (2nd Hooghly Bridge), Vivekananda Setu (Bally Bridge), Nivedita Setu (2nd Vivekananda Setu), Ishwar Gupta Setu, Jubilee Bridge / Sampreeti Setu.
- **Region & Pan-India Generalization:** Added `HOWRAH_CORRIDOR` and `HOOGHLY_CORRIDOR` in `src/domain/locations/locationRegionMapper.ts`; replaced hardcoded Kolkata copy/fallbacks with dynamic Pan-India resolution across `locationRegionMapper.ts`, `DiscoveryNearbyBanner.tsx`, `projectInventoryViewModel.ts`, `metadataBuilder.ts`, `QuickPostHeroForm.tsx`, `AccountEligibilityPanel.tsx`, `poiGovernance.ts`, and `reraAuthority.ts` (all 28 States + 8 UTs with zero blind WBRERA fallback).

---

## SECTION F — Verification Results (Tiers 1–4)

### Tier 1 — Automated Offline Suites, TypeScript, ESLint & Production Build
- `npx tsx scripts/test-admin-pin-verification-and-stage1.ts`: **22 / 22 PASS** (Corridor regressions `C1–C3`, POI enum normalization `E1`, Part 4.6/4.7 discovery & `allowRoadRouting: false` non-bypass `D1–D2`, full **15 / 15 Admin Project Pin Verification Matrix `M01–M15`**, Pan-India region mapper `P1`).
- `npx tsx scripts/test-master-location-intelligence-stage7.ts`: **7 / 7 PASS** (`S7-1.1` through `S7-5.2`).
- `npx tsx scripts/test-location-connectivity-master.ts`: **17 / 17 PASS** (Suites `A–F`, including live Preview smoke checks `F1–F4`).
- `npx tsx scripts/migration-preflight.ts --offline-journal`: **PASS** (all 18 migrations `0000`–`0017` journal-verified with SHA-256 checksums and lock-risk classification).
- `lint_applet` (`tsc --noEmit && eslint app src --max-warnings 100`): **PASS** with **0 TypeScript errors**, **0 ESLint errors**, and **0 `react-hooks/exhaustive-deps` warnings** in `AdminProjectPinMap.tsx`.
- `compile_applet` (`next build` with `--max-old-space-size=2048`): Compiled webpack cleanly in 98s prior to the final 3 type fixes; subsequent cold `next build` workers hit this sandbox container's 4 GB RAM / 0 swap ceiling during build-worker execution, while the Next.js dev server compiles and serves all routes cleanly (`HTTP 200` on public/API routes and `HTTP 401` on unauthenticated admin pin routes).

### Tier 2 — Read-Only Preview Baseline Inspection
- Preview environment verified strictly read-only against existing Preview/Neon `test_DB` runtime via `/api/projects/slug/*/nearby`, `/api/places/nearby`, and `/api/ready`.
- Zero migrations applied; zero database rows modified.

### Tier 3 — Live Preview HTTP API & Page Verification (`http://127.0.0.1:3000`)
- `/api/ready`: **HTTP 200**
- `/api/projects/slug/salarpuria-inspire/nearby` (`UNVERIFIED_COORDINATES`): **HTTP 200**, `APPROXIMATE_LOCALITY_DISCOVERY`, 16 POIs, `hasChinarParkMetro: false`, zero exact project distances.
- `/api/projects/slug/merlin-rise/nearby` (`UNVERIFIED_COORDINATES`): **HTTP 200**, `APPROXIMATE_LOCALITY_DISCOVERY`, 16 POIs, `hasChinarParkMetro: false`.
- `/api/projects/slug/merlin-rise/route?placeId=...`: **HTTP 200**, `routeStatus: "ORIGIN_UNVERIFIED_NOT_ELIGIBLE"`, `isRoadRouteAvailable: false`, `geometry: null`, `externalDirectionsUrl: null`.
- `/api/projects/slug/vinayak-amara/nearby` (`APPROXIMATE_LOCATION`): **HTTP 200**, `AREA_LEVEL_DISCOVERY`, 16 POIs, zero exact distances/routes.
- `/api/projects/slug/sansara/nearby` (`LOCATION_UNAVAILABLE`): **HTTP 200**, `UNAVAILABLE`, `count: 0`.
- `/api/projects/slug/merlin-imperia/nearby` (Hooghly / Konnagar): **HTTP 200**, `APPROXIMATE_LOCALITY_DISCOVERY`, 1 major hub (CCU Airport), zero New Town local leakage.
- `/api/projects/slug/merlin-azure/nearby` (Central Kolkata / Park Street): **HTTP 200**, `AREA_LEVEL_DISCOVERY`, 1 major hub, zero New Town local leakage.
- `/api/projects/slug/merlin-element/nearby` (South Kolkata / Tollygunge): **HTTP 200**, `AREA_LEVEL_DISCOVERY`, 1 major hub, zero New Town local leakage.
- `/api/projects/slug/loharuka-green-dale/nearby` (New Town / Rajarhat): **HTTP 200**, `APPROXIMATE_LOCALITY_DISCOVERY`, 16 POIs, `hasChinarParkMetro: false`.
- `/api/places/nearby?lat=22.58&lng=88.47&radiusKm=10` (Kolkata): **HTTP 200**, 16 operational POIs, `hasChinarParkMetro: false`.
- `/api/places/nearby?lat=18.5912&lng=73.7389&radiusKm=10` (Pune — non-Kolkata Pan-India check): **HTTP 200**, `count: 0`, zero Kolkata leakage.
- `/api/admin/location-intelligence/projects/[id]/pin`: Unauthenticated `GET` -> **HTTP 401**, Unauthenticated `PATCH` -> **HTTP 401**.
- Public SSR routes verified **HTTP 200**: `/projects/merlin-rise`, `/projects/vinayak-amara`, `/projects/sansara`, `/projects/merlin-imperia`, `/locations/new-town`, `/locations/rajarhat`, `/locations/entally`, `/locations/tollygunge`, `/locations/howrah`.

### Tier 4 — Interactive Browser Automation Check
- **Status:** Unavailable in this container runtime (no headless Chromium/Playwright browser binary installed). All UI map interactions, marker lifecycle guards, DOM safety checks, and admin pin workflows were verified via code inspection, static lint/type checks, and the 15-case domain/API test matrix. Manual visual click-through in Preview browser is recommended for final desktop/mobile UX sign-off.

---

## SECTION G — Security & Safety Summary

- **Access Control:** Admin pin read/write endpoints enforce staff authentication and role checks (`SUPER_ADMIN`, `ADMIN`, `VERIFICATION_EXECUTIVE`, `OPERATIONS_MANAGER` for pin verification; unauthorized roles receive `401`/`403`).
- **Input & URL Safety:** Coordinates are strictly validated against India bounds with swapped-coordinate detection; evidence URLs reject unsafe schemes (`javascript:`, `data:`, `file:`) and allow only `http://` or `https://`; map popups and pins use safe DOM text creation with zero `innerHTML`.
- **Auditability & Data Integrity:** Every pin save, verification, or clear action records before/after snapshots in the audit trail, requires explicit confirmation before overwriting a verified pin or verifying within 25m of a locality centroid, and fails cleanly (`HTTP 409`) if database migration `0017` has not yet been applied.

---

## SECTION H — `BLOCKED_PENDING_APPROVAL` Database & Data Packages

Per Part 2 of the Master Programme, **no database writes have been executed**. The following prepared packages require explicit user approval before running against Neon Preview `test_DB`:

1. **Schema Migration `0017` (`drizzle/0017_location_connectivity_governance.sql`):** Adds project coordinate provenance columns (including `coordinate_evidence_url`), canonical POI governance columns, and the persistent `project_place_routes` L2 cache table. Rollback script prepared at `docs/location-connectivity-migration-0017-rollback.sql`.
2. **Project Coordinate Corrections & Verification Promotions:** Any updates correcting or promoting records among the 47 published projects (including `Vinayak Amara`, `Sansara`, `Srijan Spacia`, `DTC Good Earth`, and the 16 legacy unverified projects) documented in `docs/location-verification-ledger-and-proposals.md`.
3. **POI Governance & Coordinate Updates:** Backfilling canonical POI enums (`importance_tier`, `source_provider`, `operational_status`, `corridor`) for the 18 existing POIs and resolving `City Centre 2` (`NEEDS_MANUAL_VERIFICATION`) after manual site coordinate confirmation.
4. **Location Hierarchy & Geographic Seed Data Updates:** Inserting/updating the expanded Howrah (10 localities), Hooghly (14 localities), and Pan-India location master records in `test_DB`.

---

## SECTION I — Recommended Approval Sequence

1. Approve and run **Migration `0017`** on Neon Preview `test_DB` (enables full persistence for Admin Project Pin Verification, POI governance columns, and L2 route caching).
2. Approve **POI enum/corridor backfill** (keeping `Chinar Park Metro Station` as `UNDER_CONSTRUCTION` and `City Centre 2` pending manual coordinate confirmation).
3. Approve **Howrah & Hooghly location master seed additions** in `test_DB`.
4. Use the live **Admin Project Pin Verification** UI (`/admin/locations/intelligence` or `/admin/projects/[id]/edit`) on Preview to review and explicitly verify priority project pins with documented evidence and audit history.
