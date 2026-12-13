import type {
  PortfolioAreaBasis,
  PortfolioClient,
  PortfolioComparisonMatrixRow,
  PortfolioHeaderSnapshot,
  PortfolioItemType,
  PortfolioPricingUnit,
  PortfolioPropertyItem,
  PortfolioRecommendationTier,
  PortfolioShareChannel,
  PortfolioShareDeliveryStatus,
  PortfolioSharingEvent,
  PortfolioStatus,
  PortfolioTransactionIntent,
  PortfolioVersion,
  PortfolioVersionItemSnapshot,
  PortfolioVersionStatus,
  PropertyPortfolio,
} from '../entities/portfolioEntities';

/**
 * Strictly forbidden private seller / owner / broker / partner / internal fields
 * that MUST NEVER appear inside public or portfolio-curated property snapshots.
 */
export const FORBIDDEN_PORTFOLIO_SNAPSHOT_KEYS = new Set([
  'ownerName',
  'ownerPhone',
  'ownerEmail',
  'brokerName',
  'brokerPhone',
  'brokerEmail',
  'partnerName',
  'partnerPhone',
  'partnerEmail',
  'partnerAgencyName',
  'partnerProfileId',
  'listingParty',
  'listingPartyType',
  'listingPartyDisplayName',
  'contactAccessGranted',
  'privatePhone',
  'privateEmail',
  'internalNotes',
  'staffNotes',
  'clientNotes',
  'submitterCustomerId',
  'availabilityInternalNotes',
  'availabilityUpdatedByStaffId',
  'availabilityUpdatedByStaffName',
  'availabilityRecordId',
  'verifiedBy',
  'crmId',
  'agencyContactPhone',
  'passwordHash',
]);

/**
 * Additional editor-only, internal staff-only, and unnecessary client PII keys
 * that MUST NEVER be persisted inside frozen client-facing version snapshots
 * (`portfolioHeaderSnapshot`, `comparisonMatrixSnapshot`, `snapshotData`).
 */
export const FORBIDDEN_FROZEN_SNAPSHOT_KEYS = new Set([
  ...FORBIDDEN_PORTFOLIO_SNAPSHOT_KEYS,
  'availableMedia',
  'availableConfigurations',
  'curatedMediaIds',
  'ownerStaffId',
  'assignedStaffId',
  'createdByStaffId',
  'addedByStaffId',
  'priceOverrideByStaffId',
  'generatedByStaffId',
  'clientEmail',
  'clientPhone',
  'clientWhatsapp',
  'customerId',
  'sourceEnquiryId',
  'notes',
  'email',
  'phone',
  'whatsappNumber',
]);

export function assertZeroPrivatePiiInObject(value: unknown, path = 'snapshot'): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((entry, idx) => assertZeroPrivatePiiInObject(entry, `${path}[${idx}]`));
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    if (FORBIDDEN_PORTFOLIO_SNAPSHOT_KEYS.has(key)) {
      throw new Error(`Security invariant violation: forbidden PII field '${key}' present at ${path}.${key}`);
    }
    if (val && typeof val === 'object') {
      assertZeroPrivatePiiInObject(val, `${path}.${key}`);
    }
  }
}

export function assertCleanFrozenSnapshot(value: unknown, path = 'frozenSnapshot'): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((entry, idx) => assertCleanFrozenSnapshot(entry, `${path}[${idx}]`));
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    if (FORBIDDEN_FROZEN_SNAPSHOT_KEYS.has(key)) {
      throw new Error(
        `Security invariant violation: forbidden editor/internal/PII field '${key}' present at ${path}.${key}`
      );
    }
    if (val && typeof val === 'object') {
      assertCleanFrozenSnapshot(val, `${path}.${key}`);
    }
  }
}

/**
 * Sanitizes a failure reason before persisting in `portfolio_versions.failure_reason`
 * so credentials, connection URIs, storage secrets, emails, or phone numbers can never leak.
 */
export function sanitizeVersionFailureReason(raw: unknown): string {
  const fallback = 'Portfolio version generation failed due to an internal processing error.';
  if (typeof raw !== 'string') {
    if (raw instanceof Error && raw.message) {
      return sanitizeVersionFailureReason(raw.message);
    }
    return fallback;
  }

  let cleaned = raw
    // Strip control characters and collapse whitespace
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;

  // Redact database / HTTP / S3 / R2 URLs with credentials or private endpoints
  cleaned = cleaned.replace(/\b(?:postgres(?:ql)?|https?|s3|r2):\/\/[^\s'"<>]+/gi, '[REDACTED_URL]');
  // Redact key=value / bearer / token / secret patterns
  cleaned = cleaned.replace(
    /\b(secret|token|password|passwd|api[_-]?key|access[_-]?key|authorization|bearer|credential)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[REDACTED]'
  );
  // Redact long hex / base64-like tokens (>= 24 chars)
  cleaned = cleaned.replace(/\b[A-Za-z0-9+/=_-]{28,}\b/g, '[REDACTED_SECRET]');
  // Redact email addresses
  cleaned = cleaned.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  // Redact phone-like digit sequences (>= 8 digits with optional separators)
  cleaned = cleaned.replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, '[REDACTED_PHONE]');

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;

  const MAX_SAFE_REASON_LEN = 500;
  if (cleaned.length > MAX_SAFE_REASON_LEN) {
    cleaned = `${cleaned.slice(0, MAX_SAFE_REASON_LEN - 3).trimEnd()}...`;
  }
  return cleaned;
}

export interface CuratedMediaItemDto {
  id: string;
  url: string;
  category: string;
  mediaType: string;
  altText: string | null;
  caption: string | null;
  sortOrder: number;
  isFeatured: boolean;
  updatedAt?: string | null;
  version?: string | null;
}

export interface FrozenFloorPlanMediaDto {
  id: string;
  url: string;
  caption: string | null;
  altText: string | null;
  updatedAt?: string | null;
  version?: string | null;
}

export interface CuratedConfigurationOptionDto {
  id: string;
  name: string;
  bedroomCount: number | null;
  typology: string | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  price: number | null;
  priceBasis: string | null;
  priceOnRequest: boolean;
  effectivePricePerSqft: number | null;
  availability: string | null;
  floorPlans?: FrozenFloorPlanMediaDto[];
}

export type FrozenProjectConfigurationDto = CuratedConfigurationOptionDto;

export interface CuratedPropertySnapshotDto {
  itemType: PortfolioItemType;
  sourceId: string;
  slug: string | null;
  title: string;
  subtitle: string | null;
  description?: string | null;
  propertyType: string;
  typology: string | null;
  projectStatus: string | null;
  developerName: string | null;
  developerSlug: string | null;
  localityName: string | null;
  cityName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  configurationSummary: string | null;
  bedroomCount: number | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  areaSummary: string | null;
  areaBasis?: PortfolioAreaBasis | null;
  pricingUnit?: PortfolioPricingUnit;
  sourcePriceOnRequest: boolean;
  sourcePriceAmount: number | null;
  sourcePriceMaxAmount: number | null;
  sourcePriceLabel: string;
  sourcePriceBasis?: string | null;
  displayedPriceAmount: number | null;
  displayedPriceLabel: string;
  isPriceOverride: boolean;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
  priceOverrideNote: string | null;
  monthlyRentAmount?: number | null;
  maintenanceAmount: number | null;
  securityDepositAmount: number | null;
  possessionSummary: string | null;
  furnishing: string | null;
  furnishingDetails?: string[] | null;
  leaseDuration?: string | null;
  noticePeriod?: string | null;
  availabilityDate?: string | null;
  facing: string | null;
  floorCategory: string | null;
  bathroomCount: number | null;
  balconyCount: number | null;
  coveredParking: number | null;
  openParking: number | null;
  propertyAgeYears: number | null;
  totalFloors: number | null;
  projectArea?: string | null;
  towerCount?: number | null;
  totalUnits?: number | null;
  floors?: string | null;
  isCornerPlot: boolean | null;
  reraVerified: boolean;
  reraRegistrationNumber: string | null;
  brochureAvailable: boolean;
  brochureMediaId?: string | null;
  includeBrochureLink: boolean;
  amenities: Array<{ id: string; name: string; category: string }>;
  highlights: string[];
  media: CuratedMediaItemDto[];
  totalAvailablePhotoCount?: number | null;
  availableMedia?: CuratedMediaItemDto[];
  selectedConfiguration: CuratedConfigurationOptionDto | null;
  projectConfigurations?: FrozenProjectConfigurationDto[];
  availableConfigurations: CuratedConfigurationOptionDto[];
  canonicalPublicUrl: string;
}

/**
 * Strictly allowlisted client-facing frozen property snapshot persisted in
 * `portfolio_version_item_snapshots.snapshot_data`.
 * Deliberately excludes `availableMedia`, `availableConfigurations`, and all
 * editor-only, owner, partner, broker, and staff-only fields.
 */
export type FrozenPropertySnapshotDto = Omit<
  CuratedPropertySnapshotDto,
  'availableMedia' | 'availableConfigurations'
>;

function sanitizeFrozenConfigOption(
  cfg: CuratedConfigurationOptionDto
): FrozenProjectConfigurationDto {
  const floorPlans: FrozenFloorPlanMediaDto[] | undefined =
    Array.isArray(cfg.floorPlans) && cfg.floorPlans.length > 0
      ? cfg.floorPlans
          .filter((fp) => fp && typeof fp.id === 'string' && typeof fp.url === 'string' && fp.url.trim().length > 0)
          .map((fp) => ({
            id: fp.id,
            url: fp.url,
            caption: fp.caption ?? null,
            altText: fp.altText ?? null,
          }))
      : undefined;

  return {
    id: cfg.id,
    name: cfg.name,
    bedroomCount: cfg.bedroomCount ?? null,
    typology: cfg.typology ?? null,
    carpetArea: cfg.carpetArea ?? null,
    builtUpArea: cfg.builtUpArea ?? null,
    superBuiltUpArea: cfg.superBuiltUpArea ?? null,
    price: cfg.price ?? null,
    priceBasis: cfg.priceBasis ?? null,
    priceOnRequest: Boolean(cfg.priceOnRequest),
    effectivePricePerSqft: cfg.effectivePricePerSqft ?? null,
    availability: cfg.availability ?? null,
    ...(floorPlans ? { floorPlans } : {}),
  };
}

export function toFrozenPropertySnapshotDto(
  curated: CuratedPropertySnapshotDto
): FrozenPropertySnapshotDto {
  const selectedConfiguration: CuratedConfigurationOptionDto | null = curated.selectedConfiguration
    ? sanitizeFrozenConfigOption(curated.selectedConfiguration)
    : null;

  const sourceConfigs =
    Array.isArray(curated.projectConfigurations) && curated.projectConfigurations.length > 0
      ? curated.projectConfigurations
      : curated.itemType === 'PROJECT' &&
          Array.isArray(curated.availableConfigurations) &&
          curated.availableConfigurations.length > 0
        ? curated.availableConfigurations
        : [];
  const projectConfigurations =
    curated.itemType === 'PROJECT' && sourceConfigs.length > 0
      ? sourceConfigs.map(sanitizeFrozenConfigOption)
      : undefined;

  const totalAvailablePhotoCount =
    typeof curated.totalAvailablePhotoCount === 'number' &&
    Number.isFinite(curated.totalAvailablePhotoCount) &&
    curated.totalAvailablePhotoCount >= 0
      ? Math.floor(curated.totalAvailablePhotoCount)
      : Array.isArray(curated.availableMedia)
        ? curated.availableMedia.length
        : Array.isArray(curated.media)
          ? curated.media.length
          : null;

  const frozen: FrozenPropertySnapshotDto = {
    itemType: curated.itemType,
    sourceId: curated.sourceId,
    slug: curated.slug ?? null,
    title: curated.title,
    subtitle: curated.subtitle ?? null,
    ...(curated.description !== undefined ? { description: curated.description ?? null } : {}),
    propertyType: curated.propertyType,
    typology: curated.typology ?? null,
    projectStatus: curated.projectStatus ?? null,
    developerName: curated.developerName ?? null,
    developerSlug: curated.developerSlug ?? null,
    localityName: curated.localityName ?? null,
    cityName: curated.cityName ?? null,
    address: curated.address ?? null,
    latitude: curated.latitude ?? null,
    longitude: curated.longitude ?? null,
    configurationSummary: curated.configurationSummary ?? null,
    bedroomCount: curated.bedroomCount ?? null,
    carpetArea: curated.carpetArea ?? null,
    builtUpArea: curated.builtUpArea ?? null,
    superBuiltUpArea: curated.superBuiltUpArea ?? null,
    plotArea: curated.plotArea ?? null,
    areaSummary: curated.areaSummary ?? null,
    areaBasis: curated.areaBasis ?? null,
    pricingUnit: curated.pricingUnit ?? (curated.itemType === 'RENTAL_LISTING' ? 'MONTHLY_RENT' : 'TOTAL_PRICE'),
    sourcePriceOnRequest: Boolean(curated.sourcePriceOnRequest),
    sourcePriceAmount: curated.sourcePriceAmount ?? null,
    sourcePriceMaxAmount: curated.sourcePriceMaxAmount ?? null,
    sourcePriceLabel: curated.sourcePriceLabel,
    sourcePriceBasis: curated.sourcePriceBasis ?? null,
    displayedPriceAmount: curated.displayedPriceAmount ?? null,
    displayedPriceLabel: curated.displayedPriceLabel,
    isPriceOverride: Boolean(curated.isPriceOverride),
    priceOverrideAmount: curated.isPriceOverride ? (curated.priceOverrideAmount ?? curated.displayedPriceAmount ?? null) : null,
    priceOverrideLabel: curated.isPriceOverride ? (curated.priceOverrideLabel ?? curated.displayedPriceLabel) : null,
    priceOverrideNote: curated.isPriceOverride ? (curated.priceOverrideNote ?? null) : null,
    monthlyRentAmount: curated.itemType === 'RENTAL_LISTING' ? (curated.monthlyRentAmount ?? curated.sourcePriceAmount ?? null) : null,
    maintenanceAmount: curated.itemType === 'RENTAL_LISTING' ? (curated.maintenanceAmount ?? null) : null,
    securityDepositAmount: curated.itemType === 'RENTAL_LISTING' ? (curated.securityDepositAmount ?? null) : null,
    possessionSummary: curated.possessionSummary ?? null,
    furnishing: curated.furnishing ?? null,
    furnishingDetails:
      Array.isArray(curated.furnishingDetails) && curated.furnishingDetails.length > 0
        ? [...curated.furnishingDetails]
        : null,
    leaseDuration: curated.itemType === 'RENTAL_LISTING' ? (curated.leaseDuration ?? null) : null,
    noticePeriod: curated.itemType === 'RENTAL_LISTING' ? (curated.noticePeriod ?? null) : null,
    availabilityDate: curated.itemType === 'RENTAL_LISTING' ? (curated.availabilityDate ?? null) : null,
    facing: curated.facing ?? null,
    floorCategory: curated.floorCategory ?? null,
    bathroomCount: curated.bathroomCount ?? null,
    balconyCount: curated.balconyCount ?? null,
    coveredParking: curated.coveredParking ?? null,
    openParking: curated.openParking ?? null,
    propertyAgeYears: curated.propertyAgeYears ?? null,
    totalFloors: curated.totalFloors ?? null,
    projectArea: curated.projectArea ?? null,
    towerCount: curated.towerCount ?? null,
    totalUnits: curated.totalUnits ?? null,
    floors: curated.floors ?? null,
    isCornerPlot: curated.isCornerPlot ?? null,
    reraVerified: Boolean(curated.reraVerified),
    reraRegistrationNumber: curated.reraRegistrationNumber ?? null,
    brochureAvailable: Boolean(curated.brochureAvailable),
    ...(curated.brochureAvailable && curated.brochureMediaId
      ? { brochureMediaId: curated.brochureMediaId }
      : {}),
    includeBrochureLink: Boolean(curated.includeBrochureLink),
    amenities: (curated.amenities || []).map((a) => ({
      id: a.id,
      name: a.name,
      category: a.category,
    })),
    highlights: [...(curated.highlights || [])],
    media: (curated.media || []).map((m) => ({
      id: m.id,
      url: m.url,
      category: m.category,
      mediaType: m.mediaType,
      altText: m.altText ?? null,
      caption: m.caption ?? null,
      sortOrder: m.sortOrder,
      isFeatured: Boolean(m.isFeatured),
    })),
    ...(totalAvailablePhotoCount !== null ? { totalAvailablePhotoCount } : {}),
    selectedConfiguration,
    ...(projectConfigurations ? { projectConfigurations } : {}),
    canonicalPublicUrl: curated.canonicalPublicUrl,
  };

  assertCleanFrozenSnapshot(frozen, 'frozenPropertySnapshot');
  return frozen;
}

export interface PortfolioInventorySearchCandidateDto {
  itemType: PortfolioItemType;
  sourceId: string;
  slug: string | null;
  title: string;
  subtitle: string | null;
  propertyType: string;
  projectStatus: string | null;
  furnishing: string | null;
  developerName: string | null;
  localityName: string | null;
  cityName: string | null;
  bedroomCount: number | null;
  bhkSummary: string | null;
  areaSummary: string | null;
  sourcePriceOnRequest: boolean;
  sourcePriceAmount: number | null;
  sourcePriceMaxAmount: number | null;
  displayedPriceLabel: string;
  maintenanceAmount: number | null;
  securityDepositAmount: number | null;
  reraVerified: boolean;
  brochureAvailable: boolean;
  primaryPhotoUrl: string | null;
  eligiblePhotoCount: number;
  configurations: CuratedConfigurationOptionDto[];
  canonicalPublicUrl: string;
  alreadyInPortfolio: boolean;
  existingPortfolioItemId: string | null;
  briefMatch: {
    matchesBudget: boolean | null;
    matchesBedrooms: boolean | null;
    matchesLocation: boolean | null;
    matchesPropertyType: boolean | null;
    reasons: string[];
  };
}

export interface PortfolioInventorySearchResultDto {
  items: PortfolioInventorySearchCandidateDto[];
  total: number;
  page: number;
  limit: number;
  countsByCategory: {
    all: number;
    project: number;
    resale: number;
    rental: number;
  };
  availableLocations: Array<{
    slug: string;
    name: string;
  }>;
}

export interface PortfolioClientDto {
  id: string;
  customerId: string | null;
  sourceEnquiryId: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  city: string | null;
  requirementSummary: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  preferredBedrooms: number[] | null;
  preferredLocations: string[] | null;
  preferredPropertyTypes: string[] | null;
  transactionIntent: PortfolioTransactionIntent;
  notes: string | null;
  assignedStaffId: string | null;
  assignedStaffName?: string | null;
  createdByStaffId: string | null;
  createdByStaffName?: string | null;
  portfolioCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioItemDto {
  id: string;
  portfolioId: string;
  itemType: PortfolioItemType;
  projectId: string | null;
  resaleListingId: string | null;
  rentalListingId: string | null;
  projectConfigurationId: string | null;
  sortOrder: number;
  advisorRecommended: boolean;
  recommendationTier: PortfolioRecommendationTier | null;
  advisorNotes: string | null;
  curatedMediaIds: string[] | null;
  includeBrochureLink: boolean;
  priceOverrideAmount: number | null;
  priceOverrideLabel: string | null;
  priceOverrideNote: string | null;
  priceOverrideByStaffId: string | null;
  priceOverrideAt: string | null;
  addedByStaffId: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: CuratedPropertySnapshotDto | null;
  eligibilityWarning?: string | null;
}

export interface PortfolioVersionSummaryDto {
  id: string;
  portfolioId: string;
  versionNumber: number;
  versionStatus: PortfolioVersionStatus;
  itemCount: number;
  shareExpiryDays: number;
  brochureAccessExpiryDays: number;
  pdfFilename: string | null;
  pdfFileSizeBytes: number | null;
  pdfPageCount: number | null;
  templateVersion: string | null;
  generatorVersion: string | null;
  includeFloorPlanPages: boolean;
  failureReason: string | null;
  generationStartedAt: string | null;
  generationCompletedAt: string | null;
  supersededAt: string | null;
  generatedByStaffId: string | null;
  generatedByStaffName?: string | null;
  generatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioVersionDetailDto extends PortfolioVersionSummaryDto {
  portfolioHeaderSnapshot: PortfolioHeaderSnapshot;
  comparisonMatrixSnapshot: PortfolioComparisonMatrixRow[] | null;
  items: Array<{
    id: string;
    portfolioItemId: string | null;
    itemType: PortfolioItemType;
    projectId: string | null;
    resaleListingId: string | null;
    rentalListingId: string | null;
    projectConfigurationId: string | null;
    sortOrder: number;
    advisorRecommended: boolean;
    recommendationTier: PortfolioRecommendationTier | null;
    advisorNotes: string | null;
    includeBrochureLink: boolean;
    displayedPriceLabel: string;
    displayedPriceAmount: number | null;
    isPriceOverride: boolean;
    priceOverrideNote: string | null;
    canonicalPublicUrl: string;
    snapshotData: FrozenPropertySnapshotDto;
    createdAt: string;
  }>;
}

export interface PortfolioSummaryDto {
  id: string;
  portfolioCode: string;
  clientId: string;
  clientName?: string | null;
  title: string;
  subtitle: string | null;
  status: PortfolioStatus;
  ownerStaffId: string;
  ownerStaffName?: string | null;
  assignedStaffId: string | null;
  assignedStaffName?: string | null;
  itemCount: number;
  latestVersionNumber: number;
  showComparisonMatrix: boolean;
  defaultShareExpiryDays: number;
  defaultBrochureExpiryDays: number;
  lastGeneratedAt: string | null;
  lastSharedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioDetailDto extends PortfolioSummaryDto {
  advisorIntroNote: string | null;
  advisorNameOverride: string | null;
  advisorRoleOverride: string | null;
  advisorPhoneOverride: string | null;
  advisorWhatsappOverride: string | null;
  advisorEmailOverride: string | null;
  client: PortfolioClientDto | null;
  items: PortfolioItemDto[];
  versions: PortfolioVersionSummaryDto[];
}

export interface PortfolioSharingEventDto {
  id: string;
  portfolioId: string;
  versionId: string;
  shareChannel: PortfolioShareChannel;
  recipientName: string | null;
  recipientPhone: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revokedByStaffId: string | null;
  revokedByStaffName?: string | null;
  deliveryStatus: PortfolioShareDeliveryStatus;
  accessCount: number;
  lastAccessedAt: string | null;
  sharedByStaffId: string | null;
  sharedByStaffName?: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface PortfolioMetricsDto {
  totalPortfolios: number;
  draftCount: number;
  readyCount: number;
  sharedCount: number;
  archivedCount: number;
  activeClientCount: number;
  versionCount: number;
  sharingEventCount: number;
}

export const PORTFOLIO_HISTORY_CATEGORIES = ['PORTFOLIO', 'CLIENT', 'VERSION', 'SHARING'] as const;
export type PortfolioHistoryCategory = (typeof PORTFOLIO_HISTORY_CATEGORIES)[number];

export interface PortfolioHistoryEventDto {
  id: string;
  category: PortfolioHistoryCategory;
  eventType: string;
  title: string;
  summary: string;
  portfolioId: string | null;
  portfolioCode: string | null;
  portfolioTitle: string | null;
  clientId: string | null;
  clientName: string | null;
  versionId: string | null;
  versionNumber: number | null;
  actorStaffId: string | null;
  actorStaffName: string | null;
  actorRole: string | null;
  occurredAt: string;
}

export interface PortfolioDetailHistoryDto {
  portfolioId: string;
  versions: PortfolioVersionSummaryDto[];
  sharingEvents: PortfolioSharingEventDto[];
  events: PortfolioHistoryEventDto[];
}

export function toPortfolioClientDto(
  client: PortfolioClient,
  extras?: {
    assignedStaffName?: string | null;
    createdByStaffName?: string | null;
    portfolioCount?: number;
  }
): PortfolioClientDto {
  return {
    id: client.id,
    customerId: client.customerId,
    sourceEnquiryId: client.sourceEnquiryId,
    fullName: client.fullName,
    email: client.email,
    phone: client.phone,
    whatsappNumber: client.whatsappNumber,
    city: client.city,
    requirementSummary: client.requirementSummary,
    budgetMin: client.budgetMin,
    budgetMax: client.budgetMax,
    preferredBedrooms: client.preferredBedrooms,
    preferredLocations: client.preferredLocations,
    preferredPropertyTypes: client.preferredPropertyTypes,
    transactionIntent: client.transactionIntent,
    notes: client.notes,
    assignedStaffId: client.assignedStaffId,
    ...(extras?.assignedStaffName !== undefined ? { assignedStaffName: extras.assignedStaffName } : {}),
    createdByStaffId: client.createdByStaffId,
    ...(extras?.createdByStaffName !== undefined ? { createdByStaffName: extras.createdByStaffName } : {}),
    ...(extras?.portfolioCount !== undefined ? { portfolioCount: extras.portfolioCount } : {}),
    createdAt: client.createdAt.toISOString(),
    updatedAt: client.updatedAt.toISOString(),
  };
}

export function toPortfolioItemDto(
  item: PortfolioPropertyItem,
  extras?: {
    preview?: CuratedPropertySnapshotDto | null;
    eligibilityWarning?: string | null;
  }
): PortfolioItemDto {
  if (extras?.preview) {
    assertZeroPrivatePiiInObject(extras.preview, 'portfolioItem.preview');
  }
  return {
    id: item.id,
    portfolioId: item.portfolioId,
    itemType: item.itemType,
    projectId: item.projectId,
    resaleListingId: item.resaleListingId,
    rentalListingId: item.rentalListingId,
    projectConfigurationId: item.projectConfigurationId,
    sortOrder: item.sortOrder,
    advisorRecommended: item.advisorRecommended,
    recommendationTier: item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null),
    advisorNotes: item.advisorNotes,
    curatedMediaIds: item.curatedMediaIds,
    includeBrochureLink: item.includeBrochureLink,
    priceOverrideAmount: item.priceOverrideAmount,
    priceOverrideLabel: item.priceOverrideLabel,
    priceOverrideNote: item.priceOverrideNote,
    priceOverrideByStaffId: item.priceOverrideByStaffId,
    priceOverrideAt: item.priceOverrideAt ? item.priceOverrideAt.toISOString() : null,
    addedByStaffId: item.addedByStaffId,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    ...(extras?.preview !== undefined ? { preview: extras.preview } : {}),
    ...(extras?.eligibilityWarning !== undefined ? { eligibilityWarning: extras.eligibilityWarning } : {}),
  };
}

export function toPortfolioVersionSummaryDto(
  version: PortfolioVersion,
  extras?: { generatedByStaffName?: string | null }
): PortfolioVersionSummaryDto {
  return {
    id: version.id,
    portfolioId: version.portfolioId,
    versionNumber: version.versionNumber,
    versionStatus: version.versionStatus,
    itemCount: version.itemCount,
    shareExpiryDays: version.shareExpiryDays,
    brochureAccessExpiryDays: version.brochureAccessExpiryDays,
    pdfFilename: version.pdfFilename,
    pdfFileSizeBytes: version.pdfFileSizeBytes,
    pdfPageCount: version.pdfPageCount,
    templateVersion: version.templateVersion ?? null,
    generatorVersion: version.generatorVersion ?? null,
    includeFloorPlanPages: Boolean(version.portfolioHeaderSnapshot?.includeFloorPlanPages),
    failureReason: version.failureReason ?? null,
    generationStartedAt: version.generationStartedAt ? version.generationStartedAt.toISOString() : null,
    generationCompletedAt: version.generationCompletedAt ? version.generationCompletedAt.toISOString() : null,
    supersededAt: version.supersededAt ? version.supersededAt.toISOString() : null,
    generatedByStaffId: version.generatedByStaffId,
    ...(extras?.generatedByStaffName !== undefined
      ? { generatedByStaffName: extras.generatedByStaffName }
      : {}),
    generatedAt: version.generatedAt.toISOString(),
    createdAt: version.createdAt.toISOString(),
    updatedAt: (version.updatedAt ?? version.createdAt).toISOString(),
  };
}

export function toPortfolioVersionItemSnapshotDto(
  row: PortfolioVersionItemSnapshot
): PortfolioVersionDetailDto['items'][number] {
  assertCleanFrozenSnapshot(row.snapshotData, 'versionItemSnapshot.snapshotData');
  return {
    id: row.id,
    portfolioItemId: row.portfolioItemId,
    itemType: row.itemType,
    projectId: row.projectId,
    resaleListingId: row.resaleListingId,
    rentalListingId: row.rentalListingId,
    projectConfigurationId: row.projectConfigurationId,
    sortOrder: row.sortOrder,
    advisorRecommended: row.advisorRecommended,
    recommendationTier: row.recommendationTier ?? (row.advisorRecommended ? 'BEST_MATCH' : null),
    advisorNotes: row.advisorNotes,
    includeBrochureLink: row.includeBrochureLink,
    displayedPriceLabel: row.displayedPriceLabel,
    displayedPriceAmount: row.displayedPriceAmount,
    isPriceOverride: row.isPriceOverride,
    priceOverrideNote: row.priceOverrideNote,
    canonicalPublicUrl: row.canonicalPublicUrl,
    snapshotData: row.snapshotData as unknown as FrozenPropertySnapshotDto,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toPortfolioSummaryDto(
  portfolio: PropertyPortfolio,
  extras?: {
    itemCount?: number;
    clientName?: string | null;
    ownerStaffName?: string | null;
    assignedStaffName?: string | null;
  }
): PortfolioSummaryDto {
  return {
    id: portfolio.id,
    portfolioCode: portfolio.portfolioCode,
    clientId: portfolio.clientId,
    ...(extras?.clientName !== undefined ? { clientName: extras.clientName } : {}),
    title: portfolio.title,
    subtitle: portfolio.subtitle,
    status: portfolio.status,
    ownerStaffId: portfolio.ownerStaffId,
    ...(extras?.ownerStaffName !== undefined ? { ownerStaffName: extras.ownerStaffName } : {}),
    assignedStaffId: portfolio.assignedStaffId,
    ...(extras?.assignedStaffName !== undefined ? { assignedStaffName: extras.assignedStaffName } : {}),
    itemCount: extras?.itemCount ?? 0,
    latestVersionNumber: portfolio.latestVersionNumber,
    showComparisonMatrix: portfolio.showComparisonMatrix,
    defaultShareExpiryDays: portfolio.defaultShareExpiryDays,
    defaultBrochureExpiryDays: portfolio.defaultBrochureExpiryDays,
    lastGeneratedAt: portfolio.lastGeneratedAt ? portfolio.lastGeneratedAt.toISOString() : null,
    lastSharedAt: portfolio.lastSharedAt ? portfolio.lastSharedAt.toISOString() : null,
    archivedAt: portfolio.archivedAt ? portfolio.archivedAt.toISOString() : null,
    createdAt: portfolio.createdAt.toISOString(),
    updatedAt: portfolio.updatedAt.toISOString(),
  };
}

export function toPortfolioSharingEventDto(
  event: PortfolioSharingEvent,
  extras?: { sharedByStaffName?: string | null; revokedByStaffName?: string | null }
): PortfolioSharingEventDto {
  return {
    id: event.id,
    portfolioId: event.portfolioId,
    versionId: event.versionId,
    shareChannel: event.shareChannel,
    recipientName: event.recipientName,
    recipientPhone: event.recipientPhone,
    expiresAt: event.expiresAt.toISOString(),
    revokedAt: event.revokedAt ? event.revokedAt.toISOString() : null,
    revokedByStaffId: event.revokedByStaffId,
    ...(extras?.revokedByStaffName !== undefined ? { revokedByStaffName: extras.revokedByStaffName } : {}),
    deliveryStatus: event.deliveryStatus,
    accessCount: event.accessCount,
    lastAccessedAt: event.lastAccessedAt ? event.lastAccessedAt.toISOString() : null,
    sharedByStaffId: event.sharedByStaffId,
    ...(extras?.sharedByStaffName !== undefined ? { sharedByStaffName: extras.sharedByStaffName } : {}),
    metadata: event.metadata,
    createdAt: event.createdAt.toISOString(),
  };
}
