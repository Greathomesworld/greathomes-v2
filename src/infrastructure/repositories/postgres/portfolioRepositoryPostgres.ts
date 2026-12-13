import { and, asc, desc, eq, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import {
  auditLogs,
  portfolioClients,
  portfolioPropertyItems,
  portfolioSharingEvents,
  portfolioVersionItemSnapshots,
  portfolioVersions,
  propertyPortfolios,
} from '@/src/db/schema';
import {
  assertCleanFrozenSnapshot,
  sanitizeVersionFailureReason,
  type PortfolioMetricsDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import { getDb } from '@/src/db/client';
import {
  DbClient,
  requirePostgresDb,
  runWithPersistenceGuard,
} from '@/src/lib/persistenceGuard';
import {
  assertValidPortfolioVersionTransition,
  MAX_PORTFOLIO_ITEMS,
  PortfolioClient,
  PortfolioComparisonMatrixRow,
  PortfolioConflictError,
  PortfolioHeaderSnapshot,
  PortfolioItemType,
  PortfolioLimitExceededError,
  PortfolioNotFoundError,
  PortfolioPropertyItem,
  PortfolioRecommendationTier,
  PortfolioShareChannel,
  PortfolioShareDeliveryStatus,
  PortfolioSharingEvent,
  PortfolioStatus,
  PortfolioTransactionIntent,
  PortfolioValidationError,
  PortfolioVersion,
  PortfolioVersionItemSnapshot,
  PortfolioVersionStatus,
  PropertyPortfolio,
} from '@/src/domain/portfolios/entities/portfolioEntities';
import type { PropertyType } from '@/src/domain/projects/entities';

export interface CreatePortfolioClientRepoInput {
  customerId?: string | null;
  sourceEnquiryId?: string | null;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  city?: string | null;
  requirementSummary?: string | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  preferredBedrooms?: number[] | null;
  preferredLocations?: string[] | null;
  preferredPropertyTypes?: PropertyType[] | null;
  transactionIntent: PortfolioTransactionIntent;
  notes?: string | null;
  assignedStaffId?: string | null;
  createdByStaffId?: string | null;
}

export type UpdatePortfolioClientRepoInput = Partial<CreatePortfolioClientRepoInput>;

export interface ListPortfolioClientsRepoFilter {
  scopedStaffId?: string | null;
  customerId?: string;
  search?: string;
  intent?: PortfolioTransactionIntent;
  page?: number;
  limit?: number;
}

export interface CreatePortfolioRepoInput {
  portfolioCode: string;
  clientId: string;
  title: string;
  subtitle?: string | null;
  advisorIntroNote?: string | null;
  ownerStaffId: string;
  assignedStaffId?: string | null;
  advisorNameOverride?: string | null;
  advisorRoleOverride?: string | null;
  advisorPhoneOverride?: string | null;
  advisorWhatsappOverride?: string | null;
  advisorEmailOverride?: string | null;
  showComparisonMatrix: boolean;
  defaultShareExpiryDays: number;
  defaultBrochureExpiryDays: number;
}

export interface UpdatePortfolioRepoInput {
  clientId?: string;
  title?: string;
  subtitle?: string | null;
  advisorIntroNote?: string | null;
  status?: PortfolioStatus;
  assignedStaffId?: string | null;
  advisorNameOverride?: string | null;
  advisorRoleOverride?: string | null;
  advisorPhoneOverride?: string | null;
  advisorWhatsappOverride?: string | null;
  advisorEmailOverride?: string | null;
  showComparisonMatrix?: boolean;
  defaultShareExpiryDays?: number;
  defaultBrochureExpiryDays?: number;
  archivedAt?: Date | null;
}

export interface ListPortfoliosRepoFilter {
  scopedStaffId?: string | null;
  clientId?: string;
  status?: PortfolioStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface AddPortfolioItemRepoInput {
  portfolioId: string;
  itemType: PortfolioItemType;
  projectId?: string | null;
  resaleListingId?: string | null;
  rentalListingId?: string | null;
  projectConfigurationId?: string | null;
  advisorRecommended: boolean;
  recommendationTier?: PortfolioRecommendationTier | null;
  replaceExistingBestMatch?: boolean;
  advisorNotes?: string | null;
  curatedMediaIds?: string[] | null;
  includeBrochureLink: boolean;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
  priceOverrideNote?: string | null;
  priceOverrideByStaffId?: string | null;
  priceOverrideAt?: Date | null;
  addedByStaffId?: string | null;
}

export interface UpdatePortfolioItemRepoInput {
  projectConfigurationId?: string | null;
  advisorRecommended?: boolean;
  recommendationTier?: PortfolioRecommendationTier | null;
  replaceExistingBestMatch?: boolean;
  advisorNotes?: string | null;
  curatedMediaIds?: string[] | null;
  includeBrochureLink?: boolean;
  priceOverrideAmount?: number | null;
  priceOverrideLabel?: string | null;
  priceOverrideNote?: string | null;
  priceOverrideByStaffId?: string | null;
  priceOverrideAt?: Date | null;
}

export interface CreatePreparedVersionRepoInput {
  portfolioId: string;
  portfolioHeaderSnapshot: PortfolioHeaderSnapshot;
  comparisonMatrixSnapshot: PortfolioComparisonMatrixRow[] | null;
  shareExpiryDays: number;
  brochureAccessExpiryDays: number;
  generatedByStaffId: string | null;
  templateVersion?: string | null;
  generatorVersion?: string | null;
  items: Array<{
    portfolioItemId: string | null;
    itemType: PortfolioItemType;
    projectId: string | null;
    resaleListingId: string | null;
    rentalListingId: string | null;
    projectConfigurationId: string | null;
    sortOrder: number;
    advisorRecommended: boolean;
    recommendationTier?: PortfolioRecommendationTier | null;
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

export interface InitiateVersionGenerationRepoInput extends CreatePreparedVersionRepoInput {
  templateVersion: string;
  generatorVersion: string;
  generationStartedAt?: Date;
}

export interface MarkVersionReadyRepoInput {
  portfolioId: string;
  versionId: string;
  pdfStorageProvider: string;
  pdfStorageKey: string;
  pdfFilename: string;
  pdfFileSizeBytes: number;
  pdfPageCount: number;
  pdfChecksumSha256: string;
  templateVersion?: string | null;
  generatorVersion?: string | null;
  completedAt?: Date;
}

export interface MarkVersionFailedRepoInput {
  portfolioId: string;
  versionId: string;
  failureReason: string;
  completedAt?: Date;
  expectedUpdatedAt?: Date;
}

export interface CreateSharingEventRepoInput {
  portfolioId: string;
  versionId: string;
  shareChannel: PortfolioShareChannel;
  recipientName?: string | null;
  recipientPhone?: string | null;
  shareTokenHash: string;
  expiresAt: Date;
  deliveryStatus?: PortfolioShareDeliveryStatus;
  sharedByStaffId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface PortfolioAuditSummaryRecord {
  id: string;
  actorStaffId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  resourceLabel: string | null;
  timestamp: Date;
  success: boolean;
  portfolioIdHint: string | null;
  beforeStatus: string | null;
  afterStatus: string | null;
  beforeTitle: string | null;
  afterTitle: string | null;
  beforeAssignedStaffId: string | null;
  afterAssignedStaffId: string | null;
  versionNumberHint: number | null;
  itemCountHint: number | null;
  transactionIntentHint: string | null;
}

export interface PortfolioRepository {
  createClient(input: CreatePortfolioClientRepoInput): Promise<PortfolioClient>;
  findClientById(id: string): Promise<PortfolioClient | null>;
  listClients(filter?: ListPortfolioClientsRepoFilter): Promise<{ items: PortfolioClient[]; total: number }>;
  updateClient(id: string, input: UpdatePortfolioClientRepoInput): Promise<PortfolioClient | null>;
  countPortfoliosByClientIds(clientIds: string[]): Promise<Record<string, number>>;

  createPortfolio(input: CreatePortfolioRepoInput): Promise<PropertyPortfolio>;
  findPortfolioById(id: string): Promise<PropertyPortfolio | null>;
  listPortfolios(filter?: ListPortfoliosRepoFilter): Promise<{
    items: Array<{ portfolio: PropertyPortfolio; itemCount: number; clientName: string | null }>;
    total: number;
  }>;
  listAccessiblePortfolioRefs(scopedStaffId?: string | null): Promise<
    Array<{ id: string; portfolioCode: string; title: string; clientId: string; clientName: string | null }>
  >;
  listAccessibleClientRefs(scopedStaffId?: string | null): Promise<Array<{ id: string; fullName: string }>>;
  getPortfolioMetrics(scopedStaffId?: string | null): Promise<PortfolioMetricsDto>;
  updatePortfolio(id: string, input: UpdatePortfolioRepoInput): Promise<PropertyPortfolio | null>;
  deleteDraftPortfolio(id: string): Promise<boolean>;

  listItemsByPortfolioId(portfolioId: string): Promise<PortfolioPropertyItem[]>;
  findItemById(portfolioId: string, itemId: string): Promise<PortfolioPropertyItem | null>;
  addItem(input: AddPortfolioItemRepoInput): Promise<PortfolioPropertyItem>;
  updateItem(portfolioId: string, itemId: string, input: UpdatePortfolioItemRepoInput): Promise<PortfolioPropertyItem | null>;
  reorderItems(portfolioId: string, orderedItemIds: string[]): Promise<PortfolioPropertyItem[]>;
  removeItem(portfolioId: string, itemId: string): Promise<boolean>;

  createPreparedVersion(input: CreatePreparedVersionRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }>;
  initiateVersionGeneration(input: InitiateVersionGenerationRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }>;
  markVersionReady(input: MarkVersionReadyRepoInput): Promise<PortfolioVersion>;
  markVersionFailed(input: MarkVersionFailedRepoInput): Promise<PortfolioVersion>;
  listVersionsByPortfolioId(portfolioId: string): Promise<PortfolioVersion[]>;
  listVersionsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioVersion[]>;
  findVersionById(
    portfolioId: string,
    versionId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null>;
  findLatestVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null>;
  findLatestReadyVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null>;
  findActiveGeneratingVersionByPortfolioId(portfolioId: string): Promise<PortfolioVersion | null>;
  touchVersionGenerationHeartbeat(portfolioId: string, versionId: string): Promise<PortfolioVersion | null>;
  listStaleGeneratingVersions(staleBefore: Date): Promise<PortfolioVersion[]>;

  createSharingEvent(input: CreateSharingEventRepoInput): Promise<PortfolioSharingEvent>;
  listSharingEventsByPortfolioId(portfolioId: string): Promise<PortfolioSharingEvent[]>;
  listSharingEventsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioSharingEvent[]>;
  revokeSharingEvent(eventId: string, revokedByStaffId: string | null): Promise<PortfolioSharingEvent | null>;

  listPortfolioAuditSummaries(params: {
    portfolioIds: string[];
    clientIds: string[];
    limit?: number;
  }): Promise<PortfolioAuditSummaryRecord[]>;
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const anyErr = err as { code?: string; cause?: { code?: string } };
  return anyErr.code ?? anyErr.cause?.code;
}

function getPgErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const anyErr = err as { message?: string; cause?: { message?: string } };
  return `${anyErr.message || ''} ${anyErr.cause?.message || ''}`.trim();
}

function isDomainPassthroughError(err: unknown): boolean {
  return (
    err instanceof PortfolioValidationError ||
    err instanceof PortfolioNotFoundError ||
    err instanceof PortfolioConflictError ||
    err instanceof PortfolioLimitExceededError
  );
}

function parseNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

function mapClientRow(row: typeof portfolioClients.$inferSelect): PortfolioClient {
  return {
    id: row.id,
    customerId: row.customerId ?? null,
    sourceEnquiryId: row.sourceEnquiryId ?? null,
    fullName: row.fullName,
    email: row.email ?? null,
    phone: row.phone ?? null,
    whatsappNumber: row.whatsappNumber ?? null,
    city: row.city ?? null,
    requirementSummary: row.requirementSummary ?? null,
    budgetMin: parseNum(row.budgetMin),
    budgetMax: parseNum(row.budgetMax),
    preferredBedrooms: Array.isArray(row.preferredBedrooms) ? (row.preferredBedrooms as number[]) : null,
    preferredLocations: Array.isArray(row.preferredLocations) ? (row.preferredLocations as string[]) : null,
    preferredPropertyTypes: Array.isArray(row.preferredPropertyTypes)
      ? (row.preferredPropertyTypes as PropertyType[])
      : null,
    transactionIntent: row.transactionIntent as PortfolioTransactionIntent,
    notes: row.notes ?? null,
    assignedStaffId: row.assignedStaffId ?? null,
    createdByStaffId: row.createdByStaffId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapPortfolioRow(row: typeof propertyPortfolios.$inferSelect): PropertyPortfolio {
  return {
    id: row.id,
    portfolioCode: row.portfolioCode,
    clientId: row.clientId,
    title: row.title,
    subtitle: row.subtitle ?? null,
    advisorIntroNote: row.advisorIntroNote ?? null,
    status: row.status as PortfolioStatus,
    ownerStaffId: row.ownerStaffId,
    assignedStaffId: row.assignedStaffId ?? null,
    advisorNameOverride: row.advisorNameOverride ?? null,
    advisorRoleOverride: row.advisorRoleOverride ?? null,
    advisorPhoneOverride: row.advisorPhoneOverride ?? null,
    advisorWhatsappOverride: row.advisorWhatsappOverride ?? null,
    advisorEmailOverride: row.advisorEmailOverride ?? null,
    showComparisonMatrix: row.showComparisonMatrix,
    defaultShareExpiryDays: row.defaultShareExpiryDays,
    defaultBrochureExpiryDays: row.defaultBrochureExpiryDays,
    latestVersionNumber: row.latestVersionNumber,
    lastGeneratedAt: row.lastGeneratedAt ?? null,
    lastSharedAt: row.lastSharedAt ?? null,
    archivedAt: row.archivedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapItemRow(row: typeof portfolioPropertyItems.$inferSelect): PortfolioPropertyItem {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    itemType: row.itemType as PortfolioItemType,
    projectId: row.projectId ?? null,
    resaleListingId: row.resaleListingId ?? null,
    rentalListingId: row.rentalListingId ?? null,
    projectConfigurationId: row.projectConfigurationId ?? null,
    sortOrder: row.sortOrder,
    advisorRecommended: row.advisorRecommended,
    recommendationTier: (row.recommendationTier as PortfolioRecommendationTier | null) ?? (row.advisorRecommended ? 'BEST_MATCH' : null),
    advisorNotes: row.advisorNotes ?? null,
    curatedMediaIds: Array.isArray(row.curatedMediaIds) ? (row.curatedMediaIds as string[]) : null,
    includeBrochureLink: row.includeBrochureLink,
    priceOverrideAmount: parseNum(row.priceOverrideAmount),
    priceOverrideLabel: row.priceOverrideLabel ?? null,
    priceOverrideNote: row.priceOverrideNote ?? null,
    priceOverrideByStaffId: row.priceOverrideByStaffId ?? null,
    priceOverrideAt: row.priceOverrideAt ?? null,
    addedByStaffId: row.addedByStaffId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapVersionRow(row: typeof portfolioVersions.$inferSelect): PortfolioVersion {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    versionNumber: row.versionNumber,
    versionStatus: row.versionStatus as PortfolioVersionStatus,
    itemCount: row.itemCount,
    portfolioHeaderSnapshot: row.portfolioHeaderSnapshot as PortfolioHeaderSnapshot,
    comparisonMatrixSnapshot: (row.comparisonMatrixSnapshot as PortfolioComparisonMatrixRow[] | null) ?? null,
    pdfStorageProvider: row.pdfStorageProvider ?? null,
    pdfStorageKey: row.pdfStorageKey ?? null,
    pdfFilename: row.pdfFilename ?? null,
    pdfFileSizeBytes: row.pdfFileSizeBytes ?? null,
    pdfPageCount: row.pdfPageCount ?? null,
    pdfChecksumSha256: row.pdfChecksumSha256 ?? null,
    templateVersion: row.templateVersion ?? null,
    generatorVersion: row.generatorVersion ?? null,
    failureReason: row.failureReason ?? null,
    generationStartedAt: row.generationStartedAt ?? null,
    generationCompletedAt: row.generationCompletedAt ?? null,
    supersededAt: row.supersededAt ?? null,
    shareExpiryDays: row.shareExpiryDays,
    brochureAccessExpiryDays: row.brochureAccessExpiryDays,
    generatedByStaffId: row.generatedByStaffId ?? null,
    generatedAt: row.generatedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? row.createdAt,
  };
}

export function validateReadyVersionPrerequisites(input: MarkVersionReadyRepoInput): void {
  const provider = (input.pdfStorageProvider || '').trim();
  const key = (input.pdfStorageKey || '').trim();
  const filename = (input.pdfFilename || '').trim();
  const checksum = (input.pdfChecksumSha256 || '').trim();

  if (!provider) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: pdfStorageProvider is required.'
    );
  }
  if (!key) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: pdfStorageKey is required.'
    );
  }
  if (!filename || !filename.toLowerCase().endsWith('.pdf')) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: valid .pdf pdfFilename is required.'
    );
  }
  if (!Number.isInteger(input.pdfFileSizeBytes) || input.pdfFileSizeBytes <= 0) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: pdfFileSizeBytes must be a positive integer.'
    );
  }
  if (!Number.isInteger(input.pdfPageCount) || input.pdfPageCount < 1) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: pdfPageCount must be a positive integer.'
    );
  }
  if (!/^[0-9a-f]{64}$/i.test(checksum)) {
    throw new PortfolioValidationError(
      'Cannot mark portfolio version READY: valid 64-character SHA-256 pdfChecksumSha256 is required.'
    );
  }
}

function mapVersionItemSnapshotRow(
  row: typeof portfolioVersionItemSnapshots.$inferSelect
): PortfolioVersionItemSnapshot {
  return {
    id: row.id,
    versionId: row.versionId,
    portfolioItemId: row.portfolioItemId ?? null,
    itemType: row.itemType as PortfolioItemType,
    projectId: row.projectId ?? null,
    resaleListingId: row.resaleListingId ?? null,
    rentalListingId: row.rentalListingId ?? null,
    projectConfigurationId: row.projectConfigurationId ?? null,
    sortOrder: row.sortOrder,
    advisorRecommended: row.advisorRecommended,
    recommendationTier: (row.recommendationTier as PortfolioRecommendationTier | null) ?? (row.advisorRecommended ? 'BEST_MATCH' : null),
    advisorNotes: row.advisorNotes ?? null,
    includeBrochureLink: row.includeBrochureLink,
    displayedPriceLabel: row.displayedPriceLabel,
    displayedPriceAmount: parseNum(row.displayedPriceAmount),
    isPriceOverride: row.isPriceOverride,
    priceOverrideNote: row.priceOverrideNote ?? null,
    canonicalPublicUrl: row.canonicalPublicUrl,
    snapshotData: (row.snapshotData as Record<string, unknown>) ?? {},
    createdAt: row.createdAt,
  };
}

function mapSharingEventRow(row: typeof portfolioSharingEvents.$inferSelect): PortfolioSharingEvent {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    versionId: row.versionId,
    shareChannel: row.shareChannel as PortfolioShareChannel,
    recipientName: row.recipientName ?? null,
    recipientPhone: row.recipientPhone ?? null,
    shareTokenHash: row.shareTokenHash,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt ?? null,
    revokedByStaffId: row.revokedByStaffId ?? null,
    deliveryStatus: row.deliveryStatus as PortfolioShareDeliveryStatus,
    accessCount: row.accessCount,
    lastAccessedAt: row.lastAccessedAt ?? null,
    sharedByStaffId: row.sharedByStaffId ?? null,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt,
  };
}

export class PortfolioRepositoryPostgres implements PortfolioRepository {
  constructor(private readonly dbResolver: () => DbClient | null = getDb) {}

  private requireDb(): DbClient {
    const db = this.dbResolver();
    if (db) return db;
    return requirePostgresDb('Portfolio');
  }

  async createClient(input: CreatePortfolioClientRepoInput): Promise<PortfolioClient> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        try {
          const [row] = await db
            .insert(portfolioClients)
            .values({
              customerId: input.customerId ?? null,
              sourceEnquiryId: input.sourceEnquiryId ?? null,
              fullName: input.fullName,
              email: input.email ?? null,
              phone: input.phone ?? null,
              whatsappNumber: input.whatsappNumber ?? null,
              city: input.city ?? null,
              requirementSummary: input.requirementSummary ?? null,
              budgetMin: input.budgetMin !== null && input.budgetMin !== undefined ? String(input.budgetMin) : null,
              budgetMax: input.budgetMax !== null && input.budgetMax !== undefined ? String(input.budgetMax) : null,
              preferredBedrooms: input.preferredBedrooms ?? null,
              preferredLocations: input.preferredLocations ?? null,
              preferredPropertyTypes: input.preferredPropertyTypes ?? null,
              transactionIntent: input.transactionIntent,
              notes: input.notes ?? null,
              assignedStaffId: input.assignedStaffId ?? null,
              createdByStaffId: input.createdByStaffId ?? null,
            } as any)
            .returning();
          return mapClientRow(row);
        } catch (err) {
          const code = getPgErrorCode(err);
          if (code === '23503') {
            throw new PortfolioValidationError('Referenced customer, enquiry, or staff user does not exist.');
          }
          if (code === '23514') {
            throw new PortfolioValidationError('Portfolio client violates domain validation constraints.');
          }
          throw err;
        }
      },
      isDomainPassthroughError
    );
  }

  async findClientById(id: string): Promise<PortfolioClient | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [row] = await db.select().from(portfolioClients).where(eq(portfolioClients.id, id)).limit(1);
      return row ? mapClientRow(row) : null;
    });
  }

  async listClients(filter: ListPortfolioClientsRepoFilter = {}): Promise<{ items: PortfolioClient[]; total: number }> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const conditions = [];
      if (filter.scopedStaffId) {
        conditions.push(
          or(
            eq(portfolioClients.assignedStaffId, filter.scopedStaffId),
            eq(portfolioClients.createdByStaffId, filter.scopedStaffId)
          )
        );
      }
      if (filter.customerId?.trim()) {
        conditions.push(eq(portfolioClients.customerId, filter.customerId.trim()));
      }
      if (filter.intent) {
        conditions.push(eq(portfolioClients.transactionIntent, filter.intent));
      }
      if (filter.search?.trim()) {
        const pattern = `%${filter.search.trim()}%`;
        conditions.push(
          or(
            ilike(portfolioClients.fullName, pattern),
            ilike(portfolioClients.phone, pattern),
            ilike(portfolioClients.whatsappNumber, pattern),
            ilike(portfolioClients.email, pattern),
            ilike(portfolioClients.city, pattern),
            ilike(portfolioClients.requirementSummary, pattern)
          )
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const page = Math.max(1, filter.page ?? 1);
      const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
      const offset = (page - 1) * limit;

      const [rows, countRows] = await Promise.all([
        db
          .select()
          .from(portfolioClients)
          .where(whereClause)
          .orderBy(desc(portfolioClients.updatedAt), desc(portfolioClients.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(portfolioClients)
          .where(whereClause),
      ]);

      return {
        items: rows.map(mapClientRow),
        total: Number(countRows[0]?.count ?? 0),
      };
    });
  }

  async countPortfoliosByClientIds(clientIds: string[]): Promise<Record<string, number>> {
    const cleanIds = Array.from(new Set(clientIds.filter(Boolean)));
    if (cleanIds.length === 0) return {};
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select({
          clientId: propertyPortfolios.clientId,
          count: sql<number>`count(*)::int`,
        })
        .from(propertyPortfolios)
        .where(inArray(propertyPortfolios.clientId, cleanIds))
        .groupBy(propertyPortfolios.clientId);
      const map: Record<string, number> = {};
      for (const r of rows) {
        map[r.clientId] = Number(r.count ?? 0);
      }
      return map;
    });
  }

  async updateClient(id: string, input: UpdatePortfolioClientRepoInput): Promise<PortfolioClient | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        const updateSet: Record<string, unknown> = { updatedAt: new Date() };
        if (input.customerId !== undefined) updateSet.customerId = input.customerId;
        if (input.sourceEnquiryId !== undefined) updateSet.sourceEnquiryId = input.sourceEnquiryId;
        if (input.fullName !== undefined) updateSet.fullName = input.fullName;
        if (input.email !== undefined) updateSet.email = input.email;
        if (input.phone !== undefined) updateSet.phone = input.phone;
        if (input.whatsappNumber !== undefined) updateSet.whatsappNumber = input.whatsappNumber;
        if (input.city !== undefined) updateSet.city = input.city;
        if (input.requirementSummary !== undefined) updateSet.requirementSummary = input.requirementSummary;
        if (input.budgetMin !== undefined) {
          updateSet.budgetMin = input.budgetMin !== null ? String(input.budgetMin) : null;
        }
        if (input.budgetMax !== undefined) {
          updateSet.budgetMax = input.budgetMax !== null ? String(input.budgetMax) : null;
        }
        if (input.preferredBedrooms !== undefined) updateSet.preferredBedrooms = input.preferredBedrooms;
        if (input.preferredLocations !== undefined) updateSet.preferredLocations = input.preferredLocations;
        if (input.preferredPropertyTypes !== undefined) updateSet.preferredPropertyTypes = input.preferredPropertyTypes;
        if (input.transactionIntent !== undefined) updateSet.transactionIntent = input.transactionIntent;
        if (input.notes !== undefined) updateSet.notes = input.notes;
        if (input.assignedStaffId !== undefined) updateSet.assignedStaffId = input.assignedStaffId;

        try {
          const [row] = await db
            .update(portfolioClients)
            .set(updateSet as any)
            .where(eq(portfolioClients.id, id))
            .returning();
          return row ? mapClientRow(row) : null;
        } catch (err) {
          const code = getPgErrorCode(err);
          if (code === '23503' || code === '23514') {
            throw new PortfolioValidationError('Invalid portfolio client reference or constraint value.');
          }
          throw err;
        }
      },
      isDomainPassthroughError
    );
  }

  async createPortfolio(input: CreatePortfolioRepoInput): Promise<PropertyPortfolio> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        try {
          const [row] = await db
            .insert(propertyPortfolios)
            .values({
              portfolioCode: input.portfolioCode,
              clientId: input.clientId,
              title: input.title,
              subtitle: input.subtitle ?? null,
              advisorIntroNote: input.advisorIntroNote ?? null,
              status: 'DRAFT',
              ownerStaffId: input.ownerStaffId,
              assignedStaffId: input.assignedStaffId ?? null,
              advisorNameOverride: input.advisorNameOverride ?? null,
              advisorRoleOverride: input.advisorRoleOverride ?? null,
              advisorPhoneOverride: input.advisorPhoneOverride ?? null,
              advisorWhatsappOverride: input.advisorWhatsappOverride ?? null,
              advisorEmailOverride: input.advisorEmailOverride ?? null,
              showComparisonMatrix: input.showComparisonMatrix,
              defaultShareExpiryDays: input.defaultShareExpiryDays,
              defaultBrochureExpiryDays: input.defaultBrochureExpiryDays,
            } as any)
            .returning();
          return mapPortfolioRow(row);
        } catch (err) {
          const code = getPgErrorCode(err);
          if (code === '23505') {
            throw new PortfolioConflictError('Portfolio code already exists.');
          }
          if (code === '23503') {
            throw new PortfolioValidationError('Referenced client or staff user does not exist.');
          }
          if (code === '23514') {
            throw new PortfolioValidationError('Portfolio violates domain validation constraints.');
          }
          throw err;
        }
      },
      isDomainPassthroughError
    );
  }

  async findPortfolioById(id: string): Promise<PropertyPortfolio | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [row] = await db.select().from(propertyPortfolios).where(eq(propertyPortfolios.id, id)).limit(1);
      return row ? mapPortfolioRow(row) : null;
    });
  }

  async listPortfolios(filter: ListPortfoliosRepoFilter = {}): Promise<{
    items: Array<{ portfolio: PropertyPortfolio; itemCount: number; clientName: string | null }>;
    total: number;
  }> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const conditions = [];
      if (filter.scopedStaffId) {
        conditions.push(
          or(
            eq(propertyPortfolios.ownerStaffId, filter.scopedStaffId),
            eq(propertyPortfolios.assignedStaffId, filter.scopedStaffId)
          )
        );
      }
      if (filter.clientId) {
        conditions.push(eq(propertyPortfolios.clientId, filter.clientId));
      }
      if (filter.status) {
        conditions.push(eq(propertyPortfolios.status, filter.status));
      }
      if (filter.search?.trim()) {
        const pattern = `%${filter.search.trim()}%`;
        conditions.push(
          or(
            ilike(propertyPortfolios.title, pattern),
            ilike(propertyPortfolios.portfolioCode, pattern),
            ilike(portfolioClients.fullName, pattern)
          )
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const page = Math.max(1, filter.page ?? 1);
      const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
      const offset = (page - 1) * limit;

      const itemCountsSq = db
        .select({
          portfolioId: portfolioPropertyItems.portfolioId,
          itemCount: sql<number>`count(*)::int`.as('item_count'),
        })
        .from(portfolioPropertyItems)
        .groupBy(portfolioPropertyItems.portfolioId)
        .as('ppi_counts');

      const [rows, countRows] = await Promise.all([
        db
          .select({
            portfolio: propertyPortfolios,
            clientName: portfolioClients.fullName,
            itemCount: sql<number>`COALESCE(${itemCountsSq.itemCount}, 0)::int`,
          })
          .from(propertyPortfolios)
          .leftJoin(portfolioClients, eq(propertyPortfolios.clientId, portfolioClients.id))
          .leftJoin(itemCountsSq, eq(propertyPortfolios.id, itemCountsSq.portfolioId))
          .where(whereClause)
          .orderBy(desc(propertyPortfolios.updatedAt), desc(propertyPortfolios.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(propertyPortfolios)
          .leftJoin(portfolioClients, eq(propertyPortfolios.clientId, portfolioClients.id))
          .where(whereClause),
      ]);

      return {
        items: rows.map((r) => ({
          portfolio: mapPortfolioRow(r.portfolio),
          itemCount: Number(r.itemCount ?? 0),
          clientName: r.clientName ?? null,
        })),
        total: Number(countRows[0]?.count ?? 0),
      };
    });
  }

  async updatePortfolio(id: string, input: UpdatePortfolioRepoInput): Promise<PropertyPortfolio | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        const updateSet: Record<string, unknown> = { updatedAt: new Date() };
        if (input.clientId !== undefined) updateSet.clientId = input.clientId;
        if (input.title !== undefined) updateSet.title = input.title;
        if (input.subtitle !== undefined) updateSet.subtitle = input.subtitle;
        if (input.advisorIntroNote !== undefined) updateSet.advisorIntroNote = input.advisorIntroNote;
        if (input.status !== undefined) updateSet.status = input.status;
        if (input.assignedStaffId !== undefined) updateSet.assignedStaffId = input.assignedStaffId;
        if (input.advisorNameOverride !== undefined) updateSet.advisorNameOverride = input.advisorNameOverride;
        if (input.advisorRoleOverride !== undefined) updateSet.advisorRoleOverride = input.advisorRoleOverride;
        if (input.advisorPhoneOverride !== undefined) updateSet.advisorPhoneOverride = input.advisorPhoneOverride;
        if (input.advisorWhatsappOverride !== undefined) {
          updateSet.advisorWhatsappOverride = input.advisorWhatsappOverride;
        }
        if (input.advisorEmailOverride !== undefined) updateSet.advisorEmailOverride = input.advisorEmailOverride;
        if (input.showComparisonMatrix !== undefined) updateSet.showComparisonMatrix = input.showComparisonMatrix;
        if (input.defaultShareExpiryDays !== undefined) {
          updateSet.defaultShareExpiryDays = input.defaultShareExpiryDays;
        }
        if (input.defaultBrochureExpiryDays !== undefined) {
          updateSet.defaultBrochureExpiryDays = input.defaultBrochureExpiryDays;
        }
        if (input.archivedAt !== undefined) updateSet.archivedAt = input.archivedAt;

        try {
          const [row] = await db
            .update(propertyPortfolios)
            .set(updateSet as any)
            .where(eq(propertyPortfolios.id, id))
            .returning();
          return row ? mapPortfolioRow(row) : null;
        } catch (err) {
          const code = getPgErrorCode(err);
          if (code === '23503' || code === '23514') {
            throw new PortfolioValidationError('Invalid portfolio update reference or constraint value.');
          }
          throw err;
        }
      },
      isDomainPassthroughError
    );
  }

  async deleteDraftPortfolio(id: string): Promise<boolean> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [portfolioRow] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, id))
            .for('update');

          if (!portfolioRow) return false;
          if (portfolioRow.status !== 'DRAFT') {
            throw new PortfolioConflictError('Only DRAFT portfolios can be permanently deleted.');
          }

          const [versionCount] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(portfolioVersions)
            .where(eq(portfolioVersions.portfolioId, id));

          if (Number(versionCount?.count ?? 0) > 0 || portfolioRow.latestVersionNumber > 0) {
            throw new PortfolioConflictError(
              'Portfolios with generated versions cannot be permanently deleted. Archive the portfolio instead.'
            );
          }

          await tx.delete(propertyPortfolios).where(eq(propertyPortfolios.id, id));
          return true;
        });
      },
      isDomainPassthroughError
    );
  }

  async listItemsByPortfolioId(portfolioId: string): Promise<PortfolioPropertyItem[]> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioPropertyItems)
        .where(eq(portfolioPropertyItems.portfolioId, portfolioId))
        .orderBy(asc(portfolioPropertyItems.sortOrder), asc(portfolioPropertyItems.createdAt));
      return rows.map(mapItemRow);
    });
  }

  async findItemById(portfolioId: string, itemId: string): Promise<PortfolioPropertyItem | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [row] = await db
        .select()
        .from(portfolioPropertyItems)
        .where(
          and(
            eq(portfolioPropertyItems.portfolioId, portfolioId),
            eq(portfolioPropertyItems.id, itemId)
          )
        )
        .limit(1);
      return row ? mapItemRow(row) : null;
    });
  }

  async addItem(input: AddPortfolioItemRepoInput): Promise<PortfolioPropertyItem> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, input.portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
          }
          if (lockedPortfolio.status === 'ARCHIVED') {
            throw new PortfolioConflictError('Cannot add properties to an ARCHIVED portfolio.');
          }

          const existingItems = await tx
            .select({
              id: portfolioPropertyItems.id,
              sortOrder: portfolioPropertyItems.sortOrder,
              projectId: portfolioPropertyItems.projectId,
              resaleListingId: portfolioPropertyItems.resaleListingId,
              rentalListingId: portfolioPropertyItems.rentalListingId,
              recommendationTier: portfolioPropertyItems.recommendationTier,
              advisorRecommended: portfolioPropertyItems.advisorRecommended,
            })
            .from(portfolioPropertyItems)
            .where(eq(portfolioPropertyItems.portfolioId, input.portfolioId));

          const isDup = existingItems.some((i) => {
            if (input.itemType === 'PROJECT') return i.projectId === (input.projectId ?? null);
            if (input.itemType === 'RESALE_LISTING') return i.resaleListingId === (input.resaleListingId ?? null);
            return i.rentalListingId === (input.rentalListingId ?? null);
          });
          if (isDup) {
            throw new PortfolioConflictError('This property is already included in the portfolio.');
          }

          if (existingItems.length >= MAX_PORTFOLIO_ITEMS) {
            throw new PortfolioLimitExceededError();
          }

          const targetTier: PortfolioRecommendationTier | null =
            input.recommendationTier !== undefined
              ? input.recommendationTier
              : input.advisorRecommended
              ? 'BEST_MATCH'
              : null;

          if (targetTier === 'BEST_MATCH') {
            const existingBest = existingItems.find(
              (i) => i.recommendationTier === 'BEST_MATCH' || (i.recommendationTier === null && i.advisorRecommended)
            );
            if (existingBest) {
              if (!input.replaceExistingBestMatch) {
                throw new PortfolioConflictError(
                  'Another property is already marked as Best Match in this portfolio. Confirm replacement to switch Best Match.',
                  {
                    code: 'BEST_MATCH_ALREADY_EXISTS',
                    details: {
                      existingBestMatchItemId: existingBest.id,
                      existingBestMatchSortOrder: existingBest.sortOrder,
                    },
                  }
                );
              }
              await tx
                .update(portfolioPropertyItems)
                .set({
                  recommendationTier: null,
                  advisorRecommended: false,
                  updatedAt: new Date(),
                } as any)
                .where(eq(portfolioPropertyItems.id, existingBest.id));
            }
          }

          const nextSortOrder =
            existingItems.length === 0
              ? 0
              : Math.max(...existingItems.map((i) => i.sortOrder)) + 1;

          try {
            const [inserted] = await tx
              .insert(portfolioPropertyItems)
              .values({
                portfolioId: input.portfolioId,
                itemType: input.itemType,
                projectId: input.itemType === 'PROJECT' ? (input.projectId ?? null) : null,
                resaleListingId: input.itemType === 'RESALE_LISTING' ? (input.resaleListingId ?? null) : null,
                rentalListingId: input.itemType === 'RENTAL_LISTING' ? (input.rentalListingId ?? null) : null,
                projectConfigurationId:
                  input.itemType === 'PROJECT' ? (input.projectConfigurationId ?? null) : null,
                sortOrder: nextSortOrder,
                advisorRecommended: targetTier !== null ? true : input.advisorRecommended,
                recommendationTier: targetTier,
                advisorNotes: input.advisorNotes ?? null,
                curatedMediaIds: input.curatedMediaIds ?? null,
                includeBrochureLink: input.itemType === 'PROJECT' ? input.includeBrochureLink : false,
                priceOverrideAmount:
                  input.priceOverrideAmount !== null && input.priceOverrideAmount !== undefined
                    ? String(input.priceOverrideAmount)
                    : null,
                priceOverrideLabel: input.priceOverrideLabel ?? null,
                priceOverrideNote: input.priceOverrideNote ?? null,
                priceOverrideByStaffId: input.priceOverrideByStaffId ?? null,
                priceOverrideAt: input.priceOverrideAt ?? null,
                addedByStaffId: input.addedByStaffId ?? null,
              } as any)
              .returning();

            await tx
              .update(propertyPortfolios)
              .set({ updatedAt: new Date() } as any)
              .where(eq(propertyPortfolios.id, input.portfolioId));

            return mapItemRow(inserted);
          } catch (err) {
            const code = getPgErrorCode(err);
            const msg = getPgErrorMessage(err);
            if (code === '23505') {
              if (msg.includes('uq_portfolio_items_single_best_match')) {
                throw new PortfolioConflictError(
                  'Another property is already marked as Best Match in this portfolio.',
                  { code: 'BEST_MATCH_ALREADY_EXISTS' }
                );
              }
              throw new PortfolioConflictError('This property is already included in the portfolio.');
            }
            if (code === '23514') {
              if (msg.includes('PORTFOLIO_MAX_ITEMS_EXCEEDED')) {
                throw new PortfolioLimitExceededError();
              }
              throw new PortfolioValidationError('Portfolio property item violates domain constraints.');
            }
            if (code === '23503') {
              throw new PortfolioValidationError('Referenced project, listing, or configuration does not exist.');
            }
            throw err;
          }
        });
      },
      isDomainPassthroughError
    );
  }

  async updateItem(
    portfolioId: string,
    itemId: string,
    input: UpdatePortfolioItemRepoInput
  ): Promise<PortfolioPropertyItem | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
          }
          if (lockedPortfolio.status === 'ARCHIVED') {
            throw new PortfolioConflictError('Cannot modify properties in an ARCHIVED portfolio.');
          }

          const updateSet: Record<string, unknown> = { updatedAt: new Date() };
          if (input.projectConfigurationId !== undefined) {
            updateSet.projectConfigurationId = input.projectConfigurationId;
          }
          if (input.recommendationTier !== undefined) {
            if (input.recommendationTier === 'BEST_MATCH') {
              const allPortfolioItems = await tx
                .select({
                  id: portfolioPropertyItems.id,
                  sortOrder: portfolioPropertyItems.sortOrder,
                  recommendationTier: portfolioPropertyItems.recommendationTier,
                  advisorRecommended: portfolioPropertyItems.advisorRecommended,
                })
                .from(portfolioPropertyItems)
                .where(eq(portfolioPropertyItems.portfolioId, portfolioId));

              const conflictingBest = allPortfolioItems.find(
                (i) =>
                  i.id !== itemId &&
                  (i.recommendationTier === 'BEST_MATCH' ||
                    (i.recommendationTier === null && i.advisorRecommended))
              );
              if (conflictingBest) {
                if (!input.replaceExistingBestMatch) {
                  throw new PortfolioConflictError(
                    'Another property is already marked as Best Match in this portfolio. Confirm replacement to switch Best Match.',
                    {
                      code: 'BEST_MATCH_ALREADY_EXISTS',
                      details: {
                        existingBestMatchItemId: conflictingBest.id,
                        existingBestMatchSortOrder: conflictingBest.sortOrder,
                      },
                    }
                  );
                }
                await tx
                  .update(portfolioPropertyItems)
                  .set({
                    recommendationTier: null,
                    advisorRecommended: false,
                    updatedAt: new Date(),
                  } as any)
                  .where(eq(portfolioPropertyItems.id, conflictingBest.id));
              }
            }
            updateSet.recommendationTier = input.recommendationTier;
            updateSet.advisorRecommended = input.recommendationTier !== null;
          } else if (input.advisorRecommended !== undefined) {
            updateSet.advisorRecommended = input.advisorRecommended;
          }
          if (input.advisorNotes !== undefined) {
            updateSet.advisorNotes = input.advisorNotes;
          }
          if (input.curatedMediaIds !== undefined) {
            updateSet.curatedMediaIds = input.curatedMediaIds;
          }
          if (input.includeBrochureLink !== undefined) {
            updateSet.includeBrochureLink = input.includeBrochureLink;
          }
          if (input.priceOverrideAmount !== undefined) {
            updateSet.priceOverrideAmount =
              input.priceOverrideAmount !== null ? String(input.priceOverrideAmount) : null;
          }
          if (input.priceOverrideLabel !== undefined) {
            updateSet.priceOverrideLabel = input.priceOverrideLabel;
          }
          if (input.priceOverrideNote !== undefined) {
            updateSet.priceOverrideNote = input.priceOverrideNote;
          }
          if (input.priceOverrideByStaffId !== undefined) {
            updateSet.priceOverrideByStaffId = input.priceOverrideByStaffId;
          }
          if (input.priceOverrideAt !== undefined) {
            updateSet.priceOverrideAt = input.priceOverrideAt;
          }

          try {
            const [updated] = await tx
              .update(portfolioPropertyItems)
              .set(updateSet as any)
              .where(
                and(
                  eq(portfolioPropertyItems.portfolioId, portfolioId),
                  eq(portfolioPropertyItems.id, itemId)
                )
              )
              .returning();

            if (!updated) return null;

            await tx
              .update(propertyPortfolios)
              .set({ updatedAt: new Date() } as any)
              .where(eq(propertyPortfolios.id, portfolioId));

            return mapItemRow(updated);
          } catch (err) {
            const code = getPgErrorCode(err);
            const msg = getPgErrorMessage(err);
            if (code === '23505' && msg.includes('uq_portfolio_items_single_best_match')) {
              throw new PortfolioConflictError(
                'Another property is already marked as Best Match in this portfolio.',
                { code: 'BEST_MATCH_ALREADY_EXISTS' }
              );
            }
            if (code === '23503' || code === '23514') {
              throw new PortfolioValidationError('Updated item violates portfolio property or brochure constraints.');
            }
            throw err;
          }
        });
      },
      isDomainPassthroughError
    );
  }

  async reorderItems(portfolioId: string, orderedItemIds: string[]): Promise<PortfolioPropertyItem[]> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
          }
          if (lockedPortfolio.status === 'ARCHIVED') {
            throw new PortfolioConflictError('Cannot reorder properties in an ARCHIVED portfolio.');
          }

          const currentItems = await tx
            .select()
            .from(portfolioPropertyItems)
            .where(eq(portfolioPropertyItems.portfolioId, portfolioId));

          if (currentItems.length !== orderedItemIds.length) {
            throw new PortfolioValidationError(
              `Reorder payload must include all ${currentItems.length} portfolio items.`
            );
          }

          const currentIdSet = new Set(currentItems.map((i) => i.id));
          for (const itemId of orderedItemIds) {
            if (!currentIdSet.has(itemId)) {
              throw new PortfolioValidationError(
                `Item '${itemId}' does not belong to portfolio '${portfolioId}'.`
              );
            }
          }

          const now = new Date();
          for (let index = 0; index < orderedItemIds.length; index++) {
            await tx
              .update(portfolioPropertyItems)
              .set({ sortOrder: index, updatedAt: now } as any)
              .where(
                and(
                  eq(portfolioPropertyItems.portfolioId, portfolioId),
                  eq(portfolioPropertyItems.id, orderedItemIds[index])
                )
              );
          }

          await tx
            .update(propertyPortfolios)
            .set({ updatedAt: now } as any)
            .where(eq(propertyPortfolios.id, portfolioId));

          const refreshed = await tx
            .select()
            .from(portfolioPropertyItems)
            .where(eq(portfolioPropertyItems.portfolioId, portfolioId))
            .orderBy(asc(portfolioPropertyItems.sortOrder), asc(portfolioPropertyItems.createdAt));

          return refreshed.map(mapItemRow);
        });
      },
      isDomainPassthroughError
    );
  }

  async removeItem(portfolioId: string, itemId: string): Promise<boolean> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
          }
          if (lockedPortfolio.status === 'ARCHIVED') {
            throw new PortfolioConflictError('Cannot remove properties from an ARCHIVED portfolio.');
          }

          const deleted = await tx
            .delete(portfolioPropertyItems)
            .where(
              and(
                eq(portfolioPropertyItems.portfolioId, portfolioId),
                eq(portfolioPropertyItems.id, itemId)
              )
            )
            .returning({ id: portfolioPropertyItems.id });

          if (deleted.length === 0) {
            return false;
          }

          const remaining = await tx
            .select({ id: portfolioPropertyItems.id })
            .from(portfolioPropertyItems)
            .where(eq(portfolioPropertyItems.portfolioId, portfolioId))
            .orderBy(asc(portfolioPropertyItems.sortOrder), asc(portfolioPropertyItems.createdAt));

          const now = new Date();
          for (let idx = 0; idx < remaining.length; idx++) {
            await tx
              .update(portfolioPropertyItems)
              .set({ sortOrder: idx, updatedAt: now } as any)
              .where(eq(portfolioPropertyItems.id, remaining[idx].id));
          }

          await tx
            .update(propertyPortfolios)
            .set({ updatedAt: now } as any)
            .where(eq(propertyPortfolios.id, portfolioId));

          return true;
        });
      },
      isDomainPassthroughError
    );
  }

  async createPreparedVersion(input: CreatePreparedVersionRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        if (input.items.length === 0) {
          throw new PortfolioValidationError('Cannot prepare a portfolio version with zero properties.');
        }
        if (input.items.length > MAX_PORTFOLIO_ITEMS) {
          throw new PortfolioLimitExceededError();
        }
        assertCleanFrozenSnapshot(input.portfolioHeaderSnapshot, 'portfolioHeaderSnapshot');
        if (input.comparisonMatrixSnapshot) {
          assertCleanFrozenSnapshot(input.comparisonMatrixSnapshot, 'comparisonMatrixSnapshot');
        }
        for (const item of input.items) {
          assertCleanFrozenSnapshot(item.snapshotData, `itemSnapshot.${item.sortOrder}`);
        }

        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, input.portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
          }
          if (lockedPortfolio.status === 'ARCHIVED') {
            throw new PortfolioConflictError('Cannot prepare a version for an ARCHIVED portfolio.');
          }

          const [activeGenerating] = await tx
            .select()
            .from(portfolioVersions)
            .where(
              and(
                eq(portfolioVersions.portfolioId, input.portfolioId),
                eq(portfolioVersions.versionStatus, 'GENERATING')
              )
            )
            .limit(1);

          if (activeGenerating) {
            throw new PortfolioConflictError(
              'A portfolio version is already being generated for this portfolio.',
              {
                code: 'VERSION_GENERATION_IN_PROGRESS',
                details: {
                  portfolioId: input.portfolioId,
                  activeVersionId: activeGenerating.id,
                  activeVersionNumber: activeGenerating.versionNumber,
                },
              }
            );
          }

          const [maxVerRow] = await tx
            .select({ maxNum: sql<number>`COALESCE(MAX(${portfolioVersions.versionNumber}), 0)::int` })
            .from(portfolioVersions)
            .where(eq(portfolioVersions.portfolioId, input.portfolioId));

          const nextVersionNumber = Math.max(lockedPortfolio.latestVersionNumber, Number(maxVerRow?.maxNum ?? 0)) + 1;
          const now = new Date();

          // Supersede any existing READY version atomically when creating a new READY baseline
          await tx
            .update(portfolioVersions)
            .set({
              versionStatus: 'SUPERSEDED',
              supersededAt: now,
              updatedAt: now,
            } as any)
            .where(
              and(
                eq(portfolioVersions.portfolioId, input.portfolioId),
                eq(portfolioVersions.versionStatus, 'READY')
              )
            );

          const [insertedVersion] = await tx
            .insert(portfolioVersions)
            .values({
              portfolioId: input.portfolioId,
              versionNumber: nextVersionNumber,
              versionStatus: 'READY',
              itemCount: input.items.length,
              portfolioHeaderSnapshot: input.portfolioHeaderSnapshot,
              comparisonMatrixSnapshot: input.comparisonMatrixSnapshot,
              templateVersion: input.templateVersion ?? null,
              generatorVersion: input.generatorVersion ?? null,
              failureReason: null,
              generationStartedAt: now,
              generationCompletedAt: now,
              supersededAt: null,
              shareExpiryDays: input.shareExpiryDays,
              brochureAccessExpiryDays: input.brochureAccessExpiryDays,
              generatedByStaffId: input.generatedByStaffId,
              generatedAt: now,
              updatedAt: now,
            } as any)
            .returning();

          const snapshotRows = await tx
            .insert(portfolioVersionItemSnapshots)
            .values(
              input.items.map((item) => ({
                versionId: insertedVersion.id,
                portfolioItemId: item.portfolioItemId,
                itemType: item.itemType,
                projectId: item.projectId,
                resaleListingId: item.resaleListingId,
                rentalListingId: item.rentalListingId,
                projectConfigurationId: item.projectConfigurationId,
                sortOrder: item.sortOrder,
                advisorRecommended: item.advisorRecommended,
                recommendationTier: item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null),
                advisorNotes: item.advisorNotes,
                includeBrochureLink: item.itemType === 'PROJECT' ? item.includeBrochureLink : false,
                displayedPriceLabel: item.displayedPriceLabel,
                displayedPriceAmount:
                  item.displayedPriceAmount !== null && item.displayedPriceAmount !== undefined
                    ? String(item.displayedPriceAmount)
                    : null,
                isPriceOverride: item.isPriceOverride,
                priceOverrideNote: item.priceOverrideNote,
                canonicalPublicUrl: item.canonicalPublicUrl,
                snapshotData: item.snapshotData,
              })) as any
            )
            .returning();

          await tx
            .update(propertyPortfolios)
            .set({
              latestVersionNumber: nextVersionNumber,
              lastGeneratedAt: now,
              status: lockedPortfolio.status === 'DRAFT' ? 'READY' : lockedPortfolio.status,
              updatedAt: now,
            } as any)
            .where(eq(propertyPortfolios.id, input.portfolioId));

          return {
            version: mapVersionRow(insertedVersion),
            items: snapshotRows.map(mapVersionItemSnapshotRow),
          };
        });
      },
      isDomainPassthroughError
    );
  }

  async initiateVersionGeneration(input: InitiateVersionGenerationRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }> {
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        if (input.items.length === 0) {
          throw new PortfolioValidationError('Cannot generate a portfolio version with zero properties.');
        }
        if (input.items.length > MAX_PORTFOLIO_ITEMS) {
          throw new PortfolioLimitExceededError();
        }
        if (!input.templateVersion?.trim() || !input.generatorVersion?.trim()) {
          throw new PortfolioValidationError('templateVersion and generatorVersion are required to start generation.');
        }
        assertCleanFrozenSnapshot(input.portfolioHeaderSnapshot, 'portfolioHeaderSnapshot');
        if (input.comparisonMatrixSnapshot) {
          assertCleanFrozenSnapshot(input.comparisonMatrixSnapshot, 'comparisonMatrixSnapshot');
        }
        for (const item of input.items) {
          assertCleanFrozenSnapshot(item.snapshotData, `itemSnapshot.${item.sortOrder}`);
        }

        try {
          return await db.transaction(async (tx) => {
            const [lockedPortfolio] = await tx
              .select()
              .from(propertyPortfolios)
              .where(eq(propertyPortfolios.id, input.portfolioId))
              .for('update');

            if (!lockedPortfolio) {
              throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
            }
            if (lockedPortfolio.status === 'ARCHIVED') {
              throw new PortfolioConflictError('Cannot generate a version for an ARCHIVED portfolio.');
            }

            const [activeGenerating] = await tx
              .select()
              .from(portfolioVersions)
              .where(
                and(
                  eq(portfolioVersions.portfolioId, input.portfolioId),
                  eq(portfolioVersions.versionStatus, 'GENERATING')
                )
              )
              .limit(1);

            if (activeGenerating) {
              throw new PortfolioConflictError(
                'A portfolio version is already being generated for this portfolio. Wait for it to finish before starting another.',
                {
                  code: 'VERSION_GENERATION_IN_PROGRESS',
                  details: {
                    portfolioId: input.portfolioId,
                    activeVersionId: activeGenerating.id,
                    activeVersionNumber: activeGenerating.versionNumber,
                    generationStartedAt: activeGenerating.generationStartedAt?.toISOString() ?? null,
                  },
                }
              );
            }

            const [maxVerRow] = await tx
              .select({ maxNum: sql<number>`COALESCE(MAX(${portfolioVersions.versionNumber}), 0)::int` })
              .from(portfolioVersions)
              .where(eq(portfolioVersions.portfolioId, input.portfolioId));

            const nextVersionNumber =
              Math.max(lockedPortfolio.latestVersionNumber, Number(maxVerRow?.maxNum ?? 0)) + 1;
            const startedAt = input.generationStartedAt ?? new Date();

            const [insertedVersion] = await tx
              .insert(portfolioVersions)
              .values({
                portfolioId: input.portfolioId,
                versionNumber: nextVersionNumber,
                versionStatus: 'GENERATING',
                itemCount: input.items.length,
                portfolioHeaderSnapshot: input.portfolioHeaderSnapshot,
                comparisonMatrixSnapshot: input.comparisonMatrixSnapshot,
                templateVersion: input.templateVersion.trim(),
                generatorVersion: input.generatorVersion.trim(),
                failureReason: null,
                generationStartedAt: startedAt,
                generationCompletedAt: null,
                supersededAt: null,
                shareExpiryDays: input.shareExpiryDays,
                brochureAccessExpiryDays: input.brochureAccessExpiryDays,
                generatedByStaffId: input.generatedByStaffId,
                generatedAt: startedAt,
                updatedAt: startedAt,
              } as any)
              .returning();

            const snapshotRows = await tx
              .insert(portfolioVersionItemSnapshots)
              .values(
                input.items.map((item) => ({
                  versionId: insertedVersion.id,
                  portfolioItemId: item.portfolioItemId,
                  itemType: item.itemType,
                  projectId: item.projectId,
                  resaleListingId: item.resaleListingId,
                  rentalListingId: item.rentalListingId,
                  projectConfigurationId: item.projectConfigurationId,
                  sortOrder: item.sortOrder,
                  advisorRecommended: item.advisorRecommended,
                  recommendationTier: item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null),
                  advisorNotes: item.advisorNotes,
                  includeBrochureLink: item.itemType === 'PROJECT' ? item.includeBrochureLink : false,
                  displayedPriceLabel: item.displayedPriceLabel,
                  displayedPriceAmount:
                    item.displayedPriceAmount !== null && item.displayedPriceAmount !== undefined
                      ? String(item.displayedPriceAmount)
                      : null,
                  isPriceOverride: item.isPriceOverride,
                  priceOverrideNote: item.priceOverrideNote,
                  canonicalPublicUrl: item.canonicalPublicUrl,
                  snapshotData: item.snapshotData,
                })) as any
              )
              .returning();

            return {
              version: mapVersionRow(insertedVersion),
              items: snapshotRows.map(mapVersionItemSnapshotRow),
            };
          });
        } catch (err) {
          const code = getPgErrorCode(err);
          const msg = getPgErrorMessage(err);
          if (code === '23505' && msg.includes('uq_portfolio_versions_single_generating')) {
            throw new PortfolioConflictError(
              'A portfolio version is already being generated for this portfolio. Wait for it to finish before starting another.',
              {
                code: 'VERSION_GENERATION_IN_PROGRESS',
                details: { portfolioId: input.portfolioId },
              }
            );
          }
          throw err;
        }
      },
      isDomainPassthroughError
    );
  }

  async markVersionReady(input: MarkVersionReadyRepoInput): Promise<PortfolioVersion> {
    validateReadyVersionPrerequisites(input);
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedPortfolio] = await tx
            .select()
            .from(propertyPortfolios)
            .where(eq(propertyPortfolios.id, input.portfolioId))
            .for('update');

          if (!lockedPortfolio) {
            throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
          }

          const [lockedVersion] = await tx
            .select()
            .from(portfolioVersions)
            .where(
              and(
                eq(portfolioVersions.portfolioId, input.portfolioId),
                eq(portfolioVersions.id, input.versionId)
              )
            )
            .for('update');

          if (!lockedVersion) {
            throw new PortfolioNotFoundError(`Portfolio version '${input.versionId}' not found.`);
          }

          assertValidPortfolioVersionTransition(
            lockedVersion.versionStatus as PortfolioVersionStatus,
            'READY'
          );

          const rawCompletedAt = input.completedAt ?? new Date();
          const completedAt =
            lockedVersion.generationStartedAt && rawCompletedAt < lockedVersion.generationStartedAt
              ? lockedVersion.generationStartedAt
              : rawCompletedAt;

          // Supersede any previously READY versions for this portfolio ONLY after this version is becoming READY
          await tx
            .update(portfolioVersions)
            .set({
              versionStatus: 'SUPERSEDED',
              supersededAt: completedAt,
              updatedAt: completedAt,
            } as any)
            .where(
              and(
                eq(portfolioVersions.portfolioId, input.portfolioId),
                eq(portfolioVersions.versionStatus, 'READY'),
                ne(portfolioVersions.id, input.versionId)
              )
            );

          const [updatedVersion] = await tx
            .update(portfolioVersions)
            .set({
              versionStatus: 'READY',
              failureReason: null,
              supersededAt: null,
              pdfStorageProvider: input.pdfStorageProvider.trim(),
              pdfStorageKey: input.pdfStorageKey.trim(),
              pdfFilename: input.pdfFilename.trim(),
              pdfFileSizeBytes: input.pdfFileSizeBytes,
              pdfPageCount: input.pdfPageCount,
              pdfChecksumSha256: input.pdfChecksumSha256.trim().toLowerCase(),
              ...(input.templateVersion !== undefined ? { templateVersion: input.templateVersion } : {}),
              ...(input.generatorVersion !== undefined ? { generatorVersion: input.generatorVersion } : {}),
              generationCompletedAt: completedAt,
              generatedAt: completedAt,
              updatedAt: completedAt,
            } as any)
            .where(eq(portfolioVersions.id, input.versionId))
            .returning();

          const nextLatestVersionNumber = Math.max(
            lockedPortfolio.latestVersionNumber,
            lockedVersion.versionNumber
          );

          await tx
            .update(propertyPortfolios)
            .set({
              latestVersionNumber: nextLatestVersionNumber,
              lastGeneratedAt: completedAt,
              status: lockedPortfolio.status === 'DRAFT' ? 'READY' : lockedPortfolio.status,
              updatedAt: completedAt,
            } as any)
            .where(eq(propertyPortfolios.id, input.portfolioId));

          return mapVersionRow(updatedVersion);
        });
      },
      isDomainPassthroughError
    );
  }

  async markVersionFailed(input: MarkVersionFailedRepoInput): Promise<PortfolioVersion> {
    const safeReason = sanitizeVersionFailureReason(input.failureReason);
    const db = this.requireDb();
    return await runWithPersistenceGuard(
      'Portfolio',
      async () => {
        return await db.transaction(async (tx) => {
          const [lockedVersion] = await tx
            .select()
            .from(portfolioVersions)
            .where(
              and(
                eq(portfolioVersions.portfolioId, input.portfolioId),
                eq(portfolioVersions.id, input.versionId)
              )
            )
            .for('update');

          if (!lockedVersion) {
            throw new PortfolioNotFoundError(`Portfolio version '${input.versionId}' not found.`);
          }

          assertValidPortfolioVersionTransition(
            lockedVersion.versionStatus as PortfolioVersionStatus,
            'FAILED'
          );

          if (input.expectedUpdatedAt) {
            const actualMs = (lockedVersion.updatedAt ?? lockedVersion.createdAt).getTime();
            const expectedMs = input.expectedUpdatedAt.getTime();
            if (Math.abs(actualMs - expectedMs) > 5) {
              throw new PortfolioConflictError(
                'Version activity timestamp changed before failure recovery; aborting to avoid interrupting an active generation.',
                {
                  code: 'VERSION_GENERATION_ACTIVITY_DETECTED',
                  details: {
                    versionId: input.versionId,
                    portfolioId: input.portfolioId,
                  },
                }
              );
            }
          }

          const rawCompletedAt = input.completedAt ?? new Date();
          const completedAt =
            lockedVersion.generationStartedAt && rawCompletedAt < lockedVersion.generationStartedAt
              ? lockedVersion.generationStartedAt
              : rawCompletedAt;

          const [updatedVersion] = await tx
            .update(portfolioVersions)
            .set({
              versionStatus: 'FAILED',
              failureReason: safeReason,
              generationCompletedAt: completedAt,
              updatedAt: completedAt,
            } as any)
            .where(eq(portfolioVersions.id, input.versionId))
            .returning();

          return mapVersionRow(updatedVersion);
        });
      },
      isDomainPassthroughError
    );
  }

  async listVersionsByPortfolioId(portfolioId: string): Promise<PortfolioVersion[]> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioVersions)
        .where(eq(portfolioVersions.portfolioId, portfolioId))
        .orderBy(desc(portfolioVersions.versionNumber));
      return rows.map(mapVersionRow);
    });
  }

  async findVersionById(
    portfolioId: string,
    versionId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [verRow] = await db
        .select()
        .from(portfolioVersions)
        .where(
          and(
            eq(portfolioVersions.portfolioId, portfolioId),
            eq(portfolioVersions.id, versionId)
          )
        )
        .limit(1);
      if (!verRow) return null;

      const snapshotRows = await db
        .select()
        .from(portfolioVersionItemSnapshots)
        .where(eq(portfolioVersionItemSnapshots.versionId, verRow.id))
        .orderBy(asc(portfolioVersionItemSnapshots.sortOrder));

      return {
        version: mapVersionRow(verRow),
        items: snapshotRows.map(mapVersionItemSnapshotRow),
      };
    });
  }

  async findLatestVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [verRow] = await db
        .select()
        .from(portfolioVersions)
        .where(eq(portfolioVersions.portfolioId, portfolioId))
        .orderBy(desc(portfolioVersions.versionNumber))
        .limit(1);
      if (!verRow) return null;

      const snapshotRows = await db
        .select()
        .from(portfolioVersionItemSnapshots)
        .where(eq(portfolioVersionItemSnapshots.versionId, verRow.id))
        .orderBy(asc(portfolioVersionItemSnapshots.sortOrder));

      return {
        version: mapVersionRow(verRow),
        items: snapshotRows.map(mapVersionItemSnapshotRow),
      };
    });
  }

  async findLatestReadyVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [verRow] = await db
        .select()
        .from(portfolioVersions)
        .where(
          and(
            eq(portfolioVersions.portfolioId, portfolioId),
            eq(portfolioVersions.versionStatus, 'READY')
          )
        )
        .orderBy(desc(portfolioVersions.versionNumber))
        .limit(1);
      if (!verRow) return null;

      const snapshotRows = await db
        .select()
        .from(portfolioVersionItemSnapshots)
        .where(eq(portfolioVersionItemSnapshots.versionId, verRow.id))
        .orderBy(asc(portfolioVersionItemSnapshots.sortOrder));

      return {
        version: mapVersionRow(verRow),
        items: snapshotRows.map(mapVersionItemSnapshotRow),
      };
    });
  }

  async findActiveGeneratingVersionByPortfolioId(portfolioId: string): Promise<PortfolioVersion | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [verRow] = await db
        .select()
        .from(portfolioVersions)
        .where(
          and(
            eq(portfolioVersions.portfolioId, portfolioId),
            eq(portfolioVersions.versionStatus, 'GENERATING')
          )
        )
        .orderBy(desc(portfolioVersions.versionNumber))
        .limit(1);
      return verRow ? mapVersionRow(verRow) : null;
    });
  }

  async touchVersionGenerationHeartbeat(
    portfolioId: string,
    versionId: string
  ): Promise<PortfolioVersion | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const now = new Date();
      const [row] = await db
        .update(portfolioVersions)
        .set({ updatedAt: now } as any)
        .where(
          and(
            eq(portfolioVersions.portfolioId, portfolioId),
            eq(portfolioVersions.id, versionId),
            eq(portfolioVersions.versionStatus, 'GENERATING')
          )
        )
        .returning();
      return row ? mapVersionRow(row) : null;
    });
  }

  async listStaleGeneratingVersions(staleBefore: Date): Promise<PortfolioVersion[]> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioVersions)
        .where(
          and(
            eq(portfolioVersions.versionStatus, 'GENERATING'),
            lt(portfolioVersions.updatedAt, staleBefore)
          )
        )
        .orderBy(asc(portfolioVersions.generationStartedAt));
      return rows.map(mapVersionRow);
    });
  }

  async createSharingEvent(input: CreateSharingEventRepoInput): Promise<PortfolioSharingEvent> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const [row] = await db
        .insert(portfolioSharingEvents)
        .values({
          portfolioId: input.portfolioId,
          versionId: input.versionId,
          shareChannel: input.shareChannel,
          recipientName: input.recipientName ?? null,
          recipientPhone: input.recipientPhone ?? null,
          shareTokenHash: input.shareTokenHash,
          expiresAt: input.expiresAt,
          deliveryStatus: input.deliveryStatus ?? 'PREPARED',
          sharedByStaffId: input.sharedByStaffId ?? null,
          metadata: input.metadata ?? null,
        } as any)
        .returning();
      return mapSharingEventRow(row);
    });
  }

  async listSharingEventsByPortfolioId(portfolioId: string): Promise<PortfolioSharingEvent[]> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioSharingEvents)
        .where(eq(portfolioSharingEvents.portfolioId, portfolioId))
        .orderBy(desc(portfolioSharingEvents.createdAt));
      return rows.map(mapSharingEventRow);
    });
  }

  async revokeSharingEvent(eventId: string, revokedByStaffId: string | null): Promise<PortfolioSharingEvent | null> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const now = new Date();
      const [row] = await db
        .update(portfolioSharingEvents)
        .set({
          revokedAt: now,
          revokedByStaffId,
          deliveryStatus: 'REVOKED',
        } as any)
        .where(eq(portfolioSharingEvents.id, eventId))
        .returning();
      return row ? mapSharingEventRow(row) : null;
    });
  }

  async listAccessiblePortfolioRefs(scopedStaffId?: string | null): Promise<
    Array<{ id: string; portfolioCode: string; title: string; clientId: string; clientName: string | null }>
  > {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const whereClause = scopedStaffId
        ? or(
            eq(propertyPortfolios.ownerStaffId, scopedStaffId),
            eq(propertyPortfolios.assignedStaffId, scopedStaffId)
          )
        : undefined;
      const rows = await db
        .select({
          id: propertyPortfolios.id,
          portfolioCode: propertyPortfolios.portfolioCode,
          title: propertyPortfolios.title,
          clientId: propertyPortfolios.clientId,
          clientName: portfolioClients.fullName,
        })
        .from(propertyPortfolios)
        .leftJoin(portfolioClients, eq(propertyPortfolios.clientId, portfolioClients.id))
        .where(whereClause)
        .orderBy(desc(propertyPortfolios.updatedAt));
      return rows.map((r) => ({
        id: r.id,
        portfolioCode: r.portfolioCode,
        title: r.title,
        clientId: r.clientId,
        clientName: r.clientName ?? null,
      }));
    });
  }

  async listAccessibleClientRefs(
    scopedStaffId?: string | null
  ): Promise<Array<{ id: string; fullName: string }>> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const whereClause = scopedStaffId
        ? or(
            eq(portfolioClients.assignedStaffId, scopedStaffId),
            eq(portfolioClients.createdByStaffId, scopedStaffId)
          )
        : undefined;
      const rows = await db
        .select({
          id: portfolioClients.id,
          fullName: portfolioClients.fullName,
        })
        .from(portfolioClients)
        .where(whereClause)
        .orderBy(desc(portfolioClients.updatedAt));
      return rows;
    });
  }

  async getPortfolioMetrics(scopedStaffId?: string | null): Promise<PortfolioMetricsDto> {
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const portfolioWhere = scopedStaffId
        ? or(
            eq(propertyPortfolios.ownerStaffId, scopedStaffId),
            eq(propertyPortfolios.assignedStaffId, scopedStaffId)
          )
        : undefined;

      const clientWhere = scopedStaffId
        ? or(
            eq(portfolioClients.assignedStaffId, scopedStaffId),
            eq(portfolioClients.createdByStaffId, scopedStaffId)
          )
        : undefined;

      const [portfolioAgg, clientAgg, verAgg, shareAgg] = await Promise.all([
        db
          .select({
            status: propertyPortfolios.status,
            count: sql<number>`count(*)::int`,
          })
          .from(propertyPortfolios)
          .where(portfolioWhere)
          .groupBy(propertyPortfolios.status),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(portfolioClients)
          .where(clientWhere),
        portfolioWhere
          ? db
              .select({ count: sql<number>`count(*)::int` })
              .from(portfolioVersions)
              .innerJoin(propertyPortfolios, eq(portfolioVersions.portfolioId, propertyPortfolios.id))
              .where(portfolioWhere)
          : db.select({ count: sql<number>`count(*)::int` }).from(portfolioVersions),
        portfolioWhere
          ? db
              .select({ count: sql<number>`count(*)::int` })
              .from(portfolioSharingEvents)
              .innerJoin(propertyPortfolios, eq(portfolioSharingEvents.portfolioId, propertyPortfolios.id))
              .where(portfolioWhere)
          : db.select({ count: sql<number>`count(*)::int` }).from(portfolioSharingEvents),
      ]);

      const versionCount = Number(verAgg[0]?.count ?? 0);
      const sharingEventCount = Number(shareAgg[0]?.count ?? 0);

      const byStatus: Record<string, number> = {};
      let totalPortfolios = 0;
      for (const row of portfolioAgg) {
        const c = Number(row.count ?? 0);
        byStatus[row.status] = c;
        totalPortfolios += c;
      }

      return {
        totalPortfolios,
        draftCount: byStatus.DRAFT ?? 0,
        readyCount: byStatus.READY ?? 0,
        sharedCount: byStatus.SHARED ?? 0,
        archivedCount: byStatus.ARCHIVED ?? 0,
        activeClientCount: Number(clientAgg[0]?.count ?? 0),
        versionCount,
        sharingEventCount,
      };
    });
  }

  async listVersionsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioVersion[]> {
    const cleanIds = Array.from(new Set(portfolioIds.filter(Boolean)));
    if (cleanIds.length === 0) return [];
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioVersions)
        .where(inArray(portfolioVersions.portfolioId, cleanIds))
        .orderBy(desc(portfolioVersions.generatedAt), desc(portfolioVersions.versionNumber));
      return rows.map(mapVersionRow);
    });
  }

  async listSharingEventsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioSharingEvent[]> {
    const cleanIds = Array.from(new Set(portfolioIds.filter(Boolean)));
    if (cleanIds.length === 0) return [];
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const rows = await db
        .select()
        .from(portfolioSharingEvents)
        .where(inArray(portfolioSharingEvents.portfolioId, cleanIds))
        .orderBy(desc(portfolioSharingEvents.createdAt));
      return rows.map(mapSharingEventRow);
    });
  }

  async listPortfolioAuditSummaries(params: {
    portfolioIds: string[];
    clientIds: string[];
    limit?: number;
  }): Promise<PortfolioAuditSummaryRecord[]> {
    const cleanPortfolioIds = Array.from(new Set(params.portfolioIds.filter(Boolean)));
    const cleanClientIds = Array.from(new Set(params.clientIds.filter(Boolean)));
    if (cleanPortfolioIds.length === 0 && cleanClientIds.length === 0) {
      return [];
    }
    const db = this.requireDb();
    return await runWithPersistenceGuard('Portfolio', async () => {
      const resourceMatchConditions = [];
      if (cleanPortfolioIds.length > 0) {
        resourceMatchConditions.push(
          and(
            eq(auditLogs.resourceType, 'PROPERTY_PORTFOLIO'),
            inArray(auditLogs.resourceId, cleanPortfolioIds)
          )
        );
        resourceMatchConditions.push(
          and(
            inArray(auditLogs.resourceType, ['PORTFOLIO_ITEM', 'PORTFOLIO_VERSION', 'PORTFOLIO_SHARE']),
            or(
              sql`(${auditLogs.after}->>'portfolioId') IN (${sql.join(
                cleanPortfolioIds.map((id) => sql`${id}`),
                sql`, `
              )})`,
              sql`(${auditLogs.before}->>'portfolioId') IN (${sql.join(
                cleanPortfolioIds.map((id) => sql`${id}`),
                sql`, `
              )})`
            )
          )
        );
      }
      if (cleanClientIds.length > 0) {
        resourceMatchConditions.push(
          and(
            eq(auditLogs.resourceType, 'PORTFOLIO_CLIENT'),
            inArray(auditLogs.resourceId, cleanClientIds)
          )
        );
      }

      const maxRows = Math.min(500, Math.max(1, params.limit ?? 300));
      const rows = await db
        .select({
          id: auditLogs.id,
          actorStaffId: auditLogs.actorStaffId,
          actorRole: auditLogs.actorRole,
          action: auditLogs.action,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          resourceLabel: auditLogs.resourceLabel,
          timestamp: auditLogs.timestamp,
          success: auditLogs.success,
          before: auditLogs.before,
          after: auditLogs.after,
        })
        .from(auditLogs)
        .where(
          and(
            inArray(auditLogs.resourceType, [
              'PROPERTY_PORTFOLIO',
              'PORTFOLIO_CLIENT',
              'PORTFOLIO_ITEM',
              'PORTFOLIO_VERSION',
              'PORTFOLIO_SHARE',
            ]),
            or(...resourceMatchConditions)
          )
        )
        .orderBy(desc(auditLogs.timestamp))
        .limit(maxRows);

      return rows.map((row) => {
        const beforeObj = (row.before && typeof row.before === 'object' ? row.before : {}) as Record<string, unknown>;
        const afterObj = (row.after && typeof row.after === 'object' ? row.after : {}) as Record<string, unknown>;
        const portfolioIdHint =
          row.resourceType === 'PROPERTY_PORTFOLIO'
            ? row.resourceId
            : typeof afterObj.portfolioId === 'string'
            ? afterObj.portfolioId
            : typeof beforeObj.portfolioId === 'string'
            ? beforeObj.portfolioId
            : null;
        return {
          id: row.id,
          actorStaffId: row.actorStaffId ?? null,
          actorRole: row.actorRole ?? null,
          action: row.action,
          resourceType: row.resourceType,
          resourceId: row.resourceId ?? null,
          resourceLabel: row.resourceLabel ?? null,
          timestamp: row.timestamp instanceof Date ? row.timestamp : new Date(row.timestamp),
          success: row.success ?? true,
          portfolioIdHint,
          beforeStatus: typeof beforeObj.status === 'string' ? beforeObj.status : null,
          afterStatus: typeof afterObj.status === 'string' ? afterObj.status : null,
          beforeTitle: typeof beforeObj.title === 'string' ? beforeObj.title : null,
          afterTitle: typeof afterObj.title === 'string' ? afterObj.title : null,
          beforeAssignedStaffId:
            typeof beforeObj.assignedStaffId === 'string' ? beforeObj.assignedStaffId : null,
          afterAssignedStaffId:
            typeof afterObj.assignedStaffId === 'string' ? afterObj.assignedStaffId : null,
          versionNumberHint:
            typeof afterObj.versionNumber === 'number' ? afterObj.versionNumber : null,
          itemCountHint: typeof afterObj.itemCount === 'number' ? afterObj.itemCount : null,
          transactionIntentHint:
            typeof afterObj.transactionIntent === 'string' ? afterObj.transactionIntent : null,
        };
      });
    });
  }
}
