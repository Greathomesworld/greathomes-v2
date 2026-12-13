'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { MapPin, Search, X, Loader2, Building2, Check } from 'lucide-react';
import type { PostPropertyLocationOption } from '@/src/domain/locations/locationOptions';
import {
  searchCanonicalLocations,
  type CanonicalLocationSearchResult,
} from '@/src/domain/locations/locationSearch';

export interface SelectedCanonicalLocation {
  id: string;
  name: string;
  label: string;
  slug: string;
  type: string;
}

export interface LocationAutocompleteProps {
  id: string;
  valueId: string | null | undefined;
  valueLabel?: string | null;
  initialLocations?: PostPropertyLocationOption[];
  onSelectLocation: (loc: SelectedCanonicalLocation) => void;
  onClear?: () => void;
  onSelectCustom?: () => void;
  isCustomSelected?: boolean;
  customOptionLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  hasError?: boolean;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  variant?: 'hero' | 'wizard';
}

const DEBOUNCE_MS = 200;

export function LocationAutocomplete({
  id,
  valueId,
  valueLabel,
  initialLocations = [],
  onSelectLocation,
  onClear,
  onSelectCustom,
  isCustomSelected = false,
  customOptionLabel = 'Other / Enter locality manually',
  placeholder = 'Search locality (e.g. Salt Lake, New Town, Ballygunge)',
  disabled = false,
  hasError = false,
  ariaDescribedBy,
  ariaLabel = 'Search locality',
  variant = 'wizard',
}: LocationAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listboxId = `${id}-listbox`;

  // Map initial SSR locations into SearchableLocationInput for instant local fallback
  const localSearchSource = useMemo(
    () =>
      initialLocations.map((loc) => ({
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        type: loc.type,
        status: 'PUBLISHED' as const,
      })),
    [initialLocations]
  );

  // Resolve current display text from selected ID or label
  const resolvedSelectedLabel = useMemo(() => {
    if (isCustomSelected) return customOptionLabel;
    if (valueId) {
      const found = initialLocations.find((l) => l.id === valueId);
      if (found) return found.label || found.name;
    }
    if (valueLabel && valueLabel.trim()) return valueLabel.trim();
    return '';
  }, [isCustomSelected, customOptionLabel, valueId, valueLabel, initialLocations]);

  const [inputValue, setInputValue] = useState<string>(resolvedSelectedLabel);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [results, setResults] = useState<CanonicalLocationSearchResult[]>(() =>
    searchCanonicalLocations(localSearchSource, '', { limit: 10 })
  );

  // Sync displayed label whenever external selection changes (e.g. draft resume or reset)
  useEffect(() => {
    if (!isOpen) {
      setInputValue(resolvedSelectedLabel);
    }
  }, [resolvedSelectedLabel, isOpen]);

  // Close popover on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setHighlightedIndex(-1);
        setInputValue(resolvedSelectedLabel);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, resolvedSelectedLabel]);

  // Debounced server search with instant client fallback over initialLocations
  useEffect(() => {
    if (!isOpen || disabled) return;

    const query = inputValue.trim();
    // Avoid searching with the literal custom option placeholder label
    const effectiveQuery = isCustomSelected && query === customOptionLabel ? '' : query;

    // 1. Instant local preview so dropdown responds immediately
    const instantLocal = searchCanonicalLocations(localSearchSource, effectiveQuery, {
      limit: 10,
    });
    setResults(instantLocal);
    setHighlightedIndex(instantLocal.length > 0 ? 0 : -1);

    // 2. Debounced authoritative server search (covers newly published locations + full hierarchy + project hints)
    const timer = window.setTimeout(async () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsSearching(true);
      try {
        const params = new URLSearchParams();
        if (effectiveQuery) params.set('q', effectiveQuery);
        params.set('limit', '10');
        const res = await fetch(`/api/locations/search?${params.toString()}`, {
          method: 'GET',
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          locations?: CanonicalLocationSearchResult[];
        };
        if (Array.isArray(data?.locations)) {
          setResults(data.locations);
          setHighlightedIndex(data.locations.length > 0 ? 0 : -1);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          // Silently retain instant local search results on transient network error
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [inputValue, isOpen, disabled, isCustomSelected, customOptionLabel, localSearchSource]);

  const handleSelectOption = useCallback(
    (option: CanonicalLocationSearchResult) => {
      setIsOpen(false);
      setHighlightedIndex(-1);
      setInputValue(option.displayLabel || option.name);
      onSelectLocation({
        id: option.id,
        name: option.name,
        label: option.displayLabel || option.name,
        slug: option.slug,
        type: option.type,
      });
    },
    [onSelectLocation]
  );

  const handleSelectCustomOption = useCallback(() => {
    if (!onSelectCustom) return;
    setIsOpen(false);
    setHighlightedIndex(-1);
    setInputValue(customOptionLabel);
    onSelectCustom();
  }, [onSelectCustom, customOptionLabel]);

  const handleClearSelection = useCallback(() => {
    setInputValue('');
    setHighlightedIndex(-1);
    onClear?.();
    setIsOpen(true);
    inputRef.current?.focus();
  }, [onClear]);

  const totalOptionsCount = results.length + (onSelectCustom ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (totalOptionsCount > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalOptionsCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (totalOptionsCount > 0) {
        setHighlightedIndex((prev) => (prev <= 0 ? totalOptionsCount - 1 : prev - 1));
      }
    } else if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0) {
        e.preventDefault();
        if (highlightedIndex < results.length) {
          handleSelectOption(results[highlightedIndex]);
        } else if (onSelectCustom && highlightedIndex === results.length) {
          handleSelectCustomOption();
        }
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setHighlightedIndex(-1);
        setInputValue(resolvedSelectedLabel);
      }
    } else if (e.key === 'Tab') {
      setIsOpen(false);
      setHighlightedIndex(-1);
      setInputValue(resolvedSelectedLabel);
    }
  };

  const activeDescendantId =
    isOpen && highlightedIndex >= 0
      ? highlightedIndex < results.length
        ? `${id}-opt-${results[highlightedIndex].id}`
        : `${id}-opt-custom`
      : undefined;

  const isHero = variant === 'hero';
  const inputHeightClasses = isHero
    ? 'min-h-[46px] py-2.5 pl-10 pr-10 text-sm rounded-xl'
    : 'min-h-[46px] py-2.5 pl-10 pr-10 text-sm rounded-xl';

  const hasClearableContent = Boolean(inputValue.trim() || valueId || isCustomSelected);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-3 flex items-center text-[#6E6A65] ${
            isOpen ? 'text-[#E85D3F]' : ''
          }`}
        >
          {isSearching ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#E85D3F]" />
          ) : isOpen ? (
            <Search className="h-4 w-4" />
          ) : (
            <MapPin className="h-4 w-4" />
          )}
        </span>

        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={inputValue}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          onFocus={() => {
            if (disabled) return;
            setIsOpen(true);
            // If a canonical value was already selected, highlight text so user can immediately type a new query
            if (resolvedSelectedLabel) {
              requestAnimationFrame(() => inputRef.current?.select());
            }
          }}
          onChange={(e) => {
            setInputValue(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full border bg-white font-body text-[#111111] placeholder:text-[#78746E] transition-colors focus:border-[#E85D3F] focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/15 disabled:cursor-not-allowed disabled:bg-[#F5F2EE] disabled:text-[#6E6A65] ${inputHeightClasses} ${
            hasError ? 'border-[#C84B31] ring-1 ring-[#C84B31]/20' : 'border-[#D9D5D0]'
          }`}
        />

        {hasClearableContent && !disabled && (
          <button
            type="button"
            onClick={handleClearSelection}
            aria-label="Clear locality selection"
            className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-md text-[#6E6A65] transition-colors hover:bg-[#F5F2EE] hover:text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/25 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {isOpen && !disabled && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Matching Kolkata localities"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-72 overflow-y-auto rounded-xl border border-[#DFDBD4] bg-white py-1.5 shadow-[0_14px_32px_rgba(17,17,17,0.12)]"
        >
          {results.length > 0 ? (
            <>
              <div className="px-3.5 pb-1 pt-0.5 text-[11px] font-medium text-[#6E6A65] font-body">
                {inputValue.trim()
                  ? `${results.length} matching ${results.length === 1 ? 'locality' : 'localities'}`
                  : 'Popular Kolkata localities — type to search all areas'}
              </div>
              {results.map((item, idx) => {
                const isSelected = Boolean(valueId && item.id === valueId && !isCustomSelected);
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={item.id}
                    id={`${id}-opt-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectOption(item);
                    }}
                    className={`flex w-full min-h-[44px] items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-[#FDF3F0]'
                        : isSelected
                          ? 'bg-[#FAFAF8]'
                          : 'hover:bg-[#FAFAF8]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate font-display text-[13.5px] font-semibold ${
                            isHighlighted || isSelected ? 'text-[#C84B31]' : 'text-[#111111]'
                          }`}
                        >
                          {item.name}
                        </span>
                        {item.matchedAlias &&
                          item.matchedAlias.toLowerCase() !== item.name.toLowerCase() && (
                            <span className="truncate text-[11.5px] text-[#6E6A65] font-body">
                              · {item.matchedAlias}
                            </span>
                          )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#6E6A65] font-body truncate">
                        <span>{item.regionLabel}</span>
                        {item.matchedViaProject && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 truncate text-[#555555]">
                              <Building2 className="h-3 w-3 shrink-0 text-[#E85D3F]" />
                              <span className="truncate">Project: {item.matchedViaProject}</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check
                        className="h-4 w-4 shrink-0 text-[#E85D3F]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </>
          ) : (
            <div className="px-4 py-4 text-center">
              <p className="font-display text-[13px] font-semibold text-[#111111]">
                No matching locality found
              </p>
              <p className="mt-1 font-body text-xs text-[#6E6A65]">
                Check the spelling, try a nearby main area (e.g. Salt Lake, New Town, Ballygunge),
                {onSelectCustom ? ' or enter your locality manually below.' : '.'}
              </p>
            </div>
          )}

          {onSelectCustom && (
            <div className="mt-1 border-t border-[#ECE8E1] pt-1">
              <button
                id={`${id}-opt-custom`}
                type="button"
                role="option"
                aria-selected={isCustomSelected}
                onMouseEnter={() => setHighlightedIndex(results.length)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectCustomOption();
                }}
                className={`flex w-full min-h-[44px] items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors cursor-pointer ${
                  highlightedIndex === results.length
                    ? 'bg-[#FDF3F0] text-[#C84B31]'
                    : 'text-[#44403C] hover:bg-[#FAFAF8]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-display text-[13px] font-semibold">
                    {customOptionLabel}
                  </div>
                  <div className="font-body text-[11px] text-[#6E6A65]">
                    Use if your neighbourhood is not listed in our catalogue yet
                  </div>
                </div>
                {isCustomSelected && (
                  <Check className="h-4 w-4 shrink-0 text-[#E85D3F]" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
