'use client';

import React from 'react';
import { Building2, Home, ChevronRight } from 'lucide-react';
import { TypologyCategorySummary } from './typologyModel';

interface ProjectConfigurationSummaryStripProps {
  summaries: TypologyCategorySummary[];
  selectedCategoryKey: string;
  onSelectCategory: (categoryKey: string) => void;
}

/**
 * Part A: Configurations Summary
 * Renders dynamic BHK category summary cards (e.g. 2 BHK Apartment, 3 BHK Apartment)
 * with basis-safe area ranges and PoR-safe price ranges derived strictly from stored records.
 */
export function ProjectConfigurationSummaryStrip({
  summaries,
  selectedCategoryKey,
  onSelectCategory,
}: ProjectConfigurationSummaryStripProps) {
  if (!summaries || summaries.length === 0) return null;

  return (
    <div
      aria-label="Project configuration summaries"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-4"
    >
      {summaries.map((summary) => {
        const isActive = selectedCategoryKey === summary.key;
        const isHouseLike =
          summary.typology === 'VILLA' ||
          summary.typology === 'BUNGALOW' ||
          summary.typology === 'DUPLEX' ||
          summary.typology === 'PENTHOUSE';
        const Icon = isHouseLike ? Home : Building2;

        return (
          <button
            key={summary.key}
            type="button"
            onClick={() => onSelectCategory(summary.key)}
            aria-pressed={isActive}
            data-config-summary-card={summary.key}
            className={`group text-left rounded-xl border px-3.5 py-3 sm:p-5 transition-all duration-200 cursor-pointer flex flex-col justify-between gap-2 sm:gap-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
              isActive
                ? 'bg-[#E85D3F]/[0.03] border-[#E85D3F] shadow-xs'
                : 'bg-white border-[var(--color-border)] hover:border-[#111111]/30 hover:shadow-xs'
            }`}
          >
            {/* Card Header: Mobile = Single compact row (Title + Layout Count); Desktop (sm+) = Icon + Title + Layouts/Floor Plans + Chevron */}
            <div className="flex items-center sm:items-start justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`hidden sm:flex w-9 h-9 rounded-lg items-center justify-center shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#E85D3F] text-white'
                      : 'bg-[#F7F7F5] text-[#E85D3F] border border-[var(--color-border)]/70 group-hover:bg-[#E85D3F]/10'
                  }`}
                  aria-hidden="true"
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold font-display text-[#111111] tracking-tight leading-snug truncate">
                    {summary.label}
                  </h3>
                  <p className="hidden sm:block text-xs text-[var(--color-foreground)]/55 font-body tabular-nums mt-0.5">
                    {summary.layoutCount}{' '}
                    {summary.layoutCount === 1 ? 'Layout' : 'Layouts'}
                    {summary.totalFloorPlansCount > 0 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        {summary.totalFloorPlansCount}{' '}
                        {summary.totalFloorPlansCount === 1 ? 'Floor Plan' : 'Floor Plans'}
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0 sm:mt-1">
                <span
                  className={`sm:hidden text-xs font-body tabular-nums whitespace-nowrap ${
                    isActive
                      ? 'text-[#E85D3F] font-semibold'
                      : 'text-[var(--color-foreground)]/60 font-medium'
                  }`}
                >
                  {summary.layoutCount}{' '}
                  {summary.layoutCount === 1 ? 'Layout' : 'Layouts'}
                </span>
                <ChevronRight
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-transform duration-200 ${
                    isActive
                      ? 'text-[#E85D3F] translate-x-0.5'
                      : 'text-[var(--color-foreground)]/35 group-hover:text-[#111111] group-hover:translate-x-0.5'
                  }`}
                  aria-hidden="true"
                />
              </div>
            </div>

            {/* Area Range (Strictly Basis-Safe) & Price Range (Strictly PoR-Safe) */}
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] gap-x-3 gap-y-1.5 items-start pt-2 border-t border-[var(--color-border)]/60 sm:block sm:space-y-3 sm:pt-3 sm:border-[var(--color-border)]/70">
              {/* Area Section */}
              <div className="min-w-0">
                {summary.areaBasisRanges.length > 0 ? (
                  <div className="space-y-1.5 sm:space-y-2">
                    {summary.areaBasisRanges.map((range) => (
                      <div key={range.basis} className="space-y-0.5">
                        <p className="text-[11px] leading-tight text-[var(--color-foreground)]/55 font-body">
                          {range.label}
                          {summary.hasMixedAreaBases && (
                            <span className="text-[var(--color-foreground)]/45 tabular-nums">
                              {' '}
                              ({range.count})
                            </span>
                          )}
                        </p>
                        <p className="text-[13px] sm:text-sm font-semibold font-display text-[#111111] tabular-nums leading-snug">
                          {range.display}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <p className="text-[11px] leading-tight text-[var(--color-foreground)]/55 font-body">
                      Area
                    </p>
                    <p className="text-[13px] sm:text-sm font-medium font-display text-[var(--color-foreground)]/65 leading-snug">
                      Area on Request
                    </p>
                  </div>
                )}
              </div>

              {/* Price Range Section */}
              <div className="min-w-0 text-right sm:text-left space-y-0.5">
                <p className="text-[11px] leading-tight text-[var(--color-foreground)]/55 font-body">
                  {summary.isPriceOnRequest
                    ? 'Pricing'
                    : summary.minPrice === summary.maxPrice
                      ? 'Starting Price'
                      : 'Price Range'}
                </p>
                <p className="text-[13px] sm:text-base font-bold font-display text-[#111111] tabular-nums leading-snug">
                  {summary.priceRangeDisplay}
                </p>
                {summary.hasMixedPriceOnRequest && (
                  <p className="text-[10.5px] sm:text-[11px] leading-tight text-[var(--color-foreground)]/55 font-body">
                    {summary.porLayoutCount === 1
                      ? '1 layout Price on Request'
                      : `${summary.porLayoutCount} layouts Price on Request`}
                  </p>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
