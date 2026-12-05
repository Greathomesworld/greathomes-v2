'use client';

import React from 'react';
import { LocateFixed, Loader2, MapPin, AlertCircle } from 'lucide-react';
import {
  useLocationIntelligence,
  type CurrentLocationOutcome,
} from '@/src/components/location/LocationIntelligenceContext';
import type { LocationTriggerContext } from '@/src/domain/locationIntelligence/entities';

interface UseCurrentLocationActionProps {
  /** Visual presentation tailored to the search bar surface */
  variant?: 'inline-icon' | 'bar' | 'dropdown-row' | 'filter-btn' | 'mobile-row';
  triggerContext?: LocationTriggerContext;
  /** Whether current page/search is already showing near-me results */
  isNearMeActive?: boolean;
  /** Called ONLY after explicit user click resolves to GPS or approximate fallback */
  onLocationResolved: (outcome: CurrentLocationOutcome) => void;
  className?: string;
}

/**
 * Reusable "Use my current location" action for all Great Homes search surfaces.
 * Uses the single LocationIntelligenceContext consent & GPS pipeline.
 * NEVER triggers geolocation on mount, input focus, typing, or filter change.
 */
export function UseCurrentLocationAction({
  variant = 'bar',
  triggerContext = 'SEARCH_BAR',
  isNearMeActive = false,
  onLocationResolved,
  className = '',
}: UseCurrentLocationActionProps) {
  const {
    context,
    hasActiveGps,
    permissionState,
    gpsBusy,
    requestCurrentLocation,
  } = useLocationIntelligence();

  const consentStatus = context?.gpsConsent?.status || 'NOT_ASKED';
  const isDenied = permissionState === 'denied' || consentStatus === 'DENIED';
  const isUnsupported = permissionState === 'unsupported';
  const nearestName = context?.activeSessionGps?.nearestLocationName || null;
  const approxCity = context?.approximateOrigin?.city || null;

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    void requestCurrentLocation({
      triggerContext,
      onResolved: onLocationResolved,
    });
  };

  if (variant === 'inline-icon') {
    const titleText = gpsBusy
      ? 'Finding your current location…'
      : hasActiveGps
        ? `Use my current location (${nearestName ? `Near ${nearestName}` : 'Current location active'})`
        : isDenied
          ? 'Location blocked — click to use approximate location or choose locality'
          : 'Use my current location';

    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={gpsBusy}
        title={titleText}
        aria-label="Use my current location"
        data-testid="search-use-location-icon-btn"
        className={`inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-60 ${
          hasActiveGps || isNearMeActive
            ? 'text-[#FF5A1F] bg-[#FFF5F0] hover:bg-[#FFE8DC]'
            : isDenied
              ? 'text-amber-600 hover:bg-amber-50'
              : 'text-neutral-600 hover:text-[#FF5A1F] hover:bg-neutral-100'
        } ${className}`}
      >
        {gpsBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : (
          <LocateFixed className="w-4 h-4" aria-hidden="true" />
        )}
      </button>
    );
  }

  if (variant === 'filter-btn') {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={gpsBusy}
        data-testid="filter-use-current-location-btn"
        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-display font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60 ${
          isNearMeActive || hasActiveGps
            ? 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.4)] hover:bg-[#FDEAE0]'
            : 'bg-[#111111] text-white hover:bg-neutral-800 border border-[#111111]'
        } ${className}`}
      >
        {gpsBusy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {gpsBusy
            ? 'Locating…'
            : isNearMeActive
              ? 'Near your current location'
              : 'Use my current location'}
        </span>
      </button>
    );
  }

  if (variant === 'dropdown-row' || variant === 'mobile-row') {
    const statusSubtext = gpsBusy
      ? 'Finding verified properties near you…'
      : hasActiveGps
        ? nearestName
          ? `Current location active · Near ${nearestName}`
          : 'Current location active · Sort by nearest first'
        : isUnsupported
          ? 'Location unavailable on this device · Continue with approximate area'
          : isDenied
            ? `Location denied · Continue with approximate location${approxCity ? ` (${approxCity})` : ''} or manual locality`
            : 'Find verified projects, resale homes & rentals nearest to you';

    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={gpsBusy}
        data-testid="search-use-current-location-btn"
        className={`w-full flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
          variant === 'mobile-row'
            ? 'min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-[#FAFAF8] hover:border-[#E85D3F]/50 hover:bg-[#FFF5EE]/60'
            : 'px-4 py-3 border-b border-neutral-100 bg-[#FAFAF8]/80 hover:bg-[#FFF5EE]/70'
        } ${className}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              hasActiveGps
                ? 'bg-[#E85D3F] text-white'
                : isDenied || isUnsupported
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.2)]'
            }`}
          >
            {gpsBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : isDenied || isUnsupported ? (
              <AlertCircle className="w-4 h-4" aria-hidden="true" />
            ) : (
              <LocateFixed className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <span className="block text-xs sm:text-sm font-display font-semibold text-[#111111] truncate">
              {gpsBusy
                ? 'Detecting your current location…'
                : hasActiveGps
                  ? 'Near your current location'
                  : 'Use my current location'}
            </span>
            <span className="block text-[11px] text-neutral-500 font-body truncate">
              {statusSubtext}
            </span>
          </div>
        </div>
        <span className="text-[11px] font-display font-semibold text-[#E85D3F] shrink-0">
          {hasActiveGps ? 'Search nearby' : isDenied ? 'Options' : 'Locate'}
        </span>
      </button>
    );
  }

  // Default 'bar' variant — compact visible strip directly beneath a search input
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        disabled={gpsBusy}
        data-testid="search-use-current-location-btn"
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
          hasActiveGps
            ? 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.3)] hover:bg-[#FDEAE0]'
            : 'bg-neutral-50 text-neutral-800 hover:text-[#E85D3F] hover:bg-[#FFF5EE]/70 border border-neutral-200/80'
        }`}
      >
        {gpsBusy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E85D3F]" aria-hidden="true" />
        ) : (
          <LocateFixed className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
        )}
        <span>
          {gpsBusy
            ? 'Locating…'
            : hasActiveGps
              ? 'Use my current location'
              : 'Use my current location'}
        </span>
      </button>

      <span className="inline-flex items-center gap-1 text-[11px] font-body text-neutral-500">
        {hasActiveGps ? (
          <>
            <MapPin className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>
              Near your current location{nearestName ? ` · ${nearestName}` : ''}
            </span>
          </>
        ) : isDenied ? (
          <span>Location blocked · Approximate area or manual search available</span>
        ) : isUnsupported ? (
          <span>GPS unavailable · Enter any Kolkata locality</span>
        ) : (
          <span>Or enter a locality, project or developer</span>
        )}
      </span>
    </div>
  );
}
