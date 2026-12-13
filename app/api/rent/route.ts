import { NextRequest, NextResponse } from 'next/server';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { auditService } from '@/src/domain/audit/auditService';
import { parseAdminListingListQuery } from '@/src/domain/projects/adminListingListContract';
import { scopeAdminRentalDtoForRole } from '@/src/domain/projects/adminListingPrivacy';

export async function GET(req: NextRequest) {
  try {
    await ensureSeedData();

    const auth = await requireAnyCapability(req, ['rental.read', 'MANAGE_RENTAL']);
    const isInternalStaff = auth.authorized;

    const { searchParams } = new URL(req.url);
    const parsedQuery = parseAdminListingListQuery(searchParams, 'RENTAL');
    if (parsedQuery.ok === false) {
      return NextResponse.json({ success: false, error: parsedQuery.error }, { status: 400 });
    }
    const q = parsedQuery.query;

    if (isInternalStaff) {
      const effectiveRole = auth.role ?? auth.staff?.role ?? null;

      // Paginated, privacy-safe summary table endpoint (Phase 3C)
      if (q.paginated || q.view === 'summary') {
        const result = await rentalListingService.listAdminListingsPaginated({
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
      const adminListings = await rentalListingService.listAdminListings({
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
        minRent: q.minRent,
        maxRent: q.maxRent,
        sortBy: q.sortBy,
      });
      const scopedListings = adminListings.map((item) =>
        scopeAdminRentalDtoForRole(item, effectiveRole)
      );
      return NextResponse.json({
        success: true,
        data: scopedListings,
        total: scopedListings.length,
      });
    }

    const publicListings = await rentalListingService.listPublicListings({
      projectId: q.projectId,
      propertyType: q.propertyType,
      typology: q.typology,
      lifecycleStatus: q.lifecycleStatus,
      verificationStatus: q.verificationStatus,
      listingPartyType: q.listingPartyType,
      bedroomCount: q.bedroomCount,
      minRent: q.minRent,
      maxRent: q.maxRent,
    });
    return NextResponse.json({ success: true, data: publicListings, total: publicListings.length });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Rental listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    console.error('[Rent GET] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve rental listings' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAnyCapability(req, ['rental.create', 'MANAGE_RENTAL']);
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
    const listing = await rentalListingService.createListing(listingPayload, {
      actor: auth.staff ? { id: auth.staff.id, role: auth.staff.role } : undefined,
      customLocalityException,
    });
    await auditService.record(req, auth.staff ? { id: auth.staff.id, role: auth.staff.role } : null, {
      action: 'CREATE_RENTAL_LISTING',
      resourceType: 'RENTAL_LISTING',
      resourceId: listing.id,
      success: true,
      metadata: { slug: listing.slug, projectId: listing.projectId },
    });
    return NextResponse.json({ success: true, data: listing }, { status: 201 });
  } catch (error: any) {
    if (isPersistenceUnavailableError(error)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: 'Rental listing service is temporarily unavailable.' },
        { status: 503 }
      );
    }
    if (error?.name === 'ValidationError') {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error('[Rent POST] Unexpected error:', error?.message || 'Unknown error');
    return NextResponse.json(
      { success: false, error: 'Failed to create rental listing' },
      { status: 500 }
    );
  }
}
