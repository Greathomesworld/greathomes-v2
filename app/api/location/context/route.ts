import { NextRequest, NextResponse } from 'next/server';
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

export async function GET(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  const rateLimitKey = `location_context_get_${ipAddress || 'anonymous'}`;
  try {
    const rateLimitResult = await checkRateLimit(rateLimitKey, 90, 60_000);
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

    let authenticatedCustomerId: string | null = null;
    try {
      const auth = await verifyCustomerAuth(req);
      if (auth.authorized && auth.customerId) {
        authenticatedCustomerId = auth.customerId;
      }
    } catch {
      // Proceed as anonymous visitor
    }

    const result = await locationIntelligenceService.getPublicLocationContext({
      req,
      customerId: authenticatedCustomerId,
      ipAddress,
    });

    const response = NextResponse.json({
      success: true,
      data: result.context,
    });
    response.headers.set('Cache-Control', 'no-store');

    if (result.shouldSetCookies && !result.context.optedOut) {
      setVisitorSessionCookies(response, result.visitorId, result.sessionId);
    }

    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Location:Context:GET] Unexpected error:', error?.message || 'Unknown error');
    const response = NextResponse.json(
      { success: false, error: 'Unable to load location context.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
