'use client';

import React, { useRef } from 'react';
import { TypologyFilterItem } from './typologyModel';

interface ProjectTypologyFiltersProps {
  filters: TypologyFilterItem[];
  selectedKey: string;
  onSelect: (key: string) => void;
}

/**
 * BHK Selection Tabs for the Floor Plans & Pricing section.
 * Clean Great Homes segmented/underline tab bar with full keyboard navigation
 * and smooth horizontal scroll on narrow mobile viewports.
 */
export function ProjectTypologyFilters({
  filters,
  selectedKey,
  onSelect,
}: ProjectTypologyFiltersProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  if (filters.length <= 1) {
    return null;
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;

    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % filters.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + filters.length) % filters.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = filters.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const nextFilter = filters[nextIndex];
      onSelect(nextFilter.key);

      const buttons = containerRef.current?.querySelectorAll<HTMLButtonElement>('button[role="tab"]');
      if (buttons && buttons[nextIndex]) {
        buttons[nextIndex].focus();
      }
    }
  };

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label="Select configuration category"
      className="flex items-center gap-2 overflow-x-auto overscroll-x-contain pb-1 border-b border-[var(--color-border)] [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden select-none"
    >
      {filters.map((filter, idx) => {
        const isSelected = selectedKey === filter.key;
        return (
          <button
            key={filter.key}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls="configurations-grid"
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onSelect(filter.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative px-3.5 sm:px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-display font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer rounded-t-lg focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
              isSelected
                ? 'text-[#E85D3F] bg-[#E85D3F]/[0.05]'
                : 'text-[#111111]/70 hover:text-[#111111] hover:bg-black/[0.03]'
            }`}
          >
            <span>{filter.label}</span>
            <span
              className={`ml-1.5 text-[11px] font-medium tabular-nums ${
                isSelected ? 'text-[#E85D3F]/85' : 'text-[#111111]/45'
              }`}
            >
              ({filter.count})
            </span>

            {/* Active bottom indicator bar */}
            {isSelected && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-[#E85D3F] rounded-full"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
