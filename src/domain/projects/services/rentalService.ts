import {
  RentalListing,
  RentalLifecycleStatus,
  RentalVerificationStatus,
  ListingPartyType,
  FurnishingStatus,
  FacingDirection,
  FloorCategory,
  PossessionStatus,
  PropertyType,
  ConfigurationTypology,
} from '../entities/rentalEntities';
import {
  resolveAndValidateListingClassification,
  resolveProjectConfigurationId,
} from '../listingClassification';
import { resolveConfigurationTypology } from '../typology';
import {
  PublicRentalListingDto,
  AdminRentalListingDto,
} from '../dto/rentalDto';
import {
  RentalListingRepository,
  RentalListingFilter,
  ProjectRentalInventoryFacets,
  rentalListingRepository as defaultRentalRepo,
} from '../repositories/rentalRepository';
import { projectIntelligenceService } from './projectIntelligenceService';
import { locationRepository } from '../../../infrastructure/repositories/locationProvider';
import { isValidCoordinate } from '../viewModels/projectLocationViewModel';
import {
  RentalListingDetailViewModel,
  toRentalListingDetailViewModel,
} from '../viewModels/listingDetailViewModel';
import {
  getEligibleAmenities,
  getEligibleRentalListings,
} from '../viewModels/projectSectionEligibility';
import type { PublicProjectAmenityDto } from '../dto/projectDto';
import { generateNewListingSlug } from './listingSlugGenerator';
import { isPostgresConfigured } from '@/src/db/client';
import { parseListingDate } from './listingDateNormalizer';
import { normalizeMediaPublicUrl } from '@/src/lib/mediaUtils';
import {
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
} from '../../../infrastructure/repositories/projectProvider';
import { furnishingService } from '../../furnishings/services/furnishingService';
import type { PublicListingFurnishingDto } from '../../furnishings/dto';
import { developerRepository } from '../../../infrastructure/repositories/developerProvider';
import { isKnownTestDeveloperSlug } from '../../developers/services/developerService';
import { auditService } from '../../audit/auditService';
import {
  type AuditedStaffActor,
  type SuperAdminExceptionInput,
  MIN_EXCEPTION_REASON_LENGTH,
  computeLegacyListingWarnings,
  isValidUuid,
  normalizeFacingDirection,
  normalizeFloorCategory,
  normalizeFurnishingStatus,
  normalizePossessionStatus,
  resolveStandaloneLocationCase,
  validateCanonicalAreas,
} from '../../properties/canonicalContract';
import { validateListingStructuralSpecs } from '../../properties/structuralSpecsValidation';
import type { StaffRole } from '../../auth/roles';
import { canViewListingPrivateContacts } from '../adminListingPrivacy';
import {
  buildAdminRentalListItemDto,
  matchesAdminListingSearch,
  type AdminListingProjectSummaryDto,
  type PaginatedAdminListingListResult,
  type ParsedAdminListingListQuery,
} from '../adminListingListContract';
import { executeAtomicListingLifecycleTransition } from '../../propertySubmission/lifecycleSync';

export const KNOWN_TEST_RENTAL_LISTING_IDS = new Set([
  'rental-neon-1792051107380',
  'rental-neon-1792051200906',
  'rental-neon-1792052286984',
  'rent_1792051107381_y74t9',
  'rent_1792051200906_pss7b',
  'rent_1792052286984_nn92m',
]);

export function isKnownTestRentalListing(
  itemOrIdentifier?: { id?: string | null; slug?: string | null } | string | null
): boolean {
  if (!itemOrIdentifier) return false;
  if (typeof itemOrIdentifier === 'string') {
    const val = itemOrIdentifier.trim();
    return KNOWN_TEST_RENTAL_LISTING_IDS.has(val) || /^rental-neon-\d+$/i.test(val);
  }
  const id = typeof itemOrIdentifier.id === 'string' ? itemOrIdentifier.id.trim() : '';
  const slug = typeof itemOrIdentifier.slug === 'string' ? itemOrIdentifier.slug.trim() : '';
  return (
    KNOWN_TEST_RENTAL_LISTING_IDS.has(id) ||
    KNOWN_TEST_RENTAL_LISTING_IDS.has(slug) ||
    /^rental-neon-\d+$/i.test(id) ||
    /^rental-neon-\d+$/i.test(slug)
  );
}

export function isVerifiedPublicRentalListing(listing?: {
  id?: string | null;
  slug?: string | null;
  lifecycleStatus?: string | null;
  verificationStatus?: string | null;
  isVerified?: boolean | null;
} | null): boolean {
  if (!listing) return false;
  if (isKnownTestRentalListing(listing)) return false;
  if (listing.lifecycleStatus && listing.lifecycleStatus !== 'PUBLISHED') return false;
  return listing.verificationStatus === 'VERIFIED' || listing.isVerified === true;
}

export function isPublishedUnverifiedPublicRentalListing(listing?: {
  id?: string | null;
  slug?: string | null;
  lifecycleStatus?: string | null;
  verificationStatus?: string | null;
  isVerified?: boolean | null;
} | null): boolean {
  if (!listing) return false;
  if (isKnownTestRentalListing(listing)) return false;
  if (listing.lifecycleStatus && listing.lifecycleStatus !== 'PUBLISHED') return false;
  return listing.verificationStatus !== 'VERIFIED' && listing.isVerified !== true;
}

export interface PaginatedProjectRentalResult {
  items: PublicRentalListingDto[];
  facets: ProjectRentalInventoryFacets;
  page: number;
  pageSize: number;
  totalPages: number;
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class InvalidLifecycleTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidLifecycleTransitionError';
  }
}

const VALID_LIFECYCLE_TRANSITIONS: Record<RentalLifecycleStatus, RentalLifecycleStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'DRAFT'],
  UNDER_REVIEW: ['APPROVED', 'DRAFT', 'SUBMITTED'],
  APPROVED: ['PUBLISHED', 'DRAFT'],
  PUBLISHED: ['PAUSED', 'SOLD_RENTED', 'ARCHIVED'],
  PAUSED: ['PUBLISHED', 'SOLD_RENTED', 'ARCHIVED'],
  SOLD_RENTED: ['ARCHIVED'],
  ARCHIVED: ['DRAFT'],
};

const PROTECTED_LISTING_FIELDS = new Set([
  'id',
  'slug',
  'lifecycleStatus',
  'verificationStatus',
  'verifiedAt',
  'verifiedBy',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_RENTAL_MUTATION_FIELDS = new Set([
  'projectId',
  'projectConfigurationId',
  'locationId',
  'latitude',
  'longitude',
  'geometry',
  'propertyType',
  'typology',
  'configuration',
  'bedroomCount',
  'carpetArea',
  'builtUpArea',
  'superBuiltUpArea',
  'plotArea',
  'monthlyRent',
  'maintenance',
  'securityDeposit',
  'furnishing',
  'facing',
  'floorCategory',
  'possession',
  'availabilityDate',
  'leaseDuration',
  'noticePeriod',
  'description',
  'customLocalityDisplay',
  'customProjectDisplay',
  'bathroomCount',
  'balconyCount',
  'coveredParking',
  'openParking',
  'propertyAgeYears',
  'totalFloors',
  'isCornerPlot',
  'headline',
  'listingPartyType',
  'listingPartyDisplayName',
  'ownerName',
  'ownerPhone',
  'ownerEmail',
  'brokerName',
  'brokerPhone',
  'brokerEmail',
  'privatePhone',
  'privateEmail',
  'internalNotes',
  'source',
  'crmId',
]);

const ALLOWED_PROPERTY_TYPES = new Set([
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'PLOT',
  'DUPLEX',
  'PENTHOUSE',
]);
const ALLOWED_LISTING_PARTY_TYPES = new Set(['OWNER', 'LISTING_PARTNER']);
const ALLOWED_FURNISHING_STATUSES = new Set(['UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED']);
const ALLOWED_FACING_DIRECTIONS = new Set([
  'NORTH',
  'SOUTH',
  'EAST',
  'WEST',
  'NORTH_EAST',
  'NORTH_WEST',
  'SOUTH_EAST',
  'SOUTH_WEST',
  'UNKNOWN',
]);
const ALLOWED_FLOOR_CATEGORIES = new Set([
  'GROUND_FLOOR',
  'LOWER_FLOOR',
  'MID_FLOOR',
  'HIGHER_FLOOR',
  'HIGH_FLOOR',
]);
const ALLOWED_POSSESSION_STATUSES = new Set([
  'READY',
  'UNDER_CONSTRUCTION',
  'OCCUPIED',
  'AVAILABLE_FROM_DATE',
]);
const ALLOWED_VERIFICATION_STATUSES = new Set(['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED']);

function assertValidMutationKeys(data: unknown, allowedKeys: Set<string>): asserts data is Record<string, any> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ValidationError('Invalid listing payload.');
  }
  for (const key of Object.keys(data)) {
    if (PROTECTED_LISTING_FIELDS.has(key)) {
      throw new ValidationError(`System-managed field '${key}' cannot be modified directly.`);
    }
    if (!allowedKeys.has(key)) {
      throw new ValidationError(`Unexpected field '${key}' in rental listing payload.`);
    }
  }
}

function assertPositiveFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ValidationError(`${label} must be a positive number.`);
  }
  return value;
}

function assertNonNegativeFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${label} cannot be negative.`);
  }
  return value;
}

function assertValidSuperAdminException(
  actor: AuditedStaffActor | undefined,
  exception: SuperAdminExceptionInput | undefined,
  code: string,
  description: string
): string {
  if (actor?.role !== 'SUPER_ADMIN') {
    throw new ValidationError(`${code}: ${description} Only SUPER_ADMIN may authorize an exception.`);
  }
  if (!exception || exception.authorized !== true) {
    throw new ValidationError(`${code}: ${description}`);
  }
  const reason = typeof exception.reason === 'string' ? exception.reason.trim() : '';
  if (reason.length < MIN_EXCEPTION_REASON_LENGTH) {
    throw new ValidationError(
      `${code}: SUPER_ADMIN exception requires a non-empty audit reason of at least ${MIN_EXCEPTION_REASON_LENGTH} characters.`
    );
  }
  return reason;
}

async function recordRentalExceptionAudit(
  actor: AuditedStaffActor,
  resourceId: string,
  exceptionType: 'CUSTOM_LOCALITY_EXCEPTION' | 'LEGACY_CARPET_AREA_REACTIVATION_EXCEPTION',
  reason: string,
  metadata: Record<string, unknown>,
  onAuditEvent?: (event: Record<string, unknown>) => void | Promise<void>
): Promise<void> {
  const payload = {
    action: 'OVERRIDE' as const,
    resourceType: 'RENTAL_LISTING' as const,
    resourceId,
    success: true,
    metadata: {
      exceptionType,
      reason,
      ...metadata,
    },
  };
  if (onAuditEvent) {
    await onAuditEvent({ actor, ...payload });
  }
  if (isPostgresConfigured()) {
    await auditService.record(null, { id: actor.id, role: actor.role }, payload);
  }
}

export class RentalService {
  constructor(
    private repo: RentalListingRepository = defaultRentalRepo,
    private projService: any = projectIntelligenceService
  ) {}

  private isProjectPublished(proj: any): boolean {
    if (!proj) return false;
    const isPub = proj.lifecycleStatus ? proj.lifecycleStatus === 'PUBLISHED' : proj.isPublished === true;
    return isPub && proj.isPublished !== false;
  }

  async getPublicListingBySlugOrId(identifier: string): Promise<PublicRentalListingDto | null> {
    if (!identifier || typeof identifier !== 'string') return null;
    const trimmed = identifier.trim();
    if (!trimmed || isKnownTestRentalListing(trimmed)) return null;
    const listing = await this.repo.findBySlugOrId(trimmed);
    if (!listing || listing.lifecycleStatus !== 'PUBLISHED' || isKnownTestRentalListing(listing)) return null;

    let preloadedProjectDto = null;
    if (listing.projectId) {
      if (this.projService !== projectIntelligenceService) {
        const parentProj = await this.projService.getProjectById(listing.projectId, false);
        if (!parentProj || parentProj.lifecycleStatus !== 'PUBLISHED') return null;
      } else {
        preloadedProjectDto = await this.resolveProjectDto(listing.projectId, false);
        if (!preloadedProjectDto) return null;
      }
    }

    return await this.buildPublicDto(listing, preloadedProjectDto);
  }

  async getPublicListingDetailBySlugOrId(identifier: string): Promise<RentalListingDetailViewModel | null> {
    const publicDto = await this.getPublicListingBySlugOrId(identifier);
    if (!publicDto) return null;
    return toRentalListingDetailViewModel(publicDto);
  }

  async getPublicListingBySlug(slug: string): Promise<PublicRentalListingDto | null> {
    if (!slug || isKnownTestRentalListing(slug)) return null;
    const listing = await this.repo.findBySlug(slug);
    if (!listing || listing.lifecycleStatus !== 'PUBLISHED' || isKnownTestRentalListing(listing)) return null;

    let preloadedProjectDto = null;
    if (listing.projectId) {
      if (this.projService !== projectIntelligenceService) {
        const parentProj = await this.projService.getProjectById(listing.projectId, false);
        if (!parentProj || parentProj.lifecycleStatus !== 'PUBLISHED') return null;
      } else {
        preloadedProjectDto = await this.resolveProjectDto(listing.projectId, false);
        if (!preloadedProjectDto) return null;
      }
    }

    return await this.buildPublicDto(listing, preloadedProjectDto);
  }

  async getPublicListingDetailBySlug(slug: string): Promise<RentalListingDetailViewModel | null> {
    const publicDto = await this.getPublicListingBySlug(slug);
    if (!publicDto) return null;
    return toRentalListingDetailViewModel(publicDto);
  }

  async getPublicListingById(id: string): Promise<PublicRentalListingDto | null> {
    if (!id || isKnownTestRentalListing(id)) return null;
    const listing = await this.repo.findById(id);
    if (!listing || listing.lifecycleStatus !== 'PUBLISHED' || isKnownTestRentalListing(listing)) return null;

    let preloadedProjectDto = null;
    if (listing.projectId) {
      if (this.projService !== projectIntelligenceService) {
        const parentProj = await this.projService.getProjectById(listing.projectId, false);
        if (!parentProj || parentProj.lifecycleStatus !== 'PUBLISHED') return null;
      } else {
        preloadedProjectDto = await this.resolveProjectDto(listing.projectId, false);
        if (!preloadedProjectDto) return null;
      }
    }

    return await this.buildPublicDto(listing, preloadedProjectDto);
  }

  private async resolveProjectDto(projectId: string, includeUnpublished = true) {
    if (this.projService !== projectIntelligenceService) {
      const proj = await this.projService.getProjectById(projectId, true);
      if (!proj) return null;
      let location = proj.location || null;
      if (!location && proj.locationId) {
        location = await locationRepository.findById(proj.locationId);
      }

      const configs: any[] = Array.isArray(proj.configurations) ? proj.configurations : [];
      const bhks = Array.from(
        new Set(
          configs
            .map(c => c.bedroomCount)
            .filter((b): b is number => typeof b === 'number' && b > 0)
        )
      ).sort((a, b) => a - b);
      const bhkSummary = bhks.length > 0 ? `${bhks.join(' & ')} BHK` : null;

      const mediaList: any[] = Array.isArray(proj.media) ? proj.media : [];
      const featuredMedia =
        mediaList.find(m => m.isFeatured && (m.mediaType || 'IMAGE') === 'IMAGE') ||
        mediaList.find(m => (m.mediaType || 'IMAGE') === 'IMAGE') ||
        null;

      const rawProjAmenities: PublicProjectAmenityDto[] = Array.isArray(proj.amenities)
        ? proj.amenities
            .filter((a: any) => a && a.id && a.name)
            .map((a: any, idx: number) => ({
              id: String(a.id),
              name: String(a.name),
              slug: String(a.slug || ''),
              category: String(a.category || 'GENERAL'),
              icon: a.icon ?? null,
              isFeatured: Boolean(a.isFeatured),
              sortOrder: typeof a.sortOrder === 'number' ? a.sortOrder : idx,
            }))
        : [];
      const projectAmenities = getEligibleAmenities(rawProjAmenities);

      return {
        id: proj.id,
        name: proj.name,
        slug: proj.slug,
        location: location
          ? { id: location.id, name: location.name, slug: location.slug, type: location.type }
          : null,
        developerName: proj.developer?.name ?? null,
        developerSlug: proj.developer?.slug ?? null,
        status: proj.status ?? null,
        shortDescription: proj.shortDescription ?? null,
        reraVerified: Boolean(proj.reraVerified || proj.rera?.status === 'VERIFIED'),
        featuredImageUrl: normalizeMediaPublicUrl(featuredMedia?.url ?? proj.featuredImageUrl ?? null),
        bhkSummary,
        startingPrice: proj.pricing?.startingPrice ?? proj.startingPrice ?? null,
        amenities: projectAmenities,
      };
    }

    const proj = await projectRepository.findById(projectId);
    if (!proj) return null;
    if (!includeUnpublished && !this.isProjectPublished(proj)) return null;

    const [location, dev, mediaList, configs, rera, rawProjectAmenities] = await Promise.all([
      proj.locationId ? locationRepository.findById(proj.locationId) : Promise.resolve(null),
      proj.developerId ? developerRepository.findById(proj.developerId) : Promise.resolve(null),
      projectMediaRepository.findByProjectId(projectId),
      projectConfigurationRepository.findByProjectId(projectId),
      projectReraRepository.findByProjectId(projectId),
      amenityRepository.findByProjectId(projectId),
    ]);

    if (!includeUnpublished && dev && (dev.status !== 'PUBLISHED' || isKnownTestDeveloperSlug(dev.slug))) {
      return null;
    }

    const bhks = Array.from(
      new Set(
        configs
          .map(c => c.bedroomCount)
          .filter((b): b is number => typeof b === 'number' && b > 0)
      )
    ).sort((a, b) => a - b);
    const bhkSummary = bhks.length > 0 ? `${bhks.join(' & ')} BHK` : null;

    const imageMedia = mediaList.filter(
      m =>
        m &&
        typeof m.url === 'string' &&
        m.url.trim().length > 0 &&
        (m.mediaType || 'IMAGE').toUpperCase() !== 'VIDEO' &&
        (m.category || '').toUpperCase() !== 'WALKTHROUGH'
    );
    const featuredMedia = imageMedia.find(m => m.isFeatured) || imageMedia[0] || null;
    const validPrices = configs.map(c => c.price).filter((p): p is number => typeof p === 'number' && p > 0);
    const startingPrice =
      validPrices.length > 0
        ? Math.min(...validPrices)
        : typeof proj.startingPrice === 'number' && proj.startingPrice > 0
          ? proj.startingPrice
          : null;

    const projectAmenities = getEligibleAmenities(
      (Array.isArray(rawProjectAmenities) ? rawProjectAmenities : []).map((entry) => ({
        id: entry.amenity.id,
        name: entry.amenity.name,
        slug: entry.amenity.slug,
        category: entry.amenity.category,
        icon: entry.amenity.icon ?? null,
        isFeatured: Boolean(entry.isFeatured),
        sortOrder: entry.sortOrder ?? 0,
      }))
    );

    return {
      id: proj.id,
      name: proj.name,
      slug: proj.slug,
      location: location
        ? { id: location.id, name: location.name, slug: location.slug, type: location.type }
        : null,
      developerName: dev?.name ?? null,
      developerSlug: dev?.slug ?? null,
      status: proj.status ?? null,
      shortDescription: proj.shortDescription ?? null,
      reraVerified: Boolean(rera?.status === 'VERIFIED' || proj.reraStatus === 'VERIFIED'),
      featuredImageUrl: normalizeMediaPublicUrl(featuredMedia?.url ?? null),
      bhkSummary,
      startingPrice,
      amenities: projectAmenities,
    };
  }

  private async buildPublicDto(
    listing: RentalListing,
    preloadedProjectDto?: {
      id: string;
      name: string;
      slug: string;
      location: { id: string; name: string; slug: string; type: any } | null;
      developerName?: string | null;
      developerSlug?: string | null;
      status?: string | null;
      shortDescription?: string | null;
      reraVerified?: boolean;
      featuredImageUrl?: string | null;
      bhkSummary?: string | null;
      startingPrice?: number | null;
      amenities?: PublicProjectAmenityDto[];
    } | null,
    preloadedOptions?: {
      locationDto?: { id: string; name: string; slug: string; type: any } | null;
      mediaList?: any[];
      amenitiesList?: any[];
      skipAmenities?: boolean;
      furnishingsList?: PublicListingFurnishingDto[];
      skipFurnishings?: boolean;
    }
  ): Promise<PublicRentalListingDto> {
    let projectDto = null;
    let locationDto = preloadedOptions?.locationDto ?? null;
    if (listing.projectId) {
      if (preloadedProjectDto && preloadedProjectDto.id === listing.projectId) {
        projectDto = preloadedProjectDto;
      } else {
        projectDto = await this.resolveProjectDto(listing.projectId);
      }
    }

    if (!locationDto && listing.locationId) {
      const loc = await locationRepository.findById(listing.locationId);
      if (loc) {
        locationDto = { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type };
      }
    } else if (!locationDto && projectDto?.location) {
      locationDto = projectDto.location;
    }

    const [amenities, media, furnishingsList] = await Promise.all([
      preloadedOptions?.amenitiesList
        ? Promise.resolve(preloadedOptions.amenitiesList)
        : preloadedOptions?.skipAmenities
          ? Promise.resolve([])
          : this.repo.findAmenitiesByListingId(listing.id),
      preloadedOptions?.mediaList
        ? Promise.resolve(preloadedOptions.mediaList)
        : this.repo.findMediaByListingId(listing.id),
      preloadedOptions?.furnishingsList
        ? Promise.resolve(preloadedOptions.furnishingsList)
        : preloadedOptions?.skipFurnishings
          ? Promise.resolve([])
          : furnishingService.getPublicRentalFurnishings(listing.id),
    ]);

    const listingPartyLabel = listing.listingPartyType === 'OWNER' ? 'Owner Listed' : 'Listing Partner';

    return {
      id: listing.id,
      slug: listing.slug ?? null,
      projectId: listing.projectId ?? null,
      project: projectDto,
      location: locationDto,
      propertyType: listing.propertyType,
      typology: resolveConfigurationTypology(listing.typology, listing.propertyType),
      projectConfigurationId: listing.projectConfigurationId ?? null,
      configuration: listing.configuration ?? null,
      bedroomCount: listing.bedroomCount ?? null,
      carpetArea: listing.carpetArea ?? null,
      builtUpArea: listing.builtUpArea ?? null,
      superBuiltUpArea: listing.superBuiltUpArea ?? null,
      plotArea: listing.plotArea ?? null,

      monthlyRent: listing.monthlyRent,
      maintenance: listing.maintenance ?? null,
      securityDeposit: listing.securityDeposit ?? null,

      furnishing: listing.furnishing ?? null,
      facing: listing.facing ?? null,
      floorCategory: listing.floorCategory ?? null,
      possession: listing.possession ?? null,
      availabilityDate: listing.availabilityDate ? listing.availabilityDate.toISOString() : null,
      leaseDuration: listing.leaseDuration ?? null,
      noticePeriod: listing.noticePeriod ?? null,
      description: listing.description ?? null,
      headline: listing.headline ?? null,
      bathroomCount: listing.bathroomCount ?? null,
      balconyCount: listing.balconyCount ?? null,
      coveredParking: listing.coveredParking ?? null,
      openParking: listing.openParking ?? null,
      propertyAgeYears: listing.propertyAgeYears ?? null,
      totalFloors: listing.totalFloors ?? null,
      isCornerPlot: listing.isCornerPlot ?? null,
      customLocalityDisplay: listing.customLocalityDisplay ?? null,
      customProjectDisplay: listing.customProjectDisplay ?? null,

      listingParty: {
        type: listing.listingPartyType,
        label: listingPartyLabel,
      },

      verificationStatus: listing.verificationStatus,
      isVerified: listing.verificationStatus === 'VERIFIED',
      verifiedAt: listing.verifiedAt ? listing.verifiedAt.toISOString() : null,

      amenities: amenities.map((a: any) => ({
        id: a.id,
        name: a.name,
        slug: a.slug ?? undefined,
        category: a.category,
        icon: a.icon ?? null,
      })),
      media: media
        .filter((m: any) => m && typeof m.url === 'string' && m.url.trim().length > 0 && (m.mediaType || 'IMAGE').toUpperCase() !== 'VIDEO' && (m.category || '').toUpperCase() !== 'WALKTHROUGH')
        .map((m: any) => ({
          id: m.id,
          category: m.category,
          url: normalizeMediaPublicUrl(m.url) || m.url,
          altText: m.altText ?? null,
          caption: m.caption ?? null,
          sortOrder: m.sortOrder,
          isFeatured: m.isFeatured,
        })),
      furnishings: furnishingsList,

      createdAt: listing.createdAt.toISOString(),
      updatedAt: listing.updatedAt.toISOString(),
    };
  }

  private async buildAdminDto(listing: RentalListing): Promise<AdminRentalListingDto> {
    const [publicDto, adminFurnishings, rawMediaList, linkedProjectConfigs] = await Promise.all([
      this.buildPublicDto(listing, undefined, { skipFurnishings: true }),
      furnishingService.getAdminRentalFurnishings(listing.id),
      this.repo.findMediaByListingId(listing.id),
      listing.projectId && listing.projectConfigurationId
        ? projectConfigurationRepository.findByProjectId(listing.projectId).catch(() => [])
        : Promise.resolve([]),
    ]);

    const matchedProjectConfig =
      listing.projectConfigurationId && Array.isArray(linkedProjectConfigs)
        ? linkedProjectConfigs.find((c: any) => c.id === listing.projectConfigurationId) ?? null
        : null;

    const adminMedia = (Array.isArray(rawMediaList) ? rawMediaList : [])
      .filter((m: any) => m && typeof m.url === 'string' && m.url.trim().length > 0)
      .slice()
      .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((m: any) => ({
        id: m.id,
        mediaType: m.mediaType || 'IMAGE',
        category: m.category,
        url: normalizeMediaPublicUrl(m.url) || m.url,
        altText: m.altText ?? null,
        caption: m.caption ?? null,
        sortOrder: m.sortOrder ?? 0,
        isFeatured: Boolean(m.isFeatured),
      }));

    return {
      ...publicDto,
      media: adminMedia,
      furnishings: adminFurnishings,
      projectConfiguration: matchedProjectConfig
        ? {
            id: matchedProjectConfig.id,
            name: matchedProjectConfig.name ?? null,
            bhk: matchedProjectConfig.bhk ?? null,
            typology: resolveConfigurationTypology(matchedProjectConfig.typology, listing.propertyType),
          }
        : null,
      locationId: listing.locationId ?? null,
      latitude: listing.latitude ?? null,
      longitude: listing.longitude ?? null,
      geometry: listing.geometry ?? null,
      location: publicDto.location || publicDto.project?.location || null,
      listingPartyType: listing.listingPartyType,
      listingPartyDisplayName: listing.listingPartyDisplayName ?? null,
      lifecycleStatus: listing.lifecycleStatus,
      internalNotes: listing.internalNotes ?? null,
      source: listing.source ?? null,
      crmId: listing.crmId ?? null,
      verifiedBy: listing.verifiedBy ?? null,
      ownerName: listing.ownerName ?? null,
      ownerPhone: listing.ownerPhone ?? null,
      ownerEmail: listing.ownerEmail ?? null,
      brokerName: listing.brokerName ?? null,
      brokerPhone: listing.brokerPhone ?? null,
      brokerEmail: listing.brokerEmail ?? null,
      privatePhone: listing.privatePhone ?? null,
      privateEmail: listing.privateEmail ?? null,
      legacyWarnings: computeLegacyListingWarnings(listing),
      bathroomCount: listing.bathroomCount ?? null,
      balconyCount: listing.balconyCount ?? null,
      coveredParking: listing.coveredParking ?? null,
      openParking: listing.openParking ?? null,
      propertyAgeYears: listing.propertyAgeYears ?? null,
      totalFloors: listing.totalFloors ?? null,
      isCornerPlot: listing.isCornerPlot ?? null,
      headline: listing.headline ?? null,
    };
  }


  async getAdminListingById(id: string): Promise<AdminRentalListingDto | null> {
    const listing = await this.repo.findById(id);
    if (!listing) return null;
    return this.buildAdminDto(listing);
  }

  async getPublicListingsForProject(projectId: string): Promise<PublicRentalListingDto[]> {
    const [listings, projectDto] = await Promise.all([
      this.repo.findPublishedByProjectId(projectId),
      this.resolveProjectDto(projectId),
    ]);
    const valid = listings.filter(l => !isKnownTestRentalListing(l));
    if (valid.length === 0) return [];

    let mediaByListing: Map<string, any[]> | null = null;
    if (typeof this.repo.findMediaByListingIds === 'function') {
      const allMedia = await this.repo.findMediaByListingIds(valid.map(l => l.id));
      mediaByListing = new Map<string, any[]>();
      for (const m of allMedia) {
        const arr = mediaByListing.get(m.rentalListingId) || [];
        arr.push(m);
        mediaByListing.set(m.rentalListingId, arr);
      }
    }

    return Promise.all(
      valid.map(l =>
        this.buildPublicDto(
          l,
          projectDto,
          mediaByListing ? { mediaList: mediaByListing.get(l.id) || [] } : undefined
        )
      )
    );
  }

  async getPaginatedPublicListingsForProject(
    projectId: string,
    options?: {
      filter?: RentalListingFilter;
      page?: number;
      pageSize?: number;
    }
  ): Promise<PaginatedProjectRentalResult> {
    const pageSize = Math.max(1, options?.pageSize ?? 9);
    const requestedPage = Math.max(1, options?.page ?? 1);
    const baseFilter: RentalListingFilter = {
      ...(options?.filter || {}),
      projectId,
      lifecycleStatus: 'PUBLISHED',
      onlyEligiblePublic: true,
    };

    const [facets, projectDto] = await Promise.all([
      this.repo.countAndFacetsForProject(projectId, baseFilter),
      this.resolveProjectDto(projectId),
    ]);
    const totalPages = Math.max(1, Math.ceil(facets.filteredCount / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const pageEntities = await this.repo.findAll({
      ...baseFilter,
      limit: pageSize,
      offset,
    });

    const nonTestEntities = pageEntities.filter(e => !isKnownTestRentalListing(e));
    const rawDtos = await Promise.all(
      nonTestEntities.map(entity => this.buildPublicDto(entity, projectDto))
    );

    const items = getEligibleRentalListings(rawDtos, projectId);

    return {
      items,
      facets,
      page,
      pageSize,
      totalPages,
    };
  }

  async getAllListingsAdmin(filter?: any): Promise<AdminRentalListingDto[]> {
    const listings = await this.repo.findAll(filter);
    const dtos: AdminRentalListingDto[] = [];
    for (const l of listings) {
      dtos.push(await this.buildAdminDto(l));
    }
    return dtos;
  }

  async createListing(data: {
    projectId?: string | null;
    projectConfigurationId?: string | null;
    locationId?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    geometry?: string | null;
    propertyType: PropertyType;
    typology?: ConfigurationTypology | null;
    configuration?: string | null;
    bedroomCount?: number | null;
    carpetArea?: number | null;
    builtUpArea?: number | null;
    superBuiltUpArea?: number | null;
    plotArea?: number | null;
    monthlyRent: number;
    maintenance?: number | null;
    securityDeposit?: number | null;
    furnishing?: FurnishingStatus | null;
    facing?: FacingDirection;
    floorCategory?: FloorCategory | null;
    possession?: PossessionStatus;
    availabilityDate?: Date | null;
    leaseDuration?: string | null;
    noticePeriod?: string | null;
    description?: string | null;
    customLocalityDisplay?: string | null;
    customProjectDisplay?: string | null;
    bathroomCount?: number | null;
    balconyCount?: number | null;
    coveredParking?: number | null;
    openParking?: number | null;
    propertyAgeYears?: number | null;
    totalFloors?: number | null;
    isCornerPlot?: boolean | null;
    headline?: string | null;
    listingPartyType: ListingPartyType;
    listingPartyDisplayName?: string | null;
    ownerName?: string | null;
    ownerPhone?: string | null;
    ownerEmail?: string | null;
    brokerName?: string | null;
    brokerPhone?: string | null;
    brokerEmail?: string | null;
    privatePhone?: string | null;
    privateEmail?: string | null;
    internalNotes?: string | null;
    source?: string | null;
    crmId?: string | null;
  }, options?: {
    actor?: AuditedStaffActor;
    customLocalityException?: SuperAdminExceptionInput;
    onAuditEvent?: (event: Record<string, unknown>) => void | Promise<void>;
  }): Promise<AdminRentalListingDto> {
    assertValidMutationKeys(data, ALLOWED_RENTAL_MUTATION_FIELDS);

    if (!data.propertyType || !ALLOWED_PROPERTY_TYPES.has(data.propertyType)) {
      throw new ValidationError('Invalid property type.');
    }

    const furnishingRes = normalizeFurnishingStatus(data.furnishing);
    if (!furnishingRes.valid) {
      throw new ValidationError(furnishingRes.error);
    }
    const facingRes = normalizeFacingDirection(data.facing, {
      allowLegacyCornerPlot: false,
      defaultFacing: 'UNKNOWN',
    });
    if (!facingRes.valid) {
      throw new ValidationError(facingRes.error);
    }
    const floorRes = normalizeFloorCategory(data.floorCategory);
    if (!floorRes.valid) {
      throw new ValidationError(floorRes.error);
    }
    const possessionRes = normalizePossessionStatus(data.possession, 'READY');
    if (!possessionRes.valid) {
      throw new ValidationError(possessionRes.error);
    }

    const normalizedProjectId =
      typeof data.projectId === 'string' && data.projectId.trim().length > 0
        ? data.projectId.trim()
        : null;
    const hasExplicitLocationId =
      data.locationId !== undefined &&
      data.locationId !== null &&
      String(data.locationId).trim().length > 0;

    if (normalizedProjectId && hasExplicitLocationId) {
      throw new ValidationError(
        'A listing cannot simultaneously reference both projectId and locationId. Link either a project or a standalone canonical locality.'
      );
    }

    let locationIdToSave: string | null = null;
    let latToSave: number | null = null;
    let lngToSave: number | null = null;
    let geomToSave: string | null = null;
    let projectName: string | null = null;
    let projectSlug: string | null = null;
    let locationName: string | null = null;
    let locationSlug: string | null = null;
    let projectConfigurations: Array<{ id: string }> | null = null;
    let customLocalityExceptionReason: string | null = null;

    if (normalizedProjectId) {
      if (this.projService === projectIntelligenceService && !isValidUuid(normalizedProjectId, false)) {
        throw new ValidationError(
          `Invalid projectId '${normalizedProjectId}'. Expected a valid UUID.`
        );
      }
      const project = await this.projService.getProjectById(normalizedProjectId, true);
      if (!project) {
        throw new ValidationError(`Project with id '${normalizedProjectId}' does not exist.`);
      }
      projectName = project.name;
      projectSlug = project.slug;
      if (Array.isArray(project.configurations)) {
        projectConfigurations = project.configurations;
      } else if (
        data.projectConfigurationId !== undefined &&
        data.projectConfigurationId !== null &&
        data.projectConfigurationId !== '' &&
        this.projService === projectIntelligenceService
      ) {
        projectConfigurations = await projectConfigurationRepository.findByProjectId(normalizedProjectId);
      }
      if (project.locationId) {
        const loc = await locationRepository.findById(project.locationId);
        if (loc) {
          locationName = loc.name;
          locationSlug = loc.slug;
        }
      }
      locationIdToSave = null;
      latToSave = null;
      lngToSave = null;
      geomToSave = null;
    } else {
      const locationResolution = await resolveStandaloneLocationCase(
        data.locationId,
        async (locId) => {
          const loc = await locationRepository.findById(locId);
          return loc ? { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type } : null;
        }
      );

      if (locationResolution.case === 'CASE_B_INVALID_UUID') {
        throw new ValidationError(locationResolution.message);
      }
      if (locationResolution.case === 'CASE_C_NOT_FOUND') {
        throw new ValidationError(locationResolution.message);
      }
      if (locationResolution.case === 'CASE_A_CUSTOM_LOCALITY') {
        const display =
          typeof data.customLocalityDisplay === 'string' ? data.customLocalityDisplay.trim() : '';
        customLocalityExceptionReason = assertValidSuperAdminException(
          options?.actor,
          options?.customLocalityException,
          'CANONICAL_LOCALITY_REQUIRED',
          'Standalone listings require a verified canonical locationId.'
        );
        if (!display) {
          throw new ValidationError(
            'CANONICAL_LOCALITY_REQUIRED: SUPER_ADMIN custom locality exception requires a non-empty public customLocalityDisplay.'
          );
        }
        locationIdToSave = null;
        locationName = display;
      } else {
        locationIdToSave = locationResolution.locationId;
        locationName = locationResolution.location.name;
        locationSlug = locationResolution.location.slug;
      }

      const hasLat = data.latitude !== undefined && data.latitude !== null;
      const hasLng = data.longitude !== undefined && data.longitude !== null;

      if ((hasLat && !hasLng) || (!hasLat && hasLng)) {
        throw new ValidationError('Both latitude and longitude must be provided together.');
      }

      if (hasLat && hasLng) {
        if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
          throw new ValidationError('Latitude and longitude must be valid numbers.');
        }
        if (!isValidCoordinate(data.latitude, data.longitude)) {
          throw new ValidationError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
        }
        latToSave = data.latitude;
        lngToSave = data.longitude;
        geomToSave = `POINT(${data.longitude} ${data.latitude})`;
      }
    }

    assertPositiveFiniteNumber(data.monthlyRent, 'Monthly rent');

    if (data.maintenance !== undefined && data.maintenance !== null) {
      assertNonNegativeFiniteNumber(data.maintenance, 'Maintenance');
    }
    if (data.securityDeposit !== undefined && data.securityDeposit !== null) {
      assertNonNegativeFiniteNumber(data.securityDeposit, 'Security deposit');
    }

    const resolvedProjectConfigId = resolveProjectConfigurationId(
      {
        effectiveProjectId: normalizedProjectId,
        rawProjectConfigurationId: data.projectConfigurationId,
        projectConfigurations,
      },
      ValidationError
    );

    const classification = resolveAndValidateListingClassification(
      {
        propertyType: data.propertyType,
        rawTypology: data.typology,
        rawBedroomCount: data.bedroomCount,
        rawConfiguration: data.configuration,
      },
      ValidationError
    );
    const isPlot = classification.isPlot;

    const areaCheck = validateCanonicalAreas({
      propertyType: data.propertyType,
      typology: classification.typology,
      carpetArea: data.carpetArea,
      builtUpArea: data.builtUpArea,
      superBuiltUpArea: data.superBuiltUpArea,
      plotArea: data.plotArea,
      allowLegacyNullCarpetArea: false,
    });
    if (!areaCheck.valid) {
      throw new ValidationError(areaCheck.errors[0]);
    }

    if (!data.listingPartyType || !ALLOWED_LISTING_PARTY_TYPES.has(data.listingPartyType)) {
      throw new ValidationError('Invalid listing party type. Must be OWNER or LISTING_PARTNER.');
    }

    // Generate unique slug for newly created rental listing
    const generatedSlug = await generateNewListingSlug({
      projectName,
      projectSlug,
      locationName,
      locationSlug,
      propertyType: data.propertyType,
      typology: classification.typology,
      bedroomCount: classification.bedroomCount,
      plotArea: areaCheck.plotArea,
      listingType: 'rental',
      checkExists: async (s) => Boolean(await this.repo.findBySlug(s)),
    });

    const structuralSpecsCheck = validateListingStructuralSpecs({
      propertyType: data.propertyType,
      input: data,
      mode: 'CREATE',
    });
    if (!structuralSpecsCheck.valid) {
      throw new ValidationError(structuralSpecsCheck.errors[0]);
    }

    const createRentalPayload = {
      projectId: normalizedProjectId,
      projectConfigurationId: resolvedProjectConfigId,
      locationId: locationIdToSave,
      latitude: latToSave,
      longitude: lngToSave,
      geometry: geomToSave,
      propertyType: data.propertyType,
      typology: classification.typology,
      configuration: classification.configuration,
      bedroomCount: classification.bedroomCount,
      carpetArea: areaCheck.carpetArea,
      builtUpArea: areaCheck.builtUpArea,
      superBuiltUpArea: areaCheck.superBuiltUpArea,
      plotArea: areaCheck.plotArea,
      monthlyRent: data.monthlyRent,
      maintenance: data.maintenance ?? null,
      securityDeposit: data.securityDeposit ?? null,
      furnishing: isPlot ? null : furnishingRes.value,
      facing: facingRes.value,
      floorCategory: isPlot ? null : floorRes.value,
      possession: possessionRes.value,
      availabilityDate: parseListingDate(data.availabilityDate, 'Availability date', ValidationError),
      leaseDuration: data.leaseDuration ?? null,
      noticePeriod: data.noticePeriod ?? null,
      description: data.description ?? null,
      customLocalityDisplay:
        typeof data.customLocalityDisplay === 'string' && data.customLocalityDisplay.trim()
          ? data.customLocalityDisplay.trim()
          : null,
      customProjectDisplay:
        typeof data.customProjectDisplay === 'string' && data.customProjectDisplay.trim()
          ? data.customProjectDisplay.trim()
          : null,
      bathroomCount: structuralSpecsCheck.values.bathroomCount,
      balconyCount: structuralSpecsCheck.values.balconyCount,
      coveredParking: structuralSpecsCheck.values.coveredParking,
      openParking: structuralSpecsCheck.values.openParking,
      propertyAgeYears: structuralSpecsCheck.values.propertyAgeYears,
      totalFloors: structuralSpecsCheck.values.totalFloors,
      isCornerPlot: structuralSpecsCheck.values.isCornerPlot,
      headline: structuralSpecsCheck.values.headline,
      listingPartyType: data.listingPartyType,
      listingPartyDisplayName: data.listingPartyDisplayName ?? null,
      ownerName: data.ownerName ?? null,
      ownerPhone: data.ownerPhone ?? null,
      ownerEmail: data.ownerEmail ?? null,
      brokerName: data.brokerName ?? null,
      brokerPhone: data.brokerPhone ?? null,
      brokerEmail: data.brokerEmail ?? null,
      privatePhone: data.privatePhone ?? null,
      privateEmail: data.privateEmail ?? null,
      internalNotes: data.internalNotes ?? null,
      source: data.source ?? null,
      crmId: data.crmId ?? null,
      lifecycleStatus: 'DRAFT' as const,
      verificationStatus: 'UNVERIFIED' as const,
      verifiedAt: null,
      verifiedBy: null,
    };

    let listing;
    try {
      listing = await this.repo.create({
        slug: generatedSlug,
        ...createRentalPayload,
      });
    } catch (err: any) {
      const isCollision =
        (err?.code || err?.parent?.code || err?.cause?.code) === '23505' &&
        (err?.constraint || err?.parent?.constraint || err?.cause?.constraint) === 'uq_rental_listings_slug_not_null';

      if (isCollision) {
        const retrySlug = await generateNewListingSlug({
          projectName,
          projectSlug,
          locationName,
          locationSlug,
          propertyType: data.propertyType,
          typology: classification.typology,
          bedroomCount: classification.bedroomCount,
          plotArea: areaCheck.plotArea,
          listingType: 'rental',
          checkExists: async (s) => Boolean(await this.repo.findBySlug(s)),
        });
        listing = await this.repo.create({
          slug: retrySlug,
          ...createRentalPayload,
        });
      } else {
        throw err;
      }
    }

    if (customLocalityExceptionReason && options?.actor) {
      await recordRentalExceptionAudit(
        options.actor,
        listing.id,
        'CUSTOM_LOCALITY_EXCEPTION',
        customLocalityExceptionReason,
        { customLocalityDisplay: createRentalPayload.customLocalityDisplay, operation: 'CREATE' },
        options.onAuditEvent
      );
    }

    this.invalidatePublishedCache();
    return await this.buildAdminDto(listing);
  }

  async updateListing(
    id: string,
    data: Partial<RentalListing>,
    options?: {
      actor?: AuditedStaffActor;
      customLocalityException?: SuperAdminExceptionInput;
      onAuditEvent?: (event: Record<string, unknown>) => void | Promise<void>;
    }
  ): Promise<AdminRentalListingDto> {
    assertValidMutationKeys(data, ALLOWED_RENTAL_MUTATION_FIELDS);

    const existing = await this.repo.findById(id);
    if (!existing) {
      throw new NotFoundError(`Rental listing ${id} not found.`);
    }

    if (data.propertyType !== undefined && !ALLOWED_PROPERTY_TYPES.has(data.propertyType)) {
      throw new ValidationError('Invalid property type.');
    }
    if (data.listingPartyType !== undefined && !ALLOWED_LISTING_PARTY_TYPES.has(data.listingPartyType)) {
      throw new ValidationError('Invalid listing party type. Must be OWNER or LISTING_PARTNER.');
    }

    let normalizedFacing: FacingDirection | undefined;
    if (data.facing !== undefined) {
      const facingRes = normalizeFacingDirection(data.facing, {
        allowLegacyCornerPlot: false,
        defaultFacing: existing.facing || 'UNKNOWN',
      });
      if (!facingRes.valid) throw new ValidationError(facingRes.error);
      normalizedFacing = facingRes.value;
    }

    let normalizedPossession: PossessionStatus | undefined;
    if (data.possession !== undefined) {
      const possessionRes = normalizePossessionStatus(data.possession, existing.possession || 'READY');
      if (!possessionRes.valid) throw new ValidationError(possessionRes.error);
      normalizedPossession = possessionRes.value;
    }

    let normalizedFloor: FloorCategory | null | undefined;
    if (data.floorCategory !== undefined) {
      const floorRes = normalizeFloorCategory(data.floorCategory);
      if (!floorRes.valid) throw new ValidationError(floorRes.error);
      normalizedFloor = floorRes.value;
    }

    let normalizedFurnishing: FurnishingStatus | null | undefined;
    if (data.furnishing !== undefined) {
      const furnishingRes = normalizeFurnishingStatus(data.furnishing);
      if (!furnishingRes.valid) throw new ValidationError(furnishingRes.error);
      normalizedFurnishing = furnishingRes.value;
    }

    const touchesGeography =
      data.projectId !== undefined ||
      data.locationId !== undefined ||
      data.projectConfigurationId !== undefined ||
      data.latitude !== undefined ||
      data.longitude !== undefined ||
      data.geometry !== undefined;

    const existingHasLegacyGeoConflict = Boolean(existing.projectId && existing.locationId);

    const rawNextProjectId = data.projectId !== undefined ? data.projectId : existing.projectId;
    const effectiveProjectId =
      typeof rawNextProjectId === 'string' && rawNextProjectId.trim().length > 0
        ? rawNextProjectId.trim()
        : null;

    let locationIdToSave = existing.locationId ?? null;
    let latToSave = existing.latitude ?? null;
    let lngToSave = existing.longitude ?? null;
    let geomToSave = existing.geometry ?? null;
    let projectConfigurations: Array<{ id: string }> | null = null;
    let customLocalityExceptionReason: string | null = null;

    if (existingHasLegacyGeoConflict && !touchesGeography) {
      // Correction 4: Non-destructive preservation of legacy project_id + location_id conflict
      locationIdToSave = existing.locationId ?? null;
      latToSave = existing.latitude ?? null;
      lngToSave = existing.longitude ?? null;
      geomToSave = existing.geometry ?? null;
    } else if (effectiveProjectId) {
      const explicitNonNullLocationId =
        data.locationId !== undefined &&
        data.locationId !== null &&
        String(data.locationId).trim().length > 0;
      if (explicitNonNullLocationId) {
        throw new ValidationError(
          'A listing cannot simultaneously reference both projectId and locationId. Clear projectId or locationId explicitly.'
        );
      }
      if (
        data.projectId !== undefined &&
        this.projService === projectIntelligenceService &&
        !isValidUuid(effectiveProjectId, false)
      ) {
        throw new ValidationError(
          `Invalid projectId '${effectiveProjectId}'. Expected a valid UUID.`
        );
      }
      const project = await this.projService.getProjectById(effectiveProjectId, true);
      if (!project) {
        throw new ValidationError(`Project with id '${effectiveProjectId}' does not exist.`);
      }
      if (Array.isArray(project.configurations)) {
        projectConfigurations = project.configurations;
      } else if (
        data.projectConfigurationId !== undefined &&
        data.projectConfigurationId !== null &&
        data.projectConfigurationId !== '' &&
        this.projService === projectIntelligenceService
      ) {
        projectConfigurations = await projectConfigurationRepository.findByProjectId(effectiveProjectId);
      }
      locationIdToSave = null;
      latToSave = null;
      lngToSave = null;
      geomToSave = null;
    } else {
      const switchingFromProjectToStandalone = Boolean(existing.projectId) && data.projectId === null;
      if (data.locationId !== undefined || switchingFromProjectToStandalone) {
        const candidateLocationId =
          data.locationId !== undefined ? data.locationId : existing.locationId;
        const locationResolution = await resolveStandaloneLocationCase(
          candidateLocationId,
          async (locId) => {
            const loc = await locationRepository.findById(locId);
            return loc ? { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type } : null;
          }
        );

        if (locationResolution.case === 'CASE_B_INVALID_UUID') {
          throw new ValidationError(locationResolution.message);
        }
        if (locationResolution.case === 'CASE_C_NOT_FOUND') {
          throw new ValidationError(locationResolution.message);
        }
        if (locationResolution.case === 'CASE_A_CUSTOM_LOCALITY') {
          const effectiveCustomDisplay =
            data.customLocalityDisplay !== undefined
              ? data.customLocalityDisplay
              : existing.customLocalityDisplay;
          customLocalityExceptionReason = assertValidSuperAdminException(
            options?.actor,
            options?.customLocalityException,
            'CANONICAL_LOCALITY_REQUIRED',
            'Standalone listings require a verified canonical locationId.'
          );
          if (typeof effectiveCustomDisplay !== 'string' || !effectiveCustomDisplay.trim()) {
            throw new ValidationError(
              'CANONICAL_LOCALITY_REQUIRED: SUPER_ADMIN custom locality exception requires a non-empty public customLocalityDisplay.'
            );
          }
          locationIdToSave = null;
        } else {
          locationIdToSave = locationResolution.locationId;
        }
      } else if (!existing.locationId) {
        const effectiveCustomDisplay =
          data.customLocalityDisplay !== undefined
            ? data.customLocalityDisplay
            : existing.customLocalityDisplay;
        if (!effectiveCustomDisplay || !String(effectiveCustomDisplay).trim()) {
          throw new ValidationError(
            'CANONICAL_LOCALITY_REQUIRED: Standalone listings require a verified canonical locationId.'
          );
        }
        locationIdToSave = null;
      }

      const latProvided = data.latitude !== undefined;
      const lngProvided = data.longitude !== undefined;

      if (latProvided || lngProvided) {
        const nextLat = latProvided ? data.latitude : existing.latitude;
        const nextLng = lngProvided ? data.longitude : existing.longitude;

        if ((nextLat === null || nextLat === undefined) && (nextLng === null || nextLng === undefined)) {
          latToSave = null;
          lngToSave = null;
          geomToSave = null;
        } else if (nextLat === null || nextLat === undefined || nextLng === null || nextLng === undefined) {
          throw new ValidationError('Both latitude and longitude must be provided together.');
        } else {
          if (typeof nextLat !== 'number' || typeof nextLng !== 'number') {
            throw new ValidationError('Latitude and longitude must be valid numbers.');
          }
          if (!isValidCoordinate(nextLat, nextLng)) {
            throw new ValidationError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
          }
          latToSave = nextLat;
          lngToSave = nextLng;
          geomToSave = `POINT(${nextLng} ${nextLat})`;
        }
      }
    }

    if (data.monthlyRent !== undefined) {
      assertPositiveFiniteNumber(data.monthlyRent, 'Monthly rent');
    }
    if (data.maintenance !== undefined && data.maintenance !== null) {
      assertNonNegativeFiniteNumber(data.maintenance, 'Maintenance');
    }
    if (data.securityDeposit !== undefined && data.securityDeposit !== null) {
      assertNonNegativeFiniteNumber(data.securityDeposit, 'Security deposit');
    }

    const effectivePropertyType = data.propertyType ?? existing.propertyType;

    const resolvedProjectConfigId = resolveProjectConfigurationId(
      {
        effectiveProjectId: effectiveProjectId ?? null,
        rawProjectConfigurationId: data.projectConfigurationId,
        existingProjectId: existing.projectId,
        existingProjectConfigurationId: existing.projectConfigurationId ?? null,
        projectConfigurations,
      },
      ValidationError
    );

    const classification = resolveAndValidateListingClassification(
      {
        propertyType: effectivePropertyType,
        rawTypology: data.typology,
        rawBedroomCount: data.bedroomCount,
        rawConfiguration: data.configuration,
        existing: {
          propertyType: existing.propertyType,
          typology: resolveConfigurationTypology(existing.typology, existing.propertyType),
          bedroomCount: existing.bedroomCount,
          configuration: existing.configuration,
        },
      },
      ValidationError
    );
    const isPlot = classification.isPlot;

    const effectiveCarpet = data.carpetArea !== undefined ? data.carpetArea : existing.carpetArea;
    const effectiveBuiltUp = data.builtUpArea !== undefined ? data.builtUpArea : existing.builtUpArea;
    const effectiveSuperBuiltUp =
      data.superBuiltUpArea !== undefined ? data.superBuiltUpArea : existing.superBuiltUpArea;
    const effectivePlotArea = data.plotArea !== undefined ? data.plotArea : existing.plotArea;

    const allowLegacyNullCarpetArea =
      existing.propertyType !== 'PLOT' &&
      (existing.carpetArea === null || existing.carpetArea === undefined);

    const areaCheck = validateCanonicalAreas({
      propertyType: effectivePropertyType,
      typology: classification.typology,
      carpetArea: isPlot && data.carpetArea === undefined ? null : effectiveCarpet,
      builtUpArea: isPlot && data.builtUpArea === undefined ? null : effectiveBuiltUp,
      superBuiltUpArea: isPlot && data.superBuiltUpArea === undefined ? null : effectiveSuperBuiltUp,
      plotArea: effectivePlotArea,
      allowLegacyNullCarpetArea,
      existingCarpetArea: existing.carpetArea ?? null,
    });
    if (!areaCheck.valid) {
      throw new ValidationError(areaCheck.errors[0]);
    }

    const normalizedAvailabilityDate =
      data.availabilityDate !== undefined
        ? parseListingDate(data.availabilityDate, 'Availability date', ValidationError)
        : existing.availabilityDate;

    const updatePayload: Partial<RentalListing> = {
      availabilityDate: normalizedAvailabilityDate,
      typology: classification.typology,
      bedroomCount: classification.bedroomCount,
      configuration: classification.configuration,
      projectConfigurationId: resolvedProjectConfigId,
    };

    if (!(existingHasLegacyGeoConflict && !touchesGeography)) {
      updatePayload.locationId = locationIdToSave;
      updatePayload.latitude = latToSave;
      updatePayload.longitude = lngToSave;
      updatePayload.geometry = geomToSave;
    }

    if (data.projectId !== undefined) updatePayload.projectId = effectiveProjectId;
    if (data.propertyType !== undefined) updatePayload.propertyType = data.propertyType;
    if (data.monthlyRent !== undefined) updatePayload.monthlyRent = data.monthlyRent;
    if (data.maintenance !== undefined) updatePayload.maintenance = data.maintenance;
    if (data.securityDeposit !== undefined) updatePayload.securityDeposit = data.securityDeposit;
    if (data.plotArea !== undefined) updatePayload.plotArea = areaCheck.plotArea;
    if (normalizedFurnishing !== undefined) {
      updatePayload.furnishing = isPlot ? null : normalizedFurnishing;
    } else if (isPlot) {
      updatePayload.furnishing = null;
    }
    if (normalizedFacing !== undefined) updatePayload.facing = normalizedFacing;
    if (normalizedPossession !== undefined) updatePayload.possession = normalizedPossession;
    if (data.leaseDuration !== undefined) updatePayload.leaseDuration = data.leaseDuration;
    if (data.noticePeriod !== undefined) updatePayload.noticePeriod = data.noticePeriod;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.customLocalityDisplay !== undefined) {
      updatePayload.customLocalityDisplay =
        typeof data.customLocalityDisplay === 'string' && data.customLocalityDisplay.trim()
          ? data.customLocalityDisplay.trim()
          : null;
    }
    if (data.customProjectDisplay !== undefined) {
      updatePayload.customProjectDisplay =
        typeof data.customProjectDisplay === 'string' && data.customProjectDisplay.trim()
          ? data.customProjectDisplay.trim()
          : null;
    }
    if (data.listingPartyType !== undefined) updatePayload.listingPartyType = data.listingPartyType;
    if (data.listingPartyDisplayName !== undefined) updatePayload.listingPartyDisplayName = data.listingPartyDisplayName;
    if (data.ownerName !== undefined) updatePayload.ownerName = data.ownerName;
    if (data.ownerPhone !== undefined) updatePayload.ownerPhone = data.ownerPhone;
    if (data.ownerEmail !== undefined) updatePayload.ownerEmail = data.ownerEmail;
    if (data.brokerName !== undefined) updatePayload.brokerName = data.brokerName;
    if (data.brokerPhone !== undefined) updatePayload.brokerPhone = data.brokerPhone;
    if (data.brokerEmail !== undefined) updatePayload.brokerEmail = data.brokerEmail;
    if (data.privatePhone !== undefined) updatePayload.privatePhone = data.privatePhone;
    if (data.privateEmail !== undefined) updatePayload.privateEmail = data.privateEmail;
    if (data.internalNotes !== undefined) updatePayload.internalNotes = data.internalNotes;
    if (data.source !== undefined) updatePayload.source = data.source;
    if (data.crmId !== undefined) updatePayload.crmId = data.crmId;

    if (isPlot) {
      updatePayload.carpetArea = null;
      updatePayload.builtUpArea = null;
      updatePayload.superBuiltUpArea = null;
      updatePayload.floorCategory = null;
    } else {
      if (data.carpetArea !== undefined) updatePayload.carpetArea = areaCheck.carpetArea;
      if (data.builtUpArea !== undefined) updatePayload.builtUpArea = areaCheck.builtUpArea;
      if (data.superBuiltUpArea !== undefined) updatePayload.superBuiltUpArea = areaCheck.superBuiltUpArea;
      if (normalizedFloor !== undefined) updatePayload.floorCategory = normalizedFloor;
    }

    const structuralSpecsCheck = validateListingStructuralSpecs({
      propertyType: effectivePropertyType,
      input: data,
      existing,
      mode: 'UPDATE',
    });
    if (!structuralSpecsCheck.valid) {
      throw new ValidationError(structuralSpecsCheck.errors[0]);
    }
    Object.assign(updatePayload, structuralSpecsCheck.patch);

    const updated = await this.repo.update(id, updatePayload);
    if (customLocalityExceptionReason && options?.actor) {
      await recordRentalExceptionAudit(
        options.actor,
        updated.id,
        'CUSTOM_LOCALITY_EXCEPTION',
        customLocalityExceptionReason,
        { customLocalityDisplay: updated.customLocalityDisplay ?? null, operation: 'UPDATE' },
        options.onAuditEvent
      );
    }

    this.invalidatePublishedCache();
    return await this.buildAdminDto(updated);
  }

  async transitionLifecycle(
    id: string,
    newStatus: RentalLifecycleStatus,
    options?: {
      actor?: AuditedStaffActor;
      legacyCarpetAreaException?: SuperAdminExceptionInput;
      onAuditEvent?: (event: Record<string, unknown>) => void | Promise<void>;
      beforeSyncCommitHook?: () => Promise<void> | void;
    }
  ): Promise<AdminRentalListingDto> {
    const listing = await this.repo.findById(id);
    if (!listing) {
      throw new NotFoundError(`Rental listing ${id} not found.`);
    }

    const currentStatus = listing.lifecycleStatus;
    const allowed = VALID_LIFECYCLE_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(newStatus)) {
      throw new InvalidLifecycleTransitionError(
        `Invalid lifecycle transition from '${currentStatus}' to '${newStatus}'.`
      );
    }

    let legacyCarpetExceptionReason: string | null = null;
    if (
      newStatus === 'PUBLISHED' &&
      listing.propertyType !== 'PLOT' &&
      (listing.carpetArea === null ||
        listing.carpetArea === undefined ||
        !Number.isFinite(listing.carpetArea) ||
        listing.carpetArea <= 0)
    ) {
      legacyCarpetExceptionReason = assertValidSuperAdminException(
        options?.actor,
        options?.legacyCarpetAreaException,
        'MISSING_CARPET_AREA_REQUIRES_REMEDIATION',
        'Non-Plot residential listings require a valid Carpet Area (> 0) before publishing or reactivating.'
      );
    }

    const activePgDb =
      typeof this.repo.getActivePostgresDb === 'function' ? this.repo.getActivePostgresDb() : null;

    const { listing: updated } = await executeAtomicListingLifecycleTransition({
      listingCategory: 'RENTAL',
      listingId: id,
      expectedCurrentStatus: currentStatus,
      newStatus,
      actor: options?.actor,
      usePostgresTransaction: Boolean(activePgDb),
      dbOverride: activePgDb,
      memoryUpdateListing: () => this.repo.update(id, { lifecycleStatus: newStatus }),
      memoryRollbackListing: async (prevStatus) => {
        await this.repo.update(id, { lifecycleStatus: prevStatus as RentalLifecycleStatus });
      },
      reloadListingAfterPgTx: () => this.repo.findById(id),
      beforeSyncCommitHook: options?.beforeSyncCommitHook,
    });

    if (legacyCarpetExceptionReason && options?.actor) {
      await recordRentalExceptionAudit(
        options.actor,
        updated.id,
        'LEGACY_CARPET_AREA_REACTIVATION_EXCEPTION',
        legacyCarpetExceptionReason,
        { previousStatus: currentStatus, newStatus },
        options.onAuditEvent
      );
    }

    this.invalidatePublishedCache();
    return await this.buildAdminDto(updated);
  }

  async updateVerification(
    id: string,
    status: RentalVerificationStatus,
    verifiedBy: string
  ): Promise<AdminRentalListingDto> {
    if (!status || !ALLOWED_VERIFICATION_STATUSES.has(status)) {
      throw new ValidationError('Invalid verification status.');
    }
    if (status === 'VERIFIED' && (!verifiedBy || typeof verifiedBy !== 'string' || verifiedBy.trim().length === 0)) {
      throw new ValidationError('Verifier identity is required when marking a listing as VERIFIED.');
    }

    const listing = await this.repo.findById(id);
    if (!listing) {
      throw new NotFoundError(`Rental listing ${id} not found.`);
    }

    const updated = await this.repo.update(id, {
      verificationStatus: status,
      verifiedAt: status === 'VERIFIED' ? new Date() : null,
      verifiedBy: status === 'VERIFIED' ? verifiedBy.trim() : null,
    });
    this.invalidatePublishedCache();

    return await this.buildAdminDto(updated);
  }

  async listAdminListings(filter?: any): Promise<AdminRentalListingDto[]> {
    const list = await this.repo.findAll(filter);
    const result: AdminRentalListingDto[] = [];
    for (const l of list) {
      result.push(await this.buildAdminDto(l));
    }
    return result;
  }

  /**
   * High-performance server-paginated, privacy-safe Admin Rental list query.
   * Uses SQL count + LIMIT/OFFSET whenever no cross-table search/locationId
   * filter is active, and batches project/location/media lookups strictly for
   * the active page's rows (no N+1, no amenities/furnishings/description bloat).
   */
  async listAdminListingsPaginated(options: {
    query: ParsedAdminListingListQuery;
    role?: StaffRole | null;
  }): Promise<PaginatedAdminListingListResult> {
    const { query, role } = options;
    const baseFilter: RentalListingFilter = {
      projectId: query.projectId,
      projectLink: query.projectLink,
      propertyType: query.propertyType,
      typology: query.typology,
      bedroomCount: query.bedroomCount,
      minBedrooms: query.minBedrooms,
      lifecycleStatus: query.lifecycleStatus,
      verificationStatus: query.verificationStatus,
      listingPartyType: query.listingPartyType,
      furnishing: query.furnishing,
      minRent: query.minRent,
      maxRent: query.maxRent,
      sortBy: query.sortBy as RentalListingFilter['sortBy'],
    };

    const needsCrossTableFilter = Boolean(query.search || query.locationId);
    const allowOwnerSearch = canViewListingPrivateContacts(role);

    let pageEntities: RentalListing[] = [];
    let total = 0;
    let totalPages = 1;
    let safePage = Math.max(1, query.page);
    const pageSize = query.pageSize;

    let allLocationsMap: Map<string, { id: string; name: string }> | null = null;
    let projectMap = new Map<string, { id: string; name: string; slug: string | null; locationId: string | null }>();

    const ensureLocationsMap = async () => {
      if (allLocationsMap) return allLocationsMap;
      const locs = await locationRepository.findAll();
      allLocationsMap = new Map(locs.map((l) => [l.id, { id: l.id, name: l.name }]));
      return allLocationsMap;
    };

    const loadProjectsForListings = async (rows: RentalListing[]) => {
      const missingIds = Array.from(
        new Set(
          rows
            .map((r) => r.projectId)
            .filter((id): id is string => Boolean(id) && !projectMap.has(id!))
        )
      );
      if (missingIds.length === 0) return;
      const found = await projectRepository.findByIds(missingIds);
      for (const p of found) {
        projectMap.set(p.id, {
          id: p.id,
          name: p.name,
          slug: p.slug ?? null,
          locationId: p.locationId ?? null,
        });
      }
    };

    if (!needsCrossTableFilter) {
      total =
        typeof this.repo.count === 'function'
          ? await this.repo.count(baseFilter)
          : (await this.repo.findAll(baseFilter)).length;

      totalPages = Math.max(1, Math.ceil(total / pageSize));
      safePage = Math.min(safePage, totalPages);
      const offset = (safePage - 1) * pageSize;

      pageEntities =
        total > 0
          ? await this.repo.findAll({ ...baseFilter, limit: pageSize, offset })
          : [];
    } else {
      const candidates = await this.repo.findAll(baseFilter);
      const [locsMap] = await Promise.all([
        ensureLocationsMap(),
        loadProjectsForListings(candidates),
      ]);

      const filtered = candidates.filter((listing) => {
        const linkedProject = listing.projectId ? projectMap.get(listing.projectId) : undefined;
        const effectiveLocationId = listing.locationId ?? linkedProject?.locationId ?? null;

        if (query.locationId && effectiveLocationId !== query.locationId) {
          return false;
        }

        if (query.search) {
          const directLocName = listing.locationId ? locsMap.get(listing.locationId)?.name ?? null : null;
          const projLocName = linkedProject?.locationId
            ? locsMap.get(linkedProject.locationId)?.name ?? null
            : null;
          const matched = matchesAdminListingSearch(listing, query.search, {
            projectName: linkedProject?.name ?? null,
            locationName: directLocName,
            projectLocationName: projLocName,
            allowOwnerSearch,
          });
          if (!matched) return false;
        }

        return true;
      });

      total = filtered.length;
      totalPages = Math.max(1, Math.ceil(total / pageSize));
      safePage = Math.min(safePage, totalPages);
      const offset = (safePage - 1) * pageSize;
      pageEntities = filtered.slice(offset, offset + pageSize);
    }

    const pageIds = pageEntities.map((l) => l.id);
    const [locsMap, pageMedia] = await Promise.all([
      ensureLocationsMap(),
      pageIds.length > 0 ? this.repo.findMediaByListingIds(pageIds) : Promise.resolve([]),
      loadProjectsForListings(pageEntities),
    ]);

    const mediaByListingId = new Map<string, typeof pageMedia>();
    for (const m of pageMedia) {
      const arr = mediaByListingId.get(m.listingId);
      if (arr) arr.push(m);
      else mediaByListingId.set(m.listingId, [m]);
    }

    const items = pageEntities.map((listing) => {
      const linkedProj = listing.projectId ? projectMap.get(listing.projectId) : undefined;
      const projLocName = linkedProj?.locationId
        ? locsMap.get(linkedProj.locationId)?.name ?? null
        : null;
      const projectSummary: AdminListingProjectSummaryDto | null = linkedProj
        ? {
            id: linkedProj.id,
            name: linkedProj.name,
            slug: linkedProj.slug,
            locationName: projLocName,
          }
        : null;
      const directLocName = listing.locationId
        ? locsMap.get(listing.locationId)?.name ?? null
        : null;

      return buildAdminRentalListItemDto(listing, {
        role,
        project: projectSummary,
        locationName: directLocName,
        media: mediaByListingId.get(listing.id) ?? [],
      });
    });

    return {
      items,
      pagination: {
        page: safePage,
        pageSize,
        total,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPreviousPage: safePage > 1,
      },
    };
  }

  private pgPublishedCache: { data: any[]; expiresAt: number } | null = null;
  private inflightPublished: Promise<any[]> | null = null;

  public invalidatePublishedCache() {
    this.pgPublishedCache = null;
    this.inflightPublished = null;
  }

  public async getPublishedListingsRaw(): Promise<any[]> {
    const isPg =
      this.projService === projectIntelligenceService &&
      isPostgresConfigured();
    const now = Date.now();
    if (isPg && this.pgPublishedCache && this.pgPublishedCache.expiresAt > now) {
      return this.pgPublishedCache.data;
    }
    if (isPg && this.inflightPublished) {
      return this.inflightPublished;
    }
    const load = async () => {
      const rows = await this.repo.findAll({ lifecycleStatus: 'PUBLISHED' });
      if (isPg) {
        this.pgPublishedCache = { data: rows, expiresAt: Date.now() + 3_000 };
      }
      return rows;
    };
    if (isPg) {
      this.inflightPublished = load().finally(() => {
        this.inflightPublished = null;
      });
      return this.inflightPublished;
    }
    return load();
  }

  /**
   * Fast, PII-free batched loader for public discovery cards & nearby/similar rental bundles.
   * Executes at most 2 queries total (published listings + batch media) instead of N+1 per listing.
   * Strictly returns an allowlisted public projection (never spreads raw entity fields).
   */
  public async getPublishedListingsWithMedia(): Promise<
    Array<{
      id: string;
      slug: string;
      lifecycleStatus: RentalLifecycleStatus;
      verificationStatus: RentalVerificationStatus;
      projectId: string | null;
      locationId: string | null;
      propertyType: string;
      typology: ConfigurationTypology | null;
      configuration: string | null;
      bedroomCount: number | null;
      carpetArea: number | null;
      builtUpArea: number | null;
      superBuiltUpArea: number | null;
      plotArea: number | null;
      monthlyRent: number;
      maintenance: number | null;
      securityDeposit: number | null;
      furnishing: FurnishingStatus | null;
      floorCategory: FloorCategory | null;
      customLocalityDisplay: string | null;
      customProjectDisplay: string | null;
      listingParty: { type: ListingPartyType; label: string };
      media: Array<{
        id: string;
        category: string;
        url: string;
        altText: string | null;
        caption: string | null;
        sortOrder: number;
        isFeatured: boolean;
      }>;
    }>
  > {
    const rawList = await this.getPublishedListingsRaw();
    const eligible = rawList.filter(
      l => l && l.id && l.lifecycleStatus === 'PUBLISHED' && !isKnownTestRentalListing(l)
    );
    if (eligible.length === 0) return [];

    const listingIds = eligible.map(l => l.id);
    const allMedia =
      typeof this.repo.findMediaByListingIds === 'function'
        ? await this.repo.findMediaByListingIds(listingIds)
        : (await Promise.all(listingIds.map(id => this.repo.findMediaByListingId(id)))).flat();

    const mediaByListing = new Map<string, any[]>();
    for (const m of allMedia) {
      const arr = mediaByListing.get(m.rentalListingId) || [];
      arr.push(m);
      mediaByListing.set(m.rentalListingId, arr);
    }

    return eligible.map(l => {
      const rawMedia = mediaByListing.get(l.id) || [];
      const filteredMedia = rawMedia
        .filter(
          (m: any) =>
            m &&
            typeof m.url === 'string' &&
            m.url.trim().length > 0 &&
            (m.mediaType || 'IMAGE').toUpperCase() !== 'VIDEO' &&
            (m.category || '').toUpperCase() !== 'WALKTHROUGH'
        )
        .map((m: any) => ({
          id: m.id,
          category: m.category,
          url: normalizeMediaPublicUrl(m.url) || m.url,
          altText: m.altText ?? null,
          caption: m.caption ?? null,
          sortOrder: m.sortOrder,
          isFeatured: m.isFeatured,
        }));

      return {
        id: l.id,
        slug: l.slug,
        lifecycleStatus: l.lifecycleStatus,
        verificationStatus: l.verificationStatus,
        projectId: l.projectId ?? null,
        locationId: l.locationId ?? null,
        propertyType: l.propertyType,
        typology: l.typology ?? null,
        configuration: l.configuration ?? null,
        bedroomCount: l.bedroomCount ?? null,
        carpetArea: l.carpetArea ?? null,
        builtUpArea: l.builtUpArea ?? null,
        superBuiltUpArea: l.superBuiltUpArea ?? null,
        plotArea: l.plotArea ?? null,
        monthlyRent: l.monthlyRent,
        maintenance: l.maintenance ?? null,
        securityDeposit: l.securityDeposit ?? null,
        furnishing: l.furnishing ?? null,
        floorCategory: l.floorCategory ?? null,
        customLocalityDisplay: l.customLocalityDisplay ?? null,
        customProjectDisplay: l.customProjectDisplay ?? null,
        listingParty: {
          type: l.listingPartyType,
          label: l.listingPartyType === 'OWNER' ? 'Owner Listed' : 'Listing Partner',
        },
        media: filteredMedia,
      };
    });
  }

  async listPublicListings(
    filter?: RentalListingFilter & {
      skipAmenities?: boolean;
      preloadedContext?: {
        projectMap?: Map<string, any>;
        devMap?: Map<string, any>;
        locMap?: Map<string, any>;
        mediaByProject?: Map<string, any[]>;
        configsByProject?: Map<string, any[]>;
        reraByProject?: Map<string, any>;
        allowedLocationIds?: Set<string>;
      };
    }
  ): Promise<PublicRentalListingDto[]> {
    const { skipAmenities, preloadedContext, ...repoFilter } = filter || {};
    const hasRepoFilterKeys = Object.keys(repoFilter).length > 0;
    const rawList = hasRepoFilterKeys
      ? await this.repo.findAll({ ...repoFilter, lifecycleStatus: 'PUBLISHED' })
      : await this.getPublishedListingsRaw();
    let list = rawList.filter(l => !isKnownTestRentalListing(l));
    if (preloadedContext?.allowedLocationIds && preloadedContext.projectMap) {
      const allowed = preloadedContext.allowedLocationIds;
      list = list.filter(l => {
        const directLocId = (l as any).locationId;
        const projLocId = l.projectId ? preloadedContext.projectMap?.get(l.projectId)?.locationId : null;
        return Boolean((projLocId && allowed.has(projLocId)) || (directLocId && allowed.has(directLocId)));
      });
    }
    if (list.length === 0) return [];

    if (this.projService !== projectIntelligenceService) {
      const result: PublicRentalListingDto[] = [];
      for (const l of list) {
        result.push(await this.buildPublicDto(l));
      }
      return result;
    }

    const listingIds = list.map(l => l.id);
    const projectIds = Array.from(new Set(list.map(l => l.projectId).filter((id): id is string => Boolean(id))));

    const [
      allListingMedia,
      projs,
      projMedia,
      projConfigs,
      projReras,
      locs,
      devs,
    ] = await Promise.all([
      typeof this.repo.findMediaByListingIds === 'function'
        ? this.repo.findMediaByListingIds(listingIds)
        : Promise.all(listingIds.map(id => this.repo.findMediaByListingId(id))).then(arr => arr.flat()),
      preloadedContext?.projectMap
        ? Promise.resolve(Array.from(preloadedContext.projectMap.values()))
        : projectIds.length > 0 && typeof projectRepository.findByIds === 'function'
          ? projectRepository.findByIds(projectIds)
          : Promise.all(projectIds.map(id => projectRepository.findById(id))).then(arr => arr.filter(Boolean)),
      preloadedContext?.mediaByProject
        ? Promise.resolve(null)
        : projectIds.length > 0
          ? projectMediaRepository.findByProjectIds(projectIds)
          : Promise.resolve([]),
      preloadedContext?.configsByProject
        ? Promise.resolve(null)
        : projectIds.length > 0 && typeof projectConfigurationRepository.findByProjectIds === 'function'
          ? projectConfigurationRepository.findByProjectIds(projectIds)
          : Promise.resolve([]),
      preloadedContext?.reraByProject
        ? Promise.resolve(null)
        : projectIds.length > 0 && typeof projectReraRepository.findByProjectIds === 'function'
          ? projectReraRepository.findByProjectIds(projectIds)
          : Promise.resolve([]),
      preloadedContext?.locMap
        ? Promise.resolve(null)
        : locationRepository.findAll(),
      preloadedContext?.devMap
        ? Promise.resolve(null)
        : projectIds.length > 0
          ? developerRepository.list()
          : Promise.resolve([]),
    ]);

    const projectMap = preloadedContext?.projectMap || new Map((projs as any[]).map(p => [p.id, p]));
    const locMap = preloadedContext?.locMap || new Map((locs || []).map(l => [l.id, l]));
    const devMap = preloadedContext?.devMap || new Map((devs || []).map(d => [d.id, d]));

    const mediaByProject = preloadedContext?.mediaByProject || new Map<string, any[]>();
    if (!preloadedContext?.mediaByProject && projMedia) {
      for (const m of projMedia) {
        const arr = mediaByProject.get(m.projectId) || [];
        arr.push(m);
        mediaByProject.set(m.projectId, arr);
      }
    }

    const configsByProject = preloadedContext?.configsByProject || new Map<string, any[]>();
    if (!preloadedContext?.configsByProject && projConfigs) {
      for (const c of projConfigs) {
        const arr = configsByProject.get(c.projectId) || [];
        arr.push(c);
        configsByProject.set(c.projectId, arr);
      }
    }

    const reraByProject =
      preloadedContext?.reraByProject || new Map((projReras || []).map(r => [r.projectId, r]));

    const mediaByListing = new Map<string, any[]>();
    for (const m of allListingMedia) {
      const arr = mediaByListing.get(m.rentalListingId) || [];
      arr.push(m);
      mediaByListing.set(m.rentalListingId, arr);
    }

    const projectDtoCache = new Map<string, any>();
    for (const pid of projectIds) {
      const proj = projectMap.get(pid);
      if (!proj || !this.isProjectPublished(proj)) {
        projectDtoCache.set(pid, null);
        continue;
      }
      const dev = proj.developerId ? devMap.get(proj.developerId) : null;
      if (dev && (dev.status !== 'PUBLISHED' || isKnownTestDeveloperSlug(dev.slug))) {
        projectDtoCache.set(pid, null);
        continue;
      }
      const loc = proj.locationId ? locMap.get(proj.locationId) : null;
      const pMedia = (mediaByProject.get(pid) || []).filter(
        (m: any) =>
          m &&
          typeof m.url === 'string' &&
          m.url.trim().length > 0 &&
          (m.mediaType || 'IMAGE').toUpperCase() !== 'VIDEO' &&
          (m.category || '').toUpperCase() !== 'WALKTHROUGH'
      );
      const featuredMedia = pMedia.find((m: any) => m.isFeatured) || pMedia[0] || null;
      const pConfigs = configsByProject.get(pid) || [];
      const bhks = Array.from(
        new Set(
          pConfigs
            .map((c: any) => c.bedroomCount)
            .filter((b: any): b is number => typeof b === 'number' && b > 0)
        )
      ).sort((a, b) => a - b);
      const bhkSummary = bhks.length > 0 ? `${bhks.join(' & ')} BHK` : null;
      const validPrices = pConfigs
        .map((c: any) => c.price)
        .filter((p: any): p is number => typeof p === 'number' && p > 0);
      const startingPrice =
        validPrices.length > 0
          ? Math.min(...validPrices)
          : typeof proj.startingPrice === 'number' && proj.startingPrice > 0
            ? proj.startingPrice
            : null;
      const rera = reraByProject.get(pid);

      projectDtoCache.set(pid, {
        id: proj.id,
        name: proj.name,
        slug: proj.slug,
        location: loc ? { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type } : null,
        developerName: dev?.name ?? null,
        developerSlug: dev?.slug ?? null,
        status: proj.status ?? null,
        shortDescription: proj.shortDescription ?? null,
        reraVerified: Boolean(rera?.status === 'VERIFIED' || proj.reraStatus === 'VERIFIED'),
        featuredImageUrl: normalizeMediaPublicUrl(featuredMedia?.url ?? null),
        bhkSummary,
        startingPrice,
      });
    }

    const eligibleListings = list.filter(l => {
      if (l.projectId) {
        return Boolean(projectDtoCache.get(l.projectId));
      }
      return true;
    });

    const furnishingsByListing =
      eligibleListings.length > 0
        ? await furnishingService.getPublicListingFurnishingsMap(
            'RENTAL',
            eligibleListings.map(l => l.id)
          )
        : new Map<string, PublicListingFurnishingDto[]>();

    return Promise.all(
      eligibleListings.map(l => {
        const preloadedProj = l.projectId ? projectDtoCache.get(l.projectId) : null;
        const loc = l.locationId ? locMap.get(l.locationId) : null;
        const locationDto = loc
          ? { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type }
          : preloadedProj?.location || null;
        return this.buildPublicDto(l, preloadedProj, {
          locationDto,
          mediaList: mediaByListing.get(l.id) || [],
          skipAmenities: Boolean(skipAmenities),
          furnishingsList: furnishingsByListing.get(l.id) || [],
        });
      })
    );
  }

  async deleteListing(id: string): Promise<boolean> {
    const deleted = await this.repo.delete(id);
    if (deleted) {
      this.invalidatePublishedCache();
    }
    return deleted;
  }

  async findMediaByListingId(listingId: string) {
    const items = await this.repo.findMediaByListingId(listingId);
    return items.map((m: any) => ({
      ...m,
      url: normalizeMediaPublicUrl(m.url) || m.url,
    }));
  }

  async findMediaById(mediaId: string) {
    if (typeof this.repo.findMediaById === 'function') {
      return await this.repo.findMediaById(mediaId);
    }
    return null;
  }

  async addMedia(listingId: string, mediaData: any) {
    return await this.repo.addMedia({ rentalListingId: listingId, ...mediaData });
  }

  async removeMedia(mediaId: string): Promise<boolean> {
    return await this.repo.removeMedia(mediaId);
  }

  async updateMedia(mediaId: string, data: any) {
    return await this.repo.updateMedia(mediaId, data);
  }

  async findAmenitiesByListingId(listingId: string) {
    return await this.repo.findAmenitiesByListingId(listingId);
  }

  async associateAmenity(listingId: string, amenityId: string) {
    return await this.repo.associateAmenity(listingId, amenityId);
  }

  async associateAmenitiesBatch(listingId: string, amenityIds: string[]) {
    if (typeof this.repo.associateAmenitiesBatch === 'function') {
      return await this.repo.associateAmenitiesBatch(listingId, amenityIds);
    }
    const uniqueIds = Array.from(new Set(amenityIds));
    for (const amenityId of uniqueIds) {
      await this.repo.associateAmenity(listingId, amenityId);
    }
    return {
      attachedCount: uniqueIds.length,
      skippedCount: 0,
      failedCount: 0,
      attachedIds: uniqueIds,
      skippedIds: [],
      invalidIds: [],
      results: uniqueIds.map((amenityId) => ({
        amenityId,
        status: 'ATTACHED' as const,
      })),
    };
  }

  async removeAmenity(listingId: string, amenityId: string) {
    return await this.repo.removeAmenity(listingId, amenityId);
  }
}

export const rentalListingService = new RentalService();
export const rentalService = rentalListingService;
