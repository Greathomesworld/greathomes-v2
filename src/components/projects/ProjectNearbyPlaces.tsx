'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback, useId } from 'react';
import {
  Train,
  Plane,
  Bus,
  GraduationCap,
  Cross,
  Building2,
  ShoppingBag,
  Store,
  Trees,
  Landmark,
  Compass,
  ShieldCheck,
  Clock,
  Route,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import {
  NearbyPlaceDto,
  PlaceCategory,
  PLACE_CATEGORY_REGISTRY,
} from '@/src/domain/places/entities';
import {
  getPlaceCoordinatePrecisionMeta,
  isExactEntranceToEntrancePair,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';
import {
  CoordinateSource,
  ProjectLocationStatus,
} from '@/src/domain/projects/viewModels/projectLocationViewModel';

export interface ProjectNearbyPlacesProps {
  places: NearbyPlaceDto[];
  hasCoordinates: boolean;
  locationStatus?: ProjectLocationStatus;
  coordinateSource?: CoordinateSource;
  locationName?: string;
  projectName: string;
  attribution?: string | null;
  disclosureMessage?: string | null;
  className?: string;
  /** Optional interactive marker sync & on-demand route callbacks */
  selectedPlaceId?: string | null;
  onSelectPlace?: (place: NearbyPlaceDto) => void;
  onViewRoute?: (place: NearbyPlaceDto) => void;
  activeRoutePlaceId?: string | null;
  loadingRoutePlaceId?: string | null;
  originCoordinates?: { latitude: number; longitude: number } | null;
  /**
   * Retained for backward compatibility with callers & tests.
   * The nearby places carousel now renders responsively across all viewports.
   */
  defaultMobileView?: boolean;
}

type FilterCategory = 'ALL' | PlaceCategory;

const CATEGORY_ICONS: Record<PlaceCategory, React.ElementType> = {
  METRO: Train,
  AIRPORT: Plane,
  TRANSIT: Bus,
  EDUCATION: GraduationCap,
  HEALTHCARE: Cross,
  COMMERCIAL: Building2,
  RETAIL: ShoppingBag,
  DAILY_CONVENIENCE: Store,
  RECREATION: Trees,
  LANDMARK: Landmark,
};

export function ProjectNearbyPlaces({
  places,
  hasCoordinates,
  locationStatus,
  coordinateSource,
  locationName,
  projectName,
  attribution,
  disclosureMessage,
  className = '',
  selectedPlaceId = null,
  onSelectPlace,
  onViewRoute,
  activeRoutePlaceId = null,
  loadingRoutePlaceId = null,
  originCoordinates = null,
}: ProjectNearbyPlacesProps) {
  const carouselRegionId = useId();

  // Category tab filter state
  const [selectedCategory, setSelectedCategory] = useState<FilterCategory>('ALL');

  // Carousel scroll container ref & navigation button state
  const carouselTrackRef = useRef<HTMLDivElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  // Group places by category & compute counts using only categories actually present in data
  const { categoryCounts, activeCategories } = useMemo(() => {
    const counts: Partial<Record<PlaceCategory, number>> = {};
    const order: PlaceCategory[] = [];

    for (const p of places) {
      if (!counts[p.category]) {
        order.push(p.category);
      }
      counts[p.category] = (counts[p.category] || 0) + 1;
    }

    return {
      categoryCounts: counts,
      activeCategories: order,
    };
  }, [places]);

  // Reset selected category back to ALL if current filter disappears after a prop update
  useEffect(() => {
    if (selectedCategory !== 'ALL' && !(categoryCounts[selectedCategory] && categoryCounts[selectedCategory]! > 0)) {
      setSelectedCategory('ALL');
    }
  }, [selectedCategory, categoryCounts]);

  // Filtered places for carousel
  const filteredPlaces = useMemo(() => {
    if (selectedCategory === 'ALL') {
      return places;
    }
    return places.filter((p) => p.category === selectedCategory);
  }, [places, selectedCategory]);

  const updateCarouselScrollState = useCallback(() => {
    const el = carouselTrackRef.current;
    if (!el) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
    setCanScrollPrev(scrollLeft > 4);
    setCanScrollNext(maxScrollLeft > 4 && scrollLeft < maxScrollLeft - 4);
  }, []);

  // Reset scroll to start cleanly whenever the active category filter changes
  const handleSelectCategory = useCallback(
    (category: FilterCategory) => {
      setSelectedCategory(category);
      const el = carouselTrackRef.current;
      if (el) {
        el.scrollLeft = 0;
      }
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          const track = carouselTrackRef.current;
          if (track) track.scrollLeft = 0;
          updateCarouselScrollState();
        });
      }
    },
    [updateCarouselScrollState]
  );

  // Observe scroll, window resize, and container ResizeObserver with clean teardown
  useEffect(() => {
    updateCarouselScrollState();
    const el = carouselTrackRef.current;
    if (!el) return;

    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          updateCarouselScrollState();
        });
      } else {
        updateCarouselScrollState();
      }
    };

    scheduleUpdate();

    el.addEventListener('scroll', updateCarouselScrollState, { passive: true });
    window.addEventListener('resize', scheduleUpdate);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleUpdate();
      });
      resizeObserver.observe(el);
    }

    return () => {
      if (rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
      }
      el.removeEventListener('scroll', updateCarouselScrollState);
      window.removeEventListener('resize', scheduleUpdate);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [filteredPlaces.length, selectedCategory, updateCarouselScrollState]);

  const scrollByOneCard = useCallback((direction: 'prev' | 'next') => {
    const el = carouselTrackRef.current;
    if (!el) return;

    const firstCard = el.querySelector<HTMLElement>('[data-carousel-item="true"]');
    const computedStyle =
      typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
    const gapPx = computedStyle ? parseFloat(computedStyle.columnGap || computedStyle.gap || '12') || 12 : 12;
    const cardStep = firstCard && firstCard.offsetWidth > 0
      ? Math.round(firstCard.offsetWidth + gapPx)
      : Math.max(260, Math.round(el.clientWidth * 0.34));

    const delta = direction === 'next' ? cardStep : -cardStep;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
  }, []);

  const handleTrackKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Only intercept horizontal arrows when the track container itself has focus
      if (e.target !== e.currentTarget) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        scrollByOneCard('next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scrollByOneCard('prev');
      }
    },
    [scrollByOneCard]
  );

  const {
    routedCount,
    geodesicCount,
    hasAnyRoadRoute,
    hasMixedDistanceMetrics,
    verifiedEntranceCount,
    allVerifiedEntrances,
  } = useMemo(() => {
    let routed = 0;
    let verifiedEntrances = 0;
    for (const p of places) {
      if (
        p.isRoadRouteAvailable === true &&
        p.distanceMetric === 'ROAD_ROUTE' &&
        p.routeDistanceKm !== null &&
        p.routeDistanceKm !== undefined &&
        Boolean(p.formattedRouteDistance)
      ) {
        routed += 1;
      }
      if (
        resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus) === 'VERIFIED_ENTRANCE'
      ) {
        verifiedEntrances += 1;
      }
    }
    const geodesic = Math.max(0, places.length - routed);
    return {
      routedCount: routed,
      geodesicCount: geodesic,
      hasAnyRoadRoute: routed > 0,
      hasMixedDistanceMetrics: routed > 0 && geodesic > 0,
      verifiedEntranceCount: verifiedEntrances,
      allVerifiedEntrances: places.length > 0 && verifiedEntrances === places.length,
    };
  }, [places]);

  const resolvedAttribution = useMemo(() => {
    if (!hasAnyRoadRoute) return null;
    if (attribution && attribution.trim().length > 0) {
      return attribution.trim();
    }
    const placeWithAttr = places.find(
      (p) => p.isRoadRouteAvailable && p.attribution && p.attribution.trim().length > 0
    );
    return placeWithAttr?.attribution?.trim() || null;
  }, [hasAnyRoadRoute, attribution, places]);

  const isUnverified = locationStatus === 'UNVERIFIED_COORDINATES';
  const isApproximate =
    locationStatus === 'APPROXIMATE_LOCATION' || coordinateSource === 'LOCATION';
  const isApproximateDiscoveryMode = (isUnverified || isApproximate) && places.length > 0;

  if (
    !hasCoordinates ||
    locationStatus === 'LOCATION_UNAVAILABLE' ||
    ((isApproximate || isUnverified) && places.length === 0)
  ) {
    const effectiveStatus: ProjectLocationStatus = isUnverified
      ? 'UNVERIFIED_COORDINATES'
      : isApproximate
        ? 'APPROXIMATE_LOCATION'
        : 'LOCATION_UNAVAILABLE';

    return (
      <div
        data-location-status={effectiveStatus}
        className={`p-6 rounded-xl border border-[var(--color-border)] bg-[#FAFAF8] text-center ${className}`}
      >
        <div className="w-10 h-10 rounded-full bg-[var(--color-foreground)]/[0.04] border border-[var(--color-border)] flex items-center justify-center mx-auto mb-2 text-[var(--color-foreground)]/40">
          <Compass className="w-4 h-4" />
        </div>
        <h4 className="font-display font-medium text-xs text-[var(--color-foreground)] uppercase tracking-wider">
          {isUnverified
            ? 'Site Coordinates Pending Verification'
            : isApproximate
              ? 'Approximate Locality Coordinates Only — Exact Distances Pending'
              : 'Nearby Connectivity Pending'}
        </h4>
        <p className="text-xs text-[var(--color-foreground)]/60 max-w-md mx-auto mt-1 leading-relaxed">
          {disclosureMessage && disclosureMessage.trim().length > 0
            ? disclosureMessage
            : isUnverified
              ? `Project coordinates for ${projectName} are recorded but awaiting verification. Verified nearby distances and driving times will appear once confirmed.`
              : isApproximate
                ? `Only approximate locality coordinates${locationName ? ` for ${locationName}` : ''} are currently on file. Precise project distances and driving times for ${projectName} are unavailable until the project location is verified.`
                : `Exact project coordinates are currently unavailable. Nearby distances and driving-time estimates for ${projectName} will appear once the project location is verified.`}
        </p>
      </div>
    );
  }

  if (places.length === 0) {
    return (
      <div
        data-location-status="VERIFIED_PROJECT_LOCATION"
        className={`p-6 rounded-xl border border-[var(--color-border)] bg-[#FAFAF8] text-center ${className}`}
      >
        <p className="text-xs text-[var(--color-foreground)]/60">
          No operational landmarks within the current spatial radius for {projectName}.
        </p>
      </div>
    );
  }

  const effectiveLocationStatus: ProjectLocationStatus = isUnverified
    ? 'UNVERIFIED_COORDINATES'
    : isApproximate
      ? 'APPROXIMATE_LOCATION'
      : 'VERIFIED_PROJECT_LOCATION';

  const summaryBadgeText = allVerifiedEntrances
    ? `${places.length} Verified ${places.length === 1 ? 'Entrance' : 'Entrances'}`
    : verifiedEntranceCount > 0
      ? `${places.length} Nearby Landmarks (${verifiedEntranceCount} Verified ${verifiedEntranceCount === 1 ? 'Entrance' : 'Entrances'})`
      : `${places.length} Nearby ${places.length === 1 ? 'Landmark' : 'Landmarks'}`;

  const distanceDescriptionText = isApproximateDiscoveryMode
    ? disclosureMessage && disclosureMessage.trim().length > 0
      ? disclosureMessage
      : isUnverified
        ? `Showing approximate locality landmarks${locationName ? ` near ${locationName}` : ''}. Exact project distances and driving routes are disabled until ${projectName} coordinates are verified.`
        : `Showing area-level landmarks${locationName ? ` in ${locationName}` : ''}. Exact project distances and driving routes are disabled until ${projectName} site coordinates are verified.`
    : allVerifiedEntrances
      ? hasMixedDistanceMetrics
        ? `Showing verified entrance-to-entrance road-route distances and driving times for ${routedCount} primary destinations, and straight-line geodesic distances for ${geodesicCount} additional verified entrances from ${projectName} pinpoint coordinates.`
        : hasAnyRoadRoute
          ? `Verified entrance-to-entrance road-route distances and estimated driving times from ${projectName} pinpoint coordinates.`
          : `Straight-line geodesic distances to verified entrances from ${projectName} pinpoint coordinates.`
      : hasMixedDistanceMetrics
        ? `Showing road-route distances and driving times for ${routedCount} primary destinations, and straight-line geodesic distances for ${geodesicCount} additional landmarks from ${projectName} pinpoint coordinates. Destination coordinate precision is labeled on each card.`
        : hasAnyRoadRoute
          ? `Road-route distances and estimated driving times from ${projectName} pinpoint coordinates. Destination coordinate precision (entrance vs facility or approximate reference) is labeled on each card.`
          : `Straight-line geodesic distances from ${projectName} pinpoint coordinates. Destination coordinate precision is labeled on each card.`;

  const renderPlaceCard = (place: NearbyPlaceDto) => {
    const Icon = CATEGORY_ICONS[place.category] || Compass;
    const precisionStatus = resolvePlaceCoordinatePrecisionStatus(place.coordinatePrecisionStatus);
    const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
    const isExactEntranceRoute =
      !isApproximateDiscoveryMode &&
      isExactEntranceToEntrancePair(effectiveLocationStatus, precisionStatus);
    const isCandidateUnderReview =
      precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW';

    const isApproxPlace =
      isApproximateDiscoveryMode ||
      place.isApproximateOrigin === true ||
      place.distanceMetric === 'UNAVAILABLE';
    const isRoadRoute =
      !isApproxPlace &&
      !isCandidateUnderReview &&
      place.isRoadRouteAvailable === true &&
      place.distanceMetric === 'ROAD_ROUTE' &&
      Boolean(place.formattedRouteDistance);

    const primaryDistanceLabel = isCandidateUnderReview
      ? 'Under Review'
      : isApproxPlace
        ? isUnverified
          ? 'Approximate Area'
          : 'Area Landmark'
        : isRoadRoute
          ? place.formattedRouteDistance!
          : place.formattedGeodesicDistance || place.formattedDistance;

    const drivingDurationLabel =
      isRoadRoute && place.formattedDuration ? place.formattedDuration : null;

    const isSelected = selectedPlaceId === place.id;
    const isActiveRoute = !isApproxPlace && !isCandidateUnderReview && activeRoutePlaceId === place.id;
    const isLoadingRoute = !isApproxPlace && !isCandidateUnderReview && loadingRoutePlaceId === place.id;

    // Never emit external Google Maps driving directions from an approximate/unverified origin
    // or to a destination blocked under admin review.
    const externalDirectionsUrl =
      !isApproxPlace &&
      precisionMeta.allowExternalDirections &&
      originCoordinates &&
      Number.isFinite(originCoordinates.latitude) &&
      Number.isFinite(originCoordinates.longitude) &&
      Number.isFinite(place.latitude) &&
      Number.isFinite(place.longitude)
        ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
            `${originCoordinates.latitude.toFixed(6)},${originCoordinates.longitude.toFixed(6)}`
          )}&destination=${encodeURIComponent(
            `${place.latitude.toFixed(6)},${place.longitude.toFixed(6)}`
          )}&travelmode=driving`
        : null;

    const precisionBadgeClasses =
      precisionStatus === 'VERIFIED_ENTRANCE'
        ? 'bg-[#218C5A]/10 text-[#218C5A] border-[#218C5A]/20'
        : precisionStatus === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'
          ? 'bg-sky-50 text-sky-800 border-sky-200/80'
          : precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : 'bg-stone-100 text-stone-700 border-stone-200/80';

    const compactCardDisclosure =
      isApproxPlace
        ? null
        : precisionStatus === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'
          ? 'Facility/campus reference — actual gate may differ.'
          : precisionStatus === 'UNVERIFIED_LEGACY_COORDINATE'
            ? 'Approximate destination reference — entrance unverified.'
            : precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
              ? 'Coordinates under admin review — routing disabled.'
              : null;

    return (
      <div
        data-place-id={place.id}
        data-selected={isSelected ? 'true' : undefined}
        data-coordinate-precision={precisionStatus}
        data-exact-entrance-route={isExactEntranceRoute ? 'true' : 'false'}
        data-distance-metric={
          isApproxPlace || isCandidateUnderReview
            ? 'UNAVAILABLE'
            : isRoadRoute
              ? 'ROAD_ROUTE'
              : 'GEODESIC_STRAIGHT_LINE'
        }
        data-route-status={
          isCandidateUnderReview
            ? 'DESTINATION_CANDIDATE_NOT_ELIGIBLE'
            : place.routeStatus || (isRoadRoute ? 'ROUTE_AVAILABLE' : 'PROVIDER_UNCONFIGURED')
        }
        onClick={onSelectPlace ? () => onSelectPlace(place) : undefined}
        className={`h-full p-3.5 rounded-xl border transition-all flex flex-col justify-between group shadow-2xs min-w-0 ${
          onSelectPlace ? 'cursor-pointer' : ''
        } ${
          isSelected || isActiveRoute
            ? 'border-[#E85D3F] bg-white ring-1 ring-[#E85D3F]/25'
            : 'border-[var(--color-border)] bg-[#FAFAF8] hover:border-[var(--color-foreground)]/20'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  isSelected || isActiveRoute
                    ? 'bg-[#E85D3F]/10 border-[#E85D3F]/30 text-[#E85D3F]'
                    : 'bg-white border-[var(--color-border)] text-[var(--color-foreground)]/70 group-hover:text-[#E85D3F] group-hover:border-[#E85D3F]/30'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs sm:text-sm font-display font-medium text-[var(--color-foreground)] leading-snug line-clamp-2">
                  {place.name}
                </h4>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    data-precision-badge={precisionStatus}
                    className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-display font-semibold tracking-wide ${precisionBadgeClasses}`}
                  >
                    {precisionMeta.badgeLabel}
                  </span>
                  {place.locality && (
                    <span className="text-[11px] text-[var(--color-foreground)]/50 truncate">
                      {place.locality}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Primary Distance & Optional Driving Time */}
            <div className="shrink-0 flex flex-col items-end gap-0.5">
              <div className="px-2 py-0.5 sm:py-1 rounded-md bg-white border border-[var(--color-border)] shadow-2xs font-mono tabular-nums font-semibold text-xs text-[var(--color-foreground)] whitespace-nowrap">
                {primaryDistanceLabel}
              </div>
              {drivingDurationLabel && (
                <span
                  data-driving-duration={drivingDurationLabel}
                  className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-[var(--color-foreground)]/65 whitespace-nowrap"
                >
                  <Clock className="w-2.5 h-2.5 text-[#218C5A]" aria-hidden="true" />
                  <span>~{drivingDurationLabel} drive</span>
                </span>
              )}
            </div>
          </div>

          {compactCardDisclosure && (
            <p
              data-precision-disclosure={precisionStatus}
              className="mt-2 text-[10px] font-body text-[var(--color-foreground)]/60 leading-snug"
            >
              {compactCardDisclosure}
            </p>
          )}
        </div>

        <div className="mt-3 pt-2.5 border-t border-[var(--color-border)]/40 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--color-foreground)]/50">
          <span className="uppercase tracking-wider font-display font-medium text-[var(--color-accent)]">
            {place.categoryDisplay}
          </span>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono">
              {isCandidateUnderReview ? (
                <span className="text-amber-700">Routing disabled</span>
              ) : isApproxPlace ? (
                <span>Area-level reference only</span>
              ) : isRoadRoute ? (
                <>
                  <Route className="w-3 h-3 text-[#218C5A]" aria-hidden="true" />
                  <span className="text-[var(--color-foreground)]/70">
                    {isExactEntranceRoute ? 'Entrance Road Route' : 'Road Route (Ref)'}
                  </span>
                </>
              ) : (
                <span>Straight-Line (Geodesic)</span>
              )}
            </span>

            {!isApproxPlace && precisionMeta.allowTier2RouteGeometry && onViewRoute && (
              <button
                type="button"
                data-view-route-btn={place.id}
                disabled={isLoadingRoute}
                onClick={(e) => {
                  e.stopPropagation();
                  onViewRoute(place);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-display font-semibold text-[10px] transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
                  isActiveRoute
                    ? 'bg-[#E85D3F] text-white'
                    : 'bg-white border border-[var(--color-border)] text-[var(--color-foreground)]/80 hover:border-[#E85D3F]/50 hover:text-[#E85D3F]'
                }`}
              >
                {isLoadingRoute ? (
                  <Loader2 className="w-2.5 h-2.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Route className="w-2.5 h-2.5" aria-hidden="true" />
                )}
                <span>{isActiveRoute ? 'Route Shown' : 'View Route'}</span>
              </button>
            )}

            {externalDirectionsUrl && !isApproxPlace && onViewRoute && (
              <a
                href={externalDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                aria-label={`${precisionMeta.directionsTooltip}: ${place.name}`}
                title={precisionMeta.directionsTooltip}
                className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white border border-[var(--color-border)] text-[var(--color-foreground)]/60 hover:text-[#111111] hover:border-[var(--color-foreground)]/30 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
              >
                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    );
  };

  const isSingleFilteredCard = filteredPlaces.length === 1;

  return (
    <div
      data-location-status={effectiveLocationStatus}
      data-distance-mode={
        isApproximateDiscoveryMode
          ? 'APPROXIMATE_AREA_ONLY'
          : hasMixedDistanceMetrics
            ? 'MIXED_ROAD_AND_GEODESIC'
            : hasAnyRoadRoute
              ? 'ROAD_ROUTE'
              : 'GEODESIC_STRAIGHT_LINE'
      }
      data-poi-carousel="true"
      className={`min-w-0 w-full max-w-full space-y-4 pt-2 ${className}`}
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-[var(--color-border)]/60 pb-3">
        <div className="min-w-0">
          <h3 className="text-base sm:text-lg font-display font-semibold text-[var(--color-foreground)]">
            Nearby Places &amp; Connectivity
          </h3>
          <p className="text-xs text-[var(--color-foreground)]/60 mt-0.5 leading-relaxed font-body">
            {distanceDescriptionText}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-foreground)]/50 font-mono tabular-nums shrink-0">
          {hasMixedDistanceMetrics && (
            <span
              data-mixed-distance-summary="true"
              className="px-2 py-0.5 rounded-md bg-[var(--color-foreground)]/[0.04] border border-[var(--color-border)] text-[10px] text-[var(--color-foreground)]/65"
            >
              {routedCount} Road Route · {geodesicCount} Straight-Line
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            {allVerifiedEntrances && <ShieldCheck className="w-3.5 h-3.5 text-[#218C5A]" aria-hidden="true" />}
            <span>{summaryBadgeText}</span>
          </span>
        </div>
      </div>

      {/* Category Filter Strip + Circular Carousel Controls */}
      <div className="flex items-center justify-between gap-3 min-w-0 w-full">
        <div
          role="tablist"
          aria-label="Filter nearby places by category"
          className="min-w-0 flex-1 flex items-center gap-1.5 py-1 overflow-x-auto no-scrollbar sm:flex-wrap"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'ALL'}
            onClick={() => handleSelectCategory('ALL')}
            className={`shrink-0 min-h-[32px] px-3.5 py-1.5 rounded-lg text-xs font-display font-medium whitespace-nowrap transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
              selectedCategory === 'ALL'
                ? 'bg-[#111111] text-white shadow-2xs'
                : 'bg-[var(--color-foreground)]/[0.05] text-[var(--color-foreground)]/75 hover:bg-[var(--color-foreground)]/[0.1] active:bg-[var(--color-foreground)]/[0.15]'
            }`}
          >
            All ({places.length})
          </button>

          {activeCategories.map((cat) => {
            const count = categoryCounts[cat] || 0;
            const Icon = CATEGORY_ICONS[cat] || Compass;
            const isSelected = selectedCategory === cat;
            const humanLabel = PLACE_CATEGORY_REGISTRY[cat]?.shortLabel || cat;

            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectCategory(cat)}
                className={`shrink-0 min-h-[32px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-display font-medium whitespace-nowrap transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] ${
                  isSelected
                    ? 'bg-[#111111] text-white shadow-2xs'
                    : 'bg-[var(--color-foreground)]/[0.05] text-[var(--color-foreground)]/75 hover:bg-[var(--color-foreground)]/[0.1] active:bg-[var(--color-foreground)]/[0.15]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{humanLabel}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    isSelected ? 'text-white/70' : 'text-[var(--color-foreground)]/50'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Circular Left / Right Carousel Navigation Controls */}
        <div className="shrink-0 flex items-center gap-1.5" aria-label="Nearby places carousel controls">
          <button
            type="button"
            data-carousel-prev="true"
            aria-controls={carouselRegionId}
            aria-label="Scroll previous nearby place"
            disabled={!canScrollPrev}
            onClick={() => scrollByOneCard('prev')}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-[var(--color-border)] bg-white text-[var(--color-foreground)] hover:border-[#E85D3F] hover:text-[#E85D3F] disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:border-[var(--color-border)] disabled:hover:text-[var(--color-foreground)] flex items-center justify-center transition-colors shadow-2xs focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-carousel-next="true"
            aria-controls={carouselRegionId}
            aria-label="Scroll next nearby place"
            disabled={!canScrollNext}
            onClick={() => scrollByOneCard('next')}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-[var(--color-border)] bg-white text-[var(--color-foreground)] hover:border-[#E85D3F] hover:text-[#E85D3F] disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:border-[var(--color-border)] disabled:hover:text-[var(--color-foreground)] flex items-center justify-center transition-colors shadow-2xs focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Single-Row Horizontal POI Carousel */}
      {filteredPlaces.length === 0 ? (
        <div
          data-carousel-empty="true"
          className="p-5 rounded-xl border border-[var(--color-border)] bg-[#FAFAF8] text-center space-y-2"
        >
          <p className="text-xs text-[var(--color-foreground)]/65 font-body">
            No nearby landmarks match the selected category.
          </p>
          <button
            type="button"
            onClick={() => handleSelectCategory('ALL')}
            className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-white text-xs font-display font-medium text-[var(--color-foreground)] hover:border-[#E85D3F] hover:text-[#E85D3F] transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F]"
          >
            Show all landmarks ({places.length})
          </button>
        </div>
      ) : (
        <div className="min-w-0 w-full max-w-full overflow-hidden">
          <div
            id={carouselRegionId}
            ref={carouselTrackRef}
            role="region"
            aria-roledescription="carousel"
            aria-label="Nearby places and connectivity"
            tabIndex={0}
            onKeyDown={handleTrackKeyDown}
            data-poi-carousel-track="true"
            className="flex flex-nowrap items-stretch gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar touch-pan-x pb-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#E85D3F] focus-visible:rounded-xl"
          >
            {filteredPlaces.map((place) => (
              <div
                key={place.id}
                data-carousel-item="true"
                className={`snap-start shrink-0 flex flex-col ${
                  isSingleFilteredCard
                    ? 'w-full sm:w-[calc((100%-12px)/2)] lg:w-[calc((100%-24px)/3)]'
                    : 'w-[84%] min-[480px]:w-[72%] sm:w-[calc((100%-12px)/2)] lg:w-[calc((100%-24px)/3)]'
                }`}
              >
                {renderPlaceCard(place)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Required Routing Provider Attribution (only rendered when route data from provider is displayed) */}
      {resolvedAttribution && (
        <div
          data-routing-attribution="true"
          className="pt-1 flex items-center justify-end text-[11px] font-body text-[var(--color-foreground)]/50"
        >
          <span>{resolvedAttribution}</span>
        </div>
      )}
    </div>
  );
}
