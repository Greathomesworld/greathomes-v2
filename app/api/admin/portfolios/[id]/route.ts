import { NextRequest, NextResponse } from 'next/server';
import { portfolioService } from '@/src/domain/portfolios/services/portfolioService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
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
    const detail = await portfolioService.getPortfolioDetail(id, gate.actor);
    return NextResponse.json({ data: detail });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio');
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { id } = await params;
    const body = await readJsonObjectBody(req);
    const updated = await portfolioService.updatePortfolio(id, body, gate.actor, req);
    return NextResponse.json({ data: updated });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to update portfolio');
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.delete');
  if (!gate.ok) return gate.response;

  try {
    const { id } = await params;
    const result = await portfolioService.deleteDraftPortfolio(id, gate.actor, req);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to delete draft portfolio');
  }
}
