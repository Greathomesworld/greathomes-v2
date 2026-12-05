import React from 'react';
import type { Metadata } from 'next';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { NearbyDiscoveryClient } from '@/src/components/location/NearbyDiscoveryClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Properties Near Me in Kolkata | Great Homes',
  description:
    'Find verified residential projects, resale flats, and rental homes near your location across Kolkata micro-markets.',
};

const EXCLUDED_TYPES = new Set(['STATE', 'CITY', 'DISTRICT']);

export default async function NearbyPropertiesPage() {
  await ensureSeedData();

  const [allLocations, initialResult] = await Promise.all([
    locationRepository.findAll().catch(() => []),
    locationIntelligenceService.discoverNearbyProperties({
      radiusKm: 10,
      mode: 'ALL',
      limit: 24,
    }),
  ]);

  const microMarkets = allLocations
    .filter((l: any) => !EXCLUDED_TYPES.has(String(l.type || '').toUpperCase()) && l.slug)
    .map((l: any) => ({
      id: l.id,
      name: l.name,
      slug: l.slug,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <NearbyDiscoveryClient
      initialResult={initialResult}
      microMarkets={microMarkets}
    />
  );
}
