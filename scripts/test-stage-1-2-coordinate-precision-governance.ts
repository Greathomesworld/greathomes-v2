import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  DEFAULT_PLACE_COORDINATE_PRECISION_STATUS,
  NearbyPlaceDto,
  Place,
  PLACE_COORDINATE_PRECISION_STATUSES,
  PlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/entities';
import {
  canVerifyPoiEntrance,
  enrichPlaceGovernance,
  getPlaceCoordinatePrecisionMeta,
  isEligibleOperationalPlace,
  isExactEntranceToEntrancePair,
  isPlaceCoordinatePrecisionPublicEligible,
  isPlaceCoordinatePrecisionRoutable,
  normalizePlaceCoordinatePrecisionStatus,
  requiresPoiEntranceVerificationGovernance,
  resolvePlaceCoordinatePrecisionStatus,
  validatePoiEntrancePromotion,
} from '@/src/domain/places/poiGovernance';
import {
  evaluateProjectRouteEligibility,
  RoadRoutingService,
} from '@/src/domain/places/routing/roadRoutingService';
import { NearbyPlaceService } from '@/src/domain/places/services/nearbyPlaceService';
import { PlaceRepositoryMemory } from '@/src/infrastructure/repositories/memory/placeRepositoryMemory';
import { PlaceRepositoryPostgres } from '@/src/infrastructure/repositories/postgres/placeRepositoryPostgres';
import { buildLocationComparisonDTO } from '@/src/domain/locationComparison/locationComparisonMapper';
import { ProjectNearbyPlaces } from '@/src/components/projects/ProjectNearbyPlaces';
import { ProjectLocationMap } from '@/src/components/projects/ProjectLocationMap';
import {
  buildGuardedFallbackDirectionsUrl,
  buildRouteRejectionSummary,
  buildTransientRouteErrorSummary,
} from '@/src/components/projects/ProjectLocationInteractiveClient';
import { LocationConnectivitySection } from '@/src/components/locations/LocationConnectivitySection';
import { PropertyLocationSection } from '@/src/components/properties/detail/PropertyLocationSection';
import { ConnectivityComparisonTable } from '@/src/components/location-comparison/ConnectivityComparisonTable';
import { hasCapability } from '@/src/domain/auth/capabilityModel';
import {
  MIGRATION_0018_WHEN,
  verifyMigration0018Integrity,
} from '@/scripts/run-migrations';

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
    console.error(`        ${(err as Error).stack || err}`);
  }
}

function makePlace(overrides: Partial<Place> = {}): Place {
  const now = new Date('2026-12-06T00:00:00.000Z');
  return {
    id: overrides.id ?? 'poi-test-1',
    name: overrides.name ?? 'Test Landmark',
    category: overrides.category ?? 'HEALTHCARE',
    categoryDisplay: overrides.categoryDisplay ?? 'Healthcare',
    latitude: overrides.latitude ?? 22.585,
    longitude: overrides.longitude ?? 88.478,
    locality: overrides.locality ?? 'New Town Action Area II',
    corridor: overrides.corridor ?? 'action-area-2',
    city: overrides.city ?? 'Kolkata',
    isVerified: overrides.isVerified ?? true,
    operationalStatus: overrides.operationalStatus ?? 'OPERATIONAL',
    importanceTier: overrides.importanceTier ?? 'PRIMARY',
    sourceProvider: overrides.sourceProvider ?? 'LEGACY_SEED',
    coordinatePrecisionStatus: overrides.coordinatePrecisionStatus,
    lastVerifiedAt: overrides.lastVerifiedAt ?? null,
    dataProvenance: overrides.dataProvenance ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeNearbyDto(overrides: Partial<NearbyPlaceDto> = {}): NearbyPlaceDto {
  return {
    id: overrides.id ?? 'dto-1',
    name: overrides.name ?? 'Eco Park (New Town)',
    category: overrides.category ?? 'RECREATION',
    categoryDisplay: overrides.categoryDisplay ?? 'Parks & Recreation',
    latitude: overrides.latitude ?? 22.6054,
    longitude: overrides.longitude ?? 88.4671,
    locality: overrides.locality ?? 'Action Area II',
    city: overrides.city ?? 'Kolkata',
    isVerified: overrides.isVerified ?? true,
    distanceKm: overrides.distanceKm ?? 2.4,
    formattedDistance: overrides.formattedDistance ?? '2.4 km',
    geodesicDistanceKm: overrides.geodesicDistanceKm ?? 2.4,
    formattedGeodesicDistance: overrides.formattedGeodesicDistance ?? '2.4 km',
    routeDistanceKm: overrides.routeDistanceKm ?? 3.1,
    formattedRouteDistance: overrides.formattedRouteDistance ?? '3.1 km',
    estimatedDurationMinutes: overrides.estimatedDurationMinutes ?? 9,
    formattedDuration: overrides.formattedDuration ?? '9 mins',
    distanceMetric: overrides.distanceMetric ?? 'ROAD_ROUTE',
    isRoadRouteAvailable: overrides.isRoadRouteAvailable ?? true,
    routeStatus: overrides.routeStatus ?? 'ROUTE_AVAILABLE',
    coordinatePrecisionStatus: overrides.coordinatePrecisionStatus ?? 'UNVERIFIED_LEGACY_COORDINATE',
    isExactEntranceToEntrance: overrides.isExactEntranceToEntrance ?? false,
  };
}

async function run() {
  console.log('\n=== STAGE 1.2: COORDINATE PRECISION GOVERNANCE TEST SUITE ===\n');

  // ---------------------------------------------------------------------------
  // GROUP A: DOMAIN & GOVERNANCE TESTS
  // ---------------------------------------------------------------------------
  console.log('[Group A] Domain & Governance Rules');

  await test('A1: All 4 canonical states parse cleanly and invalid/null/empty fall back to UNVERIFIED_LEGACY_COORDINATE', () => {
    assert.equal(DEFAULT_PLACE_COORDINATE_PRECISION_STATUS, 'UNVERIFIED_LEGACY_COORDINATE');
    assert.equal(PLACE_COORDINATE_PRECISION_STATUSES.length, 4);

    for (const status of PLACE_COORDINATE_PRECISION_STATUSES) {
      assert.equal(normalizePlaceCoordinatePrecisionStatus(status), status);
      assert.equal(normalizePlaceCoordinatePrecisionStatus(`  ${status.toLowerCase()}  `), status);
      assert.equal(resolvePlaceCoordinatePrecisionStatus(status), status);
    }

    for (const bad of [null, undefined, '', '   ', 'VERIFIED', 'EXACT_GATE', 'UNKNOWN', 123, {}]) {
      assert.equal(normalizePlaceCoordinatePrecisionStatus(bad), undefined);
      const resolved = resolvePlaceCoordinatePrecisionStatus(bad);
      assert.equal(resolved, 'UNVERIFIED_LEGACY_COORDINATE');
      assert.notEqual(resolved, 'VERIFIED_ENTRANCE');
    }
  });

  await test('A2: enrichPlaceGovernance NEVER infers VERIFIED_ENTRANCE from isVerified, sourceProvider, or lastVerifiedAt', () => {
    const legacyVerified = makePlace({
      name: 'Tata Medical Center',
      isVerified: true,
      sourceProvider: 'OFFICIAL_INSTITUTION',
      lastVerifiedAt: new Date('2026-12-06T00:00:00.000Z'),
      dataProvenance: 'Official hospital registry',
      coordinatePrecisionStatus: undefined,
    });
    const enriched = enrichPlaceGovernance(legacyVerified);
    assert.equal(enriched.coordinatePrecisionStatus, 'UNVERIFIED_LEGACY_COORDINATE');
    assert.equal(enriched.sourceProvider, 'OFFICIAL_INSTITUTION');
  });

  await test('A3: Public eligibility blocks CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW, unverified, and non-operational POIs', () => {
    assert.equal(isPlaceCoordinatePrecisionPublicEligible('VERIFIED_ENTRANCE'), true);
    assert.equal(isPlaceCoordinatePrecisionPublicEligible('VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'), true);
    assert.equal(isPlaceCoordinatePrecisionPublicEligible('UNVERIFIED_LEGACY_COORDINATE'), true);
    assert.equal(isPlaceCoordinatePrecisionPublicEligible('CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'), false);

    assert.equal(
      isEligibleOperationalPlace(makePlace({ isVerified: true, operationalStatus: 'OPERATIONAL', coordinatePrecisionStatus: 'VERIFIED_ENTRANCE' })),
      true
    );
    assert.equal(
      isEligibleOperationalPlace(makePlace({ isVerified: true, operationalStatus: 'OPERATIONAL', coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE' })),
      true
    );
    assert.equal(
      isEligibleOperationalPlace(makePlace({ isVerified: true, operationalStatus: 'OPERATIONAL', coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE' })),
      true
    );
    // Even if isVerified=true and OPERATIONAL, candidate coordinate is strictly excluded
    assert.equal(
      isEligibleOperationalPlace(makePlace({ isVerified: true, operationalStatus: 'OPERATIONAL', coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW' })),
      false
    );
    // City Centre 2 hold: isVerified=false always excluded even if VERIFIED_ENTRANCE
    assert.equal(
      isEligibleOperationalPlace(makePlace({ name: 'City Centre 2 (New Town)', isVerified: false, operationalStatus: 'OPERATIONAL', coordinatePrecisionStatus: 'VERIFIED_ENTRANCE' })),
      false
    );
    // Chinar Park Metro hold: UNDER_CONSTRUCTION always excluded
    assert.equal(
      isEligibleOperationalPlace(makePlace({ name: 'Chinar Park Metro Station', isVerified: true, operationalStatus: 'UNDER_CONSTRUCTION', coordinatePrecisionStatus: 'VERIFIED_ENTRANCE' })),
      false
    );
  });

  await test('A4: Independent project origin vs destination precision matrix (isExactEntranceToEntrancePair)', () => {
    assert.equal(isExactEntranceToEntrancePair('VERIFIED_PROJECT_LOCATION', 'VERIFIED_ENTRANCE'), true);
    assert.equal(isExactEntranceToEntrancePair('VERIFIED_PROJECT_LOCATION', 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'), false);
    assert.equal(isExactEntranceToEntrancePair('VERIFIED_PROJECT_LOCATION', 'UNVERIFIED_LEGACY_COORDINATE'), false);
    assert.equal(isExactEntranceToEntrancePair('VERIFIED_PROJECT_LOCATION', 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'), false);
    assert.equal(isExactEntranceToEntrancePair('APPROXIMATE_LOCATION', 'VERIFIED_ENTRANCE'), false);
    assert.equal(isExactEntranceToEntrancePair('UNVERIFIED_COORDINATES', 'VERIFIED_ENTRANCE'), false);
    assert.equal(isExactEntranceToEntrancePair('LOCATION_UNAVAILABLE', 'VERIFIED_ENTRANCE'), false);
  });

  await test('A5: Legacy KNOWN_POI_GOVERNANCE_OVERRIDES no longer promote EcoSpace/DLF/TCS to CURATED_VERIFIED', () => {
    for (const legacyName of ['EcoSpace Business Park', 'DLF IT Park New Town', 'TCS Gitanjali Park SEZ']) {
      const raw = makePlace({ name: legacyName });
      delete raw.sourceProvider;
      const enriched = enrichPlaceGovernance(raw);
      assert.equal(
        enriched.sourceProvider,
        'LEGACY_SEED',
        `${legacyName} must resolve to LEGACY_SEED, not CURATED_VERIFIED`
      );
    }

    const airportRaw = makePlace({
      name: 'Netaji Subhash Chandra Bose International Airport (CCU)',
      category: 'AIRPORT',
    });
    delete airportRaw.sourceProvider;
    const airport = enrichPlaceGovernance(airportRaw);
    assert.equal(airport.sourceProvider, 'OFFICIAL_TRANSIT');

    const tmcRaw = makePlace({
      name: 'Tata Medical Center',
      category: 'HEALTHCARE',
    });
    delete tmcRaw.sourceProvider;
    const tmc = enrichPlaceGovernance(tmcRaw);
    assert.equal(tmc.sourceProvider, 'OFFICIAL_INSTITUTION');
  });

  await test('A6: Precision UI metadata provides honest labels, disclosures, and routing permissions for all 4 states', () => {
    const entrance = getPlaceCoordinatePrecisionMeta('VERIFIED_ENTRANCE');
    assert.equal(entrance.badgeLabel, 'Verified Entrance');
    assert.equal(entrance.routeDisclosure, null);
    assert.equal(entrance.allowExternalDirections, true);
    assert.equal(entrance.allowTier2RouteGeometry, true);

    const facility = getPlaceCoordinatePrecisionMeta('VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');
    assert.equal(facility.badgeLabel, 'Facility Reference');
    assert.ok(facility.routeDisclosure?.toLowerCase().includes('facility/campus reference'));
    assert.equal(facility.allowExternalDirections, true);
    assert.equal(facility.allowTier2RouteGeometry, true);

    const candidate = getPlaceCoordinatePrecisionMeta('CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW');
    assert.equal(candidate.badgeLabel, 'Under Review');
    assert.equal(candidate.allowExternalDirections, false);
    assert.equal(candidate.allowTier2RouteGeometry, false);
    assert.equal(isPlaceCoordinatePrecisionRoutable('CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'), false);

    const legacy = getPlaceCoordinatePrecisionMeta('UNVERIFIED_LEGACY_COORDINATE');
    assert.equal(legacy.badgeLabel, 'Approximate Reference');
    assert.ok(legacy.routeDisclosure?.toLowerCase().includes('approximate'));
    assert.equal(legacy.allowExternalDirections, true);
    assert.equal(legacy.allowTier2RouteGeometry, true);
  });

  // ---------------------------------------------------------------------------
  // GROUP B: SERVICE, ROUTING & API CONTRACT TESTS
  // ---------------------------------------------------------------------------
  console.log('\n[Group B] Routing Service, Discovery Service & Mapper Contracts');

  await test('B1: roadRoutingService blocks CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW from Tier 1 & Tier 2 routing', async () => {
    const routingSvc = new RoadRoutingService();
    const origin = {
      projectId: 'proj-1',
      projectSlug: 'test-project',
      projectName: 'Test Project',
      projectLatitude: 22.58,
      projectLongitude: 88.47,
      latitude: 22.58,
      longitude: 88.47,
      locationStatus: 'VERIFIED_PROJECT_LOCATION' as const,
      coordinateSource: 'PROJECT' as const,
      hasVerifiedProjectCoordinates: true,
    };

    const candidateDest = {
      destinationId: 'poi-cand',
      name: 'Candidate POI',
      latitude: 22.59,
      longitude: 88.48,
      coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW' as const,
    };

    const elig = evaluateProjectRouteEligibility(origin, candidateDest);
    assert.equal(elig.eligible, false);
    assert.equal(elig.rejectionStatus, 'DESTINATION_CANDIDATE_NOT_ELIGIBLE');
    assert.equal(elig.isExactEntranceToEntrance, false);

    const geomRes = await routingSvc.getProjectRouteGeometry(origin, candidateDest);
    assert.equal(geomRes.isRoadRouteAvailable, false);
    assert.equal(geomRes.routeStatus, 'DESTINATION_CANDIDATE_NOT_ELIGIBLE');
    assert.equal(geomRes.geometry, null);
    assert.equal(geomRes.externalDirectionsUrl, null);
    assert.ok(geomRes.disclosureMessage?.toLowerCase().includes('under admin review'));
  });

  await test('B2: roadRoutingService qualifies VERIFIED_FACILITY_OR_CAMPUS_REFERENCE as non-exact entrance with disclosure', async () => {
    const routingSvc = new RoadRoutingService();
    const origin = {
      projectId: 'proj-1',
      projectSlug: 'test-project',
      projectName: 'Test Project',
      projectLatitude: 22.58,
      projectLongitude: 88.47,
      latitude: 22.58,
      longitude: 88.47,
      locationStatus: 'VERIFIED_PROJECT_LOCATION' as const,
      coordinateSource: 'PROJECT' as const,
      hasVerifiedProjectCoordinates: true,
    };

    const facilityDest = {
      destinationId: 'poi-fac',
      name: 'Eco Park (New Town)',
      latitude: 22.6054,
      longitude: 88.4671,
      coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE' as const,
    };

    const elig = evaluateProjectRouteEligibility(origin, facilityDest);
    assert.equal(elig.eligible, true);
    assert.equal(elig.isExactEntranceToEntrance, false);
    assert.equal(elig.destinationCoordinatePrecisionStatus, 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');

    const routeRes = await routingSvc.getProjectRoadRoute(origin, facilityDest);
    assert.equal(routeRes.destinationCoordinatePrecisionStatus, 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');
    assert.equal(routeRes.isExactEntranceToEntrance, false);
    assert.ok(routeRes.disclosureMessage?.toLowerCase().includes('facility/campus reference'));
  });

  await test('B3: NearbyPlaceService excludes candidate POIs and propagates coordinatePrecisionStatus across discovery modes', async () => {
    const memRepo = new PlaceRepositoryMemory([]);
    await memRepo.create({
      name: 'Verified Metro Entrance',
      category: 'METRO',
      categoryDisplay: 'Metro Station',
      latitude: 22.583,
      longitude: 88.472,
      locality: 'New Town',
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      sourceProvider: 'OFFICIAL_TRANSIT',
      coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
    });
    await memRepo.create({
      name: 'Campus Reference Hospital',
      category: 'HEALTHCARE',
      categoryDisplay: 'Healthcare',
      latitude: 22.586,
      longitude: 88.475,
      locality: 'New Town',
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      sourceProvider: 'OFFICIAL_INSTITUTION',
      coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
    });
    await memRepo.create({
      name: 'Legacy Seed School',
      category: 'EDUCATION',
      categoryDisplay: 'Education',
      latitude: 22.584,
      longitude: 88.474,
      locality: 'New Town',
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      sourceProvider: 'LEGACY_SEED',
      coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
    });
    await memRepo.create({
      name: 'Candidate Review Mall',
      category: 'RETAIL',
      categoryDisplay: 'Retail',
      latitude: 22.582,
      longitude: 88.471,
      locality: 'New Town',
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      sourceProvider: 'LEGACY_SEED',
      coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
    });

    const service = new NearbyPlaceService(memRepo);
    const verifiedRes = await service.getProjectNearbyConnectivity(
      {
        projectId: 'p-1',
        projectSlug: 'p-1',
        projectName: 'Test Residences',
        projectLatitude: 22.581,
        projectLongitude: 88.47,
        latitude: 22.581,
        longitude: 88.47,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        hasVerifiedProjectCoordinates: true,
      },
      { allowRoadRouting: false }
    );

    assert.equal(verifiedRes.places.length, 3);
    assert.equal(
      verifiedRes.places.some((p) => p.name === 'Candidate Review Mall'),
      false,
      'Candidate POI must be excluded from public discovery'
    );

    const metro = verifiedRes.places.find((p) => p.name === 'Verified Metro Entrance');
    const hospital = verifiedRes.places.find((p) => p.name === 'Campus Reference Hospital');
    const school = verifiedRes.places.find((p) => p.name === 'Legacy Seed School');

    assert.equal(metro?.coordinatePrecisionStatus, 'VERIFIED_ENTRANCE');
    assert.equal(metro?.isExactEntranceToEntrance, true);
    assert.equal(hospital?.coordinatePrecisionStatus, 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');
    assert.equal(hospital?.isExactEntranceToEntrance, false);
    assert.equal(school?.coordinatePrecisionStatus, 'UNVERIFIED_LEGACY_COORDINATE');
    assert.equal(school?.isExactEntranceToEntrance, false);

    // Centroid discovery also excludes candidate and emits precision status
    const centroidRes = await service.getLocationCentroidConnectivity({
      id: 'loc-1',
      name: 'New Town',
      slug: 'new-town',
      latitude: 22.581,
      longitude: 88.47,
    });
    assert.equal(centroidRes.places.length, 3);
    assert.equal(
      centroidRes.places.every((p) => p.isExactEntranceToEntrance === false),
      true,
      'Locality centroid distances are never exact entrance-to-entrance'
    );
  });

  await test('B4: buildLocationComparisonDTO preserves closestPrecisionStatus per category and location', () => {
    const dto = buildLocationComparisonDTO(
      [
        {
          id: 'loc-nt',
          name: 'New Town',
          slug: 'new-town',
          level: 'AREA',
          levelDisplay: 'Area',
          breadcrumb: [],
          canonicalPath: '/locations/new-town',
          description: null,
          marketOverview: {
            publishedProjects: 10,
            newLaunchProjects: 2,
            underConstructionProjects: 5,
            readyToMoveProjects: 3,
            completedProjects: 0,
            soldOutProjects: 0,
            resaleListings: 0,
            rentalListings: 0,
          },
          supply: {
            marketOverview: {
              publishedProjects: 10,
              newLaunchProjects: 2,
              underConstructionProjects: 5,
              readyToMoveProjects: 3,
              completedProjects: 0,
              soldOutProjects: 0,
              resaleListings: 0,
              rentalListings: 0,
            },
            projectConfigurationDistribution: {
              bhk1Count: 0,
              bhk2Count: 4,
              bhk3Count: 6,
              bhk4Count: 0,
              bhk5PlusCount: 0,
              otherCount: 0,
            },
            resaleConfigurationDistribution: 'NOT_AVAILABLE',
            rentalConfigurationDistribution: 'NOT_AVAILABLE',
            scope: 'DESCENDANT',
          },
          pricing: {
            newBooking: { carpetArea: 'NO_DATA', builtUpArea: 'NO_DATA', superBuiltUpArea: 'NO_DATA' },
            resale: 'NO_DATA',
            rental: 'NO_DATA',
            status: 'NO_DATA',
          },
          rera: {
            verifiedReraProjects: 5,
            providedReraProjects: 2,
            projectsWithoutReraData: 3,
            totalPublishedProjects: 10,
            verifiedPercentage: 50,
          },
          connectivity: {
            status: 'AVAILABLE',
            totalNearbyPlaces: 1,
            placesByCategory: {
              HEALTHCARE: [
                {
                  id: 'tmc-1',
                  name: 'Tata Medical Center',
                  category: 'HEALTHCARE',
                  distanceKm: 1.8,
                  distanceDisplay: '1.8 km',
                  coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
                },
              ],
            },
          },
          recentActivity: { events: [], totalEvents: 0 },
          freshness: {
            dataAsOf: '2026-12-06T00:00:00.000Z',
            freshnessStatus: 'CURRENT',
            sourceType: 'GREAT_HOMES_DB',
          } as any,
        },
      ],
      {
        valid: true,
        isSameHierarchyLevel: true,
        hierarchyLevels: ['LOCALITY'],
        primaryLevel: 'LOCALITY',
        scopeDescription: 'Locality comparison',
      } as any
    );

    const healthcareRow = dto.matrix.connectivity.find((r) => r.category === 'HEALTHCARE');
    assert.equal(
      healthcareRow?.closestPrecisionStatus?.['new-town'],
      'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'
    );
  });

  // ---------------------------------------------------------------------------
  // GROUP C: FRONTEND RENDERING TESTS (SSR / React Markup Verification)
  // ---------------------------------------------------------------------------
  console.log('\n[Group C] Frontend Component Rendering & Copy Integrity');

  await test('C1: ProjectNearbyPlaces omits blanket "Verified Locations" and renders per-card precision badges & disclosures', () => {
    const mixedPlaces: NearbyPlaceDto[] = [
      makeNearbyDto({
        id: 'p-ent',
        name: 'Sector V Metro Gate 1',
        category: 'METRO',
        categoryDisplay: 'Metro Station',
        coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
        isExactEntranceToEntrance: true,
      }),
      makeNearbyDto({
        id: 'p-fac',
        name: 'Eco Park (New Town)',
        category: 'RECREATION',
        categoryDisplay: 'Parks & Recreation',
        coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
        isExactEntranceToEntrance: false,
      }),
      makeNearbyDto({
        id: 'p-leg',
        name: 'Legacy Seed Plaza',
        category: 'RETAIL',
        categoryDisplay: 'Retail',
        coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
        isExactEntranceToEntrance: false,
      }),
    ];

    const desktopHtml = renderToStaticMarkup(
      React.createElement(ProjectNearbyPlaces, {
        places: mixedPlaces,
        hasCoordinates: true,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        locationName: 'New Town',
        projectName: 'DTC Good Earth',
        onViewRoute: () => {},
        originCoordinates: { latitude: 22.58, longitude: 88.47 },
        defaultMobileView: false,
      })
    );

    assert.equal(desktopHtml.includes('Verified Locations'), false, 'Must NEVER render blanket "Verified Locations"');
    assert.ok(desktopHtml.includes('Verified Entrance'));
    assert.ok(desktopHtml.includes('Facility Reference'));
    assert.ok(desktopHtml.includes('Approximate Reference'));
    assert.ok(desktopHtml.includes('Facility/campus reference — actual gate may differ.'));
    assert.ok(desktopHtml.includes('Approximate destination reference — entrance unverified.'));
    assert.ok(desktopHtml.includes('Entrance Road Route'));
    assert.ok(desktopHtml.includes('Road Route (Ref)'));
    assert.ok(
      desktopHtml.includes('Open driving directions to facility/campus reference'),
      'External directions tooltip must disclose facility reference'
    );

    // Mobile accordion view must also omit blanket "Verified Locations"
    const mobileHtml = renderToStaticMarkup(
      React.createElement(ProjectNearbyPlaces, {
        places: mixedPlaces,
        hasCoordinates: true,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        locationName: 'New Town',
        projectName: 'DTC Good Earth',
        onViewRoute: () => {},
        originCoordinates: { latitude: 22.58, longitude: 88.47 },
        defaultMobileView: true,
      })
    );
    assert.equal(mobileHtml.includes('Verified Locations'), false);
    assert.ok(mobileHtml.includes('Nearby Landmarks'));
  });

  await test('C2: ProjectNearbyPlaces defensively disables View Route and external directions for candidate records', () => {
    const candidatePlace = makeNearbyDto({
      id: 'p-cand',
      name: 'Unreviewed Mall Candidate',
      coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
    });

    const html = renderToStaticMarkup(
      React.createElement(ProjectNearbyPlaces, {
        places: [candidatePlace],
        hasCoordinates: true,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        locationName: 'New Town',
        projectName: 'DTC Good Earth',
        onViewRoute: () => {},
        originCoordinates: { latitude: 22.58, longitude: 88.47 },
        defaultMobileView: false,
      })
    );

    assert.ok(html.includes('Under Review'));
    assert.ok(html.includes('Routing disabled'));
    assert.equal(html.includes('data-view-route-btn="p-cand"'), false, 'View Route button must not render for candidate');
    assert.equal(html.includes('google.com/maps/dir'), false, 'External directions link must not render for candidate');
  });

  await test('C3: ProjectLocationMap Active Route Bar displays Facility Reference badge & disclosure even when isRoadGeometry is true', () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectLocationMap, {
        coordinates: { latitude: 22.58, longitude: 88.47 },
        projectName: 'DTC Good Earth',
        locationName: 'New Town',
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        activeRouteSummary: {
          placeId: 'p-fac',
          destinationName: 'Eco Park (New Town)',
          distanceLabel: '3.1 km',
          durationLabel: '9 mins',
          externalDirectionsUrl: 'https://www.google.com/maps/dir/?api=1&origin=22.58,88.47&destination=22.6054,88.4671&travelmode=driving',
          isRoadGeometry: true,
          destinationCoordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
          isExactEntranceToEntrance: false,
          directionsLabel: 'Directions (Facility Ref)',
          disclosureMessage:
            'Destination is a facility/campus reference point; actual gate or entrance may differ.',
        },
      })
    );

    assert.ok(html.includes('data-route-precision-badge="VERIFIED_FACILITY_OR_CAMPUS_REFERENCE"'));
    assert.ok(html.includes('Facility Reference'));
    assert.ok(html.includes('Destination is a facility/campus reference point; actual gate or entrance may differ.'));
    assert.ok(html.includes('Directions (Facility Ref)'));
  });

  await test('C4: LocationConnectivitySection, PropertyLocationSection & ConnectivityComparisonTable render precision labels without blanket verified claims', () => {
    const locHtml = renderToStaticMarkup(
      React.createElement(LocationConnectivitySection, {
        locationName: 'New Town',
        coordinates: { latitude: 22.58, longitude: 88.47 },
        connectivity: {
          status: 'AVAILABLE',
          totalNearbyPlaces: 1,
          placesByCategory: {
            RECREATION: [
              {
                id: 'eco-1',
                name: 'Eco Park (New Town)',
                category: 'RECREATION',
                distanceKm: 2.2,
                distanceDisplay: '2.2 km',
                latitude: 22.6054,
                longitude: 88.4671,
                coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
              },
            ],
          },
        },
      })
    );
    assert.equal(locHtml.includes('Verified transit'), false);
    assert.ok(locHtml.includes('Facility Reference'));

    const propHtml = renderToStaticMarkup(
      React.createElement(PropertyLocationSection, {
        listing: {
          id: 'list-1',
          title: '3 BHK Residence',
          locationDisplay: 'New Town, Kolkata',
          location: { name: 'New Town', url: '/locations/new-town' },
          project: { name: 'DTC Good Earth', locationName: 'New Town' },
        } as any,
        locationInfo: {
          id: 'loc-1',
          name: 'New Town',
          slug: 'new-town',
          shortDescription: null,
          description: null,
          latitude: 22.58,
          longitude: 88.47,
          nearbyPlaces: [
            {
              id: 'p-1',
              name: 'Tata Medical Center',
              category: 'HEALTHCARE',
              categoryDisplay: 'Healthcare',
              latitude: 22.578,
              longitude: 88.479,
              formattedDistance: '1.9 km',
              coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
            },
          ],
        },
      })
    );
    assert.equal(propHtml.includes('Verified Nearby Connectivity'), false);
    assert.ok(propHtml.includes('Nearby Connectivity'));
    assert.ok(propHtml.includes('Approximate Reference'));

    const tableHtml = renderToStaticMarkup(
      React.createElement(ConnectivityComparisonTable, {
        slugs: ['new-town'],
        rows: [
          {
            category: 'HEALTHCARE',
            categoryDisplay: 'Healthcare & Hospitals',
            closestPlaceName: { 'new-town': 'Tata Medical Center' },
            closestDistanceKm: { 'new-town': 1.8 },
            closestPrecisionStatus: { 'new-town': 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE' },
            placeCount: { 'new-town': 1 },
          },
        ],
      })
    );
    assert.ok(tableHtml.includes('Facility Reference'));
    assert.ok(tableHtml.includes('verified entrance, facility reference, or approximate reference'));
  });

  // ---------------------------------------------------------------------------
  // GROUP D: ADMIN GOVERNANCE SAFEGUARDS
  // ---------------------------------------------------------------------------
  console.log('\n[Group D] Admin Governance Safeguards & Legacy Fallback Fixes');

  await test('D1: PlaceRepositoryMemory defaults sourceProvider to LEGACY_SEED and precision to UNVERIFIED_LEGACY_COORDINATE', async () => {
    const repo = new PlaceRepositoryMemory();
    const created = await repo.create({
      name: 'New Unclassified Landmark',
      category: 'LANDMARK',
      categoryDisplay: 'Landmark',
      latitude: 22.57,
      longitude: 88.43,
      city: 'Kolkata',
      isVerified: false,
    });
    assert.equal(created.sourceProvider, 'LEGACY_SEED');
    assert.equal(created.coordinatePrecisionStatus, 'UNVERIFIED_LEGACY_COORDINATE');
  });

  await test('D2: Updating coordinatePrecisionStatus preserves coordinates, isVerified, and lastVerifiedAt', async () => {
    const repo = new PlaceRepositoryMemory();
    const created = await repo.create({
      name: 'City Centre 2 (New Town)',
      category: 'RETAIL',
      categoryDisplay: 'Retail',
      latitude: 22.621,
      longitude: 88.45,
      city: 'Kolkata',
      isVerified: false,
      lastVerifiedAt: null,
      sourceProvider: 'LEGACY_SEED',
      coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
    });

    const updated = await repo.update(created.id, {
      coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
    });

    assert.ok(updated);
    assert.equal(updated.coordinatePrecisionStatus, 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');
    assert.equal(updated.latitude, 22.621);
    assert.equal(updated.longitude, 88.45);
    assert.equal(updated.isVerified, false, 'Changing precision must NOT auto-verify isVerified');
    assert.equal(updated.lastVerifiedAt, null, 'Changing precision must NOT fabricate lastVerifiedAt');
  });

  await test('D3: Admin POI API source enforces auth, LEGACY_SEED default, H2 entrance verification, audit logging, and 409 pre-0018 guard', () => {
    const adminRoutePath = path.join(process.cwd(), 'app/api/admin/location-intelligence/pois/route.ts');
    const source = fs.readFileSync(adminRoutePath, 'utf8');
    assert.ok(source.includes("verifyStaffCapability(req, 'location.read')"));
    assert.ok(source.includes("requireAnyCapability(req, ['location.create', 'location.verifyEntrance'])"));
    assert.ok(source.includes("requireAnyCapability(req, ['location.update', 'location.verifyEntrance'])"));
    assert.ok(source.includes('validatePoiEntrancePromotion('));
    assert.ok(source.includes('auditLogRepository.create('));
    assert.ok(source.includes("normalizePlaceSourceProvider(body.sourceProvider) ?? 'LEGACY_SEED'"));
    assert.equal(source.includes("?? 'CURATED_VERIFIED'"), false, 'Legacy CURATED_VERIFIED fallback must be removed');
    assert.ok(source.includes('didExplicitlyVerify ? new Date() : existing.lastVerifiedAt'));
    assert.ok(source.includes("code === 'MIGRATION_0018_REQUIRED'"));
  });

  // ---------------------------------------------------------------------------
  // GROUP E: MIGRATION 0018 & ROLLBACK SQL INTEGRITY
  // ---------------------------------------------------------------------------
  console.log('\n[Group E] Migration 0018, Rollback SQL & Journal Integrity');

  await test('E1: Migration 0018 SQL is strictly additive, idempotent, and performs zero row updates', () => {
    const sqlPath = path.join(process.cwd(), 'drizzle/0018_poi_coordinate_precision_governance.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS "coordinate_precision_status"'));
    assert.ok(sql.includes("DEFAULT 'UNVERIFIED_LEGACY_COORDINATE' NOT NULL"));
    assert.ok(sql.includes('chk_places_coordinate_precision_status'));
    for (const st of PLACE_COORDINATE_PRECISION_STATUSES) {
      assert.ok(sql.includes(`'${st}'`), `CHECK constraint must include ${st}`);
    }
    const stripped = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.equal(/\bUPDATE\b/i.test(stripped), false, 'Migration 0018 must not execute any UPDATE statements');
    assert.equal(/\bDELETE\b/i.test(stripped), false, 'Migration 0018 must not execute any DELETE statements');
    assert.equal(/\bDROP\b/i.test(stripped), false, 'Migration 0018 must not execute any DROP statements');
  });

  await test('E2: Rollback SQL reverses only Migration 0018 objects and documents post-migration data loss', () => {
    const rbPath = path.join(process.cwd(), 'docs/poi-coordinate-precision-migration-0018-rollback.sql');
    const sql = fs.readFileSync(rbPath, 'utf8');
    assert.ok(sql.includes('DROP CONSTRAINT IF EXISTS "chk_places_coordinate_precision_status"'));
    assert.ok(sql.includes('DROP COLUMN IF EXISTS "coordinate_precision_status"'));
    assert.ok(sql.toLowerCase().includes('permanently discard') || sql.toLowerCase().includes('loss'));
  });

  await test('E3: Drizzle journal registers 0018_poi_coordinate_precision_governance cleanly at idx 18', () => {
    const journalPath = path.join(process.cwd(), 'drizzle/meta/_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    const entry18 = journal.entries.find((e: any) => e.idx === 18);
    assert.ok(entry18, 'Journal must contain idx 18');
    assert.equal(entry18.tag, '0018_poi_coordinate_precision_governance');
    assert.equal(entry18.breakpoints, true);
  });

  // ---------------------------------------------------------------------------
  // GROUP F: STAGE 1.2.2 AUDIT FINDING CORRECTIONS (H1, H2, M1, M2, M3, L2, L3, L6)
  // ---------------------------------------------------------------------------
  console.log('\n[Group F] Stage 1.2.2 Audit Finding Corrections (H1, H2, M1, M2, M3, L2, L3, L6)');

  await test('F1 (H1 + L2): PlaceRepositoryPostgres.create() throws MIGRATION_0018_REQUIRED pre-0018 for non-default precision and defaults isVerified=false', async () => {
    const insertedPayloads: any[] = [];
    const mockPre0018Db = {
      insert: () => ({
        values: (vals: any) => ({
          returning: async () => {
            if ('coordinatePrecisionStatus' in vals) {
              const pgErr = new Error('column "coordinate_precision_status" of relation "places" does not exist') as Error & { code?: string };
              pgErr.code = '42703';
              throw pgErr;
            }
            insertedPayloads.push(vals);
            return [
              {
                id: 'pre0018-poi-1',
                name: vals.name,
                category: vals.category,
                categoryDisplay: vals.categoryDisplay,
                latitude: vals.latitude,
                longitude: vals.longitude,
                address: vals.address ?? null,
                locality: vals.locality ?? null,
                corridor: vals.corridor ?? null,
                city: vals.city,
                isVerified: vals.isVerified,
                operationalStatus: vals.operationalStatus ?? 'OPERATIONAL',
                importanceTier: vals.importanceTier ?? 'PRIMARY',
                sourceProvider: vals.sourceProvider ?? 'LEGACY_SEED',
                externalProviderId: vals.externalProviderId ?? null,
                lastVerifiedAt: vals.lastVerifiedAt ?? null,
                dataProvenance: vals.dataProvenance ?? null,
                createdAt: new Date('2026-12-06T00:00:00.000Z'),
                updatedAt: new Date('2026-12-06T00:00:00.000Z'),
              },
            ];
          },
        }),
      }),
    };

    const pgRepo = new PlaceRepositoryPostgres(mockPre0018Db);

    // Non-default precision (CANDIDATE) must throw MIGRATION_0018_REQUIRED instead of silently dropping
    await assert.rejects(
      () =>
        pgRepo.create({
          name: 'Unreviewed Candidate Mall',
          category: 'RETAIL',
          categoryDisplay: 'Shopping',
          latitude: 22.62,
          longitude: 88.45,
          city: 'Kolkata',
          isVerified: true,
          coordinatePrecisionStatus: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
        }),
      (err: any) => err?.code === 'MIGRATION_0018_REQUIRED'
    );
    assert.equal(insertedPayloads.length, 0, 'Pre-0018 create must NOT silently insert candidate without precision column');

    // Non-default precision (VERIFIED_ENTRANCE) must also throw MIGRATION_0018_REQUIRED
    await assert.rejects(
      () =>
        pgRepo.create({
          name: 'Verified Metro Gate',
          category: 'METRO',
          categoryDisplay: 'Metro',
          latitude: 22.58,
          longitude: 88.43,
          city: 'Kolkata',
          isVerified: true,
          coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
        }),
      (err: any) => err?.code === 'MIGRATION_0018_REQUIRED'
    );

    // Default/omitted precision succeeds pre-0018 and defaults isVerified to false (L2)
    const createdDefault = await pgRepo.create({
      name: 'Legacy Default POI',
      category: 'LANDMARK',
      categoryDisplay: 'Landmark',
      latitude: 22.59,
      longitude: 88.46,
      city: 'Kolkata',
      isVerified: undefined as any,
    });
    assert.equal(createdDefault.isVerified, false, 'Repository default isVerified must be false');
    assert.equal(createdDefault.coordinatePrecisionStatus, 'UNVERIFIED_LEGACY_COORDINATE');
  });

  await test('F2 (H2): Verified Entrance promotion governance enforces RBAC, confirmation, and >= 10 char provenance on all transitions including Facility Reference -> Verified Entrance', () => {
    // Role alignment: SUPER_ADMIN, ADMIN, VERIFICATION_EXECUTIVE allowed; CONTENT_MANAGER & PROPERTY_MANAGER denied
    assert.equal(hasCapability('SUPER_ADMIN', 'location.verifyEntrance'), true);
    assert.equal(hasCapability('ADMIN', 'location.verifyEntrance'), true);
    assert.equal(hasCapability('VERIFICATION_EXECUTIVE', 'location.verifyEntrance'), true);
    assert.equal(hasCapability('CONTENT_MANAGER', 'location.verifyEntrance'), false);
    assert.equal(hasCapability('PROPERTY_MANAGER', 'location.verifyEntrance'), false);
    assert.equal(canVerifyPoiEntrance('VERIFICATION_EXECUTIVE'), true);
    assert.equal(canVerifyPoiEntrance('CONTENT_MANAGER'), false);
    assert.equal(canVerifyPoiEntrance('PROPERTY_MANAGER'), false);

    // Transition detection covers VERIFIED_FACILITY_OR_CAMPUS_REFERENCE -> VERIFIED_ENTRANCE
    assert.equal(
      requiresPoiEntranceVerificationGovernance({
        mode: 'UPDATE',
        previousPrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
        nextPrecisionStatus: 'VERIFIED_ENTRANCE',
      }),
      true
    );

    // Unauthorized roles rejected with 403 even with confirmation + provenance
    for (const deniedRole of ['CONTENT_MANAGER', 'PROPERTY_MANAGER', 'SALES_MANAGER'] as const) {
      const denied = validatePoiEntrancePromotion({
        mode: 'UPDATE',
        actorRole: deniedRole,
        previousPrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
        nextPrecisionStatus: 'VERIFIED_ENTRANCE',
        confirmVerifiedEntrance: true,
        dataProvenance: 'Field survey gate verification 2026-12-06',
      });
      assert.equal(denied.valid, false);
      assert.equal(denied.status, 403);
    }

    // Missing confirmation rejected with 400 (Facility Reference -> Verified Entrance)
    const noConfirm = validatePoiEntrancePromotion({
      mode: 'UPDATE',
      actorRole: 'VERIFICATION_EXECUTIVE',
      previousPrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
      nextPrecisionStatus: 'VERIFIED_ENTRANCE',
      confirmVerifiedEntrance: false,
      dataProvenance: 'Field survey gate verification 2026-12-06',
    });
    assert.equal(noConfirm.valid, false);
    assert.equal(noConfirm.status, 400);

    // Missing / short provenance (< 10 chars) rejected with 400 on both CREATE and UPDATE
    const shortProvCreate = validatePoiEntrancePromotion({
      mode: 'CREATE',
      actorRole: 'ADMIN',
      nextPrecisionStatus: 'VERIFIED_ENTRANCE',
      confirmVerifiedEntrance: true,
      dataProvenance: 'short',
    });
    assert.equal(shortProvCreate.valid, false);
    assert.equal(shortProvCreate.status, 400);

    // Authorized role + confirmation + >= 10-char provenance succeeds on CREATE and Facility Reference -> Verified Entrance UPDATE
    for (const allowedRole of ['SUPER_ADMIN', 'ADMIN', 'VERIFICATION_EXECUTIVE'] as const) {
      const okUpdate = validatePoiEntrancePromotion({
        mode: 'UPDATE',
        actorRole: allowedRole,
        previousPrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
        nextPrecisionStatus: 'VERIFIED_ENTRANCE',
        confirmVerifiedEntrance: true,
        dataProvenance: 'Verified physical main entrance gate on 2026-12-06',
      });
      assert.equal(okUpdate.valid, true);
      assert.equal(okUpdate.isEntranceVerification, true);
    }
  });

  await test('F3 (M1): Arbitrary coordinate origin never classifies as VERIFIED_PROJECT_LOCATION and keeps isExactEntranceToEntrance=false', async () => {
    const memRepo = new PlaceRepositoryMemory([]);
    await memRepo.create({
      name: 'Verified Metro Gate 1',
      category: 'METRO',
      categoryDisplay: 'Metro Station',
      latitude: 22.583,
      longitude: 88.472,
      locality: 'New Town',
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      sourceProvider: 'OFFICIAL_TRANSIT',
      coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
    });

    const service = new NearbyPlaceService(memRepo);
    const res = await service.getArbitraryCoordinateConnectivity({
      latitude: 22.58,
      longitude: 88.47,
    });
    assert.notEqual(res.originStatus, 'VERIFIED_PROJECT_LOCATION');
    assert.equal(res.originStatus, 'UNVERIFIED_COORDINATES');
    assert.equal(res.coordinateSource, 'NONE');
    assert.equal(res.hasVerifiedProjectCoordinates, false);
    assert.equal(res.canComputeExactProjectDistance, false);
    assert.equal(res.places.length, 1);
    assert.equal(res.places[0].coordinatePrecisionStatus, 'VERIFIED_ENTRANCE');
    assert.equal(res.places[0].isExactEntranceToEntrance, false);
    assert.equal(res.places[0].distanceMetric, 'GEODESIC_STRAIGHT_LINE');

    const placesDirect = await service.getNearbyPlaces({ latitude: 22.58, longitude: 88.47 });
    assert.equal(placesDirect.length, 1);
    assert.equal(placesDirect[0].isExactEntranceToEntrance, false);
  });

  await test('F4 (M2 + L3): Routing timeout omits misleading "verified" wording and preserves facility/legacy disclosures; approximate discovery includes destination precision', async () => {
    const memRepo = new PlaceRepositoryMemory([]);
    await memRepo.create({
      name: 'Verified Gate Metro',
      category: 'METRO',
      categoryDisplay: 'Metro',
      latitude: 22.583,
      longitude: 88.472,
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      coordinatePrecisionStatus: 'VERIFIED_ENTRANCE',
    });
    await memRepo.create({
      name: 'Eco Park Campus Ref',
      category: 'RECREATION',
      categoryDisplay: 'Recreation',
      latitude: 22.586,
      longitude: 88.475,
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      coordinatePrecisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
    });
    await memRepo.create({
      name: 'Legacy Seed Plaza',
      category: 'RETAIL',
      categoryDisplay: 'Retail',
      latitude: 22.584,
      longitude: 88.474,
      corridor: 'action-area-2',
      city: 'Kolkata',
      isVerified: true,
      operationalStatus: 'OPERATIONAL',
      coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
    });

    const slowAdapter = {
      providerId: 'OPENROUTESERVICE' as const,
      isConfigured: () => true,
      computeDrivingRoute: async () => {
        await new Promise((r) => setTimeout(r, 150));
        return { status: 'TIMEOUT' as const, errorCode: 'TIMEOUT' as const };
      },
      computeDrivingMatrix: async (_origin: any, dests: any[]) => {
        await new Promise((r) => setTimeout(r, 150));
        return dests.map(() => ({ status: 'TIMEOUT' as const, errorCode: 'TIMEOUT' as const }));
      },
    };
    const routingSvc = new RoadRoutingService({ adapter: slowAdapter });
    const service = new NearbyPlaceService(memRepo, routingSvc);

    const timedOut = await service.getProjectNearbyConnectivity(
      {
        projectId: 'p-timeout',
        projectSlug: 'p-timeout',
        projectName: 'Timeout Test Project',
        projectLatitude: 22.581,
        projectLongitude: 88.47,
        latitude: 22.581,
        longitude: 88.47,
        locationStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        hasVerifiedProjectCoordinates: true,
      },
      { allowRoadRouting: true, useMatrixApi: true, overallDeadlineMs: 25 }
    );

    const entranceItem = timedOut.places.find((p) => p.name === 'Verified Gate Metro');
    const facilityItem = timedOut.places.find((p) => p.name === 'Eco Park Campus Ref');
    const legacyItem = timedOut.places.find((p) => p.name === 'Legacy Seed Plaza');

    assert.equal(entranceItem?.routeStatus, 'PROVIDER_TIMEOUT');
    assert.equal(
      entranceItem?.disclosureMessage?.toLowerCase().includes('verified straight-line'),
      false,
      'Must never label timeout geodesic fallback as "verified straight-line"'
    );
    assert.ok(
      facilityItem?.disclosureMessage?.toLowerCase().includes('facility/campus reference'),
      'Facility reference disclosure must be preserved during timeout'
    );
    assert.ok(
      legacyItem?.disclosureMessage?.toLowerCase().includes('approximate unverified reference'),
      'Legacy coordinate disclosure must be preserved during timeout'
    );

    // L3: Approximate area discovery preserves destination precision in per-item disclosure
    const approx = await service.getProjectNearbyConnectivity({
      projectId: 'p-approx',
      projectSlug: 'p-approx',
      projectName: 'Approx Test Project',
      latitude: 22.581,
      longitude: 88.47,
      locationStatus: 'APPROXIMATE_LOCATION',
      coordinateSource: 'LOCATION',
      hasVerifiedProjectCoordinates: false,
      location: { name: 'New Town', slug: 'new-town', latitude: 22.581, longitude: 88.47 },
    });
    const approxFacility = approx.places.find((p) => p.name === 'Eco Park Campus Ref');
    assert.ok(
      approxFacility?.disclosureMessage?.toLowerCase().includes('facility/campus reference'),
      'Approximate discovery disclosure must include destination precision qualification'
    );
  });

  await test('F5 (M3): External directions fallback requires verified project coordinates & suppresses links on 404/403/400 rejection while preserving transient error fallback', () => {
    const unverifiedUrl = buildGuardedFallbackDirectionsUrl({
      hasVerifiedProjectCoordinates: false,
      allowExternalDirections: true,
      origin: { latitude: 22.58, longitude: 88.47 },
      destination: { latitude: 22.59, longitude: 88.48 },
    });
    assert.equal(unverifiedUrl, null, 'Unverified project origin must never build fallback directions URL');

    const candidateUrl = buildGuardedFallbackDirectionsUrl({
      hasVerifiedProjectCoordinates: true,
      allowExternalDirections: false,
      origin: { latitude: 22.58, longitude: 88.47 },
      destination: { latitude: 22.59, longitude: 88.48 },
    });
    assert.equal(candidateUrl, null, 'Ineligible destination precision must never build fallback directions URL');

    const validFallbackUrl = buildGuardedFallbackDirectionsUrl({
      hasVerifiedProjectCoordinates: true,
      allowExternalDirections: true,
      origin: { latitude: 22.58, longitude: 88.47 },
      destination: { latitude: 22.59, longitude: 88.48 },
    });
    assert.ok(validFallbackUrl?.startsWith('https://www.google.com/maps/dir/'));

    // HTTP 404/403/400 rejection: suppress externalDirectionsUrl and display server message
    const rejected = buildRouteRejectionSummary({
      place: { id: 'p-1', name: 'City Centre 2' },
      precisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
      serverMessage: 'Destination is currently ineligible for public routing.',
    });
    assert.equal(rejected.externalDirectionsUrl, null);
    assert.equal(rejected.disclosureMessage, 'Destination is currently ineligible for public routing.');

    // Transient network error preserves guarded fallback directions URL
    const transient = buildTransientRouteErrorSummary({
      place: {
        id: 'p-2',
        name: 'Eco Park',
        formattedRouteDistance: null,
        formattedDistance: '2.4 km',
        formattedDuration: null,
      },
      precisionStatus: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
      fallbackDirectionsUrl: validFallbackUrl,
    });
    assert.equal(transient.externalDirectionsUrl, validFallbackUrl);
  });

  await test('F6 (L6): verifyMigration0018Integrity validates column, CHECK constraint, and Drizzle ledger hash', async () => {
    const expectedHash = '52e88ca179320b21af473fcdfe9780021924447d147c663cf163c7e987359091';
    const goodClient = {
      query: async (sql: string) => {
        if (sql.includes('information_schema.columns')) {
          return {
            rows: [
              {
                column_name: 'coordinate_precision_status',
                data_type: 'character varying',
                character_maximum_length: 48,
                is_nullable: 'NO',
                column_default: "'UNVERIFIED_LEGACY_COORDINATE'::character varying",
              },
            ],
          };
        }
        if (sql.includes('pg_constraint')) {
          return { rows: [{ conname: 'chk_places_coordinate_precision_status' }] };
        }
        if (sql.includes('__drizzle_migrations')) {
          return { rows: [{ id: 19, hash: expectedHash, created_at: String(MIGRATION_0018_WHEN) }] };
        }
        return { rows: [] };
      },
    };
    await verifyMigration0018Integrity(goodClient as any, expectedHash);

    const missingConstraintClient = {
      query: async (sql: string) => {
        if (sql.includes('information_schema.columns')) {
          return {
            rows: [
              {
                column_name: 'coordinate_precision_status',
                data_type: 'character varying',
                character_maximum_length: 48,
                is_nullable: 'NO',
                column_default: "'UNVERIFIED_LEGACY_COORDINATE'::character varying",
              },
            ],
          };
        }
        return { rows: [] };
      },
    };
    await assert.rejects(
      () => verifyMigration0018Integrity(missingConstraintClient as any, expectedHash),
      /chk_places_coordinate_precision_status/
    );
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
