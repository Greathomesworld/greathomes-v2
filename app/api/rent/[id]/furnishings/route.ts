import { NextRequest, NextResponse } from 'next/server';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { furnishingService } from '@/src/domain/furnishings/services/furnishingService';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import {
  mapFurnishingApiError,
  NO_STORE_HEADERS,
} from '@/src/domain/furnishings/apiErrorMapper';
import { scopeAdminFurnishingsForRole } from '@/src/domain/projects/adminListingPrivacy';

const RENTAL_FURNISHING_READ_CAPS = [
  'rental.read',
  'listing.read',
  'rental.manageFurnishings',
  'listing.manageFurnishings',
  'MANAGE_RENTAL',
] as const;

const RENTAL_FURNISHING_WRITE_CAPS = [
  'rental.manageFurnishings',
  'listing.manageFurnishings',
  'MANAGE_RENTAL',
] as const;

async function invalidateRentalListingCaches(id: string): Promise<void> {
  rentalListingService.invalidatePublishedCache();
  try {
    const adminListing = await rentalListingService.getAdminListingById(id);
    revalidateRentalPaths({
      id,
      slug: adminListing?.slug ?? null,
      projectSlug: adminListing?.project?.slug ?? null,
      locationSlug: adminListing?.location?.slug ?? adminListing?.project?.location?.slug ?? null,
    });
  } catch {
    revalidateRentalPaths({ id });
  }
}

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await props.params;
    const { searchParams } = new URL(request.url);
    const wantsAdminScope =
      searchParams.get('scope') === 'admin' ||
      searchParams.get('includeInternal') === 'true';

    if (wantsAdminScope) {
      const auth = await requireAnyCapability(request, [...RENTAL_FURNISHING_READ_CAPS]);
      if (!auth.authorized) {
        return NextResponse.json(
          { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
          { status: auth.status || 401, headers: NO_STORE_HEADERS }
        );
      }

      const listing = await rentalListingService.getAdminListingById(id);
      if (!listing) {
        return NextResponse.json(
          { error: 'NOT_FOUND', message: 'Rental listing not found.' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const rawItems = await furnishingService.getAdminRentalFurnishings(id);
      const items = scopeAdminFurnishingsForRole(rawItems, auth.role, 'RENTAL');
      return NextResponse.json(
        { data: items, total: items.length },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    // Public read: only expose inventory for PUBLISHED rental listings, strictly without internalNotes
    const publicListing = await rentalListingService.getPublicListingById(id);
    if (!publicListing) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Rental listing not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const items = await furnishingService.getPublicRentalFurnishings(id);
    return NextResponse.json(
      { data: items, total: items.length },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to fetch rental listing furnishings.');
  }
}

export async function POST(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RENTAL_FURNISHING_WRITE_CAPS]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const created = await furnishingService.addListingFurnishing(
      'RENTAL',
      id,
      body as Parameters<typeof furnishingService.addListingFurnishing>[2]
    );
    await invalidateRentalListingCaches(id);
    const items = await furnishingService.getAdminRentalFurnishings(id);

    return NextResponse.json(
      {
        data: created,
        items,
        total: items.length,
        message: 'Furnishing item added to rental listing.',
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to add furnishing item to rental listing.');
  }
}

export async function PUT(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RENTAL_FURNISHING_WRITE_CAPS]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: { items?: unknown } | null = null;
  try {
    body = (await request.json()) as { items?: unknown };
  } catch {
    return NextResponse.json(
      { error: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!body || !Array.isArray(body.items)) {
    return NextResponse.json(
      { error: 'FURNISHING_VALIDATION_ERROR', message: 'Request body must include an "items" array.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const updated = await furnishingService.replaceListingFurnishings(
      'RENTAL',
      id,
      body.items as Parameters<typeof furnishingService.replaceListingFurnishings>[2]
    );
    await invalidateRentalListingCaches(id);

    return NextResponse.json(
      {
        data: updated,
        total: updated.length,
        message: 'Rental listing furnishings updated.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to update rental listing furnishings.');
  }
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RENTAL_FURNISHING_WRITE_CAPS]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const entryId = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : undefined;
    const furnishingItemId =
      typeof body?.furnishingItemId === 'string' && body.furnishingItemId.trim()
        ? body.furnishingItemId.trim()
        : undefined;

    const updated = await furnishingService.updateListingFurnishing(
      'RENTAL',
      id,
      { id: entryId, furnishingItemId },
      body as Parameters<typeof furnishingService.updateListingFurnishing>[3]
    );
    await invalidateRentalListingCaches(id);
    const items = await furnishingService.getAdminRentalFurnishings(id);

    return NextResponse.json(
      {
        data: updated,
        items,
        total: items.length,
        message: 'Rental listing furnishing item updated.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to update rental listing furnishing item.');
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RENTAL_FURNISHING_WRITE_CAPS]);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const { searchParams } = new URL(request.url);
    let entryId = searchParams.get('id') || undefined;
    let furnishingItemId = searchParams.get('furnishingItemId') || undefined;

    if (!entryId && !furnishingItemId) {
      try {
        const body = (await request.json()) as Record<string, unknown>;
        if (typeof body?.id === 'string' && body.id.trim()) entryId = body.id.trim();
        if (typeof body?.furnishingItemId === 'string' && body.furnishingItemId.trim()) {
          furnishingItemId = body.furnishingItemId.trim();
        }
      } catch {
        // Optional body if query params were expected
      }
    }

    const removed = await furnishingService.removeListingFurnishing('RENTAL', id, {
      id: entryId,
      furnishingItemId,
    });
    if (!removed) {
      return NextResponse.json(
        { error: 'FURNISHING_NOT_FOUND', message: 'Furnishing inventory entry not found on this rental listing.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    await invalidateRentalListingCaches(id);
    const items = await furnishingService.getAdminRentalFurnishings(id);

    return NextResponse.json(
      {
        deleted: true,
        items,
        total: items.length,
        message: 'Furnishing item removed from rental listing.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to remove furnishing item from rental listing.');
  }
}
