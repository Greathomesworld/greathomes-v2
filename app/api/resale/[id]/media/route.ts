import { NextRequest, NextResponse } from 'next/server';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateResalePaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { normalizeListingMediaCategory } from '@/src/domain/properties/canonicalContract';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    await ensureSeedData();
    const { id } = await context.params;
    const media = await resaleListingService.findMediaByListingId(id);
    return NextResponse.json({ success: true, data: media });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['resale.manageMedia', 'MANAGE_RESALE']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized to manage media' },
      { status: auth.status || 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    await ensureSeedData();
    const { id } = await context.params;
    const listing = await resaleListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Resale listing not found' }, { status: 404 });
    }

    if (!body || typeof body.url !== 'string' || !body.url.trim()) {
      return NextResponse.json({ success: false, error: 'Media URL is required' }, { status: 400 });
    }
    if (body.sortOrder !== undefined && (typeof body.sortOrder !== 'number' || !Number.isFinite(body.sortOrder))) {
      return NextResponse.json({ success: false, error: 'sortOrder must be a finite number' }, { status: 400 });
    }

    const existingMedia = await resaleListingService.findMediaByListingId(id);
    const defaultSortOrder =
      typeof body.sortOrder === 'number' ? body.sortOrder : existingMedia.length;

    const rawCategory = body.category !== undefined ? body.category : 'EXTERIOR';
    const normalizedCategory = normalizeListingMediaCategory(rawCategory);
    if (!normalizedCategory.valid) {
      return NextResponse.json({ success: false, error: normalizedCategory.error }, { status: 400 });
    }

    const media = await resaleListingService.addMedia(id, {
      mediaType: typeof body.mediaType === 'string' && body.mediaType.trim() ? body.mediaType : 'IMAGE',
      category: normalizedCategory.value,
      url: body.url.trim(),
      altText: typeof body.altText === 'string' ? body.altText : null,
      caption: typeof body.caption === 'string' ? body.caption : null,
      sortOrder: defaultSortOrder,
      isFeatured: Boolean(body.isFeatured),
    });

    revalidateResalePaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });

    return NextResponse.json({ success: true, data: media }, { status: 201 });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['resale.manageMedia', 'MANAGE_RESALE']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized to reorder media' },
      { status: auth.status || 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    await ensureSeedData();
    const { id } = await context.params;
    const listing = await resaleListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Resale listing not found' }, { status: 404 });
    }

    const items = body?.items as { id: string; sortOrder: number; isFeatured?: boolean }[];
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Expected items array with id and sortOrder' },
        { status: 400 }
      );
    }

    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || typeof item.sortOrder !== 'number' || !Number.isFinite(item.sortOrder)) {
        return NextResponse.json(
          { success: false, error: 'Each reorder item must include a valid id and finite sortOrder' },
          { status: 400 }
        );
      }
    }

    const existingMedia = await resaleListingService.findMediaByListingId(id);
    const ownedIds = new Set(existingMedia.map((m: any) => m.id));
    const missingItem = items.find((item) => !ownedIds.has(item.id));
    if (missingItem) {
      return NextResponse.json(
        { success: false, error: `Media item '${missingItem.id}' not found on this resale listing` },
        { status: 404 }
      );
    }

    for (const item of items) {
      await resaleListingService.updateMedia(item.id, {
        sortOrder: item.sortOrder,
        ...(item.isFeatured !== undefined ? { isFeatured: Boolean(item.isFeatured) } : {}),
      });
    }

    const updatedMedia = await resaleListingService.findMediaByListingId(id);
    revalidateResalePaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });

    return NextResponse.json({ success: true, data: updatedMedia });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
