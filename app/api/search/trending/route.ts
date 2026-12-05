import { NextRequest, NextResponse } from 'next/server';
import {
  getPublicTrendingSuggestions,
  type TrendingModeFilter,
} from '@/src/domain/search/trendingSearchService';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';

const VALID_MODES = new Set<TrendingModeFilter>(['ALL', 'PROJECTS', 'BUY', 'RENT']);
const PUBLIC_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=900';

/**
 * Read-only public Trending Search endpoint.
 *
 * Privacy & Caching Guarantees:
 * - No auth, no cookies read/written, no tracking, no user-specific output.
 * - Strict rate limiting with fail-closed 429/503 responses.
 * - Bounded `limit` (1..12) and validated `mode` (`ALL | PROJECTS | BUY | RENT`).
 * - Never exposes raw visitor counts, suppressed low-volume diagnostics, or raw free-text queries.
 */
export async function GET(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  // 1. Validate query parameters explicitly
  const { searchParams } = new URL(req.url);

  const rawMode = searchParams.get('mode');
  let mode: TrendingModeFilter = 'ALL';
  if (rawMode !== null && rawMode.trim() !== '') {
    const normalized = rawMode.trim().toUpperCase() as TrendingModeFilter;
    if (!VALID_MODES.has(normalized)) {
      return withCorrelationHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Invalid mode parameter. Allowed values: ALL, PROJECTS, BUY, RENT.',
          },
          { status: 400 }
        ),
        requestId
      );
    }
    mode = normalized;
  }

  const rawLimit = searchParams.get('limit');
  let limit = 6;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    if (!/^\d+$/.test(rawLimit.trim())) {
      return withCorrelationHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Invalid limit parameter. Expected an integer between 1 and 12.',
          },
          { status: 400 }
        ),
        requestId
      );
    }
    const parsedLimit = Number.parseInt(rawLimit.trim(), 10);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1 || parsedLimit > 12) {
      return withCorrelationHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Invalid limit parameter. Expected an integer between 1 and 12.',
          },
          { status: 400 }
        ),
        requestId
      );
    }
    limit = parsedLimit;
  }

  // 2. Fail-closed rate limiting (60 requests / minute per IP bucket)
  try {
    const rateLimitResult = await checkRateLimit(
      `trending_search_get_${ipAddress || 'anonymous'}`,
      60,
      60_000
    );
    if (!rateLimitResult.allowed) {
      return createRateLimitResponse(requestId, rateLimitResult);
    }
  } catch (err) {
    if (isRateLimitUnavailableError(err)) {
      return createRateLimitUnavailableResponse(requestId);
    }
    console.error('[TrendingAPI] Unexpected rate limit failure:', (err as any)?.message || err);
    return createRateLimitUnavailableResponse(requestId);
  }

  // 3. Return cached public trending suggestions (with built-in safe inventory fallback)
  const payload = await getPublicTrendingSuggestions({ mode, limit });

  const response = NextResponse.json(
    {
      success: true,
      mode: payload.mode,
      windowDays: payload.windowDays,
      source: payload.source,
      items: payload.items,
    },
    { status: 200 }
  );

  response.headers.set('Cache-Control', PUBLIC_CACHE_CONTROL);
  return withCorrelationHeaders(response, requestId);
}
