import { propertyDiscoveryService } from '@/src/domain/projects/services/propertyDiscoveryService';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { DiscoveryHeader } from '@/src/components/discovery/DiscoveryHeader';
import { DiscoveryFilterBar } from '@/src/components/discovery/DiscoveryFilterBar';
import { DiscoveryNearbyBanner } from '@/src/components/discovery/DiscoveryNearbyBanner';
import { PropertyCard } from '@/src/components/discovery/PropertyCard';
import { DiscoveryPagination } from '@/src/components/discovery/DiscoveryPagination';
import { DiscoveryEmptyState } from '@/src/components/discovery/DiscoveryEmptyState';
import {
  DiscoveryNavigationProvider,
  DiscoveryResultsFrame,
} from '@/src/components/discovery/DiscoveryNavigationContext';
import { resolveServerDiscoveryProximity } from '@/src/domain/locationIntelligence/services/serverProximityResolver';

import { Metadata } from 'next';
import { buildPageMetadata } from '@/src/domain/seo/metadataBuilder';
import { parseBhkQueryParamStrict } from '@/src/domain/projects/typology';

export const revalidate = 60;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const activeParams = Object.keys(params).filter(
    k => params[k] !== undefined && params[k] !== '' && (k !== 'page' || params[k] !== '1')
  );
  const isCleanPage1 = activeParams.length === 0;

  return buildPageMetadata({
    title: 'Buy Properties in Kolkata – New & Resale',
    description:
      'Explore curated residential flats, resale apartments, and new bookings across Kolkata with transparent pricing intelligence and verified details.',
    canonicalPath: '/buy',
    index: isCleanPage1,
    follow: true,
  });
}

export default async function BuyPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  try {
    await ensureSeedData();
  } catch (seedError) {
    console.warn('BuyPage ensureSeedData warning:', seedError);
  }

  const params = await searchParams;
  const qParam = typeof params.q === 'string' ? params.q : typeof params.query === 'string' ? params.query : undefined;
  const location = typeof params.location === 'string' ? params.location : undefined;
  const rawBedroomCount = typeof params.bedroomCount === 'string' ? params.bedroomCount : undefined;
  const rawBhk = typeof params.bhk === 'string' ? params.bhk : undefined;
  const bhkParam = rawBedroomCount !== undefined && rawBedroomCount.trim() !== '' ? rawBedroomCount : rawBhk;
  const parsedBhk = parseBhkQueryParamStrict(bhkParam);
  const invalidBhkFilter = parsedBhk.status === 'invalid';
  const bedroomCount = parsedBhk.status === 'valid' ? parsedBhk.value : undefined;
  const propertyType = typeof params.typology === 'string' ? params.typology : typeof params.propertyType === 'string' ? params.propertyType : undefined;
  const minPriceParsed = typeof params.minPrice === 'string' ? parseInt(params.minPrice, 10) : NaN;
  const maxPriceParsed = typeof params.maxPrice === 'string' ? parseInt(params.maxPrice, 10) : NaN;
  const minPrice = Number.isFinite(minPriceParsed) ? minPriceParsed : undefined;
  const maxPrice = Number.isFinite(maxPriceParsed) ? maxPriceParsed : undefined;
  const inventoryType = typeof params.inventoryType === 'string' ? params.inventoryType : undefined;
  const sort = typeof params.sort === 'string' ? params.sort : undefined;
  const pageParsed = typeof params.page === 'string' ? parseInt(params.page, 10) : 1;
  const page = Number.isFinite(pageParsed) && pageParsed > 0 ? pageParsed : 1;
  const pageSize = 12;

  const proximity = await resolveServerDiscoveryProximity(params);

  const filters = {
    location: proximity ? undefined : location,
    bedroomCount,
    invalidBhkFilter,
    propertyType,
    minPrice,
    maxPrice,
    inventoryType,
    sort: sort || (proximity ? 'NEAREST' : undefined),
    query: qParam,
    proximityRef: proximity?.proximityRef,
  };

  let dataUnavailable = false;
  let filterOptions: Awaited<ReturnType<typeof propertyDiscoveryService.getFilterOptions>> = {
    locations: [],
  };
  let discoveryResult: Awaited<ReturnType<typeof propertyDiscoveryService.discoverBuy>> = {
    data: [],
    pagination: { page, pageSize, total: 0, totalCount: 0, totalPages: 0 },
    countsByType: { newBooking: 0, resale: 0 },
  };

  try {
    [filterOptions, discoveryResult] = await Promise.all([
      propertyDiscoveryService.getFilterOptions(),
      propertyDiscoveryService.discoverBuy(filters, page, pageSize),
    ]);
  } catch (err) {
    dataUnavailable = true;
    console.warn('BuyPage data unavailable:', err instanceof Error ? err.message : 'Database unavailable');
  }

  const { data: properties, pagination, countsByType } = discoveryResult;

  // Compute full unpaginated breakdown when viewing all inventory
  const breakdown =
    !inventoryType || inventoryType === 'ALL'
      ? {
          newBookingCount: countsByType?.newBooking ?? properties.filter((p) => p.type === 'NEW_BOOKING').length,
          resaleCount: countsByType?.resale ?? properties.filter((p) => p.type === 'RESALE').length,
        }
      : undefined;

  let pageTitle = 'Homes for Sale';
  let pageSubtitle = 'Discover meticulously curated homes, from verified new developer releases to private resale residences.';

  if (inventoryType === 'NEW_BOOKING') {
    pageTitle = 'New Booking Residences';
    pageSubtitle = 'Direct builder releases with verified floor plans, transparent pricing, and RERA compliance.';
  } else if (inventoryType === 'RESALE') {
    pageTitle = 'Verified Resale Homes';
    pageSubtitle = 'Pre-owned homes inspected for legal clarity, authentic pricing, and immediate or near-term possession.';
  }

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#111111]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <DiscoveryNavigationProvider>
          {/* Editorial Header */}
          <DiscoveryHeader
            title={pageTitle}
            subtitle={pageSubtitle}
            totalCount={pagination.totalCount}
            itemTypeLabel="homes"
            breakdown={breakdown}
          />

          {/* Unified Filter Controls */}
          <DiscoveryFilterBar mode="buy" availableLocations={filterOptions.locations} />

          {/* Active Proximity Context Banner */}
          {proximity && (
            <DiscoveryNearbyBanner
              mode="buy"
              meta={proximity.meta}
              totalCount={pagination.totalCount}
            />
          )}

          {/* Results Grid or Empty State */}
          <DiscoveryResultsFrame>
            {properties.length === 0 ? (
              <DiscoveryEmptyState
                title={
                  dataUnavailable
                    ? "Listings temporarily unavailable"
                    : invalidBhkFilter
                    ? "Invalid BHK filter"
                    : "No homes found"
                }
                description={
                  dataUnavailable
                    ? "We are having trouble loading live property listings right now. Please refresh shortly."
                    : parsedBhk.status === 'invalid'
                    ? parsedBhk.error
                    : "No homes matched your current search filters. Try clearing or expanding your budget, location, or bedroom configuration."
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
                {properties.map((item) => (
                  <PropertyCard key={`${item.type}-${item.id}`} item={item} />
                ))}
              </div>
            )}
          </DiscoveryResultsFrame>

          {/* Server-Side Pagination */}
          <DiscoveryPagination
            currentPage={pagination.page}
            totalPages={pagination.totalPages}
            totalCount={pagination.totalCount}
            pageSize={pagination.pageSize}
          />
        </DiscoveryNavigationProvider>
      </div>
    </div>
  );
}
