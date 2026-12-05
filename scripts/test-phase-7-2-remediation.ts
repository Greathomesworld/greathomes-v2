import assert from 'node:assert/strict';

// Configure isolated in-memory test environment before loading repositories (NEVER touches Neon)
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
    if (err?.stack) {
      console.error(`        ${String(err.stack).split('\n')[1]?.trim() || ''}`);
    }
  }
}

function makeReq(
  opts: {
    headers?: Record<string, string>;
    cookie?: string;
    url?: string;
  } = {}
): Request {
  const h = new Headers(opts.headers || {});
  if (opts.cookie) h.set('cookie', opts.cookie);
  if (!h.has('user-agent')) {
    h.set('user-agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/126.0');
  }
  return new Request(opts.url || 'http://localhost:3000/api/location/gps', { headers: h });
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
    calculateDistanceKm,
    KOLKATA_CORRIDOR_CENTROIDS,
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
  const { visitorIntelligenceRepository } = await import(
    '../src/domain/visitorIntelligence/repositories/visitorIntelligenceRepository.ts'
  );
  const { linkVisitorIdentityToCustomer } = await import(
    '../src/domain/visitorIntelligence/services/identityLinkingService.ts'
  );
  const { customerIntelligenceService } = await import(
    '../src/domain/visitorIntelligence/services/customerIntelligenceService.ts'
  );
  const {
    VISITOR_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    sanitizeEventMetadata,
  } = await import('../src/domain/visitorIntelligence/validation.ts');
  const {
    customerRepository,
    customerPreferenceRepository,
    savedItemRepository,
  } = await import('../src/domain/customer/repositories/index.ts');
  const {
    InMemoryCustomerPreferenceRepository,
    InMemorySavedItemRepository,
  } = await import('../src/domain/customer/repositories/inMemoryCustomerRepository.ts');
  const { locationRepository } = await import(
    '../src/infrastructure/repositories/memory/locationRepositoryMemory.ts'
  );
  const { resaleListingService } = await import('../src/domain/projects/services/resaleService.ts');
  const { rentalListingService } = await import('../src/domain/projects/services/rentalService.ts');
  const { ensureSeedData } = await import('../src/infrastructure/seed.ts');

  console.log('\n=== Phase 7.2 P0 Security, Data Integrity & Performance Remediation Suite ===\n');
  await ensureSeedData();
  resetLocationIntelligenceMemoryStoreForTest();

  // =========================================================================
  // P0-1: GPS Session Isolation & Shared-Device Identity Protection
  // =========================================================================
  await test('P0-1.1: Active GPS watch is closed on logout and stale SESSION_WATCH submissions are rejected server-side', async () => {
    const custA = await customerRepository.create({
      name: 'Customer Alpha',
      phone: '+919830001001',
      email: 'alpha-p01@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });

    const visA = `vis-p01-a-${Date.now()}`;
    const sessA = `sess-p01-a-${Date.now()}`;
    const cookieA = `${VISITOR_COOKIE_NAME}=${visA}; ${SESSION_COOKIE_NAME}=${sessA}`;
    const reqA = makeReq({ cookie: cookieA });

    // Customer A explicitly grants GPS
    const grant = await locationIntelligenceService.recordExplicitGpsLocation({
      req: reqA,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 25,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
      customerId: custA.id,
    });
    assert.equal(grant.accepted, true);
    assert.equal(grant.visitorId, visA);
    assert.equal(grant.sessionId, sessA);

    // Valid SESSION_WATCH with matching binding succeeds
    const watchOk = await locationIntelligenceService.recordExplicitGpsLocation({
      req: reqA,
      latitude: 22.575,
      longitude: 88.435,
      accuracyMeters: 30,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: custA.id,
      expectedVisitorId: visA,
      expectedSessionId: sessA,
      expectedCustomerId: custA.id,
    });
    assert.equal(watchOk.accepted, true);

    // Customer A logs out -> server closes active GPS sessions
    const closed = await locationIntelligenceService.closeActiveGpsSessionsForLogout(visA, sessA);
    assert.ok(closed.closedSessions >= 1, 'Logout must close at least 1 active GPS session');

    const sessAfterLogout = await locationIntelligenceRepository.findLocationSession(sessA);
    assert.ok(sessAfterLogout);
    assert.equal(sessAfterLogout.gpsShared, false, 'gpsShared must be false after logout');

    // Stale browser watcher firing after logout MUST be rejected server-side
    const staleWatch = await locationIntelligenceService.recordExplicitGpsLocation({
      req: reqA,
      latitude: 22.56,
      longitude: 88.41,
      accuracyMeters: 20,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: null,
      expectedVisitorId: visA,
      expectedSessionId: sessA,
      expectedCustomerId: custA.id,
    });
    assert.equal(staleWatch.accepted, false);
    assert.ok(
      staleWatch.rejectedReason === 'IDENTITY_CONFLICT' ||
        staleWatch.rejectedReason === 'WATCH_SESSION_INACTIVE',
      `Expected IDENTITY_CONFLICT or WATCH_SESSION_INACTIVE, got ${staleWatch.rejectedReason}`
    );
  });

  await test('P0-1.2: Shared device Customer A -> Customer B blocks stale watcher and prevents cross-customer location attribution', async () => {
    const custA = await customerRepository.create({
      name: 'Shared Device A',
      phone: '+919830001002',
      email: 'shared-a@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });
    const custB = await customerRepository.create({
      name: 'Shared Device B',
      phone: '+919830001003',
      email: 'shared-b@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });

    const visA = `vis-shared-a-${Date.now()}`;
    const sessA = `sess-shared-a-${Date.now()}`;
    const cookieA = `${VISITOR_COOKIE_NAME}=${visA}; ${SESSION_COOKIE_NAME}=${sessA}`;

    // Customer A shares GPS on the device
    const aGrant = await locationIntelligenceService.recordExplicitGpsLocation({
      req: makeReq({ cookie: cookieA }),
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 20,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
      customerId: custA.id,
    });
    assert.equal(aGrant.accepted, true);

    // Now Customer B is authenticated on the same browser (even if stale cookie A is still sent!)
    const staleBWatch = await locationIntelligenceService.recordExplicitGpsLocation({
      req: makeReq({ cookie: cookieA }),
      latitude: 22.528,
      longitude: 88.3659,
      accuracyMeters: 20,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: custB.id,
      expectedVisitorId: visA,
      expectedSessionId: sessA,
      expectedCustomerId: custA.id,
    });
    assert.equal(staleBWatch.accepted, false);
    assert.equal(staleBWatch.rejectedReason, 'IDENTITY_CONFLICT');

    // Even a SESSION_WATCH with mismatched visitor/session binding MUST be rejected
    const mismatchedWatch = await locationIntelligenceService.recordExplicitGpsLocation({
      req: makeReq({ cookie: cookieA }),
      latitude: 22.528,
      longitude: 88.3659,
      accuracyMeters: 20,
      consentGranted: true,
      triggerContext: 'SESSION_WATCH',
      customerId: custA.id,
      expectedVisitorId: 'vis-different-binding',
      expectedSessionId: sessA,
      expectedCustomerId: custA.id,
    });
    assert.equal(mismatchedWatch.accepted, false);
    assert.equal(mismatchedWatch.rejectedReason, 'SESSION_MISMATCH');

    // Verify Customer B has ZERO observations from Customer A
    const custBLocs = await locationIntelligenceRepository.listLocationsByCustomer(custB.id, 20);
    assert.equal(custBLocs.length, 0, 'Customer B must never inherit Customer A GPS observations');

    // If Customer B explicitly initiates a fresh GPS grant while browser still holds Customer A cookie,
    // the server must rotate into a fresh isolated visitor/session without touching Customer A's records
    const bFreshGrant = await locationIntelligenceService.recordExplicitGpsLocation({
      req: makeReq({ cookie: cookieA }),
      latitude: 22.528,
      longitude: 88.3659,
      accuracyMeters: 25,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
      customerId: custB.id,
    });
    assert.equal(bFreshGrant.accepted, true);
    assert.equal(bFreshGrant.cookiesRotated, true);
    assert.notEqual(bFreshGrant.visitorId, visA);
    assert.notEqual(bFreshGrant.sessionId, sessA);

    const custALocs = await locationIntelligenceRepository.listLocationsByCustomer(custA.id, 20);
    const custBLocsAfter = await locationIntelligenceRepository.listLocationsByCustomer(custB.id, 20);
    assert.equal(custALocs.length, 1);
    assert.equal(custBLocsAfter.length, 1);
    assert.equal(custALocs[0].visitorId, visA);
    assert.equal(custBLocsAfter[0].visitorId, bFreshGrant.visitorId);
  });

  await test('P0-1.3: Opt-out purges unlinked visitor location data & customer deletion purges precise GPS coordinates', async () => {
    // 1. Anonymous visitor opt-out cleanup
    const anonVis = `vis-optout-${Date.now()}`;
    const anonSess = `sess-optout-${Date.now()}`;
    const anonReq = makeReq({
      cookie: `${VISITOR_COOKIE_NAME}=${anonVis}; ${SESSION_COOKIE_NAME}=${anonSess}`,
    });
    const anonGrant = await locationIntelligenceService.recordExplicitGpsLocation({
      req: anonReq,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 18,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
    });
    assert.equal(anonGrant.accepted, true);

    await locationIntelligenceRepository.closeActiveGpsSessions(anonVis, anonSess);
    await locationIntelligenceRepository.purgeUnlinkedVisitorLocationData(anonVis);

    const anonLocsAfter = await locationIntelligenceRepository.listLocationsByVisitor(anonVis, 10);
    const anonConsentAfter = await locationIntelligenceRepository.getLatestConsentByVisitor(anonVis);
    const anonSessAfter = await locationIntelligenceRepository.findLocationSession(anonSess);
    assert.equal(anonLocsAfter.length, 0, 'Unlinked visitor locations must be purged on opt-out');
    assert.equal(anonConsentAfter, null, 'Unlinked visitor consent must be purged on opt-out');
    assert.equal(anonSessAfter, null, 'Unlinked visitor location session must be purged on opt-out');

    // 2. Customer deletion cleanup
    const delCust = await customerRepository.create({
      name: 'Delete Me Customer',
      phone: '+919830001004',
      email: 'delete-me@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });
    const delVis = `vis-del-${Date.now()}`;
    const delSess = `sess-del-${Date.now()}`;
    const delReq = makeReq({
      cookie: `${VISITOR_COOKIE_NAME}=${delVis}; ${SESSION_COOKIE_NAME}=${delSess}`,
    });
    await locationIntelligenceService.recordExplicitGpsLocation({
      req: delReq,
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 15,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
      customerId: delCust.id,
    });

    const deleted = await customerRepository.delete(delCust.id);
    assert.equal(deleted, true);

    const delLocsAfter = await locationIntelligenceRepository.listLocationsByVisitor(delVis, 10);
    for (const obs of delLocsAfter) {
      assert.equal(obs.preciseLatitude, null, 'Customer deletion must clear preciseLatitude');
      assert.equal(obs.preciseLongitude, null, 'Customer deletion must clear preciseLongitude');
      assert.equal(obs.customerId, null, 'Customer deletion must null customerId');
    }
    const delSessAfter = await locationIntelligenceRepository.findLocationSession(delSess);
    if (delSessAfter) {
      assert.equal(delSessAfter.gpsShared, false);
      assert.equal(delSessAfter.latestGpsLatitude, null);
      assert.equal(delSessAfter.latestGpsLongitude, null);
    }
  });

  // =========================================================================
  // P0-2: Private Listing Coordinate Exposure Protection
  // =========================================================================
  await test('P0-2: Public nearby discovery & listing DTOs NEVER expose exact resale/rental coordinates or trilaterable distances', async () => {
    const locations = await locationRepository.findAll();
    const newTownLoc = locations.find((l) => l.slug === 'new-town') || locations[0];
    assert.ok(newTownLoc, 'Seeded Kolkata location required');

    // Deliberately place exact private resale/rental coordinates ~3.5 km offset from New Town centroid
    const privateResaleLat = 22.6215;
    const privateResaleLng = 88.5015;
    const privateRentalLat = 22.5612;
    const privateRentalLng = 88.4591;

    const resale = await resaleListingRepository.create({
      slug: `p02-private-resale-${Date.now()}`,
      title: 'P0-2 Private Resale Apartment',
      projectId: null,
      locationId: newTownLoc.id,
      locationText: newTownLoc.name,
      city: 'Kolkata',
      propertyType: 'APARTMENT',
      bhk: 3,
      carpetAreaSqft: 1450,
      askingPrice: 12500000,
      priceDisplay: '₹1.25 Cr',
      latitude: privateResaleLat,
      longitude: privateResaleLng,
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      isVerified: true,
      publishedAt: new Date(),
    } as any);

    const rental = await rentalListingRepository.create({
      slug: `p02-private-rental-${Date.now()}`,
      title: 'P0-2 Private Rental Apartment',
      projectId: null,
      locationId: newTownLoc.id,
      locationText: newTownLoc.name,
      city: 'Kolkata',
      propertyType: 'APARTMENT',
      bhk: 2,
      carpetAreaSqft: 1050,
      monthlyRent: 32000,
      rentDisplay: '₹32,000/mo',
      latitude: privateRentalLat,
      longitude: privateRentalLng,
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      isVerified: true,
      publishedAt: new Date(),
    } as any);

    const refPoint = { latitude: 22.585, longitude: 88.48 };
    const discovery = await locationIntelligenceService.discoverNearbyProperties({
      latitude: refPoint.latitude,
      longitude: refPoint.longitude,
      radiusKm: 30,
      mode: 'ALL',
      limit: 50,
    });

    const foundResale = discovery.items.find((i) => i.id === resale.id);
    const foundRental = discovery.items.find((i) => i.id === rental.id);
    const foundProject = discovery.items.find((i) => i.entityType === 'PROJECT');

    assert.ok(foundResale, 'Published resale listing must appear in nearby discovery');
    assert.ok(foundRental, 'Published rental listing must appear in nearby discovery');
    assert.ok(foundProject, 'Published project must appear in nearby discovery');

    // Resale & rental MUST NOT leak exact coordinates or exact-pin distances
    for (const priv of [foundResale, foundRental]) {
      assert.equal(priv.latitude, null, `${priv.entityType} must return latitude: null`);
      assert.equal(priv.longitude, null, `${priv.entityType} must return longitude: null`);
      assert.equal(priv.coordinateSource, 'MICRO_MARKET', `${priv.entityType} must use MICRO_MARKET coordinateSource`);
      assert.equal(
        priv.locationDisclosure,
        'APPROXIMATE_AREA_ONLY',
        `${priv.entityType} must declare APPROXIMATE_AREA_ONLY`
      );
    }

    // Distance must equal micro-market centroid distance (preventing 3-point trilateration of exact address)
    const expectedCentroid = KOLKATA_CORRIDOR_CENTROIDS[newTownLoc.slug] || {
      latitude: Number((newTownLoc as any).latitude),
      longitude: Number((newTownLoc as any).longitude),
    };
    const centroidDist = calculateDistanceKm(refPoint, expectedCentroid);
    const exactResaleDist = calculateDistanceKm(refPoint, {
      latitude: privateResaleLat,
      longitude: privateResaleLng,
    });
    assert.equal(
      foundResale.distanceKm,
      centroidDist,
      'Resale distance must match micro-market centroid distance'
    );
    assert.notEqual(
      foundResale.distanceKm,
      exactResaleDist,
      'Resale distance must NOT match exact private coordinate distance'
    );

    // Public project pins remain cleanly separated and retain public coordinates
    assert.equal(foundProject.locationDisclosure, 'PUBLIC_PROJECT_PIN');
    assert.ok(typeof foundProject.latitude === 'number' && typeof foundProject.longitude === 'number');

    // Public individual listing DTOs must also omit latitude/longitude/geometry
    const publicResaleDto = await resaleListingService.getPublicListingBySlug(resale.slug);
    assert.ok(publicResaleDto);
    assert.equal('latitude' in (publicResaleDto as any), false, 'PublicResaleListingDto must not expose latitude');
    assert.equal('longitude' in (publicResaleDto as any), false, 'PublicResaleListingDto must not expose longitude');

    const publicRentalDto = await rentalListingService.getPublicListingBySlug(rental.slug);
    assert.ok(publicRentalDto);
    assert.equal('latitude' in (publicRentalDto as any), false, 'PublicRentalListingDto must not expose latitude');
    assert.equal('longitude' in (publicRentalDto as any), false, 'PublicRentalListingDto must not expose longitude');
  });

  // =========================================================================
  // P0-3: Canonical Identity-Linking Consistency Across All Entry Points
  // =========================================================================
  await test('P0-3: Canonical linkVisitorIdentityToCustomer atomically links visitor + location tables, is idempotent, and isolates conflicts', async () => {
    const cust1 = await customerRepository.create({
      name: 'Canonical Link Cust 1',
      phone: '+919830002001',
      email: 'p03-c1@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });
    const cust2 = await customerRepository.create({
      name: 'Canonical Link Cust 2',
      phone: '+919830002002',
      email: 'p03-c2@example.com',
      phoneVerifiedAt: new Date(),
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });

    const visId = `vis-p03-${Date.now()}`;
    const sessId = `sess-p03-${Date.now()}`;
    const cookie = `${VISITOR_COOKIE_NAME}=${visId}; ${SESSION_COOKIE_NAME}=${sessId}`;

    // Anonymous browsing + anonymous GPS grant before login
    await customerIntelligenceService.ingestEvent(makeReq({ cookie }), {
      eventType: 'PAGE_VIEW',
      pagePath: '/projects',
    });
    await locationIntelligenceService.recordExplicitGpsLocation({
      req: makeReq({ cookie }),
      latitude: 22.5922,
      longitude: 88.4847,
      accuracyMeters: 22,
      consentGranted: true,
      triggerContext: 'FIND_NEAR_ME',
    });

    // Run canonical linking (same path used by OTP auth, ingestEvent, enquiry attribution, GPS)
    const firstLink = await linkVisitorIdentityToCustomer(visId, cust1.id);
    assert.equal(firstLink.linked, true);
    assert.equal(firstLink.conflictDifferentCustomer, false);
    assert.equal(firstLink.locationLinked, true);

    // Verify ALL 6 entities are linked to cust1
    const linkedVisitor = await visitorIntelligenceRepository.findVisitorById(visId);
    const linkedSessions = await visitorIntelligenceRepository.listSessionsByVisitorId(visId, 10);
    const linkedEvents = await visitorIntelligenceRepository.listEvents({ visitorId: visId, limit: 20 });
    const linkedLocations = await locationIntelligenceRepository.listLocationsByVisitor(visId, 10);
    const linkedConsent = await locationIntelligenceRepository.getLatestConsentByVisitor(visId);
    const linkedLocSession = await locationIntelligenceRepository.findLocationSession(sessId);

    assert.equal(linkedVisitor?.customerId, cust1.id);
    assert.ok(linkedSessions.length >= 1 && linkedSessions.every((s) => s.customerId === cust1.id));
    assert.ok(linkedEvents.length >= 1 && linkedEvents.every((e) => e.customerId === cust1.id));
    assert.ok(linkedEvents.some((e) => e.metadata?.backfilledFromAnonymous === true));
    assert.ok(linkedLocations.length >= 1 && linkedLocations.every((l) => l.customerId === cust1.id));
    assert.equal(linkedConsent?.customerId, cust1.id);
    assert.equal(linkedLocSession?.customerId, cust1.id);

    // Idempotency: calling again with same customerId succeeds cleanly with zero conflict
    const secondLink = await linkVisitorIdentityToCustomer(visId, cust1.id);
    assert.equal(secondLink.linked, true);
    assert.equal(secondLink.conflictDifferentCustomer, false);
    assert.equal(secondLink.locationLinked, true);

    // Shared-device conflict: calling with cust2 MUST NOT overwrite cust1!
    const conflictLink = await linkVisitorIdentityToCustomer(visId, cust2.id);
    assert.equal(conflictLink.linked, false);
    assert.equal(conflictLink.conflictDifferentCustomer, true);

    const visitorAfterConflict = await visitorIntelligenceRepository.findVisitorById(visId);
    const locsAfterConflict = await locationIntelligenceRepository.listLocationsByVisitor(visId, 10);
    assert.equal(visitorAfterConflict?.customerId, cust1.id);
    assert.ok(locsAfterConflict.every((l) => l.customerId === cust1.id));

    // Also verify handleCustomerAuthenticated rotates when a different customer authenticates on cust1's visitor cookie
    const authRes = await customerIntelligenceService.handleCustomerAuthenticated({
      req: makeReq({ cookie }),
      customerId: cust2.id,
    });
    assert.equal(authRes.cookiesRotated, true);
    assert.notEqual(authRes.visitorId, visId);
  });

  // =========================================================================
  // P0-4: Customer 360 Performance (Zero N+1) & Completeness (>250 / >500 / >1000)
  // =========================================================================
  await test('P0-4: listCustomers & getCustomer360 scale past 250/500/1000 rows with ZERO per-customer N+1 queries and preserve PII masking', async () => {
    const seededCustomerIds: string[] = [];
    const targetCustomerIndex = 0;

    // Seed 265 customers (exceeds old 250 cap)
    for (let i = 0; i < 265; i++) {
      const c = await customerRepository.create({
        name: `Scale Buyer ${String(i).padStart(3, '0')}`,
        phone: `+919831${String(100000 + i)}`,
        email: `scale-buyer-${i}@example.com`,
        phoneVerifiedAt: new Date(),
        status: 'ACTIVE',
        lastLoginAt: new Date(Date.now() - i * 1000),
      });
      seededCustomerIds.push(c.id);
      if (i < 5) {
        await customerPreferenceRepository.upsert(c.id, {
          preferredLocations: ['New Town'],
          preferredBhk: [3],
        });
        await savedItemRepository.create({
          customerId: c.id,
          resourceType: 'PROJECT',
          resourceId: `proj-scale-${i}`,
        });
      }
    }

    const heavyCustomerId = seededCustomerIds[targetCustomerIndex];
    const heavyCustomer = await customerRepository.findById(heavyCustomerId);
    assert.ok(heavyCustomer);

    // Seed 1,050 enquiries (exceeds old 1,000 list cap and 500 detail cap)
    // Put 12 enquiries on heavyCustomer (both at beginning and end of dataset)
    for (let i = 0; i < 1050; i++) {
      const isHeavy = i < 6 || i >= 1044;
      const cid = isHeavy ? heavyCustomerId : seededCustomerIds[(i % 264) + 1];
      await enquiryRepository.create({
        customerId: cid,
        sourceType: 'PROJECT',
        targetType: 'PROJECT',
        targetId: `proj-enq-${i % 10}`,
        customerName: isHeavy ? heavyCustomer.name! : `Buyer ${i}`,
        customerPhone: isHeavy ? heavyCustomer.phone! : `+919831${String(100000 + ((i % 264) + 1))}`,
        customerEmail: isHeavy ? heavyCustomer.email : null,
        status: 'NEW',
      } as any);
    }

    // Seed 520 site visits (exceeds old 500 detail cap)
    // Put 8 site visits on heavyCustomer (4 at start, 4 at end)
    for (let i = 0; i < 520; i++) {
      const isHeavy = i < 4 || i >= 516;
      const cid = isHeavy ? heavyCustomerId : seededCustomerIds[(i % 264) + 1];
      await siteVisitRepository.create({
        customerId: cid,
        projectId: `proj-sv-${i % 5}`,
        visitType: 'IN_PERSON',
        preferredDate: '2026-12-15',
        preferredTimeWindow: 'MORNING',
        status: 'REQUESTED',
      } as any);
    }

    // Instrument single-row N+1 methods on prototype to prove listCustomers uses batched lookups only!
    let nPlusOnePrefCalls = 0;
    let nPlusOneSavedCalls = 0;
    const origFindPref = InMemoryCustomerPreferenceRepository.prototype.findByCustomerId;
    const origListSaved = InMemorySavedItemRepository.prototype.listByCustomer;
    InMemoryCustomerPreferenceRepository.prototype.findByCustomerId = async function (...args) {
      nPlusOnePrefCalls++;
      return origFindPref.apply(this, args);
    };
    InMemorySavedItemRepository.prototype.listByCustomer = async function (...args) {
      nPlusOneSavedCalls++;
      return origListSaved.apply(this, args);
    };

    try {
      const page1 = await customerIntelligenceService.listCustomers(
        { limit: 50, offset: 0 },
        { staffId: 'staff-admin', role: 'SUPER_ADMIN', canViewPii: true }
      );
      assert.ok(page1.total >= 265, `Expected total >= 265 (no 250 cap), got ${page1.total}`);
      assert.equal(page1.items.length, 50);
      assert.equal(nPlusOnePrefCalls, 0, `listCustomers triggered ${nPlusOnePrefCalls} N+1 preference queries`);
      assert.equal(nPlusOneSavedCalls, 0, `listCustomers triggered ${nPlusOneSavedCalls} N+1 saved-item queries`);

      // Verify pagination past the old 250-customer wall
      const pageTail = await customerIntelligenceService.listCustomers(
        { limit: 50, offset: 250 },
        { staffId: 'staff-admin', role: 'SUPER_ADMIN', canViewPii: true }
      );
      assert.ok(pageTail.items.length >= 15, `Expected >=15 items after offset 250, got ${pageTail.items.length}`);

      // Verify heavyCustomer's complete enquiry & site-visit counts in directory (past 1000/500 rows)
      const heavyInDir = page1.items.find((x) => x.id === heavyCustomerId);
      assert.ok(heavyInDir, 'Heavy customer should appear on page 1');
      assert.equal(heavyInDir.enquiryCount, 12, `Expected 12 enquiries for heavyCustomer, got ${heavyInDir.enquiryCount}`);
      assert.equal(heavyInDir.siteVisitCount, 8, `Expected 8 site visits for heavyCustomer, got ${heavyInDir.siteVisitCount}`);

      // Verify PII masking for ANALYST role
      const analystPage = await customerIntelligenceService.listCustomers(
        { limit: 10, offset: 0 },
        { staffId: 'staff-analyst', role: 'ANALYST', canViewPii: false }
      );
      const maskedHeavy = analystPage.items.find((x) => x.id === heavyCustomerId);
      assert.ok(maskedHeavy);
      assert.ok(maskedHeavy.phone?.includes('•'), 'ANALYST must receive masked phone');
      assert.ok(maskedHeavy.email?.includes('•'), 'ANALYST must receive masked email');
      assert.notEqual(maskedHeavy.name, heavyCustomer.name, 'ANALYST must receive masked name');
    } finally {
      InMemoryCustomerPreferenceRepository.prototype.findByCustomerId = origFindPref;
      InMemorySavedItemRepository.prototype.listByCustomer = origListSaved;
    }

    // Verify getCustomer360 returns ALL 12 enquiries and ALL 8 site visits without 500-row truncation
    const profile360 = await customerIntelligenceService.getCustomer360(heavyCustomerId, {
      staffId: 'staff-admin',
      role: 'SUPER_ADMIN',
      canViewPii: true,
    });
    assert.ok(profile360);
    assert.equal(
      profile360.verifiedEnquiries.length,
      12,
      `Expected 12 verified enquiries in getCustomer360, got ${profile360.verifiedEnquiries.length}`
    );
    assert.equal(
      profile360.siteVisits.length,
      8,
      `Expected 8 site visits in getCustomer360, got ${profile360.siteVisits.length}`
    );
  });

  // =========================================================================
  // Section 3: Proxy Trust, DTO ipHash Redaction, Metadata Sanitization, RBAC
  // =========================================================================
  await test('Section 3.1: Spoofed Cloudflare & Vercel geo headers are ignored without verified ingress provenance', () => {
    const prevEnv = {
      TRUST_VERCEL_PROXY: process.env.TRUST_VERCEL_PROXY,
      VERCEL: process.env.VERCEL,
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERCEL_EDGE_INGRESS_ENFORCED: process.env.VERCEL_EDGE_INGRESS_ENFORCED,
      TRUST_CLOUDFLARE_PROXY: process.env.TRUST_CLOUDFLARE_PROXY,
      CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED: process.env.CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED,
    };
    try {
      delete process.env.TRUST_VERCEL_PROXY;
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_EDGE_INGRESS_ENFORCED;
      delete process.env.TRUST_CLOUDFLARE_PROXY;
      delete process.env.CLOUDFLARE_STRICT_ORIGIN_INGRESS_ENFORCED;

      const forgedVercel = resolveIpOriginFromRequest(
        new Headers({
          'x-vercel-id': 'bom1::forged',
          'x-vercel-ip-country': 'US',
          'x-vercel-ip-city': 'ForgedCity',
          'x-vercel-ip-latitude': '37.7749',
          'x-vercel-ip-longitude': '-122.4194',
        }),
        '203.0.113.55'
      );
      assert.ok(forgedVercel);
      assert.equal(forgedVercel.sourceType, 'IP_FALLBACK');
      assert.equal(forgedVercel.city, null);
      assert.equal(forgedVercel.countryCode, null);
      assert.equal(forgedVercel.approxLatitude, null);
      assert.equal(forgedVercel.approxLongitude, null);

      const forgedCf = resolveIpOriginFromRequest(
        new Headers({
          'cf-ray': '8a1b2c3d4e5f6789-CCU',
          'x-forwarded-for': '198.51.100.7',
          'cf-ipcountry': 'IN',
          'cf-ipcity': 'ForgedKolkata',
          'cf-iplatitude': '22.58',
          'cf-iplongitude': '88.42',
        }),
        '198.51.100.7'
      );
      assert.ok(forgedCf);
      assert.equal(forgedCf.sourceType, 'IP_FALLBACK');
      assert.equal(forgedCf.city, null);
      assert.equal(forgedCf.countryCode, null);
      assert.equal(forgedCf.approxLatitude, null);
      assert.equal(forgedCf.approxLongitude, null);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  await test('Section 3.2: ipHash & coordinates stripped from telemetry metadata and omitted from visitor/customer DTOs', async () => {
    const metaRes = sanitizeEventMetadata({
      page: '/projects',
      ip_hash: 'deadbeef',
      client_ip: '203.0.113.9',
      raw_ip: '203.0.113.9',
      latitude: 22.5922,
      longitude: 88.4847,
      precise_lat: 22.5922,
      gps_lng: 88.4847,
      coords: '22.59,88.48',
      coordinates: [22.59, 88.48],
      geolocation: 'New Town',
      safeKey: '3 BHK',
    });
    assert.equal(metaRes.valid, true);
    const sanitized = metaRes.sanitized || {};
    assert.equal(sanitized.safeKey, '3 BHK');
    for (const forbidden of [
      'ip_hash',
      'client_ip',
      'raw_ip',
      'latitude',
      'longitude',
      'precise_lat',
      'gps_lng',
      'coords',
      'coordinates',
      'geolocation',
    ]) {
      assert.equal(forbidden in sanitized, false, `Forbidden metadata key ${forbidden} must be stripped`);
    }

    // Verify ipHash never leaks through listVisitors, getVisitorDetail, or getCustomer360
    const visList = await customerIntelligenceService.listVisitors({ limit: 20, offset: 0 });
    assert.ok(visList.items.length > 0);
    for (const v of visList.items) {
      assert.equal('ipHash' in (v as any), false, 'listVisitors DTO must never expose ipHash');
    }

    const detail = await customerIntelligenceService.getVisitorDetail(visList.items[0].id, {
      staffId: 'staff-admin',
      role: 'SUPER_ADMIN',
      canViewPii: true,
    });
    assert.ok(detail);
    assert.equal('ipHash' in (detail.visitor as any), false, 'getVisitorDetail.visitor must never expose ipHash');
    for (const s of detail.sessions) {
      assert.equal('ipHash' in (s as any), false, 'getVisitorDetail.sessions must never expose ipHash');
    }
  });

  await test('Section 3.3: TELECALLER & restricted roles blocked from customer_intelligence & precise GPS', async () => {
    assert.equal(hasCapability('TELECALLER', 'customer_intelligence.read'), false);
    assert.equal(hasCapability('TELECALLER', 'customer_intelligence.location_precise'), false);
    assert.equal(hasCapability('CONTENT_MANAGER', 'customer_intelligence.read'), false);
    assert.equal(hasCapability('PROPERTY_MANAGER', 'customer_intelligence.read'), false);
    assert.equal(hasCapability('VERIFICATION_EXECUTIVE', 'customer_intelligence.read'), false);
    assert.equal(hasCapability('SALES_MANAGER', 'customer_intelligence.location_precise'), false);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'customer_intelligence.location_precise'), false);
    assert.equal(hasCapability('ANALYST', 'customer_intelligence.location_precise'), false);
    assert.equal(hasCapability('ADMIN', 'customer_intelligence.location_precise'), true);
    assert.equal(hasCapability('SUPER_ADMIN', 'customer_intelligence.location_precise'), true);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
