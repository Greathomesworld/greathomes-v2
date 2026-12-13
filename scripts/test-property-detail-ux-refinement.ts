/**
 * Great Homes V2 — Public Property Detail UX Refinement Verification Suite
 *
 * Covers Buy (/buy/[slug]) & Rent (/rent/[slug]) UX refinements:
 * - Phase 1: Customer-Friendly Key Highlights (PropertyQuickHighlights + PropertyOverviewSection)
 * - Phase 2: Collapsible Map & Nearby POIs (PropertyLocationSection)
 * - Phase 3: Improved Property Photo Gallery (PropertyDetailGallery)
 *
 * Runs strictly in-memory (NO Postgres / Neon / database writes).
 * Run with:
 *   NODE_ENV=test USE_POSTGRES=false PERSISTENCE_PROVIDER=memory npx tsx scripts/test-property-detail-ux-refinement.ts
 */

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.USE_POSTGRES = 'false';
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.DATABASE_URL;

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  toResaleListingDetailViewModel,
  toRentalListingDetailViewModel,
} from '../src/domain/projects/viewModels/listingDetailViewModel';
import type { PublicResaleListingDto } from '../src/domain/projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../src/domain/projects/dto/rentalDto';
import { CustomerAuthProvider } from '../src/components/customer/CustomerAuthContext';
import { EnquiryProvider } from '../src/components/enquiry/EnquiryContext';
import { PropertyQuickHighlights } from '../src/components/properties/detail/PropertyQuickHighlights';
import { PropertyOverviewSection } from '../src/components/properties/detail/PropertyOverviewSection';
import {
  PropertyLocationSection,
  type PropertyNearbyPlaceItem,
} from '../src/components/properties/detail/PropertyLocationSection';
import { PropertyDetailGallery } from '../src/components/properties/detail/PropertyDetailGallery';
import { PropertyDetailLayout } from '../src/components/properties/detail/PropertyDetailLayout';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.message || err}`);
    if (err?.stack) {
      const lines = String(err.stack).split('\n').slice(1, 4);
      for (const l of lines) console.error(`        ${l.trim()}`);
    }
    failed++;
  }
}

function renderWithProviders(element: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(
      CustomerAuthProvider,
      null,
      React.createElement(EnquiryProvider, null, element)
    )
  );
}

function makeResaleDto(overrides: Partial<PublicResaleListingDto> = {}): PublicResaleListingDto {
  return {
    id: 'resale_ux_1',
    slug: '3-bhk-corner-residence-new-town',
    projectId: 'proj_ux_1',
    project: {
      id: 'proj_ux_1',
      name: 'Merlin Rise',
      slug: 'merlin-rise',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      developerName: 'Merlin Group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Established gated enclave in New Town Action Area III.',
      reraVerified: true,
      amenities: [],
    },
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    customProjectName: null,
    customLocality: null,
    headline: 'Sunlit 3 BHK Corner Residence in Merlin Rise',
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    projectConfigurationId: null,
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1180,
    builtUpArea: 1450,
    superBuiltUpArea: null,
    plotArea: null,
    askingPrice: 12500000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    floorCategory: 'MID_FLOOR',
    possession: 'READY_TO_MOVE',
    possessionDate: null,
    bathroomCount: 3,
    balconyCount: 2,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 0,
    totalFloors: 14,
    isCornerPlot: true,
    description: 'Corner residence overlooking landscaped greens with modular kitchen and split ACs.',
    listingParty: { type: 'OWNER', label: 'Verified Owner' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-03-10T00:00:00.000Z',
    amenities: [],
    media: [
      {
        id: 'm1',
        category: 'EXTERIOR',
        url: '/images/resale-1.jpg',
        altText: 'Building facade',
        caption: 'Main elevation',
        sortOrder: 1,
        isFeatured: true,
      },
      {
        id: 'm2',
        category: 'INTERIOR',
        url: '/images/resale-2.jpg',
        altText: 'Living room',
        caption: 'Sunlit living room',
        sortOrder: 2,
        isFeatured: false,
      },
      {
        id: 'm3',
        category: 'INTERIOR',
        url: '/images/resale-3.jpg',
        altText: 'Master bedroom',
        caption: null,
        sortOrder: 3,
        isFeatured: false,
      },
      {
        id: 'm4',
        category: 'INTERIOR',
        url: '/images/resale-4.jpg',
        altText: 'Kitchen',
        caption: null,
        sortOrder: 4,
        isFeatured: false,
      },
      {
        id: 'm5',
        category: 'INTERIOR',
        url: '/images/resale-5.jpg',
        altText: 'Balcony view',
        caption: null,
        sortOrder: 5,
        isFeatured: false,
      },
    ],
    furnishings: [
      {
        id: 'rf1',
        furnishingItemId: 'fi1',
        name: 'Split AC',
        slug: 'split-ac',
        category: 'APPLIANCES',
        icon: 'wind',
        quantity: 3,
        unit: 'UNIT',
        brand: 'Daikin',
        condition: 'NEW',
        specification: '1.5 Ton',
        sortOrder: 1,
      },
    ],
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    ...overrides,
  };
}

function makeRentalDto(overrides: Partial<PublicRentalListingDto> = {}): PublicRentalListingDto {
  return {
    id: 'rent_ux_1',
    slug: '2-bhk-garden-home-new-town',
    projectId: 'proj_ux_2',
    project: {
      id: 'proj_ux_2',
      name: 'Loharuka Urban Vista',
      slug: 'loharuka-urban-vista',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      developerName: 'Loharuka Group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Well-connected residential community.',
      reraVerified: true,
      amenities: [],
    },
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    customProjectName: null,
    customLocality: null,
    headline: '2 BHK Unfurnished Home in Loharuka Urban Vista',
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    projectConfigurationId: null,
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: null,
    builtUpArea: 1060,
    superBuiltUpArea: null,
    plotArea: null,
    monthlyRent: 24000,
    maintenance: 0,
    securityDeposit: 0,
    furnishing: 'UNFURNISHED',
    facing: 'NORTH',
    floorCategory: 'LOW_FLOOR',
    possession: 'AVAILABLE_NOW',
    availabilityDate: null,
    leaseDuration: '11 Months',
    noticePeriod: '1 Month',
    bathroomCount: 2,
    balconyCount: 1,
    coveredParking: 0,
    openParking: 1,
    propertyAgeYears: 3,
    totalFloors: 10,
    isCornerPlot: false,
    description: null,
    listingParty: { type: 'OWNER', label: 'Verified Landlord' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-03-12T00:00:00.000Z',
    amenities: [],
    media: [],
    furnishings: [],
    createdAt: '2026-03-02T00:00:00.000Z',
    updatedAt: '2026-03-12T00:00:00.000Z',
    ...overrides,
  };
}

const samplePois: PropertyNearbyPlaceItem[] = [
  {
    id: 'poi_edu_1',
    name: 'Delhi Public School New Town',
    category: 'EDUCATION',
    categoryDisplay: 'Schools & Universities',
    latitude: 22.583,
    longitude: 88.472,
    formattedDistance: '1.4 km',
    locality: 'Action Area I',
    coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
    isRoadRouteAvailable: true,
    formattedRouteDistance: '1.8 km',
    formattedDuration: '6 mins',
    attribution: 'Road routing via OpenRouteService',
  },
  {
    id: 'poi_hosp_1',
    name: 'Tata Medical Center',
    category: 'HEALTHCARE',
    categoryDisplay: 'Hospitals & Medical Care',
    latitude: 22.578,
    longitude: 88.479,
    formattedDistance: '1.9 km',
    locality: 'Major Arterial Rd',
    coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
    isRoadRouteAvailable: false,
    formattedRouteDistance: null,
    formattedDuration: null,
  },
  {
    id: 'poi_shop_1',
    name: 'Axis Mall',
    category: 'RETAIL',
    categoryDisplay: 'Shopping & Retail Malls',
    latitude: 22.579,
    longitude: 88.46,
    formattedDistance: '2.1 km',
    coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
  },
  {
    id: 'poi_transit_1',
    name: 'Nazrul Tirtha Metro Station',
    category: 'METRO',
    categoryDisplay: 'Metro Stations',
    latitude: 22.585,
    longitude: 88.464,
    formattedDistance: '0.9 km',
    coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
    isRoadRouteAvailable: true,
    formattedRouteDistance: '1.1 km',
    formattedDuration: '4 mins',
  },
  {
    id: 'poi_biz_1',
    name: 'Unitech Infospace',
    category: 'COMMERCIAL',
    categoryDisplay: 'Business Hubs & IT Parks',
    latitude: 22.574,
    longitude: 88.491,
    formattedDistance: '2.8 km',
    coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
  },
  {
    id: 'poi_rec_1',
    name: 'Eco Park',
    category: 'RECREATION',
    categoryDisplay: 'Parks & Recreation',
    latitude: 22.605,
    longitude: 88.467,
    formattedDistance: '3.2 km',
    coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
  },
];

async function main() {
  console.log('\n=== PUBLIC PROPERTY DETAIL UX REFINEMENT VERIFICATION ===\n');

  // Phase 1A: Customer-friendly Quick Highlights (Resale & Rental)
  await runTest('UX-1A: PropertyQuickHighlights uses natural customer-friendly wording without technical labels', () => {
    const resaleVm = toResaleListingDetailViewModel(makeResaleDto());
    const resaleHtml = renderWithProviders(
      React.createElement(PropertyQuickHighlights, { listing: resaleVm })
    );

    assert.ok(resaleHtml.includes('Home Layout'), 'Uses plain-English Home Layout label');
    assert.ok(resaleHtml.includes('3 BHK'), 'Retains exact configuration');
    assert.ok(resaleHtml.includes('Carpet Area'), 'Preserves accurate area basis');
    assert.ok(resaleHtml.includes('1,180 sq.ft.'), 'Retains exact numeric carpet area');
    assert.ok(resaleHtml.includes('Usable indoor space'), 'Explains Carpet Area clearly');
    assert.ok(resaleHtml.includes('Floor Level'), 'Uses clear Floor Level label');
    assert.ok(resaleHtml.includes('Located on a middle floor'), 'Uses plain-English Mid Floor description');
    assert.ok(resaleHtml.includes('1 item included'), 'Reflects true item count naturally');
    assert.equal(resaleHtml.includes('Configuration'), false, 'No technical Configuration label');
    assert.equal(resaleHtml.includes('Building level band'), false, 'No internal band jargon');
    assert.equal(resaleHtml.includes('items listed'), false, 'No database-style listed phrasing');
    assert.equal(resaleHtml.includes('Facing'), false, 'Does not duplicate Facing');
    assert.equal(resaleHtml.includes('Possession'), false, 'Does not duplicate Possession');

    const rentalVm = toRentalListingDetailViewModel(makeRentalDto());
    const rentalHtml = renderWithProviders(
      React.createElement(PropertyQuickHighlights, { listing: rentalVm })
    );
    assert.ok(rentalHtml.includes('Built-up Area'), 'Preserves Built-up Area basis');
    assert.ok(rentalHtml.includes('Indoor space + walls'), 'Explains Built-up Area clearly');
    assert.ok(rentalHtml.includes('Located on a lower floor'), 'Explains Low Floor naturally');
    assert.ok(rentalHtml.includes('Ready for your own furniture'), 'Unfurnished helper reads naturally');
    assert.equal(rentalHtml.includes('items included'), false, 'Empty furnishings never fabricate items');

    const semiRentalVm = toRentalListingDetailViewModel(
      makeRentalDto({ furnishing: 'SEMI_FURNISHED', furnishings: [] })
    );
    const semiHtml = renderWithProviders(
      React.createElement(PropertyQuickHighlights, { listing: semiRentalVm })
    );
    assert.ok(semiHtml.includes('Ready with essential furnishings'));
  });

  // Phase 1B: Customer-friendly Key Highlights in PropertyOverviewSection
  await runTest('UX-1B: PropertyOverviewSection rewrites Key Highlights cleanly without internal or legalistic terms', () => {
    const resaleVm = toResaleListingDetailViewModel(makeResaleDto());
    const resaleHtml = renderWithProviders(
      React.createElement(PropertyOverviewSection, { listing: resaleVm })
    );
    assert.ok(resaleHtml.includes('Corner plot open on two sides'));
    assert.ok(resaleHtml.includes('Brand-new home (0 years old)'));
    assert.ok(resaleHtml.includes('1 covered parking space'));
    assert.ok(resaleHtml.includes('1 appliance or fixture included'));
    assert.ok(resaleHtml.includes('Located in a RERA-registered project'));

    for (const internalPhrase of ['Recorded', 'Itemised', 'Statutory', 'enclave']) {
      assert.equal(
        resaleHtml.includes(internalPhrase),
        false,
        `Key Highlights must avoid internal/legalistic phrase: ${internalPhrase}`
      );
    }

    const rentalVm = toRentalListingDetailViewModel(makeRentalDto());
    const rentalHtml = renderWithProviders(
      React.createElement(PropertyOverviewSection, { listing: rentalVm })
    );
    assert.ok(rentalHtml.includes('Zero security deposit (₹0)'), 'Honest zero deposit highlight for ₹0 rental');
    assert.equal(rentalHtml.toLowerCase().includes('refundable'), false, 'Never implies refundable without data');
    assert.equal(rentalHtml.includes('recorded for'), false, 'No recorded phrasing in deposit highlight');
    assert.ok(rentalHtml.includes('No property description has been provided'));
  });

  // Phase 2A: Map ALWAYS visible by default; Nearby Connectivity independently collapsible
  await runTest('UX-2A: PropertyLocationSection renders map visible by default while Nearby Connectivity starts collapsed independently', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const locationInfo = {
      id: 'loc_nt',
      name: 'New Town',
      slug: 'new-town',
      shortDescription: 'Planned residential and IT corridor in East Kolkata.',
      description: null,
      latitude: 22.58,
      longitude: 88.47,
      projectCoordinates: {
        latitude: 22.582,
        longitude: 88.471,
        isExactProjectLocation: true,
      },
      nearbyPlaces: samplePois,
      nearbyDisclosure: 'Distances measured from the project complex.',
    };

    const defaultHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, {
        listing: vm,
        defaultNearbyExpanded: false,
        locationInfo,
      })
    );
    assert.ok(defaultHtml.includes('New Town, Kolkata'), 'Locality heading visible');
    assert.ok(defaultHtml.includes('Explore New Town'), 'Locality explore CTA visible');
    assert.ok(defaultHtml.includes('Project complex location verified'), 'Accuracy disclosure visible');
    assert.ok(defaultHtml.includes('data-map-container="true"'), 'Map MUST be visible by default even when Nearby Connectivity is collapsed');
    assert.ok(defaultHtml.includes('Nearby Connectivity'), 'Nearby Connectivity heading visible below map');
    assert.ok(defaultHtml.includes('Show Nearby Places'), 'Independent Expand button visible next to Nearby Connectivity');
    assert.ok(defaultHtml.includes('aria-expanded="false"'), 'Nearby Connectivity starts collapsed by default');
    assert.ok(defaultHtml.includes('6 nearby places'), 'Collapsed Nearby Connectivity summarizes place count');
    assert.ok(defaultHtml.includes('hidden=""') || defaultHtml.includes(' hidden'), 'Nearby places panel starts hidden');

    const expandedHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, {
        listing: vm,
        defaultNearbyExpanded: true,
        locationInfo,
      })
    );
    assert.ok(expandedHtml.includes('data-map-container="true"'), 'Map remains visible when Nearby Connectivity expands');
    assert.ok(expandedHtml.includes('aria-expanded="true"'), 'Nearby Connectivity ARIA state updates to expanded');
    assert.ok(expandedHtml.includes('Hide Nearby Places'), 'Collapse label shown when Nearby Connectivity is expanded');
  });

  // Phase 2B: POI Grouping & Verified Distances/Travel Times
  await runTest('UX-2B: POIs group into 6 customer categories and show travel times strictly when road route is verified', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const expandedHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, {
        listing: vm,
        defaultNearbyExpanded: true,
        locationInfo: {
          id: 'loc_nt',
          name: 'New Town',
          slug: 'new-town',
          shortDescription: null,
          description: null,
          latitude: 22.58,
          longitude: 88.47,
          projectCoordinates: null,
          nearbyPlaces: samplePois,
          nearbyDisclosure: 'Straight-line and verified road distances from locality centroid.',
        },
      })
    );

    for (const label of [
      'Schools',
      'Hospitals',
      'Shopping &amp; Retail',
      'Public Transport',
      'Business Hubs',
      'Recreation',
    ]) {
      assert.ok(expandedHtml.includes(label), `Missing expected POI category group: ${label}`);
    }

    assert.ok(expandedHtml.includes('Approximate locality map only (New Town)'), 'Approximate disclosure preserved');
    assert.ok(expandedHtml.includes('data-map-container="true"'), 'Map visible alongside expanded POIs');

    // Verified road route distance & duration appear for DPS New Town and Metro
    assert.ok(expandedHtml.includes('1.8 km'), 'Road distance renders when verified');
    assert.ok(expandedHtml.includes('6 mins'), 'Duration renders when road route is verified');
    assert.ok(expandedHtml.includes('1.1 km'), 'Metro road distance renders when verified');
    assert.ok(expandedHtml.includes('4 mins'), 'Metro duration renders when road route is verified');
    assert.ok(expandedHtml.includes('Road routing via OpenRouteService'), 'Attribution preserved');

    // Precision governance attributes remain intact
    assert.ok(expandedHtml.includes('data-coordinate-precision="VERIFIED_ENTRANCE"'));
    assert.ok(expandedHtml.includes('data-coordinate-precision="VERIFIED_FACILITY_OR_CAMPUS_REFERENCE"'));
    assert.ok(expandedHtml.includes('data-coordinate-precision="UNVERIFIED_LEGACY_COORDINATE"'));
    assert.ok(expandedHtml.includes('Approximate Reference'));
    assert.ok(expandedHtml.includes('Facility Reference'));

    // Empty category omission check when only Schools exist
    const schoolsOnlyHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, {
        listing: vm,
        defaultNearbyExpanded: true,
        locationInfo: {
          id: 'loc_nt',
          name: 'New Town',
          slug: 'new-town',
          shortDescription: null,
          description: null,
          latitude: 22.58,
          longitude: 88.47,
          projectCoordinates: null,
          nearbyPlaces: [
            {
              ...samplePois[0],
              isRoadRouteAvailable: false,
              formattedRouteDistance: null,
              formattedDuration: null,
            },
          ],
          nearbyDisclosure: null,
        },
      })
    );
    assert.ok(schoolsOnlyHtml.includes('Schools'));
    assert.ok(schoolsOnlyHtml.includes('1.4 km'));
    assert.equal(schoolsOnlyHtml.includes('6 mins'), false, 'Never displays travel time without verified road route');
    assert.equal(schoolsOnlyHtml.includes('Business Hubs'), false, 'Omits empty Business Hubs group');
    assert.equal(schoolsOnlyHtml.includes('Hospitals'), false, 'Omits empty Hospitals group');
  });

  // Phase 3: Improved Property Photo Gallery
  await runTest('UX-3: Gallery renders accessible desktop/mobile controls, swipe regions, lightbox safeguards, and empty fallback', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const galleryHtml = renderToStaticMarkup(
      React.createElement(PropertyDetailGallery, {
        media: vm.media,
        title: vm.title,
        mode: 'RESALE',
        isVerified: true,
        projectName: vm.project?.name,
        locationDisplay: vm.locationDisplay,
      })
    );

    assert.ok(galleryHtml.includes('aria-label="Previous property photo"'));
    assert.ok(galleryHtml.includes('aria-label="Next property photo"'));
    assert.ok(galleryHtml.includes('aria-label="Open fullscreen gallery"'));
    assert.ok(galleryHtml.includes('1 / 5') && galleryHtml.includes('Photos'));
    assert.ok(galleryHtml.includes('View all 5'), 'Desktop & mobile show clear view-all gallery affordance');
    assert.ok(galleryHtml.includes('All 5'), 'Mobile scrollable strip provides View All trigger');
    assert.ok(galleryHtml.includes('touch-pan-y'), 'Mobile gallery guards vertical scroll during horizontal swipe');
    assert.ok(galleryHtml.includes('aria-current="true"'), 'Active thumbnail conveys aria-current state');

    // Empty media fallback renders fixed-height branded fallback card without layout shift
    const emptyGalleryHtml = renderToStaticMarkup(
      React.createElement(PropertyDetailGallery, {
        media: [],
        title: '2 BHK Garden Home',
        mode: 'RENTAL',
        isVerified: true,
        projectName: 'Loharuka Urban Vista',
        locationDisplay: 'New Town, Kolkata',
      })
    );
    assert.ok(emptyGalleryHtml.includes('aria-label="Property gallery placeholder"'));
    assert.ok(emptyGalleryHtml.includes('Property photography available during assisted inspection'));
    assert.ok(emptyGalleryHtml.includes('h-[240px] sm:h-[340px] lg:h-[400px]'));

    // Verify lightbox keyboard/swipe/focus/error safeguards in component source
    const gallerySrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/properties/detail/PropertyDetailGallery.tsx'),
      'utf8'
    );
    for (const token of [
      "e.key === 'Escape'",
      "e.key === 'ArrowRight'",
      "e.key === 'ArrowLeft'",
      "e.key === 'Home'",
      "e.key === 'End'",
      'onTouchStart={onTouchStart}',
      'onTouchEnd={onTouchEnd}',
      'document.body.style.overflow',
      'onError={() => handleImageError(',
      'role="dialog"',
    ]) {
      assert.ok(gallerySrc.includes(token), `Gallery must include lightbox/resilience handler: ${token}`);
    }
  });

  // Integration check across full Resale & Rental layouts
  await runTest('UX-4: Full Buy and Rent PropertyDetailLayout preserve canonical structure, always-visible map, and collapsible Nearby Connectivity', () => {
    const resaleVm = toResaleListingDetailViewModel(makeResaleDto());
    const rentalVm = toRentalListingDetailViewModel(makeRentalDto());

    const discovery = {
      similarResale: [],
      similarRental: [],
      relatedProjects: [],
      locationInfo: {
        id: 'loc_nt',
        name: 'New Town',
        slug: 'new-town',
        shortDescription: 'Planned residential and IT corridor in East Kolkata.',
        description: null,
        latitude: 22.58,
        longitude: 88.47,
        projectCoordinates: null,
        nearbyPlaces: samplePois,
        nearbyDisclosure: 'Approximate locality distances.',
      },
    };

    const resaleHtml = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: resaleVm, discovery })
    );
    const rentalHtml = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: rentalVm, discovery })
    );

    assert.ok(resaleHtml.includes('Home Layout'));
    assert.ok(resaleHtml.includes('Located in a RERA-registered project'));
    assert.ok(resaleHtml.includes('data-map-container="true"'), 'Buy page map visible by default');
    assert.ok(resaleHtml.includes('Show Nearby Places'), 'Buy page Nearby Connectivity collapsible independently');
    assert.ok(resaleHtml.includes('1 / 5'));

    assert.ok(rentalHtml.includes('Home Layout'));
    assert.ok(rentalHtml.includes('Zero security deposit (₹0)'));
    assert.ok(rentalHtml.includes('data-map-container="true"'), 'Rent page map visible by default');
    assert.ok(rentalHtml.includes('Show Nearby Places'), 'Rent page Nearby Connectivity collapsible independently');
    assert.ok(rentalHtml.includes('Property gallery placeholder'));
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
