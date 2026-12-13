import { NextRequest, NextResponse } from 'next/server';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { normalizeAmenityBatchIds } from '@/src/domain/amenities/amenityAssociationBatch';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    await ensureSeedData();
    const { id } = await context.params;
    const amenities = await rentalListingService.findAmenitiesByListingId(id);
    return NextResponse.json({ success: true, data: amenities }, { headers: NO_STORE_HEADERS });
  } catch (error: unknown) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: (error as Error).message },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to load rental amenities';
    return NextResponse.json({ success: false, error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    await ensureSeedData();
    const auth = await requireAnyCapability(req, [
      'rental.manageAmenities',
      'MANAGE_RENTAL',
    ]);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized to manage rental amenities' },
        { status: auth.status || 401, headers: NO_STORE_HEADERS }
      );
    }

    const { id } = await context.params;
    const listing = await rentalListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json(
        { success: false, error: 'Rental listing not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const body = await req.json().catch(() => null);
    const normalized = normalizeAmenityBatchIds(body);
    if (normalized.error) {
      return NextResponse.json(
        { success: false, error: normalized.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const batchResult = await rentalListingService.associateAmenitiesBatch(
      id,
      normalized.amenityIds
    );

    if (batchResult.failedCount > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Batch rejected: ${batchResult.failedCount} invalid master amenity ID(s).`,
          ...batchResult,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updatedAmenities = await rentalListingService.findAmenitiesByListingId(id);
    revalidateRentalPaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });

    return NextResponse.json(
      {
        success: true,
        ...batchResult,
        data: updatedAmenities,
        message:
          batchResult.skippedCount > 0
            ? `Attached ${batchResult.attachedCount} amenity association(s); skipped ${batchResult.skippedCount} already attached.`
            : `Attached ${batchResult.attachedCount} amenity association(s).`,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: (error as Error).message },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to associate amenities';
    return NextResponse.json({ success: false, error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    await ensureSeedData();
    const auth = await requireAnyCapability(req, [
      'rental.manageAmenities',
      'MANAGE_RENTAL',
    ]);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized to manage rental amenities' },
        { status: auth.status || 401, headers: NO_STORE_HEADERS }
      );
    }

    const { id } = await context.params;
    const listing = await rentalListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json(
        { success: false, error: 'Rental listing not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    let amenityId = searchParams.get('amenityId');

    if (!amenityId) {
      const body = await req.json().catch(() => null);
      if (body && typeof body.amenityId === 'string') {
        amenityId = body.amenityId;
      }
    }

    if (!amenityId || !amenityId.trim()) {
      return NextResponse.json(
        { success: false, error: 'amenityId is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    await rentalListingService.removeAmenity(id, amenityId.trim());
    const updatedAmenities = await rentalListingService.findAmenitiesByListingId(id);
    revalidateRentalPaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });
    return NextResponse.json(
      {
        success: true,
        data: updatedAmenities,
        message: 'Amenity disassociated successfully',
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: (error as Error).message },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to disassociate amenity';
    return NextResponse.json({ success: false, error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
