import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { verifyInternalStaff } from '@/src/domain/auth/authorizationBoundary';
import { amenityRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { auditService } from '@/src/domain/audit/auditService';
import {
  MAX_BULK_IMPORT_ROWS,
  parseAmenitiesCsv,
} from '@/src/domain/amenities/amenityTaxonomy';
import {
  BulkImportInputRow,
  evaluateBulkImportRows,
  isRoleAllowedForAmenityBulkImport,
} from '@/src/domain/amenities/amenityBulkImport';

export const dynamic = 'force-dynamic';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };
const CLEANED_MASTER_CSV_FILENAME = 'Great_Homes_200_Amenities_Cleaned.csv';
const CLEANED_MASTER_CSV_PATH = path.join(
  process.cwd(),
  'data',
  'amenities',
  CLEANED_MASTER_CSV_FILENAME
);

export async function POST(request: NextRequest) {
  const auth = await verifyInternalStaff(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: auth.error || 'Authentication required.' },
      { status: auth.status || auth.statusCode || 401 }
    );
  }

  if (!isRoleAllowedForAmenityBulkImport(auth.role)) {
    return NextResponse.json(
      {
        error: 'FORBIDDEN',
        message: `Role "${auth.role}" is not permitted to perform amenity bulk imports. Only SUPER_ADMIN and ADMIN are authorized.`,
      },
      { status: 403 }
    );
  }

  try {
    await ensureSeedData();
    const body = await request.json();
    const mode = body?.mode;

    if (mode !== 'preview' && mode !== 'commit') {
      return NextResponse.json(
        { error: 'Invalid mode. Must be "preview" or "commit".' },
        { status: 400 }
      );
    }

    const existingRecords = await amenityRepository.findAll();

    // MODE 1: READ-ONLY PREVIEW (zero database writes)
    if (mode === 'preview') {
      let inputRows: BulkImportInputRow[] = [];
      let resolvedSourceFilename: string | null =
        typeof body.sourceFilename === 'string' && body.sourceFilename.trim()
          ? body.sourceFilename.trim()
          : null;

      if (body.useCleanedMasterCsv === true) {
        let cleanedCsvText: string;
        try {
          cleanedCsvText = await fs.readFile(CLEANED_MASTER_CSV_PATH, 'utf8');
        } catch {
          return NextResponse.json(
            {
              error: `Verified cleaned CSV file (${CLEANED_MASTER_CSV_FILENAME}) could not be read from workspace storage.`,
            },
            { status: 404, headers: NO_STORE_HEADERS }
          );
        }
        const parsed = parseAmenitiesCsv(cleanedCsvText);
        if (parsed.fatalError) {
          return NextResponse.json(
            { error: parsed.fatalError },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        inputRows = parsed.rows;
        resolvedSourceFilename = CLEANED_MASTER_CSV_FILENAME;
      } else if (typeof body.csvText === 'string' && body.csvText.trim().length > 0) {
        const parsed = parseAmenitiesCsv(body.csvText);
        if (parsed.fatalError) {
          return NextResponse.json(
            { error: parsed.fatalError },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        inputRows = parsed.rows;
      } else if (Array.isArray(body.rows)) {
        if (body.rows.length === 0) {
          return NextResponse.json(
            { error: 'No amenity rows supplied for preview.' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        if (body.rows.length > MAX_BULK_IMPORT_ROWS) {
          return NextResponse.json(
            { error: `Maximum ${MAX_BULK_IMPORT_ROWS} rows permitted per batch.` },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        inputRows = body.rows as BulkImportInputRow[];
      } else {
        return NextResponse.json(
          {
            error:
              'Provide either non-empty "csvText", a "rows" array, or "useCleanedMasterCsv: true" for preview.',
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const evaluation = evaluateBulkImportRows(inputRows, existingRecords);

      return NextResponse.json(
        {
          mode: 'preview',
          readOnly: true,
          sourceFilename: resolvedSourceFilename,
          existingMasterCount: existingRecords.length,
          summary: evaluation.summary,
          rows: evaluation.rows,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // MODE 2: COMMIT (explicit confirmation + server-side re-validation + idempotent transaction)
    if (body?.confirmCommit !== true) {
      return NextResponse.json(
        { error: 'Explicit confirmation (confirmCommit: true) is required before importing amenities.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(body.rows) || body.rows.length === 0) {
      return NextResponse.json(
        { error: 'At least one validated amenity row must be selected for import.' },
        { status: 400 }
      );
    }

    if (body.rows.length > MAX_BULK_IMPORT_ROWS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_BULK_IMPORT_ROWS} rows permitted per bulk import.` },
        { status: 400 }
      );
    }

    const evaluation = evaluateBulkImportRows(body.rows as BulkImportInputRow[], existingRecords);
    const invalidRows = evaluation.rows.filter((r) => r.status === 'VALIDATION_ERROR');
    if (invalidRows.length > 0) {
      return NextResponse.json(
        {
          error: `Import rejected: ${invalidRows.length} selected row(s) failed server-side validation.`,
          invalidRows: invalidRows.map((r) => ({
            rowNumber: r.rowNumber,
            name: r.name,
            slug: r.slug,
            errors: r.errors,
          })),
        },
        { status: 400 }
      );
    }

    const rowsToInsert = evaluation.rows
      .filter((r) => r.status === 'READY_TO_IMPORT' || r.status === 'SEMANTIC_OVERLAP')
      .map((r) => ({
        name: r.name,
        slug: r.slug,
        category: r.category,
        icon: r.icon,
      }));

    const skippedExactSlugs = evaluation.rows
      .filter((r) => r.status === 'EXACT_DUPLICATE')
      .map((r) => r.slug);

    const bulkResult =
      rowsToInsert.length > 0
        ? await amenityRepository.createManyIdempotent(rowsToInsert)
        : { created: [], skippedSlugs: [] };

    const allSkippedSlugs = Array.from(
      new Set([...skippedExactSlugs, ...bulkResult.skippedSlugs])
    );

    const categoryBreakdown: Record<string, number> = {};
    for (const item of bulkResult.created) {
      categoryBreakdown[item.category] = (categoryBreakdown[item.category] ?? 0) + 1;
    }

    await auditService
      .record(
        request,
        { id: auth.staff?.id || null, role: auth.role || null },
        {
          action: 'AMENITY_BULK_IMPORTED',
          resourceType: 'amenity',
          resourceLabel: `Bulk Import (${bulkResult.created.length} inserted, ${allSkippedSlugs.length} skipped)`,
          metadata: {
            requestedCount: body.rows.length,
            insertedCount: bulkResult.created.length,
            skippedCount: allSkippedSlugs.length,
            skippedSlugs: allSkippedSlugs,
            categoryBreakdown,
            sourceFilename: typeof body.sourceFilename === 'string' ? body.sourceFilename : null,
          },
        }
      )
      .catch((auditErr) => {
        console.error('[AmenityBulkImport] Audit logging failed:', auditErr);
      });

    return NextResponse.json(
      {
        mode: 'commit',
        insertedCount: bulkResult.created.length,
        skippedCount: allSkippedSlugs.length,
        inserted: bulkResult.created,
        skippedSlugs: allSkippedSlugs,
        categoryBreakdown,
        message: `Imported ${bulkResult.created.length} master amenity record(s); skipped ${allSkippedSlugs.length} duplicate(s).`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to process amenity bulk import.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
