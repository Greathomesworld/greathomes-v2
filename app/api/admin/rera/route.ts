import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { projectRepository, projectReraRepository } from '@/src/infrastructure/repositories/projectProvider';
import { developerRepository } from '@/src/infrastructure/repositories/developerProvider';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { resolveReraAuthority } from '@/src/domain/projects/reraAuthority';

export async function GET(req: NextRequest) {
  try {
    await ensureSeedData();
    const auth = await verifyStaffCapability(req, 'MANAGE_RERA');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error || 'Unauthorized' }, { status: auth.status || 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.toLowerCase().trim() || '';
    const statusFilter = searchParams.get('status')?.toUpperCase() || '';
    const authorityFilter = searchParams.get('authority')?.trim() || '';

    const allProjects = await projectRepository.findAll();
    const allReras = await projectReraRepository.findAll();
    const reraMap = new Map(allReras.map(r => [r.projectId, r]));

    const allDevelopers = await developerRepository.list();
    const devMap = new Map(allDevelopers.map(d => [d.id, d.name]));

    const allLocations = await locationRepository.findAll();
    const locMap = new Map(allLocations.map(l => [l.id, l.name]));
    const locEntityMap = new Map(allLocations.map(l => [l.id, l]));

    const buildPath = (locationId?: string | null) => {
      const path: Array<{ name: string; slug: string; type: string }> = [];
      let curId = locationId || null;
      const visited = new Set<string>();
      while (curId && !visited.has(curId)) {
        visited.add(curId);
        const loc = locEntityMap.get(curId);
        if (!loc) break;
        path.unshift({ name: loc.name, slug: loc.slug, type: loc.type });
        curId = loc.parentId ?? null;
      }
      return path;
    };

    let totalProjects = allProjects.length;
    let verifiedCount = 0;
    let providedCount = 0;
    let notProvidedCount = 0;

    const items = allProjects.map(p => {
      const rera = reraMap.get(p.id);
      const status = rera?.status || p.reraStatus || 'NOT_PROVIDED';
      const registrationNumber = rera?.registrationNumber || p.reraRegistrationNumber || null;
      const locPath = buildPath(p.locationId);
      const authority = resolveReraAuthority({
        explicitAuthority: rera?.authority,
        registrationNumber,
        cityName: locMap.get(p.locationId) || null,
        locationPath: locPath,
      });

      if (status === 'VERIFIED') verifiedCount++;
      else if (status === 'PROVIDED') providedCount++;
      else notProvidedCount++;

      return {
        projectId: p.id,
        projectName: p.name,
        projectSlug: p.slug,
        lifecycleStatus: p.lifecycleStatus,
        developerName: devMap.get(p.developerId) || 'Unknown Developer',
        locationName: locMap.get(p.locationId) || 'Unknown Location',
        rera: {
          id: rera?.id || null,
          status,
          authority,
          registrationNumber,
          verifiedAt: rera?.verifiedAt || null,
          verifiedBy: rera?.verifiedBy || null,
          internalNotes: rera?.internalNotes || null,
          updatedAt: rera?.updatedAt || p.updatedAt,
        },
      };
    });

    let filtered = items;

    if (statusFilter && statusFilter !== 'ALL') {
      filtered = filtered.filter(i => i.rera.status === statusFilter);
    }

    if (authorityFilter && authorityFilter !== 'ALL') {
      filtered = filtered.filter(i => (i.rera.authority || '').toLowerCase() === authorityFilter.toLowerCase());
    }

    if (search) {
      filtered = filtered.filter(i =>
        i.projectName.toLowerCase().includes(search) ||
        i.developerName.toLowerCase().includes(search) ||
        (i.rera.registrationNumber && i.rera.registrationNumber.toLowerCase().includes(search))
      );
    }

    return NextResponse.json({
      success: true,
      stats: {
        totalProjects,
        verifiedCount,
        providedCount,
        notProvidedCount,
      },
      data: filtered,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
