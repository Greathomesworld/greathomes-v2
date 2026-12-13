import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { placeRepository } from '@/src/infrastructure/repositories/placeProvider';
import { fetchOverpassCorridorPreview } from '@/src/domain/places/poiIngestionService';

export async function POST(req: NextRequest) {
  const auth = await verifyStaffCapability(req, 'location.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const body = await req.json();
    const corridorSlug =
      typeof body.corridorSlug === 'string' ? body.corridorSlug.trim() : '';

    if (!corridorSlug) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: 'corridorSlug is required.' },
        { status: 400 }
      );
    }

    const radiusMeters =
      typeof body.radiusMeters === 'number' && Number.isFinite(body.radiusMeters)
        ? Math.min(Math.max(Math.round(body.radiusMeters), 1000), 8000)
        : undefined;

    const existingPlaces = await placeRepository.findAll();

    // Strictly READ-ONLY dry-run against permitted OSM Overpass host allowlist
    const preview = await fetchOverpassCorridorPreview({
      corridorSlugOrName: corridorSlug,
      existingPlaces,
      radiusMeters,
    });

    return NextResponse.json(preview);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Unable to execute Overpass corridor preview.';
    const isClientError =
      message.includes('Unknown geographic corridor') || message.includes('allowlist');
    return NextResponse.json(
      { error: isClientError ? 'VALIDATION_ERROR' : 'SERVER_ERROR', message },
      { status: isClientError ? 400 : 500 }
    );
  }
}
