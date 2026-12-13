'use client';

import React, { useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import {
  ResaleDiscoveryCardDto,
  RentDiscoveryCardDto,
  ProjectDiscoveryCardDto,
} from '@/src/domain/projects/dto/discoveryDto';
import { RelatedProjectCard, SimilarPropertyCard } from './PropertyDiscoveryCards';

interface PropertySimilarSectionProps {
  listing: PropertyDetailViewModel;
  similarResale: ResaleDiscoveryCardDto[];
  similarRental: RentDiscoveryCardDto[];
  relatedProjects: ProjectDiscoveryCardDto[];
}

/**
 * PropertySimilarSection
 *
 * Clean, distinct Discovery sections at the bottom of Resale (/buy/[slug]) and Rental (/rent/[slug]) pages:
 * 1. Similar Resale Properties (Resale only) OR Similar Rental Properties (Rental only)
 * 2. Other Projects in This Location
 *
 * Anti-duplication guarantees (Phase 4A.2):
 * - Completely removes the previously duplicated "Explore <Parent Project>" card (Parent Project lives once in PropertyProjectSection).
 * - Never mixes resale properties into rental discovery or mixes properties and projects inside a single carousel.
 */
export function PropertySimilarSection({
  listing,
  similarResale,
  similarRental,
  relatedProjects,
}: PropertySimilarSectionProps) {
  const similarScrollRef = useRef<HTMLDivElement>(null);
  const projectsScrollRef = useRef<HTMLDivElement>(null);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const markUrlFailed = useCallback((url?: string | null) => {
    if (!url) return;
    setFailedUrls((prev) => ({ ...prev, [url]: true }));
  }, []);

  const isResale = listing.mode === 'RESALE';
  const similarItems = isResale ? similarResale : similarRental;
  const hasSimilar = similarItems.length > 0;
  const hasRelatedProjects = relatedProjects.length > 0;

  if (!hasSimilar && !hasRelatedProjects) {
    return null;
  }

  const scrollContainer = (
    ref: React.RefObject<HTMLDivElement | null>,
    direction: 'left' | 'right'
  ) => {
    if (!ref.current) return;
    const offset = direction === 'left' ? -300 : 300;
    ref.current.scrollBy({ left: offset, behavior: 'smooth' });
  };

  return (
    <div id="similar-properties" className="scroll-mt-32 space-y-6 pt-2">
      {/* DISCOVERY BLOCK 1: Similar Resale Properties OR Similar Rental Properties */}
      {hasSimilar && (
        <section
          aria-labelledby="similar-listings-heading"
          className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
                {isResale ? 'Resale Discovery' : 'Rental Discovery'}
              </span>
              <h2
                id="similar-listings-heading"
                className="text-base sm:text-lg font-display font-bold text-[#111111]"
              >
                {isResale ? 'Similar Resale Properties' : 'Similar Rental Properties'}
              </h2>
            </div>

            <Link
              href={isResale ? '/buy' : '/rent'}
              className="inline-flex items-center gap-1 min-h-[36px] text-xs font-display font-semibold text-[#E85D3F] hover:text-[#D44C2F] transition-colors shrink-0 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="relative flex items-center">
            {similarItems.length > 3 && (
              <button
                type="button"
                onClick={() => scrollContainer(similarScrollRef, 'left')}
                aria-label="Scroll similar properties left"
                className="hidden sm:flex absolute -left-3 z-10 w-9 h-9 rounded-full bg-white border border-[#E6E2DC] shadow-sm items-center justify-center text-[#111111]/75 hover:text-[#111111] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}

            <div
              ref={similarScrollRef}
              className="flex items-stretch gap-4 overflow-x-auto no-scrollbar w-full pb-1 snap-x snap-mandatory"
            >
              {similarItems.map((item) => (
                <SimilarPropertyCard
                  key={item.id}
                  mode={listing.mode}
                  item={item}
                  imageFailed={Boolean(item.featuredImageUrl && failedUrls[item.featuredImageUrl])}
                  onImageError={markUrlFailed}
                />
              ))}
            </div>

            {similarItems.length > 3 && (
              <button
                type="button"
                onClick={() => scrollContainer(similarScrollRef, 'right')}
                aria-label="Scroll similar properties right"
                className="hidden sm:flex absolute -right-3 z-10 w-9 h-9 rounded-full bg-white border border-[#E6E2DC] shadow-sm items-center justify-center text-[#111111]/75 hover:text-[#111111] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* DISCOVERY BLOCK 2: Other Projects in This Location */}
      {hasRelatedProjects && (
        <section
          aria-labelledby="related-projects-heading"
          className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
                Nearby Developments
              </span>
              <h2
                id="related-projects-heading"
                className="text-base sm:text-lg font-display font-bold text-[#111111]"
              >
                Other Projects in This Location
              </h2>
            </div>

            <Link
              href={listing.location?.url || '/projects'}
              className="inline-flex items-center gap-1 min-h-[36px] text-xs font-display font-semibold text-[#E85D3F] hover:text-[#D44C2F] transition-colors shrink-0 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="relative flex items-center">
            {relatedProjects.length > 3 && (
              <button
                type="button"
                onClick={() => scrollContainer(projectsScrollRef, 'left')}
                aria-label="Scroll related projects left"
                className="hidden sm:flex absolute -left-3 z-10 w-9 h-9 rounded-full bg-white border border-[#E6E2DC] shadow-sm items-center justify-center text-[#111111]/75 hover:text-[#111111] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}

            <div
              ref={projectsScrollRef}
              className="flex items-stretch gap-4 overflow-x-auto no-scrollbar w-full pb-1 snap-x snap-mandatory"
            >
              {relatedProjects.map((proj) => (
                <RelatedProjectCard
                  key={proj.id}
                  project={proj}
                  imageFailed={Boolean(proj.featuredImageUrl && failedUrls[proj.featuredImageUrl])}
                  onImageError={markUrlFailed}
                />
              ))}
            </div>

            {relatedProjects.length > 3 && (
              <button
                type="button"
                onClick={() => scrollContainer(projectsScrollRef, 'right')}
                aria-label="Scroll related projects right"
                className="hidden sm:flex absolute -right-3 z-10 w-9 h-9 rounded-full bg-white border border-[#E6E2DC] shadow-sm items-center justify-center text-[#111111]/75 hover:text-[#111111] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
