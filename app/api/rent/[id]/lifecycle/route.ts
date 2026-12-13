import { NextRequest, NextResponse } from 'next/server';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { verifyStaffCapability, type StaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateRentalPaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const VALID_RENTAL_LIFECYCLE_STATUSES = new Set([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'PAUSED',
  'SOLD_RENTED',
  'ARCHIVED',
]);

export async function PATCH(req: NextRequest, context: RouteContext) {
  const authSession = await verifyInternalStaff(req);
  if (!authSession.authorized) {
    return NextResponse.json(
      { success: false, error: authSession.error || 'Unauthorized' },
      { status: authSession.status || authSession.statusCode || 401 }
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
    const lifecycleStatus = body?.lifecycleStatus;

    if (typeof lifecycleStatus !== 'string' || !VALID_RENTAL_LIFECYCLE_STATUSES.has(lifecycleStatus)) {
      return NextResponse.json({ success: false, error: 'Invalid lifecycleStatus.' }, { status: 400 });
    }

    let requiredCap: StaffCapability = 'rental.update';
    if (lifecycleStatus === 'SUBMITTED') requiredCap = 'rental.submit';
    else if (lifecycleStatus === 'UNDER_REVIEW') requiredCap = 'rental.review';
    else if (lifecycleStatus === 'APPROVED') requiredCap = 'rental.approve';
    else if (lifecycleStatus === 'PUBLISHED') requiredCap = 'rental.publish';
    else if (lifecycleStatus === 'PAUSED') requiredCap = 'rental.pause';
    else if (lifecycleStatus === 'ARCHIVED' || lifecycleStatus === 'SOLD_RENTED') requiredCap = 'rental.archive';

    const auth = await verifyStaffCapability(req, requiredCap);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || 403 }
      );
    }

    const listing = await rentalListingService.transitionLifecycle(id, lifecycleStatus as any, {
      actor: auth.staff ? { id: auth.staff.id, role: auth.staff.role } : undefined,
      legacyCarpetAreaException: body?.legacyCarpetAreaException,
    });
    revalidateRentalPaths({
      id: listing.id,
      slug: listing.slug,
      projectSlug: listing.project?.slug,
      locationSlug: listing.location?.slug ?? listing.project?.location?.slug,
    });
    return NextResponse.json({ success: true, listing, data: listing });
  } catch (err: any) {
    if (isPersistenceUnavailableError(err)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: err.message },
        { status: 503 }
      );
    }
    const status =
      err.name === 'ListingTransitionConflictError'
        ? 409
        : err.name === 'InvalidLifecycleTransitionError' || err.name === 'ValidationError'
          ? 400
          : err.name === 'NotFoundError'
            ? 404
            : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
