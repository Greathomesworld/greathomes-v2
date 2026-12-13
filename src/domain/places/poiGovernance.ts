import {
  DEFAULT_PLACE_COORDINATE_PRECISION_STATUS,
  Place,
  PlaceCategory,
  PlaceCoordinatePrecisionStatus,
  PlaceImportanceTier,
  PlaceOperationalStatus,
  PlaceSourceProvider,
  PLACE_CATEGORY_REGISTRY,
  PLACE_COORDINATE_PRECISION_STATUSES,
} from './entities';
import { calculateGeodesicDistanceKm } from './spatial/distance';
import {
  isValidCoordinate,
  ProjectLocationStatus,
} from '../projects/viewModels/projectLocationViewModel';
import type { StaffRole } from '../auth/roles';
import { hasCapability } from '../auth/capabilityModel';

/**
 * Category-Specific Discovery Policy (Workstream 3 — Part 5.3)
 * Configurable spatial radius envelopes and balanced per-category caps.
 * Prevents distant cross-city destinations from leaking into unrelated neighbourhoods.
 */
export interface CategoryDiscoveryPolicy {
  category: PlaceCategory;
  preferredRadiusKm: number;
  maxRadiusKm: number;
  maxSelectedPerCategory: number;
  priorityWeight: number;
}

export const DEFAULT_CATEGORY_DISCOVERY_POLICIES: Record<PlaceCategory, CategoryDiscoveryPolicy> = {
  METRO: {
    category: 'METRO',
    preferredRadiusKm: 5,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.35,
  },
  TRANSIT: {
    category: 'TRANSIT',
    preferredRadiusKm: 5,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 2,
    priorityWeight: 1.15,
  },
  HEALTHCARE: {
    category: 'HEALTHCARE',
    preferredRadiusKm: 5,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.3,
  },
  EDUCATION: {
    category: 'EDUCATION',
    preferredRadiusKm: 5,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.25,
  },
  RETAIL: {
    category: 'RETAIL',
    preferredRadiusKm: 5,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.1,
  },
  COMMERCIAL: {
    category: 'COMMERCIAL',
    preferredRadiusKm: 10,
    maxRadiusKm: 10,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.15,
  },
  RECREATION: {
    category: 'RECREATION',
    preferredRadiusKm: 8,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 2,
    priorityWeight: 1.0,
  },
  DAILY_CONVENIENCE: {
    category: 'DAILY_CONVENIENCE',
    preferredRadiusKm: 3,
    maxRadiusKm: 5,
    maxSelectedPerCategory: 3,
    priorityWeight: 1.05,
  },
  LANDMARK: {
    category: 'LANDMARK',
    preferredRadiusKm: 8,
    maxRadiusKm: 8,
    maxSelectedPerCategory: 2,
    priorityWeight: 0.9,
  },
  AIRPORT: {
    category: 'AIRPORT',
    preferredRadiusKm: 35,
    maxRadiusKm: 35,
    maxSelectedPerCategory: 1,
    priorityWeight: 1.4,
  },
};

export const INDIA_BOUNDS = {
  minLat: 6.0,
  maxLat: 37.6,
  minLng: 68.0,
  maxLng: 97.5,
} as const;

export function isWithinIndiaBounds(lat: number, lng: number): boolean {
  return (
    lat >= INDIA_BOUNDS.minLat &&
    lat <= INDIA_BOUNDS.maxLat &&
    lng >= INDIA_BOUNDS.minLng &&
    lng <= INDIA_BOUNDS.maxLng
  );
}

/**
 * Extensible Greater Kolkata, Howrah & Hooghly Geographic Corridor Registry.
 * Supports dynamic runtime extension for Pan-India corridors.
 */
export interface GeographicCorridorDefinition {
  slug: string;
  name: string;
  zone:
    | 'CENTRAL_KOLKATA'
    | 'SOUTH_KOLKATA'
    | 'EM_BYPASS'
    | 'EAST_SALT_LAKE'
    | 'NEW_TOWN_RAJARHAT'
    | 'NORTH_KOLKATA'
    | 'WEST_HOWRAH_HOOGHLY';
  center: { latitude: number; longitude: number };
  radiusKm: number;
  adjacentZones: string[];
  aliases: string[];
}

const INITIAL_KOLKATA_CORRIDORS: GeographicCorridorDefinition[] = [
  { slug: 'central-kolkata', name: 'Central Kolkata', zone: 'CENTRAL_KOLKATA', center: { latitude: 22.566, longitude: 88.351 }, radiusKm: 3.5, adjacentZones: ['SOUTH_KOLKATA', 'NORTH_KOLKATA', 'EM_BYPASS'], aliases: ['esplanade', 'sealdah', 'bowbazar'] },
  { slug: 'entally', name: 'Entally', zone: 'CENTRAL_KOLKATA', center: { latitude: 22.552, longitude: 88.37 }, radiusKm: 2.5, adjacentZones: ['SOUTH_KOLKATA', 'EM_BYPASS'], aliases: ['cit road', 'park circus', 'moulali', 'tangra'] },
  { slug: 'park-street', name: 'Park Street', zone: 'CENTRAL_KOLKATA', center: { latitude: 22.553, longitude: 88.352 }, radiusKm: 2.0, adjacentZones: ['SOUTH_KOLKATA'], aliases: ['camac street', 'theatre road'] },
  { slug: 'elgin', name: 'Elgin', zone: 'CENTRAL_KOLKATA', center: { latitude: 22.53894, longitude: 88.350545 }, radiusKm: 2.0, adjacentZones: ['SOUTH_KOLKATA'], aliases: ['elgin road', 'bhowanipore', 'bhawanipore', 'minto park'] },
  { slug: 'alipore', name: 'Alipore', zone: 'SOUTH_KOLKATA', center: { latitude: 22.53, longitude: 88.329 }, radiusKm: 2.5, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['new alipore', 'new alipore block a'] },
  { slug: 'ballygunge', name: 'Ballygunge', zone: 'SOUTH_KOLKATA', center: { latitude: 22.528, longitude: 88.3659 }, radiusKm: 2.5, adjacentZones: ['CENTRAL_KOLKATA', 'EM_BYPASS'], aliases: ['gariahat', 'southern avenue'] },
  { slug: 'rashbehari', name: 'Rashbehari', zone: 'SOUTH_KOLKATA', center: { latitude: 22.524, longitude: 88.349 }, radiusKm: 2.2, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['kalighat', 'lake market'] },
  { slug: 'tollygunge', name: 'Tollygunge', zone: 'SOUTH_KOLKATA', center: { latitude: 22.499, longitude: 88.345 }, radiusKm: 3.0, adjacentZones: ['EM_BYPASS'], aliases: ['tollygunge metro', 'golf green', 'prince anwar shah'] },
  { slug: 'sonarpur', name: 'Sonarpur', zone: 'SOUTH_KOLKATA', center: { latitude: 22.448, longitude: 88.391 }, radiusKm: 4.0, adjacentZones: ['EM_BYPASS'], aliases: ['narendrapur', 'garia', 'kamalgazi'] },
  { slug: 'em-bypass', name: 'EM Bypass', zone: 'EM_BYPASS', center: { latitude: 22.513, longitude: 88.4 }, radiusKm: 4.0, adjacentZones: ['SOUTH_KOLKATA', 'CENTRAL_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['eastern metropolitan bypass', 'science city', 'kalikapur'] },
  { slug: 'anandapur', name: 'Anandapur', zone: 'EM_BYPASS', center: { latitude: 22.517, longitude: 88.404 }, radiusKm: 2.2, adjacentZones: ['SOUTH_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['urbana', 'heritage'] },
  { slug: 'ruby', name: 'Ruby', zone: 'EM_BYPASS', center: { latitude: 22.5135, longitude: 88.4017 }, radiusKm: 2.2, adjacentZones: ['SOUTH_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['ruby crossing', 'kasba', 'kalikapur south'] },
  { slug: 'salt-lake', name: 'Salt Lake', zone: 'EAST_SALT_LAKE', center: { latitude: 22.5867, longitude: 88.4171 }, radiusKm: 3.5, adjacentZones: ['NEW_TOWN_RAJARHAT', 'EM_BYPASS', 'NORTH_KOLKATA'], aliases: ['bidhannagar', 'karunamoyee', 'kankurgachi'] },
  { slug: 'sector-v', name: 'Sector V', zone: 'EAST_SALT_LAKE', center: { latitude: 22.575, longitude: 88.434 }, radiusKm: 2.5, adjacentZones: ['NEW_TOWN_RAJARHAT', 'EM_BYPASS'], aliases: ['salt lake sector v', 'mahishbathan'] },
  { slug: 'action-area-1', name: 'New Town Action Area I', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.589, longitude: 88.468 }, radiusKm: 2.8, adjacentZones: ['EAST_SALT_LAKE'], aliases: ['action area 1', 'action area i', 'action area 1d', 'action area i d', 'aa 1', 'new town'] },
  { slug: 'action-area-2', name: 'New Town Action Area II', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.584, longitude: 88.486 }, radiusKm: 3.0, adjacentZones: ['EAST_SALT_LAKE'], aliases: ['action area 2', 'action area ii', 'aa 2', 'eco park', 'major arterial road'] },
  { slug: 'action-area-3', name: 'New Town Action Area III', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.598, longitude: 88.499 }, radiusKm: 3.2, adjacentZones: ['EAST_SALT_LAKE'], aliases: ['action area 3', 'action area iii', 'action area 3b', 'action area iii b', 'aa 3', 'shapoorji'] },
  { slug: 'rajarhat', name: 'Rajarhat', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.622, longitude: 88.473 }, radiusKm: 4.5, adjacentZones: ['NORTH_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['rajarhat main road'] },
  { slug: 'rajarhat-chowmatha', name: 'Rajarhat Chowmatha', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.624, longitude: 88.475 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['chowmatha'] },
  { slug: 'chinar-park', name: 'Chinar Park', zone: 'NEW_TOWN_RAJARHAT', center: { latitude: 22.625, longitude: 88.441 }, radiusKm: 2.8, adjacentZones: ['NORTH_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['baguiati', 'kaikhali', 'teghoria'] },
  { slug: 'dum-dum', name: 'Dum Dum', zone: 'NORTH_KOLKATA', center: { latitude: 22.642, longitude: 88.431 }, radiusKm: 3.8, adjacentZones: ['NEW_TOWN_RAJARHAT', 'EAST_SALT_LAKE'], aliases: ['dum dum road', 'airport', 'nagerbazar'] },
  { slug: 'madhyamgram', name: 'Madhyamgram', zone: 'NORTH_KOLKATA', center: { latitude: 22.6894, longitude: 88.4459 }, radiusKm: 4.0, adjacentZones: ['NEW_TOWN_RAJARHAT'], aliases: ['jessore road', 'barasat'] },
  { slug: 'north-kolkata', name: 'North Kolkata', zone: 'NORTH_KOLKATA', center: { latitude: 22.615, longitude: 88.378 }, radiusKm: 4.5, adjacentZones: ['CENTRAL_KOLKATA', 'EAST_SALT_LAKE'], aliases: ['sinthee', 'shyambazar', 'bt road', 'dunlop', 'baranagar'] },
  // Howrah & Hooghly dedicated corridor coverage
  { slug: 'howrah', name: 'Howrah', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.5958, longitude: 88.2636 }, radiusKm: 5.5, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['howrah city', 'andul road'] },
  { slug: 'shibpur', name: 'Shibpur', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.5672, longitude: 88.3125 }, radiusKm: 3.0, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['botanical garden', 'b garden', 'botanical garden howrah', 'mandirtala', 'nabanna'] },
  { slug: 'santragachi', name: 'Santragachi', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.5819, longitude: 88.2827 }, radiusKm: 3.5, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['santragachi junction', 'ramrajatala', 'bakultala'] },
  { slug: 'howrah-maidan', name: 'Howrah Maidan', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.5835, longitude: 88.3292 }, radiusKm: 2.5, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['howrah maidan metro', 'howrah station'] },
  { slug: 'salkia', name: 'Salkia', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6033, longitude: 88.3484 }, radiusKm: 2.5, adjacentZones: ['CENTRAL_KOLKATA', 'NORTH_KOLKATA'], aliases: ['salkia howrah', 'ghusuri'] },
  { slug: 'dasnagar', name: 'Dasnagar', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.5998, longitude: 88.3089 }, radiusKm: 2.8, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['dasnagar howrah', 'shanpur'] },
  { slug: 'kona-expressway', name: 'Kona Expressway / Salap', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6085, longitude: 88.2775 }, radiusKm: 3.8, adjacentZones: ['CENTRAL_KOLKATA'], aliases: ['kona expressway', 'salap', 'salap more', 'nibra'] },
  { slug: 'liluah', name: 'Liluah', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6203, longitude: 88.3422 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA', 'CENTRAL_KOLKATA'], aliases: ['belgachia howrah', 'patrapara', 'liluah station'] },
  { slug: 'belur', name: 'Belur', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6326, longitude: 88.3563 }, radiusKm: 2.5, adjacentZones: ['NORTH_KOLKATA'], aliases: ['belur math'] },
  { slug: 'bally', name: 'Bally', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6512, longitude: 88.3446 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['bally halt', 'bally halts', 'ballyghat'] },
  { slug: 'uluberia', name: 'Uluberia', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.4744, longitude: 88.1003 }, radiusKm: 5.0, adjacentZones: [], aliases: ['uluberia howrah', 'nh 16 uluberia'] },
  { slug: 'hooghly', name: 'Hooghly', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.72, longitude: 88.32 }, radiusKm: 8.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['hooghly district'] },
  { slug: 'uttarpara', name: 'Uttarpara', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6685, longitude: 88.3474 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['uttarpara kotrung', 'makhla'] },
  { slug: 'konnagar', name: 'Konnagar', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.7032, longitude: 88.3185 }, radiusKm: 3.5, adjacentZones: ['NORTH_KOLKATA'], aliases: ['gt road konnagar', 'nabagram konnagar'] },
  { slug: 'hindmotor', name: 'Hindmotor', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6889, longitude: 88.3408 }, radiusKm: 2.8, adjacentZones: ['NORTH_KOLKATA'], aliases: ['hindmotor station', 'bhadrakali'] },
  { slug: 'rishra', name: 'Rishra', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.7165, longitude: 88.3522 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['rishra station', 'bangur park'] },
  { slug: 'serampore', name: 'Serampore', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.7521, longitude: 88.3422 }, radiusKm: 3.5, adjacentZones: ['NORTH_KOLKATA'], aliases: ['sreerampore', 'serampore college'] },
  { slug: 'sheoraphuli', name: 'Sheoraphuli', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.7717, longitude: 88.3249 }, radiusKm: 2.8, adjacentZones: ['NORTH_KOLKATA'], aliases: ['seoraphuli', 'sheoraphuli junction'] },
  { slug: 'baidyabati', name: 'Baidyabati', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.7905, longitude: 88.3264 }, radiusKm: 3.2, adjacentZones: ['NORTH_KOLKATA'], aliases: ['baidyabati hooghly'] },
  { slug: 'bhadreswar', name: 'Bhadreswar', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.8287, longitude: 88.3523 }, radiusKm: 3.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['bhadreswar hooghly'] },
  { slug: 'champdani', name: 'Champdani', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.8065, longitude: 88.3439 }, radiusKm: 2.8, adjacentZones: ['NORTH_KOLKATA'], aliases: ['champdani hooghly', 'angus'] },
  { slug: 'chandannagar', name: 'Chandannagar', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.8671, longitude: 88.3674 }, radiusKm: 4.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['chandernagore', 'mankundu'] },
  { slug: 'chinsurah', name: 'Chinsurah', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.8935, longitude: 88.3879 }, radiusKm: 4.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['chuchura', 'hooghly ghat'] },
  { slug: 'bandel', name: 'Bandel', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.9225, longitude: 88.3788 }, radiusKm: 3.8, adjacentZones: ['NORTH_KOLKATA'], aliases: ['bandel junction', 'bandel hooghly'] },
  { slug: 'dankuni', name: 'Dankuni', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.6716, longitude: 88.2932 }, radiusKm: 4.5, adjacentZones: ['NORTH_KOLKATA'], aliases: ['dankuni junction', 'durgapur expressway'] },
  { slug: 'mogra', name: 'Mogra', zone: 'WEST_HOWRAH_HOOGHLY', center: { latitude: 22.9879, longitude: 88.3728 }, radiusKm: 4.0, adjacentZones: ['NORTH_KOLKATA'], aliases: ['magra', 'mogra hooghly'] },
];

const corridorRegistry = new Map<string, GeographicCorridorDefinition>(
  INITIAL_KOLKATA_CORRIDORS.map(c => [c.slug, c])
);

export function getRegisteredCorridors(): GeographicCorridorDefinition[] {
  return Array.from(corridorRegistry.values());
}

/**
 * Allows introducing new geographic corridors dynamically without code restructuring.
 */
export function registerGeographicCorridor(corridor: GeographicCorridorDefinition): void {
  corridorRegistry.set(corridor.slug.toLowerCase().trim(), {
    ...corridor,
    slug: corridor.slug.toLowerCase().trim(),
  });
}

function normalizeCorridorText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[_/\-,().]+/g, ' ')
    .replace(/\baction\s+area\s+iii\s*b\b/g, 'action area 3b')
    .replace(/\baction\s+area\s+3\s*b\b/g, 'action area 3b')
    .replace(/\baction\s+area\s+i\s*d\b/g, 'action area 1d')
    .replace(/\baction\s+area\s+1\s*d\b/g, 'action area 1d')
    .replace(/\baction\s+area\s+iii\b/g, 'action area 3')
    .replace(/\baction\s+area\s+ii\b/g, 'action area 2')
    .replace(/\baction\s+area\s+i\b/g, 'action area 1')
    .replace(/\baa\s*iii\s*b\b/g, 'action area 3b')
    .replace(/\baa\s*iii\b/g, 'action area 3')
    .replace(/\baa\s*ii\b/g, 'action area 2')
    .replace(/\baa\s*i\b/g, 'action area 1')
    .replace(/\baa\s*3b\b/g, 'action area 3b')
    .replace(/\baa\s*3\b/g, 'action area 3')
    .replace(/\baa\s*2\b/g, 'action area 2')
    .replace(/\baa\s*1\b/g, 'action area 1')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegexLiteral(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolves the closest matching geographic corridor using exact slug/name checks,
 * longest-first whole-token alias matching (preventing garia/gariahat or bally/ballygunge collisions),
 * and coordinate distance fallback.
 */
export function resolveGeographicCorridor(input: {
  latitude?: number | null;
  longitude?: number | null;
  localityHint?: string | null;
}): GeographicCorridorDefinition | null {
  const rawHint = (input.localityHint || '').toLowerCase().trim();
  const normalizedHint = normalizeCorridorText(rawHint);

  if (rawHint || normalizedHint) {
    // 1. Exact slug or exact name match
    for (const corridor of corridorRegistry.values()) {
      const slugNorm = normalizeCorridorText(corridor.slug);
      const nameNorm = normalizeCorridorText(corridor.name);
      if (
        corridor.slug === rawHint ||
        corridor.name.toLowerCase() === rawHint ||
        slugNorm === normalizedHint ||
        nameNorm === normalizedHint
      ) {
        return corridor;
      }
    }

    // 2. Longest-first whole-word / token-boundary match across corridor names, slugs & aliases
    const candidates: Array<{ term: string; corridor: GeographicCorridorDefinition }> = [];
    for (const corridor of corridorRegistry.values()) {
      candidates.push({ term: normalizeCorridorText(corridor.slug), corridor });
      candidates.push({ term: normalizeCorridorText(corridor.name), corridor });
      for (const alias of corridor.aliases) {
        const normAlias = normalizeCorridorText(alias);
        if (normAlias) {
          candidates.push({ term: normAlias, corridor });
        }
      }
    }
    candidates.sort((a, b) => b.term.length - a.term.length);

    for (const candidate of candidates) {
      if (!candidate.term) continue;
      const boundaryRegex = new RegExp(`(?:^|\\s)${escapeRegexLiteral(candidate.term)}(?:$|\\s)`);
      if (boundaryRegex.test(normalizedHint)) {
        return candidate.corridor;
      }
    }
  }

  if (
    isValidCoordinate(input.latitude, input.longitude) &&
    input.latitude !== null &&
    input.latitude !== undefined &&
    input.longitude !== null &&
    input.longitude !== undefined
  ) {
    let best: GeographicCorridorDefinition | null = null;
    let bestDist = Infinity;
    for (const corridor of corridorRegistry.values()) {
      const dist = calculateGeodesicDistanceKm(
        { latitude: input.latitude, longitude: input.longitude },
        corridor.center
      );
      if (dist !== null && dist < bestDist) {
        bestDist = dist;
        best = corridor;
      }
    }
    if (best && bestDist <= Math.max(best.radiusKm * 1.5, 12)) {
      return best;
    }
  }

  return null;
}

export interface HooghlyBridgeInfo {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  connects: string;
}

export const HOOGHLY_BRIDGES_CATALOG: HooghlyBridgeInfo[] = [
  {
    id: 'vidyasagar-setu',
    name: 'Vidyasagar Setu (Second Hooghly Bridge)',
    latitude: 22.5574,
    longitude: 88.3282,
    connects: 'Central/South Kolkata ↔ Shibpur / Howrah',
  },
  {
    id: 'rabindra-setu',
    name: 'Rabindra Setu (Howrah Bridge)',
    latitude: 22.5851,
    longitude: 88.3468,
    connects: 'Central Kolkata ↔ Howrah Station',
  },
  {
    id: 'vivekananda-setu',
    name: 'Vivekananda Setu',
    latitude: 22.6531,
    longitude: 88.3596,
    connects: 'Dakshineswar ↔ Bally',
  },
  {
    id: 'nivedita-setu',
    name: 'Nivedita Setu',
    latitude: 22.6539,
    longitude: 88.3591,
    connects: 'Dakshineswar / Belghoria Expy ↔ Bally / Dankuni',
  },
  {
    id: 'sampreeti-jubilee-setu',
    name: 'Sampreeti Bridge',
    latitude: 22.9058,
    longitude: 88.4044,
    connects: 'Naihati ↔ Bandel / Hooghly',
  },
  {
    id: 'ishwar-gupta-setu',
    name: 'Ishwar Gupta Setu',
    latitude: 22.9718,
    longitude: 88.4141,
    connects: 'Kalyani ↔ Bansberia / Chinsurah',
  },
];

const HOOGHLY_CENTERLINE_NODES: Array<{ lat: number; lng: number }> = [
  { lat: 22.35, lng: 88.14 },
  { lat: 22.48, lng: 88.24 },
  { lat: 22.54, lng: 88.32 },
  { lat: 22.585, lng: 88.345 },
  { lat: 22.653, lng: 88.359 },
  { lat: 22.74, lng: 88.355 },
  { lat: 22.87, lng: 88.395 },
  { lat: 22.97, lng: 88.414 },
  { lat: 23.08, lng: 88.4 },
];

export function estimateHooghlyCenterlineLongitude(latitude: number): number {
  const nodes = HOOGHLY_CENTERLINE_NODES;
  if (latitude <= nodes[0].lat) return nodes[0].lng;
  if (latitude >= nodes[nodes.length - 1].lat) return nodes[nodes.length - 1].lng;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    if (latitude >= a.lat && latitude <= b.lat) {
      const t = (latitude - a.lat) / (b.lat - a.lat);
      return a.lng + t * (b.lng - a.lng);
    }
  }
  return nodes[3].lng;
}

export interface HooghlyRiverCrossingResult {
  crossesRiver: boolean;
  originBank: 'EAST_BANK' | 'WEST_BANK' | 'OUTSIDE_RIVER_CORRIDOR';
  destinationBank: 'EAST_BANK' | 'WEST_BANK' | 'OUTSIDE_RIVER_CORRIDOR';
  nearestBridge: HooghlyBridgeInfo | null;
  disclosure: string | null;
}

function classifyHooghlyBank(pt: {
  latitude: number;
  longitude: number;
}): 'EAST_BANK' | 'WEST_BANK' | 'OUTSIDE_RIVER_CORRIDOR' {
  if (pt.latitude < 22.35 || pt.latitude > 23.08 || pt.longitude < 88.08 || pt.longitude > 88.72) {
    return 'OUTSIDE_RIVER_CORRIDOR';
  }
  const centerLng = estimateHooghlyCenterlineLongitude(pt.latitude);
  // 0.0025 deg (~250m) buffer around centerline prevents riverfront piers false-triggering
  if (pt.longitude > centerLng + 0.0025) return 'EAST_BANK';
  if (pt.longitude < centerLng - 0.0025) return 'WEST_BANK';
  return 'OUTSIDE_RIVER_CORRIDOR';
}

/**
 * Deterministically detects whether an origin-destination pair lies on opposite banks
 * of the Hooghly River (Kolkata East Bank vs Howrah/Hooghly West Bank) and returns
 * an explicit bridge-crossing disclosure note for straight-line geodesic displays.
 */
export function detectHooghlyRiverCrossing(
  origin?: { latitude?: number | null; longitude?: number | null } | null,
  destination?: { latitude?: number | null; longitude?: number | null } | null
): HooghlyRiverCrossingResult {
  if (
    !origin ||
    !destination ||
    !isValidCoordinate(origin.latitude, origin.longitude) ||
    !isValidCoordinate(destination.latitude, destination.longitude) ||
    origin.latitude == null ||
    origin.longitude == null ||
    destination.latitude == null ||
    destination.longitude == null
  ) {
    return {
      crossesRiver: false,
      originBank: 'OUTSIDE_RIVER_CORRIDOR',
      destinationBank: 'OUTSIDE_RIVER_CORRIDOR',
      nearestBridge: null,
      disclosure: null,
    };
  }

  const originBank = classifyHooghlyBank({
    latitude: origin.latitude,
    longitude: origin.longitude,
  });
  const destinationBank = classifyHooghlyBank({
    latitude: destination.latitude,
    longitude: destination.longitude,
  });

  if (
    originBank === 'OUTSIDE_RIVER_CORRIDOR' ||
    destinationBank === 'OUTSIDE_RIVER_CORRIDOR' ||
    originBank === destinationBank
  ) {
    return {
      crossesRiver: false,
      originBank,
      destinationBank,
      nearestBridge: null,
      disclosure: null,
    };
  }

  const midPoint = {
    latitude: (origin.latitude + destination.latitude) / 2,
    longitude: (origin.longitude + destination.longitude) / 2,
  };

  let nearestBridge = HOOGHLY_BRIDGES_CATALOG[0];
  let bestDist = Infinity;
  for (const bridge of HOOGHLY_BRIDGES_CATALOG) {
    const d = calculateGeodesicDistanceKm(midPoint, bridge);
    if (d !== null && d < bestDist) {
      bestDist = d;
      nearestBridge = bridge;
    }
  }

  return {
    crossesRiver: true,
    originBank,
    destinationBank,
    nearestBridge,
    disclosure: `Crosses the Hooghly River (nearest crossing: ${nearestBridge.name}); road route distance is significantly longer than straight-line distance.`,
  };
}

/**
 * Known operational-status & importance overrides for existing legacy `places` rows
 * prior to the schema migration adding persistent `operational_status` / `importance_tier` columns.
 * Ensures under-construction infrastructure (e.g. Chinar Park Metro Station on Orange Line Phase 2)
 * is NEVER mislabelled as an operational metro station.
 */
const KNOWN_POI_GOVERNANCE_OVERRIDES: Record<
  string,
  {
    operationalStatus: PlaceOperationalStatus;
    importanceTier: PlaceImportanceTier;
    sourceProvider: PlaceSourceProvider;
    note: string;
  }
> = {
  'chinar park metro station': {
    operationalStatus: 'UNDER_CONSTRUCTION',
    importanceTier: 'PRIMARY',
    sourceProvider: 'OFFICIAL_TRANSIT',
    note: 'Kolkata Metro Orange Line (Line 6) Airport corridor extension — under construction.',
  },
  'netaji subhash chandra bose international airport (ccu)': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'OFFICIAL_TRANSIT',
    note: 'Primary international aviation hub for Greater Kolkata.',
  },
  'salt lake sector v metro station': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'OFFICIAL_TRANSIT',
    note: 'Operational Kolkata Metro Green Line (East-West) terminus.',
  },
  'tata medical center': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'OFFICIAL_INSTITUTION',
    note: 'Tertiary oncology research hospital in New Town.',
  },
  'apollo multispeciality hospitals': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'OFFICIAL_INSTITUTION',
    note: 'Major multispeciality hospital near EM Bypass / Phoolbagan.',
  },
  'ecospace business park': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'LEGACY_SEED',
    note: 'Major IT/commercial park in New Town Action Area II (legacy seed; entrance pending admin review).',
  },
  'dlf it park new town': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'LEGACY_SEED',
    note: 'Major IT hub in New Town Action Area I (legacy seed; DLF 1 vs DLF 2 identity pending admin review).',
  },
  'tcs gitanjali park sez': {
    operationalStatus: 'OPERATIONAL',
    importanceTier: 'MAJOR_HUB',
    sourceProvider: 'LEGACY_SEED',
    note: 'Major IT SEZ campus in New Town Action Area II (legacy seed; entrance pending admin review).',
  },
};

/**
 * Canonical POI enum normalizers — deterministically map legacy values while
 * ensuring only valid canonical enum values are emitted at runtime or persisted.
 */
export function normalizePlaceImportanceTier(raw: unknown): PlaceImportanceTier | undefined {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim().toUpperCase();
  if (val === 'MAJOR_HUB' || val === 'PRIMARY' || val === 'LOCAL') return val;
  if (val === 'PRIMARY_HUB' || val === 'MAJOR') return 'MAJOR_HUB';
  if (val === 'STANDARD') return 'PRIMARY';
  if (val === 'NEIGHBOURHOOD' || val === 'NEIGHBORHOOD') return 'LOCAL';
  return undefined;
}

export function normalizePlaceSourceProvider(raw: unknown): PlaceSourceProvider | undefined {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim().toUpperCase();
  if (
    val === 'OPENSTREETMAP_OVERPASS' ||
    val === 'OFFICIAL_TRANSIT' ||
    val === 'OFFICIAL_INSTITUTION' ||
    val === 'CURATED_VERIFIED' ||
    val === 'LEGACY_SEED'
  ) {
    return val;
  }
  if (val === 'OPENSTREETMAP' || val === 'OSM' || val === 'OSM_OVERPASS') return 'OPENSTREETMAP_OVERPASS';
  if (val === 'MANUAL_VERIFIED' || val === 'ADMIN_CURATED') return 'CURATED_VERIFIED';
  if (val === 'LEGACY') return 'LEGACY_SEED';
  return undefined;
}

export function normalizePlaceOperationalStatus(raw: unknown): PlaceOperationalStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim().toUpperCase();
  if (
    val === 'OPERATIONAL' ||
    val === 'UNDER_CONSTRUCTION' ||
    val === 'TEMPORARILY_CLOSED' ||
    val === 'PERMANENTLY_CLOSED' ||
    val === 'STATUS_UNKNOWN'
  ) {
    return val;
  }
  return undefined;
}

export function normalizePlaceCoordinatePrecisionStatus(
  raw: unknown
): PlaceCoordinatePrecisionStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim().toUpperCase();
  if (
    (PLACE_COORDINATE_PRECISION_STATUSES as readonly string[]).includes(val)
  ) {
    return val as PlaceCoordinatePrecisionStatus;
  }
  return undefined;
}

/**
 * Resolves a coordinate precision status with a fail-safe legacy fallback.
 * Invalid or missing values NEVER become VERIFIED_ENTRANCE.
 */
export function resolvePlaceCoordinatePrecisionStatus(
  raw: unknown
): PlaceCoordinatePrecisionStatus {
  return (
    normalizePlaceCoordinatePrecisionStatus(raw) ??
    DEFAULT_PLACE_COORDINATE_PRECISION_STATUS
  );
}

/**
 * Determines whether a POI's coordinate precision status permits public nearby discovery.
 * CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW is strictly excluded from public discovery.
 */
export function isPlaceCoordinatePrecisionPublicEligible(
  status: PlaceCoordinatePrecisionStatus | string | null | undefined
): boolean {
  const resolved = resolvePlaceCoordinatePrecisionStatus(status);
  return resolved !== 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW';
}

/**
 * Determines whether a POI's coordinate precision status permits Tier 1 / Tier 2 routing
 * and external driving directions (with appropriate precision disclosures).
 * CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW is strictly blocked from routing and external directions.
 */
export function isPlaceCoordinatePrecisionRoutable(
  status: PlaceCoordinatePrecisionStatus | string | null | undefined
): boolean {
  const resolved = resolvePlaceCoordinatePrecisionStatus(status);
  return resolved !== 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW';
}

/**
 * True ONLY when BOTH the project origin AND the POI destination satisfy
 * verified entrance-level precision.
 */
export function isExactEntranceToEntrancePair(
  originLocationStatus: ProjectLocationStatus | string | null | undefined,
  destinationPrecisionStatus: PlaceCoordinatePrecisionStatus | string | null | undefined
): boolean {
  return (
    originLocationStatus === 'VERIFIED_PROJECT_LOCATION' &&
    resolvePlaceCoordinatePrecisionStatus(destinationPrecisionStatus) === 'VERIFIED_ENTRANCE'
  );
}

export interface PlaceCoordinatePrecisionUiMeta {
  status: PlaceCoordinatePrecisionStatus;
  shortLabel: string;
  badgeLabel: string;
  markerSuffix: string;
  routeDisclosure: string | null;
  geodesicDisclosure: string;
  directionsLabel: string;
  directionsTooltip: string;
  allowExternalDirections: boolean;
  allowTier2RouteGeometry: boolean;
  isVerifiedEntrance: boolean;
}

export function getPlaceCoordinatePrecisionMeta(
  rawStatus: PlaceCoordinatePrecisionStatus | string | null | undefined
): PlaceCoordinatePrecisionUiMeta {
  const status = resolvePlaceCoordinatePrecisionStatus(rawStatus);
  switch (status) {
    case 'VERIFIED_ENTRANCE':
      return {
        status,
        shortLabel: 'Verified Entrance',
        badgeLabel: 'Verified Entrance',
        markerSuffix: 'Verified Entrance',
        routeDisclosure: null,
        geodesicDisclosure: 'Straight-line geodesic distance to verified entrance.',
        directionsLabel: 'Directions',
        directionsTooltip: 'Open driving directions to verified entrance',
        allowExternalDirections: true,
        allowTier2RouteGeometry: true,
        isVerifiedEntrance: true,
      };
    case 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE':
      return {
        status,
        shortLabel: 'Facility Reference',
        badgeLabel: 'Facility Reference',
        markerSuffix: 'Facility Reference',
        routeDisclosure:
          'Destination is a facility/campus reference point; actual gate or entrance may differ.',
        geodesicDisclosure:
          'Straight-line distance to facility/campus reference point; actual entrance may differ.',
        directionsLabel: 'Directions (Facility Ref)',
        directionsTooltip:
          'Open driving directions to facility/campus reference (actual entrance may differ)',
        allowExternalDirections: true,
        allowTier2RouteGeometry: true,
        isVerifiedEntrance: false,
      };
    case 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW':
      return {
        status,
        shortLabel: 'Under Review',
        badgeLabel: 'Under Review',
        markerSuffix: 'Under Review',
        routeDisclosure:
          'Destination coordinates are under admin review; road routes and driving directions are disabled.',
        geodesicDisclosure:
          'Destination coordinates are under admin review and excluded from verified distance claims.',
        directionsLabel: 'Directions Unavailable',
        directionsTooltip: 'Driving directions disabled while coordinates are under admin review',
        allowExternalDirections: false,
        allowTier2RouteGeometry: false,
        isVerifiedEntrance: false,
      };
    case 'UNVERIFIED_LEGACY_COORDINATE':
    default:
      return {
        status: 'UNVERIFIED_LEGACY_COORDINATE',
        shortLabel: 'Approximate Reference',
        badgeLabel: 'Approximate Reference',
        markerSuffix: 'Approximate Reference',
        routeDisclosure:
          'Destination coordinate is an approximate unverified reference; actual entrance and route distance may vary.',
        geodesicDisclosure:
          'Straight-line distance to approximate unverified destination reference; actual entrance may vary.',
        directionsLabel: 'Directions (Approx Ref)',
        directionsTooltip:
          'Open driving directions to approximate destination reference (entrance unverified)',
        allowExternalDirections: true,
        allowTier2RouteGeometry: true,
        isVerifiedEntrance: false,
      };
  }
}

/**
 * Enriches a Place entity with canonical operational status, corridor, importance tier,
 * source provider, and coordinate precision status.
 * Respects explicit DB values when present and NEVER infers VERIFIED_ENTRANCE from
 * is_verified, source_provider, data_provenance, or last_verified_at.
 */
export function enrichPlaceGovernance(place: Place): Place {
  const normalizedName = (place.name || '').trim().toLowerCase();
  const known = KNOWN_POI_GOVERNANCE_OVERRIDES[normalizedName];

  const operationalStatus: PlaceOperationalStatus =
    normalizePlaceOperationalStatus(place.operationalStatus) ??
    known?.operationalStatus ??
    'OPERATIONAL';

  const importanceTier: PlaceImportanceTier =
    normalizePlaceImportanceTier(place.importanceTier) ??
    known?.importanceTier ??
    (place.category === 'AIRPORT' || place.category === 'METRO' ? 'MAJOR_HUB' : 'PRIMARY');

  const sourceProvider: PlaceSourceProvider =
    normalizePlaceSourceProvider(place.sourceProvider) ??
    known?.sourceProvider ??
    'LEGACY_SEED';

  const coordinatePrecisionStatus: PlaceCoordinatePrecisionStatus =
    resolvePlaceCoordinatePrecisionStatus(place.coordinatePrecisionStatus);

  const corridorDef = place.corridor
    ? corridorRegistry.get(place.corridor.toLowerCase()) ??
      resolveGeographicCorridor({ localityHint: place.corridor })
    : resolveGeographicCorridor({
        latitude: place.latitude,
        longitude: place.longitude,
        localityHint: place.locality,
      });

  return {
    ...place,
    corridor: corridorDef?.slug ?? (place.corridor ? place.corridor.toLowerCase().trim() : null),
    operationalStatus,
    importanceTier,
    sourceProvider,
    coordinatePrecisionStatus,
  };
}

/**
 * Strict eligibility filter for public trusted nearby discovery (Workstream 2 — Part 4.5 + Stage 1.2):
 * Unverified, under-construction, closed, or candidate-under-review places MUST NOT appear
 * as public operational destinations.
 */
export function isEligibleOperationalPlace(place: Place): boolean {
  const enriched = enrichPlaceGovernance(place);
  if (!enriched.isVerified) return false;
  if (!isValidCoordinate(enriched.latitude, enriched.longitude)) return false;
  if (enriched.operationalStatus !== 'OPERATIONAL') return false;
  return isPlaceCoordinatePrecisionPublicEligible(enriched.coordinatePrecisionStatus);
}

/**
 * Evaluates corridor compatibility between an origin and a candidate POI.
 * Prevents suburban local POIs (schools, malls, clinics) from leaking across disconnected zones.
 */
export function evaluateLocalityRelevance(params: {
  originCorridor: GeographicCorridorDefinition | null;
  placeCorridor: GeographicCorridorDefinition | null;
  category: PlaceCategory;
  distanceKm: number;
  policy: CategoryDiscoveryPolicy;
}): {
  allowed: boolean;
  relevance: 'SAME_CORRIDOR' | 'ADJACENT_CORRIDOR' | 'REGIONAL_HUB';
  scoreBonus: number;
} {
  const { originCorridor, placeCorridor, category, distanceKm, policy } = params;

  // Regional aviation hub is always evaluated within its configured regional radius (35 km)
  if (category === 'AIRPORT') {
    return {
      allowed: distanceKm <= policy.maxRadiusKm,
      relevance: 'REGIONAL_HUB',
      scoreBonus: 0,
    };
  }

  // Enforce hard category maximum radius
  if (distanceKm > policy.maxRadiusKm) {
    return { allowed: false, relevance: 'REGIONAL_HUB', scoreBonus: -100 };
  }

  // Within preferred local radius, always allow regardless of administrative corridor boundary
  if (distanceKm <= policy.preferredRadiusKm) {
    const sameZone =
      originCorridor && placeCorridor && originCorridor.zone === placeCorridor.zone;
    return {
      allowed: true,
      relevance: sameZone ? 'SAME_CORRIDOR' : 'ADJACENT_CORRIDOR',
      scoreBonus: sameZone ? 2.0 : 0.8,
    };
  }

  // Between preferredRadiusKm and maxRadiusKm (e.g. 5–8 km):
  // Only allow if same corridor zone or explicitly adjacent zone, preventing cross-city spillover
  if (originCorridor && placeCorridor) {
    if (originCorridor.zone === placeCorridor.zone) {
      return { allowed: true, relevance: 'SAME_CORRIDOR', scoreBonus: 1.2 };
    }
    if (originCorridor.adjacentZones.includes(placeCorridor.zone)) {
      // For strictly local categories (RETAIL, EDUCATION, DAILY_CONVENIENCE), cap adjacent-zone spillover tighter
      if (
        (category === 'RETAIL' || category === 'EDUCATION' || category === 'DAILY_CONVENIENCE') &&
        distanceKm > policy.preferredRadiusKm + 1.5
      ) {
        return { allowed: false, relevance: 'ADJACENT_CORRIDOR', scoreBonus: -10 };
      }
      return { allowed: true, relevance: 'ADJACENT_CORRIDOR', scoreBonus: 0.2 };
    }
    // Disconnected corridor beyond preferred radius (e.g. Central Kolkata / Entally -> New Town / Rajarhat)
    return { allowed: false, relevance: 'REGIONAL_HUB', scoreBonus: -50 };
  }

  return { allowed: true, relevance: 'ADJACENT_CORRIDOR', scoreBonus: 0 };
}

export interface PoiValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const VALID_PLACE_CATEGORIES = new Set<string>(Object.keys(PLACE_CATEGORY_REGISTRY));
const VALID_OPERATIONAL_STATUSES = new Set<PlaceOperationalStatus>([
  'OPERATIONAL',
  'UNDER_CONSTRUCTION',
  'TEMPORARILY_CLOSED',
  'PERMANENTLY_CLOSED',
  'STATUS_UNKNOWN',
]);

/**
 * Validates POI payload before storage or admin approval (Workstream 2 — Part 4.5).
 */
export function validatePoiInput(input: {
  name?: string | null;
  category?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  operationalStatus?: string | null;
  city?: string | null;
}): PoiValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.name || input.name.trim().length < 2) {
    errors.push('Place name must be at least 2 characters.');
  }

  const cat = (input.category || '').toUpperCase();
  if (!VALID_PLACE_CATEGORIES.has(cat)) {
    errors.push(`Unsupported POI category '${input.category || ''}'.`);
  }

  if (!isValidCoordinate(input.latitude, input.longitude)) {
    errors.push('Valid finite non-zero latitude and longitude are required.');
  } else if (
    input.latitude !== null &&
    input.latitude !== undefined &&
    input.longitude !== null &&
    input.longitude !== undefined
  ) {
    const cityNorm = (input.city || '').toLowerCase().trim();
    const isKolkataMetroCity =
      cityNorm === 'kolkata' ||
      cityNorm === 'howrah' ||
      cityNorm === 'hooghly' ||
      cityNorm.includes('rajarhat') ||
      cityNorm.includes('bidhannagar');

    if (!isWithinIndiaBounds(input.latitude, input.longitude)) {
      warnings.push('POI coordinates fall outside standard Indian geographic bounds.');
    } else if (
      isKolkataMetroCity &&
      (input.latitude < 22.15 ||
        input.latitude > 23.1 ||
        input.longitude < 88.0 ||
        input.longitude > 88.85)
    ) {
      warnings.push('POI coordinates fall outside Greater Kolkata metro bounds.');
    }
  }

  if (
    input.operationalStatus &&
    !VALID_OPERATIONAL_STATUSES.has(input.operationalStatus as PlaceOperationalStatus)
  ) {
    errors.push(`Invalid operationalStatus '${input.operationalStatus}'.`);
  }

  if (!input.city || input.city.trim().length < 2) {
    errors.push('City is required.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

function normalizePoiTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 1 && !['the', 'of', 'in', 'at', 'kolkata', 'new', 'town'].includes(t))
  );
}

function computeTokenJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export interface PoiDuplicateMatch {
  primaryId: string;
  primaryName: string;
  duplicateId: string;
  duplicateName: string;
  category: PlaceCategory;
  distanceMeters: number;
  nameSimilarity: number;
  reason: string;
}

/**
 * Detects duplicate POIs across a dataset using spatial proximity (<= 200m) + normalized name similarity.
 */
export function detectDuplicatePois(placeList: Place[]): PoiDuplicateMatch[] {
  const duplicates: PoiDuplicateMatch[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < placeList.length; i++) {
    for (let j = i + 1; j < placeList.length; j++) {
      const a = placeList[i];
      const b = placeList[j];
      const pairKey = [a.id, b.id].sort().join('::');
      if (seenPairs.has(pairKey)) continue;

      const exactName = a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
      const distKm = calculateGeodesicDistanceKm(
        { latitude: a.latitude, longitude: a.longitude },
        { latitude: b.latitude, longitude: b.longitude }
      );
      if (distKm === null) continue;
      const distMeters = Math.round(distKm * 1000);

      const sim = exactName
        ? 1
        : computeTokenJaccard(normalizePoiTokens(a.name), normalizePoiTokens(b.name));

      const isSpatialDup =
        a.category === b.category && distMeters <= 200 && (sim >= 0.5 || distMeters <= 35);
      const isExactNameDup = exactName && distMeters <= 1000;

      if (isExactNameDup || isSpatialDup) {
        seenPairs.add(pairKey);
        duplicates.push({
          primaryId: a.id,
          primaryName: a.name,
          duplicateId: b.id,
          duplicateName: b.name,
          category: a.category,
          distanceMeters: distMeters,
          nameSimilarity: Math.round(sim * 100) / 100,
          reason: isExactNameDup
            ? `Exact name match within ${distMeters}m`
            : `Same category (${a.category}) within ${distMeters}m (similarity ${(sim * 100).toFixed(0)}%)`,
        });
      }
    }
  }

  return duplicates;
}

export const MIN_POI_ENTRANCE_PROVENANCE_LENGTH = 10;

export const POI_ENTRANCE_VERIFICATION_ROLES: readonly StaffRole[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'VERIFICATION_EXECUTIVE',
] as const;

/**
 * Returns true only for roles authorized to verify POI entrance coordinates
 * (SUPER_ADMIN, ADMIN, VERIFICATION_EXECUTIVE). CONTENT_MANAGER and
 * PROPERTY_MANAGER are explicitly denied.
 */
export function canVerifyPoiEntrance(role: StaffRole | null | undefined): boolean {
  if (!role) return false;
  return hasCapability(role, 'location.verifyEntrance');
}

/**
 * Returns true for any POI creation with VERIFIED_ENTRANCE or any transition
 * into VERIFIED_ENTRANCE (including VERIFIED_FACILITY_OR_CAMPUS_REFERENCE ->
 * VERIFIED_ENTRANCE, UNVERIFIED_LEGACY_COORDINATE -> VERIFIED_ENTRANCE, and
 * CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW -> VERIFIED_ENTRANCE).
 */
export function requiresPoiEntranceVerificationGovernance(params: {
  mode: 'CREATE' | 'UPDATE';
  previousPrecisionStatus?: PlaceCoordinatePrecisionStatus | null;
  nextPrecisionStatus?: PlaceCoordinatePrecisionStatus | null;
}): boolean {
  if (params.nextPrecisionStatus !== 'VERIFIED_ENTRANCE') {
    return false;
  }
  if (params.mode === 'CREATE') {
    return true;
  }
  const previous = resolvePlaceCoordinatePrecisionStatus(params.previousPrecisionStatus);
  return previous !== 'VERIFIED_ENTRANCE';
}

export interface PoiEntrancePromotionValidationResult {
  valid: boolean;
  isEntranceVerification: boolean;
  status?: number;
  error?: 'FORBIDDEN' | 'VALIDATION_ERROR';
  message?: string;
}

/**
 * Enforces server-side governance for every transition to VERIFIED_ENTRANCE:
 * 1. Authorized role (SUPER_ADMIN, ADMIN, VERIFICATION_EXECUTIVE only)
 * 2. Explicit server-side confirmation (`confirmVerifiedEntrance === true`)
 * 3. Non-empty provenance/evidence note (>= 10 characters)
 */
export function validatePoiEntrancePromotion(params: {
  mode: 'CREATE' | 'UPDATE';
  actorRole: StaffRole | null | undefined;
  previousPrecisionStatus?: PlaceCoordinatePrecisionStatus | null;
  nextPrecisionStatus?: PlaceCoordinatePrecisionStatus | null;
  confirmVerifiedEntrance?: boolean;
  dataProvenance?: string | null;
}): PoiEntrancePromotionValidationResult {
  const isEntranceVerification = requiresPoiEntranceVerificationGovernance({
    mode: params.mode,
    previousPrecisionStatus: params.previousPrecisionStatus,
    nextPrecisionStatus: params.nextPrecisionStatus,
  });

  if (!isEntranceVerification) {
    return { valid: true, isEntranceVerification: false };
  }

  if (!canVerifyPoiEntrance(params.actorRole)) {
    return {
      valid: false,
      isEntranceVerification: true,
      status: 403,
      error: 'FORBIDDEN',
      message: `Role '${params.actorRole || 'UNKNOWN'}' is not authorized to verify POI entrance coordinates. Only SUPER_ADMIN, ADMIN, and VERIFICATION_EXECUTIVE may mark a POI as VERIFIED_ENTRANCE.`,
    };
  }

  if (params.confirmVerifiedEntrance !== true) {
    return {
      valid: false,
      isEntranceVerification: true,
      status: 400,
      error: 'VALIDATION_ERROR',
      message:
        'Explicit confirmation (confirmVerifiedEntrance: true) is required for every transition to VERIFIED_ENTRANCE.',
    };
  }

  const trimmedProvenance =
    typeof params.dataProvenance === 'string' ? params.dataProvenance.trim() : '';
  if (trimmedProvenance.length < MIN_POI_ENTRANCE_PROVENANCE_LENGTH) {
    return {
      valid: false,
      isEntranceVerification: true,
      status: 400,
      error: 'VALIDATION_ERROR',
      message: `Non-empty provenance/evidence information of at least ${MIN_POI_ENTRANCE_PROVENANCE_LENGTH} characters is required before marking a POI as VERIFIED_ENTRANCE.`,
    };
  }

  return { valid: true, isEntranceVerification: true };
}

