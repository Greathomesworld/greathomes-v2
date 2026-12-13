'use client';

import React, { useMemo, useState } from 'react';
import { Search, X, Check, CheckCircle2 } from 'lucide-react';
import {
  AMENITY_ICON_REGISTRY,
  getLucideIconByKey,
} from '@/src/components/amenities/amenityIconRegistry';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
  normalizeAmenityIconKey,
} from '@/src/domain/amenities/amenityTaxonomy';

interface AmenityIconPickerProps {
  value: string;
  onChange: (iconKey: string) => void;
  compact?: boolean;
  label?: string;
}

export function AmenityIconPicker({
  value,
  onChange,
  compact = false,
  label = 'Icon Identifier',
}: AmenityIconPickerProps) {
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>('ALL');
  const [popoverOpen, setPopoverOpen] = useState(false);

  const normalizedValue = normalizeAmenityIconKey(value) || value || 'check-circle-2';
  const SelectedIcon = getLucideIconByKey(normalizedValue) ?? CheckCircle2;
  const selectedEntry = useMemo(
    () => AMENITY_ICON_REGISTRY.find((entry) => entry.key === normalizedValue),
    [normalizedValue]
  );

  const filteredIcons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return AMENITY_ICON_REGISTRY.filter((entry) => {
      const matchesDomain = domainFilter === 'ALL' || entry.domain === domainFilter;
      if (!matchesDomain) return false;
      if (!q) return true;
      return (
        entry.key.toLowerCase().includes(q) ||
        entry.label.toLowerCase().includes(q) ||
        entry.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [search, domainFilter]);

  if (compact) {
    return (
      <div className="relative font-body">
        <button
          type="button"
          onClick={() => setPopoverOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-2 py-1 text-xs bg-neutral-50 hover:bg-white border border-neutral-200 rounded-md text-neutral-800 transition-colors cursor-pointer"
          title={`Selected icon: ${normalizedValue}`}
        >
          <SelectedIcon className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
          <span className="font-mono text-[11px] max-w-[100px] truncate">{normalizedValue}</span>
        </button>

        {popoverOpen && (
          <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/35 p-4">
            <div className="bg-white rounded-xl border border-neutral-200 shadow-2xl w-full max-w-md p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                <h4 className="text-sm font-bold text-neutral-900 font-display">
                  Select Verified Icon ({AMENITY_ICON_REGISTRY.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setPopoverOpen(false)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                  aria-label="Close icon selector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search icon key or keyword..."
                  className="w-full text-xs pl-8 pr-3 py-2 bg-neutral-50 border border-neutral-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5 max-h-64 overflow-y-auto pr-1">
                {filteredIcons.map((entry) => {
                  const IconComp = entry.icon;
                  const isSelected = entry.key === normalizedValue;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() => {
                        onChange(entry.key);
                        setPopoverOpen(false);
                      }}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                          : 'bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50'
                      }`}
                    >
                      <IconComp className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                      <span className="font-mono text-[10px] truncate">{entry.key}</span>
                    </button>
                  );
                })}
                {filteredIcons.length === 0 && (
                  <div className="col-span-3 py-6 text-center text-xs text-neutral-500">
                    No verified icons match &ldquo;{search}&rdquo;.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 font-body">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-neutral-700 font-display">
          {label} ({AMENITY_ICON_REGISTRY.length} Verified Icons)
        </label>
        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-indigo-50 border border-indigo-200 rounded text-indigo-700 text-[11px] font-mono font-semibold">
          <SelectedIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{selectedEntry ? selectedEntry.key : normalizedValue}</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative grow">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-neutral-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter icons (e.g. pool, yoga, cctv, solar, elevator)..."
            className="w-full text-xs pl-8 pr-7 py-2 bg-neutral-50 border border-neutral-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-2 text-neutral-400 hover:text-neutral-600 cursor-pointer"
              aria-label="Clear icon search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          className="text-xs font-semibold bg-neutral-50 border border-neutral-200 rounded-lg px-2.5 py-2 text-neutral-700 focus:outline-hidden font-display"
          aria-label="Filter icons by category"
        >
          <option value="ALL">All Domains</option>
          {CANONICAL_AMENITY_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CANONICAL_AMENITY_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto p-2 bg-neutral-50 border border-neutral-200/80 rounded-xl">
        {filteredIcons.map((entry) => {
          const IconComp = entry.icon;
          const isSelected = entry.key === normalizedValue;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => onChange(entry.key)}
              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                  : 'bg-white border-neutral-200/90 text-neutral-700 hover:border-indigo-300 hover:bg-indigo-50/40'
              }`}
              title={`${entry.label} (${entry.key})`}
            >
              <IconComp
                className={`h-4 w-4 shrink-0 ${isSelected ? 'text-white' : 'text-indigo-600'}`}
              />
              <div className="min-w-0 grow">
                <div
                  className={`text-[11px] font-semibold truncate font-display ${
                    isSelected ? 'text-white' : 'text-neutral-900'
                  }`}
                >
                  {entry.label}
                </div>
                <div
                  className={`text-[10px] font-mono truncate ${
                    isSelected ? 'text-indigo-100' : 'text-neutral-400'
                  }`}
                >
                  {entry.key}
                </div>
              </div>
              {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
            </button>
          );
        })}
        {filteredIcons.length === 0 && (
          <div className="col-span-full py-6 text-center text-xs text-neutral-500">
            No curated icons match your search filter.
          </div>
        )}
      </div>
    </div>
  );
}
