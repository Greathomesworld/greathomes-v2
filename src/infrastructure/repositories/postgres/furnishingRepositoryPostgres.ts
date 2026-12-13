import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  furnishingItems,
  rentalListingFurnishings,
  resaleListingFurnishings,
} from '@/src/db/schema';
import {
  FurnishingConflictError,
  FurnishingValidationError,
  type FurnishingItem,
  type FurnishingListingScope,
  type FurnishingUsageCounts,
  type ListingFurnishingWithItem,
} from '@/src/domain/furnishings/entities';
import {
  type FurnishingCategory,
  type FurnishingCondition,
  type FurnishingUnit,
} from '@/src/domain/furnishings/furnishingTaxonomy';
import {
  deserializeQuantityFromDb,
  serializeQuantityForDb,
  type ValidatedCreateFurnishingItem,
  type ValidatedListingFurnishingEntry,
  type ValidatedUpdateFurnishingItem,
} from '@/src/domain/furnishings/furnishingValidation';
import type {
  FurnishingRepository,
  ListCatalogueItemsFilter,
  ListingFurnishingIdentifier,
  ListingFurnishingPatch,
} from '@/src/domain/furnishings/repositories/furnishingRepository';
import {
  isSchemaMigrationPendingError,
  requirePostgresDb,
  runWithPersistenceGuard,
  SchemaMigrationPendingError,
  type DbClient,
} from '@/src/lib/persistenceGuard';

const MIGRATION_0020_NAME = '0020_furnishings_catalogue_and_listing_inventory';

interface PgErrorShape {
  code?: string;
  constraint?: string;
  message?: string;
  cause?: PgErrorShape;
}

function extractPgError(err: unknown): { code?: string; constraint?: string; message: string } {
  const e = err as PgErrorShape | undefined;
  const code = e?.code || e?.cause?.code;
  const constraint = e?.constraint || e?.cause?.constraint;
  const message = String(e?.cause?.message || e?.message || '');
  return { code, constraint, message };
}

function mapPgFurnishingError(err: unknown): never {
  if (
    err instanceof FurnishingValidationError ||
    err instanceof FurnishingConflictError ||
    isSchemaMigrationPendingError(err)
  ) {
    throw err;
  }

  const { code, constraint, message } = extractPgError(err);

  if (code === '23505') {
    if (constraint === 'uq_furnishing_items_slug') {
      throw new FurnishingConflictError('A furnishing item with this slug already exists.');
    }
    if (constraint === 'uq_furnishing_items_name_lower') {
      throw new FurnishingConflictError('A furnishing item with this name already exists.');
    }
    if (
      constraint === 'uq_resale_listing_furnishings_listing_item' ||
      constraint === 'uq_rental_listing_furnishings_listing_item'
    ) {
      throw new FurnishingConflictError(
        'This furnishing item is already attached to the listing.'
      );
    }
    throw new FurnishingConflictError('Duplicate furnishing record.');
  }

  if (code === '23514') {
    throw new FurnishingValidationError(
      message || 'Furnishing record violated a database integrity constraint.'
    );
  }

  // PostgreSQL 18 returns 23001 (restrict_violation) for ON DELETE RESTRICT; older paths may return 23503.
  if (code === '23001') {
    throw new FurnishingConflictError(
      'Cannot delete furnishing item because it is referenced by one or more listings. Deactivate it instead.'
    );
  }

  if (code === '23503') {
    if (
      constraint === 'fk_resale_listing_furnishings_item' ||
      constraint === 'fk_rental_listing_furnishings_item'
    ) {
      if (message.toLowerCase().includes('delete')) {
        throw new FurnishingConflictError(
          'Cannot delete furnishing item because it is referenced by one or more listings. Deactivate it instead.'
        );
      }
      throw new FurnishingValidationError('Referenced furnishing catalogue item does not exist.');
    }
    if (
      constraint === 'fk_resale_listing_furnishings_listing' ||
      constraint === 'fk_rental_listing_furnishings_listing'
    ) {
      throw new FurnishingValidationError('Referenced listing does not exist.');
    }
    throw new FurnishingValidationError(
      message || 'Furnishing record violated a foreign key relationship.'
    );
  }

  if (code === '22P02') {
    throw new FurnishingValidationError('Invalid identifier or numeric format.');
  }

  throw err;
}

function isDomainOrSchemaError(err: unknown): boolean {
  return (
    err instanceof FurnishingValidationError ||
    err instanceof FurnishingConflictError ||
    isSchemaMigrationPendingError(err)
  );
}

function mapCatalogueRow(row: typeof furnishingItems.$inferSelect): FurnishingItem {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category as FurnishingCategory,
    defaultUnit: row.defaultUnit as FurnishingUnit,
    allowedUnits: (row.allowedUnits || ['UNIT']) as FurnishingUnit[],
    icon: row.icon,
    description: row.description ?? null,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapJoinedInventoryRow(
  scope: FurnishingListingScope,
  row: {
    id: string;
    listingId: string;
    furnishingItemId: string;
    quantity: string;
    unit: string;
    brand: string | null;
    condition: string | null;
    specification: string | null;
    internalNotes: string | null;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    itemName: string;
    itemSlug: string;
    itemCategory: string;
    itemDefaultUnit: string;
    itemAllowedUnits: string[];
    itemIcon: string;
    itemDescription: string | null;
    itemSortOrder: number;
    itemIsActive: boolean;
  }
): ListingFurnishingWithItem {
  return {
    id: row.id,
    listingScope: scope,
    listingId: row.listingId,
    furnishingItemId: row.furnishingItemId,
    quantity: deserializeQuantityFromDb(row.quantity),
    unit: row.unit as FurnishingUnit,
    brand: row.brand ?? null,
    condition: (row.condition as FurnishingCondition | null) ?? null,
    specification: row.specification ?? null,
    internalNotes: row.internalNotes ?? null,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    item: {
      id: row.furnishingItemId,
      name: row.itemName,
      slug: row.itemSlug,
      category: row.itemCategory as FurnishingCategory,
      defaultUnit: row.itemDefaultUnit as FurnishingUnit,
      allowedUnits: (row.itemAllowedUnits || ['UNIT']) as FurnishingUnit[],
      icon: row.itemIcon,
      description: row.itemDescription ?? null,
      sortOrder: row.itemSortOrder,
      isActive: row.itemIsActive,
    },
  };
}

export class FurnishingRepositoryPostgres implements FurnishingRepository {
  private tablesPresentCache: { checkedAt: number; present: boolean } | null = null;
  private readonly TABLE_CACHE_TTL_MS = 60_000;

  private getDb(): DbClient {
    return requirePostgresDb('Furnishings');
  }

  private async hasFurnishingsSchema(db: DbClient): Promise<boolean> {
    const now = Date.now();
    if (
      this.tablesPresentCache &&
      now - this.tablesPresentCache.checkedAt < this.TABLE_CACHE_TTL_MS
    ) {
      return this.tablesPresentCache.present;
    }

    const res = await db.execute(sql`
      SELECT COUNT(*)::int AS cnt
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'furnishing_items',
          'resale_listing_furnishings',
          'rental_listing_furnishings'
        )
    `);
    const rows = Array.isArray(res) ? res : (res as { rows?: Array<{ cnt?: number }> }).rows || [];
    const cnt = Number(rows[0]?.cnt ?? 0);
    const present = cnt === 3;
    this.tablesPresentCache = { checkedAt: now, present };
    return present;
  }

  private async assertSchemaPresentForWrite(db: DbClient): Promise<void> {
    const present = await this.hasFurnishingsSchema(db);
    if (!present) {
      throw new SchemaMigrationPendingError(
        'Furnishings database tables are not yet provisioned. Apply Migration 0020 before writing furnishing records.',
        MIGRATION_0020_NAME
      );
    }
  }

  async listCatalogueItems(filter?: ListCatalogueItemsFilter): Promise<FurnishingItem[]> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return [];

        const conditions = [];
        if (filter?.activeOnly) {
          conditions.push(eq(furnishingItems.isActive, true));
        }
        if (filter?.category) {
          conditions.push(eq(furnishingItems.category, filter.category));
        }

        const rows =
          conditions.length > 0
            ? await db
                .select()
                .from(furnishingItems)
                .where(and(...conditions))
                .orderBy(
                  asc(furnishingItems.sortOrder),
                  asc(furnishingItems.name)
                )
            : await db
                .select()
                .from(furnishingItems)
                .orderBy(
                  asc(furnishingItems.sortOrder),
                  asc(furnishingItems.name)
                );

        const mapped = rows.map(mapCatalogueRow);
        const searchLower = filter?.search?.trim().toLowerCase() || '';
        if (!searchLower) return mapped;
        return mapped.filter((item) =>
          `${item.name} ${item.slug} ${item.description || ''}`
            .toLowerCase()
            .includes(searchLower)
        );
      },
      isDomainOrSchemaError
    );
  }

  async findCatalogueItemById(id: string): Promise<FurnishingItem | null> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return null;
        try {
          const rows = await db
            .select()
            .from(furnishingItems)
            .where(eq(furnishingItems.id, id))
            .limit(1);
          return rows[0] ? mapCatalogueRow(rows[0]) : null;
        } catch (err) {
          const { code } = extractPgError(err);
          if (code === '22P02') return null;
          throw err;
        }
      },
      isDomainOrSchemaError
    );
  }

  async findCatalogueItemBySlug(slug: string): Promise<FurnishingItem | null> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return null;
        const rows = await db
          .select()
          .from(furnishingItems)
          .where(eq(furnishingItems.slug, slug.trim().toLowerCase()))
          .limit(1);
        return rows[0] ? mapCatalogueRow(rows[0]) : null;
      },
      isDomainOrSchemaError
    );
  }

  async findCatalogueItemsByIds(ids: string[]): Promise<FurnishingItem[]> {
    if (ids.length === 0) return [];
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return [];
        const uniqueIds = Array.from(new Set(ids));
        try {
          const rows = await db
            .select()
            .from(furnishingItems)
            .where(inArray(furnishingItems.id, uniqueIds));
          return rows.map(mapCatalogueRow);
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async createCatalogueItem(input: ValidatedCreateFurnishingItem): Promise<FurnishingItem> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          const insertValues = {
            name: input.name,
            slug: input.slug,
            category: input.category,
            defaultUnit: input.defaultUnit,
            allowedUnits: input.allowedUnits,
            icon: input.icon,
            description: input.description,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
          } as unknown as typeof furnishingItems.$inferInsert;
          const [inserted] = await db
            .insert(furnishingItems)
            .values(insertValues)
            .returning();
          return mapCatalogueRow(inserted);
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async updateCatalogueItem(
    id: string,
    patch: ValidatedUpdateFurnishingItem
  ): Promise<FurnishingItem | null> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          const values: Record<string, unknown> = { updatedAt: new Date() };
          if (patch.name !== undefined) values.name = patch.name;
          if (patch.slug !== undefined) values.slug = patch.slug;
          if (patch.category !== undefined) values.category = patch.category;
          if (patch.defaultUnit !== undefined) values.defaultUnit = patch.defaultUnit;
          if (patch.allowedUnits !== undefined) values.allowedUnits = patch.allowedUnits;
          if (patch.icon !== undefined) values.icon = patch.icon;
          if (patch.description !== undefined) values.description = patch.description;
          if (patch.sortOrder !== undefined) values.sortOrder = patch.sortOrder;
          if (patch.isActive !== undefined) values.isActive = patch.isActive;

          const [updated] = await db
            .update(furnishingItems)
            .set(values)
            .where(eq(furnishingItems.id, id))
            .returning();
          return updated ? mapCatalogueRow(updated) : null;
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async deleteCatalogueItem(id: string): Promise<boolean> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          const deleted = await db
            .delete(furnishingItems)
            .where(eq(furnishingItems.id, id))
            .returning({ id: furnishingItems.id });
          return deleted.length > 0;
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async getUsageCounts(id: string): Promise<FurnishingUsageCounts> {
    const map = await this.getUsageCountsMap([id]);
    return map.get(id) || { resaleCount: 0, rentalCount: 0, totalCount: 0 };
  }

  async getUsageCountsMap(ids?: string[]): Promise<Map<string, FurnishingUsageCounts>> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        const map = new Map<string, FurnishingUsageCounts>();
        if (!(await this.hasFurnishingsSchema(db))) return map;
        if (ids && ids.length === 0) return map;

        const [resaleCounts, rentalCounts] = await Promise.all([
          ids
            ? db
                .select({
                  furnishingItemId: resaleListingFurnishings.furnishingItemId,
                  count: sql<number>`COUNT(*)::int`,
                })
                .from(resaleListingFurnishings)
                .where(inArray(resaleListingFurnishings.furnishingItemId, ids))
                .groupBy(resaleListingFurnishings.furnishingItemId)
            : db
                .select({
                  furnishingItemId: resaleListingFurnishings.furnishingItemId,
                  count: sql<number>`COUNT(*)::int`,
                })
                .from(resaleListingFurnishings)
                .groupBy(resaleListingFurnishings.furnishingItemId),
          ids
            ? db
                .select({
                  furnishingItemId: rentalListingFurnishings.furnishingItemId,
                  count: sql<number>`COUNT(*)::int`,
                })
                .from(rentalListingFurnishings)
                .where(inArray(rentalListingFurnishings.furnishingItemId, ids))
                .groupBy(rentalListingFurnishings.furnishingItemId)
            : db
                .select({
                  furnishingItemId: rentalListingFurnishings.furnishingItemId,
                  count: sql<number>`COUNT(*)::int`,
                })
                .from(rentalListingFurnishings)
                .groupBy(rentalListingFurnishings.furnishingItemId),
        ]);

        for (const r of resaleCounts) {
          const existing = map.get(r.furnishingItemId) || {
            resaleCount: 0,
            rentalCount: 0,
            totalCount: 0,
          };
          existing.resaleCount = Number(r.count || 0);
          existing.totalCount = existing.resaleCount + existing.rentalCount;
          map.set(r.furnishingItemId, existing);
        }

        for (const r of rentalCounts) {
          const existing = map.get(r.furnishingItemId) || {
            resaleCount: 0,
            rentalCount: 0,
            totalCount: 0,
          };
          existing.rentalCount = Number(r.count || 0);
          existing.totalCount = existing.resaleCount + existing.rentalCount;
          map.set(r.furnishingItemId, existing);
        }

        return map;
      },
      isDomainOrSchemaError
    );
  }

  private async queryInventoryJoined(
    db: DbClient,
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<ListingFurnishingWithItem[]> {
    if (listingIds.length === 0) return [];
    if (scope === 'RESALE') {
      const rows = await db
        .select({
          id: resaleListingFurnishings.id,
          listingId: resaleListingFurnishings.resaleListingId,
          furnishingItemId: resaleListingFurnishings.furnishingItemId,
          quantity: resaleListingFurnishings.quantity,
          unit: resaleListingFurnishings.unit,
          brand: resaleListingFurnishings.brand,
          condition: resaleListingFurnishings.condition,
          specification: resaleListingFurnishings.specification,
          internalNotes: resaleListingFurnishings.internalNotes,
          sortOrder: resaleListingFurnishings.sortOrder,
          createdAt: resaleListingFurnishings.createdAt,
          updatedAt: resaleListingFurnishings.updatedAt,
          itemName: furnishingItems.name,
          itemSlug: furnishingItems.slug,
          itemCategory: furnishingItems.category,
          itemDefaultUnit: furnishingItems.defaultUnit,
          itemAllowedUnits: furnishingItems.allowedUnits,
          itemIcon: furnishingItems.icon,
          itemDescription: furnishingItems.description,
          itemSortOrder: furnishingItems.sortOrder,
          itemIsActive: furnishingItems.isActive,
        })
        .from(resaleListingFurnishings)
        .innerJoin(
          furnishingItems,
          eq(resaleListingFurnishings.furnishingItemId, furnishingItems.id)
        )
        .where(
          listingIds.length === 1
            ? eq(resaleListingFurnishings.resaleListingId, listingIds[0])
            : inArray(resaleListingFurnishings.resaleListingId, listingIds)
        )
        .orderBy(
          asc(resaleListingFurnishings.sortOrder),
          asc(resaleListingFurnishings.createdAt)
        );
      return rows.map((row) => mapJoinedInventoryRow('RESALE', row));
    }

    const rows = await db
      .select({
        id: rentalListingFurnishings.id,
        listingId: rentalListingFurnishings.rentalListingId,
        furnishingItemId: rentalListingFurnishings.furnishingItemId,
        quantity: rentalListingFurnishings.quantity,
        unit: rentalListingFurnishings.unit,
        brand: rentalListingFurnishings.brand,
        condition: rentalListingFurnishings.condition,
        specification: rentalListingFurnishings.specification,
        internalNotes: rentalListingFurnishings.internalNotes,
        sortOrder: rentalListingFurnishings.sortOrder,
        createdAt: rentalListingFurnishings.createdAt,
        updatedAt: rentalListingFurnishings.updatedAt,
        itemName: furnishingItems.name,
        itemSlug: furnishingItems.slug,
        itemCategory: furnishingItems.category,
        itemDefaultUnit: furnishingItems.defaultUnit,
        itemAllowedUnits: furnishingItems.allowedUnits,
        itemIcon: furnishingItems.icon,
        itemDescription: furnishingItems.description,
        itemSortOrder: furnishingItems.sortOrder,
        itemIsActive: furnishingItems.isActive,
      })
      .from(rentalListingFurnishings)
      .innerJoin(
        furnishingItems,
        eq(rentalListingFurnishings.furnishingItemId, furnishingItems.id)
      )
      .where(
        listingIds.length === 1
          ? eq(rentalListingFurnishings.rentalListingId, listingIds[0])
          : inArray(rentalListingFurnishings.rentalListingId, listingIds)
      )
      .orderBy(
        asc(rentalListingFurnishings.sortOrder),
        asc(rentalListingFurnishings.createdAt)
      );
    return rows.map((row) => mapJoinedInventoryRow('RENTAL', row));
  }

  async findByListingId(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<ListingFurnishingWithItem[]> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return [];
        return this.queryInventoryJoined(db, scope, [listingId]);
      },
      isDomainOrSchemaError
    );
  }

  async findByListingIds(
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<ListingFurnishingWithItem[]> {
    if (listingIds.length === 0) return [];
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        if (!(await this.hasFurnishingsSchema(db))) return [];
        return this.queryInventoryJoined(db, scope, Array.from(new Set(listingIds)));
      },
      isDomainOrSchemaError
    );
  }

  async findInventoryEntry(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<ListingFurnishingWithItem | null> {
    const all = await this.findByListingId(scope, listingId);
    if (identifier.id) {
      return all.find((row) => row.id === identifier.id) || null;
    }
    if (identifier.furnishingItemId) {
      return all.find((row) => row.furnishingItemId === identifier.furnishingItemId) || null;
    }
    return null;
  }

  async addListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    entry: ValidatedListingFurnishingEntry
  ): Promise<ListingFurnishingWithItem> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          let insertedId: string;
          if (scope === 'RESALE') {
            const insertValues = {
              resaleListingId: listingId,
              furnishingItemId: entry.furnishingItemId,
              quantity: serializeQuantityForDb(entry.quantity),
              unit: entry.unit,
              brand: entry.brand,
              condition: entry.condition,
              specification: entry.specification,
              internalNotes: entry.internalNotes,
              sortOrder: entry.sortOrder,
            } as unknown as typeof resaleListingFurnishings.$inferInsert;
            const [inserted] = await db
              .insert(resaleListingFurnishings)
              .values(insertValues)
              .returning({ id: resaleListingFurnishings.id });
            insertedId = inserted.id;
          } else {
            const insertValues = {
              rentalListingId: listingId,
              furnishingItemId: entry.furnishingItemId,
              quantity: serializeQuantityForDb(entry.quantity),
              unit: entry.unit,
              brand: entry.brand,
              condition: entry.condition,
              specification: entry.specification,
              internalNotes: entry.internalNotes,
              sortOrder: entry.sortOrder,
            } as unknown as typeof rentalListingFurnishings.$inferInsert;
            const [inserted] = await db
              .insert(rentalListingFurnishings)
              .values(insertValues)
              .returning({ id: rentalListingFurnishings.id });
            insertedId = inserted.id;
          }

          const hydrated = await this.findInventoryEntry(scope, listingId, { id: insertedId });
          if (!hydrated) {
            throw new FurnishingValidationError('Failed to reload created furnishing entry.');
          }
          return hydrated;
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async updateListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier,
    patch: ListingFurnishingPatch
  ): Promise<ListingFurnishingWithItem | null> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          let updatedId: string | null = null;
          if (scope === 'RESALE') {
            const whereClause = identifier.id
              ? and(
                  eq(resaleListingFurnishings.resaleListingId, listingId),
                  eq(resaleListingFurnishings.id, identifier.id)
                )
              : and(
                  eq(resaleListingFurnishings.resaleListingId, listingId),
                  eq(resaleListingFurnishings.furnishingItemId, identifier.furnishingItemId!)
                );
            const updateValues: Record<string, unknown> = {
              quantity: serializeQuantityForDb(patch.quantity),
              unit: patch.unit,
              brand: patch.brand,
              condition: patch.condition,
              specification: patch.specification,
              internalNotes: patch.internalNotes,
              sortOrder: patch.sortOrder,
              updatedAt: new Date(),
            };
            const [updated] = await db
              .update(resaleListingFurnishings)
              .set(updateValues)
              .where(whereClause)
              .returning({ id: resaleListingFurnishings.id });
            updatedId = updated?.id ?? null;
          } else {
            const whereClause = identifier.id
              ? and(
                  eq(rentalListingFurnishings.rentalListingId, listingId),
                  eq(rentalListingFurnishings.id, identifier.id)
                )
              : and(
                  eq(rentalListingFurnishings.rentalListingId, listingId),
                  eq(rentalListingFurnishings.furnishingItemId, identifier.furnishingItemId!)
                );
            const updateValues: Record<string, unknown> = {
              quantity: serializeQuantityForDb(patch.quantity),
              unit: patch.unit,
              brand: patch.brand,
              condition: patch.condition,
              specification: patch.specification,
              internalNotes: patch.internalNotes,
              sortOrder: patch.sortOrder,
              updatedAt: new Date(),
            };
            const [updated] = await db
              .update(rentalListingFurnishings)
              .set(updateValues)
              .where(whereClause)
              .returning({ id: rentalListingFurnishings.id });
            updatedId = updated?.id ?? null;
          }

          if (!updatedId) return null;
          return this.findInventoryEntry(scope, listingId, { id: updatedId });
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async removeListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<boolean> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          if (scope === 'RESALE') {
            const whereClause = identifier.id
              ? and(
                  eq(resaleListingFurnishings.resaleListingId, listingId),
                  eq(resaleListingFurnishings.id, identifier.id)
                )
              : and(
                  eq(resaleListingFurnishings.resaleListingId, listingId),
                  eq(resaleListingFurnishings.furnishingItemId, identifier.furnishingItemId!)
                );
            const deleted = await db
              .delete(resaleListingFurnishings)
              .where(whereClause)
              .returning({ id: resaleListingFurnishings.id });
            return deleted.length > 0;
          }

          const whereClause = identifier.id
            ? and(
                eq(rentalListingFurnishings.rentalListingId, listingId),
                eq(rentalListingFurnishings.id, identifier.id)
              )
            : and(
                eq(rentalListingFurnishings.rentalListingId, listingId),
                eq(rentalListingFurnishings.furnishingItemId, identifier.furnishingItemId!)
              );
          const deleted = await db
            .delete(rentalListingFurnishings)
            .where(whereClause)
            .returning({ id: rentalListingFurnishings.id });
          return deleted.length > 0;
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }

  async replaceListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string,
    entries: ValidatedListingFurnishingEntry[]
  ): Promise<ListingFurnishingWithItem[]> {
    return runWithPersistenceGuard(
      'Furnishings',
      async () => {
        const db = this.getDb();
        await this.assertSchemaPresentForWrite(db);
        try {
          await db.transaction(async (tx) => {
            if (scope === 'RESALE') {
              await tx
                .delete(resaleListingFurnishings)
                .where(eq(resaleListingFurnishings.resaleListingId, listingId));

              if (entries.length > 0) {
                const batchValues = entries.map((entry) => ({
                  resaleListingId: listingId,
                  furnishingItemId: entry.furnishingItemId,
                  quantity: serializeQuantityForDb(entry.quantity),
                  unit: entry.unit,
                  brand: entry.brand,
                  condition: entry.condition,
                  specification: entry.specification,
                  internalNotes: entry.internalNotes,
                  sortOrder: entry.sortOrder,
                })) as unknown as (typeof resaleListingFurnishings.$inferInsert)[];
                await tx.insert(resaleListingFurnishings).values(batchValues);
              }
            } else {
              await tx
                .delete(rentalListingFurnishings)
                .where(eq(rentalListingFurnishings.rentalListingId, listingId));

              if (entries.length > 0) {
                const batchValues = entries.map((entry) => ({
                  rentalListingId: listingId,
                  furnishingItemId: entry.furnishingItemId,
                  quantity: serializeQuantityForDb(entry.quantity),
                  unit: entry.unit,
                  brand: entry.brand,
                  condition: entry.condition,
                  specification: entry.specification,
                  internalNotes: entry.internalNotes,
                  sortOrder: entry.sortOrder,
                })) as unknown as (typeof rentalListingFurnishings.$inferInsert)[];
                await tx.insert(rentalListingFurnishings).values(batchValues);
              }
            }
          });

          return this.queryInventoryJoined(db, scope, [listingId]);
        } catch (err) {
          mapPgFurnishingError(err);
        }
      },
      isDomainOrSchemaError
    );
  }
}
