/**
 * Great Homes V2 — Phase 4A.2.3 Verification Suite
 * Project Amenities Integration & Tenant-Friendly Furnishing UI
 *
 * Runs strictly in-memory (NO Postgres / Neon / database writes).
 * Run with:
 *   NODE_ENV=test USE_POSTGRES=false PERSISTENCE_PROVIDER=memory npx tsx scripts/test-phase-4a23-project-amenities-and-furnishing-ui.ts
 */

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.USE_POSTGRES = 'false';
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.DATABASE_URL;

import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  amenityRepository,
  projectRepository,
} from '../src/infrastructure/repositories/projectProvider';
import { developerRepository } from '../src/infrastructure/repositories/developerProvider';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import { RentalService } from '../src/domain/projects/services/rentalService';
import { ResaleListingService } from '../src/domain/projects/services/resaleService';
import { RentalListingRepositoryMemory } from '../src/domain/projects/repositories/rentalRepository';
import { ResaleListingRepositoryMemory } from '../src/domain/projects/repositories/resaleRepository';
import {
  toResaleListingDetailViewModel,
  toRentalListingDetailViewModel,
  resolveSeparateAmenityGroups,
} from '../src/domain/projects/viewModels/listingDetailViewModel';
import {
  formatTenantFriendlyFurnishingCondition,
  formatTenantFriendlyFurnishingQuantity,
  groupFurnishingsForPublicDisplay,
} from '../src/domain/projects/formatters/publicPropertyFormatters';
import type { PublicResaleListingDto } from '../src/domain/projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../src/domain/projects/dto/rentalDto';
import type {
  AdminListingFurnishingDto,
  PublicListingFurnishingDto,
} from '../src/domain/furnishings/dto';
import { CustomerAuthProvider } from '../src/components/customer/CustomerAuthContext';
import { EnquiryProvider } from '../src/components/enquiry/EnquiryContext';
import { PropertyDetailLayout } from '../src/components/properties/detail/PropertyDetailLayout';
import { PropertyAmenitiesSection } from '../src/components/properties/detail/PropertyAmenitiesSection';
import { PropertyFurnishingInventorySection } from '../src/components/properties/detail/PropertyFurnishingInventorySection';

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

function makeBaseRentalDto(overrides: Partial<PublicRentalListingDto> = {}): PublicRentalListingDto {
  return {
    id: 'rent_4a23_1',
    slug: '3-bhk-apartment-loharuka-urban-vista-new-town',
    projectId: 'proj_loharuka',
    project: {
      id: 'proj_loharuka',
      name: 'Loharuka Urban Vista',
      slug: 'loharuka-urban-vista',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      developerName: 'Loharuka Group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Well-planned residential community in New Town.',
      reraVerified: true,
      amenities: [
        {
          id: 'am_pool',
          name: 'Swimming Pool',
          slug: 'swimming-pool',
          category: 'LIFESTYLE',
          icon: 'waves',
          isFeatured: true,
          sortOrder: 1,
        },
        {
          id: 'am_gym',
          name: 'Gymnasium',
          slug: 'gymnasium',
          category: 'FITNESS',
          icon: 'dumbbell',
          isFeatured: false,
          sortOrder: 2,
        },
        {
          id: 'am_club',
          name: 'Clubhouse',
          slug: 'clubhouse',
          category: 'COMMUNITY',
          icon: 'building-2',
          isFeatured: false,
          sortOrder: 3,
        },
      ],
    },
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1120,
    builtUpArea: 1380,
    superBuiltUpArea: 1560,
    plotArea: null,
    monthlyRent: 34000,
    maintenance: 3000,
    securityDeposit: 68000,
    furnishing: 'FULLY_FURNISHED',
    facing: 'EAST',
    floorCategory: 'MID_FLOOR',
    possession: 'READY_TO_MOVE',
    availabilityDate: null,
    leaseDuration: '11 Months',
    noticePeriod: '1 Month',
    description: 'Bright 3 BHK apartment overlooking landscaped gardens.',
    headline: '3 BHK Ready Apartment at Loharuka Urban Vista',
    bathroomCount: 2,
    balconyCount: 2,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 3,
    totalFloors: 14,
    isCornerPlot: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-03-10T10:00:00.000Z',
    amenities: [],
    media: [
      {
        id: 'rm_1',
        category: 'EXTERIOR',
        url: '/images/sample-rent.jpg',
        altText: 'Living room',
        caption: null,
        sortOrder: 1,
        isFeatured: true,
      },
    ],
    furnishings: [],
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-12T10:00:00.000Z',
    ...overrides,
  };
}

function makeBaseResaleDto(overrides: Partial<PublicResaleListingDto> = {}): PublicResaleListingDto {
  return {
    id: 'res_4a23_1',
    slug: '3-bhk-resale-loharuka-urban-vista',
    project: {
      id: 'proj_loharuka',
      name: 'Loharuka Urban Vista',
      slug: 'loharuka-urban-vista',
      location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
      developerName: 'Loharuka Group',
      status: 'READY_TO_MOVE',
      shortDescription: 'Well-planned residential community in New Town.',
      reraVerified: true,
      amenities: [
        {
          id: 'am_pool',
          name: 'Swimming Pool',
          slug: 'swimming-pool',
          category: 'LIFESTYLE',
          icon: 'waves',
          isFeatured: true,
          sortOrder: 1,
        },
        {
          id: 'am_power',
          name: 'Power Backup',
          slug: 'power-backup',
          category: 'INFRASTRUCTURE',
          icon: 'zap',
          isFeatured: false,
          sortOrder: 2,
        },
      ],
    },
    location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1150,
    builtUpArea: 1410,
    superBuiltUpArea: 1600,
    plotArea: null,
    askingPrice: 9200000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'SOUTH',
    floorCategory: 'HIGHER_FLOOR',
    possession: 'READY_TO_MOVE',
    possessionDate: null,
    description: 'Well-kept 3 BHK resale residence in Loharuka Urban Vista.',
    headline: '3 BHK Resale Home at Loharuka Urban Vista',
    bathroomCount: 2,
    balconyCount: 2,
    coveredParking: 1,
    openParking: 0,
    propertyAgeYears: 4,
    totalFloors: 14,
    isCornerPlot: null,
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    isVerified: true,
    verifiedAt: '2026-03-10T10:00:00.000Z',
    media: [
      {
        id: 'sm_1',
        mediaType: 'IMAGE',
        category: 'EXTERIOR',
        url: '/images/sample-resale.jpg',
        altText: 'Exterior',
        caption: null,
        sortOrder: 1,
        isFeatured: true,
      },
    ],
    amenities: [],
    furnishings: [],
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-12T10:00:00.000Z',
    ...overrides,
  };
}

const emptyDiscovery = {
  similarResale: [],
  similarRental: [],
  relatedProjects: [],
  locationInfo: null,
};

async function main() {
  console.log('\n=== PHASE 4A.2.3 — PROJECT AMENITIES & TENANT-FRIENDLY FURNISHING UI ===\n');

  const dev = await developerRepository.create({
    name: 'Loharuka Group',
    slug: 'loharuka-group-4a23',
    status: 'PUBLISHED',
  });

  const loc = await locationRepository.create({
    name: 'New Town',
    slug: 'new-town-4a23',
    type: 'LOCALITY',
  });

  const projectWithAmenities = await projectRepository.create({
    name: 'Loharuka Urban Vista',
    slug: 'loharuka-urban-vista-4a23',
    developerId: dev.id,
    locationId: loc.id,
    lifecycleStatus: 'PUBLISHED',
    status: 'READY_TO_MOVE',
    shortDescription: 'Well-planned residential community in New Town.',
  });

  const amPool = await amenityRepository.create({
    name: 'Swimming Pool',
    slug: 'swimming-pool-4a23',
    category: 'LIFESTYLE',
    icon: 'waves',
  });
  const amGym = await amenityRepository.create({
    name: 'Gymnasium',
    slug: 'gymnasium-4a23',
    category: 'FITNESS',
    icon: 'dumbbell',
  });
  const amClub = await amenityRepository.create({
    name: 'Clubhouse',
    slug: 'clubhouse-4a23',
    category: 'COMMUNITY',
    icon: 'building-2',
  });

  await amenityRepository.associateWithProject(projectWithAmenities.id, amPool.id, true, 1);
  await amenityRepository.associateWithProject(projectWithAmenities.id, amGym.id, false, 2);
  await amenityRepository.associateWithProject(projectWithAmenities.id, amClub.id, false, 3);
  const projectAmenitiesCount = 3;

  const rentalListingRepository = new RentalListingRepositoryMemory();
  const rentalService = new RentalService(rentalListingRepository);
  const resaleListingRepository = new ResaleListingRepositoryMemory();
  const resaleListingService = new ResaleListingService(resaleListingRepository);

  // 1. Project-linked rental with project amenities (End-to-end service -> ViewModel -> UI)
  await runTest('4A23-01: Project-linked rental loads canonical project amenities into "Amenities in This Project" without polluting listing amenities', async () => {
    const rentalRecord = await rentalListingRepository.create({
      slug: 'phase-4a23-project-linked-rental-test',
      projectId: projectWithAmenities.id,
      locationId: projectWithAmenities.locationId,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: 1120,
      builtUpArea: 1380,
      monthlyRent: 32000,
      maintenance: 2500,
      securityDeposit: 64000,
      furnishing: 'SEMI_FURNISHED',
      facing: 'EAST',
      floorCategory: 'MID_FLOOR',
      possession: 'READY_TO_MOVE',
      description: 'Project-linked rental listing with zero listing-level amenities.',
      listingPartyType: 'OWNER',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-03-10T00:00:00.000Z'),
    });

    const vm = await rentalService.getPublicListingDetailBySlugOrId(rentalRecord.slug!);
    assert.ok(vm, 'Rental detail view model must resolve');
    assert.equal(vm.amenities.length, 0, 'Project amenities must NEVER be copied into listing-level amenities');
    assert.equal(
      vm.projectAmenities.length,
      projectAmenitiesCount,
      'Canonical project amenities must be populated from parent project'
    );

    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: emptyDiscovery })
    );
    assert.ok(html.includes('Amenities in This Project'), 'Must render "Amenities in This Project"');
    assert.equal(
      html.includes('Amenities in This Property'),
      false,
      'Must hide "Amenities in This Property" when no listing-level amenities exist'
    );
    assert.ok(html.includes('>Amenities<'), 'Must display Amenities navigation tab when project amenities exist');
    assert.ok(html.includes(vm.projectAmenities[0].name), 'Must display actual canonical project amenity name');
  });

  // 2. Project-linked rental without project amenities
  await runTest('4A23-02: Project-linked rental without project amenities hides "Amenities in This Project" and never fabricates facilities', () => {
    const vm = toRentalListingDetailViewModel(
      makeBaseRentalDto({
        project: {
          id: 'proj_no_am',
          name: 'Quiet Residency',
          slug: 'quiet-residency',
          location: { id: 'loc_nt', name: 'New Town', slug: 'new-town', type: 'LOCALITY' },
          status: 'READY_TO_MOVE',
          amenities: [],
        },
        amenities: [],
      })
    );

    assert.equal(vm.projectAmenities.length, 0);
    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: emptyDiscovery })
    );

    assert.equal(html.includes('Amenities in This Project'), false, 'Must hide project amenities section when empty');
    assert.equal(html.includes('Amenities in This Property'), false, 'Must hide property amenities section when empty');
    assert.equal(html.includes('id="amenities"'), false, 'Must omit #amenities when both lists are empty');
    assert.equal(html.includes('>Amenities<'), false, 'Must hide Amenities tab when both lists are empty');
    assert.equal(html.includes('24x7 Security'), false, 'Must never fabricate generic amenities');
    assert.equal(html.includes('Power Backup'), false, 'Must never fabricate generic amenities');
  });

  // 3. Standalone rental without a project
  await runTest('4A23-03: Standalone rental without a project hides "Amenities in This Project" and shows listing amenities under "Amenities in This Property"', async () => {
    const standaloneRental = await rentalListingRepository.create({
      slug: 'phase-4a23-standalone-rental-test',
      projectId: null,
      locationId: projectWithAmenities.locationId,
      customLocalityDisplay: 'Salt Lake Sector II',
      propertyType: 'INDEPENDENT_HOUSE',
      typology: 'INDEPENDENT_HOUSE',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: 1450,
      monthlyRent: 42000,
      securityDeposit: 84000,
      furnishing: 'UNFURNISHED',
      facing: 'SOUTH',
      floorCategory: 'GROUND_FLOOR',
      possession: 'READY_TO_MOVE',
      description: 'Standalone independent residence in Salt Lake.',
      listingPartyType: 'OWNER',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-03-10T00:00:00.000Z'),
    });

    const vm = await rentalService.getPublicListingDetailBySlugOrId(standaloneRental.slug!);
    assert.ok(vm, 'Standalone rental must resolve');
    assert.equal(vm.project, null);
    assert.deepEqual(vm.projectAmenities, []);

    const standaloneWithListingAmenities = toRentalListingDetailViewModel(
      makeBaseRentalDto({
        projectId: null,
        project: null,
        amenities: [
          { id: 'am_lawn', name: 'Private Lawn', slug: 'private-lawn', category: 'OUTDOOR', icon: 'trees' },
        ],
      })
    );

    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, {
        listing: standaloneWithListingAmenities,
        discovery: emptyDiscovery,
      })
    );
    assert.equal(html.includes('Amenities in This Project'), false, 'Standalone listing must never show project amenities');
    assert.ok(html.includes('Amenities in This Property'), 'Standalone listing must show listing-level amenities');
    assert.ok(html.includes('Private Lawn'));
  });

  // 4. Listing-level amenities and project amenities shown separately
  await runTest('4A23-04: Listing-level amenities and project amenities render as distinct labelled sections', () => {
    const vm = toRentalListingDetailViewModel(
      makeBaseRentalDto({
        amenities: [
          {
            id: 'am_terrace',
            name: 'Private Terrace Garden',
            slug: 'private-terrace-garden',
            category: 'OUTDOOR',
            icon: 'trees',
          },
          {
            id: 'am_study_nook',
            name: 'Dedicated Home Office Nook',
            slug: 'dedicated-home-office-nook',
            category: 'LIFESTYLE',
            icon: 'laptop',
          },
        ],
      })
    );

    const html = renderToStaticMarkup(
      React.createElement(PropertyAmenitiesSection, {
        amenities: vm.amenities,
        projectAmenities: vm.projectAmenities,
        mode: 'RENTAL',
        projectName: vm.project?.name,
      })
    );

    const projectIdx = html.indexOf('Amenities in This Project');
    const propertyIdx = html.indexOf('Amenities in This Property');
    assert.ok(projectIdx > -1, 'Must render "Amenities in This Project"');
    assert.ok(propertyIdx > -1, 'Must render "Amenities in This Property"');
    assert.ok(projectIdx < propertyIdx, '"Amenities in This Project" precedes "Amenities in This Property"');
    assert.ok(html.includes('Swimming Pool'));
    assert.ok(html.includes('Gymnasium'));
    assert.ok(html.includes('Private Terrace Garden'));
    assert.ok(html.includes('Dedicated Home Office Nook'));
    assert.equal((html.match(/id="amenities"/g) || []).length, 1, 'Must maintain a single #amenities anchor');
  });

  // 5. No duplicate amenities across the two sections
  await runTest('4A23-05: Duplicate amenities across project and listing are strictly deduplicated by id, slug, and name', () => {
    const { projectAmenities, propertyAmenities } = resolveSeparateAmenityGroups(
      [
        { id: 'am_pool', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LIFESTYLE' },
        { id: 'other_id_1', name: 'gymnasium', slug: 'gymnasium-copy', category: 'FITNESS' },
        { id: 'other_id_2', name: 'Club House Duplicate', slug: 'clubhouse', category: 'COMMUNITY' },
        { id: 'am_unique', name: 'Private Balcony Deck', slug: 'private-balcony-deck', category: 'OUTDOOR' },
        { id: 'am_unique_dup', name: 'Private Balcony Deck', slug: 'private-balcony-deck-2', category: 'OUTDOOR' },
      ],
      [
        { id: 'am_pool', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LIFESTYLE', isFeatured: true },
        { id: 'am_gym', name: 'Gymnasium', slug: 'gymnasium', category: 'FITNESS' },
        { id: 'am_club', name: 'Clubhouse', slug: 'clubhouse', category: 'COMMUNITY' },
      ]
    );

    assert.equal(projectAmenities.length, 3);
    assert.equal(propertyAmenities.length, 1, 'Only truly unique listing amenity should remain');
    assert.equal(propertyAmenities[0].name, 'Private Balcony Deck');

    // When ALL listing amenities duplicate project amenities, "Amenities in This Property" must hide
    const htmlAllDup = renderToStaticMarkup(
      React.createElement(PropertyAmenitiesSection, {
        amenities: [
          { id: 'am_pool', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LIFESTYLE' },
        ],
        projectAmenities: [
          { id: 'am_pool', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LIFESTYLE' },
          { id: 'am_gym', name: 'Gymnasium', slug: 'gymnasium', category: 'FITNESS' },
        ],
        mode: 'RENTAL',
        projectName: 'Loharuka Urban Vista',
      })
    );
    assert.ok(htmlAllDup.includes('Amenities in This Project'));
    assert.equal(htmlAllDup.includes('Amenities in This Property'), false);
    assert.equal((htmlAllDup.match(/Swimming Pool/g) || []).length, 1, 'Swimming Pool must appear strictly once');
  });

  // 6. Resale behaviour remains correct
  await runTest('4A23-06: Resale listings also surface canonical project amenities and preserve canonical A-I section hierarchy', async () => {
    const resaleRecord = await resaleListingRepository.create({
      slug: 'phase-4a23-project-linked-resale-test',
      projectId: projectWithAmenities.id,
      locationId: projectWithAmenities.locationId,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: 1180,
      askingPrice: 9600000,
      furnishing: 'SEMI_FURNISHED',
      facing: 'SOUTH',
      floorCategory: 'HIGHER_FLOOR',
      possession: 'READY_TO_MOVE',
      description: 'Project-linked resale listing.',
      listingPartyType: 'OWNER',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-03-10T00:00:00.000Z'),
    });

    const vm = await resaleListingService.getPublicListingDetailBySlugOrId(resaleRecord.slug!);
    assert.ok(vm, 'Resale detail view model must resolve');
    assert.equal(vm.mode, 'RESALE');
    assert.equal(vm.amenities.length, 0, 'Listing-level resale amenities must stay untouched');
    assert.equal(vm.projectAmenities.length, projectAmenitiesCount);

    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: emptyDiscovery })
    );
    assert.ok(html.includes('Amenities in This Project'));
    assert.equal(html.includes('Amenities in This Property'), false);
    assert.equal(html.includes('id="rental-terms"'), false, 'Resale must never render Rental Terms');
    assert.ok(html.indexOf('id="overview"') < html.indexOf('id="specifications"'));
    assert.ok(html.indexOf('id="specifications"') < html.indexOf('id="amenities"'));
    assert.ok(html.indexOf('id="amenities"') < html.indexOf('id="location"'));
  });

  // 7. Empty furnishing inventory is hidden
  await runTest('4A23-07: Empty furnishing inventory hides "What\'s Included in This Home" even when FULLY_FURNISHED or SEMI_FURNISHED', () => {
    for (const status of ['FULLY_FURNISHED', 'SEMI_FURNISHED'] as const) {
      const vm = toRentalListingDetailViewModel(
        makeBaseRentalDto({
          furnishing: status,
          furnishings: [],
        })
      );
      const sectionHtml = renderToStaticMarkup(
        React.createElement(PropertyFurnishingInventorySection, {
          furnishings: vm.furnishings,
          groupedFurnishings: vm.groupedFurnishings,
          totalCount: vm.furnishings.length,
          mode: 'RENTAL',
        })
      );
      assert.equal(sectionHtml, '', `Empty inventory for ${status} must render nothing`);

      const layoutHtml = renderWithProviders(
        React.createElement(PropertyDetailLayout, { listing: vm, discovery: emptyDiscovery })
      );
      assert.equal(layoutHtml.includes('id="furnishings"'), false);
      assert.equal(layoutHtml.includes("What&#x27;s Included in This Home"), false);
      assert.equal(layoutHtml.includes('>Furnishings<'), false);
    }
  });

  // 8. Furnishing items, friendly categories, icons, and decimal quantities render accurately
  await runTest('4A23-08: Furnishing items group into friendly categories with icons, accurate plain-language & decimal quantities, and strip internalNotes', () => {
    const sampleFurnishings: Array<PublicListingFurnishingDto | AdminListingFurnishingDto> = [
      {
        id: 'f_sofa',
        furnishingItemId: 'item_sofa',
        name: 'Sofa',
        slug: 'sofa',
        category: 'FURNITURE',
        icon: 'sofa',
        quantity: 1,
        unit: 'SET',
        brand: 'Urban Ladder',
        condition: 'GOOD',
        specification: '5-seater L-shaped fabric sofa',
        sortOrder: 1,
        internalNotes: 'SECRET_PURCHASE_RECEIPT_01',
      } as AdminListingFurnishingDto,
      {
        id: 'f_ac',
        furnishingItemId: 'item_ac',
        name: 'Air Conditioner',
        slug: 'air-conditioner',
        category: 'APPLIANCES',
        icon: 'snowflake',
        quantity: 2,
        unit: 'UNIT',
        brand: 'Daikin',
        condition: 'NEW',
        specification: '1.5 Ton 5-Star Inverter Split',
        sortOrder: 2,
      },
      {
        id: 'f_bed',
        furnishingItemId: 'item_bed',
        name: 'Bed',
        slug: 'bed',
        category: 'FURNITURE',
        icon: 'bed-double',
        quantity: 2,
        unit: 'UNIT',
        brand: 'Godrej Interio',
        condition: 'GOOD',
        specification: 'Queen size with hydraulic storage',
        sortOrder: 3,
      },
      {
        id: 'f_wardrobe',
        furnishingItemId: 'item_wardrobe',
        name: 'Wardrobe',
        slug: 'wardrobe',
        category: 'FURNITURE',
        icon: 'door-closed',
        quantity: 12.5,
        unit: 'RUNNING_FT',
        brand: null,
        condition: 'GOOD',
        specification: 'Sliding laminate shutters',
        sortOrder: 4,
      },
      {
        id: 'f_kitchen',
        furnishingItemId: 'item_kitchen',
        name: 'Modular Kitchen',
        slug: 'modular-kitchen',
        category: 'KITCHEN_BATH_FIXTURES',
        icon: 'chef-hat',
        quantity: 1,
        unit: 'SET',
        brand: 'Hettich',
        condition: 'NEW',
        specification: 'Parallel layout with soft-close drawers',
        sortOrder: 5,
      },
      {
        id: 'f_geyser',
        furnishingItemId: 'item_geyser',
        name: 'Geyser',
        slug: 'geyser',
        category: 'ELECTRICAL_FITTINGS',
        icon: 'thermometer',
        quantity: 2,
        unit: 'UNIT',
        brand: 'AO Smith',
        condition: 'GOOD',
        specification: '25L storage heater',
        sortOrder: 6,
      },
      {
        id: 'f_curtains',
        furnishingItemId: 'item_curtains',
        name: 'Curtains',
        slug: 'curtains',
        category: 'INTERIOR_FINISHES',
        icon: 'panel-left',
        quantity: 3,
        unit: 'PAIR',
        brand: null,
        condition: 'FAIR',
        specification: 'Blackout living and bedroom drapes',
        sortOrder: 7,
      },
      {
        id: 'f_ceiling',
        furnishingItemId: 'item_ceiling',
        name: 'False Ceiling',
        slug: 'false-ceiling',
        category: 'INTERIOR_FINISHES',
        icon: 'layers',
        quantity: 120.5,
        unit: 'SQ_FT',
        brand: null,
        condition: null,
        specification: null,
        sortOrder: 8,
      },
      {
        id: 'f_custom',
        furnishingItemId: 'item_custom',
        name: 'Custom Wall Alcove',
        slug: 'custom-wall-alcove',
        category: 'INTERIOR_FINISHES',
        icon: 'nonexistent-icon-key',
        quantity: 1,
        unit: 'UNIT',
        brand: null,
        condition: null,
        specification: null,
        sortOrder: 9,
      },
    ];

    const groups = groupFurnishingsForPublicDisplay(sampleFurnishings as PublicListingFurnishingDto[]);
    assert.deepEqual(
      groups.map((g) => g.categoryLabel),
      ['Furniture', 'Appliances', 'Bedroom', 'Kitchen', 'Bathroom', 'Other']
    );

    const html = renderToStaticMarkup(
      React.createElement(PropertyFurnishingInventorySection, {
        furnishings: sampleFurnishings as PublicListingFurnishingDto[],
        totalCount: sampleFurnishings.length,
        mode: 'RENTAL',
      })
    );

    assert.ok(html.includes('What&#x27;s Included in This Home'));
    assert.ok(html.includes('Furniture and appliances available with this property.'));
    assert.ok(html.includes('1 set'));
    assert.ok(html.includes('2 included'));
    assert.ok(html.includes('1 included'));
    assert.ok(html.includes('3 pairs'));
    assert.ok(html.includes('12.5 running ft.'), 'Must preserve decimal running ft. quantities');
    assert.ok(html.includes('120.5 sq. ft.'), 'Must preserve decimal sq. ft. quantities');
    assert.ok(html.includes('Urban Ladder'));
    assert.ok(html.includes('Daikin'));
    assert.ok(html.includes('Custom Wall Alcove'));
    // Every item must render an SVG Lucide icon (including fallback for nonexistent icon key)
    const svgCount = (html.match(/<svg\b/g) || []).length;
    assert.ok(svgCount >= sampleFurnishings.length, `Expected at least ${sampleFurnishings.length} Lucide icons, found ${svgCount}`);
    // Strict internalNotes privacy check
    assert.equal(html.includes('SECRET_PURCHASE_RECEIPT_01'), false);
    assert.equal(html.includes('internalNotes'), false);
  });

  // 9. Technical enums are never exposed publicly; NEEDS_ATTENTION renders honest description
  await runTest('4A23-09: Technical enums (UNIT, PAIR, SET, SQ_FT, RUNNING_FT, NEEDS_ATTENTION) never appear publicly', () => {
    assert.equal(formatTenantFriendlyFurnishingQuantity(1, 'UNIT'), '1 included');
    assert.equal(formatTenantFriendlyFurnishingQuantity(2, 'UNIT'), '2 included');
    assert.equal(formatTenantFriendlyFurnishingQuantity(1, 'PAIR'), '1 pair');
    assert.equal(formatTenantFriendlyFurnishingQuantity(2, 'PAIR'), '2 pairs');
    assert.equal(formatTenantFriendlyFurnishingQuantity(1, 'SET'), '1 set');
    assert.equal(formatTenantFriendlyFurnishingQuantity(2, 'SET'), '2 sets');
    assert.equal(formatTenantFriendlyFurnishingQuantity(45.5, 'SQ_FT'), '45.5 sq. ft.');
    assert.equal(formatTenantFriendlyFurnishingQuantity(8.25, 'RUNNING_FT'), '8.25 running ft.');

    const needsAttn = formatTenantFriendlyFurnishingCondition('NEEDS_ATTENTION');
    assert.ok(needsAttn, 'NEEDS_ATTENTION must not be hidden');
    assert.equal(needsAttn.tone, 'attention');
    assert.equal(needsAttn.label.includes('NEEDS_ATTENTION'), false);
    assert.ok(needsAttn.label.toLowerCase().includes('maintenance'), 'Must show honest human-readable condition');

    const furnishingsWithNeedsAttn: PublicListingFurnishingDto[] = [
      {
        id: 'f_wm',
        furnishingItemId: 'item_wm',
        name: 'Washing Machine',
        slug: 'washing-machine',
        category: 'APPLIANCES',
        icon: 'washing-machine',
        quantity: 1,
        unit: 'UNIT',
        brand: 'LG',
        condition: 'NEEDS_ATTENTION',
        specification: '6.5 kg front load',
        sortOrder: 1,
      },
      {
        id: 'f_chimney',
        furnishingItemId: 'item_chimney',
        name: 'Kitchen Chimney',
        slug: 'kitchen-chimney',
        category: 'KITCHEN_BATH_FIXTURES',
        icon: 'air-vent',
        quantity: 1,
        unit: 'UNIT',
        brand: 'Faber',
        condition: 'FAIR',
        specification: '1200 m3/hr suction',
        sortOrder: 2,
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(PropertyFurnishingInventorySection, {
        furnishings: furnishingsWithNeedsAttn,
        totalCount: furnishingsWithNeedsAttn.length,
        mode: 'RENTAL',
      })
    );

    // Strip HTML attributes to inspect visible text and also verify raw enum strings don't appear in text
    const textOnly = html.replace(/<[^>]+>/g, ' ');
    for (const rawEnum of [
      'NEEDS_ATTENTION',
      'SQ_FT',
      'RUNNING_FT',
      'ELECTRICAL_FITTINGS',
      'KITCHEN_BATH_FIXTURES',
      'INTERIOR_FINISHES',
      'UNIT',
      'PAIR',
      'SET',
    ]) {
      assert.equal(
        new RegExp(`\\b${rawEnum}\\b`).test(textOnly),
        false,
        `Raw technical enum "${rawEnum}" must never appear in public text`
      );
    }

    assert.ok(textOnly.includes('Minor maintenance needed'), 'Must truthfully surface condition for NEEDS_ATTENTION');
    assert.ok(textOnly.includes('1 included'));
  });

  // 10. Responsive layout & existing functionality remain intact
  await runTest('4A23-10: Responsive 360px/390px/430px grid guards, overflow protection, and Enquiry/Save/Share/WhatsApp actions remain intact', () => {
    const vm = toRentalListingDetailViewModel(
      makeBaseRentalDto({
        furnishings: [
          {
            id: 'f_fridge',
            furnishingItemId: 'item_fridge',
            name: 'Refrigerator',
            slug: 'refrigerator',
            category: 'APPLIANCES',
            icon: 'refrigerator',
            quantity: 1,
            unit: 'UNIT',
            brand: 'Samsung',
            condition: 'GOOD',
            specification: '324L Frost Free Double Door',
            sortOrder: 1,
          },
          {
            id: 'f_dining',
            furnishingItemId: 'item_dining',
            name: 'Dining Table',
            slug: 'dining-table',
            category: 'FURNITURE',
            icon: 'utensils',
            quantity: 1,
            unit: 'SET',
            brand: 'Pepperfry',
            condition: 'GOOD',
            specification: '6-seater solid sheesham wood',
            sortOrder: 2,
          },
        ],
      })
    );

    const html = renderWithProviders(
      React.createElement(PropertyDetailLayout, { listing: vm, discovery: emptyDiscovery })
    );

    // Responsive overflow & 3-column desktop / 2-column mobile card grid guards
    assert.ok(html.includes('overflow-x-clip'), 'Main container must prevent horizontal overflow');
    assert.ok(
      html.includes('grid-cols-1 min-[360px]:grid-cols-2 md:grid-cols-3'),
      'Furnishing cards must use 3-column desktop/tablet and 2-column mobile grid with 1-col fallback'
    );
    assert.ok(
      html.includes('rounded-full bg-[#FFF1ED]') && html.includes('text-[#F15B40]'),
      'Furnishing items must use circular warm-coral icon backgrounds with #F15B40 coral icons'
    );
    assert.ok(html.includes('min-w-0') && html.includes('break-words'), 'Cards must protect against text overflow');
    assert.ok(html.includes('min-h-[44px]'), 'Touch targets must preserve >= 44px height');

    // Existing conversion & navigation functionality preserved
    assert.ok(html.includes('Schedule a Site Visit'));
    assert.ok(html.includes('Enquire About This Property'));
    assert.ok(html.includes('Request a Call'));
    assert.ok(html.includes('WhatsApp'));
    assert.ok(html.includes('Share'));
    assert.ok(html.includes('Amenities in This Project'));
    assert.ok(html.includes('What&#x27;s Included in This Home'));

    // Resale ViewModel check too
    const resaleVm = toResaleListingDetailViewModel(makeBaseResaleDto());
    const serialized = JSON.stringify({ resaleVm, rentalVm: vm });
    for (const forbidden of ['ownerPhone', 'ownerEmail', 'brokerPhone', 'internalNotes', 'privatePhone']) {
      assert.equal(serialized.includes(forbidden), false, `Serialized payload must never expose ${forbidden}`);
    }
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error running Phase 4A.2.3 tests:', err);
  process.exit(1);
});
