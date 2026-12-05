import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { extractCookiesFromRequest, isOptedOutRequest } from '@/src/domain/visitorIntelligence/validation';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_MODES = new Set(['ALL', 'PROJECTS', 'RESALE', 'RENTAL']);
const VALID_SORTS = new Set(['NEAREST', 'PRICE_ASC', 'PRICE_DESC']);

export async function GET(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  const rateLimitKey = `discovery_nearby_get_${ipAddress || 'anonymous'}`;
  try {
    const rateLimitResult = await checkRateLimit(rateLimitKey, 60, 60_000);
    if (!rateLimitResult.allowed) {
      return createRateLimitResponse(requestId, rateLimitResult);
    }
  } catch (err) {
    if (isRateLimitUnavailableError(err)) {
      return createRateLimitUnavailableResponse(requestId);
    }
    throw err;
  }

  try {
    await ensureSeedData();
    const { searchParams } = new URL(req.url);

    const nearMeRaw = (searchParams.get('nearMe') || '').toLowerCase();
    const useSessionNearMe = nearMeRaw === 'true' || nearMeRaw === '1' || nearMeRaw === 'gps' || nearMeRaw === 'approx';
    const preferApproximateOnly = nearMeRaw === 'approx';

    const latRaw = searchParams.get('lat');
    const lngRaw = searchParams.get('lng');
    const locationSlugRaw = searchParams.get('locationSlug');
    const radiusRaw = searchParams.get('radiusKm');
    const modeRaw = (searchParams.get('mode') || 'ALL').toUpperCase();
    const limitRaw = searchParams.get('limit');
    const sortRaw = (searchParams.get('sort') || 'NEAREST').toUpperCase();
    const bhkRaw = searchParams.get('bedroomCount') || searchParams.get('bhk');
    const minPriceRaw = searchParams.get('minPrice');
    const maxPriceRaw = searchParams.get('maxPrice');
    const propertyTypeRaw = searchParams.get('propertyType');

    let latitude = latRaw !== null && latRaw !== '' ? Number(latRaw) : undefined;
    let longitude = lngRaw !== null && lngRaw !== '' ? Number(lngRaw) : undefined;
    let sourceOverride: 'GPS' | 'IP_APPROXIMATE' | 'MICRO_MARKET' | 'DEFAULT_KOLKATA' | undefined;
    let accuracyMeters: number | null = null;
    let approximateCity: string | null = null;

    const locationSlug =
      locationSlugRaw && /^[a-z0-9-]{1,120}$/i.test(locationSlugRaw.trim())
        ? locationSlugRaw.trim().toLowerCase()
        : null;

    // Resolve active session GPS or IP-derived approximate reference strictly server-side
    // so browsers never pass raw GPS coordinates in URLs or query parameters.
    if (useSessionNearMe && !locationSlug && latitude === undefined && longitude === undefined) {
      const cookies = extractCookiesFromRequest(req);
      const optedOut = isOptedOutRequest(req);
      const resolved = await locationIntelligenceService.resolveVisitorDiscoveryReference({
        visitorId: cookies.visitorId,
        sessionId: cookies.sessionId,
        headers: req.headers,
        ipAddress,
        optedOut,
        preferApproximateOnly,
      });
      latitude = resolved.coord.latitude;
      longitude = resolved.coord.longitude;
      sourceOverride = resolved.source;
      accuracyMeters = resolved.accuracyMeters;
      approximateCity = resolved.approximateCity;
    }

    const radiusKm = radiusRaw ? Math.min(Math.max(Number(radiusRaw) || 10, 1), 100) : 10;
    const limit = limitRaw ? Math.min(Math.max(Number(limitRaw) || 24, 1), 60) : 24;
    const mode = (VALID_MODES.has(modeRaw) ? modeRaw : 'ALL') as
      | 'ALL'
      | 'PROJECTS'
      | 'RESALE'
      | 'RENTAL';
    const sort = (VALID_SORTS.has(sortRaw) ? sortRaw : 'NEAREST') as
      | 'NEAREST'
      | 'PRICE_ASC'
      | 'PRICE_DESC';

    const bedroomCount = bhkRaw && Number.isFinite(Number(bhkRaw)) ? Number(bhkRaw) : undefined;
    const minPrice = minPriceRaw && Number.isFinite(Number(minPriceRaw)) ? Number(minPriceRaw) : undefined;
    const maxPrice = maxPriceRaw && Number.isFinite(Number(maxPriceRaw)) ? Number(maxPriceRaw) : undefined;

    const result = await locationIntelligenceService.discoverNearbyProperties({
      latitude,
      longitude,
      locationSlug,
      radiusKm,
      mode,
      limit,
      sourceOverride,
      accuracyMeters,
      approximateCity,
      bedroomCount,
      minPrice,
      maxPrice,
      propertyType: propertyTypeRaw || undefined,
      sort,
    });

    const response = NextResponse.json({
      success: true,
      data: result,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Discovery:Nearby:GET] Unexpected error:', error?.message || 'Unknown error');
    const response = NextResponse.json(
      { success: false, error: 'Failed to discover nearby properties.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
