import { NextRequest, NextResponse } from 'next/server';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { scopeAdminRentalDtoForRole } from '@/src/domain/projects/adminListingPrivacy';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { auditService } from '@/src/domain/audit/auditService';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    await ensureSeedData();
    const { id } = await context.params;

    const auth = await requireAnyCapability(req, ['rental.read', 'MANAGE_RENTAL']);
    if (auth.authorized) {
      const adminListing = await rentalListingService.getAdminListingById(id);
      if (!adminListing) {
        return NextResponse.json({ success: false, error: 'Rental listing not found' }, { status: 404 });
      }
      const scopedListing = scopeAdminRentalDtoForRole(adminListing, auth.role);
      return NextResponse.json({ success: true, data: scopedListing });
    }

    const publicListing = await rentalListingService.getPublicListingById(id);
    if (!publicListing) {
      return NextResponse.json({ success: false, error: 'Rental listing not found or not published' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: publicListing });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Rental listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    console.error('[Rent Detail GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json({ success: false, error: 'Failed to load rental listing' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['rental.update', 'MANAGE_RENTAL']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    await ensureSeedData();
    const { id } = await context.params;

    const existing = await rentalListingService.getAdminListingById(id);
    const { customLocalityException, ...listingPatch } = body && typeof body === 'object' ? body : {};
    const updated = await rentalListingService.updateListing(id, listingPatch, {
      actor: auth.staff ? { id: auth.staff.id, role: auth.staff.role } : undefined,
      customLocalityException,
    });
    revalidateRentalPaths({
      id: updated.id,
      slug: updated.slug,
      projectSlug: updated.project?.slug,
      previousProjectSlug: existing?.project?.slug,
      locationSlug: updated.location?.slug ?? updated.project?.location?.slug,
      previousLocationSlug: existing?.location?.slug ?? existing?.project?.location?.slug,
    });
    await auditService.record(req, auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null, {
      action: 'UPDATE_RENTAL_LISTING',
      resourceType: 'RENTAL_LISTING',
      resourceId: updated.id,
      success: true,
      metadata: { updatedFields: Object.keys(listingPatch || {}) },
    });
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Rental listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    if (error?.name === 'NotFoundError') {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    if (error?.name === 'ValidationError') {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error('[Rent Detail PATCH] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json({ success: false, error: 'Failed to update rental listing' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await requireAnyCapability(req, ['rental.archive', 'MANAGE_RENTAL']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await context.params;
    const existing = await rentalListingService.getAdminListingById(id);
    const deleted = await rentalListingService.deleteListing(id);
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Rental listing not found' }, { status: 404 });
    }
    revalidateRentalPaths({
      id,
      slug: existing?.slug,
      projectSlug: existing?.project?.slug,
      locationSlug: existing?.location?.slug ?? existing?.project?.location?.slug,
    });
    await auditService.record(req, auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null, {
      action: 'DELETE_RENTAL_LISTING',
      resourceType: 'RENTAL_LISTING',
      resourceId: id,
      success: true,
    });
    return NextResponse.json({ success: true, message: 'Rental listing deleted successfully' });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Rental listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    console.error('[Rent Detail DELETE] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json({ success: false, error: 'Failed to delete rental listing' }, { status: 500 });
  }
}
