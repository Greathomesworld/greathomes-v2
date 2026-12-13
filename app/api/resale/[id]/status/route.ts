import { NextRequest, NextResponse } from 'next/server';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { verifyStaffCapability, type StaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { revalidateResalePaths } from '@/src/lib/revalidateListingPaths';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const VALID_RESALE_LIFECYCLE_STATUSES = new Set([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'PAUSED',
  'SOLD_RENTED',
  'ARCHIVED',
]);

const VALID_VERIFICATION_STATUSES = new Set([
  'UNVERIFIED',
  'PENDING',
  'VERIFIED',
  'REJECTED',
]);

export async function POST(req: NextRequest, context: RouteContext) {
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
    const { action, status, verifiedBy, legacyCarpetAreaException } = body || {};

    if (action === 'transition') {
      if (typeof status !== 'string' || !VALID_RESALE_LIFECYCLE_STATUSES.has(status)) {
        return NextResponse.json({ success: false, error: 'Invalid lifecycle status.' }, { status: 400 });
      }

      let requiredCap: StaffCapability = 'resale.update';
      if (status === 'SUBMITTED') requiredCap = 'resale.submit';
      else if (status === 'UNDER_REVIEW') requiredCap = 'resale.review';
      else if (status === 'APPROVED') requiredCap = 'resale.approve';
      else if (status === 'PUBLISHED') requiredCap = 'resale.publish';
      else if (status === 'PAUSED') requiredCap = 'resale.pause';
      else if (status === 'ARCHIVED' || status === 'SOLD_RENTED') requiredCap = 'resale.archive';

      const authSpecific = await verifyStaffCapability(req, requiredCap);
      if (!authSpecific.authorized) {
        return NextResponse.json(
          { success: false, error: authSpecific.error || 'Unauthorized for this lifecycle transition' },
          { status: authSpecific.status || 403 }
        );
      }

      const result = await resaleListingService.transitionLifecycle(id, status as any, {
        actor: authSpecific.staff
          ? { id: authSpecific.staff.id, role: authSpecific.staff.role }
          : undefined,
        legacyCarpetAreaException,
      });
      revalidateResalePaths({
        id: result.id,
        slug: result.slug,
        projectSlug: result.project?.slug,
        locationSlug: result.location?.slug ?? result.project?.location?.slug,
      });
      return NextResponse.json({ success: true, data: result });
    } else if (action === 'verify') {
      const authVerify = await verifyStaffCapability(req, 'resale.manageVerification');
      if (!authVerify.authorized) {
        return NextResponse.json(
          { success: false, error: authVerify.error || 'Unauthorized to manage verification' },
          { status: authVerify.status || 403 }
        );
      }

      if (typeof status !== 'string' || !VALID_VERIFICATION_STATUSES.has(status)) {
        return NextResponse.json({ success: false, error: 'Invalid verification status.' }, { status: 400 });
      }

      const result = await resaleListingService.setVerificationStatus(
        id,
        status as any,
        (typeof verifiedBy === 'string' && verifiedBy.trim()) ||
          authVerify.staff?.id ||
          authVerify.role ||
          'Internal Staff'
      );
      revalidateResalePaths({
        id: result.id,
        slug: result.slug,
        projectSlug: result.project?.slug,
        locationSlug: result.location?.slug ?? result.project?.location?.slug,
      });
      return NextResponse.json({ success: true, data: result });
    } else {
      return NextResponse.json({ success: false, error: 'Invalid action. Must be "transition" or "verify".' }, { status: 400 });
    }
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: error.message },
        { status: 503 }
      );
    }
    const status =
      error.name === 'ListingTransitionConflictError'
        ? 409
        : error.name === 'NotFoundError'
          ? 404
          : error.name === 'InvalidLifecycleTransitionError' || error.name === 'ValidationError'
            ? 400
            : 500;
    return NextResponse.json({ success: false, error: error.message }, { status });
  }
}
