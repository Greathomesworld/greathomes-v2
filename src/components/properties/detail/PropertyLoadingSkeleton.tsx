import React from 'react';
import {
  SkeletonBox,
  SkeletonRegion,
} from '@/src/components/common/Skeleton';

export interface PropertyLoadingSkeletonProps {
  mode?: 'RESALE' | 'RENTAL';
}

/**
 * Property Detail Page Loading Skeleton (/buy/[slug] and /rent/[slug])
 * Mirrors the restructured Phase 4A.2 PropertyDetailLayout geometry.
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
      className="min-h-screen overflow-x-clip bg-[#FAFAF8] text-[#111111] pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] lg:pb-16"
    >
      {/* Top Breadcrumbs & Actions Row */}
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

      {/* Main Layout Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-7 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* LEFT PRIMARY CONTENT COLUMN */}
          <div aria-hidden="true" className="lg:col-span-8 space-y-5 sm:space-y-6 min-w-0">
            {/* Hero Gallery */}
            <div className="space-y-4">
              <div className="hidden md:grid md:grid-cols-12 gap-3">
                <div className="md:col-span-9 relative h-[380px] lg:h-[420px] rounded-2xl overflow-hidden bg-[#F2EEE7] border border-[#E6E2DC] p-4 flex flex-col justify-between">
                  <div className="flex items-center gap-2">
                    <SkeletonBox tone="default" className="h-6 w-20 rounded-md" />
                    <SkeletonBox tone="default" className="h-6 w-28 rounded-md" />
                  </div>
                  <div className="flex items-center justify-between">
                    <SkeletonBox tone="default" className="h-7 w-24 rounded-md" />
                    <SkeletonBox tone="default" className="w-10 h-10 rounded-full" />
                  </div>
                </div>

                <div className="md:col-span-3 flex flex-col gap-3 h-[380px] lg:h-[420px]">
                  {[1, 2, 3].map((thumb) => (
                    <SkeletonBox
                      key={thumb}
                      tone="subtle"
                      className="flex-1 w-full rounded-xl border border-[#E6E2DC]"
                    />
                  ))}
                </div>
              </div>

              <div className="md:hidden space-y-2">
                <div className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-[#F2EEE7] border border-[#E6E2DC] p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <SkeletonBox tone="default" className="h-5 w-16 rounded-md" />
                      <SkeletonBox tone="default" className="h-5 w-24 rounded-md" />
                    </div>
                    <SkeletonBox tone="default" className="h-5 w-12 rounded-md" />
                  </div>
                  <div className="flex justify-end">
                    <SkeletonBox tone="default" className="w-10 h-10 rounded-full shrink-0" />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map((thumb) => (
                    <SkeletonBox
                      key={thumb}
                      tone="subtle"
                      className="aspect-[16/10] w-full rounded-xl border border-[#E6E2DC]"
                    />
                  ))}
                </div>
              </div>

              {/* Header */}
              <div className="pt-1 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBox
                    tone="default"
                    className="h-7 sm:h-8 lg:h-9 w-4/5 md:w-3/4 rounded-md"
                  />
                  <div className="flex items-center gap-2">
                    <SkeletonBox tone="subtle" className="w-4 h-4 rounded-xs shrink-0" />
                    <SkeletonBox tone="subtle" className="h-4 w-36 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-4 w-32 rounded-xs" />
                  </div>
                </div>

                <div className="lg:hidden space-y-1.5 shrink-0">
                  <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
                  <SkeletonBox tone="default" className="h-6 w-28 rounded-sm" />
                </div>
              </div>

              {/* Unified 4-Fact Compact Quick-Spec Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 bg-white rounded-2xl border border-[#E6E2DC] shadow-2xs overflow-hidden">
                {[1, 2, 3, 4].map((slot) => (
                  <div
                    key={slot}
                    className="px-3.5 py-3 flex items-center gap-2.5 border-t sm:border-t-0 sm:border-l first:border-0 border-[#E6E2DC]/75"
                  >
                    <SkeletonBox tone="subtle" className="w-8 h-8 rounded-lg shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <SkeletonBox tone="default" className="h-3.5 w-16 rounded-xs" />
                      <SkeletonBox tone="subtle" className="h-2.5 w-12 rounded-xs" />
                    </div>
                  </div>
                ))}
              </div>

              {/* Mobile & Tablet Enquiry Actions */}
              <div className="lg:hidden grid grid-cols-12 gap-2">
                <SkeletonBox tone="default" className="col-span-5 h-11 rounded-xl" />
                <SkeletonBox tone="subtle" className="col-span-3 h-11 rounded-xl border border-[#E6E2DC]" />
                <SkeletonBox tone="subtle" className="col-span-4 h-11 rounded-xl border border-[#E6E2DC]" />
              </div>
            </div>

            {/* Section Navigation Tabs */}
            <div className="border-b border-[#E6E2DC] -mx-4 px-4 sm:mx-0 sm:px-0">
              <div className="flex items-center gap-5 sm:gap-6 py-3 overflow-hidden">
                {['w-16', 'w-24', 'w-20', 'w-28', 'w-20'].map((widthClass, idx) => (
                  <SkeletonBox
                    key={idx}
                    tone={idx === 0 ? 'default' : 'subtle'}
                    className={`h-4 ${widthClass} rounded-xs shrink-0`}
                  />
                ))}
              </div>
            </div>

            {/* About This Home */}
            <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-3">
              <SkeletonBox tone="subtle" className="h-3 w-16 rounded-xs" />
              <SkeletonBox tone="default" className="h-5 w-36 rounded-sm" />
              <div className="space-y-2">
                <SkeletonBox tone="subtle" className="h-3.5 w-full rounded-xs" />
                <SkeletonBox tone="subtle" className="h-3.5 w-11/12 rounded-xs" />
                <SkeletonBox tone="subtle" className="h-3.5 w-3/4 rounded-xs" />
              </div>
            </div>

            {/* Rental Commercial Lease Terms (Rental Only) */}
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

            {/* Specifications Card */}
            <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="space-y-1.5">
                <SkeletonBox tone="subtle" className="h-3 w-24 rounded-xs" />
                <SkeletonBox tone="default" className="h-5 sm:h-6 w-48 rounded-sm" />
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

          {/* RIGHT CONCISE STICKY ENQUIRY SIDEBAR */}
          <aside aria-hidden="true" className="hidden lg:block lg:col-span-4">
            <div className="sticky top-24 bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-xs space-y-5">
              <div className="space-y-2 pb-4 border-b border-[#E6E2DC]/75">
                <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
                <SkeletonBox tone="default" className="h-7 w-32 rounded-md" />
              </div>

              <div className="space-y-2">
                <SkeletonBox tone="default" className="h-5 w-3/4 rounded-md" />
                <SkeletonBox tone="subtle" className="h-3.5 w-full rounded-xs" />
                <SkeletonBox tone="subtle" className="h-3.5 w-4/5 rounded-xs" />
              </div>

              <div className="space-y-2.5">
                <SkeletonBox tone="default" className="h-11 w-full rounded-xl" />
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

              <div className="pt-4 border-t border-[#E6E2DC]/75 space-y-2">
                <div className="flex items-center justify-between">
                  <SkeletonBox tone="subtle" className="h-3 w-16 rounded-xs" />
                  <SkeletonBox tone="default" className="h-3 w-24 rounded-xs" />
                </div>
                <div className="flex items-center justify-between">
                  <SkeletonBox tone="subtle" className="h-3 w-18 rounded-xs" />
                  <SkeletonBox tone="default" className="h-3 w-32 rounded-xs" />
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile Bottom Sticky Enquiry Bar */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:bottom-0 z-30 lg:hidden bg-white/95 backdrop-blur-md border-t border-[#E6E2DC] px-4 py-2 md:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] shadow-[0_-4px_20px_rgba(0,0,0,0.04)]"
      >
        <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
            <div className="flex items-baseline gap-2">
              <SkeletonBox tone="default" className="h-5 w-24 rounded-sm" />
              <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
            </div>
          </div>
          <SkeletonBox tone="default" className="h-11 w-32 rounded-xl shrink-0" />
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
