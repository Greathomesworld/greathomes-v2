import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveProjectCoordinates,
  buildProjectLocationViewModel,
  formatProjectLocationShortLabel,
} from '../src/domain/projects/viewModels/projectLocationViewModel';
import {
  evaluateProjectCoordinateQuality,
  isWithinIndiaBounds,
  isWithinGreaterKolkataBounds,
  isCentroidCoordinateCopy,
} from '../src/domain/projects/locationGovernance';
import {
  INDIAN_STATE_AND_UT_RERA_AUTHORITIES,
  resolveReraAuthority,
} from '../src/domain/projects/reraAuthority';
import {
  getRegisteredCorridors,
  resolveGeographicCorridor,
  enrichPlaceGovernance,
  isEligibleOperationalPlace,
  validatePoiInput,
  HOOGHLY_BRIDGES_CATALOG,
  detectHooghlyRiverCrossing,
} from '../src/domain/places/poiGovernance';
import { NearbyPlaceService } from '../src/domain/places/services/nearbyPlaceService';
import { PlaceRepositoryMemory } from '../src/infrastructure/repositories/memory/placeRepositoryMemory';
import {
  RoadRoutingService,
  evaluateProjectRouteEligibility,
  OpenRouteServiceAdapter,
} from '../src/domain/places/routing/roadRoutingService';
import { PROVIDER_CACHE_POLICIES } from '../src/domain/places/routing/types';
import {
  computeCoordHash,
  PersistentCachedRouteRecord,
  PersistentRouteCacheStore,
  UpsertPersistentRouteInput,
} from '../src/infrastructure/repositories/postgres/projectPlaceRouteRepositoryPostgres';
import { Place } from '../src/domain/places/entities';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.stack || err.message : String(err)}`);
    failed += 1;
  }
}

function makePlace(
  overrides: Partial<Place> & { id: string; name: string; latitude: number; longitude: number }
): Place {
  return {
    category: 'LANDMARK',
    categoryDisplay: 'Landmark',
    city: 'Kolkata',
    isVerified: true,
    operationalStatus: 'OPERATIONAL',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

class InMemoryPersistentCacheMock implements PersistentRouteCacheStore {
  public readonly records = new Map<string, PersistentCachedRouteRecord>();
  public upsertCalls = 0;
  public invalidateProjectCalls = 0;
  public invalidatePlaceCalls = 0;

  private makeKey(projectId: string, placeId: string, profile: string, oHash: string, dHash: string) {
    return `${projectId}|${placeId}|${profile}|${oHash}|${dHash}`;
  }

  async getCachedRoute(params: {
    projectId: string;
    placeId: string;
    profile?: string;
    originCoordHash: string;
    destinationCoordHash: string;
  }): Promise<PersistentCachedRouteRecord | null> {
    const key = this.makeKey(
      params.projectId,
      params.placeId,
      params.profile || 'driving-car',
      params.originCoordHash,
      params.destinationCoordHash
    );
    const rec = this.records.get(key);
    if (!rec || rec.expiresAt <= new Date()) return null;
    return rec;
  }

  async getCachedRoutesForProject(params: {
    projectId: string;
    placeIds: string[];
    profile?: string;
    originCoordHash: string;
  }): Promise<Map<string, PersistentCachedRouteRecord>> {
    const out = new Map<string, PersistentCachedRouteRecord>();
    const wanted = new Set(params.placeIds);
    const prof = params.profile || 'driving-car';
    for (const rec of this.records.values()) {
      if (
        rec.projectId === params.projectId &&
        rec.profile === prof &&
        rec.originCoordHash === params.originCoordHash &&
        wanted.has(rec.placeId) &&
        rec.expiresAt > new Date()
      ) {
        out.set(rec.placeId, rec);
      }
    }
    return out;
  }

  async upsertCachedRoute(input: UpsertPersistentRouteInput): Promise<void> {
    this.upsertCalls += 1;
    const prof = input.profile || 'driving-car';
    const key = this.makeKey(
      input.projectId,
      input.placeId,
      prof,
      input.originCoordHash,
      input.destinationCoordHash
    );
    this.records.set(key, {
      id: `l2-${this.upsertCalls}`,
      projectId: input.projectId,
      placeId: input.placeId,
      profile: prof,
      originCoordHash: input.originCoordHash,
      destinationCoordHash: input.destinationCoordHash,
      routeDistanceKm: input.routeDistanceKm,
      estimatedDurationSeconds: input.estimatedDurationSeconds,
      routeGeometryGeojson: input.routeGeometryGeojson ?? null,
      routingProvider: input.routingProvider,
      routeStatus: input.routeStatus || 'ROUTE_AVAILABLE',
      attribution: input.attribution ?? null,
      computedAt: input.computedAt,
      expiresAt: input.expiresAt,
    });
  }

  async invalidateByProjectId(projectId: string): Promise<number> {
    this.invalidateProjectCalls += 1;
    let count = 0;
    for (const [k, rec] of this.records.entries()) {
      if (rec.projectId === projectId) {
        this.records.delete(k);
        count += 1;
      }
    }
    return count;
  }

  async invalidateByPlaceId(placeId: string): Promise<number> {
    this.invalidatePlaceCalls += 1;
    let count = 0;
    for (const [k, rec] of this.records.entries()) {
      if (rec.placeId === placeId) {
        this.records.delete(k);
        count += 1;
      }
    }
    return count;
  }
}

async function run() {
  console.log('=== Great Homes V2 — Master Location Intelligence Stage 7 Verification ===\n');

  // ---------------------------------------------------------------------------
  // STAGE 1 & 2 — 4-State Project Coordinate Governance & Strict Gating
  // ---------------------------------------------------------------------------
  console.log('Stage 1 & 2 — 4-State Coordinate Governance & Runtime Gating');

  await test('S7-1.1 Enforces all 4 coordinate governance states without auto-promoting unverified pins', () => {
    // 1. VERIFIED_PROJECT_LOCATION requires credible provenance & non-centroid pin
    const verified = resolveProjectCoordinates(
      {
        projectLatitude: 22.625274,
        projectLongitude: 88.51089,
        coordinateSource: 'RERA_SITE_RECORD',
      },
      { latitude: 22.622, longitude: 88.473 }
    );
    assert.equal(verified.locationStatus, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(verified.hasVerifiedProjectCoordinates, true);
    assert.equal(verified.canComputeExactProjectDistance, true);

    // 2. UNVERIFIED_COORDINATES blocks distinct project pin lacking provenance
    const unverified = resolveProjectCoordinates(
      {
        projectLatitude: 22.630858,
        projectLongitude: 88.453511,
        coordinateSource: null,
      },
      { latitude: 22.5958, longitude: 88.4797 }
    );
    assert.equal(unverified.locationStatus, 'UNVERIFIED_COORDINATES');
    assert.equal(unverified.hasVerifiedProjectCoordinates, false);
    assert.equal(unverified.canComputeExactProjectDistance, false);

    // 3a. APPROXIMATE_LOCATION triggers on unattested Vinayak Amara exact centroid copy (<=25m)
    const vinayakCopy = resolveProjectCoordinates(
      {
        projectLatitude: 22.584,
        projectLongitude: 88.486,
        coordinateSource: null,
      },
      { latitude: 22.584, longitude: 88.486 }
    );
    assert.equal(vinayakCopy.locationStatus, 'APPROXIMATE_LOCATION');
    assert.equal(vinayakCopy.isExactCentroidCopy, true);
    assert.equal(vinayakCopy.isNearLocalityCentroid, true);
    assert.equal(vinayakCopy.hasVerifiedProjectCoordinates, false);

    // 3b. Part 4.6: Explicitly attested VERIFIED pin within 25m stays VERIFIED with anomaly signal
    const attestedNearCentroid = resolveProjectCoordinates(
      {
        projectLatitude: 22.58405,
        projectLongitude: 88.48605,
        coordinateSource: 'ADMIN_MANUAL_PIN',
        coordinateVerificationStatus: 'VERIFIED',
      },
      { latitude: 22.584, longitude: 88.486 }
    );
    assert.equal(attestedNearCentroid.locationStatus, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(attestedNearCentroid.isNearLocalityCentroid, true);
    assert.equal(attestedNearCentroid.isExactCentroidCopy, false);
    assert.equal(attestedNearCentroid.hasVerifiedProjectCoordinates, true);

    const nullProj = resolveProjectCoordinates(
      { projectLatitude: null, projectLongitude: null },
      { latitude: 22.584, longitude: 88.486 }
    );
    assert.equal(nullProj.locationStatus, 'APPROXIMATE_LOCATION');
    assert.equal(nullProj.source, 'LOCATION');

    // 4. LOCATION_UNAVAILABLE triggers when neither project nor locality has coords
    const unavail = resolveProjectCoordinates(
      { projectLatitude: null, projectLongitude: null },
      { latitude: null, longitude: null }
    );
    assert.equal(unavail.locationStatus, 'LOCATION_UNAVAILABLE');
    assert.equal(unavail.source, 'NONE');
  });

  await test('S7-1.2 Route eligibility & NearbyPlaceService strictly reject UNVERIFIED_COORDINATES', async () => {
    const eligibility = evaluateProjectRouteEligibility(
      {
        projectId: 'proj-salarpuria',
        projectSlug: 'salarpuria-inspire',
        projectName: 'Salarpuria Inspire',
        projectLatitude: 22.630858,
        projectLongitude: 88.453511,
        coordinateSource: 'LEGACY_UNVERIFIED',
        location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
      },
      { destinationId: 'poi-1', name: 'The Newtown School', latitude: 22.57091, longitude: 88.468766 }
    );
    assert.equal(eligibility.eligible, false);
    assert.equal(eligibility.locationStatus, 'UNVERIFIED_COORDINATES');
    assert.equal(eligibility.rejectionStatus, 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE');

    let upstreamCalls = 0;
    const svc = new NearbyPlaceService(
      new PlaceRepositoryMemory([
        makePlace({ id: 'poi-1', name: 'The Newtown School', category: 'EDUCATION', locality: 'New Town', latitude: 22.57091, longitude: 88.468766 }),
      ]),
      new RoadRoutingService({
        adapter: new OpenRouteServiceAdapter({
          apiKey: 'never-called',
          fetchFn: (async () => {
            upstreamCalls += 1;
            return new Response('{}', { status: 200 });
          }) as typeof fetch,
        }),
      })
    );
    const nearby = await svc.getProjectNearbyConnectivity({
      projectId: 'proj-salarpuria',
      projectSlug: 'salarpuria-inspire',
      projectName: 'Salarpuria Inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      coordinateSource: 'LEGACY_UNVERIFIED',
      location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
    });
    assert.equal(nearby.originStatus, 'UNVERIFIED_COORDINATES');
    assert.equal(nearby.discoveryMode, 'APPROXIMATE_LOCALITY_DISCOVERY');
    assert.equal(nearby.hasVerifiedProjectCoordinates, false);
    assert.equal(nearby.canComputeExactProjectDistance, false);
    assert.equal(nearby.isApproximateOrigin, true);
    assert.ok(nearby.places.length >= 1, 'UNVERIFIED_COORDINATES returns approximate locality landmarks');
    assert.equal(nearby.places[0].distanceMetric, 'UNAVAILABLE');
    assert.equal(nearby.places[0].isRoadRouteAvailable, false);
    assert.equal(nearby.places[0].routeStatus, 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE');
    assert.equal(upstreamCalls, 0);
  });

  // ---------------------------------------------------------------------------
  // STAGE 3 — Pan-India Bounds, Location Labels & Dynamic RERA Authorities
  // ---------------------------------------------------------------------------
  console.log('\nStage 3 — Pan-India Generalization & RERA Authority Resolution');

  await test('S7-3.1 Covers all 28 States + 8 UTs in RERA authority mapping & rejects blind WBRERA fallback', () => {
    assert.equal(INDIAN_STATE_AND_UT_RERA_AUTHORITIES.length, 36);
    assert.equal(
      resolveReraAuthority({ stateName: 'Maharashtra', cityName: 'Mumbai' }),
      'MahaRERA'
    );
    assert.equal(
      resolveReraAuthority({ stateName: 'Karnataka', cityName: 'Bengaluru' }),
      'Karnataka RERA'
    );
    assert.equal(
      resolveReraAuthority({ explicitAuthority: 'WBRERA', registrationNumber: 'P51900012345' }),
      'MahaRERA'
    );
    assert.equal(
      resolveReraAuthority({ explicitAuthority: 'WBRERA', cityName: 'Pune', stateName: 'Maharashtra' }),
      'MahaRERA'
    );
    assert.equal(
      resolveReraAuthority({ cityName: 'Howrah', stateName: 'West Bengal' }),
      'WBRERA'
    );
  });

  await test('S7-3.2 Evaluates Pan-India bounds properly & suppresses metro-bound noise outside West Bengal', () => {
    assert.equal(isWithinIndiaBounds(19.076, 72.8777), true); // Mumbai
    assert.equal(isWithinIndiaBounds(28.6139, 77.209), true); // Delhi
    assert.equal(isWithinIndiaBounds(51.5074, -0.1278), false); // London
    assert.equal(isWithinGreaterKolkataBounds(19.076, 72.8777), false);

    const mumbaiReport = evaluateProjectCoordinateQuality({
      projectLatitude: 19.076,
      projectLongitude: 72.8777,
      address: 'Worli Sea Face, Mumbai, Maharashtra',
      coordinateSource: 'RERA_SITE_RECORD',
      location: { name: 'Worli', city: 'Mumbai', state: 'Maharashtra', type: 'AREA', latitude: 19.0176, longitude: 72.8162 },
    });
    assert.equal(mumbaiReport.isWithinIndia, true);
    assert.equal(mumbaiReport.classification, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(
      mumbaiReport.warnings.some((w) => w.code === 'OUTSIDE_METRO_BOUNDS'),
      false,
      'Non-Kolkata Indian cities must NOT raise Greater Kolkata metro bounds warnings'
    );

    const mumbaiLabel = formatProjectLocationShortLabel({
      name: 'Worli',
      type: 'AREA',
      path: [
        { name: 'Maharashtra', type: 'STATE' },
        { name: 'Mumbai', type: 'CITY' },
        { name: 'Worli', type: 'AREA' },
      ],
    });
    assert.equal(mumbaiLabel, 'Worli, Mumbai');

    const vmMumbai = buildProjectLocationViewModel(
      {
        id: 'loc-worli',
        name: 'Worli',
        slug: 'worli',
        type: 'AREA',
        latitude: 19.0176,
        longitude: 72.8162,
        path: [
          { id: 's', name: 'Maharashtra', slug: 'maharashtra', type: 'STATE' },
          { id: 'c', name: 'Mumbai', slug: 'mumbai', type: 'CITY' },
          { id: 'loc-worli', name: 'Worli', slug: 'worli', type: 'AREA' },
        ],
      },
      null,
      { projectLatitude: 19.076, projectLongitude: 72.8777, coordinateSource: 'RERA_SITE_RECORD' }
    );
    assert.equal(vmMumbai.state, 'Maharashtra');
    assert.equal(vmMumbai.city, 'Mumbai');
    assert.equal(isCentroidCoordinateCopy(22.584, 88.486, 22.584, 88.486), true);
  });

  // ---------------------------------------------------------------------------
  // STAGE 4 — Howrah & Hooghly Corridors, 6 Bridges & POI Governance
  // ---------------------------------------------------------------------------
  console.log('\nStage 4 — Howrah/Hooghly Corridors, 6 Bridges & POI Operational Governance');

  await test('S7-4.1 Excludes UNDER_CONSTRUCTION Chinar Park Metro & covers Howrah/Hooghly corridors + 6 bridges', () => {
    const chinar = enrichPlaceGovernance(
      makePlace({
        id: 'poi-chinar',
        name: 'Chinar Park Metro Station',
        category: 'METRO',
        locality: 'Rajarhat Main Road',
        latitude: 22.625,
        longitude: 88.441,
        operationalStatus: undefined,
      })
    );
    assert.equal(chinar.operationalStatus, 'UNDER_CONSTRUCTION');
    assert.equal(isEligibleOperationalPlace(chinar), false);

    assert.equal(HOOGHLY_BRIDGES_CATALOG.length, 6);
    const crossing = detectHooghlyRiverCrossing(
      { latitude: 22.5667, longitude: 88.3 }, // Shibpur (West Bank)
      { latitude: 22.553, longitude: 88.352 } // Park Street (East Bank)
    );
    assert.equal(crossing.crossesRiver, true);
    assert.equal(crossing.originBank, 'WEST_BANK');
    assert.equal(crossing.destinationBank, 'EAST_BANK');
    assert.ok(crossing.nearestBridge);
    assert.ok(crossing.disclosure?.includes('Hooghly River'));

    assert.ok(getRegisteredCorridors().length >= 38);
    assert.equal(resolveGeographicCorridor({ localityHint: 'konnagar' })?.slug, 'konnagar');
    assert.equal(resolveGeographicCorridor({ localityHint: 'shibpur' })?.slug, 'shibpur');
    assert.equal(validatePoiInput({ name: 'Howrah Junction', category: 'TRANSIT', latitude: 22.5829, longitude: 88.3428, city: 'Howrah' }).valid, true);
  });

  // ---------------------------------------------------------------------------
  // STAGE 5 — Schema 0017 & L2 Persistent Route Cache Architecture
  // ---------------------------------------------------------------------------
  console.log('\nStage 5 — Persistent L2 Route Cache, ToS Policies & Migration 0017 Artifacts');

  await test('S7-5.1 RoadRoutingService reads/writes L2 cache for OSRM, honors ToS prohibition for Google/ORS, and invalidates cleanly', async () => {
    assert.equal(PROVIDER_CACHE_POLICIES.OSRM.allowPersistentStorage, true);
    assert.equal(PROVIDER_CACHE_POLICIES.GOOGLE_ROUTES.allowPersistentStorage, false);
    assert.equal(PROVIDER_CACHE_POLICIES.OPENROUTESERVICE.allowPersistentStorage, false);

    const store = new InMemoryPersistentCacheMock();
    const projectUuid = 'a17a029f-0581-4924-a388-dd61654889c9';
    const placeUuid = '594e4cc2-e0b8-4f52-a059-e27d2c962d5d';
    let osrmCalls = 0;

    const osrmAdapter = {
      providerId: 'OSRM' as const,
      isConfigured: () => true,
      computeDrivingRoute: async () => {
        osrmCalls += 1;
        return { status: 'OK' as const, distanceMeters: 8400, durationSeconds: 780 };
      },
    };

    const origin = {
      projectId: projectUuid,
      projectSlug: 'salarpuria-inspire',
      projectName: 'Salarpuria Inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      coordinateSource: 'RERA_SITE_RECORD',
    };
    const dest = {
      destinationId: placeUuid,
      name: 'City Centre 2 Rajarhat',
      latitude: 22.621,
      longitude: 88.4534,
    };

    const svc1 = new RoadRoutingService({ adapter: osrmAdapter, persistentStore: store });
    const first = await svc1.getProjectRoadRoute(origin, dest);
    assert.equal(first.routeDistanceKm, 8.4);
    assert.equal(osrmCalls, 1);

    // Wait briefly for non-blocking L2 upsert flush
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(store.upsertCalls, 1, 'OSRM route must persist into L2 persistentStore');

    // Fresh service instance (empty L1 memory cache) should hit L2 without calling OSRM again!
    const svc2 = new RoadRoutingService({ adapter: osrmAdapter, persistentStore: store });
    const second = await svc2.getProjectRoadRoute(origin, dest);
    assert.equal(second.routeDistanceKm, 8.4);
    assert.equal(second.cache.status, 'HIT');
    assert.equal(osrmCalls, 1, 'L2 HIT on cold service instance must avoid upstream OSRM call');

    // Destination coordinate change changes hash -> automatic cache miss
    const movedDest = { ...dest, latitude: 22.6225, longitude: 88.455 };
    assert.notEqual(
      computeCoordHash(dest.latitude, dest.longitude),
      computeCoordHash(movedDest.latitude, movedDest.longitude)
    );
    const third = await svc2.getProjectRoadRoute(origin, movedDest);
    assert.equal(osrmCalls, 2);
    assert.equal(third.cache.status, 'MISS');

    // Invalidation clears L1 + L2
    await svc2.invalidateDestinationRoutesAsync(placeUuid);
    assert.equal(store.invalidatePlaceCalls, 1);
    assert.equal(store.records.size, 0);

    // OPENROUTESERVICE must NOT persist into L2 (allowPersistentStorage: false)
    const orsStore = new InMemoryPersistentCacheMock();
    const orsAdapter = new OpenRouteServiceAdapter({
      apiKey: 'test-ors-tos',
      fetchFn: (async () =>
        new Response(JSON.stringify({ routes: [{ summary: { distance: 9200, duration: 840 } }] }), {
          status: 200,
        })) as typeof fetch,
    });
    const orsSvc = new RoadRoutingService({ adapter: orsAdapter, persistentStore: orsStore });
    await orsSvc.getProjectRoadRoute(origin, dest);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(orsStore.upsertCalls, 0, 'OPENROUTESERVICE must never write to persistent L2 store');
  });

  await test('S7-5.2 Migration 0017 SQL, journal entry, rollback script, and audit ledger exist on disk', () => {
    const sql0017 = fs.readFileSync(
      path.resolve(process.cwd(), 'drizzle/0017_location_connectivity_governance.sql'),
      'utf8'
    );
    assert.ok(sql0017.includes('--> statement-breakpoint'));
    assert.ok(!/^\s*BEGIN\s*;/im.test(sql0017));
    assert.ok(sql0017.includes('CREATE TABLE IF NOT EXISTS "project_place_routes"'));

    const journal = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'drizzle/meta/_journal.json'), 'utf8')
    );
    const entry17 = journal.entries.find((e: any) => e.idx === 17);
    assert.ok(entry17 && entry17.tag === '0017_location_connectivity_governance');

    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), 'docs/location-connectivity-migration-0017-rollback.sql'))
    );
    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), 'docs/location-verification-ledger-and-proposals.md'))
    );
  });

  console.log(`\nStage 7 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
