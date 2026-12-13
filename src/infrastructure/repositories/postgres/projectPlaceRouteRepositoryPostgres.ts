import crypto from 'node:crypto';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { projectPlaceRoutes } from '@/src/db/schema';
import { getDb, isPostgresPersistenceEnabled } from '@/src/db/client';
import {
  PROVIDER_CACHE_POLICIES,
  RouteGeometryLineString,
  RoutingProviderId,
} from '@/src/domain/places/routing/types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

/**
 * Computes a deterministic 40-character SHA-1 coordinate hash at 6 decimal places (~0.11m precision).
 */
export function computeCoordHash(latitude: number, longitude: number): string {
  const canonical = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return crypto.createHash('sha1').update(canonical, 'utf8').digest('hex');
}

function isMissingCacheTableOrColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as any).code || (err as any).cause?.code;
  const msg = `${String((err as any).message || '')} ${String((err as any).cause?.message || '')}`.toLowerCase();
  if (code === '42P01' || code === '42703') return true;
  return (
    msg.includes('project_place_routes') &&
    (msg.includes('does not exist') || msg.includes('undefined'))
  );
}

export interface PersistentCachedRouteRecord {
  id: string;
  projectId: string;
  placeId: string;
  profile: string;
  originCoordHash: string;
  destinationCoordHash: string;
  routeDistanceKm: number | null;
  estimatedDurationSeconds: number | null;
  routeGeometryGeojson: RouteGeometryLineString | null;
  routingProvider: RoutingProviderId;
  routeStatus: string;
  attribution: string | null;
  computedAt: Date;
  expiresAt: Date;
}

export interface UpsertPersistentRouteInput {
  projectId: string;
  placeId: string;
  profile?: string;
  originCoordHash: string;
  destinationCoordHash: string;
  routeDistanceKm: number;
  estimatedDurationSeconds: number;
  routeGeometryGeojson?: RouteGeometryLineString | null;
  routingProvider: RoutingProviderId;
  routeStatus?: string;
  attribution?: string | null;
  computedAt: Date;
  expiresAt: Date;
}

export interface PersistentRouteCacheStore {
  getCachedRoute(params: {
    projectId: string;
    placeId: string;
    profile?: string;
    originCoordHash: string;
    destinationCoordHash: string;
  }): Promise<PersistentCachedRouteRecord | null>;
  getCachedRoutesForProject(params: {
    projectId: string;
    placeIds: string[];
    profile?: string;
    originCoordHash: string;
  }): Promise<Map<string, PersistentCachedRouteRecord>>;
  upsertCachedRoute(input: UpsertPersistentRouteInput): Promise<void>;
  invalidateByProjectId(projectId: string): Promise<number>;
  invalidateByPlaceId(placeId: string): Promise<number>;
}

function mapRow(row: any): PersistentCachedRouteRecord {
  const geom = row.routeGeometryGeojson;
  const validGeometry =
    geom &&
    typeof geom === 'object' &&
    geom.type === 'LineString' &&
    Array.isArray(geom.coordinates) &&
    geom.coordinates.length >= 2
      ? (geom as RouteGeometryLineString)
      : null;

  return {
    id: String(row.id),
    projectId: String(row.projectId),
    placeId: String(row.placeId),
    profile: String(row.profile || 'driving-car'),
    originCoordHash: String(row.originCoordHash),
    destinationCoordHash: String(row.destinationCoordHash),
    routeDistanceKm:
      row.routeDistanceKm !== null && row.routeDistanceKm !== undefined
        ? Number(row.routeDistanceKm)
        : null,
    estimatedDurationSeconds:
      row.estimatedDurationSeconds !== null && row.estimatedDurationSeconds !== undefined
        ? Number(row.estimatedDurationSeconds)
        : null,
    routeGeometryGeojson: validGeometry,
    routingProvider: (row.routingProvider || 'OSRM') as RoutingProviderId,
    routeStatus: String(row.routeStatus || 'ROUTE_AVAILABLE'),
    attribution: row.attribution ?? null,
    computedAt: new Date(row.computedAt),
    expiresAt: new Date(row.expiresAt),
  };
}

export class ProjectPlaceRouteRepositoryPostgres implements PersistentRouteCacheStore {
  async getCachedRoute(params: {
    projectId: string;
    placeId: string;
    profile?: string;
    originCoordHash: string;
    destinationCoordHash: string;
  }): Promise<PersistentCachedRouteRecord | null> {
    if (!isPostgresPersistenceEnabled()) return null;
    if (!isValidUuid(params.projectId) || !isValidUuid(params.placeId)) return null;

    const db = getDb();
    if (!db) return null;

    const profile = params.profile || 'driving-car';
    const now = new Date();

    try {
      const rows = await db
        .select()
        .from(projectPlaceRoutes)
        .where(
          and(
            eq(projectPlaceRoutes.projectId, params.projectId),
            eq(projectPlaceRoutes.placeId, params.placeId),
            eq(projectPlaceRoutes.profile, profile),
            eq(projectPlaceRoutes.originCoordHash, params.originCoordHash),
            eq(projectPlaceRoutes.destinationCoordHash, params.destinationCoordHash),
            eq(projectPlaceRoutes.routeStatus, 'ROUTE_AVAILABLE'),
            gt(projectPlaceRoutes.expiresAt, now)
          )
        )
        .limit(1);

      if (rows.length === 0) return null;
      const mapped = mapRow(rows[0]);
      const policy = PROVIDER_CACHE_POLICIES[mapped.routingProvider];
      if (!policy || !policy.allowPersistentStorage) {
        return null;
      }
      return mapped;
    } catch (err) {
      if (isMissingCacheTableOrColumnError(err)) {
        return null;
      }
      console.warn('[ProjectPlaceRouteCache] Read fallback triggered:', err);
      return null;
    }
  }

  async getCachedRoutesForProject(params: {
    projectId: string;
    placeIds: string[];
    profile?: string;
    originCoordHash: string;
  }): Promise<Map<string, PersistentCachedRouteRecord>> {
    const out = new Map<string, PersistentCachedRouteRecord>();
    if (!isPostgresPersistenceEnabled() || !isValidUuid(params.projectId)) return out;

    const validPlaceIds = Array.from(new Set(params.placeIds.filter((id) => isValidUuid(id))));
    if (validPlaceIds.length === 0) return out;

    const db = getDb();
    if (!db) return out;

    const profile = params.profile || 'driving-car';
    const now = new Date();

    try {
      const rows = await db
        .select()
        .from(projectPlaceRoutes)
        .where(
          and(
            eq(projectPlaceRoutes.projectId, params.projectId),
            inArray(projectPlaceRoutes.placeId, validPlaceIds),
            eq(projectPlaceRoutes.profile, profile),
            eq(projectPlaceRoutes.originCoordHash, params.originCoordHash),
            eq(projectPlaceRoutes.routeStatus, 'ROUTE_AVAILABLE'),
            gt(projectPlaceRoutes.expiresAt, now)
          )
        );

      for (const row of rows) {
        const mapped = mapRow(row);
        const policy = PROVIDER_CACHE_POLICIES[mapped.routingProvider];
        if (policy?.allowPersistentStorage) {
          out.set(mapped.placeId, mapped);
        }
      }
      return out;
    } catch (err) {
      if (isMissingCacheTableOrColumnError(err)) {
        return out;
      }
      console.warn('[ProjectPlaceRouteCache] Batch read fallback triggered:', err);
      return out;
    }
  }

  async upsertCachedRoute(input: UpsertPersistentRouteInput): Promise<void> {
    if (!isPostgresPersistenceEnabled()) return;
    if (!isValidUuid(input.projectId) || !isValidUuid(input.placeId)) return;

    // Enforce Terms of Service compliance strictly: NEVER persist routes for providers without persistent permission
    const policy = PROVIDER_CACHE_POLICIES[input.routingProvider];
    if (!policy || !policy.allowPersistentStorage) {
      return;
    }

    const db = getDb();
    if (!db) return;

    const profile = input.profile || 'driving-car';
    const now = new Date();

    try {
      const insertValues = {
        projectId: input.projectId,
        placeId: input.placeId,
        profile,
        originCoordHash: input.originCoordHash,
        destinationCoordHash: input.destinationCoordHash,
        routeDistanceKm: input.routeDistanceKm,
        estimatedDurationSeconds: input.estimatedDurationSeconds,
        routeGeometryGeojson: input.routeGeometryGeojson ?? null,
        routingProvider: input.routingProvider,
        routeStatus: input.routeStatus || 'ROUTE_AVAILABLE',
        attribution: input.attribution ?? null,
        computedAt: input.computedAt,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      const updateSet = {
        routeDistanceKm: input.routeDistanceKm,
        estimatedDurationSeconds: input.estimatedDurationSeconds,
        ...(input.routeGeometryGeojson ? { routeGeometryGeojson: input.routeGeometryGeojson } : {}),
        routingProvider: input.routingProvider,
        routeStatus: input.routeStatus || 'ROUTE_AVAILABLE',
        attribution: input.attribution ?? null,
        computedAt: input.computedAt,
        expiresAt: input.expiresAt,
        updatedAt: now,
      };
      await db
        .insert(projectPlaceRoutes)
        .values(insertValues as any)
        .onConflictDoUpdate({
          target: [
            projectPlaceRoutes.projectId,
            projectPlaceRoutes.placeId,
            projectPlaceRoutes.profile,
            projectPlaceRoutes.originCoordHash,
            projectPlaceRoutes.destinationCoordHash,
          ],
          set: updateSet as any,
        });
    } catch (err) {
      if (isMissingCacheTableOrColumnError(err)) {
        return;
      }
      console.warn('[ProjectPlaceRouteCache] Write fallback triggered:', err);
    }
  }

  async invalidateByProjectId(projectId: string): Promise<number> {
    if (!isPostgresPersistenceEnabled() || !isValidUuid(projectId)) return 0;
    const db = getDb();
    if (!db) return 0;

    try {
      const deleted = await db
        .delete(projectPlaceRoutes)
        .where(eq(projectPlaceRoutes.projectId, projectId))
        .returning({ id: projectPlaceRoutes.id });
      return deleted.length;
    } catch (err) {
      if (isMissingCacheTableOrColumnError(err)) {
        return 0;
      }
      console.warn('[ProjectPlaceRouteCache] Project invalidation warning:', err);
      return 0;
    }
  }

  async invalidateByPlaceId(placeId: string): Promise<number> {
    if (!isPostgresPersistenceEnabled() || !isValidUuid(placeId)) return 0;
    const db = getDb();
    if (!db) return 0;

    try {
      const deleted = await db
        .delete(projectPlaceRoutes)
        .where(eq(projectPlaceRoutes.placeId, placeId))
        .returning({ id: projectPlaceRoutes.id });
      return deleted.length;
    } catch (err) {
      if (isMissingCacheTableOrColumnError(err)) {
        return 0;
      }
      console.warn('[ProjectPlaceRouteCache] Place invalidation warning:', err);
      return 0;
    }
  }
}

export const projectPlaceRouteRepositoryPostgres = new ProjectPlaceRouteRepositoryPostgres();
