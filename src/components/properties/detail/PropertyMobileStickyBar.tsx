import React from 'react';
import { ArrowRight } from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { EnquiryTriggerButton } from '@/src/components/enquiry/EnquiryTriggerButton';
import { buildPropertyEnquiryContext } from './PropertyEnquiryActions';

interface PropertyMobileStickyBarProps {
  listing: PropertyDetailViewModel;
}

export function PropertyMobileStickyBar({ listing }: PropertyMobileStickyBarProps) {
  const isResale = listing.mode === 'RESALE';
  const primaryPrice = isResale ? listing.formattedAskingPrice : listing.formattedMonthlyRent;
  const priceLabel = isResale ? 'Asking Price' : 'Monthly Rent';
  const hasPositiveMaintenance =
    !isResale &&
    typeof listing.maintenance === 'number' &&
    listing.maintenance > 0 &&
    Boolean(listing.formattedMaintenance);

  const subContext = isResale
    ? listing.primaryAreaDisplay || listing.configuration
    : hasPositiveMaintenance
      ? `+ ${listing.formattedMaintenance}`
      : listing.primaryAreaDisplay || listing.configuration;

  const enquiryContext = {
    ...buildPropertyEnquiryContext(listing),
    requestSiteVisit: true,
    preferredContact: 'PHONE' as const,
  };

  return (
    <aside
      aria-label="Mobile property enquiry bar"
      className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:bottom-0 z-40 lg:hidden bg-white/95 backdrop-blur-md border-t border-[#E6E2DC] px-4 py-2 md:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]"
    >
      <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <span className="text-[10px] font-display font-semibold text-[#111111]/55 block leading-tight">
            {priceLabel}
          </span>
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-base sm:text-lg font-display font-bold text-[#111111] tracking-tight tabular-nums whitespace-nowrap">
              {primaryPrice}
            </span>
            {subContext && (
              <span className="text-[11px] font-body text-[#111111]/55 truncate">
                {subContext}
              </span>
            )}
          </div>
        </div>

        <EnquiryTriggerButton
          contextData={enquiryContext}
          className="min-h-[44px] py-2.5 px-4 sm:px-5 rounded-xl bg-[#E85D3F] hover:bg-[#D44C2F] text-white text-xs font-display font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          <span>Enquire Now</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </EnquiryTriggerButton>
      </div>
    </aside>
  );
}
