'use client';

import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, RotateCcw, Search, X } from 'lucide-react';
import { getLucideIconByKey } from '@/src/components/amenities/amenityIconRegistry';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
  normalizeAmenityCategory,
  type CanonicalAmenityCategory,
} from '@/src/domain/amenities/amenityTaxonomy';
import type { SubmissionPropertyType } from '@/src/domain/propertySubmission/validation';

export interface StandaloneAmenityCatalogOption {
  id: string;
  slug: string;
  canonicalSlug?: string;
  name: string;
  category: string;
  icon?: string | null;
  applicablePropertyTypes: readonly SubmissionPropertyType[];
}

export interface StandaloneAmenitySelectorProps {
  amenitiesCatalog: ReadonlyArray<StandaloneAmenityCatalogOption>;
  propertyType: SubmissionPropertyType;
  selectedSlugs: ReadonlyArray<string>;
  onChangeSelectedSlugs: (nextSlugs: string[]) => void;
  disabled?: boolean;
}

export function StandaloneAmenitySelector({
  amenitiesCatalog,
  propertyType,
  selectedSlugs,
  onChangeSelectedSlugs,
  disabled = false,
}: StandaloneAmenitySelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'ALL' | CanonicalAmenityCategory>('ALL');

  const applicableAmenities = useMemo(() => {
    return amenitiesCatalog
      .filter((item) => item.applicablePropertyTypes.includes(propertyType))
      .map((item) => ({
        ...item,
        normalizedCategory: normalizeAmenityCategory(item.category, 'GENERAL'),
      }));
  }, [amenitiesCatalog, propertyType]);

  const selectedSet = useMemo(() => new Set(selectedSlugs), [selectedSlugs]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: applicableAmenities.length };
    for (const cat of CANONICAL_AMENITY_CATEGORIES) {
      counts[cat] = 0;
    }
    for (const item of applicableAmenities) {
      counts[item.normalizedCategory] = (counts[item.normalizedCategory] ?? 0) + 1;
    }
    return counts;
  }, [applicableAmenities]);

  const selectedCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of applicableAmenities) {
      if (selectedSet.has(item.slug)) {
        counts[item.normalizedCategory] = (counts[item.normalizedCategory] ?? 0) + 1;
      }
    }
    return counts;
  }, [applicableAmenities, selectedSet]);

  const filteredAmenities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applicableAmenities.filter((item) => {
      if (activeCategory !== 'ALL' && item.normalizedCategory !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const catLabel = CANONICAL_AMENITY_CATEGORY_LABELS[item.normalizedCategory].toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.normalizedCategory.toLowerCase().includes(q) ||
        catLabel.includes(q)
      );
    });
  }, [applicableAmenities, activeCategory, searchQuery]);

  const groupedByCategory = useMemo(() => {
    const categoriesToRender =
      activeCategory === 'ALL' ? CANONICAL_AMENITY_CATEGORIES : [activeCategory];
    return categoriesToRender
      .map((cat) => {
        const items = filteredAmenities.filter((item) => item.normalizedCategory === cat);
        return {
          category: cat,
          label: CANONICAL_AMENITY_CATEGORY_LABELS[cat],
          items,
        };
      })
      .filter((group) => group.items.length > 0);
  }, [filteredAmenities, activeCategory]);

  const selectedItems = useMemo(() => {
    const bySlug = new Map(applicableAmenities.map((item) => [item.slug, item]));
    return selectedSlugs
      .map((slug) => bySlug.get(slug))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [applicableAmenities, selectedSlugs]);

  const handleToggleAmenity = (slug: string) => {
    if (disabled) return;
    if (selectedSet.has(slug)) {
      onChangeSelectedSlugs(selectedSlugs.filter((s) => s !== slug));
    } else {
      onChangeSelectedSlugs([...selectedSlugs, slug]);
    }
  };

  const handleClearSelection = () => {
    if (disabled || selectedSlugs.length === 0) return;
    onChangeSelectedSlugs([]);
  };

  return (
    <div data-testid="standalone-amenity-selector" className="space-y-4">
      {/* Header & Selected Counter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-bold text-[#1A1918]">
              Residential Amenities
            </h3>
            <span className="inline-flex items-center rounded-md border border-[#ECE4D8] bg-[#FCFAF7] px-2.5 py-0.5 text-[11px] font-semibold text-[#5C554B] font-display tabular-nums">
              {applicableAmenities.length} master catalogue amenities
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#6E6A65] font-body">
            Select verified building, lifestyle, security, and layout amenities available with this{' '}
            {propertyType === 'PLOT' ? 'residential plot' : 'standalone property'}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="standalone-amenities-selected-count"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold font-display tabular-nums ${
              selectedSlugs.length > 0
                ? 'border-[#E85D3F]/30 bg-[#FFF5F2] text-[#C84B31]'
                : 'border-[#E6E0D7] bg-[#FCFAF7] text-[#555555]'
            }`}
          >
            <CheckCircle2
              className={`h-3.5 w-3.5 ${
                selectedSlugs.length > 0 ? 'text-[#E85D3F]' : 'text-[#8D8881]'
              }`}
              aria-hidden="true"
            />
            <span>{selectedSlugs.length} selected</span>
          </span>

          {selectedSlugs.length > 0 && !disabled && (
            <button
              type="button"
              onClick={handleClearSelection}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DDD7CF] bg-white px-2.5 py-1 text-xs font-semibold text-[#555555] hover:bg-[#FAF7F2] hover:text-[#1A1918] font-display cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Clear all</span>
            </button>
          )}
        </div>
      </div>

      {/* Selected Amenity Chips Summary */}
      {selectedItems.length > 0 && (
        <div
          data-testid="standalone-selected-amenity-chips"
          className="rounded-xl border border-[#ECE4D8] bg-[#FCF8F3] p-3.5"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="font-display text-xs font-bold uppercase tracking-wider text-[#5C554B]">
              Selected Amenities ({selectedItems.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {selectedItems.map((item) => (
              <span
                key={item.slug}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E85D3F]/25 bg-white px-2.5 py-1 text-xs font-medium text-[#1A1918] font-body"
              >
                <Check className="h-3 w-3 text-[#E85D3F] shrink-0" aria-hidden="true" />
                <span>{item.name}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => handleToggleAmenity(item.slug)}
                    aria-label={`Remove ${item.name}`}
                    className="ml-0.5 rounded p-0.5 text-[#6E6A65] hover:bg-[#FAF7F2] hover:text-[#1A1918] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Search & Category Filter Toolbar */}
      <div className="rounded-xl border border-[#ECE4D8] bg-[#FCFAF7] p-3.5 sm:p-4 space-y-3">
        {/* Search Input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6E6A65]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search across ${applicableAmenities.length} residential amenities (e.g., Swimming Pool, Gym, CCTV, EV Charging, Garden)...`}
            aria-label="Search residential amenities"
            className="w-full min-h-[44px] rounded-xl border border-[#DDD7CF] bg-white pl-10 pr-9 py-2.5 text-sm text-[#1A1918] placeholder:text-[#8D8881] outline-none focus:border-[#E85D3F] font-body"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear amenity search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#6E6A65] hover:bg-[#FAF7F2] hover:text-[#1A1918] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter amenities by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'ALL'}
            onClick={() => setActiveCategory('ALL')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition font-display cursor-pointer ${
              activeCategory === 'ALL'
                ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                : 'border-[#DDD7CF] bg-white text-[#4A4743] hover:border-[#C2B9AE] hover:text-[#1A1918]'
            }`}
          >
            <span>All Categories</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                activeCategory === 'ALL'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#F5F1EB] text-[#555555]'
              }`}
            >
              {categoryCounts.ALL ?? 0}
            </span>
          </button>

          {CANONICAL_AMENITY_CATEGORIES.map((categoryCode) => {
            const count = categoryCounts[categoryCode] ?? 0;
            if (count === 0) return null;
            const isActive = activeCategory === categoryCode;
            const selectedInCat = selectedCategoryCounts[categoryCode] ?? 0;
            return (
              <button
                key={categoryCode}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-category-tab={categoryCode}
                onClick={() => setActiveCategory(categoryCode)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition font-display cursor-pointer ${
                  isActive
                    ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                    : 'border-[#DDD7CF] bg-white text-[#4A4743] hover:border-[#C2B9AE] hover:text-[#1A1918]'
                }`}
              >
                <span>{CANONICAL_AMENITY_CATEGORY_LABELS[categoryCode]}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-[#F5F1EB] text-[#555555]'
                  }`}
                >
                  {count}
                </span>
                {selectedInCat > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      isActive ? 'bg-white text-[#E85D3F]' : 'bg-[#FFF3EE] text-[#E85D3F]'
                    }`}
                  >
                    {selectedInCat} ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Category Sections */}
      {groupedByCategory.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#DFD7CD] bg-[#FCFAF7] p-8 text-center">
          <p className="font-display text-sm font-semibold text-[#1A1918]">
            No matching amenities found
          </p>
          <p className="mt-1 text-xs text-[#6E6A65] font-body">
            Try clearing your search query or switching to &ldquo;All Categories&rdquo;.
          </p>
          {(searchQuery || activeCategory !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('ALL');
              }}
              className="mt-3 inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#DDD7CF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1A1918] hover:bg-[#FAF7F2] font-display cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="max-h-[540px] overflow-y-auto rounded-xl border border-[#E6E0D7] bg-white p-4 sm:p-5 space-y-6">
          {groupedByCategory.map((group) => {
            const selectedInGroup = selectedCategoryCounts[group.category] ?? 0;
            return (
              <section
                key={group.category}
                data-amenity-category-group={group.category}
                aria-label={`${group.label} amenities`}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEEAE2] pb-2">
                  <div className="flex items-center gap-2">
                    <h4 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-[#1A1918]">
                      {group.label}
                    </h4>
                    <span className="rounded bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-semibold text-[#6E6A65] font-display tabular-nums">
                      {group.items.length}
                    </span>
                  </div>
                  {selectedInGroup > 0 && (
                    <span className="text-xs font-semibold text-[#E85D3F] font-display tabular-nums">
                      {selectedInGroup} selected in {group.label}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((amenity) => {
                    const isSelected = selectedSet.has(amenity.slug);
                    const AmenityIcon = getLucideIconByKey(amenity.icon);
                    return (
                      <button
                        key={amenity.slug}
                        type="button"
                        disabled={disabled}
                        aria-pressed={isSelected}
                        data-amenity-slug={amenity.slug}
                        onClick={() => handleToggleAmenity(amenity.slug)}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-sm font-body transition min-h-[46px] ${
                          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          isSelected
                            ? 'border-[#E85D3F] bg-[#FFF5F2] text-[#1A1918] font-semibold ring-1 ring-[#E85D3F]/15'
                            : 'border-[#E6E0D7] bg-white text-[#1A1918] hover:border-[#C2B9AE] hover:bg-[#FCFAF7]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                              isSelected
                                ? 'border-[#F2CFC4] bg-white text-[#E85D3F]'
                                : 'border-[#EAE4DA] bg-[#FAF7F2] text-[#5C554B]'
                            }`}
                          >
                            <AmenityIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="leading-snug break-words">{amenity.name}</span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition ${
                            isSelected
                              ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                              : 'border-[#CFC8BE] bg-white'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
