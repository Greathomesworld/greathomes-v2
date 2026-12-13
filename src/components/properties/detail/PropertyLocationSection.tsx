'use client';

import React, { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  MapPin,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Cross,
  ShoppingBag,
  Train,
  Building2,
  Trees,
  Clock,
  Route,
} from 'lucide-react';
import { PropertyDetailViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';
import { ProjectLocationMap } from '@/src/components/projects/ProjectLocationMap';
import { MapMarker } from '@/src/domain/locations/map/types';
import { formatLocationWithCity } from '@/src/domain/seo/metadataBuilder';
import { PlaceCoordinatePrecisionStatus } from '@/src/domain/places/entities';
import {
  getPlaceCoordinatePrecisionMeta,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';

export interface PropertyNearbyPlaceItem {
  id: string;
  name: string;
  category: string;
  categoryDisplay: string;
  latitude: number;
  longitude: number;
  formattedDistance: string;
  locality?: string;
  coordinatePrecisionStatus?: PlaceCoordinatePrecisionStatus;
  isExactEntranceToEntrance?: boolean;
  distanceMetric?: 'ROAD_ROUTE' | 'GEODESIC_STRAIGHT_LINE' | 'UNAVAILABLE';
  isRoadRouteAvailable?: boolean;
  formattedRouteDistance?: string | null;
  formattedDuration?: string | null;
  formattedGeodesicDistance?: string | null;
  attribution?: string | null;
  disclosureMessage?: string | null;
}

interface PropertyLocationSectionProps {
  listing: PropertyDetailViewModel;
  defaultNearbyExpanded?: boolean;
  locationInfo?: {
    id: string;
    name: string;
    slug: string;
    shortDescription: string | null;
    description: string | null;
    latitude?: number | null;
    longitude?: number | null;
    projectCoordinates?: {
      latitude: number;
      longitude: number;
      isExactProjectLocation: boolean;
    } | null;
    nearbyPlaces?: PropertyNearbyPlaceItem[];
    nearbyDisclosure?: string | null;
  } | null;
}

type PoiGroupKey =
  | 'SCHOOLS'
  | 'HOSPITALS'
  | 'SHOPPING'
  | 'TRANSPORT'
  | 'BUSINESS'
  | 'RECREATION';

interface PoiGroupMeta {
  key: PoiGroupKey;
  label: string;
  icon: React.ElementType;
}

const POI_GROUPS: PoiGroupMeta[] = [
  { key: 'SCHOOLS', label: 'Schools', icon: GraduationCap },
  { key: 'HOSPITALS', label: 'Hospitals', icon: Cross },
  { key: 'SHOPPING', label: 'Shopping & Retail', icon: ShoppingBag },
  { key: 'TRANSPORT', label: 'Public Transport', icon: Train },
  { key: 'BUSINESS', label: 'Business Hubs', icon: Building2 },
  { key: 'RECREATION', label: 'Recreation', icon: Trees },
];

function mapPlaceCategoryToGroup(category: string): PoiGroupKey {
  switch ((category || '').toUpperCase()) {
    case 'EDUCATION':
      return 'SCHOOLS';
    case 'HEALTHCARE':
      return 'HOSPITALS';
    case 'RETAIL':
    case 'DAILY_CONVENIENCE':
      return 'SHOPPING';
    case 'METRO':
    case 'TRANSIT':
    case 'AIRPORT':
      return 'TRANSPORT';
    case 'COMMERCIAL':
      return 'BUSINESS';
    case 'RECREATION':
    case 'LANDMARK':
    default:
      return 'RECREATION';
  }
}

/**
 * PropertyLocationSection
 *
 * Focused on Locality, City, approved location narrative, an always-visible safe map preview,
 * and an independently collapsible Nearby Connectivity list grouped for homebuyers & tenants.
 * - Map is ALWAYS displayed by default whenever coordinates exist (never hidden/collapsed).
 * - Nearby Connectivity is collapsed by default with an independent Expand/Collapse control.
 * - Groups POIs into Schools, Hospitals, Shopping & Retail, Public Transport,
 *   Business Hubs, and Recreation without inventing empty groups or values.
 * - Displays road distance & travel time strictly when supported by verified routing data.
 * - Preserves coordinate precision badges, accuracy disclosures, and attribution.
 */
export function PropertyLocationSection({
  listing,
  defaultNearbyExpanded = false,
  locationInfo,
}: PropertyLocationSectionProps) {
  const [nearbyExpanded, setNearbyExpanded] = useState(defaultNearbyExpanded);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [activeGroupFilter, setActiveGroupFilter] = useState<'ALL' | PoiGroupKey>('ALL');
  const nearbyPanelId = useId();

  const resolvedLocation = listing.location;
  const localityName =
    resolvedLocation?.name ||
    locationInfo?.name ||
    listing.project?.locationName ||
    listing.customLocalityDisplay ||
    'Kolkata';
  const locationHeaderDisplay =
    listing.locationDisplay &&
    listing.locationDisplay.toLowerCase().includes(localityName.toLowerCase())
      ? listing.locationDisplay
      : formatLocationWithCity(localityName, 'Kolkata');
  const localityUrl =
    resolvedLocation?.url || (locationInfo?.slug ? `/locations/${locationInfo.slug}` : null);

  const locationNarrative =
    locationInfo?.shortDescription || locationInfo?.description || null;

  const hasExactProjectPin = Boolean(locationInfo?.projectCoordinates?.isExactProjectLocation);
  const mapCoords = locationInfo?.projectCoordinates
    ? {
        latitude: locationInfo.projectCoordinates.latitude,
        longitude: locationInfo.projectCoordinates.longitude,
      }
    : locationInfo?.latitude !== null &&
        locationInfo?.latitude !== undefined &&
        locationInfo?.longitude !== null &&
        locationInfo?.longitude !== undefined
      ? {
          latitude: Number(locationInfo.latitude),
          longitude: Number(locationInfo.longitude),
        }
      : null;

  const nearbyPlaces = useMemo(
    () => locationInfo?.nearbyPlaces ?? [],
    [locationInfo?.nearbyPlaces]
  );

  const allVerifiedEntrances =
    nearbyPlaces.length > 0 &&
    nearbyPlaces.every(
      (p) =>
        resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus) === 'VERIFIED_ENTRANCE'
    );

  const groupedPlaces = useMemo(() => {
    const map = new Map<PoiGroupKey, PropertyNearbyPlaceItem[]>();
    for (const place of nearbyPlaces) {
      const groupKey = mapPlaceCategoryToGroup(place.category);
      const list = map.get(groupKey);
      if (list) list.push(place);
      else map.set(groupKey, [place]);
    }
    return POI_GROUPS.map((group) => ({
      ...group,
      places: map.get(group.key) ?? [],
    })).filter((group) => group.places.length > 0);
  }, [nearbyPlaces]);

  const visibleGroups = useMemo(() => {
    if (activeGroupFilter === 'ALL') return groupedPlaces;
    return groupedPlaces.filter((g) => g.key === activeGroupFilter);
  }, [groupedPlaces, activeGroupFilter]);

  const routingAttribution = useMemo(() => {
    const withAttribution = nearbyPlaces.find(
      (p) => p.isRoadRouteAvailable && p.attribution && p.attribution.trim().length > 0
    );
    return withAttribution?.attribution ?? null;
  }, [nearbyPlaces]);

  const nearbyMarkers = useMemo<MapMarker[]>(() => {
    return nearbyPlaces.slice(0, 12).map((place) => {
      const precisionStatus = resolvePlaceCoordinatePrecisionStatus(place.coordinatePrecisionStatus);
      const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
      const primaryDistance =
        place.isRoadRouteAvailable && place.formattedRouteDistance
          ? place.formattedRouteDistance
          : place.formattedDistance;
      return {
        id: `place-${place.id}`,
        coordinates: { latitude: place.latitude, longitude: place.longitude },
        title: primaryDistance
          ? `${place.name} · ${precisionMeta.shortLabel} (${primaryDistance})`
          : `${place.name} · ${precisionMeta.shortLabel}`,
        category: place.category as MapMarker['category'],
        coordinatePrecisionStatus: precisionStatus,
        precisionLabel: precisionMeta.shortLabel,
      };
    });
  }, [nearbyPlaces]);

  const nearbySummaryText = useMemo(() => {
    if (nearbyPlaces.length === 0) return null;
    const groupNames = groupedPlaces.slice(0, 3).map((g) => g.label);
    const remainder = groupedPlaces.length - groupNames.length;
    const categoryPreview =
      remainder > 0
        ? `${groupNames.join(', ')} +${remainder} more`
        : groupNames.join(', ');
    return `${nearbyPlaces.length} nearby ${
      nearbyPlaces.length === 1 ? 'place' : 'places'
    }${categoryPreview ? ` · ${categoryPreview}` : ''}`;
  }, [nearbyPlaces.length, groupedPlaces]);

  return (
    <section
      id="location"
      aria-labelledby="property-location-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
        {/* 1. Location & Connectivity Heading + Explore Locality CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
              Location &amp; Connectivity
            </span>
            <h2
              id="property-location-heading"
              className="text-base sm:text-lg font-display font-bold text-[#111111] flex items-center gap-1.5"
            >
              <MapPin className="w-4 h-4 text-[#E85D3F] shrink-0" aria-hidden="true" />
              <span className="truncate">{locationHeaderDisplay}</span>
            </h2>
          </div>

          {localityUrl && (
            <Link
              href={localityUrl}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FAFAF8] hover:bg-[#F2EFE9] border border-[#E6E2DC] text-xs font-display font-semibold text-[#111111] transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap"
            >
              <span>Explore {localityName}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* 2. Locality Description */}
        {locationNarrative && (
          <p className="text-xs sm:text-sm text-[#111111]/75 font-body leading-relaxed max-w-[72ch]">
            {locationNarrative}
          </p>
        )}

        {/* 3 & 4. Accuracy Disclosure + Always-Visible Map */}
        {mapCoords ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-body">
              {hasExactProjectPin ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#218C5A]/10 text-[#218C5A] font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Project complex location verified ({listing.project?.name || localityName});
                    exact unit/tower entry shared upon visit.
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200/80 text-amber-800 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                  <span>
                    Approximate locality map only ({localityName}); exact property address shared
                    upon visit.
                  </span>
                </span>
              )}
            </div>

            {/* Always-Visible Interactive Map */}
            <div className="rounded-xl overflow-hidden border border-[#E6E2DC] h-[250px] sm:h-[300px]">
              <ProjectLocationMap
                coordinates={mapCoords}
                projectName={listing.project?.name || listing.title}
                locationName={localityName}
                locationStatus={
                  hasExactProjectPin ? 'VERIFIED_PROJECT_LOCATION' : 'APPROXIMATE_LOCATION'
                }
                coordinateSource={hasExactProjectPin ? 'PROJECT' : 'LOCATION'}
                nearbyMarkers={nearbyMarkers}
                selectedMarkerId={selectedPlaceId ? `place-${selectedPlaceId}` : null}
                onMarkerClick={(marker) => {
                  const id = marker.id.startsWith('place-') ? marker.id.slice(6) : marker.id;
                  setSelectedPlaceId((prev) => (prev === id ? null : id));
                }}
                autoFitMarkers={nearbyMarkers.length > 0}
                className="w-full h-full !min-h-[250px]"
              />
            </div>
          </div>
        ) : (
          <p className="text-xs font-body text-[#111111]/60 pt-1">
            Exact building gate and property address details are shared upon site visit
            confirmation.
          </p>
        )}

        {/* 5 & 6. Independently Collapsible Nearby Connectivity Section */}
        {nearbyPlaces.length > 0 && (
          <div className="pt-3 border-t border-[#E6E2DC]/75 space-y-3">
            {/* Always-Visible Nearby Connectivity Heading + Independent Expand/Collapse Control */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-display font-bold text-[#111111]">
                  {allVerifiedEntrances
                    ? 'Verified Entrance Connectivity'
                    : 'Nearby Connectivity'}
                </h3>
                <p className="text-[11px] font-body text-[#111111]/60 truncate">
                  {nearbyExpanded && mapCoords
                    ? 'Tap a place below to highlight it on the map'
                    : nearbySummaryText}
                </p>
              </div>

              <button
                type="button"
                aria-expanded={nearbyExpanded}
                aria-controls={nearbyPanelId}
                onClick={() => setNearbyExpanded((prev) => !prev)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FAFAF8] hover:bg-[#F3EFE8] border border-[#E6E2DC] text-xs font-display font-semibold text-[#111111] transition-colors self-start sm:self-auto shrink-0 cursor-pointer"
              >
                <span>{nearbyExpanded ? 'Hide Nearby Places' : 'Show Nearby Places'}</span>
                {nearbyExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#E85D3F]" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Collapsible Nearby Places List (Collapsed by Default) */}
            <div
              id={nearbyPanelId}
              hidden={!nearbyExpanded}
              className={nearbyExpanded ? 'space-y-3.5 pt-1' : 'hidden'}
            >
              {/* Category Filter Tabs (only when multiple categories exist) */}
              {groupedPlaces.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Filter nearby places by category"
                  className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeGroupFilter === 'ALL'}
                    onClick={() => setActiveGroupFilter('ALL')}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-display font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                      activeGroupFilter === 'ALL'
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-[#FAFAF8] text-[#111111]/75 border-[#E6E2DC] hover:border-[#111111]/30'
                    }`}
                  >
                    All ({nearbyPlaces.length})
                  </button>
                  {groupedPlaces.map((group) => {
                    const GroupIcon = group.icon;
                    const isSelected = activeGroupFilter === group.key;
                    return (
                      <button
                        key={group.key}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setActiveGroupFilter(group.key)}
                        className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-display font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#E85D3F] text-white border-[#E85D3F]'
                            : 'bg-[#FAFAF8] text-[#111111]/75 border-[#E6E2DC] hover:border-[#111111]/30'
                        }`}
                      >
                        <GroupIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {group.label} ({group.places.length})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Grouped Nearby Place Cards */}
              <div className="space-y-4">
                {visibleGroups.map((group) => {
                  const GroupIcon = group.icon;
                  return (
                    <div key={group.key} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-display font-bold text-[#111111] flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="w-6 h-6 rounded-md bg-[#FAFAF8] border border-[#E6E2DC] flex items-center justify-center text-[#E85D3F]"
                          >
                            <GroupIcon className="w-3.5 h-3.5" />
                          </span>
                          <span>{group.label}</span>
                        </h4>
                        <span className="text-[11px] font-body text-[#111111]/55 tabular-nums">
                          {group.places.length} {group.places.length === 1 ? 'place' : 'places'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {group.places.map((place) => {
                          const isSelected = selectedPlaceId === place.id;
                          const precisionStatus = resolvePlaceCoordinatePrecisionStatus(
                            place.coordinatePrecisionStatus
                          );
                          const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
                          const badgeClasses =
                            precisionStatus === 'VERIFIED_ENTRANCE'
                              ? 'bg-[#218C5A]/10 text-[#218C5A] border-[#218C5A]/20'
                              : precisionStatus === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'
                                ? 'bg-sky-50 text-sky-800 border-sky-200/80'
                                : 'bg-stone-100 text-stone-700 border-stone-200/80';

                          const hasVerifiedRoadRoute = Boolean(place.isRoadRouteAvailable);
                          const verifiedDistanceLabel =
                            hasVerifiedRoadRoute && place.formattedRouteDistance
                              ? place.formattedRouteDistance
                              : place.formattedDistance?.trim() || null;
                          const verifiedDurationLabel =
                            hasVerifiedRoadRoute && place.formattedDuration?.trim()
                              ? place.formattedDuration.trim()
                              : null;

                          return (
                            <button
                              key={place.id}
                              type="button"
                              data-coordinate-precision={precisionStatus}
                              onClick={() =>
                                setSelectedPlaceId((prev) =>
                                  prev === place.id ? null : place.id
                                )
                              }
                              className={`text-left min-h-[54px] px-3 py-2.5 rounded-xl border transition-colors flex items-start justify-between gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#E85D3F]/[0.06] border-[#E85D3F]/40'
                                  : 'bg-[#FAFAF8] border-[#E6E2DC]/80 hover:border-[#111111]/20'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <span className="text-xs font-display font-semibold text-[#111111] block truncate">
                                  {place.name}
                                </span>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span
                                    data-precision-badge={precisionStatus}
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-display font-semibold ${badgeClasses}`}
                                  >
                                    {precisionMeta.badgeLabel}
                                  </span>
                                  <span className="text-[11px] font-body text-[#111111]/60 truncate">
                                    {place.categoryDisplay}
                                    {place.locality ? ` · ${place.locality}` : ''}
                                  </span>
                                </div>
                              </div>

                              {(verifiedDistanceLabel || verifiedDurationLabel) && (
                                <div className="flex flex-col items-end gap-1 shrink-0 text-right">
                                  {verifiedDistanceLabel && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-semibold text-[#111111]/80 bg-white px-2 py-0.5 rounded border border-[#E6E2DC]">
                                      {hasVerifiedRoadRoute && (
                                        <Route
                                          className="w-3 h-3 text-[#E85D3F] shrink-0"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span>{verifiedDistanceLabel}</span>
                                    </span>
                                  )}
                                  {verifiedDurationLabel && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-body font-medium text-[#218C5A] tabular-nums">
                                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      <span>{verifiedDurationLabel}</span>
                                    </span>
                                  )}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {(locationInfo?.nearbyDisclosure || routingAttribution) && (
                <div className="pt-1 space-y-1 text-[11px] font-body text-[#111111]/55 leading-relaxed">
                  {locationInfo?.nearbyDisclosure && <p>{locationInfo.nearbyDisclosure}</p>}
                  {routingAttribution && <p>{routingAttribution}</p>}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
