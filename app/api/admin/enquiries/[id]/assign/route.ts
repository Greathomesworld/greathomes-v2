import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { hasCapability } from '@/src/domain/auth/capabilities';
import { resolveVerifiedAssigneeStaff, StaffAssignmentValidationError } from '@/src/domain/enquiry/crmAccessControl';
import { enquiryService, EnquiryNotFoundError, EnquiryValidationError } from '@/src/domain/enquiry/services/enquiryService';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { auditService } from '@/src/domain/audit/auditService';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyInternalStaff(req);
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  if (!hasCapability(auth.role, 'enquiry.assign') && !hasCapability(auth.role, 'MANAGE_ENQUIRIES')) {
    return NextResponse.json(
      { error: `Forbidden: role '${auth.role}' does not have capability 'enquiry.assign'` },
      { status: 403 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await params;
    const body = await req.json();

    const verified = await resolveVerifiedAssigneeStaff(body?.assignedTo ?? null);
    const updated = await enquiryService.updateEnquiry(id, {
      assignedTo: verified.assignedTo,
      assignedToName: verified.assignedToName,
    });

    await auditService.record(req, auth.staff ? { id: auth.staff.id, role: auth.role } : null, {
      action: 'ASSIGN_ENQUIRY',
      resourceType: 'ENQUIRY',
      resourceId: id,
      success: true,
      metadata: {
        assignedTo: verified.assignedTo,
        assignedToName: verified.assignedToName,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (error instanceof StaffAssignmentValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof EnquiryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof EnquiryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return NextResponse.json({ error: error.message || 'Failed to update assignment' }, { status: 500 });
  }
}
