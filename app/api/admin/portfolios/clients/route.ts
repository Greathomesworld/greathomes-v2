import { NextRequest, NextResponse } from 'next/server';
import { portfolioClientService } from '@/src/domain/portfolios/services/portfolioClientService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import {
  PORTFOLIO_TRANSACTION_INTENTS,
  type PortfolioTransactionIntent,
} from '@/src/domain/portfolios/entities/portfolioEntities';

export async function GET(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const assignedStaffId = searchParams.get('assignedStaffId') || undefined;
    const customerId = searchParams.get('customerId') || undefined;
    const search = searchParams.get('search') || undefined;
    const rawIntent = searchParams.get('intent') || undefined;
    const pageRaw = Number.parseInt(searchParams.get('page') || '1', 10);
    const limitRaw = Number.parseInt(searchParams.get('limit') || '20', 10);

    let intent: PortfolioTransactionIntent | undefined;
    if (rawIntent) {
      if (!PORTFOLIO_TRANSACTION_INTENTS.includes(rawIntent as PortfolioTransactionIntent)) {
        return NextResponse.json({ error: `Invalid transaction intent filter: '${rawIntent}'` }, { status: 400 });
      }
      intent = rawIntent as PortfolioTransactionIntent;
    }

    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 20;

    const result = await portfolioClientService.listClients(
      { assignedStaffId, customerId, search, intent, page, limit },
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
    return handlePortfolioApiError(error, 'Failed to list portfolio clients');
  }
}

export async function POST(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.create');
  if (!gate.ok) return gate.response;

  try {
    const body = await readJsonObjectBody(req);
    const created = await portfolioClientService.createClient(body, gate.actor, req);
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to create portfolio client');
  }
}
