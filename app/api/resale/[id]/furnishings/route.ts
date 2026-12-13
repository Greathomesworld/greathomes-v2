import { NextRequest, NextResponse } from 'next/server';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { furnishingService } from '@/src/domain/furnishings/services/furnishingService';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { revalidateResalePaths } from '@/src/lib/revalidateListingPaths';
import {
  mapFurnishingApiError,
  NO_STORE_HEADERS,
} from '@/src/domain/furnishings/apiErrorMapper';
import { scopeAdminFurnishingsForRole } from '@/src/domain/projects/adminListingPrivacy';

const RESALE_FURNISHING_READ_CAPS = [
  'resale.read',
  'listing.read',
  'resale.manageFurnishings',
  'listing.manageFurnishings',
  'MANAGE_RESALE',
] as const;

const RESALE_FURNISHING_WRITE_CAPS = [
  'resale.manageFurnishings',
  'listing.manageFurnishings',
  'MANAGE_RESALE',
] as const;

async function invalidateResaleListingCaches(id: string): Promise<void> {
  resaleListingService.invalidatePublishedCache();
  try {
    const adminListing = await resaleListingService.getAdminListingById(id);
    revalidateResalePaths({
      id,
      slug: adminListing?.slug ?? null,
      projectSlug: adminListing?.project?.slug ?? null,
      locationSlug: adminListing?.location?.slug ?? adminListing?.project?.location?.slug ?? null,
    });
  } catch {
    revalidateResalePaths({ id });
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
      const auth = await requireAnyCapability(request, [...RESALE_FURNISHING_READ_CAPS]);
      if (!auth.authorized) {
        return NextResponse.json(
          { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
          { status: auth.status || 401, headers: NO_STORE_HEADERS }
        );
      }

      const listing = await resaleListingService.getAdminListingById(id);
      if (!listing) {
        return NextResponse.json(
          { error: 'NOT_FOUND', message: 'Resale listing not found.' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const rawItems = await furnishingService.getAdminResaleFurnishings(id);
      const items = scopeAdminFurnishingsForRole(rawItems, auth.role, 'RESALE');
      return NextResponse.json(
        { data: items, total: items.length },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    // Public read: only expose inventory for PUBLISHED resale listings, strictly without internalNotes
    const publicListing = await resaleListingService.getPublicListingById(id);
    if (!publicListing) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Resale listing not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const items = await furnishingService.getPublicResaleFurnishings(id);
    return NextResponse.json(
      { data: items, total: items.length },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to fetch resale listing furnishings.');
  }
}

export async function POST(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RESALE_FURNISHING_WRITE_CAPS]);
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
      'RESALE',
      id,
      body as Parameters<typeof furnishingService.addListingFurnishing>[2]
    );
    await invalidateResaleListingCaches(id);
    const items = await furnishingService.getAdminResaleFurnishings(id);

    return NextResponse.json(
      {
        data: created,
        items,
        total: items.length,
        message: 'Furnishing item added to resale listing.',
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to add furnishing item to resale listing.');
  }
}

export async function PUT(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RESALE_FURNISHING_WRITE_CAPS]);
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
      'RESALE',
      id,
      body.items as Parameters<typeof furnishingService.replaceListingFurnishings>[2]
    );
    await invalidateResaleListingCaches(id);

    return NextResponse.json(
      {
        data: updated,
        total: updated.length,
        message: 'Resale listing furnishings updated.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to update resale listing furnishings.');
  }
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RESALE_FURNISHING_WRITE_CAPS]);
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
      'RESALE',
      id,
      { id: entryId, furnishingItemId },
      body as Parameters<typeof furnishingService.updateListingFurnishing>[3]
    );
    await invalidateResaleListingCaches(id);
    const items = await furnishingService.getAdminResaleFurnishings(id);

    return NextResponse.json(
      {
        data: updated,
        items,
        total: items.length,
        message: 'Resale listing furnishing item updated.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to update resale listing furnishing item.');
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await requireAnyCapability(request, [...RESALE_FURNISHING_WRITE_CAPS]);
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

    const removed = await furnishingService.removeListingFurnishing('RESALE', id, {
      id: entryId,
      furnishingItemId,
    });
    if (!removed) {
      return NextResponse.json(
        { error: 'FURNISHING_NOT_FOUND', message: 'Furnishing inventory entry not found on this resale listing.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    await invalidateResaleListingCaches(id);
    const items = await furnishingService.getAdminResaleFurnishings(id);

    return NextResponse.json(
      {
        deleted: true,
        items,
        total: items.length,
        message: 'Furnishing item removed from resale listing.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to remove furnishing item from resale listing.');
  }
}
