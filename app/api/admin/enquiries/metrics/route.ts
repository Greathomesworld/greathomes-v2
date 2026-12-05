import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { hasCapability } from '@/src/domain/auth/capabilities';
import { resolveScopedCrmAssignedToFilter } from '@/src/domain/enquiry/crmAccessControl';
import { enquiryService } from '@/src/domain/enquiry/services/enquiryService';
import { ensureSeedData } from '@/src/infrastructure/seed';

export async function GET(req: NextRequest) {
  const auth = await verifyInternalStaff(req);
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  if (!hasCapability(auth.role, 'VIEW_ENQUIRIES') && !hasCapability(auth.role, 'enquiry.read')) {
    return NextResponse.json(
      { error: `Forbidden: role '${auth.role}' does not have capability 'VIEW_ENQUIRIES'` },
      { status: 403 }
    );
  }

  try {
    await ensureSeedData();
    const { searchParams } = new URL(req.url);
    const requestedAssignedTo = searchParams.get('assignedTo') || undefined;
    const scope = resolveScopedCrmAssignedToFilter(auth, requestedAssignedTo);
    if (!scope.allowed) {
      return NextResponse.json({ error: scope.error }, { status: scope.status });
    }

    const metricsFilter =
      scope.isScoped && scope.assignedTo
        ? { assignedTo: scope.assignedTo }
        : scope.assignedTo && scope.assignedTo !== 'ALL' && scope.assignedTo !== 'UNASSIGNED' && scope.assignedTo !== 'ASSIGNED'
          ? { assignedTo: scope.assignedTo }
          : undefined;

    const metrics = await enquiryService.getMetrics(metricsFilter);
    return NextResponse.json({
      data: metrics,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to get enquiry metrics' },
      { status: 500 }
    );
  }
}
