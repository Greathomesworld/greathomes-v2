import { cookies, headers } from 'next/headers';
import { locationIntelligenceService } from './locationIntelligenceService';
import type { DiscoveryProximityRef } from '@/src/domain/projects/services/propertyDiscoveryService';
import {
  VISITOR_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  TELEMETRY_OPT_OUT_COOKIE_NAME,
} from '@/src/domain/visitorIntelligence/validation';

/**
 * Privacy-safe metadata passed to discovery UI components.
 * NEVER contains exact latitude or longitude coordinates.
 */
export interface ServerDiscoveryProximityMeta {
  requestedMode: 'GPS' | 'APPROXIMATE';
  source: 'GPS' | 'IP_APPROXIMATE' | 'DEFAULT_KOLKATA';
  nearestLocationName: string | null;
  nearestLocationSlug: string | null;
  approximateCity: string | null;
  radiusKm: number;
  inKolkataMetro: boolean;
  accuracyMeters: number | null;
}

export interface ResolvedServerDiscoveryProximity {
  proximityRef: DiscoveryProximityRef;
  meta: ServerDiscoveryProximityMeta;
}

/**
 * Resolves proximity filtering for /buy, /rent, and /projects strictly server-side
 * when ?nearMe=true|gps|approx is present.
 *
 * Returns null immediately WITHOUT touching cookies() or headers() when nearMe is absent,
 * preserving ISR caching for standard discovery requests.
 */
export async function resolveServerDiscoveryProximity(params: {
  [key: string]: string | string[] | undefined;
}): Promise<ResolvedServerDiscoveryProximity | null> {
  const rawNearMe = typeof params.nearMe === 'string' ? params.nearMe.trim().toLowerCase() : '';
  const isNearMe =
    rawNearMe === 'true' || rawNearMe === '1' || rawNearMe === 'gps' || rawNearMe === 'approx';
  if (!isNearMe) {
    return null;
  }

  const preferApproximateOnly = rawNearMe === 'approx';
  const rawRadius = typeof params.radiusKm === 'string' ? Number(params.radiusKm) : NaN;
  const radiusKm =
    Number.isFinite(rawRadius) && rawRadius >= 1 && rawRadius <= 100
      ? Math.round(rawRadius)
      : 10;

  try {
    const [cookieStore, reqHeaders] = await Promise.all([cookies(), headers()]);

    const visitorId = cookieStore.get(VISITOR_COOKIE_NAME)?.value || null;
    const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value || null;
    const optOutCookie = cookieStore.get(TELEMETRY_OPT_OUT_COOKIE_NAME)?.value;
    const secGpc = reqHeaders.get('sec-gpc');
    const optedOut = optOutCookie === '1' || optOutCookie === 'true' || secGpc === '1';

    const xff = reqHeaders.get('x-forwarded-for');
    const ipAddress = xff
      ? xff.split(',')[0].trim()
      : reqHeaders.get('x-real-ip') || null;

    const resolved = await locationIntelligenceService.resolveVisitorDiscoveryReference({
      visitorId,
      sessionId,
      headers: reqHeaders,
      ipAddress,
      optedOut,
      preferApproximateOnly,
    });

    return {
      proximityRef: {
        latitude: resolved.coord.latitude,
        longitude: resolved.coord.longitude,
        radiusKm,
        source: resolved.source,
        accuracyMeters: resolved.accuracyMeters,
      },
      meta: {
        requestedMode: preferApproximateOnly ? 'APPROXIMATE' : 'GPS',
        source: resolved.source,
        nearestLocationName: resolved.nearestLocationName,
        nearestLocationSlug: resolved.nearestLocationSlug,
        approximateCity: resolved.approximateCity,
        radiusKm,
        inKolkataMetro: resolved.inKolkataMetro,
        accuracyMeters: resolved.accuracyMeters,
      },
    };
  } catch (err) {
    console.warn(
      '[ServerProximityResolver] Fallback to Kolkata metro center:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    return null;
  }
}
