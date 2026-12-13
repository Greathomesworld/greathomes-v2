'use client';

import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import Link from 'next/link';
import {
  MapPin,
  RotateCcw,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Info,
  Search,
  ZoomIn,
  ZoomOut,
  Crosshair,
  ArrowLeftRight,
  History,
  Lock,
  Loader2,
  X,
} from 'lucide-react';
import type { MapCoordinates, MapInstance } from '@/src/domain/locations/map/types';
import { cartoMapProvider } from '@/src/infrastructure/maps/carto/cartoProvider';
import {
  computeExactDistanceMeters,
} from '@/src/domain/projects/viewModels/projectLocationViewModel';
import {
  evaluateProjectCoordinateQuality,
  isWithinIndiaBounds,
  type ProjectCoordinateProvenanceSource,
} from '@/src/domain/projects/locationGovernance';
import type { CoordinateVerificationStatus } from '@/src/domain/projects/viewModels/projectLocationViewModel';
import {
  ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES,
  isLikelySwappedIndiaCoordinate,
  validateEvidenceUrl,
  type AdminPinAction,
  type AdminPinVerificationSource,
} from '@/src/domain/projects/pinVerificationService';
import { getAdminHeaders } from '@/src/lib/adminAuth';

export interface AdminProjectPinMapProps {
  /** When provided, enables full governed pin verification & audit persistence via API. */
  projectId?: string;
  projectName?: string;
  /** Current project-level coordinates (string, number, or null). */
  projectLat: string | number | null;
  projectLng: string | number | null;
  /** Optional street address & coordinate provenance metadata. */
  projectAddress?: string | null;
  coordinateSource?: ProjectCoordinateProvenanceSource | string | null;
  coordinateVerificationStatus?: string | null;
  coordinateNotes?: string | null;
  coordinateEvidenceUrl?: string | null;
  /** Parent Locality Master info (read-only reference, never mutated here). */
  locationMaster: {
    id: string;
    name: string;
    type?: string;
    city?: string | null;
    state?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  /** Callback when coordinates change locally (map click, drag, or manual typing). */
  onCoordinatesChange?: (lat: number | null, lng: number | null) => void;
  /** Callback after a governed pin save/verify/clear succeeds against the API. */
  onPinPersisted?: (payload: {
    latitude: number | null;
    longitude: number | null;
    coordinateSource: string | null;
    coordinateVerificationStatus: string | null;
    coordinateNotes: string | null;
    coordinateEvidenceUrl: string | null;
  }) => void;
}

interface PinAuditEntry {
  id: string;
  action: string;
  actorRole: string;
  actorStaffId: string | null;
  timestamp: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const INDIA_FALLBACK_CENTER: MapCoordinates = {
  latitude: 22.5726,
  longitude: 88.3639,
};

const SOURCE_LABELS: Record<AdminPinVerificationSource, string> = {
  ADMIN_MANUAL_PIN: 'Admin Manual Pin (Map Inspection)',
  RERA_SITE_RECORD: 'Official RERA Site Record',
  SITE_VISIT_GPS: 'On-Site Physical GPS Survey',
  GEOCODED_ADDRESS: 'Verified Street Address Geocode',
};

function parseCoord(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(6)) : null;
}

function formatCoords(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return 'Not set';
  }
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export function AdminProjectPinMap({
  projectId,
  projectName,
  projectLat,
  projectLng,
  projectAddress = null,
  coordinateSource = null,
  coordinateVerificationStatus = null,
  coordinateNotes = null,
  coordinateEvidenceUrl = null,
  locationMaster,
  onCoordinatesChange,
  onPinPersisted,
}: AdminProjectPinMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<MapInstance | null>(null);

  // Authoritative server-synced state (when projectId is provided)
  const [serverLoaded, setServerLoaded] = useState(false);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverVerified, setServerVerified] = useState(
    String(coordinateVerificationStatus || '').toUpperCase() === 'VERIFIED'
  );
  const [serverBaseline, setServerBaseline] = useState<{
    latitude: number | null;
    longitude: number | null;
    coordinateSource: string | null;
    coordinateVerificationStatus: string | null;
    coordinateVerifiedBy: string | null;
    coordinateVerifiedAt: string | null;
    coordinateNotes: string | null;
    coordinateEvidenceUrl: string | null;
  }>({
    latitude: parseCoord(projectLat),
    longitude: parseCoord(projectLng),
    coordinateSource: coordinateSource ? String(coordinateSource) : null,
    coordinateVerificationStatus: coordinateVerificationStatus
      ? String(coordinateVerificationStatus)
      : null,
    coordinateVerifiedBy: null,
    coordinateVerifiedAt: null,
    coordinateNotes: coordinateNotes ?? null,
    coordinateEvidenceUrl: coordinateEvidenceUrl ?? null,
  });
  const [permissions, setPermissions] = useState<{
    role: string | null;
    canEditPin: boolean;
    canVerifyPin: boolean;
  }>({
    role: null,
    canEditPin: true,
    canVerifyPin: true,
  });
  const [auditHistory, setAuditHistory] = useState<PinAuditEntry[]>([]);
  const [showAuditHistory, setShowAuditHistory] = useState(false);

  // Working form state (synced with map clicks, pin drags, and manual numeric inputs)
  const [latInput, setLatInput] = useState<string>(
    projectLat !== null && projectLat !== undefined ? String(projectLat) : ''
  );
  const [lngInput, setLngInput] = useState<string>(
    projectLng !== null && projectLng !== undefined ? String(projectLng) : ''
  );
  const [selectedSource, setSelectedSource] = useState<AdminPinVerificationSource>(
    ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES.includes(
      String(coordinateSource || '').toUpperCase() as AdminPinVerificationSource
    )
      ? (String(coordinateSource).toUpperCase() as AdminPinVerificationSource)
      : 'ADMIN_MANUAL_PIN'
  );
  const [notesInput, setNotesInput] = useState<string>(coordinateNotes || '');
  const [evidenceUrlInput, setEvidenceUrlInput] = useState<string>(coordinateEvidenceUrl || '');
  const [inputError, setInputError] = useState<string | null>(null);
  const [swappedSuggestion, setSwappedSuggestion] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [dirtyPin, setDirtyPin] = useState(false);

  // Locality/address search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);

  // Confirmation & persistence feedback state
  const [pendingAction, setPendingAction] = useState<AdminPinAction | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [confirmCentroid, setConfirmCentroid] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    code?: string;
    message: string;
    requiredMigration?: string;
  } | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  // Sync props when used in form-only mode (without projectId)
  useEffect(() => {
    if (projectId) return;
    setLatInput(projectLat !== null && projectLat !== undefined ? String(projectLat) : '');
    setLngInput(projectLng !== null && projectLng !== undefined ? String(projectLng) : '');
  }, [projectId, projectLat, projectLng]);

  // Fetch authoritative pin state + audit history when projectId is supplied
  const loadPinState = useCallback(async () => {
    if (!projectId) return;
    setServerLoading(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/admin/location-intelligence/projects/${projectId}/pin`, {
        headers: getAdminHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || `Failed to load pin state (HTTP ${res.status})`);
      }
      const data = await res.json();
      const proj = data.project;
      const nextLat = parseCoord(proj?.latitude);
      const nextLng = parseCoord(proj?.longitude);
      setLatInput(nextLat !== null ? String(nextLat) : '');
      setLngInput(nextLng !== null ? String(nextLng) : '');
      setServerVerified(Boolean(proj?.isCurrentlyVerified));
      setServerBaseline({
        latitude: nextLat,
        longitude: nextLng,
        coordinateSource: proj?.coordinateSource ?? null,
        coordinateVerificationStatus: proj?.coordinateVerificationStatus ?? null,
        coordinateVerifiedBy: proj?.coordinateVerifiedBy ?? null,
        coordinateVerifiedAt: proj?.coordinateVerifiedAt ?? null,
        coordinateNotes: proj?.coordinateNotes ?? null,
        coordinateEvidenceUrl: proj?.coordinateEvidenceUrl ?? null,
      });
      if (
        proj?.coordinateSource &&
        ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES.includes(
          String(proj.coordinateSource).toUpperCase() as AdminPinVerificationSource
        )
      ) {
        setSelectedSource(
          String(proj.coordinateSource).toUpperCase() as AdminPinVerificationSource
        );
      }
      setNotesInput(proj?.coordinateNotes || '');
      setEvidenceUrlInput(proj?.coordinateEvidenceUrl || '');
      if (data.permissions) {
        setPermissions({
          role: data.permissions.role ?? null,
          canEditPin: Boolean(data.permissions.canEditPin),
          canVerifyPin: Boolean(data.permissions.canVerifyPin),
        });
      }
      setAuditHistory(Array.isArray(data.auditHistory) ? data.auditHistory : []);
      setDirtyPin(false);
      setServerLoaded(true);
    } catch (err: any) {
      setSubmitError({
        message: err?.message || 'Unable to load project pin verification status.',
      });
    } finally {
      setServerLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (projectId) {
      loadPinState();
    }
  }, [projectId, loadPinState]);

  // Derived numeric working coordinates
  const workingLat = useMemo(() => parseCoord(latInput), [latInput]);
  const workingLng = useMemo(() => parseCoord(lngInput), [lngInput]);
  const hasValidWorkingPin = useMemo(
    () =>
      workingLat !== null &&
      workingLng !== null &&
      isWithinIndiaBounds(workingLat, workingLng),
    [workingLat, workingLng]
  );

  // Derived parent locality reference centroid (read-only)
  const localityCentroid = useMemo<MapCoordinates | null>(() => {
    const lLat = parseCoord(locationMaster?.latitude);
    const lLng = parseCoord(locationMaster?.longitude);
    if (lLat !== null && lLng !== null && isWithinIndiaBounds(lLat, lLng)) {
      return { latitude: lLat, longitude: lLng };
    }
    return null;
  }, [locationMaster?.latitude, locationMaster?.longitude]);

  const distanceFromCentroidMeters = useMemo(() => {
    if (!hasValidWorkingPin || !localityCentroid || workingLat === null || workingLng === null) {
      return null;
    }
    return Math.round(
      computeExactDistanceMeters(
        workingLat,
        workingLng,
        localityCentroid.latitude,
        localityCentroid.longitude
      )
    );
  }, [hasValidWorkingPin, localityCentroid, workingLat, workingLng]);

  const isNearLocalityCentroid =
    distanceFromCentroidMeters !== null && distanceFromCentroidMeters <= 25;

  // Live coordinate quality assessment
  // IMPORTANT: moving a pin does NOT automatically verify it!
  const effectiveStatusForPreview = dirtyPin
    ? 'UNVERIFIED'
    : serverBaseline.coordinateVerificationStatus || coordinateVerificationStatus || null;

  const qualityReport = useMemo(
    () =>
      evaluateProjectCoordinateQuality({
        projectLatitude: workingLat,
        projectLongitude: workingLng,
        address: projectAddress,
        coordinateSource: dirtyPin
          ? 'LEGACY_UNVERIFIED'
          : (serverBaseline.coordinateSource as ProjectCoordinateProvenanceSource | null) ||
            (coordinateSource as ProjectCoordinateProvenanceSource | null),
        coordinateVerificationStatus: effectiveStatusForPreview as CoordinateVerificationStatus,
        location: locationMaster
          ? {
              id: locationMaster.id,
              name: locationMaster.name,
              type: locationMaster.type || 'LOCALITY',
              latitude: locationMaster.latitude ?? null,
              longitude: locationMaster.longitude ?? null,
            }
          : null,
      }),
    [
      workingLat,
      workingLng,
      projectAddress,
      dirtyPin,
      serverBaseline.coordinateSource,
      coordinateSource,
      effectiveStatusForPreview,
      locationMaster,
    ]
  );

  const evidenceCheck = useMemo(
    () => validateEvidenceUrl(evidenceUrlInput),
    [evidenceUrlInput]
  );

  // Refs for stable map interaction callbacks (avoids destroying map on every click/drag)
  const onPinPlacedRef = useRef<(coords: MapCoordinates) => void>(() => {});
  useEffect(() => {
    onPinPlacedRef.current = (coords: MapCoordinates) => {
      const roundedLat = Number(coords.latitude.toFixed(6));
      const roundedLng = Number(coords.longitude.toFixed(6));
      setLatInput(String(roundedLat));
      setLngInput(String(roundedLng));
      setInputError(null);
      setSwappedSuggestion(null);
      setDirtyPin(true);
      setSubmitSuccess(null);
      if (onCoordinatesChange) {
        onCoordinatesChange(roundedLat, roundedLng);
      }
    };
  }, [onCoordinatesChange]);

  // Initial viewport computed once on mount
  const initialCenterRef = useRef<{ center: MapCoordinates; zoom: number }>({
    center:
      hasValidWorkingPin && workingLat !== null && workingLng !== null
        ? { latitude: workingLat, longitude: workingLng }
        : localityCentroid || INDIA_FALLBACK_CENTER,
    zoom: hasValidWorkingPin ? 16 : localityCentroid ? 14 : 11,
  });

  // 1. Mount persistent CARTO interactive map instance ONCE
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const isDark =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark');

    const instance = cartoMapProvider.createInteractiveMap({
      container,
      initialViewport: initialCenterRef.current,
      draggableMarker: true,
      theme: isDark ? 'dark' : 'light',
      minZoom: 5,
      maxZoom: 18,
      onClick: (coords) => {
        onPinPlacedRef.current(coords);
      },
      onMarkerDragEnd: (coords) => {
        onPinPlacedRef.current(coords);
      },
    });

    mapInstanceRef.current = instance;

    return () => {
      instance.destroy();
      mapInstanceRef.current = null;
    };
  }, []);

  // 2. Sync coral draggable Project Pin marker without destroying map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map?.setMarker) return;

    if (hasValidWorkingPin && workingLat !== null && workingLng !== null) {
      map.setMarker({
        id: 'admin-project-pin',
        coordinates: { latitude: workingLat, longitude: workingLng },
        title: projectName
          ? `${projectName} (${dirtyPin ? 'Unsaved Pin' : serverVerified ? 'Verified Pin' : 'Unverified Pin'})`
          : 'Project Site Pin (Drag or Click)',
        category: 'PROJECT',
      });
    } else {
      map.setMarker(null);
    }
  }, [hasValidWorkingPin, workingLat, workingLng, projectName, dirtyPin, serverVerified]);

  // 3. Sync distinct indigo Locality Centroid reference marker without destroying map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map?.setReferenceMarker) return;

    if (localityCentroid) {
      map.setReferenceMarker({
        id: 'locality-centroid-reference',
        coordinates: localityCentroid,
        title: `${locationMaster?.name || 'Locality'} Centroid (Reference Only)`,
        category: 'LANDMARK',
      });
    } else {
      map.setReferenceMarker(null);
    }
  }, [localityCentroid, locationMaster?.name]);

  // 4. Re-center map once when server pin loads or locality changes and no working pin exists
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (serverLoaded && hasValidWorkingPin && workingLat !== null && workingLng !== null && !dirtyPin) {
      map.setCenter({ latitude: workingLat, longitude: workingLng }, 16);
    } else if (!hasValidWorkingPin && localityCentroid) {
      map.setCenter(localityCentroid, 14);
    }
  }, [serverLoaded, hasValidWorkingPin, workingLat, workingLng, dirtyPin, localityCentroid]);

  const handleManualInputChange = (newLatStr: string, newLngStr: string) => {
    setLatInput(newLatStr);
    setLngInput(newLngStr);
    setSubmitSuccess(null);

    if (newLatStr.trim() === '' && newLngStr.trim() === '') {
      setInputError(null);
      setSwappedSuggestion(null);
      setDirtyPin(true);
      if (onCoordinatesChange) onCoordinatesChange(null, null);
      return;
    }

    if (newLatStr.trim() === '' || newLngStr.trim() === '') {
      setInputError('Enter both latitude and longitude to place a project pin.');
      setSwappedSuggestion(null);
      return;
    }

    const lat = Number(newLatStr);
    const lng = Number(newLngStr);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setInputError('Coordinates must be valid numeric values.');
      setSwappedSuggestion(null);
      return;
    }

    if (isLikelySwappedIndiaCoordinate(lat, lng)) {
      setInputError(
        `Latitude (${lat}) and longitude (${lng}) appear swapped for India. Use "Swap Lat & Lng" below.`
      );
      setSwappedSuggestion({ lat: lng, lng: lat });
      return;
    }

    setSwappedSuggestion(null);

    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setInputError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
      return;
    }

    if (lat === 0 && lng === 0) {
      setInputError('Zero coordinates (0, 0) are invalid.');
      return;
    }

    if (!isWithinIndiaBounds(lat, lng)) {
      setInputError(
        'Coordinates are outside India bounds (latitude 6.0–37.6, longitude 68.0–97.5).'
      );
      return;
    }

    setInputError(null);
    setDirtyPin(true);
    const roundedLat = Number(lat.toFixed(6));
    const roundedLng = Number(lng.toFixed(6));
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setCenter({ latitude: roundedLat, longitude: roundedLng }, 16);
    }
    if (onCoordinatesChange) {
      onCoordinatesChange(roundedLat, roundedLng);
    }
  };

  const handleSwapCoordinates = () => {
    if (!swappedSuggestion) return;
    handleManualInputChange(String(swappedSuggestion.lat), String(swappedSuggestion.lng));
  };

  const handleSearchAddress = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const queryWithLocality =
        locationMaster?.city && !q.toLowerCase().includes(locationMaster.city.toLowerCase())
          ? `${q}, ${locationMaster.city}, India`
          : `${q}, India`;
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=5&q=${encodeURIComponent(
        queryWithLocality
      )}`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`Search service returned HTTP ${res.status}`);
      }
      const rows = (await res.json()) as NominatimResult[];
      setSearchResults(Array.isArray(rows) ? rows : []);
      if (!Array.isArray(rows) || rows.length === 0) {
        setSearchError('No matching places found in India. Try a nearby road or landmark name.');
      }
    } catch {
      setSearchError(
        'Address lookup is temporarily unavailable. Pan/zoom the map directly or enter coordinates manually.'
      );
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSelectSearchResult = (item: NominatimResult, placePin: boolean) => {
    const lat = Number(parseFloat(item.lat).toFixed(6));
    const lng = Number(parseFloat(item.lon).toFixed(6));
    if (!isWithinIndiaBounds(lat, lng)) return;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setCenter({ latitude: lat, longitude: lng }, 16);
    }
    if (placePin) {
      handleManualInputChange(String(lat), String(lng));
    }
    setSearchResults([]);
  };

  const handleZoom = (delta: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setZoom(map.getZoom() + delta);
  };

  const handleCenterOnPin = () => {
    const map = mapInstanceRef.current;
    if (!map || !hasValidWorkingPin || workingLat === null || workingLng === null) return;
    map.setCenter({ latitude: workingLat, longitude: workingLng }, 16);
  };

  const handleCenterOnLocality = () => {
    const map = mapInstanceRef.current;
    if (!map || !localityCentroid) return;
    map.setCenter(localityCentroid, 14);
  };

  const openConfirmation = (action: AdminPinAction) => {
    setSubmitError(null);
    setSubmitSuccess(null);

    if (action !== 'CLEAR_PIN') {
      if (!hasValidWorkingPin || workingLat === null || workingLng === null) {
        setInputError('Place a valid project pin within India before saving.');
        return;
      }
      if (!evidenceCheck.valid) {
        setSubmitError({ message: evidenceCheck.error || 'Invalid evidence URL.' });
        return;
      }
      if (action === 'VERIFY_PIN' && notesInput.trim().length < 8) {
        setSubmitError({
          message:
            'Enter verification notes (at least 8 characters describing how the pin was verified) before verifying.',
        });
        return;
      }
    }

    setConfirmOverwrite(false);
    setConfirmCentroid(false);
    setPendingAction(action);
  };

  const needsOverwriteConfirm =
    serverVerified &&
    pendingAction !== null &&
    (pendingAction === 'CLEAR_PIN' ||
      pendingAction === 'SAVE_UNVERIFIED' ||
      serverBaseline.latitude !== workingLat ||
      serverBaseline.longitude !== workingLng);

  const needsCentroidConfirm = pendingAction === 'VERIFY_PIN' && isNearLocalityCentroid;

  const handleConfirmSubmit = async () => {
    if (!projectId || !pendingAction) return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    try {
      const res = await fetch(`/api/admin/location-intelligence/projects/${projectId}/pin`, {
        method: 'PATCH',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: pendingAction,
          latitude: pendingAction === 'CLEAR_PIN' ? null : workingLat,
          longitude: pendingAction === 'CLEAR_PIN' ? null : workingLng,
          coordinateSource: pendingAction === 'CLEAR_PIN' ? 'NONE' : selectedSource,
          coordinateNotes: notesInput.trim() || null,
          coordinateEvidenceUrl: evidenceUrlInput.trim() || null,
          confirmOverwriteVerified: confirmOverwrite,
          confirmCentroidProximity: confirmCentroid,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError({
          code: json.error,
          message: json.message || `Pin update failed (HTTP ${res.status})`,
          requiredMigration: json.requiredMigration,
        });
        return;
      }

      const saved = json.project;
      const savedLat = parseCoord(saved?.latitude);
      const savedLng = parseCoord(saved?.longitude);

      setPendingAction(null);
      setDirtyPin(false);
      setSubmitSuccess(
        pendingAction === 'VERIFY_PIN'
          ? 'Project pin verified, audited, and route caches invalidated.'
          : pendingAction === 'CLEAR_PIN'
            ? 'Project pin cleared. Project now falls back to locality reference / unavailable state.'
            : 'Coordinates saved as UNVERIFIED. Explicit verification is still required before public exact routing.'
      );

      if (onCoordinatesChange) {
        onCoordinatesChange(savedLat, savedLng);
      }
      if (onPinPersisted) {
        onPinPersisted({
          latitude: savedLat,
          longitude: savedLng,
          coordinateSource: saved?.coordinateSource ?? null,
          coordinateVerificationStatus: saved?.coordinateVerificationStatus ?? null,
          coordinateNotes: saved?.coordinateNotes ?? null,
          coordinateEvidenceUrl: saved?.coordinateEvidenceUrl ?? null,
        });
      }

      await loadPinState();
    } catch (err: any) {
      setSubmitError({
        message: err?.message || 'Network error while saving project pin.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const blockingWarnings = qualityReport.warnings.filter(
    (w) => w.severity === 'ERROR' || w.severity === 'WARNING'
  );

  return (
    <div className="bg-neutral-50 border border-neutral-200/80 rounded-xl p-4 space-y-4 font-body">
      {/* Header & Classification Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/60 pb-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[#E85D3F] shrink-0" />
          <div>
            <h4 className="text-xs font-bold text-neutral-900 uppercase tracking-wider font-display">
              Project Pin Verification &amp; Coordinate Governance
            </h4>
            {projectName && (
              <p className="text-[11px] text-neutral-500">
                {projectName}
                {locationMaster?.name ? ` • ${locationMaster.name}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirtyPin && (
            <span className="text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded uppercase font-mono">
              Unsaved Pin Draft (Not Verified)
            </span>
          )}
          {!dirtyPin && qualityReport.classification === 'VERIFIED_PROJECT_LOCATION' && (
            <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded uppercase font-mono flex items-center gap-1">
              <ShieldCheck className="h-3 w-3 text-emerald-600" />
              Verified Project Pin
            </span>
          )}
          {!dirtyPin && qualityReport.classification === 'UNVERIFIED_COORDINATES' && (
            <span className="text-[10px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded uppercase font-mono flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-indigo-600" />
              Unverified Coordinates
            </span>
          )}
          {!dirtyPin && qualityReport.classification === 'APPROXIMATE_LOCATION' && (
            <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded uppercase font-mono flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-amber-600" />
              Approximate Only
            </span>
          )}
          {!dirtyPin && qualityReport.classification === 'LOCATION_PENDING' && (
            <span className="text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded uppercase font-mono flex items-center gap-1">
              <AlertCircle className="h-3 w-3 text-rose-600" />
              Location Unavailable
            </span>
          )}

          {!projectId && hasValidWorkingPin && (
            <button
              type="button"
              onClick={() => handleManualInputChange('', '')}
              className="inline-flex items-center gap-1 text-xs font-bold text-neutral-700 hover:text-neutral-900 bg-white border border-neutral-300 px-2.5 py-1 rounded-lg transition-colors font-display"
            >
              <RotateCcw className="h-3 w-3 text-neutral-500" />
              Clear Pin
            </button>
          )}
        </div>
      </div>

      {/* Governance Notice */}
      <div className="flex items-start gap-2 rounded-lg bg-indigo-50/70 border border-indigo-200/70 px-3 py-2 text-[11px] text-indigo-950">
        <Info className="h-3.5 w-3.5 text-indigo-600 shrink-0 mt-0.5" />
        <span>
          <strong>Strict Pin Governance:</strong> Clicking, dragging, or typing coordinates{' '}
          <strong>never automatically verifies</strong> a project. Parent locality centroids
          (indigo dashed marker) are reference-only and are never modified here.
        </span>
      </div>

      {serverLoading && (
        <div className="flex items-center gap-2 text-xs text-neutral-600 bg-white border border-neutral-200 rounded-lg px-3 py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
          <span>Loading authoritative pin verification state and audit history…</span>
        </div>
      )}

      {/* Search Address / Locality Bar */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearchAddress();
                }
              }}
              placeholder="Search address, road, project landmark, or locality across India..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
            />
          </div>
          <button
            type="button"
            onClick={handleSearchAddress}
            disabled={searchLoading || !searchQuery.trim()}
            className="px-3.5 py-2 text-xs font-display font-semibold bg-[#111111] text-white rounded-lg hover:bg-neutral-800 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {searchLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>Find on Map</span>
          </button>
        </div>

        {searchError && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            {searchError}
          </p>
        )}

        {searchResults.length > 0 && (
          <div className="bg-white border border-neutral-200 rounded-lg divide-y divide-neutral-100 shadow-xs">
            {searchResults.map((item) => (
              <div
                key={item.place_id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-neutral-800 truncate">{item.display_name}</p>
                  <p className="text-[10px] font-mono text-neutral-500">
                    {parseFloat(item.lat).toFixed(6)}, {parseFloat(item.lon).toFixed(6)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSelectSearchResult(item, false)}
                    className="px-2 py-1 text-[11px] font-display font-semibold border border-neutral-300 rounded hover:bg-neutral-50"
                  >
                    Pan Here
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectSearchResult(item, true)}
                    className="px-2 py-1 text-[11px] font-display font-semibold bg-indigo-600 text-white rounded hover:bg-indigo-700"
                  >
                    Place Draft Pin
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Always-Usable Interactive Map Canvas (even for LOCATION_UNAVAILABLE) */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600 px-0.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-800">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E85D3F] inline-block" />
              Project Pin (Click map or drag pin)
            </span>
            {localityCentroid && (
              <span className="inline-flex items-center gap-1.5 text-indigo-800">
                <span className="w-2.5 h-2.5 rounded-full border border-dashed border-indigo-600 bg-indigo-500/20 inline-block" />
                Locality Centroid (Reference Only)
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleZoom(1)}
              className="p-1 bg-white border border-neutral-300 rounded hover:bg-neutral-100"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5 text-neutral-700" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom(-1)}
              className="p-1 bg-white border border-neutral-300 rounded hover:bg-neutral-100"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5 text-neutral-700" />
            </button>
            {hasValidWorkingPin && (
              <button
                type="button"
                onClick={handleCenterOnPin}
                className="px-2 py-1 bg-white border border-neutral-300 rounded text-[11px] font-display font-semibold hover:bg-neutral-100 inline-flex items-center gap-1"
              >
                <Crosshair className="h-3 w-3 text-[#E85D3F]" />
                Pin
              </button>
            )}
            {localityCentroid && (
              <button
                type="button"
                onClick={handleCenterOnLocality}
                className="px-2 py-1 bg-white border border-neutral-300 rounded text-[11px] font-display font-semibold hover:bg-neutral-100"
              >
                Locality
              </button>
            )}
          </div>
        </div>

        <div
          ref={mapContainerRef}
          className="w-full h-72 rounded-xl overflow-hidden border border-neutral-300 shadow-2xs bg-neutral-100"
          data-testid="admin-project-pin-map-canvas"
        />

        {!hasValidWorkingPin && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            No project-specific site pin is currently placed. Click directly on the building/site
            entrance above or enter verified coordinates below.
          </p>
        )}
      </div>

      {/* Manual Coordinate Inputs & Parent Locality Reference */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2 bg-white border border-neutral-200 rounded-xl p-3">
          <label className="block text-xs font-display font-bold text-neutral-800">
            Project Site Coordinates (Synced with Map)
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="text-[10px] text-neutral-500 block mb-0.5 font-medium">
                Latitude (N)
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 22.583120"
                value={latInput}
                onChange={(e) => handleManualInputChange(e.target.value, lngInput)}
                className="w-full text-xs font-mono bg-neutral-50 border border-neutral-300 rounded-lg p-2 focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
              />
            </div>
            <div>
              <span className="text-[10px] text-neutral-500 block mb-0.5 font-medium">
                Longitude (E)
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 88.471230"
                value={lngInput}
                onChange={(e) => handleManualInputChange(latInput, e.target.value)}
                className="w-full text-xs font-mono bg-neutral-50 border border-neutral-300 rounded-lg p-2 focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
              />
            </div>
          </div>

          {inputError && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 bg-rose-50 p-2 rounded-lg border border-rose-200">
              <div className="flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{inputError}</span>
              </div>
              {swappedSuggestion && (
                <button
                  type="button"
                  onClick={handleSwapCoordinates}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-display font-bold bg-rose-700 text-white rounded hover:bg-rose-800"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  Swap Lat &amp; Lng
                </button>
              )}
            </div>
          )}

          {distanceFromCentroidMeters !== null && (
            <div
              className={`flex items-center justify-between text-[11px] rounded-lg px-2.5 py-1.5 border ${
                isNearLocalityCentroid
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-neutral-50 border-neutral-200 text-neutral-700'
              }`}
            >
              <span>Distance from locality centroid:</span>
              <span className="font-mono font-bold">
                {distanceFromCentroidMeters < 1000
                  ? `${distanceFromCentroidMeters} m`
                  : `${(distanceFromCentroidMeters / 1000).toFixed(2)} km`}
              </span>
            </div>
          )}
        </div>

        {/* Parent Locality Reference Box */}
        <div className="bg-white border border-neutral-200 rounded-xl p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-neutral-700">
              Locality Master Reference (Read-Only)
            </span>
            {locationMaster?.id && (
              <Link
                href={`/admin/locations/${locationMaster.id}/edit`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 font-display"
              >
                <span>Edit Master</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>

          {locationMaster ? (
            <div className="space-y-1.5">
              <p className="font-bold text-neutral-900 font-display">
                {locationMaster.name}
                {locationMaster.city ? `, ${locationMaster.city}` : ''}
                {locationMaster.type ? (
                  <span className="text-neutral-500 text-[11px] font-normal ml-1">
                    ({locationMaster.type})
                  </span>
                ) : null}
              </p>
              <div className="flex items-center justify-between text-[11px] text-neutral-600 font-mono bg-neutral-50 p-2 rounded border border-neutral-100">
                <span>Centroid:</span>
                <span className="font-bold text-neutral-800">
                  {localityCentroid
                    ? formatCoords(localityCentroid.latitude, localityCentroid.longitude)
                    : 'Not Assigned'}
                </span>
              </div>
              {serverBaseline.coordinateVerifiedBy && (
                <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                  Last verified by <strong>{serverBaseline.coordinateVerifiedBy}</strong>
                  {serverBaseline.coordinateVerifiedAt
                    ? ` on ${new Date(serverBaseline.coordinateVerifiedAt).toLocaleDateString()}`
                    : ''}
                </div>
              )}
            </div>
          ) : (
            <p className="text-neutral-400 italic">No locality assigned yet.</p>
          )}
        </div>
      </div>

      {/* Live Governance Warnings */}
      {blockingWarnings.length > 0 && (
        <div className="space-y-1.5" role="alert">
          {blockingWarnings.map((warning) => {
            const isError = warning.severity === 'ERROR';
            return (
              <div
                key={warning.code}
                className={`flex items-start gap-2 text-xs p-2.5 rounded-lg border ${
                  isError
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {isError ? (
                  <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider">
                    {warning.code.replace(/_/g, ' ')}
                  </div>
                  <p className="leading-snug">{warning.message}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Governed Verification Controls (Active whenever projectId is provided) */}
      {projectId && (
        <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2.5">
            <h5 className="text-xs font-display font-bold text-neutral-900 uppercase tracking-wider">
              Verification Provenance &amp; Audited Actions
            </h5>
            <button
              type="button"
              onClick={() => setShowAuditHistory((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-display font-semibold text-neutral-600 hover:text-neutral-900"
            >
              <History className="h-3.5 w-3.5" />
              <span>Audit History ({auditHistory.length})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                Verification Source (Controlled)
              </label>
              <select
                value={selectedSource}
                onChange={(e) =>
                  setSelectedSource(e.target.value as AdminPinVerificationSource)
                }
                className="w-full text-xs bg-neutral-50 border border-neutral-300 rounded-lg p-2 focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
              >
                {ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {SOURCE_LABELS[src]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                Evidence URL (Optional, http/https only)
              </label>
              <input
                type="url"
                value={evidenceUrlInput}
                onChange={(e) => setEvidenceUrlInput(e.target.value)}
                placeholder="https://rera.wb.gov.in/... or site survey reference"
                className="w-full text-xs bg-neutral-50 border border-neutral-300 rounded-lg p-2 focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
              />
              {!evidenceCheck.valid && (
                <p className="text-[11px] text-rose-700 mt-1">{evidenceCheck.error}</p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
              Verification Notes (Required to mark VERIFIED — min 8 chars)
            </label>
            <textarea
              rows={2}
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="e.g. Matched main entrance gate on RERA site layout and OpenStreetMap building footprint."
              className="w-full text-xs bg-neutral-50 border border-neutral-300 rounded-lg p-2 focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!permissions.canEditPin || submitting || !hasValidWorkingPin}
                onClick={() => openConfirmation('SAVE_UNVERIFIED')}
                className="px-3.5 py-2 text-xs font-display font-semibold bg-white border border-neutral-300 text-neutral-900 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
              >
                Save Pin Only (Unverified)
              </button>

              {permissions.canVerifyPin ? (
                <button
                  type="button"
                  disabled={submitting || !hasValidWorkingPin}
                  onClick={() => openConfirmation('VERIFY_PIN')}
                  className="px-3.5 py-2 text-xs font-display font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Verify &amp; Save Pin</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500 bg-neutral-100 px-2.5 py-1.5 rounded-lg">
                  <Lock className="h-3 w-3" />
                  Role {permissions.role || 'current'} can save draft pins; verification requires Admin or Verification Executive.
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={
                submitting ||
                !permissions.canEditPin ||
                (serverVerified && !permissions.canVerifyPin)
              }
              onClick={() => openConfirmation('CLEAR_PIN')}
              className="px-3 py-2 text-xs font-display font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg disabled:opacity-50 inline-flex items-center gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear Project Pin</span>
            </button>
          </div>

          {/* Before-Save Confirmation Panel */}
          {pendingAction && (
            <div className="border-2 border-neutral-900 bg-neutral-50 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <h6 className="text-xs font-display font-bold text-neutral-900 uppercase tracking-wider">
                  Confirm Pin Update:{' '}
                  {pendingAction === 'VERIFY_PIN'
                    ? 'Verify & Publish Site Pin'
                    : pendingAction === 'CLEAR_PIN'
                      ? 'Clear Project Coordinates'
                      : 'Save Unverified Draft Pin'}
                </h6>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="text-neutral-500 hover:text-neutral-900"
                  aria-label="Cancel confirmation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                <div className="bg-white border border-neutral-200 rounded-lg p-2.5 space-y-1">
                  <div className="font-display font-bold text-neutral-500 uppercase text-[10px]">
                    Current Saved State
                  </div>
                  <div className="font-mono text-neutral-800">
                    Coords: {formatCoords(serverBaseline.latitude, serverBaseline.longitude)}
                  </div>
                  <div>
                    Status:{' '}
                    <strong>
                      {serverBaseline.coordinateVerificationStatus || 'UNVERIFIED / NONE'}
                    </strong>
                  </div>
                  <div>Source: {serverBaseline.coordinateSource || 'NONE'}</div>
                </div>

                <div className="bg-white border border-indigo-200 rounded-lg p-2.5 space-y-1">
                  <div className="font-display font-bold text-indigo-700 uppercase text-[10px]">
                    Proposed Update
                  </div>
                  <div className="font-mono text-neutral-900 font-semibold">
                    Coords:{' '}
                    {pendingAction === 'CLEAR_PIN'
                      ? 'Cleared (null)'
                      : formatCoords(workingLat, workingLng)}
                  </div>
                  <div>
                    Status:{' '}
                    <strong>
                      {pendingAction === 'VERIFY_PIN'
                        ? 'VERIFIED'
                        : pendingAction === 'CLEAR_PIN'
                          ? 'LOCATION_PENDING'
                          : 'UNVERIFIED'}
                    </strong>
                  </div>
                  <div>
                    Source: {pendingAction === 'CLEAR_PIN' ? 'NONE' : selectedSource}
                  </div>
                </div>
              </div>

              {needsOverwriteConfirm && (
                <label className="flex items-start gap-2 text-xs text-rose-900 bg-rose-50 border border-rose-200 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmOverwrite}
                    onChange={(e) => setConfirmOverwrite(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I confirm overwriting/modifying an existing <strong>VERIFIED</strong> project
                    pin and invalidating its cached road routes.
                  </span>
                </label>
              )}

              {needsCentroidConfirm && (
                <label className="flex items-start gap-2 text-xs text-amber-950 bg-amber-50 border border-amber-300 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmCentroid}
                    onChange={(e) => setConfirmCentroid(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    This pin is within <strong>{distanceFromCentroidMeters}m</strong> of the
                    parent locality centroid. I confirm this is the true project site entrance and
                    not a locality centroid copy.
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="px-3 py-1.5 text-xs font-display font-semibold bg-white border border-neutral-300 rounded-lg hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    submitting ||
                    (needsOverwriteConfirm && !confirmOverwrite) ||
                    (needsCentroidConfirm && !confirmCentroid)
                  }
                  onClick={handleConfirmSubmit}
                  className="px-4 py-1.5 text-xs font-display font-bold bg-[#111111] text-white rounded-lg hover:bg-neutral-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Confirm &amp; Persist</span>
                </button>
              </div>
            </div>
          )}

          {/* Error / Migration Pending / Success Feedback */}
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 text-xs text-rose-900 bg-rose-50 border border-rose-200 rounded-lg p-3"
            >
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-mono text-[10px] font-bold uppercase">
                  {submitError.code || 'PIN_UPDATE_ERROR'}
                </div>
                <p>{submitError.message}</p>
                {submitError.requiredMigration && (
                  <p className="text-[11px] font-mono text-rose-800">
                    Required migration: {submitError.requiredMigration} (awaiting explicit DB approval)
                  </p>
                )}
              </div>
            </div>
          )}

          {submitSuccess && (
            <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{submitSuccess}</span>
            </div>
          )}

          {/* Audit Trail Timeline */}
          {showAuditHistory && (
            <div className="border-t border-neutral-100 pt-3 space-y-2">
              <h6 className="text-[11px] font-display font-bold text-neutral-700 uppercase">
                Coordinate Audit Trail
              </h6>
              {auditHistory.length === 0 ? (
                <p className="text-[11px] text-neutral-500 italic">
                  No coordinate verification audit entries recorded yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {auditHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="text-[11px] bg-neutral-50 border border-neutral-200 rounded-lg p-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-neutral-900">
                          {entry.action}
                        </span>{' '}
                        <span className="text-neutral-500">by {entry.actorRole}</span>
                        {entry.after && (
                          <div className="font-mono text-[10px] text-neutral-600 mt-0.5">
                            After:{' '}
                            {entry.after.latitude != null && entry.after.longitude != null
                              ? `${entry.after.latitude}, ${entry.after.longitude}`
                              : 'null'}{' '}
                            ({String(entry.after.coordinateVerificationStatus || 'NONE')})
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-neutral-400">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
