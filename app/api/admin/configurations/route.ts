import { NextRequest, NextResponse } from 'next/server';
import { projectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import { projectRepository } from '@/src/infrastructure/repositories/projectProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { requireAnyCapability } from '@/src/domain/auth/capabilities';
import { queryAdminConfigurationDirectory } from '@/src/domain/projects/adminConfigurationDirectory';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    await ensureSeedData();

    // Verify staff authorization
    const auth = await requireAnyCapability(request, [
      'MANAGE_CONFIGURATIONS',
      'MANAGE_PROJECTS',
      'configuration.read',
      'project.read',
    ]);

    if (!auth.authorized) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: auth.error || 'Unauthorized' },
        { status: auth.status || 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const pageRaw = parseInt(searchParams.get('page') || '1', 10);
    const limitRaw = parseInt(searchParams.get('limit') || '25', 10);

    // Fetch all configurations enriched with canonical project metadata
    const [allConfigs, allProjects] = await Promise.all([
      projectIntelligenceService.getAllConfigurationsWithProjects(),
      projectRepository.findAll(),
    ]);

    const directoryResult = queryAdminConfigurationDirectory(allConfigs, {
      projectId: searchParams.get('projectId'),
      bhk: searchParams.get('bhk'),
      typology: searchParams.get('typology'),
      priceBasis: searchParams.get('priceBasis'),
      hasFloorPlan: searchParams.get('hasFloorPlan'),
      availabilityStatus: searchParams.get('availabilityStatus') || searchParams.get('availability'),
      query: searchParams.get('query') || searchParams.get('search'),
      sort: searchParams.get('sort') || 'createdAt:desc',
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      limit: Number.isFinite(limitRaw) ? limitRaw : 25,
    });

    if ('errorCode' in directoryResult) {
      return NextResponse.json(
        { error: directoryResult.errorCode, message: directoryResult.message },
        { status: 400 }
      );
    }

    // Format list of projects for UI selection dropdowns
    const projectsList = allProjects.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      status: p.status,
      propertyType: p.propertyType,
      priceOnRequest: Boolean(p.priceOnRequest),
    }));

    return NextResponse.json({
      data: directoryResult.data,
      projects: projectsList,
      total: directoryResult.total,
      allCount: directoryResult.allCount,
      stats: directoryResult.stats,
      pagination: directoryResult.pagination,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch global configurations directory' },
      { status: 500 }
    );
  }
}
