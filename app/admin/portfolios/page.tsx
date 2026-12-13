'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  FileEdit,
  CheckCircle2,
  Share2,
  Users,
  Plus,
  Eye,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminStatCard } from '@/src/components/admin/AdminStatCard';
import { AdminSearch } from '@/src/components/admin/AdminSearch';
import { AdminFilterBar, type FilterOption } from '@/src/components/admin/AdminFilterBar';
import { AdminTable, type ColumnDef } from '@/src/components/admin/AdminTable';
import { AdminPagination } from '@/src/components/admin/AdminPagination';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { PortfolioAccessGuard } from '@/src/components/admin/portfolios/PortfolioAccessGuard';
import { PortfolioWorkspaceNav } from '@/src/components/admin/portfolios/PortfolioWorkspaceNav';
import {
  PORTFOLIO_CAPABLE_ROLES,
  formatPortfolioDate,
} from '@/src/components/admin/portfolios/portfolioFormatters';
import type {
  PortfolioClientDto,
  PortfolioMetricsDto,
  PortfolioSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

interface StaffOption {
  id: string;
  name: string;
  role: string;
  enabled: boolean;
}

type ConfirmAction =
  | { type: 'archive'; portfolio: PortfolioSummaryDto }
  | { type: 'restore'; portfolio: PortfolioSummaryDto }
  | { type: 'delete'; portfolio: PortfolioSummaryDto }
  | null;

async function fetchWithTimeout(
  url: string,
  endpointName: string,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => controller.abort('timeout'), 10000);
  const startTime = performance.now();
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const durationMs = Math.round(performance.now() - startTime);
    console.log(`[PortfolioDashboard Diagnostic] endpoint=${endpointName} status=${res.status} duration=${durationMs}ms`);
    return res;
  } catch (err: any) {
    const durationMs = Math.round(performance.now() - startTime);
    if (externalSignal?.aborted) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      console.warn(`[PortfolioDashboard Diagnostic] endpoint=${endpointName} timed out after 10000ms`);
      throw new Error('Request timed out after 10 seconds.');
    }
    console.error(`[PortfolioDashboard Diagnostic] endpoint=${endpointName} failed duration=${durationMs}ms:`, err?.message);
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export default function PortfolioDashboardPage() {
  const { loading: authLoading, authenticated, hasCapability } = useAdminAuth();
  const canRead = hasCapability('portfolio.read');
  const canCreate = hasCapability('portfolio.create');
  const canUpdate = hasCapability('portfolio.update');
  const canDelete = hasCapability('portfolio.delete');
  const canManageAll = hasCapability('portfolio.manageAll');

  const [metrics, setMetrics] = useState<PortfolioMetricsDto | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const [portfolios, setPortfolios] = useState<PortfolioSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [clientId, setClientId] = useState('ALL');
  const [assignedStaffId, setAssignedStaffId] = useState('ALL');

  const [clientOptions, setClientOptions] = useState<PortfolioClientDto[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [staffError, setStaffError] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const metricsAbortRef = useRef<AbortController | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const prevSearchRef = useRef('');
  const hasMountedFetchRef = useRef(false);

  const loadMetrics = useCallback(async () => {
    if (metricsAbortRef.current) {
      metricsAbortRef.current.abort();
    }
    const controller = new AbortController();
    metricsAbortRef.current = controller;

    setMetricsLoading(true);
    setMetricsError(null);
    try {
      const metricsParams = new URLSearchParams();
      if (canManageAll && assignedStaffId !== 'ALL') {
        metricsParams.set('assignedStaffId', assignedStaffId);
      }
      const queryStr = metricsParams.toString() ? `?${metricsParams.toString()}` : '';
      const res = await fetchWithTimeout(`/api/admin/portfolios/metrics${queryStr}`, 'metrics', controller.signal);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || `Failed to load metrics (HTTP ${res.status})`);
      }
      if (controller.signal.aborted) return;
      if (json?.data) {
        setMetrics(json.data as PortfolioMetricsDto);
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setMetricsError(err?.message || 'Unable to load metrics.');
    } finally {
      if (!controller.signal.aborted) {
        setMetricsLoading(false);
      }
    }
  }, [canManageAll, assignedStaffId]);

  const loadPortfolios = useCallback(async () => {
    if (listAbortRef.current) {
      listAbortRef.current.abort();
    }
    const controller = new AbortController();
    listAbortRef.current = controller;

    setListLoading(true);
    setListError(null);
    try {
      const listParams = new URLSearchParams({
        page: String(page),
        limit: '15',
      });
      if (search.trim()) listParams.set('search', search.trim());
      if (status !== 'ALL') listParams.set('status', status);
      if (clientId !== 'ALL') listParams.set('clientId', clientId);
      if (canManageAll && assignedStaffId !== 'ALL') {
        listParams.set('assignedStaffId', assignedStaffId);
      }

      const res = await fetchWithTimeout(`/api/admin/portfolios?${listParams.toString()}`, 'portfolios-list', controller.signal);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || `Failed to load property portfolios (HTTP ${res.status})`);
      }
      if (controller.signal.aborted) return;
      setPortfolios(Array.isArray(json?.data) ? json.data : []);
      setTotal(typeof json?.total === 'number' ? json.total : 0);
      setTotalPages(typeof json?.totalPages === 'number' ? json.totalPages : 1);
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setListError(err?.message || 'Unable to load portfolios.');
    } finally {
      if (!controller.signal.aborted) {
        setListLoading(false);
      }
    }
  }, [page, search, status, clientId, assignedStaffId, canManageAll]);

  useEffect(() => {
    if (authLoading || !authenticated || !canRead) return;
    void loadMetrics();
    return () => {
      if (metricsAbortRef.current) metricsAbortRef.current.abort();
    };
  }, [authLoading, authenticated, canRead, loadMetrics]);

  useEffect(() => {
    if (authLoading || !authenticated || !canRead) return;

    const searchChanged = prevSearchRef.current !== search;
    prevSearchRef.current = search;

    if (!hasMountedFetchRef.current || !searchChanged) {
      hasMountedFetchRef.current = true;
      void loadPortfolios();
      return () => {
        if (listAbortRef.current) listAbortRef.current.abort();
      };
    }

    const timer = setTimeout(() => {
      void loadPortfolios();
    }, 180);
    return () => {
      clearTimeout(timer);
      if (listAbortRef.current) listAbortRef.current.abort();
    };
  }, [authLoading, authenticated, canRead, search, loadPortfolios]);

  useEffect(() => {
    if (authLoading || !authenticated || !canRead) return;
    const controller = new AbortController();

    const fetchClients = async () => {
      try {
        const res = await fetchWithTimeout('/api/admin/portfolios/clients?limit=100', 'clients-dropdown', controller.signal);
        const json = await res.json().catch(() => null);
        if (!controller.signal.aborted && res.ok && Array.isArray(json?.data)) {
          setClientOptions(json.data);
          setClientsError(null);
        } else if (!controller.signal.aborted) {
          setClientsError(json?.error || 'Failed to load client filter options.');
        }
      } catch (err: any) {
        if (!controller.signal.aborted) {
          setClientsError(err?.message || 'Unable to load client options.');
        }
      }
    };
    void fetchClients();

    if (canManageAll) {
      const fetchStaff = async () => {
        try {
          const res = await fetchWithTimeout('/api/admin/staff', 'staff-dropdown', controller.signal);
          const json = await res.json().catch(() => null);
          if (!controller.signal.aborted && res.ok && Array.isArray(json?.data)) {
            setStaffOptions(
              (json.data as StaffOption[]).filter(
                (s) => s.enabled !== false && PORTFOLIO_CAPABLE_ROLES.has(s.role)
              )
            );
            setStaffError(null);
          } else if (!controller.signal.aborted) {
            setStaffError(json?.error || 'Failed to load executive staff filter options.');
          }
        } catch (err: any) {
          if (!controller.signal.aborted) {
            setStaffError(err?.message || 'Unable to load executive staff options.');
          }
        }
      };
      void fetchStaff();
    }

    return () => {
      controller.abort('unmount');
    };
  }, [authLoading, authenticated, canRead, canManageAll]);

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const pf = confirmAction.portfolio;
      if (confirmAction.type === 'delete') {
        const res = await fetchWithTimeout(`/api/admin/portfolios/${encodeURIComponent(pf.id)}`, 'delete-portfolio');
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to delete draft portfolio');
        }
      } else {
        const nextStatus =
          confirmAction.type === 'archive'
            ? 'ARCHIVED'
            : pf.latestVersionNumber > 0
            ? 'READY'
            : 'DRAFT';
        const res = await fetch(`/api/admin/portfolios/${encodeURIComponent(pf.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({ status: nextStatus }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to update portfolio status');
        }
      }
      setConfirmAction(null);
      void loadMetrics();
      void loadPortfolios();
    } catch (err: any) {
      setActionError(err?.message || 'Unable to complete action.');
    } finally {
      setActionLoading(false);
    }
  };

  const filterOptions: FilterOption[] = [
    {
      key: 'status',
      label: 'Status',
      value: status,
      onChange: (val) => {
        setStatus(val);
        setPage(1);
      },
      options: [
        { label: 'All Statuses', value: 'ALL' },
        { label: 'Draft', value: 'DRAFT' },
        { label: 'Ready', value: 'READY' },
        { label: 'Shared', value: 'SHARED' },
        { label: 'Archived', value: 'ARCHIVED' },
      ],
    },
    {
      key: 'clientId',
      label: 'Client',
      value: clientId,
      onChange: (val) => {
        setClientId(val);
        setPage(1);
      },
      options: [
        { label: clientsError ? 'Clients Unavailable' : 'All Clients', value: 'ALL' },
        ...clientOptions.map((c) => ({ label: c.fullName, value: c.id })),
      ],
    },
    ...(canManageAll
      ? [
          {
            key: 'assignedStaffId',
            label: 'Executive',
            value: assignedStaffId,
            onChange: (val: string) => {
              setAssignedStaffId(val);
              setPage(1);
            },
            options: [
              { label: staffError ? 'Executives Unavailable' : 'All Executives', value: 'ALL' },
              ...staffOptions.map((s) => ({ label: s.name, value: s.id })),
            ],
          },
        ]
      : []),
  ];

  const canDeleteDraft = (p: PortfolioSummaryDto) =>
    canDelete && p.status === 'DRAFT' && p.latestVersionNumber === 0;

  const columns: ColumnDef<PortfolioSummaryDto>[] = [
    {
      header: 'Portfolio',
      cell: (p) => (
        <div className="min-w-0">
          <div className="text-[11px] font-mono text-neutral-500">{p.portfolioCode}</div>
          <Link
            href={`/admin/portfolios/${encodeURIComponent(p.id)}`}
            className="text-sm font-display font-semibold text-neutral-900 hover:text-[#E85D3F] truncate block max-w-[240px]"
          >
            {p.title}
          </Link>
        </div>
      ),
    },
    {
      header: 'Client',
      cell: (p) => (
        <span className="text-sm font-body text-neutral-800 truncate block max-w-[160px]">
          {p.clientName || '—'}
        </span>
      ),
    },
    {
      header: 'Advisor',
      cell: (p) => (
        <span className="text-xs font-body text-neutral-700">
          {p.assignedStaffName || p.ownerStaffName || '—'}
        </span>
      ),
    },
    {
      header: 'Status',
      cell: (p) => <AdminBadge variant={p.status} size="sm" />,
    },
    {
      header: 'Properties & Version',
      cell: (p) => (
        <div className="text-xs font-mono tabular-nums text-neutral-700">
          <span>{p.itemCount} / 12</span>
          <span className="mx-1.5 text-neutral-300">·</span>
          <span>{p.latestVersionNumber > 0 ? `v${p.latestVersionNumber}` : 'No versions'}</span>
        </div>
      ),
    },
    {
      header: 'Updated',
      cell: (p) => (
        <span className="text-xs font-body text-neutral-500 tabular-nums">
          {formatPortfolioDate(p.updatedAt)}
        </span>
      ),
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (p) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Link
            href={`/admin/portfolios/${encodeURIComponent(p.id)}`}
            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
          >
            <Eye className="w-3.5 h-3.5" />
            View
          </Link>
          {canUpdate && p.status !== 'ARCHIVED' && (
            <Link
              href={`/admin/portfolios/${encodeURIComponent(p.id)}#edit`}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </Link>
          )}
          {canUpdate && p.status !== 'ARCHIVED' && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'archive', portfolio: p })}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
            >
              <Archive className="w-3.5 h-3.5" />
              Archive
            </button>
          )}
          {canUpdate && p.status === 'ARCHIVED' && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'restore', portfolio: p })}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore
            </button>
          )}
          {canDeleteDraft(p) && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'delete', portfolio: p })}
              aria-label={`Delete draft ${p.portfolioCode}`}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PortfolioAccessGuard>
      <div className="pb-16">
        <AdminPageHeader
          title="Property Portfolios"
          description="Internal workspace for managing client requirements, advisory portfolio drafts, and immutable version snapshots."
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Property Portfolios' },
          ]}
          primaryAction={
            canCreate
              ? {
                  label: 'Create Portfolio',
                  href: '/admin/portfolios/new',
                  icon: <Plus className="w-4 h-4" />,
                }
              : undefined
          }
          secondaryActions={[
            {
              label: 'Clients',
              href: '/admin/portfolios/clients',
              icon: <Users className="w-4 h-4" />,
            },
          ]}
        />

        <PortfolioWorkspaceNav
          activeSection="overview"
          counts={{
            overview: metrics?.totalPortfolios,
            clients: metrics?.activeClientCount,
          }}
          isFetching={metricsLoading || listLoading}
        />

        <div className="px-4 sm:px-6 pt-6 space-y-6">
          {/* KPI Strip with Independent Error / Loading State */}
          {metricsError ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-xs font-body text-amber-900">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Could not load portfolio metrics: {metricsError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadMetrics()}
                className="inline-flex items-center gap-1 px-3 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 font-display font-semibold rounded-lg transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Metrics
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
              <AdminStatCard
                title="Total Portfolios"
                value={metricsLoading ? '—' : (metrics?.totalPortfolios ?? 0)}
                subtext={metricsLoading ? 'Loading...' : `${metrics?.archivedCount ?? 0} archived`}
                icon={<Briefcase className="w-4 h-4" />}
              />
              <AdminStatCard
                title="Draft"
                value={metricsLoading ? '—' : (metrics?.draftCount ?? 0)}
                badgeText="Editing"
                badgeVariant="amber"
                icon={<FileEdit className="w-4 h-4" />}
              />
              <AdminStatCard
                title="Ready"
                value={metricsLoading ? '—' : (metrics?.readyCount ?? 0)}
                badgeText="Prepared"
                badgeVariant="success"
                icon={<CheckCircle2 className="w-4 h-4" />}
              />
              <AdminStatCard
                title="Shared"
                value={metricsLoading ? '—' : (metrics?.sharedCount ?? 0)}
                subtext={metricsLoading ? 'Loading...' : `${metrics?.sharingEventCount ?? 0} sharing events`}
                icon={<Share2 className="w-4 h-4" />}
              />
              <AdminStatCard
                title="Active Clients"
                value={metricsLoading ? '—' : (metrics?.activeClientCount ?? 0)}
                subtext={metricsLoading ? 'Loading...' : `${metrics?.versionCount ?? 0} prepared versions`}
                icon={<Users className="w-4 h-4" />}
              />
            </div>
          )}

          {actionError && (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
              {actionError}
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <AdminSearch
              placeholder="Search code, portfolio title, or subtitle..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
            <AdminFilterBar
              filters={filterOptions}
              onReset={() => {
                setStatus('ALL');
                setClientId('ALL');
                setAssignedStaffId('ALL');
                setSearch('');
                setPage(1);
              }}
            />
          </div>

          {listError && (
            <AdminErrorState
              title="Failed to Load Property Portfolios"
              error={listError}
              onRetry={() => void loadPortfolios()}
            />
          )}

          {/* Desktop Table */}
          <div className="hidden md:block">
            <AdminTable
              columns={columns}
              data={portfolios}
              keyExtractor={(p) => p.id}
              isLoading={listLoading}
              emptyMessage="No property portfolios match your filters."
            />
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden space-y-3">
            {listLoading ? (
              [1, 2, 3].map((i) => (
                <div key={i} className="h-36 bg-white border border-neutral-200 rounded-xl animate-pulse" />
              ))
            ) : portfolios.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-xl p-8 text-center text-sm font-body text-neutral-500">
                No property portfolios match your filters.
              </div>
            ) : (
              portfolios.map((p) => (
                <div
                  key={p.id}
                  className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-neutral-500">
                        {p.portfolioCode}
                      </div>
                      <Link
                        href={`/admin/portfolios/${encodeURIComponent(p.id)}`}
                        className="text-sm font-display font-bold text-neutral-900 block truncate"
                      >
                        {p.title}
                      </Link>
                      <div className="text-xs font-body text-neutral-600 mt-0.5 truncate">
                        {p.clientName || 'Client'} · {p.assignedStaffName || p.ownerStaffName || '—'}
                      </div>
                    </div>
                    <AdminBadge variant={p.status} size="sm" />
                  </div>

                  <div className="text-xs font-mono tabular-nums text-neutral-600 flex flex-wrap items-center gap-2">
                    <span>{p.itemCount} / 12 properties</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {p.latestVersionNumber > 0 ? `v${p.latestVersionNumber}` : 'No versions'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-body">{formatPortfolioDate(p.updatedAt)}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                    <Link
                      href={`/admin/portfolios/${encodeURIComponent(p.id)}`}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View
                    </Link>
                    {canUpdate && p.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'archive', portfolio: p })}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archive
                      </button>
                    )}
                    {canUpdate && p.status === 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'restore', portfolio: p })}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore
                      </button>
                    )}
                    {canDeleteDraft(p) && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'delete', portfolio: p })}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-display font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <AdminPagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={15}
            onPageChange={setPage}
          />
        </div>
      </div>

      <AdminConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'delete'
            ? 'Delete Draft Portfolio'
            : confirmAction?.type === 'archive'
            ? 'Archive Portfolio'
            : 'Restore Portfolio'
        }
        message={
          confirmAction?.type === 'delete'
            ? `Permanently delete draft portfolio ${confirmAction.portfolio.portfolioCode} ("${confirmAction.portfolio.title}")? This action cannot be undone.`
            : confirmAction?.type === 'archive'
            ? `Archive portfolio ${confirmAction.portfolio.portfolioCode}? You can restore it later from the Archived filter.`
            : `Restore portfolio ${confirmAction?.portfolio.portfolioCode} back to active status?`
        }
        confirmLabel={
          confirmAction?.type === 'delete'
            ? 'Delete Draft'
            : confirmAction?.type === 'archive'
            ? 'Archive Portfolio'
            : 'Restore Portfolio'
        }
        isDestructive={confirmAction?.type === 'delete'}
        isLoading={actionLoading}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmAction}
      />
    </PortfolioAccessGuard>
  );
}
