import {
  RentalListing,
  RentalListingMedia,
  RentalListingAmenity,
  ConfigurationTypology,
} from '../entities/rentalEntities';
import { resolveConfigurationTypology } from '../typology';
import { Amenity } from '../entities';
import { amenityRepository } from '../../../infrastructure/repositories/memory/projectRepositoryMemory';
import { getDb } from '../../../db/client';
import {
  PersistenceUnavailableError,
  isStrictTestEnvironment,
  resolveGuardedPersistenceBackend,
} from '../../../lib/persistenceGuard';
import { RentalListingRepositoryPostgres } from '../../../infrastructure/repositories/postgres/rentalRepositoryPostgres';

export type RentalSortOption =
  | 'newest'
  | 'created_desc'
  | 'updated_desc'
  | 'rent_asc'
  | 'rent_desc'
  | 'area_desc'
  | 'area_asc'
  | 'status_asc'
  | 'status_desc';

export interface RentalListingFilter {
  projectId?: string;
  projectLink?: 'LINKED' | 'UNLINKED';
  locationIds?: string[];
  lifecycleStatus?: string;
  verificationStatus?: string;
  listingPartyType?: string;
  bedroomCount?: number;
  minBedrooms?: number;
  minRent?: number;
  maxRent?: number;
  propertyType?: string;
  typology?: ConfigurationTypology;
  furnishing?: string;
  floorCategory?: string;
  facing?: string;
  possession?: string;
  onlyEligiblePublic?: boolean;
  sortBy?: RentalSortOption;
  limit?: number;
  offset?: number;
}

export interface ProjectRentalInventoryFacets {
  totalEligibleCount: number;
  filteredCount: number;
  verifiedCount: number;
  availableBhkCounts: number[];
  availableFurnishings?: string[];
  availableFloorCategories?: string[];
  availablePossessions?: string[];
  minRent: number | null;
  maxRent: number | null;
}

export type RentalListingCreateInput = Omit<
  RentalListing,
  'id' | 'createdAt' | 'updatedAt' | 'typology'
> & {
  typology?: ConfigurationTypology;
  id?: string;
};

function isEligibleRentalEntity(l: RentalListing): boolean {
  if (l.lifecycleStatus !== 'PUBLISHED') return false;
  if (typeof l.monthlyRent !== 'number' || !Number.isFinite(l.monthlyRent) || l.monthlyRent <= 0) return false;
  const hasConfig = typeof l.configuration === 'string' && l.configuration.trim().length > 0;
  const hasBedrooms = typeof l.bedroomCount === 'number' && Number.isFinite(l.bedroomCount) && l.bedroomCount > 0;
  const isStudio = l.typology === 'STUDIO';
  const isPlotWithArea =
    l.propertyType === 'PLOT' && typeof l.plotArea === 'number' && Number.isFinite(l.plotArea) && l.plotArea > 0;
  return hasConfig || hasBedrooms || isStudio || isPlotWithArea;
}

export interface RentalListingRepository {
  findById(id: string): Promise<RentalListing | null>;
  findByIds(ids: string[]): Promise<RentalListing[]>;
  findBySlug(slug: string): Promise<RentalListing | null>;
  findBySlugOrId(identifier: string): Promise<RentalListing | null>;
  findByProjectId(projectId: string): Promise<RentalListing[]>;
  findPublishedByProjectId(projectId: string): Promise<RentalListing[]>;
  findAll(filter?: RentalListingFilter): Promise<RentalListing[]>;
  count?(filter?: RentalListingFilter): Promise<number>;
  countAndFacetsForProject(projectId: string, filter?: RentalListingFilter): Promise<ProjectRentalInventoryFacets>;
  create(data: RentalListingCreateInput): Promise<RentalListing>;
  update(id: string, data: Partial<RentalListing>): Promise<RentalListing>;
  delete(id: string): Promise<boolean>;

  // Media
  findMediaByListingId(listingId: string): Promise<RentalListingMedia[]>;
  findMediaByListingIds(listingIds: string[]): Promise<RentalListingMedia[]>;
  findMediaById?(mediaId: string): Promise<RentalListingMedia | null>;
  addMedia(data: Omit<RentalListingMedia, 'id' | 'createdAt' | 'updatedAt'>): Promise<RentalListingMedia>;
  removeMedia(mediaId: string): Promise<boolean>;
  updateMedia(mediaId: string, data: Partial<RentalListingMedia>): Promise<RentalListingMedia | null>;

  // Amenities
  findAmenitiesByListingId(listingId: string): Promise<Amenity[]>;
  associateAmenity(rentalListingId: string, amenityId: string): Promise<void>;
  associateAmenitiesBatch?(
    rentalListingId: string,
    amenityIds: string[]
  ): Promise<import('../../amenities/amenityAssociationBatch').AmenityBatchAttachResult>;
  removeAmenity(rentalListingId: string, amenityId: string): Promise<void>;
  getActivePostgresDb?(): ReturnType<typeof getDb>;
}

const globalForRental = globalThis as unknown as {
  __gh_mem_rental_listings?: RentalListing[];
  __gh_mem_rental_media?: RentalListingMedia[];
  __gh_mem_rental_amenities?: RentalListingAmenity[];
};

export class RentalListingRepositoryMemory implements RentalListingRepository {
  private get listings(): RentalListing[] {
    if (!globalForRental.__gh_mem_rental_listings) {
      globalForRental.__gh_mem_rental_listings = [];
    }
    return globalForRental.__gh_mem_rental_listings;
  }
  private set listings(val: RentalListing[]) {
    globalForRental.__gh_mem_rental_listings = val;
  }

  private get mediaList(): RentalListingMedia[] {
    if (!globalForRental.__gh_mem_rental_media) {
      globalForRental.__gh_mem_rental_media = [];
    }
    return globalForRental.__gh_mem_rental_media;
  }
  private set mediaList(val: RentalListingMedia[]) {
    globalForRental.__gh_mem_rental_media = val;
  }

  private get listingAmenities(): RentalListingAmenity[] {
    if (!globalForRental.__gh_mem_rental_amenities) {
      globalForRental.__gh_mem_rental_amenities = [];
    }
    return globalForRental.__gh_mem_rental_amenities;
  }
  private set listingAmenities(val: RentalListingAmenity[]) {
    globalForRental.__gh_mem_rental_amenities = val;
  }

  private amenitiesStore: Amenity[] = [];

  constructor(amenitiesStore: Amenity[] = []) {
    const provider = (process.env.PERSISTENCE_PROVIDER || '').trim().toLowerCase();
    if (!isStrictTestEnvironment() || provider === 'postgres') {
      throw new PersistenceUnavailableError(
        'RentalListingRepositoryMemory is strictly restricted to isolated test execution (NODE_ENV=test).'
      );
    }
    this.amenitiesStore = amenitiesStore;
  }

  async findById(id: string): Promise<RentalListing | null> {
    return this.listings.find(l => l.id === id) || null;
  }

  async findByIds(ids: string[]): Promise<RentalListing[]> {
    const valid = new Set(ids.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean));
    if (valid.size === 0) return [];
    return this.listings.filter((l) => valid.has(l.id));
  }

  async findBySlug(slug: string): Promise<RentalListing | null> {
    return this.listings.find(l => l.slug === slug) || null;
  }

  async findBySlugOrId(identifier: string): Promise<RentalListing | null> {
    if (!identifier || typeof identifier !== 'string') return null;
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    return this.listings.find(l => l.id === trimmed) || this.listings.find(l => l.slug === trimmed) || null;
  }

  async findByProjectId(projectId: string): Promise<RentalListing[]> {
    return this.listings.filter(l => l.projectId === projectId);
  }

  async findPublishedByProjectId(projectId: string): Promise<RentalListing[]> {
    return this.listings.filter(l => l.projectId === projectId && l.lifecycleStatus === 'PUBLISHED');
  }

  private applyFilterAndSort(items: RentalListing[], filter?: RentalListingFilter): RentalListing[] {
    let result = [...items];
    if (filter) {
      if (filter.projectId) {
        result = result.filter(l => l.projectId === filter.projectId);
      }
      if (filter.projectLink === 'LINKED') {
        result = result.filter(l => Boolean(l.projectId));
      } else if (filter.projectLink === 'UNLINKED') {
        result = result.filter(l => !l.projectId);
      }
      if (filter.locationIds !== undefined) {
        const locSet = new Set(filter.locationIds.filter(Boolean));
        if (locSet.size === 0) return [];
        result = result.filter(l => Boolean(l.locationId && locSet.has(l.locationId)));
      }
      if (filter.onlyEligiblePublic) {
        result = result.filter(isEligibleRentalEntity);
      }
      if (filter.lifecycleStatus) {
        result = result.filter(l => l.lifecycleStatus === filter.lifecycleStatus);
      }
      if (filter.verificationStatus) {
        result = result.filter(l => l.verificationStatus === filter.verificationStatus);
      }
      if (filter.listingPartyType) {
        result = result.filter(l => l.listingPartyType === filter.listingPartyType);
      }
      if (filter.bedroomCount !== undefined) {
        result = result.filter(l => l.bedroomCount === filter.bedroomCount);
      }
      if (filter.minBedrooms !== undefined) {
        result = result.filter(
          l => typeof l.bedroomCount === 'number' && l.bedroomCount >= filter.minBedrooms!
        );
      }
      if (filter.minRent !== undefined) {
        result = result.filter(l => l.monthlyRent >= filter.minRent!);
      }
      if (filter.maxRent !== undefined) {
        result = result.filter(l => l.monthlyRent <= filter.maxRent!);
      }
      if (filter.propertyType) {
        result = result.filter(l => l.propertyType === filter.propertyType);
      }
      if (filter.typology) {
        result = result.filter(l => l.typology === filter.typology);
      }
      if (filter.furnishing) {
        result = result.filter(l => l.furnishing === filter.furnishing);
      }
      if (filter.floorCategory) {
        result = result.filter(l => l.floorCategory === filter.floorCategory);
      }
      if (filter.facing) {
        result = result.filter(l => l.facing === filter.facing);
      }
      if (filter.possession) {
        if (filter.possession === 'READY') {
          result = result.filter(l => l.possession === 'READY' || (l.possession as string) === 'READY_TO_MOVE');
        } else {
          result = result.filter(l => l.possession === filter.possession);
        }
      }

      const sortBy = filter.sortBy || 'newest';
      result.sort((a, b) => {
        if (sortBy === 'updated_desc') {
          const updDiff = b.updatedAt.getTime() - a.updatedAt.getTime();
          if (updDiff !== 0) return updDiff;
        } else if (sortBy === 'rent_asc') {
          if (a.monthlyRent !== b.monthlyRent) return a.monthlyRent - b.monthlyRent;
        } else if (sortBy === 'rent_desc') {
          if (a.monthlyRent !== b.monthlyRent) return b.monthlyRent - a.monthlyRent;
        } else if (sortBy === 'area_desc') {
          const areaA = a.carpetArea ?? a.plotArea ?? -1;
          const areaB = b.carpetArea ?? b.plotArea ?? -1;
          if (areaA !== areaB) return areaB - areaA;
        } else if (sortBy === 'area_asc') {
          const areaA = a.carpetArea ?? a.plotArea ?? Number.POSITIVE_INFINITY;
          const areaB = b.carpetArea ?? b.plotArea ?? Number.POSITIVE_INFINITY;
          if (areaA !== areaB) return areaA - areaB;
        } else if (sortBy === 'status_asc') {
          const cmp = String(a.lifecycleStatus).localeCompare(String(b.lifecycleStatus));
          if (cmp !== 0) return cmp;
        } else if (sortBy === 'status_desc') {
          const cmp = String(b.lifecycleStatus).localeCompare(String(a.lifecycleStatus));
          if (cmp !== 0) return cmp;
        }
        const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
        if (timeDiff !== 0) return timeDiff;
        return a.id.localeCompare(b.id);
      });
    }
    return result;
  }

  async count(filter?: RentalListingFilter): Promise<number> {
    return this.applyFilterAndSort(this.listings, filter).length;
  }

  async findAll(filter?: RentalListingFilter): Promise<RentalListing[]> {
    let result = this.applyFilterAndSort(this.listings, filter);
    if (filter?.offset !== undefined && filter.offset > 0) {
      result = result.slice(filter.offset);
    }
    if (filter?.limit !== undefined && filter.limit >= 0) {
      result = result.slice(0, filter.limit);
    }
    return result;
  }

  async countAndFacetsForProject(projectId: string, filter?: RentalListingFilter): Promise<ProjectRentalInventoryFacets> {
    const baseEligible = this.listings.filter(
      l => l.projectId === projectId && isEligibleRentalEntity(l)
    );
    const totalEligibleCount = baseEligible.length;
    const verifiedCount = baseEligible.filter(l => l.verificationStatus === 'VERIFIED').length;
    const bhkSet = new Set<number>();
    const furnishSet = new Set<string>();
    const floorSet = new Set<string>();
    const possessionSet = new Set<string>();
    let minRent: number | null = null;
    let maxRent: number | null = null;

    for (const item of baseEligible) {
      if (typeof item.bedroomCount === 'number' && Number.isFinite(item.bedroomCount) && item.bedroomCount > 0) {
        bhkSet.add(item.bedroomCount);
      }
      if (item.furnishing) furnishSet.add(item.furnishing);
      if (item.floorCategory) floorSet.add(item.floorCategory);
      if (item.possession) {
        possessionSet.add((item.possession as string) === 'READY_TO_MOVE' ? 'READY' : item.possession);
      }
      if (minRent === null || item.monthlyRent < minRent) minRent = item.monthlyRent;
      if (maxRent === null || item.monthlyRent > maxRent) maxRent = item.monthlyRent;
    }

    const availableBhkCounts = Array.from(bhkSet).sort((a, b) => a - b);

    const filteredItems = this.applyFilterAndSort(baseEligible, {
      ...filter,
      projectId,
      lifecycleStatus: 'PUBLISHED',
      onlyEligiblePublic: true,
    });

    return {
      totalEligibleCount,
      filteredCount: filteredItems.length,
      verifiedCount,
      availableBhkCounts,
      availableFurnishings: Array.from(furnishSet),
      availableFloorCategories: Array.from(floorSet),
      availablePossessions: Array.from(possessionSet),
      minRent,
      maxRent,
    };
  }

  async create(data: RentalListingCreateInput): Promise<RentalListing> {
    const now = new Date();
    const id = data.id || `rent_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const listing: RentalListing = {
      ...data,
      typology: resolveConfigurationTypology(data.typology, data.propertyType),
      projectConfigurationId: data.projectConfigurationId ?? null,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.listings.push(listing);
    return listing;
  }

  async update(id: string, data: Partial<RentalListing>): Promise<RentalListing> {
    const index = this.listings.findIndex(l => l.id === id);
    if (index === -1) {
      throw new Error(`Rental listing ${id} not found.`);
    }
    const updated: RentalListing = {
      ...this.listings[index],
      ...data,
      updatedAt: new Date(),
    };
    this.listings[index] = updated;
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const index = this.listings.findIndex(l => l.id === id);
    if (index === -1) return false;
    this.listings.splice(index, 1);
    this.mediaList = this.mediaList.filter(m => m.rentalListingId !== id);
    this.listingAmenities = this.listingAmenities.filter(la => la.rentalListingId !== id);
    return true;
  }

  async findMediaByListingId(listingId: string): Promise<RentalListingMedia[]> {
    return this.mediaList.filter(m => m.rentalListingId === listingId);
  }

  async findMediaByListingIds(listingIds: string[]): Promise<RentalListingMedia[]> {
    const set = new Set(listingIds);
    return this.mediaList.filter(m => set.has(m.rentalListingId));
  }

  async findMediaById(mediaId: string): Promise<RentalListingMedia | null> {
    return this.mediaList.find(m => m.id === mediaId) || null;
  }

  async addMedia(data: Omit<RentalListingMedia, 'id' | 'createdAt' | 'updatedAt'>): Promise<RentalListingMedia> {
    const now = new Date();
    const id = `rmed_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    if (data.isFeatured) {
      for (let i = 0; i < this.mediaList.length; i++) {
        if (this.mediaList[i].rentalListingId === data.rentalListingId && this.mediaList[i].isFeatured) {
          this.mediaList[i] = { ...this.mediaList[i], isFeatured: false, updatedAt: now };
        }
      }
    }
    const media: RentalListingMedia = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.mediaList.push(media);
    return media;
  }

  async removeMedia(mediaId: string): Promise<boolean> {
    const index = this.mediaList.findIndex(m => m.id === mediaId);
    if (index === -1) return false;
    this.mediaList.splice(index, 1);
    return true;
  }

  async updateMedia(mediaId: string, data: Partial<RentalListingMedia>): Promise<RentalListingMedia | null> {
    const index = this.mediaList.findIndex(m => m.id === mediaId);
    if (index === -1) return null;
    const now = new Date();
    if (data.isFeatured === true) {
      const parentId = this.mediaList[index].rentalListingId;
      for (let i = 0; i < this.mediaList.length; i++) {
        if (this.mediaList[i].rentalListingId === parentId && i !== index && this.mediaList[i].isFeatured) {
          this.mediaList[i] = { ...this.mediaList[i], isFeatured: false, updatedAt: now };
        }
      }
    }
    this.mediaList[index] = {
      ...this.mediaList[index],
      ...data,
      updatedAt: now,
    };
    return this.mediaList[index];
  }

  async findAmenitiesByListingId(listingId: string): Promise<Amenity[]> {
    const links = this.listingAmenities.filter(la => la.rentalListingId === listingId);
    const amenityIds = links.map(l => l.amenityId);
    if (amenityIds.length === 0) return [];
    if (this.amenitiesStore.length > 0) {
      const set = new Set(amenityIds);
      return this.amenitiesStore.filter(a => set.has(a.id));
    }
    return amenityRepository.findByIds(amenityIds);
  }

  async associateAmenity(rentalListingId: string, amenityId: string): Promise<void> {
    if (!this.listingAmenities.some(la => la.rentalListingId === rentalListingId && la.amenityId === amenityId)) {
      this.listingAmenities.push({
        id: `lam_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        rentalListingId,
        amenityId,
      });
    }
  }

  async associateAmenitiesBatch(
    rentalListingId: string,
    amenityIds: string[]
  ): Promise<import('../../amenities/amenityAssociationBatch').AmenityBatchAttachResult> {
    const uniqueIds = Array.from(
      new Set(amenityIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
    );
    const availableMaster =
      this.amenitiesStore.length > 0 ? this.amenitiesStore : await amenityRepository.findAll();
    const validMasterSet = new Set(availableMaster.map((a) => a.id));

    const invalidIds = uniqueIds.filter((id) => !validMasterSet.has(id));
    if (invalidIds.length > 0) {
      return {
        attachedCount: 0,
        skippedCount: 0,
        failedCount: invalidIds.length,
        attachedIds: [],
        skippedIds: [],
        invalidIds,
        results: uniqueIds.map((id) => ({
          amenityId: id,
          status: 'INVALID' as const,
          message: validMasterSet.has(id)
            ? 'Batch aborted because one or more amenity IDs were invalid.'
            : `Master amenity "${id}" does not exist.`,
        })),
      };
    }

    const existingSet = new Set(
      this.listingAmenities
        .filter((la) => la.rentalListingId === rentalListingId)
        .map((la) => la.amenityId)
    );
    const attachedIds: string[] = [];
    const skippedIds: string[] = [];
    const results: import('../../amenities/amenityAssociationBatch').AmenityBatchItemResult[] = [];

    for (const amenityId of uniqueIds) {
      if (existingSet.has(amenityId)) {
        skippedIds.push(amenityId);
        results.push({
          amenityId,
          status: 'ALREADY_ATTACHED',
          message: 'Already attached to this rental listing.',
        });
        continue;
      }
      this.listingAmenities.push({
        id: `lam_${crypto.randomUUID()}`,
        rentalListingId,
        amenityId,
      });
      existingSet.add(amenityId);
      attachedIds.push(amenityId);
      results.push({
        amenityId,
        status: 'ATTACHED',
        message: 'Attached to rental listing.',
      });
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
  }

  async removeAmenity(rentalListingId: string, amenityId: string): Promise<void> {
    this.listingAmenities = this.listingAmenities.filter(
      la => !(la.rentalListingId === rentalListingId && la.amenityId === amenityId)
    );
  }
}

export interface GuardedRentalRepositoryOptions {
  allowTestMemoryPersistence?: boolean;
  dbResolver?: () => ReturnType<typeof getDb>;
  amenitiesStore?: Amenity[];
}

export class GuardedRentalListingRepository implements RentalListingRepository {
  private allowTestMemoryPersistence: boolean;
  private readonly dbResolver: () => ReturnType<typeof getDb>;
  private readonly amenitiesStore: Amenity[];
  private pgRepo: RentalListingRepositoryPostgres | null = null;
  private memRepo: RentalListingRepositoryMemory | null = null;

  constructor(options?: GuardedRentalRepositoryOptions) {
    this.allowTestMemoryPersistence = Boolean(options?.allowTestMemoryPersistence);
    this.dbResolver = options?.dbResolver ?? (() => getDb());
    this.amenitiesStore = options?.amenitiesStore ?? [];
  }

  static createForTesting(
    options?: Omit<GuardedRentalRepositoryOptions, 'allowTestMemoryPersistence'>
  ): GuardedRentalListingRepository {
    if (!isStrictTestEnvironment()) {
      throw new PersistenceUnavailableError(
        'In-memory rental test repository construction is strictly restricted to NODE_ENV=test.'
      );
    }
    return new GuardedRentalListingRepository({
      ...options,
      allowTestMemoryPersistence: true,
    });
  }

  enableTestMemoryPersistence(enabled: boolean = true): void {
    if (enabled && !isStrictTestEnvironment()) {
      throw new PersistenceUnavailableError(
        'In-memory rental persistence is permitted only in an explicit test environment (NODE_ENV=test).'
      );
    }
    this.allowTestMemoryPersistence = enabled;
    if (!enabled) {
      this.memRepo = null;
    }
  }

  clearMemoryForTesting(): void {
    if (!isStrictTestEnvironment() || !this.allowTestMemoryPersistence) {
      throw new PersistenceUnavailableError(
        'Clearing in-memory rental state requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    globalForRental.__gh_mem_rental_listings = [];
    globalForRental.__gh_mem_rental_media = [];
    globalForRental.__gh_mem_rental_amenities = [];
  }

  private resolveDelegate(): RentalListingRepository {
    const backend = resolveGuardedPersistenceBackend({
      domain: 'Rental listing',
      allowTestMemoryPersistence: this.allowTestMemoryPersistence,
      dbResolver: this.dbResolver,
    });

    if (backend.mode === 'postgres') {
      if (!this.pgRepo) {
        this.pgRepo = new RentalListingRepositoryPostgres(this.dbResolver);
      }
      return this.pgRepo;
    }

    if (!this.memRepo) {
      this.memRepo = new RentalListingRepositoryMemory(this.amenitiesStore);
    }
    return this.memRepo;
  }

  getActivePostgresDb(): ReturnType<typeof getDb> {
    const backend = resolveGuardedPersistenceBackend({
      domain: 'Rental listing',
      allowTestMemoryPersistence: this.allowTestMemoryPersistence,
      dbResolver: this.dbResolver,
    });
    return backend.mode === 'postgres' ? backend.db : null;
  }

  findById(id: string): Promise<RentalListing | null> {
    return this.resolveDelegate().findById(id);
  }
  findByIds(ids: string[]): Promise<RentalListing[]> {
    return this.resolveDelegate().findByIds(ids);
  }
  findBySlug(slug: string): Promise<RentalListing | null> {
    return this.resolveDelegate().findBySlug(slug);
  }
  findBySlugOrId(identifier: string): Promise<RentalListing | null> {
    return this.resolveDelegate().findBySlugOrId(identifier);
  }
  findByProjectId(projectId: string): Promise<RentalListing[]> {
    return this.resolveDelegate().findByProjectId(projectId);
  }
  findPublishedByProjectId(projectId: string): Promise<RentalListing[]> {
    return this.resolveDelegate().findPublishedByProjectId(projectId);
  }
  findAll(filter?: RentalListingFilter): Promise<RentalListing[]> {
    return this.resolveDelegate().findAll(filter);
  }
  async count(filter?: RentalListingFilter): Promise<number> {
    const delegate = this.resolveDelegate();
    if (typeof delegate.count === 'function') {
      return delegate.count(filter);
    }
    const all = await delegate.findAll({ ...filter, limit: undefined, offset: undefined });
    return all.length;
  }
  countAndFacetsForProject(
    projectId: string,
    filter?: RentalListingFilter
  ): Promise<ProjectRentalInventoryFacets> {
    return this.resolveDelegate().countAndFacetsForProject(projectId, filter);
  }
  create(
    data: RentalListingCreateInput
  ): Promise<RentalListing> {
    return this.resolveDelegate().create(data);
  }
  update(id: string, data: Partial<RentalListing>): Promise<RentalListing> {
    return this.resolveDelegate().update(id, data);
  }
  delete(id: string): Promise<boolean> {
    return this.resolveDelegate().delete(id);
  }
  findMediaByListingId(listingId: string): Promise<RentalListingMedia[]> {
    return this.resolveDelegate().findMediaByListingId(listingId);
  }
  findMediaByListingIds(listingIds: string[]): Promise<RentalListingMedia[]> {
    return this.resolveDelegate().findMediaByListingIds(listingIds);
  }
  findMediaById(mediaId: string): Promise<RentalListingMedia | null> {
    const delegate = this.resolveDelegate();
    if (typeof delegate.findMediaById === 'function') {
      return delegate.findMediaById(mediaId);
    }
    return Promise.resolve(null);
  }
  addMedia(
    data: Omit<RentalListingMedia, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<RentalListingMedia> {
    return this.resolveDelegate().addMedia(data);
  }
  removeMedia(mediaId: string): Promise<boolean> {
    return this.resolveDelegate().removeMedia(mediaId);
  }
  updateMedia(
    mediaId: string,
    data: Partial<RentalListingMedia>
  ): Promise<RentalListingMedia | null> {
    return this.resolveDelegate().updateMedia(mediaId, data);
  }
  findAmenitiesByListingId(listingId: string): Promise<Amenity[]> {
    return this.resolveDelegate().findAmenitiesByListingId(listingId);
  }
  associateAmenity(rentalListingId: string, amenityId: string): Promise<void> {
    return this.resolveDelegate().associateAmenity(rentalListingId, amenityId);
  }
  associateAmenitiesBatch(
    rentalListingId: string,
    amenityIds: string[]
  ): Promise<import('../../amenities/amenityAssociationBatch').AmenityBatchAttachResult> {
    const delegate = this.resolveDelegate();
    if (typeof delegate.associateAmenitiesBatch === 'function') {
      return delegate.associateAmenitiesBatch(rentalListingId, amenityIds);
    }
    throw new Error('Batch amenity association is not supported by the active rental repository.');
  }
  removeAmenity(rentalListingId: string, amenityId: string): Promise<void> {
    return this.resolveDelegate().removeAmenity(rentalListingId, amenityId);
  }
}

export const rentalListingRepository = new GuardedRentalListingRepository();

