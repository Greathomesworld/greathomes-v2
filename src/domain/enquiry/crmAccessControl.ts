import type { StaffRole, StaffUserRecord } from '../auth/authorizationBoundary';
import { staffService } from '../auth/services/staffService';

const SCOPED_CRM_ROLES: ReadonlySet<StaffRole> = new Set([
  'SALES_EXECUTIVE',
  'SALES',
  'TELECALLER',
]);

export function isScopedCrmRole(role?: StaffRole | null): boolean {
  if (!role) return false;
  return SCOPED_CRM_ROLES.has(role);
}

export interface CrmScopeContext {
  role: StaffRole;
  staffId: string | null;
}

export interface ScopedFilterResolution {
  allowed: boolean;
  status: number;
  error?: string;
  isScoped: boolean;
  assignedTo?: string;
  strictAssignedTo?: boolean;
}

export function resolveScopedCrmAssignedToFilter(
  auth: { role?: StaffRole; staff?: StaffUserRecord | null },
  requestedAssignedTo?: string
): ScopedFilterResolution {
  const role = auth.role;
  const staffId = auth.staff?.id?.trim() || null;

  if (!role) {
    return { allowed: false, isScoped: false, status: 401, error: 'Authentication required.' };
  }

  if (!isScopedCrmRole(role)) {
    return {
      allowed: true,
      status: 200,
      isScoped: false,
      assignedTo: requestedAssignedTo,
      strictAssignedTo: false,
    };
  }

  if (!staffId) {
    return {
      allowed: false,
      isScoped: true,
      status: 403,
      error: 'Authenticated staff identity is required for scoped CRM access.',
    };
  }

  const trimmedRequested = requestedAssignedTo?.trim();
  if (trimmedRequested && trimmedRequested !== 'ALL' && trimmedRequested !== staffId) {
    return {
      allowed: false,
      isScoped: true,
      status: 403,
      error: `Forbidden: role '${role}' can only access records assigned to your own account.`,
    };
  }

  return {
    allowed: true,
    status: 200,
    isScoped: true,
    assignedTo: staffId,
    strictAssignedTo: true,
  };
}

export interface RecordOwnershipResult {
  allowed: boolean;
  status: number;
  error?: string;
}

export function checkRecordOwnershipAccess(
  auth: { role?: StaffRole; staff?: StaffUserRecord | null },
  record: { assignedTo?: string | null },
  resourceLabel: string = 'record'
): RecordOwnershipResult {
  const role = auth.role;
  if (!role) {
    return { allowed: false, status: 401, error: 'Authentication required.' };
  }

  if (!isScopedCrmRole(role)) {
    return { allowed: true, status: 200 };
  }

  const staffId = auth.staff?.id?.trim() || null;
  if (!staffId || !record.assignedTo || record.assignedTo !== staffId) {
    return {
      allowed: false,
      status: 403,
      error: `Forbidden: role '${role}' can only access ${resourceLabel}s assigned directly to you.`,
    };
  }

  return { allowed: true, status: 200 };
}

export class StaffAssignmentValidationError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'StaffAssignmentValidationError';
    this.statusCode = statusCode;
  }
}

export async function resolveVerifiedAssigneeStaff(
  staffId: string | null | undefined
): Promise<{ assignedTo: string | null; assignedToName: string | null }> {
  if (staffId === null || staffId === undefined) {
    return { assignedTo: null, assignedToName: null };
  }
  if (typeof staffId !== 'string') {
    throw new StaffAssignmentValidationError('Invalid staff identifier.', 400);
  }
  const trimmed = staffId.trim();
  if (!trimmed) {
    return { assignedTo: null, assignedToName: null };
  }

  const staff = await staffService.getStaffById(trimmed);
  if (!staff || !staff.enabled) {
    throw new StaffAssignmentValidationError(
      `Assigned staff member '${trimmed}' does not exist or is disabled.`,
      400
    );
  }

  return {
    assignedTo: staff.id,
    assignedToName: staff.name,
  };
}
