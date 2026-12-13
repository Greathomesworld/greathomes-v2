import type { PropertyType } from '../../projects/entities';

export const MAX_PORTFOLIO_ITEMS = 12;
export const DEFAULT_PORTFOLIO_SHARE_EXPIRY_DAYS = 30;
export const DEFAULT_BROCHURE_ACCESS_EXPIRY_DAYS = 30;
export const MAX_SHARE_EXPIRY_DAYS = 365;

export const PORTFOLIO_TRANSACTION_INTENTS = ['BUY', 'RENT', 'INVEST', 'BOTH'] as const;
export type PortfolioTransactionIntent = (typeof PORTFOLIO_TRANSACTION_INTENTS)[number];

export const PORTFOLIO_STATUSES = ['DRAFT', 'READY', 'SHARED', 'ARCHIVED'] as const;
export type PortfolioStatus = (typeof PORTFOLIO_STATUSES)[number];

export const PORTFOLIO_ITEM_TYPES = ['PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING'] as const;
export type PortfolioItemType = (typeof PORTFOLIO_ITEM_TYPES)[number];

export const PORTFOLIO_RECOMMENDATION_TIERS = ['BEST_MATCH', 'ALTERNATIVE'] as const;
export type PortfolioRecommendationTier = (typeof PORTFOLIO_RECOMMENDATION_TIERS)[number];

export const PORTFOLIO_VERSION_STATUSES = ['GENERATING', 'READY', 'FAILED', 'SUPERSEDED'] as const;
export type PortfolioVersionStatus = (typeof PORTFOLIO_VERSION_STATUSES)[number];

export const PORTFOLIO_SHARE_CHANNELS = ['LINK', 'WHATSAPP_MVP', 'EMAIL', 'DIRECT_DOWNLOAD'] as const;
export type PortfolioShareChannel = (typeof PORTFOLIO_SHARE_CHANNELS)[number];

export const PORTFOLIO_SHARE_DELIVERY_STATUSES = ['PREPARED', 'SENT', 'ACTIVE', 'EXPIRED', 'REVOKED'] as const;
export type PortfolioShareDeliveryStatus = (typeof PORTFOLIO_SHARE_DELIVERY_STATUSES)[number];

export interface PortfolioClient {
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
  preferredPropertyTypes: PropertyType[] | null;
  transactionIntent: PortfolioTransactionIntent;
  notes: string | null;
  assignedStaffId: string | null;
  createdByStaffId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PropertyPortfolio {
  id: string;
  portfolioCode: string;
  clientId: string;
  title: string;
  subtitle: string | null;
  advisorIntroNote: string | null;
  status: PortfolioStatus;
  ownerStaffId: string;
  assignedStaffId: string | null;
  advisorNameOverride: string | null;
  advisorRoleOverride: string | null;
  advisorPhoneOverride: string | null;
  advisorWhatsappOverride: string | null;
  advisorEmailOverride: string | null;
  showComparisonMatrix: boolean;
  defaultShareExpiryDays: number;
  defaultBrochureExpiryDays: number;
  latestVersionNumber: number;
  lastGeneratedAt: Date | null;
  lastSharedAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PortfolioPropertyItem {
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
  priceOverrideAt: Date | null;
  addedByStaffId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const PORTFOLIO_COMPARISON_CATEGORIES = ['PROJECT', 'RESALE', 'RENTAL'] as const;
export type PortfolioComparisonCategory = (typeof PORTFOLIO_COMPARISON_CATEGORIES)[number];

export const PORTFOLIO_PRICING_UNITS = ['TOTAL_PRICE', 'MONTHLY_RENT'] as const;
export type PortfolioPricingUnit = (typeof PORTFOLIO_PRICING_UNITS)[number];

export const PORTFOLIO_AREA_BASES = [
  'PLOT',
  'CARPET',
  'SUPER_BUILT_UP',
  'BUILT_UP',
  'PROJECT_AREA',
] as const;
export type PortfolioAreaBasis = (typeof PORTFOLIO_AREA_BASES)[number];

export const ALLOWED_PORTFOLIO_VERSION_TRANSITIONS: Record<
  PortfolioVersionStatus,
  readonly PortfolioVersionStatus[]
> = {
  GENERATING: ['READY', 'FAILED'],
  READY: ['SUPERSEDED'],
  FAILED: [],
  SUPERSEDED: [],
};

export function isValidPortfolioVersionTransition(
  from: PortfolioVersionStatus,
  to: PortfolioVersionStatus
): boolean {
  const allowed = ALLOWED_PORTFOLIO_VERSION_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function assertValidPortfolioVersionTransition(
  from: PortfolioVersionStatus,
  to: PortfolioVersionStatus
): void {
  if (!isValidPortfolioVersionTransition(from, to)) {
    throw new PortfolioConflictError(
      `Invalid portfolio version lifecycle transition: cannot transition from '${from}' to '${to}'.`,
      {
        code: 'INVALID_VERSION_STATE_TRANSITION',
        details: { fromStatus: from, toStatus: to },
      }
    );
  }
}

export interface PortfolioHeaderSnapshot {
  portfolioId: string;
  portfolioCode: string;
  title: string;
  subtitle: string | null;
  advisorIntroNote: string | null;
  clientName: string;
  clientCity: string | null;
  clientTransactionIntent: PortfolioTransactionIntent;
  clientRequirementSummary: string | null;
  clientBudgetMin: number | null;
  clientBudgetMax: number | null;
  clientPreferredBedrooms?: number[] | null;
  clientPreferredLocations?: string[] | null;
  clientPreferredPropertyTypes?: PropertyType[] | null;
  advisorName: string | null;
  advisorRole: string | null;
  advisorPhone: string | null;
  advisorWhatsapp: string | null;
  advisorEmail: string | null;
  showComparisonMatrix: boolean;
  includeFloorPlanPages?: boolean;
  generatedAtIso: string;
}

export interface PortfolioComparisonMatrixRow {
  sortOrder: number;
  itemId: string;
  itemType: PortfolioItemType;
  comparisonCategory?: PortfolioComparisonCategory;
  pricingUnit?: PortfolioPricingUnit;
  title: string;
  projectName?: string | null;
  locality: string | null;
  city: string | null;
  propertyType: string;
  configurationSummary: string | null;
  selectedConfigurationName?: string | null;
  bedroomCount?: number | null;
  areaSummary: string | null;
  areaBasis?: PortfolioAreaBasis | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
  sourcePriceOnRequest?: boolean;
  sourcePriceAmount?: number | null;
  sourcePriceMaxAmount?: number | null;
  sourcePriceLabel?: string;
  sourcePriceBasis?: string | null;
  displayedPriceLabel: string;
  displayedPriceAmount: number | null;
  isPriceOverride: boolean;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
  priceOverrideNote?: string | null;
  monthlyRentAmount?: number | null;
  maintenanceAmount?: number | null;
  securityDepositAmount?: number | null;
  furnishing?: string | null;
  furnishingDetails?: string[] | null;
  possessionSummary: string | null;
  reraVerified: boolean;
  advisorRecommended: boolean;
  recommendationTier: PortfolioRecommendationTier | null;
}

export interface PortfolioVersion {
  id: string;
  portfolioId: string;
  versionNumber: number;
  versionStatus: PortfolioVersionStatus;
  itemCount: number;
  portfolioHeaderSnapshot: PortfolioHeaderSnapshot;
  comparisonMatrixSnapshot: PortfolioComparisonMatrixRow[] | null;
  pdfStorageProvider: string | null;
  pdfStorageKey: string | null;
  pdfFilename: string | null;
  pdfFileSizeBytes: number | null;
  pdfPageCount: number | null;
  pdfChecksumSha256: string | null;
  templateVersion: string | null;
  generatorVersion: string | null;
  failureReason: string | null;
  generationStartedAt: Date | null;
  generationCompletedAt: Date | null;
  supersededAt: Date | null;
  shareExpiryDays: number;
  brochureAccessExpiryDays: number;
  generatedByStaffId: string | null;
  generatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface PortfolioVersionItemSnapshot {
  id: string;
  versionId: string;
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
  snapshotData: Record<string, unknown>;
  createdAt: Date;
}

export interface PortfolioSharingEvent {
  id: string;
  portfolioId: string;
  versionId: string;
  shareChannel: PortfolioShareChannel;
  recipientName: string | null;
  recipientPhone: string | null;
  shareTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedByStaffId: string | null;
  deliveryStatus: PortfolioShareDeliveryStatus;
  accessCount: number;
  lastAccessedAt: Date | null;
  sharedByStaffId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export class PortfolioValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'PortfolioValidationError';
  }
}

export class PortfolioNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'PortfolioNotFoundError';
  }
}

export class PortfolioForbiddenError extends Error {
  readonly statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'PortfolioForbiddenError';
  }
}

export class PortfolioConflictError extends Error {
  readonly statusCode = 409;
  readonly code?: string;
  readonly details?: Record<string, unknown>;
  constructor(
    message: string,
    options?: { code?: string; details?: Record<string, unknown> }
  ) {
    super(message);
    this.name = 'PortfolioConflictError';
    this.code = options?.code;
    this.details = options?.details;
  }
}

export class PortfolioLimitExceededError extends Error {
  readonly statusCode = 422;
  constructor(message = `A property portfolio cannot exceed ${MAX_PORTFOLIO_ITEMS} properties.`) {
    super(message);
    this.name = 'PortfolioLimitExceededError';
  }
}

export class PortfolioInventoryIneligibleError extends Error {
  readonly statusCode = 422;
  constructor(message: string) {
    super(message);
    this.name = 'PortfolioInventoryIneligibleError';
  }
}
