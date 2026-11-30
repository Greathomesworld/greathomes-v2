import crypto from 'node:crypto';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { getPgPool } from '@/src/db/client';
import {
  loadAndValidateJournal,
  redactSecretsInText,
  type EnvMap,
  type LoadedMigration,
} from '@/scripts/lib/migration-safety';
import {
  DiagnosticTargetBlockedError,
  verifyPreviewDiagnosticTarget,
  type DiagnosticQueryableClient,
  type DiagnosticRiskItem,
  type DiagnosticRiskSeverity,
  type DiagnosticTargetSafetyResult,
} from './migrationDiagnosticService';

export type ObjectReconciliationVerdict =
  | 'EXACT_MATCH'
  | 'EQUIVALENT'
  | 'PARTIAL'
  | 'DIVERGENT'
  | 'MISSING'
  | 'NOT_VERIFIABLE';

export type MigrationReconciliationVerdict =
  | 'SAFE_TO_RECORD'
  | 'SAFE_TO_APPLY'
  | 'REQUIRES_REPAIR'
  | 'REQUIRES_MANUAL_REVIEW'
  | 'BLOCKED';

export type ReconciledObjectKind =
  | 'table'
  | 'column'
  | 'constraint'
  | 'index'
  | 'function'
  | 'trigger'
  | 'extension'
  | 'rls'
  | 'legacy_absent';

export const RECONCILED_MIGRATIONS = [
  { idx: 8, tag: '0008_customer_phone_change_security' },
  { idx: 9, tag: '0009_submission_media_assets' },
  { idx: 10, tag: '0010_pp10b_enquiry_idempotency_and_rate_limits' },
  { idx: 11, tag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment' },
  { idx: 12, tag: '0012_post_property_phase1_full_parity' },
] as const;

export const INVESTIGATED_TABLES = [
  'customers',
  'customer_otp_challenges',
  'media_assets',
  'enquiries',
  'rate_limit_buckets',
  'site_visits',
  'staff_users',
  'projects',
  'project_media',
  'project_considerations',
  'location_market_snapshots',
  'market_events',
  'data_quality_issues',
  'editorial_articles',
  'customer_preferences',
  'notifications',
  'customer_partner_profiles',
  'customer_partner_audit_history',
  'resale_listings',
  'rental_listings',
  'property_submissions',
  'property_submission_reviews',
  'partner_attestations',
  'property_submission_duplicate_flags',
  'property_submission_change_requests',
] as const;

export class ReconciliationInProgressError extends Error {
  readonly code = 'RECONCILIATION_IN_PROGRESS' as const;
  readonly statusCode = 409;

  constructor(message = 'A read-only migration reconciliation run is already in progress. Please retry in a moment.') {
    super(message);
    this.name = 'ReconciliationInProgressError';
  }
}

export interface ReconciledObjectDetail {
  id: string;
  migrationIdx: number;
  migrationTag: string;
  objectName: string;
  tableName?: string;
  kind: ReconciledObjectKind;
  verdict: ObjectReconciliationVerdict;
  expectedSummary: string;
  liveSummary: string;
  differences: string[];
  manualReviewReason?: string;
  createIfNotExistsBypassRisk?: boolean;
  metadata?: Record<string, unknown>;
}

export interface DataIntegrityFinding {
  id: string;
  migrationIdx: number;
  checkName: string;
  tableName: string;
  conflictCount: number;
  status: 'CLEAN' | 'CONFLICT' | 'SKIPPED_TABLE_MISSING';
  severity: DiagnosticRiskSeverity;
  summary: string;
  sampleIdentifiers: string[];
}

export interface MigrationReconciliationDetail {
  idx: number;
  tag: string;
  inLedger: boolean;
  ledgerHashMatch: boolean | null;
  verdict: MigrationReconciliationVerdict;
  objectCounts: Record<ObjectReconciliationVerdict, number>;
  totalObjects: number;
  objects: ReconciledObjectDetail[];
  dataIntegrityFindings: DataIntegrityFinding[];
  blockers: string[];
  warnings: string[];
  silentSkipRisks: string[];
  recommendedAction: string;
}

export interface Migration0009Investigation {
  existingObjects: string[];
  missingObjects: string[];
  mediaAssetsTableExists: boolean;
  customerIdColumnVerdict: ObjectReconciliationVerdict;
  customerIdFkVerdict: ObjectReconciliationVerdict;
  customerIdFkActualDeleteRule: string | null;
  customerIdFkExpectedDeleteRule: 'SET NULL';
  idxCustomerVerdict: ObjectReconciliationVerdict;
  idxEntitySortVerdict: ObjectReconciliationVerdict;
  orphanedMediaCustomerCount: number;
  orphanedSampleIds: string[];
  canCompleteSafely: boolean;
  summary: string;
}

export interface Migration0011Investigation {
  siteVisitsTableExists: boolean;
  uqEnquiriesIdempotencyVerdict: ObjectReconciliationVerdict;
  legacyDuplicateIndexAbsent: boolean;
  uqSiteVisitsActiveSlotVerdict: ObjectReconciliationVerdict;
  variantIndexNamesFound: string[];
  expectedPredicate: string;
  actualPredicate: string | null;
  duplicateActiveSlotGroupCount: number;
  duplicateActiveSlotExtraRows: number;
  cancelledVisitCount: number;
  duplicateSlotSamples: Array<{
    maskedEnquiryId: string;
    preferredDate: string;
    preferredTimeWindow: string;
    visitType: string;
    activeCount: number;
  }>;
  summary: string;
}

export interface Migration0012Investigation {
  whyConflictReported: string[];
  nonRestrictExistingFks: Array<{
    table: string;
    constraintName: string;
    actualDeleteRule: string;
    expectedDeleteRule: string;
    createIfNotExistsWouldSkip: boolean;
  }>;
  missingOrDisabledTriggers: Array<{
    table: string;
    triggerName: string;
    present: boolean;
    enabledState: string | null;
  }>;
  functionAudits: Array<{
    functionName: string;
    present: boolean;
    verdict: ObjectReconciliationVerdict;
    volatility: string | null;
    securityDefiner: boolean | null;
    searchPath: string | null;
    reason: string;
  }>;
  spatialIndexesStatus: Array<{
    indexName: string;
    present: boolean;
    verdict: ObjectReconciliationVerdict;
    method: string | null;
    isValid: boolean;
  }>;
  rlsSummary: Array<{
    tableName: string;
    rlsEnabled: boolean;
    rlsForced: boolean;
    policyCount: number;
    policies: Array<{ policyname: string; permissive: string; cmd: string }>;
    grants: string[];
  }>;
  silentSkipObjects: string[];
  dataConflicts: string[];
}

export interface RecoveryStep {
  order: number;
  migrationIdx: number;
  migrationTag: string;
  verdict: MigrationReconciliationVerdict;
  action: string;
  prerequisites: string[];
  notes: string;
}

export interface MigrationReconciliationReport {
  summary: {
    target: 'Neon Preview (test_DB)';
    targetVerification: 'VERIFIED_PREVIEW' | 'BLOCKED';
    databaseConnectionStatus: 'CONNECTED_READ_ONLY';
    productionIsolation: 'ISOLATED_PREVIEW_VERIFIED';
    overallVerdict: MigrationReconciliationVerdict;
    reconciledAt: string;
  };
  targetIdentity: {
    runtimeClassification: string;
    envSource: 'PREVIEW_DATABASE_URL';
    databaseName: string;
    postgresVersion: string;
    serverTimestamp: string;
    guards: DiagnosticTargetSafetyResult & {
      readOnlyTransactionVerified: boolean;
      rollbackVerified: boolean;
      productionEndpointBlocked: true;
      databaseUrlFallbackDisabled: true;
    };
  };
  ledgerSummary: {
    trackingTableExists: boolean;
    recordedCount: number;
    journalCount: number;
    appliedRange: string;
    pendingTags: string[];
  };
  migrations: MigrationReconciliationDetail[];
  specialInvestigations: {
    migration0009: Migration0009Investigation;
    migration0011: Migration0011Investigation;
    migration0012: Migration0012Investigation;
  };
  riskMatrix: DiagnosticRiskItem[];
  recommendedRecoveryOrder: RecoveryStep[];
  capabilitiesAndLimits: {
    canVerify: string[];
    cannotVerifyWithoutManualReview: string[];
  };
}

export interface RunReconciliationOptions {
  env?: EnvMap;
  drizzleDir?: string;
  clientOverride?: DiagnosticQueryableClient;
  actor?: { staffId: string; role: string };
}

export interface CatalogTableRow {
  tablename: string;
  rowsecurity: boolean;
  forcerowsecurity: boolean;
}

export interface CatalogColumnRow {
  table_name: string;
  column_name: string;
  ordinal_position: number;
  data_type: string;
  udt_name: string;
  character_maximum_length: number | null;
  numeric_precision: number | null;
  numeric_scale: number | null;
  is_nullable: string;
  column_default: string | null;
  is_identity: string;
  identity_generation: string | null;
  is_generated: string;
  collation_name?: string | null;
}

export interface CatalogConstraintRow {
  table_name: string;
  constraint_name: string;
  contype: string;
  confdeltype: string | null;
  confupdtype: string | null;
  condeferrable: boolean;
  condeferred: boolean;
  convalidated: boolean;
  ref_table: string | null;
  columns: string[];
  ref_columns: string[];
  definition: string;
}

export interface CatalogIndexColumnRow {
  ord: number;
  column_name: string;
  is_desc: boolean;
  nulls_first: boolean;
  is_included: boolean;
}

export interface CatalogIndexRow {
  table_name: string;
  index_name: string;
  amname: string;
  indisunique: boolean;
  indisvalid: boolean;
  indisready: boolean;
  indislive: boolean;
  indnkeyatts: number;
  indnatts: number;
  indexdef: string;
  predicate: string | null;
  expressions: string | null;
  columns: CatalogIndexColumnRow[];
}

export interface CatalogFunctionRow {
  proname: string;
  signature: string;
  return_type: string;
  volatility: string;
  security_definer: boolean;
  config: string[] | null;
  definition: string;
}

export interface CatalogTriggerRow {
  table_name: string;
  trigger_name: string;
  tgenabled: string;
  tgtype: number;
  function_name: string;
  definition: string;
}

export interface CatalogPolicyRow {
  tablename: string;
  policyname: string;
  permissive: string;
  cmd: string;
  roles?: string[] | null;
  qual?: string | null;
  with_check?: string | null;
}

export interface CatalogGrantRow {
  table_name: string;
  grantee: string;
  privilege_type: string;
}

let activeLiveReconciliation = false;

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

function normalizeSqlWhitespace(sql: string): string {
  return sql
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim()
    .toLowerCase();
}

function normalizeTypeName(col: CatalogColumnRow): string {
  const dt = col.data_type.toLowerCase();
  if (dt === 'timestamp with time zone') return 'timestamptz';
  if (dt === 'timestamp without time zone') return 'timestamp';
  if (dt === 'character varying') {
    return col.character_maximum_length ? `varchar(${col.character_maximum_length})` : 'varchar';
  }
  if (dt === 'numeric') {
    return col.numeric_precision != null && col.numeric_scale != null
      ? `numeric(${col.numeric_precision},${col.numeric_scale})`
      : 'numeric';
  }
  return dt;
}

function normalizeDefaultExpr(expr: string | null): string | null {
  if (!expr) return null;
  return expr
    .trim()
    .replace(/::text\b/gi, '')
    .replace(/::integer\b/gi, '')
    .replace(/::boolean\b/gi, '')
    .replace(/CURRENT_TIMESTAMP/gi, 'now()')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function maskSafeId(id: string): string {
  if (!id) return 'unknown';
  const digest = crypto.createHash('sha256').update(id).digest('hex').slice(0, 8);
  return `${id.slice(0, 6)}…#${digest}`;
}

function parseTriggerEventsFromTgType(tgtype: number): {
  level: 'ROW' | 'STATEMENT';
  timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF';
  events: string[];
} {
  const level = (tgtype & 1) === 1 ? 'ROW' : 'STATEMENT';
  const timing = (tgtype & 2) === 2 ? 'BEFORE' : (tgtype & 64) === 64 ? 'INSTEAD OF' : 'AFTER';
  const events: string[] = [];
  if ((tgtype & 4) === 4) events.push('INSERT');
  if ((tgtype & 16) === 16) events.push('UPDATE');
  if ((tgtype & 8) === 8) events.push('DELETE');
  if ((tgtype & 32) === 32) events.push('TRUNCATE');
  return { level, timing, events };
}

interface ExpectedColumnSpec {
  name: string;
  type: string;
  nullable: boolean;
  defaultExpr?: string | null;
  primaryKey?: boolean;
  identity?: boolean;
  generated?: boolean;
  collation?: string | null;
}

interface ExpectedFkSpec {
  table: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: 'RESTRICT' | 'CASCADE' | 'SET NULL' | 'NO ACTION';
  onUpdate?: 'NO ACTION' | 'RESTRICT' | 'CASCADE';
  preferredName?: string;
  deferrable?: boolean;
  initiallyDeferred?: boolean;
}

interface ExpectedIndexSpec {
  name: string;
  table: string;
  unique: boolean;
  method: 'btree' | 'gist';
  columns: Array<{ name: string; desc?: boolean; nullsFirst?: boolean }>;
  include?: string[];
  predicateIncludes?: string[];
  expressionOnly?: boolean;
  expressionTokens?: string[];
}

interface ExpectedTriggerSpec {
  name: string;
  table: string;
  timing: 'BEFORE';
  level: 'ROW' | 'STATEMENT';
  events: string[];
  functionName: string;
}

interface ExpectedFunctionSpec {
  name: string;
  signatureArgs?: string;
  returnType: string;
  volatility: 'VOLATILE';
  securityDefiner: false;
  expectedSearchPath?: string | null;
  expectedBodyTokens: string[];
}

export function classifyColumnAgainstSpec(
  col: CatalogColumnRow | undefined,
  spec: ExpectedColumnSpec
): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  if (!col) {
    return {
      verdict: 'MISSING',
      differences: [`Column ${spec.name} does not exist.`],
      liveSummary: 'MISSING',
    };
  }

  const liveType = normalizeTypeName(col);
  const expectedType = spec.type.toLowerCase();
  const liveNullable = col.is_nullable === 'YES';
  const liveDefault = normalizeDefaultExpr(col.column_default);
  const expectedDefault =
    spec.defaultExpr === undefined ? undefined : normalizeDefaultExpr(spec.defaultExpr);

  const differences: string[] = [];
  let nonMaterialOnly = false;

  if (liveType !== expectedType) {
    differences.push(`Data type is "${liveType}", expected "${expectedType}".`);
  }
  if (liveNullable !== spec.nullable) {
    differences.push(
      `Nullable is ${liveNullable ? 'YES' : 'NO'}, expected ${spec.nullable ? 'YES' : 'NO'}.`
    );
  }
  if (expectedDefault !== undefined) {
    if (liveDefault !== expectedDefault) {
      if (
        expectedDefault === 'gen_random_uuid()' &&
        liveDefault &&
        liveDefault.includes('uuid_generate_v4')
      ) {
        nonMaterialOnly = true;
      } else {
        differences.push(
          `Default is "${col.column_default ?? 'NONE'}", expected "${spec.defaultExpr ?? 'NONE'}".`
        );
      }
    }
  }
  const liveIsIdentity = col.is_identity?.toUpperCase() === 'YES';
  if (spec.identity !== undefined && liveIsIdentity !== spec.identity) {
    differences.push(`Identity status is ${liveIsIdentity ? 'YES' : 'NO'}, expected ${spec.identity ? 'YES' : 'NO'}.`);
  }
  const liveIsGenerated = col.is_generated?.toUpperCase() === 'ALWAYS';
  if (spec.generated !== undefined) {
    if (liveIsGenerated !== spec.generated) {
      differences.push(`Generated status is ${col.is_generated}, expected ${spec.generated ? 'ALWAYS' : 'NEVER'}.`);
    }
  } else if (liveIsGenerated) {
    differences.push('Column is GENERATED ALWAYS unexpectedly.');
  }
  if (spec.collation !== undefined && col.collation_name !== undefined && col.collation_name !== spec.collation) {
    differences.push(`Collation is "${col.collation_name ?? 'default'}", expected "${spec.collation ?? 'default'}".`);
  }

  const liveSummary = `${liveType} ${liveNullable ? 'NULL' : 'NOT NULL'}${col.column_default ? ` DEFAULT ${col.column_default}` : ''}`;

  if (differences.length > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary };
  }
  return {
    verdict: nonMaterialOnly ? 'EQUIVALENT' : 'EXACT_MATCH',
    differences: [],
    liveSummary,
  };
}

export function classifyForeignKeyAgainstSpec(
  constraints: CatalogConstraintRow[],
  spec: ExpectedFkSpec
): {
  verdict: ObjectReconciliationVerdict;
  differences: string[];
  liveSummary: string;
  matched?: CatalogConstraintRow;
  allColumnFks: CatalogConstraintRow[];
} {
  // Inspect ALL foreign keys attached to the source columns (even if pointing to a divergent table/column)
  const fks = constraints.filter(
    (c) =>
      c.table_name === spec.table &&
      c.contype === 'f' &&
      c.columns.join(',') === spec.columns.join(',')
  );

  if (fks.length === 0) {
    return {
      verdict: 'MISSING',
      differences: [
        `No FK found on ${spec.table}(${spec.columns.join(', ')}) referencing ${spec.refTable}(${spec.refColumns.join(', ')}).`,
      ],
      liveSummary: 'MISSING',
      allColumnFks: [],
    };
  }

  if (fks.length > 1) {
    return {
      verdict: 'NOT_VERIFIABLE',
      differences: [
        `Multiple FK constraints (${fks.map((f) => f.constraint_name).join(', ')}) exist on ${spec.table}(${spec.columns.join(', ')}).`,
      ],
      liveSummary: `${fks.length} FKs present (${fks.map((f) => f.constraint_name).join(', ')})`,
      allColumnFks: fks,
    };
  }

  const fk = fks[0];
  const actualDelete = mapPgActionCode(fk.confdeltype);
  const actualUpdate = mapPgActionCode(fk.confupdtype);
  const expectedUpdate = spec.onUpdate ?? 'NO ACTION';
  const expectedDeferrable = spec.deferrable ?? false;
  const expectedDeferred = spec.initiallyDeferred ?? false;

  const differences: string[] = [];
  if (fk.ref_table !== spec.refTable || fk.ref_columns.join(',') !== spec.refColumns.join(',')) {
    differences.push(
      `References ${fk.ref_table ?? 'UNKNOWN'}(${fk.ref_columns.join(', ')}), expected ${spec.refTable}(${spec.refColumns.join(', ')}).`
    );
  }
  if (actualDelete !== spec.onDelete) {
    differences.push(`ON DELETE is ${actualDelete}, expected ${spec.onDelete}.`);
  }
  if (actualUpdate !== expectedUpdate) {
    differences.push(`ON UPDATE is ${actualUpdate}, expected ${expectedUpdate}.`);
  }
  if (fk.condeferrable !== expectedDeferrable) {
    differences.push(`DEFERRABLE is ${fk.condeferrable}, expected ${expectedDeferrable}.`);
  }
  if (fk.condeferred !== expectedDeferred) {
    differences.push(`INITIALLY DEFERRED is ${fk.condeferred}, expected ${expectedDeferred}.`);
  }
  if (!fk.convalidated) {
    differences.push('Foreign key is NOT VALID (convalidated = false).');
  }

  const liveSummary = `${fk.constraint_name}: -> ${fk.ref_table ?? '?'}(${fk.ref_columns.join(',')}) ON DELETE ${actualDelete}, ON UPDATE ${actualUpdate}, deferrable=${fk.condeferrable}, valid=${fk.convalidated}`;
  if (differences.length > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary, matched: fk, allColumnFks: fks };
  }

  const nameMatchesPreferred = !spec.preferredName || fk.constraint_name === spec.preferredName;
  return {
    verdict: nameMatchesPreferred ? 'EXACT_MATCH' : 'EQUIVALENT',
    differences: nameMatchesPreferred
      ? []
      : [`Functional FK match under alternate constraint name "${fk.constraint_name}".`],
    liveSummary,
    matched: fk,
    allColumnFks: fks,
  };
}

export function classifyIndexAgainstSpec(
  idx: CatalogIndexRow | undefined,
  spec: ExpectedIndexSpec
): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  if (!idx) {
    return {
      verdict: 'MISSING',
      differences: [`Index ${spec.name} does not exist on ${spec.table}.`],
      liveSummary: 'MISSING',
    };
  }

  const differences: string[] = [];
  let nonMaterialDiff = false;

  if (!idx.indisvalid || !idx.indisready || idx.indislive === false) {
    differences.push(
      `Index state invalid/not-ready (indisvalid=${idx.indisvalid}, indisready=${idx.indisready}, indislive=${idx.indislive}).`
    );
  }
  if (idx.indisunique !== spec.unique) {
    differences.push(`Unique is ${idx.indisunique}, expected ${spec.unique}.`);
  }
  if (idx.amname.toLowerCase() !== spec.method) {
    differences.push(`Index method is ${idx.amname}, expected ${spec.method}.`);
  }

  if (spec.expressionOnly) {
    const rawExpr = idx.expressions || idx.indexdef;
    if (!rawExpr || !rawExpr.trim()) {
      return {
        verdict: 'NOT_VERIFIABLE',
        differences: ['pg_get_expr/pg_get_indexdef returned empty expression; cannot verify expression index.'],
        liveSummary: idx.indexdef || 'EMPTY_INDEXDEF',
      };
    }
    const normalizedExpr = normalizeSqlWhitespace(rawExpr);
    const missingTokens = (spec.expressionTokens || []).filter(
      (t) => !normalizedExpr.includes(t.toLowerCase())
    );
    if (missingTokens.length > 0 || !spec.expressionTokens || spec.expressionTokens.length === 0) {
      return {
        verdict: 'NOT_VERIFIABLE',
        differences: [
          missingTokens.length > 0
            ? `Expression index normalization incomplete; missing token(s): ${missingTokens.join(', ')}.`
            : 'No expression tokens specified to verify expression equivalence.',
        ],
        liveSummary: idx.indexdef,
      };
    }
    nonMaterialDiff = true; // Expression formatting in pg_get_expr often adds type casts/parens
  } else {
    const keyCols = idx.columns.filter((c) => !c.is_included);
    const actualNames = keyCols.map((c) => c.column_name);
    const expectedNames = spec.columns.map((c) => c.name);
    if (actualNames.join(',') !== expectedNames.join(',')) {
      differences.push(`Indexed columns (${actualNames.join(', ')}) != expected (${expectedNames.join(', ')}).`);
    } else {
      spec.columns.forEach((expCol, i) => {
        const liveCol = keyCols[i];
        if (!liveCol) return;
        const expDesc = Boolean(expCol.desc);
        if (liveCol.is_desc !== expDesc) {
          differences.push(
            `Column ${expCol.name} sort direction is ${liveCol.is_desc ? 'DESC' : 'ASC'}, expected ${expDesc ? 'DESC' : 'ASC'}.`
          );
        }
        if (expCol.nullsFirst !== undefined && liveCol.nulls_first !== expCol.nullsFirst) {
          differences.push(
            `Column ${expCol.name} NULLS order is ${liveCol.nulls_first ? 'FIRST' : 'LAST'}, expected ${expCol.nullsFirst ? 'FIRST' : 'LAST'}.`
          );
        }
      });
    }

    const incCols = idx.columns.filter((c) => c.is_included).map((c) => c.column_name);
    const expInc = spec.include ?? [];
    if (incCols.join(',') !== expInc.join(',')) {
      differences.push(`Included columns (${incCols.join(', ') || 'none'}) != expected (${expInc.join(', ') || 'none'}).`);
    }
  }

  const normalizedPred = normalizeSqlWhitespace(idx.predicate || '');
  if (spec.predicateIncludes && spec.predicateIncludes.length > 0) {
    if (!normalizedPred) {
      differences.push('Expected partial-index WHERE predicate is missing (index is unconditional).');
    } else {
      for (const tok of spec.predicateIncludes) {
        if (!normalizedPred.includes(tok.toLowerCase())) {
          differences.push(`Partial predicate "${idx.predicate}" lacks expected clause "${tok}".`);
        }
      }
      if (differences.length === 0) nonMaterialDiff = true;
    }
  } else if (normalizedPred) {
    differences.push(`Unexpected partial predicate present: "${idx.predicate}".`);
  }

  const liveSummary = idx.indexdef;
  if (differences.length > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary };
  }
  return {
    verdict: nonMaterialDiff ? 'EQUIVALENT' : 'EXACT_MATCH',
    differences: nonMaterialDiff ? ['Normalized PostgreSQL catalog formatting differs non-materially.'] : [],
    liveSummary,
  };
}

export function classifyFunctionAgainstSpec(
  fn: CatalogFunctionRow | undefined,
  spec: ExpectedFunctionSpec
): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  if (!fn) {
    return {
      verdict: 'MISSING',
      differences: [`Function public.${spec.name}() does not exist.`],
      liveSummary: 'MISSING',
    };
  }

  const differences: string[] = [];
  const actualVol = mapPgVolatility(fn.volatility);
  if (fn.return_type.toLowerCase() !== spec.returnType.toLowerCase()) {
    differences.push(`Return type is "${fn.return_type}", expected "${spec.returnType}".`);
  }
  if (actualVol !== spec.volatility) {
    differences.push(`Volatility is ${actualVol}, expected ${spec.volatility}.`);
  }
  if (fn.security_definer !== spec.securityDefiner) {
    differences.push(`SECURITY DEFINER is ${fn.security_definer}, expected ${spec.securityDefiner}.`);
  }
  if (spec.signatureArgs !== undefined && !fn.signature.includes(`(${spec.signatureArgs})`)) {
    differences.push(`Signature is "${fn.signature}", expected args "(${spec.signatureArgs})".`);
  }
  const actualSearchPath = fn.config?.find((c) => c.toLowerCase().startsWith('search_path=')) ?? null;
  if (spec.expectedSearchPath !== undefined && actualSearchPath !== spec.expectedSearchPath) {
    differences.push(`search_path config is "${actualSearchPath ?? 'default'}", expected "${spec.expectedSearchPath ?? 'default'}".`);
  }

  if (differences.length > 0) {
    return {
      verdict: 'DIVERGENT',
      differences,
      liveSummary: `${fn.signature} RETURNS ${fn.return_type} ${actualVol}`,
    };
  }

  if (!fn.definition || !fn.definition.trim()) {
    return {
      verdict: 'NOT_VERIFIABLE',
      differences: ['pg_get_functiondef returned empty definition; cannot prove body equivalence.'],
      liveSummary: `${fn.signature} RETURNS ${fn.return_type}`,
    };
  }

  const normDef = normalizeSqlWhitespace(fn.definition);
  const missingBodyTokens = spec.expectedBodyTokens.filter((t) => !normDef.includes(t.toLowerCase()));
  if (missingBodyTokens.length > 0) {
    return {
      verdict: 'NOT_VERIFIABLE',
      differences: [
        `Function exists but body could not be proven equivalent (missing tokens: ${missingBodyTokens.join(', ')}).`,
      ],
      liveSummary: `${fn.signature} (${actualVol})`,
    };
  }

  return {
    verdict: 'EQUIVALENT',
    differences: fn.config && fn.config.length > 0 ? [`Custom proconfig: ${fn.config.join(', ')}`] : [],
    liveSummary: `${fn.signature} RETURNS ${fn.return_type} ${actualVol}, secdef=${fn.security_definer}`,
  };
}

export function classifyTriggerAgainstSpec(
  trg: CatalogTriggerRow | undefined,
  spec: ExpectedTriggerSpec
): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  if (!trg) {
    return {
      verdict: 'MISSING',
      differences: [`Trigger ${spec.name} on ${spec.table} does not exist.`],
      liveSummary: 'MISSING',
    };
  }

  const parsed = parseTriggerEventsFromTgType(trg.tgtype);
  const differences: string[] = [];

  if (trg.table_name !== spec.table) {
    differences.push(`Attached to table "${trg.table_name}", expected "${spec.table}".`);
  }
  if (parsed.timing !== spec.timing) {
    differences.push(`Timing is ${parsed.timing}, expected ${spec.timing}.`);
  }
  if (parsed.level !== spec.level) {
    differences.push(`Execution level is FOR EACH ${parsed.level}, expected FOR EACH ${spec.level}.`);
  }
  const actualEventsSorted = [...parsed.events].sort().join(',');
  const expectedEventsSorted = [...spec.events].sort().join(',');
  if (actualEventsSorted !== expectedEventsSorted) {
    differences.push(`Events (${parsed.events.join(', ')}) != expected (${spec.events.join(', ')}).`);
  }
  if (trg.function_name !== spec.functionName) {
    differences.push(`Bound to function ${trg.function_name}(), expected ${spec.functionName}().`);
  }
  if (trg.tgenabled === 'D') {
    differences.push('Trigger is DISABLED (tgenabled = D).');
  }

  const liveSummary = `${parsed.timing} ${parsed.events.join(' OR ')} ON ${trg.table_name} FOR EACH ${parsed.level} -> ${trg.function_name}() [enabled=${trg.tgenabled}]`;
  if (differences.length > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary };
  }

  if (!trg.definition || !trg.definition.trim()) {
    return {
      verdict: 'NOT_VERIFIABLE',
      differences: ['pg_get_triggerdef returned empty definition; cannot confirm trigger definition equivalence.'],
      liveSummary,
    };
  }
  const normDef = normalizeSqlWhitespace(trg.definition);
  if (!normDef.includes(spec.functionName.toLowerCase())) {
    return {
      verdict: 'NOT_VERIFIABLE',
      differences: [`Trigger definition "${trg.definition}" could not be matched to ${spec.functionName}().`],
      liveSummary,
    };
  }

  return {
    verdict: 'EXACT_MATCH',
    differences: [],
    liveSummary,
  };
}

export function classifyRlsAndPoliciesAgainstSpec(params: {
  tableName: string;
  tableRow: CatalogTableRow | undefined;
  policies: CatalogPolicyRow[];
  expectedRlsEnabled: boolean;
  expectedRlsForced?: boolean;
  expectedPolicyCount?: number;
}): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  const { tableRow, policies, expectedRlsEnabled, expectedRlsForced = false, expectedPolicyCount } = params;
  if (!tableRow) {
    return {
      verdict: 'MISSING',
      differences: [`Table ${params.tableName} missing; RLS/policy state unavailable.`],
      liveSummary: 'TABLE_MISSING',
    };
  }
  const differences: string[] = [];
  if (Boolean(tableRow.rowsecurity) !== expectedRlsEnabled) {
    differences.push(`RLS rowsecurity is ${tableRow.rowsecurity}, expected ${expectedRlsEnabled}.`);
  }
  if (Boolean(tableRow.forcerowsecurity) !== expectedRlsForced) {
    differences.push(`RLS forcerowsecurity is ${tableRow.forcerowsecurity}, expected ${expectedRlsForced}.`);
  }
  if (expectedPolicyCount !== undefined && policies.length !== expectedPolicyCount) {
    differences.push(`Policy count is ${policies.length}, expected ${expectedPolicyCount}.`);
  }
  const liveSummary = `RLS=${tableRow.rowsecurity ? 'ON' : 'OFF'}, FORCE=${tableRow.forcerowsecurity ? 'YES' : 'NO'}, policies=${policies.length}`;
  if (differences.length > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary };
  }
  return { verdict: 'EXACT_MATCH', differences: [], liveSummary };
}

export function classifyTableAgainstSpec(params: {
  tableName: string;
  tableRow: CatalogTableRow | undefined;
  columns: CatalogColumnRow[];
  constraints: CatalogConstraintRow[];
  expectedColumns: ExpectedColumnSpec[];
  expectedPkColumns?: string[];
  createIfNotExistsBypassRisk?: boolean;
}): { verdict: ObjectReconciliationVerdict; differences: string[]; liveSummary: string } {
  const { tableName, tableRow, columns, constraints, expectedColumns, expectedPkColumns } = params;
  if (!tableRow) {
    return {
      verdict: 'MISSING',
      differences: [`Table public.${tableName} does not exist.`],
      liveSummary: 'MISSING',
    };
  }

  const colMap = new Map(columns.filter((c) => c.table_name === tableName).map((c) => [c.column_name, c]));
  const differences: string[] = [];
  let missingCols = 0;
  let divergentCols = 0;
  let equivCols = 0;

  for (const colSpec of expectedColumns) {
    const res = classifyColumnAgainstSpec(colMap.get(colSpec.name), colSpec);
    if (res.verdict === 'MISSING') {
      missingCols++;
      differences.push(`Missing column ${colSpec.name} (${colSpec.type}).`);
    } else if (res.verdict === 'DIVERGENT') {
      divergentCols++;
      differences.push(`Column ${colSpec.name}: ${res.differences.join(' ')}`);
    } else if (res.verdict === 'EQUIVALENT') {
      equivCols++;
    }
  }

  if (expectedPkColumns && expectedPkColumns.length > 0) {
    const pk = constraints.find((c) => c.table_name === tableName && c.contype === 'p');
    if (!pk) {
      missingCols++;
      differences.push(`Primary key on (${expectedPkColumns.join(', ')}) is missing.`);
    } else if (pk.columns.join(',') !== expectedPkColumns.join(',')) {
      divergentCols++;
      differences.push(`Primary key columns (${pk.columns.join(', ')}) != expected (${expectedPkColumns.join(', ')}).`);
    }
  }

  const liveColCount = colMap.size;
  const liveSummary = `Exists (${liveColCount} cols, RLS=${tableRow.rowsecurity ? 'ON' : 'OFF'})`;

  if (divergentCols > 0) {
    return { verdict: 'DIVERGENT', differences, liveSummary };
  }
  if (missingCols > 0) {
    return { verdict: 'PARTIAL', differences, liveSummary };
  }
  return {
    verdict: equivCols > 0 || liveColCount !== expectedColumns.length ? 'EQUIVALENT' : 'EXACT_MATCH',
    differences:
      liveColCount > expectedColumns.length
        ? [`Table contains ${liveColCount - expectedColumns.length} additional column(s) beyond base spec.`]
        : [],
    liveSummary,
  };
}

export function computeMigrationVerdict(params: {
  targetBlocked: boolean;
  objects: ReconciledObjectDetail[];
  dataFindings: DataIntegrityFinding[];
}): MigrationReconciliationVerdict {
  if (params.targetBlocked) return 'BLOCKED';

  const hasDataConflict = params.dataFindings.some((f) => f.status === 'CONFLICT');
  const hasDivergentOrNotVerifiable = params.objects.some(
    (o) => o.verdict === 'DIVERGENT' || o.verdict === 'NOT_VERIFIABLE'
  );
  if (hasDataConflict || hasDivergentOrNotVerifiable) {
    return 'REQUIRES_MANUAL_REVIEW';
  }

  const total = params.objects.length;
  const missingCount = params.objects.filter((o) => o.verdict === 'MISSING').length;
  const partialCount = params.objects.filter((o) => o.verdict === 'PARTIAL').length;
  const satisfiedCount = params.objects.filter(
    (o) => o.verdict === 'EXACT_MATCH' || o.verdict === 'EQUIVALENT'
  ).length;

  if (total > 0 && satisfiedCount === total) {
    return 'SAFE_TO_RECORD';
  }
  if (total > 0 && missingCount === total) {
    return 'SAFE_TO_APPLY';
  }
  if (partialCount > 0 || (missingCount > 0 && satisfiedCount > 0)) {
    return 'REQUIRES_REPAIR';
  }
  return 'REQUIRES_MANUAL_REVIEW';
}

function summarizeObjectCounts(objects: ReconciledObjectDetail[]): Record<ObjectReconciliationVerdict, number> {
  const counts: Record<ObjectReconciliationVerdict, number> = {
    EXACT_MATCH: 0,
    EQUIVALENT: 0,
    PARTIAL: 0,
    DIVERGENT: 0,
    MISSING: 0,
    NOT_VERIFIABLE: 0,
  };
  for (const o of objects) {
    counts[o.verdict]++;
  }
  return counts;
}

export async function runReadOnlyMigrationReconciliation(
  options: RunReconciliationOptions = {}
): Promise<MigrationReconciliationReport> {
  const env = options.env ?? process.env;
  const safety = verifyPreviewDiagnosticTarget(env);
  if (!safety.allowed || !safety.targetClassification) {
    throw new DiagnosticTargetBlockedError(
      safety.reason || 'Preview database target could not be verified for read-only reconciliation.',
      safety.statusCode || 403
    );
  }

  const useConcurrencyGuard = !options.clientOverride;
  if (useConcurrencyGuard) {
    if (activeLiveReconciliation) {
      throw new ReconciliationInProgressError();
    }
    activeLiveReconciliation = true;
  }

  const drizzleDir = options.drizzleDir ?? path.resolve(process.cwd(), 'drizzle');
  const migrations: LoadedMigration[] = loadAndValidateJournal(drizzleDir);

  let client: DiagnosticQueryableClient;
  let shouldRelease = false;

  try {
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
        throw new Error('PostgreSQL session did not confirm transaction_read_only = on.');
      }

      // Apply safe bounded statement timeout inside the read-only transaction (no effect in mocks)
      await client.query(`SET LOCAL statement_timeout = '15000'`).catch(() => undefined);

      // 1. Target identity metadata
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
      const identity = idRes.rows[0] ?? {
        database_name: 'unknown',
        postgres_version: 'unknown',
        server_timestamp: new Date().toISOString(),
      };

      // 2. Ledger state
      const trackingRes = await client.query<{ reg: string | null }>(
        `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`
      );
      const trackingTableExists = Boolean(trackingRes.rows[0]?.reg);
      let ledgerRows: Array<{ id: number; hash: string; created_at: string | number }> = [];
      if (trackingTableExists) {
        const lr = await client.query<{ id: number; hash: string; created_at: string | number }>(
          `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
        );
        ledgerRows = lr.rows;
      }
      const ledgerByWhen = new Map<number, { id: number; hash: string }>();
      for (const r of ledgerRows) {
        ledgerByWhen.set(Number(r.created_at), { id: Number(r.id), hash: String(r.hash) });
      }

      // 3. Catalog Queries (Tables, Columns, Constraints, Indexes, Functions, Triggers, Extensions, Policies)
      const tableList = [...INVESTIGATED_TABLES];

      const tblRes = await client.query<CatalogTableRow>(
        `
        SELECT
          c.relname::text AS tablename,
          c.relrowsecurity AS rowsecurity,
          c.relforcerowsecurity AS forcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p')
          AND c.relname = ANY($1::text[])
        ORDER BY c.relname
        `,
        [tableList]
      );
      const tableMap = new Map(tblRes.rows.map((r) => [r.tablename, r]));

      const colRes = await client.query<CatalogColumnRow>(
        `
        SELECT
          table_name::text,
          column_name::text,
          ordinal_position::int,
          data_type::text,
          udt_name::text,
          character_maximum_length::int,
          numeric_precision::int,
          numeric_scale::int,
          is_nullable::text,
          column_default::text,
          is_identity::text,
          identity_generation::text,
          is_generated::text,
          collation_name::text
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
        ORDER BY table_name, ordinal_position
        `,
        [tableList]
      );
      const colRows = colRes.rows;

      const conRes = await client.query<CatalogConstraintRow>(
        `
        SELECT
          cls.relname::text AS table_name,
          c.conname::text AS constraint_name,
          c.contype::text AS contype,
          c.confdeltype::text AS confdeltype,
          c.confupdtype::text AS confupdtype,
          c.condeferrable AS condeferrable,
          c.condeferred AS condeferred,
          c.convalidated AS convalidated,
          ref_cls.relname::text AS ref_table,
          COALESCE(
            ARRAY(
              SELECT a.attname::text
              FROM unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
              ORDER BY u.ord
            ),
            ARRAY[]::text[]
          ) AS columns,
          COALESCE(
            ARRAY(
              SELECT a.attname::text
              FROM unnest(c.confkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = u.attnum
              ORDER BY u.ord
            ),
            ARRAY[]::text[]
          ) AS ref_columns,
          pg_get_constraintdef(c.oid, true)::text AS definition
        FROM pg_constraint c
        JOIN pg_class cls ON cls.oid = c.conrelid
        JOIN pg_namespace ns ON ns.oid = cls.relnamespace
        LEFT JOIN pg_class ref_cls ON ref_cls.oid = c.confrelid
        WHERE ns.nspname = 'public'
          AND cls.relname = ANY($1::text[])
        ORDER BY cls.relname, c.conname
        `,
        [tableList]
      );
      const constraintRows = conRes.rows;

      const idxRes = await client.query<{
        table_name: string;
        index_name: string;
        amname: string;
        indisunique: boolean;
        indisvalid: boolean;
        indisready: boolean;
        indislive: boolean;
        indnkeyatts: number;
        indnatts: number;
        indexdef: string;
        predicate: string | null;
        expressions: string | null;
      }>(
        `
        SELECT
          tbl.relname::text AS table_name,
          idx.relname::text AS index_name,
          am.amname::text AS amname,
          ix.indisunique,
          ix.indisvalid,
          ix.indisready,
          ix.indislive,
          ix.indnkeyatts::int,
          ix.indnatts::int,
          pg_get_indexdef(ix.indexrelid)::text AS indexdef,
          pg_get_expr(ix.indpred, ix.indrelid)::text AS predicate,
          pg_get_expr(ix.indexprs, ix.indrelid)::text AS expressions
        FROM pg_index ix
        JOIN pg_class idx ON idx.oid = ix.indexrelid
        JOIN pg_class tbl ON tbl.oid = ix.indrelid
        JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
        JOIN pg_am am ON am.oid = idx.relam
        WHERE ns.nspname = 'public'
          AND tbl.relname = ANY($1::text[])
        ORDER BY tbl.relname, idx.relname
        `,
        [tableList]
      );

      const idxColRes = await client.query<{
        index_name: string;
        ord: number;
        column_name: string;
        is_desc: boolean;
        nulls_first: boolean;
        is_included: boolean;
      }>(
        `
        SELECT
          idx.relname::text AS index_name,
          k.ord::int AS ord,
          COALESCE(a.attname::text, '<EXPR>') AS column_name,
          ((k.opt & 1) = 1) AS is_desc,
          ((k.opt & 2) = 2) AS nulls_first,
          (k.ord > ix.indnkeyatts) AS is_included
        FROM pg_index ix
        JOIN pg_class idx ON idx.oid = ix.indexrelid
        JOIN pg_class tbl ON tbl.oid = ix.indrelid
        JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
        CROSS JOIN LATERAL unnest(ix.indkey, ix.indoption) WITH ORDINALITY AS k(attnum, opt, ord)
        LEFT JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum AND k.attnum > 0
        WHERE ns.nspname = 'public'
          AND tbl.relname = ANY($1::text[])
        ORDER BY idx.relname, k.ord ASC
        `,
        [tableList]
      );

      const idxColsByName = new Map<string, CatalogIndexColumnRow[]>();
      for (const r of idxColRes.rows) {
        const list = idxColsByName.get(r.index_name) || [];
        list.push({
          ord: Number(r.ord),
          column_name: r.column_name,
          is_desc: Boolean(r.is_desc),
          nulls_first: Boolean(r.nulls_first),
          is_included: Boolean(r.is_included),
        });
        idxColsByName.set(r.index_name, list);
      }

      const indexMap = new Map<string, CatalogIndexRow>();
      const indexesByTable = new Map<string, CatalogIndexRow[]>();
      for (const r of idxRes.rows) {
        const full: CatalogIndexRow = {
          ...r,
          columns: idxColsByName.get(r.index_name) || [],
        };
        indexMap.set(r.index_name, full);
        const list = indexesByTable.get(r.table_name) || [];
        list.push(full);
        indexesByTable.set(r.table_name, list);
      }

      const fnRes = await client.query<CatalogFunctionRow>(
        `
        SELECT
          p.proname::text,
          p.oid::regprocedure::text AS signature,
          pg_get_function_result(p.oid)::text AS return_type,
          p.provolatile::text AS volatility,
          p.prosecdef AS security_definer,
          p.proconfig::text[] AS config,
          pg_get_functiondef(p.oid)::text AS definition
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('prevent_modification', 'prevent_truncate')
        `
      );
      const fnMap = new Map(fnRes.rows.map((r) => [r.proname, r]));

      const trgRes = await client.query<CatalogTriggerRow>(
        `
        SELECT
          cls.relname::text AS table_name,
          t.tgname::text AS trigger_name,
          t.tgenabled::text AS tgenabled,
          t.tgtype::int AS tgtype,
          p.proname::text AS function_name,
          pg_get_triggerdef(t.oid, true)::text AS definition
        FROM pg_trigger t
        JOIN pg_class cls ON cls.oid = t.tgrelid
        JOIN pg_namespace ns ON ns.oid = cls.relnamespace
        JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE ns.nspname = 'public'
          AND NOT t.tgisinternal
          AND cls.relname = ANY($1::text[])
        ORDER BY cls.relname, t.tgname
        `,
        [tableList]
      );
      const triggerMap = new Map(trgRes.rows.map((r) => [`${r.table_name}.${r.trigger_name}`, r]));

      const extRes = await client.query<{ extname: string; extversion: string }>(
        `SELECT extname::text, extversion::text FROM pg_extension WHERE extname = 'postgis'`
      );
      const postgisExt = extRes.rows[0] ?? null;

      const polRes = await client.query<CatalogPolicyRow>(
        `
        SELECT
          tablename::text,
          policyname::text,
          permissive::text,
          cmd::text,
          roles::text[] AS roles,
          qual::text,
          with_check::text
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = ANY($1::text[])
        LIMIT 200
        `,
        [tableList]
      );
      const policiesByTable = new Map<string, CatalogPolicyRow[]>();
      const policyCountByTable = new Map<string, number>();
      for (const p of polRes.rows) {
        const list = policiesByTable.get(p.tablename) || [];
        list.push(p);
        policiesByTable.set(p.tablename, list);
        policyCountByTable.set(p.tablename, (policyCountByTable.get(p.tablename) || 0) + 1);
      }

      const grantRes = await client.query<CatalogGrantRow>(
        `
        SELECT table_name::text, grantee::text, privilege_type::text
        FROM information_schema.table_privileges
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
        LIMIT 500
        `,
        [tableList]
      );
      const grantsByTable = new Map<string, string[]>();
      for (const g of grantRes.rows) {
        const list = grantsByTable.get(g.table_name) || [];
        const entry = `${g.grantee}:${g.privilege_type}`;
        if (!list.includes(entry)) list.push(entry);
        grantsByTable.set(g.table_name, list);
      }

      // 4. Bounded Read-Only Data Integrity Queries
      const dupPhoneRes = tableMap.has('customers')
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
      const dupCanonicalPhoneGroups = Number(dupPhoneRes.rows[0]?.dup_groups ?? 0);

      const mediaCustColExists = colRows.some(
        (c) => c.table_name === 'media_assets' && c.column_name === 'customer_id'
      );
      const orphanMediaRes =
        tableMap.has('media_assets') && tableMap.has('customers') && mediaCustColExists
          ? await client.query<{ id: string }>(`
              SELECT m.id::text AS id
              FROM public.media_assets m
              LEFT JOIN public.customers c ON c.id = m.customer_id
              WHERE m.customer_id IS NOT NULL AND c.id IS NULL
              LIMIT 25
            `)
          : { rows: [] };
      const orphanMediaCountRes =
        tableMap.has('media_assets') && tableMap.has('customers') && mediaCustColExists
          ? await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM public.media_assets m
              LEFT JOIN public.customers c ON c.id = m.customer_id
              WHERE m.customer_id IS NOT NULL AND c.id IS NULL
            `)
          : { rows: [{ cnt: 0 }] };
      const orphanedMediaCustomerCount = Number(orphanMediaCountRes.rows[0]?.cnt ?? 0);

      const idempColExists = colRows.some(
        (c) => c.table_name === 'enquiries' && c.column_name === 'idempotency_key'
      );
      const dupEnquiryIdempRes =
        tableMap.has('enquiries') && idempColExists
          ? await client.query<{ dup_groups: number }>(`
              SELECT count(*)::int AS dup_groups
              FROM (
                SELECT idempotency_key
                FROM public.enquiries
                WHERE idempotency_key IS NOT NULL
                GROUP BY idempotency_key
                HAVING count(*) > 1
              ) e
            `)
          : { rows: [{ dup_groups: 0 }] };
      const dupEnquiryIdempGroups = Number(dupEnquiryIdempRes.rows[0]?.dup_groups ?? 0);

      const svSummaryRes = tableMap.has('site_visits')
        ? await client.query<{
            dup_groups: number;
            extra_rows: number;
            cancelled_rows: number;
          }>(`
            SELECT
              COALESCE((SELECT count(*)::int FROM (
                SELECT 1 FROM public.site_visits
                WHERE status <> 'CANCELLED'
                GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
                HAVING count(*) > 1
              ) d), 0) AS dup_groups,
              COALESCE((SELECT sum(cnt - 1)::int FROM (
                SELECT count(*) AS cnt FROM public.site_visits
                WHERE status <> 'CANCELLED'
                GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
                HAVING count(*) > 1
              ) d2), 0) AS extra_rows,
              count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_rows
            FROM public.site_visits
          `)
        : { rows: [{ dup_groups: 0, extra_rows: 0, cancelled_rows: 0 }] };
      const svSummary = svSummaryRes.rows[0] ?? { dup_groups: 0, extra_rows: 0, cancelled_rows: 0 };

      const svDupSampleRes = tableMap.has('site_visits')
        ? await client.query<{
            enquiry_id: string;
            preferred_date: string;
            preferred_time_window: string;
            visit_type: string;
            active_count: number;
          }>(`
            SELECT
              enquiry_id::text,
              preferred_date::text,
              preferred_time_window::text,
              visit_type::text,
              count(*)::int AS active_count
            FROM public.site_visits
            WHERE status <> 'CANCELLED'
            GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
            HAVING count(*) > 1
            ORDER BY count(*) DESC, preferred_date ASC
            LIMIT 10
          `)
        : { rows: [] };

      const dupResaleSlugRes = tableMap.has('resale_listings')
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
      const dupResaleSlugGroups = Number(dupResaleSlugRes.rows[0]?.dup_groups ?? 0);

      const dupRentalSlugRes = tableMap.has('rental_listings')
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
      const dupRentalSlugGroups = Number(dupRentalSlugRes.rows[0]?.dup_groups ?? 0);

      // Roll back read-only transaction explicitly before assembling report
      await client.query('ROLLBACK');
      inTransaction = false;
      rollbackVerified = true;

      // Helpers for building ReconciledObjectDetail records
      const colByTableAndName = new Map(colRows.map((c) => [`${c.table_name}.${c.column_name}`, c]));
      const constraintsByTable = new Map<string, CatalogConstraintRow[]>();
      for (const c of constraintRows) {
        const list = constraintsByTable.get(c.table_name) || [];
        list.push(c);
        constraintsByTable.set(c.table_name, list);
      }

      const checkColumn = (
        migrationIdx: number,
        migrationTag: string,
        table: string,
        spec: ExpectedColumnSpec
      ): ReconciledObjectDetail => {
        const res = classifyColumnAgainstSpec(colByTableAndName.get(`${table}.${spec.name}`), spec);
        return {
          id: `${migrationIdx}:col:${table}.${spec.name}`,
          migrationIdx,
          migrationTag,
          objectName: `${table}.${spec.name}`,
          tableName: table,
          kind: 'column',
          verdict: res.verdict,
          expectedSummary: `${spec.type} ${spec.nullable ? 'NULL' : 'NOT NULL'}${spec.defaultExpr ? ` DEFAULT ${spec.defaultExpr}` : ''}`,
          liveSummary: res.liveSummary,
          differences: res.differences,
        };
      };

      const checkFk = (
        migrationIdx: number,
        migrationTag: string,
        spec: ExpectedFkSpec,
        createIfNotExistsBypassRisk = false
      ): ReconciledObjectDetail => {
        const res = classifyForeignKeyAgainstSpec(constraintsByTable.get(spec.table) || [], spec);
        return {
          id: `${migrationIdx}:fk:${spec.table}.${spec.columns.join('_')}`,
          migrationIdx,
          migrationTag,
          objectName: `FK ${spec.table}(${spec.columns.join(',')}) -> ${spec.refTable}(${spec.refColumns.join(',')})`,
          tableName: spec.table,
          kind: 'constraint',
          verdict: res.verdict,
          expectedSummary: `ON DELETE ${spec.onDelete}, ON UPDATE ${spec.onUpdate ?? 'NO ACTION'}, deferrable=${spec.deferrable ?? false}`,
          liveSummary: res.liveSummary,
          differences: res.differences,
          createIfNotExistsBypassRisk: createIfNotExistsBypassRisk && res.verdict === 'DIVERGENT',
          metadata: {
            actualDeleteRule: res.matched ? mapPgActionCode(res.matched.confdeltype) : null,
            expectedDeleteRule: spec.onDelete,
            constraintName: res.matched?.constraint_name ?? null,
          },
        };
      };

      const checkIndex = (
        migrationIdx: number,
        migrationTag: string,
        spec: ExpectedIndexSpec
      ): ReconciledObjectDetail => {
        const res = classifyIndexAgainstSpec(indexMap.get(spec.name), spec);
        return {
          id: `${migrationIdx}:idx:${spec.name}`,
          migrationIdx,
          migrationTag,
          objectName: spec.name,
          tableName: spec.table,
          kind: 'index',
          verdict: res.verdict,
          expectedSummary: `${spec.unique ? 'UNIQUE ' : ''}${spec.method.toUpperCase()} ON ${spec.table} (${spec.columns.map((c) => `${c.name}${c.desc ? ' DESC' : ''}`).join(', ')})${spec.predicateIncludes ? ` WHERE ${spec.predicateIncludes.join(' AND ')}` : ''}`,
          liveSummary: res.liveSummary,
          differences: res.differences,
        };
      };

      const checkTable = (
        migrationIdx: number,
        migrationTag: string,
        tableName: string,
        expectedColumns: ExpectedColumnSpec[],
        expectedPkColumns?: string[],
        createIfNotExistsBypassRisk = false
      ): ReconciledObjectDetail => {
        const res = classifyTableAgainstSpec({
          tableName,
          tableRow: tableMap.get(tableName),
          columns: colRows,
          constraints: constraintRows,
          expectedColumns,
          expectedPkColumns,
          createIfNotExistsBypassRisk,
        });
        return {
          id: `${migrationIdx}:tbl:${tableName}`,
          migrationIdx,
          migrationTag,
          objectName: `table ${tableName}`,
          tableName,
          kind: 'table',
          verdict: res.verdict,
          expectedSummary: `Table with ${expectedColumns.length} expected column(s)${expectedPkColumns ? `, PK(${expectedPkColumns.join(',')})` : ''}`,
          liveSummary: res.liveSummary,
          differences: res.differences,
          createIfNotExistsBypassRisk,
        };
      };

      // =========================================================================
      // RECONCILE MIGRATION 0008
      // =========================================================================
      const m0008Tag = '0008_customer_phone_change_security';
      const m0008Objects: ReconciledObjectDetail[] = [
        checkColumn(8, m0008Tag, 'customer_otp_challenges', {
          name: 'purpose',
          type: 'text',
          nullable: false,
          defaultExpr: "'CUSTOMER_LOGIN'",
        }),
        checkColumn(8, m0008Tag, 'customer_otp_challenges', {
          name: 'target_phone',
          type: 'text',
          nullable: true,
        }),
        checkIndex(8, m0008Tag, {
          name: 'idx_customers_canonical_phone_unique',
          table: 'customers',
          unique: true,
          method: 'btree',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['+91', 'regexp_replace', 'phone'],
          predicateIncludes: ['phone is not null', '<>'],
        }),
      ];
      const m0008Data: DataIntegrityFinding[] = [
        {
          id: '0008:dup-phone',
          migrationIdx: 8,
          checkName: 'Canonical phone uniqueness (customers)',
          tableName: 'customers',
          conflictCount: dupCanonicalPhoneGroups,
          status: tableMap.has('customers')
            ? dupCanonicalPhoneGroups > 0
              ? 'CONFLICT'
              : 'CLEAN'
            : 'SKIPPED_TABLE_MISSING',
          severity: dupCanonicalPhoneGroups > 0 ? 'HIGH' : 'LOW',
          summary:
            dupCanonicalPhoneGroups > 0
              ? `${dupCanonicalPhoneGroups} duplicate canonical phone group(s) block unique index creation.`
              : '0 duplicate canonical phone groups found in customers.',
          sampleIdentifiers: [],
        },
      ];

      // =========================================================================
      // RECONCILE MIGRATION 0009
      // =========================================================================
      const m0009Tag = '0009_submission_media_assets';
      const obj0009Col = checkColumn(9, m0009Tag, 'media_assets', {
        name: 'customer_id',
        type: 'text',
        nullable: true,
      });
      const obj0009Fk = checkFk(9, m0009Tag, {
        table: 'media_assets',
        columns: ['customer_id'],
        refTable: 'customers',
        refColumns: ['id'],
        onDelete: 'SET NULL',
        preferredName: 'media_assets_customer_id_customers_id_fk',
      });
      const obj0009IdxCust = checkIndex(9, m0009Tag, {
        name: 'idx_media_assets_customer',
        table: 'media_assets',
        unique: false,
        method: 'btree',
        columns: [{ name: 'customer_id' }],
      });
      const obj0009IdxSort = checkIndex(9, m0009Tag, {
        name: 'idx_media_assets_entity_sort',
        table: 'media_assets',
        unique: false,
        method: 'btree',
        columns: [
          { name: 'entity_type' },
          { name: 'entity_id' },
          { name: 'sort_order' },
          { name: 'created_at' },
        ],
      });
      const m0009Objects = [obj0009Col, obj0009Fk, obj0009IdxCust, obj0009IdxSort];
      const m0009Data: DataIntegrityFinding[] = [
        {
          id: '0009:orphan-media-customer',
          migrationIdx: 9,
          checkName: 'Orphaned media_assets.customer_id references',
          tableName: 'media_assets',
          conflictCount: orphanedMediaCustomerCount,
          status:
            !tableMap.has('media_assets') || !mediaCustColExists
              ? 'SKIPPED_TABLE_MISSING'
              : orphanedMediaCustomerCount > 0
                ? 'CONFLICT'
                : 'CLEAN',
          severity: orphanedMediaCustomerCount > 0 ? 'HIGH' : 'LOW',
          summary:
            orphanedMediaCustomerCount > 0
              ? `${orphanedMediaCustomerCount} media_assets row(s) reference missing customers.id and would fail FK creation.`
              : '0 orphaned media_assets.customer_id rows detected.',
          sampleIdentifiers: orphanMediaRes.rows.map((r) => maskSafeId(r.id)),
        },
      ];

      // =========================================================================
      // RECONCILE MIGRATION 0010
      // =========================================================================
      const m0010Tag = '0010_pp10b_enquiry_idempotency_and_rate_limits';
      const m0010Objects: ReconciledObjectDetail[] = [
        checkColumn(10, m0010Tag, 'enquiries', {
          name: 'idempotency_key',
          type: 'text',
          nullable: true,
        }),
        checkIndex(10, m0010Tag, {
          name: 'uq_enquiries_idempotency_key',
          table: 'enquiries',
          unique: true,
          method: 'btree',
          columns: [{ name: 'idempotency_key' }],
          predicateIncludes: ['idempotency_key is not null'],
        }),
        checkTable(
          10,
          m0010Tag,
          'rate_limit_buckets',
          [
            { name: 'id', type: 'text', nullable: false },
            { name: 'window_start', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
            { name: 'request_count', type: 'integer', nullable: false, defaultExpr: '0' },
            { name: 'expires_at', type: 'timestamptz', nullable: false },
            { name: 'updated_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
          ],
          ['id']
        ),
        checkIndex(10, m0010Tag, {
          name: 'idx_rate_limit_buckets_expires_at',
          table: 'rate_limit_buckets',
          unique: false,
          method: 'btree',
          columns: [{ name: 'expires_at' }],
        }),
      ];
      const m0010Data: DataIntegrityFinding[] = [
        {
          id: '0010:dup-idempotency-key',
          migrationIdx: 10,
          checkName: 'Duplicate non-null enquiries.idempotency_key',
          tableName: 'enquiries',
          conflictCount: dupEnquiryIdempGroups,
          status:
            !tableMap.has('enquiries') || !idempColExists
              ? 'SKIPPED_TABLE_MISSING'
              : dupEnquiryIdempGroups > 0
                ? 'CONFLICT'
                : 'CLEAN',
          severity: dupEnquiryIdempGroups > 0 ? 'HIGH' : 'LOW',
          summary:
            dupEnquiryIdempGroups > 0
              ? `${dupEnquiryIdempGroups} duplicate non-null idempotency_key group(s) exist in enquiries.`
              : '0 duplicate non-null idempotency_key values in enquiries.',
          sampleIdentifiers: [],
        },
      ];

      // =========================================================================
      // RECONCILE MIGRATION 0011
      // =========================================================================
      const m0011Tag = '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment';
      const legacyDupIdx = indexMap.get('uq_enquiries_idempotency_key_not_null');
      const obj0011LegacyDrop: ReconciledObjectDetail = {
        id: '11:drop:uq_enquiries_idempotency_key_not_null',
        migrationIdx: 11,
        migrationTag: m0011Tag,
        objectName: 'ABSENCE of legacy uq_enquiries_idempotency_key_not_null',
        tableName: 'enquiries',
        kind: 'legacy_absent',
        verdict: legacyDupIdx ? 'DIVERGENT' : 'EXACT_MATCH',
        expectedSummary: 'Legacy duplicate index dropped (must not exist)',
        liveSummary: legacyDupIdx ? `PRESENT (${legacyDupIdx.indexdef})` : 'ABSENT (clean)',
        differences: legacyDupIdx
          ? ['Legacy duplicate index uq_enquiries_idempotency_key_not_null still exists on enquiries.']
          : [],
      };
      const obj0011EnqIdx = checkIndex(11, m0011Tag, {
        name: 'uq_enquiries_idempotency_key',
        table: 'enquiries',
        unique: true,
        method: 'btree',
        columns: [{ name: 'idempotency_key' }],
        predicateIncludes: ['idempotency_key is not null'],
      });
      const obj0011SvIdx = checkIndex(11, m0011Tag, {
        name: 'uq_site_visits_active_enquiry_slot',
        table: 'site_visits',
        unique: true,
        method: 'btree',
        columns: [
          { name: 'enquiry_id' },
          { name: 'preferred_date' },
          { name: 'preferred_time_window' },
          { name: 'visit_type' },
        ],
        predicateIncludes: ['status', 'cancelled'],
      });

      const svIndexes = indexesByTable.get('site_visits') || [];
      const variantSvIdxNames = svIndexes
        .map((i) => i.index_name)
        .filter((n) => n !== 'uq_site_visits_active_enquiry_slot' && /slot|enquiry|visit/i.test(n));

      const m0011Objects = [obj0011LegacyDrop, obj0011EnqIdx, obj0011SvIdx];
      const m0011Data: DataIntegrityFinding[] = [
        {
          id: '0011:dup-active-site-visits',
          migrationIdx: 11,
          checkName: 'Duplicate active site_visits slots (status <> CANCELLED)',
          tableName: 'site_visits',
          conflictCount: Number(svSummary.dup_groups),
          status: !tableMap.has('site_visits')
            ? 'SKIPPED_TABLE_MISSING'
            : Number(svSummary.dup_groups) > 0
              ? 'CONFLICT'
              : 'CLEAN',
          severity: Number(svSummary.dup_groups) > 0 ? 'HIGH' : 'LOW',
          summary:
            Number(svSummary.dup_groups) > 0
              ? `${svSummary.dup_groups} duplicate active slot group(s) (${svSummary.extra_rows} extra active row(s)) exist and would be CANCELLED if 0011 ran.`
              : `0 active duplicate slot groups found (${svSummary.cancelled_rows} historical CANCELLED rows preserved).`,
          sampleIdentifiers: svDupSampleRes.rows.map(
            (r) =>
              `${maskSafeId(r.enquiry_id)} | ${r.preferred_date} ${r.preferred_time_window} (${r.visit_type}) x${r.active_count}`
          ),
        },
      ];

      // =========================================================================
      // RECONCILE MIGRATION 0012 (DEEP INVESTIGATION)
      // =========================================================================
      const m0012Tag = '0012_post_property_phase1_full_parity';
      const m0012Objects: ReconciledObjectDetail[] = [];

      // PostGIS extension
      m0012Objects.push({
        id: '12:ext:postgis',
        migrationIdx: 12,
        migrationTag: m0012Tag,
        objectName: 'extension postgis',
        kind: 'extension',
        verdict: postgisExt ? 'EXACT_MATCH' : 'MISSING',
        expectedSummary: 'Extension postgis installed',
        liveSummary: postgisExt ? `postgis v${postgisExt.extversion}` : 'MISSING',
        differences: postgisExt ? [] : ['PostGIS extension is not installed.'],
      });

      // Parity columns & nullability alterations on existing tables (ALL 0012 Section 1..4 parity columns)
      m0012Objects.push(
        // staff_users
        checkColumn(12, m0012Tag, 'staff_users', { name: 'password_hash', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'staff_users', { name: 'session_version', type: 'integer', nullable: false, defaultExpr: '0' }),
        checkColumn(12, m0012Tag, 'staff_users', { name: 'avatar_url', type: 'text', nullable: true }),
        // projects & project_media
        checkColumn(12, m0012Tag, 'projects', { name: 'project_area', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'tower_count', type: 'integer', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'total_units', type: 'integer', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'floors', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'possession', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'latitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'projects', { name: 'longitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'project_media', { name: 'media_id', type: 'text', nullable: true }),
        // customer_preferences alert columns
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'email_alerts_enabled', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'in_app_alerts_enabled', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'new_launch_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'price_drop_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'project_status_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'rera_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'price_change_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'configuration_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'location_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'resale_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'rental_alerts', type: 'boolean', nullable: true, defaultExpr: 'true' }),
        checkColumn(12, m0012Tag, 'customer_preferences', { name: 'marketing_emails_enabled', type: 'boolean', nullable: true, defaultExpr: 'false' }),
        // enquiries parity columns
        checkColumn(12, m0012Tag, 'enquiries', { name: 'configuration_id', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'priority', type: 'text', nullable: false, defaultExpr: "'NORMAL'" }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'assigned_to', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'assigned_to_name', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'source', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'source_page', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'internal_notes', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'last_contacted_at', type: 'timestamp', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'next_follow_up_at', type: 'timestamp', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'site_visit_id', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'metadata', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'enquiries', { name: 'idempotency_key', type: 'text', nullable: true }),
        // customers & notifications
        checkColumn(12, m0012Tag, 'customers', { name: 'email', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'customers', { name: 'account_type', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'notifications', { name: 'dedup_key', type: 'text', nullable: true }),
        // resale_listings nullability & parity columns
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'configuration', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'bedroom_count', type: 'integer', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'furnishing', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'floor_category', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'plot_area', type: 'numeric(12,2)', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'custom_locality_display', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'custom_project_display', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'location_id', type: 'uuid', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'latitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'longitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'resale_listings', { name: 'geometry', type: 'text', nullable: true }),
        // rental_listings nullability & parity columns
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'configuration', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'bedroom_count', type: 'integer', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'furnishing', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'floor_category', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'plot_area', type: 'numeric(12,2)', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'custom_locality_display', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'custom_project_display', type: 'text', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'location_id', type: 'uuid', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'latitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'longitude', type: 'numeric(9,6)', nullable: true }),
        checkColumn(12, m0012Tag, 'rental_listings', { name: 'geometry', type: 'text', nullable: true })
      );

      // Tables created/verified by 0012 (CREATE TABLE IF NOT EXISTS)
      m0012Objects.push(
        checkTable(12, m0012Tag, 'project_considerations', [
          { name: 'id', type: 'uuid', nullable: false },
          { name: 'project_id', type: 'uuid', nullable: false },
          { name: 'section', type: 'text', nullable: false },
          { name: 'title', type: 'text', nullable: false },
          { name: 'description', type: 'text', nullable: false },
          { name: 'source_type', type: 'text', nullable: false, defaultExpr: "'EDITORIAL'" },
          { name: 'sort_order', type: 'integer', nullable: false, defaultExpr: '0' },
          { name: 'is_visible', type: 'boolean', nullable: false, defaultExpr: 'true' },
          { name: 'created_at', type: 'timestamp', nullable: false, defaultExpr: 'now()' },
          { name: 'updated_at', type: 'timestamp', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'location_market_snapshots', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'location_id', type: 'uuid', nullable: false },
          { name: 'snapshot_date', type: 'text', nullable: false },
          { name: 'source', type: 'text', nullable: false, defaultExpr: "'GREAT_HOMES_DB'" },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'market_events', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'event_type', type: 'text', nullable: false },
          { name: 'resource_type', type: 'text', nullable: false },
          { name: 'resource_id', type: 'text', nullable: false },
          { name: 'location_id', type: 'uuid', nullable: false },
          { name: 'change_fingerprint', type: 'text', nullable: false },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'data_quality_issues', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'severity', type: 'text', nullable: false },
          { name: 'entity_type', type: 'text', nullable: false },
          { name: 'entity_id', type: 'text', nullable: false },
          { name: 'code', type: 'text', nullable: false },
          { name: 'message', type: 'text', nullable: false },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'editorial_articles', [
          { name: 'id', type: 'uuid', nullable: false },
          { name: 'type', type: 'text', nullable: false },
          { name: 'title', type: 'text', nullable: false },
          { name: 'slug', type: 'text', nullable: false },
          { name: 'status', type: 'text', nullable: false, defaultExpr: "'DRAFT'" },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'site_visits', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'enquiry_id', type: 'text', nullable: false },
          { name: 'visit_type', type: 'text', nullable: false, defaultExpr: "'IN_PERSON'" },
          { name: 'preferred_date', type: 'text', nullable: false },
          { name: 'preferred_time_window', type: 'text', nullable: false },
          { name: 'status', type: 'text', nullable: false, defaultExpr: "'REQUESTED'" },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'customer_partner_profiles', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'customer_id', type: 'text', nullable: false },
          { name: 'status', type: 'text', nullable: false, defaultExpr: "'PENDING'" },
          { name: 'agency_name', type: 'text', nullable: true },
          { name: 'business_address', type: 'text', nullable: true },
          { name: 'locality', type: 'text', nullable: true },
          { name: 'city', type: 'text', nullable: true },
          { name: 'agency_contact_phone', type: 'text', nullable: true },
          { name: 'declaration_accepted', type: 'boolean', nullable: false, defaultExpr: 'false' },
          { name: 'declaration_text', type: 'text', nullable: true },
          { name: 'declaration_accepted_at', type: 'timestamptz', nullable: true },
          { name: 'approved_by_staff_id', type: 'text', nullable: true },
          { name: 'approved_at', type: 'timestamptz', nullable: true },
          { name: 'rejection_reason', type: 'text', nullable: true },
          { name: 'suspension_reason', type: 'text', nullable: true },
          { name: 'revocation_reason', type: 'text', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
          { name: 'updated_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'customer_partner_audit_history', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'customer_id', type: 'text', nullable: false },
          { name: 'previous_status', type: 'text', nullable: true },
          { name: 'new_status', type: 'text', nullable: false },
          { name: 'acting_staff_user_id', type: 'text', nullable: true },
          { name: 'reason', type: 'text', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'property_submissions', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'submitter_customer_id', type: 'text', nullable: false },
          { name: 'listing_type', type: 'text', nullable: false },
          { name: 'listing_source', type: 'text', nullable: false },
          { name: 'submission_status', type: 'text', nullable: false, defaultExpr: "'DRAFT'" },
          { name: 'resale_listing_id', type: 'text', nullable: true },
          { name: 'rental_listing_id', type: 'text', nullable: true },
          { name: 'assigned_reviewer_id', type: 'text', nullable: true },
          { name: 'payload', type: 'jsonb', nullable: false },
          { name: 'original_payload', type: 'jsonb', nullable: true },
          { name: 'curated_payload', type: 'jsonb', nullable: true },
          { name: 'review_checklist', type: 'jsonb', nullable: true },
          { name: 'contact_confirmed', type: 'boolean', nullable: false, defaultExpr: 'false' },
          { name: 'version', type: 'integer', nullable: false, defaultExpr: '1' },
          { name: 'submitted_at', type: 'timestamptz', nullable: true },
          { name: 'reviewed_at', type: 'timestamptz', nullable: true },
          { name: 'approved_at', type: 'timestamptz', nullable: true },
          { name: 'published_at', type: 'timestamptz', nullable: true },
          { name: 'published_by_staff_id', type: 'text', nullable: true },
          { name: 'deactivated_at', type: 'timestamptz', nullable: true },
          { name: 'deactivated_by_staff_id', type: 'text', nullable: true },
          { name: 'override_reason', type: 'text', nullable: true },
          { name: 'override_by_staff_id', type: 'text', nullable: true },
          { name: 'override_at', type: 'timestamptz', nullable: true },
          { name: 'withdrawn_at', type: 'timestamptz', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
          { name: 'updated_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'property_submission_reviews', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'submission_id', type: 'text', nullable: false },
          { name: 'staff_user_id', type: 'text', nullable: true },
          { name: 'event_type', type: 'text', nullable: false },
          { name: 'previous_status', type: 'text', nullable: true },
          { name: 'new_status', type: 'text', nullable: false },
          { name: 'internal_note', type: 'text', nullable: true },
          { name: 'submitter_feedback', type: 'text', nullable: true },
          { name: 'metadata', type: 'jsonb', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'partner_attestations', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'submission_id', type: 'text', nullable: false },
          { name: 'partner_customer_id', type: 'text', nullable: false },
          { name: 'attestation_version', type: 'text', nullable: false, defaultExpr: "'v1.0'" },
          { name: 'declaration_text', type: 'text', nullable: false },
          { name: 'accepted_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'property_submission_duplicate_flags', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'submission_id', type: 'text', nullable: false },
          { name: 'matched_entity_type', type: 'text', nullable: false },
          { name: 'matched_entity_id', type: 'text', nullable: false },
          { name: 'match_reason', type: 'text', nullable: false },
          { name: 'confidence_score', type: 'integer', nullable: false, defaultExpr: '0' },
          { name: 'signals', type: 'jsonb', nullable: true },
          { name: 'resolution_status', type: 'text', nullable: false, defaultExpr: "'OPEN'" },
          { name: 'resolution_note', type: 'text', nullable: true },
          { name: 'resolved_by_staff_id', type: 'text', nullable: true },
          { name: 'resolved_at', type: 'timestamptz', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
          { name: 'updated_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true),
        checkTable(12, m0012Tag, 'property_submission_change_requests', [
          { name: 'id', type: 'text', nullable: false },
          { name: 'submission_id', type: 'text', nullable: false },
          { name: 'customer_id', type: 'text', nullable: false },
          { name: 'request_type', type: 'text', nullable: false },
          { name: 'reason', type: 'text', nullable: false },
          { name: 'requested_changes', type: 'jsonb', nullable: true },
          { name: 'status', type: 'text', nullable: false, defaultExpr: "'PENDING'" },
          { name: 'staff_response', type: 'text', nullable: true },
          { name: 'resolved_by_staff_id', type: 'text', nullable: true },
          { name: 'resolved_at', type: 'timestamptz', nullable: true },
          { name: 'created_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
          { name: 'updated_at', type: 'timestamptz', nullable: false, defaultExpr: 'now()' },
        ], ['id'], true)
      );

      // Evidentiary & Parity Foreign Keys (ALL ON DELETE RESTRICT + SET NULL)
      const fkSpecs0012: Array<{ spec: ExpectedFkSpec; bypassRisk: boolean }> = [
        {
          bypassRisk: true,
          spec: {
            table: 'customer_partner_profiles',
            columns: ['customer_id'],
            refTable: 'customers',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
            preferredName: 'customer_partner_profiles_customer_id_customers_id_fk',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'customer_partner_audit_history',
            columns: ['customer_id'],
            refTable: 'customers',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
            preferredName: 'customer_partner_audit_history_customer_id_customers_id_fk',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submissions',
            columns: ['submitter_customer_id'],
            refTable: 'customers',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
            preferredName: 'property_submissions_submitter_customer_id_customers_id_fk',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submissions',
            columns: ['resale_listing_id'],
            refTable: 'resale_listings',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submissions',
            columns: ['rental_listing_id'],
            refTable: 'rental_listings',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submission_reviews',
            columns: ['submission_id'],
            refTable: 'property_submissions',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
            preferredName: 'property_submission_reviews_submission_id_property_submissions_id_fk',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'partner_attestations',
            columns: ['submission_id', 'partner_customer_id'],
            refTable: 'property_submissions',
            refColumns: ['id', 'submitter_customer_id'],
            onDelete: 'RESTRICT',
            preferredName: 'fk_partner_attestation_ownership',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submission_duplicate_flags',
            columns: ['submission_id'],
            refTable: 'property_submissions',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submission_change_requests',
            columns: ['submission_id'],
            refTable: 'property_submissions',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'property_submission_change_requests',
            columns: ['customer_id'],
            refTable: 'customers',
            refColumns: ['id'],
            onDelete: 'RESTRICT',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'resale_listings',
            columns: ['location_id'],
            refTable: 'locations',
            refColumns: ['id'],
            onDelete: 'NO ACTION',
          },
        },
        {
          bypassRisk: true,
          spec: {
            table: 'rental_listings',
            columns: ['location_id'],
            refTable: 'locations',
            refColumns: ['id'],
            onDelete: 'NO ACTION',
          },
        },
      ];

      const fk0012Results = fkSpecs0012.map(({ spec, bypassRisk }) =>
        checkFk(12, m0012Tag, spec, bypassRisk)
      );
      m0012Objects.push(...fk0012Results);

      // Unique constraint uq_submission_id_customer
      const uqSubCons = (constraintsByTable.get('property_submissions') || []).find(
        (c) =>
          c.contype === 'u' &&
          c.columns.join(',') === 'id,submitter_customer_id'
      );
      m0012Objects.push({
        id: '12:uq:property_submissions.uq_submission_id_customer',
        migrationIdx: 12,
        migrationTag: m0012Tag,
        objectName: 'uq_submission_id_customer (id, submitter_customer_id)',
        tableName: 'property_submissions',
        kind: 'constraint',
        verdict: !uqSubCons
          ? 'MISSING'
          : uqSubCons.constraint_name === 'uq_submission_id_customer'
            ? 'EXACT_MATCH'
            : 'EQUIVALENT',
        expectedSummary: 'UNIQUE (id, submitter_customer_id)',
        liveSummary: uqSubCons ? `${uqSubCons.constraint_name}: ${uqSubCons.definition}` : 'MISSING',
        differences: uqSubCons ? [] : ['Unique constraint uq_submission_id_customer is missing.'],
      });

      // Key 0012 indexes (staff_users, customers, listings, spatial, dedup, submissions, partner, audit)
      const idx0012Specs: ExpectedIndexSpec[] = [
        { name: 'idx_staff_users_email', table: 'staff_users', unique: false, method: 'btree', columns: [{ name: 'email' }] },
        { name: 'idx_staff_users_role', table: 'staff_users', unique: false, method: 'btree', columns: [{ name: 'role' }] },
        { name: 'idx_staff_users_enabled', table: 'staff_users', unique: false, method: 'btree', columns: [{ name: 'enabled' }] },
        {
          name: 'idx_customers_email_unique_non_null',
          table: 'customers',
          unique: true,
          method: 'btree',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['lower', 'email'],
          predicateIncludes: ['email is not null'],
        },
        {
          name: 'idx_customers_email_lookup',
          table: 'customers',
          unique: false,
          method: 'btree',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['lower', 'email'],
        },
        { name: 'idx_customers_account_type', table: 'customers', unique: false, method: 'btree', columns: [{ name: 'account_type' }] },
        {
          name: 'idx_resale_listings_location_id',
          table: 'resale_listings',
          unique: false,
          method: 'btree',
          columns: [{ name: 'location_id' }],
        },
        {
          name: 'idx_resale_listings_lifecycle_verif',
          table: 'resale_listings',
          unique: false,
          method: 'btree',
          columns: [{ name: 'lifecycle_status' }, { name: 'verification_status' }],
        },
        {
          name: 'idx_rental_listings_location_id',
          table: 'rental_listings',
          unique: false,
          method: 'btree',
          columns: [{ name: 'location_id' }],
        },
        {
          name: 'idx_rental_listings_lifecycle_verif',
          table: 'rental_listings',
          unique: false,
          method: 'btree',
          columns: [{ name: 'lifecycle_status' }, { name: 'verification_status' }],
        },
        {
          name: 'uq_resale_listings_slug_not_null',
          table: 'resale_listings',
          unique: true,
          method: 'btree',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['lower', 'btrim', 'slug'],
          predicateIncludes: ['slug is not null'],
        },
        {
          name: 'uq_rental_listings_slug_not_null',
          table: 'rental_listings',
          unique: true,
          method: 'btree',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['lower', 'btrim', 'slug'],
          predicateIncludes: ['slug is not null'],
        },
        {
          name: 'idx_resale_listings_spatial',
          table: 'resale_listings',
          unique: false,
          method: 'gist',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['st_setsrid', 'st_makepoint'],
          predicateIncludes: ['latitude is not null', 'longitude is not null'],
        },
        {
          name: 'idx_rental_listings_spatial',
          table: 'rental_listings',
          unique: false,
          method: 'gist',
          columns: [],
          expressionOnly: true,
          expressionTokens: ['st_setsrid', 'st_makepoint'],
          predicateIncludes: ['latitude is not null', 'longitude is not null'],
        },
        {
          name: 'uq_notifications_customer_dedup_key',
          table: 'notifications',
          unique: true,
          method: 'btree',
          columns: [{ name: 'customer_id' }, { name: 'dedup_key' }],
          predicateIncludes: ['dedup_key is not null'],
        },
        {
          name: 'idx_customer_partner_profiles_status',
          table: 'customer_partner_profiles',
          unique: false,
          method: 'btree',
          columns: [{ name: 'status' }],
        },
        {
          name: 'idx_customer_partner_profiles_customer',
          table: 'customer_partner_profiles',
          unique: false,
          method: 'btree',
          columns: [{ name: 'customer_id' }],
        },
        {
          name: 'idx_customer_partner_audit_customer',
          table: 'customer_partner_audit_history',
          unique: false,
          method: 'btree',
          columns: [{ name: 'customer_id' }],
        },
        {
          name: 'idx_customer_partner_audit_created',
          table: 'customer_partner_audit_history',
          unique: false,
          method: 'btree',
          columns: [{ name: 'created_at', desc: true }],
        },
        { name: 'idx_property_submissions_customer', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'submitter_customer_id' }] },
        { name: 'idx_property_submissions_status', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'submission_status' }] },
        { name: 'idx_property_submissions_source', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'listing_source' }] },
        { name: 'idx_property_submissions_resale', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'resale_listing_id' }] },
        { name: 'idx_property_submissions_rental', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'rental_listing_id' }] },
        { name: 'idx_property_submissions_assigned_reviewer', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'assigned_reviewer_id' }] },
        { name: 'idx_property_submissions_submitted_at', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'submitted_at' }] },
        { name: 'idx_property_submissions_published_at', table: 'property_submissions', unique: false, method: 'btree', columns: [{ name: 'published_at' }] },
        {
          name: 'uq_resale_listing_submission',
          table: 'property_submissions',
          unique: true,
          method: 'btree',
          columns: [{ name: 'resale_listing_id' }],
          predicateIncludes: ['resale_listing_id is not null'],
        },
        {
          name: 'uq_rental_listing_submission',
          table: 'property_submissions',
          unique: true,
          method: 'btree',
          columns: [{ name: 'rental_listing_id' }],
          predicateIncludes: ['rental_listing_id is not null'],
        },
        {
          name: 'idx_sub_dup_flags_submission',
          table: 'property_submission_duplicate_flags',
          unique: false,
          method: 'btree',
          columns: [{ name: 'submission_id' }],
        },
        {
          name: 'idx_sub_dup_flags_status',
          table: 'property_submission_duplicate_flags',
          unique: false,
          method: 'btree',
          columns: [{ name: 'resolution_status' }],
        },
        {
          name: 'uq_submission_dup_flag_pair',
          table: 'property_submission_duplicate_flags',
          unique: true,
          method: 'btree',
          columns: [{ name: 'submission_id' }, { name: 'matched_entity_type' }, { name: 'matched_entity_id' }],
        },
        {
          name: 'idx_sub_change_req_submission',
          table: 'property_submission_change_requests',
          unique: false,
          method: 'btree',
          columns: [{ name: 'submission_id' }],
        },
        {
          name: 'idx_sub_change_req_customer',
          table: 'property_submission_change_requests',
          unique: false,
          method: 'btree',
          columns: [{ name: 'customer_id' }],
        },
        {
          name: 'idx_sub_change_req_status',
          table: 'property_submission_change_requests',
          unique: false,
          method: 'btree',
          columns: [{ name: 'status' }],
        },
      ];
      for (const spec of idx0012Specs) {
        m0012Objects.push(checkIndex(12, m0012Tag, spec));
      }

      // Functions in 0012
      const fnPreventModSpec: ExpectedFunctionSpec = {
        name: 'prevent_modification',
        returnType: 'trigger',
        volatility: 'VOLATILE',
        securityDefiner: false,
        expectedBodyTokens: ['raise exception', 'append-only', 'tg_table_name'],
      };
      const fnPreventTruncSpec: ExpectedFunctionSpec = {
        name: 'prevent_truncate',
        returnType: 'trigger',
        volatility: 'VOLATILE',
        securityDefiner: false,
        expectedBodyTokens: ['raise exception', 'truncate', 'tg_table_name'],
      };

      const fnPreventModRes = classifyFunctionAgainstSpec(fnMap.get('prevent_modification'), fnPreventModSpec);
      const fnPreventTruncRes = classifyFunctionAgainstSpec(fnMap.get('prevent_truncate'), fnPreventTruncSpec);

      m0012Objects.push(
        {
          id: '12:fn:prevent_modification',
          migrationIdx: 12,
          migrationTag: m0012Tag,
          objectName: 'function prevent_modification()',
          kind: 'function',
          verdict: fnPreventModRes.verdict,
          expectedSummary: 'RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER',
          liveSummary: fnPreventModRes.liveSummary,
          differences: fnPreventModRes.differences,
        },
        {
          id: '12:fn:prevent_truncate',
          migrationIdx: 12,
          migrationTag: m0012Tag,
          objectName: 'function prevent_truncate()',
          kind: 'function',
          verdict: fnPreventTruncRes.verdict,
          expectedSummary: 'RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER',
          liveSummary: fnPreventTruncRes.liveSummary,
          differences: fnPreventTruncRes.differences,
        }
      );

      // Triggers in 0012
      const triggerSpecs0012: ExpectedTriggerSpec[] = [
        {
          name: 'trg_partner_attestations_immutable',
          table: 'partner_attestations',
          timing: 'BEFORE',
          level: 'ROW',
          events: ['UPDATE', 'DELETE'],
          functionName: 'prevent_modification',
        },
        {
          name: 'trg_property_submission_reviews_immutable',
          table: 'property_submission_reviews',
          timing: 'BEFORE',
          level: 'ROW',
          events: ['UPDATE', 'DELETE'],
          functionName: 'prevent_modification',
        },
        {
          name: 'trg_customer_partner_audit_immutable',
          table: 'customer_partner_audit_history',
          timing: 'BEFORE',
          level: 'ROW',
          events: ['UPDATE', 'DELETE'],
          functionName: 'prevent_modification',
        },
        {
          name: 'trg_prevent_truncate_attestations',
          table: 'partner_attestations',
          timing: 'BEFORE',
          level: 'STATEMENT',
          events: ['TRUNCATE'],
          functionName: 'prevent_truncate',
        },
        {
          name: 'trg_prevent_truncate_reviews',
          table: 'property_submission_reviews',
          timing: 'BEFORE',
          level: 'STATEMENT',
          events: ['TRUNCATE'],
          functionName: 'prevent_truncate',
        },
        {
          name: 'trg_prevent_truncate_audit',
          table: 'customer_partner_audit_history',
          timing: 'BEFORE',
          level: 'STATEMENT',
          events: ['TRUNCATE'],
          functionName: 'prevent_truncate',
        },
      ];

      for (const spec of triggerSpecs0012) {
        const trg = triggerMap.get(`${spec.table}.${spec.name}`);
        const res = classifyTriggerAgainstSpec(trg, spec);
        m0012Objects.push({
          id: `12:trg:${spec.name}`,
          migrationIdx: 12,
          migrationTag: m0012Tag,
          objectName: spec.name,
          tableName: spec.table,
          kind: 'trigger',
          verdict: res.verdict,
          expectedSummary: `${spec.timing} ${spec.events.join(' OR ')} ON ${spec.table} FOR EACH ${spec.level} EXECUTE ${spec.functionName}()`,
          liveSummary: res.liveSummary,
          differences: res.differences,
        });
      }

      const m0012Data: DataIntegrityFinding[] = [
        {
          id: '0012:dup-phones',
          migrationIdx: 12,
          checkName: 'Canonical phone uniqueness (customers)',
          tableName: 'customers',
          conflictCount: dupCanonicalPhoneGroups,
          status: tableMap.has('customers') ? (dupCanonicalPhoneGroups > 0 ? 'CONFLICT' : 'CLEAN') : 'SKIPPED_TABLE_MISSING',
          severity: dupCanonicalPhoneGroups > 0 ? 'HIGH' : 'LOW',
          summary:
            dupCanonicalPhoneGroups > 0
              ? `${dupCanonicalPhoneGroups} duplicate canonical phone group(s) in customers.`
              : '0 duplicate canonical phone groups.',
          sampleIdentifiers: [],
        },
        {
          id: '0012:dup-resale-slugs',
          migrationIdx: 12,
          checkName: 'Normalized slug uniqueness (resale_listings)',
          tableName: 'resale_listings',
          conflictCount: dupResaleSlugGroups,
          status: tableMap.has('resale_listings') ? (dupResaleSlugGroups > 0 ? 'CONFLICT' : 'CLEAN') : 'SKIPPED_TABLE_MISSING',
          severity: dupResaleSlugGroups > 0 ? 'HIGH' : 'LOW',
          summary:
            dupResaleSlugGroups > 0
              ? `${dupResaleSlugGroups} duplicate normalized slug(s) in resale_listings.`
              : '0 duplicate normalized slugs in resale_listings.',
          sampleIdentifiers: [],
        },
        {
          id: '0012:dup-rental-slugs',
          migrationIdx: 12,
          checkName: 'Normalized slug uniqueness (rental_listings)',
          tableName: 'rental_listings',
          conflictCount: dupRentalSlugGroups,
          status: tableMap.has('rental_listings') ? (dupRentalSlugGroups > 0 ? 'CONFLICT' : 'CLEAN') : 'SKIPPED_TABLE_MISSING',
          severity: dupRentalSlugGroups > 0 ? 'HIGH' : 'LOW',
          summary:
            dupRentalSlugGroups > 0
              ? `${dupRentalSlugGroups} duplicate normalized slug(s) in rental_listings.`
              : '0 duplicate normalized slugs in rental_listings.',
          sampleIdentifiers: [],
        },
      ];

      // Build migration details array (0008..0012)
      const migrationEntries = [
        { idx: 8, tag: m0008Tag, objects: m0008Objects, data: m0008Data },
        { idx: 9, tag: m0009Tag, objects: m0009Objects, data: m0009Data },
        { idx: 10, tag: m0010Tag, objects: m0010Objects, data: m0010Data },
        { idx: 11, tag: m0011Tag, objects: m0011Objects, data: m0011Data },
        { idx: 12, tag: m0012Tag, objects: m0012Objects, data: m0012Data },
      ];

      const migrationDetails: MigrationReconciliationDetail[] = migrationEntries.map((entry) => {
        const journalMig = migrations.find((m) => m.idx === entry.idx);
        const rec = journalMig ? ledgerByWhen.get(journalMig.when) : undefined;
        const inLedger = Boolean(rec);
        const ledgerHashMatch = rec && journalMig ? rec.hash === journalMig.hash : null;

        const verdict = computeMigrationVerdict({
          targetBlocked: false,
          objects: entry.objects,
          dataFindings: entry.data,
        });

        const blockers: string[] = [];
        const warnings: string[] = [];
        const silentSkipRisks: string[] = [];

        for (const obj of entry.objects) {
          if (obj.verdict === 'DIVERGENT' || obj.verdict === 'NOT_VERIFIABLE') {
            blockers.push(`${obj.objectName}: ${obj.differences.join(' ') || obj.verdict}`);
          } else if (obj.verdict === 'PARTIAL' || obj.verdict === 'MISSING') {
            warnings.push(`${obj.objectName}: ${obj.verdict}`);
          }
          if (obj.createIfNotExistsBypassRisk) {
            silentSkipRisks.push(
              `${obj.objectName}: CREATE ... IF NOT EXISTS will silently skip existing table/constraint; divergent definition requires explicit ALTER/repair.`
            );
          }
        }
        for (const df of entry.data) {
          if (df.status === 'CONFLICT') blockers.push(df.summary);
        }

        const recommendedAction =
          verdict === 'SAFE_TO_RECORD'
            ? `All objects match or are equivalent. Eligible for ledger-only reconciliation in a future approved phase (do not record now).`
            : verdict === 'SAFE_TO_APPLY'
              ? `All expected objects are cleanly missing with zero data conflicts; eligible for standard transactional execution in a future approved phase.`
              : verdict === 'REQUIRES_REPAIR'
                ? `Partially applied: inspect missing/partial objects and apply targeted additive/idempotent repair before recording.`
                : `Requires manual review / targeted remediation script before running or recording.`;

        return {
          idx: entry.idx,
          tag: entry.tag,
          inLedger,
          ledgerHashMatch,
          verdict,
          objectCounts: summarizeObjectCounts(entry.objects),
          totalObjects: entry.objects.length,
          objects: entry.objects,
          dataIntegrityFindings: entry.data,
          blockers,
          warnings,
          silentSkipRisks,
          recommendedAction,
        };
      });

      // Build Special Investigations (0009, 0011, 0012)
      const migration0009: Migration0009Investigation = {
        existingObjects: m0009Objects
          .filter((o) => o.verdict !== 'MISSING')
          .map((o) => `${o.objectName} (${o.verdict})`),
        missingObjects: m0009Objects
          .filter((o) => o.verdict === 'MISSING')
          .map((o) => o.objectName),
        mediaAssetsTableExists: tableMap.has('media_assets'),
        customerIdColumnVerdict: obj0009Col.verdict,
        customerIdFkVerdict: obj0009Fk.verdict,
        customerIdFkActualDeleteRule: (obj0009Fk.metadata?.actualDeleteRule as string) ?? null,
        customerIdFkExpectedDeleteRule: 'SET NULL',
        idxCustomerVerdict: obj0009IdxCust.verdict,
        idxEntitySortVerdict: obj0009IdxSort.verdict,
        orphanedMediaCustomerCount,
        orphanedSampleIds: orphanMediaRes.rows.map((r) => maskSafeId(r.id)),
        canCompleteSafely:
          orphanedMediaCustomerCount === 0 &&
          obj0009Col.verdict !== 'DIVERGENT' &&
          obj0009Fk.verdict !== 'DIVERGENT',
        summary: `0009 has ${m0009Objects.filter((o) => o.verdict !== 'MISSING').length}/4 objects present (${m0009Objects.filter((o) => o.verdict === 'MISSING').map((o) => o.objectName).join(', ') || 'none'} missing). Orphaned customer_id rows: ${orphanedMediaCustomerCount}.`,
      };

      const svIdxLive = indexMap.get('uq_site_visits_active_enquiry_slot');
      const migration0011: Migration0011Investigation = {
        siteVisitsTableExists: tableMap.has('site_visits'),
        uqEnquiriesIdempotencyVerdict: obj0011EnqIdx.verdict,
        legacyDuplicateIndexAbsent: !legacyDupIdx,
        uqSiteVisitsActiveSlotVerdict: obj0011SvIdx.verdict,
        variantIndexNamesFound: variantSvIdxNames,
        expectedPredicate: "(status <> 'CANCELLED'::text)",
        actualPredicate: svIdxLive?.predicate ?? null,
        duplicateActiveSlotGroupCount: Number(svSummary.dup_groups),
        duplicateActiveSlotExtraRows: Number(svSummary.extra_rows),
        cancelledVisitCount: Number(svSummary.cancelled_rows),
        duplicateSlotSamples: svDupSampleRes.rows.map((r) => ({
          maskedEnquiryId: maskSafeId(r.enquiry_id),
          preferredDate: r.preferred_date,
          preferredTimeWindow: r.preferred_time_window,
          visitType: r.visit_type,
          activeCount: Number(r.active_count),
        })),
        summary: `0011 site_visits index=${obj0011SvIdx.verdict}, legacy uq_enquiries_idempotency_key_not_null=${legacyDupIdx ? 'PRESENT' : 'ABSENT'}, active duplicate slot groups=${svSummary.dup_groups}.`,
      };

      const nonRestrictExistingFks = fk0012Results
        .filter((r) => {
          const tbl = r.tableName || '';
          const actualRule = (r.metadata?.actualDeleteRule as string | null) ?? null;
          return tableMap.has(tbl) && actualRule !== null && actualRule !== 'RESTRICT';
        })
        .map((r) => ({
          table: r.tableName || '',
          constraintName: (r.metadata?.constraintName as string) || r.objectName,
          actualDeleteRule: (r.metadata?.actualDeleteRule as string) || 'UNKNOWN',
          expectedDeleteRule: 'RESTRICT',
          createIfNotExistsWouldSkip: true,
        }));

      const missingOrDisabledTriggers = triggerSpecs0012
        .map((spec) => {
          const trg = triggerMap.get(`${spec.table}.${spec.name}`);
          return {
            table: spec.table,
            triggerName: spec.name,
            present: Boolean(trg),
            enabledState: trg?.tgenabled ?? null,
          };
        })
        .filter((t) => !t.present || t.enabledState === 'D');

      const functionAudits = [
        { spec: fnPreventModSpec, fn: fnMap.get('prevent_modification'), res: fnPreventModRes },
        { spec: fnPreventTruncSpec, fn: fnMap.get('prevent_truncate'), res: fnPreventTruncRes },
      ].map(({ spec, fn, res }) => ({
        functionName: spec.name,
        present: Boolean(fn),
        verdict: res.verdict,
        volatility: fn ? mapPgVolatility(fn.volatility) : null,
        securityDefiner: fn ? fn.security_definer : null,
        searchPath: fn?.config?.find((c) => c.startsWith('search_path=')) ?? null,
        reason: res.differences.join(' ') || 'Function signature and normalized body verified.',
      }));

      const spatialIndexesStatus = ['idx_resale_listings_spatial', 'idx_rental_listings_spatial'].map(
        (name) => {
          const obj = m0012Objects.find((o) => o.objectName === name);
          const idx = indexMap.get(name);
          return {
            indexName: name,
            present: Boolean(idx),
            verdict: obj?.verdict ?? 'MISSING',
            method: idx?.amname ?? null,
            isValid: Boolean(idx?.indisvalid),
          };
        }
      );

      const rlsSummary = [...tableMap.values()].map((t) => {
        const policies = (policiesByTable.get(t.tablename) || []).map((p) => ({
          policyname: p.policyname,
          permissive: p.permissive,
          cmd: p.cmd,
        }));
        const grants = grantsByTable.get(t.tablename) || [];
        return {
          tableName: t.tablename,
          rlsEnabled: Boolean(t.rowsecurity),
          rlsForced: Boolean(t.forcerowsecurity),
          policyCount: policyCountByTable.get(t.tablename) || 0,
          policies,
          grants,
        };
      });

      // Emit explicit RLS state objects on evidentiary append-only tables so RLS/policy drift surfaces
      for (const tblName of [
        'partner_attestations',
        'property_submission_reviews',
        'customer_partner_audit_history',
      ]) {
        const rlsCheck = classifyRlsAndPoliciesAgainstSpec({
          tableName: tblName,
          tableRow: tableMap.get(tblName),
          policies: policiesByTable.get(tblName) || [],
          expectedRlsEnabled: false,
          expectedRlsForced: false,
        });
        m0012Objects.push({
          id: `12:rls:${tblName}`,
          migrationIdx: 12,
          migrationTag: m0012Tag,
          objectName: `rls_and_policies ${tblName}`,
          tableName: tblName,
          kind: 'rls',
          verdict: rlsCheck.verdict,
          expectedSummary: 'RLS=OFF (backend server-role enforcement), FORCE=NO',
          liveSummary: rlsCheck.liveSummary,
          differences: rlsCheck.differences,
        });
      }

      const whyConflictReported: string[] = [];
      for (const fk of nonRestrictExistingFks) {
        whyConflictReported.push(
          `${fk.table} already exists with FK "${fk.constraintName}" set to ON DELETE ${fk.actualDeleteRule} instead of ON DELETE RESTRICT (CREATE TABLE IF NOT EXISTS in 0012 cannot modify it).`
        );
      }
      for (const trg of missingOrDisabledTriggers) {
        whyConflictReported.push(
          `Trigger ${trg.triggerName} on ${trg.table} is ${trg.present ? `disabled (tgenabled=${trg.enabledState})` : 'MISSING'}.`
        );
      }
      for (const obj of m0012Objects) {
        if (obj.verdict === 'DIVERGENT' || obj.verdict === 'NOT_VERIFIABLE' || obj.verdict === 'PARTIAL' || obj.verdict === 'MISSING') {
          const msg = `${obj.objectName} -> ${obj.verdict}${obj.differences.length ? ` (${obj.differences.join('; ')})` : ''}`;
          if (!whyConflictReported.includes(msg)) whyConflictReported.push(msg);
        }
      }
      for (const df of m0012Data) {
        if (df.status === 'CONFLICT') whyConflictReported.push(df.summary);
      }

      const migration0012: Migration0012Investigation = {
        whyConflictReported,
        nonRestrictExistingFks,
        missingOrDisabledTriggers,
        functionAudits,
        spatialIndexesStatus,
        rlsSummary,
        silentSkipObjects: m0012Objects
          .filter((o) => o.createIfNotExistsBypassRisk)
          .map((o) => o.objectName),
        dataConflicts: m0012Data.filter((d) => d.status === 'CONFLICT').map((d) => d.summary),
      };

      // Overall verdict & Risk Matrix
      const riskMatrix: DiagnosticRiskItem[] = [];
      for (const m of migrationDetails) {
        if (m.verdict === 'REQUIRES_MANUAL_REVIEW') {
          riskMatrix.push({
            code: `MIG_${String(m.idx).padStart(4, '0')}_MANUAL_REVIEW`,
            area: m.tag,
            severity: m.idx === 12 ? 'CRITICAL' : 'HIGH',
            summary: m.blockers.join(' | ') || `${m.tag} has divergent or non-verifiable objects.`,
            remediation: m.recommendedAction,
          });
        } else if (m.verdict === 'REQUIRES_REPAIR') {
          riskMatrix.push({
            code: `MIG_${String(m.idx).padStart(4, '0')}_REPAIR`,
            area: m.tag,
            severity: 'MEDIUM',
            summary: `${m.tag} is partially applied (${m.warnings.slice(0, 4).join(', ')}).`,
            remediation: m.recommendedAction,
          });
        } else if (m.verdict === 'SAFE_TO_RECORD' || m.verdict === 'SAFE_TO_APPLY') {
          riskMatrix.push({
            code: `MIG_${String(m.idx).padStart(4, '0')}_${m.verdict}`,
            area: m.tag,
            severity: 'LOW',
            summary: `${m.tag} is classified as ${m.verdict}.`,
            remediation: m.recommendedAction,
          });
        }
      }

      const overallVerdict: MigrationReconciliationVerdict = migrationDetails.some(
        (m) => m.verdict === 'BLOCKED'
      )
        ? 'BLOCKED'
        : migrationDetails.some((m) => m.verdict === 'REQUIRES_MANUAL_REVIEW')
          ? 'REQUIRES_MANUAL_REVIEW'
          : migrationDetails.some((m) => m.verdict === 'REQUIRES_REPAIR')
            ? 'REQUIRES_REPAIR'
            : migrationDetails.every((m) => m.verdict === 'SAFE_TO_RECORD')
              ? 'SAFE_TO_RECORD'
              : 'SAFE_TO_APPLY';

      const recommendedRecoveryOrder: RecoveryStep[] = migrationDetails.map((m, idx) => ({
        order: idx + 1,
        migrationIdx: m.idx,
        migrationTag: m.tag,
        verdict: m.verdict,
        action: m.recommendedAction,
        prerequisites: idx === 0 ? ['0000–0007 ledger verified'] : [migrationDetails[idx - 1].tag],
        notes:
          m.silentSkipRisks.length > 0
            ? `Caution: ${m.silentSkipRisks.length} object(s) cannot be repaired by CREATE IF NOT EXISTS alone.`
            : m.blockers[0] || 'No material divergence detected.',
      }));

      const appliedCount = migrations.filter((m) => ledgerByWhen.has(m.when)).length;
      const pendingTags = migrations.filter((m) => !ledgerByWhen.has(m.when)).map((m) => m.tag);

      return {
        summary: {
          target: 'Neon Preview (test_DB)',
          targetVerification: 'VERIFIED_PREVIEW',
          databaseConnectionStatus: 'CONNECTED_READ_ONLY',
          productionIsolation: 'ISOLATED_PREVIEW_VERIFIED',
          overallVerdict,
          reconciledAt: new Date().toISOString(),
        },
        targetIdentity: {
          runtimeClassification: safety.runtimeClassification,
          envSource: 'PREVIEW_DATABASE_URL',
          databaseName: identity.database_name,
          postgresVersion: identity.postgres_version,
          serverTimestamp: identity.server_timestamp,
          guards: {
            ...safety,
            targetClassification: undefined,
            readOnlyTransactionVerified: readOnlyVerified,
            rollbackVerified,
            productionEndpointBlocked: true,
            databaseUrlFallbackDisabled: true,
          },
        },
        ledgerSummary: {
          trackingTableExists,
          recordedCount: ledgerRows.length,
          journalCount: migrations.length,
          appliedRange: appliedCount > 0 ? `0000..${String(appliedCount - 1).padStart(4, '0')}` : 'NONE',
          pendingTags,
        },
        migrations: migrationDetails,
        specialInvestigations: {
          migration0009,
          migration0011,
          migration0012,
        },
        riskMatrix,
        recommendedRecoveryOrder,
        capabilitiesAndLimits: {
          canVerify: [
            'Table existence, column names, types, precision/scale, nullability, defaults, generated/identity status, and primary keys',
            'Foreign key column mapping, referenced table/columns, ON DELETE, ON UPDATE, DEFERRABLE, INITIALLY DEFERRED, and NOT VALID status',
            'Index existence, uniqueness, btree/gist method, exact key & INCLUDE column order, ASC/DESC, NULLS FIRST/LAST, predicate presence, indisvalid & indisready',
            'Function existence, signature, return type, volatility, SECURITY DEFINER, proconfig, and normalized PL/pgSQL body tokens',
            'Trigger existence, table attachment, BEFORE/AFTER/INSTEAD OF, ROW/STATEMENT, events (INSERT/UPDATE/DELETE/TRUNCATE), enabled status, and function binding',
            'RLS enablement/force flags, policy counts, and read-only duplicate/orphan data conflict counts',
          ],
          cannotVerifyWithoutManualReview: [
            'Arbitrary PL/pgSQL AST semantic equivalence if a function body was manually altered beyond normalized whitespace/keywords (flagged NOT_VERIFIABLE)',
            'Exact SQL expression tree identity across complex expression indexes when PostgreSQL pg_get_expr rewrites casts/parentheses (requires manual inspection when flagged)',
            'Exact Neon control-plane branch name via SQL alone (verified indirectly via PREVIEW_DATABASE_URL isolation & non-production compute endpoint)',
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
  } catch (err) {
    if (err instanceof DiagnosticTargetBlockedError || err instanceof ReconciliationInProgressError) {
      throw err;
    }
    const safeMsg = redactSecretsInText(err instanceof Error ? err.message : String(err));
    throw new Error(safeMsg);
  } finally {
    if (useConcurrencyGuard) {
      activeLiveReconciliation = false;
    }
  }
}
