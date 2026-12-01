'use client';

import { usePathname } from 'next/navigation';
import { ArrowUpDown, Loader2 } from 'lucide-react';
import { useDiscoveryNavigation } from './DiscoveryNavigationContext';

interface DiscoveryHeaderProps {
  title: string;
  subtitle?: string;
  totalCount: number;
  itemTypeLabel?: string; // e.g. "homes", "projects", "rental homes"
  breakdown?: {
    newBookingCount?: number;
    resaleCount?: number;
  };
}

export function DiscoveryHeader({
  title,
  subtitle,
  totalCount,
  itemTypeLabel = 'properties',
  breakdown,
}: DiscoveryHeaderProps) {
  const pathname = usePathname();
  const {
    activeSearch,
    activeSearchParams,
    showDelayedPending,
    pendingSource,
    pendingPage,
    navigate,
  } = useDiscoveryNavigation();

  const currentSort = activeSearchParams.get('sort') || 'RECOMMENDED';
  const isSorting = showDelayedPending && pendingSource === 'sort';

  const pendingStatusText =
    pendingSource === 'sort'
      ? 'Sorting…'
      : pendingSource === 'pagination' && pendingPage
      ? `Loading page ${pendingPage}…`
      : 'Updating…';

  const handleSortChange = (newSort: string) => {
    const params = new URLSearchParams(activeSearch);
    if (newSort === 'RECOMMENDED') {
      params.delete('sort');
    } else {
      params.set('sort', newSort);
    }
    params.delete('page'); // Reset to first page
    const qs = params.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname, {
      source: 'sort',
      scroll: false,
    });
  };

  return (
    <div className="mb-6">
      {/* Editorial Title & Subtitle */}
      <div className="mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-light tracking-tight text-[#111111] mb-2">
          {title}
        </h1>
        {subtitle && (
          <p className="font-editorial text-base sm:text-lg text-neutral-600 max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>

      {/* Result Count & Sort Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 pb-1 border-b border-[rgba(17,17,17,0.08)]">
        <div className="flex items-center gap-2 flex-wrap text-sm text-neutral-600">
          <span className="font-semibold text-[#111111] text-base">
            {totalCount} {totalCount === 1 ? itemTypeLabel.replace(/s$/, '') : itemTypeLabel} found
          </span>
          {breakdown && (
            <span className="text-xs text-neutral-500">
              ({breakdown.newBookingCount ?? 0} new booking · {breakdown.resaleCount ?? 0} resale)
            </span>
          )}
          {showDelayedPending && (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500"
            >
              <Loader2
                className="w-3 h-3 text-[#E85D3F] animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>{pendingStatusText}</span>
            </span>
          )}
        </div>

        {/* Sort Controls */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <label
            htmlFor="discovery-sort-select"
            className="text-xs font-medium text-neutral-500 flex items-center gap-1"
          >
            {isSorting ? (
              <Loader2
                className="w-3.5 h-3.5 text-[#E85D3F] animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <ArrowUpDown className="w-3.5 h-3.5 text-neutral-400" aria-hidden="true" />
            )}
            <span>Sort by:</span>
          </label>
          <select
            id="discovery-sort-select"
            value={currentSort}
            onChange={(e) => handleSortChange(e.target.value)}
            aria-busy={isSorting || undefined}
            className={`bg-white border rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#111111] focus:outline-hidden focus:ring-1 focus:ring-[#111111] cursor-pointer transition-colors ${
              isSorting
                ? 'border-[rgba(232,93,63,0.4)]'
                : 'border-[rgba(17,17,17,0.12)]'
            }`}
          >
            <option value="RECOMMENDED">Recommended</option>
            <option value="PRICE_ASC">Price: Low to High</option>
            <option value="PRICE_DESC">Price: High to Low</option>
            <option value="NEWEST">Newest</option>
          </select>
        </div>
      </div>
    </div>
  );
}
