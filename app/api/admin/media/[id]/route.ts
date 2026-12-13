import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { hasAnyCapability, getRequiredMediaCapabilities } from '@/src/domain/auth/capabilities';
import { mediaRepository } from '@/src/domain/media/repositories/mediaRepository';
import { getStorageProviderForAsset } from '@/src/domain/media/storage/storageProvider';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { isTestIsolationActive } from '@/src/lib/testIsolationContext';
import { revalidateResalePaths, revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';

const ALLOWED_MEDIA_PATCH_FIELDS = new Set([
  'altText',
  'caption',
  'category',
  'sortOrder',
  'isFeatured',
]);

async function revalidateListingMediaIfNeeded(
  req: NextRequest,
  entityType: string,
  entityId: string
) {
  if (isTestIsolationActive(req) || !entityId || entityId === 'general') return;
  if (entityType === 'RESALE') {
    const { resaleListingService } = await import('@/src/domain/projects/services/resaleService');
    const listing = await resaleListingService.getAdminListingById(entityId).catch(() => null);
    if (listing) {
      revalidateResalePaths({
        id: listing.id,
        slug: listing.slug,
        projectSlug: listing.project?.slug,
        locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
      });
    }
  } else if (entityType === 'RENTAL') {
    const { rentalListingService } = await import('@/src/domain/projects/services/rentalService');
    const listing = await rentalListingService.getAdminListingById(entityId).catch(() => null);
    if (listing) {
      revalidateRentalPaths({
        id: listing.id,
        slug: listing.slug,
        projectSlug: listing.project?.slug,
        locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
      });
    }
  }
}

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const reqContext = extractRequestContext(req);
  const auth = await verifyInternalStaff(req);
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || auth.statusCode || 401 }
      ),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, ['MANAGE_MEDIA', 'resale.manageMedia', 'rental.manageMedia'])) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  const { id } = await props.params;
  const asset = await mediaRepository.findById(id);
  if (!asset) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Media asset not found.' }, { status: 404 }),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, getRequiredMediaCapabilities(asset.entityType))) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission for entityType '${asset.entityType}'.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  return withCorrelationHeaders(
    NextResponse.json({ success: true, data: asset, media: asset }),
    reqContext.requestId
  );
}

export async function PATCH(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const reqContext = extractRequestContext(req);
  const auth = await verifyInternalStaff(req);
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || auth.statusCode || 401 }
      ),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, ['MANAGE_MEDIA', 'resale.manageMedia', 'rental.manageMedia'])) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  const { id } = await props.params;
  const existing = await mediaRepository.findById(id);
  if (!existing) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Media asset not found.' }, { status: 404 }),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, getRequiredMediaCapabilities(existing.entityType))) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission for entityType '${existing.entityType}'.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Invalid media metadata payload.' }, { status: 400 }),
        reqContext.requestId
      );
    }

    for (const key of Object.keys(body)) {
      if (!ALLOWED_MEDIA_PATCH_FIELDS.has(key)) {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: `Field '${key}' cannot be modified via media metadata update.` }, { status: 400 }),
          reqContext.requestId
        );
      }
    }

    const updates: any = {};
    if (body.altText !== undefined) {
      if (body.altText !== null && typeof body.altText !== 'string') {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: 'altText must be a string or null.' }, { status: 400 }),
          reqContext.requestId
        );
      }
      updates.altText = body.altText;
    }
    if (body.caption !== undefined) {
      if (body.caption !== null && typeof body.caption !== 'string') {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: 'caption must be a string or null.' }, { status: 400 }),
          reqContext.requestId
        );
      }
      updates.caption = body.caption;
    }
    if (body.category !== undefined) {
      if (typeof body.category !== 'string' || body.category.trim().length === 0) {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: 'category must be a non-empty string.' }, { status: 400 }),
          reqContext.requestId
        );
      }
      updates.category = body.category.trim().toUpperCase();
    }
    if (body.sortOrder !== undefined) {
      let parsedSort: number | null = null;
      if (typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder)) {
        parsedSort = body.sortOrder;
      } else if (typeof body.sortOrder === 'string' && /^-?\d+$/.test(body.sortOrder.trim())) {
        const n = Number(body.sortOrder.trim());
        if (Number.isSafeInteger(n)) parsedSort = n;
      }
      if (parsedSort === null) {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: 'sortOrder must be a finite integer.' }, { status: 400 }),
          reqContext.requestId
        );
      }
      updates.sortOrder = parsedSort;
    }
    if (body.isFeatured !== undefined) {
      if (typeof body.isFeatured !== 'boolean') {
        return withCorrelationHeaders(
          NextResponse.json({ success: false, error: 'isFeatured must be a boolean.' }, { status: 400 }),
          reqContext.requestId
        );
      }
      updates.isFeatured = body.isFeatured;
    }

    const updated = await mediaRepository.update(id, updates);

    if (body.isFeatured === true) {
      await mediaRepository.setFeatured(id, existing.entityType, existing.entityId);
    }

    await revalidateListingMediaIfNeeded(req, existing.entityType, existing.entityId);

    // Audit log
    await auditService.record(
      req,
      auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null,
      {
        action: 'UPDATE',
        resourceType: 'MEDIA',
        resourceId: id,
        resourceLabel: existing.filename,
        before: { altText: existing.altText, caption: existing.caption, category: existing.category },
        after: { altText: updated?.altText, caption: updated?.caption, category: updated?.category },
        metadata: { entityType: existing.entityType, entityId: existing.entityId },
        success: true,
      }
    );

    return withCorrelationHeaders(
      NextResponse.json({ success: true, data: updated }),
      reqContext.requestId
    );
  } catch (err: any) {
    if (err instanceof SyntaxError || err?.name === 'ValidationError') {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Invalid media metadata payload.' }, { status: 400 }),
        reqContext.requestId
      );
    }
    console.error('[PATCH /api/admin/media/[id]] Unexpected error:', err?.message || 'Unknown error');
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Failed to update media asset.' }, { status: 500 }),
      reqContext.requestId
    );
  }
}

export async function DELETE(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const reqContext = extractRequestContext(req);
  const auth = await verifyInternalStaff(req);
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || auth.statusCode || 401 }
      ),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, ['MANAGE_MEDIA', 'resale.manageMedia', 'rental.manageMedia'])) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  const { id } = await props.params;
  const existing = await mediaRepository.findById(id);
  if (!existing) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Media asset not found.' }, { status: 404 }),
      reqContext.requestId
    );
  }

  if (!hasAnyCapability(auth.role, getRequiredMediaCapabilities(existing.entityType))) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission for entityType '${existing.entityType}'.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  // 1. Safe deletion & referential integrity check (e.g. active floorPlanMediaId on project_configurations)
  const refCheck = await mediaRepository.checkReferenced(id);
  if (refCheck.referenced) {
    return withCorrelationHeaders(
      NextResponse.json(
        {
          success: false,
          error:
            refCheck.reason ||
            'Cannot delete media asset because it is actively referenced by another resource.',
        },
        { status: 409 }
      ),
      reqContext.requestId
    );
  }

  // 2. Check whether the underlying storage object is shared by any other media_assets record
  const isSharedObject = await mediaRepository.isStorageObjectShared(existing);

  // 3. Remove entity-media linkage records (project_media, developer_media, resale_listing_media, rental_listing_media)
  const removedLinks = await mediaRepository.removeEntityMediaReferences(existing);

  // 4. Delete media_assets record
  await mediaRepository.delete(id);

  // 5. Delete physical object from storage ONLY when not shared with any other media asset
  let storageDeleted = false;
  if (!isSharedObject && existing.storageKey) {
    try {
      const storage = getStorageProviderForAsset(existing.storageProvider);
      storageDeleted = await storage.delete(existing.storageKey);
    } catch (storageErr) {
      console.warn('[DELETE /api/admin/media/[id]] Storage object delete warning:', storageErr);
    }
  }

  await revalidateListingMediaIfNeeded(req, existing.entityType, existing.entityId);

  // Audit log
  await auditService.record(
    req,
    auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null,
    {
      action: 'DELETE',
      resourceType: 'MEDIA',
      resourceId: id,
      resourceLabel: existing.filename,
      before: { id, filename: existing.filename, url: existing.url, storageKey: existing.storageKey },
      after: null,
      metadata: {
        entityType: existing.entityType,
        entityId: existing.entityId,
        filename: existing.filename,
        storageDeleted,
        removedLinks,
      },
      success: true,
    }
  );

  return withCorrelationHeaders(
    NextResponse.json({
      success: true,
      message: 'Media asset deleted successfully.',
      storageDeleted,
      removedLinks,
    }),
    reqContext.requestId
  );
}

