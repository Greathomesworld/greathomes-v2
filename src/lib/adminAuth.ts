import { ALLOWED_STAFF_ROLES, type StaffRole } from '../domain/auth/roles';
import { getRoleCapabilities, type StaffCapability, type StaffSessionContext } from '../domain/auth/capabilityModel';

const LEGACY_ROLE_KEY = 'gh_staff_role';
const LEGACY_TOKEN_KEY = 'gh_staff_token';

// Legacy browser storage is retained only for cleanup; it is never an authentication source.
export function getStoredStaffRole(): StaffRole | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(LEGACY_ROLE_KEY);
    return value && ALLOWED_STAFF_ROLES.includes(value as StaffRole) ? (value as StaffRole) : null;
  } catch {
    return null;
  }
}
export function getStoredStaffToken(): string | null { return null; }
export function setStaffSession(_role: StaffRole): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // Ignore storage access restrictions inside embedded preview iframes.
  }
}
export function clearStaffSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_ROLE_KEY);
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // Ignore storage access restrictions inside embedded preview iframes.
  }
  try {
    document.cookie = 'gh_staff_role=; path=/; max-age=0; SameSite=Lax';
    document.cookie = 'gh_staff_token=; path=/; max-age=0; SameSite=Lax';
  } catch {
    // Ignore cookie access restrictions inside embedded preview iframes.
  }
}
export function getAdminHeaders(): HeadersInit { return { 'Content-Type': 'application/json' }; }

const ROLE_NAMES: Record<StaffRole, string> = {
  SUPER_ADMIN: 'Super Administrator',
  ADMIN: 'Operations Admin',
  VERIFICATION_EXECUTIVE: 'Verification Executive',
  SALES_MANAGER: 'Sales Manager',
  SALES_EXECUTIVE: 'Sales Executive',
  TELECALLER: 'Telecaller',
  CONTENT_MANAGER: 'Content Manager',
  PROPERTY_MANAGER: 'Property Manager',
  SALES: 'Sales Specialist',
  ANALYST: 'Intelligence Analyst',
};
export function buildStaffContext(
  role: StaffRole | null,
  displayName?: string,
  staffId?: string | null
): StaffSessionContext {
  if (!role) {
    return {
      authenticated: false,
      staffId: null,
      role: 'ADMIN',
      displayName: 'Unauthenticated',
      capabilities: [],
    };
  }
  return {
    authenticated: true,
    staffId: staffId ?? null,
    role,
    displayName: displayName || ROLE_NAMES[role],
    capabilities: getRoleCapabilities(role),
  };
}