import { NextRequest, NextResponse } from 'next/server';
import {
  projectIntelligenceService,
  ValidationError,
  NotFoundError,
} from '@/src/domain/projects/services/projectIntelligenceService';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { normalizeAmenityBatchIds } from '@/src/domain/amenities/amenityAssociationBatch';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  try {
    await ensureSeedData();
    const { id } = await props.params;

    const project = await projectIntelligenceService.getProjectById(id, true);
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(project.amenities, { headers: NO_STORE_HEADERS });
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE_HEADERS });
    }
    const message = error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'MANAGE_PROJECTS');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const body = await request.json().catch(() => null);

    // Support batch payloads ({ amenityIds: [...] } or { items: [...] })
    if (body && (Array.isArray(body.amenityIds) || Array.isArray(body.items))) {
      const normalized = normalizeAmenityBatchIds(body);
      if (normalized.error) {
        return NextResponse.json(
          { error: normalized.error },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const defaultFeatured = Boolean(body.isFeatured);
      const itemMap = new Map<string, { isFeatured?: boolean; sortOrder?: number }>();
      if (Array.isArray(body.items)) {
        for (const raw of body.items) {
          if (raw && typeof raw === 'object' && typeof raw.amenityId === 'string') {
            itemMap.set(raw.amenityId.trim(), {
              isFeatured: typeof raw.isFeatured === 'boolean' ? raw.isFeatured : defaultFeatured,
              sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : undefined,
            });
          }
        }
      }

      const batchItems = normalized.amenityIds.map((amenityId) => {
        const meta = itemMap.get(amenityId);
        return {
          amenityId,
          isFeatured: meta?.isFeatured ?? defaultFeatured,
          sortOrder: meta?.sortOrder,
        };
      });

      const batchResult = await projectIntelligenceService.attachAmenitiesBatch(
        id,
        batchItems,
        true
      );

      if (batchResult.failedCount > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Batch rejected: ${batchResult.failedCount} invalid master amenity ID(s).`,
            ...batchResult,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const updatedProject = await projectIntelligenceService.getProjectById(id, true);
      return NextResponse.json(
        {
          success: true,
          ...batchResult,
          amenities: updatedProject?.amenities ?? [],
          message:
            batchResult.skippedCount > 0
              ? `Attached ${batchResult.attachedCount} amenity association(s); skipped ${batchResult.skippedCount} already attached.`
              : `Attached ${batchResult.attachedCount} amenity association(s).`,
        },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    // Legacy single amenity payload ({ amenityId, isFeatured?, sortOrder? })
    if (!body?.amenityId || typeof body.amenityId !== 'string' || !body.amenityId.trim()) {
      return NextResponse.json(
        { error: 'amenityId or amenityIds is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    await projectIntelligenceService.attachAmenity(
      id,
      body.amenityId.trim(),
      Boolean(body.isFeatured),
      typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
        ? Math.max(0, Math.floor(body.sortOrder))
        : 0,
      true
    );
    const updatedProject = await projectIntelligenceService.getProjectById(id, true);
    return NextResponse.json(
      {
        success: true,
        attachedCount: 1,
        skippedCount: 0,
        failedCount: 0,
        amenities: updatedProject?.amenities ?? [],
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const message = error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'MANAGE_PROJECTS');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const body = await request.json().catch(() => null);

    if (!body?.amenityId || typeof body.amenityId !== 'string' || !body.amenityId.trim()) {
      return NextResponse.json(
        { error: 'amenityId is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updateData: { isFeatured?: boolean; sortOrder?: number } = {};
    if (typeof body.isFeatured === 'boolean') {
      updateData.isFeatured = body.isFeatured;
    }
    if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
      updateData.sortOrder = Math.max(0, Math.floor(body.sortOrder));
    }

    if (updateData.isFeatured === undefined && updateData.sortOrder === undefined) {
      return NextResponse.json(
        { error: 'Provide isFeatured and/or sortOrder to update.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updated = await projectIntelligenceService.updateProjectAmenity(
      id,
      body.amenityId.trim(),
      updateData,
      true
    );
    const updatedProject = await projectIntelligenceService.getProjectById(id, true);
    return NextResponse.json(
      {
        success: true,
        updated,
        amenities: updatedProject?.amenities ?? [],
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const message = error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'MANAGE_PROJECTS');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const { searchParams } = request.nextUrl;
    const amenityId = searchParams.get('amenityId');

    if (!amenityId || !amenityId.trim()) {
      return NextResponse.json(
        { error: 'amenityId query parameter is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const success = await projectIntelligenceService.removeAmenity(id, amenityId.trim(), true);
    const updatedProject = await projectIntelligenceService.getProjectById(id, true);
    return NextResponse.json(
      { success, amenities: updatedProject?.amenities ?? [] },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE_HEADERS });
    }
    const message = error instanceof Error ? error.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
