import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { auditService } from '@/src/domain/audit/auditService';
import {
  buildAdminTrendingCsv,
  getAdminTrendingInsights,
} from '@/src/domain/search/trendingSearchService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyStaffCapability(req, 'customer_intelligence.read');
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || auth.statusCode || 401 }
      ),
      requestId
    );
  }

  const { searchParams } = new URL(req.url);
  const format = (searchParams.get('format') || 'json').trim().toLowerCase();
  if (format !== 'json' && format !== 'csv') {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Invalid format parameter. Allowed values: json, csv.' },
        { status: 400 }
      ),
      requestId
    );
  }

  const refresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

  try {
    await ensureSeedData();
    const report = await getAdminTrendingInsights({ bypassCache: refresh });

    // Fail-closed audit persistence (consistent with AUDIT.2)
    await auditService.record(
      req,
      { id: auth.staff?.id, role: auth.role },
      {
        action: 'CUSTOMER_INTELLIGENCE_VIEWED',
        resourceType: 'CUSTOMER_INTELLIGENCE',
        resourceId: format === 'csv' ? 'trending_reports_csv' : 'trending_reports',
        resourceLabel:
          format === 'csv'
            ? 'Exported aggregate Trending Search Insights CSV'
            : 'Viewed aggregate Trending Search Insights report',
        metadata: {
          format,
          eligiblePublic14d: report.summary.eligiblePublic14d,
          eligiblePublic30d: report.summary.eligiblePublic30d,
          suppressedLowVolume30d: report.summary.suppressedLowVolume30d,
        },
      }
    );

    if (format === 'csv') {
      const csvBody = buildAdminTrendingCsv(report);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const csvResponse = new NextResponse(csvBody, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="great-homes-trending-search-insights-${dateStamp}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
      return withCorrelationHeaders(csvResponse, requestId);
    }

    const response = NextResponse.json({
      success: true,
      data: report,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[CustomerIntelligence:Trending] Internal error:', error?.message || error);
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Failed to load trending search insights' },
        { status: 500 }
      ),
      requestId
    );
  }
}
