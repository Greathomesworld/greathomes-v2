import React from 'react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import {
  ResaleDiscoveryCardDto,
  RentDiscoveryCardDto,
  ProjectDiscoveryCardDto,
} from '@/src/domain/projects/dto/discoveryDto';
import type { PlaceCoordinatePrecisionStatus } from '@/src/domain/places/entities';
import { PropertyDetailBreadcrumbs } from './PropertyDetailBreadcrumbs';
import { PropertyDetailGallery } from './PropertyDetailGallery';
import { PropertyDetailHeader } from './PropertyDetailHeader';
import { PropertyQuickHighlights } from './PropertyQuickHighlights';
import { PropertyDetailTabs } from './PropertyDetailTabs';
import { PropertyOverviewSection } from './PropertyOverviewSection';
import { PropertyRentalTermsCard } from './PropertyRentalTermsCard';
import { PropertySpecificationsSection } from './PropertySpecificationsSection';
import { PropertyFurnishingInventorySection } from './PropertyFurnishingInventorySection';
import { PropertyAmenitiesSection } from './PropertyAmenitiesSection';
import { PropertyLocationSection } from './PropertyLocationSection';
import { PropertyProjectSection } from './PropertyProjectSection';
import { PropertyVerificationSection } from './PropertyVerificationSection';
import { PropertyEnquirySidebar } from './PropertyEnquirySidebar';
import { PropertyMobileStickyBar } from './PropertyMobileStickyBar';
import { PropertySimilarSection } from './PropertySimilarSection';

interface PropertyDetailLayoutProps {
  listing: PropertyDetailViewModel;
  discovery: {
    similarResale: ResaleDiscoveryCardDto[];
    similarRental: RentDiscoveryCardDto[];
    relatedProjects: ProjectDiscoveryCardDto[];
    locationInfo: {
      id: string;
      name: string;
      slug: string;
      shortDescription: string | null;
      description: string | null;
      latitude?: number | null;
      longitude?: number | null;
      projectCoordinates?: {
        latitude: number;
        longitude: number;
        isExactProjectLocation: boolean;
      } | null;
      nearbyPlaces?: Array<{
        id: string;
        name: string;
        category: string;
        categoryDisplay: string;
        latitude: number;
        longitude: number;
        formattedDistance: string;
        locality?: string;
        coordinatePrecisionStatus?: PlaceCoordinatePrecisionStatus;
        isExactEntranceToEntrance?: boolean;
        distanceMetric?: 'ROAD_ROUTE' | 'GEODESIC_STRAIGHT_LINE' | 'UNAVAILABLE';
        isRoadRouteAvailable?: boolean;
        formattedRouteDistance?: string | null;
        formattedDuration?: string | null;
        formattedGeodesicDistance?: string | null;
        attribution?: string | null;
        disclosureMessage?: string | null;
      }>;
      nearbyDisclosure?: string | null;
    } | null;
  };
}

/**
 * PropertyDetailLayout
 *
 * Canonical Phase 4A.2 section hierarchy for Resale (/buy/[slug]) & Rental (/rent/[slug]):
 *
 * Resale:
 *   A. Hero & Property Overview (Gallery, Header, Compact Quick-Spec Strip)
 *   B. About This Home
 *   C. Property Specifications
 *   D. Furnishing Inventory (only when recorded)
 *   E. Amenities (only when linked)
 *   F. Location & Connectivity
 *   G. Parent Project (only when linked)
 *   H. Verification & Trust (single consolidated section)
 *   I. Discovery (Similar Resale Properties + Other Projects in This Location)
 *
 * Rental:
 *   A. Hero & Property Overview
 *   B. About This Home
 *   C. Rental Terms & Financial Breakdown
 *   D. Property Specifications
 *   E. Furnishing Inventory (only when recorded)
 *   F. Amenities (only when linked)
 *   G. Location & Connectivity
 *   H. Parent Project (only when linked)
 *   I. Verification & Trust (single consolidated section)
 *   J. Discovery (Similar Rental Properties + Other Projects in This Location)
 */
export function PropertyDetailLayout({
  listing,
  discovery,
}: PropertyDetailLayoutProps) {
  const hasFurnishings =
    (Array.isArray(listing.furnishings) && listing.furnishings.length > 0) ||
    (Array.isArray(listing.groupedFurnishings) && listing.groupedFurnishings.length > 0);
  const hasAmenities =
    (Array.isArray(listing.projectAmenities) && listing.projectAmenities.length > 0) ||
    (Array.isArray(listing.amenities) && listing.amenities.length > 0);
  const hasProject = Boolean(listing.project);
  const hasSimilar =
    listing.mode === 'RESALE'
      ? discovery.similarResale.length > 0 || discovery.relatedProjects.length > 0
      : discovery.similarRental.length > 0 || discovery.relatedProjects.length > 0;

  return (
    <main className="min-h-screen overflow-x-clip bg-[#FAFAF8] text-[#111111] pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] lg:pb-16">
      {/* Top Breadcrumb & Save / Share Row */}
      <PropertyDetailBreadcrumbs listing={listing} />

      {/* Primary 12-Column Desktop + Single-Column Mobile Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-7 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left 8 Columns: Canonical Content Hierarchy */}
          <div className="lg:col-span-8 space-y-5 sm:space-y-6 min-w-0">
            {/* A. Hero & Property Overview */}
            <div className="space-y-4">
              <PropertyDetailGallery
                media={listing.media}
                title={listing.title}
                mode={listing.mode}
                isVerified={listing.isVerified}
                listingPartyLabel={listing.listingPartyLabel}
                projectName={listing.project?.name}
                locationDisplay={listing.locationDisplay}
              />

              <PropertyDetailHeader listing={listing} />

              <PropertyQuickHighlights listing={listing} />
            </div>

            {/* Sticky Section Navigation Tabs */}
            <PropertyDetailTabs
              mode={listing.mode}
              hasFurnishings={hasFurnishings}
              hasAmenities={hasAmenities}
              hasProject={hasProject}
              hasSimilar={hasSimilar}
            />

            {/* B. About This Home */}
            <PropertyOverviewSection listing={listing} />

            {/* C (Rental Only). Rental Terms & Financial Breakdown */}
            {listing.mode === 'RENTAL' && (
              <PropertyRentalTermsCard listing={listing} />
            )}

            {/* C (Resale) / D (Rental). Property Specifications */}
            <PropertySpecificationsSection listing={listing} />

            {/* D (Resale) / E (Rental). What's Included in This Home (hidden when empty) */}
            {hasFurnishings && (
              <PropertyFurnishingInventorySection
                furnishings={listing.furnishings}
                groupedFurnishings={listing.groupedFurnishings}
                totalCount={listing.furnishings.length}
                mode={listing.mode}
              />
            )}

            {/* E (Resale) / F (Rental). Project & Property Amenities (hidden when empty) */}
            {hasAmenities && (
              <PropertyAmenitiesSection
                amenities={listing.amenities}
                projectAmenities={listing.projectAmenities}
                mode={listing.mode}
                projectName={listing.project?.name}
              />
            )}

            {/* F (Resale) / G (Rental). Location & Connectivity */}
            <PropertyLocationSection
              listing={listing}
              locationInfo={discovery.locationInfo}
            />

            {/* G (Resale) / H (Rental). Parent Project (linked listings only) */}
            {listing.project && (
              <PropertyProjectSection project={listing.project} />
            )}

            {/* H (Resale) / I (Rental). Consolidated Verification & Trust */}
            <PropertyVerificationSection listing={listing} />
          </div>

          {/* Right 4 Columns: Concise Sticky Desktop Assistance Sidebar */}
          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-24">
            <PropertyEnquirySidebar listing={listing} />
          </aside>
        </div>

        {/* I (Resale) / J (Rental). Distinct Discovery Sections */}
        <PropertySimilarSection
          listing={listing}
          similarResale={discovery.similarResale}
          similarRental={discovery.similarRental}
          relatedProjects={discovery.relatedProjects}
        />
      </div>

      {/* Mobile & Tablet Sticky Bottom Conversion Bar */}
      <PropertyMobileStickyBar listing={listing} />
    </main>
  );
}
