import React from 'react';
import {
  SkeletonBox,
  SkeletonRegion,
} from '@/src/components/common/Skeleton';

export interface ProjectInventorySkeletonProps {
  mode: 'RESALE' | 'RENTAL';
  cardCount?: number;
}

/**
 * Single Listing Card Skeleton mirroring ProjectInventoryListingCard geometry.
 */
function ProjectInventoryCardSkeleton({ isRental }: { isRental: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="bg-white border border-[var(--color-border)] rounded-2xl overflow-hidden flex flex-col justify-between shadow-2xs"
    >
      <div>
        {/* Media Container (aspect-[16/10]) */}
        <div className="relative aspect-[16/10] w-full bg-[#F2EEE7] p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox tone="default" className="h-5 w-16 rounded-md" />
            <SkeletonBox tone="default" className="h-5 w-20 rounded-md" />
          </div>
          <div className="flex items-center justify-between">
            <SkeletonBox tone="default" className="h-5 w-14 rounded-md" />
            <SkeletonBox tone="subtle" className="w-7 h-7 rounded-full" />
          </div>
        </div>

        {/* Content Area */}
        <div className="p-4 pb-3 space-y-2.5">
          {/* Header Row: Title + Right-aligned Price / Monthly Rent */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <SkeletonBox tone="default" className="h-5 w-4/5 rounded-sm" />
              <SkeletonBox tone="subtle" className="h-3 w-3/5 rounded-xs" />
            </div>

            <div className="text-right shrink-0 space-y-1">
              <SkeletonBox tone="default" className="h-5 w-20 rounded-sm ml-auto" />
              {isRental ? (
                <SkeletonBox tone="subtle" className="h-2.5 w-24 rounded-xs ml-auto" />
              ) : (
                <SkeletonBox tone="subtle" className="h-2.5 w-16 rounded-xs ml-auto" />
              )}
            </div>
          </div>

          {/* Compact 2x2 Key Specification Grid */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 px-2.5 py-2.5 bg-[#FAFAF8] rounded-lg border border-[var(--color-border)]">
            {[1, 2, 3, 4].map((cell) => (
              <div
                key={cell}
                className={
                  cell >= 3
                    ? 'pt-1.5 border-t border-[var(--color-border)]/60 space-y-1'
                    : 'space-y-1'
                }
              >
                <SkeletonBox tone="subtle" className="h-2.5 w-14 rounded-xs" />
                <SkeletonBox tone="default" className="h-3.5 w-20 rounded-xs" />
                {isRental && cell === 4 && (
                  <SkeletonBox tone="subtle" className="h-2.5 w-22 rounded-xs" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer Meta & Dual CTA Row */}
      <div className="px-4 pb-3.5 pt-0">
        <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SkeletonBox
              tone="subtle"
              className="h-9 w-full rounded-xl border border-[var(--color-border)]"
            />
            <SkeletonBox tone="default" className="h-9 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Project Inventory Loading Skeleton (/projects/[slug]/resale and /projects/[slug]/rent)
 *
 * Closely mirrors the actual project-scoped inventory hub architecture:
 * - Breadcrumbs bar
 * - ProjectInventoryHeader (back link, status/RERA badges, editorial H1, CTA, 4-card KPI bar, 3 route tabs)
 * - ProjectInventoryFilterBar (mobile compact header + desktop filter/sort row)
 * - 3-column responsive grid of ProjectInventoryListingCard skeletons
 */
export function ProjectInventorySkeleton({
  mode,
  cardCount = 6,
}: ProjectInventorySkeletonProps) {
  const isRental = mode === 'RENTAL';
  const regionLabel = isRental
    ? 'Loading project apartments for rent'
    : 'Loading project resale apartments';

  return (
    <SkeletonRegion
      label={regionLabel}
      delayedFade
      className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)] pb-32 md:pb-24 lg:pb-0"
    >
      {/* Top Breadcrumbs Bar */}
      <div className="bg-[var(--color-background)] border-b border-[var(--color-border)]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <div aria-hidden="true" className="flex items-center gap-2 min-w-0">
            <SkeletonBox tone="subtle" className="h-3.5 w-10 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3.5 w-16 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3.5 w-28 sm:w-36 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-2 rounded-xs" />
            <SkeletonBox tone="default" className="h-3.5 w-20 sm:w-28 rounded-xs" />
          </div>
        </div>
      </div>

      {/* Project Inventory Header (ProjectInventoryHeader geometry) */}
      <section className="bg-[var(--color-background)] border-b border-[var(--color-border)]">
        <div
          aria-hidden="true"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6"
        >
          {/* Back Link & Status/RERA Badges */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SkeletonBox tone="subtle" className="h-4 w-44 rounded-xs" />
            <div className="flex items-center gap-2">
              <SkeletonBox tone="subtle" className="h-6 w-24 rounded-md" />
              <SkeletonBox tone="subtle" className="h-6 w-28 rounded-md" />
            </div>
          </div>

          {/* Editorial Title Block & Primary Advisory CTA */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-3xl flex-1">
              <SkeletonBox tone="subtle" className="h-3.5 w-44 rounded-xs" />
              <SkeletonBox
                tone="default"
                className="h-9 sm:h-10 lg:h-12 w-5/6 sm:w-3/4 rounded-md"
              />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <SkeletonBox tone="subtle" className="h-4 w-32 rounded-xs" />
                <SkeletonBox tone="subtle" className="h-4 w-36 rounded-xs" />
              </div>
              <div className="space-y-2 pt-1 max-w-2xl">
                <SkeletonBox tone="subtle" className="h-4 w-full rounded-xs" />
                <SkeletonBox tone="subtle" className="h-4 w-4/5 rounded-xs" />
              </div>
            </div>

            <div className="shrink-0">
              <SkeletonBox tone="default" className="h-11 w-full sm:w-52 rounded-xl" />
            </div>
          </div>

          {/* KPI Summary Bar (4 Cards) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            {[1, 2, 3, 4].map((kpi) => (
              <div
                key={kpi}
                className="bg-white border border-[var(--color-border)] rounded-xl p-3.5 sm:p-4 space-y-2"
              >
                <SkeletonBox tone="subtle" className="h-2.5 w-28 rounded-xs" />
                <SkeletonBox tone="default" className="h-6 sm:h-7 w-24 rounded-sm" />
              </div>
            ))}
          </div>

          {/* Project Sub-route Navigation Tabs */}
          <div
            data-skeleton-active-tab={isRental ? 'rent' : 'resale'}
            className="flex items-center gap-2 pt-2 overflow-hidden"
          >
            <SkeletonBox
              tone="subtle"
              className="h-9 w-36 rounded-xl border border-[var(--color-border)] shrink-0"
            />
            <SkeletonBox
              tone={isRental ? 'subtle' : 'default'}
              className={`h-9 w-40 rounded-xl shrink-0 ${
                isRental ? 'border border-[var(--color-border)]' : ''
              }`}
            />
            <SkeletonBox
              tone={isRental ? 'default' : 'subtle'}
              className={`h-9 w-44 rounded-xl shrink-0 ${
                isRental ? '' : 'border border-[var(--color-border)]'
              }`}
            />
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Project Inventory Filter Bar (ProjectInventoryFilterBar geometry) */}
        <div
          aria-hidden="true"
          className="bg-white border border-[var(--color-border)] rounded-xl p-4 sm:p-5 shadow-2xs"
        >
          {/* Mobile Layout (<lg) */}
          <div className="lg:hidden space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
              <SkeletonBox
                tone="subtle"
                className="h-10 w-36 rounded-xl border border-[var(--color-border)]"
              />
              <SkeletonBox tone="subtle" className="h-4 w-28 rounded-xs" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <SkeletonBox tone="subtle" className="h-3.5 w-14 rounded-xs" />
              <SkeletonBox
                tone="subtle"
                className="h-10 w-44 rounded-lg border border-[var(--color-border)]"
              />
            </div>
          </div>

          {/* Desktop Layout (lg+) */}
          <div className="hidden lg:flex items-center justify-between gap-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <SkeletonBox tone="subtle" className="h-4 w-16 rounded-xs mr-1" />
              {['w-32', 'w-36', 'w-28', 'w-26', 'w-28'].map((widthClass, idx) => (
                <SkeletonBox
                  key={idx}
                  tone="subtle"
                  className={`h-9 ${widthClass} rounded-lg border border-[var(--color-border)]`}
                />
              ))}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <SkeletonBox tone="subtle" className="h-3.5 w-32 rounded-xs" />
              <SkeletonBox
                tone="subtle"
                className="h-9 w-40 rounded-lg border border-[var(--color-border)]"
              />
            </div>
          </div>
        </div>

        {/* Listing Cards Grid (3-col Desktop, 2-col Tablet, 1-col Mobile) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: cardCount }).map((_, idx) => (
            <ProjectInventoryCardSkeleton key={idx} isRental={isRental} />
          ))}
        </div>
      </main>
    </SkeletonRegion>
  );
}
