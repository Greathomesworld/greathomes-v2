import { NextRequest, NextResponse } from 'next/server';
import { amenityRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import {
  CANONICAL_AMENITY_CATEGORIES,
  isApprovedAmenityIconKey,
  isValidAmenityCategory,
} from '@/src/domain/amenities/amenityTaxonomy';

export async function PATCH(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'amenity.update');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const existing = await amenityRepository.findById(id);

    if (!existing) {
      return NextResponse.json({ error: 'Amenity record not found.' }, { status: 404 });
    }

    const body = await request.json();
    const { name, category, icon } = body ?? {};

    const updatePayload: Partial<typeof existing> = {};
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return NextResponse.json(
          { error: 'Amenity name cannot be empty.' },
          { status: 400 }
        );
      }
      updatePayload.name = name.trim();
    }

    if (category !== undefined) {
      const upperCategory = typeof category === 'string' ? category.trim().toUpperCase() : '';
      if (!isValidAmenityCategory(upperCategory)) {
        return NextResponse.json(
          {
            error: `Invalid category "${category}". Allowed: ${CANONICAL_AMENITY_CATEGORIES.join(', ')}`,
          },
          { status: 400 }
        );
      }
      updatePayload.category = upperCategory;
    }

    if (icon !== undefined) {
      const normalizedIcon =
        typeof icon === 'string' && icon.trim() ? icon.trim().toLowerCase() : 'check-circle-2';
      if (!isApprovedAmenityIconKey(normalizedIcon)) {
        return NextResponse.json(
          {
            error: `Invalid icon key "${icon}". Select a verified icon key from the Great Homes icon registry.`,
          },
          { status: 400 }
        );
      }
      updatePayload.icon = normalizedIcon;
    }

    const updated = await amenityRepository.update(id, updatePayload);
    const counts = await amenityRepository.getAssociationCounts(id);

    return NextResponse.json({
      data: {
        ...updated,
        projectAssociationCount: counts.projectCount,
        resaleAssociationCount: counts.resaleCount,
        rentalAssociationCount: counts.rentalCount,
        totalAssociationCount: counts.totalCount,
        associationCount: counts.totalCount,
      },
      message: 'Amenity updated successfully.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update amenity';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(request, 'amenity.delete');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await props.params;
    const existing = await amenityRepository.findById(id);

    if (!existing) {
      return NextResponse.json({ error: 'Amenity record not found.' }, { status: 404 });
    }

    const counts = await amenityRepository.getAssociationCounts(id);
    if (counts.totalCount > 0) {
      const blockers: string[] = [];
      if (counts.projectCount > 0) blockers.push(`${counts.projectCount} project(s)`);
      if (counts.resaleCount > 0) blockers.push(`${counts.resaleCount} resale listing(s)`);
      if (counts.rentalCount > 0) blockers.push(`${counts.rentalCount} rental listing(s)`);

      return NextResponse.json(
        {
          error: `Cannot delete amenity "${existing.name}" because it is linked to ${blockers.join(', ')}. Remove all associations first.`,
          counts,
        },
        { status: 400 }
      );
    }

    const deleted = await amenityRepository.delete(id);
    return NextResponse.json({
      success: deleted,
      message: `Master amenity "${existing.name}" deleted successfully.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete amenity';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
