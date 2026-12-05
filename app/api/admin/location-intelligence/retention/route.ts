import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { locationIntelligenceService } from '@/src/domain/locationIntelligence/services/locationIntelligenceService';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RetentionRequestSchema = z.object({
  dryRun: z.boolean().optional().default(true),
});

export async function POST(req: NextRequest) {
  const { requestId } = extractRequestContext(req);

  // Strictly SUPER_ADMIN and ADMIN only (`customer_intelligence.location_precise`)
  const auth = await verifyStaffCapability(req, 'customer_intelligence.location_precise');
  if (!auth.authorized || !auth.role) {
    const response = NextResponse.json(
      { success: false, error: auth.error || 'Forbidden' },
      { status: auth.status || auth.statusCode || 401 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }

  try {
    await ensureSeedData();

    let rawBody: unknown = {};
    try {
      const text = await req.text();
      rawBody = text ? JSON.parse(text) : {};
    } catch {
      const response = NextResponse.json(
        { success: false, error: 'Invalid JSON payload.' },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const parsed = RetentionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const response = NextResponse.json(
        { success: false, error: 'Invalid retention request parameters.' },
        { status: 400 }
      );
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const runResult = await locationIntelligenceService.runRetentionMaintenance({
      staffId: auth.staff?.id || 'admin',
      dryRun: parsed.data.dryRun,
    });

    try {
      await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
        action: parsed.data.dryRun
          ? 'LOCATION_RETENTION_DRY_RUN'
          : 'LOCATION_RETENTION_EXECUTED',
        resourceType: 'LOCATION_INTELLIGENCE',
        resourceId: runResult.id,
        resourceLabel: parsed.data.dryRun
          ? 'Previewed Phase 7 location retention policy cleanup (dry run)'
          : 'Executed Phase 7 location retention policy cleanup',
        metadata: {
          dryRun: runResult.dryRun,
          preciseGpsCleared: runResult.preciseGpsCleared,
          ipLocationsPurged: runResult.ipLocationsPurged,
          consentsPurged: runResult.consentsPurged,
          anonymousTelemetryPurged: runResult.anonymousTelemetryPurged,
        },
      });
    } catch {
      // Non-fatal
    }

    const response = NextResponse.json({
      success: true,
      data: runResult,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[Admin:LocationIntelligence:Retention] Internal error:', error?.message || error);
    const response = NextResponse.json(
      { success: false, error: 'Failed to run location retention maintenance.' },
      { status: 500 }
    );
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  }
}
