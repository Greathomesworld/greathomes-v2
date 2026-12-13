import { getDb } from '../../db/client.ts';
import {
  propertySubmissions,
  propertySubmissionReviews,
  partnerAttestations,
  customerPartnerProfiles,
  mediaAssets,
  resaleListings,
  resaleListingMedia,
  resaleListingAmenities,
  resaleListingFurnishings,
  rentalListings,
  rentalListingMedia,
  rentalListingAmenities,
  rentalListingFurnishings,
  furnishingItems,
  customers,
  amenities,
  projects,
  projectConfigurations,
  locations,
  propertySubmissionDuplicateFlags,
  propertySubmissionChangeRequests,
} from '../../db/schema.ts';
import { resaleListingRepository } from '../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../projects/repositories/rentalRepository.ts';
import { furnishingRepository } from '../../infrastructure/repositories/furnishingProvider.ts';
import type { FurnishingItem } from '../furnishings/entities.ts';
import type { FurnishingCategory, FurnishingUnit } from '../furnishings/furnishingTaxonomy.ts';
import { resaleListingService } from '../projects/services/resaleService.ts';
import { rentalListingService } from '../projects/services/rentalService.ts';
import { generateNewListingSlug } from '../projects/services/listingSlugGenerator.ts';
import {
  formatBhkLabel,
  mapProjectPropertyTypeToDefaultTypology,
  serializeBhkForDb,
} from '../projects/typology.ts';
import {
  amenityRepository,
  projectConfigurationRepository,
  projectRepository,
} from '../../infrastructure/repositories/projectProvider.ts';
import { locationRepository } from '../../infrastructure/repositories/locationProvider.ts';
import { auditService } from '../audit/auditService.ts';
import type { AuditAction } from '../audit/auditActions.ts';
import { notificationService } from '../customer/services/notificationService.ts';
import type { NotificationType } from '../customer/entities.ts';
import { customerRepository } from '../customer/repositories/index.ts';
import {
  detectAndRecordDuplicates,
  type DuplicateFlagRecord,
  type DuplicateResolutionStatus,
} from './duplicateDetection.ts';
import {
  registerMemorySubmissionSyncBridge,
  planSubmissionSyncFromListingLifecycle,
  detectSubmissionListingStatusMismatch,
  describeListingStatusForSubmitter,
  type StatusConsistencyCheck,
} from './lifecycleSync.ts';
import { revalidatePath } from 'next/cache';
import { eq, and, or, asc, desc, inArray, isNull, sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { normalizeMediaPublicUrl } from '../../lib/mediaUtils.ts';
import {
  PersistenceUnavailableError,
  isPersistenceUnavailableError,
} from '../../lib/persistenceGuard.ts';
import {
  CANONICAL_RESIDENTIAL_AMENITIES,
  getCanonicalDeclarationForSource,
  ListingSource,
  ListingType,
  MAX_SUBMISSION_PHOTOS,
  mergeSubmissionPayloads,
  SubmissionPhotoItem,
} from './validation.ts';
import {
  getEquivalentAmenitySlugs,
  normalizeAmenityCategory,
  normalizeAmenitySlug,
  resolveCanonicalAmenitySlug,
} from '../amenities/amenityTaxonomy.ts';
import {
  mapSubmissionToListingInput,
  SubmissionMappingError,
} from './mapSubmissionToListingInput.ts';
import {
  computePayloadFieldDiff,
  reconcileCuratedPayloadOnResubmission,
  resolveEffectiveSubmissionPayload,
} from './payloadPrecedence.ts';
import {
  type SuperAdminExceptionInput,
  MIN_EXCEPTION_REASON_LENGTH,
  isValidUuid,
  validateCanonicalBathroomCount,
} from '../properties/canonicalContract.ts';
import { hasCapability, type StaffCapability } from '../auth/capabilityModel.ts';
import type { StaffRole } from '../auth/roles.ts';

function assertRepoStaffCapability(actorRole: string, capability: StaffCapability): void {
  if (capability === 'submission.override' && actorRole !== 'SUPER_ADMIN') {
    throw new PropertySubmissionDomainError(
      `Forbidden: role '${actorRole}' lacks capability '${capability}'.`,
      403
    );
  }
  if (!hasCapability(actorRole as StaffRole, capability)) {
    throw new PropertySubmissionDomainError(
      `Forbidden: role '${actorRole}' lacks capability '${capability}'.`,
      403
    );
  }
}

export interface CreateSubmissionInput {
  submitterCustomerId: string;
  listingType: ListingType;
  listingSource: ListingSource;
  payload?: Record<string, unknown>;
}

export interface SubmissionRecord {
  id: string;
  submitterCustomerId: string;
  listingType: string;
  listingSource: string;
  submissionStatus: string;
  resaleListingId?: string | null;
  rentalListingId?: string | null;
  assignedReviewerId?: string | null;
  payload: unknown;
  originalPayload?: unknown;
  curatedPayload?: unknown;
  reviewChecklist?: unknown;
  contactConfirmed?: boolean;
  version?: number;
  submittedAt?: Date | null;
  reviewedAt?: Date | null;
  approvedAt?: Date | null;
  publishedAt?: Date | null;
  publishedByStaffId?: string | null;
  deactivatedAt?: Date | null;
  deactivatedByStaffId?: string | null;
  overrideReason?: string | null;
  overrideByStaffId?: string | null;
  overrideAt?: Date | null;
  withdrawnAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubmissionReviewRecord {
  id: string;
  submissionId: string;
  staffUserId?: string | null;
  eventType: string;
  previousStatus?: string | null;
  newStatus: string;
  internalNote?: string | null;
  submitterFeedback?: string | null;
  metadata?: unknown;
  createdAt: Date;
}

export interface PartnerAttestationRecord {
  id: string;
  submissionId: string;
  partnerCustomerId: string;
  attestationVersion: string;
  declarationText: string;
  acceptedAt: Date;
}

export interface SubmissionChangeRequestRecord {
  id: string;
  submissionId: string;
  customerId: string;
  requestType: 'CORRECTION' | 'REMOVAL';
  reason: string;
  requestedChanges: Record<string, unknown> | null;
  status: 'PENDING' | 'APPROVED' | 'APPLIED' | 'REJECTED';
  staffResponse: string | null;
  resolvedByStaffId: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubmissionMediaAssetRecord {
  id: string;
  entityType: 'SUBMISSION';
  entityId: string;
  filename: string;
  mimeType: string;
  category: string;
  mediaType: 'IMAGE';
  width: number;
  height: number;
  fileSizeBytes: number;
  storageProvider: 'local' | 's3';
  storageKey: string;
  url: string;
  originalUrl: string;
  thumbnailUrl?: string | null;
  webpUrl?: string | null;
  watermarkedUrl?: string | null;
  watermarkApplied: boolean;
  caption?: string | null;
  sortOrder: number;
  isFeatured: boolean;
  processingStatus: string;
  variants?: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddSubmissionMediaInput {
  id: string;
  filename: string;
  mimeType: string;
  category: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  storageProvider: 'local' | 's3';
  storageKey: string;
  url: string;
  originalUrl: string;
  thumbnailUrl?: string | null;
  webpUrl?: string | null;
  watermarkedUrl?: string | null;
  watermarkApplied: boolean;
  caption?: string | null;
  variants?: Record<string, unknown> | null;
}

export interface UpdateSubmissionMediaInput {
  isFeatured?: boolean;
  category?: string;
  caption?: string | null;
}

export interface PartnerEligibilityStatus {
  customerId: string;
  isPartner: boolean;
  status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'REVOKED' | 'NONE';
  eligible: boolean;
  message: string;
}

export interface CustomerVisibleReviewEvent {
  id: string;
  submissionId: string;
  eventType: string;
  previousStatus: string | null;
  newStatus: string;
  submitterFeedback: string | null;
  createdAt: string;
}

export type SubmissionActivityEventType =
  | 'DRAFT_CREATED'
  | 'DRAFT_UPDATED'
  | 'SUBMITTED'
  | 'RESUBMITTED'
  | 'UNDER_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'CURATED_EDITED'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'DEACTIVATED'
  | 'REACTIVATED'
  | 'OVERRIDDEN'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'CHANGE_REQUEST_SUBMITTED'
  | 'CHANGE_REQUEST_RESOLVED';

export interface SubmissionActivityItem {
  id: string;
  eventType: SubmissionActivityEventType;
  label: string;
  description: string;
  previousStatus: string | null;
  newStatus: string;
  submitterFeedback: string | null;
  timestamp: string;
}

export interface CustomerSubmissionPermissions {
  canEdit: boolean;
  canResubmit: boolean;
  canWithdraw: boolean;
  canDeleteDraft: boolean;
  canRequestCorrection: boolean;
  canRequestRemoval: boolean;
  isReadOnly: boolean;
}

export interface DeleteDraftResult {
  deleted: true;
  submissionId: string;
  deletedMediaCount: number;
  deletedDuplicateFlagsCount: number;
  deletedChangeRequestsCount: number;
  unreferencedMediaAssets: Array<{
    id: string;
    storageProvider: 'local' | 's3';
    storageKey: string;
  }>;
  preservedSharedMediaCount: number;
}

export interface LiveLinkedListingSnapshot {
  listingId: string;
  listingType: 'RESALE' | 'RENTAL';
  slug?: string | null;
  lifecycleStatus?: string | null;
  verificationStatus?: string | null;
  propertyType?: string | null;
  typology?: string | null;
  bedroomCount?: number | null;
  configuration?: string | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
  askingPrice?: number | null;
  monthlyRent?: number | null;
  maintenance?: number | null;
  securityDeposit?: number | null;
  projectId?: string | null;
  projectName?: string | null;
  locationId?: string | null;
  locationName?: string | null;
  customLocalityDisplay?: string | null;
  customProjectDisplay?: string | null;
  coverPhotoUrl?: string | null;
  photoCount?: number | null;
  description?: string | null;
}

export interface CustomerSubmissionSummary {
  id: string;
  referenceId: string;
  submitterCustomerId: string;
  listingType: 'RESALE' | 'RENTAL';
  listingSource: 'OWNER' | 'PARTNER';
  propertyType: 'APARTMENT' | 'INDEPENDENT_HOUSE' | 'PLOT' | null;
  submissionStatus: string;
  statusLabel: string;
  title: string;
  city: string;
  locality: string | null;
  locationId: string | null;
  projectId: string | null;
  projectName: string | null;
  configuration: string | null;
  bedroomCount?: number | null;
  typology?: string | null;
  carpetArea?: number | null;
  plotArea?: number | null;
  priceLabel: string | null;
  coverPhotoUrl: string | null;
  photoCount: number;
  version: number;
  resaleListingId: string | null;
  rentalListingId: string | null;
  publishedListingSlug?: string | null;
  linkedListingStatus?: {
    lifecycleStatus: string | null;
    verificationStatus: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  deactivatedAt: string | null;
  withdrawnAt: string | null;
  lastActivityAt: string;
  latestFeedback: CustomerVisibleReviewEvent | null;
  activityTimeline: SubmissionActivityItem[];
  permissions: CustomerSubmissionPermissions;
  nextAction: string;
  payload: Record<string, unknown>;
}

export interface CustomerSubmissionDetail extends CustomerSubmissionSummary {
  submission: SubmissionRecord;
  photos: SubmissionPhotoItem[];
  reviews: CustomerVisibleReviewEvent[];
  changeRequests?: Array<{
    id: string;
    requestType: 'CORRECTION' | 'REMOVAL';
    reason: string;
    requestedChanges: Record<string, unknown> | null;
    status: string;
    staffResponse: string | null;
    resolvedAt: string | null;
    createdAt: string;
  }>;
}

export type CustomerSubmissionStatusFilter =
  | 'ALL'
  | 'DRAFT'
  | 'SUBMITTED_OR_REVIEW'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'DEACTIVATED'
  | 'WITHDRAWN_OR_CLOSED'
  | 'WITHDRAWN'
  | 'REJECTED';

export interface ListCustomerSubmissionsOptions {
  status?: string;
  page?: number;
  limit?: number;
  compact?: boolean;
}

export interface PaginatedCustomerSubmissionsResult {
  items: CustomerSubmissionSummary[];
  submissions: SubmissionRecord[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  countsByStatus: {
    ALL: number;
    DRAFT: number;
    SUBMITTED_OR_REVIEW: number;
    CHANGES_REQUESTED: number;
    APPROVED: number;
    PUBLISHED: number;
    DEACTIVATED: number;
    WITHDRAWN_OR_CLOSED: number;
  };
}

export class PropertySubmissionPersistenceError extends PersistenceUnavailableError {
  constructor(
    message: string = 'Property submission service is temporarily unavailable. Please try again later.'
  ) {
    super(message);
    this.name = 'PropertySubmissionPersistenceError';
  }
}

export class PropertySubmissionDomainError extends Error {
  public readonly statusCode: number;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    statusCode: number = 400,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = 'PropertySubmissionDomainError';
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
}

export { isPersistenceUnavailableError };

type DbClient = NonNullable<ReturnType<typeof getDb>>;

type PropertySubmissionInsertRow = typeof propertySubmissions.$inferInsert &
  Partial<typeof propertySubmissions.$inferSelect>;
type PropertySubmissionUpdateRow = Partial<typeof propertySubmissions.$inferSelect>;
type PropertySubmissionReviewInsertRow = typeof propertySubmissionReviews.$inferInsert &
  Partial<typeof propertySubmissionReviews.$inferSelect>;
type PartnerAttestationInsertRow = typeof partnerAttestations.$inferInsert &
  Partial<typeof partnerAttestations.$inferSelect>;
type MediaAssetInsertRow = typeof mediaAssets.$inferInsert &
  Partial<typeof mediaAssets.$inferSelect>;
type MediaAssetUpdateRow = Partial<typeof mediaAssets.$inferSelect>;
type RentalListingInsertRow = typeof rentalListings.$inferInsert &
  Partial<typeof rentalListings.$inferSelect>;
type ResaleListingInsertRow = typeof resaleListings.$inferInsert &
  Partial<typeof resaleListings.$inferSelect>;
type DuplicateFlagUpdateRow = Partial<typeof propertySubmissionDuplicateFlags.$inferSelect>;
type ChangeRequestInsertRow = typeof propertySubmissionChangeRequests.$inferInsert &
  Partial<typeof propertySubmissionChangeRequests.$inferSelect>;
type ChangeRequestUpdateRow = Partial<typeof propertySubmissionChangeRequests.$inferSelect>;

const SUBMITTABLE_STATUSES: readonly string[] = ['DRAFT', 'CHANGES_REQUESTED'];
const WITHDRAWABLE_STATUSES: readonly string[] = ['SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED'];

export interface PropertySubmissionRepositoryOptions {
  allowTestMemoryPersistence?: boolean;
  dbResolver?: () => ReturnType<typeof getDb>;
}

const memorySubmissions = new Map<string, SubmissionRecord>();
const memoryReviews = new Map<string, SubmissionReviewRecord[]>();
const memoryAttestations = new Map<string, PartnerAttestationRecord[]>();
const memoryPartnerProfiles = new Map<string, { id: string; customerId: string; status: string }>();
const memorySubmissionMedia = new Map<string, SubmissionMediaAssetRecord[]>();
const memoryDuplicateFlags = new Map<string, DuplicateFlagRecord[]>();
const memoryChangeRequests = new Map<string, SubmissionChangeRequestRecord[]>();
const memoryCustomerAccounts = new Map<
  string,
  { id: string; name?: string | null; phone?: string | null; email?: string | null; accountType?: string | null }
>();
const memorySubmissionLocks = new Map<string, Promise<void>>();

function safeRevalidateListingPaths(paths: string[]) {
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Non-Next execution context (CLI verification scripts/unit tests)
    }
  }
}

async function safeAuditRecord(
  staffId: string | null,
  actorRole: string,
  action: AuditAction,
  resourceId: string,
  resourceLabel?: string | null,
  before?: unknown,
  after?: unknown,
  metadata?: Record<string, unknown>
) {
  try {
    await auditService.record(
      null,
      { id: staffId, role: actorRole },
      {
        action,
        resourceType: 'PROPERTY_SUBMISSION',
        resourceId,
        resourceLabel: resourceLabel ?? resourceId,
        before,
        after,
        metadata,
        success: true,
      }
    );
  } catch {
    // Non-blocking audit resilience when DB audit persistence is disabled in isolated memory tests
  }
}

async function safeCreateNotification(data: {
  customerId: string;
  type: NotificationType;
  title: string;
  message: string;
  resourceId: string;
  dedupKey: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await notificationService.createNotification({
      customerId: data.customerId,
      type: data.type,
      title: data.title,
      message: data.message,
      resourceType: 'PROPERTY_SUBMISSION',
      resourceId: data.resourceId,
      dedupKey: data.dedupKey,
      metadata: data.metadata || null,
    });
  } catch {
    // Non-blocking in isolated unit tests or if email delivery provider is unconfigured
  }
}

function normalizeFloorCategoryForListing(rawFloor: unknown, propertyType: string): 'LOWER_FLOOR' | 'MID_FLOOR' | 'HIGH_FLOOR' | null {
  if (propertyType === 'PLOT') return null;
  if (rawFloor === null || rawFloor === undefined || rawFloor === '') {
    return propertyType === 'INDEPENDENT_HOUSE' ? null : 'MID_FLOOR';
  }
  const normalized = String(rawFloor).trim().toUpperCase();
  if (normalized === 'GROUND_FLOOR' || normalized === 'LOWER_FLOOR') return 'LOWER_FLOOR';
  if (normalized === 'HIGHER_FLOOR' || normalized === 'HIGH_FLOOR') return 'HIGH_FLOOR';
  if (normalized === 'MID_FLOOR') return 'MID_FLOOR';
  return propertyType === 'INDEPENDENT_HOUSE' ? null : 'MID_FLOOR';
}

function normalizeFurnishingForListing(rawFurnishing: unknown, propertyType: string): 'UNFURNISHED' | 'SEMI_FURNISHED' | 'FULLY_FURNISHED' | null {
  if (propertyType === 'PLOT') return null;
  const val = typeof rawFurnishing === 'string' ? rawFurnishing.trim().toUpperCase() : '';
  if (val === 'UNFURNISHED' || val === 'SEMI_FURNISHED' || val === 'FULLY_FURNISHED') {
    return val;
  }
  if (val === 'SEMI FURNISHED') return 'SEMI_FURNISHED';
  if (val === 'FULLY FURNISHED') return 'FULLY_FURNISHED';
  return 'SEMI_FURNISHED';
}

function normalizeFacingForListing(rawFacing: unknown): string {
  const allowed = new Set([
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
  const val = typeof rawFacing === 'string' ? rawFacing.trim().toUpperCase().replace(/-/g, '_') : '';
  return allowed.has(val) ? val : 'UNKNOWN';
}

function normalizePossessionForListing(rawPossession: unknown): string {
  const val = typeof rawPossession === 'string' ? rawPossession.trim().toUpperCase() : '';
  if (val === 'READY_TO_MOVE' || val === 'READY') return 'READY';
  if (val === 'UNDER_CONSTRUCTION' || val === 'OCCUPIED' || val === 'AVAILABLE_FROM_DATE') return val;
  return 'READY';
}

function coarsenPublicCoordinate(rawCoord: unknown): number | null {
  const num = typeof rawCoord === 'number' ? rawCoord : typeof rawCoord === 'string' && rawCoord.trim() ? Number(rawCoord) : NaN;
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 1000) / 1000;
}

function formatPlotAreaDisplay(area: unknown): string | null {
  const num = typeof area === 'number' ? area : typeof area === 'string' && area.trim() ? Number(area) : NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  return `${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq.ft`;
}

function deepMergeCuratedPayload(
  base: Record<string, unknown>,
  patch: {
    title?: string | null;
    headline?: string | null;
    description?: string | null;
    customLocalityDisplay?: string | null;
    customProjectDisplay?: string | null;
    location?: Record<string, unknown>;
    details?: Record<string, unknown>;
  }
): Record<string, unknown> {
  const next = { ...base };
  const nextLocation = {
    ...(typeof base.location === 'object' && base.location !== null ? (base.location as Record<string, unknown>) : {}),
    ...(patch.location || {}),
  };
  const nextDetails = {
    ...(typeof base.details === 'object' && base.details !== null ? (base.details as Record<string, unknown>) : {}),
    ...(patch.details || {}),
  };

  if (patch.title !== undefined) {
    nextDetails.title = patch.title;
    if (patch.headline === undefined && patch.details?.headline === undefined && nextDetails.headline !== undefined) {
      nextDetails.headline = patch.title;
    }
  }
  if (patch.headline !== undefined) {
    nextDetails.headline = patch.headline;
    if (patch.title === undefined && patch.details?.title === undefined && nextDetails.title !== undefined) {
      nextDetails.title = patch.headline;
    }
  }
  if (patch.details?.headline !== undefined && patch.title === undefined && patch.details?.title === undefined && nextDetails.title !== undefined) {
    nextDetails.title = patch.details.headline;
  }
  if (patch.details?.title !== undefined && patch.headline === undefined && patch.details?.headline === undefined && nextDetails.headline !== undefined) {
    nextDetails.headline = patch.details.title;
  }
  if (patch.description !== undefined) {
    nextDetails.description = patch.description;
  }
  if (patch.customLocalityDisplay !== undefined) {
    nextLocation.customLocalityDisplay = patch.customLocalityDisplay;
    if (typeof patch.customLocalityDisplay === 'string' && patch.customLocalityDisplay.trim()) {
      nextLocation.locality = patch.customLocalityDisplay.trim();
    }
  }
  if (patch.customProjectDisplay !== undefined) {
    nextLocation.customProjectDisplay = patch.customProjectDisplay;
    if (typeof patch.customProjectDisplay === 'string' && patch.customProjectDisplay.trim()) {
      nextLocation.projectName = patch.customProjectDisplay.trim();
    }
  }

  next.location = nextLocation;
  next.details = nextDetails;
  return next;
}

async function withMemorySubmissionLock<T>(submissionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = memorySubmissionLocks.get(submissionId) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current, () => current);
  memorySubmissionLocks.set(submissionId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (memorySubmissionLocks.get(submissionId) === chained) {
      memorySubmissionLocks.delete(submissionId);
    }
  }
}

// Register in-memory bidirectional sync bridge so Resale/Rental lifecycle changes
// atomically update linked in-memory property submissions and roll back cleanly on failure.
registerMemorySubmissionSyncBridge({
  async syncFromListingTransition(params) {
    let targetSubId: string | null = null;
    for (const sub of memorySubmissions.values()) {
      if (
        (params.listingCategory === 'RESALE' && sub.resaleListingId === params.listingId) ||
        (params.listingCategory === 'RENTAL' && sub.rentalListingId === params.listingId)
      ) {
        targetSubId = sub.id;
        break;
      }
    }

    if (!targetSubId) {
      return {
        synced: false,
        submissionId: null,
        previousSubmissionStatus: null,
        newSubmissionStatus: null,
        reviewId: null,
      };
    }

    return await withMemorySubmissionLock(targetSubId, async () => {
      const currentSub = memorySubmissions.get(targetSubId!);
      if (!currentSub) {
        return {
          synced: false,
          submissionId: null,
          previousSubmissionStatus: null,
          newSubmissionStatus: null,
          reviewId: null,
        };
      }

      const plan = planSubmissionSyncFromListingLifecycle({
        listingCategory: params.listingCategory,
        currentSubmissionStatus: currentSub.submissionStatus,
        previousListingStatus: params.previousListingStatus,
        newListingStatus: params.newListingStatus,
      });

      if (!plan) {
        return {
          synced: false,
          submissionId: currentSub.id,
          previousSubmissionStatus: currentSub.submissionStatus,
          newSubmissionStatus: currentSub.submissionStatus,
          reviewId: null,
        };
      }

      const previousSubSnapshot: SubmissionRecord = { ...currentSub };
      const previousReviewsSnapshot = [...(memoryReviews.get(currentSub.id) || [])];
      const now = new Date();
      const reviewId = `rev_${uuidv4()}`;

      try {
        if (params.beforeCommitHook) {
          await params.beforeCommitHook();
        }

        const updatedSub: SubmissionRecord = {
          ...currentSub,
          submissionStatus: plan.targetSubmissionStatus,
          version: (typeof currentSub.version === 'number' ? currentSub.version : 1) + 1,
          updatedAt: now,
          ...(plan.targetSubmissionStatus === 'DEACTIVATED'
            ? {
                deactivatedAt: now,
                deactivatedByStaffId: params.actorStaffId ?? currentSub.deactivatedByStaffId ?? null,
              }
            : {}),
          ...(plan.targetSubmissionStatus === 'PUBLISHED'
            ? {
                publishedAt: now,
                publishedByStaffId: params.actorStaffId ?? currentSub.publishedByStaffId ?? null,
              }
            : {}),
        };
        memorySubmissions.set(currentSub.id, updatedSub);

        const revs = [...previousReviewsSnapshot];
        revs.push({
          id: reviewId,
          submissionId: currentSub.id,
          staffUserId: params.actorStaffId ?? null,
          eventType: plan.reviewEventType,
          previousStatus: currentSub.submissionStatus,
          newStatus: plan.targetSubmissionStatus,
          submitterFeedback: plan.submitterFeedback,
          internalNote: plan.internalNote,
          metadata: {
            syncedFromListingLifecycle: params.newListingStatus,
            previousListingLifecycle: params.previousListingStatus,
            listingCategory: params.listingCategory,
            listingId: params.listingId,
          },
          createdAt: now,
        });
        memoryReviews.set(currentSub.id, revs);

        return {
          synced: true,
          submissionId: currentSub.id,
          previousSubmissionStatus: currentSub.submissionStatus,
          newSubmissionStatus: plan.targetSubmissionStatus,
          reviewId,
        };
      } catch (err) {
        memorySubmissions.set(currentSub.id, previousSubSnapshot);
        memoryReviews.set(currentSub.id, previousReviewsSnapshot);
        throw err;
      }
    });
  },
});

export function mapMediaAssetToSubmissionPhoto(asset: SubmissionMediaAssetRecord): SubmissionPhotoItem {
  const normalizedUrl = normalizeMediaPublicUrl(asset.url) || asset.url;
  return {
    id: asset.id,
    url: normalizedUrl,
    mimeType: asset.mimeType,
    filename: asset.filename,
    category: asset.category,
    caption: asset.caption ?? null,
    sortOrder: asset.sortOrder,
    isFeatured: asset.isFeatured,
    width: asset.width,
    height: asset.height,
    fileSizeBytes: asset.fileSizeBytes,
    watermarkApplied: asset.watermarkApplied,
    storageKey: asset.storageKey,
  };
}

export type SubmissionMediaDbRowShape = Omit<typeof mediaAssets.$inferSelect, 'customerId'> & {
  customerId?: string | null;
};

function mapDbRowToSubmissionMediaRecord(
  row: SubmissionMediaDbRowShape
): SubmissionMediaAssetRecord {
  const normalizedUrl = normalizeMediaPublicUrl(row.url) || row.url;
  const normalizedOriginal = normalizeMediaPublicUrl(row.originalUrl) || row.originalUrl;
  return {
    id: row.id,
    entityType: 'SUBMISSION',
    entityId: row.entityId,
    filename: row.filename,
    mimeType: row.mimeType,
    category: row.category,
    mediaType: 'IMAGE',
    width: row.width,
    height: row.height,
    fileSizeBytes: row.fileSizeBytes,
    storageProvider: row.storageProvider === 's3' ? 's3' : 'local',
    storageKey: row.storageKey,
    url: normalizedUrl,
    originalUrl: normalizedOriginal,
    thumbnailUrl: row.thumbnailUrl ? normalizeMediaPublicUrl(row.thumbnailUrl) || row.thumbnailUrl : null,
    webpUrl: row.webpUrl ? normalizeMediaPublicUrl(row.webpUrl) || row.webpUrl : null,
    watermarkedUrl: row.watermarkedUrl
      ? normalizeMediaPublicUrl(row.watermarkedUrl) || row.watermarkedUrl
      : null,
    watermarkApplied: row.watermarkApplied,
    caption: row.caption ?? null,
    sortOrder: row.sortOrder,
    isFeatured: row.isFeatured,
    processingStatus: row.processingStatus,
    variants: (row.variants as Record<string, unknown> | null) || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function evaluatePartnerEligibility(
  customerId: string,
  profile: { status: string } | null | undefined
): PartnerEligibilityStatus {
  if (!profile || !profile.status || profile.status === 'NONE') {
    return {
      customerId,
      isPartner: false,
      status: 'NONE',
      eligible: false,
      message:
        'You do not have a registered partner profile. Only verified Great Homes partners with an ACTIVE profile can submit properties on behalf of owners.',
    };
  }

  const normalized = profile.status.toUpperCase();
  if (normalized === 'ACTIVE') {
    return {
      customerId,
      isPartner: true,
      status: 'ACTIVE',
      eligible: true,
      message: 'Active partner profile verified.',
    };
  }

  if (normalized === 'PENDING') {
    return {
      customerId,
      isPartner: true,
      status: 'PENDING',
      eligible: false,
      message:
        'Your partner profile application is currently PENDING verification by Great Homes staff. You will be able to submit partner listings once approved.',
    };
  }

  if (normalized === 'REJECTED') {
    return {
      customerId,
      isPartner: true,
      status: 'REJECTED',
      eligible: false,
      message:
        'Your partner profile application was REJECTED. Please review staff feedback or reapply with valid credentials.',
    };
  }

  if (normalized === 'SUSPENDED') {
    return {
      customerId,
      isPartner: true,
      status: 'SUSPENDED',
      eligible: false,
      message:
        'Your partner profile is currently SUSPENDED and cannot submit new listings. Please contact Great Homes Partner Support.',
    };
  }

  return {
    customerId,
    isPartner: true,
    status: 'REVOKED',
    eligible: false,
    message:
      'Your partner profile authorization has been REVOKED and cannot submit listings on behalf of property owners.',
  };
}

export function sanitizeReviewForCustomer(
  review: SubmissionReviewRecord
): CustomerVisibleReviewEvent {
  // Strictly strip internalNote and staffUserId so internal moderation notes never reach customer payloads
  return {
    id: review.id,
    submissionId: review.submissionId,
    eventType: review.eventType,
    previousStatus: review.previousStatus ?? null,
    newStatus: review.newStatus,
    submitterFeedback:
      typeof review.submitterFeedback === 'string' && review.submitterFeedback.trim().length > 0
        ? review.submitterFeedback.trim()
        : null,
    createdAt:
      review.createdAt instanceof Date
        ? review.createdAt.toISOString()
        : new Date(review.createdAt).toISOString(),
  };
}

export function getSubmissionPermissions(status: string): CustomerSubmissionPermissions {
  const canEdit = SUBMITTABLE_STATUSES.includes(status);
  const canResubmit = status === 'CHANGES_REQUESTED';
  const canDeleteDraft = status === 'DRAFT';
  const canWithdraw = WITHDRAWABLE_STATUSES.includes(status);
  const canRequestCorrection = status === 'PUBLISHED' || status === 'DEACTIVATED';
  const canRequestRemoval = status === 'PUBLISHED';
  return {
    canEdit,
    canResubmit,
    canWithdraw,
    canDeleteDraft,
    canRequestCorrection,
    canRequestRemoval,
    isReadOnly: !canEdit,
  };
}

export function getSubmissionStatusMeta(status: string): {
  statusLabel: string;
  nextAction: string;
} {
  switch (status) {
    case 'DRAFT':
      return {
        statusLabel: 'Draft Saved',
        nextAction:
          'Complete remaining property details and upload at least 3 photographs to submit for verification.',
      };
    case 'SUBMITTED':
      return {
        statusLabel: 'Submitted for Verification',
        nextAction:
          'Queued for Great Homes verification. Editing is locked while your submission is in the review queue.',
      };
    case 'UNDER_REVIEW':
      return {
        statusLabel: 'Under Verification Review',
        nextAction:
          'A Great Homes verification specialist is currently reviewing your property details and photographs.',
      };
    case 'CHANGES_REQUESTED':
      return {
        statusLabel: 'Changes Requested',
        nextAction:
          'Action required: Review the verification team feedback below, update your submission, and resubmit.',
      };
    case 'APPROVED':
      return {
        statusLabel: 'Approved — Pending Publication',
        nextAction:
          'Verified and approved by Great Homes. Queued for final publication onto the public catalog.',
      };
    case 'PUBLISHED':
      return {
        statusLabel: 'Published — Live on Great Homes',
        nextAction:
          'Your property is live on Great Homes. You can request a post-publication correction or listing removal below.',
      };
    case 'DEACTIVATED':
      return {
        statusLabel: 'Deactivated / Offline',
        nextAction:
          'This listing is currently paused and hidden from public search. Contact Great Homes or request a correction if updates are required.',
      };
    case 'REJECTED':
      return {
        statusLabel: 'Verification Declined',
        nextAction:
          'This submission did not meet Great Homes verification criteria and is closed.',
      };
    case 'WITHDRAWN':
    case 'WITHDRAWAL_REQUESTED':
      return {
        statusLabel: 'Withdrawn by Submitter',
        nextAction:
          'Withdrawn from the verification queue. This submission is closed and will not be published.',
      };
    default:
      return {
        statusLabel: status,
        nextAction: 'Refer to your submission status history for details.',
      };
  }
}

function formatIndianCurrencyShort(amount: number, isRental: boolean): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  if (isRental) {
    return `₹${Math.round(amount).toLocaleString('en-IN')} / month`;
  }
  if (amount >= 10000000) {
    const cr = amount / 10000000;
    return `₹${cr.toFixed(cr % 1 === 0 ? 0 : 2)} Cr`;
  }
  if (amount >= 100000) {
    const lakh = amount / 100000;
    return `₹${lakh.toFixed(lakh % 1 === 0 ? 0 : 2)} Lakh`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function buildCustomerActivityTimeline(
  submission: SubmissionRecord,
  reviews: SubmissionReviewRecord[]
): SubmissionActivityItem[] {
  const items: SubmissionActivityItem[] = [];
  const createdIso =
    submission.createdAt instanceof Date
      ? submission.createdAt.toISOString()
      : new Date(submission.createdAt).toISOString();
  const updatedIso =
    submission.updatedAt instanceof Date
      ? submission.updatedAt.toISOString()
      : new Date(submission.updatedAt).toISOString();

  items.push({
    id: `act_created_${submission.id}`,
    eventType: 'DRAFT_CREATED',
    label: 'Draft Created',
    description: `Initial ${submission.listingType === 'RENTAL' ? 'rental' : 'resale'} submission draft initialized.`,
    previousStatus: null,
    newStatus: 'DRAFT',
    submitterFeedback: null,
    timestamp: createdIso,
  });

  const sortedReviews = [...reviews].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  for (const rev of sortedReviews) {
    if (rev.eventType === 'INTERNAL_NOTE') continue; // Never expose internal notes
    const safe = sanitizeReviewForCustomer(rev);
    const isResubmit =
      rev.eventType === 'RESUBMITTED' ||
      (rev.previousStatus === 'CHANGES_REQUESTED' && rev.newStatus === 'SUBMITTED');

    if (isResubmit) {
      items.push({
        id: safe.id,
        eventType: 'RESUBMITTED',
        label: 'Resubmitted After Corrections',
        description:
          'Updated property details and photographs were resubmitted for Great Homes verification.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'EDIT_CURATED') {
      items.push({
        id: safe.id,
        eventType: 'CURATED_EDITED',
        label: 'Public Presentation Curated',
        description: 'Great Homes verification team refined public listing formatting before publication.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: null,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'OVERRIDE') {
      items.push({
        id: safe.id,
        eventType: 'OVERRIDDEN',
        label: 'Administrative Status Update',
        description: safe.submitterFeedback || `Submission status updated to ${safe.newStatus}.`,
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'CHANGE_REQUEST_RESOLVED') {
      items.push({
        id: safe.id,
        eventType: 'CHANGE_REQUEST_RESOLVED',
        label: 'Change Request Resolved',
        description: safe.submitterFeedback || 'Your post-publication request was reviewed by Great Homes.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.newStatus === 'SUBMITTED' || rev.eventType === 'SUBMITTED') {
      items.push({
        id: safe.id,
        eventType: 'SUBMITTED',
        label: 'Submitted for Verification',
        description: 'Property submission completed and entered the Great Homes verification queue.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.newStatus === 'UNDER_REVIEW' || rev.eventType === 'UNDER_REVIEW') {
      items.push({
        id: safe.id,
        eventType: 'UNDER_REVIEW',
        label: 'Verification In Progress',
        description: 'Assigned to Great Homes verification team for review.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.newStatus === 'CHANGES_REQUESTED' || rev.eventType === 'CHANGES_REQUESTED') {
      items.push({
        id: safe.id,
        eventType: 'CHANGES_REQUESTED',
        label: 'Changes Requested by Verification Team',
        description:
          safe.submitterFeedback ||
          'Please review the requested adjustments and resubmit your property.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'APPROVED' || rev.newStatus === 'APPROVED') {
      items.push({
        id: safe.id,
        eventType: 'APPROVED',
        label: 'Verified & Approved for Publication',
        description:
          safe.submitterFeedback ||
          'Property verified and approved by Great Homes, queued for catalog publication.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'REACTIVATED') {
      items.push({
        id: safe.id,
        eventType: 'REACTIVATED',
        label: 'Listing Reactivated',
        description: 'Your listing has been restored and is live on Great Homes.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'PUBLISHED' || rev.newStatus === 'PUBLISHED') {
      items.push({
        id: safe.id,
        eventType: 'PUBLISHED',
        label: 'Published Live on Great Homes',
        description:
          safe.submitterFeedback ||
          'Your verified listing is now live on Great Homes public discovery.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.eventType === 'DEACTIVATED' || rev.newStatus === 'DEACTIVATED') {
      items.push({
        id: safe.id,
        eventType: 'DEACTIVATED',
        label: 'Listing Deactivated',
        description:
          safe.submitterFeedback ||
          'Listing was paused and removed from public discovery.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.newStatus === 'REJECTED' || rev.eventType === 'REJECTED') {
      items.push({
        id: safe.id,
        eventType: 'REJECTED',
        label: 'Verification Declined',
        description:
          safe.submitterFeedback || 'Submission did not meet verification requirements.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    } else if (rev.newStatus === 'WITHDRAWN' || rev.eventType === 'WITHDRAWN') {
      items.push({
        id: safe.id,
        eventType: 'WITHDRAWN',
        label: 'Submission Withdrawn',
        description: 'Withdrawn by customer and removed from active verification queue.',
        previousStatus: safe.previousStatus,
        newStatus: safe.newStatus,
        submitterFeedback: safe.submitterFeedback,
        timestamp: safe.createdAt,
      });
    }
  }

  // If draft was updated after creation and is currently in DRAFT or CHANGES_REQUESTED, reflect latest draft save
  const createdMs = new Date(createdIso).getTime();
  const updatedMs = new Date(updatedIso).getTime();
  const lastEventMs =
    items.length > 0 ? new Date(items[items.length - 1].timestamp).getTime() : createdMs;

  if (
    updatedMs > createdMs &&
    updatedMs > lastEventMs &&
    (submission.submissionStatus === 'DRAFT' ||
      submission.submissionStatus === 'CHANGES_REQUESTED')
  ) {
    items.push({
      id: `act_updated_${submission.id}`,
      eventType: 'DRAFT_UPDATED',
      label: 'Draft Progress Saved',
      description: 'Property information or photographs updated in draft.',
      previousStatus: submission.submissionStatus,
      newStatus: submission.submissionStatus,
      submitterFeedback: null,
      timestamp: updatedIso,
    });
  }

  return items.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export function computeSubmissionSummary(
  submission: SubmissionRecord,
  mediaList: SubmissionMediaAssetRecord[],
  reviewList: SubmissionReviewRecord[],
  publishedListingSlug?: string | null,
  linkedListing?: LiveLinkedListingSnapshot | null
): CustomerSubmissionSummary {
  const effectiveSourcePayload =
    (submission.submissionStatus === 'PUBLISHED' || submission.submissionStatus === 'DEACTIVATED') &&
    typeof submission.curatedPayload === 'object' &&
    submission.curatedPayload !== null
      ? submission.curatedPayload
      : submission.payload;

  const rawPayload =
    typeof effectiveSourcePayload === 'object' && effectiveSourcePayload !== null
      ? { ...(effectiveSourcePayload as Record<string, unknown>) }
      : {};

  const sortedMedia = [...mediaList].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
  );

  let photos: SubmissionPhotoItem[] = [];
  if (sortedMedia.length > 0) {
    photos = sortedMedia.map(mapMediaAssetToSubmissionPhoto);
    rawPayload.photos = photos;
  } else if (Array.isArray(rawPayload.photos)) {
    photos = (rawPayload.photos as SubmissionPhotoItem[]).map((p, idx) => ({
      ...p,
      url: normalizeMediaPublicUrl(p.url) || p.url,
      sortOrder: typeof p.sortOrder === 'number' ? p.sortOrder : idx,
    }));
    rawPayload.photos = photos;
  }

  const featuredPhoto = photos.find((p) => p.isFeatured) || photos[0] || null;
  const liveCoverUrl = linkedListing?.coverPhotoUrl
    ? normalizeMediaPublicUrl(linkedListing.coverPhotoUrl) || linkedListing.coverPhotoUrl
    : null;
  const coverPhotoUrl = liveCoverUrl || featuredPhoto?.url || null;
  const effectivePhotoCount =
    typeof linkedListing?.photoCount === 'number' && linkedListing.photoCount > 0
      ? linkedListing.photoCount
      : photos.length;

  const listingType: 'RESALE' | 'RENTAL' =
    submission.listingType === 'RENTAL' ? 'RENTAL' : 'RESALE';
  const listingSource: 'OWNER' | 'PARTNER' =
    submission.listingSource === 'PARTNER' ? 'PARTNER' : 'OWNER';

  const rawPropType = linkedListing?.propertyType || rawPayload.propertyType;
  const propertyType: 'APARTMENT' | 'INDEPENDENT_HOUSE' | 'PLOT' | null =
    rawPropType === 'APARTMENT' ||
    rawPropType === 'INDEPENDENT_HOUSE' ||
    rawPropType === 'PLOT'
      ? rawPropType
      : rawPropType === 'FLAT' || rawPropType === 'PENTHOUSE' || rawPropType === 'DUPLEX'
      ? 'APARTMENT'
      : rawPropType === 'VILLA'
      ? 'INDEPENDENT_HOUSE'
      : null;

  const locationObj =
    typeof rawPayload.location === 'object' && rawPayload.location !== null
      ? { ...(rawPayload.location as Record<string, unknown>) }
      : {};
  const detailsObj =
    typeof rawPayload.details === 'object' && rawPayload.details !== null
      ? { ...(rawPayload.details as Record<string, unknown>) }
      : {};

  // Overlay live linked-listing fields when published/linked so Admin edits immediately surface on My Properties
  if (linkedListing) {
    if (linkedListing.askingPrice !== undefined && linkedListing.askingPrice !== null) {
      detailsObj.askingPrice = linkedListing.askingPrice;
    }
    if (linkedListing.monthlyRent !== undefined && linkedListing.monthlyRent !== null) {
      detailsObj.monthlyRent = linkedListing.monthlyRent;
    }
    if (linkedListing.maintenance !== undefined) {
      detailsObj.maintenance = linkedListing.maintenance;
    }
    if (linkedListing.securityDeposit !== undefined) {
      detailsObj.securityDeposit = linkedListing.securityDeposit;
    }
    if (linkedListing.carpetArea !== undefined) {
      detailsObj.carpetArea = linkedListing.carpetArea;
    }
    if (linkedListing.builtUpArea !== undefined) {
      detailsObj.builtUpArea = linkedListing.builtUpArea;
    }
    if (linkedListing.superBuiltUpArea !== undefined) {
      detailsObj.superBuiltUpArea = linkedListing.superBuiltUpArea;
    }
    if (linkedListing.plotArea !== undefined) {
      detailsObj.plotArea = linkedListing.plotArea;
    }
    if (linkedListing.bedroomCount !== undefined) {
      detailsObj.bedroomCount = linkedListing.bedroomCount;
    }
    if (linkedListing.typology !== undefined) {
      detailsObj.typology = linkedListing.typology;
    }
    if (linkedListing.configuration !== undefined) {
      detailsObj.configuration = linkedListing.configuration;
    }
    if (linkedListing.description !== undefined && linkedListing.description !== null) {
      detailsObj.description = linkedListing.description;
    }
    if (linkedListing.projectId !== undefined) {
      locationObj.projectId = linkedListing.projectId;
    }
    if (linkedListing.projectName || linkedListing.customProjectDisplay) {
      locationObj.projectName = linkedListing.projectName || linkedListing.customProjectDisplay;
    }
    if (linkedListing.locationId !== undefined) {
      locationObj.locationId = linkedListing.locationId;
    }
    if (linkedListing.locationName || linkedListing.customLocalityDisplay) {
      locationObj.locality = linkedListing.locationName || linkedListing.customLocalityDisplay;
    }
    rawPayload.details = detailsObj;
    rawPayload.location = locationObj;
  }

  const city =
    typeof locationObj.city === 'string' && locationObj.city.trim().length > 0
      ? locationObj.city.trim()
      : 'Kolkata';
  const locality =
    (linkedListing?.locationName && linkedListing.locationName.trim()) ||
    (linkedListing?.customLocalityDisplay && linkedListing.customLocalityDisplay.trim()) ||
    (typeof locationObj.locality === 'string' && locationObj.locality.trim().length > 0
      ? locationObj.locality.trim()
      : null);
  const locationId =
    linkedListing
      ? linkedListing.locationId ?? null
      : typeof locationObj.locationId === 'string' && locationObj.locationId.trim().length > 0
      ? locationObj.locationId.trim()
      : null;
  const projectId =
    linkedListing
      ? linkedListing.projectId ?? null
      : typeof locationObj.projectId === 'string' && locationObj.projectId.trim().length > 0
      ? locationObj.projectId.trim()
      : null;
  const projectName =
    (linkedListing?.projectName && linkedListing.projectName.trim()) ||
    (linkedListing?.customProjectDisplay && linkedListing.customProjectDisplay.trim()) ||
    (typeof locationObj.projectName === 'string' && locationObj.projectName.trim().length > 0
      ? locationObj.projectName.trim()
      : null);

  const bedroomsNum =
    linkedListing && linkedListing.bedroomCount !== undefined
      ? linkedListing.bedroomCount
      : typeof detailsObj.bedroomCount === 'number'
      ? detailsObj.bedroomCount
      : typeof detailsObj.bedrooms === 'number'
      ? detailsObj.bedrooms
      : null;

  const typologyStr =
    (linkedListing?.typology && linkedListing.typology.trim()) ||
    (typeof detailsObj.typology === 'string' && detailsObj.typology.trim()
      ? detailsObj.typology.trim()
      : null);

  // Display-only configuration summary (never mutates DB configuration):
  // prefers explicit configuration label; falls back to formatted BHK/Studio display for summary presentation.
  const configuration =
    linkedListing && linkedListing.configuration !== undefined
      ? linkedListing.configuration && linkedListing.configuration.trim().length > 0
        ? linkedListing.configuration.trim()
        : typologyStr === 'STUDIO'
        ? 'Studio'
        : bedroomsNum && bedroomsNum > 0
        ? formatBhkLabel(bedroomsNum)
        : null
      : typeof detailsObj.configuration === 'string' && detailsObj.configuration.trim().length > 0
      ? detailsObj.configuration.trim()
      : typologyStr === 'STUDIO'
      ? 'Studio'
      : bedroomsNum && bedroomsNum > 0
      ? formatBhkLabel(bedroomsNum)
      : null;

  const explicitTitle =
    !linkedListing &&
    typeof detailsObj.title === 'string' &&
    detailsObj.title.trim().length >= 5
      ? detailsObj.title.trim()
      : null;

  const propTypeLabel =
    rawPropType === 'VILLA'
      ? 'Villa'
      : rawPropType === 'PENTHOUSE'
      ? 'Penthouse'
      : rawPropType === 'DUPLEX'
      ? 'Duplex'
      : propertyType === 'APARTMENT'
      ? 'Apartment'
      : propertyType === 'INDEPENDENT_HOUSE'
      ? 'Independent House'
      : propertyType === 'PLOT'
      ? 'Residential Plot'
      : 'Residential Property';

  const purposeLabel = listingType === 'RENTAL' ? 'for Rent' : 'for Resale';

  let generatedTitle = explicitTitle;
  if (!generatedTitle) {
    const parts: string[] = [];
    const plotAreaVal =
      linkedListing && linkedListing.plotArea !== undefined
        ? linkedListing.plotArea
        : detailsObj.plotArea ?? detailsObj.plotAreaSqFt;
    if (
      rawPropType === 'PLOT' &&
      (typeof plotAreaVal === 'number' || typeof plotAreaVal === 'string')
    ) {
      const formattedPlot = formatPlotAreaDisplay(plotAreaVal);
      if (formattedPlot) parts.push(formattedPlot);
    } else if (configuration) {
      parts.push(configuration);
    }
    parts.push(propTypeLabel);
    parts.push(purposeLabel);
    if (projectName) {
      parts.push(`at ${projectName}`);
    } else if (locality) {
      parts.push(`in ${locality}`);
    } else {
      parts.push(`in ${city}`);
    }
    generatedTitle = parts.join(' ');
  }

  let priceLabel: string | null = null;
  const askingVal = Number(
    linkedListing && linkedListing.askingPrice !== undefined && linkedListing.askingPrice !== null
      ? linkedListing.askingPrice
      : detailsObj.askingPrice ?? detailsObj.expectedPrice ?? 0
  );
  const rentVal = Number(
    linkedListing && linkedListing.monthlyRent !== undefined && linkedListing.monthlyRent !== null
      ? linkedListing.monthlyRent
      : detailsObj.monthlyRent ?? 0
  );
  if (listingType === 'RESALE' && Number.isFinite(askingVal) && askingVal > 0) {
    priceLabel = formatIndianCurrencyShort(askingVal, false);
  } else if (listingType === 'RENTAL' && Number.isFinite(rentVal) && rentVal > 0) {
    priceLabel = formatIndianCurrencyShort(rentVal, true);
  }

  const sanitizedReviews = [...reviewList]
    .filter((r) => r.eventType !== 'INTERNAL_NOTE')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map(sanitizeReviewForCustomer);

  const latestFeedback =
    sanitizedReviews.find(
      (r) =>
        (r.submitterFeedback && r.submitterFeedback.length > 0) ||
        r.newStatus === 'CHANGES_REQUESTED' ||
        r.newStatus === 'REJECTED' ||
        r.newStatus === 'APPROVED' ||
        r.newStatus === 'PUBLISHED' ||
        r.newStatus === 'DEACTIVATED'
    ) || null;

  const activityTimeline = buildCustomerActivityTimeline(submission, reviewList);
  let { statusLabel, nextAction } = getSubmissionStatusMeta(submission.submissionStatus);
  if (
    submission.submissionStatus === 'DEACTIVATED' &&
    linkedListing?.lifecycleStatus &&
    ['PAUSED', 'SOLD_RENTED', 'ARCHIVED', 'DRAFT'].includes(linkedListing.lifecycleStatus)
  ) {
    const listingDesc = describeListingStatusForSubmitter(listingType, linkedListing.lifecycleStatus);
    statusLabel = listingDesc.statusLabel;
    nextAction = listingDesc.feedback;
  }
  const permissions = getSubmissionPermissions(submission.submissionStatus);

  const createdAtIso =
    submission.createdAt instanceof Date
      ? submission.createdAt.toISOString()
      : new Date(submission.createdAt).toISOString();
  const updatedAtIso =
    submission.updatedAt instanceof Date
      ? submission.updatedAt.toISOString()
      : new Date(submission.updatedAt).toISOString();
  const submittedAtIso = submission.submittedAt
    ? submission.submittedAt instanceof Date
      ? submission.submittedAt.toISOString()
      : new Date(submission.submittedAt).toISOString()
    : null;
  const reviewedAtIso = submission.reviewedAt
    ? submission.reviewedAt instanceof Date
      ? submission.reviewedAt.toISOString()
      : new Date(submission.reviewedAt).toISOString()
    : null;
  const approvedAtIso = submission.approvedAt
    ? submission.approvedAt instanceof Date
      ? submission.approvedAt.toISOString()
      : new Date(submission.approvedAt).toISOString()
    : null;
  const publishedAtIso = submission.publishedAt
    ? submission.publishedAt instanceof Date
      ? submission.publishedAt.toISOString()
      : new Date(submission.publishedAt).toISOString()
    : null;
  const deactivatedAtIso = submission.deactivatedAt
    ? submission.deactivatedAt instanceof Date
      ? submission.deactivatedAt.toISOString()
      : new Date(submission.deactivatedAt).toISOString()
    : null;
  const withdrawnAtIso = submission.withdrawnAt
    ? submission.withdrawnAt instanceof Date
      ? submission.withdrawnAt.toISOString()
      : new Date(submission.withdrawnAt).toISOString()
    : null;

  const latestTimelineIso =
    activityTimeline.length > 0
      ? activityTimeline[activityTimeline.length - 1].timestamp
      : updatedAtIso;
  const lastActivityAt =
    new Date(latestTimelineIso).getTime() > new Date(updatedAtIso).getTime()
      ? latestTimelineIso
      : updatedAtIso;

  const shortSuffix = submission.id.replace(/^sub_/, '').slice(0, 8).toUpperCase();
  const referenceId = `GH-${shortSuffix}`;

  const carpetAreaVal =
    linkedListing && linkedListing.carpetArea !== undefined
      ? linkedListing.carpetArea
      : typeof detailsObj.carpetArea === 'number'
      ? detailsObj.carpetArea
      : null;
  const plotAreaSummaryVal =
    linkedListing && linkedListing.plotArea !== undefined
      ? linkedListing.plotArea
      : typeof detailsObj.plotArea === 'number'
      ? detailsObj.plotArea
      : null;

  return {
    id: submission.id,
    referenceId,
    submitterCustomerId: submission.submitterCustomerId,
    listingType,
    listingSource,
    propertyType,
    submissionStatus: submission.submissionStatus,
    statusLabel,
    title: generatedTitle,
    city,
    locality,
    locationId,
    projectId,
    projectName,
    configuration,
    bedroomCount: bedroomsNum,
    typology: typologyStr,
    carpetArea: carpetAreaVal,
    plotArea: plotAreaSummaryVal,
    priceLabel: priceLabel || null,
    coverPhotoUrl,
    photoCount: effectivePhotoCount,
    version: typeof submission.version === 'number' ? submission.version : 1,
    resaleListingId: submission.resaleListingId ?? null,
    rentalListingId: submission.rentalListingId ?? null,
    publishedListingSlug:
      submission.submissionStatus === 'PUBLISHED' &&
      (!linkedListing || linkedListing.lifecycleStatus === 'PUBLISHED')
        ? linkedListing?.slug ?? publishedListingSlug ?? null
        : null,
    linkedListingStatus: linkedListing
      ? {
          lifecycleStatus: linkedListing.lifecycleStatus ?? null,
          verificationStatus: linkedListing.verificationStatus ?? null,
        }
      : null,
    createdAt: createdAtIso,
    updatedAt: updatedAtIso,
    submittedAt: submittedAtIso,
    reviewedAt: reviewedAtIso,
    approvedAt: approvedAtIso,
    publishedAt: publishedAtIso,
    deactivatedAt: deactivatedAtIso,
    withdrawnAt: withdrawnAtIso,
    lastActivityAt,
    latestFeedback,
    activityTimeline,
    permissions,
    nextAction,
    payload: rawPayload,
  };
}

function resolveStatusFilterList(filter?: string): string[] | null {
  if (!filter || filter === 'ALL') return null;
  const normalized = filter.trim().toUpperCase();
  switch (normalized) {
    case 'DRAFT':
      return ['DRAFT'];
    case 'SUBMITTED_OR_REVIEW':
      return ['SUBMITTED', 'UNDER_REVIEW'];
    case 'SUBMITTED':
      return ['SUBMITTED'];
    case 'UNDER_REVIEW':
      return ['UNDER_REVIEW'];
    case 'CHANGES_REQUESTED':
      return ['CHANGES_REQUESTED'];
    case 'APPROVED':
      return ['APPROVED'];
    case 'PUBLISHED':
      return ['PUBLISHED'];
    case 'DEACTIVATED':
      return ['DEACTIVATED'];
    case 'WITHDRAWN_OR_CLOSED':
      return ['WITHDRAWN', 'WITHDRAWAL_REQUESTED', 'REJECTED'];
    case 'WITHDRAWN':
      return ['WITHDRAWN', 'WITHDRAWAL_REQUESTED'];
    case 'REJECTED':
      return ['REJECTED'];
    default:
      return null;
  }
}

export class PropertySubmissionRepository {
  private allowTestMemoryPersistence: boolean;
  private readonly dbResolver: () => ReturnType<typeof getDb>;
  private readonly inFlightTransitions = new Set<string>();

  constructor(options?: PropertySubmissionRepositoryOptions) {
    this.allowTestMemoryPersistence = Boolean(options?.allowTestMemoryPersistence);
    this.dbResolver = options?.dbResolver ?? (() => getDb());
    if (this.allowTestMemoryPersistence && this.isStrictTestEnvironment()) {
      resaleListingRepository.enableTestMemoryPersistence(true);
      rentalListingRepository.enableTestMemoryPersistence(true);
    }
  }

  static createForTesting(
    options?: Omit<PropertySubmissionRepositoryOptions, 'allowTestMemoryPersistence'>
  ): PropertySubmissionRepository {
    if (process.env.NODE_ENV !== 'test') {
      throw new PropertySubmissionPersistenceError(
        'In-memory test repository construction is strictly restricted to NODE_ENV=test.'
      );
    }
    return new PropertySubmissionRepository({
      ...options,
      allowTestMemoryPersistence: true,
    });
  }

  enableTestMemoryPersistence(enabled: boolean = true): void {
    if (enabled && !this.isStrictTestEnvironment()) {
      throw new PropertySubmissionPersistenceError(
        'In-memory persistence is permitted only in an explicit test environment (NODE_ENV=test).'
      );
    }
    this.allowTestMemoryPersistence = enabled;
    resaleListingRepository.enableTestMemoryPersistence(enabled);
    rentalListingRepository.enableTestMemoryPersistence(enabled);
  }

  private isStrictTestEnvironment(): boolean {
    if (process.env.NODE_ENV !== 'test') {
      return false;
    }
    if (
      process.env.VERCEL_ENV === 'production' ||
      process.env.VERCEL_ENV === 'preview'
    ) {
      return false;
    }
    return true;
  }

  private isTestMemoryActive(): boolean {
    return this.isStrictTestEnvironment() && this.allowTestMemoryPersistence === true;
  }

  private resolvePersistenceBackend(): { mode: 'postgres'; db: DbClient } | { mode: 'memory' } {
    // If explicit test memory persistence is active and no custom DB is forced, check whether DB is configured
    if (process.env.PERSISTENCE_PROVIDER === 'memory') {
      if (this.isTestMemoryActive()) {
        return { mode: 'memory' };
      }
      throw new PropertySubmissionPersistenceError(
        'Property submission service is temporarily unavailable. In-memory persistence is disabled outside isolated test execution.'
      );
    }

    let db: ReturnType<typeof getDb> = null;
    try {
      db = this.dbResolver();
    } catch {
      throw new PropertySubmissionPersistenceError(
        'Property submission service is temporarily unavailable. Database connection could not be established.'
      );
    }

    if (db) {
      return { mode: 'postgres', db };
    }

    if (this.isTestMemoryActive()) {
      return { mode: 'memory' };
    }

    throw new PropertySubmissionPersistenceError(
      'Property submission service is temporarily unavailable. PostgreSQL persistence is required.'
    );
  }

  private async runWithPersistenceGuard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err: unknown) {
      if (
        err instanceof PropertySubmissionPersistenceError ||
        err instanceof PropertySubmissionDomainError
      ) {
        throw err;
      }
      // Never leak database credentials, SQL statements, or internal driver stack traces
      throw new PropertySubmissionPersistenceError(
        'Property submission service is temporarily unavailable. Please try again later.'
      );
    }
  }

  private cachedSchemaCaps: {
    caps: {
      hasExtendedSubmissionColumns: boolean;
      hasReviewMetadataColumn: boolean;
      hasDuplicateFlagsTable: boolean;
      hasChangeRequestsTable: boolean;
      hasExtendedListingColumns: boolean;
      hasListingClassificationColumns: boolean;
      hasStructuralSpecListingColumns: boolean;
      hasFurnishingsTables: boolean;
      hasMediaCustomerIdColumn: boolean;
      hasPartnerAttestationsTable: boolean;
    };
    expiresAt: number;
  } | null = null;
  private schemaCapsInFlight: Promise<{
    hasExtendedSubmissionColumns: boolean;
    hasReviewMetadataColumn: boolean;
    hasDuplicateFlagsTable: boolean;
    hasChangeRequestsTable: boolean;
    hasExtendedListingColumns: boolean;
    hasListingClassificationColumns: boolean;
    hasStructuralSpecListingColumns: boolean;
    hasFurnishingsTables: boolean;
    hasMediaCustomerIdColumn: boolean;
    hasPartnerAttestationsTable: boolean;
  }> | null = null;

  private async getSchemaCapabilities(dbOrTx: any) {
    const now = Date.now();
    if (this.cachedSchemaCaps && this.cachedSchemaCaps.expiresAt > now) {
      return this.cachedSchemaCaps.caps;
    }
    if (this.schemaCapsInFlight) {
      return this.schemaCapsInFlight;
    }

    const queryPromise = (async () => {
      try {
        const res: any = await dbOrTx.execute(sql`
          SELECT table_name, column_name
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (
              (table_name = 'property_submissions' AND column_name = 'version')
              OR (table_name = 'property_submission_reviews' AND column_name = 'metadata')
              OR (table_name = 'property_submission_duplicate_flags' AND column_name = 'id')
              OR (table_name = 'property_submission_change_requests' AND column_name = 'id')
              OR (table_name = 'resale_listings' AND column_name = 'custom_locality_display')
              OR (table_name = 'resale_listings' AND column_name = 'typology')
              OR (table_name = 'resale_listings' AND column_name = 'bathroom_count')
              OR (table_name = 'rental_listings' AND column_name = 'headline')
              OR (table_name = 'furnishing_items' AND column_name = 'id')
              OR (table_name = 'resale_listing_furnishings' AND column_name = 'id')
              OR (table_name = 'rental_listing_furnishings' AND column_name = 'id')
              OR (table_name = 'media_assets' AND column_name = 'customer_id')
              OR (table_name = 'partner_attestations' AND column_name = 'id')
            )
        `);
        const rows: any[] = Array.isArray(res?.rows) ? res.rows : Array.isArray(res) ? res : [];
        const caps = {
          hasExtendedSubmissionColumns: rows.some(
            (r) => r.table_name === 'property_submissions' && r.column_name === 'version'
          ),
          hasReviewMetadataColumn: rows.some(
            (r) => r.table_name === 'property_submission_reviews' && r.column_name === 'metadata'
          ),
          hasDuplicateFlagsTable: rows.some(
            (r) => r.table_name === 'property_submission_duplicate_flags'
          ),
          hasChangeRequestsTable: rows.some(
            (r) => r.table_name === 'property_submission_change_requests'
          ),
          hasExtendedListingColumns: rows.some(
            (r) => r.table_name === 'resale_listings' && r.column_name === 'custom_locality_display'
          ),
          hasListingClassificationColumns: rows.some(
            (r) => r.table_name === 'resale_listings' && r.column_name === 'typology'
          ),
          hasStructuralSpecListingColumns:
            rows.some((r) => r.table_name === 'resale_listings' && r.column_name === 'bathroom_count') &&
            rows.some((r) => r.table_name === 'rental_listings' && r.column_name === 'headline'),
          hasFurnishingsTables:
            rows.some((r) => r.table_name === 'furnishing_items') &&
            rows.some((r) => r.table_name === 'resale_listing_furnishings') &&
            rows.some((r) => r.table_name === 'rental_listing_furnishings'),
          hasMediaCustomerIdColumn: rows.some(
            (r) => r.table_name === 'media_assets' && r.column_name === 'customer_id'
          ),
          hasPartnerAttestationsTable: rows.some(
            (r) => r.table_name === 'partner_attestations'
          ),
        };
        const allPresent =
          caps.hasExtendedSubmissionColumns &&
          caps.hasReviewMetadataColumn &&
          caps.hasDuplicateFlagsTable &&
          caps.hasChangeRequestsTable &&
          caps.hasExtendedListingColumns &&
          caps.hasListingClassificationColumns &&
          caps.hasStructuralSpecListingColumns &&
          caps.hasFurnishingsTables &&
          caps.hasMediaCustomerIdColumn &&
          caps.hasPartnerAttestationsTable;

        // 10-minute TTL once all schema capabilities are verified; 15s short TTL otherwise
        this.cachedSchemaCaps = {
          caps,
          expiresAt: Date.now() + (allPresent ? 10 * 60 * 1000 : 15_000),
        };
        return caps;
      } catch {
        return {
          hasExtendedSubmissionColumns: true,
          hasReviewMetadataColumn: true,
          hasDuplicateFlagsTable: true,
          hasChangeRequestsTable: true,
          hasExtendedListingColumns: true,
          hasListingClassificationColumns: true,
          hasStructuralSpecListingColumns: true,
          hasFurnishingsTables: true,
          hasMediaCustomerIdColumn: true,
          hasPartnerAttestationsTable: true,
        };
      } finally {
        this.schemaCapsInFlight = null;
      }
    })();

    this.schemaCapsInFlight = queryPromise;
    return queryPromise;
  }

  private getLegacyMediaAssetSelection() {
    return {
      id: mediaAssets.id,
      entityType: mediaAssets.entityType,
      entityId: mediaAssets.entityId,
      filename: mediaAssets.filename,
      mimeType: mediaAssets.mimeType,
      category: mediaAssets.category,
      mediaType: mediaAssets.mediaType,
      width: mediaAssets.width,
      height: mediaAssets.height,
      fileSizeBytes: mediaAssets.fileSizeBytes,
      storageProvider: mediaAssets.storageProvider,
      storageKey: mediaAssets.storageKey,
      url: mediaAssets.url,
      originalUrl: mediaAssets.originalUrl,
      thumbnailUrl: mediaAssets.thumbnailUrl,
      webpUrl: mediaAssets.webpUrl,
      avifUrl: mediaAssets.avifUrl,
      watermarkedUrl: mediaAssets.watermarkedUrl,
      watermarkApplied: mediaAssets.watermarkApplied,
      altText: mediaAssets.altText,
      caption: mediaAssets.caption,
      sortOrder: mediaAssets.sortOrder,
      isFeatured: mediaAssets.isFeatured,
      processingStatus: mediaAssets.processingStatus,
      variants: mediaAssets.variants,
      createdAt: mediaAssets.createdAt,
      updatedAt: mediaAssets.updatedAt,
    };
  }

  private async dbSelectMediaAssets(
    dbOrTx: any,
    whereCond: any,
    orderByClauses?: any[]
  ): Promise<SubmissionMediaDbRowShape[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    let query = caps.hasMediaCustomerIdColumn
      ? dbOrTx.select().from(mediaAssets).where(whereCond)
      : dbOrTx.select(this.getLegacyMediaAssetSelection()).from(mediaAssets).where(whereCond);
    if (orderByClauses && orderByClauses.length > 0) {
      query = query.orderBy(...orderByClauses);
    }
    return await query;
  }

  private async dbInsertMediaAsset(
    dbOrTx: any,
    values: MediaAssetInsertRow
  ): Promise<SubmissionMediaDbRowShape> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasMediaCustomerIdColumn) {
      const [inserted] = await dbOrTx.insert(mediaAssets).values(values).returning();
      return inserted;
    }

    const now = new Date();
    const createdAtVal = values.createdAt ?? now;
    const updatedAtVal = values.updatedAt ?? createdAtVal;
    const variantsJson = values.variants ? JSON.stringify(values.variants) : null;

    const res: any = await dbOrTx.execute(sql`
      INSERT INTO media_assets (
        id, entity_type, entity_id, filename, mime_type, category, media_type,
        width, height, file_size_bytes, storage_provider, storage_key,
        url, original_url, thumbnail_url, webp_url, avif_url, watermarked_url,
        watermark_applied, alt_text, caption, sort_order, is_featured,
        processing_status, variants, created_at, updated_at
      ) VALUES (
        ${values.id}, ${values.entityType}, ${values.entityId},
        ${values.filename}, ${values.mimeType}, ${values.category},
        ${values.mediaType ?? 'IMAGE'}, ${values.width ?? 0}, ${values.height ?? 0},
        ${values.fileSizeBytes ?? 0}, ${values.storageProvider ?? 'local'}, ${values.storageKey},
        ${values.url}, ${values.originalUrl}, ${values.thumbnailUrl ?? null},
        ${values.webpUrl ?? null}, ${values.avifUrl ?? null}, ${values.watermarkedUrl ?? null},
        ${values.watermarkApplied ?? false}, ${values.altText ?? null}, ${values.caption ?? null},
        ${values.sortOrder ?? 0}, ${values.isFeatured ?? false}, ${values.processingStatus ?? 'READY'},
        ${variantsJson}::jsonb, ${createdAtVal}, ${updatedAtVal}
      )
      RETURNING
        id,
        entity_type AS "entityType",
        entity_id AS "entityId",
        filename,
        mime_type AS "mimeType",
        category,
        media_type AS "mediaType",
        width,
        height,
        file_size_bytes AS "fileSizeBytes",
        storage_provider AS "storageProvider",
        storage_key AS "storageKey",
        url,
        original_url AS "originalUrl",
        thumbnail_url AS "thumbnailUrl",
        webp_url AS "webpUrl",
        avif_url AS "avifUrl",
        watermarked_url AS "watermarkedUrl",
        watermark_applied AS "watermarkApplied",
        alt_text AS "altText",
        caption,
        sort_order AS "sortOrder",
        is_featured AS "isFeatured",
        processing_status AS "processingStatus",
        variants,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `);
    const rows = Array.isArray(res?.rows) ? res.rows : Array.isArray(res) ? res : [];
    return (
      rows[0] || {
        ...values,
        mediaType: values.mediaType ?? 'IMAGE',
        width: values.width ?? 0,
        height: values.height ?? 0,
        fileSizeBytes: values.fileSizeBytes ?? 0,
        storageProvider: values.storageProvider ?? 'local',
        thumbnailUrl: values.thumbnailUrl ?? null,
        webpUrl: values.webpUrl ?? null,
        avifUrl: values.avifUrl ?? null,
        watermarkedUrl: values.watermarkedUrl ?? null,
        watermarkApplied: values.watermarkApplied ?? false,
        altText: values.altText ?? null,
        caption: values.caption ?? null,
        sortOrder: values.sortOrder ?? 0,
        isFeatured: values.isFeatured ?? false,
        processingStatus: values.processingStatus ?? 'READY',
        variants: values.variants ?? null,
        createdAt: createdAtVal,
        updatedAt: updatedAtVal,
      }
    );
  }

  private async dbUpdateMediaAssetsReturning(
    dbOrTx: any,
    whereCond: any,
    patch: MediaAssetUpdateRow
  ): Promise<SubmissionMediaDbRowShape[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    return caps.hasMediaCustomerIdColumn
      ? await dbOrTx.update(mediaAssets).set(patch).where(whereCond).returning()
      : await dbOrTx
          .update(mediaAssets)
          .set(patch)
          .where(whereCond)
          .returning(this.getLegacyMediaAssetSelection());
  }

  private getLegacySubmissionSelection() {
    return {
      id: propertySubmissions.id,
      submitterCustomerId: propertySubmissions.submitterCustomerId,
      listingType: propertySubmissions.listingType,
      listingSource: propertySubmissions.listingSource,
      submissionStatus: propertySubmissions.submissionStatus,
      resaleListingId: propertySubmissions.resaleListingId,
      rentalListingId: propertySubmissions.rentalListingId,
      payload: propertySubmissions.payload,
      submittedAt: propertySubmissions.submittedAt,
      reviewedAt: propertySubmissions.reviewedAt,
      approvedAt: propertySubmissions.approvedAt,
      withdrawnAt: propertySubmissions.withdrawnAt,
      createdAt: propertySubmissions.createdAt,
      updatedAt: propertySubmissions.updatedAt,
    };
  }

  private hydrateSubmissionRow(row: any): SubmissionRecord {
    const rawPayload =
      typeof row.payload === 'object' && row.payload !== null
        ? (row.payload as Record<string, any>)
        : {};
    const meta =
      typeof rawPayload.__ghSubMeta === 'object' && rawPayload.__ghSubMeta !== null
        ? (rawPayload.__ghSubMeta as Record<string, any>)
        : {};
    const { __ghSubMeta: _omit, ...cleanPayload } = rawPayload;

    return {
      id: row.id,
      submitterCustomerId: row.submitterCustomerId,
      listingType: row.listingType,
      listingSource: row.listingSource,
      submissionStatus: row.submissionStatus,
      resaleListingId: row.resaleListingId ?? null,
      rentalListingId: row.rentalListingId ?? null,
      assignedReviewerId: row.assignedReviewerId ?? meta.assignedReviewerId ?? null,
      payload: cleanPayload,
      originalPayload: row.originalPayload ?? meta.originalPayload ?? null,
      curatedPayload: row.curatedPayload ?? meta.curatedPayload ?? null,
      reviewChecklist: row.reviewChecklist ?? meta.reviewChecklist ?? {},
      contactConfirmed:
        row.contactConfirmed !== undefined
          ? Boolean(row.contactConfirmed)
          : Boolean(meta.contactConfirmed),
      version:
        typeof row.version === 'number'
          ? row.version
          : typeof meta.version === 'number'
            ? meta.version
            : 1,
      submittedAt: row.submittedAt ? new Date(row.submittedAt) : null,
      reviewedAt: row.reviewedAt ? new Date(row.reviewedAt) : null,
      approvedAt: row.approvedAt ? new Date(row.approvedAt) : null,
      publishedAt: row.publishedAt
        ? new Date(row.publishedAt)
        : meta.publishedAt
          ? new Date(meta.publishedAt)
          : null,
      publishedByStaffId: row.publishedByStaffId ?? meta.publishedByStaffId ?? null,
      deactivatedAt: row.deactivatedAt
        ? new Date(row.deactivatedAt)
        : meta.deactivatedAt
          ? new Date(meta.deactivatedAt)
          : null,
      deactivatedByStaffId: row.deactivatedByStaffId ?? meta.deactivatedByStaffId ?? null,
      overrideReason: row.overrideReason ?? meta.overrideReason ?? null,
      overrideByStaffId: row.overrideByStaffId ?? meta.overrideByStaffId ?? null,
      overrideAt: row.overrideAt
        ? new Date(row.overrideAt)
        : meta.overrideAt
          ? new Date(meta.overrideAt)
          : null,
      withdrawnAt: row.withdrawnAt ? new Date(row.withdrawnAt) : null,
      createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt : new Date(row.updatedAt),
    };
  }

  private async dbSelectSubmissions(
    dbOrTx: any,
    whereCond?: any,
    orderByClauses?: any[]
  ): Promise<SubmissionRecord[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    let query = caps.hasExtendedSubmissionColumns
      ? dbOrTx.select().from(propertySubmissions)
      : dbOrTx.select(this.getLegacySubmissionSelection()).from(propertySubmissions);
    if (whereCond) {
      query = query.where(whereCond);
    }
    if (orderByClauses && orderByClauses.length > 0) {
      query = query.orderBy(...orderByClauses);
    }
    const rows = await query;
    return rows.map((r: any) => this.hydrateSubmissionRow(r));
  }

  private async dbInsertSubmission(
    dbOrTx: any,
    values: PropertySubmissionInsertRow
  ): Promise<SubmissionRecord> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasExtendedSubmissionColumns) {
      const [inserted] = await dbOrTx.insert(propertySubmissions).values(values).returning();
      return this.hydrateSubmissionRow(inserted);
    }

    const basePayload =
      typeof values.payload === 'object' && values.payload !== null
        ? (values.payload as Record<string, any>)
        : {};
    const { __ghSubMeta: _omit, ...cleanPayload } = basePayload;
    const packedPayload = {
      ...cleanPayload,
      __ghSubMeta: {
        assignedReviewerId: values.assignedReviewerId ?? null,
        originalPayload: values.originalPayload ?? null,
        curatedPayload: values.curatedPayload ?? null,
        reviewChecklist: values.reviewChecklist ?? {},
        contactConfirmed: Boolean(values.contactConfirmed),
        version: typeof values.version === 'number' ? values.version : 1,
        publishedAt: values.publishedAt ? values.publishedAt.toISOString() : null,
        publishedByStaffId: values.publishedByStaffId ?? null,
        deactivatedAt: values.deactivatedAt ? values.deactivatedAt.toISOString() : null,
        deactivatedByStaffId: values.deactivatedByStaffId ?? null,
        overrideReason: values.overrideReason ?? null,
        overrideByStaffId: values.overrideByStaffId ?? null,
        overrideAt: values.overrideAt ? values.overrideAt.toISOString() : null,
        duplicateFlags: [],
        changeRequests: [],
      },
    };

    const packedPayloadJson = JSON.stringify(packedPayload);
    const createdAtVal = values.createdAt ?? new Date();
    const updatedAtVal = values.updatedAt ?? createdAtVal;
    const insertRes: any = await dbOrTx.execute(sql`
      INSERT INTO property_submissions (
        id,
        submitter_customer_id,
        listing_type,
        listing_source,
        submission_status,
        resale_listing_id,
        rental_listing_id,
        payload,
        submitted_at,
        reviewed_at,
        approved_at,
        withdrawn_at,
        created_at,
        updated_at
      ) VALUES (
        ${values.id},
        ${values.submitterCustomerId},
        ${values.listingType},
        ${values.listingSource},
        ${values.submissionStatus},
        ${values.resaleListingId ?? null},
        ${values.rentalListingId ?? null},
        ${packedPayloadJson}::jsonb,
        ${values.submittedAt ?? null},
        ${values.reviewedAt ?? null},
        ${values.approvedAt ?? null},
        ${values.withdrawnAt ?? null},
        ${createdAtVal},
        ${updatedAtVal}
      )
      RETURNING
        id,
        submitter_customer_id AS "submitterCustomerId",
        listing_type AS "listingType",
        listing_source AS "listingSource",
        submission_status AS "submissionStatus",
        resale_listing_id AS "resaleListingId",
        rental_listing_id AS "rentalListingId",
        payload,
        submitted_at AS "submittedAt",
        reviewed_at AS "reviewedAt",
        approved_at AS "approvedAt",
        withdrawn_at AS "withdrawnAt",
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `);
    const rows = Array.isArray(insertRes?.rows) ? insertRes.rows : Array.isArray(insertRes) ? insertRes : [];
    const inserted = rows[0] || {
      id: values.id,
      submitterCustomerId: values.submitterCustomerId,
      listingType: values.listingType,
      listingSource: values.listingSource,
      submissionStatus: values.submissionStatus,
      resaleListingId: values.resaleListingId ?? null,
      rentalListingId: values.rentalListingId ?? null,
      payload: packedPayload,
      submittedAt: values.submittedAt ?? null,
      reviewedAt: values.reviewedAt ?? null,
      approvedAt: values.approvedAt ?? null,
      withdrawnAt: values.withdrawnAt ?? null,
      createdAt: createdAtVal,
      updatedAt: updatedAtVal,
    };

    return this.hydrateSubmissionRow(inserted);
  }

  private async dbUpdateSubmission(
    dbOrTx: any,
    id: string,
    patch: Partial<PropertySubmissionUpdateRow> & { __ghSubMetaPatch?: Record<string, any> },
    options?: {
      customerId?: string;
      allowedStatuses?: string[];
      expectedVersion?: number;
      requireUnlinked?: boolean;
    }
  ): Promise<SubmissionRecord[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasExtendedSubmissionColumns && !patch.__ghSubMetaPatch) {
      const whereConditions: any[] = [eq(propertySubmissions.id, id)];
      if (options?.customerId) {
        whereConditions.push(eq(propertySubmissions.submitterCustomerId, options.customerId));
      }
      if (options?.allowedStatuses && options.allowedStatuses.length > 0) {
        whereConditions.push(
          inArray(propertySubmissions.submissionStatus, options.allowedStatuses)
        );
      }
      if (typeof options?.expectedVersion === 'number') {
        whereConditions.push(eq(propertySubmissions.version, options.expectedVersion));
      }
      if (options?.requireUnlinked) {
        whereConditions.push(isNull(propertySubmissions.resaleListingId));
        whereConditions.push(isNull(propertySubmissions.rentalListingId));
      }

      const { __ghSubMetaPatch: _ignore, ...cleanPatch } = patch;
      const updatedRows = await dbOrTx
        .update(propertySubmissions)
        .set(cleanPatch)
        .where(and(...whereConditions))
        .returning();
      return updatedRows.map((r: any) => this.hydrateSubmissionRow(r));
    }

    const whereConditions: any[] = [eq(propertySubmissions.id, id)];
    if (options?.customerId) {
      whereConditions.push(eq(propertySubmissions.submitterCustomerId, options.customerId));
    }
    if (options?.allowedStatuses && options.allowedStatuses.length > 0) {
      whereConditions.push(
        inArray(propertySubmissions.submissionStatus, options.allowedStatuses)
      );
    }
    if (options?.requireUnlinked) {
      whereConditions.push(isNull(propertySubmissions.resaleListingId));
      whereConditions.push(isNull(propertySubmissions.rentalListingId));
    }

    const existingRows = await dbOrTx
      .select(this.getLegacySubmissionSelection())
      .from(propertySubmissions)
      .where(and(...whereConditions));
    const currentRaw = existingRows[0];
    if (!currentRaw) {
      return [];
    }

    const hydratedCurrent = this.hydrateSubmissionRow(currentRaw);
    if (
      options?.requireUnlinked &&
      Boolean(hydratedCurrent.resaleListingId || hydratedCurrent.rentalListingId)
    ) {
      return [];
    }
    const currentVersion = typeof hydratedCurrent.version === 'number' ? hydratedCurrent.version : 1;
    if (
      typeof options?.expectedVersion === 'number' &&
      currentVersion !== options.expectedVersion
    ) {
      return [];
    }

    const existingPayloadRaw =
      typeof currentRaw.payload === 'object' && currentRaw.payload !== null
        ? (currentRaw.payload as Record<string, any>)
        : {};
    const existingMeta =
      typeof existingPayloadRaw.__ghSubMeta === 'object' && existingPayloadRaw.__ghSubMeta !== null
        ? (existingPayloadRaw.__ghSubMeta as Record<string, any>)
        : {};

    const nextBasePayload =
      patch.payload !== undefined && typeof patch.payload === 'object' && patch.payload !== null
        ? (patch.payload as Record<string, any>)
        : (hydratedCurrent.payload as Record<string, any>);
    const { __ghSubMeta: _omit, ...cleanNextPayload } = nextBasePayload;

    const nextVersion =
      typeof patch.version === 'number'
        ? patch.version
        : patch.version !== undefined
          ? currentVersion + 1
          : currentVersion;

    const nextMeta: Record<string, any> = {
      ...existingMeta,
      assignedReviewerId:
        patch.assignedReviewerId !== undefined
          ? patch.assignedReviewerId
          : hydratedCurrent.assignedReviewerId ?? null,
      originalPayload:
        patch.originalPayload !== undefined
          ? patch.originalPayload
          : hydratedCurrent.originalPayload ?? null,
      curatedPayload:
        patch.curatedPayload !== undefined
          ? patch.curatedPayload
          : hydratedCurrent.curatedPayload ?? null,
      reviewChecklist:
        patch.reviewChecklist !== undefined
          ? patch.reviewChecklist
          : hydratedCurrent.reviewChecklist ?? {},
      contactConfirmed:
        patch.contactConfirmed !== undefined
          ? Boolean(patch.contactConfirmed)
          : Boolean(hydratedCurrent.contactConfirmed),
      version: nextVersion,
      publishedAt:
        patch.publishedAt !== undefined
          ? patch.publishedAt
            ? patch.publishedAt.toISOString()
            : null
          : hydratedCurrent.publishedAt
            ? hydratedCurrent.publishedAt.toISOString()
            : null,
      publishedByStaffId:
        patch.publishedByStaffId !== undefined
          ? patch.publishedByStaffId
          : hydratedCurrent.publishedByStaffId ?? null,
      deactivatedAt:
        patch.deactivatedAt !== undefined
          ? patch.deactivatedAt
            ? patch.deactivatedAt.toISOString()
            : null
          : hydratedCurrent.deactivatedAt
            ? hydratedCurrent.deactivatedAt.toISOString()
            : null,
      deactivatedByStaffId:
        patch.deactivatedByStaffId !== undefined
          ? patch.deactivatedByStaffId
          : hydratedCurrent.deactivatedByStaffId ?? null,
      overrideReason:
        patch.overrideReason !== undefined
          ? patch.overrideReason
          : hydratedCurrent.overrideReason ?? null,
      overrideByStaffId:
        patch.overrideByStaffId !== undefined
          ? patch.overrideByStaffId
          : hydratedCurrent.overrideByStaffId ?? null,
      overrideAt:
        patch.overrideAt !== undefined
          ? patch.overrideAt
            ? patch.overrideAt.toISOString()
            : null
          : hydratedCurrent.overrideAt
            ? hydratedCurrent.overrideAt.toISOString()
            : null,
      ...(patch.__ghSubMetaPatch || {}),
    };

    const legacyUpdateValues: Record<string, any> = {
      payload: {
        ...cleanNextPayload,
        __ghSubMeta: nextMeta,
      },
      updatedAt: patch.updatedAt ?? new Date(),
    };
    if (patch.listingType !== undefined) legacyUpdateValues.listingType = patch.listingType;
    if (patch.listingSource !== undefined) legacyUpdateValues.listingSource = patch.listingSource;
    if (patch.submissionStatus !== undefined)
      legacyUpdateValues.submissionStatus = patch.submissionStatus;
    if (patch.resaleListingId !== undefined)
      legacyUpdateValues.resaleListingId = patch.resaleListingId;
    if (patch.rentalListingId !== undefined)
      legacyUpdateValues.rentalListingId = patch.rentalListingId;
    if (patch.submittedAt !== undefined) legacyUpdateValues.submittedAt = patch.submittedAt;
    if (patch.reviewedAt !== undefined) legacyUpdateValues.reviewedAt = patch.reviewedAt;
    if (patch.approvedAt !== undefined) legacyUpdateValues.approvedAt = patch.approvedAt;
    if (patch.withdrawnAt !== undefined) legacyUpdateValues.withdrawnAt = patch.withdrawnAt;

    const updatedRows = await dbOrTx
      .update(propertySubmissions)
      .set(legacyUpdateValues)
      .where(and(...whereConditions))
      .returning(this.getLegacySubmissionSelection());

    return updatedRows.map((r: any) => this.hydrateSubmissionRow(r));
  }

  private async dbSelectReviews(
    dbOrTx: any,
    submissionIds: string[]
  ): Promise<SubmissionReviewRecord[]> {
    if (submissionIds.length === 0) return [];
    const caps = await this.getSchemaCapabilities(dbOrTx);
    const whereCond =
      submissionIds.length === 1
        ? eq(propertySubmissionReviews.submissionId, submissionIds[0])
        : inArray(propertySubmissionReviews.submissionId, submissionIds);

    if (caps.hasReviewMetadataColumn) {
      return await dbOrTx
        .select()
        .from(propertySubmissionReviews)
        .where(whereCond)
        .orderBy(asc(propertySubmissionReviews.createdAt));
    }

    const rows = await dbOrTx
      .select({
        id: propertySubmissionReviews.id,
        submissionId: propertySubmissionReviews.submissionId,
        staffUserId: propertySubmissionReviews.staffUserId,
        eventType: propertySubmissionReviews.eventType,
        previousStatus: propertySubmissionReviews.previousStatus,
        newStatus: propertySubmissionReviews.newStatus,
        internalNote: propertySubmissionReviews.internalNote,
        submitterFeedback: propertySubmissionReviews.submitterFeedback,
        createdAt: propertySubmissionReviews.createdAt,
      })
      .from(propertySubmissionReviews)
      .where(whereCond)
      .orderBy(asc(propertySubmissionReviews.createdAt));

    return rows.map((r: any) => ({ ...r, metadata: null }));
  }

  private async dbInsertReview(
    dbOrTx: any,
    values: PropertySubmissionReviewInsertRow
  ): Promise<void> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasReviewMetadataColumn) {
      await dbOrTx.insert(propertySubmissionReviews).values(values);
      return;
    }
    await dbOrTx.execute(sql`
      INSERT INTO property_submission_reviews (
        id,
        submission_id,
        staff_user_id,
        event_type,
        previous_status,
        new_status,
        internal_note,
        submitter_feedback,
        created_at
      ) VALUES (
        ${values.id},
        ${values.submissionId},
        ${values.staffUserId ?? null},
        ${values.eventType},
        ${values.previousStatus ?? null},
        ${values.newStatus},
        ${values.internalNote ?? null},
        ${values.submitterFeedback ?? null},
        ${values.createdAt ?? new Date()}
      )
    `);
  }

  private async dbSelectDuplicateFlags(
    dbOrTx: any,
    submissionId: string
  ): Promise<DuplicateFlagRecord[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasDuplicateFlagsTable) {
      return await dbOrTx
        .select()
        .from(propertySubmissionDuplicateFlags)
        .where(eq(propertySubmissionDuplicateFlags.submissionId, submissionId))
        .orderBy(desc(propertySubmissionDuplicateFlags.confidenceScore));
    }
    const rows = await dbOrTx
      .select(this.getLegacySubmissionSelection())
      .from(propertySubmissions)
      .where(eq(propertySubmissions.id, submissionId));
    const rawMeta = (rows[0]?.payload as any)?.__ghSubMeta;
    const list: any[] = Array.isArray(rawMeta?.duplicateFlags) ? rawMeta.duplicateFlags : [];
    return list.map((df) => ({
      ...df,
      createdAt: df.createdAt ? new Date(df.createdAt) : new Date(),
      updatedAt: df.updatedAt ? new Date(df.updatedAt) : new Date(),
      resolvedAt: df.resolvedAt ? new Date(df.resolvedAt) : null,
    }));
  }

  private async dbSelectChangeRequests(
    dbOrTx: any,
    submissionId: string,
    customerId?: string
  ): Promise<SubmissionChangeRequestRecord[]> {
    const caps = await this.getSchemaCapabilities(dbOrTx);
    if (caps.hasChangeRequestsTable) {
      const whereCond = customerId
        ? and(
            eq(propertySubmissionChangeRequests.submissionId, submissionId),
            eq(propertySubmissionChangeRequests.customerId, customerId)
          )
        : eq(propertySubmissionChangeRequests.submissionId, submissionId);
      const rows = await dbOrTx
        .select()
        .from(propertySubmissionChangeRequests)
        .where(whereCond)
        .orderBy(desc(propertySubmissionChangeRequests.createdAt));
      return rows as SubmissionChangeRequestRecord[];
    }
    const rows = await dbOrTx
      .select(this.getLegacySubmissionSelection())
      .from(propertySubmissions)
      .where(eq(propertySubmissions.id, submissionId));
    const rawMeta = (rows[0]?.payload as any)?.__ghSubMeta;
    const list: any[] = Array.isArray(rawMeta?.changeRequests) ? rawMeta.changeRequests : [];
    return list
      .filter((cr) => !customerId || cr.customerId === customerId)
      .map((cr) => ({
        ...cr,
        createdAt: cr.createdAt ? new Date(cr.createdAt) : new Date(),
        updatedAt: cr.updatedAt ? new Date(cr.updatedAt) : new Date(),
        resolvedAt: cr.resolvedAt ? new Date(cr.resolvedAt) : null,
      }));
  }

  async getPartnerEligibility(customerId: string): Promise<PartnerEligibilityStatus> {
    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const memProfile = memoryPartnerProfiles.get(customerId) || null;
      return evaluatePartnerEligibility(customerId, memProfile);
    }

    return await this.runWithPersistenceGuard(async () => {
      const [profile] = await backend.db
        .select({
          id: customerPartnerProfiles.id,
          customerId: customerPartnerProfiles.customerId,
          status: customerPartnerProfiles.status,
        })
        .from(customerPartnerProfiles)
        .where(eq(customerPartnerProfiles.customerId, customerId));

      return evaluatePartnerEligibility(customerId, profile || null);
    });
  }

  async setMemoryPartnerProfileForTesting(
    customerId: string,
    status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'REVOKED' | null
  ): Promise<void> {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test memory profile seeding requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    if (!status) {
      memoryPartnerProfiles.delete(customerId);
    } else {
      memoryPartnerProfiles.set(customerId, {
        id: `prof_${customerId}`,
        customerId,
        status,
      });
    }
  }

  async setMemoryCustomerAccountTypeForTesting(
    customerId: string,
    account: {
      accountType: 'OWNER' | 'LISTING_PARTNER' | null;
      name?: string | null;
      phone?: string | null;
      email?: string | null;
    } | null
  ): Promise<void> {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test memory customer seeding requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    if (!account) {
      memoryCustomerAccounts.delete(customerId);
    } else {
      memoryCustomerAccounts.set(customerId, {
        id: customerId,
        name: account.name ?? 'Test Submitter',
        phone: account.phone ?? null,
        email: account.email ?? null,
        accountType: account.accountType,
      });
    }
  }

  getReviewsForTesting(submissionId: string): SubmissionReviewRecord[] {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test review inspection requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    return [...(memoryReviews.get(submissionId) || [])];
  }

  getAttestationsForTesting(submissionId: string): PartnerAttestationRecord[] {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test attestation inspection requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    return [...(memoryAttestations.get(submissionId) || [])];
  }

  clearMemoryForTesting(): void {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Clearing test memory requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    memorySubmissions.clear();
    memoryReviews.clear();
    memoryAttestations.clear();
    memoryPartnerProfiles.clear();
    memorySubmissionMedia.clear();
    memoryDuplicateFlags.clear();
    memoryChangeRequests.clear();
    memoryCustomerAccounts.clear();
    memorySubmissionLocks.clear();
    this.inFlightTransitions.clear();
  }

  private async assertCustomerAccountTypeMatchesSource(
    backend: { mode: 'postgres'; db: DbClient } | { mode: 'memory' },
    customerId: string,
    listingSource: ListingSource
  ): Promise<void> {
    let accountType: string | null | undefined = undefined;
    if (backend.mode === 'memory') {
      accountType =
        memoryCustomerAccounts.get(customerId)?.accountType ??
        (await customerRepository.findById(customerId))?.accountType ??
        null;
    } else {
      const cust = await customerRepository.findById(customerId);
      if (!cust) {
        throw new PropertySubmissionDomainError('Customer account not found.', 404);
      }
      accountType = cust.accountType ?? null;
    }

    if (accountType === 'OWNER' && listingSource === 'PARTNER') {
      throw new PropertySubmissionDomainError(
        'Owner accounts cannot submit Listing Partner properties. Complete partner onboarding first.',
        403
      );
    }
    if (accountType === 'LISTING_PARTNER' && listingSource === 'OWNER') {
      throw new PropertySubmissionDomainError(
        'Listing Partner accounts must submit properties under the PARTNER source.',
        403
      );
    }

    if (listingSource === 'PARTNER') {
      const partnerCheck = await this.getPartnerEligibility(customerId);
      if (!partnerCheck.eligible) {
        throw new PropertySubmissionDomainError(partnerCheck.message, 403);
      }
    }
  }

  setSubmissionStatusForTesting(id: string, status: string): void {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test submission status mutation requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    const existing = memorySubmissions.get(id);
    if (!existing) {
      throw new PropertySubmissionDomainError('Submission not found in test memory', 404);
    }
    const now = new Date();
    memorySubmissions.set(id, {
      ...existing,
      submissionStatus: status,
      reviewedAt:
        status === 'UNDER_REVIEW' ||
        status === 'CHANGES_REQUESTED' ||
        status === 'APPROVED' ||
        status === 'REJECTED'
          ? now
          : existing.reviewedAt,
      approvedAt: status === 'APPROVED' ? now : existing.approvedAt,
      publishedAt: status === 'PUBLISHED' ? now : existing.publishedAt,
      deactivatedAt: status === 'DEACTIVATED' ? now : existing.deactivatedAt,
      withdrawnAt: status === 'WITHDRAWN' ? now : existing.withdrawnAt,
      updatedAt: now,
    });
  }

  addReviewEventForTesting(input: {
    submissionId: string;
    newStatus: string;
    eventType?: string;
    staffUserId?: string | null;
    internalNote?: string | null;
    submitterFeedback?: string | null;
    createdAt?: Date;
  }): SubmissionReviewRecord {
    if (!this.isTestMemoryActive()) {
      throw new PropertySubmissionPersistenceError(
        'Test review seeding requires NODE_ENV=test and explicit test memory activation.'
      );
    }
    const existing = memorySubmissions.get(input.submissionId);
    if (!existing) {
      throw new PropertySubmissionDomainError('Submission not found in test memory', 404);
    }
    const now = input.createdAt || new Date();
    const previousStatus = existing.submissionStatus;
    const rev: SubmissionReviewRecord = {
      id: `rev_${uuidv4()}`,
      submissionId: input.submissionId,
      staffUserId: input.staffUserId ?? null,
      eventType: input.eventType || input.newStatus,
      previousStatus,
      newStatus: input.newStatus,
      internalNote: input.internalNote ?? null,
      submitterFeedback: input.submitterFeedback ?? null,
      createdAt: now,
    };
    const list = memoryReviews.get(input.submissionId) || [];
    list.push(rev);
    memoryReviews.set(input.submissionId, list);

    memorySubmissions.set(input.submissionId, {
      ...existing,
      submissionStatus: input.newStatus,
      reviewedAt:
        input.newStatus === 'UNDER_REVIEW' ||
        input.newStatus === 'CHANGES_REQUESTED' ||
        input.newStatus === 'APPROVED' ||
        input.newStatus === 'REJECTED'
          ? now
          : existing.reviewedAt,
      approvedAt: input.newStatus === 'APPROVED' ? now : existing.approvedAt,
      publishedAt: input.newStatus === 'PUBLISHED' ? now : existing.publishedAt,
      deactivatedAt: input.newStatus === 'DEACTIVATED' ? now : existing.deactivatedAt,
      withdrawnAt: input.newStatus === 'WITHDRAWN' ? now : existing.withdrawnAt,
      updatedAt: now,
    });

    return rev;
  }

  async createDraft(input: CreateSubmissionInput): Promise<SubmissionRecord> {
    const backend = this.resolvePersistenceBackend();

    await this.assertCustomerAccountTypeMatchesSource(
      backend,
      input.submitterCustomerId,
      input.listingSource
    );

    const id = `sub_${uuidv4()}`;
    const now = new Date();
    const initialPayload: Record<string, unknown> = {
      listingType: input.listingType,
      listingSource: input.listingSource,
      ...(typeof input.payload === 'object' && input.payload !== null ? input.payload : {}),
    };

    if (backend.mode === 'memory') {
      const record: SubmissionRecord = {
        id,
        submitterCustomerId: input.submitterCustomerId,
        listingType: input.listingType,
        listingSource: input.listingSource,
        submissionStatus: 'DRAFT',
        resaleListingId: null,
        rentalListingId: null,
        assignedReviewerId: null,
        payload: initialPayload,
        originalPayload: null,
        curatedPayload: null,
        reviewChecklist: {},
        contactConfirmed: false,
        version: 1,
        submittedAt: null,
        reviewedAt: null,
        approvedAt: null,
        publishedAt: null,
        publishedByStaffId: null,
        deactivatedAt: null,
        deactivatedByStaffId: null,
        overrideReason: null,
        overrideByStaffId: null,
        overrideAt: null,
        withdrawnAt: null,
        createdAt: now,
        updatedAt: now,
      };
      memorySubmissions.set(id, record);
      return record;
    }

    return await this.runWithPersistenceGuard(async () => {
      const insertValues: PropertySubmissionInsertRow = {
        id,
        submitterCustomerId: input.submitterCustomerId,
        listingType: input.listingType,
        listingSource: input.listingSource,
        submissionStatus: 'DRAFT',
        payload: initialPayload,
        originalPayload: null,
        curatedPayload: null,
        reviewChecklist: {},
        contactConfirmed: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      return await this.dbInsertSubmission(backend.db, insertValues);
    });
  }

  async getById(id: string, customerId?: string): Promise<SubmissionRecord | null> {
    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const existing = memorySubmissions.get(id) || null;
      if (!existing) return null;
      if (customerId && existing.submitterCustomerId !== customerId) {
        return null;
      }
      return existing;
    }

    return await this.runWithPersistenceGuard(async () => {
      const conditions = [eq(propertySubmissions.id, id)];
      if (customerId) {
        conditions.push(eq(propertySubmissions.submitterCustomerId, customerId));
      }

      const [sub] = await this.dbSelectSubmissions(backend.db, and(...conditions));
      return sub || null;
    });
  }

  async getByCustomer(customerId: string): Promise<SubmissionRecord[]> {
    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      return Array.from(memorySubmissions.values())
        .filter((s) => s.submitterCustomerId === customerId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    }

    return await this.runWithPersistenceGuard(async () => {
      return await this.dbSelectSubmissions(
        backend.db,
        eq(propertySubmissions.submitterCustomerId, customerId),
        [desc(propertySubmissions.updatedAt)]
      );
    });
  }

  async getSubmissionDetailForCustomer(
    id: string,
    customerId: string
  ): Promise<CustomerSubmissionDetail> {
    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const existing = memorySubmissions.get(id) || null;
      if (!existing || existing.submitterCustomerId !== customerId) {
        throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
      }
      const mediaList = [...(memorySubmissionMedia.get(id) || [])].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
      );
      const reviewList = [...(memoryReviews.get(id) || [])];
      const changeReqList = [...(memoryChangeRequests.get(id) || [])].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
      );

      let publishedSlug: string | null = null;
      let linkedListing: LiveLinkedListingSnapshot | null = null;
      if (existing.resaleListingId) {
        const rl = await resaleListingRepository.findById(existing.resaleListingId);
        if (rl) {
          publishedSlug = rl.slug ?? null;
          const [proj, loc, rlMedia] = await Promise.all([
            rl.projectId ? projectRepository.findById(rl.projectId) : Promise.resolve(null),
            rl.locationId ? locationRepository.findById(rl.locationId) : Promise.resolve(null),
            resaleListingRepository.findMediaByListingId(rl.id),
          ]);
          const sortedRlMedia = [...rlMedia].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          const featuredRlMedia = sortedRlMedia.find((m) => m.isFeatured) || sortedRlMedia[0] || null;
          linkedListing = {
            listingId: rl.id,
            listingType: 'RESALE',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
            propertyType: rl.propertyType ?? null,
            typology: rl.typology ?? null,
            bedroomCount: rl.bedroomCount ?? null,
            configuration: rl.configuration ?? null,
            carpetArea: rl.carpetArea ?? null,
            builtUpArea: rl.builtUpArea ?? null,
            superBuiltUpArea: rl.superBuiltUpArea ?? null,
            plotArea: rl.plotArea ?? null,
            askingPrice: rl.askingPrice ?? null,
            projectId: rl.projectId ?? null,
            projectName: proj?.name ?? null,
            locationId: rl.locationId ?? null,
            locationName: loc?.name ?? null,
            customLocalityDisplay: rl.customLocalityDisplay ?? null,
            customProjectDisplay: rl.customProjectDisplay ?? null,
            coverPhotoUrl: featuredRlMedia?.url ?? null,
            photoCount: sortedRlMedia.length,
            description: rl.description ?? null,
          };
        }
      } else if (existing.rentalListingId) {
        const rl = await rentalListingRepository.findById(existing.rentalListingId);
        if (rl) {
          publishedSlug = rl.slug ?? null;
          const [proj, loc, rlMedia] = await Promise.all([
            rl.projectId ? projectRepository.findById(rl.projectId) : Promise.resolve(null),
            rl.locationId ? locationRepository.findById(rl.locationId) : Promise.resolve(null),
            rentalListingRepository.findMediaByListingId(rl.id),
          ]);
          const sortedRlMedia = [...rlMedia].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          const featuredRlMedia = sortedRlMedia.find((m) => m.isFeatured) || sortedRlMedia[0] || null;
          linkedListing = {
            listingId: rl.id,
            listingType: 'RENTAL',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
            propertyType: rl.propertyType ?? null,
            typology: rl.typology ?? null,
            bedroomCount: rl.bedroomCount ?? null,
            configuration: rl.configuration ?? null,
            carpetArea: rl.carpetArea ?? null,
            builtUpArea: rl.builtUpArea ?? null,
            superBuiltUpArea: rl.superBuiltUpArea ?? null,
            plotArea: rl.plotArea ?? null,
            monthlyRent: rl.monthlyRent ?? null,
            maintenance: rl.maintenance ?? null,
            securityDeposit: rl.securityDeposit ?? null,
            projectId: rl.projectId ?? null,
            projectName: proj?.name ?? null,
            locationId: rl.locationId ?? null,
            locationName: loc?.name ?? null,
            customLocalityDisplay: rl.customLocalityDisplay ?? null,
            customProjectDisplay: rl.customProjectDisplay ?? null,
            coverPhotoUrl: featuredRlMedia?.url ?? null,
            photoCount: sortedRlMedia.length,
            description: rl.description ?? null,
          };
        }
      }

      const summary = computeSubmissionSummary(
        existing,
        mediaList,
        reviewList,
        publishedSlug,
        linkedListing
      );
      const photos = Array.isArray(summary.payload.photos)
        ? (summary.payload.photos as SubmissionPhotoItem[])
        : [];
      const sanitizedReviews = [...reviewList]
        .filter((r) => r.eventType !== 'INTERNAL_NOTE')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(sanitizeReviewForCustomer);

      const hydratedSubmission: SubmissionRecord = {
        ...existing,
        payload: summary.payload,
      };

      return {
        ...summary,
        submission: hydratedSubmission,
        photos,
        reviews: sanitizedReviews,
        changeRequests: changeReqList.map((cr) => ({
          id: cr.id,
          requestType: cr.requestType,
          reason: cr.reason,
          requestedChanges: cr.requestedChanges,
          status: cr.status,
          staffResponse: cr.staffResponse,
          resolvedAt: cr.resolvedAt ? cr.resolvedAt.toISOString() : null,
          createdAt: cr.createdAt.toISOString(),
        })),
      };
    }

    return await this.runWithPersistenceGuard(async () => {
      const [sub] = await this.dbSelectSubmissions(
        backend.db,
        and(
          eq(propertySubmissions.id, id),
          eq(propertySubmissions.submitterCustomerId, customerId)
        )
      );

      if (!sub) {
        throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
      }

      const [mediaRows, reviewRows, changeReqRows] = await Promise.all([
        this.dbSelectMediaAssets(
          backend.db,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, id)),
          [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
        ),
        this.dbSelectReviews(backend.db, [id]),
        this.dbSelectChangeRequests(backend.db, id),
      ]);

      let publishedSlug: string | null = null;
      let linkedListing: LiveLinkedListingSnapshot | null = null;
      if (sub.resaleListingId) {
        const [rl] = await backend.db
          .select({
            id: resaleListings.id,
            slug: resaleListings.slug,
            lifecycleStatus: resaleListings.lifecycleStatus,
            verificationStatus: resaleListings.verificationStatus,
            propertyType: resaleListings.propertyType,
            typology: resaleListings.typology,
            bedroomCount: resaleListings.bedroomCount,
            configuration: resaleListings.configuration,
            carpetArea: resaleListings.carpetArea,
            builtUpArea: resaleListings.builtUpArea,
            superBuiltUpArea: resaleListings.superBuiltUpArea,
            plotArea: resaleListings.plotArea,
            askingPrice: resaleListings.askingPrice,
            projectId: resaleListings.projectId,
            locationId: resaleListings.locationId,
            customLocalityDisplay: resaleListings.customLocalityDisplay,
            customProjectDisplay: resaleListings.customProjectDisplay,
            description: resaleListings.description,
          })
          .from(resaleListings)
          .where(eq(resaleListings.id, sub.resaleListingId))
          .limit(1);
        if (rl) {
          publishedSlug = rl.slug ?? null;
          const [projRows, locRows, rlMediaRows] = await Promise.all([
            rl.projectId
              ? backend.db
                  .select({ id: projects.id, name: projects.name, locationId: projects.locationId })
                  .from(projects)
                  .where(eq(projects.id, rl.projectId))
                  .limit(1)
              : Promise.resolve([]),
            rl.locationId
              ? backend.db
                  .select({ id: locations.id, name: locations.name })
                  .from(locations)
                  .where(eq(locations.id, rl.locationId))
                  .limit(1)
              : Promise.resolve([]),
            backend.db
              .select({
                url: resaleListingMedia.url,
                isFeatured: resaleListingMedia.isFeatured,
                sortOrder: resaleListingMedia.sortOrder,
              })
              .from(resaleListingMedia)
              .where(eq(resaleListingMedia.resaleListingId, rl.id))
              .orderBy(asc(resaleListingMedia.sortOrder)),
          ]);
          const proj = projRows[0] ?? null;
          let locName = locRows[0]?.name ?? null;
          if (!locName && proj?.locationId) {
            const [pLoc] = await backend.db
              .select({ name: locations.name })
              .from(locations)
              .where(eq(locations.id, proj.locationId))
              .limit(1);
            locName = pLoc?.name ?? null;
          }
          const featuredRlMedia = rlMediaRows.find((m) => m.isFeatured) || rlMediaRows[0] || null;
          linkedListing = {
            listingId: rl.id,
            listingType: 'RESALE',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
            propertyType: rl.propertyType ?? null,
            typology: rl.typology ?? null,
            bedroomCount: rl.bedroomCount !== null ? Number(rl.bedroomCount) : null,
            configuration: rl.configuration ?? null,
            carpetArea: rl.carpetArea !== null ? Number(rl.carpetArea) : null,
            builtUpArea: rl.builtUpArea !== null ? Number(rl.builtUpArea) : null,
            superBuiltUpArea: rl.superBuiltUpArea !== null ? Number(rl.superBuiltUpArea) : null,
            plotArea: rl.plotArea !== null ? Number(rl.plotArea) : null,
            askingPrice: rl.askingPrice !== null ? Number(rl.askingPrice) : null,
            projectId: rl.projectId ?? null,
            projectName: proj?.name ?? null,
            locationId: rl.locationId ?? null,
            locationName: locName,
            customLocalityDisplay: rl.customLocalityDisplay ?? null,
            customProjectDisplay: rl.customProjectDisplay ?? null,
            coverPhotoUrl: featuredRlMedia?.url ?? null,
            photoCount: rlMediaRows.length,
            description: rl.description ?? null,
          };
        }
      } else if (sub.rentalListingId) {
        const [rl] = await backend.db
          .select({
            id: rentalListings.id,
            slug: rentalListings.slug,
            lifecycleStatus: rentalListings.lifecycleStatus,
            verificationStatus: rentalListings.verificationStatus,
            propertyType: rentalListings.propertyType,
            typology: rentalListings.typology,
            bedroomCount: rentalListings.bedroomCount,
            configuration: rentalListings.configuration,
            carpetArea: rentalListings.carpetArea,
            builtUpArea: rentalListings.builtUpArea,
            superBuiltUpArea: rentalListings.superBuiltUpArea,
            plotArea: rentalListings.plotArea,
            monthlyRent: rentalListings.monthlyRent,
            maintenance: rentalListings.maintenance,
            securityDeposit: rentalListings.securityDeposit,
            projectId: rentalListings.projectId,
            locationId: rentalListings.locationId,
            customLocalityDisplay: rentalListings.customLocalityDisplay,
            customProjectDisplay: rentalListings.customProjectDisplay,
            description: rentalListings.description,
          })
          .from(rentalListings)
          .where(eq(rentalListings.id, sub.rentalListingId))
          .limit(1);
        if (rl) {
          publishedSlug = rl.slug ?? null;
          const [projRows, locRows, rlMediaRows] = await Promise.all([
            rl.projectId
              ? backend.db
                  .select({ id: projects.id, name: projects.name, locationId: projects.locationId })
                  .from(projects)
                  .where(eq(projects.id, rl.projectId))
                  .limit(1)
              : Promise.resolve([]),
            rl.locationId
              ? backend.db
                  .select({ id: locations.id, name: locations.name })
                  .from(locations)
                  .where(eq(locations.id, rl.locationId))
                  .limit(1)
              : Promise.resolve([]),
            backend.db
              .select({
                url: rentalListingMedia.url,
                isFeatured: rentalListingMedia.isFeatured,
                sortOrder: rentalListingMedia.sortOrder,
              })
              .from(rentalListingMedia)
              .where(eq(rentalListingMedia.rentalListingId, rl.id))
              .orderBy(asc(rentalListingMedia.sortOrder)),
          ]);
          const proj = projRows[0] ?? null;
          let locName = locRows[0]?.name ?? null;
          if (!locName && proj?.locationId) {
            const [pLoc] = await backend.db
              .select({ name: locations.name })
              .from(locations)
              .where(eq(locations.id, proj.locationId))
              .limit(1);
            locName = pLoc?.name ?? null;
          }
          const featuredRlMedia = rlMediaRows.find((m) => m.isFeatured) || rlMediaRows[0] || null;
          linkedListing = {
            listingId: rl.id,
            listingType: 'RENTAL',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
            propertyType: rl.propertyType ?? null,
            typology: rl.typology ?? null,
            bedroomCount: rl.bedroomCount !== null ? Number(rl.bedroomCount) : null,
            configuration: rl.configuration ?? null,
            carpetArea: rl.carpetArea !== null ? Number(rl.carpetArea) : null,
            builtUpArea: rl.builtUpArea !== null ? Number(rl.builtUpArea) : null,
            superBuiltUpArea: rl.superBuiltUpArea !== null ? Number(rl.superBuiltUpArea) : null,
            plotArea: rl.plotArea !== null ? Number(rl.plotArea) : null,
            monthlyRent: rl.monthlyRent !== null ? Number(rl.monthlyRent) : null,
            maintenance: rl.maintenance !== null ? Number(rl.maintenance) : null,
            securityDeposit: rl.securityDeposit !== null ? Number(rl.securityDeposit) : null,
            projectId: rl.projectId ?? null,
            projectName: proj?.name ?? null,
            locationId: rl.locationId ?? null,
            locationName: locName,
            customLocalityDisplay: rl.customLocalityDisplay ?? null,
            customProjectDisplay: rl.customProjectDisplay ?? null,
            coverPhotoUrl: featuredRlMedia?.url ?? null,
            photoCount: rlMediaRows.length,
            description: rl.description ?? null,
          };
        }
      }

      const mediaList = mediaRows.map(mapDbRowToSubmissionMediaRecord);
      const summary = computeSubmissionSummary(
        sub,
        mediaList,
        reviewRows,
        publishedSlug,
        linkedListing
      );
      const photos = Array.isArray(summary.payload.photos)
        ? (summary.payload.photos as SubmissionPhotoItem[])
        : [];
      const sanitizedReviews = [...reviewRows]
        .filter((r) => r.eventType !== 'INTERNAL_NOTE')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(sanitizeReviewForCustomer);

      const hydratedSubmission: SubmissionRecord = {
        ...sub,
        payload: summary.payload,
      };

      return {
        ...summary,
        submission: hydratedSubmission,
        photos,
        reviews: sanitizedReviews,
        changeRequests: changeReqRows.map((cr) => ({
          id: cr.id,
          requestType: cr.requestType === 'REMOVAL' ? 'REMOVAL' : 'CORRECTION',
          reason: cr.reason,
          requestedChanges: (cr.requestedChanges as Record<string, unknown> | null) || null,
          status: cr.status,
          staffResponse: cr.staffResponse ?? null,
          resolvedAt: cr.resolvedAt ? cr.resolvedAt.toISOString() : null,
          createdAt: cr.createdAt.toISOString(),
        })),
      };
    });
  }

  async listCustomerSubmissionsPaginated(
    customerId: string,
    options?: ListCustomerSubmissionsOptions
  ): Promise<PaginatedCustomerSubmissionsResult> {
    const rawPage = Number(options?.page ?? 1);
    const rawLimit = Number(options?.limit ?? 12);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.floor(rawLimit), 50) : 12;
    const statusFilterList = resolveStatusFilterList(options?.status);

    const backend = this.resolvePersistenceBackend();

    if (backend.mode === 'memory') {
      const allForCustomer = Array.from(memorySubmissions.values())
        .filter((s) => s.submitterCustomerId === customerId)
        .sort(
          (a, b) =>
            b.updatedAt.getTime() - a.updatedAt.getTime() ||
            b.createdAt.getTime() - a.createdAt.getTime()
        );

      const countsByStatus = {
        ALL: allForCustomer.length,
        DRAFT: allForCustomer.filter((s) => s.submissionStatus === 'DRAFT').length,
        SUBMITTED_OR_REVIEW: allForCustomer.filter(
          (s) => s.submissionStatus === 'SUBMITTED' || s.submissionStatus === 'UNDER_REVIEW'
        ).length,
        CHANGES_REQUESTED: allForCustomer.filter((s) => s.submissionStatus === 'CHANGES_REQUESTED')
          .length,
        APPROVED: allForCustomer.filter((s) => s.submissionStatus === 'APPROVED').length,
        PUBLISHED: allForCustomer.filter((s) => s.submissionStatus === 'PUBLISHED').length,
        DEACTIVATED: allForCustomer.filter((s) => s.submissionStatus === 'DEACTIVATED').length,
        WITHDRAWN_OR_CLOSED: allForCustomer.filter(
          (s) =>
            s.submissionStatus === 'WITHDRAWN' ||
            s.submissionStatus === 'WITHDRAWAL_REQUESTED' ||
            s.submissionStatus === 'REJECTED'
        ).length,
      };

      const filtered = statusFilterList
        ? allForCustomer.filter((s) => statusFilterList.includes(s.submissionStatus))
        : allForCustomer;

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      const pagedRecords = filtered.slice(offset, offset + limit);

      const items = await Promise.all(
        pagedRecords.map(async (sub) => {
          const mediaList = memorySubmissionMedia.get(sub.id) || [];
          const reviewList = memoryReviews.get(sub.id) || [];
          let slug: string | null = null;
          let linkedListing: LiveLinkedListingSnapshot | null = null;
          if (sub.resaleListingId) {
            const rl = await resaleListingRepository.findById(sub.resaleListingId);
            if (rl) {
              slug = rl.slug ?? null;
              const [proj, loc, rlMedia] = await Promise.all([
                rl.projectId ? projectRepository.findById(rl.projectId) : Promise.resolve(null),
                rl.locationId ? locationRepository.findById(rl.locationId) : Promise.resolve(null),
                resaleListingRepository.findMediaByListingId(rl.id),
              ]);
              const sortedRlMedia = [...rlMedia].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
              const featuredRlMedia = sortedRlMedia.find((m) => m.isFeatured) || sortedRlMedia[0] || null;
              linkedListing = {
                listingId: rl.id,
                listingType: 'RESALE',
                slug: rl.slug ?? null,
                lifecycleStatus: rl.lifecycleStatus ?? null,
                verificationStatus: rl.verificationStatus ?? null,
                propertyType: rl.propertyType ?? null,
                typology: rl.typology ?? null,
                bedroomCount: rl.bedroomCount ?? null,
                configuration: rl.configuration ?? null,
                carpetArea: rl.carpetArea ?? null,
                builtUpArea: rl.builtUpArea ?? null,
                superBuiltUpArea: rl.superBuiltUpArea ?? null,
                plotArea: rl.plotArea ?? null,
                askingPrice: rl.askingPrice ?? null,
                projectId: rl.projectId ?? null,
                projectName: proj?.name ?? null,
                locationId: rl.locationId ?? null,
                locationName: loc?.name ?? null,
                customLocalityDisplay: rl.customLocalityDisplay ?? null,
                customProjectDisplay: rl.customProjectDisplay ?? null,
                coverPhotoUrl: featuredRlMedia?.url ?? null,
                photoCount: sortedRlMedia.length,
                description: rl.description ?? null,
              };
            }
          } else if (sub.rentalListingId) {
            const rl = await rentalListingRepository.findById(sub.rentalListingId);
            if (rl) {
              slug = rl.slug ?? null;
              const [proj, loc, rlMedia] = await Promise.all([
                rl.projectId ? projectRepository.findById(rl.projectId) : Promise.resolve(null),
                rl.locationId ? locationRepository.findById(rl.locationId) : Promise.resolve(null),
                rentalListingRepository.findMediaByListingId(rl.id),
              ]);
              const sortedRlMedia = [...rlMedia].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
              const featuredRlMedia = sortedRlMedia.find((m) => m.isFeatured) || sortedRlMedia[0] || null;
              linkedListing = {
                listingId: rl.id,
                listingType: 'RENTAL',
                slug: rl.slug ?? null,
                lifecycleStatus: rl.lifecycleStatus ?? null,
                verificationStatus: rl.verificationStatus ?? null,
                propertyType: rl.propertyType ?? null,
                typology: rl.typology ?? null,
                bedroomCount: rl.bedroomCount ?? null,
                configuration: rl.configuration ?? null,
                carpetArea: rl.carpetArea ?? null,
                builtUpArea: rl.builtUpArea ?? null,
                superBuiltUpArea: rl.superBuiltUpArea ?? null,
                plotArea: rl.plotArea ?? null,
                monthlyRent: rl.monthlyRent ?? null,
                maintenance: rl.maintenance ?? null,
                securityDeposit: rl.securityDeposit ?? null,
                projectId: rl.projectId ?? null,
                projectName: proj?.name ?? null,
                locationId: rl.locationId ?? null,
                locationName: loc?.name ?? null,
                customLocalityDisplay: rl.customLocalityDisplay ?? null,
                customProjectDisplay: rl.customProjectDisplay ?? null,
                coverPhotoUrl: featuredRlMedia?.url ?? null,
                photoCount: sortedRlMedia.length,
                description: rl.description ?? null,
              };
            }
          }
          return computeSubmissionSummary(sub, mediaList, reviewList, slug, linkedListing);
        })
      );

      const hydratedSubmissions = pagedRecords.map((sub, idx) => ({
        ...sub,
        payload: items[idx].payload,
      }));

      return {
        items,
        submissions: hydratedSubmissions,
        pagination: {
          total,
          page,
          limit,
          totalPages,
        },
        countsByStatus,
      };
    }

    return await this.runWithPersistenceGuard(async () => {
      const compact = Boolean(options?.compact);
      const caps = await this.getSchemaCapabilities(backend.db);

      const pageWhere = statusFilterList
        ? and(
            eq(propertySubmissions.submitterCustomerId, customerId),
            inArray(propertySubmissions.submissionStatus, statusFilterList)
          )
        : eq(propertySubmissions.submitterCustomerId, customerId);

      const offset = (page - 1) * limit;

      // Run lightweight SQL GROUP BY counts and projected LIMIT/OFFSET page query in parallel
      // Explicitly omit heavy originalPayload, curatedPayload, reviewChecklist JSONB columns
      const dashboardSelection = caps.hasExtendedSubmissionColumns
        ? {
            id: propertySubmissions.id,
            submitterCustomerId: propertySubmissions.submitterCustomerId,
            listingType: propertySubmissions.listingType,
            listingSource: propertySubmissions.listingSource,
            submissionStatus: propertySubmissions.submissionStatus,
            resaleListingId: propertySubmissions.resaleListingId,
            rentalListingId: propertySubmissions.rentalListingId,
            assignedReviewerId: propertySubmissions.assignedReviewerId,
            payload: propertySubmissions.payload,
            contactConfirmed: propertySubmissions.contactConfirmed,
            version: propertySubmissions.version,
            submittedAt: propertySubmissions.submittedAt,
            reviewedAt: propertySubmissions.reviewedAt,
            approvedAt: propertySubmissions.approvedAt,
            publishedAt: propertySubmissions.publishedAt,
            publishedByStaffId: propertySubmissions.publishedByStaffId,
            deactivatedAt: propertySubmissions.deactivatedAt,
            deactivatedByStaffId: propertySubmissions.deactivatedByStaffId,
            overrideReason: propertySubmissions.overrideReason,
            overrideByStaffId: propertySubmissions.overrideByStaffId,
            overrideAt: propertySubmissions.overrideAt,
            withdrawnAt: propertySubmissions.withdrawnAt,
            createdAt: propertySubmissions.createdAt,
            updatedAt: propertySubmissions.updatedAt,
          }
        : this.getLegacySubmissionSelection();

      const [statusCountRows, rawPagedRows] = await Promise.all([
        backend.db
          .select({
            status: propertySubmissions.submissionStatus,
            count: sql<number>`count(*)::int`,
          })
          .from(propertySubmissions)
          .where(eq(propertySubmissions.submitterCustomerId, customerId))
          .groupBy(propertySubmissions.submissionStatus),

        backend.db
          .select(dashboardSelection)
          .from(propertySubmissions)
          .where(pageWhere)
          .orderBy(desc(propertySubmissions.updatedAt), desc(propertySubmissions.createdAt))
          .limit(limit)
          .offset(offset),
      ]);

      const rawCountMap = new Map<string, number>();
      let totalAll = 0;
      for (const row of statusCountRows) {
        const cnt = Number(row.count) || 0;
        rawCountMap.set(row.status, cnt);
        totalAll += cnt;
      }

      const countsByStatus = {
        ALL: totalAll,
        DRAFT: rawCountMap.get('DRAFT') || 0,
        SUBMITTED_OR_REVIEW:
          (rawCountMap.get('SUBMITTED') || 0) + (rawCountMap.get('UNDER_REVIEW') || 0),
        CHANGES_REQUESTED: rawCountMap.get('CHANGES_REQUESTED') || 0,
        APPROVED: rawCountMap.get('APPROVED') || 0,
        PUBLISHED: rawCountMap.get('PUBLISHED') || 0,
        DEACTIVATED: rawCountMap.get('DEACTIVATED') || 0,
        WITHDRAWN_OR_CLOSED:
          (rawCountMap.get('WITHDRAWN') || 0) +
          (rawCountMap.get('WITHDRAWAL_REQUESTED') || 0) +
          (rawCountMap.get('REJECTED') || 0),
      };

      const total = statusFilterList
        ? statusFilterList.reduce((acc, st) => acc + (rawCountMap.get(st) || 0), 0)
        : totalAll;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const pagedRecords = rawPagedRows.map((r: any) => this.hydrateSubmissionRow(r));

      if (pagedRecords.length === 0) {
        return {
          items: [],
          submissions: [],
          pagination: {
            total,
            page,
            limit,
            totalPages,
          },
          countsByStatus,
        };
      }

      const pagedIds = pagedRecords.map((s) => s.id);
      // In compact mode, only fetch reviews for cards that surface feedback badges (CHANGES_REQUESTED / REJECTED / DEACTIVATED);
      // full activity timeline is lazy-loaded via GET /api/customer/submissions/:id when expanded.
      const reviewTargetIds = compact
        ? pagedRecords
            .filter((s) =>
              ['CHANGES_REQUESTED', 'REJECTED', 'DEACTIVATED'].includes(s.submissionStatus)
            )
            .map((s) => s.id)
        : pagedIds;

      const resaleIds = pagedRecords
        .map((s) => s.resaleListingId)
        .filter((x): x is string => Boolean(x));
      const rentalIds = pagedRecords
        .map((s) => s.rentalListingId)
        .filter((x): x is string => Boolean(x));

      const [allMediaRows, allReviewRows, resaleLiveRows, rentalLiveRows, resaleMediaRows, rentalMediaRows] =
        await Promise.all([
          this.dbSelectMediaAssets(
            backend.db,
            and(
              eq(mediaAssets.entityType, 'SUBMISSION'),
              inArray(mediaAssets.entityId, pagedIds)
            ),
            [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
          ),
          reviewTargetIds.length > 0
            ? this.dbSelectReviews(backend.db, reviewTargetIds)
            : Promise.resolve([]),
          resaleIds.length > 0
            ? backend.db
                .select({
                  id: resaleListings.id,
                  slug: resaleListings.slug,
                  lifecycleStatus: resaleListings.lifecycleStatus,
                  verificationStatus: resaleListings.verificationStatus,
                  propertyType: resaleListings.propertyType,
                  typology: resaleListings.typology,
                  bedroomCount: resaleListings.bedroomCount,
                  configuration: resaleListings.configuration,
                  carpetArea: resaleListings.carpetArea,
                  builtUpArea: resaleListings.builtUpArea,
                  superBuiltUpArea: resaleListings.superBuiltUpArea,
                  plotArea: resaleListings.plotArea,
                  askingPrice: resaleListings.askingPrice,
                  projectId: resaleListings.projectId,
                  locationId: resaleListings.locationId,
                  customLocalityDisplay: resaleListings.customLocalityDisplay,
                  customProjectDisplay: resaleListings.customProjectDisplay,
                })
                .from(resaleListings)
                .where(inArray(resaleListings.id, resaleIds))
            : Promise.resolve([]),
          rentalIds.length > 0
            ? backend.db
                .select({
                  id: rentalListings.id,
                  slug: rentalListings.slug,
                  lifecycleStatus: rentalListings.lifecycleStatus,
                  verificationStatus: rentalListings.verificationStatus,
                  propertyType: rentalListings.propertyType,
                  typology: rentalListings.typology,
                  bedroomCount: rentalListings.bedroomCount,
                  configuration: rentalListings.configuration,
                  carpetArea: rentalListings.carpetArea,
                  builtUpArea: rentalListings.builtUpArea,
                  superBuiltUpArea: rentalListings.superBuiltUpArea,
                  plotArea: rentalListings.plotArea,
                  monthlyRent: rentalListings.monthlyRent,
                  maintenance: rentalListings.maintenance,
                  securityDeposit: rentalListings.securityDeposit,
                  projectId: rentalListings.projectId,
                  locationId: rentalListings.locationId,
                  customLocalityDisplay: rentalListings.customLocalityDisplay,
                  customProjectDisplay: rentalListings.customProjectDisplay,
                })
                .from(rentalListings)
                .where(inArray(rentalListings.id, rentalIds))
            : Promise.resolve([]),
          resaleIds.length > 0
            ? backend.db
                .select({
                  listingId: resaleListingMedia.resaleListingId,
                  url: resaleListingMedia.url,
                  isFeatured: resaleListingMedia.isFeatured,
                  sortOrder: resaleListingMedia.sortOrder,
                })
                .from(resaleListingMedia)
                .where(inArray(resaleListingMedia.resaleListingId, resaleIds))
                .orderBy(asc(resaleListingMedia.sortOrder))
            : Promise.resolve([]),
          rentalIds.length > 0
            ? backend.db
                .select({
                  listingId: rentalListingMedia.rentalListingId,
                  url: rentalListingMedia.url,
                  isFeatured: rentalListingMedia.isFeatured,
                  sortOrder: rentalListingMedia.sortOrder,
                })
                .from(rentalListingMedia)
                .where(inArray(rentalListingMedia.rentalListingId, rentalIds))
                .orderBy(asc(rentalListingMedia.sortOrder))
            : Promise.resolve([]),
        ]);

      const referencedProjectIds = Array.from(
        new Set(
          [...resaleLiveRows, ...rentalLiveRows]
            .map((r) => r.projectId)
            .filter((x): x is string => Boolean(x))
        )
      );
      const referencedLocationIds = Array.from(
        new Set(
          [...resaleLiveRows, ...rentalLiveRows]
            .map((r) => r.locationId)
            .filter((x): x is string => Boolean(x))
        )
      );

      const [projectRows, directLocationRows] = await Promise.all([
        referencedProjectIds.length > 0
          ? backend.db
              .select({ id: projects.id, name: projects.name, locationId: projects.locationId })
              .from(projects)
              .where(inArray(projects.id, referencedProjectIds))
          : Promise.resolve([]),
        referencedLocationIds.length > 0
          ? backend.db
              .select({ id: locations.id, name: locations.name })
              .from(locations)
              .where(inArray(locations.id, referencedLocationIds))
          : Promise.resolve([]),
      ]);

      const projectMap = new Map(projectRows.map((p) => [p.id, p]));
      const locationNameMap = new Map(directLocationRows.map((l) => [l.id, l.name]));

      const missingProjectLocIds = Array.from(
        new Set(
          projectRows
            .map((p) => p.locationId)
            .filter((id): id is string => Boolean(id) && !locationNameMap.has(id))
        )
      );
      if (missingProjectLocIds.length > 0) {
        const extraLocs = await backend.db
          .select({ id: locations.id, name: locations.name })
          .from(locations)
          .where(inArray(locations.id, missingProjectLocIds));
        for (const l of extraLocs) locationNameMap.set(l.id, l.name);
      }

      const resaleMediaById = new Map<string, typeof resaleMediaRows>();
      for (const m of resaleMediaRows) {
        const arr = resaleMediaById.get(m.listingId) || [];
        arr.push(m);
        resaleMediaById.set(m.listingId, arr);
      }
      const rentalMediaById = new Map<string, typeof rentalMediaRows>();
      for (const m of rentalMediaRows) {
        const arr = rentalMediaById.get(m.listingId) || [];
        arr.push(m);
        rentalMediaById.set(m.listingId, arr);
      }

      const resaleSnapshotMap = new Map<string, LiveLinkedListingSnapshot>();
      for (const rl of resaleLiveRows) {
        const proj = rl.projectId ? projectMap.get(rl.projectId) : undefined;
        const locName =
          (rl.locationId ? locationNameMap.get(rl.locationId) : undefined) ||
          (proj?.locationId ? locationNameMap.get(proj.locationId) : undefined) ||
          null;
        const rlMedia = resaleMediaById.get(rl.id) || [];
        const featured = rlMedia.find((m) => m.isFeatured) || rlMedia[0] || null;
        resaleSnapshotMap.set(rl.id, {
          listingId: rl.id,
          listingType: 'RESALE',
          slug: rl.slug ?? null,
          lifecycleStatus: rl.lifecycleStatus ?? null,
          verificationStatus: rl.verificationStatus ?? null,
          propertyType: rl.propertyType ?? null,
          typology: rl.typology ?? null,
          bedroomCount: rl.bedroomCount !== null ? Number(rl.bedroomCount) : null,
          configuration: rl.configuration ?? null,
          carpetArea: rl.carpetArea !== null ? Number(rl.carpetArea) : null,
          builtUpArea: rl.builtUpArea !== null ? Number(rl.builtUpArea) : null,
          superBuiltUpArea: rl.superBuiltUpArea !== null ? Number(rl.superBuiltUpArea) : null,
          plotArea: rl.plotArea !== null ? Number(rl.plotArea) : null,
          askingPrice: rl.askingPrice !== null ? Number(rl.askingPrice) : null,
          projectId: rl.projectId ?? null,
          projectName: proj?.name ?? null,
          locationId: rl.locationId ?? null,
          locationName: locName,
          customLocalityDisplay: rl.customLocalityDisplay ?? null,
          customProjectDisplay: rl.customProjectDisplay ?? null,
          coverPhotoUrl: featured?.url ?? null,
          photoCount: rlMedia.length,
        });
      }

      const rentalSnapshotMap = new Map<string, LiveLinkedListingSnapshot>();
      for (const rl of rentalLiveRows) {
        const proj = rl.projectId ? projectMap.get(rl.projectId) : undefined;
        const locName =
          (rl.locationId ? locationNameMap.get(rl.locationId) : undefined) ||
          (proj?.locationId ? locationNameMap.get(proj.locationId) : undefined) ||
          null;
        const rlMedia = rentalMediaById.get(rl.id) || [];
        const featured = rlMedia.find((m) => m.isFeatured) || rlMedia[0] || null;
        rentalSnapshotMap.set(rl.id, {
          listingId: rl.id,
          listingType: 'RENTAL',
          slug: rl.slug ?? null,
          lifecycleStatus: rl.lifecycleStatus ?? null,
          verificationStatus: rl.verificationStatus ?? null,
          propertyType: rl.propertyType ?? null,
          typology: rl.typology ?? null,
          bedroomCount: rl.bedroomCount !== null ? Number(rl.bedroomCount) : null,
          configuration: rl.configuration ?? null,
          carpetArea: rl.carpetArea !== null ? Number(rl.carpetArea) : null,
          builtUpArea: rl.builtUpArea !== null ? Number(rl.builtUpArea) : null,
          superBuiltUpArea: rl.superBuiltUpArea !== null ? Number(rl.superBuiltUpArea) : null,
          plotArea: rl.plotArea !== null ? Number(rl.plotArea) : null,
          monthlyRent: rl.monthlyRent !== null ? Number(rl.monthlyRent) : null,
          maintenance: rl.maintenance !== null ? Number(rl.maintenance) : null,
          securityDeposit: rl.securityDeposit !== null ? Number(rl.securityDeposit) : null,
          projectId: rl.projectId ?? null,
          projectName: proj?.name ?? null,
          locationId: rl.locationId ?? null,
          locationName: locName,
          customLocalityDisplay: rl.customLocalityDisplay ?? null,
          customProjectDisplay: rl.customProjectDisplay ?? null,
          coverPhotoUrl: featured?.url ?? null,
          photoCount: rlMedia.length,
        });
      }

      const mediaBySubmissionId = new Map<string, SubmissionMediaAssetRecord[]>();
      for (const row of allMediaRows) {
        const mapped = mapDbRowToSubmissionMediaRecord(row);
        const list = mediaBySubmissionId.get(row.entityId) || [];
        list.push(mapped);
        mediaBySubmissionId.set(row.entityId, list);
      }

      const reviewsBySubmissionId = new Map<string, SubmissionReviewRecord[]>();
      for (const row of allReviewRows) {
        const list = reviewsBySubmissionId.get(row.submissionId) || [];
        list.push(row);
        reviewsBySubmissionId.set(row.submissionId, list);
      }

      const items = pagedRecords.map((sub) => {
        const linkedListing = sub.resaleListingId
          ? resaleSnapshotMap.get(sub.resaleListingId) ?? null
          : sub.rentalListingId
          ? rentalSnapshotMap.get(sub.rentalListingId) ?? null
          : null;
        return computeSubmissionSummary(
          sub,
          mediaBySubmissionId.get(sub.id) || [],
          reviewsBySubmissionId.get(sub.id) || [],
          linkedListing?.slug ?? null,
          linkedListing
        );
      });

      const hydratedSubmissions = compact
        ? []
        : pagedRecords.map((sub, idx) => ({
            ...sub,
            payload: items[idx].payload,
          }));

      return {
        items,
        submissions: hydratedSubmissions,
        pagination: {
          total,
          page,
          limit,
          totalPages,
        },
        countsByStatus,
      };
    });
  }

  async updateDraft(
    id: string,
    customerId: string,
    payload: Record<string, unknown>,
    expectedVersion?: number
  ): Promise<SubmissionRecord> {
    const backend = this.resolvePersistenceBackend();
    const existing = await this.getById(id, customerId);
    if (!existing) {
      throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
    }

    if (!SUBMITTABLE_STATUSES.includes(existing.submissionStatus)) {
      throw new PropertySubmissionDomainError(
        `Cannot update submission in status ${existing.submissionStatus}`,
        400
      );
    }

    const currentVersion = typeof existing.version === 'number' ? existing.version : 1;
    if (typeof expectedVersion === 'number' && currentVersion !== expectedVersion) {
      throw new PropertySubmissionDomainError(
        'This draft was modified in another session or tab. Please reload the latest version and try again.',
        409
      );
    }

    const rawSource =
      typeof payload?.listingSource === 'string' ? payload.listingSource : existing.listingSource;
    const nextListingSource: ListingSource = rawSource === 'PARTNER' ? 'PARTNER' : 'OWNER';

    await this.assertCustomerAccountTypeMatchesSource(backend, customerId, nextListingSource);

    const existingPayloadObj =
      typeof existing.payload === 'object' && existing.payload !== null
        ? (existing.payload as Record<string, unknown>)
        : {};

    const nextListingType =
      typeof payload?.listingType === 'string' ? payload.listingType : existing.listingType;

    const mergedPayload: Record<string, unknown> = {
      ...mergeSubmissionPayloads(existingPayloadObj, payload),
      listingType: nextListingType,
      listingSource: nextListingSource,
    };

    const now = new Date();
    if (backend.mode === 'memory') {
      const latest = memorySubmissions.get(id);
      if (
        !latest ||
        latest.submitterCustomerId !== customerId ||
        !SUBMITTABLE_STATUSES.includes(latest.submissionStatus)
      ) {
        throw new PropertySubmissionDomainError(
          `Cannot update submission in status ${latest?.submissionStatus || 'UNKNOWN'}`,
          400
        );
      }
      const latestVer = typeof latest.version === 'number' ? latest.version : 1;
      if (typeof expectedVersion === 'number' && latestVer !== expectedVersion) {
        throw new PropertySubmissionDomainError(
          'This draft was modified in another session or tab. Please reload the latest version and try again.',
          409
        );
      }
      const updated: SubmissionRecord = {
        ...latest,
        listingType: nextListingType,
        listingSource: nextListingSource,
        payload: mergedPayload,
        version: latestVer + 1,
        updatedAt: now,
      };
      memorySubmissions.set(id, updated);
      return updated;
    }

    return await this.runWithPersistenceGuard(async () => {
      const updateValues: PropertySubmissionUpdateRow = {
        listingType: nextListingType,
        listingSource: nextListingSource,
        payload: mergedPayload,
        version:
          typeof expectedVersion === 'number'
            ? expectedVersion + 1
            : sql`${propertySubmissions.version} + 1` as unknown as number,
        updatedAt: now,
      };

      const updatedRows = await this.dbUpdateSubmission(backend.db, id, updateValues, {
        customerId,
        allowedStatuses: [...SUBMITTABLE_STATUSES],
        expectedVersion,
      });

      if (updatedRows.length !== 1 || !updatedRows[0]) {
        throw new PropertySubmissionDomainError(
          typeof expectedVersion === 'number'
            ? 'Draft version conflict: another update was saved. Please reload the latest version.'
            : 'Cannot update submission because its status has changed or it is unauthorized.',
          409
        );
      }

      return updatedRows[0];
    });
  }

  async submitForReview(
    id: string,
    customerId: string,
    validatedPayload: Record<string, unknown>,
    _partnerConsent?: { declarationText?: string; version?: string }
  ): Promise<SubmissionRecord> {
    const backend = this.resolvePersistenceBackend();

    if (this.inFlightTransitions.has(id)) {
      throw new PropertySubmissionDomainError(
        'Cannot submit property: a concurrent status transition is already in progress.',
        409
      );
    }

    this.inFlightTransitions.add(id);
    try {
      const existing = await this.getById(id, customerId);
      if (!existing) {
        throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
      }

      if (!SUBMITTABLE_STATUSES.includes(existing.submissionStatus)) {
        throw new PropertySubmissionDomainError(
          `Cannot submit property from status ${existing.submissionStatus}`,
          409
        );
      }

      const rawSource =
        typeof validatedPayload?.listingSource === 'string'
          ? validatedPayload.listingSource
          : existing.listingSource;
      const effectiveSource: ListingSource = rawSource === 'PARTNER' ? 'PARTNER' : 'OWNER';

      await this.assertCustomerAccountTypeMatchesSource(backend, customerId, effectiveSource);

      let canonicalDeclaration: { declarationText: string; attestationVersion: string };
      try {
        canonicalDeclaration = getCanonicalDeclarationForSource(effectiveSource);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Server canonical legal declaration configuration is invalid.';
        throw new PropertySubmissionDomainError(msg, 500);
      }

      const now = new Date();
      const effectiveListingType =
        typeof validatedPayload?.listingType === 'string'
          ? validatedPayload.listingType
          : existing.listingType;

      const authoritativePayload: Record<string, unknown> = {
        ...validatedPayload,
        listingType: effectiveListingType,
        listingSource: effectiveSource,
        consent:
          effectiveSource === 'PARTNER'
            ? {
                ownerDeclarationAccepted: false,
                partnerAttestationAccepted: true,
                declarationText: canonicalDeclaration.declarationText,
                attestationVersion: canonicalDeclaration.attestationVersion,
                acceptedByCustomerId: customerId,
                acceptedAt: now.toISOString(),
              }
            : {
                ownerDeclarationAccepted: true,
                partnerAttestationAccepted: false,
                declarationText: canonicalDeclaration.declarationText,
                attestationVersion: canonicalDeclaration.attestationVersion,
                acceptedByCustomerId: customerId,
                acceptedAt: now.toISOString(),
              },
      };

      let resultRecord: SubmissionRecord;
      if (backend.mode === 'memory') {
        const current = memorySubmissions.get(id);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot submit property from status ${current.submissionStatus}`,
            409
          );
        }

        const previousStatus = current.submissionStatus;
        const eventType = previousStatus === 'CHANGES_REQUESTED' ? 'RESUBMITTED' : 'SUBMITTED';
        const revList = memoryReviews.get(id) || [];
        const currentVersion = typeof current.version === 'number' ? current.version : 1;
        const nextVersion = currentVersion + 1;

        let nextCuratedPayload = current.curatedPayload ?? null;
        let reviewMetadata: Record<string, unknown> | null = null;

        if (eventType === 'RESUBMITTED') {
          const lastResubRev = [...revList]
            .reverse()
            .find((r) => String(r.eventType || '').toUpperCase() === 'RESUBMITTED');
          const previousSubmittedPayload =
            ((lastResubRev?.metadata as Record<string, unknown> | undefined)
              ?.resubmittedPayload as Record<string, unknown> | undefined) ??
            (current.originalPayload as Record<string, unknown> | null) ??
            (current.payload as Record<string, unknown>);

          const reconciliation = reconcileCuratedPayloadOnResubmission({
            originalPayload: current.originalPayload ?? previousSubmittedPayload,
            previousCustomerPayload: previousSubmittedPayload,
            newCustomerPayload: authoritativePayload,
            existingCuratedPayload: current.curatedPayload,
            reviews: revList,
          });

          nextCuratedPayload = reconciliation.reconciledCuratedPayload;
          reviewMetadata = {
            previousVersion: currentVersion,
            submissionVersion: nextVersion,
            previousSubmittedPayload,
            resubmittedPayload: authoritativePayload,
            customerChangedFields: reconciliation.customerChangedFields,
            customerChangedSincePrevious: reconciliation.customerChangedSincePrevious,
            curationConflicts: reconciliation.curationConflicts,
            preservedStaffCuratedFields: reconciliation.preservedStaffCuratedFields,
          };
        }

        const updated: SubmissionRecord = {
          ...current,
          listingType: effectiveListingType,
          listingSource: effectiveSource,
          submissionStatus: 'SUBMITTED',
          payload: authoritativePayload,
          originalPayload: current.originalPayload ?? authoritativePayload,
          curatedPayload: nextCuratedPayload,
          version: nextVersion,
          submittedAt: now,
          updatedAt: now,
        };
        memorySubmissions.set(id, updated);

        revList.push({
          id: `rev_${uuidv4()}`,
          submissionId: id,
          eventType,
          previousStatus,
          newStatus: 'SUBMITTED',
          ...(reviewMetadata ? { metadata: reviewMetadata } : {}),
          createdAt: now,
        });
        memoryReviews.set(id, revList);

        if (effectiveSource === 'PARTNER') {
          const attList = memoryAttestations.get(id) || [];
          attList.push({
            id: `att_${uuidv4()}`,
            submissionId: id,
            partnerCustomerId: customerId,
            attestationVersion: canonicalDeclaration.attestationVersion,
            declarationText: canonicalDeclaration.declarationText,
            acceptedAt: now,
          });
          memoryAttestations.set(id, attList);
        }

        try {
          await detectAndRecordDuplicates({
            memorySubmissions,
            memoryDuplicateFlags,
            memoryCustomerAccounts,
            submissionId: id,
            submitterCustomerId: customerId,
            listingType: effectiveListingType,
            listingSource: effectiveSource,
            ownResaleListingId: updated.resaleListingId ?? null,
            ownRentalListingId: updated.rentalListingId ?? null,
            payload: authoritativePayload,
          });
        } catch {
          // Non-blocking duplicate detection
        }

        resultRecord = updated;
      } else {
        resultRecord = await this.runWithPersistenceGuard(async () => {
          return await backend.db.transaction(async (tx) => {
            const [currentInTx] = await this.dbSelectSubmissions(
              tx,
              and(
                eq(propertySubmissions.id, id),
                eq(propertySubmissions.submitterCustomerId, customerId)
              )
            );

            if (!currentInTx) {
              throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
            }

            if (!SUBMITTABLE_STATUSES.includes(currentInTx.submissionStatus)) {
              throw new PropertySubmissionDomainError(
                `Cannot submit property from status ${currentInTx.submissionStatus}`,
                409
              );
            }

            const eventType =
              currentInTx.submissionStatus === 'CHANGES_REQUESTED' ? 'RESUBMITTED' : 'SUBMITTED';
            const currentVersion = currentInTx.version ?? 1;
            const nextVersion = currentVersion + 1;

            let nextCuratedPayload =
              (currentInTx.curatedPayload as Record<string, unknown> | null) ?? null;
            let reviewMetadata: Record<string, unknown> | null = null;

            if (eventType === 'RESUBMITTED') {
              const existingReviews = await this.dbSelectReviews(tx, [id]);
              const lastResubRev = [...existingReviews]
                .reverse()
                .find((r) => String(r.eventType || '').toUpperCase() === 'RESUBMITTED');
              const previousSubmittedPayload =
                ((lastResubRev?.metadata as Record<string, unknown> | undefined)
                  ?.resubmittedPayload as Record<string, unknown> | undefined) ??
                (currentInTx.originalPayload as Record<string, unknown> | null) ??
                (currentInTx.payload as Record<string, unknown>);

              const reconciliation = reconcileCuratedPayloadOnResubmission({
                originalPayload: currentInTx.originalPayload ?? previousSubmittedPayload,
                previousCustomerPayload: previousSubmittedPayload,
                newCustomerPayload: authoritativePayload,
                existingCuratedPayload: currentInTx.curatedPayload,
                reviews: existingReviews,
              });

              nextCuratedPayload = reconciliation.reconciledCuratedPayload;
              reviewMetadata = {
                previousVersion: currentVersion,
                submissionVersion: nextVersion,
                previousSubmittedPayload,
                resubmittedPayload: authoritativePayload,
                customerChangedFields: reconciliation.customerChangedFields,
                customerChangedSincePrevious: reconciliation.customerChangedSincePrevious,
                curationConflicts: reconciliation.curationConflicts,
                preservedStaffCuratedFields: reconciliation.preservedStaffCuratedFields,
              };
            }

            const updateValues: PropertySubmissionUpdateRow = {
              listingType: effectiveListingType,
              listingSource: effectiveSource,
              submissionStatus: 'SUBMITTED',
              payload: authoritativePayload,
              originalPayload:
                (currentInTx.originalPayload as Record<string, unknown> | null) ?? authoritativePayload,
              curatedPayload: nextCuratedPayload,
              version: nextVersion,
              submittedAt: now,
              updatedAt: now,
            };

            const updatedRows = await this.dbUpdateSubmission(tx, id, updateValues, {
              customerId,
              allowedStatuses: [...SUBMITTABLE_STATUSES],
            });

            if (updatedRows.length !== 1 || !updatedRows[0]) {
              throw new PropertySubmissionDomainError(
                'Cannot submit property: status transition rejected because submission is no longer in an editable status.',
                409
              );
            }

            const updated = updatedRows[0];

            const reviewValues: PropertySubmissionReviewInsertRow = {
              id: `rev_${uuidv4()}`,
              submissionId: id,
              eventType,
              previousStatus: currentInTx.submissionStatus,
              newStatus: 'SUBMITTED',
              ...(reviewMetadata ? { metadata: reviewMetadata } : {}),
              createdAt: now,
            };
            await this.dbInsertReview(tx, reviewValues);

            if (effectiveSource === 'PARTNER') {
              const txCaps = await this.getSchemaCapabilities(tx);
              if (txCaps.hasPartnerAttestationsTable) {
                const attestationValues: PartnerAttestationInsertRow = {
                  id: `att_${uuidv4()}`,
                  submissionId: id,
                  partnerCustomerId: customerId,
                  attestationVersion: canonicalDeclaration.attestationVersion,
                  declarationText: canonicalDeclaration.declarationText,
                  acceptedAt: now,
                };
                await tx.insert(partnerAttestations).values(attestationValues);
              }
            }

            return updated;
          });
        });

        try {
          const flagged = await detectAndRecordDuplicates({
            db: backend.db,
            submissionId: id,
            submitterCustomerId: customerId,
            listingType: effectiveListingType,
            listingSource: effectiveSource,
            ownResaleListingId: resultRecord.resaleListingId ?? null,
            ownRentalListingId: resultRecord.rentalListingId ?? null,
            payload: authoritativePayload,
          });
          if (flagged.length > 0) {
            const caps = await this.getSchemaCapabilities(backend.db);
            if (!caps.hasDuplicateFlagsTable) {
              await this.dbUpdateSubmission(backend.db, id, {
                __ghSubMetaPatch: { duplicateFlags: flagged },
              });
            }
          }
        } catch {
          // Non-blocking duplicate detection
        }
      }

      await safeAuditRecord(
        null,
        'CUSTOMER',
        'SUBMIT',
        id,
        id,
        { status: existing.submissionStatus },
        { status: 'SUBMITTED', version: resultRecord.version }
      );
      await safeCreateNotification({
        customerId,
        type: 'SUBMISSION_STATUS_CHANGED',
        title: 'Property Submission Received',
        message: 'Your property listing is in the Great Homes verification queue.',
        resourceId: id,
        dedupKey: `sub_submitted_${id}_v${resultRecord.version ?? 1}`,
        metadata: { submissionId: id, status: 'SUBMITTED' },
      });

      return resultRecord;
    } finally {
      this.inFlightTransitions.delete(id);
    }
  }

  async withdraw(id: string, customerId: string): Promise<SubmissionRecord> {
    const backend = this.resolvePersistenceBackend();

    if (this.inFlightTransitions.has(id)) {
      throw new PropertySubmissionDomainError(
        'Cannot withdraw submission: a concurrent status transition is already in progress.',
        409
      );
    }

    this.inFlightTransitions.add(id);
    try {
      const existing = await this.getById(id, customerId);
      if (!existing) {
        throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
      }

      if (existing.submissionStatus === 'DRAFT') {
        throw new PropertySubmissionDomainError(
          'Draft submissions cannot be withdrawn; use Delete Draft to permanently remove a draft.',
          409
        );
      }
      if (!WITHDRAWABLE_STATUSES.includes(existing.submissionStatus)) {
        throw new PropertySubmissionDomainError(
          `Cannot withdraw submission in status ${existing.submissionStatus}`,
          409
        );
      }

      const now = new Date();
      let updatedRecord: SubmissionRecord;
      if (backend.mode === 'memory') {
        const current = memorySubmissions.get(id);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (current.submissionStatus === 'DRAFT') {
          throw new PropertySubmissionDomainError(
            'Draft submissions cannot be withdrawn; use Delete Draft to permanently remove a draft.',
            409
          );
        }
        if (!WITHDRAWABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot withdraw submission in status ${current.submissionStatus}`,
            409
          );
        }

        const previousStatus = current.submissionStatus;
        const updated: SubmissionRecord = {
          ...current,
          submissionStatus: 'WITHDRAWN',
          version: (typeof current.version === 'number' ? current.version : 1) + 1,
          withdrawnAt: now,
          updatedAt: now,
        };
        memorySubmissions.set(id, updated);

        const revList = memoryReviews.get(id) || [];
        revList.push({
          id: `rev_${uuidv4()}`,
          submissionId: id,
          eventType: 'WITHDRAWN',
          previousStatus,
          newStatus: 'WITHDRAWN',
          createdAt: now,
        });
        memoryReviews.set(id, revList);

        updatedRecord = updated;
      } else {
        updatedRecord = await this.runWithPersistenceGuard(async () => {
          return await backend.db.transaction(async (tx) => {
            const [currentInTx] = await this.dbSelectSubmissions(
              tx,
              and(
                eq(propertySubmissions.id, id),
                eq(propertySubmissions.submitterCustomerId, customerId)
              )
            );

            if (!currentInTx) {
              throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
            }

            if (!WITHDRAWABLE_STATUSES.includes(currentInTx.submissionStatus)) {
              throw new PropertySubmissionDomainError(
                `Cannot withdraw submission in status ${currentInTx.submissionStatus}`,
                409
              );
            }

            const withdrawValues: PropertySubmissionUpdateRow = {
              submissionStatus: 'WITHDRAWN',
              version: (currentInTx.version ?? 1) + 1,
              withdrawnAt: now,
              updatedAt: now,
            };

            const updatedRows = await this.dbUpdateSubmission(tx, id, withdrawValues, {
              customerId,
              allowedStatuses: [...WITHDRAWABLE_STATUSES],
            });

            if (updatedRows.length !== 1 || !updatedRows[0]) {
              throw new PropertySubmissionDomainError(
                'Cannot withdraw submission: status transition rejected because submission status changed concurrently.',
                409
              );
            }

            const updated = updatedRows[0];

            const reviewValues: PropertySubmissionReviewInsertRow = {
              id: `rev_${uuidv4()}`,
              submissionId: id,
              eventType: 'WITHDRAWN',
              previousStatus: currentInTx.submissionStatus,
              newStatus: 'WITHDRAWN',
              createdAt: now,
            };
            await this.dbInsertReview(tx, reviewValues);

            return updated;
          });
        });
      }

      await safeAuditRecord(
        null,
        'CUSTOMER',
        'STATUS_CHANGED',
        id,
        id,
        { status: existing.submissionStatus },
        { status: 'WITHDRAWN' }
      );
      await safeCreateNotification({
        customerId,
        type: 'SUBMISSION_STATUS_CHANGED',
        title: 'Property Submission Withdrawn',
        message: 'Your property submission has been withdrawn from the verification queue.',
        resourceId: id,
        dedupKey: `sub_withdrawn_${id}_v${updatedRecord.version ?? 1}`,
        metadata: { submissionId: id, status: 'WITHDRAWN' },
      });

      return updatedRecord;
    } finally {
      this.inFlightTransitions.delete(id);
    }
  }

  async deleteDraft(
    id: string,
    customerId: string,
    options?: { beforeCommitHook?: () => Promise<void> | void }
  ): Promise<DeleteDraftResult> {
    const backend = this.resolvePersistenceBackend();

    if (this.inFlightTransitions.has(id)) {
      throw new PropertySubmissionDomainError(
        'Cannot delete draft: a concurrent operation is already in progress for this submission.',
        409
      );
    }

    this.inFlightTransitions.add(id);
    try {
      let deletedSnapshot: {
        listingType: string;
        listingSource: string;
        submissionStatus: string;
        submitterCustomerId: string;
      } | null = null;
      let outcome: DeleteDraftResult;

      if (backend.mode === 'memory') {
        outcome = await withMemorySubmissionLock(id, async () => {
          const current = memorySubmissions.get(id);
          if (!current || current.submitterCustomerId !== customerId) {
            throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
          }

          if (current.submissionStatus !== 'DRAFT') {
            throw new PropertySubmissionDomainError(
              `Only DRAFT submissions can be permanently deleted (current status: ${current.submissionStatus}).`,
              409
            );
          }

          const existingReviews = memoryReviews.get(id) || [];
          const existingAttestations = memoryAttestations.get(id) || [];
          if (
            current.resaleListingId ||
            current.rentalListingId ||
            current.submittedAt ||
            existingReviews.length > 0 ||
            existingAttestations.length > 0
          ) {
            throw new PropertySubmissionDomainError(
              'This record has submission history or a linked listing and cannot be permanently deleted.',
              409
            );
          }

          deletedSnapshot = {
            listingType: current.listingType,
            listingSource: current.listingSource,
            submissionStatus: current.submissionStatus,
            submitterCustomerId: current.submitterCustomerId,
          };

          // Capture complete rollback snapshots before any mutation
          const mediaSnapshot = [...(memorySubmissionMedia.get(id) || [])];
          const ownFlagsSnapshot = [...(memoryDuplicateFlags.get(id) || [])];
          const referencingFlagsSnapshot = new Map<string, DuplicateFlagRecord[]>();
          for (const [subKey, flags] of memoryDuplicateFlags.entries()) {
            if (subKey !== id && flags.some((f) => f.matchedEntityType === 'SUBMISSION' && f.matchedEntityId === id)) {
              referencingFlagsSnapshot.set(subKey, [...flags]);
            }
          }
          const changeReqsSnapshot = [...(memoryChangeRequests.get(id) || [])];

          try {
            // 1. Remove draft-owned media rows
            memorySubmissionMedia.delete(id);

            // 2. Remove draft-owned duplicate flags AND cross-references pointing to this draft
            let deletedDuplicateFlagsCount = ownFlagsSnapshot.length;
            memoryDuplicateFlags.delete(id);
            for (const [subKey, prevFlags] of referencingFlagsSnapshot.entries()) {
              const filtered = prevFlags.filter(
                (f) => !(f.matchedEntityType === 'SUBMISSION' && f.matchedEntityId === id)
              );
              deletedDuplicateFlagsCount += prevFlags.length - filtered.length;
              memoryDuplicateFlags.set(subKey, filtered);
            }

            // 3. Remove any draft-owned change requests
            memoryChangeRequests.delete(id);

            // 4. Optional test hook before final commit to prove rollback leaves zero partial cleanup
            if (options?.beforeCommitHook) {
              await options.beforeCommitHook();
            }

            // 5. Permanently remove draft submission record
            memorySubmissions.delete(id);

            // 6. Determine which media storage keys are truly unreferenced elsewhere (protect shared media!)
            const referencedKeys = new Set<string>();
            for (const list of memorySubmissionMedia.values()) {
              for (const item of list) {
                if (item.storageKey) referencedKeys.add(item.storageKey);
              }
            }
            const unreferencedMediaAssets: DeleteDraftResult['unreferencedMediaAssets'] = [];
            let preservedSharedMediaCount = 0;
            for (const asset of mediaSnapshot) {
              if (asset.storageKey && !referencedKeys.has(asset.storageKey)) {
                unreferencedMediaAssets.push({
                  id: asset.id,
                  storageProvider: asset.storageProvider,
                  storageKey: asset.storageKey,
                });
              } else if (asset.storageKey) {
                preservedSharedMediaCount += 1;
              }
            }

            return {
              deleted: true as const,
              submissionId: id,
              deletedMediaCount: mediaSnapshot.length,
              deletedDuplicateFlagsCount,
              deletedChangeRequestsCount: changeReqsSnapshot.length,
              unreferencedMediaAssets,
              preservedSharedMediaCount,
            };
          } catch (err) {
            // Roll back ALL mutations so zero partial cleanup occurs on failure
            memorySubmissions.set(id, current);
            if (mediaSnapshot.length > 0) memorySubmissionMedia.set(id, mediaSnapshot);
            if (ownFlagsSnapshot.length > 0) memoryDuplicateFlags.set(id, ownFlagsSnapshot);
            for (const [subKey, prevFlags] of referencingFlagsSnapshot.entries()) {
              memoryDuplicateFlags.set(subKey, prevFlags);
            }
            if (changeReqsSnapshot.length > 0) memoryChangeRequests.set(id, changeReqsSnapshot);
            throw err;
          }
        });
      } else {
        outcome = await this.runWithPersistenceGuard(async () => {
          return await backend.db.transaction(async (tx) => {
            // Lock the target row exclusively to prevent concurrent submit/edit/delete races
            await tx.execute(
              sql`SELECT id FROM property_submissions WHERE id = ${id} AND submitter_customer_id = ${customerId} FOR UPDATE`
            );

            const [currentInTx] = await this.dbSelectSubmissions(
              tx,
              and(
                eq(propertySubmissions.id, id),
                eq(propertySubmissions.submitterCustomerId, customerId)
              )
            );

            if (!currentInTx) {
              throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
            }

            if (currentInTx.submissionStatus !== 'DRAFT') {
              throw new PropertySubmissionDomainError(
                `Only DRAFT submissions can be permanently deleted (current status: ${currentInTx.submissionStatus}).`,
                409
              );
            }

            if (currentInTx.resaleListingId || currentInTx.rentalListingId || currentInTx.submittedAt) {
              throw new PropertySubmissionDomainError(
                'This record has submission history or a linked listing and cannot be permanently deleted.',
                409
              );
            }

            const txCaps = await this.getSchemaCapabilities(tx);

            // Guard against immutable evidentiary records (reviews/attestations have ON DELETE RESTRICT & immutable triggers)
            const reviewRows = await this.dbSelectReviews(tx, [id]);
            if (reviewRows.length > 0) {
              throw new PropertySubmissionDomainError(
                'This submission has verification review history and cannot be permanently deleted.',
                409
              );
            }

            if (txCaps.hasPartnerAttestationsTable) {
              const attRows = await tx
                .select({ id: partnerAttestations.id })
                .from(partnerAttestations)
                .where(eq(partnerAttestations.submissionId, id))
                .limit(1);
              if (attRows.length > 0) {
                throw new PropertySubmissionDomainError(
                  'This submission has partner attestation records and cannot be permanently deleted.',
                  409
                );
              }
            }

            deletedSnapshot = {
              listingType: currentInTx.listingType,
              listingSource: currentInTx.listingSource,
              submissionStatus: currentInTx.submissionStatus,
              submitterCustomerId: currentInTx.submitterCustomerId,
            };

            // 1. Collect and delete ONLY draft-owned media_assets (entity_type = 'SUBMISSION' AND entity_id = id)
            const draftMediaRows = await this.dbSelectMediaAssets(
              tx,
              and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, id))
            );
            const draftMediaAssets = draftMediaRows.map(mapDbRowToSubmissionMediaRecord);

            if (draftMediaRows.length > 0) {
              await tx
                .delete(mediaAssets)
                .where(and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, id)));
            }

            // 2. Delete draft-owned duplicate flags (both outgoing and incoming draft references)
            let deletedDuplicateFlagsCount = 0;
            if (txCaps.hasDuplicateFlagsTable) {
              const deletedFlags = await tx
                .delete(propertySubmissionDuplicateFlags)
                .where(
                  or(
                    eq(propertySubmissionDuplicateFlags.submissionId, id),
                    and(
                      eq(propertySubmissionDuplicateFlags.matchedEntityType, 'SUBMISSION'),
                      eq(propertySubmissionDuplicateFlags.matchedEntityId, id)
                    )
                  )
                )
                .returning({ id: propertySubmissionDuplicateFlags.id });
              deletedDuplicateFlagsCount = deletedFlags.length;
            }

            // 3. Delete any draft-owned change requests
            let deletedChangeRequestsCount = 0;
            if (txCaps.hasChangeRequestsTable) {
              const deletedReqs = await tx
                .delete(propertySubmissionChangeRequests)
                .where(eq(propertySubmissionChangeRequests.submissionId, id))
                .returning({ id: propertySubmissionChangeRequests.id });
              deletedChangeRequestsCount = deletedReqs.length;
            }

            // 4. Optional test hook before final deletion to verify full DB transaction rollback
            if (options?.beforeCommitHook) {
              await options.beforeCommitHook();
            }

            // 5. Conditional permanent delete of the draft row itself
            const deletedSubRows = await tx
              .delete(propertySubmissions)
              .where(
                and(
                  eq(propertySubmissions.id, id),
                  eq(propertySubmissions.submitterCustomerId, customerId),
                  eq(propertySubmissions.submissionStatus, 'DRAFT')
                )
              )
              .returning({ id: propertySubmissions.id });

            if (deletedSubRows.length !== 1) {
              throw new PropertySubmissionDomainError(
                'Cannot delete draft: status changed concurrently before deletion completed.',
                409
              );
            }

            // 6. Check remaining references per storageKey so shared media assets are NEVER deleted from storage
            const unreferencedMediaAssets: DeleteDraftResult['unreferencedMediaAssets'] = [];
            let preservedSharedMediaCount = 0;
            for (const asset of draftMediaAssets) {
              if (!asset.storageKey) continue;
              const refCountRes = await tx
                .select({ cnt: sql<number>`count(*)::int` })
                .from(mediaAssets)
                .where(eq(mediaAssets.storageKey, asset.storageKey));
              const remainingRefs = Number(refCountRes[0]?.cnt ?? 0);
              if (remainingRefs === 0) {
                unreferencedMediaAssets.push({
                  id: asset.id,
                  storageProvider: asset.storageProvider,
                  storageKey: asset.storageKey,
                });
              } else {
                preservedSharedMediaCount += 1;
              }
            }

            return {
              deleted: true as const,
              submissionId: id,
              deletedMediaCount: draftMediaAssets.length,
              deletedDuplicateFlagsCount,
              deletedChangeRequestsCount,
              unreferencedMediaAssets,
              preservedSharedMediaCount,
            };
          });
        });
      }

      // Record permanent deletion audit event AFTER commit without retaining any accessible draft
      await safeAuditRecord(
        null,
        'CUSTOMER',
        'DELETE_DRAFT',
        id,
        id,
        deletedSnapshot,
        {
          deleted: true,
          deletedMediaCount: outcome.deletedMediaCount,
          deletedDuplicateFlagsCount: outcome.deletedDuplicateFlagsCount,
          preservedSharedMediaCount: outcome.preservedSharedMediaCount,
        },
        {
          submitterCustomerId: customerId,
          permanentDeletion: true,
        }
      );

      return outcome;
    } finally {
      this.inFlightTransitions.delete(id);
    }
  }

  async listSubmissionMedia(
    submissionId: string,
    customerId: string
  ): Promise<SubmissionMediaAssetRecord[]> {
    const backend = this.resolvePersistenceBackend();
    const submission = await this.getById(submissionId, customerId);
    if (!submission) {
      throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
    }

    if (backend.mode === 'memory') {
      const list = memorySubmissionMedia.get(submissionId) || [];
      return [...list].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
      );
    }

    return await this.runWithPersistenceGuard(async () => {
      const rows = await this.dbSelectMediaAssets(
        backend.db,
        and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
        [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
      );

      return rows.map(mapDbRowToSubmissionMediaRecord);
    });
  }

  async addSubmissionMediaWithAtomicCap(
    submissionId: string,
    customerId: string,
    asset: AddSubmissionMediaInput,
    maxPhotos: number = MAX_SUBMISSION_PHOTOS
  ): Promise<{ asset: SubmissionMediaAssetRecord; assets: SubmissionMediaAssetRecord[] }> {
    const backend = this.resolvePersistenceBackend();

    if (backend.mode === 'memory') {
      return await withMemorySubmissionLock(submissionId, async () => {
        const current = memorySubmissions.get(submissionId);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot modify photographs for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingList = [...(memorySubmissionMedia.get(submissionId) || [])].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
        );
        if (existingList.length >= maxPhotos) {
          throw new PropertySubmissionDomainError(
            `Maximum ${maxPhotos} property photographs are permitted per submission.`,
            400
          );
        }

        const now = new Date();
        const sortOrder = existingList.length;
        const isFeatured = existingList.length === 0 || !existingList.some((m) => m.isFeatured);
        const created: SubmissionMediaAssetRecord = {
          id: asset.id,
          entityType: 'SUBMISSION',
          entityId: submissionId,
          filename: asset.filename,
          mimeType: asset.mimeType,
          category: asset.category,
          mediaType: 'IMAGE',
          width: asset.width,
          height: asset.height,
          fileSizeBytes: asset.fileSizeBytes,
          storageProvider: asset.storageProvider,
          storageKey: asset.storageKey,
          url: normalizeMediaPublicUrl(asset.url) || asset.url,
          originalUrl: normalizeMediaPublicUrl(asset.originalUrl) || asset.originalUrl,
          thumbnailUrl: asset.thumbnailUrl || null,
          webpUrl: asset.webpUrl || null,
          watermarkedUrl: asset.watermarkedUrl || null,
          watermarkApplied: asset.watermarkApplied,
          caption: asset.caption ?? null,
          sortOrder,
          isFeatured,
          processingStatus: 'READY',
          variants: asset.variants || null,
          createdAt: now,
          updatedAt: now,
        };

        const nextList = [...existingList, created];
        memorySubmissionMedia.set(submissionId, nextList);

        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};
        memorySubmissions.set(submissionId, {
          ...current,
          payload: {
            ...existingPayload,
            photos: nextList.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        });

        return { asset: created, assets: nextList };
      });
    }

    return await this.runWithPersistenceGuard(async () => {

      return await backend.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM property_submissions WHERE id = ${submissionId} AND submitter_customer_id = ${customerId} FOR UPDATE`
        );

        const [current] = await this.dbSelectSubmissions(
          tx,
          and(
            eq(propertySubmissions.id, submissionId),
            eq(propertySubmissions.submitterCustomerId, customerId)
          )
        );

        if (!current) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot modify photographs for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingRows = await this.dbSelectMediaAssets(
          tx,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
          [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
        );

        if (existingRows.length >= maxPhotos) {
          throw new PropertySubmissionDomainError(
            `Maximum ${maxPhotos} property photographs are permitted per submission.`,
            400
          );
        }

        const now = new Date();
        const sortOrder = existingRows.length;
        const isFeatured = existingRows.length === 0 || !existingRows.some((m) => m.isFeatured);

        const insertMediaValues: MediaAssetInsertRow = {
          id: asset.id,
          entityType: 'SUBMISSION',
          entityId: submissionId,
          filename: asset.filename,
          mimeType: asset.mimeType,
          category: asset.category,
          mediaType: 'IMAGE',
          width: asset.width,
          height: asset.height,
          fileSizeBytes: asset.fileSizeBytes,
          storageProvider: asset.storageProvider,
          storageKey: asset.storageKey,
          url: asset.url,
          originalUrl: asset.originalUrl,
          thumbnailUrl: asset.thumbnailUrl || null,
          webpUrl: asset.webpUrl || null,
          watermarkedUrl: asset.watermarkedUrl || null,
          watermarkApplied: asset.watermarkApplied,
          caption: asset.caption ?? null,
          sortOrder,
          isFeatured,
          processingStatus: 'READY',
          variants: asset.variants || null,
          createdAt: now,
          updatedAt: now,
        };

        const inserted = await this.dbInsertMediaAsset(tx, insertMediaValues);

        const createdRecord = mapDbRowToSubmissionMediaRecord(inserted);
        const nextAssets = [...existingRows.map(mapDbRowToSubmissionMediaRecord), createdRecord];

        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};

        const subUpdateValues: PropertySubmissionUpdateRow = {
          payload: {
            ...existingPayload,
            photos: nextAssets.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        };

        await this.dbUpdateSubmission(tx, submissionId, subUpdateValues);

        return { asset: createdRecord, assets: nextAssets };
      });
    });
  }

  async reorderSubmissionMedia(
    submissionId: string,
    customerId: string,
    orderedMediaIds: string[]
  ): Promise<SubmissionMediaAssetRecord[]> {
    const backend = this.resolvePersistenceBackend();

    if (backend.mode === 'memory') {
      return await withMemorySubmissionLock(submissionId, async () => {
        const current = memorySubmissions.get(submissionId);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot reorder photographs for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingList = memorySubmissionMedia.get(submissionId) || [];
        if (existingList.length !== orderedMediaIds.length) {
          throw new PropertySubmissionDomainError(
            'Reorder list must include every uploaded photograph for this submission.',
            400
          );
        }

        const byId = new Map(existingList.map((m) => [m.id, m]));
        const now = new Date();
        const reordered: SubmissionMediaAssetRecord[] = [];
        for (let i = 0; i < orderedMediaIds.length; i++) {
          const item = byId.get(orderedMediaIds[i]);
          if (!item) {
            throw new PropertySubmissionDomainError(
              `Photograph "${orderedMediaIds[i]}" does not belong to this submission.`,
              400
            );
          }
          reordered.push({ ...item, sortOrder: i, updatedAt: now });
        }

        memorySubmissionMedia.set(submissionId, reordered);
        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};
        memorySubmissions.set(submissionId, {
          ...current,
          payload: {
            ...existingPayload,
            photos: reordered.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        });

        return reordered;
      });
    }

    return await this.runWithPersistenceGuard(async () => {

      return await backend.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM property_submissions WHERE id = ${submissionId} AND submitter_customer_id = ${customerId} FOR UPDATE`
        );

        const [current] = await this.dbSelectSubmissions(
          tx,
          and(
            eq(propertySubmissions.id, submissionId),
            eq(propertySubmissions.submitterCustomerId, customerId)
          )
        );

        if (!current) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot reorder photographs for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingRows = await this.dbSelectMediaAssets(
          tx,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId))
        );

        if (existingRows.length !== orderedMediaIds.length) {
          throw new PropertySubmissionDomainError(
            'Reorder list must include every uploaded photograph for this submission.',
            400
          );
        }

        const byId = new Map(existingRows.map((r) => [r.id, r]));
        const now = new Date();
        const reordered: SubmissionMediaAssetRecord[] = [];

        for (let i = 0; i < orderedMediaIds.length; i++) {
          const mediaId = orderedMediaIds[i];
          if (!byId.has(mediaId)) {
            throw new PropertySubmissionDomainError(
              `Photograph "${mediaId}" does not belong to this submission.`,
              400
            );
          }
          const mediaReorderValues: MediaAssetUpdateRow = {
            sortOrder: i,
            updatedAt: now,
          };
          const [updatedRow] = await this.dbUpdateMediaAssetsReturning(
            tx,
            and(
              eq(mediaAssets.id, mediaId),
              eq(mediaAssets.entityType, 'SUBMISSION'),
              eq(mediaAssets.entityId, submissionId)
            ),
            mediaReorderValues
          );
          reordered.push(mapDbRowToSubmissionMediaRecord(updatedRow));
        }

        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};

        const subReorderUpdate: PropertySubmissionUpdateRow = {
          payload: {
            ...existingPayload,
            photos: reordered.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        };

        await this.dbUpdateSubmission(tx, submissionId, subReorderUpdate);

        return reordered;
      });
    });
  }

  async updateSubmissionMediaAsset(
    submissionId: string,
    customerId: string,
    mediaId: string,
    patch: UpdateSubmissionMediaInput
  ): Promise<SubmissionMediaAssetRecord[]> {
    const backend = this.resolvePersistenceBackend();

    if (backend.mode === 'memory') {
      return await withMemorySubmissionLock(submissionId, async () => {
        const current = memorySubmissions.get(submissionId);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot update photograph for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingList = [...(memorySubmissionMedia.get(submissionId) || [])].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
        );
        const targetIndex = existingList.findIndex((m) => m.id === mediaId);
        if (targetIndex === -1) {
          throw new PropertySubmissionDomainError('Photograph not found for this submission.', 404);
        }

        const now = new Date();
        const updatedList = existingList.map((m) => {
          if (m.id === mediaId) {
            return {
              ...m,
              isFeatured: patch.isFeatured === true ? true : m.isFeatured,
              category: patch.category !== undefined ? patch.category : m.category,
              caption: patch.caption !== undefined ? patch.caption : m.caption,
              updatedAt: now,
            };
          }
          return patch.isFeatured === true ? { ...m, isFeatured: false, updatedAt: now } : m;
        });

        memorySubmissionMedia.set(submissionId, updatedList);
        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};
        memorySubmissions.set(submissionId, {
          ...current,
          payload: {
            ...existingPayload,
            photos: updatedList.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        });

        return updatedList;
      });
    }

    return await this.runWithPersistenceGuard(async () => {

      return await backend.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM property_submissions WHERE id = ${submissionId} AND submitter_customer_id = ${customerId} FOR UPDATE`
        );

        const [current] = await this.dbSelectSubmissions(
          tx,
          and(
            eq(propertySubmissions.id, submissionId),
            eq(propertySubmissions.submitterCustomerId, customerId)
          )
        );

        if (!current) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot update photograph for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const [target] = await this.dbSelectMediaAssets(
          tx,
          and(
            eq(mediaAssets.id, mediaId),
            eq(mediaAssets.entityType, 'SUBMISSION'),
            eq(mediaAssets.entityId, submissionId)
          )
        );

        if (!target) {
          throw new PropertySubmissionDomainError('Photograph not found for this submission.', 404);
        }

        const now = new Date();
        if (patch.isFeatured === true) {
          const resetFeaturedValues: MediaAssetUpdateRow = {
            isFeatured: false,
            updatedAt: now,
          };
          await tx
            .update(mediaAssets)
            .set(resetFeaturedValues)
            .where(
              and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId))
            );
        }

        const updateFields: MediaAssetUpdateRow = {
          updatedAt: now,
        };
        if (patch.isFeatured === true) updateFields.isFeatured = true;
        if (patch.category !== undefined) updateFields.category = patch.category;
        if (patch.caption !== undefined) updateFields.caption = patch.caption;

        await tx
          .update(mediaAssets)
          .set(updateFields)
          .where(
            and(
              eq(mediaAssets.id, mediaId),
              eq(mediaAssets.entityType, 'SUBMISSION'),
              eq(mediaAssets.entityId, submissionId)
            )
          );

        const refreshedRows = await this.dbSelectMediaAssets(
          tx,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
          [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
        );

        const refreshedAssets = refreshedRows.map(mapDbRowToSubmissionMediaRecord);
        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};

        const subPatchUpdate: PropertySubmissionUpdateRow = {
          payload: {
            ...existingPayload,
            photos: refreshedAssets.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        };

        await this.dbUpdateSubmission(tx, submissionId, subPatchUpdate);

        return refreshedAssets;
      });
    });
  }

  async deleteSubmissionMediaAsset(
    submissionId: string,
    customerId: string,
    mediaId: string
  ): Promise<{
    deletedAsset: SubmissionMediaAssetRecord;
    remainingAssets: SubmissionMediaAssetRecord[];
    remainingReferencesCount: number;
  }> {
    const backend = this.resolvePersistenceBackend();

    if (backend.mode === 'memory') {
      return await withMemorySubmissionLock(submissionId, async () => {
        const current = memorySubmissions.get(submissionId);
        if (!current || current.submitterCustomerId !== customerId) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot delete photograph for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const existingList = [...(memorySubmissionMedia.get(submissionId) || [])].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime()
        );
        const deleted = existingList.find((m) => m.id === mediaId);
        if (!deleted) {
          throw new PropertySubmissionDomainError('Photograph not found for this submission.', 404);
        }

        const now = new Date();
        let remaining = existingList
          .filter((m) => m.id !== mediaId)
          .map((m, idx) => ({ ...m, sortOrder: idx, updatedAt: now }));

        if (remaining.length > 0 && !remaining.some((m) => m.isFeatured)) {
          remaining = remaining.map((m, idx) =>
            idx === 0 ? { ...m, isFeatured: true, updatedAt: now } : m
          );
        }

        memorySubmissionMedia.set(submissionId, remaining);

        let refCount = 0;
        for (const list of memorySubmissionMedia.values()) {
          for (const item of list) {
            if (item.storageKey === deleted.storageKey) refCount += 1;
          }
        }

        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};
        memorySubmissions.set(submissionId, {
          ...current,
          payload: {
            ...existingPayload,
            photos: remaining.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        });

        return {
          deletedAsset: deleted,
          remainingAssets: remaining,
          remainingReferencesCount: refCount,
        };
      });
    }

    return await this.runWithPersistenceGuard(async () => {

      return await backend.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM property_submissions WHERE id = ${submissionId} AND submitter_customer_id = ${customerId} FOR UPDATE`
        );

        const [current] = await this.dbSelectSubmissions(
          tx,
          and(
            eq(propertySubmissions.id, submissionId),
            eq(propertySubmissions.submitterCustomerId, customerId)
          )
        );

        if (!current) {
          throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
        }
        if (!SUBMITTABLE_STATUSES.includes(current.submissionStatus)) {
          throw new PropertySubmissionDomainError(
            `Cannot delete photograph for submission in status ${current.submissionStatus}`,
            409
          );
        }

        const [targetRow] = await this.dbSelectMediaAssets(
          tx,
          and(
            eq(mediaAssets.id, mediaId),
            eq(mediaAssets.entityType, 'SUBMISSION'),
            eq(mediaAssets.entityId, submissionId)
          )
        );

        if (!targetRow) {
          throw new PropertySubmissionDomainError('Photograph not found for this submission.', 404);
        }

        const deletedAsset = mapDbRowToSubmissionMediaRecord(targetRow);

        await tx
          .delete(mediaAssets)
          .where(
            and(
              eq(mediaAssets.id, mediaId),
              eq(mediaAssets.entityType, 'SUBMISSION'),
              eq(mediaAssets.entityId, submissionId)
            )
          );

        const remainingRows = await this.dbSelectMediaAssets(
          tx,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
          [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
        );

        const now = new Date();
        const needsFeaturedPromotion =
          remainingRows.length > 0 && !remainingRows.some((r) => r.isFeatured);

        const remainingAssets: SubmissionMediaAssetRecord[] = [];
        for (let i = 0; i < remainingRows.length; i++) {
          const row = remainingRows[i];
          const nextFeatured = needsFeaturedPromotion ? i === 0 : row.isFeatured;
          if (row.sortOrder !== i || row.isFeatured !== nextFeatured) {
            const mediaDeleteReorderValues: MediaAssetUpdateRow = {
              sortOrder: i,
              isFeatured: nextFeatured,
              updatedAt: now,
            };
            const [updatedRow] = await this.dbUpdateMediaAssetsReturning(
              tx,
              eq(mediaAssets.id, row.id),
              mediaDeleteReorderValues
            );
            remainingAssets.push(mapDbRowToSubmissionMediaRecord(updatedRow));
          } else {
            remainingAssets.push(mapDbRowToSubmissionMediaRecord(row));
          }
        }

        const refCountRes = await tx
          .select({ cnt: sql<number>`count(*)::int` })
          .from(mediaAssets)
          .where(eq(mediaAssets.storageKey, deletedAsset.storageKey));
        const remainingReferencesCount = Number(refCountRes[0]?.cnt ?? 0);

        const existingPayload =
          typeof current.payload === 'object' && current.payload !== null
            ? (current.payload as Record<string, unknown>)
            : {};

        const subDeleteUpdate: PropertySubmissionUpdateRow = {
          payload: {
            ...existingPayload,
            photos: remainingAssets.map(mapMediaAssetToSubmissionPhoto),
          },
          updatedAt: now,
        };

        await this.dbUpdateSubmission(tx, submissionId, subDeleteUpdate);

        return {
          deletedAsset,
          remainingAssets,
          remainingReferencesCount,
        };
      });
    });
  }

  private mapStaffQueueItem(s: SubmissionRecord, nowMs: number) {
    const effective = resolveEffectiveSubmissionPayload({
      payload: s.payload,
      originalPayload: s.originalPayload,
      curatedPayload: s.curatedPayload,
    }).effectivePayload as Record<string, any>;
    const location = (effective.location || {}) as Record<string, any>;
    const details = (effective.details || {}) as Record<string, any>;
    const submittedMs = s.submittedAt ? new Date(s.submittedAt).getTime() : new Date(s.createdAt).getTime();
    const queueAgeHours = Math.max(0, Math.round((nowMs - submittedMs) / (1000 * 60 * 60)));
    const slaStatus =
      s.submissionStatus === 'SUBMITTED' || s.submissionStatus === 'UNDER_REVIEW'
        ? queueAgeHours > 48
          ? 'BREACHED'
          : queueAgeHours > 24
          ? 'WARNING'
          : 'ON_TRACK'
        : 'ON_TRACK';

    const priceNum =
      s.listingType === 'RENTAL'
        ? Number(details.monthlyRent ?? 0)
        : Number(details.askingPrice ?? details.expectedPrice ?? 0);
    const priceLabel =
      Number.isFinite(priceNum) && priceNum > 0
        ? formatIndianCurrencyShort(priceNum, s.listingType === 'RENTAL')
        : null;

    const assignedReviewerId =
      s.assignedReviewerId ??
      (typeof (s.payload as any)?.assignedReviewerId === 'string'
        ? (s.payload as any).assignedReviewerId
        : null);

    return {
      id: s.id,
      referenceId: `GH-${s.id.replace(/^sub_/, '').slice(0, 8).toUpperCase()}`,
      submitterCustomerId: s.submitterCustomerId,
      listingType: s.listingType,
      listingSource: s.listingSource,
      propertyType: effective.propertyType || null,
      submissionStatus: s.submissionStatus,
      title:
        details.headline ||
        details.title ||
        effective.headline ||
        effective.title ||
        `${effective.propertyType || 'Property'} in ${location.locality || location.city || 'Kolkata'}`,
      city: location.city || 'Kolkata',
      locality: location.customLocalityDisplay || location.locality || null,
      projectName: location.customProjectDisplay || location.projectName || effective.projectName || null,
      priceLabel,
      assignedReviewerId,
      contactConfirmed: Boolean(s.contactConfirmed),
      version: typeof s.version === 'number' ? s.version : 1,
      queueAgeHours,
      slaStatus,
      createdAt: s.createdAt instanceof Date ? s.createdAt.toISOString() : new Date(s.createdAt).toISOString(),
      updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : new Date(s.updatedAt).toISOString(),
      submittedAt: s.submittedAt
        ? s.submittedAt instanceof Date
          ? s.submittedAt.toISOString()
          : new Date(s.submittedAt).toISOString()
        : null,
      publishedAt: s.publishedAt
        ? s.publishedAt instanceof Date
          ? s.publishedAt.toISOString()
          : new Date(s.publishedAt).toISOString()
        : null,
      deactivatedAt: s.deactivatedAt
        ? s.deactivatedAt instanceof Date
          ? s.deactivatedAt.toISOString()
          : new Date(s.deactivatedAt).toISOString()
        : null,
    };
  }

  async listSubmissionsForStaff(options: {
    status?: string;
    propertyType?: string;
    listingPurpose?: string;
    listingSource?: string;
    assignedReviewerId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: any[]; total: number; page: number; limit: number; countsByStatus: Record<string, number> }> {
    const page = options.page || 1;
    const limit = options.limit || 20;
    const nowMs = Date.now();

    const applyFilters = (rows: SubmissionRecord[]) => {
      let filtered = rows;
      if (!options.status || options.status === 'ALL') {
        filtered = filtered.filter((s) => s.submissionStatus !== 'DRAFT');
      } else {
        filtered = filtered.filter((s) => s.submissionStatus === options.status);
      }
      if (options.propertyType && options.propertyType !== 'ALL') {
        filtered = filtered.filter((s) => {
          const eff = resolveEffectiveSubmissionPayload({
            payload: s.payload,
            originalPayload: s.originalPayload,
            curatedPayload: s.curatedPayload,
          }).effectivePayload as Record<string, any>;
          return eff.propertyType === options.propertyType;
        });
      }
      if (options.listingPurpose && options.listingPurpose !== 'ALL') {
        filtered = filtered.filter((s) => s.listingType === options.listingPurpose);
      }
      if (options.listingSource && options.listingSource !== 'ALL') {
        filtered = filtered.filter((s) => s.listingSource === options.listingSource);
      }
      if (options.assignedReviewerId) {
        filtered = filtered.filter(
          (s) =>
            s.assignedReviewerId === options.assignedReviewerId ||
            (s.payload as any)?.assignedReviewerId === options.assignedReviewerId
        );
      }
      if (options.search) {
        const q = options.search.trim().toLowerCase();
        if (q) {
          filtered = filtered.filter((s) => {
            const eff = resolveEffectiveSubmissionPayload({
              payload: s.payload,
              originalPayload: s.originalPayload,
              curatedPayload: s.curatedPayload,
            }).effectivePayload;
            return (
              s.id.toLowerCase().includes(q) ||
              `gh-${s.id.replace(/^sub_/, '').slice(0, 8)}`.toLowerCase().includes(q) ||
              JSON.stringify(eff).toLowerCase().includes(q)
            );
          });
        }
      }
      return filtered;
    };

    const computeCounts = (rows: SubmissionRecord[]): Record<string, number> => {
      const nonDraftCount = rows.filter((s) => s.submissionStatus !== 'DRAFT').length;
      const countsByStatus: Record<string, number> = {
        ALL: nonDraftCount,
        SUBMITTED: 0,
        UNDER_REVIEW: 0,
        CHANGES_REQUESTED: 0,
        APPROVED: 0,
        PUBLISHED: 0,
        DEACTIVATED: 0,
        REJECTED: 0,
        WITHDRAWN: 0,
        DRAFT: 0,
      };
      for (const s of rows) {
        countsByStatus[s.submissionStatus] = (countsByStatus[s.submissionStatus] || 0) + 1;
      }
      return countsByStatus;
    };

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const allRows = Array.from(memorySubmissions.values()).sort(
        (a, b) =>
          (b.submittedAt?.getTime() || b.createdAt.getTime()) -
          (a.submittedAt?.getTime() || a.createdAt.getTime())
      );
      const filtered = applyFilters(allRows);
      const total = filtered.length;
      const startIndex = (page - 1) * limit;
      const paginated = filtered.slice(startIndex, startIndex + limit);

      return {
        items: paginated.map((s) => this.mapStaffQueueItem(s, nowMs)),
        total,
        page,
        limit,
        countsByStatus: computeCounts(allRows),
      };
    }

    return await this.runWithPersistenceGuard(async () => {
      const allRows = await this.dbSelectSubmissions(
        backend.db,
        undefined,
        [desc(propertySubmissions.submittedAt), desc(propertySubmissions.createdAt)]
      );
      const filtered = applyFilters(allRows);
      const total = filtered.length;
      const startIndex = (page - 1) * limit;
      const paginated = filtered.slice(startIndex, startIndex + limit);

      return {
        items: paginated.map((s) => this.mapStaffQueueItem(s, nowMs)),
        total,
        page,
        limit,
        countsByStatus: computeCounts(allRows),
      };
    });
  }

  async getSubmissionDetailForStaff(submissionId: string) {
    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId);
      if (!sub) throw new PropertySubmissionDomainError('Submission not found', 404);
      const reviews = memoryReviews.get(submissionId) || [];
      const media = memorySubmissionMedia.get(submissionId) || [];
      const attestation = memoryAttestations.get(submissionId)?.[0] || null;
      const dupFlags = memoryDuplicateFlags.get(submissionId) || [];
      const changeReqs = memoryChangeRequests.get(submissionId) || [];
      const submitterAcct =
        memoryCustomerAccounts.get(sub.submitterCustomerId) ||
        (await customerRepository.findById(sub.submitterCustomerId)) ||
        null;
      const payload = (sub.payload || {}) as Record<string, any>;
      const originalPayload = (sub.originalPayload || sub.payload || {}) as Record<string, any>;
      const curatedPayload = (sub.curatedPayload || null) as Record<string, any> | null;
      const precedence = resolveEffectiveSubmissionPayload({
        payload,
        originalPayload,
        curatedPayload,
        reviews,
      });
      const effectivePayload = precedence.effectivePayload as Record<string, any>;
      const reviewChecklist =
        ((sub.reviewChecklist as Record<string, boolean> | null) ||
          (payload.reviewChecklist as Record<string, boolean> | null) ||
          {});

      let publishedListingSlug: string | null = null;
      let linkedListingStatus: {
        id: string;
        listingType: 'RESALE' | 'RENTAL';
        slug: string | null;
        lifecycleStatus: string | null;
        verificationStatus: string | null;
      } | null = null;
      if (sub.resaleListingId) {
        const rl = await resaleListingRepository.findById(sub.resaleListingId);
        publishedListingSlug = rl?.slug ?? null;
        if (rl) {
          linkedListingStatus = {
            id: rl.id,
            listingType: 'RESALE',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
          };
        }
      } else if (sub.rentalListingId) {
        const rl = await rentalListingRepository.findById(sub.rentalListingId);
        publishedListingSlug = rl?.slug ?? null;
        if (rl) {
          linkedListingStatus = {
            id: rl.id,
            listingType: 'RENTAL',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
          };
        }
      }

      const statusConsistency: StatusConsistencyCheck = detectSubmissionListingStatusMismatch(
        sub.submissionStatus,
        linkedListingStatus?.lifecycleStatus ?? null
      );

      return {
        submission: sub,
        payload,
        originalPayload,
        curatedPayload,
        effectivePayload,
        curationConflicts: precedence.curationConflicts,
        customerChangedFields: precedence.customerChangedFields,
        staffCuratedFields: precedence.staffCuratedFields,
        hasCustomerResubmission: precedence.hasCustomerResubmission,
        photos: media.map(mapMediaAssetToSubmissionPhoto),
        mediaAssets: media,
        reviews: reviews.map((r) => ({
          id: r.id,
          submissionId: r.submissionId,
          staffUserId: r.staffUserId || null,
          eventType: r.eventType,
          previousStatus: r.previousStatus || null,
          newStatus: r.newStatus,
          internalNote: r.internalNote || null,
          submitterFeedback: r.submitterFeedback || null,
          metadata: r.metadata || null,
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : new Date(r.createdAt).toISOString(),
        })),
        attestation,
        assignedReviewerId: sub.assignedReviewerId ?? payload.assignedReviewerId ?? null,
        reviewChecklist,
        contactConfirmed: Boolean(sub.contactConfirmed || reviewChecklist.contactConfirmed),
        version: typeof sub.version === 'number' ? sub.version : 1,
        publishedAt: sub.publishedAt ? new Date(sub.publishedAt).toISOString() : null,
        publishedByStaffId: sub.publishedByStaffId ?? null,
        deactivatedAt: sub.deactivatedAt ? new Date(sub.deactivatedAt).toISOString() : null,
        deactivatedByStaffId: sub.deactivatedByStaffId ?? null,
        overrideReason: sub.overrideReason ?? null,
        overrideByStaffId: sub.overrideByStaffId ?? null,
        overrideAt: sub.overrideAt ? new Date(sub.overrideAt).toISOString() : null,
        publishedListingSlug:
          sub.submissionStatus === 'PUBLISHED' &&
          (!linkedListingStatus || linkedListingStatus.lifecycleStatus === 'PUBLISHED')
            ? publishedListingSlug
            : null,
        linkedListingStatus,
        statusConsistency,
        duplicateFlags: dupFlags.map((df) => ({
          ...df,
          createdAt: df.createdAt.toISOString(),
          updatedAt: df.updatedAt.toISOString(),
          resolvedAt: df.resolvedAt ? df.resolvedAt.toISOString() : null,
        })),
        changeRequests: changeReqs.map((cr) => ({
          ...cr,
          createdAt: cr.createdAt.toISOString(),
          updatedAt: cr.updatedAt.toISOString(),
          resolvedAt: cr.resolvedAt ? cr.resolvedAt.toISOString() : null,
        })),
        submitter: submitterAcct
          ? {
              id: submitterAcct.id,
              name: submitterAcct.name || null,
              phone: submitterAcct.phone || null,
              email: submitterAcct.email || null,
              accountType: submitterAcct.accountType || null,
            }
          : {
              id: sub.submitterCustomerId,
              name: null,
              phone: null,
              email: null,
              accountType: sub.listingSource === 'PARTNER' ? 'LISTING_PARTNER' : 'OWNER',
            },
      };
    }

    return await this.runWithPersistenceGuard(async () => {
      const [sub] = await this.dbSelectSubmissions(
        backend.db,
        eq(propertySubmissions.id, submissionId)
      );
      if (!sub) throw new PropertySubmissionDomainError('Submission not found', 404);

      const caps = await this.getSchemaCapabilities(backend.db);
      const [reviews, media, attestations, dupFlags, changeReqs, customerRows] = await Promise.all([
        this.dbSelectReviews(backend.db, [submissionId]),
        this.dbSelectMediaAssets(
          backend.db,
          and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
          [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
        ),
        caps.hasPartnerAttestationsTable
          ? backend.db
              .select()
              .from(partnerAttestations)
              .where(eq(partnerAttestations.submissionId, submissionId))
              .limit(1)
          : Promise.resolve([]),
        this.dbSelectDuplicateFlags(backend.db, submissionId),
        this.dbSelectChangeRequests(backend.db, submissionId),
        customerRepository.findById(sub.submitterCustomerId),
      ]);

      let publishedListingSlug: string | null = null;
      let linkedListingStatus: {
        id: string;
        listingType: 'RESALE' | 'RENTAL';
        slug: string | null;
        lifecycleStatus: string | null;
        verificationStatus: string | null;
      } | null = null;
      if (sub.resaleListingId) {
        const [rl] = await backend.db
          .select({
            id: resaleListings.id,
            slug: resaleListings.slug,
            lifecycleStatus: resaleListings.lifecycleStatus,
            verificationStatus: resaleListings.verificationStatus,
          })
          .from(resaleListings)
          .where(eq(resaleListings.id, sub.resaleListingId))
          .limit(1);
        publishedListingSlug = rl?.slug ?? null;
        if (rl) {
          linkedListingStatus = {
            id: rl.id,
            listingType: 'RESALE',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
          };
        }
      } else if (sub.rentalListingId) {
        const [rl] = await backend.db
          .select({
            id: rentalListings.id,
            slug: rentalListings.slug,
            lifecycleStatus: rentalListings.lifecycleStatus,
            verificationStatus: rentalListings.verificationStatus,
          })
          .from(rentalListings)
          .where(eq(rentalListings.id, sub.rentalListingId))
          .limit(1);
        publishedListingSlug = rl?.slug ?? null;
        if (rl) {
          linkedListingStatus = {
            id: rl.id,
            listingType: 'RENTAL',
            slug: rl.slug ?? null,
            lifecycleStatus: rl.lifecycleStatus ?? null,
            verificationStatus: rl.verificationStatus ?? null,
          };
        }
      }

      const statusConsistency: StatusConsistencyCheck = detectSubmissionListingStatusMismatch(
        sub.submissionStatus,
        linkedListingStatus?.lifecycleStatus ?? null
      );

      const payload = (sub.payload || {}) as Record<string, any>;
      const originalPayload = (sub.originalPayload || sub.payload || {}) as Record<string, any>;
      const curatedPayload = (sub.curatedPayload || null) as Record<string, any> | null;
      const precedence = resolveEffectiveSubmissionPayload({
        payload,
        originalPayload,
        curatedPayload,
        reviews,
      });
      const effectivePayload = precedence.effectivePayload as Record<string, any>;
      const reviewChecklist =
        ((sub.reviewChecklist as Record<string, boolean> | null) ||
          (payload.reviewChecklist as Record<string, boolean> | null) ||
          {});
      const submitter = customerRows || null;

      return {
        submission: sub,
        payload,
        originalPayload,
        curatedPayload,
        effectivePayload,
        curationConflicts: precedence.curationConflicts,
        customerChangedFields: precedence.customerChangedFields,
        staffCuratedFields: precedence.staffCuratedFields,
        hasCustomerResubmission: precedence.hasCustomerResubmission,
        photos: media.map(mapDbRowToSubmissionMediaRecord).map(mapMediaAssetToSubmissionPhoto),
        mediaAssets: media.map(mapDbRowToSubmissionMediaRecord),
        reviews: reviews.map((r) => ({
          id: r.id,
          submissionId: r.submissionId,
          staffUserId: r.staffUserId || null,
          eventType: r.eventType,
          previousStatus: r.previousStatus || null,
          newStatus: r.newStatus,
          internalNote: r.internalNote || null,
          submitterFeedback: r.submitterFeedback || null,
          metadata: r.metadata || null,
          createdAt: r.createdAt.toISOString(),
        })),
        attestation: attestations[0] || null,
        assignedReviewerId: sub.assignedReviewerId ?? payload.assignedReviewerId ?? null,
        reviewChecklist,
        contactConfirmed: Boolean(sub.contactConfirmed || reviewChecklist.contactConfirmed),
        version: typeof sub.version === 'number' ? sub.version : 1,
        publishedAt: sub.publishedAt ? sub.publishedAt.toISOString() : null,
        publishedByStaffId: sub.publishedByStaffId ?? null,
        deactivatedAt: sub.deactivatedAt ? sub.deactivatedAt.toISOString() : null,
        deactivatedByStaffId: sub.deactivatedByStaffId ?? null,
        overrideReason: sub.overrideReason ?? null,
        overrideByStaffId: sub.overrideByStaffId ?? null,
        overrideAt: sub.overrideAt ? sub.overrideAt.toISOString() : null,
        publishedListingSlug:
          sub.submissionStatus === 'PUBLISHED' &&
          (!linkedListingStatus || linkedListingStatus.lifecycleStatus === 'PUBLISHED')
            ? publishedListingSlug
            : null,
        linkedListingStatus,
        statusConsistency,
        duplicateFlags: dupFlags.map((df) => ({
          ...df,
          createdAt: df.createdAt.toISOString(),
          updatedAt: df.updatedAt.toISOString(),
          resolvedAt: df.resolvedAt ? df.resolvedAt.toISOString() : null,
        })),
        changeRequests: changeReqs.map((cr) => ({
          ...cr,
          createdAt: cr.createdAt.toISOString(),
          updatedAt: cr.updatedAt.toISOString(),
          resolvedAt: cr.resolvedAt ? cr.resolvedAt.toISOString() : null,
        })),
        submitter: submitter
          ? {
              id: submitter.id,
              name: submitter.name,
              phone: submitter.phone,
              email: submitter.email,
              accountType: submitter.accountType,
            }
          : null,
      };
    });
  }

  async startReview(submissionId: string, staffId: string, actorRole: string) {
    assertRepoStaffCapability(actorRole, 'submission.review');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const currentStatus = detail.submission.submissionStatus;
    if (!['SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED'].includes(currentStatus)) {
      throw new PropertySubmissionDomainError(
        `Cannot start verification review when submission is in status '${currentStatus}'.`,
        409
      );
    }
    const newStatus = 'UNDER_REVIEW';
    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();
    const assignedReviewerId = detail.submission.assignedReviewerId ?? staffId;

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        submissionStatus: newStatus,
        assignedReviewerId,
        version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
        updatedAt: now,
        reviewedAt: now,
      });
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'UNDER_REVIEW',
        previousStatus: currentStatus,
        newStatus,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const reviewUpdate: PropertySubmissionUpdateRow = {
            submissionStatus: newStatus,
            assignedReviewerId,
            version: (typeof detail.submission.version === 'number' ? detail.submission.version : 1) + 1,
            reviewedAt: now,
            updatedAt: now,
          };
          await this.dbUpdateSubmission(tx, submissionId, reviewUpdate);
          const reviewInsert: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'UNDER_REVIEW',
            previousStatus: currentStatus,
            newStatus,
            createdAt: now,
          };
          await this.dbInsertReview(tx, reviewInsert);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'START_REVIEW',
      submissionId,
      submissionId,
      { status: currentStatus },
      { status: newStatus, assignedReviewerId }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type: 'SUBMISSION_STATUS_CHANGED',
      title: 'Verification Review Started',
      message: 'A Great Homes verification specialist has started reviewing your submission.',
      resourceId: submissionId,
      dedupKey: `sub_review_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: newStatus },
    });

    return { success: true, submissionStatus: newStatus };
  }

  async requestChanges(
    submissionId: string,
    staffId: string,
    actorRole: string,
    input: { submitterFeedback: string; internalNote?: string; checklist?: Record<string, boolean> }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.requestChanges');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const currentStatus = detail.submission.submissionStatus;
    if (!['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(currentStatus)) {
      throw new PropertySubmissionDomainError(
        `Cannot request changes from status '${currentStatus}'.`,
        409
      );
    }
    const newStatus = 'CHANGES_REQUESTED';
    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();

    const mergedChecklist = {
      ...(detail.reviewChecklist || {}),
      ...(input.checklist || {}),
    };
    const nextContactConfirmed =
      typeof input.checklist?.contactConfirmed === 'boolean'
        ? input.checklist.contactConfirmed
        : Boolean(detail.submission.contactConfirmed);

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        submissionStatus: newStatus,
        reviewChecklist: mergedChecklist,
        contactConfirmed: nextContactConfirmed,
        version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
        reviewedAt: now,
        updatedAt: now,
      });
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'CHANGES_REQUESTED',
        previousStatus: currentStatus,
        newStatus,
        submitterFeedback: input.submitterFeedback,
        internalNote: input.internalNote || null,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const changesReqUpdate: PropertySubmissionUpdateRow = {
            submissionStatus: newStatus,
            reviewChecklist: mergedChecklist,
            contactConfirmed: nextContactConfirmed,
            version: (typeof detail.submission.version === 'number' ? detail.submission.version : 1) + 1,
            reviewedAt: now,
            updatedAt: now,
          };
          await this.dbUpdateSubmission(tx, submissionId, changesReqUpdate);
          const changesReqReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'CHANGES_REQUESTED',
            previousStatus: currentStatus,
            newStatus,
            submitterFeedback: input.submitterFeedback,
            internalNote: input.internalNote || null,
            createdAt: now,
          };
          await this.dbInsertReview(tx, changesReqReview);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'REQUEST_CHANGES',
      submissionId,
      submissionId,
      { status: currentStatus },
      { status: newStatus, submitterFeedback: input.submitterFeedback }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type: 'SUBMISSION_STATUS_CHANGED',
      title: 'Changes Requested for Your Listing',
      message: input.submitterFeedback,
      resourceId: submissionId,
      dedupKey: `sub_changes_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: newStatus },
    });

    return { success: true, submissionStatus: newStatus };
  }

  async addInternalNote(submissionId: string, staffId: string, actorRole: string, internalNote: string) {
    assertRepoStaffCapability(actorRole, 'submission.manageNotes');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'INTERNAL_NOTE',
        previousStatus: detail.submission.submissionStatus,
        newStatus: detail.submission.submissionStatus,
        internalNote,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        const noteReview: PropertySubmissionReviewInsertRow = {
          id: reviewId,
          submissionId,
          staffUserId: staffId,
          eventType: 'INTERNAL_NOTE',
          previousStatus: detail.submission.submissionStatus,
          newStatus: detail.submission.submissionStatus,
          internalNote,
          createdAt: now,
        };
        await this.dbInsertReview(backend.db, noteReview);
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'ADD_NOTE',
      submissionId,
      submissionId,
      null,
      { reviewId }
    );
    return { success: true, reviewId };
  }

  async assignReviewer(submissionId: string, staffId: string, actorRole: string, reviewerId: string) {
    assertRepoStaffCapability(actorRole, 'submission.assign');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const previousReviewerId = detail.assignedReviewerId ?? null;
    const now = new Date();
    const reviewId = `rev_${uuidv4()}`;

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        assignedReviewerId: reviewerId,
        updatedAt: now,
      });
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'INTERNAL_NOTE',
        previousStatus: sub.submissionStatus,
        newStatus: sub.submissionStatus,
        internalNote: `Assigned reviewer ${reviewerId}`,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const assignUpdate: PropertySubmissionUpdateRow = {
            assignedReviewerId: reviewerId,
            updatedAt: now,
          };
          await this.dbUpdateSubmission(tx, submissionId, assignUpdate);
          const assignReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'INTERNAL_NOTE',
            previousStatus: detail.submission.submissionStatus,
            newStatus: detail.submission.submissionStatus,
            internalNote: `Assigned reviewer ${reviewerId}`,
            createdAt: now,
          };
          await this.dbInsertReview(tx, assignReview);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'ASSIGN_REVIEWER',
      submissionId,
      submissionId,
      { assignedReviewerId: previousReviewerId },
      { assignedReviewerId: reviewerId }
    );

    return { success: true, assignedReviewerId: reviewerId };
  }

  async updateChecklist(
    submissionId: string,
    staffId: string,
    actorRole: string,
    input: { checklist?: Record<string, boolean>; contactConfirmed?: boolean }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.review');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const now = new Date();
    const mergedChecklist: Record<string, boolean> = {
      ...(detail.reviewChecklist || {}),
      ...(input.checklist || {}),
    };
    if (typeof input.contactConfirmed === 'boolean') {
      mergedChecklist.contactConfirmed = input.contactConfirmed;
    }
    const nextContactConfirmed =
      typeof input.contactConfirmed === 'boolean'
        ? input.contactConfirmed
        : typeof mergedChecklist.contactConfirmed === 'boolean'
        ? mergedChecklist.contactConfirmed
        : Boolean(detail.submission.contactConfirmed);

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        reviewChecklist: mergedChecklist,
        contactConfirmed: nextContactConfirmed,
        updatedAt: now,
      });
    } else {
      await this.runWithPersistenceGuard(async () => {
        const checklistUpdate: PropertySubmissionUpdateRow = {
          reviewChecklist: mergedChecklist,
          contactConfirmed: nextContactConfirmed,
          updatedAt: now,
        };
        await this.dbUpdateSubmission(backend.db, submissionId, checklistUpdate);
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'REVIEW',
      submissionId,
      submissionId,
      { contactConfirmed: detail.contactConfirmed },
      { reviewChecklist: mergedChecklist, contactConfirmed: nextContactConfirmed }
    );

    return {
      success: true,
      reviewChecklist: mergedChecklist,
      contactConfirmed: nextContactConfirmed,
    };
  }

  async editCuratedData(
    submissionId: string,
    staffId: string,
    actorRole: string,
    patch: {
      title?: string | null;
      headline?: string | null;
      description?: string | null;
      customLocalityDisplay?: string | null;
      customProjectDisplay?: string | null;
      location?: Record<string, unknown>;
      details?: Record<string, unknown>;
    }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.editCurated');

    // Validate UUID syntax for explicit curated locationId (Case B fail-closed)
    if (
      patch.location &&
      Object.prototype.hasOwnProperty.call(patch.location, 'locationId') &&
      patch.location.locationId !== null &&
      patch.location.locationId !== undefined &&
      patch.location.locationId !== ''
    ) {
      if (!isValidUuid(patch.location.locationId, false)) {
        throw new PropertySubmissionDomainError(
          `INVALID_LOCATION_ID_FORMAT: locationId '${String(patch.location.locationId)}' is not a valid UUID.`,
          400,
          { 'location.locationId': 'locationId must be a valid UUID.' }
        );
      }
    }

    const prepareCuratedMutation = (
      lockedSub: SubmissionRecord,
      existingReviews: SubmissionReviewRecord[]
    ) => {
      const lockedStatus = lockedSub.submissionStatus;
      if (
        lockedStatus === 'PUBLISHED' ||
        Boolean(lockedSub.resaleListingId || lockedSub.rentalListingId)
      ) {
        throw new PropertySubmissionDomainError(
          'Cannot edit curated submission data after publication. Edit the live listing via Admin Listing Management instead.',
          409
        );
      }
      if (lockedStatus === 'DRAFT' || lockedStatus === 'WITHDRAWN' || lockedStatus === 'REJECTED') {
        throw new PropertySubmissionDomainError(
          `Cannot edit curated data for submission in status '${lockedStatus}'.`,
          409
        );
      }

      // Base curated edits on the resolved effective payload so latest customer resubmissions
      // are never clobbered by stale pre-resubmission snapshots.
      const computedBaseCurated = resolveEffectiveSubmissionPayload({
        payload: lockedSub.payload,
        originalPayload: lockedSub.originalPayload,
        curatedPayload: lockedSub.curatedPayload,
        reviews: existingReviews,
      }).effectivePayload;
      const computedNextCurated = deepMergeCuratedPayload(computedBaseCurated, patch);

      // Provenance-aware bathroomCount curation validation (Correction 5: 1..30 or NULL; 0 & 31+ rejected; PLOT requires NULL)
      const computedFieldChanges: Array<{
        field: string;
        before: unknown;
        after: unknown;
        staffUserId: string;
        staffRole: string;
      }> = [];
      const recordedFields = new Set<string>();

      if (
        patch.details &&
        Object.prototype.hasOwnProperty.call(patch.details, 'bathroomCount')
      ) {
        const effectivePropertyType = String(
          (computedNextCurated as Record<string, unknown>).propertyType ||
            ((computedNextCurated.details as Record<string, unknown> | undefined)?.propertyType ?? 'APARTMENT')
        ).toUpperCase();
        const bathroomCheck = validateCanonicalBathroomCount({
          propertyType: effectivePropertyType,
          bathroomCount: patch.details.bathroomCount,
          provenance: 'STAFF_CURATED',
        });
        if (!bathroomCheck.valid) {
          throw new PropertySubmissionDomainError(bathroomCheck.error, 400, {
            'details.bathroomCount': bathroomCheck.error,
          });
        }
        const prevDetails =
          computedBaseCurated.details && typeof computedBaseCurated.details === 'object'
            ? (computedBaseCurated.details as Record<string, unknown>)
            : {};
        computedFieldChanges.push({
          field: 'details.bathroomCount',
          before: prevDetails.bathroomCount ?? null,
          after: bathroomCheck.value,
          staffUserId: staffId,
          staffRole: actorRole,
        });
        recordedFields.add('details.bathroomCount');
      }

      // Record granular fieldChanges for every curated field modified by staff
      for (const diff of computePayloadFieldDiff(computedBaseCurated, computedNextCurated)) {
        if (!recordedFields.has(diff.field)) {
          computedFieldChanges.push({
            field: diff.field,
            before: diff.before,
            after: diff.after,
            staffUserId: staffId,
            staffRole: actorRole,
          });
          recordedFields.add(diff.field);
        }
      }

      const currentVersion = typeof lockedSub.version === 'number' ? lockedSub.version : 1;
      const computedNextVersion = currentVersion + 1;
      const computedPreservedOriginal = (lockedSub.originalPayload ?? lockedSub.payload) as Record<
        string,
        unknown
      >;
      const computedReviewMetadata = {
        before: computedBaseCurated,
        after: computedNextCurated,
        staffRole: actorRole,
        ...(computedFieldChanges.length > 0 ? { fieldChanges: computedFieldChanges } : {}),
      };

      return {
        currentStatus: lockedStatus,
        baseCurated: computedBaseCurated,
        nextCurated: computedNextCurated,
        preservedOriginal: computedPreservedOriginal,
        currentVersion,
        nextVersion: computedNextVersion,
        fieldChanges: computedFieldChanges,
        reviewMetadata: computedReviewMetadata,
      };
    };

    const now = new Date();
    const reviewId = `rev_${uuidv4()}`;
    let baseCurated: Record<string, unknown> = {};
    let nextCurated: Record<string, unknown> = {};
    let preservedOriginal: Record<string, unknown> = {};
    let nextVersion = 1;
    let fieldChanges: Array<{
      field: string;
      before: unknown;
      after: unknown;
      staffUserId: string;
      staffRole: string;
    }> = [];

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      await withMemorySubmissionLock(submissionId, async () => {
        const sub = memorySubmissions.get(submissionId);
        if (!sub) {
          throw new PropertySubmissionDomainError('Submission not found', 404);
        }
        const existingReviews = memoryReviews.get(submissionId) || [];
        const prepared = prepareCuratedMutation(sub, existingReviews);
        baseCurated = prepared.baseCurated;
        nextCurated = prepared.nextCurated;
        preservedOriginal = prepared.preservedOriginal;
        nextVersion = prepared.nextVersion;
        fieldChanges = prepared.fieldChanges;

        memorySubmissions.set(submissionId, {
          ...sub,
          originalPayload: preservedOriginal,
          curatedPayload: nextCurated,
          version: nextVersion,
          updatedAt: now,
        });
        const revs = memoryReviews.get(submissionId) || [];
        revs.push({
          id: reviewId,
          submissionId,
          staffUserId: staffId,
          eventType: 'EDIT_CURATED',
          previousStatus: prepared.currentStatus,
          newStatus: prepared.currentStatus,
          internalNote: 'Staff edited curated listing presentation while preserving original submission.',
          metadata: prepared.reviewMetadata,
          createdAt: now,
        });
        memoryReviews.set(submissionId, revs);
      });
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT id FROM property_submissions WHERE id = ${submissionId} FOR UPDATE`
          );

          const [lockedSub] = await this.dbSelectSubmissions(
            tx,
            eq(propertySubmissions.id, submissionId)
          );
          if (!lockedSub) {
            throw new PropertySubmissionDomainError('Submission not found', 404);
          }

          if (
            lockedSub.submissionStatus === 'PUBLISHED' ||
            Boolean(lockedSub.resaleListingId || lockedSub.rentalListingId)
          ) {
            throw new PropertySubmissionDomainError(
              'Cannot edit curated submission data after publication. Edit the live listing via Admin Listing Management instead.',
              409
            );
          }
          if (
            lockedSub.submissionStatus === 'DRAFT' ||
            lockedSub.submissionStatus === 'WITHDRAWN' ||
            lockedSub.submissionStatus === 'REJECTED'
          ) {
            throw new PropertySubmissionDomainError(
              `Cannot edit curated data for submission in status '${lockedSub.submissionStatus}'.`,
              409
            );
          }

          const existingReviews = await this.dbSelectReviews(tx, [submissionId]);
          const prepared = prepareCuratedMutation(lockedSub, existingReviews);
          baseCurated = prepared.baseCurated;
          nextCurated = prepared.nextCurated;
          preservedOriginal = prepared.preservedOriginal;
          nextVersion = prepared.nextVersion;
          fieldChanges = prepared.fieldChanges;

          const curatedUpdate: PropertySubmissionUpdateRow = {
            originalPayload: preservedOriginal,
            curatedPayload: nextCurated,
            version: prepared.nextVersion,
            updatedAt: now,
          };
          const [updated] = await this.dbUpdateSubmission(
            tx,
            submissionId,
            curatedUpdate,
            {
              allowedStatuses: ['SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'DEACTIVATED'],
              requireUnlinked: true,
              expectedVersion: prepared.currentVersion,
            }
          );
          if (!updated) {
            throw new PropertySubmissionDomainError(
              'Cannot edit curated submission data after publication. Edit the live listing via Admin Listing Management instead.',
              409
            );
          }
          nextVersion = updated.version;

          const curatedReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'EDIT_CURATED',
            previousStatus: prepared.currentStatus,
            newStatus: prepared.currentStatus,
            internalNote: 'Staff edited curated listing presentation while preserving original submission.',
            metadata: prepared.reviewMetadata,
            createdAt: now,
          };
          await this.dbInsertReview(tx, curatedReview);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'EDIT_CURATED',
      submissionId,
      submissionId,
      baseCurated,
      nextCurated,
      fieldChanges.length > 0 ? { fieldChanges } : undefined
    );

    return {
      success: true,
      curatedPayload: nextCurated,
      originalPayload: preservedOriginal,
      version: nextVersion,
    };
  }

  async approveSubmission(
    submissionId: string,
    staffId: string,
    actorRole: string,
    input?: {
      contactConfirmed?: boolean;
      checklist?: Record<string, boolean>;
      internalNote?: string;
      submitterFeedback?: string;
    }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.approve');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const currentStatus = detail.submission.submissionStatus;
    if (currentStatus !== 'SUBMITTED' && currentStatus !== 'UNDER_REVIEW') {
      throw new PropertySubmissionDomainError(
        `Cannot approve submission in status '${currentStatus}'. Must be SUBMITTED or UNDER_REVIEW.`,
        409
      );
    }
    const mediaList = await this.listSubmissionMedia(
      submissionId,
      detail.submission.submitterCustomerId
    );
    if (mediaList.length < 3) {
      throw new PropertySubmissionDomainError('Minimum 3 photographs are required for approval.', 400);
    }
    if (mediaList.length > 15) {
      throw new PropertySubmissionDomainError('Maximum 15 photographs are permitted.', 400);
    }

    const mergedChecklist: Record<string, boolean> = {
      ...(detail.reviewChecklist || {}),
      ...(input?.checklist || {}),
    };
    if (typeof input?.contactConfirmed === 'boolean') {
      mergedChecklist.contactConfirmed = input.contactConfirmed;
    }

    const effectiveContactConfirmed =
      input?.contactConfirmed === true ||
      mergedChecklist.contactConfirmed === true ||
      Boolean(detail.submission.contactConfirmed);

    if (!effectiveContactConfirmed) {
      throw new PropertySubmissionDomainError(
        'Direct verification confirmation with the submitter (contactConfirmed) is required before approving this submission.',
        400
      );
    }

    const newStatus = 'APPROVED';
    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        submissionStatus: newStatus,
        reviewChecklist: { ...mergedChecklist, contactConfirmed: true },
        contactConfirmed: true,
        version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
        approvedAt: now,
        reviewedAt: now,
        updatedAt: now,
      });
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'APPROVED',
        previousStatus: currentStatus,
        newStatus,
        internalNote: input?.internalNote || null,
        submitterFeedback: input?.submitterFeedback || null,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const approveUpdate: PropertySubmissionUpdateRow = {
            submissionStatus: newStatus,
            reviewChecklist: { ...mergedChecklist, contactConfirmed: true },
            contactConfirmed: true,
            version: (typeof detail.submission.version === 'number' ? detail.submission.version : 1) + 1,
            approvedAt: now,
            reviewedAt: now,
            updatedAt: now,
          };
          await this.dbUpdateSubmission(tx, submissionId, approveUpdate);

          const approveReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'APPROVED',
            previousStatus: currentStatus,
            newStatus,
            internalNote: input?.internalNote || null,
            submitterFeedback: input?.submitterFeedback || null,
            createdAt: now,
          };
          await this.dbInsertReview(tx, approveReview);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'APPROVE',
      submissionId,
      submissionId,
      { status: currentStatus },
      { status: newStatus, contactConfirmed: true }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type: 'SUBMISSION_STATUS_CHANGED',
      title: 'Listing Approved for Publication',
      message: 'Your submission passed Great Homes verification and is queued for public catalog publication.',
      resourceId: submissionId,
      dedupKey: `sub_approved_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: newStatus },
    });

    return { success: true, submissionStatus: newStatus };
  }

  async rejectSubmission(
    submissionId: string,
    staffId: string,
    actorRole: string,
    input: { reason: string; internalNote?: string }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.reject');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const currentStatus = detail.submission.submissionStatus;
    if (currentStatus === 'PUBLISHED' || currentStatus === 'REJECTED') {
      throw new PropertySubmissionDomainError(
        `Cannot reject submission in status '${currentStatus}'.`,
        409
      );
    }

    const newStatus = 'REJECTED';
    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        submissionStatus: newStatus,
        version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
        reviewedAt: now,
        updatedAt: now,
      });
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'REJECTED',
        previousStatus: currentStatus,
        newStatus,
        submitterFeedback: input.reason,
        internalNote: input.internalNote || null,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const rejectUpdate: PropertySubmissionUpdateRow = {
            submissionStatus: newStatus,
            version: (typeof detail.submission.version === 'number' ? detail.submission.version : 1) + 1,
            reviewedAt: now,
            updatedAt: now,
          };
          await this.dbUpdateSubmission(tx, submissionId, rejectUpdate);

          const rejectReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'REJECTED',
            previousStatus: currentStatus,
            newStatus,
            submitterFeedback: input.reason,
            internalNote: input.internalNote || null,
            createdAt: now,
          };
          await this.dbInsertReview(tx, rejectReview);
        });
      });
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'REJECT',
      submissionId,
      submissionId,
      { status: currentStatus },
      { status: newStatus, reason: input.reason }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type: 'SUBMISSION_STATUS_CHANGED',
      title: 'Submission Verification Declined',
      message: input.reason,
      resourceId: submissionId,
      dedupKey: `sub_rejected_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: newStatus },
    });

    return { success: true, submissionStatus: newStatus };
  }

  private mapListingMediaCategory(rawCategory: string): 'HERO' | 'EXTERIOR' | 'INTERIOR' | 'LIVING' | 'BEDROOM' | 'KITCHEN' | 'BALCONY' | 'AMENITY' | 'GALLERY' {
    const upper = (rawCategory || '').trim().toUpperCase().replace(/\s+/g, '_');
    const valid = new Set(['HERO', 'EXTERIOR', 'INTERIOR', 'LIVING', 'BEDROOM', 'KITCHEN', 'BALCONY', 'AMENITY', 'GALLERY']);
    if (valid.has(upper)) return upper as any;
    if (upper.includes('LIVING')) return 'LIVING';
    if (upper.includes('BED')) return 'BEDROOM';
    if (upper.includes('KITCHEN')) return 'KITCHEN';
    if (upper.includes('BALCONY')) return 'BALCONY';
    if (upper.includes('EXTERIOR') || upper.includes('PLOT') || upper.includes('BUILDING') || upper.includes('STREET')) {
      return 'EXTERIOR';
    }
    if (upper.includes('AMENIT')) return 'AMENITY';
    return 'GALLERY';
  }

  async publishSubmission(
    submissionId: string,
    staffId: string,
    actorRole: string,
    options?: {
      skipApprovedCheckForOverride?: boolean;
      overrideReason?: string;
      customLocalityException?: SuperAdminExceptionInput | null;
      legacyCarpetAreaException?: SuperAdminExceptionInput | null;
    }
  ) {
    if (!options?.skipApprovedCheckForOverride) {
      assertRepoStaffCapability(actorRole, 'submission.publish');
    }

    const backend = this.resolvePersistenceBackend();
    const now = new Date();
    const reviewId = `rev_${uuidv4()}`;
    const eventType = options?.overrideReason ? 'OVERRIDE' : 'PUBLISHED';

    const executeMemoryPublish = async () => {
      return await withMemorySubmissionLock(submissionId, async () => {
        const sub = memorySubmissions.get(submissionId);
        if (!sub) {
          throw new PropertySubmissionDomainError('Property submission not found.', 404);
        }

        const currentStatus = sub.submissionStatus;
        const existingLinkedId =
          sub.listingType === 'RENTAL' ? sub.rentalListingId ?? null : sub.resaleListingId ?? null;

        // Idempotent publish: already published and linked -> return cleanly without overwriting listing
        if (currentStatus === 'PUBLISHED' && existingLinkedId) {
          const existingListing =
            sub.listingType === 'RENTAL'
              ? await rentalListingRepository.findById(existingLinkedId)
              : await resaleListingRepository.findById(existingLinkedId);
          return {
            success: true,
            submissionStatus: 'PUBLISHED' as const,
            listingId: existingLinkedId,
            slug: existingListing?.slug ?? '',
            idempotent: true,
          };
        }

        // Non-destructive reactivation if an override targets PUBLISHED for an already-linked listing
        if (options?.skipApprovedCheckForOverride && existingLinkedId) {
          return {
            __delegateReactivate: true as const,
          };
        }

        if (!options?.skipApprovedCheckForOverride && currentStatus !== 'APPROVED') {
          throw new PropertySubmissionDomainError(
            `Cannot publish submission in status '${currentStatus}'. Must be APPROVED first.`,
            409
          );
        }

        if (!options?.skipApprovedCheckForOverride && !sub.contactConfirmed) {
          throw new PropertySubmissionDomainError(
            'Cannot publish submission until direct contact with the owner/partner is confirmed (contactConfirmed).',
            400
          );
        }

        const mediaList = await this.listSubmissionMedia(submissionId, sub.submitterCustomerId);
        if (mediaList.length < 3) {
          throw new PropertySubmissionDomainError('Minimum 3 photographs are required for publication.', 400);
        }
        if (mediaList.length > 15) {
          throw new PropertySubmissionDomainError('Maximum 15 photographs are permitted.', 400);
        }

        const reviewList = memoryReviews.get(submissionId) || [];
        const [initialAmenities, allFurnishingItems] = await Promise.all([
          amenityRepository.findAll(),
          furnishingRepository.listCatalogueItems({ activeOnly: false }),
        ]);

        let allAmenities = initialAmenities;
        const effectiveMergedPayload = resolveEffectiveSubmissionPayload({
          payload: sub.payload,
          originalPayload: sub.originalPayload,
          curatedPayload: sub.curatedPayload,
          reviews: reviewList,
        }).effectivePayload;
        const requestedAmenitySlugs = Array.isArray((effectiveMergedPayload?.details as any)?.amenities)
          ? ((effectiveMergedPayload?.details as any).amenities as unknown[])
          : [];
        if (requestedAmenitySlugs.length > 0) {
          const { AUTHORITATIVE_MASTER_AMENITY_BY_SLUG } = await import(
            '../amenities/masterAmenityCatalogue'
          );
          const { getEquivalentAmenitySlugs } = await import('../amenities/amenityTaxonomy');
          const existingBySlug = new Set(allAmenities.map((a) => a.slug.toLowerCase()));
          let seededAny = false;
          for (const rawSlug of requestedAmenitySlugs) {
            if (typeof rawSlug !== 'string' || !rawSlug.trim()) continue;
            const slug = rawSlug.trim().toLowerCase();
            const equivalents = getEquivalentAmenitySlugs(slug);
            if (slug === 'security-cctv') equivalents.push('cctv-surveillance');
            if (equivalents.some((eq) => existingBySlug.has(eq.toLowerCase()))) continue;

            const masterEntry =
              AUTHORITATIVE_MASTER_AMENITY_BY_SLUG.get(slug) ||
              equivalents
                .map((eq) => AUTHORITATIVE_MASTER_AMENITY_BY_SLUG.get(eq))
                .find((item) => Boolean(item));
            if (masterEntry && !existingBySlug.has(masterEntry.slug.toLowerCase())) {
              await amenityRepository.create({
                name: masterEntry.name,
                slug: masterEntry.slug,
                category: masterEntry.category,
                icon: masterEntry.icon,
              });
              existingBySlug.add(masterEntry.slug.toLowerCase());
              seededAny = true;
            }
          }
          if (seededAny) {
            allAmenities = await amenityRepository.findAll();
          }
        }

        let mapped;
        try {
          mapped = await mapSubmissionToListingInput({
            submission: sub,
            mediaAssets: mediaList,
            reviews: reviewList,
            availableAmenities: allAmenities.map((a) => ({
              id: a.id,
              name: a.name,
              slug: a.slug,
              category: a.category,
            })),
            availableFurnishingItems: allFurnishingItems,
            findProjectById: async (projId) => {
              const p = await projectRepository.findById(projId);
              if (!p) return null;
              return { id: p.id, name: p.name, slug: p.slug, locationId: p.locationId };
            },
            findProjectConfigurationsByProjectId: async (projId) => {
              const configs = await projectConfigurationRepository.findByProjectId(projId);
              return configs.map((c) => ({ id: c.id }));
            },
            findLocationById: async (locId) => {
              const loc = await locationRepository.findById(locId);
              if (!loc) return null;
              return { id: loc.id, name: loc.name, slug: loc.slug, type: loc.type };
            },
            actor: { id: staffId, role: actorRole },
            customLocalityException: options?.customLocalityException ?? null,
          });
        } catch (err) {
          if (err instanceof SubmissionMappingError) {
            throw new PropertySubmissionDomainError(
              err.message,
              err.statusCode,
              (err.details?.fieldErrors as Record<string, string> | undefined) ?? undefined
            );
          }
          throw err;
        }

        const createdListingId = `list_${uuidv4()}`;
        const finalSlug = await generateNewListingSlug({
          projectName: mapped.projectNameForSlug || mapped.customProjectDisplay,
          locationName: mapped.locationNameForSlug || mapped.customLocalityDisplay,
          bedroomCount: mapped.bedroomCount,
          propertyType: mapped.propertyType,
          typology: mapped.typology,
          plotArea: mapped.propertyType === 'PLOT' ? mapped.plotArea : null,
          listingType: mapped.listingType === 'RENTAL' ? 'rental' : 'resale',
          checkExists: async (candidateSlug) => {
            if (mapped.listingType === 'RENTAL') {
              return Boolean(await rentalListingRepository.findBySlug(candidateSlug));
            }
            return Boolean(await resaleListingRepository.findBySlug(candidateSlug));
          },
        });

        const submitter = await customerRepository.findById(sub.submitterCustomerId).catch(() => null);
        const effPayload = resolveEffectiveSubmissionPayload({
          payload: sub.payload,
          originalPayload: sub.originalPayload,
          curatedPayload: sub.curatedPayload,
          reviews: reviewList,
        }).effectivePayload as Record<string, any>;
        const submitterName = submitter?.fullName || effPayload.submitterName || null;
        const submitterPhone = submitter?.phone || effPayload.submitterPhone || null;
        const submitterEmail = submitter?.email || effPayload.submitterEmail || null;

        const commonPrivate = {
          listingPartyType: mapped.listingPartyType,
          listingPartyDisplayName: mapped.listingPartyDisplayName,
          ownerName: mapped.listingPartyType === 'OWNER' ? submitterName : null,
          ownerPhone: mapped.listingPartyType === 'OWNER' ? submitterPhone : null,
          ownerEmail: mapped.listingPartyType === 'OWNER' ? submitterEmail : null,
          brokerName: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterName : null,
          brokerPhone: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterPhone : null,
          brokerEmail: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterEmail : null,
          privatePhone: submitterPhone,
          privateEmail: submitterEmail,
          source: `SUBMISSION:${submissionId}`,
          lifecycleStatus: 'PUBLISHED' as const,
          verificationStatus: 'VERIFIED' as const,
          verifiedAt: now,
          verifiedBy: staffId,
        };

        const structuralSpecsFields = {
          bathroomCount: mapped.bathroomCount,
          balconyCount: mapped.balconyCount,
          coveredParking: mapped.coveredParking,
          openParking: mapped.openParking,
          propertyAgeYears: mapped.propertyAgeYears,
          totalFloors: mapped.totalFloors,
          isCornerPlot: mapped.isCornerPlot,
          headline: mapped.headline,
        };

        try {
          if (mapped.listingType === 'RENTAL') {
            await rentalListingRepository.create({
              id: createdListingId,
              slug: finalSlug,
              projectId: mapped.projectId,
              locationId: mapped.locationId,
              latitude: mapped.latitude,
              longitude: mapped.longitude,
              geometry: mapped.geometry,
              propertyType: mapped.propertyType,
              typology: mapped.typology,
              projectConfigurationId: mapped.projectConfigurationId,
              configuration: mapped.configuration,
              bedroomCount: mapped.bedroomCount,
              carpetArea: mapped.carpetArea,
              builtUpArea: mapped.builtUpArea,
              superBuiltUpArea: mapped.superBuiltUpArea,
              plotArea: mapped.plotArea,
              monthlyRent: mapped.monthlyRent!,
              maintenance: mapped.maintenance,
              securityDeposit: mapped.securityDeposit,
              furnishing: mapped.furnishing,
              facing: mapped.facing,
              floorCategory: mapped.floorCategory,
              possession: mapped.possession,
              availabilityDate: mapped.availabilityDate,
              leaseDuration: mapped.leaseDuration,
              noticePeriod: mapped.noticePeriod,
              description: mapped.description || 'Verified Great Homes rental listing.',
              customLocalityDisplay: mapped.customLocalityDisplay,
              customProjectDisplay: mapped.customProjectDisplay,
              ...structuralSpecsFields,
              ...commonPrivate,
            } as any);

            for (const m of mapped.media) {
              await rentalListingRepository.addMedia({
                rentalListingId: createdListingId,
                mediaType: 'IMAGE',
                category: m.category as any,
                url: m.url,
                altText: m.caption || `${mapped.propertyType} photo ${m.sortOrder + 1}`,
                caption: m.caption,
                sortOrder: m.sortOrder,
                isFeatured: m.isFeatured,
              });
            }

            for (const amenityId of mapped.amenityIds) {
              await rentalListingRepository.associateAmenity(createdListingId, amenityId);
            }

            if (mapped.furnishings.length > 0) {
              await furnishingRepository.replaceListingFurnishings(
                'RENTAL',
                createdListingId,
                mapped.furnishings
              );
            }
          } else {
            await resaleListingRepository.create({
              id: createdListingId,
              slug: finalSlug,
              projectId: mapped.projectId,
              locationId: mapped.locationId,
              latitude: mapped.latitude,
              longitude: mapped.longitude,
              geometry: mapped.geometry,
              propertyType: mapped.propertyType,
              typology: mapped.typology,
              projectConfigurationId: mapped.projectConfigurationId,
              configuration: mapped.configuration,
              bedroomCount: mapped.bedroomCount,
              carpetArea: mapped.carpetArea,
              builtUpArea: mapped.builtUpArea,
              superBuiltUpArea: mapped.superBuiltUpArea,
              plotArea: mapped.plotArea,
              askingPrice: mapped.askingPrice!,
              furnishing: mapped.furnishing,
              facing: mapped.facing,
              floorCategory: mapped.floorCategory,
              possession: mapped.possession,
              possessionDate: mapped.possessionDate,
              description: mapped.description || 'Verified Great Homes resale listing.',
              customLocalityDisplay: mapped.customLocalityDisplay,
              customProjectDisplay: mapped.customProjectDisplay,
              ...structuralSpecsFields,
              ...commonPrivate,
            } as any);

            for (const m of mapped.media) {
              await resaleListingRepository.addMedia({
                resaleListingId: createdListingId,
                mediaType: 'IMAGE',
                category: m.category as any,
                url: m.url,
                altText: m.caption || `${mapped.propertyType} photo ${m.sortOrder + 1}`,
                caption: m.caption,
                sortOrder: m.sortOrder,
                isFeatured: m.isFeatured,
              });
            }

            for (const amenityId of mapped.amenityIds) {
              await resaleListingRepository.associateAmenity(createdListingId, amenityId);
            }

            if (mapped.furnishings.length > 0) {
              await furnishingRepository.replaceListingFurnishings(
                'RESALE',
                createdListingId,
                mapped.furnishings
              );
            }
          }
        } catch (persistErr) {
          // Roll back any newly inserted in-memory listing so partial publishes never persist
          try {
            if (mapped.listingType === 'RENTAL') {
              await rentalListingRepository.delete(createdListingId);
            } else {
              await resaleListingRepository.delete(createdListingId);
            }
          } catch {
            // Best-effort compensating rollback in memory mode
          }
          throw persistErr;
        }

        memorySubmissions.set(submissionId, {
          ...sub,
          submissionStatus: 'PUBLISHED',
          resaleListingId: mapped.listingType === 'RESALE' ? createdListingId : sub.resaleListingId,
          rentalListingId: mapped.listingType === 'RENTAL' ? createdListingId : sub.rentalListingId,
          publishedAt: sub.publishedAt ?? now,
          publishedByStaffId: sub.publishedByStaffId ?? staffId,
          overrideReason: options?.overrideReason ?? sub.overrideReason ?? null,
          overrideByStaffId: options?.overrideReason ? staffId : sub.overrideByStaffId ?? null,
          overrideAt: options?.overrideReason ? now : sub.overrideAt ?? null,
          version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
          updatedAt: now,
        });

        const publishMetadata: Record<string, unknown> = {
          listingId: createdListingId,
          slug: finalSlug,
          bathroomCountProvenance: mapped.bathroomCountProvenance,
          furnishingItemsPersisted: mapped.furnishings.length,
          ...(mapped.warnings.length > 0 ? { warnings: mapped.warnings } : {}),
          ...(mapped.deferredAuditMetadata ? { deferredStructuralSpecs: mapped.deferredAuditMetadata } : {}),
          ...(mapped.customLocalityExceptionAudit
            ? { customLocalityException: mapped.customLocalityExceptionAudit }
            : {}),
        };

        const revs = memoryReviews.get(submissionId) || [];
        revs.push({
          id: reviewId,
          submissionId,
          staffUserId: staffId,
          eventType,
          previousStatus: currentStatus,
          newStatus: 'PUBLISHED',
          submitterFeedback: options?.overrideReason || null,
          internalNote: options?.overrideReason
            ? `SUPER_ADMIN override publication: ${options.overrideReason}`
            : null,
          metadata: publishMetadata,
          createdAt: now,
        });
        memoryReviews.set(submissionId, revs);

        return {
          success: true,
          submissionStatus: 'PUBLISHED' as const,
          listingId: createdListingId,
          slug: finalSlug,
          listingType: mapped.listingType,
          previousStatus: currentStatus,
          submitterCustomerId: sub.submitterCustomerId,
          publishMetadata,
          customLocalityExceptionAudit: mapped.customLocalityExceptionAudit,
          idempotent: false,
        };
      });
    };

    if (backend.mode === 'memory') {
      const memResult = await executeMemoryPublish();
      if ('__delegateReactivate' in memResult && memResult.__delegateReactivate) {
        return await this.reactivateListing(submissionId, staffId, actorRole, {
          skipDeactivatedCheckForOverride: true,
          overrideReason: options?.overrideReason ?? null,
          legacyCarpetAreaException: options?.legacyCarpetAreaException ?? null,
        });
      }
      if (memResult.idempotent) {
        return {
          success: true,
          submissionStatus: 'PUBLISHED',
          listingId: memResult.listingId,
          slug: memResult.slug,
          idempotent: true,
        };
      }

      resaleListingService.invalidatePublishedCache();
      rentalListingService.invalidatePublishedCache();
      safeRevalidateListingPaths([
        '/',
        '/buy',
        '/rent',
        '/locations',
        memResult.listingType === 'RENTAL' ? `/rent/${memResult.slug}` : `/buy/${memResult.slug}`,
      ]);

      await safeAuditRecord(
        staffId,
        actorRole,
        options?.overrideReason ? 'OVERRIDE' : 'PUBLISH',
        submissionId,
        memResult.slug || submissionId,
        { status: memResult.previousStatus },
        { status: 'PUBLISHED', listingId: memResult.listingId, slug: memResult.slug },
        {
          ...(options?.overrideReason ? { overrideReason: options.overrideReason } : {}),
          ...(memResult.publishMetadata || {}),
        }
      );

      if (memResult.customLocalityExceptionAudit) {
        await safeAuditRecord(
          staffId,
          actorRole,
          'OVERRIDE',
          submissionId,
          memResult.listingId,
          null,
          memResult.customLocalityExceptionAudit,
          { exceptionType: 'CUSTOM_LOCALITY_EXCEPTION' }
        );
      }

      await safeCreateNotification({
        customerId: memResult.submitterCustomerId!,
        type: 'SUBMISSION_PUBLISHED',
        title: 'Your Property Listing Is Live',
        message: 'Great Homes has published your verified property onto the public catalog.',
        resourceId: submissionId,
        dedupKey: `sub_published_${submissionId}_${memResult.listingId}`,
        metadata: {
          submissionId,
          listingId: memResult.listingId,
          slug: memResult.slug,
          status: 'PUBLISHED',
        },
      });

      return {
        success: true,
        submissionStatus: 'PUBLISHED',
        listingId: memResult.listingId,
        slug: memResult.slug,
        idempotent: false,
      };
    }

    // PostgreSQL transactional path with SELECT ... FOR UPDATE row lock
    const pgOutcome = await this.runWithPersistenceGuard(async () => {
      return await backend.db.transaction(async (tx) => {
        // Lock the submission row to serialize concurrent publish attempts
        await tx.execute(
          sql`SELECT id FROM property_submissions WHERE id = ${submissionId} FOR UPDATE`
        );

        const [subData] = await this.dbSelectSubmissions(
          tx,
          eq(propertySubmissions.id, submissionId)
        );
        if (!subData) {
          throw new PropertySubmissionDomainError('Property submission not found.', 404);
        }

        const currentStatus = subData.submissionStatus;
        const existingLinkedId =
          subData.listingType === 'RENTAL'
            ? subData.rentalListingId ?? null
            : subData.resaleListingId ?? null;

        // Idempotent publish: already published and linked -> return cleanly without overwriting listing
        if (currentStatus === 'PUBLISHED' && existingLinkedId) {
          let existingSlug = '';
          if (subData.listingType === 'RENTAL') {
            const [row] = await tx
              .select({ slug: rentalListings.slug })
              .from(rentalListings)
              .where(eq(rentalListings.id, existingLinkedId))
              .limit(1);
            existingSlug = row?.slug ?? '';
          } else {
            const [row] = await tx
              .select({ slug: resaleListings.slug })
              .from(resaleListings)
              .where(eq(resaleListings.id, existingLinkedId))
              .limit(1);
            existingSlug = row?.slug ?? '';
          }
          return {
            idempotent: true as const,
            listingId: existingLinkedId,
            slug: existingSlug,
          };
        }

        // Non-destructive reactivation if an override targets PUBLISHED for an already-linked listing
        if (options?.skipApprovedCheckForOverride && existingLinkedId) {
          return {
            __delegateReactivate: true as const,
          };
        }

        if (!options?.skipApprovedCheckForOverride && currentStatus !== 'APPROVED') {
          throw new PropertySubmissionDomainError(
            `Cannot publish submission in status '${currentStatus}'. Must be APPROVED first.`,
            409
          );
        }

        if (!options?.skipApprovedCheckForOverride && !subData.contactConfirmed) {
          throw new PropertySubmissionDomainError(
            'Cannot publish submission until direct contact with the owner/partner is confirmed (contactConfirmed).',
            400
          );
        }

        const txCaps = await this.getSchemaCapabilities(tx);

        const [mediaRows, reviewRows, allAmenities, allFurnishingRows, submitterRows] =
          await Promise.all([
            this.dbSelectMediaAssets(
              tx,
              and(eq(mediaAssets.entityType, 'SUBMISSION'), eq(mediaAssets.entityId, submissionId)),
              [asc(mediaAssets.sortOrder), asc(mediaAssets.createdAt)]
            ),
            this.dbSelectReviews(tx, [submissionId]),
            tx.select().from(amenities),
            txCaps.hasFurnishingsTables
              ? tx.select().from(furnishingItems)
              : Promise.resolve([]),
            tx
              .select({
                id: customers.id,
                fullName: customers.name,
                phone: customers.phone,
                email: customers.email,
              })
              .from(customers)
              .where(eq(customers.id, subData.submitterCustomerId))
              .limit(1),
          ]);

        const availableFurnishingItems: FurnishingItem[] = allFurnishingRows.map((row: any) => ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          category: row.category as FurnishingCategory,
          defaultUnit: row.defaultUnit as FurnishingUnit,
          allowedUnits: Array.isArray(row.allowedUnits)
            ? (row.allowedUnits as FurnishingUnit[])
            : [row.defaultUnit as FurnishingUnit],
          icon: row.icon,
          description: row.description ?? null,
          sortOrder: typeof row.sortOrder === 'number' ? row.sortOrder : 0,
          isActive: Boolean(row.isActive),
          createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
          updatedAt: row.updatedAt instanceof Date ? row.updatedAt : new Date(row.updatedAt),
        }));

        const mediaList = mediaRows.map(mapDbRowToSubmissionMediaRecord);
        if (mediaList.length < 3) {
          throw new PropertySubmissionDomainError('Minimum 3 photographs are required for publication.', 400);
        }
        if (mediaList.length > 15) {
          throw new PropertySubmissionDomainError('Maximum 15 photographs are permitted.', 400);
        }

        let mapped;
        try {
          mapped = await mapSubmissionToListingInput({
            submission: subData,
            mediaAssets: mediaList,
            reviews: reviewRows,
            availableAmenities: allAmenities.map((a) => ({
              id: a.id,
              name: a.name,
              slug: a.slug,
              category: a.category,
            })),
            availableFurnishingItems,
            findProjectById: async (projId) => {
              const [p] = await tx
                .select({
                  id: projects.id,
                  name: projects.name,
                  slug: projects.slug,
                  locationId: projects.locationId,
                })
                .from(projects)
                .where(eq(projects.id, projId))
                .limit(1);
              return p ?? null;
            },
            findProjectConfigurationsByProjectId: async (projId) => {
              const rows = await tx
                .select({ id: projectConfigurations.id })
                .from(projectConfigurations)
                .where(eq(projectConfigurations.projectId, projId));
              return rows;
            },
            findLocationById: async (locId) => {
              const [l] = await tx
                .select({
                  id: locations.id,
                  name: locations.name,
                  slug: locations.slug,
                  type: locations.type,
                })
                .from(locations)
                .where(eq(locations.id, locId))
                .limit(1);
              return l ?? null;
            },
            actor: { id: staffId, role: actorRole },
            customLocalityException: options?.customLocalityException ?? null,
          });
        } catch (err) {
          if (err instanceof SubmissionMappingError) {
            throw new PropertySubmissionDomainError(
              err.message,
              err.statusCode,
              (err.details?.fieldErrors as Record<string, string> | undefined) ?? undefined
            );
          }
          throw err;
        }

        if (mapped.furnishings.length > 0 && !txCaps.hasFurnishingsTables) {
          throw new PropertySubmissionDomainError(
            'Cannot publish item-level furnishings because furnishings inventory tables are not available in the connected database.',
            500
          );
        }

        const createdListingId = `list_${uuidv4()}`;

        // Fetch slugs for slug generator only (NEVER copied into listing.locationId!)
        const [projSlugRow] = mapped.projectId
          ? await tx
              .select({ slug: projects.slug })
              .from(projects)
              .where(eq(projects.id, mapped.projectId))
              .limit(1)
          : [];
        const slugLocLookupId = mapped.locationId || mapped.inheritedProjectLocationId;
        const [locSlugRow] = slugLocLookupId
          ? await tx
              .select({ name: locations.name, slug: locations.slug })
              .from(locations)
              .where(eq(locations.id, slugLocLookupId))
              .limit(1)
          : [];

        const finalSlug = await generateNewListingSlug({
          projectName: mapped.projectNameForSlug || mapped.customProjectDisplay,
          projectSlug: projSlugRow?.slug || null,
          locationName: locSlugRow?.name || mapped.locationNameForSlug || mapped.customLocalityDisplay,
          locationSlug: locSlugRow?.slug || null,
          bedroomCount: mapped.bedroomCount,
          propertyType: mapped.propertyType,
          typology: mapped.typology,
          plotArea: mapped.propertyType === 'PLOT' ? mapped.plotArea : null,
          listingType: mapped.listingType === 'RENTAL' ? 'rental' : 'resale',
          checkExists: async (candidateSlug) => {
            if (mapped.listingType === 'RENTAL') {
              const [found] = await tx
                .select({ id: rentalListings.id })
                .from(rentalListings)
                .where(sql`LOWER(BTRIM(${rentalListings.slug})) = LOWER(${candidateSlug})`)
                .limit(1);
              return Boolean(found);
            }
            const [found] = await tx
              .select({ id: resaleListings.id })
              .from(resaleListings)
              .where(sql`LOWER(BTRIM(${resaleListings.slug})) = LOWER(${candidateSlug})`)
              .limit(1);
            return Boolean(found);
          },
        });

        const submitter = submitterRows[0] ?? null;
        const effPayload = resolveEffectiveSubmissionPayload({
          payload: subData.payload,
          originalPayload: subData.originalPayload,
          curatedPayload: subData.curatedPayload,
          reviews: reviewRows,
        }).effectivePayload as Record<string, any>;
        const submitterName = submitter?.fullName || effPayload.submitterName || null;
        const submitterPhone = submitter?.phone || effPayload.submitterPhone || null;
        const submitterEmail = submitter?.email || effPayload.submitterEmail || null;

        if (mapped.listingType === 'RENTAL') {
          const rentalValues: Partial<RentalListingInsertRow> = {
            slug: finalSlug,
            projectId: mapped.projectId,
            locationId: mapped.locationId,
            latitude: mapped.latitude !== null ? String(mapped.latitude) : null,
            longitude: mapped.longitude !== null ? String(mapped.longitude) : null,
            geometry: mapped.geometry,
            propertyType: mapped.propertyType,
            configuration: mapped.configuration,
            bedroomCount: serializeBhkForDb(mapped.bedroomCount),
            carpetArea: mapped.carpetArea !== null ? mapped.carpetArea.toFixed(2) : null,
            builtUpArea: mapped.builtUpArea !== null ? mapped.builtUpArea.toFixed(2) : null,
            superBuiltUpArea:
              mapped.superBuiltUpArea !== null ? mapped.superBuiltUpArea.toFixed(2) : null,
            monthlyRent: mapped.monthlyRent!.toFixed(2),
            maintenance: mapped.maintenance !== null ? mapped.maintenance.toFixed(2) : null,
            securityDeposit:
              mapped.securityDeposit !== null ? mapped.securityDeposit.toFixed(2) : null,
            furnishing: mapped.furnishing,
            facing: mapped.facing,
            floorCategory: mapped.floorCategory,
            possession: mapped.possession,
            availabilityDate: mapped.availabilityDate,
            leaseDuration: mapped.leaseDuration,
            noticePeriod: mapped.noticePeriod,
            description: mapped.description || 'Verified Great Homes rental listing.',
            listingPartyType: mapped.listingPartyType,
            listingPartyDisplayName: mapped.listingPartyDisplayName,
            ownerName: mapped.listingPartyType === 'OWNER' ? submitterName : null,
            ownerPhone: mapped.listingPartyType === 'OWNER' ? submitterPhone : null,
            ownerEmail: mapped.listingPartyType === 'OWNER' ? submitterEmail : null,
            brokerName: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterName : null,
            brokerPhone: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterPhone : null,
            brokerEmail: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterEmail : null,
            privatePhone: submitterPhone,
            privateEmail: submitterEmail,
            source: `SUBMISSION:${submissionId}`,
            lifecycleStatus: 'PUBLISHED',
            verificationStatus: 'VERIFIED',
            verifiedAt: now,
            verifiedBy: staffId,
            updatedAt: now,
          };

          if (txCaps.hasExtendedListingColumns) {
            rentalValues.plotArea = mapped.plotArea !== null ? mapped.plotArea.toFixed(2) : null;
            rentalValues.customLocalityDisplay = mapped.customLocalityDisplay;
            rentalValues.customProjectDisplay = mapped.customProjectDisplay;
          }
          if (txCaps.hasListingClassificationColumns) {
            rentalValues.typology = mapped.typology;
            rentalValues.projectConfigurationId = mapped.projectConfigurationId;
          }
          if (txCaps.hasStructuralSpecListingColumns) {
            rentalValues.bathroomCount = mapped.bathroomCount;
            rentalValues.balconyCount = mapped.balconyCount;
            rentalValues.coveredParking = mapped.coveredParking;
            rentalValues.openParking = mapped.openParking;
            rentalValues.propertyAgeYears = mapped.propertyAgeYears;
            rentalValues.totalFloors = mapped.totalFloors;
            rentalValues.isCornerPlot = mapped.isCornerPlot;
            rentalValues.headline = mapped.headline;
          }

          await tx.insert(rentalListings).values({
            id: createdListingId,
            ...rentalValues,
            createdAt: now,
          } as RentalListingInsertRow);

          if (mapped.media.length > 0) {
            await tx.insert(rentalListingMedia).values(
              mapped.media.map((m) => ({
                id: `rlm_${uuidv4()}`,
                rentalListingId: createdListingId,
                mediaType: 'IMAGE',
                category: m.category,
                url: m.url,
                altText: m.caption || `${mapped.propertyType} photo ${m.sortOrder + 1}`,
                caption: m.caption,
                sortOrder: m.sortOrder,
                isFeatured: m.isFeatured,
                createdAt: now,
                updatedAt: now,
              }))
            );
          }

          if (mapped.amenityIds.length > 0) {
            await tx.insert(rentalListingAmenities).values(
              mapped.amenityIds.map((amenityId) => ({
                id: `rla_${uuidv4()}`,
                rentalListingId: createdListingId,
                amenityId,
              }))
            );
          }

          if (mapped.furnishings.length > 0 && txCaps.hasFurnishingsTables) {
            await tx.insert(rentalListingFurnishings).values(
              mapped.furnishings.map((f) => ({
                rentalListingId: createdListingId,
                furnishingItemId: f.furnishingItemId,
                quantity: f.quantity.toFixed(2),
                unit: f.unit,
                brand: f.brand,
                condition: f.condition,
                specification: f.specification,
                internalNotes: f.internalNotes,
                sortOrder: f.sortOrder,
                createdAt: now,
                updatedAt: now,
              }))
            );
          }
        } else {
          const resaleValues: Partial<ResaleListingInsertRow> = {
            slug: finalSlug,
            projectId: mapped.projectId,
            locationId: mapped.locationId,
            latitude: mapped.latitude !== null ? String(mapped.latitude) : null,
            longitude: mapped.longitude !== null ? String(mapped.longitude) : null,
            geometry: mapped.geometry,
            propertyType: mapped.propertyType,
            configuration: mapped.configuration,
            bedroomCount: serializeBhkForDb(mapped.bedroomCount),
            carpetArea: mapped.carpetArea !== null ? mapped.carpetArea.toFixed(2) : null,
            builtUpArea: mapped.builtUpArea !== null ? mapped.builtUpArea.toFixed(2) : null,
            superBuiltUpArea:
              mapped.superBuiltUpArea !== null ? mapped.superBuiltUpArea.toFixed(2) : null,
            askingPrice: mapped.askingPrice!.toFixed(2),
            furnishing: mapped.furnishing,
            facing: mapped.facing,
            floorCategory: mapped.floorCategory,
            possession: mapped.possession,
            possessionDate: mapped.possessionDate,
            description: mapped.description || 'Verified Great Homes resale listing.',
            listingPartyType: mapped.listingPartyType,
            listingPartyDisplayName: mapped.listingPartyDisplayName,
            ownerName: mapped.listingPartyType === 'OWNER' ? submitterName : null,
            ownerPhone: mapped.listingPartyType === 'OWNER' ? submitterPhone : null,
            ownerEmail: mapped.listingPartyType === 'OWNER' ? submitterEmail : null,
            brokerName: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterName : null,
            brokerPhone: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterPhone : null,
            brokerEmail: mapped.listingPartyType === 'LISTING_PARTNER' ? submitterEmail : null,
            privatePhone: submitterPhone,
            privateEmail: submitterEmail,
            source: `SUBMISSION:${submissionId}`,
            lifecycleStatus: 'PUBLISHED',
            verificationStatus: 'VERIFIED',
            verifiedAt: now,
            verifiedBy: staffId,
            updatedAt: now,
          };

          if (txCaps.hasExtendedListingColumns) {
            resaleValues.plotArea = mapped.plotArea !== null ? mapped.plotArea.toFixed(2) : null;
            resaleValues.customLocalityDisplay = mapped.customLocalityDisplay;
            resaleValues.customProjectDisplay = mapped.customProjectDisplay;
          }
          if (txCaps.hasListingClassificationColumns) {
            resaleValues.typology = mapped.typology;
            resaleValues.projectConfigurationId = mapped.projectConfigurationId;
          }
          if (txCaps.hasStructuralSpecListingColumns) {
            resaleValues.bathroomCount = mapped.bathroomCount;
            resaleValues.balconyCount = mapped.balconyCount;
            resaleValues.coveredParking = mapped.coveredParking;
            resaleValues.openParking = mapped.openParking;
            resaleValues.propertyAgeYears = mapped.propertyAgeYears;
            resaleValues.totalFloors = mapped.totalFloors;
            resaleValues.isCornerPlot = mapped.isCornerPlot;
            resaleValues.headline = mapped.headline;
          }

          await tx.insert(resaleListings).values({
            id: createdListingId,
            ...resaleValues,
            createdAt: now,
          } as ResaleListingInsertRow);

          if (mapped.media.length > 0) {
            await tx.insert(resaleListingMedia).values(
              mapped.media.map((m) => ({
                id: `rsm_${uuidv4()}`,
                resaleListingId: createdListingId,
                mediaType: 'IMAGE',
                category: m.category,
                url: m.url,
                altText: m.caption || `${mapped.propertyType} photo ${m.sortOrder + 1}`,
                caption: m.caption,
                sortOrder: m.sortOrder,
                isFeatured: m.isFeatured,
                createdAt: now,
                updatedAt: now,
              }))
            );
          }

          if (mapped.amenityIds.length > 0) {
            await tx.insert(resaleListingAmenities).values(
              mapped.amenityIds.map((amenityId) => ({
                id: `rsa_${uuidv4()}`,
                resaleListingId: createdListingId,
                amenityId,
              }))
            );
          }

          if (mapped.furnishings.length > 0 && txCaps.hasFurnishingsTables) {
            await tx.insert(resaleListingFurnishings).values(
              mapped.furnishings.map((f) => ({
                resaleListingId: createdListingId,
                furnishingItemId: f.furnishingItemId,
                quantity: f.quantity.toFixed(2),
                unit: f.unit,
                brand: f.brand,
                condition: f.condition,
                specification: f.specification,
                internalNotes: f.internalNotes,
                sortOrder: f.sortOrder,
                createdAt: now,
                updatedAt: now,
              }))
            );
          }
        }

        const updateSubValues: PropertySubmissionUpdateRow = {
          submissionStatus: 'PUBLISHED',
          publishedAt: subData.publishedAt ?? now,
          publishedByStaffId: subData.publishedByStaffId ?? staffId,
          version: (typeof subData.version === 'number' ? subData.version : 1) + 1,
          updatedAt: now,
        };
        if (mapped.listingType === 'RENTAL') {
          updateSubValues.rentalListingId = createdListingId;
        } else {
          updateSubValues.resaleListingId = createdListingId;
        }
        if (options?.overrideReason) {
          updateSubValues.overrideReason = options.overrideReason;
          updateSubValues.overrideByStaffId = staffId;
          updateSubValues.overrideAt = now;
        }

        await this.dbUpdateSubmission(tx, submissionId, updateSubValues);

        const publishMetadata: Record<string, unknown> = {
          listingId: createdListingId,
          slug: finalSlug,
          bathroomCountProvenance: mapped.bathroomCountProvenance,
          furnishingItemsPersisted: mapped.furnishings.length,
          ...(mapped.warnings.length > 0 ? { warnings: mapped.warnings } : {}),
          ...(mapped.deferredAuditMetadata ? { deferredStructuralSpecs: mapped.deferredAuditMetadata } : {}),
          ...(mapped.customLocalityExceptionAudit
            ? { customLocalityException: mapped.customLocalityExceptionAudit }
            : {}),
        };

        const publishReview: PropertySubmissionReviewInsertRow = {
          id: reviewId,
          submissionId,
          staffUserId: staffId,
          eventType,
          previousStatus: currentStatus,
          newStatus: 'PUBLISHED',
          submitterFeedback: options?.overrideReason || null,
          internalNote: options?.overrideReason
            ? `SUPER_ADMIN override publication: ${options.overrideReason}`
            : null,
          metadata: publishMetadata,
          createdAt: now,
        };
        await this.dbInsertReview(tx, publishReview);

        return {
          idempotent: false as const,
          listingId: createdListingId,
          slug: finalSlug,
          listingType: mapped.listingType,
          previousStatus: currentStatus,
          submitterCustomerId: subData.submitterCustomerId,
          publishMetadata,
          customLocalityExceptionAudit: mapped.customLocalityExceptionAudit,
        };
      });
    });

    if ('__delegateReactivate' in pgOutcome && pgOutcome.__delegateReactivate) {
      return await this.reactivateListing(submissionId, staffId, actorRole, {
        skipDeactivatedCheckForOverride: true,
        overrideReason: options?.overrideReason ?? null,
        legacyCarpetAreaException: options?.legacyCarpetAreaException ?? null,
      });
    }

    if (pgOutcome.idempotent) {
      return {
        success: true,
        submissionStatus: 'PUBLISHED',
        listingId: pgOutcome.listingId,
        slug: pgOutcome.slug,
        idempotent: true,
      };
    }

    // Post-commit cache invalidation, audit logging, and notification
    resaleListingService.invalidatePublishedCache();
    rentalListingService.invalidatePublishedCache();
    safeRevalidateListingPaths([
      '/',
      '/buy',
      '/rent',
      '/locations',
      pgOutcome.listingType === 'RENTAL' ? `/rent/${pgOutcome.slug}` : `/buy/${pgOutcome.slug}`,
    ]);

    await safeAuditRecord(
      staffId,
      actorRole,
      options?.overrideReason ? 'OVERRIDE' : 'PUBLISH',
      submissionId,
      pgOutcome.slug || submissionId,
      { status: pgOutcome.previousStatus },
      { status: 'PUBLISHED', listingId: pgOutcome.listingId, slug: pgOutcome.slug },
      {
        ...(options?.overrideReason ? { overrideReason: options.overrideReason } : {}),
        ...(pgOutcome.publishMetadata || {}),
      }
    );

    if (pgOutcome.customLocalityExceptionAudit) {
      await safeAuditRecord(
        staffId,
        actorRole,
        'OVERRIDE',
        submissionId,
        pgOutcome.listingId,
        null,
        pgOutcome.customLocalityExceptionAudit,
        { exceptionType: 'CUSTOM_LOCALITY_EXCEPTION' }
      );
    }

    await safeCreateNotification({
      customerId: pgOutcome.submitterCustomerId,
      type: 'SUBMISSION_PUBLISHED',
      title: 'Your Property Listing Is Live',
      message: 'Great Homes has published your verified property onto the public catalog.',
      resourceId: submissionId,
      dedupKey: `sub_published_${submissionId}_${pgOutcome.listingId}`,
      metadata: {
        submissionId,
        listingId: pgOutcome.listingId,
        slug: pgOutcome.slug,
        status: 'PUBLISHED',
      },
    });

    return {
      success: true,
      submissionStatus: 'PUBLISHED',
      listingId: pgOutcome.listingId,
      slug: pgOutcome.slug,
      idempotent: false,
    };
  }

  async deactivateListing(
    submissionId: string,
    staffId: string,
    actorRole: string,
    reason: string,
    internalNote?: string
  ) {
    assertRepoStaffCapability(actorRole, 'submission.deactivate');
    if (this.inFlightTransitions.has(submissionId)) {
      throw new PropertySubmissionDomainError(
        'Cannot deactivate listing: a concurrent status transition is already in progress.',
        409
      );
    }

    this.inFlightTransitions.add(submissionId);
    try {
      const detail = await this.getSubmissionDetailForStaff(submissionId);
      const currentStatus = detail.submission.submissionStatus;
      if (currentStatus !== 'PUBLISHED') {
        throw new PropertySubmissionDomainError('Only published submissions can be deactivated.', 409);
      }
      const reviewId = `rev_${uuidv4()}`;
      const now = new Date();
      const backend = this.resolvePersistenceBackend();

      if (backend.mode === 'memory') {
        await withMemorySubmissionLock(submissionId, async () => {
          const sub = memorySubmissions.get(submissionId);
          if (!sub) {
            throw new PropertySubmissionDomainError('Submission not found', 404);
          }
          if (sub.submissionStatus !== 'PUBLISHED') {
            throw new PropertySubmissionDomainError(
              `Cannot deactivate submission in status ${sub.submissionStatus}.`,
              409
            );
          }

          const prevSubSnapshot = { ...sub };
          const prevRevsSnapshot = [...(memoryReviews.get(submissionId) || [])];
          const prevResale = sub.resaleListingId
            ? await resaleListingRepository.findById(sub.resaleListingId)
            : null;
          const prevRental = sub.rentalListingId
            ? await rentalListingRepository.findById(sub.rentalListingId)
            : null;

          try {
            if (sub.resaleListingId) {
              await resaleListingRepository.update(sub.resaleListingId, { lifecycleStatus: 'PAUSED' } as any);
            }
            if (sub.rentalListingId) {
              await rentalListingRepository.update(sub.rentalListingId, { lifecycleStatus: 'PAUSED' } as any);
            }
            memorySubmissions.set(submissionId, {
              ...sub,
              submissionStatus: 'DEACTIVATED',
              deactivatedAt: now,
              deactivatedByStaffId: staffId,
              version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
              updatedAt: now,
            });
            const revs = [...prevRevsSnapshot];
            revs.push({
              id: reviewId,
              submissionId,
              staffUserId: staffId,
              eventType: 'DEACTIVATED',
              previousStatus: sub.submissionStatus,
              newStatus: 'DEACTIVATED',
              submitterFeedback: reason,
              internalNote: internalNote || null,
              createdAt: now,
            });
            memoryReviews.set(submissionId, revs);
          } catch (err) {
            // Roll back all mutations so submission and listing never drift apart
            memorySubmissions.set(submissionId, prevSubSnapshot);
            memoryReviews.set(submissionId, prevRevsSnapshot);
            if (sub.resaleListingId && prevResale) {
              await resaleListingRepository.update(sub.resaleListingId, {
                lifecycleStatus: prevResale.lifecycleStatus,
              } as any);
            }
            if (sub.rentalListingId && prevRental) {
              await rentalListingRepository.update(sub.rentalListingId, {
                lifecycleStatus: prevRental.lifecycleStatus,
              } as any);
            }
            throw err;
          }
        });
      } else {
        await this.runWithPersistenceGuard(async () => {
          await backend.db.transaction(async (tx) => {
            await tx.execute(
              sql`SELECT id FROM property_submissions WHERE id = ${submissionId} FOR UPDATE`
            );

            const [currentInTx] = await this.dbSelectSubmissions(
              tx,
              eq(propertySubmissions.id, submissionId)
            );
            if (!currentInTx) {
              throw new PropertySubmissionDomainError('Submission not found', 404);
            }
            if (currentInTx.submissionStatus !== 'PUBLISHED') {
              throw new PropertySubmissionDomainError(
                'Only published submissions can be deactivated.',
                409
              );
            }

            const deactivateUpdate: PropertySubmissionUpdateRow = {
              submissionStatus: 'DEACTIVATED',
              deactivatedAt: now,
              deactivatedByStaffId: staffId,
              version: (typeof currentInTx.version === 'number' ? currentInTx.version : 1) + 1,
              updatedAt: now,
            };
            const updatedRows = await this.dbUpdateSubmission(tx, submissionId, deactivateUpdate, {
              allowedStatuses: ['PUBLISHED'],
            });
            if (updatedRows.length !== 1) {
              throw new PropertySubmissionDomainError(
                'Cannot deactivate listing: submission status changed concurrently.',
                409
              );
            }

            if (currentInTx.resaleListingId) {
              const resalePause: Partial<typeof resaleListings.$inferSelect> = {
                lifecycleStatus: 'PAUSED',
                updatedAt: now,
              };
              await tx
                .update(resaleListings)
                .set(resalePause)
                .where(eq(resaleListings.id, currentInTx.resaleListingId));
            }
            if (currentInTx.rentalListingId) {
              const rentalPause: Partial<typeof rentalListings.$inferSelect> = {
                lifecycleStatus: 'PAUSED',
                updatedAt: now,
              };
              await tx
                .update(rentalListings)
                .set(rentalPause)
                .where(eq(rentalListings.id, currentInTx.rentalListingId));
            }

            const deactivateReview: PropertySubmissionReviewInsertRow = {
              id: reviewId,
              submissionId,
              staffUserId: staffId,
              eventType: 'DEACTIVATED',
              previousStatus: currentInTx.submissionStatus,
              newStatus: 'DEACTIVATED',
              submitterFeedback: reason,
              internalNote: internalNote || null,
              createdAt: now,
            };
            await this.dbInsertReview(tx, deactivateReview);
          });
        });
      }

      resaleListingService.invalidatePublishedCache();
      rentalListingService.invalidatePublishedCache();
      safeRevalidateListingPaths(['/', '/buy', '/rent', '/locations']);

      await safeAuditRecord(
        staffId,
        actorRole,
        'DEACTIVATE',
        submissionId,
        submissionId,
        { status: currentStatus },
        { status: 'DEACTIVATED', reason }
      );
      await safeCreateNotification({
        customerId: detail.submission.submitterCustomerId,
        type: 'LISTING_DEACTIVATED',
        title: 'Listing Deactivated',
        message: reason,
        resourceId: submissionId,
        dedupKey: `sub_deactivated_${submissionId}_${reviewId}`,
        metadata: { submissionId, status: 'DEACTIVATED' },
      });

      return { success: true, submissionStatus: 'DEACTIVATED' };
    } finally {
      this.inFlightTransitions.delete(submissionId);
    }
  }

  async reactivateListing(
    submissionId: string,
    staffId: string,
    actorRole: string,
    options?: {
      legacyCarpetAreaException?: SuperAdminExceptionInput | null;
      overrideReason?: string | null;
      skipDeactivatedCheckForOverride?: boolean;
    }
  ) {
    if (!options?.skipDeactivatedCheckForOverride) {
      assertRepoStaffCapability(actorRole, 'submission.reactivate');
    }

    const assertReactivationCarpetAreaGuard = (
      propertyType: string | null | undefined,
      carpetArea: number | string | null | undefined
    ): string | null => {
      if (propertyType === 'PLOT') return null;
      const numericCarpet =
        carpetArea === null || carpetArea === undefined ? null : Number(carpetArea);
      if (numericCarpet !== null && Number.isFinite(numericCarpet) && numericCarpet > 0) {
        return null;
      }
      const exc = options?.legacyCarpetAreaException;
      if (actorRole !== 'SUPER_ADMIN' || !exc || exc.authorized !== true) {
        throw new PropertySubmissionDomainError(
          'MISSING_CARPET_AREA_REQUIRES_REMEDIATION: Non-Plot residential listings require a valid Carpet Area (> 0) before reactivation. Only SUPER_ADMIN may reactivate with an audited exception.',
          400
        );
      }
      const trimmedReason = typeof exc.reason === 'string' ? exc.reason.trim() : '';
      if (trimmedReason.length < MIN_EXCEPTION_REASON_LENGTH) {
        throw new PropertySubmissionDomainError(
          `MISSING_CARPET_AREA_REQUIRES_REMEDIATION: Exception reason must be at least ${MIN_EXCEPTION_REASON_LENGTH} characters.`,
          400
        );
      }
      return trimmedReason;
    };

    const reviewId = `rev_${uuidv4()}`;
    const now = new Date();
    const backend = this.resolvePersistenceBackend();
    let currentStatus = '';
    let linkedListingId: string | null = null;
    let linkedSlug = '';
    let submitterCustomerId = '';
    let carpetExceptionReason: string | null = null;

    if (backend.mode === 'memory') {
      await withMemorySubmissionLock(submissionId, async () => {
        const sub = memorySubmissions.get(submissionId);
        if (!sub) {
          throw new PropertySubmissionDomainError('Submission not found', 404);
        }
        currentStatus = sub.submissionStatus;
        submitterCustomerId = sub.submitterCustomerId;
        if (!options?.skipDeactivatedCheckForOverride && currentStatus !== 'DEACTIVATED') {
          throw new PropertySubmissionDomainError('Only deactivated submissions can be reactivated.', 409);
        }
        linkedListingId = sub.resaleListingId || sub.rentalListingId || null;
        if (!linkedListingId) {
          throw new PropertySubmissionDomainError(
            'Cannot reactivate submission without a linked resale or rental listing.',
            409
          );
        }

        if (sub.resaleListingId) {
          const rl = await resaleListingRepository.findById(sub.resaleListingId);
          if (rl) {
            carpetExceptionReason = assertReactivationCarpetAreaGuard(rl.propertyType, rl.carpetArea);
            linkedSlug = rl.slug ?? '';
            await resaleListingRepository.update(sub.resaleListingId, {
              lifecycleStatus: 'PUBLISHED',
            } as any);
          }
        }
        if (sub.rentalListingId) {
          const rl = await rentalListingRepository.findById(sub.rentalListingId);
          if (rl) {
            carpetExceptionReason = assertReactivationCarpetAreaGuard(rl.propertyType, rl.carpetArea);
            linkedSlug = rl.slug ?? '';
            await rentalListingRepository.update(sub.rentalListingId, {
              lifecycleStatus: 'PUBLISHED',
            } as any);
          }
        }
        memorySubmissions.set(submissionId, {
          ...sub,
          submissionStatus: 'PUBLISHED',
          overrideReason: options?.overrideReason ?? sub.overrideReason ?? null,
          overrideByStaffId: options?.overrideReason ? staffId : sub.overrideByStaffId ?? null,
          overrideAt: options?.overrideReason ? now : sub.overrideAt ?? null,
          version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
          updatedAt: now,
        });
        const revs = memoryReviews.get(submissionId) || [];
        revs.push({
          id: reviewId,
          submissionId,
          staffUserId: staffId,
          eventType: options?.overrideReason ? 'OVERRIDE' : 'REACTIVATED',
          previousStatus: currentStatus,
          newStatus: 'PUBLISHED',
          submitterFeedback: options?.overrideReason || null,
          internalNote: options?.overrideReason
            ? `SUPER_ADMIN non-destructive override reactivation: ${options.overrideReason}`
            : null,
          metadata: carpetExceptionReason
            ? {
                legacyCarpetAreaException: {
                  actorId: staffId,
                  actorRole,
                  reason: carpetExceptionReason,
                },
              }
            : undefined,
          createdAt: now,
        });
        memoryReviews.set(submissionId, revs);
      });
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT id FROM property_submissions WHERE id = ${submissionId} FOR UPDATE`
          );

          const [lockedSub] = await this.dbSelectSubmissions(
            tx,
            eq(propertySubmissions.id, submissionId)
          );
          if (!lockedSub) {
            throw new PropertySubmissionDomainError('Submission not found', 404);
          }

          currentStatus = lockedSub.submissionStatus;
          submitterCustomerId = lockedSub.submitterCustomerId;
          if (!options?.skipDeactivatedCheckForOverride && currentStatus !== 'DEACTIVATED') {
            throw new PropertySubmissionDomainError('Only deactivated submissions can be reactivated.', 409);
          }

          linkedListingId = lockedSub.resaleListingId || lockedSub.rentalListingId || null;
          if (!linkedListingId) {
            throw new PropertySubmissionDomainError(
              'Cannot reactivate submission without a linked resale or rental listing.',
              409
            );
          }

          if (lockedSub.resaleListingId) {
            const [rl] = await tx
              .select({
                id: resaleListings.id,
                slug: resaleListings.slug,
                propertyType: resaleListings.propertyType,
                carpetArea: resaleListings.carpetArea,
              })
              .from(resaleListings)
              .where(eq(resaleListings.id, lockedSub.resaleListingId))
              .limit(1);
            if (rl) {
              carpetExceptionReason = assertReactivationCarpetAreaGuard(rl.propertyType, rl.carpetArea);
              linkedSlug = rl.slug ?? '';
              const resalePub: Partial<typeof resaleListings.$inferSelect> = {
                lifecycleStatus: 'PUBLISHED',
                updatedAt: now,
              };
              await tx
                .update(resaleListings)
                .set(resalePub)
                .where(eq(resaleListings.id, lockedSub.resaleListingId));
            }
          }
          if (lockedSub.rentalListingId) {
            const [rl] = await tx
              .select({
                id: rentalListings.id,
                slug: rentalListings.slug,
                propertyType: rentalListings.propertyType,
                carpetArea: rentalListings.carpetArea,
              })
              .from(rentalListings)
              .where(eq(rentalListings.id, lockedSub.rentalListingId))
              .limit(1);
            if (rl) {
              carpetExceptionReason = assertReactivationCarpetAreaGuard(rl.propertyType, rl.carpetArea);
              linkedSlug = rl.slug ?? '';
              const rentalPub: Partial<typeof rentalListings.$inferSelect> = {
                lifecycleStatus: 'PUBLISHED',
                updatedAt: now,
              };
              await tx
                .update(rentalListings)
                .set(rentalPub)
                .where(eq(rentalListings.id, lockedSub.rentalListingId));
            }
          }

          const currentVersion = typeof lockedSub.version === 'number' ? lockedSub.version : 1;
          const reactivateUpdate: PropertySubmissionUpdateRow = {
            submissionStatus: 'PUBLISHED',
            version: currentVersion + 1,
            updatedAt: now,
            ...(options?.overrideReason
              ? {
                  overrideReason: options.overrideReason,
                  overrideByStaffId: staffId,
                  overrideAt: now,
                }
              : {}),
          };
          const [updatedSub] = await this.dbUpdateSubmission(tx, submissionId, reactivateUpdate, {
            expectedVersion: currentVersion,
          });
          if (!updatedSub) {
            throw new PropertySubmissionDomainError('Submission state changed concurrently during reactivation.', 409);
          }

          const reactivateReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: options?.overrideReason ? 'OVERRIDE' : 'REACTIVATED',
            previousStatus: currentStatus,
            newStatus: 'PUBLISHED',
            submitterFeedback: options?.overrideReason || null,
            internalNote: options?.overrideReason
              ? `SUPER_ADMIN non-destructive override reactivation: ${options.overrideReason}`
              : null,
            metadata: carpetExceptionReason
              ? {
                  legacyCarpetAreaException: {
                    actorId: staffId,
                    actorRole,
                    reason: carpetExceptionReason,
                  },
                }
              : undefined,
            createdAt: now,
          };
          await this.dbInsertReview(tx, reactivateReview);
        });
      });
    }

    resaleListingService.invalidatePublishedCache();
    rentalListingService.invalidatePublishedCache();
    safeRevalidateListingPaths(['/', '/buy', '/rent', '/locations']);

    await safeAuditRecord(
      staffId,
      actorRole,
      options?.overrideReason ? 'OVERRIDE' : 'REACTIVATE',
      submissionId,
      linkedSlug || submissionId,
      { status: currentStatus },
      { status: 'PUBLISHED', listingId: linkedListingId, slug: linkedSlug },
      {
        ...(options?.overrideReason ? { overrideReason: options.overrideReason } : {}),
        ...(carpetExceptionReason
          ? {
              exceptionType: 'LEGACY_CARPET_AREA_REACTIVATION_EXCEPTION',
              exceptionReason: carpetExceptionReason,
            }
          : {}),
      }
    );
    await safeCreateNotification({
      customerId: submitterCustomerId,
      type: 'SUBMISSION_PUBLISHED',
      title: 'Listing Reactivated',
      message: 'Your verified Great Homes listing has been reactivated and is live again.',
      resourceId: submissionId,
      dedupKey: `sub_reactivated_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: 'PUBLISHED' },
    });

    return {
      success: true,
      submissionStatus: 'PUBLISHED',
      listingId: linkedListingId,
      slug: linkedSlug,
      reactivatedNonDestructively: true,
    };
  }

  async overrideSubmission(
    submissionId: string,
    staffId: string,
    actorRole: string,
    input: {
      targetStatus:
        | 'UNDER_REVIEW'
        | 'CHANGES_REQUESTED'
        | 'APPROVED'
        | 'REJECTED'
        | 'PUBLISHED'
        | 'DEACTIVATED';
      reason: string;
      submitterFeedback?: string;
      internalNote?: string;
      contactConfirmed?: boolean;
      checklist?: Record<string, boolean>;
      customLocalityException?: SuperAdminExceptionInput | null;
      legacyCarpetAreaException?: SuperAdminExceptionInput | null;
    }
  ) {
    if (actorRole !== 'SUPER_ADMIN') {
      throw new PropertySubmissionDomainError(
        'Only SUPER_ADMIN may execute a workflow override.',
        403
      );
    }
    const reasonTrimmed = (input.reason || '').trim();
    if (reasonTrimmed.length < 5) {
      throw new PropertySubmissionDomainError(
        'Override reason must be at least 5 characters.',
        400
      );
    }

    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const currentStatus = detail.submission.submissionStatus;

    if (input.targetStatus === 'PUBLISHED') {
      // Non-destructive reactivation if a linked listing already exists (NEVER overwrite Admin edits!)
      if (detail.submission.resaleListingId || detail.submission.rentalListingId) {
        return await this.reactivateListing(submissionId, staffId, actorRole, {
          skipDeactivatedCheckForOverride: true,
          overrideReason: reasonTrimmed,
          legacyCarpetAreaException: input.legacyCarpetAreaException ?? null,
        });
      }
      return await this.publishSubmission(submissionId, staffId, actorRole, {
        skipApprovedCheckForOverride: true,
        overrideReason: reasonTrimmed,
        customLocalityException: input.customLocalityException ?? null,
        legacyCarpetAreaException: input.legacyCarpetAreaException ?? null,
      });
    }

    if (input.targetStatus === 'DEACTIVATED') {
      if (!detail.submission.resaleListingId && !detail.submission.rentalListingId) {
        throw new PropertySubmissionDomainError(
          'Cannot override to DEACTIVATED when no live public listing has been published.',
          400
        );
      }
    }

    const mediaList = await this.listSubmissionMedia(
      submissionId,
      detail.submission.submitterCustomerId
    );
    if (input.targetStatus === 'APPROVED') {
      if (mediaList.length < 3 || mediaList.length > 15) {
        throw new PropertySubmissionDomainError(
          'Override to APPROVED cannot bypass the 3–15 photograph requirement.',
          400
        );
      }
    }

    const now = new Date();
    const reviewId = `rev_${uuidv4()}`;
    const mergedChecklist = {
      ...(detail.reviewChecklist || {}),
      ...(input.checklist || {}),
    };
    const nextContactConfirmed =
      typeof input.contactConfirmed === 'boolean'
        ? input.contactConfirmed
        : Boolean(detail.submission.contactConfirmed);

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const sub = memorySubmissions.get(submissionId)!;
      memorySubmissions.set(submissionId, {
        ...sub,
        submissionStatus: input.targetStatus,
        reviewChecklist: mergedChecklist,
        contactConfirmed: nextContactConfirmed,
        overrideReason: reasonTrimmed,
        overrideByStaffId: staffId,
        overrideAt: now,
        approvedAt: input.targetStatus === 'APPROVED' ? sub.approvedAt ?? now : sub.approvedAt,
        deactivatedAt:
          input.targetStatus === 'DEACTIVATED' ? now : sub.deactivatedAt,
        deactivatedByStaffId:
          input.targetStatus === 'DEACTIVATED' ? staffId : sub.deactivatedByStaffId,
        version: (typeof sub.version === 'number' ? sub.version : 1) + 1,
        updatedAt: now,
      });
      if (input.targetStatus === 'DEACTIVATED') {
        if (sub.resaleListingId) {
          await resaleListingRepository.update(sub.resaleListingId, { lifecycleStatus: 'PAUSED' } as any);
        }
        if (sub.rentalListingId) {
          await rentalListingRepository.update(sub.rentalListingId, { lifecycleStatus: 'PAUSED' } as any);
        }
      }
      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'OVERRIDE',
        previousStatus: currentStatus,
        newStatus: input.targetStatus,
        submitterFeedback: input.submitterFeedback || reasonTrimmed,
        internalNote: input.internalNote || `SUPER_ADMIN override: ${reasonTrimmed}`,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const updateData: PropertySubmissionUpdateRow = {
            submissionStatus: input.targetStatus,
            reviewChecklist: mergedChecklist,
            contactConfirmed: nextContactConfirmed,
            overrideReason: reasonTrimmed,
            overrideByStaffId: staffId,
            overrideAt: now,
            version: (typeof detail.submission.version === 'number' ? detail.submission.version : 1) + 1,
            updatedAt: now,
          };
          if (input.targetStatus === 'APPROVED') {
            updateData.approvedAt = detail.submission.approvedAt ?? now;
          }
          if (input.targetStatus === 'DEACTIVATED') {
            updateData.deactivatedAt = now;
            updateData.deactivatedByStaffId = staffId;
            if (detail.submission.resaleListingId) {
              const resalePause: Partial<typeof resaleListings.$inferSelect> = {
                lifecycleStatus: 'PAUSED',
                updatedAt: now,
              };
              await tx
                .update(resaleListings)
                .set(resalePause)
                .where(eq(resaleListings.id, detail.submission.resaleListingId));
            }
            if (detail.submission.rentalListingId) {
              const rentalPause: Partial<typeof rentalListings.$inferSelect> = {
                lifecycleStatus: 'PAUSED',
                updatedAt: now,
              };
              await tx
                .update(rentalListings)
                .set(rentalPause)
                .where(eq(rentalListings.id, detail.submission.rentalListingId));
            }
          }

          await this.dbUpdateSubmission(tx, submissionId, updateData);

          const overrideReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'OVERRIDE',
            previousStatus: currentStatus,
            newStatus: input.targetStatus,
            submitterFeedback: input.submitterFeedback || reasonTrimmed,
            internalNote: input.internalNote || `SUPER_ADMIN override: ${reasonTrimmed}`,
            createdAt: now,
          };
          await this.dbInsertReview(tx, overrideReview);
        });
      });
    }

    if (input.targetStatus === 'DEACTIVATED') {
      resaleListingService.invalidatePublishedCache();
      rentalListingService.invalidatePublishedCache();
      safeRevalidateListingPaths(['/', '/buy', '/rent', '/locations']);
    }

    await safeAuditRecord(
      staffId,
      actorRole,
      'OVERRIDE',
      submissionId,
      submissionId,
      { status: currentStatus },
      { status: input.targetStatus, overrideReason: reasonTrimmed }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type:
        input.targetStatus === 'DEACTIVATED'
          ? 'LISTING_DEACTIVATED'
          : 'SUBMISSION_STATUS_CHANGED',
      title: 'Submission Status Updated',
      message: input.submitterFeedback || reasonTrimmed,
      resourceId: submissionId,
      dedupKey: `sub_override_${submissionId}_${reviewId}`,
      metadata: { submissionId, status: input.targetStatus },
    });

    return {
      success: true,
      submissionStatus: input.targetStatus,
      overrideReason: reasonTrimmed,
    };
  }

  async resolveDuplicateFlag(
    submissionId: string,
    flagId: string,
    staffId: string,
    actorRole: string,
    input: {
      resolutionStatus: DuplicateResolutionStatus;
      resolutionNote?: string | null;
    }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.resolveDuplicate');
    const backend = this.resolvePersistenceBackend();
    const now = new Date();

    if (backend.mode === 'memory') {
      const list = memoryDuplicateFlags.get(submissionId) || [];
      const idx = list.findIndex((f) => f.id === flagId);
      if (idx === -1) {
        throw new PropertySubmissionDomainError('Duplicate flag not found.', 404);
      }
      const prev = list[idx];
      const updated: DuplicateFlagRecord = {
        ...prev,
        resolutionStatus: input.resolutionStatus,
        resolutionNote: input.resolutionNote ?? null,
        resolvedByStaffId: staffId,
        resolvedAt: now,
        updatedAt: now,
      };
      list[idx] = updated;
      memoryDuplicateFlags.set(submissionId, list);
      await safeAuditRecord(
        staffId,
        actorRole,
        'RESOLVE_DUPLICATE',
        submissionId,
        flagId,
        { resolutionStatus: prev.resolutionStatus },
        { resolutionStatus: input.resolutionStatus, resolutionNote: input.resolutionNote ?? null }
      );
      return { success: true, duplicateFlag: updated };
    }

    return await this.runWithPersistenceGuard(async () => {
      const caps = await this.getSchemaCapabilities(backend.db);
      if (!caps.hasDuplicateFlagsTable) {
        const list = await this.dbSelectDuplicateFlags(backend.db, submissionId);
        const idx = list.findIndex((f) => f.id === flagId);
        if (idx === -1) {
          throw new PropertySubmissionDomainError('Duplicate flag not found.', 404);
        }
        const prev = list[idx];
        const updated: DuplicateFlagRecord = {
          ...prev,
          resolutionStatus: input.resolutionStatus,
          resolutionNote: input.resolutionNote ?? null,
          resolvedByStaffId: staffId,
          resolvedAt: now,
          updatedAt: now,
        };
        const nextList = [...list];
        nextList[idx] = updated;
        await this.dbUpdateSubmission(backend.db, submissionId, {
          updatedAt: now,
          __ghSubMetaPatch: { duplicateFlags: nextList },
        });
        await safeAuditRecord(
          staffId,
          actorRole,
          'RESOLVE_DUPLICATE',
          submissionId,
          flagId,
          { resolutionStatus: prev.resolutionStatus },
          { resolutionStatus: input.resolutionStatus, resolutionNote: input.resolutionNote ?? null }
        );
        return { success: true, duplicateFlag: updated };
      }

      const [existing] = await backend.db
        .select()
        .from(propertySubmissionDuplicateFlags)
        .where(
          and(
            eq(propertySubmissionDuplicateFlags.id, flagId),
            eq(propertySubmissionDuplicateFlags.submissionId, submissionId)
          )
        );
      if (!existing) {
        throw new PropertySubmissionDomainError('Duplicate flag not found.', 404);
      }

      const dupUpdate: DuplicateFlagUpdateRow = {
        resolutionStatus: input.resolutionStatus,
        resolutionNote: input.resolutionNote ?? null,
        resolvedByStaffId: staffId,
        resolvedAt: now,
        updatedAt: now,
      };
      const [updated] = await backend.db
        .update(propertySubmissionDuplicateFlags)
        .set(dupUpdate)
        .where(eq(propertySubmissionDuplicateFlags.id, flagId))
        .returning();

      await safeAuditRecord(
        staffId,
        actorRole,
        'RESOLVE_DUPLICATE',
        submissionId,
        flagId,
        { resolutionStatus: existing.resolutionStatus },
        { resolutionStatus: input.resolutionStatus, resolutionNote: input.resolutionNote ?? null }
      );

      return { success: true, duplicateFlag: updated };
    });
  }

  async createChangeRequest(
    submissionId: string,
    customerId: string,
    input: {
      requestType: 'CORRECTION' | 'REMOVAL';
      reason: string;
      requestedChanges?: Record<string, unknown> | null;
    }
  ) {
    const existing = await this.getById(submissionId, customerId);
    if (!existing) {
      throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
    }

    if (input.requestType === 'REMOVAL' && existing.submissionStatus !== 'PUBLISHED') {
      throw new PropertySubmissionDomainError(
        'Removal requests can only be submitted for currently PUBLISHED listings.',
        409
      );
    }
    if (
      input.requestType === 'CORRECTION' &&
      existing.submissionStatus !== 'PUBLISHED' &&
      existing.submissionStatus !== 'DEACTIVATED'
    ) {
      throw new PropertySubmissionDomainError(
        'Post-publication correction requests are only applicable to PUBLISHED or DEACTIVATED listings.',
        409
      );
    }

    const reqId = `cr_${uuidv4()}`;
    const now = new Date();
    const record: SubmissionChangeRequestRecord = {
      id: reqId,
      submissionId,
      customerId,
      requestType: input.requestType,
      reason: input.reason.trim(),
      requestedChanges: input.requestedChanges ?? null,
      status: 'PENDING',
      staffResponse: null,
      resolvedByStaffId: null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      const list = memoryChangeRequests.get(submissionId) || [];
      list.unshift(record);
      memoryChangeRequests.set(submissionId, list);
    } else {
      await this.runWithPersistenceGuard(async () => {
        const caps = await this.getSchemaCapabilities(backend.db);
        if (!caps.hasChangeRequestsTable) {
          const existingReqs = await this.dbSelectChangeRequests(backend.db, submissionId);
          await this.dbUpdateSubmission(backend.db, submissionId, {
            updatedAt: now,
            __ghSubMetaPatch: { changeRequests: [record, ...existingReqs] },
          });
          return;
        }
        const crInsert: ChangeRequestInsertRow = {
          id: record.id,
          submissionId: record.submissionId,
          customerId: record.customerId,
          requestType: record.requestType,
          reason: record.reason,
          requestedChanges: record.requestedChanges,
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
        };
        await backend.db.insert(propertySubmissionChangeRequests).values(crInsert);
      });
    }

    await safeAuditRecord(
      null,
      'CUSTOMER',
      'CREATE',
      submissionId,
      reqId,
      null,
      { requestType: record.requestType, reason: record.reason }
    );

    return record;
  }

  async listCustomerChangeRequests(submissionId: string, customerId: string) {
    const existing = await this.getById(submissionId, customerId);
    if (!existing) {
      throw new PropertySubmissionDomainError('Submission not found or unauthorized', 404);
    }

    const backend = this.resolvePersistenceBackend();
    if (backend.mode === 'memory') {
      return [...(memoryChangeRequests.get(submissionId) || [])].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
      );
    }

    return await this.runWithPersistenceGuard(async () => {
      return await this.dbSelectChangeRequests(backend.db, submissionId, customerId);
    });
  }

  async resolveChangeRequest(
    submissionId: string,
    requestId: string,
    staffId: string,
    actorRole: string,
    input: {
      status: 'APPROVED' | 'APPLIED' | 'REJECTED';
      staffResponse: string;
      deactivateListing?: boolean;
      listingUpdates?: Record<string, unknown>;
    }
  ) {
    assertRepoStaffCapability(actorRole, 'submission.editCurated');
    const detail = await this.getSubmissionDetailForStaff(submissionId);
    const now = new Date();
    const reviewId = `rev_${uuidv4()}`;
    const backend = this.resolvePersistenceBackend();

    let updatedReq: any;
    let requestType: 'CORRECTION' | 'REMOVAL' = 'CORRECTION';

    if (backend.mode === 'memory') {
      const list = memoryChangeRequests.get(submissionId) || [];
      const idx = list.findIndex((cr) => cr.id === requestId);
      if (idx === -1) {
        throw new PropertySubmissionDomainError('Change request not found.', 404);
      }
      requestType = list[idx].requestType;
      updatedReq = {
        ...list[idx],
        status: input.status,
        staffResponse: input.staffResponse.trim(),
        resolvedByStaffId: staffId,
        resolvedAt: now,
        updatedAt: now,
      };
      list[idx] = updatedReq;
      memoryChangeRequests.set(submissionId, list);

      const revs = memoryReviews.get(submissionId) || [];
      revs.push({
        id: reviewId,
        submissionId,
        staffUserId: staffId,
        eventType: 'CHANGE_REQUEST_RESOLVED',
        previousStatus: detail.submission.submissionStatus,
        newStatus: detail.submission.submissionStatus,
        submitterFeedback: `${requestType} request ${input.status.toLowerCase()}: ${input.staffResponse.trim()}`,
        createdAt: now,
      });
      memoryReviews.set(submissionId, revs);
    } else {
      await this.runWithPersistenceGuard(async () => {
        await backend.db.transaction(async (tx) => {
          const caps = await this.getSchemaCapabilities(tx);
          if (!caps.hasChangeRequestsTable) {
            const list = await this.dbSelectChangeRequests(tx, submissionId);
            const idx = list.findIndex((cr) => cr.id === requestId);
            if (idx === -1) {
              throw new PropertySubmissionDomainError('Change request not found.', 404);
            }
            requestType = list[idx].requestType === 'REMOVAL' ? 'REMOVAL' : 'CORRECTION';
            updatedReq = {
              ...list[idx],
              status: input.status,
              staffResponse: input.staffResponse.trim(),
              resolvedByStaffId: staffId,
              resolvedAt: now,
              updatedAt: now,
            };
            const nextList = [...list];
            nextList[idx] = updatedReq;
            await this.dbUpdateSubmission(tx, submissionId, {
              updatedAt: now,
              __ghSubMetaPatch: { changeRequests: nextList },
            });
          } else {
            const [existingReq] = await tx
              .select()
              .from(propertySubmissionChangeRequests)
              .where(
                and(
                  eq(propertySubmissionChangeRequests.id, requestId),
                  eq(propertySubmissionChangeRequests.submissionId, submissionId)
                )
              );
            if (!existingReq) {
              throw new PropertySubmissionDomainError('Change request not found.', 404);
            }
            requestType = existingReq.requestType === 'REMOVAL' ? 'REMOVAL' : 'CORRECTION';

            const crUpdate: ChangeRequestUpdateRow = {
              status: input.status,
              staffResponse: input.staffResponse.trim(),
              resolvedByStaffId: staffId,
              resolvedAt: now,
              updatedAt: now,
            };
            const [saved] = await tx
              .update(propertySubmissionChangeRequests)
              .set(crUpdate)
              .where(eq(propertySubmissionChangeRequests.id, requestId))
              .returning();
            updatedReq = saved;
          }

          const crReview: PropertySubmissionReviewInsertRow = {
            id: reviewId,
            submissionId,
            staffUserId: staffId,
            eventType: 'CHANGE_REQUEST_RESOLVED',
            previousStatus: detail.submission.submissionStatus,
            newStatus: detail.submission.submissionStatus,
            submitterFeedback: `${requestType} request ${input.status.toLowerCase()}: ${input.staffResponse.trim()}`,
            createdAt: now,
          };
          await this.dbInsertReview(tx, crReview);
        });
      });
    }

    // Apply targeted Admin listing updates directly via canonical listing services (never bulk re-publish from submission)
    if (
      requestType === 'CORRECTION' &&
      input.status === 'APPLIED' &&
      input.listingUpdates &&
      Object.keys(input.listingUpdates).length > 0
    ) {
      if (detail.submission.resaleListingId) {
        await resaleListingService.updateListing(
          detail.submission.resaleListingId,
          input.listingUpdates as any,
          { actor: { id: staffId, role: actorRole } }
        );
      } else if (detail.submission.rentalListingId) {
        await rentalListingService.updateListing(
          detail.submission.rentalListingId,
          input.listingUpdates as any,
          { actor: { id: staffId, role: actorRole } }
        );
      }
    }

    const shouldDeactivate =
      (requestType === 'REMOVAL' &&
        (input.status === 'APPROVED' || input.status === 'APPLIED') &&
        input.deactivateListing !== false) ||
      Boolean(input.deactivateListing);

    if (shouldDeactivate && detail.submission.submissionStatus === 'PUBLISHED') {
      await this.deactivateListing(
        submissionId,
        staffId,
        actorRole,
        input.staffResponse.trim()
      );
    }

    const auditAction: AuditAction =
      requestType === 'REMOVAL' ? 'RESOLVE_REMOVAL' : 'RESOLVE_CORRECTION';

    await safeAuditRecord(
      staffId,
      actorRole,
      auditAction,
      submissionId,
      requestId,
      { status: 'PENDING' },
      {
        status: input.status,
        staffResponse: input.staffResponse.trim(),
        ...(input.listingUpdates ? { appliedListingFields: Object.keys(input.listingUpdates) } : {}),
      }
    );
    await safeCreateNotification({
      customerId: detail.submission.submitterCustomerId,
      type: 'CHANGE_REQUEST_UPDATED',
      title:
        requestType === 'REMOVAL'
          ? 'Listing Removal Request Updated'
          : 'Listing Correction Request Updated',
      message: input.staffResponse.trim(),
      resourceId: submissionId,
      dedupKey: `sub_cr_${requestId}_${input.status}`,
      metadata: { submissionId, requestId, requestType, status: input.status },
    });

    return { success: true, changeRequest: updatedReq };
  }
}

export const propertySubmissionRepository = new PropertySubmissionRepository();
