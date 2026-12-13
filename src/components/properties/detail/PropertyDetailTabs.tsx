'use client';

import React, { useState, useEffect } from 'react';

export interface PropertySectionTab {
  id: string;
  label: string;
}

interface PropertyDetailTabsProps {
  mode?: 'RESALE' | 'RENTAL';
  hasFurnishings?: boolean;
  hasAmenities?: boolean;
  hasProject: boolean;
  hasSimilar: boolean;
}

export function PropertyDetailTabs({
  mode = 'RESALE',
  hasFurnishings = false,
  hasAmenities = true,
  hasProject,
  hasSimilar,
}: PropertyDetailTabsProps) {
  const tabs = React.useMemo<PropertySectionTab[]>(
    () => [
      { id: 'overview', label: 'Overview' },
      ...(mode === 'RENTAL' ? [{ id: 'rental-terms', label: 'Rental Terms' }] : []),
      { id: 'specifications', label: 'Specifications' },
      ...(hasFurnishings ? [{ id: 'furnishings', label: 'Furnishings' }] : []),
      ...(hasAmenities ? [{ id: 'amenities', label: 'Amenities' }] : []),
      { id: 'location', label: 'Location & Connectivity' },
      ...(hasProject ? [{ id: 'project', label: 'Parent Project' }] : []),
      { id: 'verification', label: 'Verification' },
      ...(hasSimilar ? [{ id: 'similar-properties', label: 'Similar Properties' }] : []),
    ],
    [mode, hasFurnishings, hasAmenities, hasProject, hasSimilar]
  );

  const [activeTab, setActiveTab] = useState<string>('overview');

  useEffect(() => {
    const handleScroll = () => {
      const scrollPosition = window.scrollY + 180;
      let currentId = 'overview';

      for (const tab of tabs) {
        const el = document.getElementById(tab.id);
        if (el && el.offsetTop <= scrollPosition) {
          currentId = tab.id;
        }
      }
      setActiveTab(currentId);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [tabs]);

  const scrollToSection = (id: string) => {
    setActiveTab(id);
    const el = document.getElementById(id);
    if (!el) return;
    const offset = 120;
    const elementPosition = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({
      top: elementPosition - offset,
      behavior: 'smooth',
    });
  };

  return (
    <div className="sticky top-14 sm:top-[68px] z-30 bg-[#FAFAF8]/95 backdrop-blur-md border-b border-[#E6E2DC] -mx-4 px-4 sm:mx-0 sm:px-0">
      <nav
        aria-label="Property sections"
        className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => scrollToSection(tab.id)}
              className={`min-h-[44px] py-2.5 text-xs sm:text-sm font-display font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? 'border-[#E85D3F] text-[#E85D3F]'
                  : 'border-transparent text-[#111111]/65 hover:text-[#111111]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
