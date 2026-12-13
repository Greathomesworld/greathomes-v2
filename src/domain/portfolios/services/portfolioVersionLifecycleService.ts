import { auditService } from '../../audit/auditService';
import { ALLOWED_STAFF_ROLES, type StaffRole } from '../../auth/roles';
import { staffService } from '../../auth/services/staffService';
import type { PropertyType } from '../../projects/entities';
import {
  assertCleanFrozenSnapshot,
  type FrozenPropertySnapshotDto,
  type PortfolioVersionDetailDto,
  type PortfolioVersionSummaryDto,
  sanitizeVersionFailureReason,
  toFrozenPropertySnapshotDto,
  toPortfolioVersionItemSnapshotDto,
  toPortfolioVersionSummaryDto,
} from '../dto/portfolioDto';
import {
  PORTFOLIO_ITEM_TYPES,
  PORTFOLIO_RECOMMENDATION_TIERS,
  PORTFOLIO_TRANSACTION_INTENTS,
  type PortfolioClient,
  type PortfolioComparisonCategory,
  type PortfolioComparisonMatrixRow,
  PortfolioConflictError,
  type PortfolioHeaderSnapshot,
  type PortfolioItemType,
  PortfolioNotFoundError,
  type PortfolioPricingUnit,
  type PortfolioPropertyItem,
  type PortfolioRecommendationTier,
  PortfolioValidationError,
  type PortfolioVersion,
  type PropertyPortfolio,
} from '../entities/portfolioEntities';
import { GENERATOR_VERSION, TEMPLATE_VERSION } from '../pdf/portfolioPdfTypes';
import {
  type MarkVersionReadyRepoInput,
  portfolioRepository,
  type PortfolioRepository,
} from '../repositories/portfolioRepository';
import {
  ALLOWED_CLIENT_PROPERTY_TYPES,
  isPortfolioUuid,
  preparePortfolioVersionSchema,
} from '../validation/portfolioValidation';
import {
  assertPortfolioOwnershipAccess,
  type PortfolioActorContext,
} from './portfolioAccessControl';
import {
  portfolioInventoryService,
  type PortfolioInventoryService,
  type ResolvedPortfolioInventoryItem,
} from './portfolioInventoryService';
import { resolveStaffDisplayNameMap } from './portfolioStaffResolver';

export const DEFAULT_STALE_GENERATION_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

const ALLOWED_TRANSACTION_INTENT_SET = new Set<string>(PORTFOLIO_TRANSACTION_INTENTS);
const ALLOWED_PROPERTY_TYPE_SET = new Set<string>(ALLOWED_CLIENT_PROPERTY_TYPES);
const ALLOWED_STAFF_ROLE_SET = new Set<string>(ALLOWED_STAFF_ROLES);
const ALLOWED_ITEM_TYPE_SET = new Set<string>(PORTFOLIO_ITEM_TYPES);
const ALLOWED_RECOMMENDATION_TIER_SET = new Set<string>(PORTFOLIO_RECOMMENDATION_TIERS);

export interface ActiveGenerationVerifier {
  /**
   * Checks whether an underlying generation worker/job is still actively running
   * for the specified `GENERATING` portfolio version record.
   * Recovery MUST NOT mark a version as `FAILED` if this returns `true`.
   */
  isOperationActive(version: PortfolioVersion): Promise<boolean> | boolean;
}

export interface InitiateVersionGenerationOptions {
  shareExpiryDays?: number;
  brochureAccessExpiryDays?: number;
  includeFloorPlanPages?: boolean;
  templateVersion?: string;
  generatorVersion?: string;
  workerId?: string;
}

export interface CompleteVersionGenerationInput {
  pdfStorageProvider: string;
  pdfStorageKey: string;
  pdfFilename: string;
  pdfFileSizeBytes: number;
  pdfPageCount: number;
  pdfChecksumSha256: string;
  templateVersion?: string;
  generatorVersion?: string;
  completedAt?: Date;
}

export interface RecoverAbandonedVersionOptions {
  /**
   * Minimum elapsed inactivity duration (milliseconds) since the latest of
   * `generationStartedAt` / `updatedAt` before recovery is allowed once liveness
   * verification confirms the operation is no longer active.
   */
  staleThresholdMs?: number;
  reason?: string;
  now?: Date;
}

export interface ImmutableVersionSnapshotPayload {
  portfolioHeaderSnapshot: PortfolioHeaderSnapshot;
  comparisonMatrixSnapshot: PortfolioComparisonMatrixRow[] | null;
  items: Array<{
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
  }>;
}

function sanitizeOptionalDisplayText(raw: string | null | undefined, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trimEnd() : cleaned;
}

function normalizePreferredBedrooms(raw: number[] | null | undefined): number[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) {
    throw new PortfolioValidationError('Client preferredBedrooms must be an array of bedroom counts.');
  }
  if (raw.length === 0) return null;
  const unique = new Set<number>();
  for (const val of raw) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 1 || val > 20) {
      throw new PortfolioValidationError(`Invalid preferred bedroom count '${String(val)}' in client profile.`);
    }
    unique.add(val);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function normalizePreferredLocations(raw: string[] | null | undefined): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) {
    throw new PortfolioValidationError('Client preferredLocations must be an array of location names.');
  }
  if (raw.length === 0) return null;
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') {
      throw new PortfolioValidationError('Client preferredLocations entries must be strings.');
    }
    const trimmed = sanitizeOptionalDisplayText(entry, 160);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(trimmed);
    }
  }
  return normalized.length > 0 ? normalized : null;
}

function normalizePreferredPropertyTypes(raw: PropertyType[] | string[] | null | undefined): PropertyType[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) {
    throw new PortfolioValidationError('Client preferredPropertyTypes must be an array.');
  }
  if (raw.length === 0) return null;
  const seen = new Set<string>();
  const normalized: PropertyType[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string' || !ALLOWED_PROPERTY_TYPE_SET.has(entry)) {
      throw new PortfolioValidationError(
        `Invalid preferred property type '${String(entry)}' in client requirement snapshot.`
      );
    }
    if (!seen.has(entry)) {
      seen.add(entry);
      normalized.push(entry as PropertyType);
    }
  }
  return normalized.length > 0 ? normalized : null;
}

function resolveValidatedAdvisorRole(
  portfolio: PropertyPortfolio,
  ownerProfile: { role?: string | null } | null | undefined,
  actor: PortfolioActorContext
): string {
  const override = sanitizeOptionalDisplayText(portfolio.advisorRoleOverride, 160);
  if (override) {
    return override;
  }
  const candidateRole = ownerProfile?.role ?? actor.role;
  if (typeof candidateRole !== 'string' || !ALLOWED_STAFF_ROLE_SET.has(candidateRole)) {
    throw new PortfolioValidationError(
      `Invalid advisor staff role '${String(candidateRole)}' cannot be persisted in portfolio version snapshot.`
    );
  }
  return candidateRole as StaffRole;
}

/**
 * Builds a strictly allowlisted, validated `PortfolioHeaderSnapshot` containing
 * complete client requirements (without inventing missing values) and excluding
 * private client contact info, internal notes, and staff IDs.
 */
export function buildValidatedHeaderSnapshot(
  portfolio: PropertyPortfolio,
  client: PortfolioClient,
  ownerProfile: { name?: string | null; role?: string | null; email?: string | null } | null,
  actor: PortfolioActorContext,
  nowIso: string,
  options?: { includeFloorPlanPages?: boolean }
): PortfolioHeaderSnapshot {
  if (!ALLOWED_TRANSACTION_INTENT_SET.has(client.transactionIntent)) {
    throw new PortfolioValidationError(
      `Invalid client transactionIntent '${String(client.transactionIntent)}' cannot be stored in version snapshot.`
    );
  }

  const preferredBedrooms = normalizePreferredBedrooms(client.preferredBedrooms);
  const preferredLocations = normalizePreferredLocations(client.preferredLocations);
  const preferredPropertyTypes = normalizePreferredPropertyTypes(client.preferredPropertyTypes);
  const advisorRole = resolveValidatedAdvisorRole(portfolio, ownerProfile, actor);

  const headerSnapshot: PortfolioHeaderSnapshot = {
    portfolioId: portfolio.id,
    portfolioCode: portfolio.portfolioCode,
    title: portfolio.title,
    subtitle: portfolio.subtitle ?? null,
    advisorIntroNote: portfolio.advisorIntroNote ?? null,
    clientName: client.fullName,
    clientCity: client.city ?? null,
    clientTransactionIntent: client.transactionIntent,
    clientRequirementSummary: client.requirementSummary ?? null,
    clientBudgetMin: client.budgetMin ?? null,
    clientBudgetMax: client.budgetMax ?? null,
    clientPreferredBedrooms: preferredBedrooms,
    clientPreferredLocations: preferredLocations,
    clientPreferredPropertyTypes: preferredPropertyTypes,
    advisorName: portfolio.advisorNameOverride ?? ownerProfile?.name ?? actor.staff.name ?? null,
    advisorRole,
    // Confirmed product decision: missing advisor phone / WhatsApp remains null (omitted in PDF)
    advisorPhone: portfolio.advisorPhoneOverride ?? null,
    advisorWhatsapp: portfolio.advisorWhatsappOverride ?? portfolio.advisorPhoneOverride ?? null,
    advisorEmail: portfolio.advisorEmailOverride ?? ownerProfile?.email ?? actor.staff.email ?? null,
    showComparisonMatrix: portfolio.showComparisonMatrix,
    includeFloorPlanPages: Boolean(options?.includeFloorPlanPages),
    generatedAtIso: nowIso,
  };

  assertCleanFrozenSnapshot(headerSnapshot, 'portfolioHeaderSnapshot');
  return headerSnapshot;
}

function mapItemTypeToComparisonCategory(itemType: PortfolioItemType): PortfolioComparisonCategory {
  if (itemType === 'PROJECT') return 'PROJECT';
  if (itemType === 'RESALE_LISTING') return 'RESALE';
  return 'RENTAL';
}

function mapItemTypeToPricingUnit(itemType: PortfolioItemType): PortfolioPricingUnit {
  return itemType === 'RENTAL_LISTING' ? 'MONTHLY_RENT' : 'TOTAL_PRICE';
}

/**
 * Builds a category-aware comparison matrix row for Projects, Resale, or Rental items.
 * Keeps monthly rent, maintenance, and security deposit strictly separate from purchase prices,
 * preserves source vs POR indicative override pricing separately, and preserves area/price basis.
 */
export function buildCategoryAwareComparisonRow(
  item: PortfolioPropertyItem,
  resolved: ResolvedPortfolioInventoryItem,
  frozenSnapshot?: FrozenPropertySnapshotDto
): PortfolioComparisonMatrixRow {
  const snap = frozenSnapshot ?? toFrozenPropertySnapshotDto(resolved.snapshot);
  const isRental = item.itemType === 'RENTAL_LISTING';
  const isProject = item.itemType === 'PROJECT';

  const recommendationTier: PortfolioRecommendationTier | null =
    item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null);

  if (recommendationTier !== null && !ALLOWED_RECOMMENDATION_TIER_SET.has(recommendationTier)) {
    throw new PortfolioValidationError(`Invalid recommendationTier '${String(recommendationTier)}'.`);
  }

  const row: PortfolioComparisonMatrixRow = {
    sortOrder: item.sortOrder,
    itemId: item.id,
    itemType: item.itemType,
    comparisonCategory: mapItemTypeToComparisonCategory(item.itemType),
    pricingUnit: snap.pricingUnit ?? mapItemTypeToPricingUnit(item.itemType),
    title: snap.title,
    projectName: isProject ? snap.title : (snap.subtitle ?? null),
    locality: snap.localityName,
    city: snap.cityName,
    propertyType: snap.propertyType,
    configurationSummary: snap.configurationSummary,
    selectedConfigurationName: snap.selectedConfiguration?.name ?? null,
    bedroomCount: snap.bedroomCount,
    areaSummary: snap.areaSummary,
    areaBasis: snap.areaBasis ?? null,
    carpetArea: snap.carpetArea,
    builtUpArea: snap.builtUpArea,
    superBuiltUpArea: snap.superBuiltUpArea,
    plotArea: snap.plotArea,
    sourcePriceOnRequest: snap.sourcePriceOnRequest,
    sourcePriceAmount: snap.sourcePriceAmount,
    sourcePriceMaxAmount: snap.sourcePriceMaxAmount,
    sourcePriceLabel: snap.sourcePriceLabel,
    sourcePriceBasis: snap.sourcePriceBasis ?? null,
    displayedPriceLabel: resolved.displayedPriceLabel,
    displayedPriceAmount: resolved.displayedPriceAmount,
    isPriceOverride: resolved.isPriceOverride,
    priceOverrideAmount: resolved.isPriceOverride ? (snap.priceOverrideAmount ?? resolved.displayedPriceAmount) : null,
    priceOverrideLabel: resolved.isPriceOverride ? (snap.priceOverrideLabel ?? resolved.displayedPriceLabel) : null,
    priceOverrideNote: resolved.isPriceOverride ? (snap.priceOverrideNote ?? item.priceOverrideNote ?? null) : null,
    monthlyRentAmount: isRental ? (snap.monthlyRentAmount ?? snap.sourcePriceAmount ?? null) : null,
    maintenanceAmount: isRental ? (snap.maintenanceAmount ?? null) : null,
    securityDepositAmount: isRental ? (snap.securityDepositAmount ?? null) : null,
    furnishing: snap.furnishing ?? null,
    furnishingDetails:
      Array.isArray(snap.furnishingDetails) && snap.furnishingDetails.length > 0
        ? [...snap.furnishingDetails]
        : null,
    possessionSummary: snap.possessionSummary,
    reraVerified: snap.reraVerified,
    advisorRecommended: item.advisorRecommended,
    recommendationTier,
  };

  assertCleanFrozenSnapshot(row, `comparisonMatrixSnapshot.${item.id}`);
  return row;
}

/**
 * Resolves all portfolio items against current public inventory, applies strict
 * allowlist filtering (`toFrozenPropertySnapshotDto`), validates enums and roles,
 * and produces a clean, immutable version snapshot payload.
 */
export async function buildImmutableVersionSnapshotPayload(
  portfolio: PropertyPortfolio,
  client: PortfolioClient,
  items: PortfolioPropertyItem[],
  actor: PortfolioActorContext,
  inventoryService: PortfolioInventoryService = portfolioInventoryService,
  options?: { includeFloorPlanPages?: boolean }
): Promise<ImmutableVersionSnapshotPayload> {
  if (items.length === 0) {
    throw new PortfolioValidationError('Add at least one eligible property before generating a portfolio version.');
  }

  const ownerProfile = await staffService.getStaffById(portfolio.assignedStaffId || portfolio.ownerStaffId);
  const nowIso = new Date().toISOString();

  const headerSnapshot = buildValidatedHeaderSnapshot(portfolio, client, ownerProfile, actor, nowIso, {
    includeFloorPlanPages: Boolean(options?.includeFloorPlanPages),
  });

  const resolvedItems = await Promise.all(
    items.map(async (item) => {
      if (!ALLOWED_ITEM_TYPE_SET.has(item.itemType)) {
        throw new PortfolioValidationError(`Invalid portfolio itemType '${String(item.itemType)}'.`);
      }
      if (item.recommendationTier !== null && !ALLOWED_RECOMMENDATION_TIER_SET.has(item.recommendationTier)) {
        throw new PortfolioValidationError(`Invalid recommendationTier '${String(item.recommendationTier)}'.`);
      }

      const resolved = await inventoryService.resolveAndValidateItem({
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
      });

      const frozenSnapshot = toFrozenPropertySnapshotDto(resolved.snapshot);
      assertCleanFrozenSnapshot(frozenSnapshot, `versionSnapshot.${item.id}`);

      return { item, resolved, frozenSnapshot };
    })
  );

  const comparisonRows: PortfolioComparisonMatrixRow[] = resolvedItems.map(({ item, resolved, frozenSnapshot }) =>
    buildCategoryAwareComparisonRow(item, resolved, frozenSnapshot)
  );

  return {
    portfolioHeaderSnapshot: headerSnapshot,
    comparisonMatrixSnapshot: portfolio.showComparisonMatrix ? comparisonRows : null,
    items: resolvedItems.map(({ item, resolved, frozenSnapshot }) => ({
      portfolioItemId: item.id,
      itemType: resolved.itemType,
      projectId: resolved.projectId,
      resaleListingId: resolved.resaleListingId,
      rentalListingId: resolved.rentalListingId,
      projectConfigurationId: resolved.projectConfigurationId,
      sortOrder: item.sortOrder,
      advisorRecommended: item.advisorRecommended,
      recommendationTier: item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null),
      advisorNotes: item.advisorNotes,
      includeBrochureLink: resolved.includeBrochureLink,
      displayedPriceLabel: resolved.displayedPriceLabel,
      displayedPriceAmount: resolved.displayedPriceAmount,
      isPriceOverride: resolved.isPriceOverride,
      priceOverrideNote: resolved.isPriceOverride ? item.priceOverrideNote : null,
      canonicalPublicUrl: resolved.canonicalPublicUrl,
      snapshotData: frozenSnapshot as unknown as Record<string, unknown>,
    })),
  };
}

interface ActiveGenerationRecord {
  versionId: string;
  portfolioId: string;
  startedAt: Date;
  lastHeartbeatAt: Date;
  workerId: string;
}

/**
 * Orchestrates the controlled database lifecycle of `portfolio_versions`:
 * - Initiates immutable snapshots strictly in `GENERATING` status.
 * - Enforces single active `GENERATING` version per portfolio via DB constraints + locks.
 * - Transitions `GENERATING -> READY` ONLY after PDF artifact prerequisites are validated,
 *   atomically superseding prior `READY` versions while preserving full historical snapshots.
 * - Transitions `GENERATING -> FAILED` safely with sanitized failure reasons while keeping
 *   the latest `READY` version intact.
 * - Recovers abandoned `GENERATING` rows ONLY after verifying the underlying operation
 *   is no longer active and the row has exceeded its inactivity threshold.
 */
export class PortfolioVersionLifecycleService {
  private readonly activeGenerations = new Map<string, ActiveGenerationRecord>();

  constructor(
    private readonly repo: PortfolioRepository = portfolioRepository,
    private readonly inventoryService: PortfolioInventoryService = portfolioInventoryService,
    private readonly activeGenerationVerifier?: ActiveGenerationVerifier
  ) {}

  registerActiveOperation(portfolioId: string, versionId: string, workerId = 'local-process'): void {
    const now = new Date();
    this.activeGenerations.set(versionId, {
      versionId,
      portfolioId,
      startedAt: now,
      lastHeartbeatAt: now,
      workerId,
    });
  }

  unregisterActiveOperation(versionId: string): void {
    this.activeGenerations.delete(versionId);
  }

  isOperationTrackedLocally(versionId: string): boolean {
    return this.activeGenerations.has(versionId);
  }

  /**
   * Starts a new portfolio version generation in `GENERATING` state.
   * Freezes the immutable header, category-aware comparison matrix, and item snapshots.
   * NEVER creates a `READY` version directly and NEVER supersedes an existing `READY` version.
   */
  async initiateVersionGeneration(
    portfolioId: string,
    rawOptions: InitiateVersionGenerationOptions | undefined,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioVersionDetailDto> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const parsedExpiry = preparePortfolioVersionSchema.safeParse({
      shareExpiryDays: rawOptions?.shareExpiryDays,
      brochureAccessExpiryDays: rawOptions?.brochureAccessExpiryDays,
    });
    if (!parsedExpiry.success) {
      throw new PortfolioValidationError(
        parsedExpiry.error.issues[0]?.message || 'Invalid version generation expiry options.'
      );
    }

    const templateVersion = sanitizeOptionalDisplayText(rawOptions?.templateVersion, 80) ?? TEMPLATE_VERSION;
    const generatorVersion = sanitizeOptionalDisplayText(rawOptions?.generatorVersion, 80) ?? GENERATOR_VERSION;

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot generate a version for an ARCHIVED portfolio.');
    }

    const [client, items] = await Promise.all([
      this.repo.findClientById(portfolio.clientId),
      this.repo.listItemsByPortfolioId(portfolioId),
    ]);

    if (!client) {
      throw new PortfolioNotFoundError(`Portfolio client '${portfolio.clientId}' not found.`);
    }
    if (items.length === 0) {
      throw new PortfolioValidationError('Add at least one eligible property before generating a portfolio version.');
    }

    const includeFloorPlanPages = Boolean(rawOptions?.includeFloorPlanPages);

    const snapshotPayload = await buildImmutableVersionSnapshotPayload(
      portfolio,
      client,
      items,
      actor,
      this.inventoryService,
      { includeFloorPlanPages }
    );

    const created = await this.repo.initiateVersionGeneration({
      portfolioId: portfolio.id,
      portfolioHeaderSnapshot: snapshotPayload.portfolioHeaderSnapshot,
      comparisonMatrixSnapshot: snapshotPayload.comparisonMatrixSnapshot,
      templateVersion,
      generatorVersion,
      shareExpiryDays: parsedExpiry.data.shareExpiryDays ?? portfolio.defaultShareExpiryDays,
      brochureAccessExpiryDays: parsedExpiry.data.brochureAccessExpiryDays ?? portfolio.defaultBrochureExpiryDays,
      generatedByStaffId: actor.staff.id,
      items: snapshotPayload.items,
    });

    this.registerActiveOperation(portfolio.id, created.version.id, rawOptions?.workerId);

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_VERSION_GENERATION_STARTED',
        resourceType: 'PORTFOLIO_VERSION',
        resourceId: created.version.id,
        resourceLabel: `${portfolio.portfolioCode} v${created.version.versionNumber}`,
        after: {
          portfolioId: portfolio.id,
          versionNumber: created.version.versionNumber,
          versionStatus: created.version.versionStatus,
          itemCount: created.items.length,
          includeFloorPlanPages,
          templateVersion,
          generatorVersion,
        },
        success: true,
      }
    );

    const staffNames = await resolveStaffDisplayNameMap([created.version.generatedByStaffId]);

    return {
      ...toPortfolioVersionSummaryDto(created.version, {
        generatedByStaffName: created.version.generatedByStaffId
          ? staffNames.get(created.version.generatedByStaffId) ?? null
          : null,
      }),
      portfolioHeaderSnapshot: created.version.portfolioHeaderSnapshot,
      comparisonMatrixSnapshot: created.version.comparisonMatrixSnapshot,
      items: created.items.map(toPortfolioVersionItemSnapshotDto),
    };
  }

  /**
   * Transitions a `GENERATING` version to `READY` once the rendered PDF has been
   * uploaded and verified. Atomically supersedes any prior `READY` version.
   */
  async completeVersionGeneration(
    portfolioId: string,
    versionId: string,
    artifactInput: CompleteVersionGenerationInput,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioVersionSummaryDto> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const repoInput: MarkVersionReadyRepoInput = {
      portfolioId,
      versionId,
      pdfStorageProvider: artifactInput.pdfStorageProvider,
      pdfStorageKey: artifactInput.pdfStorageKey,
      pdfFilename: artifactInput.pdfFilename,
      pdfFileSizeBytes: artifactInput.pdfFileSizeBytes,
      pdfPageCount: artifactInput.pdfPageCount,
      pdfChecksumSha256: artifactInput.pdfChecksumSha256,
      templateVersion: artifactInput.templateVersion,
      generatorVersion: artifactInput.generatorVersion,
      completedAt: artifactInput.completedAt,
    };

    try {
      const updated = await this.repo.markVersionReady(repoInput);
      this.unregisterActiveOperation(versionId);

      await auditService.record(
        req ?? null,
        { id: actor.staff.id, role: actor.role },
        {
          action: 'PORTFOLIO_VERSION_READY',
          resourceType: 'PORTFOLIO_VERSION',
          resourceId: updated.id,
          resourceLabel: `${portfolio.portfolioCode} v${updated.versionNumber}`,
          after: {
            portfolioId: portfolio.id,
            versionNumber: updated.versionNumber,
            versionStatus: updated.versionStatus,
            pdfFileSizeBytes: updated.pdfFileSizeBytes,
            pdfPageCount: updated.pdfPageCount,
            templateVersion: updated.templateVersion,
            generatorVersion: updated.generatorVersion,
          },
          success: true,
        }
      );

      const staffNames = await resolveStaffDisplayNameMap([updated.generatedByStaffId]);
      return toPortfolioVersionSummaryDto(updated, {
        generatedByStaffName: updated.generatedByStaffId
          ? staffNames.get(updated.generatedByStaffId) ?? null
          : null,
      });
    } catch (error) {
      throw error;
    }
  }

  /**
   * Transitions a `GENERATING` version to `FAILED` with a sanitized, safe failure reason.
   * Never modifies or supersedes any previously `READY` version.
   */
  async failVersionGeneration(
    portfolioId: string,
    versionId: string,
    rawFailureReason: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioVersionSummaryDto> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const safeReason = sanitizeVersionFailureReason(rawFailureReason);
    const updated = await this.repo.markVersionFailed({
      portfolioId,
      versionId,
      failureReason: safeReason,
    });
    this.unregisterActiveOperation(versionId);

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_VERSION_FAILED',
        resourceType: 'PORTFOLIO_VERSION',
        resourceId: updated.id,
        resourceLabel: `${portfolio.portfolioCode} v${updated.versionNumber}`,
        after: {
          portfolioId: portfolio.id,
          versionNumber: updated.versionNumber,
          versionStatus: updated.versionStatus,
          failureReason: updated.failureReason,
        },
        success: true,
      }
    );

    const staffNames = await resolveStaffDisplayNameMap([updated.generatedByStaffId]);
    return toPortfolioVersionSummaryDto(updated, {
      generatedByStaffName: updated.generatedByStaffId
        ? staffNames.get(updated.generatedByStaffId) ?? null
        : null,
    });
  }

  /**
   * Records a liveness heartbeat for a currently executing generation operation so
   * stale-recovery checks know the operation is still making progress.
   */
  async recordGenerationHeartbeat(
    portfolioId: string,
    versionId: string
  ): Promise<PortfolioVersionSummaryDto | null> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }
    const existingRecord = this.activeGenerations.get(versionId);
    if (existingRecord) {
      existingRecord.lastHeartbeatAt = new Date();
    }
    const updated = await this.repo.touchVersionGenerationHeartbeat(portfolioId, versionId);
    return updated ? toPortfolioVersionSummaryDto(updated) : null;
  }

  /**
   * Safely recovers a genuinely abandoned `GENERATING` version record.
   *
   * Safety invariants:
   * 1. NEVER auto-fails purely based on elapsed time.
   * 2. Verifies whether the underlying generation operation is still active (both via
   *    in-process active operation tracking AND optional external `ActiveGenerationVerifier`).
   *    If active, refuses recovery with `VERSION_GENERATION_STILL_ACTIVE` (409).
   * 3. Requires inactivity beyond `staleThresholdMs` (default 5 min) measured from the
   *    latest of `generationStartedAt` / `updatedAt`. Otherwise refuses with `VERSION_GENERATION_NOT_STALE` (409).
   * 4. Uses an optimistic `expectedUpdatedAt` guard in the database transaction so if a
   *    worker heartbeats concurrently, recovery aborts cleanly (`VERSION_GENERATION_ACTIVITY_DETECTED`).
   */
  async recoverAbandonedGeneratingVersion(
    portfolioId: string,
    versionId: string,
    actor: PortfolioActorContext,
    options?: RecoverAbandonedVersionOptions,
    req?: Request
  ): Promise<PortfolioVersionSummaryDto> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const found = await this.repo.findVersionById(portfolioId, versionId);
    if (!found) {
      throw new PortfolioNotFoundError(`Portfolio version '${versionId}' not found.`);
    }

    const version = found.version;
    if (version.versionStatus !== 'GENERATING') {
      throw new PortfolioConflictError(
        `Version v${version.versionNumber} is in '${version.versionStatus}' status and does not require abandoned-generation recovery.`,
        {
          code: 'VERSION_NOT_GENERATING',
          details: { versionId: version.id, versionStatus: version.versionStatus },
        }
      );
    }

    // 1. Explicit liveness verification BEFORE considering transition to FAILED
    const locallyActive = this.activeGenerations.has(version.id);
    const externallyActive = this.activeGenerationVerifier
      ? Boolean(await this.activeGenerationVerifier.isOperationActive(version))
      : false;

    if (locallyActive || externallyActive) {
      throw new PortfolioConflictError(
        `Generation for version v${version.versionNumber} is still active; refusing to mark it FAILED.`,
        {
          code: 'VERSION_GENERATION_STILL_ACTIVE',
          details: {
            versionId: version.id,
            portfolioId: version.portfolioId,
            locallyActive,
            externallyActive,
          },
        }
      );
    }

    // 2. Verify inactivity exceeds threshold
    const staleThresholdMs = Math.max(1_000, options?.staleThresholdMs ?? DEFAULT_STALE_GENERATION_THRESHOLD_MS);
    const now = options?.now ? new Date(options.now.getTime()) : new Date();
    const lastActivityMs = Math.max(
      version.generationStartedAt?.getTime() ?? 0,
      (version.updatedAt ?? version.createdAt).getTime()
    );
    const elapsedMs = now.getTime() - lastActivityMs;

    if (elapsedMs < staleThresholdMs) {
      throw new PortfolioConflictError(
        `Generation for version v${version.versionNumber} has not exceeded the stale inactivity threshold yet.`,
        {
          code: 'VERSION_GENERATION_NOT_STALE',
          details: {
            versionId: version.id,
            elapsedMs,
            staleThresholdMs,
          },
        }
      );
    }

    // 3. Optimistically mark FAILED only if updatedAt has not advanced since read
    const safeReason = sanitizeVersionFailureReason(
      options?.reason ||
        'Recovered abandoned generation after verifying no active worker remained for this version.'
    );

    const updated = await this.repo.markVersionFailed({
      portfolioId,
      versionId,
      failureReason: safeReason,
      expectedUpdatedAt: version.updatedAt ?? version.createdAt,
      completedAt: now,
    });

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_VERSION_RECOVERY_FAILED',
        resourceType: 'PORTFOLIO_VERSION',
        resourceId: updated.id,
        resourceLabel: `${portfolio.portfolioCode} v${updated.versionNumber}`,
        after: {
          portfolioId: portfolio.id,
          versionNumber: updated.versionNumber,
          versionStatus: updated.versionStatus,
          failureReason: updated.failureReason,
          elapsedInactivityMs: elapsedMs,
        },
        success: true,
      }
    );

    const staffNames = await resolveStaffDisplayNameMap([updated.generatedByStaffId]);
    return toPortfolioVersionSummaryDto(updated, {
      generatedByStaffName: updated.generatedByStaffId
        ? staffNames.get(updated.generatedByStaffId) ?? null
        : null,
    });
  }

  async getLatestReadyVersion(
    portfolioId: string,
    actor: PortfolioActorContext
  ): Promise<PortfolioVersionDetailDto | null> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }
    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const found = await this.repo.findLatestReadyVersionByPortfolioId(portfolioId);
    if (!found) return null;

    const staffNames = await resolveStaffDisplayNameMap([found.version.generatedByStaffId]);
    return {
      ...toPortfolioVersionSummaryDto(found.version, {
        generatedByStaffName: found.version.generatedByStaffId
          ? staffNames.get(found.version.generatedByStaffId) ?? null
          : null,
      }),
      portfolioHeaderSnapshot: found.version.portfolioHeaderSnapshot,
      comparisonMatrixSnapshot: found.version.comparisonMatrixSnapshot,
      items: found.items.map(toPortfolioVersionItemSnapshotDto),
    };
  }

  async getActiveGeneratingVersion(
    portfolioId: string,
    actor: PortfolioActorContext
  ): Promise<PortfolioVersionSummaryDto | null> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }
    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const active = await this.repo.findActiveGeneratingVersionByPortfolioId(portfolioId);
    if (!active) return null;

    const staffNames = await resolveStaffDisplayNameMap([active.generatedByStaffId]);
    return toPortfolioVersionSummaryDto(active, {
      generatedByStaffName: active.generatedByStaffId
        ? staffNames.get(active.generatedByStaffId) ?? null
        : null,
    });
  }

  async listStaleGeneratingVersions(
    staleThresholdMs: number = DEFAULT_STALE_GENERATION_THRESHOLD_MS,
    now: Date = new Date()
  ): Promise<PortfolioVersion[]> {
    const threshold = Math.max(1_000, staleThresholdMs);
    const cutoff = new Date(now.getTime() - threshold);
    return await this.repo.listStaleGeneratingVersions(cutoff);
  }
}

export const portfolioVersionLifecycleService = new PortfolioVersionLifecycleService();
