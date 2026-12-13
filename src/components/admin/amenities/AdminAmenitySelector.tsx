'use client';

import React, { useMemo, useState } from 'react';
import { Search, X, Check, CheckCircle2, CheckSquare, Square, RotateCcw } from 'lucide-react';
import { getLucideIconByKey } from '@/src/components/amenities/amenityIconRegistry';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
} from '@/src/domain/amenities/amenityTaxonomy';

export interface SelectableAmenityItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  icon?: string | null;
}

interface AdminAmenitySelectorProps {
  amenities: SelectableAmenityItem[];
  mode?: 'single' | 'multi';
  selectedId?: string;
  selectedIds?: string[];
  excludeIds?: string[];
  onSelectSingle?: (amenityId: string) => void;
  onChangeMulti?: (amenityIds: string[]) => void;
  placeholder?: string;
  accentColor?: 'indigo' | 'blue' | 'teal';
  maxHeightClass?: string;
  showInlineChips?: boolean;
  disabled?: boolean;
}

const ACCENT_STYLES = {
  indigo: {
    activePill: 'bg-indigo-600 text-white border-indigo-600',
    selectedCard: 'bg-indigo-50/90 border-indigo-400 text-indigo-950 ring-1 ring-indigo-300/60',
    checkboxChecked: 'bg-indigo-600 border-indigo-600 text-white',
    iconBox: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    iconBoxSelected: 'bg-indigo-600 text-white border-indigo-600',
    chip: 'bg-indigo-50 border-indigo-200 text-indigo-800',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    actionText: 'text-indigo-700 hover:bg-indigo-50 border-indigo-200',
    focus: 'focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15',
  },
  blue: {
    activePill: 'bg-blue-600 text-white border-blue-600',
    selectedCard: 'bg-blue-50/90 border-blue-400 text-blue-950 ring-1 ring-blue-300/60',
    checkboxChecked: 'bg-blue-600 border-blue-600 text-white',
    iconBox: 'bg-blue-50 text-blue-600 border-blue-100',
    iconBoxSelected: 'bg-blue-600 text-white border-blue-600',
    chip: 'bg-blue-50 border-blue-200 text-blue-800',
    badge: 'bg-blue-100 text-blue-800 border-blue-200',
    actionText: 'text-blue-700 hover:bg-blue-50 border-blue-200',
    focus: 'focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15',
  },
  teal: {
    activePill: 'bg-teal-600 text-white border-teal-600',
    selectedCard: 'bg-teal-50/90 border-teal-400 text-teal-950 ring-1 ring-teal-300/60',
    checkboxChecked: 'bg-teal-600 border-teal-600 text-white',
    iconBox: 'bg-teal-50 text-teal-600 border-teal-100',
    iconBoxSelected: 'bg-teal-600 text-white border-teal-600',
    chip: 'bg-teal-50 border-teal-200 text-teal-800',
    badge: 'bg-teal-100 text-teal-800 border-teal-200',
    actionText: 'text-teal-700 hover:bg-teal-50 border-teal-200',
    focus: 'focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15',
  },
} as const;

export function AdminAmenitySelector({
  amenities,
  mode = 'multi',
  selectedId = '',
  selectedIds = [],
  excludeIds = [],
  onSelectSingle,
  onChangeMulti,
  placeholder = 'Search available master amenities by name, slug, or category...',
  accentColor = 'indigo',
  maxHeightClass = 'max-h-96',
  showInlineChips = false,
  disabled = false,
}: AdminAmenitySelectorProps) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');

  const accent = ACCENT_STYLES[accentColor];

  const excludedSet = useMemo(() => new Set(excludeIds), [excludeIds]);

  const availableAmenities = useMemo(() => {
    return amenities.filter((a) => !excludedSet.has(a.id));
  }, [amenities, excludedSet]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: availableAmenities.length };
    for (const item of availableAmenities) {
      const cat = (item.category || 'GENERAL').toUpperCase();
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [availableAmenities]);

  const filteredGrouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = availableAmenities.filter((item) => {
      const cat = (item.category || 'GENERAL').toUpperCase();
      if (activeCategory !== 'ALL' && cat !== activeCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });

    const grouped = new Map<string, SelectableAmenityItem[]>();
    for (const item of filtered) {
      const cat = (item.category || 'GENERAL').toUpperCase();
      const bucket = grouped.get(cat) ?? [];
      bucket.push(item);
      grouped.set(cat, bucket);
    }

    const orderedCategories = [
      ...CANONICAL_AMENITY_CATEGORIES.filter((c) => grouped.has(c)),
      ...Array.from(grouped.keys()).filter(
        (c) =>
          !CANONICAL_AMENITY_CATEGORIES.includes(
            c as (typeof CANONICAL_AMENITY_CATEGORIES)[number]
          )
      ),
    ];

    return orderedCategories.map((category) => ({
      category,
      label:
        CANONICAL_AMENITY_CATEGORY_LABELS[
          category as keyof typeof CANONICAL_AMENITY_CATEGORY_LABELS
        ] || category,
      items: (grouped.get(category) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [availableAmenities, search, activeCategory]);

  const visibleIds = useMemo(
    () => filteredGrouped.flatMap((group) => group.items.map((item) => item.id)),
    [filteredGrouped]
  );

  // Filter out any stale/already-attached IDs from selection display
  const activeSelectedIds = useMemo(() => {
    if (mode === 'single') {
      return selectedId && !excludedSet.has(selectedId) ? [selectedId] : [];
    }
    return Array.from(new Set(selectedIds.filter((id) => !excludedSet.has(id))));
  }, [mode, selectedId, selectedIds, excludedSet]);

  const selectedSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);

  const selectedMultiItems = useMemo(() => {
    if (mode !== 'multi') return [];
    const byId = new Map(availableAmenities.map((a) => [a.id, a]));
    return activeSelectedIds
      .map((id) => byId.get(id))
      .filter((item): item is SelectableAmenityItem => Boolean(item));
  }, [mode, availableAmenities, activeSelectedIds]);

  const allVisibleSelected = useMemo(() => {
    if (visibleIds.length === 0) return false;
    return visibleIds.every((id) => selectedSet.has(id));
  }, [visibleIds, selectedSet]);

  const handleToggleItem = (amenityId: string) => {
    if (disabled || excludedSet.has(amenityId)) return;
    if (mode === 'single') {
      onSelectSingle?.(amenityId === selectedId ? '' : amenityId);
      return;
    }
    if (!onChangeMulti) return;
    if (selectedSet.has(amenityId)) {
      onChangeMulti(activeSelectedIds.filter((id) => id !== amenityId));
    } else {
      onChangeMulti([...activeSelectedIds, amenityId]);
    }
  };

  const handleSelectAllVisible = () => {
    if (disabled || mode !== 'multi' || !onChangeMulti || visibleIds.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      onChangeMulti(activeSelectedIds.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = Array.from(new Set([...activeSelectedIds, ...visibleIds]));
      onChangeMulti(merged);
    }
  };

  const handleClearSelection = () => {
    if (disabled) return;
    if (mode === 'single') {
      onSelectSingle?.('');
    } else {
      onChangeMulti?.([]);
    }
  };

  return (
    <div className="space-y-3 font-body">
      {/* Multi-Select Summary & Quick Controls Bar */}
      {mode === 'multi' && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 bg-neutral-50/90 border border-neutral-200/80 rounded-xl">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border font-bold font-display ${
                activeSelectedIds.length > 0
                  ? accent.badge
                  : 'bg-white text-neutral-600 border-neutral-200'
              }`}
            >
              {activeSelectedIds.length} Selected
            </span>
            <span className="text-neutral-500">
              {visibleIds.length} visible · {availableAmenities.length} available
              {excludeIds.length > 0 ? ` · ${excludeIds.length} already attached` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {visibleIds.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={handleSelectAllVisible}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors font-display cursor-pointer disabled:opacity-50 ${
                  allVisibleSelected
                    ? 'bg-neutral-100 border-neutral-300 text-neutral-700 hover:bg-neutral-200/70'
                    : `bg-white ${accent.actionText}`
                }`}
              >
                {allVisibleSelected ? (
                  <>
                    <Square className="h-3.5 w-3.5" />
                    <span>Deselect Visible ({visibleIds.length})</span>
                  </>
                ) : (
                  <>
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span>Select All Visible ({visibleIds.length})</span>
                  </>
                )}
              </button>
            )}
            {activeSelectedIds.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={handleClearSelection}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-white text-xs font-semibold text-neutral-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors font-display cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear Selection</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Inline Staged Selection Chips */}
      {showInlineChips && mode === 'multi' && selectedMultiItems.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-2.5 bg-neutral-50 border border-neutral-200/80 rounded-xl">
          {selectedMultiItems.map((item) => {
            const IconComp = getLucideIconByKey(item.icon) ?? CheckCircle2;
            return (
              <span
                key={item.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold font-display ${accent.chip}`}
              >
                <IconComp className="h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{item.name}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleItem(item.id)}
                  className="hover:opacity-70 cursor-pointer ml-0.5"
                  aria-label={`Deselect ${item.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-neutral-400 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={`w-full text-sm pl-9 pr-9 py-2 bg-neutral-50 border border-neutral-200 rounded-lg focus:bg-white focus:outline-hidden transition ${accent.focus}`}
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-neutral-600 cursor-pointer"
            aria-label="Clear amenity search"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Category Filter Strip */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter amenities by category">
        <button
          type="button"
          onClick={() => setActiveCategory('ALL')}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors font-display cursor-pointer ${
            activeCategory === 'ALL'
              ? accent.activePill
              : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'
          }`}
        >
          All ({categoryCounts.ALL || 0})
        </button>
        {CANONICAL_AMENITY_CATEGORIES.filter((cat) => (categoryCounts[cat] ?? 0) > 0).map(
          (cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors font-display cursor-pointer ${
                activeCategory === cat
                  ? accent.activePill
                  : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'
              }`}
            >
              {CANONICAL_AMENITY_CATEGORY_LABELS[cat]} ({categoryCounts[cat]})
            </button>
          )
        )}
      </div>

      {/* Grouped Scrollable Amenity Grid */}
      <div
        className={`${maxHeightClass} overflow-y-auto border border-neutral-200 rounded-xl bg-white divide-y divide-neutral-100`}
      >
        {filteredGrouped.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <p className="text-xs font-semibold text-neutral-700 font-display">
              {availableAmenities.length === 0
                ? 'All master amenities are already attached.'
                : 'No available amenities match your current filter.'}
            </p>
            {(search || activeCategory !== 'ALL') && availableAmenities.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActiveCategory('ALL');
                }}
                className="text-xs font-semibold text-indigo-600 hover:underline font-display cursor-pointer"
              >
                Reset search &amp; category filter
              </button>
            )}
          </div>
        ) : (
          filteredGrouped.map((group) => (
            <div key={group.category} className="p-3 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 font-display">
                  {group.label}
                </span>
                <span className="text-[11px] font-mono text-neutral-400">
                  {group.items.length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const IconComp = getLucideIconByKey(item.icon) ?? CheckCircle2;
                  const isSelected = selectedSet.has(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={disabled}
                      role={mode === 'multi' ? 'checkbox' : 'radio'}
                      aria-checked={isSelected}
                      onClick={() => handleToggleItem(item.id)}
                      className={`group flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50 ${
                        isSelected
                          ? accent.selectedCard
                          : 'bg-white border-neutral-200/90 text-neutral-800 hover:bg-neutral-50 hover:border-neutral-300'
                      }`}
                    >
                      {/* Visible Checkbox / Selection Indicator */}
                      <span
                        className={`mt-0.5 h-4 w-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          isSelected
                            ? accent.checkboxChecked
                            : 'bg-white border-neutral-300 group-hover:border-neutral-400'
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>

                      {/* Canonical Icon */}
                      <span
                        className={`h-7 w-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected ? accent.iconBoxSelected : accent.iconBox
                        }`}
                      >
                        <IconComp className="h-3.5 w-3.5" />
                      </span>

                      {/* Full Un-Truncated Name & Category */}
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-semibold font-display leading-snug block break-words">
                          {item.name}
                        </span>
                        <span className="text-[10px] font-mono uppercase text-neutral-400 block mt-0.5">
                          {item.category}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
