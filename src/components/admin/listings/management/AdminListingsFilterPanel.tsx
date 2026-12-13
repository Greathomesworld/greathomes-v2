'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownUp,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ADMIN_BHK_FILTER_OPTIONS,
  ADMIN_PAGE_SIZE_OPTIONS,
  ADMIN_RENTAL_SORT_OPTIONS,
  ADMIN_RESALE_SORT_OPTIONS,
  CANONICAL_FURNISHING_STATUSES,
  CANONICAL_LIFECYCLE_STATUSES,
  CANONICAL_LISTING_PARTY_TYPES,
  CANONICAL_PROPERTY_TYPES,
  CANONICAL_VERIFICATION_STATUSES,
  type AdminListingMode,
  type AdminListingSortBy,
  type AdminListingTableFilterState,
} from '@/src/domain/projects/adminListingListContract';
import { CONFIGURATION_TYPOLOGIES } from '@/src/domain/projects/typology';
import { formatEnumLabel } from '../listingDetailFormatters';
import { getActiveFilterChips, type ActiveFilterChip } from './listingManagementFormatters';

export interface LookupOption {
  id: string;
  name: string;
}

interface AdminListingsFilterPanelProps {
  mode: AdminListingMode;
  state: AdminListingTableFilterState;
  searchInput: string;
  canViewPrivateContacts: boolean;
  locations: LookupOption[];
  projects: LookupOption[];
  totalResults: number;
  isRefreshing: boolean;
  priceRangeError?: string | null;
  onSearchInputChange: (val: string) => void;
  onPatchFilter: (patch: Partial<AdminListingTableFilterState>) => void;
  onRemoveChip: (chip: ActiveFilterChip) => void;
  onResetFilters: () => void;
}

export function AdminListingsFilterPanel({
  mode,
  state,
  searchInput,
  canViewPrivateContacts,
  locations,
  projects,
  totalResults,
  isRefreshing,
  priceRangeError,
  onSearchInputChange,
  onPatchFilter,
  onRemoveChip,
  onResetFilters,
}: AdminListingsFilterPanelProps) {
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      state.typology !== 'ALL' ||
        state.furnishing !== 'ALL' ||
        state.listingPartyType !== 'ALL' ||
        state.locationId !== 'ALL' ||
        state.projectId !== 'ALL' ||
        state.projectLink !== 'ALL' ||
        state.minAmount.trim() !== '' ||
        state.maxAmount.trim() !== ''
    )
  );

  const isResale = mode === 'RESALE';
  const isPlotSelected = state.propertyType === 'PLOT' || state.typology === 'PLOT';
  const sortOptions = isResale ? ADMIN_RESALE_SORT_OPTIONS : ADMIN_RENTAL_SORT_OPTIONS;

  const activeChips = getActiveFilterChips(state, mode, { locations, projects });
  const advancedFilterCount = [
    state.typology !== 'ALL',
    !isPlotSelected && state.furnishing !== 'ALL',
    state.listingPartyType !== 'ALL',
    state.locationId !== 'ALL',
    state.projectId !== 'ALL',
    state.projectLink !== 'ALL',
    state.minAmount.trim() !== '' || state.maxAmount.trim() !== '',
  ].filter(Boolean).length;

  const searchPlaceholder = canViewPrivateContacts
    ? 'Search by listing ID, headline, project, locality, type, or owner name...'
    : 'Search by listing ID, headline, project, locality, or property type...';

  return (
    <div className="bg-white border border-neutral-200/90 rounded-xl p-4 sm:p-5 space-y-4">
      {/* Row 1: Context Switcher + Search + Sort + Page Size */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3">
        <nav
          aria-label="Listing context switcher"
          className="inline-flex items-center p-1 bg-[#F4F3EF] rounded-lg border border-neutral-200/80 shrink-0 self-start"
        >
          <Link
            href="/admin/listings/resale"
            className={`px-3.5 py-2 rounded-md text-xs font-semibold font-display transition-colors whitespace-nowrap min-h-[36px] inline-flex items-center ${
              isResale
                ? 'bg-white text-neutral-900 shadow-2xs border border-neutral-200/70'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            Resale Listings
          </Link>
          <Link
            href="/admin/listings/rent"
            className={`px-3.5 py-2 rounded-md text-xs font-semibold font-display transition-colors whitespace-nowrap min-h-[36px] inline-flex items-center ${
              !isResale
                ? 'bg-white text-neutral-900 shadow-2xs border border-neutral-200/70'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            Rental Listings
          </Link>
        </nav>

        <div className="relative flex-1 min-w-0">
          <Search
            className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={`Search ${isResale ? 'resale' : 'rental'} listings`}
            maxLength={120}
            className="w-full pl-10 pr-9 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent font-body text-neutral-900 placeholder:text-neutral-400 min-h-[42px]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInputChange('')}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 rounded cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <ArrowDownUp className="h-3.5 w-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
            <label htmlFor="admin-listings-sort" className="sr-only">
              Sort listings
            </label>
            <select
              id="admin-listings-sort"
              value={state.sortBy}
              onChange={(e) =>
                onPatchFilter({ sortBy: e.target.value as AdminListingSortBy, page: 1 })
              }
              className="px-3 py-2 text-xs font-medium bg-white border border-neutral-300 rounded-lg text-neutral-800 font-display focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[42px] cursor-pointer"
            >
              {sortOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="admin-listings-pagesize" className="sr-only">
              Rows per page
            </label>
            <select
              id="admin-listings-pagesize"
              value={String(state.pageSize)}
              onChange={(e) =>
                onPatchFilter({
                  pageSize: Number.parseInt(e.target.value, 10) || 15,
                  page: 1,
                })
              }
              className="px-2.5 py-2 text-xs font-medium bg-white border border-neutral-300 rounded-lg text-neutral-700 font-display focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[42px] cursor-pointer tabular-nums"
            >
              {ADMIN_PAGE_SIZE_OPTIONS.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} / page
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            aria-expanded={showAdvanced}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold font-display border transition-colors min-h-[42px] cursor-pointer whitespace-nowrap ${
              showAdvanced || advancedFilterCount > 0
                ? 'bg-[#FFF5F2] text-accent border-accent/40'
                : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>More Filters</span>
            {advancedFilterCount > 0 && (
              <span className="font-mono tabular-nums text-[11px]">({advancedFilterCount})</span>
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Core Operational Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-neutral-100">
        <div className="space-y-1">
          <label
            htmlFor="filter-lifecycle-status"
            className="block text-[11px] font-semibold text-neutral-600 font-display"
          >
            Listing Status
          </label>
          <select
            id="filter-lifecycle-status"
            value={state.lifecycleStatus}
            onChange={(e) => onPatchFilter({ lifecycleStatus: e.target.value, page: 1 })}
            className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
          >
            <option value="ALL">All Statuses</option>
            {CANONICAL_LIFECYCLE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st === 'SOLD_RENTED' ? (isResale ? 'Sold' : 'Rented') : formatEnumLabel(st)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="filter-verification-status"
            className="block text-[11px] font-semibold text-neutral-600 font-display"
          >
            Verification
          </label>
          <select
            id="filter-verification-status"
            value={state.verificationStatus}
            onChange={(e) => onPatchFilter({ verificationStatus: e.target.value, page: 1 })}
            className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
          >
            <option value="ALL">All Verification</option>
            {CANONICAL_VERIFICATION_STATUSES.map((v) => (
              <option key={v} value={v}>
                {formatEnumLabel(v)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="filter-property-type"
            className="block text-[11px] font-semibold text-neutral-600 font-display"
          >
            Property Type
          </label>
          <select
            id="filter-property-type"
            value={state.propertyType}
            onChange={(e) => {
              const nextType = e.target.value;
              onPatchFilter({
                propertyType: nextType,
                ...(nextType === 'PLOT' ? { bhk: 'ALL', furnishing: 'ALL' } : {}),
                page: 1,
              });
            }}
            className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
          >
            <option value="ALL">All Property Types</option>
            {CANONICAL_PROPERTY_TYPES.map((pt) => (
              <option key={pt} value={pt}>
                {formatEnumLabel(pt)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="filter-bhk"
            className="block text-[11px] font-semibold text-neutral-600 font-display"
          >
            BHK
          </label>
          <select
            id="filter-bhk"
            value={isPlotSelected ? 'ALL' : state.bhk}
            disabled={isPlotSelected}
            onChange={(e) => onPatchFilter({ bhk: e.target.value, page: 1 })}
            className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer disabled:bg-neutral-50 disabled:text-neutral-400 disabled:cursor-not-allowed"
          >
            <option value="ALL">
              {isPlotSelected ? 'Not applicable for Plots' : 'All BHKs'}
            </option>
            {!isPlotSelected &&
              ADMIN_BHK_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Row 3: Expandable Advanced Filters */}
      {showAdvanced && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-neutral-100">
          <div className="space-y-1">
            <label
              htmlFor="filter-typology"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Typology
            </label>
            <select
              id="filter-typology"
              value={state.typology}
              onChange={(e) => {
                const nextTypo = e.target.value;
                onPatchFilter({
                  typology: nextTypo,
                  ...(nextTypo === 'PLOT' || nextTypo === 'STUDIO' ? { bhk: 'ALL' } : {}),
                  ...(nextTypo === 'PLOT' ? { furnishing: 'ALL' } : {}),
                  page: 1,
                });
              }}
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
            >
              <option value="ALL">All Typologies</option>
              {CONFIGURATION_TYPOLOGIES.map((t) => (
                <option key={t} value={t}>
                  {formatEnumLabel(t)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-locality"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Locality
            </label>
            <select
              id="filter-locality"
              value={state.locationId}
              onChange={(e) => onPatchFilter({ locationId: e.target.value, page: 1 })}
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
            >
              <option value="ALL">All Localities</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-project"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Project
            </label>
            <select
              id="filter-project"
              value={state.projectId}
              onChange={(e) =>
                onPatchFilter({
                  projectId: e.target.value,
                  ...(e.target.value !== 'ALL' ? { projectLink: 'ALL' } : {}),
                  page: 1,
                })
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
            >
              <option value="ALL">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-furnishing"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Furnishing
            </label>
            <select
              id="filter-furnishing"
              value={isPlotSelected ? 'ALL' : state.furnishing}
              disabled={isPlotSelected}
              onChange={(e) => onPatchFilter({ furnishing: e.target.value, page: 1 })}
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer disabled:bg-neutral-50 disabled:text-neutral-400 disabled:cursor-not-allowed"
            >
              <option value="ALL">
                {isPlotSelected ? 'Not applicable for Plots' : 'All Furnishing'}
              </option>
              {!isPlotSelected &&
                CANONICAL_FURNISHING_STATUSES.map((f) => (
                  <option key={f} value={f}>
                    {formatEnumLabel(f)}
                  </option>
                ))}
            </select>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <span className="block text-[11px] font-semibold text-neutral-600 font-display">
              {isResale ? 'Expected Price Range (₹)' : 'Monthly Rent Range (₹ / month)'}
            </span>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={state.minAmount}
                onChange={(e) => onPatchFilter({ minAmount: e.target.value, page: 1 })}
                placeholder={isResale ? 'Min ₹ (e.g. 5000000)' : 'Min ₹ (e.g. 15000)'}
                aria-label={isResale ? 'Minimum expected price' : 'Minimum monthly rent'}
                className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-mono tabular-nums focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px]"
              />
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={state.maxAmount}
                onChange={(e) => onPatchFilter({ maxAmount: e.target.value, page: 1 })}
                placeholder={isResale ? 'Max ₹ (e.g. 25000000)' : 'Max ₹ (e.g. 80000)'}
                aria-label={isResale ? 'Maximum expected price' : 'Maximum monthly rent'}
                className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-mono tabular-nums focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px]"
              />
            </div>
            {priceRangeError && (
              <p className="text-[11px] text-rose-600 font-body">{priceRangeError}</p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-party"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Listing Party
            </label>
            <select
              id="filter-party"
              value={state.listingPartyType}
              onChange={(e) => onPatchFilter({ listingPartyType: e.target.value, page: 1 })}
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
            >
              <option value="ALL">All Parties</option>
              {CANONICAL_LISTING_PARTY_TYPES.map((p) => (
                <option key={p} value={p}>
                  {p === 'OWNER' ? 'Owner Listed' : 'Listing Partner'}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="filter-project-link"
              className="block text-[11px] font-semibold text-neutral-600 font-display"
            >
              Project Linkage
            </label>
            <select
              id="filter-project-link"
              value={state.projectLink}
              onChange={(e) =>
                onPatchFilter({
                  projectLink: e.target.value,
                  ...(e.target.value === 'UNLINKED' ? { projectId: 'ALL' } : {}),
                  page: 1,
                })
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800 font-body focus:outline-hidden focus:ring-2 focus:ring-accent/30 focus:border-accent min-h-[38px] cursor-pointer"
            >
              <option value="ALL">All (Linked &amp; Standalone)</option>
              <option value="LINKED">Linked to Project</option>
              <option value="UNLINKED">Standalone / Unlinked</option>
            </select>
          </div>
        </div>
      )}

      {/* Row 4: Result Summary & Active Filter Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-neutral-100">
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 font-body">
          <span className="font-display font-semibold text-neutral-900 tabular-nums">
            {totalResults.toLocaleString('en-IN')}{' '}
            {totalResults === 1 ? 'listing' : 'listings'}
          </span>
          {isRefreshing && <span className="text-neutral-500">· Updating…</span>}

          {activeChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 ml-1" aria-label="Active filters">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => onRemoveChip(chip)}
                  title={`Remove ${chip.label} filter`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#F4F3EF] text-neutral-800 hover:bg-neutral-200/80 border border-neutral-200/90 transition-colors cursor-pointer"
                >
                  <span className="text-neutral-500">{chip.label}:</span>
                  <span className="font-display font-semibold">{chip.valueLabel}</span>
                  <X className="h-3 w-3 text-neutral-500" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>

        {activeChips.length > 0 && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 text-xs font-semibold font-display text-accent hover:text-accent/80 px-2.5 py-1.5 rounded-md hover:bg-[#FFF5F2] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Filters</span>
          </button>
        )}
      </div>
    </div>
  );
}
