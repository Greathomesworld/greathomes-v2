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
 * POST /api/admin/portfolios/[id]/versions/[versionId]/generate
 *
 * Renders the explicitly requested PDF format (`desktop` / `mobile`) for a specific
 * persisted frozen portfolio version (`GENERATING` -> `READY`), or returns an
 * idempotent `200 OK` if the version is already `READY` in the matching format and
 * verified in private R2 storage.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const { requestId } = extractRequestContext(req);
  const gate = await requirePortfolioStaff(req, 'portfolio.publish');
  if (!gate.ok) {
    return withCorrelationHeaders(gate.response, requestId);
  }

  try {
    const { id, versionId } = await params;
    const body = await readJsonObjectBody(req);
    const result = await portfolioPdfGenerationService.generatePdfForExistingVersion(
      id,
      versionId,
      body,
      gate.actor,
      req
    );
    return withCorrelationHeaders(
      NextResponse.json(
        { data: result },
        {
          status: result.idempotent ? 200 : 201,
          headers: {
            'Cache-Control': 'private, no-cache, no-store, max-age=0',
          },
        }
      ),
      requestId
    );
  } catch (error) {
    return withCorrelationHeaders(
      handlePortfolioApiError(error, 'Failed to generate PDF for portfolio version'),
      requestId
    );
  }
}
