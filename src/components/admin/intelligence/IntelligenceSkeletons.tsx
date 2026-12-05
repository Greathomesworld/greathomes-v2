'use client';

import React from 'react';

export function IntelligenceKpiStripSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className={`grid grid-cols-2 md:grid-cols-3 ${
        count === 4 ? 'lg:grid-cols-4' : 'xl:grid-cols-6'
      } gap-4`}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white p-4 rounded-xl border border-neutral-200 space-y-2.5 animate-pulse"
        >
          <div className="h-3 w-24 rounded bg-neutral-200/80" />
          <div className="h-7 w-16 rounded bg-neutral-200" />
          <div className="h-3 w-32 rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

export function IntelligenceOverviewSkeleton() {
  return (
    <div className="px-4 sm:px-6 pt-6 space-y-6" aria-busy="true" aria-label="Loading overview">
      <div className="h-11 rounded-xl bg-white border border-neutral-200 animate-pulse" />
      <IntelligenceKpiStripSkeleton count={6} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-xl border border-neutral-200 p-5 space-y-3 animate-pulse">
          <div className="h-4 w-52 rounded bg-neutral-200" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 rounded-lg bg-neutral-100" />
          ))}
        </div>
        <div className="lg:col-span-5 bg-white rounded-xl border border-neutral-200 p-5 space-y-3 animate-pulse">
          <div className="h-4 w-44 rounded bg-neutral-200" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-11 rounded-lg bg-neutral-100" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function IntelligenceTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading records">
      <div className="bg-white rounded-xl border border-neutral-200 p-4 h-16 animate-pulse" />
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden animate-pulse">
        <div className="h-11 bg-neutral-50 border-b border-neutral-200" />
        <div className="divide-y divide-neutral-100">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="px-4 py-4 flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-44 rounded bg-neutral-200" />
                <div className="h-3 w-64 rounded bg-neutral-100" />
              </div>
              <div className="h-8 w-24 rounded-lg bg-neutral-100 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function IntelligenceLocationSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading location intelligence">
      <div className="h-11 rounded-xl bg-white border border-neutral-200 animate-pulse" />
      <IntelligenceKpiStripSkeleton count={6} />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 h-80 rounded-xl bg-white border border-neutral-200 animate-pulse" />
        <div className="lg:col-span-5 h-80 rounded-xl bg-white border border-neutral-200 animate-pulse" />
      </div>
    </div>
  );
}

export function IntelligenceReportsSkeleton() {
  return (
    <div className="px-4 sm:px-6 pt-6 space-y-6" aria-busy="true" aria-label="Loading reports">
      <div className="h-11 rounded-xl bg-white border border-neutral-200 animate-pulse" />
      <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
        <div className="h-4 w-56 rounded bg-neutral-200 animate-pulse" />
        <IntelligenceKpiStripSkeleton count={6} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-64 rounded-xl bg-white border border-neutral-200 animate-pulse" />
        <div className="h-64 rounded-xl bg-white border border-neutral-200 animate-pulse" />
      </div>
    </div>
  );
}
