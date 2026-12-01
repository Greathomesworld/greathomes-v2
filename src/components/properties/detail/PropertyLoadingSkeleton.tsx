import React from 'react';
import {
  SkeletonBox,
  SkeletonRegion,
} from '@/src/components/common/Skeleton';

export interface PropertyLoadingSkeletonProps {
  /**
   * Tailors the detail skeleton between Buy (RESALE) and Rent (RENTAL)
   * property pages, including the rental commercial lease terms section
   * and rental deposit/maintenance sidebar cues.
   */
  mode?: 'RESALE' | 'RENTAL';
}

/**
 * Property Detail Page Loading Skeleton (/buy/[slug] and /rent/[slug])
 *
 * Closely mirrors PropertyDetailLayout:
 * - Breadcrumbs + Save / Share bar (PropertyDetailBreadcrumbs)
 * - 12-column desktop split (lg:col-span-8 main + lg:col-span-4 sticky enquiry sidebar)
 * - PropertyDetailGallery (desktop 9+3 bento with h-[390px] lg:h-[430px]; mobile aspect-[16/11] + 4-thumb strip)
 * - PropertyDetailHeader (title, location, mobile price column)
 * - PropertyQuickHighlights (desktop 6-column divided strip; mobile inline bar + 4-col grid + assistance card)
 * - PropertyDetailTabs sticky section nav
 * - PropertyOverviewSection 2-column narrative & factual bullets card
 * - Rental-only PropertyRentalTermsCard (when mode === 'RENTAL')
 * - Concise PropertySpecificationsSection preview
 * - PropertyEnquirySidebar (Assistance & Price Card + Verification Details Card + Reference Metadata Card)
 * - Mobile sticky bottom CTA bar (PropertyMobileStickyBar)
 */
export function PropertyLoadingSkeleton({
  mode = 'RESALE',
}: PropertyLoadingSkeletonProps = {}) {
  const isRental = mode === 'RENTAL';
  const regionLabel = isRental
    ? 'Loading rental property details'
    : 'Loading property details';

  return (
    <SkeletonRegion
      label={regionLabel}
      delayedFade
      className="min-h-screen bg-[#FAFAF8] text-[#111111] pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] lg:pb-16"
    >
      {/* Top Breadcrumbs & Actions Row (PropertyDetailBreadcrumbs geometry) */}
      <div className="border-b border-[#E6E2DC] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-3">
          <div aria-hidden="true" className="flex items-center gap-2 min-w-0">
            <SkeletonBox tone="subtle" className="h-3.5 w-11 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3.5 w-10 rounded-xs" />
            <SkeletonBox tone="subtle" className="hidden sm:block h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="hidden sm:block h-3.5 w-20 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="default" className="h-3.5 w-28 sm:w-40 rounded-xs" />
          </div>

          <div aria-hidden="true" className="flex items-center gap-2 shrink-0">
            <SkeletonBox
              tone="subtle"
              className="h-8 w-16 sm:w-20 rounded-lg border border-[#E6E2DC]"
            />
            <SkeletonBox
              tone="subtle"
              className="h-8 w-16 sm:w-20 rounded-lg border border-[#E6E2DC]"
            />
          </div>
        </div>
      </div>

      {/* Main Layout Container (PropertyDetailLayout geometry) */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-7 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* LEFT PRIMARY CONTENT COLUMN (lg:col-span-8) */}
          <div aria-hidden="true" className="lg:col-span-8 space-y-5 sm:space-y-6 min-w-0">
            {/* 1. PROPERTY MEDIA GALLERY */}
            {/* Desktop Bento (md+) */}
            <div className="hidden md:grid md:grid-cols-12 gap-3.5">
              <div className="md:col-span-9 relative h-[390px] lg:h-[430px] rounded-2xl overflow-hidden bg-[#F2EEE7] border border-[#E6E2DC] p-4 flex flex-col justify-between">
                <div className="flex items-center gap-2">
                  <SkeletonBox tone="default" className="h-6 w-20 rounded-md" />
                  <SkeletonBox tone="default" className="h-6 w-28 rounded-md" />
                  <SkeletonBox tone="subtle" className="h-6 w-20 rounded-md" />
                </div>
                <div className="flex items-center justify-between">
                  <SkeletonBox tone="default" className="h-7 w-24 rounded-md" />
                  <SkeletonBox tone="default" className="w-9 h-9 rounded-full" />
                </div>
              </div>

              <div className="md:col-span-3 flex flex-col gap-3.5 h-[390px] lg:h-[430px]">
                {[1, 2, 3].map((thumb) => (
                  <SkeletonBox
                    key={thumb}
                    tone="subtle"
                    className="flex-1 w-full rounded-2xl border border-[#E6E2DC]"
                  />
                ))}
              </div>
            </div>

            {/* Mobile Gallery (<md) */}
            <div className="md:hidden space-y-2.5">
              <div className="relative w-full aspect-[16/11] rounded-2xl overflow-hidden bg-[#F2EEE7] border border-[#E6E2DC] p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <SkeletonBox tone="default" className="h-5 w-16 rounded-md" />
                    <SkeletonBox tone="default" className="h-5 w-24 rounded-md" />
                  </div>
                  <SkeletonBox tone="default" className="h-5 w-12 rounded-md" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div className="space-y-1">
                    <SkeletonBox tone="default" className="h-4 w-36 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
                  </div>
                  <SkeletonBox tone="default" className="w-8 h-8 rounded-full shrink-0" />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((thumb) => (
                  <SkeletonBox
                    key={thumb}
                    tone="subtle"
                    className="aspect-[16/11] w-full rounded-xl border border-[#E6E2DC]"
                  />
                ))}
              </div>
            </div>

            {/* 2. TITLE, LOCATION & MOBILE PRICE HEADER (PropertyDetailHeader geometry) */}
            <div className="pt-1 flex items-start justify-between gap-3 md:block">
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBox
                  tone="default"
                  className="h-6 sm:h-7 md:h-8 lg:h-9 w-4/5 md:w-3/4 rounded-md"
                />
                {/* Mobile subtitle */}
                <SkeletonBox tone="subtle" className="md:hidden h-4 w-40 rounded-xs" />
                {/* Desktop location & project line */}
                <div className="hidden md:flex items-center gap-2">
                  <SkeletonBox tone="subtle" className="w-4 h-4 rounded-xs shrink-0" />
                  <SkeletonBox tone="subtle" className="h-4 w-36 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-4 w-3 rounded-xs" />
                  <SkeletonBox tone="default" className="h-4 w-44 rounded-xs" />
                </div>
              </div>

              {/* Mobile Price Column (<md) */}
              <div className="md:hidden text-right shrink-0 space-y-1.5">
                <SkeletonBox tone="default" className="h-6 w-24 rounded-sm ml-auto" />
                <SkeletonBox
                  tone="subtle"
                  className={isRental ? 'h-3 w-28 rounded-xs ml-auto' : 'h-3 w-22 rounded-xs ml-auto'}
                />
              </div>
            </div>

            {/* 3. QUICK HIGHLIGHTS BAR (PropertyQuickHighlights geometry) */}
            {/* Desktop 6-Column Divided Bar */}
            <div className="hidden md:grid md:grid-cols-6 bg-white rounded-2xl border border-[#E6E2DC] py-3.5 px-2 shadow-2xs divide-x divide-[#E6E2DC]">
              {[1, 2, 3, 4, 5, 6].map((slot) => (
                <div key={slot} className="px-3.5 flex items-center gap-2.5 min-w-0">
                  <SkeletonBox tone="subtle" className="w-8 h-8 rounded-lg shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <SkeletonBox tone="default" className="h-3.5 w-16 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-2.5 w-12 rounded-xs" />
                  </div>
                </div>
              ))}
            </div>

            {/* Mobile Highlights Stack (<md) */}
            <div className="md:hidden space-y-3.5">
              {/* Inline spec bar */}
              <div className="flex items-center justify-between gap-2 py-2.5 px-3 bg-white rounded-xl border border-[#E6E2DC]">
                {[1, 2, 3, 4].map((slot) => (
                  <SkeletonBox key={slot} tone="subtle" className="h-3.5 w-14 rounded-xs" />
                ))}
              </div>

              {/* 4-Column Icon Highlight Grid */}
              <div className="grid grid-cols-4 bg-[#F7F6F2] rounded-2xl border border-[#E6E2DC] py-3 px-1 divide-x divide-[#E6E2DC]">
                {[1, 2, 3, 4].map((slot) => (
                  <div key={slot} className="px-2 flex flex-col items-center space-y-1.5">
                    <SkeletonBox tone="subtle" className="w-4 h-4 rounded-xs" />
                    <SkeletonBox tone="default" className="h-3 w-12 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-2.5 w-10 rounded-xs" />
                  </div>
                ))}
              </div>

              {/* Mobile Assistance Card */}
              <div className="rounded-2xl bg-white border border-[#E6E2DC] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <SkeletonBox tone="default" className="w-9 h-9 rounded-full shrink-0" />
                    <div className="space-y-1.5">
                      <SkeletonBox tone="default" className="h-3.5 w-28 rounded-xs" />
                      <SkeletonBox tone="subtle" className="h-2.5 w-40 rounded-xs" />
                    </div>
                  </div>
                  <SkeletonBox tone="subtle" className="w-4 h-4 rounded-xs shrink-0" />
                </div>

                <div className="grid grid-cols-12 gap-2">
                  <SkeletonBox tone="default" className="col-span-5 h-9 rounded-xl" />
                  <SkeletonBox tone="subtle" className="col-span-3 h-9 rounded-xl border border-[#E6E2DC]" />
                  <SkeletonBox tone="subtle" className="col-span-4 h-9 rounded-xl border border-[#E6E2DC]" />
                </div>
              </div>
            </div>

            {/* 4. SECTION NAVIGATION TABS (PropertyDetailTabs geometry) */}
            <div className="border-b border-[#E6E2DC] -mx-4 px-4 sm:mx-0 sm:px-0">
              <div className="flex items-center gap-5 sm:gap-7 py-3 overflow-hidden">
                {['w-16', 'w-24', 'w-18', 'w-32', 'w-14', 'w-20'].map((widthClass, idx) => (
                  <SkeletonBox
                    key={idx}
                    tone={idx === 0 ? 'default' : 'subtle'}
                    className={`h-4 ${widthClass} rounded-xs shrink-0`}
                  />
                ))}
              </div>
            </div>

            {/* 5. OVERVIEW SECTION (PropertyOverviewSection geometry) */}
            <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 md:divide-x md:divide-[#E6E2DC]">
                {/* Left Narrative Column */}
                <div className="md:col-span-6 md:pr-6 space-y-3">
                  <SkeletonBox tone="default" className="h-5 w-36 rounded-sm" />
                  <div className="space-y-2">
                    <SkeletonBox tone="subtle" className="h-3.5 w-full rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-11/12 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-5/6 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-2/3 rounded-xs" />
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <SkeletonBox tone="subtle" className="h-7 w-32 rounded-lg border border-[#E6E2DC]" />
                    <SkeletonBox tone="subtle" className="h-7 w-36 rounded-lg border border-[#E6E2DC]" />
                  </div>
                </div>

                {/* Right Factual Bullets Column */}
                <div className="md:col-span-6 md:pl-6 flex flex-col justify-center space-y-3.5 pt-4 md:pt-0 border-t md:border-t-0 border-[#E6E2DC]">
                  {['w-4/5', 'w-5/6', 'w-3/4', 'w-4/5'].map((widthClass, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <SkeletonBox tone="subtle" className="w-6 h-6 rounded-md shrink-0" />
                      <SkeletonBox tone="subtle" className={`h-3.5 ${widthClass} rounded-xs`} />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 6. RENTAL COMMERCIAL LEASE TERMS CARD (Rental Detail Only) */}
            {isRental && (
              <div
                data-skeleton-section="rental-terms"
                className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1.5">
                    <SkeletonBox tone="subtle" className="h-3 w-36 rounded-xs" />
                    <SkeletonBox tone="default" className="h-5 sm:h-6 w-60 rounded-sm" />
                  </div>
                  <SkeletonBox tone="subtle" className="w-9 h-9 rounded-xl shrink-0" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-8 divide-y sm:divide-y-0 divide-[#E6E2DC]/60">
                  {[1, 2, 3, 4, 5, 6].map((term) => (
                    <div
                      key={term}
                      className="flex items-center justify-between py-2 sm:border-b sm:border-[#E6E2DC]/60"
                    >
                      <SkeletonBox tone="subtle" className="h-3.5 w-28 rounded-xs" />
                      <SkeletonBox
                        tone={term === 1 ? 'default' : 'subtle'}
                        className="h-4 w-24 rounded-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 7. SPECIFICATIONS PREVIEW CARD (PropertySpecificationsSection geometry) */}
            <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="space-y-1.5">
                <SkeletonBox tone="subtle" className="h-3 w-24 rounded-xs" />
                <SkeletonBox tone="default" className="h-5 sm:h-6 w-56 rounded-sm" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-8 divide-y sm:divide-y-0 divide-[#E6E2DC]/60">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
                  <div
                    key={row}
                    className="flex items-center justify-between py-2 sm:border-b sm:border-[#E6E2DC]/60"
                  >
                    <SkeletonBox tone="subtle" className="h-3.5 w-28 rounded-xs" />
                    <SkeletonBox tone="default" className="h-3.5 w-24 rounded-xs" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT STICKY ENQUIRY SIDEBAR (lg:col-span-4, desktop only) */}
          <aside aria-hidden="true" className="hidden lg:block lg:col-span-4">
            <div className="sticky top-[88px] space-y-4">
              {/* Card 1: Assistance & Price Box */}
              <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-xs space-y-4">
                <div className="space-y-2">
                  <SkeletonBox tone="default" className="h-6 w-3/4 rounded-md" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-full rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-4/5 rounded-xs" />
                </div>

                {/* Neutral Price & Context Summary Box */}
                <div className="rounded-xl bg-[#FAFAF8] border border-[#E6E2DC] p-3.5 grid grid-cols-2 divide-x divide-[#E6E2DC] items-center">
                  <div className="pr-3 space-y-1.5">
                    <SkeletonBox tone="default" className="h-7 w-24 rounded-md" />
                    <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
                  </div>
                  <div className="pl-3 space-y-1.5">
                    <SkeletonBox tone="default" className="h-4 w-24 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3 w-24 rounded-xs" />
                    {isRental && (
                      <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
                    )}
                  </div>
                </div>

                {/* CTA Stack */}
                <div className="space-y-2.5 pt-0.5">
                  <SkeletonBox tone="default" className="h-12 w-full rounded-xl" />
                  <div className="grid grid-cols-2 gap-2.5">
                    <SkeletonBox
                      tone="subtle"
                      className="h-10 w-full rounded-xl border border-[#E6E2DC]"
                    />
                    <SkeletonBox
                      tone="subtle"
                      className="h-10 w-full rounded-xl border border-[#E6E2DC]"
                    />
                  </div>
                  <SkeletonBox
                    tone="subtle"
                    className="h-10 w-full rounded-xl border border-[#E6E2DC]"
                  />
                </div>
              </div>

              {/* Card 2: Verification Details Card */}
              <div className="rounded-2xl bg-white border border-[#E6E2DC] p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SkeletonBox tone="default" className="w-5 h-5 rounded-md shrink-0" />
                    <SkeletonBox tone="default" className="h-4 w-32 rounded-xs" />
                  </div>
                  <SkeletonBox tone="subtle" className="h-5 w-24 rounded-md" />
                </div>
                <div className="space-y-2.5">
                  {['w-4/5', 'w-5/6', 'w-3/5'].map((widthClass, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <SkeletonBox tone="subtle" className="w-4 h-4 rounded-full shrink-0" />
                      <SkeletonBox tone="subtle" className={`h-3.5 ${widthClass} rounded-xs`} />
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 3: Listing Reference & Listed By Card */}
              <div className="bg-white rounded-2xl border border-[#E6E2DC] px-5 py-3.5 divide-y divide-[#E6E2DC]">
                <div className="flex items-center justify-between py-2 gap-3">
                  <SkeletonBox tone="subtle" className="h-3.5 w-24 rounded-xs" />
                  <SkeletonBox tone="default" className="h-3.5 w-32 rounded-xs" />
                </div>
                <div className="flex items-center justify-between py-2 gap-3">
                  <SkeletonBox tone="subtle" className="h-3.5 w-18 rounded-xs" />
                  <SkeletonBox tone="default" className="h-3.5 w-24 rounded-xs" />
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile Bottom Sticky Enquiry Bar (PropertyMobileStickyBar geometry, <lg) */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:bottom-0 z-30 lg:hidden bg-white/95 backdrop-blur-md border-t border-[#E6E2DC] px-4 py-2.5 md:pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] shadow-[0_-4px_20px_rgba(0,0,0,0.04)]"
      >
        <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
            <div className="flex items-baseline gap-2">
              <SkeletonBox tone="default" className="h-5 w-24 rounded-sm" />
              <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
            </div>
          </div>
          <SkeletonBox tone="default" className="h-10 w-32 rounded-xl shrink-0" />
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function BuyPropertyDetailSkeleton() {
  return <PropertyLoadingSkeleton mode="RESALE" />;
}

export function RentPropertyDetailSkeleton() {
  return <PropertyLoadingSkeleton mode="RENTAL" />;
}
