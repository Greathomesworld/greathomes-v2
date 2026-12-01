import path from 'node:path';
import { Client } from 'pg';
import { redactConnectionSecrets } from '@/src/db/client';
import {
  loadAndValidateJournal,
  mapPropertyTypeToTypology,
  redactSecretsInText,
  type EnvMap,
  type LoadedMigration,
} from '@/scripts/lib/migration-safety';
import {
  ASCON_ADVIKA_CONFIG_ID,
  ASCON_ADVIKA_PROJECT_ID,
} from './migrationDiagnosticService';

export class CompareAuditInProgressError extends Error {
  readonly code = 'COMPARE_AUDIT_IN_PROGRESS' as const;
  readonly statusCode = 409;

  constructor(
    message = 'A read-only Preview vs. Production comparison audit is already running. Please retry shortly.'
  ) {
    super(message);
    this.name = 'CompareAuditInProgressError';
  }
}

export interface SafeEndpointIdentity {
  envVar: 'PREVIEW_DATABASE_URL' | 'DATABASE_URL';
  label: 'Preview (Test_DB)' | 'Production (greathomes-production)';
  configured: boolean;
  configuredHost: string | null;
  connectedHost: string | null;
  baseComputeId: string | null;
  port: number | null;
  configuredWasPooler: boolean;
  attemptedDirectConnection: boolean;
  usedDirectConnection: boolean;
  connectionMode: 'DIRECT' | 'POOLER_FALLBACK' | 'UNCONNECTED';
  directAttemptError: string | null;
  logicalDatabaseName: string | null;
  connectedUser: string | null;
  postgresVersion: string | null;
  serverTimestamp: string | null;
  sslMode: string | null;
  transactionReadOnlyValue: string | null;
  transactionReadOnlyVerified: boolean;
  rollbackVerified: boolean;
}

export interface AuditedLedgerRow {
  idx: number;
  tag: string;
  when: number;
  expectedHash: string;
  recordedHash: string | null;
  ledgerRowId: number | null;
  status: 'APPLIED_MATCH' | 'HASH_MISMATCH' | 'MISSING_FROM_LEDGER';
}

export interface AuditedTableSummary {
  tableName: string;
  columnCount: number;
  rlsEnabled: boolean;
  rlsForced: boolean;
}

export interface AuditedForeignKey {
  tableName: string;
  constraintName: string;
  columns: string[];
  refTable: string | null;
  refColumns: string[];
  onDelete: string;
  onUpdate: string;
  validated: boolean;
  definition: string;
}

export interface AuditedCheckConstraint {
  tableName: string;
  constraintName: string;
  validated: boolean;
  definition: string;
}

export interface AuditedIndex {
  tableName: string;
  indexName: string;
  method: string;
  isUnique: boolean;
  isValid: boolean;
  isReady: boolean;
  definition: string;
}

export interface AuditedTrigger {
  tableName: string;
  triggerName: string;
  enabled: string;
  functionName: string;
  definition: string;
}

export interface AuditedFunction {
  functionName: string;
  signature: string;
  returnType: string;
  volatility: string;
  securityDefiner: boolean;
}

export interface AuditedDataIntegrity {
  tableRowCounts: Record<string, number | null>;
  duplicateCanonicalPhoneGroups: number | null;
  orphanedMediaCustomerRows: number | null;
  duplicateEnquiryIdempotencyKeys: number | null;
  activeSiteVisitDuplicateSlotGroups: number | null;
  cancelledSiteVisitRows: number | null;
  duplicateResaleSlugGroups: number | null;
  duplicateRentalSlugGroups: number | null;
  phase3BhkAudit: {
    totalConfigurations: number;
    nullBhk: number;
    negativeBhk: number;
    zeroBhk: number;
    integerBhk: number;
    fractionalHalfStepBhk: number;
    invalidBhk: number;
    minBedroomCount: string | null;
    maxBedroomCount: string | null;
    orphanedConfigurations: number;
    linkedFloorPlanMediaRows: number;
    linkedNewBookingAvailabilityRows: number;
    typologyColumnPresent: boolean;
    typologyColumnType: string | null;
    typologyNullable: string | null;
    typologyDefault: string | null;
    bedroomCountColumnType: string | null;
    asconAdvikaException: {
      found: boolean;
      projectName: string | null;
      configName: string | null;
      bedroomCount: string | null;
      typology: string | null;
      preservedAsNull: boolean;
    };
    backfillProjection: Array<{
      lifecycleStatus: string;
      sourcePropertyType: string;
      projectedTypology: string;
      configCount: number;
    }>;
  };
}

export interface AuditedDatabaseSnapshot {
  status: 'VERIFIED_READ_ONLY' | 'CONNECTION_FAILED' | 'UNCONFIGURED';
  error: string | null;
  identity: SafeEndpointIdentity;
  extensions: Array<{ name: string; version: string }>;
  ledger: {
    trackingTableExists: boolean;
    recordedCount: number;
    journalCount: number;
    duplicateTimestamps: number[];
    unknownTimestamps: number[];
    hashMismatchCount: number;
    missingTags: string[];
    rows: AuditedLedgerRow[];
  } | null;
  tables: AuditedTableSummary[];
  keyColumns: Array<{
    tableName: string;
    columnName: string;
    dataType: string;
    isNullable: boolean;
    columnDefault: string | null;
  }>;
  foreignKeys: AuditedForeignKey[];
  checkConstraints: AuditedCheckConstraint[];
  expectedIndexes: Array<{
    migrationTag: string;
    indexName: string;
    present: boolean;
    isValid: boolean | null;
    isReady: boolean | null;
    tableName: string | null;
    method: string | null;
    definition: string | null;
  }>;
  migration0013IndexColumns: Array<{
    position: number;
    columnName: string;
    sortDirection: 'ASC' | 'DESC';
  }>;
  invalidIndexesInPublic: AuditedIndex[];
  triggers: AuditedTrigger[];
  functions: AuditedFunction[];
  dataIntegrity: AuditedDataIntegrity | null;
}

export interface SideBySideComparisonSummary {
  bothConnectedReadOnly: boolean;
  computeHostsIsolated: boolean;
  sameComputeHostWarning: string | null;
  ledgerDiffs: Array<{
    idx: number;
    tag: string;
    previewStatus: string;
    productionStatus: string;
    matches: boolean;
  }>;
  tablesOnlyInPreview: string[];
  tablesOnlyInProduction: string[];
  expectedIndexDiffs: Array<{
    migrationTag: string;
    indexName: string;
    previewPresent: boolean;
    previewValid: boolean | null;
    productionPresent: boolean;
    productionValid: boolean | null;
    matches: boolean;
  }>;
  triggerDiffs: Array<{
    key: string;
    previewState: string;
    productionState: string;
    matches: boolean;
  }>;
  functionDiffs: Array<{
    functionName: string;
    previewPresent: boolean;
    productionPresent: boolean;
    matches: boolean;
  }>;
  foreignKeyDeleteRuleDiffs: Array<{
    tableName: string;
    columns: string;
    previewRule: string;
    productionRule: string;
    matches: boolean;
  }>;
  dataIntegrityComparison: Array<{
    metric: string;
    previewValue: string | number | null;
    productionValue: string | number | null;
  }>;
  recoveryPlan: Array<{
    step: number;
    target: 'PREVIEW' | 'PRODUCTION' | 'BOTH';
    severity: 'INFO' | 'ACTION_REQUIRED' | 'BLOCKER' | 'HOLD';
    title: string;
    detail: string;
  }>;
}

export interface LiveDatabaseComparisonReport {
  generatedAt: string;
  readOnlyEnforced: boolean;
  zeroMutationsGuaranteed: true;
  journalCount: number;
  preview: AuditedDatabaseSnapshot;
  production: AuditedDatabaseSnapshot;
  comparison: SideBySideComparisonSummary;
}

const KEY_TABLES = [
  'customers',
  'customer_otp_challenges',
  'media_assets',
  'enquiries',
  'rate_limit_buckets',
  'site_visits',
  'projects',
  'project_configurations',
  'project_media',
  'project_configuration_availabilities',
  'project_considerations',
  'location_market_snapshots',
  'market_events',
  'data_quality_issues',
  'editorial_articles',
  'notifications',
  'resale_listings',
  'rental_listings',
  'customer_partner_profiles',
  'customer_partner_audit_history',
  'property_submissions',
  'property_submission_reviews',
  'partner_attestations',
  'property_submission_duplicate_flags',
  'property_submission_change_requests',
] as const;

const EXPECTED_INDEXES: ReadonlyArray<{ migrationTag: string; indexName: string }> = [
  { migrationTag: '0008', indexName: 'idx_customers_canonical_phone_unique' },
  { migrationTag: '0009', indexName: 'idx_media_assets_customer' },
  { migrationTag: '0009', indexName: 'idx_media_assets_entity_sort' },
  { migrationTag: '0010', indexName: 'uq_enquiries_idempotency_key' },
  { migrationTag: '0010', indexName: 'idx_rate_limit_buckets_expires_at' },
  { migrationTag: '0011', indexName: 'uq_site_visits_active_enquiry_slot' },
  { migrationTag: '0011', indexName: 'uq_enquiries_idempotency_key_not_null' },
  { migrationTag: '0012', indexName: 'idx_customers_email_unique_non_null' },
  { migrationTag: '0012', indexName: 'uq_notifications_customer_dedup_key' },
  { migrationTag: '0012', indexName: 'uq_resale_listings_slug_not_null' },
  { migrationTag: '0012', indexName: 'uq_rental_listings_slug_not_null' },
  { migrationTag: '0012', indexName: 'idx_resale_listings_spatial' },
  { migrationTag: '0012', indexName: 'idx_rental_listings_spatial' },
  { migrationTag: '0012', indexName: 'idx_customer_partner_audit_created' },
  { migrationTag: '0012', indexName: 'uq_submission_dup_flag_pair' },
  { migrationTag: '0013', indexName: 'idx_property_submissions_customer_status_updated' },
  { migrationTag: '0014', indexName: 'idx_project_configurations_typology_bhk' },
];

const EXPECTED_TRIGGERS: ReadonlyArray<{ tableName: string; triggerName: string }> = [
  { tableName: 'partner_attestations', triggerName: 'trg_partner_attestations_immutable' },
  { tableName: 'partner_attestations', triggerName: 'trg_prevent_truncate_attestations' },
  { tableName: 'property_submission_reviews', triggerName: 'trg_property_submission_reviews_immutable' },
  { tableName: 'property_submission_reviews', triggerName: 'trg_prevent_truncate_reviews' },
  { tableName: 'customer_partner_audit_history', triggerName: 'trg_customer_partner_audit_immutable' },
  { tableName: 'customer_partner_audit_history', triggerName: 'trg_prevent_truncate_audit' },
];

const EXPECTED_FUNCTIONS = ['prevent_modification', 'prevent_truncate'] as const;

let activeCompareAudit = false;

function sanitizeRawEnvUrl(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  // Strip accidental KEY= prefix (e.g. DATABASE_URL='postgresql://...')
  cleaned = cleaned.replace(/^(?:export\s+)?[A-Z0-9_]+\s*=\s*/i, '').trim();
  // Strip accidental `psql ` CLI snippet prefix from Neon Console
  cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  // Strip surrounding quotes (single or double) repeatedly if nested
  cleaned = cleaned.replace(/^["']+|["']+$/g, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function scrubError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  return redactSecretsInText(redactConnectionSecrets(raw));
}

function mapPgActionCode(code: string | null | undefined): string {
  switch (code) {
    case 'r':
      return 'RESTRICT';
    case 'a':
      return 'NO ACTION';
    case 'c':
      return 'CASCADE';
    case 'n':
      return 'SET NULL';
    case 'd':
      return 'SET DEFAULT';
    default:
      return code || 'UNKNOWN';
  }
}

function mapPgVolatility(code: string | null | undefined): string {
  switch (code) {
    case 'v':
      return 'VOLATILE';
    case 's':
      return 'STABLE';
    case 'i':
      return 'IMMUTABLE';
    default:
      return code || 'UNKNOWN';
  }
}

function normalizeTlsMode(connectionString: string): string {
  if (
    connectionString.includes('sslmode=') &&
    !connectionString.includes('uselibpqcompat=') &&
    !connectionString.includes('sslmode=verify-full')
  ) {
    return connectionString.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
  }
  return connectionString;
}

function deriveConnectionCandidates(rawUrl: string): {
  configuredHost: string;
  baseComputeId: string;
  port: number;
  wasPooler: boolean;
  sslMode: string | null;
  directUrl: string | null;
  configuredUrl: string;
} {
  const parsed = new URL(rawUrl);
  const configuredHost = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 5432;
  const wasPooler = configuredHost.includes('-pooler.');
  const baseComputeId = configuredHost.split('.')[0].replace(/-pooler$/, '');
  const sslMode = parsed.searchParams.get('sslmode');
  const configuredUrl = normalizeTlsMode(rawUrl);

  let directUrl: string | null = null;
  if (wasPooler) {
    const directParsed = new URL(configuredUrl);
    directParsed.hostname = configuredHost.replace('-pooler.', '.');
    directUrl = directParsed.toString();
  }

  return {
    configuredHost,
    baseComputeId,
    port,
    wasPooler,
    sslMode,
    directUrl,
    configuredUrl,
  };
}

async function openReadOnlyClient(
  connectionString: string
): Promise<Client> {
  const client = new Client({
    connectionString,
    application_name: 'greathomes_readonly_audit',
    connectionTimeoutMillis: 15000,
    query_timeout: 20000,
  });
  await client.connect();
  return client;
}

async function auditSingleDatabase(params: {
  envVar: 'PREVIEW_DATABASE_URL' | 'DATABASE_URL';
  label: 'Preview (Test_DB)' | 'Production (greathomes-production)';
  rawUrl: string | null;
  migrations: LoadedMigration[];
}): Promise<AuditedDatabaseSnapshot> {
  const { envVar, label, rawUrl, migrations } = params;

  const baseIdentity: SafeEndpointIdentity = {
    envVar,
    label,
    configured: Boolean(rawUrl),
    configuredHost: null,
    connectedHost: null,
    baseComputeId: null,
    port: null,
    configuredWasPooler: false,
    attemptedDirectConnection: false,
    usedDirectConnection: false,
    connectionMode: 'UNCONNECTED',
    directAttemptError: null,
    logicalDatabaseName: null,
    connectedUser: null,
    postgresVersion: null,
    serverTimestamp: null,
    sslMode: null,
    transactionReadOnlyValue: null,
    transactionReadOnlyVerified: false,
    rollbackVerified: false,
  };

  if (!rawUrl) {
    return {
      status: 'UNCONFIGURED',
      error: `${envVar} is not set in the server runtime environment.`,
      identity: baseIdentity,
      extensions: [],
      ledger: null,
      tables: [],
      keyColumns: [],
      foreignKeys: [],
      checkConstraints: [],
      expectedIndexes: [],
      migration0013IndexColumns: [],
      invalidIndexesInPublic: [],
      triggers: [],
      functions: [],
      dataIntegrity: null,
    };
  }

  let candidates: ReturnType<typeof deriveConnectionCandidates>;
  try {
    candidates = deriveConnectionCandidates(rawUrl);
  } catch (err) {
    return {
      status: 'CONNECTION_FAILED',
      error: `Invalid PostgreSQL URL format in ${envVar}: ${scrubError(err)}`,
      identity: baseIdentity,
      extensions: [],
      ledger: null,
      tables: [],
      keyColumns: [],
      foreignKeys: [],
      checkConstraints: [],
      expectedIndexes: [],
      migration0013IndexColumns: [],
      invalidIndexesInPublic: [],
      triggers: [],
      functions: [],
      dataIntegrity: null,
    };
  }

  baseIdentity.configuredHost = candidates.configuredHost;
  baseIdentity.baseComputeId = candidates.baseComputeId;
  baseIdentity.port = candidates.port;
  baseIdentity.configuredWasPooler = candidates.wasPooler;
  baseIdentity.sslMode = candidates.sslMode;

  let client: Client | null = null;
  if (candidates.directUrl) {
    baseIdentity.attemptedDirectConnection = true;
    try {
      client = await openReadOnlyClient(candidates.directUrl);
      baseIdentity.connectedHost = candidates.configuredHost.replace('-pooler.', '.');
      baseIdentity.usedDirectConnection = true;
      baseIdentity.connectionMode = 'DIRECT';
    } catch (directErr) {
      baseIdentity.directAttemptError = scrubError(directErr);
      try {
        client = await openReadOnlyClient(candidates.configuredUrl);
        baseIdentity.connectedHost = candidates.configuredHost;
        baseIdentity.usedDirectConnection = false;
        baseIdentity.connectionMode = 'POOLER_FALLBACK';
      } catch (poolErr) {
        return {
          status: 'CONNECTION_FAILED',
          error: `Direct connection failed (${baseIdentity.directAttemptError}); configured URL fallback also failed (${scrubError(poolErr)}).`,
          identity: baseIdentity,
          extensions: [],
          ledger: null,
          tables: [],
          keyColumns: [],
          foreignKeys: [],
          checkConstraints: [],
          expectedIndexes: [],
          migration0013IndexColumns: [],
          invalidIndexesInPublic: [],
          triggers: [],
          functions: [],
          dataIntegrity: null,
        };
      }
    }
  } else {
    baseIdentity.attemptedDirectConnection = true;
    try {
      client = await openReadOnlyClient(candidates.configuredUrl);
      baseIdentity.connectedHost = candidates.configuredHost;
      baseIdentity.usedDirectConnection = true;
      baseIdentity.connectionMode = 'DIRECT';
    } catch (err) {
      return {
        status: 'CONNECTION_FAILED',
        error: `Direct connection failed: ${scrubError(err)}`,
        identity: baseIdentity,
        extensions: [],
        ledger: null,
        tables: [],
        keyColumns: [],
        foreignKeys: [],
        checkConstraints: [],
        expectedIndexes: [],
        migration0013IndexColumns: [],
        invalidIndexesInPublic: [],
        triggers: [],
        functions: [],
        dataIntegrity: null,
      };
    }
  }

  let inTx = false;
  try {
    // STRICTLY READ-ONLY TRANSACTION ENFORCEMENT
    await client.query('BEGIN TRANSACTION READ ONLY');
    inTx = true;

    const roRes = await client.query<{ transaction_read_only: string }>('SHOW transaction_read_only');
    const roValue = String(roRes.rows[0]?.transaction_read_only ?? '').trim();
    baseIdentity.transactionReadOnlyValue = roValue;
    baseIdentity.transactionReadOnlyVerified = roValue.toLowerCase() === 'on';

    if (!baseIdentity.transactionReadOnlyVerified) {
      throw new Error(`Refusing audit: SHOW transaction_read_only returned "${roValue}" instead of "on".`);
    }

    await client.query(`SET LOCAL statement_timeout = '15000'`);

    // 1. Database identity & extensions
    const idRes = await client.query<{
      db_name: string;
      db_user: string;
      pg_version: string;
      server_ts: string;
    }>(`
      SELECT
        current_database()::text AS db_name,
        current_user::text AS db_user,
        version()::text AS pg_version,
        now()::timestamptz::text AS server_ts
    `);
    const idRow = idRes.rows[0];
    baseIdentity.logicalDatabaseName = idRow?.db_name ?? null;
    baseIdentity.connectedUser = idRow?.db_user ?? null;
    baseIdentity.postgresVersion = idRow?.pg_version ?? null;
    baseIdentity.serverTimestamp = idRow?.server_ts ?? null;

    const extRes = await client.query<{ extname: string; extversion: string }>(`
      SELECT extname::text, extversion::text
      FROM pg_extension
      ORDER BY extname
    `);
    const extensions = extRes.rows.map((r) => ({ name: r.extname, version: r.extversion }));

    // 2. Drizzle migration ledger (0000..0014)
    const regRes = await client.query<{ reg: string | null }>(
      `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`
    );
    const trackingTableExists = Boolean(regRes.rows[0]?.reg);
    let rawLedgerRows: Array<{ id: number; hash: string; created_at: string | number }> = [];
    if (trackingTableExists) {
      const lr = await client.query<{ id: number; hash: string; created_at: string | number }>(
        `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
      );
      rawLedgerRows = lr.rows;
    }

    const whenCounts = new Map<number, number>();
    const ledgerByWhen = new Map<number, { id: number; hash: string }>();
    for (const row of rawLedgerRows) {
      const whenNum = Number(row.created_at);
      whenCounts.set(whenNum, (whenCounts.get(whenNum) || 0) + 1);
      if (!ledgerByWhen.has(whenNum)) {
        ledgerByWhen.set(whenNum, { id: Number(row.id), hash: String(row.hash) });
      }
    }
    const duplicateTimestamps = Array.from(whenCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([w]) => w);
    const journalWhenSet = new Set(migrations.map((m) => m.when));
    const unknownTimestamps = Array.from(whenCounts.keys()).filter((w) => !journalWhenSet.has(w));

    const ledgerRows: AuditedLedgerRow[] = migrations.map((m) => {
      const rec = ledgerByWhen.get(m.when);
      let status: AuditedLedgerRow['status'] = 'MISSING_FROM_LEDGER';
      if (rec) {
        status = rec.hash === m.hash ? 'APPLIED_MATCH' : 'HASH_MISMATCH';
      }
      return {
        idx: m.idx,
        tag: m.tag,
        when: m.when,
        expectedHash: m.hash,
        recordedHash: rec?.hash ?? null,
        ledgerRowId: rec?.id ?? null,
        status,
      };
    });

    const ledger = {
      trackingTableExists,
      recordedCount: rawLedgerRows.length,
      journalCount: migrations.length,
      duplicateTimestamps,
      unknownTimestamps,
      hashMismatchCount: ledgerRows.filter((r) => r.status === 'HASH_MISMATCH').length,
      missingTags: ledgerRows.filter((r) => r.status === 'MISSING_FROM_LEDGER').map((r) => r.tag),
      rows: ledgerRows,
    };

    // 3. Public tables catalog
    const tablesRes = await client.query<{
      table_name: string;
      col_count: number;
      rls_enabled: boolean;
      rls_forced: boolean;
    }>(`
      SELECT
        c.relname::text AS table_name,
        (
          SELECT count(*)::int
          FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        ) AS col_count,
        c.relrowsecurity AS rls_enabled,
        c.relforcerowsecurity AS rls_forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
      ORDER BY c.relname
    `);
    const tables: AuditedTableSummary[] = tablesRes.rows.map((r) => ({
      tableName: r.table_name,
      columnCount: Number(r.col_count),
      rlsEnabled: Boolean(r.rls_enabled),
      rlsForced: Boolean(r.rls_forced),
    }));
    const presentTables = new Set(tables.map((t) => t.tableName));

    // 4. Key columns across investigated tables
    const keyColsRes = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `
      SELECT
        table_name::text,
        column_name::text,
        CASE
          WHEN data_type = 'numeric' AND numeric_precision IS NOT NULL AND numeric_scale IS NOT NULL
            THEN format('numeric(%s,%s)', numeric_precision, numeric_scale)
          WHEN data_type = 'character varying' AND character_maximum_length IS NOT NULL
            THEN format('varchar(%s)', character_maximum_length)
          ELSE data_type::text
        END AS data_type,
        is_nullable::text,
        column_default::text
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (
          (table_name = 'customer_otp_challenges' AND column_name IN ('purpose', 'target_phone'))
          OR (table_name = 'media_assets' AND column_name = 'customer_id')
          OR (table_name = 'enquiries' AND column_name = 'idempotency_key')
          OR (table_name IN ('resale_listings', 'rental_listings') AND column_name IN ('plot_area', 'configuration', 'bedroom_count', 'furnishing', 'floor_category', 'slug'))
          OR (table_name = 'project_configurations' AND column_name IN ('bedroom_count', 'typology', 'price_on_request', 'name'))
        )
      ORDER BY table_name, column_name
      `
    );
    const keyColumns = keyColsRes.rows.map((r) => ({
      tableName: r.table_name,
      columnName: r.column_name,
      dataType: r.data_type,
      isNullable: r.is_nullable === 'YES',
      columnDefault: r.column_default,
    }));

    // 5. Foreign keys & check constraints on investigated tables
    const keyTableList = [...KEY_TABLES];
    const fkRes = await client.query<{
      table_name: string;
      constraint_name: string;
      columns: string[];
      ref_table: string | null;
      ref_columns: string[];
      confdeltype: string;
      confupdtype: string;
      convalidated: boolean;
      definition: string;
    }>(
      `
      SELECT
        cls.relname::text AS table_name,
        c.conname::text AS constraint_name,
        COALESCE(
          ARRAY(
            SELECT a.attname::text
            FROM unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
            ORDER BY u.ord
          ),
          ARRAY[]::text[]
        ) AS columns,
        ref_cls.relname::text AS ref_table,
        COALESCE(
          ARRAY(
            SELECT a.attname::text
            FROM unnest(c.confkey) WITH ORDINALITY AS u(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = u.attnum
            ORDER BY u.ord
          ),
          ARRAY[]::text[]
        ) AS ref_columns,
        c.confdeltype::text AS confdeltype,
        c.confupdtype::text AS confupdtype,
        c.convalidated,
        pg_get_constraintdef(c.oid, true)::text AS definition
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      LEFT JOIN pg_class ref_cls ON ref_cls.oid = c.confrelid
      WHERE ns.nspname = 'public'
        AND c.contype = 'f'
        AND cls.relname = ANY($1::text[])
      ORDER BY cls.relname, c.conname
      `,
      [keyTableList]
    );
    const foreignKeys: AuditedForeignKey[] = fkRes.rows.map((r) => ({
      tableName: r.table_name,
      constraintName: r.constraint_name,
      columns: r.columns,
      refTable: r.ref_table,
      refColumns: r.ref_columns,
      onDelete: mapPgActionCode(r.confdeltype),
      onUpdate: mapPgActionCode(r.confupdtype),
      validated: Boolean(r.convalidated),
      definition: r.definition,
    }));

    const chkRes = await client.query<{
      table_name: string;
      constraint_name: string;
      convalidated: boolean;
      definition: string;
    }>(
      `
      SELECT
        cls.relname::text AS table_name,
        c.conname::text AS constraint_name,
        c.convalidated,
        pg_get_constraintdef(c.oid, true)::text AS definition
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND c.contype = 'c'
        AND cls.relname = ANY($1::text[])
      ORDER BY cls.relname, c.conname
      `,
      [keyTableList]
    );
    const checkConstraints: AuditedCheckConstraint[] = chkRes.rows.map((r) => ({
      tableName: r.table_name,
      constraintName: r.constraint_name,
      validated: Boolean(r.convalidated),
      definition: r.definition,
    }));

    // 6. Indexes (expected 0008..0014 + all invalid indexes in public + 0013 exact column sort order)
    const expectedIndexNames = EXPECTED_INDEXES.map((i) => i.indexName);
    const idxRes = await client.query<{
      table_name: string;
      index_name: string;
      method: string;
      is_unique: boolean;
      is_valid: boolean;
      is_ready: boolean;
      definition: string;
    }>(
      `
      SELECT
        tbl.relname::text AS table_name,
        idx.relname::text AS index_name,
        am.amname::text AS method,
        ix.indisunique AS is_unique,
        ix.indisvalid AS is_valid,
        ix.indisready AS is_ready,
        pg_get_indexdef(ix.indexrelid)::text AS definition
      FROM pg_index ix
      JOIN pg_class idx ON idx.oid = ix.indexrelid
      JOIN pg_class tbl ON tbl.oid = ix.indrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      JOIN pg_am am ON am.oid = idx.relam
      WHERE ns.nspname = 'public'
        AND (idx.relname = ANY($1::text[]) OR NOT ix.indisvalid OR NOT ix.indisready)
      ORDER BY tbl.relname, idx.relname
      `,
      [expectedIndexNames]
    );
    const liveIdxMap = new Map(idxRes.rows.map((r) => [r.index_name, r]));
    const expectedIndexes = EXPECTED_INDEXES.map((spec) => {
      const live = liveIdxMap.get(spec.indexName);
      return {
        migrationTag: spec.migrationTag,
        indexName: spec.indexName,
        present: Boolean(live),
        isValid: live ? Boolean(live.is_valid) : null,
        isReady: live ? Boolean(live.is_ready) : null,
        tableName: live?.table_name ?? null,
        method: live?.method ?? null,
        definition: live?.definition ?? null,
      };
    });
    const invalidIndexesInPublic: AuditedIndex[] = idxRes.rows
      .filter((r) => !r.is_valid || !r.is_ready)
      .map((r) => ({
        tableName: r.table_name,
        indexName: r.index_name,
        method: r.method,
        isUnique: Boolean(r.is_unique),
        isValid: Boolean(r.is_valid),
        isReady: Boolean(r.is_ready),
        definition: r.definition,
      }));

    const idx0013ColsRes = liveIdxMap.has('idx_property_submissions_customer_status_updated')
      ? await client.query<{ ord: number; column_name: string; is_desc: boolean }>(`
          SELECT
            k.ord::int AS ord,
            a.attname::text AS column_name,
            ((k.opt & 1) = 1) AS is_desc
          FROM pg_index ix
          CROSS JOIN LATERAL unnest(ix.indkey, ix.indoption) WITH ORDINALITY AS k(attnum, opt, ord)
          JOIN pg_attribute a
            ON a.attrelid = ix.indrelid
           AND a.attnum = k.attnum
          WHERE ix.indexrelid = to_regclass('public.idx_property_submissions_customer_status_updated')
          ORDER BY k.ord ASC
        `)
      : { rows: [] };
    const migration0013IndexColumns = idx0013ColsRes.rows.map((r) => ({
      position: Number(r.ord),
      columnName: r.column_name,
      sortDirection: (r.is_desc ? 'DESC' : 'ASC') as 'ASC' | 'DESC',
    }));

    // 7. Triggers & Functions
    const trgRes = await client.query<{
      table_name: string;
      trigger_name: string;
      enabled: string;
      function_name: string;
      definition: string;
    }>(`
      SELECT
        cls.relname::text AS table_name,
        t.tgname::text AS trigger_name,
        t.tgenabled::text AS enabled,
        p.proname::text AS function_name,
        pg_get_triggerdef(t.oid)::text AS definition
      FROM pg_trigger t
      JOIN pg_class cls ON cls.oid = t.tgrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE ns.nspname = 'public'
        AND NOT t.tgisinternal
      ORDER BY cls.relname, t.tgname
    `);
    const triggers: AuditedTrigger[] = trgRes.rows.map((r) => ({
      tableName: r.table_name,
      triggerName: r.trigger_name,
      enabled: r.enabled,
      functionName: r.function_name,
      definition: r.definition,
    }));

    const fnRes = await client.query<{
      function_name: string;
      signature: string;
      return_type: string;
      volatility: string;
      security_definer: boolean;
    }>(`
      SELECT
        p.proname::text AS function_name,
        format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) AS signature,
        pg_get_function_result(p.oid)::text AS return_type,
        p.provolatile::text AS volatility,
        p.prosecdef AS security_definer
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prokind = 'f'
        AND p.proname IN ('prevent_modification', 'prevent_truncate')
      ORDER BY p.proname
    `);
    const functions: AuditedFunction[] = fnRes.rows.map((r) => ({
      functionName: r.function_name,
      signature: r.signature,
      returnType: r.return_type,
      volatility: mapPgVolatility(r.volatility),
      securityDefiner: Boolean(r.security_definer),
    }));

    // 8. Data-integrity aggregate counts (strictly non-PII counts)
    const countTables = [
      'projects',
      'project_configurations',
      'customers',
      'enquiries',
      'site_visits',
      'media_assets',
      'resale_listings',
      'rental_listings',
      'property_submissions',
      'property_submission_reviews',
      'partner_attestations',
      'customer_partner_profiles',
      'customer_partner_audit_history',
      'rate_limit_buckets',
    ] as const;

    const tableRowCounts: Record<string, number | null> = {};
    for (const tbl of countTables) {
      if (!presentTables.has(tbl)) {
        tableRowCounts[tbl] = null;
      } else {
        const r = await client.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public."${tbl}"`);
        tableRowCounts[tbl] = Number(r.rows[0]?.cnt ?? 0);
      }
    }

    const dupPhones = presentTables.has('customers')
      ? Number(
          (
            await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM (
                SELECT '+91' || right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) AS cp
                FROM public.customers
                WHERE phone IS NOT NULL AND trim(phone) <> ''
                GROUP BY cp
                HAVING count(*) > 1
              ) t
            `)
          ).rows[0]?.cnt ?? 0
        )
      : null;

    const hasMediaCustomerId = keyColumns.some(
      (c) => c.tableName === 'media_assets' && c.columnName === 'customer_id'
    );
    const orphanMedia =
      presentTables.has('media_assets') && presentTables.has('customers') && hasMediaCustomerId
        ? Number(
            (
              await client.query<{ cnt: number }>(`
                SELECT count(*)::int AS cnt
                FROM public.media_assets ma
                LEFT JOIN public.customers c ON c.id = ma.customer_id
                WHERE ma.customer_id IS NOT NULL AND c.id IS NULL
              `)
            ).rows[0]?.cnt ?? 0
          )
        : null;

    const hasEnquiryIdempKey = keyColumns.some(
      (c) => c.tableName === 'enquiries' && c.columnName === 'idempotency_key'
    );
    const dupIdemp =
      presentTables.has('enquiries') && hasEnquiryIdempKey
        ? Number(
            (
              await client.query<{ cnt: number }>(`
                SELECT count(*)::int AS cnt
                FROM (
                  SELECT idempotency_key
                  FROM public.enquiries
                  WHERE idempotency_key IS NOT NULL
                  GROUP BY idempotency_key
                  HAVING count(*) > 1
                ) t
              `)
            ).rows[0]?.cnt ?? 0
          )
        : null;

    const activeDupSiteVisits = presentTables.has('site_visits')
      ? Number(
          (
            await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM (
                SELECT 1
                FROM public.site_visits
                WHERE status <> 'CANCELLED'
                GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
                HAVING count(*) > 1
              ) t
            `)
          ).rows[0]?.cnt ?? 0
        )
      : null;

    const cancelledSiteVisits = presentTables.has('site_visits')
      ? Number(
          (
            await client.query<{ cnt: number }>(
              `SELECT count(*)::int AS cnt FROM public.site_visits WHERE status = 'CANCELLED'`
            )
          ).rows[0]?.cnt ?? 0
        )
      : null;

    const dupResaleSlugs = presentTables.has('resale_listings')
      ? Number(
          (
            await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM (
                SELECT LOWER(BTRIM(slug)) AS s
                FROM public.resale_listings
                WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
                GROUP BY s
                HAVING count(*) > 1
              ) t
            `)
          ).rows[0]?.cnt ?? 0
        )
      : null;

    const dupRentalSlugs = presentTables.has('rental_listings')
      ? Number(
          (
            await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM (
                SELECT LOWER(BTRIM(slug)) AS s
                FROM public.rental_listings
                WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
                GROUP BY s
                HAVING count(*) > 1
              ) t
            `)
          ).rows[0]?.cnt ?? 0
        )
      : null;

    // Phase 3 (0014) BHK & Typology audit
    const typologyCol = keyColumns.find(
      (c) => c.tableName === 'project_configurations' && c.columnName === 'typology'
    );
    const bedroomCol = keyColumns.find(
      (c) => c.tableName === 'project_configurations' && c.columnName === 'bedroom_count'
    );

    const bhkRow = presentTables.has('project_configurations')
      ? (
          await client.query<{
            total_configs: number;
            null_bhk: number;
            negative_bhk: number;
            zero_bhk: number;
            integer_bhk: number;
            fractional_bhk: number;
            invalid_bhk: number;
            min_bhk: string | null;
            max_bhk: string | null;
          }>(`
            SELECT
              count(*)::int AS total_configs,
              count(*) FILTER (WHERE bedroom_count IS NULL)::int AS null_bhk,
              count(*) FILTER (WHERE bedroom_count IS NOT NULL AND bedroom_count::numeric < 0)::int AS negative_bhk,
              count(*) FILTER (WHERE bedroom_count IS NOT NULL AND bedroom_count::numeric = 0)::int AS zero_bhk,
              count(*) FILTER (
                WHERE bedroom_count IS NOT NULL
                  AND bedroom_count::numeric >= 1
                  AND bedroom_count::numeric <= 99.5
                  AND MOD(bedroom_count::numeric, 1) = 0
              )::int AS integer_bhk,
              count(*) FILTER (
                WHERE bedroom_count IS NOT NULL
                  AND bedroom_count::numeric >= 1
                  AND bedroom_count::numeric <= 99.5
                  AND MOD(bedroom_count::numeric, 1) <> 0
                  AND MOD((bedroom_count::numeric * 2), 1) = 0
              )::int AS fractional_bhk,
              count(*) FILTER (
                WHERE bedroom_count IS NOT NULL
                  AND (
                    bedroom_count::numeric < 1.0
                    OR bedroom_count::numeric > 99.5
                    OR MOD((bedroom_count::numeric * 2), 1) <> 0
                  )
              )::int AS invalid_bhk,
              MIN(bedroom_count)::text AS min_bhk,
              MAX(bedroom_count)::text AS max_bhk
            FROM public.project_configurations
          `)
        ).rows[0]
      : null;

    const orphanConfigs =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? Number(
            (
              await client.query<{ cnt: number }>(`
                SELECT count(*)::int AS cnt
                FROM public.project_configurations pc
                LEFT JOIN public.projects p ON p.id = pc.project_id
                WHERE p.id IS NULL
              `)
            ).rows[0]?.cnt ?? 0
          )
        : 0;

    const linkedFloorPlanMediaRows = presentTables.has('project_media')
      ? Number(
          (
            await client.query<{ cnt: number }>(
              `SELECT count(*)::int AS cnt FROM public.project_media WHERE configuration_id IS NOT NULL`
            )
          ).rows[0]?.cnt ?? 0
        )
      : 0;

    const linkedNewBookingAvailabilityRows = presentTables.has('project_configuration_availabilities')
      ? Number(
          (
            await client.query<{ cnt: number }>(
              `SELECT count(*)::int AS cnt FROM public.project_configuration_availabilities`
            )
          ).rows[0]?.cnt ?? 0
        )
      : 0;

    const asconRow =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? (
            await client.query<{
              project_name: string;
              config_name: string;
              bedroom_count: string | null;
              typology: string | null;
            }>(
              typologyCol
                ? `
                  SELECT p.name AS project_name, pc.name AS config_name, pc.bedroom_count::text, pc.typology::text
                  FROM public.project_configurations pc
                  JOIN public.projects p ON p.id = pc.project_id
                  WHERE p.id = $1::uuid AND pc.id = $2::uuid
                `
                : `
                  SELECT p.name AS project_name, pc.name AS config_name, pc.bedroom_count::text, NULL::text AS typology
                  FROM public.project_configurations pc
                  JOIN public.projects p ON p.id = pc.project_id
                  WHERE p.id = $1::uuid AND pc.id = $2::uuid
                `,
              [ASCON_ADVIKA_PROJECT_ID, ASCON_ADVIKA_CONFIG_ID]
            )
          ).rows[0] ?? null
        : null;

    const backfillRes =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? await client.query<{
            lifecycle_status: string;
            property_type: string;
            cnt: number;
          }>(`
            SELECT
              COALESCE(p.lifecycle_status::text, '<ORPHAN>') AS lifecycle_status,
              COALESCE(p.property_type::text, '<NULL>') AS property_type,
              count(pc.id)::int AS cnt
            FROM public.project_configurations pc
            LEFT JOIN public.projects p ON p.id = pc.project_id
            GROUP BY p.lifecycle_status, p.property_type
            ORDER BY lifecycle_status, property_type
          `)
        : { rows: [] };

    const dataIntegrity: AuditedDataIntegrity = {
      tableRowCounts,
      duplicateCanonicalPhoneGroups: dupPhones,
      orphanedMediaCustomerRows: orphanMedia,
      duplicateEnquiryIdempotencyKeys: dupIdemp,
      activeSiteVisitDuplicateSlotGroups: activeDupSiteVisits,
      cancelledSiteVisitRows: cancelledSiteVisits,
      duplicateResaleSlugGroups: dupResaleSlugs,
      duplicateRentalSlugGroups: dupRentalSlugs,
      phase3BhkAudit: {
        totalConfigurations: Number(bhkRow?.total_configs ?? 0),
        nullBhk: Number(bhkRow?.null_bhk ?? 0),
        negativeBhk: Number(bhkRow?.negative_bhk ?? 0),
        zeroBhk: Number(bhkRow?.zero_bhk ?? 0),
        integerBhk: Number(bhkRow?.integer_bhk ?? 0),
        fractionalHalfStepBhk: Number(bhkRow?.fractional_bhk ?? 0),
        invalidBhk: Number(bhkRow?.invalid_bhk ?? 0),
        minBedroomCount: bhkRow?.min_bhk ?? null,
        maxBedroomCount: bhkRow?.max_bhk ?? null,
        orphanedConfigurations: orphanConfigs,
        linkedFloorPlanMediaRows,
        linkedNewBookingAvailabilityRows,
        typologyColumnPresent: Boolean(typologyCol),
        typologyColumnType: typologyCol?.dataType ?? null,
        typologyNullable: typologyCol ? (typologyCol.isNullable ? 'YES' : 'NO') : null,
        typologyDefault: typologyCol?.columnDefault ?? null,
        bedroomCountColumnType: bedroomCol?.dataType ?? null,
        asconAdvikaException: {
          found: Boolean(asconRow),
          projectName: asconRow?.project_name ?? null,
          configName: asconRow?.config_name ?? null,
          bedroomCount: asconRow?.bedroom_count ?? null,
          typology: asconRow?.typology ?? null,
          preservedAsNull: Boolean(asconRow && asconRow.bedroom_count === null),
        },
        backfillProjection: backfillRes.rows.map((r) => ({
          lifecycleStatus: r.lifecycle_status,
          sourcePropertyType: r.property_type,
          projectedTypology: mapPropertyTypeToTypology(r.property_type),
          configCount: Number(r.cnt),
        })),
      },
    };

    await client.query('ROLLBACK');
    inTx = false;
    baseIdentity.rollbackVerified = true;

    return {
      status: 'VERIFIED_READ_ONLY',
      error: null,
      identity: baseIdentity,
      extensions,
      ledger,
      tables,
      keyColumns,
      foreignKeys,
      checkConstraints,
      expectedIndexes,
      migration0013IndexColumns,
      invalidIndexesInPublic,
      triggers,
      functions,
      dataIntegrity,
    };
  } catch (err) {
    if (inTx) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    return {
      status: 'CONNECTION_FAILED',
      error: scrubError(err),
      identity: baseIdentity,
      extensions: [],
      ledger: null,
      tables: [],
      keyColumns: [],
      foreignKeys: [],
      checkConstraints: [],
      expectedIndexes: [],
      migration0013IndexColumns: [],
      invalidIndexesInPublic: [],
      triggers: [],
      functions: [],
      dataIntegrity: null,
    };
  } finally {
    await client.end().catch(() => undefined);
  }
}

function buildComparisonSummary(
  preview: AuditedDatabaseSnapshot,
  production: AuditedDatabaseSnapshot,
  migrations: LoadedMigration[]
): SideBySideComparisonSummary {
  const bothConnectedReadOnly =
    preview.status === 'VERIFIED_READ_ONLY' &&
    production.status === 'VERIFIED_READ_ONLY' &&
    preview.identity.transactionReadOnlyVerified &&
    production.identity.transactionReadOnlyVerified;

  const sameHost =
    Boolean(preview.identity.baseComputeId) &&
    Boolean(production.identity.baseComputeId) &&
    preview.identity.baseComputeId === production.identity.baseComputeId;

  const sameComputeHostWarning = sameHost
    ? `CRITICAL: PREVIEW_DATABASE_URL and DATABASE_URL resolve to the SAME Neon compute ID (${preview.identity.baseComputeId}). Isolate Preview before any migration execution.`
    : null;

  // Ledger diff
  const pLedgerMap = new Map((preview.ledger?.rows ?? []).map((r) => [r.idx, r]));
  const prLedgerMap = new Map((production.ledger?.rows ?? []).map((r) => [r.idx, r]));
  const ledgerDiffs = migrations.map((m) => {
    const pStatus = pLedgerMap.get(m.idx)?.status ?? 'UNVERIFIED';
    const prStatus = prLedgerMap.get(m.idx)?.status ?? 'UNVERIFIED';
    return {
      idx: m.idx,
      tag: m.tag,
      previewStatus: pStatus,
      productionStatus: prStatus,
      matches: pStatus === prStatus && pStatus !== 'UNVERIFIED',
    };
  });

  // Table diff
  const pTables = new Set(preview.tables.map((t) => t.tableName));
  const prTables = new Set(production.tables.map((t) => t.tableName));
  const tablesOnlyInPreview = bothConnectedReadOnly
    ? Array.from(pTables).filter((t) => !prTables.has(t)).sort()
    : [];
  const tablesOnlyInProduction = bothConnectedReadOnly
    ? Array.from(prTables).filter((t) => !pTables.has(t)).sort()
    : [];

  // Expected Index diffs
  const pIdxMap = new Map(preview.expectedIndexes.map((i) => [i.indexName, i]));
  const prIdxMap = new Map(production.expectedIndexes.map((i) => [i.indexName, i]));
  const expectedIndexDiffs = EXPECTED_INDEXES.map((spec) => {
    const p = pIdxMap.get(spec.indexName);
    const pr = prIdxMap.get(spec.indexName);
    return {
      migrationTag: spec.migrationTag,
      indexName: spec.indexName,
      previewPresent: Boolean(p?.present),
      previewValid: p?.isValid ?? null,
      productionPresent: Boolean(pr?.present),
      productionValid: pr?.isValid ?? null,
      matches: Boolean(p?.present) === Boolean(pr?.present) && p?.isValid === pr?.isValid,
    };
  });

  // Trigger diffs
  const pTrgMap = new Map(preview.triggers.map((t) => [`${t.tableName}.${t.triggerName}`, t]));
  const prTrgMap = new Map(production.triggers.map((t) => [`${t.tableName}.${t.triggerName}`, t]));
  const triggerDiffs = EXPECTED_TRIGGERS.map((spec) => {
    const key = `${spec.tableName}.${spec.triggerName}`;
    const p = pTrgMap.get(key);
    const pr = prTrgMap.get(key);
    const pState = p ? `PRESENT (enabled=${p.enabled})` : 'MISSING';
    const prState = pr ? `PRESENT (enabled=${pr.enabled})` : 'MISSING';
    return {
      key,
      previewState: pState,
      productionState: prState,
      matches: pState === prState,
    };
  });

  // Function diffs
  const pFnSet = new Set(preview.functions.map((f) => f.functionName));
  const prFnSet = new Set(production.functions.map((f) => f.functionName));
  const functionDiffs = EXPECTED_FUNCTIONS.map((fn) => ({
    functionName: fn,
    previewPresent: pFnSet.has(fn),
    productionPresent: prFnSet.has(fn),
    matches: pFnSet.has(fn) === prFnSet.has(fn),
  }));

  // Critical FK ON DELETE rule comparison (0009 + 0012 evidentiary tables)
  const criticalFkSpecs = [
    { tableName: 'media_assets', col: 'customer_id' },
    { tableName: 'customer_partner_profiles', col: 'customer_id' },
    { tableName: 'customer_partner_audit_history', col: 'customer_id' },
    { tableName: 'property_submissions', col: 'submitter_customer_id' },
    { tableName: 'property_submission_reviews', col: 'submission_id' },
    { tableName: 'partner_attestations', col: 'submission_id' },
  ];
  const foreignKeyDeleteRuleDiffs = criticalFkSpecs.map((spec) => {
    const pFk = preview.foreignKeys.find(
      (f) => f.tableName === spec.tableName && f.columns.includes(spec.col)
    );
    const prFk = production.foreignKeys.find(
      (f) => f.tableName === spec.tableName && f.columns.includes(spec.col)
    );
    const pRule = pFk ? `${pFk.onDelete}${pFk.validated ? '' : ' (NOT VALID)'}` : 'MISSING';
    const prRule = prFk ? `${prFk.onDelete}${prFk.validated ? '' : ' (NOT VALID)'}` : 'MISSING';
    return {
      tableName: spec.tableName,
      columns: spec.col,
      previewRule: pRule,
      productionRule: prRule,
      matches: pRule === prRule,
    };
  });

  // Data integrity side-by-side counts
  const dataIntegrityComparison: SideBySideComparisonSummary['dataIntegrityComparison'] = [
    {
      metric: 'Projects',
      previewValue: preview.dataIntegrity?.tableRowCounts.projects ?? null,
      productionValue: production.dataIntegrity?.tableRowCounts.projects ?? null,
    },
    {
      metric: 'Project Configurations (Total)',
      previewValue: preview.dataIntegrity?.phase3BhkAudit.totalConfigurations ?? null,
      productionValue: production.dataIntegrity?.phase3BhkAudit.totalConfigurations ?? null,
    },
    {
      metric: 'Project Configs — Invalid BHK (0014 Blocker)',
      previewValue: preview.dataIntegrity?.phase3BhkAudit.invalidBhk ?? null,
      productionValue: production.dataIntegrity?.phase3BhkAudit.invalidBhk ?? null,
    },
    {
      metric: 'Project Configs — NULL BHK (Preserved)',
      previewValue: preview.dataIntegrity?.phase3BhkAudit.nullBhk ?? null,
      productionValue: production.dataIntegrity?.phase3BhkAudit.nullBhk ?? null,
    },
    {
      metric: 'Ascon Advika NULL Exception Retained',
      previewValue: preview.dataIntegrity
        ? preview.dataIntegrity.phase3BhkAudit.asconAdvikaException.preservedAsNull
          ? 'YES'
          : preview.dataIntegrity.phase3BhkAudit.asconAdvikaException.found
            ? 'MODIFIED'
            : 'NOT_FOUND'
        : null,
      productionValue: production.dataIntegrity
        ? production.dataIntegrity.phase3BhkAudit.asconAdvikaException.preservedAsNull
          ? 'YES'
          : production.dataIntegrity.phase3BhkAudit.asconAdvikaException.found
            ? 'MODIFIED'
            : 'NOT_FOUND'
        : null,
    },
    {
      metric: 'Customers (Total)',
      previewValue: preview.dataIntegrity?.tableRowCounts.customers ?? null,
      productionValue: production.dataIntegrity?.tableRowCounts.customers ?? null,
    },
    {
      metric: 'Duplicate Canonical Phone Groups (0008)',
      previewValue: preview.dataIntegrity?.duplicateCanonicalPhoneGroups ?? null,
      productionValue: production.dataIntegrity?.duplicateCanonicalPhoneGroups ?? null,
    },
    {
      metric: 'Orphaned media_assets.customer_id Rows (0009)',
      previewValue: preview.dataIntegrity?.orphanedMediaCustomerRows ?? null,
      productionValue: production.dataIntegrity?.orphanedMediaCustomerRows ?? null,
    },
    {
      metric: 'Enquiries (Total)',
      previewValue: preview.dataIntegrity?.tableRowCounts.enquiries ?? null,
      productionValue: production.dataIntegrity?.tableRowCounts.enquiries ?? null,
    },
    {
      metric: 'Duplicate Enquiry Idempotency Keys (0010)',
      previewValue: preview.dataIntegrity?.duplicateEnquiryIdempotencyKeys ?? null,
      productionValue: production.dataIntegrity?.duplicateEnquiryIdempotencyKeys ?? null,
    },
    {
      metric: 'Active Duplicate Site Visit Slots (0011)',
      previewValue: preview.dataIntegrity?.activeSiteVisitDuplicateSlotGroups ?? null,
      productionValue: production.dataIntegrity?.activeSiteVisitDuplicateSlotGroups ?? null,
    },
    {
      metric: 'Resale Listings / Duplicate Slugs (0012)',
      previewValue: preview.dataIntegrity
        ? `${preview.dataIntegrity.tableRowCounts.resale_listings ?? 'N/A'} / ${preview.dataIntegrity.duplicateResaleSlugGroups ?? 'N/A'} dup`
        : null,
      productionValue: production.dataIntegrity
        ? `${production.dataIntegrity.tableRowCounts.resale_listings ?? 'N/A'} / ${production.dataIntegrity.duplicateResaleSlugGroups ?? 'N/A'} dup`
        : null,
    },
    {
      metric: 'Rental Listings / Duplicate Slugs (0012)',
      previewValue: preview.dataIntegrity
        ? `${preview.dataIntegrity.tableRowCounts.rental_listings ?? 'N/A'} / ${preview.dataIntegrity.duplicateRentalSlugGroups ?? 'N/A'} dup`
        : null,
      productionValue: production.dataIntegrity
        ? `${production.dataIntegrity.tableRowCounts.rental_listings ?? 'N/A'} / ${production.dataIntegrity.duplicateRentalSlugGroups ?? 'N/A'} dup`
        : null,
    },
    {
      metric: 'Property Submissions (0012/0013)',
      previewValue: preview.dataIntegrity?.tableRowCounts.property_submissions ?? null,
      productionValue: production.dataIntegrity?.tableRowCounts.property_submissions ?? null,
    },
  ];

  // Deterministic Recovery Plan
  const recoveryPlan: SideBySideComparisonSummary['recoveryPlan'] = [];
  let step = 1;

  if (sameComputeHostWarning) {
    recoveryPlan.push({
      step: step++,
      target: 'BOTH',
      severity: 'BLOCKER',
      title: 'Isolate Preview and Production Neon Compute Hosts',
      detail: sameComputeHostWarning,
    });
  }

  if (!bothConnectedReadOnly) {
    recoveryPlan.push({
      step: step++,
      target: 'BOTH',
      severity: 'BLOCKER',
      title: 'Resolve Database Connectivity Before Recovery',
      detail: `Preview=${preview.status} (${preview.error ?? 'ok'}), Production=${production.status} (${production.error ?? 'ok'}).`,
    });
  }

  const pMissingCount = preview.ledger?.missingTags.length ?? 0;
  const prMissingCount = production.ledger?.missingTags.length ?? 0;
  if (pMissingCount > 0 || prMissingCount > 0) {
    recoveryPlan.push({
      step: step++,
      target: 'PREVIEW',
      severity: 'ACTION_REQUIRED',
      title: 'Reconcile Preview Ledger & Schema Parity (0008–0013) First',
      detail: `Preview has ${pMissingCount} unrecorded migration(s) (${preview.ledger?.missingTags.join(', ') || 'none'}). Production has ${prMissingCount} unrecorded migration(s). Always validate repair + ledger reconciliation on Preview (test_DB) first after creating a Neon snapshot/branch restore point.`,
    });
  }

  const invalidIdxCount =
    preview.invalidIndexesInPublic.length + production.invalidIndexesInPublic.length;
  if (invalidIdxCount > 0) {
    recoveryPlan.push({
      step: step++,
      target: 'BOTH',
      severity: 'BLOCKER',
      title: 'Remediate Invalid Indexes Before Ledger Recording',
      detail: `Found ${preview.invalidIndexesInPublic.length} invalid/not-ready index(es) in Preview and ${production.invalidIndexesInPublic.length} in Production.`,
    });
  }

  const pMissingTriggers = triggerDiffs.filter((t) => t.previewState === 'MISSING').length;
  const prMissingTriggers = triggerDiffs.filter((t) => t.productionState === 'MISSING').length;
  if (pMissingTriggers > 0 || prMissingTriggers > 0) {
    recoveryPlan.push({
      step: step++,
      target: 'BOTH',
      severity: 'ACTION_REQUIRED',
      title: 'Restore Missing 0012 Immutability / TRUNCATE Protection Triggers',
      detail: `Missing triggers: Preview=${pMissingTriggers}, Production=${prMissingTriggers}. Apply additive prevent_truncate() + TRUNCATE triggers cleanly on Preview first, verify, then schedule Production.`,
    });
  }

  const idx0013Preview = pIdxMap.get('idx_property_submissions_customer_status_updated');
  const idx0013Prod = prIdxMap.get('idx_property_submissions_customer_status_updated');
  if (!idx0013Preview?.present || !idx0013Prod?.present) {
    recoveryPlan.push({
      step: step++,
      target: !idx0013Preview?.present && !idx0013Prod?.present ? 'BOTH' : !idx0013Preview?.present ? 'PREVIEW' : 'PRODUCTION',
      severity: 'ACTION_REQUIRED',
      title: 'Apply Migration 0013 Composite Performance Index',
      detail: `idx_property_submissions_customer_status_updated is ${idx0013Preview?.present ? 'PRESENT' : 'MISSING'} in Preview and ${idx0013Prod?.present ? 'PRESENT' : 'MISSING'} in Production.`,
    });
  }

  recoveryPlan.push({
    step: step++,
    target: 'BOTH',
    severity: 'HOLD',
    title: 'Hold Migration 0014 (Structured Typology Architecture) Pending Explicit Approval',
    detail: `Preview invalid BHK=${preview.dataIntegrity?.phase3BhkAudit.invalidBhk ?? 'N/A'}, Production invalid BHK=${production.dataIntegrity?.phase3BhkAudit.invalidBhk ?? 'N/A'}. Execute 0014 only after 0008–0013 parity is verified on Preview and explicit human approval is granted.`,
  });

  return {
    bothConnectedReadOnly,
    computeHostsIsolated: !sameHost && Boolean(preview.identity.baseComputeId) && Boolean(production.identity.baseComputeId),
    sameComputeHostWarning,
    ledgerDiffs,
    tablesOnlyInPreview,
    tablesOnlyInProduction,
    expectedIndexDiffs,
    triggerDiffs,
    functionDiffs,
    foreignKeyDeleteRuleDiffs,
    dataIntegrityComparison,
    recoveryPlan,
  };
}

export async function runLivePreviewVsProductionAudit(
  options: { env?: EnvMap; drizzleDir?: string } = {}
): Promise<LiveDatabaseComparisonReport> {
  if (activeCompareAudit) {
    throw new CompareAuditInProgressError();
  }
  activeCompareAudit = true;

  try {
    const env = options.env ?? process.env;
    const drizzleDir = options.drizzleDir ?? path.resolve(process.cwd(), 'drizzle');
    const migrations = loadAndValidateJournal(drizzleDir);

    const previewUrl = sanitizeRawEnvUrl(env.PREVIEW_DATABASE_URL);
    const productionUrl = sanitizeRawEnvUrl(env.DATABASE_URL);

    // Run both strictly read-only audits independently
    const [preview, production] = await Promise.all([
      auditSingleDatabase({
        envVar: 'PREVIEW_DATABASE_URL',
        label: 'Preview (Test_DB)',
        rawUrl: previewUrl,
        migrations,
      }),
      auditSingleDatabase({
        envVar: 'DATABASE_URL',
        label: 'Production (greathomes-production)',
        rawUrl: productionUrl,
        migrations,
      }),
    ]);

    const comparison = buildComparisonSummary(preview, production, migrations);

    return {
      generatedAt: new Date().toISOString(),
      readOnlyEnforced:
        (preview.status !== 'VERIFIED_READ_ONLY' || preview.identity.transactionReadOnlyVerified) &&
        (production.status !== 'VERIFIED_READ_ONLY' || production.identity.transactionReadOnlyVerified),
      zeroMutationsGuaranteed: true,
      journalCount: migrations.length,
      preview,
      production,
      comparison,
    };
  } finally {
    activeCompareAudit = false;
  }
}
