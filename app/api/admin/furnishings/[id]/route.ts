import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { furnishingService } from '@/src/domain/furnishings/services/furnishingService';
import {
  mapFurnishingApiError,
  NO_STORE_HEADERS,
} from '@/src/domain/furnishings/apiErrorMapper';

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'furnishing.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const item = await furnishingService.getAdminCatalogueItemById(id);
    if (!item) {
      return NextResponse.json(
        { error: 'FURNISHING_NOT_FOUND', message: 'Furnishing catalogue item not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ data: item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to fetch furnishing catalogue item.');
  }
}

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'furnishing.update');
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
    const updated = await furnishingService.updateCatalogueItem(
      id,
      body as Parameters<typeof furnishingService.updateCatalogueItem>[1]
    );
    return NextResponse.json(
      {
        data: updated,
        message: `Furnishing item "${updated.name}" updated successfully.`,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to update furnishing catalogue item.');
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'furnishing.delete');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { id } = await props.params;
    const result = await furnishingService.deleteCatalogueItem(id);
    return NextResponse.json(
      {
        success: result.deleted,
        message: `Furnishing item "${result.name}" deleted successfully.`,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to delete furnishing catalogue item.');
  }
}
