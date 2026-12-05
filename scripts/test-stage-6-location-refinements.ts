/**
 * Phase 7.3 — Stage 6 Location Intelligence Refinements Verification Suite
 *
 * Verifies:
 * 1. S6-CORR-01: corridorDemand exposes activeInterestsCount and interestedCustomersCount
 *    aggregated from LOCATION and PROJECT customer_interests (excluding PAUSED/ARCHIVED).
 * 2. S6-AGG-01: getAdminOverview uses getAdminOverviewAggregates() and does not regress
 *    to unbounded raw table scans.
 * 3. S6-PRIV-01: P0-2 strict RBAC coordinate masking on getAdminOverview and
 *    getVisitorLocationHistory (SALES_EXECUTIVE / ANALYST redacted; SUPER_ADMIN unmasked).
 * 4. S6-API-01: /api/admin/location-intelligence/visitors/[id] enforces RBAC & P0-2 masking.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'stage6-test-customer-secret-minimum-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'stage6-test-staff-secret-minimum-32-chars';
const TEST_RUNNER_SECRET = 'stage6-runner-shared-secret-minimum-32-chars-ok';
process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;

function makeStaffRequest(url: string, role?: string): NextRequest {
  if (!role) {
    return new NextRequest(url, { method: 'GET' });
  }
  const staffId = `staff-${role.toLowerCase()}`;
  return new NextRequest(url, {
    method: 'GET',
    headers: {
      'x-staff-test-token': TEST_RUNNER_SECRET,
      'x-staff-role': role,
      'x-staff-user': staffId,
      'x-staff-email': `${staffId}@greathomes.test`,
    },
  });
}

async function main() {
  const { locationIntelligenceService } = await import(
    '../src/domain/locationIntelligence/services/locationIntelligenceService.ts'
  );
  const { locationIntelligenceRepository } = await import(
    '../src/domain/locationIntelligence/repositories/locationIntelligenceRepository.ts'
  );
  const { customerInterestRepository } = await import(
    '../src/domain/visitorIntelligence/repositories/customerInterestRepository.ts'
  );
  const { locationRepository } = await import(
    '../src/infrastructure/repositories/memory/locationRepositoryMemory.ts'
  );
  const { projectRepository } = await import(
    '../src/infrastructure/repositories/memory/projectRepositoryMemory.ts'
  );
  const { GET: getVisitorLocationRoute } = await import(
    '../app/api/admin/location-intelligence/visitors/[id]/route.ts'
  );

  let passed = 0;
  let failed = 0;

  async function runTest(id: string, name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  PASS [${id}] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  FAIL [${id}] ${name}:`, err?.message || err);
      failed++;
    }
  }

  console.log('\n=== Phase 7.3 Stage 6 — Location Intelligence Refinements Verification ===\n');

  const targetLocation = await locationRepository.create({
    id: crypto.randomUUID(),
    name: 'New Town Action Area I',
    slug: `new-town-aa1-${Date.now()}`,
    type: 'LOCALITY',
    latitude: 22.5867,
    longitude: 88.4171,
    isActive: true,
    displayOrder: 1,
  } as any);

  const projectInTargetLoc = await projectRepository.create({
    id: crypto.randomUUID(),
    name: 'Stage 6 Corridor Towers',
    slug: `stage6-corridor-towers-${Date.now()}`,
    locationId: targetLocation.id,
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    propertyType: 'APARTMENT',
    status: 'UNDER_CONSTRUCTION',
  } as any);

  const custA = `s6-cust-a-${Date.now()}`;
  const custB = `s6-cust-b-${Date.now()}`;
  const visitorId = `vis-s6-${Date.now()}`;
  const sessionId = `sess-s6-${Date.now()}`;

  await customerInterestRepository.create({
    customerId: custA,
    interestType: 'LOCATION',
    locationId: targetLocation.id,
    title: `Active interest in ${targetLocation.name}`,
    status: 'ACTIVE',
    priority: 10,
  });
  await customerInterestRepository.create({
    customerId: custA,
    interestType: 'LOCATION',
    locationId: targetLocation.id,
    title: `Paused interest in ${targetLocation.name}`,
    status: 'PAUSED',
    priority: 50,
  });
  await customerInterestRepository.create({
    customerId: custB,
    interestType: 'PROJECT',
    projectId: projectInTargetLoc.id,
    title: `Active project interest in ${projectInTargetLoc.name}`,
    status: 'ACTIVE',
    priority: 20,
  });

  await locationIntelligenceRepository.upsertLocationConsent({
    visitorId,
    customerId: custA,
    consentStatus: 'GRANTED',
    triggerContext: 'NEARBY_PAGE',
    policyVersion: 'phase7-v1',
    now: new Date(),
  });
  await locationIntelligenceRepository.recordLocationObservation({
    visitorId,
    sessionId,
    customerId: custA,
    sourceType: 'BROWSER_GPS',
    sourceHeader: 'navigator.geolocation',
    consentState: 'GRANTED',
    countryCode: 'IN',
    countryName: 'India',
    regionCode: 'WB',
    regionName: 'West Bengal',
    city: 'Kolkata',
    postalCode: null,
    timezone: 'Asia/Kolkata',
    approxLatitude: 22.5867,
    approxLongitude: 88.4171,
    preciseLatitude: 22.58671,
    preciseLongitude: 88.41712,
    accuracyMeters: 25,
    nearestLocationId: targetLocation.id,
    nearestLocationName: targetLocation.name,
    nearestDistanceKm: 1.1,
    movementDeltaKm: 2.4,
    isSignificantMove: true,
    ipHash: null,
    observedAt: new Date(),
  });

  await runTest(
    'S6-CORR-01',
    'corridorDemand aggregates activeInterestsCount and interestedCustomersCount (excluding PAUSED)',
    async () => {
      const overview = await locationIntelligenceService.getAdminOverview({
        staffId: 'staff-super-admin',
        role: 'SUPER_ADMIN',
        canViewPreciseCoordinates: true,
      });
      const row = overview.corridorDemand.find((c) => c.locationId === targetLocation.id);
      assert.ok(row, `Expected corridorDemand to contain ${targetLocation.name}`);
      assert.equal(
        row.activeInterestsCount,
        2,
        `Expected exactly 2 active interests (1 LOCATION + 1 PROJECT, excluding PAUSED), got ${row.activeInterestsCount}`
      );
      assert.equal(
        row.interestedCustomersCount,
        2,
        `Expected exactly 2 distinct interested customers, got ${row.interestedCustomersCount}`
      );
    }
  );

  await runTest(
    'S6-AGG-01',
    'getAdminOverview delegates to getAdminOverviewAggregates() SQL-backed aggregator',
    async () => {
      let called = 0;
      const orig = locationIntelligenceRepository.getAdminOverviewAggregates.bind(
        locationIntelligenceRepository
      );
      (locationIntelligenceRepository as any).getAdminOverviewAggregates = async (...args: any[]) => {
        called += 1;
        return orig(...args);
      };
      try {
        await locationIntelligenceService.getAdminOverview({
          staffId: 'staff-analyst',
          role: 'ANALYST',
          canViewPreciseCoordinates: false,
        });
        assert.equal(called, 1, 'Expected getAdminOverviewAggregates to be called exactly once');
      } finally {
        (locationIntelligenceRepository as any).getAdminOverviewAggregates = orig;
      }
    }
  );

  await runTest(
    'S6-PRIV-01',
    'P0-2 masking hides exact GPS coordinates for ANALYST/SALES_EXECUTIVE and reveals for SUPER_ADMIN',
    async () => {
      const salesOverview = await locationIntelligenceService.getAdminOverview({
        staffId: 'staff-sales',
        role: 'SALES_EXECUTIVE',
        canViewPreciseCoordinates: false,
      });
      const salesObs = salesOverview.recentObservations.find((o) => o.visitorId === visitorId);
      assert.ok(salesObs, 'Expected visitor GPS observation in recentObservations');
      assert.equal(salesObs.preciseLatitude, null, 'SALES_EXECUTIVE must not see preciseLatitude');
      assert.equal(salesObs.preciseLongitude, null, 'SALES_EXECUTIVE must not see preciseLongitude');
      assert.equal(salesObs.preciseRedacted, true, 'preciseRedacted must be true for SALES_EXECUTIVE');

      const adminHistory = await locationIntelligenceService.getVisitorLocationHistory(visitorId, {
        staffId: 'staff-super-admin',
        role: 'SUPER_ADMIN',
        canViewPreciseCoordinates: true,
      });
      assert.equal(adminHistory.canViewPreciseCoordinates, true);
      assert.equal(adminHistory.observations.length, 1);
      assert.equal(adminHistory.observations[0].preciseLatitude, 22.58671);
      assert.equal(adminHistory.observations[0].preciseRedacted, false);

      const analystHistory = await locationIntelligenceService.getVisitorLocationHistory(visitorId, {
        staffId: 'staff-analyst',
        role: 'ANALYST',
        canViewPreciseCoordinates: false,
      });
      assert.equal(analystHistory.canViewPreciseCoordinates, false);
      assert.equal(analystHistory.observations[0].preciseLatitude, null);
      assert.equal(analystHistory.observations[0].preciseRedacted, true);
    }
  );

  await runTest(
    'S6-API-01',
    'GET /api/admin/location-intelligence/visitors/[id] enforces 401/403 RBAC and P0-2 masking',
    async () => {
      const unauthRes = await getVisitorLocationRoute(
        makeStaffRequest(`http://localhost:3000/api/admin/location-intelligence/visitors/${visitorId}`),
        { params: Promise.resolve({ id: visitorId }) }
      );
      assert.equal(unauthRes.status, 401);

      const teleRes = await getVisitorLocationRoute(
        makeStaffRequest(
          `http://localhost:3000/api/admin/location-intelligence/visitors/${visitorId}`,
          'TELECALLER'
        ),
        { params: Promise.resolve({ id: visitorId }) }
      );
      assert.equal(teleRes.status, 403, 'TELECALLER must receive 403');

      const salesRes = await getVisitorLocationRoute(
        makeStaffRequest(
          `http://localhost:3000/api/admin/location-intelligence/visitors/${visitorId}`,
          'SALES_EXECUTIVE'
        ),
        { params: Promise.resolve({ id: visitorId }) }
      );
      assert.equal(salesRes.status, 200);
      const salesJson = await salesRes.json();
      assert.equal(salesJson.data.canViewPreciseCoordinates, false);
      assert.equal(salesJson.data.observations[0].preciseLatitude, null);
      assert.equal(salesJson.data.observations[0].preciseRedacted, true);

      const adminRes = await getVisitorLocationRoute(
        makeStaffRequest(
          `http://localhost:3000/api/admin/location-intelligence/visitors/${visitorId}`,
          'SUPER_ADMIN'
        ),
        { params: Promise.resolve({ id: visitorId }) }
      );
      assert.equal(adminRes.status, 200);
      const adminJson = await adminRes.json();
      assert.equal(adminJson.data.canViewPreciseCoordinates, true);
      assert.equal(adminJson.data.observations[0].preciseLatitude, 22.58671);
    }
  );

  console.log(`\nStage 6 Verification Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
