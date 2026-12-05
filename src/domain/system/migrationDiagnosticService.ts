import path from 'node:path';
import type { PoolClient } from 'pg';
import {
  getPgPool,
  isAiStudioRuntime,
  isPreviewRuntime,
  isProductionComputeHost,
  isProductionRuntime,
  redactConnectionSecrets,
  resolveDatabaseConnection,
} from '@/src/db/client';
import { isProductionDeployment } from '@/src/lib/config';
import {
  loadAndValidateJournal,
  mapPropertyTypeToTypology,
  redactSecretsInText,
  resolveAndClassifyMigrationTarget,
  runReadOnlyPreflightReport,
  type EnvMap,
  type PreflightReport,
  type QueryableClient,
  type TargetClassification,
} from '@/scripts/lib/migration-safety';

export const ASCON_ADVIKA_PROJECT_ID = '6dbfeada-95fe-48f2-88fe-e0263543a3a9';
export const ASCON_ADVIKA_CONFIG_ID = 'c0972c6f-2cc7-4fa2-b345-33117f5170d6';

export type DiagnosticRiskSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type DiagnosticVerdict =
  | 'READY_FOR_MIGRATION_PLAN'
  | 'READY_WITH_BLOCKERS'
  | 'BLOCKED'
  | 'UNVERIFIED';

export class DiagnosticTargetBlockedError extends Error {
  readonly code = 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET' as const;
  readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'DiagnosticTargetBlockedError';
    this.statusCode = statusCode;
  }
}

export interface DiagnosticTargetSafetyResult {
  allowed: boolean;
  code?: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET';
  reason?: string;
  statusCode?: number;
  runtimeClassification: string;
  envSource: string | null;
  aiStudioRuntimeDetected: boolean;
  previewRuntimeDetected: boolean;
  productionComputeRejected: boolean;
  productionRuntimeRejected: boolean;
  ambiguousTargetRejected: boolean;
  fallbackToDatabaseUrlDisabled: true;
  targetClassification?: TargetClassification;
}

export interface DiagnosticLedgerRow {
  idx: number;
  migration: string;
  when: number;
  expectedHash: string;
  actualHash: string | null;
  ledgerRowId: number | null;
  appliedTimestamp: number | null;
  status: 'APPLIED_MATCH' | 'HASH_MISMATCH' | 'MISSING_FROM_LEDGER' | 'OUT_OF_ORDER';
}

export interface DiagnosticReconciliationItem {
  idx: number;
  migration: string;
  inLedger: boolean;
  expectedObjects: string[];
  liveObjects: string[];
  missingObjects: string[];
  conflicts: string[];
  verdict: 'MATCHED' | 'PARTIAL' | 'MISSING' | 'CONFLICT';
  details: Record<string, unknown>;
}

export interface DiagnosticRiskItem {
  code: string;
  area: string;
  severity: DiagnosticRiskSeverity;
  summary: string;
  remediation: string;
}

export interface MigrationDiagnosticReport {
  summary: {
    target: 'Neon Preview (test_DB)';
    targetVerification: 'VERIFIED_PREVIEW' | 'BLOCKED';
    databaseConnectionStatus: 'CONNECTED_READ_ONLY';
    productionIsolation: 'ISOLATED_PREVIEW_VERIFIED';
    diagnosticTimestamp: string;
  };
  targetIdentity: {
    runtimeClassification: string;
    previewTargetVerified: boolean;
    envSource: 'PREVIEW_DATABASE_URL';
    databaseName: string;
    postgresVersion: string;
    serverTimestamp: string;
    productionIsolationStatus: string;
    guards: {
      aiStudioRuntimeDetected: boolean;
      previewConnectionOnly: boolean;
      productionComputeRejected: boolean;
      productionRuntimeRejected: boolean;
      ambiguousTargetRejected: boolean;
      fallbackToDatabaseUrlDisabled: true;
    };
  };
  migrationLedger: {
    trackingTableExists: boolean;
    recordedCount: number;
    journalCount: number;
    duplicateIds: number[];
    duplicateTimestamps: number[];
    missingMigrations: string[];
    unexpectedMigrations: Array<{ id: number; hash: string; createdAt: number }>;
    hashMismatches: Array<{ tag: string; when: number; expectedHash: string; recordedHash: string }>;
    orderingInconsistencies: string[];
    rows: DiagnosticLedgerRow[];
  };
  reconciliation: DiagnosticReconciliationItem[];
  migration0013IndexDetail: {
    indexName: 'idx_property_submissions_customer_status_updated';
    exists: boolean;
    definition: string | null;
    isValid: boolean;
    isReady: boolean;
    columns: Array<{ position: number; columnName: string; sortDirection: 'ASC' | 'DESC' }>;
    exactColumnOrderMatch: boolean;
    exactSortDirectionMatch: boolean;
  };
  dataIntegrity: {
    totalConfigurations: number;
    nullBhk: number;
    negativeBhk: number;
    zeroBhk: number;
    integerBhk: number;
    fractionalBhk: number;
    invalidBhk: number;
    typologyColumnPresent: boolean;
    typologyNullable: string | null;
    typologyDefault: string | null;
    typologyCheckConstraintPresent: boolean;
    bedroomCheckConstraintPresent: boolean;
    typologyBhkIndexPresent: boolean;
    orphanedConfigurationCount: number;
    typologyConflicts: Array<{
      configId: string;
      projectSlug: string;
      lifecycleStatus: string;
      projectPropertyType: string;
      configurationName: string;
      bedroomCount: string | null;
      reason: string;
    }>;
    backfillReadiness: Array<{
      lifecycleStatus: string;
      projectPropertyType: string;
      projectedTypology: string;
      configCount: number;
    }>;
    exceptionRecords: Array<{
      found: boolean;
      projectId: string;
      projectName: string;
      configurationId: string;
      configurationName: string;
      bedroomCount: string | null;
      typology: string | null;
      preservedAsNull: boolean;
      expectedTreatment: 'RETAIN_NULL_BEDROOM_COUNT';
    }>;
  };
  migration0015Preflight: {
    migrationTag: '0015_visitor_location_intelligence';
    idx: 15;
    when: number;
    journalHash: string | null;
    inLedger: boolean;
    priorMigrationsApplied: boolean;
    missingPriorMigrations: string[];
    isAdditive: true;
    tables: Array<{
      tableName: string;
      existsInPgTables: boolean;
      relationKind: string | null;
      columns: Array<{
        columnName: string;
        dataType: string;
        udtName: string;
        isNullable: string;
        columnDefault: string | null;
        numericPrecision: number | null;
        numericScale: number | null;
      }>;
      constraints: Array<{
        constraintName: string;
        constraintType: string;
        deleteRule: string | null;
        definition: string;
      }>;
      indexes: Array<{
        indexName: string;
        isUnique: boolean;
        isValid: boolean;
        isReady: boolean;
        definition: string;
      }>;
    }>;
    parentReferences: Array<{
      tableName: string;
      columnName: string;
      tableExists: boolean;
      columnExists: boolean;
      actualDataType: string | null;
      actualUdtName: string | null;
      expectedDataType: 'text' | 'uuid';
      typeMatches: boolean;
      hasPrimaryOrUniqueConstraint: boolean;
    }>;
    collidingObjects: {
      existingTablesOrRelations: string[];
      existingIndexes: string[];
      existingConstraints: string[];
    };
    safeToApplyToPreview: boolean;
    blockers: string[];
    warnings: string[];
  };
  migration0016Preflight?: {
    migrationTag: '0016_customer_interests_and_perf_indexes';
    idx: 16;
    when: number;
    journalHash: string | null;
    inLedger: boolean;
    priorMigrationsApplied: boolean;
    missingPriorMigrations: string[];
    isAdditive: true;
    tableExistsInPgTables: boolean;
    relationKind: string | null;
    parentReferences: Array<{
      tableName: string;
      columnName: string;
      tableExists: boolean;
      columnExists: boolean;
      actualDataType: string | null;
      actualUdtName: string | null;
      expectedDataType: 'text' | 'uuid';
      typeMatches: boolean;
      hasPrimaryOrUniqueConstraint: boolean;
    }>;
    projectConfigCompositeUniqueVerified?: boolean;
    collidingObjects: {
      existingTablesOrRelations: string[];
      existingIndexes: string[];
      existingConstraints: string[];
    };
    safeToApplyToPreview: boolean;
    blockers: string[];
    warnings: string[];
  };
  securityAudit: {
    authenticationVerified: boolean;
    superAdminVerified: boolean;
    previewVerified: boolean;
    productionRejected: boolean;
    readOnlyTransactionVerified: boolean;
    rollbackVerified: boolean;
  };
  riskMatrix: DiagnosticRiskItem[];
  verdict: DiagnosticVerdict;
  verificationEvidence: {
    sourceVerified: string[];
    offlineVerified: string[];
    liveDatabaseVerified: string[];
  };
}

export interface DiagnosticQueryableClient extends QueryableClient {
  release?: () => void;
}

export interface RunLiveDiagnosticOptions {
  env?: EnvMap;
  drizzleDir?: string;
  clientOverride?: DiagnosticQueryableClient;
  actor?: { staffId: string; role: string };
  securityContext?: { authenticationVerified?: boolean; superAdminVerified?: boolean };
}

function scrubSensitiveOutput(input: string, forbiddenHost?: string): string {
  let cleaned = redactSecretsInText(redactConnectionSecrets(input || ''));
  if (forbiddenHost) {
    cleaned = cleaned.split(forbiddenHost).join('[REDACTED_HOST]');
    const baseHost = forbiddenHost.replace(/-pooler(\.|$)/, '$1');
    if (baseHost && baseHost !== forbiddenHost) {
      cleaned = cleaned.split(baseHost).join('[REDACTED_HOST]');
    }
  }
  return cleaned;
}

/**
 * Strictly verifies that the current runtime and database target are an isolated
 * AI Studio Preview environment pointing exclusively to PREVIEW_DATABASE_URL and
 * never to Production or an ambiguous endpoint.
 */
export function verifyPreviewDiagnosticTarget(
  env: EnvMap = process.env
): DiagnosticTargetSafetyResult {
  const nodeEnv = (env as NodeJS.ProcessEnv);
  const aiStudioDetected = isAiStudioRuntime(nodeEnv);
  const previewRuntimeDetected = isPreviewRuntime(nodeEnv);
  const prodRuntime = isProductionRuntime(nodeEnv) || isProductionDeployment(nodeEnv);

  if (prodRuntime) {
    return {
      allowed: false,
      code: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET',
      reason: 'Preview diagnostic is strictly blocked when runtime classifies as Production.',
      statusCode: 403,
      runtimeClassification: 'production',
      envSource: null,
      aiStudioRuntimeDetected: aiStudioDetected,
      previewRuntimeDetected,
      productionComputeRejected: true,
      productionRuntimeRejected: true,
      ambiguousTargetRejected: true,
      fallbackToDatabaseUrlDisabled: true,
    };
  }

  if (!aiStudioDetected || !previewRuntimeDetected) {
    return {
      allowed: false,
      code: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET',
      reason: 'AI Studio Preview runtime could not be positively verified.',
      statusCode: 403,
      runtimeClassification: previewRuntimeDetected ? 'non-ai-studio-preview' : 'unverified',
      envSource: null,
      aiStudioRuntimeDetected: aiStudioDetected,
      previewRuntimeDetected,
      productionComputeRejected: true,
      productionRuntimeRejected: true,
      ambiguousTargetRejected: true,
      fallbackToDatabaseUrlDisabled: true,
    };
  }

  const resolved = resolveDatabaseConnection(nodeEnv);
  if (resolved.source !== 'PREVIEW_DATABASE_URL' || resolved.expectedEnvVar !== 'PREVIEW_DATABASE_URL' || !resolved.url) {
    return {
      allowed: false,
      code: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET',
      reason: 'PREVIEW_DATABASE_URL is not actively resolved as the exclusive Preview database source.',
      statusCode: 503,
      runtimeClassification: resolved.environment,
      envSource: resolved.source,
      aiStudioRuntimeDetected: aiStudioDetected,
      previewRuntimeDetected,
      productionComputeRejected: true,
      productionRuntimeRejected: true,
      ambiguousTargetRejected: true,
      fallbackToDatabaseUrlDisabled: true,
    };
  }

  if (isProductionComputeHost(resolved.url)) {
    return {
      allowed: false,
      code: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET',
      reason: 'Target compute host matches the guarded Production Neon endpoint and is rejected.',
      statusCode: 403,
      runtimeClassification: resolved.environment,
      envSource: resolved.source,
      aiStudioRuntimeDetected: aiStudioDetected,
      previewRuntimeDetected,
      productionComputeRejected: true,
      productionRuntimeRejected: true,
      ambiguousTargetRejected: true,
      fallbackToDatabaseUrlDisabled: true,
    };
  }

  const classified = resolveAndClassifyMigrationTarget({
    target: 'preview',
    mode: 'PREFLIGHT',
    env,
  });

  if (
    !classified.resolvedUrl ||
    !classified.classification.allowedForMode ||
    classified.classification.classification !== 'VERIFIED_PREVIEW'
  ) {
    return {
      allowed: false,
      code: 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET',
      reason: scrubSensitiveOutput(
        classified.classification.blockReason || 'Target classification could not be verified as VERIFIED_PREVIEW.',
        classified.classification.hostname
      ),
      statusCode: 403,
      runtimeClassification: resolved.environment,
      envSource: resolved.source,
      aiStudioRuntimeDetected: aiStudioDetected,
      previewRuntimeDetected,
      productionComputeRejected: true,
      productionRuntimeRejected: true,
      ambiguousTargetRejected: true,
      fallbackToDatabaseUrlDisabled: true,
    };
  }

  return {
    allowed: true,
    runtimeClassification: resolved.environment,
    envSource: resolved.source,
    aiStudioRuntimeDetected: aiStudioDetected,
    previewRuntimeDetected,
    productionComputeRejected: true,
    productionRuntimeRejected: true,
    ambiguousTargetRejected: true,
    fallbackToDatabaseUrlDisabled: true,
    targetClassification: classified.classification,
  };
}

function mapPgDeleteRuleLabel(code: string): string {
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
      return code;
  }
}

export function computeDiagnosticVerdict(params: {
  ledger: MigrationDiagnosticReport['migrationLedger'];
  riskMatrix: DiagnosticRiskItem[];
  reconciliation: DiagnosticReconciliationItem[];
  invalidBhk: number;
}): DiagnosticVerdict {
  const hasCritical = params.riskMatrix.some((r) => r.severity === 'CRITICAL');
  const hasHigh = params.riskMatrix.some((r) => r.severity === 'HIGH');
  const hasLedgerCorruption =
    params.ledger.hashMismatches.length > 0 ||
    params.ledger.duplicateIds.length > 0 ||
    params.ledger.duplicateTimestamps.length > 0 ||
    params.ledger.orderingInconsistencies.length > 0 ||
    params.ledger.unexpectedMigrations.length > 0;

  if (params.invalidBhk > 0 || hasLedgerCorruption || hasCritical) {
    return 'BLOCKED';
  }

  const hasUnreconciledConflicts =
    hasHigh ||
    params.reconciliation.some((r) => r.verdict === 'CONFLICT') ||
    params.riskMatrix.some((r) => r.severity === 'MEDIUM');

  if (hasUnreconciledConflicts) {
    return 'READY_WITH_BLOCKERS';
  }

  return 'READY_FOR_MIGRATION_PLAN';
}

export function formatDiagnosticReportText(report: MigrationDiagnosticReport): string {
  const lines: string[] = [];
  lines.push('================================================================================');
  lines.push(`GREAT HOMES V2 — LIVE MIGRATION DIAGNOSTIC (${report.verdict})`);
  lines.push('================================================================================');
  lines.push(`Target               : ${report.summary.target}`);
  lines.push(`Target Verification  : ${report.summary.targetVerification}`);
  lines.push(`Connection Status    : ${report.summary.databaseConnectionStatus}`);
  lines.push(`Production Isolation : ${report.summary.productionIsolation}`);
  lines.push(`Database Name        : ${report.targetIdentity.databaseName}`);
  lines.push(`PostgreSQL Version   : ${report.targetIdentity.postgresVersion}`);
  lines.push(`Diagnostic Timestamp : ${report.summary.diagnosticTimestamp}`);
  lines.push('');

  lines.push('--- MIGRATION LEDGER (0000..0014) ---');
  lines.push(
    `Tracking Table: ${report.migrationLedger.trackingTableExists ? 'YES' : 'NO'} | Recorded: ${report.migrationLedger.recordedCount} / Journal: ${report.migrationLedger.journalCount}`
  );
  for (const row of report.migrationLedger.rows) {
    lines.push(
      `  [${String(row.idx).padStart(4, '0')}] ${row.migration} | status=${row.status} | when=${row.when} | expected=${row.expectedHash.slice(0, 12)}... | actual=${row.actualHash ? `${row.actualHash.slice(0, 12)}...` : 'MISSING'}`
    );
  }
  lines.push('');

  lines.push('--- MIGRATION RECONCILIATION (0008..0014) ---');
  for (const item of report.reconciliation) {
    lines.push(
      `  [${String(item.idx).padStart(4, '0')}] ${item.migration} | ledger=${item.inLedger ? 'YES' : 'NO'} | verdict=${item.verdict} | missing=${item.missingObjects.length} | conflicts=${item.conflicts.length}`
    );
  }
  lines.push('');

  lines.push('--- DATA INTEGRITY & ASCON ADVIKA EXCEPTION ---');
  lines.push(
    `Total Configs=${report.dataIntegrity.totalConfigurations} | NULL=${report.dataIntegrity.nullBhk} | Integer=${report.dataIntegrity.integerBhk} | Fractional=${report.dataIntegrity.fractionalBhk} | Invalid=${report.dataIntegrity.invalidBhk}`
  );
  for (const ex of report.dataIntegrity.exceptionRecords) {
    lines.push(
      `  Exception: ${ex.projectName} (${ex.projectId}) / ${ex.configurationName} (${ex.configurationId}) -> bedroom_count=${ex.bedroomCount ?? 'NULL'} (${ex.expectedTreatment})`
    );
  }
  lines.push('');

  lines.push('--- SECURITY AUDIT ---');
  lines.push(
    `Auth=${report.securityAudit.authenticationVerified} | SuperAdmin=${report.securityAudit.superAdminVerified} | Preview=${report.securityAudit.previewVerified} | ProdRejected=${report.securityAudit.productionRejected} | ReadOnly=${report.securityAudit.readOnlyTransactionVerified} | Rollback=${report.securityAudit.rollbackVerified}`
  );
  lines.push('');

  lines.push(`--- RISK MATRIX (${report.riskMatrix.length}) ---`);
  for (const r of report.riskMatrix) {
    lines.push(`  [${r.severity}] (${r.area}) ${r.code}: ${r.summary}`);
  }
  lines.push('================================================================================');
  return lines.join('\n');
}

export async function runLiveMigrationDiagnostic(
  options: RunLiveDiagnosticOptions = {}
): Promise<MigrationDiagnosticReport> {
  const env = options.env ?? process.env;
  const safety = verifyPreviewDiagnosticTarget(env);
  if (!safety.allowed || !safety.targetClassification) {
    throw new DiagnosticTargetBlockedError(
      safety.reason || 'Preview database target could not be verified.',
      safety.statusCode || 403
    );
  }

  const targetClass = safety.targetClassification;
  const drizzleDir = options.drizzleDir ?? path.resolve(process.cwd(), 'drizzle');
  const migrations = loadAndValidateJournal(drizzleDir);

  let client: DiagnosticQueryableClient;
  let shouldRelease = false;
  if (options.clientOverride) {
    client = options.clientOverride;
  } else {
    const pool = getPgPool();
    if (!pool) {
      throw new DiagnosticTargetBlockedError(
        'PostgreSQL Preview connection pool is unavailable in the current runtime.',
        503
      );
    }
    client = (await pool.connect()) as PoolClient;
    shouldRelease = true;
  }

  let inTransaction = false;
  let readOnlyVerified = false;
  let rollbackVerified = false;

  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    inTransaction = true;

    const roRes = await client.query<{ transaction_read_only: string }>('SHOW transaction_read_only');
    readOnlyVerified = String(roRes.rows[0]?.transaction_read_only || '').toLowerCase() === 'on';
    if (!readOnlyVerified) {
      throw new Error('PostgreSQL session did not confirm read-only transaction isolation.');
    }

    // 1. Target identity metadata (no hostname or credentials)
    const idRes = await client.query<{
      database_name: string;
      postgres_version: string;
      server_timestamp: string;
    }>(`
      SELECT
        current_database()::text AS database_name,
        version()::text AS postgres_version,
        now()::timestamptz::text AS server_timestamp
    `);
    const identityRow = idRes.rows[0] || {
      database_name: 'unknown',
      postgres_version: 'unknown',
      server_timestamp: new Date().toISOString(),
    };

    const sanitizedTarget: TargetClassification = {
      ...targetClass,
      redactedUrl: '[REDACTED]',
      hostname: '[REDACTED]',
      baseComputeId: '[REDACTED]',
      logicalDatabaseName: identityRow.database_name,
      warnings: targetClass.warnings.map((w) => scrubSensitiveOutput(w, targetClass.hostname)),
    };

    // 2. Reuse existing read-only preflight report for core schema + ledger checks
    const preflight: PreflightReport = await runReadOnlyPreflightReport({
      client,
      target: sanitizedTarget,
      drizzleDir,
      mode: 'PREFLIGHT',
    });

    // 3. Detailed Ledger rows & anomaly detection
    let rawLedgerRows: Array<{ id: number; hash: string; created_at: string | number }> = [];
    if (preflight.ledger.trackingTableExists) {
      const lr = await client.query<{ id: number; hash: string; created_at: string | number }>(
        `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
      );
      rawLedgerRows = lr.rows;
    }

    const idCounts = new Map<number, number>();
    const ledgerByWhen = new Map<number, { id: number; hash: string; createdAt: number }>();
    for (const r of rawLedgerRows) {
      const idNum = Number(r.id);
      const whenNum = Number(r.created_at);
      idCounts.set(idNum, (idCounts.get(idNum) || 0) + 1);
      if (!ledgerByWhen.has(whenNum)) {
        ledgerByWhen.set(whenNum, { id: idNum, hash: String(r.hash), createdAt: whenNum });
      }
    }
    const duplicateIds = Array.from(idCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([id]) => id);

    const outOfOrderSet = new Set(preflight.ledger.outOfOrderTags);
    const mismatchMap = new Map(preflight.ledger.checksumMismatches.map((m) => [m.when, m]));
    const journalWhenSet = new Set(migrations.map((m) => m.when));
    const unexpectedMigrations = rawLedgerRows
      .filter((r) => !journalWhenSet.has(Number(r.created_at)))
      .map((r) => ({ id: Number(r.id), hash: String(r.hash), createdAt: Number(r.created_at) }));

    const ledgerRows: DiagnosticLedgerRow[] = migrations.map((m) => {
      const rec = ledgerByWhen.get(m.when);
      const mismatch = mismatchMap.get(m.when);
      let status: DiagnosticLedgerRow['status'] = 'MISSING_FROM_LEDGER';
      if (rec) {
        if (mismatch) status = 'HASH_MISMATCH';
        else if (outOfOrderSet.has(m.tag)) status = 'OUT_OF_ORDER';
        else status = 'APPLIED_MATCH';
      }
      return {
        idx: m.idx,
        migration: m.tag,
        when: m.when,
        expectedHash: m.hash,
        actualHash: rec?.hash ?? null,
        ledgerRowId: rec?.id ?? null,
        appliedTimestamp: rec?.createdAt ?? null,
        status,
      };
    });

    // 4. Data-conflict & catalog deep queries (0008..0014)
    const tablesPresentRes = await client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const presentTables = new Set(tablesPresentRes.rows.map((r) => r.tablename));

    const dupPhoneRes = presentTables.has('customers')
      ? await client.query<{ dup_groups: number }>(`
          SELECT count(*)::int AS dup_groups
          FROM (
            SELECT '+91' || right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) AS canonical_phone
            FROM public.customers
            WHERE phone IS NOT NULL AND trim(phone) <> ''
            GROUP BY canonical_phone
            HAVING count(*) > 1
          ) t
        `)
      : { rows: [{ dup_groups: 0 }] };
    const duplicateCanonicalPhoneGroups = Number(dupPhoneRes.rows[0]?.dup_groups ?? 0);

    const dupActiveSiteVisitRes = presentTables.has('site_visits')
      ? await client.query<{ dup_groups: number }>(`
          SELECT count(*)::int AS dup_groups
          FROM (
            SELECT 1
            FROM public.site_visits
            WHERE status <> 'CANCELLED'
            GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
            HAVING count(*) > 1
          ) sv
        `)
      : { rows: [{ dup_groups: 0 }] };
    const duplicateActiveSiteVisitSlots = Number(dupActiveSiteVisitRes.rows[0]?.dup_groups ?? 0);

    const dupResaleSlugRes = presentTables.has('resale_listings')
      ? await client.query<{ dup_groups: number }>(`
          SELECT count(*)::int AS dup_groups
          FROM (
            SELECT LOWER(BTRIM(slug)) AS norm_slug
            FROM public.resale_listings
            WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
            GROUP BY norm_slug
            HAVING count(*) > 1
          ) r
        `)
      : { rows: [{ dup_groups: 0 }] };
    const duplicateResaleSlugGroups = Number(dupResaleSlugRes.rows[0]?.dup_groups ?? 0);

    const dupRentalSlugRes = presentTables.has('rental_listings')
      ? await client.query<{ dup_groups: number }>(`
          SELECT count(*)::int AS dup_groups
          FROM (
            SELECT LOWER(BTRIM(slug)) AS norm_slug
            FROM public.rental_listings
            WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
            GROUP BY norm_slug
            HAVING count(*) > 1
          ) l
        `)
      : { rows: [{ dup_groups: 0 }] };
    const duplicateRentalSlugGroups = Number(dupRentalSlugRes.rows[0]?.dup_groups ?? 0);

    // Migration 0009 FK check (media_assets.customer_id -> customers(id) ON DELETE SET NULL)
    const mediaFkRes = presentTables.has('media_assets')
      ? await client.query<{ conname: string; confdeltype: string; definition: string }>(`
          SELECT c.conname, c.confdeltype::text AS confdeltype, pg_get_constraintdef(c.oid) AS definition
          FROM pg_constraint c
          JOIN pg_class cls ON cls.oid = c.conrelid
          JOIN pg_namespace ns ON ns.oid = cls.relnamespace
          WHERE ns.nspname = 'public'
            AND cls.relname = 'media_assets'
            AND c.contype = 'f'
            AND pg_get_constraintdef(c.oid) LIKE '%(customer_id)%'
        `)
      : { rows: [] };
    const mediaCustomerFk = mediaFkRes.rows[0] ?? null;

    // Migration 0012 PostGIS & full FK delete rule inspection across evidentiary tables
    const postgisRes = await client.query<{ extname: string; extversion: string }>(
      `SELECT extname, extversion FROM pg_extension WHERE extname = 'postgis'`
    );
    const postgisExt = postgisRes.rows[0] ?? null;

    const evidentiaryFkRes = await client.query<{
      table_name: string;
      constraint_name: string;
      confdeltype: string;
      definition: string;
    }>(`
      SELECT
        cls.relname AS table_name,
        c.conname AS constraint_name,
        c.confdeltype::text AS confdeltype,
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
      ORDER BY cls.relname, c.conname
    `);

    const requiredRestrictSpecs = [
      { table: 'customer_partner_profiles', columnHint: '(customer_id)' },
      { table: 'customer_partner_audit_history', columnHint: '(customer_id)' },
      { table: 'property_submissions', columnHint: '(submitter_customer_id)' },
      { table: 'property_submission_reviews', columnHint: '(submission_id)' },
      { table: 'partner_attestations', columnHint: 'fk_partner_attestation_ownership' },
    ];

    const evidentiaryFkDetails = requiredRestrictSpecs.map((spec) => {
      const matched = evidentiaryFkRes.rows.find(
        (r) =>
          r.table_name === spec.table &&
          (r.constraint_name.includes(spec.columnHint) || r.definition.includes(spec.columnHint))
      );
      return {
        table: spec.table,
        constraintName: matched?.constraint_name ?? null,
        deleteRuleCode: matched?.confdeltype ?? null,
        deleteRuleLabel: matched ? mapPgDeleteRuleLabel(matched.confdeltype) : 'MISSING',
        isExpectedRestrict: matched?.confdeltype === 'r',
        tableAlreadyExists: presentTables.has(spec.table),
        definition: matched?.definition ?? null,
      };
    });

    const nonRestrictExistingTableFks = evidentiaryFkDetails.filter(
      (f) => f.tableAlreadyExists && !f.isExpectedRestrict
    );

    // Triggers & functions detail (0012)
    const triggerDetailRes = await client.query<{
      table_name: string;
      trigger_name: string;
      tgenabled: string;
    }>(`
      SELECT cls.relname AS table_name, t.tgname AS trigger_name, t.tgenabled::text AS tgenabled
      FROM pg_trigger t
      JOIN pg_class cls ON cls.oid = t.tgrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND NOT t.tgisinternal
        AND t.tgname IN (
          'trg_partner_attestations_immutable',
          'trg_property_submission_reviews_immutable',
          'trg_customer_partner_audit_immutable',
          'trg_prevent_truncate_attestations',
          'trg_prevent_truncate_reviews',
          'trg_prevent_truncate_audit'
        )
      ORDER BY cls.relname, t.tgname
    `);

    const procRes = await client.query<{ proname: string }>(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('prevent_modification', 'prevent_truncate')
    `);
    const foundProcs = new Set(procRes.rows.map((r) => r.proname));

    // Indexes validity check across 0008..0014
    const indexCheckRes = await client.query<{
      indexname: string;
      indexdef: string;
      indisvalid: boolean;
      indisready: boolean;
    }>(`
      SELECT
        pi.indexname,
        pi.indexdef,
        COALESCE(ix.indisvalid, false) AS indisvalid,
        COALESCE(ix.indisready, false) AS indisready
      FROM pg_indexes pi
      LEFT JOIN pg_index ix
        ON ix.indexrelid = to_regclass(format('%I.%I', 'public', pi.indexname))
      WHERE pi.schemaname = 'public'
        AND pi.indexname IN (
          'idx_customers_canonical_phone_unique',
          'idx_media_assets_customer',
          'idx_media_assets_entity_sort',
          'uq_enquiries_idempotency_key',
          'uq_enquiries_idempotency_key_not_null',
          'idx_rate_limit_buckets_expires_at',
          'uq_site_visits_active_enquiry_slot',
          'uq_resale_listings_slug_not_null',
          'uq_rental_listings_slug_not_null',
          'idx_resale_listings_spatial',
          'idx_rental_listings_spatial',
          'idx_property_submissions_customer_status_updated',
          'idx_project_configurations_typology_bhk'
        )
    `);
    const indexMap = new Map(indexCheckRes.rows.map((r) => [r.indexname, r]));

    // 5. Migration 0013 exact column order & sort direction from pg_index + pg_attribute
    const idx0013Meta = indexMap.get('idx_property_submissions_customer_status_updated') ?? null;
    const idx0013ColsRes = idx0013Meta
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

    const idx0013Columns = idx0013ColsRes.rows.map((r) => ({
      position: Number(r.ord),
      columnName: r.column_name,
      sortDirection: (r.is_desc ? 'DESC' : 'ASC') as 'ASC' | 'DESC',
    }));
    const exactColumnOrderMatch =
      idx0013Columns.length === 3 &&
      idx0013Columns[0]?.columnName === 'submitter_customer_id' &&
      idx0013Columns[1]?.columnName === 'submission_status' &&
      idx0013Columns[2]?.columnName === 'updated_at';
    const exactSortDirectionMatch =
      exactColumnOrderMatch &&
      idx0013Columns[0]?.sortDirection === 'ASC' &&
      idx0013Columns[1]?.sortDirection === 'ASC' &&
      idx0013Columns[2]?.sortDirection === 'DESC';

    const migration0013IndexDetail: MigrationDiagnosticReport['migration0013IndexDetail'] = {
      indexName: 'idx_property_submissions_customer_status_updated',
      exists: Boolean(idx0013Meta),
      definition: idx0013Meta?.indexdef ?? null,
      isValid: Boolean(idx0013Meta?.indisvalid),
      isReady: Boolean(idx0013Meta?.indisready),
      columns: idx0013Columns,
      exactColumnOrderMatch,
      exactSortDirectionMatch,
    };

    // 6. Migration 0014 detailed BHK breakdown + backfill readiness + Ascon Advika exception
    const bhkBreakdownRes = presentTables.has('project_configurations')
      ? await client.query<{
          total_configs: number;
          null_bhk: number;
          negative_bhk: number;
          zero_bhk: number;
          integer_bhk: number;
          fractional_half_step_bhk: number;
          invalid_bhk: number;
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
            )::int AS fractional_half_step_bhk,
            count(*) FILTER (
              WHERE bedroom_count IS NOT NULL
                AND (
                  bedroom_count::numeric < 1.0
                  OR bedroom_count::numeric > 99.5
                  OR MOD((bedroom_count::numeric * 2), 1) <> 0
                )
            )::int AS invalid_bhk
          FROM public.project_configurations
        `)
      : {
          rows: [
            {
              total_configs: 0,
              null_bhk: 0,
              negative_bhk: 0,
              zero_bhk: 0,
              integer_bhk: 0,
              fractional_half_step_bhk: 0,
              invalid_bhk: 0,
            },
          ],
        };
    const bhkCounts = bhkBreakdownRes.rows[0];

    const orphanRes = presentTables.has('project_configurations')
      ? await client.query<{ orphan_count: number }>(`
          SELECT count(*)::int AS orphan_count
          FROM public.project_configurations pc
          LEFT JOIN public.projects p ON p.id = pc.project_id
          WHERE p.id IS NULL
        `)
      : { rows: [{ orphan_count: 0 }] };
    const orphanedConfigurationCount = Number(orphanRes.rows[0]?.orphan_count ?? 0);

    const backfillReadinessRes =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? await client.query<{
            lifecycle_status: string;
            property_type: string;
            config_count: number;
          }>(`
            SELECT
              COALESCE(p.lifecycle_status::text, '<ORPHAN>') AS lifecycle_status,
              COALESCE(p.property_type::text, '<NULL>') AS property_type,
              count(pc.id)::int AS config_count
            FROM public.project_configurations pc
            LEFT JOIN public.projects p ON p.id = pc.project_id
            GROUP BY p.lifecycle_status, p.property_type
            ORDER BY lifecycle_status, property_type
          `)
        : { rows: [] };

    const typologyColMetaRes = await client.query<{
      column_default: string | null;
      is_nullable: string;
    }>(`
      SELECT column_default, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'project_configurations'
        AND column_name = 'typology'
    `);
    const typologyColMeta = typologyColMetaRes.rows[0] ?? null;

    const legacyReviewCandidatesRes =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? await client.query<{
            config_id: string;
            project_slug: string;
            lifecycle_status: string;
            property_type: string;
            config_name: string;
            bedroom_count: string | null;
          }>(`
            SELECT
              pc.id::text AS config_id,
              p.slug AS project_slug,
              p.lifecycle_status::text AS lifecycle_status,
              p.property_type::text AS property_type,
              pc.name AS config_name,
              pc.bedroom_count::text AS bedroom_count
            FROM public.project_configurations pc
            JOIN public.projects p ON p.id = pc.project_id
            WHERE pc.name ~* '\\m[0-9]+\\.5\\s*bhk\\M'
               OR pc.name ~* '\\m(duplex|penthouse|studio|villa|bungalow)\\M'
               OR pc.bedroom_count IS NULL
            ORDER BY p.lifecycle_status, p.slug, pc.name
            LIMIT 50
          `)
        : { rows: [] };

    // J. Ascon Advika preserved exception check
    const asconRes =
      presentTables.has('project_configurations') && presentTables.has('projects')
        ? await client.query<{
            project_id: string;
            project_name: string;
            config_id: string;
            config_name: string;
            bedroom_count: string | null;
            typology: string | null;
          }>(
            typologyColMeta
              ? `
                SELECT
                  p.id::text AS project_id,
                  p.name AS project_name,
                  pc.id::text AS config_id,
                  pc.name AS config_name,
                  pc.bedroom_count::text AS bedroom_count,
                  pc.typology::text AS typology
                FROM public.project_configurations pc
                JOIN public.projects p ON p.id = pc.project_id
                WHERE p.id = $1::uuid AND pc.id = $2::uuid
              `
              : `
                SELECT
                  p.id::text AS project_id,
                  p.name AS project_name,
                  pc.id::text AS config_id,
                  pc.name AS config_name,
                  pc.bedroom_count::text AS bedroom_count,
                  NULL::text AS typology
                FROM public.project_configurations pc
                JOIN public.projects p ON p.id = pc.project_id
                WHERE p.id = $1::uuid AND pc.id = $2::uuid
              `,
            [ASCON_ADVIKA_PROJECT_ID, ASCON_ADVIKA_CONFIG_ID]
          )
        : { rows: [] };
    const asconRow = asconRes.rows[0] ?? null;

    // 6b. Migration 0015 Read-Only Preflight (4 target tables, collisions, 5 parent FK targets)
    const m0015TableNames = [
      'visitor_locations',
      'visitor_location_consents',
      'visitor_location_sessions',
      'location_retention_runs',
    ] as const;

    const m0015IndexNames = [
      'idx_visitor_locations_visitor_observed',
      'idx_visitor_locations_customer_observed',
      'idx_visitor_locations_session_observed',
      'idx_visitor_locations_source_observed',
      'idx_visitor_locations_city_region',
      'idx_visitor_locations_nearest_location',
      'idx_visitor_locations_retention_expires',
      'idx_visitor_locations_precise_expires',
      'idx_visitor_loc_consents_visitor',
      'idx_visitor_loc_consents_customer',
      'idx_visitor_loc_consents_status',
      'idx_visitor_loc_consents_expires',
      'idx_visitor_loc_sessions_visitor',
      'idx_visitor_loc_sessions_customer',
      'idx_visitor_loc_sessions_gps_shared',
      'idx_visitor_loc_sessions_nearest_loc',
      'idx_location_retention_runs_executed',
    ] as const;

    const m0015ConstraintNames = [
      'chk_visitor_locations_source_type',
      'chk_visitor_locations_consent_state',
      'chk_visitor_locations_approx_lat_bounds',
      'chk_visitor_locations_approx_lng_bounds',
      'chk_visitor_locations_precise_lat_bounds',
      'chk_visitor_locations_precise_lng_bounds',
      'chk_visitor_locations_precise_requires_gps_consent',
      'chk_visitor_loc_consents_status',
    ] as const;

    const m0015RelRes = await client.query<{ relname: string; relkind: string }>(`
      SELECT c.relname::text AS relname, c.relkind::text AS relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'visitor_locations',
          'visitor_location_consents',
          'visitor_location_sessions',
          'location_retention_runs'
        )
    `);

    const m0015ColsRes = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      column_default: string | null;
      numeric_precision: number | null;
      numeric_scale: number | null;
    }>(`
      SELECT
        table_name::text,
        column_name::text,
        data_type::text,
        udt_name::text,
        is_nullable::text,
        column_default::text,
        numeric_precision,
        numeric_scale
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN (
          'visitor_locations',
          'visitor_location_consents',
          'visitor_location_sessions',
          'location_retention_runs'
        )
      ORDER BY table_name, ordinal_position
    `);

    const m0015ConsRes = await client.query<{
      table_name: string;
      constraint_name: string;
      contype: string;
      confdeltype: string | null;
      definition: string;
    }>(`
      SELECT
        cls.relname::text AS table_name,
        c.conname::text AS constraint_name,
        c.contype::text AS contype,
        CASE WHEN c.contype = 'f' THEN c.confdeltype::text ELSE NULL END AS confdeltype,
        pg_get_constraintdef(c.oid)::text AS definition
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND (
          cls.relname IN (
            'visitor_locations',
            'visitor_location_consents',
            'visitor_location_sessions',
            'location_retention_runs'
          )
          OR c.conname IN (
            'chk_visitor_locations_source_type',
            'chk_visitor_locations_consent_state',
            'chk_visitor_locations_approx_lat_bounds',
            'chk_visitor_locations_approx_lng_bounds',
            'chk_visitor_locations_precise_lat_bounds',
            'chk_visitor_locations_precise_lng_bounds',
            'chk_visitor_locations_precise_requires_gps_consent',
            'chk_visitor_loc_consents_status'
          )
        )
      ORDER BY cls.relname, c.conname
    `);

    const m0015IdxRes = await client.query<{
      tablename: string;
      indexname: string;
      indexdef: string;
      indisunique: boolean;
      indisvalid: boolean;
      indisready: boolean;
    }>(`
      SELECT
        pi.tablename::text AS tablename,
        pi.indexname::text AS indexname,
        pi.indexdef::text AS indexdef,
        COALESCE(ix.indisunique, false) AS indisunique,
        COALESCE(ix.indisvalid, false) AS indisvalid,
        COALESCE(ix.indisready, false) AS indisready
      FROM pg_indexes pi
      LEFT JOIN pg_index ix
        ON ix.indexrelid = to_regclass(format('%I.%I', 'public', pi.indexname))
      WHERE pi.schemaname = 'public'
        AND (
          pi.tablename IN (
            'visitor_locations',
            'visitor_location_consents',
            'visitor_location_sessions',
            'location_retention_runs'
          )
          OR pi.indexname IN (
            'idx_visitor_locations_visitor_observed',
            'idx_visitor_locations_customer_observed',
            'idx_visitor_locations_session_observed',
            'idx_visitor_locations_source_observed',
            'idx_visitor_locations_city_region',
            'idx_visitor_locations_nearest_location',
            'idx_visitor_locations_retention_expires',
            'idx_visitor_locations_precise_expires',
            'idx_visitor_loc_consents_visitor',
            'idx_visitor_loc_consents_customer',
            'idx_visitor_loc_consents_status',
            'idx_visitor_loc_consents_expires',
            'idx_visitor_loc_sessions_visitor',
            'idx_visitor_loc_sessions_customer',
            'idx_visitor_loc_sessions_gps_shared',
            'idx_visitor_loc_sessions_nearest_loc',
            'idx_location_retention_runs_executed'
          )
        )
      ORDER BY pi.tablename, pi.indexname
    `);

    const m0015ParentColsRes = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
    }>(`
      SELECT
        table_name::text,
        column_name::text,
        data_type::text,
        udt_name::text
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('visitors', 'visitor_sessions', 'customers', 'locations', 'staff_users')
        AND column_name = 'id'
    `);

    const m0015ParentPkRes = await client.query<{
      table_name: string;
      contype: string;
      definition: string;
    }>(`
      SELECT
        cls.relname::text AS table_name,
        c.contype::text AS contype,
        pg_get_constraintdef(c.oid)::text AS definition
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND cls.relname IN ('visitors', 'visitor_sessions', 'customers', 'locations', 'staff_users')
        AND c.contype IN ('p', 'u')
    `);

    // 6c. Migration 0016 read-only table, index, constraint & parent FK type inspection
    const m0016IndexNames = [
      'idx_enquiries_assigned_status_created',
      'idx_site_visits_assigned_status',
      'idx_visitor_events_customer_type_occurred',
      'idx_visitor_events_customer_occurred_id_desc',
      'idx_customer_interests_customer_status_signal',
      'idx_customer_interests_location',
      'idx_customer_interests_project',
    ] as const;

    const m0016ConstraintNames = [
      'fk_customer_interests_project_config',
      'chk_customer_interests_interest_type',
      'chk_customer_interests_target_integrity',
      'chk_customer_interests_preferred_bhk',
      'chk_customer_interests_area_basis',
      'chk_customer_interests_budget_min_nonneg',
      'chk_customer_interests_budget_max_nonneg',
      'chk_customer_interests_budget_range',
      'chk_customer_interests_status',
      'chk_customer_interests_priority_nonneg',
    ] as const;

    const m0016RelRes = await client.query<{ relname: string; relkind: string }>(`
      SELECT c.relname::text AS relname, c.relkind::text AS relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'customer_interests'
    `);

    const m0016IdxRes = await client.query<{
      tablename: string;
      indexname: string;
    }>(`
      SELECT tablename::text, indexname::text
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND (
          tablename = 'customer_interests'
          OR indexname IN (
            'idx_enquiries_assigned_status_created',
            'idx_site_visits_assigned_status',
            'idx_visitor_events_customer_type_occurred',
            'idx_visitor_events_customer_occurred_id_desc',
            'idx_customer_interests_customer_status_signal',
            'idx_customer_interests_location',
            'idx_customer_interests_project'
          )
        )
    `);

    const m0016ConsRes = await client.query<{
      table_name: string;
      constraint_name: string;
    }>(`
      SELECT cls.relname::text AS table_name, c.conname::text AS constraint_name
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND (
          cls.relname = 'customer_interests'
          OR c.conname IN (
            'fk_customer_interests_project_config',
            'chk_customer_interests_interest_type',
            'chk_customer_interests_target_integrity',
            'chk_customer_interests_preferred_bhk',
            'chk_customer_interests_area_basis',
            'chk_customer_interests_budget_min_nonneg',
            'chk_customer_interests_budget_max_nonneg',
            'chk_customer_interests_budget_range',
            'chk_customer_interests_status',
            'chk_customer_interests_priority_nonneg'
          )
        )
    `);

    const m0016ParentColsRes = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
    }>(`
      SELECT
        table_name::text,
        column_name::text,
        data_type::text,
        udt_name::text
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN (
          'customers',
          'visitors',
          'enquiries',
          'projects',
          'resale_listings',
          'rental_listings',
          'project_configurations',
          'locations'
        )
        AND column_name = 'id'
    `);

    const m0016ParentPkRes = await client.query<{
      table_name: string;
      contype: string;
      definition: string;
    }>(`
      SELECT
        cls.relname::text AS table_name,
        c.contype::text AS contype,
        pg_get_constraintdef(c.oid)::text AS definition
      FROM pg_constraint c
      JOIN pg_class cls ON cls.oid = c.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
        AND cls.relname IN (
          'customers',
          'visitors',
          'enquiries',
          'projects',
          'resale_listings',
          'rental_listings',
          'project_configurations',
          'locations'
        )
        AND c.contype IN ('p', 'u')
    `);

    // Roll back explicitly before closing transaction
    await client.query('ROLLBACK');
    inTransaction = false;
    rollbackVerified = true;

    // 7. Build Migration 0008..0014 Reconciliation Items
    const matrixByIdx = new Map(preflight.reconciliationMatrix.map((m) => [m.idx, m]));
    const reconciliation: DiagnosticReconciliationItem[] = [];

    // 0008
    {
      const m = matrixByIdx.get(8)!;
      const conflicts: string[] = [];
      if (duplicateCanonicalPhoneGroups > 0) {
        conflicts.push(
          `${duplicateCanonicalPhoneGroups} duplicate canonical phone group(s) in customers would block idx_customers_canonical_phone_unique.`
        );
      }
      const phoneIdx = indexMap.get('idx_customers_canonical_phone_unique');
      if (phoneIdx && !phoneIdx.indisvalid) {
        conflicts.push('idx_customers_canonical_phone_unique exists in invalid state (indisvalid = false).');
      }
      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      reconciliation.push({
        idx: 8,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === m.checks.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          duplicateCanonicalPhoneGroups,
          canonicalPhoneIndexValid: phoneIdx?.indisvalid ?? false,
        },
      });
    }

    // 0009
    {
      const m = matrixByIdx.get(9)!;
      const expectedObjects = [...m.checks.map((c) => c.name), 'media_assets.customer_id FK (ON DELETE SET NULL)'];
      const liveObjects = [
        ...m.checks.filter((c) => c.present).map((c) => c.name),
        ...(mediaCustomerFk ? ['media_assets.customer_id FK (ON DELETE SET NULL)'] : []),
      ];
      const missingObjects = expectedObjects.filter((o) => !liveObjects.includes(o));
      const conflicts: string[] = [];
      if (mediaCustomerFk && mediaCustomerFk.confdeltype !== 'n') {
        conflicts.push(
          `media_assets.customer_id FK (${mediaCustomerFk.conname}) uses ON DELETE ${mapPgDeleteRuleLabel(mediaCustomerFk.confdeltype)} instead of SET NULL.`
        );
      }
      reconciliation.push({
        idx: 9,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects,
        liveObjects,
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === expectedObjects.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          mediaCustomerFk: mediaCustomerFk
            ? {
                constraintName: mediaCustomerFk.conname,
                deleteRule: mapPgDeleteRuleLabel(mediaCustomerFk.confdeltype),
              }
            : null,
        },
      });
    }

    // 0010
    {
      const m = matrixByIdx.get(10)!;
      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      const idempIdx = indexMap.get('uq_enquiries_idempotency_key');
      const conflicts: string[] = [];
      if (idempIdx && !idempIdx.indisvalid) {
        conflicts.push('uq_enquiries_idempotency_key exists in invalid state (indisvalid = false).');
      }
      reconciliation.push({
        idx: 10,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === m.checks.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          uqEnquiriesIdempotencyKeyValid: idempIdx?.indisvalid ?? false,
        },
      });
    }

    // 0011
    {
      const m = matrixByIdx.get(11)!;
      const legacyDupIdx = indexMap.get('uq_enquiries_idempotency_key_not_null');
      const activeSlotIdx = indexMap.get('uq_site_visits_active_enquiry_slot');
      const conflicts: string[] = [];
      if (legacyDupIdx) {
        conflicts.push('Legacy duplicate index uq_enquiries_idempotency_key_not_null is still present.');
      }
      if (duplicateActiveSiteVisitSlots > 0 && !activeSlotIdx) {
        conflicts.push(
          `${duplicateActiveSiteVisitSlots} active duplicate site_visits slot group(s) exist and would be CANCELLED when 0011 runs.`
        );
      }
      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      reconciliation.push({
        idx: 11,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === m.checks.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          duplicateActiveSiteVisitSlots,
          legacyEnquiryIndexRemoved: !legacyDupIdx,
          activeSlotIndexValid: activeSlotIdx?.indisvalid ?? false,
        },
      });
    }

    // 0012
    {
      const m = matrixByIdx.get(12)!;
      const conflicts: string[] = [];
      for (const fk of nonRestrictExistingTableFks) {
        conflicts.push(
          `Existing table ${fk.table} has FK delete rule "${fk.deleteRuleLabel}" instead of ON DELETE RESTRICT — CREATE TABLE IF NOT EXISTS in 0012 cannot repair this.`
        );
      }
      if (duplicateCanonicalPhoneGroups > 0) {
        conflicts.push(`${duplicateCanonicalPhoneGroups} duplicate canonical phone group(s) in customers.`);
      }
      if (duplicateResaleSlugGroups > 0) {
        conflicts.push(`${duplicateResaleSlugGroups} duplicate normalized slug(s) in resale_listings.`);
      }
      if (duplicateRentalSlugGroups > 0) {
        conflicts.push(`${duplicateRentalSlugGroups} duplicate normalized slug(s) in rental_listings.`);
      }
      if (preflight.schemaAudit.plotAreaIssues.length > 0) {
        conflicts.push(...preflight.schemaAudit.plotAreaIssues);
      }

      const disabledTriggers = triggerDetailRes.rows.filter((t) => t.tgenabled === 'D');
      if (disabledTriggers.length > 0) {
        conflicts.push(
          `Disabled immutability trigger(s): ${disabledTriggers.map((t) => t.trigger_name).join(', ')}`
        );
      }

      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      reconciliation.push({
        idx: 12,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === m.checks.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          postgisInstalled: Boolean(postgisExt),
          postgisVersion: postgisExt?.extversion ?? null,
          plotAreaIssues: preflight.schemaAudit.plotAreaIssues,
          evidentiaryFkDetails,
          triggerFunctionsPresent: Array.from(foundProcs),
          triggers: triggerDetailRes.rows,
          duplicateCanonicalPhoneGroups,
          duplicateResaleSlugGroups,
          duplicateRentalSlugGroups,
        },
      });
    }

    // 0013
    {
      const m = matrixByIdx.get(13)!;
      const conflicts: string[] = [];
      if (migration0013IndexDetail.exists) {
        if (!migration0013IndexDetail.isValid || !migration0013IndexDetail.isReady) {
          conflicts.push('idx_property_submissions_customer_status_updated exists but is invalid or not ready.');
        }
        if (!migration0013IndexDetail.exactColumnOrderMatch) {
          conflicts.push('idx_property_submissions_customer_status_updated column order does not match (submitter_customer_id, submission_status, updated_at).');
        }
        if (!migration0013IndexDetail.exactSortDirectionMatch) {
          conflicts.push('idx_property_submissions_customer_status_updated sort direction does not match (ASC, ASC, DESC).');
        }
      }
      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      reconciliation.push({
        idx: 13,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : 'MISSING',
        details: { ...migration0013IndexDetail },
      });
    }

    // 0014
    {
      const m = matrixByIdx.get(14)!;
      const conflicts: string[] = [];
      if (Number(bhkCounts.invalid_bhk) > 0) {
        conflicts.push(`${bhkCounts.invalid_bhk} invalid bedroom_count record(s) violate 1.0..99.5 half-step rules.`);
      }
      const missingObjects = m.checks.filter((c) => !c.present).map((c) => c.name);
      reconciliation.push({
        idx: 14,
        migration: m.tag,
        inLedger: m.inLedger,
        expectedObjects: m.checks.map((c) => c.name),
        liveObjects: m.checks.filter((c) => c.present).map((c) => c.name),
        missingObjects,
        conflicts,
        verdict:
          conflicts.length > 0
            ? 'CONFLICT'
            : missingObjects.length === 0
              ? 'MATCHED'
              : missingObjects.length === m.checks.length
                ? 'MISSING'
                : 'PARTIAL',
        details: {
          bedroomCountType: preflight.schemaAudit.bedroomCountType ?? null,
          typologyColumnPresent: Boolean(typologyColMeta),
        },
      });
    }

    // 8. Risk Matrix Classification (CRITICAL, HIGH, MEDIUM, LOW)
    const riskMatrix: DiagnosticRiskItem[] = [];

    if (!preflight.ledger.trackingTableExists) {
      riskMatrix.push({
        code: 'LEDGER_TABLE_MISSING',
        area: 'Migration Ledger',
        severity: 'CRITICAL',
        summary: 'drizzle.__drizzle_migrations tracking table does not exist.',
        remediation: 'Verify Drizzle ledger initialization before executing any migration.',
      });
    }
    if (preflight.ledger.checksumMismatches.length > 0) {
      riskMatrix.push({
        code: 'LEDGER_HASH_MISMATCH',
        area: 'Migration Ledger',
        severity: 'CRITICAL',
        summary: `${preflight.ledger.checksumMismatches.length} applied migration(s) have SHA-256 checksum mismatches against repository SQL.`,
        remediation: 'Investigate SQL drift before executing any further migrations.',
      });
    }
    if (duplicateIds.length > 0 || preflight.ledger.duplicateTimestamps.length > 0 || unexpectedMigrations.length > 0 || preflight.ledger.outOfOrderTags.length > 0) {
      riskMatrix.push({
        code: 'LEDGER_INTEGRITY_ANOMALY',
        area: 'Migration Ledger',
        severity: 'CRITICAL',
        summary: 'Migration ledger contains duplicate IDs/timestamps, out-of-order entries, or unknown migration records.',
        remediation: 'Reconcile drizzle.__drizzle_migrations anomalies before running migrations.',
      });
    }
    if (nonRestrictExistingTableFks.length > 0) {
      riskMatrix.push({
        code: 'EVIDENTIARY_FK_NOT_RESTRICT',
        area: 'Migration 0012',
        severity: 'CRITICAL',
        summary: `${nonRestrictExistingTableFks.length} existing evidentiary table(s) lack ON DELETE RESTRICT FKs; 0012 CREATE TABLE IF NOT EXISTS will not fix existing FKs.`,
        remediation: 'Alter existing foreign key constraints to ON DELETE RESTRICT before reconciling 0012.',
      });
    }
    if (Number(bhkCounts.invalid_bhk) > 0) {
      riskMatrix.push({
        code: 'INVALID_BHK_RECORDS',
        area: 'Migration 0014 Data',
        severity: 'CRITICAL',
        summary: `${bhkCounts.invalid_bhk} configuration row(s) fail the 0014 bedroom_count half-step CHECK constraint (1.0..99.5, step 0.5).`,
        remediation: 'Review and remediate invalid bedroom_count rows with business approval before 0014.',
      });
    }

    if (duplicateCanonicalPhoneGroups > 0 || duplicateResaleSlugGroups > 0 || duplicateRentalSlugGroups > 0) {
      riskMatrix.push({
        code: 'FAIL_CLOSED_DUPLICATE_DATA',
        area: 'Migration 0008 / 0012',
        severity: 'HIGH',
        summary: `Duplicate uniqueness conflict(s): phones=${duplicateCanonicalPhoneGroups}, resaleSlugs=${duplicateResaleSlugGroups}, rentalSlugs=${duplicateRentalSlugGroups}.`,
        remediation: 'Resolve duplicate identities/slugs prior to running 0008/0012.',
      });
    }

    const r0008To0012 = reconciliation.filter((r) => r.idx >= 8 && r.idx <= 12);
    const unrecordedOrPartial0008To0012 = r0008To0012.filter(
      (r) => !r.inLedger || r.missingObjects.length > 0
    );
    if (unrecordedOrPartial0008To0012.length > 0) {
      riskMatrix.push({
        code: 'MIGRATIONS_0008_0012_RECONCILIATION_REQUIRED',
        area: 'Migrations 0008–0012',
        severity: 'MEDIUM',
        summary: `Migrations needing sequential reconciliation: ${unrecordedOrPartial0008To0012
          .map((r) => `${String(r.idx).padStart(4, '0')}(ledger=${r.inLedger ? 'Y' : 'N'}, verdict=${r.verdict})`)
          .join(', ')}.`,
        remediation: 'Reconcile 0008–0012 sequentially (--to=0012) before applying 0013 and 0014.',
      });
    }

    if (!migration0013IndexDetail.exists) {
      riskMatrix.push({
        code: 'MIGRATION_0013_INDEX_PENDING',
        area: 'Migration 0013',
        severity: 'MEDIUM',
        summary: 'idx_property_submissions_customer_status_updated is not yet created or recorded.',
        remediation: 'Apply 0013 sequentially (--to=0013) after 0008–0012 are reconciled.',
      });
    }

    if (!asconRow) {
      riskMatrix.push({
        code: 'ASCON_ADVIKA_EXCEPTION_NOT_FOUND',
        area: 'Data Exception Check',
        severity: 'MEDIUM',
        summary: `Expected Ascon Advika configuration (${ASCON_ADVIKA_CONFIG_ID}) was not found in project_configurations.`,
        remediation: 'Confirm Preview branch seed/snapshot matches Production baseline.',
      });
    } else if (asconRow.bedroom_count !== null) {
      riskMatrix.push({
        code: 'ASCON_ADVIKA_EXCEPTION_MODIFIED',
        area: 'Data Exception Check',
        severity: 'HIGH',
        summary: `Ascon Advika configuration (${ASCON_ADVIKA_CONFIG_ID}) has bedroom_count=${asconRow.bedroom_count} instead of preserved NULL.`,
        remediation: 'Verify why the retained NULL exception changed before running 0014.',
      });
    } else {
      riskMatrix.push({
        code: 'ASCON_ADVIKA_NULL_RETAINED',
        area: 'Migration 0014 Data',
        severity: 'LOW',
        summary: 'Ascon Advika / 3 BHK - 1430 retains NULL bedroom_count as expected and is safe under 0014 CHECK constraint.',
        remediation: 'No action required; retain NULL without converting to STUDIO.',
      });
    }

    const migrationLedger: MigrationDiagnosticReport['migrationLedger'] = {
      trackingTableExists: preflight.ledger.trackingTableExists,
      recordedCount: preflight.ledger.recordedCount,
      journalCount: migrations.length,
      duplicateIds,
      duplicateTimestamps: preflight.ledger.duplicateTimestamps,
      missingMigrations: preflight.ledger.pendingTags,
      unexpectedMigrations,
      hashMismatches: preflight.ledger.checksumMismatches,
      orderingInconsistencies: preflight.ledger.outOfOrderTags,
      rows: ledgerRows,
    };

    const verdict = computeDiagnosticVerdict({
      ledger: migrationLedger,
      riskMatrix,
      reconciliation,
      invalidBhk: Number(bhkCounts.invalid_bhk),
    });

    const typologyConflicts: MigrationDiagnosticReport['dataIntegrity']['typologyConflicts'] =
      legacyReviewCandidatesRes.rows.map((r) => ({
        configId: r.config_id,
        projectSlug: r.project_slug,
        lifecycleStatus: r.lifecycle_status,
        projectPropertyType: r.property_type,
        configurationName: r.config_name,
        bedroomCount: r.bedroom_count,
        reason:
          r.bedroom_count === null
            ? 'NULL bedroom_count (preserved exception or manual review)'
            : 'Legacy configuration name contains fractional BHK or typology keyword (retained untouched by 0014)',
      }));

    // 9. Build Migration 0015 Read-Only Preflight summary
    const m0015JournalEntry = migrations.find((m) => m.idx === 15) ?? null;
    const m0015InLedger = Boolean(
      m0015JournalEntry && ledgerByWhen.has(m0015JournalEntry.when)
    );
    const missingPriorMigrations = ledgerRows
      .filter((r) => r.idx < 15 && r.status !== 'APPLIED_MATCH')
      .map((r) => r.migration);

    const m0015RelMap = new Map(m0015RelRes.rows.map((r) => [r.relname, r.relkind]));
    const m0015Tables = m0015TableNames.map((tableName) => {
      const existsInPgTables = presentTables.has(tableName);
      const relationKind = m0015RelMap.get(tableName) ?? null;
      const columns = m0015ColsRes.rows
        .filter((c) => c.table_name === tableName)
        .map((c) => ({
          columnName: c.column_name,
          dataType: c.data_type,
          udtName: c.udt_name,
          isNullable: c.is_nullable,
          columnDefault: c.column_default,
          numericPrecision: c.numeric_precision,
          numericScale: c.numeric_scale,
        }));
      const constraints = m0015ConsRes.rows
        .filter((c) => c.table_name === tableName)
        .map((c) => ({
          constraintName: c.constraint_name,
          constraintType: c.contype,
          deleteRule: c.confdeltype ? mapPgDeleteRuleLabel(c.confdeltype) : null,
          definition: c.definition,
        }));
      const indexes = m0015IdxRes.rows
        .filter((i) => i.tablename === tableName)
        .map((i) => ({
          indexName: i.indexname,
          isUnique: i.indisunique,
          isValid: i.indisvalid,
          isReady: i.indisready,
          definition: i.indexdef,
        }));
      return {
        tableName,
        existsInPgTables,
        relationKind,
        columns,
        constraints,
        indexes,
      };
    });

    const parentSpecs: Array<{ tableName: string; columnName: 'id'; expectedDataType: 'text' | 'uuid' }> = [
      { tableName: 'visitors', columnName: 'id', expectedDataType: 'text' },
      { tableName: 'visitor_sessions', columnName: 'id', expectedDataType: 'text' },
      { tableName: 'customers', columnName: 'id', expectedDataType: 'text' },
      { tableName: 'locations', columnName: 'id', expectedDataType: 'uuid' },
      { tableName: 'staff_users', columnName: 'id', expectedDataType: 'text' },
    ];
    const m0015ParentColMap = new Map(
      m0015ParentColsRes.rows.map((r) => [`${r.table_name}.${r.column_name}`, r])
    );
    const parentReferences = parentSpecs.map((spec) => {
      const tableExists = presentTables.has(spec.tableName);
      const col = m0015ParentColMap.get(`${spec.tableName}.${spec.columnName}`);
      const pkMatch = m0015ParentPkRes.rows.some(
        (r) =>
          r.table_name === spec.tableName &&
          /\(\s*id\s*\)/i.test(r.definition)
      );
      const actualDataType = col?.data_type ?? null;
      const actualUdtName = col?.udt_name ?? null;
      return {
        tableName: spec.tableName,
        columnName: spec.columnName,
        tableExists,
        columnExists: Boolean(col),
        actualDataType,
        actualUdtName,
        expectedDataType: spec.expectedDataType,
        typeMatches: actualDataType === spec.expectedDataType || actualUdtName === spec.expectedDataType,
        hasPrimaryOrUniqueConstraint: pkMatch,
      };
    });

    const collidingIndexNames = m0015IdxRes.rows
      .map((i) => i.indexname)
      .filter((name) => (m0015IndexNames as readonly string[]).includes(name));
    const collidingConstraintNames = m0015ConsRes.rows
      .map((c) => c.constraint_name)
      .filter((name) => (m0015ConstraintNames as readonly string[]).includes(name));
    const existingTablesOrRelations = m0015RelRes.rows.map((r) => `${r.relname} (relkind=${r.relkind})`);

    const m0015Blockers: string[] = [];
    const m0015Warnings: string[] = [];
    if (missingPriorMigrations.length > 0) {
      m0015Blockers.push(
        `Prior migrations not in APPLIED_MATCH state: ${missingPriorMigrations.join(', ')}`
      );
    }
    for (const parent of parentReferences) {
      if (!parent.tableExists || !parent.columnExists || !parent.typeMatches || !parent.hasPrimaryOrUniqueConstraint) {
        m0015Blockers.push(
          `FK target ${parent.tableName}(${parent.columnName}) invalid or missing (exists=${parent.tableExists}, type=${parent.actualDataType ?? 'MISSING'}, expected=${parent.expectedDataType}, pkOrUnique=${parent.hasPrimaryOrUniqueConstraint}).`
        );
      }
    }
    if (existingTablesOrRelations.length > 0) {
      m0015Warnings.push(
        `Target relation(s) already exist in public schema: ${existingTablesOrRelations.join(', ')}.`
      );
    }
    if (collidingIndexNames.length > 0) {
      m0015Warnings.push(
        `Migration 0015 index name(s) already exist in public schema: ${collidingIndexNames.join(', ')}.`
      );
    }
    if (collidingConstraintNames.length > 0) {
      m0015Warnings.push(
        `Migration 0015 constraint name(s) already exist in public schema: ${collidingConstraintNames.join(', ')}.`
      );
    }

    return {
      summary: {
        target: 'Neon Preview (test_DB)',
        targetVerification: 'VERIFIED_PREVIEW',
        databaseConnectionStatus: 'CONNECTED_READ_ONLY',
        productionIsolation: 'ISOLATED_PREVIEW_VERIFIED',
        diagnosticTimestamp: new Date().toISOString(),
      },
      targetIdentity: {
        runtimeClassification: safety.runtimeClassification,
        previewTargetVerified: true,
        envSource: 'PREVIEW_DATABASE_URL',
        databaseName: identityRow.database_name,
        postgresVersion: identityRow.postgres_version,
        serverTimestamp: identityRow.server_timestamp,
        productionIsolationStatus: 'ISOLATED_PREVIEW_VERIFIED',
        guards: {
          aiStudioRuntimeDetected: safety.aiStudioRuntimeDetected,
          previewConnectionOnly: true,
          productionComputeRejected: safety.productionComputeRejected,
          productionRuntimeRejected: safety.productionRuntimeRejected,
          ambiguousTargetRejected: safety.ambiguousTargetRejected,
          fallbackToDatabaseUrlDisabled: true,
        },
      },
      migrationLedger,
      reconciliation,
      migration0013IndexDetail,
      dataIntegrity: {
        totalConfigurations: Number(bhkCounts.total_configs),
        nullBhk: Number(bhkCounts.null_bhk),
        negativeBhk: Number(bhkCounts.negative_bhk),
        zeroBhk: Number(bhkCounts.zero_bhk),
        integerBhk: Number(bhkCounts.integer_bhk),
        fractionalBhk: Number(bhkCounts.fractional_half_step_bhk),
        invalidBhk: Number(bhkCounts.invalid_bhk),
        typologyColumnPresent: Boolean(typologyColMeta),
        typologyNullable: typologyColMeta?.is_nullable ?? null,
        typologyDefault: typologyColMeta?.column_default ?? null,
        typologyCheckConstraintPresent: !preflight.schemaAudit.missingPhase3Checks.includes(
          'chk_project_configurations_typology'
        ),
        bedroomCheckConstraintPresent: !preflight.schemaAudit.missingPhase3Checks.includes(
          'chk_project_configurations_bedroom_count_half_step'
        ),
        typologyBhkIndexPresent: Boolean(indexMap.get('idx_project_configurations_typology_bhk')),
        orphanedConfigurationCount,
        typologyConflicts,
        backfillReadiness: backfillReadinessRes.rows.map((r) => ({
          lifecycleStatus: r.lifecycle_status,
          projectPropertyType: r.property_type,
          projectedTypology: mapPropertyTypeToTypology(r.property_type),
          configCount: Number(r.config_count),
        })),
        exceptionRecords: [
          {
            found: Boolean(asconRow),
            projectId: asconRow?.project_id ?? ASCON_ADVIKA_PROJECT_ID,
            projectName: asconRow?.project_name ?? 'Ascon Advika',
            configurationId: asconRow?.config_id ?? ASCON_ADVIKA_CONFIG_ID,
            configurationName: asconRow?.config_name ?? '3 BHK - 1430',
            bedroomCount: asconRow?.bedroom_count ?? null,
            typology: asconRow?.typology ?? null,
            preservedAsNull: Boolean(asconRow && asconRow.bedroom_count === null),
            expectedTreatment: 'RETAIN_NULL_BEDROOM_COUNT',
          },
        ],
      },
      migration0015Preflight: {
        migrationTag: '0015_visitor_location_intelligence',
        idx: 15,
        when: m0015JournalEntry?.when ?? 1799000000000,
        journalHash: m0015JournalEntry?.hash ?? null,
        inLedger: m0015InLedger,
        priorMigrationsApplied: missingPriorMigrations.length === 0,
        missingPriorMigrations,
        isAdditive: true,
        tables: m0015Tables,
        parentReferences,
        collidingObjects: {
          existingTablesOrRelations,
          existingIndexes: collidingIndexNames,
          existingConstraints: collidingConstraintNames,
        },
        safeToApplyToPreview:
          m0015Blockers.length === 0 &&
          !m0015InLedger &&
          existingTablesOrRelations.length === 0 &&
          collidingIndexNames.length === 0 &&
          collidingConstraintNames.length === 0 &&
          !preflight.ledger.checksumMismatches.length,
        blockers: m0015Blockers,
        warnings: m0015Warnings,
      },
      migration0016Preflight: (() => {
        const m0016JournalEntry = migrations.find((m) => m.idx === 16) ?? null;
        const m0016InLedger = Boolean(
          m0016JournalEntry && ledgerByWhen.has(m0016JournalEntry.when)
        );
        const m0016MissingPrior = ledgerRows
          .filter((r) => r.idx < 16 && r.status !== 'APPLIED_MATCH')
          .map((r) => r.migration);

        const m0016ParentSpecs: Array<{
          tableName: string;
          columnName: 'id';
          expectedDataType: 'text' | 'uuid';
        }> = [
          { tableName: 'customers', columnName: 'id', expectedDataType: 'text' },
          { tableName: 'visitors', columnName: 'id', expectedDataType: 'text' },
          { tableName: 'enquiries', columnName: 'id', expectedDataType: 'text' },
          { tableName: 'projects', columnName: 'id', expectedDataType: 'uuid' },
          { tableName: 'resale_listings', columnName: 'id', expectedDataType: 'text' },
          { tableName: 'rental_listings', columnName: 'id', expectedDataType: 'text' },
          { tableName: 'project_configurations', columnName: 'id', expectedDataType: 'uuid' },
          { tableName: 'locations', columnName: 'id', expectedDataType: 'uuid' },
        ];
        const m0016ParentColMap = new Map(
          m0016ParentColsRes.rows.map((r) => [`${r.table_name}.${r.column_name}`, r])
        );
        const m0016Parents = m0016ParentSpecs.map((spec) => {
          const tableExists = presentTables.has(spec.tableName);
          const col = m0016ParentColMap.get(`${spec.tableName}.${spec.columnName}`);
          const pkMatch = m0016ParentPkRes.rows.some(
            (r) => r.table_name === spec.tableName && /\(\s*id\s*\)/i.test(r.definition)
          );
          const actualDataType = col?.data_type ?? null;
          const actualUdtName = col?.udt_name ?? null;
          return {
            tableName: spec.tableName,
            columnName: spec.columnName,
            tableExists,
            columnExists: Boolean(col),
            actualDataType,
            actualUdtName,
            expectedDataType: spec.expectedDataType,
            typeMatches:
              actualDataType === spec.expectedDataType || actualUdtName === spec.expectedDataType,
            hasPrimaryOrUniqueConstraint: pkMatch,
          };
        });

        const projectConfigCompositeUniqueVerified = m0016ParentPkRes.rows.some(
          (r) =>
            r.table_name === 'project_configurations' &&
            /\(\s*project_id\s*,\s*id\s*\)/i.test(r.definition)
        );

        const existing0016Tables = m0016RelRes.rows.map((r) => `${r.relname} (relkind=${r.relkind})`);
        const existing0016Indexes = m0016IdxRes.rows
          .map((i) => i.indexname)
          .filter((name) => (m0016IndexNames as readonly string[]).includes(name));
        const existing0016Constraints = m0016ConsRes.rows
          .map((c) => c.constraint_name)
          .filter((name) => (m0016ConstraintNames as readonly string[]).includes(name));

        const m0016Blockers: string[] = [];
        const m0016Warnings: string[] = [];
        if (!m0016JournalEntry) {
          m0016Blockers.push('Migration 0016 entry not found in drizzle/meta/_journal.json.');
        }
        if (m0016MissingPrior.length > 0) {
          m0016Blockers.push(
            `Prior migrations not in APPLIED_MATCH state: ${m0016MissingPrior.join(', ')}`
          );
        }
        for (const parent of m0016Parents) {
          if (
            !parent.tableExists ||
            !parent.columnExists ||
            !parent.typeMatches ||
            !parent.hasPrimaryOrUniqueConstraint
          ) {
            m0016Blockers.push(
              `FK target ${parent.tableName}(${parent.columnName}) invalid or missing (exists=${parent.tableExists}, type=${parent.actualDataType ?? 'MISSING'}, expected=${parent.expectedDataType}, pkOrUnique=${parent.hasPrimaryOrUniqueConstraint}).`
            );
          }
        }
        if (!projectConfigCompositeUniqueVerified) {
          m0016Blockers.push(
            'Composite UNIQUE constraint on project_configurations(project_id, id) is missing; required by fk_customer_interests_project_config.'
          );
        }
        if (existing0016Tables.length > 0) {
          m0016Warnings.push(
            `Target relation(s) already exist in public schema: ${existing0016Tables.join(', ')}.`
          );
        }
        if (existing0016Indexes.length > 0) {
          m0016Warnings.push(
            `Migration 0016 index name(s) already exist in public schema: ${existing0016Indexes.join(', ')}.`
          );
        }
        if (existing0016Constraints.length > 0) {
          m0016Warnings.push(
            `Migration 0016 constraint name(s) already exist in public schema: ${existing0016Constraints.join(', ')}.`
          );
        }

        return {
          migrationTag: '0016_customer_interests_and_perf_indexes' as const,
          idx: 16 as const,
          when: m0016JournalEntry?.when ?? 1799500000000,
          journalHash: m0016JournalEntry?.hash ?? null,
          inLedger: m0016InLedger,
          priorMigrationsApplied: m0016MissingPrior.length === 0,
          missingPriorMigrations: m0016MissingPrior,
          isAdditive: true as const,
          tableExistsInPgTables: presentTables.has('customer_interests'),
          relationKind: m0016RelRes.rows[0]?.relkind ?? null,
          parentReferences: m0016Parents,
          projectConfigCompositeUniqueVerified,
          collidingObjects: {
            existingTablesOrRelations: existing0016Tables,
            existingIndexes: existing0016Indexes,
            existingConstraints: existing0016Constraints,
          },
          safeToApplyToPreview:
            m0016Blockers.length === 0 &&
            !m0016InLedger &&
            existing0016Tables.length === 0 &&
            existing0016Indexes.length === 0 &&
            existing0016Constraints.length === 0 &&
            !preflight.ledger.checksumMismatches.length,
          blockers: m0016Blockers,
          warnings: m0016Warnings,
        };
      })(),
      securityAudit: {
        authenticationVerified: Boolean(options.securityContext?.authenticationVerified ?? true),
        superAdminVerified: Boolean(options.securityContext?.superAdminVerified ?? true),
        previewVerified: true,
        productionRejected: true,
        readOnlyTransactionVerified: readOnlyVerified,
        rollbackVerified,
      },
      riskMatrix,
      verdict,
      verificationEvidence: {
        sourceVerified: [
          'drizzle/meta/_journal.json (0000..0014)',
          'drizzle/0008..0014.sql checksums and static DDL definitions',
          'src/db/client.ts & scripts/lib/migration-safety.ts isolation policy',
        ],
        offlineVerified: [
          'Journal continuity and SHA-256 verification',
          'Fail-closed Production & ambiguous target rejection',
        ],
        liveDatabaseVerified: [
          'BEGIN TRANSACTION READ ONLY + SHOW transaction_read_only = on + ROLLBACK',
          'drizzle.__drizzle_migrations live ledger rows',
          'Live pg_tables, pg_constraint (confdeltype), pg_trigger, pg_proc, pg_indexes, pg_index',
          'Live project_configurations BHK integrity & Ascon Advika exception row',
        ],
      },
    };
  } finally {
    if (inTransaction) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    if (shouldRelease && client.release) {
      client.release();
    }
  }
}
