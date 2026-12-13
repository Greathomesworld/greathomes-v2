import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { id, itemId } = await params;
    const body = await readJsonObjectBody(req);
    const updated = await portfolioService.updatePortfolioItem(id, itemId, body, gate.actor, req);
    return NextResponse.json({ data: updated });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to update portfolio property');
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { id, itemId } = await params;
    const result = await portfolioService.removePortfolioItem(id, itemId, gate.actor, req);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to remove property from portfolio');
  }
}
