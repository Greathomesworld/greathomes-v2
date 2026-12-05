'use client';

import { useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { useSearch } from '@/src/context/SearchContext';
import { useCustomerAuth } from '@/src/components/customer/CustomerAuthContext';
import { useVisitorTelemetry } from '@/src/components/telemetry/VisitorTelemetryProvider';
import { useLocationIntelligence } from '@/src/components/location/LocationIntelligenceContext';
import {
  buildPublicInventorySuggestions,
  buildSmartTickerSuggestions,
  type SmartTickerPublicSeed,
  type SmartTickerRecentlyViewedSignal,
  type SmartTickerSuggestion,
} from '@/src/domain/search/smartSearchTicker';
import {
  BROWSER_HISTORY_CLEARED_EVENT,
  isClientPrivacyOptedOut,
  readComparisonContextNames,
  readSessionRecentViews,
} from '@/src/lib/browserDiscoveryStorage';
import {
  clearCustomerDiscoveryCache,
  loadCustomerPreferences,
  loadCustomerRecentlyViewed,
} from '@/src/components/customer/customerDiscoveryCache';
import type { CustomerPreferencesDto } from '@/src/domain/customer/entities';

export const SMART_TICKER_INTERVAL_MS = 4000;

interface UseSmartSearchTickerOptions {
  publicSeed?: SmartTickerPublicSeed | null;
  isPausedByUi: boolean;
}

export function useSmartSearchTicker({
  publicSeed,
  isPausedByUi,
}: UseSmartSearchTickerOptions): {
  suggestions: SmartTickerSuggestion[];
  activeSuggestion: SmartTickerSuggestion;
  activeIndex: number;
  prefersReducedMotion: boolean;
  isHydrated: boolean;
} {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const { query, isSearchModalOpen, recentSearches } = useSearch();
  const { customer, loading: authLoading } = useCustomerAuth();
  const { optedOut: telemetryOptedOut } = useVisitorTelemetry();
  const { context: locationContext } = useLocationIntelligence();

  // Start false so SSR and initial client render match 100% (zero hydration mismatch / zero CLS)
  const [isHydrated, setIsHydrated] = useState(false);
  const [clientOptOut, setClientOptOut] = useState(false);
  const [sessionViews, setSessionViews] = useState<SmartTickerRecentlyViewedSignal[]>([]);
  const [comparisonNames, setComparisonNames] = useState<string[]>([]);
  const [authPreferences, setAuthPreferences] = useState<CustomerPreferencesDto | null>(null);
  const [authRecentlyViewed, setAuthRecentlyViewed] = useState<SmartTickerRecentlyViewedSignal[]>(
    []
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDocumentHidden, setIsDocumentHidden] = useState(false);

  const effectiveOptedOut = telemetryOptedOut || clientOptOut;
  const currentCustomerId = customer?.id ?? null;

  // Hydrate client-side privacy state & current-browser anonymous signals after mount
  useEffect(() => {
    const syncBrowserSignals = () => {
      const privacyOptOut = telemetryOptedOut || isClientPrivacyOptedOut();
      setClientOptOut(privacyOptOut);
      if (privacyOptOut) {
        setSessionViews([]);
        setComparisonNames([]);
      } else {
        setSessionViews(readSessionRecentViews(false));
        setComparisonNames(readComparisonContextNames(false));
      }
    };

    syncBrowserSignals();
    setIsHydrated(true);

    const handleCleared = () => {
      setSessionViews([]);
      setComparisonNames([]);
      setAuthPreferences(null);
      setAuthRecentlyViewed([]);
      setActiveIndex(0);
    };

    const handleVisibility = () => {
      setIsDocumentHidden(document.visibilityState === 'hidden');
    };

    window.addEventListener(BROWSER_HISTORY_CLEARED_EVENT, handleCleared);
    window.addEventListener('gh-compare-updated', syncBrowserSignals);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener(BROWSER_HISTORY_CLEARED_EVENT, handleCleared);
      window.removeEventListener('gh-compare-updated', syncBrowserSignals);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [telemetryOptedOut]);

  // Load authenticated customer preferences & recently viewed (shared cache, zero duplicate calls,
  // NEVER invoked for anonymous visitors or opted-out sessions)
  useEffect(() => {
    if (!isHydrated || authLoading) return;

    if (!currentCustomerId || effectiveOptedOut) {
      setAuthPreferences(null);
      setAuthRecentlyViewed([]);
      if (effectiveOptedOut) {
        clearCustomerDiscoveryCache();
      }
      return;
    }

    let cancelled = false;

    Promise.all([
      loadCustomerPreferences(currentCustomerId),
      loadCustomerRecentlyViewed(currentCustomerId),
    ])
      .then(([prefs, recentItems]) => {
        if (cancelled) return;
        setAuthPreferences(prefs);
        const mappedRecent: SmartTickerRecentlyViewedSignal[] = (recentItems || [])
          .filter((item) => Boolean(item?.resource && item.resource.isAvailable === true))
          .map((item) => ({
            resourceType: item.resourceType,
            id: item.resourceId,
            title: item.resource.title,
            locationName: item.resource.locationName ?? null,
            slug: item.resource.slug ?? null,
            isAvailable: item.resource.isAvailable === true,
          }));
        setAuthRecentlyViewed(mappedRecent);
      })
      .catch(() => {
        if (cancelled) return;
        setAuthPreferences(null);
        setAuthRecentlyViewed([]);
      });

    return () => {
      cancelled = true;
    };
  }, [isHydrated, authLoading, currentCustomerId, effectiveOptedOut]);

  // Deterministic SSR defaults (always stable)
  const ssrDefaults = useMemo(
    () => buildPublicInventorySuggestions(publicSeed, 6),
    [publicSeed]
  );

  // Compute active suggestion pool (SSR = public defaults; client = full 7-tier priority waterfall)
  const suggestions = useMemo(() => {
    if (!isHydrated) {
      return ssrDefaults;
    }

    return buildSmartTickerSuggestions({
      optedOut: effectiveOptedOut,
      isAuthenticated: Boolean(currentCustomerId),
      preferences: authPreferences,
      authenticatedRecentlyViewed: authRecentlyViewed,
      sessionRecentlyViewed: sessionViews,
      comparisonNames,
      recentSearches,
      locationContext: locationContext
        ? {
            optedOut: locationContext.optedOut,
            inKolkataMetro: locationContext.approximateOrigin?.inKolkataMetro,
            approximateCity: locationContext.approximateOrigin?.city ?? null,
            gpsConsentStatus: locationContext.gpsConsent?.status ?? null,
            activeSessionGpsShared: Boolean(locationContext.activeSessionGps?.shared),
            nearestLocationName: locationContext.activeSessionGps?.nearestLocationName ?? null,
            nearestLocationSlug: locationContext.activeSessionGps?.nearestLocationSlug ?? null,
          }
        : null,
      trendingSuggestions: effectiveOptedOut ? [] : publicSeed?.trendingSuggestions || [],
      publicInventoryDefaults: publicSeed,
      maxItems: 6,
    });
  }, [
    isHydrated,
    ssrDefaults,
    effectiveOptedOut,
    currentCustomerId,
    authPreferences,
    authRecentlyViewed,
    sessionViews,
    comparisonNames,
    recentSearches,
    locationContext,
    publicSeed,
  ]);

  // Keep activeIndex in bounds whenever the suggestion pool updates
  useEffect(() => {
    setActiveIndex((prev) => (prev >= suggestions.length ? 0 : prev));
  }, [suggestions.length]);

  // Rotation loop: 4.0s interval, paused on hover/focus/modal/user-text/reduced-motion/hidden-tab
  const shouldPause =
    !isHydrated ||
    prefersReducedMotion ||
    isPausedByUi ||
    isSearchModalOpen ||
    isDocumentHidden ||
    query.trim().length > 0 ||
    suggestions.length <= 1;

  useEffect(() => {
    if (shouldPause) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    }, SMART_TICKER_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [shouldPause, suggestions.length]);

  const activeSuggestion = suggestions[activeIndex % suggestions.length] || ssrDefaults[0];

  return {
    suggestions,
    activeSuggestion,
    activeIndex: activeIndex % suggestions.length,
    prefersReducedMotion,
    isHydrated,
  };
}
