'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Plus,
  RefreshCw,
  SearchX,
  X,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { AdminEmptyState } from '@/src/components/admin/AdminEmptyState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import { safeFetchJson, getSafeApiErrorTitle } from '@/src/lib/safeApiFetch';
import { canViewListingPrivateContacts } from '@/src/domain/projects/adminListingPrivacy';
import {
  buildAdminListingApiSearchParams,
  createDefaultAdminListingFilterState,
  hydrateFilterStateFromSearchParams,
  type AdminListingListItemDto,
  type AdminListingListPaginationDto,
  type AdminListingMode,
  type AdminListingSortBy,
  type AdminListingTableFilterState,
} from '@/src/domain/projects/adminListingListContract';
import { AdminListingsFilterPanel, type LookupOption } from './AdminListingsFilterPanel';
import { AdminListingsDataTable } from './AdminListingsDataTable';
import { AdminListingsTableSkeleton } from './AdminListingsTableSkeleton';
import {
  formatAdminRowHeadline,
  formatLifecycleActionLabel,
  getActiveFilterChips,
  type ActiveFilterChip,
} from './listingManagementFormatters';

interface AdminListingsManagementWorkspaceProps {
  mode: AdminListingMode;
}

type PendingAction =
  | { type: 'verify'; item: AdminListingListItemDto; targetStatus: 'VERIFIED' | 'UNVERIFIED' }
  | { type: 'transition'; item: AdminListingListItemDto; targetStatus: string }
  | { type: 'delete'; item: AdminListingListItemDto };

const EMPTY_PAGINATION: AdminListingListPaginationDto = {
  page: 1,
  pageSize: 15,
  total: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

function validateAmountRange(minRaw: string, maxRaw: string, mode: AdminListingMode): string | null {
  const minTrimmed = minRaw.trim();
  const maxTrimmed = maxRaw.trim();
  const label = mode === 'RESALE' ? 'price' : 'rent';

  let minVal: number | null = null;
  let maxVal: number | null = null;

  if (minTrimmed !== '') {
    const parsed = Number(minTrimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return `Minimum ${label} must be a non-negative number.`;
    }
    minVal = parsed;
  }

  if (maxTrimmed !== '') {
    const parsed = Number(maxTrimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return `Maximum ${label} must be a non-negative number.`;
    }
    maxVal = parsed;
  }

  if (minVal !== null && maxVal !== null && minVal > maxVal) {
    return `Minimum ${label} cannot exceed maximum ${label}.`;
  }

  return null;
}

export function AdminListingsManagementWorkspace({
  mode,
}: AdminListingsManagementWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { role, hasCapability } = useAdminAuth();

  const isResale = mode === 'RESALE';
  const apiEndpoint = isResale ? '/api/resale' : '/api/rent';
  const createHref = isResale ? '/admin/listings/resale/new' : '/admin/listings/rent/new';

  const canCreate = isResale
    ? hasCapability('resale.create') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.create') || hasCapability('MANAGE_RENTAL');
  const canEdit = isResale
    ? hasCapability('resale.update') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.update') || hasCapability('MANAGE_RENTAL');
  const canVerify = isResale
    ? hasCapability('resale.manageVerification') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.manageVerification') || hasCapability('MANAGE_RENTAL');
  const canDelete = isResale
    ? hasCapability('resale.archive') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.archive') || hasCapability('MANAGE_RENTAL');
  const canViewContacts = canViewListingPrivateContacts(role);

  const initialState = useMemo(
    () => hydrateFilterStateFromSearchParams(searchParams, mode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode]
  );

  const [filterState, setFilterState] = useState<AdminListingTableFilterState>(initialState);
  const [searchInput, setSearchInput] = useState<string>(initialState.search);

  const [items, setItems] = useState<AdminListingListItemDto[]>([]);
  const [pagination, setPagination] = useState<AdminListingListPaginationDto>(EMPTY_PAGINATION);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [locations, setLocations] = useState<LookupOption[]>([]);
  const [projects, setProjects] = useState<LookupOption[]>([]);

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const hasLoadedOnceRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const priceRangeError = useMemo(
    () => validateAmountRange(filterState.minAmount, filterState.maxAmount, mode),
    [filterState.minAmount, filterState.maxAmount, mode]
  );

  const activeChips = useMemo(
    () => getActiveFilterChips(filterState, mode, { locations, projects }),
    [filterState, mode, locations, projects]
  );
  const hasActiveFilters = activeChips.length > 0;

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === filterState.search) return;

    const timer = window.setTimeout(() => {
      setFilterState((prev) => {
        if (prev.search === trimmed) return prev;
        return { ...prev, search: trimmed, page: 1 };
      });
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchInput, filterState.search]);

  useEffect(() => {
    const urlParams = buildAdminListingApiSearchParams(filterState, mode, false);
    const nextQs = urlParams.toString();
    const currentQs = searchParams.toString();
    if (nextQs === currentQs) return;
    const nextUrl = nextQs ? `${pathname}?${nextQs}` : pathname;
    router.replace(nextUrl, { scroll: false });
  }, [filterState, mode, pathname, router, searchParams]);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    async function loadLookups() {
      const [locRes, projRes] = await Promise.all([
        safeFetchJson<{ data?: Array<{ id: string; name: string; type?: string }> }>(
          '/api/locations',
          { headers: getAdminHeaders(), signal: controller.signal }
        ),
        safeFetchJson<{ data?: Array<{ id: string; name: string }> }>(
          '/api/projects?fields=minimal&limit=100',
          { headers: getAdminHeaders(), signal: controller.signal }
        ),
      ]);

      if (!mounted || controller.signal.aborted) return;

      if (locRes.ok && Array.isArray(locRes.data?.data)) {
        const excludedTypes = new Set(['STATE', 'CITY', 'DISTRICT']);
        const filteredLocs = locRes.data.data
          .filter((l) => l && l.id && l.name && !excludedTypes.has(String(l.type || '').toUpperCase()))
          .map((l) => ({ id: l.id, name: l.name }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setLocations(filteredLocs);
      }

      if (projRes.ok && Array.isArray(projRes.data?.data)) {
        const mappedProjects = projRes.data.data
          .filter((p) => p && p.id && p.name)
          .map((p) => ({ id: p.id, name: p.name }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setProjects(mappedProjects);
      }
    }

    loadLookups();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  const fetchListings = useCallback(async () => {
    if (priceRangeError) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!hasLoadedOnceRef.current) {
      setInitialLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setError(null);

    const apiParams = buildAdminListingApiSearchParams(filterState, mode, true);
    const url = `${apiEndpoint}?${apiParams.toString()}`;

    const res = await safeFetchJson<{
      success?: boolean;
      data?: AdminListingListItemDto[];
      pagination?: AdminListingListPaginationDto;
      error?: string;
    }>(url, {
      headers: getAdminHeaders(),
      signal: controller.signal,
    });

    if (controller.signal.aborted) return;

    if (!res.ok) {
      setError({
        title: getSafeApiErrorTitle(res.errorCategory),
        message: res.error || `Failed to load ${isResale ? 'resale' : 'rental'} listings.`,
      });
      setInitialLoading(false);
      setIsRefreshing(false);
      return;
    }

    const nextItems = Array.isArray(res.data?.data) ? res.data.data : [];
    const nextPagination = res.data?.pagination ?? {
      page: filterState.page,
      pageSize: filterState.pageSize,
      total: nextItems.length,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    };

    setItems(nextItems);
    setPagination(nextPagination);
    if (nextPagination.page !== filterState.page) {
      setFilterState((prev) => ({ ...prev, page: nextPagination.page }));
    }

    hasLoadedOnceRef.current = true;
    setInitialLoading(false);
    setIsRefreshing(false);
  }, [apiEndpoint, filterState, isResale, mode, priceRangeError]);

  useEffect(() => {
    fetchListings();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchListings, refreshTick]);

  const handlePatchFilter = useCallback((patch: Partial<AdminListingTableFilterState>) => {
    setFilterState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRemoveChip = useCallback((chip: ActiveFilterChip) => {
    if (chip.key === 'search') {
      setSearchInput('');
      setFilterState((prev) => ({ ...prev, search: '', page: 1 }));
      return;
    }
    if (chip.key === 'priceRange') {
      setFilterState((prev) => ({ ...prev, minAmount: '', maxAmount: '', page: 1 }));
      return;
    }
    setFilterState((prev) => ({ ...prev, [chip.key]: 'ALL', page: 1 }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    setFilterState((prev) => ({
      ...createDefaultAdminListingFilterState(),
      pageSize: prev.pageSize,
      sortBy: prev.sortBy,
    }));
  }, []);

  const handleSortChange = useCallback((nextSort: AdminListingSortBy) => {
    setFilterState((prev) => ({ ...prev, sortBy: nextSort, page: 1 }));
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setFilterState((prev) => ({ ...prev, page: Math.max(1, nextPage) }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleRequestVerifyToggle = useCallback((item: AdminListingListItemDto) => {
    setPendingAction({
      type: 'verify',
      item,
      targetStatus: item.isVerified ? 'UNVERIFIED' : 'VERIFIED',
    });
  }, []);

  const handleRequestTransition = useCallback(
    (item: AdminListingListItemDto, targetStatus: string) => {
      setPendingAction({ type: 'transition', item, targetStatus });
    },
    []
  );

  const handleRequestDelete = useCallback((item: AdminListingListItemDto) => {
    setPendingAction({ type: 'delete', item });
  }, []);

  const executePendingAction = useCallback(async () => {
    if (!pendingAction) return;
    const { item } = pendingAction;
    setActionLoadingId(item.id);
    setFeedbackBanner(null);

    try {
      if (pendingAction.type === 'delete') {
        const res = await safeFetchJson(`${apiEndpoint}/${item.id}`, {
          method: 'DELETE',
          headers: getAdminHeaders(),
        });
        if (!res.ok) {
          setFeedbackBanner({
            type: 'error',
            message: res.error || 'Failed to delete listing.',
          });
        } else {
          setFeedbackBanner({
            type: 'success',
            message: `Deleted listing “${formatAdminRowHeadline(item)}”.`,
          });
          setRefreshTick((t) => t + 1);
        }
      } else if (pendingAction.type === 'verify') {
        const res = await safeFetchJson(`${apiEndpoint}/${item.id}/status`, {
          method: 'POST',
          headers: getAdminHeaders(),
          body: JSON.stringify({
            action: 'verify',
            status: pendingAction.targetStatus,
          }),
        });
        if (!res.ok) {
          setFeedbackBanner({
            type: 'error',
            message: res.error || 'Failed to update verification status.',
          });
        } else {
          setFeedbackBanner({
            type: 'success',
            message:
              pendingAction.targetStatus === 'VERIFIED'
                ? `Marked “${formatAdminRowHeadline(item)}” as Verified.`
                : `Marked “${formatAdminRowHeadline(item)}” as Unverified.`,
          });
          setRefreshTick((t) => t + 1);
        }
      } else if (pendingAction.type === 'transition') {
        const res = await safeFetchJson(`${apiEndpoint}/${item.id}/status`, {
          method: 'POST',
          headers: getAdminHeaders(),
          body: JSON.stringify({
            action: 'transition',
            status: pendingAction.targetStatus,
          }),
        });
        if (!res.ok) {
          setFeedbackBanner({
            type: 'error',
            message: res.error || 'Failed to update listing status.',
          });
        } else {
          setFeedbackBanner({
            type: 'success',
            message: `Updated “${formatAdminRowHeadline(item)}” (${formatLifecycleActionLabel(
              pendingAction.targetStatus,
              mode
            )}).`,
          });
          setRefreshTick((t) => t + 1);
        }
      }
    } finally {
      setActionLoadingId(null);
      setPendingAction(null);
    }
  }, [apiEndpoint, mode, pendingAction]);

  const confirmDialogConfig = useMemo(() => {
    if (!pendingAction) return null;
    const titleText = formatAdminRowHeadline(pendingAction.item);

    if (pendingAction.type === 'delete') {
      return {
        title: `Delete ${isResale ? 'Resale' : 'Rental'} Listing`,
        message: `Are you sure you want to permanently remove “${titleText}” (${pendingAction.item.id})? This action cannot be undone.`,
        confirmLabel: 'Delete Listing',
        isDestructive: true,
      };
    }

    if (pendingAction.type === 'verify') {
      const verifying = pendingAction.targetStatus === 'VERIFIED';
      return {
        title: verifying ? 'Verify Listing' : 'Remove Verification',
        message: verifying
          ? `Mark “${titleText}” as Verified? Verified status indicates property details have been reviewed by Great Homes staff.`
          : `Mark “${titleText}” as Unverified? You can re-verify this listing at any time.`,
        confirmLabel: verifying ? 'Mark as Verified' : 'Mark as Unverified',
        isDestructive: false,
      };
    }

    const label = formatLifecycleActionLabel(pendingAction.targetStatus, mode);
    const isDestructive = pendingAction.targetStatus === 'ARCHIVED';
    return {
      title: label,
      message: `Confirm changing lifecycle status of “${titleText}” from ${pendingAction.item.lifecycleStatus} to ${pendingAction.targetStatus}?`,
      confirmLabel: label,
      isDestructive,
    };
  }, [isResale, mode, pendingAction]);

  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeEnd = Math.min(pagination.page * pagination.pageSize, pagination.total);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={isResale ? 'Resale Listings' : 'Rental Listings'}
        description={
          isResale
            ? 'Search, filter, verify, and manage secondary market resale properties across projects and standalone listings.'
            : 'Search, filter, verify, and manage residential rental inventory, monthly rent terms, and availability.'
        }
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Listings' },
          { label: isResale ? 'Resale' : 'Rental' },
        ]}
        primaryAction={
          canCreate
            ? {
                label: isResale ? 'Add Resale Listing' : 'Add Rental Listing',
                href: createHref,
                icon: <Plus className="h-4 w-4" />,
              }
            : undefined
        }
        secondaryActions={[
          {
            label: 'Refresh',
            onClick: () => setRefreshTick((t) => t + 1),
            icon: <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />,
          },
        ]}
      />

      <div className="px-4 sm:px-6 pb-8 space-y-4">
        {feedbackBanner && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-body ${
              feedbackBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedbackBanner.type === 'success' && (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{feedbackBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              aria-label="Dismiss notification"
              className="p-1 rounded hover:bg-black/5 shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <AdminListingsFilterPanel
          mode={mode}
          state={filterState}
          searchInput={searchInput}
          canViewPrivateContacts={canViewContacts}
          locations={locations}
          projects={projects}
          totalResults={pagination.total}
          isRefreshing={isRefreshing}
          priceRangeError={priceRangeError}
          onSearchInputChange={setSearchInput}
          onPatchFilter={handlePatchFilter}
          onRemoveChip={handleRemoveChip}
          onResetFilters={handleResetFilters}
        />

        {initialLoading ? (
          <AdminListingsTableSkeleton rows={Math.min(filterState.pageSize, 10)} />
        ) : error ? (
          <AdminErrorState
            title={error.title}
            error={error.message}
            onRetry={() => setRefreshTick((t) => t + 1)}
          />
        ) : items.length === 0 ? (
          hasActiveFilters ? (
            <AdminEmptyState
              title={`No matching ${isResale ? 'resale' : 'rental'} listings`}
              description="No listings match your current search or filter combination. Try clearing one or more filters to broaden results."
              icon={<SearchX className="h-8 w-8 text-neutral-400" />}
              actionLabel="Reset Filters"
              onAction={handleResetFilters}
            />
          ) : (
            <AdminEmptyState
              title={`No ${isResale ? 'resale' : 'rental'} listings yet`}
              description={`There are currently no ${isResale ? 'resale' : 'rental'} listings recorded in Great Homes.`}
              icon={<FolderOpen className="h-8 w-8 text-neutral-400" />}
              actionLabel={
                canCreate
                  ? isResale
                    ? 'Create Resale Listing'
                    : 'Create Rental Listing'
                  : undefined
              }
              onAction={canCreate ? () => router.push(createHref) : undefined}
            />
          )
        ) : (
          <>
            <AdminListingsDataTable
              mode={mode}
              items={items}
              sortBy={filterState.sortBy}
              canEdit={canEdit}
              canVerify={canVerify}
              canDelete={canDelete}
              hasCapability={hasCapability}
              actionLoadingId={actionLoadingId}
              onSortChange={handleSortChange}
              onRequestVerifyToggle={handleRequestVerifyToggle}
              onRequestTransition={handleRequestTransition}
              onRequestDelete={handleRequestDelete}
            />

            <div className="bg-white border border-neutral-200/90 rounded-xl px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-600 font-body">
              <div className="tabular-nums">
                Showing{' '}
                <strong className="font-display font-semibold text-neutral-900">
                  {rangeStart.toLocaleString('en-IN')}–{rangeEnd.toLocaleString('en-IN')}
                </strong>{' '}
                of{' '}
                <strong className="font-display font-semibold text-neutral-900">
                  {pagination.total.toLocaleString('en-IN')}
                </strong>{' '}
                {pagination.total === 1 ? 'listing' : 'listings'}
                <span className="text-neutral-400 mx-1.5">·</span>
                <span>
                  Page{' '}
                  <strong className="font-display font-semibold text-neutral-900">
                    {pagination.page}
                  </strong>{' '}
                  of{' '}
                  <strong className="font-display font-semibold text-neutral-900">
                    {pagination.totalPages}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page - 1)}
                  disabled={!pagination.hasPreviousPage || isRefreshing}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-neutral-300 bg-white text-neutral-700 rounded-lg hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-h-[38px] font-display font-medium cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="px-2.5 text-xs font-mono font-semibold text-neutral-800 tabular-nums">
                  {pagination.page} / {pagination.totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page + 1)}
                  disabled={!pagination.hasNextPage || isRefreshing}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-neutral-300 bg-white text-neutral-700 rounded-lg hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-h-[38px] font-display font-medium cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <AdminConfirmDialog
        isOpen={Boolean(confirmDialogConfig)}
        title={confirmDialogConfig?.title || ''}
        message={confirmDialogConfig?.message || ''}
        confirmLabel={confirmDialogConfig?.confirmLabel || 'Confirm'}
        isDestructive={confirmDialogConfig?.isDestructive}
        isLoading={Boolean(actionLoadingId)}
        onConfirm={executePendingAction}
        onCancel={() => {
          if (!actionLoadingId) setPendingAction(null);
        }}
      />
    </div>
  );
}
