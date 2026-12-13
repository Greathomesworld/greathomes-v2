import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { projectRepository } from '@/src/infrastructure/repositories/projectProvider';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import {
  evaluateProjectCoordinateQuality,
  ProjectCoordinateProvenanceSource,
} from '@/src/domain/projects/locationGovernance';
import { CoordinateVerificationStatus } from '@/src/domain/projects/viewModels/projectLocationViewModel';

export async function GET(req: NextRequest) {
  const auth = await verifyStaffCapability(req, 'project.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { searchParams } = req.nextUrl;
    const statusFilter = (searchParams.get('status') || 'PUBLISHED').toUpperCase();
    const classificationFilter = (searchParams.get('classification') || 'ALL').toUpperCase();
    const search = (searchParams.get('search') || '').trim().toLowerCase();

    const [allProjects, allLocations] = await Promise.all([
      projectRepository.findAll(),
      locationRepository.findAll(),
    ]);

    const locationById = new Map(allLocations.map((l) => [l.id, l]));

    const buildLocationPath = (startId?: string | null) => {
      const path: Array<{ name: string; type?: string }> = [];
      let currId = startId || null;
      let guard = 0;
      while (currId && guard < 8) {
        const node = locationById.get(currId);
        if (!node) break;
        path.unshift({ name: node.name, type: node.type });
        currId = node.parentId ?? null;
        guard += 1;
      }
      return path;
    };

    const filteredProjects =
      statusFilter === 'ALL'
        ? allProjects
        : allProjects.filter((p) => {
            const effectiveLifecycle = (
              p.lifecycleStatus || (p.isPublished ? 'PUBLISHED' : 'DRAFT')
            ).toUpperCase();
            return effectiveLifecycle === statusFilter;
          });

    const rows = filteredProjects.map((project) => {
      const loc = project.locationId ? locationById.get(project.locationId) ?? null : null;
      const locPath = loc ? buildLocationPath(loc.id) : [];
      const persistedSource =
        (project.coordinateSource as ProjectCoordinateProvenanceSource | null) ?? null;
      const persistedVerification =
        (project.coordinateVerificationStatus as CoordinateVerificationStatus | null) ?? null;

      const report = evaluateProjectCoordinateQuality({
        projectId: project.id,
        projectName: project.name,
        projectSlug: project.slug,
        projectLatitude: project.latitude ?? null,
        projectLongitude: project.longitude ?? null,
        address: project.address ?? null,
        coordinateSource: persistedSource,
        coordinateVerificationStatus: persistedVerification,
        location: loc
          ? {
              id: loc.id,
              name: loc.name,
              slug: loc.slug,
              type: loc.type,
              path: locPath,
              latitude: loc.latitude ?? null,
              longitude: loc.longitude ?? null,
            }
          : null,
      });

      return {
        id: project.id,
        name: project.name,
        slug: project.slug,
        status: project.status,
        lifecycleStatus: project.lifecycleStatus ?? (project.isPublished ? 'PUBLISHED' : 'DRAFT'),
        locationId: project.locationId,
        locationName: loc?.name ?? 'Unassigned',
        locationSlug: loc?.slug ?? null,
        locationType: loc?.type ?? null,
        projectLatitude: project.latitude ?? null,
        projectLongitude: project.longitude ?? null,
        locationLatitude: loc?.latitude ?? null,
        locationLongitude: loc?.longitude ?? null,
        address: project.address ?? null,
        coordinateSource:
          project.coordinateSource ||
          (report.hasProjectCoordinates
            ? report.isExactCentroidMatch
              ? 'LOCALITY_CENTROID_FALLBACK'
              : 'LEGACY_UNVERIFIED'
            : loc?.latitude !== null &&
                loc?.latitude !== undefined &&
                loc?.longitude !== null &&
                loc?.longitude !== undefined
              ? 'LOCALITY_CENTROID_FALLBACK'
              : 'NONE'),
        coordinateVerificationStatus: project.coordinateVerificationStatus || report.classification,
        classification: report.classification,
        remediationStatus: report.remediationStatus,
        hasProjectCoordinates: report.hasProjectCoordinates,
        hasCredibleProvenance: report.hasCredibleProvenance,
        isExactCentroidMatch: report.isExactCentroidMatch,
        offsetFromLocalityKm:
          report.offsetFromLocalityKm !== null
            ? Number(report.offsetFromLocalityKm.toFixed(3))
            : null,
        isWithinGreaterKolkata: report.isWithinGreaterKolkata,
        isWithinIndia: report.isWithinIndia,
        warnings: report.warnings,
      };
    });

    const summary = {
      totalProjects: rows.length,
      verifiedCount: rows.filter((r) => r.classification === 'VERIFIED_PROJECT_LOCATION').length,
      unverifiedCount: rows.filter((r) => r.classification === 'UNVERIFIED_COORDINATES').length,
      approximateCount: rows.filter((r) => r.classification === 'APPROXIMATE_LOCATION').length,
      pendingCount: rows.filter((r) => r.classification === 'LOCATION_PENDING').length,
      centroidCopyCount: rows.filter((r) => r.isExactCentroidMatch).length,
      largeOffsetCount: rows.filter((r) =>
        r.warnings.some((w) => w.code === 'LARGE_LOCALITY_OFFSET')
      ).length,
      broadParentCount: rows.filter((r) =>
        r.warnings.some((w) => w.code === 'BROAD_PARENT_LOCATION')
      ).length,
      warningCount: rows.filter((r) =>
        r.warnings.some((w) => w.severity === 'ERROR' || w.severity === 'WARNING')
      ).length,
    };

    let items = rows;
    if (classificationFilter !== 'ALL') {
      items = items.filter((r) => r.classification === classificationFilter);
    }
    if (search) {
      items = items.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.slug.toLowerCase().includes(search) ||
          r.locationName.toLowerCase().includes(search)
      );
    }

    items.sort((a, b) => {
      const rank = (c: string) =>
        c === 'LOCATION_PENDING'
          ? 0
          : c === 'APPROXIMATE_LOCATION'
            ? 1
            : c === 'UNVERIFIED_COORDINATES'
              ? 2
              : 3;
      const rDiff = rank(a.classification) - rank(b.classification);
      if (rDiff !== 0) return rDiff;
      return a.name.localeCompare(b.name);
    });

    return NextResponse.json({
      summary,
      items,
      total: items.length,
    });
  } catch (error: unknown) {
    console.error('[ADMIN_PROJECTS_COORDINATE_AUDIT_ERROR]', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Unable to run project coordinate audit.' },
      { status: 500 }
    );
  }
}
