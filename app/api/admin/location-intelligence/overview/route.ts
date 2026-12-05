import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability, hasCapability } from '@/src/domain/auth/capabilities';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { isTestIsolationActive } from '@/src/lib/testIsolationContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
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
    const canViewPreciseCoordinates = hasCapability(
      auth.role,
      'customer_intelligence.location_precise'
    );

    const overview = await locationIntelligenceService.getAdminOverview({
      staffId: auth.staff?.id || 'staff',
      role: auth.role,
      canViewPreciseCoordinates,
    });

    const auditPromise = auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
      action: 'LOCATION_INTELLIGENCE_OVERVIEW_VIEWED',
      resourceType: 'LOCATION_INTELLIGENCE',
      resourceId: 'overview',
      resourceLabel: 'Viewed Location Intelligence Dashboard overview',
      metadata: {
        canViewPreciseCoordinates,
        uniqueGeoVisitors: overview.kpis.uniqueGeoVisitors,
      },
    });
    if (isTestIsolationActive(req)) {
      try {
        await auditPromise;
      } catch {
        // Non-fatal if audit table unavailable
      }
    } else {
      void auditPromise.catch(() => {
        // Non-fatal if audit table unavailable
      });
    }

    const response = NextResponse.json({
      success: true,
      data: overview,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Admin:LocationIntelligence:Overview] Internal error:', error?.message || error);
    const response = NextResponse.json(
      { success: false, error: 'Failed to load Location Intelligence overview.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
