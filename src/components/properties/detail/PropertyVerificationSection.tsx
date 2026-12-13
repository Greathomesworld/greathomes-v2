import React from 'react';
import {
  ShieldCheck,
  Lock,
  Award,
  FileText,
  Receipt,
  FileCheck,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { formatIndianDateDisplay } from '@/src/domain/projects/formatters/publicPropertyFormatters';

interface PropertyVerificationSectionProps {
  listing: PropertyDetailViewModel;
}

/**
 * PropertyVerificationSection
 *
 * Single consolidated Verification & Trust section for both Resale and Rental detail pages.
 * - Replaces previously duplicated mobile Overview verification card and desktop Sidebar verification card.
 * - Accurately distinguishes genuinely verified listings from pending listings (never calls unverified verified).
 * - Never claims a security deposit is refundable without canonical backing.
 */
export function PropertyVerificationSection({
  listing,
}: PropertyVerificationSectionProps) {
  const isResale = listing.mode === 'RESALE';
  const verifiedDateDisplay = listing.isVerified
    ? formatIndianDateDisplay(listing.verifiedAt)
    : null;

  const pillars = isResale
    ? [
        {
          icon: listing.isVerified ? ShieldCheck : Clock,
          iconColor: listing.isVerified ? 'text-[#218C5A]' : 'text-[#111111]/65',
          title: listing.isVerified ? 'Listing Verified' : 'Verification Review Pending',
          description: listing.isVerified
            ? 'Core listing records, specifications, and ownership details were reviewed by Great Homes prior to verification.'
            : 'This listing has not yet completed Great Homes verification. Our advisors can review documentation before you proceed.',
        },
        {
          icon: Lock,
          iconColor: 'text-[#E85D3F]',
          title: 'Floor & Unit Privacy',
          description:
            'Specific unit numbers and exact floor digits remain private until an assisted viewing is confirmed.',
        },
        {
          icon: Award,
          iconColor: 'text-[#111111]',
          title: 'Transparent Asking Price',
          description:
            'Total asking price is published directly from the listing record without derived per-sq.ft. estimates.',
        },
        {
          icon: FileText,
          iconColor: 'text-[#111111]/75',
          title: 'Documentation Assistance',
          description:
            'Great Homes advisors assist with agreement checks, society NOC coordination, and registration steps.',
        },
      ]
    : [
        {
          icon: listing.isVerified ? ShieldCheck : Clock,
          iconColor: listing.isVerified ? 'text-[#218C5A]' : 'text-[#111111]/65',
          title: listing.isVerified ? 'Listing Verified' : 'Verification Review Pending',
          description: listing.isVerified
            ? 'Core listing records, landlord authorization, and society letting terms were reviewed by Great Homes.'
            : 'This rental listing has not yet completed Great Homes verification. Request assisted review before finalizing lease terms.',
        },
        {
          icon: Lock,
          iconColor: 'text-[#E85D3F]',
          title: 'Floor & Unit Privacy',
          description:
            'Exact unit and floor numbers remain protected for resident privacy until your assisted viewing is confirmed.',
        },
        {
          icon: Receipt,
          iconColor: 'text-[#111111]',
          title: 'Clear Lease Terms',
          description:
            'Recorded monthly rent, maintenance, and security deposit figures are presented separately without hidden assumptions.',
        },
        {
          icon: FileCheck,
          iconColor: 'text-[#111111]/75',
          title: 'Agreement Support',
          description:
            'Assistance with standardized rental agreement drafting, tenant verification guidelines, and move-in handover.',
        },
      ];

  const statusMeta = [
    `Listed By: ${listing.listingPartyLabel}`,
    verifiedDateDisplay ? `Verified on ${verifiedDateDisplay}` : null,
  ].filter((p): p is string => Boolean(p));

  return (
    <section
      id="verification"
      aria-labelledby="property-verification-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E6E2DC]/70">
          <div className="space-y-0.5">
            <span className="text-[11px] font-display tracking-wide text-[#218C5A] font-semibold block">
              {isResale ? 'Buyer Assurance' : 'Tenant Assurance'}
            </span>
            <h2
              id="property-verification-heading"
              className="text-base sm:text-lg font-display font-bold text-[#111111]"
            >
              Verification &amp; Trust
            </h2>
            <p className="text-xs font-body text-[#111111]/60">
              {statusMeta.join(' · ')}
            </p>
          </div>

          {listing.isVerified ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#1E8E5A] text-white text-xs font-display font-semibold self-start sm:self-auto shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Verified Listing</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#FAFAF8] border border-[#E6E2DC] text-[#111111]/75 text-xs font-display font-semibold self-start sm:self-auto shrink-0">
              <Clock className="w-3.5 h-3.5 text-[#111111]/55" />
              <span>Verification Pending</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div key={pillar.title} className="space-y-1">
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 ${pillar.iconColor} shrink-0`} />
                  <h3 className="text-xs sm:text-sm font-display font-bold text-[#111111]">
                    {pillar.title}
                  </h3>
                </div>
                <p className="text-xs text-[#111111]/70 font-body leading-relaxed pl-6">
                  {pillar.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
