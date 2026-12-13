'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Check, Home, Info, Minus, Package, Plus, Sofa } from 'lucide-react';
import {
  CANONICAL_FURNISHING_CATALOGUE_SEED,
  CANONICAL_FURNISHING_CATEGORIES,
  FURNISHING_CATEGORY_LABELS,
  CANONICAL_FURNISHING_CONDITIONS,
  FURNISHING_CONDITION_LABELS,
  FURNISHING_UNIT_LABELS,
  isDiscreteFurnishingUnit,
  type FurnishingCategory,
  type FurnishingCondition,
  type FurnishingUnit,
} from '../../domain/furnishings/furnishingTaxonomy';
import { ADMIN_FURNISHING_OPTIONS } from '../admin/listings/listingFormTypes';
import type { SubmissionFurnishingItem } from '../../domain/propertySubmission/validation';

export interface FurnishingCatalogueItemDto {
  id: string;
  name: string;
  slug: string;
  category: FurnishingCategory;
  defaultUnit: FurnishingUnit;
  allowedUnits: FurnishingUnit[];
  icon: string;
  sortOrder: number;
  isActive: boolean;
}

export type CanonicalFurnishingStatus = 'UNFURNISHED' | 'SEMI_FURNISHED' | 'FULLY_FURNISHED';

export interface CustomerFurnishingSectionProps {
  furnishingStatus: CanonicalFurnishingStatus;
  furnishings: SubmissionFurnishingItem[];
  onChange: (next: {
    furnishing: CanonicalFurnishingStatus;
    furnishings: SubmissionFurnishingItem[];
  }) => void;
  disabled?: boolean;
}

const SEED_CATALOGUE_ITEMS: FurnishingCatalogueItemDto[] =
  CANONICAL_FURNISHING_CATALOGUE_SEED.map((seed) => ({
    id: seed.slug,
    name: seed.name,
    slug: seed.slug,
    category: seed.category,
    defaultUnit: seed.defaultUnit,
    allowedUnits: [...seed.allowedUnits],
    icon: seed.icon,
    sortOrder: seed.sortOrder,
    isActive: true,
  }));

function findMatchingCatalogueItem(
  entry: SubmissionFurnishingItem,
  catalogue: FurnishingCatalogueItemDto[]
): FurnishingCatalogueItemDto | null {
  if (entry.furnishingItemId) {
    const byId = catalogue.find((c) => c.id === entry.furnishingItemId);
    if (byId) return byId;
  }
  if (entry.slug) {
    const normalizedSlug = entry.slug.trim().toLowerCase();
    const bySlug = catalogue.find((c) => c.slug.toLowerCase() === normalizedSlug);
    if (bySlug) return bySlug;
  }
  if (entry.name) {
    const normalizedName = entry.name.trim().toLowerCase();
    const byName = catalogue.find((c) => c.name.toLowerCase() === normalizedName);
    if (byName) return byName;
  }
  return null;
}

export function CustomerFurnishingSection({
  furnishingStatus,
  furnishings,
  onChange,
  disabled = false,
}: CustomerFurnishingSectionProps) {
  const [catalogue, setCatalogue] = useState<FurnishingCatalogueItemDto[]>(SEED_CATALOGUE_ITEMS);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<FurnishingCategory | 'ALL'>('ALL');

  // Preserve in-session furnishing inventory selections if user temporarily switches to UNFURNISHED and back
  const cachedNonEmptyFurnishingsRef = useRef<SubmissionFurnishingItem[]>(
    Array.isArray(furnishings) && furnishings.length > 0 ? furnishings : []
  );

  useEffect(() => {
    if (Array.isArray(furnishings) && furnishings.length > 0) {
      cachedNonEmptyFurnishingsRef.current = furnishings;
    }
  }, [furnishings]);

  useEffect(() => {
    let active = true;
    async function loadFurnishingCatalogue() {
      try {
        const res = await fetch('/api/furnishings');
        if (!active || !res.ok) return;
        const json = await res.json();
        const serverItems: FurnishingCatalogueItemDto[] = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.data?.items)
          ? json.data.items
          : [];
        if (serverItems.length > 0) {
          setCatalogue(serverItems);
        }
      } catch {
        // Keep seeded canonical 36-item catalogue fallback
      }
    }
    loadFurnishingCatalogue();
    return () => {
      active = false;
    };
  }, []);

  const selectedBySlug = useMemo(() => {
    const map = new Map<string, SubmissionFurnishingItem>();
    for (const item of furnishings || []) {
      const matched = findMatchingCatalogueItem(item, catalogue);
      const key = matched?.slug || (item.slug ? item.slug.trim().toLowerCase() : '');
      if (!key) continue;
      map.set(key, {
        furnishingItemId:
          matched && matched.id !== matched.slug
            ? matched.id
            : item.furnishingItemId || undefined,
        slug: matched?.slug || item.slug || key,
        name: matched?.name || item.name || key,
        quantity: typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1,
        unit: (item.unit as FurnishingUnit) || matched?.defaultUnit || 'UNIT',
        condition: (item.condition as FurnishingCondition) ?? 'GOOD',
        brand: item.brand ?? null,
        specification: item.specification ?? null,
        sortOrder: item.sortOrder ?? matched?.sortOrder ?? 0,
      });
    }
    return map;
  }, [furnishings, catalogue]);

  const emitFurnishingsFromMap = useCallback(
    (nextMap: Map<string, SubmissionFurnishingItem>, nextStatus = furnishingStatus) => {
      if (nextStatus === 'UNFURNISHED') {
        onChange({ furnishing: 'UNFURNISHED', furnishings: [] });
        return;
      }
      const orderedList = Array.from(nextMap.values()).sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      );
      cachedNonEmptyFurnishingsRef.current = orderedList;
      onChange({
        furnishing: nextStatus,
        furnishings: orderedList,
      });
    },
    [furnishingStatus, onChange]
  );

  const handleStatusSelect = (nextStatus: CanonicalFurnishingStatus) => {
    if (disabled) return;
    if (nextStatus === 'UNFURNISHED') {
      if (furnishings.length > 0) {
        cachedNonEmptyFurnishingsRef.current = furnishings;
      }
      onChange({
        furnishing: 'UNFURNISHED',
        furnishings: [],
      });
    } else {
      const restored =
        furnishings.length > 0
          ? furnishings
          : cachedNonEmptyFurnishingsRef.current.length > 0
          ? cachedNonEmptyFurnishingsRef.current
          : [];
      onChange({
        furnishing: nextStatus,
        furnishings: restored,
      });
    }
  };

  const handleToggleItem = (catItem: FurnishingCatalogueItemDto) => {
    if (disabled || furnishingStatus === 'UNFURNISHED') return;
    const nextMap = new Map(selectedBySlug);
    if (nextMap.has(catItem.slug)) {
      nextMap.delete(catItem.slug);
    } else {
      nextMap.set(catItem.slug, {
        furnishingItemId: catItem.id !== catItem.slug ? catItem.id : undefined,
        slug: catItem.slug,
        name: catItem.name,
        quantity: 1,
        unit: catItem.defaultUnit,
        condition: 'GOOD',
        brand: null,
        specification: null,
        sortOrder: catItem.sortOrder,
      });
    }
    emitFurnishingsFromMap(nextMap);
  };

  const handleUpdateSelectedItem = (
    slug: string,
    patch: Partial<SubmissionFurnishingItem>,
    catItem: FurnishingCatalogueItemDto
  ) => {
    if (disabled || furnishingStatus === 'UNFURNISHED') return;
    const existing = selectedBySlug.get(slug);
    if (!existing) return;

    const mergedUnit =
      (patch.unit as FurnishingUnit) || (existing.unit as FurnishingUnit) || catItem.defaultUnit;
    let mergedQty =
      patch.quantity !== undefined ? Number(patch.quantity) : Number(existing.quantity ?? 1);

    if (!Number.isFinite(mergedQty) || mergedQty <= 0) {
      mergedQty = 1;
    }
    if (isDiscreteFurnishingUnit(mergedUnit)) {
      mergedQty = Math.max(1, Math.min(99, Math.round(mergedQty)));
    } else {
      mergedQty = Math.max(0.5, Math.min(100000, Math.round(mergedQty * 100) / 100));
    }

    const nextMap = new Map(selectedBySlug);
    nextMap.set(slug, {
      ...existing,
      ...patch,
      quantity: mergedQty,
      unit: mergedUnit,
    });
    emitFurnishingsFromMap(nextMap);
  };

  const groupedCatalogue = useMemo(() => {
    const groups: Record<FurnishingCategory, FurnishingCatalogueItemDto[]> = {
      FURNITURE: [],
      APPLIANCES: [],
      ELECTRICAL_FITTINGS: [],
      KITCHEN_BATH_FIXTURES: [],
      INTERIOR_FINISHES: [],
    };
    for (const item of catalogue) {
      if (item.isActive && groups[item.category]) {
        groups[item.category].push(item);
      }
    }
    for (const cat of CANONICAL_FURNISHING_CATEGORIES) {
      groups[cat].sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return groups;
  }, [catalogue]);

  const categoriesToDisplay = useMemo(
    () =>
      activeCategoryFilter === 'ALL'
        ? CANONICAL_FURNISHING_CATEGORIES
        : CANONICAL_FURNISHING_CATEGORIES.filter((c) => c === activeCategoryFilter),
    [activeCategoryFilter]
  );

  const selectedCount = selectedBySlug.size;

  return (
    <div id="wizard-furnishing-inventory-section" className="border-t border-[#EEEAE2] pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFF2EE] text-[#E85D3F]">
            <Sofa className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-display text-base font-bold text-[#1A1918]">
              Furnishing Status &amp; Inventory
            </h3>
            <p className="text-xs text-[#6E6A65] font-body">
              Select the furnishing level and check items included with the property.
            </p>
          </div>
        </div>
        {furnishingStatus !== 'UNFURNISHED' && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E85D3F]/30 bg-[#FFF5F2] px-3 py-1 text-xs font-semibold text-[#C84B31] font-display tabular-nums">
            <Package className="h-3.5 w-3.5 text-[#E85D3F]" aria-hidden="true" />
            <span>
              {selectedCount} {selectedCount === 1 ? 'item' : 'items'} selected
            </span>
          </span>
        )}
      </div>

      {/* Furnishing Status Selection Cards (Canonical Values: UNFURNISHED, SEMI_FURNISHED, FULLY_FURNISHED) */}
      <div
        role="radiogroup"
        aria-label="Furnishing Status"
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        {ADMIN_FURNISHING_OPTIONS.map((option) => {
          const statusValue = option.value as CanonicalFurnishingStatus;
          const isSelected = furnishingStatus === statusValue;
          const StatusIcon =
            statusValue === 'UNFURNISHED'
              ? Package
              : statusValue === 'SEMI_FURNISHED'
                ? Sofa
                : Home;
          const subtitle =
            statusValue === 'UNFURNISHED'
              ? 'Basic unit without movable furniture'
              : statusValue === 'SEMI_FURNISHED'
                ? 'Essential fittings (e.g. wardrobes, lights, modular kitchen)'
                : 'Move-in ready with furniture, appliances & fixtures';

          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => handleStatusSelect(statusValue)}
              className={`relative flex min-h-[108px] flex-col items-center justify-center rounded-xl border p-4 text-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
                isSelected
                  ? 'border-[#E85D3F] bg-[#FFF8F5] ring-1 ring-[#E85D3F]/20'
                  : 'border-[#E6E0D7] bg-white hover:border-[#C2B9AE]'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <span
                aria-hidden="true"
                className={`absolute right-2.5 top-2.5 flex h-4.5 w-4.5 items-center justify-center rounded-full border transition ${
                  isSelected
                    ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                    : 'border-[#CFC8BE] bg-white'
                }`}
              >
                {isSelected && <Check className="h-2.5 w-2.5" />}
              </span>

              <span
                className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                  isSelected
                    ? 'border-[#F2CFC4] bg-white text-[#E85D3F]'
                    : 'border-[#EAE4DA] bg-[#FAF7F2] text-[#6E6A65]'
                }`}
              >
                <StatusIcon className="h-4.5 w-4.5" aria-hidden="true" />
              </span>

              <span className="mt-2.5 font-display text-sm font-bold text-[#1A1918]">
                {option.label}
              </span>
              <p className="mt-1 text-[11px] text-[#6E6A65] font-body leading-snug">{subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Conditional Furnishing Inventory Checklist */}
      {furnishingStatus === 'UNFURNISHED' ? (
        <div
          data-testid="unfurnished-inventory-note"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#ECE4D8] bg-[#FCF8F3] px-4 py-3 text-xs text-[#5C554B] font-body"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8C8479]" aria-hidden="true" />
          <span>
            Unfurnished properties do not include item-level furniture or appliance inventory. Switch to{' '}
            <strong className="font-semibold text-[#1A1918]">Semi-Furnished</strong> or{' '}
            <strong className="font-semibold text-[#1A1918]">Fully Furnished</strong> if you are including items such as wardrobes, modular kitchen fittings, air conditioners, or beds.
          </span>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-xs font-semibold text-[#4A4743]">
              Select available items
            </span>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('ALL')}
              className={`min-h-[34px] rounded-full border px-3.5 py-1 text-xs font-semibold font-display transition cursor-pointer ${
                activeCategoryFilter === 'ALL'
                  ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                  : 'border-[#DDD7CF] bg-white text-[#4A4743] hover:border-[#C2B9AE]'
              }`}
            >
              All ({selectedCount})
            </button>
            {CANONICAL_FURNISHING_CATEGORIES.map((category) => {
              const itemsInCat = groupedCatalogue[category] || [];
              const selectedInCat = itemsInCat.filter((i) => selectedBySlug.has(i.slug)).length;
              const isActive = activeCategoryFilter === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategoryFilter(category)}
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-xs font-semibold font-display transition cursor-pointer ${
                    isActive
                      ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                      : 'border-[#DDD7CF] bg-white text-[#4A4743] hover:border-[#C2B9AE]'
                  }`}
                >
                  {FURNISHING_CATEGORY_LABELS[category]}
                  {selectedInCat > 0 ? ` (${selectedInCat})` : ''}
                </button>
              );
            })}
          </div>

          {/* Categorized Checklist Grid */}
          <div className="space-y-4">
            {categoriesToDisplay.map((category) => {
              const items = groupedCatalogue[category] || [];
              if (items.length === 0) return null;

              return (
                <div
                  key={category}
                  className="rounded-xl border border-[#ECE4D8] bg-[#FCFAF7] p-3.5 sm:p-4"
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EAE3D8]">
                    <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#5C554B]">
                      {FURNISHING_CATEGORY_LABELS[category]}
                    </h4>
                    <span className="text-xs text-[#6E6A65] font-body tabular-nums">
                      {items.filter((i) => selectedBySlug.has(i.slug)).length} of {items.length} selected
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item) => {
                      const selectedEntry = selectedBySlug.get(item.slug);
                      const isSelected = Boolean(selectedEntry);
                      const currentUnit =
                        (selectedEntry?.unit as FurnishingUnit) || item.defaultUnit;
                      const currentQty = selectedEntry?.quantity ?? 1;
                      const discrete = isDiscreteFurnishingUnit(currentUnit);

                      return (
                        <div
                          key={item.slug}
                          className={`rounded-xl border transition ${
                            isSelected
                              ? 'border-[#E85D3F]/60 bg-[#FFF8F5]'
                              : 'border-[#E6E0D7] bg-white hover:border-[#C8BFB3]'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={disabled}
                            aria-pressed={isSelected}
                            data-furnishing-slug={item.slug}
                            onClick={() => handleToggleItem(item)}
                            className="flex min-h-[44px] w-full items-center gap-2.5 px-3 py-2 text-left text-xs sm:text-sm font-body cursor-pointer"
                          >
                            <span
                              aria-hidden="true"
                              className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition ${
                                isSelected
                                  ? 'border-[#E85D3F] bg-[#E85D3F] text-white'
                                  : 'border-[#C8C1B7] bg-white'
                              }`}
                            >
                              {isSelected && <Check className="h-3 w-3" />}
                            </span>
                            <span
                              className={`truncate ${
                                isSelected
                                  ? 'font-semibold text-[#1A1918]'
                                  : 'font-medium text-[#2A2622]'
                              }`}
                            >
                              {item.name}
                            </span>
                          </button>

                          {isSelected && selectedEntry && (
                            <div className="border-t border-[#F0DDD5] bg-white/80 px-3 py-2.5 space-y-2 rounded-b-xl">
                              {/* Quantity & Unit Controls */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5C554B] font-display">
                                  Qty / Measure
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {discrete ? (
                                    <div className="inline-flex items-center rounded-lg border border-[#DDD7CF] bg-white">
                                      <button
                                        type="button"
                                        disabled={disabled || currentQty <= 1}
                                        aria-label={`Decrease ${item.name} quantity`}
                                        onClick={() =>
                                          handleUpdateSelectedItem(
                                            item.slug,
                                            { quantity: Math.max(1, currentQty - 1) },
                                            item
                                          )
                                        }
                                        className="flex h-7 w-7 items-center justify-center text-[#4A4743] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                                      >
                                        <Minus className="h-3 w-3" />
                                      </button>
                                      <input
                                        type="number"
                                        min={1}
                                        max={99}
                                        step={1}
                                        aria-label={`${item.name} quantity`}
                                        value={currentQty}
                                        onChange={(e) =>
                                          handleUpdateSelectedItem(
                                            item.slug,
                                            {
                                              quantity: e.target.value
                                                ? parseInt(e.target.value, 10)
                                                : 1,
                                            },
                                            item
                                          )
                                        }
                                        className="w-9 text-center text-xs font-semibold text-[#1A1918] outline-none tabular-nums font-display"
                                      />
                                      <button
                                        type="button"
                                        disabled={disabled || currentQty >= 99}
                                        aria-label={`Increase ${item.name} quantity`}
                                        onClick={() =>
                                          handleUpdateSelectedItem(
                                            item.slug,
                                            { quantity: Math.min(99, currentQty + 1) },
                                            item
                                          )
                                        }
                                        className="flex h-7 w-7 items-center justify-center text-[#4A4743] hover:bg-[#FAF7F2] disabled:opacity-40 cursor-pointer"
                                      >
                                        <Plus className="h-3 w-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <input
                                      type="number"
                                      min={0.5}
                                      max={100000}
                                      step="0.5"
                                      aria-label={`${item.name} measurement`}
                                      value={currentQty}
                                      onChange={(e) =>
                                        handleUpdateSelectedItem(
                                          item.slug,
                                          {
                                            quantity: e.target.value
                                              ? parseFloat(e.target.value)
                                              : 1,
                                          },
                                          item
                                        )
                                      }
                                      className="h-7 w-20 rounded-lg border border-[#DDD7CF] bg-white px-2 text-xs font-semibold text-[#1A1918] outline-none tabular-nums font-display"
                                    />
                                  )}

                                  {item.allowedUnits.length > 1 ? (
                                    <select
                                      aria-label={`${item.name} unit`}
                                      value={currentUnit}
                                      onChange={(e) =>
                                        handleUpdateSelectedItem(
                                          item.slug,
                                          { unit: e.target.value as FurnishingUnit },
                                          item
                                        )
                                      }
                                      className="h-7 rounded-lg border border-[#DDD7CF] bg-white px-2 text-xs text-[#1A1918] outline-none font-body"
                                    >
                                      {item.allowedUnits.map((u) => (
                                        <option key={u} value={u}>
                                          {FURNISHING_UNIT_LABELS[u]?.plural || u}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="text-xs text-[#6E6A65] font-body">
                                      {currentQty === 1
                                        ? FURNISHING_UNIT_LABELS[currentUnit]?.singular || currentUnit
                                        : FURNISHING_UNIT_LABELS[currentUnit]?.plural || currentUnit}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Optional Condition & Specification */}
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <select
                                  aria-label={`${item.name} condition`}
                                  value={selectedEntry.condition || 'GOOD'}
                                  onChange={(e) =>
                                    handleUpdateSelectedItem(
                                      item.slug,
                                      {
                                        condition: (e.target.value || null) as
                                          | FurnishingCondition
                                          | null,
                                      },
                                      item
                                    )
                                  }
                                  className="h-7 w-full rounded-lg border border-[#DDD7CF] bg-white px-2 text-xs text-[#1A1918] outline-none font-body"
                                >
                                  {CANONICAL_FURNISHING_CONDITIONS.map((cond) => (
                                    <option key={cond} value={cond}>
                                      Condition: {FURNISHING_CONDITION_LABELS[cond]}
                                    </option>
                                  ))}
                                </select>

                                <input
                                  type="text"
                                  maxLength={120}
                                  aria-label={`${item.name} note or brand`}
                                  placeholder="Note / brand (optional)"
                                  value={selectedEntry.specification || ''}
                                  onChange={(e) =>
                                    handleUpdateSelectedItem(
                                      item.slug,
                                      {
                                        specification: e.target.value || null,
                                      },
                                      item
                                    )
                                  }
                                  className="h-7 w-full rounded-lg border border-[#DDD7CF] bg-white px-2 text-xs text-[#1A1918] outline-none font-body"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
