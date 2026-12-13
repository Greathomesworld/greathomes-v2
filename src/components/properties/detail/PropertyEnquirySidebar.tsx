import React from 'react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { PropertyEnquiryActions } from './PropertyEnquiryActions';

interface PropertyEnquirySidebarProps {
  listing: PropertyDetailViewModel;
}

/**
 * PropertyEnquirySidebar
 *
 * Concise desktop sticky assistance & enquiry sidebar.
 * - Displays primary price (Asking Price / Monthly Rent) + conversion actions (Enquire, Call, WhatsApp, Site Visit).
 * - Does NOT duplicate full property specifications, complete rental financial breakdown,
 *   or a second Verification Details card (Verification lives once in PropertyVerificationSection).
 */
export function PropertyEnquirySidebar({ listing }: PropertyEnquirySidebarProps) {
  const isResale = listing.mode === 'RESALE';
  const primaryPrice = isResale ? listing.formattedAskingPrice : listing.formattedMonthlyRent;
  const priceLabel = isResale ? 'Asking Price' : 'Monthly Rent';
  const hasPositiveMaintenance =
    !isResale &&
    typeof listing.maintenance === 'number' &&
    listing.maintenance > 0 &&
    Boolean(listing.formattedMaintenance);

  return (
    <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-xs space-y-5">
      {/* Price Header */}
      <div className="space-y-1 pb-4 border-b border-[#E6E2DC]/75">
        <span className="text-[11px] font-display font-semibold tracking-wide text-[#111111]/55 block">
          {priceLabel}
        </span>
        <p className="text-2xl font-display font-bold text-[#111111] tracking-tight tabular-nums">
          {primaryPrice}
        </p>
        {hasPositiveMaintenance && (
          <p className="text-xs font-body text-[#111111]/65 tabular-nums">
            + {listing.formattedMaintenance} maintenance
          </p>
        )}
      </div>

      {/* Assistance Heading */}
      <div className="space-y-1">
        <h2 className="text-base font-display font-bold text-[#111111] leading-snug">
          Get Assistance from <span className="text-[#E85D3F]">Great Homes</span>
        </h2>
        <p className="text-xs text-[#111111]/65 font-body leading-relaxed">
          {isResale
            ? 'Help with property details, seller coordination, and an assisted site visit.'
            : 'Help with lease details, landlord coordination, and a guided property viewing.'}
        </p>
      </div>

      {/* Primary & Secondary Conversion CTAs */}
      <PropertyEnquiryActions listing={listing} variant="sidebar" />

      {/* Compact Listing Reference Footer */}
      <div className="pt-4 border-t border-[#E6E2DC]/75 space-y-1.5 text-xs font-body">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#111111]/55 shrink-0">Listed By</span>
          <span className="font-display font-semibold text-[#111111] truncate">
            {listing.listingPartyLabel}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#111111]/55 shrink-0">Reference</span>
          <span className="font-display font-medium text-[#111111]/80 truncate max-w-[190px]">
            {listing.slug}
          </span>
        </div>
      </div>
    </div>
  );
}
