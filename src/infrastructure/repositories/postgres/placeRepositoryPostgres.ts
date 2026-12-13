import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { requirePostgresDb } from '@/src/lib/persistenceGuard';
import { places } from '@/src/db/schema';
import {
  Place,
  NearbyPlace,
  PlaceCategory,
  PlaceImportanceTier,
  PlaceOperationalStatus,
  PlaceSourceProvider,
  PLACE_CATEGORY_REGISTRY,
} from '@/src/domain/places/entities';
import { PlaceRepository, NearbyPlaceQuery } from '@/src/domain/places/repositories/placeRepository';
import { calculateGeodesicDistanceKm, formatDistanceKm } from '@/src/domain/places/spatial/distance';
import {
  enrichPlaceGovernance,
  isEligibleOperationalPlace,
  normalizePlaceCoordinatePrecisionStatus,
  normalizePlaceImportanceTier,
  normalizePlaceOperationalStatus,
  normalizePlaceSourceProvider,
  resolvePlaceCoordinatePrecisionStatus,
} from '@/src/domain/places/poiGovernance';

const legacyPlaceSelect = {
  id: places.id,
  name: places.name,
  category: places.category,
  categoryDisplay: places.categoryDisplay,
  latitude: places.latitude,
  longitude: places.longitude,
  address: places.address,
  locality: places.locality,
  city: places.city,
  isVerified: places.isVerified,
  createdAt: places.createdAt,
  updatedAt: places.updatedAt,
};

const post0017PlaceSelect = {
  ...legacyPlaceSelect,
  corridor: places.corridor,
  operationalStatus: places.operationalStatus,
  importanceTier: places.importanceTier,
  sourceProvider: places.sourceProvider,
  externalProviderId: places.externalProviderId,
  lastVerifiedAt: places.lastVerifiedAt,
  dataProvenance: places.dataProvenance,
};

const PRE_0017_PLACE_COLUMNS = [
  'corridor',
  'operational_status',
  'importance_tier',
  'source_provider',
  'external_provider_id',
  'last_verified_at',
  'data_provenance',
] as const;

function isMissing0018PlaceColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = `${String((err as any).message || '')} ${String((err as any).cause?.message || '')}`;
  return msg.includes('coordinate_precision_status');
}

function isMissing0017PlaceColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as any).code || (err as any).cause?.code;
  const msg = `${String((err as any).message || '')} ${String((err as any).cause?.message || '')}`;
  if (PRE_0017_PLACE_COLUMNS.some((col) => msg.includes(col))) {
    return true;
  }
  return code === '42703';
}

// Canonical enum normalization delegated to poiGovernance.ts

export class PlaceRepositoryPostgres implements PlaceRepository {
  /**
   * Generates the canonical PostGIS SQL query for nearby places with straight-line distance.
   */
  static getPostGisNearbyQuerySql(): string {
    return `
      SELECT 
        id,
        name,
        category,
        latitude,
        longitude,
        address,
        locality,
        city,
        is_verified,
        ROUND((ST_Distance(
          ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography,
          ST_SetSRID(ST_MakePoint($originLng, $originLat), 4326)::geography
        ) / 1000.0)::numeric, 1) AS distance_km
      FROM places
      WHERE is_verified = true
        AND ST_DWithin(
          ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography,
          ST_SetSRID(ST_MakePoint($originLng, $originLat), 4326)::geography,
          $radiusMeters
        )
      ORDER BY distance_km ASC
      LIMIT $limit;
    `.trim();
  }

  private async selectPlacesWithFallback(whereExpr?: any): Promise<any[]> {
    const db = requirePostgresDb('Place');
    try {
      return whereExpr
        ? await db.select().from(places).where(whereExpr)
        : await db.select().from(places);
    } catch (err) {
      if (isMissing0018PlaceColumnError(err)) {
        try {
          return whereExpr
            ? await db.select(post0017PlaceSelect).from(places).where(whereExpr)
            : await db.select(post0017PlaceSelect).from(places);
        } catch (err0017) {
          if (!isMissing0017PlaceColumnError(err0017)) throw err0017;
          return whereExpr
            ? await db.select(legacyPlaceSelect).from(places).where(whereExpr)
            : await db.select(legacyPlaceSelect).from(places);
        }
      }
      if (!isMissing0017PlaceColumnError(err)) throw err;
      return whereExpr
        ? await db.select(legacyPlaceSelect).from(places).where(whereExpr)
        : await db.select(legacyPlaceSelect).from(places);
    }
  }

  async findAll(): Promise<Place[]> {
    let rows = await this.selectPlacesWithFallback();
    if (rows.length < 10) {
      await this.seedDefaultVerifiedPlaces();
      rows = await this.selectPlacesWithFallback();
    }
    return rows.map((r) => this.mapRowToEntity(r));
  }

  private async seedDefaultVerifiedPlaces(): Promise<void> {
    const defaultPlaces: Array<{
      name: string;
      category: PlaceCategory;
      latitude: number;
      longitude: number;
      locality: string;
      city: string;
    }> = [
      {
        name: 'Netaji Subhash Chandra Bose International Airport (CCU)',
        category: 'AIRPORT',
        latitude: 22.6547,
        longitude: 88.4467,
        locality: 'Dum Dum / Rajarhat Road',
        city: 'Kolkata',
      },
      {
        name: 'Chinar Park Metro Station',
        category: 'METRO',
        latitude: 22.6250,
        longitude: 88.4410,
        locality: 'Rajarhat Main Road',
        city: 'Kolkata',
      },
      {
        name: 'Salt Lake Sector V Metro Station',
        category: 'METRO',
        latitude: 22.5760,
        longitude: 88.4328,
        locality: 'Sector V',
        city: 'Kolkata',
      },
      {
        name: 'Karunamoyee Central Bus Terminus',
        category: 'TRANSIT',
        latitude: 22.5867,
        longitude: 88.4208,
        locality: 'Salt Lake',
        city: 'Kolkata',
      },
      {
        name: 'City Centre 2 Rajarhat',
        category: 'RETAIL',
        latitude: 22.6288,
        longitude: 88.4485,
        locality: 'Rajarhat',
        city: 'Kolkata',
      },
      {
        name: 'Axis Mall New Town',
        category: 'RETAIL',
        latitude: 22.5855,
        longitude: 88.4592,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: 'Tata Medical Center',
        category: 'HEALTHCARE',
        latitude: 22.5835,
        longitude: 88.4899,
        locality: 'Action Area II',
        city: 'Kolkata',
      },
      {
        name: 'Apollo Multispeciality Hospitals',
        category: 'HEALTHCARE',
        latitude: 22.5682,
        longitude: 88.4045,
        locality: 'EM Bypass / Salt Lake',
        city: 'Kolkata',
      },
      {
        name: 'Bhagirathi Neotia Woman & Child Care Centre',
        category: 'HEALTHCARE',
        latitude: 22.5788,
        longitude: 88.4635,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: 'DPS New Town (Delhi Public School)',
        category: 'EDUCATION',
        latitude: 22.5855,
        longitude: 88.4735,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: 'The Newtown School',
        category: 'EDUCATION',
        latitude: 22.5815,
        longitude: 88.4655,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: "St. Xavier's University New Town",
        category: 'EDUCATION',
        latitude: 22.5975,
        longitude: 88.4905,
        locality: 'Action Area III',
        city: 'Kolkata',
      },
      {
        name: 'DLF IT Park New Town',
        category: 'COMMERCIAL',
        latitude: 22.5801,
        longitude: 88.4552,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: 'Ecospace Business Park',
        category: 'COMMERCIAL',
        latitude: 22.5840,
        longitude: 88.4760,
        locality: 'Action Area II',
        city: 'Kolkata',
      },
      {
        name: 'TCS Gitanjali Park SEZ',
        category: 'COMMERCIAL',
        latitude: 22.5772,
        longitude: 88.4789,
        locality: 'Action Area II',
        city: 'Kolkata',
      },
      {
        name: 'Eco Park (New Town)',
        category: 'RECREATION',
        latitude: 22.6022,
        longitude: 88.4674,
        locality: 'Major Arterial Road',
        city: 'Kolkata',
      },
      {
        name: 'Biswa Bangla Gate (Kolkata Gate)',
        category: 'LANDMARK',
        latitude: 22.5878,
        longitude: 88.4682,
        locality: 'Action Area I',
        city: 'Kolkata',
      },
      {
        name: "Mother's Wax Museum",
        category: 'LANDMARK',
        latitude: 22.6015,
        longitude: 88.4645,
        locality: 'Action Area II',
        city: 'Kolkata',
      },
    ];

    for (const item of defaultPlaces) {
      try {
        await this.create({
          name: item.name,
          category: item.category,
          categoryDisplay: PLACE_CATEGORY_REGISTRY[item.category]?.label || item.category,
          latitude: item.latitude,
          longitude: item.longitude,
          locality: item.locality,
          city: item.city,
          isVerified: true,
        });
      } catch (e) {
        // ignore individual duplicate key errors if present
      }
    }
  }

  async findById(id: string): Promise<Place | null> {
    const rows = await this.selectPlacesWithFallback(eq(places.id, id));
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  async findByCategory(category: PlaceCategory): Promise<Place[]> {
    const rows = await this.selectPlacesWithFallback(eq(places.category, category));
    return rows.map((r) => this.mapRowToEntity(r));
  }

  async findNearby(query: NearbyPlaceQuery): Promise<NearbyPlace[]> {
    const {
      origin,
      radiusKm = 15,
      category,
      limit = 50,
      verifiedOnly = true,
      operationalOnly = true,
    } = query;

    const categoriesFilter = category
      ? Array.isArray(category)
        ? category
        : [category]
      : null;

    // Bounding-box SQL pre-filter avoids scanning unrelated distant rows while
    // remaining 100% compatible with the existing Neon test_DB schema (numeric lat/lng).
    const latDelta = radiusKm / 111.0 + 0.02;
    const cosLat = Math.max(0.2, Math.cos((origin.latitude * Math.PI) / 180));
    const lngDelta = radiusKm / (111.0 * cosLat) + 0.02;
    const minLat = origin.latitude - latDelta;
    const maxLat = origin.latitude + latDelta;
    const minLng = origin.longitude - lngDelta;
    const maxLng = origin.longitude + lngDelta;

    const conditions = [
      gte(sql`CAST(${places.latitude} AS DOUBLE PRECISION)`, minLat),
      lte(sql`CAST(${places.latitude} AS DOUBLE PRECISION)`, maxLat),
      gte(sql`CAST(${places.longitude} AS DOUBLE PRECISION)`, minLng),
      lte(sql`CAST(${places.longitude} AS DOUBLE PRECISION)`, maxLng),
    ];

    if (verifiedOnly) {
      conditions.push(eq(places.isVerified, true));
    }
    if (categoriesFilter && categoriesFilter.length > 0) {
      conditions.push(inArray(places.category, categoriesFilter));
    }

    const rows = await this.selectPlacesWithFallback(and(...conditions));
    const candidates = rows.map((r) => this.mapRowToEntity(r));

    const nearbyList: NearbyPlace[] = [];

    for (const place of candidates) {
      if (verifiedOnly && !place.isVerified) {
        continue;
      }
      if (operationalOnly && !isEligibleOperationalPlace(place)) {
        continue;
      }

      const distanceKm = calculateGeodesicDistanceKm(origin, {
        latitude: place.latitude,
        longitude: place.longitude,
      });

      if (distanceKm === null) continue;

      if (distanceKm <= radiusKm) {
        nearbyList.push({
          ...place,
          distanceKm,
          formattedDistance: formatDistanceKm(distanceKm),
        });
      }
    }

    nearbyList.sort((a, b) => a.distanceKm - b.distanceKm);
    return nearbyList.slice(0, limit);
  }

  private readonly dbOverride?: any;

  constructor(dbOverride?: any) {
    this.dbOverride = dbOverride;
  }

  async create(data: Omit<Place, 'id' | 'createdAt' | 'updatedAt'>): Promise<Place> {
    const db = this.dbOverride ?? requirePostgresDb('Place');

    const resolvedPrecision = resolvePlaceCoordinatePrecisionStatus(data.coordinatePrecisionStatus);
    const hasNonDefaultPrecision =
      data.coordinatePrecisionStatus !== undefined &&
      resolvedPrecision !== 'UNVERIFIED_LEGACY_COORDINATE';

    const baseValues = {
      name: data.name,
      category: data.category,
      categoryDisplay: data.categoryDisplay || PLACE_CATEGORY_REGISTRY[data.category]?.label || data.category,
      latitude: data.latitude.toString(),
      longitude: data.longitude.toString(),
      address: data.address,
      locality: data.locality,
      city: data.city,
      isVerified: data.isVerified ?? false,
    };

    const post0017Values = {
      ...baseValues,
      corridor: data.corridor ?? null,
      operationalStatus: data.operationalStatus ?? 'OPERATIONAL',
      importanceTier: data.importanceTier ?? 'PRIMARY',
      sourceProvider: data.sourceProvider ?? 'LEGACY_SEED',
      externalProviderId: data.externalProviderId ?? null,
      lastVerifiedAt: data.lastVerifiedAt ? new Date(data.lastVerifiedAt) : null,
      dataProvenance: data.dataProvenance ?? null,
    };

    const fullValues = {
      ...post0017Values,
      coordinatePrecisionStatus: resolvedPrecision,
    };

    try {
      const [row] = await db
        .insert(places)
        .values(fullValues as any)
        .returning();
      return this.mapRowToEntity(row);
    } catch (err) {
      if (isMissing0018PlaceColumnError(err)) {
        if (hasNonDefaultPrecision) {
          const migErr = new Error(
            `Cannot persist coordinate_precision_status '${resolvedPrecision}' until Migration 0018 (0018_poi_coordinate_precision_governance.sql) is applied.`
          ) as Error & { code?: string };
          migErr.code = 'MIGRATION_0018_REQUIRED';
          throw migErr;
        }
        const [row] = await db
          .insert(places)
          .values(post0017Values as any)
          .returning(post0017PlaceSelect);
        return this.mapRowToEntity(row);
      }
      if (!isMissing0017PlaceColumnError(err)) throw err;
      if (hasNonDefaultPrecision) {
        const migErr = new Error(
          `Cannot persist coordinate_precision_status '${resolvedPrecision}' until Migration 0018 (0018_poi_coordinate_precision_governance.sql) is applied.`
        ) as Error & { code?: string };
        migErr.code = 'MIGRATION_0018_REQUIRED';
        throw migErr;
      }
      const [row] = await db
        .insert(places)
        .values(baseValues as any)
        .returning(legacyPlaceSelect);
      return this.mapRowToEntity(row);
    }
  }

  async update(
    id: string,
    patch: Partial<
      Pick<
        Place,
        | 'name'
        | 'category'
        | 'categoryDisplay'
        | 'latitude'
        | 'longitude'
        | 'address'
        | 'locality'
        | 'corridor'
        | 'city'
        | 'isVerified'
        | 'operationalStatus'
        | 'importanceTier'
        | 'sourceProvider'
        | 'externalProviderId'
        | 'lastVerifiedAt'
        | 'dataProvenance'
        | 'coordinatePrecisionStatus'
      >
    >
  ): Promise<Place | null> {
    const db = requirePostgresDb('Place');
    const baseValues: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (patch.name !== undefined) baseValues.name = patch.name;
    if (patch.category !== undefined) {
      baseValues.category = patch.category;
      baseValues.categoryDisplay =
        patch.categoryDisplay || PLACE_CATEGORY_REGISTRY[patch.category]?.label || patch.category;
    } else if (patch.categoryDisplay !== undefined) {
      baseValues.categoryDisplay = patch.categoryDisplay;
    }
    if (patch.latitude !== undefined) baseValues.latitude = patch.latitude.toString();
    if (patch.longitude !== undefined) baseValues.longitude = patch.longitude.toString();
    if (patch.address !== undefined) baseValues.address = patch.address;
    if (patch.locality !== undefined) baseValues.locality = patch.locality;
    if (patch.city !== undefined) baseValues.city = patch.city;
    if (patch.isVerified !== undefined) baseValues.isVerified = patch.isVerified;

    const post0017Values: Record<string, unknown> = { ...baseValues };
    if (patch.corridor !== undefined) post0017Values.corridor = patch.corridor;
    if (patch.operationalStatus !== undefined) post0017Values.operationalStatus = patch.operationalStatus;
    if (patch.importanceTier !== undefined) post0017Values.importanceTier = patch.importanceTier;
    if (patch.sourceProvider !== undefined) post0017Values.sourceProvider = patch.sourceProvider;
    if (patch.externalProviderId !== undefined) post0017Values.externalProviderId = patch.externalProviderId;
    if (patch.lastVerifiedAt !== undefined) {
      post0017Values.lastVerifiedAt = patch.lastVerifiedAt ? new Date(patch.lastVerifiedAt) : null;
    }
    if (patch.dataProvenance !== undefined) post0017Values.dataProvenance = patch.dataProvenance;

    const fullValues: Record<string, unknown> = { ...post0017Values };
    if (patch.coordinatePrecisionStatus !== undefined) {
      fullValues.coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
        patch.coordinatePrecisionStatus
      );
    }

    try {
      const [row] = await db
        .update(places)
        .set(fullValues)
        .where(eq(places.id, id))
        .returning();
      return row ? this.mapRowToEntity(row) : null;
    } catch (err) {
      if (isMissing0018PlaceColumnError(err)) {
        if (patch.coordinatePrecisionStatus !== undefined) {
          const migErr = new Error(
            'Cannot persist coordinate_precision_status until Migration 0018 (0018_poi_coordinate_precision_governance.sql) is applied.'
          ) as Error & { code?: string };
          migErr.code = 'MIGRATION_0018_REQUIRED';
          throw migErr;
        }
        const [row] = await db
          .update(places)
          .set(post0017Values)
          .where(eq(places.id, id))
          .returning(post0017PlaceSelect);
        return row ? this.mapRowToEntity(row) : null;
      }
      if (!isMissing0017PlaceColumnError(err)) throw err;
      const [row] = await db
        .update(places)
        .set(baseValues)
        .where(eq(places.id, id))
        .returning(legacyPlaceSelect);
      return row ? this.mapRowToEntity(row) : null;
    }
  }

  private mapRowToEntity(row: any): Place {
    const category = row.category as PlaceCategory;
    return enrichPlaceGovernance({
      id: row.id,
      name: row.name,
      category,
      categoryDisplay: row.categoryDisplay || PLACE_CATEGORY_REGISTRY[category]?.label || row.category,
      latitude: parseFloat(row.latitude),
      longitude: parseFloat(row.longitude),
      address: row.address ?? undefined,
      locality: row.locality ?? undefined,
      corridor: row.corridor ?? undefined,
      city: row.city,
      isVerified: Boolean(row.isVerified),
      operationalStatus: normalizePlaceOperationalStatus(row.operationalStatus),
      importanceTier: normalizePlaceImportanceTier(row.importanceTier),
      sourceProvider: normalizePlaceSourceProvider(row.sourceProvider),
      externalProviderId: row.externalProviderId ?? null,
      lastVerifiedAt: row.lastVerifiedAt ? new Date(row.lastVerifiedAt) : null,
      dataProvenance: row.dataProvenance ?? null,
      coordinatePrecisionStatus: normalizePlaceCoordinatePrecisionStatus(row.coordinatePrecisionStatus),
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    });
  }
}
