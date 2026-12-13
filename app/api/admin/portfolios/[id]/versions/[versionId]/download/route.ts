import { NextRequest, NextResponse } from 'next/server';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import { portfolioPdfGenerationService } from '@/src/domain/portfolios/services/portfolioPdfGenerationService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/admin/portfolios/[id]/versions/[versionId]/download
 *
 * Authenticates staff, enforces portfolio ownership/role authorization, verifies
 * the version is READY, retrieves and integrity-verifies the PDF exclusively from
 * private R2 storage (`greathomes-private`), and streams the PDF directly to the
 * authorized caller without ever exposing public or signed storage URLs.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const { requestId } = extractRequestContext(req);
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) {
    return withCorrelationHeaders(gate.response, requestId);
  }

  try {
    const { id, versionId } = await params;
    const { searchParams } = new URL(req.url);
    const format = searchParams.get('format');

    const download = await portfolioPdfGenerationService.openAuthorizedPdfDownload(
      id,
      versionId,
      { format },
      gate.actor,
      req
    );

    const headers: Record<string, string> = {
      'Content-Type': download.contentType,
      'Content-Length': String(download.contentLength),
      'Content-Disposition': download.contentDisposition,
      'Cache-Control': download.cacheControl,
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Portfolio-Version': String(download.versionNumber),
    };
    if (download.format) {
      headers['X-Portfolio-Pdf-Format'] = download.format;
    }

    const response = new NextResponse(download.stream, {
      status: 200,
      headers,
    });
    return withCorrelationHeaders(response, requestId);
  } catch (error) {
    return withCorrelationHeaders(
      handlePortfolioApiError(error, 'Failed to download portfolio PDF'),
      requestId
    );
  }
}
