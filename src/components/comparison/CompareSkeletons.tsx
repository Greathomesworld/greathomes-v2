import React from 'react';
import { SkeletonBox, SkeletonRegion } from '@/src/components/common/Skeleton';

export type ComparePropertyMode = 'projects' | 'resale' | 'rent';

const COMPARE_MODE_CONFIG: Record<
  ComparePropertyMode,
  {
    attributeCount: number;
    columnCount: number;
    label: string;
    headingWidth: string;
    subtitleWidth: string;
  }
> = {
  projects: {
    attributeCount: 10,
    columnCount: 3,
    label: 'Loading project comparison',
    headingWidth: 'w-56 sm:w-64',
    subtitleWidth: 'w-80 sm:w-96',
  },
  resale: {
    attributeCount: 8,
    columnCount: 3,
    label: 'Loading resale comparison',
    headingWidth: 'w-64 sm:w-72',
    subtitleWidth: 'w-80 sm:w-[420px]',
  },
  rent: {
    attributeCount: 8,
    columnCount: 3,
    label: 'Loading rental comparison',
    headingWidth: 'w-64 sm:w-72',
    subtitleWidth: 'w-80 sm:w-[440px]',
  },
};

/**
 * Side-by-side matrix skeleton matching app/compare/{projects,resale,rent}/page.tsx
 * including mobile horizontal scroll containment (`overflow-x-auto` wrapping `min-w-[800px] grid-cols-5`).
 */
export function CompareTableMatrixSkeleton({
  mode,
  withRegion = false,
}: {
  mode: ComparePropertyMode;
  withRegion?: boolean;
}) {
  const cfg = COMPARE_MODE_CONFIG[mode];

  const matrix = (
    <div aria-hidden="true" className="overflow-x-auto pb-12">
      <div className="min-w-[800px] grid grid-cols-5 gap-4 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl p-6 shadow-sm">
        {/* Attribute Header Column */}
        <div className="col-span-1 space-y-6 pt-32 border-r border-stone-100 dark:border-stone-800 pr-4">
          {Array.from({ length: cfg.attributeCount }).map((_, rowIdx) => (
            <div key={rowIdx} className="h-10 flex items-center">
              <SkeletonBox
                tone="subtle"
                className={`h-4 ${rowIdx % 2 === 0 ? 'w-28' : 'w-24'} rounded-xs`}
              />
            </div>
          ))}
          <div className="h-12 flex items-center">
            <SkeletonBox tone="subtle" className="h-4 w-16 rounded-xs" />
          </div>
        </div>

        {/* Property Columns */}
        {Array.from({ length: cfg.columnCount }).map((_, colIdx) => (
          <div
            key={colIdx}
            className="col-span-1 flex flex-col space-y-6 bg-stone-50/50 dark:bg-stone-800/30 p-4 rounded-2xl border border-stone-100 dark:border-stone-800/80"
          >
            {/* Thumbnail + Title Header */}
            <div>
              <div className="h-28 rounded-xl overflow-hidden mb-3 bg-[#F2EEE7] p-2 flex justify-end items-start">
                <SkeletonBox tone="default" className="w-7 h-7 rounded-lg" />
              </div>
              <SkeletonBox tone="default" className="h-5 w-4/5 rounded-sm" />
            </div>

            {/* Attribute Rows */}
            {Array.from({ length: cfg.attributeCount }).map((_, rowIdx) => (
              <div key={rowIdx} className="h-10 flex items-center">
                <SkeletonBox
                  tone={rowIdx === 0 ? 'default' : 'subtle'}
                  className={
                    rowIdx === 0
                      ? 'h-5 w-24 rounded-sm'
                      : rowIdx % 3 === 0
                      ? 'h-6 w-24 rounded-full'
                      : 'h-4 w-28 rounded-xs'
                  }
                />
              </div>
            ))}

            {/* Bottom CTA */}
            <div className="h-12 flex items-center pt-2">
              <SkeletonBox tone="default" className="h-9 w-full rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  if (!withRegion) return matrix;

  return (
    <SkeletonRegion label={cfg.label} delayedFade>
      {matrix}
    </SkeletonRegion>
  );
}

/**
 * Full-page skeleton for /compare/projects, /compare/resale, and /compare/rent
 * matching route headers, wrappers, and matrix geometry.
 */
export function ComparePageSkeleton({ mode }: { mode: ComparePropertyMode }) {
  const cfg = COMPARE_MODE_CONFIG[mode];

  return (
    <SkeletonRegion
      label={cfg.label}
      delayedFade
      className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col font-sans"
    >
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full">
        <div aria-hidden="true" className="mb-8 space-y-2.5">
          <SkeletonBox tone="subtle" className="h-4 w-44 rounded-xs" />
          <SkeletonBox tone="default" className={`h-9 sm:h-10 ${cfg.headingWidth} rounded-md`} />
          <SkeletonBox tone="subtle" className={`h-4 ${cfg.subtitleWidth} max-w-full rounded-xs`} />
        </div>

        <CompareTableMatrixSkeleton mode={mode} />
      </main>
    </SkeletonRegion>
  );
}

/**
 * Location Comparison Matrix Skeleton matching app/compare/locations/page.tsx
 * and LocationComparisonView.
 */
export function LocationComparisonSkeleton() {
  return (
    <SkeletonRegion
      label="Loading comparative location intelligence"
      delayedFade
      className="min-h-screen flex flex-col bg-[#FAFAF8] dark:bg-stone-950 text-[#111111] dark:text-stone-100"
    >
      <div className="flex-1">
        <div
          aria-hidden="true"
          className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12"
        >
          {/* Breadcrumb & Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-[#E5E5E0] dark:border-stone-800">
            <div className="space-y-2.5">
              <SkeletonBox tone="subtle" className="h-3.5 w-36 rounded-xs" />
              <SkeletonBox tone="default" className="h-9 sm:h-10 w-72 sm:w-96 max-w-full rounded-md" />
              <SkeletonBox tone="subtle" className="h-4 w-80 max-w-full rounded-xs" />
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <SkeletonBox
                tone="subtle"
                className="h-11 w-44 rounded border border-stone-200 dark:border-stone-700"
              />
              <SkeletonBox tone="default" className="h-11 w-44 rounded" />
            </div>
          </div>

          {/* Scope & Hierarchy Banner */}
          <div className="mb-8 p-4 rounded bg-stone-50 dark:bg-stone-900/60 border border-[#E5E5E0] dark:border-stone-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <SkeletonBox tone="subtle" className="h-4 w-80 max-w-full rounded-xs" />
            <SkeletonBox tone="subtle" className="h-3.5 w-44 rounded-xs shrink-0" />
          </div>

          {/* Main Comparison Matrix Container */}
          <div className="border border-[#E5E5E0] dark:border-stone-800 rounded-lg overflow-hidden bg-white dark:bg-stone-950 shadow-xs mb-12">
            {/* Column Headers (scrollable safely on mobile) */}
            <div className="overflow-x-auto border-b border-[#E5E5E0] dark:border-stone-800">
              <div className="min-w-[640px] grid grid-cols-[180px_repeat(2,minmax(220px,1fr))] sm:grid-cols-[240px_repeat(2,minmax(240px,1fr))] items-stretch bg-white dark:bg-stone-900">
                <div className="p-4 sm:p-6 flex flex-col justify-end border-r border-[#E5E5E0] dark:border-stone-800 bg-[#FAFAF8] dark:bg-stone-950 space-y-2">
                  <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-3 w-36 rounded-xs" />
                </div>

                {[1, 2].map((col) => (
                  <div
                    key={col}
                    className="p-4 sm:p-6 flex flex-col justify-between border-r border-[#E5E5E0] dark:border-stone-800 last:border-r-0 space-y-4"
                  >
                    <div className="space-y-2">
                      <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
                      <SkeletonBox tone="default" className="h-7 w-40 rounded-md" />
                      <SkeletonBox tone="subtle" className="h-3 w-32 rounded-xs" />
                      <SkeletonBox tone="subtle" className="h-3.5 w-full rounded-xs" />
                    </div>
                    <div className="pt-4 border-t border-stone-100 dark:border-stone-800/60 flex flex-wrap gap-2">
                      <SkeletonBox
                        tone="subtle"
                        className="h-11 w-32 rounded border border-stone-200 dark:border-stone-700"
                      />
                      <SkeletonBox
                        tone="subtle"
                        className="h-11 w-32 rounded border border-stone-200 dark:border-stone-700"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Matrix Sections Preview (Market Overview, Supply, Pricing) */}
            {[1, 2, 3].map((sectionIdx) => (
              <div
                key={sectionIdx}
                className="border-b border-[#E5E5E0] dark:border-stone-800 last:border-b-0"
              >
                <div className="p-4 sm:p-5 bg-stone-100/70 dark:bg-stone-900/80 border-b border-[#E5E5E0] dark:border-stone-800 flex items-center justify-between gap-4">
                  <SkeletonBox tone="default" className="h-4 w-56 sm:w-64 rounded-xs" />
                  <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs shrink-0" />
                </div>

                <div className="overflow-x-auto">
                  <div className="min-w-[640px] divide-y divide-[#E5E5E0] dark:divide-stone-800">
                    {[1, 2, 3].map((rowIdx) => (
                      <div
                        key={rowIdx}
                        className="grid grid-cols-[180px_repeat(2,minmax(220px,1fr))] sm:grid-cols-[240px_repeat(2,minmax(240px,1fr))]"
                      >
                        <div className="p-4 sm:p-5 border-r border-[#E5E5E0] dark:border-stone-800 bg-[#FAFAF8]/50 dark:bg-stone-950/30 space-y-1.5">
                          <SkeletonBox tone="default" className="h-4 w-32 rounded-xs" />
                          <SkeletonBox tone="subtle" className="h-3 w-24 rounded-xs" />
                        </div>
                        {[1, 2].map((cell) => (
                          <div
                            key={cell}
                            className="p-4 sm:p-5 border-r border-[#E5E5E0] dark:border-stone-800 last:border-r-0 flex items-center"
                          >
                            <SkeletonBox tone="default" className="h-4 w-24 rounded-xs" />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}
