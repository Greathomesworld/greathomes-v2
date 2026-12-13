import { LatLng } from '../spatial/distance';
import { validateCoordinatePair } from '../../projects/viewModels/projectLocationViewModel';
import {
  ProviderRouteGeometryResponse,
  ProviderRouteResponse,
  RoadRoutingProviderAdapter,
  RouteGeometryLineString,
  RoutingProviderId,
} from './types';

export const DEFAULT_HEIGIT_BASE_URL = 'https://api.heigit.org';
export const HEIGIT_ORS_DIRECTIONS_PATH = '/openrouteservice/v2/directions/driving-car';
export const LEGACY_ORS_DIRECTIONS_PATH = '/v2/directions/driving-car';
export const HEIGIT_ORS_MATRIX_PATH = '/openrouteservice/v2/matrix/driving-car';
export const LEGACY_ORS_MATRIX_PATH = '/v2/matrix/driving-car';

/**
 * Constructs the canonical OpenRouteService V2 driving-car directions URL.
 * - For the current HeiGIT gateway (`https://api.heigit.org`), resolves to:
 *   `https://api.heigit.org/openrouteservice/v2/directions/driving-car`
 * - If the caller already includes `/openrouteservice` or `/v2/directions/driving-car`,
 *   normalizes without duplicating path segments.
 */
export function buildOpenRouteServiceDirectionsUrl(baseUrl?: string | null): string {
  const rawBase = (baseUrl && baseUrl.trim().length > 0 ? baseUrl.trim() : DEFAULT_HEIGIT_BASE_URL)
    .replace(/\/+$/, '');

  if (rawBase.endsWith('/v2/directions/driving-car')) {
    return rawBase;
  }

  if (rawBase.endsWith('/openrouteservice')) {
    return `${rawBase}${LEGACY_ORS_DIRECTIONS_PATH}`;
  }

  try {
    const parsed = new URL(rawBase);
    const host = parsed.hostname.toLowerCase();
    const cleanPath = parsed.pathname.replace(/\/+$/, '');

    if (host === 'api.heigit.org' && cleanPath === '') {
      return `${rawBase}${HEIGIT_ORS_DIRECTIONS_PATH}`;
    }
  } catch {
    // Fallback if non-standard URL string passed
  }

  return `${rawBase}${HEIGIT_ORS_DIRECTIONS_PATH}`;
}

/**
 * Constructs the canonical OpenRouteService V2 driving-car Matrix API URL.
 * Computes 1 origin -> N destinations in a single server-side request.
 */
export function buildOpenRouteServiceMatrixUrl(baseUrl?: string | null): string {
  const rawBase = (baseUrl && baseUrl.trim().length > 0 ? baseUrl.trim() : DEFAULT_HEIGIT_BASE_URL)
    .replace(/\/+$/, '');

  if (rawBase.endsWith('/v2/matrix/driving-car')) {
    return rawBase;
  }

  if (rawBase.endsWith('/v2/directions/driving-car')) {
    return rawBase.replace(/\/v2\/directions\/driving-car$/, '/v2/matrix/driving-car');
  }

  if (rawBase.endsWith('/openrouteservice')) {
    return `${rawBase}${LEGACY_ORS_MATRIX_PATH}`;
  }

  return `${rawBase}${HEIGIT_ORS_MATRIX_PATH}`;
}

/**
 * Constructs the GeoJSON directions endpoint URL for on-demand driving route geometry.
 */
export function buildOpenRouteServiceGeoJsonDirectionsUrl(baseUrl?: string | null): string {
  const dirUrl = buildOpenRouteServiceDirectionsUrl(baseUrl).replace(/\/+$/, '');
  if (dirUrl.endsWith('/geojson')) {
    return dirUrl;
  }
  return `${dirUrl}/geojson`;
}

/**
 * Decodes Google/ORS encoded polyline strings into GeoJSON [longitude, latitude] coordinate pairs.
 */
export function decodeEncodedPolyline(
  encoded: string,
  precision: number = 5
): Array<[number, number]> {
  if (!encoded || typeof encoded !== 'string') return [];
  const coordinates: Array<[number, number]> = [];
  const factor = Math.pow(10, precision);
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    const finalLat = lat / factor;
    const finalLng = lng / factor;
    if (Number.isFinite(finalLat) && Number.isFinite(finalLng)) {
      coordinates.push([finalLng, finalLat]);
    }
  }

  return coordinates;
}

/**
 * Redacts any occurrence of an API key or Authorization token from diagnostic strings.
 */
export function sanitizeProviderErrorMessage(
  rawMessage: string,
  apiKey?: string | null
): string {
  if (!rawMessage) return 'OpenRouteService request failed.';
  let sanitized = rawMessage;
  if (apiKey && apiKey.trim().length > 0) {
    const escaped = apiKey.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    sanitized = sanitized.replace(new RegExp(escaped, 'gi'), '[REDACTED_API_KEY]');
  }
  return sanitized.slice(0, 300);
}

export interface OpenRouteServiceAdapterOptions {
  apiKey?: string | null;
  baseUrl?: string | null;
  defaultTimeoutMs?: number;
  fetchFn?: typeof fetch;
}

/**
 * Server-Side OpenRouteService / HeiGIT Provider Adapter (Phase 3).
 *
 * Verified Contract:
 * - Endpoint: POST https://api.heigit.org/openrouteservice/v2/directions/driving-car
 * - Headers:
 *   - Authorization: <OPENROUTESERVICE_API_KEY>
 *   - Content-Type: application/json; charset=utf-8
 *   - Accept: application/json, application/geo+json
 * - Request Payload:
 *   {
 *     "coordinates": [[origin.longitude, origin.latitude], [destination.longitude, destination.latitude]],
 *     "instructions": false,
 *     "geometry": false
 *   }
 * - Response Summary Units:
 *   - routes[0].summary.distance: metres (number)
 *   - routes[0].summary.duration: seconds (number)
 */
export class OpenRouteServiceAdapter implements RoadRoutingProviderAdapter {
  public readonly providerId: RoutingProviderId = 'OPENROUTESERVICE';
  private readonly apiKey: string | null;
  private readonly directionsUrl: string;
  private readonly geoJsonDirectionsUrl: string;
  private readonly matrixUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options?: OpenRouteServiceAdapterOptions) {
    if (typeof window !== 'undefined') {
      throw new Error(
        'SECURITY VIOLATION: OpenRouteServiceAdapter is strictly server-only and must never be instantiated in browser code.'
      );
    }

    const rawKey =
      options?.apiKey !== undefined
        ? options.apiKey
        : process.env.OPENROUTESERVICE_API_KEY ?? null;

    this.apiKey = rawKey && rawKey.trim().length > 0 ? rawKey.trim() : null;

    const rawBaseUrl =
      options?.baseUrl !== undefined
        ? options.baseUrl
        : process.env.OPENROUTESERVICE_BASE_URL ?? DEFAULT_HEIGIT_BASE_URL;

    this.directionsUrl = buildOpenRouteServiceDirectionsUrl(rawBaseUrl);
    this.geoJsonDirectionsUrl = buildOpenRouteServiceGeoJsonDirectionsUrl(rawBaseUrl);
    this.matrixUrl = buildOpenRouteServiceMatrixUrl(rawBaseUrl);
    this.defaultTimeoutMs =
      options?.defaultTimeoutMs && Number.isFinite(options.defaultTimeoutMs) && options.defaultTimeoutMs >= 500
        ? options.defaultTimeoutMs
        : 2000;
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  /**
   * Returns true only when a non-empty server-side API key is configured.
   */
  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.length > 0);
  }

  /**
   * Returns the resolved endpoint URL (contains no secrets).
   */
  getEndpointUrl(): string {
    return this.directionsUrl;
  }

  /**
   * Returns the resolved Matrix API endpoint URL (contains no secrets).
   */
  getMatrixEndpointUrl(): string {
    return this.matrixUrl;
  }

  /**
   * Executes a server-side driving-car route calculation via HeiGIT / OpenRouteService V2.
   */
  async computeDrivingRoute(
    origin: LatLng,
    destination: LatLng,
    options?: { timeoutMs?: number }
  ): Promise<ProviderRouteResponse> {
    if (!this.isConfigured() || !this.apiKey) {
      return {
        status: 'ERROR',
        errorCode: 'UNCONFIGURED',
        errorMessage: 'OpenRouteService API key is not configured.',
      };
    }

    const originValid = validateCoordinatePair(origin?.latitude, origin?.longitude);
    const destValid = validateCoordinatePair(destination?.latitude, destination?.longitude);

    if (
      !originValid.valid ||
      originValid.latitude === null ||
      originValid.longitude === null ||
      !destValid.valid ||
      destValid.latitude === null ||
      destValid.longitude === null
    ) {
      return {
        status: 'ERROR',
        errorCode: 'INVALID_COORDINATES',
        errorMessage: 'Invalid origin or destination coordinates supplied to OpenRouteServiceAdapter.',
      };
    }

    const timeoutMs =
      options?.timeoutMs && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : this.defaultTimeoutMs;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    // OpenRouteService strictly requires [longitude, latitude] coordinate order
    const requestPayload = {
      coordinates: [
        [originValid.longitude, originValid.latitude],
        [destValid.longitude, destValid.latitude],
      ],
      instructions: false,
      geometry: false,
    };

    try {
      const response = await this.fetchFn(this.directionsUrl, {
        method: 'POST',
        headers: {
          Authorization: this.apiKey,
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json, application/geo+json',
        },
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
      });

      const httpStatus = response.status;
      let parsedBody: unknown = null;

      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }

      if (!response.ok) {
        return this.handleErrorHttpResponse(httpStatus, parsedBody);
      }

      return this.parseSuccessResponse(httpStatus, parsedBody);
    } catch (err: unknown) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' ||
          err.message.toLowerCase().includes('abort') ||
          err.message.toLowerCase().includes('timeout'));

      if (isAbort) {
        return {
          status: 'TIMEOUT',
          errorCode: 'TIMEOUT',
          errorMessage: `OpenRouteService request timed out after ${timeoutMs}ms.`,
        };
      }

      const rawMsg = err instanceof Error ? err.message : 'Network error calling OpenRouteService.';
      return {
        status: 'ERROR',
        errorCode: 'NETWORK_ERROR',
        errorMessage: sanitizeProviderErrorMessage(rawMsg, this.apiKey),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Tier 1: Batch Matrix API call computing driving distance and duration from
   * 1 origin to N destinations in a single server-side HTTP call.
   * POST /openrouteservice/v2/matrix/driving-car
   */
  async computeDrivingMatrix(
    origin: LatLng,
    destinations: LatLng[],
    options?: { timeoutMs?: number }
  ): Promise<ProviderRouteResponse[]> {
    if (!destinations || destinations.length === 0) {
      return [];
    }

    if (!this.isConfigured() || !this.apiKey) {
      return destinations.map(() => ({
        status: 'ERROR',
        errorCode: 'UNCONFIGURED',
        errorMessage: 'OpenRouteService API key is not configured.',
      }));
    }

    const originValid = validateCoordinatePair(origin?.latitude, origin?.longitude);
    if (!originValid.valid || originValid.latitude === null || originValid.longitude === null) {
      return destinations.map(() => ({
        status: 'ERROR',
        errorCode: 'INVALID_COORDINATES',
        errorMessage: 'Invalid origin coordinates supplied to OpenRouteService Matrix API.',
      }));
    }

    // Separate valid destination coordinates while preserving exact index mapping
    const validIndexMap: number[] = [];
    const locations: Array<[number, number]> = [[originValid.longitude, originValid.latitude]];
    const results: ProviderRouteResponse[] = destinations.map(() => ({
      status: 'ERROR',
      errorCode: 'INVALID_COORDINATES',
      errorMessage: 'Invalid destination coordinates.',
    }));

    destinations.forEach((dest, idx) => {
      const check = validateCoordinatePair(dest?.latitude, dest?.longitude);
      if (check.valid && check.latitude !== null && check.longitude !== null) {
        validIndexMap.push(idx);
        locations.push([check.longitude, check.latitude]);
      }
    });

    if (validIndexMap.length === 0) {
      return results;
    }

    const timeoutMs =
      options?.timeoutMs && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : Math.max(this.defaultTimeoutMs, 3500);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const destinationIndices = validIndexMap.map((_, i) => i + 1);
    const requestPayload = {
      locations,
      sources: [0],
      destinations: destinationIndices,
      metrics: ['distance', 'duration'],
      units: 'm',
    };

    try {
      const response = await this.fetchFn(this.matrixUrl, {
        method: 'POST',
        headers: {
          Authorization: this.apiKey,
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
        },
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
      });

      const httpStatus = response.status;
      let parsedBody: unknown = null;
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }

      if (!response.ok) {
        const errorRes = this.handleErrorHttpResponse(httpStatus, parsedBody);
        for (const origIdx of validIndexMap) {
          results[origIdx] = { ...errorRes };
        }
        return results;
      }

      const record = parsedBody as Record<string, unknown> | null;
      if (!record || typeof record !== 'object') {
        for (const origIdx of validIndexMap) {
          results[origIdx] = {
            status: 'INVALID_RESPONSE',
            errorCode: 'INVALID_RESPONSE',
            httpStatus,
            errorMessage: 'OpenRouteService Matrix API returned an empty or non-JSON body.',
          };
        }
        return results;
      }

      const distancesMatrix = Array.isArray(record.distances) ? record.distances[0] : null;
      const durationsMatrix = Array.isArray(record.durations) ? record.durations[0] : null;

      if (!Array.isArray(distancesMatrix) || !Array.isArray(durationsMatrix)) {
        for (const origIdx of validIndexMap) {
          results[origIdx] = {
            status: 'INVALID_RESPONSE',
            errorCode: 'INVALID_RESPONSE',
            httpStatus,
            errorMessage: 'OpenRouteService Matrix API response is missing distances[0] or durations[0].',
          };
        }
        return results;
      }

      validIndexMap.forEach((origIdx, matrixCol) => {
        const dist = distancesMatrix[matrixCol];
        const dur = durationsMatrix[matrixCol];

        if (dist === null || dur === null) {
          results[origIdx] = {
            status: 'UNROUTABLE',
            errorCode: 'UNROUTABLE',
            httpStatus,
            errorMessage: 'Destination could not be snapped to a drivable road in matrix response.',
          };
          return;
        }

        if (
          typeof dist !== 'number' ||
          typeof dur !== 'number' ||
          !Number.isFinite(dist) ||
          !Number.isFinite(dur)
        ) {
          results[origIdx] = {
            status: 'INVALID_RESPONSE',
            errorCode: 'INVALID_RESPONSE',
            httpStatus,
            errorMessage: 'Matrix cell contained non-numeric distance or duration.',
          };
          return;
        }

        results[origIdx] = {
          status: 'OK',
          httpStatus,
          distanceMeters: dist,
          durationSeconds: dur,
        };
      });

      return results;
    } catch (err: unknown) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' ||
          err.message.toLowerCase().includes('abort') ||
          err.message.toLowerCase().includes('timeout'));

      const fallback: ProviderRouteResponse = isAbort
        ? {
            status: 'TIMEOUT',
            errorCode: 'TIMEOUT',
            errorMessage: `OpenRouteService Matrix request timed out after ${timeoutMs}ms.`,
          }
        : {
            status: 'ERROR',
            errorCode: 'NETWORK_ERROR',
            errorMessage: sanitizeProviderErrorMessage(
              err instanceof Error ? err.message : 'Network error calling OpenRouteService Matrix.',
              this.apiKey
            ),
          };

      for (const origIdx of validIndexMap) {
        results[origIdx] = { ...fallback };
      }
      return results;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Tier 2: On-demand driving route geometry request for a single origin -> destination pair.
   * Only invoked when a user explicitly clicks "View Route".
   */
  async computeDrivingRouteGeometry(
    origin: LatLng,
    destination: LatLng,
    options?: { timeoutMs?: number }
  ): Promise<ProviderRouteGeometryResponse> {
    if (!this.isConfigured() || !this.apiKey) {
      return {
        status: 'ERROR',
        errorCode: 'UNCONFIGURED',
        errorMessage: 'OpenRouteService API key is not configured.',
        geometry: null,
      };
    }

    const originValid = validateCoordinatePair(origin?.latitude, origin?.longitude);
    const destValid = validateCoordinatePair(destination?.latitude, destination?.longitude);

    if (
      !originValid.valid ||
      originValid.latitude === null ||
      originValid.longitude === null ||
      !destValid.valid ||
      destValid.latitude === null ||
      destValid.longitude === null
    ) {
      return {
        status: 'ERROR',
        errorCode: 'INVALID_COORDINATES',
        errorMessage: 'Invalid origin or destination coordinates supplied for route geometry.',
        geometry: null,
      };
    }

    const timeoutMs =
      options?.timeoutMs && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : Math.max(this.defaultTimeoutMs, 3500);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const requestPayload = {
      coordinates: [
        [originValid.longitude, originValid.latitude],
        [destValid.longitude, destValid.latitude],
      ],
      instructions: false,
      geometry: true,
    };

    try {
      const response = await this.fetchFn(this.geoJsonDirectionsUrl, {
        method: 'POST',
        headers: {
          Authorization: this.apiKey,
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/geo+json, application/json',
        },
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
      });

      const httpStatus = response.status;
      let parsedBody: unknown = null;
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }

      if (!response.ok) {
        return {
          ...this.handleErrorHttpResponse(httpStatus, parsedBody),
          geometry: null,
        };
      }

      const baseMetrics = this.parseSuccessResponse(httpStatus, parsedBody);
      if (baseMetrics.status !== 'OK') {
        return {
          ...baseMetrics,
          geometry: null,
        };
      }

      const geometry = this.extractRouteGeometry(parsedBody);
      if (!geometry || geometry.coordinates.length < 2) {
        return {
          ...baseMetrics,
          status: 'INVALID_RESPONSE',
          errorCode: 'INVALID_RESPONSE',
          errorMessage: 'OpenRouteService geometry response did not contain a valid LineString.',
          geometry: null,
        };
      }

      return {
        ...baseMetrics,
        geometry,
      };
    } catch (err: unknown) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' ||
          err.message.toLowerCase().includes('abort') ||
          err.message.toLowerCase().includes('timeout'));

      if (isAbort) {
        return {
          status: 'TIMEOUT',
          errorCode: 'TIMEOUT',
          errorMessage: `OpenRouteService route geometry timed out after ${timeoutMs}ms.`,
          geometry: null,
        };
      }

      return {
        status: 'ERROR',
        errorCode: 'NETWORK_ERROR',
        errorMessage: sanitizeProviderErrorMessage(
          err instanceof Error ? err.message : 'Network error fetching route geometry.',
          this.apiKey
        ),
        geometry: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private extractRouteGeometry(body: unknown): RouteGeometryLineString | null {
    if (!body || typeof body !== 'object') return null;
    const record = body as Record<string, unknown>;

    // GeoJSON format: features[0].geometry = { type: 'LineString', coordinates: [[lng, lat], ...] }
    if (Array.isArray(record.features) && record.features.length > 0) {
      const first = record.features[0] as Record<string, unknown>;
      const geom = first?.geometry as Record<string, unknown> | undefined;
      if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
        const coords: Array<[number, number]> = [];
        for (const pt of geom.coordinates) {
          if (
            Array.isArray(pt) &&
            pt.length >= 2 &&
            typeof pt[0] === 'number' &&
            typeof pt[1] === 'number' &&
            Number.isFinite(pt[0]) &&
            Number.isFinite(pt[1])
          ) {
            coords.push([pt[0], pt[1]]);
          }
        }
        if (coords.length >= 2) {
          return { type: 'LineString', coordinates: coords };
        }
      }
    }

    // Standard ORS JSON format: routes[0].geometry = encoded polyline string or GeoJSON object
    if (Array.isArray(record.routes) && record.routes.length > 0) {
      const firstRoute = record.routes[0] as Record<string, unknown>;
      const rawGeom = firstRoute?.geometry;
      if (typeof rawGeom === 'string' && rawGeom.length > 0) {
        const coords = decodeEncodedPolyline(rawGeom, 5);
        if (coords.length >= 2) {
          return { type: 'LineString', coordinates: coords };
        }
      } else if (
        rawGeom &&
        typeof rawGeom === 'object' &&
        (rawGeom as Record<string, unknown>).type === 'LineString' &&
        Array.isArray((rawGeom as Record<string, unknown>).coordinates)
      ) {
        const coords = ((rawGeom as Record<string, unknown>).coordinates as unknown[])
          .filter(
            (pt): pt is [number, number] =>
              Array.isArray(pt) &&
              pt.length >= 2 &&
              typeof pt[0] === 'number' &&
              typeof pt[1] === 'number' &&
              Number.isFinite(pt[0]) &&
              Number.isFinite(pt[1])
          )
          .map((pt): [number, number] => [pt[0], pt[1]]);
        if (coords.length >= 2) {
          return { type: 'LineString', coordinates: coords };
        }
      }
    }

    return null;
  }

  private handleErrorHttpResponse(
    httpStatus: number,
    body: unknown
  ): ProviderRouteResponse {
    const errorCode = this.extractOrsErrorCode(body);
    const rawErrorMessage = this.extractOrsErrorMessage(body);

    // ORS error codes 2009 ("Route could not be found") and 2010 ("Point was not found")
    // indicate unroutable coordinates rather than a system failure.
    if (errorCode === 2009 || errorCode === 2010) {
      return {
        status: 'UNROUTABLE',
        errorCode: 'UNROUTABLE',
        httpStatus,
        errorMessage: sanitizeProviderErrorMessage(
          rawErrorMessage || `No drivable route found (ORS code ${errorCode}).`,
          this.apiKey
        ),
      };
    }

    if (httpStatus === 401 || httpStatus === 403) {
      return {
        status: 'ERROR',
        errorCode: 'AUTH_FAILED',
        httpStatus,
        errorMessage: `OpenRouteService authentication failed (HTTP ${httpStatus}).`,
      };
    }

    if (httpStatus === 429) {
      return {
        status: 'RATE_LIMITED',
        errorCode: 'PROVIDER_RATE_LIMITED',
        httpStatus: 429,
        errorMessage: 'OpenRouteService rate limit or quota exhausted (HTTP 429).',
      };
    }

    if (httpStatus >= 500) {
      return {
        status: 'ERROR',
        errorCode: 'SERVER_ERROR',
        httpStatus,
        errorMessage: `OpenRouteService upstream server error (HTTP ${httpStatus}).`,
      };
    }

    return {
      status: 'ERROR',
      errorCode: 'SERVER_ERROR',
      httpStatus,
      errorMessage: sanitizeProviderErrorMessage(
        rawErrorMessage || `OpenRouteService request failed with HTTP ${httpStatus}.`,
        this.apiKey
      ),
    };
  }

  private parseSuccessResponse(
    httpStatus: number,
    body: unknown
  ): ProviderRouteResponse {
    if (!body || typeof body !== 'object') {
      return {
        status: 'INVALID_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        httpStatus,
        errorMessage: 'OpenRouteService returned a non-JSON or empty response body.',
      };
    }

    const record = body as Record<string, unknown>;

    // Check if body contains an embedded ORS error despite 200 status
    if (record.error) {
      const code = this.extractOrsErrorCode(body);
      if (code === 2009 || code === 2010) {
        return {
          status: 'UNROUTABLE',
          errorCode: 'UNROUTABLE',
          httpStatus,
          errorMessage: `No drivable route found (ORS code ${code}).`,
        };
      }
      return {
        status: 'INVALID_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        httpStatus,
        errorMessage: sanitizeProviderErrorMessage(
          this.extractOrsErrorMessage(body) || 'OpenRouteService returned an error payload on HTTP 200.',
          this.apiKey
        ),
      };
    }

    // Standard JSON format: { routes: [ { summary: { distance, duration } } ] }
    let summary: Record<string, unknown> | null = null;

    if (Array.isArray(record.routes)) {
      if (record.routes.length === 0) {
        return {
          status: 'UNROUTABLE',
          errorCode: 'UNROUTABLE',
          httpStatus,
          errorMessage: 'OpenRouteService returned an empty routes array.',
        };
      }
      const firstRoute = record.routes[0];
      if (firstRoute && typeof firstRoute === 'object' && 'summary' in firstRoute) {
        const cand = (firstRoute as Record<string, unknown>).summary;
        if (cand && typeof cand === 'object') {
          summary = cand as Record<string, unknown>;
        }
      }
    } else if (Array.isArray(record.features)) {
      if (record.features.length === 0) {
        return {
          status: 'UNROUTABLE',
          errorCode: 'UNROUTABLE',
          httpStatus,
          errorMessage: 'OpenRouteService returned an empty features array.',
        };
      }
      // GeoJSON fallback format: { features: [ { properties: { summary: { distance, duration } } } ] }
      const firstFeature = record.features[0];
      if (firstFeature && typeof firstFeature === 'object') {
        const props = (firstFeature as Record<string, unknown>).properties;
        if (props && typeof props === 'object' && 'summary' in props) {
          const cand = (props as Record<string, unknown>).summary;
          if (cand && typeof cand === 'object') {
            summary = cand as Record<string, unknown>;
          }
        }
      }
    }

    if (!summary) {
      return {
        status: 'INVALID_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        httpStatus,
        errorMessage: 'OpenRouteService response is missing routes[0].summary.',
      };
    }

    const distanceMeters = summary.distance;
    const durationSeconds = summary.duration;

    if (
      typeof distanceMeters !== 'number' ||
      typeof durationSeconds !== 'number' ||
      !Number.isFinite(distanceMeters) ||
      !Number.isFinite(durationSeconds)
    ) {
      return {
        status: 'INVALID_RESPONSE',
        errorCode: 'INVALID_RESPONSE',
        httpStatus,
        errorMessage:
          'OpenRouteService response summary is missing finite numeric distance or duration.',
      };
    }

    return {
      status: 'OK',
      httpStatus,
      distanceMeters,
      durationSeconds,
    };
  }

  private extractOrsErrorCode(body: unknown): number | null {
    if (!body || typeof body !== 'object') return null;
    const err = (body as Record<string, unknown>).error;
    if (err && typeof err === 'object' && 'code' in err) {
      const code = Number((err as Record<string, unknown>).code);
      return Number.isFinite(code) ? code : null;
    }
    return null;
  }

  private extractOrsErrorMessage(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const err = (body as Record<string, unknown>).error;
    if (typeof err === 'string') {
      return err;
    }
    if (err && typeof err === 'object' && 'message' in err) {
      const msg = (err as Record<string, unknown>).message;
      if (typeof msg === 'string') return msg;
    }
    return null;
  }
}
