import { LocationType } from '../../locations/entities';
import { BoundedLocationDto } from '../dto/projectDto';

/**
 * Public consumer-facing terminology for location levels.
 * Enforces Great Homes Canonical Location Hierarchy:
 * STATE -> DISTRICT -> CITY -> DISCOVERY_REGION -> AREA -> NEIGHBOURHOOD
 *
 * Micro-Market is STRICTLY FORBIDDEN.
 */
export const LOCATION_LEVEL_DISPLAY_NAMES: Record<LocationType, string> = {
  STATE: 'State',
  DISTRICT: 'District',
  CITY: 'City',
  DISCOVERY_REGION: 'Region',
  AREA: 'Area',
  NEIGHBOURHOOD: 'Neighbourhood',
};

export interface BreadcrumbNode {
  id?: string;
  name: string;
  slug: string;
  level: LocationType;
  levelDisplay: string;
  type?: LocationType;
  href: string;
}

/**
 * ProjectLocationViewModel
 *
 * Dedicated public presentation view model for Project Location & Connectivity.
 * Contains strictly verified public facts supported by the underlying data store.
 *
 * NEVER fabricates coordinates, roads, metro stations, airports, schools,
 * hospitals, malls, travel times, or distances.
 */
export type CoordinateSource = 'PROJECT' | 'LOCATION' | 'NONE';

/**
 * Canonical 4-state location integrity model:
 * - VERIFIED_PROJECT_LOCATION: Actual project-site pinpoint coordinates are present and backed by credible provenance.
 * - UNVERIFIED_COORDINATES: Project-level coordinates exist on record, but lack verified provenance attestation.
 * - APPROXIMATE_LOCATION: Only approximate coordinates (such as locality centroid coordinates or exact centroid copies) are available.
 * - LOCATION_UNAVAILABLE: No usable coordinates are available.
 */
export type ProjectLocationStatus =
  | 'VERIFIED_PROJECT_LOCATION'
  | 'UNVERIFIED_COORDINATES'
  | 'APPROXIMATE_LOCATION'
  | 'LOCATION_UNAVAILABLE';

export const CREDIBLE_COORDINATE_PROVENANCE_SOURCES = new Set<string>([
  'ADMIN_MANUAL_PIN',
  'RERA_SITE_RECORD',
  'SITE_VISIT_GPS',
  'GEOCODED_ADDRESS',
]);

export function isCredibleCoordinateSourceValue(source?: string | null): boolean {
  if (!source) return false;
  return CREDIBLE_COORDINATE_PROVENANCE_SOURCES.has(source.toUpperCase());
}

export type CoordinateVerificationStatus =
  | 'VERIFIED'
  | 'APPROXIMATE'
  | 'UNVERIFIED'
  | 'VERIFIED_PROJECT_LOCATION'
  | 'UNVERIFIED_COORDINATES'
  | 'APPROXIMATE_LOCATION'
  | 'LOCATION_PENDING';

/** Distance threshold in metres below which project coordinates match the parent locality centroid. */
export const CENTROID_EQUALITY_THRESHOLD_METERS = 25;

/**
 * Pure unrounded WGS84 Haversine distance in metres between two valid coordinate pairs.
 * Used internally for sub-100m centroid-copy detection without circular module imports.
 */
export function computeExactDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const rLat1 = (lat1 * Math.PI) / 180;
  const rLat2 = (lat2 * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return R * c;
}

export interface CoordinatePairValidationResult {
  valid: boolean;
  isEmpty: boolean;
  isPartial: boolean;
  latitude: number | null;
  longitude: number | null;
  error: string | null;
}

export interface ResolvedCoordinates {
  latitude: number | null;
  longitude: number | null;
  source: CoordinateSource;
  locationStatus: ProjectLocationStatus;
  isProjectOverride: boolean;
  hasValidCoordinates: boolean;
  hasVerifiedProjectCoordinates: boolean;
  isApproximateLocation: boolean;
  canComputeExactProjectDistance: boolean;
  hasPartialProjectCoordinates?: boolean;
  isExactCentroidCopy?: boolean;
  isNearLocalityCentroid?: boolean;
}

/**
 * Dedicated public presentation view model for Project Location & Connectivity.
 * Contains strictly verified public facts supported by the underlying data store.
 *
 * NEVER fabricates coordinates, roads, metro stations, airports, schools,
 * hospitals, malls, travel times, or distances.
 */
export interface ProjectLocationViewModel {
  locationId: string;
  name: string;
  slug: string;
  level: LocationType;
  levelDisplay: string;
  city: string | null;
  district: string | null;
  state: string | null;
  breadcrumb: BreadcrumbNode[];
  latitude: number | null;
  longitude: number | null;
  hasValidCoordinates: boolean;
  coordinateSource: CoordinateSource;
  locationStatus: ProjectLocationStatus;
  isProjectOverride: boolean;
  hasVerifiedProjectCoordinates: boolean;
  isApproximateLocation: boolean;
  canComputeExactProjectDistance: boolean;
  canonicalPath: string;
  canonicalUrl: string;
  description: string | null;
}

/**
 * Validates geographic coordinate bounds.
 * Latitude must be within [-90, +90].
 * Longitude must be within [-180, +180].
 * Rejects NaN, non-finite values, and uninitialized (0, 0) Null Island coordinates.
 */
export function isValidCoordinate(latitude?: number | null, longitude?: number | null): boolean {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined ||
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return false;
  }
  if (latitude === 0 && longitude === 0) {
    return false;
  }
  return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

/**
 * Validates a raw (latitude, longitude) coordinate pair input.
 * Rejects partial pairs, booleans, empty strings, NaN/Infinity, (0, 0) Null Island, and out-of-range degrees.
 */
export function validateCoordinatePair(
  rawLatitude?: unknown,
  rawLongitude?: unknown
): CoordinatePairValidationResult {
  const isLatAbsent =
    rawLatitude === undefined ||
    rawLatitude === null ||
    (typeof rawLatitude === 'string' && rawLatitude.trim() === '');
  const isLngAbsent =
    rawLongitude === undefined ||
    rawLongitude === null ||
    (typeof rawLongitude === 'string' && rawLongitude.trim() === '');

  if (isLatAbsent && isLngAbsent) {
    return {
      valid: false,
      isEmpty: true,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: null,
    };
  }

  if (isLatAbsent !== isLngAbsent) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: true,
      latitude: null,
      longitude: null,
      error: 'Both project latitude and longitude must be provided together.',
    };
  }

  if (
    typeof rawLatitude === 'boolean' ||
    typeof rawLongitude === 'boolean' ||
    typeof rawLatitude === 'object' ||
    typeof rawLongitude === 'object'
  ) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: 'Project coordinates must be valid numbers.',
    };
  }

  const lat = Number(rawLatitude);
  const lng = Number(rawLongitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: 'Project coordinates must be valid finite numbers.',
    };
  }

  if (lat < -90 || lat > 90) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: 'Project latitude must be between -90 and 90 degrees.',
    };
  }

  if (lng < -180 || lng > 180) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: 'Project longitude must be between -180 and 180 degrees.',
    };
  }

  if (lat === 0 && lng === 0) {
    return {
      valid: false,
      isEmpty: false,
      isPartial: false,
      latitude: null,
      longitude: null,
      error: 'Project coordinates cannot be (0, 0) Null Island.',
    };
  }

  return {
    valid: true,
    isEmpty: false,
    isPartial: false,
    latitude: lat,
    longitude: lng,
    error: null,
  };
}

/**
 * Canonical Coordinate Resolution Utility
 * Precedence:
 * 1. Valid project-specific coordinate pair (supports both raw Project entities with latitude/longitude
 *    and PublicProjectDto objects where raw project overrides are stored in projectLatitude/projectLongitude)
 *    -> VERIFIED_PROJECT_LOCATION (unless explicitly marked APPROXIMATE/UNVERIFIED).
 * 2. Valid coordinates from linked canonical Location -> APPROXIMATE_LOCATION.
 * 3. Unavailable state -> LOCATION_UNAVAILABLE.
 *
 * Never mixes project latitude with Location longitude or vice versa.
 * Never silently treats approximate locality coordinates as verified project-site coordinates.
 */
export function resolveProjectCoordinates(
  projectCoordinates?: {
    latitude?: number | null;
    longitude?: number | null;
    projectLatitude?: number | null;
    projectLongitude?: number | null;
    coordinateSource?: string | null;
    coordinateVerificationStatus?: CoordinateVerificationStatus | string | null;
    isCoordinatesVerified?: boolean | null;
    hasVerifiedProjectCoordinates?: boolean | null;
    locationStatus?: ProjectLocationStatus | null;
  } | null,
  locationCoordinates?: { latitude?: number | null; longitude?: number | null } | null
): ResolvedCoordinates {
  const hasExplicitProjectFields =
    projectCoordinates !== null &&
    projectCoordinates !== undefined &&
    ('projectLatitude' in projectCoordinates || 'projectLongitude' in projectCoordinates);

  const rawProjLat = hasExplicitProjectFields
    ? projectCoordinates?.projectLatitude
    : projectCoordinates?.latitude;
  const rawProjLng = hasExplicitProjectFields
    ? projectCoordinates?.projectLongitude
    : projectCoordinates?.longitude;

  const projValidation = validateCoordinatePair(rawProjLat, rawProjLng);
  const locValidation = validateCoordinatePair(
    locationCoordinates?.latitude,
    locationCoordinates?.longitude
  );

  if (projValidation.valid && projValidation.latitude !== null && projValidation.longitude !== null) {
    // Refined 25m centroid detection policy (Part 4.6):
    // Treat <=25m proximity to the parent locality centroid as an anomaly-detection signal,
    // NOT blind automatic proof of an invalid pin.
    // - Unattested/legacy records within 25m of the locality centroid (e.g. Vinayak Amara)
    //   are classified as APPROXIMATE_LOCATION (isExactCentroidCopy: true).
    // - Legitimately attested/verified project pins (credible provenance + not explicitly unverified)
    //   that happen to lie within 25m of a locality centroid stay VERIFIED_PROJECT_LOCATION
    //   with isNearLocalityCentroid: true for anomaly visibility.
    let isNearLocalityCentroid = false;
    if (
      locValidation.valid &&
      locValidation.latitude !== null &&
      locValidation.longitude !== null
    ) {
      const offsetMeters = computeExactDistanceMeters(
        projValidation.latitude,
        projValidation.longitude,
        locValidation.latitude,
        locValidation.longitude
      );
      if (offsetMeters <= CENTROID_EQUALITY_THRESHOLD_METERS) {
        isNearLocalityCentroid = true;
      }
    }

    const rawSource = (projectCoordinates?.coordinateSource || '').toUpperCase().trim();
    const rawVerification = (projectCoordinates?.coordinateVerificationStatus || '').toUpperCase().trim();

    const isExplicitlyApproximate =
      rawSource === 'LOCALITY_CENTROID_FALLBACK' ||
      rawVerification === 'APPROXIMATE' ||
      rawVerification === 'APPROXIMATE_LOCATION';

    const isExplicitlyUnverified =
      rawSource === 'LEGACY_UNVERIFIED' ||
      rawSource === 'NONE' ||
      rawVerification === 'UNVERIFIED' ||
      rawVerification === 'UNVERIFIED_COORDINATES' ||
      projectCoordinates?.isCoordinatesVerified === false ||
      projectCoordinates?.hasVerifiedProjectCoordinates === false ||
      projectCoordinates?.locationStatus === 'UNVERIFIED_COORDINATES';

    const hasCredibleProvenance =
      !isExplicitlyApproximate &&
      !isExplicitlyUnverified &&
      (CREDIBLE_COORDINATE_PROVENANCE_SOURCES.has(rawSource) ||
        (rawSource === 'PROJECT' &&
          (projectCoordinates?.isCoordinatesVerified === true ||
            projectCoordinates?.hasVerifiedProjectCoordinates === true ||
            projectCoordinates?.locationStatus === 'VERIFIED_PROJECT_LOCATION')) ||
        ((rawVerification === 'VERIFIED' ||
          rawVerification === 'VERIFIED_PROJECT_LOCATION') &&
          rawSource !== 'LEGACY_UNVERIFIED' &&
          rawSource !== 'NONE') ||
        projectCoordinates?.isCoordinatesVerified === true ||
        (projectCoordinates?.locationStatus === 'VERIFIED_PROJECT_LOCATION' &&
          projectCoordinates?.hasVerifiedProjectCoordinates === true));

    // Only classify as an unverified centroid copy when there is NO credible provenance attestation
    const isExactCentroidCopy = isNearLocalityCentroid && !hasCredibleProvenance;

    if (isExplicitlyApproximate || isExactCentroidCopy) {
      return {
        latitude: projValidation.latitude,
        longitude: projValidation.longitude,
        source: 'LOCATION',
        locationStatus: 'APPROXIMATE_LOCATION',
        isProjectOverride: false,
        hasValidCoordinates: true,
        hasVerifiedProjectCoordinates: false,
        isApproximateLocation: true,
        canComputeExactProjectDistance: false,
        hasPartialProjectCoordinates: false,
        isExactCentroidCopy,
        isNearLocalityCentroid,
      };
    }

    const locationStatus: ProjectLocationStatus = hasCredibleProvenance
      ? 'VERIFIED_PROJECT_LOCATION'
      : 'UNVERIFIED_COORDINATES';

    const isVerified = locationStatus === 'VERIFIED_PROJECT_LOCATION';

    return {
      latitude: projValidation.latitude,
      longitude: projValidation.longitude,
      source: 'PROJECT',
      locationStatus,
      isProjectOverride: true,
      hasValidCoordinates: true,
      hasVerifiedProjectCoordinates: isVerified,
      isApproximateLocation: !isVerified,
      canComputeExactProjectDistance: isVerified,
      hasPartialProjectCoordinates: false,
      isExactCentroidCopy: false,
      isNearLocalityCentroid,
    };
  }

  if (locValidation.valid && locValidation.latitude !== null && locValidation.longitude !== null) {
    return {
      latitude: locValidation.latitude,
      longitude: locValidation.longitude,
      source: 'LOCATION',
      locationStatus: 'APPROXIMATE_LOCATION',
      isProjectOverride: false,
      hasValidCoordinates: true,
      hasVerifiedProjectCoordinates: false,
      isApproximateLocation: true,
      canComputeExactProjectDistance: false,
      hasPartialProjectCoordinates: projValidation.isPartial,
      isExactCentroidCopy: false,
    };
  }

  return {
    latitude: null,
    longitude: null,
    source: 'NONE',
    locationStatus: 'LOCATION_UNAVAILABLE',
    isProjectOverride: false,
    hasValidCoordinates: false,
    hasVerifiedProjectCoordinates: false,
    isApproximateLocation: false,
    canComputeExactProjectDistance: false,
    hasPartialProjectCoordinates: projValidation.isPartial,
    isExactCentroidCopy: false,
  };
}

/**
 * Deduplicates location segments case-insensitively while preserving hierarchy order.
 * Prevents malformed or duplicate labels such as "Kolkata, Kolkata" or "Kolkata, Kolkata, West Bengal".
 */
function deduplicateLocationParts(parts: Array<string | null | undefined>): string[] {
  const result: string[] = [];
  const seenLower = new Set<string>();

  for (const raw of parts) {
    if (!raw || typeof raw !== 'string') continue;
    // Also split if a location name already contains comma-separated parts (e.g. "Rajarhat, Kolkata")
    const subParts = raw
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    for (const part of subParts) {
      const lower = part.toLowerCase();
      if (seenLower.has(lower)) continue;
      // If an existing part in result already ends with or contains this part as a word (e.g. "Central Kolkata" already contains "Kolkata")
      if (
        result.some(existing => {
          const exLower = existing.toLowerCase();
          return exLower.endsWith(lower) || exLower.split(/\s+/).includes(lower);
        })
      ) {
        continue;
      }
      seenLower.add(lower);
      result.push(part);
    }
  }

  return result;
}

import {
  ALL_INDIAN_STATE_AND_UT_NAMES,
  NON_KOLKATA_CITY_OR_DISTRICT_NAMES,
  resolveLocationHierarchyContext,
  resolveStateNameFromCityOrDistrict,
} from '../reraAuthority';

/**
 * Formats a concise location label (e.g. "Rajarhat, Kolkata", "Uttarpara, Hooghly",
 * "Baner, Pune", "West Bengal", or "Kolkata") without duplicating city/locality names or
 * appending ", Kolkata" to state-level or non-Kolkata city/district entities.
 */
export function formatProjectLocationShortLabel(
  location?: {
    name?: string | null;
    type?: string | null;
    city?: string | null;
    state?: string | null;
    path?: { name: string; type?: string }[] | string;
  } | null,
  defaultCity: string | null = 'Kolkata'
): string {
  if (!location) return defaultCity || '';

  const rawName = (location.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const explicitType = (location.type || '').toUpperCase();

  const rawPath = location.path;
  let cityFromPath: string | null = null;
  let districtFromPath: string | null = null;
  let stateFromPath: string | null = null;
  let lastPathType = '';

  if (Array.isArray(rawPath) && rawPath.length > 0) {
    cityFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'CITY')?.name || null;
    districtFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'DISTRICT')?.name || null;
    stateFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'STATE')?.name || null;
    lastPathType = (rawPath[rawPath.length - 1]?.type || '').toUpperCase();
  } else if (typeof rawPath === 'string') {
    const segments = rawPath.split('>').map(s => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      if (ALL_INDIAN_STATE_AND_UT_NAMES.has(segments[0].toLowerCase())) {
        stateFromPath = segments[0];
        cityFromPath = segments[1];
      } else {
        cityFromPath = segments[1];
      }
    } else if (segments.length === 1) {
      cityFromPath = segments[0];
    }
  }

  const effectiveType = explicitType || lastPathType;

  // Never append a city (e.g. ", Kolkata") to a state-level or country-level location
  if (effectiveType === 'STATE' || ALL_INDIAN_STATE_AND_UT_NAMES.has(lowerName)) {
    return rawName || location.state || stateFromPath || 'West Bengal';
  }

  // Never append ", Kolkata" to a standalone city/district (e.g. Howrah, Hooghly, Pune, Mumbai)
  if (
    effectiveType === 'CITY' ||
    effectiveType === 'DISTRICT' ||
    NON_KOLKATA_CITY_OR_DISTRICT_NAMES.has(lowerName)
  ) {
    return rawName || defaultCity || '';
  }

  const stateHint = (location.state || stateFromPath || '').trim().toLowerCase();
  const nonWbState = Boolean(stateHint && stateHint !== 'west bengal');

  const inferredParentRegion =
    location.city ??
    cityFromPath ??
    (districtFromPath && districtFromPath.toLowerCase() !== lowerName ? districtFromPath : null) ??
    (nonWbState ? location.state || stateFromPath || null : defaultCity);

  const parts = deduplicateLocationParts([rawName, inferredParentRegion]);
  return parts.join(', ');
}

/**
 * Formats a full location label (e.g. "Rajarhat, Kolkata, West Bengal", "Baner, Pune, Maharashtra",
 * "Hooghly, West Bengal", or "West Bengal") without ever duplicating city, locality, or state names.
 */
export function formatProjectLocationFullLabel(
  location?: {
    name?: string | null;
    type?: string | null;
    city?: string | null;
    state?: string | null;
    path?: { name: string; type?: string }[] | string;
  } | null,
  defaultCity: string | null = 'Kolkata',
  defaultState: string | null = 'West Bengal'
): string {
  if (!location) {
    return deduplicateLocationParts([defaultCity, defaultState]).join(', ');
  }

  const rawName = (location.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const explicitType = (location.type || '').toUpperCase();

  const rawPath = location.path;
  let cityFromPath: string | null = null;
  let districtFromPath: string | null = null;
  let stateFromPath: string | null = null;
  let lastPathType = '';

  if (Array.isArray(rawPath) && rawPath.length > 0) {
    cityFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'CITY')?.name || null;
    districtFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'DISTRICT')?.name || null;
    stateFromPath = rawPath.find(p => (p.type || '').toUpperCase() === 'STATE')?.name || null;
    lastPathType = (rawPath[rawPath.length - 1]?.type || '').toUpperCase();
  } else if (typeof rawPath === 'string') {
    const segments = rawPath.split('>').map(s => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      stateFromPath = segments[0];
      cityFromPath = segments[1];
    } else if (segments.length === 1) {
      cityFromPath = segments[0];
    }
  }

  const effectiveType = explicitType || lastPathType;
  const ctx = resolveLocationHierarchyContext(location);

  if (effectiveType === 'STATE' || ALL_INDIAN_STATE_AND_UT_NAMES.has(lowerName)) {
    return rawName || location.state || stateFromPath || defaultState || '';
  }

  const inferredStateFromName = resolveStateNameFromCityOrDistrict(
    location.city || cityFromPath || districtFromPath || rawName
  );
  const resolvedState =
    location.state ?? stateFromPath ?? ctx.stateName ?? inferredStateFromName ?? defaultState;

  if (
    effectiveType === 'CITY' ||
    effectiveType === 'DISTRICT' ||
    NON_KOLKATA_CITY_OR_DISTRICT_NAMES.has(lowerName)
  ) {
    return deduplicateLocationParts([rawName, resolvedState]).join(', ');
  }

  const stateHint = (resolvedState || '').trim().toLowerCase();
  const nonWbState = Boolean(stateHint && stateHint !== 'west bengal');

  const resolvedCity =
    location.city ??
    cityFromPath ??
    (districtFromPath && districtFromPath.toLowerCase() !== lowerName ? districtFromPath : null) ??
    (nonWbState ? null : defaultCity);

  const parts = deduplicateLocationParts([rawName, resolvedCity, resolvedState]);
  return parts.join(', ');
}

/**
 * Constructs a ProjectLocationViewModel from a bounded location DTO and its ancestry path.
 * Resolves state, district, city from the canonical ancestry path.
 * Uses resolveProjectCoordinates to apply project override vs location fallback.
 */
export function buildProjectLocationViewModel(
  location: BoundedLocationDto,
  description?: string | null,
  projectCoordinates?: {
    latitude?: number | null;
    longitude?: number | null;
    projectLatitude?: number | null;
    projectLongitude?: number | null;
    coordinateSource?: string | null;
    coordinateVerificationStatus?: CoordinateVerificationStatus | string | null;
    isCoordinatesVerified?: boolean | null;
  } | null
): ProjectLocationViewModel {
  const rawPath =
    location.path && location.path.length > 0
      ? location.path
      : [{ id: location.id, name: location.name, slug: location.slug, type: location.type }];

  // Deduplicate path nodes by slug/name to prevent duplicate breadcrumb items
  const path: typeof rawPath = [];
  const seenNodes = new Set<string>();
  for (const node of rawPath) {
    if (!node || !node.name) continue;
    const key = `${(node.slug || '').toLowerCase()}::${node.name.trim().toLowerCase()}`;
    if (seenNodes.has(key)) continue;
    seenNodes.add(key);
    path.push(node);
  }

  // Find State, District, City in the path ancestry
  const stateNode = path.find(p => (p.type || '').toUpperCase() === 'STATE');
  const districtNode = path.find(p => (p.type || '').toUpperCase() === 'DISTRICT');
  const cityNode = path.find(p => (p.type || '').toUpperCase() === 'CITY');

  const state = stateNode?.name || null;
  const district = districtNode?.name || null;
  const city = cityNode?.name || null;

  // Build canonical breadcrumb
  const breadcrumb: BreadcrumbNode[] = path.map(p => {
    const rawType = ((p.type || 'LOCALITY').toUpperCase() as LocationType);
    const levelDisplay = LOCATION_LEVEL_DISPLAY_NAMES[rawType] || p.type || 'Locality';
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      level: rawType,
      levelDisplay,
      type: rawType,
      href: `/locations/${p.slug}`,
    };
  });

  // Resolve coordinate precedence
  const resolved = resolveProjectCoordinates(projectCoordinates, location);

  // Build canonical path
  const canonicalPath = `/locations/${path.map(p => p.slug).join('/')}`;
  const canonicalUrl = `/locations/${location.slug}`;

  const currentLevel = ((location.type || 'LOCALITY').toUpperCase() as LocationType);
  const levelDisplay = LOCATION_LEVEL_DISPLAY_NAMES[currentLevel] || location.type || 'Locality';

  return {
    locationId: location.id,
    name: location.name,
    slug: location.slug,
    level: currentLevel,
    levelDisplay,
    city,
    district,
    state,
    breadcrumb,
    latitude: resolved.latitude,
    longitude: resolved.longitude,
    hasValidCoordinates: resolved.hasValidCoordinates,
    coordinateSource: resolved.source,
    locationStatus: resolved.locationStatus,
    isProjectOverride: resolved.isProjectOverride,
    hasVerifiedProjectCoordinates: resolved.hasVerifiedProjectCoordinates,
    isApproximateLocation: resolved.isApproximateLocation,
    canComputeExactProjectDistance: resolved.canComputeExactProjectDistance,
    canonicalPath,
    canonicalUrl,
    description: description || null,
  };
}
