import crypto from 'node:crypto';
import { auditService } from '../../audit/auditService';
import {
  type PortfolioDetailDto,
  type PortfolioDetailHistoryDto,
  type PortfolioHistoryCategory,
  type PortfolioHistoryEventDto,
  type PortfolioItemDto,
  type PortfolioMetricsDto,
  type PortfolioSummaryDto,
  type PortfolioVersionDetailDto,
  toPortfolioClientDto,
  toPortfolioItemDto,
  toPortfolioSharingEventDto,
  toPortfolioSummaryDto,
  toPortfolioVersionItemSnapshotDto,
  toPortfolioVersionSummaryDto,
} from '../dto/portfolioDto';
import {
  PortfolioConflictError,
  PortfolioNotFoundError,
  type PortfolioRecommendationTier,
  type PortfolioStatus,
  PortfolioValidationError,
} from '../entities/portfolioEntities';
import {
  type PortfolioAuditSummaryRecord,
  portfolioRepository,
  type PortfolioRepository,
} from '../repositories/portfolioRepository';
import {
  addPortfolioItemSchema,
  createPortfolioSchema,
  isPortfolioUuid,
  preparePortfolioVersionSchema,
  reorderPortfolioItemsSchema,
  updatePortfolioItemSchema,
  updatePortfolioSchema,
} from '../validation/portfolioValidation';
import {
  assertPortfolioClientOwnershipAccess,
  assertPortfolioOwnershipAccess,
  type PortfolioActorContext,
  resolvePortfolioAssigneeStaffId,
  resolveScopedPortfolioStaffFilter,
} from './portfolioAccessControl';
import {
  portfolioClientService,
  type PortfolioClientService,
} from './portfolioClientService';
import {
  portfolioInventoryService,
  PortfolioInventoryService,
} from './portfolioInventoryService';
import { resolveStaffDisplayNameMap } from './portfolioStaffResolver';
import { buildImmutableVersionSnapshotPayload } from './portfolioVersionLifecycleService';

export interface ListPortfoliosOptions {
  assignedStaffId?: string;
  clientId?: string;
  status?: PortfolioStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface ListPortfolioHistoryOptions {
  category?: PortfolioHistoryCategory | 'ALL';
  portfolioId?: string;
  clientId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

function generatePortfolioCode(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GH-PF-${year}-${suffix}`;
}

function resolveRecommendationState(input: {
  recommendationTier?: PortfolioRecommendationTier | null;
  advisorRecommended?: boolean;
}): { recommendationTier: PortfolioRecommendationTier | null; advisorRecommended: boolean } | undefined {
  if (input.recommendationTier !== undefined) {
    return {
      recommendationTier: input.recommendationTier,
      advisorRecommended: input.recommendationTier !== null,
    };
  }
  if (input.advisorRecommended !== undefined) {
    return {
      recommendationTier: input.advisorRecommended ? 'BEST_MATCH' : null,
      advisorRecommended: input.advisorRecommended,
    };
  }
  return undefined;
}

export class PortfolioService {
  constructor(
    private readonly repo: PortfolioRepository = portfolioRepository,
    private readonly clientService: PortfolioClientService = portfolioClientService,
    private readonly inventoryService: PortfolioInventoryService = portfolioInventoryService
  ) {}

  async createPortfolio(
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioDetailDto> {
    const parsed = createPortfolioSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio payload.');
    }
    const data = parsed.data;

    const client = await this.clientService.getClientEntityForPortfolio(data.clientId, actor);
    const assignedStaffId = await resolvePortfolioAssigneeStaffId(actor, data.assignedStaffId, true);

    const created = await this.repo.createPortfolio({
      portfolioCode: generatePortfolioCode(),
      clientId: client.id,
      title: data.title,
      subtitle: data.subtitle ?? null,
      advisorIntroNote: data.advisorIntroNote ?? null,
      ownerStaffId: actor.staff.id,
      assignedStaffId,
      advisorNameOverride: data.advisorNameOverride ?? null,
      advisorRoleOverride: data.advisorRoleOverride ?? null,
      advisorPhoneOverride: data.advisorPhoneOverride ?? null,
      advisorWhatsappOverride: data.advisorWhatsappOverride ?? null,
      advisorEmailOverride: data.advisorEmailOverride ?? null,
      showComparisonMatrix: data.showComparisonMatrix,
      defaultShareExpiryDays: data.defaultShareExpiryDays,
      defaultBrochureExpiryDays: data.defaultBrochureExpiryDays,
    });

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_CREATED',
        resourceType: 'PROPERTY_PORTFOLIO',
        resourceId: created.id,
        resourceLabel: created.portfolioCode,
        after: {
          id: created.id,
          portfolioCode: created.portfolioCode,
          clientId: created.clientId,
          status: created.status,
          ownerStaffId: created.ownerStaffId,
          assignedStaffId: created.assignedStaffId,
        },
        success: true,
      }
    );

    const staffNames = await resolveStaffDisplayNameMap([
      created.ownerStaffId,
      created.assignedStaffId,
      client.assignedStaffId,
      client.createdByStaffId,
    ]);

    return {
      ...toPortfolioSummaryDto(created, {
        itemCount: 0,
        clientName: client.fullName,
        ownerStaffName: staffNames.get(created.ownerStaffId) ?? null,
        assignedStaffName: created.assignedStaffId ? staffNames.get(created.assignedStaffId) ?? null : null,
      }),
      advisorIntroNote: created.advisorIntroNote,
      advisorNameOverride: created.advisorNameOverride,
      advisorRoleOverride: created.advisorRoleOverride,
      advisorPhoneOverride: created.advisorPhoneOverride,
      advisorWhatsappOverride: created.advisorWhatsappOverride,
      advisorEmailOverride: created.advisorEmailOverride,
      client: toPortfolioClientDto(client, {
        assignedStaffName: client.assignedStaffId ? staffNames.get(client.assignedStaffId) ?? null : null,
        createdByStaffName: client.createdByStaffId ? staffNames.get(client.createdByStaffId) ?? null : null,
      }),
      items: [],
      versions: [],
    };
  }

  async listPortfolios(
    options: ListPortfoliosOptions,
    actor: PortfolioActorContext
  ): Promise<{ items: PortfolioSummaryDto[]; total: number; page: number; limit: number }> {
    if (options.clientId && !isPortfolioUuid(options.clientId)) {
      throw new PortfolioValidationError('Invalid clientId filter.');
    }
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const scopedStaffId = resolveScopedPortfolioStaffFilter(actor, options.assignedStaffId);

    const res = await this.repo.listPortfolios({
      scopedStaffId,
      clientId: options.clientId,
      status: options.status,
      search: options.search,
      page,
      limit,
    });

    const staffNames = await resolveStaffDisplayNameMap(
      res.items.flatMap((row) => [row.portfolio.ownerStaffId, row.portfolio.assignedStaffId])
    );

    return {
      items: res.items.map((row) =>
        toPortfolioSummaryDto(row.portfolio, {
          itemCount: row.itemCount,
          clientName: row.clientName,
          ownerStaffName: staffNames.get(row.portfolio.ownerStaffId) ?? null,
          assignedStaffName: row.portfolio.assignedStaffId
            ? staffNames.get(row.portfolio.assignedStaffId) ?? null
            : null,
        })
      ),
      total: res.total,
      page,
      limit,
    };
  }

  async getMetrics(
    actor: PortfolioActorContext,
    requestedAssignedStaffId?: string
  ): Promise<PortfolioMetricsDto> {
    const scopedStaffId = resolveScopedPortfolioStaffFilter(actor, requestedAssignedStaffId);
    return await this.repo.getPortfolioMetrics(scopedStaffId);
  }

  async getPortfolioDetail(id: string, actor: PortfolioActorContext): Promise<PortfolioDetailDto> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(id);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${id}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const [client, items, versions] = await Promise.all([
      this.repo.findClientById(portfolio.clientId),
      this.repo.listItemsByPortfolioId(id),
      this.repo.listVersionsByPortfolioId(id),
    ]);

    const [staffNames, resolvedMap] = await Promise.all([
      resolveStaffDisplayNameMap([
        portfolio.ownerStaffId,
        portfolio.assignedStaffId,
        client?.assignedStaffId,
        client?.createdByStaffId,
        ...versions.map((v) => v.generatedByStaffId),
      ]),
      this.inventoryService.resolvePortfolioItemsForPreviewBatch(items),
    ]);

    const itemDtos = items.map((item) => {
      const resolved = resolvedMap.get(item.id) ?? { preview: null, warning: 'Unable to resolve live property snapshot.' };
      return toPortfolioItemDto(item, {
        preview: resolved.preview,
        eligibilityWarning: resolved.warning,
      });
    });

    return {
      ...toPortfolioSummaryDto(portfolio, {
        itemCount: items.length,
        clientName: client?.fullName ?? null,
        ownerStaffName: staffNames.get(portfolio.ownerStaffId) ?? null,
        assignedStaffName: portfolio.assignedStaffId ? staffNames.get(portfolio.assignedStaffId) ?? null : null,
      }),
      advisorIntroNote: portfolio.advisorIntroNote,
      advisorNameOverride: portfolio.advisorNameOverride,
      advisorRoleOverride: portfolio.advisorRoleOverride,
      advisorPhoneOverride: portfolio.advisorPhoneOverride,
      advisorWhatsappOverride: portfolio.advisorWhatsappOverride,
      advisorEmailOverride: portfolio.advisorEmailOverride,
      client: client
        ? toPortfolioClientDto(client, {
            assignedStaffName: client.assignedStaffId ? staffNames.get(client.assignedStaffId) ?? null : null,
            createdByStaffName: client.createdByStaffId ? staffNames.get(client.createdByStaffId) ?? null : null,
          })
        : null,
      items: itemDtos,
      versions: versions.map((v) =>
        toPortfolioVersionSummaryDto(v, {
          generatedByStaffName: v.generatedByStaffId ? staffNames.get(v.generatedByStaffId) ?? null : null,
        })
      ),
    };
  }

  async updatePortfolio(
    id: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioDetailDto> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const existing = await this.repo.findPortfolioById(id);
    if (!existing) {
      throw new PortfolioNotFoundError(`Portfolio '${id}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, existing);

    const parsed = updatePortfolioSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio update payload.');
    }
    const data = parsed.data;

    if (existing.status === 'ARCHIVED' && data.status !== 'DRAFT' && data.status !== 'READY') {
      throw new PortfolioConflictError('Archived portfolios must be restored to DRAFT or READY before editing.');
    }

    if (data.clientId && data.clientId !== existing.clientId) {
      await this.clientService.getClientEntityForPortfolio(data.clientId, actor);
    }

    const assignedStaffId =
      data.assignedStaffId !== undefined
        ? await resolvePortfolioAssigneeStaffId(actor, data.assignedStaffId, false)
        : undefined;

    let archivedAt = existing.archivedAt;
    if (data.status === 'ARCHIVED' && existing.status !== 'ARCHIVED') {
      archivedAt = new Date();
    } else if (data.status && data.status !== 'ARCHIVED' && existing.status === 'ARCHIVED') {
      archivedAt = null;
    }

    const updated = await this.repo.updatePortfolio(id, {
      ...(data.clientId !== undefined ? { clientId: data.clientId } : {}),
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.subtitle !== undefined ? { subtitle: data.subtitle } : {}),
      ...(data.advisorIntroNote !== undefined ? { advisorIntroNote: data.advisorIntroNote } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(assignedStaffId !== undefined ? { assignedStaffId } : {}),
      ...(data.advisorNameOverride !== undefined ? { advisorNameOverride: data.advisorNameOverride } : {}),
      ...(data.advisorRoleOverride !== undefined ? { advisorRoleOverride: data.advisorRoleOverride } : {}),
      ...(data.advisorPhoneOverride !== undefined ? { advisorPhoneOverride: data.advisorPhoneOverride } : {}),
      ...(data.advisorWhatsappOverride !== undefined
        ? { advisorWhatsappOverride: data.advisorWhatsappOverride }
        : {}),
      ...(data.advisorEmailOverride !== undefined ? { advisorEmailOverride: data.advisorEmailOverride } : {}),
      ...(data.showComparisonMatrix !== undefined ? { showComparisonMatrix: data.showComparisonMatrix } : {}),
      ...(data.defaultShareExpiryDays !== undefined ? { defaultShareExpiryDays: data.defaultShareExpiryDays } : {}),
      ...(data.defaultBrochureExpiryDays !== undefined
        ? { defaultBrochureExpiryDays: data.defaultBrochureExpiryDays }
        : {}),
      archivedAt,
    });

    if (!updated) {
      throw new PortfolioNotFoundError(`Portfolio '${id}' not found.`);
    }

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_UPDATED',
        resourceType: 'PROPERTY_PORTFOLIO',
        resourceId: updated.id,
        resourceLabel: updated.portfolioCode,
        before: { status: existing.status, title: existing.title, assignedStaffId: existing.assignedStaffId },
        after: { status: updated.status, title: updated.title, assignedStaffId: updated.assignedStaffId },
        success: true,
      }
    );

    return this.getPortfolioDetail(updated.id, actor);
  }

  async deleteDraftPortfolio(
    id: string,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<{ deleted: true; id: string }> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const existing = await this.repo.findPortfolioById(id);
    if (!existing) {
      throw new PortfolioNotFoundError(`Portfolio '${id}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, existing);

    const deleted = await this.repo.deleteDraftPortfolio(id);
    if (!deleted) {
      throw new PortfolioNotFoundError(`Portfolio '${id}' not found.`);
    }

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_DRAFT_DELETED',
        resourceType: 'PROPERTY_PORTFOLIO',
        resourceId: existing.id,
        resourceLabel: existing.portfolioCode,
        before: { status: existing.status, title: existing.title, clientId: existing.clientId },
        success: true,
      }
    );

    return { deleted: true, id: existing.id };
  }

  async addItemToPortfolio(
    portfolioId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioItemDto> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot add properties to an ARCHIVED portfolio.');
    }

    const parsed = addPortfolioItemSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio property item.');
    }
    const data = parsed.data;

    const resolved = await this.inventoryService.resolveAndValidateItem({
      itemType: data.itemType,
      projectId: data.projectId,
      resaleListingId: data.resaleListingId,
      rentalListingId: data.rentalListingId,
      projectConfigurationId: data.projectConfigurationId,
      curatedMediaIds: data.curatedMediaIds,
      includeBrochureLink: data.includeBrochureLink,
      priceOverrideAmount: data.priceOverrideAmount,
      priceOverrideLabel: data.priceOverrideLabel,
      priceOverrideNote: data.priceOverrideNote,
    });

    const hasOverride =
      data.priceOverrideAmount !== null && data.priceOverrideAmount !== undefined;
    const recState = resolveRecommendationState({
      recommendationTier: data.recommendationTier,
      advisorRecommended: data.advisorRecommended,
    }) ?? { recommendationTier: null, advisorRecommended: false };

    const created = await this.repo.addItem({
      portfolioId,
      itemType: resolved.itemType,
      projectId: resolved.projectId,
      resaleListingId: resolved.resaleListingId,
      rentalListingId: resolved.rentalListingId,
      projectConfigurationId: resolved.projectConfigurationId,
      advisorRecommended: recState.advisorRecommended,
      recommendationTier: recState.recommendationTier,
      replaceExistingBestMatch: data.replaceExistingBestMatch,
      advisorNotes: data.advisorNotes ?? null,
      curatedMediaIds: data.curatedMediaIds ?? null,
      includeBrochureLink: resolved.includeBrochureLink,
      priceOverrideAmount: hasOverride ? data.priceOverrideAmount : null,
      priceOverrideLabel: hasOverride ? (data.priceOverrideLabel ?? null) : null,
      priceOverrideNote: hasOverride ? (data.priceOverrideNote ?? null) : null,
      priceOverrideByStaffId: hasOverride ? actor.staff.id : null,
      priceOverrideAt: hasOverride ? new Date() : null,
      addedByStaffId: actor.staff.id,
    });

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_ITEM_ADDED',
        resourceType: 'PORTFOLIO_ITEM',
        resourceId: created.id,
        resourceLabel: resolved.snapshot.title,
        after: {
          portfolioId,
          itemType: created.itemType,
          projectId: created.projectId,
          resaleListingId: created.resaleListingId,
          rentalListingId: created.rentalListingId,
          recommendationTier: created.recommendationTier,
          isPriceOverride: resolved.isPriceOverride,
          priceOverrideAmount: created.priceOverrideAmount,
        },
        success: true,
      }
    );

    return toPortfolioItemDto(created, {
      preview: resolved.snapshot,
      eligibilityWarning: null,
    });
  }

  async updatePortfolioItem(
    portfolioId: string,
    itemId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioItemDto> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(itemId)) {
      throw new PortfolioValidationError('Invalid portfolio or item ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot modify properties in an ARCHIVED portfolio.');
    }

    const existingItem = await this.repo.findItemById(portfolioId, itemId);
    if (!existingItem) {
      throw new PortfolioNotFoundError(`Portfolio item '${itemId}' not found in portfolio '${portfolioId}'.`);
    }

    const parsed = updatePortfolioItemSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio item update payload.');
    }
    const data = parsed.data;

    if (existingItem.itemType !== 'PROJECT') {
      if (data.projectConfigurationId !== undefined && data.projectConfigurationId !== null) {
        throw new PortfolioValidationError('projectConfigurationId is only permitted for PROJECT items.');
      }
      if (data.includeBrochureLink === true) {
        throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
      }
    }

    const nextConfigId =
      existingItem.itemType === 'PROJECT'
        ? data.projectConfigurationId !== undefined
          ? data.projectConfigurationId
          : existingItem.projectConfigurationId
        : null;
    const nextMediaIds =
      data.curatedMediaIds !== undefined ? data.curatedMediaIds : existingItem.curatedMediaIds;
    const nextBrochure =
      existingItem.itemType === 'PROJECT'
        ? data.includeBrochureLink !== undefined
          ? data.includeBrochureLink
          : existingItem.includeBrochureLink
        : false;

    const clearOverride = Boolean(data.clearPriceOverride);
    const nextPriceOverrideAmount = clearOverride
      ? null
      : data.priceOverrideAmount !== undefined
        ? data.priceOverrideAmount
        : existingItem.priceOverrideAmount;
    const nextPriceOverrideLabel = clearOverride
      ? null
      : data.priceOverrideLabel !== undefined
        ? data.priceOverrideLabel
        : existingItem.priceOverrideLabel;
    const nextPriceOverrideNote = clearOverride
      ? null
      : data.priceOverrideNote !== undefined
        ? data.priceOverrideNote
        : existingItem.priceOverrideNote;

    const resolved = await this.inventoryService.resolveAndValidateItem({
      itemType: existingItem.itemType,
      projectId: existingItem.projectId,
      resaleListingId: existingItem.resaleListingId,
      rentalListingId: existingItem.rentalListingId,
      projectConfigurationId: nextConfigId,
      curatedMediaIds: nextMediaIds,
      includeBrochureLink: nextBrochure,
      priceOverrideAmount: nextPriceOverrideAmount,
      priceOverrideLabel: nextPriceOverrideLabel,
      priceOverrideNote: nextPriceOverrideNote,
    });

    const overrideChanged =
      clearOverride ||
      data.priceOverrideAmount !== undefined ||
      data.priceOverrideLabel !== undefined ||
      data.priceOverrideNote !== undefined;

    const recState = resolveRecommendationState({
      recommendationTier: data.recommendationTier,
      advisorRecommended: data.advisorRecommended,
    });

    const updated = await this.repo.updateItem(portfolioId, itemId, {
      projectConfigurationId: nextConfigId,
      ...(recState
        ? {
            recommendationTier: recState.recommendationTier,
            advisorRecommended: recState.advisorRecommended,
            replaceExistingBestMatch: data.replaceExistingBestMatch,
          }
        : {}),
      ...(data.advisorNotes !== undefined ? { advisorNotes: data.advisorNotes } : {}),
      ...(data.curatedMediaIds !== undefined ? { curatedMediaIds: data.curatedMediaIds } : {}),
      ...(data.includeBrochureLink !== undefined ? { includeBrochureLink: resolved.includeBrochureLink } : {}),
      ...(overrideChanged
        ? {
            priceOverrideAmount: nextPriceOverrideAmount,
            priceOverrideLabel: nextPriceOverrideAmount ? nextPriceOverrideLabel : null,
            priceOverrideNote: nextPriceOverrideAmount ? nextPriceOverrideNote : null,
            priceOverrideByStaffId: nextPriceOverrideAmount ? actor.staff.id : null,
            priceOverrideAt: nextPriceOverrideAmount ? new Date() : null,
          }
        : {}),
    });

    if (!updated) {
      throw new PortfolioNotFoundError(`Portfolio item '${itemId}' not found.`);
    }

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_ITEM_UPDATED',
        resourceType: 'PORTFOLIO_ITEM',
        resourceId: updated.id,
        resourceLabel: resolved.snapshot.title,
        before: {
          advisorRecommended: existingItem.advisorRecommended,
          recommendationTier: existingItem.recommendationTier,
          includeBrochureLink: existingItem.includeBrochureLink,
          priceOverrideAmount: existingItem.priceOverrideAmount,
        },
        after: {
          advisorRecommended: updated.advisorRecommended,
          recommendationTier: updated.recommendationTier,
          includeBrochureLink: updated.includeBrochureLink,
          priceOverrideAmount: updated.priceOverrideAmount,
        },
        success: true,
      }
    );

    return toPortfolioItemDto(updated, {
      preview: resolved.snapshot,
      eligibilityWarning: null,
    });
  }

  async reorderPortfolioItems(
    portfolioId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioItemDto[]> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot reorder properties in an ARCHIVED portfolio.');
    }

    const parsed = reorderPortfolioItemsSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid reorder payload.');
    }

    const reordered = await this.repo.reorderItems(portfolioId, parsed.data.itemIds);

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_ITEMS_REORDERED',
        resourceType: 'PROPERTY_PORTFOLIO',
        resourceId: portfolioId,
        resourceLabel: portfolio.portfolioCode,
        after: { orderedItemIds: parsed.data.itemIds },
        success: true,
      }
    );

    const resolvedMap = await this.inventoryService.resolvePortfolioItemsForPreviewBatch(reordered);
    return reordered.map((item) => {
      const resolved = resolvedMap.get(item.id) ?? { preview: null, warning: 'Unable to resolve live property snapshot.' };
      return toPortfolioItemDto(item, {
        preview: resolved.preview,
        eligibilityWarning: resolved.warning,
      });
    });
  }

  async removePortfolioItem(
    portfolioId: string,
    itemId: string,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<{ deleted: true; id: string }> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(itemId)) {
      throw new PortfolioValidationError('Invalid portfolio or item ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot remove properties from an ARCHIVED portfolio.');
    }

    const removed = await this.repo.removeItem(portfolioId, itemId);
    if (!removed) {
      throw new PortfolioNotFoundError(`Portfolio item '${itemId}' not found in portfolio '${portfolioId}'.`);
    }

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_ITEM_REMOVED',
        resourceType: 'PORTFOLIO_ITEM',
        resourceId: itemId,
        resourceLabel: portfolio.portfolioCode,
        before: { portfolioId, itemId },
        success: true,
      }
    );

    return { deleted: true, id: itemId };
  }

  /**
   * Revalidates all portfolio items as published & eligible and records an immutable
   * version header + per-item snapshot baseline (no PDF binary generation in Phase 1).
   */
  async prepareVersionSnapshot(
    portfolioId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioVersionDetailDto> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const parsed = preparePortfolioVersionSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid version preparation options.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    if (portfolio.status === 'ARCHIVED') {
      throw new PortfolioConflictError('Cannot prepare a version for an ARCHIVED portfolio.');
    }

    const [client, items] = await Promise.all([
      this.repo.findClientById(portfolio.clientId),
      this.repo.listItemsByPortfolioId(portfolioId),
    ]);

    if (!client) {
      throw new PortfolioNotFoundError(`Portfolio client '${portfolio.clientId}' not found.`);
    }
    if (items.length === 0) {
      throw new PortfolioValidationError('Add at least one eligible property before preparing a portfolio version.');
    }

    const snapshotPayload = await buildImmutableVersionSnapshotPayload(
      portfolio,
      client,
      items,
      actor,
      this.inventoryService
    );

    const created = await this.repo.createPreparedVersion({
      portfolioId: portfolio.id,
      portfolioHeaderSnapshot: snapshotPayload.portfolioHeaderSnapshot,
      comparisonMatrixSnapshot: snapshotPayload.comparisonMatrixSnapshot,
      shareExpiryDays: parsed.data.shareExpiryDays ?? portfolio.defaultShareExpiryDays,
      brochureAccessExpiryDays: parsed.data.brochureAccessExpiryDays ?? portfolio.defaultBrochureExpiryDays,
      generatedByStaffId: actor.staff.id,
      items: snapshotPayload.items,
    });

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_VERSION_PREPARED',
        resourceType: 'PORTFOLIO_VERSION',
        resourceId: created.version.id,
        resourceLabel: `${portfolio.portfolioCode} v${created.version.versionNumber}`,
        after: {
          portfolioId: portfolio.id,
          versionNumber: created.version.versionNumber,
          itemCount: created.items.length,
          shareExpiryDays: created.version.shareExpiryDays,
          brochureAccessExpiryDays: created.version.brochureAccessExpiryDays,
        },
        success: true,
      }
    );

    return {
      ...toPortfolioVersionSummaryDto(created.version),
      portfolioHeaderSnapshot: created.version.portfolioHeaderSnapshot,
      comparisonMatrixSnapshot: created.version.comparisonMatrixSnapshot,
      items: created.items.map(toPortfolioVersionItemSnapshotDto),
    };
  }

  async getVersionDetail(
    portfolioId: string,
    versionId: string,
    actor: PortfolioActorContext
  ): Promise<PortfolioVersionDetailDto> {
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

  private mapAuditSummaryToHistoryEvent(
    record: PortfolioAuditSummaryRecord,
    portfolioMap: Map<string, { id: string; portfolioCode: string; title: string; clientId: string; clientName: string | null }>,
    clientMap: Map<string, { id: string; fullName: string }>,
    staffNames: Map<string, string>
  ): PortfolioHistoryEventDto {
    const portfolioRef = record.portfolioIdHint ? portfolioMap.get(record.portfolioIdHint) ?? null : null;
    const clientRef =
      record.resourceType === 'PORTFOLIO_CLIENT' && record.resourceId
        ? clientMap.get(record.resourceId) ?? null
        : portfolioRef
        ? clientMap.get(portfolioRef.clientId) ?? null
        : null;

    let category: PortfolioHistoryCategory = 'PORTFOLIO';
    let title = record.action.replace(/_/g, ' ');
    let summary = record.resourceLabel ? `${record.resourceLabel}` : 'Portfolio activity recorded';

    if (record.resourceType === 'PORTFOLIO_CLIENT') {
      category = 'CLIENT';
      if (record.action === 'PORTFOLIO_CLIENT_CREATED') {
        title = 'Portfolio Client Created';
        summary = `Created client record${clientRef?.fullName ? ` for ${clientRef.fullName}` : ''}${
          record.transactionIntentHint ? ` (${record.transactionIntentHint})` : ''
        }.`;
      } else if (record.action === 'PORTFOLIO_CLIENT_UPDATED') {
        title = 'Portfolio Client Updated';
        summary = `Updated client profile${clientRef?.fullName ? ` for ${clientRef.fullName}` : ''}.`;
      }
    } else if (record.action === 'PORTFOLIO_VERSION_PREPARED' || record.resourceType === 'PORTFOLIO_VERSION') {
      category = 'VERSION';
      const verLabel = record.versionNumberHint ? `v${record.versionNumberHint}` : 'Version';
      if (record.action === 'PORTFOLIO_VERSION_GENERATION_STARTED') {
        title = `${verLabel} Generation Started`;
        summary = `Started PDF version generation${
          record.itemCountHint !== null ? ` with ${record.itemCountHint} properties` : ''
        }.`;
      } else if (record.action === 'PORTFOLIO_VERSION_READY') {
        title = `${verLabel} PDF Ready`;
        summary = `Completed version generation and marked ${verLabel} READY.`;
      } else if (record.action === 'PORTFOLIO_VERSION_FAILED') {
        title = `${verLabel} Generation Failed`;
        summary = `Version generation failed; previous READY version preserved.`;
      } else if (record.action === 'PORTFOLIO_VERSION_RECOVERY_FAILED') {
        title = `${verLabel} Abandoned Generation Recovered`;
        summary = `Marked inactive abandoned GENERATING record as FAILED after liveness verification.`;
      } else {
        title = record.versionNumberHint ? `Version v${record.versionNumberHint} Prepared` : 'Version Snapshot Prepared';
        summary = `Prepared immutable version snapshot${
          record.itemCountHint !== null ? ` with ${record.itemCountHint} properties` : ''
        }.`;
      }
    } else if (record.action === 'PORTFOLIO_SHARING_RECORDED' || record.resourceType === 'PORTFOLIO_SHARE') {
      category = 'SHARING';
      title = 'Sharing Event Recorded';
      summary = `Recorded client sharing activity for ${portfolioRef?.portfolioCode || record.resourceLabel || 'portfolio'}.`;
    } else if (record.action === 'PORTFOLIO_CREATED') {
      category = 'PORTFOLIO';
      title = 'Portfolio Created';
      summary = `Created portfolio ${portfolioRef?.portfolioCode || record.resourceLabel || ''}${
        clientRef?.fullName ? ` for ${clientRef.fullName}` : ''
      }.`.trim();
    } else if (record.action === 'PORTFOLIO_UPDATED') {
      category = 'PORTFOLIO';
      if (record.beforeStatus && record.afterStatus && record.beforeStatus !== record.afterStatus) {
        if (record.afterStatus === 'ARCHIVED') {
          title = 'Portfolio Archived';
          summary = `Archived portfolio (was ${record.beforeStatus}).`;
        } else if (record.beforeStatus === 'ARCHIVED') {
          title = 'Portfolio Restored';
          summary = `Restored portfolio from ARCHIVED to ${record.afterStatus}.`;
        } else {
          title = 'Portfolio Status Changed';
          summary = `Status changed from ${record.beforeStatus} to ${record.afterStatus}.`;
        }
      } else if (
        record.afterAssignedStaffId &&
        record.beforeAssignedStaffId !== record.afterAssignedStaffId
      ) {
        title = 'Portfolio Reassigned';
        const nextName = staffNames.get(record.afterAssignedStaffId) ?? 'assigned executive';
        summary = `Assigned advisor updated to ${nextName}.`;
      } else {
        title = 'Portfolio Updated';
        summary = `Updated portfolio settings${
          record.afterTitle && record.beforeTitle && record.afterTitle !== record.beforeTitle
            ? ` (renamed to "${record.afterTitle}")`
            : ''
        }.`;
      }
    } else if (record.action === 'PORTFOLIO_DRAFT_DELETED') {
      category = 'PORTFOLIO';
      title = 'Draft Portfolio Deleted';
      summary = `Permanently deleted draft portfolio ${record.resourceLabel || record.beforeTitle || ''}.`.trim();
    } else if (record.action === 'PORTFOLIO_ITEM_ADDED') {
      category = 'PORTFOLIO';
      title = 'Property Added to Portfolio';
      summary = `Added property${record.resourceLabel ? ` (${record.resourceLabel})` : ''} to shortlist.`;
    } else if (record.action === 'PORTFOLIO_ITEM_UPDATED') {
      category = 'PORTFOLIO';
      title = 'Curated Property Updated';
      summary = `Updated property curation notes or settings${record.resourceLabel ? ` for ${record.resourceLabel}` : ''}.`;
    } else if (record.action === 'PORTFOLIO_ITEMS_REORDERED') {
      category = 'PORTFOLIO';
      title = 'Shortlist Reordered';
      summary = `Reordered curated properties in ${portfolioRef?.portfolioCode || record.resourceLabel || 'portfolio'}.`;
    } else if (record.action === 'PORTFOLIO_ITEM_REMOVED') {
      category = 'PORTFOLIO';
      title = 'Property Removed from Portfolio';
      summary = `Removed a property from ${portfolioRef?.portfolioCode || record.resourceLabel || 'portfolio'}.`;
    }

    return {
      id: record.id,
      category,
      eventType: record.action,
      title,
      summary,
      portfolioId: portfolioRef?.id ?? record.portfolioIdHint ?? null,
      portfolioCode: portfolioRef?.portfolioCode ?? null,
      portfolioTitle: portfolioRef?.title ?? null,
      clientId: clientRef?.id ?? portfolioRef?.clientId ?? null,
      clientName: clientRef?.fullName ?? portfolioRef?.clientName ?? null,
      versionId: record.resourceType === 'PORTFOLIO_VERSION' ? record.resourceId : null,
      versionNumber: record.versionNumberHint,
      actorStaffId: record.actorStaffId,
      actorStaffName: record.actorStaffId ? staffNames.get(record.actorStaffId) ?? null : null,
      actorRole: record.actorRole,
      occurredAt: record.timestamp.toISOString(),
    };
  }

  async getPortfolioHistory(
    portfolioId: string,
    actor: PortfolioActorContext
  ): Promise<PortfolioDetailHistoryDto> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    const [client, versions, sharingEvents, auditRecords] = await Promise.all([
      this.repo.findClientById(portfolio.clientId),
      this.repo.listVersionsByPortfolioId(portfolioId),
      this.repo.listSharingEventsByPortfolioId(portfolioId),
      this.repo.listPortfolioAuditSummaries({
        portfolioIds: [portfolio.id],
        clientIds: [portfolio.clientId],
        limit: 200,
      }),
    ]);

    const staffNames = await resolveStaffDisplayNameMap([
      ...auditRecords.flatMap((r) => [r.actorStaffId, r.afterAssignedStaffId]),
      ...versions.map((v) => v.generatedByStaffId),
      ...sharingEvents.flatMap((s) => [s.sharedByStaffId, s.revokedByStaffId]),
    ]);

    const portfolioMap = new Map([
      [
        portfolio.id,
        {
          id: portfolio.id,
          portfolioCode: portfolio.portfolioCode,
          title: portfolio.title,
          clientId: portfolio.clientId,
          clientName: client?.fullName ?? null,
        },
      ],
    ]);
    const clientMap = new Map(client ? [[client.id, { id: client.id, fullName: client.fullName }]] : []);

    const auditEvents = auditRecords.map((r) =>
      this.mapAuditSummaryToHistoryEvent(r, portfolioMap, clientMap, staffNames)
    );

    const loggedVersionIds = new Set(
      auditEvents.filter((e) => e.category === 'VERSION' && e.versionId).map((e) => e.versionId!)
    );
    for (const v of versions) {
      if (!loggedVersionIds.has(v.id)) {
        auditEvents.push({
          id: `version_${v.id}`,
          category: 'VERSION',
          eventType: 'PORTFOLIO_VERSION_PREPARED',
          title: `Version v${v.versionNumber} Prepared`,
          summary: `Prepared immutable snapshot (${v.versionStatus}) with ${v.itemCount} properties.`,
          portfolioId: portfolio.id,
          portfolioCode: portfolio.portfolioCode,
          portfolioTitle: portfolio.title,
          clientId: portfolio.clientId,
          clientName: client?.fullName ?? null,
          versionId: v.id,
          versionNumber: v.versionNumber,
          actorStaffId: v.generatedByStaffId,
          actorStaffName: v.generatedByStaffId ? staffNames.get(v.generatedByStaffId) ?? null : null,
          actorRole: null,
          occurredAt: v.generatedAt.toISOString(),
        });
      }
    }

    const loggedShareIds = new Set(
      auditRecords
        .filter((r) => r.resourceType === 'PORTFOLIO_SHARE' && r.resourceId)
        .map((r) => r.resourceId!)
    );
    for (const s of sharingEvents) {
      if (!loggedShareIds.has(s.id)) {
        auditEvents.push({
          id: `share_${s.id}`,
          category: 'SHARING',
          eventType: 'PORTFOLIO_SHARING_RECORDED',
          title: `Sharing Event (${s.shareChannel})`,
          summary: `Recorded ${s.shareChannel} sharing (${s.deliveryStatus}).`,
          portfolioId: portfolio.id,
          portfolioCode: portfolio.portfolioCode,
          portfolioTitle: portfolio.title,
          clientId: portfolio.clientId,
          clientName: client?.fullName ?? null,
          versionId: s.versionId,
          versionNumber: null,
          actorStaffId: s.sharedByStaffId,
          actorStaffName: s.sharedByStaffId ? staffNames.get(s.sharedByStaffId) ?? null : null,
          actorRole: null,
          occurredAt: s.createdAt.toISOString(),
        });
      }
    }

    auditEvents.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    return {
      portfolioId: portfolio.id,
      versions: versions.map((v) =>
        toPortfolioVersionSummaryDto(v, {
          generatedByStaffName: v.generatedByStaffId ? staffNames.get(v.generatedByStaffId) ?? null : null,
        })
      ),
      sharingEvents: sharingEvents.map((s) =>
        toPortfolioSharingEventDto(s, {
          sharedByStaffName: s.sharedByStaffId ? staffNames.get(s.sharedByStaffId) ?? null : null,
          revokedByStaffName: s.revokedByStaffId ? staffNames.get(s.revokedByStaffId) ?? null : null,
        })
      ),
      events: auditEvents,
    };
  }

  async getWorkspaceHistory(
    options: ListPortfolioHistoryOptions,
    actor: PortfolioActorContext
  ): Promise<{ items: PortfolioHistoryEventDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const scopedStaffId = resolveScopedPortfolioStaffFilter(actor);

    if (options.portfolioId) {
      if (!isPortfolioUuid(options.portfolioId)) {
        throw new PortfolioValidationError('Invalid portfolioId filter.');
      }
      const portfolio = await this.repo.findPortfolioById(options.portfolioId);
      if (portfolio) {
        assertPortfolioOwnershipAccess(actor, portfolio);
      } else {
        return { items: [], total: 0, page, limit };
      }
    }

    if (options.clientId) {
      if (!isPortfolioUuid(options.clientId)) {
        throw new PortfolioValidationError('Invalid clientId filter.');
      }
      const client = await this.repo.findClientById(options.clientId);
      if (client) {
        assertPortfolioClientOwnershipAccess(actor, client);
      } else {
        return { items: [], total: 0, page, limit };
      }
    }

    const [portfolioRefs, clientRefs] = await Promise.all([
      this.repo.listAccessiblePortfolioRefs(scopedStaffId),
      this.repo.listAccessibleClientRefs(scopedStaffId),
    ]);

    const filteredPortfolioRefs = options.portfolioId
      ? portfolioRefs.filter((p) => p.id === options.portfolioId)
      : options.clientId
      ? portfolioRefs.filter((p) => p.clientId === options.clientId)
      : portfolioRefs;

    const filteredClientRefs = options.clientId
      ? clientRefs.filter((c) => c.id === options.clientId)
      : options.portfolioId
      ? []
      : clientRefs;

    const portfolioIds = filteredPortfolioRefs.map((p) => p.id);
    const clientIds = filteredClientRefs.map((c) => c.id);

    const [versions, sharingEvents, auditRecords] = await Promise.all([
      this.repo.listVersionsByPortfolioIds(portfolioIds),
      this.repo.listSharingEventsByPortfolioIds(portfolioIds),
      this.repo.listPortfolioAuditSummaries({
        portfolioIds,
        clientIds,
        limit: 300,
      }),
    ]);

    const staffNames = await resolveStaffDisplayNameMap([
      ...auditRecords.flatMap((r) => [r.actorStaffId, r.afterAssignedStaffId]),
      ...versions.map((v) => v.generatedByStaffId),
      ...sharingEvents.map((s) => s.sharedByStaffId),
    ]);

    const portfolioMap = new Map(portfolioRefs.map((p) => [p.id, p]));
    const clientMap = new Map(clientRefs.map((c) => [c.id, c]));

    const events: PortfolioHistoryEventDto[] = auditRecords.map((r) =>
      this.mapAuditSummaryToHistoryEvent(r, portfolioMap, clientMap, staffNames)
    );

    const loggedVersionIds = new Set(
      events.filter((e) => e.category === 'VERSION' && e.versionId).map((e) => e.versionId!)
    );
    for (const v of versions) {
      if (!loggedVersionIds.has(v.id)) {
        const pf = portfolioMap.get(v.portfolioId);
        events.push({
          id: `version_${v.id}`,
          category: 'VERSION',
          eventType: 'PORTFOLIO_VERSION_PREPARED',
          title: `Version v${v.versionNumber} Prepared`,
          summary: `Prepared immutable snapshot (${v.versionStatus}) with ${v.itemCount} properties.`,
          portfolioId: v.portfolioId,
          portfolioCode: pf?.portfolioCode ?? null,
          portfolioTitle: pf?.title ?? null,
          clientId: pf?.clientId ?? null,
          clientName: pf?.clientName ?? null,
          versionId: v.id,
          versionNumber: v.versionNumber,
          actorStaffId: v.generatedByStaffId,
          actorStaffName: v.generatedByStaffId ? staffNames.get(v.generatedByStaffId) ?? null : null,
          actorRole: null,
          occurredAt: v.generatedAt.toISOString(),
        });
      }
    }

    const loggedShareIds = new Set(
      auditRecords
        .filter((r) => r.resourceType === 'PORTFOLIO_SHARE' && r.resourceId)
        .map((r) => r.resourceId!)
    );
    for (const s of sharingEvents) {
      if (!loggedShareIds.has(s.id)) {
        const pf = portfolioMap.get(s.portfolioId);
        events.push({
          id: `share_${s.id}`,
          category: 'SHARING',
          eventType: 'PORTFOLIO_SHARING_RECORDED',
          title: `Sharing Event (${s.shareChannel})`,
          summary: `Recorded ${s.shareChannel} sharing (${s.deliveryStatus}).`,
          portfolioId: s.portfolioId,
          portfolioCode: pf?.portfolioCode ?? null,
          portfolioTitle: pf?.title ?? null,
          clientId: pf?.clientId ?? null,
          clientName: pf?.clientName ?? null,
          versionId: s.versionId,
          versionNumber: null,
          actorStaffId: s.sharedByStaffId,
          actorStaffName: s.sharedByStaffId ? staffNames.get(s.sharedByStaffId) ?? null : null,
          actorRole: null,
          occurredAt: s.createdAt.toISOString(),
        });
      }
    }

    let filtered = events;
    if (options.category && options.category !== 'ALL') {
      filtered = filtered.filter((e) => e.category === options.category);
    }
    if (options.search?.trim()) {
      const q = options.search.trim().toLowerCase();
      filtered = filtered.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.summary.toLowerCase().includes(q) ||
          Boolean(e.portfolioCode?.toLowerCase().includes(q)) ||
          Boolean(e.portfolioTitle?.toLowerCase().includes(q)) ||
          Boolean(e.clientName?.toLowerCase().includes(q)) ||
          Boolean(e.actorStaffName?.toLowerCase().includes(q))
      );
    }

    filtered.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    const total = filtered.length;
    const offset = (page - 1) * limit;
    return {
      items: filtered.slice(offset, offset + limit),
      total,
      page,
      limit,
    };
  }
}

export const portfolioService = new PortfolioService();
