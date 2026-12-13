import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  buildAdminListingApiSearchParams,
  createDefaultAdminListingFilterState,
  getAuthorizedLifecycleTransitions,
  getRequiredCapabilityForTransition,
  hydrateFilterStateFromSearchParams,
  matchesAdminListingSearch,
  parseAdminListingListQuery,
} from '../src/domain/projects/adminListingListContract';
import { hasCapability } from '../src/domain/auth/capabilityModel';
import { ResaleListingService } from '../src/domain/projects/services/resaleService';
import { RentalService } from '../src/domain/projects/services/rentalService';
import { ResaleListingRepositoryMemory } from '../src/domain/projects/repositories/resaleRepository';
import { RentalListingRepositoryMemory } from '../src/domain/projects/repositories/rentalRepository';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import { projectRepository } from '../src/infrastructure/repositories/projectProvider';
import { AdminListingsDataTable } from '../src/components/admin/listings/management/AdminListingsDataTable';
import { AdminListingsFilterPanel } from '../src/components/admin/listings/management/AdminListingsFilterPanel';
import { AdminListingsTableSkeleton } from '../src/components/admin/listings/management/AdminListingsTableSkeleton';
import {
  formatAdminRowArea,
  formatAdminRowCommercial,
  formatAdminRowTypeAndConfig,
  getActiveFilterChips,
} from '../src/components/admin/listings/management/listingManagementFormatters';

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

const FORBIDDEN_PRIVATE_KEYS = [
  'ownerPhone',
  'ownerEmail',
  'brokerPhone',
  'brokerEmail',
  'privatePhone',
  'privateEmail',
  'internalNotes',
  'crmId',
  'privateAddress',
  'ownerName',
  'brokerName',
  'furnishings',
];

async function seedMemoryLookups() {
  const locNewTown = await locationRepository.create({
    name: 'New Town Action Area I',
    slug: 'new-town-aa1-3c',
    type: 'LOCALITY',
    parentId: null,
    status: 'ACTIVE',
    featured: true,
  } as any);

  const locSaltLake = await locationRepository.create({
    name: 'Salt Lake Sector V',
    slug: 'salt-lake-sec5-3c',
    type: 'LOCALITY',
    parentId: null,
    status: 'ACTIVE',
    featured: false,
  } as any);

  const projGreenwood = await projectRepository.create({
    name: 'Greenwood Residency',
    slug: 'greenwood-residency-3c',
    developerId: 'dev_3c_1',
    locationId: locNewTown.id,
    city: 'Kolkata',
    propertyType: 'APARTMENT',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    priceOnRequest: false,
  } as any);

  return { locNewTown, locSaltLake, projGreenwood };
}

async function seedResaleListings(
  repo: ResaleListingRepositoryMemory,
  ids: { locNewTownId: string; locSaltLakeId: string; projId: string }
) {
  const rows = [
    {
      id: 'res_3c_apt_1',
      slug: 'resale-3bhk-greenwood',
      headline: 'Sunlit 3 BHK Corner Flat in Greenwood',
      projectId: ids.projId,
      locationId: null,
      propertyType: 'APARTMENT' as const,
      typology: 'APARTMENT' as const,
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: 1240,
      builtUpArea: 1480,
      askingPrice: 12500000,
      furnishing: 'SEMI_FURNISHED',
      facing: 'EAST',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER' as const,
      ownerName: 'Debashish Chatterjee',
      ownerPhone: '+91-9830011111',
      ownerEmail: 'debashish.secret@example.com',
      internalNotes: 'CONFIDENTIAL_NEGOTIATION_FLOOR_118L',
      crmId: 'CRM-SECRET-991',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-02-01T10:00:00Z'),
    },
    {
      id: 'res_3c_plot_2',
      slug: 'resale-corner-plot-saltlake',
      headline: 'Freehold Corner Residential Plot',
      projectId: null,
      locationId: ids.locSaltLakeId,
      propertyType: 'PLOT' as const,
      typology: 'PLOT' as const,
      configuration: null,
      bedroomCount: null,
      carpetArea: null,
      plotArea: 2880,
      askingPrice: 24000000,
      furnishing: null,
      facing: 'NORTH_EAST',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'LISTING_PARTNER' as const,
      brokerName: 'Sen Associates Realty',
      brokerPhone: '+91-9830022222',
      brokerEmail: 'sen.partner@example.com',
      internalNotes: 'SECRET_COMMISSION_2PCT',
      lifecycleStatus: 'DRAFT',
      verificationStatus: 'UNVERIFIED',
    },
    {
      id: 'res_3c_villa_3',
      slug: 'resale-5bhk-villa-standalone',
      headline: 'Spacious 5 BHK Independent Villa',
      projectId: null,
      locationId: null,
      customLocalityDisplay: null,
      propertyType: 'VILLA' as const,
      typology: 'VILLA' as const,
      configuration: '5 BHK',
      bedroomCount: 5,
      carpetArea: 3200,
      askingPrice: 38000000,
      furnishing: 'FULLY_FURNISHED',
      facing: 'SOUTH',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER' as const,
      ownerName: 'Ananya Sen',
      ownerPhone: '+91-9830033333',
      lifecycleStatus: 'APPROVED',
      verificationStatus: 'PENDING',
    },
    {
      id: 'res_3c_apt_4',
      slug: 'resale-2bhk-budget',
      headline: 'Compact 2 BHK Value Home',
      projectId: ids.projId,
      locationId: ids.locNewTownId,
      propertyType: 'APARTMENT' as const,
      typology: 'APARTMENT' as const,
      configuration: '2 BHK',
      bedroomCount: 2,
      carpetArea: 860,
      askingPrice: 6800000,
      furnishing: 'UNFURNISHED',
      facing: 'WEST',
      possession: 'UNDER_CONSTRUCTION',
      listingPartyType: 'LISTING_PARTNER' as const,
      brokerName: 'Metro Homes Desk',
      lifecycleStatus: 'PAUSED',
      verificationStatus: 'VERIFIED',
    },
  ];

  for (const r of rows) {
    await repo.create(r as any);
  }

  await repo.addMedia({
    listingId: 'res_3c_apt_1',
    url: '/uploads/resale-greenwood-hero.jpg',
    mediaType: 'IMAGE',
    category: 'LIVING_ROOM',
    altText: 'Greenwood Living Room',
    isFeatured: true,
    sortOrder: 0,
  } as any);
}

async function seedRentalListings(
  repo: RentalListingRepositoryMemory,
  ids: { locNewTownId: string; locSaltLakeId: string; projId: string }
) {
  const rows = [
    {
      id: 'ren_3c_apt_1',
      slug: 'rent-2bhk-greenwood-zero-deposit',
      headline: 'Zero-Deposit 2 BHK Furnished Flat',
      projectId: ids.projId,
      locationId: null,
      propertyType: 'APARTMENT' as const,
      typology: 'APARTMENT' as const,
      configuration: '2 BHK',
      bedroomCount: 2,
      carpetArea: 950,
      monthlyRent: 28000,
      securityDeposit: 0,
      maintenance: 2500,
      furnishing: 'FULLY_FURNISHED',
      facing: 'EAST',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER' as const,
      ownerName: 'Saurav Ghosh',
      ownerPhone: '+91-9830044444',
      ownerEmail: 'saurav.private@example.com',
      internalNotes: 'OWNER_PREFERS_CORPORATE_LEASE_SECRET',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-02-12T10:00:00Z'),
    },
    {
      id: 'ren_3c_studio_2',
      slug: 'rent-studio-saltlake',
      headline: 'Executive Studio near IT Hub',
      projectId: null,
      locationId: ids.locSaltLakeId,
      propertyType: 'APARTMENT' as const,
      typology: 'STUDIO' as const,
      configuration: 'Studio',
      bedroomCount: null,
      carpetArea: 480,
      monthlyRent: 16500,
      securityDeposit: null,
      maintenance: 0,
      furnishing: 'SEMI_FURNISHED',
      facing: 'NORTH',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'LISTING_PARTNER' as const,
      brokerName: 'East Kolkata Rentals',
      lifecycleStatus: 'UNDER_REVIEW',
      verificationStatus: 'PENDING',
    },
    {
      id: 'ren_3c_penthouse_3',
      slug: 'rent-penthouse-unlinked',
      headline: 'Skyline Terrace 4 BHK Penthouse',
      projectId: null,
      locationId: null,
      propertyType: 'PENTHOUSE' as const,
      typology: 'PENTHOUSE' as const,
      configuration: '4 BHK',
      bedroomCount: 4,
      carpetArea: 2600,
      monthlyRent: 95000,
      securityDeposit: 300000,
      maintenance: 8000,
      furnishing: 'FULLY_FURNISHED',
      facing: 'SOUTH_EAST',
      possession: 'READY_TO_MOVE',
      listingPartyType: 'OWNER' as const,
      ownerName: 'Rituparna Roy',
      lifecycleStatus: 'DRAFT',
      verificationStatus: 'UNVERIFIED',
    },
  ];

  for (const r of rows) {
    await repo.create(r as any);
  }
}

async function main() {
  console.log('\nPhase 3C — Admin Listings Table & Management Experience Tests\n');

  // Ensure isolated clean memory buckets before seeding
  (globalThis as any).__gh_mem_resale_listings = [];
  (globalThis as any).__gh_mem_resale_media = [];
  (globalThis as any).__gh_mem_rental_listings = [];
  (globalThis as any).__gh_mem_rental_media = [];

  const { locNewTown, locSaltLake, projGreenwood } = await seedMemoryLookups();
  const resaleRepo = new ResaleListingRepositoryMemory();
  const rentalRepo = new RentalListingRepositoryMemory();
  const resaleService = new ResaleListingService(resaleRepo);
  const rentalService = new RentalService(rentalRepo);

  await seedResaleListings(resaleRepo, {
    locNewTownId: locNewTown.id,
    locSaltLakeId: locSaltLake.id,
    projId: projGreenwood.id,
  });
  await seedRentalListings(rentalRepo, {
    locNewTownId: locNewTown.id,
    locSaltLakeId: locSaltLake.id,
    projId: projGreenwood.id,
  });

  // 1. Query contract & strict validation
  await runTest('parseAdminListingListQuery parses valid Resale filters, 5+ BHK, sort & pagination', () => {
    const params = new URLSearchParams({
      q: 'Greenwood',
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: '5+',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      listingPartyType: 'OWNER',
      furnishing: 'SEMI_FURNISHED',
      projectLink: 'LINKED',
      minPrice: '5000000',
      maxPrice: '20000000',
      sortBy: 'price_desc',
      page: '2',
      pageSize: '25',
      view: 'summary',
    });
    const parsed = parseAdminListingListQuery(params, 'RESALE');
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.query.search, 'Greenwood');
      assert.equal(parsed.query.minBedrooms, 5);
      assert.equal(parsed.query.bedroomCount, undefined);
      assert.equal(parsed.query.sortBy, 'price_desc');
      assert.equal(parsed.query.page, 2);
      assert.equal(parsed.query.pageSize, 25);
      assert.equal(parsed.query.view, 'summary');
      assert.equal(parsed.query.paginated, true);
    }
  });

  await runTest('parseAdminListingListQuery rejects invalid bounds, enums, sortBy & oversized search', () => {
    const invertedPrice = parseAdminListingListQuery(
      new URLSearchParams({ minPrice: '20000000', maxPrice: '5000000' }),
      'RESALE'
    );
    assert.equal(invertedPrice.ok, false);

    const invertedRent = parseAdminListingListQuery(
      new URLSearchParams({ minRent: '50000', maxRent: '10000' }),
      'RENTAL'
    );
    assert.equal(invertedRent.ok, false);

    const badSort = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'price_desc' }),
      'RENTAL'
    );
    assert.equal(badSort.ok, false);

    const badType = parseAdminListingListQuery(
      new URLSearchParams({ propertyType: 'CASTLE' }),
      'RESALE'
    );
    assert.equal(badType.ok, false);

    const longSearch = parseAdminListingListQuery(
      new URLSearchParams({ q: 'a'.repeat(121) }),
      'RESALE'
    );
    assert.equal(longSearch.ok, false);

    const badPage = parseAdminListingListQuery(
      new URLSearchParams({ page: '0' }),
      'RESALE'
    );
    assert.equal(badPage.ok, false);
  });

  // 2. Resale service search, privacy, filters, sorting & pagination
  await runTest('Resale listAdminListingsPaginated returns allow-listed DTO with zero private keys', async () => {
    const parsed = parseAdminListingListQuery(
      new URLSearchParams({ view: 'summary', page: '1', pageSize: '15' }),
      'RESALE'
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const adminRes = await resaleService.listAdminListingsPaginated({
      query: parsed.query,
      role: 'ADMIN',
    });
    const analystRes = await resaleService.listAdminListingsPaginated({
      query: parsed.query,
      role: 'ANALYST',
    });

    assert.equal(adminRes.pagination.total, 4);
    assert.equal(analystRes.pagination.total, 4);

    for (const row of [...adminRes.items, ...analystRes.items]) {
      const keys = Object.keys(row);
      for (const forbidden of FORBIDDEN_PRIVATE_KEYS) {
        assert.equal(keys.includes(forbidden), false, `Forbidden key leaked: ${forbidden}`);
      }
      const serialized = JSON.stringify(row);
      assert.equal(serialized.includes('9830011111'), false);
      assert.equal(serialized.includes('debashish.secret@example.com'), false);
      assert.equal(serialized.includes('CONFIDENTIAL_NEGOTIATION'), false);
      assert.equal(serialized.includes('CRM-SECRET-991'), false);
    }

    const adminApt = adminRes.items.find((i) => i.id === 'res_3c_apt_1');
    const analystApt = analystRes.items.find((i) => i.id === 'res_3c_apt_1');
    assert.equal(adminApt?.contactPartyName, 'Debashish Chatterjee');
    assert.equal(adminApt?.contactAccessGranted, true);
    assert.equal(analystApt?.contactPartyName, null);
    assert.equal(analystApt?.contactAccessGranted, false);
  });

  await runTest('Search matches owner name ONLY for authorized roles and NEVER matches phone/email/notes', async () => {
    const ownerQuery = parseAdminListingListQuery(
      new URLSearchParams({ q: 'Debashish', view: 'summary' }),
      'RESALE'
    );
    assert.equal(ownerQuery.ok, true);
    if (!ownerQuery.ok) return;

    const adminMatch = await resaleService.listAdminListingsPaginated({
      query: ownerQuery.query,
      role: 'ADMIN',
    });
    assert.equal(adminMatch.items.length, 1);
    assert.equal(adminMatch.items[0].id, 'res_3c_apt_1');

    for (const restrictedRole of ['ANALYST', 'CONTENT_MANAGER', 'TELECALLER', 'VERIFICATION_EXECUTIVE'] as const) {
      const restrictedMatch = await resaleService.listAdminListingsPaginated({
        query: ownerQuery.query,
        role: restrictedRole,
      });
      assert.equal(
        restrictedMatch.items.length,
        0,
        `${restrictedRole} must not search by owner name`
      );
    }

    for (const secretTerm of ['9830011111', 'debashish.secret', 'CONFIDENTIAL_NEGOTIATION', 'CRM-SECRET-991']) {
      const secretQuery = parseAdminListingListQuery(
        new URLSearchParams({ q: secretTerm, view: 'summary' }),
        'RESALE'
      );
      assert.equal(secretQuery.ok, true);
      if (!secretQuery.ok) continue;
      const secretRes = await resaleService.listAdminListingsPaginated({
        query: secretQuery.query,
        role: 'SUPER_ADMIN',
      });
      assert.equal(secretRes.items.length, 0, `Search leaked private term: ${secretTerm}`);
    }
  });

  await runTest('Resale combined filters work across PropertyType, BHK 5+, Locality (inherited via Project), ProjectLink & Price Range', async () => {
    const locQ = parseAdminListingListQuery(
      new URLSearchParams({ locationId: locNewTown.id, view: 'summary' }),
      'RESALE'
    );
    assert.equal(locQ.ok, true);
    if (locQ.ok) {
      const locRes = await resaleService.listAdminListingsPaginated({ query: locQ.query, role: 'ADMIN' });
      assert.equal(locRes.pagination.total, 2);
    }

    const bhk5Q = parseAdminListingListQuery(
      new URLSearchParams({ bedroomCount: '5+', view: 'summary' }),
      'RESALE'
    );
    assert.equal(bhk5Q.ok, true);
    if (bhk5Q.ok) {
      const bhkRes = await resaleService.listAdminListingsPaginated({ query: bhk5Q.query, role: 'ADMIN' });
      assert.equal(bhkRes.items.length, 1);
      assert.equal(bhkRes.items[0].id, 'res_3c_villa_3');
    }

    const plotQ = parseAdminListingListQuery(
      new URLSearchParams({
        propertyType: 'PLOT',
        projectLink: 'UNLINKED',
        minPrice: '20000000',
        maxPrice: '30000000',
        view: 'summary',
      }),
      'RESALE'
    );
    assert.equal(plotQ.ok, true);
    if (plotQ.ok) {
      const plotRes = await resaleService.listAdminListingsPaginated({ query: plotQ.query, role: 'ADMIN' });
      assert.equal(plotRes.items.length, 1);
      assert.equal(plotRes.items[0].id, 'res_3c_plot_2');
      assert.equal(plotRes.items[0].bedroomCount, null);
    }
  });

  await runTest('Resale & Rental sorting works accurately for price, rent, area & status', async () => {
    const priceAsc = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'price_asc', view: 'summary' }),
      'RESALE'
    );
    assert.equal(priceAsc.ok, true);
    if (priceAsc.ok) {
      const res = await resaleService.listAdminListingsPaginated({ query: priceAsc.query, role: 'ADMIN' });
      assert.deepEqual(
        res.items.map((i) => i.askingPrice),
        [6800000, 12500000, 24000000, 38000000]
      );
    }

    const areaDesc = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'area_desc', view: 'summary' }),
      'RESALE'
    );
    assert.equal(areaDesc.ok, true);
    if (areaDesc.ok) {
      const res = await resaleService.listAdminListingsPaginated({ query: areaDesc.query, role: 'ADMIN' });
      assert.deepEqual(
        res.items.map((i) => i.id),
        ['res_3c_villa_3', 'res_3c_plot_2', 'res_3c_apt_1', 'res_3c_apt_4']
      );
    }

    const statusAsc = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'status_asc', view: 'summary' }),
      'RESALE'
    );
    assert.equal(statusAsc.ok, true);
    if (statusAsc.ok) {
      const res = await resaleService.listAdminListingsPaginated({ query: statusAsc.query, role: 'ADMIN' });
      assert.deepEqual(
        res.items.map((i) => i.lifecycleStatus),
        ['APPROVED', 'DRAFT', 'PAUSED', 'PUBLISHED']
      );
    }

    const rentDesc = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'rent_desc', view: 'summary' }),
      'RENTAL'
    );
    assert.equal(rentDesc.ok, true);
    if (rentDesc.ok) {
      const res = await rentalService.listAdminListingsPaginated({ query: rentDesc.query, role: 'ADMIN' });
      assert.deepEqual(
        res.items.map((i) => i.monthlyRent),
        [95000, 28000, 16500]
      );
    }
  });

  await runTest('Server pagination slices pages accurately and clamps out-of-range page numbers', async () => {
    const p1 = parseAdminListingListQuery(
      new URLSearchParams({ page: '1', pageSize: '2', sortBy: 'price_asc', view: 'summary' }),
      'RESALE'
    );
    const p2 = parseAdminListingListQuery(
      new URLSearchParams({ page: '2', pageSize: '2', sortBy: 'price_asc', view: 'summary' }),
      'RESALE'
    );
    const p99 = parseAdminListingListQuery(
      new URLSearchParams({ page: '99', pageSize: '2', sortBy: 'price_asc', view: 'summary' }),
      'RESALE'
    );
    assert.equal(p1.ok && p2.ok && p99.ok, true);
    if (!p1.ok || !p2.ok || !p99.ok) return;

    const r1 = await resaleService.listAdminListingsPaginated({ query: p1.query, role: 'ADMIN' });
    const r2 = await resaleService.listAdminListingsPaginated({ query: p2.query, role: 'ADMIN' });
    const r99 = await resaleService.listAdminListingsPaginated({ query: p99.query, role: 'ADMIN' });

    assert.equal(r1.pagination.total, 4);
    assert.equal(r1.pagination.totalPages, 2);
    assert.equal(r1.pagination.hasNextPage, true);
    assert.equal(r1.pagination.hasPreviousPage, false);
    assert.equal(r1.items.length, 2);

    assert.equal(r2.pagination.page, 2);
    assert.equal(r2.pagination.hasNextPage, false);
    assert.equal(r2.pagination.hasPreviousPage, true);
    assert.equal(r2.items.length, 2);

    assert.equal(r99.pagination.page, 2);
    assert.deepEqual(
      r99.items.map((i) => i.id),
      r2.items.map((i) => i.id)
    );
  });

  await runTest('Rental listAdminListingsPaginated preserves explicit 0 deposit & 0 maintenance vs null', async () => {
    const q = parseAdminListingListQuery(
      new URLSearchParams({ sortBy: 'rent_asc', view: 'summary' }),
      'RENTAL'
    );
    assert.equal(q.ok, true);
    if (!q.ok) return;

    const res = await rentalService.listAdminListingsPaginated({ query: q.query, role: 'ADMIN' });
    const studio = res.items.find((i) => i.id === 'ren_3c_studio_2');
    const zeroDep = res.items.find((i) => i.id === 'ren_3c_apt_1');
    assert.ok(studio && zeroDep);

    assert.equal(zeroDep.securityDeposit, 0);
    assert.equal(studio.securityDeposit, null);
    assert.equal(studio.maintenance, 0);

    assert.equal(formatAdminRowCommercial(zeroDep).secondary, 'Deposit: ₹0');
    assert.equal(formatAdminRowCommercial(studio).secondary, 'Maint: ₹0/mo');
  });

  // 3. URL state persistence round-trip
  await runTest('URL filter state round-trips cleanly across navigation to Detail/Edit and Back', () => {
    const original = {
      ...createDefaultAdminListingFilterState(),
      search: 'Greenwood',
      propertyType: 'APARTMENT',
      bhk: '5+',
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      locationId: locNewTown.id,
      minAmount: '5000000',
      maxAmount: '15000000',
      sortBy: 'price_desc' as const,
      page: 3,
      pageSize: 25,
    };

    const urlParams = buildAdminListingApiSearchParams(original, 'RESALE', false);
    const hydrated = hydrateFilterStateFromSearchParams(urlParams, 'RESALE');
    assert.deepEqual(hydrated, original);
  });

  // 4. RBAC lifecycle transition capability alignment
  await runTest('getAuthorizedLifecycleTransitions strictly mirrors server RBAC per role', () => {
    const adminTransitions = getAuthorizedLifecycleTransitions('PUBLISHED', 'RESALE', (cap) =>
      hasCapability('ADMIN', cap)
    );
    assert.deepEqual(adminTransitions, ['PAUSED', 'SOLD_RENTED', 'ARCHIVED']);

    const analystTransitions = getAuthorizedLifecycleTransitions('PUBLISHED', 'RESALE', (cap) =>
      hasCapability('ANALYST', cap)
    );
    assert.deepEqual(analystTransitions, []);

    const salesExecDraft = getAuthorizedLifecycleTransitions('DRAFT', 'RESALE', (cap) =>
      hasCapability('SALES_EXECUTIVE', cap)
    );
    assert.deepEqual(salesExecDraft, ['SUBMITTED']);

    const salesExecApproved = getAuthorizedLifecycleTransitions('APPROVED', 'RESALE', (cap) =>
      hasCapability('SALES_EXECUTIVE', cap)
    );
    assert.equal(salesExecApproved.includes('PUBLISHED'), false);

    assert.equal(getRequiredCapabilityForTransition('RENTAL', 'PUBLISHED'), 'rental.publish');
    assert.equal(getRequiredCapabilityForTransition('RESALE', 'SOLD_RENTED'), 'resale.archive');
  });

  // 5. UI component rendering tests
  await runTest('AdminListingsDataTable renders Resale rows accurately and respects RBAC & Plot rules', async () => {
    const q = parseAdminListingListQuery(new URLSearchParams({ view: 'summary' }), 'RESALE');
    assert.equal(q.ok, true);
    if (!q.ok) return;

    const { items } = await resaleService.listAdminListingsPaginated({
      query: q.query,
      role: 'ANALYST',
    });

    const plotRow = items.find((i) => i.id === 'res_3c_plot_2')!;
    const plotTypeConfig = formatAdminRowTypeAndConfig(plotRow);
    assert.equal(plotTypeConfig.configText, 'Land / Plot');
    assert.equal(formatAdminRowArea(plotRow).sublabel, 'Plot Area');

    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(AdminListingsDataTable, {
        mode: 'RESALE',
        items,
        sortBy: 'updated_desc',
        canEdit: false,
        canVerify: false,
        canDelete: false,
        hasCapability: (cap) => hasCapability('ANALYST', cap),
        actionLoadingId: null,
        onSortChange: () => {},
        onRequestVerifyToggle: () => {},
        onRequestTransition: () => {},
        onRequestDelete: () => {},
      })
    );

    assert.equal(readOnlyHtml.includes('Sunlit 3 BHK Corner Flat in Greenwood'), true);
    assert.equal(readOnlyHtml.includes('Freehold Corner Residential Plot'), true);
    assert.equal(readOnlyHtml.includes('Land / Plot'), true);
    assert.equal(readOnlyHtml.includes('Locality not specified'), true);
    assert.equal(readOnlyHtml.includes('Kolkata'), false);
    assert.equal(readOnlyHtml.includes('Debashish Chatterjee'), false);
    assert.equal(readOnlyHtml.includes('Edit Listing'), false);
    assert.equal(readOnlyHtml.includes('Delete Listing'), false);
    assert.equal(readOnlyHtml.includes('Status…'), false);

    const adminItems = (
      await resaleService.listAdminListingsPaginated({ query: q.query, role: 'ADMIN' })
    ).items;
    const adminHtml = renderToStaticMarkup(
      React.createElement(AdminListingsDataTable, {
        mode: 'RESALE',
        items: adminItems,
        sortBy: 'updated_desc',
        canEdit: true,
        canVerify: true,
        canDelete: true,
        hasCapability: (cap) => hasCapability('ADMIN', cap),
        actionLoadingId: null,
        onSortChange: () => {},
        onRequestVerifyToggle: () => {},
        onRequestTransition: () => {},
        onRequestDelete: () => {},
      })
    );

    assert.equal(adminHtml.includes('Edit Listing'), true);
    assert.equal(adminHtml.includes('Delete Listing'), true);
    assert.equal(adminHtml.includes('Status…'), true);
    assert.equal(adminHtml.includes('Debashish Chatterjee'), true);
  });

  await runTest('AdminListingsDataTable renders Rental rows with zero-aware deposit/maintenance', async () => {
    const q = parseAdminListingListQuery(new URLSearchParams({ view: 'summary' }), 'RENTAL');
    assert.equal(q.ok, true);
    if (!q.ok) return;

    const { items } = await rentalService.listAdminListingsPaginated({
      query: q.query,
      role: 'ADMIN',
    });

    const html = renderToStaticMarkup(
      React.createElement(AdminListingsDataTable, {
        mode: 'RENTAL',
        items,
        sortBy: 'updated_desc',
        canEdit: true,
        canVerify: true,
        canDelete: true,
        hasCapability: (cap) => hasCapability('ADMIN', cap),
        actionLoadingId: null,
        onSortChange: () => {},
        onRequestVerifyToggle: () => {},
        onRequestTransition: () => {},
        onRequestDelete: () => {},
      })
    );

    assert.equal(html.includes('Zero-Deposit 2 BHK Furnished Flat'), true);
    assert.equal(html.includes('Deposit: ₹0'), true);
    assert.equal(html.includes('Maint: ₹0/mo'), true);
    assert.equal(html.includes('Monthly Rent'), true);
  });

  await runTest('AdminListingsFilterPanel hides BHK/Furnishing for PLOT & renders active chips + Reset', () => {
    const plotState = {
      ...createDefaultAdminListingFilterState(),
      propertyType: 'PLOT',
      lifecycleStatus: 'PUBLISHED',
      search: 'Corner',
    };

    const chips = getActiveFilterChips(plotState, 'RESALE', {
      locations: [{ id: locNewTown.id, name: locNewTown.name }],
      projects: [{ id: projGreenwood.id, name: projGreenwood.name }],
    });
    assert.equal(chips.length, 3);

    const html = renderToStaticMarkup(
      React.createElement(AdminListingsFilterPanel, {
        mode: 'RESALE',
        state: plotState,
        searchInput: 'Corner',
        canViewPrivateContacts: false,
        locations: [{ id: locNewTown.id, name: locNewTown.name }],
        projects: [{ id: projGreenwood.id, name: projGreenwood.name }],
        totalResults: 1,
        isRefreshing: false,
        onSearchInputChange: () => {},
        onPatchFilter: () => {},
        onRemoveChip: () => {},
        onResetFilters: () => {},
      })
    );

    assert.equal(html.includes('Resale Listings'), true);
    assert.equal(html.includes('Rental Listings'), true);
    assert.equal(html.includes('Not applicable for Plots'), true);
    assert.equal(html.includes('Reset Filters'), true);
    assert.equal(html.includes('owner name'), false);
  });

  await runTest('AdminListingsTableSkeleton renders accessible loading skeleton', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminListingsTableSkeleton, { rows: 4 })
    );
    assert.equal(html.includes('aria-busy="true"'), true);
    assert.equal(html.includes('Loading listings'), true);
  });

  await runTest('matchesAdminListingSearch handles direct, project, locality & role-gated owner search', () => {
    const sample = {
      id: 'res_test_1',
      slug: 'sample-slug',
      headline: 'Park View Home',
      configuration: '3 BHK',
      propertyType: 'INDEPENDENT_HOUSE' as const,
      typology: 'INDEPENDENT_HOUSE' as const,
      customProjectDisplay: null,
      customLocalityDisplay: null,
      ownerName: 'Priya Banerjee',
      brokerName: null,
      listingPartyDisplayName: null,
    };

    assert.equal(
      matchesAdminListingSearch(sample, 'independent house', {
        allowOwnerSearch: false,
      }),
      true
    );
    assert.equal(
      matchesAdminListingSearch(sample, 'priya', {
        allowOwnerSearch: false,
      }),
      false
    );
    assert.equal(
      matchesAdminListingSearch(sample, 'priya', {
        allowOwnerSearch: true,
      }),
      true
    );
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
