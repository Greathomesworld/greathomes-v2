import {
  assertZeroPrivatePiiInObject,
  type CuratedConfigurationOptionDto,
  type PortfolioInventorySearchCandidateDto,
  type PortfolioInventorySearchResultDto,
} from '../dto/portfolioDto';
import {
  type PortfolioClient,
  PortfolioNotFoundError,
  PortfolioValidationError,
} from '../entities/portfolioEntities';
import {
  portfolioRepository,
  type PortfolioRepository,
} from '../repositories/portfolioRepository';
import { inventorySearchQuerySchema } from '../validation/portfolioValidation';
import {
  assertPortfolioOwnershipAccess,
  type PortfolioActorContext,
} from './portfolioAccessControl';
import { buildCuratedMediaList } from './portfolioInventoryService';
import { propertyDiscoveryService } from '../../projects/services/propertyDiscoveryService';
import { deriveProjectPricingSummary } from '../../projects/dto/projectDto';
import {
  resaleListingService,
  isKnownTestResaleListing,
} from '../../projects/services/resaleService';
import {
  rentalListingService,
  isKnownTestRentalListing,
} from '../../projects/services/rentalService';
import type { PublicResaleListingDto } from '../../projects/dto/resaleDto';
import type { PublicRentalListingDto } from '../../projects/dto/rentalDto';
import { isKnownTestDeveloperSlug } from '../../developers/services/developerService';
import { formatBhkNumber } from '../../projects/typology';
import { formatInrCompact, isPositivePrice } from '@/src/lib/priceUtils';

export interface PortfolioInventoryReferenceMaps {
  devMap: Map<string, any>;
  locMap: Map<string, any>;
  configMap: Map<string, any>;
  configsByProject: Map<string, any[]>;
  mediaByProject: Map<string, any[]>;
  reraByProject: Map<string, any>;
  projectMap: Map<string, any>;
  projectsList: any[];
  locs: any[];
}

export interface PortfolioInventorySearchProviders {
  getReferenceMaps: () => Promise<PortfolioInventoryReferenceMaps>;
  listPublicResaleListings: (
    maps: PortfolioInventoryReferenceMaps
  ) => Promise<PublicResaleListingDto[]>;
  listPublicRentalListings: (
    maps: PortfolioInventoryReferenceMaps
  ) => Promise<PublicRentalListingDto[]>;
  repo: Pick<PortfolioRepository, 'findPortfolioById' | 'listItemsByPortfolioId' | 'findClientById'>;
}

const defaultProviders: PortfolioInventorySearchProviders = {
  getReferenceMaps: () => propertyDiscoveryService.getReferenceMaps(),
  listPublicResaleListings: (maps) =>
    resaleListingService.listPublicListings({
      skipAmenities: true,
      preloadedContext: {
        projectMap: maps.projectMap,
        devMap: maps.devMap,
        locMap: maps.locMap,
        mediaByProject: maps.mediaByProject,
        configsByProject: maps.configsByProject,
        reraByProject: maps.reraByProject,
      },
    }),
  listPublicRentalListings: (maps) =>
    rentalListingService.listPublicListings({
      skipAmenities: true,
      preloadedContext: {
        projectMap: maps.projectMap,
        devMap: maps.devMap,
        locMap: maps.locMap,
        mediaByProject: maps.mediaByProject,
        configsByProject: maps.configsByProject,
        reraByProject: maps.reraByProject,
      },
    }),
  repo: portfolioRepository,
};

function isPublishedEligibleProject(proj: any, devMap: Map<string, any>): boolean {
  if (!proj || !proj.id || !proj.name || !proj.slug) return false;
  if (/^neon-proj-\d+$/i.test(proj.slug)) return false;
  if (proj.lifecycleStatus) {
    if (proj.lifecycleStatus !== 'PUBLISHED' || proj.isPublished === false) return false;
  } else if (proj.isPublished !== true) {
    return false;
  }
  const dev = proj.developerId ? devMap.get(proj.developerId) : null;
  if (dev && (dev.status !== 'PUBLISHED' || isKnownTestDeveloperSlug(dev.slug))) {
    return false;
  }
  return true;
}

function resolveCityAndLocality(
  locationId: string | null | undefined,
  locMap: Map<string, any>,
  customLocalityDisplay?: string | null
): { localityName: string | null; cityName: string | null; locationIds: string[] } {
  const loc = locationId ? locMap.get(locationId) : null;
  if (!loc) {
    return {
      localityName: customLocalityDisplay ?? null,
      cityName: null,
      locationIds: [],
    };
  }
  const chain: any[] = [];
  let cursor: any = loc;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.push(cursor);
    cursor = cursor.parentId ? locMap.get(cursor.parentId) : null;
  }
  const cityNode = chain.find((c) => c.type === 'CITY') ?? chain[chain.length - 1] ?? null;
  return {
    localityName: customLocalityDisplay ?? loc.name ?? null,
    cityName: cityNode?.name ?? null,
    locationIds: chain.map((c) => c.id),
  };
}

function buildAllowedLocationSet(queryLocation: string, locs: any[]): Set<string> | null {
  const clean = queryLocation.trim().toLowerCase();
  if (!clean) return null;

  const seeds = locs.filter(
    (l) =>
      l.id === queryLocation.trim() ||
      (typeof l.slug === 'string' && l.slug.toLowerCase() === clean) ||
      (typeof l.name === 'string' && l.name.toLowerCase() === clean) ||
      (typeof l.name === 'string' && l.name.toLowerCase().includes(clean))
  );
  if (seeds.length === 0) return new Set();

  const allowed = new Set<string>(seeds.map((s) => s.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const loc of locs) {
      if (loc.parentId && allowed.has(loc.parentId) && !allowed.has(loc.id)) {
        allowed.add(loc.id);
        changed = true;
      }
    }
  }
  return allowed;
}

function hasMatchingPropertyType(targetType: string, candidateTypes: Array<string | null | undefined>): boolean {
  const target = targetType.trim().toUpperCase();
  const normalizedTarget = target === 'FLAT' ? 'APARTMENT' : target;
  return candidateTypes.some((c) => {
    if (!c) return false;
    const upper = c.trim().toUpperCase();
    return (
      upper === target ||
      upper === normalizedTarget ||
      (upper === 'FLAT' && normalizedTarget === 'APARTMENT')
    );
  });
}

function evaluateBriefMatch(
  candidate: {
    itemType: 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING';
    propertyTypes: string[];
    bedroomValues: number[];
    sourcePriceOnRequest: boolean;
    sourcePriceAmount: number | null;
    sourcePriceMaxAmount: number | null;
    localityName: string | null;
    cityName: string | null;
  },
  client: PortfolioClient | null
): PortfolioInventorySearchCandidateDto['briefMatch'] {
  if (!client) {
    return {
      matchesBudget: null,
      matchesBedrooms: null,
      matchesLocation: null,
      matchesPropertyType: null,
      reasons: [],
    };
  }

  const reasons: string[] = [];

  // Budget match: never conflate purchase capital budget with monthly rent
  let matchesBudget: boolean | null = null;
  const hasMin = client.budgetMin !== null && client.budgetMin !== undefined;
  const hasMax = client.budgetMax !== null && client.budgetMax !== undefined;
  if (hasMin || hasMax) {
    const isRentCandidate = candidate.itemType === 'RENTAL_LISTING';
    const intentMatchesRental = client.transactionIntent === 'RENT';
    const intentMatchesSale =
      client.transactionIntent === 'BUY' ||
      client.transactionIntent === 'INVEST' ||
      client.transactionIntent === 'BOTH';

    const comparable =
      (isRentCandidate && intentMatchesRental) ||
      (!isRentCandidate && intentMatchesSale);

    if (comparable && !candidate.sourcePriceOnRequest && candidate.sourcePriceAmount) {
      const pLow = candidate.sourcePriceAmount;
      const pHigh = candidate.sourcePriceMaxAmount ?? candidate.sourcePriceAmount;
      const bMin = hasMin ? client.budgetMin! : 0;
      const bMax = hasMax ? client.budgetMax! : Number.MAX_SAFE_INTEGER;
      matchesBudget = pHigh >= bMin && pLow <= bMax;
      if (matchesBudget) {
        reasons.push(isRentCandidate ? 'Within rent budget' : 'Within budget');
      }
    } else if (comparable && candidate.sourcePriceOnRequest) {
      matchesBudget = null;
    }
  }

  let matchesBedrooms: boolean | null = null;
  if (client.preferredBedrooms && client.preferredBedrooms.length > 0 && candidate.bedroomValues.length > 0) {
    matchesBedrooms = client.preferredBedrooms.some((pref) =>
      candidate.bedroomValues.some((b) => Math.abs(b - pref) < 0.01 || (pref >= 5 && b >= 5))
    );
    if (matchesBedrooms) {
      reasons.push(`Matches ${client.preferredBedrooms.map((b) => `${b} BHK`).join(' / ')}`);
    }
  }

  let matchesLocation: boolean | null = null;
  if (client.preferredLocations && client.preferredLocations.length > 0) {
    const locHay = [candidate.localityName, candidate.cityName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (locHay) {
      matchesLocation = client.preferredLocations.some((pref) =>
        locHay.includes(pref.trim().toLowerCase())
      );
      if (matchesLocation) {
        reasons.push(`Preferred locality (${candidate.localityName || candidate.cityName})`);
      }
    }
  }

  let matchesPropertyType: boolean | null = null;
  if (client.preferredPropertyTypes && client.preferredPropertyTypes.length > 0) {
    matchesPropertyType = client.preferredPropertyTypes.some((pt) =>
      hasMatchingPropertyType(pt, candidate.propertyTypes)
    );
    if (matchesPropertyType) {
      reasons.push('Matches property type');
    }
  }

  return {
    matchesBudget,
    matchesBedrooms,
    matchesLocation,
    matchesPropertyType,
    reasons,
  };
}

export class PortfolioInventorySearchService {
  constructor(private readonly providers: PortfolioInventorySearchProviders = defaultProviders) {}

  async searchInventory(
    rawParams: unknown,
    actor: PortfolioActorContext
  ): Promise<PortfolioInventorySearchResultDto> {
    const parsed = inventorySearchQuerySchema.safeParse(rawParams);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid inventory search query.');
    }
    const query = parsed.data;

    let client: PortfolioClient | null = null;
    const existingProjectMap = new Map<string, string>();
    const existingResaleMap = new Map<string, string>();
    const existingRentalMap = new Map<string, string>();

    if (query.portfolioId) {
      const portfolio = await this.providers.repo.findPortfolioById(query.portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${query.portfolioId}' not found.`);
      }
      assertPortfolioOwnershipAccess(actor, portfolio);
      const [items, foundClient] = await Promise.all([
        this.providers.repo.listItemsByPortfolioId(query.portfolioId),
        this.providers.repo.findClientById(portfolio.clientId),
      ]);
      client = foundClient;
      for (const item of items) {
        if (item.itemType === 'PROJECT' && item.projectId) {
          existingProjectMap.set(item.projectId, item.id);
        } else if (item.itemType === 'RESALE_LISTING' && item.resaleListingId) {
          existingResaleMap.set(item.resaleListingId, item.id);
        } else if (item.itemType === 'RENTAL_LISTING' && item.rentalListingId) {
          existingRentalMap.set(item.rentalListingId, item.id);
        }
      }
    }

    const maps = await this.providers.getReferenceMaps();
    const [resaleListings, rentalListings] = await Promise.all([
      this.providers.listPublicResaleListings(maps),
      this.providers.listPublicRentalListings(maps),
    ]);

    const allowedLocationIds = query.location
      ? buildAllowedLocationSet(query.location, maps.locs)
      : null;

    interface InternalCandidate {
      dto: PortfolioInventorySearchCandidateDto;
      locationIds: string[];
      propertyTypes: string[];
      bedroomValues: number[];
      searchableText: string;
      matchScore: number;
    }

    const allCandidates: InternalCandidate[] = [];

    // 1. Projects
    for (const proj of maps.projectsList) {
      if (!isPublishedEligibleProject(proj, maps.devMap)) continue;
      const dev = proj.developerId ? maps.devMap.get(proj.developerId) : null;
      const rawConfigs = maps.configsByProject.get(proj.id) || [];
      const configs: CuratedConfigurationOptionDto[] = rawConfigs.map((c: any) => ({
        id: c.id,
        name: c.name,
        bedroomCount: c.bedroomCount ?? null,
        typology: c.typology ?? null,
        carpetArea: c.carpetArea ?? null,
        builtUpArea: c.builtUpArea ?? null,
        superBuiltUpArea: c.superBuiltUpArea ?? null,
        price: isPositivePrice(c.price) && !c.priceOnRequest && !proj.priceOnRequest ? c.price : null,
        priceBasis: c.priceBasis ?? null,
        priceOnRequest: Boolean(proj.priceOnRequest || c.priceOnRequest || !isPositivePrice(c.price)),
        effectivePricePerSqft:
          !proj.priceOnRequest && !c.priceOnRequest && isPositivePrice(c.effectivePricePerSqft)
            ? c.effectivePricePerSqft
            : null,
        availability: c.availability ?? null,
      }));

      const pricing = deriveProjectPricingSummary(proj, rawConfigs);
      const isPor = Boolean(pricing.priceOnRequest || !isPositivePrice(pricing.startingPrice));
      const minP = !isPor && isPositivePrice(pricing.startingPrice) ? pricing.startingPrice : null;
      const maxP =
        !isPor && isPositivePrice(pricing.maximumPrice) && pricing.maximumPrice! > (minP ?? 0)
          ? pricing.maximumPrice!
          : null;

      let priceLabel = 'Price on Request';
      if (!isPor && minP) {
        priceLabel = maxP
          ? `${formatInrCompact(minP)} – ${formatInrCompact(maxP)}`
          : `From ${formatInrCompact(minP)}`;
      }

      const rawProjectMedia = maps.mediaByProject.get(proj.id) || [];
      const brochureAvailable = Boolean(
        rawProjectMedia.some(
          (m: any) => (m.category || '').toUpperCase() === 'BROCHURE' && m.url && String(m.url).trim().length > 0
        ) || (proj.hasBrochure && proj.brochureUrl)
      );
      const { availableMedia } = buildCuratedMediaList(rawProjectMedia, undefined, {
        preserveGalleryOrder: true,
      });
      const rera = maps.reraByProject.get(proj.id) || null;
      const reraVerified = Boolean(rera?.status === 'VERIFIED' || proj.reraStatus === 'VERIFIED');

      const { localityName, cityName, locationIds } = resolveCityAndLocality(proj.locationId, maps.locMap);
      const bedroomValues = Array.from(
        new Set<number>(
          configs
            .map((c) => c.bedroomCount)
            .filter((b): b is number => typeof b === 'number' && Number.isFinite(b) && b > 0)
        )
      ).sort((a, b) => a - b);

      const bhkSummary =
        bedroomValues.length > 0
          ? `${bedroomValues.map((b) => formatBhkNumber(b) || String(b)).join(', ')} BHK`
          : null;
      const propertyTypes = Array.from(
        new Set([proj.propertyType, ...configs.map((c) => c.typology).filter(Boolean) as string[]])
      );
      const existingItemId = existingProjectMap.get(proj.id) ?? null;

      const briefMatch = evaluateBriefMatch(
        {
          itemType: 'PROJECT',
          propertyTypes,
          bedroomValues,
          sourcePriceOnRequest: isPor,
          sourcePriceAmount: minP,
          sourcePriceMaxAmount: maxP,
          localityName,
          cityName,
        },
        client
      );

      const dto: PortfolioInventorySearchCandidateDto = {
        itemType: 'PROJECT',
        sourceId: proj.id,
        slug: proj.slug,
        title: proj.name,
        subtitle: dev?.name ? `By ${dev.name}` : proj.shortDescription ?? null,
        propertyType: proj.propertyType,
        projectStatus: proj.status ?? null,
        furnishing: null,
        developerName: dev?.name ?? null,
        localityName,
        cityName,
        bedroomCount: bedroomValues[0] ?? null,
        bhkSummary,
        areaSummary: proj.projectArea ?? null,
        sourcePriceOnRequest: isPor,
        sourcePriceAmount: minP,
        sourcePriceMaxAmount: maxP,
        displayedPriceLabel: priceLabel,
        maintenanceAmount: null,
        securityDepositAmount: null,
        reraVerified,
        brochureAvailable,
        primaryPhotoUrl: availableMedia[0]?.url ?? null,
        eligiblePhotoCount: availableMedia.length,
        configurations: configs,
        canonicalPublicUrl: `/projects/${proj.slug}`,
        alreadyInPortfolio: Boolean(existingItemId),
        existingPortfolioItemId: existingItemId,
        briefMatch,
      };

      const searchableText = [
        proj.name,
        proj.slug,
        dev?.name,
        localityName,
        cityName,
        proj.propertyType,
        bhkSummary,
        ...configs.map((c) => c.name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      allCandidates.push({
        dto,
        locationIds,
        propertyTypes,
        bedroomValues,
        searchableText,
        matchScore: briefMatch.reasons.length,
      });
    }

    // 2. Resale Listings (PUBLISHED only, no VERIFIED gate)
    for (const listing of resaleListings) {
      if (isKnownTestResaleListing(listing as any)) continue;
      if (listing.project?.slug && /^neon-proj-\d+$/i.test(listing.project.slug)) continue;
      if (listing.project?.developerSlug && isKnownTestDeveloperSlug(listing.project.developerSlug)) continue;

      const isPor = !isPositivePrice(listing.askingPrice);
      const amount = isPor ? null : listing.askingPrice;
      const priceLabel = isPor ? 'Price on Request' : formatInrCompact(listing.askingPrice);

      const { availableMedia } = buildCuratedMediaList(listing.media || []);
      const loc = listing.location ?? listing.project?.location ?? null;
      const locInfo = resolveCityAndLocality(loc?.id, maps.locMap, listing.customLocalityDisplay);
      const localityName = listing.customLocalityDisplay ?? loc?.name ?? locInfo.localityName;
      const cityName =
        loc?.path?.find((p) => p.type === 'CITY')?.name ??
        loc?.path?.[0]?.name ??
        locInfo.cityName;

      const bedroomValues =
        typeof listing.bedroomCount === 'number' && listing.bedroomCount > 0
          ? [listing.bedroomCount]
          : [];
      const bhkSummary = listing.bedroomCount
        ? `${formatBhkNumber(listing.bedroomCount) || listing.bedroomCount} BHK`
        : listing.configuration ?? null;

      const title =
        listing.headline?.trim() ||
        `${listing.configuration || bhkSummary || listing.propertyType} in ${listing.project?.name || listing.customProjectDisplay || localityName || 'Pune'}`;

      const propertyTypes = Array.from(
        new Set([listing.propertyType, listing.typology].filter(Boolean) as string[])
      );
      const existingItemId = existingResaleMap.get(listing.id) ?? null;

      const briefMatch = evaluateBriefMatch(
        {
          itemType: 'RESALE_LISTING',
          propertyTypes,
          bedroomValues,
          sourcePriceOnRequest: isPor,
          sourcePriceAmount: amount,
          sourcePriceMaxAmount: null,
          localityName,
          cityName,
        },
        client
      );

      const dto: PortfolioInventorySearchCandidateDto = {
        itemType: 'RESALE_LISTING',
        sourceId: listing.id,
        slug: listing.slug ?? null,
        title,
        subtitle: listing.project?.name ?? listing.customProjectDisplay ?? null,
        propertyType: listing.propertyType,
        projectStatus: listing.project?.status ?? null,
        furnishing: listing.furnishing ?? null,
        developerName: listing.project?.developerName ?? null,
        localityName,
        cityName,
        bedroomCount: listing.bedroomCount ?? null,
        bhkSummary,
        areaSummary: listing.carpetArea
          ? `${listing.carpetArea.toLocaleString('en-IN')} sq.ft. Carpet`
          : listing.superBuiltUpArea
          ? `${listing.superBuiltUpArea.toLocaleString('en-IN')} sq.ft. SBUA`
          : listing.plotArea
          ? `${listing.plotArea.toLocaleString('en-IN')} sq.ft. Plot`
          : null,
        sourcePriceOnRequest: isPor,
        sourcePriceAmount: amount,
        sourcePriceMaxAmount: null,
        displayedPriceLabel: priceLabel,
        maintenanceAmount: null,
        securityDepositAmount: null,
        reraVerified: Boolean(listing.project?.reraVerified),
        brochureAvailable: false,
        primaryPhotoUrl: availableMedia[0]?.url ?? null,
        eligiblePhotoCount: availableMedia.length,
        configurations: [],
        canonicalPublicUrl: `/buy/${listing.slug || listing.id}`,
        alreadyInPortfolio: Boolean(existingItemId),
        existingPortfolioItemId: existingItemId,
        briefMatch,
      };

      const searchableText = [
        title,
        listing.slug,
        listing.project?.name,
        listing.customProjectDisplay,
        listing.project?.developerName,
        localityName,
        cityName,
        listing.propertyType,
        listing.typology,
        bhkSummary,
        listing.furnishing,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      allCandidates.push({
        dto,
        locationIds: loc?.id ? [loc.id, ...locInfo.locationIds] : locInfo.locationIds,
        propertyTypes,
        bedroomValues,
        searchableText,
        matchScore: briefMatch.reasons.length,
      });
    }

    // 3. Rental Listings (PUBLISHED only, no VERIFIED gate)
    for (const listing of rentalListings) {
      if (isKnownTestRentalListing(listing as any)) continue;
      if (listing.project?.slug && /^neon-proj-\d+$/i.test(listing.project.slug)) continue;
      if (listing.project?.developerSlug && isKnownTestDeveloperSlug(listing.project.developerSlug)) continue;

      const isPor = !isPositivePrice(listing.monthlyRent);
      const amount = isPor ? null : listing.monthlyRent;
      const priceLabel = isPor ? 'Price on Request' : `${formatInrCompact(listing.monthlyRent)} / mo`;

      const { availableMedia } = buildCuratedMediaList(
        (listing.media || []).map((m) => ({
          id: m.id,
          url: m.url,
          category: m.category,
          mediaType: (m as { mediaType?: string }).mediaType || 'IMAGE',
          altText: m.altText,
          caption: m.caption,
          sortOrder: m.sortOrder,
          isFeatured: m.isFeatured,
        }))
      );

      const loc = listing.location ?? listing.project?.location ?? null;
      const locInfo = resolveCityAndLocality(loc?.id, maps.locMap, listing.customLocalityDisplay);
      const localityName = listing.customLocalityDisplay ?? loc?.name ?? locInfo.localityName;
      const cityName =
        loc?.path?.find((p) => p.type === 'CITY')?.name ??
        loc?.path?.[0]?.name ??
        locInfo.cityName;

      const bedroomValues =
        typeof listing.bedroomCount === 'number' && listing.bedroomCount > 0
          ? [listing.bedroomCount]
          : [];
      const bhkSummary = listing.bedroomCount
        ? `${formatBhkNumber(listing.bedroomCount) || listing.bedroomCount} BHK`
        : listing.configuration ?? null;

      const title =
        listing.headline?.trim() ||
        `${listing.configuration || bhkSummary || listing.propertyType} for Rent in ${listing.project?.name || listing.customProjectDisplay || localityName || 'Pune'}`;

      const propertyTypes = Array.from(
        new Set([listing.propertyType, listing.typology].filter(Boolean) as string[])
      );
      const existingItemId = existingRentalMap.get(listing.id) ?? null;

      const briefMatch = evaluateBriefMatch(
        {
          itemType: 'RENTAL_LISTING',
          propertyTypes,
          bedroomValues,
          sourcePriceOnRequest: isPor,
          sourcePriceAmount: amount,
          sourcePriceMaxAmount: null,
          localityName,
          cityName,
        },
        client
      );

      const dto: PortfolioInventorySearchCandidateDto = {
        itemType: 'RENTAL_LISTING',
        sourceId: listing.id,
        slug: listing.slug ?? null,
        title,
        subtitle: listing.project?.name ?? listing.customProjectDisplay ?? null,
        propertyType: listing.propertyType,
        projectStatus: listing.project?.status ?? null,
        furnishing: listing.furnishing ?? null,
        developerName: listing.project?.developerName ?? null,
        localityName,
        cityName,
        bedroomCount: listing.bedroomCount ?? null,
        bhkSummary,
        areaSummary: listing.carpetArea
          ? `${listing.carpetArea.toLocaleString('en-IN')} sq.ft. Carpet`
          : listing.superBuiltUpArea
          ? `${listing.superBuiltUpArea.toLocaleString('en-IN')} sq.ft. SBUA`
          : listing.plotArea
          ? `${listing.plotArea.toLocaleString('en-IN')} sq.ft. Plot`
          : null,
        sourcePriceOnRequest: isPor,
        sourcePriceAmount: amount,
        sourcePriceMaxAmount: null,
        displayedPriceLabel: priceLabel,
        maintenanceAmount: listing.maintenance ?? null,
        securityDepositAmount: listing.securityDeposit ?? null,
        reraVerified: Boolean(listing.project?.reraVerified),
        brochureAvailable: false,
        primaryPhotoUrl: availableMedia[0]?.url ?? null,
        eligiblePhotoCount: availableMedia.length,
        configurations: [],
        canonicalPublicUrl: `/rent/${listing.slug || listing.id}`,
        alreadyInPortfolio: Boolean(existingItemId),
        existingPortfolioItemId: existingItemId,
        briefMatch,
      };

      const searchableText = [
        title,
        listing.slug,
        listing.project?.name,
        listing.customProjectDisplay,
        listing.project?.developerName,
        localityName,
        cityName,
        listing.propertyType,
        listing.typology,
        bhkSummary,
        listing.furnishing,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      allCandidates.push({
        dto,
        locationIds: loc?.id ? [loc.id, ...locInfo.locationIds] : locInfo.locationIds,
        propertyTypes,
        bedroomValues,
        searchableText,
        matchScore: briefMatch.reasons.length,
      });
    }

    // Collect distinct locality options before narrowing filters so dropdown stays rich
    const locationOptionsMap = new Map<string, { slug: string; name: string }>();
    const ALLOWED_LOC_OPTION_TYPES = new Set([
      'AREA',
      'NEIGHBOURHOOD',
      'DISCOVERY_REGION',
      'CITY',
      'LOCALITY',
      'MICRO_MARKET',
    ]);
    for (const loc of maps.locs) {
      if (loc && loc.slug && loc.name && ALLOWED_LOC_OPTION_TYPES.has(String(loc.type || '').toUpperCase())) {
        locationOptionsMap.set(loc.slug, { slug: loc.slug, name: loc.name });
      }
    }
    const availableLocations = Array.from(locationOptionsMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const qTokens = query.q
      ? query.q
          .toLowerCase()
          .trim()
          .split(/\s+/)
          .filter(Boolean)
      : [];

    const filteredBeforeCategory = allCandidates.filter((c) => {
      if (qTokens.length > 0 && !qTokens.every((tok) => c.searchableText.includes(tok))) {
        return false;
      }

      if (allowedLocationIds) {
        const hasLocId = c.locationIds.some((id) => allowedLocationIds.has(id));
        const textLoc = [c.dto.localityName, c.dto.cityName].filter(Boolean).join(' ').toLowerCase();
        const nameMatch = query.location ? textLoc.includes(query.location.trim().toLowerCase()) : false;
        if (!hasLocId && !nameMatch) return false;
      }

      if (query.propertyType && !hasMatchingPropertyType(query.propertyType, c.propertyTypes)) {
        return false;
      }

      if (query.bhk !== undefined) {
        const bhkMatch = c.bedroomValues.some(
          (b) => Math.abs(b - query.bhk!) < 0.01 || (query.bhk! >= 5 && b >= 5)
        );
        if (!bhkMatch) return false;
      }

      if (query.priceMode === 'SALE' && c.dto.itemType === 'RENTAL_LISTING') {
        return false;
      }
      if (query.priceMode === 'RENT' && c.dto.itemType !== 'RENTAL_LISTING') {
        return false;
      }

      if (query.minPrice !== undefined || query.maxPrice !== undefined) {
        if (c.dto.sourcePriceOnRequest || !c.dto.sourcePriceAmount) return false;
        const pLow = c.dto.sourcePriceAmount;
        const pHigh = c.dto.sourcePriceMaxAmount ?? c.dto.sourcePriceAmount;
        if (query.minPrice !== undefined && pHigh < query.minPrice) return false;
        if (query.maxPrice !== undefined && pLow > query.maxPrice) return false;
      }

      if (query.projectStatus) {
        const want = query.projectStatus.trim().toUpperCase();
        if (!c.dto.projectStatus || c.dto.projectStatus.toUpperCase() !== want) return false;
      }

      if (query.furnishing) {
        const want = query.furnishing.trim().toUpperCase();
        if (!c.dto.furnishing || c.dto.furnishing.toUpperCase() !== want) return false;
      }

      if (query.brochureOnly && !c.dto.brochureAvailable) {
        return false;
      }

      return true;
    });

    const projectCount = filteredBeforeCategory.filter((c) => c.dto.itemType === 'PROJECT').length;
    const resaleCount = filteredBeforeCategory.filter((c) => c.dto.itemType === 'RESALE_LISTING').length;
    const rentalCount = filteredBeforeCategory.filter((c) => c.dto.itemType === 'RENTAL_LISTING').length;

    const categoryFiltered =
      query.category === 'ALL'
        ? filteredBeforeCategory
        : filteredBeforeCategory.filter((c) => c.dto.itemType === query.category);

    // Deterministic ordering: brief matches first, then RERA/featured photo richness, then title
    categoryFiltered.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (a.dto.alreadyInPortfolio !== b.dto.alreadyInPortfolio) {
        return a.dto.alreadyInPortfolio ? 1 : -1;
      }
      if (a.dto.reraVerified !== b.dto.reraVerified) {
        return a.dto.reraVerified ? -1 : 1;
      }
      return a.dto.title.localeCompare(b.dto.title);
    });

    const total = categoryFiltered.length;
    const start = (query.page - 1) * query.limit;
    const paged = categoryFiltered.slice(start, start + query.limit).map((c) => {
      assertZeroPrivatePiiInObject(c.dto, `inventorySearch.${c.dto.sourceId}`);
      return c.dto;
    });

    return {
      items: paged,
      total,
      page: query.page,
      limit: query.limit,
      countsByCategory: {
        all: filteredBeforeCategory.length,
        project: projectCount,
        resale: resaleCount,
        rental: rentalCount,
      },
      availableLocations,
    };
  }
}

export const portfolioInventorySearchService = new PortfolioInventorySearchService();
