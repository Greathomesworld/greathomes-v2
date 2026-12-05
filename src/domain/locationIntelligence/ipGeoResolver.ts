import type { ResolvedIpGeo } from './entities.ts';
import { validateCoordinates } from './geoMath.ts';
import {
  hasVerifiedCloudflareProvenance,
  hasVerifiedVercelProvenance,
  normalizeAndValidateIp,
} from '../../lib/requestContext.ts';

const COUNTRY_NAME_MAP: Record<string, string> = {
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  AE: 'United Arab Emirates',
  SG: 'Singapore',
  AU: 'Australia',
  CA: 'Canada',
  DE: 'Germany',
  FR: 'France',
  JP: 'Japan',
  NL: 'Netherlands',
  CH: 'Switzerland',
  BD: 'Bangladesh',
  NP: 'Nepal',
  QA: 'Qatar',
  SA: 'Saudi Arabia',
};

const INDIA_REGION_MAP: Record<string, string> = {
  WB: 'West Bengal',
  MH: 'Maharashtra',
  KA: 'Karnataka',
  DL: 'Delhi',
  TN: 'Tamil Nadu',
  TG: 'Telangana',
  TS: 'Telangana',
  UP: 'Uttar Pradesh',
  GJ: 'Gujarat',
  HR: 'Haryana',
  RJ: 'Rajasthan',
  KL: 'Kerala',
  PB: 'Punjab',
  OR: 'Odisha',
  OD: 'Odisha',
  JH: 'Jharkhand',
  BR: 'Bihar',
  AS: 'Assam',
  MP: 'Madhya Pradesh',
};

/**
 * Deterministic local offline GeoIP prefix table for zero-external-API fallback.
 * Covers known regional ISP/edge prefixes & deterministic test subnets without ever
 * making outbound HTTP calls to third-party IP geolocation APIs.
 */
const LOCAL_IPV4_PREFIX_FALLBACK: Array<{
  prefix: string;
  countryCode: string;
  regionCode: string;
  regionName: string;
  city: string;
  timezone: string;
  latitude: number;
  longitude: number;
}> = [
  // Kolkata / West Bengal regional prefixes
  {
    prefix: '117.194.',
    countryCode: 'IN',
    regionCode: 'WB',
    regionName: 'West Bengal',
    city: 'Kolkata',
    timezone: 'Asia/Kolkata',
    latitude: 22.5726,
    longitude: 88.3639,
  },
  {
    prefix: '103.21.124.',
    countryCode: 'IN',
    regionCode: 'WB',
    regionName: 'West Bengal',
    city: 'Kolkata',
    timezone: 'Asia/Kolkata',
    latitude: 22.5726,
    longitude: 88.3639,
  },
  {
    prefix: '122.163.',
    countryCode: 'IN',
    regionCode: 'WB',
    regionName: 'West Bengal',
    city: 'Kolkata',
    timezone: 'Asia/Kolkata',
    latitude: 22.5726,
    longitude: 88.3639,
  },
  // Bengaluru / Karnataka
  {
    prefix: '106.51.',
    countryCode: 'IN',
    regionCode: 'KA',
    regionName: 'Karnataka',
    city: 'Bengaluru',
    timezone: 'Asia/Kolkata',
    latitude: 12.9716,
    longitude: 77.5946,
  },
  // Mumbai / Maharashtra
  {
    prefix: '49.36.',
    countryCode: 'IN',
    regionCode: 'MH',
    regionName: 'Maharashtra',
    city: 'Mumbai',
    timezone: 'Asia/Kolkata',
    latitude: 19.0760,
    longitude: 72.8777,
  },
  // Delhi NCR
  {
    prefix: '182.68.',
    countryCode: 'IN',
    regionCode: 'DL',
    regionName: 'Delhi',
    city: 'New Delhi',
    timezone: 'Asia/Kolkata',
    latitude: 28.6139,
    longitude: 77.2090,
  },
];

function sanitizeGeoHeaderText(raw: string | null, maxLength = 80): string | null {
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const cleaned = decoded
    .replace(/[\r\n\t<>'"`;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

function sanitizeCountryCode(raw: string | null): string | null {
  const cleaned = sanitizeGeoHeaderText(raw, 8);
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper) || upper === 'XX' || upper === 'T1') {
    return null;
  }
  return upper;
}

function resolveCountryName(code: string | null): string | null {
  if (!code) return null;
  if (COUNTRY_NAME_MAP[code]) return COUNTRY_NAME_MAP[code];
  try {
    const display = new Intl.DisplayNames(['en'], { type: 'region' });
    return display.of(code) || code;
  } catch {
    return code;
  }
}

function resolveRegionName(countryCode: string | null, regionCode: string | null, rawRegionName: string | null): string | null {
  if (rawRegionName) return rawRegionName;
  if (countryCode === 'IN' && regionCode) {
    return INDIA_REGION_MAP[regionCode.toUpperCase()] || regionCode.toUpperCase();
  }
  return regionCode;
}

export function isPrivateOrLoopbackIp(ip: string | null | undefined): boolean {
  if (!ip) return true;
  const normalized = normalizeAndValidateIp(ip);
  if (!normalized) return true;

  if (
    normalized === '::1' ||
    normalized === '127.0.0.1' ||
    normalized.startsWith('127.') ||
    normalized.startsWith('10.') ||
    normalized.startsWith('192.168.') ||
    normalized.startsWith('169.254.') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80:')
  ) {
    return true;
  }

  // 172.16.0.0/12
  if (normalized.startsWith('172.')) {
    const parts = normalized.split('.');
    const second = Number.parseInt(parts[1] || '', 10);
    if (second >= 16 && second <= 31) return true;
  }

  return false;
}

/**
 * Resolves approximate IP-derived visitor origin strictly from:
 *   1. Vercel Edge geolocation headers (`x-vercel-ip-*`)
 *   2. Cloudflare Edge geolocation headers (`cf-ip*`, `cf-region*`, `cf-timezone`)
 *   3. Local offline CIDR/prefix table (zero external network API calls!)
 *
 * Never stores, returns, or logs raw IP addresses.
 */
export function resolveIpOriginFromRequest(
  headers: Headers,
  clientIp?: string | null
): ResolvedIpGeo | null {
  // 1. Vercel Edge Geo Headers — strictly gated on verified Vercel ingress provenance
  if (hasVerifiedVercelProvenance(headers)) {
    const vercelCountry = sanitizeCountryCode(headers.get('x-vercel-ip-country'));
    const vercelRegionCode = sanitizeGeoHeaderText(headers.get('x-vercel-ip-country-region'), 16);
    const vercelCity = sanitizeGeoHeaderText(headers.get('x-vercel-ip-city'), 80);
    const vercelTimezone = sanitizeGeoHeaderText(headers.get('x-vercel-ip-timezone'), 64);
    const vercelPostal = sanitizeGeoHeaderText(headers.get('x-vercel-ip-postal-code'), 24);
    const vercelCoord = validateCoordinates(
      headers.get('x-vercel-ip-latitude'),
      headers.get('x-vercel-ip-longitude')
    );

    if (vercelCountry || vercelCity) {
      return {
        sourceType: 'IP_EDGE',
        sourceHeader: 'vercel-edge',
        countryCode: vercelCountry,
        countryName: resolveCountryName(vercelCountry),
        regionCode: vercelRegionCode,
        regionName: resolveRegionName(vercelCountry, vercelRegionCode, null),
        city: vercelCity,
        postalCode: vercelPostal,
        timezone: vercelTimezone,
        approxLatitude: vercelCoord?.latitude ?? null,
        approxLongitude: vercelCoord?.longitude ?? null,
        isLocalNetwork: false,
      };
    }
  }

  // 2. Cloudflare Edge Geo Headers — strictly gated on verified Cloudflare ingress provenance
  if (hasVerifiedCloudflareProvenance(headers)) {
    const cfCountry = sanitizeCountryCode(headers.get('cf-ipcountry'));
    const cfRegionCode = sanitizeGeoHeaderText(headers.get('cf-region-code'), 16);
    const cfRegionName = sanitizeGeoHeaderText(headers.get('cf-region'), 80);
    const cfCity = sanitizeGeoHeaderText(headers.get('cf-ipcity'), 80);
    const cfTimezone = sanitizeGeoHeaderText(headers.get('cf-timezone'), 64);
    const cfPostal = sanitizeGeoHeaderText(headers.get('cf-postal-code'), 24);
    const cfCoord = validateCoordinates(
      headers.get('cf-iplatitude'),
      headers.get('cf-iplongitude')
    );

    if (cfCountry || cfCity) {
      return {
        sourceType: 'IP_EDGE',
        sourceHeader: 'cloudflare-edge',
        countryCode: cfCountry,
        countryName: resolveCountryName(cfCountry),
        regionCode: cfRegionCode,
        regionName: resolveRegionName(cfCountry, cfRegionCode, cfRegionName),
        city: cfCity,
        postalCode: cfPostal,
        timezone: cfTimezone,
        approxLatitude: cfCoord?.latitude ?? null,
        approxLongitude: cfCoord?.longitude ?? null,
        isLocalNetwork: false,
      };
    }
  }

  // 3. Offline Local Fallback Table (zero outbound external IP API calls)
  const normalizedIp = normalizeAndValidateIp(clientIp);
  if (normalizedIp && !isPrivateOrLoopbackIp(normalizedIp)) {
    const matched = LOCAL_IPV4_PREFIX_FALLBACK.find((entry) =>
      normalizedIp.startsWith(entry.prefix)
    );
    if (matched) {
      return {
        sourceType: 'IP_FALLBACK',
        sourceHeader: 'local-geoip-prefix',
        countryCode: matched.countryCode,
        countryName: resolveCountryName(matched.countryCode),
        regionCode: matched.regionCode,
        regionName: matched.regionName,
        city: matched.city,
        postalCode: null,
        timezone: matched.timezone,
        approxLatitude: matched.latitude,
        approxLongitude: matched.longitude,
        isLocalNetwork: false,
      };
    }
  }

  // Private / loopback / unknown edge origin: never fabricate fake coordinates!
  return {
    sourceType: 'IP_FALLBACK',
    sourceHeader: normalizedIp ? 'local-network' : 'unavailable',
    countryCode: null,
    countryName: null,
    regionCode: null,
    regionName: null,
    city: null,
    postalCode: null,
    timezone: null,
    approxLatitude: null,
    approxLongitude: null,
    isLocalNetwork: true,
  };
}
