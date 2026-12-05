import { parseBhkQueryParamStrict, formatBhkNumber } from '../projects/typology';
import { searchParser } from '../search/searchParser';
import type { SearchIntent } from '../search/searchIntent';
import type { IngestTelemetryEventInput, VisitorEntityType, VisitorEventType } from './entities';

export type CanonicalIntentMode = 'ALL' | 'PROJECTS' | 'BUY' | 'RENT';

export const CANONICAL_INTENT_MODES = ['ALL', 'PROJECTS', 'BUY', 'RENT'] as const;

export const CANONICAL_PROPERTY_TYPES = [
  'APARTMENT',
  'STUDIO',
  'DUPLEX',
  'PENTHOUSE',
  'VILLA',
  'BUNGALOW',
  'INDEPENDENT_HOUSE',
  'PLOT',
  'OTHER',
] as const;

export type CanonicalPropertyType = (typeof CANONICAL_PROPERTY_TYPES)[number];

export const CANONICAL_PROJECT_STAGES = [
  'UPCOMING',
  'NEW_LAUNCH',
  'UNDER_CONSTRUCTION',
  'READY_TO_MOVE',
  'COMPLETED',
  'SOLD_OUT',
] as const;

export type CanonicalProjectStage = (typeof CANONICAL_PROJECT_STAGES)[number];

export const CANONICAL_INVENTORY_TYPES = ['NEW_BOOKING', 'RESALE', 'ALL'] as const;
export type CanonicalInventoryType = (typeof CANONICAL_INVENTORY_TYPES)[number];

export const CANONICAL_FURNISHINGS = [
  'FULLY_FURNISHED',
  'SEMI_FURNISHED',
  'UNFURNISHED',
] as const;
export type CanonicalFurnishing = (typeof CANONICAL_FURNISHINGS)[number];

export type CanonicalNearMeMode = 'GPS' | 'APPROXIMATE';

export interface PublishedLocationCatalogItem {
  id: string;
  slug: string;
  name: string;
  type?: string | null;
  status?: string | null;
  lifecycleStatus?: string | null;
}

export interface PublishedProjectCatalogItem {
  id: string;
  slug: string;
  name: string;
  locationId?: string | null;
  developerId?: string | null;
  status?: string | null;
  propertyType?: string | null;
  lifecycleStatus?: string | null;
  isPublished?: boolean;
}

export interface PublishedDeveloperCatalogItem {
  id: string;
  slug: string;
  name: string;
  status?: string | null;
}

export interface PublishedSearchCatalog {
  locations: PublishedLocationCatalogItem[];
  projects: PublishedProjectCatalogItem[];
  developers: PublishedDeveloperCatalogItem[];
}

const VALID_INTENT_MODE_SET = new Set<string>(CANONICAL_INTENT_MODES);
const VALID_PROPERTY_TYPE_SET = new Set<string>(CANONICAL_PROPERTY_TYPES);
const VALID_STAGE_SET = new Set<string>(CANONICAL_PROJECT_STAGES);
const VALID_INVENTORY_TYPE_SET = new Set<string>(CANONICAL_INVENTORY_TYPES);
const VALID_FURNISHING_SET = new Set<string>(CANONICAL_FURNISHINGS);

const EXCLUDED_ADMIN_LOCATION_TYPES = new Set(['STATE', 'CITY', 'DISTRICT']);

const KNOWN_TEST_DEVELOPER_SLUGS = new Set([
  'neon-dev-1792051107022',
  'neon-dev-1792051200677',
  'neon-dev-1792052686285',
  'neon-dev-1792052286779',
  'discovery-developer',
]);

const MAX_REASONABLE_BUDGET_INR = 10_000_000_000;

/**
 * Non-PII deterministic FNV-1a 64-bit-like hex hash usable synchronously in both browser & Node
 * so raw query text never appears inside clientEventId deduplication keys.
 */
export function hashNonPiiIdentifier(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

function normalizeTokenKey(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase().replace(/[\s-]+/g, '_');
}

export function normalizeIntentMode(
  rawMode?: unknown,
  pagePath?: string | null,
  parsedMode?: CanonicalIntentMode | null
): CanonicalIntentMode {
  const pathLower = (pagePath || '').split('?')[0].toLowerCase().trim();
  if (pathLower === '/buy') return 'BUY';
  if (pathLower === '/rent') return 'RENT';
  if (pathLower === '/projects') return 'PROJECTS';

  const explicit = typeof rawMode === 'string' ? rawMode.trim().toUpperCase() : '';
  if (explicit === 'RESALE') return 'BUY';
  if (explicit === 'RENTAL') return 'RENT';
  if (explicit === 'PROJECT') return 'PROJECTS';
  if (VALID_INTENT_MODE_SET.has(explicit)) {
    return explicit as CanonicalIntentMode;
  }

  if (parsedMode && VALID_INTENT_MODE_SET.has(parsedMode)) {
    return parsedMode;
  }

  if (pathLower.startsWith('/buy/')) return 'BUY';
  if (pathLower.startsWith('/rent/')) return 'RENT';
  if (pathLower.startsWith('/projects/')) return 'PROJECTS';
  return 'ALL';
}

export function normalizeCanonicalBhk(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let str = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!str) return null;
  // Accept legacy display forms like "3 BHK" or "2.5 bhk" while preserving strict 0.5-step validation
  str = str.replace(/\s*(?:bhk|bedrooms?|beds?)$/i, '').trim();
  if (!str) return null;
  const parsed = parseBhkQueryParamStrict(str);
  return parsed.status === 'valid' ? parsed.value : null;
}

export function normalizeCanonicalPropertyType(raw: unknown): CanonicalPropertyType | null {
  const upper = normalizeTokenKey(raw);
  if (!upper) return null;
  if (upper === 'FLAT' || upper === 'FLATS' || upper === 'APARTMENTS') return 'APARTMENT';
  if (upper === 'VILLAS') return 'VILLA';
  if (upper === 'PENTHOUSES') return 'PENTHOUSE';
  if (upper === 'DUPLEXES') return 'DUPLEX';
  if (upper === 'BUNGALOWS') return 'BUNGALOW';
  if (upper === 'PLOTS' || upper === 'LAND') return 'PLOT';
  if (upper === 'STUDIOS') return 'STUDIO';
  if (upper === 'HOUSE' || upper === 'INDEPENDENT') return 'INDEPENDENT_HOUSE';
  if (VALID_PROPERTY_TYPE_SET.has(upper)) {
    return upper as CanonicalPropertyType;
  }
  return null;
}

export function normalizeCanonicalStage(raw: unknown): CanonicalProjectStage | null {
  const upper = normalizeTokenKey(raw);
  if (!upper) return null;
  if (VALID_STAGE_SET.has(upper)) {
    return upper as CanonicalProjectStage;
  }
  return null;
}

export function normalizeCanonicalInventoryType(raw: unknown): CanonicalInventoryType | null {
  const upper = normalizeTokenKey(raw);
  if (!upper) return null;
  if (VALID_INVENTORY_TYPE_SET.has(upper)) {
    return upper as CanonicalInventoryType;
  }
  return null;
}

export function normalizeCanonicalFurnishing(raw: unknown): CanonicalFurnishing | null {
  const upper = normalizeTokenKey(raw);
  if (!upper || upper === 'ALL') return null;
  if (upper === 'FURNISHED') return 'FULLY_FURNISHED';
  if (VALID_FURNISHING_SET.has(upper)) {
    return upper as CanonicalFurnishing;
  }
  return null;
}

export function normalizeBudgetAmount(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim())
        ? Number(raw.trim())
        : NaN;
  if (!Number.isFinite(num) || num <= 0 || num > MAX_REASONABLE_BUDGET_INR) {
    return null;
  }
  return Math.round(num);
}

export function normalizeNearMeMode(raw: unknown): CanonicalNearMeMode | null {
  if (raw === true) return 'GPS';
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'approx' || lower === 'approximate') return 'APPROXIMATE';
  if (lower === 'true' || lower === '1' || lower === 'gps') return 'GPS';
  return null;
}

function isPublishedLocation(loc: PublishedLocationCatalogItem): boolean {
  const locType = String(loc.type || '').toUpperCase();
  if (EXCLUDED_ADMIN_LOCATION_TYPES.has(locType)) return false;
  const status = loc.status || loc.lifecycleStatus;
  return !status || status === 'PUBLISHED';
}

function isPublishedProject(proj: PublishedProjectCatalogItem): boolean {
  const isPub = proj.lifecycleStatus
    ? proj.lifecycleStatus === 'PUBLISHED'
    : proj.isPublished === true;
  if (!isPub || proj.isPublished === false) return false;
  if (/^neon-proj-\d+$/i.test(proj.slug || '')) return false;
  return true;
}

function isPublishedDeveloper(dev: PublishedDeveloperCatalogItem): boolean {
  if (dev.status && dev.status !== 'PUBLISHED') return false;
  const trimmed = (dev.slug || '').trim();
  if (!trimmed) return false;
  if (KNOWN_TEST_DEVELOPER_SLUGS.has(trimmed) || /^neon-dev-\d+$/i.test(trimmed)) {
    return false;
  }
  return true;
}

function slugifyLookupKey(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function resolvePublishedLocationFromCatalog(
  candidates: Array<unknown>,
  locations: PublishedLocationCatalogItem[]
): { id: string; slug: string; name: string } | null {
  if (!Array.isArray(locations) || locations.length === 0) return null;
  const published = locations.filter(isPublishedLocation);
  if (published.length === 0) return null;

  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('[REDACTED_')) continue;
    const lower = trimmed.toLowerCase();
    const asSlug = slugifyLookupKey(trimmed);

    const exact = published.find(
      (l) =>
        l.id === trimmed ||
        l.slug.toLowerCase() === lower ||
        l.name.toLowerCase() === lower ||
        (asSlug && l.slug.toLowerCase() === asSlug)
    );
    if (exact) {
      return { id: exact.id, slug: exact.slug, name: exact.name };
    }
  }
  return null;
}

export function resolvePublishedProjectFromCatalog(
  candidates: Array<unknown>,
  projects: PublishedProjectCatalogItem[]
): { id: string; slug: string; name: string; locationId?: string | null } | null {
  if (!Array.isArray(projects) || projects.length === 0) return null;
  const published = projects.filter(isPublishedProject);
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('[REDACTED_')) continue;
    const lower = trimmed.toLowerCase();
    const exact = published.find(
      (p) => p.id === trimmed || p.slug.toLowerCase() === lower || p.name.toLowerCase() === lower
    );
    if (exact) {
      return { id: exact.id, slug: exact.slug, name: exact.name, locationId: exact.locationId };
    }
  }
  return null;
}

export function resolvePublishedDeveloperFromCatalog(
  candidates: Array<unknown>,
  developers: PublishedDeveloperCatalogItem[]
): { id: string; slug: string; name: string } | null {
  if (!Array.isArray(developers) || developers.length === 0) return null;
  const published = developers.filter(isPublishedDeveloper);
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('[REDACTED_')) continue;
    const lower = trimmed.toLowerCase();
    const exact = published.find(
      (d) => d.id === trimmed || d.slug.toLowerCase() === lower || d.name.toLowerCase() === lower
    );
    if (exact) {
      return { id: exact.id, slug: exact.slug, name: exact.name };
    }
    if (lower.length >= 3) {
      const prefixMatches = published.filter((d) =>
        d.name.toLowerCase().startsWith(`${lower} `)
      );
      if (prefixMatches.length === 1) {
        const match = prefixMatches[0];
        return { id: match.id, slug: match.slug, name: match.name };
      }
    }
  }
  return null;
}

const DISCOVERY_ROUTE_PATHS = new Set(['/projects', '/buy', '/rent', '/locations']);

/**
 * Builds a deterministic route + filter key that ignores pagination (`page`)
 * and normalizes query parameter aliases so both SearchContext -> RouteTelemetryObserver
 * handoff and pagination-without-filter-change deduplicate cleanly.
 */
export function buildCanonicalFilterUrlKey(hrefOrPath: string): string {
  const qIndex = hrefOrPath.indexOf('?');
  const rawPath = qIndex === -1 ? hrefOrPath : hrefOrPath.slice(0, qIndex);
  const hashIndex = qIndex === -1 ? -1 : hrefOrPath.indexOf('#', qIndex);
  const rawSearch =
    qIndex === -1
      ? ''
      : hashIndex === -1
        ? hrefOrPath.slice(qIndex + 1)
        : hrefOrPath.slice(qIndex + 1, hashIndex);

  const params = new URLSearchParams(rawSearch);
  const normalizedPairs: Array<[string, string]> = [];

  const q = params.get('q') || params.get('query') || params.get('search') || '';
  if (q.trim()) normalizedPairs.push(['q', q.trim().toLowerCase()]);

  const loc = params.get('location') || params.get('locality') || '';
  if (loc.trim()) normalizedPairs.push(['location', loc.trim().toLowerCase()]);

  const bhk = params.get('bedroomCount') || params.get('bhk') || params.get('bedrooms') || '';
  if (bhk.trim()) normalizedPairs.push(['bhk', bhk.trim().toLowerCase()]);

  const pType = params.get('typology') || params.get('propertyType') || params.get('type') || '';
  if (pType.trim()) normalizedPairs.push(['propertyType', pType.trim().toLowerCase()]);

  const minPrice = params.get('minPrice') || '';
  if (minPrice.trim()) normalizedPairs.push(['minPrice', minPrice.trim()]);

  const maxPrice = params.get('maxPrice') || '';
  if (maxPrice.trim()) normalizedPairs.push(['maxPrice', maxPrice.trim()]);

  const invType = params.get('inventoryType') || '';
  if (invType.trim()) normalizedPairs.push(['inventoryType', invType.trim().toUpperCase()]);

  const stage = params.get('stage') || params.get('status') || '';
  if (stage.trim()) normalizedPairs.push(['stage', stage.trim().toUpperCase()]);

  const furnishing = params.get('furnishing') || '';
  if (furnishing.trim()) normalizedPairs.push(['furnishing', furnishing.trim().toUpperCase()]);

  const nearMe = normalizeNearMeMode(params.get('nearMe'));
  if (nearMe) normalizedPairs.push(['nearMe', nearMe]);

  const areaBasis = params.get('areaBasis') || '';
  if (areaBasis.trim()) normalizedPairs.push(['areaBasis', areaBasis.trim().toUpperCase()]);

  normalizedPairs.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const normalizedQs = normalizedPairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return normalizedQs ? `${rawPath}?${normalizedQs}` : rawPath;
}

function compactRecord(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Extracts a SEARCH_EXECUTED or FILTER_APPLIED telemetry event from discovery route URL parameters.
 * Returns null if the route is not a discovery route or has no active search/filter criteria.
 */
export function extractDiscoveryFilterTelemetry(options: {
  pathname: string;
  searchParams: URLSearchParams;
  availableLocations?: PublishedLocationCatalogItem[];
  isFilterRefinementOnSameQuery?: boolean;
  nowMs?: number;
}): { filterKey: string; event: IngestTelemetryEventInput } | null {
  const {
    pathname,
    searchParams,
    availableLocations = [],
    isFilterRefinementOnSameQuery = false,
    nowMs = Date.now(),
  } = options;
  if (!DISCOVERY_ROUTE_PATHS.has(pathname)) {
    return null;
  }

  const q = (searchParams.get('q') || searchParams.get('query') || searchParams.get('search') || '').trim();
  const rawLocation = (searchParams.get('location') || searchParams.get('locality') || '').trim();
  const rawBhk = (
    searchParams.get('bedroomCount') ||
    searchParams.get('bhk') ||
    searchParams.get('bedrooms') ||
    ''
  ).trim();
  const rawPropertyType = (
    searchParams.get('typology') ||
    searchParams.get('propertyType') ||
    searchParams.get('type') ||
    ''
  ).trim();
  const rawMinPrice = (searchParams.get('minPrice') || '').trim();
  const rawMaxPrice = (searchParams.get('maxPrice') || '').trim();
  const rawInventoryType = (searchParams.get('inventoryType') || '').trim();
  const rawStage = (searchParams.get('stage') || searchParams.get('status') || '').trim();
  const rawFurnishing = (searchParams.get('furnishing') || '').trim();
  const rawNearMe = (searchParams.get('nearMe') || '').trim();
  const rawAreaBasis = (searchParams.get('areaBasis') || '').toUpperCase();

  const nearMeMode = normalizeNearMeMode(rawNearMe);
  const parsedIntent = q ? searchParser.parse(q, normalizeIntentMode(undefined, pathname)) : null;

  const normalizedBhk =
    normalizeCanonicalBhk(rawBhk) ??
    (parsedIntent && parsedIntent.bhk.length === 1 ? parsedIntent.bhk[0] : null);
  const bhkString = formatBhkNumber(normalizedBhk) || (rawBhk || null);

  const normalizedPropertyType =
    normalizeCanonicalPropertyType(rawPropertyType) ??
    (parsedIntent && parsedIntent.propertyTypes.length > 0
      ? normalizeCanonicalPropertyType(parsedIntent.propertyTypes[0])
      : null);

  const normalizedStage =
    normalizeCanonicalStage(rawStage) ??
    (parsedIntent && parsedIntent.projectStages.length === 1
      ? normalizeCanonicalStage(parsedIntent.projectStages[0])
      : null);

  const normalizedInventoryType = normalizeCanonicalInventoryType(rawInventoryType);
  const normalizedFurnishing = normalizeCanonicalFurnishing(rawFurnishing);
  const normalizedBudgetMin = normalizeBudgetAmount(rawMinPrice) ?? parsedIntent?.budgetMin ?? null;
  const normalizedBudgetMax = normalizeBudgetAmount(rawMaxPrice) ?? parsedIntent?.budgetMax ?? null;
  const intentMode = normalizeIntentMode(undefined, pathname, parsedIntent?.mode);

  const hasFilterCriteria = Boolean(
    q ||
      rawLocation ||
      rawBhk ||
      rawPropertyType ||
      rawMinPrice ||
      rawMaxPrice ||
      (rawInventoryType && rawInventoryType.toUpperCase() !== 'ALL') ||
      rawStage ||
      (rawFurnishing && rawFurnishing.toUpperCase() !== 'ALL') ||
      nearMeMode
  );

  if (!hasFilterCriteria) {
    return null;
  }

  const resolvedLocation = resolvePublishedLocationFromCatalog(
    [rawLocation, parsedIntent?.locationQuery],
    availableLocations
  );
  const canonicalLocationSlug =
    resolvedLocation?.slug ||
    (rawLocation && /^[a-z0-9-]+$/i.test(rawLocation) ? rawLocation.toLowerCase() : null);

  const eventType: VisitorEventType =
    q && !isFilterRefinementOnSameQuery ? 'SEARCH_EXECUTED' : 'FILTER_APPLIED';
  const filterKey = buildCanonicalFilterUrlKey(
    searchParams.toString() ? `${pathname}?${searchParams.toString()}` : pathname
  );
  const bucket = Math.floor(nowMs / 3000);
  const areaBasis = ['CARPET', 'BUILT_UP', 'SUPER_BUILT_UP'].includes(rawAreaBasis)
    ? (rawAreaBasis as 'CARPET' | 'BUILT_UP' | 'SUPER_BUILT_UP')
    : undefined;

  const metadata = compactRecord({
    interaction:
      eventType === 'SEARCH_EXECUTED' ? 'ROUTE_SEARCH_LANDING' : 'DISCOVERY_FILTER_APPLIED',
    intentMode,
    query: q || undefined,
    location: resolvedLocation?.name || rawLocation || undefined,
    canonicalLocationId: resolvedLocation?.id,
    canonicalLocationSlug: canonicalLocationSlug || undefined,
    bhk: bhkString || undefined,
    normalizedBhk: normalizedBhk ?? undefined,
    propertyType: normalizedPropertyType || rawPropertyType || undefined,
    normalizedPropertyType: normalizedPropertyType ?? undefined,
    normalizedStage: normalizedStage ?? undefined,
    inventoryType: normalizedInventoryType ?? undefined,
    normalizedFurnishing: normalizedFurnishing ?? undefined,
    minPrice: normalizedBudgetMin ?? undefined,
    maxPrice: normalizedBudgetMax ?? undefined,
    normalizedBudgetMin: normalizedBudgetMin ?? undefined,
    normalizedBudgetMax: normalizedBudgetMax ?? undefined,
    nearMeMode: nearMeMode ?? undefined,
    nearMe: nearMeMode ? (nearMeMode === 'APPROXIMATE' ? 'approx' : true) : undefined,
  });

  return {
    filterKey,
    event: {
      eventType,
      pagePath: pathname,
      entityType: 'SEARCH',
      areaBasis,
      clientEventId: `ROUTE_${eventType}:${hashNonPiiIdentifier(filterKey)}:${bucket}`,
      metadata,
    },
  };
}

export interface DirectSearchMatchedEntity {
  type: 'PROJECT' | 'DEVELOPER' | 'LOCATION' | 'RESALE' | 'RENTAL';
  id: string;
  slug: string;
  title: string;
}

/**
 * Builds a canonical SEARCH_EXECUTED telemetry payload before navigation
 * from SearchContext.executeSearch(), selectSuggestion(), or executeNearbySearch().
 * Never emits precise GPS coordinates.
 */
export function buildDirectSearchTelemetryPayload(options: {
  href: string;
  mode: CanonicalIntentMode;
  resolvedMode?: CanonicalIntentMode;
  rawQuery?: string;
  intent?: SearchIntent;
  selectedBhk?: string;
  selectedPropertyType?: string;
  budgetMin?: string | number | null;
  budgetMax?: string | number | null;
  matchedEntity?: DirectSearchMatchedEntity | null;
  nearMeMode?: CanonicalNearMeMode | null;
  interaction:
    | 'UNIVERSAL_SEARCH_SUBMITTED'
    | 'MODAL_SUGGESTION_SELECTED'
    | 'NEARBY_SEARCH_SUBMITTED';
  nowMs?: number;
}): { attributedFilterKey: string; event: IngestTelemetryEventInput } {
  const {
    href,
    mode,
    resolvedMode,
    rawQuery = '',
    intent,
    selectedBhk,
    selectedPropertyType,
    budgetMin,
    budgetMax,
    matchedEntity,
    nearMeMode = null,
    interaction,
    nowMs = Date.now(),
  } = options;

  const qIndex = href.indexOf('?');
  const targetPath = qIndex === -1 ? href : href.slice(0, qIndex);
  const parsedHrefParams = new URLSearchParams(qIndex === -1 ? '' : href.slice(qIndex + 1));

  const trimmedQuery = rawQuery.trim();
  const parsed = intent ?? (trimmedQuery ? searchParser.parse(trimmedQuery, mode) : undefined);

  const intentMode = normalizeIntentMode(resolvedMode || mode, targetPath, parsed?.mode);

  const entityTypeMap: Record<DirectSearchMatchedEntity['type'], VisitorEntityType> = {
    PROJECT: 'PROJECT',
    LOCATION: 'LOCATION',
    DEVELOPER: 'DEVELOPER',
    RESALE: 'RESALE_LISTING',
    RENTAL: 'RENTAL_LISTING',
  };

  const entityType: VisitorEntityType = matchedEntity ? entityTypeMap[matchedEntity.type] : 'SEARCH';

  const normalizedBhk =
    normalizeCanonicalBhk(selectedBhk) ??
    normalizeCanonicalBhk(parsedHrefParams.get('bhk') || parsedHrefParams.get('bedroomCount')) ??
    (parsed && parsed.bhk.length === 1 ? parsed.bhk[0] : null);
  const bhkString = formatBhkNumber(normalizedBhk);

  const normalizedPropertyType =
    normalizeCanonicalPropertyType(selectedPropertyType) ??
    normalizeCanonicalPropertyType(
      parsedHrefParams.get('propertyType') || parsedHrefParams.get('typology')
    ) ??
    (parsed && parsed.propertyTypes.length > 0
      ? normalizeCanonicalPropertyType(parsed.propertyTypes[0])
      : null);

  const normalizedStage =
    normalizeCanonicalStage(parsedHrefParams.get('stage')) ??
    (parsed && parsed.projectStages.length === 1
      ? normalizeCanonicalStage(parsed.projectStages[0])
      : null);

  const inventoryType = normalizeCanonicalInventoryType(parsedHrefParams.get('inventoryType'));
  const normalizedBudgetMin =
    normalizeBudgetAmount(budgetMin) ??
    normalizeBudgetAmount(parsedHrefParams.get('minPrice')) ??
    parsed?.budgetMin ??
    null;
  const normalizedBudgetMax =
    normalizeBudgetAmount(budgetMax) ??
    normalizeBudgetAmount(parsedHrefParams.get('maxPrice')) ??
    parsed?.budgetMax ??
    null;

  const hrefLocationSlug = (parsedHrefParams.get('location') || '').trim();
  const canonicalLocationSlug =
    matchedEntity?.type === 'LOCATION'
      ? matchedEntity.slug
      : hrefLocationSlug && /^[a-z0-9-]+$/i.test(hrefLocationSlug)
        ? hrefLocationSlug.toLowerCase()
        : undefined;

  const canonicalLocationId = matchedEntity?.type === 'LOCATION' ? matchedEntity.id : undefined;
  const canonicalProjectId = matchedEntity?.type === 'PROJECT' ? matchedEntity.id : undefined;
  const canonicalDeveloperId = matchedEntity?.type === 'DEVELOPER' ? matchedEntity.id : undefined;

  const locationDisplay =
    matchedEntity?.type === 'LOCATION'
      ? matchedEntity.title
      : parsed?.locationQuery || hrefLocationSlug || undefined;

  const metadata = compactRecord({
    interaction,
    suggestionType: matchedEntity?.type,
    mode,
    intentMode,
    query: trimmedQuery || matchedEntity?.title || undefined,
    location: locationDisplay,
    canonicalLocationId,
    canonicalLocationSlug,
    canonicalProjectId,
    canonicalDeveloperId,
    bhk: bhkString || undefined,
    normalizedBhk: normalizedBhk ?? undefined,
    propertyType: normalizedPropertyType || undefined,
    normalizedPropertyType: normalizedPropertyType ?? undefined,
    normalizedStage: normalizedStage ?? undefined,
    inventoryType: inventoryType ?? undefined,
    minPrice: normalizedBudgetMin ?? undefined,
    maxPrice: normalizedBudgetMax ?? undefined,
    normalizedBudgetMin: normalizedBudgetMin ?? undefined,
    normalizedBudgetMax: normalizedBudgetMax ?? undefined,
    nearMeMode: nearMeMode ?? undefined,
    nearMe: nearMeMode ? (nearMeMode === 'APPROXIMATE' ? 'approx' : true) : undefined,
  });

  const attributedFilterKey = buildCanonicalFilterUrlKey(href);
  const bucket = Math.floor(nowMs / 3000);
  const sigInput = `${targetPath}|${attributedFilterKey}|${entityType}|${matchedEntity?.id || ''}|${trimmedQuery.toLowerCase()}`;

  return {
    attributedFilterKey,
    event: {
      eventType: 'SEARCH_EXECUTED',
      pagePath: targetPath || '/',
      entityType,
      entityId: matchedEntity?.id,
      entitySlug: matchedEntity?.slug,
      clientEventId: `SEARCH_EXEC:${hashNonPiiIdentifier(sigInput)}:${bucket}`,
      metadata,
    },
  };
}

/**
 * Authoritative server-side metadata canonicalization executed inside customerIntelligenceService.ingestEvent()
 * AFTER PII/forbidden-key sanitization. Ensures canonical fields reflect only validated enums,
 * half-step BHK numbers, and live published catalog records (never trusting raw unvalidated client text).
 */
export function canonicalizeSearchEventMetadata(options: {
  eventType: VisitorEventType;
  pagePath?: string | null;
  entityType?: VisitorEntityType | null;
  entityId?: string | null;
  entitySlug?: string | null;
  metadata?: Record<string, any> | null;
  catalog: PublishedSearchCatalog;
}): {
  entityType?: VisitorEntityType | null;
  entityId?: string | null;
  entitySlug?: string | null;
  metadata: Record<string, any> | null;
} {
  const { eventType, pagePath, metadata, catalog } = options;
  let { entityType, entityId, entitySlug } = options;

  if (
    eventType !== 'SEARCH_EXECUTED' &&
    eventType !== 'FILTER_APPLIED' &&
    eventType !== 'NEARBY_SEARCH_EXECUTED'
  ) {
    return { entityType, entityId, entitySlug, metadata: metadata ?? null };
  }

  const baseMeta: Record<string, any> = metadata ? { ...metadata } : {};

  // Strip any client-supplied unvalidated canonical fields before authoritative resolution
  delete baseMeta.canonicalLocationId;
  delete baseMeta.canonicalLocationSlug;
  delete baseMeta.canonicalProjectId;
  delete baseMeta.canonicalDeveloperId;
  delete baseMeta.intentMode;
  delete baseMeta.normalizedBhk;
  delete baseMeta.normalizedPropertyType;
  delete baseMeta.normalizedStage;
  delete baseMeta.normalizedFurnishing;
  delete baseMeta.normalizedBudgetMin;
  delete baseMeta.normalizedBudgetMax;
  delete baseMeta.nearMeMode;

  const rawQuery =
    typeof baseMeta.query === 'string' && !baseMeta.query.includes('[REDACTED_')
      ? baseMeta.query.trim()
      : '';

  const parsedIntent = rawQuery
    ? searchParser.parse(rawQuery, normalizeIntentMode(metadata?.intentMode ?? baseMeta.mode, pagePath))
    : null;

  const intentMode = normalizeIntentMode(
    metadata?.intentMode ?? baseMeta.mode,
    pagePath,
    parsedIntent?.mode
  );

  // Resolve Location strictly from published catalog (explicit slug/id > location > nearby > parsed locationQuery > exact query)
  const locCandidates: Array<unknown> = [
    entityType === 'LOCATION' ? entityId : undefined,
    entityType === 'LOCATION' ? entitySlug : undefined,
    metadata?.canonicalLocationId,
    metadata?.canonicalLocationSlug,
    baseMeta.locationSlug,
    baseMeta.location,
    baseMeta.nearestLocationName,
    parsedIntent?.locationQuery,
    rawQuery || undefined,
  ];
  const resolvedLocation = resolvePublishedLocationFromCatalog(locCandidates, catalog.locations);

  // Resolve Project strictly from published catalog
  const projCandidates: Array<unknown> = [
    entityType === 'PROJECT' ? entityId : undefined,
    entityType === 'PROJECT' ? entitySlug : undefined,
    metadata?.canonicalProjectId,
    parsedIntent?.projectQuery,
    rawQuery || undefined,
  ];
  const resolvedProject = resolvePublishedProjectFromCatalog(projCandidates, catalog.projects);

  // Resolve Developer strictly from published catalog
  const devCandidates: Array<unknown> = [
    entityType === 'DEVELOPER' ? entityId : undefined,
    entityType === 'DEVELOPER' ? entitySlug : undefined,
    metadata?.canonicalDeveloperId,
    parsedIntent?.developerQuery,
    rawQuery || undefined,
  ];
  const resolvedDeveloper = resolvePublishedDeveloperFromCatalog(devCandidates, catalog.developers);

  // Ensure entityType/Id/Slug reflect published entity when omitted or matching
  if (resolvedLocation && !entityId && entityType === 'LOCATION') {
    entityId = resolvedLocation.id;
    entitySlug = resolvedLocation.slug;
  }
  if (resolvedProject && !entityId && entityType === 'PROJECT') {
    entityId = resolvedProject.id;
    entitySlug = resolvedProject.slug;
  }
  if (resolvedDeveloper && !entityId && entityType === 'DEVELOPER') {
    entityId = resolvedDeveloper.id;
    entitySlug = resolvedDeveloper.slug;
  }

  // Normalized BHK (raw metadata.bhk/bedroomCount > parsed unambiguous single BHK > validated fallback)
  const normalizedBhk =
    normalizeCanonicalBhk(baseMeta.bhk) ??
    normalizeCanonicalBhk(baseMeta.bedroomCount) ??
    (baseMeta.filterKey === 'bhk' || baseMeta.filterKey === 'bedroomCount'
      ? normalizeCanonicalBhk(baseMeta.filterValue)
      : null) ??
    (parsedIntent && parsedIntent.bhk.length === 1 ? parsedIntent.bhk[0] : null) ??
    normalizeCanonicalBhk(metadata?.normalizedBhk);

  // Normalized Property Type
  const normalizedPropertyType =
    normalizeCanonicalPropertyType(baseMeta.propertyType) ??
    normalizeCanonicalPropertyType(baseMeta.typology) ??
    (baseMeta.filterKey === 'propertyType' || baseMeta.filterKey === 'typology'
      ? normalizeCanonicalPropertyType(baseMeta.filterValue)
      : null) ??
    (parsedIntent && parsedIntent.propertyTypes.length > 0
      ? normalizeCanonicalPropertyType(parsedIntent.propertyTypes[0])
      : null) ??
    normalizeCanonicalPropertyType(metadata?.normalizedPropertyType);

  // Normalized Stage
  const normalizedStage =
    normalizeCanonicalStage(baseMeta.stage) ??
    normalizeCanonicalStage(baseMeta.status) ??
    (baseMeta.filterKey === 'stage' || baseMeta.filterKey === 'status'
      ? normalizeCanonicalStage(baseMeta.filterValue)
      : null) ??
    (parsedIntent && parsedIntent.projectStages.length === 1
      ? normalizeCanonicalStage(parsedIntent.projectStages[0])
      : null) ??
    normalizeCanonicalStage(metadata?.normalizedStage);

  // Normalized Inventory Type (Buy New Booking vs Resale)
  const inventoryType =
    normalizeCanonicalInventoryType(baseMeta.inventoryType) ??
    (baseMeta.filterKey === 'inventoryType'
      ? normalizeCanonicalInventoryType(baseMeta.filterValue)
      : null);

  // Normalized Furnishing
  const normalizedFurnishing =
    normalizeCanonicalFurnishing(baseMeta.furnishing) ??
    (baseMeta.filterKey === 'furnishing'
      ? normalizeCanonicalFurnishing(baseMeta.filterValue)
      : null) ??
    normalizeCanonicalFurnishing(metadata?.normalizedFurnishing);

  // Normalized Budgets
  let normalizedBudgetMin =
    normalizeBudgetAmount(baseMeta.minPrice) ??
    parsedIntent?.budgetMin ??
    normalizeBudgetAmount(metadata?.normalizedBudgetMin) ??
    null;
  let normalizedBudgetMax =
    normalizeBudgetAmount(baseMeta.maxPrice) ??
    parsedIntent?.budgetMax ??
    normalizeBudgetAmount(metadata?.normalizedBudgetMax) ??
    null;

  if (
    normalizedBudgetMin !== null &&
    normalizedBudgetMax !== null &&
    normalizedBudgetMin > normalizedBudgetMax
  ) {
    const tmp = normalizedBudgetMin;
    normalizedBudgetMin = normalizedBudgetMax;
    normalizedBudgetMax = tmp;
  }

  const nearMeMode =
    normalizeNearMeMode(metadata?.nearMeMode) ?? normalizeNearMeMode(baseMeta.nearMe);

  // Merge strictly validated canonical fields while preserving original backward-compatible keys
  const enriched: Record<string, any> = {
    ...baseMeta,
    intentMode,
  };

  if (resolvedLocation) {
    enriched.canonicalLocationId = resolvedLocation.id;
    enriched.canonicalLocationSlug = resolvedLocation.slug;
  }
  if (resolvedProject) {
    enriched.canonicalProjectId = resolvedProject.id;
  }
  if (resolvedDeveloper) {
    enriched.canonicalDeveloperId = resolvedDeveloper.id;
  }
  if (normalizedBhk !== null) {
    enriched.normalizedBhk = normalizedBhk;
    if (enriched.bhk === undefined) {
      const formatted = formatBhkNumber(normalizedBhk);
      if (formatted) enriched.bhk = formatted;
    }
  }
  if (normalizedPropertyType) {
    enriched.normalizedPropertyType = normalizedPropertyType;
  }
  if (normalizedStage) {
    enriched.normalizedStage = normalizedStage;
  }
  if (inventoryType) {
    enriched.inventoryType = inventoryType;
  }
  if (normalizedFurnishing) {
    enriched.normalizedFurnishing = normalizedFurnishing;
  }
  if (normalizedBudgetMin !== null) {
    enriched.normalizedBudgetMin = normalizedBudgetMin;
  }
  if (normalizedBudgetMax !== null) {
    enriched.normalizedBudgetMax = normalizedBudgetMax;
  }
  if (nearMeMode) {
    enriched.nearMeMode = nearMeMode;
  }

  // Respect sanitizeEventMetadata 25-key ceiling
  const boundedKeys = Object.keys(enriched).slice(0, 25);
  const boundedMeta: Record<string, any> = {};
  for (const key of boundedKeys) {
    boundedMeta[key] = enriched[key];
  }

  return {
    entityType,
    entityId,
    entitySlug,
    metadata: boundedMeta,
  };
}
