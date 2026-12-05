'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Compass, Loader2, MapPin, ShieldCheck, X } from 'lucide-react';
import type { PublicVisitorLocationContextDto } from '@/src/domain/locationIntelligence/entities';
import {
  readFirstVisitLocationDecision,
  shouldShowFirstVisitLocationPrompt,
  writeFirstVisitLocationDecision,
  type BrowserGeoPermissionState,
  type FirstVisitLocationDecision,
} from './firstVisitEligibility';

export interface FirstVisitLocationBannerProps {
  isAdminRoute: boolean;
  loading: boolean;
  context: PublicVisitorLocationContextDto | null;
  optedOut: boolean;
  modalOpen: boolean;
  hasActiveCoords: boolean;
  busy: boolean;
  onEnableLocation: () => Promise<{
    status: 'granted' | 'denied' | 'error';
    message?: string;
  }>;
  onDeclineLocation: () => Promise<void>;
}

export function FirstVisitLocationBanner({
  isAdminRoute,
  loading,
  context,
  optedOut,
  modalOpen,
  hasActiveCoords,
  busy,
  onEnableLocation,
  onDeclineLocation,
}: FirstVisitLocationBannerProps) {
  const [readyToReveal, setReadyToReveal] = useState(false);
  const [localDecision, setLocalDecision] = useState<FirstVisitLocationDecision>('dismissed');
  const [geolocationSupported, setGeolocationSupported] = useState(false);
  const [browserPermissionState, setBrowserPermissionState] =
    useState<BrowserGeoPermissionState>('unknown');
  const [feedbackNotice, setFeedbackNotice] = useState<{
    tone: 'success' | 'fallback';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || isAdminRoute) return;

    setLocalDecision(readFirstVisitLocationDecision());
    setGeolocationSupported(typeof navigator !== 'undefined' && 'geolocation' in navigator);

    let cancelled = false;
    // Read-only permission query: NEVER triggers a browser permission prompt or calls navigator.geolocation
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (!cancelled) {
            setBrowserPermissionState(status.state as BrowserGeoPermissionState);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setBrowserPermissionState('unknown');
          }
        });
    }

    const timer = window.setTimeout(() => {
      if (!cancelled) setReadyToReveal(true);
    }, 900);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isAdminRoute]);

  // Immediately clear any visible notice if the user opts out or enters admin
  useEffect(() => {
    if (optedOut || isAdminRoute) {
      setFeedbackNotice(null);
    }
  }, [optedOut, isAdminRoute]);

  const isEligible =
    readyToReveal &&
    shouldShowFirstVisitLocationPrompt({
      isAdminRoute,
      loading,
      context,
      optedOut,
      modalOpen,
      hasActiveCoords,
      localDecision,
      geolocationSupported,
      browserPermissionState,
    });

  if (!isEligible && !feedbackNotice) {
    return null;
  }

  const approxCity = context?.approximateOrigin?.city || 'Kolkata';

  const handleEnableClick = async () => {
    const result = await onEnableLocation();
    if (result.status === 'granted') {
      writeFirstVisitLocationDecision('granted');
      setLocalDecision('granted');
      setFeedbackNotice({
        tone: 'success',
        text: 'Location enabled. Nearby Kolkata homes and distances are now active.',
      });
      window.setTimeout(() => {
        setFeedbackNotice(null);
      }, 3600);
    } else if (result.status === 'denied') {
      writeFirstVisitLocationDecision('declined');
      setLocalDecision('declined');
      setFeedbackNotice({
        tone: 'fallback',
        text: `Browser location was not granted. Continuing with approximate ${approxCity} area discovery.`,
      });
    } else {
      setFeedbackNotice({
        tone: 'fallback',
        text:
          result.message ||
          `Unable to read GPS right now. Continuing with approximate ${approxCity} area discovery.`,
      });
    }
  };

  const handleDeclineClick = async () => {
    writeFirstVisitLocationDecision('declined');
    setLocalDecision('declined');
    setFeedbackNotice(null);
    await onDeclineLocation();
  };

  if (feedbackNotice) {
    return (
      <aside
        role="status"
        aria-live="polite"
        data-testid="first-visit-location-feedback"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] inset-x-3 sm:inset-x-auto sm:right-5 md:bottom-5 z-40 sm:w-[380px] bg-white border border-neutral-200 shadow-lg rounded-xl p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {feedbackNotice.tone === 'success' ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <MapPin className="w-4 h-4 text-[#E85D3F] shrink-0 mt-0.5" />
            )}
            <div className="text-xs font-body text-neutral-700 leading-relaxed space-y-1.5">
              <p>{feedbackNotice.text}</p>
              <Link
                href="/nearby"
                onClick={() => setFeedbackNotice(null)}
                className="inline-block font-display font-semibold text-neutral-900 hover:text-[#E85D3F] transition-colors"
              >
                Explore Nearby Properties →
              </Link>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackNotice(null)}
            aria-label="Dismiss location notice"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      role="region"
      aria-label="Nearby property location preference"
      data-testid="first-visit-location-banner"
      className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] inset-x-3 sm:inset-x-auto sm:right-5 md:bottom-5 z-40 sm:w-[392px] bg-white border border-neutral-200 shadow-xl rounded-xl p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#FFF5EE] border border-[rgba(232,93,63,0.22)] flex items-center justify-center shrink-0 mt-0.5">
            <Compass className="w-4 h-4 text-[#E85D3F]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-display font-bold text-[#111111] leading-snug">
              Discover nearby Kolkata properties
            </h2>
            <p className="mt-1 text-xs font-body text-neutral-600 leading-relaxed">
              Share your location to rank verified projects, resale flats, and rentals closest to
              you. Approximate {approxCity} area browsing remains available without GPS.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleDeclineClick}
          aria-label="Dismiss location prompt"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3.5 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={handleDeclineClick}
          data-testid="first-visit-gps-decline-btn"
          className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
        >
          Not now
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleEnableClick}
          data-testid="first-visit-gps-enable-btn"
          className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto px-4 py-2 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Checking location…</span>
            </>
          ) : (
            <>
              <Compass className="w-3.5 h-3.5 text-[#E85D3F]" />
              <span>Enable my location</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
