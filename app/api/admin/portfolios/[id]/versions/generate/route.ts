import { NextRequest, NextResponse } from 'next/server';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import { portfolioPdfGenerationService } from '@/src/domain/portfolios/services/portfolioPdfGenerationService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * POST /api/admin/portfolios/[id]/versions/generate
 *
 * Freezes a new immutable portfolio version snapshot in `GENERATING` status,
 * renders the explicitly requested PDF format (`desktop` / `mobile`), validates
 * the PDF binary, uploads and verifies it in private R2 storage (`greathomes-private`),
 * and transitions the version to `READY` (atomically superseding prior `READY` versions).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { requestId } = extractRequestContext(req);
  const gate = await requirePortfolioStaff(req, 'portfolio.publish');
  if (!gate.ok) {
    return withCorrelationHeaders(gate.response, requestId);
  }

  try {
    const { id } = await params;
    const body = await readJsonObjectBody(req);
    const result = await portfolioPdfGenerationService.initiateAndGeneratePortfolioPdf(
      id,
      body,
      gate.actor,
      req
    );
    return withCorrelationHeaders(
      NextResponse.json(
        { data: result },
        {
          status: 201,
          headers: {
            'Cache-Control': 'private, no-cache, no-store, max-age=0',
          },
        }
      ),
      requestId
    );
  } catch (error) {
    return withCorrelationHeaders(
      handlePortfolioApiError(error, 'Failed to generate portfolio PDF version'),
      requestId
    );
  }
}
