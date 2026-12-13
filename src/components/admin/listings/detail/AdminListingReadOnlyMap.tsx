'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { cartoMapProvider } from '@/src/infrastructure/maps/carto/cartoProvider';
import type { MapInstance } from '@/src/domain/locations/map/types';
import { isValidCoordinate } from '@/src/domain/projects/viewModels/projectLocationViewModel';

interface AdminListingReadOnlyMapProps {
  latitude: number;
  longitude: number;
  label?: string;
}

export function AdminListingReadOnlyMap({
  latitude,
  longitude,
  label = 'Listing Location',
}: AdminListingReadOnlyMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const [failed, setFailed] = useState(false);

  const valid = isValidCoordinate(latitude, longitude);

  useEffect(() => {
    if (!valid || !containerRef.current) return;

    setFailed(false);
    try {
      const instance = cartoMapProvider.createInteractiveMap({
        container: containerRef.current,
        initialViewport: {
          center: { latitude, longitude },
          zoom: 14,
        },
        marker: {
          id: 'admin-detail-readonly-pin',
          coordinates: { latitude, longitude },
          title: label,
          category: 'PROJECT',
        },
        draggableMarker: false,
      });
      mapRef.current = instance;
    } catch {
      setFailed(true);
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.destroy();
        mapRef.current = null;
      }
    };
  }, [valid, latitude, longitude, label]);

  if (!valid) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      <div className="relative h-44 w-full rounded-lg overflow-hidden border border-neutral-200 bg-[#F2EFEA]">
        {failed ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-4 text-center">
            <MapPin className="h-5 w-5 text-accent" />
            <p className="font-display text-xs font-semibold text-neutral-700">
              Map preview unavailable
            </p>
            <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
              {latitude.toFixed(5)}°, {longitude.toFixed(5)}°
            </p>
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full" />
        )}
      </div>
      <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
        Stored coordinates: {latitude.toFixed(5)}° N, {longitude.toFixed(5)}° E
      </p>
    </div>
  );
}
