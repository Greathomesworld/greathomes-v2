import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { id, versionId } = await params;
    const versionDetail = await portfolioService.getVersionDetail(id, versionId, gate.actor);
    return NextResponse.json({ data: versionDetail });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio version detail');
  }
}
