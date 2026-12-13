import { furnishingRepository } from '@/src/infrastructure/repositories/furnishingProvider';
import { resaleListingRepository } from '@/src/domain/projects/repositories/resaleRepository';
import { rentalListingRepository } from '@/src/domain/projects/repositories/rentalRepository';
import {
  FurnishingConflictError,
  FurnishingNotFoundError,
  FurnishingValidationError,
  type CreateFurnishingItemInput,
  type FurnishingListingScope,
  type UpdateFurnishingItemInput,
  type UpdateListingFurnishingInput,
  type UpsertListingFurnishingInput,
} from '../entities';
import {
  toAdminFurnishingCatalogueItemDto,
  toAdminListingFurnishingDto,
  toPublicFurnishingCatalogueItemDto,
  toPublicListingFurnishingDto,
  type AdminFurnishingCatalogueItemDto,
  type AdminListingFurnishingDto,
  type FurnishingCatalogueItemDto,
  type PublicListingFurnishingDto,
} from '../dto';
import {
  normalizeFurnishingCategory,
  validateCreateFurnishingItemInput,
  validateUpdateFurnishingItemInput,
  validateUpdateListingFurnishingInput,
  validateUpsertListingFurnishingInput,
  type ValidatedListingFurnishingEntry,
} from '../furnishingValidation';
import type {
  FurnishingRepository,
  ListingFurnishingIdentifier,
} from '../repositories/furnishingRepository';

export interface FurnishingServiceDeps {
  repo?: FurnishingRepository;
  resaleExists?: (id: string) => Promise<boolean>;
  rentalExists?: (id: string) => Promise<boolean>;
}

/**
 * Furnishings, Fixtures & Appliances Domain Service.
 *
 * Key invariants:
 * - Strictly separate from Amenities.
 * - Never fabricates inventory records.
 * - Never auto-mutates resale_listings.furnishing or rental_listings.furnishing.
 * - Never deletes inventory when a listing's furnishing status changes to UNFURNISHED.
 * - Strictly separates public DTOs (no internalNotes) from admin DTOs (with internalNotes).
 */
export class FurnishingService {
  private readonly repo: FurnishingRepository;
  private readonly resaleExists: (id: string) => Promise<boolean>;
  private readonly rentalExists: (id: string) => Promise<boolean>;

  constructor(deps?: FurnishingServiceDeps) {
    this.repo = deps?.repo ?? furnishingRepository;
    this.resaleExists =
      deps?.resaleExists ?? (async (id: string) => Boolean(await resaleListingRepository.findById(id)));
    this.rentalExists =
      deps?.rentalExists ?? (async (id: string) => Boolean(await rentalListingRepository.findById(id)));
  }

  // =========================================================================
  // Master Catalogue Operations
  // =========================================================================

  async listPublicCatalogue(options?: {
    category?: string | null;
    search?: string | null;
  }): Promise<FurnishingCatalogueItemDto[]> {
    const category =
      options?.category && options.category.trim() !== ''
        ? normalizeFurnishingCategory(options.category)
        : undefined;
    const items = await this.repo.listCatalogueItems({
      activeOnly: true,
      category,
      search: options?.search || undefined,
    });
    return items.map(toPublicFurnishingCatalogueItemDto);
  }

  async listAdminCatalogue(options?: {
    activeOnly?: boolean;
    category?: string | null;
    search?: string | null;
  }): Promise<AdminFurnishingCatalogueItemDto[]> {
    const category =
      options?.category && options.category.trim() !== ''
        ? normalizeFurnishingCategory(options.category)
        : undefined;
    const items = await this.repo.listCatalogueItems({
      activeOnly: options?.activeOnly,
      category,
      search: options?.search || undefined,
    });
    const usageMap = await this.repo.getUsageCountsMap(items.map((item) => item.id));
    return items.map((item) =>
      toAdminFurnishingCatalogueItemDto(item, usageMap.get(item.id))
    );
  }

  async getAdminCatalogueItemById(id: string): Promise<AdminFurnishingCatalogueItemDto | null> {
    const item = await this.repo.findCatalogueItemById(id);
    if (!item) return null;
    const usage = await this.repo.getUsageCounts(item.id);
    return toAdminFurnishingCatalogueItemDto(item, usage);
  }

  async createCatalogueItem(
    input: CreateFurnishingItemInput
  ): Promise<AdminFurnishingCatalogueItemDto> {
    const validated = validateCreateFurnishingItemInput(input);
    const created = await this.repo.createCatalogueItem(validated);
    return toAdminFurnishingCatalogueItemDto(created, {
      resaleCount: 0,
      rentalCount: 0,
      totalCount: 0,
    });
  }

  async updateCatalogueItem(
    id: string,
    input: UpdateFurnishingItemInput
  ): Promise<AdminFurnishingCatalogueItemDto> {
    const existing = await this.repo.findCatalogueItemById(id);
    if (!existing) {
      throw new FurnishingNotFoundError(`Furnishing catalogue item "${id}" not found.`);
    }
    const validated = validateUpdateFurnishingItemInput(input, existing);
    const updated = await this.repo.updateCatalogueItem(id, validated);
    if (!updated) {
      throw new FurnishingNotFoundError(`Furnishing catalogue item "${id}" not found.`);
    }
    const usage = await this.repo.getUsageCounts(updated.id);
    return toAdminFurnishingCatalogueItemDto(updated, usage);
  }

  async deleteCatalogueItem(id: string): Promise<{ deleted: boolean; name: string }> {
    const existing = await this.repo.findCatalogueItemById(id);
    if (!existing) {
      throw new FurnishingNotFoundError(`Furnishing catalogue item "${id}" not found.`);
    }
    const usage = await this.repo.getUsageCounts(id);
    if (usage.totalCount > 0) {
      throw new FurnishingConflictError(
        `Cannot delete furnishing item "${existing.name}" because it is linked to ${usage.resaleCount} resale and ${usage.rentalCount} rental listing(s). Deactivate it instead.`
      );
    }
    const deleted = await this.repo.deleteCatalogueItem(id);
    return { deleted, name: existing.name };
  }

  // =========================================================================
  // Listing Inventory Read Helpers (Strictly Separated Public vs Admin DTOs)
  // =========================================================================

  async getPublicListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<PublicListingFurnishingDto[]> {
    const records = await this.repo.findByListingId(scope, listingId);
    return records.map(toPublicListingFurnishingDto);
  }

  async getAdminListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<AdminListingFurnishingDto[]> {
    const records = await this.repo.findByListingId(scope, listingId);
    return records.map(toAdminListingFurnishingDto);
  }

  async getPublicListingFurnishingsMap(
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<Map<string, PublicListingFurnishingDto[]>> {
    const map = new Map<string, PublicListingFurnishingDto[]>();
    if (listingIds.length === 0) return map;
    const records = await this.repo.findByListingIds(scope, listingIds);
    for (const record of records) {
      const list = map.get(record.listingId) || [];
      list.push(toPublicListingFurnishingDto(record));
      map.set(record.listingId, list);
    }
    return map;
  }

  async getAdminListingFurnishingsMap(
    scope: FurnishingListingScope,
    listingIds: string[]
  ): Promise<Map<string, AdminListingFurnishingDto[]>> {
    const map = new Map<string, AdminListingFurnishingDto[]>();
    if (listingIds.length === 0) return map;
    const records = await this.repo.findByListingIds(scope, listingIds);
    for (const record of records) {
      const list = map.get(record.listingId) || [];
      list.push(toAdminListingFurnishingDto(record));
      map.set(record.listingId, list);
    }
    return map;
  }

  // Convenience scope aliases
  getPublicResaleFurnishings(listingId: string) {
    return this.getPublicListingFurnishings('RESALE', listingId);
  }
  getAdminResaleFurnishings(listingId: string) {
    return this.getAdminListingFurnishings('RESALE', listingId);
  }
  getPublicRentalFurnishings(listingId: string) {
    return this.getPublicListingFurnishings('RENTAL', listingId);
  }
  getAdminRentalFurnishings(listingId: string) {
    return this.getAdminListingFurnishings('RENTAL', listingId);
  }

  // =========================================================================
  // Listing Inventory Mutation Helpers
  // =========================================================================

  private async assertListingExists(
    scope: FurnishingListingScope,
    listingId: string
  ): Promise<void> {
    const exists =
      scope === 'RESALE'
        ? await this.resaleExists(listingId)
        : await this.rentalExists(listingId);
    if (!exists) {
      const label = scope === 'RESALE' ? 'Resale' : 'Rental';
      throw new FurnishingNotFoundError(`${label} listing "${listingId}" not found.`);
    }
  }

  async addListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    input: UpsertListingFurnishingInput
  ): Promise<AdminListingFurnishingDto> {
    await this.assertListingExists(scope, listingId);

    if (!input || typeof input.furnishingItemId !== 'string' || !input.furnishingItemId.trim()) {
      throw new FurnishingValidationError('furnishingItemId is required.');
    }

    const item = await this.repo.findCatalogueItemById(input.furnishingItemId.trim());
    if (!item) {
      throw new FurnishingValidationError(
        `Furnishing catalogue item "${input.furnishingItemId}" does not exist.`
      );
    }

    const validated = validateUpsertListingFurnishingInput(input, item);
    const created = await this.repo.addListingFurnishing(scope, listingId, validated);
    return toAdminListingFurnishingDto(created);
  }

  async updateListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier,
    input: UpdateListingFurnishingInput
  ): Promise<AdminListingFurnishingDto> {
    await this.assertListingExists(scope, listingId);

    if (!identifier.id && !identifier.furnishingItemId) {
      throw new FurnishingValidationError(
        'Either entry id or furnishingItemId is required to update a furnishing item.'
      );
    }

    const existing = await this.repo.findInventoryEntry(scope, listingId, identifier);
    if (!existing) {
      throw new FurnishingNotFoundError(
        'Furnishing inventory entry not found on this listing.'
      );
    }

    const item = await this.repo.findCatalogueItemById(existing.furnishingItemId);
    if (!item) {
      throw new FurnishingNotFoundError(
        `Furnishing catalogue item "${existing.furnishingItemId}" not found.`
      );
    }

    const validatedPatch = validateUpdateListingFurnishingInput(input, existing, item);
    const updated = await this.repo.updateListingFurnishing(
      scope,
      listingId,
      { id: existing.id },
      validatedPatch
    );
    if (!updated) {
      throw new FurnishingNotFoundError(
        'Furnishing inventory entry not found on this listing.'
      );
    }

    return toAdminListingFurnishingDto(updated);
  }

  async removeListingFurnishing(
    scope: FurnishingListingScope,
    listingId: string,
    identifier: ListingFurnishingIdentifier
  ): Promise<boolean> {
    await this.assertListingExists(scope, listingId);

    if (!identifier.id && !identifier.furnishingItemId) {
      throw new FurnishingValidationError(
        'Either entry id or furnishingItemId is required to remove a furnishing item.'
      );
    }

    return this.repo.removeListingFurnishing(scope, listingId, identifier);
  }

  async replaceListingFurnishings(
    scope: FurnishingListingScope,
    listingId: string,
    items: UpsertListingFurnishingInput[]
  ): Promise<AdminListingFurnishingDto[]> {
    await this.assertListingExists(scope, listingId);

    if (!Array.isArray(items)) {
      throw new FurnishingValidationError('items must be an array of furnishing entries.');
    }

    if (items.length === 0) {
      await this.repo.replaceListingFurnishings(scope, listingId, []);
      return [];
    }

    // Check duplicates first
    const seenIds = new Set<string>();
    const requestedIds: string[] = [];
    for (const entry of items) {
      if (!entry || typeof entry.furnishingItemId !== 'string' || !entry.furnishingItemId.trim()) {
        throw new FurnishingValidationError(
          'Every furnishing entry requires a valid furnishingItemId.'
        );
      }
      const trimmedId = entry.furnishingItemId.trim();
      if (seenIds.has(trimmedId)) {
        throw new FurnishingConflictError(
          `Duplicate furnishingItemId "${trimmedId}" in furnishing inventory payload.`
        );
      }
      seenIds.add(trimmedId);
      requestedIds.push(trimmedId);
    }

    const [catalogueItems, existingEntries] = await Promise.all([
      this.repo.findCatalogueItemsByIds(requestedIds),
      this.repo.findByListingId(scope, listingId),
    ]);

    const catalogueMap = new Map(catalogueItems.map((item) => [item.id, item]));
    const existingItemIds = new Set(existingEntries.map((entry) => entry.furnishingItemId));

    const validatedEntries: ValidatedListingFurnishingEntry[] = items.map((entry, index) => {
      const itemId = entry.furnishingItemId.trim();
      const catalogueItem = catalogueMap.get(itemId);
      if (!catalogueItem) {
        throw new FurnishingValidationError(
          `Furnishing catalogue item "${itemId}" does not exist.`
        );
      }
      return validateUpsertListingFurnishingInput(
        {
          ...entry,
          sortOrder: entry.sortOrder !== undefined ? entry.sortOrder : index * 10,
        },
        catalogueItem,
        { allowInactiveItem: existingItemIds.has(itemId) }
      );
    });

    const saved = await this.repo.replaceListingFurnishings(scope, listingId, validatedEntries);
    return saved.map(toAdminListingFurnishingDto);
  }
}

export const furnishingService = new FurnishingService();
