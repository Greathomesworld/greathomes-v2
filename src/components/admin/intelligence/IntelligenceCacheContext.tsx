'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import type {
  CustomerDirectoryItemDto,
  VisitorIntelligenceOverviewDto,
} from '@/src/domain/visitorIntelligence/entities';
import type { AdminLocationIntelligenceOverviewDto } from '@/src/domain/locationIntelligence/entities';
import type { AdminTrendingInsightsReport } from '@/src/domain/search/trendingSearchService';

/** Fresh window: serves cached read-only data immediately with 0 network calls */
export const INTELLIGENCE_CACHE_FRESH_MS = 25_000;

/** Stale-while-revalidate window: renders cached snapshot instantly and refreshes silently */
export const INTELLIGENCE_CACHE_SWR_MS = 120_000;

export interface CustomerOverviewPayload {
  data: VisitorIntelligenceOverviewDto;
  canViewPii: boolean;
}

export interface CustomersListPayload {
  items: CustomerDirectoryItemDto[];
  total: number;
  canViewPii: boolean;
  canWriteIntelligence: boolean;
}

export interface VisitorsListPayload {
  items: any[];
  total: number;
  canViewPii: boolean;
}

export interface LocationOverviewPayload {
  data: AdminLocationIntelligenceOverviewDto;
}

export interface TrendingInsightsPayload {
  data: AdminTrendingInsightsReport;
}

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  scopeKey: string;
}

export interface FetchOptions {
  force?: boolean;
  onBackgroundUpdate?: (fresh: any) => void;
}

interface IntelligenceCacheContextValue {
  /** Current staff session isolation key (`role:displayName`) */
  scopeKey: string;
  /** Live counts shared across workspace tabs (never blocks navigation) */
  sharedCounts: {
    visitors?: number;
    customers?: number;
  };
  /** True while any intelligence query is actively in flight */
  isAnyFetching: boolean;
  getCachedCustomerOverview: () => CustomerOverviewPayload | null;
  getCachedLocationOverview: () => LocationOverviewPayload | null;
  getCachedTrendingInsights: () => TrendingInsightsPayload | null;
  getCachedCustomersList: (queryKey: string) => CustomersListPayload | null;
  getCachedVisitorsList: (queryKey: string) => VisitorsListPayload | null;
  fetchCustomerOverview: (opts?: FetchOptions) => Promise<CustomerOverviewPayload>;
  fetchLocationOverview: (opts?: FetchOptions) => Promise<LocationOverviewPayload>;
  fetchTrendingInsights: (opts?: FetchOptions) => Promise<TrendingInsightsPayload>;
  fetchCustomersList: (
    queryString: string,
    opts?: FetchOptions
  ) => Promise<CustomersListPayload>;
  fetchVisitorsList: (
    queryString: string,
    opts?: FetchOptions
  ) => Promise<VisitorsListPayload>;
  invalidateCustomerIntelligence: () => void;
  invalidateLocationIntelligence: () => void;
  invalidateAll: () => void;
}

const IntelligenceCacheContext = createContext<IntelligenceCacheContextValue | null>(null);

/**
 * Pure helper exported for unit testing cache freshness and role/user isolation.
 */
export function evaluateCacheState(
  entry: { fetchedAt: number; scopeKey: string } | undefined,
  currentScopeKey: string,
  nowMs: number,
  freshMs = INTELLIGENCE_CACHE_FRESH_MS,
  swrMs = INTELLIGENCE_CACHE_SWR_MS
): 'fresh' | 'stale' | 'miss' {
  if (!entry || entry.scopeKey !== currentScopeKey) {
    return 'miss';
  }
  const age = nowMs - entry.fetchedAt;
  if (age <= freshMs) return 'fresh';
  if (age <= swrMs) return 'stale';
  return 'miss';
}

export function IntelligenceCacheProvider({ children }: { children: React.ReactNode }) {
  const { authenticated, role, displayName } = useAdminAuth();
  const scopeKey = authenticated ? `${role}:${displayName || 'staff'}` : 'unauthenticated';

  const cacheRef = useRef<Map<string, CacheEntry<any>>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<any>>>(new Map());
  const activeScopeRef = useRef<string>(scopeKey);
  const [activeFetches, setActiveFetches] = useState(0);
  const [sharedCounts, setSharedCounts] = useState<{
    visitors?: number;
    customers?: number;
  }>({});

  // Strict cross-session & cross-role isolation: wipe all cached private data immediately on scope change or logout
  useEffect(() => {
    if (activeScopeRef.current !== scopeKey) {
      activeScopeRef.current = scopeKey;
      cacheRef.current.clear();
      inFlightRef.current.clear();
      setSharedCounts({});
    }
  }, [scopeKey]);

  const readCached = useCallback(
    <T,>(key: string): T | null => {
      if (!authenticated) return null;
      const entry = cacheRef.current.get(key);
      const state = evaluateCacheState(entry, scopeKey, Date.now());
      if (state === 'miss') return null;
      return entry!.value as T;
    },
    [authenticated, scopeKey]
  );

  const fetchWithCache = useCallback(
    async <T,>(
      cacheKey: string,
      url: string,
      transform: (json: any) => T,
      opts?: FetchOptions
    ): Promise<T> => {
      const requestScope = activeScopeRef.current;
      const force = Boolean(opts?.force);

      if (!force && authenticated) {
        const existing = cacheRef.current.get(cacheKey);
        const state = evaluateCacheState(existing, requestScope, Date.now());
        if (state === 'fresh') {
          return existing!.value as T;
        }
        if (state === 'stale') {
          // Serve cached snapshot immediately and revalidate once in background
          const staleVal = existing!.value as T;
          if (!inFlightRef.current.has(cacheKey)) {
            void fetchWithCache(cacheKey, url, transform, { force: true })
              .then((freshVal) => {
                if (activeScopeRef.current === requestScope && opts?.onBackgroundUpdate) {
                  opts.onBackgroundUpdate(freshVal);
                }
              })
              .catch(() => {
                // Keep stale value visible; explicit retry remains available
              });
          }
          return staleVal;
        }
      }

      // Deduplicate concurrent identical requests
      const existingFlight = inFlightRef.current.get(cacheKey);
      if (existingFlight && !force) {
        return existingFlight as Promise<T>;
      }

      const promise = (async () => {
        setActiveFetches((c) => c + 1);
        try {
          const res = await fetch(url, {
            headers: getAdminHeaders(),
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson.error || `Request failed (HTTP ${res.status})`);
          }
          const json = await res.json();
          const payload = transform(json);

          // Discard response if staff session changed/logged out while in flight
          if (activeScopeRef.current === requestScope && requestScope !== 'unauthenticated') {
            cacheRef.current.set(cacheKey, {
              value: payload,
              fetchedAt: Date.now(),
              scopeKey: requestScope,
            });
          }
          return payload;
        } finally {
          inFlightRef.current.delete(cacheKey);
          setActiveFetches((c) => Math.max(0, c - 1));
        }
      })();

      inFlightRef.current.set(cacheKey, promise);
      return promise;
    },
    [authenticated]
  );

  const fetchCustomerOverview = useCallback(
    async (opts?: FetchOptions) => {
      const result = await fetchWithCache<CustomerOverviewPayload>(
        'customer-overview',
        '/api/admin/customer-intelligence/overview',
        (json) => ({
          data: json.data,
          canViewPii: Boolean(json.canViewPii),
        }),
        opts
      );
      if (result?.data?.kpis) {
        setSharedCounts((prev) => ({
          visitors: result.data.kpis.totalVisitors ?? prev.visitors,
          customers: result.data.kpis.totalCustomers ?? prev.customers,
        }));
      }
      return result;
    },
    [fetchWithCache]
  );

  const fetchLocationOverview = useCallback(
    async (opts?: FetchOptions) => {
      return fetchWithCache<LocationOverviewPayload>(
        'location-overview',
        '/api/admin/location-intelligence/overview',
        (json) => ({
          data: json.data,
        }),
        opts
      );
    },
    [fetchWithCache]
  );

  const fetchTrendingInsights = useCallback(
    async (opts?: FetchOptions) => {
      const url = opts?.force
        ? '/api/admin/customer-intelligence/trending?refresh=1'
        : '/api/admin/customer-intelligence/trending';
      return fetchWithCache<TrendingInsightsPayload>(
        'trending-insights',
        url,
        (json) => ({
          data: json.data,
        }),
        opts
      );
    },
    [fetchWithCache]
  );

  const fetchCustomersList = useCallback(
    async (queryString: string, opts?: FetchOptions) => {
      const normalized = queryString ? `?${queryString.replace(/^\?/, '')}` : '';
      const result = await fetchWithCache<CustomersListPayload>(
        `customers:${normalized}`,
        `/api/admin/customer-intelligence/customers${normalized}`,
        (json) => ({
          items: json.items || [],
          total: json.total || 0,
          canViewPii: Boolean(json.canViewPii ?? true),
          canWriteIntelligence: Boolean(json.canWriteIntelligence ?? false),
        }),
        opts
      );
      // Update shared unfiltered customer total when viewing default list
      if (!normalized.includes('search=') && !normalized.includes('preferredLocation=')) {
        setSharedCounts((prev) => ({ ...prev, customers: result.total }));
      }
      return result;
    },
    [fetchWithCache]
  );

  const fetchVisitorsList = useCallback(
    async (queryString: string, opts?: FetchOptions) => {
      const normalized = queryString ? `?${queryString.replace(/^\?/, '')}` : '';
      const result = await fetchWithCache<VisitorsListPayload>(
        `visitors:${normalized}`,
        `/api/admin/customer-intelligence/visitors${normalized}`,
        (json) => ({
          items: json.items || [],
          total: json.total || 0,
          canViewPii: Boolean(json.canViewPii ?? true),
        }),
        opts
      );
      if (!normalized.includes('onlyAnonymous=true')) {
        setSharedCounts((prev) => ({ ...prev, visitors: result.total }));
      }
      return result;
    },
    [fetchWithCache]
  );

  const invalidateCustomerIntelligence = useCallback(() => {
    for (const key of Array.from(cacheRef.current.keys())) {
      if (
        key === 'customer-overview' ||
        key === 'trending-insights' ||
        key.startsWith('customers:') ||
        key.startsWith('visitors:')
      ) {
        cacheRef.current.delete(key);
      }
    }
  }, []);

  const invalidateLocationIntelligence = useCallback(() => {
    cacheRef.current.delete('location-overview');
  }, []);

  const invalidateAll = useCallback(() => {
    cacheRef.current.clear();
  }, []);

  const getCachedCustomerOverview = useCallback(
    () => readCached<CustomerOverviewPayload>('customer-overview'),
    [readCached]
  );

  const getCachedLocationOverview = useCallback(
    () => readCached<LocationOverviewPayload>('location-overview'),
    [readCached]
  );

  const getCachedTrendingInsights = useCallback(
    () => readCached<TrendingInsightsPayload>('trending-insights'),
    [readCached]
  );

  const getCachedCustomersList = useCallback(
    (queryString: string) => {
      const normalized = queryString ? `?${queryString.replace(/^\?/, '')}` : '';
      return readCached<CustomersListPayload>(`customers:${normalized}`);
    },
    [readCached]
  );

  const getCachedVisitorsList = useCallback(
    (queryString: string) => {
      const normalized = queryString ? `?${queryString.replace(/^\?/, '')}` : '';
      return readCached<VisitorsListPayload>(`visitors:${normalized}`);
    },
    [readCached]
  );

  const value = useMemo<IntelligenceCacheContextValue>(
    () => ({
      scopeKey,
      sharedCounts,
      isAnyFetching: activeFetches > 0,
      getCachedCustomerOverview,
      getCachedLocationOverview,
      getCachedTrendingInsights,
      getCachedCustomersList,
      getCachedVisitorsList,
      fetchCustomerOverview,
      fetchLocationOverview,
      fetchTrendingInsights,
      fetchCustomersList,
      fetchVisitorsList,
      invalidateCustomerIntelligence,
      invalidateLocationIntelligence,
      invalidateAll,
    }),
    [
      scopeKey,
      sharedCounts,
      activeFetches,
      getCachedCustomerOverview,
      getCachedLocationOverview,
      getCachedTrendingInsights,
      getCachedCustomersList,
      getCachedVisitorsList,
      fetchCustomerOverview,
      fetchLocationOverview,
      fetchTrendingInsights,
      fetchCustomersList,
      fetchVisitorsList,
      invalidateCustomerIntelligence,
      invalidateLocationIntelligence,
      invalidateAll,
    ]
  );

  return (
    <IntelligenceCacheContext.Provider value={value}>
      {children}
    </IntelligenceCacheContext.Provider>
  );
}

export function useIntelligenceCache(): IntelligenceCacheContextValue {
  const ctx = useContext(IntelligenceCacheContext);
  if (!ctx) {
    throw new Error('useIntelligenceCache must be used within IntelligenceCacheProvider');
  }
  return ctx;
}
