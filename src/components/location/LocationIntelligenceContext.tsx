'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  GPS_MOVEMENT_POLICY,
  type LocationTriggerContext,
  type PublicVisitorLocationContextDto,
} from '@/src/domain/locationIntelligence/entities';
import { useCustomerAuth } from '@/src/components/customer/CustomerAuthContext';
import { useVisitorTelemetry } from '@/src/components/telemetry/VisitorTelemetryProvider';
import { GpsConsentModal } from './GpsConsentModal';
import { FirstVisitLocationBanner } from './FirstVisitLocationBanner';
import { writeFirstVisitLocationDecision } from './firstVisitEligibility';

export interface ActiveGpsCoords {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  updatedAt: string;
}

interface WatchIdentityBinding {
  visitorId: string | null;
  sessionId: string | null;
  customerId: string | null;
}

export type BrowserGeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'unknown';

export interface CurrentLocationOutcome {
  mode: 'GPS' | 'APPROXIMATE';
  nearestLocationName: string | null;
  nearestLocationSlug: string | null;
}

interface LocationIntelligenceContextValue {
  context: PublicVisitorLocationContextDto | null;
  loading: boolean;
  activeCoords: ActiveGpsCoords | null;
  hasActiveGps: boolean;
  permissionState: BrowserGeoPermissionState;
  gpsBusy: boolean;
  gpsError: string | null;
  refreshContext: () => Promise<void>;
  openGpsConsentModal: (
    triggerContext?: LocationTriggerContext,
    onGranted?: (coords: ActiveGpsCoords) => void
  ) => void;
  requestCurrentLocation: (options?: {
    triggerContext?: LocationTriggerContext;
    forceRefresh?: boolean;
    onResolved?: (outcome: CurrentLocationOutcome) => void;
  }) => Promise<void>;
  revokeGps: (triggerContext?: LocationTriggerContext) => Promise<boolean>;
}

const LocationIntelligenceContext = createContext<LocationIntelligenceContextValue | null>(null);

export function useLocationIntelligence(): LocationIntelligenceContextValue {
  const ctx = useContext(LocationIntelligenceContext);
  if (!ctx) {
    return {
      context: null,
      loading: false,
      activeCoords: null,
      hasActiveGps: false,
      permissionState: 'unknown',
      gpsBusy: false,
      gpsError: null,
      refreshContext: async () => {},
      openGpsConsentModal: () => {},
      requestCurrentLocation: async () => {},
      revokeGps: async () => false,
    };
  }
  return ctx;
}

export function LocationIntelligenceProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname?.startsWith('/admin'));
  const { customer } = useCustomerAuth();
  const { optedOut } = useVisitorTelemetry();
  const currentCustomerId = customer?.id ?? null;

  const [context, setContext] = useState<PublicVisitorLocationContextDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeCoords, setActiveCoords] = useState<ActiveGpsCoords | null>(null);
  const [permissionState, setPermissionState] = useState<BrowserGeoPermissionState>('unknown');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [pendingTrigger, setPendingTrigger] = useState<LocationTriggerContext>('FIND_NEAR_ME');
  const onGrantedCallbackRef = useRef<((coords: ActiveGpsCoords) => void) | null>(null);
  const onResolvedCallbackRef = useRef<((outcome: CurrentLocationOutcome) => void) | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastWatchSentAtRef = useRef<number>(0);
  const watchBindingRef = useRef<WatchIdentityBinding | null>(null);
  const currentCustomerIdRef = useRef<string | null>(currentCustomerId);
  const optedOutRef = useRef<boolean>(optedOut);
  const prevCustomerIdRef = useRef<string | null | undefined>(undefined);
  const prevOptedOutRef = useRef<boolean | undefined>(undefined);

  currentCustomerIdRef.current = currentCustomerId;
  optedOutRef.current = optedOut;

  const stopForegroundWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    watchBindingRef.current = null;
  }, []);

  const refreshContext = useCallback(async () => {
    if (isAdminRoute) return;
    try {
      setLoading(true);
      const res = await fetch('/api/location/context', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json.data) {
          setContext(json.data);
          const nextData = json.data as PublicVisitorLocationContextDto;
          const binding = watchBindingRef.current;
          const visitorRotated =
            binding?.visitorId && nextData.visitorId && binding.visitorId !== nextData.visitorId;
          const sessionRotated =
            binding?.sessionId && nextData.sessionId && binding.sessionId !== nextData.sessionId;
          if (
            nextData.optedOut ||
            nextData.gpsConsent?.status !== 'GRANTED' ||
            !nextData.activeSessionGps?.shared ||
            visitorRotated ||
            sessionRotated
          ) {
            setActiveCoords(null);
            stopForegroundWatch();
          }
        }
      }
    } catch {
      // Non-blocking context fetch
    } finally {
      setLoading(false);
    }
  }, [isAdminRoute, stopForegroundWatch]);

  useEffect(() => {
    if (isAdminRoute) return;
    refreshContext();
  }, [isAdminRoute, refreshContext]);

  // Immediately terminate any active GPS watcher on logout, customer switch, or identity change
  useEffect(() => {
    if (isAdminRoute) return;
    if (prevCustomerIdRef.current === undefined) {
      prevCustomerIdRef.current = currentCustomerId;
      return;
    }
    if (prevCustomerIdRef.current !== currentCustomerId) {
      prevCustomerIdRef.current = currentCustomerId;
      stopForegroundWatch();
      setActiveCoords(null);
      setGpsError(null);
      setModalOpen(false);
      onGrantedCallbackRef.current = null;
      void refreshContext();
    }
  }, [currentCustomerId, isAdminRoute, refreshContext, stopForegroundWatch]);

  // Immediately terminate any active GPS watcher when privacy opt-out is enabled
  useEffect(() => {
    if (isAdminRoute) return;
    if (prevOptedOutRef.current === undefined) {
      prevOptedOutRef.current = optedOut;
      return;
    }
    if (prevOptedOutRef.current !== optedOut) {
      prevOptedOutRef.current = optedOut;
      if (optedOut) {
        stopForegroundWatch();
        setActiveCoords(null);
        setGpsError(null);
        setModalOpen(false);
        onGrantedCallbackRef.current = null;
      }
      void refreshContext();
    }
  }, [optedOut, isAdminRoute, refreshContext, stopForegroundWatch]);

  // Observe browser Geolocation permission state without ever triggering a prompt on mount
  useEffect(() => {
    if (isAdminRoute || typeof navigator === 'undefined') return;
    if (!('geolocation' in navigator)) {
      setPermissionState('unsupported');
      return;
    }
    if (!('permissions' in navigator) || typeof navigator.permissions.query !== 'function') {
      setPermissionState('unknown');
      return;
    }
    let cancelled = false;
    let statusRef: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (!statusRef) return;
      setPermissionState(statusRef.state as BrowserGeoPermissionState);
      if (statusRef.state !== 'granted') {
        stopForegroundWatch();
        setActiveCoords(null);
      }
    };
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((permStatus) => {
        if (cancelled) return;
        statusRef = permStatus;
        setPermissionState(permStatus.state as BrowserGeoPermissionState);
        permStatus.addEventListener?.('change', handlePermChange);
      })
      .catch(() => {
        if (!cancelled) setPermissionState('unknown');
      });
    return () => {
      cancelled = true;
      statusRef?.removeEventListener?.('change', handlePermChange);
    };
  }, [isAdminRoute, stopForegroundWatch]);

  useEffect(() => {
    return () => {
      stopForegroundWatch();
    };
  }, [stopForegroundWatch]);

  const sendGpsFixToServer = useCallback(
    async (
      latitude: number,
      longitude: number,
      accuracyMeters: number | null,
      triggerContext: LocationTriggerContext,
      binding?: WatchIdentityBinding | null
    ) => {
      const payload: Record<string, unknown> = {
        latitude,
        longitude,
        accuracyMeters,
        consentGranted: true,
        triggerContext,
        pagePath: pathname || '/nearby',
      };
      if (triggerContext === 'SESSION_WATCH' && binding) {
        if (binding.visitorId) payload.expectedVisitorId = binding.visitorId;
        if (binding.sessionId) payload.expectedSessionId = binding.sessionId;
        payload.expectedCustomerId = binding.customerId ?? null;
      }
      const res = await fetch('/api/location/gps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const err = new Error(json?.error || 'Could not save location fix.') as Error & {
          status?: number;
          code?: string;
        };
        err.status = res.status;
        err.code = json?.code;
        throw err;
      }
      return json.data;
    },
    [pathname]
  );

  const startForegroundWatch = useCallback(
    (binding: WatchIdentityBinding) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
      if (optedOutRef.current) return;
      // Always replace any prior watcher so stale bindings cannot survive
      stopForegroundWatch();
      watchBindingRef.current = binding;

      try {
        watchIdRef.current = navigator.geolocation.watchPosition(
          async (pos) => {
            const activeBinding = watchBindingRef.current;
            // Verify client identity & opt-out state BEFORE touching state or network
            if (
              !activeBinding ||
              optedOutRef.current ||
              (activeBinding.customerId ?? null) !== (currentCustomerIdRef.current ?? null)
            ) {
              stopForegroundWatch();
              setActiveCoords(null);
              return;
            }

            const now = Date.now();
            // Client-side throttle: at most once every 45 seconds for foreground watch
            if (now - lastWatchSentAtRef.current < 45_000) return;
            const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
            if (acc !== null && acc > GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS) return;

            lastWatchSentAtRef.current = now;
            const coords: ActiveGpsCoords = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: acc,
              updatedAt: new Date().toISOString(),
            };
            try {
              await sendGpsFixToServer(
                coords.latitude,
                coords.longitude,
                coords.accuracyMeters,
                'SESSION_WATCH',
                activeBinding
              );
              setActiveCoords(coords);
              await refreshContext();
            } catch (err: any) {
              if (err?.status === 409 || err?.status === 400) {
                // Server rejected stale/mismatched or revoked session — immediately terminate watcher
                stopForegroundWatch();
                setActiveCoords(null);
                await refreshContext();
              }
            }
          },
          () => {
            // Silently stop watch if permission revoked in browser
            stopForegroundWatch();
            setActiveCoords(null);
          },
          {
            enableHighAccuracy: false,
            maximumAge: 60_000,
            timeout: 12_000,
          }
        );
      } catch {
        // Ignore if geolocation watch unsupported
      }
    },
    [refreshContext, sendGpsFixToServer, stopForegroundWatch]
  );

  const openGpsConsentModal = useCallback(
    (
      triggerContext: LocationTriggerContext = 'FIND_NEAR_ME',
      onGranted?: (coords: ActiveGpsCoords) => void
    ) => {
      setGpsError(null);
      setPendingTrigger(triggerContext);
      onGrantedCallbackRef.current = onGranted || null;
      setModalOpen(true);
    },
    []
  );

  const executeGpsConsentRequest = useCallback(
    async (
      triggerContext: LocationTriggerContext
    ): Promise<{
      status: 'granted' | 'denied' | 'error';
      coords?: ActiveGpsCoords;
      message?: string;
    }> => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        const msg =
          'Browser geolocation is not supported on this device. You can select a Kolkata locality manually.';
        setGpsError(msg);
        return { status: 'error', message: msg };
      }

      setGpsBusy(true);
      setGpsError(null);

      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 12_000,
            maximumAge: 30_000,
          });
        });

        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;

        if (
          accuracyMeters !== null &&
          accuracyMeters > GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS
        ) {
          const msg = `Your device's location accuracy (${accuracyMeters.toLocaleString(
            'en-IN'
          )} m) is too coarse (maximum allowed is ${GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS.toLocaleString(
            'en-IN'
          )} m). Please try again or pick a Kolkata locality manually.`;
          setGpsError(msg);
          return { status: 'error', message: msg };
        }

        const saved = await sendGpsFixToServer(
          position.coords.latitude,
          position.coords.longitude,
          accuracyMeters,
          triggerContext
        );

        const coords: ActiveGpsCoords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters,
          updatedAt: new Date().toISOString(),
        };
        lastWatchSentAtRef.current = Date.now();
        setActiveCoords(coords);
        writeFirstVisitLocationDecision('granted');
        await refreshContext();
        startForegroundWatch({
          visitorId: saved?.visitorId ?? context?.visitorId ?? null,
          sessionId: saved?.sessionId ?? context?.sessionId ?? null,
          customerId: currentCustomerIdRef.current ?? null,
        });
        setModalOpen(false);

        if (onGrantedCallbackRef.current) {
          const cb = onGrantedCallbackRef.current;
          onGrantedCallbackRef.current = null;
          cb(coords);
        }

        if (onResolvedCallbackRef.current) {
          const cb = onResolvedCallbackRef.current;
          onResolvedCallbackRef.current = null;
          cb({
            mode: 'GPS',
            nearestLocationName: saved?.nearestMicroMarket?.name ?? null,
            nearestLocationSlug: saved?.nearestMicroMarket?.slug ?? null,
          });
        }

        return { status: 'granted', coords };
      } catch (err: any) {
        if (err && typeof err.code === 'number') {
          if (err.code === 1) {
            // User denied browser permission prompt
            const msg =
              'Location access was denied in your browser. You can browse nearby properties by choosing any Kolkata locality instead.';
            setGpsError(msg);
            writeFirstVisitLocationDecision('declined');
            try {
              await fetch('/api/location/consent', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  consentStatus: 'DENIED',
                  triggerContext,
                }),
              });
              await refreshContext();
            } catch {
              // Non-fatal
            }
            return { status: 'denied', message: msg };
          }
          if (err.code === 3) {
            const msg =
              'Location request timed out. Please try again or pick a Kolkata locality manually.';
            setGpsError(msg);
            return { status: 'error', message: msg };
          }
          const msg =
            'Unable to determine your GPS location right now. You can pick a Kolkata locality instead.';
          setGpsError(msg);
          return { status: 'error', message: msg };
        }
        const msg = err?.message || 'Unable to access your location right now.';
        setGpsError(msg);
        return { status: 'error', message: msg };
      } finally {
        setGpsBusy(false);
      }
    },
    [
      context?.sessionId,
      context?.visitorId,
      refreshContext,
      sendGpsFixToServer,
      startForegroundWatch,
    ]
  );

  const handleConfirmGps = useCallback(async () => {
    await executeGpsConsentRequest(pendingTrigger);
  }, [executeGpsConsentRequest, pendingTrigger]);

  const recordDeclinedConsent = useCallback(
    async (triggerContext: LocationTriggerContext) => {
      setModalOpen(false);
      setGpsError(null);
      onGrantedCallbackRef.current = null;
      writeFirstVisitLocationDecision('declined');
      try {
        await fetch('/api/location/consent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentStatus: 'DENIED',
            triggerContext,
          }),
        });
        await refreshContext();
      } catch {
        // Non-fatal
      }
    },
    [refreshContext]
  );

  const handleDeclineGps = useCallback(async () => {
    await recordDeclinedConsent(pendingTrigger);
  }, [pendingTrigger, recordDeclinedConsent]);

  const handleFirstVisitEnable = useCallback(() => {
    return executeGpsConsentRequest('FIRST_VISIT_BANNER');
  }, [executeGpsConsentRequest]);

  const handleFirstVisitDecline = useCallback(() => {
    return recordDeclinedConsent('FIRST_VISIT_BANNER');
  }, [recordDeclinedConsent]);

  const hasActiveGps = Boolean(
    !optedOut &&
      context?.gpsConsent?.status === 'GRANTED' &&
      (activeCoords || context?.activeSessionGps?.shared)
  );

  const handleUseApproximateFallback = useCallback(() => {
    setModalOpen(false);
    setGpsError(null);
    onGrantedCallbackRef.current = null;
    const cb = onResolvedCallbackRef.current;
    onResolvedCallbackRef.current = null;
    if (cb) {
      cb({
        mode: 'APPROXIMATE',
        nearestLocationName: context?.approximateOrigin?.city ?? 'Kolkata',
        nearestLocationSlug: null,
      });
    }
  }, [context?.approximateOrigin?.city]);

  /**
   * Single unified entry point for "Use my current location" across all search bars.
   * Reuses active consented session GPS when available; otherwise enforces explicit
   * application consent via GpsConsentModal BEFORE invoking navigator.geolocation.
   */
  const requestCurrentLocation = useCallback(
    async (options?: {
      triggerContext?: LocationTriggerContext;
      forceRefresh?: boolean;
      onResolved?: (outcome: CurrentLocationOutcome) => void;
    }) => {
      const triggerContext = options?.triggerContext ?? 'SEARCH_BAR';
      const onResolved = options?.onResolved;

      // 1. Reuse existing active consented GPS immediately (zero duplicate GPS/API calls)
      if (!options?.forceRefresh && hasActiveGps) {
        onResolved?.({
          mode: 'GPS',
          nearestLocationName: context?.activeSessionGps?.nearestLocationName ?? null,
          nearestLocationSlug: context?.activeSessionGps?.nearestLocationSlug ?? null,
        });
        return;
      }

      // 2. If user previously granted BOTH app consent and browser permission, refresh directly
      if (
        !optedOut &&
        context?.gpsConsent?.status === 'GRANTED' &&
        permissionState === 'granted'
      ) {
        onResolvedCallbackRef.current = onResolved || null;
        const result = await executeGpsConsentRequest(triggerContext);
        if (result.status !== 'granted') {
          setPendingTrigger(triggerContext);
          setModalOpen(true);
        }
        return;
      }

      // 3. Otherwise (NOT_ASKED, DENIED, REVOKED, EXPIRED, or prompt required):
      // ALWAYS show explicit consent explanation first before triggering browser geolocation.
      setGpsError(null);
      setPendingTrigger(triggerContext);
      onGrantedCallbackRef.current = null;
      onResolvedCallbackRef.current = onResolved || null;
      setModalOpen(true);
    },
    [
      context?.activeSessionGps?.nearestLocationName,
      context?.activeSessionGps?.nearestLocationSlug,
      context?.gpsConsent?.status,
      executeGpsConsentRequest,
      hasActiveGps,
      optedOut,
      permissionState,
    ]
  );

  const revokeGps = useCallback(
    async (triggerContext: LocationTriggerContext = 'ACCOUNT_PREFERENCES'): Promise<boolean> => {
      stopForegroundWatch();
      setActiveCoords(null);
      setGpsError(null);
      try {
        const res = await fetch('/api/location/consent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentStatus: 'REVOKED',
            triggerContext,
          }),
        });
        await refreshContext();
        return res.ok;
      } catch {
        return false;
      }
    },
    [refreshContext, stopForegroundWatch]
  );

  return (
    <LocationIntelligenceContext.Provider
      value={{
        context,
        loading,
        activeCoords,
        hasActiveGps,
        permissionState,
        gpsBusy,
        gpsError,
        refreshContext,
        openGpsConsentModal,
        requestCurrentLocation,
        revokeGps,
      }}
    >
      {children}
      {!isAdminRoute && modalOpen && (
        <GpsConsentModal
          busy={gpsBusy}
          error={gpsError}
          consentStatus={context?.gpsConsent?.status || 'NOT_ASKED'}
          approximateCity={context?.approximateOrigin?.city || null}
          onConfirm={handleConfirmGps}
          onDecline={handleDeclineGps}
          onUseApproximate={
            onResolvedCallbackRef.current ? handleUseApproximateFallback : undefined
          }
          onClose={() => {
            setModalOpen(false);
            setGpsError(null);
            onResolvedCallbackRef.current = null;
          }}
        />
      )}
      {!isAdminRoute && (
        <FirstVisitLocationBanner
          isAdminRoute={isAdminRoute}
          loading={loading}
          context={context}
          optedOut={optedOut}
          modalOpen={modalOpen}
          hasActiveCoords={Boolean(activeCoords)}
          busy={gpsBusy}
          onEnableLocation={handleFirstVisitEnable}
          onDeclineLocation={handleFirstVisitDecline}
        />
      )}
    </LocationIntelligenceContext.Provider>
  );
}
