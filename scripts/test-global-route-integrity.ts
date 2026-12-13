import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Place, NearbyPlaceDto } from '../src/domain/places/entities';
import { PlaceRepositoryMemory } from '../src/infrastructure/repositories/memory/placeRepositoryMemory';
import {
  NearbyPlaceService,
  rerankPlacesAfterRouting,
} from '../src/domain/places/services/nearbyPlaceService';
import {
  RoadRoutingService,
  OpenRouteServiceAdapter,
  buildExternalDirectionsUrl,
  buildRouteCacheKey,
  buildRouteGeometryCacheKey,
} from '../src/domain/places/routing/roadRoutingService';
import {
  resolveProjectCoordinates,
  buildProjectLocationViewModel,
} from '../src/domain/projects/viewModels/projectLocationViewModel';
import {
  evaluateProjectCoordinateQuality,
  isCredibleCoordinateProvenanceSource,
} from '../src/domain/projects/locationGovernance';
import { ProjectNearbyPlaces } from '../src/components/projects/ProjectNearbyPlaces';
import { ProjectLocationMap } from '../src/components/projects/ProjectLocationMap';

process.env.ROAD_ROUTING_PROVIDER = 'none';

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

function parseGoogleMapsDirUrl(rawUrl: string): { origin: string | null; destination: string | null; travelmode: string | null } {
  const parsed = new URL(rawUrl);
  return {
    origin: parsed.searchParams.get('origin'),
    destination: parsed.searchParams.get('destination'),
    travelmode: parsed.searchParams.get('travelmode'),
  };
}

function decodeHtmlAttr(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');
}

async function run() {
  console.log('=== Great Homes V2 — Deterministic Global Route Integrity & Coordinate Governance Tests ===\n');

  // ---------------------------------------------------------------------------
  // 1. Coordinate Provenance & Runtime Centroid-Copy Protection
  // ---------------------------------------------------------------------------
  console.log('Suite 1 — Coordinate Provenance & Centroid-Copy Governance');

  await test('1.1 Requires credible provenance before awarding VERIFIED_PROJECT_LOCATION in governance audit', () => {
    assert.equal(isCredibleCoordinateProvenanceSource('ADMIN_MANUAL_PIN'), true);
    assert.equal(isCredibleCoordinateProvenanceSource('RERA_SITE_RECORD'), true);
    assert.equal(isCredibleCoordinateProvenanceSource('SITE_VISIT_GPS'), true);
    assert.equal(isCredibleCoordinateProvenanceSource('GEOCODED_ADDRESS'), true);
    assert.equal(isCredibleCoordinateProvenanceSource('LEGACY_UNVERIFIED'), false);
    assert.equal(isCredibleCoordinateProvenanceSource('LOCALITY_CENTROID_FALLBACK'), false);
    assert.equal(isCredibleCoordinateProvenanceSource(null), false);

    // Distinct project coordinates WITHOUT credible provenance must stay UNVERIFIED_COORDINATES
    const legacyAudit = evaluateProjectCoordinateQuality({
      projectId: 'proj-salarpuria',
      projectName: 'Salarpuria Inspire',
      projectSlug: 'salarpuria-inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      coordinateSource: null,
      location: {
        id: 'loc-new-town',
        name: 'New Town',
        slug: 'new-town',
        type: 'AREA',
        latitude: 22.5958,
        longitude: 88.4797,
      },
    });
    assert.equal(legacyAudit.classification, 'UNVERIFIED_COORDINATES');
    assert.equal(legacyAudit.hasCredibleProvenance, false);
    assert.equal(legacyAudit.remediationStatus, 'NEEDS_REVIEW');
    assert.ok(legacyAudit.warnings.some((w) => w.code === 'MISSING_VERIFICATION_SOURCE'));

    // With credible provenance and pin within 3.5km of locality centroid, distinct site pin is READY
    const attestedAudit = evaluateProjectCoordinateQuality({
      projectId: 'proj-attested',
      projectName: 'Attested Site Pin',
      projectSlug: 'attested-site-pin',
      projectLatitude: 22.5892,
      projectLongitude: 88.4914,
      address: 'Action Area II, New Town, Kolkata',
      coordinateSource: 'RERA_SITE_RECORD',
      location: {
        id: 'loc-new-town',
        name: 'New Town',
        slug: 'new-town',
        type: 'AREA',
        latitude: 22.5958,
        longitude: 88.4797,
      },
    });
    assert.equal(attestedAudit.classification, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(attestedAudit.hasCredibleProvenance, true);
    assert.equal(attestedAudit.remediationStatus, 'READY');
  });

  await test('1.2 Runtime resolver enforces centroid-copy protection (Vinayak Amara) and rejects LEGACY_UNVERIFIED', () => {
    // Vinayak Amara scenario: project coords match parent locality centroid (<=25m)
    const vinayakResolved = resolveProjectCoordinates(
      {
        projectLatitude: 22.584,
        projectLongitude: 88.486,
      },
      {
        latitude: 22.584,
        longitude: 88.486,
      }
    );
    assert.equal(vinayakResolved.locationStatus, 'APPROXIMATE_LOCATION');
    assert.equal(vinayakResolved.source, 'LOCATION');
    assert.equal(vinayakResolved.isProjectOverride, false);
    assert.equal(vinayakResolved.hasVerifiedProjectCoordinates, false);
    assert.equal(vinayakResolved.isApproximateLocation, true);
    assert.equal(vinayakResolved.isExactCentroidCopy, true);

    const vinayakVm = buildProjectLocationViewModel(
      {
        id: 'loc-aa2',
        name: 'Action Area II',
        slug: 'action-area-ii',
        type: 'NEIGHBOURHOOD',
        latitude: 22.584,
        longitude: 88.486,
      },
      null,
      {
        projectLatitude: 22.584,
        projectLongitude: 88.486,
      }
    );
    assert.equal(vinayakVm.locationStatus, 'APPROXIMATE_LOCATION');
    assert.equal(vinayakVm.coordinateSource, 'LOCATION');
    assert.equal(vinayakVm.hasVerifiedProjectCoordinates, false);

    // Explicit LEGACY_UNVERIFIED provenance classifies runtime resolution as UNVERIFIED_COORDINATES (never promoted)
    const legacyRuntime = resolveProjectCoordinates(
      {
        projectLatitude: 22.630858,
        projectLongitude: 88.453511,
        coordinateSource: 'LEGACY_UNVERIFIED',
      },
      {
        latitude: 22.5958,
        longitude: 88.4797,
      }
    );
    assert.equal(legacyRuntime.locationStatus, 'UNVERIFIED_COORDINATES');
    assert.equal(legacyRuntime.hasVerifiedProjectCoordinates, false);
  });

  await test('1.3 Handles missing project coordinates + locality centroid fallback AND missing all coordinates', async () => {
    const mockRepo = new PlaceRepositoryMemory([
      makePlace({ id: 'p-1', name: 'Test Metro', category: 'METRO', locality: 'Tollygunge', latitude: 22.4992, longitude: 88.3455 }),
    ]);
    let upstreamCalls = 0;
    const adapter = new OpenRouteServiceAdapter({
      apiKey: 'test-key-never-called',
      fetchFn: async () => {
        upstreamCalls += 1;
        return new Response('{}', { status: 200 });
      },
    });
    const routingSvc = new RoadRoutingService({ adapter });
    const nearbySvc = new NearbyPlaceService(mockRepo, routingSvc);

    // Approximate location (missing project coords, has locality centroid)
    const approxResult = await nearbySvc.getProjectNearbyConnectivity({
      projectId: 'proj-approx',
      projectSlug: 'merlin-element',
      projectName: 'Merlin Elements',
      projectLatitude: null,
      projectLongitude: null,
      location: { id: 'loc-tolly', name: 'Tollygunge', slug: 'tollygunge', latitude: 22.499, longitude: 88.345 },
    });
    assert.equal(approxResult.originStatus, 'APPROXIMATE_LOCATION');
    assert.equal(approxResult.hasVerifiedProjectCoordinates, false);
    assert.equal(approxResult.places.length, 0);
    assert.equal(upstreamCalls, 0);

    // Missing all coordinates
    const pendingResult = await nearbySvc.getProjectNearbyConnectivity({
      projectId: 'proj-pending',
      projectSlug: 'missing-all',
      projectName: 'Unmapped Site',
      projectLatitude: null,
      projectLongitude: null,
      location: { id: 'loc-none', name: 'Sodepur', slug: 'sodepur', latitude: null, longitude: null },
    });
    assert.equal(pendingResult.originStatus, 'LOCATION_UNAVAILABLE');
    assert.equal(pendingResult.coordinateSource, 'NONE');
    assert.equal(pendingResult.places.length, 0);
    assert.equal(upstreamCalls, 0);

    // Tier 2 route geometry also rejects approximate & missing origins with null external URL
    const routeApprox = await routingSvc.getProjectRouteGeometry(
      {
        projectId: 'proj-approx',
        projectLatitude: 22.499,
        projectLongitude: 88.345,
        location: { name: 'Tollygunge', latitude: 22.499, longitude: 88.345 },
      },
      { destinationId: 'p-1', latitude: 22.4992, longitude: 88.3455 }
    );
    assert.equal(routeApprox.isRoadRouteAvailable, false);
    assert.equal(routeApprox.routeStatus, 'ORIGIN_APPROXIMATE_NOT_ELIGIBLE');
    assert.equal(routeApprox.geometry, null);
    assert.equal(routeApprox.externalDirectionsUrl, null);
  });

  // ---------------------------------------------------------------------------
  // 2. Matrix Cache-Hit / Cache-Miss Index Mapping & Reordering Integrity
  // ---------------------------------------------------------------------------
  console.log('\nSuite 2 — Matrix Partial Cache-Hit / Miss Index Mapping & Result Reordering');

  await test('2.1 Matrix API preserves exact ID-to-metric bindings across mixed cache HIT + cache MISS + UNROUTABLE entries', async () => {
    const destMetro = makePlace({
      id: 'poi-metro-1',
      name: 'Sector V Metro',
      category: 'METRO',
      locality: 'New Town',
      latitude: 22.576,
      longitude: 88.4328,
    });
    const destSchool = makePlace({
      id: 'poi-edu-school',
      name: 'The Newtown School',
      category: 'EDUCATION',
      locality: 'Action Area I',
      latitude: 22.57091,
      longitude: 88.46877,
    });
    const destHospital = makePlace({
      id: 'poi-health-1',
      name: 'Tata Medical Center',
      category: 'HEALTHCARE',
      locality: 'Action Area II',
      latitude: 22.5761,
      longitude: 88.4731,
    });
    const destAirport = makePlace({
      id: 'poi-airport-ccu',
      name: 'CCU Airport',
      category: 'AIRPORT',
      locality: 'Dum Dum',
      latitude: 22.6547,
      longitude: 88.4467,
    });

    const origin = {
      projectId: 'proj-inspire',
      projectSlug: 'salarpuria-inspire',
      projectName: 'Salarpuria Inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      latitude: 22.630858,
      longitude: 88.453511,
      locationStatus: 'VERIFIED_PROJECT_LOCATION' as const,
      coordinateSource: 'PROJECT' as const,
      hasVerifiedProjectCoordinates: true,
      location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
    };

    const matrixBatchesSeen: number[][] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.endsWith('/directions/driving-car')) {
        // Warm cache for destAirport ONLY
        return new Response(
          JSON.stringify({ routes: [{ summary: { distance: 5900, duration: 540 } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/matrix/driving-car')) {
        const destCount = (body.locations?.length ?? 1) - 1;
        matrixBatchesSeen.push([destCount]);
        // Only the 3 cache-missed items should be sent, in exact miss order:
        // [0]=destSchool (fast road route: 7.1 km, 9 min), [1]=destHospital (null/UNROUTABLE), [2]=destMetro (11.8 km, 19 min)
        assert.equal(destCount, 3, 'Cached destination must NOT be re-queried in Matrix batch');
        return new Response(
          JSON.stringify({
            distances: [[7100, null, 11800]],
            durations: [[540, null, 1140]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const adapter = new OpenRouteServiceAdapter({
      apiKey: 'test-matrix-partial',
      baseUrl: 'https://api.heigit.org',
      fetchFn: mockFetch,
    });
    const routingSvc = new RoadRoutingService({ adapter, requestedCacheTtlSeconds: 3600 });

    // Pre-populate cache specifically for destAirport ONLY
    const warmAirport = await routingSvc.getProjectRoadRoute(origin, {
      destinationId: destAirport.id,
      name: destAirport.name,
      latitude: destAirport.latitude,
      longitude: destAirport.longitude,
    });
    assert.equal(warmAirport.cache.status, 'MISS');
    assert.equal(warmAirport.routeDistanceKm, 5.9);

    // Call getProjectRoadRoutesMatrix with interleaved [School (miss), Airport (HIT), Hospital (miss->null), Metro (miss)]
    const matrixResults = await routingSvc.getProjectRoadRoutesMatrix(origin, [
      { destinationId: destSchool.id, name: destSchool.name, latitude: destSchool.latitude, longitude: destSchool.longitude },
      { destinationId: destAirport.id, name: destAirport.name, latitude: destAirport.latitude, longitude: destAirport.longitude },
      { destinationId: destHospital.id, name: destHospital.name, latitude: destHospital.latitude, longitude: destHospital.longitude },
      { destinationId: destMetro.id, name: destMetro.name, latitude: destMetro.latitude, longitude: destMetro.longitude },
    ]);

    assert.equal(matrixBatchesSeen.length, 1);
    assert.equal(matrixResults.length, 4);

    // Verify exact index alignment — zero cross-destination bleed
    assert.equal(matrixResults[0].cache.status, 'MISS');
    assert.equal(matrixResults[0].routeDistanceKm, 7.1);
    assert.equal(matrixResults[0].formattedDuration, '9 mins');

    assert.equal(matrixResults[1].cache.status, 'HIT');
    assert.equal(matrixResults[1].routeDistanceKm, 5.9);
    assert.equal(matrixResults[1].formattedDuration, '9 mins');

    assert.equal(matrixResults[2].isRoadRouteAvailable, false);
    assert.equal(matrixResults[2].routeStatus, 'UNROUTABLE');
    assert.equal(matrixResults[2].routeDistanceKm, null);

    assert.equal(matrixResults[3].cache.status, 'MISS');
    assert.equal(matrixResults[3].routeDistanceKm, 11.8);
    assert.equal(matrixResults[3].formattedDuration, '19 mins');
  });

  await test('2.2 Multi-category NearbyPlaceService + rerankPlacesAfterRouting preserves strict id <-> coord <-> distance <-> URL bindings across projects', async () => {
    const poiAlpha = makePlace({
      id: 'poi-alpha-edu',
      name: 'The Newtown School',
      category: 'EDUCATION',
      locality: 'Action Area I',
      latitude: 22.57091,
      longitude: 88.46877,
    });
    const poiBeta = makePlace({
      id: 'poi-beta-retail',
      name: 'Axis Mall New Town',
      category: 'RETAIL',
      locality: 'Action Area I',
      latitude: 22.5792,
      longitude: 88.4598,
    });
    const poiGamma = makePlace({
      id: 'poi-gamma-comm',
      name: 'Ecospace Business Park',
      category: 'COMMERCIAL',
      locality: 'Action Area II',
      latitude: 22.5843,
      longitude: 88.4895,
    });
    const poiDelta = makePlace({
      id: 'poi-delta-health',
      name: 'Tata Medical Center',
      category: 'HEALTHCARE',
      locality: 'Action Area II',
      latitude: 22.5761,
      longitude: 88.4731,
    });

    const repo = new PlaceRepositoryMemory([poiAlpha, poiBeta, poiGamma, poiDelta]);

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/matrix/driving-car')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const locations: [number, number][] = body.locations || [];
        // Destination order sent to ORS matches `locations.slice(1)` ([lng, lat]).
        // Assign distinct deterministic road metrics keyed by each destination's exact coords!
        const distances: number[] = [];
        const durations: number[] = [];
        for (const [lng, lat] of locations.slice(1)) {
          if (Math.abs(lat - poiAlpha.latitude) < 0.0005) {
            // Longest drive time -> should sort 4th (road >= geodesic ~6.8 km)
            distances.push(11600);
            durations.push(960); // 16 mins
          } else if (Math.abs(lat - poiBeta.latitude) < 0.0005) {
            // Shortest drive time -> rerank promotes to #1! (road >= geodesic ~5.8 km)
            distances.push(7200);
            durations.push(360); // 6 mins
          } else if (Math.abs(lat - poiGamma.latitude) < 0.0005) {
            // 2nd fastest (road >= geodesic ~6.4 km)
            distances.push(8300);
            durations.push(540); // 9 mins
          } else {
            // poiDelta: 3rd fastest (road >= geodesic ~6.4 km)
            distances.push(9800);
            durations.push(720); // 12 mins
          }
        }
        return new Response(
          JSON.stringify({ distances: [distances], durations: [durations] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const adapter = new OpenRouteServiceAdapter({
      apiKey: 'test-rerank',
      baseUrl: 'https://api.heigit.org',
      fetchFn: mockFetch,
    });
    const routingSvc = new RoadRoutingService({ adapter, requestedCacheTtlSeconds: 3600 });
    const nearbySvc = new NearbyPlaceService(repo, routingSvc);

    const projectA = {
      projectId: 'proj-inspire',
      projectSlug: 'salarpuria-inspire',
      projectName: 'Salarpuria Inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      coordinateSource: 'RERA_SITE_RECORD',
      location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
    };
    const projectB = {
      projectId: 'proj-rise',
      projectSlug: 'merlin-rise',
      projectName: 'Merlin Rise',
      projectLatitude: 22.625274,
      projectLongitude: 88.51089,
      coordinateSource: 'RERA_SITE_RECORD',
      location: { id: 'loc-raj', name: 'Rajarhat', slug: 'rajarhat', latitude: 22.61, longitude: 88.45 },
    };

    const resA = await nearbySvc.getProjectNearbyConnectivity(projectA, { useMatrixApi: true, limit: 10 });
    assert.equal(resA.places.length, 4);
    // Reranked fastest-first: poiBeta (6 mins) -> poiGamma (9 mins) -> poiDelta (12 mins) -> poiAlpha (16 mins)
    assert.deepEqual(
      resA.places.map((p) => p.id),
      ['poi-beta-retail', 'poi-gamma-comm', 'poi-delta-health', 'poi-alpha-edu']
    );

    const expectedById: Record<string, { lat: number; lng: number; dist: number; dur: string }> = {
      'poi-alpha-edu': { lat: poiAlpha.latitude, lng: poiAlpha.longitude, dist: 11.6, dur: '16 mins' },
      'poi-beta-retail': { lat: poiBeta.latitude, lng: poiBeta.longitude, dist: 7.2, dur: '6 mins' },
      'poi-gamma-comm': { lat: poiGamma.latitude, lng: poiGamma.longitude, dist: 8.3, dur: '9 mins' },
      'poi-delta-health': { lat: poiDelta.latitude, lng: poiDelta.longitude, dist: 9.8, dur: '12 mins' },
    };

    for (const card of resA.places) {
      const exp = expectedById[card.id];
      assert.equal(card.latitude, exp.lat, `Latitude mismatch on ${card.id}`);
      assert.equal(card.longitude, exp.lng, `Longitude mismatch on ${card.id}`);
      assert.equal(card.routeDistanceKm, exp.dist, `Route distance mismatch on ${card.id}`);
      assert.equal(card.formattedDuration, exp.dur, `Duration mismatch on ${card.id}`);
    }

    // Verify independent cache keying per project (Project B does not reuse Project A cache)
    const resB = await nearbySvc.getProjectNearbyConnectivity(projectB, { useMatrixApi: true, limit: 10 });
    assert.equal(resB.places.length, 4);
    assert.notEqual(
      resA.places.find((p) => p.id === 'poi-alpha-edu')?.geodesicDistanceKm,
      resB.places.find((p) => p.id === 'poi-alpha-edu')?.geodesicDistanceKm,
      'Project A and Project B must have distinct geodesic distances'
    );

    // Explicit rerankPlacesAfterRouting helper also preserves identity with mixed geodesic items
    const mixedInput: NearbyPlaceDto[] = [
      { ...resA.places[3], estimatedDurationMinutes: 16 },
      {
        ...resA.places[0],
        id: 'poi-geodesic-only',
        isRoadRouteAvailable: false,
        distanceMetric: 'GEODESIC_STRAIGHT_LINE',
        estimatedDurationMinutes: null,
        routeDistanceKm: null,
        formattedRouteDistance: null,
        distanceKm: 1.2,
        formattedDistance: '1.2 km',
      },
      { ...resA.places[0], estimatedDurationMinutes: 6 },
    ];
    const reranked = rerankPlacesAfterRouting(mixedInput);
    assert.deepEqual(reranked.map((p) => p.id), ['poi-beta-retail', 'poi-alpha-edu', 'poi-geodesic-only']);
  });

  // ---------------------------------------------------------------------------
  // 3. Tier 2 Route Geometry Cache, Coordinate Invalidation & UI URL Consistency
  // ---------------------------------------------------------------------------
  console.log('\nSuite 3 — Tier 2 Geometry Cache, Coordinate Invalidation & Rendered Card/Map URL Parity');

  await test('3.1 Cached/uncached Tier 2 route geometry invalidates on destination coordinate change & matches card/map URLs', async () => {
    let geometryCalls = 0;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/geojson')) {
        geometryCalls += 1;
        const body = JSON.parse(String(init?.body || '{}'));
        const [origLngLat, destLngLat] = body.coordinates as [[number, number], [number, number]];
        return new Response(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: [origLngLat, destLngLat],
                },
                properties: {
                  summary: { distance: 9600, duration: 720 },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const adapter = new OpenRouteServiceAdapter({
      apiKey: 'test-geom',
      baseUrl: 'https://api.heigit.org',
      fetchFn: mockFetch,
    });
    const routingSvc = new RoadRoutingService({ adapter, requestedCacheTtlSeconds: 3600 });

    const origin = {
      projectId: 'proj-inspire',
      projectSlug: 'salarpuria-inspire',
      projectLatitude: 22.630858,
      projectLongitude: 88.453511,
      coordinateSource: 'RERA_SITE_RECORD',
    };
    const destOld = {
      destinationId: 'poi-newtown-school',
      name: 'The Newtown School',
      latitude: 22.5815,
      longitude: 88.4655,
    };

    // Uncached -> MISS
    const g1 = await routingSvc.getProjectRouteGeometry(origin, destOld);
    assert.equal(g1.cache.status, 'MISS');
    assert.equal(geometryCalls, 1);
    assert.deepEqual(g1.geometry?.coordinates[1], [88.4655, 22.5815]);

    // Cached -> HIT (0 network calls)
    const g2 = await routingSvc.getProjectRouteGeometry(origin, destOld);
    assert.equal(g2.cache.status, 'HIT');
    assert.equal(geometryCalls, 1);

    // Coordinate change for SAME place ID MUST invalidate cache key automatically & update directions URL!
    const destCorrected = {
      destinationId: 'poi-newtown-school',
      name: 'The Newtown School',
      latitude: 22.57091,
      longitude: 88.46877,
    };
    const oldKey = buildRouteGeometryCacheKey({
      provider: 'OPENROUTESERVICE',
      originId: 'proj-inspire',
      destinationId: destOld.destinationId,
      origin: { latitude: origin.projectLatitude, longitude: origin.projectLongitude },
      destination: { latitude: destOld.latitude, longitude: destOld.longitude },
    });
    const newKey = buildRouteGeometryCacheKey({
      provider: 'OPENROUTESERVICE',
      originId: 'proj-inspire',
      destinationId: destCorrected.destinationId,
      origin: { latitude: origin.projectLatitude, longitude: origin.projectLongitude },
      destination: { latitude: destCorrected.latitude, longitude: destCorrected.longitude },
    });
    assert.notEqual(oldKey, newKey, 'Coordinate updates must generate a fresh geometry cache key');

    const g3 = await routingSvc.getProjectRouteGeometry(origin, destCorrected);
    assert.equal(g3.cache.status, 'MISS');
    assert.equal(geometryCalls, 2);
    assert.deepEqual(g3.geometry?.coordinates[1], [88.46877, 22.57091]);

    // Render ProjectNearbyPlaces card + ProjectLocationMap active route bar & verify Google Maps URL parity
    const expectedUrl = buildExternalDirectionsUrl(
      { latitude: origin.projectLatitude, longitude: origin.projectLongitude },
      { latitude: destCorrected.latitude, longitude: destCorrected.longitude }
    );
    assert.ok(expectedUrl);
    assert.equal(g3.externalDirectionsUrl, expectedUrl);

    const parsedRouteUrl = parseGoogleMapsDirUrl(expectedUrl!);
    assert.equal(parsedRouteUrl.origin, '22.630858,88.453511');
    assert.equal(parsedRouteUrl.destination, '22.570910,88.468770');
    assert.equal(parsedRouteUrl.travelmode, 'driving');

    const cardDto: NearbyPlaceDto = {
      id: destCorrected.destinationId,
      name: destCorrected.name,
      category: 'EDUCATION',
      categoryDisplay: 'Schools & Universities',
      latitude: destCorrected.latitude,
      longitude: destCorrected.longitude,
      locality: 'Action Area I',
      city: 'Kolkata',
      isVerified: true,
      distanceKm: g3.routeDistanceKm!,
      formattedDistance: g3.formattedRouteDistance!,
      distanceMetric: 'ROAD_ROUTE',
      routeStatus: 'ROUTE_AVAILABLE',
      isRoadRouteAvailable: true,
      routeDistanceKm: g3.routeDistanceKm,
      formattedRouteDistance: g3.formattedRouteDistance,
      estimatedDurationMinutes: g3.estimatedDurationMinutes,
      estimatedDurationSeconds: g3.estimatedDurationSeconds,
      formattedDuration: g3.formattedDuration,
      geodesicDistanceKm: g3.geodesicDistanceKm,
      formattedGeodesicDistance: g3.formattedGeodesicDistance,
      routingProvider: 'OPENROUTESERVICE',
      attribution: g3.attribution,
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(ProjectNearbyPlaces, {
        places: [cardDto],
        hasCoordinates: true,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        projectName: 'Salarpuria Inspire',
        originCoordinates: { latitude: origin.projectLatitude, longitude: origin.projectLongitude },
        onViewRoute: () => {},
      })
    );

    const hrefMatch = cardHtml.match(/href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]+)"/);
    assert.ok(hrefMatch, 'Rendered card must contain Google Maps directions anchor');
    const cardDirUrl = decodeHtmlAttr(hrefMatch[1]);
    assert.equal(cardDirUrl, expectedUrl, 'Card external link must identically match Route API externalDirectionsUrl');

    const mapHtml = renderToStaticMarkup(
      React.createElement(ProjectLocationMap, {
        coordinates: { latitude: origin.projectLatitude, longitude: origin.projectLongitude },
        projectName: 'Salarpuria Inspire',
        locationName: 'New Town',
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        activeRouteSummary: {
          placeId: destCorrected.destinationId,
          destinationName: destCorrected.name,
          distanceLabel: g3.formattedRouteDistance,
          durationLabel: g3.formattedDuration,
          externalDirectionsUrl: g3.externalDirectionsUrl,
          isRoadGeometry: true,
        },
      })
    );

    const mapHrefMatch = mapHtml.match(/href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]+)"/);
    assert.ok(mapHrefMatch, 'Active route bar must contain Directions anchor');
    assert.equal(decodeHtmlAttr(mapHrefMatch[1]), expectedUrl, 'Active route bar Directions link must identically match card and API URL');
  });

  await test('3.2 External Google Maps URL builder rejects invalid, partial, or (0,0) coordinates', () => {
    assert.equal(buildExternalDirectionsUrl(null, { latitude: 22.57, longitude: 88.46 }), null);
    assert.equal(buildExternalDirectionsUrl({ latitude: 22.57, longitude: 88.46 }, null), null);
    assert.equal(buildExternalDirectionsUrl({ latitude: 0, longitude: 0 }, { latitude: 22.57, longitude: 88.46 }), null);
    assert.equal(buildExternalDirectionsUrl({ latitude: 95, longitude: 88.46 }, { latitude: 22.57, longitude: 88.46 }), null);

    // Cache key also canonicalizes to 6 decimal places
    const k1 = buildRouteCacheKey({
      provider: 'OPENROUTESERVICE',
      origin: { latitude: 22.6308581, longitude: 88.4535111 },
      destination: { latitude: 22.5709101, longitude: 88.4687701 },
    });
    assert.ok(k1.includes('22.630858,88.453511->22.570910,88.468770'));
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
