'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { LocateFixed, MapPin, RotateCcw, AlertTriangle, Loader2 } from 'lucide-react';
import { useDiscoveryNavigation } from './DiscoveryNavigationContext';
import { useLocationIntelligence } from '@/src/components/location/LocationIntelligenceContext';
import type { ServerDiscoveryProximityMeta } from '@/src/domain/locationIntelligence/services/serverProximityResolver';

interface DiscoveryNearbyBannerProps {
  mode: 'buy' | 'rent' | 'projects';
  meta: ServerDiscoveryProximityMeta;
  totalCount: number;
}

const RADIUS_OPTIONS = [3, 5, 10, 25];

const SUGGESTED_CORRIDORS = [
  { name: 'New Town', slug: 'new-town' },
  { name: 'Rajarhat', slug: 'rajarhat' },
  { name: 'Salt Lake', slug: 'salt-lake' },
  { name: 'EM Bypass', slug: 'em-bypass' },
  { name: 'Ballygunge', slug: 'ballygunge' },
  { name: 'Tollygunge', slug: 'tollygunge' },
];

export function DiscoveryNearbyBanner({
  mode,
  meta,
  totalCount,
}: DiscoveryNearbyBannerProps) {
  const pathname = usePathname();
  const { activeSearch, navigate } = useDiscoveryNavigation();
  const { requestCurrentLocation, gpsBusy } = useLocationIntelligence();

  const updateParams = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(activeSearch);
    params.delete('page');
    Object.entries(updates).forEach(([key, val]) => {
      if (val === null || val === '') params.delete(key);
      else params.set(key, val);
    });
    const qs = params.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname, {
      source: 'filter',
      scroll: false,
    });
  };

  const handleReturnToAllKolkata = () => {
    const params = new URLSearchParams(activeSearch);
    params.delete('nearMe');
    params.delete('radiusKm');
    params.delete('page');
    if ((params.get('sort') || '').toUpperCase() === 'NEAREST') {
      params.delete('sort');
    }
    const qs = params.toString();
    navigate(qs ? `${pathname}?${qs}` : pathname, {
      source: 'filter',
      scroll: false,
    });
  };

  const handleSelectLocality = (slug: string) => {
    const params = new URLSearchParams(activeSearch);
    params.delete('nearMe');
    params.delete('radiusKm');
    params.delete('page');
    if ((params.get('sort') || '').toUpperCase() === 'NEAREST') {
      params.delete('sort');
    }
    params.set('location', slug);
    navigate(`${pathname}?${params.toString()}`, {
      source: 'filter',
      scroll: false,
    });
  };

  const handleUpgradeToGps = () => {
    void requestCurrentLocation({
      triggerContext: 'DISCOVERY_FILTER',
      forceRefresh: true,
      onResolved: (outcome) => {
        updateParams({
          nearMe: outcome.mode === 'GPS' ? 'true' : 'approx',
          sort: 'NEAREST',
          location: null,
        });
      },
    });
  };

  const isPreciseGps = meta.source === 'GPS';
  const areaLabel = meta.nearestLocationName || meta.approximateCity || 'your area';
  const itemWord =
    mode === 'projects'
      ? totalCount === 1
        ? 'project'
        : 'projects'
      : mode === 'rent'
        ? totalCount === 1
          ? 'rental home'
          : 'rental homes'
        : totalCount === 1
          ? 'home'
          : 'homes';

  return (
    <div
      data-testid="discovery-nearby-banner"
      className="mb-6 rounded-xl border border-[rgba(232,93,63,0.22)] bg-[#FFF8F4] px-4 py-3.5 sm:px-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Location Status */}
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#E85D3F] text-white flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
            {isPreciseGps ? (
              <LocateFixed className="w-4 h-4" aria-hidden="true" />
            ) : (
              <MapPin className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-display font-bold text-[#111111]">
                {isPreciseGps
                  ? 'Near your current location'
                  : 'Near your approximate location'}
              </span>
              <span className="text-xs font-body text-neutral-600">
                · {areaLabel} ({meta.radiusKm} km radius)
              </span>
              <span className="text-xs font-display font-semibold text-[#E85D3F] tabular-nums">
                · {totalCount} {itemWord}
              </span>
            </div>

            <p className="text-xs font-body text-neutral-600 mt-0.5">
              {isPreciseGps ? (
                meta.inKolkataMetro ? (
                  meta.accuracyMeters && meta.accuracyMeters >= 1000 ? (
                    'Sorted by nearest first using approximate GPS precision. Distances are shown as rounded estimates.'
                  ) : (
                    'Sorted by nearest first. Resale and rental distances are generalized to their micro-market for owner privacy.'
                  )
                ) : (
                  'Your current location is outside active local listings. Expand your radius or pick a featured locality below.'
                )
              ) : (
                'Showing properties near your approximate area. Enable current location for closer results or choose a specific locality.'
              )}
            </p>
          </div>
        </div>

        {/* Controls: Radius + Upgrade GPS + Switch to Normal Search */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center rounded-lg border border-neutral-200 bg-white p-0.5"
            role="group"
            aria-label="Search radius"
          >
            {RADIUS_OPTIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateParams({ radiusKm: String(r) })}
                className={`px-2.5 py-1 rounded-md text-xs font-display font-semibold tabular-nums transition-colors cursor-pointer ${
                  meta.radiusKm === r
                    ? 'bg-[#111111] text-white'
                    : 'text-neutral-600 hover:text-[#111111]'
                }`}
              >
                {r} km
              </button>
            ))}
          </div>

          {!isPreciseGps && (
            <button
              type="button"
              disabled={gpsBusy}
              onClick={handleUpgradeToGps}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {gpsBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LocateFixed className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
              )}
              <span>Use my current location</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleReturnToAllKolkata}
            data-testid="discovery-exit-nearby-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-neutral-500" aria-hidden="true" />
            <span>Search all locations</span>
          </button>
        </div>
      </div>

      {/* Zero-Results Recovery Strip */}
      {totalCount === 0 && (
        <div className="mt-3 pt-3 border-t border-[rgba(232,93,63,0.16)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-body text-neutral-700">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>
              No verified {itemWord} matched within {meta.radiusKm} km. Try expanding to 25 km or explore a featured locality:
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {meta.radiusKm < 25 && (
              <button
                type="button"
                onClick={() => updateParams({ radiusKm: '25' })}
                className="px-2.5 py-1 rounded-lg bg-[#111111] text-white text-xs font-display font-semibold hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                Expand to 25 km
              </button>
            )}
            {SUGGESTED_CORRIDORS.map((loc) => (
              <button
                key={loc.slug}
                type="button"
                onClick={() => handleSelectLocality(loc.slug)}
                className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 hover:border-[#E85D3F] text-xs font-display font-medium text-neutral-800 hover:text-[#E85D3F] transition-colors cursor-pointer"
              >
                {loc.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
