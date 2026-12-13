import type { StaffRole } from '../auth/roles';
import type { StaffCapability } from '../auth/capabilityModel';
import type { PropertyType, ConfigurationTypology } from './entities';
import type { ResaleListing, ResaleListingMedia } from './entities/resaleEntities';
import type { RentalListing, RentalListingMedia } from './entities/rentalEntities';
import {
  CONFIGURATION_TYPOLOGIES,
  parseBhkQueryParamStrict,
  parseConfigurationTypology,
} from './typology';
import { canViewListingPrivateContacts } from './adminListingPrivacy';
import { computeLegacyListingWarnings } from '../properties/canonicalContract';
import { normalizeMediaPublicUrl } from '@/src/lib/mediaUtils';

export type AdminListingMode = 'RESALE' | 'RENTAL';

export type AdminResaleSortBy =
  | 'created_desc'
  | 'updated_desc'
  | 'price_asc'
  | 'price_desc'
  | 'area_desc'
  | 'area_asc'
  | 'status_asc'
  | 'status_desc';

export type AdminRentalSortBy =
  | 'created_desc'
  | 'updated_desc'
  | 'rent_asc'
  | 'rent_desc'
  | 'area_desc'
  | 'area_asc'
  | 'status_asc'
  | 'status_desc';

export type AdminListingSortBy = AdminResaleSortBy | AdminRentalSortBy;

export const CANONICAL_PROPERTY_TYPES: readonly PropertyType[] = [
  'APARTMENT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'PLOT',
  'DUPLEX',
  'PENTHOUSE',
] as const;

export const CANONICAL_LIFECYCLE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'PAUSED',
  'SOLD_RENTED',
  'ARCHIVED',
] as const;

export const CANONICAL_VERIFICATION_STATUSES = [
  'UNVERIFIED',
  'PENDING',
  'VERIFIED',
  'REJECTED',
] as const;

export const CANONICAL_FURNISHING_STATUSES = [
  'UNFURNISHED',
  'SEMI_FURNISHED',
  'FULLY_FURNISHED',
] as const;

export const CANONICAL_LISTING_PARTY_TYPES = ['OWNER', 'LISTING_PARTNER'] as const;

export const ADMIN_BHK_FILTER_OPTIONS = [
  { value: '1', label: '1 BHK' },
  { value: '1.5', label: '1.5 BHK' },
  { value: '2', label: '2 BHK' },
  { value: '2.5', label: '2.5 BHK' },
  { value: '3', label: '3 BHK' },
  { value: '3.5', label: '3.5 BHK' },
  { value: '4', label: '4 BHK' },
  { value: '4.5', label: '4.5 BHK' },
  { value: '5+', label: '5+ BHK' },
] as const;

export const ADMIN_RESALE_SORT_OPTIONS: ReadonlyArray<{ value: AdminResaleSortBy; label: string }> = [
  { value: 'updated_desc', label: 'Recently Updated' },
  { value: 'created_desc', label: 'Recently Created' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'area_desc', label: 'Area: Largest First' },
  { value: 'area_asc', label: 'Area: Smallest First' },
  { value: 'status_asc', label: 'Status: A to Z' },
  { value: 'status_desc', label: 'Status: Z to A' },
];

export const ADMIN_RENTAL_SORT_OPTIONS: ReadonlyArray<{ value: AdminRentalSortBy; label: string }> = [
  { value: 'updated_desc', label: 'Recently Updated' },
  { value: 'created_desc', label: 'Recently Created' },
  { value: 'rent_desc', label: 'Monthly Rent: High to Low' },
  { value: 'rent_asc', label: 'Monthly Rent: Low to High' },
  { value: 'area_desc', label: 'Area: Largest First' },
  { value: 'area_asc', label: 'Area: Smallest First' },
  { value: 'status_asc', label: 'Status: A to Z' },
  { value: 'status_desc', label: 'Status: Z to A' },
];

export const ADMIN_PAGE_SIZE_OPTIONS = [10, 15, 25, 50] as const;
export const DEFAULT_ADMIN_PAGE_SIZE = 15;
export const MAX_ADMIN_PAGE_SIZE = 100;
export const MAX_ADMIN_SEARCH_LENGTH = 120;

const VALID_PROPERTY_TYPE_SET = new Set<string>(CANONICAL_PROPERTY_TYPES);
const VALID_LIFECYCLE_SET = new Set<string>(CANONICAL_LIFECYCLE_STATUSES);
const VALID_VERIFICATION_SET = new Set<string>(CANONICAL_VERIFICATION_STATUSES);
const VALID_FURNISHING_SET = new Set<string>(CANONICAL_FURNISHING_STATUSES);
const VALID_PARTY_SET = new Set<string>(CANONICAL_LISTING_PARTY_TYPES);

const VALID_RESALE_SORT_SET = new Set<string>(ADMIN_RESALE_SORT_OPTIONS.map((o) => o.value));
const VALID_RENTAL_SORT_SET = new Set<string>(ADMIN_RENTAL_SORT_OPTIONS.map((o) => o.value));

export const VALID_ADMIN_LIFECYCLE_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'DRAFT'],
  UNDER_REVIEW: ['APPROVED', 'DRAFT', 'SUBMITTED'],
  APPROVED: ['PUBLISHED', 'DRAFT'],
  PUBLISHED: ['PAUSED', 'SOLD_RENTED', 'ARCHIVED'],
  PAUSED: ['PUBLISHED', 'SOLD_RENTED', 'ARCHIVED'],
  SOLD_RENTED: ['ARCHIVED'],
  ARCHIVED: ['DRAFT'],
};

export function getRequiredCapabilityForTransition(
  mode: AdminListingMode,
  targetStatus: string
): StaffCapability {
  const prefix = mode === 'RESALE' ? 'resale' : 'rental';
  switch (targetStatus) {
    case 'SUBMITTED':
      return `${prefix}.submit` as StaffCapability;
    case 'UNDER_REVIEW':
      return `${prefix}.review` as StaffCapability;
    case 'APPROVED':
      return `${prefix}.approve` as StaffCapability;
    case 'PUBLISHED':
      return `${prefix}.publish` as StaffCapability;
    case 'PAUSED':
      return `${prefix}.pause` as StaffCapability;
    case 'ARCHIVED':
    case 'SOLD_RENTED':
      return `${prefix}.archive` as StaffCapability;
    default:
      return `${prefix}.update` as StaffCapability;
  }
}

export function getAuthorizedLifecycleTransitions(
  currentStatus: string,
  mode: AdminListingMode,
  hasCapabilityFn: (cap: StaffCapability) => boolean
): string[] {
  const validTargets = VALID_ADMIN_LIFECYCLE_TRANSITIONS[currentStatus] || [];
  return validTargets.filter((target) => {
    const cap = getRequiredCapabilityForTransition(mode, target);
    return hasCapabilityFn(cap);
  });
}

export interface ParsedAdminListingListQuery {
  search?: string;
  propertyType?: PropertyType;
  typology?: ConfigurationTypology;
  bedroomCount?: number;
  minBedrooms?: number;
  lifecycleStatus?: string;
  verificationStatus?: string;
  listingPartyType?: string;
  furnishing?: string;
  projectId?: string;
  projectLink?: 'LINKED' | 'UNLINKED';
  locationId?: string;
  minPrice?: number;
  maxPrice?: number;
  minRent?: number;
  maxRent?: number;
  sortBy: AdminListingSortBy;
  page: number;
  pageSize: number;
  paginated: boolean;
  view: 'summary' | 'full';
}

function parseOptionalPositiveInt(
  raw: string | null,
  label: string,
  min: number,
  max: number
): { value?: number; error?: string } {
  if (raw === null || raw.trim() === '') return {};
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { error: `${label} must be a positive integer.` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return { error: `${label} must be between ${min} and ${max}.` };
  }
  return { value: parsed };
}

function parseOptionalNonNegativeNumber(
  raw: string | null,
  label: string
): { value?: number; error?: string } {
  if (raw === null || raw.trim() === '') return {};
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { error: `${label} must be a non-negative number.` };
  }
  return { value: parsed };
}

export function parseAdminListingListQuery(
  searchParams: URLSearchParams,
  mode: AdminListingMode
): { ok: true; query: ParsedAdminListingListQuery } | { ok: false; error: string } {
  const rawSearch = searchParams.get('q') ?? searchParams.get('search');
  let search: string | undefined;
  if (rawSearch !== null) {
    const trimmed = rawSearch.trim();
    if (trimmed.length > MAX_ADMIN_SEARCH_LENGTH) {
      return {
        ok: false,
        error: `Search query must not exceed ${MAX_ADMIN_SEARCH_LENGTH} characters.`,
      };
    }
    if (trimmed.length > 0) {
      search = trimmed;
    }
  }

  const rawPropertyType = searchParams.get('propertyType')?.trim();
  let propertyType: PropertyType | undefined;
  if (rawPropertyType && rawPropertyType !== 'ALL') {
    const upper = rawPropertyType.toUpperCase();
    if (!VALID_PROPERTY_TYPE_SET.has(upper)) {
      return {
        ok: false,
        error: `propertyType must be one of: ${CANONICAL_PROPERTY_TYPES.join(', ')}.`,
      };
    }
    propertyType = upper as PropertyType;
  }

  const rawTypology = searchParams.get('typology')?.trim();
  let typology: ConfigurationTypology | undefined;
  if (rawTypology && rawTypology !== 'ALL') {
    const parsedTypology = parseConfigurationTypology(rawTypology);
    if (!parsedTypology) {
      return {
        ok: false,
        error: `typology must be one of: ${CONFIGURATION_TYPOLOGIES.join(', ')}.`,
      };
    }
    typology = parsedTypology;
  }

  const rawBedroomCount = searchParams.get('bedroomCount');
  let bedroomCount: number | undefined;
  let minBedrooms: number | undefined;
  if (rawBedroomCount !== null && rawBedroomCount.trim() !== '' && rawBedroomCount.trim() !== 'ALL') {
    const trimmedBhk = rawBedroomCount.trim();
    if (trimmedBhk === '5+') {
      minBedrooms = 5;
    } else {
      const parsedBhk = parseBhkQueryParamStrict(trimmedBhk);
      if (parsedBhk.status === 'invalid') {
        return {
          ok: false,
          error:
            'bedroomCount must be a valid BHK value between 1 and 99.5 in 0.5 increments (e.g., 1, 1.5, 2, 2.5, 3) or 5+.',
        };
      }
      if (parsedBhk.status === 'valid') {
        bedroomCount = parsedBhk.value;
      }
    }
  }

  const rawMinBedrooms = searchParams.get('minBedrooms');
  if (rawMinBedrooms !== null && rawMinBedrooms.trim() !== '') {
    const parsedMinBhk = parseBhkQueryParamStrict(rawMinBedrooms);
    if (parsedMinBhk.status === 'invalid') {
      return {
        ok: false,
        error: 'minBedrooms must be a valid BHK value between 1 and 99.5 in 0.5 increments.',
      };
    }
    if (parsedMinBhk.status === 'valid') {
      minBedrooms = parsedMinBhk.value;
    }
  }

  const rawLifecycle = searchParams.get('lifecycleStatus')?.trim();
  let lifecycleStatus: string | undefined;
  if (rawLifecycle && rawLifecycle !== 'ALL') {
    const upper = rawLifecycle.toUpperCase();
    if (!VALID_LIFECYCLE_SET.has(upper)) {
      return {
        ok: false,
        error: `lifecycleStatus must be one of: ${CANONICAL_LIFECYCLE_STATUSES.join(', ')}.`,
      };
    }
    lifecycleStatus = upper;
  }

  const rawVerification = searchParams.get('verificationStatus')?.trim();
  let verificationStatus: string | undefined;
  if (rawVerification && rawVerification !== 'ALL') {
    const upper = rawVerification.toUpperCase();
    if (!VALID_VERIFICATION_SET.has(upper)) {
      return {
        ok: false,
        error: `verificationStatus must be one of: ${CANONICAL_VERIFICATION_STATUSES.join(', ')}.`,
      };
    }
    verificationStatus = upper;
  }

  const rawParty = searchParams.get('listingPartyType')?.trim();
  let listingPartyType: string | undefined;
  if (rawParty && rawParty !== 'ALL') {
    const upper = rawParty.toUpperCase();
    if (!VALID_PARTY_SET.has(upper)) {
      return {
        ok: false,
        error: `listingPartyType must be one of: ${CANONICAL_LISTING_PARTY_TYPES.join(', ')}.`,
      };
    }
    listingPartyType = upper;
  }

  const rawFurnishing = searchParams.get('furnishing')?.trim();
  let furnishing: string | undefined;
  if (rawFurnishing && rawFurnishing !== 'ALL') {
    const upper = rawFurnishing.toUpperCase();
    if (!VALID_FURNISHING_SET.has(upper)) {
      return {
        ok: false,
        error: `furnishing must be one of: ${CANONICAL_FURNISHING_STATUSES.join(', ')}.`,
      };
    }
    furnishing = upper;
  }

  const rawProjectId = searchParams.get('projectId')?.trim();
  const projectId = rawProjectId && rawProjectId !== 'ALL' ? rawProjectId : undefined;

  const rawProjectLink = searchParams.get('projectLink')?.trim().toUpperCase();
  let projectLink: 'LINKED' | 'UNLINKED' | undefined;
  if (rawProjectLink && rawProjectLink !== 'ALL') {
    if (rawProjectLink !== 'LINKED' && rawProjectLink !== 'UNLINKED') {
      return { ok: false, error: 'projectLink must be LINKED or UNLINKED.' };
    }
    projectLink = rawProjectLink;
  }

  const rawLocationId = searchParams.get('locationId')?.trim();
  const locationId = rawLocationId && rawLocationId !== 'ALL' ? rawLocationId : undefined;

  let minPrice: number | undefined;
  let maxPrice: number | undefined;
  let minRent: number | undefined;
  let maxRent: number | undefined;

  if (mode === 'RESALE') {
    const parsedMin = parseOptionalNonNegativeNumber(searchParams.get('minPrice'), 'minPrice');
    if (parsedMin.error) return { ok: false, error: parsedMin.error };
    const parsedMax = parseOptionalNonNegativeNumber(searchParams.get('maxPrice'), 'maxPrice');
    if (parsedMax.error) return { ok: false, error: parsedMax.error };
    if (
      parsedMin.value !== undefined &&
      parsedMax.value !== undefined &&
      parsedMin.value > parsedMax.value
    ) {
      return { ok: false, error: 'minPrice cannot be greater than maxPrice.' };
    }
    minPrice = parsedMin.value;
    maxPrice = parsedMax.value;
  } else {
    const parsedMin = parseOptionalNonNegativeNumber(searchParams.get('minRent'), 'minRent');
    if (parsedMin.error) return { ok: false, error: parsedMin.error };
    const parsedMax = parseOptionalNonNegativeNumber(searchParams.get('maxRent'), 'maxRent');
    if (parsedMax.error) return { ok: false, error: parsedMax.error };
    if (
      parsedMin.value !== undefined &&
      parsedMax.value !== undefined &&
      parsedMin.value > parsedMax.value
    ) {
      return { ok: false, error: 'minRent cannot be greater than maxRent.' };
    }
    minRent = parsedMin.value;
    maxRent = parsedMax.value;
  }

  const rawSort = searchParams.get('sortBy')?.trim();
  let sortBy: AdminListingSortBy = 'updated_desc';
  if (rawSort) {
    if (rawSort === 'newest') {
      sortBy = 'created_desc';
    } else if (mode === 'RESALE') {
      if (!VALID_RESALE_SORT_SET.has(rawSort)) {
        return {
          ok: false,
          error: `sortBy must be one of: ${Array.from(VALID_RESALE_SORT_SET).join(', ')}.`,
        };
      }
      sortBy = rawSort as AdminResaleSortBy;
    } else {
      if (!VALID_RENTAL_SORT_SET.has(rawSort)) {
        return {
          ok: false,
          error: `sortBy must be one of: ${Array.from(VALID_RENTAL_SORT_SET).join(', ')}.`,
        };
      }
      sortBy = rawSort as AdminRentalSortBy;
    }
  }

  const rawPage = searchParams.get('page');
  const rawPageSize = searchParams.get('pageSize') ?? searchParams.get('limit');
  const rawView = searchParams.get('view')?.trim().toLowerCase();

  const pageParsed = parseOptionalPositiveInt(rawPage, 'page', 1, 10_000);
  if (pageParsed.error) return { ok: false, error: pageParsed.error };

  const pageSizeParsed = parseOptionalPositiveInt(rawPageSize, 'pageSize', 1, MAX_ADMIN_PAGE_SIZE);
  if (pageSizeParsed.error) return { ok: false, error: pageSizeParsed.error };

  const view: 'summary' | 'full' = rawView === 'summary' ? 'summary' : 'full';
  const paginated =
    rawPage !== null || rawPageSize !== null || rawView === 'summary';

  return {
    ok: true,
    query: {
      search,
      propertyType,
      typology,
      bedroomCount,
      minBedrooms,
      lifecycleStatus,
      verificationStatus,
      listingPartyType,
      furnishing,
      projectId,
      projectLink,
      locationId,
      minPrice,
      maxPrice,
      minRent,
      maxRent,
      sortBy,
      page: pageParsed.value ?? 1,
      pageSize: pageSizeParsed.value ?? DEFAULT_ADMIN_PAGE_SIZE,
      paginated,
      view,
    },
  };
}

export interface AdminListingThumbnailDto {
  id: string;
  url: string;
  mediaType: 'IMAGE' | 'VIDEO';
  altText: string | null;
  isFeatured: boolean;
}

export interface AdminListingProjectSummaryDto {
  id: string;
  name: string;
  slug: string | null;
  locationName: string | null;
}

export interface AdminListingListItemDto {
  id: string;
  slug: string | null;
  listingKind: AdminListingMode;
  headline: string | null;
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  configuration: string | null;
  bedroomCount: number | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  furnishing: string | null;
  facing: string;
  possession: string;
  askingPrice: number | null;
  monthlyRent: number | null;
  securityDeposit: number | null;
  maintenance: number | null;
  availabilityDate: string | null;
  leaseDuration: string | null;
  lifecycleStatus: string;
  verificationStatus: string;
  isVerified: boolean;
  verifiedAt: string | null;
  listingPartyType: string;
  listingPartyLabel: string;
  contactPartyName: string | null;
  contactAccessGranted: boolean;
  projectId: string | null;
  project: AdminListingProjectSummaryDto | null;
  locationId: string | null;
  locationName: string | null;
  customProjectDisplay: string | null;
  thumbnail: AdminListingThumbnailDto | null;
  mediaCount: number;
  legacyWarnings: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminListingListPaginationDto {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PaginatedAdminListingListResult {
  items: AdminListingListItemDto[];
  pagination: AdminListingListPaginationDto;
}

function selectPrimaryThumbnail(
  media: Array<
    Pick<
      ResaleListingMedia | RentalListingMedia,
      'id' | 'url' | 'mediaType' | 'category' | 'altText' | 'isFeatured' | 'sortOrder'
    >
  >
): AdminListingThumbnailDto | null {
  if (!Array.isArray(media) || media.length === 0) return null;

  const sorted = [...media]
    .filter((m) => m && typeof m.url === 'string' && m.url.trim().length > 0)
    .sort((a, b) => {
      if (Boolean(a.isFeatured) !== Boolean(b.isFeatured)) {
        return a.isFeatured ? -1 : 1;
      }
      const aIsVideo = a.mediaType === 'VIDEO' || a.category === 'WALKTHROUGH';
      const bIsVideo = b.mediaType === 'VIDEO' || b.category === 'WALKTHROUGH';
      if (aIsVideo !== bIsVideo) {
        return aIsVideo ? 1 : -1;
      }
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });

  const best = sorted[0];
  if (!best) return null;

  const isVideo = best.mediaType === 'VIDEO' || best.category === 'WALKTHROUGH';
  const normalizedUrl = isVideo ? best.url.trim() : normalizeMediaPublicUrl(best.url);
  if (!normalizedUrl) return null;

  return {
    id: best.id,
    url: normalizedUrl,
    mediaType: isVideo ? 'VIDEO' : 'IMAGE',
    altText: best.altText ?? null,
    isFeatured: Boolean(best.isFeatured),
  };
}

function resolvePartyDisplayLabel(partyType: string): string {
  return partyType === 'OWNER' ? 'Owner Listed' : 'Listing Partner';
}

function resolveContactPartyName(
  entity: {
    listingPartyType?: string | null;
    ownerName?: string | null;
    brokerName?: string | null;
    listingPartyDisplayName?: string | null;
  },
  allowContacts: boolean
): string | null {
  if (!allowContacts) return null;
  const candidate =
    entity.listingPartyType === 'OWNER'
      ? entity.ownerName || entity.listingPartyDisplayName || null
      : entity.brokerName || entity.listingPartyDisplayName || entity.ownerName || null;
  return candidate && candidate.trim().length > 0 ? candidate.trim() : null;
}

export function buildAdminResaleListItemDto(
  listing: ResaleListing,
  options: {
    role?: StaffRole | null;
    project?: AdminListingProjectSummaryDto | null;
    locationName?: string | null;
    media?: ResaleListingMedia[];
  }
): AdminListingListItemDto {
  const allowContacts = canViewListingPrivateContacts(options.role);
  const mediaList = Array.isArray(options.media) ? options.media : [];
  const resolvedLocationName =
    options.locationName ||
    options.project?.locationName ||
    listing.customLocalityDisplay ||
    null;

  return {
    id: listing.id,
    slug: listing.slug ?? null,
    listingKind: 'RESALE',
    headline: listing.headline ?? null,
    propertyType: listing.propertyType,
    typology: listing.typology,
    configuration: listing.configuration ?? null,
    bedroomCount: listing.bedroomCount ?? null,
    carpetArea: listing.carpetArea ?? null,
    builtUpArea: listing.builtUpArea ?? null,
    superBuiltUpArea: listing.superBuiltUpArea ?? null,
    plotArea: listing.plotArea ?? null,
    furnishing: listing.furnishing ?? null,
    facing: listing.facing,
    possession: listing.possession,
    askingPrice: typeof listing.askingPrice === 'number' ? listing.askingPrice : null,
    monthlyRent: null,
    securityDeposit: null,
    maintenance: null,
    availabilityDate: null,
    leaseDuration: null,
    lifecycleStatus: listing.lifecycleStatus,
    verificationStatus: listing.verificationStatus,
    isVerified: listing.verificationStatus === 'VERIFIED',
    verifiedAt: listing.verifiedAt ? listing.verifiedAt.toISOString() : null,
    listingPartyType: listing.listingPartyType,
    listingPartyLabel: resolvePartyDisplayLabel(listing.listingPartyType),
    contactPartyName: resolveContactPartyName(listing, allowContacts),
    contactAccessGranted: allowContacts,
    projectId: listing.projectId ?? null,
    project: options.project
      ? {
          id: options.project.id,
          name: options.project.name,
          slug: options.project.slug ?? null,
          locationName: options.project.locationName ?? null,
        }
      : null,
    locationId: listing.locationId ?? null,
    locationName: resolvedLocationName,
    customProjectDisplay: listing.customProjectDisplay ?? null,
    thumbnail: selectPrimaryThumbnail(mediaList),
    mediaCount: mediaList.length,
    legacyWarnings: computeLegacyListingWarnings(listing),
    createdAt: listing.createdAt.toISOString(),
    updatedAt: listing.updatedAt.toISOString(),
  };
}

export function buildAdminRentalListItemDto(
  listing: RentalListing,
  options: {
    role?: StaffRole | null;
    project?: AdminListingProjectSummaryDto | null;
    locationName?: string | null;
    media?: RentalListingMedia[];
  }
): AdminListingListItemDto {
  const allowContacts = canViewListingPrivateContacts(options.role);
  const mediaList = Array.isArray(options.media) ? options.media : [];
  const resolvedLocationName =
    options.locationName ||
    options.project?.locationName ||
    listing.customLocalityDisplay ||
    null;

  return {
    id: listing.id,
    slug: listing.slug ?? null,
    listingKind: 'RENTAL',
    headline: listing.headline ?? null,
    propertyType: listing.propertyType,
    typology: listing.typology,
    configuration: listing.configuration ?? null,
    bedroomCount: listing.bedroomCount ?? null,
    carpetArea: listing.carpetArea ?? null,
    builtUpArea: listing.builtUpArea ?? null,
    superBuiltUpArea: listing.superBuiltUpArea ?? null,
    plotArea: listing.plotArea ?? null,
    furnishing: listing.furnishing ?? null,
    facing: listing.facing,
    possession: listing.possession,
    askingPrice: null,
    monthlyRent: typeof listing.monthlyRent === 'number' ? listing.monthlyRent : null,
    securityDeposit:
      typeof listing.securityDeposit === 'number' ? listing.securityDeposit : null,
    maintenance: typeof listing.maintenance === 'number' ? listing.maintenance : null,
    availabilityDate: listing.availabilityDate
      ? listing.availabilityDate.toISOString()
      : null,
    leaseDuration: listing.leaseDuration ?? null,
    lifecycleStatus: listing.lifecycleStatus,
    verificationStatus: listing.verificationStatus,
    isVerified: listing.verificationStatus === 'VERIFIED',
    verifiedAt: listing.verifiedAt ? listing.verifiedAt.toISOString() : null,
    listingPartyType: listing.listingPartyType,
    listingPartyLabel: resolvePartyDisplayLabel(listing.listingPartyType),
    contactPartyName: resolveContactPartyName(listing, allowContacts),
    contactAccessGranted: allowContacts,
    projectId: listing.projectId ?? null,
    project: options.project
      ? {
          id: options.project.id,
          name: options.project.name,
          slug: options.project.slug ?? null,
          locationName: options.project.locationName ?? null,
        }
      : null,
    locationId: listing.locationId ?? null,
    locationName: resolvedLocationName,
    customProjectDisplay: listing.customProjectDisplay ?? null,
    thumbnail: selectPrimaryThumbnail(mediaList),
    mediaCount: mediaList.length,
    legacyWarnings: computeLegacyListingWarnings(listing),
    createdAt: listing.createdAt.toISOString(),
    updatedAt: listing.updatedAt.toISOString(),
  };
}

export function matchesAdminListingSearch(
  listing: Pick<
    ResaleListing | RentalListing,
    | 'id'
    | 'slug'
    | 'headline'
    | 'configuration'
    | 'propertyType'
    | 'typology'
    | 'customProjectDisplay'
    | 'customLocalityDisplay'
    | 'ownerName'
    | 'brokerName'
    | 'listingPartyDisplayName'
  >,
  rawQuery: string,
  context: {
    projectName?: string | null;
    locationName?: string | null;
    projectLocationName?: string | null;
    allowOwnerSearch: boolean;
  }
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const candidates: Array<string | null | undefined> = [
    listing.id,
    listing.slug,
    listing.headline,
    listing.configuration,
    listing.propertyType,
    listing.propertyType?.replace(/_/g, ' '),
    listing.typology,
    listing.typology?.replace(/_/g, ' '),
    listing.customProjectDisplay,
    listing.customLocalityDisplay,
    context.projectName,
    context.locationName,
    context.projectLocationName,
  ];

  if (context.allowOwnerSearch) {
    candidates.push(
      listing.ownerName,
      listing.brokerName,
      listing.listingPartyDisplayName
    );
  }

  return candidates.some(
    (field) => typeof field === 'string' && field.toLowerCase().includes(q)
  );
}

export interface AdminListingTableFilterState {
  search: string;
  propertyType: string;
  typology: string;
  bhk: string;
  lifecycleStatus: string;
  verificationStatus: string;
  furnishing: string;
  listingPartyType: string;
  locationId: string;
  projectId: string;
  projectLink: string;
  minAmount: string;
  maxAmount: string;
  sortBy: AdminListingSortBy;
  page: number;
  pageSize: number;
}

export function createDefaultAdminListingFilterState(): AdminListingTableFilterState {
  return {
    search: '',
    propertyType: 'ALL',
    typology: 'ALL',
    bhk: 'ALL',
    lifecycleStatus: 'ALL',
    verificationStatus: 'ALL',
    furnishing: 'ALL',
    listingPartyType: 'ALL',
    locationId: 'ALL',
    projectId: 'ALL',
    projectLink: 'ALL',
    minAmount: '',
    maxAmount: '',
    sortBy: 'updated_desc',
    page: 1,
    pageSize: DEFAULT_ADMIN_PAGE_SIZE,
  };
}

export function buildAdminListingApiSearchParams(
  state: AdminListingTableFilterState,
  mode: AdminListingMode,
  includeApiSummaryFlags = true
): URLSearchParams {
  const params = new URLSearchParams();
  if (includeApiSummaryFlags) {
    params.set('view', 'summary');
  }
  if (state.search.trim()) params.set('q', state.search.trim());
  if (state.propertyType && state.propertyType !== 'ALL') {
    params.set('propertyType', state.propertyType);
  }
  if (state.typology && state.typology !== 'ALL') {
    params.set('typology', state.typology);
  }
  if (state.bhk && state.bhk !== 'ALL') {
    if (state.bhk === '5+') {
      params.set('minBedrooms', '5');
    } else {
      params.set('bedroomCount', state.bhk);
    }
  }
  if (state.lifecycleStatus && state.lifecycleStatus !== 'ALL') {
    params.set('lifecycleStatus', state.lifecycleStatus);
  }
  if (state.verificationStatus && state.verificationStatus !== 'ALL') {
    params.set('verificationStatus', state.verificationStatus);
  }
  if (state.furnishing && state.furnishing !== 'ALL') {
    params.set('furnishing', state.furnishing);
  }
  if (state.listingPartyType && state.listingPartyType !== 'ALL') {
    params.set('listingPartyType', state.listingPartyType);
  }
  if (state.locationId && state.locationId !== 'ALL') {
    params.set('locationId', state.locationId);
  }
  if (state.projectId && state.projectId !== 'ALL') {
    params.set('projectId', state.projectId);
  }
  if (state.projectLink && state.projectLink !== 'ALL') {
    params.set('projectLink', state.projectLink);
  }
  const minKey = mode === 'RESALE' ? 'minPrice' : 'minRent';
  const maxKey = mode === 'RESALE' ? 'maxPrice' : 'maxRent';
  if (state.minAmount.trim() !== '') params.set(minKey, state.minAmount.trim());
  if (state.maxAmount.trim() !== '') params.set(maxKey, state.maxAmount.trim());
  if (state.sortBy && state.sortBy !== 'updated_desc') {
    params.set('sortBy', state.sortBy);
  } else if (includeApiSummaryFlags) {
    params.set('sortBy', state.sortBy || 'updated_desc');
  }
  if (includeApiSummaryFlags || state.page > 1) {
    params.set('page', String(Math.max(1, state.page)));
  }
  if (includeApiSummaryFlags || state.pageSize !== DEFAULT_ADMIN_PAGE_SIZE) {
    params.set('pageSize', String(state.pageSize));
  }
  return params;
}

export function hydrateFilterStateFromSearchParams(
  searchParams: Pick<URLSearchParams, 'get'>,
  mode: AdminListingMode
): AdminListingTableFilterState {
  const base = createDefaultAdminListingFilterState();
  const minKey = mode === 'RESALE' ? 'minPrice' : 'minRent';
  const maxKey = mode === 'RESALE' ? 'maxPrice' : 'maxRent';

  const q = searchParams.get('q') ?? searchParams.get('search') ?? '';
  const propertyType = searchParams.get('propertyType') || 'ALL';
  const typology = searchParams.get('typology') || 'ALL';
  const minBedrooms = searchParams.get('minBedrooms');
  const bedroomCount = searchParams.get('bedroomCount');
  const bhk = minBedrooms === '5' ? '5+' : bedroomCount || 'ALL';
  const lifecycleStatus = searchParams.get('lifecycleStatus') || 'ALL';
  const verificationStatus = searchParams.get('verificationStatus') || 'ALL';
  const furnishing = searchParams.get('furnishing') || 'ALL';
  const listingPartyType = searchParams.get('listingPartyType') || 'ALL';
  const locationId = searchParams.get('locationId') || 'ALL';
  const projectId = searchParams.get('projectId') || 'ALL';
  const projectLink = searchParams.get('projectLink') || 'ALL';
  const minAmount = searchParams.get(minKey) || '';
  const maxAmount = searchParams.get(maxKey) || '';
  const rawSort = searchParams.get('sortBy');
  const validSorts = mode === 'RESALE' ? VALID_RESALE_SORT_SET : VALID_RENTAL_SORT_SET;
  const sortBy =
    rawSort && validSorts.has(rawSort)
      ? (rawSort as AdminListingSortBy)
      : base.sortBy;

  const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawPageSize = Number.parseInt(
    searchParams.get('pageSize') || String(DEFAULT_ADMIN_PAGE_SIZE),
    10
  );
  const pageSize = (ADMIN_PAGE_SIZE_OPTIONS as readonly number[]).includes(rawPageSize)
    ? rawPageSize
    : DEFAULT_ADMIN_PAGE_SIZE;

  return {
    search: q,
    propertyType,
    typology,
    bhk,
    lifecycleStatus,
    verificationStatus,
    furnishing,
    listingPartyType,
    locationId,
    projectId,
    projectLink,
    minAmount,
    maxAmount,
    sortBy,
    page,
    pageSize,
  };
}
