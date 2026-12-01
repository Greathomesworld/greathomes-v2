import React from 'react';
import {
  SkeletonBox,
  SkeletonRegion,
  SkeletonPrice,
  SkeletonFilterControl,
} from '@/src/components/common/Skeleton';

export type DiscoverySkeletonVariant = 'project' | 'buy' | 'rent';
export type DiscoveryPageSkeletonMode = 'projects' | 'buy' | 'rent';

/**
 * Matches the exact vertical and horizontal geometry of PropertyCard
 * (ProjectCard, NewBookingCard, ResaleCard, RentCard).
 */
export function DiscoveryCardSkeleton({
  variant = 'buy',
}: {
  variant?: DiscoverySkeletonVariant;
}) {
  const showCompareStrip = variant === 'project';
  const showPriceSubline = variant === 'buy' || variant === 'rent';

  return (
    <div
      aria-hidden="true"
      className="flex flex-col h-full bg-white border border-[rgba(17,17,17,0.08)] rounded-xl overflow-hidden"
    >
      {/* Media Header — matches aspect-[16/10] exactly */}
      <div className="relative aspect-[16/10] gh-skeleton overflow-hidden">
        <div className="absolute top-3 left-3 h-6 w-20 rounded-md bg-white/75" />
        <div className="absolute top-3 right-3 h-6 w-24 rounded-md bg-white/60" />
      </div>

      {/* Details Body — matches PropertyCard px-4 pt-3 pb-3.5 / pb-2 */}
      <div
        className={`px-4 pt-3 ${
          showCompareStrip ? 'pb-2' : 'pb-3.5'
        } flex flex-col flex-grow justify-between gap-2.5`}
      >
        <div className="space-y-2">
          {/* Title + Developer/Location subtitle */}
          <div>
            <SkeletonBox className="h-[21px] w-3/4 rounded-md" />
            <SkeletonBox tone="subtle" className="h-3.5 w-1/2 mt-1 rounded-xs" />
          </div>

          {/* Configuration / Highlights strip */}
          <div className="py-2 px-2.5 bg-[#FAFAF8] rounded-lg border border-[rgba(17,17,17,0.06)] flex items-center justify-between gap-2">
            <SkeletonBox className="h-4 w-28 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-4 w-16 rounded-xs shrink-0" />
          </div>
        </div>

        {/* Pricing & CTA row */}
        <div className="pt-2 border-t border-[rgba(17,17,17,0.06)] flex items-end justify-between gap-2">
          <SkeletonPrice showSubline={showPriceSubline} />
          <div className="h-9 w-[110px] rounded-lg border border-[rgba(17,17,17,0.08)] bg-[#FAFAF8] flex items-center justify-center px-3 shrink-0">
            <SkeletonBox tone="default" className="h-3.5 w-full rounded-xs" />
          </div>
        </div>
      </div>

      {/* ProjectCard Compare footer strip */}
      {showCompareStrip && (
        <div className="px-4 pb-3.5">
          <div className="flex items-center justify-between pt-1.5 border-t border-[rgba(17,17,17,0.05)]">
            <SkeletonBox tone="subtle" className="h-6 w-28 rounded-md" />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Reusable responsive card grid matching Projects, Buy, Rent, Locations, and Developers grids.
 * Fixes the invalid bg-neutral-150 class and standardizes spacing (gap-6 sm:gap-8).
 */
export function DiscoverySkeleton({
  count = 6,
  variant = 'buy',
  className = '',
}: {
  count?: number;
  variant?: DiscoverySkeletonVariant;
  className?: string;
}) {
  return (
    <div
      className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 ${className}`.trim()}
    >
      {Array.from({ length: count }).map((_, i) => (
        <DiscoveryCardSkeleton key={i} variant={variant} />
      ))}
    </div>
  );
}

/**
 * Matches DiscoveryHeader.tsx geometry (Editorial Title, Subtitle, Result Count & Sort bar).
 */
export function DiscoveryHeaderSkeleton({
  showBreakdown = false,
}: {
  showBreakdown?: boolean;
}) {
  return (
    <div aria-hidden="true" className="mb-6">
      {/* Editorial Title & Subtitle */}
      <div className="mb-6">
        <SkeletonBox className="h-9 sm:h-10 w-56 sm:w-72 mb-2.5 rounded-lg" />
        <SkeletonBox tone="subtle" className="h-5 sm:h-6 w-full max-w-xl rounded-md" />
        <SkeletonBox tone="subtle" className="h-5 w-2/3 mt-1.5 rounded-md sm:hidden" />
      </div>

      {/* Result Count & Sort Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 pb-1 border-b border-[rgba(17,17,17,0.08)]">
        <div className="flex items-center gap-2 flex-wrap">
          <SkeletonBox className="h-5 w-32 rounded-md" />
          {showBreakdown && (
            <SkeletonBox tone="subtle" className="h-4 w-44 rounded-xs" />
          )}
        </div>

        {/* Sort Control */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <SkeletonBox tone="subtle" className="h-4 w-14 rounded-xs" />
          <div className="h-[30px] w-36 bg-white border border-[rgba(17,17,17,0.1)] rounded-lg px-2.5 flex items-center justify-between">
            <SkeletonBox className="h-3 w-20 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3 w-3 rounded-xs" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Matches DiscoveryFilterBar.tsx across Desktop, Tablet, and Mobile,
 * including route-specific controls for /buy, /rent, and /projects.
 */
export function DiscoveryFilterBarSkeleton({
  mode,
}: {
  mode: DiscoveryPageSkeletonMode;
}) {
  return (
    <div aria-hidden="true" className="mb-6">
      {/* Primary Inventory Segments (/buy only) */}
      {mode === 'buy' && (
        <div className="flex items-center gap-1 p-1 bg-[#EFECE5] rounded-lg w-fit mb-4">
          <div className="h-7 w-[82px] bg-white rounded-md shadow-2xs flex items-center justify-center px-2.5">
            <SkeletonBox className="h-3 w-14 rounded-xs" />
          </div>
          <div className="h-7 w-[96px] rounded-md flex items-center justify-center px-2.5">
            <SkeletonBox tone="subtle" className="h-3 w-16 rounded-xs" />
          </div>
          <div className="h-7 w-[62px] rounded-md flex items-center justify-center px-2.5">
            <SkeletonBox tone="subtle" className="h-3 w-10 rounded-xs" />
          </div>
        </div>
      )}

      {/* Desktop Filter Bar */}
      <div className="hidden lg:flex items-center gap-3 p-3 bg-white border border-[rgba(17,17,17,0.08)] rounded-xl shadow-xs flex-wrap">
        <SkeletonFilterControl className="w-[160px]" />
        <SkeletonFilterControl className="w-[120px]" />
        <SkeletonFilterControl className="w-[140px]" />
        <SkeletonFilterControl className="w-[150px]" />
        {mode === 'rent' && <SkeletonFilterControl className="w-[140px]" />}
        {mode === 'projects' && <SkeletonFilterControl className="w-[160px]" />}
      </div>

      {/* Mobile / Tablet Filter Trigger Button */}
      <div className="lg:hidden flex items-center gap-2">
        <div className="flex-1 min-h-[44px] px-4 py-2.5 bg-white border border-[rgba(17,17,17,0.1)] rounded-xl shadow-2xs flex items-center justify-center gap-2">
          <SkeletonBox className="h-4 w-4 rounded-xs" />
          <SkeletonBox className="h-4 w-16 rounded-xs" />
        </div>
      </div>
    </div>
  );
}

/**
 * Matches DiscoveryPagination.tsx footer rhythm.
 */
export function DiscoveryPaginationSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mt-10 pt-6 border-t border-[rgba(17,17,17,0.08)] flex flex-col sm:flex-row items-center justify-between gap-4"
    >
      <SkeletonBox tone="subtle" className="h-4 w-48 rounded-xs" />
      <div className="flex items-center gap-1.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="min-w-[40px] h-10 rounded-xl border border-[rgba(17,17,17,0.08)] bg-white flex items-center justify-center"
          >
            <SkeletonBox tone={i === 1 ? 'default' : 'subtle'} className="h-3.5 w-4 rounded-xs" />
          </div>
        ))}
      </div>
    </div>
  );
}

const MODE_LABELS: Record<DiscoveryPageSkeletonMode, string> = {
  projects: 'Loading residential projects',
  buy: 'Loading homes for sale',
  rent: 'Loading rental residences',
};

/**
 * Complete route-level discovery loading skeleton for /projects, /buy, and /rent.
 */
export function DiscoveryPageSkeleton({
  mode,
  cardCount = 6,
}: {
  mode: DiscoveryPageSkeletonMode;
  cardCount?: number;
}) {
  const cardVariant: DiscoverySkeletonVariant =
    mode === 'projects' ? 'project' : mode;

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#111111]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <SkeletonRegion label={MODE_LABELS[mode]} delayedFade={false}>
          <DiscoveryHeaderSkeleton showBreakdown={mode === 'buy'} />
          <DiscoveryFilterBarSkeleton mode={mode} />
          <DiscoverySkeleton count={cardCount} variant={cardVariant} />
          <DiscoveryPaginationSkeleton />
        </SkeletonRegion>
      </div>
    </div>
  );
}
