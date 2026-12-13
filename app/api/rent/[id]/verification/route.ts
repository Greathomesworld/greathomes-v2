import { NextRequest, NextResponse } from 'next/server';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const VALID_VERIFICATION_STATUSES = new Set([
  'UNVERIFIED',
  'PENDING',
  'VERIFIED',
  'REJECTED',
]);

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await verifyStaffCapability(req, 'rental.manageVerification');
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
    const { verificationStatus, verifiedBy } = body || {};

    if (typeof verificationStatus !== 'string' || !VALID_VERIFICATION_STATUSES.has(verificationStatus)) {
      return NextResponse.json({ success: false, error: 'Invalid verificationStatus.' }, { status: 400 });
    }

    const listing = await rentalListingService.updateVerification(
      id,
      verificationStatus as any,
      (typeof verifiedBy === 'string' && verifiedBy.trim()) ||
        auth.staff?.id ||
        auth.role ||
        'Internal Staff'
    );
    const { revalidateRentalPaths } = await import('@/src/lib/revalidateListingPaths');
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
    const status = err.name === 'NotFoundError' ? 404 : err.name === 'ValidationError' ? 400 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
