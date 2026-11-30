'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FileWarning,
  GitCompareArrows,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminStatCard } from '@/src/components/admin/AdminStatCard';
import { AdminTable, type ColumnDef } from '@/src/components/admin/AdminTable';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import type { DiagnosticRiskItem } from '@/src/domain/system/migrationDiagnosticService';
import type {
  MigrationReconciliationDetail,
  MigrationReconciliationReport,
  MigrationReconciliationVerdict,
  ObjectReconciliationVerdict,
  ReconciledObjectDetail,
  RecoveryStep,
} from '@/src/domain/system/migrationReconciliationService';

interface ReconciliationApiResponse {
  success?: boolean;
  requestId?: string;
  readOnly?: boolean;
  report?: MigrationReconciliationReport;
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
}

function getMigrationVerdictVariant(verdict: MigrationReconciliationVerdict): string {
  switch (verdict) {
    case 'SAFE_TO_RECORD':
      return 'VERIFIED';
    case 'SAFE_TO_APPLY':
      return 'APPROVED';
    case 'REQUIRES_REPAIR':
      return 'HIGH';
    case 'REQUIRES_MANUAL_REVIEW':
    case 'BLOCKED':
      return 'REJECTED';
    default:
      return 'DEFAULT';
  }
}

function getObjectVerdictVariant(verdict: ObjectReconciliationVerdict): string {
  switch (verdict) {
    case 'EXACT_MATCH':
      return 'VERIFIED';
    case 'EQUIVALENT':
      return 'APPROVED';
    case 'PARTIAL':
      return 'HIGH';
    case 'MISSING':
      return 'PENDING';
    case 'DIVERGENT':
    case 'NOT_VERIFIABLE':
      return 'REJECTED';
    default:
      return 'DEFAULT';
  }
}

function getRiskSeverityVariant(severity: DiagnosticRiskItem['severity']): string {
  switch (severity) {
    case 'CRITICAL':
      return 'REJECTED';
    case 'HIGH':
      return 'HIGH';
    case 'MEDIUM':
      return 'PENDING';
    case 'LOW':
      return 'APPROVED';
    default:
      return 'DEFAULT';
  }
}

function formatBooleanCheck(passed: boolean, trueLabel = 'Verified', falseLabel = 'Failed') {
  return passed ? (
    <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium text-xs font-display">
      <CheckCircle2 className="h-4 w-4 shrink-0" />
      {trueLabel}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium text-xs font-display">
      <XCircle className="h-4 w-4 shrink-0" />
      {falseLabel}
    </span>
  );
}

export default function MigrationReconciliationPage() {
  const { authenticated, role, loading: authLoading } = useAdminAuth();
  const isSuperAdmin = authenticated && role === 'SUPER_ADMIN';

  const [report, setReport] = useState<MigrationReconciliationReport | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    requestId?: string;
  } | null>(null);
  const [expandedMigrations, setExpandedMigrations] = useState<Record<number, boolean>>({
    8: true,
    9: true,
    10: true,
    11: true,
    12: true,
  });

  const runReconciliation = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setErrorState(null);
    try {
      const res = await fetch('/api/admin/system/migration-reconciliation', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await res.json().catch(() => null)) as ReconciliationApiResponse | null;
      if (!res.ok || !payload?.report) {
        setReport(null);
        setRequestId(payload?.error?.requestId || payload?.requestId || null);
        setErrorState({
          code: payload?.error?.code || `HTTP_${res.status}`,
          message:
            payload?.error?.message ||
            'Unable to execute read-only Preview migration reconciliation.',
          requestId: payload?.error?.requestId || payload?.requestId,
        });
        return;
      }
      setReport(payload.report);
      setRequestId(payload.requestId || null);
    } catch {
      setReport(null);
      setErrorState({
        code: 'NETWORK_ERROR',
        message: 'Network error while contacting the read-only migration reconciliation API.',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void runReconciliation();
    }
  }, [authLoading, isSuperAdmin, runReconciliation]);

  const toggleExpanded = (idx: number) => {
    setExpandedMigrations((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  if (!authLoading && !isSuperAdmin) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          title="Migration Reconciliation Engine (0008–0012)"
          description="Strictly restricted to SUPER_ADMIN staff inside an isolated AI Studio Preview runtime."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'System' },
            { label: 'Migration Reconciliation' },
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
                Your current role ({role}) does not permit executing migration reconciliation. Only
                authenticated SUPER_ADMIN operators may inspect live Preview catalog objects.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const recoveryColumns: ColumnDef<RecoveryStep>[] = [
    {
      header: 'Step',
      cell: (row) => (
        <span className="font-mono text-xs font-bold text-neutral-900">#{row.order}</span>
      ),
    },
    {
      header: 'Migration',
      cell: (row) => (
        <span className="font-mono text-xs font-medium text-neutral-900">{row.migrationTag}</span>
      ),
    },
    {
      header: 'Verdict',
      cell: (row) => (
        <AdminBadge
          label={row.verdict.replace(/_/g, ' ')}
          variant={getMigrationVerdictVariant(row.verdict)}
          size="sm"
        />
      ),
    },
    {
      header: 'Prerequisites',
      cell: (row) => (
        <span className="font-mono text-[11px] text-neutral-600">
          {row.prerequisites.join(', ')}
        </span>
      ),
    },
    {
      header: 'Recommended Action & Notes',
      cell: (row) => (
        <div className="space-y-1 max-w-md whitespace-normal">
          <p className="text-xs text-neutral-900 font-body">{row.action}</p>
          <p className="text-[11px] text-neutral-600 font-body">{row.notes}</p>
        </div>
      ),
    },
  ];

  const objectColumns: ColumnDef<ReconciledObjectDetail>[] = [
    {
      header: 'Kind',
      cell: (row) => (
        <span className="font-mono text-[11px] uppercase px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700">
          {row.kind}
        </span>
      ),
    },
    {
      header: 'Object',
      cell: (row) => (
        <div className="space-y-0.5 max-w-xs whitespace-normal">
          <div className="font-mono text-xs font-semibold text-neutral-900 break-words">
            {row.objectName}
          </div>
          {row.createIfNotExistsBypassRisk && (
            <div className="inline-flex items-center gap-1 text-[10px] text-rose-700 font-display font-semibold">
              <FileWarning className="h-3 w-3 shrink-0" />
              CREATE IF NOT EXISTS bypass risk
            </div>
          )}
        </div>
      ),
    },
    {
      header: 'Verdict',
      cell: (row) => (
        <AdminBadge
          label={row.verdict.replace(/_/g, ' ')}
          variant={getObjectVerdictVariant(row.verdict)}
          size="sm"
        />
      ),
    },
    {
      header: 'Expected vs Live State',
      cell: (row) => (
        <div className="space-y-1 text-xs max-w-md whitespace-normal">
          <div>
            <span className="text-neutral-500 font-body">Expected: </span>
            <span className="font-mono text-[11px] text-neutral-800">{row.expectedSummary}</span>
          </div>
          <div>
            <span className="text-neutral-500 font-body">Live: </span>
            <span className="font-mono text-[11px] text-neutral-900">{row.liveSummary}</span>
          </div>
          {row.differences.length > 0 && (
            <ul className="list-disc pl-4 text-[11px] text-rose-700 font-body space-y-0.5">
              {row.differences.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
  ];

  const bannerStyle =
    report?.summary.overallVerdict === 'SAFE_TO_RECORD' ||
    report?.summary.overallVerdict === 'SAFE_TO_APPLY'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
      : report?.summary.overallVerdict === 'REQUIRES_REPAIR'
        ? 'bg-amber-50 border-amber-200 text-amber-950'
        : 'bg-rose-50 border-rose-200 text-rose-950';

  const totalObjects = report?.migrations.reduce((acc, m) => acc + m.totalObjects, 0) ?? 0;
  const satisfiedObjects =
    report?.migrations.reduce(
      (acc, m) => acc + m.objectCounts.EXACT_MATCH + m.objectCounts.EQUIVALENT,
      0
    ) ?? 0;
  const divergentOrMissing =
    report?.migrations.reduce(
      (acc, m) =>
        acc +
        m.objectCounts.DIVERGENT +
        m.objectCounts.MISSING +
        m.objectCounts.PARTIAL +
        m.objectCounts.NOT_VERIFIABLE,
      0
    ) ?? 0;

  return (
    <div className="space-y-6 pb-12">
      <AdminPageHeader
        title="Migration Reconciliation Engine (0008–0012)"
        description="Read-only PostgreSQL catalog comparison against Drizzle migrations 0008–0012 on Neon Preview (test_DB). Zero schema edits, zero writes, explicit ROLLBACK."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'System' },
          { label: 'Migration Reconciliation' },
        ]}
        primaryAction={{
          label: loading ? 'Reconciling Live Catalogs…' : 'Run Read-Only Reconciliation',
          icon: <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />,
          onClick: () => void runReconciliation(),
          disabled: loading,
        }}
      />

      <div className="px-6 space-y-6">
        {errorState && (
          <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>Reconciliation Blocked / Failed ({errorState.code})</span>
            </div>
            <p className="text-sm font-body text-rose-800">{errorState.message}</p>
            {errorState.requestId && (
              <p className="text-xs font-mono text-rose-700">Request ID: {errorState.requestId}</p>
            )}
          </div>
        )}

        {report && (
          <>
            {/* Overall Verdict Banner */}
            <div className={`rounded-xl border p-5 space-y-3 ${bannerStyle}`}>
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <GitCompareArrows className="h-5 w-5 shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider font-display">
                      Phase 3.20 Read-Only Reconciliation Verdict (0008–0012)
                    </span>
                  </div>
                  <h2 className="text-xl font-bold font-display">
                    {report.summary.overallVerdict.replace(/_/g, ' ')}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge label="INVESTIGATION ONLY" variant="VERIFIED" size="sm" />
                  <AdminBadge label="READ-ONLY TRANSACTION" variant="VERIFIED" size="sm" />
                  <AdminBadge label="PREVIEW ISOLATED" variant="SUPER_ADMIN" size="sm" />
                </div>
              </div>
              <div className="text-xs font-mono opacity-85 flex flex-wrap gap-x-6 gap-y-1">
                <span>Target: {report.summary.target}</span>
                <span>Verification: {report.summary.targetVerification}</span>
                <span>Connection: {report.summary.databaseConnectionStatus}</span>
                <span>Reconciled At: {report.summary.reconciledAt}</span>
                {requestId && <span>Request ID: {requestId}</span>}
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AdminStatCard
                title="Migration Ledger"
                value={`${report.ledgerSummary.recordedCount} / ${report.ledgerSummary.journalCount}`}
                subtext={`Applied: ${report.ledgerSummary.appliedRange} (${report.ledgerSummary.pendingTags.length} pending)`}
                badgeText={report.ledgerSummary.trackingTableExists ? 'Ledger Active' : 'No Ledger'}
                badgeVariant={report.ledgerSummary.trackingTableExists ? 'success' : 'amber'}
                icon={<Database className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Catalog Objects Verified"
                value={`${satisfiedObjects} / ${totalObjects}`}
                subtext={`${divergentOrMissing} missing, partial, divergent, or unverifiable`}
                badgeText={divergentOrMissing === 0 ? 'Full Parity' : 'Drift Detected'}
                badgeVariant={divergentOrMissing === 0 ? 'success' : 'amber'}
                icon={<ShieldCheck className="h-4 w-4" />}
              />
              <AdminStatCard
                title="0012 Evidentiary FKs"
                value={report.specialInvestigations.migration0012.nonRestrictExistingFks.length}
                subtext="Pre-existing FKs not ON DELETE RESTRICT"
                badgeText={
                  report.specialInvestigations.migration0012.nonRestrictExistingFks.length === 0
                    ? 'RESTRICT Clean'
                    : 'Conflict'
                }
                badgeVariant={
                  report.specialInvestigations.migration0012.nonRestrictExistingFks.length === 0
                    ? 'success'
                    : 'amber'
                }
                icon={<AlertTriangle className="h-4 w-4" />}
              />
              <AdminStatCard
                title="0011 Active Dup Slots"
                value={report.specialInvestigations.migration0011.duplicateActiveSlotGroupCount}
                subtext={`${report.specialInvestigations.migration0011.duplicateActiveSlotExtraRows} extra active row(s)`}
                badgeText={
                  report.specialInvestigations.migration0011.duplicateActiveSlotGroupCount === 0
                    ? 'No Slot Conflicts'
                    : 'Duplicates Found'
                }
                badgeVariant={
                  report.specialInvestigations.migration0011.duplicateActiveSlotGroupCount === 0
                    ? 'success'
                    : 'amber'
                }
                icon={<FileWarning className="h-4 w-4" />}
              />
            </div>

            {/* Target Identity & Read-Only Guard Verification */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                  <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Target Identity & Isolation
                  </h3>
                  <AdminBadge
                    label={report.summary.targetVerification}
                    variant="VERIFIED"
                    size="sm"
                  />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-neutral-500 font-body">Runtime Classification</dt>
                    <dd className="font-mono font-medium text-neutral-900 mt-0.5">
                      {report.targetIdentity.runtimeClassification}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500 font-body">Credential Source</dt>
                    <dd className="font-mono font-medium text-neutral-900 mt-0.5">
                      {report.targetIdentity.envSource}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500 font-body">Logical Database Name</dt>
                    <dd className="font-mono font-medium text-neutral-900 mt-0.5">
                      {report.targetIdentity.databaseName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500 font-body">Server Timestamp</dt>
                    <dd className="font-mono font-medium text-neutral-900 mt-0.5">
                      {report.targetIdentity.serverTimestamp}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-neutral-500 font-body">PostgreSQL Version</dt>
                    <dd className="font-mono text-[11px] text-neutral-800 mt-0.5 break-all">
                      {report.targetIdentity.postgresVersion}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                  <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Read-Only & Isolation Guards
                  </h3>
                  <Lock className="h-4 w-4 text-emerald-700" />
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      BEGIN TRANSACTION READ ONLY
                    </span>
                    {formatBooleanCheck(report.targetIdentity.guards.readOnlyTransactionVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">Explicit ROLLBACK</span>
                    {formatBooleanCheck(report.targetIdentity.guards.rollbackVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      Production Endpoint Blocked
                    </span>
                    {formatBooleanCheck(report.targetIdentity.guards.productionEndpointBlocked)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      DATABASE_URL Fallback
                    </span>
                    {formatBooleanCheck(
                      report.targetIdentity.guards.databaseUrlFallbackDisabled,
                      'Disabled',
                      'Enabled'
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Migration Cards (0008 - 0012) */}
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Migration-by-Migration Reconciliation (0008–0012)
              </h3>
              {report.migrations.map((mig: MigrationReconciliationDetail) => {
                const isExpanded = Boolean(expandedMigrations[mig.idx]);
                return (
                  <div
                    key={mig.idx}
                    className="bg-white border border-neutral-200/80 rounded-xl shadow-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(mig.idx)}
                      className="w-full px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-left hover:bg-neutral-50/70 transition-colors"
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 text-neutral-500">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="font-mono text-sm font-bold text-neutral-900">
                              {mig.tag}
                            </span>
                            <AdminBadge
                              label={mig.verdict.replace(/_/g, ' ')}
                              variant={getMigrationVerdictVariant(mig.verdict)}
                              size="sm"
                            />
                            <AdminBadge
                              label={mig.inLedger ? 'IN LEDGER' : 'NOT IN LEDGER'}
                              variant={mig.inLedger ? 'VERIFIED' : 'PENDING'}
                              size="sm"
                            />
                          </div>
                          <p className="text-xs text-neutral-600 font-body mt-1">
                            {mig.recommendedAction}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] font-mono text-neutral-700 shrink-0 pl-7 md:pl-0">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          MATCH: {mig.objectCounts.EXACT_MATCH + mig.objectCounts.EQUIVALENT}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                          MISS/PART: {mig.objectCounts.MISSING + mig.objectCounts.PARTIAL}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200">
                          DIV/UNVER:{' '}
                          {mig.objectCounts.DIVERGENT + mig.objectCounts.NOT_VERIFIABLE}
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-neutral-100 p-5 space-y-4 bg-neutral-50/40">
                        {(mig.blockers.length > 0 || mig.silentSkipRisks.length > 0) && (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {mig.blockers.length > 0 && (
                              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 space-y-1.5">
                                <div className="text-xs font-bold text-rose-900 font-display uppercase tracking-wider">
                                  Blockers ({mig.blockers.length})
                                </div>
                                <ul className="list-disc pl-4 text-xs text-rose-800 font-body space-y-1">
                                  {mig.blockers.map((b, i) => (
                                    <li key={i}>{b}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {mig.silentSkipRisks.length > 0 && (
                              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                                <div className="text-xs font-bold text-amber-900 font-display uppercase tracking-wider">
                                  CREATE IF NOT EXISTS Silent-Skip Risks (
                                  {mig.silentSkipRisks.length})
                                </div>
                                <ul className="list-disc pl-4 text-xs text-amber-800 font-body space-y-1">
                                  {mig.silentSkipRisks.slice(0, 8).map((s, i) => (
                                    <li key={i}>{s}</li>
                                  ))}
                                  {mig.silentSkipRisks.length > 8 && (
                                    <li>
                                      +{mig.silentSkipRisks.length - 8} more conditional objects
                                    </li>
                                  )}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {mig.dataIntegrityFindings.length > 0 && (
                          <div className="space-y-2">
                            <div className="text-xs font-bold text-neutral-700 font-display uppercase tracking-wider">
                              Data-Integrity Checks
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              {mig.dataIntegrityFindings.map((df) => (
                                <div
                                  key={df.id}
                                  className="p-3 rounded-lg bg-white border border-neutral-200 text-xs space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-neutral-900 font-display">
                                      {df.checkName}
                                    </span>
                                    <AdminBadge
                                      label={df.status.replace(/_/g, ' ')}
                                      variant={
                                        df.status === 'CLEAN'
                                          ? 'APPROVED'
                                          : df.status === 'CONFLICT'
                                            ? 'REJECTED'
                                            : 'PENDING'
                                      }
                                      size="sm"
                                    />
                                  </div>
                                  <p className="text-neutral-700 font-body">{df.summary}</p>
                                  {df.sampleIdentifiers.length > 0 && (
                                    <div className="font-mono text-[11px] text-neutral-600 pt-1">
                                      Masked Samples: {df.sampleIdentifiers.join(' | ')}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <AdminTable
                          columns={objectColumns}
                          data={mig.objects}
                          keyExtractor={(obj) => obj.id}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Special Investigations: 0009, 0011, 0012 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 0009 Panel */}
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
                  <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Deep Check: Migration 0009 (media_assets)
                  </h3>
                  <AdminBadge
                    label={
                      report.specialInvestigations.migration0009.canCompleteSafely
                        ? 'FK SAFE'
                        : 'BLOCKED'
                    }
                    variant={
                      report.specialInvestigations.migration0009.canCompleteSafely
                        ? 'APPROVED'
                        : 'REJECTED'
                    }
                    size="sm"
                  />
                </div>
                <p className="text-xs text-neutral-700 font-body">
                  {report.specialInvestigations.migration0009.summary}
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    customer_id Column:{' '}
                    <strong>
                      {report.specialInvestigations.migration0009.customerIdColumnVerdict}
                    </strong>
                  </div>
                  <div>
                    FK ON DELETE:{' '}
                    <strong>
                      {report.specialInvestigations.migration0009.customerIdFkActualDeleteRule ??
                        'MISSING'}{' '}
                      (exp. SET NULL)
                    </strong>
                  </div>
                  <div>
                    idx_media_assets_customer:{' '}
                    <strong>{report.specialInvestigations.migration0009.idxCustomerVerdict}</strong>
                  </div>
                  <div>
                    idx_media_assets_entity_sort:{' '}
                    <strong>
                      {report.specialInvestigations.migration0009.idxEntitySortVerdict}
                    </strong>
                  </div>
                  <div className="col-span-2">
                    Orphaned customer_id rows:{' '}
                    <strong>
                      {report.specialInvestigations.migration0009.orphanedMediaCustomerCount}
                    </strong>
                  </div>
                </div>
              </div>

              {/* 0011 Panel */}
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
                  <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Deep Check: Migration 0011 (site_visits & enquiries)
                  </h3>
                  <AdminBadge
                    label={
                      report.specialInvestigations.migration0011.uqSiteVisitsActiveSlotVerdict
                    }
                    variant={getObjectVerdictVariant(
                      report.specialInvestigations.migration0011.uqSiteVisitsActiveSlotVerdict
                    )}
                    size="sm"
                  />
                </div>
                <p className="text-xs text-neutral-700 font-body">
                  {report.specialInvestigations.migration0011.summary}
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    uq_enquiries_idempotency_key:{' '}
                    <strong>
                      {report.specialInvestigations.migration0011.uqEnquiriesIdempotencyVerdict}
                    </strong>
                  </div>
                  <div>
                    Legacy duplicate index absent:{' '}
                    <strong>
                      {report.specialInvestigations.migration0011.legacyDuplicateIndexAbsent
                        ? 'YES'
                        : 'NO'}
                    </strong>
                  </div>
                  <div>
                    Active Duplicate Slot Groups:{' '}
                    <strong>
                      {report.specialInvestigations.migration0011.duplicateActiveSlotGroupCount}
                    </strong>
                  </div>
                  <div>
                    Historical CANCELLED rows:{' '}
                    <strong>
                      {report.specialInvestigations.migration0011.cancelledVisitCount}
                    </strong>
                  </div>
                </div>
                {report.specialInvestigations.migration0011.variantIndexNamesFound.length > 0 && (
                  <div className="text-[11px] font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    Other site_visits indexes found:{' '}
                    {report.specialInvestigations.migration0011.variantIndexNamesFound.join(', ')}
                  </div>
                )}
              </div>
            </div>

            {/* 0012 Conflict Deep Analysis */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                  Deep Check: Migration 0012 Parity, FKs, Functions, Triggers, Spatial & RLS
                </h3>
                <AdminBadge
                  label={`${report.specialInvestigations.migration0012.whyConflictReported.length} Findings`}
                  variant={
                    report.specialInvestigations.migration0012.whyConflictReported.length === 0
                      ? 'APPROVED'
                      : 'REJECTED'
                  }
                  size="sm"
                />
              </div>

              {report.specialInvestigations.migration0012.whyConflictReported.length > 0 && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5">
                  <div className="text-xs font-bold text-rose-900 font-display uppercase tracking-wider">
                    Why Migration 0012 Reported Conflict / Divergence
                  </div>
                  <ul className="list-disc pl-4 text-xs text-rose-800 font-body space-y-1">
                    {report.specialInvestigations.migration0012.whyConflictReported.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 space-y-2">
                  <div className="font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Trigger Functions
                  </div>
                  {report.specialInvestigations.migration0012.functionAudits.map((fn) => (
                    <div key={fn.functionName} className="space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold">{fn.functionName}()</span>
                        <AdminBadge
                          label={fn.verdict}
                          variant={getObjectVerdictVariant(fn.verdict)}
                          size="sm"
                        />
                      </div>
                      <p className="text-[11px] text-neutral-600 font-body">{fn.reason}</p>
                    </div>
                  ))}
                </div>

                <div className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 space-y-2">
                  <div className="font-bold text-neutral-900 font-display uppercase tracking-wider">
                    Spatial GiST Indexes
                  </div>
                  {report.specialInvestigations.migration0012.spatialIndexesStatus.map((sp) => (
                    <div key={sp.indexName} className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] truncate">{sp.indexName}</span>
                      <AdminBadge
                        label={sp.verdict}
                        variant={getObjectVerdictVariant(sp.verdict)}
                        size="sm"
                      />
                    </div>
                  ))}
                </div>

                <div className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 space-y-2">
                  <div className="font-bold text-neutral-900 font-display uppercase tracking-wider">
                    RLS Status Summary
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {report.specialInvestigations.migration0012.rlsSummary.map((rls) => (
                      <div
                        key={rls.tableName}
                        className="flex items-center justify-between font-mono text-[11px]"
                      >
                        <span className="truncate">{rls.tableName}</span>
                        <span className="text-neutral-700 shrink-0">
                          {rls.rlsEnabled ? `RLS ON (${rls.policyCount})` : 'RLS OFF'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Risk Matrix */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Risk Severity Matrix ({report.riskMatrix.length})
              </h3>
              <div className="space-y-2.5">
                {report.riskMatrix.map((risk) => (
                  <div
                    key={risk.code}
                    className="p-4 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-1"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <AdminBadge
                        label={risk.severity}
                        variant={getRiskSeverityVariant(risk.severity)}
                        size="sm"
                      />
                      <span className="text-xs font-mono font-semibold text-neutral-900">
                        {risk.code}
                      </span>
                      <span className="text-xs text-neutral-500 font-body">({risk.area})</span>
                    </div>
                    <p className="text-sm text-neutral-900 font-body">{risk.summary}</p>
                    <p className="text-xs text-neutral-600 font-body">
                      Recommendation: {risk.remediation}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommended Recovery Order */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Recommended Recovery Order (Advisory — No Writes Executed)
              </h3>
              <AdminTable
                columns={recoveryColumns}
                data={report.recommendedRecoveryOrder}
                keyExtractor={(step) => String(step.order)}
              />
            </div>

            {/* Capabilities & Limits */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2">
                <h3 className="text-xs font-bold text-emerald-900 font-display uppercase tracking-wider">
                  Automated Read-Only Verification Capabilities
                </h3>
                <ul className="list-disc pl-4 text-xs text-neutral-700 font-body space-y-1">
                  {report.capabilitiesAndLimits.canVerify.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-2">
                <h3 className="text-xs font-bold text-amber-900 font-display uppercase tracking-wider">
                  Manual Review Boundaries
                </h3>
                <ul className="list-disc pl-4 text-xs text-neutral-700 font-body space-y-1">
                  {report.capabilitiesAndLimits.cannotVerifyWithoutManualReview.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
