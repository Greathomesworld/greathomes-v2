import {
  Place,
  PlaceCategory,
  PlaceImportanceTier,
  PLACE_CATEGORY_REGISTRY,
  PlaceOperationalStatus,
  PlaceSourceProvider,
} from './entities';
import {
  GeographicCorridorDefinition,
  resolveGeographicCorridor,
  validatePoiInput,
  detectDuplicatePois,
  PoiValidationResult,
  PoiDuplicateMatch,
} from './poiGovernance';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
export const DEFAULT_OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

/**
 * Strict SSRF allowlist for permitted public OpenStreetMap Overpass endpoints.
 */
const PERMITTED_OVERPASS_HOSTS = new Set([
  'overpass-api.de',
  'lz4.overpass-api.de',
  'z.overpass-api.de',
  'overpass.kumi.systems',
]);

export interface OsmRawElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface PoiIngestionCandidate {
  externalProviderId: string;
  sourceProvider: PlaceSourceProvider;
  name: string;
  category: PlaceCategory;
  categoryDisplay: string;
  latitude: number;
  longitude: number;
  address?: string;
  locality: string;
  corridor: string;
  city: string;
  operationalStatus: PlaceOperationalStatus;
  importanceTier: PlaceImportanceTier;
  dataProvenance: string;
  validation: PoiValidationResult;
  duplicateMatches: PoiDuplicateMatch[];
}

export interface OverpassCorridorPreviewResult {
  corridor: GeographicCorridorDefinition;
  endpoint: string;
  attribution: string;
  queriedAt: string;
  dryRun: true;
  rawElementCount: number;
  candidates: PoiIngestionCandidate[];
  validNewCandidates: number;
  duplicateCandidates: number;
  nonOperationalCandidates: number;
  invalidCandidates: number;
  error?: string;
}

/**
 * Validates that an Overpass endpoint URL is HTTPS and on the explicit SSRF allowlist.
 */
export function validateOverpassEndpoint(endpointUrl?: string | null): string {
  const raw = endpointUrl?.trim() || DEFAULT_OVERPASS_ENDPOINT;
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:') {
    throw new Error('Overpass endpoint must use HTTPS.');
  }
  if (!PERMITTED_OVERPASS_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Overpass host "${parsed.hostname}" is not in the permitted host allowlist.`);
  }
  return parsed.toString();
}

/**
 * Builds a bounded, read-only Overpass QL query for a Kolkata geographic corridor.
 * Covers transit, healthcare, education, commercial hubs, retail, daily convenience, and parks.
 */
export function buildOverpassCorridorQuery(
  corridor: GeographicCorridorDefinition,
  radiusMetersOverride?: number
): string {
  const radiusMeters = Math.min(
    Math.max(Math.round(radiusMetersOverride ?? corridor.radiusKm * 1000), 1000),
    8000
  );
  const lat = corridor.center.latitude.toFixed(5);
  const lng = corridor.center.longitude.toFixed(5);

  return [
    '[out:json][timeout:18];',
    '(',
    `  nwr(around:${radiusMeters},${lat},${lng})["railway"="station"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["station"="subway"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["amenity"="bus_station"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["amenity"~"^(hospital|clinic|doctors)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["amenity"~"^(school|college|university)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["shop"~"^(mall|department_store|supermarket)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["amenity"~"^(bank|pharmacy)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["office"~"^(it|company|telecommunication)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["leisure"~"^(park|sports_centre|stadium)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["aeroway"="aerodrome"];`,
    ');',
    'out center tags 180;',
  ].join('\n');
}

/**
 * Determines operational status from OSM lifecycle tags so under-construction or
 * closed POIs are never published as operational.
 */
export function inferOperationalStatusFromOsmTags(
  tags: Record<string, string>
): PlaceOperationalStatus {
  const keys = Object.keys(tags);
  if (
    tags.construction ||
    tags.railway === 'construction' ||
    tags.building === 'construction' ||
    keys.some((k) => k.startsWith('construction:')) ||
    tags.proposed ||
    keys.some((k) => k.startsWith('proposed:'))
  ) {
    return 'UNDER_CONSTRUCTION';
  }
  if (
    tags.disused === 'yes' ||
    tags.abandoned === 'yes' ||
    keys.some((k) => k.startsWith('disused:') || k.startsWith('abandoned:') || k.startsWith('demolished:'))
  ) {
    return 'PERMANENTLY_CLOSED';
  }
  if (tags.opening_hours === 'closed' || tags['temporary:closed'] === 'yes') {
    return 'TEMPORARILY_CLOSED';
  }
  return 'OPERATIONAL';
}

/**
 * Classifies an OSM element's tags into Great Homes V2 PlaceCategory + importance tier.
 */
export function classifyOsmTags(tags: Record<string, string>): {
  category: PlaceCategory;
  importanceTier: PlaceImportanceTier;
} | null {
  if (tags.aeroway === 'aerodrome') {
    return { category: 'AIRPORT', importanceTier: 'MAJOR_HUB' };
  }
  if (
    tags.station === 'subway' ||
    tags.subway === 'yes' ||
    tags.railway === 'subway_entrance' ||
    tags.construction === 'subway' ||
    (tags.railway === 'construction' &&
      (tags.construction === 'station' || (tags.name || '').toLowerCase().includes('metro')))
  ) {
    return { category: 'METRO', importanceTier: 'MAJOR_HUB' };
  }
  if (tags.railway === 'station') {
    const nameLower = (tags.name || '').toLowerCase();
    if (nameLower.includes('metro')) {
      return { category: 'METRO', importanceTier: 'MAJOR_HUB' };
    }
    return { category: 'TRANSIT', importanceTier: 'PRIMARY' };
  }
  if (tags.amenity === 'bus_station' || tags.public_transport === 'station') {
    return { category: 'TRANSIT', importanceTier: 'PRIMARY' };
  }
  if (tags.amenity === 'hospital') {
    return { category: 'HEALTHCARE', importanceTier: 'PRIMARY' };
  }
  if (tags.amenity === 'clinic' || tags.amenity === 'doctors') {
    return { category: 'HEALTHCARE', importanceTier: 'LOCAL' };
  }
  if (tags.amenity === 'university' || tags.amenity === 'college') {
    return { category: 'EDUCATION', importanceTier: 'PRIMARY' };
  }
  if (tags.amenity === 'school') {
    return { category: 'EDUCATION', importanceTier: 'LOCAL' };
  }
  if (tags.shop === 'mall' || tags.shop === 'department_store') {
    return { category: 'RETAIL', importanceTier: 'PRIMARY' };
  }
  if (tags.shop === 'supermarket' || tags.amenity === 'pharmacy' || tags.amenity === 'bank') {
    return { category: 'DAILY_CONVENIENCE', importanceTier: 'LOCAL' };
  }
  if (tags.office === 'it' || tags.office === 'company' || tags.office === 'telecommunication') {
    return { category: 'COMMERCIAL', importanceTier: 'PRIMARY' };
  }
  if (tags.leisure === 'park' || tags.leisure === 'sports_centre' || tags.leisure === 'stadium') {
    return { category: 'RECREATION', importanceTier: 'LOCAL' };
  }
  return null;
}

const HOWRAH_CORRIDOR_SLUGS = new Set([
  'howrah',
  'shibpur',
  'santragachi',
  'howrah-maidan',
  'salkia',
  'dasnagar',
  'kona-expressway',
  'liluah',
  'belur',
  'bally',
  'uluberia',
]);

const HOOGHLY_CORRIDOR_SLUGS = new Set([
  'hooghly',
  'uttarpara',
  'konnagar',
  'hindmotor',
  'rishra',
  'serampore',
  'sheoraphuli',
  'baidyabati',
  'bhadreswar',
  'champdani',
  'chandannagar',
  'chinsurah',
  'bandel',
  'dankuni',
  'mogra',
]);

function inferCityFromCorridor(corridor: GeographicCorridorDefinition): string {
  const slug = corridor.slug.toLowerCase();
  if (HOWRAH_CORRIDOR_SLUGS.has(slug)) return 'Howrah';
  if (HOOGHLY_CORRIDOR_SLUGS.has(slug)) return 'Hooghly';
  if (corridor.zone === 'WEST_HOWRAH_HOOGHLY') return corridor.name;
  return 'Kolkata';
}

/**
 * Converts a raw OSM Overpass element into a validated, deduplicated POI candidate.
 * Returns null for unnamed elements, elements without coordinates, or unmapped tags.
 */
export function mapOsmElementToPoiCandidate(
  element: OsmRawElement,
  corridor: GeographicCorridorDefinition,
  existingPlaces: Place[] = []
): PoiIngestionCandidate | null {
  const tags = element.tags;
  if (!tags) return null;

  const rawName = (tags['name:en'] || tags.name || '').trim();
  if (!rawName || rawName.length < 3) return null;

  const latitude = element.lat ?? element.center?.lat;
  const longitude = element.lon ?? element.center?.lon;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;

  const classification = classifyOsmTags(tags);
  if (!classification) return null;

  const operationalStatus = inferOperationalStatusFromOsmTags(tags);
  const addressParts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
  ].filter(Boolean);
  const address = addressParts.length > 0 ? addressParts.join(', ') : undefined;
  const locality =
    (tags['addr:suburb'] || tags['addr:neighbourhood'] || corridor.name).trim();
  const city = (tags['addr:city'] || inferCityFromCorridor(corridor)).trim();

  const validation = validatePoiInput({
    name: rawName,
    category: classification.category,
    latitude,
    longitude,
    city,
    operationalStatus,
  });

  const candidateId = `candidate:osm:${element.type}/${element.id}`;
  const candidatePlace: Place = {
    id: candidateId,
    name: rawName,
    category: classification.category,
    categoryDisplay:
      PLACE_CATEGORY_REGISTRY[classification.category]?.label || classification.category,
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    address,
    locality,
    city,
    isVerified: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  const duplicateMatches = detectDuplicatePois([...existingPlaces, candidatePlace]).filter(
    (m) => m.primaryId === candidateId || m.duplicateId === candidateId
  );

  return {
    externalProviderId: `osm:${element.type}/${element.id}`,
    sourceProvider: 'OPENSTREETMAP_OVERPASS',
    name: rawName,
    category: classification.category,
    categoryDisplay:
      PLACE_CATEGORY_REGISTRY[classification.category]?.label || classification.category,
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    address,
    locality,
    corridor: corridor.slug,
    city,
    operationalStatus,
    importanceTier: classification.importanceTier,
    dataProvenance: OSM_ATTRIBUTION,
    validation,
    duplicateMatches,
  };
}

/**
 * Executes a dry-run preview against the permitted OpenStreetMap Overpass API
 * for a registered Greater Kolkata corridor.
 *
 * Strictly READ-ONLY: never mutates the database. Returns validated, deduplicated
 * candidates for explicit admin review and approval.
 */
export async function fetchOverpassCorridorPreview(params: {
  corridorSlugOrName: string;
  existingPlaces: Place[];
  radiusMeters?: number;
  endpointUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<OverpassCorridorPreviewResult> {
  const corridor = resolveGeographicCorridor({ localityHint: params.corridorSlugOrName });
  if (!corridor) {
    throw new Error(`Unknown geographic corridor: "${params.corridorSlugOrName}".`);
  }

  const endpoint = validateOverpassEndpoint(params.endpointUrl);
  const query = buildOverpassCorridorQuery(corridor, params.radiusMeters);
  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? 15000, 2000), 25000);
  const fetchImpl = params.fetchFn ?? globalThis.fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': 'GreatHomesV2-LocationGovernance/1.0',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        corridor,
        endpoint,
        attribution: OSM_ATTRIBUTION,
        queriedAt: new Date().toISOString(),
        dryRun: true,
        rawElementCount: 0,
        candidates: [],
        validNewCandidates: 0,
        duplicateCandidates: 0,
        nonOperationalCandidates: 0,
        invalidCandidates: 0,
        error: `Overpass API returned HTTP ${response.status}.`,
      };
    }

    const payload = (await response.json()) as { elements?: OsmRawElement[] };
    const elements = Array.isArray(payload?.elements) ? payload.elements : [];

    // Deduplicate within the Overpass batch itself as well as against existing DB POIs
    const seenBatchKeys = new Set<string>();
    const candidates: PoiIngestionCandidate[] = [];

    for (const element of elements) {
      const candidate = mapOsmElementToPoiCandidate(
        element,
        corridor,
        params.existingPlaces
      );
      if (!candidate) continue;

      const batchKey = `${candidate.category}:${candidate.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
      if (seenBatchKeys.has(batchKey)) continue;
      seenBatchKeys.add(batchKey);
      candidates.push(candidate);
    }

    let validNewCandidates = 0;
    let duplicateCandidates = 0;
    let nonOperationalCandidates = 0;
    let invalidCandidates = 0;

    for (const c of candidates) {
      if (!c.validation.valid) {
        invalidCandidates += 1;
      } else if (c.operationalStatus !== 'OPERATIONAL') {
        nonOperationalCandidates += 1;
      } else if (c.duplicateMatches.length > 0) {
        duplicateCandidates += 1;
      } else {
        validNewCandidates += 1;
      }
    }

    return {
      corridor,
      endpoint,
      attribution: OSM_ATTRIBUTION,
      queriedAt: new Date().toISOString(),
      dryRun: true,
      rawElementCount: elements.length,
      candidates,
      validNewCandidates,
      duplicateCandidates,
      nonOperationalCandidates,
      invalidCandidates,
    };
  } catch (err: unknown) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
    return {
      corridor,
      endpoint,
      attribution: OSM_ATTRIBUTION,
      queriedAt: new Date().toISOString(),
      dryRun: true,
      rawElementCount: 0,
      candidates: [],
      validNewCandidates: 0,
      duplicateCandidates: 0,
      nonOperationalCandidates: 0,
      invalidCandidates: 0,
      error: isAbort
        ? `Overpass request timed out after ${timeoutMs}ms.`
        : err instanceof Error
          ? err.message
          : 'Overpass preview request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
