import type { SearchDiscoveryMode } from '@/src/context/SearchContext';

export type SmartTickerSource =
  | 'PREFERENCE'
  | 'RECENTLY_VIEWED'
  | 'COMPARISON'
  | 'RECENT_SEARCH'
  | 'LOCATION_GPS'
  | 'LOCATION_APPROX'
  | 'TRENDING'
  | 'PUBLIC_INVENTORY';

export interface SmartTickerSuggestion {
  id: string;
  /** Concise placeholder text shown inside the Universal Search bar */
  displayText: string;
  /** Exact query prefilled into ImmersiveSearchModal when clicked (never auto-executed) */
  prefillQuery: string;
  /** Discovery mode selected when opening the modal */
  mode: SearchDiscoveryMode;
  /** Provenance tier for verification & telemetry */
  source: SmartTickerSource;
}

export interface SmartTickerTrendingSignal {
  id?: string;
  label: string;
  query: string;
  mode?: SearchDiscoveryMode;
}

export interface SmartTickerPublicSeed {
  popularLocations: Array<{ name: string; slug: string }>;
  featuredProjects: Array<{
    name: string;
    slug: string;
    locationName?: string | null;
    bhkSummary?: string | null;
  }>;
  resaleSamples?: Array<{ bhk?: number | null; locationName: string }>;
  rentalSamples?: Array<{ bhk?: number | null; locationName: string }>;
  /** Optional server-cached privacy-thresholded (>= 5 distinct visitors) canonical trending suggestions */
  trendingSuggestions?: SmartTickerTrendingSignal[];
}

export interface SmartTickerPreferenceSignal {
  preferredMode?: string | null;
  preferredLocations?: string[] | null;
  preferredBhk?: Array<string | number> | null;
  preferredPropertyTypes?: string[] | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
}

export interface SmartTickerRecentlyViewedSignal {
  resourceType: 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING' | 'LOCATION' | 'DEVELOPER';
  id: string;
  title: string;
  locationName?: string | null;
  slug?: string | null;
  /** Must be strictly true for authenticated resources; unavailable/unpublished items are excluded */
  isAvailable: boolean;
}

export interface SmartTickerLocationSignal {
  optedOut?: boolean;
  inKolkataMetro?: boolean;
  approximateCity?: string | null;
  gpsConsentStatus?: string | null;
  activeSessionGpsShared?: boolean;
  nearestLocationName?: string | null;
  nearestLocationSlug?: string | null;
}

export interface SmartTickerSelectorInput {
  optedOut: boolean;
  isAuthenticated: boolean;
  preferences?: SmartTickerPreferenceSignal | null;
  authenticatedRecentlyViewed?: SmartTickerRecentlyViewedSignal[];
  sessionRecentlyViewed?: SmartTickerRecentlyViewedSignal[];
  comparisonNames?: string[];
  recentSearches?: string[];
  locationContext?: SmartTickerLocationSignal | null;
  /** Optional privacy-thresholded (>= 5 distinct visitors) trending suggestions (Tier 6) */
  trendingSuggestions?: SmartTickerTrendingSignal[];
  publicInventoryDefaults?: SmartTickerPublicSeed | null;
  maxItems?: number;
}

const DEFAULT_MAX_ITEMS = 6;
const MAX_DISPLAY_TEXT_LEN = 46;
const MAX_QUERY_LEN = 44;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\d\s\-()]{8,}\d)/;
const URL_PATTERN = /(?:https?:\/\/|www\.)/i;
const COORD_PATTERN = /-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/;
const HTML_TAG_PATTERN = /[<>]/;

const UNAVAILABLE_TITLE_PATTERNS = [
  /^project not available$/i,
  /^resale property not available$/i,
  /^rental property not available$/i,
  /^property$/i,
  /^unknown$/i,
];

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  APARTMENT: 'flats',
  FLAT: 'flats',
  VILLA: 'villas',
  PENTHOUSE: 'penthouses',
  DUPLEX: 'duplexes',
  INDEPENDENT_HOUSE: 'houses',
  STUDIO: 'studio flats',
  PLOT: 'plots',
};

const FALLBACK_KOLKATA_SEED: SmartTickerPublicSeed = {
  popularLocations: [
    { name: 'Rajarhat', slug: 'rajarhat' },
    { name: 'New Town', slug: 'new-town' },
    { name: 'EM Bypass', slug: 'em-bypass' },
    { name: 'Salt Lake', slug: 'salt-lake' },
    { name: 'Tollygunge', slug: 'tollygunge' },
  ],
  featuredProjects: [],
  resaleSamples: [{ bhk: 3, locationName: 'New Town' }],
  rentalSamples: [{ bhk: 2, locationName: 'Salt Lake' }],
};

/**
 * Checks whether a free-text query or label looks unsafe or contains PII / coordinates / markup.
 */
export function isSafeTickerText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > MAX_QUERY_LEN) return false;
  if (EMAIL_PATTERN.test(cleaned)) return false;
  if (PHONE_PATTERN.test(cleaned)) return false;
  if (URL_PATTERN.test(cleaned)) return false;
  if (COORD_PATTERN.test(cleaned)) return false;
  if (HTML_TAG_PATTERN.test(cleaned)) return false;
  return true;
}

export function sanitizeTickerFragment(value: unknown, maxLen = MAX_QUERY_LEN): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 2) return null;
  const trimmed = cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
  if (!isSafeTickerText(trimmed)) return null;
  return trimmed;
}

function isUnavailableTitle(title: string): boolean {
  return UNAVAILABLE_TITLE_PATTERNS.some((pattern) => pattern.test(title.trim()));
}

function normalizeDedupeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/^search\s+/i, '')
    .replace(/^["'“”]|["'“”]$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatCompactIndianBudget(amount?: number | null): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null;
  if (amount >= 10_000_000) {
    const cr = (amount / 10_000_000).toFixed(1).replace(/\.0$/, '');
    return `₹${cr} Cr`;
  }
  if (amount >= 100_000) {
    const l = Math.round(amount / 100_000);
    return `₹${l} L`;
  }
  if (amount >= 1_000) {
    const k = Math.round(amount / 1_000);
    return `₹${k}k`;
  }
  return `₹${Math.round(amount)}`;
}

function normalizeBhkLabel(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const match = String(raw).match(/([1-6])/);
  if (!match) return null;
  return `${match[1]} BHK`;
}

function normalizePreferredMode(raw?: string | null): SearchDiscoveryMode {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper === 'BUY' || upper === 'RESALE') return 'BUY';
  if (upper === 'RENT' || upper === 'RENTAL') return 'RENT';
  if (upper === 'PROJECTS' || upper === 'PROJECT') return 'PROJECTS';
  return 'ALL';
}

function formatDisplayPlaceholder(phrase: string): string {
  const clean = phrase.replace(/\s+/g, ' ').trim();
  const wrapped = `Search "${clean}"`;
  if (wrapped.length <= MAX_DISPLAY_TEXT_LEN) {
    return wrapped;
  }
  const available = MAX_DISPLAY_TEXT_LEN - 'Search "…"'.length;
  const shortened = clean.slice(0, Math.max(8, available)).trimEnd();
  return `Search "${shortened}…"`;
}

function normalizeLocationDisplayName(raw: unknown): string | null {
  const clean = sanitizeTickerFragment(raw, 28);
  if (!clean) return null;
  // Convert slug-like values (e.g. "new-town") into readable Title Case ("New Town")
  if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(clean)) {
    return clean
      .split('-')
      .map((part) => (part.length <= 2 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
      .join(' ');
  }
  return clean;
}

/**
 * Builds deterministic public inventory-backed suggestions used for SSR,
 * cold-start visitors, opted-out visitors, and lower-priority tail fill.
 */
export function buildPublicInventorySuggestions(
  seed?: SmartTickerPublicSeed | null,
  maxItems = DEFAULT_MAX_ITEMS
): SmartTickerSuggestion[] {
  const effectiveSeed: SmartTickerPublicSeed =
    seed &&
    ((seed.popularLocations && seed.popularLocations.length > 0) ||
      (seed.featuredProjects && seed.featuredProjects.length > 0))
      ? seed
      : FALLBACK_KOLKATA_SEED;

  const locations = (effectiveSeed.popularLocations || [])
    .map((l) => normalizeLocationDisplayName(l?.name))
    .filter((n): n is string => Boolean(n));

  const projects = (effectiveSeed.featuredProjects || [])
    .map((p) => ({
      name: sanitizeTickerFragment(p?.name, 30),
      locationName: normalizeLocationDisplayName(p?.locationName),
    }))
    .filter((p): p is { name: string; locationName: string | null } => Boolean(p.name));

  const resaleSamples = (effectiveSeed.resaleSamples || [])
    .map((r) => ({
      bhk: normalizeBhkLabel(r?.bhk) || '3 BHK',
      locationName: normalizeLocationDisplayName(r?.locationName),
    }))
    .filter((r): r is { bhk: string; locationName: string } => Boolean(r.locationName));

  const rentalSamples = (effectiveSeed.rentalSamples || [])
    .map((r) => ({
      bhk: normalizeBhkLabel(r?.bhk) || '2 BHK',
      locationName: normalizeLocationDisplayName(r?.locationName),
    }))
    .filter((r): r is { bhk: string; locationName: string } => Boolean(r.locationName));

  const candidates: Array<{ prefillQuery: string; displayPhrase?: string; mode: SearchDiscoveryMode }> = [];

  if (locations[0]) {
    candidates.push({
      prefillQuery: `Projects in ${locations[0]}`,
      mode: 'ALL',
    });
  }

  if (resaleSamples[0]) {
    candidates.push({
      prefillQuery: `${resaleSamples[0].bhk} in ${resaleSamples[0].locationName}`,
      displayPhrase: `${resaleSamples[0].bhk} flats in ${resaleSamples[0].locationName}`,
      mode: 'ALL',
    });
  } else if (locations[1]) {
    candidates.push({
      prefillQuery: `3 BHK in ${locations[1]}`,
      displayPhrase: `3 BHK flats in ${locations[1]}`,
      mode: 'ALL',
    });
  }

  if (projects[0]) {
    candidates.push({
      prefillQuery: projects[0].name,
      displayPhrase: projects[0].locationName
        ? `${projects[0].name}, ${projects[0].locationName}`
        : projects[0].name,
      mode: 'ALL',
    });
  }

  if (rentalSamples[0]) {
    candidates.push({
      prefillQuery: `${rentalSamples[0].bhk} for rent in ${rentalSamples[0].locationName}`,
      mode: 'RENT',
    });
  } else if (locations[2]) {
    candidates.push({
      prefillQuery: `2 BHK for rent in ${locations[2]}`,
      mode: 'RENT',
    });
  }

  if (locations[1]) {
    candidates.push({
      prefillQuery: `Ready to move in ${locations[1]}`,
      mode: 'ALL',
    });
  }

  if (projects[1]) {
    candidates.push({
      prefillQuery: projects[1].name,
      mode: 'ALL',
    });
  }

  for (const loc of locations.slice(2)) {
    candidates.push({
      prefillQuery: `Flats in ${loc}`,
      mode: 'ALL',
    });
  }

  if (candidates.length === 0) {
    candidates.push(
      { prefillQuery: 'Projects in Rajarhat', mode: 'ALL' },
      { prefillQuery: '3 BHK in New Town', mode: 'ALL' },
      { prefillQuery: '2 BHK for rent in Salt Lake', mode: 'RENT' }
    );
  }

  const results: SmartTickerSuggestion[] = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    if (results.length >= maxItems) break;
    const cleanQuery = sanitizeTickerFragment(c.prefillQuery);
    if (!cleanQuery) continue;
    const key = normalizeDedupeKey(cleanQuery);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      id: `pub:${key.replace(/\s+/g, '-')}`,
      displayText: formatDisplayPlaceholder(c.displayPhrase || cleanQuery),
      prefillQuery: cleanQuery,
      mode: c.mode,
      source: 'PUBLIC_INVENTORY',
    });
  }

  return results;
}

/**
 * Pure, deterministic Smart Search Ticker suggestion composer (Phase 1 + Phase 2C).
 *
 * Strict Priority Order:
 *   1. Explicit customer preferences (authenticated only)
 *   2. Recently viewed published resources
 *   3. Active comparison activity
 *   4. Recent searches
 *   5. Permitted location context (consented GPS corridor > Kolkata approximate only)
 *   6. Privacy-thresholded trending searches (>= 5 distinct visitors, canonical templates only)
 *   7. Public inventory-backed defaults
 *
 * Privacy Guarantee:
 *   When `optedOut` is true (DNT / GPC / gh_telemetry_opt_out), ONLY tier 7
 *   public inventory-backed defaults are returned (neither personalised nor trending).
 */
export function buildSmartTickerSuggestions(
  input: SmartTickerSelectorInput
): SmartTickerSuggestion[] {
  const maxItems = Math.max(1, Math.min(10, input.maxItems ?? DEFAULT_MAX_ITEMS));
  const publicDefaults = buildPublicInventorySuggestions(
    input.publicInventoryDefaults,
    maxItems + 2
  );

  // Strict Privacy Gate: Opt-out / DNT / GPC -> public inventory suggestions only
  if (input.optedOut || input.locationContext?.optedOut) {
    return publicDefaults.slice(0, maxItems);
  }

  const results: SmartTickerSuggestion[] = [];
  const seenQueries = new Set<string>();

  const pushCandidate = (candidate: {
    prefillQuery: string;
    displayPhrase?: string;
    mode: SearchDiscoveryMode;
    source: SmartTickerSource;
  }): boolean => {
    if (results.length >= maxItems) return false;
    const cleanQuery = sanitizeTickerFragment(candidate.prefillQuery);
    if (!cleanQuery) return false;
    const key = normalizeDedupeKey(cleanQuery);
    if (!key || seenQueries.has(key)) return false;
    seenQueries.add(key);
    results.push({
      id: `${candidate.source.toLowerCase()}:${key.replace(/\s+/g, '-')}`,
      displayText: formatDisplayPlaceholder(candidate.displayPhrase || cleanQuery),
      prefillQuery: cleanQuery,
      mode: candidate.mode,
      source: candidate.source,
    });
    return true;
  };

  // =========================================================================
  // TIER A: Explicit Customer Preferences (Authenticated only)
  // =========================================================================
  if (input.isAuthenticated && input.preferences) {
    const prefs = input.preferences;
    const prefMode = normalizePreferredMode(prefs.preferredMode);
    const prefLocations = (prefs.preferredLocations || [])
      .map((loc) => normalizeLocationDisplayName(loc))
      .filter((loc): loc is string => Boolean(loc));
    const prefBhks = (prefs.preferredBhk || [])
      .map((b) => normalizeBhkLabel(b))
      .filter((b): b is string => Boolean(b));
    const prefPropTypes = (prefs.preferredPropertyTypes || [])
      .map((t) => PROPERTY_TYPE_LABELS[String(t || '').toUpperCase().trim()] || null)
      .filter((t): t is string => Boolean(t));
    const budgetMaxStr = formatCompactIndianBudget(prefs.budgetMax);

    let prefAdded = 0;

    if (prefBhks[0] && prefLocations[0]) {
      const phrase =
        prefMode === 'RENT'
          ? `${prefBhks[0]} for rent in ${prefLocations[0]}`
          : prefMode === 'BUY'
            ? `${prefBhks[0]} resale in ${prefLocations[0]}`
            : `${prefBhks[0]} in ${prefLocations[0]}`;
      if (pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' })) {
        prefAdded += 1;
      }
    } else if (prefPropTypes[0] && prefLocations[0]) {
      const phrase =
        prefMode === 'RENT'
          ? `${prefPropTypes[0]} for rent in ${prefLocations[0]}`
          : `${prefPropTypes[0]} in ${prefLocations[0]}`;
      if (pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' })) {
        prefAdded += 1;
      }
    } else if (prefLocations[0]) {
      const phrase =
        prefMode === 'RENT'
          ? `Rentals in ${prefLocations[0]}`
          : prefMode === 'BUY'
            ? `Resale homes in ${prefLocations[0]}`
            : `Projects in ${prefLocations[0]}`;
      if (pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' })) {
        prefAdded += 1;
      }
    } else if (prefBhks[0]) {
      const phrase =
        prefMode === 'RENT'
          ? `${prefBhks[0]} for rent in Kolkata`
          : `${prefBhks[0]} flats in Kolkata`;
      if (pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' })) {
        prefAdded += 1;
      }
    }

    if (prefAdded < 2 && prefLocations[0] && budgetMaxStr) {
      const phrase =
        prefMode === 'RENT'
          ? `Rent in ${prefLocations[0]} under ${budgetMaxStr}`
          : `Homes in ${prefLocations[0]} under ${budgetMaxStr}`;
      if (pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' })) {
        prefAdded += 1;
      }
    }

    if (prefAdded < 2 && prefLocations[1]) {
      const phrase =
        prefMode === 'RENT'
          ? `Rentals in ${prefLocations[1]}`
          : prefMode === 'BUY'
            ? `Resale homes in ${prefLocations[1]}`
            : `Projects in ${prefLocations[1]}`;
      pushCandidate({ prefillQuery: phrase, mode: prefMode, source: 'PREFERENCE' });
    }
  }

  // =========================================================================
  // TIER B: Recently Viewed Published Resources (+ Active Comparison Context)
  // =========================================================================
  const recentSourceList: SmartTickerRecentlyViewedSignal[] = input.isAuthenticated
    ? (input.authenticatedRecentlyViewed || []).filter(
        (item) => item && item.isAvailable === true
      )
    : (input.sessionRecentlyViewed || []).filter(
        (item) => item && item.isAvailable === true
      );

  let recentViewAdded = 0;
  for (const item of recentSourceList) {
    if (recentViewAdded >= 2 || results.length >= maxItems) break;

    const cleanTitle = sanitizeTickerFragment(item.title, 32);
    const cleanLocation = normalizeLocationDisplayName(item.locationName);
    if (!cleanTitle || isUnavailableTitle(cleanTitle)) continue;

    if (item.resourceType === 'PROJECT') {
      if (
        pushCandidate({
          prefillQuery: cleanTitle,
          displayPhrase: cleanLocation ? `${cleanTitle}, ${cleanLocation}` : cleanTitle,
          mode: 'ALL',
          source: 'RECENTLY_VIEWED',
        })
      ) {
        recentViewAdded += 1;
      }
    } else if (item.resourceType === 'RESALE_LISTING') {
      const phrase = cleanLocation ? `Resale homes in ${cleanLocation}` : cleanTitle;
      if (
        pushCandidate({
          prefillQuery: phrase,
          mode: 'BUY',
          source: 'RECENTLY_VIEWED',
        })
      ) {
        recentViewAdded += 1;
      }
    } else if (item.resourceType === 'RENTAL_LISTING') {
      const phrase = cleanLocation ? `Rentals in ${cleanLocation}` : cleanTitle;
      if (
        pushCandidate({
          prefillQuery: phrase,
          mode: 'RENT',
          source: 'RECENTLY_VIEWED',
        })
      ) {
        recentViewAdded += 1;
      }
    } else if (item.resourceType === 'LOCATION') {
      if (
        pushCandidate({
          prefillQuery: `Projects in ${cleanTitle}`,
          mode: 'ALL',
          source: 'RECENTLY_VIEWED',
        })
      ) {
        recentViewAdded += 1;
      }
    } else if (item.resourceType === 'DEVELOPER') {
      if (
        pushCandidate({
          prefillQuery: `Projects by ${cleanTitle}`,
          mode: 'PROJECTS',
          source: 'RECENTLY_VIEWED',
        })
      ) {
        recentViewAdded += 1;
      }
    }
  }

  // Secondary browsing signal: active comparison tray item (at most 1)
  if (Array.isArray(input.comparisonNames) && input.comparisonNames.length > 0) {
    for (const rawName of input.comparisonNames) {
      const cleanName = sanitizeTickerFragment(rawName, 30);
      if (!cleanName || isUnavailableTitle(cleanName)) continue;
      if (
        pushCandidate({
          prefillQuery: cleanName,
          mode: 'ALL',
          source: 'COMPARISON',
        })
      ) {
        break;
      }
    }
  }

  // =========================================================================
  // TIER C: Recent Searches (Current browser, PII-scrubbed, up to 2)
  // =========================================================================
  let recentSearchAdded = 0;
  for (const term of input.recentSearches || []) {
    if (recentSearchAdded >= 2 || results.length >= maxItems) break;
    const cleanTerm = sanitizeTickerFragment(term, 34);
    if (!cleanTerm) continue;
    if (
      pushCandidate({
        prefillQuery: cleanTerm,
        mode: 'ALL',
        source: 'RECENT_SEARCH',
      })
    ) {
      recentSearchAdded += 1;
    }
  }

  // =========================================================================
  // TIER D: Permitted Location Context (Never expose raw GPS coordinates)
  // =========================================================================
  const loc = input.locationContext;
  if (loc && !loc.optedOut && results.length < maxItems) {
    const isExplicitGpsActive =
      loc.gpsConsentStatus === 'GRANTED' && loc.activeSessionGpsShared === true;
    const nearestCorridor = normalizeLocationDisplayName(loc.nearestLocationName);

    if (isExplicitGpsActive && nearestCorridor && loc.inKolkataMetro !== false) {
      pushCandidate({
        prefillQuery: nearestCorridor,
        displayPhrase: `Homes near ${nearestCorridor}`,
        mode: 'ALL',
        source: 'LOCATION_GPS',
      });
    } else if (loc.inKolkataMetro === true && nearestCorridor) {
      // Approximate corridor within Kolkata metro without claiming GPS precision
      pushCandidate({
        prefillQuery: `Projects in ${nearestCorridor}`,
        mode: 'ALL',
        source: 'LOCATION_APPROX',
      });
    }
    // Note: If inKolkataMetro === false (outside Kolkata), intentionally do NOT
    // surface non-Kolkata cities — fall through cleanly to Kolkata public defaults.
  }

  // =========================================================================
  // TIER F (6): Privacy-Thresholded Trending Searches (Canonical templates only)
  // Never overrides higher-priority personal intent tiers; strictly skipped on opt-out.
  // =========================================================================
  const trendingCandidates =
    input.trendingSuggestions ?? input.publicInventoryDefaults?.trendingSuggestions ?? [];

  if (Array.isArray(trendingCandidates) && trendingCandidates.length > 0 && results.length < maxItems) {
    for (const trend of trendingCandidates) {
      if (results.length >= maxItems) break;
      if (!trend || typeof trend !== 'object') continue;
      const cleanQuery = sanitizeTickerFragment(trend.query || trend.label, 38);
      const cleanLabel = sanitizeTickerFragment(trend.label || trend.query, 40);
      if (!cleanQuery || !cleanLabel) continue;
      pushCandidate({
        prefillQuery: cleanQuery,
        displayPhrase: cleanLabel,
        mode: normalizePreferredMode(trend.mode),
        source: 'TRENDING',
      });
    }
  }

  // =========================================================================
  // TIER G (7): Public Inventory-Backed Defaults (Tail fill up to maxItems)
  // =========================================================================
  for (const fallback of publicDefaults) {
    if (results.length >= maxItems) break;
    const key = normalizeDedupeKey(fallback.prefillQuery);
    if (!key || seenQueries.has(key)) continue;
    seenQueries.add(key);
    results.push(fallback);
  }

  return results.slice(0, maxItems);
}
