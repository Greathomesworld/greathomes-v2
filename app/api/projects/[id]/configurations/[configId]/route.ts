import { NextRequest, NextResponse } from 'next/server';
import {
  projectIntelligenceService,
  ValidationError,
  DuplicateConfigurationError,
  NotFoundError,
  UnauthorizedError,
} from '@/src/domain/projects/services/projectIntelligenceService';
import { projectConfigurationRepository } from '@/src/infrastructure/repositories/projectProvider';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { auditService } from '@/src/domain/audit/auditService';
import { revalidateProjectLifecyclePaths } from '@/src/lib/revalidateListingPaths';
import { formatStructuredTypologyDisplay } from '@/src/domain/projects/typology';
import {
  isPersistenceUnavailableError,
  isSchemaMigrationPendingError,
} from '@/src/lib/persistenceGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string; configId: string }> }
) {
  const auth = await verifyStaffCapability(request, 'MANAGE_CONFIGURATIONS');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.status || auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id, configId } = await props.params;
    const body = await request.json();

    // Capture previous bedroomCount before mutation so SEO revalidation invalidates
    // both previous and updated integer BHK routes (e.g. 3 BHK -> 3.5 BHK or 3 BHK -> 4 BHK).
    const existingConfig = await projectConfigurationRepository.findById(configId).catch(() => null);
    const previousBedroomCount =
      existingConfig && existingConfig.projectId === id ? existingConfig.bedroomCount ?? null : null;

    const updated = await projectIntelligenceService.updateConfiguration(
      configId,
      body,
      true,
      id,
      auth.staff?.id ?? null
    );

    await auditService.record(
      request,
      auth.staff ? { id: auth.staff.id, role: auth.role || auth.staff.role } : { role: auth.role || 'ADMIN' },
      {
        action: 'UPDATE',
        resourceType: 'PROJECT_CONFIGURATION',
        resourceId: configId,
        resourceLabel:
          updated.name ||
          formatStructuredTypologyDisplay({
            bedroomCount: updated.bedroomCount,
            typology: updated.typology,
          }) ||
          configId,
        after: {
          name: updated.name,
          bedroomCount: updated.bedroomCount,
          typology: updated.typology,
          availability: updated.availability,
          priceOnRequest: updated.priceOnRequest,
        },
        metadata: { projectId: id },
      }
    );

    const affectedBedroomCounts = Array.from(
      new Set(
        [previousBedroomCount, updated.bedroomCount].filter(
          (n): n is number => typeof n === 'number' && Number.isFinite(n)
        )
      )
    );

    await revalidateProjectLifecyclePaths({
      projectId: id,
      bedroomCounts: affectedBedroomCounts.length > 0 ? affectedBedroomCounts : undefined,
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    if (error instanceof UnauthorizedError || error?.name === 'UnauthorizedError') {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof DuplicateConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (isSchemaMigrationPendingError(error)) {
      return NextResponse.json(
        { error: error.message, code: 'SCHEMA_MIGRATION_PENDING', requiredMigration: error.requiredMigration },
        { status: 503 }
      );
    }
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { error: error.message, code: 'PERSISTENCE_UNAVAILABLE' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string; configId: string }> }
) {
  const auth = await verifyStaffCapability(request, 'MANAGE_CONFIGURATIONS');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.status || auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id, configId } = await props.params;

    const existingConfig = await projectConfigurationRepository.findById(configId).catch(() => null);
    const previousBedroomCount =
      existingConfig && existingConfig.projectId === id ? existingConfig.bedroomCount ?? null : null;

    const success = await projectIntelligenceService.deleteConfiguration(configId, true, id);

    if (success) {
      await auditService.record(
        request,
        auth.staff ? { id: auth.staff.id, role: auth.role || auth.staff.role } : { role: auth.role || 'ADMIN' },
        {
          action: 'DELETE',
          resourceType: 'PROJECT_CONFIGURATION',
          resourceId: configId,
          metadata: { projectId: id },
        }
      );
      await revalidateProjectLifecyclePaths({
        projectId: id,
        bedroomCounts: previousBedroomCount != null ? [previousBedroomCount] : undefined,
      });
    }

    return NextResponse.json({ success });
  } catch (error: any) {
    if (error instanceof UnauthorizedError || error?.name === 'UnauthorizedError') {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { error: error.message, code: 'PERSISTENCE_UNAVAILABLE' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}


