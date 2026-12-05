'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { Compass, Loader2, MapPin, ShieldCheck, X } from 'lucide-react';
import type { LocationConsentStatus } from '@/src/domain/locationIntelligence/entities';

interface GpsConsentModalProps {
  busy: boolean;
  error: string | null;
  consentStatus?: LocationConsentStatus;
  approximateCity?: string | null;
  onConfirm: () => void;
  onDecline: () => void;
  onUseApproximate?: () => void;
  onClose: () => void;
}

export function GpsConsentModal({
  busy,
  error,
  consentStatus = 'NOT_ASKED',
  approximateCity = null,
  onConfirm,
  onDecline,
  onUseApproximate,
  onClose,
}: GpsConsentModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  const isPreviouslyDenied = consentStatus === 'DENIED';
  const showFallbackActions = Boolean(error || isPreviouslyDenied);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gps-consent-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
    >
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!busy) onClose();
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md bg-white rounded-2xl border border-neutral-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-neutral-100 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFF5EE] border border-[rgba(232,93,63,0.2)] flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5 text-[#E85D3F]" />
            </div>
            <div>
              <h2
                id="gps-consent-modal-title"
                className="text-lg font-display font-bold text-[#111111] leading-snug"
              >
                Share your location to find nearby homes
              </h2>
              <p className="text-xs text-neutral-500 font-body mt-0.5">
                Explicit permission required · Kolkata property proximity
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close location permission dialog"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-neutral-700 font-body leading-relaxed">
            Great Homes uses your browser’s GPS only when you request it to calculate distances to
            verified residential projects, resale flats, and rentals near you.
          </p>

          <div className="p-3.5 rounded-xl bg-[#FAFAF8] border border-neutral-200/80 space-y-2 text-xs text-neutral-600 font-body">
            <div className="flex items-center gap-2 font-display font-semibold text-neutral-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Your Location Privacy Controls</span>
            </div>
            <ul className="space-y-1 pl-6 list-disc text-neutral-600">
              <li>Precise GPS coordinates are automatically cleared after 30 days.</li>
              <li>Never sold or shared with third-party data brokers or ad networks.</li>
              <li>Revoke access and erase coordinates anytime in Account Preferences.</li>
            </ul>
          </div>

          {showFallbackActions && (
            <div
              data-testid="gps-fallback-panel"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-body space-y-2.5"
            >
              <p className="leading-relaxed">
                {error ||
                  'Browser location access was previously declined. You can re-enable location in your browser settings, or continue with approximate area search.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {onUseApproximate && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onUseApproximate}
                    data-testid="gps-use-approximate-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 hover:bg-amber-100/70 font-display font-semibold transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#E85D3F]" />
                    <span>
                      Continue with approximate location
                      {approximateCity ? ` (${approximateCity})` : ''}
                    </span>
                  </button>
                )}
                <Link
                  href="/nearby"
                  onClick={onClose}
                  className="inline-flex items-center font-display font-semibold text-[#E85D3F] hover:underline px-1 py-1"
                >
                  Choose a Kolkata locality manually →
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-neutral-50 border-t border-neutral-100 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="min-h-[44px] w-full sm:w-auto px-4 py-2.5 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Not now
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            data-testid="gps-consent-confirm-btn"
            className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {busy ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Requesting Location…</span>
              </>
            ) : (
              <>
                <Compass className="w-3.5 h-3.5 text-[#E85D3F]" />
                <span>Enable my location</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
