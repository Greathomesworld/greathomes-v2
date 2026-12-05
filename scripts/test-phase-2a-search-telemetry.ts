import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Ensure strict in-memory test mode so no live DB is touched
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
delete process.env.DATABASE_URL;
delete process.env.VERCEL_ENV;
delete process.env.APP_ENV;

import {
  buildCanonicalFilterUrlKey,
  buildDirectSearchTelemetryPayload,
  canonicalizeSearchEventMetadata,
  extractDiscoveryFilterTelemetry,
  hashNonPiiIdentifier,
  type PublishedSearchCatalog,
} from '../src/domain/visitorIntelligence/searchTelemetry.ts';
import { resolveUniversalSearchDestination } from '../src/context/SearchContext';
import { customerIntelligenceService } from '../src/domain/visitorIntelligence/services/customerIntelligenceService.ts';
import { visitorIntelligenceRepository } from '../src/domain/visitorIntelligence/repositories/visitorIntelligenceRepository.ts';
import { locationRepository } from '../src/infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { projectRepository } from '../src/infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { developerRepository } from '../src/infrastructure/repositories/memory/developerRepositoryMemory.ts';

function makeMockRequest(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost:3000/api/telemetry/events', {
    method: 'POST',
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      ...headers,
    },
  });
}

async function runTests() {
  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed++;
    console.log(`PASS [${passed}]: ${name}`);
  };

  // Seed in-memory published + unpublished catalog fixtures
  const locNewTown = await locationRepository.create({
    name: 'New Town',
    slug: 'new-town',
    type: 'LOCALITY',
    parentId: null,
    description: null,
    featured: true,
    status: 'PUBLISHED',
    latitude: 22.5867,
    longitude: 88.4754,
  } as any);

  const locSaltLake = await locationRepository.create({
    name: 'Salt Lake',
    slug: 'salt-lake',
    type: 'LOCALITY',
    parentId: null,
    description: null,
    featured: true,
    status: 'PUBLISHED',
    latitude: 22.581,
    longitude: 88.415,
  } as any);

  const locDraft = await locationRepository.create({
    name: 'Secret Draft Zone',
    slug: 'secret-draft-zone',
    type: 'LOCALITY',
    parentId: null,
    description: null,
    featured: false,
    status: 'DRAFT',
    latitude: null,
    longitude: null,
  } as any);

  const locAdminState = await locationRepository.create({
    name: 'West Bengal',
    slug: 'west-bengal',
    type: 'STATE',
    parentId: null,
    description: null,
    featured: false,
    status: 'PUBLISHED',
    latitude: null,
    longitude: null,
  } as any);

  const devMerlin = await developerRepository.create({
    name: 'Merlin Group',
    slug: 'merlin-group',
    status: 'PUBLISHED',
    featured: true,
    shortDescription: null,
    description: null,
    websiteUrl: null,
  } as any);

  const devTestFixture = await developerRepository.create({
    name: 'Discovery Test Dev',
    slug: 'discovery-developer',
    status: 'PUBLISHED',
    featured: false,
    shortDescription: null,
    description: null,
    websiteUrl: null,
  } as any);

  const projMerlinRise = await projectRepository.create({
    name: 'Merlin Rise',
    slug: 'merlin-rise',
    developerId: devMerlin.id,
    locationId: locNewTown.id,
    status: 'UNDER_CONSTRUCTION',
    propertyType: 'APARTMENT',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    priceMin: 6000000,
    priceMax: 12000000,
  } as any);

  const projDraft = await projectRepository.create({
    name: 'Draft Project Alpha',
    slug: 'draft-project-alpha',
    developerId: devMerlin.id,
    locationId: locNewTown.id,
    status: 'UPCOMING',
    propertyType: 'APARTMENT',
    lifecycleStatus: 'DRAFT',
    isPublished: false,
  } as any);

  const testCatalog: PublishedSearchCatalog = {
    locations: [
      { id: locNewTown.id, slug: locNewTown.slug, name: locNewTown.name, type: 'LOCALITY', status: 'PUBLISHED' },
      { id: locSaltLake.id, slug: locSaltLake.slug, name: locSaltLake.name, type: 'LOCALITY', status: 'PUBLISHED' },
      { id: locDraft.id, slug: locDraft.slug, name: locDraft.name, type: 'LOCALITY', status: 'DRAFT' },
      { id: locAdminState.id, slug: locAdminState.slug, name: locAdminState.name, type: 'STATE', status: 'PUBLISHED' },
    ],
    projects: [
      { id: projMerlinRise.id, slug: projMerlinRise.slug, name: projMerlinRise.name, locationId: locNewTown.id, lifecycleStatus: 'PUBLISHED', isPublished: true },
      { id: projDraft.id, slug: projDraft.slug, name: projDraft.name, locationId: locNewTown.id, lifecycleStatus: 'DRAFT', isPublished: false },
    ],
    developers: [
      { id: devMerlin.id, slug: devMerlin.slug, name: devMerlin.name, status: 'PUBLISHED' },
      { id: devTestFixture.id, slug: devTestFixture.slug, name: devTestFixture.name, status: 'PUBLISHED' },
    ],
  };

  // 1. Desktop BHK filter
  await check('1. Desktop BHK filter (bedroomCount integer + legacy bhk compat)', () => {
    const res = extractDiscoveryFilterTelemetry({
      pathname: '/projects',
      searchParams: new URLSearchParams('bedroomCount=3&location=new-town'),
      availableLocations: testCatalog.locations,
    });
    assert.ok(res);
    assert.equal(res.event.eventType, 'FILTER_APPLIED');
    assert.equal(res.event.metadata?.normalizedBhk, 3);
    assert.equal(res.event.metadata?.bhk, '3');
    assert.equal(res.event.metadata?.canonicalLocationId, locNewTown.id);
    assert.equal(res.event.metadata?.canonicalLocationSlug, 'new-town');
    assert.equal(res.event.metadata?.intentMode, 'PROJECTS');
  });

  // 2. Mobile BHK filter batch
  await check('2. Mobile filter batch capture (bedroomCount + multi-filters)', () => {
    const res = extractDiscoveryFilterTelemetry({
      pathname: '/buy',
      searchParams: new URLSearchParams(
        'bedroomCount=3.5&propertyType=PENTHOUSE&minPrice=10000000&maxPrice=25000000&inventoryType=RESALE&furnishing=SEMI_FURNISHED&stage=READY_TO_MOVE'
      ),
    });
    assert.ok(res);
    assert.equal(res.event.eventType, 'FILTER_APPLIED');
    assert.equal(res.event.metadata?.intentMode, 'BUY');
    assert.equal(res.event.metadata?.normalizedBhk, 3.5);
    assert.equal(res.event.metadata?.normalizedPropertyType, 'PENTHOUSE');
    assert.equal(res.event.metadata?.normalizedBudgetMin, 10000000);
    assert.equal(res.event.metadata?.normalizedBudgetMax, 25000000);
    assert.equal(res.event.metadata?.inventoryType, 'RESALE');
    assert.equal(res.event.metadata?.normalizedFurnishing, 'SEMI_FURNISHED');
    assert.equal(res.event.metadata?.normalizedStage, 'READY_TO_MOVE');
  });

  // 3. Fractional BHK handling
  await check('3. Fractional BHK handling (1.5/2.5/3.5/4.5 valid, 2.3 rejected without rounding)', () => {
    for (const half of [1.5, 2.5, 3.5, 4.5]) {
      const res = extractDiscoveryFilterTelemetry({
        pathname: '/projects',
        searchParams: new URLSearchParams(`bedroomCount=${half}`),
      });
      assert.ok(res);
      assert.equal(res.event.metadata?.normalizedBhk, half);
      assert.equal(res.event.metadata?.bhk, String(half));
    }

    const invalid = canonicalizeSearchEventMetadata({
      eventType: 'FILTER_APPLIED',
      pagePath: '/projects',
      metadata: { bedroomCount: '2.3', bhk: '2.3' },
      catalog: testCatalog,
    });
    assert.equal(invalid.metadata?.normalizedBhk, undefined);
  });

  // 4. Price filters
  await check('4. Price filters (minPrice/maxPrice bounds and inverted range protection)', () => {
    const canon = canonicalizeSearchEventMetadata({
      eventType: 'FILTER_APPLIED',
      pagePath: '/buy',
      metadata: { minPrice: '20000000', maxPrice: '8000000' },
      catalog: testCatalog,
    });
    assert.equal(canon.metadata?.normalizedBudgetMin, 8000000);
    assert.equal(canon.metadata?.normalizedBudgetMax, 20000000);
    assert.equal(canon.metadata?.intentMode, 'BUY');
  });

  // 5. Project stage
  await check('5. Project stage capture (stage & status alias)', () => {
    const viaStage = extractDiscoveryFilterTelemetry({
      pathname: '/projects',
      searchParams: new URLSearchParams('stage=NEW_LAUNCH'),
    });
    assert.equal(viaStage?.event.metadata?.normalizedStage, 'NEW_LAUNCH');

    const viaAlias = extractDiscoveryFilterTelemetry({
      pathname: '/projects',
      searchParams: new URLSearchParams('status=READY_TO_MOVE'),
    });
    assert.equal(viaAlias?.event.metadata?.normalizedStage, 'READY_TO_MOVE');
  });

  // 6. Inventory type
  await check('6. Inventory type (NEW_BOOKING, RESALE vs ALL)', () => {
    const nb = extractDiscoveryFilterTelemetry({
      pathname: '/buy',
      searchParams: new URLSearchParams('inventoryType=NEW_BOOKING'),
    });
    assert.equal(nb?.event.metadata?.inventoryType, 'NEW_BOOKING');
    assert.equal(nb?.event.metadata?.intentMode, 'BUY');

    const allOnly = extractDiscoveryFilterTelemetry({
      pathname: '/buy',
      searchParams: new URLSearchParams('inventoryType=ALL'),
    });
    assert.equal(allOnly, null);
  });

  // 7. Furnishing
  await check('7. Furnishing capture & ALL exclusion', () => {
    const f = extractDiscoveryFilterTelemetry({
      pathname: '/rent',
      searchParams: new URLSearchParams('furnishing=FULLY_FURNISHED'),
    });
    assert.equal(f?.event.metadata?.normalizedFurnishing, 'FULLY_FURNISHED');
    assert.equal(f?.event.metadata?.intentMode, 'RENT');

    const allFurn = extractDiscoveryFilterTelemetry({
      pathname: '/rent',
      searchParams: new URLSearchParams('furnishing=ALL'),
    });
    assert.equal(allFurn, null);
  });

  // 8. Direct project search
  await check('8. Direct project search ("Merlin Rise" -> /projects/merlin-rise)', async () => {
    const dest = resolveUniversalSearchDestination({
      query: 'Merlin Rise',
      mode: 'ALL',
      suggestions: {
        projects: [
          {
            id: projMerlinRise.id,
            type: 'PROJECT',
            title: 'Merlin Rise',
            slug: 'merlin-rise',
            url: '/projects/merlin-rise',
          },
        ],
        locations: [],
        developers: [],
      },
    });
    assert.equal(dest.href, '/projects/merlin-rise');
    assert.equal(dest.matchedEntity?.type, 'PROJECT');

    const payload = buildDirectSearchTelemetryPayload({
      href: dest.href,
      mode: 'ALL',
      resolvedMode: dest.resolvedMode,
      rawQuery: 'Merlin Rise',
      intent: dest.intent,
      matchedEntity: dest.matchedEntity,
      interaction: 'UNIVERSAL_SEARCH_SUBMITTED',
    });
    assert.equal(payload.event.eventType, 'SEARCH_EXECUTED');
    assert.equal(payload.event.entityType, 'PROJECT');
    assert.equal(payload.event.entityId, projMerlinRise.id);
    assert.equal(payload.event.metadata?.canonicalProjectId, projMerlinRise.id);
    assert.equal(payload.event.metadata?.intentMode, 'PROJECTS');

    const ingested = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-proj-1',
      sessionId: 'ses-phase2a-proj-1',
      ...payload.event,
    });
    assert.equal(ingested.accepted, true);
    const events = await visitorIntelligenceRepository.listEvents({
      visitorId: 'vis-phase2a-proj-1',
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].metadata?.canonicalProjectId, projMerlinRise.id);
  });

  // 9. Direct locality search (exact & typo "newtowm")
  await check('9. Direct locality search ("New Town" & typo "newtowm")', async () => {
    const dest = resolveUniversalSearchDestination({
      query: 'New Town',
      mode: 'ALL',
      suggestions: {
        projects: [],
        developers: [],
        locations: [
          {
            id: locNewTown.id,
            type: 'LOCATION',
            title: 'New Town',
            slug: 'new-town',
            url: '/locations/new-town',
          },
        ],
      },
    });
    assert.equal(dest.href, '/locations/new-town');
    assert.equal(dest.matchedEntity?.type, 'LOCATION');

    const typoIngest = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-loc-1',
      sessionId: 'ses-phase2a-loc-1',
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      entityType: 'SEARCH',
      metadata: { query: 'newtowm' },
    });
    assert.equal(typoIngest.accepted, true);
    const evs = await visitorIntelligenceRepository.listEvents({ visitorId: 'vis-phase2a-loc-1' });
    assert.equal(evs[0].metadata?.canonicalLocationId, locNewTown.id);
    assert.equal(evs[0].metadata?.canonicalLocationSlug, 'new-town');
  });

  // 10. Direct developer search ("Merlin") & exclusion of test developer
  await check('10. Direct developer search ("Merlin") & test/unpublished entity exclusion', async () => {
    const ingested = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-dev-1',
      sessionId: 'ses-phase2a-dev-1',
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      entityType: 'SEARCH',
      metadata: { query: 'Merlin' },
    });
    assert.equal(ingested.accepted, true);
    const evs = await visitorIntelligenceRepository.listEvents({ visitorId: 'vis-phase2a-dev-1' });
    assert.equal(evs[0].metadata?.canonicalDeveloperId, devMerlin.id);

    const blocked = canonicalizeSearchEventMetadata({
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      metadata: {
        canonicalDeveloperId: devTestFixture.id,
        canonicalProjectId: projDraft.id,
        canonicalLocationId: locDraft.id,
        location: 'West Bengal',
      },
      catalog: testCatalog,
    });
    assert.equal(blocked.metadata?.canonicalDeveloperId, undefined);
    assert.equal(blocked.metadata?.canonicalProjectId, undefined);
    assert.equal(blocked.metadata?.canonicalLocationId, undefined);
  });

  // 11. Resale & rental natural-language search
  await check('11. Natural-language resale & rental search enrichment', async () => {
    const resaleDest = resolveUniversalSearchDestination({
      query: '3 bhk resale flat in new town',
      mode: 'ALL',
    });
    assert.ok(resaleDest.href.startsWith('/buy?'));
    assert.equal(resaleDest.resolvedMode, 'BUY');

    const resalePayload = buildDirectSearchTelemetryPayload({
      href: resaleDest.href,
      mode: 'ALL',
      resolvedMode: resaleDest.resolvedMode,
      rawQuery: '3 bhk resale flat in new town',
      intent: resaleDest.intent,
      interaction: 'UNIVERSAL_SEARCH_SUBMITTED',
    });
    const rIngested = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-nl-1',
      sessionId: 'ses-phase2a-nl-1',
      ...resalePayload.event,
    });
    assert.equal(rIngested.accepted, true);
    const evs = await visitorIntelligenceRepository.listEvents({ visitorId: 'vis-phase2a-nl-1' });
    assert.equal(evs[0].metadata?.intentMode, 'BUY');
    assert.equal(evs[0].metadata?.inventoryType, 'RESALE');
    assert.equal(evs[0].metadata?.normalizedBhk, 3);
    assert.equal(evs[0].metadata?.normalizedPropertyType, 'APARTMENT');
    assert.equal(evs[0].metadata?.canonicalLocationId, locNewTown.id);
    assert.equal(evs[0].metadata?.canonicalLocationSlug, 'new-town');

    const rentalDest = resolveUniversalSearchDestination({
      query: '2 bhk rent in salt lake',
      mode: 'ALL',
    });
    assert.ok(rentalDest.href.startsWith('/rent?'));
    const rentalCanon = canonicalizeSearchEventMetadata({
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/rent',
      metadata: { query: '2 bhk rent in salt lake' },
      catalog: testCatalog,
    });
    assert.equal(rentalCanon.metadata?.intentMode, 'RENT');
    assert.equal(rentalCanon.metadata?.normalizedBhk, 2);
    assert.equal(rentalCanon.metadata?.canonicalLocationSlug, 'salt-lake');
  });

  // 12. Nearby search with zero GPS coordinate storage
  await check('12. Nearby search ("GPS" & "APPROXIMATE") emits nearMeMode with ZERO GPS coordinates', async () => {
    const gpsPayload = buildDirectSearchTelemetryPayload({
      href: '/nearby?nearMe=true&sort=NEAREST&bhk=3',
      mode: 'ALL',
      resolvedMode: 'ALL',
      selectedBhk: '3',
      nearMeMode: 'GPS',
      interaction: 'NEARBY_SEARCH_SUBMITTED',
    });
    assert.equal(gpsPayload.event.metadata?.nearMeMode, 'GPS');
    assert.equal(gpsPayload.event.metadata?.normalizedBhk, 3);
    assert.equal('latitude' in (gpsPayload.event.metadata || {}), false);
    assert.equal('longitude' in (gpsPayload.event.metadata || {}), false);

    const ingested = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-nearby-1',
      sessionId: 'ses-phase2a-nearby-1',
      eventType: 'NEARBY_SEARCH_EXECUTED',
      pagePath: '/nearby',
      entityType: 'LOCATION',
      entityId: locSaltLake.id,
      entitySlug: locSaltLake.slug,
      metadata: {
        mode: 'APPROXIMATE',
        nearMe: 'approx',
        latitude: 22.58,
        longitude: 88.41,
        coords: { lat: 22.58, lng: 88.41 },
        nearestLocationName: 'Salt Lake',
      },
    });
    assert.equal(ingested.accepted, true);
    const evs = await visitorIntelligenceRepository.listEvents({ visitorId: 'vis-phase2a-nearby-1' });
    assert.equal(evs[0].metadata?.nearMeMode, 'APPROXIMATE');
    assert.equal(evs[0].metadata?.canonicalLocationSlug, 'salt-lake');
    assert.equal(evs[0].metadata?.latitude, undefined);
    assert.equal(evs[0].metadata?.longitude, undefined);
    assert.equal(evs[0].metadata?.coords, undefined);
  });

  // 13. Duplicate prevention
  await check('13. Duplicate prevention (SearchContext->Route key parity, pagination, filter refinement, rapid retries)', async () => {
    const searchHref = '/projects?q=Merlin+Rise&bhk=3&propertyType=APARTMENT';
    const routeParamsAlias = new URLSearchParams('propertyType=APARTMENT&bedroomCount=3&q=Merlin+Rise&page=2');
    const routeExtract = extractDiscoveryFilterTelemetry({
      pathname: '/projects',
      searchParams: routeParamsAlias,
    });
    assert.ok(routeExtract);
    assert.equal(
      buildCanonicalFilterUrlKey(searchHref),
      routeExtract.filterKey,
      'SearchContext href key and RouteTelemetryObserver key must match across bhk/bedroomCount aliases and ignore page'
    );

    assert.equal(
      buildCanonicalFilterUrlKey('/projects?bedroomCount=3'),
      buildCanonicalFilterUrlKey('/projects?bedroomCount=3&page=2')
    );

    const refinement = extractDiscoveryFilterTelemetry({
      pathname: '/projects',
      searchParams: new URLSearchParams('q=New+Town&stage=READY_TO_MOVE'),
      isFilterRefinementOnSameQuery: true,
    });
    assert.equal(refinement?.event.eventType, 'FILTER_APPLIED');
    assert.equal(refinement?.event.metadata?.normalizedStage, 'READY_TO_MOVE');

    assert.equal(routeExtract.event.clientEventId?.includes('Merlin'), false);
    assert.equal(hashNonPiiIdentifier('abc').length, 16);

    const req = makeMockRequest();
    const first = await customerIntelligenceService.ingestEvent(req, {
      visitorId: 'vis-phase2a-dedup-1',
      sessionId: 'ses-phase2a-dedup-1',
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      entityType: 'SEARCH',
      clientEventId: 'SEARCH_EXEC:fixed-sig:1',
      metadata: { query: 'New Town', bhk: '3' },
    });
    const second = await customerIntelligenceService.ingestEvent(req, {
      visitorId: 'vis-phase2a-dedup-1',
      sessionId: 'ses-phase2a-dedup-1',
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      entityType: 'SEARCH',
      clientEventId: 'SEARCH_EXEC:fixed-sig:1',
      metadata: { query: 'New Town', bhk: '3' },
    });
    assert.equal(first.deduplicated, false);
    assert.equal(second.deduplicated, true);
  });

  // 14. DNT/GPC/opt-out blocking + anti-spoofing + PII redaction + 25-key bound
  await check('14. Privacy (DNT/GPC/opt-out blocked, spoofed canonicals stripped, PII redacted, <=25 keys)', async () => {
    const dntRes = await customerIntelligenceService.ingestEvent(makeMockRequest({ dnt: '1' }), {
      eventType: 'SEARCH_EXECUTED',
      metadata: { query: 'New Town' },
    });
    assert.equal(dntRes.accepted, false);
    assert.equal(dntRes.optedOut, true);

    const gpcRes = await customerIntelligenceService.ingestEvent(makeMockRequest({ 'sec-gpc': '1' }), {
      eventType: 'FILTER_APPLIED',
      metadata: { bedroomCount: '3' },
    });
    assert.equal(gpcRes.accepted, false);
    assert.equal(gpcRes.optedOut, true);

    const optCookieRes = await customerIntelligenceService.ingestEvent(
      makeMockRequest({ cookie: 'gh_telemetry_opt_out=1' }),
      { eventType: 'SEARCH_EXECUTED', metadata: { query: 'Salt Lake' } }
    );
    assert.equal(optCookieRes.accepted, false);
    assert.equal(optCookieRes.optedOut, true);

    const spoofRes = await customerIntelligenceService.ingestEvent(makeMockRequest(), {
      visitorId: 'vis-phase2a-priv-1',
      sessionId: 'ses-phase2a-priv-1',
      eventType: 'SEARCH_EXECUTED',
      pagePath: '/projects',
      metadata: {
        query: 'call 9830012345 or test@example.com in New Town',
        canonicalLocationId: 'spoofed-id',
        canonicalLocationSlug: 'spoofed-slug',
        normalizedBhk: 150,
        normalizedStage: 'SPOOFED_STAGE',
        extra1: 1,
        extra2: 2,
        extra3: 3,
        extra4: 4,
        extra5: 5,
        extra6: 6,
        extra7: 7,
        extra8: 8,
        extra9: 9,
        extra10: 10,
        extra11: 11,
        extra12: 12,
        extra13: 13,
        extra14: 14,
        extra15: 15,
        extra16: 16,
        extra17: 17,
        extra18: 18,
      },
    });
    assert.equal(spoofRes.accepted, true);
    const evs = await visitorIntelligenceRepository.listEvents({ visitorId: 'vis-phase2a-priv-1' });
    const meta = evs[0].metadata || {};
    assert.ok(String(meta.query).includes('[REDACTED_PHONE]'));
    assert.ok(String(meta.query).includes('[REDACTED_EMAIL]'));
    assert.notEqual(meta.canonicalLocationId, 'spoofed-id');
    assert.equal(meta.normalizedBhk, undefined);
    assert.equal(meta.normalizedStage, undefined);
    assert.ok(Object.keys(meta).length <= 25);
  });

  // 15. Phase 1 & integration wiring integrity checks
  await check('15. Phase 1 protection & Phase 2A component wiring structural verification', () => {
    const searchContextSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/context/SearchContext.tsx'),
      'utf8'
    );
    const providerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/telemetry/VisitorTelemetryProvider.tsx'),
      'utf8'
    );
    const serviceSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/domain/visitorIntelligence/services/customerIntelligenceService.ts'),
      'utf8'
    );

    assert.ok(
      searchContextSrc.includes("setQueryState('');"),
      'openSearchModal must still reset query to empty string'
    );
    assert.ok(
      searchContextSrc.includes('markSearchNavigationAttributed'),
      'SearchContext must attribute navigation before router.push'
    );
    assert.ok(
      searchContextSrc.includes('buildDirectSearchTelemetryPayload'),
      'SearchContext must use buildDirectSearchTelemetryPayload'
    );
    assert.ok(
      providerSrc.includes('extractDiscoveryFilterTelemetry'),
      'VisitorTelemetryProvider must use extractDiscoveryFilterTelemetry'
    );
    assert.ok(
      providerSrc.includes('consumeAttributedSearchNav'),
      'VisitorTelemetryProvider must suppress attributed SearchContext navigations'
    );
    assert.ok(
      serviceSrc.includes('canonicalizeSearchEventMetadata'),
      'CustomerIntelligenceService must canonicalize search telemetry server-side'
    );
  });

  console.log(`\nALL ${passed}/15 PHASE 2A TESTS PASSED SUCCESSFULLY.`);
}

runTests().catch((err) => {
  console.error('PHASE 2A TEST FAILED:', err);
  process.exit(1);
});
