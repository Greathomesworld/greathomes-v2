import {
  isValidCoordinate,
  validateCoordinatePair,
  resolveProjectCoordinates,
  computeExactDistanceMeters,
  CENTROID_EQUALITY_THRESHOLD_METERS,
  CoordinateVerificationStatus,
  ProjectLocationStatus,
} from './viewModels/projectLocationViewModel';

/**
 * Greater Kolkata Metropolitan bounding box used for non-destructive advisory warnings.
 * Covers Howrah, Hooghly (up to Chinsurah/Konnagar), North 24 Parganas (Barasat/Madhyamgram),
 * East Kolkata / New Town / Rajarhat, and South 24 Parganas (Sonarpur/Baruipur).
 */
export const GREATER_KOLKATA_BOUNDS = {
  minLat: 22.15,
  maxLat: 23.1,
  minLng: 88.0,
  maxLng: 88.85,
} as const;

/**
 * Pan-India sovereign geographic bounding box (approximate mainland & island envelope).
 */
export const INDIA_BOUNDS = {
  minLat: 6.0,
  maxLat: 37.6,
  minLng: 68.0,
  maxLng: 97.5,
} as const;

/** Distance threshold (km) below which project coordinates are considered an exact locality centroid copy (25m). */
export const CENTROID_EQUALITY_THRESHOLD_KM = CENTROID_EQUALITY_THRESHOLD_METERS / 1000;

/** Distance threshold (km) above which a project pin triggers an advisory locality-offset warning. */
export const SUSPICIOUS_LOCALITY_OFFSET_KM = 3.5;

export type ProjectCoordinateProvenanceSource =
  | 'ADMIN_MANUAL_PIN'
  | 'RERA_SITE_RECORD'
  | 'SITE_VISIT_GPS'
  | 'GEOCODED_ADDRESS'
  | 'LOCALITY_CENTROID_FALLBACK'
  | 'LEGACY_UNVERIFIED'
  | 'NONE';

/**
 * Provenance sources that provide credible project-specific site evidence.
 * Legacy coordinates without one of these attested sources must NEVER be
 * promoted to VERIFIED_PROJECT_LOCATION.
 */
export const CREDIBLE_COORDINATE_PROVENANCE_SOURCES = new Set<ProjectCoordinateProvenanceSource>([
  'ADMIN_MANUAL_PIN',
  'RERA_SITE_RECORD',
  'SITE_VISIT_GPS',
  'GEOCODED_ADDRESS',
]);

export function isCredibleCoordinateProvenanceSource(
  source?: ProjectCoordinateProvenanceSource | string | null
): boolean {
  if (!source) return false;
  return CREDIBLE_COORDINATE_PROVENANCE_SOURCES.has(
    source.toUpperCase() as ProjectCoordinateProvenanceSource
  );
}

export type ProjectCoordinateClassification =
  | 'VERIFIED_PROJECT_LOCATION'
  | 'UNVERIFIED_COORDINATES'
  | 'APPROXIMATE_LOCATION'
  | 'LOCATION_PENDING';

export type CoordinateWarningCode =
  | 'MISSING_COORDINATES'
  | 'INVALID_COORDINATES'
  | 'PARTIAL_COORDINATES'
  | 'EXACT_CENTROID_MATCH'
  | 'LARGE_LOCALITY_OFFSET'
  | 'OUTSIDE_METRO_BOUNDS'
  | 'OUTSIDE_INDIA_BOUNDS'
  | 'BROAD_PARENT_LOCATION'
  | 'MISSING_ADDRESS'
  | 'MISSING_VERIFICATION_SOURCE';

export interface CoordinateQualityWarning {
  code: CoordinateWarningCode;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  message: string;
}

export interface ProjectCoordinateAuditInput {
  projectId?: string;
  projectName?: string;
  projectSlug?: string;
  projectLatitude?: number | string | null;
  projectLongitude?: number | string | null;
  address?: string | null;
  coordinateSource?: ProjectCoordinateProvenanceSource | null;
  coordinateVerificationStatus?: CoordinateVerificationStatus | null;
  location?: {
    id?: string;
    name?: string | null;
    slug?: string | null;
    type?: string | null;
    city?: string | null;
    state?: string | null;
    path?: Array<{ name: string; type?: string }> | string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
  } | null;
}

export interface ProjectCoordinateQualityReport {
  classification: ProjectCoordinateClassification;
  legacyLocationStatus: ProjectLocationStatus;
  hasProjectCoordinates: boolean;
  hasCredibleProvenance: boolean;
  isExactCentroidMatch: boolean;
  isNearLocalityCentroid?: boolean;
  offsetFromLocalityKm: number | null;
  isWithinGreaterKolkata: boolean | null;
  isWithinIndia: boolean | null;
  remediationStatus: 'READY' | 'NEEDS_REVIEW' | 'MISSING_SITE_PIN' | 'BLOCKED_NO_LOCATION';
  warnings: CoordinateQualityWarning[];
}

export function isWithinGreaterKolkataBounds(lat: number, lng: number): boolean {
  return (
    lat >= GREATER_KOLKATA_BOUNDS.minLat &&
    lat <= GREATER_KOLKATA_BOUNDS.maxLat &&
    lng >= GREATER_KOLKATA_BOUNDS.minLng &&
    lng <= GREATER_KOLKATA_BOUNDS.maxLng
  );
}

export function isWithinIndiaBounds(lat: number, lng: number): boolean {
  return (
    lat >= INDIA_BOUNDS.minLat &&
    lat <= INDIA_BOUNDS.maxLat &&
    lng >= INDIA_BOUNDS.minLng &&
    lng <= INDIA_BOUNDS.maxLng
  );
}

function isOutsideKolkataRegionContext(location?: ProjectCoordinateAuditInput['location']): boolean {
  if (!location) return false;
  const pathText = Array.isArray(location.path)
    ? location.path.map((n) => n.name || '').join(' ')
    : typeof location.path === 'string'
      ? location.path
      : '';
  const combined = `${location.name || ''} ${location.city || ''} ${location.state || ''} ${pathText}`
    .toLowerCase()
    .trim();
  if (!combined) return false;

  const nonKolkataIndicators = [
    'mumbai',
    'pune',
    'thane',
    'navi mumbai',
    'maharashtra',
    'bengaluru',
    'bangalore',
    'karnataka',
    'delhi',
    'gurgaon',
    'gurugram',
    'noida',
    'haryana',
    'uttar pradesh',
    'hyderabad',
    'telangana',
    'chennai',
    'tamil nadu',
    'ahmedabad',
    'gujarat',
    'jaipur',
    'rajasthan',
    'goa',
    'kerala',
    'odisha',
    'bhubaneswar',
    'siliguri',
    'durgapur',
    'asansol',
    'darjeeling',
  ];

  const kolkataMetroIndicators = ['kolkata', 'howrah', 'hooghly', 'rajarhat', 'new town', 'salt lake', 'konnagar'];
  if (kolkataMetroIndicators.some((k) => combined.includes(k))) {
    return false;
  }
  return nonKolkataIndicators.some((k) => combined.includes(k));
}

/**
 * Evaluates coordinate quality, provenance, centroid copying, and geographic anomalies
 * for a project without mutating or inventing coordinates.
 *
 * Governance Policy:
 * - A coordinate MUST NOT be marked VERIFIED_PROJECT_LOCATION without credible
 *   project-specific provenance (ADMIN_MANUAL_PIN, RERA_SITE_RECORD, SITE_VISIT_GPS, or GEOCODED_ADDRESS).
 * - Legacy coordinates without evidence remain UNVERIFIED_COORDINATES with remediationStatus = NEEDS_REVIEW.
 * - Coordinates within 25m of the parent locality centroid are flagged as EXACT_CENTROID_MATCH
 *   and downgraded to APPROXIMATE_LOCATION.
 */
export function evaluateProjectCoordinateQuality(
  input: ProjectCoordinateAuditInput
): ProjectCoordinateQualityReport {
  const warnings: CoordinateQualityWarning[] = [];

  const projCheck = validateCoordinatePair(input.projectLatitude, input.projectLongitude);
  const locLat =
    input.location?.latitude !== undefined && input.location?.latitude !== null && input.location?.latitude !== ''
      ? Number(input.location.latitude)
      : null;
  const locLng =
    input.location?.longitude !== undefined && input.location?.longitude !== null && input.location?.longitude !== ''
      ? Number(input.location.longitude)
      : null;
  const hasValidLocCoords = isValidCoordinate(locLat, locLng) && locLat !== null && locLng !== null;

  const locType = (input.location?.type || '').toUpperCase();
  if (locType === 'STATE' || locType === 'DISTRICT') {
    warnings.push({
      code: 'BROAD_PARENT_LOCATION',
      severity: 'ERROR',
      message: `Project is assigned to a broad ${locType} level location (${input.location?.name || 'Unknown'}) instead of a specific Area or Neighbourhood.`,
    });
  }

  if (projCheck.isPartial) {
    warnings.push({
      code: 'PARTIAL_COORDINATES',
      severity: 'ERROR',
      message: projCheck.error || 'Both project latitude and longitude must be provided together.',
    });
  } else if (!projCheck.isEmpty && !projCheck.valid) {
    warnings.push({
      code: 'INVALID_COORDINATES',
      severity: 'ERROR',
      message: projCheck.error || 'Project coordinates are invalid.',
    });
  }

  if (!input.address || input.address.trim().length < 6) {
    warnings.push({
      code: 'MISSING_ADDRESS',
      severity: 'INFO',
      message: 'Verified project street address is not recorded yet.',
    });
  }

  let isExactCentroidMatch = false;
  let offsetFromLocalityKm: number | null = null;
  let isWithinGreaterKolkata: boolean | null = null;
  let isWithinIndia: boolean | null = null;

  if (projCheck.valid && projCheck.latitude !== null && projCheck.longitude !== null) {
    isWithinGreaterKolkata = isWithinGreaterKolkataBounds(projCheck.latitude, projCheck.longitude);
    isWithinIndia = isWithinIndiaBounds(projCheck.latitude, projCheck.longitude);

    if (!isWithinIndia) {
      warnings.push({
        code: 'OUTSIDE_INDIA_BOUNDS',
        severity: 'WARNING',
        message: 'Project coordinates fall outside standard Indian geographic bounds. Please verify manually.',
      });
    } else if (!isWithinGreaterKolkata && !isOutsideKolkataRegionContext(input.location)) {
      warnings.push({
        code: 'OUTSIDE_METRO_BOUNDS',
        severity: 'WARNING',
        message: 'Project coordinates fall outside the standard Greater Kolkata metropolitan boundary. Please verify manually.',
      });
    }

    const rawVerification = (input.coordinateVerificationStatus || '').toUpperCase();
    const isExplicitlyUnverifiedStatus =
      rawVerification === 'UNVERIFIED' ||
      rawVerification === 'UNVERIFIED_COORDINATES' ||
      rawVerification === 'APPROXIMATE' ||
      rawVerification === 'APPROXIMATE_LOCATION';

    const hasCredibleProvenance =
      isCredibleCoordinateProvenanceSource(input.coordinateSource) &&
      !isExplicitlyUnverifiedStatus;

    let isNearLocalityCentroid = false;

    if (hasValidLocCoords && locLat !== null && locLng !== null) {
      const distMeters = computeExactDistanceMeters(
        projCheck.latitude,
        projCheck.longitude,
        locLat,
        locLng
      );
      const distKm = distMeters / 1000;
      offsetFromLocalityKm = distKm;

      if (distMeters <= CENTROID_EQUALITY_THRESHOLD_METERS) {
        isNearLocalityCentroid = true;
        isExactCentroidMatch = true;
        if (hasCredibleProvenance) {
          warnings.push({
            code: 'EXACT_CENTROID_MATCH',
            severity: 'WARNING',
            message: `Verified project pin lies within ${distMeters.toFixed(0)}m of the parent locality (${input.location?.name || 'Location Master'}) centroid. Recorded as a proximity anomaly signal for reviewer awareness while preserving attested verification.`,
          });
        } else {
          warnings.push({
            code: 'EXACT_CENTROID_MATCH',
            severity: 'ERROR',
            message: `Unattested project coordinates match the parent locality (${input.location?.name || 'Location Master'}) centroid (${distMeters.toFixed(0)}m offset). Exact project site coordinates must be verified on the actual project plot, not copied from the locality centroid.`,
          });
        }
      } else if (distKm > SUSPICIOUS_LOCALITY_OFFSET_KM) {
        warnings.push({
          code: 'LARGE_LOCALITY_OFFSET',
          severity: 'WARNING',
          message: `Project pin is ${distKm.toFixed(2)} km away from the assigned locality centroid (${input.location?.name || 'Location Master'}). Verify that both the pin and assigned locality are accurate.`,
        });
      }
    }

    if (!isCredibleCoordinateProvenanceSource(input.coordinateSource)) {
      warnings.push({
        code: 'MISSING_VERIFICATION_SOURCE',
        severity: 'WARNING',
        message:
          'Coordinate provenance is unattested (legacy or missing verification source). Coordinates remain unverified until attested via Admin Pin, RERA Site Record, Site Visit GPS, or Geocoded Address.',
      });
    }

    const resolved = resolveProjectCoordinates(
      {
        projectLatitude: projCheck.latitude,
        projectLongitude: projCheck.longitude,
        coordinateSource: input.coordinateSource,
        coordinateVerificationStatus: input.coordinateVerificationStatus,
      },
      hasValidLocCoords ? { latitude: locLat, longitude: locLng } : null
    );

    const isApproximate =
      (isExactCentroidMatch && !hasCredibleProvenance) ||
      input.coordinateSource === 'LOCALITY_CENTROID_FALLBACK' ||
      rawVerification === 'APPROXIMATE' ||
      rawVerification === 'APPROXIMATE_LOCATION' ||
      resolved.isExactCentroidCopy === true;

    let classification: ProjectCoordinateClassification;
    let legacyLocationStatus: ProjectLocationStatus;

    if (isApproximate) {
      classification = 'APPROXIMATE_LOCATION';
      legacyLocationStatus = 'APPROXIMATE_LOCATION';
    } else if (!hasCredibleProvenance) {
      classification = 'UNVERIFIED_COORDINATES';
      legacyLocationStatus = 'UNVERIFIED_COORDINATES';
    } else {
      classification = 'VERIFIED_PROJECT_LOCATION';
      legacyLocationStatus = 'VERIFIED_PROJECT_LOCATION';
    }

    const hasSevereOrWarning = warnings.some(w => w.severity === 'ERROR' || w.severity === 'WARNING');

    return {
      classification,
      legacyLocationStatus,
      hasProjectCoordinates: true,
      hasCredibleProvenance,
      isExactCentroidMatch,
      isNearLocalityCentroid,
      offsetFromLocalityKm,
      isWithinGreaterKolkata,
      isWithinIndia,
      remediationStatus:
        classification !== 'VERIFIED_PROJECT_LOCATION' ||
        warnings.some((w) => w.severity === 'ERROR') ||
        (hasSevereOrWarning && !isNearLocalityCentroid)
          ? 'NEEDS_REVIEW'
          : 'READY',
      warnings,
    };
  }

  // No project-specific coordinates
  warnings.push({
    code: 'MISSING_COORDINATES',
    severity: hasValidLocCoords ? 'WARNING' : 'ERROR',
    message: hasValidLocCoords
      ? `No project-specific site coordinates recorded; falling back to approximate ${input.location?.name || 'locality'} centroid.`
      : 'No project coordinates or parent locality coordinates are available.',
  });

  if (hasValidLocCoords) {
    return {
      classification: 'APPROXIMATE_LOCATION',
      legacyLocationStatus: 'APPROXIMATE_LOCATION',
      hasProjectCoordinates: false,
      hasCredibleProvenance: false,
      isExactCentroidMatch: false,
      offsetFromLocalityKm: null,
      isWithinGreaterKolkata: isWithinGreaterKolkataBounds(locLat!, locLng!),
      isWithinIndia: isWithinIndiaBounds(locLat!, locLng!),
      remediationStatus: 'MISSING_SITE_PIN',
      warnings,
    };
  }

  return {
    classification: 'LOCATION_PENDING',
    legacyLocationStatus: 'LOCATION_UNAVAILABLE',
    hasProjectCoordinates: false,
    hasCredibleProvenance: false,
    isExactCentroidMatch: false,
    offsetFromLocalityKm: null,
    isWithinGreaterKolkata: null,
    isWithinIndia: null,
    remediationStatus: 'BLOCKED_NO_LOCATION',
    warnings,
  };
}

/**
 * Checks whether a project coordinate pair matches its parent location centroid within 25m.
 */
export function isCentroidCoordinateCopy(
  projectLat?: number | null,
  projectLng?: number | null,
  locationLat?: number | null,
  locationLng?: number | null
): boolean {
  if (
    !isValidCoordinate(projectLat, projectLng) ||
    !isValidCoordinate(locationLat, locationLng) ||
    projectLat === null ||
    projectLat === undefined ||
    projectLng === null ||
    projectLng === undefined ||
    locationLat === null ||
    locationLat === undefined ||
    locationLng === null ||
    locationLng === undefined
  ) {
    return false;
  }

  const distMeters = computeExactDistanceMeters(projectLat, projectLng, locationLat, locationLng);
  return distMeters <= CENTROID_EQUALITY_THRESHOLD_METERS;
}
