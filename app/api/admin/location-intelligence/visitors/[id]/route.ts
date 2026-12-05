import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability, hasCapability } from '@/src/domain/auth/capabilities';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyStaffCapability(req, 'customer_intelligence.read');
  if (!auth.authorized || !auth.role) {
    const response = NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.status || auth.statusCode || 401 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }

  try {
    await ensureSeedData();
    const { id } = await context.params;
    if (!id || id.length > 128) {
      const response = NextResponse.json(
        { success: false, error: 'Invalid visitor identifier.' },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const canViewPreciseCoordinates = hasCapability(
      auth.role,
      'customer_intelligence.location_precise'
    );

    const history = await locationIntelligenceService.getVisitorLocationHistory(id, {
      staffId: auth.staff?.id || 'staff',
      role: auth.role,
      canViewPreciseCoordinates,
    });

    try {
      await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
        action: 'LOCATION_INTELLIGENCE_VISITOR_VIEWED',
        resourceType: 'LOCATION_INTELLIGENCE',
        resourceId: id,
        resourceLabel: `Viewed visitor location history (${id})`,
        metadata: {
          visitorId: id,
          canViewPreciseCoordinates,
          observationsCount: history.observations.length,
        },
      });
    } catch {
      // Non-fatal
    }

    const response = NextResponse.json({
      success: true,
      data: history,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Admin:LocationIntelligence:VisitorDetail] Internal error:', error?.message || error);
    const response = NextResponse.json(
      { success: false, error: 'Failed to load visitor location history.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
