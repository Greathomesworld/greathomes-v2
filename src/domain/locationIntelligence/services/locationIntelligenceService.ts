import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import {
  AdminLocationIntelligenceOverviewDto,
  AdminLocationObservationDto,
  CustomerLocationIntelligenceDto,
  GPS_MOVEMENT_POLICY,
  LOCATION_RETENTION_POLICY,
  LocationConsentStatus,
  LocationRetentionRunEntity,
  LocationTriggerContext,
  NearbyDiscoveryResultDto,
  NearbyPropertyItemDto,
  PublicVisitorLocationContextDto,
  VisitorLocationEntity,
} from '../entities.ts';
import {
  calculateDistanceKm,
  CanonicalCorridorPoint,
  findNearestMicroMarket,
  formatAccuracyAwareDistanceKm,
  isWithinKolkataMetro,
  KOLKATA_METRO_CENTER,
  resolveLocationCoordinate,
  validateCoordinates,
} from '../geoMath.ts';
import { resolveIpOriginFromRequest } from '../ipGeoResolver.ts';
import { locationIntelligenceRepository } from '../repositories/locationIntelligenceRepository.ts';
import { visitorIntelligenceRepository } from '../../visitorIntelligence/repositories/visitorIntelligenceRepository.ts';
import { customerInterestRepository } from '../../visitorIntelligence/repositories/customerInterestRepository.ts';
import { linkVisitorIdentityToCustomer } from '../../visitorIntelligence/services/identityLinkingService.ts';
import {
  extractCookiesFromRequest,
  hashVisitorIp,
  isOptedOutRequest,
  normalizeBrowserFamily,
  normalizeDeviceClass,
} from '../../visitorIntelligence/validation.ts';
import { projectRepository, projectMediaRepository } from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { resaleListingRepository } from '../../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../../projects/repositories/rentalRepository.ts';
import { normalizeMediaPublicUrl } from '../../../lib/mediaUtils.ts';

export interface LocationStaffViewerContext {
  staffId: string;
  role: string;
  canViewPreciseCoordinates: boolean;
}

const EXCLUDED_CORRIDOR_TYPES = new Set(['STATE', 'CITY', 'DISTRICT']);

function formatIndianPriceCompact(amount?: number | null, suffix = ''): string {
  if (amount === undefined || amount === null || Number.isNaN(amount) || amount <= 0) {
    return 'Price on Request';
  }
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr${suffix}`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(1).replace(/\.0$/, '')} L${suffix}`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}${suffix}`;
}

function formatStatusLabel(status?: string | null): string {
  if (!status) return 'Verified';
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function mapObservationForStaff(
  obs: VisitorLocationEntity,
  canViewPreciseCoordinates: boolean
): AdminLocationObservationDto {
  const hasStoredPrecise = obs.preciseLatitude !== null && obs.preciseLongitude !== null;
  return {
    id: obs.id,
    visitorId: obs.visitorId,
    sessionId: obs.sessionId,
    customerId: obs.customerId,
    sourceType: obs.sourceType,
    consentState: obs.consentState,
    countryCode: obs.countryCode,
    countryName: obs.countryName,
    regionName: obs.regionName,
    city: obs.city,
    timezone: obs.timezone,
    nearestLocationName: obs.nearestLocationName,
    nearestDistanceKm: obs.nearestDistanceKm,
    movementDeltaKm: obs.movementDeltaKm,
    isSignificantMove: obs.isSignificantMove,
    preciseLatitude: canViewPreciseCoordinates ? obs.preciseLatitude : null,
    preciseLongitude: canViewPreciseCoordinates ? obs.preciseLongitude : null,
    accuracyMeters: canViewPreciseCoordinates ? obs.accuracyMeters : null,
    preciseRedacted: hasStoredPrecise && !canViewPreciseCoordinates,
    observedAt: obs.observedAt.toISOString(),
  };
}

export class LocationIntelligenceService {
  private async getCanonicalCorridors(): Promise<CanonicalCorridorPoint[]> {
    try {
      const allLocations = await locationRepository.findAll();
      const points: CanonicalCorridorPoint[] = [];
      for (const loc of allLocations) {
        if (EXCLUDED_CORRIDOR_TYPES.has(String((loc as any).type || '').toUpperCase())) {
          continue;
        }
        const coord = resolveLocationCoordinate(loc as any);
        if (!coord) continue;
        points.push({
          id: loc.id,
          name: loc.name,
          slug: loc.slug,
          latitude: coord.latitude,
          longitude: coord.longitude,
        });
      }
      return points;
    } catch {
      return [];
    }
  }

  /**
   * Ensures parent `visitors` and `visitor_sessions` rows exist so foreign keys
   * in PostgreSQL (`visitor_locations`, `visitor_location_consents`, `visitor_location_sessions`)
   * are always satisfied cleanly.
   */
  private async ensureVisitorAndSessionExist(params: {
    req: Request | NextRequest;
    visitorId: string;
    sessionId: string;
    customerId?: string | null;
    ipAddress?: string | null;
    pagePath?: string;
  }): Promise<void> {
    const userAgent = params.req.headers.get('user-agent');
    const deviceClass = normalizeDeviceClass(userAgent);
    const browserFamily = normalizeBrowserFamily(userAgent);
    const ipHash = hashVisitorIp(params.ipAddress);

    await visitorIntelligenceRepository.upsertVisitor({
      id: params.visitorId,
      customerId: params.customerId ?? null,
      landingPath: params.pagePath || '/',
      deviceClass,
      browserFamily,
      ipHash,
      incrementSessionCount: false,
    });

    await visitorIntelligenceRepository.upsertSession({
      id: params.sessionId,
      visitorId: params.visitorId,
      customerId: params.customerId ?? null,
      entryPath: params.pagePath || '/',
      exitPath: params.pagePath || '/',
      deviceClass,
      browserFamily,
      ipHash,
      incrementPageViews: false,
      incrementEvents: false,
    });
  }

  /**
   * Passively captures IP/Edge approximate geographic origin once per session.
   * - Zero external IP API calls (Vercel/Cloudflare edge headers + local fallback only).
   * - Never stores raw IP addresses or precise GPS coordinates.
   * - Respects DNT / GPC / first-party telemetry opt-out.
   */
  async captureIpOriginForSession(params: {
    req: Request | NextRequest;
    visitorId: string;
    sessionId: string;
    customerId?: string | null;
    ipAddress?: string | null;
  }): Promise<{ captured: boolean; skippedReason?: string }> {
    if (isOptedOutRequest(params.req)) {
      return { captured: false, skippedReason: 'OPTED_OUT' };
    }

    const existingSession = await locationIntelligenceRepository.findLocationSession(
      params.sessionId
    );
    if (existingSession && existingSession.originSourceType) {
      return { captured: false, skippedReason: 'ALREADY_CAPTURED_FOR_SESSION' };
    }

    const resolved = resolveIpOriginFromRequest(params.req.headers, params.ipAddress);
    if (!resolved || (resolved.isLocalNetwork && !resolved.city && !resolved.countryCode)) {
      return { captured: false, skippedReason: 'LOCAL_OR_UNAVAILABLE_ORIGIN' };
    }

    const ipHash = hashVisitorIp(params.ipAddress);
    let nearest: { id: string; name: string; slug: string; distanceKm: number } | null = null;
    if (resolved.approxLatitude !== null && resolved.approxLongitude !== null) {
      const approxCoord = {
        latitude: resolved.approxLatitude,
        longitude: resolved.approxLongitude,
      };
      if (isWithinKolkataMetro(approxCoord)) {
        const corridors = await this.getCanonicalCorridors();
        nearest = findNearestMicroMarket(approxCoord, corridors);
      }
    }

    const latestConsent = await locationIntelligenceRepository.getLatestConsentByVisitor(
      params.visitorId
    );
    const consentState: LocationConsentStatus = latestConsent?.consentStatus || 'NOT_ASKED';

    await locationIntelligenceRepository.recordLocationObservation({
      visitorId: params.visitorId,
      sessionId: params.sessionId,
      customerId: params.customerId ?? null,
      sourceType: resolved.sourceType,
      sourceHeader: resolved.sourceHeader,
      consentState,
      countryCode: resolved.countryCode,
      countryName: resolved.countryName,
      regionCode: resolved.regionCode,
      regionName: resolved.regionName,
      city: resolved.city,
      postalCode: resolved.postalCode,
      timezone: resolved.timezone,
      approxLatitude: resolved.approxLatitude,
      approxLongitude: resolved.approxLongitude,
      preciseLatitude: null,
      preciseLongitude: null,
      accuracyMeters: null,
      nearestLocationId: nearest?.id ?? null,
      nearestLocationName: nearest?.name ?? null,
      nearestDistanceKm: nearest?.distanceKm ?? null,
      ipHash,
    });

    await locationIntelligenceRepository.upsertLocationSession({
      sessionId: params.sessionId,
      visitorId: params.visitorId,
      customerId: params.customerId ?? null,
      originCountryCode: resolved.countryCode,
      originCountryName: resolved.countryName,
      originRegionName: resolved.regionName,
      originCity: resolved.city,
      originTimezone: resolved.timezone,
      originSourceType: resolved.sourceType,
      originLatitude: resolved.approxLatitude,
      originLongitude: resolved.approxLongitude,
      nearestLocationId: nearest?.id ?? null,
      nearestLocationName: nearest?.name ?? null,
      nearestDistanceKm: nearest?.distanceKm ?? null,
    });

    try {
      await visitorIntelligenceRepository.recordEvent({
        visitorId: params.visitorId,
        sessionId: params.sessionId,
        customerId: params.customerId ?? null,
        eventType: 'LOCATION_IP_CAPTURED',
        pagePath: '/',
        entityType: nearest?.id ? 'LOCATION' : 'PAGE',
        entityId: nearest?.id ?? null,
        entitySlug: nearest?.slug ?? null,
        clientEventId: `LOCATION_IP_CAPTURED:${params.sessionId}`,
        metadata: {
          sourceType: resolved.sourceType,
          city: resolved.city,
          countryCode: resolved.countryCode,
          nearestLocationName: nearest?.name ?? null,
          nearestDistanceKm: nearest?.distanceKm ?? null,
        },
      });
    } catch {
      // Non-blocking telemetry
    }

    return { captured: true };
  }

  /**
   * Immediately closes active GPS sharing sessions during customer logout or identity reset
   * without deleting historical observations owned by the logged-out customer.
   */
  async closeActiveGpsSessionsForLogout(
    visitorId: string | null | undefined,
    sessionId?: string | null
  ): Promise<{ closedSessions: number }> {
    if (!visitorId && !sessionId) {
      return { closedSessions: 0 };
    }
    return locationIntelligenceRepository.closeActiveGpsSessions(
      visitorId || '',
      sessionId ?? null
    );
  }

  /**
   * Records explicit, user-consented browser GPS location ("Find properties near me" or active watch).
   * - Strictly requires explicit `consentGranted: true`.
   * - Rejects invalid coordinates, Null Island (0,0), and coarse/noisy readings (> 2000m accuracy).
   * - Throttles noisy redundant updates (< 30s AND < 0.25 km movement).
   * - Detects significant session movement (>= 1.5 km).
   */
  async recordExplicitGpsLocation(params: {
    req: Request | NextRequest;
    latitude: unknown;
    longitude: unknown;
    accuracyMeters?: unknown;
    consentGranted: boolean;
    triggerContext?: LocationTriggerContext;
    customerId?: string | null;
    ipAddress?: string | null;
    pagePath?: string;
    expectedVisitorId?: string | null;
    expectedSessionId?: string | null;
    expectedCustomerId?: string | null;
  }): Promise<{
    accepted: boolean;
    throttled?: boolean;
    error?: string;
    rejectedReason?:
      | 'OPTED_OUT'
      | 'CONSENT_REQUIRED'
      | 'INVALID_COORDINATES'
      | 'ACCURACY_EXCEEDED'
      | 'SESSION_MISMATCH'
      | 'IDENTITY_CONFLICT'
      | 'WATCH_SESSION_INACTIVE';
    cookiesRotated?: boolean;
    visitorId: string;
    sessionId: string;
    movementDeltaKm: number | null;
    isSignificantMove: boolean;
    nearestMicroMarket: {
      id: string;
      name: string;
      slug: string;
      distanceKm: number;
    } | null;
    inKolkataMetro: boolean;
  }> {
    const cookies = extractCookiesFromRequest(params.req);
    const triggerContext = params.triggerContext || 'FIND_NEAR_ME';
    const isWatchUpdate = triggerContext === 'SESSION_WATCH';
    const effectiveCustomerId = params.customerId || null;

    let visitorId = cookies.visitorId || crypto.randomUUID();
    let sessionId = cookies.sessionId || crypto.randomUUID();
    let cookiesRotated = false;

    const reject = (
      error: string,
      rejectedReason:
        | 'OPTED_OUT'
        | 'CONSENT_REQUIRED'
        | 'INVALID_COORDINATES'
        | 'ACCURACY_EXCEEDED'
        | 'SESSION_MISMATCH'
        | 'IDENTITY_CONFLICT'
        | 'WATCH_SESSION_INACTIVE'
    ) => ({
      accepted: false as const,
      error,
      rejectedReason,
      cookiesRotated: false,
      visitorId,
      sessionId,
      movementDeltaKm: null,
      isSignificantMove: false,
      nearestMicroMarket: null,
      inKolkataMetro: false,
    });

    if (isOptedOutRequest(params.req)) {
      return reject('Location tracking is paused while privacy opt-out is enabled.', 'OPTED_OUT');
    }

    if (params.consentGranted !== true) {
      return reject(
        'Explicit GPS consent is required before recording precise coordinates.',
        'CONSENT_REQUIRED'
      );
    }

    // Server-side stale/mismatched client binding check (prevents shared-device or post-logout watch bleed)
    if (
      params.expectedVisitorId &&
      cookies.visitorId &&
      params.expectedVisitorId !== cookies.visitorId
    ) {
      return reject(
        'Location session expired because browser visitor identity changed.',
        'SESSION_MISMATCH'
      );
    }
    if (
      params.expectedSessionId &&
      cookies.sessionId &&
      params.expectedSessionId !== cookies.sessionId
    ) {
      return reject(
        'Location session expired because active browsing session rotated.',
        'SESSION_MISMATCH'
      );
    }
    if (
      params.expectedCustomerId !== undefined &&
      (params.expectedCustomerId || null) !== effectiveCustomerId
    ) {
      return reject(
        'Location session rejected because authenticated customer identity changed.',
        'IDENTITY_CONFLICT'
      );
    }

    if (isWatchUpdate && (!cookies.visitorId || !cookies.sessionId)) {
      return reject(
        'Active visitor and session cookies are required for background GPS updates.',
        'SESSION_MISMATCH'
      );
    }

    const coord = validateCoordinates(params.latitude, params.longitude);
    if (!coord) {
      return reject('Invalid geographic coordinates provided.', 'INVALID_COORDINATES');
    }

    const parsedAccuracy =
      params.accuracyMeters !== undefined && params.accuracyMeters !== null
        ? Math.round(Number(params.accuracyMeters))
        : null;
    if (
      parsedAccuracy !== null &&
      (!Number.isFinite(parsedAccuracy) ||
        parsedAccuracy < 0 ||
        parsedAccuracy > GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS)
    ) {
      return reject(
        `GPS accuracy must be between 0 and ${GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS} meters.`,
        'ACCURACY_EXCEEDED'
      );
    }

    // Enforce shared-device identity isolation BEFORE mutating any visitor/location records
    const [existingVisitor, existingVisitorSession] = await Promise.all([
      visitorIntelligenceRepository.findVisitorById(visitorId),
      visitorIntelligenceRepository.findSessionById(sessionId),
    ]);

    if (
      existingVisitor &&
      existingVisitor.customerId &&
      existingVisitor.customerId !== effectiveCustomerId
    ) {
      if (isWatchUpdate) {
        return reject(
          'Stale GPS watcher rejected: visitor identity belongs to a different customer.',
          'IDENTITY_CONFLICT'
        );
      }
      // Explicit user action on a shared device with stale cookie -> isolate into fresh visitor & session
      visitorId = crypto.randomUUID();
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
    } else if (
      existingVisitorSession &&
      (existingVisitorSession.visitorId !== visitorId ||
        (existingVisitorSession.customerId &&
          existingVisitorSession.customerId !== effectiveCustomerId))
    ) {
      if (isWatchUpdate) {
        return reject(
          'Stale GPS watcher rejected: session belongs to another identity.',
          'IDENTITY_CONFLICT'
        );
      }
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
    }

    const [previousConsent, existingSession] = await Promise.all([
      locationIntelligenceRepository.getLatestConsentByVisitor(visitorId),
      locationIntelligenceRepository.findLocationSession(sessionId),
    ]);

    // Existing location session must also belong to this visitor & customer
    if (
      existingSession &&
      (existingSession.visitorId !== visitorId ||
        (existingSession.customerId && existingSession.customerId !== effectiveCustomerId))
    ) {
      if (isWatchUpdate) {
        return reject(
          'Stale GPS watcher rejected: location session identity mismatch.',
          'IDENTITY_CONFLICT'
        );
      }
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
    }

    // Background SESSION_WATCH updates strictly require active GRANTED consent AND an active gpsShared session
    if (isWatchUpdate) {
      if (!previousConsent || previousConsent.consentStatus !== 'GRANTED') {
        return reject(
          'GPS watch update rejected because active GPS consent is not granted.',
          'WATCH_SESSION_INACTIVE'
        );
      }
      if (!existingSession || !existingSession.gpsShared || existingSession.visitorId !== visitorId) {
        return reject(
          'GPS watch update rejected because GPS sharing session is no longer active.',
          'WATCH_SESSION_INACTIVE'
        );
      }
    }

    await this.ensureVisitorAndSessionExist({
      req: params.req,
      visitorId,
      sessionId,
      customerId: effectiveCustomerId,
      ipAddress: params.ipAddress,
      pagePath: params.pagePath || '/nearby',
    });

    // If authenticated customer is linking a previously anonymous visitor during GPS grant,
    // execute canonical atomic visitor + location linking with conflict protection (P0-3).
    if (effectiveCustomerId) {
      const linkRes = await linkVisitorIdentityToCustomer(visitorId, effectiveCustomerId);
      if (linkRes.conflictDifferentCustomer) {
        if (isWatchUpdate) {
          return reject(
            'GPS watch update rejected due to concurrent customer identity conflict.',
            'IDENTITY_CONFLICT'
          );
        }
        visitorId = crypto.randomUUID();
        sessionId = crypto.randomUUID();
        cookiesRotated = true;
        await this.ensureVisitorAndSessionExist({
          req: params.req,
          visitorId,
          sessionId,
          customerId: effectiveCustomerId,
          ipAddress: params.ipAddress,
          pagePath: params.pagePath || '/nearby',
        });
      }
    }

    const corridors = await this.getCanonicalCorridors();
    const nearest = findNearestMicroMarket(coord, corridors);
    const inKolkata = isWithinKolkataMetro(coord);

    const activeLocSession = cookiesRotated
      ? null
      : existingSession;
    const now = new Date();
    let movementDeltaKm: number | null = null;
    let isSignificantMove = false;

    if (
      activeLocSession?.latestGpsLatitude !== null &&
      activeLocSession?.latestGpsLatitude !== undefined &&
      activeLocSession?.latestGpsLongitude !== null &&
      activeLocSession?.latestGpsLongitude !== undefined
    ) {
      movementDeltaKm = calculateDistanceKm(
        {
          latitude: activeLocSession.latestGpsLatitude,
          longitude: activeLocSession.latestGpsLongitude,
        },
        coord
      );

      const elapsedMs = activeLocSession.latestGpsObservedAt
        ? now.getTime() - activeLocSession.latestGpsObservedAt.getTime()
        : Number.MAX_SAFE_INTEGER;

      if (
        elapsedMs < GPS_MOVEMENT_POLICY.MIN_UPDATE_INTERVAL_MS &&
        movementDeltaKm < GPS_MOVEMENT_POLICY.MIN_RECORDABLE_MOVE_KM
      ) {
        return {
          accepted: true,
          throttled: true,
          cookiesRotated,
          visitorId,
          sessionId,
          movementDeltaKm,
          isSignificantMove: false,
          nearestMicroMarket: nearest,
          inKolkataMetro: inKolkata,
        };
      }

      isSignificantMove = movementDeltaKm >= GPS_MOVEMENT_POLICY.SIGNIFICANT_MOVE_KM;
    }

    const isFreshGrant = cookiesRotated || !previousConsent || previousConsent.consentStatus !== 'GRANTED';

    await locationIntelligenceRepository.upsertLocationConsent({
      visitorId,
      customerId: effectiveCustomerId,
      consentStatus: 'GRANTED',
      triggerContext,
      policyVersion: GPS_MOVEMENT_POLICY.CONSENT_POLICY_VERSION,
      now,
    });

    const ipGeo = resolveIpOriginFromRequest(params.req.headers, params.ipAddress);
    const ipHash = hashVisitorIp(params.ipAddress);
    const { isWithinIndiaBounds } = await import('@/src/domain/projects/locationGovernance');
    const inIndia = isWithinIndiaBounds(coord.latitude, coord.longitude);

    await locationIntelligenceRepository.recordLocationObservation({
      visitorId,
      sessionId,
      customerId: effectiveCustomerId,
      sourceType: 'BROWSER_GPS',
      sourceHeader: triggerContext,
      consentState: 'GRANTED',
      countryCode: ipGeo?.countryCode ?? (inIndia ? 'IN' : null),
      countryName: ipGeo?.countryName ?? (inIndia ? 'India' : null),
      regionCode: ipGeo?.regionCode ?? (inKolkata ? 'WB' : null),
      regionName: ipGeo?.regionName ?? (inKolkata ? 'West Bengal' : null),
      city: ipGeo?.city ?? (inKolkata ? 'Kolkata' : nearest?.name ?? null),
      timezone: ipGeo?.timezone ?? (inIndia ? 'Asia/Kolkata' : null),
      approxLatitude: Number(coord.latitude.toFixed(1)),
      approxLongitude: Number(coord.longitude.toFixed(1)),
      preciseLatitude: coord.latitude,
      preciseLongitude: coord.longitude,
      accuracyMeters: parsedAccuracy,
      nearestLocationId: nearest?.id ?? null,
      nearestLocationName: nearest?.name ?? null,
      nearestDistanceKm: nearest?.distanceKm ?? null,
      movementDeltaKm,
      isSignificantMove,
      ipHash,
      observedAt: now,
    });

    await locationIntelligenceRepository.upsertLocationSession({
      sessionId,
      visitorId,
      customerId: effectiveCustomerId,
      originCountryCode: ipGeo?.countryCode ?? (inIndia ? 'IN' : null),
      originCountryName: ipGeo?.countryName ?? (inIndia ? 'India' : null),
      originRegionName: ipGeo?.regionName ?? (inKolkata ? 'West Bengal' : null),
      originCity: ipGeo?.city ?? (inKolkata ? 'Kolkata' : nearest?.name ?? null),
      originTimezone: ipGeo?.timezone ?? (inIndia ? 'Asia/Kolkata' : null),
      originSourceType: ipGeo?.sourceType ?? 'IP_FALLBACK',
      gpsShared: true,
      latestGpsLatitude: coord.latitude,
      latestGpsLongitude: coord.longitude,
      latestGpsAccuracyMeters: parsedAccuracy,
      latestGpsObservedAt: now,
      nearestLocationId: nearest?.id ?? null,
      nearestLocationName: nearest?.name ?? null,
      nearestDistanceKm: nearest?.distanceKm ?? null,
      incrementMovement: movementDeltaKm !== null && movementDeltaKm >= GPS_MOVEMENT_POLICY.MIN_RECORDABLE_MOVE_KM,
      incrementSignificantMove: isSignificantMove,
      movementDeltaKm,
      observedAt: now,
    });

    // Record privacy-safe behavioral event (NEVER put precise lat/lng into visitor_events metadata!)
    try {
      await visitorIntelligenceRepository.recordEvent({
        visitorId,
        sessionId,
        customerId: effectiveCustomerId,
        eventType: isFreshGrant ? 'LOCATION_GPS_GRANTED' : 'LOCATION_GPS_UPDATED',
        pagePath: params.pagePath || '/nearby',
        entityType: nearest ? 'LOCATION' : 'PAGE',
        entityId: nearest?.id ?? null,
        entitySlug: nearest?.slug ?? null,
        metadata: {
          triggerContext,
          nearestLocationName: nearest?.name ?? null,
          nearestDistanceKm: nearest?.distanceKm ?? null,
          isSignificantMove,
          inKolkataMetro: inKolkata,
        },
        occurredAt: now,
      });
    } catch {
      // Non-fatal
    }

    return {
      accepted: true,
      throttled: false,
      cookiesRotated,
      visitorId,
      sessionId,
      movementDeltaKm,
      isSignificantMove,
      nearestMicroMarket: nearest,
      inKolkataMetro: inKolkata,
    };
  }

  /**
   * Updates GPS consent (DENIED / REVOKED / NOT_ASKED).
   * When REVOKED, immediately purges precise GPS coordinates from visitor's records and active sessions.
   */
  async updateGpsConsent(params: {
    req: Request | NextRequest;
    consentStatus: 'DENIED' | 'REVOKED' | 'NOT_ASKED';
    triggerContext?: LocationTriggerContext;
    customerId?: string | null;
    ipAddress?: string | null;
  }): Promise<{
    success: boolean;
    visitorId: string;
    sessionId: string;
    consentStatus: LocationConsentStatus;
    clearedPreciseObservations: number;
    clearedSessions: number;
  }> {
    const cookies = extractCookiesFromRequest(params.req);
    const effectiveCustomerId = params.customerId || null;
    let visitorId = cookies.visitorId || crypto.randomUUID();
    let sessionId = cookies.sessionId || crypto.randomUUID();

    // Shared-device isolation: never allow one customer/anonymous user to mutate another customer's consent record
    const existingVisitor = await visitorIntelligenceRepository.findVisitorById(visitorId);
    if (
      existingVisitor &&
      existingVisitor.customerId &&
      existingVisitor.customerId !== effectiveCustomerId
    ) {
      visitorId = crypto.randomUUID();
      sessionId = crypto.randomUUID();
    }

    await this.ensureVisitorAndSessionExist({
      req: params.req,
      visitorId,
      sessionId,
      customerId: effectiveCustomerId,
      ipAddress: params.ipAddress,
      pagePath: '/account/preferences',
    });

    await locationIntelligenceRepository.upsertLocationConsent({
      visitorId,
      customerId: effectiveCustomerId,
      consentStatus: params.consentStatus,
      triggerContext: params.triggerContext || 'ACCOUNT_PREFERENCES',
      policyVersion: GPS_MOVEMENT_POLICY.CONSENT_POLICY_VERSION,
    });

    let clearedPreciseObservations = 0;
    let clearedSessions = 0;

    if (params.consentStatus === 'REVOKED' || params.consentStatus === 'DENIED') {
      const revoked = await locationIntelligenceRepository.revokeVisitorPreciseData(visitorId);
      clearedPreciseObservations = revoked.clearedObservations;
      clearedSessions = revoked.clearedSessions;

      try {
        await visitorIntelligenceRepository.recordEvent({
          visitorId,
          sessionId,
          customerId: effectiveCustomerId,
          eventType: params.consentStatus === 'REVOKED' ? 'LOCATION_GPS_REVOKED' : 'LOCATION_GPS_DENIED',
          pagePath: '/account/preferences',
          metadata: {
            triggerContext: params.triggerContext || 'ACCOUNT_PREFERENCES',
            clearedPreciseObservations,
          },
        });
      } catch {
        // Non-fatal
      }
    }

    return {
      success: true,
      visitorId,
      sessionId,
      consentStatus: params.consentStatus,
      clearedPreciseObservations,
      clearedSessions,
    };
  }

  /**
   * Returns current visitor's privacy-safe location context (approximate origin, consent status,
   * and nearest Kolkata micro-market if GPS is active).
   */
  async getPublicLocationContext(params: {
    req: Request | NextRequest;
    customerId?: string | null;
    ipAddress?: string | null;
  }): Promise<{
    context: PublicVisitorLocationContextDto;
    visitorId: string;
    sessionId: string;
    shouldSetCookies: boolean;
  }> {
    const cookies = extractCookiesFromRequest(params.req);
    const optedOut = isOptedOutRequest(params.req);
    const visitorId = cookies.visitorId || crypto.randomUUID();
    const sessionId = cookies.sessionId || crypto.randomUUID();

    if (optedOut) {
      return {
        context: {
          optedOut: true,
          visitorId: null,
          sessionId: null,
          approximateOrigin: null,
          gpsConsent: {
            status: 'NOT_ASKED',
            policyVersion: GPS_MOVEMENT_POLICY.CONSENT_POLICY_VERSION,
            grantedAt: null,
            revokedAt: null,
            expiresAt: null,
          },
          activeSessionGps: {
            shared: false,
            nearestLocationId: null,
            nearestLocationName: null,
            nearestLocationSlug: null,
            nearestDistanceKm: null,
            accuracyMeters: null,
            lastUpdatedAt: null,
            movementCount: 0,
          },
        },
        visitorId,
        sessionId,
        shouldSetCookies: false,
      };
    }

    const [latestConsent, activeSession, corridors] = await Promise.all([
      locationIntelligenceRepository.getLatestConsentByVisitor(visitorId),
      locationIntelligenceRepository.findLocationSession(sessionId),
      this.getCanonicalCorridors(),
    ]);

    const ipResolved = resolveIpOriginFromRequest(params.req.headers, params.ipAddress);
    const originCity = activeSession?.originCity || ipResolved?.city || null;
    const originRegion = activeSession?.originRegionName || ipResolved?.regionName || null;
    const originCountryCode = activeSession?.originCountryCode || ipResolved?.countryCode || null;
    const originCountryName = activeSession?.originCountryName || ipResolved?.countryName || null;
    const originTimezone = activeSession?.originTimezone || ipResolved?.timezone || null;
    const originSourceType = (activeSession?.originSourceType || ipResolved?.sourceType || null) as any;

    const approxLat = activeSession?.originLatitude ?? ipResolved?.approxLatitude ?? null;
    const approxLng = activeSession?.originLongitude ?? ipResolved?.approxLongitude ?? null;
    const inKolkataMetro =
      (approxLat !== null && approxLng !== null && isWithinKolkataMetro({ latitude: approxLat, longitude: approxLng })) ||
      (originCity ? originCity.toLowerCase().includes('kolkata') : false);

    const matchedCorridor = activeSession?.nearestLocationId
      ? corridors.find((c) => c.id === activeSession.nearestLocationId) || null
      : null;

    return {
      context: {
        optedOut: false,
        visitorId,
        sessionId,
        approximateOrigin:
          originCity || originCountryCode || originRegion
            ? {
                countryCode: originCountryCode,
                countryName: originCountryName,
                regionName: originRegion,
                city: originCity,
                timezone: originTimezone,
                sourceType: originSourceType,
                inKolkataMetro,
              }
            : null,
        gpsConsent: {
          status: latestConsent?.consentStatus || 'NOT_ASKED',
          policyVersion: latestConsent?.policyVersion || GPS_MOVEMENT_POLICY.CONSENT_POLICY_VERSION,
          grantedAt: latestConsent?.grantedAt ? latestConsent.grantedAt.toISOString() : null,
          revokedAt: latestConsent?.revokedAt ? latestConsent.revokedAt.toISOString() : null,
          expiresAt: latestConsent?.expiresAt ? latestConsent.expiresAt.toISOString() : null,
        },
        activeSessionGps: {
          shared: Boolean(activeSession?.gpsShared),
          nearestLocationId: activeSession?.nearestLocationId ?? null,
          nearestLocationName: activeSession?.nearestLocationName ?? null,
          nearestLocationSlug: matchedCorridor?.slug ?? null,
          nearestDistanceKm: activeSession?.nearestDistanceKm ?? null,
          accuracyMeters: activeSession?.latestGpsAccuracyMeters ?? null,
          lastUpdatedAt: activeSession?.latestGpsObservedAt
            ? activeSession.latestGpsObservedAt.toISOString()
            : null,
          movementCount: activeSession?.movementCount ?? 0,
        },
      },
      visitorId,
      sessionId,
      shouldSetCookies: !cookies.visitorId || !cookies.sessionId,
    };
  }

  /**
   * Resolves a visitor's server-side discovery reference point from HttpOnly cookies and IP headers
   * WITHOUT requiring or exposing exact GPS coordinates in browser URLs or public API responses.
   */
  async resolveVisitorDiscoveryReference(params: {
    visitorId?: string | null;
    sessionId?: string | null;
    headers?: Headers | null;
    ipAddress?: string | null;
    optedOut?: boolean;
    preferApproximateOnly?: boolean;
  }): Promise<{
    source: 'GPS' | 'IP_APPROXIMATE' | 'DEFAULT_KOLKATA';
    coord: { latitude: number; longitude: number };
    accuracyMeters: number | null;
    approximateCity: string | null;
    nearestLocationName: string | null;
    nearestLocationSlug: string | null;
    inKolkataMetro: boolean;
  }> {
    if (params.optedOut) {
      return {
        source: 'DEFAULT_KOLKATA',
        coord: KOLKATA_METRO_CENTER,
        accuracyMeters: null,
        approximateCity: 'Kolkata',
        nearestLocationName: null,
        nearestLocationSlug: null,
        inKolkataMetro: true,
      };
    }

    const [latestConsent, activeSession, corridors] = await Promise.all([
      params.visitorId
        ? locationIntelligenceRepository.getLatestConsentByVisitor(params.visitorId).catch(() => null)
        : Promise.resolve(null),
      params.sessionId
        ? locationIntelligenceRepository.findLocationSession(params.sessionId).catch(() => null)
        : Promise.resolve(null),
      this.getCanonicalCorridors().catch(() => []),
    ]);

    // 1. Consented live session GPS (only if consent is GRANTED and session GPS is active)
    if (
      !params.preferApproximateOnly &&
      activeSession?.gpsShared &&
      latestConsent?.consentStatus === 'GRANTED'
    ) {
      const gpsCoord = validateCoordinates(
        activeSession.latestGpsLatitude,
        activeSession.latestGpsLongitude
      );
      if (gpsCoord) {
        const nearest = findNearestMicroMarket(gpsCoord, corridors);
        return {
          source: 'GPS',
          coord: gpsCoord,
          accuracyMeters: activeSession.latestGpsAccuracyMeters ?? null,
          approximateCity: activeSession.originCity || null,
          nearestLocationName: activeSession.nearestLocationName ?? nearest?.name ?? null,
          nearestLocationSlug: nearest?.slug ?? null,
          inKolkataMetro: isWithinKolkataMetro(gpsCoord),
        };
      }
    }

    // 2. Approximate IP-derived location fallback
    const ipResolved = params.headers
      ? resolveIpOriginFromRequest(params.headers, params.ipAddress)
      : null;
    const approxCoord = validateCoordinates(
      activeSession?.originLatitude ?? ipResolved?.approxLatitude,
      activeSession?.originLongitude ?? ipResolved?.approxLongitude
    );
    const approxCity = activeSession?.originCity || ipResolved?.city || null;
    if (approxCoord) {
      const nearest = findNearestMicroMarket(approxCoord, corridors);
      return {
        source: 'IP_APPROXIMATE',
        coord: approxCoord,
        accuracyMeters: null,
        approximateCity: approxCity,
        nearestLocationName: nearest?.name ?? null,
        nearestLocationSlug: nearest?.slug ?? null,
        inKolkataMetro: isWithinKolkataMetro(approxCoord),
      };
    }

    // 3. Default Kolkata Metro fallback
    return {
      source: 'DEFAULT_KOLKATA',
      coord: KOLKATA_METRO_CENTER,
      accuracyMeters: null,
      approximateCity: approxCity || 'Kolkata',
      nearestLocationName: null,
      nearestLocationSlug: null,
      inKolkataMetro: true,
    };
  }

  /**
   * Discovers published Projects, Resale Listings, and Rental Listings near a coordinate
   * (or selected Kolkata micro-market) sorted strictly by geodesic Haversine distance
   * (or optional price sort) with full filter support and accuracy-aware distance labels.
   */
  async discoverNearbyProperties(params: {
    latitude?: unknown;
    longitude?: unknown;
    locationSlug?: string | null;
    radiusKm?: number;
    mode?: 'ALL' | 'PROJECTS' | 'RESALE' | 'RENTAL';
    limit?: number;
    sourceOverride?: 'GPS' | 'IP_APPROXIMATE' | 'MICRO_MARKET' | 'DEFAULT_KOLKATA';
    accuracyMeters?: number | null;
    approximateCity?: string | null;
    bedroomCount?: number;
    minPrice?: number;
    maxPrice?: number;
    propertyType?: string;
    sort?: 'NEAREST' | 'PRICE_ASC' | 'PRICE_DESC';
  }): Promise<NearbyDiscoveryResultDto> {
    const safeRadiusKm = Math.min(Math.max(Number(params.radiusKm) || 10, 1), 100);
    const safeLimit = Math.min(Math.max(Number(params.limit) || 24, 1), 60);
    const mode = params.mode || 'ALL';
    const accuracyMeters = params.accuracyMeters ?? null;
    const propertyTypeFilter = params.propertyType?.trim().toUpperCase() || null;

    const allLocations = await locationRepository.findAll().catch(() => []);
    const locationById = new Map<string, any>(allLocations.map((l: any): [string, any] => [l.id, l]));
    const corridors: CanonicalCorridorPoint[] = [];
    for (const loc of allLocations) {
      if (EXCLUDED_CORRIDOR_TYPES.has(String((loc as any).type || '').toUpperCase())) continue;
      const c = resolveLocationCoordinate(loc as any);
      if (c) {
        corridors.push({
          id: loc.id,
          name: loc.name,
          slug: loc.slug,
          latitude: c.latitude,
          longitude: c.longitude,
        });
      }
    }

    let refCoord = validateCoordinates(params.latitude, params.longitude);
    let refSource: 'GPS' | 'IP_APPROXIMATE' | 'MICRO_MARKET' | 'DEFAULT_KOLKATA' =
      params.sourceOverride || 'GPS';

    if (!refCoord && params.locationSlug) {
      const targetLoc = allLocations.find(
        (l: any) => l.slug?.toLowerCase() === params.locationSlug!.toLowerCase()
      );
      if (targetLoc) {
        const locCoord = resolveLocationCoordinate(targetLoc as any);
        if (locCoord) {
          refCoord = locCoord;
          refSource = 'MICRO_MARKET';
        }
      }
    }

    if (!refCoord) {
      refCoord = KOLKATA_METRO_CENTER;
      refSource = 'DEFAULT_KOLKATA';
    }

    const nearestMicroMarket = findNearestMicroMarket(refCoord, corridors);
    const inKolkataMetro = isWithinKolkataMetro(refCoord);

    // Pre-filter candidate micro-markets within radius for bounded SQL queries
    const inRadiusLocationIds: string[] = [];
    for (const loc of allLocations) {
      const c = resolveLocationCoordinate(loc as any);
      if (c && calculateDistanceKm(refCoord, c) <= safeRadiusKm) {
        inRadiusLocationIds.push(loc.id);
      }
    }

    const latDelta = safeRadiusKm / 111.0 + 0.02;
    const cosLat = Math.max(0.2, Math.cos((refCoord.latitude * Math.PI) / 180));
    const lngDelta = safeRadiusKm / (111.32 * cosLat) + 0.02;
    const minLat = refCoord.latitude - latDelta;
    const maxLat = refCoord.latitude + latDelta;
    const minLng = refCoord.longitude - lngDelta;
    const maxLng = refCoord.longitude + lngDelta;

    const wantProjects = mode === 'ALL' || mode === 'PROJECTS';
    const wantResale = mode === 'ALL' || mode === 'RESALE';
    const wantRental = mode === 'ALL' || mode === 'RENTAL';

    const [allProjects, allResale, allRental] = await Promise.all([
      wantProjects
        ? typeof projectRepository.findPublishedForNearby === 'function'
          ? projectRepository
              .findPublishedForNearby({
                minLat,
                maxLat,
                minLng,
                maxLng,
                fallbackLocationIds: inRadiusLocationIds,
              })
              .catch(() => [])
          : projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true }).catch(() => [])
        : Promise.resolve([]),
      wantResale
        ? resaleListingRepository
            .findAll({ locationIds: inRadiusLocationIds, lifecycleStatus: 'PUBLISHED' })
            .catch(() => [])
        : Promise.resolve([]),
      wantRental
        ? rentalListingRepository
            .findAll({ locationIds: inRadiusLocationIds, lifecycleStatus: 'PUBLISHED' })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const matchedProjects: Array<{
      project: any;
      loc: any;
      propCoord: { latitude: number; longitude: number } | null;
      finalCoord: { latitude: number; longitude: number };
      distanceKm: number;
    }> = [];

    for (const p of allProjects as any[]) {
      const isPub = p.lifecycleStatus ? p.lifecycleStatus === 'PUBLISHED' : p.isPublished === true;
      if (!isPub || p.isPublished === false) continue;
      if (/^neon-proj-\d+$/i.test(p.slug || '')) continue;

      const loc = p.locationId ? locationById.get(p.locationId) : null;
      const propCoord = validateCoordinates(p.latitude, p.longitude);
      const fallbackCoord = loc ? resolveLocationCoordinate(loc) : null;
      const finalCoord = propCoord || fallbackCoord;
      if (!finalCoord) continue;

      const distanceKm = calculateDistanceKm(refCoord, finalCoord);
      if (distanceKm > safeRadiusKm) continue;

      matchedProjects.push({ project: p, loc, propCoord, finalCoord, distanceKm });
    }

    const matchedProjectIds = Array.from(new Set(matchedProjects.map((m) => m.project.id)));
    const matchedMedia =
      matchedProjectIds.length > 0
        ? await projectMediaRepository.findByProjectIds(matchedProjectIds).catch(() => [])
        : [];

    // Map hero media only for matched nearby projects
    const heroByProjectId = new Map<string, string>();
    for (const m of matchedMedia as any[]) {
      if (!m?.projectId || !m?.url) continue;
      if (!heroByProjectId.has(m.projectId) || m.isFeatured || m.category === 'HERO') {
        const normalized = normalizeMediaPublicUrl(m.url);
        if (normalized) heroByProjectId.set(m.projectId, normalized);
      }
    }

    const candidates: NearbyPropertyItemDto[] = [];

    const matchesOptionalFilters = (item: {
      priceNumeric: number | null;
      propertyTypeRaw: string;
      bedroomCount?: number | null;
    }) => {
      if (propertyTypeFilter && item.propertyTypeRaw.toUpperCase() !== propertyTypeFilter) {
        return false;
      }
      if (params.bedroomCount !== undefined && Number.isFinite(params.bedroomCount)) {
        if (item.bedroomCount === null || item.bedroomCount === undefined) return false;
        if (params.bedroomCount >= 5) {
          if (item.bedroomCount < 5) return false;
        } else if (Math.abs(item.bedroomCount - params.bedroomCount) > 0.01) {
          return false;
        }
      }
      if (params.minPrice !== undefined && Number.isFinite(params.minPrice)) {
        if (item.priceNumeric === null || item.priceNumeric < params.minPrice) return false;
      }
      if (params.maxPrice !== undefined && Number.isFinite(params.maxPrice)) {
        if (item.priceNumeric === null || item.priceNumeric > params.maxPrice) return false;
      }
      return true;
    };

    // 1. Published Projects
    for (const { project: p, loc, propCoord, finalCoord, distanceKm } of matchedProjects) {
      const startingPriceNum =
        p.priceOnRequest || p.startingPrice === null || p.startingPrice === undefined
          ? null
          : Number(p.startingPrice);

      const rawPropType = String(p.propertyType || 'APARTMENT');
      if (
        !matchesOptionalFilters({
          priceNumeric: startingPriceNum,
          propertyTypeRaw: rawPropType,
          bedroomCount: params.bedroomCount !== undefined ? null : undefined,
        })
      ) {
        continue;
      }

      candidates.push({
        id: p.id,
        entityType: 'PROJECT',
        title: p.name,
        slug: p.slug,
        href: `/projects/${p.slug}`,
        locationId: p.locationId ?? null,
        locationName: loc?.name || 'Verified Location',
        locationSlug: loc?.slug || null,
        distanceKm,
        formattedDistance: formatAccuracyAwareDistanceKm(distanceKm, {
          accuracyMeters,
          source: refSource,
          approximateAreaOnly: !propCoord,
        }),
        coordinateSource: propCoord ? 'PROPERTY' : 'MICRO_MARKET',
        locationDisclosure: 'PUBLIC_PROJECT_PIN',
        priceDisplay:
          p.priceOnRequest || !startingPriceNum
            ? 'Price on Request'
            : `${formatIndianPriceCompact(startingPriceNum)} onwards`,
        priceNumeric: startingPriceNum,
        propertyType: formatStatusLabel(rawPropType),
        statusLabel: formatStatusLabel(p.status || 'UNDER_CONSTRUCTION'),
        bhkLabel: null,
        bedroomCount: null,
        imageUrl: heroByProjectId.get(p.id) || null,
        latitude: finalCoord.latitude,
        longitude: finalCoord.longitude,
      });
    }

    // 2. Published Resale Listings — STRICTLY generalized to public micro-market centroid.
    // Never read, return, or compute public distances from exact private owner listing coordinates
    // (eliminates both direct coordinate exposure and multi-point distance trilateration).
    for (const r of allResale as any[]) {
      const statusUpper = String(r.status || r.lifecycleStatus || '').toUpperCase();
      if (statusUpper && statusUpper !== 'PUBLISHED' && statusUpper !== 'ACTIVE') continue;
      if (r.isPublished === false) continue;

      const loc = r.locationId ? locationById.get(r.locationId) : null;
      const generalizedCoord = loc ? resolveLocationCoordinate(loc) : null;
      if (!generalizedCoord) continue;

      const distanceKm = calculateDistanceKm(refCoord, generalizedCoord);
      if (distanceKm > safeRadiusKm) continue;

      const priceNum = Number(r.askingPrice ?? r.price ?? 0) || null;
      const rawPropType = String(r.propertyType || 'APARTMENT');
      const bhkNum = r.bedroomCount !== undefined && r.bedroomCount !== null ? Number(r.bedroomCount) : null;

      if (
        !matchesOptionalFilters({
          priceNumeric: priceNum,
          propertyTypeRaw: rawPropType,
          bedroomCount: bhkNum,
        })
      ) {
        continue;
      }

      const slugOrId = r.slug || r.id;
      const bhkText = bhkNum ? `${bhkNum} BHK` : null;

      candidates.push({
        id: r.id,
        entityType: 'RESALE',
        title:
          r.title ||
          `${bhkText ? `${bhkText} ` : ''}${formatStatusLabel(rawPropType)} for Sale${loc?.name ? ` in ${loc.name}` : ''}`,
        slug: slugOrId,
        href: `/buy/${slugOrId}`,
        locationId: r.locationId ?? null,
        locationName: loc?.name || 'Kolkata',
        locationSlug: loc?.slug || null,
        distanceKm,
        formattedDistance: formatAccuracyAwareDistanceKm(distanceKm, {
          accuracyMeters,
          source: refSource,
          approximateAreaOnly: true,
        }),
        coordinateSource: 'MICRO_MARKET',
        locationDisclosure: 'APPROXIMATE_AREA_ONLY',
        priceDisplay: formatIndianPriceCompact(priceNum),
        priceNumeric: priceNum,
        propertyType: formatStatusLabel(rawPropType),
        statusLabel: 'Resale',
        bhkLabel: bhkText,
        bedroomCount: bhkNum,
        imageUrl: r.coverImageUrl ? normalizeMediaPublicUrl(r.coverImageUrl) : null,
        latitude: null,
        longitude: null,
      });
    }

    // 3. Published Rental Listings — STRICTLY generalized to public micro-market centroid.
    // Never read, return, or compute public distances from exact private rental coordinates.
    for (const rent of allRental as any[]) {
      const statusUpper = String(rent.status || rent.lifecycleStatus || '').toUpperCase();
      if (statusUpper && statusUpper !== 'PUBLISHED' && statusUpper !== 'ACTIVE') continue;
      if (rent.isPublished === false) continue;

      const loc = rent.locationId ? locationById.get(rent.locationId) : null;
      const generalizedCoord = loc ? resolveLocationCoordinate(loc) : null;
      if (!generalizedCoord) continue;

      const distanceKm = calculateDistanceKm(refCoord, generalizedCoord);
      if (distanceKm > safeRadiusKm) continue;

      const rentNum = Number(rent.monthlyRent ?? rent.price ?? 0) || null;
      const rawPropType = String(rent.propertyType || 'APARTMENT');
      const bhkNum = rent.bedroomCount !== undefined && rent.bedroomCount !== null ? Number(rent.bedroomCount) : null;

      if (
        !matchesOptionalFilters({
          priceNumeric: rentNum,
          propertyTypeRaw: rawPropType,
          bedroomCount: bhkNum,
        })
      ) {
        continue;
      }

      const slugOrId = rent.slug || rent.id;
      const bhkText = bhkNum ? `${bhkNum} BHK` : null;

      candidates.push({
        id: rent.id,
        entityType: 'RENTAL',
        title:
          rent.title ||
          `${bhkText ? `${bhkText} ` : ''}${formatStatusLabel(rawPropType)} for Rent${loc?.name ? ` in ${loc.name}` : ''}`,
        slug: slugOrId,
        href: `/rent/${slugOrId}`,
        locationId: rent.locationId ?? null,
        locationName: loc?.name || 'Kolkata',
        locationSlug: loc?.slug || null,
        distanceKm,
        formattedDistance: formatAccuracyAwareDistanceKm(distanceKm, {
          accuracyMeters,
          source: refSource,
          approximateAreaOnly: true,
        }),
        coordinateSource: 'MICRO_MARKET',
        locationDisclosure: 'APPROXIMATE_AREA_ONLY',
        priceDisplay: rentNum ? `${formatIndianPriceCompact(rentNum)}/mo` : 'Rent on Request',
        priceNumeric: rentNum,
        propertyType: formatStatusLabel(rawPropType),
        statusLabel: 'Rental',
        bhkLabel: bhkText,
        bedroomCount: bhkNum,
        imageUrl: rent.coverImageUrl ? normalizeMediaPublicUrl(rent.coverImageUrl) : null,
        latitude: null,
        longitude: null,
      });
    }

    const sortMode = params.sort || 'NEAREST';
    if (sortMode === 'PRICE_ASC') {
      candidates.sort((a, b) => {
        const pa = a.priceNumeric ?? Number.MAX_SAFE_INTEGER;
        const pb = b.priceNumeric ?? Number.MAX_SAFE_INTEGER;
        return pa - pb || a.distanceKm - b.distanceKm;
      });
    } else if (sortMode === 'PRICE_DESC') {
      candidates.sort((a, b) => {
        const pa = a.priceNumeric ?? -1;
        const pb = b.priceNumeric ?? -1;
        return pb - pa || a.distanceKm - b.distanceKm;
      });
    } else {
      candidates.sort((a, b) => a.distanceKm - b.distanceKm);
    }

    const items = candidates.slice(0, safeLimit);

    return {
      referencePoint: {
        source: refSource,
        nearestMicroMarket,
        radiusKm: safeRadiusKm,
        inKolkataMetro,
        accuracyMeters: refSource === 'GPS' ? accuracyMeters : null,
        approximateCity: params.approximateCity ?? null,
      },
      counts: {
        total: candidates.length,
        projects: candidates.filter((c) => c.entityType === 'PROJECT').length,
        resale: candidates.filter((c) => c.entityType === 'RESALE').length,
        rental: candidates.filter((c) => c.entityType === 'RENTAL').length,
      },
      items,
    };
  }

  /**
   * Computes Admin Location Intelligence Dashboard metrics with strict RBAC coordinate gating.
   */
  async getAdminOverview(
    staff: LocationStaffViewerContext
  ): Promise<AdminLocationIntelligenceOverviewDto> {
    const [aggregates, allLocations, allProjects, corridorInterestSummary] = await Promise.all([
      locationIntelligenceRepository.getAdminOverviewAggregates(),
      locationRepository.findAll().catch(() => []),
      projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true }).catch(() => []),
      customerInterestRepository.listCorridorInterestSummary().catch(() => []),
    ]);

    const interestSummaryByLocationId = new Map<
      string,
      { activeInterestsCount: number; interestedCustomersCount: number }
    >();
    for (const row of corridorInterestSummary) {
      if (row.locationId) {
        interestSummaryByLocationId.set(row.locationId, {
          activeInterestsCount: row.activeInterestsCount,
          interestedCustomersCount: row.interestedCustomersCount,
        });
      }
    }

    const corridorHitsByKey = new Map<
      string,
      AdminLocationIntelligenceOverviewDto['corridorDemand'][number] extends never
        ? never
        : {
            locationId: string | null;
            locationName: string;
            visitorHits: number;
            gpsHits: number;
            avgDistanceKm: number | null;
          }
    >();
    for (const hit of aggregates.corridorHits) {
      if (hit.locationId) corridorHitsByKey.set(hit.locationId, hit);
      if (hit.locationName) corridorHitsByKey.set(hit.locationName, hit);
    }

    // Published project count per location
    const projectCountByLocationId = new Map<string, number>();
    for (const p of allProjects as any[]) {
      const isPub = p.lifecycleStatus ? p.lifecycleStatus === 'PUBLISHED' : p.isPublished === true;
      if (!isPub || p.isPublished === false || !p.locationId) continue;
      projectCountByLocationId.set(
        p.locationId,
        (projectCountByLocationId.get(p.locationId) || 0) + 1
      );
    }

    // Build corridor demand list across all published Kolkata micro-markets
    const corridorDemandMap = new Map<
      string,
      AdminLocationIntelligenceOverviewDto['corridorDemand'][number]
    >();

    for (const loc of allLocations as any[]) {
      if (EXCLUDED_CORRIDOR_TYPES.has(String(loc.type || '').toUpperCase())) continue;
      const coord = resolveLocationCoordinate(loc);
      const hit = corridorHitsByKey.get(loc.id) || corridorHitsByKey.get(loc.name);
      const projCount = projectCountByLocationId.get(loc.id) || 0;
      const interestInfo = interestSummaryByLocationId.get(loc.id);
      const activeInterestsCount = interestInfo?.activeInterestsCount ?? 0;
      const interestedCustomersCount = interestInfo?.interestedCustomersCount ?? 0;
      if (!hit && projCount === 0 && activeInterestsCount === 0) continue;

      corridorDemandMap.set(loc.id, {
        locationId: loc.id,
        locationName: loc.name,
        slug: loc.slug || null,
        visitorHits: hit?.visitorHits ?? 0,
        gpsHits: hit?.gpsHits ?? 0,
        avgDistanceKm: hit?.avgDistanceKm ?? null,
        publishedProjectsCount: projCount,
        activeInterestsCount,
        interestedCustomersCount,
        latitude: coord?.latitude ?? null,
        longitude: coord?.longitude ?? null,
      });
    }

    const corridorDemand = Array.from(corridorDemandMap.values())
      .sort(
        (a, b) =>
          b.visitorHits - a.visitorHits ||
          b.activeInterestsCount - a.activeInterestsCount ||
          b.publishedProjectsCount - a.publishedProjectsCount
      )
      .slice(0, 12);

    return {
      accessLevel: {
        canViewPreciseCoordinates: staff.canViewPreciseCoordinates,
        role: staff.role,
      },
      retentionPolicy: LOCATION_RETENTION_POLICY,
      kpis: aggregates.kpis,
      originByCity: aggregates.originByCity,
      originByCountry: aggregates.originByCountry,
      consentBreakdown: aggregates.consentBreakdown,
      corridorDemand,
      dailyTrend: aggregates.dailyTrend,
      recentObservations: aggregates.recentObservations.map((obs) =>
        mapObservationForStaff(obs, staff.canViewPreciseCoordinates)
      ),
      lastRetentionRun: aggregates.lastRetentionRun,
    };
  }

  /**
   * Returns a single visitor's location observations and consent audit trail with strict RBAC gating.
   */
  async getVisitorLocationHistory(
    visitorId: string,
    staff: LocationStaffViewerContext
  ): Promise<{
    visitorId: string;
    canViewPreciseCoordinates: boolean;
    consent: {
      status: LocationConsentStatus;
      triggerContext: string | null;
      policyVersion: string;
      grantedAt: string | null;
      revokedAt: string | null;
      expiresAt: string | null;
    } | null;
    observations: AdminLocationObservationDto[];
  }> {
    const [consent, observations] = await Promise.all([
      locationIntelligenceRepository.getLatestConsentByVisitor(visitorId),
      locationIntelligenceRepository.listLocationsByVisitor(visitorId, 100),
    ]);

    return {
      visitorId,
      canViewPreciseCoordinates: staff.canViewPreciseCoordinates,
      consent: consent
        ? {
            status: consent.consentStatus,
            triggerContext: consent.triggerContext,
            policyVersion: consent.policyVersion,
            grantedAt: consent.grantedAt ? consent.grantedAt.toISOString() : null,
            revokedAt: consent.revokedAt ? consent.revokedAt.toISOString() : null,
            expiresAt: consent.expiresAt.toISOString(),
          }
        : null,
      observations: observations.map((obs) =>
        mapObservationForStaff(obs, staff.canViewPreciseCoordinates)
      ),
    };
  }

  /**
   * Aggregates Location Intelligence for a Customer 360 profile, strictly gating precise GPS
   * coordinates to `customer_intelligence.location_precise` (SUPER_ADMIN / ADMIN only).
   */
  async getCustomerLocationIntelligence(
    customerId: string,
    linkedVisitorIds: string[],
    staff: LocationStaffViewerContext
  ): Promise<CustomerLocationIntelligenceDto> {
    const [customerObs, visitorObsArrays, latestCustomerConsent] = await Promise.all([
      locationIntelligenceRepository.listLocationsByCustomer(customerId, 100),
      Promise.all(
        linkedVisitorIds
          .slice(0, 10)
          .map((vid) => locationIntelligenceRepository.listLocationsByVisitor(vid, 50))
      ),
      locationIntelligenceRepository.getLatestConsentByCustomer(customerId),
    ]);

    const dedupMap = new Map<string, VisitorLocationEntity>();
    for (const obs of customerObs) dedupMap.set(obs.id, obs);
    for (const arr of visitorObsArrays) {
      for (const obs of arr) dedupMap.set(obs.id, obs);
    }

    const combined = Array.from(dedupMap.values()).sort(
      (a, b) => b.observedAt.getTime() - a.observedAt.getTime()
    );

    let effectiveConsent = latestCustomerConsent;
    if (!effectiveConsent && linkedVisitorIds.length > 0) {
      effectiveConsent = await locationIntelligenceRepository.getLatestConsentByVisitor(
        linkedVisitorIds[0]
      );
    }

    const earliestIpOrigin = [...combined]
      .reverse()
      .find((o) => o.sourceType === 'IP_EDGE' || o.sourceType === 'IP_FALLBACK') || combined[combined.length - 1] || null;

    const gpsObservations = combined.filter((o) => o.sourceType === 'BROWSER_GPS');
    const latestGpsObs = gpsObservations[0] || null;

    const microMarketCounts = new Map<string, number>();
    let significantMoves = 0;
    let maxMovementKm = 0;

    for (const obs of combined) {
      if (obs.nearestLocationName) {
        microMarketCounts.set(
          obs.nearestLocationName,
          (microMarketCounts.get(obs.nearestLocationName) || 0) + 1
        );
      }
      if (obs.isSignificantMove) significantMoves++;
      if (obs.movementDeltaKm !== null && obs.movementDeltaKm > maxMovementKm) {
        maxMovementKm = obs.movementDeltaKm;
      }
    }

    const topMicroMarkets = Array.from(microMarketCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      canViewPreciseCoordinates: staff.canViewPreciseCoordinates,
      origin: earliestIpOrigin
        ? {
            city: earliestIpOrigin.city,
            regionName: earliestIpOrigin.regionName,
            countryName: earliestIpOrigin.countryName,
            countryCode: earliestIpOrigin.countryCode,
            timezone: earliestIpOrigin.timezone,
            sourceType: earliestIpOrigin.sourceType,
            firstObservedAt: earliestIpOrigin.observedAt.toISOString(),
          }
        : null,
      gpsConsent: {
        status: effectiveConsent?.consentStatus || 'NOT_ASKED',
        grantedAt: effectiveConsent?.grantedAt ? effectiveConsent.grantedAt.toISOString() : null,
        revokedAt: effectiveConsent?.revokedAt ? effectiveConsent.revokedAt.toISOString() : null,
        expiresAt: effectiveConsent?.expiresAt ? effectiveConsent.expiresAt.toISOString() : null,
      },
      latestGps: latestGpsObs
        ? {
            observedAt: latestGpsObs.observedAt.toISOString(),
            nearestLocationName: latestGpsObs.nearestLocationName,
            nearestDistanceKm: latestGpsObs.nearestDistanceKm,
            accuracyMeters: staff.canViewPreciseCoordinates ? latestGpsObs.accuracyMeters : null,
            preciseLatitude: staff.canViewPreciseCoordinates ? latestGpsObs.preciseLatitude : null,
            preciseLongitude: staff.canViewPreciseCoordinates ? latestGpsObs.preciseLongitude : null,
            preciseRedacted:
              latestGpsObs.preciseLatitude !== null && !staff.canViewPreciseCoordinates,
          }
        : null,
      movementSummary: {
        totalGpsPoints: gpsObservations.length,
        significantMoves,
        maxMovementKm: Number(maxMovementKm.toFixed(2)),
        topMicroMarkets,
      },
      recentObservations: combined
        .slice(0, 20)
        .map((obs) => mapObservationForStaff(obs, staff.canViewPreciseCoordinates)),
    };
  }

  /**
   * Executes or previews locked Phase 7 retention policies:
   * - 90 days anonymous telemetry
   * - 180 days IP-derived geo records
   * - 30 days precise GPS coordinates (nullifies lat/lng/accuracy while preserving city aggregates)
   * - 365 days consent records
   */
  async runRetentionMaintenance(params: {
    staffId: string;
    dryRun?: boolean;
    now?: Date;
  }): Promise<LocationRetentionRunEntity> {
    const dryRun = Boolean(params.dryRun);
    let anonymousTelemetryPurgedCount = 0;

    if (!dryRun) {
      try {
        const anonRes = await visitorIntelligenceRepository.purgeExpiredAnonymousTelemetry(
          LOCATION_RETENTION_POLICY.ANONYMOUS_TELEMETRY_DAYS,
          500
        );
        anonymousTelemetryPurgedCount = anonRes.deletedVisitors;
      } catch {
        anonymousTelemetryPurgedCount = 0;
      }
    }

    return locationIntelligenceRepository.purgeExpiredLocationData({
      dryRun,
      triggeredByStaffId: params.staffId,
      now: params.now,
      anonymousTelemetryPurgedCount,
    });
  }

  async linkVisitorLocationToCustomer(visitorId: string, customerId: string): Promise<void> {
    try {
      await locationIntelligenceRepository.linkVisitorLocationDataToCustomer(visitorId, customerId);
    } catch {
      // Non-blocking
    }
  }
}

export const locationIntelligenceService = new LocationIntelligenceService();
