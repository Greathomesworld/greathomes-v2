/**
 * Admin Project Pin Verification Domain Service (Part 5 — Master Location Intelligence)
 *
 * Enforces strict geographic governance for admin pin editing and verification:
 * - Moving or entering coordinates NEVER automatically verifies a project.
 * - Explicit verification requires an authorized role, a controlled verification source,
 *   meaningful verification notes, optional safe http(s) evidence URL, and confirmation.
 * - Overwriting an existing verified pin requires explicit overwrite confirmation.
 * - Placing a pin within 25m of the parent locality centroid requires explicit centroid
 *   proximity confirmation (prevents accidental locality-centroid copies).
 * - Validates India bounding box, numeric precision, and swapped lat/lng detection.
 * - Persists via strict repository path so pre-0017 DB schemas fail honestly with
 *   SchemaMigrationPendingError instead of silently stripping verification provenance.
 */

import type { StaffRole } from '@/src/domain/auth/roles';
import type { Project } from './entities';
import {
  CREDIBLE_COORDINATE_PROVENANCE_SOURCES,
  computeExactDistanceMeters,
  type CoordinateVerificationStatus,
} from './viewModels/projectLocationViewModel';
import {
  evaluateProjectCoordinateQuality,
  isWithinIndiaBounds,
  type ProjectCoordinateProvenanceSource,
  type ProjectCoordinateQualityReport,
} from './locationGovernance';

export const ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES = [
  'ADMIN_MANUAL_PIN',
  'RERA_SITE_RECORD',
  'SITE_VISIT_GPS',
  'GEOCODED_ADDRESS',
] as const;

export type AdminPinVerificationSource =
  (typeof ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES)[number];

export type AdminPinAction = 'SAVE_UNVERIFIED' | 'VERIFY_PIN' | 'CLEAR_PIN';

export interface AdminPinActor {
  staffId?: string | null;
  role: StaffRole;
  displayName?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AdminPinSubmissionInput {
  action: AdminPinAction;
  latitude?: number | string | null;
  longitude?: number | string | null;
  coordinateSource?: string | null;
  coordinateNotes?: string | null;
  coordinateEvidenceUrl?: string | null;
  address?: string | null;
  confirmOverwriteVerified?: boolean;
  confirmCentroidProximity?: boolean;
}

export interface ValidatedPinUpdatePayload {
  action: AdminPinAction;
  latitude: number | null;
  longitude: number | null;
  address?: string | null;
  coordinateSource: ProjectCoordinateProvenanceSource;
  coordinateVerificationStatus: CoordinateVerificationStatus;
  coordinateVerifiedAt: Date | null;
  coordinateVerifiedBy: string | null;
  coordinateNotes: string | null;
  coordinateEvidenceUrl: string | null;
  warnings: string[];
  distanceFromLocalityCentroidMeters: number | null;
  isNearLocalityCentroid: boolean;
}

export class PinVerificationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode = 400,
    code = 'PIN_VERIFICATION_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PinVerificationError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const PIN_EDIT_ROLES: ReadonlySet<StaffRole> = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'VERIFICATION_EXECUTIVE',
  'CONTENT_MANAGER',
  'PROPERTY_MANAGER',
]);

const PIN_VERIFY_ROLES: ReadonlySet<StaffRole> = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'VERIFICATION_EXECUTIVE',
]);

export function canEditProjectPin(role: StaffRole | null | undefined): boolean {
  if (!role) return false;
  return PIN_EDIT_ROLES.has(role);
}

export function canVerifyProjectPin(role: StaffRole | null | undefined): boolean {
  if (!role) return false;
  return PIN_VERIFY_ROLES.has(role);
}

/**
 * Detects when an admin likely entered (longitude, latitude) in swapped fields for India.
 * India latitudes span ~6°N–38°N; India longitudes span ~68°E–98°E.
 */
export function isLikelySwappedIndiaCoordinate(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= 65 && lat <= 98 && lng >= 5 && lng <= 39;
}

/**
 * Validates an optional verification evidence URL.
 * Only permits safe http:// or https:// URLs; blocks javascript:, data:, file:, etc.
 */
export function validateEvidenceUrl(
  rawUrl: string | null | undefined
): { valid: boolean; normalized: string | null; error?: string } {
  if (rawUrl === null || rawUrl === undefined) {
    return { valid: true, normalized: null };
  }
  const trimmed = String(rawUrl).trim();
  if (!trimmed) {
    return { valid: true, normalized: null };
  }
  if (trimmed.length > 2048) {
    return {
      valid: false,
      normalized: null,
      error: 'Evidence URL is too long (maximum 2048 characters).',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: null,
        error: 'Evidence URL must use http:// or https:// protocol only.',
      };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalized: null,
      error: 'Evidence URL must be a valid http:// or https:// web address.',
    };
  }
}

function parseCoordinateValue(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num)) return NaN;
  return Number(num.toFixed(6));
}

export function isProjectCurrentlyVerified(project: Project): boolean {
  const status = String(project.coordinateVerificationStatus || '').toUpperCase();
  const source = String(project.coordinateSource || '').toUpperCase();
  return (
    status === 'VERIFIED' &&
    CREDIBLE_COORDINATE_PROVENANCE_SOURCES.has(source) &&
    project.latitude != null &&
    project.longitude != null &&
    isWithinIndiaBounds(Number(project.latitude), Number(project.longitude))
  );
}

export interface PinValidationContext {
  project: Project;
  localityCentroid?: { latitude?: number | null; longitude?: number | null } | null;
  actor: AdminPinActor;
}

/**
 * Validates an admin project pin action and returns the exact canonical persistence payload.
 */
export function validateProjectPinSubmission(
  input: AdminPinSubmissionInput,
  ctx: PinValidationContext
): ValidatedPinUpdatePayload {
  const { project, localityCentroid, actor } = ctx;
  const action = input.action;

  if (!action || !['SAVE_UNVERIFIED', 'VERIFY_PIN', 'CLEAR_PIN'].includes(action)) {
    throw new PinVerificationError(
      `Unsupported pin action '${String(action)}'. Allowed actions: SAVE_UNVERIFIED, VERIFY_PIN, CLEAR_PIN.`,
      400,
      'INVALID_PIN_ACTION'
    );
  }

  // RBAC enforcement
  if (!canEditProjectPin(actor.role)) {
    throw new PinVerificationError(
      `Role '${actor.role}' is not permitted to edit project pins.`,
      403,
      'FORBIDDEN_PIN_EDIT'
    );
  }

  if (action === 'VERIFY_PIN' && !canVerifyProjectPin(actor.role)) {
    throw new PinVerificationError(
      `Role '${actor.role}' is not authorized to mark project pins as VERIFIED. Allowed roles: SUPER_ADMIN, ADMIN, VERIFICATION_EXECUTIVE.`,
      403,
      'FORBIDDEN_PIN_VERIFY'
    );
  }

  const currentlyVerified = isProjectCurrentlyVerified(project);
  if (action === 'CLEAR_PIN' && currentlyVerified && !canVerifyProjectPin(actor.role)) {
    throw new PinVerificationError(
      `Role '${actor.role}' cannot clear an already verified project pin.`,
      403,
      'FORBIDDEN_CLEAR_VERIFIED_PIN'
    );
  }

  // Evidence URL validation
  const evidenceCheck = validateEvidenceUrl(input.coordinateEvidenceUrl);
  if (!evidenceCheck.valid) {
    throw new PinVerificationError(
      evidenceCheck.error || 'Invalid evidence URL.',
      400,
      'INVALID_EVIDENCE_URL'
    );
  }

  const trimmedNotes = input.coordinateNotes ? String(input.coordinateNotes).trim() : null;
  const trimmedAddress =
    input.address !== undefined
      ? input.address
        ? String(input.address).trim()
        : null
      : undefined;

  // Handle CLEAR_PIN
  if (action === 'CLEAR_PIN') {
    if (currentlyVerified && !input.confirmOverwriteVerified) {
      throw new PinVerificationError(
        'This project currently has a VERIFIED pin. Explicit confirmation (confirmOverwriteVerified) is required to clear it.',
        409,
        'OVERWRITE_CONFIRMATION_REQUIRED'
      );
    }
    return {
      action,
      latitude: null,
      longitude: null,
      ...(trimmedAddress !== undefined ? { address: trimmedAddress } : {}),
      coordinateSource: 'NONE',
      coordinateVerificationStatus: 'LOCATION_PENDING',
      coordinateVerifiedAt: null,
      coordinateVerifiedBy: null,
      coordinateNotes: trimmedNotes || 'Project pin cleared by admin.',
      coordinateEvidenceUrl: evidenceCheck.normalized,
      warnings: ['Project pin cleared; project will fall back to locality centroid or unavailable state.'],
      distanceFromLocalityCentroidMeters: null,
      isNearLocalityCentroid: false,
    };
  }

  // Parse and validate coordinates for SAVE_UNVERIFIED / VERIFY_PIN
  const lat = parseCoordinateValue(input.latitude);
  const lng = parseCoordinateValue(input.longitude);

  if (lat === null || lng === null) {
    throw new PinVerificationError(
      'Both latitude and longitude are required to save a project pin.',
      400,
      'COORDINATES_REQUIRED'
    );
  }

  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    throw new PinVerificationError(
      'Latitude and longitude must be valid finite numbers.',
      400,
      'INVALID_COORDINATE_FORMAT'
    );
  }

  if (isLikelySwappedIndiaCoordinate(lat, lng)) {
    throw new PinVerificationError(
      `Coordinates (${lat}, ${lng}) appear to have latitude and longitude swapped for India. Expected latitude ~6–38°N and longitude ~68–98°E.`,
      400,
      'SWAPPED_COORDINATES',
      { suggestedLatitude: lng, suggestedLongitude: lat }
    );
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new PinVerificationError(
      `Coordinates (${lat}, ${lng}) are outside valid global geographic bounds.`,
      400,
      'COORDINATES_OUT_OF_RANGE'
    );
  }

  if (!isWithinIndiaBounds(lat, lng)) {
    throw new PinVerificationError(
      `Coordinates (${lat}, ${lng}) are outside the supported India geographic bounds (lat 6.0–37.6, lng 68.0–97.5).`,
      400,
      'COORDINATES_OUTSIDE_INDIA'
    );
  }

  // Detect overwrite of an existing verified pin
  const coordsChanged =
    project.latitude == null ||
    project.longitude == null ||
    Math.abs(Number(project.latitude) - lat) > 0.000001 ||
    Math.abs(Number(project.longitude) - lng) > 0.000001;

  if (currentlyVerified && (coordsChanged || action === 'SAVE_UNVERIFIED') && !input.confirmOverwriteVerified) {
    throw new PinVerificationError(
      'This project already has a VERIFIED pin. Explicit confirmation (confirmOverwriteVerified) is required before overwriting or downgrading it.',
      409,
      'OVERWRITE_CONFIRMATION_REQUIRED'
    );
  }

  // Distance to parent locality centroid
  let distanceFromLocalityCentroidMeters: number | null = null;
  let isNearLocalityCentroid = false;
  if (
    localityCentroid?.latitude != null &&
    localityCentroid?.longitude != null &&
    isWithinIndiaBounds(Number(localityCentroid.latitude), Number(localityCentroid.longitude))
  ) {
    distanceFromLocalityCentroidMeters = Math.round(
      computeExactDistanceMeters(
        lat,
        lng,
        Number(localityCentroid.latitude),
        Number(localityCentroid.longitude)
      )
    );
    isNearLocalityCentroid = distanceFromLocalityCentroidMeters <= 25;
  }

  const warnings: string[] = [];
  if (isNearLocalityCentroid) {
    warnings.push(
      `Pin is within ${distanceFromLocalityCentroidMeters}m of the parent locality centroid. Confirm this is the actual project entrance rather than the locality reference point.`
    );
  }

  // SAVE_UNVERIFIED: strictly NEVER promotes to VERIFIED
  if (action === 'SAVE_UNVERIFIED') {
    const requestedSource = String(input.coordinateSource || '').trim().toUpperCase();
    const safeSource: ProjectCoordinateProvenanceSource =
      requestedSource === 'ADMIN_MANUAL_PIN' ||
      requestedSource === 'RERA_SITE_RECORD' ||
      requestedSource === 'SITE_VISIT_GPS' ||
      requestedSource === 'GEOCODED_ADDRESS' ||
      requestedSource === 'LEGACY_UNVERIFIED'
        ? (requestedSource as ProjectCoordinateProvenanceSource)
        : 'LEGACY_UNVERIFIED';

    return {
      action,
      latitude: lat,
      longitude: lng,
      ...(trimmedAddress !== undefined ? { address: trimmedAddress } : {}),
      coordinateSource: safeSource,
      coordinateVerificationStatus: 'UNVERIFIED',
      coordinateVerifiedAt: null,
      coordinateVerifiedBy: null,
      coordinateNotes: trimmedNotes,
      coordinateEvidenceUrl: evidenceCheck.normalized,
      warnings,
      distanceFromLocalityCentroidMeters,
      isNearLocalityCentroid,
    };
  }

  // VERIFY_PIN: strict provenance + notes + centroid proximity confirmation
  const normalizedSource = String(input.coordinateSource || '').trim().toUpperCase();
  if (
    !ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES.includes(
      normalizedSource as AdminPinVerificationSource
    )
  ) {
    throw new PinVerificationError(
      `Verification requires a controlled source (${ALLOWED_ADMIN_PIN_VERIFICATION_SOURCES.join(', ')}). Received '${normalizedSource || 'NONE'}'.`,
      400,
      'INVALID_VERIFICATION_SOURCE'
    );
  }

  if (!trimmedNotes || trimmedNotes.length < 8) {
    throw new PinVerificationError(
      'Verification notes (at least 8 characters describing how the pin was verified) are required before marking a project pin as VERIFIED.',
      400,
      'VERIFICATION_NOTES_REQUIRED'
    );
  }

  if (isNearLocalityCentroid && !input.confirmCentroidProximity) {
    throw new PinVerificationError(
      `Proposed pin is within ${distanceFromLocalityCentroidMeters}m of the parent locality centroid. Explicit confirmation (confirmCentroidProximity) is required so a locality centroid is not accidentally verified as a project pin.`,
      409,
      'CENTROID_PROXIMITY_CONFIRMATION_REQUIRED',
      { distanceFromLocalityCentroidMeters }
    );
  }

  const actorLabel =
    actor.displayName && actor.staffId
      ? `${actor.displayName} (${actor.staffId})`
      : actor.displayName || actor.staffId || actor.role;

  return {
    action,
    latitude: lat,
    longitude: lng,
    ...(trimmedAddress !== undefined ? { address: trimmedAddress } : {}),
    coordinateSource: normalizedSource as ProjectCoordinateProvenanceSource,
    coordinateVerificationStatus: 'VERIFIED',
    coordinateVerifiedAt: new Date(),
    coordinateVerifiedBy: actorLabel,
    coordinateNotes: trimmedNotes,
    coordinateEvidenceUrl: evidenceCheck.normalized,
    warnings,
    distanceFromLocalityCentroidMeters,
    isNearLocalityCentroid,
  };
}

export interface PinVerificationExecutionDeps {
  projectRepo: {
    findById(id: string): Promise<Project | null>;
    updateProjectPinStrict?: (id: string, data: Partial<Project>) => Promise<Project | null>;
    update(id: string, data: Partial<Project>): Promise<Project | null>;
  };
  locationRepo: {
    findById(id: string): Promise<{
      id: string;
      name: string;
      slug: string;
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
    } | null>;
  };
  auditRepo?: {
    create(dto: {
      actorStaffId?: string | null;
      actorRole: StaffRole | string;
      action: string;
      resourceType: string;
      resourceId?: string | null;
      resourceLabel?: string | null;
      requestId?: string | null;
      ipAddress?: string | null;
      userAgent?: string | null;
      before?: Record<string, unknown> | null;
      after?: Record<string, unknown> | null;
      metadata?: Record<string, unknown> | null;
      success?: boolean;
      failureReason?: string | null;
    }): Promise<unknown>;
  };
  onCachesInvalidate?: (ctx: {
    projectId: string;
    projectSlug: string;
    locationSlug?: string | null;
  }) => Promise<void> | void;
}

export interface PinVerificationExecutionResult {
  project: Project;
  assessment: ProjectCoordinateQualityReport;
  warnings: string[];
  action: AdminPinAction;
  cacheInvalidated: boolean;
}

/**
 * Executes an audited, RBAC-checked, schema-strict admin pin action.
 */
export async function executeAdminProjectPinAction(
  projectId: string,
  input: AdminPinSubmissionInput,
  actor: AdminPinActor,
  deps: PinVerificationExecutionDeps
): Promise<PinVerificationExecutionResult> {
  const existing = await deps.projectRepo.findById(projectId);
  if (!existing) {
    throw new PinVerificationError(`Project '${projectId}' not found.`, 404, 'PROJECT_NOT_FOUND');
  }

  const location = existing.locationId
    ? await deps.locationRepo.findById(existing.locationId)
    : null;

  const validated = validateProjectPinSubmission(input, {
    project: existing,
    localityCentroid: location
      ? { latitude: location.latitude, longitude: location.longitude }
      : null,
    actor,
  });

  const beforeSnapshot = {
    latitude: existing.latitude ?? null,
    longitude: existing.longitude ?? null,
    address: existing.address ?? null,
    coordinateSource: existing.coordinateSource ?? null,
    coordinateVerificationStatus: existing.coordinateVerificationStatus ?? null,
    coordinateVerifiedAt: existing.coordinateVerifiedAt
      ? new Date(existing.coordinateVerifiedAt).toISOString()
      : null,
    coordinateVerifiedBy: existing.coordinateVerifiedBy ?? null,
    coordinateNotes: existing.coordinateNotes ?? null,
    coordinateEvidenceUrl: existing.coordinateEvidenceUrl ?? null,
  };

  const persistencePatch: Partial<Project> = {
    latitude: validated.latitude,
    longitude: validated.longitude,
    ...(validated.address !== undefined ? { address: validated.address } : {}),
    coordinateSource: validated.coordinateSource,
    coordinateVerificationStatus: validated.coordinateVerificationStatus,
    coordinateVerifiedAt: validated.coordinateVerifiedAt,
    coordinateVerifiedBy: validated.coordinateVerifiedBy,
    coordinateNotes: validated.coordinateNotes,
    coordinateEvidenceUrl: validated.coordinateEvidenceUrl,
  };

  // Use strict writer so pre-0017 databases never silently strip provenance fields
  const updated = deps.projectRepo.updateProjectPinStrict
    ? await deps.projectRepo.updateProjectPinStrict(projectId, persistencePatch)
    : await deps.projectRepo.update(projectId, persistencePatch);

  if (!updated) {
    throw new PinVerificationError(
      `Failed to persist pin update for project '${projectId}'.`,
      500,
      'PIN_PERSIST_FAILED'
    );
  }

  const afterSnapshot = {
    latitude: updated.latitude ?? null,
    longitude: updated.longitude ?? null,
    address: updated.address ?? null,
    coordinateSource: updated.coordinateSource ?? null,
    coordinateVerificationStatus: updated.coordinateVerificationStatus ?? null,
    coordinateVerifiedAt: updated.coordinateVerifiedAt
      ? new Date(updated.coordinateVerifiedAt).toISOString()
      : null,
    coordinateVerifiedBy: updated.coordinateVerifiedBy ?? null,
    coordinateNotes: updated.coordinateNotes ?? null,
    coordinateEvidenceUrl: updated.coordinateEvidenceUrl ?? null,
  };

  // Write immutable audit record
  if (deps.auditRepo) {
    try {
      const auditAction =
        validated.action === 'VERIFY_PIN'
          ? 'PROJECT_PIN_VERIFIED'
          : validated.action === 'CLEAR_PIN'
            ? 'PROJECT_PIN_CLEARED'
            : 'PROJECT_PIN_SAVED_UNVERIFIED';

      await deps.auditRepo.create({
        actorStaffId: actor.staffId ?? null,
        actorRole: actor.role,
        action: auditAction,
        resourceType: 'PROJECT_COORDINATES',
        resourceId: updated.id,
        resourceLabel: `${updated.name} (${updated.slug})`,
        requestId: actor.requestId ?? null,
        ipAddress: actor.ipAddress ?? null,
        userAgent: actor.userAgent ?? null,
        before: beforeSnapshot,
        after: afterSnapshot,
        metadata: {
          action: validated.action,
          distanceFromLocalityCentroidMeters: validated.distanceFromLocalityCentroidMeters,
          isNearLocalityCentroid: validated.isNearLocalityCentroid,
          confirmOverwriteVerified: Boolean(input.confirmOverwriteVerified),
          confirmCentroidProximity: Boolean(input.confirmCentroidProximity),
          warnings: validated.warnings,
        },
        success: true,
      });
    } catch (auditErr) {
      console.warn('[PinVerificationService] Audit log write warning:', auditErr);
    }
  }

  let cacheInvalidated = false;
  if (deps.onCachesInvalidate) {
    try {
      await deps.onCachesInvalidate({
        projectId: updated.id,
        projectSlug: updated.slug,
        locationSlug: location?.slug ?? null,
      });
      cacheInvalidated = true;
    } catch (cacheErr) {
      console.warn('[PinVerificationService] Cache invalidation warning:', cacheErr);
    }
  }

  const assessment = evaluateProjectCoordinateQuality({
    projectLatitude: updated.latitude ?? null,
    projectLongitude: updated.longitude ?? null,
    address: updated.address ?? null,
    coordinateSource: (updated.coordinateSource as ProjectCoordinateProvenanceSource | null) ?? null,
    coordinateVerificationStatus:
      (updated.coordinateVerificationStatus as CoordinateVerificationStatus | null) ?? null,
    location: location
      ? {
          id: location.id,
          name: location.name,
          latitude: location.latitude ?? null,
          longitude: location.longitude ?? null,
        }
      : null,
  });

  return {
    project: updated,
    assessment,
    warnings: validated.warnings,
    action: validated.action,
    cacheInvalidated,
  };
}
