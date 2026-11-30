-- ============================================================================
-- GREAT HOMES V2 — PHASE 3 PRE-MIGRATION READ-ONLY PREFLIGHT SCRIPT
-- Target Migration: 0013_post_property_perf_indexes.sql +
--                   0014_structured_typology_architecture.sql
--
-- SAFETY: 100% READ-ONLY. Contains ZERO DDL, ZERO DML, ZERO writes.
-- Execute this against Preview/Test_DB BEFORE running `npm run db:migrate`.
-- NEVER execute against Production without separate Production change approval.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TARGET DATABASE IDENTITY CHECK
-- ----------------------------------------------------------------------------
SELECT
  current_database() AS target_database,
  current_user AS connected_user,
  inet_server_addr() AS server_addr,
  version() AS postgres_version,
  now() AS preflight_timestamp_utc;

-- ----------------------------------------------------------------------------
-- 2. MIGRATION LEDGER & 0013 STATUS VERIFICATION
--    Expected pre-Phase-3 state: 0000..0012 recorded (13 rows, max created_at = 1797500000000).
--    If ANY row has created_at > 1797500000000 or unrecognized hash, STOP and reconcile.
-- ----------------------------------------------------------------------------
SELECT
  to_regclass('drizzle.__drizzle_migrations')::text AS ledger_table;

SELECT
  id,
  hash,
  created_at
FROM drizzle.__drizzle_migrations
ORDER BY created_at ASC, id ASC;

-- Check whether 0013 index already exists manually in pg_indexes
SELECT
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'idx_property_submissions_customer_status_updated',
    'idx_project_configurations_typology_bhk'
  )
ORDER BY indexname;

-- ----------------------------------------------------------------------------
-- 3. CURRENT project_configurations SCHEMA INSPECTION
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

-- ----------------------------------------------------------------------------
-- 4. PROJECT & CONFIGURATION INVENTORY COUNTS ACROSS ALL LIFECYCLE STATUSES
--    Covers PUBLISHED, DRAFT, ARCHIVED, and any NULL/unexpected status.
-- ----------------------------------------------------------------------------
SELECT
  COALESCE(p.lifecycle_status::text, '<NULL>') AS lifecycle_status,
  p.is_published,
  COUNT(DISTINCT p.id) AS project_count,
  COUNT(pc.id) AS configuration_count
FROM projects p
LEFT JOIN project_configurations pc ON pc.project_id = p.id
GROUP BY p.lifecycle_status, p.is_published
ORDER BY lifecycle_status, p.is_published;

-- Check for orphaned project_configurations rows (should be 0)
SELECT
  COUNT(*) AS orphaned_configuration_rows
FROM project_configurations pc
LEFT JOIN projects p ON p.id = pc.project_id
WHERE p.id IS NULL;

-- ----------------------------------------------------------------------------
-- 5. MANDATORY CHECK CONSTRAINT PREFLIGHT (ALL STATUSES: PUBLISHED/DRAFT/ARCHIVED)
--    EVERY violation row below MUST be reviewed and resolved BEFORE running 0014,
--    otherwise `chk_project_configurations_bedroom_count_half_step` will abort 0014.
-- ----------------------------------------------------------------------------
SELECT
  pc.id AS configuration_id,
  p.id AS project_id,
  p.slug AS project_slug,
  p.lifecycle_status,
  p.is_published,
  p.property_type AS project_property_type,
  pc.name AS configuration_name,
  pc.bedroom_count,
  CASE
    WHEN pc.bedroom_count < 1 THEN 'VIOLATION: bedroom_count < 1 (e.g., 0 or negative)'
    WHEN pc.bedroom_count > 99.5 THEN 'VIOLATION: bedroom_count > 99.5 (exceeds NUMERIC(4,1) bound)'
    WHEN MOD((pc.bedroom_count * 2)::numeric, 1) <> 0 THEN 'VIOLATION: non-half-step decimal'
    ELSE 'OK'
  END AS constraint_check_status
FROM project_configurations pc
LEFT JOIN projects p ON p.id = pc.project_id
WHERE pc.bedroom_count IS NOT NULL
  AND (
    pc.bedroom_count < 1
    OR pc.bedroom_count > 99.5
    OR MOD((pc.bedroom_count * 2)::numeric, 1) <> 0
  )
ORDER BY p.lifecycle_status, p.slug, pc.id;

-- Summary counts of bedroom_count distribution (including NULLs across ALL statuses)
SELECT
  pc.bedroom_count,
  COALESCE(p.lifecycle_status::text, '<ORPHAN>') AS lifecycle_status,
  COUNT(*) AS row_count
FROM project_configurations pc
LEFT JOIN projects p ON p.id = pc.project_id
GROUP BY pc.bedroom_count, p.lifecycle_status
ORDER BY pc.bedroom_count NULLS FIRST, lifecycle_status;

-- Inspect ALL configurations with NULL bedroom_count (permitted by CHECK; verify Studio vs legacy blank)
SELECT
  pc.id AS configuration_id,
  p.slug AS project_slug,
  p.lifecycle_status,
  p.property_type AS project_property_type,
  pc.name AS configuration_name,
  pc.bedroom_count,
  pc.carpet_area,
  pc.built_up_area,
  pc.super_built_up_area
FROM project_configurations pc
LEFT JOIN projects p ON p.id = pc.project_id
WHERE pc.bedroom_count IS NULL
ORDER BY p.lifecycle_status, p.slug, pc.name;

-- ----------------------------------------------------------------------------
-- 6. DETERMINISTIC TYPOLOGY BACKFILL PREVIEW (WHAT 0014 WILL SET)
--    Verifies how every existing row across PUBLISHED, DRAFT, ARCHIVED maps
--    deterministically from parent projects.property_type.
-- ----------------------------------------------------------------------------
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
  COUNT(pc.id) AS configuration_count
FROM project_configurations pc
LEFT JOIN projects p ON p.id = pc.project_id
GROUP BY p.lifecycle_status, p.property_type
ORDER BY lifecycle_status, source_project_property_type;

-- ----------------------------------------------------------------------------
-- 7. REFERENTIAL INTEGRITY & DEPENDENT FK VERIFICATION
--    Confirms floor plans and New Booking availability links before migration.
-- ----------------------------------------------------------------------------
SELECT
  (SELECT COUNT(*) FROM project_configurations) AS total_configurations,
  (SELECT COUNT(*) FROM project_media WHERE configuration_id IS NOT NULL) AS linked_floor_plan_media_rows,
  (SELECT COUNT(*) FROM project_configuration_availabilities) AS linked_new_booking_availability_rows;

-- ----------------------------------------------------------------------------
-- 8. POST-MIGRATION HUMAN-REVIEWED DATA REMEDIATION CANDIDATES (READ-ONLY)
--    NOT modified by 0014! Lists configurations whose legacy `name` contains
--    fractional BHK patterns or non-apartment typology keywords for separate
--    manual Admin review after 0014 succeeds.
-- ----------------------------------------------------------------------------
SELECT
  pc.id AS configuration_id,
  p.slug AS project_slug,
  p.lifecycle_status,
  p.property_type AS project_property_type,
  pc.bedroom_count AS current_bedroom_count,
  pc.name AS current_configuration_name
FROM project_configurations pc
JOIN projects p ON p.id = pc.project_id
WHERE
  pc.name ~* '\b[0-9]+\.5\s*bhk\b'
  OR pc.name ~* '\b(duplex|penthouse|studio|villa|bungalow)\b'
ORDER BY p.lifecycle_status, p.slug, pc.bedroom_count, pc.name;
