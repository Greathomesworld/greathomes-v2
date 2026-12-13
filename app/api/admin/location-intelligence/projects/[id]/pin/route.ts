import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { projectRepository } from '@/src/infrastructure/repositories/memory/projectRepositoryMemory';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { auditLogRepository } from '@/src/infrastructure/repositories/postgres/auditLogRepositoryPostgres';
import {
  ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES,
  PinVerificationError,
  canEditProjectPin,
  canVerifyProjectPin,
  executeAdminProjectPinAction,
  isProjectCurrentlyVerified,
} from '@/src/domain/projects/pinVerificationService';
import {
  evaluateProjectCoordinateQuality,
  type ProjectCoordinateProvenanceSource,
} from '@/src/domain/projects/locationGovernance';
import {
  resolveProjectCoordinates,
  type CoordinateVerificationStatus,
} from '@/src/domain/projects/viewModels/projectLocationViewModel';
import {
  isPersistenceUnavailableError,
  isSchemaMigrationPendingError,
} from '@/src/lib/persistenceGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/admin/location-intelligence/projects/[id]/pin
 * Returns the authoritative pin verification state, parent locality reference centroid,
 * RBAC permissions for the current staff actor, and coordinate audit history.
 */
export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'project.read');
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;

    const project = await projectRepository.findById(id);
    if (!project) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: `Project '${id}' not found` },
        { status: 404 }
      );
    }

    const location = project.locationId
      ? await locationRepository.findById(project.locationId)
      : null;

    const resolvedLocation = resolveProjectCoordinates(
      {
        projectLatitude: project.latitude ?? null,
        projectLongitude: project.longitude ?? null,
        coordinateSource: project.coordinateSource ?? null,
        coordinateVerificationStatus: project.coordinateVerificationStatus ?? null,
      },
      location
        ? {
            latitude: location.latitude ?? null,
            longitude: location.longitude ?? null,
          }
        : null
    );

    const assessment = evaluateProjectCoordinateQuality({
      projectLatitude: project.latitude ?? null,
      projectLongitude: project.longitude ?? null,
      address: project.address ?? null,
      coordinateSource:
        (project.coordinateSource as ProjectCoordinateProvenanceSource | null) ?? null,
      coordinateVerificationStatus:
        (project.coordinateVerificationStatus as CoordinateVerificationStatus | null) ?? null,
      location: location
        ? {
            id: location.id,
            name: location.name,
            type: location.type,
            latitude: location.latitude ?? null,
            longitude: location.longitude ?? null,
          }
        : null,
    });

    let auditHistory: Array<{
      id: string;
      action: string;
      actorRole: string;
      actorStaffId: string | null;
      timestamp: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
      metadata: Record<string, unknown> | null;
    }> = [];

    try {
      const historyResult = await auditLogRepository.list({
        resourceType: 'PROJECT_COORDINATES',
        resourceId: project.id,
        page: 1,
        pageSize: 20,
        sort: 'newest',
      });
      auditHistory = historyResult.items.map((item) => ({
        id: item.id,
        action: String(item.action),
        actorRole: String(item.actorRole),
        actorStaffId: item.actorStaffId ?? null,
        timestamp: item.timestamp ? new Date(item.timestamp).toISOString() : new Date().toISOString(),
        before: item.before ?? null,
        after: item.after ?? null,
        metadata: item.metadata ?? null,
      }));
    } catch {
      auditHistory = [];
    }

    return NextResponse.json({
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        locationId: project.locationId,
        latitude: project.latitude ?? null,
        longitude: project.longitude ?? null,
        address: project.address ?? null,
        coordinateSource: project.coordinateSource ?? null,
        coordinateVerificationStatus: project.coordinateVerificationStatus ?? null,
        coordinateVerifiedAt: project.coordinateVerifiedAt
          ? new Date(project.coordinateVerifiedAt).toISOString()
          : null,
        coordinateVerifiedBy: project.coordinateVerifiedBy ?? null,
        coordinateNotes: project.coordinateNotes ?? null,
        coordinateEvidenceUrl: project.coordinateEvidenceUrl ?? null,
        isCurrentlyVerified: isProjectCurrentlyVerified(project),
      },
      locality: location
        ? {
            id: location.id,
            name: location.name,
            slug: location.slug,
            type: location.type,
            latitude: location.latitude ?? null,
            longitude: location.longitude ?? null,
          }
        : null,
      resolvedLocation,
      assessment,
      permissions: {
        role: auth.role,
        canEditPin: canEditProjectPin(auth.role),
        canVerifyPin: canVerifyProjectPin(auth.role),
      },
      allowedVerificationSources: ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES,
      auditHistory,
    });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { error: error.code, message: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: 'INTERNAL_ERROR', message: error?.message || 'Failed to load project pin details' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/location-intelligence/projects/[id]/pin
 * Executes an explicit, audited, RBAC-checked pin action:
 * - SAVE_UNVERIFIED (stores coordinates without marking VERIFIED)
 * - VERIFY_PIN (requires VERIFY role, controlled source, notes, optional http(s) evidence URL,
 *   and explicit overwrite/centroid-proximity confirmation when applicable)
 * - CLEAR_PIN (clears project coordinates back to LOCATION_PENDING)
 *
 * Uses strict persistence: if migration 0017 is not yet applied to the database, fails honestly
 * with HTTP 409 SCHEMA_MIGRATION_PENDING instead of silently stripping provenance fields.
 */
export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'project.update');
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const body = await request.json();

    const result = await executeAdminProjectPinAction(
      id,
      {
        action: body?.action,
        latitude: body?.latitude,
        longitude: body?.longitude,
        coordinateSource: body?.coordinateSource,
        coordinateNotes: body?.coordinateNotes,
        coordinateEvidenceUrl: body?.coordinateEvidenceUrl,
        address: body?.address,
        confirmOverwriteVerified: Boolean(body?.confirmOverwriteVerified),
        confirmCentroidProximity: Boolean(body?.confirmCentroidProximity),
      },
      {
        staffId: auth.staff?.id ?? null,
        role: auth.role,
        displayName: auth.staff?.name ?? auth.staff?.email ?? auth.role,
        requestId: request.headers.get('x-request-id') ?? null,
        ipAddress:
          request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          request.headers.get('x-real-ip') ||
          null,
        userAgent: request.headers.get('user-agent') ?? null,
      },
      {
        projectRepo: projectRepository,
        locationRepo: locationRepository,
        auditRepo: auditLogRepository,
        onCachesInvalidate: async ({ projectId, projectSlug, locationSlug }) => {
          const { roadRoutingService } = await import(
            '@/src/domain/places/routing/roadRoutingService'
          );
          const { locationIntelligenceService } = await import(
            '@/src/domain/marketIntelligence/services/locationIntelligenceService'
          );
          const { marketIntelligenceService } = await import(
            '@/src/domain/marketIntelligence/services/marketIntelligenceService'
          );
          const { revalidateProjectAndDeveloperPaths } = await import(
            '@/src/lib/revalidateListingPaths'
          );

          await roadRoutingService.invalidateProjectRoutesAsync(projectId);
          if (projectSlug) {
            roadRoutingService.invalidateProjectRoutes(projectSlug);
          }
          if (locationSlug) {
            locationIntelligenceService.invalidateLocationIntelligenceCache(locationSlug);
          }
          marketIntelligenceService.invalidatePlacesCache();
          await revalidateProjectAndDeveloperPaths({
            projectId,
            projectSlug,
            locationSlug: locationSlug ?? undefined,
          });
        },
      }
    );

    return NextResponse.json({
      success: true,
      action: result.action,
      project: result.project,
      assessment: result.assessment,
      warnings: result.warnings,
      cacheInvalidated: result.cacheInvalidated,
    });
  } catch (error: any) {
    if (error instanceof PinVerificationError) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
          details: error.details ?? null,
        },
        { status: error.statusCode }
      );
    }
    if (isSchemaMigrationPendingError(error)) {
      return NextResponse.json(
        {
          error: error.code,
          message: error.message,
          requiredMigration: error.requiredMigration,
        },
        { status: 409 }
      );
    }
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { error: error.code, message: error.message },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: 'INTERNAL_ERROR', message: error?.message || 'Failed to update project pin' },
      { status: 500 }
    );
  }
}
