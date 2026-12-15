import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import {
  ADVISORY_LOCK_KEY,
  analyzeMigrationSql,
  loadAndValidateJournal,
  normalizeDatabaseUrl,
  reconcileLedgerWithJournal,
  redactSecretsInText,
  resolveAndClassifyMigrationTarget,
  runReadOnlyPreflightReport,
  selectMigrationsForExecution,
  splitMigrationStatements,
  type LoadedMigration,
  type MigrationMode,
  type MigrationTargetKind,
  type PreflightReport,
  type QueryableClient,
  type TargetClassification,
} from './lib/migration-safety';

export { loadAndValidateJournal, splitMigrationStatements };

export interface MigrationClient extends QueryableClient {
  connect?: () => Promise<unknown>;
  end?: () => Promise<unknown>;
}

export interface RunMigrationsOptions {
  preflightOnly?: boolean;
  dryRun?: boolean;
  planOnly?: boolean;
  verifyOnly?: boolean;
  target?: MigrationTargetKind;
  urlEnvName?: string;
  to?: string;
  only?: string;
  allowProductionMigrations?: boolean;
  allowProductionRead?: boolean;
  approve0014?: boolean;
  approve0015?: boolean;
  approve0016?: boolean;
  approve0017?: boolean;
  approve0018?: boolean;
  approve0019?: boolean;
  approve0020?: boolean;
  approve0021?: boolean;
  approve0022?: boolean;
  approve0023?: boolean;
  approve0024?: boolean;
  approve0025?: boolean;
  prodMaintApprove0015?: boolean;
  prodMaintApprove0016?: boolean;
  prodMaintApprove0017?: boolean;
  prodMaintApprove0018?: boolean;
  prodMaintApprove0019?: boolean;
  prodMaintApprove0020?: boolean;
  prodMaintApprove0025?: boolean;
  json?: boolean;
  redactConnectionLogs?: boolean;
  drizzleDirOverride?: string;
  envOverride?: Partial<NodeJS.ProcessEnv> & Record<string, string | undefined>;
  clientFactory?: (connectionString: string) => MigrationClient;
}

export interface RunMigrationsResult {
  mode: MigrationMode;
  target: TargetClassification;
  applied: number;
  pending: string[];
  selected: string[];
  report?: PreflightReport;
  migration0022Integrity?: Migration0022IntegritySummary;
}

export async function verifySchemaIntegrity(client: QueryableClient): Promise<void> {
  const requiredTables = [
    'projects',
    'project_configurations',
    'customers',
    'customer_otp_challenges',
    'customer_auth_sessions',
    'customer_partner_profiles',
    'customer_partner_audit_history',
    'property_submissions',
    'property_submission_reviews',
    'partner_attestations',
    'property_submission_duplicate_flags',
    'property_submission_change_requests',
    'resale_listings',
    'rental_listings',
    'site_visits',
    'enquiries',
    'audit_logs',
    'media_assets',
    'notifications',
    'rate_limit_buckets',
  ];

  const tablesRes = await client.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
    [requiredTables]
  );
  const foundTables = new Set(tablesRes.rows.map((r) => r.tablename));
  const missingTables = requiredTables.filter((t) => !foundTables.has(t));
  if (missingTables.length > 0) {
    throw new Error(`Post-migration verification failed: missing tables: ${missingTables.join(', ')}`);
  }

  // Verify ON DELETE RESTRICT evidentiary FKs (confdeltype = 'r')
  const fkRes = await client.query<{ conname: string; relname: string; confdeltype: string }>(`
    SELECT c.conname, cls.relname, c.confdeltype::text AS confdeltype
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    WHERE c.contype = 'f'
      AND cls.relname IN (
        'property_submissions',
        'property_submission_reviews',
        'partner_attestations',
        'customer_partner_profiles',
        'customer_partner_audit_history'
      )
  `);

  const restrictChecks: Array<{ table: string; pattern: string }> = [
    { table: 'property_submissions', pattern: 'submitter_customer_id' },
    { table: 'property_submission_reviews', pattern: 'submission_id' },
    { table: 'partner_attestations', pattern: 'fk_partner_attestation_ownership' },
    { table: 'customer_partner_profiles', pattern: 'customer_id' },
    { table: 'customer_partner_audit_history', pattern: 'customer_id' },
  ];

  for (const check of restrictChecks) {
    const matching = fkRes.rows.filter(
      (r) => r.relname === check.table && r.conname.includes(check.pattern)
    );
    if (matching.length === 0 || matching.some((r) => r.confdeltype !== 'r')) {
      throw new Error(
        `Post-migration verification failed: expected ON DELETE RESTRICT FK matching ${check.table}.${check.pattern}`
      );
    }
  }

  // Verify immutability triggers
  const trgRes = await client.query<{ tgname: string }>(`
    SELECT tgname
    FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgname IN (
        'trg_partner_attestations_immutable',
        'trg_property_submission_reviews_immutable',
        'trg_customer_partner_audit_immutable',
        'trg_prevent_truncate_attestations',
        'trg_prevent_truncate_reviews',
        'trg_prevent_truncate_audit'
      )
  `);
  const foundTriggers = new Set(trgRes.rows.map((r) => r.tgname));
  if (foundTriggers.size < 6) {
    throw new Error(
      `Post-migration verification failed: expected 6 immutability triggers, found ${foundTriggers.size}`
    );
  }

  // Verify plot_area numeric(12,2) on resale_listings and rental_listings
  const plotColRes = await client.query<{
    table_name: string;
    data_type: string;
    numeric_precision: number | null;
    numeric_scale: number | null;
  }>(`
    SELECT table_name, data_type, numeric_precision, numeric_scale
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('resale_listings', 'rental_listings')
      AND column_name = 'plot_area'
  `);
  if (
    plotColRes.rows.length !== 2 ||
    plotColRes.rows.some(
      (r) => r.data_type !== 'numeric' || Number(r.numeric_precision) !== 12 || Number(r.numeric_scale) !== 2
    )
  ) {
    throw new Error(
      'Post-migration verification failed: plot_area must be numeric(12,2) on resale_listings and rental_listings'
    );
  }

  // Phase 3 (0014): Verify project_configurations.bedroom_count numeric(4,1) and typology NOT NULL
  const configColRes = await client.query<{
    column_name: string;
    data_type: string;
    numeric_precision: number | null;
    numeric_scale: number | null;
    is_nullable: string;
  }>(`
    SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_configurations'
      AND column_name IN ('bedroom_count', 'typology')
  `);

  const bedroomCol = configColRes.rows.find((r) => r.column_name === 'bedroom_count');
  if (
    !bedroomCol ||
    bedroomCol.data_type !== 'numeric' ||
    Number(bedroomCol.numeric_precision) !== 4 ||
    Number(bedroomCol.numeric_scale) !== 1
  ) {
    throw new Error(
      `Post-migration verification failed: project_configurations.bedroom_count must be numeric(4,1), found ${
        bedroomCol
          ? `${bedroomCol.data_type}(${bedroomCol.numeric_precision},${bedroomCol.numeric_scale})`
          : 'MISSING'
      }`
    );
  }

  const typologyCol = configColRes.rows.find((r) => r.column_name === 'typology');
  if (!typologyCol || typologyCol.is_nullable !== 'NO') {
    throw new Error(
      `Post-migration verification failed: project_configurations.typology must exist and be NOT NULL (found ${
        typologyCol ? `nullable=${typologyCol.is_nullable}` : 'MISSING'
      })`
    );
  }

  // Phase 3 (0014): Verify CHECK constraints on project_configurations
  const requiredConfigChecks = [
    'chk_project_configurations_typology',
    'chk_project_configurations_bedroom_count_half_step',
  ];
  const checkRes = await client.query<{ conname: string }>(
    `
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public'
      AND cls.relname = 'project_configurations'
      AND c.contype = 'c'
      AND c.conname = ANY($1::text[])
    `,
    [requiredConfigChecks]
  );
  const foundChecks = new Set(checkRes.rows.map((r) => r.conname));
  const missingChecks = requiredConfigChecks.filter((name) => !foundChecks.has(name));
  if (missingChecks.length > 0) {
    throw new Error(
      `Post-migration verification failed: missing Phase 3 CHECK constraint(s) on project_configurations: ${missingChecks.join(', ')}`
    );
  }

  // Verify required unique and performance/Phase 3 indexes
  const requiredIndexes = [
    'idx_customers_canonical_phone_unique',
    'uq_resale_listings_slug_not_null',
    'uq_rental_listings_slug_not_null',
    'uq_site_visits_active_enquiry_slot',
    'uq_enquiries_idempotency_key',
    'idx_property_submissions_customer_status_updated',
    'idx_project_configurations_typology_bhk',
  ];
  const idxRes = await client.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
    [requiredIndexes]
  );
  const foundIndexes = new Set(idxRes.rows.map((r) => r.indexname));
  const missingIndexes = requiredIndexes.filter((i) => !foundIndexes.has(i));
  if (missingIndexes.length > 0) {
    throw new Error(
      `Post-migration verification failed: missing required indexes: ${missingIndexes.join(', ')}`
    );
  }
}

export const MIGRATION_0018_TAG = '0018_poi_coordinate_precision_governance';
export const MIGRATION_0018_WHEN = 1800500000000;

/**
 * Explicit post-Migration-0018 schema & ledger verification (Stage 1.2.2 L6):
 * 1. Verifies places.coordinate_precision_status column exists, is NOT NULL,
 *    and defaults to 'UNVERIFIED_LEGACY_COORDINATE'.
 * 2. Verifies CHECK constraint chk_places_coordinate_precision_status exists on public.places.
 * 3. Verifies drizzle.__drizzle_migrations ledger records Migration 0018 (when=1800500000000)
 *    with the expected SHA-256 hash when provided.
 */
export async function verifyMigration0018Integrity(
  client: QueryableClient,
  expectedHash?: string
): Promise<void> {
  const colRes = await client.query<{
    column_name: string;
    data_type: string;
    character_maximum_length: number | null;
    is_nullable: string;
    column_default: string | null;
  }>(
    `
    SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'places'
      AND column_name = 'coordinate_precision_status'
    `
  );

  const col = colRes.rows[0];
  if (!col) {
    throw new Error(
      'Post-Migration-0018 verification failed: missing column public.places.coordinate_precision_status.'
    );
  }
  if (col.is_nullable !== 'NO') {
    throw new Error(
      `Post-Migration-0018 verification failed: public.places.coordinate_precision_status must be NOT NULL (found nullable=${col.is_nullable}).`
    );
  }
  if (!col.column_default || !col.column_default.includes('UNVERIFIED_LEGACY_COORDINATE')) {
    throw new Error(
      `Post-Migration-0018 verification failed: public.places.coordinate_precision_status must default to 'UNVERIFIED_LEGACY_COORDINATE' (found ${col.column_default ?? 'NONE'}).`
    );
  }

  const checkRes = await client.query<{ conname: string }>(
    `
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public'
      AND cls.relname = 'places'
      AND c.contype = 'c'
      AND c.conname = 'chk_places_coordinate_precision_status'
    `
  );
  if (checkRes.rows.length === 0) {
    throw new Error(
      'Post-Migration-0018 verification failed: missing CHECK constraint chk_places_coordinate_precision_status on public.places.'
    );
  }

  const ledgerRes = await client.query<{ id: number; hash: string; created_at: string }>(
    `
    SELECT id, hash, created_at::text AS created_at
    FROM "drizzle"."__drizzle_migrations"
    WHERE created_at = $1
    `,
    [MIGRATION_0018_WHEN]
  );
  const ledgerRow = ledgerRes.rows[0];
  if (!ledgerRow) {
    throw new Error(
      `Post-Migration-0018 verification failed: Migration 0018 (created_at=${MIGRATION_0018_WHEN}) is missing from drizzle.__drizzle_migrations.`
    );
  }
  if (expectedHash && ledgerRow.hash !== expectedHash) {
    throw new Error(
      `Post-Migration-0018 verification failed: Migration 0018 ledger hash mismatch (expected ${expectedHash}, found ${ledgerRow.hash}).`
    );
  }
}

export const MIGRATION_0022_TAG = '0022_property_portfolio_engine';
export const MIGRATION_0022_WHEN = 1802500000000;
export const MIGRATION_0022_TABLES = [
  'portfolio_clients',
  'property_portfolios',
  'portfolio_property_items',
  'portfolio_versions',
  'portfolio_version_item_snapshots',
  'portfolio_sharing_events',
] as const;
export const MIGRATION_0022_REQUIRED_TRIGGER = 'trg_enforce_portfolio_items_max_limit';
export const MIGRATION_0022_EXPECTED_FK_COUNT = 25;
export const MIGRATION_0022_REQUIRED_INDEXES = [
  'idx_portfolio_clients_assigned_staff',
  'idx_portfolio_clients_created_by_staff',
  'idx_portfolio_clients_customer_id',
  'idx_portfolio_clients_source_enquiry',
  'idx_portfolio_clients_updated_at',
  'idx_property_portfolios_client',
  'idx_property_portfolios_owner_status',
  'idx_property_portfolios_assigned_status',
  'idx_property_portfolios_status_updated',
  'idx_portfolio_items_portfolio_sort',
  'uq_portfolio_items_portfolio_project',
  'uq_portfolio_items_portfolio_resale',
  'uq_portfolio_items_portfolio_rental',
  'idx_portfolio_versions_portfolio_ver_desc',
  'idx_portfolio_ver_snapshots_version_sort',
  'idx_portfolio_sharing_portfolio',
  'idx_portfolio_sharing_version',
  'idx_portfolio_sharing_expires',
] as const;

export interface Migration0022IntegritySummary {
  tablesVerified: string[];
  triggerVerified: string;
  foreignKeyCount: number;
  validatedForeignKeyCount: number;
  unvalidatedConstraintCount: number;
  requiredIndexesVerified: number;
  totalIndexCount: number;
  invalidOrUnreadyIndexCount: number;
  ledgerRowId: number;
}

/**
 * Strictly read-only, fully parameterized post-Migration-0022 integrity verification:
 * 1. Verifies all 6 portfolio tables exist in public schema.
 * 2. Verifies trg_enforce_portfolio_items_max_limit trigger exists on public.portfolio_property_items.
 * 3. Verifies exact expected foreign-key count (25) across the 6 portfolio tables and that all FKs are validated.
 * 4. Verifies zero unvalidated constraints exist on the 6 portfolio tables.
 * 5. Verifies all 18 required Migration 0022 indexes exist and zero invalid/unready indexes exist on the 6 tables.
 * 6. Verifies drizzle.__drizzle_migrations records Migration 0022 (when=1802500000000) with matching SHA-256 hash.
 *
 * NEVER applies or reruns Migration 0022 and NEVER executes DDL/DML statements.
 */
export async function verifyMigration0022Integrity(
  client: QueryableClient,
  expectedHash?: string
): Promise<Migration0022IntegritySummary> {
  const portfolioTables = [...MIGRATION_0022_TABLES];

  // 1. Verify all 6 portfolio tables exist
  const tablesRes = await client.query<{ tablename: string }>(
    `
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename = ANY($1::text[])
    ORDER BY tablename ASC
    `,
    [portfolioTables]
  );
  const foundTables = new Set(tablesRes.rows.map((r) => r.tablename));
  const missingTables = portfolioTables.filter((t) => !foundTables.has(t));
  if (missingTables.length > 0) {
    throw new Error(
      `Post-Migration-0022 verification failed: missing portfolio table(s): ${missingTables.join(', ')}.`
    );
  }

  // 2. Verify max-items trigger exists on public.portfolio_property_items
  const triggerRes = await client.query<{ tgname: string }>(
    `
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class cls ON cls.oid = t.tgrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE NOT t.tgisinternal
      AND ns.nspname = 'public'
      AND cls.relname = $1
      AND t.tgname = $2
    `,
    ['portfolio_property_items', MIGRATION_0022_REQUIRED_TRIGGER]
  );
  if (triggerRes.rows.length === 0) {
    throw new Error(
      `Post-Migration-0022 verification failed: missing trigger ${MIGRATION_0022_REQUIRED_TRIGGER} on public.portfolio_property_items.`
    );
  }

  // 3. Verify foreign-key count and validation state across all 6 portfolio tables
  const fkRes = await client.query<{ fk_count: number; validated_fk_count: number }>(
    `
    SELECT
      count(*)::int AS fk_count,
      count(*) FILTER (WHERE c.convalidated)::int AS validated_fk_count
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public'
      AND cls.relname = ANY($1::text[])
      AND c.contype = 'f'
    `,
    [portfolioTables]
  );
  const fkRow = fkRes.rows[0];
  const fkCount = Number(fkRow?.fk_count ?? 0);
  const validatedFkCount = Number(fkRow?.validated_fk_count ?? 0);
  if (fkCount !== MIGRATION_0022_EXPECTED_FK_COUNT) {
    throw new Error(
      `Post-Migration-0022 verification failed: expected ${MIGRATION_0022_EXPECTED_FK_COUNT} portfolio foreign keys, found ${fkCount}.`
    );
  }
  if (validatedFkCount !== fkCount) {
    throw new Error(
      `Post-Migration-0022 verification failed: found ${fkCount - validatedFkCount} unvalidated portfolio foreign key(s).`
    );
  }

  // 4. Verify zero unvalidated constraints of any kind on the 6 portfolio tables
  const unvalidatedRes = await client.query<{ conname: string }>(
    `
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public'
      AND cls.relname = ANY($1::text[])
      AND NOT c.convalidated
    ORDER BY c.conname ASC
    `,
    [portfolioTables]
  );
  if (unvalidatedRes.rows.length > 0) {
    throw new Error(
      `Post-Migration-0022 verification failed: unvalidated constraint(s) detected on portfolio tables: ${unvalidatedRes.rows.map((r) => r.conname).join(', ')}.`
    );
  }

  // 5. Verify all required 0022 indexes exist and zero invalid/unready indexes exist
  const indexesRes = await client.query<{ indexname: string }>(
    `
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = ANY($1::text[])
    ORDER BY indexname ASC
    `,
    [portfolioTables]
  );
  const foundIndexes = new Set(indexesRes.rows.map((r) => r.indexname));
  const missingIndexes = MIGRATION_0022_REQUIRED_INDEXES.filter((idx) => !foundIndexes.has(idx));
  if (missingIndexes.length > 0) {
    throw new Error(
      `Post-Migration-0022 verification failed: missing portfolio index(es): ${missingIndexes.join(', ')}.`
    );
  }

  const invalidIdxRes = await client.query<{ indexname: string }>(
    `
    SELECT idx.relname AS indexname
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = 'public'
      AND tbl.relname = ANY($1::text[])
      AND (NOT i.indisvalid OR NOT i.indisready)
    ORDER BY idx.relname ASC
    `,
    [portfolioTables]
  );
  if (invalidIdxRes.rows.length > 0) {
    throw new Error(
      `Post-Migration-0022 verification failed: invalid or unready portfolio index(es) detected: ${invalidIdxRes.rows.map((r) => r.indexname).join(', ')}.`
    );
  }

  // 6. Verify Drizzle migration ledger record for 0022
  const ledgerRes = await client.query<{ id: number; hash: string; created_at: string }>(
    `
    SELECT id, hash, created_at::text AS created_at
    FROM "drizzle"."__drizzle_migrations"
    WHERE created_at = $1
    `,
    [MIGRATION_0022_WHEN]
  );
  const ledgerRow = ledgerRes.rows[0];
  if (!ledgerRow) {
    throw new Error(
      `Post-Migration-0022 verification failed: Migration 0022 (created_at=${MIGRATION_0022_WHEN}) is missing from drizzle.__drizzle_migrations.`
    );
  }
  if (expectedHash && ledgerRow.hash !== expectedHash) {
    throw new Error(
      `Post-Migration-0022 verification failed: Migration 0022 ledger hash mismatch (expected ${expectedHash}, found ${ledgerRow.hash}).`
    );
  }

  return {
    tablesVerified: tablesRes.rows.map((r) => r.tablename),
    triggerVerified: triggerRes.rows[0].tgname,
    foreignKeyCount: fkCount,
    validatedForeignKeyCount: validatedFkCount,
    unvalidatedConstraintCount: 0,
    requiredIndexesVerified: MIGRATION_0022_REQUIRED_INDEXES.length,
    totalIndexCount: indexesRes.rows.length,
    invalidOrUnreadyIndexCount: 0,
    ledgerRowId: Number(ledgerRow.id),
  };
}

export function parseMigrationCliArgs(argv: string[]): RunMigrationsOptions {
  const opts: RunMigrationsOptions = {};
  for (const arg of argv) {
    if (arg === '--preflight-only') opts.preflightOnly = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--plan') opts.planOnly = true;
    else if (arg === '--verify-only' || arg === '--verify') opts.verifyOnly = true;
    else if (arg === '--allow-production-read') opts.allowProductionRead = true;
    else if (arg === '--approve-0014') opts.approve0014 = true;
    else if (arg === '--approve-0015') opts.approve0015 = true;
    else if (arg === '--approve-0016') opts.approve0016 = true;
    else if (arg === '--approve-0017') opts.approve0017 = true;
    else if (arg === '--approve-0018') opts.approve0018 = true;
    else if (arg === '--approve-0019') opts.approve0019 = true;
    else if (arg === '--approve-0020') opts.approve0020 = true;
    else if (arg === '--approve-0021') opts.approve0021 = true;
    else if (arg === '--approve-0022') opts.approve0022 = true;
    else if (arg === '--approve-0023') opts.approve0023 = true;
    else if (arg === '--approve-0024') opts.approve0024 = true;
    else if (arg === '--approve-0025') opts.approve0025 = true;
    else if (arg === '--prod-maint-approve-0015') opts.prodMaintApprove0015 = true;
    else if (arg === '--prod-maint-approve-0016') opts.prodMaintApprove0016 = true;
    else if (arg === '--prod-maint-approve-0017') opts.prodMaintApprove0017 = true;
    else if (arg === '--prod-maint-approve-0018') opts.prodMaintApprove0018 = true;
    else if (arg === '--prod-maint-approve-0019') opts.prodMaintApprove0019 = true;
    else if (arg === '--prod-maint-approve-0020') opts.prodMaintApprove0020 = true;
    else if (arg === '--prod-maint-approve-0025') opts.prodMaintApprove0025 = true;
    else if (arg === '--json') opts.json = true;
    else if (arg.startsWith('--target=')) {
      const val = arg.slice('--target='.length).trim().toLowerCase();
      if (val !== 'preview' && val !== 'production') {
        throw new Error(`Invalid --target="${val}". Expected "preview" or "production".`);
      }
      opts.target = val;
    } else if (arg.startsWith('--url-env=')) {
      opts.urlEnvName = arg.slice('--url-env='.length).trim();
    } else if (arg.startsWith('--to=')) {
      opts.to = arg.slice('--to='.length).trim();
    } else if (arg.startsWith('--only=')) {
      opts.only = arg.slice('--only='.length).trim();
    }
  }
  return opts;
}

async function applySingleMigration(
  client: MigrationClient,
  migration: LoadedMigration
): Promise<void> {
  const analysis = analyzeMigrationSql(migration.sql, migration.idx);
  const statements = splitMigrationStatements(migration.sql);

  if (analysis.requiresNonTransactional) {
    console.log(
      `[db:migrate] Applying ${migration.tag} (${migration.when}) [NON_TRANSACTIONAL: ${analysis.nonTransactionalReasons.join('; ')}]...`
    );
    await client.query(`SET lock_timeout = '10s'`);
    await client.query(`SET statement_timeout = '120s'`);
    try {
      for (const stmt of statements) {
        await client.query(stmt);
      }
      await client.query('BEGIN');
      try {
        await client.query(
          `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
          [migration.hash, migration.when]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
    } finally {
      await client.query(`RESET lock_timeout`).catch(() => undefined);
      await client.query(`RESET statement_timeout`).catch(() => undefined);
    }
    console.log(`[db:migrate] Applied & recorded ${migration.tag} (non-transactional DDL).`);
    return;
  }

  console.log(`[db:migrate] Applying ${migration.tag} (${migration.when}) [TRANSACTIONAL]...`);
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL lock_timeout = '10s'`);
    await client.query(`SET LOCAL statement_timeout = '60s'`);

    if (migration.idx === 11) {
      await client.query(`
        DO $$
        BEGIN
          IF to_regclass('public.site_visits') IS NOT NULL THEN
            SET LOCAL lock_timeout = '5s';
            LOCK TABLE public.site_visits IN EXCLUSIVE MODE;
          END IF;
        END $$;
      `);
    }

    for (let i = 0; i < statements.length; i++) {
      await client.query(statements[i]);
    }

    await client.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
      [migration.hash, migration.when]
    );

    await client.query('COMMIT');
    console.log(`[db:migrate] Committed ${migration.tag}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    const msg = redactSecretsInText(err instanceof Error ? err.message : String(err));
    throw new Error(`Migration ${migration.tag} failed and was rolled back cleanly: ${msg}`);
  }
}

export async function runMigrations(options: RunMigrationsOptions = {}): Promise<RunMigrationsResult> {
  const env = options.envOverride ?? process.env;
  const cliArgs = options.envOverride ? {} : parseMigrationCliArgs(process.argv.slice(2));
  const merged: RunMigrationsOptions = { ...cliArgs, ...options };

  const mode: MigrationMode = merged.verifyOnly
    ? 'VERIFY'
    : merged.planOnly
      ? 'PLAN'
      : merged.dryRun
        ? 'DRY_RUN'
        : merged.preflightOnly
          ? 'PREFLIGHT'
          : 'APPLY';

  const approve0014 =
    merged.approve0014 ?? (env.APPROVE_MIGRATION_0014 || '').trim().toLowerCase() === 'true';
  const approve0015 =
    merged.approve0015 ?? (env.APPROVE_MIGRATION_0015 || '').trim().toLowerCase() === 'true';
  const approve0016 =
    merged.approve0016 ?? (env.APPROVE_MIGRATION_0016 || '').trim().toLowerCase() === 'true';
  const approve0017 =
    merged.approve0017 ?? (env.APPROVE_MIGRATION_0017 || '').trim().toLowerCase() === 'true';
  const approve0018 =
    merged.approve0018 ?? (env.APPROVE_MIGRATION_0018 || '').trim().toLowerCase() === 'true';
  const approve0019 =
    merged.approve0019 ?? (env.APPROVE_MIGRATION_0019 || '').trim().toLowerCase() === 'true';
  const approve0020 =
    merged.approve0020 ?? (env.APPROVE_MIGRATION_0020 || '').trim().toLowerCase() === 'true';
  const approve0021 =
    merged.approve0021 ?? (env.APPROVE_MIGRATION_0021 || '').trim().toLowerCase() === 'true';
  const approve0022 =
    merged.approve0022 ?? (env.APPROVE_MIGRATION_0022 || '').trim().toLowerCase() === 'true';
  const approve0023 =
    merged.approve0023 ?? (env.APPROVE_MIGRATION_0023 || '').trim().toLowerCase() === 'true';
  const approve0024 =
    merged.approve0024 ?? (env.APPROVE_MIGRATION_0024 || '').trim().toLowerCase() === 'true';
  const approve0025 =
    merged.approve0025 ?? (env.APPROVE_MIGRATION_0025 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0015 =
    merged.prodMaintApprove0015 ?? (env.PROD_MAINT_APPROVE_15 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0016 =
    merged.prodMaintApprove0016 ?? (env.PROD_MAINT_APPROVE_16 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0017 =
    merged.prodMaintApprove0017 ?? (env.PROD_MAINT_APPROVE_17 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0018 =
    merged.prodMaintApprove0018 ?? (env.PROD_MAINT_APPROVE_18 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0019 =
    merged.prodMaintApprove0019 ?? (env.PROD_MAINT_APPROVE_19 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0020 =
    merged.prodMaintApprove0020 ?? (env.PROD_MAINT_APPROVE_20 || '').trim().toLowerCase() === 'true';
  const prodMaintApprove0025 =
    merged.prodMaintApprove0025 ?? (env.PROD_MAINT_APPROVE_25 || '').trim().toLowerCase() === 'true';

  if (mode === 'APPLY' && env.ALLOW_DB_MIGRATIONS !== 'true') {
    throw new Error('MIGRATION ABORTED: ALLOW_DB_MIGRATIONS="true" is strictly required for write execution.');
  }

  // Step 1: Pre-connection static target classification
  const preCheck = resolveAndClassifyMigrationTarget({
    target: merged.target,
    urlEnvName: merged.urlEnvName,
    mode,
    env,
    allowProductionMigrations: merged.allowProductionMigrations,
    allowProductionRead: merged.allowProductionRead,
  });

  if (!preCheck.resolvedUrl || !preCheck.classification.allowedForMode) {
    throw new Error(
      preCheck.classification.blockReason ||
        `MIGRATION ABORTED: Target classified as ${preCheck.classification.classification} and is not permitted for mode ${mode}.`
    );
  }

  // Step 2: Validate journal and SQL files cleanly BEFORE touching network/DB
  const drizzleDir = merged.drizzleDirOverride ?? path.resolve(process.cwd(), 'drizzle');
  if (!fs.existsSync(drizzleDir)) {
    throw new Error(`MIGRATION ABORTED: Drizzle directory not found at ${drizzleDir}`);
  }
  const migrations = loadAndValidateJournal(drizzleDir);

  const client: MigrationClient = merged.clientFactory
    ? merged.clientFactory(normalizeDatabaseUrl(preCheck.resolvedUrl))
    : new Client({ connectionString: normalizeDatabaseUrl(preCheck.resolvedUrl) });

  let advisoryLockAcquired = false;
  if (client.connect) {
    await client.connect();
  }

  try {
    // Query live database identity
    const metaRes = await client.query<{
      db_name: string;
      db_user: string;
      pg_version?: string;
    }>(`SELECT current_database() AS db_name, current_user AS db_user, version() AS pg_version`);

    const meta = metaRes.rows[0];
    const dbName = String(meta?.db_name || '').trim();
    if (!dbName) {
      throw new Error('MIGRATION ABORTED: current_database() returned an empty identifier.');
    }

    // Step 3: Post-connection target verification (never trust DB name alone)
    const verifiedTarget = resolveAndClassifyMigrationTarget({
      target: merged.target,
      urlEnvName: merged.urlEnvName,
      mode,
      env,
      dbMetadata: {
        currentDatabase: dbName,
        currentUser: meta?.db_user,
        serverVersion: meta?.pg_version,
      },
      allowProductionMigrations: merged.allowProductionMigrations,
      allowProductionRead: merged.allowProductionRead,
    });

    if (!verifiedTarget.classification.allowedForMode) {
      throw new Error(
        verifiedTarget.classification.blockReason ||
          `MIGRATION ABORTED: Verified target classified as ${verifiedTarget.classification.classification}.`
      );
    }

    const tc = verifiedTarget.classification;
    const redactLogs = merged.redactConnectionLogs === true;
    const loggedHost = redactLogs ? '[REDACTED_HOST]' : tc.hostname;
    const loggedUser = redactLogs ? '[REDACTED_USER]' : meta?.db_user || 'unknown';
    console.log(
      `[db:migrate] Mode: ${mode} | Classification: ${tc.classification} | Host: ${loggedHost} | DB: ${dbName} | User: ${loggedUser}`
    );
    for (const w of tc.warnings) {
      let loggedWarning = w;
      if (redactLogs) {
        loggedWarning = redactSecretsInText(loggedWarning);
        if (tc.hostname) {
          loggedWarning = loggedWarning.split(tc.hostname).join('[REDACTED_HOST]');
        }
        loggedWarning = loggedWarning.replace(
          /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi,
          '[REDACTED_HOST]'
        );
        if (meta?.db_user && meta.db_user.length >= 3) {
          loggedWarning = loggedWarning.split(meta.db_user).join('[REDACTED_USER]');
        }
      }
      console.log(`[db:migrate] Note: ${loggedWarning}`);
    }

    // Step 4: Strictly read-only execution for PREFLIGHT, DRY_RUN, PLAN, VERIFY
    if (mode !== 'APPLY') {
      await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const report = await runReadOnlyPreflightReport({
          client,
          target: tc,
          drizzleDir,
          mode,
          to: merged.to,
          only: merged.only,
          approve0014,
          approve0015,
          approve0016,
          approve0017,
          approve0018,
          approve0019,
          approve0020,
          approve0021,
          approve0022,
          approve0023,
          approve0024,
          approve0025,
          prodMaintApprove0015,
          prodMaintApprove0016,
          prodMaintApprove0017,
          prodMaintApprove0018,
          prodMaintApprove0019,
          prodMaintApprove0020,
          prodMaintApprove0025,
        });

        let migration0022Integrity: Migration0022IntegritySummary | undefined;
        if (mode === 'VERIFY' && report.ledger.appliedTags.includes(MIGRATION_0022_TAG)) {
          const mig0022 = migrations.find((m) => m.idx === 22);
          migration0022Integrity = await verifyMigration0022Integrity(client, mig0022?.hash);
        }

        await client.query('ROLLBACK');

        const selection = selectMigrationsForExecution(
          migrations,
          {
            trackingTableExists: report.ledger.trackingTableExists,
            recordedCount: report.ledger.recordedCount,
            appliedMigrations: report.ledger.appliedTags.map((tag) => {
              const m = migrations.find((x) => x.tag === tag)!;
              return { idx: m.idx, tag: m.tag, when: m.when, id: 0, hash: m.hash };
            }),
            pendingMigrations: report.ledger.pendingTags.map(
              (tag) => migrations.find((x) => x.tag === tag)!
            ),
            checksumMismatches: report.ledger.checksumMismatches,
            duplicateTimestamps: report.ledger.duplicateTimestamps,
            outOfOrderTags: report.ledger.outOfOrderTags,
            unknownTimestamps: report.ledger.unknownTimestamps,
          },
          {
            to: merged.to,
            only: merged.only,
            approve0014,
            approve0015,
            approve0016,
            approve0017,
            approve0018,
            approve0019,
            approve0020,
            approve0021,
            approve0022,
            approve0023,
            approve0024,
            approve0025,
            prodMaintApprove0015,
            prodMaintApprove0016,
            prodMaintApprove0017,
            prodMaintApprove0018,
            prodMaintApprove0019,
            prodMaintApprove0020,
            prodMaintApprove0025,
            isProductionTarget: tc.classification === 'PRODUCTION',
          }
        );

        if (selection.blockedReason && mode === 'DRY_RUN') {
          throw new Error(`DRY-RUN ABORTED: ${selection.blockedReason}`);
        }

        if (mode === 'VERIFY' && report.readiness === 'BLOCKED') {
          throw new Error(`SCHEMA VERIFICATION FAILED: ${report.blockers.join(' | ')}`);
        }

        return {
          mode,
          target: tc,
          applied: 0,
          pending: report.ledger.pendingTags,
          selected: selection.selected.map((m) => m.tag),
          report,
          ...(migration0022Integrity ? { migration0022Integrity } : {}),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
    }

    // Step 5: APPLY mode — acquire PostgreSQL advisory lock first
    const lockRes = await client.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS locked`,
      [ADVISORY_LOCK_KEY]
    );
    if (!lockRes.rows[0]?.locked) {
      throw new Error(
        'MIGRATION ABORTED: Another migration runner currently holds the PostgreSQL advisory lock.'
      );
    }
    advisoryLockAcquired = true;

    const trackingExistsRes = await client.query<{ reg: string | null }>(
      `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`
    );
    const trackingTableExists = Boolean(trackingExistsRes.rows[0]?.reg);

    const appliedRows = trackingTableExists
      ? (
          await client.query<{ id: number; hash: string; created_at: string | number }>(
            `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
          )
        ).rows
      : [];

    const ledgerAudit = reconcileLedgerWithJournal(migrations, appliedRows, trackingTableExists);
    const selection = selectMigrationsForExecution(migrations, ledgerAudit, {
      to: merged.to,
      only: merged.only,
      approve0014,
      approve0015,
      approve0016,
      approve0017,
      approve0018,
      approve0019,
      approve0020,
      approve0021,
      approve0022,
      approve0023,
      approve0024,
      approve0025,
      prodMaintApprove0015,
      prodMaintApprove0016,
      prodMaintApprove0017,
      prodMaintApprove0018,
      prodMaintApprove0019,
      prodMaintApprove0020,
      prodMaintApprove0025,
      isProductionTarget: tc.classification === 'PRODUCTION',
    });

    if (selection.blockedReason) {
      throw new Error(`MIGRATION ABORTED: ${selection.blockedReason}`);
    }
    for (const w of selection.warnings) {
      console.log(`[db:migrate] Note: ${w}`);
    }

    const toApply = selection.selected;
    console.log(
      `[db:migrate] Journal: ${migrations.length} | Recorded: ${ledgerAudit.appliedMigrations.length} | Pending: ${ledgerAudit.pendingMigrations.length} | Selected: ${toApply.map((m) => m.tag).join(', ') || 'NONE'}`
    );

    if (toApply.length === 0) {
      return {
        mode,
        target: tc,
        applied: 0,
        pending: ledgerAudit.pendingMigrations.map((m) => m.tag),
        selected: [],
      };
    }

    if (!trackingTableExists) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "drizzle";`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
          id serial PRIMARY KEY,
          hash text NOT NULL,
          created_at bigint
        );
      `);
    }

    let appliedCount = 0;
    for (const migration of toApply) {
      await applySingleMigration(client, migration);
      appliedCount++;
    }

    // Run full post-migration verification ONLY if all migrations up through 0014 are expected to be present;
    // when stopping early via --to=0013, run targeted verification of ledger consistency instead of asserting 0014 objects.
    const maxAppliedIdx = Math.max(
      ...ledgerAudit.appliedMigrations.map((m) => m.idx),
      ...toApply.map((m) => m.idx),
      -1
    );
    let migration0022Integrity: Migration0022IntegritySummary | undefined;
    if (maxAppliedIdx >= 14) {
      await verifySchemaIntegrity(client);
      if (maxAppliedIdx >= 18) {
        const mig0018 = migrations.find((m) => m.idx === 18);
        await verifyMigration0018Integrity(client, mig0018?.hash);
      }
      if (maxAppliedIdx >= 22) {
        const mig0022 = migrations.find((m) => m.idx === 22);
        migration0022Integrity = await verifyMigration0022Integrity(client, mig0022?.hash);
      }
      console.log(
        `[db:migrate] All ${appliedCount} selected migration(s) applied and full post-migration verification passed.`
      );
    } else {
      console.log(
        `[db:migrate] Applied ${appliedCount} selected migration(s) up to idx ${maxAppliedIdx}. Migration 0014 remains pending (full Phase 3 verifySchemaIntegrity deferred until 0014 is approved and applied).`
      );
    }

    return {
      mode,
      target: tc,
      applied: appliedCount,
      pending: ledgerAudit.pendingMigrations.map((m) => m.tag),
      selected: toApply.map((m) => m.tag),
      ...(migration0022Integrity ? { migration0022Integrity } : {}),
    };
  } finally {
    if (advisoryLockAcquired) {
      await client.query(`SELECT pg_advisory_unlock($1)`, [ADVISORY_LOCK_KEY]).catch(() => undefined);
    }
    if (client.end) {
      await client.end().catch(() => undefined);
    }
  }
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]).endsWith('run-migrations.ts');
if (isCliEntry) {
  for (const envFile of ['.env.local', '.env']) {
    const envPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
  }
  runMigrations()
    .then((res) => {
      if (process.argv.includes('--json') && res.report) {
        console.log(JSON.stringify(res.report, null, 2));
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        '[db:migrate] ERROR:',
        redactSecretsInText(err instanceof Error ? err.message : String(err))
      );
      process.exit(1);
    });
}
