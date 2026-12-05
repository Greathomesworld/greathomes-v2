import {
  isSafeTickerText,
  sanitizeTickerFragment,
  type SmartTickerRecentlyViewedSignal,
} from '@/src/domain/search/smartSearchTicker';

export const RECENT_SEARCHES_STORAGE_KEY = 'gh_recent_searches';
export const SESSION_RECENT_VIEWS_STORAGE_KEY = 'gh_session_recent_views_v1';
export const BROWSER_HISTORY_CLEARED_EVENT = 'gh-browser-history-cleared';

const RECENT_SEARCH_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const SESSION_VIEW_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_RECENT_SEARCHES = 5;
const MAX_SESSION_VIEWS = 5;

export interface StoredRecentSearchEntry {
  query: string;
  ts: number;
}

export interface StoredSessionRecentView {
  resourceType: 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING' | 'LOCATION' | 'DEVELOPER';
  id: string;
  title: string;
  locationName?: string | null;
  slug?: string | null;
  ts: number;
}

function canUseStorage(): boolean {
  return typeof window !== 'undefined';
}

function readCookieClient(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Synchronous client-side privacy check covering DNT, GPC, and first-party opt-out cookie.
 */
export function isClientPrivacyOptedOut(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & {
    doNotTrack?: string | null;
    globalPrivacyControl?: boolean;
  };
  if (nav?.doNotTrack === '1' || nav?.globalPrivacyControl === true) {
    return true;
  }
  const cookieVal = readCookieClient('gh_telemetry_opt_out');
  return cookieVal === '1' || cookieVal === 'true';
}

/**
 * Reads recent searches from localStorage (supports both legacy `string[]` and structured entries).
 * Strictly returns `[]` when opted out.
 */
export function readRecentSearchesFromStorage(optedOut = false): string[] {
  if (!canUseStorage() || optedOut || isClientPrivacyOptedOut()) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const cleaned: string[] = [];
    const seen = new Set<string>();

    for (const item of parsed) {
      let queryStr = '';
      if (typeof item === 'string') {
        queryStr = item.trim();
      } else if (item && typeof item === 'object' && typeof item.query === 'string') {
        const ts = typeof item.ts === 'number' ? item.ts : now;
        if (now - ts > RECENT_SEARCH_TTL_MS) continue;
        queryStr = item.query.trim();
      }
      if (!queryStr) continue;
      const lower = queryStr.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      cleaned.push(queryStr);
      if (cleaned.length >= MAX_RECENT_SEARCHES) break;
    }

    return cleaned;
  } catch {
    return [];
  }
}

/**
 * Writes recent searches to localStorage as structured timestamped entries.
 * Refuses to write while opted out.
 */
export function writeRecentSearchesToStorage(terms: string[], optedOut = false): void {
  if (!canUseStorage() || optedOut || isClientPrivacyOptedOut()) return;
  try {
    const now = Date.now();
    const entries: StoredRecentSearchEntry[] = [];
    const seen = new Set<string>();
    for (const term of terms) {
      const clean = typeof term === 'string' ? term.trim() : '';
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      entries.push({ query: clean, ts: now });
      if (entries.length >= MAX_RECENT_SEARCHES) break;
    }
    if (entries.length === 0) {
      window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

/**
 * Records a published detail page view into current-browser sessionStorage ring buffer.
 * Never writes while opted out.
 */
export function recordSessionRecentView(
  view: Omit<StoredSessionRecentView, 'ts'>,
  optedOut = false
): void {
  if (!canUseStorage() || optedOut || isClientPrivacyOptedOut()) return;
  const cleanTitle = sanitizeTickerFragment(view.title, 40);
  if (!cleanTitle || !view.id) return;

  try {
    const existing = readRawSessionRecentViews();
    const now = Date.now();
    const next: StoredSessionRecentView[] = [
      {
        resourceType: view.resourceType,
        id: view.id,
        title: cleanTitle,
        locationName: view.locationName ? sanitizeTickerFragment(view.locationName, 28) : null,
        slug: view.slug || null,
        ts: now,
      },
      ...existing.filter(
        (item) => !(item.resourceType === view.resourceType && item.id === view.id)
      ),
    ].slice(0, MAX_SESSION_VIEWS);

    window.sessionStorage.setItem(SESSION_RECENT_VIEWS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function readRawSessionRecentViews(): StoredSessionRecentView[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_RECENT_VIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed
      .filter(
        (item): item is StoredSessionRecentView =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.resourceType === 'string' &&
              (typeof item.ts !== 'number' || now - item.ts <= SESSION_VIEW_TTL_MS)
          )
      )
      .slice(0, MAX_SESSION_VIEWS);
  } catch {
    return [];
  }
}

/**
 * Reads the current-browser sessionStorage recently viewed buffer for anonymous personalisation.
 * Strictly returns `[]` when opted out.
 */
export function readSessionRecentViews(optedOut = false): SmartTickerRecentlyViewedSignal[] {
  if (!canUseStorage() || optedOut || isClientPrivacyOptedOut()) return [];
  return readRawSessionRecentViews().map((item) => ({
    resourceType: item.resourceType,
    id: item.id,
    title: item.title,
    locationName: item.locationName ?? null,
    slug: item.slug ?? null,
    isAvailable: true,
  }));
}

/**
 * Reads active comparison tray property display names from existing localStorage keys.
 * Strictly returns `[]` when opted out.
 */
export function readComparisonContextNames(optedOut = false): string[] {
  if (!canUseStorage() || optedOut || isClientPrivacyOptedOut()) return [];
  try {
    const namesRaw = window.localStorage.getItem('gh_compare_names');
    if (!namesRaw) return [];
    const namesMap = JSON.parse(namesRaw);
    if (!namesMap || typeof namesMap !== 'object') return [];

    const activeIds: string[] = [];
    for (const key of ['gh_compare_projects', 'gh_compare_resale', 'gh_compare_rental']) {
      const idsRaw = window.localStorage.getItem(key);
      if (!idsRaw) continue;
      try {
        const parsed = JSON.parse(idsRaw);
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string') activeIds.push(id);
          }
        }
      } catch {
        // Ignore malformed individual list
      }
    }

    const result: string[] = [];
    const seen = new Set<string>();
    for (const id of activeIds) {
      const name = (namesMap as Record<string, unknown>)[id];
      if (isSafeTickerText(name)) {
        const clean = name.trim();
        const lower = clean.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          result.push(clean);
        }
      }
    }
    return result.slice(0, 3);
  } catch {
    return [];
  }
}

const RECENT_HISTORY_OWNER_KEY = 'gh_discovery_owner_sig';

function hashOwnerSignature(customerId: string): string {
  // Lightweight non-reversible FNV-1a 32-bit signature (never stores raw customerId or PII)
  let h = 2166136261;
  for (let i = 0; i < customerId.length; i++) {
    h ^= customerId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `c_${(h >>> 0).toString(36)}`;
}

/**
 * Ensures customer-specific browser history is strictly isolated across account switches
 * even across full page reloads where explicit logout did not occur in the same JS runtime.
 */
export function reconcileBrowserHistoryOwner(customerId: string | null): boolean {
  if (!canUseStorage()) return false;
  try {
    const prevSig = window.localStorage.getItem(RECENT_HISTORY_OWNER_KEY);
    if (!customerId) {
      if (prevSig) {
        clearCustomerBrowserHistory();
        return true;
      }
      return false;
    }

    const nextSig = hashOwnerSignature(customerId);
    if (prevSig && prevSig !== nextSig) {
      clearCustomerBrowserHistory();
      window.localStorage.setItem(RECENT_HISTORY_OWNER_KEY, nextSig);
      return true;
    }

    if (!isClientPrivacyOptedOut()) {
      window.localStorage.setItem(RECENT_HISTORY_OWNER_KEY, nextSig);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Clears customer-specific behavioural browser history on logout, account switch, or privacy opt-out.
 * Dispatches a lightweight event so mounted providers/hooks reset immediately.
 */
export function clearCustomerBrowserHistory(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    window.localStorage.removeItem(RECENT_HISTORY_OWNER_KEY);
    window.localStorage.removeItem('gh_compare_projects');
    window.localStorage.removeItem('gh_compare_resale');
    window.localStorage.removeItem('gh_compare_rental');
    window.localStorage.removeItem('gh_compare_names');
  } catch {
    // Ignore storage errors
  }
  try {
    window.sessionStorage.removeItem(SESSION_RECENT_VIEWS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    window.dispatchEvent(new CustomEvent(BROWSER_HISTORY_CLEARED_EVENT));
  } catch {
    // Ignore dispatch errors
  }
}
