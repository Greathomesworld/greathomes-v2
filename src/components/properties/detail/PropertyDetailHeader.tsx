import React from 'react';
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';

interface PropertyDetailHeaderProps {
  listing: PropertyDetailViewModel;
}

/**
 * PropertyDetailHeader
 *
 * Hero title, project/locality subtitle, and responsive (<lg) primary price readout.
 * Desktop (lg+) displays the primary price in the adjacent sticky assistance panel
 * to avoid duplicating the commercial price block across the hero fold.
 */
export function PropertyDetailHeader({ listing }: PropertyDetailHeaderProps) {
  const isResale = listing.mode === 'RESALE';
  const primaryPrice = isResale ? listing.formattedAskingPrice : listing.formattedMonthlyRent;
  const priceLabel = isResale ? 'Asking Price' : 'Monthly Rent';
  const hasPositiveMaintenance =
    !isResale &&
    typeof listing.maintenance === 'number' &&
    listing.maintenance > 0 &&
    Boolean(listing.formattedMaintenance);

  return (
    <header className="pt-1">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="text-2xl sm:text-[28px] lg:text-[32px] font-serif text-[#111111] tracking-tight leading-snug text-balance">
            {listing.title}
          </h1>

          {/* Unified Project & Locality Subtitle */}
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs sm:text-sm text-[#111111]/75 font-body">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <MapPin className="w-4 h-4 text-[#E85D3F] shrink-0" />
              {listing.location ? (
                <Link
                  href={listing.location.url}
                  className="hover:text-[#E85D3F] transition-colors font-medium text-[#111111]/85 truncate"
                >
                  {listing.locationDisplay}
                </Link>
              ) : (
                <span className="font-medium text-[#111111]/85 truncate">
                  {listing.locationDisplay}
                </span>
              )}
            </span>

            {listing.project ? (
              <>
                <span aria-hidden="true" className="text-[#111111]/30">
                  ·
                </span>
                <Link
                  href={listing.project.url}
                  className="font-display font-semibold text-[#111111] underline decoration-[#111111]/25 hover:decoration-[#E85D3F] hover:text-[#E85D3F] underline-offset-4 transition-colors truncate"
                >
                  {`Part of ${listing.project.name}`}
                </Link>
              </>
            ) : listing.customProjectDisplay ? (
              <>
                <span aria-hidden="true" className="text-[#111111]/30">
                  ·
                </span>
                <span className="font-display font-semibold text-[#111111]/85 truncate">
                  {listing.customProjectDisplay}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Mobile & Tablet Price Readout (<lg; desktop price sits in the right sticky panel) */}
        <div className="lg:hidden flex items-baseline sm:flex-col sm:items-end justify-between sm:justify-start gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E6E2DC]/70 shrink-0">
          <div>
            <span className="text-[11px] font-body text-[#111111]/55 block sm:text-right">
              {priceLabel}
            </span>
            <span className="text-xl sm:text-2xl font-display font-bold text-[#111111] tracking-tight tabular-nums block leading-tight">
              {primaryPrice}
            </span>
          </div>
          {hasPositiveMaintenance && (
            <span className="text-xs font-body text-[#111111]/60 tabular-nums">
              + {listing.formattedMaintenance} maint.
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
