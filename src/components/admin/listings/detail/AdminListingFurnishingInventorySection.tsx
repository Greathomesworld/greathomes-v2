'use client';

import React from 'react';
import Link from 'next/link';
import { Armchair, Edit3 } from 'lucide-react';
import type { AdminListingFurnishingDto } from '@/src/domain/furnishings/dto';
import {
  formatFurnishingStatusLabel,
  groupFurnishingsByCategory,
  MISSING_VALUE_LABEL,
} from '../listingDetailFormatters';

interface AdminListingFurnishingInventorySectionProps {
  furnishings?: AdminListingFurnishingDto[] | null;
  furnishingStatus?: string | null;
  propertyType?: string | null;
  editHref?: string;
  canManageFurnishings: boolean;
}

/**
 * Displays in-unit furnishing inventory strictly separate from Amenities.
 * Never renders `internalNotes` or staff-only metadata.
 * Never fabricates inventory entries or quantities.
 */
export function AdminListingFurnishingInventorySection({
  furnishings,
  furnishingStatus,
  propertyType,
  editHref,
  canManageFurnishings,
}: AdminListingFurnishingInventorySectionProps) {
  const isPlot = (propertyType || '').toUpperCase() === 'PLOT';
  const grouped = groupFurnishingsByCategory(furnishings);
  const totalCount = grouped.reduce((acc, g) => acc + g.items.length, 0);
  const statusLabel = formatFurnishingStatusLabel(furnishingStatus);

  return (
    <section
      aria-label="Furnishing Inventory"
      className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
        <div>
          <div className="flex items-center gap-2.5">
            <Armchair className="h-5 w-5 text-accent shrink-0" />
            <h3 className="font-display text-base font-bold text-neutral-900">
              Furnishing Inventory ({totalCount})
            </h3>
          </div>
          <p className="font-body text-xs text-neutral-500 mt-0.5">
            In-unit furniture, fixtures, and appliances recorded on this listing.
            {!isPlot && statusLabel !== MISSING_VALUE_LABEL && (
              <>
                {' '}
                Furnishing level:{' '}
                <span className="font-display font-semibold text-neutral-700">{statusLabel}</span>.
              </>
            )}
          </p>
        </div>

        {!isPlot && canManageFurnishings && editHref && (
          <Link
            href={editHref}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit Inventory</span>
          </Link>
        )}
      </div>

      {isPlot && totalCount === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-200 bg-[#FAFAF8] p-5 text-center space-y-1">
          <p className="font-display text-sm font-semibold text-neutral-700">
            Not applicable for Residential Plots
          </p>
          <p className="font-body text-xs text-neutral-500">
            In-unit furnishing inventory applies only to built residential properties.
          </p>
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-200 bg-[#FAFAF8] p-6 text-center space-y-1">
          <p className="font-display text-sm font-semibold text-neutral-700">
            No furnishing inventory recorded
          </p>
          <p className="font-body text-xs text-neutral-500">
            No itemized furniture, fixtures, or appliances have been added to this listing.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => (
            <div key={group.categoryKey} className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-xs font-semibold text-neutral-500">
                  {group.categoryLabel}
                </h4>
                <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-neutral-200/80">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAFAF8] border-b border-neutral-200/80 font-display text-xs font-semibold text-neutral-600">
                      <th className="py-2.5 px-3.5">Item</th>
                      <th className="py-2.5 px-3.5">Quantity</th>
                      <th className="py-2.5 px-3.5">Brand</th>
                      <th className="py-2.5 px-3.5">Condition</th>
                      <th className="py-2.5 px-3.5">Specification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 font-body text-xs text-neutral-800">
                    {group.items.map((item) => (
                      <tr key={item.id} className="hover:bg-[#FAFAF8]/70 transition-colors">
                        <td className="py-2.5 px-3.5 font-display font-semibold text-neutral-900">
                          {item.name}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono tabular-nums text-neutral-900 whitespace-nowrap">
                          {item.quantityDisplay}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {item.brand ? (
                            <span className="text-neutral-800">{item.brand}</span>
                          ) : (
                            <span className="italic text-neutral-400">{MISSING_VALUE_LABEL}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          {item.conditionLabel ? (
                            <span className="text-neutral-800">{item.conditionLabel}</span>
                          ) : (
                            <span className="italic text-neutral-400">{MISSING_VALUE_LABEL}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {item.specification ? (
                            <span className="text-neutral-700">{item.specification}</span>
                          ) : (
                            <span className="italic text-neutral-400">{MISSING_VALUE_LABEL}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
