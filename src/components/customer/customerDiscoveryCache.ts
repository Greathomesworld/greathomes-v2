'use client';

import type {
  CustomerPreferencesDto,
  RecentlyViewedDto,
} from '@/src/domain/customer/entities';

interface CachedEntry<T> {
  customerId: string;
  data: T | null;
  fetchedAt: number;
  inFlight: Promise<T | null> | null;
}

const CACHE_TTL_MS = 60_000;

let recentViewedCache: CachedEntry<RecentlyViewedDto[]> | null = null;
let preferencesCache: CachedEntry<CustomerPreferencesDto> | null = null;

function isFresh<T>(entry: CachedEntry<T> | null, customerId: string): entry is CachedEntry<T> {
  if (!entry || entry.customerId !== customerId) return false;
  if (entry.inFlight) return true;
  return Date.now() - entry.fetchedAt < CACHE_TTL_MS;
}

/**
 * Shared, promise-deduplicated loader for `/api/customer/recently-viewed?limit=4`.
 * Reused by both `HomePersonalizedSection` and `useSmartSearchTicker` so an
 * authenticated homepage load makes at most ONE request instead of duplicating it.
 */
export function loadCustomerRecentlyViewed(
  customerId: string
): Promise<RecentlyViewedDto[]> {
  if (!customerId) return Promise.resolve([]);

  if (isFresh(recentViewedCache, customerId)) {
    if (recentViewedCache.inFlight) {
      return recentViewedCache.inFlight.then((res) => res || []);
    }
    return Promise.resolve(recentViewedCache.data || []);
  }

  const requestPromise: Promise<RecentlyViewedDto[] | null> = fetch(
    '/api/customer/recently-viewed?limit=4'
  )
    .then(async (res) => {
      if (!res.ok) return [];
      const json = await res.json();
      return Array.isArray(json?.items) ? (json.items as RecentlyViewedDto[]) : [];
    })
    .catch(() => [])
    .then((items) => {
      if (recentViewedCache?.customerId === customerId) {
        recentViewedCache = {
          customerId,
          data: items,
          fetchedAt: Date.now(),
          inFlight: null,
        };
      }
      return items;
    });

  recentViewedCache = {
    customerId,
    data: null,
    fetchedAt: 0,
    inFlight: requestPromise,
  };

  return requestPromise.then((res) => res || []);
}

/**
 * Shared, promise-deduplicated loader for `/api/customer/preferences`.
 * Never called for anonymous visitors or opted-out sessions.
 */
export function loadCustomerPreferences(
  customerId: string
): Promise<CustomerPreferencesDto | null> {
  if (!customerId) return Promise.resolve(null);

  if (isFresh(preferencesCache, customerId)) {
    if (preferencesCache.inFlight) {
      return preferencesCache.inFlight;
    }
    return Promise.resolve(preferencesCache.data);
  }

  const requestPromise: Promise<CustomerPreferencesDto | null> = fetch(
    '/api/customer/preferences'
  )
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      return (json?.preferences as CustomerPreferencesDto) ?? null;
    })
    .catch(() => null)
    .then((prefs) => {
      if (preferencesCache?.customerId === customerId) {
        preferencesCache = {
          customerId,
          data: prefs,
          fetchedAt: Date.now(),
          inFlight: null,
        };
      }
      return prefs;
    });

  preferencesCache = {
    customerId,
    data: null,
    fetchedAt: 0,
    inFlight: requestPromise,
  };

  return requestPromise;
}

/**
 * Immediately invalidates all in-memory customer discovery data on logout,
 * account switch, or privacy opt-out.
 */
export function clearCustomerDiscoveryCache(): void {
  recentViewedCache = null;
  preferencesCache = null;
}
