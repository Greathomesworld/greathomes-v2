'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Car,
  Sparkles,
  Maximize2,
  ShieldCheck,
  PackageCheck,
  Wallet,
} from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';

interface PropertyOverviewSectionProps {
  listing: PropertyDetailViewModel;
}

interface CustomerHighlightItem {
  id: string;
  title: string;
  detail: string;
  icon: React.ElementType;
}

/**
 * PropertyOverviewSection ("About This Home")
 *
 * Dedicated home for the genuine owner/curated property description and
 * customer-friendly distinctive stored highlights.
 *
 * Strict anti-duplication rules (Phase 4A.2):
 * - NEVER repeats the complete specification list (BHK, full area breakdown, floor, facing, furnishing).
 * - NEVER repeats the mobile Verification Details card (Verification lives once in PropertyVerificationSection).
 * - NEVER generates synthetic marketing copy when description is missing.
 */
export function PropertyOverviewSection({ listing }: PropertyOverviewSectionProps) {
  const [expanded, setExpanded] = useState(false);

  const descriptionText = listing.description?.trim() || null;
  const isLongDescription = Boolean(descriptionText && descriptionText.length > 280);

  // Distinctive customer-friendly highlights strictly derived from verified property data
  // without repeating header facts or the full PropertySpecificationsSection table.
  const distinctiveHighlights: CustomerHighlightItem[] = [];

  if (listing.isCornerPlot === true) {
    distinctiveHighlights.push({
      id: 'corner-plot',
      title: 'Corner plot open on two sides',
      detail: 'More natural light, fresh air, and street frontage',
      icon: Maximize2,
    });
  }
  if (listing.propertyAgeYears === 0) {
    distinctiveHighlights.push({
      id: 'new-build',
      title: 'Brand-new home (0 years old)',
      detail: 'Freshly built with no previous occupancy',
      icon: Sparkles,
    });
  }
  if (typeof listing.coveredParking === 'number' && listing.coveredParking > 0) {
    distinctiveHighlights.push({
      id: 'covered-parking',
      title: `${listing.coveredParking} covered parking ${
        listing.coveredParking === 1 ? 'space' : 'spaces'
      }`,
      detail: 'Private sheltered parking included with this home',
      icon: Car,
    });
  }
  if (listing.furnishings.length > 0) {
    distinctiveHighlights.push({
      id: 'included-furnishings',
      title: `${listing.furnishings.length} ${
        listing.furnishings.length === 1
          ? 'appliance or fixture'
          : 'appliances and fixtures'
      } included`,
      detail: 'Ready in the home — see the full list below',
      icon: PackageCheck,
    });
  }
  if (listing.mode === 'RENTAL' && listing.securityDeposit === 0) {
    distinctiveHighlights.push({
      id: 'zero-deposit',
      title: 'Zero security deposit (₹0)',
      detail: 'Move in without paying an upfront deposit',
      icon: Wallet,
    });
  }
  if (listing.project?.reraVerified) {
    distinctiveHighlights.push({
      id: 'rera-community',
      title: 'Located in a RERA-registered project',
      detail: 'Project holds verified RERA registration',
      icon: ShieldCheck,
    });
  }

  return (
    <section
      id="overview"
      aria-labelledby="about-this-home-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
        <div>
          <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
            Overview
          </span>
          <h2
            id="about-this-home-heading"
            className="text-base sm:text-lg font-display font-bold text-[#111111]"
          >
            About This Home
          </h2>
        </div>

        {descriptionText ? (
          <div className="space-y-2.5">
            <p className="text-sm text-[#111111]/80 font-body leading-relaxed whitespace-pre-line max-w-[72ch]">
              {isLongDescription && !expanded
                ? `${descriptionText.slice(0, 280).trim()}...`
                : descriptionText}
            </p>

            {isLongDescription && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 min-h-[36px] text-xs font-display font-semibold text-[#E85D3F] hover:text-[#D44C2F] transition-colors cursor-pointer"
              >
                <span>{expanded ? 'Show Less' : 'Read More'}</span>
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        ) : (
          <p className="text-sm text-[#111111]/55 font-body leading-relaxed">
            No property description has been provided for this listing.
          </p>
        )}

        {distinctiveHighlights.length > 0 && (
          <div className="pt-4 border-t border-[#E6E2DC]/70 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs sm:text-[13px] font-display font-bold text-[#111111]">
                Key Highlights
              </h3>
              <span className="text-[11px] font-body text-[#111111]/55">
                What makes this home stand out
              </span>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {distinctiveHighlights.map((highlight) => {
                const Icon = highlight.icon;
                return (
                  <li
                    key={highlight.id}
                    className="flex items-start gap-3 rounded-xl bg-[#FAFAF8] border border-[#E6E2DC]/80 px-3.5 py-2.5"
                  >
                    <span
                      aria-hidden="true"
                      className="w-8 h-8 rounded-lg bg-white border border-[#E6E2DC] flex items-center justify-center text-[#E85D3F] shrink-0 mt-0.5"
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-[13px] font-display font-semibold text-[#111111] block leading-snug">
                        {highlight.title}
                      </span>
                      <span className="text-[11px] font-body text-[#111111]/60 block leading-snug mt-0.5">
                        {highlight.detail}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
