import { randomUUID } from 'crypto';
import {
  CANONICAL_FURNISHING_CATALOGUE_SEED,
  type FurnishingCategory,
  type FurnishingCondition,
  type FurnishingUnit,
} from '../furnishingTaxonomy';
import {
  FurnishingConflictError,
  FurnishingValidationError,
  type FurnishingItem,
  type FurnishingListingScope,
  type FurnishingUsageCounts,
  type ListingFurnishingRecord,
  type ListingFurnishingWithItem,
} from '../entities';
import type {
  ValidatedCreateFurnishingItem,
  ValidatedListingFurnishingEntry,
  ValidatedUpdateFurnishingItem,
} from '../furnishingValidation';

export interface ListCatalogueItemsFilter {
  activeOnly?: boolean;
  category?: FurnishingCategory;
  search?: string;
}

export interface ListingFurnishingIdentifier {
  id?: string;
  furnishingItemId?: string;
}

export interface ListingFurnishingPatch {
  quantity: number;
  unit: FurnishingUnit;
  brand: string | null;
  condition: FurnishingCondition | null;
  specification: string | null;
  internalNotes: string | null;
  sortOrder: number;
}

export interface FurnishingRepository {
  // Master catalogue
  listCatalogueItems(filter?: ListCatalogueItemsFilter): Promise<FurnishingItem[]>;
  findCatalogueItemById(id: string): Promise<FurnishingItem | null>;
  findCatalogueItemBySlug(slug: string): Promise<FurnishingItem | null>;
  findCatalogueItemsByIds(ids: string[]): Promise<FurnishingItem[]>;
  createCatalogueItem(input: ValidatedCreateFurnishingItem): Promise<FurnishingItem>;
  updateCatalogueItem(id: string, patch: ValidatedUpdateFurnishingItem): Promise<FurnishingItem | null>;
  deleteCatalogueItem(id: string): Promise<boolean>;
  getUsageCounts(id: string): Promise<FurnishingUsageCounts>;
  getUsageCountsMap(ids?: string[]): Promise<Map<string, FurnishingUsageCounts>>;

  // Listing inventory (independent Resale & Rental storage)
  findByListingId(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<ListingFurnishingWithItem[]>;
  findByListingIds(
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<ListingFurnishingWithItem[]>;
  findInventoryEntry(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<ListingFurnishingWithItem | null>;
  addListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    entry: ValidatedListingFurnishingEntry
  ): Promise<ListingFurnishingWithItem>;
  updateListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier,
    patch: ListingFurnishingPatch
  ): Promise<ListingFurnishingWithItem | null>;
  removeListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<boolean>;
  replaceListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string,
    entries: ValidatedListingFurnishingEntry[]
  ): Promise<ListingFurnishingWithItem[]>;
}

const CATEGORY_ORDER: Record<FurnishingCategory, number> = {
  FURNITURE: 1,
  APPLIANCES: 2,
  ELECTRICAL_FITTINGS: 3,
  KITCHEN_BATH_FIXTURES: 4,
  INTERIOR_FINISHES: 5,
};

function deterministicSeedUuid(index: number): string {
  const hex = (index + 1).toString(16).padStart(12, '0');
  return `00200000-0000-4000-8000-${hex}`;
}

export class MemoryFurnishingRepository implements FurnishingRepository {
  private catalogue = new Map<string, FurnishingItem>();
  private resaleInventory = new Map<string, ListingFurnishingRecord>();
  private rentalInventory = new Map<string, ListingFurnishingRecord>();

  constructor(options?: { seedCanonicalCatalogue?: boolean }) {
    if (options?.seedCanonicalCatalogue !== false) {
      this.seedCanonicalCatalogue();
    }
  }

  public reset(options?: { seedCanonicalCatalogue?: boolean }): void {
    this.catalogue.clear();
    this.resaleInventory.clear();
    this.rentalInventory.clear();
    if (options?.seedCanonicalCatalogue !== false) {
      this.seedCanonicalCatalogue();
    }
  }

  private seedCanonicalCatalogue(): void {
    const now = new Date();
    CANONICAL_FURNISHING_CATALOGUE_SEED.forEach((seed, index) => {
      const id = deterministicSeedUuid(index);
      this.catalogue.set(id, {
        id,
        name: seed.name,
        slug: seed.slug,
        category: seed.category,
        defaultUnit: seed.defaultUnit,
        allowedUnits: [...seed.allowedUnits],
        icon: seed.icon,
        description: seed.description,
        sortOrder: seed.sortOrder,
        isActive: seed.isActive,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  private getScopeStore(scope: FurnishingListingScope): Map<string, ListingFurnishingRecord> {
    return scope === 'RESALE' ? this.resaleInventory : this.rentalInventory;
  }

  private hydrateRecord(record: ListingFurnishingRecord): ListingFurnishingWithItem | null {
    const item = this.catalogue.get(record.furnishingItemId);
    if (!item) return null;
    return {
      ...record,
      item: {
        id: item.id,
        name: item.name,
        slug: item.slug,
        category: item.category,
        defaultUnit: item.defaultUnit,
        allowedUnits: [...item.allowedUnits],
        icon: item.icon,
        description: item.description,
        sortOrder: item.sortOrder,
        isActive: item.isActive,
      },
    };
  }

  async listCatalogueItems(filter?: ListCatalogueItemsFilter): Promise<FurnishingItem[]> {
    const searchLower = filter?.search?.trim().toLowerCase() || '';
    return Array.from(this.catalogue.values())
      .filter((item) => {
        if (filter?.activeOnly && !item.isActive) return false;
        if (filter?.category && item.category !== filter.category) return false;
        if (searchLower) {
          const hay = `${item.name} ${item.slug} ${item.description || ''}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const catDiff = (CATEGORY_ORDER[a.category] || 99) - (CATEGORY_ORDER[b.category] || 99);
        if (catDiff !== 0) return catDiff;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.name.localeCompare(b.name);
      })
      .map((item) => ({ ...item, allowedUnits: [...item.allowedUnits] }));
  }

  async findCatalogueItemById(id: string): Promise<FurnishingItem | null> {
    const item = this.catalogue.get(id);
    return item ? { ...item, allowedUnits: [...item.allowedUnits] } : null;
  }

  async findCatalogueItemBySlug(slug: string): Promise<FurnishingItem | null> {
    const target = slug.trim().toLowerCase();
    for (const item of this.catalogue.values()) {
      if (item.slug === target) {
        return { ...item, allowedUnits: [...item.allowedUnits] };
      }
    }
    return null;
  }

  async findCatalogueItemsByIds(ids: string[]): Promise<FurnishingItem[]> {
    const idSet = new Set(ids);
    const out: FurnishingItem[] = [];
    for (const item of this.catalogue.values()) {
      if (idSet.has(item.id)) {
        out.push({ ...item, allowedUnits: [...item.allowedUnits] });
      }
    }
    return out;
  }

  async createCatalogueItem(input: ValidatedCreateFurnishingItem): Promise<FurnishingItem> {
    const lowerName = input.name.trim().toLowerCase();
    for (const existing of this.catalogue.values()) {
      if (existing.slug === input.slug) {
        throw new FurnishingConflictError(
          `A furnishing item with slug "${input.slug}" already exists.`
        );
      }
      if (existing.name.trim().toLowerCase() === lowerName) {
        throw new FurnishingConflictError(
          `A furnishing item named "${input.name}" already exists.`
        );
      }
    }

    const now = new Date();
    const created: FurnishingItem = {
      id: randomUUID(),
      name: input.name,
      slug: input.slug,
      category: input.category,
      defaultUnit: input.defaultUnit,
      allowedUnits: [...input.allowedUnits],
      icon: input.icon,
      description: input.description,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.catalogue.set(created.id, created);
    return { ...created, allowedUnits: [...created.allowedUnits] };
  }

  async updateCatalogueItem(
    id: string,
    patch: ValidatedUpdateFurnishingItem
  ): Promise<FurnishingItem | null> {
    const existing = this.catalogue.get(id);
    if (!existing) return null;

    const nextName = patch.name ?? existing.name;
    const nextSlug = patch.slug ?? existing.slug;
    const lowerNextName = nextName.trim().toLowerCase();

    for (const other of this.catalogue.values()) {
      if (other.id === id) continue;
      if (other.slug === nextSlug) {
        throw new FurnishingConflictError(
          `A furnishing item with slug "${nextSlug}" already exists.`
        );
      }
      if (other.name.trim().toLowerCase() === lowerNextName) {
        throw new FurnishingConflictError(
          `A furnishing item named "${nextName}" already exists.`
        );
      }
    }

    // Mirror Migration 0020 trigger: block removing units still referenced by listing inventory
    if (patch.allowedUnits) {
      const nextAllowed = new Set(patch.allowedUnits);
      let resaleConflicts = 0;
      let rentalConflicts = 0;
      for (const row of this.resaleInventory.values()) {
        if (row.furnishingItemId === id && !nextAllowed.has(row.unit)) {
          resaleConflicts += 1;
        }
      }
      for (const row of this.rentalInventory.values()) {
        if (row.furnishingItemId === id && !nextAllowed.has(row.unit)) {
          rentalConflicts += 1;
        }
      }
      if (resaleConflicts > 0 || rentalConflicts > 0) {
        throw new FurnishingValidationError(
          `Cannot remove unit(s) from allowedUnits on "${existing.slug}": referenced by ${resaleConflicts} resale and ${rentalConflicts} rental inventory row(s).`
        );
      }
    }

    const updated: FurnishingItem = {
      ...existing,
      ...patch,
      allowedUnits: patch.allowedUnits ? [...patch.allowedUnits] : [...existing.allowedUnits],
      updatedAt: new Date(),
    };
    this.catalogue.set(id, updated);
    return { ...updated, allowedUnits: [...updated.allowedUnits] };
  }

  async deleteCatalogueItem(id: string): Promise<boolean> {
    const existing = this.catalogue.get(id);
    if (!existing) return false;

    const usage = await this.getUsageCounts(id);
    if (usage.totalCount > 0) {
      throw new FurnishingConflictError(
        `Cannot delete furnishing item "${existing.name}" because it is referenced by ${usage.resaleCount} resale and ${usage.rentalCount} rental listing(s). Deactivate it instead.`
      );
    }

    return this.catalogue.delete(id);
  }

  async getUsageCounts(id: string): Promise<FurnishingUsageCounts> {
    let resaleCount = 0;
    let rentalCount = 0;
    for (const row of this.resaleInventory.values()) {
      if (row.furnishingItemId === id) resaleCount += 1;
    }
    for (const row of this.rentalInventory.values()) {
      if (row.furnishingItemId === id) rentalCount += 1;
    }
    return {
      resaleCount,
      rentalCount,
      totalCount: resaleCount + rentalCount,
    };
  }

  async getUsageCountsMap(ids?: string[]): Promise<Map<string, FurnishingUsageCounts>> {
    const filterSet = ids ? new Set(ids) : null;
    const map = new Map<string, FurnishingUsageCounts>();

    const increment = (itemId: string, scope: FurnishingListingScope) => {
      if (filterSet && !filterSet.has(itemId)) return;
      const current = map.get(itemId) || { resaleCount: 0, rentalCount: 0, totalCount: 0 };
      if (scope === 'RESALE') current.resaleCount += 1;
      else current.rentalCount += 1;
      current.totalCount += 1;
      map.set(itemId, current);
    };

    for (const row of this.resaleInventory.values()) increment(row.furnishingItemId, 'RESALE');
    for (const row of this.rentalInventory.values()) increment(row.furnishingItemId, 'RENTAL');

    return map;
  }

  async findByListingId(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<ListingFurnishingWithItem[]> {
    const store = this.getScopeStore(scope);
    const items: ListingFurnishingWithItem[] = [];
    for (const row of store.values()) {
      if (row.listingId !== listingId) continue;
      const hydrated = this.hydrateRecord(row);
      if (hydrated) items.push(hydrated);
    }
    return items.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  async findByListingIds(
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<ListingFurnishingWithItem[]> {
    if (listingIds.length === 0) return [];
    const idSet = new Set(listingIds);
    const store = this.getScopeStore(scope);
    const items: ListingFurnishingWithItem[] = [];
    for (const row of store.values()) {
      if (!idSet.has(row.listingId)) continue;
      const hydrated = this.hydrateRecord(row);
      if (hydrated) items.push(hydrated);
    }
    return items.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  async findInventoryEntry(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<ListingFurnishingWithItem | null> {
    const store = this.getScopeStore(scope);
    for (const row of store.values()) {
      if (row.listingId !== listingId) continue;
      if (identifier.id && row.id === identifier.id) {
        return this.hydrateRecord(row);
      }
      if (identifier.furnishingItemId && row.furnishingItemId === identifier.furnishingItemId) {
        return this.hydrateRecord(row);
      }
    }
    return null;
  }

  async addListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    entry: ValidatedListingFurnishingEntry
  ): Promise<ListingFurnishingWithItem> {
    const item = this.catalogue.get(entry.furnishingItemId);
    if (!item) {
      throw new FurnishingValidationError(
        `Furnishing item "${entry.furnishingItemId}" does not exist.`
      );
    }
    if (!item.allowedUnits.includes(entry.unit)) {
      throw new FurnishingValidationError(
        `Unit "${entry.unit}" is not allowed for "${item.name}". Allowed units: ${item.allowedUnits.join(', ')}.`
      );
    }

    const store = this.getScopeStore(scope);
    for (const existing of store.values()) {
      if (
        existing.listingId === listingId &&
        existing.furnishingItemId === entry.furnishingItemId
      ) {
        throw new FurnishingConflictError(
          `Furnishing item "${item.name}" is already attached to this listing.`
        );
      }
    }

    const now = new Date();
    const created: ListingFurnishingRecord = {
      id: randomUUID(),
      listingScope: scope,
      listingId,
      furnishingItemId: entry.furnishingItemId,
      quantity: entry.quantity,
      unit: entry.unit,
      brand: entry.brand,
      condition: entry.condition,
      specification: entry.specification,
      internalNotes: entry.internalNotes,
      sortOrder: entry.sortOrder,
      createdAt: now,
      updatedAt: now,
    };

    store.set(created.id, created);
    return this.hydrateRecord(created)!;
  }

  async updateListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier,
    patch: ListingFurnishingPatch
  ): Promise<ListingFurnishingWithItem | null> {
    const store = this.getScopeStore(scope);
    let target: ListingFurnishingRecord | null = null;
    for (const row of store.values()) {
      if (row.listingId !== listingId) continue;
      if (identifier.id && row.id === identifier.id) {
        target = row;
        break;
      }
      if (identifier.furnishingItemId && row.furnishingItemId === identifier.furnishingItemId) {
        target = row;
        break;
      }
    }
    if (!target) return null;

    const item = this.catalogue.get(target.furnishingItemId);
    if (!item) return null;
    if (!item.allowedUnits.includes(patch.unit)) {
      throw new FurnishingValidationError(
        `Unit "${patch.unit}" is not allowed for "${item.name}". Allowed units: ${item.allowedUnits.join(', ')}.`
      );
    }

    const updated: ListingFurnishingRecord = {
      ...target,
      quantity: patch.quantity,
      unit: patch.unit,
      brand: patch.brand,
      condition: patch.condition,
      specification: patch.specification,
      internalNotes: patch.internalNotes,
      sortOrder: patch.sortOrder,
      updatedAt: new Date(),
    };
    store.set(updated.id, updated);
    return this.hydrateRecord(updated);
  }

  async removeListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<boolean> {
    const store = this.getScopeStore(scope);
    for (const [key, row] of store.entries()) {
      if (row.listingId !== listingId) continue;
      if (identifier.id && row.id === identifier.id) {
        return store.delete(key);
      }
      if (identifier.furnishingItemId && row.furnishingItemId === identifier.furnishingItemId) {
        return store.delete(key);
      }
    }
    return false;
  }

  async replaceListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string,
    entries: ValidatedListingFurnishingEntry[]
  ): Promise<ListingFurnishingWithItem[]> {
    const seen = new Set<string>();
    for (const entry of entries) {
      if (seen.has(entry.furnishingItemId)) {
        throw new FurnishingConflictError(
          `Duplicate furnishing item "${entry.furnishingItemId}" in replacement payload.`
        );
      }
      seen.add(entry.furnishingItemId);
      const item = this.catalogue.get(entry.furnishingItemId);
      if (!item) {
        throw new FurnishingValidationError(
          `Furnishing item "${entry.furnishingItemId}" does not exist.`
        );
      }
      if (!item.allowedUnits.includes(entry.unit)) {
        throw new FurnishingValidationError(
          `Unit "${entry.unit}" is not allowed for "${item.name}". Allowed units: ${item.allowedUnits.join(', ')}.`
        );
      }
    }

    const store = this.getScopeStore(scope);
    const existingByItemId = new Map<string, ListingFurnishingRecord>();
    for (const row of store.values()) {
      if (row.listingId === listingId) {
        existingByItemId.set(row.furnishingItemId, row);
      }
    }

    // Remove entries no longer present
    for (const [key, row] of store.entries()) {
      if (row.listingId === listingId && !seen.has(row.furnishingItemId)) {
        store.delete(key);
      }
    }

    const now = new Date();
    for (const entry of entries) {
      const existing = existingByItemId.get(entry.furnishingItemId);
      if (existing) {
        store.set(existing.id, {
          ...existing,
          quantity: entry.quantity,
          unit: entry.unit,
          brand: entry.brand,
          condition: entry.condition,
          specification: entry.specification,
          internalNotes: entry.internalNotes,
          sortOrder: entry.sortOrder,
          updatedAt: now,
        });
      } else {
        const created: ListingFurnishingRecord = {
          id: randomUUID(),
          listingScope: scope,
          listingId,
          furnishingItemId: entry.furnishingItemId,
          quantity: entry.quantity,
          unit: entry.unit,
          brand: entry.brand,
          condition: entry.condition,
          specification: entry.specification,
          internalNotes: entry.internalNotes,
          sortOrder: entry.sortOrder,
          createdAt: now,
          updatedAt: now,
        };
        store.set(created.id, created);
      }
    }

    return this.findByListingId(scope, listingId);
  }
}
