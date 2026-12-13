'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileCheck2, Table2 } from 'lucide-react';
import type { PortfolioItemDto } from '@/src/domain/portfolios/dto/portfolioDto';
import {
  PORTFOLIO_ITEM_TYPE_LABELS,
  formatFurnishingLabel,
  formatInrCurrency,
  formatProjectStageLabel,
  formatPropertyTypeLabel,
} from './portfolioFormatters';

interface PortfolioComparisonPreviewProps {
  items: PortfolioItemDto[];
}

export function PortfolioComparisonPreview({ items }: PortfolioComparisonPreviewProps) {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  return (
    <div
      className="bg-white border border-neutral-200 rounded-xl overflow-hidden"
      data-testid="portfolio-comparison-preview"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAFAF8] transition-colors"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Table2 className="w-4 h-4 text-[#E85D3F] shrink-0" />
          <div>
            <span className="text-sm font-display font-bold text-neutral-900">
              Comparison Matrix Preview ({items.length})
            </span>
            <span className="hidden sm:inline text-xs font-body text-neutral-500 ml-2">
              Live side-by-side summary synced with your shortlist order
            </span>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-neutral-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-neutral-500 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-neutral-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-body">
            <thead>
              <tr className="bg-[#FAFAF8] border-b border-neutral-200 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Property</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Locality</th>
                <th className="py-2.5 px-3">Config &amp; Area</th>
                <th className="py-2.5 px-3">Price / Rent</th>
                <th className="py-2.5 px-3">Status &amp; Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {items.map((item) => {
                const p = item.preview;
                const isRental = item.itemType === 'RENTAL_LISTING';
                return (
                  <tr key={item.id} className="hover:bg-[#FAFAF8]/60 align-top">
                    <td className="py-3 px-3 font-mono text-neutral-500 tabular-nums">
                      #{item.sortOrder + 1}
                    </td>
                    <td className="py-3 px-3 min-w-[200px]">
                      <div className="font-display font-bold text-neutral-900">
                        {p?.title || item.itemType}
                      </div>
                      {item.recommendationTier === 'BEST_MATCH' && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-[#E85D3F]/10 text-[#C94429] text-[10px] font-display font-semibold">
                          Best Match
                        </span>
                      )}
                      {item.recommendationTier === 'ALTERNATIVE' && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 text-[10px] font-display font-semibold">
                          Alternative
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-neutral-700">
                      <div>{PORTFOLIO_ITEM_TYPE_LABELS[item.itemType]}</div>
                      {p?.propertyType && (
                        <div className="text-[11px] text-neutral-500">
                          {formatPropertyTypeLabel(p.propertyType)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-neutral-700 min-w-[140px]">
                      {[p?.localityName, p?.cityName].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-3 text-neutral-700 min-w-[150px]">
                      <div>{p?.configurationSummary || '—'}</div>
                      {p?.areaSummary && (
                        <div className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                          {p.areaSummary}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 min-w-[150px] tabular-nums">
                      <div className="font-display font-bold text-neutral-900">
                        {p?.displayedPriceLabel || item.priceOverrideLabel || '—'}
                      </div>
                      {p?.isPriceOverride && (
                        <div className="text-[11px] text-[#C94429] font-medium">
                          Indicative override
                        </div>
                      )}
                      {isRental && (p?.securityDepositAmount || p?.maintenanceAmount) && (
                        <div className="text-[11px] text-neutral-500 mt-0.5">
                          {[
                            p.securityDepositAmount
                              ? `Dep: ${formatInrCurrency(p.securityDepositAmount)}`
                              : null,
                            p.maintenanceAmount
                              ? `Maint: ${formatInrCurrency(p.maintenanceAmount)}/mo`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 min-w-[150px] text-neutral-700">
                      <div>
                        {item.itemType === 'PROJECT'
                          ? p?.possessionSummary || formatProjectStageLabel(p?.projectStatus)
                          : p?.furnishing
                          ? formatFurnishingLabel(p.furnishing)
                          : p?.possessionSummary || '—'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {p?.reraVerified && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <FileCheck2 className="w-3 h-3" />
                            RERA
                          </span>
                        )}
                        {item.includeBrochureLink && (
                          <span className="text-[11px] text-neutral-600">Brochure link on</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
