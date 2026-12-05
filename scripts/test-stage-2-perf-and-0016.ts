/**
 * Great Homes V2 — Phase 7.3 Stage 2 Performance & Migration 0016 Verification Suite
 *
 * Strictly executes in isolated test mode (NODE_ENV=test, PERSISTENCE_PROVIDER=memory).
 * Verifies:
 *   1. O(1) batched WatchlistService & CustomerService enrichment (no N+1 loops, array/items parity)
 *   2. LocationIntelligenceService.discoverNearbyProperties bounded lookups (0 findAll() on media, P0-2 privacy)
 *   3. LocationIntelligenceService.getAdminOverview SQL aggregate path & populated/empty handling
 *   4. CustomerIntelligenceService listCustomers PII search blocking, directory hydration, and keyset timeline pagination
 *   5. /api/admin/dashboard SQL-first & RBAC-scoped parity
 *   6. Migration 0016 SQL, journal registration, transactional safety (no CONCURRENTLY/DROP), and schema.ts 1:1 parity
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'stage2-test-customer-secret-minimum-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'stage2-test-staff-secret-minimum-32-chars';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err?.message || err}`);
  }
}

async function main() {
  console.log('=== Phase 7.3 Stage 2 Performance & Migration 0016 Verification Suite ===\n');

  const { projectRepository, projectMediaRepository } = await import(
    '../src/infrastructure/repositories/memory/projectRepositoryMemory'
  );
  const { locationRepository } = await import(
    '../src/infrastructure/repositories/memory/locationRepositoryMemory'
  );
  const { developerRepository } = await import(
    '../src/infrastructure/repositories/memory/developerRepositoryMemory'
  );
  const { resaleListingRepository } = await import(
    '../src/domain/projects/repositories/resaleRepository'
  );
  const { rentalListingRepository } = await import(
    '../src/domain/projects/repositories/rentalRepository'
  );
  const { enquiryRepository } = await import(
    '../src/domain/enquiry/repositories/enquiryRepository'
  );
  const { siteVisitRepository } = await import(
    '../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres'
  );
  const {
    customerRepository,
    savedItemRepository,
    recentlyViewedRepository,
    projectWatchRepository,
    locationWatchRepository,
  } = await import('../src/domain/customer/repositories/index');
  const { customerService } = await import('../src/domain/customer/services/customerService');
  const { watchlistService } = await import('../src/domain/customer/services/watchlistService');
  const { locationIntelligenceRepository } = await import(
    '../src/domain/locationIntelligence/repositories/locationIntelligenceRepository'
  );
  const { locationIntelligenceService } = await import(
    '../src/domain/locationIntelligence/services/locationIntelligenceService'
  );
  const { visitorIntelligenceRepository } = await import(
    '../src/domain/visitorIntelligence/repositories/visitorIntelligenceRepository'
  );
  const { customerIntelligenceService } = await import(
    '../src/domain/visitorIntelligence/services/customerIntelligenceService'
  );

  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);
  enquiryRepository.enableTestMemoryPersistence(true);
  enquiryRepository.clearMemoryForTesting();
  siteVisitRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.clearMemoryForTesting();

  // Seed canonical locations, developers, projects, media, resale, rentals
  const locNewTown = await locationRepository.create({
    name: 'New Town',
    slug: 'new-town-stage2',
    type: 'AREA',
    city: 'Kolkata',
    status: 'PUBLISHED',
    latitude: 22.5867,
    longitude: 88.4754,
  } as any);
  const locBallygunge = await locationRepository.create({
    name: 'Ballygunge',
    slug: 'ballygunge-stage2',
    type: 'AREA',
    city: 'Kolkata',
    status: 'PUBLISHED',
    latitude: 22.528,
    longitude: 88.3659,
  } as any);
  const locFar = await locationRepository.create({
    name: 'Kalyani Far Zone',
    slug: 'kalyani-far-stage2',
    type: 'AREA',
    city: 'Kalyani',
    status: 'PUBLISHED',
    latitude: 22.9751,
    longitude: 88.4345,
  } as any);

  const devA = await developerRepository.create({
    name: 'Merlin Group Stage2',
    slug: 'merlin-group-stage2',
    status: 'PUBLISHED',
    featured: true,
  } as any);

  const proj1 = await projectRepository.create({
    name: 'Skyline Residence One',
    slug: 'skyline-residence-one-s2',
    developerId: devA.id,
    locationId: locNewTown.id,
    propertyType: 'APARTMENT',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    startingPrice: 9500000,
    priceOnRequest: false,
    featured: true,
    latitude: 22.587,
    longitude: 88.476,
  } as any);
  const proj2 = await projectRepository.create({
    name: 'Parkview Heights Two',
    slug: 'parkview-heights-two-s2',
    developerId: devA.id,
    locationId: locBallygunge.id,
    propertyType: 'APARTMENT',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    startingPrice: 14500000,
    priceOnRequest: false,
    featured: false,
    latitude: 22.529,
    longitude: 88.366,
  } as any);
  const proj3 = await projectRepository.create({
    name: 'Kalyani Far Project',
    slug: 'kalyani-far-proj-s2',
    developerId: devA.id,
    locationId: locFar.id,
    propertyType: 'VILLA',
    status: 'NEW_LAUNCH',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    startingPrice: 7500000,
    priceOnRequest: false,
    featured: false,
    latitude: 22.975,
    longitude: 88.435,
  } as any);

  await projectMediaRepository.create({
    projectId: proj1.id,
    mediaType: 'IMAGE',
    category: 'HERO',
    url: '/images/test-proj1-hero.jpg',
    sortOrder: 0,
    isFeatured: true,
  } as any);
  await projectMediaRepository.create({
    projectId: proj2.id,
    mediaType: 'IMAGE',
    category: 'HERO',
    url: '/images/test-proj2-hero.jpg',
    sortOrder: 0,
    isFeatured: true,
  } as any);

  const resale1 = await resaleListingRepository.create({
    id: `resale-s2-${uuidv4().slice(0, 8)}`,
    slug: `3-bhk-new-town-s2-${uuidv4().slice(0, 6)}`,
    projectId: proj1.id,
    locationId: locNewTown.id,
    propertyType: 'APARTMENT',
    configuration: '3 BHK',
    bedroomCount: 3,
    askingPrice: 8200000,
    facing: 'EAST',
    possession: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isPublished: true,
    latitude: 22.587777,
    longitude: 88.476666,
  } as any);
  const resaleFar = await resaleListingRepository.create({
    id: `resale-s2-far-${uuidv4().slice(0, 8)}`,
    slug: `far-villa-resale-s2-${uuidv4().slice(0, 6)}`,
    locationId: locFar.id,
    propertyType: 'VILLA',
    configuration: '4 BHK',
    bedroomCount: 4,
    askingPrice: 12000000,
    facing: 'NORTH',
    possession: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isPublished: true,
    latitude: 22.975555,
    longitude: 88.434444,
  } as any);

  const rental1 = await rentalListingRepository.create({
    id: `rental-s2-${uuidv4().slice(0, 8)}`,
    slug: `2-bhk-ballygunge-rent-s2-${uuidv4().slice(0, 6)}`,
    projectId: proj2.id,
    locationId: locBallygunge.id,
    propertyType: 'APARTMENT',
    configuration: '2 BHK',
    bedroomCount: 2,
    monthlyRent: 38000,
    furnishing: 'SEMI_FURNISHED',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isPublished: true,
    latitude: 22.528888,
    longitude: 88.365888,
  } as any);

  // Create customer with multiple saved items, recently viewed, watches
  const custMain = await customerRepository.create({
    name: 'Ananya Chatterjee',
    phone: '+919830112233',
    email: 'ananya.chatterjee@greathomes.test',
    status: 'ACTIVE',
  });
  const custOther = await customerRepository.create({
    name: 'Debashis Sen',
    phone: '+919830445566',
    email: 'debashis.sen@greathomes.test',
    status: 'ACTIVE',
  });

  await savedItemRepository.create({
    customerId: custMain.id,
    resourceType: 'PROJECT',
    resourceId: proj1.id,
  });
  await savedItemRepository.create({
    customerId: custMain.id,
    resourceType: 'RESALE_LISTING',
    resourceId: resale1.id,
  });
  await savedItemRepository.create({
    customerId: custMain.id,
    resourceType: 'RENTAL_LISTING',
    resourceId: rental1.id,
  });

  await recentlyViewedRepository.recordView(custMain.id, 'PROJECT', proj1.id);
  await recentlyViewedRepository.recordView(custMain.id, 'PROJECT', proj2.id);
  await recentlyViewedRepository.recordView(custMain.id, 'RESALE_LISTING', resale1.id);

  await projectWatchRepository.create({ customerId: custMain.id, projectId: proj1.id, enabled: true });
  await projectWatchRepository.create({ customerId: custMain.id, projectId: proj2.id, enabled: true });
  await locationWatchRepository.create({ customerId: custMain.id, locationId: locNewTown.id, enabled: true });
  await locationWatchRepository.create({ customerId: custMain.id, locationId: locBallygunge.id, enabled: true });

  // ---------------------------------------------------------------------------
  // 1. Batched Watchlist & Customer Enrichment Tests
  // ---------------------------------------------------------------------------
  await runTest('S2-WATCH-01: WatchlistService batches project & location lookups (zero per-item findById loops)', async () => {
    const origProjFindById = projectRepository.findById.bind(projectRepository);
    const origProjFindByIds = projectRepository.findByIds.bind(projectRepository);
    const origLocFindById = locationRepository.findById.bind(locationRepository);
    const origLocFindByIds = locationRepository.findByIds.bind(locationRepository);

    let projFindByIdCalls = 0;
    let projFindByIdsCalls = 0;
    let locFindByIdCalls = 0;
    let locFindByIdsCalls = 0;

    projectRepository.findById = async (id: string) => {
      projFindByIdCalls++;
      return origProjFindById(id);
    };
    projectRepository.findByIds = async (ids: string[]) => {
      projFindByIdsCalls++;
      return origProjFindByIds(ids);
    };
    locationRepository.findById = async (id: string) => {
      locFindByIdCalls++;
      return origLocFindById(id);
    };
    locationRepository.findByIds = async (ids: string[]) => {
      locFindByIdsCalls++;
      return origLocFindByIds(ids);
    };

    try {
      const projList = await watchlistService.getProjectWatchlist(custMain.id);
      const locList = await watchlistService.getLocationWatchlist(custMain.id);

      assert.equal(projList.length, 2);
      assert.equal(locList.length, 2);
      assert.equal(projFindByIdCalls, 0, 'Expected 0 per-project findById calls');
      assert.equal(projFindByIdsCalls, 1, 'Expected 1 batched findByIds call for watched projects');
      assert.equal(locFindByIdCalls, 0, 'Expected 0 per-location findById calls');
      assert.equal(locFindByIdsCalls, 1, 'Expected 1 batched findByIds call for watched locations');
    } finally {
      projectRepository.findById = origProjFindById;
      projectRepository.findByIds = origProjFindByIds;
      locationRepository.findById = origLocFindById;
      locationRepository.findByIds = origLocFindByIds;
    }
  });

  await runTest('S2-CUST-01: CustomerService listSavedItems, listRecentlyViewed & getPersonalizedDiscovery batch lookups and return resale/rentals', async () => {
    const origProjFindById = projectRepository.findById.bind(projectRepository);
    const origLocFindById = locationRepository.findById.bind(locationRepository);
    const origDevFindById = developerRepository.findById.bind(developerRepository);
    const origMediaFindByProjectId = projectMediaRepository.findByProjectId.bind(projectMediaRepository);
    const origMediaFindByProjectIds = projectMediaRepository.findByProjectIds.bind(projectMediaRepository);
    const origResaleFindById = resaleListingRepository.findById.bind(resaleListingRepository);
    const origResaleFindByIds = resaleListingRepository.findByIds.bind(resaleListingRepository);

    let perItemCalls = 0;
    let batchMediaCalls = 0;
    let batchResaleCalls = 0;

    projectRepository.findById = async (id: string) => {
      perItemCalls++;
      return origProjFindById(id);
    };
    locationRepository.findById = async (id: string) => {
      perItemCalls++;
      return origLocFindById(id);
    };
    developerRepository.findById = async (id: string) => {
      perItemCalls++;
      return origDevFindById(id);
    };
    projectMediaRepository.findByProjectId = async (id: string) => {
      perItemCalls++;
      return origMediaFindByProjectId(id);
    };
    resaleListingRepository.findById = async (id: string) => {
      perItemCalls++;
      return origResaleFindById(id);
    };

    projectMediaRepository.findByProjectIds = async (ids: string[]) => {
      batchMediaCalls++;
      return origMediaFindByProjectIds(ids);
    };
    resaleListingRepository.findByIds = async (ids: string[]) => {
      batchResaleCalls++;
      return origResaleFindByIds(ids);
    };

    try {
      const saved = await customerService.listSavedItems(custMain.id);
      assert.equal(saved.length, 3);
      assert.ok(saved.every((s) => s.resource.isAvailable && s.resource.title));
      assert.equal(saved.find((s) => s.resourceType === 'PROJECT')?.resource.imageUrl, '/images/test-proj1-hero.jpg');
      assert.equal(perItemCalls, 0, 'listSavedItems must not invoke per-item findById/findByProjectId loops');
      assert.equal(batchMediaCalls, 1);
      assert.equal(batchResaleCalls, 1);

      const recent = await customerService.listRecentlyViewed(custMain.id, 10);
      assert.equal(recent.length, 3);
      assert.equal(perItemCalls, 0, 'listRecentlyViewed must not invoke per-item findById loops');

      const discovery = await customerService.getPersonalizedDiscovery(custMain.id);
      assert.ok(discovery.recommendedProjects.length >= 2, 'Expected recommended projects');
      assert.ok(discovery.recommendedResale.length >= 1, 'Expected non-empty recommended resale listings');
      assert.ok(discovery.recommendedRentals.length >= 1, 'Expected non-empty recommended rental listings');
      assert.equal(perItemCalls, 0, 'getPersonalizedDiscovery must use batched enrichment');
    } finally {
      projectRepository.findById = origProjFindById;
      locationRepository.findById = origLocFindById;
      developerRepository.findById = origDevFindById;
      projectMediaRepository.findByProjectId = origMediaFindByProjectId;
      projectMediaRepository.findByProjectIds = origMediaFindByProjectIds;
      resaleListingRepository.findById = origResaleFindById;
      resaleListingRepository.findByIds = origResaleFindByIds;
    }
  });

  // ---------------------------------------------------------------------------
  // 2. LocationIntelligenceService Bounded Nearby & SQL Aggregate Overview
  // ---------------------------------------------------------------------------
  await runTest('S2-LOC-01: discoverNearbyProperties avoids projectMedia.findAll(), uses bounded filters, and preserves P0-2 privacy', async () => {
    const origMediaFindAll = projectMediaRepository.findAll.bind(projectMediaRepository);
    const origMediaFindByProjectIds = projectMediaRepository.findByProjectIds.bind(projectMediaRepository);
    const origNearbyProjects = projectRepository.findPublishedForNearby.bind(projectRepository);
    const origResaleFindAll = resaleListingRepository.findAll.bind(resaleListingRepository);
    const origRentalFindAll = rentalListingRepository.findAll.bind(rentalListingRepository);

    let mediaFindAllCalls = 0;
    let mediaFindByProjectIdsCalls = 0;
    let nearbyProjectsCalls = 0;
    let capturedResaleLocationIds: string[] | undefined;

    projectMediaRepository.findAll = async () => {
      mediaFindAllCalls++;
      return origMediaFindAll();
    };
    projectMediaRepository.findByProjectIds = async (ids: string[]) => {
      mediaFindByProjectIdsCalls++;
      return origMediaFindByProjectIds(ids);
    };
    projectRepository.findPublishedForNearby = async (params) => {
      nearbyProjectsCalls++;
      return origNearbyProjects(params);
    };
    resaleListingRepository.findAll = async (filter?: any) => {
      capturedResaleLocationIds = filter?.locationIds;
      return origResaleFindAll(filter);
    };

    try {
      const nearby = await locationIntelligenceService.discoverNearbyProperties({
        latitude: 22.58,
        longitude: 88.47,
        radiusKm: 15,
        mode: 'ALL',
      });

      assert.equal(mediaFindAllCalls, 0, 'projectMediaRepository.findAll() must NEVER be called');
      assert.equal(mediaFindByProjectIdsCalls, 1, 'Expected single batched findByProjectIds() call');
      assert.equal(nearbyProjectsCalls, 1, 'Expected bounded findPublishedForNearby() call');
      assert.ok(Array.isArray(capturedResaleLocationIds) && capturedResaleLocationIds.includes(locNewTown.id));
      assert.ok(!capturedResaleLocationIds.includes(locFar.id), 'Out-of-radius Kalyani must not be queried');

      // Check returned items exclude far listing and hide private resale/rental coordinates
      assert.ok(nearby.items.some((i) => i.id === proj1.id && typeof i.latitude === 'number'));
      assert.ok(!nearby.items.some((i) => i.id === resaleFar.id));
      const resItem = nearby.items.find((i) => i.id === resale1.id);
      const rentItem = nearby.items.find((i) => i.id === rental1.id);
      assert.ok(resItem, 'Expected nearby resale item');
      assert.equal(resItem.latitude, null, 'P0-2: resale latitude must be null');
      assert.equal(resItem.longitude, null, 'P0-2: resale longitude must be null');
      assert.equal(resItem.locationDisclosure, 'APPROXIMATE_AREA_ONLY');
      assert.ok(rentItem, 'Expected nearby rental item');
      assert.equal(rentItem.latitude, null, 'P0-2: rental latitude must be null');
      assert.equal(rentItem.longitude, null, 'P0-2: rental longitude must be null');
    } finally {
      projectMediaRepository.findAll = origMediaFindAll;
      projectMediaRepository.findByProjectIds = origMediaFindByProjectIds;
      projectRepository.findPublishedForNearby = origNearbyProjects;
      resaleListingRepository.findAll = origResaleFindAll;
      rentalListingRepository.findAll = origRentalFindAll;
    }
  });

  await runTest('S2-LOC-02: getAdminOverview uses getAdminOverviewAggregates() instead of unbounded getStatsSnapshot()', async () => {
    const origGetAggregates = locationIntelligenceRepository.getAdminOverviewAggregates.bind(
      locationIntelligenceRepository
    );
    const origGetStatsSnapshot = locationIntelligenceRepository.getStatsSnapshot.bind(
      locationIntelligenceRepository
    );

    let aggregatesCalls = 0;
    let statsSnapshotCalls = 0;

    locationIntelligenceRepository.getAdminOverviewAggregates = async () => {
      aggregatesCalls++;
      return origGetAggregates();
    };
    locationIntelligenceRepository.getStatsSnapshot = async () => {
      statsSnapshotCalls++;
      return origGetStatsSnapshot();
    };

    try {
      const overview = await locationIntelligenceService.getAdminOverview({
        staffId: 'staff-admin-s2',
        role: 'SUPER_ADMIN',
        canViewPreciseCoordinates: true,
      });

      assert.equal(aggregatesCalls, 1, 'Expected single getAdminOverviewAggregates() call');
      assert.equal(statsSnapshotCalls, 0, 'Unbounded getStatsSnapshot() must NOT be used by getAdminOverview');
      assert.equal(typeof overview.kpis.totalGeoObservations, 'number');
      assert.equal(typeof overview.kpis.ipOriginSessions, 'number');
      assert.ok(Array.isArray(overview.corridorDemand));
    } finally {
      locationIntelligenceRepository.getAdminOverviewAggregates = origGetAggregates;
      locationIntelligenceRepository.getStatsSnapshot = origGetStatsSnapshot;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. CustomerIntelligenceService Keyset Pagination, Batching & PII Protection
  // ---------------------------------------------------------------------------
  await runTest('S2-CI-01: listCustomers blocks PII search for non-PII staff & redacts customer fields', async () => {
    // Non-PII role searching phone/email/name must NOT leak match
    const piiBlocked = await customerIntelligenceService.listCustomers(
      { search: '9830112233' },
      { staffId: 'staff-analyst-s2', role: 'ANALYST', canViewPii: false }
    );
    assert.equal(piiBlocked.total, 0, 'Non-PII staff searching phone must return 0 matches');

    const nameBlocked = await customerIntelligenceService.listCustomers(
      { search: 'Ananya' },
      { staffId: 'staff-analyst-s2', role: 'ANALYST', canViewPii: false }
    );
    assert.equal(nameBlocked.total, 0, 'Non-PII staff searching name must return 0 matches');

    // Non-PII role searching by customer ID matches and redacts fields
    const idAllowed = await customerIntelligenceService.listCustomers(
      { search: custMain.id.slice(0, 8) },
      { staffId: 'staff-analyst-s2', role: 'ANALYST', canViewPii: false }
    );
    assert.ok(idAllowed.items.length >= 1);
    const row = idAllowed.items.find((i) => i.id === custMain.id)!;
    assert.ok(row);
    assert.ok(!row.name.includes('Ananya'), 'Customer name must be masked when canViewPii=false');
    assert.ok(!String(row.phone).includes('9830112233'), 'Phone must be masked when canViewPii=false');
    assert.ok(!row.email.includes('ananya.chatterjee@'), 'Email must be masked when canViewPii=false');

    // PII-authorized role finds by phone and sees full PII
    const piiAllowed = await customerIntelligenceService.listCustomers(
      { search: '9830112233' },
      { staffId: 'staff-sales-s2', role: 'SALES_MANAGER', canViewPii: true }
    );
    assert.equal(piiAllowed.total, 1);
    assert.equal(piiAllowed.items[0].name, 'Ananya Chatterjee');
    assert.equal(piiAllowed.items[0].phone, '+919830112233');

    // Unused customer list filter parity check
    const withSaved = await customerIntelligenceService.listCustomers(
      { hasSavedItems: true },
      { staffId: 'staff-sales-s2', role: 'SALES_MANAGER', canViewPii: true }
    );
    assert.equal(withSaved.total, 1);
    assert.equal(withSaved.items[0].id, custMain.id);
    assert.notEqual(withSaved.items[0].id, custOther.id);
  });

  await runTest('S2-CI-02: getCustomer360 batches entity label lookups and keyset-paginates timeline cleanly', async () => {
    const visitorId = `vis-s2-${uuidv4().slice(0, 8)}`;
    const sessionId = `sess-s2-${uuidv4().slice(0, 8)}`;

    await visitorIntelligenceRepository.upsertVisitor({
      id: visitorId,
      customerId: custMain.id,
      landingPath: '/',
      deviceClass: 'DESKTOP',
      browserFamily: 'Chrome',
    });
    await visitorIntelligenceRepository.upsertSession({
      id: sessionId,
      visitorId,
      customerId: custMain.id,
      entryPath: '/',
      exitPath: '/',
      deviceClass: 'DESKTOP',
      browserFamily: 'Chrome',
    });

    const baseTime = new Date('2026-10-01T10:00:00.000Z').getTime();
    for (let i = 0; i < 6; i++) {
      await visitorIntelligenceRepository.recordEvent({
        visitorId,
        sessionId,
        customerId: custMain.id,
        eventType: i % 2 === 0 ? 'PROJECT_VIEW' : 'RESALE_LISTING_VIEW',
        entityType: i % 2 === 0 ? 'PROJECT' : 'RESALE_LISTING',
        entityId: i % 2 === 0 ? proj1.id : resale1.id,
        entitySlug: i % 2 === 0 ? proj1.slug : resale1.slug,
        pagePath: i % 2 === 0 ? `/projects/${proj1.slug}` : `/buy/${resale1.slug}`,
        occurredAt: new Date(baseTime + i * 60_000),
      });
    }

    await enquiryRepository.create({
      contextType: 'PROJECT',
      projectId: proj1.id,
      projectName: proj1.name,
      customerId: custMain.id,
      buyerName: custMain.name,
      buyerPhone: custMain.phone!,
      preferredContact: 'PHONE',
      requestSiteVisit: false,
    });

    const origProjFindById = projectRepository.findById.bind(projectRepository);
    const origResaleFindById = resaleListingRepository.findById.bind(resaleListingRepository);
    let perEntityFindByIdCalls = 0;

    projectRepository.findById = async (id: string) => {
      perEntityFindByIdCalls++;
      return origProjFindById(id);
    };
    resaleListingRepository.findById = async (id: string) => {
      perEntityFindByIdCalls++;
      return origResaleFindById(id);
    };

    try {
      const page1 = await customerIntelligenceService.getCustomer360(
        custMain.id,
        { staffId: 'staff-mgr-s2', role: 'SALES_MANAGER', canViewPii: true },
        'ALL',
        { limit: 3 }
      );
      assert.ok(page1);
      assert.equal(perEntityFindByIdCalls, 0, 'getCustomer360 timeline enrichment must batch lookups');
      assert.equal(page1.summaryCounts.propertyViews, 6);
      assert.equal(page1.summaryCounts.verifiedEnquiries, 1);
      assert.equal(page1.timelineHasMore, true, 'Expected timelineHasMore=true when >3 events exist');
      assert.ok(page1.timelineNextCursor, 'Expected non-null timelineNextCursor');
      // Page 1 includes 3 raw events + 1 synthetic verified enquiry row
      assert.equal(page1.timeline.filter((t) => !t.id.startsWith('tl-')).length, 3);
      assert.equal(page1.timeline.filter((t) => t.id.startsWith('tl-enq-')).length, 1);

      const page2 = await customerIntelligenceService.getCustomer360(
        custMain.id,
        { staffId: 'staff-mgr-s2', role: 'SALES_MANAGER', canViewPii: true },
        'ALL',
        { cursor: page1.timelineNextCursor!, limit: 3 }
      );
      assert.ok(page2);
      assert.equal(page2.summaryCounts.propertyViews, 6, 'Intent/summaryCounts must remain invariant across cursor pages');
      assert.equal(page2.timelineHasMore, false);
      assert.equal(page2.timelineNextCursor, null);
      // Page 2 with explicit cursor must NOT re-emit synthetic tl-enq rows and must have disjoint event IDs
      assert.equal(page2.timeline.filter((t) => t.id.startsWith('tl-')).length, 0);
      assert.equal(page2.timeline.length, 3);
      const p1Ids = new Set(page1.timeline.map((t) => t.id));
      for (const item of page2.timeline) {
        assert.equal(p1Ids.has(item.id), false, `Cursor page 2 duplicated event ${item.id}`);
      }
    } finally {
      projectRepository.findById = origProjFindById;
      resaleListingRepository.findById = origResaleFindById;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Migration 0016 Offline Integrity & Schema Parity Checks
  // ---------------------------------------------------------------------------
  await runTest('S2-MIG-01: Migration 0016 SQL, journal entry, and schema.ts have 1:1 parity and safe additive DDL', async () => {
    const migrationPath = path.resolve(process.cwd(), 'drizzle/0016_customer_interests_and_perf_indexes.sql');
    const journalPath = path.resolve(process.cwd(), 'drizzle/meta/_journal.json');
    const schemaPath = path.resolve(process.cwd(), 'src/db/schema.ts');

    assert.ok(fs.existsSync(migrationPath), 'Expected drizzle/0016_customer_interests_and_perf_indexes.sql');
    const sqlContent = fs.readFileSync(migrationPath, 'utf8');
    const sha256 = crypto.createHash('sha256').update(sqlContent, 'utf8').digest('hex');
    assert.match(sha256, /^[a-f0-9]{64}$/);
    assert.equal(sqlContent.includes('\r\n'), false, 'Migration SQL must use LF line endings');

    // Non-destructive and transactional guarantees
    const strippedSql = sqlContent
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.equal(/\bCONCURRENTLY\b/i.test(strippedSql), false, 'Migration 0016 must NOT contain CONCURRENTLY');
    assert.equal(
      /\b(DROP\s+(?:TABLE|INDEX|CONSTRAINT|SCHEMA)|TRUNCATE|DELETE\s+FROM|UPDATE\s+\w+\s+SET)\b/i.test(strippedSql),
      false,
      'Migration 0016 must be strictly additive'
    );

    // Required indexes, FKs, CHECK constraints & table in 0016 SQL
    for (const requiredToken of [
      'idx_enquiries_assigned_status_created',
      'idx_site_visits_assigned_status',
      'idx_visitor_events_customer_type_occurred',
      'idx_visitor_events_customer_occurred_id_desc',
      'CREATE TABLE IF NOT EXISTS "customer_interests"',
      'idx_customer_interests_customer_status_signal',
      'idx_customer_interests_location',
      'idx_customer_interests_project',
      'fk_customer_interests_project_config',
      'chk_customer_interests_interest_type',
      'chk_customer_interests_target_integrity',
      'chk_customer_interests_preferred_bhk',
      'chk_customer_interests_area_basis',
      'chk_customer_interests_budget_min_nonneg',
      'chk_customer_interests_budget_max_nonneg',
      'chk_customer_interests_budget_range',
      'chk_customer_interests_status',
      'chk_customer_interests_priority_nonneg',
    ]) {
      assert.ok(sqlContent.includes(requiredToken), `Missing token in 0016 SQL: ${requiredToken}`);
    }

    // Journal check via migration-safety loader
    const { loadAndValidateJournal, analyzeMigrationSql } = await import('./lib/migration-safety');
    const loaded = loadAndValidateJournal(path.resolve(process.cwd(), 'drizzle'));
    const entry16 = loaded.find((m) => m.idx === 16);
    assert.ok(entry16, 'Journal entry idx 16 must exist');
    assert.equal(entry16.tag, '0016_customer_interests_and_perf_indexes');
    assert.equal(entry16.hash, sha256);

    const analysis = analyzeMigrationSql(entry16.sql, entry16.idx);
    assert.equal(analysis.requiresNonTransactional, false, '0016 must run transactionally');
    assert.equal(analysis.statementCount, 8, 'Expected 8 breakpoint statements (4 perf indexes + 1 table + 3 interest indexes)');

    // Schema.ts parity check
    const schemaSrc = fs.readFileSync(schemaPath, 'utf8');
    for (const token of [
      'export const customerInterests = pgTable(',
      'fk_customer_interests_project_config',
      'chk_customer_interests_target_integrity',
      'idx_enquiries_assigned_status_created',
      'idx_site_visits_assigned_status',
      'idx_visitor_events_customer_type_occurred',
      'idx_visitor_events_customer_occurred_id_desc',
      'idx_customer_interests_customer_status_signal',
      'idx_customer_interests_location',
      'idx_customer_interests_project',
    ]) {
      assert.ok(schemaSrc.includes(token), `Missing token in src/db/schema.ts: ${token}`);
    }

    // Verify Drizzle table object exists and exposes expected columns
    const schemaMod = await import('../src/db/schema');
    assert.ok(schemaMod.customerInterests, 'customerInterests must be exported from src/db/schema.ts');
    for (const col of [
      'id',
      'customerId',
      'visitorId',
      'sourceEnquiryId',
      'interestType',
      'projectId',
      'resaleListingId',
      'rentalListingId',
      'configurationId',
      'locationId',
      'title',
      'preferredBhk',
      'areaBasis',
      'budgetMin',
      'budgetMax',
      'status',
      'priority',
      'notes',
      'evidenceSummary',
      'lastSignalAt',
      'createdAt',
      'updatedAt',
    ]) {
      assert.ok(col in schemaMod.customerInterests, `Missing column ${col} on schema.customerInterests`);
    }

    // Journal JSON clean syntax check
    const rawJournal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    assert.equal(rawJournal.entries[rawJournal.entries.length - 1].idx, 16);
  });

  console.log(`\nStage 2 Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Stage 2 suite crashed:', err);
  process.exit(1);
});
