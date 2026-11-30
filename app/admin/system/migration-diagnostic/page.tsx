'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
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
import type {
  DiagnosticLedgerRow,
  DiagnosticReconciliationItem,
  DiagnosticRiskItem,
  MigrationDiagnosticReport,
} from '@/src/domain/system/migrationDiagnosticService';

interface DiagnosticApiResponse {
  success?: boolean;
  requestId?: string;
  readOnly?: boolean;
  report?: MigrationDiagnosticReport;
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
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

function getLedgerStatusVariant(status: DiagnosticLedgerRow['status']): string {
  switch (status) {
    case 'APPLIED_MATCH':
      return 'VERIFIED';
    case 'HASH_MISMATCH':
    case 'OUT_OF_ORDER':
      return 'REJECTED';
    case 'MISSING_FROM_LEDGER':
    default:
      return 'PENDING';
  }
}

function getReconciliationVariant(verdict: DiagnosticReconciliationItem['verdict']): string {
  switch (verdict) {
    case 'MATCHED':
      return 'VERIFIED';
    case 'CONFLICT':
      return 'REJECTED';
    case 'PARTIAL':
      return 'HIGH';
    case 'MISSING':
    default:
      return 'PENDING';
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

export default function MigrationDiagnosticPage() {
  const { authenticated, role, loading: authLoading } = useAdminAuth();
  const isSuperAdmin = authenticated && role === 'SUPER_ADMIN';

  const [report, setReport] = useState<MigrationDiagnosticReport | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<{ code: string; message: string; requestId?: string } | null>(null);

  const runDiagnostic = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setErrorState(null);
    try {
      const res = await fetch('/api/admin/system/migration-diagnostic', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await res.json().catch(() => null)) as DiagnosticApiResponse | null;
      if (!res.ok || !payload?.report) {
        setReport(null);
        setRequestId(payload?.error?.requestId || payload?.requestId || null);
        setErrorState({
          code: payload?.error?.code || `HTTP_${res.status}`,
          message:
            payload?.error?.message ||
            'Unable to execute read-only Preview migration diagnostic.',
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
        message: 'Network error while contacting the read-only migration diagnostic API.',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void runDiagnostic();
    }
  }, [authLoading, isSuperAdmin, runDiagnostic]);

  if (!authLoading && !isSuperAdmin) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          title="Live Preview Migration Diagnostic"
          description="Strictly restricted to SUPER_ADMIN staff inside an isolated AI Studio Preview runtime."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'System' },
            { label: 'Migration Diagnostic' },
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
                Your current role ({role}) does not permit executing system migration diagnostics.
                Only authenticated SUPER_ADMIN operators may run read-only database inspections.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const ledgerColumns: ColumnDef<DiagnosticLedgerRow>[] = [
    {
      header: 'Idx',
      cell: (row) => (
        <span className="font-mono text-xs text-neutral-600">
          {String(row.idx).padStart(4, '0')}
        </span>
      ),
    },
    {
      header: 'Migration Tag',
      cell: (row) => (
        <span className="font-mono text-xs font-medium text-neutral-900">{row.migration}</span>
      ),
    },
    {
      header: 'Journal Timestamp',
      cell: (row) => <span className="font-mono text-xs text-neutral-600">{row.when}</span>,
    },
    {
      header: 'Ledger Status',
      cell: (row) => (
        <AdminBadge
          label={row.status.replace(/_/g, ' ')}
          variant={getLedgerStatusVariant(row.status)}
          size="sm"
        />
      ),
    },
    {
      header: 'Expected SHA-256',
      cell: (row) => (
        <span className="font-mono text-[11px] text-neutral-600" title={row.expectedHash}>
          {row.expectedHash.slice(0, 16)}…
        </span>
      ),
    },
    {
      header: 'Recorded SHA-256',
      cell: (row) => (
        <span
          className="font-mono text-[11px] text-neutral-600"
          title={row.actualHash || 'Missing from ledger'}
        >
          {row.actualHash ? `${row.actualHash.slice(0, 16)}…` : '—'}
        </span>
      ),
    },
  ];

  const reconciliationColumns: ColumnDef<DiagnosticReconciliationItem>[] = [
    {
      header: 'Migration',
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-mono text-xs font-semibold text-neutral-900">
            {row.migration}
          </span>
          <span className="text-[11px] text-neutral-500 font-body">
            Ledger: {row.inLedger ? 'Recorded' : 'Missing'}
          </span>
        </div>
      ),
    },
    {
      header: 'Verdict',
      cell: (row) => (
        <AdminBadge
          label={row.verdict}
          variant={getReconciliationVariant(row.verdict)}
          size="sm"
        />
      ),
    },
    {
      header: 'Objects (Live / Expected)',
      cell: (row) => (
        <span className="text-xs font-display font-medium text-neutral-800">
          {row.liveObjects.length} / {row.expectedObjects.length}
        </span>
      ),
    },
    {
      header: 'Missing Objects',
      cell: (row) =>
        row.missingObjects.length === 0 ? (
          <span className="text-xs text-emerald-700 font-body">None</span>
        ) : (
          <span className="text-xs text-amber-800 font-mono whitespace-normal block max-w-xs">
            {row.missingObjects.join(', ')}
          </span>
        ),
    },
    {
      header: 'Conflicts',
      cell: (row) =>
        row.conflicts.length === 0 ? (
          <span className="text-xs text-emerald-700 font-body">None</span>
        ) : (
          <span className="text-xs text-rose-700 font-body whitespace-normal block max-w-sm">
            {row.conflicts.join(' ')}
          </span>
        ),
    },
  ];

  const verdictBannerStyle =
    report?.verdict === 'READY_FOR_MIGRATION_PLAN'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
      : report?.verdict === 'READY_WITH_BLOCKERS'
        ? 'bg-amber-50 border-amber-200 text-amber-950'
        : 'bg-rose-50 border-rose-200 text-rose-950';

  return (
    <div className="space-y-6 pb-12">
      <AdminPageHeader
        title="Live Preview Migration Diagnostic"
        description="Authenticated, strictly read-only Neon Preview (test_DB) catalog and ledger reconciliation report. Executes inside BEGIN TRANSACTION READ ONLY with explicit ROLLBACK."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'System' },
          { label: 'Migration Diagnostic' },
        ]}
        primaryAction={{
          label: loading ? 'Running Read-Only Inspection…' : 'Refresh Diagnostic',
          icon: <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />,
          onClick: () => void runDiagnostic(),
          disabled: loading,
        }}
      />

      <div className="px-6 space-y-6">
        {errorState && (
          <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>Diagnostic Blocked / Failed ({errorState.code})</span>
            </div>
            <p className="text-sm font-body text-rose-800">{errorState.message}</p>
            {errorState.requestId && (
              <p className="text-xs font-mono text-rose-700">Request ID: {errorState.requestId}</p>
            )}
          </div>
        )}

        {report && (
          <>
            {/* Final Verdict & Evidence Banner */}
            <div className={`rounded-xl border p-5 space-y-3 ${verdictBannerStyle}`}>
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Database className="h-5 w-5 shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider font-display">
                      Final Diagnostic Verdict
                    </span>
                  </div>
                  <h2 className="text-xl font-bold font-display">
                    {report.verdict.replace(/_/g, ' ')}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge label="SOURCE VERIFIED" variant="VERIFIED" size="sm" />
                  <AdminBadge label="OFFLINE VERIFIED" variant="VERIFIED" size="sm" />
                  <AdminBadge label="LIVE DATABASE VERIFIED" variant="SUPER_ADMIN" size="sm" />
                </div>
              </div>
              <div className="text-xs font-mono opacity-85 flex flex-wrap gap-x-6 gap-y-1">
                <span>Target: {report.summary.target}</span>
                <span>Verification: {report.summary.targetVerification}</span>
                <span>Transaction Mode: {report.summary.databaseConnectionStatus}</span>
                <span>Isolation: {report.summary.productionIsolation}</span>
                {requestId && <span>Request ID: {requestId}</span>}
              </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AdminStatCard
                title="Migration Ledger"
                value={`${report.migrationLedger.recordedCount} / ${report.migrationLedger.journalCount}`}
                subtext={`${report.migrationLedger.missingMigrations.length} pending in ledger`}
                badgeText={
                  report.migrationLedger.hashMismatches.length === 0 ? 'Hashes Clean' : 'Hash Drift'
                }
                badgeVariant={
                  report.migrationLedger.hashMismatches.length === 0 ? 'success' : 'amber'
                }
                icon={<Database className="h-4 w-4" />}
              />
              <AdminStatCard
                title="0013 Perf Index"
                value={report.migration0013IndexDetail.exists ? 'PRESENT' : 'MISSING'}
                subtext="idx_property_submissions_customer_status_updated"
                badgeText={
                  report.migration0013IndexDetail.exactSortDirectionMatch
                    ? 'ASC / ASC / DESC'
                    : 'Not Applied'
                }
                badgeVariant={
                  report.migration0013IndexDetail.exactSortDirectionMatch ? 'success' : 'amber'
                }
                icon={<ShieldCheck className="h-4 w-4" />}
              />
              <AdminStatCard
                title="0014 BHK Integrity"
                value={report.dataIntegrity.invalidBhk}
                subtext={`${report.dataIntegrity.totalConfigurations} configs (${report.dataIntegrity.nullBhk} intentional NULL)`}
                badgeText={report.dataIntegrity.invalidBhk === 0 ? '0 Invalid' : 'Blocked'}
                badgeVariant={report.dataIntegrity.invalidBhk === 0 ? 'success' : 'amber'}
                icon={<CheckCircle2 className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Risk Findings"
                value={report.riskMatrix.length}
                subtext={`${report.riskMatrix.filter((r) => r.severity === 'CRITICAL').length} critical, ${report.riskMatrix.filter((r) => r.severity === 'HIGH').length} high`}
                badgeText={report.verdict}
                badgeVariant={
                  report.verdict === 'READY_FOR_MIGRATION_PLAN' ? 'success' : 'amber'
                }
                icon={<AlertTriangle className="h-4 w-4" />}
              />
            </div>

            {/* Target Identity & Security Audit */}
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
                    Security & Read-Only Transaction Audit
                  </h3>
                  <Lock className="h-4 w-4 text-emerald-700" />
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">Staff Auth</span>
                    {formatBooleanCheck(report.securityAudit.authenticationVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">SUPER_ADMIN Gate</span>
                    {formatBooleanCheck(report.securityAudit.superAdminVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      BEGIN TRANSACTION READ ONLY
                    </span>
                    {formatBooleanCheck(report.securityAudit.readOnlyTransactionVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      Explicit ROLLBACK
                    </span>
                    {formatBooleanCheck(report.securityAudit.rollbackVerified)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      Production Rejected
                    </span>
                    {formatBooleanCheck(report.securityAudit.productionRejected)}
                  </div>
                  <div className="bg-neutral-50 rounded-lg p-3 border border-neutral-200/70">
                    <span className="text-neutral-500 block mb-1 font-body">
                      DATABASE_URL Fallback
                    </span>
                    {formatBooleanCheck(
                      report.targetIdentity.guards.fallbackToDatabaseUrlDisabled,
                      'Disabled',
                      'Enabled'
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Risk Matrix */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Risk Matrix ({report.riskMatrix.length})
              </h3>
              <div className="space-y-3">
                {report.riskMatrix.map((risk) => (
                  <div
                    key={risk.code}
                    className="p-4 rounded-xl border border-neutral-200 bg-neutral-50/70 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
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
                        Remediation: {risk.remediation}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Migration 0008-0014 Reconciliation */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Migrations 0008–0014 Schema & Object Reconciliation
              </h3>
              <AdminTable
                columns={reconciliationColumns}
                data={report.reconciliation}
                keyExtractor={(item) => String(item.idx)}
              />
            </div>

            {/* Migration 0013 Index Inspection & Ascon Advika Exception */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                  Migration 0013 Index Inspection
                </h3>
                <p className="text-xs font-mono text-neutral-700">
                  {report.migration0013IndexDetail.indexName}
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    Exists: <strong>{report.migration0013IndexDetail.exists ? 'YES' : 'NO'}</strong>
                  </div>
                  <div>
                    Valid / Ready:{' '}
                    <strong>
                      {report.migration0013IndexDetail.isValid &&
                      report.migration0013IndexDetail.isReady
                        ? 'YES'
                        : 'NO'}
                    </strong>
                  </div>
                  <div>
                    Order Match:{' '}
                    <strong>
                      {report.migration0013IndexDetail.exactColumnOrderMatch ? 'YES' : 'NO'}
                    </strong>
                  </div>
                  <div>
                    ASC/ASC/DESC:{' '}
                    <strong>
                      {report.migration0013IndexDetail.exactSortDirectionMatch ? 'YES' : 'NO'}
                    </strong>
                  </div>
                </div>
                {report.migration0013IndexDetail.definition && (
                  <pre className="text-[11px] font-mono bg-neutral-50 border border-neutral-200 rounded-lg p-3 overflow-x-auto">
                    {report.migration0013IndexDetail.definition}
                  </pre>
                )}
              </div>

              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                  Phase 3 BHK Integrity & Ascon Advika Exception
                </h3>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    Total: <strong>{report.dataIntegrity.totalConfigurations}</strong>
                  </div>
                  <div>
                    Integer: <strong>{report.dataIntegrity.integerBhk}</strong>
                  </div>
                  <div>
                    Fractional: <strong>{report.dataIntegrity.fractionalBhk}</strong>
                  </div>
                  <div>
                    NULL: <strong>{report.dataIntegrity.nullBhk}</strong>
                  </div>
                  <div>
                    Negative: <strong>{report.dataIntegrity.negativeBhk}</strong>
                  </div>
                  <div>
                    Zero: <strong>{report.dataIntegrity.zeroBhk}</strong>
                  </div>
                </div>
                {report.dataIntegrity.exceptionRecords.map((ex) => (
                  <div
                    key={ex.configurationId}
                    className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs space-y-1"
                  >
                    <div className="font-semibold text-neutral-900 font-display">
                      {ex.projectName} — {ex.configurationName}
                    </div>
                    <div className="font-mono text-[11px] text-neutral-600">
                      Project ID: {ex.projectId} | Config ID: {ex.configurationId}
                    </div>
                    <div className="flex items-center gap-3 pt-1">
                      <span>
                        bedroom_count:{' '}
                        <strong>{ex.bedroomCount === null ? 'NULL' : ex.bedroomCount}</strong>
                      </span>
                      <AdminBadge
                        label={ex.preservedAsNull ? 'NULL RETAINED' : 'MODIFIED'}
                        variant={ex.preservedAsNull ? 'APPROVED' : 'REJECTED'}
                        size="sm"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Full Migration Ledger */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Full Drizzle Migration Ledger (0000–0014)
              </h3>
              <AdminTable
                columns={ledgerColumns}
                data={report.migrationLedger.rows}
                keyExtractor={(row) => String(row.idx)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
