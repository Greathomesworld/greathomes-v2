import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { hasAnyCapability, getRequiredMediaCapabilities } from '@/src/domain/auth/capabilities';
import { mediaRepository } from '@/src/domain/media/repositories/mediaRepository';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { revalidateResalePaths, revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';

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
  const { isTestIsolationActive } = await import('@/src/lib/testIsolationContext');
  const testIsolated = isTestIsolationActive(req);

  let existing = await mediaRepository.findById(id);
  let resolvedProjectMediaId = id;
  let standaloneProjectMedia: any = null;
  let standaloneResaleMedia: any = null;
  let standaloneRentalMedia: any = null;

  if (!existing && !testIsolated) {
    const { projectMediaRepository } = await import('@/src/infrastructure/repositories/projectProvider');
    const pm = await projectMediaRepository.findById(id);
    if (pm) {
      resolvedProjectMediaId = pm.id;
      if (pm.mediaId) {
        existing = await mediaRepository.findById(pm.mediaId);
      }
      if (!existing) {
        standaloneProjectMedia = pm;
      }
    }

    if (!existing && !standaloneProjectMedia) {
      const { resaleListingService } = await import('@/src/domain/projects/services/resaleService');
      const rm = await resaleListingService.findMediaById(id).catch(() => null);
      if (rm) {
        standaloneResaleMedia = rm;
      } else {
        const { rentalListingService } = await import('@/src/domain/projects/services/rentalService');
        const rentm = await rentalListingService.findMediaById(id).catch(() => null);
        if (rentm) {
          standaloneRentalMedia = rentm;
        }
      }
    }
  }

  if (!existing && !standaloneProjectMedia && !standaloneResaleMedia && !standaloneRentalMedia) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Media asset not found.' }, { status: 404 }),
      reqContext.requestId
    );
  }

  const targetEntityType = existing
    ? existing.entityType
    : standaloneProjectMedia
    ? 'PROJECT'
    : standaloneResaleMedia
    ? 'RESALE'
    : 'RENTAL';

  if (!hasAnyCapability(auth.role, getRequiredMediaCapabilities(targetEntityType))) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: `Forbidden: role '${auth.role}' lacks media permission for entityType '${targetEntityType}'.` },
        { status: 403 }
      ),
      reqContext.requestId
    );
  }

  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 }),
        reqContext.requestId
      );
    }

    if (body && typeof body.isFeatured !== 'undefined' && typeof body.isFeatured !== 'boolean') {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'isFeatured must be a boolean.' }, { status: 400 }),
        reqContext.requestId
      );
    }

    const isFeatured = body?.isFeatured !== undefined ? Boolean(body.isFeatured) : true;

    if (existing) {
      if (isFeatured) {
        await mediaRepository.setFeatured(existing.id, existing.entityType, existing.entityId);
      } else {
        await mediaRepository.update(existing.id, { isFeatured: false });
      }

      if (existing.entityType === 'PROJECT' && !testIsolated) {
        const { projectMediaRepository } = await import('@/src/infrastructure/repositories/projectProvider');
        const allProjectMedia = await projectMediaRepository.findByProjectId(existing.entityId);
        for (const m of allProjectMedia) {
          const matchesTarget = m.id === resolvedProjectMediaId || m.id === existing.id || m.mediaId === existing.id;
          const newFeatured = isFeatured ? matchesTarget : false;
          if (m.isFeatured !== newFeatured) {
            await projectMediaRepository.update(m.id, { isFeatured: newFeatured });
          }
        }
      } else if (existing.entityType === 'RESALE' && !testIsolated && existing.entityId && existing.entityId !== 'general') {
        const { resaleListingRepository } = await import('@/src/domain/projects/repositories/resaleRepository');
        const { resaleListingService } = await import('@/src/domain/projects/services/resaleService');
        const allResaleMedia = await resaleListingRepository.findMediaByListingId(existing.entityId);
        for (const m of allResaleMedia) {
          const matchesTarget = m.id === id || m.id === existing.id || (existing.url && m.url === existing.url);
          const newFeatured = isFeatured ? matchesTarget : (matchesTarget ? false : m.isFeatured);
          if (m.isFeatured !== newFeatured) {
            await resaleListingRepository.updateMedia(m.id, { isFeatured: newFeatured });
          }
        }
        const listing = await resaleListingService.getAdminListingById(existing.entityId).catch(() => null);
        if (listing) {
          revalidateResalePaths({
            id: listing.id,
            slug: listing.slug,
            projectSlug: listing.project?.slug,
            locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
          });
        }
      } else if (existing.entityType === 'RENTAL' && !testIsolated && existing.entityId && existing.entityId !== 'general') {
        const { rentalListingRepository } = await import('@/src/domain/projects/repositories/rentalRepository');
        const { rentalListingService } = await import('@/src/domain/projects/services/rentalService');
        const allRentalMedia = await rentalListingRepository.findMediaByListingId(existing.entityId);
        for (const m of allRentalMedia) {
          const matchesTarget = m.id === id || m.id === existing.id || (existing.url && m.url === existing.url);
          const newFeatured = isFeatured ? matchesTarget : (matchesTarget ? false : m.isFeatured);
          if (m.isFeatured !== newFeatured) {
            await rentalListingRepository.updateMedia(m.id, { isFeatured: newFeatured });
          }
        }
        const listing = await rentalListingService.getAdminListingById(existing.entityId).catch(() => null);
        if (listing) {
          revalidateRentalPaths({
            id: listing.id,
            slug: listing.slug,
            projectSlug: listing.project?.slug,
            locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
          });
        }
      }

      const updated = await mediaRepository.findById(existing.id);

      // Audit log
      await auditService.record(
        req,
        auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null,
        {
          action: 'UPDATE',
          resourceType: 'MEDIA',
          resourceId: id,
          resourceLabel: existing.filename,
          before: { isFeatured: existing.isFeatured },
          after: { isFeatured },
          metadata: { entityType: existing.entityType, entityId: existing.entityId, subAction: isFeatured ? 'SET_FEATURED' : 'UNSET_FEATURED' },
          success: true,
        }
      );

      return withCorrelationHeaders(
        NextResponse.json({ success: true, data: updated }),
        reqContext.requestId
      );
    } else if (standaloneProjectMedia) {
      const { projectMediaRepository } = await import('@/src/infrastructure/repositories/projectProvider');
      const allProjectMedia = await projectMediaRepository.findByProjectId(standaloneProjectMedia.projectId);
      for (const m of allProjectMedia) {
        const matchesTarget = m.id === standaloneProjectMedia.id;
        const newFeatured = isFeatured ? matchesTarget : false;
        if (m.isFeatured !== newFeatured) {
          await projectMediaRepository.update(m.id, { isFeatured: newFeatured });
        }
      }

      return withCorrelationHeaders(
        NextResponse.json({ success: true, data: { ...standaloneProjectMedia, isFeatured } }),
        reqContext.requestId
      );
    } else if (standaloneResaleMedia) {
      const { resaleListingService } = await import('@/src/domain/projects/services/resaleService');
      const updated = await resaleListingService.updateMedia(standaloneResaleMedia.id, { isFeatured });
      const listing = await resaleListingService.getAdminListingById(standaloneResaleMedia.resaleListingId).catch(() => null);
      if (listing) {
        revalidateResalePaths({
          id: listing.id,
          slug: listing.slug,
          projectSlug: listing.project?.slug,
          locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
        });
      }
      return withCorrelationHeaders(
        NextResponse.json({ success: true, data: updated || { ...standaloneResaleMedia, isFeatured } }),
        reqContext.requestId
      );
    } else {
      const { rentalListingService } = await import('@/src/domain/projects/services/rentalService');
      const updated = await rentalListingService.updateMedia(standaloneRentalMedia.id, { isFeatured });
      const listing = await rentalListingService.getAdminListingById(standaloneRentalMedia.rentalListingId).catch(() => null);
      if (listing) {
        revalidateRentalPaths({
          id: listing.id,
          slug: listing.slug,
          projectSlug: listing.project?.slug,
          locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
        });
      }
      return withCorrelationHeaders(
        NextResponse.json({ success: true, data: updated || { ...standaloneRentalMedia, isFeatured } }),
        reqContext.requestId
      );
    }
  } catch (err: any) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: err.message }, { status: 400 }),
      reqContext.requestId
    );
  }
}

