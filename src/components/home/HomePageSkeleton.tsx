import React from 'react';
import { SkeletonBox, SkeletonRegion } from '@/src/components/common/Skeleton';

/**
 * Modernized Phase 3.6 Homepage Loading Skeleton
 *
 * Mirrors the exact full-bleed section architecture, spacing, card geometry,
 * aspect ratios, and responsive grids of app/page.tsx using unified Phase 3.1
 * skeleton primitives (zero animate-pulse, full prefers-reduced-motion support).
 */
export function HomePageSkeleton() {
  return (
    <SkeletonRegion
      label="Loading Great Homes Kolkata"
      delayedFade
      className="min-h-screen bg-[#FAFAF8] text-[#111111]"
    >
      {/* 1. Full-Bleed Hero Skeleton (Matches HomeHero geometry) */}
      <section className="relative w-full bg-[#FAFAF8] min-h-[610px] sm:min-h-[620px] lg:min-h-[660px] flex items-center border-b border-neutral-200/80">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-16 flex flex-col items-center">
          <div className="w-full max-w-3xl lg:max-w-4xl text-center space-y-5 sm:space-y-6 flex flex-col items-center">
            {/* Kicker + Editorial Headline + Subtitle */}
            <div className="space-y-3 sm:space-y-4 flex flex-col items-center w-full">
              <SkeletonBox className="h-7 w-56 rounded-full" />

              <div className="space-y-2 flex flex-col items-center w-full pt-1">
                <SkeletonBox className="h-10 sm:h-12 lg:h-14 xl:h-16 w-60 sm:w-80 rounded-lg" />
                <SkeletonBox tone="subtle" className="h-10 sm:h-12 lg:h-14 xl:h-16 w-48 sm:w-72 rounded-lg" />
              </div>

              <div className="space-y-2 flex flex-col items-center w-full max-w-2xl pt-1">
                <SkeletonBox tone="subtle" className="h-4 sm:h-5 w-full max-w-xl rounded-md" />
                <SkeletonBox tone="subtle" className="h-4 sm:h-5 w-3/4 max-w-md rounded-md" />
              </div>
            </div>

            {/* Universal Search Skeleton (Mode tabs + Search bar) */}
            <div className="w-full max-w-3xl lg:max-w-4xl mx-auto pt-1 space-y-2.5 sm:space-y-3">
              {/* Discovery Mode Tabs */}
              <div className="flex items-center justify-center gap-2 sm:gap-2.5 pb-1">
                <SkeletonBox className="h-9 sm:h-10 w-24 sm:w-28 rounded-xl" />
                <SkeletonBox tone="subtle" className="h-9 sm:h-10 w-28 sm:w-32 rounded-xl" />
                <SkeletonBox tone="subtle" className="h-9 sm:h-10 w-20 sm:w-24 rounded-xl" />
              </div>

              {/* Search Container */}
              <div className="bg-white rounded-2xl shadow-md border border-neutral-200/90 p-2.5 sm:p-3 lg:p-3.5">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2 sm:gap-2.5">
                  <SkeletonBox tone="subtle" className="flex-1 h-11 sm:h-12 rounded-xl" />
                  <div className="flex items-center gap-2 border-t lg:border-t-0 lg:border-l border-neutral-100 pt-2 lg:pt-0 lg:pl-2.5">
                    <SkeletonBox tone="subtle" className="flex-1 lg:w-32 h-10 sm:h-11 rounded-xl" />
                    <SkeletonBox tone="subtle" className="flex-1 lg:w-28 h-10 sm:h-11 rounded-xl" />
                    <SkeletonBox className="h-10 sm:h-11 w-11 lg:w-28 rounded-xl shrink-0" />
                  </div>
                </div>
              </div>
            </div>

            {/* Popular Locations Strip */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 pt-2">
              <SkeletonBox tone="subtle" className="h-4 w-28 rounded-sm" />
              {[1, 2, 3, 4, 5].map((idx) => (
                <SkeletonBox key={idx} tone="subtle" className="h-7 w-20 sm:w-24 rounded-full" />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Trust Indicators Strip & Four Discovery Pillars (Matches HomeExplorePillars) */}
      <section className="w-full bg-[#FAFAF8] border-b border-neutral-200/80">
        {/* Trust Strip */}
        <div className="border-b border-neutral-200/70 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-7">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 sm:gap-8">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="flex items-center gap-3.5 sm:gap-4">
                  <SkeletonBox className="w-10 h-10 sm:w-11 sm:h-11 rounded-full shrink-0" />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <SkeletonBox className="h-3.5 w-24 sm:w-28 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3 w-32 sm:w-36 rounded-xs" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Discovery Cards */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex flex-col justify-between min-h-[160px] p-6 rounded-2xl bg-white border border-neutral-200/90 shadow-xs"
              >
                <div className="space-y-4">
                  <SkeletonBox tone={idx === 1 ? 'default' : 'subtle'} className="w-12 h-12 rounded-xl" />
                  <div className="space-y-2">
                    <SkeletonBox className="h-5 w-32 rounded-md" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-44 rounded-xs" />
                  </div>
                </div>
                <div className="pt-4 flex items-center justify-end">
                  <SkeletonBox tone="subtle" className="w-8 h-8 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Featured Project Spotlight Skeleton (Matches HomeProjectSpotlight) */}
      <section className="py-16 md:py-24 bg-[#111111] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-5 space-y-6 order-2 lg:order-1">
            <SkeletonBox tone="dark" className="h-7 w-52 rounded" />
            <SkeletonBox tone="dark" className="h-10 sm:h-12 w-4/5 rounded-lg" />
            <SkeletonBox tone="dark" className="h-5 w-3/4 rounded-md" />
            <div className="flex flex-wrap gap-2.5 pt-1">
              <SkeletonBox tone="dark" className="h-7 w-24 rounded" />
              <SkeletonBox tone="dark" className="h-7 w-32 rounded" />
              <SkeletonBox tone="dark" className="h-7 w-28 rounded" />
            </div>
            <div className="pt-2 space-y-2">
              <SkeletonBox tone="dark" className="h-3 w-36 rounded-xs" />
              <SkeletonBox tone="dark" className="h-9 sm:h-10 w-44 rounded-md" />
              <SkeletonBox tone="dark" className="h-3 w-64 rounded-xs" />
            </div>
            <div className="pt-2 flex flex-wrap gap-4">
              <SkeletonBox tone="dark" className="h-12 w-44 rounded-md" />
              <SkeletonBox tone="dark" className="h-12 w-40 rounded-md" />
            </div>
          </div>

          <div className="lg:col-span-7 order-1 lg:order-2">
            <SkeletonBox tone="dark" className="aspect-16/10 w-full rounded-2xl border border-white/10" />
          </div>
        </div>
      </section>

      {/* 4. Project Stage Discovery Skeleton (Matches HomeProjectStages) */}
      <section className="py-16 md:py-20 bg-white border-b border-[rgba(17,17,17,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
            <div className="space-y-3 max-w-2xl">
              <SkeletonBox className="h-3.5 w-44 rounded-xs" />
              <SkeletonBox className="h-9 sm:h-10 w-72 sm:w-96 rounded-lg" />
              <SkeletonBox tone="subtle" className="h-4 w-80 max-w-full rounded-md" />
            </div>
            <SkeletonBox tone="subtle" className="h-9 w-36 rounded-lg shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[rgba(17,17,17,0.08)] bg-white p-6 flex flex-col justify-between shadow-xs overflow-hidden"
              >
                <div>
                  <div className="relative h-36 -mx-6 -mt-6 mb-5 gh-skeleton">
                    <div className="absolute top-4 left-4 w-11 h-11 rounded-xl bg-white/90" />
                  </div>
                  <SkeletonBox className="h-5 w-36 mb-2 rounded-md" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-full mb-1.5 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-4/5 mb-3 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-20 mb-5 rounded-xs" />
                </div>
                <div className="pt-3 border-t border-[rgba(17,17,17,0.06)] flex items-center justify-between">
                  <SkeletonBox className="h-4 w-32 rounded-xs" />
                  <SkeletonBox tone="subtle" className="w-8 h-8 rounded-full shrink-0" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Explore Projects Section Skeleton (Matches HomeExploreProjects 4-col x 2-row grid + Compare row) */}
      <section className="py-16 md:py-20 bg-white border-b border-[rgba(17,17,17,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
            <div className="space-y-2.5">
              <SkeletonBox className="h-3.5 w-52 rounded-xs" />
              <SkeletonBox className="h-8 sm:h-9 w-72 sm:w-96 rounded-lg" />
              <SkeletonBox tone="subtle" className="h-4 w-80 max-w-full rounded-md" />
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <SkeletonBox tone="subtle" className="w-9 h-9 rounded-full" />
              <SkeletonBox tone="subtle" className="w-9 h-9 rounded-full" />
              <SkeletonBox tone="subtle" className="h-9 w-36 rounded-lg" />
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-2 sm:gap-2.5 overflow-hidden pb-2 mb-6 sm:mb-10">
            {[112, 100, 116, 152, 128].map((w, idx) => (
              <SkeletonBox
                key={idx}
                tone={idx === 0 ? 'default' : 'subtle'}
                className="h-9 sm:h-10 rounded-lg shrink-0"
                style={{ width: `${w}px` }}
              />
            ))}
          </div>

          {/* 4-Column Project Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((idx) => (
              <div
                key={idx}
                className="bg-white border border-[rgba(17,17,17,0.08)] rounded-xl overflow-hidden shadow-xs flex flex-col justify-between"
              >
                <div>
                  {/* Matches aspect-[16/11] exactly */}
                  <div className="relative aspect-[16/11] gh-skeleton">
                    <div className="absolute top-3 left-3 h-6 w-24 rounded-full bg-white/80" />
                    <div className="absolute top-3 right-3 h-8 w-8 rounded-full bg-white/80" />
                  </div>

                  {/* Card Body */}
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <SkeletonBox className="h-5 w-3/4 rounded-md" />
                      <SkeletonBox tone="subtle" className="h-4 w-12 rounded-xs shrink-0" />
                    </div>
                    <SkeletonBox tone="subtle" className="h-3.5 w-1/2 mb-2 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-2/3 mb-3.5 rounded-xs" />
                    <div className="flex items-center gap-1.5 mb-2 min-h-[28px]">
                      <SkeletonBox tone="subtle" className="h-6 w-20 rounded-md" />
                      <SkeletonBox tone="subtle" className="h-6 w-24 rounded-md" />
                    </div>
                  </div>
                </div>

                {/* Card Bottom: Price + Arrow + Compare row */}
                <div className="p-5 pt-0">
                  <div className="pt-3 border-t border-neutral-100 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <SkeletonBox className="h-5 w-32 rounded-md" />
                      <SkeletonBox tone="subtle" className="w-8 h-8 rounded-full shrink-0" />
                    </div>
                    <div className="pt-2 border-t border-neutral-100 flex items-center justify-between">
                      <SkeletonBox tone="subtle" className="h-6 w-28 rounded-md" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </SkeletonRegion>
  );
}
