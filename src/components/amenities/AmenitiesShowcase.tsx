'use client';

import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Star } from 'lucide-react';
import { FEATURED_CARD_STYLES, resolveAmenityVisual } from './amenityIcons';

export interface AmenityShowcaseItem {
  id: string;
  name: string;
  category?: string | null;
  icon?: string | null;
  slug?: string | null;
  isFeatured?: boolean;
}

export interface AmenitiesShowcaseProps {
  sectionId?: string;
  headingId: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  countBadge?: string;
  featuredItems?: AmenityShowcaseItem[];
  standardItems: AmenityShowcaseItem[];
  featuredHeading?: string;
  standardHeading?: string;
  initialStandardCount?: number;
  accentTone?: 'coral' | 'emerald';
  surfaceVariant?: 'section' | 'card';
}

export function AmenitiesShowcase({
  sectionId = 'amenities',
  headingId,
  eyebrow,
  title,
  subtitle,
  countBadge,
  featuredItems = [],
  standardItems,
  featuredHeading,
  standardHeading,
  initialStandardCount = 6,
  accentTone = 'coral',
  surfaceVariant = 'section',
}: AmenitiesShowcaseProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const reactId = useId();
  const standardGridId = `${sectionId}-standard-grid-${reactId.replace(/:/g, '')}`;

  const hasFeatured = featuredItems.length > 0;
  const hasStandard = standardItems.length > 0;
  const hasOverflow = standardItems.length > initialStandardCount;
  const visibleStandardCount = isExpanded
    ? standardItems.length
    : Math.min(standardItems.length, initialStandardCount);

  if (!hasFeatured && !hasStandard) return null;

  const isEmerald = accentTone === 'emerald';
  const eyebrowColor = isEmerald ? 'text-[#218C5A]' : 'text-[#E85D3F]';
  const toggleButtonClasses = isEmerald
    ? 'border-[#218C5A]/45 text-[#218C5A] hover:bg-[#218C5A]/[0.06] hover:border-[#218C5A] focus-visible:ring-[#218C5A]'
    : 'border-[#E85D3F]/45 text-[#E85D3F] hover:bg-[#E85D3F]/[0.06] hover:border-[#E85D3F] focus-visible:ring-[#E85D3F]';

  const content = (
    <>
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {eyebrow && (
            <span
              className={`text-[11px] font-display uppercase tracking-wider font-semibold block mb-0.5 ${eyebrowColor}`}
            >
              {eyebrow}
            </span>
          )}
          <h2
            id={headingId}
            className={
              surfaceVariant === 'card'
                ? 'text-base sm:text-lg font-display font-bold text-[#111111]'
                : 'text-2xl font-display font-semibold text-[var(--color-foreground)]'
            }
          >
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs sm:text-sm font-body text-[var(--color-foreground)]/65 mt-1 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>

        {countBadge && (
          <span className="px-2.5 py-1 rounded-full bg-[#FAFAF8] border border-[#E6E2DC] text-[11px] font-display font-semibold text-[#111111]/75 shrink-0">
            {countBadge}
          </span>
        )}
      </div>

      {/* SECTION 1: Key Project Highlights (Featured Amenities) */}
      {hasFeatured && (
        <div className="space-y-3.5">
          {featuredHeading && (
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#E85D3F] shrink-0" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#E85D3F] font-display">
                {featuredHeading}
              </h3>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {featuredItems.map((item) => {
              const visual = resolveAmenityVisual({ ...item, isFeatured: true });
              const Icon = visual.icon;

              return (
                <div
                  key={item.id}
                  className={`relative overflow-hidden flex items-center gap-3.5 sm:gap-4 p-4 rounded-2xl border transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none ${FEATURED_CARD_STYLES.cardSurface}`}
                >
                  {/* Subtle decorative warm glow wash */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute -bottom-6 -right-6 w-28 h-28 rounded-full blur-xl opacity-80 ${FEATURED_CARD_STYLES.washSurface}`}
                  />

                  <div
                    className={`relative z-10 w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center shrink-0 ${visual.circleGradient} ${visual.circleShadow}`}
                  >
                    <Icon
                      className={`w-5 h-5 sm:w-6 sm:h-6 ${visual.iconColor}`}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="relative z-10 min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm sm:text-[15px] font-display font-semibold text-[#111111] leading-snug break-words line-clamp-2">
                        {item.name}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-md border text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider ${FEATURED_CARD_STYLES.badgeSurface}`}
                      >
                        <Star
                          className="w-2.5 h-2.5 fill-amber-500 text-amber-500 shrink-0"
                          aria-hidden="true"
                        />
                        Featured
                      </span>
                    </div>

                    {visual.categoryLabel && (
                      <span
                        className={`text-[10px] sm:text-[11px] font-display font-semibold uppercase tracking-wider block mt-1 truncate ${FEATURED_CARD_STYLES.categoryText}`}
                      >
                        {visual.categoryLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 2: Standard / Verified Enclave Amenities */}
      {hasStandard && (
        <div className="space-y-3.5">
          {(standardHeading || hasOverflow) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {standardHeading ? (
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#111111]/80 font-display">
                  {standardHeading}
                </h3>
              ) : (
                <span className="sr-only">{title}</span>
              )}

              {hasOverflow && (
                <span
                  aria-live="polite"
                  className="text-xs font-body text-[#111111]/60 tabular-nums"
                >
                  Showing {visibleStandardCount} of {standardItems.length}
                </span>
              )}
            </div>
          )}

          <div
            id={standardGridId}
            className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3.5"
          >
            {standardItems.map((item, index) => {
              const isHidden = !isExpanded && index >= initialStandardCount;
              const visual = resolveAmenityVisual({ ...item, isFeatured: false });
              const Icon = visual.icon;

              return (
                <div
                  key={item.id}
                  hidden={isHidden}
                  aria-hidden={isHidden || undefined}
                  className={
                    isHidden
                      ? 'hidden'
                      : 'flex items-center gap-2.5 sm:gap-3.5 p-3 sm:p-3.5 rounded-2xl border border-[#E6E2DC]/90 bg-white shadow-[0_2px_8px_-4px_rgba(17,17,17,0.06)] hover:border-[#111111]/20 hover:shadow-[0_6px_16px_-6px_rgba(17,17,17,0.10)] transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none min-w-0'
                  }
                >
                  <div
                    className={`w-9 h-9 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 ${visual.circleGradient} ${visual.circleShadow}`}
                  >
                    <Icon
                      className={`w-4 h-4 sm:w-5 sm:h-5 ${visual.iconColor}`}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <span className="text-xs sm:text-sm font-display font-semibold text-[#111111] leading-snug break-words line-clamp-2 block">
                      {item.name}
                    </span>
                    {visual.categoryLabel && (
                      <span className="text-[10px] sm:text-[11px] font-body uppercase tracking-wider text-[#111111]/55 block mt-0.5 truncate">
                        {visual.categoryLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {hasOverflow && (
            <div className="flex justify-center pt-1.5">
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={standardGridId}
                onClick={() => setIsExpanded((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-full border bg-white text-xs sm:text-sm font-display font-semibold transition-colors duration-200 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${toggleButtonClasses}`}
              >
                {isExpanded ? (
                  <>
                    <span>Show less</span>
                    <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>Show all {standardItems.length} amenities</span>
                    <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );

  if (surfaceVariant === 'card') {
    return (
      <section id={sectionId} aria-labelledby={headingId} className="scroll-mt-32">
        <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-5">
          {content}
        </div>
      </section>
    );
  }

  return (
    <section
      id={sectionId}
      aria-labelledby={headingId}
      className="space-y-7 pt-8 border-t border-[var(--color-border)]"
    >
      {content}
    </section>
  );
}
