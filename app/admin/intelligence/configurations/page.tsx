'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { AdminEmptyState } from '@/src/components/admin/AdminEmptyState';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  formatIndianSqft,
  formatInrCompact,
  isConfigurationPriceOnRequest,
} from '@/src/lib/priceUtils';
import {
  AvailabilityControlModal,
  AvailabilityStatusBadge,
} from '@/src/components/admin/typologies/AvailabilityControlModal';
import {
  ConfigurationEditorModal,
  ConfigurationEditorProjectOption,
} from '@/src/components/admin/typologies/ConfigurationEditorModal';
import {
  Plus,
  Search,
  Sliders,
  Edit3,
  Trash2,
  Image as ImageIcon,
  CheckCircle2,
  RefreshCw,
  X,
  Building2,
  ExternalLink,
  TrendingUp,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  CONFIGURATION_TYPOLOGY_OPTIONS,
  ConfigurationTypology,
  formatPriceBasisLabel,
  formatPriceBasisShortLabel,
  formatStructuredTypologyDisplay,
  getDistinctConfigVariantLabel,
  resolveConfigurationTypology,
} from '@/src/domain/projects/typology';

interface ProjectInfo extends ConfigurationEditorProjectOption {
  slug: string;
  status?: string;
}

interface ConfigurationItem {
  id: string;
  projectId: string;
  projectName: string;
  projectSlug: string;
  projectPropertyType?: string;
  projectStatus?: string;
  projectLifecycleStatus?: string;
  projectPriceOnRequest?: boolean;
  developerName?: string | null;
  locationName?: string | null;
  name: string;
  typology?: ConfigurationTypology;
  bedroomCount?: number | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  price: number;
  priceOnRequest?: boolean;
  priceBasis: 'CARPET_AREA' | 'BUILT_UP_AREA' | 'SUPER_BUILT_UP_AREA';
  effectivePricePerSqft: number;
  floorPlanMediaId?: string | null;
  floorPlanCount: number;
  hasFloorPlan: boolean;
  availability: string;
  availabilityRecordId?: string | null;
  availabilityLastVerifiedAt?: string | null;
  availabilityUpdatedByStaffId?: string | null;
  availabilityUpdatedByStaffName?: string | null;
  availabilityInternalNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DirectoryStats {
  totalConfigs: number;
  totalProjects: number;
  withFloorPlans: number;
  pricedCount: number;
  porCount: number;
  availableCount: number;
  avgEffectiveRate: number;
}

interface DirectoryPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

const EMPTY_STATS: DirectoryStats = {
  totalConfigs: 0,
  totalProjects: 0,
  withFloorPlans: 0,
  pricedCount: 0,
  porCount: 0,
  availableCount: 0,
  avgEffectiveRate: 0,
};

export default function AdminConfigurationsDirectoryPage() {
  const [configurations, setConfigurations] = useState<ConfigurationItem[]>([]);
  const [projectsList, setProjectsList] = useState<ProjectInfo[]>([]);
  const [stats, setStats] = useState<DirectoryStats>(EMPTY_STATS);
  const [allCount, setAllCount] = useState<number>(0);
  const [pagination, setPagination] = useState<DirectoryPagination>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters, Search & Pagination
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');
  const [selectedTypology, setSelectedTypology] = useState<string>('ALL');
  const [selectedBhk, setSelectedBhk] = useState<string>('ALL');
  const [selectedPriceBasis, setSelectedPriceBasis] = useState<string>('ALL');
  const [selectedFloorPlanFilter, setSelectedFloorPlanFilter] = useState<string>('ALL');
  const [selectedAvailabilityFilter, setSelectedAvailabilityFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('createdAt:desc');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Notifications & Modals
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [availabilityTargetItem, setAvailabilityTargetItem] = useState<ConfigurationItem | null>(null);
  const [editorState, setEditorState] = useState<{
    isOpen: boolean;
    mode: 'create' | 'edit';
    item: ConfigurationItem | null;
  }>({ isOpen: false, mode: 'create', item: null });
  const [deleteTargetItem, setDeleteTargetItem] = useState<ConfigurationItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const editingProjectId = editorState.item?.projectId;
  const editingProjectName = editorState.item?.projectName;
  const editingProjectPropertyType = editorState.item?.projectPropertyType;
  const editingProjectPriceOnRequest = editorState.item?.projectPriceOnRequest;

  const editorProjectContext = useMemo(
    () =>
      editorState.mode === 'edit' && editingProjectId && editingProjectName
        ? {
            id: editingProjectId,
            name: editingProjectName,
            propertyType: editingProjectPropertyType,
            priceOnRequest: editingProjectPriceOnRequest,
          }
        : null,
    [
      editorState.mode,
      editingProjectId,
      editingProjectName,
      editingProjectPropertyType,
      editingProjectPriceOnRequest,
    ]
  );

  const fetchSeqRef = useRef(0);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchConfigurations = useCallback(
    async (opts?: { silent?: boolean }) => {
      const seq = ++fetchSeqRef.current;
      try {
        if (!opts?.silent) {
          setIsFetching(true);
        }
        setError(null);

        const params = new URLSearchParams();
        params.set('page', String(page));
        params.set('limit', String(pageSize));
        params.set('sort', sortBy);

        if (debouncedQuery) params.set('query', debouncedQuery);
        if (selectedProjectId !== 'ALL') params.set('projectId', selectedProjectId);
        if (selectedTypology !== 'ALL') params.set('typology', selectedTypology);
        if (selectedBhk !== 'ALL') params.set('bhk', selectedBhk);
        if (selectedPriceBasis !== 'ALL') params.set('priceBasis', selectedPriceBasis);
        if (selectedFloorPlanFilter === 'WITH_FP') params.set('hasFloorPlan', 'true');
        if (selectedFloorPlanFilter === 'NO_FP') params.set('hasFloorPlan', 'false');
        if (selectedAvailabilityFilter !== 'ALL') {
          params.set('availabilityStatus', selectedAvailabilityFilter);
        }

        const res = await fetch(`/api/admin/configurations?${params.toString()}`, {
          headers: getAdminHeaders(),
          cache: 'no-store',
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.message || data.error || 'Failed to load configurations directory');
        }

        const result = await res.json();
        if (seq !== fetchSeqRef.current) return;

        setConfigurations(result.data || []);
        setProjectsList(result.projects || []);
        setAllCount(typeof result.allCount === 'number' ? result.allCount : result.total || 0);
        setStats(result.stats || EMPTY_STATS);
        setPagination(
          result.pagination || {
            page,
            limit: pageSize,
            total: result.total || 0,
            totalPages: 1,
            hasNextPage: false,
            hasPrevPage: false,
          }
        );
      } catch (err: any) {
        if (seq !== fetchSeqRef.current) return;
        setError(err.message || 'Error fetching configurations');
      } finally {
        if (seq === fetchSeqRef.current) {
          setInitialLoading(false);
          setIsFetching(false);
        }
      }
    },
    [
      page,
      pageSize,
      sortBy,
      debouncedQuery,
      selectedProjectId,
      selectedTypology,
      selectedBhk,
      selectedPriceBasis,
      selectedFloorPlanFilter,
      selectedAvailabilityFilter,
    ]
  );

  useEffect(() => {
    void fetchConfigurations();
  }, [fetchConfigurations]);

  const hasActiveFilters =
    debouncedQuery !== '' ||
    selectedProjectId !== 'ALL' ||
    selectedTypology !== 'ALL' ||
    selectedBhk !== 'ALL' ||
    selectedPriceBasis !== 'ALL' ||
    selectedFloorPlanFilter !== 'ALL' ||
    selectedAvailabilityFilter !== 'ALL';

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedProjectId('ALL');
    setSelectedTypology('ALL');
    setSelectedBhk('ALL');
    setSelectedPriceBasis('ALL');
    setSelectedFloorPlanFilter('ALL');
    setSelectedAvailabilityFilter('ALL');
    setSortBy('createdAt:desc');
    setPage(1);
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 5000);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetItem) return;
    setIsDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/projects/${deleteTargetItem.projectId}/configurations/${deleteTargetItem.id}`,
        {
          method: 'DELETE',
          headers: getAdminHeaders(),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to delete configuration');
      }

      const deletedLabel =
        deleteTargetItem.name?.trim() ||
        formatStructuredTypologyDisplay({
          bedroomCount: deleteTargetItem.bedroomCount,
          typology: resolveConfigurationTypology(
            deleteTargetItem.typology,
            deleteTargetItem.projectPropertyType
          ),
        });

      setDeleteTargetItem(null);
      showToast(`Deleted configuration "${deletedLabel}" from ${deleteTargetItem.projectName}.`);
      await fetchConfigurations({ silent: true });
    } catch (err: any) {
      setActionError(err.message || 'Failed to delete configuration.');
      setDeleteTargetItem(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const fpPercentage =
    stats.totalConfigs > 0 ? Math.round((stats.withFloorPlans / stats.totalConfigs) * 100) : 0;
  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <div className="space-y-6 pb-12">
      <AdminPageHeader
        title="Project Configurations & Floor Plans"
        description="Master directory for structured unit typologies, bedroom counts, area specifications, pricing valuation, and floor plan coverage across all projects."
        breadcrumbs={[
          { label: 'Project Intelligence', href: '/admin/intelligence/configurations' },
          { label: 'Configurations Directory' },
        ]}
        primaryAction={{
          label: 'Create Configuration',
          onClick: () => setEditorState({ isOpen: true, mode: 'create', item: null }),
          icon: <Plus className="h-4 w-4" />,
        }}
      />

      {/* Toast & Action Error Banners */}
      {toastMessage && (
        <div className="mx-4 sm:mx-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <span className="text-sm font-display font-medium">{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 p-1 min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="mx-4 sm:mx-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0" />
            <span className="text-sm font-body">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-600 hover:text-rose-800 p-1 min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="px-4 sm:px-6 space-y-6">
        {initialLoading ? (
          <AdminLoadingState message="Loading global configurations directory..." />
        ) : error ? (
          <AdminErrorState
            title="Failed to Load Configurations Directory"
            error={error}
            onRetry={() => void fetchConfigurations()}
          />
        ) : (
          <>
            {/* KPI Summary Cards (Server-Aggregated Across All Matching Results) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 flex items-center justify-between">
                <div>
                  <p className="text-xs font-display font-semibold text-neutral-500 uppercase tracking-wider">
                    {hasActiveFilters ? 'Matching Configurations' : 'Total Configurations'}
                  </p>
                  <p className="text-2xl font-mono font-bold text-neutral-900 mt-1 tabular-nums">
                    {stats.totalConfigs.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-neutral-500 font-body mt-1">
                    {hasActiveFilters
                      ? `Out of ${allCount.toLocaleString('en-IN')} total`
                      : `${stats.pricedCount} priced · ${stats.porCount} PoR`}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-neutral-100 text-neutral-700">
                  <Sliders className="h-5 w-5" />
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 flex items-center justify-between">
                <div>
                  <p className="text-xs font-display font-semibold text-neutral-500 uppercase tracking-wider">
                    Avg Effective Rate
                  </p>
                  <p className="text-2xl font-mono font-bold text-neutral-900 mt-1 tabular-nums">
                    {stats.avgEffectiveRate > 0
                      ? `₹${stats.avgEffectiveRate.toLocaleString('en-IN')}`
                      : '—'}
                  </p>
                  <p className="text-xs text-neutral-500 font-body mt-1">
                    Per sq.ft. · PoR units excluded
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 text-amber-600">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 flex items-center justify-between">
                <div>
                  <p className="text-xs font-display font-semibold text-neutral-500 uppercase tracking-wider">
                    Floor Plan Coverage
                  </p>
                  <p className="text-2xl font-mono font-bold text-neutral-900 mt-1 tabular-nums">
                    {fpPercentage}%
                  </p>
                  <p className="text-xs text-neutral-500 font-body mt-1">
                    {stats.withFloorPlans} of {stats.totalConfigs} configs attached
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600">
                  <ImageIcon className="h-5 w-5" />
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-neutral-200/80 flex items-center justify-between">
                <div>
                  <p className="text-xs font-display font-semibold text-neutral-500 uppercase tracking-wider">
                    Projects Covered
                  </p>
                  <p className="text-2xl font-mono font-bold text-neutral-900 mt-1 tabular-nums">
                    {stats.totalProjects.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-neutral-500 font-body mt-1">
                    {stats.availableCount} available for New Booking
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-neutral-100 text-neutral-700">
                  <Building2 className="h-5 w-5" />
                </div>
              </div>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="p-4 rounded-2xl bg-white border border-neutral-200/80 space-y-4">
              <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                  <input
                    type="text"
                    placeholder="Search configuration, typology, project, developer or location..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="w-full pl-10 pr-10 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 text-sm font-body text-neutral-900 placeholder:text-neutral-400 focus:outline-hidden focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400 transition-all"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 p-1.5"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    aria-label="Rows per page"
                    className="px-3 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-50 text-xs font-display font-medium text-neutral-700"
                  >
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => void fetchConfigurations()}
                    disabled={isFetching}
                    className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 text-neutral-700 hover:bg-neutral-50 text-xs font-display font-semibold flex items-center justify-center gap-2 transition-all"
                    title="Reload Directory Data"
                  >
                    <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Filter Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-3 border-t border-neutral-100">
                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Project
                  </label>
                  <select
                    value={selectedProjectId}
                    onChange={(e) => {
                      setSelectedProjectId(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All Projects ({projectsList.length})</option>
                    {projectsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Typology
                  </label>
                  <select
                    value={selectedTypology}
                    onChange={(e) => {
                      setSelectedTypology(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All Typologies</option>
                    {CONFIGURATION_TYPOLOGY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    BHK Type
                  </label>
                  <select
                    value={selectedBhk}
                    onChange={(e) => {
                      setSelectedBhk(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All BHK Types</option>
                    <option value="STUDIO">Studio</option>
                    <option value="1">1 BHK</option>
                    <option value="1.5">1.5 BHK</option>
                    <option value="2">2 BHK</option>
                    <option value="2.5">2.5 BHK</option>
                    <option value="3">3 BHK</option>
                    <option value="3.5">3.5 BHK</option>
                    <option value="4">4 BHK</option>
                    <option value="4.5">4.5 BHK</option>
                    <option value="5+">5+ BHK</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Price Basis
                  </label>
                  <select
                    value={selectedPriceBasis}
                    onChange={(e) => {
                      setSelectedPriceBasis(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All Price Bases</option>
                    <option value="CARPET_AREA">Carpet Area</option>
                    <option value="BUILT_UP_AREA">Built-up Area</option>
                    <option value="SUPER_BUILT_UP_AREA">Super Built-up Area</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Floor Plan
                  </label>
                  <select
                    value={selectedFloorPlanFilter}
                    onChange={(e) => {
                      setSelectedFloorPlanFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All Floor Plans</option>
                    <option value="WITH_FP">Attached</option>
                    <option value="NO_FP">Missing</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Availability
                  </label>
                  <select
                    value={selectedAvailabilityFilter}
                    onChange={(e) => {
                      setSelectedAvailabilityFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="ALL">All Availability</option>
                    <option value="AVAILABLE">Available</option>
                    <option value="LIMITED">Limited</option>
                    <option value="ON_REQUEST">On Request</option>
                    <option value="SOLD_OUT">Sold Out</option>
                    <option value="NOT_AVAILABLE">Not Available</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-display font-semibold text-neutral-500 mb-1">
                    Sort By
                  </label>
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-neutral-200 text-xs font-body text-neutral-800 bg-neutral-50 focus:bg-white focus:outline-hidden"
                  >
                    <option value="createdAt:desc">Newest Added</option>
                    <option value="createdAt:asc">Oldest Added</option>
                    <option value="price:asc">Price: Low to High</option>
                    <option value="price:desc">Price: High to Low</option>
                    <option value="effectiveRate:asc">Rate: Low to High</option>
                    <option value="effectiveRate:desc">Rate: High to Low</option>
                    <option value="name:asc">Label: A to Z</option>
                  </select>
                </div>
              </div>

              {/* Active Filters Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100 text-xs text-neutral-500 font-body">
                <span className="tabular-nums">
                  {pagination.total === 0
                    ? '0 matching configurations'
                    : `Showing ${rangeStart}–${rangeEnd} of ${pagination.total.toLocaleString('en-IN')} configurations`}
                  {isFetching && (
                    <Loader2 className="inline-block h-3.5 w-3.5 animate-spin ml-2 text-neutral-400" />
                  )}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-neutral-900 hover:underline font-display font-semibold inline-flex items-center gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Clear All Filters</span>
                  </button>
                )}
              </div>
            </div>

            {/* Data Table (Desktop) & Card List (Mobile) */}
            {configurations.length === 0 ? (
              <AdminEmptyState
                title="No Configurations Found"
                description={
                  hasActiveFilters
                    ? 'No project configurations match your selected filter criteria. Try clearing or broadening your search filters.'
                    : 'No project configurations are currently registered.'
                }
                icon={<Sliders className="h-8 w-8 text-neutral-400" />}
                actionLabel={hasActiveFilters ? 'Clear Filters' : 'Create Configuration'}
                onAction={
                  hasActiveFilters
                    ? clearFilters
                    : () => setEditorState({ isOpen: true, mode: 'create', item: null })
                }
              />
            ) : (
              <div className="bg-white rounded-2xl border border-neutral-200/80 overflow-hidden">
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 bg-neutral-50/80 text-[11px] font-display font-bold text-neutral-500 uppercase tracking-wider">
                        <th className="py-3.5 px-4">Project</th>
                        <th className="py-3.5 px-4">Unit &amp; Label</th>
                        <th className="py-3.5 px-4">Areas (sq.ft.)</th>
                        <th className="py-3.5 px-4">Price &amp; Basis</th>
                        <th className="py-3.5 px-4">Effective Rate</th>
                        <th className="py-3.5 px-4">Floor Plan</th>
                        <th className="py-3.5 px-4">Availability</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200/60 text-sm font-body text-neutral-800">
                      {configurations.map((item) => {
                        const resolvedTypology = resolveConfigurationTypology(
                          item.typology,
                          item.projectPropertyType
                        );
                        const structuredLabel = formatStructuredTypologyDisplay({
                          bedroomCount: item.bedroomCount,
                          typology: resolvedTypology,
                        });
                        const distinctVariant = getDistinctConfigVariantLabel({
                          bedroomCount: item.bedroomCount,
                          typology: resolvedTypology,
                          name: item.name,
                        });
                        const isPor = isConfigurationPriceOnRequest(
                          { priceOnRequest: item.priceOnRequest, price: item.price },
                          { priceOnRequest: item.projectPriceOnRequest }
                        );

                        return (
                          <tr
                            key={item.id}
                            className="hover:bg-neutral-50/60 transition-colors align-top"
                          >
                            {/* Project */}
                            <td className="py-3.5 px-4">
                              <Link
                                href={`/admin/projects/${item.projectId}?tab=configs`}
                                className="font-display font-semibold text-neutral-900 hover:underline inline-flex items-center gap-1.5 group/link"
                              >
                                <span className="truncate max-w-[180px]">{item.projectName}</span>
                                <ExternalLink className="h-3 w-3 text-neutral-400 opacity-0 group-hover/link:opacity-100 transition-opacity shrink-0" />
                              </Link>
                              <div className="text-xs text-neutral-500 flex items-center gap-1.5 mt-0.5">
                                {item.developerName && (
                                  <span className="truncate max-w-[110px]">{item.developerName}</span>
                                )}
                                {item.developerName && item.locationName && <span>·</span>}
                                {item.locationName && (
                                  <span className="truncate max-w-[110px]">{item.locationName}</span>
                                )}
                              </div>
                            </td>

                            {/* Structured Unit Identity + Deduplicated Custom Variant */}
                            <td className="py-3.5 px-4">
                              <div className="font-display font-bold text-neutral-900 text-sm leading-snug">
                                {structuredLabel}
                              </div>
                              {distinctVariant && (
                                <div className="text-xs text-neutral-500 font-body mt-0.5 truncate max-w-[180px]">
                                  {distinctVariant}
                                </div>
                              )}
                            </td>

                            {/* Areas */}
                            <td className="py-3.5 px-4">
                              <div className="space-y-0.5 text-xs font-mono tabular-nums">
                                {item.carpetArea ? (
                                  <div
                                    className={
                                      item.priceBasis === 'CARPET_AREA'
                                        ? 'font-semibold text-neutral-900'
                                        : 'text-neutral-600'
                                    }
                                  >
                                    <span className="font-body text-neutral-400">Carpet:</span>{' '}
                                    {formatIndianSqft(item.carpetArea)}
                                  </div>
                                ) : null}
                                {item.builtUpArea ? (
                                  <div
                                    className={
                                      item.priceBasis === 'BUILT_UP_AREA'
                                        ? 'font-semibold text-neutral-900'
                                        : 'text-neutral-500'
                                    }
                                  >
                                    <span className="font-body text-neutral-400">Built-up:</span>{' '}
                                    {formatIndianSqft(item.builtUpArea)}
                                  </div>
                                ) : null}
                                {item.superBuiltUpArea ? (
                                  <div
                                    className={
                                      item.priceBasis === 'SUPER_BUILT_UP_AREA'
                                        ? 'font-semibold text-neutral-900'
                                        : 'text-neutral-500'
                                    }
                                  >
                                    <span className="font-body text-neutral-400">Super:</span>{' '}
                                    {formatIndianSqft(item.superBuiltUpArea)}
                                  </div>
                                ) : null}
                                {!item.carpetArea && !item.builtUpArea && !item.superBuiltUpArea && (
                                  <span className="text-neutral-400">—</span>
                                )}
                              </div>
                            </td>

                            {/* Price & Basis */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {isPor ? (
                                <div className="space-y-1">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-display font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                    {item.projectPriceOnRequest && !item.priceOnRequest
                                      ? 'Project PoR'
                                      : 'Price on Request'}
                                  </span>
                                  {item.price > 0 && (
                                    <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                                      Internal ref: {formatInrCompact(item.price)}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="font-mono font-bold text-neutral-900 tabular-nums">
                                  {formatInrCompact(item.price)}
                                </div>
                              )}
                              <div className="text-[11px] text-neutral-500 font-body mt-0.5">
                                Basis: {formatPriceBasisShortLabel(item.priceBasis)}
                              </div>
                            </td>

                            {/* Effective Rate */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {isPor ? (
                                <div>
                                  <span className="text-xs font-display font-medium text-neutral-500">
                                    Hidden (PoR)
                                  </span>
                                  {item.effectivePricePerSqft > 0 && (
                                    <div className="text-[11px] text-neutral-400 font-mono tabular-nums mt-0.5">
                                      Ref: ₹{item.effectivePricePerSqft.toLocaleString('en-IN')}/sq.ft.
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div>
                                  <div className="font-mono font-semibold text-neutral-900 tabular-nums">
                                    {item.effectivePricePerSqft > 0
                                      ? `₹${item.effectivePricePerSqft.toLocaleString('en-IN')}`
                                      : '—'}
                                  </div>
                                  <div className="text-[11px] text-neutral-400 font-body">
                                    per sq.ft. ({formatPriceBasisShortLabel(item.priceBasis)})
                                  </div>
                                </div>
                              )}
                            </td>

                            {/* Floor Plan Coverage */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {item.hasFloorPlan ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                  <span className="tabular-nums">
                                    {item.floorPlanCount}{' '}
                                    {item.floorPlanCount === 1 ? 'Plan' : 'Plans'}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs font-display font-medium text-amber-700">
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                  <span>Missing</span>
                                </span>
                              )}
                            </td>

                            {/* Availability */}
                            <td className="py-3.5 px-4">
                              <div className="space-y-1">
                                <AvailabilityStatusBadge status={item.availability} />
                                {item.availabilityLastVerifiedAt && (
                                  <div className="text-[10px] text-neutral-400 font-mono leading-tight">
                                    {new Date(item.availabilityLastVerifiedAt).toLocaleDateString(
                                      'en-IN'
                                    )}
                                    {item.availabilityUpdatedByStaffName
                                      ? ` · ${item.availabilityUpdatedByStaffName}`
                                      : ''}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Row Actions */}
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditorState({ isOpen: true, mode: 'edit', item })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-800 text-xs font-display font-semibold transition"
                                  title="Edit configuration"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAvailabilityTargetItem(item)}
                                  className="inline-flex items-center px-2.5 py-1.5 min-h-[36px] rounded-lg border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 text-xs font-display font-semibold transition"
                                >
                                  Availability
                                </button>
                                <Link
                                  href={`/admin/projects/${item.projectId}?tab=configs&editConfigId=${item.id}`}
                                  className="inline-flex items-center justify-center p-2 min-w-[36px] min-h-[36px] rounded-lg border border-neutral-200 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition"
                                  title="Open in Project Admin"
                                  aria-label={`Open ${item.projectName} configuration in Project Admin`}
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTargetItem(item)}
                                  className="inline-flex items-center justify-center p-2 min-w-[36px] min-h-[36px] rounded-lg border border-neutral-200 text-neutral-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                                  title="Delete configuration"
                                  aria-label="Delete configuration"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Responsive Mobile Card Stack */}
                <div className="md:hidden divide-y divide-neutral-200">
                  {configurations.map((item) => {
                    const resolvedTypology = resolveConfigurationTypology(
                      item.typology,
                      item.projectPropertyType
                    );
                    const structuredLabel = formatStructuredTypologyDisplay({
                      bedroomCount: item.bedroomCount,
                      typology: resolvedTypology,
                    });
                    const distinctVariant = getDistinctConfigVariantLabel({
                      bedroomCount: item.bedroomCount,
                      typology: resolvedTypology,
                      name: item.name,
                    });
                    const isPor = isConfigurationPriceOnRequest(
                      { priceOnRequest: item.priceOnRequest, price: item.price },
                      { priceOnRequest: item.projectPriceOnRequest }
                    );

                    return (
                      <div key={item.id} className="p-4 space-y-3 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/admin/projects/${item.projectId}?tab=configs`}
                              className="text-xs font-display font-semibold text-neutral-500 hover:text-neutral-900 hover:underline block truncate"
                            >
                              {item.projectName}
                            </Link>
                            <h4 className="text-base font-display font-bold text-neutral-900 mt-0.5">
                              {structuredLabel}
                            </h4>
                            {distinctVariant && (
                              <p className="text-xs text-neutral-500 font-body">{distinctVariant}</p>
                            )}
                          </div>
                          <AvailabilityStatusBadge status={item.availability} />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-neutral-50 border border-neutral-200/70 text-xs">
                          <div>
                            <span className="text-[10px] font-display uppercase tracking-wider text-neutral-500 block">
                              Price ({formatPriceBasisShortLabel(item.priceBasis)})
                            </span>
                            {isPor ? (
                              <div className="mt-0.5">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-display font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  {item.projectPriceOnRequest && !item.priceOnRequest
                                    ? 'Project PoR'
                                    : 'Price on Request'}
                                </span>
                                {item.price > 0 && (
                                  <span className="block text-[11px] font-mono text-neutral-500 mt-0.5">
                                    Ref: {formatInrCompact(item.price)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="font-mono font-bold text-sm text-neutral-900 tabular-nums block mt-0.5">
                                {formatInrCompact(item.price)}
                              </span>
                            )}
                          </div>
                          <div>
                            <span className="text-[10px] font-display uppercase tracking-wider text-neutral-500 block">
                              Effective Rate
                            </span>
                            <span className="font-mono font-semibold text-neutral-800 tabular-nums block mt-0.5">
                              {isPor
                                ? 'Hidden (PoR)'
                                : item.effectivePricePerSqft > 0
                                ? `₹${item.effectivePricePerSqft.toLocaleString('en-IN')}/sq.ft.`
                                : '—'}
                            </span>
                            <span className="text-[10px] text-neutral-400 font-body block">
                              {item.hasFloorPlan
                                ? `${item.floorPlanCount} floor ${
                                    item.floorPlanCount === 1 ? 'plan' : 'plans'
                                  }`
                                : 'No floor plan'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-neutral-600">
                          {item.carpetArea && (
                            <span>
                              Carpet: <strong className="text-neutral-900">{formatIndianSqft(item.carpetArea)}</strong> sq.ft.
                            </span>
                          )}
                          {item.builtUpArea && (
                            <span>
                              Built-up: <strong className="text-neutral-900">{formatIndianSqft(item.builtUpArea)}</strong> sq.ft.
                            </span>
                          )}
                          {item.superBuiltUpArea && (
                            <span>
                              Super: <strong className="text-neutral-900">{formatIndianSqft(item.superBuiltUpArea)}</strong> sq.ft.
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditorState({ isOpen: true, mode: 'edit', item })}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-300 bg-white text-neutral-900 text-xs font-display font-semibold"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAvailabilityTargetItem(item)}
                            className="min-h-[44px] inline-flex items-center justify-center px-3 py-2 rounded-xl border border-neutral-200 bg-neutral-100 text-neutral-800 text-xs font-display font-semibold"
                          >
                            Availability
                          </button>
                          <Link
                            href={`/admin/projects/${item.projectId}?tab=configs&editConfigId=${item.id}`}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 text-neutral-700 text-xs font-display font-medium"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Project View</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeleteTargetItem(item)}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-display font-semibold"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Server-Side Pagination Footer */}
                <div className="px-4 py-3.5 border-t border-neutral-200 bg-neutral-50/70 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <p className="text-xs text-neutral-600 font-body tabular-nums">
                    Showing <strong className="font-semibold text-neutral-900">{rangeStart}–{rangeEnd}</strong> of{' '}
                    <strong className="font-semibold text-neutral-900">
                      {pagination.total.toLocaleString('en-IN')}
                    </strong>{' '}
                    configurations · Page {pagination.page} of {pagination.totalPages}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!pagination.hasPrevPage || isFetching}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[44px] rounded-xl border border-neutral-200 bg-white hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-display font-semibold text-neutral-800 transition"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      disabled={!pagination.hasNextPage || isFetching}
                      onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[44px] rounded-xl border border-neutral-200 bg-white hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-display font-semibold text-neutral-800 transition"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Unified Create / Edit Configuration Modal */}
      <ConfigurationEditorModal
        isOpen={editorState.isOpen}
        mode={editorState.mode}
        project={editorProjectContext}
        projectsList={projectsList}
        initialConfig={editorState.item}
        onClose={() => setEditorState({ isOpen: false, mode: 'create', item: null })}
        onSaved={async (saved, savedMode) => {
          const label =
            saved?.name?.trim() ||
            formatStructuredTypologyDisplay({
              bedroomCount: saved?.bedroomCount,
              typology: saved?.typology,
            });
          showToast(
            savedMode === 'create'
              ? `Configuration "${label}" created successfully.`
              : `Configuration "${label}" updated successfully.`
          );
          await fetchConfigurations({ silent: true });
        }}
      />

      {/* Delete Confirmation Dialog */}
      <AdminConfirmDialog
        isOpen={Boolean(deleteTargetItem)}
        title="Delete Configuration?"
        message={
          deleteTargetItem
            ? `Permanently delete "${
                deleteTargetItem.name?.trim() ||
                formatStructuredTypologyDisplay({
                  bedroomCount: deleteTargetItem.bedroomCount,
                  typology: resolveConfigurationTypology(
                    deleteTargetItem.typology,
                    deleteTargetItem.projectPropertyType
                  ),
                })
              }" from ${deleteTargetItem.projectName}? Attached floor plan links will be removed.`
            : ''
        }
        confirmLabel="Delete Configuration"
        cancelLabel="Cancel"
        isDestructive={true}
        isLoading={isDeleting}
        onCancel={() => setDeleteTargetItem(null)}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />

      {/* New Booking Availability Control Modal */}
      {availabilityTargetItem && (
        <AvailabilityControlModal
          isOpen={Boolean(availabilityTargetItem)}
          onClose={() => setAvailabilityTargetItem(null)}
          projectId={availabilityTargetItem.projectId}
          projectName={availabilityTargetItem.projectName}
          projectLifecycleStatus={availabilityTargetItem.projectLifecycleStatus}
          projectStatus={availabilityTargetItem.projectStatus}
          configuration={availabilityTargetItem}
          source="ADMIN_CONFIG_DIRECTORY_UI"
          onSaved={async (_updatedStatus, message) => {
            showToast(message);
            await fetchConfigurations({ silent: true });
          }}
        />
      )}
    </div>
  );
}
