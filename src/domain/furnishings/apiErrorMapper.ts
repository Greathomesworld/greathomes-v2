import { NextResponse } from 'next/server';
import {
  FurnishingConflictError,
  FurnishingNotFoundError,
  FurnishingValidationError,
} from './entities';
import {
  isPersistenceUnavailableError,
  isSchemaMigrationPendingError,
} from '@/src/lib/persistenceGuard';

export const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export function mapFurnishingApiError(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof FurnishingValidationError) {
    return NextResponse.json(
      { error: err.code, message: err.message },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (err instanceof FurnishingNotFoundError) {
    return NextResponse.json(
      { error: err.code, message: err.message },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  if (err instanceof FurnishingConflictError) {
    return NextResponse.json(
      { error: err.code, message: err.message },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }
  if (isSchemaMigrationPendingError(err)) {
    return NextResponse.json(
      {
        error: err.code,
        message: err.message,
        requiredMigration: err.requiredMigration,
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (isPersistenceUnavailableError(err)) {
    return NextResponse.json(
      { error: err.code, message: err.message },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { error: 'INTERNAL_SERVER_ERROR', message: fallbackMessage },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
