import { NextRequest, NextResponse } from 'next/server';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { normalizeListingMediaCategory } from '@/src/domain/properties/canonicalContract';

interface RouteContext {
  params: Promise<{ id: string; mediaId: string }>;
}

const ALLOWED_MEDIA_UPDATE_FIELDS = new Set([
  'mediaType',
  'category',
  'url',
  'altText',
  'caption',
  'sortOrder',
  'isFeatured',
]);

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['rental.manageMedia', 'MANAGE_RENTAL']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized to update media' },
      { status: auth.status || 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ success: false, error: 'Invalid media update payload.' }, { status: 400 });
  }

  for (const key of Object.keys(body)) {
    if (!ALLOWED_MEDIA_UPDATE_FIELDS.has(key)) {
      return NextResponse.json({ success: false, error: `Unexpected field '${key}' in media update payload.` }, { status: 400 });
    }
  }

  const updates: Record<string, any> = {};
  if (body.mediaType !== undefined) updates.mediaType = body.mediaType;
  if (body.category !== undefined) {
    const normalizedCat = normalizeListingMediaCategory(body.category);
    if (!normalizedCat.valid) {
      return NextResponse.json({ success: false, error: normalizedCat.error }, { status: 400 });
    }
    updates.category = normalizedCat.value;
  }
  if (body.url !== undefined) {
    if (typeof body.url !== 'string' || !body.url.trim()) {
      return NextResponse.json({ success: false, error: 'url must be a non-empty string' }, { status: 400 });
    }
    updates.url = body.url.trim();
  }
  if (body.altText !== undefined) updates.altText = body.altText;
  if (body.caption !== undefined) updates.caption = body.caption;
  if (body.sortOrder !== undefined) {
    if (typeof body.sortOrder !== 'number' || !Number.isFinite(body.sortOrder)) {
      return NextResponse.json({ success: false, error: 'sortOrder must be a finite number' }, { status: 400 });
    }
    updates.sortOrder = body.sortOrder;
  }
  if (body.isFeatured !== undefined) updates.isFeatured = Boolean(body.isFeatured);

  try {
    await ensureSeedData();
    const { id, mediaId } = await context.params;
    const listing = await rentalListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Rental listing not found' }, { status: 404 });
    }

    const existingMedia = await rentalListingService.findMediaByListingId(id);
    if (!existingMedia.some((m: any) => m.id === mediaId)) {
      return NextResponse.json({ success: false, error: 'Media item not found on this rental listing' }, { status: 404 });
    }

    const updated = await rentalListingService.updateMedia(mediaId, updates);
    if (!updated) {
      return NextResponse.json({ success: false, error: 'Media item not found' }, { status: 404 });
    }

    revalidateRentalPaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });

    return NextResponse.json({ success: true, data: updated });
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

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['rental.manageMedia', 'MANAGE_RENTAL']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized to remove media' },
      { status: auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id, mediaId } = await context.params;
    const listing = await rentalListingService.getAdminListingById(id);
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Rental listing not found' }, { status: 404 });
    }

    const existingMedia = await rentalListingService.findMediaByListingId(id);
    if (!existingMedia.some((m: any) => m.id === mediaId)) {
      return NextResponse.json({ success: false, error: 'Media item not found on this rental listing' }, { status: 404 });
    }

    const removed = await rentalListingService.removeMedia(mediaId);
    if (!removed) {
      return NextResponse.json({ success: false, error: 'Media item not found' }, { status: 404 });
    }

    revalidateRentalPaths({
      id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });

    return NextResponse.json({ success: true, message: 'Media item removed successfully' });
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
