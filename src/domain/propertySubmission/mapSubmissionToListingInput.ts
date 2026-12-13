import type {
  ConfigurationTypology,
  FacingDirection,
  FloorCategory,
  FurnishingStatus,
  ListingPartyType,
  PossessionStatus,
  PropertyType,
} from '../projects/entities/resaleEntities';
import {
  resolveAndValidateListingClassification,
  resolveProjectConfigurationId,
} from '../projects/listingClassification';
import { parseListingDate } from '../projects/services/listingDateNormalizer';
import {
  type AuditedStaffActor,
  type CanonicalListingMediaCategory,
  type FieldValueProvenance,
  type SuperAdminExceptionInput,
  type UuidString,
  CANONICAL_PROPERTY_TYPES,
  MIN_EXCEPTION_REASON_LENGTH,
  isCornerPlotAllowedForClassification,
  isValidUuid,
  normalizeFacingDirection,
  normalizeFloorCategory,
  normalizeFurnishingStatus,
  normalizeListingMediaCategory,
  normalizePossessionStatus,
  resolveStandaloneLocationCase,
  validateCanonicalAreas,
  validateCanonicalBathroomCount,
} from '../properties/canonicalContract';
import {
  getEquivalentAmenitySlugs,
  normalizeAmenitySlug,
  resolveCanonicalAmenitySlug,
} from '../amenities/amenityTaxonomy';
import {
  resolveEffectiveSubmissionPayload,
  type SubmissionCurationConflict,
} from './payloadPrecedence';
import {
  validateUpsertListingFurnishingInput,
  type ValidatedListingFurnishingEntry,
} from '../furnishings/furnishingValidation';
import {
  FurnishingValidationError,
  type FurnishingItem,
} from '../furnishings/entities';
import { slugifyFurnishingName } from '../furnishings/furnishingTaxonomy';
import { isValidCoordinate } from '../projects/viewModels/projectLocationViewModel';
import { normalizeMediaPublicUrl } from '../../lib/mediaUtils';

import { hasCapability } from '../auth/capabilityModel';

export const AUTHORIZED_CURATION_STAFF_ROLES = new Set<string>([
  'SUPER_ADMIN',
  'ADMIN',
  'VERIFICATION_EXECUTIVE',
]);

export type SubmissionMappingErrorCode =
  | 'INVALID_LISTING_TYPE'
  | 'INVALID_PROPERTY_TYPE'
  | 'INVALID_CLASSIFICATION'
  | 'INVALID_PRICING'
  | 'INVALID_AREAS'
  | 'INVALID_FACING'
  | 'CORNER_PLOT_INELIGIBLE'
  | 'INVALID_BATHROOM_COUNT'
  | 'INVALID_STRUCTURAL_SPEC'
  | 'INVALID_FLOOR_CATEGORY'
  | 'INVALID_POSSESSION_STATUS'
  | 'INVALID_FURNISHING_STATUS'
  | 'INVALID_FURNISHING_ITEMS'
  | 'UNRESOLVED_FURNISHING_REFERENCES'
  | 'INVALID_PROJECT_ID_FORMAT'
  | 'PROJECT_NOT_FOUND'
  | 'INVALID_PROJECT_CONFIGURATION'
  | 'CANONICAL_LOCALITY_REQUIRED'
  | 'INVALID_LOCATION_ID_FORMAT'
  | 'LOCATION_NOT_FOUND'
  | 'INVALID_COORDINATES'
  | 'UNRESOLVED_AMENITY_REFERENCES'
  | 'INVALID_MEDIA_CATEGORY'
  | 'PRIVATE_ADDRESS_FORBIDDEN';

export class SubmissionMappingError extends Error {
  readonly statusCode: number;
  readonly code: SubmissionMappingErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: SubmissionMappingErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SubmissionMappingError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

class ClassificationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClassificationValidationError';
  }
}

export interface SubmissionReviewEventLike {
  eventType: string;
  staffUserId?: string | null;
  metadata?: unknown;
  createdAt?: Date | string | null;
}

export interface SubmissionMediaItemLike {
  id: string;
  url: string;
  watermarkedUrl?: string | null;
  webpUrl?: string | null;
  originalUrl?: string | null;
  category?: string | null;
  caption?: string | null;
  sortOrder?: number | null;
  isFeatured?: boolean | null;
  processingStatus?: string | null;
  createdAt?: Date | string | null;
}

export interface AvailableAmenityRecord {
  id: string;
  name: string;
  slug: string;
  category?: string | null;
}

export interface ProjectLookupRecord {
  id: string;
  name: string;
  slug: string;
  locationId?: string | null;
  configurations?: Array<{ id: string }> | null;
}

export interface LocationLookupRecord {
  id: string;
  name: string;
  slug: string;
  type?: string;
}

export interface MapSubmissionToListingParams {
  submission: {
    id: string;
    listingType: string;
    listingSource: string;
    payload?: unknown;
    originalPayload?: unknown;
    curatedPayload?: unknown;
  };
  mediaAssets?: SubmissionMediaItemLike[];
  reviews?: SubmissionReviewEventLike[];
  availableAmenities: AvailableAmenityRecord[];
  availableFurnishingItems?: FurnishingItem[];
  findProjectById: (projectId: string) => Promise<ProjectLookupRecord | null>;
  findProjectConfigurationsByProjectId?: (
    projectId: string
  ) => Promise<Array<{ id: string }>>;
  findLocationById: (locationId: string) => Promise<LocationLookupRecord | null>;
  actor?: AuditedStaffActor | null;
  customLocalityException?: SuperAdminExceptionInput | null;
}

export interface NormalizedListingMediaInput {
  sourceMediaAssetId: string;
  url: string;
  category: CanonicalListingMediaCategory;
  caption: string | null;
  sortOrder: number;
  isFeatured: boolean;
}

export interface DeferredStructuralSpecsAuditMetadata {
  code: 'PRE_0021_STRUCTURAL_SPECS_DEFERRED';
  fields: {
    bathroomCount?: number;
    bathroomCountProvenance?: FieldValueProvenance;
    balconies?: number;
    totalFloors?: number;
    coveredParking?: number;
    openParking?: number;
    propertyAgeYears?: number;
    isCornerPlot?: boolean;
  };
}

/**
 * Canonical Phase 2E / Migration 0021 recovery contract for deferred pre-0021 structural specs.
 * Maps stored `deferredStructuralSpecs.fields.balconies` (or fallback `balconyCount`) deterministically
 * to the future Migration 0021 target column `balcony_count` without double-counting.
 */
export interface RecoveredMigration0021StructuralSpecs {
  bathroom_count: number | null;
  bathroom_count_provenance: FieldValueProvenance | null;
  balcony_count: number | null;
  total_floors: number | null;
  covered_parking: number | null;
  open_parking: number | null;
  property_age_years: number | null;
  is_corner_plot: boolean | null;
  // CamelCase aliases for application-layer Drizzle entity mapping
  bathroomCount: number | null;
  bathroomCountProvenance: FieldValueProvenance | null;
  balconyCount: number | null;
  totalFloors: number | null;
  coveredParking: number | null;
  openParking: number | null;
  propertyAgeYears: number | null;
  isCornerPlot: boolean | null;
}

/**
 * Resolves a single non-negative integer balcony count from either canonical `balconies`
 * or alternate `balconyCount` with deterministic precedence (`balconies` wins over `balconyCount`).
 * Never adds or double-counts when both keys are present.
 */
export function resolveDeterministicBalconyCount(
  record: Record<string, unknown> | null | undefined
): number | null {
  if (!record || typeof record !== 'object') return null;
  const hasCanonicalBalconies =
    Object.prototype.hasOwnProperty.call(record, 'balconies') &&
    record.balconies !== undefined &&
    record.balconies !== null &&
    record.balconies !== '';
  const rawCandidate = hasCanonicalBalconies ? record.balconies : record.balconyCount;
  const parsed = parseOptionalNumber(rawCandidate);
  if (parsed !== null && Number.isInteger(parsed) && parsed >= 0) {
    return parsed;
  }
  if (hasCanonicalBalconies) {
    const fallbackParsed = parseOptionalNumber(record.balconyCount);
    if (fallbackParsed !== null && Number.isInteger(fallbackParsed) && fallbackParsed >= 0) {
      return fallbackParsed;
    }
  }
  return null;
}

/**
 * Recovers structured pre-0021 deferred structural specs from a `property_submission_reviews.metadata`
 * object, an `audit_logs.metadata` object, a `DeferredStructuralSpecsAuditMetadata` payload, or a raw `fields` object,
 * mapping `fields.balconies` -> `balcony_count` (`balconyCount`).
 */
export function recoverDeferredStructuralSpecsForMigration0021(
  metadataOrPayload: unknown
): RecoveredMigration0021StructuralSpecs | null {
  if (!metadataOrPayload || typeof metadataOrPayload !== 'object') return null;
  const root = metadataOrPayload as Record<string, unknown>;

  let deferredBlock: Record<string, unknown> | null = null;
  if (
    root.deferredStructuralSpecs &&
    typeof root.deferredStructuralSpecs === 'object' &&
    !Array.isArray(root.deferredStructuralSpecs)
  ) {
    deferredBlock = root.deferredStructuralSpecs as Record<string, unknown>;
  } else if (root.code === 'PRE_0021_STRUCTURAL_SPECS_DEFERRED') {
    deferredBlock = root;
  }

  const fieldsObj: Record<string, unknown> | null =
    deferredBlock &&
    deferredBlock.fields &&
    typeof deferredBlock.fields === 'object' &&
    !Array.isArray(deferredBlock.fields)
      ? (deferredBlock.fields as Record<string, unknown>)
      : !deferredBlock &&
          (Object.prototype.hasOwnProperty.call(root, 'balconies') ||
            Object.prototype.hasOwnProperty.call(root, 'balconyCount') ||
            Object.prototype.hasOwnProperty.call(root, 'bathroomCount') ||
            Object.prototype.hasOwnProperty.call(root, 'totalFloors') ||
            Object.prototype.hasOwnProperty.call(root, 'coveredParking') ||
            Object.prototype.hasOwnProperty.call(root, 'openParking') ||
            Object.prototype.hasOwnProperty.call(root, 'propertyAgeYears') ||
            Object.prototype.hasOwnProperty.call(root, 'isCornerPlot'))
        ? root
        : null;

  if (!fieldsObj) return null;

  const parseNonNegInt = (val: unknown): number | null => {
    const n = parseOptionalNumber(val);
    return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
  };
  const parsePosInt = (val: unknown): number | null => {
    const n = parseOptionalNumber(val);
    return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
  };

  const bathroomCount = parsePosInt(fieldsObj.bathroomCount);
  const rawProv = fieldsObj.bathroomCountProvenance;
  const bathroomCountProvenance: FieldValueProvenance | null =
    rawProv === 'CUSTOMER_SUBMITTED' || rawProv === 'STAFF_CURATED' || rawProv === 'ADMIN_DIRECT'
      ? rawProv
      : null;
  const balconyCount = resolveDeterministicBalconyCount(fieldsObj);
  const totalFloors = parsePosInt(fieldsObj.totalFloors);
  const coveredParking = parseNonNegInt(fieldsObj.coveredParking);
  const openParking = parseNonNegInt(fieldsObj.openParking);
  const propertyAgeYears = parseNonNegInt(fieldsObj.propertyAgeYears);
  const isCornerPlot =
    typeof fieldsObj.isCornerPlot === 'boolean' ? fieldsObj.isCornerPlot : null;

  return {
    bathroom_count: bathroomCount,
    bathroom_count_provenance: bathroomCount !== null ? bathroomCountProvenance : null,
    balcony_count: balconyCount,
    total_floors: totalFloors,
    covered_parking: coveredParking,
    open_parking: openParking,
    property_age_years: propertyAgeYears,
    is_corner_plot: isCornerPlot,
    bathroomCount,
    bathroomCountProvenance: bathroomCount !== null ? bathroomCountProvenance : null,
    balconyCount,
    totalFloors,
    coveredParking,
    openParking,
    propertyAgeYears,
    isCornerPlot,
  };
}

export interface CustomLocalityExceptionAuditRecord {
  action: 'CUSTOM_LOCALITY_EXCEPTION';
  actorId: string;
  actorRole: string;
  reason: string;
  customLocalityDisplay: string;
}

export interface MappedSubmissionListingInput {
  listingType: 'RESALE' | 'RENTAL';
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  bedroomCount: number | null;
  configuration: string | null;
  projectId: UuidString | null;
  projectConfigurationId: UuidString | null;
  locationId: UuidString | null;
  /**
   * Project's canonical location ID (only used for slug / cache revalidation — NEVER written to `listing.locationId`).
   */
  inheritedProjectLocationId: string | null;
  projectNameForSlug: string | null;
  locationNameForSlug: string | null;
  customLocalityDisplay: string | null;
  customProjectDisplay: string | null;
  latitude: number | null;
  longitude: number | null;
  geometry: string | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  furnishing: FurnishingStatus | null;
  facing: FacingDirection;
  floorCategory: FloorCategory | null;
  possession: PossessionStatus;
  possessionDate: Date | null;
  availabilityDate: Date | null;
  leaseDuration: string | null;
  noticePeriod: string | null;
  askingPrice: number | null;
  monthlyRent: number | null;
  maintenance: number | null;
  securityDeposit: number | null;
  // Migration 0021 canonical structural specs & curated headline (first-class persisted fields)
  bathroomCount: number | null;
  balconyCount: number | null;
  coveredParking: number | null;
  openParking: number | null;
  propertyAgeYears: number | null;
  totalFloors: number | null;
  isCornerPlot: boolean | null;
  headline: string | null;
  description: string | null;
  listingPartyType: ListingPartyType;
  listingPartyDisplayName: string | null;
  amenityIds: string[];
  furnishings: ValidatedListingFurnishingEntry[];
  media: NormalizedListingMediaInput[];
  warnings: string[];
  curationConflicts: SubmissionCurationConflict[];
  deferredAuditMetadata: DeferredStructuralSpecsAuditMetadata | null;
  customLocalityExceptionAudit: CustomLocalityExceptionAuditRecord | null;
  bathroomCountProvenance: FieldValueProvenance;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function parseOptionalString(raw: unknown, maxLen?: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function coarsenCoordinate(coord: number): number {
  return Math.round(coord * 1000) / 1000;
}

/**
 * Determines whether the effective `bathroomCount` was explicitly curated by an authorized staff member
 * (backed by a verified `property_submission_reviews` audit event) or originated from the customer submission.
 *
 * CRITICAL (Phase 2C Final Validation Correction):
 * Presence of `bathroomCount` in `curatedPayload` alone is NOT sufficient proof of staff curation.
 * Only a verified `EDIT_CURATED` / `CURATION_UPDATED` review record authored by an authorized staff role
 * containing a structured `fieldChanges` entry for `'details.bathroomCount'` whose `after` matches the
 * effective `bathroomCount` qualifies for `STAFF_CURATED` (1..30). Otherwise `CUSTOMER_SUBMITTED` (1..10) applies.
 */
export function resolveBathroomCountProvenance(
  _originalPayload: unknown,
  effectivePayload: unknown,
  reviews?: SubmissionReviewEventLike[] | null
): FieldValueProvenance {
  const effectiveDetails = asRecord(asRecord(effectivePayload).details);
  const effectiveBathroom = effectiveDetails.bathroomCount;

  if (effectiveBathroom === undefined || effectiveBathroom === null || effectiveBathroom === '') {
    return 'CUSTOMER_SUBMITTED';
  }

  if (!Array.isArray(reviews) || reviews.length === 0) {
    return 'CUSTOMER_SUBMITTED';
  }

  // Evaluate most recent review events first (breaking equal-timestamp ties by reverse array order)
  const sorted = reviews
    .map((rev, idx) => ({
      rev,
      idx,
      ts: rev.createdAt ? new Date(rev.createdAt).getTime() : 0,
    }))
    .sort((a, b) => (b.ts !== a.ts ? b.ts - a.ts : b.idx - a.idx));

  for (const { rev } of sorted) {
    const eventType = String(rev.eventType || '').toUpperCase();
    // If customer resubmitted and changed details.bathroomCount more recently than any staff curation,
    // provenance resets to CUSTOMER_SUBMITTED.
    if (eventType === 'RESUBMITTED') {
      const meta = asRecord(rev.metadata);
      const changedList = Array.isArray(meta.customerChangedSincePrevious)
        ? meta.customerChangedSincePrevious
        : Array.isArray(meta.customerChangedFields)
          ? meta.customerChangedFields
          : [];
      const customerChangedBathroom = changedList.some(
        (entry) => asRecord(entry).field === 'details.bathroomCount'
      );
      if (customerChangedBathroom) {
        return 'CUSTOMER_SUBMITTED';
      }
      continue;
    }
    if (eventType !== 'EDIT_CURATED' && eventType !== 'CURATION_UPDATED') {
      continue;
    }
    if (!rev.staffUserId || typeof rev.staffUserId !== 'string' || !rev.staffUserId.trim()) {
      continue;
    }
    const meta = asRecord(rev.metadata);
    const staffRole = String(meta.staffRole || meta.actorRole || '').toUpperCase();
    if (
      !AUTHORIZED_CURATION_STAFF_ROLES.has(staffRole) ||
      !hasCapability(staffRole as any, 'submission.editCurated')
    ) {
      continue;
    }
    const fieldChanges = Array.isArray(meta.fieldChanges) ? meta.fieldChanges : [];
    const matchedBathroomEdit = fieldChanges.find((fc) => {
      const rec = asRecord(fc);
      return rec.field === 'details.bathroomCount' && rec.after === effectiveBathroom;
    });
    if (matchedBathroomEdit) {
      return 'STAFF_CURATED';
    }
  }

  return 'CUSTOMER_SUBMITTED';
}

function normalizeSubmissionMediaCategoryStrict(raw: unknown): CanonicalListingMediaCategory {
  if (raw === undefined || raw === null || raw === '') {
    return 'GALLERY';
  }
  if (typeof raw !== 'string') {
    throw new SubmissionMappingError(
      'INVALID_MEDIA_CATEGORY',
      'Media item category must be a string.'
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) return 'GALLERY';

  // Customer submission UI labels -> canonical 12-value listing media categories
  const submissionLabelMap: Record<string, CanonicalListingMediaCategory> = {
    'LIVING ROOM': 'LIVING',
    'MASTER BEDROOM': 'BEDROOM',
    'BALCONY / VIEW': 'BALCONY',
    'BALCONY/VIEW': 'BALCONY',
    'BUILDING EXTERIOR': 'EXTERIOR',
    'PLOT VIEW': 'EXTERIOR',
    'FLOOR PLAN': 'FLOOR_PLAN',
    'PROPERTY': 'GALLERY',
    'OTHER': 'GALLERY',
  };
  const upperLabel = trimmed.toUpperCase();
  if (submissionLabelMap[upperLabel]) {
    return submissionLabelMap[upperLabel];
  }

  const normalized = normalizeListingMediaCategory(trimmed);
  if (!normalized.valid) {
    throw new SubmissionMappingError('INVALID_MEDIA_CATEGORY', normalized.error);
  }
  return normalized.value;
}

function resolveAmenitiesStrict(
  rawRefs: unknown,
  availableAmenities: AvailableAmenityRecord[]
): string[] {
  if (!Array.isArray(rawRefs) || rawRefs.length === 0) {
    return [];
  }

  const byId = new Map<string, AvailableAmenityRecord>();
  const bySlug = new Map<string, AvailableAmenityRecord>();
  const byNameLower = new Map<string, AvailableAmenityRecord>();

  for (const a of availableAmenities) {
    if (!a || !a.id) continue;
    byId.set(a.id, a);
    if (a.slug) {
      bySlug.set(a.slug.toLowerCase(), a);
      const norm = normalizeAmenitySlug(a.slug);
      if (norm) bySlug.set(norm, a);
    }
    if (a.name) {
      byNameLower.set(a.name.trim().toLowerCase(), a);
    }
  }

  const resolvedIds: string[] = [];
  const seenIds = new Set<string>();
  const unresolved: string[] = [];

  for (const rawRef of rawRefs) {
    if (typeof rawRef !== 'string') continue;
    const trimmed = rawRef.trim();
    if (!trimmed) continue;

    let match: AvailableAmenityRecord | undefined = byId.get(trimmed);

    if (!match) {
      const normalized = normalizeAmenitySlug(trimmed);
      match = bySlug.get(trimmed.toLowerCase()) || bySlug.get(normalized);

      if (!match) {
        const canonical = resolveCanonicalAmenitySlug(trimmed);
        match = bySlug.get(canonical);
      }

      if (!match) {
        const equivalents = getEquivalentAmenitySlugs(trimmed);
        if (trimmed.toLowerCase() === 'security-cctv' || trimmed.toLowerCase() === '24x7-security-cctv') {
          equivalents.push('cctv-surveillance', '24-7-gated-security');
        } else if (trimmed.toLowerCase() === 'cctv-surveillance') {
          equivalents.push('security-cctv');
        }
        for (const eqSlug of equivalents) {
          const hit = bySlug.get(eqSlug) || bySlug.get(normalizeAmenitySlug(eqSlug));
          if (hit) {
            match = hit;
            break;
          }
        }
      }

      if (!match) {
        match = byNameLower.get(trimmed.toLowerCase());
      }
    }

    if (!match) {
      unresolved.push(trimmed);
      continue;
    }

    if (!seenIds.has(match.id)) {
      seenIds.add(match.id);
      resolvedIds.push(match.id);
    }
  }

  if (unresolved.length > 0) {
    throw new SubmissionMappingError(
      'UNRESOLVED_AMENITY_REFERENCES',
      `UNRESOLVED_AMENITY_REFERENCES: Cannot publish submission because the following amenities could not be resolved to canonical catalogue entries: ${unresolved.join(', ')}.`,
      400,
      { unresolvedAmenities: unresolved }
    );
  }

  return resolvedIds;
}

function parseValidatedStructuralIntSpec(
  raw: unknown,
  fieldLabel: string,
  min: number,
  max: number
): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const parsed = parseOptionalNumber(raw);
  if (parsed === null) return null;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new SubmissionMappingError(
      'INVALID_STRUCTURAL_SPEC',
      `${fieldLabel} must be a whole number between ${min} and ${max}.`,
      400,
      { fieldErrors: { [`details.${fieldLabel}`]: `${fieldLabel} must be between ${min} and ${max}.` } }
    );
  }
  return parsed;
}

function resolveFurnishingsStrict(
  rawItems: unknown,
  propertyType: PropertyType,
  availableFurnishingItems?: FurnishingItem[]
): ValidatedListingFurnishingEntry[] {
  if (rawItems === undefined || rawItems === null) {
    return [];
  }
  if (!Array.isArray(rawItems)) {
    throw new SubmissionMappingError(
      'INVALID_FURNISHING_ITEMS',
      'Furnishings must be provided as an array of canonical furnishing items.'
    );
  }
  if (rawItems.length === 0) {
    return [];
  }
  if (propertyType === 'PLOT') {
    throw new SubmissionMappingError(
      'INVALID_FURNISHING_ITEMS',
      'Furnishing items are not applicable to residential plots.',
      400,
      { fieldErrors: { 'details.furnishings': 'Furnishing items are not applicable to residential plots.' } }
    );
  }

  const catalogue = Array.isArray(availableFurnishingItems) ? availableFurnishingItems : [];
  const byId = new Map<string, FurnishingItem>();
  const bySlug = new Map<string, FurnishingItem>();
  const byNameLower = new Map<string, FurnishingItem>();

  for (const item of catalogue) {
    if (!item || !item.id) continue;
    byId.set(item.id, item);
    if (item.slug) {
      bySlug.set(item.slug.trim().toLowerCase(), item);
    }
    if (item.name) {
      byNameLower.set(item.name.trim().toLowerCase(), item);
      const slugged = slugifyFurnishingName(item.name);
      if (slugged && !bySlug.has(slugged)) {
        bySlug.set(slugged, item);
      }
    }
  }

  const resolvedEntries: ValidatedListingFurnishingEntry[] = [];
  const seenItemIds = new Set<string>();
  const unresolved: string[] = [];

  for (let idx = 0; idx < rawItems.length; idx++) {
    const raw = rawItems[idx];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new SubmissionMappingError(
        'INVALID_FURNISHING_ITEMS',
        `Furnishing entry at index ${idx} must be an object.`
      );
    }
    const entry = raw as Record<string, unknown>;
    const rawId = typeof entry.furnishingItemId === 'string' ? entry.furnishingItemId.trim() : '';
    const rawSlug = typeof entry.slug === 'string' ? entry.slug.trim() : '';
    const rawName = typeof entry.name === 'string' ? entry.name.trim() : '';

    let catalogueItem: FurnishingItem | undefined;
    if (rawId) {
      catalogueItem = byId.get(rawId);
    }
    if (!catalogueItem && rawSlug) {
      catalogueItem =
        bySlug.get(rawSlug.toLowerCase()) || bySlug.get(slugifyFurnishingName(rawSlug));
    }
    if (!catalogueItem && rawName) {
      catalogueItem =
        byNameLower.get(rawName.toLowerCase()) || bySlug.get(slugifyFurnishingName(rawName));
    }

    if (!catalogueItem) {
      unresolved.push(rawId || rawSlug || rawName || `#${idx + 1}`);
      continue;
    }

    if (seenItemIds.has(catalogueItem.id)) {
      throw new SubmissionMappingError(
        'INVALID_FURNISHING_ITEMS',
        `Duplicate furnishing item "${catalogueItem.name}" is not permitted.`
      );
    }
    seenItemIds.add(catalogueItem.id);

    const quantityRaw =
      entry.quantity === undefined || entry.quantity === null || entry.quantity === ''
        ? 1
        : entry.quantity;

    try {
      const validated = validateUpsertListingFurnishingInput(
        {
          furnishingItemId: catalogueItem.id,
          quantity: quantityRaw as number | string,
          unit: (entry.unit as any) ?? catalogueItem.defaultUnit,
          brand: (entry.brand as string | null | undefined) ?? null,
          condition: (entry.condition as any) ?? null,
          specification: (entry.specification as string | null | undefined) ?? null,
          internalNotes: (entry.internalNotes as string | null | undefined) ?? null,
          sortOrder:
            entry.sortOrder !== undefined && entry.sortOrder !== null && entry.sortOrder !== ''
              ? Number(entry.sortOrder)
              : idx,
        },
        catalogueItem
      );
      resolvedEntries.push(validated);
    } catch (err) {
      if (err instanceof FurnishingValidationError) {
        throw new SubmissionMappingError('INVALID_FURNISHING_ITEMS', err.message, 400);
      }
      throw err;
    }
  }

  if (unresolved.length > 0) {
    throw new SubmissionMappingError(
      'UNRESOLVED_FURNISHING_REFERENCES',
      `UNRESOLVED_FURNISHING_REFERENCES: Cannot publish submission because the following furnishing items could not be resolved to canonical catalogue entries: ${unresolved.join(', ')}.`,
      400,
      { unresolvedFurnishings: unresolved }
    );
  }

  return resolvedEntries;
}

/**
 * Pure, deterministic submission-to-listing converter implementing Phase 2C Section 5.2
 * and all binding Product Decisions (1-5) & Final Corrections (1-5).
 *
 * Guarantees:
 * - Never mutates `originalPayload`
 * - Never copies `location.address` (private street address) into ANY listing field or description (Decision 1)
 * - Enforces mandatory Carpet Area (> 0) for newly published non-Plot listings & Plot Area rules (Decision 2)
 * - Separates legacy `CORNER_PLOT` facing from compass direction & validates eligibility (Decision 3 / Correction 3)
 * - Enforces mutual exclusivity (`projectId` vs `locationId`) & 4-case standalone locality validation (Decision 4 / Correction 2)
 * - Never auto-generates `configuration` name (Correction 1)
 * - Enforces provenance-aware Bathroom Count (`CUSTOMER_SUBMITTED`: 1..10; verified `STAFF_CURATED`: 1..30) (Correction 5)
 * - Records deferred pre-0021 structural specs into structured audit metadata without concatenating into `description`
 * - Fails explicitly on unresolved amenities (`UNRESOLVED_AMENITY_REFERENCES`), zero silent drops, zero fabrication
 * - Keeps Furnishings completely separate (`furnishings: []`)
 * - Normalizes media onto canonical 12-value taxonomy with deterministic single `isFeatured` cover photo
 */
export async function mapSubmissionToListingInput(
  params: MapSubmissionToListingParams
): Promise<MappedSubmissionListingInput> {
  const {
    submission,
    mediaAssets = [],
    reviews = [],
    availableAmenities,
    availableFurnishingItems,
    findProjectById,
    findProjectConfigurationsByProjectId,
    findLocationById,
    actor,
    customLocalityException,
  } = params;

  const listingType = String(submission.listingType || '').toUpperCase();
  if (listingType !== 'RESALE' && listingType !== 'RENTAL') {
    throw new SubmissionMappingError(
      'INVALID_LISTING_TYPE',
      `Unsupported submission listingType '${String(submission.listingType)}'.`
    );
  }

  // Deterministically resolve effective payload:
  // Latest customer resubmission (`payload`) supersedes stale `originalPayload` and stale pre-resubmission
  // `curatedPayload` for customer-changed fields, while preserving non-conflicting & post-resubmission staff curations.
  const precedenceResult = resolveEffectiveSubmissionPayload({
    payload: submission.payload,
    originalPayload: submission.originalPayload,
    curatedPayload: submission.curatedPayload,
    reviews,
  });

  const baseOriginal = precedenceResult.originalPayload;
  const merged: Record<string, unknown> = {
    listingType,
    ...precedenceResult.effectivePayload,
  };

  const loc = asRecord(merged.location);
  const det = asRecord(merged.details);
  const warnings: string[] = [];

  // 1. Property Type & Classification (with Correction 1: never auto-generate `configuration`)
  const rawPropertyType = String(merged.propertyType || det.propertyType || 'APARTMENT')
    .trim()
    .toUpperCase();
  if (!(CANONICAL_PROPERTY_TYPES as readonly string[]).includes(rawPropertyType)) {
    throw new SubmissionMappingError(
      'INVALID_PROPERTY_TYPE',
      `Invalid propertyType '${rawPropertyType}'. Allowed values: ${CANONICAL_PROPERTY_TYPES.join(', ')}.`
    );
  }
  const propertyType = rawPropertyType as PropertyType;

  // Resolve bedroomCount carefully (preserve undefined vs explicit null vs numeric)
  let rawBedroomCount: unknown =
    det.bedroomCount !== undefined ? det.bedroomCount : det.bedrooms;
  if (typeof rawBedroomCount === 'string' && rawBedroomCount.trim() !== '') {
    const parsed = Number(rawBedroomCount.trim());
    rawBedroomCount = Number.isFinite(parsed) ? parsed : rawBedroomCount;
  }

  let classification;
  try {
    classification = resolveAndValidateListingClassification(
      {
        propertyType,
        rawTypology: det.typology,
        rawBedroomCount,
        rawConfiguration: det.configuration,
      },
      ClassificationValidationError
    );
  } catch (err: any) {
    throw new SubmissionMappingError(
      'INVALID_CLASSIFICATION',
      err?.message || 'Invalid property classification.'
    );
  }

  // 2. Pricing validation
  let askingPrice: number | null = null;
  let monthlyRent: number | null = null;
  let maintenance: number | null = null;
  let securityDeposit: number | null = null;

  if (listingType === 'RESALE') {
    const parsedPrice = parseOptionalNumber(
      det.askingPrice !== undefined ? det.askingPrice : det.expectedPrice
    );
    if (parsedPrice === null || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      throw new SubmissionMappingError(
        'INVALID_PRICING',
        'Asking price must be a positive number for RESALE listings.'
      );
    }
    askingPrice = parsedPrice;
  } else {
    const parsedRent = parseOptionalNumber(det.monthlyRent);
    if (parsedRent === null || !Number.isFinite(parsedRent) || parsedRent <= 0) {
      throw new SubmissionMappingError(
        'INVALID_PRICING',
        'Monthly rent must be a positive number for RENTAL listings.'
      );
    }
    monthlyRent = parsedRent;

    const parsedMaintenance = parseOptionalNumber(det.maintenance);
    if (parsedMaintenance !== null) {
      if (!Number.isFinite(parsedMaintenance) || parsedMaintenance < 0) {
        throw new SubmissionMappingError(
          'INVALID_PRICING',
          'Maintenance must be a non-negative number.'
        );
      }
      maintenance = parsedMaintenance;
    }

    const parsedDeposit = parseOptionalNumber(det.securityDeposit);
    if (parsedDeposit !== null) {
      if (!Number.isFinite(parsedDeposit) || parsedDeposit < 0) {
        throw new SubmissionMappingError(
          'INVALID_PRICING',
          'Security deposit must be a non-negative number.'
        );
      }
      securityDeposit = parsedDeposit;
    }
  }

  // 3. Area Policy (Decision 2: strictly require Carpet Area > 0 on newly published non-Plot listings)
  const rawCarpetArea = parseOptionalNumber(det.carpetArea);
  const rawBuiltUpArea = parseOptionalNumber(det.builtUpArea);
  const rawSuperBuiltUpArea = parseOptionalNumber(det.superBuiltUpArea);
  const rawPlotArea = parseOptionalNumber(det.plotArea);

  const areaValidation = validateCanonicalAreas({
    propertyType,
    typology: classification.typology,
    carpetArea: rawCarpetArea,
    builtUpArea: rawBuiltUpArea,
    superBuiltUpArea: rawSuperBuiltUpArea,
    plotArea: rawPlotArea,
    allowLegacyNullCarpetArea: false,
  });

  if (!areaValidation.valid) {
    throw new SubmissionMappingError(
      'INVALID_AREAS',
      areaValidation.errors.join(' '),
      400,
      { fieldErrors: areaValidation.fieldErrors }
    );
  }

  // 4. Geography: Mutual Exclusivity (`projectId` vs `locationId`) & 4-Case Standalone Locality (Decision 4 / Correction 2)
  const rawProjectId =
    typeof loc.projectId === 'string' && loc.projectId.trim().length > 0
      ? loc.projectId.trim()
      : null;

  let projectId: UuidString | null = null;
  let projectConfigurationId: UuidString | null = null;
  let locationId: UuidString | null = null;
  let inheritedProjectLocationId: string | null = null;
  let projectNameForSlug: string | null = null;
  let locationNameForSlug: string | null = null;
  let customLocalityDisplay: string | null = null;
  let customProjectDisplay: string | null = null;
  let latitude: number | null = null;
  let longitude: number | null = null;
  let geometry: string | null = null;
  let customLocalityExceptionAudit: CustomLocalityExceptionAuditRecord | null = null;

  // NEVER read `loc.address` (Decision 1: private street address excluded entirely from listing architecture)
  const publicLocalityCandidate =
    parseOptionalString(loc.customLocalityDisplay, 160) ||
    parseOptionalString(loc.locality, 160);
  const publicProjectCandidate =
    parseOptionalString(loc.customProjectDisplay, 160) ||
    parseOptionalString(loc.projectName, 160);

  if (rawProjectId) {
    if (!isValidUuid(rawProjectId, false)) {
      throw new SubmissionMappingError(
        'INVALID_PROJECT_ID_FORMAT',
        `INVALID_PROJECT_ID_FORMAT: projectId '${rawProjectId}' is not a valid UUID.`
      );
    }
    const project = await findProjectById(rawProjectId);
    if (!project) {
      throw new SubmissionMappingError(
        'PROJECT_NOT_FOUND',
        `PROJECT_NOT_FOUND: Project '${rawProjectId}' does not exist.`
      );
    }
    projectId = project.id as UuidString;
    projectNameForSlug = project.name;
    inheritedProjectLocationId = project.locationId ?? null;

    // Validate optional projectConfigurationId ownership against project
    let projectConfigs = project.configurations ?? null;
    const rawProjectConfigId =
      det.projectConfigurationId !== undefined
        ? det.projectConfigurationId
        : loc.projectConfigurationId;
    if (
      rawProjectConfigId !== undefined &&
      rawProjectConfigId !== null &&
      rawProjectConfigId !== '' &&
      !projectConfigs &&
      findProjectConfigurationsByProjectId
    ) {
      projectConfigs = await findProjectConfigurationsByProjectId(project.id);
    }

    try {
      const resolvedConfigId = resolveProjectConfigurationId(
        {
          effectiveProjectId: project.id,
          rawProjectConfigurationId: rawProjectConfigId,
          projectConfigurations: projectConfigs,
        },
        ClassificationValidationError
      );
      projectConfigurationId = resolvedConfigId as UuidString | null;
    } catch (err: any) {
      throw new SubmissionMappingError(
        'INVALID_PROJECT_CONFIGURATION',
        err?.message || 'Invalid projectConfigurationId.'
      );
    }

    // Mutual exclusivity: project-linked listing MUST have locationId = null and null coordinates
    locationId = null;
    latitude = null;
    longitude = null;
    geometry = null;
    customLocalityDisplay = null;
    customProjectDisplay = null;
  } else {
    // Standalone listing: ensure projectConfigurationId is not set
    const rawProjectConfigId =
      det.projectConfigurationId !== undefined
        ? det.projectConfigurationId
        : loc.projectConfigurationId;
    if (rawProjectConfigId !== undefined && rawProjectConfigId !== null && String(rawProjectConfigId).trim() !== '') {
      throw new SubmissionMappingError(
        'INVALID_PROJECT_CONFIGURATION',
        'Standalone listings cannot reference a projectConfigurationId.'
      );
    }

    const locationResolution = await resolveStandaloneLocationCase(
      loc.locationId,
      findLocationById
    );

    if (locationResolution.case === 'CASE_B_INVALID_UUID') {
      throw new SubmissionMappingError(
        'INVALID_LOCATION_ID_FORMAT',
        locationResolution.message,
        400
      );
    }

    if (locationResolution.case === 'CASE_C_NOT_FOUND') {
      throw new SubmissionMappingError(
        'LOCATION_NOT_FOUND',
        locationResolution.message,
        400
      );
    }

    if (locationResolution.case === 'CASE_A_CUSTOM_LOCALITY') {
      // Only SUPER_ADMIN with explicit audited exception & non-empty public customLocalityDisplay
      if (!actor || actor.role !== 'SUPER_ADMIN') {
        throw new SubmissionMappingError(
          'CANONICAL_LOCALITY_REQUIRED',
          'CANONICAL_LOCALITY_REQUIRED: Standalone submissions require a verified canonical locationId. Only SUPER_ADMIN may publish an audited custom-locality exception.',
          400
        );
      }
      if (!customLocalityException || customLocalityException.authorized !== true) {
        throw new SubmissionMappingError(
          'CANONICAL_LOCALITY_REQUIRED',
          'CANONICAL_LOCALITY_REQUIRED: Explicit SUPER_ADMIN customLocalityException approval is required to publish without a canonical locationId.',
          400
        );
      }
      const trimmedReason =
        typeof customLocalityException.reason === 'string'
          ? customLocalityException.reason.trim()
          : '';
      if (trimmedReason.length < MIN_EXCEPTION_REASON_LENGTH) {
        throw new SubmissionMappingError(
          'CANONICAL_LOCALITY_REQUIRED',
          `CANONICAL_LOCALITY_REQUIRED: Exception reason must be at least ${MIN_EXCEPTION_REASON_LENGTH} characters.`,
          400
        );
      }
      if (!publicLocalityCandidate) {
        throw new SubmissionMappingError(
          'CANONICAL_LOCALITY_REQUIRED',
          'CANONICAL_LOCALITY_REQUIRED: A non-empty public customLocalityDisplay (locality name, never street address) is required for SUPER_ADMIN custom-locality publication.',
          400
        );
      }

      locationId = null;
      customLocalityDisplay = publicLocalityCandidate;
      locationNameForSlug = publicLocalityCandidate;
      customLocalityExceptionAudit = {
        action: 'CUSTOM_LOCALITY_EXCEPTION',
        actorId: actor.id,
        actorRole: actor.role,
        reason: trimmedReason,
        customLocalityDisplay: publicLocalityCandidate,
      };
    } else {
      // Case D: Verified canonical location
      locationId = locationResolution.locationId;
      locationNameForSlug = locationResolution.location.name;
      customLocalityDisplay =
        publicLocalityCandidate &&
        publicLocalityCandidate.toLowerCase() !== locationResolution.location.name.toLowerCase()
          ? publicLocalityCandidate
          : null;
    }

    customProjectDisplay = publicProjectCandidate;

    // Coarsen standalone coordinates to 3 decimals if both provided
    const parsedLat = parseOptionalNumber(loc.latitude);
    const parsedLng = parseOptionalNumber(loc.longitude);
    if ((parsedLat === null) !== (parsedLng === null)) {
      throw new SubmissionMappingError(
        'INVALID_COORDINATES',
        'Both latitude and longitude must be provided together.'
      );
    }
    if (parsedLat !== null && parsedLng !== null) {
      if (!isValidCoordinate(parsedLat, parsedLng)) {
        throw new SubmissionMappingError(
          'INVALID_COORDINATES',
          'Latitude must be between -90 and 90 and longitude between -180 and 180.'
        );
      }
      latitude = coarsenCoordinate(parsedLat);
      longitude = coarsenCoordinate(parsedLng);
      geometry = `POINT(${longitude} ${latitude})`;
    }
  }

  // 5. Facing & Corner Plot Separation (Decision 3 / Correction 3)
  const facingResult = normalizeFacingDirection(det.facing, {
    allowLegacyCornerPlot: true,
    defaultFacing: 'UNKNOWN',
  });
  if (!facingResult.valid) {
    throw new SubmissionMappingError('INVALID_FACING', facingResult.error);
  }
  const facing = facingResult.value;
  const isCornerPlotRequested =
    det.isCornerPlot === true || facingResult.legacyCornerPlotDetected;
  const cornerPlotEligible = isCornerPlotAllowedForClassification(
    propertyType,
    classification.typology
  );

  let effectiveIsCornerPlot: boolean | null = null;
  if (isCornerPlotRequested) {
    if (!cornerPlotEligible) {
      throw new SubmissionMappingError(
        'CORNER_PLOT_INELIGIBLE',
        `Corner Plot is not allowed for ${propertyType} (${classification.typology}).`
      );
    }
    effectiveIsCornerPlot = true;
    if (facingResult.legacyCornerPlotDetected) {
      warnings.push('LEGACY_CORNER_PLOT_FACING');
    }
  } else if (det.isCornerPlot === false) {
    // Migration 0021 CHECK constraint requires is_corner_plot IS NULL for ineligible property types (e.g. APARTMENT)
    effectiveIsCornerPlot = cornerPlotEligible ? false : null;
  }

  // 6. Provenance-Aware Bathroom Count (Correction 5 + Final Validation Correction)
  const bathroomCountProvenance = resolveBathroomCountProvenance(
    baseOriginal,
    merged,
    reviews
  );
  const rawBathroomCount =
    det.bathroomCount === '' || det.bathroomCount === undefined
      ? null
      : typeof det.bathroomCount === 'string'
        ? Number(det.bathroomCount.trim())
        : det.bathroomCount;

  const bathroomValidation = validateCanonicalBathroomCount({
    propertyType,
    bathroomCount: rawBathroomCount,
    provenance: bathroomCountProvenance,
  });
  if (!bathroomValidation.valid) {
    throw new SubmissionMappingError('INVALID_BATHROOM_COUNT', bathroomValidation.error);
  }

  // 7. Lossless normalization for FloorCategory, Furnishing, Possession, Dates, Lease/Notice
  const floorResult = normalizeFloorCategory(
    propertyType === 'PLOT' ? null : det.floorCategory
  );
  if (!floorResult.valid) {
    throw new SubmissionMappingError('INVALID_FLOOR_CATEGORY', floorResult.error);
  }

  const rawFurnishingStatus =
    det.furnishing !== undefined ? det.furnishing : det.furnishingStatus;
  const furnishingResult = normalizeFurnishingStatus(
    propertyType === 'PLOT' ? null : rawFurnishingStatus
  );
  if (!furnishingResult.valid) {
    throw new SubmissionMappingError('INVALID_FURNISHING_STATUS', furnishingResult.error);
  }

  const possessionResult = normalizePossessionStatus(
    det.possessionStatus !== undefined ? det.possessionStatus : det.possession,
    'READY'
  );
  if (!possessionResult.valid) {
    throw new SubmissionMappingError('INVALID_POSSESSION_STATUS', possessionResult.error);
  }

  const possessionDate =
    listingType === 'RESALE'
      ? parseListingDate(det.possessionDate as any, 'Possession date') ?? null
      : null;
  const availabilityDate =
    listingType === 'RENTAL'
      ? parseListingDate(det.availabilityDate as any, 'Availability date') ?? null
      : null;
  const leaseDuration =
    listingType === 'RENTAL' ? parseOptionalString(det.leaseDuration, 60) : null;
  const noticePeriod =
    listingType === 'RENTAL' ? parseOptionalString(det.noticePeriod, 60) : null;

  // 8. Migration 0021 Structural Specs & Curated Headline (persisted as first-class fields + audit snapshot)
  const bathroomCount: number | null = bathroomValidation.value;

  const hasBalconiesKey =
    Object.prototype.hasOwnProperty.call(det, 'balconies') &&
    det.balconies !== undefined &&
    det.balconies !== null &&
    det.balconies !== '';
  const rawBalconyCandidate = hasBalconiesKey ? det.balconies : det.balconyCount;
  const balconyCount: number | null =
    propertyType === 'PLOT'
      ? null
      : parseValidatedStructuralIntSpec(rawBalconyCandidate, 'balconyCount', 0, 20);

  const totalFloors: number | null =
    propertyType === 'PLOT'
      ? null
      : parseValidatedStructuralIntSpec(det.totalFloors, 'totalFloors', 1, 200);

  const coveredParking: number | null =
    propertyType === 'PLOT'
      ? null
      : parseValidatedStructuralIntSpec(det.coveredParking, 'coveredParking', 0, 20);

  const openParking: number | null =
    propertyType === 'PLOT'
      ? null
      : parseValidatedStructuralIntSpec(det.openParking, 'openParking', 0, 20);

  const propertyAgeYears: number | null =
    propertyType === 'PLOT'
      ? null
      : parseValidatedStructuralIntSpec(det.propertyAgeYears, 'propertyAgeYears', 0, 200);

  const isCornerPlot: boolean | null = effectiveIsCornerPlot;

  const rawHeadlineCandidate =
    det.headline !== undefined
      ? det.headline
      : det.title !== undefined
        ? det.title
        : merged.headline !== undefined
          ? merged.headline
          : merged.title;
  let headline: string | null = null;
  if (typeof rawHeadlineCandidate === 'string') {
    const trimmedHeadline = rawHeadlineCandidate.trim();
    if (trimmedHeadline.length > 200) {
      throw new SubmissionMappingError(
        'INVALID_STRUCTURAL_SPEC',
        'Headline must be 200 characters or fewer.',
        400,
        { fieldErrors: { 'details.headline': 'Headline must be 200 characters or fewer.' } }
      );
    }
    headline = trimmedHeadline.length > 0 ? trimmedHeadline : null;
  }

  // Retain structured audit snapshot for backwards compatibility and audit trails
  const deferredFields: DeferredStructuralSpecsAuditMetadata['fields'] = {};
  if (bathroomCount !== null) {
    deferredFields.bathroomCount = bathroomCount;
    deferredFields.bathroomCountProvenance = bathroomCountProvenance;
  }
  if (balconyCount !== null) {
    deferredFields.balconies = balconyCount;
  }
  if (totalFloors !== null) {
    deferredFields.totalFloors = totalFloors;
  }
  if (coveredParking !== null) {
    deferredFields.coveredParking = coveredParking;
  }
  if (openParking !== null) {
    deferredFields.openParking = openParking;
  }
  if (propertyAgeYears !== null) {
    deferredFields.propertyAgeYears = propertyAgeYears;
  }
  if (isCornerPlot === true) {
    deferredFields.isCornerPlot = true;
  }

  const deferredAuditMetadata: DeferredStructuralSpecsAuditMetadata | null =
    Object.keys(deferredFields).length > 0
      ? {
          code: 'PRE_0021_STRUCTURAL_SPECS_DEFERRED',
          fields: deferredFields,
        }
      : null;

  // 9. Strict Amenity Resolution & Optional Item-Level Furnishing Resolution (zero fabrication, zero silent drops)
  const amenityIds = resolveAmenitiesStrict(det.amenities, availableAmenities);
  const furnishings =
    furnishingResult.value === 'UNFURNISHED'
      ? []
      : resolveFurnishingsStrict(
          det.furnishings,
          propertyType,
          availableFurnishingItems
        );

  // 10. Media Normalization (12-value taxonomy + deterministic single cover photo)
  const activeMedia = [...mediaAssets]
    .filter((m) => m && m.processingStatus !== 'DELETED' && m.processingStatus !== 'REMOVED')
    .sort((a, b) => {
      const sortDiff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      if (sortDiff !== 0) return sortDiff;
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return ta - tb;
    });

  let featuredIndex = activeMedia.findIndex((m) => Boolean(m.isFeatured));
  if (featuredIndex < 0 && activeMedia.length > 0) {
    featuredIndex = 0;
  }

  const media: NormalizedListingMediaInput[] = activeMedia.map((m, idx) => {
    const rawUrl = m.watermarkedUrl || m.url || m.webpUrl || m.originalUrl || '';
    const normalizedUrl = normalizeMediaPublicUrl(rawUrl) || rawUrl;
    const category = normalizeSubmissionMediaCategoryStrict(m.category);
    return {
      sourceMediaAssetId: m.id,
      url: normalizedUrl,
      category,
      caption: parseOptionalString(m.caption, 200),
      sortOrder: idx,
      isFeatured: idx === featuredIndex,
    };
  });

  // 11. Copy & Listing Party (strictly excludes location.address)
  const description = parseOptionalString(det.description, 4000);
  const listingPartyType: ListingPartyType =
    String(submission.listingSource || '').toUpperCase() === 'PARTNER'
      ? 'LISTING_PARTNER'
      : 'OWNER';
  const listingPartyDisplayName =
    parseOptionalString(asRecord(merged.contact).displayName, 120) ||
    (listingPartyType === 'LISTING_PARTNER' ? 'Listing Partner' : 'Owner Listed');

  return {
    listingType,
    propertyType,
    typology: classification.typology,
    bedroomCount: classification.bedroomCount,
    configuration: classification.configuration,
    projectId,
    projectConfigurationId,
    locationId,
    inheritedProjectLocationId,
    projectNameForSlug,
    locationNameForSlug,
    customLocalityDisplay,
    customProjectDisplay,
    latitude,
    longitude,
    geometry,
    carpetArea: areaValidation.carpetArea,
    builtUpArea: areaValidation.builtUpArea,
    superBuiltUpArea: areaValidation.superBuiltUpArea,
    plotArea: areaValidation.plotArea,
    furnishing: furnishingResult.value,
    facing,
    floorCategory: floorResult.value,
    possession: possessionResult.value,
    possessionDate,
    availabilityDate,
    leaseDuration,
    noticePeriod,
    askingPrice,
    monthlyRent,
    maintenance,
    securityDeposit,
    bathroomCount,
    balconyCount,
    coveredParking,
    openParking,
    propertyAgeYears,
    totalFloors,
    isCornerPlot,
    headline,
    description,
    listingPartyType,
    listingPartyDisplayName,
    amenityIds,
    furnishings,
    media,
    warnings,
    curationConflicts: precedenceResult.curationConflicts,
    deferredAuditMetadata,
    customLocalityExceptionAudit,
    bathroomCountProvenance,
  };
}
