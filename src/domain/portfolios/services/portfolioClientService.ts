import { auditService } from '../../audit/auditService';
import { customerRepository } from '../../customer/repositories';
import { checkRecordOwnershipAccess } from '../../enquiry/crmAccessControl';
import { enquiryRepository } from '../../enquiry/repositories/enquiryRepository';
import { type PortfolioClientDto, toPortfolioClientDto } from '../dto/portfolioDto';
import {
  type PortfolioClient,
  PortfolioForbiddenError,
  PortfolioNotFoundError,
  type PortfolioTransactionIntent,
  PortfolioValidationError,
} from '../entities/portfolioEntities';
import {
  portfolioRepository,
  type PortfolioRepository,
} from '../repositories/portfolioRepository';
import {
  createPortfolioClientSchema,
  isPortfolioUuid,
  updatePortfolioClientSchema,
} from '../validation/portfolioValidation';
import {
  assertPortfolioClientOwnershipAccess,
  type PortfolioActorContext,
  resolvePortfolioAssigneeStaffId,
  resolveScopedPortfolioStaffFilter,
} from './portfolioAccessControl';
import { resolveStaffDisplayNameMap } from './portfolioStaffResolver';

export interface ListClientsOptions {
  assignedStaffId?: string;
  customerId?: string;
  search?: string;
  intent?: PortfolioTransactionIntent;
  page?: number;
  limit?: number;
}

export class PortfolioClientService {
  constructor(private readonly repo: PortfolioRepository = portfolioRepository) {}

  async createClient(
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioClientDto> {
    const parsed = createPortfolioClientSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio client payload.');
    }
    const data = parsed.data;

    if (data.customerId) {
      const customer = await customerRepository.findById(data.customerId);
      if (!customer) {
        throw new PortfolioValidationError(`Referenced customer '${data.customerId}' does not exist.`);
      }
    }

    if (data.sourceEnquiryId) {
      const enquiry = await enquiryRepository.findById(data.sourceEnquiryId);
      if (!enquiry) {
        throw new PortfolioValidationError(`Referenced enquiry '${data.sourceEnquiryId}' does not exist.`);
      }
      const enquiryAccess = checkRecordOwnershipAccess(
        { role: actor.role, staff: actor.staff },
        enquiry,
        'enquiry'
      );
      if (!enquiryAccess.allowed) {
        throw new PortfolioForbiddenError('You are not authorized to link the selected enquiry.');
      }
    }

    const assignedStaffId = await resolvePortfolioAssigneeStaffId(actor, data.assignedStaffId, true);

    const created = await this.repo.createClient({
      customerId: data.customerId ?? null,
      sourceEnquiryId: data.sourceEnquiryId ?? null,
      fullName: data.fullName,
      email: data.email ?? null,
      phone: data.phone ?? null,
      whatsappNumber: data.whatsappNumber ?? null,
      city: data.city ?? null,
      requirementSummary: data.requirementSummary ?? null,
      budgetMin: data.budgetMin ?? null,
      budgetMax: data.budgetMax ?? null,
      preferredBedrooms: data.preferredBedrooms ?? null,
      preferredLocations: data.preferredLocations ?? null,
      preferredPropertyTypes: data.preferredPropertyTypes ?? null,
      transactionIntent: data.transactionIntent,
      notes: data.notes ?? null,
      assignedStaffId,
      createdByStaffId: actor.staff.id,
    });

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_CLIENT_CREATED',
        resourceType: 'PORTFOLIO_CLIENT',
        resourceId: created.id,
        resourceLabel: created.fullName,
        after: {
          id: created.id,
          transactionIntent: created.transactionIntent,
          assignedStaffId: created.assignedStaffId,
        },
        success: true,
      }
    );

    const staffNames = await resolveStaffDisplayNameMap([
      created.assignedStaffId,
      created.createdByStaffId,
    ]);

    return toPortfolioClientDto(created, {
      assignedStaffName: created.assignedStaffId ? staffNames.get(created.assignedStaffId) ?? null : null,
      createdByStaffName: created.createdByStaffId ? staffNames.get(created.createdByStaffId) ?? null : null,
      portfolioCount: 0,
    });
  }

  async getClientById(id: string, actor: PortfolioActorContext): Promise<PortfolioClientDto> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio client ID format.');
    }
    const client = await this.repo.findClientById(id);
    if (!client) {
      throw new PortfolioNotFoundError(`Portfolio client '${id}' not found.`);
    }
    assertPortfolioClientOwnershipAccess(actor, client);
    const [counts, staffNames] = await Promise.all([
      this.repo.countPortfoliosByClientIds([client.id]),
      resolveStaffDisplayNameMap([client.assignedStaffId, client.createdByStaffId]),
    ]);
    return toPortfolioClientDto(client, {
      assignedStaffName: client.assignedStaffId ? staffNames.get(client.assignedStaffId) ?? null : null,
      createdByStaffName: client.createdByStaffId ? staffNames.get(client.createdByStaffId) ?? null : null,
      portfolioCount: counts[client.id] ?? 0,
    });
  }

  async getClientEntityForPortfolio(id: string, actor: PortfolioActorContext): Promise<PortfolioClient> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio client ID format.');
    }
    const client = await this.repo.findClientById(id);
    if (!client) {
      throw new PortfolioNotFoundError(`Portfolio client '${id}' not found.`);
    }
    assertPortfolioClientOwnershipAccess(actor, client);
    return client;
  }

  async listClients(
    options: ListClientsOptions,
    actor: PortfolioActorContext
  ): Promise<{ items: PortfolioClientDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const scopedStaffId = resolveScopedPortfolioStaffFilter(actor, options.assignedStaffId);

    const res = await this.repo.listClients({
      scopedStaffId,
      customerId: options.customerId?.trim() || undefined,
      search: options.search,
      intent: options.intent,
      page,
      limit,
    });

    const clientIds = res.items.map((c) => c.id);
    const staffIds = res.items.flatMap((c) => [c.assignedStaffId, c.createdByStaffId]);
    const [counts, staffNames] = await Promise.all([
      this.repo.countPortfoliosByClientIds(clientIds),
      resolveStaffDisplayNameMap(staffIds),
    ]);

    return {
      items: res.items.map((c) =>
        toPortfolioClientDto(c, {
          assignedStaffName: c.assignedStaffId ? staffNames.get(c.assignedStaffId) ?? null : null,
          createdByStaffName: c.createdByStaffId ? staffNames.get(c.createdByStaffId) ?? null : null,
          portfolioCount: counts[c.id] ?? 0,
        })
      ),
      total: res.total,
      page,
      limit,
    };
  }

  async updateClient(
    id: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioClientDto> {
    if (!isPortfolioUuid(id)) {
      throw new PortfolioValidationError('Invalid portfolio client ID format.');
    }

    const existing = await this.repo.findClientById(id);
    if (!existing) {
      throw new PortfolioNotFoundError(`Portfolio client '${id}' not found.`);
    }
    assertPortfolioClientOwnershipAccess(actor, existing);

    const parsed = updatePortfolioClientSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new PortfolioValidationError(parsed.error.issues[0]?.message || 'Invalid portfolio client update payload.');
    }
    const data = parsed.data;

    const mergedBudgetMin = data.budgetMin !== undefined ? data.budgetMin : existing.budgetMin;
    const mergedBudgetMax = data.budgetMax !== undefined ? data.budgetMax : existing.budgetMax;
    if (
      mergedBudgetMin !== null &&
      mergedBudgetMin !== undefined &&
      mergedBudgetMax !== null &&
      mergedBudgetMax !== undefined &&
      mergedBudgetMax < mergedBudgetMin
    ) {
      throw new PortfolioValidationError('budgetMax must be greater than or equal to budgetMin.');
    }

    if (data.customerId) {
      const customer = await customerRepository.findById(data.customerId);
      if (!customer) {
        throw new PortfolioValidationError(`Referenced customer '${data.customerId}' does not exist.`);
      }
    }

    if (data.sourceEnquiryId) {
      const enquiry = await enquiryRepository.findById(data.sourceEnquiryId);
      if (!enquiry) {
        throw new PortfolioValidationError(`Referenced enquiry '${data.sourceEnquiryId}' does not exist.`);
      }
      const enquiryAccess = checkRecordOwnershipAccess(
        { role: actor.role, staff: actor.staff },
        enquiry,
        'enquiry'
      );
      if (!enquiryAccess.allowed) {
        throw new PortfolioForbiddenError('You are not authorized to link the selected enquiry.');
      }
    }

    const assignedStaffId =
      data.assignedStaffId !== undefined
        ? await resolvePortfolioAssigneeStaffId(actor, data.assignedStaffId, false)
        : undefined;

    const updated = await this.repo.updateClient(id, {
      ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
      ...(data.sourceEnquiryId !== undefined ? { sourceEnquiryId: data.sourceEnquiryId } : {}),
      ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
      ...(data.whatsappNumber !== undefined ? { whatsappNumber: data.whatsappNumber } : {}),
      ...(data.city !== undefined ? { city: data.city } : {}),
      ...(data.requirementSummary !== undefined ? { requirementSummary: data.requirementSummary } : {}),
      ...(data.budgetMin !== undefined ? { budgetMin: data.budgetMin } : {}),
      ...(data.budgetMax !== undefined ? { budgetMax: data.budgetMax } : {}),
      ...(data.preferredBedrooms !== undefined ? { preferredBedrooms: data.preferredBedrooms } : {}),
      ...(data.preferredLocations !== undefined ? { preferredLocations: data.preferredLocations } : {}),
      ...(data.preferredPropertyTypes !== undefined ? { preferredPropertyTypes: data.preferredPropertyTypes } : {}),
      ...(data.transactionIntent !== undefined ? { transactionIntent: data.transactionIntent } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(assignedStaffId !== undefined ? { assignedStaffId } : {}),
    });

    if (!updated) {
      throw new PortfolioNotFoundError(`Portfolio client '${id}' not found.`);
    }

    await auditService.record(
      req ?? null,
      { id: actor.staff.id, role: actor.role },
      {
        action: 'PORTFOLIO_CLIENT_UPDATED',
        resourceType: 'PORTFOLIO_CLIENT',
        resourceId: updated.id,
        resourceLabel: updated.fullName,
        before: {
          transactionIntent: existing.transactionIntent,
          assignedStaffId: existing.assignedStaffId,
        },
        after: {
          transactionIntent: updated.transactionIntent,
          assignedStaffId: updated.assignedStaffId,
        },
        success: true,
      }
    );

    const [counts, staffNames] = await Promise.all([
      this.repo.countPortfoliosByClientIds([updated.id]),
      resolveStaffDisplayNameMap([updated.assignedStaffId, updated.createdByStaffId]),
    ]);

    return toPortfolioClientDto(updated, {
      assignedStaffName: updated.assignedStaffId ? staffNames.get(updated.assignedStaffId) ?? null : null,
      createdByStaffName: updated.createdByStaffId ? staffNames.get(updated.createdByStaffId) ?? null : null,
      portfolioCount: counts[updated.id] ?? 0,
    });
  }
}

export const portfolioClientService = new PortfolioClientService();
