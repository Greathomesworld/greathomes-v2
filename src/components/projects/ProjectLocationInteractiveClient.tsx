'use client';

import React, { useState, useCallback, useMemo } from 'react';
import {
  MapCoordinates,
  MapMarker,
  MapRouteGeometry,
} from '@/src/domain/locations/map/types';
import { NearbyPlaceDto } from '@/src/domain/places/entities';
import {
  getPlaceCoordinatePrecisionMeta,
  isExactEntranceToEntrancePair,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';
import {
  CoordinateSource,
  ProjectLocationStatus,
} from '@/src/domain/projects/viewModels/projectLocationViewModel';
import {
  ProjectLocationMap,
  ActiveMapRouteSummary,
} from './ProjectLocationMap';
import { ProjectNearbyPlaces } from './ProjectNearbyPlaces';

export interface ProjectLocationInteractiveClientProps {
  coordinates: MapCoordinates | null;
  projectName: string;
  projectSlug?: string;
  locationName: string;
  locationStatus: ProjectLocationStatus;
  coordinateSource: CoordinateSource;
  hasVerifiedProjectCoordinates: boolean;
  nearbyPlaces: NearbyPlaceDto[];
  routingAttribution?: string | null;
  connectivityDisclosure?: string | null;
}

export function buildGuardedFallbackDirectionsUrl(params: {
  hasVerifiedProjectCoordinates: boolean;
  allowExternalDirections: boolean;
  origin: MapCoordinates | null;
  destination: MapCoordinates;
}): string | null {
  if (!params.hasVerifiedProjectCoordinates || !params.allowExternalDirections || !params.origin) {
    return null;
  }
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
    `${params.origin.latitude.toFixed(6)},${params.origin.longitude.toFixed(6)}`
  )}&destination=${encodeURIComponent(
    `${params.destination.latitude.toFixed(6)},${params.destination.longitude.toFixed(6)}`
  )}&travelmode=driving`;
}

export function buildRouteRejectionSummary(params: {
  place: Pick<NearbyPlaceDto, 'id' | 'name'>;
  precisionStatus: ReturnType<typeof resolvePlaceCoordinatePrecisionStatus>;
  serverMessage: string | null;
}): ActiveMapRouteSummary {
  const precisionMeta = getPlaceCoordinatePrecisionMeta(params.precisionStatus);
  return {
    placeId: params.place.id,
    destinationName: params.place.name,
    distanceLabel: null,
    durationLabel: null,
    externalDirectionsUrl: null,
    isRoadGeometry: false,
    destinationCoordinatePrecisionStatus: params.precisionStatus,
    isExactEntranceToEntrance: false,
    directionsLabel: precisionMeta.directionsLabel,
    disclosureMessage:
      params.serverMessage ||
      precisionMeta.routeDisclosure ||
      'Route is unavailable for this destination under current coordinate verification rules.',
  };
}

export function buildTransientRouteErrorSummary(params: {
  place: Pick<NearbyPlaceDto, 'id' | 'name' | 'formattedRouteDistance' | 'formattedDistance' | 'formattedDuration'>;
  precisionStatus: ReturnType<typeof resolvePlaceCoordinatePrecisionStatus>;
  fallbackDirectionsUrl: string | null;
}): ActiveMapRouteSummary {
  const precisionMeta = getPlaceCoordinatePrecisionMeta(params.precisionStatus);
  return {
    placeId: params.place.id,
    destinationName: params.place.name,
    distanceLabel: params.place.formattedRouteDistance || params.place.formattedDistance,
    durationLabel: params.place.formattedDuration ?? null,
    externalDirectionsUrl: params.fallbackDirectionsUrl,
    isRoadGeometry: false,
    destinationCoordinatePrecisionStatus: params.precisionStatus,
    isExactEntranceToEntrance: false,
    directionsLabel: precisionMeta.directionsLabel,
    disclosureMessage:
      precisionMeta.routeDisclosure ||
      (params.fallbackDirectionsUrl
        ? 'Could not load route geometry; open external driving directions.'
        : 'Could not load route geometry right now.'),
  };
}

export function ProjectLocationInteractiveClient({
  coordinates,
  projectName,
  projectSlug,
  locationName,
  locationStatus,
  coordinateSource,
  hasVerifiedProjectCoordinates,
  nearbyPlaces,
  routingAttribution,
  connectivityDisclosure,
}: ProjectLocationInteractiveClientProps) {
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [routeGeometry, setRouteGeometry] = useState<MapRouteGeometry | null>(null);
  const [activeRouteSummary, setActiveRouteSummary] =
    useState<ActiveMapRouteSummary | null>(null);
  const [loadingRoutePlaceId, setLoadingRoutePlaceId] = useState<string | null>(null);

  const nearbyMarkers: MapMarker[] = useMemo(() => {
    if (!hasVerifiedProjectCoordinates) return [];
    return nearbyPlaces.map((p) => {
      const precisionStatus = resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus);
      const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);
      const isRoad =
        p.isRoadRouteAvailable === true &&
        p.distanceMetric === 'ROAD_ROUTE' &&
        Boolean(p.formattedRouteDistance);
      const distLabel = isRoad
        ? `${p.formattedRouteDistance}${p.formattedDuration ? ` · ~${p.formattedDuration}` : ''}`
        : `${p.formattedGeodesicDistance || p.formattedDistance} (straight-line)`;
      return {
        id: p.id,
        coordinates: { latitude: p.latitude, longitude: p.longitude },
        title: `${p.name} · ${precisionMeta.shortLabel} (${distLabel})`,
        category: p.category,
        coordinatePrecisionStatus: precisionStatus,
        precisionLabel: precisionMeta.shortLabel,
      };
    });
  }, [hasVerifiedProjectCoordinates, nearbyPlaces]);

  const handleMarkerClick = useCallback((marker: MapMarker) => {
    if (marker.category === 'PROJECT') {
      setSelectedPlaceId(null);
      return;
    }
    setSelectedPlaceId((prev) => (prev === marker.id ? null : marker.id));
  }, []);

  const handleSelectPlace = useCallback((place: NearbyPlaceDto) => {
    setSelectedPlaceId((prev) => (prev === place.id ? null : place.id));
  }, []);

  const handleClearRoute = useCallback(() => {
    setRouteGeometry(null);
    setActiveRouteSummary(null);
    setSelectedPlaceId(null);
  }, []);

  const handleViewRoute = useCallback(
    async (place: NearbyPlaceDto) => {
      // Toggle off if already active
      if (activeRouteSummary?.placeId === place.id) {
        handleClearRoute();
        return;
      }

      const precisionStatus = resolvePlaceCoordinatePrecisionStatus(place.coordinatePrecisionStatus);
      const precisionMeta = getPlaceCoordinatePrecisionMeta(precisionStatus);

      setSelectedPlaceId(place.id);

      // Strictly block Tier 2 routing and external directions for candidate records under admin review
      if (!precisionMeta.allowTier2RouteGeometry) {
        setRouteGeometry(null);
        setActiveRouteSummary({
          placeId: place.id,
          destinationName: place.name,
          distanceLabel: null,
          durationLabel: null,
          externalDirectionsUrl: null,
          isRoadGeometry: false,
          destinationCoordinatePrecisionStatus: precisionStatus,
          isExactEntranceToEntrance: false,
          directionsLabel: precisionMeta.directionsLabel,
          disclosureMessage: precisionMeta.routeDisclosure,
        });
        return;
      }

      const fallbackDirectionsUrl = buildGuardedFallbackDirectionsUrl({
        hasVerifiedProjectCoordinates,
        allowExternalDirections: precisionMeta.allowExternalDirections,
        origin: coordinates,
        destination: { latitude: place.latitude, longitude: place.longitude },
      });

      if (!projectSlug || !hasVerifiedProjectCoordinates) {
        setRouteGeometry(null);
        setActiveRouteSummary({
          placeId: place.id,
          destinationName: place.name,
          distanceLabel: place.formattedRouteDistance || place.formattedDistance,
          durationLabel: place.formattedDuration ?? null,
          externalDirectionsUrl: fallbackDirectionsUrl,
          isRoadGeometry: false,
          destinationCoordinatePrecisionStatus: precisionStatus,
          isExactEntranceToEntrance: false,
          directionsLabel: precisionMeta.directionsLabel,
          disclosureMessage:
            precisionMeta.routeDisclosure ||
            'Exact project coordinates are required before opening project-to-landmark directions.',
        });
        return;
      }

      setLoadingRoutePlaceId(place.id);
      try {
        const res = await fetch(
          `/api/projects/slug/${encodeURIComponent(projectSlug)}/route?placeId=${encodeURIComponent(place.id)}`
        );
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          const serverMessage =
            typeof errBody?.message === 'string' && errBody.message.trim()
              ? errBody.message.trim()
              : typeof errBody?.error === 'string' && errBody.error.trim()
                ? errBody.error.trim()
                : null;
          if (res.status === 404 || res.status === 403 || res.status === 400) {
            setRouteGeometry(null);
            setActiveRouteSummary(
              buildRouteRejectionSummary({
                place,
                precisionStatus,
                serverMessage,
              })
            );
            return;
          }
          throw new Error(serverMessage || `HTTP ${res.status}`);
        }
        const data = await res.json();
        const resolvedDestPrecision = resolvePlaceCoordinatePrecisionStatus(
          data?.destinationCoordinatePrecisionStatus ?? precisionStatus
        );
        const resolvedDestMeta = getPlaceCoordinatePrecisionMeta(resolvedDestPrecision);
        const exactPair =
          typeof data?.isExactEntranceToEntrance === 'boolean'
            ? data.isExactEntranceToEntrance
            : isExactEntranceToEntrancePair('VERIFIED_PROJECT_LOCATION', resolvedDestPrecision);
        const guardedFallbackForResolved = buildGuardedFallbackDirectionsUrl({
          hasVerifiedProjectCoordinates,
          allowExternalDirections: resolvedDestMeta.allowExternalDirections,
          origin: coordinates,
          destination: { latitude: place.latitude, longitude: place.longitude },
        });
        const hasValidGeometry =
          resolvedDestMeta.allowTier2RouteGeometry &&
          data?.geometry?.type === 'LineString' &&
          Array.isArray(data.geometry.coordinates) &&
          data.geometry.coordinates.length >= 2;

        if (hasValidGeometry) {
          setRouteGeometry(data.geometry as MapRouteGeometry);
          setActiveRouteSummary({
            placeId: place.id,
            destinationName: place.name,
            distanceLabel:
              data.formattedRouteDistance ||
              place.formattedRouteDistance ||
              place.formattedDistance,
            durationLabel: data.formattedDuration || place.formattedDuration || null,
            externalDirectionsUrl: resolvedDestMeta.allowExternalDirections
              ? data.externalDirectionsUrl || guardedFallbackForResolved
              : null,
            isRoadGeometry: true,
            destinationCoordinatePrecisionStatus: resolvedDestPrecision,
            isExactEntranceToEntrance: exactPair,
            directionsLabel: resolvedDestMeta.directionsLabel,
            disclosureMessage: data.disclosureMessage ?? resolvedDestMeta.routeDisclosure,
          });
        } else {
          // Never draw a fake straight line as a driving route
          setRouteGeometry(null);
          setActiveRouteSummary({
            placeId: place.id,
            destinationName: place.name,
            distanceLabel:
              data?.formattedRouteDistance ||
              place.formattedRouteDistance ||
              `${place.formattedGeodesicDistance || place.formattedDistance} (straight-line)`,
            durationLabel: data?.formattedDuration || place.formattedDuration || null,
            externalDirectionsUrl: resolvedDestMeta.allowExternalDirections
              ? data?.externalDirectionsUrl || guardedFallbackForResolved
              : null,
            isRoadGeometry: false,
            destinationCoordinatePrecisionStatus: resolvedDestPrecision,
            isExactEntranceToEntrance: exactPair,
            directionsLabel: resolvedDestMeta.directionsLabel,
            disclosureMessage:
              data?.disclosureMessage ||
              resolvedDestMeta.routeDisclosure ||
              'Interactive route line unavailable right now; open external directions.',
          });
        }
      } catch {
        setRouteGeometry(null);
        setActiveRouteSummary(
          buildTransientRouteErrorSummary({
            place,
            precisionStatus,
            fallbackDirectionsUrl,
          })
        );
      } finally {
        setLoadingRoutePlaceId(null);
      }
    },
    [activeRouteSummary, coordinates, handleClearRoute, hasVerifiedProjectCoordinates, projectSlug]
  );

  return (
    <>
      <ProjectLocationMap
        coordinates={coordinates}
        projectName={projectName}
        locationName={locationName}
        locationStatus={locationStatus}
        coordinateSource={coordinateSource}
        nearbyMarkers={nearbyMarkers}
        selectedMarkerId={selectedPlaceId}
        onMarkerClick={handleMarkerClick}
        routeGeometry={routeGeometry}
        activeRouteSummary={activeRouteSummary}
        onClearRoute={handleClearRoute}
      />

      <ProjectNearbyPlaces
        places={locationStatus === 'LOCATION_UNAVAILABLE' ? [] : nearbyPlaces}
        hasCoordinates={Boolean(coordinates) && locationStatus !== 'LOCATION_UNAVAILABLE'}
        locationStatus={locationStatus}
        coordinateSource={coordinateSource}
        locationName={locationName}
        projectName={projectName}
        attribution={hasVerifiedProjectCoordinates ? routingAttribution : null}
        disclosureMessage={connectivityDisclosure}
        selectedPlaceId={hasVerifiedProjectCoordinates ? selectedPlaceId : null}
        onSelectPlace={hasVerifiedProjectCoordinates ? handleSelectPlace : undefined}
        onViewRoute={hasVerifiedProjectCoordinates && projectSlug ? handleViewRoute : undefined}
        activeRoutePlaceId={hasVerifiedProjectCoordinates ? (activeRouteSummary?.placeId ?? null) : null}
        loadingRoutePlaceId={hasVerifiedProjectCoordinates ? loadingRoutePlaceId : null}
        originCoordinates={hasVerifiedProjectCoordinates ? coordinates : null}
      />
    </>
  );
}
