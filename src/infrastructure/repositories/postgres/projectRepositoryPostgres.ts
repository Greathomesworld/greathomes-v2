import { eq, and, or, asc, desc, inArray, isNull, isNotNull, sql } from 'drizzle-orm';
import {
  requirePostgresDb,
  SchemaMigrationPendingError,
  isSchemaMigrationPendingError,
  type DbClient,
} from '@/src/lib/persistenceGuard';
import {
  projects,
  projectConfigurations,
  projectConfigurationAvailabilities,
  projectRera,
  projectMedia,
  amenities,
  projectAmenities,
  resaleListingAmenities,
  rentalListingAmenities,
  projectFaqs,
  projectSeo,
  developerSeo,
  developerMedia,
  staffUsers,
} from '@/src/db/schema';
import type {
  ConfigurationAvailabilityStatus,
  ProjectConfigurationAvailability,
} from '@/src/domain/projects/dto/newBookingDto';
import type { UpsertConfigurationAvailabilityInput } from '@/src/domain/projects/repositories/newBookingRepository';
import {
  Project,
  ProjectConfiguration,
  ProjectMedia,
  ProjectRera,
  Amenity,
  ProjectFaq,
} from '@/src/domain/projects/entities';
import {
  deserializeBhkFromDb,
  parseConfigurationTypology,
  serializeBhkForDb,
} from '@/src/domain/projects/typology';
import { DeveloperMedia } from '@/src/domain/developers/media';
import { DeveloperMediaRepository } from '@/src/domain/repositories/developerRepository';

export interface ProjectSeo {
  id: string;
  projectId: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  canonicalUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeveloperSeo {
  id: string;
  developerId: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  canonicalUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

import {
  ProjectRepository,
  ProjectFilterOptions,
  ProjectEnquiryContext,
  ProjectConfigurationRepository,
  ProjectMediaRepository,
  ProjectReraRepository,
  AmenityRepository,
  ProjectFaqRepository,
  ProjectSeoRepository,
} from '@/src/domain/repositories/projectRepository';

const isUuid = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

function isMissingColumnError(err: unknown, columnName: string): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as any).message || '');
  const causeMsg = String((err as any).cause?.message || '');
  const code = (err as any).code || (err as any).cause?.code;
  return (
    (code === '42703' || msg.includes(columnName) || causeMsg.includes(columnName)) &&
    (msg.includes(columnName) || causeMsg.includes(columnName))
  );
}

function isMissingPriceOnRequestColumnError(err: unknown): boolean {
  return isMissingColumnError(err, 'price_on_request');
}

const PRE_0017_PROJECT_COLUMNS = [
  'address',
  'coordinate_source',
  'coordinate_verification_status',
  'coordinate_verified_at',
  'coordinate_verified_by',
  'coordinate_notes',
  'coordinate_evidence_url',
] as const;

function isMissing0017ProjectColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as any).code || (err as any).cause?.code;
  const msg = `${String((err as any).message || '')} ${String((err as any).cause?.message || '')}`;
  const mentionsColumn = PRE_0017_PROJECT_COLUMNS.some((col) => msg.includes(col));
  if (mentionsColumn) return true;
  // Also handle generic PostgreSQL undefined_column (42703) when schema lags behind Drizzle definitions
  return code === '42703';
}

function isMissingProjectSchemaColumnError(err: unknown): boolean {
  return isMissingPriceOnRequestColumnError(err) || isMissing0017ProjectColumnError(err);
}

function strip0017ProjectFields(payload: Record<string, any>): void {
  delete payload.address;
  delete payload.coordinateSource;
  delete payload.coordinateVerificationStatus;
  delete payload.coordinateVerifiedAt;
  delete payload.coordinateVerifiedBy;
  delete payload.coordinateNotes;
  delete payload.coordinateEvidenceUrl;
}

function isMissingTypologyColumnError(err: unknown): boolean {
  return isMissingColumnError(err, 'typology');
}

function isMissingConfigSchemaColumnError(err: unknown): boolean {
  return isMissingPriceOnRequestColumnError(err) || isMissingTypologyColumnError(err);
}

function isIntegerSyntaxErrorForFractionalBhk(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as any).code || (err as any).cause?.code;
  const msg = String((err as any).message || '');
  const causeMsg = String((err as any).cause?.message || '');
  const combined = `${msg} ${causeMsg}`.toLowerCase();
  return (
    code === '22P02' &&
    (combined.includes('invalid input syntax for type integer') || combined.includes('integer'))
  );
}

export function translatePhase3ConfigWriteError(err: unknown): Error {
  if (isSchemaMigrationPendingError(err)) {
    return err;
  }
  if (isMissingTypologyColumnError(err)) {
    return new SchemaMigrationPendingError(
      'Configuration save blocked: database is missing the Phase 3 project_configurations.typology column. Apply migration 0014_structured_typology_architecture before creating or editing configurations.'
    );
  }
  if (isIntegerSyntaxErrorForFractionalBhk(err)) {
    return new SchemaMigrationPendingError(
      'Configuration save blocked: database project_configurations.bedroom_count is still an integer column and cannot store fractional BHK values. Apply migration 0014_structured_typology_architecture first.'
    );
  }
  if (isMissingPriceOnRequestColumnError(err)) {
    return new SchemaMigrationPendingError(
      'Configuration save blocked: database is missing required project_configurations.price_on_request column. Apply pending database migrations before saving configurations.',
      '0006_price_on_request'
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

const PHASE3_WRITE_SCHEMA_CACHE_KEY = '__ghPhase3ConfigWriteSchemaReady';

export function resetPhase3ConfigWriteSchemaCacheForTesting(): void {
  const store = globalThis as unknown as Record<string, unknown>;
  delete store[PHASE3_WRITE_SCHEMA_CACHE_KEY];
}

export async function assertPhase3ConfigWriteSchemaReady(db: DbClient): Promise<void> {
  const store = globalThis as unknown as Record<string, unknown>;
  if (store[PHASE3_WRITE_SCHEMA_CACHE_KEY] === true) {
    return;
  }

  const res = await db.execute(sql`
    SELECT column_name, data_type, numeric_precision, numeric_scale
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_configurations'
      AND column_name IN ('bedroom_count', 'typology', 'price_on_request')
  `);

  const rows: Array<{
    column_name?: string;
    data_type?: string;
    numeric_precision?: number | string | null;
    numeric_scale?: number | string | null;
  }> = Array.isArray(res)
    ? (res as any)
    : Array.isArray((res as any)?.rows)
      ? (res as any).rows
      : [];

  const typologyCol = rows.find((r) => r.column_name === 'typology');
  const bedroomCol = rows.find((r) => r.column_name === 'bedroom_count');
  const porCol = rows.find((r) => r.column_name === 'price_on_request');

  const missingOrLegacy: string[] = [];
  if (!typologyCol) {
    missingOrLegacy.push('project_configurations.typology column is missing');
  }
  if (
    !bedroomCol ||
    bedroomCol.data_type !== 'numeric' ||
    Number(bedroomCol.numeric_precision) < 4 ||
    Number(bedroomCol.numeric_scale) < 1
  ) {
    const foundType = bedroomCol
      ? `${bedroomCol.data_type}${bedroomCol.numeric_precision != null ? `(${bedroomCol.numeric_precision},${bedroomCol.numeric_scale ?? 0})` : ''}`
      : 'missing';
    missingOrLegacy.push(`project_configurations.bedroom_count must be numeric(4,1) (found ${foundType})`);
  }
  if (!porCol) {
    missingOrLegacy.push('project_configurations.price_on_request column is missing');
  }

  if (missingOrLegacy.length > 0) {
    throw new SchemaMigrationPendingError(
      `Configuration writes are temporarily disabled until Phase 3 database migration 0014_structured_typology_architecture is applied (${missingOrLegacy.join('; ')}).`
    );
  }

  // Only cache positive readiness; unmigrated databases are re-checked so writes work immediately after migration.
  store[PHASE3_WRITE_SCHEMA_CACHE_KEY] = true;
}

const legacyProjectSelect = {
  id: projects.id,
  developerId: projects.developerId,
  locationId: projects.locationId,
  name: projects.name,
  slug: projects.slug,
  shortDescription: projects.shortDescription,
  description: projects.description,
  status: projects.status,
  lifecycleStatus: projects.lifecycleStatus,
  propertyType: projects.propertyType,
  startingPrice: projects.startingPrice,
  projectArea: projects.projectArea,
  towerCount: projects.towerCount,
  totalUnits: projects.totalUnits,
  floors: projects.floors,
  possession: projects.possession,
  latitude: projects.latitude,
  longitude: projects.longitude,
  featured: projects.featured,
  isPublished: projects.isPublished,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
};

const projectSelectWithout0017 = {
  ...legacyProjectSelect,
  priceOnRequest: projects.priceOnRequest,
};

const legacyConfigurationSelectWithoutTypology = {
  id: projectConfigurations.id,
  projectId: projectConfigurations.projectId,
  name: projectConfigurations.name,
  bedroomCount: projectConfigurations.bedroomCount,
  carpetArea: projectConfigurations.carpetArea,
  builtUpArea: projectConfigurations.builtUpArea,
  superBuiltUpArea: projectConfigurations.superBuiltUpArea,
  price: projectConfigurations.price,
  priceBasis: projectConfigurations.priceBasis,
  priceOnRequest: projectConfigurations.priceOnRequest,
  floorPlanMediaId: projectConfigurations.floorPlanMediaId,
  createdAt: projectConfigurations.createdAt,
  updatedAt: projectConfigurations.updatedAt,
};

const legacyConfigurationSelect = {
  id: projectConfigurations.id,
  projectId: projectConfigurations.projectId,
  name: projectConfigurations.name,
  bedroomCount: projectConfigurations.bedroomCount,
  carpetArea: projectConfigurations.carpetArea,
  builtUpArea: projectConfigurations.builtUpArea,
  superBuiltUpArea: projectConfigurations.superBuiltUpArea,
  price: projectConfigurations.price,
  priceBasis: projectConfigurations.priceBasis,
  floorPlanMediaId: projectConfigurations.floorPlanMediaId,
  createdAt: projectConfigurations.createdAt,
  updatedAt: projectConfigurations.updatedAt,
};

export class ProjectRepositoryPostgres implements ProjectRepository {
  async create(data: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>): Promise<Project> {
    const db = requirePostgresDb('Project');

    const baseValues: Record<string, any> = {
      developerId: data.developerId,
      locationId: data.locationId,
      name: data.name,
      slug: data.slug,
      shortDescription: data.shortDescription,
      description: data.description,
      status: data.status as any,
      lifecycleStatus: (data.lifecycleStatus as any) || 'PUBLISHED',
      propertyType: data.propertyType as any,
      startingPrice: data.startingPrice ? data.startingPrice.toString() : null,
      priceOnRequest: Boolean(data.priceOnRequest),
      projectArea: data.projectArea ?? null,
      towerCount: data.towerCount ?? null,
      totalUnits: data.totalUnits ?? null,
      floors: data.floors ?? null,
      possession: data.possession ?? null,
      latitude: data.latitude !== undefined && data.latitude !== null ? data.latitude.toString() : null,
      longitude: data.longitude !== undefined && data.longitude !== null ? data.longitude.toString() : null,
      address: data.address ?? null,
      coordinateSource: data.coordinateSource ?? (data.latitude != null && data.longitude != null ? 'PROJECT' : 'NONE'),
      coordinateVerificationStatus: data.coordinateVerificationStatus ?? 'LOCATION_PENDING',
      coordinateVerifiedAt: data.coordinateVerifiedAt ? new Date(data.coordinateVerifiedAt) : null,
      coordinateVerifiedBy: data.coordinateVerifiedBy ?? null,
      coordinateNotes: data.coordinateNotes ?? null,
      featured: data.featured ?? false,
      isPublished: data.isPublished ?? true,
    };

    try {
      const [row] = await db
        .insert(projects)
        .values(baseValues as any)
        .returning();
      return this.mapRowToEntity(row);
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      strip0017ProjectFields(baseValues);
      try {
        const [row] = await db
          .insert(projects)
          .values(baseValues as any)
          .returning(projectSelectWithout0017);
        return this.mapRowToEntity(row);
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        delete baseValues.priceOnRequest;
        const [row] = await db
          .insert(projects)
          .values(baseValues as any)
          .returning(legacyProjectSelect);
        return this.mapRowToEntity({ ...row, priceOnRequest: Boolean(data.priceOnRequest) });
      }
    }
  }

  async findById(id: string): Promise<Project | null> {
    if (!isUuid(id)) return null;

    const db = requirePostgresDb('Project');

    try {
      const rows = await db.select().from(projects).where(eq(projects.id, id));
      if (rows.length === 0) return null;
      return this.mapRowToEntity(rows[0]);
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        const rows = await db.select(projectSelectWithout0017).from(projects).where(eq(projects.id, id));
        if (rows.length === 0) return null;
        return this.mapRowToEntity(rows[0]);
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        const rows = await db.select(legacyProjectSelect).from(projects).where(eq(projects.id, id));
        if (rows.length === 0) return null;
        return this.mapRowToEntity(rows[0]);
      }
    }
  }

  async findByIds(ids: string[]): Promise<Project[]> {
    const validIds = Array.from(new Set(ids.filter(isUuid)));
    if (validIds.length === 0) return [];

    const db = requirePostgresDb('Project');

    try {
      const rows = await db.select().from(projects).where(inArray(projects.id, validIds));
      return rows.map(r => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        const rows = await db.select(projectSelectWithout0017).from(projects).where(inArray(projects.id, validIds));
        return rows.map(r => this.mapRowToEntity(r));
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        const rows = await db.select(legacyProjectSelect).from(projects).where(inArray(projects.id, validIds));
        return rows.map(r => this.mapRowToEntity(r));
      }
    }
  }

  async findBySlug(slug: string): Promise<Project | null> {
    const db = requirePostgresDb('Project');

    try {
      const rows = await db
        .select()
        .from(projects)
        .where(sql`LOWER(${projects.slug}) = LOWER(${slug})`);
      if (rows.length === 0) return null;
      return this.mapRowToEntity(rows[0]);
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        const rows = await db
          .select(projectSelectWithout0017)
          .from(projects)
          .where(sql`LOWER(${projects.slug}) = LOWER(${slug})`);
        if (rows.length === 0) return null;
        return this.mapRowToEntity(rows[0]);
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        const rows = await db
          .select(legacyProjectSelect)
          .from(projects)
          .where(sql`LOWER(${projects.slug}) = LOWER(${slug})`);
        if (rows.length === 0) return null;
        return this.mapRowToEntity(rows[0]);
      }
    }
  }

  /**
   * Lightweight single-query project lookup for lead/enquiry context resolution.
   * Executes a single parameterized `projects LEFT JOIN locations` query (with scalar
   * pricing aggregation and optional selected configuration join) instead of full
   * 11-query project DTO hydration.
   */
  async findEnquiryContext(params: {
    id?: string;
    slug?: string;
    configurationId?: string | null;
  }): Promise<ProjectEnquiryContext | null> {
    const hasId = Boolean(params.id && params.id.trim());
    const hasSlug = Boolean(params.slug && params.slug.trim());
    if (!hasId && !hasSlug) return null;

    if (hasId && !isUuid(params.id!.trim())) {
      return null;
    }

    const db = requirePostgresDb('Project');
    const targetId = hasId ? params.id!.trim() : null;
    const targetSlug = !hasId && hasSlug ? params.slug!.trim() : null;
    const rawConfigId = params.configurationId?.trim() || null;
    const validConfigId = rawConfigId && isUuid(rawConfigId) ? rawConfigId : null;

    const whereCondition = targetId
      ? sql`p.id = ${targetId}::uuid`
      : sql`LOWER(p.slug) = LOWER(${targetSlug})`;

    const runQuery = async (includePriceOnRequest: boolean) => {
      if (includePriceOnRequest) {
        const configJoin = validConfigId
          ? sql`LEFT JOIN project_configurations sel_c ON sel_c.id = ${validConfigId}::uuid AND sel_c.project_id = p.id`
          : sql``;
        const configColumns = validConfigId
          ? sql`,
            sel_c.id AS selected_config_id,
            sel_c.name AS selected_config_name,
            sel_c.bedroom_count AS selected_config_bedroom_count,
            sel_c.price AS selected_config_price,
            sel_c.price_on_request AS selected_config_price_on_request`
          : sql``;

        return await db.execute(sql`
          SELECT
            p.id,
            p.slug,
            p.name,
            p.property_type,
            p.starting_price,
            p.price_on_request,
            p.lifecycle_status,
            p.is_published,
            l.name AS location_name,
            (SELECT COUNT(*)::int FROM project_configurations pc WHERE pc.project_id = p.id) AS config_count,
            (SELECT MIN(pc.price) FROM project_configurations pc WHERE pc.project_id = p.id AND pc.price_on_request = false AND pc.price > 0) AS min_visible_config_price
            ${configColumns}
          FROM projects p
          LEFT JOIN locations l ON l.id = p.location_id
          ${configJoin}
          WHERE ${whereCondition}
          LIMIT 1
        `);
      }

      const legacyConfigJoin = validConfigId
        ? sql`LEFT JOIN project_configurations sel_c ON sel_c.id = ${validConfigId}::uuid AND sel_c.project_id = p.id`
        : sql``;
      const legacyConfigColumns = validConfigId
        ? sql`,
          sel_c.id AS selected_config_id,
          sel_c.name AS selected_config_name,
          sel_c.bedroom_count AS selected_config_bedroom_count,
          sel_c.price AS selected_config_price,
          false AS selected_config_price_on_request`
        : sql``;

      return await db.execute(sql`
        SELECT
          p.id,
          p.slug,
          p.name,
          p.property_type,
          p.starting_price,
          false AS price_on_request,
          p.lifecycle_status,
          p.is_published,
          l.name AS location_name,
          (SELECT COUNT(*)::int FROM project_configurations pc WHERE pc.project_id = p.id) AS config_count,
          (SELECT MIN(pc.price) FROM project_configurations pc WHERE pc.project_id = p.id AND pc.price > 0) AS min_visible_config_price
          ${legacyConfigColumns}
        FROM projects p
        LEFT JOIN locations l ON l.id = p.location_id
        ${legacyConfigJoin}
        WHERE ${whereCondition}
        LIMIT 1
      `);
    };

    let res: any;
    try {
      res = await runQuery(true);
    } catch (err) {
      if (!isMissingPriceOnRequestColumnError(err)) throw err;
      res = await runQuery(false);
    }

    const rows: any[] = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
    if (rows.length === 0) return null;
    const row = rows[0];

    const projectPriceOnRequest = Boolean(row.price_on_request);
    const configCount = Number(row.config_count ?? 0);
    const rawMinConfigPrice =
      row.min_visible_config_price !== null && row.min_visible_config_price !== undefined
        ? Number(row.min_visible_config_price)
        : null;
    const rawProjectStartingPrice =
      row.starting_price !== null && row.starting_price !== undefined
        ? Number(row.starting_price)
        : null;

    // Enforce exact deriveProjectPricingSummary visibility rules:
    // 1. Project-level priceOnRequest hides all public pricing.
    // 2. If configurations exist, use min visible config price (never fall back to project.starting_price if all are PoR).
    // 3. If no configurations exist, fall back to project.starting_price when positive.
    let resolvedStartingPrice: number | null = null;
    if (!projectPriceOnRequest) {
      if (configCount > 0) {
        resolvedStartingPrice =
          rawMinConfigPrice !== null && Number.isFinite(rawMinConfigPrice) && rawMinConfigPrice > 0
            ? Math.round(rawMinConfigPrice)
            : null;
      } else if (
        rawProjectStartingPrice !== null &&
        Number.isFinite(rawProjectStartingPrice) &&
        rawProjectStartingPrice > 0
      ) {
        resolvedStartingPrice = Math.round(rawProjectStartingPrice);
      }
    }

    const selectedConfiguration = row.selected_config_id
      ? {
          id: String(row.selected_config_id),
          name: String(row.selected_config_name || ''),
          bedroomCount: deserializeBhkFromDb(row.selected_config_bedroom_count),
          price: Number(row.selected_config_price ?? 0),
          priceOnRequest: Boolean(row.selected_config_price_on_request),
        }
      : null;

    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      locationName: row.location_name ? String(row.location_name) : null,
      propertyType: String(row.property_type),
      startingPrice: resolvedStartingPrice,
      priceOnRequest: projectPriceOnRequest,
      lifecycleStatus: String(row.lifecycle_status || (row.is_published === false ? 'DRAFT' : 'PUBLISHED')),
      isPublished: Boolean(row.is_published),
      selectedConfiguration,
    };
  }

  async findAll(): Promise<Project[]> {
    return this.list();
  }

  async list(filter?: ProjectFilterOptions): Promise<Project[]> {
    const db = requirePostgresDb('Project');

    const conditions = [];
    if (filter?.status) {
      conditions.push(eq(projects.status, filter.status as any));
    }
    if (filter?.lifecycleStatus) {
      conditions.push(eq(projects.lifecycleStatus, filter.lifecycleStatus as any));
    }
    if (filter?.developerId) {
      if (!isUuid(filter.developerId)) return [];
      conditions.push(eq(projects.developerId, filter.developerId));
    }
    if (filter?.locationId) {
      if (!isUuid(filter.locationId)) return [];
      conditions.push(eq(projects.locationId, filter.locationId));
    }
    if (filter?.propertyType) {
      conditions.push(eq(projects.propertyType, filter.propertyType as any));
    }
    if (filter?.featured !== undefined) {
      conditions.push(eq(projects.featured, filter.featured));
    }
    if (filter?.isPublished !== undefined) {
      conditions.push(eq(projects.isPublished, filter.isPublished));
    }

    try {
      const rows = conditions.length > 0
        ? await db.select().from(projects).where(and(...conditions))
        : await db.select().from(projects);
      return rows.map(r => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        const rows = conditions.length > 0
          ? await db.select(projectSelectWithout0017).from(projects).where(and(...conditions))
          : await db.select(projectSelectWithout0017).from(projects);
        return rows.map(r => this.mapRowToEntity(r));
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        const rows = conditions.length > 0
          ? await db.select(legacyProjectSelect).from(projects).where(and(...conditions))
          : await db.select(legacyProjectSelect).from(projects);
        return rows.map(r => this.mapRowToEntity(r));
      }
    }
  }

  async findPublishedForNearby(params: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    fallbackLocationIds: string[];
  }): Promise<Project[]> {
    const db = requirePostgresDb('Project');
    const validLocIds = Array.from(new Set((params.fallbackLocationIds || []).filter(isUuid)));

    const coordBox = and(
      isNotNull(projects.latitude),
      isNotNull(projects.longitude),
      sql`CAST(${projects.latitude} AS double precision) >= ${params.minLat}`,
      sql`CAST(${projects.latitude} AS double precision) <= ${params.maxLat}`,
      sql`CAST(${projects.longitude} AS double precision) >= ${params.minLng}`,
      sql`CAST(${projects.longitude} AS double precision) <= ${params.maxLng}`
    );

    const geoCondition =
      validLocIds.length > 0
        ? or(
            coordBox,
            and(
              or(isNull(projects.latitude), isNull(projects.longitude)),
              inArray(projects.locationId, validLocIds)
            )
          )
        : coordBox;

    const whereExpr = and(
      eq(projects.lifecycleStatus, 'PUBLISHED'),
      eq(projects.isPublished, true),
      geoCondition
    );

    try {
      const rows = await db.select().from(projects).where(whereExpr);
      return rows.map((r) => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        const rows = await db.select(projectSelectWithout0017).from(projects).where(whereExpr);
        return rows.map((r) => this.mapRowToEntity(r));
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        const rows = await db.select(legacyProjectSelect).from(projects).where(whereExpr);
        return rows.map((r) => this.mapRowToEntity(r));
      }
    }
  }

  async findByDeveloperId(developerId: string): Promise<Project[]> {
    return this.findByDeveloperIds([developerId]);
  }

  async findByDeveloperIds(developerIds: string[]): Promise<Project[]> {
    const validIds = Array.from(new Set(developerIds.filter(isUuid)));
    if (validIds.length === 0) return [];

    const db = requirePostgresDb('Project');

    let rows: Array<{ project: any; reraStatus: any; reraRegistrationNumber: string | null }>;
    try {
      rows = await db
        .select({
          project: projects,
          reraStatus: projectRera.status,
          reraRegistrationNumber: projectRera.registrationNumber,
        })
        .from(projects)
        .leftJoin(projectRera, eq(projectRera.projectId, projects.id))
        .where(inArray(projects.developerId, validIds));
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      try {
        rows = await db
          .select({
            project: projectSelectWithout0017,
            reraStatus: projectRera.status,
            reraRegistrationNumber: projectRera.registrationNumber,
          })
          .from(projects)
          .leftJoin(projectRera, eq(projectRera.projectId, projects.id))
          .where(inArray(projects.developerId, validIds));
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        rows = await db
          .select({
            project: legacyProjectSelect,
            reraStatus: projectRera.status,
            reraRegistrationNumber: projectRera.registrationNumber,
          })
          .from(projects)
          .leftJoin(projectRera, eq(projectRera.projectId, projects.id))
          .where(inArray(projects.developerId, validIds));
      }
    }

    const byProjectId = new Map<string, Project>();
    for (const row of rows) {
      if (!byProjectId.has(row.project.id)) {
        const entity = this.mapRowToEntity(row.project);
        if (row.reraStatus) {
          entity.reraStatus = row.reraStatus as any;
        }
        if (row.reraRegistrationNumber) {
          entity.reraRegistrationNumber = row.reraRegistrationNumber;
        }
        byProjectId.set(row.project.id, entity);
      }
    }
    return Array.from(byProjectId.values());
  }

  async findByLocationId(locationId: string): Promise<Project[]> {
    return this.list({ locationId });
  }

  async update(id: string, data: Partial<Project>): Promise<Project | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: Record<string, any> = {
      updatedAt: new Date(),
    };

    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.slug !== undefined) updatePayload.slug = data.slug;
    if (data.developerId !== undefined) updatePayload.developerId = data.developerId;
    if (data.locationId !== undefined) updatePayload.locationId = data.locationId;
    if (data.shortDescription !== undefined) updatePayload.shortDescription = data.shortDescription;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.status !== undefined) updatePayload.status = data.status;
    if (data.lifecycleStatus !== undefined) updatePayload.lifecycleStatus = data.lifecycleStatus;
    if (data.propertyType !== undefined) updatePayload.propertyType = data.propertyType;
    if (data.startingPrice !== undefined) updatePayload.startingPrice = data.startingPrice ? data.startingPrice.toString() : null;
    if (data.priceOnRequest !== undefined) updatePayload.priceOnRequest = Boolean(data.priceOnRequest);
    if (data.projectArea !== undefined) updatePayload.projectArea = data.projectArea;
    if (data.towerCount !== undefined) updatePayload.towerCount = data.towerCount;
    if (data.totalUnits !== undefined) updatePayload.totalUnits = data.totalUnits;
    if (data.floors !== undefined) updatePayload.floors = data.floors;
    if (data.possession !== undefined) updatePayload.possession = data.possession;
    if (data.latitude !== undefined) updatePayload.latitude = data.latitude !== null ? data.latitude.toString() : null;
    if (data.longitude !== undefined) updatePayload.longitude = data.longitude !== null ? data.longitude.toString() : null;
    if (data.address !== undefined) updatePayload.address = data.address;
    if (data.coordinateSource !== undefined) updatePayload.coordinateSource = data.coordinateSource;
    if (data.coordinateVerificationStatus !== undefined) {
      updatePayload.coordinateVerificationStatus = data.coordinateVerificationStatus;
    }
    if (data.coordinateVerifiedAt !== undefined) {
      updatePayload.coordinateVerifiedAt = data.coordinateVerifiedAt ? new Date(data.coordinateVerifiedAt) : null;
    }
    if (data.coordinateVerifiedBy !== undefined) updatePayload.coordinateVerifiedBy = data.coordinateVerifiedBy;
    if (data.coordinateNotes !== undefined) updatePayload.coordinateNotes = data.coordinateNotes;
    if (data.coordinateEvidenceUrl !== undefined) updatePayload.coordinateEvidenceUrl = data.coordinateEvidenceUrl;
    if (data.featured !== undefined) updatePayload.featured = data.featured;
    if (data.isPublished !== undefined) updatePayload.isPublished = data.isPublished;

    try {
      const [row] = await db
        .update(projects)
        .set(updatePayload)
        .where(eq(projects.id, id))
        .returning();

      if (!row) return null;
      return this.mapRowToEntity(row);
    } catch (err) {
      if (!isMissingProjectSchemaColumnError(err)) throw err;
      strip0017ProjectFields(updatePayload);
      try {
        const [row] = await db
          .update(projects)
          .set(updatePayload)
          .where(eq(projects.id, id))
          .returning(projectSelectWithout0017);

        if (!row) return null;
        return this.mapRowToEntity(row);
      } catch (innerErr) {
        if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        delete updatePayload.priceOnRequest;
        const [row] = await db
          .update(projects)
          .set(updatePayload)
          .where(eq(projects.id, id))
          .returning(legacyProjectSelect);

        if (!row) return null;
        return this.mapRowToEntity({ ...row, priceOnRequest: Boolean(data.priceOnRequest) });
      }
    }
  }

  /**
   * Strict writer for Admin Project Pin Verification.
   * Unlike generic `update()`, this NEVER silently strips 0017 coordinate provenance columns.
   * If the database has not yet applied migration 0017, it throws SchemaMigrationPendingError
   * so admins receive an honest 409/503 error instead of a false "verified" confirmation.
   */
  async updateProjectPinStrict(id: string, data: Partial<Project>): Promise<Project | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: Record<string, any> = {
      updatedAt: new Date(),
    };
    if (data.latitude !== undefined) {
      updatePayload.latitude = data.latitude !== null ? data.latitude.toString() : null;
    }
    if (data.longitude !== undefined) {
      updatePayload.longitude = data.longitude !== null ? data.longitude.toString() : null;
    }
    if (data.address !== undefined) updatePayload.address = data.address;
    if (data.coordinateSource !== undefined) updatePayload.coordinateSource = data.coordinateSource;
    if (data.coordinateVerificationStatus !== undefined) {
      updatePayload.coordinateVerificationStatus = data.coordinateVerificationStatus;
    }
    if (data.coordinateVerifiedAt !== undefined) {
      updatePayload.coordinateVerifiedAt = data.coordinateVerifiedAt
        ? new Date(data.coordinateVerifiedAt)
        : null;
    }
    if (data.coordinateVerifiedBy !== undefined) {
      updatePayload.coordinateVerifiedBy = data.coordinateVerifiedBy;
    }
    if (data.coordinateNotes !== undefined) updatePayload.coordinateNotes = data.coordinateNotes;
    if (data.coordinateEvidenceUrl !== undefined) {
      updatePayload.coordinateEvidenceUrl = data.coordinateEvidenceUrl;
    }

    try {
      const [row] = await db
        .update(projects)
        .set(updatePayload)
        .where(eq(projects.id, id))
        .returning();

      if (!row) return null;
      return this.mapRowToEntity(row);
    } catch (err) {
      if (isMissing0017ProjectColumnError(err)) {
        throw new SchemaMigrationPendingError(
          'Project pin verification requires database migration 0017 (coordinate provenance columns are not yet present in this database). Save aborted to prevent silent provenance loss.',
          '0017_location_connectivity_governance'
        );
      }
      throw err;
    }
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');

    const res = await db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id });
    return res.length > 0;
  }

  private mapRowToEntity(row: any): Project {
    return {
      id: row.id,
      developerId: row.developerId,
      locationId: row.locationId,
      name: row.name,
      slug: row.slug,
      shortDescription: row.shortDescription,
      description: row.description,
      status: row.status,
      lifecycleStatus: row.lifecycleStatus,
      propertyType: row.propertyType,
      startingPrice: row.startingPrice ? parseFloat(row.startingPrice) : undefined,
      priceOnRequest: Boolean(row.priceOnRequest),
      projectArea: row.projectArea ?? null,
      towerCount: row.towerCount !== null && row.towerCount !== undefined ? Number(row.towerCount) : null,
      totalUnits: row.totalUnits !== null && row.totalUnits !== undefined ? Number(row.totalUnits) : null,
      floors: row.floors ?? null,
      possession: row.possession ?? null,
      latitude: row.latitude !== null && row.latitude !== undefined ? parseFloat(row.latitude) : null,
      longitude: row.longitude !== null && row.longitude !== undefined ? parseFloat(row.longitude) : null,
      address: row.address ?? null,
      coordinateSource: row.coordinateSource ?? null,
      coordinateVerificationStatus: row.coordinateVerificationStatus ?? null,
      coordinateVerifiedAt: row.coordinateVerifiedAt ? new Date(row.coordinateVerifiedAt) : null,
      coordinateVerifiedBy: row.coordinateVerifiedBy ?? null,
      coordinateNotes: row.coordinateNotes ?? null,
      coordinateEvidenceUrl: row.coordinateEvidenceUrl ?? null,
      featured: row.featured,
      isPublished: row.isPublished,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }
}

export class ProjectConfigurationRepositoryPostgres implements ProjectConfigurationRepository {
  async findAll(): Promise<ProjectConfiguration[]> {
    const db = requirePostgresDb('Project');
    try {
      const rows = await db.select().from(projectConfigurations);
      return rows.map(r => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingConfigSchemaColumnError(err)) throw err;
      if (isMissingTypologyColumnError(err)) {
        try {
          const rows = await db.select(legacyConfigurationSelectWithoutTypology).from(projectConfigurations);
          return rows.map(r => this.mapRowToEntity(r));
        } catch (innerErr) {
          if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        }
      }
      const rows = await db.select(legacyConfigurationSelect).from(projectConfigurations);
      return rows.map(r => this.mapRowToEntity(r));
    }
  }

  async findByProjectId(projectId: string): Promise<ProjectConfiguration[]> {
    if (!isUuid(projectId)) return [];
    const db = requirePostgresDb('Project');
    try {
      const rows = await db.select().from(projectConfigurations).where(eq(projectConfigurations.projectId, projectId));
      return rows.map(r => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingConfigSchemaColumnError(err)) throw err;
      if (isMissingTypologyColumnError(err)) {
        try {
          const rows = await db
            .select(legacyConfigurationSelectWithoutTypology)
            .from(projectConfigurations)
            .where(eq(projectConfigurations.projectId, projectId));
          return rows.map(r => this.mapRowToEntity(r));
        } catch (innerErr) {
          if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        }
      }
      const rows = await db
        .select(legacyConfigurationSelect)
        .from(projectConfigurations)
        .where(eq(projectConfigurations.projectId, projectId));
      return rows.map(r => this.mapRowToEntity(r));
    }
  }

  async findByProjectIds(projectIds: string[]): Promise<ProjectConfiguration[]> {
    const validIds = Array.from(new Set(projectIds.filter(isUuid)));
    if (validIds.length === 0) return [];
    const db = requirePostgresDb('Project');
    try {
      const rows = await db
        .select()
        .from(projectConfigurations)
        .where(inArray(projectConfigurations.projectId, validIds));
      return rows.map(r => this.mapRowToEntity(r));
    } catch (err) {
      if (!isMissingConfigSchemaColumnError(err)) throw err;
      if (isMissingTypologyColumnError(err)) {
        try {
          const rows = await db
            .select(legacyConfigurationSelectWithoutTypology)
            .from(projectConfigurations)
            .where(inArray(projectConfigurations.projectId, validIds));
          return rows.map(r => this.mapRowToEntity(r));
        } catch (innerErr) {
          if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        }
      }
      const rows = await db
        .select(legacyConfigurationSelect)
        .from(projectConfigurations)
        .where(inArray(projectConfigurations.projectId, validIds));
      return rows.map(r => this.mapRowToEntity(r));
    }
  }

  async findById(id: string): Promise<ProjectConfiguration | null> {
    const db = requirePostgresDb('Project');
    try {
      const rows = await db.select().from(projectConfigurations).where(eq(projectConfigurations.id, id));
      if (rows.length === 0) return null;
      return this.mapRowToEntity(rows[0]);
    } catch (err) {
      if (!isMissingConfigSchemaColumnError(err)) throw err;
      if (isMissingTypologyColumnError(err)) {
        try {
          const rows = await db
            .select(legacyConfigurationSelectWithoutTypology)
            .from(projectConfigurations)
            .where(eq(projectConfigurations.id, id));
          if (rows.length === 0) return null;
          return this.mapRowToEntity(rows[0]);
        } catch (innerErr) {
          if (!isMissingPriceOnRequestColumnError(innerErr)) throw innerErr;
        }
      }
      const rows = await db.select(legacyConfigurationSelect).from(projectConfigurations).where(eq(projectConfigurations.id, id));
      if (rows.length === 0) return null;
      return this.mapRowToEntity(rows[0]);
    }
  }

  async create(data: Omit<ProjectConfiguration, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProjectConfiguration> {
    const db = requirePostgresDb('Project');
    await assertPhase3ConfigWriteSchemaReady(db);

    const baseValues: Record<string, any> = {
      projectId: data.projectId,
      name: data.name,
      bedroomCount: serializeBhkForDb(data.bedroomCount),
      typology: data.typology ?? 'APARTMENT',
      carpetArea: data.carpetArea ? data.carpetArea.toString() : null,
      builtUpArea: data.builtUpArea ? data.builtUpArea.toString() : null,
      superBuiltUpArea: data.superBuiltUpArea ? data.superBuiltUpArea.toString() : null,
      price: data.price ? data.price.toString() : '0',
      priceBasis: data.priceBasis as any,
      priceOnRequest: Boolean(data.priceOnRequest),
      floorPlanMediaId: data.floorPlanMediaId ?? null,
    };

    try {
      const [row] = await db
        .insert(projectConfigurations)
        .values(baseValues as any)
        .returning();

      return this.mapRowToEntity(row);
    } catch (err) {
      throw translatePhase3ConfigWriteError(err);
    }
  }

  async update(id: string, data: Partial<ProjectConfiguration>): Promise<ProjectConfiguration | null> {
    const db = requirePostgresDb('Project');
    await assertPhase3ConfigWriteSchemaReady(db);

    const updatePayload: Record<string, any> = { updatedAt: new Date() };
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.bedroomCount !== undefined) updatePayload.bedroomCount = serializeBhkForDb(data.bedroomCount);
    if (data.typology !== undefined) updatePayload.typology = data.typology;
    if (data.carpetArea !== undefined) updatePayload.carpetArea = data.carpetArea ? data.carpetArea.toString() : null;
    if (data.builtUpArea !== undefined) updatePayload.builtUpArea = data.builtUpArea ? data.builtUpArea.toString() : null;
    if (data.superBuiltUpArea !== undefined) updatePayload.superBuiltUpArea = data.superBuiltUpArea ? data.superBuiltUpArea.toString() : null;
    if (data.price !== undefined) updatePayload.price = data.price ? data.price.toString() : '0';
    if (data.priceBasis !== undefined) updatePayload.priceBasis = data.priceBasis;
    if (data.priceOnRequest !== undefined) updatePayload.priceOnRequest = Boolean(data.priceOnRequest);
    if (data.floorPlanMediaId !== undefined) updatePayload.floorPlanMediaId = data.floorPlanMediaId;

    try {
      const [row] = await db
        .update(projectConfigurations)
        .set(updatePayload)
        .where(eq(projectConfigurations.id, id))
        .returning();

      if (!row) return null;
      return this.mapRowToEntity(row);
    } catch (err) {
      throw translatePhase3ConfigWriteError(err);
    }
  }

  private mapAvailabilityRow(row: {
    availability: typeof projectConfigurationAvailabilities.$inferSelect;
    staffName: string | null;
  }): ProjectConfigurationAvailability {
    const a = row.availability;
    return {
      id: a.id,
      projectId: a.projectId,
      configurationId: a.configurationId,
      availabilityStatus: a.availabilityStatus as ConfigurationAvailabilityStatus,
      availableFrom: a.availableFrom ? new Date(a.availableFrom) : null,
      lastVerifiedAt: new Date(a.lastVerifiedAt),
      updatedByStaffId: a.updatedByStaffId ?? null,
      updatedByStaffName: row.staffName ?? null,
      source: a.source ?? null,
      internalNotes: a.internalNotes ?? null,
      createdAt: new Date(a.createdAt),
      updatedAt: new Date(a.updatedAt),
    };
  }

  async createWithAvailability(
    data: Omit<ProjectConfiguration, 'id' | 'createdAt' | 'updatedAt'>,
    availabilityInput: Omit<UpsertConfigurationAvailabilityInput, 'configurationId'>
  ): Promise<{
    configuration: ProjectConfiguration;
    availability: ProjectConfigurationAvailability;
  }> {
    const db = requirePostgresDb('Project');
    await assertPhase3ConfigWriteSchemaReady(db);

    const baseValues: Record<string, any> = {
      projectId: data.projectId,
      name: data.name,
      bedroomCount: serializeBhkForDb(data.bedroomCount),
      typology: data.typology ?? 'APARTMENT',
      carpetArea: data.carpetArea ? data.carpetArea.toString() : null,
      builtUpArea: data.builtUpArea ? data.builtUpArea.toString() : null,
      superBuiltUpArea: data.superBuiltUpArea ? data.superBuiltUpArea.toString() : null,
      price: data.price ? data.price.toString() : '0',
      priceBasis: data.priceBasis as any,
      priceOnRequest: Boolean(data.priceOnRequest),
      floorPlanMediaId: data.floorPlanMediaId ?? null,
    };

    try {
      return await db.transaction(async (tx) => {
        const [configRow] = await tx
          .insert(projectConfigurations)
          .values(baseValues as any)
          .returning();

        const now = new Date();
        const lastVerifiedAt = availabilityInput.lastVerifiedAt ?? now;
        const avInsertValues = {
          projectId: availabilityInput.projectId,
          configurationId: configRow.id,
          availabilityStatus: availabilityInput.availabilityStatus,
          availableFrom: availabilityInput.availableFrom ?? null,
          lastVerifiedAt,
          updatedByStaffId: availabilityInput.updatedByStaffId ?? null,
          source: availabilityInput.source ?? 'CONFIGURATION_CREATE',
          internalNotes: availabilityInput.internalNotes ?? null,
          createdAt: now,
          updatedAt: now,
        } as unknown as typeof projectConfigurationAvailabilities.$inferInsert;

        const [avRow] = await tx
          .insert(projectConfigurationAvailabilities)
          .values(avInsertValues)
          .returning();

        const hydratedRows = await tx
          .select({
            availability: projectConfigurationAvailabilities,
            staffName: staffUsers.name,
          })
          .from(projectConfigurationAvailabilities)
          .leftJoin(staffUsers, eq(projectConfigurationAvailabilities.updatedByStaffId, staffUsers.id))
          .where(eq(projectConfigurationAvailabilities.id, avRow.id))
          .limit(1);

        const availability = hydratedRows[0]
          ? this.mapAvailabilityRow(hydratedRows[0])
          : this.mapAvailabilityRow({ availability: avRow, staffName: null });

        return {
          configuration: this.mapRowToEntity(configRow),
          availability,
        };
      });
    } catch (err) {
      throw translatePhase3ConfigWriteError(err);
    }
  }

  async updateWithAvailability(
    id: string,
    data: Partial<ProjectConfiguration>,
    availabilityInput?: Omit<UpsertConfigurationAvailabilityInput, 'configurationId'>
  ): Promise<{
    configuration: ProjectConfiguration | null;
    availability: ProjectConfigurationAvailability | null;
  }> {
    const db = requirePostgresDb('Project');
    await assertPhase3ConfigWriteSchemaReady(db);

    const updatePayload: Record<string, any> = { updatedAt: new Date() };
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.bedroomCount !== undefined) updatePayload.bedroomCount = serializeBhkForDb(data.bedroomCount);
    if (data.typology !== undefined) updatePayload.typology = data.typology;
    if (data.carpetArea !== undefined) updatePayload.carpetArea = data.carpetArea ? data.carpetArea.toString() : null;
    if (data.builtUpArea !== undefined) updatePayload.builtUpArea = data.builtUpArea ? data.builtUpArea.toString() : null;
    if (data.superBuiltUpArea !== undefined) updatePayload.superBuiltUpArea = data.superBuiltUpArea ? data.superBuiltUpArea.toString() : null;
    if (data.price !== undefined) updatePayload.price = data.price ? data.price.toString() : '0';
    if (data.priceBasis !== undefined) updatePayload.priceBasis = data.priceBasis;
    if (data.priceOnRequest !== undefined) updatePayload.priceOnRequest = Boolean(data.priceOnRequest);
    if (data.floorPlanMediaId !== undefined) updatePayload.floorPlanMediaId = data.floorPlanMediaId;

    try {
      return await db.transaction(async (tx) => {
        const [configRow] = await tx
          .update(projectConfigurations)
          .set(updatePayload)
          .where(eq(projectConfigurations.id, id))
          .returning();

        if (!configRow) {
          return { configuration: null, availability: null };
        }

        let avId: string | null = null;
        if (availabilityInput) {
          const now = new Date();
          const lastVerifiedAt = availabilityInput.lastVerifiedAt ?? now;
          const insertValues = {
            projectId: configRow.projectId,
            configurationId: configRow.id,
            availabilityStatus: availabilityInput.availabilityStatus,
            availableFrom: availabilityInput.availableFrom ?? null,
            lastVerifiedAt,
            updatedByStaffId: availabilityInput.updatedByStaffId ?? null,
            source: availabilityInput.source ?? 'CONFIGURATION_UPDATE',
            internalNotes: availabilityInput.internalNotes ?? null,
            createdAt: now,
            updatedAt: now,
          } as unknown as typeof projectConfigurationAvailabilities.$inferInsert;

          const conflictUpdateSet: Record<string, unknown> = {
            availabilityStatus: availabilityInput.availabilityStatus,
            lastVerifiedAt,
            updatedByStaffId: availabilityInput.updatedByStaffId ?? null,
            updatedAt: now,
          };
          if (availabilityInput.availableFrom !== undefined) {
            conflictUpdateSet.availableFrom = availabilityInput.availableFrom;
          }
          if (availabilityInput.source !== undefined) {
            conflictUpdateSet.source = availabilityInput.source;
          }
          if (availabilityInput.internalNotes !== undefined) {
            conflictUpdateSet.internalNotes = availabilityInput.internalNotes;
          }

          const [savedAv] = await tx
            .insert(projectConfigurationAvailabilities)
            .values(insertValues)
            .onConflictDoUpdate({
              target: projectConfigurationAvailabilities.configurationId,
              set: conflictUpdateSet,
            })
            .returning();
          avId = savedAv?.id ?? null;
        }

        const hydratedRows = avId
          ? await tx
              .select({
                availability: projectConfigurationAvailabilities,
                staffName: staffUsers.name,
              })
              .from(projectConfigurationAvailabilities)
              .leftJoin(staffUsers, eq(projectConfigurationAvailabilities.updatedByStaffId, staffUsers.id))
              .where(eq(projectConfigurationAvailabilities.id, avId))
              .limit(1)
          : await tx
              .select({
                availability: projectConfigurationAvailabilities,
                staffName: staffUsers.name,
              })
              .from(projectConfigurationAvailabilities)
              .leftJoin(staffUsers, eq(projectConfigurationAvailabilities.updatedByStaffId, staffUsers.id))
              .where(eq(projectConfigurationAvailabilities.configurationId, configRow.id))
              .limit(1);

        return {
          configuration: this.mapRowToEntity(configRow),
          availability: hydratedRows[0] ? this.mapAvailabilityRow(hydratedRows[0]) : null,
        };
      });
    } catch (err) {
      throw translatePhase3ConfigWriteError(err);
    }
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');
    return await db.transaction(async (tx) => {
      await tx
        .update(projectMedia)
        .set({ configurationId: null, updatedAt: new Date() } as any)
        .where(eq(projectMedia.configurationId, id));
      const res = await tx
        .delete(projectConfigurations)
        .where(eq(projectConfigurations.id, id))
        .returning({ id: projectConfigurations.id });
      return res.length > 0;
    });
  }

  async findDuplicates(projectId: string, name: string, excludeId?: string): Promise<ProjectConfiguration[]> {
    const normalized = (name || '').trim().toLowerCase();
    if (!normalized) return [];
    const configs = await this.findByProjectId(projectId);
    return configs.filter(
      c => c.id !== excludeId && (c.name || '').trim().toLowerCase() === normalized
    );
  }

  private mapRowToEntity(row: any): ProjectConfiguration {
    return {
      id: row.id,
      projectId: row.projectId,
      name: typeof row.name === 'string' ? row.name : '',
      bedroomCount: deserializeBhkFromDb(row.bedroomCount),
      typology: row.typology ? parseConfigurationTypology(row.typology) ?? undefined : undefined,
      carpetArea: row.carpetArea ? parseFloat(row.carpetArea) : undefined,
      builtUpArea: row.builtUpArea ? parseFloat(row.builtUpArea) : undefined,
      superBuiltUpArea: row.superBuiltUpArea ? parseFloat(row.superBuiltUpArea) : undefined,
      price: row.price ? parseFloat(row.price) : 0,
      priceBasis: row.priceBasis,
      priceOnRequest: Boolean(row.priceOnRequest),
      floorPlanMediaId: row.floorPlanMediaId ?? null,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }
}

export class ProjectMediaRepositoryPostgres implements ProjectMediaRepository {
  async findByProjectId(projectId: string): Promise<ProjectMedia[]> {
    const db = requirePostgresDb('Project');
    const rows = await db
      .select()
      .from(projectMedia)
      .where(eq(projectMedia.projectId, projectId))
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));
    return rows.map(r => ({
      id: r.id,
      mediaId: r.mediaId ?? r.id,
      projectId: r.projectId,
      configurationId: r.configurationId ?? undefined,
      mediaType: r.mediaType,
      category: r.category as any,
      url: r.url,
      altText: r.altText ?? undefined,
      caption: r.caption ?? undefined,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async findByProjectIds(projectIds: string[]): Promise<ProjectMedia[]> {
    const validIds = Array.from(new Set(projectIds.filter(isUuid)));
    if (validIds.length === 0) return [];
    const db = requirePostgresDb('Project');
    const rows = await db
      .select()
      .from(projectMedia)
      .where(inArray(projectMedia.projectId, validIds))
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));
    return rows.map(r => ({
      id: r.id,
      mediaId: r.mediaId ?? r.id,
      projectId: r.projectId,
      configurationId: r.configurationId ?? undefined,
      mediaType: r.mediaType,
      category: r.category as any,
      url: r.url,
      altText: r.altText ?? undefined,
      caption: r.caption ?? undefined,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async create(data: Omit<ProjectMedia, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<ProjectMedia> {
    const db = requirePostgresDb('Project');

    const insertPayload: any = {
      projectId: data.projectId,
      mediaId: data.mediaId ?? data.id ?? null,
      configurationId: data.configurationId ?? null,
      mediaType: data.mediaType,
      category: data.category,
      url: data.url,
      altText: data.altText ?? null,
      caption: data.caption ?? null,
      sortOrder: data.sortOrder ?? 0,
      isFeatured: data.isFeatured ?? false,
    };
    if (data.id && isUuid(data.id)) {
      insertPayload.id = data.id;
    }

    const [row] = await db
      .insert(projectMedia)
      .values(insertPayload)
      .returning();

    return {
      id: row.id,
      mediaId: row.mediaId ?? row.id,
      projectId: row.projectId,
      configurationId: row.configurationId ?? undefined,
      mediaType: row.mediaType,
      category: row.category as any,
      url: row.url,
      altText: row.altText ?? undefined,
      caption: row.caption ?? undefined,
      sortOrder: row.sortOrder,
      isFeatured: row.isFeatured,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');
    const isIdUuid = isUuid(id);
    const res = await db
      .delete(projectMedia)
      .where(
        isIdUuid
          ? or(eq(projectMedia.id, id), eq(projectMedia.mediaId, id))
          : eq(projectMedia.mediaId, id)
      )
      .returning();
    return res.length > 0;
  }

  async findById(id: string): Promise<ProjectMedia | null> {
    const db = requirePostgresDb('Project');
    const isIdUuid = isUuid(id);
    const rows = await db
      .select()
      .from(projectMedia)
      .where(
        isIdUuid
          ? or(eq(projectMedia.id, id), eq(projectMedia.mediaId, id))
          : eq(projectMedia.mediaId, id)
      );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      mediaId: r.mediaId ?? r.id,
      projectId: r.projectId,
      configurationId: r.configurationId ?? undefined,
      mediaType: r.mediaType,
      category: r.category as any,
      url: r.url,
      altText: r.altText ?? undefined,
      caption: r.caption ?? undefined,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findAll(filter?: { category?: string; isFeatured?: boolean }): Promise<ProjectMedia[]> {
    const db = requirePostgresDb('Project');
    let conditions = [];
    if (filter?.category) conditions.push(eq(projectMedia.category, filter.category));
    if (filter?.isFeatured !== undefined) conditions.push(eq(projectMedia.isFeatured, filter.isFeatured));
    const rows = conditions.length > 0
      ? await db.select().from(projectMedia).where(and(...conditions)).orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt))
      : await db.select().from(projectMedia).orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));
    return rows.map(r => ({
      id: r.id,
      mediaId: r.mediaId ?? r.id,
      projectId: r.projectId,
      configurationId: r.configurationId ?? undefined,
      mediaType: r.mediaType,
      category: r.category as any,
      url: r.url,
      altText: r.altText ?? undefined,
      caption: r.caption ?? undefined,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async update(id: string, data: Partial<ProjectMedia>): Promise<ProjectMedia | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: Record<string, any> = { updatedAt: new Date() };
    if (data.category !== undefined) updatePayload.category = data.category;
    if (data.url !== undefined) updatePayload.url = data.url;
    if (data.altText !== undefined) updatePayload.altText = data.altText;
    if (data.caption !== undefined) updatePayload.caption = data.caption;
    if (data.sortOrder !== undefined) updatePayload.sortOrder = data.sortOrder;
    if (data.isFeatured !== undefined) updatePayload.isFeatured = data.isFeatured;
    if (data.configurationId !== undefined) updatePayload.configurationId = data.configurationId;
    if (data.mediaId !== undefined) updatePayload.mediaId = data.mediaId;

    const isIdUuid = isUuid(id);
    const [row] = await db
      .update(projectMedia)
      .set(updatePayload)
      .where(
        isIdUuid
          ? or(eq(projectMedia.id, id), eq(projectMedia.mediaId, id))
          : eq(projectMedia.mediaId, id)
      )
      .returning();

    if (!row) return null;
    return {
      id: row.id,
      mediaId: row.mediaId ?? row.id,
      projectId: row.projectId,
      configurationId: row.configurationId ?? undefined,
      mediaType: row.mediaType,
      category: row.category as any,
      url: row.url,
      altText: row.altText ?? undefined,
      caption: row.caption ?? undefined,
      sortOrder: row.sortOrder,
      isFeatured: row.isFeatured,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }
}

export class ProjectReraRepositoryPostgres implements ProjectReraRepository {
  async findByProjectId(projectId: string): Promise<ProjectRera | null> {
    if (!isUuid(projectId)) return null;
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(projectRera).where(eq(projectRera.projectId, projectId));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      projectId: r.projectId,
      status: r.status as any,
      authority: r.authority ?? undefined,
      registrationNumber: r.registrationNumber ?? undefined,
      verifiedAt: r.verifiedAt ? new Date(r.verifiedAt) : undefined,
      verifiedBy: r.verifiedBy ?? undefined,
      internalNotes: r.internalNotes ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findByProjectIds(projectIds: string[]): Promise<ProjectRera[]> {
    const validIds = Array.from(new Set(projectIds.filter(isUuid)));
    if (validIds.length === 0) return [];
    const db = requirePostgresDb('Project');
    const rows = await db
      .select()
      .from(projectRera)
      .where(inArray(projectRera.projectId, validIds));
    return rows.map(r => ({
      id: r.id,
      projectId: r.projectId,
      status: r.status as any,
      authority: r.authority ?? undefined,
      registrationNumber: r.registrationNumber ?? undefined,
      verifiedAt: r.verifiedAt ? new Date(r.verifiedAt) : undefined,
      verifiedBy: r.verifiedBy ?? undefined,
      internalNotes: r.internalNotes ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async upsert(data: Omit<ProjectRera, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProjectRera> {
    const db = requirePostgresDb('Project');

    const existing = await this.findByProjectId(data.projectId);
    if (existing) {
      const [r] = await db
        .update(projectRera)
        .set({
          status: data.status as any,
          authority: data.authority,
          registrationNumber: data.registrationNumber,
          verifiedAt: data.verifiedAt,
          verifiedBy: data.verifiedBy,
          internalNotes: data.internalNotes,
          updatedAt: new Date(),
        } as any)
        .where(eq(projectRera.id, existing.id))
        .returning();

      return {
        id: r.id,
        projectId: r.projectId,
        status: r.status as any,
        authority: r.authority ?? undefined,
        registrationNumber: r.registrationNumber ?? undefined,
        verifiedAt: r.verifiedAt ? new Date(r.verifiedAt) : null,
        verifiedBy: r.verifiedBy ?? null,
        internalNotes: r.internalNotes ?? null,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      };
    }

    const [r] = await db
      .insert(projectRera)
      .values({
        projectId: data.projectId,
        status: data.status as any,
        authority: data.authority,
        registrationNumber: data.registrationNumber,
        verifiedAt: data.verifiedAt,
        verifiedBy: data.verifiedBy,
        internalNotes: data.internalNotes,
      } as any)
      .returning();

    return {
      id: r.id,
      projectId: r.projectId,
      status: r.status as any,
      authority: r.authority ?? undefined,
      registrationNumber: r.registrationNumber ?? undefined,
      verifiedAt: r.verifiedAt ? new Date(r.verifiedAt) : undefined,
      verifiedBy: r.verifiedBy ?? undefined,
      internalNotes: r.internalNotes ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findAll(): Promise<ProjectRera[]> {
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(projectRera);
    return rows.map(r => ({
      id: r.id,
      projectId: r.projectId,
      status: r.status as any,
      authority: r.authority ?? undefined,
      registrationNumber: r.registrationNumber ?? undefined,
      verifiedAt: r.verifiedAt ? new Date(r.verifiedAt) : undefined,
      verifiedBy: r.verifiedBy ?? undefined,
      internalNotes: r.internalNotes ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }
}

export class AmenityRepositoryPostgres implements AmenityRepository {
  async findAll(): Promise<Amenity[]> {
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(amenities);
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      category: r.category as any,
      icon: r.icon ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async findById(id: string): Promise<Amenity | null> {
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(amenities).where(eq(amenities.id, id));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      category: r.category as any,
      icon: r.icon ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findBySlug(slug: string): Promise<Amenity | null> {
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(amenities).where(eq(amenities.slug, slug));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      category: r.category as any,
      icon: r.icon ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findByIds(ids: string[]): Promise<Amenity[]> {
    if (ids.length === 0) return [];
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(amenities).where(inArray(amenities.id, ids));
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      category: r.category as any,
      icon: r.icon ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async findByProjectId(projectId: string): Promise<{ amenity: Amenity; isFeatured: boolean; sortOrder: number }[]> {
    const db = requirePostgresDb('Project');

    const paRows = await db.select().from(projectAmenities).where(eq(projectAmenities.projectId, projectId));
    if (paRows.length === 0) return [];

    const amenityIds = paRows.map(p => p.amenityId);
    const amRows = await this.findByIds(amenityIds);

    const map = new Map(amRows.map(a => [a.id, a]));
    const result: { amenity: Amenity; isFeatured: boolean; sortOrder: number }[] = [];

    for (const pa of paRows) {
      const am = map.get(pa.amenityId);
      if (am) {
        result.push({
          amenity: am,
          isFeatured: pa.isFeatured,
          sortOrder: pa.sortOrder,
        });
      }
    }

    return result.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async findByProjectIds(projectIds: string[]): Promise<Map<string, { amenity: Amenity; isFeatured: boolean; sortOrder: number }[]>> {
    const result = new Map<string, { amenity: Amenity; isFeatured: boolean; sortOrder: number }[]>();
    const validIds = Array.from(new Set(projectIds.filter(isUuid)));
    if (validIds.length === 0) return result;

    const db = requirePostgresDb('Project');

    const paRows = await db
      .select()
      .from(projectAmenities)
      .where(inArray(projectAmenities.projectId, validIds));
    if (paRows.length === 0) return result;

    const amenityIds = Array.from(new Set(paRows.map(p => p.amenityId)));
    const amRows = await this.findByIds(amenityIds);
    const amenityMap = new Map(amRows.map(a => [a.id, a]));

    for (const pa of paRows) {
      const am = amenityMap.get(pa.amenityId);
      if (!am) continue;
      const list = result.get(pa.projectId) || [];
      list.push({
        amenity: am,
        isFeatured: pa.isFeatured,
        sortOrder: pa.sortOrder,
      });
      result.set(pa.projectId, list);
    }

    for (const [projId, list] of result.entries()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
      result.set(projId, list);
    }

    return result;
  }

  async create(data: Omit<Amenity, 'id' | 'createdAt' | 'updatedAt'>): Promise<Amenity> {
    const db = requirePostgresDb('Project');

    const [row] = await db
      .insert(amenities)
      .values({
        name: data.name,
        slug: data.slug,
        category: data.category || 'GENERAL',
        icon: data.icon,
      } as any)
      .returning();

    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      category: row.category as any,
      icon: row.icon ?? undefined,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }

  async createManyIdempotent(
    items: Omit<Amenity, 'id' | 'createdAt' | 'updatedAt'>[]
  ): Promise<{ created: Amenity[]; skippedSlugs: string[] }> {
    if (items.length === 0) {
      return { created: [], skippedSlugs: [] };
    }
    const db = requirePostgresDb('Project');
    return db.transaction(async (tx) => {
      const inserted = await tx
        .insert(amenities)
        .values(
          items.map((item) => ({
            name: item.name,
            slug: item.slug,
            category: item.category || 'GENERAL',
            icon: item.icon ?? null,
          })) as any
        )
        .onConflictDoNothing({ target: amenities.slug })
        .returning();

      const insertedSlugSet = new Set(inserted.map((r) => r.slug.toLowerCase()));
      const skippedSlugs = items
        .map((item) => item.slug)
        .filter((slug) => !insertedSlugSet.has(slug.toLowerCase()));

      return {
        created: inserted.map((row) => ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          category: row.category as any,
          icon: row.icon ?? undefined,
          createdAt: new Date(row.createdAt),
          updatedAt: new Date(row.updatedAt),
        })),
        skippedSlugs,
      };
    });
  }

  async update(id: string, data: Partial<Amenity>): Promise<Amenity | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: any = { updatedAt: new Date() };
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.slug !== undefined) updatePayload.slug = data.slug;
    if (data.category !== undefined) updatePayload.category = data.category;
    if (data.icon !== undefined) updatePayload.icon = data.icon;

    const [row] = await db
      .update(amenities)
      .set(updatePayload)
      .where(eq(amenities.id, id))
      .returning();

    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      category: row.category as any,
      icon: row.icon ?? undefined,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    };
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');
    const res = await db.delete(amenities).where(eq(amenities.id, id)).returning();
    return res.length > 0;
  }

  async countProjectAssociations(amenityId: string): Promise<number> {
    const db = requirePostgresDb('Project');
    const rows = await db
      .select({ count: sql<number>`count(*)` })
      .from(projectAmenities)
      .where(eq(projectAmenities.amenityId, amenityId));
    return Number(rows[0]?.count ?? 0);
  }

  async getAssociationCounts(amenityId: string): Promise<{
    projectCount: number;
    resaleCount: number;
    rentalCount: number;
    totalCount: number;
  }> {
    const map = await this.getAssociationCountsByAmenityIds([amenityId]);
    return (
      map.get(amenityId) || {
        projectCount: 0,
        resaleCount: 0,
        rentalCount: 0,
        totalCount: 0,
      }
    );
  }

  async getAssociationCountsByAmenityIds(
    amenityIds?: string[]
  ): Promise<
    Map<
      string,
      {
        projectCount: number;
        resaleCount: number;
        rentalCount: number;
        totalCount: number;
      }
    >
  > {
    const db = requirePostgresDb('Project');
    const counts = new Map<
      string,
      { projectCount: number; resaleCount: number; rentalCount: number; totalCount: number }
    >();

    const filterIds = amenityIds && amenityIds.length > 0 ? Array.from(new Set(amenityIds)) : null;
    if (amenityIds && amenityIds.length === 0) {
      return counts;
    }

    const ensureEntry = (id: string) => {
      let entry = counts.get(id);
      if (!entry) {
        entry = { projectCount: 0, resaleCount: 0, rentalCount: 0, totalCount: 0 };
        counts.set(id, entry);
      }
      return entry;
    };

    const [projRows, resaleRows, rentalRows] = await Promise.all([
      filterIds
        ? db
            .select({ amenityId: projectAmenities.amenityId, count: sql<number>`count(*)` })
            .from(projectAmenities)
            .where(inArray(projectAmenities.amenityId, filterIds))
            .groupBy(projectAmenities.amenityId)
        : db
            .select({ amenityId: projectAmenities.amenityId, count: sql<number>`count(*)` })
            .from(projectAmenities)
            .groupBy(projectAmenities.amenityId),
      filterIds
        ? db
            .select({ amenityId: resaleListingAmenities.amenityId, count: sql<number>`count(*)` })
            .from(resaleListingAmenities)
            .where(inArray(resaleListingAmenities.amenityId, filterIds))
            .groupBy(resaleListingAmenities.amenityId)
        : db
            .select({ amenityId: resaleListingAmenities.amenityId, count: sql<number>`count(*)` })
            .from(resaleListingAmenities)
            .groupBy(resaleListingAmenities.amenityId),
      filterIds
        ? db
            .select({ amenityId: rentalListingAmenities.amenityId, count: sql<number>`count(*)` })
            .from(rentalListingAmenities)
            .where(inArray(rentalListingAmenities.amenityId, filterIds))
            .groupBy(rentalListingAmenities.amenityId)
        : db
            .select({ amenityId: rentalListingAmenities.amenityId, count: sql<number>`count(*)` })
            .from(rentalListingAmenities)
            .groupBy(rentalListingAmenities.amenityId),
    ]);

    for (const r of projRows) {
      const entry = ensureEntry(r.amenityId);
      entry.projectCount = Number(r.count ?? 0);
    }
    for (const r of resaleRows) {
      const entry = ensureEntry(r.amenityId);
      entry.resaleCount = Number(r.count ?? 0);
    }
    for (const r of rentalRows) {
      const entry = ensureEntry(r.amenityId);
      entry.rentalCount = Number(r.count ?? 0);
    }
    for (const entry of counts.values()) {
      entry.totalCount = entry.projectCount + entry.resaleCount + entry.rentalCount;
    }

    return counts;
  }

  async associateWithProject(projectId: string, amenityId: string, isFeatured = false, sortOrder = 0): Promise<void> {
    const db = requirePostgresDb('Project');

    const existing = await db
      .select()
      .from(projectAmenities)
      .where(and(eq(projectAmenities.projectId, projectId), eq(projectAmenities.amenityId, amenityId)));

    if (existing.length > 0) {
      await db
        .update(projectAmenities)
        .set({ isFeatured, sortOrder, updatedAt: new Date() } as any)
        .where(eq(projectAmenities.id, existing[0].id));
      return;
    }

    await db.insert(projectAmenities).values({
      projectId,
      amenityId,
      isFeatured,
      sortOrder,
    } as any);
  }

  async associateManyWithProject(
    projectId: string,
    items: Array<{ amenityId: string; isFeatured?: boolean; sortOrder?: number }>
  ): Promise<import('@/src/domain/amenities/amenityAssociationBatch').AmenityBatchAttachResult> {
    const db = requirePostgresDb('Project');
    if (items.length === 0) {
      return {
        attachedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        attachedIds: [],
        skippedIds: [],
        invalidIds: [],
        results: [],
      };
    }

    // Deduplicate incoming items by amenityId while preserving first-seen order
    const uniqueItems: Array<{ amenityId: string; isFeatured?: boolean; sortOrder?: number }> = [];
    const seen = new Set<string>();
    for (const item of items) {
      const trimmed = typeof item.amenityId === 'string' ? item.amenityId.trim() : '';
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      uniqueItems.push({ ...item, amenityId: trimmed });
    }

    const validFormatIds = uniqueItems
      .map((i) => i.amenityId)
      .filter((id) => isUuid(id));

    return db.transaction(async (tx) => {
      const masterRows =
        validFormatIds.length > 0
          ? await tx
              .select({ id: amenities.id })
              .from(amenities)
              .where(inArray(amenities.id, validFormatIds))
          : [];
      const validMasterSet = new Set(masterRows.map((r) => r.id));

      const invalidIds = uniqueItems
        .map((i) => i.amenityId)
        .filter((id) => !validMasterSet.has(id));

      if (invalidIds.length > 0) {
        return {
          attachedCount: 0,
          skippedCount: 0,
          failedCount: invalidIds.length,
          attachedIds: [],
          skippedIds: [],
          invalidIds,
          results: uniqueItems.map((i) =>
            validMasterSet.has(i.amenityId)
              ? {
                  amenityId: i.amenityId,
                  status: 'INVALID' as const,
                  message: 'Batch aborted because one or more amenity IDs were invalid.',
                }
              : {
                  amenityId: i.amenityId,
                  status: 'INVALID' as const,
                  message: `Master amenity "${i.amenityId}" does not exist.`,
                }
          ),
        };
      }

      const existingRows = await tx
        .select({
          amenityId: projectAmenities.amenityId,
          sortOrder: projectAmenities.sortOrder,
        })
        .from(projectAmenities)
        .where(eq(projectAmenities.projectId, projectId));

      const existingSet = new Set(existingRows.map((r) => r.amenityId));
      let nextSortOrder = existingRows.reduce(
        (max, r) => (r.sortOrder > max ? r.sortOrder : max),
        0
      );

      const toInsert: Array<{
        projectId: string;
        amenityId: string;
        isFeatured: boolean;
        sortOrder: number;
      }> = [];
      const attachedIds: string[] = [];
      const skippedIds: string[] = [];
      const results: import('@/src/domain/amenities/amenityAssociationBatch').AmenityBatchItemResult[] = [];

      for (const item of uniqueItems) {
        if (existingSet.has(item.amenityId)) {
          skippedIds.push(item.amenityId);
          results.push({
            amenityId: item.amenityId,
            status: 'ALREADY_ATTACHED',
            message: 'Already attached to this project; preserved existing settings.',
          });
          continue;
        }
        nextSortOrder += 1;
        const resolvedSortOrder =
          typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)
            ? Math.max(0, Math.floor(item.sortOrder))
            : nextSortOrder;

        toInsert.push({
          projectId,
          amenityId: item.amenityId,
          isFeatured: Boolean(item.isFeatured),
          sortOrder: resolvedSortOrder,
        });
        attachedIds.push(item.amenityId);
        results.push({
          amenityId: item.amenityId,
          status: 'ATTACHED',
          message: 'Attached to project.',
        });
      }

      if (toInsert.length > 0) {
        await tx.insert(projectAmenities).values(toInsert as any);
      }

      return {
        attachedCount: attachedIds.length,
        skippedCount: skippedIds.length,
        failedCount: 0,
        attachedIds,
        skippedIds,
        invalidIds: [],
        results,
      };
    });
  }

  async updateProjectAmenity(
    projectId: string,
    amenityId: string,
    data: { isFeatured?: boolean; sortOrder?: number }
  ): Promise<{ amenityId: string; isFeatured: boolean; sortOrder: number } | null> {
    const db = requirePostgresDb('Project');
    if (!isUuid(projectId) || !isUuid(amenityId)) return null;

    const existing = await db
      .select()
      .from(projectAmenities)
      .where(and(eq(projectAmenities.projectId, projectId), eq(projectAmenities.amenityId, amenityId)));

    if (existing.length === 0) return null;

    const current = existing[0];
    const nextIsFeatured =
      typeof data.isFeatured === 'boolean' ? data.isFeatured : current.isFeatured;
    const nextSortOrder =
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? Math.max(0, Math.floor(data.sortOrder))
        : current.sortOrder;

    await db
      .update(projectAmenities)
      .set({
        isFeatured: nextIsFeatured,
        sortOrder: nextSortOrder,
        updatedAt: new Date(),
      } as any)
      .where(eq(projectAmenities.id, current.id));

    return {
      amenityId,
      isFeatured: nextIsFeatured,
      sortOrder: nextSortOrder,
    };
  }

  async dissociateFromProject(projectId: string, amenityId: string): Promise<boolean> {
    const db = requirePostgresDb('Project');
    if (!isUuid(projectId) || !isUuid(amenityId)) return false;

    const res = await db
      .delete(projectAmenities)
      .where(and(eq(projectAmenities.projectId, projectId), eq(projectAmenities.amenityId, amenityId)))
      .returning();

    return res.length > 0;
  }
}

export class ProjectFaqRepositoryPostgres implements ProjectFaqRepository {
  async findByProjectId(projectId: string): Promise<ProjectFaq[]> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(projectFaqs).where(eq(projectFaqs.projectId, projectId));
    return rows
      .map(r => ({
        id: r.id,
        projectId: r.projectId,
        question: r.question,
        answer: r.answer,
        sortOrder: r.sortOrder,
        isPublished: r.isPublished,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async findByProjectIds(projectIds: string[]): Promise<ProjectFaq[]> {
    const validIds = Array.from(new Set(projectIds.filter(isUuid)));
    if (validIds.length === 0) return [];
    const db = requirePostgresDb('Project');

    const rows = await db
      .select()
      .from(projectFaqs)
      .where(inArray(projectFaqs.projectId, validIds));
    return rows
      .map(r => ({
        id: r.id,
        projectId: r.projectId,
        question: r.question,
        answer: r.answer,
        sortOrder: r.sortOrder,
        isPublished: r.isPublished,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async findById(id: string): Promise<ProjectFaq | null> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(projectFaqs).where(eq(projectFaqs.id, id));
    if (!rows.length) return null;
    const r = rows[0];
    return {
      id: r.id,
      projectId: r.projectId,
      question: r.question,
      answer: r.answer,
      sortOrder: r.sortOrder,
      isPublished: r.isPublished,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findAll(): Promise<ProjectFaq[]> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(projectFaqs);
    return rows
      .map(r => ({
        id: r.id,
        projectId: r.projectId,
        question: r.question,
        answer: r.answer,
        sortOrder: r.sortOrder,
        isPublished: r.isPublished,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async create(data: Omit<ProjectFaq, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProjectFaq> {
    const db = requirePostgresDb('Project');

    const [r] = await db
      .insert(projectFaqs)
      .values({
        projectId: data.projectId,
        question: data.question,
        answer: data.answer,
        sortOrder: data.sortOrder ?? 0,
        isPublished: data.isPublished ?? true,
      } as any)
      .returning();

    return {
      id: r.id,
      projectId: r.projectId,
      question: r.question,
      answer: r.answer,
      sortOrder: r.sortOrder,
      isPublished: r.isPublished,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async update(id: string, data: Partial<ProjectFaq>): Promise<ProjectFaq | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: Record<string, any> = { updatedAt: new Date() };
    if (data.question !== undefined) updatePayload.question = data.question;
    if (data.answer !== undefined) updatePayload.answer = data.answer;
    if (data.sortOrder !== undefined) updatePayload.sortOrder = data.sortOrder;
    if (data.isPublished !== undefined) updatePayload.isPublished = data.isPublished;

    const [r] = await db
      .update(projectFaqs)
      .set(updatePayload)
      .where(eq(projectFaqs.id, id))
      .returning();

    if (!r) return null;
    return {
      id: r.id,
      projectId: r.projectId,
      question: r.question,
      answer: r.answer,
      sortOrder: r.sortOrder,
      isPublished: r.isPublished,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');

    const res = await db.delete(projectFaqs).where(eq(projectFaqs.id, id)).returning();
    return res.length > 0;
  }
}

export class ProjectSeoRepositoryPostgres implements ProjectSeoRepository {
  async findByProjectId(projectId: string): Promise<ProjectSeo | null> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(projectSeo).where(eq(projectSeo.projectId, projectId));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      projectId: r.projectId,
      metaTitle: r.metaTitle ?? undefined,
      metaDescription: r.metaDescription ?? undefined,
      canonicalUrl: r.canonicalUrl ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async upsert(data: Omit<ProjectSeo, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProjectSeo> {
    const db = requirePostgresDb('Project');

    const existing = await this.findByProjectId(data.projectId);
    if (existing) {
      const [r] = await db
        .update(projectSeo)
        .set({
          metaTitle: data.metaTitle,
          metaDescription: data.metaDescription,
          canonicalUrl: data.canonicalUrl,
          updatedAt: new Date(),
        } as any)
        .where(eq(projectSeo.id, existing.id))
        .returning();

      return {
        id: r.id,
        projectId: r.projectId,
        metaTitle: r.metaTitle ?? undefined,
        metaDescription: r.metaDescription ?? undefined,
        canonicalUrl: r.canonicalUrl ?? undefined,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      };
    }

    const [r] = await db
      .insert(projectSeo)
      .values({
        projectId: data.projectId,
        metaTitle: data.metaTitle,
        metaDescription: data.metaDescription,
        canonicalUrl: data.canonicalUrl,
      } as any)
      .returning();

    return {
      id: r.id,
      projectId: r.projectId,
      metaTitle: r.metaTitle ?? undefined,
      metaDescription: r.metaDescription ?? undefined,
      canonicalUrl: r.canonicalUrl ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }
}

export class DeveloperSeoRepositoryPostgres {
  async findByDeveloperId(developerId: string): Promise<DeveloperSeo | null> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(developerSeo).where(eq(developerSeo.developerId, developerId));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      developerId: r.developerId,
      metaTitle: r.metaTitle ?? undefined,
      metaDescription: r.metaDescription ?? undefined,
      canonicalUrl: r.canonicalUrl ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async upsert(data: Omit<DeveloperSeo, 'id' | 'createdAt' | 'updatedAt'>): Promise<DeveloperSeo> {
    const db = requirePostgresDb('Project');

    const existing = await this.findByDeveloperId(data.developerId);
    if (existing) {
      const [r] = await db
        .update(developerSeo)
        .set({
          metaTitle: data.metaTitle,
          metaDescription: data.metaDescription,
          canonicalUrl: data.canonicalUrl,
          updatedAt: new Date(),
        } as any)
        .where(eq(developerSeo.id, existing.id))
        .returning();

      return {
        id: r.id,
        developerId: r.developerId,
        metaTitle: r.metaTitle ?? undefined,
        metaDescription: r.metaDescription ?? undefined,
        canonicalUrl: r.canonicalUrl ?? undefined,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      };
    }

    const [r] = await db
      .insert(developerSeo)
      .values({
        developerId: data.developerId,
        metaTitle: data.metaTitle,
        metaDescription: data.metaDescription,
        canonicalUrl: data.canonicalUrl,
      } as any)
      .returning();

    return {
      id: r.id,
      developerId: r.developerId,
      metaTitle: r.metaTitle ?? undefined,
      metaDescription: r.metaDescription ?? undefined,
      canonicalUrl: r.canonicalUrl ?? undefined,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }
}

export class DeveloperMediaRepositoryPostgres implements DeveloperMediaRepository {
  async findByDeveloperId(developerId: string): Promise<DeveloperMedia[]> {
    const db = requirePostgresDb('Project');

    const rows = await db.select().from(developerMedia).where(eq(developerMedia.developerId, developerId));
    return rows.map(r => ({
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async findByDeveloperIds(developerIds: string[], category?: string): Promise<DeveloperMedia[]> {
    const validIds = Array.from(new Set(developerIds.filter(isUuid)));
    if (validIds.length === 0) return [];

    const db = requirePostgresDb('Project');

    const conditions = [inArray(developerMedia.developerId, validIds)];
    if (category) {
      conditions.push(eq(developerMedia.category, category));
    }

    const rows = await db.select().from(developerMedia).where(and(...conditions));
    return rows.map(r => ({
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async findById(id: string): Promise<DeveloperMedia | null> {
    const db = requirePostgresDb('Project');
    const rows = await db.select().from(developerMedia).where(eq(developerMedia.id, id));
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async findAll(filter?: { category?: string; isFeatured?: boolean }): Promise<DeveloperMedia[]> {
    const db = requirePostgresDb('Project');
    let conditions = [];
    if (filter?.category) conditions.push(eq(developerMedia.category, filter.category));
    if (filter?.isFeatured !== undefined) conditions.push(eq(developerMedia.isFeatured, filter.isFeatured));
    const rows = conditions.length > 0
      ? await db.select().from(developerMedia).where(and(...conditions))
      : await db.select().from(developerMedia);
    return rows.map(r => ({
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  async create(data: Omit<DeveloperMedia, 'id' | 'createdAt' | 'updatedAt'>): Promise<DeveloperMedia> {
    const db = requirePostgresDb('Project');

    const [r] = await db
      .insert(developerMedia)
      .values({
        developerId: data.developerId,
        mediaType: data.mediaType,
        category: data.category,
        url: data.url,
        sortOrder: data.sortOrder ?? 0,
        isFeatured: data.isFeatured ?? false,
      } as any)
      .returning();

    return {
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async update(id: string, data: Partial<DeveloperMedia>): Promise<DeveloperMedia | null> {
    const db = requirePostgresDb('Project');

    const updatePayload: Record<string, any> = { updatedAt: new Date() };
    if (data.category !== undefined) updatePayload.category = data.category;
    if (data.url !== undefined) updatePayload.url = data.url;
    if (data.sortOrder !== undefined) updatePayload.sortOrder = data.sortOrder;
    if (data.isFeatured !== undefined) updatePayload.isFeatured = data.isFeatured;

    const [r] = await db
      .update(developerMedia)
      .set(updatePayload)
      .where(eq(developerMedia.id, id))
      .returning();

    if (!r) return null;
    return {
      id: r.id,
      developerId: r.developerId,
      mediaType: r.mediaType as any,
      category: r.category as any,
      url: r.url,
      sortOrder: r.sortOrder,
      isFeatured: r.isFeatured,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    };
  }

  async delete(id: string): Promise<boolean> {
    const db = requirePostgresDb('Project');
    const res = await db.delete(developerMedia).where(eq(developerMedia.id, id)).returning();
    return res.length > 0;
  }
}
