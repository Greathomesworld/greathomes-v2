import { NextRequest, NextResponse } from 'next/server';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { auditService } from '@/src/domain/audit/auditService';
import { parseAdminListingListQuery } from '@/src/domain/projects/adminListingListContract';
import { scopeAdminResaleDtoForRole } from '@/src/domain/projects/adminListingPrivacy';

export async function GET(req: NextRequest) {
  try {
    await ensureSeedData();

    const auth = await requireAnyCapability(req, ['resale.read', 'MANAGE_RESALE']);
    const isInternalStaff = auth.authorized;

    const { searchParams } = new URL(req.url);
    const parsedQuery = parseAdminListingListQuery(searchParams, 'RESALE');
    if (parsedQuery.ok === false) {
      return NextResponse.json({ success: false, error: parsedQuery.error }, { status: 400 });
    }
    const q = parsedQuery.query;

    if (isInternalStaff) {
      const effectiveRole = auth.role ?? auth.staff?.role ?? null;

      // Paginated, privacy-safe summary table endpoint (Phase 3C)
      if (q.paginated || q.view === 'summary') {
        const result = await resaleListingService.listAdminListingsPaginated({
          query: q,
          role: effectiveRole,
        });
        return NextResponse.json({
          success: true,
          data: result.items,
          total: result.pagination.total,
          pagination: result.pagination,
        });
      }

      // Legacy full admin list compatibility — enforce role-based privacy scoping
      const adminListings = await resaleListingService.listAdminListings({
        projectId: q.projectId,
        projectLink: q.projectLink,
        propertyType: q.propertyType,
        typology: q.typology,
        lifecycleStatus: q.lifecycleStatus,
        verificationStatus: q.verificationStatus,
        listingPartyType: q.listingPartyType,
        furnishing: q.furnishing,
        bedroomCount: q.bedroomCount,
        minBedrooms: q.minBedrooms,
        minPrice: q.minPrice,
        maxPrice: q.maxPrice,
        sortBy: q.sortBy,
      });
      const scopedListings = adminListings.map((item) =>
        scopeAdminResaleDtoForRole(item, effectiveRole)
      );
      return NextResponse.json({
        success: true,
        data: scopedListings,
        total: scopedListings.length,
      });
    }

    // Public list - strictly published listings only, private fields stripped
    const publicListings = await resaleListingService.listPublicListings({
      projectId: q.projectId,
      propertyType: q.propertyType,
      typology: q.typology,
      lifecycleStatus: q.lifecycleStatus,
      verificationStatus: q.verificationStatus,
      listingPartyType: q.listingPartyType,
      bedroomCount: q.bedroomCount,
      minPrice: q.minPrice,
      maxPrice: q.maxPrice,
    });
    return NextResponse.json({ success: true, data: publicListings, total: publicListings.length });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Resale listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    console.error('[Resale GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve resale listings' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAnyCapability(req, ['resale.create', 'MANAGE_RESALE']);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.status || 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  try {
    await ensureSeedData();
    const { customLocalityException, ...listingPayload } = body && typeof body === 'object' ? body : {};
    const listing = await resaleListingService.createListing(listingPayload, {
      actor: auth.staff ? { id: auth.staff.id, role: auth.staff.role } : undefined,
      customLocalityException,
    });
    await auditService.record(req, auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null, {
      action: 'CREATE_RESALE_LISTING',
      resourceType: 'RESALE_LISTING',
      resourceId: listing.id,
      success: true,
      metadata: { slug: listing.slug, projectId: listing.projectId },
    });
    return NextResponse.json({ success: true, data: listing }, { status: 201 });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Resale listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    if (error?.name === 'ValidationError') {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error('[Resale POST] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { success: false, error: 'Failed to create resale listing' },
      { status: 500 }
    );
  }
}
