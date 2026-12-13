import { NextRequest, NextResponse } from 'next/server';
import { amenityRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import {
  propertyTypeSchema,
  SubmissionPropertyType,
} from '@/src/domain/propertySubmission/validation';
import {
  getMasterAmenityCategoriesSummary,
  mergeWithAuthoritativeMasterAmenities,
} from '@/src/domain/amenities/masterAmenityCatalogue';

export async function GET(request: NextRequest) {
  try {
    await ensureSeedData();
    const rawPropertyType = request.nextUrl.searchParams.get('propertyType');
    let filterPropertyType: SubmissionPropertyType | null = null;
    if (rawPropertyType) {
      const parsed = propertyTypeSchema.safeParse(rawPropertyType);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: 'Invalid propertyType filter.' },
          { status: 400 }
        );
      }
      filterPropertyType = parsed.data;
    }

    type AmenityRecord = Awaited<ReturnType<typeof amenityRepository.findAll>>[number];
    const dbAmenities = await amenityRepository.findAll().catch((): AmenityRecord[] => []);
    const merged = mergeWithAuthoritativeMasterAmenities(dbAmenities);

    const filtered = filterPropertyType
      ? merged.filter((item) => item.applicablePropertyTypes.includes(filterPropertyType))
      : merged;

    return NextResponse.json({
      success: true,
      total: filtered.length,
      categories: getMasterAmenityCategoriesSummary(filtered),
      data: filtered,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load canonical amenities.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

