import {
  assertZeroPrivatePiiInObject,
  type CuratedConfigurationOptionDto,
  type CuratedMediaItemDto,
  type CuratedPropertySnapshotDto,
  type FrozenFloorPlanMediaDto,
} from '../dto/portfolioDto';
import {
  type PortfolioAreaBasis,
  PortfolioInventoryIneligibleError,
  type PortfolioItemType,
  type PortfolioPropertyItem,
  PortfolioValidationError,
} from '../entities/portfolioEntities';
import type { PublicListingFurnishingDto } from '../../furnishings/dto';
import { MAX_CURATED_MEDIA_PER_ITEM } from '../validation/portfolioValidation';
import type { PublicProjectDto } from '../../projects/dto/projectDto';
import type { PublicResaleListingDto } from '../../projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../../projects/dto/rentalDto';
import { projectIntelligenceService } from '../../projects/services/projectIntelligenceService';
import { resaleListingService } from '../../projects/services/resaleService';
import { rentalListingService } from '../../projects/services/rentalService';
import { developerRepository } from '../../../infrastructure/repositories/developerProvider';
import { isKnownTestDeveloperSlug } from '../../developers/services/developerService';
import {
  classifyMediaOrigin,
  isApprovedFirstPartyMediaUrl,
  normalizeMediaPublicUrl,
} from '@/src/lib/mediaUtils';
import { formatIndianSqft, formatInrCompact, isPositivePrice } from '@/src/lib/priceUtils';

export interface PortfolioInventoryProviders {
  getPublicProjectById: (id: string) => Promise<PublicProjectDto | null>;
  getPublicProjectsByIdsForPortfolioPreview?: (ids: string[]) => Promise<Map<string, PublicProjectDto>>;
  getPublicResaleById: (id: string) => Promise<PublicResaleListingDto | null>;
  getPublicRentalById: (id: string) => Promise<PublicRentalListingDto | null>;
  getDeveloperById?: (id: string) => Promise<{ id: string; status: string; slug: string } | null>;
}

const defaultProviders: PortfolioInventoryProviders = {
  getPublicProjectById: (id) => projectIntelligenceService.getProjectById(id, false),
  getPublicProjectsByIdsForPortfolioPreview: (ids) =>
    projectIntelligenceService.getPublishedProjectsByIdsForPortfolioPreview(ids),
  getPublicResaleById: (id) => resaleListingService.getPublicListingById(id),
  getPublicRentalById: (id) => rentalListingService.getPublicListingById(id),
  getDeveloperById: (id) => developerRepository.findById(id),
};

export interface InventoryResolutionInput {
  itemType: PortfolioItemType;
  projectId?: string | null;
  resaleListingId?: string | null;
  rentalListingId?: string | null;
  projectConfigurationId?: string | null;
  curatedMediaIds?: string[] | null;
  includeBrochureLink?: boolean;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
  priceOverrideNote?: string | null;
}

export interface ResolvedPortfolioInventoryItem {
  itemType: PortfolioItemType;
  projectId: string | null;
  resaleListingId: string | null;
  rentalListingId: string | null;
  projectConfigurationId: string | null;
  includeBrochureLink: boolean;
  isSourcePriceOnRequest: boolean;
  displayedPriceAmount: number | null;
  displayedPriceLabel: string;
  isPriceOverride: boolean;
  canonicalPublicUrl: string;
  snapshot: CuratedPropertySnapshotDto;
}

const EXCLUDED_MEDIA_CATEGORIES = new Set([
  'FLOOR_PLANS',
  'FLOOR_PLAN',
  'MASTER_PLAN',
  'LOCATION',
  'LOCATION_MAP',
  'CONNECTIVITY_MAP',
  'BROCHURE',
  'WALKTHROUGH',
  'VIDEO',
]);

const EXCLUDED_MEDIA_TYPES = new Set(['VIDEO', 'BROCHURE', 'PDF']);

const EXCLUDED_MEDIA_ORIGINS = new Set([
  'PLACEHOLDER',
  'INVALID',
  'LEGACY_EXTERNAL',
  'EXTERNAL_STOCK',
  'EXTERNAL_VIDEO',
]);

export function isEligiblePortfolioPhoto(media: {
  id?: string | null;
  url?: string | null;
  category?: string | null;
  mediaType?: string | null;
}): { eligible: true; normalizedUrl: string } | { eligible: false } {
  if (!media || !media.id || typeof media.url !== 'string') {
    return { eligible: false };
  }
  const cat = (media.category || '').trim().toUpperCase();
  const mType = (media.mediaType || 'IMAGE').trim().toUpperCase();
  if (EXCLUDED_MEDIA_CATEGORIES.has(cat) || EXCLUDED_MEDIA_TYPES.has(mType)) {
    return { eligible: false };
  }
  const normalizedUrl = normalizeMediaPublicUrl(media.url);
  if (!normalizedUrl) {
    return { eligible: false };
  }
  const origin = classifyMediaOrigin(normalizedUrl);
  if (EXCLUDED_MEDIA_ORIGINS.has(origin) || !isApprovedFirstPartyMediaUrl(normalizedUrl)) {
    return { eligible: false };
  }
  return { eligible: true, normalizedUrl };
}

export function isEligibleFloorPlanMedia(media: {
  id?: string | null;
  url?: string | null;
  mediaType?: string | null;
}): { eligible: true; normalizedUrl: string } | { eligible: false } {
  if (!media || !media.id || typeof media.url !== 'string') {
    return { eligible: false };
  }
  const mType = (media.mediaType || 'IMAGE').trim().toUpperCase();
  if (EXCLUDED_MEDIA_TYPES.has(mType) || media.url.toLowerCase().endsWith('.pdf')) {
    return { eligible: false };
  }
  const normalizedUrl = normalizeMediaPublicUrl(media.url);
  if (!normalizedUrl) {
    return { eligible: false };
  }
  const origin = classifyMediaOrigin(normalizedUrl);
  if (EXCLUDED_MEDIA_ORIGINS.has(origin) || !isApprovedFirstPartyMediaUrl(normalizedUrl)) {
    return { eligible: false };
  }
  return { eligible: true, normalizedUrl };
}

export function buildCuratedMediaList(
  rawMedia: Array<{
    id: string;
    url: string;
    category: string;
    mediaType?: string;
    altText?: string | null;
    caption?: string | null;
    sortOrder: number;
    isFeatured: boolean;
  }>,
  curatedMediaIds?: string[] | null,
  options?: { tolerantMissingIds?: boolean; preserveGalleryOrder?: boolean }
): { media: CuratedMediaItemDto[]; availableMedia: CuratedMediaItemDto[] } {
  const availableMedia: CuratedMediaItemDto[] = [];
  for (const m of rawMedia) {
    const check = isEligiblePortfolioPhoto(m);
    if (!check.eligible) continue;
    availableMedia.push({
      id: m.id,
      url: check.normalizedUrl,
      category: m.category,
      mediaType: (m.mediaType || 'IMAGE').toUpperCase(),
      altText: m.altText ?? null,
      caption: m.caption ?? null,
      sortOrder: m.sortOrder,
      isFeatured: Boolean(m.isFeatured),
    });
  }

  if (options?.preserveGalleryOrder) {
    // Projects preserve exact canonical gallery order (sortOrder ASC, stable input order on tie)
    // so the first project gallery photograph is always the primary/cover image.
    availableMedia.sort((a, b) => a.sortOrder - b.sortOrder);
  } else {
    availableMedia.sort(
      (a, b) => Number(b.isFeatured) - Number(a.isFeatured) || a.sortOrder - b.sortOrder
    );
  }

  if (curatedMediaIds && curatedMediaIds.length > 0) {
    const dedupedIds = Array.from(new Set(curatedMediaIds.map((id) => id.trim()).filter(Boolean)));
    if (dedupedIds.length > MAX_CURATED_MEDIA_PER_ITEM) {
      throw new PortfolioValidationError(
        `You can select up to ${MAX_CURATED_MEDIA_PER_ITEM} photographs per property.`
      );
    }

    const byId = new Map(availableMedia.map((m) => [m.id, m]));
    const selected: CuratedMediaItemDto[] = [];
    for (const mediaId of dedupedIds) {
      const found = byId.get(mediaId);
      if (!found) {
        if (options?.tolerantMissingIds) {
          continue;
        }
        throw new PortfolioValidationError(
          `Curated media ID '${mediaId}' is not an eligible published photograph for this property.`
        );
      }
      selected.push({
        ...found,
        sortOrder: selected.length,
      });
    }

    if (selected.length > 0 || !options?.tolerantMissingIds) {
      return { media: selected, availableMedia };
    }
  }

  return {
    media: availableMedia.map((m, idx) => ({ ...m, sortOrder: idx })),
    availableMedia,
  };
}

function resolveAreaSummaryWithBasis(parts: {
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
  fallbackProjectArea?: string | null;
}): { areaSummary: string | null; areaBasis: PortfolioAreaBasis | null } {
  if (parts.plotArea && parts.plotArea > 0) {
    return { areaSummary: `${formatIndianSqft(parts.plotArea)} sq.ft. Plot`, areaBasis: 'PLOT' };
  }
  if (parts.carpetArea && parts.carpetArea > 0) {
    return { areaSummary: `${formatIndianSqft(parts.carpetArea)} sq.ft. Carpet`, areaBasis: 'CARPET' };
  }
  if (parts.superBuiltUpArea && parts.superBuiltUpArea > 0) {
    return { areaSummary: `${formatIndianSqft(parts.superBuiltUpArea)} sq.ft. SBUA`, areaBasis: 'SUPER_BUILT_UP' };
  }
  if (parts.builtUpArea && parts.builtUpArea > 0) {
    return { areaSummary: `${formatIndianSqft(parts.builtUpArea)} sq.ft. Built-up`, areaBasis: 'BUILT_UP' };
  }
  if (parts.fallbackProjectArea && parts.fallbackProjectArea.trim()) {
    return { areaSummary: parts.fallbackProjectArea.trim(), areaBasis: 'PROJECT_AREA' };
  }
  return { areaSummary: null, areaBasis: null };
}

function buildPublicFurnishingDetails(
  furnishings?: PublicListingFurnishingDto[] | null
): string[] | null {
  if (!Array.isArray(furnishings) || furnishings.length === 0) return null;
  const items = [...furnishings]
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((f) => {
      const name = typeof f?.name === 'string' ? f.name.trim() : '';
      if (!name) return null;
      const qty = typeof f.quantity === 'number' && Number.isFinite(f.quantity) && f.quantity > 1 ? ` × ${f.quantity}` : '';
      const brand = typeof f.brand === 'string' && f.brand.trim() ? ` (${f.brand.trim()})` : '';
      return `${name}${qty}${brand}`;
    })
    .filter((entry): entry is string => Boolean(entry));
  return items.length > 0 ? items : null;
}

function resolveDisplayedPricing(params: {
  isSourcePriceOnRequest: boolean;
  sourcePriceAmount: number | null;
  sourcePriceLabel: string;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
}): {
  displayedPriceAmount: number | null;
  displayedPriceLabel: string;
  isPriceOverride: boolean;
} {
  if (params.priceOverrideAmount !== null && params.priceOverrideAmount !== undefined) {
    if (!params.isSourcePriceOnRequest) {
      throw new PortfolioValidationError(
        'Indicative price override is only permitted when the source property price is Price on Request.'
      );
    }
    if (!isPositivePrice(params.priceOverrideAmount)) {
      throw new PortfolioValidationError('priceOverrideAmount must be a positive finite number.');
    }
    const label = params.priceOverrideLabel?.trim() || `${formatInrCompact(params.priceOverrideAmount)} (Indicative)`;
    return {
      displayedPriceAmount: params.priceOverrideAmount,
      displayedPriceLabel: label,
      isPriceOverride: true,
    };
  }

  return {
    displayedPriceAmount: params.sourcePriceAmount,
    displayedPriceLabel: params.sourcePriceLabel,
    isPriceOverride: false,
  };
}

export class PortfolioInventoryService {
  constructor(private readonly providers: PortfolioInventoryProviders = defaultProviders) {}

  async resolveAndValidateItem(
    input: InventoryResolutionInput,
    options?: { tolerantMissingMediaIds?: boolean }
  ): Promise<ResolvedPortfolioInventoryItem> {
    if (input.itemType === 'PROJECT') {
      if (!input.projectId) {
        throw new PortfolioValidationError('projectId is required for PROJECT items.');
      }
      if (input.resaleListingId || input.rentalListingId) {
        throw new PortfolioValidationError('PROJECT item cannot specify resaleListingId or rentalListingId.');
      }
      const project = await this.providers.getPublicProjectById(input.projectId);
      if (
        !project ||
        project.lifecycleStatus !== 'PUBLISHED' ||
        (project as { isPublished?: boolean }).isPublished === false ||
        /^neon-proj-\d+$/i.test(project.slug) ||
        isKnownTestDeveloperSlug(project.developer?.slug)
      ) {
        throw new PortfolioInventoryIneligibleError(
          `Project '${input.projectId}' does not exist or is not PUBLISHED. Only published inventory can be added to portfolios.`
        );
      }
      if (project.developer?.id && this.providers.getDeveloperById) {
        const dev = await this.providers.getDeveloperById(project.developer.id);
        if (dev && (dev.status !== 'PUBLISHED' || isKnownTestDeveloperSlug(dev.slug))) {
          throw new PortfolioInventoryIneligibleError(
            `Project '${input.projectId}' developer is not PUBLISHED. Only published inventory can be added to portfolios.`
          );
        }
      }
      return this.buildProjectResolution(project, input, options);
    }

    if (input.itemType === 'RESALE_LISTING') {
      if (!input.resaleListingId) {
        throw new PortfolioValidationError('resaleListingId is required for RESALE_LISTING items.');
      }
      if (input.projectId || input.rentalListingId || input.projectConfigurationId) {
        throw new PortfolioValidationError(
          'RESALE_LISTING item cannot specify projectId, projectConfigurationId, or rentalListingId.'
        );
      }
      if (input.includeBrochureLink) {
        throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
      }
      const listing = await this.providers.getPublicResaleById(input.resaleListingId);
      if (!listing) {
        throw new PortfolioInventoryIneligibleError(
          `Resale listing '${input.resaleListingId}' does not exist or is not eligible published inventory.`
        );
      }
      return this.buildResaleResolution(listing, input, options);
    }

    if (input.itemType === 'RENTAL_LISTING') {
      if (!input.rentalListingId) {
        throw new PortfolioValidationError('rentalListingId is required for RENTAL_LISTING items.');
      }
      if (input.projectId || input.resaleListingId || input.projectConfigurationId) {
        throw new PortfolioValidationError(
          'RENTAL_LISTING item cannot specify projectId, projectConfigurationId, or resaleListingId.'
        );
      }
      if (input.includeBrochureLink) {
        throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
      }
      const listing = await this.providers.getPublicRentalById(input.rentalListingId);
      if (!listing) {
        throw new PortfolioInventoryIneligibleError(
          `Rental listing '${input.rentalListingId}' does not exist or is not eligible published inventory.`
        );
      }
      return this.buildRentalResolution(listing, input, options);
    }

    throw new PortfolioValidationError(`Unsupported portfolio item type: '${String(input.itemType)}'.`);
  }

  async resolveExistingItemForPreview(
    item: PortfolioPropertyItem
  ): Promise<{ preview: CuratedPropertySnapshotDto | null; warning: string | null }> {
    try {
      const resolved = await this.resolveAndValidateItem(
        {
          itemType: item.itemType,
          projectId: item.projectId,
          resaleListingId: item.resaleListingId,
          rentalListingId: item.rentalListingId,
          projectConfigurationId: item.projectConfigurationId,
          curatedMediaIds: item.curatedMediaIds,
          includeBrochureLink: item.includeBrochureLink,
          priceOverrideAmount: item.priceOverrideAmount,
          priceOverrideLabel: item.priceOverrideLabel,
          priceOverrideNote: item.priceOverrideNote,
        },
        { tolerantMissingMediaIds: true }
      );
      return { preview: resolved.snapshot, warning: null };
    } catch (err) {
      if (err instanceof PortfolioInventoryIneligibleError) {
        return { preview: null, warning: err.message };
      }
      return {
        preview: null,
        warning: err instanceof Error ? err.message : 'Unable to resolve live property snapshot.',
      };
    }
  }

  /**
   * Resolves all portfolio items in a single batched round-trip for Portfolio detail & reorder views.
   * Deduplicates project/resale/rental IDs, batches project hydration when available, and skips
   * redundant per-item developer lookups when the batch helper has already validated developer status.
   */
  async resolvePortfolioItemsForPreviewBatch(
    items: PortfolioPropertyItem[]
  ): Promise<Map<string, { preview: CuratedPropertySnapshotDto | null; warning: string | null }>> {
    const output = new Map<string, { preview: CuratedPropertySnapshotDto | null; warning: string | null }>();
    if (items.length === 0) {
      return output;
    }

    const projectIds = Array.from(
      new Set(
        items
          .filter((item) => item.itemType === 'PROJECT' && item.projectId)
          .map((item) => item.projectId as string)
      )
    );
    const resaleIds = Array.from(
      new Set(
        items
          .filter((item) => item.itemType === 'RESALE_LISTING' && item.resaleListingId)
          .map((item) => item.resaleListingId as string)
      )
    );
    const rentalIds = Array.from(
      new Set(
        items
          .filter((item) => item.itemType === 'RENTAL_LISTING' && item.rentalListingId)
          .map((item) => item.rentalListingId as string)
      )
    );

    const usedBatchProjectLoader = Boolean(this.providers.getPublicProjectsByIdsForPortfolioPreview);
    const projectMap = new Map<string, PublicProjectDto | null>();
    const projectErrors = new Map<string, string>();
    const resaleMap = new Map<string, PublicResaleListingDto | null>();
    const resaleErrors = new Map<string, string>();
    const rentalMap = new Map<string, PublicRentalListingDto | null>();
    const rentalErrors = new Map<string, string>();
    const developerById = new Map<string, { id: string; status: string; slug: string } | null>();

    await Promise.all([
      projectIds.length > 0
        ? (async () => {
            if (this.providers.getPublicProjectsByIdsForPortfolioPreview) {
              const batch = await this.providers.getPublicProjectsByIdsForPortfolioPreview(projectIds);
              for (const id of projectIds) {
                projectMap.set(id, batch.get(id) ?? null);
              }
            } else {
              await Promise.all(
                projectIds.map(async (id) => {
                  try {
                    const p = await this.providers.getPublicProjectById(id);
                    projectMap.set(id, p);
                  } catch (err) {
                    projectErrors.set(id, err instanceof Error ? err.message : 'Unable to resolve project.');
                  }
                })
              );
              if (this.providers.getDeveloperById) {
                const devIds = Array.from(
                  new Set(
                    Array.from(projectMap.values())
                      .map((p) => p?.developer?.id)
                      .filter((id): id is string => Boolean(id))
                  )
                );
                await Promise.all(
                  devIds.map(async (devId) => {
                    const dev = await this.providers.getDeveloperById!(devId).catch(() => null);
                    developerById.set(devId, dev);
                  })
                );
              }
            }
          })()
        : Promise.resolve(),
      ...resaleIds.map(async (id) => {
        try {
          resaleMap.set(id, await this.providers.getPublicResaleById(id));
        } catch (err) {
          resaleErrors.set(id, err instanceof Error ? err.message : 'Unable to resolve resale listing.');
        }
      }),
      ...rentalIds.map(async (id) => {
        try {
          rentalMap.set(id, await this.providers.getPublicRentalById(id));
        } catch (err) {
          rentalErrors.set(id, err instanceof Error ? err.message : 'Unable to resolve rental listing.');
        }
      }),
    ]);

    for (const item of items) {
      const input: InventoryResolutionInput = {
        itemType: item.itemType,
        projectId: item.projectId,
        resaleListingId: item.resaleListingId,
        rentalListingId: item.rentalListingId,
        projectConfigurationId: item.projectConfigurationId,
        curatedMediaIds: item.curatedMediaIds,
        includeBrochureLink: item.includeBrochureLink,
        priceOverrideAmount: item.priceOverrideAmount,
        priceOverrideLabel: item.priceOverrideLabel,
        priceOverrideNote: item.priceOverrideNote,
      };

      try {
        if (item.itemType === 'PROJECT') {
          if (!item.projectId) {
            throw new PortfolioValidationError('projectId is required for PROJECT items.');
          }
          if (item.resaleListingId || item.rentalListingId) {
            throw new PortfolioValidationError('PROJECT item cannot specify resaleListingId or rentalListingId.');
          }
          const fetchError = projectErrors.get(item.projectId);
          if (fetchError) {
            throw new PortfolioInventoryIneligibleError(fetchError);
          }
          const project = projectMap.get(item.projectId) ?? null;
          if (
            !project ||
            project.lifecycleStatus !== 'PUBLISHED' ||
            (project as { isPublished?: boolean }).isPublished === false ||
            /^neon-proj-\d+$/i.test(project.slug) ||
            isKnownTestDeveloperSlug(project.developer?.slug)
          ) {
            throw new PortfolioInventoryIneligibleError(
              `Project '${item.projectId}' does not exist or is not PUBLISHED. Only published inventory can be added to portfolios.`
            );
          }
          if (!usedBatchProjectLoader && project.developer?.id && this.providers.getDeveloperById) {
            const dev = developerById.get(project.developer.id);
            if (dev && (dev.status !== 'PUBLISHED' || isKnownTestDeveloperSlug(dev.slug))) {
              throw new PortfolioInventoryIneligibleError(
                `Project '${item.projectId}' developer is not PUBLISHED. Only published inventory can be added to portfolios.`
              );
            }
          }
          const resolved = this.buildProjectResolution(project, input, { tolerantMissingMediaIds: true });
          output.set(item.id, { preview: resolved.snapshot, warning: null });
        } else if (item.itemType === 'RESALE_LISTING') {
          if (!item.resaleListingId) {
            throw new PortfolioValidationError('resaleListingId is required for RESALE_LISTING items.');
          }
          if (item.projectId || item.rentalListingId || item.projectConfigurationId) {
            throw new PortfolioValidationError(
              'RESALE_LISTING item cannot specify projectId, projectConfigurationId, or rentalListingId.'
            );
          }
          if (item.includeBrochureLink) {
            throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
          }
          const fetchError = resaleErrors.get(item.resaleListingId);
          if (fetchError) {
            throw new PortfolioInventoryIneligibleError(fetchError);
          }
          const listing = resaleMap.get(item.resaleListingId) ?? null;
          if (!listing) {
            throw new PortfolioInventoryIneligibleError(
              `Resale listing '${item.resaleListingId}' does not exist or is not eligible published inventory.`
            );
          }
          const resolved = this.buildResaleResolution(listing, input, { tolerantMissingMediaIds: true });
          output.set(item.id, { preview: resolved.snapshot, warning: null });
        } else if (item.itemType === 'RENTAL_LISTING') {
          if (!item.rentalListingId) {
            throw new PortfolioValidationError('rentalListingId is required for RENTAL_LISTING items.');
          }
          if (item.projectId || item.resaleListingId || item.projectConfigurationId) {
            throw new PortfolioValidationError(
              'RENTAL_LISTING item cannot specify projectId, projectConfigurationId, or resaleListingId.'
            );
          }
          if (item.includeBrochureLink) {
            throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
          }
          const fetchError = rentalErrors.get(item.rentalListingId);
          if (fetchError) {
            throw new PortfolioInventoryIneligibleError(fetchError);
          }
          const listing = rentalMap.get(item.rentalListingId) ?? null;
          if (!listing) {
            throw new PortfolioInventoryIneligibleError(
              `Rental listing '${item.rentalListingId}' does not exist or is not eligible published inventory.`
            );
          }
          const resolved = this.buildRentalResolution(listing, input, { tolerantMissingMediaIds: true });
          output.set(item.id, { preview: resolved.snapshot, warning: null });
        } else {
          throw new PortfolioValidationError(`Unsupported portfolio item type: '${String(item.itemType)}'.`);
        }
      } catch (err) {
        if (err instanceof PortfolioInventoryIneligibleError) {
          output.set(item.id, { preview: null, warning: err.message });
        } else {
          output.set(item.id, {
            preview: null,
            warning: err instanceof Error ? err.message : 'Unable to resolve live property snapshot.',
          });
        }
      }
    }

    return output;
  }

  private buildProjectResolution(
    project: PublicProjectDto,
    input: InventoryResolutionInput,
    options?: { tolerantMissingMediaIds?: boolean }
  ): ResolvedPortfolioInventoryItem {
    const configs: CuratedConfigurationOptionDto[] = (project.configurations || []).map((c) => {
      const floorPlans: FrozenFloorPlanMediaDto[] = [];
      for (const fp of c.floorPlans || []) {
        const check = isEligibleFloorPlanMedia({
          id: fp.id,
          url: fp.url,
          mediaType: fp.mediaType,
        });
        if (!check.eligible) continue;
        floorPlans.push({
          id: fp.id,
          url: check.normalizedUrl,
          caption: fp.caption ?? null,
          altText: fp.altText ?? null,
        });
      }

      return {
        id: c.id,
        name: c.name,
        bedroomCount: c.bedroomCount ?? null,
        typology: c.typology ?? null,
        carpetArea: c.carpetArea ?? null,
        builtUpArea: c.builtUpArea ?? null,
        superBuiltUpArea: c.superBuiltUpArea ?? null,
        price: isPositivePrice(c.price) && !c.priceOnRequest && !project.priceOnRequest ? c.price : null,
        priceBasis: c.priceBasis ?? null,
        priceOnRequest: Boolean(project.priceOnRequest || c.priceOnRequest || !isPositivePrice(c.price)),
        effectivePricePerSqft:
          !project.priceOnRequest && !c.priceOnRequest && isPositivePrice(c.effectivePricePerSqft)
            ? c.effectivePricePerSqft
            : null,
        availability: c.availability ?? null,
        ...(floorPlans.length > 0 ? { floorPlans } : {}),
      };
    });

    let selectedConfig: CuratedConfigurationOptionDto | null = null;
    if (input.projectConfigurationId) {
      selectedConfig = configs.find((c) => c.id === input.projectConfigurationId) || null;
      if (!selectedConfig) {
        throw new PortfolioValidationError(
          `Configuration '${input.projectConfigurationId}' does not belong to project '${project.id}'.`
        );
      }
    }

    const isSourcePriceOnRequest = selectedConfig
      ? selectedConfig.priceOnRequest
      : Boolean(project.pricing?.priceOnRequest || project.priceOnRequest || !isPositivePrice(project.pricing?.startingPrice));

    const sourcePriceAmount = selectedConfig
      ? selectedConfig.price
      : !isSourcePriceOnRequest && isPositivePrice(project.pricing?.startingPrice)
        ? project.pricing.startingPrice
        : null;

    const sourcePriceMaxAmount =
      !selectedConfig && !isSourcePriceOnRequest && isPositivePrice(project.pricing?.maximumPrice)
        ? project.pricing.maximumPrice
        : null;

    let sourcePriceLabel = 'Price on Request';
    if (!isSourcePriceOnRequest && sourcePriceAmount) {
      if (sourcePriceMaxAmount && sourcePriceMaxAmount > sourcePriceAmount) {
        sourcePriceLabel = `${formatInrCompact(sourcePriceAmount)} – ${formatInrCompact(sourcePriceMaxAmount)}`;
      } else if (selectedConfig) {
        sourcePriceLabel = formatInrCompact(sourcePriceAmount);
      } else {
        sourcePriceLabel = `From ${formatInrCompact(sourcePriceAmount)}`;
      }
    }

    const displayed = resolveDisplayedPricing({
      isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceLabel,
      priceOverrideAmount: input.priceOverrideAmount,
      priceOverrideLabel: input.priceOverrideLabel,
    });

    const brochureAvailable = Boolean(project.hasBrochure && project.brochure?.available);
    const brochureMediaId = brochureAvailable ? (project.brochure?.projectMediaId ?? null) : null;
    if (input.includeBrochureLink && !brochureAvailable) {
      throw new PortfolioValidationError(
        `Brochure link cannot be enabled because project '${project.name}' does not have an active brochure.`
      );
    }
    const includeBrochureLink = Boolean(input.includeBrochureLink && brochureAvailable);
    const { media, availableMedia } = buildCuratedMediaList(
      project.media || [],
      input.curatedMediaIds,
      { tolerantMissingIds: options?.tolerantMissingMediaIds, preserveGalleryOrder: true }
    );
    const localityName = project.location?.name ?? null;
    const cityName =
      project.location?.path?.find((p) => p.type === 'CITY')?.name ??
      project.location?.path?.[0]?.name ??
      null;

    const { areaSummary, areaBasis } = selectedConfig
      ? resolveAreaSummaryWithBasis({
          carpetArea: selectedConfig.carpetArea,
          builtUpArea: selectedConfig.builtUpArea,
          superBuiltUpArea: selectedConfig.superBuiltUpArea,
        })
      : resolveAreaSummaryWithBasis({
          fallbackProjectArea: project.snapshot?.projectArea ?? null,
        });

    const sourcePriceBasis = selectedConfig
      ? (selectedConfig.priceBasis ?? project.pricing?.priceBasis ?? null)
      : (project.pricing?.priceBasis ?? null);

    const highlights: string[] = [];
    if (project.rera?.hasVerifiedReraBadge && project.rera.registrationNumber) {
      highlights.push(`RERA Verified (${project.rera.registrationNumber})`);
    }
    if (project.possession || project.snapshot?.possession) {
      highlights.push(`Possession: ${project.possession || project.snapshot?.possession}`);
    }
    if (project.snapshot?.configurations) {
      highlights.push(`Configurations: ${project.snapshot.configurations}`);
    }
    for (const c of (project.considerations || []).filter((x) => x.section === 'WHY_CONSIDER' && x.isVisible).slice(0, 3)) {
      highlights.push(c.title);
    }

    const canonicalPublicUrl = `/projects/${project.slug}`;
    const snapshot: CuratedPropertySnapshotDto = {
      itemType: 'PROJECT',
      sourceId: project.id,
      slug: project.slug,
      title: project.name,
      subtitle: project.shortDescription ?? (project.developer?.name ? `By ${project.developer.name}` : null),
      description: project.description ?? project.shortDescription ?? null,
      propertyType: project.propertyType,
      typology: selectedConfig?.typology ?? null,
      projectStatus: project.status,
      developerName: project.developer?.name ?? null,
      developerSlug: project.developer?.slug ?? null,
      localityName,
      cityName,
      address: project.address ?? null,
      latitude: project.latitude ?? null,
      longitude: project.longitude ?? null,
      configurationSummary: selectedConfig?.name ?? project.snapshot?.configurations ?? null,
      bedroomCount: selectedConfig?.bedroomCount ?? null,
      carpetArea: selectedConfig?.carpetArea ?? null,
      builtUpArea: selectedConfig?.builtUpArea ?? null,
      superBuiltUpArea: selectedConfig?.superBuiltUpArea ?? null,
      plotArea: null,
      areaSummary,
      areaBasis,
      pricingUnit: 'TOTAL_PRICE',
      sourcePriceOnRequest: isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceMaxAmount,
      sourcePriceLabel,
      sourcePriceBasis,
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      priceOverrideAmount: displayed.isPriceOverride ? displayed.displayedPriceAmount : null,
      priceOverrideLabel: displayed.isPriceOverride ? displayed.displayedPriceLabel : null,
      priceOverrideNote: displayed.isPriceOverride ? (input.priceOverrideNote ?? null) : null,
      monthlyRentAmount: null,
      maintenanceAmount: null,
      securityDepositAmount: null,
      possessionSummary: project.possession ?? project.snapshot?.possession ?? null,
      furnishing: null,
      furnishingDetails: null,
      leaseDuration: null,
      noticePeriod: null,
      availabilityDate: null,
      facing: null,
      floorCategory: null,
      bathroomCount: null,
      balconyCount: null,
      coveredParking: null,
      openParking: null,
      propertyAgeYears: null,
      totalFloors: null,
      projectArea: project.snapshot?.projectArea ?? project.projectArea ?? null,
      towerCount: project.snapshot?.towerCount ?? project.towerCount ?? null,
      totalUnits: project.snapshot?.totalUnits ?? project.totalUnits ?? null,
      floors: project.snapshot?.floors ?? project.floors ?? null,
      isCornerPlot: null,
      reraVerified: Boolean(project.rera?.hasVerifiedReraBadge),
      reraRegistrationNumber: project.rera?.registrationNumber ?? null,
      brochureAvailable,
      brochureMediaId,
      includeBrochureLink,
      amenities: (project.amenities || []).map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
      })),
      highlights,
      media,
      totalAvailablePhotoCount: availableMedia.length,
      availableMedia,
      selectedConfiguration: selectedConfig,
      projectConfigurations: configs,
      availableConfigurations: configs,
      canonicalPublicUrl,
    };

    assertZeroPrivatePiiInObject(snapshot, 'projectSnapshot');

    return {
      itemType: 'PROJECT',
      projectId: project.id,
      resaleListingId: null,
      rentalListingId: null,
      projectConfigurationId: selectedConfig?.id ?? null,
      includeBrochureLink,
      isSourcePriceOnRequest,
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      canonicalPublicUrl,
      snapshot,
    };
  }

  private buildResaleResolution(
    listing: PublicResaleListingDto,
    input: InventoryResolutionInput,
    options?: { tolerantMissingMediaIds?: boolean }
  ): ResolvedPortfolioInventoryItem {
    const isSourcePriceOnRequest = !isPositivePrice(listing.askingPrice);
    const sourcePriceAmount = isSourcePriceOnRequest ? null : listing.askingPrice;
    const sourcePriceLabel = isSourcePriceOnRequest ? 'Price on Request' : formatInrCompact(listing.askingPrice);

    const displayed = resolveDisplayedPricing({
      isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceLabel,
      priceOverrideAmount: input.priceOverrideAmount,
      priceOverrideLabel: input.priceOverrideLabel,
    });

    const { media, availableMedia } = buildCuratedMediaList(
      listing.media || [],
      input.curatedMediaIds,
      { tolerantMissingIds: options?.tolerantMissingMediaIds }
    );
    const loc = listing.location ?? listing.project?.location ?? null;
    const localityName = listing.customLocalityDisplay ?? loc?.name ?? null;
    const cityName = loc?.path?.find((p) => p.type === 'CITY')?.name ?? loc?.path?.[0]?.name ?? null;

    const title =
      listing.headline?.trim() ||
      `${listing.configuration || (listing.bedroomCount ? `${listing.bedroomCount} BHK` : listing.propertyType)} in ${listing.project?.name || listing.customProjectDisplay || localityName || 'Pune'}`;

    const highlights: string[] = [];
    if (listing.isVerified) highlights.push('Verified Resale Property');
    if (listing.facing) highlights.push(`${listing.facing.replace('_', '-')} Facing`);
    if (listing.furnishing) highlights.push(listing.furnishing.replace('_', ' '));
    if (listing.coveredParking && listing.coveredParking > 0) {
      highlights.push(`${listing.coveredParking} Covered Parking`);
    }

    const { areaSummary, areaBasis } = resolveAreaSummaryWithBasis({
      carpetArea: listing.carpetArea,
      builtUpArea: listing.builtUpArea,
      superBuiltUpArea: listing.superBuiltUpArea,
      plotArea: listing.plotArea,
    });
    const furnishingDetails = buildPublicFurnishingDetails(listing.furnishings);

    const canonicalPublicUrl = `/buy/${listing.slug || listing.id}`;
    const snapshot: CuratedPropertySnapshotDto = {
      itemType: 'RESALE_LISTING',
      sourceId: listing.id,
      slug: listing.slug ?? null,
      title,
      subtitle: listing.project?.name ?? listing.customProjectDisplay ?? null,
      propertyType: listing.propertyType,
      typology: listing.typology,
      projectStatus: listing.project?.status ?? null,
      developerName: listing.project?.developerName ?? null,
      developerSlug: listing.project?.developerSlug ?? null,
      localityName,
      cityName,
      address: null,
      latitude: loc?.latitude ?? null,
      longitude: loc?.longitude ?? null,
      configurationSummary:
        listing.configuration ?? (listing.bedroomCount ? `${listing.bedroomCount} BHK` : listing.typology),
      bedroomCount: listing.bedroomCount ?? null,
      carpetArea: listing.carpetArea ?? null,
      builtUpArea: listing.builtUpArea ?? null,
      superBuiltUpArea: listing.superBuiltUpArea ?? null,
      plotArea: listing.plotArea ?? null,
      areaSummary,
      areaBasis,
      pricingUnit: 'TOTAL_PRICE',
      sourcePriceOnRequest: isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceMaxAmount: null,
      sourcePriceLabel,
      sourcePriceBasis: isSourcePriceOnRequest ? null : 'ASKING_PRICE',
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      priceOverrideAmount: displayed.isPriceOverride ? displayed.displayedPriceAmount : null,
      priceOverrideLabel: displayed.isPriceOverride ? displayed.displayedPriceLabel : null,
      priceOverrideNote: displayed.isPriceOverride ? (input.priceOverrideNote ?? null) : null,
      monthlyRentAmount: null,
      maintenanceAmount: null,
      securityDepositAmount: null,
      possessionSummary: listing.possession ?? null,
      furnishing: listing.furnishing ?? null,
      furnishingDetails,
      leaseDuration: null,
      noticePeriod: null,
      availabilityDate: null,
      facing: listing.facing ?? null,
      floorCategory: listing.floorCategory ?? null,
      bathroomCount: listing.bathroomCount ?? null,
      balconyCount: listing.balconyCount ?? null,
      coveredParking: listing.coveredParking ?? null,
      openParking: listing.openParking ?? null,
      propertyAgeYears: listing.propertyAgeYears ?? null,
      totalFloors: listing.totalFloors ?? null,
      isCornerPlot: listing.isCornerPlot ?? null,
      reraVerified: Boolean(listing.project?.reraVerified),
      reraRegistrationNumber: null,
      brochureAvailable: false,
      includeBrochureLink: false,
      amenities: (listing.amenities || []).map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
      })),
      highlights,
      media,
      totalAvailablePhotoCount: availableMedia.length,
      availableMedia,
      selectedConfiguration: null,
      availableConfigurations: [],
      canonicalPublicUrl,
    };

    assertZeroPrivatePiiInObject(snapshot, 'resaleSnapshot');

    return {
      itemType: 'RESALE_LISTING',
      projectId: null,
      resaleListingId: listing.id,
      rentalListingId: null,
      projectConfigurationId: null,
      includeBrochureLink: false,
      isSourcePriceOnRequest,
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      canonicalPublicUrl,
      snapshot,
    };
  }

  private buildRentalResolution(
    listing: PublicRentalListingDto,
    input: InventoryResolutionInput,
    options?: { tolerantMissingMediaIds?: boolean }
  ): ResolvedPortfolioInventoryItem {
    const isSourcePriceOnRequest = !isPositivePrice(listing.monthlyRent);
    const sourcePriceAmount = isSourcePriceOnRequest ? null : listing.monthlyRent;
    const sourcePriceLabel = isSourcePriceOnRequest
      ? 'Price on Request'
      : `${formatInrCompact(listing.monthlyRent)} / mo`;

    const displayed = resolveDisplayedPricing({
      isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceLabel,
      priceOverrideAmount: input.priceOverrideAmount,
      priceOverrideLabel: input.priceOverrideLabel,
    });

    const { media, availableMedia } = buildCuratedMediaList(
      (listing.media || []).map((m) => ({
        id: m.id,
        url: m.url,
        category: m.category,
        mediaType: (m as { mediaType?: string }).mediaType || 'IMAGE',
        altText: m.altText,
        caption: m.caption,
        sortOrder: m.sortOrder,
        isFeatured: m.isFeatured,
      })),
      input.curatedMediaIds,
      { tolerantMissingIds: options?.tolerantMissingMediaIds }
    );
    const loc = listing.location ?? listing.project?.location ?? null;
    const localityName = listing.customLocalityDisplay ?? loc?.name ?? null;
    const cityName = loc?.path?.find((p) => p.type === 'CITY')?.name ?? loc?.path?.[0]?.name ?? null;

    const title =
      listing.headline?.trim() ||
      `${listing.configuration || (listing.bedroomCount ? `${listing.bedroomCount} BHK` : listing.propertyType)} for Rent in ${listing.project?.name || listing.customProjectDisplay || localityName || 'Pune'}`;

    const highlights: string[] = [];
    if (listing.isVerified) highlights.push('Verified Rental Property');
    if (listing.furnishing) highlights.push(listing.furnishing.replace('_', ' '));
    if (listing.leaseDuration) highlights.push(`Lease: ${listing.leaseDuration}`);
    if (listing.securityDeposit && listing.securityDeposit > 0) {
      highlights.push(`Deposit: ${formatInrCompact(listing.securityDeposit)}`);
    }

    const { areaSummary, areaBasis } = resolveAreaSummaryWithBasis({
      carpetArea: listing.carpetArea,
      builtUpArea: listing.builtUpArea,
      superBuiltUpArea: listing.superBuiltUpArea,
      plotArea: listing.plotArea,
    });
    const furnishingDetails = buildPublicFurnishingDetails(listing.furnishings);

    const canonicalPublicUrl = `/rent/${listing.slug || listing.id}`;
    const snapshot: CuratedPropertySnapshotDto = {
      itemType: 'RENTAL_LISTING',
      sourceId: listing.id,
      slug: listing.slug ?? null,
      title,
      subtitle: listing.project?.name ?? listing.customProjectDisplay ?? null,
      propertyType: listing.propertyType,
      typology: listing.typology,
      projectStatus: listing.project?.status ?? null,
      developerName: listing.project?.developerName ?? null,
      developerSlug: listing.project?.developerSlug ?? null,
      localityName,
      cityName,
      address: null,
      latitude: loc?.latitude ?? null,
      longitude: loc?.longitude ?? null,
      configurationSummary:
        listing.configuration ?? (listing.bedroomCount ? `${listing.bedroomCount} BHK` : listing.typology),
      bedroomCount: listing.bedroomCount ?? null,
      carpetArea: listing.carpetArea ?? null,
      builtUpArea: listing.builtUpArea ?? null,
      superBuiltUpArea: listing.superBuiltUpArea ?? null,
      plotArea: listing.plotArea ?? null,
      areaSummary,
      areaBasis,
      pricingUnit: 'MONTHLY_RENT',
      sourcePriceOnRequest: isSourcePriceOnRequest,
      sourcePriceAmount,
      sourcePriceMaxAmount: null,
      sourcePriceLabel,
      sourcePriceBasis: isSourcePriceOnRequest ? null : 'MONTHLY_RENT',
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      priceOverrideAmount: displayed.isPriceOverride ? displayed.displayedPriceAmount : null,
      priceOverrideLabel: displayed.isPriceOverride ? displayed.displayedPriceLabel : null,
      priceOverrideNote: displayed.isPriceOverride ? (input.priceOverrideNote ?? null) : null,
      monthlyRentAmount: sourcePriceAmount,
      maintenanceAmount: listing.maintenance ?? null,
      securityDepositAmount: listing.securityDeposit ?? null,
      possessionSummary: listing.possession ?? null,
      furnishing: listing.furnishing ?? null,
      furnishingDetails,
      leaseDuration: listing.leaseDuration ?? null,
      noticePeriod: listing.noticePeriod ?? null,
      availabilityDate: listing.availabilityDate ?? null,
      facing: listing.facing ?? null,
      floorCategory: listing.floorCategory ?? null,
      bathroomCount: listing.bathroomCount ?? null,
      balconyCount: listing.balconyCount ?? null,
      coveredParking: listing.coveredParking ?? null,
      openParking: listing.openParking ?? null,
      propertyAgeYears: listing.propertyAgeYears ?? null,
      totalFloors: listing.totalFloors ?? null,
      isCornerPlot: listing.isCornerPlot ?? null,
      reraVerified: Boolean(listing.project?.reraVerified),
      reraRegistrationNumber: null,
      brochureAvailable: false,
      includeBrochureLink: false,
      amenities: (listing.amenities || []).map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
      })),
      highlights,
      media,
      totalAvailablePhotoCount: availableMedia.length,
      availableMedia,
      selectedConfiguration: null,
      availableConfigurations: [],
      canonicalPublicUrl,
    };

    assertZeroPrivatePiiInObject(snapshot, 'rentalSnapshot');

    return {
      itemType: 'RENTAL_LISTING',
      projectId: null,
      resaleListingId: null,
      rentalListingId: listing.id,
      projectConfigurationId: null,
      includeBrochureLink: false,
      isSourcePriceOnRequest,
      displayedPriceAmount: displayed.displayedPriceAmount,
      displayedPriceLabel: displayed.displayedPriceLabel,
      isPriceOverride: displayed.isPriceOverride,
      canonicalPublicUrl,
      snapshot,
    };
  }
}

export const portfolioInventoryService = new PortfolioInventoryService();
