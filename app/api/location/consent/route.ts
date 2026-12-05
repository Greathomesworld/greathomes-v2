import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyCustomerAuth } from '@/src/domain/customer/customerAuth';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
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

const ConsentUpdateSchema = z.object({
  consentStatus: z.enum(['DENIED', 'REVOKED', 'NOT_ASKED']),
  triggerContext: TriggerContextEnum.optional(),
});

export async function POST(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  const rateLimitKey = `location_consent_post_${ipAddress || 'anonymous'}`;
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

    const parsed = ConsentUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      const response = NextResponse.json(
        { success: false, error: 'Valid consent status (DENIED, REVOKED, or NOT_ASKED) is required.' },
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

    const result = await locationIntelligenceService.updateGpsConsent({
      req,
      consentStatus: parsed.data.consentStatus,
      triggerContext: parsed.data.triggerContext || 'ACCOUNT_PREFERENCES',
      customerId: authenticatedCustomerId,
      ipAddress,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        consentStatus: result.consentStatus,
        clearedPreciseObservations: result.clearedPreciseObservations,
        clearedSessions: result.clearedSessions,
      },
    });
    response.headers.set('Cache-Control', 'no-store');
    setVisitorSessionCookies(response, result.visitorId, result.sessionId);
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Location:Consent:POST] Unexpected error:', error?.message || 'Unknown error');
    const response = NextResponse.json(
      { success: false, error: 'Failed to update location consent preference.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
