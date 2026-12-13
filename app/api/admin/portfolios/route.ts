import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import {
  PORTFOLIO_STATUSES,
  type PortfolioStatus,
} from '@/src/domain/portfolios/entities/portfolioEntities';

export async function GET(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const assignedStaffId = searchParams.get('assignedStaffId') || undefined;
    const clientId = searchParams.get('clientId') || undefined;
    const rawStatus = searchParams.get('status') || undefined;
    const search = searchParams.get('search') || undefined;
    const pageRaw = Number.parseInt(searchParams.get('page') || '1', 10);
    const limitRaw = Number.parseInt(searchParams.get('limit') || '20', 10);

    let status: PortfolioStatus | undefined;
    if (rawStatus) {
      if (!PORTFOLIO_STATUSES.includes(rawStatus as PortfolioStatus)) {
        return NextResponse.json({ error: `Invalid portfolio status filter: '${rawStatus}'` }, { status: 400 });
      }
      status = rawStatus as PortfolioStatus;
    }

    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 20;

    const result = await portfolioService.listPortfolios(
      { assignedStaffId, clientId, status, search, page, limit },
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
    return handlePortfolioApiError(error, 'Failed to list portfolios');
  }
}

export async function POST(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.create');
  if (!gate.ok) return gate.response;

  try {
    const body = await readJsonObjectBody(req);
    const created = await portfolioService.createPortfolio(body, gate.actor, req);
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to create portfolio');
  }
}
