'use client';

import React, { useState } from 'react';
import { Layers, FileText, ArrowRight, Compass, Maximize2 } from 'lucide-react';
import {
  ProjectConfigurationViewModel,
  getConfigurationAvailabilityBadge,
  formatConfigurationVariantLabel,
  formatConfigurationDisplayTitle,
} from './typologyModel';
import { useEnquiry } from '@/src/components/enquiry/EnquiryContext';

interface ProjectConfigurationCardProps {
  config: ProjectConfigurationViewModel;
  projectName?: string;
  projectSlug?: string;
  locationName?: string;
  onSelectFloorPlan?: (configId: string) => void;
  onEnquire?: (config: ProjectConfigurationViewModel) => void;
}

const AVAILABILITY_TEXT_TONE: Record<
  'available' | 'limited' | 'request' | 'sold_out',
  string
> = {
  available: 'text-emerald-700 bg-emerald-50/90 border-emerald-200/80',
  limited: 'text-amber-800 bg-amber-50/90 border-amber-200/80',
  request: 'text-stone-700 bg-stone-100/90 border-stone-200/90',
  sold_out: 'text-neutral-600 bg-neutral-100/90 border-neutral-200/90',
};

export function ProjectConfigurationCard({
  config,
  projectName,
  projectSlug,
  locationName,
  onSelectFloorPlan,
  onEnquire,
}: ProjectConfigurationCardProps) {
  const { openEnquiry } = useEnquiry();
  const [imgError, setImgError] = useState(false);

  const primaryPlan = config.floorPlans[0] || null;
  const hasRenderablePlan = Boolean(config.hasFloorPlans && primaryPlan && !imgError);
  const availabilityBadge = getConfigurationAvailabilityBadge(config.availability);
  const variantLabel = formatConfigurationVariantLabel(config);
  const displayTitle = formatConfigurationDisplayTitle(config);

  // Secondary verified area to show alongside the primary pricing-basis area without duplicating it
  const secondaryVerifiedArea = (() => {
    if (config.primaryAreaBasis !== 'CARPET_AREA' && config.carpetAreaDisplay) {
      return { label: 'Carpet', value: config.carpetAreaDisplay };
    }
    if (config.primaryAreaBasis !== 'SUPER_BUILT_UP_AREA' && config.superBuiltUpAreaDisplay) {
      return { label: 'Super Built-up', value: config.superBuiltUpAreaDisplay };
    }
    if (config.primaryAreaBasis !== 'BUILT_UP_AREA' && config.builtUpAreaDisplay) {
      return { label: 'Built-up', value: config.builtUpAreaDisplay };
    }
    return null;
  })();

  const handleFloorPlanClick = () => {
    if (config.hasFloorPlans && onSelectFloorPlan) {
      onSelectFloorPlan(config.id);
    }
  };

  const handleEnquireClick = () => {
    if (onEnquire) {
      onEnquire(config);
      return;
    }
    const areaContext = config.primaryAreaDisplay
      ? `${config.primaryAreaDisplay} ${config.primaryAreaBasisLabel}`
      : config.carpetAreaDisplay
        ? `${config.carpetAreaDisplay} Carpet Area`
        : 'Verified Layout';

    openEnquiry({
      contextType: 'PROJECT',
      projectSlug,
      projectName,
      locationName,
      configurationId: config.id,
      configuration: displayTitle,
      requestSiteVisit: false,
      title: projectName ? `${displayTitle} at ${projectName}` : displayTitle,
      priceDisplay: config.startingPriceFormatted,
      subtitle: config.priceOnRequest
        ? `${areaContext} · Price on Request`
        : `${areaContext} · ${config.compactPriceFormatted}`,
    });
  };

  return (
    <article
      className="group h-full rounded-xl bg-white border border-[var(--color-border)] shadow-2xs transition-all duration-200 overflow-hidden flex flex-col hover:border-[#111111]/25 hover:shadow-md min-w-0"
      aria-label={`${displayTitle} floor plan configuration`}
    >
      {/* Floor Plan Image Preview Stage */}
      <div className="relative aspect-[4/3] bg-[#FAFAF9] border-b border-[var(--color-border)]/70 flex items-center justify-center p-3.5 sm:p-4 overflow-hidden select-none shrink-0">
        {hasRenderablePlan && primaryPlan ? (
          <button
            type="button"
            onClick={handleFloorPlanClick}
            className="w-full h-full flex items-center justify-center cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] rounded-lg"
            aria-label={`Inspect floor plan for ${displayTitle}`}
          >
            <img
              src={primaryPlan.url}
              alt={primaryPlan.altText || `${displayTitle} architectural floor plan`}
              className="max-w-full max-h-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
            />
          </button>
        ) : (
          <div className="flex flex-col items-center justify-center text-center px-4 py-6 space-y-2">
            <div className="w-10 h-10 rounded-lg bg-black/[0.04] border border-[var(--color-border)]/60 flex items-center justify-center text-[var(--color-foreground)]/40">
              <Compass className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#111111]/75 font-display">
                Floor Plan on Request
              </p>
              <p className="text-[11px] text-[var(--color-foreground)]/50 font-body mt-0.5">
                Verified architectural layout available
              </p>
            </div>
          </div>
        )}

        {/* Subtle Top-Right Plan Count / Inspect Affordance (only when floor plans exist) */}
        {config.hasFloorPlans && (
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 pointer-events-none">
            {config.floorPlanCount > 1 && (
              <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-white/95 text-[#111111] font-display border border-[var(--color-border)] shadow-2xs flex items-center gap-1 tabular-nums">
                <Layers className="w-3 h-3 text-[#E85D3F]" aria-hidden="true" />
                <span>{config.floorPlanCount} Plans</span>
              </span>
            )}
            <span className="w-7 h-7 rounded-md bg-white/90 border border-[var(--color-border)] text-[#111111]/70 flex items-center justify-center shadow-2xs opacity-80 group-hover:opacity-100 group-hover:text-[#E85D3F] transition-all">
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3 min-w-0">
        {/* Top Metadata Row: BHK + Canonical Availability */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="text-xs font-semibold font-display text-[#E85D3F] truncate">
            {config.typologyCategory}
          </span>
          {availabilityBadge && (
            <span
              data-availability-status={availabilityBadge.status}
              className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold font-display border leading-tight ${AVAILABILITY_TEXT_TONE[availabilityBadge.tone]}`}
            >
              {availabilityBadge.label}
            </span>
          )}
        </div>

        {/* Exact Area + Unit (sq.ft. & sq.m.) + Explicit Basis */}
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-lg font-bold font-display text-[#111111] tracking-tight tabular-nums leading-tight">
              {config.primaryAreaDisplay || 'Area on Request'}
            </span>
            {config.primaryAreaSqmDisplay && (
              <span className="text-xs text-[var(--color-foreground)]/50 font-body tabular-nums">
                ({config.primaryAreaSqmDisplay})
              </span>
            )}
          </div>

          <p className="text-xs text-[var(--color-foreground)]/65 font-body leading-snug">
            <span>{config.primaryAreaBasisLabel}</span>
            {secondaryVerifiedArea && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">
                  {secondaryVerifiedArea.label}: {secondaryVerifiedArea.value}
                </span>
              </>
            )}
          </p>
        </div>

        {/* Differentiating Variant Subtitle (shown only when name adds meaningful information beyond BHK & area) */}
        {variantLabel && (
          <h4 className="text-sm font-semibold font-display text-[#111111]/85 leading-snug line-clamp-2 min-w-0">
            {variantLabel}
          </h4>
        )}

        {/* Price & Effective Rate (Aligned to bottom for uniform carousel card height) */}
        <div className="mt-auto pt-3 border-t border-[var(--color-border)]/70 space-y-3">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--color-foreground)]/55 font-body">
                {config.priceOnRequest ? 'Pricing' : 'Base Price'}
              </p>
              <p className="text-base sm:text-lg font-bold font-display text-[#111111] tracking-tight tabular-nums leading-snug">
                {config.compactPriceFormatted}
              </p>
            </div>

            {!config.priceOnRequest && config.hasRate && config.rateDisplay && (
              <p className="text-[11px] font-medium text-[var(--color-foreground)]/60 font-body tabular-nums text-right">
                {config.rateDisplay}
              </p>
            )}
          </div>

          {/* Touch-Friendly Card Action CTAs */}
          <div className="flex items-center gap-2">
            {config.hasFloorPlans ? (
              <button
                type="button"
                onClick={handleFloorPlanClick}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-[var(--color-border)] hover:border-[#111111]/35 hover:bg-black/[0.02] text-[#111111] text-xs font-semibold font-display flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FileText className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {config.floorPlanCount === 1
                    ? 'View Floor Plan'
                    : `View Plans (${config.floorPlanCount})`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEnquireClick}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[#FAFAF9] hover:bg-black/[0.04] text-[#111111]/80 text-xs font-medium font-display flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--color-foreground)]/50 shrink-0" aria-hidden="true" />
                <span className="truncate">Request Plan</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleEnquireClick}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#E85D3F] hover:bg-[#D44C2F] text-white text-xs font-semibold font-display flex items-center justify-center gap-1 transition-colors shadow-2xs cursor-pointer whitespace-nowrap shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
            >
              <span>Enquire</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
