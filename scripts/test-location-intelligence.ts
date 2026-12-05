import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Configure isolated in-memory test environment before loading repositories (never touches Neon)
(process.env as Record<string, string>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'test-only-customer-secret-that-is-at-least-32-characters';
process.env.GH_STAFF_SESSION_SECRET = 'test-only-staff-session-secret-that-is-at-least-32-chars';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.message || err}`);
  }
}

function makeReq(
  opts: {
    headers?: Record<string, string>;
    cookie?: string;
  } = {}
): Request {
  const h = new Headers(opts.headers || {});
  if (opts.cookie) h.set('cookie', opts.cookie);
  if (!h.has('user-agent')) {
    h.set('user-agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/126.0');
  }
  return new Request('http://localhost:3000/api/location/gps', { headers: h });
}

async function run() {
  const { resaleListingRepository } = await import('../src/domain/projects/repositories/resaleRepository.ts');
  const { rentalListingRepository } = await import('../src/domain/projects/repositories/rentalRepository.ts');
  const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository.ts');
  const { siteVisitRepository } = await import(
    '../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres.ts'
  );
  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);
  enquiryRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.enableTestMemoryPersistence(true);

  const { hasCapability } = await import('../src/domain/auth/capabilityModel.ts');
  const {
    GPS_MOVEMENT_POLICY,
    LOCATION_RETENTION_POLICY,
  } = await import('../src/domain/locationIntelligence/entities.ts');
  const {
    calculateDistanceKm,
    findNearestMicroMarket,
    isWithinKolkataMetro,
    KOLKATA_CORRIDOR_CENTROIDS,
    validateCoordinates,
  } = await import('../src/domain/locationIntelligence/geoMath.ts');
  const { resolveIpOriginFromRequest } = await import(
    '../src/domain/locationIntelligence/ipGeoResolver.ts'
  );
  const {
    locationIntelligenceRepository,
    resetLocationIntelligenceMemoryStoreForTest,
  } = await import(
    '../src/domain/locationIntelligence/repositories/locationIntelligenceRepository.ts'
  );
  const { locationIntelligenceService } = await import(
    '../src/domain/locationIntelligence/services/locationIntelligenceService.ts'
  );
  const { VISITOR_COOKIE_NAME, SESSION_COOKIE_NAME } = await import(
    '../src/domain/visitorIntelligence/validation.ts'
  );
  const { ensureSeedData } = await import('../src/infrastructure/seed.ts');

  console.log('\n=== Phase 7 Location Intelligence Verification Suite ===\n');
  await ensureSeedData();
  resetLocationIntelligenceMemoryStoreForTest();

  // 1. Migration 0015 & Journal Verification (Offline Only)
  await test('Migration 0015 exists, is additive-only, and registered at idx 15', () => {
    const sqlPath = path.join(process.cwd(), 'drizzle/0015_visitor_location_intelligence.sql');
    const journalPath = path.join(process.cwd(), 'drizzle/meta/_journal.json');
    assert.ok(fs.existsSync(sqlPath), '0015 SQL file missing');
    const rawSql = fs.readFileSync(sqlPath, 'utf8');
    // Strip line comments before checking executable DDL statements
    const executableSql = rawSql.replace(/--.*$/gm, '');
    assert.ok(executableSql.includes('CREATE TABLE IF NOT EXISTS "visitor_locations"'));
    assert.ok(executableSql.includes('CREATE TABLE IF NOT EXISTS "visitor_location_consents"'));
    assert.ok(executableSql.includes('CREATE TABLE IF NOT EXISTS "visitor_location_sessions"'));
    assert.ok(executableSql.includes('CREATE TABLE IF NOT EXISTS "location_retention_runs"'));
    assert.ok(executableSql.includes('chk_visitor_locations_precise_requires_gps_consent'));
    assert.ok(!/\bDROP\s+TABLE\b/i.test(executableSql), 'Migration 0015 must not drop tables');
    assert.ok(!/\bTRUNCATE\b/i.test(executableSql), 'Migration 0015 must not truncate tables');

    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    const entry15 = journal.entries.find((e: any) => e.idx === 15);
    assert.ok(entry15, 'Journal entry idx 15 missing');
    assert.equal(entry15.tag, '0015_visitor_location_intelligence');
  });

  // 2. Locked Retention & Movement Policy Constants (including 2,000m GPS threshold)
  await test('Locked retention (90/180/30/365d) and GPS movement policy (2,000m max accuracy, 1.5km move)', () => {
    assert.equal(LOCATION_RETENTION_POLICY.ANONYMOUS_TELEMETRY_DAYS, 90);
    assert.equal(LOCATION_RETENTION_POLICY.IP_GEO_DAYS, 180);
    assert.equal(LOCATION_RETENTION_POLICY.PRECISE_GPS_DAYS, 30);
    assert.equal(LOCATION_RETENTION_POLICY.CONSENT_RECORD_DAYS, 365);
    assert.equal(GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS, 2000);
    assert.equal(GPS_MOVEMENT_POLICY.SIGNIFICANT_MOVE_KM, 1.5);
  });

  // 2b. Zero-Observation Admin Dashboard Data State
  await test('Zero-observation admin overview returns clean zeros, exact retention numbers, and never fabricates cities', async () => {
    resetLocationIntelligenceMemoryStoreForTest();
    const adminOverview = await locationIntelligenceService.getAdminOverview({
      staffId: 'staff-super-admin',
      role: 'SUPER_ADMIN',
      canViewPreciseCoordinates: true,
    });
    assert.equal(adminOverview.kpis.totalGeoObservations, 0);
    assert.equal(adminOverview.kpis.unresolvedIpObservationsCount, 0);
    assert.equal(adminOverview.kpis.gpsConsentedVisitors, 0);
    assert.equal(adminOverview.kpis.gpsDeniedVisitors, 0);
    assert.equal(adminOverview.kpis.gpsRevokedVisitors, 0);
    assert.equal(adminOverview.kpis.activeGpsSessions, 0);
    assert.equal(adminOverview.kpis.completedSessions, 0);
    assert.equal(adminOverview.originByCity.length, 0);
    assert.equal(adminOverview.originByCountry.length, 0);
    assert.equal(adminOverview.recentObservations.length, 0);
    assert.equal(adminOverview.accessLevel.canViewPreciseCoordinates, true);
    assert.deepEqual(adminOverview.retentionPolicy, {
      ANONYMOUS_TELEMETRY_DAYS: 90,
      IP_GEO_DAYS: 180,
      PRECISE_GPS_DAYS: 30,
      CONSENT_RECORD_DAYS: 365,
    });

    const analystOverview = await locationIntelligenceService.getAdminOverview({
      staffId: 'staff-analyst',
      role: 'ANALYST',
      canViewPreciseCoordinates: false,
    });
    assert.equal(analystOverview.accessLevel.canViewPreciseCoordinates, false);
  });

  // 3. Strict RBAC Matrix Across All 10 Roles
  await test('RBAC: customer_intelligence.location_precise granted ONLY to SUPER_ADMIN & ADMIN', () => {
    assert.equal(hasCapability('SUPER_ADMIN', 'customer_intelligence.location_precise'), true);
    assert.equal(hasCapability('ADMIN', 'customer_intelligence.location_precise'), true);

    const restrictedRoles = [
      'SALES_MANAGER',
      'SALES_EXECUTIVE',
      'SALES',
      'ANALYST',
      'TELECALLER',
      'CONTENT_MANAGER',
      'PROPERTY_MANAGER',
      'VERIFICATION_EXECUTIVE',
    ] as const;

    for (const role of restrictedRoles) {
      assert.equal(
        hasCapability(role, 'customer_intelligence.location_precise'),
        false,
        `Role ${role} must NOT have customer_intelligence.location_precise`
      );
    }
  });

  // 4. Geo Math Validation & Haversine Accuracy
  await test('GeoMath: validates coordinates, rejects Null Island (0,0) and NaN', () => {
    assert.equal(validateCoordinates(0, 0), null);
    assert.equal(validateCoordinates(Number.NaN, 88.4), null);
    assert.equal(validateCoordinates(95, 88.4), null);
    assert.equal(validateCoordinates(22.59, 185), null);
    const ok = validateCoordinates(22.5922, 88.4847);
    assert.ok(ok && ok.latitude === 22.5922 && ok.longitude === 88.4847);

    const newTown = KOLKATA_CORRIDOR_CENTROIDS['new-town'];
    const saltLake = KOLKATA_CORRIDOR_CENTROIDS['salt-lake'];
    const dist = calculateDistanceKm(newTown, saltLake);
    assert.ok(dist > 4 && dist < 10, `Expected New Town <-> Salt Lake ~6-8km, got ${dist}`);
    assert.equal(isWithinKolkataMetro(newTown), true);
    assert.equal(isWithinKolkataMetro({ latitude: 28.6139, longitude: 77.209 }), false);

    const nearest = findNearestMicroMarket(
      { latitude: 22.591, longitude: 88.482 },
      Object.entries(KOLKATA_CORRIDOR_CENTROIDS).map(([slug, c]) => ({
        id: slug,
        name: slug,
        slug,
        latitude: c.latitude,
        longitude: c.longitude,
      }))
    );
    assert.ok(nearest && nearest.slug === 'new-town');
  });

  // 5. Edge & Local IP Geolocation Resolver (Zero External APIs, Verified Proxy Provenance)
  await test('IP Resolver: Verified Vercel & Cloudflare headers work, spoofed headers ignored, XSS sanitized, private IPs do not fabricate coords', () => {
    const prevEnv = {
      TRUST_VERCEL_PROXY: process.env.TRUST_VERCEL_PROXY,
      VERCEL: process.env.VERCEL,
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERCEL_EDGE_INGRESS_ENFORCED: process.env.VERCEL_EDGE_INGRESS_ENFORCED,
      TRUST_CLOUDFLARE_PROXY: process.env.TRUST_CLOUDFLARE_PROXY,
      CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED: process.env.CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED,
    };

    try {
      // Without verified provenance, spoofed x-vercel-ip-* and cf-ip* headers must NOT be trusted
      delete process.env.TRUST_VERCEL_PROXY;
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_EDGE_INGRESS_ENFORCED;
      delete process.env.TRUST_CLOUDFLARE_PROXY;
      delete process.env.CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED;

      const spoofedVercel = resolveIpOriginFromRequest(
        new Headers({
          'x-vercel-ip-country': 'IN',
          'x-vercel-ip-city': 'SpoofedCity',
          'x-vercel-ip-latitude': '22.5726',
          'x-vercel-ip-longitude': '88.3639',
        }),
        '203.0.113.10'
      );
      assert.ok(spoofedVercel);
      assert.equal(spoofedVercel.sourceType, 'IP_FALLBACK', 'Spoofed Vercel geo headers without verified provenance must fall back without trusting edge headers');
      assert.equal(spoofedVercel.city, null, 'Spoofed city must be ignored');
      assert.equal(spoofedVercel.countryCode, null, 'Spoofed country must be ignored');
      assert.equal(spoofedVercel.approxLatitude, null, 'Spoofed latitude must be ignored');
      assert.equal(spoofedVercel.approxLongitude, null, 'Spoofed longitude must be ignored');

      // Verified Vercel edge ingress (VERCEL_ENV=development avoids preview memory-provider block in test)
      process.env.TRUST_VERCEL_PROXY = 'true';
      process.env.VERCEL = '1';
      process.env.VERCEL_ENV = 'development';
      process.env.VERCEL_EDGE_INGRESS_ENFORCED = 'true';

      const vercelHeaders = new Headers({
        'x-vercel-id': 'bom1::test-edge-id-001',
        'x-vercel-ip-country': 'IN',
        'x-vercel-ip-country-region': 'WB',
        'x-vercel-ip-city': 'Kolkata%20<script>',
        'x-vercel-ip-latitude': '22.5726',
        'x-vercel-ip-longitude': '88.3639',
        'x-vercel-ip-timezone': 'Asia/Kolkata',
      });
      const vRes = resolveIpOriginFromRequest(vercelHeaders, '203.0.113.10');
      assert.ok(vRes);
      assert.equal(vRes.sourceType, 'IP_EDGE');
      assert.equal(vRes.countryCode, 'IN');
      assert.ok(vRes.city && !vRes.city.includes('<script>'));
      assert.equal(vRes.isLocalNetwork, false);

      // Verified Cloudflare edge ingress
      delete process.env.TRUST_VERCEL_PROXY;
      process.env.TRUST_CLOUDFLARE_PROXY = 'true';
      process.env.CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED = 'true';

      const cfHeaders = new Headers({
        'cf-ray': '8a1b2c3d4e5f6789-CCU',
        'x-forwarded-for': '198.51.100.7',
        'cf-ipcountry': 'IN',
        'cf-ipcity': 'Kolkata',
        'cf-region': 'West Bengal',
        'cf-iplatitude': '22.58',
        'cf-iplongitude': '88.42',
      });
      const cfRes = resolveIpOriginFromRequest(cfHeaders, '198.51.100.7');
      assert.ok(cfRes);
      assert.equal(cfRes.sourceType, 'IP_EDGE');
      assert.equal(cfRes.city, 'Kolkata');

      const localRes = resolveIpOriginFromRequest(new Headers(), '127.0.0.1');
      assert.ok(localRes);
      assert.equal(localRes.isLocalNetwork, true);
      assert.equal(localRes.approxLatitude, null);
      assert.equal(localRes.approxLongitude, null);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  // 6. Privacy Opt-Out (Sec-GPC & Cookie) Enforcement
  await test('Privacy: Sec-GPC and telemetry opt-out cookie block IP origin and GPS capture', async () => {
    const gpcReq = makeReq({
      headers: {
        'sec-gpc': '1',
        'x-vercel-ip-country': 'IN',
        'x-vercel-ip-city': 'Kolkata',
      },
    });
    const ipCap = await locationIntelligenceService.captureIpOriginForSession({
      req: gpcReq,
      visitorId: 'vis-gpc-test',
      sessionId: 'sess-gpc-test',
    });
    assert.equal(ipCap.captured, false);
    assert.equal(ipCap.skippedReason, 'OPTED_OUT');

    const gpsCap = await locationIntelligenceService.recordExplicitGpsLocation({
      req: gpcReq,
      latitude: 22.5922,
      longitude: 88.4847,
      consentGranted: true,
    });
    assert.equal(gpsCap.accepted, false);
  });

  // 7. Explicit Consent, 2,000m Accuracy Threshold, History Preservation & Sessions
  const testVisitorId = `vis-loc-test-${Date.now()}`;
  const testSessionId = `sess-loc-test-${Date.now()}`;
  const testCustomerId = `cust-loc-test-${Date.now()}`;
  const cookieHeader = `${VISITOR_COOKIE_NAME}=${testVisitorId}; ${SESSION_COOKIE_NAME}=${testSessionId}`;

  await test('Explicit GPS consent required; rejects consentGranted=false and accuracy >2,000m (2,001m & 2,500m), accepts <=2,000m', async () => {
    const req = makeReq({ cookie: cookieHeader });
    const rejectedNoConsent = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.5922,
      longitude: 88.4847,
      consentGranted: false,
    });
    assert.equal(rejectedNoConsent.accepted, false);

    const rejected2001 = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 2001,
      consentGranted: true,
    });
    assert.equal(rejected2001.accepted, false);
    assert.ok(rejected2001.error?.includes('2000'));

    const rejected2500 = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 2500,
      consentGranted: true,
    });
    assert.equal(rejected2500.accepted, false);

    const boundaryVisitorId = `vis-boundary-${Date.now()}`;
    const boundarySessionId = `sess-boundary-${Date.now()}`;
    const boundaryReq = makeReq({
      cookie: `${VISITOR_COOKIE_NAME}=${boundaryVisitorId}; ${SESSION_COOKIE_NAME}=${boundarySessionId}`,
    });
    const accepted2000 = await locationIntelligenceService.recordExplicitGpsLocation({
      req: boundaryReq,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 2000,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
    });
    assert.equal(accepted2000.accepted, true);
  });

  await test('History preservation & sessions: IP + multiple GPS observations append immutable rows; active session updates', async () => {
    const prevEnv = {
      TRUST_VERCEL_PROXY: process.env.TRUST_VERCEL_PROXY,
      VERCEL: process.env.VERCEL,
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERCEL_EDGE_INGRESS_ENFORCED: process.env.VERCEL_EDGE_INGRESS_ENFORCED,
    };
    process.env.TRUST_VERCEL_PROXY = 'true';
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'development';
    process.env.VERCEL_EDGE_INGRESS_ENFORCED = 'true';
    try {
    const req = makeReq({
      cookie: cookieHeader,
      headers: {
        'x-vercel-id': 'bom1::test-edge-id-002',
        'x-vercel-ip-country': 'IN',
        'x-vercel-ip-country-region': 'WB',
        'x-vercel-ip-city': 'Kolkata',
        'x-vercel-ip-latitude': '22.5726',
        'x-vercel-ip-longitude': '88.3639',
      },
    });

    // Observation 1: IP Origin
    const ipOrigin = await locationIntelligenceService.captureIpOriginForSession({
      req,
      visitorId: testVisitorId,
      sessionId: testSessionId,
      customerId: testCustomerId,
    });
    assert.equal(ipOrigin.captured, true);

    // Observation 2: GPS Fix 1 (New Town)
    const fix1 = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 25,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
      customerId: testCustomerId,
    });
    assert.equal(fix1.accepted, true);
    assert.equal(fix1.throttled, false);
    assert.equal(fix1.inKolkataMetro, true);
    assert.ok(fix1.nearestMicroMarket);

    // Jitter fix (<0.25km within 30s) should throttle and NOT create duplicate noise row
    const fix2 = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.5923,
      longitude: 88.4848,
      accuracyMeters: 20,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: testCustomerId,
    });
    assert.equal(fix2.accepted, true);
    assert.equal(fix2.throttled, true);

    // Observation 3: GPS Fix 3 (>=1.5km significant move to Ballygunge)
    const fix3 = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: 22.528,
      longitude: 88.3659,
      accuracyMeters: 30,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: testCustomerId,
    });
    assert.equal(fix3.accepted, true);
    assert.equal(fix3.throttled, false);
    assert.equal(fix3.isSignificantMove, true);
    assert.ok(fix3.movementDeltaKm !== null && fix3.movementDeltaKm > 10);

    // Verify visitor_locations preserved ALL 3 distinct historical observations (no overwrite!)
    const rows = await locationIntelligenceRepository.listLocationsByVisitor(testVisitorId, 20);
    assert.equal(rows.length, 3, `Expected 3 preserved historical observations, got ${rows.length}`);
    const uniqueIds = new Set(rows.map((r) => r.id));
    assert.equal(uniqueIds.size, 3);
    assert.ok(rows.some((r) => r.sourceType === 'IP_EDGE'));
    assert.equal(rows.filter((r) => r.sourceType === 'BROWSER_GPS').length, 2);

    // Verify visitor_location_sessions represents active GPS sharing session
    const activeSession = await locationIntelligenceRepository.findLocationSession(testSessionId);
    assert.ok(activeSession);
    assert.equal(activeSession.gpsShared, true);
    assert.equal(activeSession.originCity, 'Kolkata');
    assert.ok(activeSession.movementCount >= 1);
    assert.ok(activeSession.significantMoveCount >= 1);
    assert.ok(activeSession.latestGpsLatitude !== null);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  // 8. Admin & Customer 360 RBAC Coordinate Redaction
  await test('Admin & Customer 360 strip precise GPS coords for non-ADMIN roles and expose for ADMIN', async () => {
    const salesHistory = await locationIntelligenceService.getVisitorLocationHistory(testVisitorId, {
      staffId: 'staff-sales',
      role: 'SALES_MANAGER',
      canViewPreciseCoordinates: false,
    });
    assert.ok(salesHistory.observations.length >= 3);
    for (const obs of salesHistory.observations) {
      assert.equal(obs.preciseLatitude, null);
      assert.equal(obs.preciseLongitude, null);
      assert.equal(obs.accuracyMeters, null);
      if (obs.sourceType === 'BROWSER_GPS') {
        assert.equal(obs.preciseRedacted, true);
      }
    }

    const adminHistory = await locationIntelligenceService.getVisitorLocationHistory(testVisitorId, {
      staffId: 'staff-admin',
      role: 'ADMIN',
      canViewPreciseCoordinates: true,
    });
    const latestGpsObs = adminHistory.observations.find((o) => o.sourceType === 'BROWSER_GPS');
    assert.ok(latestGpsObs && latestGpsObs.preciseLatitude !== null);
    assert.equal(latestGpsObs.preciseRedacted, false);

    const salesCustLoc = await locationIntelligenceService.getCustomerLocationIntelligence(
      testCustomerId,
      [testVisitorId],
      { staffId: 'staff-sales', role: 'ANALYST', canViewPreciseCoordinates: false }
    );
    assert.equal(salesCustLoc.canViewPreciseCoordinates, false);
    assert.ok(salesCustLoc.latestGps);
    assert.equal(salesCustLoc.latestGps.preciseLatitude, null);
    assert.equal(salesCustLoc.latestGps.preciseRedacted, true);

    const adminCustLoc = await locationIntelligenceService.getCustomerLocationIntelligence(
      testCustomerId,
      [testVisitorId],
      { staffId: 'staff-super-admin', role: 'SUPER_ADMIN', canViewPreciseCoordinates: true }
    );
    assert.equal(adminCustLoc.canViewPreciseCoordinates, true);
    assert.ok(adminCustLoc.latestGps && adminCustLoc.latestGps.preciseLatitude !== null);
  });

  // 9. Immediate GPS Revocation Purges Precise Coordinates & Marks Session Completed
  await test('Revoking GPS consent immediately clears precise coordinates and transitions session to completed (gpsShared=false)', async () => {
    const req = makeReq({ cookie: cookieHeader });
    const rev = await locationIntelligenceService.updateGpsConsent({
      req,
      consentStatus: 'REVOKED',
      triggerContext: 'ACCOUNT_PREFERENCES',
      customerId: testCustomerId,
    });
    assert.equal(rev.success, true);
    assert.equal(rev.consentStatus, 'REVOKED');
    assert.ok(rev.clearedPreciseObservations >= 2);
    assert.ok(rev.clearedSessions >= 1);

    const completedSession = await locationIntelligenceRepository.findLocationSession(testSessionId);
    assert.ok(completedSession);
    assert.equal(completedSession.gpsShared, false);
    assert.equal(completedSession.latestGpsLatitude, null);
    assert.equal(completedSession.latestGpsLongitude, null);
    assert.equal(completedSession.originCity, 'Kolkata');
    assert.ok(completedSession.movementCount >= 1);

    const afterAdmin = await locationIntelligenceService.getVisitorLocationHistory(testVisitorId, {
      staffId: 'staff-admin',
      role: 'SUPER_ADMIN',
      canViewPreciseCoordinates: true,
    });
    assert.equal(afterAdmin.consent?.status, 'REVOKED');
    assert.equal(afterAdmin.observations.length, 3, 'Historical rows preserved after precise coordinate removal');
    for (const obs of afterAdmin.observations) {
      assert.equal(obs.preciseLatitude, null);
      assert.equal(obs.preciseLongitude, null);
      assert.equal(obs.accuracyMeters, null);
      assert.ok(obs.city || obs.nearestLocationName);
    }
  });

  // 9b. Denied Consent vs Unavailable IP Geolocation (No Fabricated Cities)
  await test('Denied consent and unavailable IP geolocation are tracked explicitly without fabricating Unknown City', async () => {
    const deniedVisitorId = `vis-denied-${Date.now()}`;
    const deniedSessionId = `sess-denied-${Date.now()}`;
    const deniedReq = makeReq({
      cookie: `${VISITOR_COOKIE_NAME}=${deniedVisitorId}; ${SESSION_COOKIE_NAME}=${deniedSessionId}`,
    });

    // Local IP with no geo headers -> unavailable IP geolocation
    await locationIntelligenceService.captureIpOriginForSession({
      req: deniedReq,
      visitorId: deniedVisitorId,
      sessionId: deniedSessionId,
    });

    // Explicit user denial of GPS consent
    const denial = await locationIntelligenceService.updateGpsConsent({
      req: deniedReq,
      consentStatus: 'DENIED',
      triggerContext: 'FIND_NEAR_ME',
    });
    assert.equal(denial.success, true);
    assert.equal(denial.consentStatus, 'DENIED');

    const overview = await locationIntelligenceService.getAdminOverview({
      staffId: 'staff-admin',
      role: 'ADMIN',
      canViewPreciseCoordinates: true,
    });
    assert.ok(overview.kpis.gpsDeniedVisitors >= 1);
    assert.ok(overview.kpis.gpsRevokedVisitors >= 1);
    assert.ok(overview.kpis.completedSessions >= 1);
    assert.ok(
      !overview.originByCity.some((c) => c.city.toLowerCase().includes('unknown')),
      'Dashboard must never fabricate Unknown City entries'
    );
  });

  // 10. Retention Policy Execution (Dry Run vs Actual Purge, including 30d Session GPS Expiry)
  await test('Retention maintenance: dryRun preserves rows, live run purges >30d GPS (obs & sessions), >180d IP & >365d consent', async () => {
    const oldVisitor = `vis-ret-${Date.now()}`;
    const oldGpsSessionId = `sess-ret-gps-${Date.now()}`;
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

    await locationIntelligenceRepository.recordLocationObservation({
      visitorId: oldVisitor,
      sessionId: oldGpsSessionId,
      sourceType: 'BROWSER_GPS',
      consentState: 'GRANTED',
      city: 'Kolkata',
      nearestLocationName: 'New Town',
      preciseLatitude: 22.5922,
      preciseLongitude: 88.4847,
      accuracyMeters: 18,
      observedAt: daysAgo(45),
    });

    await locationIntelligenceRepository.upsertLocationSession({
      sessionId: oldGpsSessionId,
      visitorId: oldVisitor,
      originCity: 'Kolkata',
      gpsShared: true,
      latestGpsLatitude: 22.5922,
      latestGpsLongitude: 88.4847,
      latestGpsAccuracyMeters: 18,
      latestGpsObservedAt: daysAgo(45),
      observedAt: daysAgo(45),
    });

    await locationIntelligenceRepository.recordLocationObservation({
      visitorId: oldVisitor,
      sessionId: `sess-ret-ip-${Date.now()}`,
      sourceType: 'IP_EDGE',
      consentState: 'NOT_ASKED',
      city: 'Delhi',
      observedAt: daysAgo(200),
    });

    await locationIntelligenceRepository.upsertLocationConsent({
      visitorId: oldVisitor,
      consentStatus: 'DENIED',
      now: daysAgo(400),
    });

    const dry = await locationIntelligenceService.runRetentionMaintenance({
      staffId: 'staff-super-admin',
      dryRun: true,
      now,
    });
    assert.equal(dry.dryRun, true);
    assert.ok(dry.preciseGpsCleared >= 1);
    assert.ok(dry.ipLocationsPurged >= 1);
    assert.ok(dry.consentsPurged >= 1);

    const beforeLive = await locationIntelligenceRepository.listLocationsByVisitor(oldVisitor, 10);
    assert.equal(beforeLive.length, 2);
    assert.ok(beforeLive.some((o) => o.preciseLatitude !== null));

    const live = await locationIntelligenceService.runRetentionMaintenance({
      staffId: 'staff-super-admin',
      dryRun: false,
      now,
    });
    assert.equal(live.dryRun, false);
    assert.ok(live.preciseGpsCleared >= 1);
    assert.ok(live.ipLocationsPurged >= 1);
    assert.ok(live.consentsPurged >= 1);

    const afterLive = await locationIntelligenceRepository.listLocationsByVisitor(oldVisitor, 10);
    assert.equal(afterLive.length, 1);
    assert.equal(afterLive[0].city, 'Kolkata');
    assert.equal(afterLive[0].preciseLatitude, null);
    assert.equal(afterLive[0].preciseLongitude, null);

    const purgedSession = await locationIntelligenceRepository.findLocationSession(oldGpsSessionId);
    assert.ok(purgedSession);
    assert.equal(purgedSession.gpsShared, false);
    assert.equal(purgedSession.latestGpsLatitude, null);
    assert.equal(purgedSession.latestGpsLongitude, null);
  });

  // 11. Nearby Discovery Sorting & Radius Filtering
  await test('Nearby Discovery: sorts Kolkata properties strictly ascending by Haversine distance', async () => {
    const res = await locationIntelligenceService.discoverNearbyProperties({
      latitude: 22.5922,
      longitude: 88.4847,
      radiusKm: 25,
      mode: 'ALL',
      limit: 24,
    });
    assert.equal(res.referencePoint.source, 'GPS');
    assert.equal(res.referencePoint.inKolkataMetro, true);
    assert.ok(res.items.length > 0, 'Expected seeded Kolkata properties within 25km of New Town');
    for (let i = 1; i < res.items.length; i++) {
      assert.ok(
        res.items[i].distanceKm >= res.items[i - 1].distanceKm,
        'Nearby items must be sorted ascending by distanceKm'
      );
    }
    for (const item of res.items) {
      assert.ok(item.distanceKm <= 25, `Item ${item.title} exceeded 25km radius`);
    }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
