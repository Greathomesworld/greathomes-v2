import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyCustomerAuth } from '@/src/domain/customer/customerAuth';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { GPS_MOVEMENT_POLICY } from '@/src/domain/locationIntelligence/entities';
import { setVisitorSessionCookies } from '@/src/domain/visitorIntelligence/validation';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TriggerContextEnum = z.enum([
  'FIRST_VISIT_BANNER',
  'SEARCH_BAR',
  'FIND_NEAR_ME',
  'NEARBY_PAGE',
  'DISCOVERY_FILTER',
  'PROJECT_DETAIL',
  'ACCOUNT_PREFERENCES',
  'SESSION_WATCH',
]);

const GpsLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z
    .number()
    .finite()
    .min(0)
    .max(GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS)
    .optional()
    .nullable(),
  consentGranted: z.literal(true),
  triggerContext: TriggerContextEnum.optional(),
  pagePath: z.string().trim().max(300).optional(),
  expectedVisitorId: z.string().trim().max(64).optional().nullable(),
  expectedSessionId: z.string().trim().max(64).optional().nullable(),
  expectedCustomerId: z.string().trim().max(64).optional().nullable(),
});

export async function POST(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  const rateLimitKey = `location_gps_post_${ipAddress || 'anonymous'}`;
  try {
    const rateLimitResult = await checkRateLimit(rateLimitKey, 30, 60_000);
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

    const rawText = await req.text();
    if (rawText.length > 4096) {
      const response = NextResponse.json(
        { success: false, error: 'Payload size exceeds allowed limit.' },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    let rawBody: unknown;
    try {
      rawBody = rawText ? JSON.parse(rawText) : {};
    } catch {
      const response = NextResponse.json(
        { success: false, error: 'Invalid JSON payload.' },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const parsed = GpsLocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      const accuracyIssue = parsed.error.issues.find((i) => i.path.includes('accuracyMeters'));
      const errorMsg = accuracyIssue
        ? `GPS accuracy must be within ${GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS} meters.`
        : 'Explicit GPS consent and valid geographic coordinates are required.';
      const response = NextResponse.json(
        {
          success: false,
          error: errorMsg,
        },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    let authenticatedCustomerId: string | null = null;
    try {
      const auth = await verifyCustomerAuth(req);
      if (auth.authorized && auth.customerId) {
        authenticatedCustomerId = auth.customerId;
      }
    } catch {
      // Proceed as anonymous visitor
    }

    const safePagePath =
      parsed.data.pagePath && parsed.data.pagePath.startsWith('/')
        ? parsed.data.pagePath
        : '/nearby';

    const result = await locationIntelligenceService.recordExplicitGpsLocation({
      req,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      accuracyMeters: parsed.data.accuracyMeters ?? null,
      consentGranted: parsed.data.consentGranted,
      triggerContext: parsed.data.triggerContext || 'FIND_NEAR_ME',
      customerId: authenticatedCustomerId,
      ipAddress,
      pagePath: safePagePath,
      expectedVisitorId: parsed.data.expectedVisitorId ?? null,
      expectedSessionId: parsed.data.expectedSessionId ?? null,
      expectedCustomerId:
        parsed.data.expectedCustomerId !== undefined
          ? parsed.data.expectedCustomerId
          : undefined,
    });

    if (!result.accepted) {
      const isConflict =
        result.rejectedReason === 'SESSION_MISMATCH' ||
        result.rejectedReason === 'IDENTITY_CONFLICT' ||
        result.rejectedReason === 'WATCH_SESSION_INACTIVE';
      const response = NextResponse.json(
        {
          success: false,
          code: result.rejectedReason || 'REJECTED',
          error: result.error || 'Unable to record GPS location.',
        },
        { status: isConflict ? 409 : 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const response = NextResponse.json(
      {
        success: true,
        data: {
          accepted: true,
          throttled: Boolean(result.throttled),
          visitorId: result.visitorId,
          sessionId: result.sessionId,
          movementDeltaKm: result.movementDeltaKm,
          isSignificantMove: result.isSignificantMove,
          nearestMicroMarket: result.nearestMicroMarket,
          inKolkataMetro: result.inKolkataMetro,
        },
      },
      { status: 200 }
    );
    response.headers.set('Cache-Control', 'no-store');
    setVisitorSessionCookies(response, result.visitorId, result.sessionId);
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Location:GPS:POST] Unexpected error:', error?.message || 'Unknown error');
    const response = NextResponse.json(
      { success: false, error: 'Failed to process GPS location.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
