/**
 * Great Homes V2 — Phase 4A.2 Public Resale & Rental Page Restructuring Verification Suite
 *
 * STRICTLY ISOLATED IN-MEMORY EXECUTION:
 * - Forces NODE_ENV=test, PERSISTENCE_PROVIDER=memory, USE_POSTGRES=false.
 * - ZERO database connections, ZERO migrations, ZERO Preview/Production writes.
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

import type { PublicResaleListingDto } from '../src/domain/projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../src/domain/projects/dto/rentalDto';
import type {
  ResaleDiscoveryCardDto,
  RentDiscoveryCardDto,
  ProjectDiscoveryCardDto,
} from '../src/domain/projects/dto/discoveryDto';
import type { AdminListingFurnishingDto, PublicListingFurnishingDto } from '../src/domain/furnishings/dto';
import {
  toResaleListingDetailViewModel,
  toRentalListingDetailViewModel,
} from '../src/domain/projects/viewModels/listingDetailViewModel';
import { CustomerAuthProvider } from '../src/components/customer/CustomerAuthContext';
import { EnquiryProvider } from '../src/components/enquiry/EnquiryContext';
import { PropertyDetailLayout } from '../src/components/properties/detail/PropertyDetailLayout';
import { PropertyDetailGallery } from '../src/components/properties/detail/PropertyDetailGallery';
import { PropertyFurnishingInventorySection } from '../src/components/properties/detail/PropertyFurnishingInventorySection';
import { PropertyRentalTermsCard } from '../src/components/properties/detail/PropertyRentalTermsCard';
import { PropertyEnquirySidebar } from '../src/components/properties/detail/PropertyEnquirySidebar';
import { buildPropertyEnquiryContext } from '../src/components/properties/detail/PropertyEnquiryActions';

function renderWithProviders(element: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(
      CustomerAuthProvider,
      null,
      React.createElement(EnquiryProvider, null, element)
    )
  );
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.stack || err.message : err);
  }
}

function makeResaleDto(overrides: Partial<PublicResaleListingDto> = {}): PublicResaleListingDto {
  return {
    id: 'resale_4a2_001',
    slug: '3-bhk-resale-new-town-test',
    project: {
      id: 'proj_001',
      name: 'Merlin Rise',
      slug: 'merlin-rise',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      developerName: 'Merlin Group',
      developerSlug: 'merlin-group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Integrated residential enclave near Eco Park.',
      reraVerified: true,
      featuredImageUrl: '/images/merlin-rise.jpg',
      bhkSummary: [2, 3],
      startingPrice: 7800000,
    },
    projectConfigurationId: null,
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    customLocalityDisplay: null,
    customProjectDisplay: null,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1240,
    builtUpArea: 1480,
    superBuiltUpArea: 1620,
    plotArea: null,
    askingPrice: 12500000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    floorCategory: 'HIGHER_FLOOR',
    possession: 'READY',
    possessionDate: '2026-08-15T00:00:00.000Z',
    description: 'Sunlit 3 BHK corner apartment overlooking landscaped central greens.',
    headline: 'Sunlit 3 BHK Corner Residence at Merlin Rise',
    bathroomCount: 3,
    balconyCount: 0,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 0,
    totalFloors: 22,
    isCornerPlot: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    isVerified: true,
    verifiedAt: '2026-03-10T00:00:00.000Z',
    media: [
      {
        id: 'm2',
        mediaType: 'IMAGE',
        category: 'INTERIOR',
        url: '/images/living-2.jpg',
        altText: 'Living room secondary',
        caption: 'Living room',
        sortOrder: 2,
        isFeatured: false,
      },
      {
        id: 'm1',
        mediaType: 'IMAGE',
        category: 'EXTERIOR',
        url: '/images/featured-1.jpg',
        altText: 'Featured elevation',
        caption: 'Main elevation',
        sortOrder: 5,
        isFeatured: true,
      },
    ],
    amenities: [
      { id: 'am1', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LEISURE', icon: null },
      { id: 'am2', name: 'Gymnasium', slug: 'gymnasium', category: 'FITNESS', icon: null },
    ],
    furnishings: [
      {
        id: 'lf1',
        furnishingItemId: 'fi1',
        name: 'Split Air Conditioner',
        slug: 'split-ac',
        category: 'APPLIANCES',
        icon: 'wind',
        quantity: 3,
        unit: 'UNIT',
        brand: 'Daikin',
        condition: 'GOOD',
        specification: '1.5 Ton Inverter',
        sortOrder: 1,
      },
      {
        id: 'lf2',
        furnishingItemId: 'fi2',
        name: 'Modular Wardrobe',
        slug: 'modular-wardrobe',
        category: 'FURNITURE',
        icon: 'wardrobe',
        quantity: 2,
        unit: 'UNIT',
        brand: 'Godrej Interio',
        condition: 'GOOD',
        specification: 'Sliding laminated doors',
        sortOrder: 2,
      },
    ],
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    ...overrides,
  };
}

function makeRentalDto(overrides: Partial<PublicRentalListingDto> = {}): PublicRentalListingDto {
  return {
    id: 'rental_4a2_001',
    slug: '2-bhk-rental-salt-lake-test',
    projectId: 'proj_002',
    projectConfigurationId: null,
    project: {
      id: 'proj_002',
      name: 'Ideal Aquaview',
      slug: 'ideal-aquaview',
      location: { id: 'loc_sl', name: 'Salt Lake', slug: 'salt-lake', type: 'LOCALITY' },
      developerName: 'Ideal Group',
      developerSlug: 'ideal-group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Lake-facing residential towers in Sector V.',
      reraVerified: true,
      featuredImageUrl: '/images/ideal-aquaview.jpg',
      bhkSummary: [2, 3],
      startingPrice: 9200000,
    },
    location: { id: 'loc_sl', name: 'Salt Lake', slug: 'salt-lake', type: 'LOCALITY' },
    customLocalityDisplay: null,
    customProjectDisplay: null,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: 960,
    builtUpArea: 1120,
    superBuiltUpArea: null,
    plotArea: null,
    monthlyRent: 36000,
    maintenance: 3500,
    securityDeposit: 72000,
    furnishing: 'FULLY_FURNISHED',
    facing: 'SOUTH',
    floorCategory: 'MID_FLOOR',
    possession: 'AVAILABLE_FROM_DATE',
    availabilityDate: '2026-06-01T00:00:00.000Z',
    leaseDuration: '11 Months',
    noticePeriod: '1 Month',
    description: 'Well-kept 2 BHK flat walking distance from IT hub.',
    headline: 'Furnished 2 BHK Near Sector V Metro',
    bathroomCount: 2,
    balconyCount: 1,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 3,
    totalFloors: 18,
    isCornerPlot: null,
    listingParty: { type: 'LISTING_PARTNER', label: 'Listing Partner' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-03-12T00:00:00.000Z',
    amenities: [
      { id: 'am3', name: '24x7 Security', slug: 'security', category: 'SECURITY', icon: null },
    ],
    media: [
      {
        id: 'rm1',
        category: 'INTERIOR',
        url: '/images/rental-1.jpg',
        altText: 'Rental living room',
        caption: null,
        sortOrder: 1,
        isFeatured: true,
      },
    ],
    furnishings: [
      {
        id: 'rlf1',
        furnishingItemId: 'fi3',
        name: 'Double Bed with Mattress',
        slug: 'double-bed',
        category: 'FURNITURE',
        icon: 'bed',
        quantity: 2,
        unit: 'UNIT',
        brand: 'Sleepwell',
        condition: 'GOOD',
        specification: 'Queen size with storage',
        sortOrder: 1,
      },
    ],
    createdAt: '2026-03-02T00:00:00.000Z',
    updatedAt: '2026-03-12T00:00:00.000Z',
    ...overrides,
  };
}

const sampleDiscovery = {
  similarResale: [
    {
      id: 'sim_resale_1',
      slug: 'sim-3bhk-new-town',
      propertyType: 'APARTMENT',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: null,
      builtUpArea: 1410,
      superBuiltUpArea: null,
      plotArea: null,
      askingPrice: 11800000,
      furnishing: 'UNFURNISHED',
      verificationStatus: 'VERIFIED',
      featuredImageUrl: '/images/sim-resale.jpg',
      project: { id: 'p2', name: 'Elita Garden Vista', slug: 'elita-garden-vista' },
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town' },
    } as ResaleDiscoveryCardDto,
  ],
  similarRental: [
    {
      id: 'sim_rental_1',
      slug: 'sim-2bhk-salt-lake',
      propertyType: 'APARTMENT',
      configuration: '2 BHK',
      bedroomCount: 2,
      carpetArea: 910,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: null,
      monthlyRent: 31000,
      furnishing: 'SEMI_FURNISHED',
      verificationStatus: 'VERIFIED',
      featuredImageUrl: '/images/sim-rental.jpg',
      project: { id: 'p3', name: 'PS Panache', slug: 'ps-panache' },
      location: { id: 'loc_sl', name: 'Salt Lake', slug: 'salt-lake' },
    } as RentDiscoveryCardDto,
  ],
  relatedProjects: [
    {
      id: 'rel_proj_1',
      name: 'Siddha Happyville',
      slug: 'siddha-happyville',
      featuredImageUrl: '/images/siddha.jpg',
      startingPrice: 6800000,
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town' },
    } as ProjectDiscoveryCardDto,
  ],
  locationInfo: {
    id: 'loc_nt',
    name: 'New Town',
    slug: 'new-town',
    shortDescription: 'Planned residential and IT corridor in East Kolkata.',
    description: null,
    latitude: null,
    longitude: null,
    projectCoordinates: null,
    nearbyPlaces: [],
    nearbyDisclosure: null,
  },
};

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
  }
  return count;
}

async function main() {
  console.log('\n=== PHASE 4A.2 — PUBLIC RESALE & RENTAL RESTRUCTURING VERIFICATION ===\n');

  // 1. Resale full page rendering & exact section order
  await runTest('4A2-01: Resale page renders exact canonical section order (A through I)', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    const idxH1 = html.indexOf('<h1');
    const idxOverview = html.indexOf('id="overview"');
    const idxSpecs = html.indexOf('id="specifications"');
    const idxFurnishings = html.indexOf('id="furnishings"');
    const idxAmenities = html.indexOf('id="amenities"');
    const idxLocation = html.indexOf('id="location"');
    const idxProject = html.indexOf('id="project"');
    const idxVerification = html.indexOf('id="verification"');
    const idxDiscovery = html.indexOf('id="similar-properties"');
    const idxSimilarResale = html.indexOf('Similar Resale Properties');
    const idxOtherProjects = html.indexOf('Other Projects in This Location');

    assert.ok(idxH1 > 0, 'Hero H1 must render');
    assert.ok(idxOverview > idxH1, 'Overview follows Hero');
    assert.ok(idxSpecs > idxOverview, 'Specifications follows Overview');
    assert.ok(idxFurnishings > idxSpecs, 'Furnishing Inventory follows Specifications');
    assert.ok(idxAmenities > idxFurnishings, 'Amenities follows Furnishing Inventory');
    assert.ok(idxLocation > idxAmenities, 'Location follows Amenities');
    assert.ok(idxProject > idxLocation, 'Parent Project follows Location');
    assert.ok(idxVerification > idxProject, 'Verification follows Parent Project');
    assert.ok(idxDiscovery > idxVerification, 'Discovery follows Verification');
    assert.ok(idxSimilarResale > idxDiscovery, 'Similar Resale Properties present in Discovery');
    assert.ok(idxOtherProjects > idxSimilarResale, 'Other Projects in This Location distinct from Similar Resale');
    assert.equal(html.includes('id="rental-terms"'), false, 'Resale must never render Rental Terms');
    assert.equal(html.includes('Similar Rental Properties'), false, 'Resale discovery must not render Rental section');
  });

  // 2. Rental full page rendering & exact section order
  await runTest('4A2-02: Rental page renders exact canonical section order (A through J) without mixing Resale', () => {
    const vm = toRentalListingDetailViewModel(makeRentalDto());
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    const idxH1 = html.indexOf('<h1');
    const idxOverview = html.indexOf('id="overview"');
    const idxRentalTerms = html.indexOf('id="rental-terms"');
    const idxSpecs = html.indexOf('id="specifications"');
    const idxFurnishings = html.indexOf('id="furnishings"');
    const idxAmenities = html.indexOf('id="amenities"');
    const idxLocation = html.indexOf('id="location"');
    const idxProject = html.indexOf('id="project"');
    const idxVerification = html.indexOf('id="verification"');
    const idxDiscovery = html.indexOf('id="similar-properties"');
    const idxSimilarRental = html.indexOf('Similar Rental Properties');
    const idxOtherProjects = html.indexOf('Other Projects in This Location');

    assert.ok(idxH1 > 0);
    assert.ok(idxOverview > idxH1);
    assert.ok(idxRentalTerms > idxOverview, 'Rental Terms must appear immediately after About This Home');
    assert.ok(idxSpecs > idxRentalTerms, 'Specifications follows Rental Terms');
    assert.ok(idxFurnishings > idxSpecs, 'Furnishing Inventory follows Specifications');
    assert.ok(idxAmenities > idxFurnishings, 'Amenities follows Furnishing Inventory');
    assert.ok(idxLocation > idxAmenities, 'Location follows Amenities');
    assert.ok(idxProject > idxLocation, 'Parent Project follows Location');
    assert.ok(idxVerification > idxProject, 'Verification follows Parent Project');
    assert.ok(idxDiscovery > idxVerification, 'Discovery follows Verification');
    assert.ok(idxSimilarRental > idxDiscovery);
    assert.ok(idxOtherProjects > idxSimilarRental);
    assert.equal(html.includes('Similar Resale Properties'), false, 'Rental discovery must not mix Resale recommendations');
    assert.equal(html.includes('sim-3bhk-new-town'), false, 'Rental discovery must not include resale slugs');
  });

  // 3. Duplication elimination checks
  await runTest('4A2-03: Eliminates duplicate Verification cards, duplicate Parent Project card, and duplicate mobile spec strips', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    assert.equal(countOccurrences(html, '<h1'), 1, 'Exactly one semantic H1');
    assert.equal(countOccurrences(html, 'id="verification"'), 1, 'Exactly one Verification section');
    assert.equal(html.includes('Verification Details'), false, 'Old duplicate mobile/sidebar Verification Details cards must be removed');
    assert.equal(countOccurrences(html, 'Explore Merlin Rise'), 0, 'Old duplicate "Explore <Project>" spotlight card must be removed');
    assert.equal(countOccurrences(html, 'View Project Details'), 1, 'Parent Project CTA should appear exactly once');
    assert.equal(html.includes('Property Highlights'), false, 'Duplicate mobile-only "Property Highlights" strip in Specifications must be removed');
    assert.equal(html.includes('Residential Micro-Market'), false, 'Redundant Location sub-card repeating project/verification must be removed');

    // Quick summary strip should be concise (<= 4 items: Configuration, Area, Floor, Furnishing)
    const quickSummaryMatch = html.match(/aria-label="Quick property summary"[\s\S]*?<\/div>\s*<div class="lg:hidden"/);
    assert.ok(quickSummaryMatch, 'Quick summary strip should render');
    assert.equal(quickSummaryMatch[0].includes('Facing'), false, 'Quick summary must not repeat Facing');
    assert.equal(quickSummaryMatch[0].includes('Possession'), false, 'Quick summary must not repeat Possession');

    // Desktop sidebar must be concise (no duplicate verification card, no duplicate spec breakdown)
    const sidebarHtml = renderWithProviders(
      React.createElement(PropertyEnquirySidebar, { listing: vm })
    );
    assert.equal(sidebarHtml.includes('Verification Details'), false, 'Sidebar must not contain duplicate Verification card');
    assert.equal(sidebarHtml.includes('Carpet Area'), false, 'Sidebar must not repeat area specification box');
  });

  // 4. Standalone listing omits Parent Project cleanly
  await runTest('4A2-04: Standalone listings omit Parent Project section and Parent Project navigation tab', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto({ project: null }));
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    assert.equal(html.includes('id="project"'), false, 'Parent Project section must be omitted for standalone listings');
    assert.equal(html.includes('>Parent Project<'), false, 'Parent Project tab must be omitted for standalone listings');
  });

  // 5. Empty Amenities & Empty Furnishing Inventory (even when Fully Furnished)
  await runTest('4A2-05: Empty Amenities and empty Furnishing Inventory hide cleanly without fabricating items from status', () => {
    const vm = toRentalListingDetailViewModel(
      makeRentalDto({
        furnishing: 'FULLY_FURNISHED',
        furnishings: [],
        amenities: [],
      })
    );
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    assert.equal(html.includes('id="furnishings"'), false, 'Furnishing Inventory must be hidden when no items are recorded');
    assert.equal(html.includes('>Furnishings<'), false, 'Furnishings nav tab must be hidden when empty');
    assert.equal(html.includes('id="amenities"'), false, 'Amenities must be hidden when empty');
    assert.equal(html.includes('>Amenities<'), false, 'Amenities nav tab must be hidden when empty');
    assert.equal(html.includes('Power Backup'), false, 'No fabricated fallback amenities');
    // Furnishing Status itself still appears accurately in Specifications
    assert.ok(html.includes('Fully Furnished'), 'Furnishing Status remains visible in Specifications');
  });

  // 6. Furnishing Inventory grouped rendering & strict internalNotes privacy
  await runTest('4A2-06: Furnishing Inventory groups by category, shows brand/condition/specs/qty, and strips internalNotes', () => {
    const dirtyFurnishings: Array<PublicListingFurnishingDto | AdminListingFurnishingDto> = [
      {
        id: 'lf_sec_1',
        furnishingItemId: 'fi_ac',
        name: 'Inverter AC',
        slug: 'inverter-ac',
        category: 'APPLIANCES',
        icon: 'wind',
        quantity: 2,
        unit: 'UNIT',
        brand: 'Mitsubishi',
        condition: 'NEW',
        specification: '1.5 Ton 5-Star',
        sortOrder: 1,
        internalNotes: 'CONFIDENTIAL_INVOICE_SERIAL_9988',
      } as AdminListingFurnishingDto,
    ];

    const vm = toResaleListingDetailViewModel(
      makeResaleDto({ furnishings: dirtyFurnishings as PublicListingFurnishingDto[] })
    );
    const html = renderWithProviders(
      React.createElement(PropertyFurnishingInventorySection, {
        groupedFurnishings: vm.groupedFurnishings,
        totalCount: vm.furnishings.length,
        mode: 'RESALE',
      })
    );

    assert.ok(html.includes('What&#x27;s Included in This Home') || html.includes("What's Included in This Home"));
    assert.ok(html.includes('Appliances'));
    assert.ok(html.includes('Inverter AC'));
    assert.ok(html.includes('Mitsubishi'));
    assert.ok(html.includes('Brand new'));
    assert.ok(html.includes('1.5 Ton 5-Star'));
    assert.ok(html.includes('2 included'));
    assert.equal(html.includes('CONFIDENTIAL_INVOICE_SERIAL_9988'), false, 'internalNotes must NEVER appear in public markup');
    assert.equal(html.includes('internalNotes'), false);
  });

  // 7. Plot and Studio rendering rules
  await runTest('4A2-07: Plot omits residential BHK/Floor/Furnishing & shows Corner Plot; Studio renders cleanly', () => {
    const plotVm = toResaleListingDetailViewModel(
      makeResaleDto({
        propertyType: 'PLOT',
        typology: 'OTHER',
        configuration: null,
        bedroomCount: null,
        carpetArea: null,
        builtUpArea: null,
        superBuiltUpArea: null,
        plotArea: 2880,
        furnishing: 'UNFURNISHED',
        floorCategory: 'GROUND_FLOOR',
        bathroomCount: null,
        balconyCount: null,
        coveredParking: null,
        openParking: null,
        propertyAgeYears: null,
        totalFloors: null,
        isCornerPlot: true,
        headline: 'Corner Residential Plot in New Town',
      })
    );
    const plotHtml = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: plotVm, discovery: sampleDiscovery })
    );

    assert.ok(plotHtml.includes('2,880 sq.ft.'));
    assert.ok(plotHtml.includes('Corner Plot'));
    assert.ok(plotHtml.includes('>Yes<'));
    assert.equal(plotHtml.includes('BHK / Configuration'), false, 'Plot must omit BHK / Configuration');
    assert.equal(plotHtml.includes('Floor Category'), false, 'Plot must omit Floor Category');
    assert.equal(plotHtml.includes('Furnishing Status'), false, 'Plot must omit Furnishing Status');
    assert.equal(plotHtml.includes('null Resale'), false, 'Plot breadcrumb must never render null Resale');

    const studioVm = toRentalListingDetailViewModel(
      makeRentalDto({
        propertyType: 'APARTMENT',
        typology: 'STUDIO',
        configuration: 'Studio',
        bedroomCount: null,
        headline: 'Compact Studio Near Sector V',
      })
    );
    const studioHtml = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: studioVm, discovery: sampleDiscovery })
    );
    assert.ok(studioHtml.includes('Studio'));
    assert.ok(studioHtml.includes('Typology'));
    assert.equal(studioHtml.includes('null BHK'), false);
  });

  // 8. NULL, zero (0), and false display across Structural Specs & Rental Financials
  await runTest('4A2-08: Zero (0) and false are displayed honestly while NULL is omitted across Specs and Rental Terms', () => {
    const vm = toRentalListingDetailViewModel(
      makeRentalDto({
        propertyType: 'VILLA',
        typology: 'VILLA',
        balconyCount: 0,
        coveredParking: 0,
        openParking: null,
        propertyAgeYears: 0,
        totalFloors: null,
        isCornerPlot: false,
        securityDeposit: 0,
        maintenance: 0,
        leaseDuration: null,
        noticePeriod: null,
        possession: null,
        availabilityDate: null,
      })
    );
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    assert.ok(html.includes('0 Balconies'), '0 balconies must render explicitly');
    assert.ok(html.includes('0 Covered'), '0 covered parking must render explicitly');
    assert.ok(html.includes('0 Years (New)'), '0 property age must render explicitly');
    assert.ok(html.includes('Corner Plot') && html.includes('>No<'), 'false Corner Plot must render No');
    assert.equal(html.includes('Open Parking'), false, 'NULL openParking must be omitted');
    assert.equal(html.includes('Total Floors'), false, 'NULL totalFloors must be omitted');

    const rentalTermsHtml = renderWithProviders(
      React.createElement(PropertyRentalTermsCard, { listing: vm })
    );
    assert.ok(rentalTermsHtml.includes('Security Deposit') && rentalTermsHtml.includes('₹0'), '0 deposit must display ₹0');
    assert.ok(rentalTermsHtml.includes('Monthly Maintenance') && rentalTermsHtml.includes('₹0 / month'), '0 maintenance must display ₹0 / month');
    assert.equal(rentalTermsHtml.includes('Lease Duration'), false, 'NULL leaseDuration must be omitted');
    assert.equal(rentalTermsHtml.includes('Notice Period'), false, 'NULL noticePeriod must be omitted');
    assert.equal(rentalTermsHtml.includes('Move-in Status'), false, 'NULL possession must be omitted');
    assert.equal(rentalTermsHtml.includes('Ready to Move'), false, 'NULL possession must never fabricate Ready to Move');
  });

  // 9. Unverified listing display + missing description + no refundable deposit claim
  await runTest('4A2-09: Unverified listing never claims verified; missing description is honest; Rental never claims refundable deposit', () => {
    const unverifiedRental = toRentalListingDetailViewModel(
      makeRentalDto({
        project: null,
        projectId: null,
        isVerified: false,
        verificationStatus: 'PENDING',
        verifiedAt: null,
        description: null,
        possession: null,
        availabilityDate: null,
      })
    );
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, {
        listing: unverifiedRental,
        discovery: { ...sampleDiscovery, similarRental: [], relatedProjects: [] },
      })
    );

    assert.equal(html.includes('Verified Listing'), false, 'Unverified listing must not render Verified Listing');
    assert.equal(html.includes('Verified Landlord'), false, 'Unverified rental must not claim Verified Landlord');
    assert.equal(html.includes('Verified Ownership'), false, 'Unverified listing must not claim Verified Ownership');
    assert.ok(html.includes('Verification Pending'), 'Unverified listing must clearly display Verification Pending');
    assert.ok(
      html.includes('No property description has been provided for this listing.'),
      'Missing description must render honest empty state'
    );
    assert.equal(html.toLowerCase().includes('refundable'), false, 'Rental page must never claim deposit is refundable without canonical support');
    assert.equal(html.includes('Ready to Move'), false, 'Missing possession must not fabricate Ready to Move');
  });

  // 10. Media gallery featured-first ordering & video walkthrough playback
  await runTest('4A2-10: Gallery preserves featured-first & sortOrder ordering and supports video walkthrough playback', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    assert.equal(vm.media[0].id, 'm1', 'Featured image must sort first regardless of sortOrder');
    assert.equal(vm.media[1].id, 'm2', 'Secondary image follows featured image');

    const videoGalleryHtml = renderWithProviders(
      React.createElement(PropertyDetailGallery, {
        media: [
          {
            id: 'vid_1',
            url: '/videos/walkthrough.mp4',
            altText: 'Apartment video walkthrough',
            caption: 'Full walkthrough',
            sortOrder: 0,
            isFeatured: true,
            mediaType: 'VIDEO',
            category: 'WALKTHROUGH',
          },
          {
            id: 'img_2',
            url: '/images/room.jpg',
            altText: 'Bedroom photo',
            caption: null,
            sortOrder: 1,
            isFeatured: false,
            mediaType: 'IMAGE',
            category: 'INTERIOR',
          },
        ],
        title: 'Test Home',
        mode: 'RESALE',
        isVerified: true,
        locationDisplay: 'New Town, Kolkata',
      })
    );

    assert.ok(videoGalleryHtml.includes('<video'), 'Video walkthrough must render native video player');
    assert.ok(videoGalleryHtml.includes('Video Walkthrough'), 'Video indicator must display');
    assert.ok(videoGalleryHtml.includes('/videos/walkthrough.mp4'), 'Video source URL must be preserved');
  });

  // 11. Enquiry, WhatsApp, Call Request, Site Visit, Save & Share regression checks
  await runTest('4A2-11: Preserves Enquiry, WhatsApp, Call Request, Site Visit, CRM attribution, Save and Share actions', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const ctx = buildPropertyEnquiryContext(vm);

    assert.equal(ctx.contextType, 'RESALE');
    assert.equal(ctx.listingId, vm.id);
    assert.equal(ctx.listingSlug, vm.slug);
    assert.equal(ctx.projectId, vm.project?.id);
    assert.equal(ctx.sourcePage, '/buy/3-bhk-resale-new-town-test');
    assert.equal(ctx.priceDisplay, vm.formattedAskingPrice);

    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );
    assert.ok(html.includes('Enquire About This Property'));
    assert.ok(html.includes('Request a Call'));
    assert.ok(html.includes('WhatsApp'));
    assert.ok(html.includes('Schedule a Site Visit'));
    assert.ok(html.includes('Enquire Now'));
    assert.ok(html.includes('Share'));
    assert.ok(html.includes('Save'));
  });

  // 12. SEO metadata, canonical URLs, JSON-LD & Public Privacy audit
  await runTest('4A2-12: Preserves SEO metadata, canonical URLs, JSON-LD, and zero private/PII exposure', () => {
    const buyPageSrc = fs.readFileSync(path.join(process.cwd(), 'app/buy/[slug]/page.tsx'), 'utf8');
    const rentPageSrc = fs.readFileSync(path.join(process.cwd(), 'app/rent/[slug]/page.tsx'), 'utf8');

    for (const [label, src] of [
      ['buy', buyPageSrc],
      ['rent', rentPageSrc],
    ] as const) {
      assert.ok(src.includes('generateMetadata'), `${label} page must preserve generateMetadata`);
      assert.ok(src.includes('canonicalPath:'), `${label} page must preserve canonicalPath`);
      assert.ok(src.includes('application/ld+json'), `${label} page must preserve JSON-LD`);
      assert.ok(src.includes('RealEstateListing'), `${label} page must preserve RealEstateListing schema`);
      assert.ok(src.includes('BreadcrumbList'), `${label} page must preserve BreadcrumbList schema`);
    }

    const resaleVm = toResaleListingDetailViewModel(makeResaleDto());
    const rentalVm = toRentalListingDetailViewModel(makeRentalDto());
    const serialized = JSON.stringify({ resaleVm, rentalVm });
    for (const forbidden of [
      'ownerPhone',
      'ownerEmail',
      'brokerPhone',
      'privatePhone',
      'privateEmail',
      'internalNotes',
      'crmId',
      'pricePerSqft',
    ]) {
      assert.equal(serialized.includes(forbidden), false, `Serialized public ViewModel must never expose ${forbidden}`);
    }
  });

  // 13. Mobile viewport (360px / 390px / 430px) structural & overflow safety checks
  await runTest('4A2-13: Mobile responsive layout guards prevent horizontal overflow and preserve touch targets', () => {
    const vm = toResaleListingDetailViewModel(makeResaleDto());
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: sampleDiscovery })
    );

    assert.ok(html.includes('overflow-x-clip'), 'Main container must guard against horizontal page overflow at 360/390/430px');
    assert.ok(html.includes('min-h-[44px]'), 'Primary mobile controls must maintain >= 44px touch targets');
    assert.ok(
      html.includes('pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))]'),
      'Bottom padding must clear the mobile sticky bar without covering content'
    );
    assert.equal(
      html.includes('grid-cols-4 bg-[#F7F6F2]'),
      false,
      'Old cramped 4-column mobile icon highlight box must be gone'
    );
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
