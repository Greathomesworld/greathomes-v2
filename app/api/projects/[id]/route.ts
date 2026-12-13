import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import {
  projectIntelligenceService,
  ValidationError,
  DuplicateSlugError,
  NotFoundError,
} from '@/src/domain/projects/services/projectIntelligenceService';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    await ensureSeedData();
    const { id } = await props.params;

    const auth = await verifyInternalStaff(request);
    const isInternalStaff = auth.authorized;

    const project = await projectIntelligenceService.getProjectById(id, isInternalStaff);
    if (!project) {
      return NextResponse.json(
        { error: `Project with id '${id}' not found` },
        { status: 404 }
      );
    }

    return NextResponse.json(project);
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 503 });
    }
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'project.update');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const body = await request.json();

    const existing = await projectIntelligenceService.getProjectById(id, true);

    // Governance guard: Generic project edit must NEVER silently auto-verify coordinates.
    // Coordinate verification requires explicit evidence, confirmation, and audit logging via
    // PATCH /api/admin/location-intelligence/projects/[id]/pin.
    const sanitizedBody = { ...(body && typeof body === 'object' ? body : {}) };
    if (
      String(sanitizedBody.coordinateVerificationStatus || '').toUpperCase() === 'VERIFIED'
    ) {
      delete sanitizedBody.coordinateVerificationStatus;
      delete sanitizedBody.coordinateVerifiedAt;
      delete sanitizedBody.coordinateVerifiedBy;
    }

    // If coordinates changed through generic edit form without dedicated pin verification,
    // reset verification status to UNVERIFIED so moved pins are never falsely shown as verified.
    const latChanged =
      sanitizedBody.latitude !== undefined &&
      Number(sanitizedBody.latitude) !== Number(existing?.latitude);
    const lngChanged =
      sanitizedBody.longitude !== undefined &&
      Number(sanitizedBody.longitude) !== Number(existing?.longitude);
    if ((latChanged || lngChanged) && sanitizedBody.latitude != null && sanitizedBody.longitude != null) {
      sanitizedBody.coordinateVerificationStatus = 'UNVERIFIED';
      sanitizedBody.coordinateVerifiedAt = null;
      sanitizedBody.coordinateVerifiedBy = null;
    }

    const updated = await projectIntelligenceService.updateProject(id, sanitizedBody, true);

    // Workstream 5: Invalidate route summary + route geometry caches and location intelligence caches
    try {
      const { roadRoutingService } = await import('@/src/domain/places/routing/roadRoutingService');
      const { locationIntelligenceService } = await import(
        '@/src/domain/marketIntelligence/services/locationIntelligenceService'
      );
      const { marketIntelligenceService } = await import(
        '@/src/domain/marketIntelligence/services/marketIntelligenceService'
      );

      await roadRoutingService.invalidateProjectRoutesAsync(id);
      if (updated.slug) roadRoutingService.invalidateProjectRoutes(updated.slug);
      if (existing?.slug && existing.slug !== updated.slug) {
        roadRoutingService.invalidateProjectRoutes(existing.slug);
      }
      locationIntelligenceService.invalidateLocationIntelligenceCache(existing?.location?.slug);
      marketIntelligenceService.invalidatePlacesCache();
    } catch (cacheErr) {
      console.warn('[PATCH /api/projects/[id]] Cache invalidation warning:', cacheErr);
    }

    const { revalidateProjectAndDeveloperPaths } = await import('@/src/lib/revalidateListingPaths');
    await revalidateProjectAndDeveloperPaths({
      projectId: id,
      projectSlug: updated.slug,
      previousProjectSlug: existing?.slug,
      developerId: updated.developerId,
      previousDeveloperId: existing?.developer?.id,
      developerSlug: existing?.developer?.slug,
      locationId: updated.locationId,
      previousLocationId: existing?.location?.id,
      locationSlug: existing?.location?.slug,
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 503 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof DuplicateSlugError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
