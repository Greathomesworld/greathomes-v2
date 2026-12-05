import crypto from 'crypto';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { getDbReady, isPostgresPersistenceEnabled } from '../../../db/client.ts';
import { customerInterests, projectConfigurations, projects } from '../../../db/schema.ts';
import { registerCustomerDeletionHook } from '../../customer/repositories/inMemoryCustomerRepository.ts';
import { projectRepository } from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import {
  AreaBasisType,
  CreateCustomerInterestInput,
  CUSTOMER_INTEREST_STATUSES,
  CUSTOMER_INTEREST_TYPES,
  CustomerInterestEntity,
  CustomerInterestStatus,
  CustomerInterestType,
  UpdateCustomerInterestInput,
} from '../entities.ts';
import { sanitizeEventMetadata, validateAreaBasis } from '../validation.ts';

export class CustomerInterestValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CustomerInterestValidationError';
    this.statusCode = statusCode;
  }
}

const VALID_TYPES = new Set<string>(CUSTOMER_INTEREST_TYPES);
const VALID_STATUSES = new Set<string>(CUSTOMER_INTEREST_STATUSES);

function cleanNullableId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizePreferredBhk(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) {
    throw new CustomerInterestValidationError('preferredBhk must be a valid numeric value.');
  }
  const rounded = Math.round(num * 10) / 10;
  if (rounded < 1.0 || rounded > 99.5) {
    throw new CustomerInterestValidationError('preferredBhk must be between 1.0 and 99.5.');
  }
  const doubled = rounded * 2;
  if (Math.abs(doubled - Math.round(doubled)) > 1e-6) {
    throw new CustomerInterestValidationError(
      'preferredBhk must be in 0.5 increments (e.g. 2, 2.5, 3, 3.5).'
    );
  }
  return rounded;
}

function normalizeBudgetValue(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) {
    throw new CustomerInterestValidationError(`${field} must be a valid integer.`);
  }
  const truncated = Math.trunc(num);
  if (truncated < 0) {
    throw new CustomerInterestValidationError(`${field} cannot be negative.`);
  }
  return truncated;
}

export interface NormalizedInterestFields {
  interestType: CustomerInterestType;
  projectId: string | null;
  resaleListingId: string | null;
  rentalListingId: string | null;
  configurationId: string | null;
  locationId: string | null;
  title: string;
  preferredBhk: number | null;
  areaBasis: AreaBasisType | null;
  budgetMin: number | null;
  budgetMax: number | null;
  status: CustomerInterestStatus;
  priority: number;
  notes: string | null;
  evidenceSummary: Record<string, any> | null;
  lastSignalAt: Date;
}

export function validateNormalizedInterestFields(raw: {
  interestType: unknown;
  projectId?: unknown;
  resaleListingId?: unknown;
  rentalListingId?: unknown;
  configurationId?: unknown;
  locationId?: unknown;
  title: unknown;
  preferredBhk?: unknown;
  areaBasis?: unknown;
  budgetMin?: unknown;
  budgetMax?: unknown;
  status?: unknown;
  priority?: unknown;
  notes?: unknown;
  evidenceSummary?: unknown;
  lastSignalAt?: unknown;
}): NormalizedInterestFields {
  const interestTypeRaw =
    typeof raw.interestType === 'string' ? raw.interestType.trim().toUpperCase() : '';
  if (!VALID_TYPES.has(interestTypeRaw)) {
    throw new CustomerInterestValidationError(
      `Invalid interestType. Must be one of: ${CUSTOMER_INTEREST_TYPES.join(', ')}.`
    );
  }
  const interestType = interestTypeRaw as CustomerInterestType;

  const projectId = cleanNullableId(raw.projectId);
  const resaleListingId = cleanNullableId(raw.resaleListingId);
  const rentalListingId = cleanNullableId(raw.rentalListingId);
  const configurationId = cleanNullableId(raw.configurationId);
  const locationId = cleanNullableId(raw.locationId);

  // Enforce exact target integrity matching chk_customer_interests_target_integrity
  if (interestType === 'PROJECT') {
    if (!projectId || resaleListingId || rentalListingId || configurationId || locationId) {
      throw new CustomerInterestValidationError(
        'PROJECT interest requires projectId and no other typed target references.'
      );
    }
  } else if (interestType === 'RESALE_LISTING') {
    if (!resaleListingId || projectId || rentalListingId || configurationId || locationId) {
      throw new CustomerInterestValidationError(
        'RESALE_LISTING interest requires resaleListingId and no other typed target references.'
      );
    }
  } else if (interestType === 'RENTAL_LISTING') {
    if (!rentalListingId || projectId || resaleListingId || configurationId || locationId) {
      throw new CustomerInterestValidationError(
        'RENTAL_LISTING interest requires rentalListingId and no other typed target references.'
      );
    }
  } else if (interestType === 'CONFIGURATION') {
    if (!projectId || !configurationId || resaleListingId || rentalListingId || locationId) {
      throw new CustomerInterestValidationError(
        'CONFIGURATION interest requires both projectId and configurationId, and no other typed target references.'
      );
    }
  } else if (interestType === 'LOCATION') {
    if (!locationId || projectId || resaleListingId || rentalListingId || configurationId) {
      throw new CustomerInterestValidationError(
        'LOCATION interest requires locationId and no other typed target references.'
      );
    }
  } else if (interestType === 'OTHER') {
    if (projectId || resaleListingId || rentalListingId || configurationId || locationId) {
      throw new CustomerInterestValidationError(
        'OTHER interest must not reference projectId, resaleListingId, rentalListingId, configurationId, or locationId.'
      );
    }
  }

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 240) : '';
  if (!title) {
    throw new CustomerInterestValidationError('Interest title is required.');
  }

  const preferredBhk = normalizePreferredBhk(raw.preferredBhk);

  let areaBasis: AreaBasisType | null = null;
  if (raw.areaBasis !== undefined && raw.areaBasis !== null && raw.areaBasis !== '') {
    areaBasis = validateAreaBasis(raw.areaBasis);
    if (!areaBasis) {
      throw new CustomerInterestValidationError(
        'Invalid areaBasis. Must be CARPET, BUILT_UP, or SUPER_BUILT_UP.'
      );
    }
  }

  const budgetMin = normalizeBudgetValue(raw.budgetMin, 'budgetMin');
  const budgetMax = normalizeBudgetValue(raw.budgetMax, 'budgetMax');
  if (budgetMin !== null && budgetMax !== null && budgetMax < budgetMin) {
    throw new CustomerInterestValidationError('budgetMax must be greater than or equal to budgetMin.');
  }

  const statusRaw =
    raw.status === undefined || raw.status === null || raw.status === ''
      ? 'ACTIVE'
      : String(raw.status).trim().toUpperCase();
  if (!VALID_STATUSES.has(statusRaw)) {
    throw new CustomerInterestValidationError(
      `Invalid status. Must be one of: ${CUSTOMER_INTEREST_STATUSES.join(', ')}.`
    );
  }
  const status = statusRaw as CustomerInterestStatus;

  let priority = 100;
  if (raw.priority !== undefined && raw.priority !== null && raw.priority !== '') {
    const pNum = typeof raw.priority === 'number' ? raw.priority : Number(String(raw.priority).trim());
    if (!Number.isFinite(pNum) || Math.trunc(pNum) < 0) {
      throw new CustomerInterestValidationError('priority must be a non-negative integer.');
    }
    priority = Math.trunc(pNum);
  }

  const notes =
    typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim().slice(0, 2000) : null;

  let evidenceSummary: Record<string, any> | null = null;
  if (raw.evidenceSummary !== undefined && raw.evidenceSummary !== null) {
    const metaCheck = sanitizeEventMetadata(raw.evidenceSummary);
    if (!metaCheck.valid) {
      throw new CustomerInterestValidationError(
        metaCheck.error || 'evidenceSummary must be a bounded JSON object.'
      );
    }
    evidenceSummary = metaCheck.sanitized;
  }

  const lastSignalAt =
    raw.lastSignalAt instanceof Date && !Number.isNaN(raw.lastSignalAt.getTime())
      ? raw.lastSignalAt
      : new Date();

  return {
    interestType,
    projectId,
    resaleListingId,
    rentalListingId,
    configurationId,
    locationId,
    title,
    preferredBhk,
    areaBasis,
    budgetMin,
    budgetMax,
    status,
    priority,
    notes,
    evidenceSummary,
    lastSignalAt,
  };
}

export interface CorridorInterestSummary {
  locationId: string;
  activeInterestsCount: number;
  interestedCustomersCount: number;
}

export interface ICustomerInterestRepository {
  findById(id: string): Promise<CustomerInterestEntity | null>;
  listByCustomerId(
    customerId: string,
    options?: { status?: CustomerInterestStatus | 'ALL' }
  ): Promise<CustomerInterestEntity[]>;
  listActiveSummaryByCustomerIds(customerIds: string[]): Promise<Map<string, CustomerInterestEntity[]>>;
  listCorridorInterestSummary(): Promise<CorridorInterestSummary[]>;
  create(input: CreateCustomerInterestInput): Promise<CustomerInterestEntity>;
  update(
    id: string,
    customerId: string,
    input: UpdateCustomerInterestInput
  ): Promise<CustomerInterestEntity | null>;
  delete(id: string, customerId: string): Promise<boolean>;
}

const globalForCustomerInterests = globalThis as unknown as {
  __ghCustomerInterestsStore?: Map<string, CustomerInterestEntity>;
};

function getMemoryStore(): Map<string, CustomerInterestEntity> {
  if (!globalForCustomerInterests.__ghCustomerInterestsStore) {
    globalForCustomerInterests.__ghCustomerInterestsStore = new Map<string, CustomerInterestEntity>();
  }
  return globalForCustomerInterests.__ghCustomerInterestsStore;
}

registerCustomerDeletionHook((customerId: string) => {
  const store = getMemoryStore();
  for (const [id, item] of store.entries()) {
    if (item.customerId === customerId) {
      store.delete(id);
    }
  }
});

function mapPgRowToEntity(row: typeof customerInterests.$inferSelect): CustomerInterestEntity {
  return {
    id: row.id,
    customerId: row.customerId,
    visitorId: row.visitorId ?? null,
    sourceEnquiryId: row.sourceEnquiryId ?? null,
    interestType: row.interestType as CustomerInterestType,
    projectId: row.projectId ?? null,
    resaleListingId: row.resaleListingId ?? null,
    rentalListingId: row.rentalListingId ?? null,
    configurationId: row.configurationId ?? null,
    locationId: row.locationId ?? null,
    title: row.title,
    preferredBhk:
      row.preferredBhk !== null && row.preferredBhk !== undefined
        ? Number(row.preferredBhk)
        : null,
    areaBasis: (row.areaBasis as AreaBasisType | null) ?? null,
    budgetMin: row.budgetMin ?? null,
    budgetMax: row.budgetMax ?? null,
    status: row.status as CustomerInterestStatus,
    priority: row.priority,
    notes: row.notes ?? null,
    evidenceSummary: (row.evidenceSummary as Record<string, any> | null) ?? null,
    lastSignalAt: new Date(row.lastSignalAt),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

class InMemoryCustomerInterestRepository implements ICustomerInterestRepository {
  async findById(id: string): Promise<CustomerInterestEntity | null> {
    return getMemoryStore().get(id) || null;
  }

  async listByCustomerId(
    customerId: string,
    options?: { status?: CustomerInterestStatus | 'ALL' }
  ): Promise<CustomerInterestEntity[]> {
    const items = Array.from(getMemoryStore().values()).filter(
      (item) =>
        item.customerId === customerId &&
        (!options?.status || options.status === 'ALL' || item.status === options.status)
    );
    return items.sort(
      (a, b) =>
        a.priority - b.priority || b.lastSignalAt.getTime() - a.lastSignalAt.getTime()
    );
  }

  async listActiveSummaryByCustomerIds(
    customerIds: string[]
  ): Promise<Map<string, CustomerInterestEntity[]>> {
    const map = new Map<string, CustomerInterestEntity[]>();
    if (customerIds.length === 0) return map;
    const set = new Set(customerIds);
    for (const item of getMemoryStore().values()) {
      if (set.has(item.customerId) && item.status === 'ACTIVE') {
        const arr = map.get(item.customerId) || [];
        arr.push(item);
        map.set(item.customerId, arr);
      }
    }
    for (const arr of map.values()) {
      arr.sort(
        (a, b) => a.priority - b.priority || b.lastSignalAt.getTime() - a.lastSignalAt.getTime()
      );
    }
    return map;
  }

  async listCorridorInterestSummary(): Promise<CorridorInterestSummary[]> {
    const byLoc = new Map<string, { count: number; customers: Set<string> }>();
    const items = Array.from(getMemoryStore().values()).filter((i) => i.status === 'ACTIVE');

    const projectLocMap = new Map<string, string>();
    const needProjectLookup = items.some((i) => !i.locationId && i.projectId);
    if (needProjectLookup) {
      const allProjects = await projectRepository.list().catch(() => []);
      for (const p of allProjects as any[]) {
        if (p?.id && p?.locationId) {
          projectLocMap.set(String(p.id), String(p.locationId));
        }
      }
    }

    for (const item of items) {
      const resolvedLocationId =
        item.locationId || (item.projectId ? projectLocMap.get(item.projectId) || null : null);
      if (!resolvedLocationId) continue;
      const entry = byLoc.get(resolvedLocationId) || { count: 0, customers: new Set<string>() };
      entry.count += 1;
      entry.customers.add(item.customerId);
      byLoc.set(resolvedLocationId, entry);
    }
    return Array.from(byLoc.entries()).map(([locationId, info]) => ({
      locationId,
      activeInterestsCount: info.count,
      interestedCustomersCount: info.customers.size,
    }));
  }

  async create(input: CreateCustomerInterestInput): Promise<CustomerInterestEntity> {
    const normalized = validateNormalizedInterestFields(input);
    const now = new Date();
    const entity: CustomerInterestEntity = {
      id: `ci-${crypto.randomUUID()}`,
      customerId: input.customerId,
      visitorId: cleanNullableId(input.visitorId),
      sourceEnquiryId: cleanNullableId(input.sourceEnquiryId),
      ...normalized,
      createdAt: now,
      updatedAt: now,
    };
    getMemoryStore().set(entity.id, entity);
    return entity;
  }

  async update(
    id: string,
    customerId: string,
    input: UpdateCustomerInterestInput
  ): Promise<CustomerInterestEntity | null> {
    const store = getMemoryStore();
    const existing = store.get(id);
    if (!existing || existing.customerId !== customerId) return null;

    const merged = {
      interestType: input.interestType ?? existing.interestType,
      projectId: input.projectId !== undefined ? input.projectId : existing.projectId,
      resaleListingId:
        input.resaleListingId !== undefined ? input.resaleListingId : existing.resaleListingId,
      rentalListingId:
        input.rentalListingId !== undefined ? input.rentalListingId : existing.rentalListingId,
      configurationId:
        input.configurationId !== undefined ? input.configurationId : existing.configurationId,
      locationId: input.locationId !== undefined ? input.locationId : existing.locationId,
      title: input.title !== undefined ? input.title : existing.title,
      preferredBhk:
        input.preferredBhk !== undefined ? input.preferredBhk : existing.preferredBhk,
      areaBasis: input.areaBasis !== undefined ? input.areaBasis : existing.areaBasis,
      budgetMin: input.budgetMin !== undefined ? input.budgetMin : existing.budgetMin,
      budgetMax: input.budgetMax !== undefined ? input.budgetMax : existing.budgetMax,
      status: input.status !== undefined ? input.status : existing.status,
      priority: input.priority !== undefined ? input.priority : existing.priority,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      evidenceSummary:
        input.evidenceSummary !== undefined ? input.evidenceSummary : existing.evidenceSummary,
      lastSignalAt: input.lastSignalAt ?? existing.lastSignalAt,
    };

    const normalized = validateNormalizedInterestFields(merged);
    const updated: CustomerInterestEntity = {
      ...existing,
      ...normalized,
      updatedAt: new Date(),
    };
    store.set(id, updated);
    return updated;
  }

  async delete(id: string, customerId: string): Promise<boolean> {
    const store = getMemoryStore();
    const existing = store.get(id);
    if (!existing || existing.customerId !== customerId) return false;
    return store.delete(id);
  }
}

class PostgresCustomerInterestRepository implements ICustomerInterestRepository {
  private handlePgError(err: any): never {
    const code = err?.code || err?.cause?.code;
    if (code === '23503' || code === '23514' || code === '22P02') {
      throw new CustomerInterestValidationError(
        err?.cause?.detail || err?.detail || err?.message || 'Invalid customer interest reference or constraint.'
      );
    }
    throw err;
  }

  async findById(id: string): Promise<CustomerInterestEntity | null> {
    const db = await getDbReady();
    if (!db) return null;
    const rows = await db
      .select()
      .from(customerInterests)
      .where(eq(customerInterests.id, id))
      .limit(1);
    return rows[0] ? mapPgRowToEntity(rows[0]) : null;
  }

  async listByCustomerId(
    customerId: string,
    options?: { status?: CustomerInterestStatus | 'ALL' }
  ): Promise<CustomerInterestEntity[]> {
    const db = await getDbReady();
    if (!db) return [];
    const predicates = [eq(customerInterests.customerId, customerId)];
    if (options?.status && options.status !== 'ALL') {
      predicates.push(eq(customerInterests.status, options.status));
    }
    const rows = await db
      .select()
      .from(customerInterests)
      .where(and(...predicates))
      .orderBy(customerInterests.priority, desc(customerInterests.lastSignalAt));
    return rows.map(mapPgRowToEntity);
  }

  async listActiveSummaryByCustomerIds(
    customerIds: string[]
  ): Promise<Map<string, CustomerInterestEntity[]>> {
    const map = new Map<string, CustomerInterestEntity[]>();
    if (customerIds.length === 0) return map;
    const db = await getDbReady();
    if (!db) return map;
    const rows = await db
      .select()
      .from(customerInterests)
      .where(
        and(
          inArray(customerInterests.customerId, customerIds),
          eq(customerInterests.status, 'ACTIVE')
        )
      )
      .orderBy(customerInterests.priority, desc(customerInterests.lastSignalAt));
    for (const row of rows) {
      const entity = mapPgRowToEntity(row);
      const arr = map.get(entity.customerId) || [];
      arr.push(entity);
      map.set(entity.customerId, arr);
    }
    return map;
  }

  async listCorridorInterestSummary(): Promise<CorridorInterestSummary[]> {
    const db = await getDbReady();
    if (!db) return [];
    try {
      const res = await db.execute(sql`
        SELECT
          resolved_location_id AS location_id,
          COUNT(*)::int AS active_interests_count,
          COUNT(DISTINCT customer_id)::int AS interested_customers_count
        FROM (
          SELECT
            ci.id,
            ci.customer_id,
            COALESCE(ci.location_id, p.location_id) AS resolved_location_id
          FROM customer_interests ci
          LEFT JOIN projects p ON p.id = ci.project_id
          WHERE ci.status = 'ACTIVE'
            AND COALESCE(ci.location_id, p.location_id) IS NOT NULL
        ) sub
        GROUP BY resolved_location_id
      `);
      const rows = Array.isArray(res) ? res : (res as any)?.rows || [];
      return rows.map((r: any) => ({
        locationId: String(r.location_id),
        activeInterestsCount: Number(r.active_interests_count || 0),
        interestedCustomersCount: Number(r.interested_customers_count || 0),
      }));
    } catch {
      return [];
    }
  }

  async create(input: CreateCustomerInterestInput): Promise<CustomerInterestEntity> {
    const db = await getDbReady();
    if (!db) {
      throw new CustomerInterestValidationError('Database unavailable for customer interests.', 503);
    }
    const normalized = validateNormalizedInterestFields(input);
    const id = `ci-${crypto.randomUUID()}`;
    try {
      const [inserted] = await db
        .insert(customerInterests)
        .values({
          id,
          customerId: input.customerId,
          visitorId: cleanNullableId(input.visitorId),
          sourceEnquiryId: cleanNullableId(input.sourceEnquiryId),
          interestType: normalized.interestType,
          projectId: normalized.projectId,
          resaleListingId: normalized.resaleListingId,
          rentalListingId: normalized.rentalListingId,
          configurationId: normalized.configurationId,
          locationId: normalized.locationId,
          title: normalized.title,
          preferredBhk:
            normalized.preferredBhk !== null ? normalized.preferredBhk.toFixed(1) : null,
          areaBasis: normalized.areaBasis,
          budgetMin: normalized.budgetMin,
          budgetMax: normalized.budgetMax,
          status: normalized.status,
          priority: normalized.priority,
          notes: normalized.notes,
          evidenceSummary: normalized.evidenceSummary,
          lastSignalAt: normalized.lastSignalAt,
        } as any)
        .returning();
      return mapPgRowToEntity(inserted);
    } catch (err: any) {
      return this.handlePgError(err);
    }
  }

  async update(
    id: string,
    customerId: string,
    input: UpdateCustomerInterestInput
  ): Promise<CustomerInterestEntity | null> {
    const db = await getDbReady();
    if (!db) return null;
    const existingRows = await db
      .select()
      .from(customerInterests)
      .where(and(eq(customerInterests.id, id), eq(customerInterests.customerId, customerId)))
      .limit(1);
    if (!existingRows[0]) return null;
    const existing = mapPgRowToEntity(existingRows[0]);

    const merged = {
      interestType: input.interestType ?? existing.interestType,
      projectId: input.projectId !== undefined ? input.projectId : existing.projectId,
      resaleListingId:
        input.resaleListingId !== undefined ? input.resaleListingId : existing.resaleListingId,
      rentalListingId:
        input.rentalListingId !== undefined ? input.rentalListingId : existing.rentalListingId,
      configurationId:
        input.configurationId !== undefined ? input.configurationId : existing.configurationId,
      locationId: input.locationId !== undefined ? input.locationId : existing.locationId,
      title: input.title !== undefined ? input.title : existing.title,
      preferredBhk:
        input.preferredBhk !== undefined ? input.preferredBhk : existing.preferredBhk,
      areaBasis: input.areaBasis !== undefined ? input.areaBasis : existing.areaBasis,
      budgetMin: input.budgetMin !== undefined ? input.budgetMin : existing.budgetMin,
      budgetMax: input.budgetMax !== undefined ? input.budgetMax : existing.budgetMax,
      status: input.status !== undefined ? input.status : existing.status,
      priority: input.priority !== undefined ? input.priority : existing.priority,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      evidenceSummary:
        input.evidenceSummary !== undefined ? input.evidenceSummary : existing.evidenceSummary,
      lastSignalAt: input.lastSignalAt ?? existing.lastSignalAt,
    };

    const normalized = validateNormalizedInterestFields(merged);
    try {
      const [updated] = await db
        .update(customerInterests)
        .set({
          interestType: normalized.interestType,
          projectId: normalized.projectId,
          resaleListingId: normalized.resaleListingId,
          rentalListingId: normalized.rentalListingId,
          configurationId: normalized.configurationId,
          locationId: normalized.locationId,
          title: normalized.title,
          preferredBhk:
            normalized.preferredBhk !== null ? normalized.preferredBhk.toFixed(1) : null,
          areaBasis: normalized.areaBasis,
          budgetMin: normalized.budgetMin,
          budgetMax: normalized.budgetMax,
          status: normalized.status,
          priority: normalized.priority,
          notes: normalized.notes,
          evidenceSummary: normalized.evidenceSummary,
          lastSignalAt: normalized.lastSignalAt,
          updatedAt: new Date(),
        } as any)
        .where(and(eq(customerInterests.id, id), eq(customerInterests.customerId, customerId)))
        .returning();
      return updated ? mapPgRowToEntity(updated) : null;
    } catch (err: any) {
      return this.handlePgError(err);
    }
  }

  async delete(id: string, customerId: string): Promise<boolean> {
    const db = await getDbReady();
    if (!db) return false;
    const deleted = await db
      .delete(customerInterests)
      .where(and(eq(customerInterests.id, id), eq(customerInterests.customerId, customerId)))
      .returning({ id: customerInterests.id });
    return deleted.length > 0;
  }
}

const memRepo = new InMemoryCustomerInterestRepository();
const pgRepo = new PostgresCustomerInterestRepository();

export const customerInterestRepository: ICustomerInterestRepository = new Proxy(
  {} as ICustomerInterestRepository,
  {
    get(_target, prop, receiver) {
      const active = isPostgresPersistenceEnabled() ? pgRepo : memRepo;
      const val = Reflect.get(active, prop, receiver);
      return typeof val === 'function' ? val.bind(active) : val;
    },
  }
);
