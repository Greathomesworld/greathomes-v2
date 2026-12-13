/**
 * Great Homes V2 — Master Location Intelligence & Admin Pin Verification Test Suite
 *
 * Covers:
 * - Part 4.1: Deterministic corridor matching (Action Area I/II/III/III B, 1/2/3, AA-I/II/III,
 *             Garia vs Gariahat, Bally vs Ballygunge, Kasba, Salt Lake vs Sector V, Howrah & Hooghly)
 * - Part 4.2: Canonical POI enums (importanceTier, sourceProvider, operationalStatus)
 * - Part 4.6: Refined 25m centroid anomaly vs unattested centroid copy
 * - Part 4.7: 4-state public nearby discovery & allowRoadRouting=false non-bypass
 * - Part 5.3: Full 15-case Admin Project Pin Verification Test Matrix
 * - Stage 6: Pan-India metadata, RERA authority & location region mapper verification
 */

import assert from 'node:assert/strict';
import {
  resolveGeographicCorridor,
  normalizePlaceImportanceTier,
  normalizePlaceOperationalStatus,
  normalizePlaceSourceProvider,
  validatePoiInput,
} from '../src/domain/places/poiGovernance';
import {
  resolveProjectCoordinates,
  type CoordinateVerificationStatus,
} from '../src/domain/projects/viewModels/projectLocationViewModel';
import { evaluateProjectCoordinateQuality } from '../src/domain/projects/locationGovernance';
import { NearbyPlaceService } from '../src/domain/places/services/nearbyPlaceService';
import { PlaceRepositoryMemory } from '../src/infrastructure/repositories/memory/placeRepositoryMemory';
import {
  RoadRoutingService,
  OpenRouteServiceAdapter,
} from '../src/domain/places/routing/roadRoutingService';
import type { Place } from '../src/domain/places/entities';
import type { Project } from '../src/domain/projects/entities';
import {
  executeAdminProjectPinAction,
  isLikelySwappedIndiaCoordinate,
  validateEvidenceUrl,
  PinVerificationError,
} from '../src/domain/projects/pinVerificationService';
import { ProjectRepositoryMemory } from '../src/infrastructure/repositories/memory/projectRepositoryMemory';
import { SchemaMigrationPendingError } from '../src/lib/persistenceGuard';
import {
  resolveLocationCorridor,
  getLocationEditorialTagline,
} from '../src/domain/locations/locationRegionMapper';
import {
  formatBrandTitle,
  sanitizeMetaDescription,
  buildProjectMetaDescription,
} from '../src/domain/seo/metadataBuilder';
import { resolveReraAuthority } from '../src/domain/projects/reraAuthority';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

function makePlace(overrides: Partial<Place> & { id: string; name: string }): Place {
  return {
    id: overrides.id,
    name: overrides.name,
    category: overrides.category || 'EDUCATION',
    categoryDisplay: overrides.categoryDisplay || 'School',
    latitude: overrides.latitude ?? 22.57091,
    longitude: overrides.longitude ?? 88.468766,
    locality: overrides.locality ?? 'New Town',
    corridor: overrides.corridor ?? 'action-area-1',
    city: overrides.city ?? 'Kolkata',
    isVerified: overrides.isVerified ?? true,
    operationalStatus: overrides.operationalStatus ?? 'OPERATIONAL',
    importanceTier: overrides.importanceTier ?? 'PRIMARY',
    sourceProvider: overrides.sourceProvider ?? 'OFFICIAL_INSTITUTION',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

async function run() {
  console.log('\n=== Part 4.1 — Deterministic Corridor Matching Regressions ===');

  await test('C1: Action Area I / II / III / III B / 1 / 2 / 3 / AA-I / AA-II / AA-III never collide', () => {
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area I' })?.slug, 'action-area-1');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area 1' })?.slug, 'action-area-1');
    assert.equal(resolveGeographicCorridor({ localityHint: 'AA-I, New Town' })?.slug, 'action-area-1');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area 1D' })?.slug, 'action-area-1');

    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area II' })?.slug, 'action-area-2');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area 2' })?.slug, 'action-area-2');
    assert.equal(resolveGeographicCorridor({ localityHint: 'AA-II, New Town' })?.slug, 'action-area-2');

    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area III' })?.slug, 'action-area-3');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area III B' })?.slug, 'action-area-3');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Action Area 3B' })?.slug, 'action-area-3');
    assert.equal(resolveGeographicCorridor({ localityHint: 'AA-III, New Town' })?.slug, 'action-area-3');
  });

  await test('C2: Garia vs Gariahat, Bally vs Ballygunge, Kasba, Salt Lake vs Sector V', () => {
    assert.equal(resolveGeographicCorridor({ localityHint: 'Garia' })?.slug, 'sonarpur');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Gariahat' })?.slug, 'ballygunge');
    assert.notEqual(
      resolveGeographicCorridor({ localityHint: 'Garia' })?.slug,
      resolveGeographicCorridor({ localityHint: 'Gariahat' })?.slug,
    );
    assert.equal(resolveGeographicCorridor({ localityHint: 'Bally' })?.slug, 'bally');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Ballygunge' })?.slug, 'ballygunge');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Kasba' })?.slug, 'ruby');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Salt Lake' })?.slug, 'salt-lake');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Salt Lake Sector V' })?.slug, 'sector-v');
  });

  await test('C3: Expanded Howrah (10) & Hooghly (14) corridors resolve accurately', () => {
    assert.equal(resolveGeographicCorridor({ localityHint: 'Botanical Garden' })?.slug, 'shibpur');
    assert.equal(resolveGeographicCorridor({ localityHint: 'B. Garden, Howrah' })?.slug, 'shibpur');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Salkia, Howrah' })?.slug, 'salkia');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Dasnagar' })?.slug, 'dasnagar');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Salap More' })?.slug, 'kona-expressway');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Uluberia' })?.slug, 'uluberia');

    assert.equal(resolveGeographicCorridor({ localityHint: 'Sheoraphuli' })?.slug, 'sheoraphuli');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Bhadreswar' })?.slug, 'bhadreswar');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Champdani' })?.slug, 'champdani');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Bandel' })?.slug, 'bandel');
    assert.equal(resolveGeographicCorridor({ localityHint: 'Mogra' })?.slug, 'mogra');
  });

  console.log('\n=== Part 4.2 — Canonical POI Enum Normalization ===');

  await test('E1: Canonical POI enums normalize legacy aliases cleanly', () => {
    assert.equal(normalizePlaceImportanceTier('PRIMARY_HUB'), 'MAJOR_HUB');
    assert.equal(normalizePlaceImportanceTier('MAJOR_HUB'), 'MAJOR_HUB');
    assert.equal(normalizePlaceImportanceTier('STANDARD'), 'PRIMARY');
    assert.equal(normalizePlaceImportanceTier('NEIGHBOURHOOD'), 'LOCAL');
    assert.equal(normalizePlaceImportanceTier('LOCAL'), 'LOCAL');

    assert.equal(normalizePlaceSourceProvider('OSM_OVERPASS'), 'OPENSTREETMAP_OVERPASS');
    assert.equal(normalizePlaceSourceProvider('OPENSTREETMAP_OVERPASS'), 'OPENSTREETMAP_OVERPASS');
    assert.equal(normalizePlaceSourceProvider('OFFICIAL_TRANSIT'), 'OFFICIAL_TRANSIT');
    assert.equal(normalizePlaceSourceProvider('LEGACY_SEED'), 'LEGACY_SEED');

    assert.equal(normalizePlaceOperationalStatus('UNDER_CONSTRUCTION'), 'UNDER_CONSTRUCTION');
    assert.equal(normalizePlaceOperationalStatus('OPERATIONAL'), 'OPERATIONAL');

    // Pan-India POI validation does not inject Kolkata when city is omitted
    const puneValidation = validatePoiInput({
      name: 'Hinjewadi Phase 1 Metro',
      category: 'METRO',
      latitude: 18.5912,
      longitude: 73.7389,
      city: 'Pune',
    });
    assert.equal(puneValidation.valid, true);
  });

  console.log('\n=== Part 4.6 & 4.7 — Refined Centroid Policy & 4-State Discovery / Routing Non-Bypass ===');

  await test('D1: allowRoadRouting=false strictly prevents upstream ORS calls even for VERIFIED_PROJECT_LOCATION', async () => {
    let orsCalls = 0;
    const svc = new NearbyPlaceService(
      new PlaceRepositoryMemory([
        makePlace({
          id: 'poi-verified-1',
          name: 'The Newtown School',
          latitude: 22.57091,
          longitude: 88.468766,
        }),
      ]),
      new RoadRoutingService({
        adapter: new OpenRouteServiceAdapter({
          apiKey: 'mock-key',
          fetchFn: (async () => {
            orsCalls += 1;
            return new Response('{}', { status: 200 });
          }) as typeof fetch,
        }),
      })
    );

    const res = await svc.getProjectNearbyConnectivity(
      {
        projectId: 'proj-verified',
        projectSlug: 'verified-project',
        projectName: 'Verified Project',
        projectLatitude: 22.582,
        projectLongitude: 88.472,
        coordinateSource: 'ADMIN_MANUAL_PIN',
        coordinateVerificationStatus: 'VERIFIED',
        location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
      },
      { allowRoadRouting: false }
    );

    assert.equal(res.originStatus, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(res.discoveryMode, 'VERIFIED_PROJECT_DISCOVERY');
    assert.equal(res.places.length, 1);
    assert.equal(orsCalls, 0, 'allowRoadRouting=false must NEVER trigger upstream ORS calls');
  });

  await test('D2: APPROXIMATE_LOCATION & LOCATION_UNAVAILABLE follow Part 4.7 discovery matrix strictly', async () => {
    let orsCalls = 0;
    const svc = new NearbyPlaceService(
      new PlaceRepositoryMemory([
        makePlace({ id: 'poi-nt-1', name: 'The Newtown School', latitude: 22.57091, longitude: 88.468766 }),
      ]),
      new RoadRoutingService({
        adapter: new OpenRouteServiceAdapter({
          apiKey: 'mock-key',
          fetchFn: (async () => {
            orsCalls += 1;
            return new Response('{}', { status: 200 });
          }) as typeof fetch,
        }),
      })
    );

    // APPROXIMATE_LOCATION -> area-level landmarks, NO exact project distance, NO routing
    const approx = await svc.getProjectNearbyConnectivity({
      projectId: 'proj-approx',
      projectSlug: 'approx-proj',
      projectName: 'Approx Proj',
      projectLatitude: null,
      projectLongitude: null,
      location: { id: 'loc-nt', name: 'New Town', slug: 'new-town', latitude: 22.5958, longitude: 88.4797 },
    });
    assert.equal(approx.originStatus, 'APPROXIMATE_LOCATION');
    assert.equal(approx.discoveryMode, 'AREA_LEVEL_DISCOVERY');
    assert.equal(approx.canComputeExactProjectDistance, false);
    assert.ok(approx.places.length >= 1);
    assert.equal(approx.places[0].distanceMetric, 'UNAVAILABLE');
    assert.equal(approx.places[0].isRoadRouteAvailable, false);
    assert.equal(orsCalls, 0);

    // LOCATION_UNAVAILABLE -> 0 places, NO routing
    const unavail = await svc.getProjectNearbyConnectivity({
      projectId: 'proj-unavail',
      projectSlug: 'sansara',
      projectName: 'Sansara',
      projectLatitude: null,
      projectLongitude: null,
      location: { id: 'loc-wb', name: 'West Bengal', slug: 'west-bengal', latitude: null, longitude: null },
    });
    assert.equal(unavail.originStatus, 'LOCATION_UNAVAILABLE');
    assert.equal(unavail.discoveryMode, 'UNAVAILABLE');
    assert.equal(unavail.places.length, 0);
    assert.equal(orsCalls, 0);
  });

  console.log('\n=== Part 5.3 — Admin Project Pin Verification 15-Case Matrix ===');

  const projectRepo = new ProjectRepositoryMemory();
  const auditEntries: Array<Record<string, unknown>> = [];
  const auditRepo = {
    async create(dto: Record<string, unknown>) {
      auditEntries.push(dto);
      return dto;
    },
  };
  const locationsById = new Map([
    ['loc-aa2', { id: 'loc-aa2', name: 'Action Area II', slug: 'action-area-2', city: 'Kolkata', latitude: 22.584, longitude: 88.486 }],
    ['loc-wb', { id: 'loc-wb', name: 'West Bengal', slug: 'west-bengal', city: null, latitude: null, longitude: null }],
  ]);
  const locationRepo = {
    async findById(id: string) {
      return locationsById.get(id) ?? null;
    },
  };

  const baseUnverified = await projectRepo.create({
    developerId: 'dev-1',
    locationId: 'loc-aa2',
    name: 'Test Project Alpha',
    slug: 'test-project-alpha',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    latitude: 22.5822,
    longitude: 88.4893,
    coordinateSource: 'LEGACY_UNVERIFIED',
    coordinateVerificationStatus: 'UNVERIFIED',
    featured: false,
    isPublished: true,
  });

  const baseMissing = await projectRepo.create({
    developerId: 'dev-1',
    locationId: 'loc-wb',
    name: 'Sansara Test',
    slug: 'sansara-test',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    latitude: null,
    longitude: null,
    coordinateSource: 'NONE',
    coordinateVerificationStatus: 'LOCATION_PENDING',
    featured: false,
    isPublished: true,
  });

  let cacheInvalidations = 0;
  const deps = {
    projectRepo,
    locationRepo,
    auditRepo,
    onCachesInvalidate: () => {
      cacheInvalidations += 1;
    },
  };

  await test('M01: Existing unverified pin is classified UNVERIFIED_COORDINATES (never auto-verified)', () => {
    const loc = locationsById.get('loc-aa2')!;
    const q = evaluateProjectCoordinateQuality({
      projectLatitude: baseUnverified.latitude,
      projectLongitude: baseUnverified.longitude,
      coordinateSource: 'LEGACY_UNVERIFIED',
      coordinateVerificationStatus: (baseUnverified.coordinateVerificationStatus ?? 'UNVERIFIED') as CoordinateVerificationStatus,
      location: {
        id: loc.id,
        name: loc.name,
        type: 'AREA',
        latitude: loc.latitude,
        longitude: loc.longitude,
      },
    });
    assert.equal(q.classification, 'UNVERIFIED_COORDINATES');
  });

  await test('M02: Missing-coordinate project (Sansara pattern) accepts fresh draft pin placement', async () => {
    const res = await executeAdminProjectPinAction(
      baseMissing.id,
      {
        action: 'SAVE_UNVERIFIED',
        latitude: 22.559412,
        longitude: 88.306544,
        coordinateNotes: 'Initial site pin placed near Botanical Garden riverfront',
      },
      { staffId: 'staff-1', role: 'CONTENT_MANAGER', displayName: 'Content Editor' },
      deps
    );
    assert.equal(res.project.latitude, 22.559412);
    assert.equal(res.project.longitude, 88.306544);
    assert.equal(res.project.coordinateVerificationStatus, 'UNVERIFIED');
    assert.equal(res.project.coordinateVerifiedAt, null);
    assert.equal(res.cacheInvalidated, true);
  });

  await test('M03: Moving/saving a pin (SAVE_UNVERIFIED) NEVER auto-verifies it', async () => {
    const res = await executeAdminProjectPinAction(
      baseUnverified.id,
      {
        action: 'SAVE_UNVERIFIED',
        latitude: 22.583123456,
        longitude: 88.491234567,
        coordinateSource: 'ADMIN_MANUAL_PIN',
        coordinateNotes: 'Dragged pin to north gate for review',
      },
      { staffId: 'staff-admin', role: 'ADMIN', displayName: 'Ops Admin' },
      deps
    );
    assert.equal(res.project.coordinateVerificationStatus, 'UNVERIFIED');
    assert.equal(res.project.coordinateVerifiedBy, null);
    assert.equal(res.project.latitude, 22.583123);
    assert.equal(res.project.longitude, 88.491235);
  });

  await test('M04: Manual string lat/lng inputs parse & round cleanly to 6 decimal places', async () => {
    const res = await executeAdminProjectPinAction(
      baseUnverified.id,
      {
        action: 'SAVE_UNVERIFIED',
        latitude: '22.5835001',
        longitude: '88.4918009',
      },
      { staffId: 'staff-admin', role: 'ADMIN' },
      deps
    );
    assert.equal(res.project.latitude, 22.5835);
    assert.equal(res.project.longitude, 88.491801);
  });

  await test('M05: Swapped India coordinates (88.49, 22.58) are detected & rejected with suggestion', async () => {
    assert.equal(isLikelySwappedIndiaCoordinate(88.49, 22.58), true);
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          { action: 'SAVE_UNVERIFIED', latitude: 88.49, longitude: 22.58 },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) => err instanceof PinVerificationError && err.code === 'SWAPPED_COORDINATES'
    );
  });

  await test('M06: Out-of-bounds, outside-India, (0,0), and NaN coordinates are rejected', async () => {
    for (const [lat, lng, expectedCode] of [
      [0, 0, 'COORDINATES_OUTSIDE_INDIA'],
      [51.5074, -0.1278, 'COORDINATES_OUTSIDE_INDIA'],
      [99, 88.4, 'COORDINATES_OUT_OF_RANGE'],
      ['not-a-num', '88.4', 'INVALID_COORDINATE_FORMAT'],
    ] as const) {
      await assert.rejects(
        () =>
          executeAdminProjectPinAction(
            baseUnverified.id,
            { action: 'SAVE_UNVERIFIED', latitude: lat, longitude: lng },
            { staffId: 'staff-admin', role: 'ADMIN' },
            deps
          ),
        (err: unknown) => err instanceof PinVerificationError && err.code === expectedCode
      );
    }
  });

  await test('M07: Uncontrolled verification source is rejected on VERIFY_PIN', async () => {
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.5835,
            longitude: 88.4918,
            coordinateSource: 'LEGACY_UNVERIFIED',
            coordinateNotes: 'Attempted verification with legacy source',
          },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) => err instanceof PinVerificationError && err.code === 'INVALID_VERIFICATION_SOURCE'
    );
  });

  await test('M08: Missing or too-short verification notes are rejected on VERIFY_PIN', async () => {
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.5835,
            longitude: 88.4918,
            coordinateSource: 'RERA_SITE_RECORD',
            coordinateNotes: 'ok',
          },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) => err instanceof PinVerificationError && err.code === 'VERIFICATION_NOTES_REQUIRED'
    );
  });

  await test('M09: Unsafe evidence URLs (javascript:, data:, file:) are rejected; https:// is accepted', async () => {
    assert.equal(validateEvidenceUrl('javascript:alert(1)').valid, false);
    assert.equal(validateEvidenceUrl('data:text/html,<h1>x</h1>').valid, false);
    assert.equal(validateEvidenceUrl('file:///etc/passwd').valid, false);
    assert.equal(validateEvidenceUrl('https://rera.wb.gov.in/project/123').valid, true);

    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.5835,
            longitude: 88.4918,
            coordinateSource: 'RERA_SITE_RECORD',
            coordinateNotes: 'Verified against WBRERA site layout',
            coordinateEvidenceUrl: 'javascript:alert(1)',
          },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) => err instanceof PinVerificationError && err.code === 'INVALID_EVIDENCE_URL'
    );
  });

  await test('M10: Unauthorized roles (CONTENT_MANAGER, ANALYST, SALES) cannot VERIFY_PIN', async () => {
    for (const role of ['CONTENT_MANAGER', 'ANALYST', 'SALES'] as const) {
      await assert.rejects(
        () =>
          executeAdminProjectPinAction(
            baseUnverified.id,
            {
              action: 'VERIFY_PIN',
              latitude: 22.5835,
              longitude: 88.4918,
              coordinateSource: 'ADMIN_MANUAL_PIN',
              coordinateNotes: 'Verified by non-authorized role',
            },
            { staffId: `staff-${role}`, role },
            deps
          ),
        (err: unknown) =>
          err instanceof PinVerificationError &&
          err.statusCode === 403 &&
          (err.code === 'FORBIDDEN_PIN_VERIFY' || err.code === 'FORBIDDEN_PIN_EDIT')
      );
    }
  });

  await test('M11: Authorized VERIFICATION_EXECUTIVE explicitly verifies pin with audit trail & cache invalidation', async () => {
    const beforeAudits = auditEntries.length;
    const beforeCache = cacheInvalidations;
    const res = await executeAdminProjectPinAction(
      baseUnverified.id,
      {
        action: 'VERIFY_PIN',
        latitude: 22.5835,
        longitude: 88.4918,
        coordinateSource: 'RERA_SITE_RECORD',
        coordinateNotes: 'Matched main entrance gate on WBRERA layout and OSM footprint.',
        coordinateEvidenceUrl: 'https://rera.wb.gov.in/project/alpha',
      },
      { staffId: 'staff-verif', role: 'VERIFICATION_EXECUTIVE', displayName: 'Priya Sen' },
      deps
    );
    assert.equal(res.project.coordinateVerificationStatus, 'VERIFIED');
    assert.equal(res.project.coordinateSource, 'RERA_SITE_RECORD');
    assert.equal(res.project.coordinateEvidenceUrl, 'https://rera.wb.gov.in/project/alpha');
    assert.ok(res.project.coordinateVerifiedAt instanceof Date);
    assert.ok(res.project.coordinateVerifiedBy?.includes('Priya Sen'));
    assert.equal(res.assessment.classification, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(auditEntries.length, beforeAudits + 1);
    assert.equal(auditEntries[auditEntries.length - 1].action, 'PROJECT_PIN_VERIFIED');
    assert.equal(cacheInvalidations, beforeCache + 1);
  });

  await test('M12: Overwriting an existing VERIFIED pin requires confirmOverwriteVerified=true', async () => {
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.5839,
            longitude: 88.4922,
            coordinateSource: 'SITE_VISIT_GPS',
            coordinateNotes: 'Refined main gate coordinates on field visit.',
            confirmOverwriteVerified: false,
          },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) =>
        err instanceof PinVerificationError &&
        err.statusCode === 409 &&
        err.code === 'OVERWRITE_CONFIRMATION_REQUIRED'
    );

    const ok = await executeAdminProjectPinAction(
      baseUnverified.id,
      {
        action: 'VERIFY_PIN',
        latitude: 22.5839,
        longitude: 88.4922,
        coordinateSource: 'SITE_VISIT_GPS',
        coordinateNotes: 'Refined main gate coordinates on field visit.',
        confirmOverwriteVerified: true,
      },
      { staffId: 'staff-admin', role: 'ADMIN' },
      deps
    );
    assert.equal(ok.project.latitude, 22.5839);
    assert.equal(ok.project.coordinateSource, 'SITE_VISIT_GPS');
  });

  await test('M13: Verifying a pin within 25m of parent locality centroid requires confirmCentroidProximity=true', async () => {
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.58401,
            longitude: 88.48601,
            coordinateSource: 'SITE_VISIT_GPS',
            coordinateNotes: 'Project gate sits right beside Action Area II junction.',
            confirmOverwriteVerified: true,
            confirmCentroidProximity: false,
          },
          { staffId: 'staff-admin', role: 'SUPER_ADMIN' },
          deps
        ),
      (err: unknown) =>
        err instanceof PinVerificationError &&
        err.statusCode === 409 &&
        err.code === 'CENTROID_PROXIMITY_CONFIRMATION_REQUIRED'
    );

    const ok = await executeAdminProjectPinAction(
      baseUnverified.id,
      {
        action: 'VERIFY_PIN',
        latitude: 22.58401,
        longitude: 88.48601,
        coordinateSource: 'SITE_VISIT_GPS',
        coordinateNotes: 'Project gate sits right beside Action Area II junction.',
        confirmOverwriteVerified: true,
        confirmCentroidProximity: true,
      },
      { staffId: 'staff-admin', role: 'SUPER_ADMIN' },
      deps
    );
    assert.equal(ok.project.coordinateVerificationStatus, 'VERIFIED');
    assert.equal(ok.assessment.classification, 'VERIFIED_PROJECT_LOCATION');
    assert.ok(ok.warnings.some((w) => w.includes('locality centroid')));
  });

  await test('M14: Clearing a VERIFIED pin requires overwrite confirmation and resets to LOCATION_PENDING', async () => {
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseUnverified.id,
          { action: 'CLEAR_PIN', confirmOverwriteVerified: false },
          { staffId: 'staff-admin', role: 'ADMIN' },
          deps
        ),
      (err: unknown) => err instanceof PinVerificationError && err.code === 'OVERWRITE_CONFIRMATION_REQUIRED'
    );

    const cleared = await executeAdminProjectPinAction(
      baseUnverified.id,
      { action: 'CLEAR_PIN', confirmOverwriteVerified: true, coordinateNotes: 'Resetting pin for re-survey' },
      { staffId: 'staff-admin', role: 'ADMIN' },
      deps
    );
    assert.equal(cleared.project.latitude, null);
    assert.equal(cleared.project.longitude, null);
    assert.equal(cleared.project.coordinateVerificationStatus, 'LOCATION_PENDING');
    assert.equal(auditEntries[auditEntries.length - 1].action, 'PROJECT_PIN_CLEARED');
  });

  await test('M15: Strict repository guard surfaces SchemaMigrationPendingError when DB lacks 0017 columns', async () => {
    const strictMockRepo = {
      findById: async (id: string) => projectRepo.findById(id),
      update: async (_id: string, _data: Partial<Project>) => null,
      updateProjectPinStrict: async () => {
        throw new SchemaMigrationPendingError(
          'Project pin verification requires database migration 0017.',
          '0017_location_connectivity_governance'
        );
      },
    };
    await assert.rejects(
      () =>
        executeAdminProjectPinAction(
          baseMissing.id,
          {
            action: 'VERIFY_PIN',
            latitude: 22.5594,
            longitude: 88.3065,
            coordinateSource: 'ADMIN_MANUAL_PIN',
            coordinateNotes: 'Attempting verify against pre-0017 schema',
          },
          { staffId: 'staff-admin', role: 'SUPER_ADMIN' },
          { projectRepo: strictMockRepo, locationRepo, auditRepo }
        ),
      (err: unknown) =>
        err instanceof SchemaMigrationPendingError &&
        err.code === 'SCHEMA_MIGRATION_PENDING' &&
        err.requiredMigration === '0017_location_connectivity_governance'
    );
  });

  console.log('\n=== Stage 6 — Pan-India Generalization & Howrah/Hooghly Region Mapper ===');

  await test('P1: Howrah & Hooghly corridors exist in locationRegionMapper and non-Kolkata taglines avoid Kolkata leakage', () => {
    assert.equal(resolveLocationCorridor('shibpur')?.id, 'HOWRAH_CORRIDOR');
    assert.equal(resolveLocationCorridor('botanical-garden')?.id, 'HOWRAH_CORRIDOR');
    assert.equal(resolveLocationCorridor('konnagar')?.id, 'HOOGHLY_CORRIDOR');
    assert.equal(resolveLocationCorridor('bandel')?.id, 'HOOGHLY_CORRIDOR');

    const puneTagline = getLocationEditorialTagline({
      slug: 'baner',
      name: 'Baner',
      type: 'AREA',
      shortDescription: null,
      description: null,
      city: 'Pune',
      state: 'Maharashtra',
    });
    assert.equal(puneTagline.includes('Pune'), true);
    assert.equal(puneTagline.includes('Kolkata'), false);

    assert.equal(formatBrandTitle('').includes('Kolkata'), false);
    assert.equal(sanitizeMetaDescription('').includes('Kolkata'), false);
    const puneMeta = buildProjectMetaDescription({
      name: 'Skyline Baner',
      locationName: 'Baner',
      cityName: 'Pune',
    });
    assert.equal(puneMeta.includes('Pune'), true);
    assert.equal(puneMeta.includes('Kolkata'), false);
    assert.equal(resolveReraAuthority({ stateName: 'Maharashtra', cityName: 'Pune' }), 'MahaRERA');
    assert.equal(resolveReraAuthority({ stateName: 'Karnataka', cityName: 'Bengaluru' }), 'Karnataka RERA');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
