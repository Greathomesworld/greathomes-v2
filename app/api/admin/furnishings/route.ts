import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { furnishingService } from '@/src/domain/furnishings/services/furnishingService';
import {
  mapFurnishingApiError,
  NO_STORE_HEADERS,
} from '@/src/domain/furnishings/apiErrorMapper';

/**
 * Admin Furnishings master catalogue list & create endpoint.
 * Strictly separate from Amenities management.
 */
export async function GET(request: NextRequest) {
  const auth = await verifyStaffCapability(request, 'furnishing.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');
    const activeOnlyParam = searchParams.get('activeOnly');
    const activeOnly = activeOnlyParam === 'true' ? true : undefined;

    const items = await furnishingService.listAdminCatalogue({
      activeOnly,
      category,
      search,
    });

    return NextResponse.json(
      { data: items, total: items.length },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to fetch admin furnishings catalogue.');
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyStaffCapability(request, 'furnishing.create');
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
    const created = await furnishingService.createCatalogueItem(
      body as Parameters<typeof furnishingService.createCatalogueItem>[0]
    );
    return NextResponse.json(
      {
        data: created,
        message: `Furnishing item "${created.name}" created successfully.`,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to create furnishing catalogue item.');
  }
}
