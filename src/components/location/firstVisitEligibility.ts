import type { PublicVisitorLocationContextDto } from '@/src/domain/locationIntelligence/entities';

export const FIRST_VISIT_LOCATION_STORAGE_KEY = 'gh_first_visit_gps_prompt_v1';

export type FirstVisitLocationDecision = 'granted' | 'declined' | 'dismissed' | null;
export type BrowserGeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unknown';

export interface FirstVisitPromptEligibilityInput {
  isAdminRoute: boolean;
  loading: boolean;
  context: PublicVisitorLocationContextDto | null;
  optedOut: boolean;
  modalOpen: boolean;
  hasActiveCoords: boolean;
  localDecision: FirstVisitLocationDecision;
  geolocationSupported: boolean;
  browserPermissionState: BrowserGeoPermissionState;
}

/**
 * Pure, deterministic eligibility check for showing the first-visit
 * application-level GPS consent banner on the public Great Homes website.
 *
 * Strictly suppresses the prompt when:
 * - On any /admin route
 * - Context is still loading or unavailable
 * - Visitor opted out of telemetry / privacy analytics
 * - Explicit GPS consent modal is already open
 * - Precise GPS is already active for this session
 * - Server-side consent is already recorded (GRANTED, DENIED, REVOKED, or EXPIRED)
 * - Visitor already declined, granted, or dismissed the prompt on this browser
 * - Browser does not support Geolocation or already denied/granted permission
 */
export function shouldShowFirstVisitLocationPrompt(
  input: FirstVisitPromptEligibilityInput
): boolean {
  if (input.isAdminRoute) return false;
  if (input.loading || !input.context) return false;
  if (input.optedOut || input.context.optedOut) return false;
  if (input.modalOpen) return false;
  if (input.hasActiveCoords || input.context.activeSessionGps?.shared) return false;
  if (input.context.gpsConsent.status !== 'NOT_ASKED') return false;
  if (input.localDecision !== null) return false;
  if (!input.geolocationSupported) return false;
  if (input.browserPermissionState === 'denied' || input.browserPermissionState === 'granted') {
    return false;
  }
  return true;
}

export function readFirstVisitLocationDecision(): FirstVisitLocationDecision {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(FIRST_VISIT_LOCATION_STORAGE_KEY);
    if (val === 'granted' || val === 'declined' || val === 'dismissed') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeFirstVisitLocationDecision(decision: Exclude<FirstVisitLocationDecision, null>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FIRST_VISIT_LOCATION_STORAGE_KEY, decision);
  } catch {
    // Non-fatal in private browsing contexts
  }
}
