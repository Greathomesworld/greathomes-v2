'use client';

import React from 'react';

interface AdminListingsTableSkeletonProps {
  rows?: number;
}

export function AdminListingsTableSkeleton({ rows = 8 }: AdminListingsTableSkeletonProps) {
  const items = Array.from({ length: rows }, (_, i) => i);

  return (
    <div
      aria-busy="true"
      aria-label="Loading listings"
      className="bg-white border border-neutral-200/90 rounded-xl overflow-hidden"
    >
      {/* Desktop Table Skeleton */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F8F7F4] border-b border-neutral-200 text-xs font-semibold text-neutral-500 font-display">
              <th className="px-4 py-3 w-[280px]">Property</th>
              <th className="px-3 py-3">Type &amp; Config</th>
              <th className="px-3 py-3">Project / Locality</th>
              <th className="px-3 py-3 text-right">Area</th>
              <th className="px-3 py-3 text-right">Commercial</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Dates</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {items.map((idx) => (
              <tr key={idx} className="animate-pulse">
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-14 rounded-lg bg-neutral-200/80 shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3.5 bg-neutral-200/90 rounded w-40" />
                      <div className="h-2.5 bg-neutral-100 rounded w-24" />
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3.5">
                  <div className="space-y-1.5">
                    <div className="h-3 bg-neutral-200/80 rounded w-24" />
                    <div className="h-2.5 bg-neutral-100 rounded w-16" />
                  </div>
                </td>
                <td className="px-3 py-3.5">
                  <div className="space-y-1.5">
                    <div className="h-3 bg-neutral-200/80 rounded w-28" />
                    <div className="h-2.5 bg-neutral-100 rounded w-20" />
                  </div>
                </td>
                <td className="px-3 py-3.5 text-right">
                  <div className="h-3 bg-neutral-200/80 rounded w-20 ml-auto" />
                </td>
                <td className="px-3 py-3.5 text-right">
                  <div className="h-3.5 bg-neutral-200/90 rounded w-20 ml-auto" />
                </td>
                <td className="px-3 py-3.5">
                  <div className="flex items-center gap-1.5">
                    <div className="h-5 bg-neutral-200/80 rounded w-16" />
                    <div className="h-5 bg-neutral-100 rounded w-16" />
                  </div>
                </td>
                <td className="px-3 py-3.5">
                  <div className="space-y-1.5">
                    <div className="h-2.5 bg-neutral-200/80 rounded w-16" />
                    <div className="h-2.5 bg-neutral-100 rounded w-16" />
                  </div>
                </td>
                <td className="px-4 py-3.5 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <div className="h-7 w-7 bg-neutral-100 rounded-md" />
                    <div className="h-7 w-7 bg-neutral-100 rounded-md" />
                    <div className="h-7 w-7 bg-neutral-100 rounded-md" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile / Tablet Card Skeleton */}
      <div className="lg:hidden divide-y divide-neutral-100">
        {items.slice(0, 5).map((idx) => (
          <div key={idx} className="p-4 animate-pulse space-y-3">
            <div className="flex items-start gap-3">
              <div className="h-14 w-16 rounded-lg bg-neutral-200/80 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-neutral-200/90 rounded w-3/4" />
                <div className="h-3 bg-neutral-100 rounded w-1/2" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="h-3 bg-neutral-100 rounded w-24" />
              <div className="h-3 bg-neutral-100 rounded w-24 ml-auto" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
