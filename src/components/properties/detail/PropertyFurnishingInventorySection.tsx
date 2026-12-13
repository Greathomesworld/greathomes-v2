import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { PublicListingFurnishingDto } from '@/src/domain/furnishings/dto';
import {
  groupFurnishingsForPublicDisplay,
  type GroupedPublicFurnishingCategory,
} from '@/src/domain/projects/formatters/publicPropertyFormatters';
import { resolveFurnishingIcon } from './furnishingIcons';

interface PropertyFurnishingInventorySectionProps {
  furnishings?: PublicListingFurnishingDto[];
  groupedFurnishings?: GroupedPublicFurnishingCategory[];
  totalCount?: number;
  mode: 'RESALE' | 'RENTAL';
}

function reconstructPublicFurnishingsFromGroups(
  groupedFurnishings?: GroupedPublicFurnishingCategory[]
): PublicListingFurnishingDto[] {
  if (!Array.isArray(groupedFurnishings) || groupedFurnishings.length === 0) {
    return [];
  }
  const items: PublicListingFurnishingDto[] = [];
  for (const group of groupedFurnishings) {
    if (!group || !Array.isArray(group.items)) continue;
    for (const item of group.items) {
      items.push({
        id: item.id,
        furnishingItemId: item.furnishingItemId,
        name: item.name,
        slug: item.slug,
        category: item.category as PublicListingFurnishingDto['category'],
        icon: item.icon,
        quantity: item.quantity,
        unit: item.unit as PublicListingFurnishingDto['unit'],
        brand: item.brand ?? null,
        condition: (item.condition ?? null) as PublicListingFurnishingDto['condition'],
        specification: item.specification ?? null,
        sortOrder: item.sortOrder,
      });
    }
  }
  return items;
}

/**
 * PropertyFurnishingInventorySection
 *
 * Tenant- and buyer-friendly, 3-column icon-led card showcase of actual recorded
 * in-unit furniture, appliances, and fixtures ("What's Included in This Home").
 *
 * Visual direction (Phase 4A.2.4):
 * - Matches the 3-column rounded card grid rhythm of the Amenities section while
 *   maintaining a distinct warm-neutral + coral (#F15B40) furnishing identity.
 * - Uses existing furnishingIcons.ts mapping across all 36 canonical items.
 *
 * Strict accuracy & privacy guarantees:
 * - Returns null when there is no recorded inventory (never infers items from Furnishing Status).
 * - Preserves canonical recorded names, quantities, brands, specifications, and honest conditions.
 * - NEVER exposes technical unit/condition enums or internalNotes.
 */
export function PropertyFurnishingInventorySection({
  furnishings,
  groupedFurnishings,
  totalCount,
  mode,
}: PropertyFurnishingInventorySectionProps) {
  const effectiveFurnishings =
    Array.isArray(furnishings) && furnishings.length > 0
      ? furnishings
      : reconstructPublicFurnishingsFromGroups(groupedFurnishings);

  const displayGroups = groupFurnishingsForPublicDisplay(effectiveFurnishings);
  const resolvedTotalCount =
    typeof totalCount === 'number' && totalCount > 0
      ? totalCount
      : displayGroups.reduce((sum, g) => sum + g.items.length, 0);

  if (displayGroups.length === 0 || resolvedTotalCount <= 0) {
    return null;
  }

  return (
    <section
      id="furnishings"
      data-listing-mode={mode}
      aria-labelledby="property-furnishings-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-4 sm:p-6 shadow-2xs space-y-6">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-[#E6E2DC]/80">
          <div className="min-w-0">
            <span className="text-[11px] font-display tracking-wide font-semibold block mb-0.5 text-[#F15B40]">
              Included with This Home
            </span>
            <h2
              id="property-furnishings-heading"
              className="text-base sm:text-lg font-display font-bold text-[#111111] text-balance"
            >
              What&apos;s Included in This Home
            </h2>
            <p className="text-xs sm:text-sm font-body text-[#111111]/65 mt-0.5 leading-relaxed">
              Furniture and appliances available with this property.
            </p>
          </div>

          <p className="text-xs font-body text-[#111111]/60 tabular-nums shrink-0">
            {resolvedTotalCount} {resolvedTotalCount === 1 ? 'item' : 'items'} included
          </p>
        </div>

        {/* Friendly Category Groups */}
        <div className="space-y-6">
          {displayGroups.map((group) => (
            <div
              key={group.categoryKey}
              data-furnishing-category={group.categoryKey}
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-display font-semibold text-[#111111]">
                  {group.categoryLabel}
                </h3>
                <span className="text-[11px] font-body text-[#111111]/55 tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3.5 items-stretch">
                {group.items.map((item) => {
                  const Icon = resolveFurnishingIcon({
                    icon: item.icon,
                    slug: item.slug,
                    name: item.name,
                    categoryKey: group.categoryKey,
                  });

                  const isAttention = item.conditionTone === 'attention';
                  const detailParts = [
                    item.brand,
                    !isAttention ? item.conditionLabel : null,
                  ].filter((part): part is string => Boolean(part));
                  const hasSecondaryDetails =
                    detailParts.length > 0 ||
                    Boolean(item.specification) ||
                    Boolean(isAttention && item.conditionLabel);

                  return (
                    <div
                      key={item.id}
                      className="h-full rounded-2xl bg-[#FAF8F5] border border-[#E6E2DC]/90 p-3 sm:p-3.5 shadow-[0_2px_8px_-4px_rgba(17,17,17,0.05)] hover:border-[#F15B40]/35 hover:shadow-[0_6px_16px_-6px_rgba(241,91,64,0.12)] transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none min-w-0 flex flex-col justify-between gap-2.5"
                    >
                      {/* Primary Icon + Name + Friendly Quantity */}
                      <div className="flex flex-col min-[420px]:flex-row items-start gap-2.5 sm:gap-3 min-w-0">
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#FFF1ED] ring-1 ring-[#F15B40]/20 shadow-[0_2px_8px_-3px_rgba(241,91,64,0.22)] flex items-center justify-center shrink-0">
                          <Icon
                            className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#F15B40]"
                            aria-hidden="true"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-display font-semibold text-[#111111] leading-snug break-words">
                            {item.name}
                          </p>
                          {item.quantityLabel && (
                            <p className="text-[11px] sm:text-xs font-body font-medium text-[#111111]/70 tabular-nums mt-0.5">
                              {item.quantityLabel}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Secondary Details: Brand, Condition, Specification */}
                      {hasSecondaryDetails && (
                        <div className="pt-2 border-t border-[#E6E2DC]/70 space-y-1 min-w-0">
                          {detailParts.length > 0 && (
                            <p className="text-[11px] font-body text-[#111111]/60 leading-snug break-words">
                              {detailParts.join(' · ')}
                            </p>
                          )}

                          {item.specification && (
                            <p className="text-[11px] font-body text-[#111111]/65 leading-snug break-words">
                              {item.specification}
                            </p>
                          )}

                          {isAttention && item.conditionLabel && (
                            <p className="inline-flex items-center gap-1 text-[11px] font-body font-medium text-amber-800">
                              <AlertCircle
                                className="w-3 h-3 text-amber-700 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{item.conditionLabel}</span>
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
