import { NextRequest, NextResponse } from 'next/server';
import { amenityRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import {
  CANONICAL_AMENITY_CATEGORIES,
  isApprovedAmenityIconKey,
  isValidAmenityCategory,
  normalizeAmenitySlug,
} from '@/src/domain/amenities/amenityTaxonomy';
import { isRoleAllowedForAmenityBulkImport } from '@/src/domain/amenities/amenityBulkImport';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request: NextRequest) {
  try {
    await ensureSeedData();
    const auth = await verifyStaffCapability(request, 'amenity.read');
    if (!auth.authorized) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
        { status: auth.status || 401 }
      );
    }

    const amenities = await amenityRepository.findAll();
    const countsById = await amenityRepository.getAssociationCountsByAmenityIds(
      amenities.map((a) => a.id)
    );

    const enriched = amenities.map((a) => {
      const counts = countsById.get(a.id) ?? {
        projectCount: 0,
        resaleCount: 0,
        rentalCount: 0,
        totalCount: 0,
      };
      return {
        ...a,
        projectAssociationCount: counts.projectCount,
        resaleAssociationCount: counts.resaleCount,
        rentalAssociationCount: counts.rentalCount,
        totalAssociationCount: counts.totalCount,
        associationCount: counts.totalCount,
      };
    });

    const canBulkImport = isRoleAllowedForAmenityBulkImport(auth.role);

    return NextResponse.json(
      {
        data: enriched,
        meta: {
          total: enriched.length,
          actorRole: auth.role || null,
          canBulkImport,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to fetch amenities';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyStaffCapability(request, 'amenity.create');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const body = await request.json();
    const { name, slug: customSlug, category, icon } = body ?? {};

    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { error: 'Amenity name is required and cannot be empty.' },
        { status: 400 }
      );
    }

    const generatedSlug = normalizeAmenitySlug(
      typeof customSlug === 'string' && customSlug.trim() ? customSlug : name
    );

    if (!generatedSlug) {
      return NextResponse.json(
        { error: 'Valid canonical slug is required.' },
        { status: 400 }
      );
    }

    const existing = await amenityRepository.findBySlug(generatedSlug);
    if (existing) {
      return NextResponse.json(
        { error: `An amenity with key/slug "${generatedSlug}" already exists.` },
        { status: 400 }
      );
    }

    const finalCategory = (typeof category === 'string' && category.trim() ? category : 'GENERAL')
      .trim()
      .toUpperCase();
    if (!isValidAmenityCategory(finalCategory)) {
      return NextResponse.json(
        {
          error: `Invalid category "${category}". Allowed categories: ${CANONICAL_AMENITY_CATEGORIES.join(', ')}`,
        },
        { status: 400 }
      );
    }

    const rawIcon = typeof icon === 'string' && icon.trim() ? icon.trim().toLowerCase() : 'check-circle-2';
    if (!isApprovedAmenityIconKey(rawIcon)) {
      return NextResponse.json(
        {
          error: `Invalid icon key "${icon}". Select a verified icon key from the Great Homes icon registry.`,
        },
        { status: 400 }
      );
    }

    const created = await amenityRepository.create({
      name: name.trim(),
      slug: generatedSlug,
      category: finalCategory,
      icon: rawIcon,
    });

    return NextResponse.json(
      {
        data: {
          ...created,
          projectAssociationCount: 0,
          resaleAssociationCount: 0,
          rentalAssociationCount: 0,
          totalAssociationCount: 0,
          associationCount: 0,
        },
        message: 'Master amenity created successfully.',
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create amenity';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
