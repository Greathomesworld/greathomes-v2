'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminStatCard } from '@/src/components/admin/AdminStatCard';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import type {
  AuditedDatabaseSnapshot,
  LiveDatabaseComparisonReport,
} from '@/src/domain/system/migrationCompareService';

interface CompareApiResponse {
  success?: boolean;
  requestId?: string;
  readOnly?: boolean;
  report?: LiveDatabaseComparisonReport;
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium text-xs font-display">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-rose-700 font-medium text-xs font-display">
      <XCircle className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  );
}

function EndpointCard({ snapshot }: { snapshot: AuditedDatabaseSnapshot }) {
  const { identity } = snapshot;
  const connected = snapshot.status === 'VERIFIED_READ_ONLY';

  return (
    <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between border-b border-neutral-100 pb-3 gap-2">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 font-display">{identity.label}</h3>
          <p className="text-xs font-mono text-neutral-500">{identity.envVar}</p>
        </div>
        <AdminBadge
          label={snapshot.status.replace(/_/g, ' ')}
          variant={connected ? 'VERIFIED' : 'REJECTED'}
          size="sm"
        />
      </div>

      {snapshot.error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-body">
          {snapshot.error}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-neutral-500 font-body">Connected Hostname</dt>
          <dd className="font-mono font-medium text-neutral-900 mt-0.5 break-all">
            {identity.connectedHost || identity.configuredHost || 'UNCONFIGURED'}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Base Compute ID</dt>
          <dd className="font-mono font-medium text-neutral-900 mt-0.5">
            {identity.baseComputeId || 'N/A'}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Connection Mode</dt>
          <dd className="font-mono font-medium text-neutral-900 mt-0.5">
            {identity.connectionMode}
            {identity.configuredWasPooler && identity.usedDirectConnection
              ? ' (auto-upgraded from pooler)'
              : ''}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Logical Database</dt>
          <dd className="font-mono font-medium text-neutral-900 mt-0.5">
            {identity.logicalDatabaseName || 'N/A'}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">transaction_read_only</dt>
          <dd className="mt-0.5">
            <StatusPill
              ok={identity.transactionReadOnlyVerified}
              label={
                identity.transactionReadOnlyValue
                  ? identity.transactionReadOnlyValue.toUpperCase()
                  : 'UNVERIFIED'
              }
            />
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Explicit ROLLBACK</dt>
          <dd className="mt-0.5">
            <StatusPill
              ok={identity.rollbackVerified}
              label={identity.rollbackVerified ? 'VERIFIED' : 'NOT RUN'}
            />
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Connected Role</dt>
          <dd className="font-mono text-neutral-800 mt-0.5">{identity.connectedUser || 'N/A'}</dd>
        </div>
        <div>
          <dt className="text-neutral-500 font-body">Ledger Recorded</dt>
          <dd className="font-mono font-medium text-neutral-900 mt-0.5">
            {snapshot.ledger
              ? `${snapshot.ledger.recordedCount} / ${snapshot.ledger.journalCount}`
              : 'UNVERIFIED'}
          </dd>
        </div>
        {identity.postgresVersion && (
          <div className="col-span-2">
            <dt className="text-neutral-500 font-body">PostgreSQL Version</dt>
            <dd className="font-mono text-[11px] text-neutral-700 mt-0.5 break-all">
              {identity.postgresVersion}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

export default function MigrationComparePage() {
  const { authenticated, role, loading: authLoading } = useAdminAuth();
  const isSuperAdmin = authenticated && role === 'SUPER_ADMIN';

  const [report, setReport] = useState<LiveDatabaseComparisonReport | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    requestId?: string;
  } | null>(null);

  const runCompare = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setErrorState(null);
    try {
      const res = await fetch('/api/admin/system/migration-compare', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await res.json().catch(() => null)) as CompareApiResponse | null;
      if (!res.ok || !payload?.report) {
        setReport(null);
        setRequestId(payload?.error?.requestId || payload?.requestId || null);
        setErrorState({
          code: payload?.error?.code || `HTTP_${res.status}`,
          message:
            payload?.error?.message ||
            'Unable to run read-only Preview vs. Production audit.',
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
        message: 'Network error while contacting the read-only comparison audit endpoint.',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void runCompare();
    }
  }, [authLoading, isSuperAdmin, runCompare]);

  const handleCopyJson = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard API may be restricted in some frames
    }
  };

  const handleDownloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `greathomes-live-db-audit-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (!authLoading && !isSuperAdmin) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          title="Live Preview vs. Production Audit"
          description="Strictly read-only side-by-side audit restricted to authenticated SUPER_ADMIN staff."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'System' },
            { label: 'Preview vs Prod Audit' },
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
                Your current role ({role}) cannot run live Preview vs. Production database audits.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <AdminPageHeader
        title="Live Preview vs. Production Audit"
        description="Strictly read-only comparison across PREVIEW_DATABASE_URL (Test_DB) and DATABASE_URL (Production) using direct Neon connections, BEGIN TRANSACTION READ ONLY, SHOW transaction_read_only = ON, and ROLLBACK."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'System' },
          { label: 'Preview vs Prod Audit' },
        ]}
        primaryAction={{
          label: loading ? 'Auditing Both Databases…' : 'Re-Run Read-Only Audit',
          icon: <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />,
          onClick: () => void runCompare(),
          disabled: loading,
        }}
      />

      <div className="px-6 space-y-6">
        {errorState && (
          <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
            <div className="flex items-center gap-2 font-display font-bold text-sm">
              <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>Audit Request Failed ({errorState.code})</span>
            </div>
            <p className="text-sm font-body text-rose-800">{errorState.message}</p>
            {errorState.requestId && (
              <p className="text-xs font-mono text-rose-700">Request ID: {errorState.requestId}</p>
            )}
          </div>
        )}

        {report && (
          <>
            {/* Top Status & Export Bar */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Lock className="h-4 w-4 text-emerald-700" />
                  <span className="text-xs font-bold uppercase tracking-wider font-display text-neutral-900">
                    Strictly Read-Only Live Audit — Zero Credentials Exposed
                  </span>
                  <AdminBadge
                    label={
                      report.comparison.bothConnectedReadOnly
                        ? 'BOTH VERIFIED READ-ONLY'
                        : 'PARTIAL / UNVERIFIED'
                    }
                    variant={report.comparison.bothConnectedReadOnly ? 'VERIFIED' : 'HIGH'}
                    size="sm"
                  />
                </div>
                <p className="text-xs font-mono text-neutral-500">
                  Generated: {report.generatedAt}
                  {requestId ? ` | Request ID: ${requestId}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyJson()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold font-display text-neutral-800 transition-colors"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'Copied JSON' : 'Copy Redacted JSON'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-xs font-semibold font-display text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download JSON
                </button>
              </div>
            </div>

            {report.comparison.sameComputeHostWarning && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-rose-700 shrink-0 mt-0.5" />
                <div className="text-sm font-body">{report.comparison.sameComputeHostWarning}</div>
              </div>
            )}

            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AdminStatCard
                title="Host Isolation"
                value={report.comparison.computeHostsIsolated ? 'ISOLATED' : 'CHECK'}
                subtext="Preview vs Production compute IDs"
                badgeText={report.comparison.computeHostsIsolated ? 'Verified' : 'Warning'}
                badgeVariant={report.comparison.computeHostsIsolated ? 'success' : 'amber'}
                icon={<ShieldCheck className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Preview Ledger"
                value={
                  report.preview.ledger
                    ? `${report.preview.ledger.recordedCount} / ${report.journalCount}`
                    : 'UNVERIFIED'
                }
                subtext={`${report.preview.ledger?.missingTags.length ?? '—'} missing`}
                badgeText={report.preview.identity.connectionMode}
                badgeVariant={report.preview.status === 'VERIFIED_READ_ONLY' ? 'success' : 'amber'}
                icon={<Database className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Production Ledger"
                value={
                  report.production.ledger
                    ? `${report.production.ledger.recordedCount} / ${report.journalCount}`
                    : 'UNVERIFIED'
                }
                subtext={`${report.production.ledger?.missingTags.length ?? '—'} missing`}
                badgeText={report.production.identity.connectionMode}
                badgeVariant={
                  report.production.status === 'VERIFIED_READ_ONLY' ? 'success' : 'amber'
                }
                icon={<Database className="h-4 w-4" />}
              />
              <AdminStatCard
                title="Recovery Steps"
                value={report.comparison.recoveryPlan.length}
                subtext="Zero mutations executed"
                badgeText="0014 HELD"
                badgeVariant="amber"
                icon={<AlertTriangle className="h-4 w-4" />}
              />
            </div>

            {/* Connection Identity Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <EndpointCard snapshot={report.preview} />
              <EndpointCard snapshot={report.production} />
            </div>

            {/* Recommended Recovery Plan */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Recommended Recovery Plan (Read-Only Analysis — Nothing Executed)
              </h3>
              <div className="space-y-2.5">
                {report.comparison.recoveryPlan.map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/70 space-y-1"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-neutral-600">
                        Step {item.step}
                      </span>
                      <AdminBadge
                        label={item.severity}
                        variant={
                          item.severity === 'BLOCKER'
                            ? 'REJECTED'
                            : item.severity === 'ACTION_REQUIRED'
                              ? 'HIGH'
                              : 'PENDING'
                        }
                        size="sm"
                      />
                      <AdminBadge label={item.target} variant="DEFAULT" size="sm" />
                      <span className="text-sm font-semibold text-neutral-900 font-display">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-700 font-body">{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Migration Ledger Side-by-Side */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3 overflow-x-auto">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Migration Ledger Comparison (0000–0014)
              </h3>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 font-display">
                    <th className="py-2 pr-3">Idx</th>
                    <th className="py-2 pr-3">Migration Tag</th>
                    <th className="py-2 pr-3">Preview (Test_DB)</th>
                    <th className="py-2 pr-3">Production</th>
                    <th className="py-2">Parity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {report.comparison.ledgerDiffs.map((row) => (
                    <tr key={row.idx}>
                      <td className="py-2 pr-3 font-mono text-neutral-600">
                        {String(row.idx).padStart(4, '0')}
                      </td>
                      <td className="py-2 pr-3 font-mono text-neutral-900">{row.tag}</td>
                      <td className="py-2 pr-3">
                        <AdminBadge
                          label={row.previewStatus.replace(/_/g, ' ')}
                          variant={row.previewStatus === 'APPLIED_MATCH' ? 'VERIFIED' : 'PENDING'}
                          size="sm"
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <AdminBadge
                          label={row.productionStatus.replace(/_/g, ' ')}
                          variant={
                            row.productionStatus === 'APPLIED_MATCH' ? 'VERIFIED' : 'PENDING'
                          }
                          size="sm"
                        />
                      </td>
                      <td className="py-2">
                        <StatusPill ok={row.matches} label={row.matches ? 'Match' : 'Drift'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Expected Indexes Comparison */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3 overflow-x-auto">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Expected Indexes (0008–0014)
              </h3>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 font-display">
                    <th className="py-2 pr-3">Mig</th>
                    <th className="py-2 pr-3">Index Name</th>
                    <th className="py-2 pr-3">Preview</th>
                    <th className="py-2 pr-3">Production</th>
                    <th className="py-2">Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {report.comparison.expectedIndexDiffs.map((row) => (
                    <tr key={row.indexName}>
                      <td className="py-2 pr-3 font-mono text-neutral-600">{row.migrationTag}</td>
                      <td className="py-2 pr-3 font-mono text-neutral-900">{row.indexName}</td>
                      <td className="py-2 pr-3 font-mono">
                        {row.previewPresent
                          ? `PRESENT (${row.previewValid ? 'valid' : 'INVALID'})`
                          : 'MISSING'}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {row.productionPresent
                          ? `PRESENT (${row.productionValid ? 'valid' : 'INVALID'})`
                          : 'MISSING'}
                      </td>
                      <td className="py-2">
                        <StatusPill ok={row.matches} label={row.matches ? 'Same' : 'Diff'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Triggers, Functions & Foreign Keys */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3 overflow-x-auto">
                <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                  Immutability Triggers & Functions (0012)
                </h3>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500 font-display">
                      <th className="py-2 pr-2">Object</th>
                      <th className="py-2 pr-2">Preview</th>
                      <th className="py-2">Production</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {report.comparison.functionDiffs.map((fn) => (
                      <tr key={fn.functionName}>
                        <td className="py-2 pr-2 font-mono text-neutral-900">
                          fn:{fn.functionName}()
                        </td>
                        <td className="py-2 pr-2 font-mono">
                          {fn.previewPresent ? 'PRESENT' : 'MISSING'}
                        </td>
                        <td className="py-2 font-mono">
                          {fn.productionPresent ? 'PRESENT' : 'MISSING'}
                        </td>
                      </tr>
                    ))}
                    {report.comparison.triggerDiffs.map((trg) => (
                      <tr key={trg.key}>
                        <td className="py-2 pr-2 font-mono text-neutral-900">{trg.key}</td>
                        <td className="py-2 pr-2 font-mono">{trg.previewState}</td>
                        <td className="py-2 font-mono">{trg.productionState}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3 overflow-x-auto">
                <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                  Critical Foreign Key ON DELETE Rules
                </h3>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500 font-display">
                      <th className="py-2 pr-2">Table.Column</th>
                      <th className="py-2 pr-2">Preview</th>
                      <th className="py-2">Production</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {report.comparison.foreignKeyDeleteRuleDiffs.map((fk) => (
                      <tr key={`${fk.tableName}.${fk.columns}`}>
                        <td className="py-2 pr-2 font-mono text-neutral-900">
                          {fk.tableName}.{fk.columns}
                        </td>
                        <td className="py-2 pr-2 font-mono">{fk.previewRule}</td>
                        <td className="py-2 font-mono">{fk.productionRule}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Data Integrity Counts Comparison */}
            <div className="bg-white border border-neutral-200/80 rounded-xl p-5 shadow-xs space-y-3 overflow-x-auto">
              <h3 className="text-sm font-bold text-neutral-900 font-display uppercase tracking-wider">
                Data-Integrity & Phase 3 (0014) Counts Comparison
              </h3>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 font-display">
                    <th className="py-2 pr-3">Metric</th>
                    <th className="py-2 pr-3">Preview (Test_DB)</th>
                    <th className="py-2">Production</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {report.comparison.dataIntegrityComparison.map((row) => (
                    <tr key={row.metric}>
                      <td className="py-2 pr-3 font-body text-neutral-800">{row.metric}</td>
                      <td className="py-2 pr-3 font-mono font-medium text-neutral-900">
                        {row.previewValue === null ? 'UNVERIFIED' : String(row.previewValue)}
                      </td>
                      <td className="py-2 font-mono font-medium text-neutral-900">
                        {row.productionValue === null ? 'UNVERIFIED' : String(row.productionValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
