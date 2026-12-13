import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { projectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import { buildProjectLocationViewModel } from '@/src/domain/projects/viewModels/projectLocationViewModel';
import { placeRepository } from '@/src/infrastructure/repositories/placeProvider';
import {
  getPlaceCoordinatePrecisionMeta,
  isEligibleOperationalPlace,
  isExactEntranceToEntrancePair,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';
import {
  roadRoutingService,
  buildExternalDirectionsUrl,
} from '@/src/domain/places/routing/roadRoutingService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * Tier 2 On-Demand Route Geometry API
 * GET /api/projects/slug/[slug]/route?placeId=<uuid>
 *
 * Fetches road-following GeoJSON LineString geometry ONLY when a user clicks "View Route".
 * Strictly enforces VERIFIED_PROJECT_LOCATION origins, operational POIs, and coordinate
 * precision governance (blocking CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW).
 * Never fabricates a straight line as a driving route when routing is unavailable.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const ctx = extractRequestContext(req);
  const clientIp = ctx.ipAddress || 'anonymous';

  try {
    const rateCheck = await checkRateLimit(`project_slug_route_geom:${clientIp}`, 45, 60_000);
    if (!rateCheck.allowed) {
      return createRateLimitResponse(ctx.requestId, rateCheck);
    }
  } catch (err) {
    if (isRateLimitUnavailableError(err)) {
      return createRateLimitUnavailableResponse(ctx.requestId);
    }
    throw err;
  }

  await ensureSeedData();

  const { slug } = await context.params;
  if (!slug || slug.trim().length === 0 || slug.length > 120) {
    return withCorrelationHeaders(
      NextResponse.json({ error: 'Invalid project slug.' }, { status: 400 }),
      ctx.requestId
    );
  }

  const placeId = req.nextUrl.searchParams.get('placeId')?.trim();
  if (!placeId || placeId.length > 100) {
    return withCorrelationHeaders(
      NextResponse.json({ error: 'Missing or invalid placeId parameter.' }, { status: 400 }),
      ctx.requestId
    );
  }

  const [project, place] = await Promise.all([
    projectIntelligenceService.getProjectBySlug(slug),
    placeRepository.findById(placeId),
  ]);

  if (!project) {
    return withCorrelationHeaders(
      NextResponse.json({ error: 'Project not found.' }, { status: 404 }),
      ctx.requestId
    );
  }

  const destinationPrecisionStatus = place
    ? resolvePlaceCoordinatePrecisionStatus(place.coordinatePrecisionStatus)
    : null;
  const precisionMeta = destinationPrecisionStatus
    ? getPlaceCoordinatePrecisionMeta(destinationPrecisionStatus)
    : null;

  if (
    !place ||
    !precisionMeta ||
    !precisionMeta.allowTier2RouteGeometry ||
    !isEligibleOperationalPlace(place)
  ) {
    return withCorrelationHeaders(
      NextResponse.json(
        {
          error: 'Eligible operational destination landmark not found.',
          isRoadRouteAvailable: false,
          geometry: null,
          externalDirectionsUrl: null,
        },
        { status: 404 }
      ),
      ctx.requestId
    );
  }

  const locationVm = buildProjectLocationViewModel(project.location, null, project);

  if (
    !locationVm.hasVerifiedProjectCoordinates ||
    locationVm.locationStatus !== 'VERIFIED_PROJECT_LOCATION' ||
    locationVm.latitude === null ||
    locationVm.longitude === null
  ) {
    const isUnverified = locationVm.locationStatus === 'UNVERIFIED_COORDINATES';
    const isApproximate = locationVm.locationStatus === 'APPROXIMATE_LOCATION';
    return withCorrelationHeaders(
      NextResponse.json(
        {
          success: false,
          routeStatus: isUnverified
            ? 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE'
            : isApproximate
              ? 'ORIGIN_APPROXIMATE_NOT_ELIGIBLE'
              : 'ORIGIN_UNAVAILABLE',
          isRoadRouteAvailable: false,
          geometry: null,
          externalDirectionsUrl: null,
          destinationCoordinatePrecisionStatus: destinationPrecisionStatus,
          destinationPrecisionLabel: precisionMeta.badgeLabel,
          isExactEntranceToEntrance: false,
          disclosureMessage: isUnverified
            ? 'Project coordinates are awaiting verification; driving routes cannot be plotted until coordinates are verified.'
            : 'Exact project coordinates are pending verification; driving routes cannot be plotted from approximate locality centres.',
        },
        { status: 200 }
      ),
      ctx.requestId
    );
  }

  const routeResult = await roadRoutingService.getProjectRouteGeometry(
    {
      projectId: project.id,
      projectSlug: project.slug,
      projectName: project.name,
      projectLatitude: locationVm.latitude,
      projectLongitude: locationVm.longitude,
      latitude: locationVm.latitude,
      longitude: locationVm.longitude,
      locationStatus: 'VERIFIED_PROJECT_LOCATION',
      coordinateSource: 'PROJECT',
      hasVerifiedProjectCoordinates: true,
      location: project.location,
    },
    {
      destinationId: place.id,
      name: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      coordinatePrecisionStatus: destinationPrecisionStatus!,
    },
    { timeoutMs: 3500 }
  );

  const externalDirectionsUrl = precisionMeta.allowExternalDirections
    ? (routeResult.externalDirectionsUrl ??
      buildExternalDirectionsUrl(
        { latitude: locationVm.latitude, longitude: locationVm.longitude },
        { latitude: place.latitude, longitude: place.longitude }
      ))
    : null;

  const isExactEntranceToEntrance = isExactEntranceToEntrancePair(
    'VERIFIED_PROJECT_LOCATION',
    destinationPrecisionStatus
  );

  const response = NextResponse.json({
    success: true,
    project: {
      id: project.id,
      slug: project.slug,
      name: project.name,
      latitude: locationVm.latitude,
      longitude: locationVm.longitude,
    },
    destination: {
      id: place.id,
      name: place.name,
      category: place.category,
      categoryDisplay: place.categoryDisplay,
      latitude: place.latitude,
      longitude: place.longitude,
      locality: place.locality ?? null,
      coordinatePrecisionStatus: destinationPrecisionStatus,
    },
    destinationCoordinatePrecisionStatus: destinationPrecisionStatus,
    destinationPrecisionLabel: precisionMeta.badgeLabel,
    isExactEntranceToEntrance,
    isRoadRouteAvailable: routeResult.isRoadRouteAvailable && Boolean(routeResult.geometry),
    routeStatus: routeResult.routeStatus,
    distanceMetric: routeResult.distanceMetric,
    provider: routeResult.provider,
    routeDistanceKm: routeResult.routeDistanceKm,
    formattedRouteDistance: routeResult.formattedRouteDistance,
    estimatedDurationMinutes: routeResult.estimatedDurationMinutes,
    formattedDuration: routeResult.formattedDuration,
    geodesicDistanceKm: routeResult.geodesicDistanceKm,
    formattedGeodesicDistance: routeResult.formattedGeodesicDistance,
    geometry: routeResult.geometry,
    externalDirectionsUrl,
    attribution: routeResult.attribution,
    disclosureMessage: routeResult.disclosureMessage ?? precisionMeta.routeDisclosure,
    cacheStatus: routeResult.cache.status,
  });

  if (routeResult.isRoadRouteAvailable && routeResult.geometry) {
    response.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  }

  return withCorrelationHeaders(response, ctx.requestId);
}
