'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  ChevronDown,
  Loader2,
  LocateFixed,
  MapPin,
  RotateCcw,
  ShieldOff,
} from 'lucide-react';
import { useLocationIntelligence } from './LocationIntelligenceContext';
import { useVisitorTelemetry } from '../telemetry/VisitorTelemetryProvider';
import type { NearbyDiscoveryResultDto } from '@/src/domain/locationIntelligence/entities';

interface MicroMarketOption {
  id: string;
  name: string;
  slug: string;
}

interface NearbyDiscoveryClientProps {
  initialResult: NearbyDiscoveryResultDto;
  microMarkets: MicroMarketOption[];
}

const RADIUS_OPTIONS = [3, 5, 10, 25];
const MODE_OPTIONS: Array<{ id: 'ALL' | 'PROJECTS' | 'RESALE' | 'RENTAL'; label: string }> = [
  { id: 'ALL', label: 'All Properties' },
  { id: 'PROJECTS', label: 'New Projects' },
  { id: 'RESALE', label: 'Resale Homes' },
  { id: 'RENTAL', label: 'Rentals' },
];

const BHK_OPTIONS = [
  { label: 'All BHK', value: '' },
  { label: '1 BHK', value: '1' },
  { label: '2 BHK', value: '2' },
  { label: '3 BHK', value: '3' },
  { label: '4 BHK', value: '4' },
  { label: '5+ BHK', value: '5' },
];

const PROPERTY_TYPE_OPTIONS = [
  { label: 'All Types', value: '' },
  { label: 'Apartment', value: 'APARTMENT' },
  { label: 'Villa', value: 'VILLA' },
  { label: 'Penthouse', value: 'PENTHOUSE' },
  { label: 'Duplex', value: 'DUPLEX' },
  { label: 'Independent House', value: 'INDEPENDENT_HOUSE' },
  { label: 'Plot', value: 'PLOT' },
];

const BUY_BUDGET_OPTIONS = [
  { label: 'Any Budget', min: '', max: '' },
  { label: 'Under ₹50 L', min: '', max: '5000000' },
  { label: '₹50 L – ₹1 Cr', min: '5000000', max: '10000000' },
  { label: '₹1 Cr – ₹2 Cr', min: '10000000', max: '20000000' },
  { label: '₹2 Cr – ₹5 Cr', min: '20000000', max: '50000000' },
  { label: 'Above ₹5 Cr', min: '50000000', max: '' },
];

const RENT_BUDGET_OPTIONS = [
  { label: 'Any Rent', min: '', max: '' },
  { label: 'Under ₹20,000', min: '', max: '20000' },
  { label: '₹20,000 – ₹40,000', min: '20000', max: '40000' },
  { label: '₹40,000 – ₹75,000', min: '40000', max: '75000' },
  { label: 'Above ₹75,000', min: '75000', max: '' },
];

const SUGGESTED_CORRIDORS = [
  { name: 'New Town', slug: 'new-town' },
  { name: 'Rajarhat', slug: 'rajarhat' },
  { name: 'Salt Lake', slug: 'salt-lake' },
  { name: 'EM Bypass', slug: 'em-bypass' },
  { name: 'Ballygunge', slug: 'ballygunge' },
  { name: 'Tollygunge', slug: 'tollygunge' },
];

const CLIENT_CACHE_TTL_MS = 15_000;

export function NearbyDiscoveryClient({
  initialResult,
  microMarkets,
}: NearbyDiscoveryClientProps) {
  const {
    context,
    hasActiveGps,
    permissionState,
    gpsBusy,
    requestCurrentLocation,
    revokeGps,
  } = useLocationIntelligence();
  const { trackEvent } = useVisitorTelemetry();

  const [result, setResult] = useState<NearbyDiscoveryResultDto>(initialResult);
  const [radiusKm, setRadiusKm] = useState<number>(initialResult.referencePoint.radiusKm || 10);
  const [mode, setMode] = useState<'ALL' | 'PROJECTS' | 'RESALE' | 'RENTAL'>('ALL');
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [useApproximateMode, setUseApproximateMode] = useState<boolean>(false);
  const [bhk, setBhk] = useState<string>('');
  const [propertyType, setPropertyType] = useState<string>('');
  const [budgetIdx, setBudgetIdx] = useState<number>(0);
  const [sort, setSort] = useState<'NEAREST' | 'PRICE_ASC' | 'PRICE_DESC'>('NEAREST');
  const [loading, setLoading] = useState(false);
  const [revoking, setRevoking] = useState(false);

  // Short-lived in-memory cache keyed by privacy-safe query string (never raw coordinates)
  const cacheRef = useRef<Map<string, { data: NearbyDiscoveryResultDto; expiresAt: number }>>(
    new Map()
  );
  const lastRequestedKeyRef = useRef<string>('');
  const didMountRef = useRef(false);

  const budgetOptions = mode === 'RENTAL' ? RENT_BUDGET_OPTIONS : BUY_BUDGET_OPTIONS;
  const activeBudget = budgetOptions[budgetIdx] || budgetOptions[0];

  const fetchNearby = useCallback(
    async (opts: {
      locationMode: 'GPS' | 'APPROXIMATE' | 'MANUAL' | 'DEFAULT';
      locationSlug?: string;
      radius: number;
      filterMode: 'ALL' | 'PROJECTS' | 'RESALE' | 'RENTAL';
      bedroomCount?: string;
      propType?: string;
      minPrice?: string;
      maxPrice?: string;
      sortOrder: 'NEAREST' | 'PRICE_ASC' | 'PRICE_DESC';
      bypassCache?: boolean;
    }) => {
      const params = new URLSearchParams();
      // Privacy rule: NEVER pass raw latitude/longitude in URL query strings.
      // Server resolves session GPS or IP approximate coordinates from HttpOnly cookies & headers.
      if (opts.locationMode === 'MANUAL' && opts.locationSlug) {
        params.set('locationSlug', opts.locationSlug);
      } else if (opts.locationMode === 'GPS') {
        params.set('nearMe', 'true');
      } else if (opts.locationMode === 'APPROXIMATE') {
        params.set('nearMe', 'approx');
      }

      params.set('radiusKm', String(opts.radius));
      params.set('mode', opts.filterMode);
      params.set('sort', opts.sortOrder);
      params.set('limit', '36');
      if (opts.bedroomCount) params.set('bedroomCount', opts.bedroomCount);
      if (opts.propType) params.set('propertyType', opts.propType);
      if (opts.minPrice) params.set('minPrice', opts.minPrice);
      if (opts.maxPrice) params.set('maxPrice', opts.maxPrice);

      const queryKey = params.toString();
      const now = Date.now();
      if (!opts.bypassCache) {
        const cached = cacheRef.current.get(queryKey);
        if (cached && cached.expiresAt > now) {
          setResult(cached.data);
          return;
        }
      }

      lastRequestedKeyRef.current = queryKey;
      setLoading(true);
      try {
        const res = await fetch(`/api/discovery/nearby?${queryKey}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success && json.data && lastRequestedKeyRef.current === queryKey) {
            cacheRef.current.set(queryKey, {
              data: json.data,
              expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
            });
            setResult(json.data);
            const nearestName = json.data?.referencePoint?.nearestMicroMarket?.name || null;
            trackEvent({
              eventType: 'NEARBY_SEARCH_EXECUTED',
              entityType: 'SEARCH',
              pagePath: '/nearby',
              clientEventId: `NEARBY_SEARCH:${opts.filterMode}:${opts.radius}:${opts.locationSlug || opts.locationMode}:${Math.floor(Date.now() / 5000)}`,
              metadata: {
                mode: opts.filterMode,
                radiusKm: opts.radius,
                locationSlug: opts.locationSlug || null,
                nearestLocationName: nearestName,
                resultCount: json.data?.counts?.total ?? 0,
              },
            }).catch(() => {});
          }
        }
      } catch {
        // Retain current results on transient network error
      } finally {
        if (lastRequestedKeyRef.current === queryKey) {
          setLoading(false);
        }
      }
    },
    [trackEvent]
  );

  const activeLocationMode: 'GPS' | 'APPROXIMATE' | 'MANUAL' | 'DEFAULT' = selectedSlug
    ? 'MANUAL'
    : hasActiveGps && !useApproximateMode
      ? 'GPS'
      : useApproximateMode
        ? 'APPROXIMATE'
        : 'DEFAULT';

  // Re-query when filters, location mode, radius, or active GPS state changes
  useEffect(() => {
    const isInitialDefault =
      !didMountRef.current &&
      activeLocationMode === 'DEFAULT' &&
      radiusKm === 10 &&
      mode === 'ALL' &&
      !bhk &&
      !propertyType &&
      budgetIdx === 0 &&
      sort === 'NEAREST';

    didMountRef.current = true;
    if (isInitialDefault) return;

    void fetchNearby({
      locationMode: activeLocationMode,
      locationSlug: selectedSlug || undefined,
      radius: radiusKm,
      filterMode: mode,
      bedroomCount: bhk || undefined,
      propType: propertyType || undefined,
      minPrice: activeBudget.min || undefined,
      maxPrice: activeBudget.max || undefined,
      sortOrder: sort,
    });
  }, [
    activeLocationMode,
    selectedSlug,
    radiusKm,
    mode,
    bhk,
    propertyType,
    budgetIdx,
    activeBudget.min,
    activeBudget.max,
    sort,
    fetchNearby,
  ]);

  const handleUseCurrentLocation = () => {
    setSelectedSlug('');
    setUseApproximateMode(false);
    void requestCurrentLocation({
      triggerContext: 'NEARBY_PAGE',
      forceRefresh: hasActiveGps,
      onResolved: (outcome) => {
        cacheRef.current.clear();
        const nextMode = outcome.mode === 'GPS' ? 'GPS' : 'APPROXIMATE';
        if (nextMode === 'APPROXIMATE') {
          setUseApproximateMode(true);
        }
        void fetchNearby({
          locationMode: nextMode,
          radius: radiusKm,
          filterMode: mode,
          bedroomCount: bhk || undefined,
          propType: propertyType || undefined,
          minPrice: activeBudget.min || undefined,
          maxPrice: activeBudget.max || undefined,
          sortOrder: sort,
          bypassCache: true,
        });
      },
    });
  };

  const handleUseApproximateLocation = () => {
    setSelectedSlug('');
    setUseApproximateMode(true);
    cacheRef.current.clear();
  };

  const handleRevoke = async () => {
    setRevoking(true);
    await revokeGps('NEARBY_PAGE');
    cacheRef.current.clear();
    setRevoking(false);
    void fetchNearby({
      locationMode: selectedSlug ? 'MANUAL' : 'DEFAULT',
      locationSlug: selectedSlug || undefined,
      radius: radiusKm,
      filterMode: mode,
      bedroomCount: bhk || undefined,
      propType: propertyType || undefined,
      minPrice: activeBudget.min || undefined,
      maxPrice: activeBudget.max || undefined,
      sortOrder: sort,
      bypassCache: true,
    });
  };

  const handleResetFilters = () => {
    setBhk('');
    setPropertyType('');
    setBudgetIdx(0);
    setSort('NEAREST');
  };

  const consentStatus = context?.gpsConsent?.status || 'NOT_ASKED';
  const isDenied = permissionState === 'denied' || consentStatus === 'DENIED';
  const isUnsupported = permissionState === 'unsupported';
  const usingGps = activeLocationMode === 'GPS' && result.referencePoint.source === 'GPS';
  const usingApprox =
    activeLocationMode === 'APPROXIMATE' || result.referencePoint.source === 'IP_APPROXIMATE';

  const nearestLabel =
    result.referencePoint.nearestMicroMarket?.name ||
    context?.activeSessionGps?.nearestLocationName ||
    result.referencePoint.approximateCity ||
    'Kolkata Metro';

  const hasExtraFilters = Boolean(bhk || propertyType || budgetIdx > 0);

  return (
    <div className="min-h-screen bg-[#FAFAF8] pb-20">
      {/* Editorial Top Header */}
      <section className="bg-white border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-display font-bold uppercase tracking-widest text-[#E85D3F]">
                  PROXIMITY DISCOVERY
                </span>
                <span className="w-8 h-0.5 bg-[#E85D3F] inline-block" aria-hidden="true" />
              </div>
              <h1 className="text-3xl sm:text-4xl font-editorial tracking-wide text-[#111111]">
                Properties Near You in Kolkata
              </h1>
              <p className="text-sm sm:text-base text-neutral-600 font-body mt-2">
                Discover verified residential projects, resale homes, and rentals ranked by real
                distance from your current location, approximate area, or any Kolkata micro-market.
              </p>
            </div>

            {/* Explicit GPS Action Strip */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={gpsBusy}
                onClick={handleUseCurrentLocation}
                data-testid="nearby-use-gps-btn"
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {gpsBusy ? (
                  <Loader2 className="w-4 h-4 text-[#E85D3F] animate-spin" aria-hidden="true" />
                ) : (
                  <LocateFixed className="w-4 h-4 text-[#E85D3F]" aria-hidden="true" />
                )}
                <span>
                  {gpsBusy
                    ? 'Locating…'
                    : usingGps
                      ? 'Refresh current location'
                      : 'Use my current location'}
                </span>
              </button>

              {(usingGps || context?.gpsConsent?.status === 'GRANTED') && (
                <button
                  type="button"
                  disabled={revoking}
                  onClick={handleRevoke}
                  data-testid="nearby-revoke-gps-btn"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ShieldOff className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
                  <span>{revoking ? 'Clearing…' : 'Revoke GPS'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Permission Denied / Unavailable Fallback Notice */}
          {(isDenied || isUnsupported) && !usingGps && (
            <div
              data-testid="nearby-fallback-notice"
              className="mt-5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-2.5 text-xs font-body text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <span>
                  {isUnsupported
                    ? 'Live GPS is unavailable on this browser or device. Continue using approximate area discovery or pick a Kolkata locality.'
                    : 'Location access is blocked or not granted. Continue with approximate area results or choose any Kolkata locality below.'}
                </span>
              </div>
              {!useApproximateMode && (
                <button
                  type="button"
                  onClick={handleUseApproximateLocation}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-display font-semibold text-amber-900 hover:bg-amber-100/60 transition-colors shrink-0 cursor-pointer"
                >
                  Continue with approximate location
                </button>
              )}
            </div>
          )}

          {/* Reference Point & Location Controls */}
          <div className="mt-8 pt-6 border-t border-neutral-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Reference Summary */}
            <div className="flex flex-wrap items-center gap-2.5 text-xs font-body text-neutral-600">
              <span className="inline-flex items-center gap-1.5 font-display font-semibold text-neutral-900">
                <MapPin className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
                {usingGps
                  ? `Near your current location · ${nearestLabel}`
                  : selectedSlug
                    ? `Centered on ${
                        microMarkets.find((m) => m.slug === selectedSlug)?.name || nearestLabel
                      }`
                    : usingApprox
                      ? `Near your approximate location · ${nearestLabel}`
                      : `Showing within ${radiusKm} km of ${nearestLabel}`}
              </span>
              <span className="text-neutral-300">|</span>
              <span className="tabular-nums font-medium text-neutral-800">
                {result.counts.total} verified {result.counts.total === 1 ? 'listing' : 'listings'}
              </span>
              {!result.referencePoint.inKolkataMetro && (usingGps || usingApprox) && (
                <span className="text-amber-700 font-medium">
                  Outside Kolkata metro — expand radius or choose a Kolkata locality.
                </span>
              )}
            </div>

            {/* Manual Kolkata Corridor Selector + Radius */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <select
                  aria-label="Choose Kolkata locality"
                  value={selectedSlug}
                  onChange={(e) => {
                    setSelectedSlug(e.target.value);
                    if (e.target.value) setUseApproximateMode(false);
                  }}
                  className="appearance-none bg-[#FAFAF8] border border-neutral-200 rounded-lg pl-3 pr-8 py-2 text-xs font-display font-medium text-neutral-900 focus:outline-hidden focus:ring-1 focus:ring-neutral-900 cursor-pointer"
                >
                  <option value="">
                    {usingGps
                      ? 'Near current location (Switch locality…)'
                      : usingApprox
                        ? 'Approximate area (Switch locality…)'
                        : 'Kolkata Metro Center'}
                  </option>
                  {microMarkets.map((m) => (
                    <option key={m.id} value={m.slug}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div
                className="inline-flex items-center rounded-lg border border-neutral-200 bg-[#FAFAF8] p-0.5"
                role="group"
                aria-label="Search radius"
              >
                {RADIUS_OPTIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRadiusKm(r)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-display font-semibold tabular-nums transition-colors cursor-pointer ${
                      radiusKm === r
                        ? 'bg-[#111111] text-white'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    {r} km
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Mode Tabs + Filter Bar */}
          <div className="mt-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {MODE_OPTIONS.map((tab) => {
                const count =
                  tab.id === 'ALL'
                    ? result.counts.total
                    : tab.id === 'PROJECTS'
                      ? result.counts.projects
                      : tab.id === 'RESALE'
                        ? result.counts.resale
                        : result.counts.rental;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setMode(tab.id);
                      setBudgetIdx(0);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold transition-colors cursor-pointer border ${
                      mode === tab.id
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300'
                    }`}
                  >
                    {tab.label}{' '}
                    <span className="opacity-70 tabular-nums ml-1">({count})</span>
                  </button>
                );
              })}
            </div>

            {/* Secondary Filters: BHK, Type, Budget, Sort */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <select
                  aria-label="Filter by BHK"
                  value={bhk}
                  onChange={(e) => setBhk(e.target.value)}
                  className="appearance-none bg-[#FAFAF8] border border-neutral-200 rounded-lg pl-3 pr-7 py-1.5 text-xs font-display font-medium text-neutral-900 cursor-pointer"
                >
                  {BHK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="relative">
                <select
                  aria-label="Filter by property type"
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value)}
                  className="appearance-none bg-[#FAFAF8] border border-neutral-200 rounded-lg pl-3 pr-7 py-1.5 text-xs font-display font-medium text-neutral-900 cursor-pointer"
                >
                  {PROPERTY_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="relative">
                <select
                  aria-label="Filter by budget"
                  value={String(budgetIdx)}
                  onChange={(e) => setBudgetIdx(Number(e.target.value) || 0)}
                  className="appearance-none bg-[#FAFAF8] border border-neutral-200 rounded-lg pl-3 pr-7 py-1.5 text-xs font-display font-medium text-neutral-900 cursor-pointer"
                >
                  {budgetOptions.map((opt, idx) => (
                    <option key={idx} value={String(idx)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="relative">
                <select
                  aria-label="Sort nearby listings"
                  value={sort}
                  onChange={(e) =>
                    setSort(e.target.value as 'NEAREST' | 'PRICE_ASC' | 'PRICE_DESC')
                  }
                  className="appearance-none bg-[#FAFAF8] border border-neutral-200 rounded-lg pl-3 pr-7 py-1.5 text-xs font-display font-medium text-neutral-900 cursor-pointer"
                >
                  <option value="NEAREST">Nearest first</option>
                  <option value="PRICE_ASC">Price: Low to High</option>
                  <option value="PRICE_DESC">Price: High to Low</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {hasExtraFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-display font-semibold text-neutral-600 hover:text-[#E85D3F] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Results Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center text-neutral-500 gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#E85D3F]" />
            <span className="text-xs font-display font-medium">
              Finding verified Kolkata properties near you…
            </span>
          </div>
        ) : result.items.length === 0 ? (
          <div className="bg-white border border-neutral-200 rounded-xl p-8 sm:p-10 text-center max-w-2xl mx-auto">
            <Building2 className="w-8 h-8 text-neutral-400 mx-auto mb-3" />
            <h2 className="text-base font-display font-bold text-neutral-900">
              No verified properties within {radiusKm} km
            </h2>
            <p className="text-xs text-neutral-600 font-body mt-1.5 mb-5">
              Expand your search radius to 25 km, clear active filters, or explore one of
              Kolkata&apos;s active residential corridors below.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mb-5">
              {radiusKm < 25 && (
                <button
                  type="button"
                  onClick={() => setRadiusKm(25)}
                  className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-display font-semibold hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  Expand to 25 km
                </button>
              )}
              {hasExtraFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-800 hover:bg-neutral-50 transition-colors cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
              <Link
                href="/buy"
                className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-800 hover:bg-neutral-50 transition-colors"
              >
                Search All Kolkata
              </Link>
            </div>
            <div className="pt-4 border-t border-neutral-100 flex flex-wrap items-center justify-center gap-2">
              {SUGGESTED_CORRIDORS.map((loc) => (
                <button
                  key={loc.slug}
                  type="button"
                  onClick={() => {
                    setSelectedSlug(loc.slug);
                    setUseApproximateMode(false);
                  }}
                  className="px-3 py-1 rounded-lg bg-neutral-50 border border-neutral-200 hover:border-[#E85D3F] text-xs font-display font-medium text-neutral-700 hover:text-[#E85D3F] transition-colors cursor-pointer"
                >
                  {loc.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {result.items.map((item) => (
              <Link
                key={`${item.entityType}-${item.id}`}
                href={item.href}
                prefetch={false}
                className="group bg-white rounded-xl border border-neutral-200/90 overflow-hidden hover:border-neutral-300 transition-colors flex flex-col"
              >
                <div className="relative aspect-[16/10] bg-neutral-100 overflow-hidden">
                  {item.imageUrl ? (
                    <Image
                      src={item.imageUrl}
                      alt={item.title}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover group-hover:scale-103 transition-transform duration-500"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-neutral-400">
                      <Building2 className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs text-[#111111] px-2.5 py-1 rounded-md text-[11px] font-display font-bold tabular-nums border border-neutral-200/80">
                    {item.formattedDistance || `${item.distanceKm.toFixed(1)} km`} away
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-display font-semibold text-neutral-500 uppercase tracking-wider">
                      <span>
                        {item.entityType === 'PROJECT'
                          ? 'New Project'
                          : item.entityType === 'RESALE'
                            ? 'Resale Home'
                            : 'Rental'}
                      </span>
                      <span>{item.statusLabel}</span>
                    </div>
                    <h2 className="text-base font-display font-bold text-[#111111] group-hover:text-[#E85D3F] transition-colors mt-1 line-clamp-1">
                      {item.title}
                    </h2>
                    <div className="flex items-center gap-1.5 text-xs text-neutral-600 font-body mt-1">
                      <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      <span className="truncate">
                        {item.locationName}
                        {item.bhkLabel ? ` · ${item.bhkLabel}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-neutral-100 flex items-center justify-between">
                    <span className="text-sm font-display font-bold text-[#111111] tabular-nums">
                      {item.priceDisplay}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-display font-semibold text-[#E85D3F]">
                      <span>View</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
