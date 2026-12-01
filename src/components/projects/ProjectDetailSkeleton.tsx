import React from 'react';
import {
  SkeletonBox,
  SkeletonPrice,
  SkeletonRegion,
} from '@/src/components/common/Skeleton';

/**
 * Sticky Advisory Card Skeleton matching GreatHomesAdvisoryCard geometry (lg:col-span-3).
 */
export function ProjectAdvisoryCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="bg-white rounded-2xl border border-[#111111]/10 shadow-[0_4px_20px_rgba(17,17,17,0.04)] p-3.5 xl:p-4 flex flex-col gap-3"
    >
      {/* 1. Compact Header */}
      <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#111111]/10">
        <SkeletonBox tone="default" className="w-9 h-9 rounded-xl shrink-0" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <SkeletonBox tone="default" className="h-3.5 w-32 rounded-xs" />
          <SkeletonBox tone="subtle" className="h-2.5 w-24 rounded-xs" />
        </div>
      </div>

      {/* 2. Neutral Pricing Box (2 Columns: Starting Price | Rate / Sq.Ft.) */}
      <div className="rounded-xl bg-[#FAFAF8] border border-[#E6E2DC] p-2.5 xl:p-3 grid grid-cols-2 gap-2.5 items-start">
        <SkeletonPrice className="min-w-0" />
        <div className="min-w-0 border-l border-[#E6E2DC] pl-2.5 space-y-1">
          <SkeletonBox tone="subtle" className="h-2.5 w-16 rounded-xs" />
          <SkeletonBox tone="default" className="h-4 w-20 rounded-xs" />
          <SkeletonBox tone="subtle" className="h-2.5 w-14 rounded-xs" />
        </div>
      </div>

      {/* 3. Four Advisory Benefit Rows */}
      <div className="space-y-2 py-0.5">
        {['w-4/5', 'w-3/4', 'w-5/6', 'w-2/3'].map((widthClass, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <SkeletonBox tone="subtle" className="w-3.5 h-3.5 rounded-full shrink-0" />
            <SkeletonBox tone="subtle" className={`h-3 ${widthClass} rounded-xs`} />
          </div>
        ))}
      </div>

      {/* 4. Primary CTA + Brochure CTA */}
      <div className="space-y-2 pt-0.5">
        <SkeletonBox tone="default" className="h-11 w-full rounded-xl" />
        <SkeletonBox
          tone="subtle"
          className="h-9 w-full rounded-xl border border-[#E6E2DC]"
        />
      </div>

      {/* 5. Three Equal Utility Action Buttons */}
      <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#111111]/10">
        {[1, 2, 3].map((slot) => (
          <SkeletonBox
            key={slot}
            tone="subtle"
            className="h-9 w-full rounded-lg border border-[#E6E2DC]/80"
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Project Detail Page Loading Skeleton (/projects/[slug])
 *
 * Closely mirrors the actual ProjectDetailPage geometry:
 * - Breadcrumbs + Compare / Save top action bar
 * - 12-column desktop split (lg:col-span-9 main + lg:col-span-3 sticky advisory card)
 * - ProjectHero 9-column bento on desktop (lg:col-span-6 main + 3-card lg:col-span-3 teaser stack)
 *   and aspect-[4/3] sm:aspect-[16/10] hero + quick-action strip + mobile brochure button below lg
 * - ProjectSectionNavigation bar
 * - Editorial overview + 6-tile ProjectSnapshot + concise configurations preview
 * - Mobile bottom sticky CTA bar placeholder
 */
export const ProjectDetailSkeleton = () => {
  return (
    <SkeletonRegion
      label="Loading project details"
      delayedFade
      className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)]"
    >
      {/* Top Breadcrumbs & Actions Bar */}
      <div className="bg-[var(--color-background)] border-b border-[var(--color-border)]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
          <div aria-hidden="true" className="flex items-center gap-2 min-w-0">
            <SkeletonBox tone="subtle" className="h-3.5 w-10 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3.5 w-16 rounded-xs" />
            <SkeletonBox tone="subtle" className="hidden sm:block h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="hidden sm:block h-3.5 w-20 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="default" className="h-3.5 w-32 sm:w-44 rounded-xs" />
          </div>

          <div aria-hidden="true" className="flex items-center gap-2 shrink-0">
            <SkeletonBox
              tone="subtle"
              className="h-8 w-20 sm:w-24 rounded-lg border border-[#E6E2DC]"
            />
            <SkeletonBox
              tone="subtle"
              className="h-8 w-16 sm:w-20 rounded-lg border border-[#E6E2DC]"
            />
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-36 md:pb-24 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 xl:gap-4 items-start">
          {/* LEFT MAIN COLUMN (lg:col-span-9) */}
          <div className="lg:col-span-9 space-y-6 min-w-0">
            {/* HERO BENTO SECTION */}
            <section aria-hidden="true" className="w-full pt-1">
              {/* Desktop Hero Bento (lg+) */}
              <div className="hidden lg:grid lg:grid-cols-9 lg:gap-3.5 xl:gap-4 lg:items-stretch lg:h-[365px]">
                {/* Main Hero Media Card (lg:col-span-6) */}
                <div className="lg:col-span-6 lg:h-[365px] relative rounded-2xl overflow-hidden border border-[#E6E2DC] bg-[#F2EEE7] p-5 flex flex-col justify-between">
                  {/* Top Badges Row */}
                  <div className="flex items-center justify-between gap-3">
                    <SkeletonBox tone="default" className="h-6 w-28 rounded-md" />
                    <SkeletonBox tone="default" className="h-6 w-24 rounded-md" />
                  </div>

                  {/* Bottom Title, Location & Gallery Counter Row */}
                  <div className="flex items-end justify-between gap-4">
                    <div className="space-y-2.5 flex-1 min-w-0">
                      <SkeletonBox tone="default" className="h-8 xl:h-9 w-3/4 rounded-md" />
                      <div className="flex items-center gap-2">
                        <SkeletonBox tone="default" className="h-3.5 w-36 rounded-xs" />
                        <SkeletonBox tone="subtle" className="h-3.5 w-24 rounded-xs" />
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <SkeletonBox tone="default" className="h-6 w-28 rounded-md" />
                        <SkeletonBox tone="default" className="h-6 w-24 rounded-md" />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <SkeletonBox tone="default" className="h-8 w-20 rounded-lg" />
                      <SkeletonBox tone="default" className="h-8 w-24 rounded-lg" />
                    </div>
                  </div>
                </div>

                {/* Right 3-Card Teaser Stack (lg:col-span-3) */}
                <div className="lg:col-span-3 flex flex-col gap-2.5 h-[365px]">
                  {[1, 2, 3].map((teaser) => (
                    <div
                      key={teaser}
                      className="flex-1 rounded-2xl border border-[#E6E2DC] bg-[#F2EEE7] p-3.5 flex flex-col justify-end"
                    >
                      <div className="space-y-1.5">
                        <SkeletonBox tone="default" className="h-3.5 w-28 rounded-xs" />
                        <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mobile & Tablet Hero (<lg) */}
              <div className="lg:hidden">
                <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] rounded-2xl overflow-hidden border border-[#E6E2DC] bg-[#F2EEE7] mb-3 p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <SkeletonBox tone="default" className="h-5 w-24 rounded-md" />
                    <SkeletonBox tone="default" className="h-5 w-20 rounded-md" />
                  </div>

                  <div className="space-y-2">
                    <SkeletonBox tone="default" className="h-7 sm:h-8 w-4/5 rounded-md" />
                    <SkeletonBox tone="default" className="h-3.5 w-48 rounded-xs" />
                    <div className="flex items-center gap-2 pt-0.5">
                      <SkeletonBox tone="default" className="h-5 w-24 rounded-md" />
                      <SkeletonBox tone="default" className="h-5 w-20 rounded-md" />
                    </div>
                  </div>
                </div>

                {/* Mobile Quick Actions Strip (Gallery | Floor Plans | Amenities | Video) */}
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {[1, 2, 3].map((btn) => (
                    <div
                      key={btn}
                      className="flex-1 h-10 rounded-xl bg-white border border-[#E6E2DC] flex items-center justify-center px-2"
                    >
                      <SkeletonBox tone="subtle" className="h-3 w-16 rounded-xs" />
                    </div>
                  ))}
                  <SkeletonBox tone="default" className="w-10 h-10 rounded-full shrink-0" />
                </div>

                {/* Mobile Brochure CTA Strip */}
                <div className="pt-2">
                  <div className="w-full min-h-[44px] rounded-xl bg-white border border-[#E6E2DC] px-4 flex items-center justify-center gap-2">
                    <SkeletonBox tone="subtle" className="h-3.5 w-3.5 rounded-xs" />
                    <SkeletonBox tone="default" className="h-3.5 w-52 rounded-xs" />
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION NAVIGATION STRIP (ProjectSectionNavigation geometry) */}
            <div
              aria-hidden="true"
              className="border-b border-[var(--color-border)] py-2.5 flex items-center gap-1.5 sm:gap-2 overflow-hidden"
            >
              {['w-20', 'w-20', 'w-28', 'w-18', 'w-22', 'w-20', 'w-22'].map(
                (widthClass, idx) => (
                  <SkeletonBox
                    key={idx}
                    tone={idx === 0 ? 'default' : 'subtle'}
                    className={`h-8 ${widthClass} rounded-xl shrink-0`}
                  />
                )
              )}
            </div>

            {/* BELOW-FOLD CONCISE EDITORIAL CONTENT */}
            <div aria-hidden="true" className="space-y-10 pt-2">
              {/* 1. Editorial Project Overview */}
              <div className="space-y-3">
                <SkeletonBox tone="subtle" className="h-3 w-36 rounded-xs" />
                <SkeletonBox tone="default" className="h-7 sm:h-8 w-64 sm:w-80 rounded-md" />
                <div className="space-y-2.5 max-w-3xl pt-1">
                  <SkeletonBox tone="subtle" className="h-4 w-full rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-4 w-11/12 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-4 w-3/4 rounded-xs" />
                </div>
              </div>

              {/* 2. Project Snapshot (6-Tile Intelligence Grid) */}
              <div className="bg-[var(--color-foreground)]/[0.02] border border-[var(--color-border)] rounded-xl p-5 sm:p-6 md:p-8 space-y-6">
                <div className="space-y-2">
                  <SkeletonBox tone="subtle" className="h-3 w-40 rounded-xs" />
                  <SkeletonBox tone="default" className="h-6 sm:h-7 w-48 rounded-md" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-72 max-w-full rounded-xs" />
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-y-6 sm:gap-y-8 gap-x-4 sm:gap-x-6 pt-6 border-t border-[var(--color-border)]">
                  {[1, 2, 3, 4, 5, 6].map((tile) => (
                    <div key={tile} className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <SkeletonBox tone="subtle" className="w-3.5 h-3.5 rounded-xs shrink-0" />
                        <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
                      </div>
                      <SkeletonBox tone="default" className="h-5 sm:h-6 w-28 rounded-sm" />
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. Concise Configurations Preview */}
              <div className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <SkeletonBox tone="subtle" className="h-3 w-32 rounded-xs" />
                    <SkeletonBox tone="default" className="h-6 sm:h-7 w-56 rounded-md" />
                  </div>
                  <div className="hidden sm:flex items-center gap-2">
                    <SkeletonBox tone="default" className="h-8 w-16 rounded-lg" />
                    <SkeletonBox tone="subtle" className="h-8 w-16 rounded-lg" />
                    <SkeletonBox tone="subtle" className="h-8 w-16 rounded-lg" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {[1, 2, 3].map((card) => (
                    <div
                      key={card}
                      className="bg-white rounded-xl border border-[#E6E2DC] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <SkeletonBox tone="default" className="h-5 w-20 rounded-sm" />
                        <SkeletonBox tone="subtle" className="h-4 w-16 rounded-xs" />
                      </div>
                      <SkeletonBox tone="subtle" className="h-3.5 w-32 rounded-xs" />
                      <div className="pt-2 border-t border-[#E6E2DC]/70 flex items-center justify-between">
                        <SkeletonBox tone="default" className="h-5 w-24 rounded-sm" />
                        <SkeletonBox tone="subtle" className="h-8 w-20 rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT STICKY ADVISORY SIDEBAR (lg:col-span-3, desktop only) */}
          <aside className="hidden lg:block lg:col-span-3">
            <div className="sticky top-[76px]">
              <ProjectAdvisoryCardSkeleton />
            </div>
          </aside>
        </div>
      </div>

      {/* Mobile Bottom Sticky Advisory Bar Placeholder (<lg) */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:bottom-0 z-30 lg:hidden bg-white/95 backdrop-blur-md border-t border-[#E6E2DC] px-4 py-2.5 md:pb-[max(0.625rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
            <SkeletonBox tone="default" className="h-5 w-28 rounded-sm" />
          </div>
          <SkeletonBox tone="default" className="h-10 w-36 rounded-xl shrink-0" />
        </div>
      </div>
    </SkeletonRegion>
  );
};
