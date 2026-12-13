# Great Homes V2 — POI Remediation Stage 1: Held Records Register

**Status:** `BLOCKED_PENDING_APPROVAL` / `HELD_PENDING_MANUAL_VERIFICATION`  
**Target Environment:** Neon Preview `test_DB` (`ep-falling-thunder-b36ql61c`)  
**Count:** **5 of 18 existing POIs** deliberately excluded from both Batch 1 and Batch 2 coordinate updates.

---

## Why These 5 Records Are Held

None of these 5 POIs may receive automated coordinate updates until an authorized admin resolves the specific identity, reference-point, or vehicle-entrance ambiguity documented below.

| # | POI Name | UUID | Live Preview Coords | Ledger Candidate Coords | Classification | Blocking Control & Required Admin Verification |
|---:|---|---|---|---|---|---|
| 1 | **City Centre 2 Rajarhat** | `594e4cc2-e0b8-4f52-a059-e27d2c962d5d` | `22.628800, 88.448500` | Mall complex ~`22.6225, 88.4501`; Metro/MAR frontage ~`22.62103, 88.45338`; **main entrance UNVERIFIED** | **D. INSUFFICIENT_EVIDENCE** (`NEEDS_MANUAL_VERIFICATION`) | **DO NOT** substitute Metro/MAR road frontage (`22.62103, 88.45338`) for the mall complex. Verify exact mall main vehicle drop-off entrance in Action Area IID before any coordinate update. |
| 2 | **DLF IT Park New Town** | `2bdb15c0-758d-4ece-9614-2f8b56571f1c` | `22.580100, 88.455200` | `22.582500, 88.448900` (Wikimapia, ~0.70 km WNW) | **D. INSUFFICIENT_EVIDENCE** (Identity Ambiguity) | **Special Control:** Distinguish **DLF IT Park 1** (Block AF, Action Area I, Major Arterial Road) from **DLF IT Park 2** (Action Area II). Confirm which campus this POI represents (or whether both should exist as distinct POIs) and verify its vehicle entrance before updating. |
| 3 | **Ecospace Business Park** | `8261f18c-e005-425e-af9e-b1a62403f37d` | `22.584000, 88.476000` | `22.584300, 88.489500` (Mapcarta, ~1.39 km E) | **C. CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW** (Campus vs Entrance) | **Special Control:** Live coords sit ~1.39 km W of the campus, but the Mapcarta coordinate (`22.5843, 88.4895`) is an internal campus center rather than the Major Arterial Road main vehicle entrance. Confirm the MAR vehicle entrance pin vs campus reference before updating (and align corridor to `action-area-2`). |
| 4 | **Bhagirathi Neotia Woman & Child Care Centre** | `d01e5349-1ac4-4b86-ab32-7c0ac87ca163` | `22.578800, 88.463500` | `22.579600, 88.475600` (`neotiahospital.com` / `maptons`, ~1.25 km E) | **C. CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW** (Hospital Identity & Entrance) | **Special Control:** Institutional website confirms Action Area 1D location, but coordinate is sourced from `maptons` without confirmed patient/vehicle gate pin. Confirm New Town branch identity (vs Park Street) and exact hospital entrance coordinate before updating. |
| 5 | **DPS New Town (Delhi Public School)** | `d0e0b498-c337-44de-94ec-795bcc3855a7` | `22.585500, 88.473500` | `22.585100, 88.453100` (`dpsnewtownkolkata.com`, ~2.09 km W) | **C. CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW** (School Identity & Entrance) | **Special Control:** School website confirms Block DG/3, Action Area I, but exact school entrance gate coordinate must be confirmed by an authorized admin prior to moving the pin ~2.09 km west. |

---

## Optional Separate Safety Hold for City Centre 2 (Zero Coordinate Change)

In live Preview `test_DB`, `City Centre 2 Rajarhat` (`594e4cc2-e0b8-4f52-a059-e27d2c962d5d`) currently has `is_verified = true` with drifted legacy coordinates (`22.628800, 88.448500`).

Because `isEligibleOperationalPlace()` requires `is_verified = true`, leaving `is_verified = true` keeps the drifted pin visible in public nearby discovery until manual verification completes. If you wish to **suppress the drifted pin from public discovery immediately without altering coordinates**, a separate explicitly approved safety-hold statement can be executed:

```sql
-- OPTIONAL SAFETY HOLD ONLY — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL
-- Coordinates remain 100% UNCHANGED (22.628800, 88.448500).
BEGIN;
UPDATE places
SET
  is_verified     = false,
  corridor        = 'rajarhat',
  source_provider = 'LEGACY_SEED',
  data_provenance = '[HELD:NEEDS_MANUAL_VERIFICATION] [CLASS=D:INSUFFICIENT_EVIDENCE] Stored 22.6288,88.4485 drifts NNW; mall complex (~22.6225,88.4501) and Metro/MAR frontage (~22.62103,88.45338) must not be conflated; main vehicle entrance unverified.',
  updated_at      = NOW()
WHERE id = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d'::uuid
  AND name = 'City Centre 2 Rajarhat'
  AND ABS(latitude  - 22.628800) < 0.000001
  AND ABS(longitude - 88.448500) < 0.000001;
COMMIT;
```
