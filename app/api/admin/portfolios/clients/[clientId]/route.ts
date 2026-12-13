import { NextRequest, NextResponse } from 'next/server';
import { portfolioClientService } from '@/src/domain/portfolios/services/portfolioClientService';
import {
  handlePortfolioApiError,
  readJsonObjectBody,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ clientId: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const { clientId } = await params;
    const client = await portfolioClientService.getClientById(clientId, gate.actor);
    return NextResponse.json({ data: client });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to fetch portfolio client');
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ clientId: string }> }
) {
  const gate = await requirePortfolioStaff(req, 'portfolio.update');
  if (!gate.ok) return gate.response;

  try {
    const { clientId } = await params;
    const body = await readJsonObjectBody(req);
    const updated = await portfolioClientService.updateClient(clientId, body, gate.actor, req);
    return NextResponse.json({ data: updated });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to update portfolio client');
  }
}
