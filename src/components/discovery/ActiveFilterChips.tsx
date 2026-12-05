'use client';

import { usePathname } from 'next/navigation';
import { X, RotateCcw } from 'lucide-react';
import { formatIndianPrice, formatFurnishing, formatPropertyType } from './formatters';
import { useDiscoveryNavigation } from './DiscoveryNavigationContext';

interface ActiveFilterChipsProps {
  mode: 'buy' | 'rent' | 'projects';
  locations?: { id: string; name: string; slug: string }[];
}

export function ActiveFilterChips({ mode, locations = [] }: ActiveFilterChipsProps) {
  const pathname = usePathname();
  const {
    activeSearch,
    activeSearchParams,
    showDelayedPending,
    pendingSource,
    navigate,
  } = useDiscoveryNavigation();

  const query = activeSearchParams.get('q') || activeSearchParams.get('query');
  const location = activeSearchParams.get('location');
  const nearMeRaw = (activeSearchParams.get('nearMe') || '').toLowerCase();
  const isNearMe = nearMeRaw === 'true' || nearMeRaw === '1' || nearMeRaw === 'gps' || nearMeRaw === 'approx';
  const radiusKm = activeSearchParams.get('radiusKm');
  const bedroomCount = activeSearchParams.get('bedroomCount') || activeSearchParams.get('bhk');
  const propertyType = activeSearchParams.get('propertyType') || activeSearchParams.get('typology');
  const minPrice = activeSearchParams.get('minPrice');
  const maxPrice = activeSearchParams.get('maxPrice');
  const inventoryType = activeSearchParams.get('inventoryType');
  const furnishing = activeSearchParams.get('furnishing');
  const stage = activeSearchParams.get('stage') || activeSearchParams.get('status');

  // Find location name if slug matches
  let locationLabel = location;
  if (location) {
    const matched = locations.find(l => l.slug.toLowerCase() === location.toLowerCase());
    if (matched) locationLabel = matched.name;
  }

  // Determine stage label
  const stageLabelMap: Record<string, string> = {
    UPCOMING: 'Upcoming',
    NEW_LAUNCH: 'New Launch',
    UNDER_CONSTRUCTION: 'Under Construction',
    READY_TO_MOVE: 'Ready to Move',
    COMPLETED: 'Completed',
    SOLD_OUT: 'Sold Out',
  };
  const stageLabel = stage ? (stageLabelMap[stage.toUpperCase()] || stage.replace(/_/g, ' ')) : null;

  // Determine budget label
  let budgetLabel: string | null = null;
  const isMonthly = mode === 'rent';
  if (minPrice && maxPrice) {
    budgetLabel = `${formatIndianPrice(parseInt(minPrice), isMonthly)} – ${formatIndianPrice(parseInt(maxPrice), isMonthly)}`;
  } else if (minPrice) {
    budgetLabel = `Above ${formatIndianPrice(parseInt(minPrice), isMonthly)}`;
  } else if (maxPrice) {
    budgetLabel = `Up to ${formatIndianPrice(parseInt(maxPrice), isMonthly)}`;
  }

  // Collect chips
  const chips: { key: string; label: string; removeKeys: string[] }[] = [];

  if (query && query.trim()) {
    chips.push({
      key: 'query',
      label: `Search: "${query.trim()}"`,
      removeKeys: ['q', 'query'],
    });
  }

  if (stage && stageLabel) {
    chips.push({
      key: 'stage',
      label: `Stage: ${stageLabel}`,
      removeKeys: ['stage', 'status'],
    });
  }

  if (isNearMe) {
    const nearLabel = nearMeRaw === 'approx'
      ? `Near approximate location${radiusKm ? ` (${radiusKm} km)` : ''}`
      : `Near your current location${radiusKm ? ` (${radiusKm} km)` : ''}`;
    chips.push({
      key: 'nearMe',
      label: nearLabel,
      removeKeys: ['nearMe', 'radiusKm'],
    });
  } else if (location && locationLabel) {
    chips.push({
      key: 'location',
      label: locationLabel,
      removeKeys: ['location'],
    });
  }

  if (bedroomCount) {
    chips.push({
      key: 'bhk',
      label: `${bedroomCount} BHK`,
      removeKeys: ['bedroomCount', 'bhk'],
    });
  }

  if (propertyType) {
    chips.push({
      key: 'propertyType',
      label: formatPropertyType(propertyType),
      removeKeys: ['propertyType', 'typology'],
    });
  }

  if (budgetLabel) {
    chips.push({
      key: 'budget',
      label: budgetLabel,
      removeKeys: ['minPrice', 'maxPrice'],
    });
  }

  if (inventoryType && inventoryType !== 'ALL') {
    chips.push({
      key: 'inventoryType',
      label: inventoryType === 'NEW_BOOKING' ? 'New Booking' : 'Resale',
      removeKeys: ['inventoryType'],
    });
  }

  if (furnishing && furnishing !== 'ALL') {
    chips.push({
      key: 'furnishing',
      label: formatFurnishing(furnishing),
      removeKeys: ['furnishing'],
    });
  }

  if (chips.length === 0) {
    return null;
  }

  const removeFilter = (keysToRemove: string[]) => {
    const params = new URLSearchParams(activeSearch);
    keysToRemove.forEach(k => params.delete(k));
    if (keysToRemove.includes('nearMe') && (params.get('sort') || '').toUpperCase() === 'NEAREST') {
      params.delete('sort');
    }
    params.delete('page'); // Reset to first page
    const qs = params.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname, {
      source: 'filter',
      scroll: false,
    });
  };

  const clearAllFilters = () => {
    const params = new URLSearchParams();
    const sort = activeSearchParams.get('sort');
    if (sort && sort.toUpperCase() !== 'NEAREST') params.set('sort', sort); // preserve non-proximity sort
    const qs = params.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname, {
      source: 'filter',
      scroll: false,
    });
  };

  const isFiltering = showDelayedPending && pendingSource === 'filter';

  return (
    <div
      className={`flex flex-wrap items-center gap-2 pt-3 pb-1 transition-opacity duration-200 ${
        isFiltering ? 'opacity-75' : 'opacity-100'
      }`}
      aria-label="Active filters"
    >
      <span className="text-xs text-neutral-500 font-medium mr-1">Active:</span>

      {chips.map(chip => (
        <button
          key={chip.key}
          type="button"
          onClick={() => removeFilter(chip.removeKeys)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white text-[#111111] border border-[rgba(17,17,17,0.15)] hover:border-[#E85D3F] hover:text-[#E85D3F] transition-all shadow-2xs group cursor-pointer"
          title={`Remove filter: ${chip.label}`}
        >
          <span>{chip.label}</span>
          <X className="w-3 h-3 text-neutral-400 group-hover:text-[#E85D3F] transition-colors" />
        </button>
      ))}

      <button
        type="button"
        onClick={clearAllFilters}
        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:text-[#E85D3F] hover:underline transition-colors ml-1 cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" />
        <span>Clear all</span>
      </button>
    </div>
  );
}
