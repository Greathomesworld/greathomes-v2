import { NextRequest, NextResponse } from 'next/server';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { listLegacyProjectLocationConflicts } from '@/src/domain/projects/services/listingIntegrityDiagnostics';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';

/**
 * Strictly READ-ONLY Admin diagnostic endpoint (Phase 2D — Correction 4).
 *
 * Returns resale and rental listings where both `project_id` and `location_id`
 * are simultaneously populated, without mutating any database rows.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAnyCapability(req, [
    'resale.read',
    'rental.read',
    'MANAGE_RESALE',
    'MANAGE_RENTAL',
    'audit.read',
  ]);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  try {
    const report = await listLegacyProjectLocationConflicts();
    return NextResponse.json({
      success: true,
      data: report,
    });
  } catch (error: unknown) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PERSISTENCE_UNAVAILABLE',
          error: 'Listing geography diagnostic service is temporarily unavailable.',
        },
        { status: 503 }
      );
    }
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[Admin Diagnostics — Listing Geography Conflicts] Error:', message);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to retrieve listing geography conflict diagnostic.',
      },
      { status: 500 }
    );
  }
}
