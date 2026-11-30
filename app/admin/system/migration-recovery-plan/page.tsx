'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Database,
  FileCode2,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Table2,
  XCircle,
} from 'lucide-react';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminStatCard } from '@/src/components/admin/AdminStatCard';
import { AdminTable, type ColumnDef } from '@/src/components/admin/AdminTable';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import type {
  ConcurrentIndexOperationSpec,
  DataPreflightCheckPlan,
  DependencyGraphNode,
  ExtraColumnsPreservationEntry,
  LedgerStrategyEntry,
  MigrationRecoveryPlanReport,
  OperationStateMachineEntry,
  OrderedExecutionPhase,
  RecoveryObjectPlanItem,
  TransactionModel,
} from '@/src/domain/system/migrationRecoveryPlanService';

interface RecoveryPlanApiResponse {
  success?: boolean;
  requestId?: string;
  readOnly?: boolean;
  planningOnly?: boolean;
  executionDisabled?: boolean;
  plan?: MigrationRecoveryPlanReport;
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
}

type PlanTab =
  | 'ALL'
  | 'DEPENDENCY'
  | 'M0009'
  | 'M0011'
  | 'M0012'
  | 'SLUGS'
  | 'PREFLIGHT_LEDGER'
  | 'ORDER';

function getClassificationVariant(classification: string): string {
  switch (classification) {
    case 'LEDGER_RECORD_ONLY':
    case 'ALREADY_APPLIED':
    case 'SAFE_TO_RECORD':
    case 'CLEAN':
    case 'VERIFY_ONLY':
    case 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED':
    case 'EQUIVALENT_VALID_PRESERVE':
    case 'VERIFICATION_PASSED':
    case 'PREFLIGHT_PASSED':
    case 'EXACT_MATCH_ALREADY_PARITY':
    case 'ELIGIBLE_AFTER_HUMAN_APPROVAL_AND_PREFLIGHT':
      return 'VERIFIED';
    case 'ADDITIVE_ALTER':
    case 'ADDITIVE_CREATE':
    case 'REPAIR_THEN_RECORD':
    case 'INTENTIONAL_EMPTY_PRESERVE':
    case 'EXECUTION_COMPLETED':
    case 'EQUIVALENT_FK_DIFFERENT_NAME':
      return 'APPROVED';
    case 'REQUIRES_REPAIR':
    case 'REQUIRES_COLUMN_FIRST':
    case 'BACKFILL_REQUIRED':
    case 'EXECUTION_STARTED':
    case 'NOT_STARTED':
    case 'REQUIRES_APP_RESTART_AFTER_REPAIR':
    case 'COL_MISSING_FK_MISSING':
    case 'COL_EXISTS_CORRECT_FK_MISSING':
    case 'MISSING_STANDALONE_CREATE':
    case 'REPLACEMENT_FIRST_REQUIRED':
    case 'FK_NOT_VALID':
      return 'HIGH';
    case 'REQUIRES_MANUAL_REVIEW':
    case 'MANUAL_REVIEW_REQUIRED':
    case 'MANUAL_REVIEW_THEN_REPAIR_THEN_RECORD':
    case 'CONFLICT':
    case 'DIVERGENT_REPAIR_REQUIRED':
    case 'MISSING_CREATION_REQUIRED':
    case 'EXCLUDED_FUTURE_PHASE':
    case 'EXCLUDED':
    case 'BLOCKED_UNTIL_ALL_GATES_PASS':
    case 'BLOCKED_DUPLICATE_SLUGS':
    case 'VERIFICATION_FAILED':
    case 'RECOVERY_REQUIRED':
    case 'COL_EXISTS_DIVERGENT_TYPE':
    case 'DIVERGENT_FK_EXISTS':
    case 'MULTIPLE_FKS_EXIST':
    case 'FK_DIFFERENT_DELETE_BEHAVIOR':
      return 'REJECTED';
    default:
      return 'DEFAULT';
  }
}

function getTxModelVariant(model: TransactionModel): string {
  switch (model) {
    case 'READ_ONLY':
      return 'VERIFIED';
    case 'TRANSACTIONAL':
      return 'APPROVED';
    case 'CONCURRENT':
      return 'HIGH';
    case 'LEDGER':
      return 'DEFAULT';
    default:
      return 'DEFAULT';
  }
}

function SqlProposalBlock({
  label,
  sql,
  title,
}: {
  label: 'PROPOSED — NOT EXECUTED';
  sql: string;
  title?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-neutral-700 font-display">
          <FileCode2 className="h-3.5 w-3.5 text-neutral-500 shrink-0" />
          <span>{title || 'Proposed Statement Specification'}</span>
        </div>
        <AdminBadge label={label} variant="HIGH" size="sm" />
      </div>
      <pre className="p-3.5 rounded-lg bg-neutral-950 text-neutral-100 text-[11px] font-mono leading-relaxed overflow-x-auto border border-neutral-800 whitespace-pre-wrap break-words">
        {sql}
      </pre>
    </div>
  );
}

function CheckBooleanRow({ passed, label }: { passed: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-neutral-100 last:border-b-0 gap-3">
      <span className="text-xs text-neutral-700 font-body">{label}</span>
      {passed ? (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium text-xs font-display shrink-0">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Verified
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium text-xs font-display shrink-0">
          <XCircle className="h-4 w-4 shrink-0" />
          Failed
        </span>
      )}
    </div>
  );
}

export default function MigrationRecoveryPlanPage() {
  const { authenticated, role, loading: authLoading } = useAdminAuth();
  const isSuperAdmin = authenticated && role === 'SUPER_ADMIN';

  const [plan, setPlan] = useState<MigrationRecoveryPlanReport | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<PlanTab>('ALL');
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    requestId?: string;
  } | null>(null);

  const fetchRecoveryPlan = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setErrorState(null);
    try {
      const res = await fetch('/api/admin/system/migration-recovery-plan', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await res.json().catch(() => null)) as RecoveryPlanApiResponse | null;
      if (!res.ok || !payload?.plan) {
        setPlan(null);
        setRequestId(payload?.error?.requestId || payload?.requestId || null);
        setErrorState({
          code: payload?.error?.code || `HTTP_${res.status}`,
          message:
            payload?.error?.message ||
            'Unable to generate read-only Preview migration recovery plan.',
          requestId: payload?.error?.requestId || payload?.requestId,
        });
        return;
      }
      setPlan(payload.plan);
      setRequestId(payload.requestId || null);
    } catch {
      setPlan(null);
      setErrorState({
        code: 'NETWORK_ERROR',
        message: 'Network error while contacting the read-only migration recovery planner API.',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void fetchRecoveryPlan();
    }
  }, [authLoading, isSuperAdmin, fetchRecoveryPlan]);

  if (!authLoading && !isSuperAdmin) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          title="Migration Recovery Planner (0008–0012)"
          description="Read-only Preview recovery planner restricted to SUPER_ADMIN staff. Zero schema mutations, zero write operations."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'System' },
            { label: 'Recovery Planner' },
          ]}
        />
        <div className="px-6 pb-8">
          <div className="bg-white border border-rose-200 rounded-xl p-6 shadow-xs flex items-start gap-4">
            <div className="h-10 w-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-neutral-900 font-display">
                SUPER_ADMIN Access Required
              </h2>
              <p className="text-sm text-neutral-600 font-body">
                Your current role ({role}) does not permit viewing the migration recovery planner.
                Only authenticated SUPER_ADMIN operators may inspect Preview catalog planning reports.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const depColumns: ColumnDef<DependencyGraphNode>[] = [
    {
      header: 'Migration',
      cell: (row) => (
        <div className="space-y-0.5 max-w-xs whitespace-normal">
          <div className="font-mono text-xs font-semibold text-neutral-900 break-words">
            {row.tag}
          </div>
          <div className="font-mono text-[11px] text-neutral-500 tabular-nums">
            when: {row.when}
          </div>
        </div>
      ),
    },
    {
      header: 'Status & Scope',
      cell: (row) => (
        <div className="space-y-1">
          <AdminBadge
            label={String(row.phase320Verdict).replace(/_/g, ' ')}
            variant={getClassificationVariant(String(row.phase320Verdict))}
            size="sm"
          />
          <div className="text-[11px] text-neutral-600 font-body">
            {row.scopeStatus === 'EXCLUDED_0014'
              ? 'Excluded (future approval)'
              : row.scopeStatus === 'OUT_OF_SCOPE_PERF'
                ? 'Separate perf review'
                : 'In 0008–0012 plan'}
          </div>
        </div>
      ),
    },
    {
      header: 'Prerequisites & Targets',
      cell: (row) => (
        <div className="space-y-1 max-w-sm whitespace-normal text-xs">
          <div className="text-neutral-700 font-body">
            Requires: {row.upstreamPrerequisites.join(' · ')}
          </div>
          <div className="font-mono text-[11px] text-neutral-600">
            Tables: {row.targetTables.join(', ')}
          </div>
        </div>
      ),
    },
    {
      header: 'Runner & Safety Notes',
      cell: (row) => (
        <div className="space-y-1 max-w-sm whitespace-normal text-xs text-neutral-700 font-body">
          <div>{row.notes}</div>
          {row.runnerConstraints[0] && (
            <div className="text-[11px] text-neutral-500">{row.runnerConstraints[0]}</div>
          )}
        </div>
      ),
    },
  ];

  const preflightColumns: ColumnDef<DataPreflightCheckPlan>[] = [
    {
      header: 'Category',
      cell: (row) => (
        <span className="font-mono text-[11px] text-neutral-700">
          {row.category.replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      header: 'Check & Table',
      cell: (row) => (
        <div className="space-y-0.5 max-w-xs whitespace-normal">
          <div className="text-xs font-semibold text-neutral-900 font-display">{row.checkName}</div>
          <div className="font-mono text-[11px] text-neutral-500">
            {row.tableName} · rows={row.liveTotalRows ?? 'N/A'}
          </div>
        </div>
      ),
    },
    {
      header: 'Live Findings',
      cell: (row) => (
        <span className="font-mono text-xs font-semibold text-neutral-900 tabular-nums">
          {row.liveConflictCount}
        </span>
      ),
    },
    {
      header: 'Status & Safety Rule',
      cell: (row) => (
        <div className="space-y-1 max-w-md whitespace-normal">
          <AdminBadge
            label={row.status.replace(/_/g, ' ')}
            variant={getClassificationVariant(row.status)}
            size="sm"
          />
          <p className="text-xs text-neutral-600 font-body">{row.safetyRule}</p>
        </div>
      ),
    },
  ];

  const ledgerColumns: ColumnDef<LedgerStrategyEntry>[] = [
    {
      header: 'Migration',
      cell: (row) => (
        <div className="space-y-0.5 max-w-xs whitespace-normal">
          <div className="font-mono text-xs font-semibold text-neutral-900">{row.tag}</div>
          <div className="font-mono text-[11px] text-neutral-500 tabular-nums">
            {row.when} · {row.expectedHash.slice(0, 12)}…
          </div>
        </div>
      ),
    },
    {
      header: 'Strategy & Gate Status',
      cell: (row) => (
        <div className="space-y-1">
          <AdminBadge
            label={row.strategy.replace(/_/g, ' ')}
            variant={getClassificationVariant(row.strategy)}
            size="sm"
          />
          <div>
            <AdminBadge
              label={row.executionGateStatus.replace(/_/g, ' ')}
              variant={getClassificationVariant(row.executionGateStatus)}
              size="sm"
            />
          </div>
        </div>
      ),
    },
    {
      header: '6 Verification Gates & Rationale',
      cell: (row) => (
        <div className="space-y-1.5 max-w-md whitespace-normal text-xs">
          <p className="text-neutral-800 font-body">{row.rationale}</p>
          <div className="flex flex-wrap gap-1">
            {row.gates.map((g) => (
              <span
                key={g.gateNumber}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  g.passedInCurrentLiveState
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                G{g.gateNumber}: {g.passedInCurrentLiveState ? 'PASS' : 'BLOCKED'}
              </span>
            ))}
          </div>
        </div>
      ),
    },
  ];

  const stateMachineColumns: ColumnDef<OperationStateMachineEntry>[] = [
    {
      header: 'Operation',
      cell: (row) => (
        <div className="space-y-0.5 max-w-xs whitespace-normal">
          <div className="text-xs font-semibold text-neutral-900 font-display">{row.title}</div>
          <div className="font-mono text-[11px] text-neutral-500">
            {row.operationId}
          </div>
        </div>
      ),
    },
    {
      header: 'Model & Live State',
      cell: (row) => (
        <div className="space-y-1">
          <AdminBadge label={row.transactionModel} variant={getTxModelVariant(row.transactionModel)} size="sm" />
          <div>
            <AdminBadge
              label={row.currentState.replace(/_/g, ' ')}
              variant={getClassificationVariant(row.currentState)}
              size="sm"
            />
          </div>
        </div>
      ),
    },
    {
      header: 'Pre/Post & Partial Indicators',
      cell: (row) => (
        <div className="space-y-1 max-w-sm whitespace-normal text-xs font-body">
          <div className="text-neutral-800">Post: {row.expectedPostState}</div>
          <div className="text-[11px] text-neutral-500">
            Partial risks: {row.partialFailureIndicators.join('; ')}
          </div>
        </div>
      ),
    },
    {
      header: 'Rerun & Recovery Guidance',
      cell: (row) => (
        <div className="space-y-1 max-w-sm whitespace-normal text-xs font-body">
          <div className="text-neutral-800">{row.recoveryRecommendation}</div>
          <div className="text-[11px] text-neutral-500">{row.rerunSafety}</div>
        </div>
      ),
    },
  ];

  const extraColColumns: ColumnDef<ExtraColumnsPreservationEntry>[] = [
    {
      header: 'Table',
      cell: (row) => (
        <div className="font-mono text-xs font-semibold text-neutral-900">{row.tableName}</div>
      ),
    },
    {
      header: 'Columns (Live / Base)',
      cell: (row) => (
        <span className="font-mono text-xs text-neutral-800 tabular-nums">
          {row.liveColumnCount} / {row.expectedBaseColumnCount}
        </span>
      ),
    },
    {
      header: 'Live Rows',
      cell: (row) => (
        <span className="font-mono text-xs text-neutral-800 tabular-nums">
          {row.rowCount ?? 'N/A'}
        </span>
      ),
    },
    {
      header: 'Extra Columns & Preservation Rule',
      cell: (row) => (
        <div className="space-y-1 max-w-md whitespace-normal">
          <div className="font-mono text-[11px] text-neutral-800">
            {row.extraColumnNames.length > 0 ? row.extraColumnNames.join(', ') : 'None detected'}
          </div>
          <p className="text-xs text-neutral-600 font-body">{row.preservationRule}</p>
        </div>
      ),
    },
  ];

  const renderObjectPlanCard = (item: RecoveryObjectPlanItem) => (
    <div
      key={item.id}
      className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 pb-3 border-b border-neutral-100">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 font-body">
            <span className="font-mono uppercase">{item.objectType.replace(/_/g, ' ')}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{item.parentTable}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">Migration {String(item.migrationIdx).padStart(4, '0')}</span>
          </div>
          <h4 className="text-sm font-bold text-neutral-900 font-display break-words">
            {item.objectName}
          </h4>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <AdminBadge
            label={item.transactionModel}
            variant={getTxModelVariant(item.transactionModel)}
            size="sm"
          />
          <AdminBadge
            label={item.recoveryState.replace(/_/g, ' ')}
            variant={getClassificationVariant(item.recoveryState)}
            size="sm"
          />
          <AdminBadge
            label={item.recoveryClassification.replace(/_/g, ' ')}
            variant={getClassificationVariant(item.recoveryClassification)}
            size="sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="space-y-2">
          <div>
            <span className="font-semibold text-neutral-700 font-display">Current Live State: </span>
            <span className="font-mono text-[11px] text-neutral-800 break-words">
              {item.currentLiveState}
            </span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">Expected State: </span>
            <span className="font-mono text-[11px] text-neutral-800 break-words">
              {item.expectedState}
            </span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">Why Missing / Partial: </span>
            <span className="text-neutral-700 font-body">{item.whyMissingOrPartial}</span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">
              CREATE IF NOT EXISTS Bypass Risk:{' '}
            </span>
            <span className="text-neutral-700 font-body">
              {item.createIfNotExistsBypassRisk ? 'Yes — ' : 'No — '}
              {item.bypassRiskDetail}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <div>
            <span className="font-semibold text-neutral-700 font-display">
              Application Dependencies:{' '}
            </span>
            <span className="text-neutral-700 font-body">
              {item.applicationDependencies.join('; ')}
            </span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">Data Safety: </span>
            <span className="text-neutral-700 font-body">
              Rows={item.dataSafetyAnalysis.existingRowCount ?? 'N/A'} ·{' '}
              {item.dataSafetyAnalysis.nullabilityAndDefaultImpact}{' '}
              {item.dataSafetyAnalysis.dataPreservationNotes}
            </span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">
              Extra Columns Preservation:{' '}
            </span>
            <span className="text-neutral-700 font-body">
              {item.dataSafetyAnalysis.extraColumnPreservation}
            </span>
          </div>
          <div>
            <span className="font-semibold text-neutral-700 font-display">
              Locking & Performance:{' '}
            </span>
            <span className="text-neutral-700 font-body">{item.lockingAndPerformanceImpact}</span>
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-neutral-100 space-y-3">
        <SqlProposalBlock
          title="Proposed Recovery Specification"
          label={item.proposedSqlLabel}
          sql={item.proposedSql}
        />
        <SqlProposalBlock
          title="Post-Change Verification Query"
          label={item.postChangeVerificationQueryLabel}
          sql={item.postChangeVerificationQuery}
        />
      </div>
    </div>
  );

  const renderConcurrentOpCard = (op: ConcurrentIndexOperationSpec) => (
    <div
      key={op.id}
      className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
        <div>
          <div className="font-mono text-sm font-bold text-neutral-900">{op.indexName}</div>
          <div className="font-mono text-[11px] text-neutral-500">
            {op.tableName} · Migration {String(op.migrationIdx).padStart(4, '0')} ·{' '}
            {op.unique ? 'UNIQUE' : 'NON-UNIQUE'} · present={String(op.livePresent)} · valid=
            {String(op.liveValid)} · ready={String(op.liveReady)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <AdminBadge label="CONCURRENT" variant="HIGH" size="sm" />
          <AdminBadge
            label={op.invalidIndexDetected ? 'INVALID STUB DETECTED' : op.livePresent ? 'PRESENT' : 'MISSING'}
            variant={op.invalidIndexDetected ? 'REJECTED' : op.livePresent ? 'VERIFIED' : 'HIGH'}
            size="sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs font-body text-neutral-700">
        <div className="space-y-1.5">
          <p>
            <strong className="font-display text-neutral-900">Why CONCURRENTLY: </strong>
            {op.whyConcurrentlyRequired}
          </p>
          <p>
            <strong className="font-display text-neutral-900">Transaction Rule: </strong>
            {op.transactionCompatibility}
          </p>
          <p>
            <strong className="font-display text-neutral-900">Preflight Checks: </strong>
            {op.preflightChecks.join(' · ')}
          </p>
          <p>
            <strong className="font-display text-neutral-900">Invalid Index Check: </strong>
            {op.invalidIndexDetection}
          </p>
        </div>
        <div className="space-y-1.5">
          <p>
            <strong className="font-display text-neutral-900">Failure Recovery: </strong>
            {op.failureRecovery}
          </p>
          <p>
            <strong className="font-display text-neutral-900">Rerun Safety: </strong>
            {op.rerunSafety}
          </p>
          <p>
            <strong className="font-display text-neutral-900">Ledger Implication: </strong>
            {op.ledgerRecordingImplications}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-neutral-100">
        <SqlProposalBlock
          title="Standalone Concurrent Statement"
          label={op.standaloneExecutionStatementLabel}
          sql={op.standaloneExecutionStatement}
        />
        <SqlProposalBlock
          title="Readiness Verification Query"
          label={op.indexReadinessVerificationLabel}
          sql={op.indexReadinessVerification}
        />
      </div>
    </div>
  );

  const tabs: Array<{ id: PlanTab; label: string }> = [
    { id: 'ALL', label: 'All Sections' },
    { id: 'DEPENDENCY', label: 'Dependency Graph' },
    { id: 'M0009', label: '0009 & 8-State FK' },
    { id: 'M0011', label: '0011 & Concurrent' },
    { id: 'M0012', label: '0012 Parity & App' },
    { id: 'SLUGS', label: 'Slug Replacement-First' },
    { id: 'PREFLIGHT_LEDGER', label: 'Ledger Gates & State' },
    { id: 'ORDER', label: 'Corrected Order' },
  ];

  const show = (tab: PlanTab) => activeTab === 'ALL' || activeTab === tab;

  return (
    <div className="space-y-6 pb-12">
      <AdminPageHeader
        title="Preview Migration Recovery Planner (0008–0012)"
        description="Phase 3.23 hardened read-only planning workspace on Neon Preview (test_DB). Zero write controls; inspects live catalog inside BEGIN TRANSACTION READ ONLY."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'System' },
          { label: 'Recovery Planner' },
        ]}
        primaryAction={{
          label: loading ? 'Refreshing Plan…' : 'Refresh Read-Only Plan',
          icon: <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />,
          onClick: () => void fetchRecoveryPlan(),
          disabled: loading,
        }}
      />

      <div className="px-6 space-y-6">
        {errorState && (
          <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>Recovery Planner Blocked / Failed ({errorState.code})</span>
            </div>
            <p className="text-sm font-body text-rose-800">{errorState.message}</p>
            {errorState.requestId && (
              <p className="text-xs font-mono text-rose-700">Request ID: {errorState.requestId}</p>
            )}
          </div>
        )}

        {plan && (
          <>
            {/* Safety & Scope Banner (No Mutation Controls) */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-amber-950 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider font-display">
                    <ClipboardList className="h-4 w-4 shrink-0" />
                    <span>Phase 3.23 Hardened Read-Only Planning Report</span>
                  </div>
                  <h2 className="text-xl font-bold font-display">
                    Proposed Recovery Plan — Strictly Read-Only (No Writes Performed)
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge label="READ-ONLY PLANNING" variant="VERIFIED" size="sm" />
                  <AdminBadge label="PROPOSED — NOT EXECUTED" variant="HIGH" size="sm" />
                  <AdminBadge label={plan.summary.ledgerAuthorizationInvariant} variant="HIGH" size="sm" />
                  <AdminBadge label="0014 EXCLUDED" variant="REJECTED" size="sm" />
                </div>
              </div>
              <div className="text-xs font-mono text-amber-900 flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
                <span>Target: {plan.summary.target}</span>
                <span>DB: {plan.targetIdentity.databaseName}</span>
                <span>0014 Status: {plan.summary.migration0014Status}</span>
                <span>Generated: {plan.summary.generatedAt}</span>
                {requestId && <span>Request ID: {requestId}</span>}
              </div>
            </div>

            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AdminStatCard
                title="Ledger Baseline"
                value={`${plan.ledgerBaseline.recordedCount} / ${plan.ledgerBaseline.journalCount}`}
                subtext={`Applied ${plan.ledgerBaseline.appliedRange} · Missing ${plan.ledgerBaseline.missingRange}`}
                badgeText="Read-Only"
                badgeVariant="success"
                icon={<Database className="h-4 w-4" />}
              />
              <AdminStatCard
                title="0009 FK Live State"
                value={plan.migration0009Plan.fkSafetyAnalysis.detectedState.replace(/_/g, ' ')}
                subtext="8-state semantic analyzer · zero duplicate FK"
                badgeText="Duplicate-Safe"
                badgeVariant="amber"
                icon={<KeyRound className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Concurrent Index Ops"
                value={plan.concurrentIndexOperations.operations.length}
                subtext={`${plan.concurrentIndexOperations.invalidIndexesDetectedAcrossInvestigatedTables.length} invalid stub(s) detected`}
                badgeText="Non-Transactional"
                badgeVariant="amber"
                icon={<Layers className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Corrected Steps"
                value={plan.orderedExecutionProposal.totalSteps}
                subtext="Stops strictly before 0014"
                badgeText="Not Executed"
                badgeVariant="neutral"
                icon={<GitBranch className="h-4 w-4" />}
              />
            </div>

            {/* Safety Guards + Target Identity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2">
                <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-sm font-bold text-neutral-900 font-display">
                      Planning Safety Guarantees
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-neutral-500">
                    {plan.targetIdentity.envSource}
                  </span>
                </div>
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.readOnlyVerified}
                  label="SHOW transaction_read_only = on verified"
                />
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.rollbackVerified}
                  label="Explicit ROLLBACK verified prior to plan output"
                />
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.duplicateFkPreventionEnforced}
                  label="0009 duplicate-FK prevention (semantic attnum check, no inline REFERENCES)"
                />
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.concurrentIndexesSeparatedFromTransactions}
                  label="CONCURRENT index operations separated from transactional blocks"
                />
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.slugReplacementFirstEnforced}
                  label="Slug index replacement-first enforced (zero drop-before-create window)"
                />
                <CheckBooleanRow
                  passed={plan.safetyGuarantees.migration0014Excluded}
                  label="0014_structured_typology_architecture excluded & empty rental_listings preserved"
                />
              </div>

              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-neutral-700" />
                    <h3 className="text-sm font-bold text-neutral-900 font-display">
                      Target Runtime & Invariants
                    </h3>
                  </div>
                  <AdminBadge label="ZERO MUTATIONS" variant="VERIFIED" size="sm" />
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between gap-4 py-1 border-b border-neutral-100">
                    <span className="text-neutral-500 font-body">Runtime</span>
                    <span className="font-mono text-neutral-900">
                      {plan.targetIdentity.runtimeClassification}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 py-1 border-b border-neutral-100">
                    <span className="text-neutral-500 font-body">PostgreSQL</span>
                    <span className="font-mono text-neutral-900 text-right">
                      {plan.targetIdentity.postgresVersion}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 py-1 border-b border-neutral-100">
                    <span className="text-neutral-500 font-body">Rental Inventory Policy</span>
                    <span className="text-neutral-800 font-body text-right max-w-sm">
                      {plan.dataConflictAndSafetyPreflight.rentalInventoryPolicy}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 py-1">
                    <span className="text-neutral-500 font-body">NOT_VERIFIABLE Policy</span>
                    <span className="text-neutral-800 font-body text-right max-w-sm">
                      {plan.migration0012Plan.notVerifiablePropagationPolicy}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Section Filter Bar */}
            <div className="flex flex-wrap items-center gap-1 p-1.5 bg-neutral-100 border border-neutral-200/80 rounded-xl">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer font-display min-h-[36px] ${
                    activeTab === tab.id
                      ? 'bg-white text-neutral-900 shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Section 1: Dependency Graph */}
            {show('DEPENDENCY') && (
              <section className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-neutral-900 font-display">
                    1. Migration Dependency Graph (0008–0014 Boundary)
                  </h3>
                  <p className="text-xs text-neutral-600 font-body">
                    Sequential dependencies enforced by the migration runner ledger and target object requirements.
                  </p>
                </div>
                <AdminTable
                  data={plan.dependencyGraph}
                  columns={depColumns}
                  keyExtractor={(r) => String(r.idx)}
                />
              </section>
            )}

            {/* Section 2: 0009 Targeted Recovery Plan & 8-State FK Matrix */}
            {show('M0009') && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-neutral-900 font-display">
                    2. Migration 0009 Duplicate-FK-Safe Recovery Plan & 8-State Matrix
                  </h3>
                  <p className="text-xs text-neutral-600 font-body">{plan.migration0009Plan.summary}</p>
                </div>

                <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
                    <span className="text-sm font-bold text-neutral-900 font-display">
                      All 8 Customer FK Live-State Evaluations
                    </span>
                    <AdminBadge
                      label={`Detected: ${plan.migration0009Plan.fkSafetyAnalysis.detectedState.replace(/_/g, ' ')}`}
                      variant={getClassificationVariant(plan.migration0009Plan.fkSafetyAnalysis.detectedState)}
                      size="sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {plan.migration0009Plan.fkSafetyAnalysis.stateMatrix.map((st) => (
                      <div
                        key={st.state}
                        className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                          st.isLiveState
                            ? 'bg-amber-50/70 border-amber-300'
                            : 'bg-neutral-50 border-neutral-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display font-bold text-neutral-900">{st.label}</span>
                          <div className="flex items-center gap-1">
                            {st.isLiveState && <AdminBadge label="LIVE STATE" variant="HIGH" size="sm" />}
                            <AdminBadge label={st.riskSeverity} variant={getClassificationVariant(st.state)} size="sm" />
                          </div>
                        </div>
                        <p className="text-neutral-700 font-body">{st.diagnosis}</p>
                        <p className="text-neutral-900 font-body font-medium">
                          Recommendation: {st.recommendedAction}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  {plan.migration0009Plan.items.map(renderObjectPlanCard)}
                </div>
              </section>
            )}

            {/* Section 3: 0011 & Standalone Concurrent Index Model */}
            {show('M0011') && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-neutral-900 font-display">
                    3. Migration 0011 Plan & Standalone Concurrent Index Execution Model
                  </h3>
                  <p className="text-xs text-neutral-600 font-body">{plan.migration0011Plan.summary}</p>
                </div>
                <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2 text-xs">
                  <div className="font-semibold text-neutral-900 font-display">
                    Transaction Boundary & Non-Destructive Guarantee
                  </div>
                  <p className="text-neutral-700 font-body">
                    {plan.concurrentIndexOperations.transactionBoundaryRule}
                  </p>
                  <p className="text-neutral-700 font-body">
                    {plan.migration0011Plan.whyNoAutoCancelMutation}
                  </p>
                </div>
                <div className="space-y-4">
                  {plan.migration0011Plan.items.map(renderObjectPlanCard)}
                </div>
                <div className="space-y-3">
                  <h4 className="text-sm font-bold text-neutral-900 font-display">
                    All Concurrent Index Operations ({plan.concurrentIndexOperations.operations.length})
                  </h4>
                  <div className="space-y-4">
                    {plan.concurrentIndexOperations.operations.map(renderConcurrentOpCard)}
                  </div>
                </div>
              </section>
            )}

            {/* Section 4: 0012 Object-by-Object Recovery Plan, Extra Columns & App Compat */}
            {show('M0012') && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-neutral-900 font-display">
                    4. Migration 0012 Parity, Extra Columns, RLS & App Compatibility
                  </h3>
                  <p className="text-xs text-neutral-600 font-body">{plan.migration0012Plan.summary}</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-neutral-900 font-display">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>Why Raw 0012 CREATE TABLE IF NOT EXISTS Cannot Fix Partial Tables Alone</span>
                    </div>
                    <ul className="list-disc pl-5 text-xs text-neutral-700 font-body space-y-1">
                      {plan.migration0012Plan.whyCreateTableIfNotExistsIsUnsafeAlone.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-900 font-display">
                        Application Compatibility & Repository Latch Reset
                      </span>
                      <AdminBadge
                        label={`__ghSubMeta rows: ${plan.migration0012Plan.appCompatibilityPreflight.propertySubmissionsLegacyMetaRows ?? 0}`}
                        variant="HIGH"
                        size="sm"
                      />
                    </div>
                    <ul className="list-disc pl-5 text-xs text-neutral-700 font-body space-y-1">
                      {plan.migration0012Plan.appCompatibilityPreflight.validationChecklist.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-sm font-bold text-neutral-900 font-display">
                    Extra Live Columns Preservation Inventory
                  </h4>
                  <AdminTable
                    data={plan.migration0012Plan.extraColumnsPreserved}
                    columns={extraColColumns}
                    keyExtractor={(r) => r.tableName}
                  />
                </div>

                <div className="space-y-4">
                  {plan.migration0012Plan.items.map(renderObjectPlanCard)}
                </div>

                <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                  <h4 className="text-sm font-bold text-neutral-900 font-display">
                    Associated Missing Foreign Keys (0012 Child Tables)
                  </h4>
                  <div className="space-y-3">
                    {plan.migration0012Plan.missingForeignKeysSummary.map((fk) => (
                      <div
                        key={fk.constraintName}
                        className="pt-3 border-t border-neutral-100 first:border-t-0 first:pt-0 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-semibold text-neutral-900">
                            {fk.tableName}({fk.columns.join(',')}) → {fk.references}
                          </span>
                          <span className="font-mono text-[11px] text-neutral-600">
                            ON DELETE {fk.onDelete} · Preview: {fk.statusInPreview}
                          </span>
                        </div>
                        <SqlProposalBlock
                          title={fk.constraintName}
                          label={fk.proposedSqlLabel}
                          sql={fk.proposedSql}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Section 5: Slug Index Replacement-First Plan */}
            {show('SLUGS') && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-neutral-900 font-display">
                    5. Slug Index Replacement-First Strategy (Zero Unprotected Drop Window)
                  </h3>
                  <p className="text-xs text-neutral-600 font-body">
                    {plan.slugIndexVerificationPlan.summary}
                  </p>
                  <p className="text-xs text-neutral-500 font-body">
                    Technical Feasibility: {plan.slugIndexVerificationPlan.technicalFeasibilityNote}
                  </p>
                </div>
                <div className="space-y-4">
                  {plan.slugIndexVerificationPlan.inspections.map((insp) => (
                    <div
                      key={insp.indexName}
                      className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
                        <div>
                          <div className="font-mono text-sm font-bold text-neutral-900">
                            {insp.indexName}
                          </div>
                          <div className="text-xs text-neutral-500 font-mono tabular-nums">
                            {insp.tableName} · rows={insp.rowCount ?? 'N/A'} · non-empty slugs=
                            {insp.nonEmptySlugCount ?? 'N/A'} · dup groups=
                            {insp.duplicateNormalizedSlugGroups}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AdminBadge
                            label={insp.replacementStrategy.strategy.replace(/_/g, ' ')}
                            variant={getClassificationVariant(insp.replacementStrategy.strategy)}
                            size="sm"
                          />
                          <AdminBadge
                            label={insp.equivalenceConclusion.replace(/_/g, ' ')}
                            variant={getClassificationVariant(insp.equivalenceConclusion)}
                            size="sm"
                          />
                        </div>
                      </div>
                      <div className="text-xs space-y-1.5 font-body text-neutral-700">
                        <p>
                          <strong className="font-display text-neutral-900">Live pg_get_indexdef: </strong>
                          <span className="font-mono text-[11px]">
                            {insp.liveIndexDef || 'MISSING IN CATALOG'}
                          </span>
                        </p>
                        <p>
                          <strong className="font-display text-neutral-900">Diagnostic Analysis: </strong>
                          {insp.whyMarkedNotVerifiable}
                        </p>
                        <p>
                          <strong className="font-display text-neutral-900">If Equivalent: </strong>
                          {insp.decisionMatrix.ifEquivalent}
                        </p>
                        <p>
                          <strong className="font-display text-neutral-900">If Divergent / Missing: </strong>
                          {insp.decisionMatrix.ifDivergentOrMissing}
                        </p>
                      </div>
                      <SqlProposalBlock
                        title="Manual Read-Only Inspection Query"
                        label={insp.manualInspectionSqlLabel}
                        sql={insp.manualInspectionSql}
                      />
                      <SqlProposalBlock
                        title="Replacement-First Statement Sequence (Zero Drop-Before-Create)"
                        label={insp.conditionalRepairSqlLabel}
                        sql={insp.conditionalRepairSql}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Section 6 & 7 & 8: Preflight, Ledger Gates & 7-State Recovery Machine */}
            {show('PREFLIGHT_LEDGER') && (
              <section className="space-y-6">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-neutral-900 font-display">
                      6. Consolidated Data Conflict, Rental Invariant & App Compatibility Preflight
                    </h3>
                    <p className="text-xs text-neutral-600 font-body">
                      Separates Schema Repair, Data Repair, Ledger Reconciliation, and App Compatibility with zero destructive restoration.
                    </p>
                  </div>
                  <AdminTable
                    data={plan.dataConflictAndSafetyPreflight.checks}
                    columns={preflightColumns}
                    keyExtractor={(r) => r.id}
                  />
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-neutral-900 font-display">
                        7. Strengthened 6-Gate Ledger Strategy (0008–0012)
                      </h3>
                      <AdminBadge
                        label={plan.ledgerStrategy.authorizationInvariant}
                        variant="HIGH"
                        size="sm"
                      />
                    </div>
                    <p className="text-xs text-neutral-600 font-body">
                      {plan.ledgerStrategy.sequentialOrderNote} Advisory Lock Key:{' '}
                      <span className="font-mono">
                        {plan.ledgerStrategy.runnerCompatibilityAnalysis.advisoryLockKey}
                      </span>
                    </p>
                  </div>
                  <AdminTable
                    data={plan.ledgerStrategy.entries}
                    columns={ledgerColumns}
                    keyExtractor={(r) => String(r.idx)}
                  />
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-neutral-900 font-display">
                      8. 7-State Operation Recovery State Machine (Catalog-Derived)
                    </h3>
                    <p className="text-xs text-neutral-600 font-body">
                      {plan.operationRecoveryStateMachine.summary}
                    </p>
                  </div>
                  <AdminTable
                    data={plan.operationRecoveryStateMachine.operations}
                    columns={stateMachineColumns}
                    keyExtractor={(r) => r.operationId}
                  />
                </div>
              </section>
            )}

            {/* Section 9: Corrected Execution Order */}
            {show('ORDER') && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-neutral-900 font-display">
                      9. Corrected Future Execution Order (Informational Only — Not Executed)
                    </h3>
                    <AdminBadge label={plan.orderedExecutionProposal.banner} variant="HIGH" size="sm" />
                  </div>
                  <p className="text-xs text-neutral-600 font-body">
                    {plan.orderedExecutionProposal.stopBoundary}
                  </p>
                </div>

                <div className="space-y-4">
                  {plan.orderedExecutionProposal.steps.map((step) => (
                    <div
                      key={step.phaseCode}
                      className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
                        <div className="space-y-0.5">
                          <div className="text-xs font-mono text-neutral-500 tabular-nums">
                            Step {step.stepNumber} · {step.phaseCode} · Lock Risk: {step.lockRisk}
                          </div>
                          <h4 className="text-sm font-bold text-neutral-900 font-display">
                            {step.title}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AdminBadge
                            label={step.transactionModel}
                            variant={getTxModelVariant(step.transactionModel)}
                            size="sm"
                          />
                          <AdminBadge
                            label={`RISK: ${step.riskClassification}`}
                            variant={step.riskClassification === 'CRITICAL_GATE' ? 'REJECTED' : step.riskClassification === 'HIGH' ? 'HIGH' : 'VERIFIED'}
                            size="sm"
                          />
                          <AdminBadge
                            label={step.recoveryState.replace(/_/g, ' ')}
                            variant={getClassificationVariant(step.recoveryState)}
                            size="sm"
                          />
                        </div>
                      </div>
                      <p className="text-xs text-neutral-700 font-body">{step.objective}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-body text-neutral-600">
                        <div>
                          <strong className="font-display text-neutral-800">Preconditions: </strong>
                          {step.preconditions.join(' · ')}
                        </div>
                        <div>
                          <strong className="font-display text-neutral-800">Verification Requirements: </strong>
                          {step.verificationRequirements.join(' · ')}
                        </div>
                        <div>
                          <strong className="font-display text-neutral-800">Rollback Limitations: </strong>
                          {step.rollbackLimitations}
                        </div>
                        <div>
                          <strong className="font-display text-neutral-800">Human Approval Gate: </strong>
                          {step.humanApprovalGate}
                        </div>
                      </div>
                      <SqlProposalBlock
                        title={`Step ${step.stepNumber} Proposed Specification`}
                        label={step.proposedSqlLabel}
                        sql={step.proposedSql}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
