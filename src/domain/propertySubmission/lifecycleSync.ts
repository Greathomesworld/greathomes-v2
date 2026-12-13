import { v4 as uuidv4 } from 'uuid';
import { eq, and, or } from 'drizzle-orm';
import { getDb } from '../../db/client.ts';
import {
  propertySubmissions,
  propertySubmissionReviews,
  resaleListings,
  rentalListings,
} from '../../db/schema.ts';
import type { ResaleLifecycleStatus } from '../projects/entities/resaleEntities.ts';
import type { RentalLifecycleStatus } from '../projects/entities/rentalEntities.ts';
import { auditService } from '../audit/auditService.ts';

export type ListingCategory = 'RESALE' | 'RENTAL';
export type CanonicalListingLifecycleStatus = ResaleLifecycleStatus | RentalLifecycleStatus;

export type CanonicalSubmissionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'DEACTIVATED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'WITHDRAWAL_REQUESTED';

export interface StatusConsistencyCheck {
  consistent: boolean;
  submissionStatus: string;
  listingLifecycleStatus: string | null;
  expectedPublicVisible: boolean;
  actualPublicVisible: boolean;
  message: string | null;
}

export interface ListingToSubmissionSyncPlan {
  shouldUpdateSubmission: boolean;
  targetSubmissionStatus: CanonicalSubmissionStatus;
  reviewEventType: 'PUBLISHED' | 'REACTIVATED' | 'DEACTIVATED' | 'LISTING_STATUS_SYNCED';
  submitterFeedback: string;
  internalNote: string;
}

export interface LinkedSubmissionSyncResult {
  synced: boolean;
  submissionId: string | null;
  previousSubmissionStatus: string | null;
  newSubmissionStatus: string | null;
  reviewId: string | null;
}

/**
 * Canonical rule:
 * - Public catalog visibility is strictly gated on listing.lifecycleStatus === 'PUBLISHED'.
 * - A submission linked to a published listing must be 'PUBLISHED' when the listing is 'PUBLISHED',
 *   and 'DEACTIVATED' when the listing is taken offline (PAUSED, ARCHIVED, SOLD_RENTED, DRAFT).
 */
export function isListingPubliclyVisible(lifecycleStatus: string | null | undefined): boolean {
  return String(lifecycleStatus || '').toUpperCase() === 'PUBLISHED';
}

export function detectSubmissionListingStatusMismatch(
  submissionStatus: string,
  listingLifecycleStatus: string | null | undefined
): StatusConsistencyCheck {
  const normSub = String(submissionStatus || '').toUpperCase();
  const normListing = listingLifecycleStatus ? String(listingLifecycleStatus).toUpperCase() : null;

  const expectedPublicVisible = normSub === 'PUBLISHED';
  const actualPublicVisible = normListing === 'PUBLISHED';

  if (!normListing) {
    if (normSub === 'PUBLISHED') {
      return {
        consistent: false,
        submissionStatus: normSub,
        listingLifecycleStatus: null,
        expectedPublicVisible: true,
        actualPublicVisible: false,
        message:
          'Submission is marked PUBLISHED, but no linked resale or rental listing record was found.',
      };
    }
    return {
      consistent: true,
      submissionStatus: normSub,
      listingLifecycleStatus: null,
      expectedPublicVisible: false,
      actualPublicVisible: false,
      message: null,
    };
  }

  if (normSub === 'PUBLISHED' && normListing !== 'PUBLISHED') {
    return {
      consistent: false,
      submissionStatus: normSub,
      listingLifecycleStatus: normListing,
      expectedPublicVisible: true,
      actualPublicVisible: false,
      message: `Submission status is PUBLISHED, but the linked listing is ${normListing} and hidden from public search.`,
    };
  }

  if (normSub === 'DEACTIVATED' && normListing === 'PUBLISHED') {
    return {
      consistent: false,
      submissionStatus: normSub,
      listingLifecycleStatus: normListing,
      expectedPublicVisible: false,
      actualPublicVisible: true,
      message:
        'Submission status is DEACTIVATED, but the linked listing is still PUBLISHED on the public catalog.',
    };
  }

  if (['REJECTED', 'WITHDRAWN', 'DRAFT'].includes(normSub) && normListing === 'PUBLISHED') {
    return {
      consistent: false,
      submissionStatus: normSub,
      listingLifecycleStatus: normListing,
      expectedPublicVisible: false,
      actualPublicVisible: true,
      message: `Submission status is ${normSub}, which should not have a live PUBLISHED listing.`,
    };
  }

  return {
    consistent: true,
    submissionStatus: normSub,
    listingLifecycleStatus: normListing,
    expectedPublicVisible,
    actualPublicVisible,
    message: null,
  };
}

export function describeListingStatusForSubmitter(
  listingCategory: ListingCategory,
  listingStatus: string
): {
  statusLabel: string;
  feedback: string;
} {
  const norm = String(listingStatus || '').toUpperCase();
  const closedVerb = listingCategory === 'RENTAL' ? 'Rented Out' : 'Sold';
  switch (norm) {
    case 'PUBLISHED':
      return {
        statusLabel: 'Published & Live',
        feedback: 'Your listing is live on the Great Homes public catalog.',
      };
    case 'PAUSED':
      return {
        statusLabel: 'Deactivated (Paused)',
        feedback: 'Your listing has been paused by the Great Homes team and removed from public search.',
      };
    case 'SOLD_RENTED':
      return {
        statusLabel: `Closed (${closedVerb})`,
        feedback: `Your listing has been marked as ${closedVerb} and removed from public search.`,
      };
    case 'ARCHIVED':
      return {
        statusLabel: 'Deactivated (Archived)',
        feedback: 'Your listing has been archived by the Great Homes team and removed from public search.',
      };
    case 'DRAFT':
      return {
        statusLabel: 'Deactivated (Unpublished)',
        feedback: 'Your listing has been unpublished by the Great Homes team and removed from public search.',
      };
    default:
      return {
        statusLabel: 'Deactivated / Unpublished',
        feedback: `Your listing status was updated to ${norm} and is not publicly visible.`,
      };
  }
}

export function planSubmissionSyncFromListingLifecycle(params: {
  listingCategory: ListingCategory;
  currentSubmissionStatus: string;
  previousListingStatus: string;
  newListingStatus: CanonicalListingLifecycleStatus;
}): ListingToSubmissionSyncPlan | null {
  const currSub = String(params.currentSubmissionStatus || '').toUpperCase();
  const nextListing = String(params.newListingStatus || '').toUpperCase();

  // Only synchronize submissions that have already reached publication or post-publication states
  if (!['PUBLISHED', 'DEACTIVATED', 'APPROVED'].includes(currSub)) {
    return null;
  }

  const desc = describeListingStatusForSubmitter(params.listingCategory, nextListing);

  if (nextListing === 'PUBLISHED') {
    const isReactivation = currSub === 'DEACTIVATED';
    return {
      shouldUpdateSubmission: currSub !== 'PUBLISHED',
      targetSubmissionStatus: 'PUBLISHED',
      reviewEventType: isReactivation ? 'REACTIVATED' : 'PUBLISHED',
      submitterFeedback: isReactivation
        ? 'Your listing has been reactivated and is live on Great Homes again.'
        : desc.feedback,
      internalNote: `Synchronized from ${params.listingCategory} listing transition (${params.previousListingStatus} -> ${nextListing}).`,
    };
  }

  if (['PAUSED', 'SOLD_RENTED', 'ARCHIVED', 'DRAFT'].includes(nextListing)) {
    return {
      shouldUpdateSubmission: true,
      targetSubmissionStatus: 'DEACTIVATED',
      reviewEventType: currSub === 'PUBLISHED' ? 'DEACTIVATED' : 'LISTING_STATUS_SYNCED',
      submitterFeedback: desc.feedback,
      internalNote: `Synchronized from ${params.listingCategory} listing transition (${params.previousListingStatus} -> ${nextListing}).`,
    };
  }

  return null;
}

export interface MemorySubmissionSyncBridge {
  syncFromListingTransition(params: {
    listingCategory: ListingCategory;
    listingId: string;
    previousListingStatus: string;
    newListingStatus: CanonicalListingLifecycleStatus;
    actorStaffId?: string | null;
    actorRole?: string | null;
    beforeCommitHook?: () => Promise<void> | void;
  }): Promise<LinkedSubmissionSyncResult>;
}

let registeredMemorySyncBridge: MemorySubmissionSyncBridge | null = null;

export function registerMemorySubmissionSyncBridge(bridge: MemorySubmissionSyncBridge): void {
  registeredMemorySyncBridge = bridge;
}

export function getRegisteredMemorySubmissionSyncBridge(): MemorySubmissionSyncBridge | null {
  return registeredMemorySyncBridge;
}

export class ListingTransitionConflictError extends Error {
  public readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ListingTransitionConflictError';
  }
}

const inFlightListingTransitions = new Set<string>();

/**
 * Executes a listing lifecycle transition AND synchronizes any linked property_submissions record
 * atomically inside a single PostgreSQL transaction when Postgres is configured,
 * or with rollback protection in in-memory / injected-repository mode.
 */
export async function executeAtomicListingLifecycleTransition<TListing extends { id: string; lifecycleStatus: string }>(params: {
  listingCategory: ListingCategory;
  listingId: string;
  expectedCurrentStatus: string;
  newStatus: CanonicalListingLifecycleStatus;
  actor?: { id?: string | null; role?: string | null };
  usePostgresTransaction: boolean;
  dbOverride?: NonNullable<ReturnType<typeof getDb>> | null;
  memoryUpdateListing: () => Promise<TListing>;
  memoryRollbackListing: (previousStatus: string) => Promise<void>;
  reloadListingAfterPgTx: () => Promise<TListing | null>;
  beforeSyncCommitHook?: () => Promise<void> | void;
}): Promise<{ listing: TListing; syncResult: LinkedSubmissionSyncResult }> {
  const lockKey = `${params.listingCategory}:${params.listingId}`;
  if (inFlightListingTransitions.has(lockKey)) {
    throw new ListingTransitionConflictError(
      `A concurrent lifecycle transition is already in progress for ${params.listingCategory.toLowerCase()} listing ${params.listingId}.`
    );
  }

  inFlightListingTransitions.add(lockKey);
  const now = new Date();

  try {
    const db = params.dbOverride !== undefined ? params.dbOverride : params.usePostgresTransaction ? getDb() : null;

    if (db) {
      let syncResult: LinkedSubmissionSyncResult = {
        synced: false,
        submissionId: null,
        previousSubmissionStatus: null,
        newSubmissionStatus: null,
        reviewId: null,
      };

      await db.transaction(async (tx) => {
        // 1. Atomic conditional update on the listing row to reject stale/concurrent transitions
        if (params.listingCategory === 'RESALE') {
          const resalePatch: Partial<typeof resaleListings.$inferSelect> = {
            lifecycleStatus: params.newStatus,
            updatedAt: now,
          };
          const updatedListingRows = await tx
            .update(resaleListings)
            .set(resalePatch)
            .where(
              and(
                eq(resaleListings.id, params.listingId),
                eq(resaleListings.lifecycleStatus, params.expectedCurrentStatus)
              )
            )
            .returning({ id: resaleListings.id, lifecycleStatus: resaleListings.lifecycleStatus });

          if (updatedListingRows.length !== 1) {
            throw new ListingTransitionConflictError(
              `Stale or concurrent lifecycle transition rejected for resale listing ${params.listingId}. Expected status '${params.expectedCurrentStatus}'.`
            );
          }
        } else {
          const rentalPatch: Partial<typeof rentalListings.$inferSelect> = {
            lifecycleStatus: params.newStatus,
            updatedAt: now,
          };
          const updatedListingRows = await tx
            .update(rentalListings)
            .set(rentalPatch)
            .where(
              and(
                eq(rentalListings.id, params.listingId),
                eq(rentalListings.lifecycleStatus, params.expectedCurrentStatus)
              )
            )
            .returning({ id: rentalListings.id, lifecycleStatus: rentalListings.lifecycleStatus });

          if (updatedListingRows.length !== 1) {
            throw new ListingTransitionConflictError(
              `Stale or concurrent lifecycle transition rejected for rental listing ${params.listingId}. Expected status '${params.expectedCurrentStatus}'.`
            );
          }
        }

        // 2. Locate any linked property_submissions record inside the SAME transaction
        const linkedSubFilter =
          params.listingCategory === 'RESALE'
            ? eq(propertySubmissions.resaleListingId, params.listingId)
            : eq(propertySubmissions.rentalListingId, params.listingId);

        const linkedSubs = await tx
          .select({
            id: propertySubmissions.id,
            submissionStatus: propertySubmissions.submissionStatus,
            version: propertySubmissions.version,
          })
          .from(propertySubmissions)
          .where(linkedSubFilter)
          .limit(1);

        const linkedSub = linkedSubs[0];
        if (linkedSub) {
          const plan = planSubmissionSyncFromListingLifecycle({
            listingCategory: params.listingCategory,
            currentSubmissionStatus: linkedSub.submissionStatus,
            previousListingStatus: params.expectedCurrentStatus,
            newListingStatus: params.newStatus,
          });

          if (plan) {
            if (params.beforeSyncCommitHook) {
              await params.beforeSyncCommitHook();
            }

            const reviewId = `rev_${uuidv4()}`;
            const nextVersion = (typeof linkedSub.version === 'number' ? linkedSub.version : 1) + 1;
            const staffId = params.actor?.id ?? null;

            const subPatch: Partial<typeof propertySubmissions.$inferSelect> = {
              submissionStatus: plan.targetSubmissionStatus,
              version: nextVersion,
              updatedAt: now,
            };
            if (plan.targetSubmissionStatus === 'DEACTIVATED') {
              subPatch.deactivatedAt = now;
              if (staffId) subPatch.deactivatedByStaffId = staffId;
            } else if (plan.targetSubmissionStatus === 'PUBLISHED') {
              subPatch.publishedAt = now;
              if (staffId) subPatch.publishedByStaffId = staffId;
            }

            const updatedSubRows = await tx
              .update(propertySubmissions)
              .set(subPatch)
              .where(
                and(
                  eq(propertySubmissions.id, linkedSub.id),
                  eq(propertySubmissions.submissionStatus, linkedSub.submissionStatus)
                )
              )
              .returning({ id: propertySubmissions.id });

            if (updatedSubRows.length !== 1) {
              throw new ListingTransitionConflictError(
                `Stale or concurrent update on linked submission ${linkedSub.id} during listing lifecycle sync.`
              );
            }

            const reviewRow: typeof propertySubmissionReviews.$inferInsert &
              Partial<typeof propertySubmissionReviews.$inferSelect> = {
              id: reviewId,
              submissionId: linkedSub.id,
              staffUserId: staffId,
              eventType: plan.reviewEventType,
              previousStatus: linkedSub.submissionStatus,
              newStatus: plan.targetSubmissionStatus,
              submitterFeedback: plan.submitterFeedback,
              internalNote: plan.internalNote,
              metadata: {
                syncedFromListingLifecycle: params.newStatus,
                previousListingLifecycle: params.expectedCurrentStatus,
                listingCategory: params.listingCategory,
                listingId: params.listingId,
              },
              createdAt: now,
            };
            await tx.insert(propertySubmissionReviews).values(reviewRow);

            syncResult = {
              synced: true,
              submissionId: linkedSub.id,
              previousSubmissionStatus: linkedSub.submissionStatus,
              newSubmissionStatus: plan.targetSubmissionStatus,
              reviewId,
            };
          }
        }
      });

      if (syncResult.synced && syncResult.submissionId) {
        try {
          await auditService.record(
            null,
            { id: params.actor?.id ?? null, role: params.actor?.role ?? 'SYSTEM' },
            {
              action: 'STATUS_CHANGED',
              resourceType: 'PROPERTY_SUBMISSION',
              resourceId: syncResult.submissionId,
              resourceLabel: syncResult.submissionId,
              before: {
                submissionStatus: syncResult.previousSubmissionStatus,
                listingLifecycleStatus: params.expectedCurrentStatus,
              },
              after: {
                submissionStatus: syncResult.newSubmissionStatus,
                listingLifecycleStatus: params.newStatus,
              },
              metadata: {
                syncedFromListingId: params.listingId,
                listingCategory: params.listingCategory,
              },
              success: true,
            }
          );
        } catch {
          // Non-blocking audit logging
        }
      }

      const reloaded = await params.reloadListingAfterPgTx();
      if (!reloaded) {
        throw new Error(
          `${params.listingCategory} listing ${params.listingId} could not be reloaded after transition.`
        );
      }
      return { listing: reloaded, syncResult };
    }

    // In-Memory / custom repository path with explicit rollback on failure
    const updatedListing = await params.memoryUpdateListing();
    let syncResult: LinkedSubmissionSyncResult = {
      synced: false,
      submissionId: null,
      previousSubmissionStatus: null,
      newSubmissionStatus: null,
      reviewId: null,
    };

    try {
      const bridge = getRegisteredMemorySubmissionSyncBridge();
      if (bridge) {
        syncResult = await bridge.syncFromListingTransition({
          listingCategory: params.listingCategory,
          listingId: params.listingId,
          previousListingStatus: params.expectedCurrentStatus,
          newListingStatus: params.newStatus,
          actorStaffId: params.actor?.id ?? null,
          actorRole: params.actor?.role ?? null,
          beforeCommitHook: params.beforeSyncCommitHook,
        });
      }
    } catch (syncErr) {
      // Atomic rollback of listing status so listing and submission never drift out of sync
      await params.memoryRollbackListing(params.expectedCurrentStatus);
      throw syncErr;
    }

    if (syncResult.synced && syncResult.submissionId) {
      try {
        await auditService.record(
          null,
          { id: params.actor?.id ?? null, role: params.actor?.role ?? 'SYSTEM' },
          {
            action: 'STATUS_CHANGED',
            resourceType: 'PROPERTY_SUBMISSION',
            resourceId: syncResult.submissionId,
            resourceLabel: syncResult.submissionId,
            before: {
              submissionStatus: syncResult.previousSubmissionStatus,
              listingLifecycleStatus: params.expectedCurrentStatus,
            },
            after: {
              submissionStatus: syncResult.newSubmissionStatus,
              listingLifecycleStatus: params.newStatus,
            },
            metadata: {
              syncedFromListingId: params.listingId,
              listingCategory: params.listingCategory,
            },
            success: true,
          }
        );
      } catch {
        // Non-blocking audit logging
      }
    }

    return { listing: updatedListing, syncResult };
  } finally {
    inFlightListingTransitions.delete(lockKey);
  }
}

export function isStaleListingTransitionError(err: unknown): err is ListingTransitionConflictError {
  return err instanceof ListingTransitionConflictError || (err as { name?: string })?.name === 'ListingTransitionConflictError';
}

// Re-export drizzle `or` helper usage check not needed externally
void or;
