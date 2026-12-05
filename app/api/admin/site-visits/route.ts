import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { resolveScopedCrmAssignedToFilter } from '@/src/domain/enquiry/crmAccessControl';
import { siteVisitService } from '@/src/domain/siteVisit/services/siteVisitService';
import { SiteVisitStatus } from '@/src/domain/siteVisit/entities/siteVisitEntity';

export async function GET(req: NextRequest) {
  const auth = await verifyStaffCapability(req, 'enquiry.manageSiteVisit');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Forbidden' },
      { status: auth.statusCode || auth.status || 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const status = (searchParams.get('status') as SiteVisitStatus) || undefined;
    const projectId = searchParams.get('projectId') || undefined;
    const listingId = searchParams.get('listingId') || undefined;
    const requestedAssignedTo = searchParams.get('assignedTo') || undefined;
    const fromDate = searchParams.get('fromDate') || undefined;
    const toDate = searchParams.get('toDate') || undefined;
    const search = searchParams.get('search') || undefined;
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50', 10)));
    const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10));

    const scope = resolveScopedCrmAssignedToFilter(auth, requestedAssignedTo);
    if (!scope.allowed) {
      return NextResponse.json({ error: scope.error }, { status: scope.status });
    }

    const result = await siteVisitService.listAdminSiteVisits({
      status,
      projectId,
      listingId,
      assignedTo: scope.assignedTo === 'ALL' ? undefined : scope.assignedTo,
      fromDate,
      toDate,
      search,
      limit,
      offset,
    });

    const response = NextResponse.json(result);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: any) {
    console.error('[Admin Site Visits GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json({ error: 'Failed to list admin site visits' }, { status: 500 });
  }
}
