import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { projectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import { nearbyPlaceService } from '@/src/domain/places/services/nearbyPlaceService';
import { buildProjectLocationViewModel } from '@/src/domain/projects/viewModels/projectLocationViewModel';
import { PlaceCategory } from '@/src/domain/places/entities';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const ctx = extractRequestContext(req);
  const clientIp = ctx.ipAddress || 'anonymous';
  try {
    const rateCheck = await checkRateLimit(`project_slug_nearby:${clientIp}`, 60, 60_000);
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
      NextResponse.json({ error: 'Invalid project slug' }, { status: 400 }),
      ctx.requestId
    );
  }

  const project = await projectIntelligenceService.getProjectBySlug(slug);

  if (!project) {
    return withCorrelationHeaders(
      NextResponse.json(
        { error: 'Project not found' },
        { status: 404 }
      ),
      ctx.requestId
    );
  }

  const locationVm = buildProjectLocationViewModel(project.location, null, project);

  if (
    locationVm.locationStatus === 'LOCATION_UNAVAILABLE' ||
    locationVm.latitude === null ||
    locationVm.longitude === null
  ) {
    return withCorrelationHeaders(
      NextResponse.json({
        success: true,
        hasCoordinates: false,
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        isApproximateLocation: false,
        discoveryMode: 'UNAVAILABLE',
        locationStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        routingProvider: 'NONE',
        projectName: project.name,
        projectLocation: {
          name: locationVm.name,
          latitude: null,
          longitude: null,
          coordinateSource: 'NONE',
          locationStatus: 'LOCATION_UNAVAILABLE',
        },
        message: 'Project location coordinates are unavailable.',
        disclosureMessage: 'Project location coordinates are unavailable.',
        count: 0,
        data: [],
      }),
      ctx.requestId
    );
  }

  const searchParams = req.nextUrl.searchParams;
  const categoryStr = searchParams.get('category');
  const radiusStr = searchParams.get('radius');
  const limitStr = searchParams.get('limit');

  const rawRadius = radiusStr ? parseFloat(radiusStr) : 35;
  const radiusKm = Math.min(35, Math.max(0.5, isNaN(rawRadius) ? 35 : rawRadius));

  const rawLimit = limitStr ? parseInt(limitStr, 10) : 18;
  const limit = Math.min(30, Math.max(1, isNaN(rawLimit) ? 18 : rawLimit));

  const category = categoryStr ? (categoryStr.toUpperCase() as PlaceCategory) : undefined;
  const isVerifiedOrigin =
    locationVm.hasVerifiedProjectCoordinates &&
    locationVm.locationStatus === 'VERIFIED_PROJECT_LOCATION';

  const connectivity = await nearbyPlaceService.getProjectNearbyConnectivity(
    {
      projectId: project.id,
      projectSlug: project.slug,
      projectName: project.name,
      projectLatitude: project.projectLatitude,
      projectLongitude: project.projectLongitude,
      latitude: locationVm.latitude,
      longitude: locationVm.longitude,
      locationStatus: locationVm.locationStatus,
      coordinateSource: locationVm.coordinateSource,
      hasVerifiedProjectCoordinates: locationVm.hasVerifiedProjectCoordinates,
      location: project.location,
    },
    {
      radiusKm,
      limit,
      category,
      useMatrixApi: isVerifiedOrigin,
      allowRoadRouting: isVerifiedOrigin,
      overallDeadlineMs: 3000,
    }
  );

  const response = NextResponse.json({
    success: true,
    hasCoordinates: locationVm.hasValidCoordinates,
    hasVerifiedProjectCoordinates: isVerifiedOrigin,
    canComputeExactProjectDistance: connectivity.canComputeExactProjectDistance,
    isApproximateLocation: !isVerifiedOrigin,
    discoveryMode: connectivity.discoveryMode,
    locationStatus: locationVm.locationStatus,
    coordinateSource: locationVm.coordinateSource,
    routingProvider: connectivity.routingProvider,
    attribution: connectivity.attribution,
    disclosureMessage: connectivity.disclosureMessage,
    message: connectivity.disclosureMessage,
    projectName: project.name,
    projectLocation: {
      name: locationVm.name,
      latitude: locationVm.latitude,
      longitude: locationVm.longitude,
      coordinateSource: locationVm.coordinateSource,
      locationStatus: locationVm.locationStatus,
    },
    count: connectivity.places.length,
    data: connectivity.places,
  });

  response.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return withCorrelationHeaders(response, ctx.requestId);
}

