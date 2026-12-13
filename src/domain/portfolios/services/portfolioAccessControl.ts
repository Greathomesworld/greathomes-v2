import type { StaffRole, StaffUserRecord } from '../../auth/authorizationBoundary';
import { hasCapability } from '../../auth/capabilities';
import { staffService } from '../../auth/services/staffService';
import {
  PortfolioClient,
  PortfolioForbiddenError,
  PortfolioValidationError,
  PropertyPortfolio,
} from '../entities/portfolioEntities';

export interface PortfolioActorContext {
  role: StaffRole;
  staff: StaffUserRecord;
}

export function canManageAllPortfolios(role?: StaffRole | null): boolean {
  if (!role) return false;
  return hasCapability(role, 'portfolio.manageAll');
}

export function resolveScopedPortfolioStaffFilter(
  actor: PortfolioActorContext,
  requestedStaffId?: string | null
): string | null {
  if (canManageAllPortfolios(actor.role)) {
    const trimmed = requestedStaffId?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  }

  const ownStaffId = actor.staff?.id?.trim();
  if (!ownStaffId) {
    throw new PortfolioForbiddenError('Authenticated staff identity is required for scoped portfolio access.');
  }

  const trimmed = requestedStaffId?.trim();
  if (trimmed && trimmed !== 'ALL' && trimmed !== ownStaffId) {
    throw new PortfolioForbiddenError(
      `Forbidden: role '${actor.role}' can only access portfolios assigned to your own account.`
    );
  }

  return ownStaffId;
}

export function assertPortfolioOwnershipAccess(
  actor: PortfolioActorContext,
  portfolio: Pick<PropertyPortfolio, 'ownerStaffId' | 'assignedStaffId'>
): void {
  if (canManageAllPortfolios(actor.role)) return;

  const ownStaffId = actor.staff?.id?.trim();
  if (!ownStaffId) {
    throw new PortfolioForbiddenError('Authenticated staff identity is required.');
  }

  if (portfolio.ownerStaffId !== ownStaffId && portfolio.assignedStaffId !== ownStaffId) {
    throw new PortfolioForbiddenError(
      `Forbidden: role '${actor.role}' can only access portfolios you own or are assigned to.`
    );
  }
}

export function assertPortfolioClientOwnershipAccess(
  actor: PortfolioActorContext,
  client: Pick<PortfolioClient, 'assignedStaffId' | 'createdByStaffId'>
): void {
  if (canManageAllPortfolios(actor.role)) return;

  const ownStaffId = actor.staff?.id?.trim();
  if (!ownStaffId) {
    throw new PortfolioForbiddenError('Authenticated staff identity is required.');
  }

  if (client.assignedStaffId !== ownStaffId && client.createdByStaffId !== ownStaffId) {
    throw new PortfolioForbiddenError(
      `Forbidden: role '${actor.role}' can only access portfolio clients assigned to or created by you.`
    );
  }
}

export async function resolvePortfolioAssigneeStaffId(
  actor: PortfolioActorContext,
  requestedStaffId: string | null | undefined,
  defaultToActorIfOmitted = true
): Promise<string | null> {
  if (requestedStaffId === undefined) {
    return defaultToActorIfOmitted ? actor.staff.id : null;
  }
  if (requestedStaffId === null || requestedStaffId.trim() === '') {
    if (!canManageAllPortfolios(actor.role)) {
      throw new PortfolioForbiddenError(
        `Forbidden: role '${actor.role}' cannot unassign portfolio ownership.`
      );
    }
    return null;
  }

  const trimmed = requestedStaffId.trim();
  if (!canManageAllPortfolios(actor.role) && trimmed !== actor.staff.id) {
    throw new PortfolioForbiddenError(
      `Forbidden: role '${actor.role}' cannot assign portfolio records to another staff member.`
    );
  }

  if (trimmed === actor.staff.id) {
    return actor.staff.id;
  }

  const staff = await staffService.getStaffById(trimmed);
  if (!staff || !staff.enabled) {
    throw new PortfolioValidationError(`Assigned staff user '${trimmed}' does not exist or is disabled.`);
  }
  return staff.id;
}
