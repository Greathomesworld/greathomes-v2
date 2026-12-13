'use client';

import React, { useState, useMemo, useCallback } from 'react';
import {
  Navigation,
  MapPin,
  Bus,
  Train,
  GraduationCap,
  Hospital,
  ShoppingBag,
  Landmark,
  Building2,
  Trees,
  Store,
  Info,
} from 'lucide-react';
import { ConnectivityIntelligenceDto } from '@/src/domain/marketIntelligence/dto/locationIntelligenceDto';
import { ProjectLocationMap } from '@/src/components/projects/ProjectLocationMap';
import { MapMarker } from '@/src/domain/locations/map/types';
import {
  getPlaceCoordinatePrecisionMeta,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';

interface LocationConnectivitySectionProps {
  locationName: string;
  coordinates: { latitude: number; longitude: number } | null;
  connectivity: ConnectivityIntelligenceDto;
}

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  METRO: <Train className="w-4 h-4" />,
  AIRPORT: <Navigation className="w-4 h-4" />,
  TRANSIT: <Bus className="w-4 h-4" />,
  EDUCATION: <GraduationCap className="w-4 h-4" />,
  HEALTHCARE: <Hospital className="w-4 h-4" />,
  RETAIL: <ShoppingBag className="w-4 h-4" />,
  SHOPPING: <ShoppingBag className="w-4 h-4" />,
  COMMERCIAL: <Building2 className="w-4 h-4" />,
  RECREATION: <Trees className="w-4 h-4" />,
  DAILY_CONVENIENCE: <Store className="w-4 h-4" />,
  LANDMARK: <Landmark className="w-4 h-4" />,
};

const CATEGORY_LABELS: Record<string, string> = {
  METRO: 'Metro',
  AIRPORT: 'Airport',
  TRANSIT: 'Transit',
  EDUCATION: 'Education',
  HEALTHCARE: 'Healthcare',
  RETAIL: 'Shopping & Retail',
  SHOPPING: 'Shopping & Retail',
  COMMERCIAL: 'Commercial & IT',
  RECREATION: 'Recreation',
  DAILY_CONVENIENCE: 'Daily Convenience',
  LANDMARK: 'Landmarks',
};

function formatCategoryLabel(category: string): string {
  if (CATEGORY_LABELS[category]) return CATEGORY_LABELS[category];
  return category
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function LocationConnectivitySection({
  locationName,
  coordinates,
  connectivity,
}: LocationConnectivitySectionProps) {
  const categories = Object.keys(connectivity.placesByCategory || {});
  const [activeCategory, setActiveCategory] = useState<string>(categories[0] || '');
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  const hasValidCoords = Boolean(
    coordinates &&
      coordinates.latitude !== null &&
      coordinates.longitude !== null
  );

  const placesToDisplay =
    connectivity.placesByCategory && activeCategory
      ? connectivity.placesByCategory[activeCategory] || []
      : [];

  const placeCategoryById = useMemo(() => {
    const map = new Map<string, string>();
    const byCat = connectivity.placesByCategory || {};
    for (const [cat, list] of Object.entries(byCat)) {
      for (const place of list || []) {
        map.set(place.id, cat);
      }
    }
    return map;
  }, [connectivity.placesByCategory]);

  const nearbyMarkers = useMemo<MapMarker[]>(() => {
    const markers: MapMarker[] = [];
    const seen = new Set<string>();
    const byCat = connectivity.placesByCategory || {};

    for (const [cat, list] of Object.entries(byCat)) {
      for (const place of list || []) {
        if (
          place.latitude !== undefined &&
          place.latitude !== null &&
          place.longitude !== undefined &&
          place.longitude !== null &&
          !seen.has(place.id)
        ) {
          seen.add(place.id);
          const precisionStatus = resolvePlaceCoordinatePrecisionStatus(
            place.coordinatePrecisionStatus
          );
          const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
          markers.push({
            id: `place-${place.id}`,
            coordinates: { latitude: place.latitude, longitude: place.longitude },
            title: `${place.name} · ${precisionMeta.shortLabel} (${place.distanceDisplay})`,
            category: cat as MapMarker['category'],
            coordinatePrecisionStatus: precisionStatus,
            precisionLabel: precisionMeta.shortLabel,
          });
        }
      }
    }
    return markers.slice(0, 18);
  }, [connectivity.placesByCategory]);

  const handleMarkerClick = useCallback(
    (marker: MapMarker) => {
      const placeId = marker.id.startsWith('place-') ? marker.id.slice(6) : marker.id;
      setSelectedPlaceId(placeId);
      const cat = placeCategoryById.get(placeId);
      if (cat && cat !== activeCategory) {
        setActiveCategory(cat);
      }
    },
    [placeCategoryById, activeCategory]
  );

  const disclosureText =
    connectivity.disclosureMessage ||
    `Approximate straight-line distances measured from the ${locationName} locality centre. Exact driving times vary by project site.`;

  return (
    <section
      id="connectivity"
      className="space-y-5 pt-8 border-t border-[rgba(17,17,17,0.08)]"
      aria-labelledby="connectivity-heading"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2
            id="connectivity-heading"
            className="text-xl sm:text-2xl font-display font-semibold text-[#111111] tracking-tight"
          >
            Location &amp; Connectivity
          </h2>
          <p className="text-xs sm:text-sm font-body text-[#111111]/60 mt-0.5">
            Transit, education, healthcare, daily convenience and key landmarks around {locationName}.
          </p>
        </div>
        {categories.length > 0 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAFAF8] border border-[rgba(17,17,17,0.08)] text-[11px] font-body text-[#111111]/70 self-start sm:self-auto">
            <Info className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
            <span>Straight-line from locality centre</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Map Container */}
        <div className="lg:col-span-7">
          {hasValidCoords && coordinates ? (
            <div className="rounded-2xl overflow-hidden border border-[rgba(17,17,17,0.08)] shadow-xs min-h-[280px] sm:min-h-[360px] h-[320px] sm:h-[400px]">
              <ProjectLocationMap
                coordinates={coordinates}
                projectName={locationName}
                locationName={locationName}
                coordinateSource="LOCATION"
                nearbyMarkers={nearbyMarkers}
                selectedMarkerId={selectedPlaceId ? `place-${selectedPlaceId}` : null}
                onMarkerClick={handleMarkerClick}
                autoFitMarkers={nearbyMarkers.length > 0}
                className="w-full h-full"
              />
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-[#FAFAF8] border border-[rgba(17,17,17,0.08)] text-center text-xs text-[#111111]/60 font-body">
              Exact cartographic coordinates for {locationName} are currently being verified.
            </div>
          )}
        </div>

        {/* Nearby Places List */}
        <div className="lg:col-span-5 space-y-4">
          {categories.length > 0 ? (
            <>
              {/* Category selector pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {categories.map((cat) => {
                  const isActive = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-display font-medium transition-all cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#111111] text-white font-semibold shadow-xs'
                          : 'bg-[#FAFAF8] text-[#111111]/70 border border-[rgba(17,17,17,0.08)] hover:bg-neutral-100 hover:text-[#111111]'
                      }`}
                    >
                      {CATEGORY_ICONS[cat] || <MapPin className="w-3.5 h-3.5" />}
                      <span>{formatCategoryLabel(cat)}</span>
                    </button>
                  );
                })}
              </div>

              {/* Places List */}
              <div className="bg-white border border-[rgba(17,17,17,0.08)] rounded-xl divide-y divide-[rgba(17,17,17,0.06)] overflow-hidden shadow-2xs">
                {placesToDisplay.length === 0 ? (
                  <div className="p-4 text-xs text-[#111111]/50 text-center font-body">
                    No operational landmarks listed under this category.
                  </div>
                ) : (
                  placesToDisplay.map((place) => {
                    const isSelected = selectedPlaceId === place.id;
                    const precisionStatus = resolvePlaceCoordinatePrecisionStatus(
                      place.coordinatePrecisionStatus
                    );
                    const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
                    const precisionBadgeClass =
                      precisionStatus === 'VERIFIED_ENTRANCE'
                        ? 'bg-[#218C5A]/10 text-[#218C5A] border-[#218C5A]/20'
                        : precisionStatus === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE'
                          ? 'bg-sky-50 text-sky-800 border-sky-200/80'
                          : 'bg-stone-100 text-stone-700 border-stone-200/80';
                    return (
                      <button
                        key={place.id}
                        type="button"
                        data-coordinate-precision={precisionStatus}
                        onClick={() =>
                          setSelectedPlaceId((prev) => (prev === place.id ? null : place.id))
                        }
                        className={`w-full text-left p-3.5 flex items-center justify-between gap-2 text-xs sm:text-sm font-body transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#E85D3F]/[0.06]'
                            : 'hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`p-1.5 rounded-lg shrink-0 ${
                              isSelected
                                ? 'bg-[#E85D3F] text-white'
                                : 'bg-[rgba(17,17,17,0.04)] text-[#111111]/70'
                            }`}
                          >
                            {CATEGORY_ICONS[activeCategory] || <MapPin className="w-4 h-4" />}
                          </div>
                          <div className="min-w-0">
                            <span className="font-medium text-[#111111] block truncate">
                              {place.name}
                            </span>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span
                                data-precision-badge={precisionStatus}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-display font-semibold ${precisionBadgeClass}`}
                              >
                                {precisionMeta.badgeLabel}
                              </span>
                              {place.locality && (
                                <span className="text-[11px] text-[#111111]/55 truncate">
                                  {place.locality}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold text-[#111111]/70 bg-[#FAFAF8] px-2 py-1 rounded border border-[rgba(17,17,17,0.06)] shrink-0">
                          {place.distanceDisplay}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <p className="text-[11px] font-body text-[#111111]/55 leading-relaxed">
                {disclosureText}
              </p>
            </>
          ) : (
            <div className="p-6 rounded-xl bg-white border border-[rgba(17,17,17,0.08)] text-center text-xs text-[#111111]/60 font-body">
              Nearby landmark connectivity intelligence is currently being compiled for {locationName}.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

