import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  canViewFurnishingInternalNotes,
  canViewListingPrivateContacts,
  scopeAdminFurnishingsForRole,
  scopeAdminRentalDtoForRole,
  scopeAdminResaleDtoForRole,
} from '../src/domain/projects/adminListingPrivacy';
import type { AdminResaleListingDto } from '../src/domain/projects/dto/resaleDto';
import type { AdminRentalListingDto } from '../src/domain/projects/dto/rentalDto';
import type { AdminListingFurnishingDto } from '../src/domain/furnishings/dto';
import {
  buildPropertySpecificationsList,
  formatBhkAndConfig,
  formatZeroAwareCurrency,
  groupAmenitiesByCategory,
  groupFurnishingsByCategory,
  MISSING_VALUE_LABEL,
  normalizeMediaGalleryItems,
  resolveListingDetailHeadline,
} from '../src/components/admin/listings/listingDetailFormatters';
import { AdminListingOverviewCard } from '../src/components/admin/listings/detail/AdminListingOverviewCard';
import { AdminListingSpecificationsCard } from '../src/components/admin/listings/detail/AdminListingSpecificationsCard';
import { AdminListingPricingCard } from '../src/components/admin/listings/detail/AdminListingPricingCard';
import { AdminListingAmenitiesSection } from '../src/components/admin/listings/detail/AdminListingAmenitiesSection';
import { AdminListingFurnishingInventorySection } from '../src/components/admin/listings/detail/AdminListingFurnishingInventorySection';
import { AdminListingMediaGallerySection } from '../src/components/admin/listings/detail/AdminListingMediaGallerySection';
import { AdminListingLocationProjectCard } from '../src/components/admin/listings/detail/AdminListingLocationProjectCard';
import { AdminListingOwnerPartnerCard } from '../src/components/admin/listings/detail/AdminListingOwnerPartnerCard';
import { ResaleListingService } from '../src/domain/projects/services/resaleService';
import { RentalService } from '../src/domain/projects/services/rentalService';
import { ResaleListingRepositoryMemory } from '../src/domain/projects/repositories/resaleRepository';
import { RentalListingRepositoryMemory } from '../src/domain/projects/repositories/rentalRepository';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';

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

const SAMPLE_FURNISHINGS: AdminListingFurnishingDto[] = [
  {
    id: 'lf_1',
    furnishingItemId: 'item_ac',
    name: 'Split Air Conditioner',
    slug: 'split-ac',
    category: 'APPLIANCES',
    icon: 'wind',
    quantity: 3,
    unit: 'UNIT',
    brand: 'Daikin',
    condition: 'EXCELLENT',
    specification: '1.5 Ton Inverter',
    sortOrder: 10,
    allowedUnits: ['UNIT', 'TON'],
    defaultUnit: 'UNIT',
    isItemActive: true,
    internalNotes: 'SECRET_STAFF_NOTE_WARRANTY_EXPIRES_SOON',
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-12T10:00:00.000Z',
  },
  {
    id: 'lf_2',
    furnishingItemId: 'item_bed',
    name: 'King Size Bed',
    slug: 'king-bed',
    category: 'FURNITURE',
    icon: 'bed',
    quantity: 2,
    unit: 'SET',
    brand: null,
    condition: 'GOOD',
    specification: 'With hydraulic storage',
    sortOrder: 20,
    allowedUnits: ['SET', 'UNIT'],
    defaultUnit: 'SET',
    isItemActive: true,
    internalNotes: 'CONFIDENTIAL_OWNER_INVOICE_REF_9921',
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-12T10:00:00.000Z',
  },
];

function makeSampleResaleDto(overrides: Partial<AdminResaleListingDto> = {}): AdminResaleListingDto {
  return {
    id: 'resale_3b_001',
    slug: 'south-facing-3-bhk-new-town',
    projectId: 'proj_001',
    project: {
      id: 'proj_001',
      name: 'Merlin Crest',
      slug: 'merlin-crest',
      developerName: 'Merlin Group',
      status: 'READY_TO_MOVE',
      reraVerified: true,
      location: { id: 'loc_nt', name: 'New Town Action Area I', slug: 'new-town', type: 'LOCALITY' },
    },
    projectConfigurationId: 'cfg_001',
    projectConfiguration: {
      id: 'cfg_001',
      name: 'Tower A Grande',
      bhk: 3.5,
      typology: 'APARTMENT',
    },
    location: { id: 'loc_nt', name: 'New Town Action Area I', slug: 'new-town', type: 'LOCALITY' },
    locationId: null,
    latitude: 22.5812,
    longitude: 88.4581,
    geometry: null,
    customLocalityDisplay: null,
    customProjectDisplay: null,
    propertyType: 'VILLA',
    typology: 'VILLA',
    configuration: '3.5 BHK Study',
    bedroomCount: 3.5,
    carpetArea: 1850,
    builtUpArea: 2150,
    superBuiltUpArea: 2450,
    plotArea: 2800,
    askingPrice: 24500000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'SOUTH_EAST',
    floorCategory: 'GROUND_FLOOR',
    possession: 'READY_TO_MOVE',
    possessionDate: '2026-06-15T00:00:00.000Z',
    description: 'Corner villa with landscaped lawn and solar backup.',
    listingParty: { type: 'OWNER', label: 'Owner Listed' },
    listingPartyType: 'OWNER',
    listingPartyDisplayName: 'Direct Owner Desk',
    contactAccessGranted: true,
    ownerName: 'Subhajit Chatterjee',
    ownerPhone: '+919830011223',
    ownerEmail: 'subhajit.owner@example.com',
    brokerName: null,
    brokerPhone: null,
    brokerEmail: null,
    privatePhone: '+919830099887',
    privateEmail: 'subhajit.private@example.com',
    internalNotes: 'OWNER_SENSITIVE_NEGOTIATION_FLOOR_2_3_CR',
    source: 'DIRECT_WALKIN',
    crmId: 'CRM-RES-8841',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
    verifiedAt: '2026-02-01T08:30:00.000Z',
    verifiedBy: 'Great Homes Verification Desk',
    media: [
      {
        id: 'm_2',
        mediaType: 'IMAGE',
        category: 'INTERIOR',
        url: 'https://cdn.greathomes.test/interior.webp',
        altText: 'Living room',
        caption: 'Sunlit living room',
        sortOrder: 2,
        isFeatured: false,
      },
      {
        id: 'm_1',
        mediaType: 'IMAGE',
        category: 'EXTERIOR',
        url: 'https://cdn.greathomes.test/exterior.webp',
        altText: 'Villa facade',
        caption: 'Front elevation',
        sortOrder: 0,
        isFeatured: true,
      },
      {
        id: 'm_3',
        mediaType: 'VIDEO',
        category: 'WALKTHROUGH',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        altText: 'Villa walkthrough',
        caption: 'Full HD walkthrough',
        sortOrder: 1,
        isFeatured: false,
      },
    ],
    amenities: [
      { id: 'am_1', name: 'Swimming Pool', slug: 'swimming-pool', category: 'LEISURE', icon: 'waves' },
      { id: 'am_2', name: '24x7 Security', slug: '24x7-security', category: 'SAFETY', icon: 'shield' },
      { id: 'am_3', name: 'Clubhouse', slug: 'clubhouse', category: 'LEISURE', icon: 'building' },
    ],
    furnishings: SAMPLE_FURNISHINGS,
    legacyWarnings: [],
    bathroomCount: 4,
    balconyCount: 0,
    coveredParking: 2,
    openParking: 0,
    propertyAgeYears: 0,
    totalFloors: 2,
    isCornerPlot: false,
    headline: 'Sunlit South-East 3.5 BHK Villa in New Town',
    createdAt: '2026-01-15T09:00:00.000Z',
    updatedAt: '2026-02-05T11:30:00.000Z',
    ...overrides,
  };
}

function makeSampleRentalDto(overrides: Partial<AdminRentalListingDto> = {}): AdminRentalListingDto {
  return {
    id: 'rent_3b_001',
    slug: '2-bhk-salt-lake-sector-2',
    projectId: null,
    project: null,
    projectConfigurationId: null,
    projectConfiguration: null,
    location: { id: 'loc_sl', name: 'Salt Lake Sector II', slug: 'salt-lake-sec-2', type: 'LOCALITY' },
    locationId: 'loc_sl',
    latitude: null,
    longitude: null,
    geometry: null,
    customLocalityDisplay: 'Near Karunamoyee Metro',
    customProjectDisplay: 'Greenwood Residency',
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    configuration: null,
    bedroomCount: 2,
    carpetArea: 920,
    builtUpArea: 1120,
    superBuiltUpArea: null,
    plotArea: null,
    monthlyRent: 32000,
    maintenance: 0,
    securityDeposit: 0,
    furnishing: 'FULLY_FURNISHED',
    facing: 'EAST',
    floorCategory: 'MID_FLOOR',
    possession: 'AVAILABLE_FROM_DATE',
    availabilityDate: '2026-05-01T00:00:00.000Z',
    leaseDuration: null,
    noticePeriod: null,
    description: null,
    listingParty: { type: 'BROKER', label: 'Listing Partner' },
    listingPartyType: 'BROKER',
    listingPartyDisplayName: 'Bengal Prime Associates',
    contactAccessGranted: true,
    lifecycleStatus: 'APPROVED',
    verificationStatus: 'UNVERIFIED',
    isVerified: false,
    verifiedAt: null,
    verifiedBy: null,
    ownerName: null,
    ownerPhone: null,
    ownerEmail: null,
    brokerName: 'Arindam Bose',
    brokerPhone: '+919831122334',
    brokerEmail: 'arindam.partner@example.com',
    privatePhone: null,
    privateEmail: null,
    internalNotes: 'PARTNER_COMMISSION_ONE_MONTH_STANDARD',
    source: 'PARTNER_PORTAL',
    crmId: 'CRM-RENT-442',
    amenities: [],
    media: [],
    furnishings: [],
    legacyWarnings: [],
    bathroomCount: 2,
    balconyCount: 1,
    coveredParking: 0,
    openParking: 1,
    propertyAgeYears: 6,
    totalFloors: 12,
    isCornerPlot: null,
    headline: null,
    createdAt: '2026-01-20T09:00:00.000Z',
    updatedAt: '2026-02-02T14:00:00.000Z',
    ...overrides,
  };
}

async function main() {
  console.log('\n=== PHASE 3B: ADMIN LISTING DETAIL PAGES TEST SUITE ===');

  console.log('\n1. Resale Detail Page Rendering & Zero/False/Null Fidelity');
  await runTest('renders Resale Overview, Specifications, Pricing, Location, and Owner cards cleanly', () => {
    const resale = makeSampleResaleDto();

    const overviewHtml = renderToStaticMarkup(
      React.createElement(AdminListingOverviewCard, {
        listing: resale,
        mode: 'RESALE',
        allowedTransitions: ['PAUSED', 'SOLD_RENTED', 'ARCHIVED'],
        actionLoading: false,
        canVerify: true,
        canTransition: true,
        canDelete: true,
        onVerificationToggle: () => undefined,
        onRequestTransition: () => undefined,
        onRequestDelete: () => undefined,
      })
    );
    assert.ok(overviewHtml.includes('Sunlit South-East 3.5 BHK Villa in New Town'));
    assert.ok(overviewHtml.includes('resale_3b_001'));
    assert.ok(overviewHtml.includes('Merlin Crest'));
    assert.ok(overviewHtml.includes('3.5 BHK · Tower A Grande'));
    assert.ok(overviewHtml.includes('New Town Action Area I'));

    const specsHtml = renderToStaticMarkup(
      React.createElement(AdminListingSpecificationsCard, { listing: resale })
    );
    assert.ok(specsHtml.includes('1,850 sq.ft.'), 'Carpet Area should render');
    assert.ok(specsHtml.includes('2,150 sq.ft.'), 'Built-up Area should render');
    assert.ok(specsHtml.includes('2,450 sq.ft.'), 'Super Built-up Area should render');
    assert.ok(specsHtml.includes('2,800 sq.ft.'), 'Plot Area should render on Villa');
    assert.ok(specsHtml.includes('4 Bathrooms'), 'Bathroom count should render');
    assert.ok(specsHtml.includes('0 Balconies'), 'Zero balconies must render explicitly as 0');
    assert.ok(specsHtml.includes('2 Covered Slots'), 'Covered parking should render');
    assert.ok(specsHtml.includes('0 Open'), 'Zero open parking must render explicitly as 0');
    assert.ok(specsHtml.includes('0 Years (New)'), 'Zero property age must render explicitly as 0');
    assert.ok(specsHtml.includes('2 Floors'), 'Total floors should render');
    assert.ok(specsHtml.includes('>No<'), 'isCornerPlot=false must render explicitly as No');

    const pricingHtml = renderToStaticMarkup(
      React.createElement(AdminListingPricingCard, { mode: 'RESALE', resaleListing: resale })
    );
    assert.ok(pricingHtml.includes('₹2.45 Cr'), 'Expected price formatted cleanly');
    assert.ok(pricingHtml.includes('₹2,45,00,000'), 'Exact rupee amount shown');
    assert.ok(pricingHtml.includes('Not recorded'), 'Does not fabricate price per sq.ft.');

    const locHtml = renderToStaticMarkup(
      React.createElement(AdminListingLocationProjectCard, {
        listing: resale,
        canUpdateLinkage: true,
        actionLoading: false,
        onOpenLinkProject: () => undefined,
        onUnlinkProject: () => undefined,
      })
    );
    assert.ok(locHtml.includes('Merlin Crest'));
    assert.ok(locHtml.includes('Merlin Group'));
    assert.ok(locHtml.includes('Stored Location Map Preview'));
  });

  console.log('\n2. Rental Detail Page Rendering & Null vs Zero Distinction');
  await runTest('renders Rental Pricing/Lease terms with 0 preserved and null never fabricated into defaults', () => {
    const rental = makeSampleRentalDto();

    const overviewHtml = renderToStaticMarkup(
      React.createElement(AdminListingOverviewCard, {
        listing: rental,
        mode: 'RENTAL',
        allowedTransitions: ['PUBLISHED', 'DRAFT'],
        actionLoading: false,
        canVerify: false,
        canTransition: false,
        canDelete: false,
        onVerificationToggle: () => undefined,
        onRequestTransition: () => undefined,
        onRequestDelete: () => undefined,
      })
    );
    assert.ok(overviewHtml.includes('2 BHK Apartment for Rent'));
    assert.ok(overviewHtml.includes('Salt Lake Sector II'));
    assert.ok(!overviewHtml.includes('Verify Listing'), 'Hides Verify button when canVerify=false');

    const pricingHtml = renderToStaticMarkup(
      React.createElement(AdminListingPricingCard, { mode: 'RENTAL', rentalListing: rental })
    );
    assert.ok(pricingHtml.includes('₹32,000 / month'), 'Monthly rent rendered');
    assert.ok(pricingHtml.includes('₹0 / month'), 'maintenance=0 must render as ₹0 / month, not Included');
    assert.ok(pricingHtml.includes('Zero deposit specified'), 'securityDeposit=0 must render explicitly as ₹0');
    assert.ok(!pricingHtml.includes('11 Months'), 'Must NOT fabricate 11 Months when leaseDuration is null');
    assert.ok(!pricingHtml.includes('1 Month'), 'Must NOT fabricate 1 Month when noticePeriod is null');
    assert.ok(!pricingHtml.includes('Included'), 'Must NOT fabricate Included when maintenance is 0/null');
    assert.ok(pricingHtml.includes(MISSING_VALUE_LABEL), 'Null lease terms show Not specified');

    // Also test maintenance=null and securityDeposit=null explicitly
    const nullRental = makeSampleRentalDto({
      maintenance: null,
      securityDeposit: null,
      availabilityDate: null,
    });
    const nullPricingHtml = renderToStaticMarkup(
      React.createElement(AdminListingPricingCard, { mode: 'RENTAL', rentalListing: nullRental })
    );
    assert.ok(!nullPricingHtml.includes('Immediate'), 'Must NOT fabricate Immediate when availabilityDate is null');
    assert.ok(!nullPricingHtml.includes('₹0'), 'Null maintenance/deposit must NOT display as ₹0');

    // Map preview must NOT render when coordinates are null
    const locHtml = renderToStaticMarkup(
      React.createElement(AdminListingLocationProjectCard, {
        listing: rental,
        canUpdateLinkage: false,
        actionLoading: false,
        onOpenLinkProject: () => undefined,
        onUnlinkProject: () => undefined,
      })
    );
    assert.ok(!locHtml.includes('Stored Location Map Preview'), 'No map preview when coordinates missing');
    assert.ok(locHtml.includes('Near Karunamoyee Metro'));
    assert.ok(locHtml.includes('Greenwood Residency'));
  });

  console.log('\n3. Plot & Studio Empty/Null Handling & Faithful Stored-Value Display');
  await runTest('handles PLOT and STUDIO listings cleanly without "null BHK PLOT" and preserves legacy values', () => {
    const plotListing = makeSampleResaleDto({
      propertyType: 'PLOT',
      typology: 'PLOT',
      bedroomCount: null,
      configuration: null,
      headline: null,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: 3200,
      bathroomCount: null,
      balconyCount: null,
      coveredParking: null,
      openParking: null,
      propertyAgeYears: null,
      totalFloors: null,
      floorCategory: null,
      furnishing: null,
      isCornerPlot: true,
      project: null,
      projectId: null,
      projectConfigurationId: null,
      projectConfiguration: null,
    });

    const headlineInfo = resolveListingDetailHeadline(plotListing, 'RESALE');
    assert.equal(headlineInfo.primaryHeadline, 'Residential Plot (3,200 sq.ft.)');
    assert.ok(!headlineInfo.primaryHeadline.includes('null'));

    const bhkInfo = formatBhkAndConfig(plotListing);
    assert.equal(bhkInfo.applicable, false);

    const plotSpecs = buildPropertySpecificationsList(plotListing);
    const keys = plotSpecs.map((s) => s.key);
    assert.ok(keys.includes('plotArea'));
    assert.ok(keys.includes('isCornerPlot'));
    assert.ok(keys.includes('facing'));
    assert.ok(keys.includes('possession'));
    assert.ok(!keys.includes('carpetArea'), 'PLOT omits Carpet Area');
    assert.ok(!keys.includes('bathroomCount'), 'PLOT omits null Bathroom Count');
    assert.ok(!keys.includes('totalFloors'), 'PLOT omits null Total Floors');

    // Legacy dual-link preservation check
    const legacyDual = makeSampleResaleDto({
      locationId: 'loc_legacy_standalone',
      legacyWarnings: ['LEGACY_PROJECT_LOCATION_CONFLICT', 'LEGACY_NULL_CARPET_AREA'],
      carpetArea: null,
    });
    const legacyLocHtml = renderToStaticMarkup(
      React.createElement(AdminListingLocationProjectCard, {
        listing: legacyDual,
        canUpdateLinkage: false,
        actionLoading: false,
        onOpenLinkProject: () => undefined,
        onUnlinkProject: () => undefined,
      })
    );
    assert.ok(legacyLocHtml.includes('Preserved Legacy Location Link'));
    assert.ok(legacyLocHtml.includes('Merlin Crest'));
  });

  console.log('\n4. Amenities Display Tests (Separate from Furnishings)');
  await runTest('groups Amenities by category and renders graceful empty state', () => {
    const resale = makeSampleResaleDto();
    const groups = groupAmenitiesByCategory(resale.amenities);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].categoryLabel, 'Leisure');
    assert.equal(groups[0].items.length, 2);
    assert.equal(groups[1].categoryLabel, 'Safety');

    const populatedHtml = renderToStaticMarkup(
      React.createElement(AdminListingAmenitiesSection, {
        entityLabel: 'Resale Listing',
        attachedAmenities: resale.amenities,
        allMasterAmenities: [],
        canManageAmenities: false,
        onAttachMany: async () => ({ ok: true }),
        onRemoveOne: async () => ({ ok: true }),
      })
    );
    assert.ok(populatedHtml.includes('Swimming Pool'));
    assert.ok(populatedHtml.includes('24x7 Security'));
    assert.ok(populatedHtml.includes('Leisure'));
    assert.ok(!populatedHtml.includes('Split Air Conditioner'), 'Amenities must never mix with Furnishings');
    assert.ok(!populatedHtml.includes('Manage Amenities'), 'Hides manage button when unauthorized');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(AdminListingAmenitiesSection, {
        entityLabel: 'Rental Listing',
        attachedAmenities: [],
        allMasterAmenities: [],
        canManageAmenities: false,
        onAttachMany: async () => ({ ok: true }),
        onRemoveOne: async () => ({ ok: true }),
      })
    );
    assert.ok(emptyHtml.includes('No community amenities linked'));
  });

  console.log('\n5. Furnishing Inventory Display Tests & Internal Notes Protection');
  await runTest('renders Furnishing Inventory fields cleanly and NEVER exposes internalNotes', () => {
    const grouped = groupFurnishingsByCategory(SAMPLE_FURNISHINGS);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0].items[0].quantityDisplay, '3 Units');
    assert.equal(grouped[0].items[0].brand, 'Daikin');
    assert.equal(grouped[0].items[0].conditionLabel, 'Excellent');
    assert.equal(grouped[0].items[0].specification, '1.5 Ton Inverter');
    assert.equal(('internalNotes' in grouped[0].items[0]), false, 'Projection strips internalNotes');

    const html = renderToStaticMarkup(
      React.createElement(AdminListingFurnishingInventorySection, {
        furnishings: SAMPLE_FURNISHINGS,
        furnishingStatus: 'SEMI_FURNISHED',
        propertyType: 'VILLA',
        editHref: '/admin/listings/resale/resale_3b_001/edit',
        canManageFurnishings: true,
      })
    );
    assert.ok(html.includes('Split Air Conditioner'));
    assert.ok(html.includes('3 Units'));
    assert.ok(html.includes('Daikin'));
    assert.ok(html.includes('Excellent'));
    assert.ok(html.includes('1.5 Ton Inverter'));
    assert.ok(html.includes('King Size Bed'));
    assert.ok(html.includes('2 Sets'));
    assert.ok(
      !html.includes('SECRET_STAFF_NOTE_WARRANTY_EXPIRES_SOON'),
      'Furnishing internalNotes must NEVER render on Detail page'
    );
    assert.ok(
      !html.includes('CONFIDENTIAL_OWNER_INVOICE_REF_9921'),
      'Furnishing internalNotes must NEVER render on Detail page'
    );

    const emptyHtml = renderToStaticMarkup(
      React.createElement(AdminListingFurnishingInventorySection, {
        furnishings: [],
        furnishingStatus: 'UNFURNISHED',
        propertyType: 'APARTMENT',
        canManageFurnishings: false,
      })
    );
    assert.ok(emptyHtml.includes('No furnishing inventory recorded'));
  });

  console.log('\n6. Media Gallery Tests (Images + Videos, Featured Distinction, Ordering)');
  await runTest('preserves sortOrder, detects videos, highlights featured image, deduplicates IDs', () => {
    const resale = makeSampleResaleDto();
    const duplicatedInput = [...resale.media, resale.media[0]];
    const normalized = normalizeMediaGalleryItems(duplicatedInput);

    assert.equal(normalized.length, 3, 'Duplicate media IDs are deduplicated');
    assert.deepEqual(
      normalized.map((m) => m.id),
      ['m_1', 'm_3', 'm_2'],
      'Sorted deterministically by sortOrder ascending (0, 1, 2)'
    );
    assert.equal(normalized[0].isFeatured, true);
    assert.equal(normalized[1].isVideo, true);
    assert.equal(normalized[1].mediaType, 'VIDEO');
    assert.equal(normalized[2].isVideo, false);

    const galleryHtml = renderToStaticMarkup(
      React.createElement(AdminListingMediaGallerySection, {
        media: resale.media,
        listingLabel: 'Resale Listing',
        canManageMedia: false,
        actionLoading: false,
        onOpenAddMedia: () => undefined,
        onMoveMedia: () => undefined,
        onSetFeaturedMedia: () => undefined,
        onRemoveMedia: () => undefined,
      })
    );
    assert.ok(galleryHtml.includes('Featured Cover'));
    assert.ok(galleryHtml.includes('2 images · 1 video'));
    assert.ok(galleryHtml.includes('Full HD walkthrough'));
    assert.ok(!galleryHtml.includes('Add Media'), 'Hides Add Media when canManageMedia=false');

    const emptyGalleryHtml = renderToStaticMarkup(
      React.createElement(AdminListingMediaGallerySection, {
        media: [],
        listingLabel: 'Rental Listing',
        canManageMedia: false,
        actionLoading: false,
        onOpenAddMedia: () => undefined,
        onMoveMedia: () => undefined,
        onSetFeaturedMedia: () => undefined,
        onRemoveMedia: () => undefined,
      })
    );
    assert.ok(emptyGalleryHtml.includes('No images or videos uploaded'));
  });

  console.log('\n7. Role-Based Privacy & Contact Protection Tests');
  await runTest('redacts private contacts & furnishing internalNotes for read-only roles while allowing authorized roles', () => {
    assert.equal(canViewListingPrivateContacts('SUPER_ADMIN'), true);
    assert.equal(canViewListingPrivateContacts('ADMIN'), true);
    assert.equal(canViewListingPrivateContacts('PROPERTY_MANAGER'), true);
    assert.equal(canViewListingPrivateContacts('SALES_MANAGER'), true);
    assert.equal(canViewListingPrivateContacts('ANALYST'), false);
    assert.equal(canViewListingPrivateContacts('CONTENT_MANAGER'), false);
    assert.equal(canViewListingPrivateContacts('TELECALLER'), false);
    assert.equal(canViewListingPrivateContacts('VERIFICATION_EXECUTIVE'), false);

    assert.equal(canViewFurnishingInternalNotes('ADMIN', 'RESALE'), true);
    assert.equal(canViewFurnishingInternalNotes('ANALYST', 'RESALE'), false);
    assert.equal(canViewFurnishingInternalNotes('CONTENT_MANAGER', 'RENTAL'), false);

    const rawResale = makeSampleResaleDto();
    const analystResale = scopeAdminResaleDtoForRole(rawResale, 'ANALYST');
    assert.equal(analystResale.contactAccessGranted, false);
    assert.equal(analystResale.ownerName, null);
    assert.equal(analystResale.ownerPhone, null);
    assert.equal(analystResale.ownerEmail, null);
    assert.equal(analystResale.privatePhone, null);
    assert.equal(analystResale.privateEmail, null);
    assert.equal(analystResale.internalNotes, null);
    assert.equal(analystResale.crmId, null);
    assert.equal(analystResale.furnishings?.[0]?.internalNotes, null);

    const adminResale = scopeAdminResaleDtoForRole(rawResale, 'ADMIN');
    assert.equal(adminResale.contactAccessGranted, true);
    assert.equal(adminResale.ownerPhone, '+919830011223');

    const rawRental = makeSampleRentalDto({ furnishings: SAMPLE_FURNISHINGS });
    const contentRental = scopeAdminRentalDtoForRole(rawRental, 'CONTENT_MANAGER');
    assert.equal(contentRental.contactAccessGranted, false);
    assert.equal(contentRental.brokerName, null);
    assert.equal(contentRental.brokerPhone, null);
    assert.equal(contentRental.brokerEmail, null);
    assert.equal(contentRental.internalNotes, null);
    assert.equal(contentRental.furnishings?.[0]?.internalNotes, null);

    // Direct furnishings endpoint scoping
    const scopedFurnishings = scopeAdminFurnishingsForRole(SAMPLE_FURNISHINGS, 'TELECALLER', 'RESALE');
    assert.equal(scopedFurnishings[0].internalNotes, null);
    assert.equal(scopedFurnishings[0].brand, 'Daikin');

    // UI card test: unauthorized role never renders phone/email/internalNotes
    const restrictedCardHtml = renderToStaticMarkup(
      React.createElement(AdminListingOwnerPartnerCard, {
        listing: analystResale,
        mode: 'RESALE',
        canViewPrivateContacts: false,
      })
    );
    assert.ok(restrictedCardHtml.includes('Restricted Contact Information'));
    assert.ok(!restrictedCardHtml.includes('+919830011223'));
    assert.ok(!restrictedCardHtml.includes('subhajit.owner@example.com'));
    assert.ok(!restrictedCardHtml.includes('OWNER_SENSITIVE_NEGOTIATION_FLOOR_2_3_CR'));

    const authorizedCardHtml = renderToStaticMarkup(
      React.createElement(AdminListingOwnerPartnerCard, {
        listing: adminResale,
        mode: 'RESALE',
        canViewPrivateContacts: true,
      })
    );
    assert.ok(authorizedCardHtml.includes('Subhajit Chatterjee'));
    assert.ok(authorizedCardHtml.includes('+919830011223'));
    assert.ok(authorizedCardHtml.includes('CRM-RES-8841'));
  });

  console.log('\n8. Service-Level Media Parity (Admin preserves videos, Public remains isolated)');
  await runTest('buildAdminDto preserves VIDEO media sorted by sortOrder while Public DTO remains isolated', async () => {
    const testLocation = await locationRepository.create({
      name: 'Phase 3B Test Locality',
      slug: `phase-3b-test-loc-${Date.now()}`,
      type: 'LOCALITY',
      status: 'PUBLISHED',
      featured: false,
    });

    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo);
    const created = await resaleSvc.createListing({
      locationId: testLocation.id,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 3,
      carpetArea: 1200,
      askingPrice: 9500000,
      facing: 'EAST',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER',
      ownerName: 'Test Owner',
      ownerPhone: '+919900011122',
      bathroomCount: 2,
      balconyCount: 0,
      headline: 'Service Parity Resale Test',
    });

    await resaleRepo.addMedia({
      resaleListingId: created.id,
      mediaType: 'IMAGE',
      category: 'INTERIOR',
      url: 'https://cdn.greathomes.test/a.webp',
      altText: 'Second',
      caption: null,
      sortOrder: 2,
      isFeatured: false,
    });
    await resaleRepo.addMedia({
      resaleListingId: created.id,
      mediaType: 'VIDEO',
      category: 'WALKTHROUGH',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      altText: 'Walkthrough',
      caption: 'Tour',
      sortOrder: 1,
      isFeatured: false,
    });

    const adminDto = await resaleSvc.getAdminListingById(created.id);
    assert.ok(adminDto);
    assert.equal(adminDto.media.length, 2, 'Admin DTO includes both IMAGE and VIDEO media');
    assert.equal(adminDto.media[0].mediaType, 'VIDEO', 'Ordered by sortOrder (1 before 2)');
    assert.equal(adminDto.media[1].mediaType, 'IMAGE');
    assert.equal(adminDto.balconyCount, 0);

    // Rental service check
    const rentalRepo = new RentalListingRepositoryMemory();
    const rentalSvc = new RentalService(rentalRepo);
    const createdRental = await rentalSvc.createListing({
      locationId: testLocation.id,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 2,
      carpetArea: 880,
      monthlyRent: 28000,
      maintenance: 0,
      securityDeposit: 0,
      facing: 'NORTH',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER',
      ownerName: 'Test Landlord',
      ownerPhone: '+919900033344',
      bathroomCount: 2,
      headline: 'Service Parity Rental Test',
    });

    await rentalRepo.addMedia({
      rentalListingId: createdRental.id,
      mediaType: 'VIDEO',
      category: 'WALKTHROUGH',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      altText: 'Rental Walkthrough',
      caption: null,
      sortOrder: 0,
      isFeatured: false,
    });

    const adminRental = await rentalSvc.getAdminListingById(createdRental.id);
    assert.ok(adminRental);
    assert.equal(adminRental.media.length, 1);
    assert.equal(adminRental.media[0].mediaType, 'VIDEO');
    assert.equal(adminRental.maintenance, 0);
    assert.equal(adminRental.securityDeposit, 0);
  });

  console.log('\n9. Currency Formatter Zero vs Null Edge Check');
  await runTest('formatZeroAwareCurrency differentiates 0 from null/undefined cleanly', () => {
    const zeroVal = formatZeroAwareCurrency(0, { suffix: '/ month' });
    assert.equal(zeroVal.text, '₹0 / month');
    assert.equal(zeroVal.isZero, true);
    assert.equal(zeroVal.isMissing, false);

    const nullVal = formatZeroAwareCurrency(null, { suffix: '/ month' });
    assert.equal(nullVal.text, MISSING_VALUE_LABEL);
    assert.equal(nullVal.isZero, false);
    assert.equal(nullVal.isMissing, true);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
