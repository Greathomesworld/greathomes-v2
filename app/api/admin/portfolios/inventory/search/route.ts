import { NextRequest, NextResponse } from 'next/server';
import {
  handlePortfolioApiError,
  requirePortfolioStaff,
} from '@/src/domain/portfolios/services/portfolioApiHelper';
import { portfolioInventorySearchService } from '@/src/domain/portfolios/services/portfolioInventorySearchService';
import { PortfolioValidationError } from '@/src/domain/portfolios/entities/portfolioEntities';

function parseOptionalNumber(raw: string | null, fieldName: string): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new PortfolioValidationError(`${fieldName} must be a valid finite number.`);
  }
  return num;
}

function parseOptionalPositiveInt(raw: string | null, fieldName: string): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) {
    throw new PortfolioValidationError(`${fieldName} must be a positive integer.`);
  }
  return num;
}

export async function GET(req: NextRequest) {
  const gate = await requirePortfolioStaff(req, 'portfolio.read');
  if (!gate.ok) return gate.response;

  try {
    const sp = req.nextUrl.searchParams;
    const rawParams = {
      portfolioId: sp.get('portfolioId')?.trim() || undefined,
      category: sp.get('category')?.trim() || undefined,
      q: sp.get('q')?.trim() || undefined,
      location: sp.get('location')?.trim() || undefined,
      propertyType: sp.get('propertyType')?.trim() || undefined,
      bhk: parseOptionalNumber(sp.get('bhk'), 'bhk'),
      priceMode: sp.get('priceMode')?.trim() || undefined,
      minPrice: parseOptionalNumber(sp.get('minPrice'), 'minPrice'),
      maxPrice: parseOptionalNumber(sp.get('maxPrice'), 'maxPrice'),
      projectStatus: sp.get('projectStatus')?.trim() || undefined,
      furnishing: sp.get('furnishing')?.trim() || undefined,
      brochureOnly: sp.get('brochureOnly') === 'true',
      page: parseOptionalPositiveInt(sp.get('page'), 'page'),
      limit: parseOptionalPositiveInt(sp.get('limit'), 'limit'),
    };

    const result = await portfolioInventorySearchService.searchInventory(rawParams, gate.actor);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handlePortfolioApiError(error, 'Failed to search published portfolio inventory');
  }
}
