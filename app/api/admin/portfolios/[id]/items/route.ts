import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { id } = await params;
    const body = await readJsonObjectBody(req);
    const created = await portfolioService.addItemToPortfolio(id, body, gate.actor, req);
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to add property to portfolio');
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { id } = await params;
    const body = await readJsonObjectBody(req);
    const reordered = await portfolioService.reorderPortfolioItems(id, body, gate.actor, req);
    return NextResponse.json({ data: reordered });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to reorder portfolio properties');
  }
}
