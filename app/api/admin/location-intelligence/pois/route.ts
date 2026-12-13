import { NextRequest, NextResponse } from 'next/server';
import {
  verifyStaffCapability,
  requireAnyCapability,
  hasCapability,
} from '@/src/domain/auth/capabilities';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { placeRepository } from '@/src/infrastructure/repositories/placeProvider';
import { auditLogRepository } from '@/src/infrastructure/repositories/postgres/auditLogRepositoryPostgres';
import {
  DEFAULT_PLACE_COORDINATE_PRECISION_STATUS,
  PLACE_CATEGORY_REGISTRY,
  PLACE_COORDINATE_PRECISION_STATUSES,
  PlaceCategory,
  PlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/entities';
import {
  getRegisteredCorridors,
  detectDuplicatePois,
  validatePoiInput,
  isEligibleOperationalPlace,
  resolveGeographicCorridor,
  normalizePlaceCoordinatePrecisionStatus,
  normalizePlaceImportanceTier,
  normalizePlaceOperationalStatus,
  normalizePlaceSourceProvider,
  resolvePlaceCoordinatePrecisionStatus,
  validatePoiEntrancePromotion,
} from '@/src/domain/places/poiGovernance';
import { roadRoutingService } from '@/src/domain/places/routing/roadRoutingService';
import { marketIntelligenceService } from '@/src/domain/marketIntelligence/services/marketIntelligenceService';
import { locationIntelligenceService } from '@/src/domain/marketIntelligence/services/locationIntelligenceService';

const VALID_CATEGORIES = new Set<string>(Object.keys(PLACE_CATEGORY_REGISTRY));

const HOOGHLY_CORRIDOR_SLUGS = new Set([
  'hooghly',
  'uttarpara',
  'konnagar',
  'hindmotor',
  'rishra',
  'serampore',
  'sheoraphuli',
  'baidyabati',
  'bhadreswar',
  'champdani',
  'chandannagar',
  'chinsurah',
  'bandel',
  'dankuni',
  'mogra',
]);

function inferCityFromResolvedCorridor(corridorSlug?: string | null): string | null {
  if (!corridorSlug) return null;
  const corridors = getRegisteredCorridors();
  const matched = corridors.find((c) => c.slug === corridorSlug);
  if (!matched) return null;
  if (matched.zone === 'WEST_HOWRAH_HOOGHLY') {
    return HOOGHLY_CORRIDOR_SLUGS.has(matched.slug) ? 'Hooghly' : 'Howrah';
  }
  return 'Kolkata';
}

export async function GET(req: NextRequest) {
  const auth = await verifyStaffCapability(req, 'location.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const { searchParams } = req.nextUrl;
    const categoryFilter = (searchParams.get('category') || 'ALL').toUpperCase();
    const corridorFilter = (searchParams.get('corridor') || 'ALL').toLowerCase();
    const verifiedFilter = (searchParams.get('verified') || 'ALL').toUpperCase();
    const precisionFilter = (searchParams.get('precision') || 'ALL').toUpperCase();
    const search = (searchParams.get('search') || '').trim().toLowerCase();

    const allPlaces = await placeRepository.findAll();
    const corridors = getRegisteredCorridors();
    const duplicates = detectDuplicatePois(allPlaces);

    const corridorCounts = new Map<string, number>();
    const categoryCounts: Record<string, number> = {};
    const precisionCounts: Record<PlaceCoordinatePrecisionStatus, number> = {
      VERIFIED_ENTRANCE: 0,
      VERIFIED_FACILITY_OR_CAMPUS_REFERENCE: 0,
      CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW: 0,
      UNVERIFIED_LEGACY_COORDINATE: 0,
    };
    let verifiedCount = 0;
    let publicEligibleCount = 0;
    let nonOperationalCount = 0;
    let needsManualVerificationCount = 0;

    for (const p of allPlaces) {
      const precisionStatus = resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus);
      precisionCounts[precisionStatus] += 1;
      if (p.isVerified) verifiedCount += 1;
      if (!p.isVerified || precisionStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW') {
        needsManualVerificationCount += 1;
      }
      if (isEligibleOperationalPlace(p)) {
        publicEligibleCount += 1;
      } else if (p.operationalStatus && p.operationalStatus !== 'OPERATIONAL') {
        nonOperationalCount += 1;
      }
      categoryCounts[p.category] = (categoryCounts[p.category] || 0) + 1;
      const slug = (p.corridor || 'unmapped').toLowerCase();
      corridorCounts.set(slug, (corridorCounts.get(slug) || 0) + 1);
    }

    const corridorCoverage = corridors.map((c) => ({
      slug: c.slug,
      name: c.name,
      zone: c.zone,
      radiusKm: c.radiusKm,
      center: c.center,
      poiCount: corridorCounts.get(c.slug) || 0,
    }));

    let items = allPlaces;
    if (categoryFilter !== 'ALL') {
      items = items.filter((p) => p.category === categoryFilter);
    }
    if (corridorFilter !== 'all') {
      items = items.filter((p) => (p.corridor || '').toLowerCase() === corridorFilter);
    }
    if (verifiedFilter === 'VERIFIED') {
      items = items.filter((p) => p.isVerified);
    } else if (verifiedFilter === 'UNVERIFIED') {
      items = items.filter((p) => !p.isVerified);
    } else if (verifiedFilter === 'NON_OPERATIONAL') {
      items = items.filter(
        (p) => Boolean(p.operationalStatus && p.operationalStatus !== 'OPERATIONAL')
      );
    }
    if (precisionFilter === 'NEEDS_MANUAL_VERIFICATION') {
      items = items.filter(
        (p) =>
          !p.isVerified ||
          resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus) ===
            'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW'
      );
    } else if (
      precisionFilter !== 'ALL' &&
      (PLACE_COORDINATE_PRECISION_STATUSES as readonly string[]).includes(precisionFilter)
    ) {
      items = items.filter(
        (p) => resolvePlaceCoordinatePrecisionStatus(p.coordinatePrecisionStatus) === precisionFilter
      );
    }
    if (search) {
      items = items.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          (p.locality || '').toLowerCase().includes(search) ||
          (p.address || '').toLowerCase().includes(search) ||
          (p.dataProvenance || '').toLowerCase().includes(search)
      );
    }

    items.sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({
      summary: {
        totalPois: allPlaces.length,
        verifiedCount,
        unverifiedCount: allPlaces.length - verifiedCount,
        publicEligibleCount,
        nonOperationalCount,
        needsManualVerificationCount,
        duplicatePairCount: duplicates.length,
        corridorsTotal: corridors.length,
        corridorsWithPois: corridorCoverage.filter((c) => c.poiCount > 0).length,
        categoryCounts,
        precisionCounts,
      },
      corridorCoverage,
      duplicates,
      items,
      total: items.length,
    });
  } catch (error: unknown) {
    console.error('[ADMIN_POI_LIST_ERROR]', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Unable to load city-wide POI inventory.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAnyCapability(req, ['location.create', 'location.verifyEntrance']);
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const body = await req.json();

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const category =
      typeof body.category === 'string' ? (body.category.trim().toUpperCase() as PlaceCategory) : null;
    const latitude = body.latitude !== undefined && body.latitude !== '' ? Number(body.latitude) : NaN;
    const longitude = body.longitude !== undefined && body.longitude !== '' ? Number(body.longitude) : NaN;
    const locality = typeof body.locality === 'string' ? body.locality.trim() : undefined;
    const address = typeof body.address === 'string' ? body.address.trim() : undefined;
    const resolvedCorridor =
      typeof body.corridor === 'string' && body.corridor.trim()
        ? body.corridor.trim().toLowerCase()
        : resolveGeographicCorridor({
            localityHint: locality || address || name,
            latitude,
            longitude,
          })?.slug ?? null;
    const explicitCity = typeof body.city === 'string' ? body.city.trim() : '';
    const city = explicitCity || inferCityFromResolvedCorridor(resolvedCorridor) || '';
    const isVerified = Boolean(body.isVerified);

    const operationalStatus =
      normalizePlaceOperationalStatus(body.operationalStatus) ?? 'OPERATIONAL';
    const importanceTier =
      normalizePlaceImportanceTier(body.importanceTier) ?? 'PRIMARY';
    const sourceProvider =
      normalizePlaceSourceProvider(body.sourceProvider) ?? 'LEGACY_SEED';

    let coordinatePrecisionStatus: PlaceCoordinatePrecisionStatus =
      DEFAULT_PLACE_COORDINATE_PRECISION_STATUS;
    if (
      body.coordinatePrecisionStatus !== undefined &&
      body.coordinatePrecisionStatus !== null &&
      String(body.coordinatePrecisionStatus).trim() !== ''
    ) {
      const normalizedPrecision = normalizePlaceCoordinatePrecisionStatus(
        body.coordinatePrecisionStatus
      );
      if (!normalizedPrecision) {
        return NextResponse.json(
          {
            error: 'VALIDATION_ERROR',
            message: `Invalid coordinatePrecisionStatus '${String(body.coordinatePrecisionStatus)}'. Allowed values: ${PLACE_COORDINATE_PRECISION_STATUSES.join(', ')}.`,
          },
          { status: 400 }
        );
      }
      coordinatePrecisionStatus = normalizedPrecision;
    }

    const externalProviderId =
      typeof body.externalProviderId === 'string' && body.externalProviderId.trim()
        ? body.externalProviderId.trim()
        : null;
    const dataProvenance =
      typeof body.dataProvenance === 'string' && body.dataProvenance.trim()
        ? body.dataProvenance.trim()
        : null;

    const canCreateGeneralPoi = hasCapability(auth.role, 'location.create');
    if (!canCreateGeneralPoi && coordinatePrecisionStatus !== 'VERIFIED_ENTRANCE') {
      return NextResponse.json(
        {
          error: 'FORBIDDEN',
          message: `Role '${auth.role}' does not have capability 'location.create'.`,
        },
        { status: 403 }
      );
    }

    const entranceCheck = validatePoiEntrancePromotion({
      mode: 'CREATE',
      actorRole: auth.role,
      nextPrecisionStatus: coordinatePrecisionStatus,
      confirmVerifiedEntrance: body.confirmVerifiedEntrance === true,
      dataProvenance,
    });
    if (!entranceCheck.valid) {
      return NextResponse.json(
        {
          error: entranceCheck.error || 'VALIDATION_ERROR',
          message: entranceCheck.message || 'POI entrance verification governance check failed.',
        },
        { status: entranceCheck.status || 400 }
      );
    }

    if (!city) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'City is required for POI creation.',
          errors: ['City is required.'],
        },
        { status: 400 }
      );
    }

    const validation = validatePoiInput({
      name,
      category: category || '',
      latitude,
      longitude,
      city,
      operationalStatus,
    });

    if (!validation.valid || !category || !VALID_CATEGORIES.has(category)) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: validation.errors.join(' ') || 'Invalid POI payload.',
          errors: validation.errors,
          warnings: validation.warnings,
        },
        { status: 400 }
      );
    }

    const existing = await placeRepository.findAll();
    const tempCandidate = {
      id: '__new__',
      name,
      category,
      categoryDisplay: PLACE_CATEGORY_REGISTRY[category].label,
      latitude,
      longitude,
      address,
      locality,
      corridor: resolvedCorridor,
      city,
      isVerified,
      operationalStatus,
      importanceTier,
      sourceProvider,
      coordinatePrecisionStatus,
      externalProviderId,
      dataProvenance,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const duplicateMatches = detectDuplicatePois([...existing, tempCandidate]).filter(
      (m) => m.primaryId === '__new__' || m.duplicateId === '__new__'
    );

    if (duplicateMatches.length > 0 && !body.allowDuplicate) {
      return NextResponse.json(
        {
          error: 'DUPLICATE_POI',
          message: `Potential duplicate POI detected (${duplicateMatches[0].reason}).`,
          duplicates: duplicateMatches,
        },
        { status: 409 }
      );
    }

    const created = await placeRepository.create({
      name,
      category,
      categoryDisplay: PLACE_CATEGORY_REGISTRY[category].label,
      latitude,
      longitude,
      address,
      locality,
      corridor: resolvedCorridor,
      city,
      isVerified,
      operationalStatus,
      importanceTier,
      sourceProvider,
      coordinatePrecisionStatus,
      externalProviderId,
      lastVerifiedAt: isVerified ? new Date() : null,
      dataProvenance,
    });

    try {
      await auditLogRepository.create({
        actorStaffId: auth.staff?.id ?? null,
        actorRole: auth.role,
        action: entranceCheck.isEntranceVerification ? 'POI_ENTRANCE_VERIFIED' : 'POI_CREATED',
        resourceType: 'PLACE',
        resourceId: created.id,
        resourceLabel: created.name,
        requestId: req.headers.get('x-request-id') ?? null,
        ipAddress:
          req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          req.headers.get('x-real-ip') ||
          null,
        userAgent: req.headers.get('user-agent') ?? null,
        before: null,
        after: {
          name: created.name,
          category: created.category,
          latitude: created.latitude,
          longitude: created.longitude,
          isVerified: created.isVerified,
          coordinatePrecisionStatus: created.coordinatePrecisionStatus,
          sourceProvider: created.sourceProvider,
          dataProvenance: created.dataProvenance,
        },
        metadata: {
          confirmVerifiedEntrance: body.confirmVerifiedEntrance === true,
        },
        success: true,
      });
    } catch (auditErr) {
      console.error('[ADMIN_POI_CREATE_AUDIT_WARN]', auditErr);
    }

    marketIntelligenceService.invalidatePlacesCache();
    locationIntelligenceService.invalidateLocationIntelligenceCache();

    return NextResponse.json(
      {
        place: created,
        warnings: validation.warnings,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'MIGRATION_0018_REQUIRED') {
      return NextResponse.json(
        {
          error: 'MIGRATION_0018_REQUIRED',
          message:
            (error as Error).message ||
            'Migration 0018 must be applied before saving coordinate precision classifications.',
        },
        { status: 409 }
      );
    }
    console.error('[ADMIN_POI_CREATE_ERROR]', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Unable to create POI record.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAnyCapability(req, ['location.update', 'location.verifyEntrance']);
  if (!auth.authorized || !auth.role) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();
    const body = await req.json();
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', message: 'POI id is required.' },
        { status: 400 }
      );
    }

    const existing = await placeRepository.findById(id);
    if (!existing) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'POI not found.' },
        { status: 404 }
      );
    }

    let nextCoordinatePrecisionStatus: PlaceCoordinatePrecisionStatus | undefined = undefined;
    if (body.coordinatePrecisionStatus !== undefined) {
      const normalizedPrecision = normalizePlaceCoordinatePrecisionStatus(
        body.coordinatePrecisionStatus
      );
      if (!normalizedPrecision) {
        return NextResponse.json(
          {
            error: 'VALIDATION_ERROR',
            message: `Invalid coordinatePrecisionStatus '${String(body.coordinatePrecisionStatus)}'. Allowed values: ${PLACE_COORDINATE_PRECISION_STATUSES.join(', ')}.`,
          },
          { status: 400 }
        );
      }
      nextCoordinatePrecisionStatus = normalizedPrecision;
    }

    const nextCategory =
      typeof body.category === 'string' && VALID_CATEGORIES.has(body.category.toUpperCase())
        ? (body.category.toUpperCase() as PlaceCategory)
        : existing.category;

    const nextLat =
      body.latitude !== undefined && body.latitude !== '' ? Number(body.latitude) : existing.latitude;
    const nextLng =
      body.longitude !== undefined && body.longitude !== '' ? Number(body.longitude) : existing.longitude;
    const nextName = typeof body.name === 'string' ? body.name.trim() : existing.name;
    const nextCity = typeof body.city === 'string' && body.city.trim() ? body.city.trim() : existing.city;
    const nextOperationalStatus =
      normalizePlaceOperationalStatus(body.operationalStatus) ?? existing.operationalStatus;
    const nextImportanceTier =
      normalizePlaceImportanceTier(body.importanceTier) ?? existing.importanceTier;
    const nextSourceProvider =
      normalizePlaceSourceProvider(body.sourceProvider) ?? existing.sourceProvider;
    const nextLocality = typeof body.locality === 'string' ? body.locality.trim() : existing.locality;
    const nextAddress = typeof body.address === 'string' ? body.address.trim() : existing.address;
    const nextCorridor =
      typeof body.corridor === 'string' && body.corridor.trim()
        ? body.corridor.trim().toLowerCase()
        : existing.corridor;

    const validation = validatePoiInput({
      name: nextName,
      category: nextCategory,
      latitude: nextLat,
      longitude: nextLng,
      city: nextCity,
      operationalStatus: nextOperationalStatus,
    });

    if (!validation.valid) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: validation.errors.join(' '),
          errors: validation.errors,
        },
        { status: 400 }
      );
    }

    const nextDataProvenance =
      typeof body.dataProvenance === 'string'
        ? body.dataProvenance.trim() || null
        : existing.dataProvenance;

    const canUpdateGeneralPoi = hasCapability(auth.role, 'location.update');
    if (!canUpdateGeneralPoi) {
      const attemptingNonGovernanceEdit =
        body.name !== undefined ||
        body.category !== undefined ||
        body.latitude !== undefined ||
        body.longitude !== undefined ||
        body.address !== undefined ||
        body.locality !== undefined ||
        body.corridor !== undefined ||
        body.city !== undefined ||
        body.importanceTier !== undefined ||
        body.sourceProvider !== undefined ||
        body.externalProviderId !== undefined;
      if (attemptingNonGovernanceEdit) {
        return NextResponse.json(
          {
            error: 'FORBIDDEN',
            message: `Role '${auth.role}' may only update POI precision/verification governance fields and does not have capability 'location.update'.`,
          },
          { status: 403 }
        );
      }
    }

    const entranceCheck = validatePoiEntrancePromotion({
      mode: 'UPDATE',
      actorRole: auth.role,
      previousPrecisionStatus: existing.coordinatePrecisionStatus,
      nextPrecisionStatus: nextCoordinatePrecisionStatus,
      confirmVerifiedEntrance: body.confirmVerifiedEntrance === true,
      dataProvenance: nextDataProvenance,
    });
    if (!entranceCheck.valid) {
      return NextResponse.json(
        {
          error: entranceCheck.error || 'VALIDATION_ERROR',
          message: entranceCheck.message || 'POI entrance verification governance check failed.',
        },
        { status: entranceCheck.status || 400 }
      );
    }

    if (!placeRepository.update) {
      return NextResponse.json(
        { error: 'NOT_IMPLEMENTED', message: 'POI repository does not support updates.' },
        { status: 501 }
      );
    }

    // Governance safeguard: updating coordinatePrecisionStatus NEVER auto-promotes
    // isVerified or fabricates lastVerifiedAt. Only an explicit unverified -> verified
    // toggle updates lastVerifiedAt.
    const nextIsVerified =
      typeof body.isVerified === 'boolean' ? body.isVerified : existing.isVerified;
    const didExplicitlyVerify =
      typeof body.isVerified === 'boolean' && body.isVerified === true && !existing.isVerified;

    const updated = await placeRepository.update(id, {
      name: nextName,
      category: nextCategory,
      categoryDisplay: PLACE_CATEGORY_REGISTRY[nextCategory].label,
      latitude: nextLat,
      longitude: nextLng,
      address: nextAddress,
      locality: nextLocality,
      corridor: nextCorridor,
      city: nextCity,
      isVerified: nextIsVerified,
      operationalStatus: nextOperationalStatus,
      importanceTier: nextImportanceTier,
      sourceProvider: nextSourceProvider,
      ...(nextCoordinatePrecisionStatus !== undefined
        ? { coordinatePrecisionStatus: nextCoordinatePrecisionStatus }
        : {}),
      externalProviderId:
        typeof body.externalProviderId === 'string'
          ? body.externalProviderId.trim() || null
          : existing.externalProviderId,
      dataProvenance: nextDataProvenance,
      lastVerifiedAt: didExplicitlyVerify ? new Date() : existing.lastVerifiedAt,
    });

    try {
      await auditLogRepository.create({
        actorStaffId: auth.staff?.id ?? null,
        actorRole: auth.role,
        action: entranceCheck.isEntranceVerification ? 'POI_ENTRANCE_VERIFIED' : 'POI_UPDATED',
        resourceType: 'PLACE',
        resourceId: id,
        resourceLabel: updated?.name || existing.name,
        requestId: req.headers.get('x-request-id') ?? null,
        ipAddress:
          req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          req.headers.get('x-real-ip') ||
          null,
        userAgent: req.headers.get('user-agent') ?? null,
        before: {
          isVerified: existing.isVerified,
          operationalStatus: existing.operationalStatus,
          coordinatePrecisionStatus: resolvePlaceCoordinatePrecisionStatus(
            existing.coordinatePrecisionStatus
          ),
          dataProvenance: existing.dataProvenance,
        },
        after: updated
          ? {
              isVerified: updated.isVerified,
              operationalStatus: updated.operationalStatus,
              coordinatePrecisionStatus: resolvePlaceCoordinatePrecisionStatus(
                updated.coordinatePrecisionStatus
              ),
              dataProvenance: updated.dataProvenance,
            }
          : null,
        metadata: {
          previousPrecisionStatus: resolvePlaceCoordinatePrecisionStatus(
            existing.coordinatePrecisionStatus
          ),
          nextPrecisionStatus: nextCoordinatePrecisionStatus ?? null,
          confirmVerifiedEntrance: body.confirmVerifiedEntrance === true,
        },
        success: true,
      });
    } catch (auditErr) {
      console.error('[ADMIN_POI_UPDATE_AUDIT_WARN]', auditErr);
    }

    // Invalidate all L1 + L2 route caches impacted by POI mutation
    await roadRoutingService.invalidateDestinationRoutesAsync(id);
    marketIntelligenceService.invalidatePlacesCache();
    locationIntelligenceService.invalidateLocationIntelligenceCache();

    return NextResponse.json({
      place: updated,
      warnings: validation.warnings,
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === 'MIGRATION_0018_REQUIRED') {
      return NextResponse.json(
        {
          error: 'MIGRATION_0018_REQUIRED',
          message:
            (error as Error).message ||
            'Migration 0018 must be applied before saving coordinate precision classifications.',
        },
        { status: 409 }
      );
    }
    console.error('[ADMIN_POI_UPDATE_ERROR]', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Unable to update POI record.' },
      { status: 500 }
    );
  }
}
