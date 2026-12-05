import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { getDbReady } from '@/src/db/client';
import { verifyStaffCapability, hasCapability } from '@/src/domain/auth/capabilities';
import { resolveScopedCrmAssignedToFilter } from '@/src/domain/enquiry/crmAccessControl';
import { projectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import { developerService } from '@/src/domain/developers/services/developerService';
import { locationRepository } from '@/src/infrastructure/repositories/memory/locationRepositoryMemory';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { rentalService } from '@/src/domain/projects/services/rentalService';
import { enquiryService } from '@/src/domain/enquiry/services/enquiryService';
import { ensureSeedData } from '@/src/infrastructure/seed';

export async function GET(req: NextRequest) {
  const auth = await verifyStaffCapability(req, 'dashboard.read');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
  }

  try {
    await ensureSeedData();

    const canViewEnquiries =
      Boolean(auth.role) &&
      (hasCapability(auth.role!, 'VIEW_ENQUIRIES') || hasCapability(auth.role!, 'enquiry.read'));
    const enquiryScope = resolveScopedCrmAssignedToFilter(auth);

    const enquiryQueryPromise =
      canViewEnquiries && enquiryScope.allowed
        ? enquiryService
            .getEnquiries({
              limit: 10,
              assignedTo: enquiryScope.assignedTo,
              strictAssignedTo: enquiryScope.strictAssignedTo,
            })
            .catch(() => ({ items: [], total: 0 }))
        : Promise.resolve({ items: [], total: 0 });

    const db = await getDbReady();
    if (db) {
      const extractRows = (res: any): any[] => (Array.isArray(res) ? res : res?.rows || []);

      const [
        projectStatsRes,
        developerCountRes,
        locationCountRes,
        resaleStatsRes,
        rentalStatsRes,
        draftProjectsRes,
        pendingResaleRes,
        enquiriesList,
      ] = await Promise.all([
        db.execute(sql`
          SELECT
            COUNT(*)::int AS projects_total,
            COUNT(*) FILTER (WHERE is_published = true OR lifecycle_status = 'PUBLISHED')::int AS projects_published,
            COUNT(*) FILTER (WHERE is_published = false OR lifecycle_status = 'DRAFT')::int AS projects_draft
          FROM projects
        `),
        db.execute(sql`SELECT COUNT(*)::int AS total FROM developers`),
        db.execute(sql`SELECT COUNT(*)::int AS total FROM locations`),
        db.execute(sql`
          SELECT
            COUNT(*)::int AS resale_total,
            COUNT(*) FILTER (WHERE lifecycle_status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW'))::int AS resale_pending
          FROM resale_listings
        `),
        db.execute(sql`
          SELECT
            COUNT(*)::int AS rental_total,
            COUNT(*) FILTER (WHERE lifecycle_status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW'))::int AS rental_pending
          FROM rental_listings
        `),
        db.execute(sql`
          SELECT
            id,
            name,
            slug,
            lifecycle_status AS "lifecycleStatus",
            is_published AS "isPublished",
            created_at AS "createdAt"
          FROM projects
          WHERE is_published = false OR lifecycle_status = 'DRAFT'
          ORDER BY created_at DESC
          LIMIT 5
        `),
        db.execute(sql`
          SELECT
            id,
            slug,
            configuration,
            property_type AS "propertyType",
            lifecycle_status AS "lifecycleStatus",
            verification_status AS "verificationStatus",
            created_at AS "createdAt"
          FROM resale_listings
          WHERE lifecycle_status <> 'PUBLISHED'
          ORDER BY created_at DESC
          LIMIT 5
        `),
        enquiryQueryPromise,
      ]);

      const projStats = extractRows(projectStatsRes)[0] || {};
      const devStats = extractRows(developerCountRes)[0] || {};
      const locStats = extractRows(locationCountRes)[0] || {};
      const resaleStats = extractRows(resaleStatsRes)[0] || {};
      const rentalStats = extractRows(rentalStatsRes)[0] || {};
      const draftProjects = extractRows(draftProjectsRes);
      const pendingResale = extractRows(pendingResaleRes);

      const enquiryItems = Array.isArray(enquiriesList) ? enquiriesList : (enquiriesList?.items || []);
      const enquiriesTotalCount = Array.isArray(enquiriesList)
        ? enquiriesList.length
        : (enquiriesList?.total ?? enquiryItems.length);

      return NextResponse.json({
        metrics: {
          projectsTotal: Number(projStats.projects_total ?? 0),
          projectsPublished: Number(projStats.projects_published ?? 0),
          projectsDraft: Number(projStats.projects_draft ?? 0),
          developersTotal: Number(devStats.total ?? 0),
          locationsTotal: Number(locStats.total ?? 0),
          resaleTotal: Number(resaleStats.resale_total ?? 0),
          resalePending: Number(resaleStats.resale_pending ?? 0),
          rentalTotal: Number(rentalStats.rental_total ?? 0),
          rentalPending: Number(rentalStats.rental_pending ?? 0),
          enquiriesTotal: enquiriesTotalCount,
        },
        attention: {
          draftProjects,
          pendingResale,
        },
        recentEnquiries: enquiryItems.slice(0, 5),
      });
    }

    // Memory / test fallback
    const [
      projectsRes,
      developersRes,
      locationsList,
      resaleList,
      rentalList,
      enquiriesList,
    ] = await Promise.all([
      projectIntelligenceService.listProjects({ limit: 100 }, true).catch(() => ({ data: [], pagination: { total: 0 } })),
      developerService.listPublicDevelopers({ limit: 100, isInternalStaff: true }).catch(() => ({ items: [], pagination: { total: 0 } })),
      locationRepository.findAll().catch(() => []),
      resaleListingService.listAdminListings().catch(() => []),
      rentalService.listAdminListings().catch(() => []),
      enquiryQueryPromise,
    ]);

    const projects = projectsRes.data || [];
    const publishedProjectsCount = projects.filter((p: any) => p.isPublished || p.lifecycleStatus === 'PUBLISHED').length;
    const draftProjectsCount = projects.filter((p: any) => !p.isPublished || p.lifecycleStatus === 'DRAFT').length;

    const resalePendingCount = resaleList.filter((r: any) => r.lifecycleStatus === 'DRAFT' || r.lifecycleStatus === 'SUBMITTED' || r.lifecycleStatus === 'UNDER_REVIEW').length;
    const rentalPendingCount = rentalList.filter((r: any) => r.lifecycleStatus === 'DRAFT' || r.lifecycleStatus === 'SUBMITTED' || r.lifecycleStatus === 'UNDER_REVIEW').length;

    const enquiryItems = Array.isArray(enquiriesList) ? enquiriesList : (enquiriesList?.items || []);
    const enquiriesTotalCount = Array.isArray(enquiriesList) ? enquiriesList.length : (enquiriesList?.total ?? enquiryItems.length);

    // Items needing attention
    const draftProjects = projects.filter((p: any) => !p.isPublished || p.lifecycleStatus === 'DRAFT').slice(0, 5);
    const pendingResale = resaleList.filter((r: any) => r.lifecycleStatus !== 'PUBLISHED').slice(0, 5);
    const recentEnquiries = enquiryItems.slice(0, 5);

    return NextResponse.json({
      metrics: {
        projectsTotal: projectsRes.pagination?.total ?? projects.length,
        projectsPublished: publishedProjectsCount,
        projectsDraft: draftProjectsCount,
        developersTotal: developersRes.pagination?.total ?? developersRes.items?.length ?? 0,
        locationsTotal: locationsList.length,
        resaleTotal: resaleList.length,
        resalePending: resalePendingCount,
        rentalTotal: rentalList.length,
        rentalPending: rentalPendingCount,
        enquiriesTotal: enquiriesTotalCount,
      },
      attention: {
        draftProjects,
        pendingResale,
      },
      recentEnquiries,
    });
  } catch (error: any) {
    console.error('Error loading admin dashboard stats:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to load dashboard data' },
      { status: 500 }
    );
  }
}
