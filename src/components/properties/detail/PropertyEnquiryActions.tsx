import React from 'react';
import { ArrowRight, Calendar, MessageSquare, Phone } from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { EnquiryTriggerButton } from '@/src/components/enquiry/EnquiryTriggerButton';
import { PublicEnquiryContextDto } from '@/src/domain/enquiry/dto/enquiryDto';

export function buildPropertyEnquiryContext(
  listing: PropertyDetailViewModel
): PublicEnquiryContextDto {
  const isResale = listing.mode === 'RESALE';
  const priceDisplay = isResale ? listing.formattedAskingPrice : listing.formattedMonthlyRent;

  return {
    contextType: isResale ? 'RESALE' : 'RENTAL',
    title: listing.title,
    projectId: listing.project?.id,
    projectName: listing.project?.name,
    projectSlug: listing.project?.slug,
    listingId: listing.id,
    listingSlug: listing.slug,
    configuration: listing.configuration,
    propertyType: listing.propertyType,
    priceDisplay,
    locationName:
      listing.location?.name ||
      listing.project?.locationName ||
      listing.customLocalityDisplay ||
      'Kolkata',
    sourcePage: listing.canonicalUrl,
  };
}

interface PropertyEnquiryActionsProps {
  listing: PropertyDetailViewModel;
  variant: 'sidebar' | 'compact';
}

/**
 * PropertyEnquiryActions
 *
 * Shared enquiry CTA stack preserving all Great Homes conversion paths
 * (Enquire, Request Call, WhatsApp, Schedule Site Visit) and CRM lead attribution.
 */
export function PropertyEnquiryActions({ listing, variant }: PropertyEnquiryActionsProps) {
  const baseEnquiryContext = buildPropertyEnquiryContext(listing);

  if (variant === 'compact') {
    return (
      <div className="grid grid-cols-12 gap-2">
        <EnquiryTriggerButton
          contextData={{
            ...baseEnquiryContext,
            requestSiteVisit: true,
            preferredContact: 'PHONE',
          }}
          className="col-span-5 min-h-[44px] py-2.5 px-3 rounded-xl bg-[#E85D3F] hover:bg-[#D44C2F] text-white text-xs font-display font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
        >
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Site Visit</span>
        </EnquiryTriggerButton>

        <EnquiryTriggerButton
          contextData={{
            ...baseEnquiryContext,
            requestSiteVisit: false,
            preferredContact: 'PHONE',
          }}
          className="col-span-3 min-h-[44px] py-2.5 px-2 rounded-xl bg-white hover:bg-[#FAFAF8] text-[#111111] border border-[#E6E2DC] text-xs font-display font-semibold flex items-center justify-center gap-1 shadow-2xs transition-colors cursor-pointer"
        >
          <Phone className="w-3.5 h-3.5 text-[#111111]/75 shrink-0" />
          <span className="truncate">Call</span>
        </EnquiryTriggerButton>

        <EnquiryTriggerButton
          contextData={{
            ...baseEnquiryContext,
            requestSiteVisit: false,
            preferredContact: 'WHATSAPP',
          }}
          className="col-span-4 min-h-[44px] py-2.5 px-2.5 rounded-xl bg-white hover:bg-[#FAFAF8] text-[#111111] border border-[#E6E2DC] text-xs font-display font-semibold flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#218C5A] shrink-0" />
          <span className="truncate">WhatsApp</span>
        </EnquiryTriggerButton>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <EnquiryTriggerButton
        contextData={{
          ...baseEnquiryContext,
          requestSiteVisit: true,
          preferredContact: 'PHONE',
        }}
        className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-[#E85D3F] hover:bg-[#D44C2F] text-white text-xs sm:text-sm font-display font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
      >
        <span>Enquire About This Property</span>
        <ArrowRight className="w-4 h-4 shrink-0" />
      </EnquiryTriggerButton>

      <div className="grid grid-cols-2 gap-2.5">
        <EnquiryTriggerButton
          contextData={{
            ...baseEnquiryContext,
            requestSiteVisit: false,
            preferredContact: 'PHONE',
          }}
          className="min-h-[42px] py-2.5 px-3 rounded-xl bg-white hover:bg-[#FAFAF8] text-[#111111] border border-[#E6E2DC] text-xs font-display font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
        >
          <Phone className="w-3.5 h-3.5 text-[#111111]/75 shrink-0" />
          <span>Request a Call</span>
        </EnquiryTriggerButton>

        <EnquiryTriggerButton
          contextData={{
            ...baseEnquiryContext,
            requestSiteVisit: false,
            preferredContact: 'WHATSAPP',
          }}
          className="min-h-[42px] py-2.5 px-3 rounded-xl bg-white hover:bg-[#FAFAF8] text-[#111111] border border-[#E6E2DC] text-xs font-display font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#218C5A] shrink-0" />
          <span>WhatsApp</span>
        </EnquiryTriggerButton>
      </div>

      <EnquiryTriggerButton
        contextData={{
          ...baseEnquiryContext,
          requestSiteVisit: true,
          preferredContact: 'PHONE',
        }}
        className="w-full min-h-[42px] py-2.5 px-4 rounded-xl bg-white hover:bg-[#FFF5F0] text-[#111111] border border-[#E85D3F]/55 hover:border-[#E85D3F] text-xs font-display font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <Calendar className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" />
        <span>Schedule a Site Visit</span>
      </EnquiryTriggerButton>
    </div>
  );
}
