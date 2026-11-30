'use client';

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ProjectConfigurationViewModel } from './typologyModel';
import { ProjectConfigurationCard } from './ProjectConfigurationCard';

interface ProjectConfigurationCarouselProps {
  configurations: ProjectConfigurationViewModel[];
  resetKey: string;
  projectName?: string;
  projectSlug?: string;
  locationName?: string;
  ariaLabel?: string;
  onSelectFloorPlan?: (configId: string) => void;
  onEnquire?: (config: ProjectConfigurationViewModel) => void;
  onResetFilter?: () => void;
}

/**
 * Responsive Horizontal Floor-Plan Carousel:
 * - Native touch swipe on mobile & tablet (overflow-x-auto + snap-x snap-mandatory,
 *   overscroll-behavior-x: contain, zero vertical-scroll hijacking)
 * - Desktop arrow controls, subtle edge fade indicators, and accessible pagination dots
 * - Resets cleanly to start when the active BHK category changes (`resetKey`)
 */
export function ProjectConfigurationCarousel({
  configurations,
  resetKey,
  projectName,
  projectSlug,
  locationName,
  ariaLabel = 'Floor plans and pricing carousel',
  onSelectFloorPlan,
  onEnquire,
  onResetFilter,
}: ProjectConfigurationCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(configurations.length > 1);
  const [activeIndex, setActiveIndex] = useState(0);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;

    const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollPrev(el.scrollLeft > 4);
    setCanScrollNext(maxScrollLeft - el.scrollLeft > 4);

    // Derive nearest snapped card index for pagination indicators
    const cards = el.querySelectorAll<HTMLElement>('[data-floor-plan-card-slot="true"]');
    if (cards.length === 0) {
      setActiveIndex(0);
      return;
    }

    if (maxScrollLeft > 0 && maxScrollLeft - el.scrollLeft <= 6) {
      setActiveIndex(cards.length - 1);
      return;
    }

    let nearest = 0;
    let smallestDelta = Number.POSITIVE_INFINITY;
    const trackLeft = el.scrollLeft;

    cards.forEach((card, idx) => {
      const delta = Math.abs(card.offsetLeft - el.offsetLeft - trackLeft);
      if (delta < smallestDelta) {
        smallestDelta = delta;
        nearest = idx;
      }
    });

    setActiveIndex(nearest);
  }, []);

  // Reset horizontal scroll position cleanly when active BHK category changes
  useEffect(() => {
    const el = trackRef.current;
    if (el) {
      el.scrollTo({ left: 0, behavior: 'auto' });
    }
    setActiveIndex(0);
    // Allow layout to settle before recalculating scroll bounds
    const rafId =
      typeof window !== 'undefined'
        ? window.requestAnimationFrame(() => updateScrollState())
        : null;
    return () => {
      if (rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [resetKey, configurations.length, updateScrollState]);

  // Listen to scroll and container resize to keep arrow bounds accurate
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    updateScrollState();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    observer?.observe(el);
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);

    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [configurations.length, updateScrollState]);

  const scrollByStep = (direction: 'prev' | 'next') => {
    const el = trackRef.current;
    if (!el) return;
    const firstCard = el.querySelector<HTMLElement>('[data-floor-plan-card-slot="true"]');
    const gapPx = 20;
    const step = firstCard ? firstCard.offsetWidth + gapPx : Math.round(el.clientWidth * 0.85);
    el.scrollBy({
      left: direction === 'next' ? step : -step,
      behavior: 'smooth',
    });
  };

  const scrollToIndex = (index: number) => {
    const el = trackRef.current;
    if (!el) return;
    const cards = el.querySelectorAll<HTMLElement>('[data-floor-plan-card-slot="true"]');
    const target = cards[index];
    if (!target) return;
    el.scrollTo({
      left: Math.max(0, target.offsetLeft - el.offsetLeft),
      behavior: 'smooth',
    });
  };

  if (configurations.length === 0) {
    return (
      <div
        id="configurations-grid"
        role="region"
        aria-live="polite"
        className="py-12 px-6 text-center rounded-xl bg-[#FAFAF9] border border-[var(--color-border)] space-y-3"
      >
        <p className="text-sm text-[var(--color-foreground)]/65 font-body">
          No floor plan layouts match the selected configuration category.
        </p>
        {onResetFilter && (
          <button
            type="button"
            onClick={onResetFilter}
            className="px-4 py-2 rounded-lg text-xs font-display font-semibold bg-[#111111] text-white hover:bg-[#111111]/90 transition-colors cursor-pointer"
          >
            Show All Configurations
          </button>
        )}
      </div>
    );
  }

  const count = configurations.length;
  const hasHorizontalOverflow = canScrollPrev || canScrollNext;

  // Fluid, non-cramping responsive card widths:
  // - Mobile (<640px): 86% width when multiple cards exist so next card peeks naturally for swipe
  // - Tablet & Laptop (640px–1279px): 2 comfortable cards side-by-side
  // - Large Desktop (1280px+): 3 cards side-by-side when >=3 layouts, 2 crisp cards when 2 layouts
  const cardSlotWidthClass =
    count === 1
      ? 'w-full sm:w-[340px] md:w-[360px]'
      : count === 2
        ? 'w-[86%] sm:w-[calc((100%-1.25rem)/2)] xl:w-[calc((100%-1.25rem)/2)] max-w-[420px]'
        : 'w-[86%] sm:w-[calc((100%-1.25rem)/2)] xl:w-[calc((100%-2.5rem)/3)]';

  return (
    <div
      id="configurations-grid"
      role="region"
      aria-label={ariaLabel}
      aria-live="polite"
      className="relative min-w-0 max-w-full"
    >
      {/* Desktop/Tablet Navigation Controls Bar (only when cards overflow horizontally) */}
      {count > 1 && (
        <div className="hidden sm:flex items-center justify-between gap-3 mb-3">
          <p className="text-xs text-[var(--color-foreground)]/55 font-body tabular-nums">
            {hasHorizontalOverflow
              ? `Swipe or use arrows to browse all ${count} layouts`
              : `Showing all ${count} layouts`}
          </p>

          {hasHorizontalOverflow && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => scrollByStep('prev')}
                disabled={!canScrollPrev}
                aria-label="Previous floor plans"
                className="w-9 h-9 rounded-lg border border-[var(--color-border)] bg-white text-[#111111] hover:border-[#E85D3F] hover:text-[#E85D3F] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-colors shadow-2xs cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollByStep('next')}
                disabled={!canScrollNext}
                aria-label="Next floor plans"
                className="w-9 h-9 rounded-lg border border-[var(--color-border)] bg-white text-[#111111] hover:border-[#E85D3F] hover:text-[#E85D3F] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-colors shadow-2xs cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Carousel Viewport Wrapper (clips subtle edge fades cleanly without page overflow) */}
      <div className="relative overflow-hidden">
        {/* Subtle Left Edge Fade Affordance (desktop/tablet when scrolled right) */}
        {canScrollPrev && (
          <div
            aria-hidden="true"
            className="hidden sm:block pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-[var(--color-background)] to-transparent z-10"
          />
        )}

        {/* Subtle Right Edge Fade Affordance (indicates additional cards exist off-screen) */}
        {canScrollNext && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 sm:w-10 bg-gradient-to-l from-[var(--color-background)] via-[var(--color-background)]/60 to-transparent z-10"
          />
        )}

        {/* Horizontal Swipeable Track
            - overscroll-x-contain prevents horizontal swipe from triggering browser history gestures
            - Default touch-action (pan-x pan-y) guarantees vertical page scrolling is NEVER blocked */}
        <div
          ref={trackRef}
          data-testid="floor-plans-carousel-track"
          className="flex items-stretch gap-4 sm:gap-5 overflow-x-auto overflow-y-hidden snap-x snap-mandatory scroll-smooth overscroll-x-contain pb-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {configurations.map((config) => (
            <div
              key={config.id}
              data-floor-plan-card-slot="true"
              className={`snap-start shrink-0 flex flex-col ${cardSlotWidthClass}`}
            >
              <ProjectConfigurationCard
                config={config}
                projectName={projectName}
                projectSlug={projectSlug}
                locationName={locationName}
                onSelectFloorPlan={onSelectFloorPlan}
                onEnquire={onEnquire}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Pagination Indicators (visible when multiple cards overflow) */}
      {count > 1 && hasHorizontalOverflow && (
        count > 7 ? (
          <div
            className="mt-3 flex items-center justify-center"
            data-testid="floor-plans-compact-pagination"
          >
            <span
              aria-live="polite"
              aria-label={`Layout ${activeIndex + 1} of ${count}`}
              className="px-2.5 py-1 rounded-full bg-black/[0.04] border border-[var(--color-border)]/70 text-xs font-display font-medium text-[var(--color-foreground)]/70 tabular-nums"
            >
              {activeIndex + 1} / {count}
            </span>
          </div>
        ) : (
          <div
            className="mt-3 flex items-center justify-center gap-1.5"
            role="tablist"
            aria-label="Floor plan carousel pages"
          >
            {configurations.map((cfg, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={cfg.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Show floor plan ${idx + 1}: ${cfg.name}`}
                  onClick={() => scrollToIndex(idx)}
                  className="p-1.5 cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] rounded-full"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all duration-200 ${
                      isCurrent ? 'w-5 bg-[#E85D3F]' : 'w-1.5 bg-[#111111]/20 hover:bg-[#111111]/40'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
