import crypto from 'node:crypto';
import { getDb } from '@/src/db/client';
import { resolveGuardedPersistenceBackend } from '@/src/lib/persistenceGuard';
import { auditService } from '@/src/domain/audit/auditService';
import {
  assertCleanFrozenSnapshot,
  sanitizeVersionFailureReason,
  type PortfolioMetricsDto,
} from '../dto/portfolioDto';
import {
  assertValidPortfolioVersionTransition,
  MAX_PORTFOLIO_ITEMS,
  PortfolioClient,
  PortfolioConflictError,
  PortfolioLimitExceededError,
  PortfolioNotFoundError,
  PortfolioPropertyItem,
  PortfolioRecommendationTier,
  PortfolioSharingEvent,
  PortfolioStatus,
  PortfolioValidationError,
  PortfolioVersion,
  PortfolioVersionItemSnapshot,
  PropertyPortfolio,
} from '../entities/portfolioEntities';
import {
  type AddPortfolioItemRepoInput,
  type CreatePortfolioClientRepoInput,
  type CreatePortfolioRepoInput,
  type CreatePreparedVersionRepoInput,
  type CreateSharingEventRepoInput,
  type InitiateVersionGenerationRepoInput,
  type ListPortfolioClientsRepoFilter,
  type ListPortfoliosRepoFilter,
  type MarkVersionFailedRepoInput,
  type MarkVersionReadyRepoInput,
  type PortfolioAuditSummaryRecord,
  type PortfolioRepository,
  type UpdatePortfolioClientRepoInput,
  type UpdatePortfolioItemRepoInput,
  type UpdatePortfolioRepoInput,
  PortfolioRepositoryPostgres,
  validateReadyVersionPrerequisites,
} from '@/src/infrastructure/repositories/postgres/portfolioRepositoryPostgres';

export type {
  AddPortfolioItemRepoInput,
  CreatePortfolioClientRepoInput,
  CreatePortfolioRepoInput,
  CreatePreparedVersionRepoInput,
  CreateSharingEventRepoInput,
  InitiateVersionGenerationRepoInput,
  ListPortfolioClientsRepoFilter,
  ListPortfoliosRepoFilter,
  MarkVersionFailedRepoInput,
  MarkVersionReadyRepoInput,
  PortfolioAuditSummaryRecord,
  PortfolioRepository,
  UpdatePortfolioClientRepoInput,
  UpdatePortfolioItemRepoInput,
  UpdatePortfolioRepoInput,
};

interface PortfolioMemoryStore {
  clients: Map<string, PortfolioClient>;
  portfolios: Map<string, PropertyPortfolio>;
  items: Map<string, PortfolioPropertyItem>;
  versions: Map<string, PortfolioVersion>;
  versionItems: Map<string, PortfolioVersionItemSnapshot>;
  sharingEvents: Map<string, PortfolioSharingEvent>;
  portfolioLocks: Map<string, Promise<void>>;
}

const globalForPortfolio = globalThis as unknown as {
  __gh_mem_portfolio_store?: PortfolioMemoryStore;
  __gh_portfolio_allow_test_memory?: boolean;
};

function getMemoryStore(): PortfolioMemoryStore {
  if (!globalForPortfolio.__gh_mem_portfolio_store) {
    globalForPortfolio.__gh_mem_portfolio_store = {
      clients: new Map(),
      portfolios: new Map(),
      items: new Map(),
      versions: new Map(),
      versionItems: new Map(),
      sharingEvents: new Map(),
      portfolioLocks: new Map(),
    };
  }
  return globalForPortfolio.__gh_mem_portfolio_store;
}

export function resetPortfolioMemoryStore(): void {
  globalForPortfolio.__gh_mem_portfolio_store = {
    clients: new Map(),
    portfolios: new Map(),
    items: new Map(),
    versions: new Map(),
    versionItems: new Map(),
    sharingEvents: new Map(),
    portfolioLocks: new Map(),
  };
}

export function enablePortfolioTestMemoryPersistence(enabled: boolean): void {
  globalForPortfolio.__gh_portfolio_allow_test_memory = enabled;
}

function getAllowTestMemoryPersistence(): boolean {
  if (typeof globalForPortfolio.__gh_portfolio_allow_test_memory === 'boolean') {
    return globalForPortfolio.__gh_portfolio_allow_test_memory;
  }
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'test';
}

async function withPortfolioMutex<T>(portfolioId: string, fn: () => Promise<T> | T): Promise<T> {
  const store = getMemoryStore();
  const prev = store.portfolioLocks.get(portfolioId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.portfolioLocks.set(portfolioId, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function cloneDate(d: Date): Date {
  return new Date(d.getTime());
}

class InMemoryPortfolioRepository implements PortfolioRepository {
  async createClient(input: CreatePortfolioClientRepoInput): Promise<PortfolioClient> {
    const store = getMemoryStore();
    const now = new Date();
    const client: PortfolioClient = {
      id: crypto.randomUUID(),
      customerId: input.customerId ?? null,
      sourceEnquiryId: input.sourceEnquiryId ?? null,
      fullName: input.fullName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      whatsappNumber: input.whatsappNumber ?? null,
      city: input.city ?? null,
      requirementSummary: input.requirementSummary ?? null,
      budgetMin: input.budgetMin ?? null,
      budgetMax: input.budgetMax ?? null,
      preferredBedrooms: input.preferredBedrooms ? [...input.preferredBedrooms] : null,
      preferredLocations: input.preferredLocations ? [...input.preferredLocations] : null,
      preferredPropertyTypes: input.preferredPropertyTypes ? [...input.preferredPropertyTypes] : null,
      transactionIntent: input.transactionIntent,
      notes: input.notes ?? null,
      assignedStaffId: input.assignedStaffId ?? null,
      createdByStaffId: input.createdByStaffId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    store.clients.set(client.id, client);
    return { ...client };
  }

  async findClientById(id: string): Promise<PortfolioClient | null> {
    const client = getMemoryStore().clients.get(id);
    return client ? { ...client } : null;
  }

  async listClients(filter: ListPortfolioClientsRepoFilter = {}): Promise<{ items: PortfolioClient[]; total: number }> {
    let rows = Array.from(getMemoryStore().clients.values());
    if (filter.scopedStaffId) {
      rows = rows.filter(
        (c) => c.assignedStaffId === filter.scopedStaffId || c.createdByStaffId === filter.scopedStaffId
      );
    }
    if (filter.customerId?.trim()) {
      const targetCustomerId = filter.customerId.trim();
      rows = rows.filter((c) => c.customerId === targetCustomerId);
    }
    if (filter.intent) {
      rows = rows.filter((c) => c.transactionIntent === filter.intent);
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim().toLowerCase();
      rows = rows.filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.whatsappNumber && c.whatsappNumber.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.city && c.city.toLowerCase().includes(q)) ||
          (c.requirementSummary && c.requirementSummary.toLowerCase().includes(q))
      );
    }
    rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const total = rows.length;
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const sliced = rows.slice((page - 1) * limit, page * limit);
    return { items: sliced.map((c) => ({ ...c })), total };
  }

  async countPortfoliosByClientIds(clientIds: string[]): Promise<Record<string, number>> {
    const idSet = new Set(clientIds.filter(Boolean));
    const counts: Record<string, number> = {};
    if (idSet.size === 0) return counts;
    for (const p of getMemoryStore().portfolios.values()) {
      if (idSet.has(p.clientId)) {
        counts[p.clientId] = (counts[p.clientId] ?? 0) + 1;
      }
    }
    return counts;
  }

  async updateClient(id: string, input: UpdatePortfolioClientRepoInput): Promise<PortfolioClient | null> {
    const store = getMemoryStore();
    const existing = store.clients.get(id);
    if (!existing) return null;
    const updated: PortfolioClient = {
      ...existing,
      ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
      ...(input.sourceEnquiryId !== undefined ? { sourceEnquiryId: input.sourceEnquiryId } : {}),
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.whatsappNumber !== undefined ? { whatsappNumber: input.whatsappNumber } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.requirementSummary !== undefined ? { requirementSummary: input.requirementSummary } : {}),
      ...(input.budgetMin !== undefined ? { budgetMin: input.budgetMin } : {}),
      ...(input.budgetMax !== undefined ? { budgetMax: input.budgetMax } : {}),
      ...(input.preferredBedrooms !== undefined ? { preferredBedrooms: input.preferredBedrooms } : {}),
      ...(input.preferredLocations !== undefined ? { preferredLocations: input.preferredLocations } : {}),
      ...(input.preferredPropertyTypes !== undefined ? { preferredPropertyTypes: input.preferredPropertyTypes } : {}),
      ...(input.transactionIntent !== undefined ? { transactionIntent: input.transactionIntent } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.assignedStaffId !== undefined ? { assignedStaffId: input.assignedStaffId } : {}),
      updatedAt: new Date(),
    };
    store.clients.set(id, updated);
    return { ...updated };
  }

  async createPortfolio(input: CreatePortfolioRepoInput): Promise<PropertyPortfolio> {
    const store = getMemoryStore();
    for (const p of store.portfolios.values()) {
      if (p.portfolioCode === input.portfolioCode) {
        throw new PortfolioConflictError('Portfolio code already exists.');
      }
    }
    if (!store.clients.has(input.clientId)) {
      throw new PortfolioValidationError('Referenced client does not exist.');
    }
    const now = new Date();
    const portfolio: PropertyPortfolio = {
      id: crypto.randomUUID(),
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
      latestVersionNumber: 0,
      lastGeneratedAt: null,
      lastSharedAt: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    store.portfolios.set(portfolio.id, portfolio);
    return { ...portfolio };
  }

  async findPortfolioById(id: string): Promise<PropertyPortfolio | null> {
    const row = getMemoryStore().portfolios.get(id);
    return row ? { ...row } : null;
  }

  async listPortfolios(filter: ListPortfoliosRepoFilter = {}): Promise<{
    items: Array<{ portfolio: PropertyPortfolio; itemCount: number; clientName: string | null }>;
    total: number;
  }> {
    const store = getMemoryStore();
    let rows = Array.from(store.portfolios.values());
    if (filter.scopedStaffId) {
      rows = rows.filter(
        (p) => p.ownerStaffId === filter.scopedStaffId || p.assignedStaffId === filter.scopedStaffId
      );
    }
    if (filter.clientId) {
      rows = rows.filter((p) => p.clientId === filter.clientId);
    }
    if (filter.status) {
      rows = rows.filter((p) => p.status === filter.status);
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim().toLowerCase();
      rows = rows.filter((p) => {
        const client = store.clients.get(p.clientId);
        return (
          p.title.toLowerCase().includes(q) ||
          p.portfolioCode.toLowerCase().includes(q) ||
          Boolean(client?.fullName.toLowerCase().includes(q))
        );
      });
    }
    rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const total = rows.length;
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const sliced = rows.slice((page - 1) * limit, page * limit);
    const allItems = Array.from(store.items.values());

    return {
      items: sliced.map((p) => ({
        portfolio: { ...p },
        itemCount: allItems.filter((i) => i.portfolioId === p.id).length,
        clientName: store.clients.get(p.clientId)?.fullName ?? null,
      })),
      total,
    };
  }

  async updatePortfolio(id: string, input: UpdatePortfolioRepoInput): Promise<PropertyPortfolio | null> {
    const store = getMemoryStore();
    const existing = store.portfolios.get(id);
    if (!existing) return null;
    if (input.clientId !== undefined && !store.clients.has(input.clientId)) {
      throw new PortfolioValidationError('Referenced client does not exist.');
    }
    const updated: PropertyPortfolio = {
      ...existing,
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
      ...(input.advisorIntroNote !== undefined ? { advisorIntroNote: input.advisorIntroNote } : {}),
      ...(input.status !== undefined ? { status: input.status as PortfolioStatus } : {}),
      ...(input.assignedStaffId !== undefined ? { assignedStaffId: input.assignedStaffId } : {}),
      ...(input.advisorNameOverride !== undefined ? { advisorNameOverride: input.advisorNameOverride } : {}),
      ...(input.advisorRoleOverride !== undefined ? { advisorRoleOverride: input.advisorRoleOverride } : {}),
      ...(input.advisorPhoneOverride !== undefined ? { advisorPhoneOverride: input.advisorPhoneOverride } : {}),
      ...(input.advisorWhatsappOverride !== undefined ? { advisorWhatsappOverride: input.advisorWhatsappOverride } : {}),
      ...(input.advisorEmailOverride !== undefined ? { advisorEmailOverride: input.advisorEmailOverride } : {}),
      ...(input.showComparisonMatrix !== undefined ? { showComparisonMatrix: input.showComparisonMatrix } : {}),
      ...(input.defaultShareExpiryDays !== undefined ? { defaultShareExpiryDays: input.defaultShareExpiryDays } : {}),
      ...(input.defaultBrochureExpiryDays !== undefined
        ? { defaultBrochureExpiryDays: input.defaultBrochureExpiryDays }
        : {}),
      ...(input.archivedAt !== undefined ? { archivedAt: input.archivedAt } : {}),
      updatedAt: new Date(),
    };
    store.portfolios.set(id, updated);
    return { ...updated };
  }

  async deleteDraftPortfolio(id: string): Promise<boolean> {
    return await withPortfolioMutex(id, () => {
      const store = getMemoryStore();
      const existing = store.portfolios.get(id);
      if (!existing) return false;
      if (existing.status !== 'DRAFT') {
        throw new PortfolioConflictError('Only DRAFT portfolios can be permanently deleted.');
      }
      const hasVersions = Array.from(store.versions.values()).some((v) => v.portfolioId === id);
      if (hasVersions || existing.latestVersionNumber > 0) {
        throw new PortfolioConflictError(
          'Portfolios with generated versions cannot be permanently deleted. Archive the portfolio instead.'
        );
      }
      for (const [itemId, item] of store.items.entries()) {
        if (item.portfolioId === id) {
          store.items.delete(itemId);
        }
      }
      store.portfolios.delete(id);
      return true;
    });
  }

  async listItemsByPortfolioId(portfolioId: string): Promise<PortfolioPropertyItem[]> {
    const items = Array.from(getMemoryStore().items.values())
      .filter((i) => i.portfolioId === portfolioId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
    return items.map((i) => ({ ...i }));
  }

  async findItemById(portfolioId: string, itemId: string): Promise<PortfolioPropertyItem | null> {
    const item = getMemoryStore().items.get(itemId);
    if (!item || item.portfolioId !== portfolioId) return null;
    return { ...item };
  }

  async addItem(input: AddPortfolioItemRepoInput): Promise<PortfolioPropertyItem> {
    return await withPortfolioMutex(input.portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(input.portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot add properties to an ARCHIVED portfolio.');
      }

      const existing = Array.from(store.items.values()).filter((i) => i.portfolioId === input.portfolioId);
      const isDup = existing.some((i) => {
        if (input.itemType === 'PROJECT') return i.projectId === input.projectId;
        if (input.itemType === 'RESALE_LISTING') return i.resaleListingId === input.resaleListingId;
        return i.rentalListingId === input.rentalListingId;
      });
      if (isDup) {
        throw new PortfolioConflictError('This property is already included in the portfolio.');
      }
      if (existing.length >= MAX_PORTFOLIO_ITEMS) {
        throw new PortfolioLimitExceededError();
      }

      const targetTier: PortfolioRecommendationTier | null =
        input.recommendationTier !== undefined
          ? input.recommendationTier
          : input.advisorRecommended
          ? 'BEST_MATCH'
          : null;

      const now = new Date();
      if (targetTier === 'BEST_MATCH') {
        const existingBest = existing.find(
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
          store.items.set(existingBest.id, {
            ...existingBest,
            recommendationTier: null,
            advisorRecommended: false,
            updatedAt: now,
          });
        }
      }

      const nextSortOrder =
        existing.length === 0 ? 0 : Math.max(...existing.map((i) => i.sortOrder)) + 1;
      const item: PortfolioPropertyItem = {
        id: crypto.randomUUID(),
        portfolioId: input.portfolioId,
        itemType: input.itemType,
        projectId: input.itemType === 'PROJECT' ? (input.projectId ?? null) : null,
        resaleListingId: input.itemType === 'RESALE_LISTING' ? (input.resaleListingId ?? null) : null,
        rentalListingId: input.itemType === 'RENTAL_LISTING' ? (input.rentalListingId ?? null) : null,
        projectConfigurationId: input.itemType === 'PROJECT' ? (input.projectConfigurationId ?? null) : null,
        sortOrder: nextSortOrder,
        advisorRecommended: targetTier !== null ? true : input.advisorRecommended,
        recommendationTier: targetTier,
        advisorNotes: input.advisorNotes ?? null,
        curatedMediaIds: input.curatedMediaIds ? [...input.curatedMediaIds] : null,
        includeBrochureLink: input.itemType === 'PROJECT' ? input.includeBrochureLink : false,
        priceOverrideAmount: input.priceOverrideAmount ?? null,
        priceOverrideLabel: input.priceOverrideLabel ?? null,
        priceOverrideNote: input.priceOverrideNote ?? null,
        priceOverrideByStaffId: input.priceOverrideByStaffId ?? null,
        priceOverrideAt: input.priceOverrideAt ? cloneDate(input.priceOverrideAt) : null,
        addedByStaffId: input.addedByStaffId ?? null,
        createdAt: now,
        updatedAt: now,
      };
      store.items.set(item.id, item);
      portfolio.updatedAt = now;
      return { ...item };
    });
  }

  async updateItem(
    portfolioId: string,
    itemId: string,
    input: UpdatePortfolioItemRepoInput
  ): Promise<PortfolioPropertyItem | null> {
    return await withPortfolioMutex(portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot modify properties in an ARCHIVED portfolio.');
      }
      const existing = store.items.get(itemId);
      if (!existing || existing.portfolioId !== portfolioId) return null;

      if (existing.itemType !== 'PROJECT') {
        if (input.projectConfigurationId) {
          throw new PortfolioValidationError('projectConfigurationId is only permitted for PROJECT items.');
        }
        if (input.includeBrochureLink === true) {
          throw new PortfolioValidationError('Brochure access links are only permitted for PROJECT items.');
        }
      }

      const now = new Date();
      let nextTier = existing.recommendationTier;
      let nextAdvisorRecommended = existing.advisorRecommended;

      if (input.recommendationTier !== undefined) {
        if (input.recommendationTier === 'BEST_MATCH') {
          const conflictingBest = Array.from(store.items.values()).find(
            (i) =>
              i.portfolioId === portfolioId &&
              i.id !== itemId &&
              (i.recommendationTier === 'BEST_MATCH' || (i.recommendationTier === null && i.advisorRecommended))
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
            store.items.set(conflictingBest.id, {
              ...conflictingBest,
              recommendationTier: null,
              advisorRecommended: false,
              updatedAt: now,
            });
          }
        }
        nextTier = input.recommendationTier;
        nextAdvisorRecommended = input.recommendationTier !== null;
      } else if (input.advisorRecommended !== undefined) {
        nextAdvisorRecommended = input.advisorRecommended;
      }

      const updated: PortfolioPropertyItem = {
        ...existing,
        ...(input.projectConfigurationId !== undefined
          ? { projectConfigurationId: existing.itemType === 'PROJECT' ? input.projectConfigurationId : null }
          : {}),
        advisorRecommended: nextAdvisorRecommended,
        recommendationTier: nextTier,
        ...(input.advisorNotes !== undefined ? { advisorNotes: input.advisorNotes } : {}),
        ...(input.curatedMediaIds !== undefined ? { curatedMediaIds: input.curatedMediaIds } : {}),
        ...(input.includeBrochureLink !== undefined
          ? { includeBrochureLink: existing.itemType === 'PROJECT' ? input.includeBrochureLink : false }
          : {}),
        ...(input.priceOverrideAmount !== undefined ? { priceOverrideAmount: input.priceOverrideAmount } : {}),
        ...(input.priceOverrideLabel !== undefined ? { priceOverrideLabel: input.priceOverrideLabel } : {}),
        ...(input.priceOverrideNote !== undefined ? { priceOverrideNote: input.priceOverrideNote } : {}),
        ...(input.priceOverrideByStaffId !== undefined ? { priceOverrideByStaffId: input.priceOverrideByStaffId } : {}),
        ...(input.priceOverrideAt !== undefined ? { priceOverrideAt: input.priceOverrideAt } : {}),
        updatedAt: now,
      };
      store.items.set(itemId, updated);
      portfolio.updatedAt = now;
      return { ...updated };
    });
  }

  async reorderItems(portfolioId: string, orderedItemIds: string[]): Promise<PortfolioPropertyItem[]> {
    return await withPortfolioMutex(portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot reorder properties in an ARCHIVED portfolio.');
      }
      const existing = Array.from(store.items.values()).filter((i) => i.portfolioId === portfolioId);
      if (existing.length !== orderedItemIds.length) {
        throw new PortfolioValidationError(`Reorder payload must include all ${existing.length} portfolio items.`);
      }
      const existingIds = new Set(existing.map((i) => i.id));
      for (const id of orderedItemIds) {
        if (!existingIds.has(id)) {
          throw new PortfolioValidationError(`Item '${id}' does not belong to portfolio '${portfolioId}'.`);
        }
      }

      const now = new Date();
      orderedItemIds.forEach((id, idx) => {
        const item = store.items.get(id)!;
        store.items.set(id, { ...item, sortOrder: idx, updatedAt: now });
      });
      portfolio.updatedAt = now;

      return orderedItemIds.map((id) => ({ ...store.items.get(id)! }));
    });
  }

  async removeItem(portfolioId: string, itemId: string): Promise<boolean> {
    return await withPortfolioMutex(portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot remove properties from an ARCHIVED portfolio.');
      }
      const existing = store.items.get(itemId);
      if (!existing || existing.portfolioId !== portfolioId) return false;
      store.items.delete(itemId);

      const remaining = Array.from(store.items.values())
        .filter((i) => i.portfolioId === portfolioId)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());

      const now = new Date();
      remaining.forEach((item, idx) => {
        store.items.set(item.id, { ...item, sortOrder: idx, updatedAt: now });
      });
      portfolio.updatedAt = now;
      return true;
    });
  }

  async createPreparedVersion(input: CreatePreparedVersionRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }> {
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

    return await withPortfolioMutex(input.portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(input.portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot prepare a version for an ARCHIVED portfolio.');
      }

      const existingVersions = Array.from(store.versions.values()).filter(
        (v) => v.portfolioId === input.portfolioId
      );
      const activeGenerating = existingVersions.find((v) => v.versionStatus === 'GENERATING');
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

      const now = new Date();
      for (const prev of existingVersions) {
        if (prev.versionStatus === 'READY') {
          store.versions.set(prev.id, {
            ...prev,
            versionStatus: 'SUPERSEDED',
            supersededAt: now,
            updatedAt: now,
          });
        }
      }

      const maxVer = existingVersions.reduce((acc, v) => Math.max(acc, v.versionNumber), 0);
      const nextVersionNumber = Math.max(portfolio.latestVersionNumber, maxVer) + 1;
      const version: PortfolioVersion = {
        id: crypto.randomUUID(),
        portfolioId: input.portfolioId,
        versionNumber: nextVersionNumber,
        versionStatus: 'READY',
        itemCount: input.items.length,
        portfolioHeaderSnapshot: structuredClone(input.portfolioHeaderSnapshot),
        comparisonMatrixSnapshot: input.comparisonMatrixSnapshot
          ? structuredClone(input.comparisonMatrixSnapshot)
          : null,
        pdfStorageProvider: null,
        pdfStorageKey: null,
        pdfFilename: null,
        pdfFileSizeBytes: null,
        pdfPageCount: null,
        pdfChecksumSha256: null,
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
        createdAt: now,
        updatedAt: now,
      };
      store.versions.set(version.id, version);

      const snapshots: PortfolioVersionItemSnapshot[] = input.items.map((item) => {
        const snap: PortfolioVersionItemSnapshot = {
          id: crypto.randomUUID(),
          versionId: version.id,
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
          displayedPriceAmount: item.displayedPriceAmount,
          isPriceOverride: item.isPriceOverride,
          priceOverrideNote: item.priceOverrideNote,
          canonicalPublicUrl: item.canonicalPublicUrl,
          snapshotData: structuredClone(item.snapshotData),
          createdAt: now,
        };
        store.versionItems.set(snap.id, snap);
        return snap;
      });

      portfolio.latestVersionNumber = nextVersionNumber;
      portfolio.lastGeneratedAt = now;
      if (portfolio.status === 'DRAFT') {
        portfolio.status = 'READY';
      }
      portfolio.updatedAt = now;

      return { version: { ...version }, items: snapshots.map((s) => ({ ...s })) };
    });
  }

  async initiateVersionGeneration(input: InitiateVersionGenerationRepoInput): Promise<{
    version: PortfolioVersion;
    items: PortfolioVersionItemSnapshot[];
  }> {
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

    return await withPortfolioMutex(input.portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(input.portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
      }
      if (portfolio.status === 'ARCHIVED') {
        throw new PortfolioConflictError('Cannot generate a version for an ARCHIVED portfolio.');
      }

      const existingVersions = Array.from(store.versions.values()).filter(
        (v) => v.portfolioId === input.portfolioId
      );
      const activeGenerating = existingVersions.find((v) => v.versionStatus === 'GENERATING');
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

      const startedAt = input.generationStartedAt ? cloneDate(input.generationStartedAt) : new Date();
      const maxVer = existingVersions.reduce((acc, v) => Math.max(acc, v.versionNumber), 0);
      const nextVersionNumber = Math.max(portfolio.latestVersionNumber, maxVer) + 1;

      const version: PortfolioVersion = {
        id: crypto.randomUUID(),
        portfolioId: input.portfolioId,
        versionNumber: nextVersionNumber,
        versionStatus: 'GENERATING',
        itemCount: input.items.length,
        portfolioHeaderSnapshot: structuredClone(input.portfolioHeaderSnapshot),
        comparisonMatrixSnapshot: input.comparisonMatrixSnapshot
          ? structuredClone(input.comparisonMatrixSnapshot)
          : null,
        pdfStorageProvider: null,
        pdfStorageKey: null,
        pdfFilename: null,
        pdfFileSizeBytes: null,
        pdfPageCount: null,
        pdfChecksumSha256: null,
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
        createdAt: startedAt,
        updatedAt: startedAt,
      };
      store.versions.set(version.id, version);

      const snapshots: PortfolioVersionItemSnapshot[] = input.items.map((item) => {
        const snap: PortfolioVersionItemSnapshot = {
          id: crypto.randomUUID(),
          versionId: version.id,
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
          displayedPriceAmount: item.displayedPriceAmount,
          isPriceOverride: item.isPriceOverride,
          priceOverrideNote: item.priceOverrideNote,
          canonicalPublicUrl: item.canonicalPublicUrl,
          snapshotData: structuredClone(item.snapshotData),
          createdAt: startedAt,
        };
        store.versionItems.set(snap.id, snap);
        return snap;
      });

      return { version: { ...version }, items: snapshots.map((s) => ({ ...s })) };
    });
  }

  async markVersionReady(input: MarkVersionReadyRepoInput): Promise<PortfolioVersion> {
    validateReadyVersionPrerequisites(input);
    return await withPortfolioMutex(input.portfolioId, () => {
      const store = getMemoryStore();
      const portfolio = store.portfolios.get(input.portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${input.portfolioId}' not found.`);
      }
      const existing = store.versions.get(input.versionId);
      if (!existing || existing.portfolioId !== input.portfolioId) {
        throw new PortfolioNotFoundError(`Portfolio version '${input.versionId}' not found.`);
      }

      assertValidPortfolioVersionTransition(existing.versionStatus, 'READY');

      const rawCompletedAt = input.completedAt ? cloneDate(input.completedAt) : new Date();
      const completedAt =
        existing.generationStartedAt && rawCompletedAt < existing.generationStartedAt
          ? cloneDate(existing.generationStartedAt)
          : rawCompletedAt;

      for (const ver of store.versions.values()) {
        if (
          ver.portfolioId === input.portfolioId &&
          ver.id !== input.versionId &&
          ver.versionStatus === 'READY'
        ) {
          store.versions.set(ver.id, {
            ...ver,
            versionStatus: 'SUPERSEDED',
            supersededAt: completedAt,
            updatedAt: completedAt,
          });
        }
      }

      const updated: PortfolioVersion = {
        ...existing,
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
      };
      store.versions.set(updated.id, updated);

      portfolio.latestVersionNumber = Math.max(portfolio.latestVersionNumber, updated.versionNumber);
      portfolio.lastGeneratedAt = completedAt;
      if (portfolio.status === 'DRAFT') {
        portfolio.status = 'READY';
      }
      portfolio.updatedAt = completedAt;

      return { ...updated };
    });
  }

  async markVersionFailed(input: MarkVersionFailedRepoInput): Promise<PortfolioVersion> {
    const safeReason = sanitizeVersionFailureReason(input.failureReason);
    return await withPortfolioMutex(input.portfolioId, () => {
      const store = getMemoryStore();
      const existing = store.versions.get(input.versionId);
      if (!existing || existing.portfolioId !== input.portfolioId) {
        throw new PortfolioNotFoundError(`Portfolio version '${input.versionId}' not found.`);
      }

      assertValidPortfolioVersionTransition(existing.versionStatus, 'FAILED');

      if (input.expectedUpdatedAt) {
        const actualMs = (existing.updatedAt ?? existing.createdAt).getTime();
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

      const rawCompletedAt = input.completedAt ? cloneDate(input.completedAt) : new Date();
      const completedAt =
        existing.generationStartedAt && rawCompletedAt < existing.generationStartedAt
          ? cloneDate(existing.generationStartedAt)
          : rawCompletedAt;

      const updated: PortfolioVersion = {
        ...existing,
        versionStatus: 'FAILED',
        failureReason: safeReason,
        generationCompletedAt: completedAt,
        updatedAt: completedAt,
      };
      store.versions.set(updated.id, updated);
      return { ...updated };
    });
  }

  async listVersionsByPortfolioId(portfolioId: string): Promise<PortfolioVersion[]> {
    return Array.from(getMemoryStore().versions.values())
      .filter((v) => v.portfolioId === portfolioId)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((v) => ({ ...v }));
  }

  async findVersionById(
    portfolioId: string,
    versionId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const store = getMemoryStore();
    const version = store.versions.get(versionId);
    if (!version || version.portfolioId !== portfolioId) return null;
    const items = Array.from(store.versionItems.values())
      .filter((s) => s.versionId === versionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      version: structuredClone(version),
      items: items.map((s) => structuredClone(s)),
    };
  }

  async findLatestVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const versions = await this.listVersionsByPortfolioId(portfolioId);
    if (versions.length === 0) return null;
    return this.findVersionById(portfolioId, versions[0].id);
  }

  async findLatestReadyVersionByPortfolioId(
    portfolioId: string
  ): Promise<{ version: PortfolioVersion; items: PortfolioVersionItemSnapshot[] } | null> {
    const readyVersions = Array.from(getMemoryStore().versions.values())
      .filter((v) => v.portfolioId === portfolioId && v.versionStatus === 'READY')
      .sort((a, b) => b.versionNumber - a.versionNumber);
    if (readyVersions.length === 0) return null;
    return this.findVersionById(portfolioId, readyVersions[0].id);
  }

  async findActiveGeneratingVersionByPortfolioId(portfolioId: string): Promise<PortfolioVersion | null> {
    const active = Array.from(getMemoryStore().versions.values())
      .filter((v) => v.portfolioId === portfolioId && v.versionStatus === 'GENERATING')
      .sort((a, b) => b.versionNumber - a.versionNumber)[0];
    return active ? { ...active } : null;
  }

  async touchVersionGenerationHeartbeat(
    portfolioId: string,
    versionId: string
  ): Promise<PortfolioVersion | null> {
    return await withPortfolioMutex(portfolioId, () => {
      const store = getMemoryStore();
      const existing = store.versions.get(versionId);
      if (!existing || existing.portfolioId !== portfolioId || existing.versionStatus !== 'GENERATING') {
        return null;
      }
      const updated: PortfolioVersion = {
        ...existing,
        updatedAt: new Date(),
      };
      store.versions.set(versionId, updated);
      return { ...updated };
    });
  }

  async listStaleGeneratingVersions(staleBefore: Date): Promise<PortfolioVersion[]> {
    const cutoff = staleBefore.getTime();
    return Array.from(getMemoryStore().versions.values())
      .filter((v) => v.versionStatus === 'GENERATING' && (v.updatedAt ?? v.createdAt).getTime() < cutoff)
      .sort(
        (a, b) =>
          (a.generationStartedAt?.getTime() ?? a.createdAt.getTime()) -
          (b.generationStartedAt?.getTime() ?? b.createdAt.getTime())
      )
      .map((v) => ({ ...v }));
  }

  async createSharingEvent(input: CreateSharingEventRepoInput): Promise<PortfolioSharingEvent> {
    const store = getMemoryStore();
    const now = new Date();
    const event: PortfolioSharingEvent = {
      id: crypto.randomUUID(),
      portfolioId: input.portfolioId,
      versionId: input.versionId,
      shareChannel: input.shareChannel,
      recipientName: input.recipientName ?? null,
      recipientPhone: input.recipientPhone ?? null,
      shareTokenHash: input.shareTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokedByStaffId: null,
      deliveryStatus: input.deliveryStatus ?? 'PREPARED',
      accessCount: 0,
      lastAccessedAt: null,
      sharedByStaffId: input.sharedByStaffId ?? null,
      metadata: input.metadata ?? null,
      createdAt: now,
    };
    store.sharingEvents.set(event.id, event);
    return { ...event };
  }

  async listSharingEventsByPortfolioId(portfolioId: string): Promise<PortfolioSharingEvent[]> {
    return Array.from(getMemoryStore().sharingEvents.values())
      .filter((e) => e.portfolioId === portfolioId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((e) => ({ ...e }));
  }

  async revokeSharingEvent(eventId: string, revokedByStaffId: string | null): Promise<PortfolioSharingEvent | null> {
    const store = getMemoryStore();
    const existing = store.sharingEvents.get(eventId);
    if (!existing) return null;
    const updated: PortfolioSharingEvent = {
      ...existing,
      revokedAt: new Date(),
      revokedByStaffId,
      deliveryStatus: 'REVOKED',
    };
    store.sharingEvents.set(eventId, updated);
    return { ...updated };
  }

  async listAccessiblePortfolioRefs(scopedStaffId?: string | null): Promise<
    Array<{ id: string; portfolioCode: string; title: string; clientId: string; clientName: string | null }>
  > {
    const store = getMemoryStore();
    let rows = Array.from(store.portfolios.values());
    if (scopedStaffId) {
      rows = rows.filter(
        (p) => p.ownerStaffId === scopedStaffId || p.assignedStaffId === scopedStaffId
      );
    }
    rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return rows.map((p) => ({
      id: p.id,
      portfolioCode: p.portfolioCode,
      title: p.title,
      clientId: p.clientId,
      clientName: store.clients.get(p.clientId)?.fullName ?? null,
    }));
  }

  async listAccessibleClientRefs(
    scopedStaffId?: string | null
  ): Promise<Array<{ id: string; fullName: string }>> {
    let rows = Array.from(getMemoryStore().clients.values());
    if (scopedStaffId) {
      rows = rows.filter(
        (c) => c.assignedStaffId === scopedStaffId || c.createdByStaffId === scopedStaffId
      );
    }
    rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return rows.map((c) => ({ id: c.id, fullName: c.fullName }));
  }

  async getPortfolioMetrics(scopedStaffId?: string | null): Promise<PortfolioMetricsDto> {
    const store = getMemoryStore();
    let portfolios = Array.from(store.portfolios.values());
    let clients = Array.from(store.clients.values());
    if (scopedStaffId) {
      portfolios = portfolios.filter(
        (p) => p.ownerStaffId === scopedStaffId || p.assignedStaffId === scopedStaffId
      );
      clients = clients.filter(
        (c) => c.assignedStaffId === scopedStaffId || c.createdByStaffId === scopedStaffId
      );
    }
    const portfolioIdSet = new Set(portfolios.map((p) => p.id));
    const versionCount = Array.from(store.versions.values()).filter((v) =>
      portfolioIdSet.has(v.portfolioId)
    ).length;
    const sharingEventCount = Array.from(store.sharingEvents.values()).filter((e) =>
      portfolioIdSet.has(e.portfolioId)
    ).length;

    return {
      totalPortfolios: portfolios.length,
      draftCount: portfolios.filter((p) => p.status === 'DRAFT').length,
      readyCount: portfolios.filter((p) => p.status === 'READY').length,
      sharedCount: portfolios.filter((p) => p.status === 'SHARED').length,
      archivedCount: portfolios.filter((p) => p.status === 'ARCHIVED').length,
      activeClientCount: clients.length,
      versionCount,
      sharingEventCount,
    };
  }

  async listVersionsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioVersion[]> {
    const idSet = new Set(portfolioIds.filter(Boolean));
    if (idSet.size === 0) return [];
    return Array.from(getMemoryStore().versions.values())
      .filter((v) => idSet.has(v.portfolioId))
      .sort((a, b) => b.generatedAt.getTime() - a.generatedAt.getTime() || b.versionNumber - a.versionNumber)
      .map((v) => ({ ...v }));
  }

  async listSharingEventsByPortfolioIds(portfolioIds: string[]): Promise<PortfolioSharingEvent[]> {
    const idSet = new Set(portfolioIds.filter(Boolean));
    if (idSet.size === 0) return [];
    return Array.from(getMemoryStore().sharingEvents.values())
      .filter((e) => idSet.has(e.portfolioId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((e) => ({ ...e }));
  }

  async listPortfolioAuditSummaries(params: {
    portfolioIds: string[];
    clientIds: string[];
    limit?: number;
  }): Promise<PortfolioAuditSummaryRecord[]> {
    const portfolioSet = new Set(params.portfolioIds.filter(Boolean));
    const clientSet = new Set(params.clientIds.filter(Boolean));
    if (portfolioSet.size === 0 && clientSet.size === 0) return [];

    const resourceTypes = [
      'PROPERTY_PORTFOLIO',
      'PORTFOLIO_CLIENT',
      'PORTFOLIO_ITEM',
      'PORTFOLIO_VERSION',
      'PORTFOLIO_SHARE',
    ];
    const batches = await Promise.all(
      resourceTypes.map((rt) => auditService.list({ resourceType: rt, page: 1, pageSize: 200 }))
    );

    const summaries: PortfolioAuditSummaryRecord[] = [];
    for (const batch of batches) {
      for (const row of batch.items) {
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

        const matchesPortfolio =
          row.resourceType === 'PROPERTY_PORTFOLIO'
            ? Boolean(row.resourceId && portfolioSet.has(row.resourceId))
            : row.resourceType !== 'PORTFOLIO_CLIENT' &&
              Boolean(portfolioIdHint && portfolioSet.has(portfolioIdHint));
        const matchesClient =
          row.resourceType === 'PORTFOLIO_CLIENT' &&
          Boolean(row.resourceId && clientSet.has(row.resourceId));

        if (!matchesPortfolio && !matchesClient) continue;

        summaries.push({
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
        });
      }
    }

    summaries.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    const maxRows = Math.min(500, Math.max(1, params.limit ?? 300));
    return summaries.slice(0, maxRows);
  }
}

export class GuardedPortfolioRepository implements PortfolioRepository {
  private readonly postgresRepo = new PortfolioRepositoryPostgres(getDb);
  private readonly memoryRepo = new InMemoryPortfolioRepository();

  private resolveDelegate(): PortfolioRepository {
    const backend = resolveGuardedPersistenceBackend({
      domain: 'Portfolio',
      allowTestMemoryPersistence: getAllowTestMemoryPersistence(),
      dbResolver: getDb,
    });
    return backend.mode === 'postgres' ? this.postgresRepo : this.memoryRepo;
  }

  createClient(input: CreatePortfolioClientRepoInput) {
    return this.resolveDelegate().createClient(input);
  }
  findClientById(id: string) {
    return this.resolveDelegate().findClientById(id);
  }
  listClients(filter?: ListPortfolioClientsRepoFilter) {
    return this.resolveDelegate().listClients(filter);
  }
  updateClient(id: string, input: UpdatePortfolioClientRepoInput) {
    return this.resolveDelegate().updateClient(id, input);
  }
  countPortfoliosByClientIds(clientIds: string[]) {
    return this.resolveDelegate().countPortfoliosByClientIds(clientIds);
  }
  createPortfolio(input: CreatePortfolioRepoInput) {
    return this.resolveDelegate().createPortfolio(input);
  }
  findPortfolioById(id: string) {
    return this.resolveDelegate().findPortfolioById(id);
  }
  listPortfolios(filter?: ListPortfoliosRepoFilter) {
    return this.resolveDelegate().listPortfolios(filter);
  }
  listAccessiblePortfolioRefs(scopedStaffId?: string | null) {
    return this.resolveDelegate().listAccessiblePortfolioRefs(scopedStaffId);
  }
  listAccessibleClientRefs(scopedStaffId?: string | null) {
    return this.resolveDelegate().listAccessibleClientRefs(scopedStaffId);
  }
  getPortfolioMetrics(scopedStaffId?: string | null) {
    return this.resolveDelegate().getPortfolioMetrics(scopedStaffId);
  }
  updatePortfolio(id: string, input: UpdatePortfolioRepoInput) {
    return this.resolveDelegate().updatePortfolio(id, input);
  }
  deleteDraftPortfolio(id: string) {
    return this.resolveDelegate().deleteDraftPortfolio(id);
  }
  listItemsByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().listItemsByPortfolioId(portfolioId);
  }
  findItemById(portfolioId: string, itemId: string) {
    return this.resolveDelegate().findItemById(portfolioId, itemId);
  }
  addItem(input: AddPortfolioItemRepoInput) {
    return this.resolveDelegate().addItem(input);
  }
  updateItem(portfolioId: string, itemId: string, input: UpdatePortfolioItemRepoInput) {
    return this.resolveDelegate().updateItem(portfolioId, itemId, input);
  }
  reorderItems(portfolioId: string, orderedItemIds: string[]) {
    return this.resolveDelegate().reorderItems(portfolioId, orderedItemIds);
  }
  removeItem(portfolioId: string, itemId: string) {
    return this.resolveDelegate().removeItem(portfolioId, itemId);
  }
  createPreparedVersion(input: CreatePreparedVersionRepoInput) {
    return this.resolveDelegate().createPreparedVersion(input);
  }
  initiateVersionGeneration(input: InitiateVersionGenerationRepoInput) {
    return this.resolveDelegate().initiateVersionGeneration(input);
  }
  markVersionReady(input: MarkVersionReadyRepoInput) {
    return this.resolveDelegate().markVersionReady(input);
  }
  markVersionFailed(input: MarkVersionFailedRepoInput) {
    return this.resolveDelegate().markVersionFailed(input);
  }
  listVersionsByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().listVersionsByPortfolioId(portfolioId);
  }
  listVersionsByPortfolioIds(portfolioIds: string[]) {
    return this.resolveDelegate().listVersionsByPortfolioIds(portfolioIds);
  }
  findVersionById(portfolioId: string, versionId: string) {
    return this.resolveDelegate().findVersionById(portfolioId, versionId);
  }
  findLatestVersionByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().findLatestVersionByPortfolioId(portfolioId);
  }
  findLatestReadyVersionByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().findLatestReadyVersionByPortfolioId(portfolioId);
  }
  findActiveGeneratingVersionByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().findActiveGeneratingVersionByPortfolioId(portfolioId);
  }
  touchVersionGenerationHeartbeat(portfolioId: string, versionId: string) {
    return this.resolveDelegate().touchVersionGenerationHeartbeat(portfolioId, versionId);
  }
  listStaleGeneratingVersions(staleBefore: Date) {
    return this.resolveDelegate().listStaleGeneratingVersions(staleBefore);
  }
  createSharingEvent(input: CreateSharingEventRepoInput) {
    return this.resolveDelegate().createSharingEvent(input);
  }
  listSharingEventsByPortfolioId(portfolioId: string) {
    return this.resolveDelegate().listSharingEventsByPortfolioId(portfolioId);
  }
  listSharingEventsByPortfolioIds(portfolioIds: string[]) {
    return this.resolveDelegate().listSharingEventsByPortfolioIds(portfolioIds);
  }
  revokeSharingEvent(eventId: string, revokedByStaffId: string | null) {
    return this.resolveDelegate().revokeSharingEvent(eventId, revokedByStaffId);
  }
  listPortfolioAuditSummaries(params: { portfolioIds: string[]; clientIds: string[]; limit?: number }) {
    return this.resolveDelegate().listPortfolioAuditSummaries(params);
  }
}

export const portfolioRepository: PortfolioRepository = new GuardedPortfolioRepository();
