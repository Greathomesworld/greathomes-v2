import { NextRequest, NextResponse } from 'next/server';
import { furnishingService } from '@/src/domain/furnishings/services/furnishingService';
import {
  CANONICAL_FURNISHING_CATEGORIES,
  CANONICAL_FURNISHING_CONDITIONS,
  CANONICAL_FURNISHING_UNITS,
  FURNISHING_CATEGORY_LABELS,
  FURNISHING_CONDITION_LABELS,
  FURNISHING_UNIT_LABELS,
} from '@/src/domain/furnishings/furnishingTaxonomy';
import {
  mapFurnishingApiError,
  NO_STORE_HEADERS,
} from '@/src/domain/furnishings/apiErrorMapper';

/**
 * Public read-only Furnishings master catalogue endpoint.
 * Returns only active furnishing items and canonical taxonomy metadata.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');

    const items = await furnishingService.listPublicCatalogue({
      category,
      search,
    });

    return NextResponse.json(
      {
        data: items,
        total: items.length,
        taxonomy: {
          categories: CANONICAL_FURNISHING_CATEGORIES.map((code) => ({
            code,
            label: FURNISHING_CATEGORY_LABELS[code],
          })),
          units: CANONICAL_FURNISHING_UNITS.map((code) => ({
            code,
            ...FURNISHING_UNIT_LABELS[code],
          })),
          conditions: CANONICAL_FURNISHING_CONDITIONS.map((code) => ({
            code,
            label: FURNISHING_CONDITION_LABELS[code],
          })),
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return mapFurnishingApiError(err, 'Failed to load furnishings catalogue.');
  }
}
