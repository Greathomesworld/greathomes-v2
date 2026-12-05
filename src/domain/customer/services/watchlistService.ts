import {
  projectWatchRepository,
  locationWatchRepository,
  savedItemRepository,
} from '../repositories/index.ts';
import { projectRepository } from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { ProjectWatch, LocationWatch, ProjectWatchDto, LocationWatchDto, SavedItemSummary } from '../entities.ts';
import { getDb } from '../../../db/client.ts';
import { eq, inArray } from 'drizzle-orm';
import { locations } from '../../../db/schema.ts';

export class WatchlistService {
  async watchProject(customerId: string, projectId: string, enabled = true): Promise<ProjectWatch> {
    const project = await projectRepository.findById(projectId);
    if (!project) {
      throw new Error('Project not found');
    }

    const existing = await projectWatchRepository.findByCustomerAndProject(customerId, projectId);
    if (existing) {
      if (existing.enabled === enabled) return existing;
      const updated = await projectWatchRepository.update(existing.id, customerId, { enabled });
      if (!updated) throw new Error('Failed to update project watch');
      return updated;
    }

    return await projectWatchRepository.create({
      customerId,
      projectId,
      enabled,
    });
  }

  async unwatchProject(customerId: string, projectId: string): Promise<boolean> {
    const existing = await projectWatchRepository.findByCustomerAndProject(customerId, projectId);
    if (!existing) return false;
    return await projectWatchRepository.delete(existing.id, customerId);
  }

  async watchLocation(customerId: string, locationId: string, enabled = true): Promise<LocationWatch> {
    // Check if valid published location
    const db = getDb();
    if (db) {
      const [loc] = await db.select().from(locations).where(eq(locations.id, locationId)).limit(1);
      if (!loc || loc.status !== 'PUBLISHED') {
        throw new Error('Location not found or not published');
      }
    } else {
      const loc = await locationRepository.findById(locationId);
      if (!loc || ((loc as any).status && (loc as any).status !== 'PUBLISHED')) {
        throw new Error('Location not found or not published');
      }
    }

    const existing = await locationWatchRepository.findByCustomerAndLocation(customerId, locationId);
    if (existing) {
      if (existing.enabled === enabled) return existing;
      const updated = await locationWatchRepository.update(existing.id, customerId, { enabled });
      if (!updated) throw new Error('Failed to update location watch');
      return updated;
    }

    return await locationWatchRepository.create({
      customerId,
      locationId,
      enabled,
    });
  }

  async unwatchLocation(customerId: string, locationId: string): Promise<boolean> {
    const existing = await locationWatchRepository.findByCustomerAndLocation(customerId, locationId);
    if (!existing) return false;
    return await locationWatchRepository.delete(existing.id, customerId);
  }

  async checkProjectWatch(customerId: string, projectId: string): Promise<boolean> {
    return await projectWatchRepository.isWatched(customerId, projectId);
  }

  async checkLocationWatch(customerId: string, locationId: string): Promise<boolean> {
    return await locationWatchRepository.isWatched(customerId, locationId);
  }

  async getProjectWatchlist(customerId: string): Promise<ProjectWatchDto[]> {
    const watches = await projectWatchRepository.listByCustomer(customerId);
    const activeWatches = watches.filter(w => w.enabled);
    if (activeWatches.length === 0) return [];

    const uniqueProjectIds = Array.from(new Set(activeWatches.map(w => w.projectId).filter(Boolean)));
    const projects =
      uniqueProjectIds.length > 0 && typeof projectRepository.findByIds === 'function'
        ? await projectRepository.findByIds(uniqueProjectIds).catch(() => [])
        : [];
    const projectById = new Map(projects.map(p => [p.id, p]));

    return activeWatches.map(w => {
      const project = projectById.get(w.projectId);
      const summary: SavedItemSummary = project
        ? {
            id: project.id,
            title: project.name,
            slug: project.slug,
            url: `/projects/${project.slug}`,
            priceDisplay: project.startingPrice
              ? `Starting from ₹${(Number(project.startingPrice) / 100000).toFixed(1)} Lakh`
              : 'Price on request',
            isAvailable: project.lifecycleStatus === 'PUBLISHED',
            stageOrStatus: project.status,
          }
        : {
            id: w.projectId,
            title: 'Project no longer available',
            slug: '',
            url: '#',
            isAvailable: false,
            unavailableReason: 'PROJECT_UNAVAILABLE',
          };

      return {
        id: w.id,
        projectId: w.projectId,
        enabled: w.enabled,
        createdAt: w.createdAt.toISOString(),
        updatedAt: w.updatedAt.toISOString(),
        project: summary,
      };
    });
  }

  async getLocationWatchlist(customerId: string): Promise<LocationWatchDto[]> {
    const watches = await locationWatchRepository.listByCustomer(customerId);
    const activeWatches = watches.filter(w => w.enabled);
    if (activeWatches.length === 0) return [];

    const uniqueLocationIds = Array.from(new Set(activeWatches.map(w => w.locationId).filter(Boolean)));
    const locationById = new Map<string, { name: string; slug: string; type: string }>();

    const db = getDb();
    if (db) {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validUuids = uniqueLocationIds.filter(id => uuidRegex.test(id));
      if (validUuids.length > 0) {
        const rows = await db
          .select()
          .from(locations)
          .where(inArray(locations.id, validUuids));
        for (const loc of rows) {
          locationById.set(loc.id, {
            name: loc.name,
            slug: loc.slug,
            type: loc.type,
          });
        }
      }
    } else if (uniqueLocationIds.length > 0) {
      const locs = await locationRepository.findByIds(uniqueLocationIds).catch(() => []);
      for (const loc of locs) {
        locationById.set(loc.id, {
          name: loc.name,
          slug: loc.slug,
          type: (loc as any).type || 'LOCALITY',
        });
      }
    }

    return activeWatches.map(w => {
      const loc = locationById.get(w.locationId);
      return {
        id: w.id,
        locationId: w.locationId,
        enabled: w.enabled,
        createdAt: w.createdAt.toISOString(),
        updatedAt: w.updatedAt.toISOString(),
        locationName: loc?.name || 'Unknown Location',
        locationSlug: loc?.slug || '',
        locationType: loc?.type || '',
      };
    });
  }
}

export const watchlistService = new WatchlistService();
