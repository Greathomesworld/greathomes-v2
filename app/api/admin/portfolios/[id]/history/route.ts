import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { id } = await params;
    const history = await portfolioService.getPortfolioHistory(id, gate.actor);
    return NextResponse.json({ data: history });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio history');
  }
}
