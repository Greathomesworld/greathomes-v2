import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function GET(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const assignedStaffId = searchParams.get('assignedStaffId') || undefined;
    const metrics = await portfolioService.getMetrics(gate.actor, assignedStaffId);
    return NextResponse.json({ data: metrics });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio metrics');
  }
}
