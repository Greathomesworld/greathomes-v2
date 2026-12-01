#!/usr/bin/env node
/**
 * Temporary, untracked, strictly READ-ONLY Production reconciliation inspection script.
 *
 * Safety guarantees:
 * - Uses process.env.DATABASE_URL exclusively (no .env auto-load, no PREVIEW_DATABASE_URL fallback).
 * - Requires direct, non-pooled Neon Production compute host (ep-royal-smoke-b3uti4fv, no "-pooler").
 * - Executes exclusively inside `BEGIN TRANSACTION READ ONLY`, verifies `transaction_read_only = on`,
 *   and always terminates with `ROLLBACK`.
 * - Contains zero write SQL statements and prints zero credentials or personal data (counts only).
 */

import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

const EXPECTED_PROD_HOST_TOKEN = 'ep-royal-smoke-b3uti4fv';

function redactSecrets(text) {
  if (!text) return '';
  return String(text).replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[REDACTED_DATABASE_URL]');
}

function normalizeSslMode(rawUrl) {
  if (
    rawUrl.includes('sslmode=') &&
    !rawUrl.includes('uselibpqcompat=') &&
    !rawUrl.includes('sslmode=verify-full')
  ) {
    return rawUrl.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
  }
  return rawUrl;
}

function decodeFkAction(code) {
  switch (code) {
    case 'a':
      return 'NO ACTION';
    case 'r':
      return 'RESTRICT';
    case 'c':
      return 'CASCADE';
    case 'n':
      return 'SET NULL';
    case 'd':
      return 'SET DEFAULT';
    default:
      return code ?? 'UNKNOWN';
  }
}

function decodeTriggerEnabled(code) {
  switch (code) {
    case 'O':
      return 'ENABLED_ORIGIN';
    case 'D':
      return 'DISABLED';
    case 'R':
      return 'ENABLED_REPLICA';
    case 'A':
      return 'ENABLED_ALWAYS';
    default:
      return code ?? 'UNKNOWN';
  }
}

function validateDatabaseUrl() {
  const raw = typeof process.env.DATABASE_URL === 'string'
    ? process.env.DATABASE_URL.trim().replace(/^["']|["']$/g, '').trim()
    : '';

  if (!raw) {
    throw new Error('DATABASE_URL is not set in the current shell environment.');
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Expected postgres: or postgresql:.`);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname.includes(EXPECTED_PROD_HOST_TOKEN)) {
    throw new Error(
      `Target host "${hostname}" does not match expected Production compute host "${EXPECTED_PROD_HOST_TOKEN}".`
    );
  }
  if (hostname.includes('-pooler')) {
    throw new Error(
      `Pooled Neon endpoint "${hostname}" rejected. Use the direct, non-pooler Production DATABASE_URL.`
    );
  }

  return {
    connectionString: normalizeSslMode(raw),
    hostname,
    pathnameDb: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
  };
}

function loadExpected0012TableSpecs() {
  const migrationPath = path.resolve(
    process.cwd(),
    'drizzle',
    '0012_post_property_phase1_full_parity.sql'
  );
  const migrationFilePresent = fs.existsSync(migrationPath);

  return {
    migrationFilePresent,
    migrationFile: 'drizzle/0012_post_property_phase1_full_parity.sql',
    tables: {
      property_submission_duplicate_flags: {
        expectedColumns: [
          { name: 'id', dataType: 'text', nullable: 'NO' },
          { name: 'submission_id', dataType: 'text', nullable: 'NO' },
          { name: 'matched_entity_type', dataType: 'text', nullable: 'NO' },
          { name: 'matched_entity_id', dataType: 'text', nullable: 'NO' },
          { name: 'match_reason', dataType: 'text', nullable: 'NO' },
          { name: 'confidence_score', dataType: 'integer', nullable: 'NO' },
          { name: 'signals', dataType: 'jsonb', nullable: 'YES' },
          { name: 'resolution_status', dataType: 'text', nullable: 'NO' },
          { name: 'resolution_note', dataType: 'text', nullable: 'YES' },
          { name: 'resolved_by_staff_id', dataType: 'text', nullable: 'YES' },
          { name: 'resolved_at', dataType: 'timestamp with time zone', nullable: 'YES' },
          { name: 'created_at', dataType: 'timestamp with time zone', nullable: 'NO' },
          { name: 'updated_at', dataType: 'timestamp with time zone', nullable: 'NO' },
        ],
        expectedForeignKeys: [
          { column: 'submission_id', refTable: 'property_submissions', refColumn: 'id', onDelete: 'RESTRICT' },
          { column: 'resolved_by_staff_id', refTable: 'staff_users', refColumn: 'id', onDelete: 'SET NULL' },
        ],
        expectedIndexes: [
          { name: 'idx_sub_dup_flags_submission', unique: false },
          { name: 'idx_sub_dup_flags_status', unique: false },
          { name: 'uq_submission_dup_flag_pair', unique: true },
        ],
      },
      property_submission_change_requests: {
        expectedColumns: [
          { name: 'id', dataType: 'text', nullable: 'NO' },
          { name: 'submission_id', dataType: 'text', nullable: 'NO' },
          { name: 'customer_id', dataType: 'text', nullable: 'NO' },
          { name: 'request_type', dataType: 'text', nullable: 'NO' },
          { name: 'reason', dataType: 'text', nullable: 'NO' },
          { name: 'requested_changes', dataType: 'jsonb', nullable: 'YES' },
          { name: 'status', dataType: 'text', nullable: 'NO' },
          { name: 'staff_response', dataType: 'text', nullable: 'YES' },
          { name: 'resolved_by_staff_id', dataType: 'text', nullable: 'YES' },
          { name: 'resolved_at', dataType: 'timestamp with time zone', nullable: 'YES' },
          { name: 'created_at', dataType: 'timestamp with time zone', nullable: 'NO' },
          { name: 'updated_at', dataType: 'timestamp with time zone', nullable: 'NO' },
        ],
        expectedForeignKeys: [
          { column: 'submission_id', refTable: 'property_submissions', refColumn: 'id', onDelete: 'RESTRICT' },
          { column: 'customer_id', refTable: 'customers', refColumn: 'id', onDelete: 'RESTRICT' },
          { column: 'resolved_by_staff_id', refTable: 'staff_users', refColumn: 'id', onDelete: 'SET NULL' },
        ],
        expectedIndexes: [
          { name: 'idx_sub_change_req_submission', unique: false },
          { name: 'idx_sub_change_req_customer', unique: false },
          { name: 'idx_sub_change_req_status', unique: false },
        ],
      },
    },
  };
}

async function queryTableColumns(client, tableName) {
  const res = await client.query(
    `
    SELECT column_name, data_type, udt_name, numeric_precision, numeric_scale, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1
    ORDER BY ordinal_position ASC
    `,
    [tableName]
  );
  return res.rows;
}

async function queryTableForeignKeys(client, tableNames) {
  const res = await client.query(
    `
    SELECT
      cls.relname AS table_name,
      c.conname AS constraint_name,
      c.confdeltype::text AS confdeltype,
      c.confupdtype::text AS confupdtype,
      c.convalidated,
      c.condeferrable,
      c.condeferred,
      ref_cls.relname AS ref_table,
      ARRAY(
        SELECT a.attname
        FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
        ORDER BY k.ord
      ) AS columns,
      ARRAY(
        SELECT a.attname
        FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
        ORDER BY k.ord
      ) AS ref_columns,
      pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    LEFT JOIN pg_class ref_cls ON ref_cls.oid = c.confrelid
    WHERE ns.nspname = 'public'
      AND c.contype = 'f'
      AND cls.relname = ANY($1::text[])
    ORDER BY cls.relname ASC, c.conname ASC
    `,
    [tableNames]
  );
  return res.rows.map((r) => ({
    table: r.table_name,
    constraintName: r.constraint_name,
    columns: r.columns,
    refTable: r.ref_table,
    refColumns: r.ref_columns,
    onDelete: decodeFkAction(r.confdeltype),
    onUpdate: decodeFkAction(r.confupdtype),
    validated: Boolean(r.convalidated),
    deferrable: Boolean(r.condeferrable),
    deferred: Boolean(r.condeferred),
    definition: r.definition,
  }));
}

async function queryIndexesByTable(client, tableNames) {
  const res = await client.query(
    `
    SELECT
      t.relname AS table_name,
      i.relname AS index_name,
      ix.indisunique,
      ix.indisvalid,
      ix.indisready,
      ix.indislive,
      am.amname AS access_method,
      pg_get_indexdef(i.oid) AS index_def
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace ns ON ns.oid = t.relnamespace
    JOIN pg_am am ON am.oid = i.relam
    WHERE ns.nspname = 'public'
      AND t.relname = ANY($1::text[])
    ORDER BY t.relname ASC, i.relname ASC
    `,
    [tableNames]
  );
  return res.rows.map((r) => ({
    table: r.table_name,
    indexName: r.index_name,
    unique: Boolean(r.indisunique),
    valid: Boolean(r.indisvalid),
    ready: Boolean(r.indisready),
    live: Boolean(r.indislive),
    method: r.access_method,
    definition: r.index_def,
  }));
}

async function main() {
  const target = validateDatabaseUrl();
  const client = new Client({ connectionString: target.connectionString });
  await client.connect();

  let inReadOnlyTx = false;
  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    inReadOnlyTx = true;
    await client.query("SET LOCAL statement_timeout = '30s'");

    const roCheck = await client.query('SHOW transaction_read_only');
    const txReadOnly = String(roCheck.rows[0]?.transaction_read_only || '').toLowerCase();
    if (txReadOnly !== 'on') {
      throw new Error(`Expected transaction_read_only = on, got "${txReadOnly}". Aborting.`);
    }

    const identityRes = await client.query(
      'SELECT current_database() AS db_name, current_schema() AS schema_name, now() AS server_time'
    );
    const dbName = identityRes.rows[0]?.db_name || target.pathnameDb;

    const existingTablesRes = await client.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const existingTables = new Set(existingTablesRes.rows.map((r) => r.tablename));

    const ledgerExistsRes = await client.query(
      `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`
    );
    const ledgerExists = Boolean(ledgerExistsRes.rows[0]?.reg);
    const ledgerRows = ledgerExists
      ? (
          await client.query(
            `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
          )
        ).rows
      : [];

    // -------------------------------------------------------------------------
    // 1. media_assets (0009): customer_id column, FK, ON DELETE behavior, indexes
    // -------------------------------------------------------------------------
    const mediaAssetsExists = existingTables.has('media_assets');
    const mediaCols = mediaAssetsExists ? await queryTableColumns(client, 'media_assets') : [];
    const mediaCustomerCol = mediaCols.find((c) => c.column_name === 'customer_id') || null;
    const mediaFks = mediaAssetsExists ? await queryTableForeignKeys(client, ['media_assets']) : [];
    const mediaCustomerFks = mediaFks.filter((fk) => fk.columns.includes('customer_id'));
    const mediaIndexes = mediaAssetsExists ? await queryIndexesByTable(client, ['media_assets']) : [];
    const mediaRowCount = mediaAssetsExists
      ? Number((await client.query('SELECT count(*)::int AS cnt FROM public.media_assets')).rows[0]?.cnt ?? 0)
      : null;

    const section1MediaAssets = {
      tableExists: mediaAssetsExists,
      rowCount: mediaRowCount,
      customerIdColumn: mediaCustomerCol
        ? {
            present: true,
            dataType: mediaCustomerCol.data_type,
            nullable: mediaCustomerCol.is_nullable,
            defaultValue: mediaCustomerCol.column_default,
          }
        : { present: false, expected: 'text NULL REFERENCES customers(id) ON DELETE SET NULL' },
      customerIdForeignKeys: mediaCustomerFks,
      allMediaAssetsForeignKeysCount: mediaFks.length,
      expectedIndexes: ['idx_media_assets_customer', 'idx_media_assets_entity_sort'].map((name) => {
        const match = mediaIndexes.find((idx) => idx.indexName === name);
        return match
          ? { indexName: name, present: true, valid: match.valid, ready: match.ready, definition: match.definition }
          : { indexName: name, present: false };
      }),
      otherCustomerIdIndexes: mediaIndexes.filter(
        (idx) =>
          idx.indexName !== 'idx_media_assets_customer' &&
          idx.indexName !== 'idx_media_assets_entity_sort' &&
          idx.definition.toLowerCase().includes('customer_id')
      ),
    };

    // -------------------------------------------------------------------------
    // 2. site_visits (0011): duplicate active slots & relevant indexes
    // -------------------------------------------------------------------------
    const siteVisitsExists = existingTables.has('site_visits');
    const enquiriesExists = existingTables.has('enquiries');
    let siteVisitsCounts = null;
    if (siteVisitsExists) {
      const svRes = await client.query(`
        SELECT
          count(*)::int AS total_rows,
          count(*) FILTER (WHERE status <> 'CANCELLED')::int AS active_rows,
          count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_rows,
          (
            SELECT count(*)::int FROM (
              SELECT 1
              FROM public.site_visits
              WHERE status <> 'CANCELLED'
              GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
              HAVING count(*) > 1
            ) g
          ) AS duplicate_active_slot_groups,
          (
            SELECT COALESCE(SUM(cnt - 1), 0)::int FROM (
              SELECT count(*)::int AS cnt
              FROM public.site_visits
              WHERE status <> 'CANCELLED'
              GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
              HAVING count(*) > 1
            ) g2
          ) AS duplicate_active_slot_extra_rows
        FROM public.site_visits
      `);
      siteVisitsCounts = svRes.rows[0];
    }

    const idx0011Tables = [
      ...(siteVisitsExists ? ['site_visits'] : []),
      ...(enquiriesExists ? ['enquiries'] : []),
    ];
    const idx0011All = idx0011Tables.length > 0 ? await queryIndexesByTable(client, idx0011Tables) : [];
    const target0011Indexes = [
      'uq_site_visits_active_enquiry_slot',
      'uq_enquiries_idempotency_key',
      'uq_enquiries_idempotency_key_not_null',
    ].map((name) => {
      const match = idx0011All.find((i) => i.indexName === name);
      return match
        ? {
            indexName: name,
            table: match.table,
            present: true,
            unique: match.unique,
            valid: match.valid,
            ready: match.ready,
            definition: match.definition,
          }
        : { indexName: name, present: false };
    });

    const section2SiteVisits = {
      siteVisitsTableExists: siteVisitsExists,
      enquiriesTableExists: enquiriesExists,
      counts: siteVisitsCounts,
      targetIndexes: target0011Indexes,
      otherSiteVisitSlotIndexes: idx0011All.filter(
        (i) =>
          i.table === 'site_visits' &&
          i.indexName !== 'uq_site_visits_active_enquiry_slot' &&
          i.definition.toLowerCase().includes('preferred_date')
      ),
    };

    // -------------------------------------------------------------------------
    // 3. Missing 0012 tables vs actual 0012 SQL definitions + key 0012 parity cols
    // -------------------------------------------------------------------------
    const spec0012 = loadExpected0012TableSpecs();
    const missing0012TablesAudit = {};
    for (const [tableName, expected] of Object.entries(spec0012.tables)) {
      const exists = existingTables.has(tableName);
      if (!exists) {
        missing0012TablesAudit[tableName] = {
          tableExists: false,
          expectedColumnCount: expected.expectedColumns.length,
          expectedForeignKeyCount: expected.expectedForeignKeys.length,
          expectedIndexCount: expected.expectedIndexes.length,
          expectedColumns: expected.expectedColumns,
          expectedForeignKeys: expected.expectedForeignKeys,
          expectedIndexes: expected.expectedIndexes,
        };
      } else {
        const liveCols = await queryTableColumns(client, tableName);
        const liveColMap = new Map(liveCols.map((c) => [c.column_name, c]));
        const liveFks = await queryTableForeignKeys(client, [tableName]);
        const liveIdxs = await queryIndexesByTable(client, [tableName]);

        missing0012TablesAudit[tableName] = {
          tableExists: true,
          rowCount: Number((await client.query(`SELECT count(*)::int AS cnt FROM public."${tableName}"`)).rows[0]?.cnt ?? 0),
          missingColumns: expected.expectedColumns
            .filter((ec) => !liveColMap.has(ec.name))
            .map((ec) => ec.name),
          mismatchedColumns: expected.expectedColumns
            .filter((ec) => {
              const lc = liveColMap.get(ec.name);
              return lc && (lc.data_type !== ec.dataType || lc.is_nullable !== ec.nullable);
            })
            .map((ec) => {
              const lc = liveColMap.get(ec.name);
              return {
                name: ec.name,
                expected: `${ec.dataType} (nullable=${ec.nullable})`,
                live: `${lc.data_type} (nullable=${lc.is_nullable})`,
              };
            }),
          liveForeignKeys: liveFks,
          missingIndexes: expected.expectedIndexes
            .filter((ei) => !liveIdxs.some((li) => li.indexName === ei.name))
            .map((ei) => ei.name),
          invalidIndexes: liveIdxs.filter((li) => !li.valid || !li.ready).map((li) => li.indexName),
        };
      }
    }

    const parentPrereqsFor0012 = {
      property_submissions: existingTables.has('property_submissions'),
      customers: existingTables.has('customers'),
      staff_users: existingTables.has('staff_users'),
    };

    const parity0012Checks = [
      ['customers', 'account_type'],
      ['notifications', 'dedup_key'],
      ['customer_partner_profiles', 'declaration_accepted'],
      ['property_submissions', 'contact_confirmed'],
      ['property_submissions', 'version'],
    ];
    const parityColsRes = await client.query(
      `
      SELECT table_name, column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('customers', 'notifications', 'customer_partner_profiles', 'property_submissions')
      `
    );
    const parityColMap = new Map(
      parityColsRes.rows.map((r) => [`${r.table_name}.${r.column_name}`, r])
    );
    const parity0012Indexes = await queryIndexesByTable(client, ['customers', 'notifications']);

    const section3Missing0012Tables = {
      migrationFilePresent: spec0012.migrationFilePresent,
      migrationFile: spec0012.migrationFile,
      parentPrerequisiteTablesPresent: parentPrereqsFor0012,
      tables: missing0012TablesAudit,
      additional0012ParityChecks: {
        columns: parity0012Checks.map(([tbl, col]) => {
          const found = parityColMap.get(`${tbl}.${col}`);
          return found
            ? { table: tbl, column: col, present: true, dataType: found.data_type, nullable: found.is_nullable }
            : { table: tbl, column: col, present: false };
        }),
        indexes: ['idx_customers_account_type', 'uq_notifications_customer_dedup_key'].map((name) => {
          const found = parity0012Indexes.find((i) => i.indexName === name);
          return found
            ? { indexName: name, present: true, valid: found.valid, ready: found.ready }
            : { indexName: name, present: false };
        }),
      },
    };

    // -------------------------------------------------------------------------
    // 4. plot_area columns & data types in resale_listings and rental_listings
    // -------------------------------------------------------------------------
    const section4PlotArea = {};
    for (const tbl of ['resale_listings', 'rental_listings']) {
      const exists = existingTables.has(tbl);
      if (!exists) {
        section4PlotArea[tbl] = { tableExists: false };
        continue;
      }
      const cols = await queryTableColumns(client, tbl);
      const colMap = new Map(cols.map((c) => [c.column_name, c]));
      const plotCol = colMap.get('plot_area') || null;
      const rowCount = Number(
        (await client.query(`SELECT count(*)::int AS cnt FROM public."${tbl}"`)).rows[0]?.cnt ?? 0
      );
      const parityListingCols = [
        'configuration',
        'bedroom_count',
        'furnishing',
        'floor_category',
        'custom_locality_display',
        'custom_project_display',
        'location_id',
        'latitude',
        'longitude',
        'geometry',
      ].map((name) => {
        const c = colMap.get(name);
        return c
          ? { column: name, present: true, dataType: c.data_type, nullable: c.is_nullable }
          : { column: name, present: false };
      });

      section4PlotArea[tbl] = {
        tableExists: true,
        rowCount,
        plotArea: plotCol
          ? {
              present: true,
              dataType: plotCol.data_type,
              numericPrecision: plotCol.numeric_precision !== null ? Number(plotCol.numeric_precision) : null,
              numericScale: plotCol.numeric_scale !== null ? Number(plotCol.numeric_scale) : null,
              nullable: plotCol.is_nullable,
              matchesExpectedNumeric12_2:
                plotCol.data_type === 'numeric' &&
                Number(plotCol.numeric_precision) === 12 &&
                Number(plotCol.numeric_scale) === 2,
            }
          : { present: false, expected: 'numeric(12,2)' },
        other0012ListingColumns: parityListingCols,
      };
    }

    // -------------------------------------------------------------------------
    // 5. Five RESTRICT FKs, immutability triggers/functions, and slug indexes
    // -------------------------------------------------------------------------
    const evidentiaryTables = [
      'property_submissions',
      'property_submission_reviews',
      'partner_attestations',
      'customer_partner_profiles',
      'customer_partner_audit_history',
    ].filter((t) => existingTables.has(t));

    const evidentiaryFks =
      evidentiaryTables.length > 0 ? await queryTableForeignKeys(client, evidentiaryTables) : [];

    const requiredFiveRestrictChecks = [
      { table: 'property_submissions', pattern: 'submitter_customer_id', expectedColumn: 'submitter_customer_id' },
      { table: 'property_submission_reviews', pattern: 'submission_id', expectedColumn: 'submission_id' },
      { table: 'partner_attestations', pattern: 'fk_partner_attestation_ownership', expectedColumn: 'submission_id,partner_customer_id' },
      { table: 'customer_partner_profiles', pattern: 'customer_id', expectedColumn: 'customer_id' },
      { table: 'customer_partner_audit_history', pattern: 'customer_id', expectedColumn: 'customer_id' },
    ].map((chk) => {
      const matches = evidentiaryFks.filter(
        (fk) => fk.table === chk.table && fk.constraintName.includes(chk.pattern)
      );
      return {
        table: chk.table,
        pattern: chk.pattern,
        expectedOnDelete: 'RESTRICT',
        matchedCount: matches.length,
        passesRunnerCheck: matches.length > 0 && matches.every((m) => m.onDelete === 'RESTRICT' && m.validated),
        matches,
      };
    });

    const expectedTriggers = [
      { table: 'partner_attestations', name: 'trg_partner_attestations_immutable' },
      { table: 'property_submission_reviews', name: 'trg_property_submission_reviews_immutable' },
      { table: 'customer_partner_audit_history', name: 'trg_customer_partner_audit_immutable' },
      { table: 'partner_attestations', name: 'trg_prevent_truncate_attestations' },
      { table: 'property_submission_reviews', name: 'trg_prevent_truncate_reviews' },
      { table: 'customer_partner_audit_history', name: 'trg_prevent_truncate_audit' },
    ];
    const trgRes = await client.query(
      `
      SELECT t.tgname, cls.relname AS table_name, t.tgenabled::text AS tgenabled, p.proname AS fn_name
      FROM pg_trigger t
      JOIN pg_class cls ON cls.oid = t.tgrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE ns.nspname = 'public'
        AND NOT t.tgisinternal
        AND t.tgname = ANY($1::text[])
      ORDER BY t.tgname ASC
      `,
      [expectedTriggers.map((x) => x.name)]
    );
    const trgMap = new Map(trgRes.rows.map((r) => [r.tgname, r]));

    const fnRes = await client.query(
      `
      SELECT p.proname, p.prosecdef, p.provolatile::text AS provolatile
      FROM pg_proc p
      JOIN pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'public'
        AND p.proname IN ('prevent_modification', 'prevent_truncate')
      ORDER BY p.proname ASC
      `
    );
    const fnMap = new Map(fnRes.rows.map((r) => [r.proname, r]));

    const slugTables = ['resale_listings', 'rental_listings'].filter((t) => existingTables.has(t));
    const listingIndexes = slugTables.length > 0 ? await queryIndexesByTable(client, slugTables) : [];
    const slugIndexes = [
      { table: 'resale_listings', name: 'uq_resale_listings_slug_not_null' },
      { table: 'rental_listings', name: 'uq_rental_listings_slug_not_null' },
    ].map((spec) => {
      const match = listingIndexes.find((i) => i.table === spec.table && i.indexName === spec.name);
      return match
        ? {
            table: spec.table,
            indexName: spec.name,
            present: true,
            unique: match.unique,
            valid: match.valid,
            ready: match.ready,
            definition: match.definition,
          }
        : { table: spec.table, indexName: spec.name, present: false };
    });

    const section5IntegrityObjects = {
      fiveRestrictForeignKeys: requiredFiveRestrictChecks,
      allEvidentiaryTableForeignKeys: evidentiaryFks,
      immutabilityTriggers: expectedTriggers.map((t) => {
        const found = trgMap.get(t.name);
        return found
          ? {
              table: found.table_name,
              triggerName: t.name,
              present: true,
              state: decodeTriggerEnabled(found.tgenabled),
              functionName: found.fn_name,
            }
          : { table: t.table, triggerName: t.name, present: false };
      }),
      immutabilityFunctions: ['prevent_modification', 'prevent_truncate'].map((name) => {
        const found = fnMap.get(name);
        return found
          ? {
              functionName: name,
              present: true,
              securityDefiner: Boolean(found.prosecdef),
              volatility: found.provolatile,
            }
          : { functionName: name, present: false };
      }),
      slugIndexes,
      otherSlugIndexes: listingIndexes.filter(
        (i) =>
          i.indexName !== 'uq_resale_listings_slug_not_null' &&
          i.indexName !== 'uq_rental_listings_slug_not_null' &&
          i.definition.toLowerCase().includes('slug')
      ),
    };

    // -------------------------------------------------------------------------
    // 6. Data conflicts & orphan references (COUNTS ONLY — ZERO PERSONAL DATA)
    // -------------------------------------------------------------------------
    const safeCount = async (tableCheck, sqlText) => {
      if (!tableCheck) return { status: 'SKIPPED_PREREQ_MISSING', count: null };
      const r = await client.query(sqlText);
      return { status: 'CHECKED', count: Number(r.rows[0]?.cnt ?? 0) };
    };

    const hasNotifDedupCol = Boolean(parityColMap.get('notifications.dedup_key'));

    const section6ConflictsAndOrphans = {
      dataConflicts: {
        duplicateCanonicalCustomerPhoneGroups: await safeCount(
          existingTables.has('customers'),
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT '+91' || right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) AS canonical_phone
            FROM public.customers
            WHERE phone IS NOT NULL AND trim(phone) <> ''
            GROUP BY canonical_phone
            HAVING count(*) > 1
          ) t
          `
        ),
        duplicateEnquiryIdempotencyKeyGroups: await safeCount(
          existingTables.has('enquiries'),
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT idempotency_key
            FROM public.enquiries
            WHERE idempotency_key IS NOT NULL
            GROUP BY idempotency_key
            HAVING count(*) > 1
          ) t
          `
        ),
        duplicateActiveSiteVisitSlotGroups: await safeCount(
          siteVisitsExists,
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT 1
            FROM public.site_visits
            WHERE status <> 'CANCELLED'
            GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
            HAVING count(*) > 1
          ) t
          `
        ),
        duplicateResaleNormalizedSlugGroups: await safeCount(
          existingTables.has('resale_listings'),
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT lower(btrim(slug)) AS norm_slug
            FROM public.resale_listings
            WHERE slug IS NOT NULL AND btrim(slug) <> ''
            GROUP BY norm_slug
            HAVING count(*) > 1
          ) t
          `
        ),
        duplicateRentalNormalizedSlugGroups: await safeCount(
          existingTables.has('rental_listings'),
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT lower(btrim(slug)) AS norm_slug
            FROM public.rental_listings
            WHERE slug IS NOT NULL AND btrim(slug) <> ''
            GROUP BY norm_slug
            HAVING count(*) > 1
          ) t
          `
        ),
        duplicateNotificationDedupKeyGroups: await safeCount(
          existingTables.has('notifications') && hasNotifDedupCol,
          `
          SELECT count(*)::int AS cnt FROM (
            SELECT customer_id, dedup_key
            FROM public.notifications
            WHERE dedup_key IS NOT NULL
            GROUP BY customer_id, dedup_key
            HAVING count(*) > 1
          ) t
          `
        ),
        invalidProjectConfigurationBedroomCounts: await safeCount(
          existingTables.has('project_configurations'),
          `
          SELECT count(*)::int AS cnt
          FROM public.project_configurations
          WHERE bedroom_count IS NOT NULL
            AND (
              bedroom_count::numeric < 1.0
              OR bedroom_count::numeric > 99.5
              OR MOD((bedroom_count::numeric * 2), 1) <> 0
            )
          `
        ),
        nullProjectConfigurationBedroomCounts: await safeCount(
          existingTables.has('project_configurations'),
          `SELECT count(*)::int AS cnt FROM public.project_configurations WHERE bedroom_count IS NULL`
        ),
      },
      orphanReferences: {
        mediaAssetsCustomerIdOrphans: await safeCount(
          mediaAssetsExists && Boolean(mediaCustomerCol) && existingTables.has('customers'),
          `
          SELECT count(*)::int AS cnt
          FROM public.media_assets ma
          LEFT JOIN public.customers c ON c.id = ma.customer_id
          WHERE ma.customer_id IS NOT NULL AND c.id IS NULL
          `
        ),
        propertySubmissionsCustomerOrphans: await safeCount(
          existingTables.has('property_submissions') && existingTables.has('customers'),
          `
          SELECT count(*)::int AS cnt
          FROM public.property_submissions ps
          LEFT JOIN public.customers c ON c.id = ps.submitter_customer_id
          WHERE c.id IS NULL
          `
        ),
        propertySubmissionReviewsSubmissionOrphans: await safeCount(
          existingTables.has('property_submission_reviews') && existingTables.has('property_submissions'),
          `
          SELECT count(*)::int AS cnt
          FROM public.property_submission_reviews r
          LEFT JOIN public.property_submissions ps ON ps.id = r.submission_id
          WHERE ps.id IS NULL
          `
        ),
        partnerAttestationsOwnershipOrphans: await safeCount(
          existingTables.has('partner_attestations') && existingTables.has('property_submissions'),
          `
          SELECT count(*)::int AS cnt
          FROM public.partner_attestations pa
          LEFT JOIN public.property_submissions ps
            ON ps.id = pa.submission_id AND ps.submitter_customer_id = pa.partner_customer_id
          WHERE ps.id IS NULL
          `
        ),
        customerPartnerProfilesCustomerOrphans: await safeCount(
          existingTables.has('customer_partner_profiles') && existingTables.has('customers'),
          `
          SELECT count(*)::int AS cnt
          FROM public.customer_partner_profiles cpp
          LEFT JOIN public.customers c ON c.id = cpp.customer_id
          WHERE c.id IS NULL
          `
        ),
        customerPartnerAuditCustomerOrphans: await safeCount(
          existingTables.has('customer_partner_audit_history') && existingTables.has('customers'),
          `
          SELECT count(*)::int AS cnt
          FROM public.customer_partner_audit_history a
          LEFT JOIN public.customers c ON c.id = a.customer_id
          WHERE c.id IS NULL
          `
        ),
        siteVisitsEnquiryOrphans: await safeCount(
          siteVisitsExists && enquiriesExists,
          `
          SELECT count(*)::int AS cnt
          FROM public.site_visits sv
          LEFT JOIN public.enquiries e ON e.id = sv.enquiry_id
          WHERE e.id IS NULL
          `
        ),
        projectConfigurationsProjectOrphans: await safeCount(
          existingTables.has('project_configurations') && existingTables.has('projects'),
          `
          SELECT count(*)::int AS cnt
          FROM public.project_configurations pc
          LEFT JOIN public.projects p ON p.id = pc.project_id
          WHERE p.id IS NULL
          `
        ),
      },
      baselineAggregateCounts: {
        projects: await safeCount(existingTables.has('projects'), 'SELECT count(*)::int AS cnt FROM public.projects'),
        publishedProjects: await safeCount(
          existingTables.has('projects'),
          `SELECT count(*)::int AS cnt FROM public.projects WHERE status = 'PUBLISHED'`
        ),
        projectConfigurations: await safeCount(
          existingTables.has('project_configurations'),
          'SELECT count(*)::int AS cnt FROM public.project_configurations'
        ),
      },
    };

    const report = {
      meta: {
        script: 'scripts/tmp-prod-reconcile-inspect.mjs',
        mode: 'READ_ONLY_TRANSACTION',
        transactionReadOnlyVerified: true,
        host: target.hostname,
        pooledEndpoint: false,
        databaseName: dbName,
        previewDatabaseUrlSetInEnv: Boolean(process.env.PREVIEW_DATABASE_URL),
        serverTime: identityRes.rows[0]?.server_time || null,
        ledger: {
          exists: ledgerExists,
          recordedCount: ledgerRows.length,
          recordedTimestamps: ledgerRows.map((r) => Number(r.created_at)),
        },
      },
      section1_mediaAssets_0009: section1MediaAssets,
      section2_siteVisits_0011: section2SiteVisits,
      section3_missing0012Tables: section3Missing0012Tables,
      section4_plotArea_0012: section4PlotArea,
      section5_integrityObjects_0012: section5IntegrityObjects,
      section6_conflictsAndOrphans_countsOnly: section6ConflictsAndOrphans,
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (inReadOnlyTx) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    await client.end().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('[tmp-prod-reconcile-inspect] ABORTED:', redactSecrets(err?.message || String(err)));
  process.exit(1);
});
