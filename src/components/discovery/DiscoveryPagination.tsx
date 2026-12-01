'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useDiscoveryNavigation } from './DiscoveryNavigationContext';

interface DiscoveryPaginationProps {
  currentPage: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
}

export function DiscoveryPagination({
  currentPage,
  totalPages,
  totalCount,
  pageSize,
}: DiscoveryPaginationProps) {
  const pathname = usePathname();
  const {
    activeSearch,
    isPending,
    showDelayedPending,
    pendingSource,
    pendingPage,
    navigate,
  } = useDiscoveryNavigation();

  if (totalPages <= 1) return null;

  const createPageUrl = (pageNumber: number) => {
    const params = new URLSearchParams(activeSearch);
    if (pageNumber <= 1) {
      params.delete('page');
    } else {
      params.set('page', pageNumber.toString());
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const handlePageNavigate = (
    e: React.MouseEvent<HTMLAnchorElement>,
    pageNumber: number,
    url: string
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    navigate(url, {
      source: 'pagination',
      targetPage: pageNumber,
      scroll: true,
    });
  };

  const isPaginating = isPending && pendingSource === 'pagination';
  const showPaginationStatus = showDelayedPending && pendingSource === 'pagination';

  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalCount);

  // Generate page numbers array
  const pages: number[] = [];
  const maxDisplayedPages = 5;
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + maxDisplayedPages - 1);
  if (endPage - startPage < maxDisplayedPages - 1) {
    startPage = Math.max(1, endPage - maxDisplayedPages + 1);
  }

  for (let i = startPage; i <= endPage; i++) {
    pages.push(i);
  }

  const prevUrl = currentPage > 1 ? createPageUrl(currentPage - 1) : '';
  const nextUrl = currentPage < totalPages ? createPageUrl(currentPage + 1) : '';

  return (
    <div
      className="mt-10 pt-6 border-t border-[rgba(17,17,17,0.08)] flex flex-col sm:flex-row items-center justify-between gap-4"
      aria-busy={isPaginating || undefined}
    >
      {/* Page Info */}
      <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-start">
        <span className="text-xs font-body text-neutral-500">
          Showing <strong className="font-display font-semibold text-neutral-800">{startItem}</strong> to{' '}
          <strong className="font-display font-semibold text-neutral-800">{endItem}</strong> of{' '}
          <strong className="font-display font-semibold text-neutral-800">{totalCount}</strong> results
        </span>

        {showPaginationStatus && pendingPage && (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500"
          >
            <Loader2
              className="w-3 h-3 text-[#E85D3F] animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            <span>Loading page {pendingPage}…</span>
          </span>
        )}
      </div>

      {/* Navigation Buttons */}
      <nav className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
        {/* Previous */}
        {currentPage > 1 ? (
          <Link
            href={prevUrl}
            onClick={(e) => handlePageNavigate(e, currentPage - 1, prevUrl)}
            className={`inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl border font-display text-xs font-semibold transition-colors ${
              isPaginating && pendingPage === currentPage - 1
                ? 'border-[#111111]/40 bg-[#F4F0E8] text-[#111111]'
                : 'border-[rgba(17,17,17,0.12)] bg-white text-neutral-700 hover:bg-neutral-50 hover:text-[#111111]'
            }`}
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" />
          </Link>
        ) : (
          <span
            className="inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl border border-[rgba(17,17,17,0.06)] bg-neutral-50 text-neutral-300 font-display text-xs cursor-not-allowed"
            aria-disabled="true"
          >
            <ChevronLeft className="w-4 h-4" />
          </span>
        )}

        {/* Numeric Pages */}
        {pages.map(p => {
          const isCurrent = p === currentPage;
          const isTargetPending = isPaginating && pendingPage === p;
          const pageUrl = createPageUrl(p);

          return isCurrent ? (
            <span
              key={p}
              aria-current="page"
              className={`inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl font-display text-xs font-semibold shadow-2xs transition-opacity ${
                isPaginating ? 'bg-[#111111]/75 text-white' : 'bg-[#111111] text-white'
              }`}
            >
              {p}
            </span>
          ) : (
            <Link
              key={p}
              href={pageUrl}
              onClick={(e) => handlePageNavigate(e, p, pageUrl)}
              aria-busy={isTargetPending || undefined}
              className={`inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl border font-display text-xs transition-colors ${
                isTargetPending
                  ? 'border-[#111111]/45 bg-[#F4F0E8] text-[#111111] font-semibold'
                  : 'border-[rgba(17,17,17,0.12)] bg-white text-neutral-700 font-medium hover:bg-neutral-50 hover:text-[#111111]'
              }`}
            >
              {p}
            </Link>
          );
        })}

        {/* Next */}
        {currentPage < totalPages ? (
          <Link
            href={nextUrl}
            onClick={(e) => handlePageNavigate(e, currentPage + 1, nextUrl)}
            className={`inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl border font-display text-xs font-semibold transition-colors ${
              isPaginating && pendingPage === currentPage + 1
                ? 'border-[#111111]/40 bg-[#F4F0E8] text-[#111111]'
                : 'border-[rgba(17,17,17,0.12)] bg-white text-neutral-700 hover:bg-neutral-50 hover:text-[#111111]'
            }`}
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4" />
          </Link>
        ) : (
          <span
            className="inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl border border-[rgba(17,17,17,0.06)] bg-neutral-50 text-neutral-300 font-display text-xs cursor-not-allowed"
            aria-disabled="true"
          >
            <ChevronRight className="w-4 h-4" />
          </span>
        )}
      </nav>
    </div>
  );
}
