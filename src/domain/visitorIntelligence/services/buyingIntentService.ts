import {
  CreateCustomerInterestInput,
  CustomerEnquirySummaryDto,
  CustomerIntentSummaryDto,
  CustomerInterestDto,
  CustomerInterestEntity,
  CustomerInterestType,
  CustomerSiteVisitSummaryDto,
  NextBestActionDto,
  UpdateCustomerInterestInput,
} from '../entities.ts';
import {
  customerInterestRepository,
  CustomerInterestValidationError,
} from '../repositories/customerInterestRepository.ts';
import { customerRepository } from '../../customer/repositories/index.ts';
import { customerService } from '../../customer/services/customerService.ts';
import { watchlistService } from '../../customer/services/watchlistService.ts';
import { enquiryRepository } from '../../enquiry/repositories/enquiryRepository.ts';
import {
  projectConfigurationRepository,
  projectRepository,
} from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { resaleListingRepository } from '../../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../../projects/repositories/rentalRepository.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeSignalTargetKey(item: {
  interestType: CustomerInterestType;
  projectId: string | null;
  resaleListingId: string | null;
  rentalListingId: string | null;
  configurationId: string | null;
  locationId: string | null;
  title: string;
}): string {
  switch (item.interestType) {
    case 'PROJECT':
      return `PROJECT:${item.projectId}`;
    case 'RESALE_LISTING':
      return `RESALE_LISTING:${item.resaleListingId}`;
    case 'RENTAL_LISTING':
      return `RENTAL_LISTING:${item.rentalListingId}`;
    case 'CONFIGURATION':
      return `CONFIGURATION:${item.projectId}:${item.configurationId}`;
    case 'LOCATION':
      return `LOCATION:${item.locationId}`;
    case 'OTHER':
    default:
      return `OTHER:${item.title.trim().toLowerCase()}`;
  }
}

export class BuyingIntentService {
  private async validateAndResolveTarget(input: {
    interestType: CustomerInterestType;
    projectId?: string | null;
    resaleListingId?: string | null;
    rentalListingId?: string | null;
    configurationId?: string | null;
    locationId?: string | null;
    title?: string | null;
    preferredBhk?: number | null;
  }): Promise<{
    projectId: string | null;
    resaleListingId: string | null;
    rentalListingId: string | null;
    configurationId: string | null;
    locationId: string | null;
    title: string;
    preferredBhk: number | null;
  }> {
    let projectId = input.projectId?.trim() || null;
    const resaleListingId = input.resaleListingId?.trim() || null;
    const rentalListingId = input.rentalListingId?.trim() || null;
    const configurationId = input.configurationId?.trim() || null;
    const locationId = input.locationId?.trim() || null;
    let title = typeof input.title === 'string' ? input.title.trim() : '';
    let preferredBhk = input.preferredBhk ?? null;

    if (input.interestType === 'PROJECT') {
      if (!projectId) {
        throw new CustomerInterestValidationError('projectId is required for PROJECT interest.');
      }
      const proj = await projectRepository.findById(projectId).catch(() => null);
      if (!proj) {
        throw new CustomerInterestValidationError(`Referenced project '${projectId}' was not found.`);
      }
      if (!title) title = proj.name;
    } else if (input.interestType === 'RESALE_LISTING') {
      if (!resaleListingId) {
        throw new CustomerInterestValidationError(
          'resaleListingId is required for RESALE_LISTING interest.'
        );
      }
      const listing = await resaleListingRepository.findById(resaleListingId).catch(() => null);
      if (!listing) {
        throw new CustomerInterestValidationError(
          `Referenced resale listing '${resaleListingId}' was not found.`
        );
      }
      if (!title) {
        title = `${listing.bedroomCount} BHK ${listing.propertyType} Resale`;
      }
      if (preferredBhk === null && typeof listing.bedroomCount === 'number' && listing.bedroomCount >= 1) {
        preferredBhk = listing.bedroomCount;
      }
    } else if (input.interestType === 'RENTAL_LISTING') {
      if (!rentalListingId) {
        throw new CustomerInterestValidationError(
          'rentalListingId is required for RENTAL_LISTING interest.'
        );
      }
      const listing = await rentalListingRepository.findById(rentalListingId).catch(() => null);
      if (!listing) {
        throw new CustomerInterestValidationError(
          `Referenced rental listing '${rentalListingId}' was not found.`
        );
      }
      if (!title) {
        title = `${listing.bedroomCount} BHK ${listing.propertyType} Rental`;
      }
      if (preferredBhk === null && typeof listing.bedroomCount === 'number' && listing.bedroomCount >= 1) {
        preferredBhk = listing.bedroomCount;
      }
    } else if (input.interestType === 'CONFIGURATION') {
      if (!configurationId) {
        throw new CustomerInterestValidationError(
          'configurationId is required for CONFIGURATION interest.'
        );
      }
      const cfg = await projectConfigurationRepository.findById(configurationId).catch(() => null);
      if (!cfg) {
        throw new CustomerInterestValidationError(
          `Referenced configuration '${configurationId}' was not found.`
        );
      }
      if (projectId && cfg.projectId !== projectId) {
        throw new CustomerInterestValidationError(
          'configurationId does not belong to the specified projectId.'
        );
      }
      projectId = cfg.projectId;
      const proj = await projectRepository.findById(projectId).catch(() => null);
      if (!proj) {
        throw new CustomerInterestValidationError(`Parent project '${projectId}' was not found.`);
      }
      if (!title) {
        title = `${proj.name} — ${cfg.name}`;
      }
      if (preferredBhk === null && typeof cfg.bedroomCount === 'number' && cfg.bedroomCount >= 1) {
        preferredBhk = cfg.bedroomCount;
      }
    } else if (input.interestType === 'LOCATION') {
      if (!locationId) {
        throw new CustomerInterestValidationError('locationId is required for LOCATION interest.');
      }
      const loc = await locationRepository.findById(locationId).catch(() => null);
      if (!loc) {
        throw new CustomerInterestValidationError(
          `Referenced location '${locationId}' was not found.`
        );
      }
      if (!title) title = loc.name;
    }

    if (!title) {
      throw new CustomerInterestValidationError('Interest title is required.');
    }

    return {
      projectId,
      resaleListingId,
      rentalListingId,
      configurationId,
      locationId,
      title,
      preferredBhk,
    };
  }

  async enrichInterestsToDtos(items: CustomerInterestEntity[]): Promise<CustomerInterestDto[]> {
    if (items.length === 0) return [];

    const projectIds = Array.from(
      new Set(items.map((i) => i.projectId).filter((id): id is string => Boolean(id)))
    );
    const resaleIds = Array.from(
      new Set(items.map((i) => i.resaleListingId).filter((id): id is string => Boolean(id)))
    );
    const rentalIds = Array.from(
      new Set(items.map((i) => i.rentalListingId).filter((id): id is string => Boolean(id)))
    );
    const locationIds = Array.from(
      new Set(items.map((i) => i.locationId).filter((id): id is string => Boolean(id)))
    );

    const [projRows, configRows, resaleRows, rentalRows, locRows] = await Promise.all([
      projectIds.length > 0 ? projectRepository.findByIds(projectIds).catch(() => []) : Promise.resolve([]),
      projectIds.length > 0
        ? projectConfigurationRepository.findByProjectIds(projectIds).catch(() => [])
        : Promise.resolve([]),
      resaleIds.length > 0
        ? resaleListingRepository.findByIds(resaleIds).catch(() => [])
        : Promise.resolve([]),
      rentalIds.length > 0
        ? rentalListingRepository.findByIds(rentalIds).catch(() => [])
        : Promise.resolve([]),
      locationIds.length > 0
        ? locationRepository.findByIds(locationIds).catch(() => [])
        : Promise.resolve([]),
    ]);

    const extraLocIds = Array.from(
      new Set(
        [
          ...projRows.map((p) => p.locationId),
          ...resaleRows.map((r: any) => r.locationId),
          ...rentalRows.map((r: any) => r.locationId),
        ].filter((id): id is string => Boolean(id) && !locationIds.includes(id))
      )
    );
    const extraLocRows =
      extraLocIds.length > 0 ? await locationRepository.findByIds(extraLocIds).catch(() => []) : [];

    const projMap = new Map(projRows.map((p) => [p.id, p]));
    const configMap = new Map(configRows.map((c) => [c.id, c]));
    const resaleMap = new Map(resaleRows.map((r) => [r.id, r]));
    const rentalMap = new Map(rentalRows.map((r) => [r.id, r]));
    const locMap = new Map([...locRows, ...extraLocRows].map((l) => [l.id, l]));

    return items.map((item) => {
      let targetTitle: string | null = item.title;
      let targetSlug: string | null = null;
      let targetLocationName: string | null = null;

      if (item.interestType === 'PROJECT' && item.projectId) {
        const p = projMap.get(item.projectId);
        if (p) {
          targetTitle = p.name;
          targetSlug = p.slug;
          targetLocationName = p.locationId ? locMap.get(p.locationId)?.name || null : null;
        }
      } else if (item.interestType === 'CONFIGURATION' && item.configurationId) {
        const p = item.projectId ? projMap.get(item.projectId) : undefined;
        const c = configMap.get(item.configurationId);
        if (p && c) {
          targetTitle = `${p.name} — ${c.name}`;
          targetSlug = p.slug;
          targetLocationName = p.locationId ? locMap.get(p.locationId)?.name || null : null;
        } else if (c) {
          targetTitle = c.name;
        }
      } else if (item.interestType === 'RESALE_LISTING' && item.resaleListingId) {
        const r: any = resaleMap.get(item.resaleListingId);
        if (r) {
          targetTitle = `${r.bedroomCount} BHK ${r.propertyType} Resale`;
          targetSlug = r.slug || r.id;
          targetLocationName = r.locationId ? locMap.get(r.locationId)?.name || null : null;
        }
      } else if (item.interestType === 'RENTAL_LISTING' && item.rentalListingId) {
        const r: any = rentalMap.get(item.rentalListingId);
        if (r) {
          targetTitle = `${r.bedroomCount} BHK ${r.propertyType} Rental`;
          targetSlug = r.slug || r.id;
          targetLocationName = r.locationId ? locMap.get(r.locationId)?.name || null : null;
        }
      } else if (item.interestType === 'LOCATION' && item.locationId) {
        const l = locMap.get(item.locationId);
        if (l) {
          targetTitle = l.name;
          targetSlug = l.slug;
          targetLocationName = l.name;
        }
      }

      return {
        id: item.id,
        customerId: item.customerId,
        visitorId: item.visitorId,
        sourceEnquiryId: item.sourceEnquiryId,
        interestType: item.interestType,
        projectId: item.projectId,
        resaleListingId: item.resaleListingId,
        rentalListingId: item.rentalListingId,
        configurationId: item.configurationId,
        locationId: item.locationId,
        title: item.title,
        targetTitle,
        targetSlug,
        targetLocationName,
        preferredBhk: item.preferredBhk,
        areaBasis: item.areaBasis,
        budgetMin: item.budgetMin,
        budgetMax: item.budgetMax,
        status: item.status,
        priority: item.priority,
        notes: item.notes,
        evidenceSummary: item.evidenceSummary,
        lastSignalAt: item.lastSignalAt.toISOString(),
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      };
    });
  }

  async listForCustomer(
    customerId: string,
    options?: { status?: CustomerInterestDto['status'] | 'ALL' }
  ): Promise<CustomerInterestDto[]> {
    const rows = await customerInterestRepository.listByCustomerId(customerId, options);
    return this.enrichInterestsToDtos(rows);
  }

  async createForCustomer(
    customerId: string,
    input: Omit<CreateCustomerInterestInput, 'customerId'>
  ): Promise<CustomerInterestDto> {
    const cust = await customerRepository.findById(customerId);
    if (!cust) {
      throw new CustomerInterestValidationError('Customer not found.', 404);
    }

    const interestType = String(input.interestType || '').trim().toUpperCase() as CustomerInterestType;
    if (!['PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING', 'CONFIGURATION', 'LOCATION', 'OTHER'].includes(interestType)) {
      throw new CustomerInterestValidationError('Invalid interestType.');
    }

    const resolved = await this.validateAndResolveTarget({
      interestType,
      projectId: input.projectId,
      resaleListingId: input.resaleListingId,
      rentalListingId: input.rentalListingId,
      configurationId: input.configurationId,
      locationId: input.locationId,
      title: input.title,
      preferredBhk: input.preferredBhk,
    });

    const created = await customerInterestRepository.create({
      ...input,
      customerId,
      interestType,
      projectId: resolved.projectId,
      resaleListingId: resolved.resaleListingId,
      rentalListingId: resolved.rentalListingId,
      configurationId: resolved.configurationId,
      locationId: resolved.locationId,
      title: resolved.title,
      preferredBhk: resolved.preferredBhk,
    });

    const [dto] = await this.enrichInterestsToDtos([created]);
    return dto;
  }

  async updateForCustomer(
    customerId: string,
    interestId: string,
    input: UpdateCustomerInterestInput
  ): Promise<CustomerInterestDto | null> {
    const existing = await customerInterestRepository.findById(interestId);
    if (!existing || existing.customerId !== customerId) {
      return null;
    }

    const nextType = (input.interestType
      ? String(input.interestType).trim().toUpperCase()
      : existing.interestType) as CustomerInterestType;

    const targetChanged =
      input.interestType !== undefined ||
      input.projectId !== undefined ||
      input.resaleListingId !== undefined ||
      input.rentalListingId !== undefined ||
      input.configurationId !== undefined ||
      input.locationId !== undefined;

    let resolvedTarget: {
      projectId: string | null;
      resaleListingId: string | null;
      rentalListingId: string | null;
      configurationId: string | null;
      locationId: string | null;
      title: string;
      preferredBhk: number | null;
    } | null = null;

    if (targetChanged) {
      resolvedTarget = await this.validateAndResolveTarget({
        interestType: nextType,
        projectId: input.projectId !== undefined ? input.projectId : existing.projectId,
        resaleListingId:
          input.resaleListingId !== undefined ? input.resaleListingId : existing.resaleListingId,
        rentalListingId:
          input.rentalListingId !== undefined ? input.rentalListingId : existing.rentalListingId,
        configurationId:
          input.configurationId !== undefined ? input.configurationId : existing.configurationId,
        locationId: input.locationId !== undefined ? input.locationId : existing.locationId,
        title: input.title !== undefined ? input.title : existing.title,
        preferredBhk: input.preferredBhk !== undefined ? input.preferredBhk : existing.preferredBhk,
      });
    }

    const updated = await customerInterestRepository.update(interestId, customerId, {
      ...input,
      ...(resolvedTarget
        ? {
            interestType: nextType,
            projectId: resolvedTarget.projectId,
            resaleListingId: resolvedTarget.resaleListingId,
            rentalListingId: resolvedTarget.rentalListingId,
            configurationId: resolvedTarget.configurationId,
            locationId: resolvedTarget.locationId,
            title: resolvedTarget.title,
            preferredBhk: resolvedTarget.preferredBhk,
          }
        : {}),
    });

    if (!updated) return null;
    const [dto] = await this.enrichInterestsToDtos([updated]);
    return dto;
  }

  async deleteForCustomer(customerId: string, interestId: string): Promise<boolean> {
    return customerInterestRepository.delete(interestId, customerId);
  }

  /**
   * Non-blocking helper invoked when verified first-party customer actions occur
   * (saved items, watched projects/locations, enquiry submission, preference save).
   */
  async upsertDerivedInterestSignal(params: {
    customerId: string;
    visitorId?: string | null;
    sourceEnquiryId?: string | null;
    interestType: CustomerInterestType;
    projectId?: string | null;
    resaleListingId?: string | null;
    rentalListingId?: string | null;
    configurationId?: string | null;
    locationId?: string | null;
    title: string;
    preferredBhk?: number | null;
    areaBasis?: CreateCustomerInterestInput['areaBasis'];
    budgetMin?: number | null;
    budgetMax?: number | null;
    priority?: number;
    evidenceSource: string;
    evidenceDetail?: string;
    occurredAt?: Date;
  }): Promise<{ created: boolean; interest: CustomerInterestEntity | null }> {
    try {
      const targetKey = computeSignalTargetKey({
        interestType: params.interestType,
        projectId: params.projectId ?? null,
        resaleListingId: params.resaleListingId ?? null,
        rentalListingId: params.rentalListingId ?? null,
        configurationId: params.configurationId ?? null,
        locationId: params.locationId ?? null,
        title: params.title,
      });

      const existingList = await customerInterestRepository.listByCustomerId(params.customerId, {
        status: 'ALL',
      });
      const existingMatch = existingList.find(
        (item) =>
          computeSignalTargetKey({
            interestType: item.interestType,
            projectId: item.projectId,
            resaleListingId: item.resaleListingId,
            rentalListingId: item.rentalListingId,
            configurationId: item.configurationId,
            locationId: item.locationId,
            title: item.title,
          }) === targetKey
      );

      const signalAt = params.occurredAt || new Date();
      if (existingMatch) {
        const prevSources = Array.isArray(existingMatch.evidenceSummary?.sources)
          ? existingMatch.evidenceSummary.sources
          : [];
        const nextSources = Array.from(new Set([...prevSources, params.evidenceSource]));
        const nextEvidence = {
          ...(existingMatch.evidenceSummary || {}),
          sources: nextSources,
          latestDetail: params.evidenceDetail || existingMatch.evidenceSummary?.latestDetail || null,
          signalCount: Number(existingMatch.evidenceSummary?.signalCount || 1) + 1,
        };

        const updated = await customerInterestRepository.update(
          existingMatch.id,
          params.customerId,
          {
            lastSignalAt:
              signalAt.getTime() > existingMatch.lastSignalAt.getTime()
                ? signalAt
                : existingMatch.lastSignalAt,
            priority:
              params.priority !== undefined
                ? Math.min(existingMatch.priority, params.priority)
                : existingMatch.priority,
            preferredBhk: existingMatch.preferredBhk ?? params.preferredBhk ?? null,
            budgetMin: existingMatch.budgetMin ?? params.budgetMin ?? null,
            budgetMax: existingMatch.budgetMax ?? params.budgetMax ?? null,
            evidenceSummary: nextEvidence,
          }
        );
        return { created: false, interest: updated };
      }

      const resolved = await this.validateAndResolveTarget({
        interestType: params.interestType,
        projectId: params.projectId,
        resaleListingId: params.resaleListingId,
        rentalListingId: params.rentalListingId,
        configurationId: params.configurationId,
        locationId: params.locationId,
        title: params.title,
        preferredBhk: params.preferredBhk,
      });

      const created = await customerInterestRepository.create({
        customerId: params.customerId,
        visitorId: params.visitorId ?? null,
        sourceEnquiryId: params.sourceEnquiryId ?? null,
        interestType: params.interestType,
        projectId: resolved.projectId,
        resaleListingId: resolved.resaleListingId,
        rentalListingId: resolved.rentalListingId,
        configurationId: resolved.configurationId,
        locationId: resolved.locationId,
        title: resolved.title,
        preferredBhk: resolved.preferredBhk,
        areaBasis: params.areaBasis ?? null,
        budgetMin: params.budgetMin ?? null,
        budgetMax: params.budgetMax ?? null,
        status: 'ACTIVE',
        priority: params.priority ?? 100,
        notes: null,
        evidenceSummary: {
          derived: true,
          sources: [params.evidenceSource],
          latestDetail: params.evidenceDetail || null,
          signalCount: 1,
        },
        lastSignalAt: signalAt,
      });
      return { created: true, interest: created };
    } catch {
      return { created: false, interest: null };
    }
  }

  /**
   * Idempotently reconciles verified customer signals (enquiries, saved items, watches,
   * repeated views, and preferences) into structured `customer_interests` rows.
   */
  async reconcileCustomerInterestsFromSignals(
    customerId: string
  ): Promise<{ createdCount: number; updatedCount: number; interests: CustomerInterestDto[] }> {
    const cust = await customerRepository.findById(customerId);
    if (!cust) {
      throw new CustomerInterestValidationError('Customer not found.', 404);
    }

    const [prefs, savedItems, watchedProjects, watchedLocations, recentlyViewed, candidateEnquiries] =
      await Promise.all([
        customerService.getPreferences(customerId),
        customerService.listSavedItems(customerId),
        watchlistService.getProjectWatchlist(customerId),
        watchlistService.getLocationWatchlist(customerId),
        customerService.listRecentlyViewed(customerId, 20),
        enquiryRepository.listForCustomers({ customerIds: [customerId] }),
      ]);

    const firstBhkNumeric =
      Array.isArray(prefs?.preferredBhk) && prefs.preferredBhk.length > 0
        ? Number(String(prefs.preferredBhk[0]).replace(/[^\d.]/g, ''))
        : null;
    const validFirstBhk =
      firstBhkNumeric && Number.isFinite(firstBhkNumeric) && firstBhkNumeric >= 1
        ? firstBhkNumeric
        : null;

    let createdCount = 0;
    let updatedCount = 0;

    const applySignal = async (signalParams: Parameters<BuyingIntentService['upsertDerivedInterestSignal']>[0]) => {
      const res = await this.upsertDerivedInterestSignal(signalParams);
      if (res.interest) {
        if (res.created) createdCount += 1;
        else updatedCount += 1;
      }
    };

    // 1. Direct verified enquiries -> highest priority signals (priority 10-20)
    for (const enq of candidateEnquiries) {
      if (enq.customerId !== customerId && enq.metadata?.customerId !== customerId) continue;
      if (enq.projectId && UUID_REGEX.test(enq.projectId)) {
        if (enq.configurationId && UUID_REGEX.test(enq.configurationId)) {
          await applySignal({
            customerId,
            visitorId: enq.visitorId ?? null,
            sourceEnquiryId: enq.id,
            interestType: 'CONFIGURATION',
            projectId: enq.projectId,
            configurationId: enq.configurationId,
            title: `${enq.projectName || 'Project'} — ${enq.configuration || 'Configuration'}`,
            budgetMin: prefs?.budgetMin ?? null,
            budgetMax: prefs?.budgetMax ?? null,
            priority: 10,
            evidenceSource: 'ENQUIRY_SUBMITTED',
            evidenceDetail: `Verified enquiry (${enq.id})`,
            occurredAt: enq.createdAt,
          });
        } else {
          await applySignal({
            customerId,
            visitorId: enq.visitorId ?? null,
            sourceEnquiryId: enq.id,
            interestType: 'PROJECT',
            projectId: enq.projectId,
            title: enq.projectName || 'Project Enquiry',
            preferredBhk: validFirstBhk,
            budgetMin: prefs?.budgetMin ?? null,
            budgetMax: prefs?.budgetMax ?? null,
            priority: 15,
            evidenceSource: 'ENQUIRY_SUBMITTED',
            evidenceDetail: `Verified enquiry (${enq.id})`,
            occurredAt: enq.createdAt,
          });
        }
      } else if (enq.listingId && enq.contextType === 'RESALE') {
        await applySignal({
          customerId,
          visitorId: enq.visitorId ?? null,
          sourceEnquiryId: enq.id,
          interestType: 'RESALE_LISTING',
          resaleListingId: enq.listingId,
          title: enq.listingTitle || 'Resale Enquiry',
          priority: 15,
          evidenceSource: 'ENQUIRY_SUBMITTED',
          evidenceDetail: `Verified resale enquiry (${enq.id})`,
          occurredAt: enq.createdAt,
        });
      } else if (enq.listingId && enq.contextType === 'RENTAL') {
        await applySignal({
          customerId,
          visitorId: enq.visitorId ?? null,
          sourceEnquiryId: enq.id,
          interestType: 'RENTAL_LISTING',
          rentalListingId: enq.listingId,
          title: enq.listingTitle || 'Rental Enquiry',
          priority: 15,
          evidenceSource: 'ENQUIRY_SUBMITTED',
          evidenceDetail: `Verified rental enquiry (${enq.id})`,
          occurredAt: enq.createdAt,
        });
      }
    }

    // 2. Saved items -> priority 30
    for (const saved of savedItems) {
      if (saved.resourceType === 'PROJECT' && UUID_REGEX.test(saved.resourceId)) {
        await applySignal({
          customerId,
          interestType: 'PROJECT',
          projectId: saved.resourceId,
          title: saved.resource?.title || saved.resourceId,
          preferredBhk: validFirstBhk,
          budgetMin: prefs?.budgetMin ?? null,
          budgetMax: prefs?.budgetMax ?? null,
          priority: 30,
          evidenceSource: 'ITEM_SAVED',
          evidenceDetail: 'Shortlisted by customer',
          occurredAt: saved.savedAt ? new Date(saved.savedAt) : new Date(),
        });
      } else if (saved.resourceType === 'RESALE_LISTING') {
        await applySignal({
          customerId,
          interestType: 'RESALE_LISTING',
          resaleListingId: saved.resourceId,
          title: saved.resource?.title || saved.resourceId,
          priority: 30,
          evidenceSource: 'ITEM_SAVED',
          evidenceDetail: 'Shortlisted resale listing',
          occurredAt: saved.savedAt ? new Date(saved.savedAt) : new Date(),
        });
      } else if (saved.resourceType === 'RENTAL_LISTING') {
        await applySignal({
          customerId,
          interestType: 'RENTAL_LISTING',
          rentalListingId: saved.resourceId,
          title: saved.resource?.title || saved.resourceId,
          priority: 30,
          evidenceSource: 'ITEM_SAVED',
          evidenceDetail: 'Shortlisted rental listing',
          occurredAt: saved.savedAt ? new Date(saved.savedAt) : new Date(),
        });
      }
    }

    // 3. Watched projects -> priority 35
    for (const pw of watchedProjects) {
      if (pw.enabled !== false && pw.projectId && UUID_REGEX.test(pw.projectId)) {
        await applySignal({
          customerId,
          interestType: 'PROJECT',
          projectId: pw.projectId,
          title: pw.project?.title || pw.projectId,
          preferredBhk: validFirstBhk,
          budgetMin: prefs?.budgetMin ?? null,
          budgetMax: prefs?.budgetMax ?? null,
          priority: 35,
          evidenceSource: 'PROJECT_WATCHED',
          evidenceDetail: 'Subscribed to project price/availability watch',
        });
      }
    }

    // 4. Watched locations -> priority 45
    for (const lw of watchedLocations) {
      if (lw.enabled !== false && lw.locationId && UUID_REGEX.test(lw.locationId)) {
        await applySignal({
          customerId,
          interestType: 'LOCATION',
          locationId: lw.locationId,
          title: lw.locationName || lw.locationId,
          preferredBhk: validFirstBhk,
          budgetMin: prefs?.budgetMin ?? null,
          budgetMax: prefs?.budgetMax ?? null,
          priority: 45,
          evidenceSource: 'LOCATION_WATCHED',
          evidenceDetail: 'Monitoring Kolkata micro-market updates',
        });
      }
    }

    // 5. Repeated views (>= 2 views) -> priority 50
    for (const rv of recentlyViewed) {
      if ((rv.viewCount || 0) < 2) continue;
      if (rv.resourceType === 'PROJECT' && UUID_REGEX.test(rv.resourceId)) {
        await applySignal({
          customerId,
          interestType: 'PROJECT',
          projectId: rv.resourceId,
          title: rv.resource?.title || rv.resourceId,
          preferredBhk: validFirstBhk,
          budgetMin: prefs?.budgetMin ?? null,
          budgetMax: prefs?.budgetMax ?? null,
          priority: 50,
          evidenceSource: 'REPEATED_VIEWS',
          evidenceDetail: `Viewed ${rv.viewCount} times`,
          occurredAt: rv.lastViewedAt ? new Date(rv.lastViewedAt) : new Date(),
        });
      } else if (rv.resourceType === 'RESALE_LISTING') {
        await applySignal({
          customerId,
          interestType: 'RESALE_LISTING',
          resaleListingId: rv.resourceId,
          title: rv.resource?.title || rv.resourceId,
          priority: 50,
          evidenceSource: 'REPEATED_VIEWS',
          evidenceDetail: `Viewed ${rv.viewCount} times`,
          occurredAt: rv.lastViewedAt ? new Date(rv.lastViewedAt) : new Date(),
        });
      } else if (rv.resourceType === 'RENTAL_LISTING') {
        await applySignal({
          customerId,
          interestType: 'RENTAL_LISTING',
          rentalListingId: rv.resourceId,
          title: rv.resource?.title || rv.resourceId,
          priority: 50,
          evidenceSource: 'REPEATED_VIEWS',
          evidenceDetail: `Viewed ${rv.viewCount} times`,
          occurredAt: rv.lastViewedAt ? new Date(rv.lastViewedAt) : new Date(),
        });
      }
    }

    const interests = await this.listForCustomer(customerId, { status: 'ALL' });
    return { createdCount, updatedCount, interests };
  }

  /**
   * Computes deterministic, strictly factual Next Best Actions from CRM, behavioral,
   * buying-intent, and privacy-safe location signals (zero opaque or fabricated scores).
   */
  computeNextBestActions(params: {
    customerId: string;
    lastActiveAtIso: string;
    interests: CustomerInterestDto[];
    intent: CustomerIntentSummaryDto;
    verifiedEnquiries: CustomerEnquirySummaryDto[];
    phoneMatchedEnquiryCandidates: CustomerEnquirySummaryDto[];
    siteVisits: CustomerSiteVisitSummaryDto[];
    startedUnsubmitEnquiryCount: number;
    locationIntelligence?: any | null;
  }): NextBestActionDto[] {
    const actions: NextBestActionDto[] = [];
    const activeInterests = params.interests.filter((i) => i.status === 'ACTIVE');

    // 1. Pending/Requested site visits needing confirmation
    const pendingVisit = params.siteVisits.find((v) => v.status === 'REQUESTED');
    if (pendingVisit) {
      actions.push({
        id: `nba-visit-${pendingVisit.id}`,
        code: 'CONFIRM_PENDING_SITE_VISIT',
        priority: 'HIGH',
        title: `Confirm Site Visit — ${pendingVisit.projectName}`,
        rationale: `Buyer requested a ${pendingVisit.visitType.replace(/_/g, ' ').toLowerCase()} visit for ${pendingVisit.preferredDate} (${pendingVisit.preferredTimeWindow}).`,
        evidenceFacts: [
          `Site visit status: ${pendingVisit.status}`,
          `Preferred slot: ${pendingVisit.preferredDate} (${pendingVisit.preferredTimeWindow})`,
        ],
        recommendedChannel: 'CALL',
        targetTab: 'enquiries',
        relatedEntityType: 'SITE_VISIT',
        relatedEntityId: pendingVisit.id,
        relatedTitle: pendingVisit.projectName,
      });
    }

    // 2. Open enquiries needing initial contact or visit conversion
    const openEnquiry = params.verifiedEnquiries.find((e) =>
      ['NEW', 'CONTACTED', 'FOLLOW_UP'].includes(String(e.status).toUpperCase())
    );
    if (openEnquiry && !pendingVisit) {
      const hasFollowUp = Boolean(openEnquiry.nextFollowUpAt);
      actions.push({
        id: `nba-enq-${openEnquiry.id}`,
        code: 'FOLLOW_UP_OPEN_ENQUIRY',
        priority: openEnquiry.status === 'NEW' ? 'HIGH' : 'MEDIUM',
        title: `Follow Up Enquiry ${openEnquiry.referenceNumber} (${openEnquiry.propertyName})`,
        rationale:
          openEnquiry.status === 'NEW'
            ? 'Verified customer enquiry is still in NEW status and awaits sales response.'
            : 'Verified enquiry is active without a confirmed site visit.',
        evidenceFacts: [
          `Enquiry status: ${openEnquiry.statusLabel}`,
          ...(openEnquiry.locationName ? [`Locality: ${openEnquiry.locationName}`] : []),
          ...(hasFollowUp ? [`Follow-up target: ${openEnquiry.nextFollowUpAt}`] : []),
        ],
        recommendedChannel: 'CALL',
        targetTab: 'enquiries',
        relatedEntityType: 'ENQUIRY',
        relatedEntityId: openEnquiry.id,
        relatedTitle: openEnquiry.propertyName,
      });
    }

    // 3. Unsubmitted enquiry intent (opened enquiry modal but never submitted)
    if (params.verifiedEnquiries.length === 0 && params.startedUnsubmitEnquiryCount > 0) {
      actions.push({
        id: 'nba-unsubmitted-enquiry',
        code: 'CONVERT_UNSUBMITTED_ENQUIRY',
        priority: 'HIGH',
        title: 'Reach Out Regarding Abandoned Enquiry Form',
        rationale:
          'Customer authenticated with mobile OTP and opened an enquiry dialog without completing submission.',
        evidenceFacts: [
          `Opened enquiry dialog ${params.startedUnsubmitEnquiryCount} time(s)`,
          'Zero submitted enquiries recorded',
        ],
        recommendedChannel: 'WHATSAPP',
        targetTab: 'timeline',
      });
    }

    // 4. Phone-matched historical enquiry candidates requiring manual CRM verification
    if (params.phoneMatchedEnquiryCandidates.length > 0) {
      const candidate = params.phoneMatchedEnquiryCandidates[0];
      actions.push({
        id: `nba-candidate-${candidate.id}`,
        code: 'VERIFY_PHONE_MATCHED_CANDIDATE',
        priority: 'MEDIUM',
        title: `Verify Phone-Matched Enquiry Candidate (${candidate.referenceNumber})`,
        rationale:
          'Historical anonymous enquiry shares the customer phone number without verified visitor lineage.',
        evidenceFacts: [
          `${params.phoneMatchedEnquiryCandidates.length} candidate enquiry match(es)`,
          `Target: ${candidate.propertyName}`,
        ],
        recommendedChannel: 'CRM_REVIEW',
        targetTab: 'enquiries',
        relatedEntityType: 'ENQUIRY',
        relatedEntityId: candidate.id,
        relatedTitle: candidate.propertyName,
      });
    }

    // 5. High-intent repeated property views or active property interest with zero enquiries
    const topRepeat = params.intent.observedSignals.repeatedPropertyViews[0];
    const topPropertyInterest = activeInterests.find((i) =>
      ['PROJECT', 'CONFIGURATION', 'RESALE_LISTING', 'RENTAL_LISTING'].includes(i.interestType)
    );
    if (params.verifiedEnquiries.length === 0 && (topRepeat || topPropertyInterest)) {
      const targetName = topRepeat?.title || topPropertyInterest?.targetTitle || topPropertyInterest?.title || 'Shortlisted Property';
      const facts: string[] = [];
      if (topRepeat) facts.push(`Viewed ${topRepeat.title} ${topRepeat.viewCount} times`);
      if (topPropertyInterest) facts.push(`Active buying interest: ${topPropertyInterest.title}`);
      if (params.intent.explicitChoices.savedResourcesCount > 0) {
        facts.push(`${params.intent.explicitChoices.savedResourcesCount} saved property item(s)`);
      }
      actions.push({
        id: 'nba-schedule-high-intent',
        code: 'SCHEDULE_VISIT_FOR_HIGH_INTENT_PROPERTY',
        priority: topRepeat && topRepeat.viewCount >= 3 ? 'HIGH' : 'MEDIUM',
        title: `Propose Site Visit for ${targetName}`,
        rationale:
          'Buyer shows concentrated interest in this property without an enquiry or site visit scheduled yet.',
        evidenceFacts: facts,
        recommendedChannel: 'SITE_VISIT',
        targetTab: topPropertyInterest ? 'intent' : 'shortlists',
        relatedEntityType: topRepeat?.entityType || topPropertyInterest?.interestType || null,
        relatedEntityId:
          topRepeat?.entityId ||
          topPropertyInterest?.projectId ||
          topPropertyInterest?.resaleListingId ||
          topPropertyInterest?.rentalListingId ||
          null,
        relatedTitle: targetName,
      });
    }

    // 6. Corridor / Location Intelligence inventory recommendation
    const observedMicroMarkets: string[] = (
      params.locationIntelligence?.movementSummary?.topMicroMarkets || []
    ).map((m: any) => m.name);
    const corridorCandidate =
      params.intent.explicitChoices.watchedLocations[0] ||
      params.intent.explicitChoices.preferredLocations[0] ||
      observedMicroMarkets[0] ||
      params.intent.observedSignals.mostViewedLocations[0]?.name ||
      null;
    if (corridorCandidate) {
      const facts: string[] = [`Primary Kolkata corridor signal: ${corridorCandidate}`];
      if (params.intent.explicitChoices.preferredBhk.length > 0) {
        facts.push(`BHK preference: ${params.intent.explicitChoices.preferredBhk.join(', ')}`);
      }
      if (observedMicroMarkets.includes(corridorCandidate)) {
        facts.push('Confirmed by active geo/corridor proximity signals');
      }
      actions.push({
        id: 'nba-corridor-options',
        code: 'SHARE_CORRIDOR_INVENTORY_OPTIONS',
        priority: activeInterests.length === 0 ? 'MEDIUM' : 'LOW',
        title: `Share Curated Inventory in ${corridorCandidate}`,
        rationale: `Align inventory shortlist with buyer demand concentrated around ${corridorCandidate}.`,
        evidenceFacts: facts,
        recommendedChannel: 'WHATSAPP',
        targetTab: 'location',
        relatedEntityType: 'LOCATION',
        relatedTitle: corridorCandidate,
      });
    }

    // 7. Missing structured customer_interests despite active signals
    if (
      params.interests.length === 0 &&
      (params.intent.explicitChoices.preferredLocations.length > 0 ||
        params.intent.explicitChoices.preferredBhk.length > 0 ||
        params.intent.explicitChoices.savedResourcesCount > 0 ||
        params.verifiedEnquiries.length > 0)
    ) {
      actions.push({
        id: 'nba-capture-structured-interest',
        code: 'CAPTURE_STRUCTURED_INTEREST',
        priority: 'MEDIUM',
        title: 'Sync or Capture Structured Buying Interest',
        rationale:
          'Customer has behavioural or preference signals recorded but no structured Buying Intent items yet.',
        evidenceFacts: [
          'Structured customer_interests count: 0',
          ...(params.intent.explicitChoices.preferredLocations.length > 0
            ? [`Preferred localities: ${params.intent.explicitChoices.preferredLocations.join(', ')}`]
            : []),
        ],
        recommendedChannel: 'CRM_REVIEW',
        targetTab: 'intent',
      });
    }

    // 8. Re-engagement check if dormant >= 14 days with active interest or open enquiry
    const lastActiveMs = new Date(params.lastActiveAtIso).getTime();
    const daysSinceActive = Number.isFinite(lastActiveMs)
      ? Math.floor((Date.now() - lastActiveMs) / (24 * 60 * 60 * 1000))
      : 0;
    if (daysSinceActive >= 14 && (activeInterests.length > 0 || Boolean(openEnquiry))) {
      actions.push({
        id: 'nba-reengage-dormant',
        code: 'REENGAGE_DORMANT_BUYER',
        priority: 'MEDIUM',
        title: `Re-engage Buyer (${daysSinceActive} Days Quiet)`,
        rationale: `Buyer has ${activeInterests.length} active buying interest(s) with no activity in ${daysSinceActive} days.`,
        evidenceFacts: [
          `Days since last observed activity: ${daysSinceActive}`,
          `Active buying interests: ${activeInterests.length}`,
        ],
        recommendedChannel: 'WHATSAPP',
        targetTab: 'overview',
      });
    }

    const priorityRank: Record<NextBestActionDto['priority'], number> = {
      HIGH: 0,
      MEDIUM: 1,
      LOW: 2,
    };
    return actions
      .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])
      .slice(0, 6);
  }
}

export const buyingIntentService = new BuyingIntentService();
