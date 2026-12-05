import {
  Customer,
  CustomerDto,
  SavedItem,
  SavedItemSummary,
  SavedItemDto,
  SavedItemResourceType,
  RecentlyViewed,
  RecentlyViewedDto,
  CustomerPreferences,
  CustomerPreferencesDto,
  UpdateCustomerProfileDto,
  UpdateCustomerPreferencesDto,
  PersonalizedDiscoveryDto,
} from '../entities.ts';
import {
  customerRepository,
  savedItemRepository,
  recentlyViewedRepository,
  customerPreferenceRepository,
} from '../repositories/index.ts';
import {
  projectRepository,
  projectMediaRepository,
} from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { developerRepository } from '../../../infrastructure/repositories/memory/developerRepositoryMemory.ts';
import { resaleListingRepository } from '../../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../../projects/repositories/rentalRepository.ts';
import { resaleListingService } from '../../projects/services/resaleService.ts';
import { rentalListingService } from '../../projects/services/rentalService.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class CustomerService {
  /**
   * Helper to format Indian price in Lacs / Crores
   */
  private formatPrice(amount?: number | null): string | undefined {
    if (amount === undefined || amount === null || isNaN(amount)) return undefined;
    if (amount >= 10_000_000) {
      const cr = (amount / 10_000_000).toFixed(2).replace(/\.00$/, '');
      return `₹${cr} Cr`;
    }
    if (amount >= 100_000) {
      const l = (amount / 100_000).toFixed(2).replace(/\.00$/, '');
      return `₹${l} L`;
    }
    return `₹${amount.toLocaleString('en-IN')}`;
  }

  /**
   * Sanitizes Customer entity into CustomerDto (no passwordHash or private secrets)
   */
  private mapCustomerToDto(customer: Customer): CustomerDto {
    return {
      id: customer.id,
      email: customer.email || null,
      phone: customer.phone || null,
      name: customer.name,
      accountType: customer.accountType || null,
      avatarUrl: customer.avatarUrl || null,
      status: customer.status,
      createdAt: customer.createdAt.toISOString(),
    };
  }

  /**
   * Maps CustomerPreferences to CustomerPreferencesDto
   */
  private mapPreferencesToDto(prefs: CustomerPreferences): CustomerPreferencesDto {
    return {
      preferredMode: prefs.preferredMode,
      preferredLocations: prefs.preferredLocations || [],
      preferredBhk: prefs.preferredBhk || [],
      preferredPropertyTypes: prefs.preferredPropertyTypes || [],
      budgetMin: prefs.budgetMin ?? null,
      budgetMax: prefs.budgetMax ?? null,
      emailAlertsEnabled: prefs.emailAlertsEnabled ?? true,
      inAppAlertsEnabled: prefs.inAppAlertsEnabled ?? true,
      newLaunchAlerts: prefs.newLaunchAlerts ?? true,
      priceDropAlerts: prefs.priceDropAlerts ?? true,
      projectStatusAlerts: prefs.projectStatusAlerts ?? true,
      reraAlerts: prefs.reraAlerts ?? true,
      priceChangeAlerts: prefs.priceChangeAlerts ?? true,
      configurationAlerts: prefs.configurationAlerts ?? true,
      locationAlerts: prefs.locationAlerts ?? true,
      resaleAlerts: prefs.resaleAlerts ?? true,
      rentalAlerts: prefs.rentalAlerts ?? true,
      marketingEmailsEnabled: prefs.marketingEmailsEnabled ?? false,
      updatedAt: prefs.updatedAt.toISOString(),
    };
  }

  /**
   * Enriches resource details for SavedItem and RecentlyViewed
   */
  async enrichResource(
    resourceType: SavedItemResourceType,
    resourceId: string
  ): Promise<SavedItemSummary> {
    try {
      if (resourceType === 'PROJECT') {
        const project =
          (await projectRepository.findById(resourceId)) ||
          (await projectRepository.findBySlug(resourceId));

        if (!project) {
          return {
            id: resourceId,
            title: 'Project not available',
            slug: resourceId,
            url: `/projects/${resourceId}`,
            isAvailable: false,
            unavailableReason: 'This project is no longer available.',
          };
        }

        const isPublished =
          (project as any).lifecycleStatus === 'PUBLISHED' ||
          (project as any).isPublished === true;

        let locationName: string | undefined;
        if (project.locationId) {
          const loc = await locationRepository.findById(project.locationId);
          locationName = loc?.name;
        }

        let developerName: string | undefined;
        if (project.developerId) {
          const dev = await developerRepository.findById(project.developerId);
          developerName = dev?.name;
        }

        let imageUrl: string | undefined;
        const media = await projectMediaRepository.findByProjectId(project.id);
        if (media && media.length > 0) {
          const featured = media.find((m) => m.isFeatured);
          imageUrl = featured?.url || media[0].url;
        }

        return {
          id: project.id,
          title: project.name,
          subtitle: locationName ? `In ${locationName}` : undefined,
          slug: project.slug,
          url: `/projects/${project.slug}`,
          imageUrl,
          priceDisplay: this.formatPrice((project as any).startingPrice),
          locationName,
          developerName,
          stageOrStatus: (project as any).status || 'NEW LAUNCH',
          isAvailable: isPublished,
          unavailableReason: !isPublished ? 'Project is not currently published' : undefined,
        };
      }

      if (resourceType === 'RESALE_LISTING') {
        let listing: any = null;
        try {
          listing = await (resaleListingService as any).getListingById(resourceId);
        } catch {
          // Fallback to checking by ID
        }

        if (!listing) {
          return {
            id: resourceId,
            title: 'Resale property not available',
            slug: resourceId,
            url: `/buy/${resourceId}`,
            isAvailable: false,
            unavailableReason: 'This resale listing is no longer available.',
          };
        }

        const isPublished = listing.lifecycleStatus === 'PUBLISHED';
        const price =
          listing.pricing?.expectedPrice || listing.expectedPrice || listing.price;

        let locationName = listing.locationName;
        if (!locationName && listing.locationId) {
          const loc = await locationRepository.findById(listing.locationId);
          locationName = loc?.name;
        }

        return {
          id: listing.id,
          title: listing.title || `${listing.bhk || 3} BHK Resale Home`,
          subtitle: locationName ? `In ${locationName}` : undefined,
          slug: listing.slug || listing.id,
          url: `/buy/${listing.slug || listing.id}`,
          imageUrl: listing.media?.[0]?.url || listing.coverImage,
          priceDisplay: this.formatPrice(price),
          locationName,
          stageOrStatus: listing.possessionStatus || 'READY TO MOVE',
          isAvailable: isPublished,
          unavailableReason: !isPublished ? 'Listing is no longer active' : undefined,
        };
      }

      if (resourceType === 'RENTAL_LISTING') {
        let listing: any = null;
        try {
          listing = await (rentalListingService as any).getListingById(resourceId);
        } catch {
          // Fallback
        }

        if (!listing) {
          return {
            id: resourceId,
            title: 'Rental property not available',
            slug: resourceId,
            url: `/rent/${resourceId}`,
            isAvailable: false,
            unavailableReason: 'This rental listing is no longer available.',
          };
        }

        const isPublished = listing.lifecycleStatus === 'PUBLISHED';
        const rent =
          listing.pricing?.monthlyRent || listing.monthlyRent || listing.rent;

        let locationName = listing.locationName;
        if (!locationName && listing.locationId) {
          const loc = await locationRepository.findById(listing.locationId);
          locationName = loc?.name;
        }

        return {
          id: listing.id,
          title: listing.title || `${listing.bhk || 2} BHK Rental Home`,
          subtitle: locationName ? `In ${locationName}` : undefined,
          slug: listing.slug || listing.id,
          url: `/rent/${listing.slug || listing.id}`,
          imageUrl: listing.media?.[0]?.url || listing.coverImage,
          priceDisplay: rent ? `${this.formatPrice(rent)}/month` : undefined,
          locationName,
          stageOrStatus: listing.furnishingStatus || 'FURNISHED',
          isAvailable: isPublished,
          unavailableReason: !isPublished ? 'Rental listing is no longer active' : undefined,
        };
      }
    } catch (err) {
      console.error('Error enriching resource:', err);
    }

    return {
      id: resourceId,
      title: 'Property',
      slug: resourceId,
      url: '#',
      isAvailable: false,
      unavailableReason: 'Unable to load property details',
    };
  }

  /**
   * Batch-enriches heterogeneous customer resources (PROJECT, RESALE_LISTING, RENTAL_LISTING)
   * using set-based `findByIds` / `findByProjectIds` / `findMediaByListingIds` queries.
   */
  async enrichResourcesBatch(
    entries: Array<{ resourceType: SavedItemResourceType; resourceId: string }>
  ): Promise<Map<string, SavedItemSummary>> {
    const result = new Map<string, SavedItemSummary>();
    if (!entries || entries.length === 0) return result;

    const projectInputs: string[] = [];
    const resaleInputs: string[] = [];
    const rentalInputs: string[] = [];
    const seenKeys = new Set<string>();

    for (const e of entries) {
      const key = `${e.resourceType}:${e.resourceId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (e.resourceType === 'PROJECT') projectInputs.push(e.resourceId);
      else if (e.resourceType === 'RESALE_LISTING') resaleInputs.push(e.resourceId);
      else if (e.resourceType === 'RENTAL_LISTING') rentalInputs.push(e.resourceId);
    }

    const projectUuidInputs = projectInputs.filter((id) => UUID_REGEX.test(id));
    const projectSlugInputs = projectInputs.filter((id) => !UUID_REGEX.test(id));

    const [
      projectsByUuid,
      projectsBySlugList,
      resaleByIdList,
      rentalByIdList,
    ] = await Promise.all([
      projectUuidInputs.length > 0
        ? projectRepository.findByIds(projectUuidInputs).catch(() => [])
        : Promise.resolve([]),
      projectSlugInputs.length > 0
        ? Promise.all(
            projectSlugInputs.map((slug) => projectRepository.findBySlug(slug).catch(() => null))
          )
        : Promise.resolve([]),
      resaleInputs.length > 0
        ? resaleListingRepository.findByIds(resaleInputs).catch(() => [])
        : Promise.resolve([]),
      rentalInputs.length > 0
        ? rentalListingRepository.findByIds(rentalInputs).catch(() => [])
        : Promise.resolve([]),
    ]);

    const projectByInput = new Map<string, any>();
    for (const p of projectsByUuid) {
      if (p) projectByInput.set(p.id, p);
    }
    projectSlugInputs.forEach((slug, idx) => {
      const p = projectsBySlugList[idx];
      if (p) projectByInput.set(slug, p);
    });

    const resaleByInput = new Map<string, any>();
    for (const r of resaleByIdList) {
      if (r) resaleByInput.set(r.id, r);
    }
    const unmatchedResaleInputs = resaleInputs.filter((id) => !resaleByInput.has(id));
    if (unmatchedResaleInputs.length > 0) {
      const slugFallbacks = await Promise.all(
        unmatchedResaleInputs.map((id) => resaleListingRepository.findBySlug(id).catch(() => null))
      );
      unmatchedResaleInputs.forEach((inputId, idx) => {
        if (slugFallbacks[idx]) resaleByInput.set(inputId, slugFallbacks[idx]);
      });
    }

    const rentalByInput = new Map<string, any>();
    for (const r of rentalByIdList) {
      if (r) rentalByInput.set(r.id, r);
    }
    const unmatchedRentalInputs = rentalInputs.filter((id) => !rentalByInput.has(id));
    if (unmatchedRentalInputs.length > 0) {
      const slugFallbacks = await Promise.all(
        unmatchedRentalInputs.map((id) => rentalListingRepository.findBySlug(id).catch(() => null))
      );
      unmatchedRentalInputs.forEach((inputId, idx) => {
        if (slugFallbacks[idx]) rentalByInput.set(inputId, slugFallbacks[idx]);
      });
    }

    // Fetch parent projects for any resale/rental listings linked to a projectId
    const linkedListingProjectIds = new Set<string>();
    for (const r of resaleByInput.values()) {
      if (r?.projectId) linkedListingProjectIds.add(r.projectId);
    }
    for (const r of rentalByInput.values()) {
      if (r?.projectId) linkedListingProjectIds.add(r.projectId);
    }
    const missingParentProjectIds = Array.from(linkedListingProjectIds).filter(
      (pid) => !Array.from(projectByInput.values()).some((p) => p.id === pid)
    );
    const parentProjects =
      missingParentProjectIds.length > 0
        ? await projectRepository.findByIds(missingParentProjectIds).catch(() => [])
        : [];

    const allProjectsMap = new Map<string, any>();
    for (const p of projectByInput.values()) allProjectsMap.set(p.id, p);
    for (const p of parentProjects) allProjectsMap.set(p.id, p);

    const directProjectIds = Array.from(new Set(Array.from(projectByInput.values()).map((p) => p.id)));
    const locationIdsSet = new Set<string>();
    const developerIdsSet = new Set<string>();

    for (const p of allProjectsMap.values()) {
      if (p.locationId) locationIdsSet.add(p.locationId);
      if (p.developerId) developerIdsSet.add(p.developerId);
    }
    for (const r of resaleByInput.values()) {
      if (r?.locationId) locationIdsSet.add(r.locationId);
    }
    for (const r of rentalByInput.values()) {
      if (r?.locationId) locationIdsSet.add(r.locationId);
    }

    const foundResaleIds = Array.from(new Set(Array.from(resaleByInput.values()).map((r) => r.id)));
    const foundRentalIds = Array.from(new Set(Array.from(rentalByInput.values()).map((r) => r.id)));

    const [locs, devs, projMediaList, resaleMediaList, rentalMediaList] = await Promise.all([
      locationIdsSet.size > 0
        ? locationRepository.findByIds(Array.from(locationIdsSet)).catch(() => [])
        : Promise.resolve([]),
      developerIdsSet.size > 0
        ? developerRepository.findByIds(Array.from(developerIdsSet)).catch(() => [])
        : Promise.resolve([]),
      directProjectIds.length > 0
        ? projectMediaRepository.findByProjectIds(directProjectIds).catch(() => [])
        : Promise.resolve([]),
      foundResaleIds.length > 0
        ? resaleListingRepository.findMediaByListingIds(foundResaleIds).catch(() => [])
        : Promise.resolve([]),
      foundRentalIds.length > 0
        ? rentalListingRepository.findMediaByListingIds(foundRentalIds).catch(() => [])
        : Promise.resolve([]),
    ]);

    const locById = new Map(locs.map((l) => [l.id, l]));
    const devById = new Map(devs.map((d) => [d.id, d]));

    const projMediaById = new Map<string, any[]>();
    for (const m of projMediaList) {
      const arr = projMediaById.get(m.projectId) || [];
      arr.push(m);
      projMediaById.set(m.projectId, arr);
    }

    const resaleMediaById = new Map<string, any[]>();
    for (const m of resaleMediaList) {
      const arr = resaleMediaById.get(m.resaleListingId) || [];
      arr.push(m);
      resaleMediaById.set(m.resaleListingId, arr);
    }

    const rentalMediaById = new Map<string, any[]>();
    for (const m of rentalMediaList) {
      const arr = rentalMediaById.get(m.rentalListingId) || [];
      arr.push(m);
      rentalMediaById.set(m.rentalListingId, arr);
    }

    for (const inputId of projectInputs) {
      const project = projectByInput.get(inputId);
      if (!project) {
        result.set(`PROJECT:${inputId}`, {
          id: inputId,
          title: 'Project not available',
          slug: inputId,
          url: `/projects/${inputId}`,
          isAvailable: false,
          unavailableReason: 'This project is no longer available.',
        });
        continue;
      }

      const isPublished =
        (project as any).lifecycleStatus === 'PUBLISHED' ||
        (project as any).isPublished === true;
      const locationName = project.locationId ? locById.get(project.locationId)?.name : undefined;
      const developerName = project.developerId ? devById.get(project.developerId)?.name : undefined;
      const media = projMediaById.get(project.id) || [];
      const featured = media.find((m) => m.isFeatured);
      const imageUrl = media.length > 0 ? featured?.url || media[0].url : undefined;

      result.set(`PROJECT:${inputId}`, {
        id: project.id,
        title: project.name,
        subtitle: locationName ? `In ${locationName}` : undefined,
        slug: project.slug,
        url: `/projects/${project.slug}`,
        imageUrl,
        priceDisplay: this.formatPrice((project as any).startingPrice),
        locationName,
        developerName,
        stageOrStatus: (project as any).status || 'NEW LAUNCH',
        isAvailable: isPublished,
        unavailableReason: !isPublished ? 'Project is not currently published' : undefined,
      });
    }

    for (const inputId of resaleInputs) {
      const listing = resaleByInput.get(inputId);
      if (!listing) {
        result.set(`RESALE_LISTING:${inputId}`, {
          id: inputId,
          title: 'Resale property not available',
          slug: inputId,
          url: `/buy/${inputId}`,
          isAvailable: false,
          unavailableReason: 'This resale listing is no longer available.',
        });
        continue;
      }

      const isPublished = listing.lifecycleStatus === 'PUBLISHED';
      const parentProject = listing.projectId ? allProjectsMap.get(listing.projectId) : null;
      const effectiveLocId = listing.locationId || parentProject?.locationId;
      const locationName = effectiveLocId
        ? locById.get(effectiveLocId)?.name
        : listing.customLocalityDisplay || undefined;
      const media = resaleMediaById.get(listing.id) || [];
      const featured = media.find((m) => m.isFeatured);
      const imageUrl = media.length > 0 ? featured?.url || media[0].url : undefined;
      const bhkText = listing.bedroomCount ? `${listing.bedroomCount} BHK` : null;

      result.set(`RESALE_LISTING:${inputId}`, {
        id: listing.id,
        title:
          listing.configuration ||
          (bhkText ? `${bhkText} Resale Home` : '3 BHK Resale Home'),
        subtitle: locationName ? `In ${locationName}` : undefined,
        slug: listing.slug || listing.id,
        url: `/buy/${listing.slug || listing.id}`,
        imageUrl,
        priceDisplay: this.formatPrice(listing.askingPrice),
        locationName,
        stageOrStatus: listing.possession || 'READY TO MOVE',
        isAvailable: isPublished,
        unavailableReason: !isPublished ? 'Listing is no longer active' : undefined,
      });
    }

    for (const inputId of rentalInputs) {
      const listing = rentalByInput.get(inputId);
      if (!listing) {
        result.set(`RENTAL_LISTING:${inputId}`, {
          id: inputId,
          title: 'Rental property not available',
          slug: inputId,
          url: `/rent/${inputId}`,
          isAvailable: false,
          unavailableReason: 'This rental listing is no longer available.',
        });
        continue;
      }

      const isPublished = listing.lifecycleStatus === 'PUBLISHED';
      const parentProject = listing.projectId ? allProjectsMap.get(listing.projectId) : null;
      const effectiveLocId = listing.locationId || parentProject?.locationId;
      const locationName = effectiveLocId
        ? locById.get(effectiveLocId)?.name
        : listing.customLocalityDisplay || undefined;
      const media = rentalMediaById.get(listing.id) || [];
      const featured = media.find((m) => m.isFeatured);
      const imageUrl = media.length > 0 ? featured?.url || media[0].url : undefined;
      const bhkText = listing.bedroomCount ? `${listing.bedroomCount} BHK` : null;

      result.set(`RENTAL_LISTING:${inputId}`, {
        id: listing.id,
        title:
          listing.configuration ||
          (bhkText ? `${bhkText} Rental Home` : '2 BHK Rental Home'),
        subtitle: locationName ? `In ${locationName}` : undefined,
        slug: listing.slug || listing.id,
        url: `/rent/${listing.slug || listing.id}`,
        imageUrl,
        priceDisplay: listing.monthlyRent
          ? `${this.formatPrice(listing.monthlyRent)}/month`
          : undefined,
        locationName,
        stageOrStatus: listing.furnishing || 'FURNISHED',
        isAvailable: isPublished,
        unavailableReason: !isPublished ? 'Rental listing is no longer active' : undefined,
      });
    }

    return result;
  }

  // ==========================================
  // CUSTOMER AUTH & PROFILE
  // ==========================================

  async getProfile(customerId: string): Promise<CustomerDto> {
    const customer = await customerRepository.findById(customerId);
    if (!customer || customer.status !== 'ACTIVE') {
      const error: any = new Error('Customer account not found or inactive');
      error.statusCode = 404;
      throw error;
    }
    const dto = this.mapCustomerToDto(customer);
    if (dto.accountType === 'LISTING_PARTNER') {
      try {
        const { getDb } = await import('../../../db/client.ts');
        const { customerPartnerProfiles } = await import('../../../db/schema.ts');
        const { eq } = await import('drizzle-orm');
        const db = getDb();
        if (db) {
          const [partnerRow] = await db
            .select({ status: customerPartnerProfiles.status })
            .from(customerPartnerProfiles)
            .where(eq(customerPartnerProfiles.customerId, customerId))
            .limit(1);
          dto.partnerStatus = (partnerRow?.status as CustomerDto['partnerStatus']) || null;
        }
      } catch {
        // Non-blocking fallback
      }
    } else {
      dto.partnerStatus = null;
    }
    return dto;
  }

  async updateProfile(
    customerId: string,
    dto: UpdateCustomerProfileDto
  ): Promise<CustomerDto> {
    const customer = await customerRepository.findById(customerId);
    if (!customer || customer.status !== 'ACTIVE') {
      const error: any = new Error('Customer account not found or inactive');
      error.statusCode = 404;
      throw error;
    }

    const updates: Partial<Customer> = {};
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new Error('Name cannot be empty');
      updates.name = dto.name.trim();
    }
    if (dto.email !== undefined) {
      updates.email = dto.email ? dto.email.trim().toLowerCase() : null;
    }
    if (dto.phone !== undefined) {
      const normalizedNew = dto.phone ? dto.phone.trim() : null;
      const normalizedCurrent = customer.phone ? customer.phone.trim() : null;
      if (normalizedNew !== normalizedCurrent) {
        const error: any = new Error('Changing your mobile number requires OTP verification. Please use the phone verification workflow.');
        error.statusCode = 400;
        error.code = 'PHONE_CHANGE_REQUIRES_VERIFICATION';
        throw error;
      }
    }
    if (dto.avatarUrl !== undefined) {
      updates.avatarUrl = dto.avatarUrl ? dto.avatarUrl.trim() : null;
    }

    const updated = await customerRepository.update(customerId, updates);
    if (!updated) {
      throw new Error('Failed to update customer profile');
    }
    return this.mapCustomerToDto(updated);
  }

  // ==========================================
  // SAVED ITEMS (HOMES & PROJECTS)
  // ==========================================

  async saveItem(
    customerId: string,
    resourceType: SavedItemResourceType,
    resourceId: string
  ): Promise<SavedItemDto> {
    if (!['PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING'].includes(resourceType)) {
      throw new Error(`Invalid resource type: ${resourceType}`);
    }
    if (!resourceId || !resourceId.trim()) {
      throw new Error('Resource ID is required');
    }

    const saved = await savedItemRepository.create({
      customerId,
      resourceType,
      resourceId: resourceId.trim(),
    });

    const resourceSummary = await this.enrichResource(resourceType, resourceId);

    return {
      id: saved.id,
      resourceType: saved.resourceType,
      resourceId: saved.resourceId,
      savedAt: saved.createdAt.toISOString(),
      resource: resourceSummary,
    };
  }

  async unsaveItem(
    customerId: string,
    resourceType: SavedItemResourceType,
    resourceId: string
  ): Promise<boolean> {
    return savedItemRepository.deleteByResource(customerId, resourceType, resourceId);
  }

  async deleteSavedItem(customerId: string, savedItemId: string): Promise<boolean> {
    return savedItemRepository.delete(savedItemId, customerId);
  }

  async isItemSaved(
    customerId: string,
    resourceType: SavedItemResourceType,
    resourceId: string
  ): Promise<boolean> {
    return savedItemRepository.isSaved(customerId, resourceType, resourceId);
  }

  async listSavedItems(
    customerId: string,
    resourceType?: SavedItemResourceType
  ): Promise<SavedItemDto[]> {
    const items = await savedItemRepository.listByCustomer(customerId, resourceType);
    if (items.length === 0) return [];

    const summaryMap = await this.enrichResourcesBatch(
      items.map((item) => ({
        resourceType: item.resourceType,
        resourceId: item.resourceId,
      }))
    );

    return items.map((item) => ({
      id: item.id,
      resourceType: item.resourceType,
      resourceId: item.resourceId,
      savedAt: item.createdAt.toISOString(),
      resource: summaryMap.get(`${item.resourceType}:${item.resourceId}`) || {
        id: item.resourceId,
        title: 'Property',
        slug: item.resourceId,
        url: '#',
        isAvailable: false,
      },
    }));
  }

  // ==========================================
  // RECENTLY VIEWED
  // ==========================================

  async recordRecentlyViewed(
    customerId: string,
    resourceType: SavedItemResourceType,
    resourceId: string
  ): Promise<RecentlyViewedDto> {
    if (!['PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING'].includes(resourceType)) {
      throw new Error(`Invalid resource type: ${resourceType}`);
    }
    if (!resourceId || !resourceId.trim()) {
      throw new Error('Resource ID is required');
    }

    const recorded = await recentlyViewedRepository.recordView(
      customerId,
      resourceType,
      resourceId.trim()
    );

    const resource = await this.enrichResource(resourceType, resourceId);

    return {
      id: recorded.id,
      resourceType: recorded.resourceType,
      resourceId: recorded.resourceId,
      firstViewedAt: recorded.firstViewedAt.toISOString(),
      lastViewedAt: recorded.lastViewedAt.toISOString(),
      viewCount: recorded.viewCount,
      resource,
    };
  }

  async listRecentlyViewed(
    customerId: string,
    limit: number = 20
  ): Promise<RecentlyViewedDto[]> {
    const views = await recentlyViewedRepository.listByCustomer(customerId, limit);
    if (views.length === 0) return [];

    const summaryMap = await this.enrichResourcesBatch(
      views.map((view) => ({
        resourceType: view.resourceType,
        resourceId: view.resourceId,
      }))
    );

    return views.map((view) => ({
      id: view.id,
      resourceType: view.resourceType,
      resourceId: view.resourceId,
      firstViewedAt: view.firstViewedAt.toISOString(),
      lastViewedAt: view.lastViewedAt.toISOString(),
      viewCount: view.viewCount,
      resource: summaryMap.get(`${view.resourceType}:${view.resourceId}`) || {
        id: view.resourceId,
        title: 'Property',
        slug: view.resourceId,
        url: '#',
        isAvailable: false,
      },
    }));
  }

  async clearRecentlyViewed(customerId: string): Promise<boolean> {
    return recentlyViewedRepository.clear(customerId);
  }

  // ==========================================
  // CUSTOMER PREFERENCES & ALERTS FOUNDATION
  // ==========================================

  async getPreferences(customerId: string): Promise<CustomerPreferencesDto> {
    let prefs = await customerPreferenceRepository.findByCustomerId(customerId);
    if (!prefs) {
      prefs = await customerPreferenceRepository.upsert(customerId, {
        preferredMode: 'ALL',
        preferredLocations: [],
        preferredBhk: [],
        preferredPropertyTypes: [],
        emailAlertsEnabled: true,
        newLaunchAlerts: true,
        priceDropAlerts: true,
      });
    }
    return this.mapPreferencesToDto(prefs);
  }

  async updatePreferences(
    customerId: string,
    dto: UpdateCustomerPreferencesDto
  ): Promise<CustomerPreferencesDto> {
    // Validate budget
    if (dto.budgetMin !== undefined && dto.budgetMin !== null && dto.budgetMin < 0) {
      throw new Error('Minimum budget cannot be negative');
    }
    if (dto.budgetMax !== undefined && dto.budgetMax !== null && dto.budgetMax < 0) {
      throw new Error('Maximum budget cannot be negative');
    }
    if (
      dto.budgetMin !== undefined &&
      dto.budgetMin !== null &&
      dto.budgetMax !== undefined &&
      dto.budgetMax !== null &&
      dto.budgetMin > dto.budgetMax
    ) {
      throw new Error('Minimum budget cannot exceed maximum budget');
    }

    const updated = await customerPreferenceRepository.upsert(customerId, dto);
    return this.mapPreferencesToDto(updated);
  }

  // ==========================================
  // PERSONALIZED DISCOVERY
  // ==========================================

  async getPersonalizedDiscovery(customerId: string): Promise<PersonalizedDiscoveryDto> {
    const [prefs, saved, recent, publishedProjects, rawResales, rawRentals] = await Promise.all([
      this.getPreferences(customerId),
      this.listSavedItems(customerId),
      this.listRecentlyViewed(customerId, 10),
      projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true }).catch(() => []),
      (resaleListingService as any).listPublicListings?.({ limit: 6, skipAmenities: true }).catch(() => []) ?? Promise.resolve([]),
      (rentalListingService as any).listPublicListings?.({ limit: 6, skipAmenities: true }).catch(() => []) ?? Promise.resolve([]),
    ]);

    const hasExplicitPreferences =
      (prefs.preferredLocations && prefs.preferredLocations.length > 0) ||
      (prefs.preferredBhk && prefs.preferredBhk.length > 0) ||
      prefs.budgetMax !== null;

    // Collect preferred location names or IDs
    const targetLocations = new Set<string>(prefs.preferredLocations || []);
    for (const s of saved) {
      if (s.resource.locationName) targetLocations.add(s.resource.locationName.toLowerCase());
    }
    for (const r of recent) {
      if (r.resource.locationName) targetLocations.add(r.resource.locationName.toLowerCase());
    }

    const topProjects = publishedProjects
      .filter((p: any) => p.lifecycleStatus === 'PUBLISHED' || p.isPublished === true)
      .slice(0, 6);

    const resaleItems: any[] = Array.isArray(rawResales)
      ? rawResales.slice(0, 6)
      : Array.isArray(rawResales?.items)
        ? rawResales.items.slice(0, 6)
        : [];
    const rentalItems: any[] = Array.isArray(rawRentals)
      ? rawRentals.slice(0, 6)
      : Array.isArray(rawRentals?.items)
        ? rawRentals.items.slice(0, 6)
        : [];

    const batchEntries: Array<{ resourceType: SavedItemResourceType; resourceId: string }> = [
      ...topProjects.map((p: any) => ({ resourceType: 'PROJECT' as const, resourceId: p.id })),
      ...resaleItems.map((item: any) => ({ resourceType: 'RESALE_LISTING' as const, resourceId: item.id })),
      ...rentalItems.map((item: any) => ({ resourceType: 'RENTAL_LISTING' as const, resourceId: item.id })),
    ];

    const enrichedMap = await this.enrichResourcesBatch(batchEntries);

    const recommendedProjects: SavedItemSummary[] = topProjects
      .map((p: any) => enrichedMap.get(`PROJECT:${p.id}`))
      .filter((s): s is SavedItemSummary => Boolean(s));

    const recommendedResale: SavedItemSummary[] = resaleItems
      .map((item: any) => enrichedMap.get(`RESALE_LISTING:${item.id}`))
      .filter((s): s is SavedItemSummary => Boolean(s));

    const recommendedRentals: SavedItemSummary[] = rentalItems
      .map((item: any) => enrichedMap.get(`RENTAL_LISTING:${item.id}`))
      .filter((s): s is SavedItemSummary => Boolean(s));

    let rationale = 'Curated projects & homes in Kolkata for your discovery.';
    if (hasExplicitPreferences) {
      const locStr =
        prefs.preferredLocations.length > 0
          ? ` in ${prefs.preferredLocations.join(', ')}`
          : '';
      const bhkStr =
        prefs.preferredBhk.length > 0
          ? ` matching ${prefs.preferredBhk.join(', ')} BHK`
          : '';
      rationale = `Personalized recommendations${locStr}${bhkStr} aligned with your Great Homes preferences.`;
    } else if (saved.length > 0) {
      rationale = `Curated based on your ${saved.length} saved home${saved.length > 1 ? 's' : ''}.`;
    }

    return {
      hasPreferences: hasExplicitPreferences || saved.length > 0 || recent.length > 0,
      recommendedProjects,
      recommendedResale,
      recommendedRentals,
      rationale,
    };
  }
}

export const customerService = new CustomerService();
