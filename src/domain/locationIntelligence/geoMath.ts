export interface GeoCoordinate {
  latitude: number;
  longitude: number;
}

export interface CanonicalCorridorPoint {
  id: string;
  name: string;
  slug: string;
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371.0088;

// Kolkata Metropolitan Area center (Park Street / Esplanade reference)
export const KOLKATA_METRO_CENTER: GeoCoordinate = {
  latitude: 22.5726,
  longitude: 88.3639,
};

// Kolkata Metropolitan Area bounding box (covers Howrah, Rajarhat, New Town, Salt Lake, Baruipur, Barrackpore)
export const KOLKATA_METRO_BOUNDS = {
  minLat: 22.30,
  maxLat: 22.85,
  minLng: 88.15,
  maxLng: 88.62,
} as const;

/**
 * Fallback reference centroids for major Kolkata residential corridors when a DB location row
 * lacks explicit coordinates. Never overrides persisted DB coordinates when present.
 */
export const KOLKATA_CORRIDOR_CENTROIDS: Record<string, GeoCoordinate> = {
  'new-town': { latitude: 22.5922, longitude: 88.4847 },
  'rajarhat': { latitude: 22.6214, longitude: 88.4581 },
  'salt-lake': { latitude: 22.5867, longitude: 88.4172 },
  'em-bypass': { latitude: 22.5174, longitude: 88.4015 },
  'ballygunge': { latitude: 22.5280, longitude: 88.3659 },
  'alipore': { latitude: 22.5313, longitude: 88.3326 },
  'behala': { latitude: 22.4955, longitude: 88.3168 },
  'garia': { latitude: 22.4637, longitude: 88.3932 },
  'tollygunge': { latitude: 22.4989, longitude: 88.3454 },
  'joka': { latitude: 22.4510, longitude: 88.3037 },
  'howrah': { latitude: 22.5958, longitude: 88.2636 },
  'south-kolkata': { latitude: 22.5020, longitude: 88.3560 },
  'north-kolkata': { latitude: 22.6010, longitude: 88.3740 },
  'dum-dum': { latitude: 22.6420, longitude: 88.4312 },
  'madhyamgram': { latitude: 22.6924, longitude: 88.4525 },
  'sonarpur': { latitude: 22.4449, longitude: 88.4239 },
  'barasat': { latitude: 22.7228, longitude: 88.4806 },
  'park-street': { latitude: 22.5529, longitude: 88.3532 },
};

/**
 * Strictly validates geographic coordinates, rejecting NaN, Infinity, out-of-bounds values,
 * and (0, 0) Null Island defaults.
 */
export function validateCoordinates(
  lat: unknown,
  lng: unknown
): GeoCoordinate | null {
  const parsedLat = typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : Number(lat);
  const parsedLng = typeof lng === 'string' && lng.trim() !== '' ? Number(lng) : Number(lng);

  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
    return null;
  }
  if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
    return null;
  }
  // Reject Null Island (0, 0) sentinel coordinates
  if (Math.abs(parsedLat) < 0.0001 && Math.abs(parsedLng) < 0.0001) {
    return null;
  }

  return {
    latitude: Number(parsedLat.toFixed(6)),
    longitude: Number(parsedLng.toFixed(6)),
  };
}

/**
 * Calculates great-circle geodesic distance in kilometers using the Haversine formula.
 */
export function calculateDistanceKm(a: GeoCoordinate, b: GeoCoordinate): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function isWithinKolkataMetro(coord: GeoCoordinate | null | undefined): boolean {
  if (!coord) return false;
  return (
    coord.latitude >= KOLKATA_METRO_BOUNDS.minLat &&
    coord.latitude <= KOLKATA_METRO_BOUNDS.maxLat &&
    coord.longitude >= KOLKATA_METRO_BOUNDS.minLng &&
    coord.longitude <= KOLKATA_METRO_BOUNDS.maxLng
  );
}

/**
 * Resolves the best available coordinate for a canonical Great Homes location record,
 * preferring persisted DB latitude/longitude and falling back to known Kolkata corridor centroids.
 */
export function resolveLocationCoordinate(location: {
  slug?: string | null;
  name?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}): GeoCoordinate | null {
  const dbCoord = validateCoordinates(location.latitude, location.longitude);
  if (dbCoord) return dbCoord;

  const slugKey = (location.slug || '')
    .toLowerCase()
    .trim();
  if (slugKey && KOLKATA_CORRIDOR_CENTROIDS[slugKey]) {
    return KOLKATA_CORRIDOR_CENTROIDS[slugKey];
  }

  const nameKey = (location.name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-');
  if (nameKey && KOLKATA_CORRIDOR_CENTROIDS[nameKey]) {
    return KOLKATA_CORRIDOR_CENTROIDS[nameKey];
  }

  return null;
}

/**
 * Finds the nearest published Kolkata micro-market to a given coordinate.
 */
export function findNearestMicroMarket(
  point: GeoCoordinate,
  candidates: CanonicalCorridorPoint[]
): {
  id: string;
  name: string;
  slug: string;
  distanceKm: number;
} | null {
  if (!candidates.length) return null;

  let best: { id: string; name: string; slug: string; distanceKm: number } | null = null;
  for (const loc of candidates) {
    const dist = calculateDistanceKm(point, {
      latitude: loc.latitude,
      longitude: loc.longitude,
    });
    if (!best || dist < best.distanceKm) {
      best = {
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        distanceKm: dist,
      };
    }
  }
  return best;
}

/**
 * Rounds coordinates to ~11 km city-level precision for non-precise approximate displays.
 */
export function coarsenCoordinate(coord: GeoCoordinate): GeoCoordinate {
  return {
    latitude: Number(coord.latitude.toFixed(1)),
    longitude: Number(coord.longitude.toFixed(1)),
  };
}

/**
 * Formats a geodesic distance in kilometres without displaying false precision
 * beyond the available GPS accuracy, IP approximation, or generalized area pin.
 */
export function formatAccuracyAwareDistanceKm(
  distanceKm: number,
  options?: {
    accuracyMeters?: number | null;
    source?: 'GPS' | 'IP_APPROXIMATE' | 'MICRO_MARKET' | 'DEFAULT_KOLKATA';
    approximateAreaOnly?: boolean;
  }
): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return 'Nearby';
  }
  const source = options?.source ?? 'GPS';
  const acc = options?.accuracyMeters ?? null;
  const approxPrefix = options?.approximateAreaOnly ? '~' : '';

  if (source === 'IP_APPROXIMATE') {
    const rounded = Math.round(distanceKm);
    return rounded < 2 ? '< 2 km' : `~${rounded} km`;
  }

  if (acc !== null && Number.isFinite(acc)) {
    if (acc >= 1000) {
      const rounded = Math.round(distanceKm);
      return rounded < 1 ? '< 1 km' : `~${rounded} km`;
    }
    if (acc >= 250) {
      const halfKm = Math.round(distanceKm * 2) / 2;
      return halfKm < 0.5 ? '< 0.5 km' : `~${halfKm.toFixed(1)} km`;
    }
  }

  if (options?.approximateAreaOnly) {
    if (distanceKm < 0.5) return '< 0.5 km';
    return `${approxPrefix}${distanceKm.toFixed(1)} km`;
  }

  if (distanceKm < 0.2) {
    return '< 0.2 km';
  }
  return `${distanceKm.toFixed(1)} km`;
}

