import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability, hasCapability } from '@/src/domain/auth/capabilities';
import { checkRecordOwnershipAccess } from '@/src/domain/enquiry/crmAccessControl';
import { enquiryService } from '@/src/domain/enquiry/services/enquiryService';
import { ensureSeedData } from '@/src/infrastructure/seed';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyStaffCapability(req, 'enquiry.intent_summary.read');
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: auth.error || 'Forbidden' },
      { status: auth.statusCode || auth.status || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { id } = await params;
    const enquiry = await enquiryService.getEnquiryById(id);

    if (!enquiry) {
      return NextResponse.json({ error: `Enquiry '${id}' not found.` }, { status: 404 });
    }

    const ownership = checkRecordOwnershipAccess(auth, enquiry, 'enquiry');
    if (!ownership.allowed) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    const isTelecaller = auth.role === 'TELECALLER';
    const canViewFullPii = !isTelecaller && hasCapability(auth.role, 'customer_intelligence.pii');

    const response = NextResponse.json({
      success: true,
      data: {
        enquiryId: enquiry.id,
        contextType: enquiry.contextType,
        propertyName: enquiry.projectName || enquiry.listingTitle || null,
        status: enquiry.status,
        scope: isTelecaller ? 'MASKED_TELECALLER_SUMMARY' : 'FULL_INTENT_SUMMARY',
        readOnly: true,
        exactLocationIncluded: false,
        fullTimelineIncluded: false,
        piiIncluded: canViewFullPii,
        engineStatus: 'PENDING_MIGRATION_0016_STAGE_3',
        intentSummary: {
          provisionalTierLabel: null,
          advisoryNextBestAction: null,
          keySignals: [],
          note: 'Buying intent and Next-Best-Action scoring activates in Stage 3 after Migration 0016 approval.',
        },
      },
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: any) {
    console.error('[Admin Enquiry Intent GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { error: 'Failed to load scoped buying intent summary' },
      { status: 500 }
    );
  }
}
