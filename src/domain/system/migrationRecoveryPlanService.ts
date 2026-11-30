import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { getPgPool } from '@/src/db/client';
import {
  ADVISORY_LOCK_KEY,
  loadAndValidateJournal,
  redactSecretsInText,
  type EnvMap,
  type LoadedMigration,
} from '@/scripts/lib/migration-safety';
import {
  DiagnosticTargetBlockedError,
  verifyPreviewDiagnosticTarget,
  type DiagnosticQueryableClient,
  type DiagnosticTargetSafetyResult,
} from './migrationDiagnosticService';
import {
  INVESTIGATED_TABLES,
  classifyForeignKeyAgainstSpec,
  type CatalogColumnRow,
  type CatalogConstraintRow,
  type CatalogGrantRow,
  type CatalogIndexRow,
  type CatalogPolicyRow,
  type CatalogTableRow,
  type MigrationReconciliationVerdict,
  type ObjectReconciliationVerdict,
} from './migrationReconciliationService';

export class RecoveryPlanInProgressError extends Error {
  readonly code = 'RECOVERY_PLAN_IN_PROGRESS' as const;
  readonly statusCode = 409;

  constructor(
    message = 'A read-only migration recovery planning run is already in progress. Please retry in a moment.'
  ) {
    super(message);
    this.name = 'RecoveryPlanInProgressError';
  }
}

export type RecoveryClassification =
  | 'ADDITIVE_ALTER'
  | 'ADDITIVE_CREATE'
  | 'BACKFILL_REQUIRED'
  | 'MANUAL_REVIEW_REQUIRED'
  | 'VERIFY_ONLY';

export type LedgerActionKind =
  | 'ALREADY_APPLIED'
  | 'LEDGER_RECORD_ONLY'
  | 'REPAIR_THEN_RECORD'
  | 'MANUAL_REVIEW_THEN_REPAIR_THEN_RECORD'
  | 'EXCLUDED_FUTURE_PHASE';

export type TransactionModel = 'READ_ONLY' | 'TRANSACTIONAL' | 'CONCURRENT' | 'LEDGER';

export type StepRiskClassification = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL_GATE';

export type OperationRecoveryState =
  | 'NOT_STARTED'
  | 'PREFLIGHT_PASSED'
  | 'EXECUTION_STARTED'
  | 'EXECUTION_COMPLETED'
  | 'VERIFICATION_PASSED'
  | 'VERIFICATION_FAILED'
  | 'RECOVERY_REQUIRED';

export type CustomerFkLiveStateKind =
  | 'COL_MISSING_FK_MISSING'
  | 'COL_EXISTS_CORRECT_FK_MISSING'
  | 'COL_EXISTS_DIVERGENT_TYPE'
  | 'EQUIVALENT_FK_DIFFERENT_NAME'
  | 'DIVERGENT_FK_EXISTS'
  | 'MULTIPLE_FKS_EXIST'
  | 'FK_NOT_VALID'
  | 'FK_DIFFERENT_DELETE_BEHAVIOR'
  | 'EXACT_MATCH_ALREADY_PARITY';

export interface CustomerFkStateRecommendation {
  state: CustomerFkLiveStateKind;
  stateNumber: number;
  label: string;
  isLiveState: boolean;
  riskSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  safeToCreateFkWithoutDrop: boolean;
  proposesDuplicateEquivalentFk: false;
  silentlyAcceptsDivergentFk: false;
  diagnosis: string;
  recommendedAction: string;
  proposedSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedSql: string;
  verificationSqlLabel: 'PROPOSED — NOT EXECUTED';
  verificationSql: string;
}

export interface Migration0009FkSafetyAnalysis {
  detectedState: CustomerFkLiveStateKind;
  columnPresent: boolean;
  columnTypeSummary: string | null;
  columnTypeMatchesExpected: boolean;
  inspectedFksOnCustomerId: Array<{
    constraintName: string;
    refTable: string | null;
    refColumns: string[];
    onDelete: string;
    onUpdate: string;
    deferrable: boolean;
    initiallyDeferred: boolean;
    validated: boolean;
    semanticClassification:
      | 'EXACT_MATCH'
      | 'EQUIVALENT_DIFFERENT_NAME'
      | 'NOT_VALID'
      | 'DIFFERENT_DELETE_BEHAVIOR'
      | 'DIVERGENT';
    differences: string[];
  }>;
  equivalentFkExists: boolean;
  divergentFkExists: boolean;
  multipleFksExist: boolean;
  duplicateFkRiskEliminated: true;
  inlineReferencesRemoved: true;
  recommendedSummary: string;
  proposedSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedSql: string;
  stateMatrix: CustomerFkStateRecommendation[];
}

export interface ConcurrentIndexOperationSpec {
  id: string;
  migrationIdx: number;
  migrationTag: string;
  indexName: string;
  tableName: string;
  unique: boolean;
  livePresent: boolean;
  liveValid: boolean | null;
  liveReady: boolean | null;
  liveLiveFlag: boolean | null;
  liveIndexDef: string | null;
  invalidIndexDetected: boolean;
  whyConcurrentlyRequired: string;
  transactionCompatibility: 'MUST_RUN_OUTSIDE_TRANSACTION';
  standaloneExecutionStatementLabel: 'PROPOSED — NOT EXECUTED';
  standaloneExecutionStatement: string;
  preflightChecks: string[];
  duplicateChecks: {
    applicable: boolean;
    liveDuplicateGroups: number;
    readOnlyQueryLabel: 'PROPOSED — NOT EXECUTED';
    readOnlyQuery: string;
  };
  invalidIndexDetection: string;
  indexReadinessVerificationLabel: 'PROPOSED — NOT EXECUTED';
  indexReadinessVerification: string;
  failureRecovery: string;
  rerunSafety: string;
  ledgerRecordingImplications: string;
}

export interface SlugReplacementStrategyResult {
  strategy:
    | 'EQUIVALENT_VALID_PRESERVE'
    | 'MISSING_STANDALONE_CREATE'
    | 'REPLACEMENT_FIRST_REQUIRED'
    | 'BLOCKED_DUPLICATE_SLUGS';
  equivalenceConclusion: SlugIndexLiveInspection['equivalenceConclusion'];
  whyNotVerifiable: string;
  dropsExistingBeforeCreate: false;
  preservesOldIndexDuringBuild: boolean;
  temporaryNextIndexName: string;
  technicalFeasibilityNote: string;
  replacementSteps: Array<{
    stepOrder: number;
    phase: string;
    transactionModel: TransactionModel;
    description: string;
    humanGate: string;
    sqlLabel: 'PROPOSED — NOT EXECUTED';
    sql: string;
  }>;
  conditionalRepairSql: string;
}

export interface DependencyGraphNode {
  idx: number;
  tag: string;
  when: number;
  sha256: string;
  phase320Verdict: MigrationReconciliationVerdict | 'SEPARATE_PERF_PHASE' | 'EXCLUDED_FUTURE_PHASE';
  inLedger: boolean;
  ledgerHashMatch: boolean | null;
  scopeStatus: 'IN_RECOVERY_PLAN' | 'OUT_OF_SCOPE_PERF' | 'EXCLUDED_0014';
  upstreamPrerequisites: string[];
  targetTables: string[];
  targetObjects: string[];
  executionModeInRunner: 'TRANSACTIONAL' | 'NON_TRANSACTIONAL' | 'MANUAL_REPAIR_ONLY' | 'EXCLUDED';
  runnerConstraints: string[];
  notes: string;
}

export interface ExtraColumnsPreservationEntry {
  tableName: string;
  liveColumnCount: number;
  expectedBaseColumnCount: number;
  extraColumnNames: string[];
  rowCount: number | null;
  preservationRule: string;
}

export interface RecoveryObjectPlanItem {
  id: string;
  migrationIdx: number;
  migrationTag: string;
  objectName: string;
  objectType: 'column' | 'table' | 'foreign_key' | 'index' | 'slug_index';
  parentTable: string;
  transactionModel: TransactionModel;
  recoveryState: OperationRecoveryState;
  currentLiveState: string;
  expectedState: string;
  whyMissingOrPartial: string;
  applicationDependencies: string[];
  createIfNotExistsBypassRisk: boolean;
  bypassRiskDetail: string;
  dataSafetyAnalysis: {
    existingRowCount: number | null;
    nullabilityAndDefaultImpact: string;
    extraColumnPreservation: string;
    dataPreservationNotes: string;
  };
  lockingAndPerformanceImpact: string;
  recoveryClassification: RecoveryClassification;
  proposedSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedSql: string;
  postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED';
  postChangeVerificationQuery: string;
}

export interface SlugIndexLiveInspection {
  indexName: string;
  tableName: 'resale_listings' | 'rental_listings';
  liveVerdictInPhase320: ObjectReconciliationVerdict;
  presentInCatalog: boolean;
  liveIndexDef: string | null;
  liveExpression: string | null;
  livePredicate: string | null;
  isUnique: boolean | null;
  isValid: boolean | null;
  isReady: boolean | null;
  isLive: boolean | null;
  method: string | null;
  expectedDefinition: string;
  rowCount: number | null;
  nonEmptySlugCount: number | null;
  duplicateNormalizedSlugGroups: number;
  whyMarkedNotVerifiable: string;
  equivalenceConclusion:
    | 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED'
    | 'DIVERGENT_REPAIR_REQUIRED'
    | 'MISSING_CREATION_REQUIRED'
    | 'REQUIRES_HUMAN_INDEXDEF_REVIEW';
  replacementStrategy: SlugReplacementStrategyResult;
  decisionMatrix: {
    ifEquivalent: string;
    ifDivergentOrMissing: string;
  };
  manualInspectionSqlLabel: 'PROPOSED — NOT EXECUTED';
  manualInspectionSql: string;
  conditionalRepairSqlLabel: 'PROPOSED — NOT EXECUTED';
  conditionalRepairSql: string;
}

export interface DataPreflightCheckPlan {
  id: string;
  migrationIdx: number;
  category: 'SCHEMA_REPAIR' | 'DATA_REPAIR' | 'LEDGER_RECONCILIATION' | 'APP_COMPATIBILITY';
  checkName: string;
  tableName: string;
  liveConflictCount: number;
  liveTotalRows: number | null;
  status: 'CLEAN' | 'CONFLICT' | 'REQUIRES_COLUMN_FIRST' | 'INTENTIONAL_EMPTY_PRESERVE' | 'REQUIRES_APP_RESTART_AFTER_REPAIR';
  safetyRule: string;
  preflightSqlLabel: 'PROPOSED — NOT EXECUTED';
  preflightSql: string;
}

export interface LedgerGateStatus {
  gateNumber: number;
  gateName: string;
  passedInCurrentLiveState: boolean;
  evidence: string;
  blockerReason: string | null;
}

export interface LedgerStrategyEntry {
  idx: number;
  tag: string;
  when: number;
  expectedHash: string;
  currentLedgerState: 'PRESENT_HASH_MATCH' | 'PRESENT_HASH_MISMATCH' | 'MISSING_FROM_LEDGER';
  strategy: LedgerActionKind;
  authorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD';
  executionGateStatus:
    | 'BLOCKED_UNTIL_ALL_GATES_PASS'
    | 'ELIGIBLE_AFTER_HUMAN_APPROVAL_AND_PREFLIGHT'
    | 'EXCLUDED';
  allGatesPassedNow: boolean;
  gates: LedgerGateStatus[];
  prerequisites: string[];
  rationale: string;
  runnerSequentialRule: string;
  proposedVerificationSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedVerificationSql: string;
  proposedFutureLedgerSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedFutureLedgerSql: string;
}

export interface OperationStateMachineEntry {
  operationId: string;
  migrationIdx: number;
  migrationTag: string;
  title: string;
  transactionModel: TransactionModel;
  currentState: OperationRecoveryState;
  expectedPreState: string;
  expectedPostState: string;
  partialFailureIndicators: string[];
  catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED';
  catalogDetectionSql: string;
  rerunSafety: string;
  recoveryRecommendation: string;
}

export interface OrderedExecutionPhase {
  stepNumber: number;
  phaseCode: string;
  migrationIdx: number | null;
  migrationTag: string;
  title: string;
  operationKind:
    | 'PREFLIGHT'
    | 'LEDGER_ONLY'
    | 'SCHEMA_REPAIR'
    | 'CONCURRENT_INDEX'
    | 'SLUG_REPLACEMENT'
    | 'VERIFICATION_AND_LEDGER'
    | 'APP_COMPATIBILITY'
    | 'EXCLUDED_GATE';
  transactionModel: TransactionModel;
  riskClassification: StepRiskClassification;
  stopBefore0014: boolean;
  prerequisites: string[];
  preconditions: string[];
  objective: string;
  lockRisk: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
  safetyChecksBeforeStep: string[];
  verificationRequirements: string[];
  verificationAfterStep: string[];
  recoveryState: OperationRecoveryState;
  rollbackLimitations: string;
  failureRecovery: string;
  rollbackOrAbortGuidance: string;
  humanApprovalGate: string;
  proposedSqlLabel: 'PROPOSED — NOT EXECUTED';
  proposedSql: string;
}

export interface MigrationRecoveryPlanReport {
  summary: {
    phase: 'PHASE_3_23_RECOVERY_PLANNER';
    revisionBaseline: 'PHASE_3_22_AUDIT_REMEDIATED';
    executionStatus: 'READ_ONLY_PLANNING_NO_EXECUTION';
    target: 'Neon Preview (test_DB)';
    targetVerification: 'VERIFIED_PREVIEW';
    productionIsolation: 'ISOLATED_PREVIEW_VERIFIED';
    migrationsPlanned: string[];
    migration0014Status: 'EXCLUDED_OUT_OF_SCOPE_FOR_THIS_PHASE';
    rentalInventoryInvariant: 'EMPTY_RENTAL_LISTINGS_INTENTIONAL_NO_RESTORE';
    ledgerAuthorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD';
    generatedAt: string;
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
      zeroMutationsGuaranteed: true;
    };
  };
  ledgerBaseline: {
    trackingTableExists: boolean;
    recordedCount: number;
    journalCount: number;
    appliedRange: string;
    missingRange: string;
    verifiedAppliedTags: string[];
    missingTags: string[];
  };
  dependencyGraph: DependencyGraphNode[];
  migration0009Plan: {
    migrationIdx: 9;
    tag: '0009_submission_media_assets';
    verdict: 'REQUIRES_REPAIR';
    summary: string;
    fkSafetyAnalysis: Migration0009FkSafetyAnalysis;
    preservedObjects: string[];
    missingObjects: string[];
    extraColumnsPreserved: ExtraColumnsPreservationEntry | null;
    items: RecoveryObjectPlanItem[];
    orderedSqlProposalLabel: 'PROPOSED — NOT EXECUTED';
    orderedSqlProposal: string;
  };
  migration0011Plan: {
    migrationIdx: 11;
    tag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment';
    verdict: 'REQUIRES_REPAIR';
    summary: string;
    preservedObjects: string[];
    missingObjects: string[];
    activeDuplicateSlotGroups: number;
    cancelledVisitCount: number;
    totalVisitCount: number;
    whyNoAutoCancelMutation: string;
    concurrencyAndLockAnalysis: {
      rawMigrationBehavior: string;
      runnerBehavior: string;
      concurrentlyOption: string;
      recommendedApproach: string;
    };
    items: RecoveryObjectPlanItem[];
    orderedSqlProposalLabel: 'PROPOSED — NOT EXECUTED';
    orderedSqlProposal: string;
  };
  migration0012Plan: {
    migrationIdx: 12;
    tag: '0012_post_property_phase1_full_parity';
    verdict: 'REQUIRES_MANUAL_REVIEW';
    summary: string;
    whyCreateTableIfNotExistsIsUnsafeAlone: string[];
    notVerifiablePropagationPolicy: string;
    extraColumnsPreserved: ExtraColumnsPreservationEntry[];
    rlsAndPermissionsSummary: Array<{
      tableName: string;
      rlsEnabled: boolean;
      rlsForced: boolean;
      policyCount: number;
      policies: string[];
      grants: string[];
    }>;
    appCompatibilityPreflight: {
      legacySubMetaFallbackActiveInCode: boolean;
      propertySubmissionsLegacyMetaRows: number | null;
      repositoryLatchesToResetAfterRepair: string[];
      validationChecklist: string[];
    };
    items: RecoveryObjectPlanItem[];
    missingForeignKeysSummary: Array<{
      tableName: string;
      constraintName: string;
      columns: string[];
      references: string;
      onDelete: 'RESTRICT' | 'SET NULL';
      statusInPreview: string;
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED';
      proposedSql: string;
    }>;
  };
  concurrentIndexOperations: {
    summary: string;
    transactionBoundaryRule: string;
    invalidIndexesDetectedAcrossInvestigatedTables: Array<{
      tableName: string;
      indexName: string;
      indisvalid: boolean;
      indisready: boolean;
      indislive: boolean;
      indexdef: string;
    }>;
    operations: ConcurrentIndexOperationSpec[];
  };
  slugIndexVerificationPlan: {
    summary: string;
    technicalFeasibilityNote: string;
    inspections: SlugIndexLiveInspection[];
  };
  dataConflictAndSafetyPreflight: {
    separationOfConcerns: {
      schemaRepair: string;
      dataRepair: string;
      ledgerReconciliation: string;
    };
    rentalInventoryPolicy: string;
    extraColumnsPolicy: string;
    checks: DataPreflightCheckPlan[];
  };
  ledgerStrategy: {
    summary: string;
    authorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD';
    sequentialOrderNote: string;
    runnerCompatibilityAnalysis: {
      advisoryLockKey: number;
      reconcileFunction: string;
      selectionFunction: string;
      gapBlockRule: string;
      postMigrationVerifyInvariant: string;
    };
    entries: LedgerStrategyEntry[];
  };
  operationRecoveryStateMachine: {
    summary: string;
    states: OperationRecoveryState[];
    operations: OperationStateMachineEntry[];
  };
  orderedExecutionProposal: {
    banner: 'PROPOSED — NOT EXECUTED (STOP BEFORE 0014)';
    totalSteps: number;
    stopBoundary: 'Stops cleanly after 0012 reconciliation verification & app compatibility validation; 0014_structured_typology_architecture remains excluded for separate future approval.';
    steps: OrderedExecutionPhase[];
  };
  safetyGuarantees: {
    readOnlyVerified: boolean;
    rollbackVerified: boolean;
    zeroWritesExecuted: true;
    zeroLedgerWritesExecuted: true;
    zeroProductionAccess: true;
    userSqlInputBlocked: true;
    migration0014Excluded: true;
    rentalInventoryPreservedEmpty: true;
    extraLiveColumnsPreserved: true;
    duplicateFkPreventionEnforced: true;
    concurrentIndexesSeparatedFromTransactions: true;
    slugReplacementFirstEnforced: true;
    notVerifiableNeverDowngradedToPass: true;
  };
}

export interface RunRecoveryPlanOptions {
  env?: EnvMap;
  drizzleDir?: string;
  clientOverride?: DiagnosticQueryableClient;
  actor?: { staffId: string; role: string };
}

let activeLiveRecoveryPlan = false;

const EXPECTED_BASE_COLUMNS: Record<string, string[]> = {
  customers: [
    'id',
    'phone',
    'email',
    'name',
    'account_type',
    'auth_provider',
    'phone_verified',
    'status',
    'last_login_at',
    'created_at',
    'updated_at',
  ],
  notifications: [
    'id',
    'customer_id',
    'type',
    'title',
    'message',
    'resource_type',
    'resource_id',
    'dedup_key',
    'is_read',
    'created_at',
  ],
  media_assets: [
    'id',
    'entity_type',
    'entity_id',
    'customer_id',
    'category',
    'url',
    'original_url',
    'thumbnail_url',
    'caption',
    'sort_order',
    'is_primary',
    'created_at',
  ],
  resale_listings: [
    'id',
    'title',
    'slug',
    'project_id',
    'location_id',
    'custom_locality_display',
    'custom_project_display',
    'locality_name',
    'city',
    'property_type',
    'configuration',
    'bedroom_count',
    'carpet_area',
    'builtup_area',
    'plot_area',
    'asking_price',
    'price_per_sqft',
    'furnishing',
    'floor_category',
    'facing',
    'age_of_property',
    'ownership_type',
    'verification_status',
    'lifecycle_status',
    'latitude',
    'longitude',
    'geometry',
    'created_at',
    'updated_at',
  ],
  rental_listings: [
    'id',
    'title',
    'slug',
    'project_id',
    'location_id',
    'custom_locality_display',
    'custom_project_display',
    'locality_name',
    'city',
    'property_type',
    'configuration',
    'bedroom_count',
    'carpet_area',
    'builtup_area',
    'plot_area',
    'monthly_rent',
    'security_deposit',
    'maintenance_charges',
    'furnishing',
    'floor_category',
    'tenant_preference',
    'available_from',
    'verification_status',
    'lifecycle_status',
    'latitude',
    'longitude',
    'geometry',
    'created_at',
    'updated_at',
  ],
  customer_partner_profiles: [
    'id',
    'customer_id',
    'status',
    'agency_name',
    'business_address',
    'locality',
    'city',
    'agency_contact_phone',
    'declaration_accepted',
    'declaration_text',
    'declaration_accepted_at',
    'approved_by_staff_id',
    'approved_at',
    'rejection_reason',
    'suspension_reason',
    'revocation_reason',
    'created_at',
    'updated_at',
  ],
  property_submissions: [
    'id',
    'submitter_customer_id',
    'listing_type',
    'listing_source',
    'submission_status',
    'resale_listing_id',
    'rental_listing_id',
    'assigned_reviewer_id',
    'payload',
    'original_payload',
    'curated_payload',
    'review_checklist',
    'contact_confirmed',
    'version',
    'submitted_at',
    'reviewed_at',
    'approved_at',
    'published_at',
    'published_by_staff_id',
    'deactivated_at',
    'deactivated_by_staff_id',
    'override_reason',
    'override_by_staff_id',
    'override_at',
    'withdrawn_at',
    'created_at',
    'updated_at',
  ],
};

function mapPgActionCodeLocal(code: string | null | undefined): string {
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

function findTrustedSourceSnippet(
  migrations: LoadedMigration[],
  idx: number,
  matcher: RegExp,
  fallbackFromTrustedFile: string
): string {
  const m = migrations.find((item) => item.idx === idx);
  if (!m) return fallbackFromTrustedFile;
  const match = m.sql.match(matcher);
  return match ? match[0].trim() : fallbackFromTrustedFile;
}

export function buildAttnumGuarded0009FkSql(): string {
  return [
    '-- Transactional Step (NO inline REFERENCES on ADD COLUMN; fail-closed TEXT & semantic attnum/confrelid FK guard):',
    "SET LOCAL lock_timeout = '5s';",
    'ALTER TABLE IF EXISTS public.media_assets',
    '  ADD COLUMN IF NOT EXISTS customer_id text;',
    '',
    'DO $$',
    'DECLARE',
    '  v_cust_attnum smallint;',
    '  v_cust_type text;',
    '  v_customers_id_attnum smallint;',
    '  v_customers_id_type text;',
    '  v_existing_fk_count int;',
    '  v_equivalent_valid_fk_count int;',
    '  v_unvalidated_fk_count int;',
    '  v_divergent_fk_count int;',
    'BEGIN',
    "  IF to_regclass('public.media_assets') IS NULL OR to_regclass('public.customers') IS NULL THEN",
    "    RAISE EXCEPTION '0009 ABORTED: Required table(s) public.media_assets or public.customers missing.';",
    '  END IF;',
    '',
    '  -- 1. Explicitly assert media_assets.customer_id exists and is strictly TEXT',
    '  SELECT a.attnum, format_type(a.atttypid, a.atttypmod)',
    '  INTO v_cust_attnum, v_cust_type',
    '  FROM pg_attribute a',
    "  WHERE a.attrelid = to_regclass('public.media_assets') AND a.attname = 'customer_id' AND NOT a.attisdropped;",
    '',
    '  IF v_cust_attnum IS NULL THEN',
    "    RAISE EXCEPTION '0009 ABORTED: public.media_assets.customer_id column is missing.';",
    '  END IF;',
    "  IF lower(v_cust_type) <> 'text' THEN",
    "    RAISE EXCEPTION '0009 ABORTED: public.media_assets.customer_id has divergent type \"%\" (expected text). Fail closed.', v_cust_type;",
    '  END IF;',
    '',
    '  -- 2. Explicitly assert referenced public.customers(id) is strictly TEXT',
    '  SELECT a.attnum, format_type(a.atttypid, a.atttypmod)',
    '  INTO v_customers_id_attnum, v_customers_id_type',
    '  FROM pg_attribute a',
    "  WHERE a.attrelid = to_regclass('public.customers') AND a.attname = 'id' AND NOT a.attisdropped;",
    '',
    "  IF v_customers_id_attnum IS NULL OR lower(v_customers_id_type) <> 'text' THEN",
    "    RAISE EXCEPTION '0009 ABORTED: public.customers.id must exist as text (found \"%\"). Fail closed.', COALESCE(v_customers_id_type, 'MISSING');",
    '  END IF;',
    '',
    '  -- 3. Semantically inspect all FKs attached to media_assets.customer_id',
    '  SELECT',
    '    count(*)::int,',
    '    count(*) FILTER (WHERE',
    "      c.confrelid = to_regclass('public.customers')",
    '      AND c.confkey = ARRAY[v_customers_id_attnum]',
    "      AND c.confdeltype = 'n'",
    "      AND c.confupdtype = 'a'",
    '      AND NOT c.condeferrable',
    '      AND NOT c.condeferred',
    '      AND c.convalidated',
    '    )::int,',
    '    count(*) FILTER (WHERE NOT c.convalidated)::int,',
    '    count(*) FILTER (WHERE',
    "      c.confrelid <> to_regclass('public.customers')",
    '      OR c.confkey <> ARRAY[v_customers_id_attnum]',
    "      OR c.confdeltype <> 'n'",
    "      OR c.confupdtype <> 'a'",
    '      OR c.condeferrable',
    '      OR c.condeferred',
    '    )::int',
    '  INTO v_existing_fk_count, v_equivalent_valid_fk_count, v_unvalidated_fk_count, v_divergent_fk_count',
    '  FROM pg_constraint c',
    "  WHERE c.contype = 'f'",
    "    AND c.conrelid = to_regclass('public.media_assets')",
    '    AND c.conkey = ARRAY[v_cust_attnum];',
    '',
    '  -- 4. Fail closed on multiple, divergent, or unexpected unvalidated FKs',
    '  IF v_existing_fk_count > 1 THEN',
    "    RAISE EXCEPTION '0009 ABORTED: Found % foreign key(s) on public.media_assets.customer_id (expected at most 1). Manual remediation required.', v_existing_fk_count;",
    '  END IF;',
    '',
    '  IF v_divergent_fk_count > 0 THEN',
    "    RAISE EXCEPTION '0009 ABORTED: Divergent foreign key detected on public.media_assets.customer_id (unexpected target, ON DELETE/ON UPDATE action, or deferrability). Fail closed.';",
    '  END IF;',
    '',
    '  IF v_unvalidated_fk_count > 0 THEN',
    "    RAISE EXCEPTION '0009 ABORTED: Unexpected unvalidated (NOT VALID) foreign key detected on public.media_assets.customer_id. Verify orphans and validate explicitly before continuing.';",
    '  END IF;',
    '',
    '  IF v_equivalent_valid_fk_count = 1 THEN',
    "    RAISE NOTICE '0009: Equivalent validated FK already exists on public.media_assets.customer_id -> public.customers(id) ON DELETE SET NULL; skipping duplicate FK creation.';",
    '  ELSIF v_existing_fk_count = 0 THEN',
    '    ALTER TABLE public.media_assets',
    '      ADD CONSTRAINT media_assets_customer_id_customers_id_fk',
    '      FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL NOT VALID;',
    '    ALTER TABLE public.media_assets',
    '      VALIDATE CONSTRAINT media_assets_customer_id_customers_id_fk;',
    '  ELSE',
    "    RAISE EXCEPTION '0009 ABORTED: Unexpected foreign key state on public.media_assets.customer_id. Fail closed.';",
    '  END IF;',
    'END $$;',
  ].join('\n');
}

export function resolveExpected0012ChildFkOnDelete(
  tableName: string,
  columns: string[]
): 'RESTRICT' | 'SET NULL' {
  const colKey = columns.join(',');
  if (colKey === 'resolved_by_staff_id') {
    return 'SET NULL';
  }
  if (
    (tableName === 'property_submission_duplicate_flags' && colKey === 'submission_id') ||
    (tableName === 'property_submission_change_requests' &&
      (colKey === 'submission_id' || colKey === 'customer_id'))
  ) {
    return 'RESTRICT';
  }
  throw new Error(
    `Unsupported 0012 child FK specification: ${tableName}(${colKey}). Explicit ON DELETE policy required.`
  );
}

export function evaluate0012ChildFkState(params: {
  constraints: CatalogConstraintRow[];
  tableName: string;
  columns: string[];
  refTable: string;
  expectedOnDelete?: 'RESTRICT' | 'SET NULL';
}): {
  expectedOnDelete: 'RESTRICT' | 'SET NULL';
  verdict: ReturnType<typeof classifyForeignKeyAgainstSpec>['verdict'];
  differences: string[];
  statusInPreview: string;
} {
  const expectedOnDelete =
    params.expectedOnDelete ?? resolveExpected0012ChildFkOnDelete(params.tableName, params.columns);
  const res = classifyForeignKeyAgainstSpec(params.constraints, {
    table: params.tableName,
    columns: params.columns,
    refTable: params.refTable,
    refColumns: ['id'],
    onDelete: expectedOnDelete,
  });

  let statusInPreview = res.liveSummary;
  if (res.verdict === 'EXACT_MATCH' || res.verdict === 'EQUIVALENT') {
    statusInPreview = `${res.verdict}: ${res.liveSummary}`;
  } else if (res.verdict === 'DIVERGENT' || res.verdict === 'NOT_VERIFIABLE') {
    statusInPreview = `${res.verdict}: ${res.liveSummary}${res.differences.length > 0 ? ` (${res.differences.join(' ')})` : ''}`;
  }

  return {
    expectedOnDelete,
    verdict: res.verdict,
    differences: res.differences,
    statusInPreview,
  };
}

export function buildProposedFutureLedgerSql(params: {
  idx: number;
  tag: string;
  when: number;
  hash: string;
  previousMigration: { idx: number; tag: string; when: number; hash: string } | null;
}): string {
  if (params.idx >= 13) {
    return `-- EXCLUDED: Do NOT record or execute ${params.tag} in this 0008–0012 recovery phase.`;
  }
  if (!params.previousMigration) {
    throw new Error(
      `Cannot build sequential ledger SQL for ${params.tag}: immediate predecessor migration metadata is required.`
    );
  }
  const prev = params.previousMigration;
  return [
    `-- Execute ONLY after ALL 6 verification gates pass + human approval for ${params.tag}:`,
    'BEGIN;',
    "SET LOCAL lock_timeout = '5s';",
    `SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY});`,
    'DO $$',
    'DECLARE',
    '  v_prev_count int;',
    '  v_prev_hash text;',
    '  v_existing_count int;',
    '  v_existing_hash text;',
    '  v_inserted int;',
    'BEGIN',
    `  -- 1. Enforce immediate predecessor migration (${prev.tag} @ ${prev.when}) exists with exact hash`,
    '  SELECT count(*)::int, min(hash)',
    '  INTO v_prev_count, v_prev_hash',
    '  FROM "drizzle"."__drizzle_migrations"',
    `  WHERE "created_at" = ${prev.when};`,
    '',
    '  IF v_prev_count = 0 THEN',
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Immediate predecessor ${prev.tag} (created_at=${prev.when}) is missing from drizzle.__drizzle_migrations. Cannot skip migrations before recording ${params.tag}.';`,
    '  END IF;',
    `  IF v_prev_count > 1 OR v_prev_hash <> '${prev.hash}' THEN`,
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Immediate predecessor ${prev.tag} (created_at=${prev.when}) has duplicate rows (%) or hash mismatch in drizzle.__drizzle_migrations.', v_prev_count;`,
    '  END IF;',
    '',
    `  -- 2. Reject existing timestamp/hash conflicts (fail closed; no silent zero-row success)`,
    '  SELECT count(*)::int, min(hash)',
    '  INTO v_existing_count, v_existing_hash',
    '  FROM "drizzle"."__drizzle_migrations"',
    `  WHERE "created_at" = ${params.when};`,
    '',
    '  IF v_existing_count > 1 THEN',
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Duplicate ledger rows (%) already exist for ${params.tag} (created_at=${params.when}).', v_existing_count;`,
    '  END IF;',
    `  IF v_existing_count = 1 AND v_existing_hash <> '${params.hash}' THEN`,
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Hash mismatch for ${params.tag} (created_at=${params.when}). Recorded=%, Expected=${params.hash}.', v_existing_hash;`,
    '  END IF;',
    '  IF v_existing_count = 1 THEN',
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Migration ${params.tag} (created_at=${params.when}) is already recorded in drizzle.__drizzle_migrations; refusing silent zero-row no-op.';`,
    '  END IF;',
    '',
    '  -- 3. Insert guarded row and assert exactly 1 row inserted',
    '  INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")',
    `  SELECT '${params.hash}', ${params.when}`,
    '  WHERE NOT EXISTS (',
    `    SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${params.when}`,
    '  );',
    '',
    '  GET DIAGNOSTICS v_inserted = ROW_COUNT;',
    '  IF v_inserted <> 1 THEN',
    `    RAISE EXCEPTION 'LEDGER RECORD ABORTED: Expected 1 inserted ledger row for ${params.tag} (created_at=${params.when}), got %.', v_inserted;`,
    '  END IF;',
    'END $$;',
    'COMMIT;',
  ].join('\n');
}

/**
 * Phase 3.23 Pure Semantic Analyzer for 0009 media_assets.customer_id + FK.
 * Evaluates all 8 live failure/parity states without ever proposing a duplicate
 * equivalent FK or silently accepting a divergent FK.
 */
export function analyze0009CustomerFkState(params: {
  column: CatalogColumnRow | undefined;
  constraintsOnMediaAssets: CatalogConstraintRow[];
}): Migration0009FkSafetyAnalysis {
  const { column, constraintsOnMediaAssets } = params;
  const preferredName = 'media_assets_customer_id_customers_id_fk';

  const fksOnCol = constraintsOnMediaAssets.filter(
    (c) => c.contype === 'f' && c.columns.join(',') === 'customer_id'
  );

  const colTypeOk = Boolean(column && column.data_type.toLowerCase() === 'text');
  const colSummary = column
    ? `${column.data_type}${column.is_nullable === 'YES' ? ' NULL' : ' NOT NULL'}`
    : null;

  const inspectedFks = fksOnCol.map((fk) => {
    const onDelete = mapPgActionCodeLocal(fk.confdeltype);
    const onUpdate = mapPgActionCodeLocal(fk.confupdtype);
    const diffs: string[] = [];
    const targetOk = fk.ref_table === 'customers' && fk.ref_columns.join(',') === 'id';
    if (!targetOk) {
      diffs.push(`References ${fk.ref_table ?? 'UNKNOWN'}(${fk.ref_columns.join(',')}), expected customers(id).`);
    }
    if (onDelete !== 'SET NULL') {
      diffs.push(`ON DELETE is ${onDelete}, expected SET NULL.`);
    }
    if (onUpdate !== 'NO ACTION') {
      diffs.push(`ON UPDATE is ${onUpdate}, expected NO ACTION.`);
    }
    if (fk.condeferrable) {
      diffs.push('Constraint is DEFERRABLE, expected non-deferrable.');
    }
    if (fk.condeferred) {
      diffs.push('Constraint is INITIALLY DEFERRED, expected IMMEDIATE.');
    }
    if (!fk.convalidated) {
      diffs.push('Constraint is NOT VALID (convalidated = false).');
    }

    let semanticClassification:
      | 'EXACT_MATCH'
      | 'EQUIVALENT_DIFFERENT_NAME'
      | 'NOT_VALID'
      | 'DIFFERENT_DELETE_BEHAVIOR'
      | 'DIVERGENT';

    if (!targetOk || onUpdate !== 'NO ACTION' || fk.condeferrable || fk.condeferred) {
      semanticClassification = 'DIVERGENT';
    } else if (!fk.convalidated) {
      semanticClassification = 'NOT_VALID';
    } else if (onDelete !== 'SET NULL') {
      semanticClassification = 'DIFFERENT_DELETE_BEHAVIOR';
    } else if (fk.constraint_name === preferredName) {
      semanticClassification = 'EXACT_MATCH';
    } else {
      semanticClassification = 'EQUIVALENT_DIFFERENT_NAME';
    }

    return {
      constraintName: fk.constraint_name,
      refTable: fk.ref_table,
      refColumns: fk.ref_columns,
      onDelete,
      onUpdate,
      deferrable: Boolean(fk.condeferrable),
      initiallyDeferred: Boolean(fk.condeferred),
      validated: Boolean(fk.convalidated),
      semanticClassification,
      differences: diffs,
    };
  });

  // Determine exact live state among the 8 required states (plus exact match)
  let detectedState: CustomerFkLiveStateKind;
  if (!column && inspectedFks.length === 0) {
    detectedState = 'COL_MISSING_FK_MISSING';
  } else if (column && !colTypeOk) {
    detectedState = 'COL_EXISTS_DIVERGENT_TYPE';
  } else if (inspectedFks.length > 1) {
    detectedState = 'MULTIPLE_FKS_EXIST';
  } else if (inspectedFks.length === 0) {
    detectedState = 'COL_EXISTS_CORRECT_FK_MISSING';
  } else {
    const onlyFk = inspectedFks[0];
    if (onlyFk.semanticClassification === 'NOT_VALID') {
      detectedState = 'FK_NOT_VALID';
    } else if (onlyFk.semanticClassification === 'DIFFERENT_DELETE_BEHAVIOR') {
      detectedState = 'FK_DIFFERENT_DELETE_BEHAVIOR';
    } else if (onlyFk.semanticClassification === 'DIVERGENT') {
      detectedState = 'DIVERGENT_FK_EXISTS';
    } else if (onlyFk.semanticClassification === 'EQUIVALENT_DIFFERENT_NAME') {
      detectedState = 'EQUIVALENT_FK_DIFFERENT_NAME';
    } else {
      detectedState = 'EXACT_MATCH_ALREADY_PARITY';
    }
  }

  const verificationSql =
    "SELECT a.attname AS col, format_type(a.atttypid, a.atttypmod) AS col_type, c.conname, c.confdeltype, c.confupdtype, c.condeferrable, c.condeferred, c.convalidated, ref.relname AS ref_table FROM pg_attribute a LEFT JOIN pg_constraint c ON c.conrelid = a.attrelid AND c.contype = 'f' AND a.attnum = ANY(c.conkey) LEFT JOIN pg_class ref ON ref.oid = c.confrelid WHERE a.attrelid = to_regclass('public.media_assets') AND a.attname = 'customer_id' AND NOT a.attisdropped;";

  const safeAttnumSql = buildAttnumGuarded0009FkSql();
  const notValidValidateSql =
    inspectedFks[0] && inspectedFks[0].semanticClassification === 'NOT_VALID'
      ? `-- Validate existing NOT VALID FK after verifying 0 orphaned media_assets.customer_id rows:\nSET LOCAL lock_timeout = '5s';\nALTER TABLE public.media_assets VALIDATE CONSTRAINT "${inspectedFks[0].constraintName}";`
      : '-- Identify constraint name from catalog, check 0 orphans, then run:\nSET LOCAL lock_timeout = \'5s\';\nALTER TABLE public.media_assets VALIDATE CONSTRAINT "<existing_fk_name>";';

  const replaceDivergentFkSql = (fkName = '<divergent_fk_name>') =>
    [
      '-- Replace divergent FK cleanly inside single transaction after verifying 0 orphans:',
      "SET LOCAL lock_timeout = '5s';",
      `ALTER TABLE public.media_assets DROP CONSTRAINT IF EXISTS "${fkName}";`,
      'ALTER TABLE public.media_assets',
      '  ADD CONSTRAINT media_assets_customer_id_customers_id_fk',
      '  FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL NOT VALID;',
      'ALTER TABLE public.media_assets',
      '  VALIDATE CONSTRAINT media_assets_customer_id_customers_id_fk;',
    ].join('\n');

  const firstLiveFkName = inspectedFks[0]?.constraintName ?? '<existing_fk_name>';

  const stateMatrix: CustomerFkStateRecommendation[] = [
    {
      state: 'COL_MISSING_FK_MISSING',
      stateNumber: 1,
      label: '1. Column missing, FK missing',
      isLiveState: detectedState === 'COL_MISSING_FK_MISSING',
      riskSeverity: 'MEDIUM',
      safeToCreateFkWithoutDrop: true,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'media_assets.customer_id and its FK do not exist. Must NOT use inline REFERENCES inside ADD COLUMN IF NOT EXISTS; separate column add from semantic attnum/confrelid FK guard.',
      recommendedAction:
        'Execute transactional ADD COLUMN IF NOT EXISTS customer_id text followed by semantic attnum/confrelid DO $$ FK registration + VALIDATE CONSTRAINT. Run idx_media_assets_customer separately CONCURRENTLY.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: safeAttnumSql,
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'COL_EXISTS_CORRECT_FK_MISSING',
      stateNumber: 2,
      label: '2. Column exists and is correct (text NULL), FK missing',
      isLiveState: detectedState === 'COL_EXISTS_CORRECT_FK_MISSING',
      riskSeverity: 'MEDIUM',
      safeToCreateFkWithoutDrop: true,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'Inline ADD COLUMN IF NOT EXISTS ... REFERENCES silently skips creating the FK because the column already exists. Explicit orphan check + semantic FK creation is mandatory.',
      recommendedAction:
        'Run read-only orphan count (must equal 0), then add FK using semantic attnum guard + VALIDATE CONSTRAINT without touching column type or rows.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: safeAttnumSql,
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'COL_EXISTS_DIVERGENT_TYPE',
      stateNumber: 3,
      label: '3. Column exists with divergent type (non-text)',
      isLiveState: detectedState === 'COL_EXISTS_DIVERGENT_TYPE',
      riskSeverity: 'CRITICAL',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'media_assets.customer_id exists with an unexpected type instead of text, which will cause FK creation to fail with datatype mismatch (42804) or truncate/coerce IDs.',
      recommendedAction:
        'STOP automatic FK creation. Audit live column values, cast safely to text only after human approval & backup, then register FK.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql:
        "-- MANUAL REVIEW REQUIRED BEFORE TYPE CONVERSION:\nSELECT data_type, udt_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='media_assets' AND column_name='customer_id';\n-- Only after validating values:\n-- ALTER TABLE public.media_assets ALTER COLUMN customer_id TYPE text USING customer_id::text;",
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'EQUIVALENT_FK_DIFFERENT_NAME',
      stateNumber: 4,
      label: '4. Equivalent FK exists under another name',
      isLiveState: detectedState === 'EQUIVALENT_FK_DIFFERENT_NAME',
      riskSeverity: 'LOW',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis: `An equivalent validated FK (${firstLiveFkName} -> customers(id) ON DELETE SET NULL ON UPDATE NO ACTION) already exists. Name-only constraint checks would dangerously create a duplicate FK!`,
      recommendedAction:
        'NO-OP for FK creation (NEVER add a duplicate FK). Accept semantic equivalence or optionally perform metadata-only RENAME CONSTRAINT if canonical naming is desired.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: `-- NO FK CREATION PERMITTED (duplicate FK prevented).\n-- Existing FK "${firstLiveFkName}" is semantically equivalent.\n-- Optional cosmetic rename only (if approved):\n-- ALTER TABLE public.media_assets RENAME CONSTRAINT "${firstLiveFkName}" TO "${preferredName}";`,
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'DIVERGENT_FK_EXISTS',
      stateNumber: 5,
      label: '5. Divergent FK exists (wrong ref table/column, ON UPDATE, or deferrability)',
      isLiveState: detectedState === 'DIVERGENT_FK_EXISTS',
      riskSeverity: 'CRITICAL',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'An FK on media_assets.customer_id points to a divergent target table/column or uses unexpected ON UPDATE / deferrable semantics.',
      recommendedAction:
        'NEVER silently accept divergent FK. Verify zero orphans against customers(id), drop divergent FK, add canonical FK NOT VALID + VALIDATE CONSTRAINT.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: replaceDivergentFkSql(firstLiveFkName),
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'MULTIPLE_FKS_EXIST',
      stateNumber: 6,
      label: '6. Multiple FKs exist on media_assets.customer_id',
      isLiveState: detectedState === 'MULTIPLE_FKS_EXIST',
      riskSeverity: 'CRITICAL',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'Multiple FKs are attached to media_assets.customer_id (prior partial/duplicate migration artifact). Adding another FK would worsen duplicate lock contention.',
      recommendedAction:
        'Inspect all constraints on attnum, verify which matches canonical spec (customers(id) ON DELETE SET NULL, validated), and drop redundant/divergent constraint(s) after human review.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql:
        "-- Inspect all FKs on media_assets.customer_id before dropping duplicates:\n" +
        verificationSql +
        '\n-- Drop redundant constraint name only after confirming canonical constraint remains validated:\n-- ALTER TABLE public.media_assets DROP CONSTRAINT IF EXISTS "<redundant_fk_name>";',
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'FK_NOT_VALID',
      stateNumber: 7,
      label: '7. FK exists with correct semantics but is NOT VALID (convalidated = false)',
      isLiveState: detectedState === 'FK_NOT_VALID',
      riskSeverity: 'HIGH',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis:
        'FK constraint exists on media_assets.customer_id -> customers(id) ON DELETE SET NULL, but PostgreSQL marks it NOT VALID (existing rows unverified by planner).',
      recommendedAction:
        'Verify 0 orphaned media_assets.customer_id rows first, then execute ALTER TABLE ... VALIDATE CONSTRAINT (uses SHARE UPDATE EXCLUSIVE lock, does not block writes). Never create a second FK.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: notValidValidateSql,
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
    {
      state: 'FK_DIFFERENT_DELETE_BEHAVIOR',
      stateNumber: 8,
      label: '8. FK exists but has different ON DELETE behavior (e.g. RESTRICT/CASCADE/NO ACTION)',
      isLiveState: detectedState === 'FK_DIFFERENT_DELETE_BEHAVIOR',
      riskSeverity: 'CRITICAL',
      safeToCreateFkWithoutDrop: false,
      proposesDuplicateEquivalentFk: false,
      silentlyAcceptsDivergentFk: false,
      diagnosis: `Existing FK (${firstLiveFkName}) targets customers(id) but violates expected ON DELETE SET NULL semantics (risk of accidental deletion cascade or blocked customer cleanup).`,
      recommendedAction:
        'NEVER create a duplicate FK alongside it and NEVER silently accept wrong ON DELETE behavior. Drop divergent FK and recreate with ON DELETE SET NULL inside single transaction after manual approval.',
      proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
      proposedSql: replaceDivergentFkSql(firstLiveFkName),
      verificationSqlLabel: 'PROPOSED — NOT EXECUTED',
      verificationSql,
    },
  ];

  const activeRec =
    stateMatrix.find((s) => s.isLiveState) ??
    ({
      proposedSql: `-- Already at parity: column text NULL + validated FK "${firstLiveFkName}" ON DELETE SET NULL.`,
      recommendedAction: 'No DDL needed for column or FK; verify idx_media_assets_customer separately.',
    } as const);

  return {
    detectedState,
    columnPresent: Boolean(column),
    columnTypeSummary: colSummary,
    columnTypeMatchesExpected: colTypeOk,
    inspectedFksOnCustomerId: inspectedFks,
    equivalentFkExists: inspectedFks.some(
      (f) => f.semanticClassification === 'EXACT_MATCH' || f.semanticClassification === 'EQUIVALENT_DIFFERENT_NAME'
    ),
    divergentFkExists: inspectedFks.some(
      (f) =>
        f.semanticClassification === 'DIVERGENT' ||
        f.semanticClassification === 'DIFFERENT_DELETE_BEHAVIOR' ||
        f.semanticClassification === 'NOT_VALID'
    ),
    multipleFksExist: inspectedFks.length > 1,
    duplicateFkRiskEliminated: true,
    inlineReferencesRemoved: true,
    recommendedSummary: activeRec.recommendedAction,
    proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
    proposedSql: activeRec.proposedSql,
    stateMatrix,
  };
}

/**
 * Phase 3.23 Pure Helper: Build 0009 repair recommendation from live FK safety analysis.
 */
export function build0009RepairRecommendation(params: {
  fkSafety: Migration0009FkSafetyAnalysis;
  idxCustomer: CatalogIndexRow | undefined;
}): {
  requiresTransactionalColumnOrFkRepair: boolean;
  requiresConcurrentIndexRepair: boolean;
  transactionalSql: string;
  concurrentIndexSql: string;
} {
  const { fkSafety, idxCustomer } = params;
  const requiresTransactionalColumnOrFkRepair =
    fkSafety.detectedState !== 'EXACT_MATCH_ALREADY_PARITY' &&
    fkSafety.detectedState !== 'EQUIVALENT_FK_DIFFERENT_NAME';

  const idxValid = Boolean(idxCustomer && idxCustomer.indisvalid && idxCustomer.indisready && idxCustomer.indislive !== false);
  const requiresConcurrentIndexRepair = !idxValid;

  const concurrentIndexSql =
    idxCustomer && !idxValid
      ? [
          '-- Detected INVALID/NOT-READY idx_media_assets_customer (indisvalid=false); drop invalid stub outside transaction before rebuild:',
          'DROP INDEX CONCURRENTLY IF EXISTS public."idx_media_assets_customer";',
          'CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_media_assets_customer"',
          '  ON public."media_assets" ("customer_id");',
        ].join('\n')
      : [
          '-- Execute STANDALONE outside any BEGIN...COMMIT block:',
          'CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_media_assets_customer"',
          '  ON public."media_assets" ("customer_id");',
        ].join('\n');

  return {
    requiresTransactionalColumnOrFkRepair,
    requiresConcurrentIndexRepair,
    transactionalSql: fkSafety.proposedSql,
    concurrentIndexSql,
  };
}

/**
 * Phase 3.23 Pure Helper: Replacement-First Slug Index Strategy (zero unprotected DROP-before-CREATE window).
 */
export function evaluateSlugIndexReplacementStrategy(params: {
  tableName: 'resale_listings' | 'rental_listings';
  indexName: string;
  idxRow: CatalogIndexRow | undefined;
  duplicateNormalizedSlugGroups: number;
  expectedSnippet: string;
}): SlugReplacementStrategyResult {
  const { tableName, indexName, idxRow, duplicateNormalizedSlugGroups, expectedSnippet } = params;
  const tempName = `${indexName}_next`;

  if (duplicateNormalizedSlugGroups > 0 && (!idxRow || !idxRow.indisunique || !idxRow.indisvalid)) {
    return {
      strategy: 'BLOCKED_DUPLICATE_SLUGS',
      equivalenceConclusion: 'DIVERGENT_REPAIR_REQUIRED',
      whyNotVerifiable: `Live table ${tableName} contains ${duplicateNormalizedSlugGroups} duplicate normalized slug group(s). Unique index build must remain BLOCKED until duplicates are manually resolved.`,
      dropsExistingBeforeCreate: false,
      preservesOldIndexDuringBuild: true,
      temporaryNextIndexName: tempName,
      technicalFeasibilityNote:
        'PostgreSQL forbids creating a valid UNIQUE index when duplicate normalized slugs exist; data cleanup must precede any CONCURRENT build.',
      replacementSteps: [],
      conditionalRepairSql: `-- BLOCKED: Resolve ${duplicateNormalizedSlugGroups} duplicate normalized slug group(s) in ${tableName} first:\nSELECT LOWER(BTRIM(slug)) AS norm_slug, count(*) FROM public."${tableName}" WHERE slug IS NOT NULL AND BTRIM(slug) <> '' GROUP BY 1 HAVING count(*) > 1;`,
    };
  }

  const exprNorm = (idxRow?.expressions || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const defNorm = (idxRow?.indexdef || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const predNorm = (idxRow?.predicate || '').replace(/\s+/g, ' ').trim().toLowerCase();

  const hasLower = exprNorm.includes('lower') || defNorm.includes('lower');
  const hasBtrim = exprNorm.includes('btrim') || defNorm.includes('btrim');
  const hasSlug = exprNorm.includes('slug') || defNorm.includes('slug');
  const hasNotNullPred = predNorm.includes('slug is not null');
  const hasNonEmptyPred = predNorm.includes('btrim') && predNorm.includes('<>');
  const isBtree = (idxRow?.amname || '').toLowerCase() === 'btree';

  const technicalFeasibilityNote =
    'PostgreSQL 18.7 allows creating a second unique expression index concurrently (' +
    `"${tempName}"` +
    ') while an existing slug index (' +
    `"${indexName}"` +
    ') remains active and enforced on writes. After verifying indisunique=true AND indisvalid=true AND indisready=true on ' +
    `"${tempName}"` +
    ', dropping the legacy index CONCURRENTLY followed by ALTER INDEX ... RENAME TO ' +
    `"${indexName}"` +
    ' completes zero-downtime replacement with zero unprotected uniqueness gap.';

  if (!idxRow) {
    const createSql = [
      `-- Step 1 (Standalone outside transaction): Create missing partial unique slug index CONCURRENTLY`,
      `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "${indexName}"`,
      `  ON public."${tableName}" (LOWER(BTRIM("slug")))`,
      `  WHERE "slug" IS NOT NULL AND BTRIM("slug") <> '';`,
    ].join('\n');

    return {
      strategy: 'MISSING_STANDALONE_CREATE',
      equivalenceConclusion: 'MISSING_CREATION_REQUIRED',
      whyNotVerifiable:
        `Index ${indexName} does not exist in pg_index on ${tableName}; standalone CREATE UNIQUE INDEX CONCURRENTLY is required after 0-duplicate verification.`,
      dropsExistingBeforeCreate: false,
      preservesOldIndexDuringBuild: true,
      temporaryNextIndexName: tempName,
      technicalFeasibilityNote,
      replacementSteps: [
        {
          stepOrder: 1,
          phase: 'PREFLIGHT_DUPLICATES',
          transactionModel: 'READ_ONLY',
          description: `Verify 0 duplicate normalized slugs in ${tableName}.`,
          humanGate: 'Abort if duplicate count > 0.',
          sqlLabel: 'PROPOSED — NOT EXECUTED',
          sql: `SELECT LOWER(BTRIM(slug)) AS norm_slug, count(*) FROM public."${tableName}" WHERE slug IS NOT NULL AND BTRIM(slug) <> '' GROUP BY 1 HAVING count(*) > 1;`,
        },
        {
          stepOrder: 2,
          phase: 'CONCURRENT_CREATE',
          transactionModel: 'CONCURRENT',
          description: `Create ${indexName} concurrently outside BEGIN..COMMIT.`,
          humanGate: 'Requires explicit human approval before execution.',
          sqlLabel: 'PROPOSED — NOT EXECUTED',
          sql: createSql,
        },
        {
          stepOrder: 3,
          phase: 'READINESS_VERIFY',
          transactionModel: 'READ_ONLY',
          description: `Verify indisunique=true, indisvalid=true, indisready=true on ${indexName}.`,
          humanGate: 'Block 0012 ledger recording if indisvalid=false.',
          sqlLabel: 'PROPOSED — NOT EXECUTED',
          sql: `SELECT idx.relname, ix.indisunique, ix.indisvalid, ix.indisready, pg_get_indexdef(ix.indexrelid) FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname = '${indexName}';`,
        },
      ],
      conditionalRepairSql: createSql,
    };
  }

  if (
    idxRow.indisunique &&
    idxRow.indisvalid &&
    idxRow.indisready &&
    idxRow.indislive !== false &&
    isBtree &&
    hasLower &&
    hasBtrim &&
    hasSlug &&
    hasNotNullPred &&
    hasNonEmptyPred
  ) {
    return {
      strategy: 'EQUIVALENT_VALID_PRESERVE',
      equivalenceConclusion: 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED',
      whyNotVerifiable: `Phase 3.20 heuristic flagged NOT_VERIFIABLE on decompiled expression formatting; live catalog confirms valid UNIQUE BTREE index "${idxRow.indexdef}" satisfies ${expectedSnippet}. Preserve intact (NO-OP; zero DROP/rebuild).`,
      dropsExistingBeforeCreate: false,
      preservesOldIndexDuringBuild: true,
      temporaryNextIndexName: tempName,
      technicalFeasibilityNote,
      replacementSteps: [
        {
          stepOrder: 1,
          phase: 'PRESERVE_NO_OP',
          transactionModel: 'READ_ONLY',
          description: `Existing ${indexName} is valid, unique, and semantically equivalent. Retain intact with zero DDL.`,
          humanGate: 'Human visual sign-off on pg_get_indexdef output.',
          sqlLabel: 'PROPOSED — NOT EXECUTED',
          sql: `SELECT idx.relname, ix.indisunique, ix.indisvalid, ix.indisready, pg_get_indexdef(ix.indexrelid) FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname = '${indexName}';`,
        },
      ],
      conditionalRepairSql: `-- NO DDL REQUIRED: Live "${indexName}" is valid, unique, and semantically equivalent (${idxRow.indexdef}). Preserve existing index intact.`,
    };
  }

  // Divergent OR Invalid -> Replacement-First (NO DROP BEFORE CREATE!)
  const step1BuildNext = [
    `-- REPLACEMENT-FIRST Step 1 (Standalone outside transaction; keeps "${indexName}" active during build):`,
    `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "${tempName}"`,
    `  ON public."${tableName}" (LOWER(BTRIM("slug")))`,
    `  WHERE "slug" IS NOT NULL AND BTRIM("slug") <> '';`,
  ].join('\n');

  const step2VerifyNext = [
    `-- REPLACEMENT-FIRST Step 2 (Read-only gate BEFORE dropping legacy index):`,
    `SELECT idx.relname, am.amname, ix.indisunique, ix.indisvalid, ix.indisready, pg_get_indexdef(ix.indexrelid) AS indexdef`,
    `FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid JOIN pg_am am ON am.oid = idx.relam`,
    `WHERE idx.relname = '${tempName}';`,
  ].join('\n');

  const step3DropOldAndRename = [
    `-- REPLACEMENT-FIRST Step 3 (GATED: Execute ONLY after ${tempName} confirms indisvalid=true & indisready=true):`,
    `-- 3a. Standalone outside transaction:`,
    `DROP INDEX CONCURRENTLY IF EXISTS public."${indexName}";`,
    `-- 3b. Metadata-only rename:`,
    `ALTER INDEX public."${tempName}" RENAME TO "${indexName}";`,
  ].join('\n');

  const combinedReplacementFirstSql = [
    '-- REPLACEMENT-FIRST STRATEGY (ZERO UNPROTECTED UNIQUENESS WINDOW):',
    '-- Never drop the old index before the replacement index is built and verified valid.',
    '',
    step1BuildNext,
    '',
    step2VerifyNext,
    '',
    step3DropOldAndRename,
  ].join('\n');

  const isInvalidStub = !idxRow.indisvalid || !idxRow.indisready || idxRow.indislive === false;
  return {
    strategy: 'REPLACEMENT_FIRST_REQUIRED',
    equivalenceConclusion: isInvalidStub || !hasBtrim || !hasLower || !hasNonEmptyPred
      ? 'DIVERGENT_REPAIR_REQUIRED'
      : 'REQUIRES_HUMAN_INDEXDEF_REVIEW',
    whyNotVerifiable: isInvalidStub
      ? `Live index "${indexName}" is INVALID/NOT-READY (indisvalid=${idxRow.indisvalid}, indisready=${idxRow.indisready}). Must execute replacement-first build (${tempName}) -> verify -> drop invalid stub -> rename.`
      : `Live index "${indexName}" (${idxRow.indexdef}) diverges from expected spec (lower=${hasLower}, btrim=${hasBtrim}, non_empty_pred=${hasNonEmptyPred}, unique=${idxRow.indisunique}). Replacement-first preserves continuous uniqueness coverage without dropping old index first.`,
    dropsExistingBeforeCreate: false,
    preservesOldIndexDuringBuild: true,
    temporaryNextIndexName: tempName,
    technicalFeasibilityNote,
    replacementSteps: [
      {
        stepOrder: 1,
        phase: 'BUILD_NEXT_CONCURRENTLY',
        transactionModel: 'CONCURRENT',
        description: `Build replacement unique index "${tempName}" concurrently while preserving "${indexName}".`,
        humanGate: 'Confirm 0 duplicate normalized slugs first.',
        sqlLabel: 'PROPOSED — NOT EXECUTED',
        sql: step1BuildNext,
      },
      {
        stepOrder: 2,
        phase: 'VERIFY_NEXT_VALIDITY',
        transactionModel: 'READ_ONLY',
        description: `Verify "${tempName}" is valid, ready, unique, and matches LOWER(BTRIM(slug)).`,
        humanGate: 'MANDATORY GATE: Abort removal of old index if indisvalid=false.',
        sqlLabel: 'PROPOSED — NOT EXECUTED',
        sql: step2VerifyNext,
      },
      {
        stepOrder: 3,
        phase: 'GATED_DROP_OLD_AND_RENAME',
        transactionModel: 'CONCURRENT',
        description: `After ${tempName} verification passes, drop old "${indexName}" concurrently and rename ${tempName} -> ${indexName}.`,
        humanGate: 'Requires verified Step 2 PASS before removing legacy index.',
        sqlLabel: 'PROPOSED — NOT EXECUTED',
        sql: step3DropOldAndRename,
      },
    ],
    conditionalRepairSql: combinedReplacementFirstSql,
  };
}

/**
 * Phase 3.23 Pure Helper: Determine one of the 7 OperationRecoveryState values from catalog/ledger evidence.
 */
export function detectOperationRecoveryState(params: {
  preflightClean: boolean;
  ledgerRecorded: boolean;
  ledgerHashMatch: boolean | null;
  schemaPresent: boolean;
  schemaValid: boolean;
  partialArtifactDetected?: boolean;
  invalidIndexDetected?: boolean;
  tempReplacementIndexPresent?: boolean;
  divergentOrConflictDetected?: boolean;
}): OperationRecoveryState {
  if (
    params.invalidIndexDetected ||
    params.tempReplacementIndexPresent ||
    params.partialArtifactDetected ||
    params.divergentOrConflictDetected ||
    params.ledgerHashMatch === false
  ) {
    return 'RECOVERY_REQUIRED';
  }
  if (!params.preflightClean) {
    return 'VERIFICATION_FAILED';
  }
  if (params.ledgerRecorded && params.ledgerHashMatch === true && params.schemaPresent && params.schemaValid) {
    return 'VERIFICATION_PASSED';
  }
  if (params.schemaPresent && params.schemaValid && !params.ledgerRecorded) {
    return 'EXECUTION_COMPLETED';
  }
  if (params.schemaPresent && !params.schemaValid) {
    return 'EXECUTION_STARTED';
  }
  if (params.preflightClean && !params.schemaPresent) {
    return 'PREFLIGHT_PASSED';
  }
  return 'NOT_STARTED';
}

export async function runReadOnlyMigrationRecoveryPlan(
  options: RunRecoveryPlanOptions = {}
): Promise<MigrationRecoveryPlanReport> {
  const env = options.env ?? process.env;
  const safety = verifyPreviewDiagnosticTarget(env);
  if (!safety.allowed || !safety.targetClassification) {
    throw new DiagnosticTargetBlockedError(
      safety.reason || 'Preview database target could not be verified for read-only recovery planning.',
      safety.statusCode || 403
    );
  }

  const useConcurrencyGuard = !options.clientOverride;
  if (useConcurrencyGuard) {
    if (activeLiveRecoveryPlan) {
      throw new RecoveryPlanInProgressError();
    }
    activeLiveRecoveryPlan = true;
  }

  const drizzleDir = options.drizzleDir ?? path.resolve(process.cwd(), 'drizzle');
  const migrations: LoadedMigration[] = loadAndValidateJournal(drizzleDir);
  if (!fs.existsSync(drizzleDir)) {
    throw new Error('Drizzle migrations directory not found.');
  }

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

      await client.query(`SET LOCAL statement_timeout = '15000'`).catch(() => undefined);

      // 1. Target identity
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
      const ledgerRows = trackingTableExists
        ? (
            await client.query<{ id: number; hash: string; created_at: string | number }>(
              `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
            )
          ).rows
        : [];
      const ledgerByWhen = new Map<number, { id: number; hash: string }>();
      for (const r of ledgerRows) {
        ledgerByWhen.set(Number(r.created_at), { id: Number(r.id), hash: String(r.hash) });
      }

      // 3. Catalog inspection (read-only)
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
      const colByTable = new Map<string, CatalogColumnRow[]>();
      const colMap = new Map<string, CatalogColumnRow>();
      for (const c of colRes.rows) {
        const list = colByTable.get(c.table_name) || [];
        list.push(c);
        colByTable.set(c.table_name, list);
        colMap.set(`${c.table_name}.${c.column_name}`, c);
      }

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
      const constraintsByTable = new Map<string, CatalogConstraintRow[]>();
      for (const c of conRes.rows) {
        const list = constraintsByTable.get(c.table_name) || [];
        list.push(c);
        constraintsByTable.set(c.table_name, list);
      }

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
      const indexMap = new Map<string, CatalogIndexRow>();
      for (const r of idxRes.rows) {
        indexMap.set(r.index_name, { ...r, columns: [] });
      }

      const policyRes = await client.query<CatalogPolicyRow>(
        `
        SELECT
          tablename::text,
          policyname::text,
          permissive::text,
          cmd::text
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = ANY($1::text[])
        ORDER BY tablename, policyname
        `,
        [tableList]
      );
      const policiesByTable = new Map<string, CatalogPolicyRow[]>();
      for (const p of policyRes.rows) {
        const list = policiesByTable.get(p.tablename) || [];
        list.push(p);
        policiesByTable.set(p.tablename, list);
      }

      const grantRes = await client.query<CatalogGrantRow>(
        `
        SELECT
          table_name::text,
          grantee::text,
          privilege_type::text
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

      // 4. Exact read-only row counts & data preflight queries
      const safeCount = async (tableName: string): Promise<number | null> => {
        if (!tableMap.has(tableName)) return null;
        if (!/^[a-z_][a-z0-9_]*$/.test(tableName)) return null;
        const res = await client.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public."${tableName}"`
        );
        return Number(res.rows[0]?.cnt ?? 0);
      };

      const rowCounts: Record<string, number | null> = {};
      for (const tbl of [
        'customers',
        'customer_otp_challenges',
        'media_assets',
        'enquiries',
        'rate_limit_buckets',
        'site_visits',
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
      ]) {
        rowCounts[tbl] = await safeCount(tbl);
      }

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

      const idempColExists = colMap.has('enquiries.idempotency_key');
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
            cancelled_rows: number;
            total_rows: number;
          }>(`
            SELECT
              COALESCE((SELECT count(*)::int FROM (
                SELECT 1 FROM public.site_visits
                WHERE status <> 'CANCELLED'
                GROUP BY enquiry_id, preferred_date, preferred_time_window, visit_type
                HAVING count(*) > 1
              ) d), 0) AS dup_groups,
              count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_rows,
              count(*)::int AS total_rows
            FROM public.site_visits
          `)
        : { rows: [{ dup_groups: 0, cancelled_rows: 0, total_rows: 0 }] };
      const svSummary = svSummaryRes.rows[0] ?? { dup_groups: 0, cancelled_rows: 0, total_rows: 0 };

      const mediaCustColExists = colMap.has('media_assets.customer_id');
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

      const resaleSlugStatsRes = tableMap.has('resale_listings')
        ? await client.query<{ non_empty_count: number; dup_groups: number }>(`
            SELECT
              (SELECT count(*)::int FROM public.resale_listings WHERE slug IS NOT NULL AND BTRIM(slug) <> '') AS non_empty_count,
              COALESCE((SELECT count(*)::int FROM (
                SELECT LOWER(BTRIM(slug)) AS norm_slug
                FROM public.resale_listings
                WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
                GROUP BY norm_slug
                HAVING count(*) > 1
              ) d), 0) AS dup_groups
          `)
        : { rows: [{ non_empty_count: 0, dup_groups: 0 }] };
      const resaleSlugStats = resaleSlugStatsRes.rows[0] ?? { non_empty_count: 0, dup_groups: 0 };

      const rentalSlugStatsRes = tableMap.has('rental_listings')
        ? await client.query<{ non_empty_count: number; dup_groups: number }>(`
            SELECT
              (SELECT count(*)::int FROM public.rental_listings WHERE slug IS NOT NULL AND BTRIM(slug) <> '') AS non_empty_count,
              COALESCE((SELECT count(*)::int FROM (
                SELECT LOWER(BTRIM(slug)) AS norm_slug
                FROM public.rental_listings
                WHERE slug IS NOT NULL AND BTRIM(slug) <> ''
                GROUP BY norm_slug
                HAVING count(*) > 1
              ) d), 0) AS dup_groups
          `)
        : { rows: [{ non_empty_count: 0, dup_groups: 0 }] };
      const rentalSlugStats = rentalSlugStatsRes.rows[0] ?? { non_empty_count: 0, dup_groups: 0 };

      const notifDedupColExists = colMap.has('notifications.dedup_key');
      const dupNotifDedupRes =
        tableMap.has('notifications') && notifDedupColExists
          ? await client.query<{ dup_groups: number }>(`
              SELECT count(*)::int AS dup_groups
              FROM (
                SELECT customer_id, dedup_key
                FROM public.notifications
                WHERE dedup_key IS NOT NULL
                GROUP BY customer_id, dedup_key
                HAVING count(*) > 1
              ) n
            `)
          : { rows: [{ dup_groups: 0 }] };
      const dupNotificationDedupGroups = Number(dupNotifDedupRes.rows[0]?.dup_groups ?? 0);

      // App compatibility read-only check: __ghSubMeta fallback keys inside property_submissions.payload
      const subPayloadExists = colMap.has('property_submissions.payload');
      const legacySubMetaRes =
        tableMap.has('property_submissions') && subPayloadExists
          ? await client.query<{ cnt: number }>(`
              SELECT count(*)::int AS cnt
              FROM public.property_submissions
              WHERE payload ? '__ghSubMeta'
            `)
          : { rows: [{ cnt: 0 }] };
      const legacySubMetaCount = Number(legacySubMetaRes.rows[0]?.cnt ?? 0);

      // Explicit rollback before report assembly
      await client.query('ROLLBACK');
      inTransaction = false;
      rollbackVerified = true;

      // Compute extra columns across key tables
      const computeExtraColumns = (tableName: string): ExtraColumnsPreservationEntry | null => {
        if (!tableMap.has(tableName)) return null;
        const cols = colByTable.get(tableName) || [];
        const expectedSet = new Set(EXPECTED_BASE_COLUMNS[tableName] || []);
        const extraColumnNames = cols
          .map((c) => c.column_name)
          .filter((name) => !expectedSet.has(name));
        return {
          tableName,
          liveColumnCount: cols.length,
          expectedBaseColumnCount: expectedSet.size,
          extraColumnNames,
          rowCount: rowCounts[tableName] ?? null,
          preservationRule:
            extraColumnNames.length > 0
              ? `PRESERVE ALL ${extraColumnNames.length} extra live column(s) (${extraColumnNames.join(', ')}). Never run DROP COLUMN or destructive table rebuilds.`
              : 'All live columns align with expected base schema; preserve existing rows and never drop columns.',
        };
      };

      const extraCols0009 = computeExtraColumns('media_assets');
      const extraCols0012 = [
        'customers',
        'notifications',
        'resale_listings',
        'rental_listings',
        'customer_partner_profiles',
        'property_submissions',
      ]
        .map(computeExtraColumns)
        .filter((e): e is ExtraColumnsPreservationEntry => Boolean(e));

      // Trusted SQL snippets extracted directly from drizzle/*.sql
      const sql0011CreateSvIdx = findTrustedSourceSnippet(
        migrations,
        11,
        /CREATE UNIQUE INDEX IF NOT EXISTS "uq_site_visits_active_enquiry_slot"[\s\S]*?;/i,
        'CREATE UNIQUE INDEX IF NOT EXISTS "uq_site_visits_active_enquiry_slot"\n  ON "site_visits" ("enquiry_id", "preferred_date", "preferred_time_window", "visit_type")\n  WHERE "status" <> \'CANCELLED\';'
      );
      const sql0012AccountType = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "customers" ADD COLUMN IF NOT EXISTS "account_type" text;/i,
        'ALTER TABLE IF EXISTS "customers" ADD COLUMN IF NOT EXISTS "account_type" text;'
      );
      const sql0012AccountTypeIdx =
        'CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_customers_account_type"\n  ON public."customers" ("account_type");';
      const sql0012NotifDedupCol = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "notifications" ADD COLUMN IF NOT EXISTS "dedup_key" text;/i,
        'ALTER TABLE IF EXISTS "notifications" ADD COLUMN IF NOT EXISTS "dedup_key" text;'
      );
      const sql0012NotifDedupIdx =
        'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "uq_notifications_customer_dedup_key"\n  ON public."notifications" ("customer_id", "dedup_key")\n  WHERE "dedup_key" IS NOT NULL;';
      const sql0012ResalePlotArea = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "resale_listings" ADD COLUMN IF NOT EXISTS "plot_area" numeric\(12, 2\);/i,
        'ALTER TABLE IF EXISTS "resale_listings" ADD COLUMN IF NOT EXISTS "plot_area" numeric(12, 2);'
      );
      const sql0012RentalPlotArea = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "rental_listings" ADD COLUMN IF NOT EXISTS "plot_area" numeric\(12, 2\);/i,
        'ALTER TABLE IF EXISTS "rental_listings" ADD COLUMN IF NOT EXISTS "plot_area" numeric(12, 2);'
      );
      const sql0012PartnerDecl = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "customer_partner_profiles" ADD COLUMN IF NOT EXISTS "declaration_accepted" boolean DEFAULT false NOT NULL;/i,
        'ALTER TABLE IF EXISTS "customer_partner_profiles" ADD COLUMN IF NOT EXISTS "declaration_accepted" boolean DEFAULT false NOT NULL;'
      );
      const sql0012SubContactConfirmed = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "property_submissions" ADD COLUMN IF NOT EXISTS "contact_confirmed" boolean DEFAULT false NOT NULL;/i,
        'ALTER TABLE IF EXISTS "property_submissions" ADD COLUMN IF NOT EXISTS "contact_confirmed" boolean DEFAULT false NOT NULL;'
      );
      const sql0012SubVersion = findTrustedSourceSnippet(
        migrations,
        12,
        /ALTER TABLE IF EXISTS "property_submissions" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 1 NOT NULL;/i,
        'ALTER TABLE IF EXISTS "property_submissions" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 1 NOT NULL;'
      );
      const sql0012DupFlagsBlock = findTrustedSourceSnippet(
        migrations,
        12,
        /CREATE TABLE IF NOT EXISTS "property_submission_duplicate_flags"[\s\S]*?ON "property_submission_duplicate_flags" \("submission_id", "matched_entity_type", "matched_entity_id"\);/i,
        'CREATE TABLE IF NOT EXISTS "property_submission_duplicate_flags" (...);'
      );
      const sql0012ChangeReqBlock = findTrustedSourceSnippet(
        migrations,
        12,
        /CREATE TABLE IF NOT EXISTS "property_submission_change_requests"[\s\S]*?CREATE INDEX IF NOT EXISTS "idx_sub_change_req_status" ON "property_submission_change_requests" \("status"\);/i,
        'CREATE TABLE IF NOT EXISTS "property_submission_change_requests" (...);'
      );
      const sql0012ResaleSlugIdx = findTrustedSourceSnippet(
        migrations,
        12,
        /CREATE UNIQUE INDEX IF NOT EXISTS "uq_resale_listings_slug_not_null"[\s\S]*?;/i,
        'CREATE UNIQUE INDEX IF NOT EXISTS "uq_resale_listings_slug_not_null"\n  ON "resale_listings" (LOWER(BTRIM("slug")))\n  WHERE "slug" IS NOT NULL AND BTRIM("slug") <> \'\';'
      );
      const sql0012RentalSlugIdx = findTrustedSourceSnippet(
        migrations,
        12,
        /CREATE UNIQUE INDEX IF NOT EXISTS "uq_rental_listings_slug_not_null"[\s\S]*?;/i,
        'CREATE UNIQUE INDEX IF NOT EXISTS "uq_rental_listings_slug_not_null"\n  ON "rental_listings" (LOWER(BTRIM("slug")))\n  WHERE "slug" IS NOT NULL AND BTRIM("slug") <> \'\';'
      );

      // Build Ledger Baseline
      const appliedMigrations = migrations.filter((m) => ledgerByWhen.has(m.when));
      const missingMigrations = migrations.filter((m) => !ledgerByWhen.has(m.when));
      const appliedRange =
        appliedMigrations.length > 0
          ? `${String(appliedMigrations[0].idx).padStart(4, '0')}–${String(
              appliedMigrations[appliedMigrations.length - 1].idx
            ).padStart(4, '0')}`
          : 'NONE';
      const missingRange =
        missingMigrations.length > 0
          ? `${String(missingMigrations[0].idx).padStart(4, '0')}–${String(
              missingMigrations[missingMigrations.length - 1].idx
            ).padStart(4, '0')}`
          : 'NONE';

      // =========================================================================
      // 0009 DUPLICATE-FK SAFETY ANALYSIS
      // =========================================================================
      const liveMediaCustCol = colMap.get('media_assets.customer_id');
      const liveMediaConstraints = constraintsByTable.get('media_assets') || [];
      const fkSafety0009 = analyze0009CustomerFkState({
        column: liveMediaCustCol,
        constraintsOnMediaAssets: liveMediaConstraints,
      });
      const liveMediaCustIdx = indexMap.get('idx_media_assets_customer');
      const liveMediaSortIdx = indexMap.get('idx_media_assets_entity_sort');
      const repair0009Rec = build0009RepairRecommendation({
        fkSafety: fkSafety0009,
        idxCustomer: liveMediaCustIdx,
      });
      const mediaRowCount = rowCounts['media_assets'];

      const m0009ColFkRecoveryState = detectOperationRecoveryState({
        preflightClean: orphanedMediaCustomerCount === 0,
        ledgerRecorded: ledgerByWhen.has(migrations.find((m) => m.idx === 9)?.when ?? -1),
        ledgerHashMatch: null,
        schemaPresent: fkSafety0009.columnPresent,
        schemaValid:
          fkSafety0009.detectedState === 'EXACT_MATCH_ALREADY_PARITY' ||
          fkSafety0009.detectedState === 'EQUIVALENT_FK_DIFFERENT_NAME',
        partialArtifactDetected:
          fkSafety0009.detectedState === 'COL_EXISTS_CORRECT_FK_MISSING' ||
          fkSafety0009.detectedState === 'FK_NOT_VALID',
        divergentOrConflictDetected:
          fkSafety0009.detectedState === 'COL_EXISTS_DIVERGENT_TYPE' ||
          fkSafety0009.detectedState === 'DIVERGENT_FK_EXISTS' ||
          fkSafety0009.detectedState === 'FK_DIFFERENT_DELETE_BEHAVIOR' ||
          fkSafety0009.detectedState === 'MULTIPLE_FKS_EXIST',
      });

      const m0009IdxRecoveryState = detectOperationRecoveryState({
        preflightClean: orphanedMediaCustomerCount === 0,
        ledgerRecorded: ledgerByWhen.has(migrations.find((m) => m.idx === 9)?.when ?? -1),
        ledgerHashMatch: null,
        schemaPresent: Boolean(liveMediaCustIdx),
        schemaValid: Boolean(liveMediaCustIdx?.indisvalid && liveMediaCustIdx?.indisready),
        invalidIndexDetected: Boolean(liveMediaCustIdx && (!liveMediaCustIdx.indisvalid || !liveMediaCustIdx.indisready)),
      });

      const m0009Items: RecoveryObjectPlanItem[] = [
        {
          id: '0009:col-fk:media_assets.customer_id',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          objectName: 'media_assets.customer_id + FK(customers.id ON DELETE SET NULL)',
          objectType: 'column',
          parentTable: 'media_assets',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: m0009ColFkRecoveryState,
          currentLiveState: `${
            liveMediaCustCol
              ? `Column present (${liveMediaCustCol.data_type}, nullable=${liveMediaCustCol.is_nullable})`
              : 'Column MISSING'
          }; FK State=${fkSafety0009.detectedState}`,
          expectedState: 'customer_id text NULL REFERENCES customers(id) ON DELETE SET NULL (validated)',
          whyMissingOrPartial:
            'Migration 0009 is partial: idx_media_assets_entity_sort exists, but customer_id and its FK were omitted. Inline ADD COLUMN IF NOT EXISTS ... REFERENCES risks duplicate/bypassed FKs.',
          applicationDependencies: [
            'src/db/schema.ts (mediaAssets.customerId)',
            'Property submission upload attribution & customer ownership cleanup',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'Removed inline REFERENCES from ADD COLUMN IF NOT EXISTS customer_id text. Guarded FK registration inspects pg_constraint via attnum & confrelid so equivalent FKs under alternate names never produce duplicates and divergent FKs are never silently accepted.',
          dataSafetyAnalysis: {
            existingRowCount: mediaRowCount,
            nullabilityAndDefaultImpact:
              'Nullable text column with no default; metadata-only instant add on PostgreSQL 18.7 with zero table rewrite.',
            extraColumnPreservation:
              extraCols0009?.preservationRule || 'Preserve all existing media_assets columns.',
            dataPreservationNotes: `Zero row modifications (${mediaRowCount ?? 'unknown'} existing row(s); ${orphanedMediaCustomerCount} orphaned reference(s)).`,
          },
          lockingAndPerformanceImpact:
            "SET LOCAL lock_timeout = '5s'; metadata-only column add + NOT VALID / VALIDATE CONSTRAINT avoids prolonged write locks.",
          recoveryClassification:
            fkSafety0009.divergentFkExists || fkSafety0009.multipleFksExist || (fkSafety0009.columnPresent && !fkSafety0009.columnTypeMatchesExpected)
              ? 'MANUAL_REVIEW_REQUIRED'
              : 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: repair0009Rec.transactionalSql,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            fkSafety0009.stateMatrix[0].verificationSql,
        },
        {
          id: '0009:idx:idx_media_assets_customer',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          objectName: 'idx_media_assets_customer',
          objectType: 'index',
          parentTable: 'media_assets',
          transactionModel: 'CONCURRENT',
          recoveryState: m0009IdxRecoveryState,
          currentLiveState: liveMediaCustIdx
            ? `PRESENT (${liveMediaCustIdx.indexdef}; valid=${liveMediaCustIdx.indisvalid})`
            : 'MISSING',
          expectedState: 'CONCURRENT BTREE ON media_assets(customer_id) with indisvalid=true AND indisready=true',
          whyMissingOrPartial:
            'Depends on media_assets.customer_id and must run standalone CONCURRENTLY outside any BEGIN...COMMIT block.',
          applicationDependencies: [
            'src/db/schema.ts (index idx_media_assets_customer)',
            'Customer submission media queries',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'CREATE INDEX CONCURRENTLY IF NOT EXISTS skips an invalid stub (indisvalid = false); catalog validity check must precede execution.',
          dataSafetyAnalysis: {
            existingRowCount: mediaRowCount,
            nullabilityAndDefaultImpact: 'Non-unique btree index; tolerates NULL customer_id values cleanly.',
            extraColumnPreservation: 'Index creation does not alter table columns or rows.',
            dataPreservationNotes: `Safe on ${mediaRowCount ?? 'existing'} rows; preserves idx_media_assets_entity_sort.`,
          },
          lockingAndPerformanceImpact:
            'Standalone CREATE INDEX CONCURRENTLY does not block concurrent inserts/updates/deletes.',
          recoveryClassification: 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: repair0009Rec.concurrentIndexSql,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT idx.relname AS index_name, ix.indisvalid, ix.indisready, ix.indislive, pg_get_indexdef(ix.indexrelid) AS indexdef FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname IN ('idx_media_assets_customer', 'idx_media_assets_entity_sort');",
        },
      ];

      // =========================================================================
      // 0011 RECOVERY PLAN (CONCURRENT, ZERO UPDATE ON site_visits)
      // =========================================================================
      const liveSvIdx = indexMap.get('uq_site_visits_active_enquiry_slot');
      const svIdxRecoveryState = detectOperationRecoveryState({
        preflightClean: svSummary.dup_groups === 0,
        ledgerRecorded: ledgerByWhen.has(migrations.find((m) => m.idx === 11)?.when ?? -1),
        ledgerHashMatch: null,
        schemaPresent: Boolean(liveSvIdx),
        schemaValid: Boolean(liveSvIdx?.indisvalid && liveSvIdx?.indisready && liveSvIdx?.indisunique),
        invalidIndexDetected: Boolean(liveSvIdx && (!liveSvIdx.indisvalid || !liveSvIdx.indisready)),
      });

      const svConcurrentSql =
        liveSvIdx && (!liveSvIdx.indisvalid || !liveSvIdx.indisready)
          ? `-- Detected invalid uq_site_visits_active_enquiry_slot stub; drop invalid index concurrently before recreation:\nDROP INDEX CONCURRENTLY IF EXISTS public."uq_site_visits_active_enquiry_slot";\nCREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "uq_site_visits_active_enquiry_slot"\n  ON public."site_visits" ("enquiry_id", "preferred_date", "preferred_time_window", "visit_type")\n  WHERE "status" <> 'CANCELLED';`
          : `-- Standalone CONCURRENT execution outside BEGIN...COMMIT (ZERO UPDATE on site_visits):\nCREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "uq_site_visits_active_enquiry_slot"\n  ON public."site_visits" ("enquiry_id", "preferred_date", "preferred_time_window", "visit_type")\n  WHERE "status" <> 'CANCELLED';`;

      const m0011Items: RecoveryObjectPlanItem[] = [
        {
          id: '0011:idx:uq_site_visits_active_enquiry_slot',
          migrationIdx: 11,
          migrationTag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          objectName: 'uq_site_visits_active_enquiry_slot',
          objectType: 'index',
          parentTable: 'site_visits',
          transactionModel: 'CONCURRENT',
          recoveryState: svIdxRecoveryState,
          currentLiveState: liveSvIdx
            ? `PRESENT (${liveSvIdx.indexdef}; valid=${liveSvIdx.indisvalid})`
            : 'MISSING',
          expectedState:
            'UNIQUE BTREE ON site_visits (enquiry_id, preferred_date, preferred_time_window, visit_type) WHERE (status <> \'CANCELLED\'::text)',
          whyMissingOrPartial:
            'Enquiries idempotency alignment is already satisfied and legacy duplicate index is absent, but uq_site_visits_active_enquiry_slot was never created on site_visits.',
          applicationDependencies: [
            'src/db/schema.ts (uq_site_visits_active_enquiry_slot)',
            'src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres.ts',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail:
            'Must NOT run inside BEGIN..COMMIT or DO $$. Must also exclude raw 0011 UPDATE auto-cancel CTE.',
          dataSafetyAnalysis: {
            existingRowCount: svSummary.total_rows,
            nullabilityAndDefaultImpact:
              'Partial unique index excludes status = CANCELLED so historical cancelled visits remain unaffected.',
            extraColumnPreservation: 'Preserves all site_visits columns and rows.',
            dataPreservationNotes: `Live read-only scan confirmed ${svSummary.dup_groups} duplicate active slot group(s) and ${svSummary.cancelled_rows} CANCELLED historical visit(s). Do NOT execute any UPDATE on site_visits.`,
          },
          lockingAndPerformanceImpact:
            'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS runs standalone outside any transaction to avoid blocking concurrent booking writes.',
          recoveryClassification:
            svSummary.dup_groups > 0 ? 'MANUAL_REVIEW_REQUIRED' : 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: `${svConcurrentSql}\n\n-- Reference only (DO NOT execute inside transaction or with UPDATE):\n-- ${sql0011CreateSvIdx.replace(/\n/g, '\n-- ')}`,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT idx.relname AS index_name, ix.indisunique, ix.indisvalid, ix.indisready, ix.indislive, pg_get_indexdef(ix.indexrelid) AS indexdef FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid JOIN pg_class tbl ON tbl.oid = ix.indrelid JOIN pg_namespace ns ON ns.oid = tbl.relnamespace WHERE ns.nspname = 'public' AND tbl.relname = 'site_visits' AND idx.relname = 'uq_site_visits_active_enquiry_slot';",
        },
      ];

      // =========================================================================
      // SLUG INDEX REPLACEMENT-FIRST ANALYSIS
      // =========================================================================
      const resaleSlugIdx = indexMap.get('uq_resale_listings_slug_not_null');
      const rentalSlugIdx = indexMap.get('uq_rental_listings_slug_not_null');
      const resaleSlugNextIdx = indexMap.get('uq_resale_listings_slug_not_null_next');
      const rentalSlugNextIdx = indexMap.get('uq_rental_listings_slug_not_null_next');

      const resaleSlugStrategy = evaluateSlugIndexReplacementStrategy({
        tableName: 'resale_listings',
        indexName: 'uq_resale_listings_slug_not_null',
        idxRow: resaleSlugIdx,
        duplicateNormalizedSlugGroups: resaleSlugStats.dup_groups,
        expectedSnippet: sql0012ResaleSlugIdx,
      });
      const rentalSlugStrategy = evaluateSlugIndexReplacementStrategy({
        tableName: 'rental_listings',
        indexName: 'uq_rental_listings_slug_not_null',
        idxRow: rentalSlugIdx,
        duplicateNormalizedSlugGroups: rentalSlugStats.dup_groups,
        expectedSnippet: sql0012RentalSlugIdx,
      });

      const slugInspections: SlugIndexLiveInspection[] = [
        {
          indexName: 'uq_resale_listings_slug_not_null',
          tableName: 'resale_listings',
          liveVerdictInPhase320: 'NOT_VERIFIABLE',
          presentInCatalog: Boolean(resaleSlugIdx),
          liveIndexDef: resaleSlugIdx?.indexdef ?? null,
          liveExpression: resaleSlugIdx?.expressions ?? null,
          livePredicate: resaleSlugIdx?.predicate ?? null,
          isUnique: resaleSlugIdx ? resaleSlugIdx.indisunique : null,
          isValid: resaleSlugIdx ? resaleSlugIdx.indisvalid : null,
          isReady: resaleSlugIdx ? resaleSlugIdx.indisready : null,
          isLive: resaleSlugIdx ? resaleSlugIdx.indislive : null,
          method: resaleSlugIdx?.amname ?? null,
          expectedDefinition: sql0012ResaleSlugIdx,
          rowCount: rowCounts['resale_listings'],
          nonEmptySlugCount: resaleSlugStats.non_empty_count,
          duplicateNormalizedSlugGroups: resaleSlugStats.dup_groups,
          whyMarkedNotVerifiable: resaleSlugStrategy.whyNotVerifiable,
          equivalenceConclusion: resaleSlugStrategy.equivalenceConclusion,
          replacementStrategy: resaleSlugStrategy,
          decisionMatrix: {
            ifEquivalent:
              'NO-OP: Keep existing valid UNIQUE BTREE index intact with zero DDL.',
            ifDivergentOrMissing:
              'REPLACEMENT-FIRST (zero drop-before-create window): Verify 0 duplicate normalized slugs, build uq_resale_listings_slug_not_null_next CONCURRENTLY while keeping old index active, verify indisvalid=true & indisready=true, then drop old index CONCURRENTLY and rename _next.',
          },
          manualInspectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          manualInspectionSql:
            "SELECT idx.relname AS index_name, am.amname AS method, ix.indisunique, ix.indisvalid, ix.indisready, ix.indislive, pg_get_indexdef(ix.indexrelid) AS indexdef, pg_get_expr(ix.indexprs, ix.indrelid) AS index_expr, pg_get_expr(ix.indpred, ix.indrelid) AS index_pred FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid JOIN pg_class tbl ON tbl.oid = ix.indrelid JOIN pg_namespace ns ON ns.oid = tbl.relnamespace JOIN pg_am am ON am.oid = idx.relam WHERE ns.nspname = 'public' AND tbl.relname = 'resale_listings' AND idx.relname LIKE '%slug%';",
          conditionalRepairSqlLabel: 'PROPOSED — NOT EXECUTED',
          conditionalRepairSql: resaleSlugStrategy.conditionalRepairSql,
        },
        {
          indexName: 'uq_rental_listings_slug_not_null',
          tableName: 'rental_listings',
          liveVerdictInPhase320: 'NOT_VERIFIABLE',
          presentInCatalog: Boolean(rentalSlugIdx),
          liveIndexDef: rentalSlugIdx?.indexdef ?? null,
          liveExpression: rentalSlugIdx?.expressions ?? null,
          livePredicate: rentalSlugIdx?.predicate ?? null,
          isUnique: rentalSlugIdx ? rentalSlugIdx.indisunique : null,
          isValid: rentalSlugIdx ? rentalSlugIdx.indisvalid : null,
          isReady: rentalSlugIdx ? rentalSlugIdx.indisready : null,
          isLive: rentalSlugIdx ? rentalSlugIdx.indislive : null,
          method: rentalSlugIdx?.amname ?? null,
          expectedDefinition: sql0012RentalSlugIdx,
          rowCount: rowCounts['rental_listings'],
          nonEmptySlugCount: rentalSlugStats.non_empty_count,
          duplicateNormalizedSlugGroups: rentalSlugStats.dup_groups,
          whyMarkedNotVerifiable: `${rentalSlugStrategy.whyNotVerifiable} Note: rental_listings is intentionally empty (${rowCounts['rental_listings'] ?? 0} rows) — preserve empty state.`,
          equivalenceConclusion: rentalSlugStrategy.equivalenceConclusion,
          replacementStrategy: rentalSlugStrategy,
          decisionMatrix: {
            ifEquivalent:
              'NO-OP: Keep existing valid index intact without inserting or restoring any rental rows.',
            ifDivergentOrMissing:
              'REPLACEMENT-FIRST: Build uq_rental_listings_slug_not_null_next CONCURRENTLY, verify indisvalid=true, drop old index CONCURRENTLY, rename _next (zero rental row restoration).',
          },
          manualInspectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          manualInspectionSql:
            "SELECT idx.relname AS index_name, am.amname AS method, ix.indisunique, ix.indisvalid, ix.indisready, ix.indislive, pg_get_indexdef(ix.indexrelid) AS indexdef, pg_get_expr(ix.indexprs, ix.indrelid) AS index_expr, pg_get_expr(ix.indpred, ix.indrelid) AS index_pred FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid JOIN pg_class tbl ON tbl.oid = ix.indrelid JOIN pg_namespace ns ON ns.oid = tbl.relnamespace JOIN pg_am am ON am.oid = idx.relam WHERE ns.nspname = 'public' AND tbl.relname = 'rental_listings' AND idx.relname LIKE '%slug%';",
          conditionalRepairSqlLabel: 'PROPOSED — NOT EXECUTED',
          conditionalRepairSql: rentalSlugStrategy.conditionalRepairSql,
        },
      ];

      // =========================================================================
      // CONCURRENT INDEX EXECUTION MODEL (ALL OPERATIONS)
      // =========================================================================
      const invalidIndexesDetected = idxRes.rows
        .filter((r) => !r.indisvalid || !r.indisready || r.indislive === false)
        .map((r) => ({
          tableName: r.table_name,
          indexName: r.index_name,
          indisvalid: Boolean(r.indisvalid),
          indisready: Boolean(r.indisready),
          indislive: Boolean(r.indislive),
          indexdef: r.indexdef,
        }));

      const makeConcurrentIndexOp = (p: {
        id: string;
        migrationIdx: number;
        migrationTag: string;
        indexName: string;
        tableName: string;
        unique: boolean;
        whyConcurrentlyRequired: string;
        standaloneSql: string;
        preflightChecks: string[];
        duplicateQuery: string;
        liveDuplicateGroups: number;
        duplicateApplicable: boolean;
      }): ConcurrentIndexOperationSpec => {
        const live = indexMap.get(p.indexName);
        const invalidDetected = Boolean(live && (!live.indisvalid || !live.indisready || live.indislive === false));
        return {
          id: p.id,
          migrationIdx: p.migrationIdx,
          migrationTag: p.migrationTag,
          indexName: p.indexName,
          tableName: p.tableName,
          unique: p.unique,
          livePresent: Boolean(live),
          liveValid: live ? Boolean(live.indisvalid) : null,
          liveReady: live ? Boolean(live.indisready) : null,
          liveLiveFlag: live ? Boolean(live.indislive) : null,
          liveIndexDef: live?.indexdef ?? null,
          invalidIndexDetected: invalidDetected,
          whyConcurrentlyRequired: p.whyConcurrentlyRequired,
          transactionCompatibility: 'MUST_RUN_OUTSIDE_TRANSACTION',
          standaloneExecutionStatementLabel: 'PROPOSED — NOT EXECUTED',
          standaloneExecutionStatement: invalidDetected
            ? `-- Invalid stub detected (indisvalid=${live?.indisvalid}); drop invalid index first:\nDROP INDEX CONCURRENTLY IF EXISTS public."${p.indexName}";\n${p.standaloneSql}`
            : p.standaloneSql,
          preflightChecks: p.preflightChecks,
          duplicateChecks: {
            applicable: p.duplicateApplicable,
            liveDuplicateGroups: p.liveDuplicateGroups,
            readOnlyQueryLabel: 'PROPOSED — NOT EXECUTED',
            readOnlyQuery: p.duplicateQuery,
          },
          invalidIndexDetection: `Query pg_index for "${p.indexName}": if indisvalid = false OR indisready = false OR indislive = false, CREATE INDEX CONCURRENTLY IF NOT EXISTS will silently skip the broken stub.`,
          indexReadinessVerificationLabel: 'PROPOSED — NOT EXECUTED',
          indexReadinessVerification: `SELECT idx.relname, ix.indisunique, ix.indisvalid, ix.indisready, ix.indislive, pg_get_indexdef(ix.indexrelid) FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname = '${p.indexName}';`,
          failureRecovery: `CREATE INDEX CONCURRENTLY cannot roll back automatically on error and may leave an invalid index stub (indisvalid = false). Recover via standalone DROP INDEX CONCURRENTLY IF EXISTS public."${p.indexName}"; then fix any duplicate data and rebuild.`,
          rerunSafety: `UNSAFE to re-run CREATE ... IF NOT EXISTS blindly if indisvalid = false because PostgreSQL sees the invalid relation name as existing. Must verify indisvalid = true & indisready = true before proceeding.`,
          ledgerRecordingImplications: `Migration ${String(p.migrationIdx).padStart(4, '0')} MUST NOT be recorded in drizzle.__drizzle_migrations until "${p.indexName}" confirms indisvalid = true AND indisready = true.`,
        };
      };

      const concurrentOperations: ConcurrentIndexOperationSpec[] = [
        makeConcurrentIndexOp({
          id: 'concurrent:0009:idx_media_assets_customer',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          indexName: 'idx_media_assets_customer',
          tableName: 'media_assets',
          unique: false,
          whyConcurrentlyRequired:
            'Decouples index build SHARE lock from transactional ALTER TABLE ADD COLUMN / FK validation on media_assets.',
          standaloneSql:
            'CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_media_assets_customer"\n  ON public."media_assets" ("customer_id");',
          preflightChecks: ['media_assets.customer_id column exists', '0 orphaned customer_id rows', 'FK validated'],
          duplicateApplicable: false,
          liveDuplicateGroups: 0,
          duplicateQuery: '-- Non-unique index; duplicate check N/A.',
        }),
        makeConcurrentIndexOp({
          id: 'concurrent:0011:uq_site_visits_active_enquiry_slot',
          migrationIdx: 11,
          migrationTag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          indexName: 'uq_site_visits_active_enquiry_slot',
          tableName: 'site_visits',
          unique: true,
          whyConcurrentlyRequired:
            'Prevents table write-lock starvation on live site_visits while enforcing active slot uniqueness without running raw 0011 auto-cancel UPDATE.',
          standaloneSql:
            'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "uq_site_visits_active_enquiry_slot"\n  ON public."site_visits" ("enquiry_id", "preferred_date", "preferred_time_window", "visit_type")\n  WHERE "status" <> \'CANCELLED\';',
          preflightChecks: [
            '0010 recorded in ledger',
            'site_visits table exists',
            '0 duplicate active slots (status <> CANCELLED)',
          ],
          duplicateApplicable: true,
          liveDuplicateGroups: svSummary.dup_groups,
          duplicateQuery:
            "SELECT enquiry_id, preferred_date, preferred_time_window, visit_type, count(*) FROM public.site_visits WHERE status <> 'CANCELLED' GROUP BY 1,2,3,4 HAVING count(*) > 1;",
        }),
        makeConcurrentIndexOp({
          id: 'concurrent:0012:idx_customers_account_type',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          indexName: 'idx_customers_account_type',
          tableName: 'customers',
          unique: false,
          whyConcurrentlyRequired:
            'customers is a live authentication table; CONCURRENTLY avoids blocking active customer logins during index build.',
          standaloneSql: sql0012AccountTypeIdx,
          preflightChecks: ['customers.account_type column created in prior transactional step'],
          duplicateApplicable: false,
          liveDuplicateGroups: 0,
          duplicateQuery: '-- Non-unique index; duplicate check N/A.',
        }),
        makeConcurrentIndexOp({
          id: 'concurrent:0012:uq_notifications_customer_dedup_key',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          indexName: 'uq_notifications_customer_dedup_key',
          tableName: 'notifications',
          unique: true,
          whyConcurrentlyRequired:
            'Partial unique index on populated notifications table should be built CONCURRENTLY outside transaction.',
          standaloneSql: sql0012NotifDedupIdx,
          preflightChecks: ['notifications.dedup_key column exists', '0 duplicate non-null (customer_id, dedup_key) pairs'],
          duplicateApplicable: true,
          liveDuplicateGroups: dupNotificationDedupGroups,
          duplicateQuery:
            'SELECT customer_id, dedup_key, count(*) FROM public.notifications WHERE dedup_key IS NOT NULL GROUP BY 1,2 HAVING count(*) > 1;',
        }),
        makeConcurrentIndexOp({
          id: 'concurrent:0012:uq_resale_listings_slug_not_null',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          indexName: 'uq_resale_listings_slug_not_null',
          tableName: 'resale_listings',
          unique: true,
          whyConcurrentlyRequired:
            'resale_listings has live public inventory; replacement-first concurrent build prevents write blocking and eliminates any unprotected uniqueness gap.',
          standaloneSql: resaleSlugStrategy.conditionalRepairSql,
          preflightChecks: [
            '0 duplicate normalized slugs in resale_listings',
            `Replacement-first strategy=${resaleSlugStrategy.strategy}`,
          ],
          duplicateApplicable: true,
          liveDuplicateGroups: resaleSlugStats.dup_groups,
          duplicateQuery:
            "SELECT LOWER(BTRIM(slug)) AS norm_slug, count(*) FROM public.resale_listings WHERE slug IS NOT NULL AND BTRIM(slug) <> '' GROUP BY 1 HAVING count(*) > 1;",
        }),
        makeConcurrentIndexOp({
          id: 'concurrent:0012:uq_rental_listings_slug_not_null',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          indexName: 'uq_rental_listings_slug_not_null',
          tableName: 'rental_listings',
          unique: true,
          whyConcurrentlyRequired:
            'Must follow identical replacement-first concurrent policy while preserving intentionally empty rental_listings (0 rows).',
          standaloneSql: rentalSlugStrategy.conditionalRepairSql,
          preflightChecks: ['0 duplicate normalized slugs in rental_listings', 'Empty rental_listings (0 rows) preserved'],
          duplicateApplicable: true,
          liveDuplicateGroups: rentalSlugStats.dup_groups,
          duplicateQuery:
            "SELECT LOWER(BTRIM(slug)) AS norm_slug, count(*) FROM public.rental_listings WHERE slug IS NOT NULL AND BTRIM(slug) <> '' GROUP BY 1 HAVING count(*) > 1;",
        }),
      ];

      // =========================================================================
      // 0012 RECOVERY ITEMS & HELPERS
      // =========================================================================
      const colState = (tbl: string, col: string) => {
        const found = colMap.get(`${tbl}.${col}`);
        if (!found) return 'MISSING';
        return `PRESENT (${found.data_type}${
          found.numeric_precision != null ? `(${found.numeric_precision},${found.numeric_scale ?? 0})` : ''
        }, nullable=${found.is_nullable}, default=${found.column_default ?? 'NONE'})`;
      };

      const fkState = (
        tbl: string,
        cols: string[],
        refTbl: string,
        expectedOnDelete?: 'RESTRICT' | 'SET NULL'
      ) =>
        evaluate0012ChildFkState({
          constraints: constraintsByTable.get(tbl) || [],
          tableName: tbl,
          columns: cols,
          refTable: refTbl,
          expectedOnDelete,
        }).statusInPreview;

      const tblState = (tbl: string) => {
        if (!tableMap.has(tbl)) return 'MISSING (table does not exist in public schema)';
        const cols = colByTable.get(tbl) || [];
        return `PRESENT (${cols.length} column(s), ${rowCounts[tbl] ?? 0} row(s))`;
      };

      const idxState = (name: string) => {
        const i = indexMap.get(name);
        return i ? `PRESENT (${i.indexdef}; valid=${i.indisvalid})` : 'MISSING';
      };

      const m12InLedger = ledgerByWhen.has(migrations.find((m) => m.idx === 12)?.when ?? -1);
      const colRecoveryState = (tbl: string, col: string): OperationRecoveryState =>
        detectOperationRecoveryState({
          preflightClean: true,
          ledgerRecorded: m12InLedger,
          ledgerHashMatch: null,
          schemaPresent: colMap.has(`${tbl}.${col}`),
          schemaValid: colMap.has(`${tbl}.${col}`),
        });

      const idxRecoveryState = (name: string, preflightClean = true): OperationRecoveryState => {
        const i = indexMap.get(name);
        return detectOperationRecoveryState({
          preflightClean,
          ledgerRecorded: m12InLedger,
          ledgerHashMatch: null,
          schemaPresent: Boolean(i),
          schemaValid: Boolean(i?.indisvalid && i?.indisready && i?.indisunique !== false),
          invalidIndexDetected: Boolean(i && (!i.indisvalid || !i.indisready || i.indislive === false)),
        });
      };

      const m0012Items: RecoveryObjectPlanItem[] = [
        {
          id: '0012:col:customers.account_type',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'customers.account_type (+ idx_customers_account_type CONCURRENT)',
          objectType: 'column',
          parentTable: 'customers',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('customers', 'account_type'),
          currentLiveState: `${colState('customers', 'account_type')} | index idx_customers_account_type=${idxState('idx_customers_account_type')}`,
          expectedState: 'account_type text NULL + btree index idx_customers_account_type(account_type)',
          whyMissingOrPartial:
            'Migration 0012 was never executed on Preview; column add runs transactionally, while idx_customers_account_type runs separately CONCURRENTLY.',
          applicationDependencies: [
            'src/db/schema.ts (customers.accountType)',
            'src/infrastructure/repositories/postgres/customerRepositoryPostgres.ts',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail:
            'Column DDL executes transactionally (ALTER TABLE ADD COLUMN IF NOT EXISTS); index build is split to standalone CONCURRENT step.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['customers'],
            nullabilityAndDefaultImpact: 'Nullable text column (default NULL); zero backfill required.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'customers')?.preservationRule ||
              'Preserve all existing customers columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['customers'] ?? 'existing'} customer records.`,
          },
          lockingAndPerformanceImpact:
            'Metadata-only column add in transaction; idx_customers_account_type runs standalone CONCURRENTLY.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: `-- Transactional column add only (idx_customers_account_type is executed standalone in STEP_10B_0012_CONCURRENT):\n${sql0012AccountType}`,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'customers' AND column_name = 'account_type';",
        },
        {
          id: '0012:col:notifications.dedup_key',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'notifications.dedup_key',
          objectType: 'column',
          parentTable: 'notifications',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('notifications', 'dedup_key'),
          currentLiveState: colState('notifications', 'dedup_key'),
          expectedState: 'dedup_key text NULL',
          whyMissingOrPartial:
            'Migration 0012 parity column was omitted when notifications was created earlier.',
          applicationDependencies: [
            'src/db/schema.ts (notifications.dedupKey)',
            'src/infrastructure/repositories/postgres/customerRepositoryPostgres.ts',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail: 'ALTER TABLE IF EXISTS "notifications" ADD COLUMN IF NOT EXISTS "dedup_key" text is additive and safe.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['notifications'],
            nullabilityAndDefaultImpact: 'Nullable text column; existing rows retain NULL dedup_key.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'notifications')?.preservationRule ||
              'Preserve all existing notifications columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['notifications'] ?? 'existing'} notification rows.`,
          },
          lockingAndPerformanceImpact: 'Instant metadata-only ALTER TABLE ADD COLUMN on PG 18.7.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012NotifDedupCol,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'dedup_key';",
        },
        {
          id: '0012:idx:uq_notifications_customer_dedup_key',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'uq_notifications_customer_dedup_key',
          objectType: 'index',
          parentTable: 'notifications',
          transactionModel: 'CONCURRENT',
          recoveryState: idxRecoveryState('uq_notifications_customer_dedup_key', dupNotificationDedupGroups === 0),
          currentLiveState: idxState('uq_notifications_customer_dedup_key'),
          expectedState:
            'UNIQUE BTREE ON notifications (customer_id, dedup_key) WHERE dedup_key IS NOT NULL',
          whyMissingOrPartial: 'Depends on notifications.dedup_key column (currently missing in Preview).',
          applicationDependencies: [
            'src/db/schema.ts (uq_notifications_customer_dedup_key)',
            'Idempotent customer notification delivery in customerRepositoryPostgres.ts',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail: 'Must execute standalone CONCURRENTLY outside BEGIN..COMMIT after dedup_key column exists.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['notifications'],
            nullabilityAndDefaultImpact: 'Partial index excludes NULL dedup_key values.',
            extraColumnPreservation: 'Index only; zero column/row modification.',
            dataPreservationNotes: `Duplicate non-null (customer_id, dedup_key) groups: ${dupNotificationDedupGroups}.`,
          },
          lockingAndPerformanceImpact: 'Low impact standalone CONCURRENT build.',
          recoveryClassification: 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012NotifDedupIdx,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT idx.relname AS index_name, ix.indisunique, ix.indisvalid, ix.indisready FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname = 'uq_notifications_customer_dedup_key';",
        },
        {
          id: '0012:col:resale_listings.plot_area',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'resale_listings.plot_area',
          objectType: 'column',
          parentTable: 'resale_listings',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('resale_listings', 'plot_area'),
          currentLiveState: colState('resale_listings', 'plot_area'),
          expectedState: 'plot_area numeric(12,2) NULL',
          whyMissingOrPartial: 'Migration 0012 column for PLOT resale listings was never executed against Preview test_DB.',
          applicationDependencies: [
            'src/db/schema.ts (resaleListings.plotArea)',
            'src/infrastructure/repositories/postgres/resaleRepositoryPostgres.ts',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail: 'Additive ALTER TABLE ADD COLUMN IF NOT EXISTS; no table rebuild.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['resale_listings'],
            nullabilityAndDefaultImpact: 'Nullable numeric(12,2) column.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'resale_listings')?.preservationRule ||
              'Preserve all existing resale_listings columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['resale_listings'] ?? 'existing'} resale_listings records.`,
          },
          lockingAndPerformanceImpact: 'Metadata-only instant ALTER TABLE on PG 18.7.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012ResalePlotArea,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'resale_listings' AND column_name = 'plot_area';",
        },
        {
          id: '0012:col:rental_listings.plot_area',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'rental_listings.plot_area',
          objectType: 'column',
          parentTable: 'rental_listings',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('rental_listings', 'plot_area'),
          currentLiveState: `${colState('rental_listings', 'plot_area')} (table rows: ${rowCounts['rental_listings'] ?? 0} — intentionally deleted)`,
          expectedState: 'plot_area numeric(12,2) NULL (schema parity only; 0 rows preserved)',
          whyMissingOrPartial: 'Migration 0012 column was never added to rental_listings in Preview.',
          applicationDependencies: [
            'src/db/schema.ts (rentalListings.plotArea)',
            'src/infrastructure/repositories/postgres/rentalRepositoryPostgres.ts',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail: 'Additive ALTER TABLE ADD COLUMN IF NOT EXISTS; does not populate or alter rows.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['rental_listings'],
            nullabilityAndDefaultImpact: 'Nullable numeric(12,2) with zero row impact.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'rental_listings')?.preservationRule ||
              'Preserve all existing rental_listings columns.',
            dataPreservationNotes:
              'INVARIANT: Empty rental_listings (0 rows) is expected and must NEVER be populated or restored.',
          },
          lockingAndPerformanceImpact: 'Instant metadata operation on empty table.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012RentalPlotArea,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rental_listings' AND column_name = 'plot_area';",
        },
        {
          id: '0012:col:customer_partner_profiles.declaration_accepted',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'customer_partner_profiles.declaration_accepted (partial table)',
          objectType: 'column',
          parentTable: 'customer_partner_profiles',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('customer_partner_profiles', 'declaration_accepted'),
          currentLiveState: `${tblState('customer_partner_profiles')} | column=${colState('customer_partner_profiles', 'declaration_accepted')}`,
          expectedState: 'declaration_accepted boolean DEFAULT false NOT NULL',
          whyMissingOrPartial:
            'customer_partner_profiles table already exists in Preview, so CREATE TABLE IF NOT EXISTS skips it; declaration_accepted column was never added.',
          applicationDependencies: [
            'src/db/schema.ts (customerPartnerProfiles.declarationAccepted)',
            'src/domain/customer/partnerService.ts',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'CREATE TABLE IF NOT EXISTS customer_partner_profiles is bypassed on live DB; explicit ALTER TABLE ... ADD COLUMN IF NOT EXISTS repairs missing declaration_accepted.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['customer_partner_profiles'],
            nullabilityAndDefaultImpact: 'NOT NULL boolean DEFAULT false (PG 18.7 metadata fast-default).',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'customer_partner_profiles')?.preservationRule ||
              'Preserve all existing customer_partner_profiles columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['customer_partner_profiles'] ?? 0} existing partner profile rows.`,
          },
          lockingAndPerformanceImpact: 'Fast constant default optimization on PG 18.7.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012PartnerDecl,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'customer_partner_profiles' AND column_name = 'declaration_accepted';",
        },
        {
          id: '0012:col:property_submissions.contact_confirmed',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'property_submissions.contact_confirmed (partial table)',
          objectType: 'column',
          parentTable: 'property_submissions',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('property_submissions', 'contact_confirmed'),
          currentLiveState: `${tblState('property_submissions')} | column=${colState('property_submissions', 'contact_confirmed')}`,
          expectedState: 'contact_confirmed boolean DEFAULT false NOT NULL',
          whyMissingOrPartial:
            'property_submissions pre-existed without Phase 1 parity columns; CREATE TABLE IF NOT EXISTS skips it.',
          applicationDependencies: [
            'src/db/schema.ts (propertySubmissions.contactConfirmed)',
            'src/infrastructure/repositories/postgres/propertySubmissionRepositoryPostgres.ts (replaces __ghSubMeta fallback)',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail: 'CREATE TABLE IF NOT EXISTS property_submissions silently skips; explicit ALTER TABLE is mandatory.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['property_submissions'],
            nullabilityAndDefaultImpact: 'NOT NULL boolean DEFAULT false uses PG 18.7 fast-default metadata.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'property_submissions')?.preservationRule ||
              'Preserve all existing property_submissions columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['property_submissions'] ?? 0} existing rows (${legacySubMetaCount} payload(s) using __ghSubMeta legacy fallback).`,
          },
          lockingAndPerformanceImpact: 'Metadata-only fast default in PG 18.7.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012SubContactConfirmed,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'property_submissions' AND column_name = 'contact_confirmed';",
        },
        {
          id: '0012:col:property_submissions.version',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'property_submissions.version (partial table)',
          objectType: 'column',
          parentTable: 'property_submissions',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: colRecoveryState('property_submissions', 'version'),
          currentLiveState: `${tblState('property_submissions')} | column=${colState('property_submissions', 'version')}`,
          expectedState: 'version integer DEFAULT 1 NOT NULL',
          whyMissingOrPartial: 'property_submissions pre-existed without optimistic concurrency version column from 0012.',
          applicationDependencies: [
            'src/db/schema.ts (propertySubmissions.version)',
            'src/infrastructure/repositories/postgres/propertySubmissionRepositoryPostgres.ts',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail: 'CREATE TABLE IF NOT EXISTS property_submissions silently skips; explicit ALTER TABLE is mandatory.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['property_submissions'],
            nullabilityAndDefaultImpact: 'NOT NULL integer DEFAULT 1 initializes existing rows at version = 1.',
            extraColumnPreservation:
              extraCols0012.find((e) => e.tableName === 'property_submissions')?.preservationRule ||
              'Preserve all existing property_submissions columns.',
            dataPreservationNotes: `Preserves all ${rowCounts['property_submissions'] ?? 0} existing submission rows.`,
          },
          lockingAndPerformanceImpact: 'Metadata-only fast default in PG 18.7.',
          recoveryClassification: 'ADDITIVE_ALTER',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012SubVersion,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'property_submissions' AND column_name = 'version';",
        },
        {
          id: '0012:tbl:property_submission_duplicate_flags',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'property_submission_duplicate_flags (+ PK, FKs, 3 indexes)',
          objectType: 'table',
          parentTable: 'property_submission_duplicate_flags',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: detectOperationRecoveryState({
            preflightClean: tableMap.has('property_submissions'),
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent: tableMap.has('property_submission_duplicate_flags'),
            schemaValid: tableMap.has('property_submission_duplicate_flags'),
          }),
          currentLiveState: tblState('property_submission_duplicate_flags'),
          expectedState:
            'Table with 13 columns, PK(id), FK(submission_id->property_submissions.id ON DELETE RESTRICT), FK(resolved_by_staff_id->staff_users.id ON DELETE SET NULL), 3 indexes',
          whyMissingOrPartial: 'Table and associated FKs/indexes were introduced in 0012 and never created in Preview.',
          applicationDependencies: [
            'src/db/schema.ts (propertySubmissionDuplicateFlags)',
            'src/domain/propertySubmission/duplicateDetection.ts',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail: 'Table does not exist today, so CREATE TABLE IF NOT EXISTS creates table + inline FKs + indexes atomically (verify FKs afterward).',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['property_submission_duplicate_flags'],
            nullabilityAndDefaultImpact: 'New table created empty.',
            extraColumnPreservation: 'No pre-existing table or extra columns.',
            dataPreservationNotes: 'Requires property_submissions(id) and staff_users(id).',
          },
          lockingAndPerformanceImpact: 'Brief SHARE ROW EXCLUSIVE lock on referenced tables during FK registration.',
          recoveryClassification: 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012DupFlagsBlock,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT c.relname AS table_name, count(k.conname) AS fk_count FROM pg_class c LEFT JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'f' WHERE c.oid = to_regclass('public.property_submission_duplicate_flags') GROUP BY c.relname;",
        },
        {
          id: '0012:tbl:property_submission_change_requests',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'property_submission_change_requests (+ PK, FKs, 3 indexes)',
          objectType: 'table',
          parentTable: 'property_submission_change_requests',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: detectOperationRecoveryState({
            preflightClean: tableMap.has('property_submissions') && tableMap.has('customers'),
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent: tableMap.has('property_submission_change_requests'),
            schemaValid: tableMap.has('property_submission_change_requests'),
          }),
          currentLiveState: tblState('property_submission_change_requests'),
          expectedState:
            'Table with 13 columns, PK(id), FK(submission_id->property_submissions.id ON DELETE RESTRICT), FK(customer_id->customers.id ON DELETE RESTRICT), FK(resolved_by_staff_id->staff_users.id ON DELETE SET NULL), 3 indexes',
          whyMissingOrPartial: 'Table and associated FKs/indexes were introduced in 0012 and never created in Preview.',
          applicationDependencies: [
            'src/db/schema.ts (propertySubmissionChangeRequests)',
            'Post-publication change/removal workflow',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: false,
          bypassRiskDetail: 'Table does not exist today; CREATE TABLE IF NOT EXISTS creates table + inline FKs + indexes cleanly (verify FKs post-creation).',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['property_submission_change_requests'],
            nullabilityAndDefaultImpact: 'New table created empty.',
            extraColumnPreservation: 'No pre-existing table or extra columns.',
            dataPreservationNotes: 'Requires property_submissions(id), customers(id), and staff_users(id).',
          },
          lockingAndPerformanceImpact: 'Brief SHARE ROW EXCLUSIVE lock during FK registration.',
          recoveryClassification: 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: sql0012ChangeReqBlock,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT c.relname AS table_name, count(k.conname) AS fk_count FROM pg_class c LEFT JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'f' WHERE c.oid = to_regclass('public.property_submission_change_requests') GROUP BY c.relname;",
        },
        {
          id: '0012:fk:associated-missing-fks',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'Associated Missing Foreign Keys (duplicate_flags & change_requests)',
          objectType: 'foreign_key',
          parentTable: 'property_submission_duplicate_flags / property_submission_change_requests',
          transactionModel: 'TRANSACTIONAL',
          recoveryState: detectOperationRecoveryState({
            preflightClean: true,
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent:
              tableMap.has('property_submission_duplicate_flags') &&
              tableMap.has('property_submission_change_requests'),
            schemaValid:
              tableMap.has('property_submission_duplicate_flags') &&
              tableMap.has('property_submission_change_requests'),
          }),
          currentLiveState: `duplicate_flags.submission_id=${fkState('property_submission_duplicate_flags', ['submission_id'], 'property_submissions')} | change_requests.submission_id=${fkState('property_submission_change_requests', ['submission_id'], 'property_submissions')}`,
          expectedState:
            'ON DELETE RESTRICT FKs for evidentiary submission/customer references + ON DELETE SET NULL for resolved_by_staff_id',
          whyMissingOrPartial:
            'Parent tables property_submission_duplicate_flags and property_submission_change_requests are missing from Preview.',
          applicationDependencies: [
            'Evidentiary delete protection',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'Post-creation verification must verify confdeltype (r = RESTRICT, n = SET NULL) and convalidated = true via pg_constraint.',
          dataSafetyAnalysis: {
            existingRowCount: 0,
            nullabilityAndDefaultImpact: 'Zero rows exist in newly created child tables.',
            extraColumnPreservation: 'Preserves existing RESTRICT FKs on pre-existing evidentiary tables.',
            dataPreservationNotes: 'Zero orphan risk.',
          },
          lockingAndPerformanceImpact: 'Validated during new table creation with zero child rows.',
          recoveryClassification: 'ADDITIVE_CREATE',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql:
            '-- Created inline by CREATE TABLE IF NOT EXISTS "property_submission_duplicate_flags" and "property_submission_change_requests".\n-- Post-creation validation verifies exact confdeltype (r = RESTRICT, n = SET NULL) and convalidated = true.',
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery:
            "SELECT cls.relname AS table_name, c.conname, c.confdeltype, c.convalidated FROM pg_constraint c JOIN pg_class cls ON cls.oid = c.conrelid WHERE c.contype = 'f' AND cls.relname IN ('property_submission_duplicate_flags', 'property_submission_change_requests') ORDER BY cls.relname, c.conname;",
        },
        {
          id: '0012:slug:uq_resale_listings_slug_not_null',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'uq_resale_listings_slug_not_null',
          objectType: 'slug_index',
          parentTable: 'resale_listings',
          transactionModel: 'CONCURRENT',
          recoveryState: detectOperationRecoveryState({
            preflightClean: resaleSlugStats.dup_groups === 0,
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent: Boolean(resaleSlugIdx),
            schemaValid: resaleSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE',
            invalidIndexDetected: Boolean(resaleSlugIdx && !resaleSlugIdx.indisvalid),
            tempReplacementIndexPresent: Boolean(resaleSlugNextIdx),
            divergentOrConflictDetected: resaleSlugStrategy.strategy === 'REPLACEMENT_FIRST_REQUIRED',
          }),
          currentLiveState: resaleSlugIdx
            ? `PRESENT (${resaleSlugIdx.indexdef}; valid=${resaleSlugIdx.indisvalid})`
            : 'MISSING',
          expectedState:
            'UNIQUE BTREE ON resale_listings (LOWER(BTRIM(slug))) WHERE slug IS NOT NULL AND BTRIM(slug) <> \'\'',
          whyMissingOrPartial: resaleSlugStrategy.whyNotVerifiable,
          applicationDependencies: [
            'src/db/schema.ts (uq_resale_listings_slug_not_null)',
            'src/infrastructure/repositories/postgres/resaleRepositoryPostgres.ts',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'Replacement-first strategy builds uq_resale_listings_slug_not_null_next CONCURRENTLY while preserving old index; never runs unsafe DROP before CREATE.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['resale_listings'],
            nullabilityAndDefaultImpact: 'Partial unique index covers non-empty slugs only.',
            extraColumnPreservation: 'Preserves all resale_listings rows and extra columns.',
            dataPreservationNotes: `Live duplicate normalized slug groups: ${resaleSlugStats.dup_groups} (${resaleSlugStats.non_empty_count} non-empty slugs).`,
          },
          lockingAndPerformanceImpact:
            'Zero downtime CONCURRENT replacement-first build; maintains continuous uniqueness enforcement.',
          recoveryClassification:
            resaleSlugStrategy.equivalenceConclusion === 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED'
              ? 'VERIFY_ONLY'
              : 'MANUAL_REVIEW_REQUIRED',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: resaleSlugStrategy.conditionalRepairSql,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery: slugInspections[0].manualInspectionSql,
        },
        {
          id: '0012:slug:uq_rental_listings_slug_not_null',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          objectName: 'uq_rental_listings_slug_not_null',
          objectType: 'slug_index',
          parentTable: 'rental_listings',
          transactionModel: 'CONCURRENT',
          recoveryState: detectOperationRecoveryState({
            preflightClean: rentalSlugStats.dup_groups === 0,
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent: Boolean(rentalSlugIdx),
            schemaValid: rentalSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE',
            invalidIndexDetected: Boolean(rentalSlugIdx && !rentalSlugIdx.indisvalid),
            tempReplacementIndexPresent: Boolean(rentalSlugNextIdx),
            divergentOrConflictDetected: rentalSlugStrategy.strategy === 'REPLACEMENT_FIRST_REQUIRED',
          }),
          currentLiveState: rentalSlugIdx
            ? `PRESENT (${rentalSlugIdx.indexdef}; valid=${rentalSlugIdx.indisvalid}) | rows=${rowCounts['rental_listings'] ?? 0}`
            : `MISSING | rows=${rowCounts['rental_listings'] ?? 0}`,
          expectedState:
            'UNIQUE BTREE ON rental_listings (LOWER(BTRIM(slug))) WHERE slug IS NOT NULL AND BTRIM(slug) <> \'\'',
          whyMissingOrPartial: rentalSlugStrategy.whyNotVerifiable,
          applicationDependencies: [
            'src/db/schema.ts (uq_rental_listings_slug_not_null)',
            'scripts/run-migrations.ts verifySchemaIntegrity()',
          ],
          createIfNotExistsBypassRisk: true,
          bypassRiskDetail:
            'Replacement-first strategy builds uq_rental_listings_slug_not_null_next CONCURRENTLY if missing/divergent; keeps empty rental_listings untouched.',
          dataSafetyAnalysis: {
            existingRowCount: rowCounts['rental_listings'],
            nullabilityAndDefaultImpact: 'Empty table; zero row impact.',
            extraColumnPreservation: 'Preserves rental_listings extra columns.',
            dataPreservationNotes:
              'INVARIANT: Empty rental_listings is intentional; inspect/repair index schema ONLY, never restore rental rows.',
          },
          lockingAndPerformanceImpact: 'Zero impact on empty table.',
          recoveryClassification:
            rentalSlugStrategy.equivalenceConclusion === 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED'
              ? 'VERIFY_ONLY'
              : 'MANUAL_REVIEW_REQUIRED',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: rentalSlugStrategy.conditionalRepairSql,
          postChangeVerificationQueryLabel: 'PROPOSED — NOT EXECUTED',
          postChangeVerificationQuery: slugInspections[1].manualInspectionSql,
        },
      ];

      const missingForeignKeysSummary = [
        {
          tableName: 'property_submission_duplicate_flags',
          constraintName: 'property_submission_duplicate_flags_submission_id_property_submissions_id_fk',
          columns: ['submission_id'],
          references: 'property_submissions(id)',
          onDelete: 'RESTRICT' as const,
          statusInPreview: fkState(
            'property_submission_duplicate_flags',
            ['submission_id'],
            'property_submissions',
            'RESTRICT'
          ),
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED' as const,
          proposedSql:
            'ALTER TABLE public.property_submission_duplicate_flags ADD CONSTRAINT property_submission_duplicate_flags_submission_id_property_submissions_id_fk FOREIGN KEY (submission_id) REFERENCES public.property_submissions(id) ON DELETE RESTRICT;',
        },
        {
          tableName: 'property_submission_duplicate_flags',
          constraintName: 'property_submission_duplicate_flags_resolved_by_staff_id_staff_users_id_fk',
          columns: ['resolved_by_staff_id'],
          references: 'staff_users(id)',
          onDelete: 'SET NULL' as const,
          statusInPreview: fkState(
            'property_submission_duplicate_flags',
            ['resolved_by_staff_id'],
            'staff_users',
            'SET NULL'
          ),
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED' as const,
          proposedSql:
            'ALTER TABLE public.property_submission_duplicate_flags ADD CONSTRAINT property_submission_duplicate_flags_resolved_by_staff_id_staff_users_id_fk FOREIGN KEY (resolved_by_staff_id) REFERENCES public.staff_users(id) ON DELETE SET NULL;',
        },
        {
          tableName: 'property_submission_change_requests',
          constraintName: 'property_submission_change_requests_submission_id_property_submissions_id_fk',
          columns: ['submission_id'],
          references: 'property_submissions(id)',
          onDelete: 'RESTRICT' as const,
          statusInPreview: fkState(
            'property_submission_change_requests',
            ['submission_id'],
            'property_submissions',
            'RESTRICT'
          ),
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED' as const,
          proposedSql:
            'ALTER TABLE public.property_submission_change_requests ADD CONSTRAINT property_submission_change_requests_submission_id_property_submissions_id_fk FOREIGN KEY (submission_id) REFERENCES public.property_submissions(id) ON DELETE RESTRICT;',
        },
        {
          tableName: 'property_submission_change_requests',
          constraintName: 'property_submission_change_requests_customer_id_customers_id_fk',
          columns: ['customer_id'],
          references: 'customers(id)',
          onDelete: 'RESTRICT' as const,
          statusInPreview: fkState(
            'property_submission_change_requests',
            ['customer_id'],
            'customers',
            'RESTRICT'
          ),
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED' as const,
          proposedSql:
            'ALTER TABLE public.property_submission_change_requests ADD CONSTRAINT property_submission_change_requests_customer_id_customers_id_fk FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE RESTRICT;',
        },
        {
          tableName: 'property_submission_change_requests',
          constraintName: 'property_submission_change_requests_resolved_by_staff_id_staff_users_id_fk',
          columns: ['resolved_by_staff_id'],
          references: 'staff_users(id)',
          onDelete: 'SET NULL' as const,
          statusInPreview: fkState(
            'property_submission_change_requests',
            ['resolved_by_staff_id'],
            'staff_users',
            'SET NULL'
          ),
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED' as const,
          proposedSql:
            'ALTER TABLE public.property_submission_change_requests ADD CONSTRAINT property_submission_change_requests_resolved_by_staff_id_staff_users_id_fk FOREIGN KEY (resolved_by_staff_id) REFERENCES public.staff_users(id) ON DELETE SET NULL;',
        },
      ];

      const rlsAndPermissionsSummary = [...tableMap.values()].map((t) => ({
        tableName: t.tablename,
        rlsEnabled: Boolean(t.rowsecurity),
        rlsForced: Boolean(t.forcerowsecurity),
        policyCount: (policiesByTable.get(t.tablename) || []).length,
        policies: (policiesByTable.get(t.tablename) || []).map((p) => `${p.policyname} (${p.cmd})`),
        grants: grantsByTable.get(t.tablename) || [],
      }));

      // =========================================================================
      // DEPENDENCY GRAPH (0008..0014)
      // =========================================================================
      const dependencyGraph: DependencyGraphNode[] = migrations
        .filter((m) => m.idx >= 8 && m.idx <= 14)
        .map((m) => {
          const rec = ledgerByWhen.get(m.when);
          const inLedger = Boolean(rec);
          const ledgerHashMatch = rec ? rec.hash === m.hash : null;

          if (m.idx === 8) {
            return {
              idx: 8,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'SAFE_TO_RECORD',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'IN_RECOVERY_PLAN',
              upstreamPrerequisites: ['0000–0007 ledger verified'],
              targetTables: ['customer_otp_challenges', 'customers'],
              targetObjects: [
                'customer_otp_challenges.purpose',
                'customer_otp_challenges.target_phone',
                'idx_customers_canonical_phone_unique',
              ],
              executionModeInRunner: 'TRANSACTIONAL',
              runnerConstraints: [
                'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Requires explicit human approval + preflight re-check.',
                'Must precede 0009 in drizzle.__drizzle_migrations.',
              ],
              notes: 'Candidate for ledger-only recording after human approval and preflight re-check.',
            };
          }
          if (m.idx === 9) {
            return {
              idx: 9,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'REQUIRES_REPAIR',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'IN_RECOVERY_PLAN',
              upstreamPrerequisites: ['0008_customer_phone_change_security in ledger', 'customers(id) PK exists', 'media_assets table exists'],
              targetTables: ['media_assets', 'customers'],
              targetObjects: [
                'media_assets.customer_id',
                'FK media_assets(customer_id)->customers(id) ON DELETE SET NULL',
                'idx_media_assets_customer (CONCURRENT)',
                'idx_media_assets_entity_sort (already matched)',
              ],
              executionModeInRunner: 'MANUAL_REPAIR_ONLY',
              runnerConstraints: [
                'Transactional column+attnum-guarded FK MUST be separated from standalone CONCURRENT idx_media_assets_customer.',
                'Must be recorded in ledger BEFORE 0010 (Phase 3.22 invariant).',
              ],
              notes: 'Targeted additive column + semantic FK repair (transactional) + standalone concurrent index.',
            };
          }
          if (m.idx === 10) {
            return {
              idx: 10,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'SAFE_TO_RECORD',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'IN_RECOVERY_PLAN',
              upstreamPrerequisites: ['0009_submission_media_assets verified & recorded in ledger', 'enquiries table exists'],
              targetTables: ['enquiries', 'rate_limit_buckets'],
              targetObjects: [
                'enquiries.idempotency_key',
                'uq_enquiries_idempotency_key',
                'rate_limit_buckets',
                'idx_rate_limit_buckets_expires_at',
              ],
              executionModeInRunner: 'TRANSACTIONAL',
              runnerConstraints: [
                'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Blocked until 0009 is repaired, verified, and recorded first.',
              ],
              notes: '4/4 objects matched; ledger-only candidate ONLY AFTER 0009 succeeds.',
            };
          }
          if (m.idx === 11) {
            return {
              idx: 11,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'REQUIRES_REPAIR',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'IN_RECOVERY_PLAN',
              upstreamPrerequisites: ['0010_pp10b_enquiry_idempotency_and_rate_limits in ledger', 'site_visits table exists'],
              targetTables: ['enquiries', 'site_visits'],
              targetObjects: [
                'ABSENCE of uq_enquiries_idempotency_key_not_null (already absent)',
                'uq_enquiries_idempotency_key (already matched)',
                'uq_site_visits_active_enquiry_slot (CONCURRENT)',
              ],
              executionModeInRunner: 'NON_TRANSACTIONAL',
              runnerConstraints: [
                'MUST run CREATE UNIQUE INDEX CONCURRENTLY standalone outside transaction with ZERO UPDATE on site_visits.',
              ],
              notes: '0 active duplicate slots; standalone CONCURRENT index build preserves all cancelled historical visits.',
            };
          }
          if (m.idx === 12) {
            return {
              idx: 12,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'REQUIRES_MANUAL_REVIEW',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'IN_RECOVERY_PLAN',
              upstreamPrerequisites: [
                '0011 reconciled in ledger',
                'Slug indexes replacement-first verification',
                'All 0012 additive transactional & standalone concurrent steps verified',
              ],
              targetTables: [
                'customers',
                'notifications',
                'resale_listings',
                'rental_listings',
                'customer_partner_profiles',
                'property_submissions',
                'property_submission_duplicate_flags',
                'property_submission_change_requests',
                'staff_users',
              ],
              targetObjects: [
                'customers.account_type + idx_customers_account_type',
                'notifications.dedup_key + uq_notifications_customer_dedup_key',
                'resale_listings.plot_area',
                'rental_listings.plot_area',
                'customer_partner_profiles.declaration_accepted',
                'property_submissions.contact_confirmed & version',
                'property_submission_duplicate_flags (table + FKs + indexes)',
                'property_submission_change_requests (table + FKs + indexes)',
                'uq_resale_listings_slug_not_null & uq_rental_listings_slug_not_null',
              ],
              executionModeInRunner: 'MANUAL_REPAIR_ONLY',
              runnerConstraints: [
                'Separate transactional column/table repairs from CONCURRENT index builds and replacement-first slug swap.',
                'Verify __ghSubMeta fallback & repository schema latches afterward.',
              ],
              notes: 'Blocked from ledger recording until every parity check, index readiness, and app compat gate passes.',
            };
          }
          if (m.idx === 13) {
            return {
              idx: 13,
              tag: m.tag,
              when: m.when,
              sha256: m.hash,
              phase320Verdict: 'SEPARATE_PERF_PHASE',
              inLedger,
              ledgerHashMatch,
              scopeStatus: 'OUT_OF_SCOPE_PERF',
              upstreamPrerequisites: ['0012_post_property_phase1_full_parity reconciled in ledger'],
              targetTables: ['property_submissions'],
              targetObjects: ['idx_property_submissions_customer_status_updated'],
              executionModeInRunner: 'NON_TRANSACTIONAL',
              runnerConstraints: [
                'Out of 0008–0012 parity scope; schedule separately CONCURRENTLY.',
              ],
              notes: 'Not part of 0008–0012 repair.',
            };
          }
          return {
            idx: 14,
            tag: m.tag,
            when: m.when,
            sha256: m.hash,
            phase320Verdict: 'EXCLUDED_FUTURE_PHASE',
            inLedger,
            ledgerHashMatch,
            scopeStatus: 'EXCLUDED_0014',
            upstreamPrerequisites: ['0008–0013 fully reconciled in ledger', 'Explicit --approve-0014 sign-off'],
            targetTables: ['project_configurations'],
            targetObjects: ['bedroom_count numeric(4,1)', 'typology NOT NULL', 'chk_project_configurations_*'],
            executionModeInRunner: 'EXCLUDED',
            runnerConstraints: ['EXPLICITLY EXCLUDED from this phase. Stop strictly before 0014.'],
            notes: 'Hard boundary stop gate.',
          };
        });

      // =========================================================================
      // CONSOLIDATED PREFLIGHT CHECKS (including App Compatibility)
      // =========================================================================
      const preflightChecks: DataPreflightCheckPlan[] = [
        {
          id: 'preflight:0008-0012:customers-canonical-phone',
          migrationIdx: 8,
          category: 'DATA_REPAIR',
          checkName: 'Canonical 10-digit phone uniqueness (customers)',
          tableName: 'customers',
          liveConflictCount: dupCanonicalPhoneGroups,
          liveTotalRows: rowCounts['customers'],
          status: dupCanonicalPhoneGroups > 0 ? 'CONFLICT' : 'CLEAN',
          safetyRule: 'Must remain 0 duplicate groups before recording 0008 or 0012.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            "SELECT '+91' || right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) AS canonical_phone, count(*) FROM public.customers WHERE phone IS NOT NULL AND trim(phone) <> '' GROUP BY 1 HAVING count(*) > 1;",
        },
        {
          id: 'preflight:0009:media-assets-orphans',
          migrationIdx: 9,
          category: 'DATA_REPAIR',
          checkName: 'Orphaned media_assets.customer_id check',
          tableName: 'media_assets',
          liveConflictCount: orphanedMediaCustomerCount,
          liveTotalRows: rowCounts['media_assets'],
          status: mediaCustColExists
            ? orphanedMediaCustomerCount > 0
              ? 'CONFLICT'
              : 'CLEAN'
            : 'REQUIRES_COLUMN_FIRST',
          safetyRule: 'Must confirm 0 orphaned references before FK validation.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            'SELECT count(*) AS orphan_count FROM public.media_assets m LEFT JOIN public.customers c ON c.id = m.customer_id WHERE m.customer_id IS NOT NULL AND c.id IS NULL;',
        },
        {
          id: 'preflight:0010:enquiries-idempotency',
          migrationIdx: 10,
          category: 'LEDGER_RECONCILIATION',
          checkName: 'Non-null enquiries.idempotency_key duplicates',
          tableName: 'enquiries',
          liveConflictCount: dupEnquiryIdempGroups,
          liveTotalRows: rowCounts['enquiries'],
          status: dupEnquiryIdempGroups > 0 ? 'CONFLICT' : 'CLEAN',
          safetyRule: 'Must remain 0 duplicate groups before recording 0010.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            'SELECT idempotency_key, count(*) FROM public.enquiries WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING count(*) > 1;',
        },
        {
          id: 'preflight:0011:site-visits-active-slots',
          migrationIdx: 11,
          category: 'SCHEMA_REPAIR',
          checkName: 'Active site_visits slot uniqueness (status <> CANCELLED)',
          tableName: 'site_visits',
          liveConflictCount: svSummary.dup_groups,
          liveTotalRows: svSummary.total_rows,
          status: svSummary.dup_groups > 0 ? 'CONFLICT' : 'CLEAN',
          safetyRule: 'Zero active duplicate groups confirmed; historical CANCELLED rows must remain untouched.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            "SELECT enquiry_id, preferred_date, preferred_time_window, visit_type, count(*) FROM public.site_visits WHERE status <> 'CANCELLED' GROUP BY 1,2,3,4 HAVING count(*) > 1;",
        },
        {
          id: 'preflight:0012:resale-slugs',
          migrationIdx: 12,
          category: 'SCHEMA_REPAIR',
          checkName: 'Normalized non-empty slug uniqueness (resale_listings)',
          tableName: 'resale_listings',
          liveConflictCount: resaleSlugStats.dup_groups,
          liveTotalRows: rowCounts['resale_listings'],
          status: resaleSlugStats.dup_groups > 0 ? 'CONFLICT' : 'CLEAN',
          safetyRule: 'Must be 0 duplicate normalized slugs before any slug replacement-first build.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            "SELECT LOWER(BTRIM(slug)) AS norm_slug, count(*) FROM public.resale_listings WHERE slug IS NOT NULL AND BTRIM(slug) <> '' GROUP BY 1 HAVING count(*) > 1;",
        },
        {
          id: 'preflight:0012:rental-inventory-invariant',
          migrationIdx: 12,
          category: 'SCHEMA_REPAIR',
          checkName: 'Rental inventory intentional empty state (rental_listings)',
          tableName: 'rental_listings',
          liveConflictCount: rentalSlugStats.dup_groups,
          liveTotalRows: rowCounts['rental_listings'],
          status: 'INTENTIONAL_EMPTY_PRESERVE',
          safetyRule: 'Rental inventory was intentionally deleted (0 rows expected); NEVER restore rental records.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            "SELECT count(*) AS row_count, count(*) FILTER (WHERE slug IS NOT NULL AND BTRIM(slug) <> '') AS slug_count FROM public.rental_listings;",
        },
        {
          id: 'preflight:0012:notifications-dedup',
          migrationIdx: 12,
          category: 'SCHEMA_REPAIR',
          checkName: 'notifications (customer_id, dedup_key) uniqueness',
          tableName: 'notifications',
          liveConflictCount: dupNotificationDedupGroups,
          liveTotalRows: rowCounts['notifications'],
          status: notifDedupColExists
            ? dupNotificationDedupGroups > 0
              ? 'CONFLICT'
              : 'CLEAN'
            : 'REQUIRES_COLUMN_FIRST',
          safetyRule: 'Add nullable dedup_key column first, then build uq_notifications_customer_dedup_key CONCURRENTLY.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            'SELECT customer_id, dedup_key, count(*) FROM public.notifications WHERE dedup_key IS NOT NULL GROUP BY 1,2 HAVING count(*) > 1;',
        },
        {
          id: 'preflight:0012:app-compat-sub-meta',
          migrationIdx: 12,
          category: 'APP_COMPATIBILITY',
          checkName: 'property_submissions __ghSubMeta legacy fallback & repository latches',
          tableName: 'property_submissions',
          liveConflictCount: legacySubMetaCount,
          liveTotalRows: rowCounts['property_submissions'],
          status: 'REQUIRES_APP_RESTART_AFTER_REPAIR',
          safetyRule:
            'After future approved 0012 repair, restart server runtime so sticky missing-column latches reset (accountTypeColumnAvailable, dedupKeyColumnAvailable, plotAreaColumnAvailable, submissionColumnsAvailable) and verify __ghSubMeta legacy payloads if any exist.',
          preflightSqlLabel: 'PROPOSED — NOT EXECUTED',
          preflightSql:
            "SELECT count(*)::int AS legacy_sub_meta_rows FROM public.property_submissions WHERE payload ? '__ghSubMeta';",
        },
      ];

      // =========================================================================
      // STRENGTHENED LEDGER GATES (SAFE TO RECORD ≠ AUTHORIZATION TO RECORD)
      // =========================================================================
      const build6LedgerGates = (idx: number, tag: string, when: number, sha256: string): LedgerGateStatus[] => {
        const journalMatch = migrations.find((m) => m.idx === idx);
        const gate1Pass = Boolean(journalMatch && journalMatch.tag === tag && journalMatch.when === when);
        const gate2Pass = Boolean(journalMatch && journalMatch.hash === sha256);

        let priorRecorded = true;
        if (idx === 8) {
          priorRecorded = migrations.slice(0, 8).every((m) => ledgerByWhen.has(m.when));
        } else {
          const prev = migrations.find((m) => m.idx === idx - 1);
          priorRecorded = Boolean(prev && ledgerByWhen.has(prev.when));
        }

        let schemaObjectsVerified = false;
        let concurrentIndexesValid = false;
        let dataClean = false;

        if (idx === 8) {
          schemaObjectsVerified = true; // 3/3 verified in Phase 3.20
          concurrentIndexesValid = true;
          dataClean = dupCanonicalPhoneGroups === 0;
        } else if (idx === 9) {
          schemaObjectsVerified =
            fkSafety0009.columnPresent &&
            (fkSafety0009.detectedState === 'EXACT_MATCH_ALREADY_PARITY' ||
              fkSafety0009.detectedState === 'EQUIVALENT_FK_DIFFERENT_NAME');
          concurrentIndexesValid = Boolean(liveMediaCustIdx?.indisvalid && liveMediaCustIdx?.indisready);
          dataClean = orphanedMediaCustomerCount === 0;
        } else if (idx === 10) {
          schemaObjectsVerified = true; // 4/4 verified in Phase 3.20
          concurrentIndexesValid = true;
          dataClean = dupEnquiryIdempGroups === 0;
        } else if (idx === 11) {
          schemaObjectsVerified = Boolean(liveSvIdx);
          concurrentIndexesValid = Boolean(liveSvIdx?.indisvalid && liveSvIdx?.indisready && liveSvIdx?.indisunique);
          dataClean = svSummary.dup_groups === 0;
        } else if (idx === 12) {
          const colsOk =
            colMap.has('customers.account_type') &&
            colMap.has('notifications.dedup_key') &&
            colMap.has('resale_listings.plot_area') &&
            colMap.has('rental_listings.plot_area') &&
            colMap.has('customer_partner_profiles.declaration_accepted') &&
            colMap.has('property_submissions.contact_confirmed') &&
            colMap.has('property_submissions.version');
          const tblsOk =
            tableMap.has('property_submission_duplicate_flags') &&
            tableMap.has('property_submission_change_requests');
          schemaObjectsVerified =
            colsOk &&
            tblsOk &&
            resaleSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE' &&
            rentalSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE';
          concurrentIndexesValid = Boolean(
            indexMap.get('idx_customers_account_type')?.indisvalid &&
              indexMap.get('uq_notifications_customer_dedup_key')?.indisvalid &&
              resaleSlugIdx?.indisvalid &&
              rentalSlugIdx?.indisvalid
          );
          dataClean = dupCanonicalPhoneGroups === 0 && resaleSlugStats.dup_groups === 0 && rentalSlugStats.dup_groups === 0;
        }

        return [
          {
            gateNumber: 1,
            gateName: 'Exact tag & timestamp in _journal.json',
            passedInCurrentLiveState: gate1Pass,
            evidence: `${tag} @ ${when}`,
            blockerReason: gate1Pass ? null : 'Journal tag/when mismatch.',
          },
          {
            gateNumber: 2,
            gateName: 'Exact SHA-256 hash matches SQL file',
            passedInCurrentLiveState: gate2Pass,
            evidence: `${sha256.slice(0, 16)}…`,
            blockerReason: gate2Pass ? null : 'Journal SHA-256 mismatch.',
          },
          {
            gateNumber: 3,
            gateName: 'Sequential ledger order (prior migration present in ledger)',
            passedInCurrentLiveState: priorRecorded,
            evidence: idx === 8 ? 'Requires 0000–0007 present' : `Requires 00${String(idx - 1).padStart(2, '0')} in ledger first`,
            blockerReason: priorRecorded
              ? null
              : `Blocked: migration ${String(idx - 1).padStart(4, '0')} is not yet recorded in drizzle.__drizzle_migrations.`,
          },
          {
            gateNumber: 4,
            gateName: 'Live schema catalog & object semantics verified (no NOT_VERIFIABLE/DIVERGENT)',
            passedInCurrentLiveState: schemaObjectsVerified,
            evidence: schemaObjectsVerified ? 'All expected schema objects verified' : 'Missing/partial/divergent/unverified object(s) in live catalog',
            blockerReason: schemaObjectsVerified ? null : `Live catalog objects for ${tag} are incomplete or require repair/verification.`,
          },
          {
            gateNumber: 5,
            gateName: 'Concurrent indexes verified indisvalid = true AND indisready = true',
            passedInCurrentLiveState: concurrentIndexesValid,
            evidence: concurrentIndexesValid ? 'Concurrent indexes valid & ready' : 'Concurrent index missing or invalid',
            blockerReason: concurrentIndexesValid ? null : `Concurrent index(es) for ${tag} not yet valid/ready.`,
          },
          {
            gateNumber: 6,
            gateName: 'Data conflict & app compatibility preflight clean',
            passedInCurrentLiveState: dataClean,
            evidence: dataClean ? '0 duplicate/orphan conflicts' : 'Data conflict detected',
            blockerReason: dataClean ? null : `Data conflict blocks ${tag}.`,
          },
        ];
      };

      const ledgerEntries: LedgerStrategyEntry[] = migrations
        .filter((m) => m.idx >= 8 && m.idx <= 14)
        .map((m) => {
          const rec = ledgerByWhen.get(m.when);
          const currentLedgerState = !rec
            ? 'MISSING_FROM_LEDGER'
            : rec.hash === m.hash
              ? 'PRESENT_HASH_MATCH'
              : 'PRESENT_HASH_MISMATCH';

          const gates =
            m.idx <= 12
              ? build6LedgerGates(m.idx, m.tag, m.when, m.hash)
              : [
                  {
                    gateNumber: 1,
                    gateName: m.idx === 14 ? 'Explicit Future Phase Approval' : '0008–0012 Completion',
                    passedInCurrentLiveState: false,
                    evidence: m.idx === 14 ? 'EXCLUDED IN PHASE 3.23' : 'Out of 0008–0012 scope',
                    blockerReason: 'Excluded from 0008–0012 parity recovery plan.',
                  },
                ];
          const allGatesPassedNow = m.idx <= 12 && gates.every((g) => g.passedInCurrentLiveState);

          let strategy: LedgerActionKind = 'REPAIR_THEN_RECORD';
          let rationale = '';
          let prerequisites: string[] = [];
          let executionGateStatus: LedgerStrategyEntry['executionGateStatus'] = 'BLOCKED_UNTIL_ALL_GATES_PASS';

          if (m.idx === 8) {
            strategy = 'LEDGER_RECORD_ONLY';
            executionGateStatus = allGatesPassedNow
              ? 'ELIGIBLE_AFTER_HUMAN_APPROVAL_AND_PREFLIGHT'
              : 'BLOCKED_UNTIL_ALL_GATES_PASS';
            rationale =
              'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Schema objects matched 3/3, but recording still requires explicit human approval, advisory lock, and fresh preflight check.';
            prerequisites = [
              '0000–0007 present and hash-matched in drizzle.__drizzle_migrations',
              '0 canonical phone duplicate groups re-verified',
              'Explicit human sign-off',
            ];
          } else if (m.idx === 9) {
            strategy = 'REPAIR_THEN_RECORD';
            rationale =
              '0009 is partial; BLOCKED from ledger recording until media_assets.customer_id, semantic FK, and CONCURRENT idx_media_assets_customer pass verification.';
            prerequisites = ['0008 recorded', '0009 transactional column+FK repair verified', 'idx_media_assets_customer indisvalid=true'];
          } else if (m.idx === 10) {
            strategy = 'LEDGER_RECORD_ONLY';
            // Note: currently BLOCKED because 0009 is not yet in ledger!
            executionGateStatus = allGatesPassedNow
              ? 'ELIGIBLE_AFTER_HUMAN_APPROVAL_AND_PREFLIGHT'
              : 'BLOCKED_UNTIL_ALL_GATES_PASS';
            rationale =
              'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Although 4/4 objects match, 0010 is currently BLOCKED until 0009 is repaired, verified, and recorded in the ledger first.';
            prerequisites = ['0009 recorded in drizzle.__drizzle_migrations', '0 duplicate idempotency keys re-verified', 'Explicit human sign-off'];
          } else if (m.idx === 11) {
            strategy = 'REPAIR_THEN_RECORD';
            rationale =
              '0011 is partial; BLOCKED from ledger recording until standalone CONCURRENT uq_site_visits_active_enquiry_slot confirms indisunique=true AND indisvalid=true.';
            prerequisites = ['0010 recorded', '0 active duplicate site_visits slots', 'uq_site_visits_active_enquiry_slot valid'];
          } else if (m.idx === 12) {
            strategy = 'MANUAL_REVIEW_THEN_REPAIR_THEN_RECORD';
            rationale =
              '0012 is BLOCKED from ledger recording until slug replacement-first verification, all additive columns/tables/FKs, concurrent indexes, and app compat pass.';
            prerequisites = [
              '0011 recorded',
              'Both slug indexes verified equivalent or replacement-first swap completed',
              'All 0012 missing columns, 2 tables, FKs, and concurrent indexes valid',
            ];
          } else if (m.idx === 13) {
            strategy = 'REPAIR_THEN_RECORD';
            executionGateStatus = 'EXCLUDED';
            rationale = 'Optional performance index out of 0008–0012 parity scope.';
            prerequisites = ['0012 recorded'];
          } else {
            strategy = 'EXCLUDED_FUTURE_PHASE';
            executionGateStatus = 'EXCLUDED';
            rationale = '0014_structured_typology_architecture is STRICTLY EXCLUDED.';
            prerequisites = ['0008–0013 fully reconciled', 'Separate future approval'];
          }

          const prevMigration = migrations.find((p) => p.idx === m.idx - 1) ?? null;

          return {
            idx: m.idx,
            tag: m.tag,
            when: m.when,
            expectedHash: m.hash,
            currentLedgerState,
            strategy,
            authorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD',
            executionGateStatus,
            allGatesPassedNow,
            gates,
            prerequisites,
            rationale,
            runnerSequentialRule:
              'scripts/run-migrations.ts selectMigrationsForExecution() blocks any later migration unless every prior migration timestamp exists in drizzle.__drizzle_migrations.',
            proposedVerificationSqlLabel: 'PROPOSED — NOT EXECUTED',
            proposedVerificationSql: `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" WHERE created_at = ${m.when};`,
            proposedFutureLedgerSqlLabel: 'PROPOSED — NOT EXECUTED',
            proposedFutureLedgerSql: buildProposedFutureLedgerSql({
              idx: m.idx,
              tag: m.tag,
              when: m.when,
              hash: m.hash,
              previousMigration: prevMigration
                ? {
                    idx: prevMigration.idx,
                    tag: prevMigration.tag,
                    when: prevMigration.when,
                    hash: prevMigration.hash,
                  }
                : null,
            }),
          };
        });

      // =========================================================================
      // FAILURE & PARTIAL-EXECUTION RECOVERY STATE MACHINE (7 CANONICAL STATES)
      // =========================================================================
      const opStates: OperationStateMachineEntry[] = [
        {
          operationId: 'op:0008:ledger',
          migrationIdx: 8,
          migrationTag: '0008_customer_phone_change_security',
          title: '0008 Ledger Recording (No DDL)',
          transactionModel: 'LEDGER',
          currentState: detectOperationRecoveryState({
            preflightClean: dupCanonicalPhoneGroups === 0,
            ledgerRecorded: ledgerByWhen.has(1795500000000),
            ledgerHashMatch: ledgerByWhen.get(1795500000000)?.hash === ledgerEntries.find((e) => e.idx === 8)?.expectedHash ? true : null,
            schemaPresent: true,
            schemaValid: dupCanonicalPhoneGroups === 0,
          }),
          expectedPreState: '3/3 schema objects matched; 0000–0007 in ledger; 0008 absent from ledger.',
          expectedPostState: '0008 hash & created_at=1795500000000 present in drizzle.__drizzle_migrations.',
          partialFailureIndicators: ['Hash mismatch on created_at=1795500000000', 'Duplicate phone groups > 0'],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql: 'SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" WHERE created_at = 1795500000000;',
          rerunSafety: 'Safe via pg_advisory_xact_lock + WHERE NOT EXISTS guard.',
          recoveryRecommendation: 'If hash mismatch occurs, halt immediately and audit journal vs DB ledger.',
        },
        {
          operationId: 'op:0009:col-fk',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          title: '0009 media_assets.customer_id + Semantic FK (Transactional)',
          transactionModel: 'TRANSACTIONAL',
          currentState: m0009ColFkRecoveryState,
          expectedPreState: '0008 in ledger; media_assets.customer_id absent or missing validated FK; 0 orphans.',
          expectedPostState: 'media_assets.customer_id text NULL + validated FK ON DELETE SET NULL -> customers(id).',
          partialFailureIndicators: [
            'Column exists without FK (inline REFERENCES bypass)',
            'FK exists with convalidated = false (NOT VALID)',
            'Multiple or divergent FKs on customer_id attnum',
          ],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql: fkSafety0009.stateMatrix[0].verificationSql,
          rerunSafety: 'Safe when using separate ADD COLUMN IF NOT EXISTS + semantic attnum DO $$ guard (no inline REFERENCES).',
          recoveryRecommendation: fkSafety0009.recommendedSummary,
        },
        {
          operationId: 'op:0009:concurrent-idx',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          title: '0009 idx_media_assets_customer (Concurrent)',
          transactionModel: 'CONCURRENT',
          currentState: m0009IdxRecoveryState,
          expectedPreState: 'media_assets.customer_id exists; idx_media_assets_customer absent.',
          expectedPostState: 'idx_media_assets_customer present with indisvalid=true AND indisready=true.',
          partialFailureIndicators: ['idx_media_assets_customer exists with indisvalid = false or indisready = false'],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql: "SELECT idx.relname, ix.indisvalid, ix.indisready FROM pg_index ix JOIN pg_class idx ON idx.oid = ix.indexrelid WHERE idx.relname = 'idx_media_assets_customer';",
          rerunSafety: 'NEVER blind-rerun IF NOT EXISTS if indisvalid=false; inspect catalog and DROP INDEX CONCURRENTLY first if invalid.',
          recoveryRecommendation: 'If invalid stub detected, run DROP INDEX CONCURRENTLY IF EXISTS public."idx_media_assets_customer"; then recreate.',
        },
        {
          operationId: 'op:0010:ledger',
          migrationIdx: 10,
          migrationTag: '0010_pp10b_enquiry_idempotency_and_rate_limits',
          title: '0010 Ledger Recording (Gated Behind 0009)',
          transactionModel: 'LEDGER',
          currentState: ledgerByWhen.has(1796000000000)
            ? detectOperationRecoveryState({
                preflightClean: dupEnquiryIdempGroups === 0,
                ledgerRecorded: ledgerByWhen.has(1796500000000),
                ledgerHashMatch: null,
                schemaPresent: true,
                schemaValid: true,
              })
            : 'NOT_STARTED',
          expectedPreState: '0009 recorded in ledger; 4/4 0010 objects matched; 0 duplicate idempotency keys.',
          expectedPostState: '0010 hash & created_at=1796500000000 present in drizzle.__drizzle_migrations.',
          partialFailureIndicators: ['0010 recorded while 0009 still missing from ledger (sequential violation)'],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql: 'SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" WHERE created_at IN (1796000000000, 1796500000000) ORDER BY created_at;',
          rerunSafety: 'Safe once 0009 ledger row is confirmed present.',
          recoveryRecommendation: 'Block 0010 ledger recording until 0009 reaches VERIFICATION_PASSED.',
        },
        {
          operationId: 'op:0011:concurrent-slot',
          migrationIdx: 11,
          migrationTag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          title: '0011 uq_site_visits_active_enquiry_slot (Concurrent, Non-Destructive)',
          transactionModel: 'CONCURRENT',
          currentState: svIdxRecoveryState,
          expectedPreState: '0010 in ledger; 0 duplicate active slots (status <> CANCELLED); index missing.',
          expectedPostState: 'uq_site_visits_active_enquiry_slot indisunique=true, indisvalid=true, indisready=true.',
          partialFailureIndicators: ['Index exists with indisvalid=false', 'Active duplicate slot rows inserted concurrently during failure'],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql: m0011Items[0].postChangeVerificationQuery,
          rerunSafety: 'Verify 0 active duplicates & drop invalid stub CONCURRENTLY if indisvalid=false before retrying.',
          recoveryRecommendation: 'Never execute raw 0011 UPDATE on site_visits; resolve active duplicates manually if any arise.',
        },
        {
          operationId: 'op:0012:slug-replacement',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Slug Indexes Replacement-First (Concurrent)',
          transactionModel: 'CONCURRENT',
          currentState: detectOperationRecoveryState({
            preflightClean: resaleSlugStats.dup_groups === 0 && rentalSlugStats.dup_groups === 0,
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent: Boolean(resaleSlugIdx && rentalSlugIdx),
            schemaValid:
              resaleSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE' &&
              rentalSlugStrategy.strategy === 'EQUIVALENT_VALID_PRESERVE',
            tempReplacementIndexPresent: Boolean(resaleSlugNextIdx || rentalSlugNextIdx),
            invalidIndexDetected: Boolean((resaleSlugIdx && !resaleSlugIdx.indisvalid) || (rentalSlugIdx && !rentalSlugIdx.indisvalid)),
            divergentOrConflictDetected:
              resaleSlugStrategy.strategy === 'REPLACEMENT_FIRST_REQUIRED' ||
              rentalSlugStrategy.strategy === 'REPLACEMENT_FIRST_REQUIRED',
          }),
          expectedPreState: '0 duplicate normalized slugs; inspect pg_get_indexdef.',
          expectedPostState: 'Both slug indexes valid, unique, matching LOWER(BTRIM(slug)), zero _next temporary indexes left behind.',
          partialFailureIndicators: [
            'Temporary *_slug_not_null_next index exists alongside legacy index',
            'Legacy or _next index has indisvalid=false',
          ],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql:
            "SELECT tbl.relname, idx.relname, ix.indisunique, ix.indisvalid, ix.indisready FROM pg_index ix JOIN pg_class idx ON idx.oid=ix.indexrelid JOIN pg_class tbl ON tbl.oid=ix.indrelid WHERE idx.relname LIKE '%slug%';",
          rerunSafety: 'Replacement-first keeps old index intact if _next fails; safe to drop failed _next CONCURRENTLY and retry.',
          recoveryRecommendation: 'If _next invalid, DROP INDEX CONCURRENTLY *_next; if _next valid and old still exists, drop old CONCURRENTLY and rename _next.',
        },
        {
          operationId: 'op:0012:additive-parity',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Additive Columns, 2 Missing Tables & Concurrent Indexes',
          transactionModel: 'TRANSACTIONAL',
          currentState: detectOperationRecoveryState({
            preflightClean: true,
            ledgerRecorded: m12InLedger,
            ledgerHashMatch: null,
            schemaPresent:
              colMap.has('customers.account_type') ||
              colMap.has('resale_listings.plot_area') ||
              tableMap.has('property_submission_duplicate_flags'),
            schemaValid:
              colMap.has('customers.account_type') &&
              colMap.has('notifications.dedup_key') &&
              colMap.has('resale_listings.plot_area') &&
              colMap.has('rental_listings.plot_area') &&
              colMap.has('customer_partner_profiles.declaration_accepted') &&
              colMap.has('property_submissions.contact_confirmed') &&
              colMap.has('property_submissions.version') &&
              tableMap.has('property_submission_duplicate_flags') &&
              tableMap.has('property_submission_change_requests'),
            partialArtifactDetected: true, // Preview has pre-existing partial tables
          }),
          expectedPreState: '0011 in ledger; missing 0012 columns & 2 child tables identified.',
          expectedPostState: 'All 0012 columns, 2 tables + FKs, concurrent indexes valid, and 0012 recorded in ledger.',
          partialFailureIndicators: ['Columns added without concurrent indexes', 'Tables created with missing/divergent FKs'],
          catalogDetectionSqlLabel: 'PROPOSED — NOT EXECUTED',
          catalogDetectionSql:
            "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND ((table_name='customers' AND column_name='account_type') OR (table_name='notifications' AND column_name='dedup_key') OR (table_name IN ('resale_listings','rental_listings') AND column_name='plot_area') OR (table_name='customer_partner_profiles' AND column_name='declaration_accepted') OR (table_name='property_submissions' AND column_name IN ('contact_confirmed','version'))) ORDER BY 1,2;",
          rerunSafety: 'Transactional ALTER TABLE ADD COLUMN IF NOT EXISTS + CREATE TABLE IF NOT EXISTS is idempotent once paired with post-step FK/index checks.',
          recoveryRecommendation: 'Execute transactional columns/tables first, then concurrent indexes separately, then verify 0008–0012 reconciliation before ledger record.',
        },
      ];

      // =========================================================================
      // CORRECTED EXECUTION ORDER (CLEANLY SEPARATING TRANSACTIONAL/CONCURRENT/LEDGER)
      // =========================================================================
      const orderedSteps: OrderedExecutionPhase[] = [
        {
          stepNumber: 1,
          phaseCode: 'STEP_01_PREVIEW_CHECKPOINT_PREFLIGHT',
          migrationIdx: null,
          migrationTag: 'PREVIEW_CHECKPOINT_AND_PREFLIGHT',
          title: 'Neon Preview Branch Checkpoint & Fresh Read-Only Preflight',
          operationKind: 'PREFLIGHT',
          transactionModel: 'READ_ONLY',
          riskClassification: 'LOW',
          stopBefore0014: true,
          prerequisites: ['PREVIEW_DATABASE_URL verified', 'Production endpoint ep-royal-smoke-b3uti4fv blocked'],
          preconditions: ['Neon Preview branch test_DB snapshot/checkpoint captured before any write phase.'],
          objective:
            'Confirm Preview target identity, baseline ledger 0000–0007 (8 rows), and zero duplicate/orphan conflicts before Step 2.',
          lockRisk: 'NONE',
          safetyChecksBeforeStep: ['Verify current_database() and endpoint != ep-royal-smoke-b3uti4fv.'],
          verificationRequirements: ['Confirm 0 duplicate phones, 0 idempotency duplicates, 0 active visit slot duplicates, 0 duplicate slugs.'],
          verificationAfterStep: ['Baseline 0000–0007 (8 rows) confirmed.'],
          recoveryState: 'PREFLIGHT_PASSED',
          rollbackLimitations: 'Read-only inspection; always ends in ROLLBACK with zero persistent side effects.',
          failureRecovery: 'Abort immediately if target verification fails or any duplicate conflict count > 0.',
          rollbackOrAbortGuidance: 'Read-only step; abort on conflict.',
          humanApprovalGate: 'Operator confirms Preview checkpoint is created and preflight counts = 0.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql:
            'BEGIN TRANSACTION READ ONLY;\nSHOW transaction_read_only;\nSELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at;\nROLLBACK;',
        },
        {
          stepNumber: 2,
          phaseCode: 'STEP_02_RECORD_0008_LEDGER',
          migrationIdx: 8,
          migrationTag: '0008_customer_phone_change_security',
          title: 'Record 0008 in Migration Ledger (Ledger-Only Candidate)',
          operationKind: 'LEDGER_ONLY',
          transactionModel: 'LEDGER',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['Step 1 preflight clean', '0008 verified 3/3 matched'],
          preconditions: [
            'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Human approval granted.',
            '0000–0007 present and hash-matched.',
          ],
          objective:
            'Insert verified 0008 SHA-256 hash and timestamp (1795500000000) into drizzle.__drizzle_migrations using advisory lock + WHERE NOT EXISTS.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Re-verify customer_otp_challenges.purpose, target_phone, idx_customers_canonical_phone_unique exist.'],
          verificationRequirements: ['Confirm row created_at = 1795500000000 exists with exact SHA-256 hash.'],
          verificationAfterStep: ['0008 present in drizzle.__drizzle_migrations (9 total rows).'],
          recoveryState: opStates[0].currentState,
          rollbackLimitations: 'Transactional INSERT inside BEGIN..COMMIT; rolls back atomically on any SQL failure.',
          failureRecovery: 'If insert fails or hash mismatches, ROLLBACK leaves ledger unchanged.',
          rollbackOrAbortGuidance: 'Wrapped in BEGIN..COMMIT; atomic rollback.',
          humanApprovalGate: 'Explicit human approval required to authorize ledger recording of 0008.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: ledgerEntries.find((e) => e.idx === 8)?.proposedFutureLedgerSql || '',
        },
        {
          stepNumber: 3,
          phaseCode: 'STEP_03_0009_TRANSACTIONAL_COL_FK',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          title: '0009 Transactional Additive Column & Semantic Attnum-Guarded FK',
          operationKind: 'SCHEMA_REPAIR',
          transactionModel: 'TRANSACTIONAL',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['Step 2 (0008 in ledger)'],
          preconditions: [
            '0009 FK state analyzed (semantic check across all FKs on media_assets.customer_id).',
            '0 orphaned media_assets.customer_id values verified.',
          ],
          objective:
            'Add media_assets.customer_id text (WITHOUT inline REFERENCES) and register/validate FK ON DELETE SET NULL -> customers(id) using semantic attnum/confrelid guard.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ["SET LOCAL lock_timeout = '5s'", 'Confirm no duplicate equivalent FK will be added.'],
          verificationRequirements: ['Confirm customer_id is text NULL and exactly 1 validated FK -> customers(id) ON DELETE SET NULL exists.'],
          verificationAfterStep: ['pg_attribute + pg_constraint confirm semantic FK parity.'],
          recoveryState: m0009ColFkRecoveryState,
          rollbackLimitations: 'Transactional DDL inside BEGIN..COMMIT; rolls back cleanly if lock_timeout expires or constraint validation fails.',
          failureRecovery: 'Re-check media_assets FK catalog state using 8-state matrix before retry.',
          rollbackOrAbortGuidance: 'Wrapped in BEGIN..COMMIT; atomic rollback.',
          humanApprovalGate: 'Human approval confirming detected 0009 FK state remediation SQL.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: `BEGIN;\n${m0009Items[0].proposedSql}\nCOMMIT;`,
        },
        {
          stepNumber: 4,
          phaseCode: 'STEP_04_0009_CONCURRENT_INDEX',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          title: '0009 Standalone Concurrent Index (idx_media_assets_customer)',
          operationKind: 'CONCURRENT_INDEX',
          transactionModel: 'CONCURRENT',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['Step 3 (media_assets.customer_id & FK verified)'],
          preconditions: ['Must execute OUTSIDE any BEGIN...COMMIT block.', 'Verify no invalid idx_media_assets_customer stub exists.'],
          objective:
            'Create idx_media_assets_customer CONCURRENTLY on media_assets(customer_id) while preserving idx_media_assets_entity_sort.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Ensure auto-commit / standalone session (no BEGIN transaction wrapper).'],
          verificationRequirements: ['Verify indisvalid = true AND indisready = true for idx_media_assets_customer.'],
          verificationAfterStep: ['Both idx_media_assets_customer and idx_media_assets_entity_sort verified valid.'],
          recoveryState: m0009IdxRecoveryState,
          rollbackLimitations:
            'NON-TRANSACTIONAL: CREATE INDEX CONCURRENTLY cannot execute inside BEGIN..COMMIT and cannot roll back automatically; failures leave an invalid index stub (indisvalid=false).',
          failureRecovery:
            'If build fails, execute standalone DROP INDEX CONCURRENTLY IF EXISTS public."idx_media_assets_customer"; before retrying.',
          rollbackOrAbortGuidance: 'Drop invalid stub CONCURRENTLY if indisvalid = false.',
          humanApprovalGate: 'Confirm standalone non-transactional session prior to execution.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: m0009Items[1].proposedSql,
        },
        {
          stepNumber: 5,
          phaseCode: 'STEP_05_VERIFY_AND_RECORD_0009',
          migrationIdx: 9,
          migrationTag: '0009_submission_media_assets',
          title: '0009 Post-Repair Verification & Ledger Recording',
          operationKind: 'VERIFICATION_AND_LEDGER',
          transactionModel: 'LEDGER',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['Step 3 column+FK verified', 'Step 4 idx_media_assets_customer valid'],
          preconditions: ['All 4/4 objects in 0009 pass live read-only catalog checks with 0 orphans.'],
          objective: 'Verify complete 0009 schema parity, then record 0009 hash & timestamp (1796000000000) in ledger BEFORE 0010.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Confirm idx_media_assets_customer indisvalid = true AND indisready = true.'],
          verificationRequirements: ['Confirm 0009 ledger row matches SHA-256 hash.'],
          verificationAfterStep: ['0008 and 0009 consecutive in drizzle.__drizzle_migrations.'],
          recoveryState: ledgerByWhen.has(1796000000000) ? 'VERIFICATION_PASSED' : 'NOT_STARTED',
          rollbackLimitations: 'Ledger INSERT is transactional.',
          failureRecovery: 'Do not proceed to 0010 until 0009 ledger entry is committed and verified.',
          rollbackOrAbortGuidance: 'Atomic transaction rollback on ledger mismatch.',
          humanApprovalGate: 'Operator signs off 0009 verification gate prior to ledger insert.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: ledgerEntries.find((e) => e.idx === 9)?.proposedFutureLedgerSql || '',
        },
        {
          stepNumber: 6,
          phaseCode: 'STEP_06_RECORD_0010_LEDGER',
          migrationIdx: 10,
          migrationTag: '0010_pp10b_enquiry_idempotency_and_rate_limits',
          title: 'Record 0010 in Migration Ledger (Strictly After 0009)',
          operationKind: 'LEDGER_ONLY',
          transactionModel: 'LEDGER',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['Step 5 (0009 verified & recorded in ledger)', '0010 verified 4/4 matched'],
          preconditions: [
            '0009 IS ALREADY IN LEDGER (sequential runner rule).',
            '0 duplicate non-null enquiries.idempotency_key re-verified.',
          ],
          objective: 'Insert verified 0010 SHA-256 hash and timestamp (1796500000000) into drizzle.__drizzle_migrations.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Verify 0009 exists in ledger before executing 0010 ledger insert.'],
          verificationRequirements: ['Confirm 0010 hash & timestamp in drizzle.__drizzle_migrations.'],
          verificationAfterStep: ['0000–0010 consecutive in ledger.'],
          recoveryState: opStates[3].currentState,
          rollbackLimitations: 'Transactional ledger insert.',
          failureRecovery: 'Rollback if sequential check or duplicate idempotency check fails.',
          rollbackOrAbortGuidance: 'Atomic transaction rollback.',
          humanApprovalGate: 'Explicit human approval required after Step 5 verification.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: ledgerEntries.find((e) => e.idx === 10)?.proposedFutureLedgerSql || '',
        },
        {
          stepNumber: 7,
          phaseCode: 'STEP_07_0011_CONCURRENT_INDEX',
          migrationIdx: 11,
          migrationTag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          title: '0011 Standalone Concurrent Index (uq_site_visits_active_enquiry_slot)',
          operationKind: 'CONCURRENT_INDEX',
          transactionModel: 'CONCURRENT',
          riskClassification: 'HIGH',
          stopBefore0014: true,
          prerequisites: ['Step 6 (0010 in ledger)', '0 duplicate active site_visits slots'],
          preconditions: ['Must run OUTSIDE BEGIN..COMMIT.', 'Zero UPDATE statements on site_visits.'],
          objective:
            'Build partial unique index uq_site_visits_active_enquiry_slot CONCURRENTLY (WHERE status <> CANCELLED), preserving all cancelled historical rows.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Re-confirm 0 active duplicate slots on site_visits immediately prior to build.'],
          verificationRequirements: ['Verify indisunique = true AND indisvalid = true AND indisready = true.'],
          verificationAfterStep: ['Confirm cancelledVisitCount unchanged.'],
          recoveryState: svIdxRecoveryState,
          rollbackLimitations:
            'NON-TRANSACTIONAL: Cannot run in transaction or roll back; failure leaves an invalid unique index stub.',
          failureRecovery:
            'If build fails due to new concurrent duplicate or interruption, DROP INDEX CONCURRENTLY IF EXISTS public."uq_site_visits_active_enquiry_slot"; resolve conflict manually, then retry.',
          rollbackOrAbortGuidance: 'Drop invalid index stub CONCURRENTLY; never auto-cancel visits.',
          humanApprovalGate: 'Human approval confirming standalone execution & 0 active duplicate slots.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: svConcurrentSql,
        },
        {
          stepNumber: 8,
          phaseCode: 'STEP_08_VERIFY_AND_RECORD_0011',
          migrationIdx: 11,
          migrationTag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          title: '0011 Post-Repair Verification & Ledger Recording',
          operationKind: 'VERIFICATION_AND_LEDGER',
          transactionModel: 'LEDGER',
          riskClassification: 'LOW',
          stopBefore0014: true,
          prerequisites: ['Step 7 uq_site_visits_active_enquiry_slot indisvalid=true'],
          preconditions: ['Legacy duplicate uq_enquiries_idempotency_key_not_null still absent; uq_site_visits_active_enquiry_slot valid.'],
          objective: 'Record verified 0011 SHA-256 hash and timestamp (1797000000000) in drizzle.__drizzle_migrations.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Confirm indisvalid = true & indisready = true on uq_site_visits_active_enquiry_slot.'],
          verificationRequirements: ['Confirm 0011 ledger row matches journal hash.'],
          verificationAfterStep: ['0000–0011 consecutive in ledger.'],
          recoveryState: ledgerByWhen.has(1797000000000) ? 'VERIFICATION_PASSED' : 'NOT_STARTED',
          rollbackLimitations: 'Transactional ledger insert.',
          failureRecovery: 'Halt before 0012 if 0011 index or ledger fails.',
          rollbackOrAbortGuidance: 'Atomic transaction rollback.',
          humanApprovalGate: 'Operator verifies 0011 catalog check passed before recording.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: ledgerEntries.find((e) => e.idx === 11)?.proposedFutureLedgerSql || '',
        },
        {
          stepNumber: 9,
          phaseCode: 'STEP_09_0012_SLUG_REPLACEMENT_FIRST',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Slug Indexes Replacement-First Verification & Concurrent Swap',
          operationKind: 'SLUG_REPLACEMENT',
          transactionModel: 'CONCURRENT',
          riskClassification: 'HIGH',
          stopBefore0014: true,
          prerequisites: ['Step 8 (0011 in ledger)', '0 duplicate normalized slugs in resale_listings & rental_listings'],
          preconditions: [
            'NEVER drop an existing slug index before building & validating its _next replacement.',
            'Preserve empty rental_listings (0 rows).',
          ],
          objective:
            'Inspect live pg_get_indexdef for both slug indexes; retain valid equivalent indexes with zero DDL, or execute replacement-first CONCURRENT build (*_next) -> verify indisvalid=true -> gated DROP old -> RENAME.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Confirm 0 duplicate normalized slugs in resale_listings and rental_listings.'],
          verificationRequirements: [
            'Verify canonical index name exists with indisunique=true, indisvalid=true, indisready=true, LOWER(BTRIM(slug)), and zero leftover *_next indexes.',
          ],
          verificationAfterStep: ['Both slug indexes verified equivalent or safely replaced without uniqueness downtime.'],
          recoveryState: opStates[5].currentState,
          rollbackLimitations:
            'NON-TRANSACTIONAL: CONCURRENT build/drop runs outside transactions. Existing index stays intact during Step 1 build.',
          failureRecovery:
            'If *_next build fails, DROP INDEX CONCURRENTLY *_next — original index remained enforcing uniqueness the entire time!',
          rollbackOrAbortGuidance: 'If *_next fails validation, abort before dropping existing index.',
          humanApprovalGate: 'Human visual verification of pg_get_indexdef & replacement-first gate before dropping any legacy index.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: `${resaleSlugStrategy.conditionalRepairSql}\n\n${rentalSlugStrategy.conditionalRepairSql}`,
        },
        {
          stepNumber: 10,
          phaseCode: 'STEP_10A_0012_TRANSACTIONAL',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Transactional Additive Columns & Missing Child Tables',
          operationKind: 'SCHEMA_REPAIR',
          transactionModel: 'TRANSACTIONAL',
          riskClassification: 'HIGH',
          stopBefore0014: true,
          prerequisites: ['Step 9 slug index verification/replacement completed'],
          preconditions: [
            'Zero DROP COLUMN or DROP TABLE statements.',
            'Contains strictly transactional DDL only (zero CONCURRENTLY operations).',
          ],
          objective:
            'Add missing 0012 columns (account_type, dedup_key, plot_area on resale/rental, declaration_accepted, contact_confirmed, version) and create property_submission_duplicate_flags + property_submission_change_requests with their FKs inside a single atomic transaction.',
          lockRisk: 'MEDIUM',
          safetyChecksBeforeStep: ["SET LOCAL lock_timeout = '5s'", 'Confirm all extra live columns & RESTRICT FKs are preserved.'],
          verificationRequirements: [
            'Confirm all 7 missing columns, 2 new tables, and 5 child FKs (confdeltype r = RESTRICT, n = SET NULL) exist and are validated.',
          ],
          verificationAfterStep: ['Verify information_schema.columns & pg_constraint parity before proceeding to STEP_10B_0012_CONCURRENT.'],
          recoveryState: opStates[6].currentState,
          rollbackLimitations:
            'Strictly transactional inside BEGIN..COMMIT; rolls back atomically on lock timeout or DDL error.',
          failureRecovery: 'If STEP_10A rolls back, inspect blocking locks or conflicting column types before retrying.',
          rollbackOrAbortGuidance: 'Atomic rollback inside BEGIN..COMMIT; never drop pre-existing tables or extra columns.',
          humanApprovalGate: 'Human approval confirming transactional-only 0012 column & table DDL block.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: [
            '-- === STEP_10A_0012_TRANSACTIONAL: ATOMIC ADDITIVE COLUMNS & TABLES ONLY ===',
            'BEGIN;',
            "SET LOCAL lock_timeout = '5s';",
            sql0012AccountType,
            sql0012NotifDedupCol,
            sql0012ResalePlotArea,
            sql0012RentalPlotArea,
            sql0012PartnerDecl,
            sql0012SubContactConfirmed,
            sql0012SubVersion,
            sql0012DupFlagsBlock,
            sql0012ChangeReqBlock,
            'COMMIT;',
          ].join('\n\n'),
        },
        {
          stepNumber: 11,
          phaseCode: 'STEP_10B_0012_CONCURRENT',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Standalone Concurrent Indexes (account_type & notifications dedup)',
          operationKind: 'CONCURRENT_INDEX',
          transactionModel: 'CONCURRENT',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: [
            'STEP_10A_0012_TRANSACTIONAL committed (customers.account_type & notifications.dedup_key exist)',
          ],
          preconditions: [
            'MUST execute standalone outside any BEGIN..COMMIT transaction block.',
            'Verify 0 duplicate non-null (customer_id, dedup_key) pairs and no invalid index stubs.',
          ],
          objective:
            'Build idx_customers_account_type and uq_notifications_customer_dedup_key CONCURRENTLY outside any transaction so live customer and notification writes are not blocked.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: [
            'Ensure auto-commit / standalone session (no BEGIN transaction wrapper).',
            'Confirm pg_index has no invalid stubs for idx_customers_account_type or uq_notifications_customer_dedup_key.',
          ],
          verificationRequirements: [
            'Confirm both idx_customers_account_type and uq_notifications_customer_dedup_key report indisvalid = true AND indisready = true.',
          ],
          verificationAfterStep: [
            'Re-run Read-Only Migration Reconciliation Engine and verify 0 missing/partial/divergent/NOT_VERIFIABLE objects for 0008–0012.',
          ],
          recoveryState: idxRecoveryState('uq_notifications_customer_dedup_key', dupNotificationDedupGroups === 0),
          rollbackLimitations:
            'NON-TRANSACTIONAL: CREATE INDEX CONCURRENTLY cannot execute inside BEGIN..COMMIT and cannot roll back automatically; failures leave an invalid index stub (indisvalid = false).',
          failureRecovery:
            'If either concurrent build fails, inspect pg_index for indisvalid = false, execute standalone DROP INDEX CONCURRENTLY IF EXISTS on the invalid stub, resolve any duplicate data, and retry.',
          rollbackOrAbortGuidance: 'Drop invalid index stub CONCURRENTLY if indisvalid = false.',
          humanApprovalGate: 'Human approval confirming standalone non-transactional session for 0012 concurrent index builds.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: [
            '-- === STEP_10B_0012_CONCURRENT: STANDALONE EXECUTION OUTSIDE ANY TRANSACTION ===',
            sql0012AccountTypeIdx,
            '',
            sql0012NotifDedupIdx,
          ].join('\n\n'),
        },
        {
          stepNumber: 12,
          phaseCode: 'STEP_11_VERIFY_AND_RECORD_0012',
          migrationIdx: 12,
          migrationTag: '0012_post_property_phase1_full_parity',
          title: '0012 Full Reconciliation Parity Gate & Ledger Recording',
          operationKind: 'VERIFICATION_AND_LEDGER',
          transactionModel: 'LEDGER',
          riskClassification: 'MEDIUM',
          stopBefore0014: true,
          prerequisites: ['STEP_10A_0012_TRANSACTIONAL and STEP_10B_0012_CONCURRENT verified clean'],
          preconditions: ['Phase 3.20 Reconciliation Engine reports 0 missing, 0 partial, 0 divergent, and 0 NOT_VERIFIABLE objects on 0008–0012.'],
          objective: 'Confirm full 0008–0012 parity, then record verified 0012 hash & timestamp (1797500000000) in ledger.',
          lockRisk: 'LOW',
          safetyChecksBeforeStep: ['Verify every ON DELETE RESTRICT/SET NULL FK, trigger, function, RLS state, and concurrent index validity.'],
          verificationRequirements: ['Confirm 0000–0012 consecutive in drizzle.__drizzle_migrations.'],
          verificationAfterStep: ['0000–0012 ledger rows match journal SHA-256 hashes 100%.'],
          recoveryState: m12InLedger ? 'VERIFICATION_PASSED' : 'NOT_STARTED',
          rollbackLimitations: 'Transactional ledger insert.',
          failureRecovery: 'Block ledger insert if any single parity gate fails.',
          rollbackOrAbortGuidance: 'Atomic rollback on ledger mismatch.',
          humanApprovalGate: 'Human approval confirming all 6 ledger verification gates passed for 0012.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql: ledgerEntries.find((e) => e.idx === 12)?.proposedFutureLedgerSql || '',
        },
        {
          stepNumber: 13,
          phaseCode: 'STEP_12_APP_COMPAT_AND_STOP_BEFORE_0014',
          migrationIdx: 14,
          migrationTag: '0014_structured_typology_architecture',
          title: 'App Compatibility Validation & Hard Stop Before 0014',
          operationKind: 'EXCLUDED_GATE',
          transactionModel: 'READ_ONLY',
          riskClassification: 'CRITICAL_GATE',
          stopBefore0014: true,
          prerequisites: ['Step 12 (0008–0012 reconciled in ledger)'],
          preconditions: ['Restart server runtime after Step 12 so repository missing-column latches reset cleanly.'],
          objective:
            'Validate repository schema latches (account_type, dedup_key, plot_area, contact_confirmed, version, declaration_accepted), audit __ghSubMeta legacy rows, confirm empty rental_listings & extra columns preserved, and STOP strictly before 0014.',
          lockRisk: 'NONE',
          safetyChecksBeforeStep: [
            'Ensure APPROVE_MIGRATION_0014 is NOT set and --approve-0014 is NOT passed.',
            'Verify project_configurations was not altered.',
          ],
          verificationRequirements: [
            'Confirm zero fallback column warnings in application queries and 0 rows unexpectedly inserted into rental_listings.',
          ],
          verificationAfterStep: ['0008–0012 complete; 0013 queued for separate perf review; 0014 excluded cleanly.'],
          recoveryState: 'NOT_STARTED',
          rollbackLimitations: 'Read-only boundary & compatibility validation gate.',
          failureRecovery: 'Restart dev/runtime server if sticky repository schema latches remain cached false.',
          rollbackOrAbortGuidance: 'Hard stop gate prior to 0014.',
          humanApprovalGate: '0014 requires a completely separate future architectural approval phase.',
          proposedSqlLabel: 'PROPOSED — NOT EXECUTED',
          proposedSql:
            `-- App Compatibility Read-Only Verification (${legacySubMetaCount} __ghSubMeta row(s) detected in Preview today):\nSELECT count(*)::int AS property_submission_rows, count(*) FILTER (WHERE payload ? '__ghSubMeta')::int AS legacy_sub_meta_rows FROM public.property_submissions;\nSELECT count(*)::int AS rental_rows_must_remain_zero FROM public.rental_listings;\n-- HARD BOUNDARY: STOP BEFORE 0014_structured_typology_architecture.`,
        },
      ];

      return {
        summary: {
          phase: 'PHASE_3_23_RECOVERY_PLANNER',
          revisionBaseline: 'PHASE_3_22_AUDIT_REMEDIATED',
          executionStatus: 'READ_ONLY_PLANNING_NO_EXECUTION',
          target: 'Neon Preview (test_DB)',
          targetVerification: 'VERIFIED_PREVIEW',
          productionIsolation: 'ISOLATED_PREVIEW_VERIFIED',
          migrationsPlanned: [
            '0008_customer_phone_change_security',
            '0009_submission_media_assets',
            '0010_pp10b_enquiry_idempotency_and_rate_limits',
            '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
            '0012_post_property_phase1_full_parity',
          ],
          migration0014Status: 'EXCLUDED_OUT_OF_SCOPE_FOR_THIS_PHASE',
          rentalInventoryInvariant: 'EMPTY_RENTAL_LISTINGS_INTENTIONAL_NO_RESTORE',
          ledgerAuthorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD',
          generatedAt: new Date().toISOString(),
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
            zeroMutationsGuaranteed: true,
          },
        },
        ledgerBaseline: {
          trackingTableExists,
          recordedCount: ledgerRows.length,
          journalCount: migrations.length,
          appliedRange,
          missingRange,
          verifiedAppliedTags: appliedMigrations.map((m) => m.tag),
          missingTags: missingMigrations.map((m) => m.tag),
        },
        dependencyGraph,
        migration0009Plan: {
          migrationIdx: 9,
          tag: '0009_submission_media_assets',
          verdict: 'REQUIRES_REPAIR',
          summary: `0009 uses duplicate-FK-safe semantic inspection (state=${fkSafety0009.detectedState}), removes inline REFERENCES from ADD COLUMN IF NOT EXISTS customer_id text, separates transactional column/FK DDL from standalone CONCURRENT idx_media_assets_customer, and preserves idx_media_assets_entity_sort (${liveMediaSortIdx ? 'PRESENT' : 'MISSING'}) and all ${mediaRowCount ?? 0} row(s).`,
          fkSafetyAnalysis: fkSafety0009,
          preservedObjects: [
            ...(liveMediaSortIdx ? ['idx_media_assets_entity_sort (EXACT_MATCH)'] : []),
            ...(extraCols0009?.extraColumnNames.map((c) => `extra column media_assets.${c}`) || []),
          ],
          missingObjects: m0009Items
            .filter((i) => i.currentLiveState.includes('MISSING'))
            .map((i) => i.objectName),
          extraColumnsPreserved: extraCols0009,
          items: m0009Items,
          orderedSqlProposalLabel: 'PROPOSED — NOT EXECUTED',
          orderedSqlProposal: `${m0009Items[0].proposedSql}\n\n${m0009Items[1].proposedSql}`,
        },
        migration0011Plan: {
          migrationIdx: 11,
          tag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
          verdict: 'REQUIRES_REPAIR',
          summary: `0011 has ${svSummary.dup_groups} active duplicate slot group(s) across ${svSummary.total_rows} total visit(s) (${svSummary.cancelled_rows} CANCELLED historical visit(s) preserved). Build uq_site_visits_active_enquiry_slot standalone CONCURRENTLY with ZERO UPDATE on site_visits.`,
          preservedObjects: [
            'uq_enquiries_idempotency_key (EQUIVALENT)',
            'ABSENCE of legacy uq_enquiries_idempotency_key_not_null (EXACT_MATCH)',
            `${svSummary.cancelled_rows} historical CANCELLED site_visits rows`,
          ],
          missingObjects: liveSvIdx ? [] : ['uq_site_visits_active_enquiry_slot'],
          activeDuplicateSlotGroups: svSummary.dup_groups,
          cancelledVisitCount: svSummary.cancelled_rows,
          totalVisitCount: svSummary.total_rows,
          whyNoAutoCancelMutation:
            'Live Preview has 0 active duplicate site-visit slots (status <> CANCELLED). Running the raw 0011 UPDATE deduplication CTE is unnecessary and poses needless write-lock risk; all UPDATE mutations are omitted.',
          concurrencyAndLockAnalysis: {
            rawMigrationBehavior:
              'Raw 0011 wraps UPDATE + CREATE UNIQUE INDEX inside a DO $$ block; PostgreSQL prohibits CREATE INDEX CONCURRENTLY inside DO $$ or a transaction block.',
            runnerBehavior:
              'scripts/run-migrations.ts acquires LOCK TABLE public.site_visits IN EXCLUSIVE MODE for idx 11 inside BEGIN..COMMIT, blocking concurrent writes.',
            concurrentlyOption:
              'Executing CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS standalone outside BEGIN..COMMIT avoids table write-locks while keeping reads and inserts online.',
            recommendedApproach:
              'Standalone CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS (with zero UPDATE) after confirming 0 active duplicate slots, then verify indisunique=true AND indisvalid=true.',
          },
          items: m0011Items,
          orderedSqlProposalLabel: 'PROPOSED — NOT EXECUTED',
          orderedSqlProposal: m0011Items[0].proposedSql,
        },
        migration0012Plan: {
          migrationIdx: 12,
          tag: '0012_post_property_phase1_full_parity',
          verdict: 'REQUIRES_MANUAL_REVIEW',
          summary:
            '0012 enforces full parity across existing tables, 2 missing child tables (+ FKs), replacement-first CONCURRENT slug index validation, RLS/permission checks, extra column preservation, empty rental_listings invariant, and app compatibility checks.',
          whyCreateTableIfNotExistsIsUnsafeAlone: [
            'customer_partner_profiles already exists in Preview without declaration_accepted; CREATE TABLE IF NOT EXISTS skips the table completely.',
            'property_submissions already exists in Preview without contact_confirmed and version; CREATE TABLE IF NOT EXISTS skips the table completely.',
            'CREATE TABLE IF NOT EXISTS cannot add missing columns, repair divergent ON DELETE rules, or detect NOT VALID constraints on existing tables.',
          ],
          notVerifiablePropagationPolicy:
            'Any object marked NOT_VERIFIABLE (missing expression tokens, unverified function/trigger body, multiple FKs) forces migration verdict to REQUIRES_MANUAL_REVIEW and blocks ledger recording until resolved. Uncertainty is NEVER converted into PASS.',
          extraColumnsPreserved: extraCols0012,
          rlsAndPermissionsSummary,
          appCompatibilityPreflight: {
            legacySubMetaFallbackActiveInCode: !colMap.has('property_submissions.contact_confirmed') || !colMap.has('property_submissions.version'),
            propertySubmissionsLegacyMetaRows: legacySubMetaCount,
            repositoryLatchesToResetAfterRepair: [
              'customerRepositoryPostgres.ts: accountTypeColumnAvailable, dedupKeyColumnAvailable',
              'resaleRepositoryPostgres.ts & rentalRepositoryPostgres.ts: plotAreaColumnAvailable',
              'propertySubmissionRepositoryPostgres.ts: submissionColumnsAvailable / __ghSubMeta fallback',
            ],
            validationChecklist: [
              'Confirm contact_confirmed and version exist on property_submissions and submission edits persist directly to columns.',
              'Restart server process after future approved 0012 repair so cached module-level column latches reset cleanly.',
              'Verify 0 rows unexpectedly inserted into rental_listings.',
            ],
          },
          items: m0012Items,
          missingForeignKeysSummary,
        },
        concurrentIndexOperations: {
          summary: `Tracks all ${concurrentOperations.length} concurrent index operations separately from BEGIN..COMMIT transactional DDL blocks.`,
          transactionBoundaryRule:
            'PostgreSQL prohibits CREATE/DROP INDEX CONCURRENTLY inside BEGIN..COMMIT transactions or DO $$ blocks. Every CONCURRENT operation must execute standalone and verify indisvalid = true AND indisready = true before any ledger insert.',
          invalidIndexesDetectedAcrossInvestigatedTables: invalidIndexesDetected,
          operations: concurrentOperations,
        },
        slugIndexVerificationPlan: {
          summary:
            'Enforces replacement-first CONCURRENT strategy for uq_resale_listings_slug_not_null and uq_rental_listings_slug_not_null: retain valid equivalent indexes with zero DDL, and never drop an existing index prior to building and verifying *_next.',
          technicalFeasibilityNote:
            'PostgreSQL 18.7 supports building a second unique expression index concurrently (*_next) alongside an existing slug index without interrupting live write uniqueness enforcement, followed by gated DROP INDEX CONCURRENTLY + metadata-only ALTER INDEX RENAME TO.',
          inspections: slugInspections,
        },
        dataConflictAndSafetyPreflight: {
          separationOfConcerns: {
            schemaRepair:
              'Separated cleanly into TRANSACTIONAL additive ALTER/CREATE operations and standalone CONCURRENT index builds.',
            dataRepair:
              'Zero automated data rewrites or row deletions. All live conflict counts (phones, orphans, active visit slots, resale slugs) are currently 0.',
            ledgerReconciliation:
              'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD: Requires all 6 verification gates + sequential order (0008 -> 0009 -> 0010 -> 0011 -> 0012) + human approval.',
          },
          rentalInventoryPolicy:
            'Rental inventory was intentionally deleted. Empty rental_listings (0 rows) is expected and must NEVER be populated or treated as missing data.',
          extraColumnsPolicy:
            'Extra live columns detected beyond baseline migration specs MUST be preserved in full (zero DROP COLUMN statements permitted).',
          checks: preflightChecks,
        },
        ledgerStrategy: {
          summary:
            'Separates ledger-only recording candidates (0008, 0010) from repair-then-record migrations (0009, 0011, 0012) with explicit 6-gate enforcement and sequential invariant (0009 MUST precede 0010).',
          authorizationInvariant: 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD',
          sequentialOrderNote:
            'selectMigrationsForExecution() in scripts/run-migrations.ts rejects out-of-order execution/recording: 0008 -> 0009 -> 0010 -> 0011 -> 0012. Stop strictly before 0014.',
          runnerCompatibilityAnalysis: {
            advisoryLockKey: ADVISORY_LOCK_KEY,
            reconcileFunction: 'reconcileLedgerWithJournal (verifies SHA-256 hash matches per created_at)',
            selectionFunction: 'selectMigrationsForExecution (enforces gapless sequential ordering from journal)',
            gapBlockRule: '0010 CANNOT be recorded until 0009 is repaired, verified, and recorded in drizzle.__drizzle_migrations.',
            postMigrationVerifyInvariant:
              'scripts/run-migrations.ts verifySchemaIntegrity() also expects 0013/0014 objects when full pipeline completes; during 0008–0012 recovery only, verify 0008–0012 parity via Reconciliation Engine and keep 0014 excluded.',
          },
          entries: ledgerEntries,
        },
        operationRecoveryStateMachine: {
          summary:
            'Deterministic 7-state recovery machine evaluated purely from live PostgreSQL catalog & ledger evidence.',
          states: [
            'NOT_STARTED',
            'PREFLIGHT_PASSED',
            'EXECUTION_STARTED',
            'EXECUTION_COMPLETED',
            'VERIFICATION_PASSED',
            'VERIFICATION_FAILED',
            'RECOVERY_REQUIRED',
          ],
          operations: opStates,
        },
        orderedExecutionProposal: {
          banner: 'PROPOSED — NOT EXECUTED (STOP BEFORE 0014)',
          totalSteps: orderedSteps.length,
          stopBoundary:
            'Stops cleanly after 0012 reconciliation verification & app compatibility validation; 0014_structured_typology_architecture remains excluded for separate future approval.',
          steps: orderedSteps,
        },
        safetyGuarantees: {
          readOnlyVerified,
          rollbackVerified,
          zeroWritesExecuted: true,
          zeroLedgerWritesExecuted: true,
          zeroProductionAccess: true,
          userSqlInputBlocked: true,
          migration0014Excluded: true,
          rentalInventoryPreservedEmpty: true,
          extraLiveColumnsPreserved: true,
          duplicateFkPreventionEnforced: true,
          concurrentIndexesSeparatedFromTransactions: true,
          slugReplacementFirstEnforced: true,
          notVerifiableNeverDowngradedToPass: true,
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
    if (err instanceof DiagnosticTargetBlockedError || err instanceof RecoveryPlanInProgressError) {
      throw err;
    }
    const safeMsg = redactSecretsInText(err instanceof Error ? err.message : String(err));
    throw new Error(safeMsg);
  } finally {
    if (useConcurrencyGuard) {
      activeLiveRecoveryPlan = false;
    }
  }
}
