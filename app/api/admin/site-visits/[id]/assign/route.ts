import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { resolveVerifiedAssigneeStaff, StaffAssignmentValidationError } from '@/src/domain/enquiry/crmAccessControl';
import { siteVisitService } from '@/src/domain/siteVisit/services/siteVisitService';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verifyStaffCapability(req, 'enquiry.assign');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Forbidden' },
      { status: auth.statusCode || auth.status || 401 }
    );
  }

  try {
    const { id } = await params;
    const body = await req.json();

    if (!body?.staffId || typeof body.staffId !== 'string' || !body.staffId.trim()) {
      return NextResponse.json({ error: 'Valid staffId is required' }, { status: 400 });
    }

    const verified = await resolveVerifiedAssigneeStaff(body.staffId);
    if (!verified.assignedTo || !verified.assignedToName) {
      return NextResponse.json({ error: 'Assigned staff member could not be verified' }, { status: 400 });
    }

    const updated = await siteVisitService.assignStaff(
      auth.staff || null,
      req,
      id,
      verified.assignedTo,
      verified.assignedToName
    );

    if (!updated) {
      return NextResponse.json({ error: 'Site visit not found' }, { status: 404 });
    }

    const response = NextResponse.json(updated);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: any) {
    if (error instanceof StaffAssignmentValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message || 'Failed to assign staff' }, { status: 400 });
  }
}
