import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { hasAnyCapability, getRequiredMediaCapabilities } from '@/src/domain/auth/capabilities';
import {
  mediaRepository,
  getTestEntityMediaStore,
  saveTestEntityMediaStore,
} from '@/src/domain/media/repositories/mediaRepository';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { revalidateResalePaths, revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import { isTestIsolationActive } from '@/src/lib/testIsolationContext';

interface ReorderItemInput {
  id: string;
  sortOrder: number;
  isFeatured?: boolean;
}

interface ResolvedReorderTarget {
  item: ReorderItemInput;
  entityType: string;
  entityId: string;
  inMediaAssets: boolean;
  sourceKind: 'media_assets' | 'project_media' | 'resale_media' | 'rental_media' | 'test_entity_media';
}

export async function PATCH(req: NextRequest) {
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

  let body: any;
  try {
    body = await req.json();
  } catch {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 }),
      reqContext.requestId
    );
  }

  const rawItems = body?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Expected items array with id and sortOrder.' },
        { status: 400 }
      ),
      reqContext.requestId
    );
  }

  const items: ReorderItemInput[] = [];
  const seenIds = new Set<string>();
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Each reorder item must be an object.' }, { status: 400 }),
        reqContext.requestId
      );
    }
    if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Each reorder item must include a valid string id.' }, { status: 400 }),
        reqContext.requestId
      );
    }
    if (typeof raw.sortOrder !== 'number' || !Number.isInteger(raw.sortOrder)) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Each reorder item sortOrder must be an integer.' }, { status: 400 }),
        reqContext.requestId
      );
    }
    if (raw.isFeatured !== undefined && typeof raw.isFeatured !== 'boolean') {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'isFeatured must be a boolean when provided.' }, { status: 400 }),
        reqContext.requestId
      );
    }
    const cleanId = raw.id.trim();
    if (seenIds.has(cleanId)) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: `Duplicate media id '${cleanId}' in reorder payload.` }, { status: 400 }),
        reqContext.requestId
      );
    }
    seenIds.add(cleanId);
    items.push({
      id: cleanId,
      sortOrder: raw.sortOrder,
      ...(raw.isFeatured !== undefined ? { isFeatured: raw.isFeatured } : {}),
    });
  }

  try {
    const testIsolated = isTestIsolationActive(req);
    const resolvedTargets: ResolvedReorderTarget[] = [];

    const testEntityStore = testIsolated ? getTestEntityMediaStore() : null;
    const { projectMediaRepository } = !testIsolated
      ? await import('@/src/infrastructure/repositories/projectProvider')
      : { projectMediaRepository: null };
    const { resaleListingService } = !testIsolated
      ? await import('@/src/domain/projects/services/resaleService')
      : { resaleListingService: null };
    const { rentalListingService } = !testIsolated
      ? await import('@/src/domain/projects/services/rentalService')
      : { rentalListingService: null };

    // 1. Atomic pre-resolution of EVERY item before any mutation
    for (const item of items) {
      const asset = await mediaRepository.findById(item.id);
      if (asset) {
        resolvedTargets.push({
          item,
          entityType: asset.entityType.toUpperCase(),
          entityId: asset.entityId,
          inMediaAssets: true,
          sourceKind: 'media_assets',
        });
        continue;
      }

      if (testIsolated && testEntityStore) {
        const pm = testEntityStore.projectMedia.find((m) => m.id === item.id || m.mediaId === item.id);
        if (pm) {
          resolvedTargets.push({
            item,
            entityType: 'PROJECT',
            entityId: pm.projectId,
            inMediaAssets: false,
            sourceKind: 'test_entity_media',
          });
          continue;
        }
        const rm = testEntityStore.resaleMedia.find((m) => m.id === item.id || m.mediaId === item.id);
        if (rm) {
          resolvedTargets.push({
            item,
            entityType: 'RESALE',
            entityId: rm.resaleListingId,
            inMediaAssets: false,
            sourceKind: 'test_entity_media',
          });
          continue;
        }
        const rentm = testEntityStore.rentalMedia.find((m) => m.id === item.id || m.mediaId === item.id);
        if (rentm) {
          resolvedTargets.push({
            item,
            entityType: 'RENTAL',
            entityId: rentm.rentalListingId,
            inMediaAssets: false,
            sourceKind: 'test_entity_media',
          });
          continue;
        }
      } else {
        const pm = projectMediaRepository ? await projectMediaRepository.findById(item.id) : null;
        if (pm) {
          resolvedTargets.push({
            item,
            entityType: 'PROJECT',
            entityId: pm.projectId,
            inMediaAssets: false,
            sourceKind: 'project_media',
          });
          continue;
        }
        const rm = resaleListingService ? await resaleListingService.findMediaById(item.id) : null;
        if (rm) {
          resolvedTargets.push({
            item,
            entityType: 'RESALE',
            entityId: rm.resaleListingId,
            inMediaAssets: false,
            sourceKind: 'resale_media',
          });
          continue;
        }
        const rentm = rentalListingService ? await rentalListingService.findMediaById(item.id) : null;
        if (rentm) {
          resolvedTargets.push({
            item,
            entityType: 'RENTAL',
            entityId: rentm.rentalListingId,
            inMediaAssets: false,
            sourceKind: 'rental_media',
          });
          continue;
        }
      }

      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: `Media asset '${item.id}' not found.` },
          { status: 404 }
        ),
        reqContext.requestId
      );
    }

    // 2. Enforce homogeneous batch scope (same entityType and same entityId)
    const batchEntityType = resolvedTargets[0].entityType;
    const batchEntityId = resolvedTargets[0].entityId;

    for (const target of resolvedTargets) {
      if (target.entityType !== batchEntityType) {
        return withCorrelationHeaders(
          NextResponse.json(
            { success: false, error: 'Cannot mix different entity types in a single reorder batch.' },
            { status: 400 }
          ),
          reqContext.requestId
        );
      }
      if (target.entityId !== batchEntityId) {
        return withCorrelationHeaders(
          NextResponse.json(
            { success: false, error: 'All reordered media items must belong to the same entity or listing.' },
            { status: 400 }
          ),
          reqContext.requestId
        );
      }
    }

    // 3. Enforce entity-scoped RBAC BEFORE mutating any store
    if (!hasAnyCapability(auth.role, getRequiredMediaCapabilities(batchEntityType))) {
      return withCorrelationHeaders(
        NextResponse.json(
          {
            success: false,
            error: `Forbidden: role '${auth.role}' lacks media permission for entityType '${batchEntityType}'.`,
          },
          { status: 403 }
        ),
        reqContext.requestId
      );
    }

    // 4. Commit reorder mutations after all checks succeed
    const mediaAssetReorderItems = resolvedTargets
      .filter((t) => t.inMediaAssets)
      .map((t) => ({ id: t.item.id, sortOrder: t.item.sortOrder }));

    if (mediaAssetReorderItems.length > 0) {
      await mediaRepository.reorder(mediaAssetReorderItems);
    }

    if (testIsolated && testEntityStore) {
      let storeModified = false;
      for (const target of resolvedTargets) {
        const list =
          batchEntityType === 'PROJECT'
            ? testEntityStore.projectMedia
            : batchEntityType === 'RESALE'
            ? testEntityStore.resaleMedia
            : batchEntityType === 'RENTAL'
            ? testEntityStore.rentalMedia
            : [];
        for (const row of list) {
          if (row.id === target.item.id || row.mediaId === target.item.id) {
            row.sortOrder = target.item.sortOrder;
            if (target.item.isFeatured !== undefined) {
              row.isFeatured = target.item.isFeatured;
            }
            storeModified = true;
          }
        }
      }
      if (storeModified) {
        saveTestEntityMediaStore(testEntityStore);
      }
    } else if (!testIsolated) {
      const touchedResaleListingIds = new Set<string>();
      const touchedRentalListingIds = new Set<string>();

      for (const target of resolvedTargets) {
        const item = target.item;
        if (batchEntityType === 'PROJECT' && projectMediaRepository) {
          try {
            await projectMediaRepository.update(item.id, { sortOrder: item.sortOrder });
          } catch {
            // ignore if asset ID is only in media_assets
          }
        } else if (batchEntityType === 'RESALE' && resaleListingService) {
          try {
            const updatedResaleMedia = await resaleListingService.updateMedia(item.id, {
              sortOrder: item.sortOrder,
              ...(item.isFeatured !== undefined ? { isFeatured: item.isFeatured } : {}),
            });
            if (updatedResaleMedia?.resaleListingId) {
              touchedResaleListingIds.add(updatedResaleMedia.resaleListingId);
            }
          } catch {
            // ignore if asset ID is only in media_assets
          }
        } else if (batchEntityType === 'RENTAL' && rentalListingService) {
          try {
            const updatedRentalMedia = await rentalListingService.updateMedia(item.id, {
              sortOrder: item.sortOrder,
              ...(item.isFeatured !== undefined ? { isFeatured: item.isFeatured } : {}),
            });
            if (updatedRentalMedia?.rentalListingId) {
              touchedRentalListingIds.add(updatedRentalMedia.rentalListingId);
            }
          } catch {
            // ignore if asset ID is only in media_assets
          }
        }
      }

      if (resaleListingService) {
        for (const resaleId of touchedResaleListingIds) {
          const listing = await resaleListingService.getAdminListingById(resaleId).catch(() => null);
          revalidateResalePaths({
            id: resaleId,
            slug: listing?.slug,
            projectSlug: listing?.project?.slug,
            locationSlug: listing?.location?.slug ?? listing?.project?.location?.slug,
          });
        }
      }

      if (rentalListingService) {
        for (const rentalId of touchedRentalListingIds) {
          const listing = await rentalListingService.getAdminListingById(rentalId).catch(() => null);
          revalidateRentalPaths({
            id: rentalId,
            slug: listing?.slug,
            projectSlug: listing?.project?.slug,
            locationSlug: listing?.location?.slug ?? listing?.project?.location?.slug,
          });
        }
      }
    }

    // Audit log
    await auditService.record(
      req,
      auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null,
      {
        action: 'UPDATE',
        resourceType: 'MEDIA',
        resourceId: items[0]?.id || 'batch',
        resourceLabel: `Reorder ${items.length} items`,
        before: null,
        after: { items },
        metadata: {
          count: items.length,
          entityType: batchEntityType,
          entityId: batchEntityId,
          subAction: 'REORDER',
        },
        success: true,
      }
    );

    return withCorrelationHeaders(
      NextResponse.json({ success: true, message: 'Media reordered successfully.' }),
      reqContext.requestId
    );
  } catch (err: any) {
    return withCorrelationHeaders(
      NextResponse.json({ success: false, error: err.message }, { status: 400 }),
      reqContext.requestId
    );
  }
}

