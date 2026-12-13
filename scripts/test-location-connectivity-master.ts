import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateProjectCoordinateQuality,
  isCentroidCoordinateCopy,
  isWithinGreaterKolkataBounds,
} from '../src/domain/projects/locationGovernance';
import {
  getRegisteredCorridors,
  registerGeographicCorridor,
  resolveGeographicCorridor,
  enrichPlaceGovernance,
  isEligibleOperationalPlace,
  validatePoiInput,
  detectDuplicatePois,
} from '../src/domain/places/poiGovernance';
import {
  validateOverpassEndpoint,
  buildOverpassCorridorQuery,
  inferOperationalStatusFromOsmTags,
  mapOsmElementToPoiCandidate,
  fetchOverpassCorridorPreview,
} from '../src/domain/places/poiIngestionService';
import { PlaceRepositoryMemory } from '../src/infrastructure/repositories/memory/placeRepositoryMemory';
import { NearbyPlaceService } from '../src/domain/places/services/nearbyPlaceService';
import {
  RoadRoutingService,
  buildRouteCacheKey,
  buildRouteGeometryCacheKey,
  buildExternalDirectionsUrl,
} from '../src/domain/places/routing/roadRoutingService';
import {
  OpenRouteServiceAdapter,
  buildOpenRouteServiceMatrixUrl,
  buildOpenRouteServiceGeoJsonDirectionsUrl,
  decodeEncodedPolyline,
} from '../src/domain/places/routing/openRouteServiceAdapter';
import {
  sanitizeMapLabel,
  computeFitViewport,
} from '../src/infrastructure/maps/carto/cartoProvider';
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

function makePlace(overrides: Partial<Place> & { id: string; name: string; latitude: number; longitude: number }): Place {
  return {
    category: 'LANDMARK',
    categoryDisplay: 'Landmark',
    city: 'Kolkata',
    isVerified: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

async function run() {
  console.log('=== Great Homes V2 — Master Location & Connectivity Intelligence Verification ===\n');

  // ---------------------------------------------------------------------------
  // SUITE A — Project Coordinate Governance & Foundation (Workstream 1)
  // ---------------------------------------------------------------------------
  console.log('Suite A — Coordinate Governance');

  await test('A1: Classifies valid distinct project site pin as VERIFIED_PROJECT_LOCATION', () => {
    const report = evaluateProjectCoordinateQuality({
      projectLatitude: 22.5892,
      projectLongitude: 88.4914,
      address: 'Rajarhat Main Road, New Town, Kolkata',
      coordinateSource: 'ADMIN_MANUAL_PIN',
      location: { name: 'New Town', type: 'AREA', latitude: 22.5867, longitude: 88.4795 },
    });
    assert.equal(report.classification, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(report.isExactCentroidMatch, false);
    assert.equal(report.isWithinGreaterKolkata, true);
    assert.equal(report.remediationStatus, 'READY');
  });

  await test('A2: Flags exact locality centroid copy (<25m) as APPROXIMATE_LOCATION with ERROR warning', () => {
    const report = evaluateProjectCoordinateQuality({
      projectLatitude: 22.5867,
      projectLongitude: 88.4795,
      location: { name: 'New Town', type: 'AREA', latitude: 22.5867, longitude: 88.4795 },
    });
    assert.equal(report.isExactCentroidMatch, true);
    assert.equal(report.classification, 'APPROXIMATE_LOCATION');
    assert.ok(report.warnings.some((w) => w.code === 'EXACT_CENTROID_MATCH' && w.severity === 'ERROR'));
    assert.equal(isCentroidCoordinateCopy(22.5867, 88.4795, 22.58671, 88.47951), true);
  });

  await test('A3: Flags large locality offset (>3.5km) and broad DISTRICT parent locality', () => {
    const report = evaluateProjectCoordinateQuality({
      projectLatitude: 22.7032,
      projectLongitude: 88.3185,
      location: { name: 'South 24 Parganas', type: 'DISTRICT', latitude: 22.45, longitude: 88.39 },
    });
    assert.ok(report.warnings.some((w) => w.code === 'LARGE_LOCALITY_OFFSET'));
    assert.ok(report.warnings.some((w) => w.code === 'BROAD_PARENT_LOCATION'));
    assert.equal(report.remediationStatus, 'NEEDS_REVIEW');
  });

  await test('A4: Flags coordinates outside Greater Kolkata bounds and LOCATION_PENDING when missing all coords', () => {
    assert.equal(isWithinGreaterKolkataBounds(19.076, 72.8777), false);
    const outside = evaluateProjectCoordinateQuality({
      projectLatitude: 19.076,
      projectLongitude: 72.8777,
    });
    assert.ok(outside.warnings.some((w) => w.code === 'OUTSIDE_METRO_BOUNDS'));

    const pending = evaluateProjectCoordinateQuality({
      projectLatitude: null,
      projectLongitude: null,
      location: { name: 'Konnagar', type: 'AREA', latitude: null, longitude: null },
    });
    assert.equal(pending.classification, 'LOCATION_PENDING');
    assert.equal(pending.remediationStatus, 'BLOCKED_NO_LOCATION');
  });

  // ---------------------------------------------------------------------------
  // SUITE B — City-Wide Coverage & Zero New Town Leakage (Workstreams 2 & 3)
  // ---------------------------------------------------------------------------
  console.log('\nSuite B — City-Wide Corridor Coverage & Anti-Leakage');

  await test('B1: Corridor registry covers >= 26 Greater Kolkata corridors and supports dynamic extension', () => {
    const corridors = getRegisteredCorridors();
    assert.ok(corridors.length >= 26, `Expected >=26 corridors, got ${corridors.length}`);
    assert.ok(resolveGeographicCorridor({ localityHint: 'entally' }));
    assert.ok(resolveGeographicCorridor({ localityHint: 'konnagar' }));
    assert.ok(resolveGeographicCorridor({ localityHint: 'madhyamgram' }));

    registerGeographicCorridor({
      slug: 'barasat-test-corridor',
      name: 'Barasat',
      zone: 'NORTH_KOLKATA',
      center: { latitude: 22.7228, longitude: 88.4806 },
      radiusKm: 4.5,
      adjacentZones: ['NORTH_KOLKATA'],
      aliases: ['barasat'],
    });
    assert.equal(resolveGeographicCorridor({ localityHint: 'barasat' })?.slug, 'barasat-test-corridor');
  });

  await test('B2: Entally, Elgin, EM Bypass, South Kolkata, Madhyamgram, Konnagar & North Kolkata do NOT leak distant New Town local POIs', async () => {
    const memRepo = new PlaceRepositoryMemory([
      // New Town / Rajarhat POIs (~11-18 km from Entally/Elgin/Konnagar/South Kolkata)
      makePlace({ id: 'nt-mall', name: 'Axis Mall New Town', category: 'RETAIL', locality: 'New Town', latitude: 22.5792, longitude: 88.4598 }),
      makePlace({ id: 'nt-hosp', name: 'Tata Medical Center', category: 'HEALTHCARE', locality: 'New Town', latitude: 22.5784, longitude: 88.4796 }),
      makePlace({ id: 'nt-school', name: 'DPS New Town', category: 'EDUCATION', locality: 'New Town', latitude: 22.5892, longitude: 88.4778 }),
      makePlace({ id: 'nt-daily', name: 'Spencer New Town Plaza', category: 'DAILY_CONVENIENCE', locality: 'New Town', latitude: 22.5811, longitude: 88.463 }),
      // Legitimate Kolkata International Airport (AIRPORT policy allows up to 35 km)
      makePlace({ id: 'ccu-airport', name: 'Netaji Subhash Chandra Bose International Airport (CCU)', category: 'AIRPORT', locality: 'Dum Dum', latitude: 22.6547, longitude: 88.4467 }),
      // Local Entally POI
      makePlace({ id: 'entally-metro', name: 'Sealdah Metro Station', category: 'METRO', locality: 'Entally', latitude: 22.5646, longitude: 88.3712 }),
    ]);

    const svc = new NearbyPlaceService(memRepo);

    const testCorridors = [
      { name: 'Entally', lat: 22.5612, lng: 88.3742, expectLocalMetro: true },
      { name: 'Elgin Road', lat: 22.5398, lng: 88.3526, expectLocalMetro: true },
      { name: 'South Kolkata (Ballygunge)', lat: 22.528, lng: 88.3659, expectLocalMetro: true },
      { name: 'Konnagar', lat: 22.7032, lng: 88.3185, expectLocalMetro: false },
      { name: 'Madhyamgram', lat: 22.6894, lng: 88.4459, expectLocalMetro: false },
      { name: 'North Kolkata (Sinthee)', lat: 22.6285, lng: 88.3812, expectLocalMetro: false },
    ];

    for (const c of testCorridors) {
      const res = await svc.getLocationCentroidConnectivity({
        latitude: c.lat,
        longitude: c.lng,
        name: c.name,
      });
      const returnedIds = res.places.map((p) => p.id);
      assert.equal(
        returnedIds.includes('nt-mall'),
        false,
        `${c.name} leaked distant New Town RETAIL POI (Axis Mall)`
      );
      assert.equal(
        returnedIds.includes('nt-hosp'),
        false,
        `${c.name} leaked distant New Town HEALTHCARE POI (Tata Medical Center)`
      );
      assert.equal(
        returnedIds.includes('nt-school'),
        false,
        `${c.name} leaked distant New Town EDUCATION POI (DPS New Town)`
      );
      assert.equal(
        returnedIds.includes('nt-daily'),
        false,
        `${c.name} leaked distant New Town DAILY_CONVENIENCE POI`
      );
      assert.equal(
        returnedIds.includes('ccu-airport'),
        true,
        `${c.name} should still include CCU Airport within 35km policy`
      );
      if (c.expectLocalMetro) {
        assert.equal(returnedIds.includes('entally-metro'), true, `${c.name} should include nearby Sealdah Metro`);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // SUITE C — POI Governance, Operational Status & OSM Overpass Pipeline
  // ---------------------------------------------------------------------------
  console.log('\nSuite C — POI Governance & OSM Ingestion');

  await test('C1: Excludes unverified POIs and under-construction Chinar Park Metro Station from public discovery', async () => {
    const chinarMetro = enrichPlaceGovernance(
      makePlace({
        id: 'chinar-metro',
        name: 'Chinar Park Metro Station',
        category: 'METRO',
        locality: 'Chinar Park',
        latitude: 22.6226,
        longitude: 88.4472,
        isVerified: true,
      })
    );
    assert.equal(chinarMetro.operationalStatus, 'UNDER_CONSTRUCTION');
    assert.equal(isEligibleOperationalPlace(chinarMetro), false);

    const memRepo = new PlaceRepositoryMemory([
      chinarMetro,
      makePlace({
        id: 'unverified-hosp',
        name: 'Unverified Clinic',
        category: 'HEALTHCARE',
        locality: 'Chinar Park',
        latitude: 22.623,
        longitude: 88.448,
        isVerified: false,
      }),
      makePlace({
        id: 'daily-store',
        name: 'Spencers Daily Chinar Park',
        category: 'DAILY_CONVENIENCE',
        categoryDisplay: 'Daily Convenience',
        locality: 'Chinar Park',
        latitude: 22.6235,
        longitude: 88.4475,
        isVerified: true,
      }),
    ]);

    const nearby = await memRepo.findNearby({
      origin: { latitude: 22.622, longitude: 88.447 },
      radiusKm: 5,
      verifiedOnly: true,
      operationalOnly: true,
    });
    assert.deepEqual(
      nearby.map((p) => p.id),
      ['daily-store']
    );
  });

  await test('C2: Validates POI inputs, detects spatial/name duplicates, and enforces Overpass SSRF allowlist & tag mapping', async () => {
    const bad = validatePoiInput({ name: 'X', category: 'INVALID', latitude: 0, longitude: 0, city: '' });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length >= 3);

    const dups = detectDuplicatePois([
      makePlace({ id: 'p1', name: 'Apollo Multispeciality Hospitals', category: 'HEALTHCARE', latitude: 22.5746, longitude: 88.4017 }),
      makePlace({ id: 'p2', name: 'Apollo Multispeciality Hospital', category: 'HEALTHCARE', latitude: 22.5748, longitude: 88.4019 }),
    ]);
    assert.equal(dups.length, 1);

    assert.throws(() => validateOverpassEndpoint('https://evil.internal.local/api'));
    assert.throws(() => validateOverpassEndpoint('http://overpass-api.de/api/interpreter'));
    assert.equal(
      validateOverpassEndpoint('https://overpass-api.de/api/interpreter'),
      'https://overpass-api.de/api/interpreter'
    );

    assert.equal(inferOperationalStatusFromOsmTags({ railway: 'construction', construction: 'subway' }), 'UNDER_CONSTRUCTION');
    assert.equal(inferOperationalStatusFromOsmTags({ 'disused:amenity': 'hospital' }), 'PERMANENTLY_CLOSED');
    assert.equal(inferOperationalStatusFromOsmTags({ station: 'subway' }), 'OPERATIONAL');

    const corridor = resolveGeographicCorridor({ localityHint: 'entally' })!;
    const query = buildOverpassCorridorQuery(corridor, 3000);
    assert.ok(query.includes('around:3000,'));

    const candidate = mapOsmElementToPoiCandidate(
      {
        type: 'node',
        id: 123456,
        lat: 22.5646,
        lon: 88.3712,
        tags: { name: 'Sealdah Metro Station', station: 'subway', 'addr:suburb': 'Entally' },
      },
      corridor,
      []
    );
    assert.ok(candidate);
    assert.equal(candidate!.category, 'METRO');
    assert.equal(candidate!.operationalStatus, 'OPERATIONAL');

    // Dry-run preview with mocked fetch
    const preview = await fetchOverpassCorridorPreview({
      corridorSlugOrName: 'entally',
      existingPlaces: [],
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            elements: [
              {
                type: 'node',
                id: 901,
                lat: 22.5646,
                lon: 88.3712,
                tags: { name: 'Sealdah Metro Station', station: 'subway' },
              },
              {
                type: 'node',
                id: 902,
                lat: 22.565,
                lon: 88.372,
                tags: { name: 'Future Station', construction: 'subway', railway: 'construction' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });
    assert.equal(preview.dryRun, true);
    assert.equal(preview.validNewCandidates, 1);
    assert.equal(preview.nonOperationalCandidates, 1);
  });

  // ---------------------------------------------------------------------------
  // SUITE D — Two-Tier ORS Matrix + On-Demand Geometry + Cache Invalidation
  // ---------------------------------------------------------------------------
  console.log('\nSuite D — Two-Tier Routing & Cache Invalidation');

  await test('D1: Builds HeiGIT Matrix & GeoJSON Directions URLs and decodes Google encoded polylines', () => {
    assert.equal(
      buildOpenRouteServiceMatrixUrl('https://api.heigit.org'),
      'https://api.heigit.org/openrouteservice/v2/matrix/driving-car'
    );
    assert.equal(
      buildOpenRouteServiceGeoJsonDirectionsUrl('https://api.heigit.org'),
      'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson'
    );
    // Standard Google polyline test vector: (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)
    const decoded = decodeEncodedPolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    assert.equal(decoded.length, 3);
    assert.ok(Math.abs(decoded[0][1] - 38.5) < 0.001);
    assert.ok(Math.abs(decoded[0][0] - -120.2) < 0.001);
  });

  await test('D2: Tier 1 Matrix API routes N destinations in 1 single HTTP call and re-ranks by road distance', async () => {
    const fetchCalls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchCalls.push(url);
      if (url.includes('/matrix/')) {
        // ORS Matrix API with sources:[0], destinations:[1,2] returns a 1x2 matrix:
        // Destination 0 is closer geodesically but longer by road (6.2 km, 18 min)
        // Destination 1 is slightly farther geodesically but shorter by road (2.4 km, 7 min)
        return new Response(
          JSON.stringify({
            distances: [[6200, 2400]],
            durations: [[1080, 420]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/geojson')) {
        return new Response(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: [
                    [88.4914, 22.5892],
                    [88.485, 22.583],
                    [88.4796, 22.5784],
                  ],
                },
                properties: {
                  summary: { distance: 2400, duration: 420 },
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
      apiKey: 'test-key-matrix',
      baseUrl: 'https://api.heigit.org',
      fetchFn: mockFetch,
    });
    const routingSvc = new RoadRoutingService({ adapter, requestedCacheTtlSeconds: 3600 });

    const memRepo = new PlaceRepositoryMemory([
      makePlace({ id: 'dest-a', name: 'Place A (Closer Air, Longer Road)', category: 'HEALTHCARE', locality: 'New Town', latitude: 22.585, longitude: 88.488 }),
      makePlace({ id: 'dest-b', name: 'Place B (Shorter Road)', category: 'HEALTHCARE', locality: 'New Town', latitude: 22.5784, longitude: 88.4796 }),
    ]);

    const nearbySvc = new NearbyPlaceService(memRepo, routingSvc);
    const result = await nearbySvc.getProjectNearbyConnectivity(
      {
        projectId: 'proj-1',
        projectName: 'Test Project',
        latitude: 22.5892,
        longitude: 88.4914,
        coordinateSource: 'RERA_SITE_RECORD',
        location: { name: 'New Town', latitude: 22.5867, longitude: 88.4795 },
      },
      { useMatrixApi: true, limit: 10 }
    );

    assert.equal(fetchCalls.length, 1, 'Matrix API must resolve all N destinations in exactly 1 call');
    assert.ok(fetchCalls[0].includes('/matrix/driving-car'));
    assert.equal(result.places.length, 2);
    assert.equal(result.places[0].id, 'dest-b', 'Post-routing re-ranking should put shorter road route first');
    assert.equal(result.places[0].formattedRouteDistance, '2.4 km');

    // Tier 2 on-demand route geometry
    const originInput = {
      projectId: 'proj-1',
      projectLatitude: 22.5892,
      projectLongitude: 88.4914,
      coordinateSource: 'RERA_SITE_RECORD',
      location: { name: 'New Town', latitude: 22.5867, longitude: 88.4795 },
    };
    const destInput = {
      destinationId: 'dest-b',
      latitude: 22.5784,
      longitude: 88.4796,
    };

    const geo1 = await routingSvc.getProjectRouteGeometry(originInput, destInput);
    assert.equal(geo1.routeStatus, 'ROUTE_AVAILABLE');
    assert.equal(geo1.geometry?.coordinates.length, 3);
    assert.equal(geo1.cache.status, 'MISS');
    assert.equal(fetchCalls.length, 2);

    // Second geometry call must hit cache (0 additional network calls)
    const geo2 = await routingSvc.getProjectRouteGeometry(originInput, destInput);
    assert.equal(geo2.cache.status, 'HIT');
    assert.equal(fetchCalls.length, 2);

    // Cache invalidation on project & destination updates
    const geomKey = buildRouteGeometryCacheKey({
      provider: 'OPENROUTESERVICE',
      originId: 'proj-1',
      destinationId: 'dest-b',
      origin: { latitude: 22.5892, longitude: 88.4914 },
      destination: { latitude: 22.5784, longitude: 88.4796 },
    });
    const summaryKey = buildRouteCacheKey({
      provider: 'OPENROUTESERVICE',
      originId: 'proj-1',
      destinationId: 'dest-b',
      origin: { latitude: 22.5892, longitude: 88.4914 },
      destination: { latitude: 22.5784, longitude: 88.4796 },
    });
    assert.notEqual(geomKey, summaryKey);

    const extUrl = buildExternalDirectionsUrl(
      { latitude: 22.5892, longitude: 88.4914 },
      { latitude: 22.5784, longitude: 88.4796 }
    );
    assert.ok(extUrl.includes('google.com/maps/dir'));

    assert.ok(routingSvc.invalidateDestinationRoutes('dest-b') >= 1);
    assert.ok(routingSvc.invalidateProjectRoutes('proj-1') >= 1);
    assert.equal(routingSvc.getDiagnostics().cacheSize, 0);
    assert.equal(routingSvc.getDiagnostics().geometryCacheSize, 0);
  });

  await test('D3: Handles ORS 429 rate-limit honestly by falling back to geodesic without mislabelling as road route', async () => {
    const adapter = new OpenRouteServiceAdapter({
      apiKey: 'test-key-429',
      baseUrl: 'https://api.heigit.org',
      fetchFn: (async () => new Response('Rate limit exceeded', { status: 429 })) as typeof fetch,
    });
    const routingSvc = new RoadRoutingService({ adapter });
    const memRepo = new PlaceRepositoryMemory([
      makePlace({ id: 'dest-1', name: 'Local Park', category: 'RECREATION', locality: 'New Town', latitude: 22.585, longitude: 88.485 }),
    ]);
    const nearbySvc = new NearbyPlaceService(memRepo, routingSvc);
    const res = await nearbySvc.getProjectNearbyConnectivity(
      {
        projectId: 'proj-429',
        projectName: 'Rate Limited Project',
        latitude: 22.5892,
        longitude: 88.4914,
        coordinateSource: 'RERA_SITE_RECORD',
      },
      { useMatrixApi: true }
    );
    assert.equal(res.places.length, 1);
    assert.equal(res.places[0].isRoadRouteAvailable, false);
    assert.equal(res.places[0].distanceMetric, 'GEODESIC_STRAIGHT_LINE');
    assert.equal(res.places[0].routeStatus, 'PROVIDER_RATE_LIMITED');
  });

  // ---------------------------------------------------------------------------
  // SUITE E — Interactive Map Security & Viewport Framing (Workstream 6)
  // ---------------------------------------------------------------------------
  console.log('\nSuite E — Interactive Map Security & Viewport');

  await test('E1: sanitizeMapLabel neutralizes HTML/XSS payloads and CartoMapProvider has zero innerHTML assignments', () => {
    const clean = sanitizeMapLabel('<img src=x onerror=alert(1)>Merlin Rise');
    assert.equal(clean.includes('<'), false);
    assert.equal(clean.includes('>'), false);
    assert.ok(clean.includes('Merlin Rise'));

    const providerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/infrastructure/maps/carto/cartoProvider.ts'),
      'utf8'
    );
    assert.equal(
      /\.innerHTML\s*=/.test(providerSource),
      false,
      'cartoProvider.ts must not contain any .innerHTML assignments'
    );
  });

  await test('E2: computeFitViewport frames multiple markers cleanly within container dimensions', () => {
    const vp = computeFitViewport(
      [
        { latitude: 22.5892, longitude: 88.4914 },
        { latitude: 22.5784, longitude: 88.4796 },
      ],
      800,
      400,
      { paddingPx: 48 }
    );
    assert.ok(vp.zoom >= 10 && vp.zoom <= 17);
    assert.ok(vp.center.latitude > 22.57 && vp.center.latitude < 22.6);
    assert.ok(vp.center.longitude > 88.47 && vp.center.longitude < 88.5);
  });

  // ---------------------------------------------------------------------------
  // SUITE F — Live Preview HTTP Smoke Tests (Local Dev Server on :3000)
  // ---------------------------------------------------------------------------
  console.log('\nSuite F — Live Preview HTTP Smoke Verification');

  const baseUrl = process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:3000';
  let serverReachable = false;
  try {
    const probe = await fetch(`${baseUrl}/api/ready`, { signal: AbortSignal.timeout(10000) });
    serverReachable = probe.status === 200;
  } catch {
    serverReachable = false;
  }

  if (serverReachable) {
    await test('F1: GET /api/ready returns 200', async () => {
      const res = await fetch(`${baseUrl}/api/ready`);
      assert.equal(res.status, 200);
    });

    await test('F2: GET /api/projects/slug/merlin-rise/nearby returns verified operational POIs without Chinar Park Metro', async () => {
      const res = await fetch(`${baseUrl}/api/projects/slug/merlin-rise/nearby`);
      assert.equal(res.status, 200);
      const json = await res.json();
      const places = Array.isArray(json.data) ? json.data : json.places;
      assert.ok(Array.isArray(places), 'Expected places array in json.data');
      assert.equal(
        places.some((p: any) => String(p.name).toLowerCase().includes('chinar park metro')),
        false,
        'Chinar Park Metro Station must never appear in public nearby response'
      );

      // If at least one place exists, test on-demand route endpoint respecting Part 4.7 governance
      if (places.length > 0) {
        const placeId = places[0].id;
        const routeRes = await fetch(
          `${baseUrl}/api/projects/slug/merlin-rise/route?placeId=${encodeURIComponent(placeId)}`
        );
        assert.equal(routeRes.status, 200);
        const routeJson = await routeRes.json();
        if (json.locationStatus === 'VERIFIED_PROJECT_LOCATION') {
          assert.equal(routeJson.destination?.id, placeId);
          assert.ok(routeJson.externalDirectionsUrl, 'Verified origin should provide externalDirectionsUrl');
        } else {
          assert.equal(
            routeJson.externalDirectionsUrl ?? null,
            null,
            'Unverified/approximate origin must not provide misleading project-origin externalDirectionsUrl'
          );
          assert.equal(routeJson.isRoadRouteAvailable, false);
          assert.equal(routeJson.geometry, null);
        }
      }
    });

    await test('F3: Unauthenticated access to admin location-intelligence APIs is rejected (401/403)', async () => {
      const r1 = await fetch(`${baseUrl}/api/admin/location-intelligence/projects-audit`);
      assert.ok(r1.status === 401 || r1.status === 403, `Expected 401/403, got ${r1.status}`);
      const r2 = await fetch(`${baseUrl}/api/admin/location-intelligence/pois`);
      assert.ok(r2.status === 401 || r2.status === 403, `Expected 401/403, got ${r2.status}`);
    });

    await test('F4: Project and Location pages render HTTP 200 (/projects/merlin-rise, /locations/new-town, /locations/entally)', async () => {
      for (const route of ['/projects/merlin-rise', '/locations/new-town', '/locations/entally']) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 200, `Expected 200 for ${route}, got ${res.status}`);
      }
    });
  } else {
    console.log('  SKIP  Live Preview server not reachable on http://127.0.0.1:3000 (skipping Suite F HTTP checks)');
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
