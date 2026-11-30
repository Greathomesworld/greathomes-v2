# Great Homes V2 — Phase 3 Migration `0014` Rollback Strategy

**Target Migration:** `drizzle/0014_structured_typology_architecture.sql`  
**Journal Entry:** `idx: 14`, `when: 1798500000000`, `tag: "0014_structured_typology_architecture"`

---

## 1. Critical Non-Lossless Warning

> **ROLLBACK OF MIGRATION `0014` IS NOT LOSSLESS ONCE PHASE 3 DATA HAS BEEN WRITTEN.**

Specifically:

1. **Destructive loss of `typology`:** Dropping `project_configurations.typology` permanently deletes every independent configuration-level typology classification (`STUDIO`, `DUPLEX`, `PENTHOUSE`, `VILLA`, `BUNGALOW`, `OTHER`, and mixed-typology overrides within a project).
2. **Fractional BHK incompatibility:** Narrowing `project_configurations.bedroom_count` from `NUMERIC(4,1)` back to `INTEGER` **cannot represent half-bedroom values** (e.g., `1.5`, `2.5`, `3.5`, `4.5`).
   - **Never silently round or truncate** fractional `bedroom_count` values back to integers.
   - The rollback SQL below **hard-aborts** if any row contains a non-integer `bedroom_count` (`MOD(bedroom_count, 1) <> 0`).
3. **Backup requirement:** Before executing `0014` OR any rollback, take a point-in-time snapshot/branch backup of the target Neon PostgreSQL branch.

---

## 2. Preconditions Before Rollback

1. **Target Safety:** Confirm you are connected to the intended non-production Preview/Test database (never Production without explicit Production change approval).
2. **Application Coordination:**
   - **Do NOT** roll back the database schema while Phase 3.9+ Admin writers expect to save configurations; note that Phase 3.9's write-schema guard (`assertPhase3ConfigWriteSchemaReady`) will safely block configuration writes with **HTTP 503 (`SCHEMA_MIGRATION_PENDING`)** while preserving read endpoints.
   - If permanently reverting Phase 3, redeploy the pre-Phase-3 application build immediately after rolling back the schema (or switch traffic to the pre-Phase-3 build first).
3. **Export Snapshot of Phase 3 Data (Mandatory if any writes occurred after `0014`):**
   ```sql
   SELECT id, project_id, name, bedroom_count, typology, updated_at
   FROM public.project_configurations
   ORDER BY project_id, id;
   ```
4. **Verify Zero Fractional BHK Rows Exist:**
   ```sql
   SELECT id, project_id, name, bedroom_count, typology
   FROM public.project_configurations
   WHERE bedroom_count IS NOT NULL
     AND MOD(bedroom_count, 1) <> 0;
   ```
   - If this query returns **> 0 rows**, **STOP**. You must explicitly export and resolve/update those rows with business approval before narrowing `bedroom_count` back to `INTEGER`.

---

## 3. Guarded Rollback SQL (Manual Operator Execution Only)

> **NOTE:** Do NOT execute automatically. Review carefully and run inside a single transaction on the intended database only. This script does NOT roll back `0013_post_property_perf_indexes` (an independent, safe performance index on `property_submissions`).

```sql
BEGIN;

SET LOCAL lock_timeout = '10s';

-- Safety Guard 1: Abort rollback immediately if any fractional BHK exists.
-- Prevents silent truncation/rounding data corruption.
DO $$
DECLARE
  v_fractional_count integer;
BEGIN
  SELECT COUNT(*)
  INTO v_fractional_count
  FROM public.project_configurations
  WHERE bedroom_count IS NOT NULL
    AND MOD(bedroom_count, 1) <> 0;

  IF v_fractional_count > 0 THEN
    RAISE EXCEPTION
      'ROLLBACK ABORTED: % configuration row(s) contain fractional bedroom_count values (e.g. 2.5, 3.5). Resolve/export these rows explicitly before narrowing bedroom_count back to INTEGER.',
      v_fractional_count;
  END IF;
END $$;

-- Step 1: Drop Phase 3 composite index
DROP INDEX IF EXISTS public."idx_project_configurations_typology_bhk";

-- Step 2: Drop Phase 3 CHECK constraints
ALTER TABLE public."project_configurations"
  DROP CONSTRAINT IF EXISTS "chk_project_configurations_bedroom_count_half_step",
  DROP CONSTRAINT IF EXISTS "chk_project_configurations_typology";

-- Step 3: Narrow bedroom_count from numeric(4,1) back to integer (safe only because Guard 1 passed)
ALTER TABLE public."project_configurations"
  ALTER COLUMN "bedroom_count" TYPE integer
  USING "bedroom_count"::integer;

-- Step 4: Drop typology column (DESTRUCTIVE: removes independent typology values)
ALTER TABLE public."project_configurations"
  DROP COLUMN IF EXISTS "typology";

-- Step 5: Remove ONLY the 0014 migration tracking record from Drizzle ledger
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "created_at" = 1798500000000;

COMMIT;
```

---

## 4. Post-Rollback Verification Queries

Run immediately after the rollback transaction commits:

```sql
-- 1. Confirm bedroom_count is integer and typology is absent
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'project_configurations'
  AND column_name IN ('bedroom_count', 'typology');

-- 2. Confirm Phase 3 CHECK constraints and index are absent
SELECT conname
FROM pg_constraint c
JOIN pg_class cls ON cls.oid = c.conrelid
WHERE cls.relname = 'project_configurations'
  AND conname IN (
    'chk_project_configurations_typology',
    'chk_project_configurations_bedroom_count_half_step'
  );

SELECT indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname = 'idx_project_configurations_typology_bhk';

-- 3. Confirm Drizzle ledger no longer lists 0014 (created_at = 1798500000000)
SELECT id, hash, created_at
FROM drizzle.__drizzle_migrations
ORDER BY created_at DESC
LIMIT 5;

-- 4. Confirm zero configuration rows, floor plan links, or availability records were lost
SELECT
  (SELECT COUNT(*) FROM public.project_configurations) AS config_count,
  (SELECT COUNT(*) FROM public.project_media WHERE configuration_id IS NOT NULL) AS floor_plan_links,
  (SELECT COUNT(*) FROM public.project_configuration_availabilities) AS availability_count;
```
