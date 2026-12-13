import {
  calculateGeodesicDistanceKm,
  formatDistanceKm,
  LatLng,
} from '../spatial/distance';
import {
  resolveProjectCoordinates,
  validateCoordinatePair,
} from '../../projects/viewModels/projectLocationViewModel';
import {
  DistanceCalculationMethod,
  ProjectRouteOriginInput,
  PROVIDER_CACHE_POLICIES,
  ProviderRouteErrorCode,
  ProviderRouteGeometryResponse,
  ProviderRouteResponse,
  RoadRouteGeometryResult,
  RoadRouteResult,
  RoadRoutingProviderAdapter,
  RouteAvailabilityStatus,
  RouteCoordinateEligibilityResult,
  RouteDestinationInput,
  RouteGeometryLineString,
  RoutingProviderId,
} from './types';
import {
  detectHooghlyRiverCrossing,
  getPlaceCoordinatePrecisionMeta,
  isExactEntranceToEntrancePair,
  isPlaceCoordinatePrecisionRoutable,
  resolvePlaceCoordinatePrecisionStatus,
} from '../poiGovernance';
import type { PlaceCoordinatePrecisionStatus } from '../entities';
import { validateAndGetConfig } from '../../../lib/config';
import {
  OpenRouteServiceAdapter,
  OpenRouteServiceAdapterOptions,
  buildOpenRouteServiceDirectionsUrl,
  buildOpenRouteServiceGeoJsonDirectionsUrl,
  buildOpenRouteServiceMatrixUrl,
  decodeEncodedPolyline,
  sanitizeProviderErrorMessage,
} from './openRouteServiceAdapter';
import {
  computeCoordHash,
  isValidUuid,
  PersistentRouteCacheStore,
  projectPlaceRouteRepositoryPostgres,
} from '../../../infrastructure/repositories/postgres/projectPlaceRouteRepositoryPostgres';

export {
  OpenRouteServiceAdapter,
  type OpenRouteServiceAdapterOptions,
  buildOpenRouteServiceDirectionsUrl,
  buildOpenRouteServiceGeoJsonDirectionsUrl,
  buildOpenRouteServiceMatrixUrl,
  decodeEncodedPolyline,
  sanitizeProviderErrorMessage,
};

/**
 * Formats driving duration in seconds into a concise human-readable label.
 * Examples:
 * - 45 -> "1 min"
 * - 720 -> "12 mins"
 * - 3600 -> "1 hr"
 * - 4500 -> "1 hr 15 mins"
 */
export function formatDrivingDuration(durationSeconds?: number | null): string | null {
  if (
    durationSeconds === null ||
    durationSeconds === undefined ||
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 0
  ) {
    return null;
  }

  const totalMinutes = Math.max(1, Math.round(durationSeconds / 60));
  if (totalMinutes < 60) {
    return totalMinutes === 1 ? '1 min' : `${totalMinutes} mins`;
  }

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hrLabel = hours === 1 ? '1 hr' : `${hours} hrs`;
  if (mins === 0) {
    return hrLabel;
  }
  return `${hrLabel} ${mins} ${mins === 1 ? 'min' : 'mins'}`;
}

/**
 * Canonicalizes a coordinate to 6 decimal places (~0.11m precision) for cache keys.
 * Ensures that any meaningful coordinate update invalidates cached routes automatically.
 */
export function canonicalizeCoord(value: number): string {
  return value.toFixed(6);
}

/**
 * Builds a deterministic, coordinate-sensitive cache key for a route request.
 * Any change to origin or destination coordinates produces a distinct key,
 * preventing stale routes from being served after coordinate updates.
 */
export function buildRouteCacheKey(params: {
  provider: RoutingProviderId;
  origin: LatLng;
  destination: LatLng;
  originId?: string;
  destinationId?: string;
}): string {
  const origKey = `${canonicalizeCoord(params.origin.latitude)},${canonicalizeCoord(
    params.origin.longitude
  )}`;
  const destKey = `${canonicalizeCoord(params.destination.latitude)},${canonicalizeCoord(
    params.destination.longitude
  )}`;
  const origPrefix = params.originId ? `${params.originId}@` : '';
  const destPrefix = params.destinationId ? `${params.destinationId}@` : '';
  return `route:v1:${params.provider}:DRIVING_CAR:${origPrefix}${origKey}->${destPrefix}${destKey}`;
}

/**
 * Builds a deterministic, coordinate-sensitive cache key for Tier 2 route geometry requests.
 */
export function buildRouteGeometryCacheKey(params: {
  provider: RoutingProviderId;
  origin: LatLng;
  destination: LatLng;
  originId?: string;
  destinationId?: string;
}): string {
  return buildRouteCacheKey(params).replace(/^route:v1:/, 'route-geom:v1:');
}

/**
 * Builds a safe external Google Maps driving directions URL from verified lat/lng coordinates.
 */
export function buildExternalDirectionsUrl(
  origin: LatLng | null | undefined,
  destination: LatLng | null | undefined
): string | null {
  const oCheck = validateCoordinatePair(origin?.latitude, origin?.longitude);
  const dCheck = validateCoordinatePair(destination?.latitude, destination?.longitude);
  if (
    !oCheck.valid ||
    oCheck.latitude === null ||
    oCheck.longitude === null ||
    !dCheck.valid ||
    dCheck.latitude === null ||
    dCheck.longitude === null
  ) {
    return null;
  }
  const origParam = `${oCheck.latitude.toFixed(6)},${oCheck.longitude.toFixed(6)}`;
  const destParam = `${dCheck.latitude.toFixed(6)},${dCheck.longitude.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origParam)}&destination=${encodeURIComponent(destParam)}&travelmode=driving`;
}

/**
 * Resolves the effective cache TTL in seconds, strictly bounded by the provider's
 * documented Terms of Service maximum retention limit.
 */
export function resolveEffectiveCacheTtlSeconds(
  provider: RoutingProviderId,
  requestedTtlSeconds?: number | null
): number {
  const policy = PROVIDER_CACHE_POLICIES[provider] || PROVIDER_CACHE_POLICIES.NONE;
  if (!policy.allowCaching || policy.maxPermittedTtlSeconds <= 0) {
    return 0;
  }

  const candidate =
    requestedTtlSeconds !== undefined &&
    requestedTtlSeconds !== null &&
    Number.isFinite(requestedTtlSeconds) &&
    requestedTtlSeconds >= 0
      ? Math.floor(requestedTtlSeconds)
      : policy.defaultTtlSeconds;

  return Math.min(candidate, policy.maxPermittedTtlSeconds);
}

/**
 * Evaluates whether a project origin and destination are eligible for exact
 * project-specific road-route calculation (Phase 2 Section 5).
 *
 * Rules:
 * 1. Only VERIFIED_PROJECT_LOCATION origins are eligible for exact project road routes.
 * 2. APPROXIMATE_LOCATION origins (e.g. locality centroid fallbacks) are explicitly rejected
 *    with ORIGIN_APPROXIMATE_NOT_ELIGIBLE so locality routes are never presented as project routes.
 * 3. LOCATION_UNAVAILABLE origins return ORIGIN_UNAVAILABLE.
 * 4. Missing or invalid destination coordinates return DESTINATION_UNAVAILABLE.
 */
export function evaluateProjectRouteEligibility(
  originInput?: ProjectRouteOriginInput | null,
  destinationInput?: RouteDestinationInput | null
): RouteCoordinateEligibilityResult {
  if (!originInput) {
    return {
      eligible: false,
      locationStatus: 'LOCATION_UNAVAILABLE',
      coordinateSource: 'NONE',
      originCoordinates: null,
      destinationCoordinates: null,
      rejectionStatus: 'ORIGIN_UNAVAILABLE',
      disclosureMessage: 'Project location coordinates are pending verification.',
    };
  }

  const resolvedOrigin = resolveProjectCoordinates(originInput, originInput.location);

  // Explicit override check if caller already supplied locationStatus
  const effectiveLocationStatus =
    originInput.locationStatus ?? resolvedOrigin.locationStatus;
  const effectiveCoordinateSource =
    originInput.coordinateSource ?? resolvedOrigin.source;

  if (
    effectiveLocationStatus === 'LOCATION_UNAVAILABLE' ||
    effectiveCoordinateSource === 'NONE'
  ) {
    return {
      eligible: false,
      locationStatus: 'LOCATION_UNAVAILABLE',
      coordinateSource: 'NONE',
      originCoordinates: null,
      destinationCoordinates: null,
      rejectionStatus: 'ORIGIN_UNAVAILABLE',
      disclosureMessage: 'Project location coordinates are pending verification.',
    };
  }

  if (effectiveLocationStatus === 'UNVERIFIED_COORDINATES') {
    return {
      eligible: false,
      locationStatus: 'UNVERIFIED_COORDINATES',
      coordinateSource: 'PROJECT',
      originCoordinates: null,
      destinationCoordinates: null,
      rejectionStatus: 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE',
      disclosureMessage:
        'Project site coordinates await verification. Exact road distances and driving times are hidden pending coordinate verification.',
    };
  }

  if (
    effectiveLocationStatus === 'APPROXIMATE_LOCATION' ||
    effectiveCoordinateSource === 'LOCATION' ||
    originInput.hasVerifiedProjectCoordinates === false
  ) {
    const locName = originInput.location?.name;
    return {
      eligible: false,
      locationStatus: 'APPROXIMATE_LOCATION',
      coordinateSource: 'LOCATION',
      originCoordinates: null,
      destinationCoordinates: null,
      rejectionStatus: 'ORIGIN_APPROXIMATE_NOT_ELIGIBLE',
      disclosureMessage: locName
        ? `Only approximate locality coordinates (${locName}) are available. Exact project-site road distances are pending verification.`
        : 'Only approximate locality coordinates are available. Exact project-site road distances are pending verification.',
    };
  }

  if (
    effectiveLocationStatus !== 'VERIFIED_PROJECT_LOCATION' ||
    !resolvedOrigin.hasVerifiedProjectCoordinates ||
    resolvedOrigin.latitude === null ||
    resolvedOrigin.longitude === null
  ) {
    return {
      eligible: false,
      locationStatus: 'LOCATION_UNAVAILABLE',
      coordinateSource: 'NONE',
      originCoordinates: null,
      destinationCoordinates: null,
      rejectionStatus: 'ORIGIN_UNAVAILABLE',
      disclosureMessage: 'Project location coordinates are pending verification.',
    };
  }

  const destValidation = validateCoordinatePair(
    destinationInput?.latitude,
    destinationInput?.longitude
  );

  if (
    !destValidation.valid ||
    destValidation.latitude === null ||
    destValidation.longitude === null
  ) {
    return {
      eligible: false,
      locationStatus: 'VERIFIED_PROJECT_LOCATION',
      coordinateSource: 'PROJECT',
      originCoordinates: {
        latitude: resolvedOrigin.latitude,
        longitude: resolvedOrigin.longitude,
      },
      destinationCoordinates: null,
      rejectionStatus: 'DESTINATION_UNAVAILABLE',
      disclosureMessage: 'Destination coordinates are unavailable or invalid.',
    };
  }

  const destPrecision = resolvePlaceCoordinatePrecisionStatus(
    destinationInput?.coordinatePrecisionStatus
  );

  if (!isPlaceCoordinatePrecisionRoutable(destPrecision)) {
    const precisionMeta = getPlaceCoordinatePrecisionMeta(destPrecision);
    return {
      eligible: false,
      locationStatus: 'VERIFIED_PROJECT_LOCATION',
      coordinateSource: 'PROJECT',
      originCoordinates: {
        latitude: resolvedOrigin.latitude,
        longitude: resolvedOrigin.longitude,
      },
      destinationCoordinates: null,
      destinationCoordinatePrecisionStatus: destPrecision,
      isExactEntranceToEntrance: false,
      rejectionStatus: 'DESTINATION_CANDIDATE_NOT_ELIGIBLE',
      disclosureMessage:
        precisionMeta.routeDisclosure ||
        'Destination coordinates are under admin review; road routes and driving directions are disabled.',
    };
  }

  return {
    eligible: true,
    locationStatus: 'VERIFIED_PROJECT_LOCATION',
    coordinateSource: 'PROJECT',
    originCoordinates: {
      latitude: resolvedOrigin.latitude,
      longitude: resolvedOrigin.longitude,
    },
    destinationCoordinates: {
      latitude: destValidation.latitude,
      longitude: destValidation.longitude,
    },
    destinationCoordinatePrecisionStatus: destPrecision,
    isExactEntranceToEntrance: isExactEntranceToEntrancePair(
      'VERIFIED_PROJECT_LOCATION',
      destPrecision
    ),
    rejectionStatus: null,
    disclosureMessage: null,
  };
}

/**
 * Validates raw provider route metrics against physical and numerical sanity bounds.
 * Rejects NaN, Infinity, negative numbers, zero distances for distinct points,
 * or road distances shorter than straight-line geodesic distance (with 0.15 km rounding tolerance).
 */
export function validateProviderRouteMetrics(
  response: ProviderRouteResponse | null | undefined,
  origin: LatLng,
  destination: LatLng
): {
  valid: boolean;
  routeDistanceKm: number | null;
  estimatedDurationSeconds: number | null;
  estimatedDurationMinutes: number | null;
} {
  if (!response || response.status !== 'OK') {
    return {
      valid: false,
      routeDistanceKm: null,
      estimatedDurationSeconds: null,
      estimatedDurationMinutes: null,
    };
  }

  const distMeters = response.distanceMeters;
  const durSeconds = response.durationSeconds;

  if (
    typeof distMeters !== 'number' ||
    typeof durSeconds !== 'number' ||
    !Number.isFinite(distMeters) ||
    !Number.isFinite(durSeconds) ||
    distMeters < 0 ||
    durSeconds < 0
  ) {
    return {
      valid: false,
      routeDistanceKm: null,
      estimatedDurationSeconds: null,
      estimatedDurationMinutes: null,
    };
  }

  const geodesicKm = calculateGeodesicDistanceKm(origin, destination) ?? 0;

  // If points are meaningfully distinct (> 100m apart), distance and duration must be > 0
  if (geodesicKm > 0.1 && (distMeters <= 0 || durSeconds <= 0)) {
    return {
      valid: false,
      routeDistanceKm: null,
      estimatedDurationSeconds: null,
      estimatedDurationMinutes: null,
    };
  }

  // Physical upper bound sanity check (500 km / 24 hours for regional connectivity)
  if (distMeters > 500_000 || durSeconds > 86_400) {
    return {
      valid: false,
      routeDistanceKm: null,
      estimatedDurationSeconds: null,
      estimatedDurationMinutes: null,
    };
  }

  const rawRoadKm = distMeters / 1000.0;

  // Road distance cannot be physically shorter than straight-line geodesic distance (allowing 0.15 km tolerance for snapping/rounding)
  if (geodesicKm > 0.3 && rawRoadKm + 0.15 < geodesicKm) {
    return {
      valid: false,
      routeDistanceKm: null,
      estimatedDurationSeconds: null,
      estimatedDurationMinutes: null,
    };
  }

  const routeDistanceKm = Math.round(rawRoadKm * 10) / 10;
  const estimatedDurationSeconds = Math.round(durSeconds);
  const estimatedDurationMinutes =
    estimatedDurationSeconds > 0 ? Math.max(1, Math.round(estimatedDurationSeconds / 60)) : 0;

  return {
    valid: true,
    routeDistanceKm,
    estimatedDurationSeconds,
    estimatedDurationMinutes,
  };
}

interface CachedRouteEntry {
  key: string;
  originId?: string;
  destinationId?: string;
  provider: RoutingProviderId;
  routeDistanceKm: number;
  estimatedDurationSeconds: number;
  estimatedDurationMinutes: number;
  calculatedAt: string;
  cachedAtMs: number;
  expiresAtMs: number;
  maxCacheAgeSeconds: number;
}

interface CachedRouteGeometryEntry extends CachedRouteEntry {
  geometry: RouteGeometryLineString;
}

/**
 * Default No-Op Provider Adapter when no external road-routing provider is enabled.
 */
export class UnconfiguredRoadRoutingAdapter implements RoadRoutingProviderAdapter {
  public readonly providerId: RoutingProviderId = 'NONE';

  isConfigured(): boolean {
    return false;
  }

  async computeDrivingRoute(): Promise<ProviderRouteResponse> {
    return {
      status: 'ERROR',
      errorMessage: 'No road-routing provider is currently configured.',
    };
  }
}

export interface RoadRoutingServiceOptions {
  adapter?: RoadRoutingProviderAdapter;
  persistentStore?: PersistentRouteCacheStore | null;
  requestedCacheTtlSeconds?: number | null;
  timeoutMs?: number;
  maxRequestsPerMinute?: number;
  maxRequestsPerDay?: number;
  maxCacheEntries?: number;
  nowFn?: () => number;
}

/**
 * Provider-Independent Server-Side Road-Routing Service (Phase 2–4 Hardened).
 *
 * Guarantees:
 * 1. Enforces Phase 1 coordinate eligibility: only VERIFIED_PROJECT_LOCATION origins can request exact road routes.
 * 2. Strictly separates ROAD_ROUTE distance from GEODESIC_STRAIGHT_LINE distance.
 * 3. Never substitutes geodesic distance as road distance when a provider fails or is unconfigured.
 * 4. Enforces provider-specific cache retention policies, coordinate-change invalidation,
 *    bounded LRU memory cap (`maxCacheEntries`), in-flight request deduplication, L2 DB cache (when ToS-permitted),
 *    and operational rate/budget controls.
 */
export class RoadRoutingService {
  private adapter: RoadRoutingProviderAdapter;
  private persistentStore: PersistentRouteCacheStore | null;
  private requestedCacheTtlSeconds: number | null | undefined;
  private timeoutMs: number;
  private maxRequestsPerMinute: number;
  private maxRequestsPerDay: number;
  private maxCacheEntries: number;
  private nowFn: () => number;

  private cache = new Map<string, CachedRouteEntry>();
  private geometryCache = new Map<string, CachedRouteGeometryEntry>();
  private inFlight = new Map<string, Promise<RoadRouteResult>>();
  private inFlightGeometry = new Map<string, Promise<RoadRouteGeometryResult>>();
  private evictedCacheCount = 0;

  private minuteWindowStartMs = 0;
  private minuteRequestCount = 0;
  private dayWindowStartMs = 0;
  private dayRequestCount = 0;

  constructor(options?: RoadRoutingServiceOptions) {
    this.adapter = options?.adapter ?? new UnconfiguredRoadRoutingAdapter();
    this.persistentStore =
      options?.persistentStore === undefined
        ? projectPlaceRouteRepositoryPostgres
        : options.persistentStore;
    this.requestedCacheTtlSeconds = options?.requestedCacheTtlSeconds;
    this.timeoutMs = options?.timeoutMs ?? 2000;
    this.maxRequestsPerMinute = options?.maxRequestsPerMinute ?? 40;
    this.maxRequestsPerDay = options?.maxRequestsPerDay ?? 1500;
    this.maxCacheEntries =
      options?.maxCacheEntries !== undefined &&
      Number.isFinite(options.maxCacheEntries) &&
      options.maxCacheEntries >= 1
        ? Math.floor(options.maxCacheEntries)
        : 500;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  /**
   * Returns the active provider identifier.
   */
  getProviderId(): RoutingProviderId {
    return this.adapter.providerId;
  }

  /**
   * Returns true when a real routing provider adapter is configured and ready.
   */
  isProviderConfigured(): boolean {
    return this.adapter.providerId !== 'NONE' && this.adapter.isConfigured();
  }

  private clearL1ProjectRoutes(projectId: string): number {
    let removed = 0;
    for (const [key, entry] of this.cache.entries()) {
      if (entry.originId === projectId || key.includes(`:${projectId}@`)) {
        this.cache.delete(key);
        removed += 1;
      }
    }
    for (const [key, entry] of this.geometryCache.entries()) {
      if (entry.originId === projectId || key.includes(`:${projectId}@`)) {
        this.geometryCache.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * Invalidates all cached routes AND route geometries associated with a specific project/origin ID.
   */
  invalidateProjectRoutes(projectId: string): number {
    const removed = this.clearL1ProjectRoutes(projectId);
    if (this.persistentStore && isValidUuid(projectId)) {
      void this.persistentStore.invalidateByProjectId(projectId).catch(() => {});
    }
    return removed;
  }

  async invalidateProjectRoutesAsync(projectId: string): Promise<number> {
    const l1Removed = this.clearL1ProjectRoutes(projectId);
    if (this.persistentStore && isValidUuid(projectId)) {
      const l2Removed = await this.persistentStore.invalidateByProjectId(projectId);
      return l1Removed + l2Removed;
    }
    return l1Removed;
  }

  private clearL1DestinationRoutes(destinationId: string): number {
    let removed = 0;
    for (const [key, entry] of this.cache.entries()) {
      if (entry.destinationId === destinationId || key.includes(`->${destinationId}@`)) {
        this.cache.delete(key);
        removed += 1;
      }
    }
    for (const [key, entry] of this.geometryCache.entries()) {
      if (entry.destinationId === destinationId || key.includes(`->${destinationId}@`)) {
        this.geometryCache.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /**
   * Invalidates all cached routes AND route geometries referencing a modified destination POI.
   */
  invalidateDestinationRoutes(destinationId: string): number {
    const removed = this.clearL1DestinationRoutes(destinationId);
    if (this.persistentStore && isValidUuid(destinationId)) {
      void this.persistentStore.invalidateByPlaceId(destinationId).catch(() => {});
    }
    return removed;
  }

  async invalidateDestinationRoutesAsync(destinationId: string): Promise<number> {
    const l1Removed = this.clearL1DestinationRoutes(destinationId);
    if (this.persistentStore && isValidUuid(destinationId)) {
      const l2Removed = await this.persistentStore.invalidateByPlaceId(destinationId);
      return l1Removed + l2Removed;
    }
    return l1Removed;
  }

  /**
   * Clears both route summary and route geometry caches.
   */
  clearCache(): void {
    this.cache.clear();
    this.geometryCache.clear();
  }

  /**
   * Prunes expired entries and evicts oldest LRU entries if cache exceeds maxCacheEntries.
   */
  private pruneAndEvictCache(nowMs: number, incomingCount: number = 0): void {
    for (const [key, entry] of this.cache.entries()) {
      if (nowMs > entry.expiresAtMs) {
        this.cache.delete(key);
      }
    }

    const targetMax = Math.max(0, this.maxCacheEntries - incomingCount);
    while (this.cache.size > targetMax) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
      this.evictedCacheCount += 1;
    }

    for (const [key, entry] of this.geometryCache.entries()) {
      if (nowMs > entry.expiresAtMs) {
        this.geometryCache.delete(key);
      }
    }

    const maxGeomEntries = Math.max(25, Math.floor(this.maxCacheEntries / 2));
    while (this.geometryCache.size > maxGeomEntries) {
      const oldestKey = this.geometryCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.geometryCache.delete(oldestKey);
      this.evictedCacheCount += 1;
    }
  }

  /**
   * Returns current cache and quota telemetry for diagnostics and tests.
   */
  getDiagnostics(): {
    provider: RoutingProviderId;
    isConfigured: boolean;
    cacheSize: number;
    geometryCacheSize: number;
    maxCacheEntries: number;
    evictedCacheCount: number;
    inFlightCount: number;
    effectiveCacheTtlSeconds: number;
    minuteRequestCount: number;
    dayRequestCount: number;
    isProcessLocalState: boolean;
  } {
    return {
      provider: this.adapter.providerId,
      isConfigured: this.adapter.isConfigured(),
      cacheSize: this.cache.size,
      geometryCacheSize: this.geometryCache.size,
      maxCacheEntries: this.maxCacheEntries,
      evictedCacheCount: this.evictedCacheCount,
      inFlightCount: this.inFlight.size + this.inFlightGeometry.size,
      effectiveCacheTtlSeconds: resolveEffectiveCacheTtlSeconds(
        this.adapter.providerId,
        this.requestedCacheTtlSeconds
      ),
      minuteRequestCount: this.minuteRequestCount,
      dayRequestCount: this.dayRequestCount,
      isProcessLocalState: true,
    };
  }

  private checkAndIncrementBudget(): boolean {
    const now = this.nowFn();
    if (now - this.minuteWindowStartMs >= 60_000) {
      this.minuteWindowStartMs = now;
      this.minuteRequestCount = 0;
    }
    if (now - this.dayWindowStartMs >= 86_400_000) {
      this.dayWindowStartMs = now;
      this.dayRequestCount = 0;
    }

    if (
      this.minuteRequestCount >= this.maxRequestsPerMinute ||
      this.dayRequestCount >= this.maxRequestsPerDay
    ) {
      return false;
    }

    this.minuteRequestCount += 1;
    this.dayRequestCount += 1;
    return true;
  }

  /**
   * Resolves a road route from a project origin to a destination POI.
   * Never fabricates road distance from straight-line geodesic distance.
   */
  async getProjectRoadRoute(
    originInput: ProjectRouteOriginInput | null | undefined,
    destinationInput: RouteDestinationInput | null | undefined,
    options?: { bypassCache?: boolean; timeoutMs?: number }
  ): Promise<RoadRouteResult> {
    const eligibility = evaluateProjectRouteEligibility(originInput, destinationInput);

    // Case 1: Origin or Destination is NOT eligible for exact project-specific road routing
    if (
      !eligibility.eligible ||
      !eligibility.originCoordinates ||
      !eligibility.destinationCoordinates
    ) {
      return {
        isRoadRouteAvailable: false,
        routeStatus: eligibility.rejectionStatus ?? 'ORIGIN_UNAVAILABLE',
        errorCode: null,
        distanceMetric: 'UNAVAILABLE',
        provider: 'NONE',
        routeDistanceKm: null,
        formattedRouteDistance: null,
        estimatedDurationMinutes: null,
        estimatedDurationSeconds: null,
        formattedDuration: null,
        geodesicDistanceKm: null,
        formattedGeodesicDistance: null,
        originLocationStatus: eligibility.locationStatus,
        originCoordinateSource: eligibility.coordinateSource,
        destinationCoordinatePrecisionStatus: eligibility.destinationCoordinatePrecisionStatus,
        isExactEntranceToEntrance: false,
        calculatedAt: null,
        cache: {
          status: 'NOT_APPLICABLE',
          key: null,
          cachedAt: null,
          expiresAt: null,
          maxCacheAgeSeconds: null,
        },
        attribution: null,
        disclosureMessage: eligibility.disclosureMessage,
      };
    }

    const origin = eligibility.originCoordinates;
    const destination = eligibility.destinationCoordinates;
    const destPrecision =
      eligibility.destinationCoordinatePrecisionStatus ??
      resolvePlaceCoordinatePrecisionStatus(destinationInput?.coordinatePrecisionStatus);
    const isExactEntranceToEntrance = Boolean(eligibility.isExactEntranceToEntrance);
    const geodesicKm = calculateGeodesicDistanceKm(origin, destination);
    const formattedGeodesic =
      geodesicKm !== null ? `${formatDistanceKm(geodesicKm)} (straight-line)` : null;

    const providerId = this.adapter.providerId;
    const policy = PROVIDER_CACHE_POLICIES[providerId] || PROVIDER_CACHE_POLICIES.NONE;
    const effectiveTtlSeconds = resolveEffectiveCacheTtlSeconds(
      providerId,
      this.requestedCacheTtlSeconds
    );

    // Case 2: Provider is unconfigured / disabled
    if (providerId === 'NONE' || !this.adapter.isConfigured()) {
      return this.applyDestinationPrecision(
        this.buildFallbackUnavailableRoute({
          routeStatus: 'PROVIDER_UNCONFIGURED',
          errorCode: 'UNCONFIGURED',
          provider: providerId,
          origin,
          destination,
          geodesicKm,
          formattedGeodesic,
          cacheStatus: 'NOT_APPLICABLE',
          cacheKey: null,
          disclosureMessage:
            'Road-route provider is not configured; displaying straight-line geodesic distance only.',
        }),
        destPrecision,
        isExactEntranceToEntrance
      );
    }

    const cacheKey = buildRouteCacheKey({
      provider: providerId,
      origin,
      destination,
      originId: originInput?.projectId || originInput?.projectSlug,
      destinationId: destinationInput?.destinationId,
    });

    const nowMs = this.nowFn();

    // Case 3: Check L1 + L2 Cache (unless bypassed or caching disabled)
    if (!options?.bypassCache && effectiveTtlSeconds > 0) {
      const cached = this.cache.get(cacheKey);
      if (cached) {
        if (nowMs <= cached.expiresAtMs) {
          // Promote in Map insertion order to maintain LRU ordering
          this.cache.delete(cacheKey);
          this.cache.set(cacheKey, cached);
          return this.applyDestinationPrecision(
            {
              isRoadRouteAvailable: true,
              routeStatus: 'ROUTE_AVAILABLE',
              errorCode: null,
              distanceMetric: 'ROAD_ROUTE',
              provider: cached.provider,
              routeDistanceKm: cached.routeDistanceKm,
              formattedRouteDistance: formatDistanceKm(cached.routeDistanceKm),
              estimatedDurationMinutes: cached.estimatedDurationMinutes,
              estimatedDurationSeconds: cached.estimatedDurationSeconds,
              formattedDuration: formatDrivingDuration(cached.estimatedDurationSeconds),
              geodesicDistanceKm: geodesicKm,
              formattedGeodesicDistance: formattedGeodesic,
              originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
              originCoordinateSource: 'PROJECT',
              calculatedAt: cached.calculatedAt,
              cache: {
                status: 'HIT',
                key: cacheKey,
                cachedAt: new Date(cached.cachedAtMs).toISOString(),
                expiresAt: new Date(cached.expiresAtMs).toISOString(),
                maxCacheAgeSeconds: cached.maxCacheAgeSeconds,
              },
              attribution: policy.requiredAttribution,
              disclosureMessage: null,
            },
            destPrecision,
            isExactEntranceToEntrance
          );
        } else {
          this.cache.delete(cacheKey);
        }
      }

      if (
        policy.allowPersistentStorage &&
        this.persistentStore &&
        isValidUuid(originInput?.projectId) &&
        isValidUuid(destinationInput?.destinationId)
      ) {
        const l2 = await this.persistentStore.getCachedRoute({
          projectId: originInput.projectId,
          placeId: destinationInput.destinationId,
          profile: 'driving-car',
          originCoordHash: computeCoordHash(origin.latitude, origin.longitude),
          destinationCoordHash: computeCoordHash(destination.latitude, destination.longitude),
        });
        if (
          l2 &&
          l2.routeDistanceKm !== null &&
          l2.estimatedDurationSeconds !== null
        ) {
          const cachedAtMs = l2.computedAt.getTime();
          const expiresAtMs = l2.expiresAt.getTime();
          const durationMinutes =
            l2.estimatedDurationSeconds > 0
              ? Math.max(1, Math.round(l2.estimatedDurationSeconds / 60))
              : 0;
          const calculatedAt = l2.computedAt.toISOString();
          this.pruneAndEvictCache(nowMs, 1);
          this.cache.set(cacheKey, {
            key: cacheKey,
            originId: originInput.projectId,
            destinationId: destinationInput.destinationId,
            provider: l2.routingProvider,
            routeDistanceKm: l2.routeDistanceKm,
            estimatedDurationSeconds: l2.estimatedDurationSeconds,
            estimatedDurationMinutes: durationMinutes,
            calculatedAt,
            cachedAtMs,
            expiresAtMs,
            maxCacheAgeSeconds: effectiveTtlSeconds,
          });
          return this.applyDestinationPrecision(
            {
              isRoadRouteAvailable: true,
              routeStatus: 'ROUTE_AVAILABLE',
              errorCode: null,
              distanceMetric: 'ROAD_ROUTE',
              provider: l2.routingProvider,
              routeDistanceKm: l2.routeDistanceKm,
              formattedRouteDistance: formatDistanceKm(l2.routeDistanceKm),
              estimatedDurationMinutes: durationMinutes,
              estimatedDurationSeconds: l2.estimatedDurationSeconds,
              formattedDuration: formatDrivingDuration(l2.estimatedDurationSeconds),
              geodesicDistanceKm: geodesicKm,
              formattedGeodesicDistance: formattedGeodesic,
              originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
              originCoordinateSource: 'PROJECT',
              calculatedAt,
              cache: {
                status: 'HIT',
                key: cacheKey,
                cachedAt: calculatedAt,
                expiresAt: l2.expiresAt.toISOString(),
                maxCacheAgeSeconds: effectiveTtlSeconds,
              },
              attribution: l2.attribution ?? policy.requiredAttribution,
              disclosureMessage: null,
            },
            destPrecision,
            isExactEntranceToEntrance
          );
        }
      }
    }

    // Case 4: In-Flight Request Deduplication
    const existingInFlight = this.inFlight.get(cacheKey);
    if (existingInFlight) {
      return this.applyDestinationPrecision(
        await existingInFlight,
        destPrecision,
        isExactEntranceToEntrance
      );
    }

    const executionPromise = this.executeProviderRouteRequest({
      cacheKey,
      originId: originInput?.projectId || originInput?.projectSlug,
      destinationId: destinationInput?.destinationId,
      providerId,
      policy,
      effectiveTtlSeconds,
      origin,
      destination,
      geodesicKm,
      formattedGeodesic,
      bypassCache: Boolean(options?.bypassCache),
      timeoutMs: options?.timeoutMs,
    });

    this.inFlight.set(cacheKey, executionPromise);
    try {
      return this.applyDestinationPrecision(
        await executionPromise,
        destPrecision,
        isExactEntranceToEntrance
      );
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }

  /**
   * Tier 1: Resolves driving routes from 1 verified project origin to N destinations
   * using a single batched Matrix API request for all cache misses.
   * Falls back to bounded single-route calls if the active adapter does not expose computeDrivingMatrix.
   */
  async getProjectRoadRoutesMatrix(
    originInput: ProjectRouteOriginInput | null | undefined,
    destinationInputs: RouteDestinationInput[],
    options?: { bypassCache?: boolean; timeoutMs?: number }
  ): Promise<RoadRouteResult[]> {
    if (!destinationInputs || destinationInputs.length === 0) {
      return [];
    }

    const providerId = this.adapter.providerId;
    const policy = PROVIDER_CACHE_POLICIES[providerId] || PROVIDER_CACHE_POLICIES.NONE;
    const effectiveTtlSeconds = resolveEffectiveCacheTtlSeconds(
      providerId,
      this.requestedCacheTtlSeconds
    );
    const nowMs = this.nowFn();
    const originId = originInput?.projectId || originInput?.projectSlug;

    const results: Array<RoadRouteResult | null> = destinationInputs.map(() => null);
    const misses: Array<{
      index: number;
      origin: LatLng;
      destination: LatLng;
      destinationId?: string;
      cacheKey: string;
      geodesicKm: number | null;
      formattedGeodesic: string | null;
      destPrecision: PlaceCoordinatePrecisionStatus;
      isExactEntranceToEntrance: boolean;
    }> = [];

    for (let i = 0; i < destinationInputs.length; i++) {
      const destInput = destinationInputs[i];
      const eligibility = evaluateProjectRouteEligibility(originInput, destInput);

      if (
        !eligibility.eligible ||
        !eligibility.originCoordinates ||
        !eligibility.destinationCoordinates
      ) {
        results[i] = {
          isRoadRouteAvailable: false,
          routeStatus: eligibility.rejectionStatus ?? 'ORIGIN_UNAVAILABLE',
          errorCode: null,
          distanceMetric: 'UNAVAILABLE',
          provider: 'NONE',
          routeDistanceKm: null,
          formattedRouteDistance: null,
          estimatedDurationMinutes: null,
          estimatedDurationSeconds: null,
          formattedDuration: null,
          geodesicDistanceKm: null,
          formattedGeodesicDistance: null,
          originLocationStatus: eligibility.locationStatus,
          originCoordinateSource: eligibility.coordinateSource,
          destinationCoordinatePrecisionStatus: eligibility.destinationCoordinatePrecisionStatus,
          isExactEntranceToEntrance: false,
          calculatedAt: null,
          cache: {
            status: 'NOT_APPLICABLE',
            key: null,
            cachedAt: null,
            expiresAt: null,
            maxCacheAgeSeconds: null,
          },
          attribution: null,
          disclosureMessage: eligibility.disclosureMessage,
        };
        continue;
      }

      const origin = eligibility.originCoordinates;
      const destination = eligibility.destinationCoordinates;
      const destPrecision =
        eligibility.destinationCoordinatePrecisionStatus ??
        resolvePlaceCoordinatePrecisionStatus(destInput?.coordinatePrecisionStatus);
      const isExactEntranceToEntrance = Boolean(eligibility.isExactEntranceToEntrance);
      const geodesicKm = calculateGeodesicDistanceKm(origin, destination);
      const formattedGeodesic =
        geodesicKm !== null ? `${formatDistanceKm(geodesicKm)} (straight-line)` : null;

      if (providerId === 'NONE' || !this.adapter.isConfigured()) {
        results[i] = this.applyDestinationPrecision(
          this.buildFallbackUnavailableRoute({
            routeStatus: 'PROVIDER_UNCONFIGURED',
            errorCode: 'UNCONFIGURED',
            provider: providerId,
            origin,
            destination,
            geodesicKm,
            formattedGeodesic,
            cacheStatus: 'NOT_APPLICABLE',
            cacheKey: null,
            disclosureMessage:
              'Road-route provider is not configured; displaying straight-line geodesic distance only.',
          }),
          destPrecision,
          isExactEntranceToEntrance
        );
        continue;
      }

      const cacheKey = buildRouteCacheKey({
        provider: providerId,
        origin,
        destination,
        originId,
        destinationId: destInput?.destinationId,
      });

      if (!options?.bypassCache && effectiveTtlSeconds > 0) {
        const cached = this.cache.get(cacheKey);
        if (cached && nowMs <= cached.expiresAtMs) {
          this.cache.delete(cacheKey);
          this.cache.set(cacheKey, cached);
          results[i] = this.applyDestinationPrecision(
            {
              isRoadRouteAvailable: true,
              routeStatus: 'ROUTE_AVAILABLE',
              errorCode: null,
              distanceMetric: 'ROAD_ROUTE',
              provider: cached.provider,
              routeDistanceKm: cached.routeDistanceKm,
              formattedRouteDistance: formatDistanceKm(cached.routeDistanceKm),
              estimatedDurationMinutes: cached.estimatedDurationMinutes,
              estimatedDurationSeconds: cached.estimatedDurationSeconds,
              formattedDuration: formatDrivingDuration(cached.estimatedDurationSeconds),
              geodesicDistanceKm: geodesicKm,
              formattedGeodesicDistance: formattedGeodesic,
              originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
              originCoordinateSource: 'PROJECT',
              calculatedAt: cached.calculatedAt,
              cache: {
                status: 'HIT',
                key: cacheKey,
                cachedAt: new Date(cached.cachedAtMs).toISOString(),
                expiresAt: new Date(cached.expiresAtMs).toISOString(),
                maxCacheAgeSeconds: cached.maxCacheAgeSeconds,
              },
              attribution: policy.requiredAttribution,
              disclosureMessage: null,
            },
            destPrecision,
            isExactEntranceToEntrance
          );
          continue;
        } else if (cached) {
          this.cache.delete(cacheKey);
        }
      }

      misses.push({
        index: i,
        origin,
        destination,
        destinationId: destInput?.destinationId,
        cacheKey,
        geodesicKm,
        formattedGeodesic,
        destPrecision,
        isExactEntranceToEntrance,
      });
    }

    if (misses.length === 0) {
      return results as RoadRouteResult[];
    }

    // L2 Persistent Route Cache lookup for remaining L1 misses (only if ToS allows persistent storage)
    let remainingMisses = misses;
    if (
      !options?.bypassCache &&
      effectiveTtlSeconds > 0 &&
      policy.allowPersistentStorage &&
      this.persistentStore &&
      isValidUuid(originInput?.projectId)
    ) {
      const originCoordHash = computeCoordHash(misses[0].origin.latitude, misses[0].origin.longitude);
      const missPlaceIds = misses
        .map((m) => m.destinationId)
        .filter((id): id is string => isValidUuid(id));

      if (missPlaceIds.length > 0) {
        const l2Hits = await this.persistentStore.getCachedRoutesForProject({
          projectId: originInput.projectId,
          placeIds: missPlaceIds,
          profile: 'driving-car',
          originCoordHash,
        });

        const nextMisses: typeof misses = [];
        for (const miss of misses) {
          const row = miss.destinationId ? l2Hits.get(miss.destinationId) : undefined;
          const expectedDestHash = computeCoordHash(miss.destination.latitude, miss.destination.longitude);
          if (
            row &&
            row.destinationCoordHash === expectedDestHash &&
            row.routeDistanceKm !== null &&
            row.estimatedDurationSeconds !== null
          ) {
            const cachedAtMs = row.computedAt.getTime();
            const expiresAtMs = row.expiresAt.getTime();
            const durationMinutes =
              row.estimatedDurationSeconds > 0
                ? Math.max(1, Math.round(row.estimatedDurationSeconds / 60))
                : 0;
            const calculatedAt = row.computedAt.toISOString();

            this.pruneAndEvictCache(nowMs, 1);
            this.cache.set(miss.cacheKey, {
              key: miss.cacheKey,
              originId: originInput.projectId,
              destinationId: miss.destinationId,
              provider: row.routingProvider,
              routeDistanceKm: row.routeDistanceKm,
              estimatedDurationSeconds: row.estimatedDurationSeconds,
              estimatedDurationMinutes: durationMinutes,
              calculatedAt,
              cachedAtMs,
              expiresAtMs,
              maxCacheAgeSeconds: effectiveTtlSeconds,
            });

            results[miss.index] = this.applyDestinationPrecision(
              {
                isRoadRouteAvailable: true,
                routeStatus: 'ROUTE_AVAILABLE',
                errorCode: null,
                distanceMetric: 'ROAD_ROUTE',
                provider: row.routingProvider,
                routeDistanceKm: row.routeDistanceKm,
                formattedRouteDistance: formatDistanceKm(row.routeDistanceKm),
                estimatedDurationMinutes: durationMinutes,
                estimatedDurationSeconds: row.estimatedDurationSeconds,
                formattedDuration: formatDrivingDuration(row.estimatedDurationSeconds),
                geodesicDistanceKm: miss.geodesicKm,
                formattedGeodesicDistance: miss.formattedGeodesic,
                originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
                originCoordinateSource: 'PROJECT',
                calculatedAt,
                cache: {
                  status: 'HIT',
                  key: miss.cacheKey,
                  cachedAt: calculatedAt,
                  expiresAt: row.expiresAt.toISOString(),
                  maxCacheAgeSeconds: effectiveTtlSeconds,
                },
                attribution: row.attribution ?? policy.requiredAttribution,
                disclosureMessage: null,
              },
              miss.destPrecision,
              miss.isExactEntranceToEntrance
            );
          } else {
            nextMisses.push(miss);
          }
        }
        remainingMisses = nextMisses;
      }
    }

    if (remainingMisses.length === 0) {
      return results as RoadRouteResult[];
    }

    // Replace reference below with remainingMisses
    const activeMisses = remainingMisses;

    // If adapter does not support batch Matrix API, fall back safely to per-destination requests
    if (typeof this.adapter.computeDrivingMatrix !== 'function') {
      const individualResults = await Promise.all(
        activeMisses.map((miss) =>
          this.getProjectRoadRoute(originInput, destinationInputs[miss.index], options)
        )
      );
      activeMisses.forEach((miss, idx) => {
        results[miss.index] = individualResults[idx];
      });
      return results as RoadRouteResult[];
    }

    // Budget check consumes ONE call for the entire N-destination matrix batch!
    if (!this.checkAndIncrementBudget()) {
      for (const miss of activeMisses) {
        results[miss.index] = this.applyDestinationPrecision(
          this.buildFallbackUnavailableRoute({
            routeStatus: 'APPLICATION_BUDGET_EXCEEDED',
            errorCode: 'APPLICATION_BUDGET_EXCEEDED',
            provider: providerId,
            geodesicKm: miss.geodesicKm,
            formattedGeodesic: miss.formattedGeodesic,
            cacheStatus: 'BYPASS',
            cacheKey: miss.cacheKey,
            disclosureMessage:
              'Application road-routing rate limit or daily budget reached; falling back to explicitly labeled straight-line geodesic distance.',
          }),
          miss.destPrecision,
          miss.isExactEntranceToEntrance
        );
      }
      return results as RoadRouteResult[];
    }

    const effectiveTimeoutMs =
      options?.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? Math.min(options.timeoutMs, Math.max(this.timeoutMs, 3500))
        : Math.max(this.timeoutMs, 3500);

    let matrixResponses: ProviderRouteResponse[];
    try {
      matrixResponses = await this.adapter.computeDrivingMatrix(
        activeMisses[0].origin,
        activeMisses.map((m) => m.destination),
        { timeoutMs: effectiveTimeoutMs }
      );
    } catch (err: unknown) {
      const isTimeout =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      for (const miss of activeMisses) {
        results[miss.index] = this.applyDestinationPrecision(
          this.buildFallbackUnavailableRoute({
            routeStatus: isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
            errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
            provider: providerId,
            geodesicKm: miss.geodesicKm,
            formattedGeodesic: miss.formattedGeodesic,
            cacheStatus: 'MISS',
            cacheKey: miss.cacheKey,
            disclosureMessage: isTimeout
              ? 'Road-routing matrix request timed out; road distance unavailable.'
              : 'Road-routing matrix request failed; road distance unavailable.',
          }),
          miss.destPrecision,
          miss.isExactEntranceToEntrance
        );
      }
      return results as RoadRouteResult[];
    }

    const completedAtMs = this.nowFn();
    const calculatedAt = new Date(completedAtMs).toISOString();

    activeMisses.forEach((miss, idx) => {
      const rawResponse = matrixResponses?.[idx];
      const finalized = this.applyDestinationPrecision(
        this.finalizeProviderRouteResponse({
          rawResponse,
          cacheKey: miss.cacheKey,
          originId,
          destinationId: miss.destinationId,
          providerId,
          policy,
          effectiveTtlSeconds,
          origin: miss.origin,
          destination: miss.destination,
          geodesicKm: miss.geodesicKm,
          formattedGeodesic: miss.formattedGeodesic,
          bypassCache: Boolean(options?.bypassCache),
          nowMs: completedAtMs,
          calculatedAt,
        }),
        miss.destPrecision,
        miss.isExactEntranceToEntrance
      );
      results[miss.index] = finalized;

      if (
        finalized.isRoadRouteAvailable &&
        finalized.routeDistanceKm !== null &&
        finalized.estimatedDurationSeconds !== null &&
        !options?.bypassCache &&
        effectiveTtlSeconds > 0
      ) {
        this.persistRouteToL2({
          projectId: originInput?.projectId,
          placeId: miss.destinationId,
          origin: miss.origin,
          destination: miss.destination,
          providerId,
          policy,
          routeDistanceKm: finalized.routeDistanceKm,
          estimatedDurationSeconds: finalized.estimatedDurationSeconds,
          nowMs: completedAtMs,
          effectiveTtlSeconds,
        });
      }
    });

    return results as RoadRouteResult[];
  }

  /**
   * Tier 2: On-demand driving route geometry for interactive map polyline rendering.
   * Only called when a user explicitly selects "View Route". Never fabricates straight-line geometry.
   */
  async getProjectRouteGeometry(
    originInput: ProjectRouteOriginInput | null | undefined,
    destinationInput: RouteDestinationInput | null | undefined,
    options?: { bypassCache?: boolean; timeoutMs?: number }
  ): Promise<RoadRouteGeometryResult> {
    const eligibility = evaluateProjectRouteEligibility(originInput, destinationInput);

    if (
      !eligibility.eligible ||
      !eligibility.originCoordinates ||
      !eligibility.destinationCoordinates
    ) {
      return {
        isRoadRouteAvailable: false,
        routeStatus: eligibility.rejectionStatus ?? 'ORIGIN_UNAVAILABLE',
        errorCode: null,
        distanceMetric: 'UNAVAILABLE',
        provider: 'NONE',
        routeDistanceKm: null,
        formattedRouteDistance: null,
        estimatedDurationMinutes: null,
        estimatedDurationSeconds: null,
        formattedDuration: null,
        geodesicDistanceKm: null,
        formattedGeodesicDistance: null,
        originLocationStatus: eligibility.locationStatus,
        originCoordinateSource: eligibility.coordinateSource,
        destinationCoordinatePrecisionStatus: eligibility.destinationCoordinatePrecisionStatus,
        isExactEntranceToEntrance: false,
        calculatedAt: null,
        cache: {
          status: 'NOT_APPLICABLE',
          key: null,
          cachedAt: null,
          expiresAt: null,
          maxCacheAgeSeconds: null,
        },
        attribution: null,
        disclosureMessage: eligibility.disclosureMessage,
        geometry: null,
        externalDirectionsUrl: null,
      };
    }

    const origin = eligibility.originCoordinates;
    const destination = eligibility.destinationCoordinates;
    const destPrecision =
      eligibility.destinationCoordinatePrecisionStatus ??
      resolvePlaceCoordinatePrecisionStatus(destinationInput?.coordinatePrecisionStatus);
    const precisionMeta = getPlaceCoordinatePrecisionMeta(destPrecision);
    const isExactEntranceToEntrance = Boolean(eligibility.isExactEntranceToEntrance);
    const externalDirectionsUrl = precisionMeta.allowExternalDirections
      ? buildExternalDirectionsUrl(origin, destination)
      : null;
    const geodesicKm = calculateGeodesicDistanceKm(origin, destination);
    const formattedGeodesic =
      geodesicKm !== null ? `${formatDistanceKm(geodesicKm)} (straight-line)` : null;

    const providerId = this.adapter.providerId;
    const policy = PROVIDER_CACHE_POLICIES[providerId] || PROVIDER_CACHE_POLICIES.NONE;
    const effectiveTtlSeconds = resolveEffectiveCacheTtlSeconds(
      providerId,
      this.requestedCacheTtlSeconds
    );

    if (
      providerId === 'NONE' ||
      !this.adapter.isConfigured() ||
      typeof this.adapter.computeDrivingRouteGeometry !== 'function'
    ) {
      return this.applyDestinationPrecision(
        {
          ...this.buildFallbackUnavailableRoute({
            routeStatus: 'PROVIDER_UNCONFIGURED',
            errorCode: 'UNCONFIGURED',
            provider: providerId,
            origin,
            destination,
            geodesicKm,
            formattedGeodesic,
            cacheStatus: 'NOT_APPLICABLE',
            cacheKey: null,
            disclosureMessage:
              'On-demand road route geometry provider is not configured. You can open turn-by-turn directions externally.',
          }),
          geometry: null,
          externalDirectionsUrl,
        },
        destPrecision,
        isExactEntranceToEntrance
      );
    }

    const originId = originInput?.projectId || originInput?.projectSlug;
    const destinationId = destinationInput?.destinationId;
    const cacheKey = buildRouteGeometryCacheKey({
      provider: providerId,
      origin,
      destination,
      originId,
      destinationId,
    });

    const nowMs = this.nowFn();
    if (!options?.bypassCache && effectiveTtlSeconds > 0) {
      const cached = this.geometryCache.get(cacheKey);
      if (cached) {
        if (nowMs <= cached.expiresAtMs) {
          this.geometryCache.delete(cacheKey);
          this.geometryCache.set(cacheKey, cached);
          return {
            isRoadRouteAvailable: true,
            routeStatus: 'ROUTE_AVAILABLE',
            errorCode: null,
            distanceMetric: 'ROAD_ROUTE',
            provider: cached.provider,
            routeDistanceKm: cached.routeDistanceKm,
            formattedRouteDistance: formatDistanceKm(cached.routeDistanceKm),
            estimatedDurationMinutes: cached.estimatedDurationMinutes,
            estimatedDurationSeconds: cached.estimatedDurationSeconds,
            formattedDuration: formatDrivingDuration(cached.estimatedDurationSeconds),
            geodesicDistanceKm: geodesicKm,
            formattedGeodesicDistance: formattedGeodesic,
            originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
            originCoordinateSource: 'PROJECT',
            destinationCoordinatePrecisionStatus: destPrecision,
            isExactEntranceToEntrance,
            calculatedAt: cached.calculatedAt,
            cache: {
              status: 'HIT',
              key: cacheKey,
              cachedAt: new Date(cached.cachedAtMs).toISOString(),
              expiresAt: new Date(cached.expiresAtMs).toISOString(),
              maxCacheAgeSeconds: cached.maxCacheAgeSeconds,
            },
            attribution: policy.requiredAttribution,
            disclosureMessage: precisionMeta.routeDisclosure,
            geometry: cached.geometry,
            externalDirectionsUrl,
          };
        } else {
          this.geometryCache.delete(cacheKey);
        }
      }

      if (
        policy.allowPersistentStorage &&
        this.persistentStore &&
        isValidUuid(originInput?.projectId) &&
        isValidUuid(destinationId)
      ) {
        const l2 = await this.persistentStore.getCachedRoute({
          projectId: originInput.projectId,
          placeId: destinationId,
          profile: 'driving-car',
          originCoordHash: computeCoordHash(origin.latitude, origin.longitude),
          destinationCoordHash: computeCoordHash(destination.latitude, destination.longitude),
        });

        if (
          l2 &&
          l2.routeGeometryGeojson &&
          l2.routeDistanceKm !== null &&
          l2.estimatedDurationSeconds !== null
        ) {
          const cachedAtMs = l2.computedAt.getTime();
          const expiresAtMs = l2.expiresAt.getTime();
          const durationMinutes =
            l2.estimatedDurationSeconds > 0
              ? Math.max(1, Math.round(l2.estimatedDurationSeconds / 60))
              : 0;
          const calculatedAt = l2.computedAt.toISOString();

          this.pruneAndEvictCache(nowMs, 1);
          this.geometryCache.set(cacheKey, {
            key: cacheKey,
            originId: originInput.projectId,
            destinationId,
            provider: l2.routingProvider,
            routeDistanceKm: l2.routeDistanceKm,
            estimatedDurationSeconds: l2.estimatedDurationSeconds,
            estimatedDurationMinutes: durationMinutes,
            calculatedAt,
            cachedAtMs,
            expiresAtMs,
            maxCacheAgeSeconds: effectiveTtlSeconds,
            geometry: l2.routeGeometryGeojson,
          });

          return {
            isRoadRouteAvailable: true,
            routeStatus: 'ROUTE_AVAILABLE',
            errorCode: null,
            distanceMetric: 'ROAD_ROUTE',
            provider: l2.routingProvider,
            routeDistanceKm: l2.routeDistanceKm,
            formattedRouteDistance: formatDistanceKm(l2.routeDistanceKm),
            estimatedDurationMinutes: durationMinutes,
            estimatedDurationSeconds: l2.estimatedDurationSeconds,
            formattedDuration: formatDrivingDuration(l2.estimatedDurationSeconds),
            geodesicDistanceKm: geodesicKm,
            formattedGeodesicDistance: formattedGeodesic,
            originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
            originCoordinateSource: 'PROJECT',
            destinationCoordinatePrecisionStatus: destPrecision,
            isExactEntranceToEntrance,
            calculatedAt,
            cache: {
              status: 'HIT',
              key: cacheKey,
              cachedAt: calculatedAt,
              expiresAt: l2.expiresAt.toISOString(),
              maxCacheAgeSeconds: effectiveTtlSeconds,
            },
            attribution: l2.attribution ?? policy.requiredAttribution,
            disclosureMessage: precisionMeta.routeDisclosure,
            geometry: l2.routeGeometryGeojson,
            externalDirectionsUrl,
          };
        }
      }
    }

    const existingInFlight = this.inFlightGeometry.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const promise = (async (): Promise<RoadRouteGeometryResult> => {
      if (!this.checkAndIncrementBudget()) {
        return this.applyDestinationPrecision(
          {
            ...this.buildFallbackUnavailableRoute({
              routeStatus: 'APPLICATION_BUDGET_EXCEEDED',
              errorCode: 'APPLICATION_BUDGET_EXCEEDED',
              provider: providerId,
              geodesicKm,
              formattedGeodesic,
              cacheStatus: 'BYPASS',
              cacheKey,
              disclosureMessage:
                'Application routing budget reached. Open external turn-by-turn directions instead.',
            }),
            geometry: null,
            externalDirectionsUrl,
          },
          destPrecision,
          isExactEntranceToEntrance
        );
      }

      const effectiveTimeoutMs =
        options?.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
          ? Math.min(options.timeoutMs, Math.max(this.timeoutMs, 3500))
          : Math.max(this.timeoutMs, 3500);

      let rawResponse: ProviderRouteGeometryResponse;
      try {
        rawResponse = await this.adapter.computeDrivingRouteGeometry!(origin, destination, {
          timeoutMs: effectiveTimeoutMs,
        });
      } catch (err: unknown) {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
        return this.applyDestinationPrecision(
          {
            ...this.buildFallbackUnavailableRoute({
              routeStatus: isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
              errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
              provider: providerId,
              geodesicKm,
              formattedGeodesic,
              cacheStatus: 'MISS',
              cacheKey,
              disclosureMessage: isTimeout
                ? 'Route geometry request timed out. You can still open external directions.'
                : 'Route geometry is temporarily unavailable. You can still open external directions.',
            }),
            geometry: null,
            externalDirectionsUrl,
          },
          destPrecision,
          isExactEntranceToEntrance
        );
      }

      const completedAtMs = this.nowFn();
      const calculatedAt = new Date(completedAtMs).toISOString();
      const finalized = this.finalizeProviderRouteResponse({
        rawResponse,
        cacheKey: buildRouteCacheKey({
          provider: providerId,
          origin,
          destination,
          originId,
          destinationId,
        }),
        originId,
        destinationId,
        providerId,
        policy,
        effectiveTtlSeconds,
        origin,
        destination,
        geodesicKm,
        formattedGeodesic,
        bypassCache: Boolean(options?.bypassCache),
        nowMs: completedAtMs,
        calculatedAt,
      });

      const geometry =
        finalized.isRoadRouteAvailable &&
        rawResponse?.geometry?.type === 'LineString' &&
        Array.isArray(rawResponse.geometry.coordinates) &&
        rawResponse.geometry.coordinates.length >= 2
          ? rawResponse.geometry
          : null;

      if (
        geometry &&
        finalized.routeDistanceKm !== null &&
        finalized.estimatedDurationSeconds !== null &&
        finalized.estimatedDurationMinutes !== null &&
        !options?.bypassCache &&
        effectiveTtlSeconds > 0
      ) {
        const expiresAtMs = completedAtMs + effectiveTtlSeconds * 1000;
        this.pruneAndEvictCache(completedAtMs, 1);
        this.geometryCache.set(cacheKey, {
          key: cacheKey,
          originId,
          destinationId,
          provider: providerId,
          routeDistanceKm: finalized.routeDistanceKm,
          estimatedDurationSeconds: finalized.estimatedDurationSeconds,
          estimatedDurationMinutes: finalized.estimatedDurationMinutes,
          calculatedAt,
          cachedAtMs: completedAtMs,
          expiresAtMs,
          maxCacheAgeSeconds: effectiveTtlSeconds,
          geometry,
        });

        this.persistRouteToL2({
          projectId: originInput?.projectId,
          placeId: destinationId,
          origin,
          destination,
          providerId,
          policy,
          routeDistanceKm: finalized.routeDistanceKm,
          estimatedDurationSeconds: finalized.estimatedDurationSeconds,
          geometry,
          nowMs: completedAtMs,
          effectiveTtlSeconds,
        });
      }

      return this.applyDestinationPrecision(
        {
          ...finalized,
          cache: {
            ...finalized.cache,
            key: cacheKey,
          },
          geometry,
          externalDirectionsUrl,
        },
        destPrecision,
        isExactEntranceToEntrance
      );
    })();

    this.inFlightGeometry.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inFlightGeometry.delete(cacheKey);
    }
  }

  private async executeProviderRouteRequest(params: {
    cacheKey: string;
    originId?: string;
    destinationId?: string;
    providerId: RoutingProviderId;
    policy: (typeof PROVIDER_CACHE_POLICIES)[RoutingProviderId];
    effectiveTtlSeconds: number;
    origin: LatLng;
    destination: LatLng;
    geodesicKm: number | null;
    formattedGeodesic: string | null;
    bypassCache: boolean;
    timeoutMs?: number;
  }): Promise<RoadRouteResult> {
    const {
      cacheKey,
      originId,
      destinationId,
      providerId,
      policy,
      effectiveTtlSeconds,
      origin,
      destination,
      geodesicKm,
      formattedGeodesic,
      bypassCache,
      timeoutMs,
    } = params;

    if (!this.checkAndIncrementBudget()) {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'APPLICATION_BUDGET_EXCEEDED',
        errorCode: 'APPLICATION_BUDGET_EXCEEDED',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'BYPASS',
        cacheKey,
        disclosureMessage:
          'Application road-routing rate limit or daily budget reached; falling back to explicitly labeled straight-line geodesic distance.',
      });
    }

    const effectiveTimeoutMs =
      timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? Math.min(timeoutMs, this.timeoutMs)
        : this.timeoutMs;

    let rawResponse: ProviderRouteResponse;
    try {
      rawResponse = await this.adapter.computeDrivingRoute(origin, destination, {
        timeoutMs: effectiveTimeoutMs,
      });
    } catch (err: unknown) {
      const isTimeout =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'));
      return this.buildFallbackUnavailableRoute({
        routeStatus: isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
        errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage: isTimeout
          ? 'Road-routing provider timed out; road distance unavailable.'
          : 'Road-routing provider request failed; road distance unavailable.',
      });
    }

    const nowMs = this.nowFn();
    const finalized = this.finalizeProviderRouteResponse({
      rawResponse,
      cacheKey,
      originId,
      destinationId,
      providerId,
      policy,
      effectiveTtlSeconds,
      origin,
      destination,
      geodesicKm,
      formattedGeodesic,
      bypassCache,
      nowMs,
      calculatedAt: new Date(nowMs).toISOString(),
    });

    if (
      finalized.isRoadRouteAvailable &&
      finalized.routeDistanceKm !== null &&
      finalized.estimatedDurationSeconds !== null &&
      !bypassCache &&
      effectiveTtlSeconds > 0
    ) {
      this.persistRouteToL2({
        projectId: originId,
        placeId: destinationId,
        origin,
        destination,
        providerId,
        policy,
        routeDistanceKm: finalized.routeDistanceKm,
        estimatedDurationSeconds: finalized.estimatedDurationSeconds,
        nowMs,
        effectiveTtlSeconds,
      });
    }

    return finalized;
  }

  private persistRouteToL2(params: {
    projectId?: string;
    placeId?: string;
    origin: LatLng;
    destination: LatLng;
    providerId: RoutingProviderId;
    policy: (typeof PROVIDER_CACHE_POLICIES)[RoutingProviderId];
    routeDistanceKm: number;
    estimatedDurationSeconds: number;
    geometry?: RouteGeometryLineString | null;
    nowMs: number;
    effectiveTtlSeconds: number;
  }): void {
    if (
      !this.persistentStore ||
      !params.policy.allowPersistentStorage ||
      params.effectiveTtlSeconds <= 0 ||
      !isValidUuid(params.projectId) ||
      !isValidUuid(params.placeId)
    ) {
      return;
    }

    const computedAt = new Date(params.nowMs);
    const expiresAt = new Date(params.nowMs + params.effectiveTtlSeconds * 1000);

    void this.persistentStore
      .upsertCachedRoute({
        projectId: params.projectId,
        placeId: params.placeId,
        profile: 'driving-car',
        originCoordHash: computeCoordHash(params.origin.latitude, params.origin.longitude),
        destinationCoordHash: computeCoordHash(
          params.destination.latitude,
          params.destination.longitude
        ),
        routeDistanceKm: params.routeDistanceKm,
        estimatedDurationSeconds: params.estimatedDurationSeconds,
        routeGeometryGeojson: params.geometry ?? null,
        routingProvider: params.providerId,
        routeStatus: 'ROUTE_AVAILABLE',
        attribution: params.policy.requiredAttribution,
        computedAt,
        expiresAt,
      })
      .catch(() => {});
  }

  private finalizeProviderRouteResponse(params: {
    rawResponse: ProviderRouteResponse | null | undefined;
    cacheKey: string;
    originId?: string;
    destinationId?: string;
    providerId: RoutingProviderId;
    policy: (typeof PROVIDER_CACHE_POLICIES)[RoutingProviderId];
    effectiveTtlSeconds: number;
    origin: LatLng;
    destination: LatLng;
    geodesicKm: number | null;
    formattedGeodesic: string | null;
    bypassCache: boolean;
    nowMs: number;
    calculatedAt: string;
  }): RoadRouteResult {
    const {
      rawResponse,
      cacheKey,
      originId,
      destinationId,
      providerId,
      policy,
      effectiveTtlSeconds,
      origin,
      destination,
      geodesicKm,
      formattedGeodesic,
      bypassCache,
      nowMs,
      calculatedAt,
    } = params;

    if (!rawResponse) {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'INVALID_PROVIDER_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage: 'Road-routing provider returned an empty response.',
      });
    }

    if (rawResponse.status === 'TIMEOUT') {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'PROVIDER_TIMEOUT',
        errorCode: 'TIMEOUT',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage: 'Road-routing provider request timed out.',
      });
    }

    if (rawResponse.status === 'UNROUTABLE') {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'UNROUTABLE',
        errorCode: 'UNROUTABLE',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage: 'No drivable road route found between project and destination.',
      });
    }

    if (
      rawResponse.status === 'RATE_LIMITED' ||
      rawResponse.httpStatus === 429 ||
      rawResponse.errorCode === 'PROVIDER_RATE_LIMITED'
    ) {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'PROVIDER_RATE_LIMITED',
        errorCode: 'PROVIDER_RATE_LIMITED',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage:
          rawResponse.errorMessage ||
          'Upstream road-routing provider rate limit or quota exhausted (HTTP 429).',
      });
    }

    if (
      rawResponse.status === 'INVALID_RESPONSE' ||
      rawResponse.errorCode === 'INVALID_RESPONSE'
    ) {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'INVALID_PROVIDER_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage:
          rawResponse.errorMessage ||
          'Road-routing provider returned a malformed or incomplete response.',
      });
    }

    if (rawResponse.status === 'ERROR') {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'PROVIDER_ERROR',
        errorCode: rawResponse.errorCode ?? 'SERVER_ERROR',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage:
          rawResponse.errorMessage || 'Road-routing provider returned an error.',
      });
    }

    const validated = validateProviderRouteMetrics(rawResponse, origin, destination);
    if (
      !validated.valid ||
      validated.routeDistanceKm === null ||
      validated.estimatedDurationSeconds === null ||
      validated.estimatedDurationMinutes === null
    ) {
      return this.buildFallbackUnavailableRoute({
        routeStatus: 'INVALID_PROVIDER_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        provider: providerId,
        geodesicKm,
        formattedGeodesic,
        cacheStatus: 'MISS',
        cacheKey,
        disclosureMessage:
          'Road-routing provider returned invalid or physically inconsistent distance/duration metrics.',
      });
    }

    let cacheMetadata: RoadRouteResult['cache'] = {
      status: bypassCache ? 'BYPASS' : 'MISS',
      key: cacheKey,
      cachedAt: null,
      expiresAt: null,
      maxCacheAgeSeconds: effectiveTtlSeconds > 0 ? effectiveTtlSeconds : null,
    };

    if (!bypassCache && effectiveTtlSeconds > 0) {
      const expiresAtMs = nowMs + effectiveTtlSeconds * 1000;
      this.pruneAndEvictCache(nowMs, 1);
      this.cache.set(cacheKey, {
        key: cacheKey,
        originId,
        destinationId,
        provider: providerId,
        routeDistanceKm: validated.routeDistanceKm,
        estimatedDurationSeconds: validated.estimatedDurationSeconds,
        estimatedDurationMinutes: validated.estimatedDurationMinutes,
        calculatedAt,
        cachedAtMs: nowMs,
        expiresAtMs,
        maxCacheAgeSeconds: effectiveTtlSeconds,
      });

      cacheMetadata = {
        status: 'MISS',
        key: cacheKey,
        cachedAt: calculatedAt,
        expiresAt: new Date(expiresAtMs).toISOString(),
        maxCacheAgeSeconds: effectiveTtlSeconds,
      };
    }

    return {
      isRoadRouteAvailable: true,
      routeStatus: 'ROUTE_AVAILABLE',
      errorCode: null,
      distanceMetric: 'ROAD_ROUTE',
      provider: providerId,
      routeDistanceKm: validated.routeDistanceKm,
      formattedRouteDistance: formatDistanceKm(validated.routeDistanceKm),
      estimatedDurationMinutes: validated.estimatedDurationMinutes,
      estimatedDurationSeconds: validated.estimatedDurationSeconds,
      formattedDuration: formatDrivingDuration(validated.estimatedDurationSeconds),
      geodesicDistanceKm: geodesicKm,
      formattedGeodesicDistance: formattedGeodesic,
      originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
      originCoordinateSource: 'PROJECT',
      calculatedAt,
      cache: cacheMetadata,
      attribution: policy.requiredAttribution,
      disclosureMessage: null,
    };
  }

  /**
   * Builds a safe fallback result when a road route cannot be obtained for a verified project origin.
   * CRITICAL INVARIANT: routeDistanceKm and estimatedDurationMinutes are strictly NULL,
   * and distanceMetric is NEVER 'ROAD_ROUTE'.
   */
  private buildFallbackUnavailableRoute(params: {
    routeStatus: Exclude<RouteAvailabilityStatus, 'ROUTE_AVAILABLE'>;
    errorCode?: ProviderRouteErrorCode | null;
    provider: RoutingProviderId;
    origin?: LatLng | null;
    destination?: LatLng | null;
    geodesicKm: number | null;
    formattedGeodesic: string | null;
    cacheStatus: RoadRouteResult['cache']['status'];
    cacheKey: string | null;
    disclosureMessage: string;
  }): RoadRouteResult {
    const distanceMetric: DistanceCalculationMethod =
      params.geodesicKm !== null ? 'GEODESIC_STRAIGHT_LINE' : 'UNAVAILABLE';
    const riverCrossing = detectHooghlyRiverCrossing(params.origin, params.destination);
    const fullDisclosure =
      riverCrossing.crossesRiver && riverCrossing.disclosure
        ? `${params.disclosureMessage} ${riverCrossing.disclosure}`
        : params.disclosureMessage;

    return {
      isRoadRouteAvailable: false,
      routeStatus: params.routeStatus,
      errorCode: params.errorCode ?? null,
      distanceMetric,
      provider: params.provider,
      routeDistanceKm: null,
      formattedRouteDistance: null,
      estimatedDurationMinutes: null,
      estimatedDurationSeconds: null,
      formattedDuration: null,
      geodesicDistanceKm: params.geodesicKm,
      formattedGeodesicDistance: params.formattedGeodesic,
      originLocationStatus: 'VERIFIED_PROJECT_LOCATION',
      originCoordinateSource: 'PROJECT',
      calculatedAt: null,
      cache: {
        status: params.cacheStatus,
        key: params.cacheKey,
        cachedAt: null,
        expiresAt: null,
        maxCacheAgeSeconds: null,
      },
      attribution: null,
      disclosureMessage: fullDisclosure,
    };
  }

  private applyDestinationPrecision<T extends RoadRouteResult>(
    result: T,
    destPrecision: PlaceCoordinatePrecisionStatus,
    isExactEntranceToEntrance: boolean
  ): T {
    const precisionMeta = getPlaceCoordinatePrecisionMeta(destPrecision);
    let disclosureMessage = result.disclosureMessage;
    if (precisionMeta.routeDisclosure) {
      if (!disclosureMessage) {
        disclosureMessage = precisionMeta.routeDisclosure;
      } else if (!disclosureMessage.includes(precisionMeta.routeDisclosure)) {
        disclosureMessage = `${disclosureMessage} ${precisionMeta.routeDisclosure}`;
      }
    }

    return {
      ...result,
      destinationCoordinatePrecisionStatus: destPrecision,
      isExactEntranceToEntrance,
      disclosureMessage,
    };
  }
}

/**
 * Factory that constructs a RoadRoutingService from validated server configuration.
 * Defaults safely to disabled (UnconfiguredRoadRoutingAdapter) when ROAD_ROUTING_PROVIDER is 'none',
 * even if OPENROUTESERVICE_API_KEY is present in the environment.
 */
export function createConfiguredRoadRoutingService(options?: {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}): RoadRoutingService {
  const cfg = validateAndGetConfig();

  let adapter: RoadRoutingProviderAdapter = new UnconfiguredRoadRoutingAdapter();

  if (cfg.roadRoutingProvider === 'openrouteservice') {
    adapter = new OpenRouteServiceAdapter({
      apiKey: cfg.openRouteServiceApiKey,
      baseUrl: cfg.openRouteServiceBaseUrl,
      defaultTimeoutMs: cfg.roadRoutingTimeoutMs,
      fetchFn: options?.fetchFn,
    });
  }

  return new RoadRoutingService({
    adapter,
    requestedCacheTtlSeconds: cfg.roadRoutingCacheTtlSeconds,
    timeoutMs: cfg.roadRoutingTimeoutMs,
    maxRequestsPerMinute: 40,
    maxRequestsPerDay: cfg.roadRoutingDailyBudget,
    nowFn: options?.nowFn,
  });
}

export const roadRoutingService = createConfiguredRoadRoutingService();
