import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import {
  PORTFOLIO_HISTORY_CATEGORIES,
  type PortfolioHistoryCategory,
} from '@/src/domain/portfolios/dto/portfolioDto';

export async function GET(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const rawCategory = searchParams.get('category') || 'ALL';
    const portfolioId = searchParams.get('portfolioId') || undefined;
    const clientId = searchParams.get('clientId') || undefined;
    const search = searchParams.get('search') || undefined;
    const pageRaw = Number.parseInt(searchParams.get('page') || '1', 10);
    const limitRaw = Number.parseInt(searchParams.get('limit') || '20', 10);

    let category: PortfolioHistoryCategory | 'ALL' = 'ALL';
    if (rawCategory && rawCategory !== 'ALL') {
      if (!PORTFOLIO_HISTORY_CATEGORIES.includes(rawCategory as PortfolioHistoryCategory)) {
        return NextResponse.json(
          { error: `Invalid portfolio history category filter: '${rawCategory}'` },
          { status: 400 }
        );
      }
      category = rawCategory as PortfolioHistoryCategory;
    }

    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 20;

    const result = await portfolioService.getWorkspaceHistory(
      { category, portfolioId, clientId, search, page, limit },
      gate.actor
    );

    return NextResponse.json({
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
    });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio workspace history');
  }
}
