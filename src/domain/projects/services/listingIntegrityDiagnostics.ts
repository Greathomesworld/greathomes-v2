/**
 * Read-Only Listing Integrity Diagnostics (Phase 2D — Correction 4)
 *
 * Strictly READ-ONLY inspection of legacy resale and rental listings where
 * BOTH `project_id` and `location_id` are simultaneously populated.
 *
 * BINDING INVARIANT:
 * This module MUST NEVER modify, clean up, nullify, or overwrite any database
 * record. Any remediation of legacy conflicts is an explicit manual decision
 * outside Phase 2D.
 */

import { and, inArray, isNotNull } from 'drizzle-orm';
import { getDb } from '../../../db/client.ts';
import {
  locations,
  projects,
  propertySubmissions,
  rentalListings,
  resaleListings,
} from '../../../db/schema.ts';

export type DiagnosticListingType = 'RESALE' | 'RENTAL';

export interface LegacyProjectLocationConflictItem {
  listingType: DiagnosticListingType;
  listingId: string;
  slug: string;
  lifecycleStatus: string;
  projectId: string;
  projectName: string | null;
  projectLocationId: string | null;
  projectLocationName: string | null;
  listingLocationId: string;
  listingLocationName: string | null;
  locationMatchesProjectLocation: boolean;
  linkedSubmissionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LegacyProjectLocationConflictsReport {
  generatedAt: string;
  readOnly: true;
  warningCode: 'LEGACY_PROJECT_LOCATION_CONFLICT_REQUIRES_REVIEW';
  summary: {
    totalConflicts: number;
    resaleCount: number;
    rentalCount: number;
    matchingLocationCount: number;
    divergentLocationCount: number;
  };
  conflicts: LegacyProjectLocationConflictItem[];
}

export interface MemoryDiagnosticSnapshot {
  resale?: Array<{
    id: string;
    slug: string;
    lifecycleStatus: string;
    projectId?: string | null;
    locationId?: string | null;
    createdAt?: string | Date;
    updatedAt?: string | Date;
  }>;
  rental?: Array<{
    id: string;
    slug: string;
    lifecycleStatus: string;
    projectId?: string | null;
    locationId?: string | null;
    createdAt?: string | Date;
    updatedAt?: string | Date;
  }>;
  projects?: Array<{
    id: string;
    name: string;
    locationId?: string | null;
  }>;
  locations?: Array<{
    id: string;
    name: string;
  }>;
  submissions?: Array<{
    id: string;
    resaleListingId?: string | null;
    rentalListingId?: string | null;
  }>;
}

function toIsoStringSafe(value: string | Date | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function buildConflictReportFromRows(params: {
  resaleRows: Array<{
    id: string;
    slug: string;
    lifecycleStatus: string;
    projectId: string | null;
    locationId: string | null;
    createdAt: string | Date;
    updatedAt: string | Date;
  }>;
  rentalRows: Array<{
    id: string;
    slug: string;
    lifecycleStatus: string;
    projectId: string | null;
    locationId: string | null;
    createdAt: string | Date;
    updatedAt: string | Date;
  }>;
  projectById: Map<string, { id: string; name: string; locationId: string | null }>;
  locationById: Map<string, { id: string; name: string }>;
  submissionIdByResaleId: Map<string, string>;
  submissionIdByRentalId: Map<string, string>;
}): LegacyProjectLocationConflictsReport {
  const conflicts: LegacyProjectLocationConflictItem[] = [];

  for (const row of params.resaleRows) {
    if (!row.projectId || !row.locationId) continue;
    const project = params.projectById.get(row.projectId);
    const projectLocationId = project?.locationId ?? null;
    const projectLocation = projectLocationId ? params.locationById.get(projectLocationId) : undefined;
    const listingLocation = params.locationById.get(row.locationId);

    conflicts.push({
      listingType: 'RESALE',
      listingId: row.id,
      slug: row.slug,
      lifecycleStatus: row.lifecycleStatus,
      projectId: row.projectId,
      projectName: project?.name ?? null,
      projectLocationId,
      projectLocationName: projectLocation?.name ?? null,
      listingLocationId: row.locationId,
      listingLocationName: listingLocation?.name ?? null,
      locationMatchesProjectLocation: Boolean(
        projectLocationId && projectLocationId === row.locationId
      ),
      linkedSubmissionId: params.submissionIdByResaleId.get(row.id) ?? null,
      createdAt: toIsoStringSafe(row.createdAt),
      updatedAt: toIsoStringSafe(row.updatedAt),
    });
  }

  for (const row of params.rentalRows) {
    if (!row.projectId || !row.locationId) continue;
    const project = params.projectById.get(row.projectId);
    const projectLocationId = project?.locationId ?? null;
    const projectLocation = projectLocationId ? params.locationById.get(projectLocationId) : undefined;
    const listingLocation = params.locationById.get(row.locationId);

    conflicts.push({
      listingType: 'RENTAL',
      listingId: row.id,
      slug: row.slug,
      lifecycleStatus: row.lifecycleStatus,
      projectId: row.projectId,
      projectName: project?.name ?? null,
      projectLocationId,
      projectLocationName: projectLocation?.name ?? null,
      listingLocationId: row.locationId,
      listingLocationName: listingLocation?.name ?? null,
      locationMatchesProjectLocation: Boolean(
        projectLocationId && projectLocationId === row.locationId
      ),
      linkedSubmissionId: params.submissionIdByRentalId.get(row.id) ?? null,
      createdAt: toIsoStringSafe(row.createdAt),
      updatedAt: toIsoStringSafe(row.updatedAt),
    });
  }

  conflicts.sort((a, b) => {
    if (a.listingType !== b.listingType) return a.listingType.localeCompare(b.listingType);
    return a.listingId.localeCompare(b.listingId);
  });

  const resaleCount = conflicts.filter((c) => c.listingType === 'RESALE').length;
  const rentalCount = conflicts.filter((c) => c.listingType === 'RENTAL').length;
  const matchingLocationCount = conflicts.filter((c) => c.locationMatchesProjectLocation).length;

  return {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    warningCode: 'LEGACY_PROJECT_LOCATION_CONFLICT_REQUIRES_REVIEW',
    summary: {
      totalConflicts: conflicts.length,
      resaleCount,
      rentalCount,
      matchingLocationCount,
      divergentLocationCount: conflicts.length - matchingLocationCount,
    },
    conflicts,
  };
}

/**
 * Lists all resale and rental listings where BOTH `project_id` and `location_id`
 * are non-null, together with project/location metadata and linked submission IDs.
 *
 * Strictly read-only. Accepts an optional `memorySnapshot` for isolated testing.
 */
export async function listLegacyProjectLocationConflicts(options?: {
  db?: ReturnType<typeof getDb>;
  memorySnapshot?: MemoryDiagnosticSnapshot;
}): Promise<LegacyProjectLocationConflictsReport> {
  if (options?.memorySnapshot) {
    const snap = options.memorySnapshot;
    const resaleRows = (snap.resale || [])
      .filter((r) => Boolean(r.projectId) && Boolean(r.locationId))
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        lifecycleStatus: r.lifecycleStatus,
        projectId: r.projectId ?? null,
        locationId: r.locationId ?? null,
        createdAt: r.createdAt ?? new Date(0),
        updatedAt: r.updatedAt ?? new Date(0),
      }));

    const rentalRows = (snap.rental || [])
      .filter((r) => Boolean(r.projectId) && Boolean(r.locationId))
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        lifecycleStatus: r.lifecycleStatus,
        projectId: r.projectId ?? null,
        locationId: r.locationId ?? null,
        createdAt: r.createdAt ?? new Date(0),
        updatedAt: r.updatedAt ?? new Date(0),
      }));

    const projectById = new Map<string, { id: string; name: string; locationId: string | null }>();
    for (const p of snap.projects || []) {
      projectById.set(p.id, { id: p.id, name: p.name, locationId: p.locationId ?? null });
    }

    const locationById = new Map<string, { id: string; name: string }>();
    for (const l of snap.locations || []) {
      locationById.set(l.id, { id: l.id, name: l.name });
    }

    const submissionIdByResaleId = new Map<string, string>();
    const submissionIdByRentalId = new Map<string, string>();
    for (const s of snap.submissions || []) {
      if (s.resaleListingId) submissionIdByResaleId.set(s.resaleListingId, s.id);
      if (s.rentalListingId) submissionIdByRentalId.set(s.rentalListingId, s.id);
    }

    return buildConflictReportFromRows({
      resaleRows,
      rentalRows,
      projectById,
      locationById,
      submissionIdByResaleId,
      submissionIdByRentalId,
    });
  }

  const db = options?.db !== undefined ? options.db : getDb();
  if (!db) {
    return buildConflictReportFromRows({
      resaleRows: [],
      rentalRows: [],
      projectById: new Map(),
      locationById: new Map(),
      submissionIdByResaleId: new Map(),
      submissionIdByRentalId: new Map(),
    });
  }

  const [resaleRows, rentalRows] = await Promise.all([
    db
      .select({
        id: resaleListings.id,
        slug: resaleListings.slug,
        lifecycleStatus: resaleListings.lifecycleStatus,
        projectId: resaleListings.projectId,
        locationId: resaleListings.locationId,
        createdAt: resaleListings.createdAt,
        updatedAt: resaleListings.updatedAt,
      })
      .from(resaleListings)
      .where(and(isNotNull(resaleListings.projectId), isNotNull(resaleListings.locationId))),
    db
      .select({
        id: rentalListings.id,
        slug: rentalListings.slug,
        lifecycleStatus: rentalListings.lifecycleStatus,
        projectId: rentalListings.projectId,
        locationId: rentalListings.locationId,
        createdAt: rentalListings.createdAt,
        updatedAt: rentalListings.updatedAt,
      })
      .from(rentalListings)
      .where(and(isNotNull(rentalListings.projectId), isNotNull(rentalListings.locationId))),
  ]);

  const projectIds = Array.from(
    new Set(
      [...resaleRows, ...rentalRows]
        .map((r) => r.projectId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );
  const locationIdSet = new Set<string>(
    [...resaleRows, ...rentalRows]
      .map((r) => r.locationId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  );

  const projectById = new Map<string, { id: string; name: string; locationId: string | null }>();
  if (projectIds.length > 0) {
    const projectRows = await db
      .select({
        id: projects.id,
        name: projects.name,
        locationId: projects.locationId,
      })
      .from(projects)
      .where(inArray(projects.id, projectIds));

    for (const p of projectRows) {
      projectById.set(p.id, { id: p.id, name: p.name, locationId: p.locationId ?? null });
      if (p.locationId) locationIdSet.add(p.locationId);
    }
  }

  const locationIds = Array.from(locationIdSet);
  const locationById = new Map<string, { id: string; name: string }>();
  if (locationIds.length > 0) {
    const locationRows = await db
      .select({
        id: locations.id,
        name: locations.name,
      })
      .from(locations)
      .where(inArray(locations.id, locationIds));

    for (const l of locationRows) {
      locationById.set(l.id, { id: l.id, name: l.name });
    }
  }

  const submissionIdByResaleId = new Map<string, string>();
  const submissionIdByRentalId = new Map<string, string>();

  const resaleIds = resaleRows.map((r) => r.id);
  const rentalIds = rentalRows.map((r) => r.id);

  if (resaleIds.length > 0) {
    const subRows = await db
      .select({
        id: propertySubmissions.id,
        resaleListingId: propertySubmissions.resaleListingId,
      })
      .from(propertySubmissions)
      .where(inArray(propertySubmissions.resaleListingId, resaleIds));

    for (const s of subRows) {
      if (s.resaleListingId) submissionIdByResaleId.set(s.resaleListingId, s.id);
    }
  }

  if (rentalIds.length > 0) {
    const subRows = await db
      .select({
        id: propertySubmissions.id,
        rentalListingId: propertySubmissions.rentalListingId,
      })
      .from(propertySubmissions)
      .where(inArray(propertySubmissions.rentalListingId, rentalIds));

    for (const s of subRows) {
      if (s.rentalListingId) submissionIdByRentalId.set(s.rentalListingId, s.id);
    }
  }

  return buildConflictReportFromRows({
    resaleRows,
    rentalRows,
    projectById,
    locationById,
    submissionIdByResaleId,
    submissionIdByRentalId,
  });
}
