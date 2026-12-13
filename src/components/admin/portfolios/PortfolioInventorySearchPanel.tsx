'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  PortfolioClientDto,
  PortfolioInventorySearchCandidateDto,
  PortfolioInventorySearchResultDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import {
  BEDROOM_OPTIONS,
  FURNISHING_OPTIONS,
  PORTFOLIO_ITEM_TYPE_LABELS,
  PROJECT_STAGE_OPTIONS,
  PROPERTY_TYPE_OPTIONS,
  formatInrCurrency,
  formatPropertyTypeLabel,
} from './portfolioFormatters';

type InventoryCategoryFilter = 'ALL' | 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING';
type PriceModeFilter = 'ANY' | 'SALE' | 'RENT';

export interface PrefetchedInventoryState {
  data: PortfolioInventorySearchResultDto | null;
  loading: boolean;
  error: string | null;
}

interface PortfolioInventorySearchPanelProps {
  portfolioId: string;
  client: PortfolioClientDto | null;
  portfolioItemCount: number;
  maxItems: number;
  isReadOnly: boolean;
  refreshSignal: number;
  addingSourceKey: string | null;
  prefetchedInitialInventory?: PrefetchedInventoryState;
  onRetryPrefetch?: () => void;
  onAddCandidate: (
    candidate: PortfolioInventorySearchCandidateDto,
    projectConfigurationId: string | null
  ) => Promise<void>;
}

export function PortfolioInventorySearchPanel({
  portfolioId,
  client,
  portfolioItemCount,
  maxItems,
  isReadOnly,
  refreshSignal,
  addingSourceKey,
  prefetchedInitialInventory,
  onRetryPrefetch,
  onAddCandidate,
}: PortfolioInventorySearchPanelProps) {
  const [category, setCategory] = useState<InventoryCategoryFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [location, setLocation] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const [bhk, setBhk] = useState('');
  const [priceMode, setPriceMode] = useState<PriceModeFilter>('ANY');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [projectStatus, setProjectStatus] = useState('');
  const [furnishing, setFurnishing] = useState('');
  const [brochureOnly, setBrochureOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [briefFilterActive, setBriefFilterActive] = useState(false);

  const [selectedConfigMap, setSelectedConfigMap] = useState<Record<string, string>>({});
  const [result, setResult] = useState<PortfolioInventorySearchResultDto | null>(
    prefetchedInitialInventory?.data ?? null
  );
  const [loading, setLoading] = useState(
    prefetchedInitialInventory ? prefetchedInitialInventory.loading : true
  );
  const [error, setError] = useState<string | null>(
    prefetchedInitialInventory?.error ?? null
  );

  const abortRef = useRef<AbortController | null>(null);
  const hasInteractedRef = useRef(false);

  const isDefaultQuery =
    category === 'ALL' &&
    !debouncedQuery &&
    !location &&
    !propertyType &&
    !bhk &&
    priceMode === 'ANY' &&
    !minPrice.trim() &&
    !maxPrice.trim() &&
    !projectStatus &&
    !furnishing &&
    !brochureOnly &&
    page === 1 &&
    refreshSignal === 0 &&
    !hasInteractedRef.current;

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    hasInteractedRef.current = true;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  useEffect(() => {
    if (!prefetchedInitialInventory || !isDefaultQuery) return;
    setResult(prefetchedInitialInventory.data);
    setLoading(prefetchedInitialInventory.loading);
    setError(prefetchedInitialInventory.error);
  }, [prefetchedInitialInventory, isDefaultQuery]);

  const fetchInventory = useCallback(async () => {
    if (!portfolioId) return;
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      sp.set('portfolioId', portfolioId);
      sp.set('category', category);
      sp.set('priceMode', priceMode);
      sp.set('page', String(page));
      sp.set('limit', '8');
      if (debouncedQuery) sp.set('q', debouncedQuery);
      if (location) sp.set('location', location);
      if (propertyType) sp.set('propertyType', propertyType);
      if (bhk) sp.set('bhk', bhk);
      if (minPrice.trim()) sp.set('minPrice', minPrice.trim());
      if (maxPrice.trim()) sp.set('maxPrice', maxPrice.trim());
      if (projectStatus) sp.set('projectStatus', projectStatus);
      if (furnishing) sp.set('furnishing', furnishing);
      if (brochureOnly) sp.set('brochureOnly', 'true');

      const res = await fetch(`/api/admin/portfolios/inventory/search?${sp.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        throw new Error(json?.error || 'Failed to search published inventory.');
      }
      setResult(json.data as PortfolioInventorySearchResultDto);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setError(err?.message || 'Unable to load published inventory.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    portfolioId,
    category,
    debouncedQuery,
    location,
    propertyType,
    bhk,
    priceMode,
    minPrice,
    maxPrice,
    projectStatus,
    furnishing,
    brochureOnly,
    page,
  ]);

  useEffect(() => {
    if (prefetchedInitialInventory && isDefaultQuery) {
      return;
    }
    void fetchInventory();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchInventory, refreshSignal, prefetchedInitialInventory, isDefaultQuery]);

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setCategory('ALL');
    setLocation('');
    setPropertyType('');
    setBhk('');
    setPriceMode('ANY');
    setMinPrice('');
    setMaxPrice('');
    setProjectStatus('');
    setFurnishing('');
    setBrochureOnly(false);
    setBriefFilterActive(false);
    setPage(1);
  };

  const hasClientBrief = Boolean(
    client &&
      (client.budgetMin !== null ||
        client.budgetMax !== null ||
        (client.preferredBedrooms && client.preferredBedrooms.length > 0) ||
        (client.preferredLocations && client.preferredLocations.length > 0) ||
        (client.preferredPropertyTypes && client.preferredPropertyTypes.length > 0) ||
        client.transactionIntent)
  );

  const handleToggleBriefMatch = () => {
    if (!client) return;
    if (briefFilterActive) {
      handleResetFilters();
      return;
    }

    setBriefFilterActive(true);
    setPage(1);
    if (client.transactionIntent === 'RENT') {
      setCategory('RENTAL_LISTING');
      setPriceMode('RENT');
      setMinPrice(client.budgetMin !== null ? String(Math.round(client.budgetMin)) : '');
      setMaxPrice(client.budgetMax !== null ? String(Math.round(client.budgetMax)) : '');
    } else if (client.transactionIntent === 'BUY' || client.transactionIntent === 'INVEST') {
      setCategory('ALL');
      setPriceMode('SALE');
      setMinPrice(client.budgetMin !== null ? String(Math.round(client.budgetMin)) : '');
      setMaxPrice(client.budgetMax !== null ? String(Math.round(client.budgetMax)) : '');
    } else {
      setCategory('ALL');
      setPriceMode('ANY');
      setMinPrice('');
      setMaxPrice('');
    }

    setBhk(client.preferredBedrooms?.[0] ? String(client.preferredBedrooms[0]) : '');
    setPropertyType(client.preferredPropertyTypes?.[0] || '');

    if (client.preferredLocations?.[0]) {
      const prefLocLower = client.preferredLocations[0].toLowerCase();
      const matchedLoc = result?.availableLocations.find(
        (l) =>
          l.slug.toLowerCase() === prefLocLower ||
          l.name.toLowerCase() === prefLocLower ||
          l.name.toLowerCase().includes(prefLocLower)
      );
      setLocation(matchedLoc ? matchedLoc.slug : client.preferredLocations[0]);
    }
  };

  const hasActiveFilters = Boolean(
    searchInput ||
      category !== 'ALL' ||
      location ||
      propertyType ||
      bhk ||
      priceMode !== 'ANY' ||
      minPrice ||
      maxPrice ||
      projectStatus ||
      furnishing ||
      brochureOnly
  );

  const isPortfolioFull = portfolioItemCount >= maxItems;
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;

  const categoryTabs: Array<{ key: InventoryCategoryFilter; label: string; count?: number }> = [
    { key: 'ALL', label: 'All', count: result?.countsByCategory.all },
    { key: 'PROJECT', label: 'Projects', count: result?.countsByCategory.project },
    { key: 'RESALE_LISTING', label: 'Resale', count: result?.countsByCategory.resale },
    { key: 'RENTAL_LISTING', label: 'Rental', count: result?.countsByCategory.rental },
  ];

  return (
    <div
      className="bg-white border border-neutral-200 rounded-xl flex flex-col overflow-hidden"
      data-testid="portfolio-inventory-search-panel"
    >
      {/* Panel Header */}
      <div className="px-5 py-4 border-b border-neutral-200 bg-[#FAFAF8] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold text-neutral-900">
              Published Inventory Search
            </h3>
            <p className="text-xs font-body text-neutral-500">
              Only published Projects, Resale, and Rental inventory are eligible.
            </p>
          </div>
          {hasClientBrief && (
            <button
              type="button"
              onClick={handleToggleBriefMatch}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold rounded-lg border transition-colors ${
                briefFilterActive
                  ? 'bg-[#E85D3F] text-white border-[#E85D3F]'
                  : 'bg-white text-neutral-800 border-neutral-300 hover:bg-neutral-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {briefFilterActive ? 'Brief Matched' : 'Match Client Brief'}
            </button>
          )}
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Inventory Category Filter">
          {categoryTabs.map((tab) => {
            const active = category === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setCategory(tab.key);
                  if (tab.key === 'RENTAL_LISTING' && priceMode === 'SALE') {
                    setPriceMode('RENT');
                  } else if (
                    (tab.key === 'PROJECT' || tab.key === 'RESALE_LISTING') &&
                    priceMode === 'RENT'
                  ) {
                    setPriceMode('SALE');
                  }
                  setPage(1);
                }}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-display font-semibold border transition-colors ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-neutral-300' : 'text-neutral-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by project name, builder, locality, 3 BHK..."
            aria-label="Search published inventory"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/30 focus:border-[#E85D3F]"
          />
        </div>

        {/* Compact Structured Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <select
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by locality"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          >
            <option value="">All Locations</option>
            {(result?.availableLocations || []).map((loc) => (
              <option key={loc.slug} value={loc.slug}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            value={propertyType}
            onChange={(e) => {
              setPropertyType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by property type"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          >
            <option value="">All Property Types</option>
            {PROPERTY_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={bhk}
            onChange={(e) => {
              setBhk(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by bedrooms"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          >
            <option value="">Any BHK</option>
            {BEDROOM_OPTIONS.map((b) => (
              <option key={b} value={String(b)}>
                {b === 5 ? '5+ BHK' : `${b} BHK`}
              </option>
            ))}
          </select>

          <select
            value={priceMode}
            onChange={(e) => {
              setPriceMode(e.target.value as PriceModeFilter);
              setPage(1);
            }}
            aria-label="Filter by price mode"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          >
            <option value="ANY">Price: Sale &amp; Rent</option>
            <option value="SALE">Purchase Price (Projects &amp; Resale)</option>
            <option value="RENT">Monthly Rent (Rentals)</option>
          </select>

          <input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            placeholder={priceMode === 'RENT' ? 'Min Rent (₹/mo)' : 'Min Budget (₹)'}
            aria-label="Minimum price"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          />

          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(1);
            }}
            placeholder={priceMode === 'RENT' ? 'Max Rent (₹/mo)' : 'Max Budget (₹)'}
            aria-label="Maximum price"
            className="min-h-[36px] px-2.5 py-1.5 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-800"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {(category === 'ALL' || category === 'PROJECT') && (
              <select
                value={projectStatus}
                onChange={(e) => {
                  setProjectStatus(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by project stage"
                className="min-h-[32px] px-2.5 py-1 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-700"
              >
                <option value="">Any Project Stage</option>
                {PROJECT_STAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            {(category === 'ALL' || category === 'RESALE_LISTING' || category === 'RENTAL_LISTING') && (
              <select
                value={furnishing}
                onChange={(e) => {
                  setFurnishing(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by furnishing"
                className="min-h-[32px] px-2.5 py-1 text-xs font-body bg-white border border-neutral-300 rounded-lg text-neutral-700"
              >
                <option value="">Any Furnishing</option>
                {FURNISHING_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            {(category === 'ALL' || category === 'PROJECT') && (
              <label className="inline-flex items-center gap-1.5 text-xs font-body text-neutral-700 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={brochureOnly}
                  onChange={(e) => {
                    setBrochureOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-neutral-300 text-[#E85D3F] focus:ring-[#E85D3F]"
                />
                <span>Has Brochure</span>
              </label>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-xs font-display font-semibold text-[#C94429] hover:underline"
            >
              <RotateCcw className="w-3 h-3" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Results List */}
      <div className="p-4 space-y-3 flex-1">
        {error ? (
          <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
            {error}
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-28 rounded-xl border border-neutral-200 bg-neutral-50 animate-pulse"
              />
            ))}
          </div>
        ) : !result || result.items.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-neutral-300 bg-[#FAFAF8] text-center space-y-1.5">
            <Filter className="w-6 h-6 text-neutral-400 mx-auto" />
            <p className="text-sm font-display font-semibold text-neutral-800">
              No matching published inventory found
            </p>
            <p className="text-xs font-body text-neutral-500">
              Adjust your search terms or clear filters to browse all published Projects, Resale, and Rentals.
            </p>
          </div>
        ) : (
          result.items.map((candidate) => {
            const candidateKey = `${candidate.itemType}:${candidate.sourceId}`;
            const isAdding = addingSourceKey === candidateKey;
            const selectedConfigId = selectedConfigMap[candidateKey] || '';
            const selectedConfig = selectedConfigId
              ? candidate.configurations.find((c) => c.id === selectedConfigId) || null
              : null;

            const displayPrice =
              selectedConfig && !selectedConfig.priceOnRequest && selectedConfig.price
                ? formatInrCurrency(selectedConfig.price)
                : selectedConfig?.priceOnRequest
                ? 'Price on Request'
                : candidate.displayedPriceLabel;

            const isDisabled =
              isReadOnly || candidate.alreadyInPortfolio || isPortfolioFull || isAdding;

            return (
              <div
                key={candidateKey}
                data-testid={`inventory-candidate-${candidate.itemType}-${candidate.sourceId}`}
                className="p-3.5 rounded-xl border border-neutral-200 hover:border-neutral-300 bg-white transition-colors space-y-2.5"
              >
                <div className="flex items-start gap-3">
                  {/* Thumbnail */}
                  <div className="w-20 h-16 rounded-lg overflow-hidden border border-neutral-200 bg-neutral-100 shrink-0 flex items-center justify-center">
                    {candidate.primaryPhotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={candidate.primaryPhotoUrl}
                        alt={candidate.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Building2 className="w-5 h-5 text-neutral-400" />
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-display font-bold uppercase tracking-wide border ${
                          candidate.itemType === 'PROJECT'
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : candidate.itemType === 'RESALE_LISTING'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}
                      >
                        {PORTFOLIO_ITEM_TYPE_LABELS[candidate.itemType]}
                      </span>

                      {candidate.reraVerified && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-display font-semibold text-emerald-700">
                          <ShieldCheck className="w-3 h-3" />
                          RERA
                        </span>
                      )}

                      {candidate.brochureAvailable && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-display font-semibold text-neutral-600">
                          <FileText className="w-3 h-3" />
                          Brochure
                        </span>
                      )}

                      <span className="text-[10px] font-mono text-neutral-400">
                        {candidate.eligiblePhotoCount} photos
                      </span>
                    </div>

                    <h4 className="text-sm font-display font-bold text-neutral-900 leading-snug line-clamp-1">
                      {candidate.title}
                    </h4>

                    <p className="text-xs font-body text-neutral-600 truncate">
                      {[
                        candidate.localityName,
                        candidate.cityName,
                        formatPropertyTypeLabel(candidate.propertyType),
                        candidate.bhkSummary,
                        candidate.areaSummary,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  {/* Price Block */}
                  <div className="text-right shrink-0">
                    <div className="text-sm font-display font-bold text-neutral-900 tabular-nums">
                      {displayPrice}
                    </div>
                    {candidate.itemType === 'RENTAL_LISTING' &&
                      (candidate.securityDepositAmount || candidate.maintenanceAmount) && (
                        <div className="text-[10px] font-body text-neutral-500 tabular-nums mt-0.5">
                          {candidate.securityDepositAmount
                            ? `Dep ${formatInrCurrency(candidate.securityDepositAmount)}`
                            : ''}
                          {candidate.securityDepositAmount && candidate.maintenanceAmount ? ' · ' : ''}
                          {candidate.maintenanceAmount
                            ? `Maint ${formatInrCurrency(candidate.maintenanceAmount)}/mo`
                            : ''}
                        </div>
                      )}
                  </div>
                </div>

                {/* Brief match badges */}
                {candidate.briefMatch.reasons.length > 0 && (
                  <div className="text-[11px] font-body text-emerald-700 flex flex-wrap items-center gap-1.5">
                    <Check className="w-3 h-3 shrink-0" />
                    <span>{candidate.briefMatch.reasons.join(' · ')}</span>
                  </div>
                )}

                {/* Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-neutral-100">
                  {candidate.itemType === 'PROJECT' && candidate.configurations.length > 0 ? (
                    <select
                      value={selectedConfigId}
                      onChange={(e) =>
                        setSelectedConfigMap((prev) => ({
                          ...prev,
                          [candidateKey]: e.target.value,
                        }))
                      }
                      disabled={isDisabled}
                      aria-label={`Select configuration for ${candidate.title}`}
                      className="min-h-[34px] max-w-[230px] px-2.5 py-1 text-xs font-body bg-[#FAFAF8] border border-neutral-300 rounded-lg text-neutral-800 disabled:opacity-60"
                    >
                      <option value="">Project Overview (All configs)</option>
                      {candidate.configurations.map((cfg) => (
                        <option key={cfg.id} value={cfg.id}>
                          {cfg.name}
                          {cfg.price && !cfg.priceOnRequest
                            ? ` · ${formatInrCurrency(cfg.price)}`
                            : ' · PoR'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-[11px] font-mono text-neutral-400 truncate">
                      {candidate.canonicalPublicUrl}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={isDisabled}
                    onClick={() =>
                      void onAddCandidate(candidate, selectedConfigId ? selectedConfigId : null)
                    }
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold rounded-lg transition-colors shrink-0 ${
                      candidate.alreadyInPortfolio
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                        : isPortfolioFull || isReadOnly
                        ? 'bg-neutral-100 text-neutral-500 border border-neutral-200 cursor-not-allowed'
                        : 'bg-[#E85D3F] text-white hover:bg-[#D44E32] disabled:opacity-60'
                    }`}
                  >
                    {isAdding ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Adding...
                      </>
                    ) : candidate.alreadyInPortfolio ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Added
                      </>
                    ) : isPortfolioFull ? (
                      'Limit Reached (12/12)'
                    ) : isReadOnly ? (
                      'Read Only'
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Footer */}
      {result && result.total > 0 && (
        <div className="px-4 py-3 border-t border-neutral-200 bg-[#FAFAF8] flex items-center justify-between gap-2 text-xs font-body text-neutral-600">
          <span className="tabular-nums">
            Showing {(result.page - 1) * result.limit + 1}–
            {Math.min(result.page * result.limit, result.total)} of {result.total}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-neutral-300 rounded-lg text-xs font-display font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="text-xs font-mono tabular-nums px-1.5">
              {result.page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-neutral-300 rounded-lg text-xs font-display font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
