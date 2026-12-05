import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'true';
process.env.GH_STAFF_SESSION_SECRET = 'test-only-staff-session-secret-that-is-at-least-32-chars';

import {
  MIN_DISTINCT_VISITORS_PUBLIC,
  buildAdminTrendingCsv,
  buildSafePublicInventoryFallback,
  buildTrendingSnapshotFromBuckets,
  clearTrendingSearchCacheForTesting,
  getAdminTrendingInsights,
  getPublicTrendingSuggestions,
  setTrendingSnapshotLoaderForTesting,
  type PublishedInventorySnapshot,
  type RawAggregatedBucketRow,
} from '../src/domain/search/trendingSearchService';
import {
  buildPublicInventorySuggestions,
  buildSmartTickerSuggestions,
  type SmartTickerPublicSeed,
} from '../src/domain/search/smartSearchTicker';
import { GET as getPublicTrendingRoute } from '../app/api/search/trending/route';
import { GET as getAdminTrendingRoute } from '../app/api/admin/customer-intelligence/trending/route';
import { GET as getAdminOverviewRoute } from '../app/api/admin/customer-intelligence/overview/route';
import { GET as getAdminCustomersRoute } from '../app/api/admin/customer-intelligence/customers/route';
import { GET as getAdminVisitorsRoute } from '../app/api/admin/customer-intelligence/visitors/route';
import {
  enableTestMemoryRateLimit,
  resetRateLimitStoreForTesting,
  setRateLimitBucketExecutorForTesting,
  RateLimitUnavailableError,
} from '../src/lib/rateLimit';
import { auditService } from '../src/domain/audit/auditService';
import { visitorIntelligenceRepository } from '../src/domain/visitorIntelligence/repositories/visitorIntelligenceRepository';
import { staffRepository } from '../src/domain/auth/repositories/staffRepository';
import {
  createStaffSessionToken,
  STAFF_SESSION_COOKIE,
} from '../src/domain/auth/authorizationBoundary';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository';
import { enquiryRepository } from '../src/domain/enquiry/repositories/enquiryRepository';
import { siteVisitRepository } from '../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres';
import { ensureSeedData } from '../src/infrastructure/seed';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import { projectRepository } from '../src/infrastructure/repositories/projectProvider';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`\x1b[32m[PASS]\x1b[0m ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`\x1b[31m[FAIL]\x1b[0m ${name}:`, err?.message || err);
  }
}

const staffUsersByRole = new Map<string, { id: string; sessionVersion: number }>();

function makeStaffRequest(
  url: string,
  role?: 'SUPER_ADMIN' | 'ADMIN' | 'ANALYST' | 'CONTENT_MANAGER' | 'PROPERTY_MANAGER'
): NextRequest {
  const headers = new Headers();
  if (role) {
    const user = staffUsersByRole.get(role);
    assert.ok(user, `Test staff user for role ${role} must be seeded`);
    const token = createStaffSessionToken(user.id, user.sessionVersion);
    headers.set('cookie', `${STAFF_SESSION_COOKIE}=${token}`);
  }
  return new NextRequest(url, { method: 'GET', headers });
}

function createMockInventory(opts?: { includeRentalsInNewTown?: boolean }): PublishedInventorySnapshot {
  const includeRentals = opts?.includeRentalsInNewTown ?? false;

  const newTownBhkProj = new Map<string, number>([
    ['3', 4],
    ['2.5', 2],
  ]);
  const newTownBhkResale = new Map<string, number>([['3', 2]]);
  const newTownBhkRental = includeRentals ? new Map<string, number>([['2', 2]]) : new Map();

  const saltLakeBhkProj = new Map<string, number>([['2', 2]]);
  const saltLakeBhkRental = new Map<string, number>([['2', 3]]);

  const rajarhatBhkProj = new Map<string, number>([['3', 3]]);
  const rajarhatStages = new Map([['READY_TO_MOVE' as const, 2]]);

  return {
    locations: new Map([
      [
        'loc-new-town',
        {
          id: 'loc-new-town',
          slug: 'new-town',
          name: 'New Town',
          featured: true,
          projectCount: 4,
          resaleCount: 2,
          rentalCount: includeRentals ? 2 : 0,
          stageCounts: new Map([['NEW_LAUNCH' as const, 2]]),
          projectBhkCounts: newTownBhkProj,
          resaleBhkCounts: newTownBhkResale,
          rentalBhkCounts: newTownBhkRental,
        },
      ],
      [
        'loc-salt-lake',
        {
          id: 'loc-salt-lake',
          slug: 'salt-lake',
          name: 'Salt Lake',
          featured: false,
          projectCount: 2,
          resaleCount: 0,
          rentalCount: 3,
          stageCounts: new Map(),
          projectBhkCounts: saltLakeBhkProj,
          resaleBhkCounts: new Map(),
          rentalBhkCounts: saltLakeBhkRental,
        },
      ],
      [
        'loc-rajarhat',
        {
          id: 'loc-rajarhat',
          slug: 'rajarhat',
          name: 'Rajarhat',
          featured: true,
          projectCount: 3,
          resaleCount: 0,
          rentalCount: 0,
          stageCounts: rajarhatStages,
          projectBhkCounts: rajarhatBhkProj,
          resaleBhkCounts: new Map(),
          rentalBhkCounts: new Map(),
        },
      ],
    ]),
    projects: new Map([
      [
        'proj-merlin-rise',
        {
          id: 'proj-merlin-rise',
          slug: 'merlin-rise',
          name: 'Merlin Rise',
          locationId: 'loc-rajarhat',
          locationName: 'Rajarhat',
          developerId: 'dev-merlin',
          status: 'READY_TO_MOVE',
          featured: true,
          bhks: new Set(['2', '3']),
        },
      ],
    ]),
    developers: new Map([
      [
        'dev-merlin',
        {
          id: 'dev-merlin',
          slug: 'merlin-group',
          name: 'Merlin Group',
          publishedProjectCount: 3,
        },
      ],
    ]),
    totals: {
      projects: 9,
      resale: 2,
      rental: includeRentals ? 5 : 3,
    },
  };
}

async function main() {
  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);
  enquiryRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.enableTestMemoryPersistence(true);
  enableTestMemoryRateLimit(true);
  await ensureSeedData();

  for (const role of ['ADMIN', 'ANALYST', 'CONTENT_MANAGER', 'PROPERTY_MANAGER'] as const) {
    const user = await staffRepository.create({
      id: `staff-2bc-${role.toLowerCase()}`,
      email: `${role.toLowerCase()}.2bc@greathomes.test`,
      name: `Test ${role}`,
      role,
      enabled: true,
      sessionVersion: 0,
    });
    staffUsersByRole.set(role, { id: user.id, sessionVersion: user.sessionVersion ?? 0 });
  }

  console.log('\n=== AUDIT.2 + Phase 2B + Phase 2C + Admin Reports Verification ===\n');

  // -------------------------------------------------------------------------
  // 1. AUDIT.2 Fail-Closed Audit Persistence Verification
  // -------------------------------------------------------------------------
  await runTest('AUDIT.2.1: Overview, Customers, Visitors, and Trending routes enforce 401/403 RBAC', async () => {
    const routes = [
      { name: 'overview', fn: getAdminOverviewRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/overview' },
      { name: 'customers', fn: getAdminCustomersRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/customers' },
      { name: 'visitors', fn: getAdminVisitorsRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/visitors' },
      { name: 'trending', fn: getAdminTrendingRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/trending' },
      { name: 'trending-csv', fn: getAdminTrendingRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/trending?format=csv' },
    ];

    for (const r of routes) {
      const unauthRes = await r.fn(makeStaffRequest(r.url));
      assert.equal(unauthRes.status, 401, `${r.name} must return 401 unauthenticated`);

      const cmRes = await r.fn(makeStaffRequest(r.url, 'CONTENT_MANAGER'));
      assert.equal(cmRes.status, 403, `${r.name} must return 403 for CONTENT_MANAGER`);

      const pmRes = await r.fn(makeStaffRequest(r.url, 'PROPERTY_MANAGER'));
      assert.equal(pmRes.status, 403, `${r.name} must return 403 for PROPERTY_MANAGER`);
    }
  });

  await runTest('AUDIT.2.2: Overview, Customers, Visitors, and Trending routes fail closed (HTTP 500) on audit persistence failure with sanitized responses', async () => {
    const originalRecord = auditService.record.bind(auditService);
    const leakedMessage =
      'FATAL: password authentication failed for user "postgres" (connection: 10.0.0.1:5432, SQL: INSERT INTO audit_logs)';
    (auditService as any).record = async () => {
      throw new Error(leakedMessage);
    };

    try {
      const routes = [
        { name: 'overview', fn: getAdminOverviewRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/overview' },
        { name: 'customers', fn: getAdminCustomersRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/customers' },
        { name: 'visitors', fn: getAdminVisitorsRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/visitors' },
        { name: 'trending', fn: getAdminTrendingRoute, url: 'http://localhost:3000/api/admin/customer-intelligence/trending' },
      ];

      for (const r of routes) {
        const res = await r.fn(makeStaffRequest(r.url, 'ADMIN'));
        assert.equal(res.status, 500, `${r.name} must fail closed with 500 when audit write fails`);
        const bodyText = await res.text();
        assert.ok(!bodyText.includes('postgres'), `${r.name} must never leak DB user`);
        assert.ok(!bodyText.includes('10.0.0.1'), `${r.name} must never leak DB host`);
        assert.ok(!bodyText.includes('INSERT INTO audit_logs'), `${r.name} must never leak SQL`);
      }
    } finally {
      (auditService as any).record = originalRecord;
    }
  });

  // -------------------------------------------------------------------------
  // 2. Phase 2B — Privacy Threshold, Distinct Visitors, Windows, Inventory
  // -------------------------------------------------------------------------
  await runTest('2B.1: Threshold enforcement — 4 distinct visitors suppressed publicly, 5 distinct visitors eligible', () => {
    const inv = createMockInventory({ includeRentalsInNewTown: false });
    const buckets: RawAggregatedBucketRow[] = [
      // 4 distinct visitors -> MUST be suppressed publicly, visible in admin suppressedLowVolume
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: '2.5',
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 4,
        distinctVisitors30d: 4,
      },
      // 5 distinct visitors -> MUST be publicly eligible
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: '3',
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 5,
        distinctVisitors30d: 5,
      },
    ];

    const snap = buildTrendingSnapshotFromBuckets(buckets, inv);
    assert.equal(MIN_DISTINCT_VISITORS_PUBLIC, 5);
    assert.equal(snap.publicEligible14d.length, 1);
    assert.equal(snap.publicEligible14d[0].label, '3 BHK flats in New Town');
    assert.equal(snap.suppressedLowVolume.length, 1);
    assert.equal(snap.suppressedLowVolume[0].label, '2.5 BHK flats in New Town');
    assert.equal(snap.suppressedLowVolume[0].distinctVisitors14d, 4);
    assert.equal(snap.suppressedLowVolume[0].suppressionReason, 'BELOW_THRESHOLD');
  });

  await runTest('2B.2: Anti-inflation & Windowing — 1 visitor x 50 searches = 1; 14d vs 30d window separation; >30d excluded', async () => {
    clearTrendingSearchCacheForTesting();
    const locations = await locationRepository.findAll();
    const publishedLocs = locations.filter(
      (l: any) => (!l.status || l.status === 'PUBLISHED') && !['STATE', 'CITY', 'DISTRICT'].includes((l.type || '').toUpperCase())
    );
    const projects = await projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true });
    const activeLocIds = new Set(projects.map((p: any) => p.locationId).filter(Boolean));
    const eligibleLocs = publishedLocs.filter((l: any) => activeLocIds.has(l.id));
    assert.ok(eligibleLocs.length >= 2, 'Seed data must include at least 2 active published locations');

    const locA = eligibleLocs[0];
    const locB = eligibleLocs[1];

    const baselineReport = await getAdminTrendingInsights({ bypassCache: true });
    const locABaseline14 =
      baselineReport.popularLocalities.find((l) => l.locationSlug === locA.slug)?.distinctVisitors14d ?? 0;
    const locABaseline30 =
      baselineReport.popularLocalities.find((l) => l.locationSlug === locA.slug)?.distinctVisitors30d ?? 0;
    const locBBaseline30 =
      baselineReport.popularLocalities.find((l) => l.locationSlug === locB.slug)?.distinctVisitors30d ?? 0;

    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    // 1 single visitor fires 50 duplicate/repeated searches for locA within 14 days -> MUST increment by +1 only
    for (let i = 0; i < 50; i++) {
      await visitorIntelligenceRepository.recordEvent({
        visitorId: 'vis-spammer-only-1',
        sessionId: `sess-spam-${i}`,
        eventType: i % 2 === 0 ? 'SEARCH_EXECUTED' : 'FILTER_APPLIED',
        pagePath: '/projects',
        entityType: 'LOCATION',
        entityId: locA.id,
        entitySlug: locA.slug,
        occurredAt: new Date(now - 2 * dayMs - i * 1000),
        clientEventId: `spam-evt-${i}`,
        metadata: {
          intentMode: 'PROJECTS',
          canonicalLocationId: locA.id,
          canonicalLocationSlug: locA.slug,
          query: `secret spam query +919876543210 private@example.com #${i}`,
        },
      });
    }

    // 5 distinct visitors search locB between 16 and 25 days ago (outside 14d, inside 30d)
    for (let v = 1; v <= 5; v++) {
      await visitorIntelligenceRepository.recordEvent({
        visitorId: `vis-30d-only-${v}`,
        sessionId: `sess-30d-${v}`,
        eventType: 'SEARCH_EXECUTED',
        pagePath: '/projects',
        entityType: 'LOCATION',
        entityId: locB.id,
        entitySlug: locB.slug,
        occurredAt: new Date(now - (15 + v) * dayMs),
        clientEventId: `win30-evt-${v}`,
        metadata: {
          intentMode: 'PROJECTS',
          canonicalLocationId: locB.id,
          canonicalLocationSlug: locB.slug,
          query: `raw private text for user ${v} email${v}@test.com`,
        },
      });
    }

    // 6 distinct visitors search locA 45 days ago (> 30d window -> MUST be completely excluded)
    for (let v = 1; v <= 6; v++) {
      await visitorIntelligenceRepository.recordEvent({
        visitorId: `vis-expired-45d-${v}`,
        sessionId: `sess-45d-${v}`,
        eventType: 'LOCATION_VIEW',
        pagePath: `/locations/${locA.slug}`,
        entityType: 'LOCATION',
        entityId: locA.id,
        entitySlug: locA.slug,
        occurredAt: new Date(now - 45 * dayMs),
        clientEventId: `exp45-evt-${v}`,
        metadata: {
          canonicalLocationId: locA.id,
          canonicalLocationSlug: locA.slug,
        },
      });
    }

    const adminReport = await getAdminTrendingInsights({ bypassCache: true });

    // locA must NOT be publicly eligible (baseline + 1 spammer < 5; 45d events excluded)
    const locAInPublic30 = adminReport.trendingSearches30d.find((i) => i.entitySlug === locA.slug);
    assert.equal(locAInPublic30, undefined, '50 searches by 1 visitor must NEVER qualify publicly');
    const locAStats = adminReport.popularLocalities.find((l) => l.locationSlug === locA.slug);
    assert.ok(locAStats, 'locA should appear in admin popularLocalities');
    assert.equal(
      locAStats!.distinctVisitors14d,
      locABaseline14 + 1,
      '50 searches by 1 visitor must increment distinct visitors by exactly 1'
    );
    assert.equal(
      locAStats!.distinctVisitors30d,
      locABaseline30 + 1,
      'Expired >30d visitors must be excluded from 30d count'
    );

    // locB must be absent from 14d public trending, present in 30d public trending (>=5 visitors)
    const locBInPublic14 = adminReport.trendingSearches14d.find((i) => i.entitySlug === locB.slug);
    assert.equal(locBInPublic14, undefined, '16-25d visitors must not qualify for 14d trending');
    const locBInPublic30 = adminReport.trendingSearches30d.find((i) => i.entitySlug === locB.slug);
    assert.ok(locBInPublic30, '5 distinct visitors in 16-25d window must qualify for 30d trending');
    assert.equal(locBInPublic30!.distinctVisitors30d, locBBaseline30 + 5);

    // Raw free-text & PII must NEVER appear anywhere in admin or public trending JSON
    const publicResp = await getPublicTrendingSuggestions({ mode: 'ALL', limit: 6 });
    const combinedJson = JSON.stringify({ adminReport, publicResp });
    assert.ok(!combinedJson.includes('secret spam query'), 'Raw query text must never appear');
    assert.ok(!combinedJson.includes('+919876543210'), 'Phone PII must never appear');
    assert.ok(!combinedJson.includes('private@example.com'), 'Email PII must never appear');
    assert.ok(!combinedJson.includes('vis-spammer-only-1'), 'Visitor IDs must never appear');
    assert.ok(!combinedJson.includes('sess-30d-1'), 'Session IDs must never appear');
  });

  await runTest('2B.3: Live Inventory Validation — zero-inventory rental/BHK/unpublished entities strictly excluded', () => {
    const inv = createMockInventory({ includeRentalsInNewTown: false });
    const buckets: RawAggregatedBucketRow[] = [
      // Rental in New Town has 0 verified rental listings -> MUST be excluded even with 12 distinct visitors!
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: '2',
        stage: null,
        mode: 'RENT',
        distinctVisitors14d: 12,
        distinctVisitors30d: 12,
      },
      // Rental in Salt Lake HAS 3 verified 2 BHK rental listings -> MUST be included!
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-salt-lake',
        projectId: null,
        developerId: null,
        bhk: '2',
        stage: null,
        mode: 'RENT',
        distinctVisitors14d: 7,
        distinctVisitors30d: 7,
      },
      // 5 BHK in New Town has 0 inventory -> MUST be excluded
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: '5',
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 9,
        distinctVisitors30d: 9,
      },
      // Unpublished/missing project ID -> MUST be excluded
      {
        bucketType: 'PROJECT',
        locationId: null,
        projectId: 'proj-unpublished-draft',
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'PROJECTS',
        distinctVisitors14d: 20,
        distinctVisitors30d: 20,
      },
      // Published Ready-to-Move project in Rajarhat -> MUST be included
      {
        bucketType: 'STAGE_LOCALITY',
        locationId: 'loc-rajarhat',
        projectId: null,
        developerId: null,
        bhk: null,
        stage: 'READY_TO_MOVE',
        mode: 'PROJECTS',
        distinctVisitors14d: 6,
        distinctVisitors30d: 6,
      },
    ];

    const snap = buildTrendingSnapshotFromBuckets(buckets, inv);
    const labels = snap.publicEligible14d.map((i) => i.label);

    assert.ok(!labels.some((l) => l.includes('rent in New Town')), 'Zero-inventory rental locality must be excluded');
    assert.ok(!labels.some((l) => l.includes('5 BHK')), 'Zero-inventory BHK must be excluded');
    assert.ok(labels.includes('2 BHK flats for rent in Salt Lake'), 'Verified rental inventory must be eligible');
    assert.ok(labels.includes('Ready to move in Rajarhat'), 'Verified stage inventory must be eligible');
    assert.equal(snap.publicEligible14d.length, 2);

    // Also confirm fallback never fabricates rent for zero-rental inventory
    const zeroRentalInv = createMockInventory({ includeRentalsInNewTown: false });
    zeroRentalInv.locations.get('loc-salt-lake')!.rentalCount = 0;
    zeroRentalInv.locations.get('loc-salt-lake')!.rentalBhkCounts.clear();
    const rentFallback = buildSafePublicInventoryFallback(zeroRentalInv, 'RENT', 6);
    assert.equal(rentFallback.length, 0, 'RENT fallback must return empty array when DB has 0 verified rental listings');
  });

  // -------------------------------------------------------------------------
  // 3. Public Endpoint GET /api/search/trending
  // -------------------------------------------------------------------------
  await runTest('2B.4: GET /api/search/trending validates params, strips visitor counts, sets CDN Cache-Control, no cookies', async () => {
    resetRateLimitStoreForTesting();
    enableTestMemoryRateLimit(true);

    const inv = createMockInventory({ includeRentalsInNewTown: true });
    const seededSnap = buildTrendingSnapshotFromBuckets(
      [
        {
          bucketType: 'BHK_LOCALITY',
          locationId: 'loc-new-town',
          projectId: null,
          developerId: null,
          bhk: '3',
          stage: null,
          mode: 'ALL',
          distinctVisitors14d: 11,
          distinctVisitors30d: 14,
        },
        {
          bucketType: 'BHK_LOCALITY',
          locationId: 'loc-new-town',
          projectId: null,
          developerId: null,
          bhk: '2.5',
          stage: null,
          mode: 'ALL',
          distinctVisitors14d: 3,
          distinctVisitors30d: 3,
        },
      ],
      inv
    );
    setTrendingSnapshotLoaderForTesting(async () => seededSnap);

    try {
      // Invalid mode -> 400
      const badModeRes = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?mode=COMMERCIAL')
      );
      assert.equal(badModeRes.status, 400);

      // Invalid limit -> 400
      const badLimitRes = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?limit=50')
      );
      assert.equal(badLimitRes.status, 400);

      // Valid request -> 200
      const res = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?mode=ALL&limit=6')
      );
      assert.equal(res.status, 200);
      assert.equal(
        res.headers.get('cache-control'),
        'public, s-maxage=300, stale-while-revalidate=900'
      );
      assert.equal(res.headers.get('set-cookie'), null, 'Public trending must never set cookies');

      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.source, 'TRENDING');
      assert.equal(json.items.length, 1);
      assert.equal(json.items[0].label, '3 BHK flats in New Town');

      // Strictly NO visitor counts or suppressed items in public payload
      const rawBody = JSON.stringify(json);
      assert.ok(!rawBody.includes('distinctVisitors'), 'Must never expose distinctVisitors publicly');
      assert.ok(!rawBody.includes('suppressionReason'), 'Must never expose suppression diagnostics publicly');
      assert.ok(!rawBody.includes('2.5 BHK'), 'Suppressed <5 item must never appear publicly');
    } finally {
      clearTrendingSearchCacheForTesting();
    }
  });

  await runTest('2B.5: GET /api/search/trending enforces fail-closed rate limiting (429 & 503)', async () => {
    const prevProvider = process.env.PERSISTENCE_PROVIDER;
    process.env.PERSISTENCE_PROVIDER = 'postgres';
    resetRateLimitStoreForTesting();

    try {
      // 429 check via custom bucket executor returning count > limit
      setRateLimitBucketExecutorForTesting({
        async consumeBucket() {
          return { requestCount: 61, expiresAtMs: Date.now() + 30_000 };
        },
      });
      const res429 = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?limit=4')
      );
      assert.equal(res429.status, 429, 'Exceeded rate limit must return 429');
      assert.ok(res429.headers.get('retry-after'), '429 must include Retry-After header');

      // 503 check when rate limiter fails closed
      setRateLimitBucketExecutorForTesting({
        async consumeBucket() {
          throw new RateLimitUnavailableError('Simulated backend outage');
        },
      });
      const res503 = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?limit=4')
      );
      assert.equal(res503.status, 503, 'Unavailable rate limiter must fail closed with 503');
    } finally {
      process.env.PERSISTENCE_PROVIDER = prevProvider;
      resetRateLimitStoreForTesting();
      enableTestMemoryRateLimit(true);
    }
  });

  // -------------------------------------------------------------------------
  // 4. Phase 2C — Smart Search Ticker 7-Tier Priority & Privacy Enforcement
  // -------------------------------------------------------------------------
  await runTest('2C.1: Smart Search Ticker enforces 7-tier priority order and deduplication without overriding strong intent', () => {
    const seed: SmartTickerPublicSeed = {
      popularLocations: [
        { name: 'Rajarhat', slug: 'rajarhat' },
        { name: 'New Town', slug: 'new-town' },
      ],
      featuredProjects: [{ name: 'Merlin Rise', slug: 'merlin-rise', locationName: 'Rajarhat' }],
      trendingSuggestions: [
        { label: '3 BHK flats in New Town', query: '3 BHK in New Town', mode: 'ALL' },
        { label: 'Ready to move in Rajarhat', query: 'Ready to move in Rajarhat', mode: 'PROJECTS' },
        { label: '2 BHK flats for rent in Salt Lake', query: '2 BHK for rent in Salt Lake', mode: 'RENT' },
      ],
    };

    // Case A: Partial personal signals -> Trending fills slots strictly AFTER personal tiers & BEFORE PUBLIC_INVENTORY
    const partial = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: true,
      preferences: { preferredLocations: ['New Town'], preferredBhk: ['3'] }, // Tier 1 (1 item: "3 BHK in New Town")
      authenticatedRecentlyViewed: [
        { resourceType: 'PROJECT', id: 'p1', title: 'Merlin Rise', locationName: 'Rajarhat', isAvailable: true },
      ], // Tier 2 (1 item)
      comparisonNames: ['Siddha Eden Lakeville'], // Tier 3 (1 item)
      recentSearches: ['4 BHK in EM Bypass'], // Tier 4 (1 item)
      locationContext: {
        optedOut: false,
        inKolkataMetro: true,
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Action Area II',
      }, // Tier 5 (1 item)
      publicInventoryDefaults: seed,
      maxItems: 6,
    });

    assert.equal(partial.length, 6);
    assert.equal(partial[0].source, 'PREFERENCE');
    assert.equal(partial[1].source, 'RECENTLY_VIEWED');
    assert.equal(partial[2].source, 'COMPARISON');
    assert.equal(partial[3].source, 'RECENT_SEARCH');
    assert.equal(partial[4].source, 'LOCATION_GPS');
    assert.equal(partial[5].source, 'TRENDING');
    // Deduplication check: "3 BHK in New Town" already in Tier 1, so Tier 6 skips it and picks "Ready to move in Rajarhat"
    assert.equal(partial[5].prefillQuery, 'Ready to move in Rajarhat');

    // Case B: Strong customer intent fills all 6 slots -> Trending NEVER overrides customer intent
    const strongIntent = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: true,
      preferences: { preferredLocations: ['New Town', 'Salt Lake'], preferredBhk: ['3'], budgetMax: 9500000 }, // 2 items
      authenticatedRecentlyViewed: [
        { resourceType: 'PROJECT', id: 'p1', title: 'Merlin Rise', locationName: 'Rajarhat', isAvailable: true },
        { resourceType: 'PROJECT', id: 'p2', title: 'Natural Quest', locationName: 'EM Bypass', isAvailable: true },
      ], // 2 items
      comparisonNames: ['Siddha Eden Lakeville'], // 1 item
      recentSearches: ['4 BHK in Ballygunge'], // 1 item
      publicInventoryDefaults: seed,
      maxItems: 6,
    });

    assert.equal(strongIntent.length, 6);
    assert.ok(
      strongIntent.every((s) => s.source !== 'TRENDING'),
      'Trending must never displace 6 higher-priority customer intent suggestions'
    );
  });

  await runTest('2C.2: Opt-out / DNT / GPC visitors receive deterministic PUBLIC_INVENTORY defaults ONLY (zero TRENDING)', () => {
    const seed: SmartTickerPublicSeed = {
      popularLocations: [
        { name: 'Rajarhat', slug: 'rajarhat' },
        { name: 'New Town', slug: 'new-town' },
      ],
      featuredProjects: [{ name: 'Merlin Rise', slug: 'merlin-rise', locationName: 'Rajarhat' }],
      trendingSuggestions: [
        { label: '3 BHK flats in New Town', query: '3 BHK in New Town', mode: 'ALL' },
        { label: 'Ready to move in Rajarhat', query: 'Ready to move in Rajarhat', mode: 'PROJECTS' },
      ],
    };

    const ssrDefaults = buildPublicInventorySuggestions(seed, 6);
    assert.ok(ssrDefaults.every((s) => s.source === 'PUBLIC_INVENTORY'));

    const optedOut = buildSmartTickerSuggestions({
      optedOut: true,
      isAuthenticated: true,
      preferences: { preferredLocations: ['New Town'], preferredBhk: ['3'] },
      recentSearches: ['Penthouse in Alipore'],
      trendingSuggestions: seed.trendingSuggestions,
      publicInventoryDefaults: seed,
      maxItems: 6,
    });

    assert.deepEqual(optedOut, ssrDefaults, 'Opted-out visitors must receive PUBLIC_INVENTORY defaults only');
    assert.ok(optedOut.every((s) => s.source === 'PUBLIC_INVENTORY'));
  });

  await runTest('2C.3: Architectural guards — ISR revalidate=60, no cookies/headers in app/page.tsx, no extra client fetch in ticker hook', () => {
    const pageSrc = fs.readFileSync(path.join(process.cwd(), 'app/page.tsx'), 'utf8');
    assert.ok(pageSrc.includes('export const revalidate = 60;'), 'app/page.tsx must retain revalidate = 60');
    assert.ok(!/\bcookies\s*\(/.test(pageSrc), 'app/page.tsx must not call cookies()');
    assert.ok(!/\bheaders\s*\(/.test(pageSrc), 'app/page.tsx must not call headers()');

    const hookSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/search/useSmartSearchTicker.ts'),
      'utf8'
    );
    assert.ok(
      !hookSrc.includes('/api/search/trending'),
      'useSmartSearchTicker must not add an extra client fetch to /api/search/trending on homepage'
    );

    const universalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/search/UniversalSearch.tsx'),
      'utf8'
    );
    assert.ok(
      !universalSrc.includes('setQuery(activeSuggestion'),
      'UniversalSearch must preserve Phase 1 placeholder-only contract (no auto-prefill)'
    );
  });

  // -------------------------------------------------------------------------
  // 5. Admin Reports & Insights API + CSV Export
  // -------------------------------------------------------------------------
  await runTest('ADMIN.1: GET /api/admin/customer-intelligence/trending returns aggregate JSON + CSV with formula neutralization & zero PII', async () => {
    const inv = createMockInventory({ includeRentalsInNewTown: true });
    // Inject a developer with a formula-like name to verify CSV formula neutralization
    inv.developers.set('dev-formula', {
      id: 'dev-formula',
      slug: 'formula-dev',
      name: '=CMD|calc!A0 Group',
      publishedProjectCount: 1,
    });
    const seededSnap = buildTrendingSnapshotFromBuckets(
      [
        {
          bucketType: 'BHK_LOCALITY',
          locationId: 'loc-new-town',
          projectId: null,
          developerId: null,
          bhk: '3',
          stage: null,
          mode: 'ALL',
          distinctVisitors14d: 8,
          distinctVisitors30d: 12,
        },
        {
          bucketType: 'BHK_LOCALITY',
          locationId: 'loc-salt-lake',
          projectId: null,
          developerId: null,
          bhk: '2',
          stage: null,
          mode: 'RENT',
          distinctVisitors14d: 2,
          distinctVisitors30d: 3,
        },
        {
          bucketType: 'INTENT_DEMAND',
          locationId: null,
          projectId: null,
          developerId: null,
          bhk: null,
          stage: null,
          mode: 'BUY',
          distinctVisitors14d: 10,
          distinctVisitors30d: 15,
        },
        {
          bucketType: 'INTENT_DEMAND',
          locationId: null,
          projectId: null,
          developerId: null,
          bhk: null,
          stage: null,
          mode: 'RENT',
          distinctVisitors14d: 5,
          distinctVisitors30d: 5,
        },
        {
          bucketType: 'DEVELOPER',
          locationId: null,
          projectId: null,
          developerId: 'dev-formula',
          bhk: null,
          stage: null,
          mode: 'PROJECTS',
          distinctVisitors14d: 6,
          distinctVisitors30d: 6,
        },
      ],
      inv
    );
    setTrendingSnapshotLoaderForTesting(async () => seededSnap);

    try {
      // JSON endpoint for ANALYST (has customer_intelligence.read without PII)
      const jsonRes = await getAdminTrendingRoute(
        makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/trending', 'ANALYST')
      );
      assert.equal(jsonRes.status, 200);
      assert.equal(jsonRes.headers.get('cache-control'), 'no-store');
      const payload = await jsonRes.json();
      assert.equal(payload.success, true);
      assert.equal(payload.data.trendingSearches14d.length >= 1, true);
      assert.equal(payload.data.suppressedLowVolume.length, 1);
      assert.equal(payload.data.suppressedLowVolume[0].distinctVisitors30d, 3);
      assert.ok(Array.isArray(payload.data.buyVsRentDemand));

      // CSV endpoint
      const csvRes = await getAdminTrendingRoute(
        makeStaffRequest(
          'http://localhost:3000/api/admin/customer-intelligence/trending?format=csv',
          'ANALYST'
        )
      );
      assert.equal(csvRes.status, 200);
      assert.ok((csvRes.headers.get('content-type') || '').includes('text/csv'));
      assert.ok((csvRes.headers.get('content-disposition') || '').includes('attachment;'));
      assert.equal(csvRes.headers.get('cache-control'), 'no-store');

      const csvText = await csvRes.text();
      assert.ok(csvText.includes('Trending Searches (14d)'));
      assert.ok(csvText.includes('Buy vs Rent Demand'));
      assert.ok(csvText.includes('Suppressed Low-Volume (<5 Visitors, Admin Only)'));
      assert.ok(csvText.includes('"\'=CMD|calc!A0 Group"'), 'CSV export must neutralize leading formula characters');

      // Direct CSV builder check
      const directCsv = buildAdminTrendingCsv(payload.data);
      assert.equal(directCsv, csvText);
      assert.ok(csvText.includes('Public Status (14d)'), 'CSV must expose independent 14d eligibility status');
      assert.ok(csvText.includes('Public Status (30d)'), 'CSV must expose independent 30d eligibility status');
      assert.ok(csvText.includes('Supply Status'), 'CSV must expose inventory supply status');
    } finally {
      clearTrendingSearchCacheForTesting();
    }
  });

  await runTest('2B.6: Independent 14d vs 30d >=5 eligibility across localities, BHK+locality, projects, developers, and demand-vs-inventory status', async () => {
    const inv = createMockInventory({ includeRentalsInNewTown: false });
    // Force zero verified rental listings across all locations to test genuine demand with NO_INVENTORY
    inv.locations.get('loc-salt-lake')!.rentalCount = 0;
    inv.locations.get('loc-salt-lake')!.rentalBhkCounts.clear();
    inv.totals.rental = 0;

    const buckets: RawAggregatedBucketRow[] = [
      // Locality with 4 visitors in 14d and 6 in 30d -> suppressed in 14d, eligible in 30d
      {
        bucketType: 'LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 4,
        distinctVisitors30d: 6,
      },
      // Locality with 2 visitors in 14d and 3 in 30d -> suppressed in BOTH windows
      {
        bucketType: 'LOCALITY',
        locationId: 'loc-salt-lake',
        projectId: null,
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 2,
        distinctVisitors30d: 3,
      },
      // BHK+Locality with 3 visitors in 14d and 5 in 30d -> suppressed in 14d, eligible in 30d
      {
        bucketType: 'BHK_LOCALITY',
        locationId: 'loc-new-town',
        projectId: null,
        developerId: null,
        bhk: '3',
        stage: null,
        mode: 'ALL',
        distinctVisitors14d: 3,
        distinctVisitors30d: 5,
      },
      // Project with 4 visitors in 14d and 7 in 30d -> suppressed in 14d, eligible in 30d
      {
        bucketType: 'PROJECT',
        locationId: null,
        projectId: 'proj-merlin-rise',
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'PROJECTS',
        distinctVisitors14d: 4,
        distinctVisitors30d: 7,
      },
      // Developer with 1 visitor in 14d and 5 in 30d -> suppressed in 14d, eligible in 30d
      {
        bucketType: 'DEVELOPER',
        locationId: null,
        projectId: null,
        developerId: 'dev-merlin',
        bhk: null,
        stage: null,
        mode: 'PROJECTS',
        distinctVisitors14d: 1,
        distinctVisitors30d: 5,
      },
      // Genuine rental search demand (2 visitors) despite 0 verified rental listings
      {
        bucketType: 'INTENT_DEMAND',
        locationId: null,
        projectId: null,
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'RENT',
        distinctVisitors14d: 2,
        distinctVisitors30d: 2,
      },
      {
        bucketType: 'INTENT_DEMAND',
        locationId: null,
        projectId: null,
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'PROJECTS',
        distinctVisitors14d: 6,
        distinctVisitors30d: 8,
      },
      {
        bucketType: 'INTENT_DEMAND',
        locationId: null,
        projectId: null,
        developerId: null,
        bhk: null,
        stage: null,
        mode: 'BUY',
        distinctVisitors14d: 4,
        distinctVisitors30d: 5,
      },
    ];

    const snap = buildTrendingSnapshotFromBuckets(buckets, inv);

    // 14d has ZERO publicly eligible items because every single bucket has < 5 visitors in 14d
    assert.equal(snap.publicEligible14d.length, 0, 'No bucket with <5 visitors in 14d may be eligible in 14d');
    assert.equal(snap.publicEligible30d.length, 4, 'Exactly 4 buckets with >=5 visitors in 30d should be eligible in 30d');

    // Popular Localities window-specific eligibility
    const newTown = snap.popularLocalities.find((l) => l.locationId === 'loc-new-town')!;
    const saltLake = snap.popularLocalities.find((l) => l.locationId === 'loc-salt-lake')!;
    assert.equal(newTown.publicEligible14d, false, 'Locality with 4 visitors in 14d must be suppressed in 14d');
    assert.equal(newTown.publicEligible30d, true, 'Locality with 6 visitors in 30d must be eligible in 30d');
    assert.equal(saltLake.publicEligible14d, false, 'Locality with 2 visitors in 14d must be suppressed in 14d');
    assert.equal(saltLake.publicEligible30d, false, 'Locality with 3 visitors in 30d must be suppressed in 30d');

    // BHK + Locality window-specific eligibility
    const bhk3 = snap.bhkLocalityDemand[0];
    assert.equal(bhk3.publicEligible14d, false, 'BHK+locality with 3 visitors in 14d must be suppressed in 14d');
    assert.equal(bhk3.publicEligible30d, true, 'BHK+locality with 5 visitors in 30d must be eligible in 30d');

    // Project window-specific eligibility
    const proj = snap.popularProjects[0];
    assert.equal(proj.publicEligible14d, false, 'Project with 4 visitors in 14d must be suppressed in 14d');
    assert.equal(proj.publicEligible30d, true, 'Project with 7 visitors in 30d must be eligible in 30d');

    // Developer window-specific eligibility
    const dev = snap.popularDevelopers[0];
    assert.equal(dev.publicEligible14d, false, 'Developer with 1 visitor in 14d must be suppressed in 14d');
    assert.equal(dev.publicEligible30d, true, 'Developer with 5 visitors in 30d must be eligible in 30d');

    // Window-specific suppressed diagnostics
    assert.equal(snap.suppressedLowVolume14d.length, 5, 'All 5 buckets (<5 in 14d) must appear in 14d suppressed diagnostics');
    assert.equal(snap.suppressedLowVolume30d.length, 1, 'Only Salt Lake (<5 in 30d) must appear in 30d suppressed diagnostics');
    assert.equal(snap.suppressedLowVolume30d[0].entitySlug, 'salt-lake');

    // Demand vs. Available Inventory clarity
    const rentDemand = snap.buyVsRentDemand.find((d) => d.mode === 'RENT')!;
    assert.equal(rentDemand.distinctVisitors14d, 2, 'Genuine rental demand must remain visible');
    assert.equal(rentDemand.availableInventoryCount, 0, 'Zero verified rental inventory must not be fabricated');
    assert.equal(rentDemand.supplyStatus, 'NO_INVENTORY');
    assert.equal(rentDemand.inventoryUnitLabel, 'verified rental listings');

    const buyDemand = snap.buyVsRentDemand.find((d) => d.mode === 'BUY')!;
    assert.equal(buyDemand.availableInventoryCount, 2);
    assert.equal(buyDemand.supplyStatus, 'LIMITED');

    const projDemand = snap.buyVsRentDemand.find((d) => d.mode === 'PROJECTS')!;
    assert.equal(projDemand.availableInventoryCount, 9);
    assert.equal(projDemand.supplyStatus, 'AVAILABLE');

    // Public API must NEVER expose Salt Lake (<5 in both windows) and must return [] for RENT with 0 inventory
    setTrendingSnapshotLoaderForTesting(async () => snap);
    try {
      const publicAllRes = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?mode=ALL&limit=10')
      );
      assert.equal(publicAllRes.status, 200);
      const publicAllJson = await publicAllRes.json();
      assert.equal(publicAllJson.windowDays, 30, 'When 14d has 0 eligible items, 30d backfill is used');
      assert.ok(
        !JSON.stringify(publicAllJson).includes('Salt Lake'),
        'Suppressed locality (<5 in both windows) must NEVER appear in public API responses'
      );

      const publicRentRes = await getPublicTrendingRoute(
        new NextRequest('http://localhost:3000/api/search/trending?mode=RENT&limit=6')
      );
      assert.equal(publicRentRes.status, 200);
      const publicRentJson = await publicRentRes.json();
      assert.equal(publicRentJson.items.length, 0, 'RENT public endpoint must return empty when 0 verified rentals exist');

      // CSV must show New Town suppressed in 14d and eligible in 30d
      const adminReport = await getAdminTrendingInsights({ bypassCache: true });
      const csv = buildAdminTrendingCsv(adminReport);
      assert.ok(
        csv.includes('"Popular Localities","New Town","ALL","LOCALITY","4","6","6","AVAILABLE","SUPPRESSED_BELOW_THRESHOLD","PUBLIC_ELIGIBLE"'),
        'CSV must distinguish 14d suppressed from 30d eligible for Popular Localities'
      );
      assert.ok(
        csv.includes('"Buy vs Rent Demand","Rentals","RENT","INTENT_DEMAND"') && csv.includes('"NO_INVENTORY"'),
        'CSV must report NO_INVENTORY for Rentals with 0 verified listings'
      );
    } finally {
      clearTrendingSearchCacheForTesting();
    }
  });

  console.log('\n----------------------------------------------------------------');
  console.log(`SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('----------------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test error:', err);
  process.exit(1);
});
