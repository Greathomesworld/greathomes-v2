(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.USE_POSTGRES = 'false';
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.DATABASE_URL;

import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ResaleListingService } from '../src/domain/projects/services/resaleService';
import { RentalService } from '../src/domain/projects/services/rentalService';
import { ResaleListingRepositoryMemory } from '../src/domain/projects/repositories/resaleRepository';
import { RentalListingRepositoryMemory } from '../src/domain/projects/repositories/rentalRepository';
import { locationRepository } from '../src/infrastructure/repositories/memory/locationRepositoryMemory';
import type { PublicResaleListingDto } from '../src/domain/projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../src/domain/projects/dto/rentalDto';
import type {
  AdminListingFurnishingDto,
  PublicListingFurnishingDto,
} from '../src/domain/furnishings/dto';
import type {
  ResaleDiscoveryCardDto,
  RentDiscoveryCardDto,
} from '../src/domain/projects/dto/discoveryDto';
import {
  formatPossession,
  toRentalListingDetailViewModel,
  toResaleListingDetailViewModel,
} from '../src/domain/projects/viewModels/listingDetailViewModel';
import {
  buildPublicBreadcrumbLeafLabel,
  formatPossessionOrAvailability,
  formatTriStateBoolean,
  formatZeroAwareIntegerSpec,
  groupPublicFurnishingsByCategory,
  resolvePublicListingTitle,
} from '../src/domain/projects/formatters/publicPropertyFormatters';
import { formatPossession as discoveryFormatPossession } from '../src/components/discovery/formatters';
import { PropertySpecificationsSection } from '../src/components/properties/detail/PropertySpecificationsSection';
import { PropertyAmenitiesSection } from '../src/components/properties/detail/PropertyAmenitiesSection';
import { PropertyRentalTermsCard } from '../src/components/properties/detail/PropertyRentalTermsCard';
import { PropertyDetailBreadcrumbs } from '../src/components/properties/detail/PropertyDetailBreadcrumbs';
import { PropertyOverviewSection } from '../src/components/properties/detail/PropertyOverviewSection';
import { PropertyLocationSection } from '../src/components/properties/detail/PropertyLocationSection';
import { PropertySimilarSection } from '../src/components/properties/detail/PropertySimilarSection';
import { PropertyDetailTabs } from '../src/components/properties/detail/PropertyDetailTabs';
import { CustomerAuthProvider } from '../src/components/customer/CustomerAuthContext';
import { propertyDiscoveryService } from '../src/domain/projects/services/propertyDiscoveryService';
import { resaleListingService } from '../src/domain/projects/services/resaleService';
import { rentalService } from '../src/domain/projects/services/rentalService';

// Strict in-memory isolation (zero database writes)
process.env.USE_POSTGRES = 'false';

function renderWithAuth(element: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(CustomerAuthProvider, null, element));
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err?.message || err);
  }
}

const FORBIDDEN_PUBLIC_KEYS = [
  'privatePhone',
  'privateEmail',
  'ownerName',
  'ownerPhone',
  'ownerEmail',
  'brokerName',
  'brokerPhone',
  'brokerEmail',
  'internalNotes',
  'crmId',
  'verifiedBy',
  'source',
  'latitude',
  'longitude',
  'geometry',
  'lifecycleStatus',
  'listingPartyDisplayName',
];

function makeBasePublicResaleDto(
  overrides: Partial<PublicResaleListingDto> = {}
): PublicResaleListingDto {
  return {
    id: 'resale_4a1_001',
    slug: 'corner-3-bhk-new-town',
    project: {
      id: 'proj_001',
      name: 'Merlin Crest',
      slug: 'merlin-crest',
      status: 'COMPLETED',
      shortDescription: null,
      reraVerified: true,
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    },
    projectConfigurationId: null,
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    customLocalityDisplay: null,
    customProjectDisplay: null,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1180,
    builtUpArea: 1380,
    superBuiltUpArea: 1550,
    plotArea: null,
    askingPrice: 11500000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    floorCategory: 'HIGHER_FLOOR',
    possession: 'READY',
    possessionDate: null,
    description: 'Sunlit corner apartment overlooking landscaped park.',
    headline: 'Park-Facing Corner 3 BHK in Merlin Crest',
    bathroomCount: 3,
    balconyCount: 2,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 0,
    totalFloors: 18,
    isCornerPlot: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    isVerified: true,
    verifiedAt: '2026-02-01T00:00:00.000Z',
    media: [],
    amenities: [],
    furnishings: [],
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeBasePublicRentalDto(
  overrides: Partial<PublicRentalListingDto> = {}
): PublicRentalListingDto {
  return {
    id: 'rental_4a1_001',
    slug: 'furnished-2-bhk-salt-lake',
    projectId: null,
    projectConfigurationId: null,
    project: null,
    location: { id: 'loc_sl', name: 'Salt Lake', slug: 'salt-lake', type: 'LOCALITY' },
    customLocalityDisplay: null,
    customProjectDisplay: null,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: null,
    builtUpArea: 1120,
    superBuiltUpArea: null,
    plotArea: null,
    monthlyRent: 34000,
    maintenance: 3500,
    securityDeposit: 68000,
    furnishing: 'FULLY_FURNISHED',
    facing: 'SOUTH',
    floorCategory: 'MID_FLOOR',
    possession: 'AVAILABLE_FROM_DATE',
    availabilityDate: '2026-06-01T00:00:00.000Z',
    leaseDuration: '11 Months',
    noticePeriod: '1 Month',
    description: 'Ready-to-move furnished flat near metro station.',
    headline: 'Walk-to-Metro Furnished 2 BHK in Salt Lake',
    bathroomCount: 2,
    balconyCount: 0,
    coveredParking: 0,
    openParking: 1,
    propertyAgeYears: 4,
    totalFloors: 5,
    isCornerPlot: false,
    listingParty: { type: 'LISTING_PARTNER', label: 'Listing Partner' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-02-05T00:00:00.000Z',
    amenities: [],
    media: [],
    furnishings: [],
    createdAt: '2026-01-20T00:00:00.000Z',
    updatedAt: '2026-02-05T00:00:00.000Z',
    ...overrides,
  };
}

async function main() {
  console.log('\n=== PHASE 4A.1 — PUBLIC DATA ACCURACY & DTO VERIFICATION ===\n');

  // 1. Public Resale DTO + Service allow-list & Migration 0021 fields
  await runTest('4A1-01: ResaleService.buildPublicDto exposes all 8 Migration 0021 fields and strips all Admin/PII fields', async () => {
    const seededLoc = await locationRepository.create({
      name: 'New Town Phase 4A1',
      slug: 'new-town-phase-4a1',
      type: 'LOCALITY',
      city: 'Kolkata',
      isActive: true,
    } as any);
    const repo = new ResaleListingRepositoryMemory();
    const svc = new ResaleListingService(repo);

    const created = await svc.createListing({
      locationId: seededLoc.id,
      propertyType: 'VILLA',
      typology: 'VILLA',
      bedroomCount: 4,
      carpetArea: 2200,
      builtUpArea: 2500,
      askingPrice: 28000000,
      furnishing: 'SEMI_FURNISHED',
      facing: 'EAST',
      floorCategory: 'GROUND_FLOOR',
      possession: 'READY',
      description: 'Genuine standalone corner villa.',
      headline: 'East-Facing Corner Villa in New Town',
      bathroomCount: 4,
      balconyCount: 0,
      coveredParking: 2,
      openParking: 0,
      propertyAgeYears: 0,
      totalFloors: 2,
      isCornerPlot: false,
      listingPartyType: 'OWNER',
      ownerName: 'SECRET_OWNER_NAME',
      ownerPhone: '+919830099111',
      ownerEmail: 'secret.owner@example.com',
      privatePhone: '+919830088222',
      privateEmail: 'secret.private@example.com',
      internalNotes: 'SECRET_INTERNAL_NEGOTIATION_NOTE',
      crmId: 'CRM-SECRET-001',
      source: 'INTERNAL_DESK',
      latitude: 22.5899,
      longitude: 88.4721,
    });

    await svc.transitionLifecycle(created.id, 'SUBMITTED');
    await svc.transitionLifecycle(created.id, 'UNDER_REVIEW');
    await svc.transitionLifecycle(created.id, 'APPROVED');
    await svc.transitionLifecycle(created.id, 'PUBLISHED');

    const pub = await svc.getPublicListingById(created.id);
    assert.ok(pub, 'Expected published resale public DTO');
    assert.equal(pub.headline, 'East-Facing Corner Villa in New Town');
    assert.equal(pub.bathroomCount, 4);
    assert.equal(pub.balconyCount, 0, 'Must preserve 0 distinct from null');
    assert.equal(pub.coveredParking, 2);
    assert.equal(pub.openParking, 0, 'Must preserve 0 distinct from null');
    assert.equal(pub.propertyAgeYears, 0, 'Must preserve 0 distinct from null');
    assert.equal(pub.totalFloors, 2);
    assert.equal(pub.isCornerPlot, false, 'Must preserve false distinct from null');

    const serialized = JSON.stringify(pub);
    for (const key of FORBIDDEN_PUBLIC_KEYS) {
      assert.equal(key in (pub as any), false, `Public resale DTO must not contain key "${key}"`);
    }
    assert.ok(!serialized.includes('SECRET_OWNER_NAME'));
    assert.ok(!serialized.includes('+919830099111'));
    assert.ok(!serialized.includes('+919830088222'));
    assert.ok(!serialized.includes('secret.private@example.com'));
    assert.ok(!serialized.includes('SECRET_INTERNAL_NEGOTIATION_NOTE'));
    assert.ok(!serialized.includes('CRM-SECRET-001'));
  });

  // 2. Public Rental DTO + Service allow-list & Migration 0021 fields
  await runTest('4A1-02: RentalService.buildPublicDto exposes all 8 Migration 0021 fields and strips all Admin/PII fields', async () => {
    const seededLoc = await locationRepository.create({
      name: 'Salt Lake Phase 4A1',
      slug: 'salt-lake-phase-4a1',
      type: 'LOCALITY',
      city: 'Kolkata',
      isActive: true,
    } as any);
    const repo = new RentalListingRepositoryMemory();
    const svc = new RentalService(repo);

    const created = await svc.createListing({
      locationId: seededLoc.id,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 2,
      carpetArea: 920,
      builtUpArea: 1050,
      monthlyRent: 32000,
      securityDeposit: 64000,
      maintenance: 2500,
      furnishing: 'FULLY_FURNISHED',
      facing: 'NORTH',
      floorCategory: 'MID_FLOOR',
      possession: 'AVAILABLE_FROM_DATE',
      availabilityDate: new Date('2026-07-01T00:00:00.000Z'),
      headline: 'Bright 2 BHK Rental Near Sector V',
      bathroomCount: 2,
      balconyCount: 0,
      coveredParking: 0,
      openParking: 1,
      propertyAgeYears: 0,
      totalFloors: 10,
      isCornerPlot: null,
      listingPartyType: 'LISTING_PARTNER',
      brokerName: 'SECRET_BROKER_NAME',
      brokerPhone: '+919830077333',
      brokerEmail: 'secret.broker@example.com',
      privatePhone: '+919830066444',
      privateEmail: 'secret.rental@example.com',
      internalNotes: 'SECRET_RENTAL_LANDLORD_NOTE',
      crmId: 'CRM-RENT-999',
      source: 'PARTNER_FEED',
      latitude: 22.5811,
      longitude: 88.4122,
    });

    await svc.transitionLifecycle(created.id, 'SUBMITTED');
    await svc.transitionLifecycle(created.id, 'UNDER_REVIEW');
    await svc.transitionLifecycle(created.id, 'APPROVED');
    await svc.transitionLifecycle(created.id, 'PUBLISHED');

    const pub = await svc.getPublicListingById(created.id);
    assert.ok(pub, 'Expected published rental public DTO');
    assert.equal(pub.headline, 'Bright 2 BHK Rental Near Sector V');
    assert.equal(pub.bathroomCount, 2);
    assert.equal(pub.balconyCount, 0);
    assert.equal(pub.coveredParking, 0);
    assert.equal(pub.openParking, 1);
    assert.equal(pub.propertyAgeYears, 0);
    assert.equal(pub.totalFloors, 10);
    assert.equal(pub.isCornerPlot, null);

    const serialized = JSON.stringify(pub);
    for (const key of FORBIDDEN_PUBLIC_KEYS) {
      assert.equal(key in (pub as any), false, `Public rental DTO must not contain key "${key}"`);
    }
    assert.ok(!serialized.includes('SECRET_BROKER_NAME'));
    assert.ok(!serialized.includes('+919830066444'));
    assert.ok(!serialized.includes('SECRET_RENTAL_LANDLORD_NOTE'));
    assert.ok(!serialized.includes('CRM-RENT-999'));
  });

  // 3. Migration 0021 NULL vs 0 vs false handling
  await runTest('4A1-03: Zero and false structural specs are strictly distinguished from NULL in formatters, ViewModel, and rendered Specs', () => {
    assert.deepEqual(formatZeroAwareIntegerSpec(0, { zeroLabel: '0 Balconies', singular: 'Balcony', plural: 'Balconies' }), {
      text: '0 Balconies',
      isMissing: false,
      isZero: true,
    });
    assert.deepEqual(formatZeroAwareIntegerSpec(null, { zeroLabel: '0 Balconies', singular: 'Balcony', plural: 'Balconies' }), {
      text: null,
      isMissing: true,
      isZero: false,
    });
    assert.deepEqual(formatTriStateBoolean(false), { text: 'No', isMissing: false, isFalse: true });
    assert.deepEqual(formatTriStateBoolean(true), { text: 'Yes', isMissing: false, isFalse: false });
    assert.deepEqual(formatTriStateBoolean(null), { text: null, isMissing: true, isFalse: false });

    const vmWithZeroAndFalse = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        propertyType: 'VILLA',
        typology: 'VILLA',
        bathroomCount: 3,
        balconyCount: 0,
        coveredParking: 0,
        openParking: 0,
        propertyAgeYears: 0,
        totalFloors: 2,
        isCornerPlot: false,
      })
    );
    assert.equal(vmWithZeroAndFalse.balconyCount, 0);
    assert.equal(vmWithZeroAndFalse.balconyCountDisplay, '0 Balconies');
    assert.equal(vmWithZeroAndFalse.coveredParkingDisplay, '0 Covered');
    assert.equal(vmWithZeroAndFalse.openParkingDisplay, '0 Open');
    assert.equal(vmWithZeroAndFalse.propertyAgeDisplay, '0 Years (New)');
    assert.equal(vmWithZeroAndFalse.isCornerPlot, false);
    assert.equal(vmWithZeroAndFalse.isCornerPlotDisplay, 'No');

    const htmlZero = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: vmWithZeroAndFalse })
    );
    assert.ok(htmlZero.includes('0 Balconies'));
    assert.ok(htmlZero.includes('0 Covered'));
    assert.ok(htmlZero.includes('0 Open'));
    assert.ok(htmlZero.includes('0 Years (New)'));
    assert.ok(htmlZero.includes('Corner Plot'));
    assert.ok(htmlZero.includes('>No<'));

    const vmWithNulls = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        bathroomCount: null,
        balconyCount: null,
        coveredParking: null,
        openParking: null,
        propertyAgeYears: null,
        totalFloors: null,
        isCornerPlot: null,
        headline: null,
      })
    );
    assert.equal(vmWithNulls.balconyCountDisplay, null);
    assert.equal(vmWithNulls.coveredParkingDisplay, null);
    assert.equal(vmWithNulls.propertyAgeDisplay, null);
    assert.equal(vmWithNulls.isCornerPlotDisplay, null);
    assert.equal(vmWithNulls.headline, null);
    assert.ok(vmWithNulls.title.includes('3 BHK Apartment'));

    const htmlNull = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: vmWithNulls })
    );
    assert.ok(!htmlNull.includes('Bathrooms'));
    assert.ok(!htmlNull.includes('Balconies'));
    assert.ok(!htmlNull.includes('Covered Parking'));
    assert.ok(!htmlNull.includes('Property Age'));
    assert.ok(!htmlNull.includes('Corner Plot'));
  });

  // 4. Plot vs Non-Plot display + Breadcrumb null safety
  await runTest('4A1-04: Plot listings omit residential BHK, render Corner Plot, and breadcrumbs never output "null Resale" or "null For Rent"', () => {
    const plotResaleVm = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        propertyType: 'PLOT',
        typology: 'OTHER',
        configuration: null,
        bedroomCount: null,
        carpetArea: null,
        builtUpArea: null,
        superBuiltUpArea: null,
        plotArea: 2400,
        furnishing: null,
        floorCategory: null,
        headline: null,
        bathroomCount: null,
        balconyCount: null,
        coveredParking: null,
        openParking: null,
        propertyAgeYears: null,
        totalFloors: null,
        isCornerPlot: true,
      })
    );
    assert.equal(plotResaleVm.configuration, null);
    assert.equal(plotResaleVm.bedroomCount, null);
    assert.equal(plotResaleVm.isCornerPlotDisplay, 'Yes');
    assert.ok(!plotResaleVm.title.includes('BHK'));
    assert.ok(plotResaleVm.title.includes('Residential Plot'));

    const resaleBreadcrumbHtml = renderWithAuth(
      React.createElement(PropertyDetailBreadcrumbs, { listing: plotResaleVm })
    );
    assert.ok(!resaleBreadcrumbHtml.includes('null Resale'), 'Breadcrumb must never contain "null Resale"');
    assert.ok(resaleBreadcrumbHtml.includes('Residential Plot'));

    const plotRentalVm = toRentalListingDetailViewModel(
      makeBasePublicRentalDto({
        propertyType: 'PLOT',
        typology: 'OTHER',
        configuration: null,
        bedroomCount: null,
        carpetArea: null,
        builtUpArea: null,
        plotArea: 1800,
        headline: null,
        isCornerPlot: false,
      })
    );
    const rentalBreadcrumbHtml = renderWithAuth(
      React.createElement(PropertyDetailBreadcrumbs, { listing: plotRentalVm })
    );
    assert.ok(!rentalBreadcrumbHtml.includes('null For Rent'), 'Breadcrumb must never contain "null For Rent"');
    assert.ok(rentalBreadcrumbHtml.includes('Residential Plot'));

    assert.equal(
      buildPublicBreadcrumbLeafLabel({
        mode: 'RESALE',
        propertyType: 'APARTMENT',
        propertyTypeDisplay: 'Apartment',
        configuration: null,
        bedroomCount: null,
        headline: null,
      }),
      'Apartment Resale'
    );

    const plotSpecsHtml = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: plotResaleVm })
    );
    assert.ok(plotSpecsHtml.includes('Plot Area'));
    assert.ok(plotSpecsHtml.includes('2,400 sq.ft.'));
    assert.ok(plotSpecsHtml.includes('Corner Plot'));
    assert.ok(plotSpecsHtml.includes('>Yes<'));
    assert.ok(!plotSpecsHtml.includes('Configuration'));
    assert.ok(!plotSpecsHtml.includes('Carpet Area'));
  });

  // 5. Furnishing inventory preservation & strict privacy allow-list
  await runTest('4A1-05: ViewModel preserves PublicListingFurnishingDto[], strips internalNotes defensively, and never fabricates inventory', () => {
    const poisonedFurnishing = {
      id: 'lf_101',
      furnishingItemId: 'item_ac',
      name: 'Split AC',
      slug: 'split-ac',
      category: 'APPLIANCES',
      icon: 'wind',
      quantity: 3,
      unit: 'UNIT',
      brand: 'Daikin',
      condition: 'EXCELLENT',
      specification: '1.5 Ton 5-Star',
      sortOrder: 1,
      allowedUnits: ['UNIT'],
      defaultUnit: 'UNIT',
      isItemActive: true,
      internalNotes: 'ULTRA_SECRET_FURNISHING_NOTE_DO_NOT_LEAK',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as unknown as AdminListingFurnishingDto;

    const rentalVm = toRentalListingDetailViewModel(
      makeBasePublicRentalDto({
        furnishing: 'FULLY_FURNISHED',
        furnishings: [poisonedFurnishing as unknown as PublicListingFurnishingDto],
      })
    );
    assert.equal(rentalVm.furnishings.length, 1);
    assert.equal(rentalVm.furnishings[0].name, 'Split AC');
    assert.equal(rentalVm.furnishings[0].quantity, 3);
    assert.equal(rentalVm.furnishings[0].brand, 'Daikin');
    assert.equal(rentalVm.groupedFurnishings.length, 1);
    assert.equal(rentalVm.groupedFurnishings[0].items[0].quantityDisplay, '3 Units');
    assert.equal(rentalVm.groupedFurnishings[0].items[0].conditionLabel, 'Excellent');

    const serialized = JSON.stringify(rentalVm);
    assert.ok(!serialized.includes('ULTRA_SECRET_FURNISHING_NOTE_DO_NOT_LEAK'));
    assert.ok(!serialized.includes('internalNotes'));
    assert.equal('internalNotes' in (rentalVm.furnishings[0] as any), false);
    assert.equal('allowedUnits' in (rentalVm.furnishings[0] as any), false);

    // FULLY_FURNISHED with empty furnishings[] must NOT fabricate inventory
    const emptyFurnishedVm = toRentalListingDetailViewModel(
      makeBasePublicRentalDto({
        furnishing: 'FULLY_FURNISHED',
        furnishings: [],
      })
    );
    assert.deepEqual(emptyFurnishedVm.furnishings, []);
    assert.deepEqual(emptyFurnishedVm.groupedFurnishings, []);
    assert.deepEqual(groupPublicFurnishingsByCategory([]), []);
  });

  // 6. Empty amenities must remain empty (zero fabrication)
  await runTest('4A1-06: Empty amenities render zero fabricated facilities and hide Amenities tab', () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(PropertyAmenitiesSection, {
        amenities: [],
        mode: 'RESALE',
        projectName: 'Merlin Crest',
      })
    );
    assert.equal(emptyHtml, '', 'Empty amenities must return empty markup');
    assert.ok(!emptyHtml.includes('24x7 Security'));
    assert.ok(!emptyHtml.includes('Power Backup'));
    assert.ok(!emptyHtml.includes('High-Speed Elevators'));
    assert.ok(!emptyHtml.includes('Covered Parking'));
    assert.ok(!emptyHtml.includes('Clubhouse Access'));
    assert.ok(!emptyHtml.includes('Fitness Center'));

    const tabsWithoutAmenities = renderToStaticMarkup(
      React.createElement(PropertyDetailTabs, {
        hasAmenities: false,
        hasProject: true,
        hasSimilar: false,
      })
    );
    assert.ok(!tabsWithoutAmenities.includes('>Amenities<'));

    const genuineHtml = renderToStaticMarkup(
      React.createElement(PropertyAmenitiesSection, {
        amenities: [
          { id: 'am_1', name: 'Swimming Pool', category: 'Lifestyle', icon: 'waves' },
        ],
        mode: 'RENTAL',
      })
    );
    assert.ok(genuineHtml.includes('Swimming Pool'));
    assert.ok(!genuineHtml.includes('24x7 Security'));
  });

  // 7. Unverified listings must never render false verification labels
  await runTest('4A1-07: Unverified listings do not render "Verified Specs", "Verified standalone", or fallback "Verified Listing"', () => {
    const unverifiedVm = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        project: null,
        isVerified: false,
        verifiedAt: null,
        listingParty: { type: 'OWNER', label: '' },
      })
    );
    assert.notEqual(unverifiedVm.listingPartyLabel, 'Verified Listing');

    const specsHtml = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: unverifiedVm })
    );
    assert.ok(!specsHtml.includes('Verified Specs'), 'Unverified listing must not show "Verified Specs"');

    const locHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, { listing: unverifiedVm, locationInfo: null })
    );
    assert.ok(
      !locHtml.includes('Verified standalone residential property'),
      'Unverified standalone listing must not claim "Verified standalone residential property"'
    );
    assert.ok(
      !locHtml.includes('Project complex location verified'),
      'Unverified standalone listing must not show verified project pin badge'
    );
    assert.ok(locHtml.includes('New Town'));
  });

  // 8. Missing possession must never fabricate "Ready to Move" and must preserve recorded dates
  await runTest('4A1-08: Missing possession returns null (never "Ready to Move"), preserves recorded dates, and ignores project COMPLETED status', () => {
    assert.equal(formatPossessionOrAvailability(null), null);
    assert.equal(formatPossessionOrAvailability(undefined), null);
    assert.equal(formatPossession(null), null);
    assert.equal(discoveryFormatPossession(null), null);
    assert.equal(
      formatPossessionOrAvailability('AVAILABLE_FROM_DATE', '2026-06-15T00:00:00.000Z'),
      'From 15 Jun 2026'
    );
    assert.equal(
      formatPossessionOrAvailability('UNDER_CONSTRUCTION', '2027-03-01T00:00:00.000Z'),
      'Under Construction (by 1 Mar 2027)'
    );

    // Project is COMPLETED, but listing possession is NULL -> must NOT infer Ready to Move
    const vm = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        possession: null,
        possessionDate: null,
        project: {
          id: 'proj_c',
          name: 'Completed Enclave',
          slug: 'completed-enclave',
          status: 'COMPLETED',
          shortDescription: null,
          reraVerified: true,
        },
      })
    );
    assert.equal(vm.possession, null);
    assert.equal(vm.possessionDisplay, null);
    assert.equal(vm.project?.statusDisplay, 'Completed');

    const specsHtml = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: vm })
    );
    assert.ok(!specsHtml.includes('Ready to Move'), 'Must never fabricate Ready to Move');
    assert.ok(!specsHtml.includes('Possession Status'));
  });

  // 9. Missing description must not fabricate marketing copy
  await runTest('4A1-09: Missing description does not generate synthetic marketing copy in Overview or Similar project card', () => {
    const vm = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        description: null,
      })
    );
    const overviewHtml = renderToStaticMarkup(
      React.createElement(PropertyOverviewSection, { listing: vm })
    );
    assert.ok(!overviewHtml.includes('refined layouts'));
    assert.ok(!overviewHtml.includes('natural ventilation'));
    assert.ok(!overviewHtml.includes('An exclusive'));
    assert.ok(overviewHtml.includes('No property description has been provided'));

    const similarHtml = renderWithAuth(
      React.createElement(PropertySimilarSection, {
        listing: vm,
        similarResale: [],
        similarRental: [],
        relatedProjects: [],
      })
    );
    assert.ok(!similarHtml.includes('Premium residential project with lifestyle amenities'));
  });

  // 10. Rental deposit must not render hardcoded "(Refundable)"
  await runTest('4A1-10: Rental Terms card displays Security Deposit without unsupported "(Refundable)" claim', () => {
    const rentalVm = toRentalListingDetailViewModel(
      makeBasePublicRentalDto({
        securityDeposit: 68000,
        possession: null,
      })
    );
    const html = renderToStaticMarkup(
      React.createElement(PropertyRentalTermsCard, { listing: rentalVm })
    );
    assert.ok(html.includes('Security Deposit'));
    assert.ok(html.includes('₹68,000'));
    assert.ok(!html.includes('(Refundable)'), 'Must not render hardcoded "(Refundable)"');
    assert.ok(!html.includes('Ready to Move'));
    assert.ok(!html.includes('Move-in Status'));
  });

  // 11. Area display & Similar-property area accuracy (no Built-up -> Carpet aliasing; no "Carpet Area: On Request")
  await runTest('4A1-11: Built-up-only listings never show "Carpet Area: On Request" and similar cards preserve accurate area basis', () => {
    const builtUpOnlyResaleVm = toResaleListingDetailViewModel(
      makeBasePublicResaleDto({
        carpetArea: null,
        builtUpArea: 1450,
        superBuiltUpArea: null,
        plotArea: null,
      })
    );
    assert.equal(builtUpOnlyResaleVm.primaryAreaLabel, 'Built-up Area');
    assert.equal(builtUpOnlyResaleVm.primaryAreaDisplay, '1,450 sq.ft.');

    const specsHtml = renderToStaticMarkup(
      React.createElement(PropertySpecificationsSection, { listing: builtUpOnlyResaleVm })
    );
    assert.ok(!specsHtml.includes('Carpet Area'), 'Must not show "Carpet Area: On Request" when only Built-up exists');
    assert.ok(!specsHtml.includes('On Request'));
    assert.ok(specsHtml.includes('Built-up Area'));
    assert.ok(specsHtml.includes('1,450 sq.ft.'));

    const similarBuiltUpResaleCard: ResaleDiscoveryCardDto = {
      id: 'sim_res_1',
      slug: 'sim-res-1',
      type: 'RESALE',
      project: null,
      propertyType: 'APARTMENT',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: null,
      builtUpArea: 1450,
      superBuiltUpArea: null,
      plotArea: null,
      askingPrice: 9500000,
      listingPartyLabel: 'Owner Listed',
      verificationStatus: 'VERIFIED',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      featuredImageUrl: null,
    };
    const similarResaleHtml = renderWithAuth(
      React.createElement(PropertySimilarSection, {
        listing: builtUpOnlyResaleVm,
        similarResale: [similarBuiltUpResaleCard],
        similarRental: [],
        relatedProjects: [],
      })
    );
    assert.ok(similarResaleHtml.includes('1,450 sq.ft.'));
    assert.ok(similarResaleHtml.includes('Built-up Area'));
    assert.ok(!similarResaleHtml.includes('Carpet Area'));

    const similarSuperBuiltUpRentalCard: RentDiscoveryCardDto = {
      id: 'sim_rent_1',
      slug: 'sim-rent-1',
      type: 'RENT',
      project: null,
      propertyType: 'APARTMENT',
      configuration: '2 BHK',
      bedroomCount: 2,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: 1280,
      plotArea: null,
      monthlyRent: 28000,
      listingPartyLabel: 'Listing Partner',
      verificationStatus: 'VERIFIED',
      location: { id: 'loc_sl', name: 'Salt Lake', slug: 'salt-lake', type: 'LOCALITY' },
      featuredImageUrl: null,
    };
    const rentalVm = toRentalListingDetailViewModel(makeBasePublicRentalDto());
    const similarRentalHtml = renderWithAuth(
      React.createElement(PropertySimilarSection, {
        listing: rentalVm,
        similarResale: [],
        similarRental: [similarSuperBuiltUpRentalCard],
        relatedProjects: [],
      })
    );
    assert.ok(similarRentalHtml.includes('1,280 sq.ft.'));
    assert.ok(similarRentalHtml.includes('Super Built-up'));
    assert.ok(!similarRentalHtml.includes('Carpet Area'));
  });

  // 13. propertyDiscoveryService.getListingDetailDiscoveryBundle preserves separate area fields (no aliasing)
  await runTest('4A1-13: propertyDiscoveryService.getListingDetailDiscoveryBundle never aliases builtUpArea as carpetArea', async () => {
    const origGetResale = resaleListingService.getPublishedListingsWithMedia.bind(resaleListingService);
    const origGetRental = rentalService.getPublishedListingsWithMedia.bind(rentalService);
    try {
      (resaleListingService as any).getPublishedListingsWithMedia = async () => [
        {
          id: 'res_builtup_only',
          slug: 'res-builtup-only',
          lifecycleStatus: 'PUBLISHED',
          verificationStatus: 'VERIFIED',
          propertyType: 'APARTMENT',
          configuration: '3 BHK',
          bedroomCount: 3,
          carpetArea: null,
          builtUpArea: 1620,
          superBuiltUpArea: 1840,
          plotArea: null,
          askingPrice: 12000000,
          furnishing: 'SEMI_FURNISHED',
          floorCategory: 'MID_FLOOR',
          projectId: null,
          locationId: null,
          customLocalityDisplay: 'New Town',
          customProjectDisplay: null,
          listingParty: { type: 'OWNER', label: 'Owner Listed' },
          media: [],
        },
      ];
      (rentalService as any).getPublishedListingsWithMedia = async () => [
        {
          id: 'rent_builtup_only',
          slug: 'rent-builtup-only',
          lifecycleStatus: 'PUBLISHED',
          verificationStatus: 'VERIFIED',
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          carpetArea: null,
          builtUpArea: 1180,
          superBuiltUpArea: null,
          plotArea: null,
          monthlyRent: 30000,
          maintenance: 2000,
          securityDeposit: 60000,
          furnishing: 'FULLY_FURNISHED',
          floorCategory: 'LOWER_FLOOR',
          projectId: null,
          locationId: null,
          customLocalityDisplay: 'Salt Lake',
          customProjectDisplay: null,
          listingParty: { type: 'LISTING_PARTNER', label: 'Listing Partner' },
          media: [],
        },
      ];

      const resaleBundle = await propertyDiscoveryService.getListingDetailDiscoveryBundle({
        mode: 'RESALE',
        listingId: 'other_resale_id',
        propertyType: 'APARTMENT',
        priceOrRent: 11500000,
      });
      assert.equal(resaleBundle.similarResale.length, 1);
      assert.equal(resaleBundle.similarResale[0].carpetArea, null, 'Must NOT alias builtUpArea into carpetArea');
      assert.equal(resaleBundle.similarResale[0].builtUpArea, 1620);
      assert.equal(resaleBundle.similarResale[0].superBuiltUpArea, 1840);

      const rentalBundle = await propertyDiscoveryService.getListingDetailDiscoveryBundle({
        mode: 'RENTAL',
        listingId: 'other_rental_id',
        propertyType: 'APARTMENT',
        priceOrRent: 31000,
      });
      assert.equal(rentalBundle.similarRental.length, 1);
      assert.equal(rentalBundle.similarRental[0].carpetArea, null, 'Must NOT alias builtUpArea into carpetArea');
      assert.equal(rentalBundle.similarRental[0].builtUpArea, 1180);
      assert.equal(rentalBundle.similarRental[0].superBuiltUpArea, null);
    } finally {
      (resaleListingService as any).getPublishedListingsWithMedia = origGetResale;
      (rentalService as any).getPublishedListingsWithMedia = origGetRental;
    }
  });

  // 12. Serialized RSC payload privacy check
  await runTest('4A1-12: Serialized Resale & Rental Detail ViewModels contain zero private/admin keys or derived price-per-sqft metrics', () => {
    const resaleVm = toResaleListingDetailViewModel(makeBasePublicResaleDto());
    const rentalVm = toRentalListingDetailViewModel(makeBasePublicRentalDto());

    for (const [label, vm] of [
      ['ResaleViewModel', resaleVm],
      ['RentalViewModel', rentalVm],
    ] as const) {
      const json = JSON.stringify(vm);
      const parsed = JSON.parse(json) as Record<string, unknown>;
      for (const forbiddenKey of [
        ...FORBIDDEN_PUBLIC_KEYS,
        'pricePerSqft',
        'rentPerSqft',
        'effectivePricePerSqft',
      ]) {
        assert.equal(
          forbiddenKey in parsed,
          false,
          `${label} serialized payload must not contain "${forbiddenKey}"`
        );
      }
      assert.ok(!json.includes('internalNotes'), `${label} payload must not contain internalNotes`);
    }

    // Headline fallback consistency
    const titleRes = resolvePublicListingTitle(
      { propertyType: 'APARTMENT', bedroomCount: 3, headline: 'Custom Editorial Title' },
      { name: 'Ballygunge' }
    );
    assert.equal(titleRes.title, 'Custom Editorial Title');
    assert.equal(titleRes.hasCustomHeadline, true);
    assert.equal(titleRes.structuredTitle, '3 BHK Apartment in Ballygunge');
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
