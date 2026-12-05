# Great Homes V2 — Phase 7.3 Migration `0016` Rollback Strategy

**Target Migration:** `drizzle/0016_customer_interests_and_perf_indexes.sql`  
**Journal Entry:** `idx: 16`, `when: 1799500000000`, `tag: "0016_customer_interests_and_perf_indexes"`  
**Migration SHA-256:** `33878f1bea66b722494a0ad167b088352152ccdf88465aed28fac03c03fae0c4`

---

## 1. Rollback Scope & Safety Guarantees

Migration `0016` is 100% additive (`4` composite performance indexes on existing tables + `1` new table `customer_interests` with `3` supporting indexes).

This rollback script:
1. **Removes ONLY objects created by Migration `0016`** (`idx_enquiries_assigned_status_created`, `idx_site_visits_assigned_status`, `idx_visitor_events_customer_type_occurred`, `idx_visitor_events_customer_occurred_id_desc`, `idx_customer_interests_customer_status_signal`, `idx_customer_interests_location`, `idx_customer_interests_project`, and table `public.customer_interests`).
2. **Never uses `CASCADE` on `DROP TABLE`**, failing closed if any external object references `public.customer_interests`.
3. **Never modifies or deletes existing rows, columns, constraints, or prior indexes** on `enquiries`, `site_visits`, `visitor_events`, `customers`, `visitors`, `projects`, `project_configurations`, `resale_listings`, `rental_listings`, or `locations`.
4. **Verifies exact Migration `0016` ledger identity (`created_at = 1799500000000` AND `hash = '33878f1bea66b722494a0ad167b088352152ccdf88465aed28fac03c03fae0c4'`)** before removing ONLY that single row from `"drizzle"."__drizzle_migrations"`, ensuring migrations `0000`–`0015` cannot be touched.

---

## 2. Preconditions Before Manual Execution

1. Confirm target is the intended Neon Preview branch (`test_DB`) via `PREVIEW_DATABASE_URL` only (never Production without separate change authorization).
2. If any rows were written to `public.customer_interests`, export a backup snapshot first:
   ```sql
   SELECT *
   FROM public.customer_interests
   ORDER BY created_at ASC, id ASC;
   ```

---

## 3. Guarded Rollback SQL (Manual Operator Execution Only — Do Not Execute Automatically)

```sql
BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- Guard 1: Abort immediately if any external table references public.customer_interests
DO $$
DECLARE
  v_external_fk_count integer;
BEGIN
  IF to_regclass('public.customer_interests') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_external_fk_count
    FROM pg_constraint c
    WHERE c.confrelid = 'public.customer_interests'::regclass
      AND c.conrelid <> 'public.customer_interests'::regclass;

    IF v_external_fk_count > 0 THEN
      RAISE EXCEPTION
        'ROLLBACK ABORTED: % external foreign-key constraint(s) reference public.customer_interests.',
        v_external_fk_count;
    END IF;
  END IF;
END $$;

-- Guard 2: Verify exact Migration 0016 ledger identity before deleting any ledger row
DO $$
DECLARE
  v_mismatched_count integer;
  v_matched_count integer;
BEGIN
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_mismatched_count
    FROM "drizzle"."__drizzle_migrations"
    WHERE "created_at" = 1799500000000
      AND "hash" <> '33878f1bea66b722494a0ad167b088352152ccdf88465aed28fac03c03fae0c4';

    IF v_mismatched_count > 0 THEN
      RAISE EXCEPTION
        'ROLLBACK ABORTED: Ledger entry at created_at=1799500000000 does not match Migration 0016 SHA-256 hash.';
    END IF;

    SELECT COUNT(*)
    INTO v_matched_count
    FROM "drizzle"."__drizzle_migrations"
    WHERE "created_at" = 1799500000000
      AND "hash" = '33878f1bea66b722494a0ad167b088352152ccdf88465aed28fac03c03fae0c4';

    IF v_matched_count > 1 THEN
      RAISE EXCEPTION
        'ROLLBACK ABORTED: Expected at most 1 ledger row for Migration 0016, found %.',
        v_matched_count;
    END IF;
  END IF;
END $$;

-- Step 1: Drop ONLY the 4 composite performance indexes added by Migration 0016
DROP INDEX IF EXISTS public."idx_enquiries_assigned_status_created";
DROP INDEX IF EXISTS public."idx_site_visits_assigned_status";
DROP INDEX IF EXISTS public."idx_visitor_events_customer_type_occurred";
DROP INDEX IF EXISTS public."idx_visitor_events_customer_occurred_id_desc";

-- Step 2: Drop ONLY the 3 indexes and customer_interests table introduced by Migration 0016 (no CASCADE)
DROP INDEX IF EXISTS public."idx_customer_interests_customer_status_signal";
DROP INDEX IF EXISTS public."idx_customer_interests_location";
DROP INDEX IF EXISTS public."idx_customer_interests_project";
DROP TABLE IF EXISTS public."customer_interests";

-- Step 3: Remove ONLY the Migration 0016 ledger record matching exact timestamp and SHA-256
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE "created_at" = 1799500000000
  AND "hash" = '33878f1bea66b722494a0ad167b088352152ccdf88465aed28fac03c03fae0c4';

COMMIT;
```

---

## 4. Post-Rollback Verification Queries

```sql
-- 1. Confirm customer_interests table is absent
SELECT to_regclass('public.customer_interests') AS customer_interests_oid;

-- 2. Confirm all 7 Migration 0016 indexes are absent
SELECT indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'idx_enquiries_assigned_status_created',
    'idx_site_visits_assigned_status',
    'idx_visitor_events_customer_type_occurred',
    'idx_visitor_events_customer_occurred_id_desc',
    'idx_customer_interests_customer_status_signal',
    'idx_customer_interests_location',
    'idx_customer_interests_project'
  );

-- 3. Confirm Migrations 0000-0015 ledger rows remain intact (count = 16)
SELECT COUNT(*)::int AS applied_count, MAX(created_at) AS latest_created_at
FROM "drizzle"."__drizzle_migrations";
```
