-- ============================================================================
-- GREAT HOMES V2 — PHASE 3.17 READ-ONLY PREVIEW RECONCILIATION SQL PACKAGE
-- Coverage: Full Ledger (0000..0014) + Object Parity & Preflight (0008..0014)
--
-- SAFETY: 100% READ-ONLY. Contains ZERO DDL, ZERO DML, ZERO schema mutations.
-- Target: Neon Preview branch `test_DB` (logical DB name: `greathomes-production`)
-- NEVER run against Production compute host `ep-royal-smoke-b3uti4fv`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TARGET IDENTITY & EXTENSION CHECK
-- ----------------------------------------------------------------------------
SELECT
  current_database() AS target_database,
  current_user AS connected_user,
  inet_server_addr() AS server_addr,
  version() AS postgres_version,
  now() AS preflight_timestamp_utc;

SELECT
  extname,
  extversion
FROM pg_extension
WHERE extname IN ('postgis', 'pgcrypto', 'uuid-ossp')
ORDER BY extname;

-- ----------------------------------------------------------------------------
-- 2. DRIZZLE MIGRATION LEDGER RECONCILIATION (0000..0014)
--    Compares live `drizzle.__drizzle_migrations` rows against all 15 canonical
--    `_journal.json` entries and SHA-256 checksums.
-- ----------------------------------------------------------------------------
SELECT
  to_regclass('drizzle.__drizzle_migrations')::text AS ledger_table;

WITH expected_migrations (idx, tag, expected_when, expected_hash) AS (
  VALUES
    (0,  '0000_adorable_unus',                                             1791286427009::bigint, '7275fde8ff8bf3fdf939b66c6001aefa71db02da88af79483b5e7d2d3338d4cd'),
    (1,  '0001_project_coordinates',                                       1791500000000::bigint, 'de62841ba4b96c8b35c3f36508b36ae6340176eed73fada9237ab8b919b8877a'),
    (2,  '0002_customer_auth_otp',                                         1792000000000::bigint, '275aea753c09d2693631b5742b31e4b904ec0673dfc9b472939ec6815174902b'),
    (3,  '0003_visitor_customer_360',                                      1793000000000::bigint, 'd4cbd99261e727592eb6abd23d0980499aba83a6d82ceb0638f2b04095022fbd'),
    (4,  '0004_customer_email_optional',                                   1793500000000::bigint, '69efc096e4b545c0fc648d07f547fbf4b99ced748cad9f2aaaa2762c0f81f6a2'),
    (5,  '0005_project_media_config_fk_set_null',                          1794000000000::bigint, 'c3ed541d3e103ff6066f6f2c974790ea0b9da00943f8767066b55be6b01050a6'),
    (6,  '0006_price_on_request',                                          1794500000000::bigint, 'b0b7731679bc5e2f8ac718fae217df54739650059889a8d83214ab380414dc9d'),
    (7,  '0007_new_booking_availability',                                  1795000000000::bigint, 'e39f2f2455a559e73fb1613b397706388e0b2ddf16756bda2ba71e1cf2b176cb'),
    (8,  '0008_customer_phone_change_security',                            1795500000000::bigint, 'deec4e06328abac9ead4e6545096dd127593e42f9506252c3b1fc665cb8c050c'),
    (9,  '0009_submission_media_assets',                                   1796000000000::bigint, '168c2f49afbe4263e45d009ffd8a3ff0c09d0d559f39378bcc03a0024e7b7f70'),
    (10, '0010_pp10b_enquiry_idempotency_and_rate_limits',                 1796500000000::bigint, '790143d233a8913640888fb0ce75d9b38a2b1dccb14a1699837cd13de76364f2'),
    (11, '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment', 1797000000000::bigint, '9f379fbf1ab0a3c351d58dd75f4d91ecb0bf8a17cc3b9d7ea866168aa18a1d58'),
    (12, '0012_post_property_phase1_full_parity',                          1797500000000::bigint, '19cbeb398272cd87d1eaac6c581d9a72f06255b61edb03ab3212120b1810a280'),
    (13, '0013_post_property_perf_indexes',                                1798000000000::bigint, '67c1df862d5dd7b1f954a976f885cc872490be432d4c663fd83b528996d6568c'),
    (14, '0014_structured_typology_architecture',                          1798500000000::bigint, '2691450fc6ee24d1523fdfd6e99b4d40c3c835fa4031223359ff3fc540d0ef91')
)
SELECT
  e.idx,
  e.tag,
  e.expected_when,
  m.id AS ledger_row_id,
  m.created_at AS recorded_when,
  CASE
    WHEN m.id IS NULL THEN 'PENDING_IN_LEDGER'
    WHEN m.hash = e.expected_hash THEN 'RECORDED_HASH_MATCH'
    ELSE 'RECORDED_HASH_MISMATCH'
  END AS ledger_status,
  e.expected_hash,
  m.hash AS recorded_hash
FROM expected_migrations e
LEFT JOIN drizzle.__drizzle_migrations m
  ON m.created_at = e.expected_when
ORDER BY e.idx ASC;

-- Check for unknown or duplicate timestamps in drizzle.__drizzle_migrations
SELECT
  created_at,
  COUNT(*) AS row_count,
  ARRAY_AGG(id ORDER BY id) AS ledger_ids
FROM drizzle.__drizzle_migrations
GROUP BY created_at
HAVING COUNT(*) > 1
   OR created_at NOT IN (
     1791286427009, 1791500000000, 1792000000000, 1793000000000, 1793500000000,
     1794000000000, 1794500000000, 1795000000000, 1795500000000, 1796000000000,
     1796500000000, 1797000000000, 1797500000000, 1798000000000, 1798500000000
   )
ORDER BY created_at;

-- ----------------------------------------------------------------------------
-- 3. MIGRATIONS 0008..0013 OBJECT & DATA-CONFLICT VERIFICATION
-- ----------------------------------------------------------------------------

-- 3A. Migration 0008: customer_otp_challenges columns & duplicate canonical phones
SELECT
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'customer_otp_challenges'
  AND column_name IN ('purpose', 'target_phone')
ORDER BY column_name;

SELECT
  COUNT(*)::int AS duplicate_canonical_phone_groups
FROM (
  SELECT '+91' || right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) AS canonical_phone
  FROM public.customers
  WHERE phone IS NOT NULL AND trim(phone) <> ''
  GROUP BY canonical_phone
  HAVING COUNT(*) > 1
) dup_phones;

-- 3B. Migration 0009 & 0010: media_assets.customer_id, enquiries.idempotency_key, rate_limit_buckets
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'media_assets' AND column_name = 'customer_id')
    OR (table_name = 'enquiries' AND column_name = 'idempotency_key')
  )
ORDER BY table_name, column_name;

SELECT
  to_regclass('public.rate_limit_buckets')::text AS rate_limit_buckets_table,
  to_regclass('public.site_visits')::text AS site_visits_table;

-- 3C. Migration 0011: Active site_visits duplicate-slot preflight (0011 would CANCEL extra rows)
SELECT
  enquiry_id,
  preferred_date,
  preferred_time_window,
  visit_type,
  COUNT(*)::int AS active_row_count
FROM public.site_visits
WHERE status <> 'CANCELLED'
GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
HAVING COUNT(*) > 1;

-- 3D. Migration 0012: Table presence, plot_area numeric(12,2), duplicate slug preflights
SELECT
  t.table_name,
  (to_regclass(format('%I.%I', 'public', t.table_name)) IS NOT NULL) AS exists_in_public
FROM (
  VALUES
    ('project_considerations'),
    ('location_market_snapshots'),
    ('market_events'),
    ('data_quality_issues'),
    ('editorial_articles'),
    ('site_visits'),
    ('customer_partner_profiles'),
    ('customer_partner_audit_history'),
    ('property_submissions'),
    ('property_submission_reviews'),
    ('partner_attestations'),
    ('property_submission_duplicate_flags'),
    ('property_submission_change_requests')
) AS t(table_name)
ORDER BY t.table_name;

SELECT
  table_name,
  column_name,
  data_type,
  numeric_precision,
  numeric_scale,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('resale_listings', 'rental_listings')
  AND column_name IN ('plot_area', 'configuration', 'bedroom_count', 'furnishing', 'floor_category')
ORDER BY table_name, column_name;

SELECT
  (SELECT COUNT(*)::int FROM (
     SELECT LOWER(BTRIM(slug)) AS norm_slug
     FROM public.resale_listings
     WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
     GROUP BY norm_slug HAVING COUNT(*) > 1
   ) r) AS duplicate_resale_slug_groups,
  (SELECT COUNT(*)::int FROM (
     SELECT LOWER(BTRIM(slug)) AS norm_slug
     FROM public.rental_listings
     WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
     GROUP BY norm_slug HAVING COUNT(*) > 1
   ) l) AS duplicate_rental_slug_groups;

-- 3E. Migration 0012: Critical ON DELETE RESTRICT FKs (confdeltype MUST be 'r')
--     CRITICAL CHECK: CREATE TABLE IF NOT EXISTS in 0012 cannot fix non-RESTRICT FKs on pre-existing tables.
SELECT
  cls.relname AS table_name,
  c.conname AS constraint_name,
  c.confdeltype::text AS confdeltype_code,
  CASE c.confdeltype
    WHEN 'r' THEN 'RESTRICT (PASS)'
    WHEN 'a' THEN 'NO ACTION (MISMATCH)'
    WHEN 'c' THEN 'CASCADE (DANGER)'
    WHEN 'n' THEN 'SET NULL (DANGER)'
    WHEN 'd' THEN 'SET DEFAULT (DANGER)'
    ELSE c.confdeltype::text
  END AS delete_rule_status,
  pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
JOIN pg_class cls ON cls.oid = c.conrelid
JOIN pg_namespace ns ON ns.oid = cls.relnamespace
WHERE ns.nspname = 'public'
  AND c.contype = 'f'
  AND cls.relname IN (
    'customer_partner_profiles',
    'customer_partner_audit_history',
    'property_submissions',
    'property_submission_reviews',
    'partner_attestations',
    'property_submission_duplicate_flags',
    'property_submission_change_requests'
  )
ORDER BY cls.relname, c.conname;

-- 3F. Migration 0012: Immutability trigger functions & triggers (all 2 functions + 6 triggers)
SELECT
  p.proname AS function_name,
  pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('prevent_modification', 'prevent_truncate')
ORDER BY p.proname;

SELECT
  cls.relname AS table_name,
  t.tgname AS trigger_name,
  t.tgenabled AS trigger_enabled,
  pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t
JOIN pg_class cls ON cls.oid = t.tgrelid
JOIN pg_namespace ns ON ns.oid = cls.relnamespace
WHERE ns.nspname = 'public'
  AND NOT t.tgisinternal
  AND cls.relname IN (
    'partner_attestations',
    'property_submission_reviews',
    'customer_partner_audit_history'
  )
ORDER BY cls.relname, t.tgname;

-- 3G. Key Indexes Verification (0008..0014 + index validity check)
WITH expected_indexes (migration_tag, index_name) AS (
  VALUES
    ('0008', 'idx_customers_canonical_phone_unique'),
    ('0009', 'idx_media_assets_customer'),
    ('0009', 'idx_media_assets_entity_sort'),
    ('0010', 'uq_enquiries_idempotency_key'),
    ('0010', 'idx_rate_limit_buckets_expires_at'),
    ('0011', 'uq_site_visits_active_enquiry_slot'),
    ('0012', 'idx_customers_email_unique_non_null'),
    ('0012', 'uq_notifications_customer_dedup_key'),
    ('0012', 'uq_resale_listings_slug_not_null'),
    ('0012', 'uq_rental_listings_slug_not_null'),
    ('0012', 'idx_resale_listings_spatial'),
    ('0012', 'idx_rental_listings_spatial'),
    ('0012', 'idx_customer_partner_audit_created'),
    ('0012', 'uq_submission_dup_flag_pair'),
    ('0013', 'idx_property_submissions_customer_status_updated'),
    ('0014', 'idx_project_configurations_typology_bhk')
)
SELECT
  e.migration_tag,
  e.index_name,
  (pi.indexname IS NOT NULL) AS exists_in_pg_indexes,
  ix.indisvalid,
  ix.indisready,
  pi.tablename,
  pi.indexdef
FROM expected_indexes e
LEFT JOIN pg_indexes pi
  ON pi.schemaname = 'public' AND pi.indexname = e.index_name
LEFT JOIN pg_index ix
  ON ix.indexrelid = to_regclass(format('%I.%I', 'public', pi.indexname))
ORDER BY e.migration_tag, e.index_name;

-- ----------------------------------------------------------------------------
-- 4. MIGRATION 0014 PHASE 3 TYPOLOGY & BHK READINESS AUDIT
-- ----------------------------------------------------------------------------
SELECT
  column_name,
  data_type,
  numeric_precision,
  numeric_scale,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'project_configurations'
  AND column_name IN ('bedroom_count', 'typology', 'price_on_request', 'name')
ORDER BY column_name;

SELECT
  c.conname AS constraint_name,
  c.contype AS constraint_type,
  pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
JOIN pg_class cls ON cls.oid = c.conrelid
JOIN pg_namespace ns ON ns.oid = cls.relnamespace
WHERE ns.nspname = 'public'
  AND cls.relname = 'project_configurations'
ORDER BY c.contype, c.conname;

-- BHK integrity & half-step check across ALL lifecycle statuses (PUBLISHED/DRAFT/ARCHIVED)
SELECT
  COUNT(*)::int AS total_configurations,
  COUNT(*) FILTER (WHERE bedroom_count IS NULL)::int AS null_bedroom_configurations,
  COUNT(*) FILTER (
    WHERE bedroom_count IS NOT NULL
      AND (
        bedroom_count::numeric < 1.0
        OR bedroom_count::numeric > 99.5
        OR MOD((bedroom_count::numeric * 2), 1) <> 0
      )
  )::int AS invalid_bhk_records,
  MIN(bedroom_count)::text AS min_bedroom_count,
  MAX(bedroom_count)::text AS max_bedroom_count
FROM public.project_configurations;

-- Inspect retained NULL bedroom_count rows (e.g. Ascon Advika exception)
SELECT
  pc.id AS configuration_id,
  p.id AS project_id,
  p.slug AS project_slug,
  p.name AS project_name,
  p.lifecycle_status,
  p.property_type AS project_property_type,
  pc.name AS configuration_name,
  pc.bedroom_count
FROM public.project_configurations pc
LEFT JOIN public.projects p ON p.id = pc.project_id
WHERE pc.bedroom_count IS NULL
ORDER BY p.lifecycle_status, p.slug, pc.name;

-- Deterministic 0014 typology backfill projection across all statuses
SELECT
  COALESCE(p.lifecycle_status::text, '<ORPHAN>') AS lifecycle_status,
  COALESCE(p.property_type::text, '<NULL>') AS source_project_property_type,
  CASE p.property_type::text
    WHEN 'APARTMENT' THEN 'APARTMENT'
    WHEN 'FLAT' THEN 'APARTMENT'
    WHEN 'VILLA' THEN 'VILLA'
    WHEN 'DUPLEX' THEN 'DUPLEX'
    WHEN 'PENTHOUSE' THEN 'PENTHOUSE'
    WHEN 'INDEPENDENT_HOUSE' THEN 'BUNGALOW'
    WHEN 'PLOT' THEN 'OTHER'
    ELSE 'APARTMENT'
  END AS projected_0014_typology,
  COUNT(pc.id)::int AS configuration_count
FROM public.project_configurations pc
LEFT JOIN public.projects p ON p.id = pc.project_id
GROUP BY p.lifecycle_status, p.property_type
ORDER BY lifecycle_status, source_project_property_type;

-- Dependent FK & view dependency check on project_configurations.bedroom_count
SELECT
  (SELECT COUNT(*)::int FROM public.project_configurations) AS total_configurations,
  (SELECT COUNT(*)::int FROM public.project_media WHERE configuration_id IS NOT NULL) AS linked_floor_plan_media_rows,
  (SELECT COUNT(*)::int FROM public.project_configuration_availabilities) AS linked_new_booking_availability_rows;

SELECT
  v.table_schema,
  v.table_name AS dependent_view_name
FROM information_schema.view_column_usage v
WHERE v.table_schema = 'public'
  AND v.column_name = 'bedroom_count'
  AND v.view_schema = 'public';
