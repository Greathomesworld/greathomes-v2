import React from 'react';
import { BedDouble, Maximize2, Layers, Armchair } from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { PropertyEnquiryActions } from './PropertyEnquiryActions';

interface PropertyQuickHighlightsProps {
  listing: PropertyDetailViewModel;
}

interface QuickHighlightItem {
  key: string;
  label: string;
  value: string;
  helper?: string;
  icon: React.ElementType;
}

function getAreaHelperText(
  areaLabel: 'Plot Area' | 'Carpet Area' | 'Built-up Area' | 'Super Built-up Area'
): string {
  switch (areaLabel) {
    case 'Carpet Area':
      return 'Usable indoor space';
    case 'Built-up Area':
      return 'Indoor space + walls';
    case 'Super Built-up Area':
      return 'Includes shared areas';
    case 'Plot Area':
      return 'Total land area';
  }
}

function getFloorHelperText(floorCategory?: string | null): string {
  switch ((floorCategory || '').trim().toUpperCase()) {
    case 'GROUND_FLOOR':
      return 'Easy ground-level access';
    case 'LOWER_FLOOR':
    case 'LOW_FLOOR':
      return 'Located on a lower floor';
    case 'MID_FLOOR':
      return 'Located on a middle floor';
    case 'HIGHER_FLOOR':
    case 'HIGH_FLOOR':
      return 'Located on an upper floor';
    case 'TOP_FLOOR':
      return 'Located on the top floor';
    default:
      return 'Floor position in building';
  }
}

function getFurnishingHelperText(
  furnishing?: string | null,
  itemCount = 0
): string {
  if (itemCount > 0) {
    return `${itemCount} ${itemCount === 1 ? 'item' : 'items'} included`;
  }
  switch ((furnishing || '').trim().toUpperCase()) {
    case 'FULLY_FURNISHED':
      return 'Move-in ready with furnishings';
    case 'SEMI_FURNISHED':
      return 'Ready with essential furnishings';
    case 'UNFURNISHED':
      return 'Ready for your own furniture';
    default:
      return 'Furnishing details shared on visit';
  }
}

/**
 * PropertyQuickHighlights
 *
 * ONE compact, scannable quick-specification strip (max 4 key facts:
 * Home Layout/Type, Primary Available Area with plain-English meaning,
 * Floor Level, Furnishing).
 * Does NOT repeat header price/location, Facing, Possession, or the full specification table.
 *
 * Also renders concise mobile/tablet (<lg) primary enquiry actions right in the hero fold.
 */
export function PropertyQuickHighlights({ listing }: PropertyQuickHighlightsProps) {
  const isPlot = listing.propertyType === 'PLOT';

  const summaryItems: QuickHighlightItem[] = [
    isPlot
      ? {
          key: 'type',
          label: 'Property Type',
          value: listing.propertyTypeDisplay,
          helper:
            listing.typologyDisplay && listing.typologyDisplay !== listing.propertyTypeDisplay
              ? listing.typologyDisplay
              : 'Residential land',
          icon: Layers,
        }
      : {
          key: 'layout',
          label: listing.configuration ? 'Home Layout' : 'Property Type',
          value: listing.configuration || listing.propertyTypeDisplay,
          helper:
            listing.configuration && listing.propertyTypeDisplay
              ? listing.propertyTypeDisplay
              : undefined,
          icon: BedDouble,
        },
    ...(listing.primaryAreaDisplay && listing.primaryAreaLabel
      ? [
          {
            key: 'area',
            label: listing.primaryAreaLabel,
            value: listing.primaryAreaDisplay,
            helper: getAreaHelperText(listing.primaryAreaLabel),
            icon: Maximize2,
          },
        ]
      : []),
    ...(!isPlot && listing.floorCategoryDisplay
      ? [
          {
            key: 'floor',
            label: 'Floor Level',
            value: listing.floorCategoryDisplay,
            helper: getFloorHelperText(listing.floorCategory),
            icon: Layers,
          },
        ]
      : []),
    ...(!isPlot && listing.furnishingDisplay
      ? [
          {
            key: 'furnishing',
            label: 'Furnishing',
            value: listing.furnishingDisplay,
            helper: getFurnishingHelperText(listing.furnishing, listing.furnishings.length),
            icon: Armchair,
          },
        ]
      : []),
  ];

  const gridColsClass =
    summaryItems.length <= 1
      ? 'grid-cols-1'
      : summaryItems.length === 2
        ? 'grid-cols-2'
        : summaryItems.length === 3
          ? 'grid-cols-2 sm:grid-cols-3'
          : 'grid-cols-2 sm:grid-cols-4';

  return (
    <div className="space-y-3.5">
      {/* Unified Compact Quick-Specification Strip (Desktop & Mobile) */}
      <div
        aria-label="Quick property summary"
        className={`grid ${gridColsClass} bg-white rounded-2xl border border-[#E6E2DC] shadow-2xs overflow-hidden`}
      >
        {summaryItems.map((item, idx) => {
          const Icon = item.icon;
          const borderClasses =
            idx > 0 ? 'border-t sm:border-t-0 sm:border-l border-[#E6E2DC]/75' : '';
          const oddRightBorder =
            idx % 2 === 1 ? 'border-l border-[#E6E2DC]/75' : '';
          const topRowMobileReset = idx < 2 ? 'border-t-0' : '';

          return (
            <div
              key={item.key}
              className={`px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-start gap-2.5 min-w-0 ${borderClasses} ${oddRightBorder} ${topRowMobileReset}`}
            >
              <div className="w-8 h-8 rounded-lg bg-[#FAFAF8] border border-[#E6E2DC]/80 flex items-center justify-center text-[#E85D3F] shrink-0 mt-0.5">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-display font-medium text-[#111111]/60 block truncate">
                  {item.label}
                </span>
                <span className="text-xs sm:text-[14px] font-display font-bold text-[#111111] tabular-nums block truncate leading-snug mt-0.5">
                  {item.value}
                </span>
                {item.helper && (
                  <span className="text-[10px] sm:text-[11px] font-body text-[#111111]/55 block truncate mt-0.5">
                    {item.helper}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile & Tablet (<lg) Concise Primary Enquiry Actions */}
      <div className="lg:hidden">
        <PropertyEnquiryActions listing={listing} variant="compact" />
      </div>
    </div>
  );
}
