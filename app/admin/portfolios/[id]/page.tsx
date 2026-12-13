'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Archive,
  RotateCcw,
  Trash2,
  Edit3,
  Eye,
  Clock,
  Briefcase,
  User,
  Award,
  FileText,
  History,
} from 'lucide-react';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { PortfolioAccessGuard } from '@/src/components/admin/portfolios/PortfolioAccessGuard';
import { PortfolioWorkspaceNav } from '@/src/components/admin/portfolios/PortfolioWorkspaceNav';
import { PortfolioBuilderWorkspace } from '@/src/components/admin/portfolios/PortfolioBuilderWorkspace';
import { PortfolioForm, type PortfolioFormStaffOption } from '@/src/components/admin/portfolios/PortfolioForm';
import { PortfolioClientFormModal } from '@/src/components/admin/portfolios/PortfolioClientFormModal';
import { PortfolioHistoryTimeline } from '@/src/components/admin/portfolios/PortfolioHistoryTimeline';
import { PortfolioVersionInspectorModal } from '@/src/components/admin/portfolios/PortfolioVersionInspectorModal';
import { PortfolioGeneratePdfModal } from '@/src/components/admin/portfolios/PortfolioGeneratePdfModal';
import { PortfolioPdfHistoryDrawer } from '@/src/components/admin/portfolios/PortfolioPdfHistoryDrawer';
import {
  evaluatePortfolioPdfReadiness,
  sortPortfolioVersionsReverseChronological,
  type PortfolioPdfGenerationResponseDto,
} from '@/src/components/admin/portfolios/portfolioPdfClient';
import {
  PORTFOLIO_CAPABLE_ROLES,
  formatBudgetRange,
  formatPortfolioDate,
  formatPortfolioDateTime,
  formatPropertyTypeLabel,
} from '@/src/components/admin/portfolios/portfolioFormatters';
import type {
  PortfolioClientDto,
  PortfolioDetailDto,
  PortfolioDetailHistoryDto,
  PortfolioInventorySearchResultDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

export default function PortfolioDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const portfolioId = params?.id;

  const { loading: authLoading, authenticated, hasCapability } = useAdminAuth();
  const canRead = hasCapability('portfolio.read');
  const canUpdate = hasCapability('portfolio.update');
  const canPublish = hasCapability('portfolio.publish');
  const canDelete = hasCapability('portfolio.delete');
  const canManageAll = hasCapability('portfolio.manageAll');

  const [portfolio, setPortfolio] = useState<PortfolioDetailDto | null>(null);
  const [history, setHistory] = useState<PortfolioDetailHistoryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [initialInventoryResult, setInitialInventoryResult] =
    useState<PortfolioInventorySearchResultDto | null>(null);
  const [initialInventoryLoading, setInitialInventoryLoading] = useState(true);
  const [initialInventoryError, setInitialInventoryError] = useState<string | null>(null);
  const [prefetchedClients, setPrefetchedClients] = useState<PortfolioClientDto[] | null>(null);
  const [prefetchedClientsLoading, setPrefetchedClientsLoading] = useState(true);
  const [prefetchedStaff, setPrefetchedStaff] = useState<PortfolioFormStaffOption[] | null>(null);

  const detailAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const inventoryPrefetchAbortRef = useRef<AbortController | null>(null);
  const formOptionsAbortRef = useRef<AbortController | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  const [confirmMode, setConfirmMode] = useState<'archive' | 'restore' | 'delete' | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [editClientOpen, setEditClientOpen] = useState(false);
  const [inspectingVersion, setInspectingVersion] = useState<{
    portfolioId: string;
    versionId: string;
  } | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [notesDirty, setNotesDirty] = useState(false);
  const [generatePdfOpen, setGeneratePdfOpen] = useState(false);
  const [pdfHistoryOpen, setPdfHistoryOpen] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!portfolioId) return;
    if (historyAbortRef.current) {
      historyAbortRef.current.abort('superseded');
    }
    const controller = new AbortController();
    historyAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort('timeout');
    }, 20000);

    setHistoryLoading(true);
    setHistoryError(null);

    try {
      const res = await fetch(`/api/admin/portfolios/${encodeURIComponent(portfolioId)}/history`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted && !timedOut) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load portfolio history');
      }
      setHistory((json?.data as PortfolioDetailHistoryDto) || null);
    } catch (err: any) {
      if (controller.signal.aborted && !timedOut) {
        return;
      }
      if (timedOut || err?.name === 'AbortError') {
        setHistoryError('History request timed out after 20 seconds.');
      } else {
        setHistoryError(err?.message || 'Unable to load portfolio history.');
      }
    } finally {
      clearTimeout(timeoutId);
      if (historyAbortRef.current === controller) {
        setHistoryLoading(false);
      }
    }
  }, [portfolioId]);

  const loadPortfolio = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!portfolioId) return;
      const silent = Boolean(options?.silent);

      if (detailAbortRef.current) {
        detailAbortRef.current.abort('superseded');
      }
      const controller = new AbortController();
      detailAbortRef.current = controller;
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort('timeout');
      }, 20000);

      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const detailRes = await fetch(`/api/admin/portfolios/${encodeURIComponent(portfolioId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted && !timedOut) return;

        const detailJson = await detailRes.json().catch(() => null);
        if (!detailRes.ok || !detailJson?.data) {
          throw new Error(detailJson?.error || 'Failed to load portfolio details');
        }
        setPortfolio(detailJson.data as PortfolioDetailDto);
      } catch (err: any) {
        if (controller.signal.aborted && !timedOut) {
          return;
        }
        if (!silent) {
          if (timedOut || err?.name === 'AbortError') {
            setError('Portfolio request timed out after 20 seconds.');
          } else {
            setError(err?.message || 'Unable to load portfolio details.');
          }
        }
      } finally {
        clearTimeout(timeoutId);
        if (!silent && detailAbortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [portfolioId]
  );

  const loadInitialInventory = useCallback(async () => {
    if (!portfolioId) return;
    if (inventoryPrefetchAbortRef.current) {
      inventoryPrefetchAbortRef.current.abort('superseded');
    }
    const controller = new AbortController();
    inventoryPrefetchAbortRef.current = controller;
    setInitialInventoryLoading(true);
    setInitialInventoryError(null);
    try {
      const res = await fetch(
        `/api/admin/portfolios/inventory/search?portfolioId=${encodeURIComponent(
          portfolioId
        )}&category=ALL&priceMode=ANY&page=1&limit=8`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (controller.signal.aborted) return;
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(json?.error || 'Failed to search published inventory.');
      }
      setInitialInventoryResult(json.data as PortfolioInventorySearchResultDto);
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setInitialInventoryError(err?.message || 'Unable to load published inventory.');
    } finally {
      if (inventoryPrefetchAbortRef.current === controller) {
        setInitialInventoryLoading(false);
      }
    }
  }, [portfolioId]);

  useEffect(() => {
    if (authLoading || !authenticated || !canRead || !portfolioId) return;

    void loadPortfolio();
    void loadHistory();
    void loadInitialInventory();

    if (canUpdate) {
      if (formOptionsAbortRef.current) {
        formOptionsAbortRef.current.abort('superseded');
      }
      const controller = new AbortController();
      formOptionsAbortRef.current = controller;

      setPrefetchedClientsLoading(true);
      void (async () => {
        try {
          const res = await fetch('/api/admin/portfolios/clients?limit=100', {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const json = await res.json().catch(() => null);
          setPrefetchedClients(Array.isArray(json?.data) ? (json.data as PortfolioClientDto[]) : []);
        } catch {
          if (!controller.signal.aborted) setPrefetchedClients([]);
        } finally {
          if (!controller.signal.aborted) setPrefetchedClientsLoading(false);
        }
      })();

      if (canManageAll) {
        void (async () => {
          try {
            const res = await fetch('/api/admin/staff', {
              credentials: 'same-origin',
              cache: 'no-store',
              signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            const json = await res.json().catch(() => null);
            const rows: PortfolioFormStaffOption[] = Array.isArray(json?.data) ? json.data : [];
            setPrefetchedStaff(
              rows.filter((s) => s.enabled !== false && PORTFOLIO_CAPABLE_ROLES.has(s.role))
            );
          } catch {
            // fallback to empty list
          }
        })();
      }
    }

    return () => {
      if (detailAbortRef.current) detailAbortRef.current.abort('unmount');
      if (historyAbortRef.current) historyAbortRef.current.abort('unmount');
      if (inventoryPrefetchAbortRef.current) inventoryPrefetchAbortRef.current.abort('unmount');
      if (formOptionsAbortRef.current) formOptionsAbortRef.current.abort('unmount');
    };
  }, [
    authLoading,
    authenticated,
    canRead,
    canUpdate,
    canManageAll,
    portfolioId,
    loadPortfolio,
    loadHistory,
    loadInitialInventory,
  ]);

  const handleConfirmAction = async () => {
    if (!confirmMode || !portfolio) return;
    setActionLoading(true);
    setActionError(null);
    try {
      if (confirmMode === 'delete') {
        const res = await fetch(`/api/admin/portfolios/${encodeURIComponent(portfolio.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to delete draft portfolio');
        }
        router.push('/admin/portfolios');
        return;
      }

      const nextStatus =
        confirmMode === 'archive'
          ? 'ARCHIVED'
          : portfolio.latestVersionNumber > 0
          ? 'READY'
          : 'DRAFT';
      const res = await fetch(`/api/admin/portfolios/${encodeURIComponent(portfolio.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to update portfolio status');
      }
      setConfirmMode(null);
      setSaveBanner(
        confirmMode === 'archive'
          ? 'Portfolio moved to Archived status.'
          : `Portfolio restored to ${nextStatus} status.`
      );
      await loadPortfolio();
    } catch (err: any) {
      setActionError(err?.message || 'Unable to complete action.');
    } finally {
      setActionLoading(false);
    }
  };

  const canDeleteDraft =
    Boolean(portfolio) &&
    canDelete &&
    portfolio!.status === 'DRAFT' &&
    portfolio!.latestVersionNumber === 0;

  const preparedVersions = sortPortfolioVersionsReverseChronological(
    history?.versions || portfolio?.versions || []
  );
  const hasUnsavedChanges = formDirty || notesDirty;
  const unsavedAreas = [
    ...(notesDirty ? ['Curated Shortlist Advisor Notes'] : []),
    ...(formDirty ? ['Overview & Settings'] : []),
  ];
  const pdfReadiness = portfolio
    ? evaluatePortfolioPdfReadiness({
        portfolio,
        versions: preparedVersions,
        canPublish,
        hasUnsavedChanges,
      })
    : null;

  return (
    <PortfolioAccessGuard>
      <div className="pb-16">
        <AdminPageHeader
          title={portfolio ? portfolio.title : 'Portfolio Details'}
          description={
            portfolio
              ? `${portfolio.portfolioCode} · Client: ${portfolio.clientName || '—'}`
              : 'Review portfolio metadata, client brief, advisor details, and version history.'
          }
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Property Portfolios', href: '/admin/portfolios' },
            { label: portfolio?.portfolioCode || 'Details' },
          ]}
          secondaryActions={[
            {
              label: 'Back to Portfolios',
              href: '/admin/portfolios',
            },
          ]}
        />

        <PortfolioWorkspaceNav isFetching={loading} />

        <div className="px-4 sm:px-6 pt-6 space-y-6">
          {error ? (
            <AdminErrorState
              title="Portfolio Unavailable"
              error={error}
              onRetry={() => void loadPortfolio()}
            />
          ) : loading && !portfolio ? (
            <div className="space-y-4">
              <div className="h-32 bg-white border border-neutral-200 rounded-xl animate-pulse" />
              <div className="h-64 bg-white border border-neutral-200 rounded-xl animate-pulse" />
            </div>
          ) : portfolio ? (
            <>
              {saveBanner && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-body text-emerald-900">
                  {saveBanner}
                </div>
              )}

              {actionError && (
                <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
                  {actionError}
                </div>
              )}

              {/* Top Summary Bar */}
              <div className="bg-white border border-neutral-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-mono font-semibold text-neutral-600">
                      {portfolio.portfolioCode}
                    </span>
                    <AdminBadge variant={portfolio.status} size="md" />
                    <span className="text-xs font-mono tabular-nums text-neutral-600">
                      {portfolio.itemCount} / 12 properties
                    </span>
                    <span className="text-neutral-300" aria-hidden="true">·</span>
                    <span className="text-xs font-mono tabular-nums text-neutral-600">
                      {portfolio.latestVersionNumber > 0
                        ? `Latest version v${portfolio.latestVersionNumber}`
                        : 'No versions prepared'}
                    </span>
                  </div>
                  <div className="text-xs font-body text-neutral-500 tabular-nums">
                    Created {formatPortfolioDateTime(portfolio.createdAt)} · Last updated{' '}
                    {formatPortfolioDateTime(portfolio.updatedAt)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {canRead && (
                    <button
                      type="button"
                      onClick={() => setPdfHistoryOpen(true)}
                      data-testid="portfolio-pdf-history-button"
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                    >
                      <History className="w-4 h-4 text-neutral-600" />
                      PDF History
                      {preparedVersions.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-[11px] font-mono tabular-nums text-neutral-700">
                          {preparedVersions.length}
                        </span>
                      )}
                    </button>
                  )}
                  {canPublish && pdfReadiness && (
                    <button
                      type="button"
                      disabled={!pdfReadiness.canOpenDialog}
                      title={
                        !pdfReadiness.canOpenDialog
                          ? pdfReadiness.disabledReason || undefined
                          : undefined
                      }
                      onClick={() => setGeneratePdfOpen(true)}
                      data-testid="portfolio-generate-pdf-button"
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText className="w-4 h-4" />
                      Generate PDF
                    </button>
                  )}
                  {canUpdate && portfolio.status !== 'ARCHIVED' && (
                    <button
                      type="button"
                      onClick={() => setConfirmMode('archive')}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                    >
                      <Archive className="w-4 h-4" />
                      Archive
                    </button>
                  )}
                  {canUpdate && portfolio.status === 'ARCHIVED' && (
                    <button
                      type="button"
                      onClick={() => setConfirmMode('restore')}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Restore Portfolio
                    </button>
                  )}
                  {canDeleteDraft && (
                    <button
                      type="button"
                      onClick={() => setConfirmMode('delete')}
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete Draft
                    </button>
                  )}
                </div>
              </div>

              {/* Phase 3: Full-Width Portfolio Builder & Inventory Selection */}
              <div id="curated-shortlist">
                <PortfolioBuilderWorkspace
                  portfolio={portfolio}
                  canUpdate={canUpdate}
                  onPortfolioMutated={() => loadPortfolio({ silent: true })}
                  onUnsavedNotesChange={setNotesDirty}
                  initialSearchResult={initialInventoryResult}
                  initialSearchLoading={initialInventoryLoading}
                  initialSearchError={initialInventoryError}
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Left Column: Section 1 (Overview & Settings) */}
                <div className="xl:col-span-7 space-y-6">
                  {/* Section 1: Overview & Settings */}
                  <section
                    id="edit"
                    className="bg-white border border-neutral-200 rounded-xl p-6 space-y-5"
                  >
                    <div className="flex items-center gap-2 pb-3 border-b border-neutral-100">
                      <Briefcase className="w-4 h-4 text-[#E85D3F]" />
                      <h2 className="text-base font-display font-bold text-neutral-900">
                        Overview &amp; Settings
                      </h2>
                    </div>

                    {canUpdate ? (
                      <PortfolioForm
                        mode="edit"
                        initialPortfolio={portfolio}
                        onDirtyChange={setFormDirty}
                        prefetchedClients={prefetchedClients}
                        prefetchedClientsLoading={prefetchedClientsLoading}
                        prefetchedStaff={prefetchedStaff}
                        onSuccess={(updated) => {
                          setPortfolio(updated);
                          setSaveBanner('Portfolio metadata and settings saved.');
                          void loadPortfolio({ silent: true });
                        }}
                      />
                    ) : (
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm font-body">
                        <div className="sm:col-span-2">
                          <dt className="text-xs font-display font-semibold text-neutral-500">
                            Title
                          </dt>
                          <dd className="text-neutral-900 font-semibold mt-0.5">
                            {portfolio.title}
                          </dd>
                        </div>
                        {portfolio.subtitle && (
                          <div className="sm:col-span-2">
                            <dt className="text-xs font-display font-semibold text-neutral-500">
                              Subtitle
                            </dt>
                            <dd className="text-neutral-700 mt-0.5">{portfolio.subtitle}</dd>
                          </div>
                        )}
                        {portfolio.advisorIntroNote && (
                          <div className="sm:col-span-2">
                            <dt className="text-xs font-display font-semibold text-neutral-500">
                              Advisor Introduction Note
                            </dt>
                            <dd className="text-neutral-700 mt-0.5 whitespace-pre-line">
                              {portfolio.advisorIntroNote}
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt className="text-xs font-display font-semibold text-neutral-500">
                            Comparison Matrix
                          </dt>
                          <dd className="text-neutral-900 mt-0.5">
                            {portfolio.showComparisonMatrix ? 'Included' : 'Hidden'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-display font-semibold text-neutral-500">
                            Default Expiry Policy
                          </dt>
                          <dd className="text-neutral-900 mt-0.5 tabular-nums">
                            Share {portfolio.defaultShareExpiryDays}d · Brochure{' '}
                            {portfolio.defaultBrochureExpiryDays}d
                          </dd>
                        </div>
                      </dl>
                    )}
                  </section>
                </div>

                {/* Right Column: Section 2 (Client Summary) + Section 3 (Advisor Details) + Section 4 (History) */}
                <div className="xl:col-span-5 space-y-6">
                  {/* Section 2: Client Summary */}
                  <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-[#E85D3F]" />
                        <h2 className="text-base font-display font-bold text-neutral-900">
                          Client Summary
                        </h2>
                      </div>
                      <div className="flex items-center gap-2">
                        {canUpdate && portfolio.client && (
                          <button
                            type="button"
                            onClick={() => setEditClientOpen(true)}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit Client
                          </button>
                        )}
                      </div>
                    </div>

                    {portfolio.client ? (
                      <div className="space-y-3 text-xs font-body">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-display font-bold text-neutral-900">
                            {portfolio.client.fullName}
                          </span>
                          <AdminBadge variant={portfolio.client.transactionIntent} size="sm" />
                        </div>

                        <dl className="grid grid-cols-2 gap-3 pt-1">
                          <div>
                            <dt className="text-neutral-500">Phone</dt>
                            <dd className="text-neutral-900 font-medium mt-0.5">
                              {portfolio.client.phone || '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-neutral-500">City</dt>
                            <dd className="text-neutral-900 font-medium mt-0.5">
                              {portfolio.client.city || '—'}
                            </dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-neutral-500">Email</dt>
                            <dd className="text-neutral-900 font-medium mt-0.5 break-all">
                              {portfolio.client.email || '—'}
                            </dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-neutral-500">Budget Range</dt>
                            <dd className="text-sm font-display font-semibold text-neutral-900 mt-0.5 tabular-nums">
                              {formatBudgetRange(
                                portfolio.client.budgetMin,
                                portfolio.client.budgetMax
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-neutral-500">Preferred BHK</dt>
                            <dd className="text-neutral-900 mt-0.5">
                              {portfolio.client.preferredBedrooms?.length
                                ? portfolio.client.preferredBedrooms
                                    .map((b) => `${b} BHK`)
                                    .join(', ')
                                : 'Flexible'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-neutral-500">Property Types</dt>
                            <dd className="text-neutral-900 mt-0.5">
                              {portfolio.client.preferredPropertyTypes?.length
                                ? portfolio.client.preferredPropertyTypes
                                    .map(formatPropertyTypeLabel)
                                    .join(', ')
                                : 'Any'}
                            </dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-neutral-500">Preferred Micro-Markets</dt>
                            <dd className="text-neutral-900 mt-0.5">
                              {portfolio.client.preferredLocations?.length
                                ? portfolio.client.preferredLocations.join(' · ')
                                : 'Unspecified'}
                            </dd>
                          </div>
                          {portfolio.client.requirementSummary && (
                            <div className="col-span-2">
                              <dt className="text-neutral-500">Requirement Summary</dt>
                              <dd className="text-neutral-800 mt-0.5 leading-relaxed">
                                {portfolio.client.requirementSummary}
                              </dd>
                            </div>
                          )}
                        </dl>

                        <div className="pt-2 border-t border-neutral-100">
                          <Link
                            href="/admin/portfolios/clients"
                            className="text-xs font-display font-semibold text-[#C94429] hover:underline"
                          >
                            Manage all portfolio clients →
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs font-body text-neutral-500">
                        Client profile unavailable.
                      </p>
                    )}
                  </section>

                  {/* Section 3: Advisor Details */}
                  <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-neutral-100">
                      <Award className="w-4 h-4 text-[#E85D3F]" />
                      <h2 className="text-base font-display font-bold text-neutral-900">
                        Advisor Details
                      </h2>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 text-xs font-body">
                      <div>
                        <dt className="text-neutral-500">Portfolio Owner</dt>
                        <dd className="text-neutral-900 font-semibold mt-0.5">
                          {portfolio.ownerStaffName || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">Assigned Advisor</dt>
                        <dd className="text-neutral-900 font-semibold mt-0.5">
                          {portfolio.assignedStaffName || portfolio.ownerStaffName || 'Unassigned'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">Signature Name Override</dt>
                        <dd className="text-neutral-800 mt-0.5">
                          {portfolio.advisorNameOverride || 'Uses advisor profile'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">Signature Role Override</dt>
                        <dd className="text-neutral-800 mt-0.5">
                          {portfolio.advisorRoleOverride || 'Uses advisor role'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">Phone / WhatsApp Override</dt>
                        <dd className="text-neutral-800 mt-0.5">
                          {[portfolio.advisorPhoneOverride, portfolio.advisorWhatsappOverride]
                            .filter(Boolean)
                            .join(' · ') || 'None'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-neutral-500">Email Override</dt>
                        <dd className="text-neutral-800 mt-0.5 break-all">
                          {portfolio.advisorEmailOverride || 'Uses advisor email'}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  {/* Section 4: Portfolio History & Prepared Versions */}
                  <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#E85D3F]" />
                        <h2 className="text-base font-display font-bold text-neutral-900">
                          Portfolio History
                        </h2>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {canRead && (
                          <button
                            type="button"
                            onClick={() => setPdfHistoryOpen(true)}
                            className="text-xs font-display font-semibold text-[#C94429] hover:underline"
                          >
                            PDF History
                          </button>
                        )}
                        <Link
                          href="/admin/portfolios/history"
                          className="text-xs font-display font-semibold text-neutral-700 hover:text-[#E85D3F]"
                        >
                          Full History →
                        </Link>
                      </div>
                    </div>

                    {historyError && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs font-body text-amber-900">
                        <span>{historyError}</span>
                        <button
                          type="button"
                          onClick={() => void loadHistory()}
                          className="px-2 py-1 text-xs font-display font-semibold text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100 shrink-0"
                        >
                          Retry History
                        </button>
                      </div>
                    )}

                    {historyLoading && !history && (
                      <div className="text-xs font-body text-neutral-500 animate-pulse py-2">
                        Loading portfolio history...
                      </div>
                    )}
                    <div className="space-y-2">
                      <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                        Prepared Versions ({history?.versions.length ?? portfolio.versions.length})
                      </h3>
                      {(history?.versions || portfolio.versions).length === 0 ? (
                        <p className="text-xs font-body text-neutral-500 py-1">
                          No prepared versions yet. Immutable version snapshots will appear here once generated.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {(history?.versions || portfolio.versions).map((ver) => (
                            <div
                              key={ver.id}
                              className="p-3 rounded-lg border border-neutral-200 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-mono font-bold text-neutral-900">
                                    v{ver.versionNumber}
                                  </span>
                                  <AdminBadge variant={ver.versionStatus} size="sm" />
                                  <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                                    {ver.itemCount} items
                                  </span>
                                </div>
                                <div className="text-[11px] font-body text-neutral-500 mt-0.5 tabular-nums">
                                  {formatPortfolioDate(ver.generatedAt)}
                                  {ver.generatedByStaffName ? ` · ${ver.generatedByStaffName}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectingVersion({
                                    portfolioId: portfolio.id,
                                    versionId: ver.id,
                                  })
                                }
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 shrink-0"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Inspect
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Timeline */}
                    <div className="space-y-2 pt-2">
                      <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                        Activity Timeline
                      </h3>
                      <PortfolioHistoryTimeline
                        events={history?.events || []}
                        showPortfolioLink={false}
                        emptyMessage="No activity logged for this portfolio yet."
                        onInspectVersion={(pId, vId) =>
                          setInspectingVersion({ portfolioId: pId, versionId: vId })
                        }
                      />
                    </div>
                  </section>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      <AdminConfirmDialog
        isOpen={Boolean(confirmMode)}
        title={
          confirmMode === 'delete'
            ? 'Delete Draft Portfolio'
            : confirmMode === 'archive'
            ? 'Archive Portfolio'
            : 'Restore Portfolio'
        }
        message={
          confirmMode === 'delete'
            ? `Permanently delete draft portfolio ${portfolio?.portfolioCode}? This action cannot be undone.`
            : confirmMode === 'archive'
            ? `Archive portfolio ${portfolio?.portfolioCode}? You can restore it later if needed.`
            : `Restore portfolio ${portfolio?.portfolioCode} back to active status?`
        }
        confirmLabel={
          confirmMode === 'delete'
            ? 'Delete Draft'
            : confirmMode === 'archive'
            ? 'Archive Portfolio'
            : 'Restore Portfolio'
        }
        isDestructive={confirmMode === 'delete'}
        isLoading={actionLoading}
        onCancel={() => setConfirmMode(null)}
        onConfirm={handleConfirmAction}
      />

      <PortfolioClientFormModal
        isOpen={editClientOpen}
        mode="edit"
        initialClient={portfolio?.client || null}
        onClose={() => setEditClientOpen(false)}
        onSuccess={() => {
          setSaveBanner('Client requirements updated.');
          void loadPortfolio({ silent: true });
        }}
      />

      <PortfolioVersionInspectorModal
        portfolioId={inspectingVersion?.portfolioId || null}
        versionId={inspectingVersion?.versionId || null}
        onClose={() => setInspectingVersion(null)}
      />

      {portfolio && (
        <PortfolioGeneratePdfModal
          isOpen={generatePdfOpen}
          portfolio={portfolio}
          versions={preparedVersions}
          canPublish={canPublish}
          canRead={canRead}
          hasUnsavedChanges={hasUnsavedChanges}
          unsavedAreas={unsavedAreas}
          onClose={() => setGeneratePdfOpen(false)}
          onNavigateToUnsaved={() => {
            const targetId = notesDirty ? 'curated-shortlist' : 'edit';
            document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          onGenerated={async (res: PortfolioPdfGenerationResponseDto) => {
            setSaveBanner(
              `Version v${res.version.versionNumber} (${
                res.formatLabel === 'mobile' ? 'Mobile 9:16' : 'Desktop A4'
              }) PDF generated and stored.`
            );
            await Promise.all([loadPortfolio({ silent: true }), loadHistory()]);
          }}
          onRefreshStatus={async () => {
            await Promise.all([loadPortfolio({ silent: true }), loadHistory()]);
          }}
          onOpenHistory={() => setPdfHistoryOpen(true)}
        />
      )}

      {portfolio && (
        <PortfolioPdfHistoryDrawer
          isOpen={pdfHistoryOpen}
          portfolio={portfolio}
          versions={preparedVersions}
          loading={historyLoading}
          error={historyError}
          canPublish={canPublish}
          canRead={canRead}
          onClose={() => setPdfHistoryOpen(false)}
          onRefresh={async () => {
            await Promise.all([loadPortfolio({ silent: true }), loadHistory()]);
          }}
          onOpenGeneratePdf={() => setGeneratePdfOpen(true)}
          onInspectVersion={(pId, vId) =>
            setInspectingVersion({ portfolioId: pId, versionId: vId })
          }
        />
      )}
    </PortfolioAccessGuard>
  );
}
