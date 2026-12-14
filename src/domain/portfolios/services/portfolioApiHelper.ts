import { NextResponse } from 'next/server';
import { verifyStaffCapability, type StaffCapability } from '../../auth/capabilities';
import type { PortfolioActorContext } from './portfolioAccessControl';
import {
  PortfolioConflictError,
  PortfolioForbiddenError,
  PortfolioInventoryIneligibleError,
  PortfolioLimitExceededError,
  PortfolioNotFoundError,
  PortfolioValidationError,
} from '../entities/portfolioEntities';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { redactPrivateStorageSecrets } from '@/src/domain/media/storage/privateStorageProvider';
import { PortfolioPdfOperationError } from '@/src/domain/portfolios/errors/portfolioPdfErrors';

export type PortfolioActorGateResult =
  | { ok: true; actor: PortfolioActorContext; response?: NextResponse }
  | { ok: false; response: NextResponse; actor?: PortfolioActorContext };

export async function requirePortfolioStaff(
  req: Request,
  capability: StaffCapability
): Promise<PortfolioActorGateResult> {
  const auth = await verifyStaffCapability(req, capability);
  if (!auth.authorized || !auth.role || !auth.staff) {
    const status = auth.status || auth.statusCode || 401;
    return {
      ok: false,
      response: NextResponse.json(
        { error: auth.error || 'Unauthorized', code: status === 403 ? 'FORBIDDEN' : 'UNAUTHENTICATED' },
        { status }
      ),
    };
  }
  return {
    ok: true,
    actor: {
      role: auth.role,
      staff: auth.staff,
    },
  };
}

export async function readJsonObjectBody(req: Request): Promise<unknown> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new PortfolioValidationError('Request body must be valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new PortfolioValidationError('Request body must be a JSON object.');
  }
  return body;
}

export function handlePortfolioApiError(error: unknown, fallbackMessage: string): NextResponse {
  if (error instanceof PortfolioPdfOperationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.statusCode }
    );
  }
  if (error instanceof PortfolioValidationError) {
    return NextResponse.json({ error: error.message, code: 'INVALID_REQUEST' }, { status: 400 });
  }
  if (error instanceof PortfolioForbiddenError) {
    return NextResponse.json({ error: error.message, code: 'FORBIDDEN' }, { status: 403 });
  }
  if (error instanceof PortfolioNotFoundError) {
    return NextResponse.json({ error: error.message, code: 'NOT_FOUND' }, { status: 404 });
  }
  if (error instanceof PortfolioConflictError) {
    return NextResponse.json(
      {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(error.details ? { details: error.details } : {}),
      },
      { status: 409 }
    );
  }
  if (error instanceof PortfolioLimitExceededError || error instanceof PortfolioInventoryIneligibleError) {
    return NextResponse.json({ error: error.message, code: 'UNPROCESSABLE_ENTITY' }, { status: 422 });
  }
  if (isPersistenceUnavailableError(error)) {
    return NextResponse.json({ error: error.message, code: 'SERVICE_UNAVAILABLE' }, { status: 503 });
  }
  const safeDetail = redactPrivateStorageSecrets(
    error instanceof Error ? error.message : 'Unknown error'
  );
  console.error(`[Portfolio API] ${fallbackMessage}:`, safeDetail);
  return NextResponse.json({ error: fallbackMessage, code: 'INTERNAL_ERROR' }, { status: 500 });
}
