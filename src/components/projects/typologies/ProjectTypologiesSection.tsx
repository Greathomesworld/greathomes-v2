'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Video } from 'lucide-react';
import {
  PublicProjectConfigurationDto,
  PublicProjectMediaDto,
} from '@/src/domain/projects/dto/projectDto';
import { PropertyType } from '@/src/domain/projects/entities';
import { parseVideoUrl } from '@/src/lib/videoUtils';
import { scrollToProjectSection } from '../scrollToProjectSection';
import {
  prepareProjectConfigurations,
  deriveTypologyCategorySummaries,
  sortLayoutsWithinCategory,
  ProjectConfigurationViewModel,
  TypologyFilterItem,
} from './typologyModel';
import { ProjectConfigurationSummaryStrip } from './ProjectConfigurationSummaryStrip';
import { ProjectTypologyFilters } from './ProjectTypologyFilters';
import { ProjectConfigurationCarousel } from './ProjectConfigurationCarousel';
import { useProjectInteraction } from '../ProjectInteractionContext';

export interface ProjectTypologiesSectionProps {
  configurations?: PublicProjectConfigurationDto[];
  mediaList?: PublicProjectMediaDto[];
  projectName?: string;
  projectSlug?: string;
  locationName?: string;
  propertyType?: PropertyType | string | null;
  projectPriceOnRequest?: boolean;
  onSelectFloorPlan?: (configId: string) => void;
  onEnquire?: (config: ProjectConfigurationViewModel) => void;
}

export function ProjectTypologiesSection({
  configurations = [],
  mediaList = [],
  projectName = 'Project',
  projectSlug,
  locationName,
  propertyType,
  projectPriceOnRequest = false,
  onSelectFloorPlan,
  onEnquire,
}: ProjectTypologiesSectionProps) {
  const { openConfigurationViewer } = useProjectInteraction();
  const floorPlansRef = useRef<HTMLDivElement | null>(null);

  // Prepare normalized view models strictly derived from canonical DTOs
  const viewModels = useMemo(
    () =>
      prepareProjectConfigurations(
        configurations,
        mediaList,
        undefined,
        projectPriceOnRequest,
        propertyType
      ),
    [configurations, mediaList, projectPriceOnRequest, propertyType]
  );

  // Derive grouped BHK summaries (basis-safe area ranges + PoR-safe price ranges)
  const categorySummaries = useMemo(
    () =>
      deriveTypologyCategorySummaries(viewModels, {
        propertyType,
        projectPriceOnRequest,
      }),
    [viewModels, propertyType, projectPriceOnRequest]
  );

  // Default to the first BHK category so the selected BHK is immediately clear
  const defaultCategoryKey = categorySummaries[0]?.key ?? 'ALL';
  const [selectedCategory, setSelectedCategory] = useState<string>(defaultCategoryKey);

  // Keep selected category valid if project configurations change across client navigation
  useEffect(() => {
    if (selectedCategory === 'ALL') return;
    const exists = categorySummaries.some((s) => s.key === selectedCategory);
    if (!exists) {
      setSelectedCategory(categorySummaries[0]?.key ?? 'ALL');
    }
  }, [categorySummaries, selectedCategory]);

  // Build BHK selection tabs (each category + All option when multiple categories exist)
  const categoryTabs = useMemo<TypologyFilterItem[]>(() => {
    if (categorySummaries.length === 0) return [];
    const tabs: TypologyFilterItem[] = categorySummaries.map((s) => ({
      key: s.key,
      label: s.label,
      count: s.layoutCount,
    }));
    if (categorySummaries.length > 1) {
      tabs.push({
        key: 'ALL',
        label: 'All Configurations',
        count: viewModels.length,
      });
    }
    return tabs;
  }, [categorySummaries, viewModels.length]);

  // Active layouts for the Floor Plans & Pricing carousel
  const activeLayouts = useMemo<ProjectConfigurationViewModel[]>(() => {
    if (selectedCategory === 'ALL') {
      // Preserve BHK order and area-ascending layout progression within each BHK
      return categorySummaries.flatMap((s) => s.layouts);
    }
    const matched = categorySummaries.find((s) => s.key === selectedCategory);
    if (matched) return matched.layouts;
    return sortLayoutsWithinCategory(viewModels);
  }, [categorySummaries, selectedCategory, viewModels]);

  // Floor plan count for the active category (total layouts + actual attached floor plan count)
  const activeFloorPlanImagesCount = useMemo(
    () => activeLayouts.reduce((sum, cfg) => sum + cfg.floorPlanCount, 0),
    [activeLayouts]
  );

  // Check if project has a real walkthrough video (only surface action if actually supported)
  const hasWalkthroughMedia = useMemo(() => {
    return (mediaList || []).some((m) => {
      if (!m?.url) return false;
      const cat = (m.category || '').toUpperCase();
      const type = (m.mediaType || '').toUpperCase();
      return cat === 'WALKTHROUGH' || type === 'VIDEO' || parseVideoUrl(m.url).isValid;
    });
  }, [mediaList]);

  // Clicking a summary card activates the matching BHK tab and smoothly navigates to Floor Plans & Pricing if off-screen
  const handleSelectSummaryCard = (categoryKey: string) => {
    setSelectedCategory(categoryKey);
    if (typeof window !== 'undefined' && floorPlansRef.current) {
      const rect = floorPlansRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 800;
      const isOutOfComfortZone = rect.top < 110 || rect.top > viewportHeight * 0.65;
      if (isOutOfComfortZone) {
        const targetY = Math.max(0, window.scrollY + rect.top - 128);
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      }
    }
  };

  // Wire card floor-plan trigger to canonical viewer
  const handleSelectFloorPlan = (configId: string) => {
    if (onSelectFloorPlan) {
      onSelectFloorPlan(configId);
      return;
    }
    const targetConfig = viewModels.find((c) => c.id === configId);
    if (!targetConfig || !targetConfig.hasFloorPlans || targetConfig.floorPlans.length === 0) {
      return;
    }
    openConfigurationViewer(configId);
  };

  // Fallback if no configurations exist in the project
  if (configurations.length === 0) {
    return (
      <section
        id="configurations"
        aria-labelledby="configurations-heading"
        className="py-8 scroll-mt-20 space-y-6"
      >
        <div className="border-b border-[var(--color-border)]/70 pb-4">
          <h2
            id="configurations-heading"
            className="text-xl sm:text-2xl font-bold font-display text-[#111111] tracking-tight"
          >
            Configurations & Floor Plans
          </h2>
          <p className="text-xs sm:text-sm text-[var(--color-foreground)]/60 font-body mt-1">
            Explore apartment layouts, areas, and pricing available in {projectName}.
          </p>
        </div>
        <div className="p-8 rounded-xl bg-[#FAFAF9] border border-[var(--color-border)] text-center">
          <p className="text-sm text-[var(--color-foreground)]/60 font-body">
            Configuration specifications are currently being updated by the developer desk for {projectName}.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      id="configurations"
      aria-labelledby="configurations-heading"
      className="py-5 sm:py-8 scroll-mt-20 space-y-5 sm:space-y-8 min-w-0 max-w-full"
    >
      {/* =====================================================================
          PART A: CONFIGURATIONS SUMMARY
          ===================================================================== */}
      <div className="space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[#E85D3F] font-display mb-1">
              Configurations Summary
            </p>
            <h2
              id="configurations-heading"
              className="text-xl sm:text-2xl font-bold font-display text-[#111111] tracking-tight"
            >
              Configurations & Floor Plans
            </h2>
            <p className="text-xs sm:text-sm text-[var(--color-foreground)]/60 font-body mt-1">
              Select a configuration below to compare individual floor plans, areas, and pricing.
            </p>
          </div>

          <p className="text-xs text-[var(--color-foreground)]/55 font-body tabular-nums shrink-0">
            {categorySummaries.length}{' '}
            {categorySummaries.length === 1 ? 'Configuration Type' : 'Configuration Types'}
            <span aria-hidden="true"> · </span>
            {viewModels.length} {viewModels.length === 1 ? 'Layout' : 'Layouts'}
          </p>
        </div>

        <ProjectConfigurationSummaryStrip
          summaries={categorySummaries}
          selectedCategoryKey={selectedCategory}
          onSelectCategory={handleSelectSummaryCard}
        />
      </div>

      {/* =====================================================================
          PART B: FLOOR PLANS & PRICING
          ===================================================================== */}
      <div
        id="floor-plans-pricing"
        ref={floorPlansRef}
        className="pt-6 border-t border-[var(--color-border)]/80 space-y-5 scroll-mt-32 min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3
              id="floor-plans-pricing-heading"
              className="text-lg sm:text-xl font-bold font-display text-[#111111] tracking-tight"
            >
              Floor Plans & Pricing
            </h3>
            <p className="text-xs text-[var(--color-foreground)]/60 font-body tabular-nums">
              {activeLayouts.length}{' '}
              {activeLayouts.length === 1 ? 'Layout' : 'Layouts'}
              {activeFloorPlanImagesCount > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  {activeFloorPlanImagesCount}{' '}
                  {activeFloorPlanImagesCount === 1 ? 'Floor Plan' : 'Floor Plans'} available
                </>
              )}
            </p>
          </div>

          {/* Walkthrough shortcut — rendered ONLY when project has verified walkthrough media */}
          {hasWalkthroughMedia && (
            <button
              type="button"
              onClick={() => scrollToProjectSection('walkthrough')}
              className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-2 min-h-[38px] rounded-lg border border-[var(--color-border)] bg-white hover:border-[#E85D3F] hover:text-[#E85D3F] text-[#111111] text-xs font-semibold font-display transition-colors cursor-pointer whitespace-nowrap focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
            >
              <Video className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
              <span>Project Walkthrough</span>
            </button>
          )}
        </div>

        {/* BHK Selection Tabs */}
        <ProjectTypologyFilters
          filters={categoryTabs}
          selectedKey={selectedCategory}
          onSelect={setSelectedCategory}
        />

        {/* Horizontal Floor-Plan Carousel (Desktop arrows + native mobile touch swipe) */}
        <ProjectConfigurationCarousel
          configurations={activeLayouts}
          resetKey={selectedCategory}
          projectName={projectName}
          projectSlug={projectSlug}
          locationName={locationName}
          ariaLabel={`${projectName} floor plans and pricing`}
          onSelectFloorPlan={handleSelectFloorPlan}
          onEnquire={onEnquire}
          onResetFilter={() => setSelectedCategory('ALL')}
        />
      </div>
    </section>
  );
}
