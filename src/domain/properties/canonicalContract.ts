import type {
  ConfigurationTypology,
  FacingDirection,
  FloorCategory,
  FurnishingStatus,
  ListingPartyType,
  PossessionStatus,
  PropertyType,
} from '../projects/entities/resaleEntities';
import { CONFIGURATION_TYPOLOGIES } from '../projects/typology';

/**
 * Branded string type for PostgreSQL `uuid` columns:
 * `projects.id`, `locations.id`, `project_configurations.id`,
 * `amenities.id`, `furnishing_items.id`, `developers.id`.
 */
export type UuidString = string & { readonly __brand: 'UuidString' };

/**
 * Branded string type for opaque PostgreSQL `text` primary keys:
 * `resale_listings.id`, `rental_listings.id`, `property_submissions.id`,
 * `resale_listing_media.id`, `rental_listing_media.id`, `media_assets.id`, `customers.id`.
 * NEVER apply UUID validation to EntityTextId columns.
 */
export type EntityTextId = string & { readonly __brand: 'EntityTextId' };

/**
 * Strict RFC-4122 / PostgreSQL UUID matcher (versions 1-8, standard variant bits).
 */
export const RFC4122_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Broad PostgreSQL UUID syntax matcher (allows nil/test UUIDs formatted as 8-4-4-4-12 hex
 * while rejecting arbitrary strings like 'loc-salt-lake' or 'non-uuid').
 */
export const POSTGRES_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown, strictRfc4122 = true): value is UuidString {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return strictRfc4122 ? RFC4122_UUID_REGEX.test(trimmed) : POSTGRES_UUID_REGEX.test(trimmed);
}

export function assertValidUuid<TError extends Error>(
  value: unknown,
  fieldLabel: string,
  ErrorClass: new (message: string) => TError,
  strictRfc4122 = true
): UuidString {
  if (!isValidUuid(value, strictRfc4122)) {
    throw new ErrorClass(
      `Invalid ${fieldLabel} '${String(value)}'. Expected a valid RFC-4122 UUID.`
    );
  }
  return value.trim() as UuidString;
}

export const CANONICAL_PROPERTY_TYPES: readonly PropertyType[] = [
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'DUPLEX',
  'PENTHOUSE',
  'PLOT',
] as const;

export const CUSTOMER_ALLOWED_PROPERTY_TYPES = [
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'DUPLEX',
  'PENTHOUSE',
  'PLOT',
] as const;
export type CustomerPropertyType = (typeof CUSTOMER_ALLOWED_PROPERTY_TYPES)[number];

export interface CanonicalPropertyTypeOption {
  value: PropertyType;
  label: string;
}

export const CANONICAL_PROPERTY_TYPE_OPTIONS: readonly CanonicalPropertyTypeOption[] = [
  { value: 'APARTMENT', label: 'Apartment' },
  { value: 'FLAT', label: 'Flat' },
  { value: 'VILLA', label: 'Villa' },
  { value: 'INDEPENDENT_HOUSE', label: 'Independent House' },
  { value: 'DUPLEX', label: 'Duplex' },
  { value: 'PENTHOUSE', label: 'Penthouse' },
  { value: 'PLOT', label: 'Residential Plot' },
] as const;

export const CANONICAL_PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  APARTMENT: 'Apartment',
  FLAT: 'Flat',
  VILLA: 'Villa',
  INDEPENDENT_HOUSE: 'Independent House',
  DUPLEX: 'Duplex',
  PENTHOUSE: 'Penthouse',
  PLOT: 'Residential Plot',
};

export function formatCanonicalPropertyTypeLabel(value: string | null | undefined): string {
  if (!value) return 'Property';
  const upper = value.trim().toUpperCase() as PropertyType;
  if (upper in CANONICAL_PROPERTY_TYPE_LABELS) {
    return CANONICAL_PROPERTY_TYPE_LABELS[upper];
  }
  return value.replace(/_/g, ' ');
}

export function isCanonicalPropertyType(value: unknown): value is PropertyType {
  return (
    typeof value === 'string' &&
    (CANONICAL_PROPERTY_TYPES as readonly string[]).includes(value.trim().toUpperCase())
  );
}

export const CANONICAL_TYPOLOGIES: readonly ConfigurationTypology[] = CONFIGURATION_TYPOLOGIES;

export const CANONICAL_TYPOLOGY_LABELS: Record<ConfigurationTypology, string> = {
  APARTMENT: 'Apartment',
  STUDIO: 'Studio',
  DUPLEX: 'Duplex',
  PENTHOUSE: 'Penthouse',
  VILLA: 'Villa',
  BUNGALOW: 'Bungalow',
  OTHER: 'Other / Plot',
};

export function formatCanonicalTypologyLabel(value: string | null | undefined): string {
  if (!value) return '';
  const upper = value.trim().toUpperCase() as ConfigurationTypology;
  if (upper in CANONICAL_TYPOLOGY_LABELS) {
    return CANONICAL_TYPOLOGY_LABELS[upper];
  }
  return value.replace(/_/g, ' ');
}

export const CUSTOMER_BHK_OPTIONS: readonly number[] = [
  1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6,
] as const;

export const ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE: Record<
  PropertyType,
  readonly ConfigurationTypology[]
> = {
  APARTMENT: ['APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'OTHER'],
  FLAT: ['APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'OTHER'],
  INDEPENDENT_HOUSE: ['VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER'],
  VILLA: ['VILLA', 'BUNGALOW', 'DUPLEX', 'OTHER'],
  DUPLEX: ['DUPLEX', 'APARTMENT', 'VILLA', 'BUNGALOW', 'OTHER'],
  PENTHOUSE: ['PENTHOUSE', 'DUPLEX', 'APARTMENT', 'OTHER'],
  PLOT: ['OTHER'],
};

export function isTypologyAllowedForPropertyType(
  propertyType: PropertyType,
  typology: ConfigurationTypology
): boolean {
  const allowed = ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE[propertyType];
  return Array.isArray(allowed) && allowed.includes(typology);
}

export const CANONICAL_FLOOR_CATEGORIES: readonly FloorCategory[] = [
  'GROUND_FLOOR',
  'LOWER_FLOOR',
  'MID_FLOOR',
  'HIGHER_FLOOR',
  'HIGH_FLOOR',
] as const;

export const CANONICAL_FACING_DIRECTIONS: readonly FacingDirection[] = [
  'NORTH',
  'SOUTH',
  'EAST',
  'WEST',
  'NORTH_EAST',
  'NORTH_WEST',
  'SOUTH_EAST',
  'SOUTH_WEST',
  'UNKNOWN',
] as const;

export const CANONICAL_POSSESSION_STATUSES: readonly PossessionStatus[] = [
  'READY',
  'UNDER_CONSTRUCTION',
  'OCCUPIED',
  'AVAILABLE_FROM_DATE',
] as const;

export const CANONICAL_FURNISHING_STATUSES: readonly FurnishingStatus[] = [
  'UNFURNISHED',
  'SEMI_FURNISHED',
  'FULLY_FURNISHED',
] as const;

export const CANONICAL_LISTING_MEDIA_CATEGORIES = [
  'HERO',
  'EXTERIOR',
  'LIVING',
  'BEDROOM',
  'KITCHEN',
  'BATHROOM',
  'BALCONY',
  'INTERIOR',
  'FLOOR_PLAN',
  'AMENITY',
  'LOCATION',
  'GALLERY',
] as const;
export type CanonicalListingMediaCategory = (typeof CANONICAL_LISTING_MEDIA_CATEGORIES)[number];

export const LEASE_DURATION_OPTIONS = [
  '6_MONTHS',
  '11_MONTHS',
  '12_MONTHS',
  '24_MONTHS',
  '36_MONTHS_PLUS',
  'FLEXIBLE',
] as const;
export type CanonicalLeaseDuration = (typeof LEASE_DURATION_OPTIONS)[number];

export const NOTICE_PERIOD_OPTIONS = [
  '15_DAYS',
  '1_MONTH',
  '2_MONTHS',
  '3_MONTHS',
  'NONE',
] as const;
export type CanonicalNoticePeriod = (typeof NOTICE_PERIOD_OPTIONS)[number];

export const MAX_CONFIGURATION_NAME_LENGTH = 80;
export const MIN_EXCEPTION_REASON_LENGTH = 10;

export const CUSTOMER_BATHROOM_MIN = 1;
export const CUSTOMER_BATHROOM_MAX = 10;
export const ADMIN_BATHROOM_MIN = 1;
export const ADMIN_BATHROOM_MAX = 30;

export type FieldValueProvenance = 'CUSTOMER_SUBMITTED' | 'STAFF_CURATED' | 'ADMIN_DIRECT';

export type LegacyListingWarningCode =
  | 'MISSING_CARPET_AREA_REQUIRES_REMEDIATION'
  | 'LEGACY_PROJECT_LOCATION_CONFLICT_REQUIRES_REVIEW';

export interface SuperAdminExceptionInput {
  authorized: boolean;
  reason: string;
}

export interface AuditedStaffActor {
  id: string;
  role: string;
}

export type StandaloneLocationResolution =
  | {
      case: 'CASE_A_CUSTOM_LOCALITY';
      locationId: null;
    }
  | {
      case: 'CASE_B_INVALID_UUID';
      code: 'INVALID_LOCATION_ID_FORMAT';
      rawLocationId: string;
      message: string;
    }
  | {
      case: 'CASE_C_NOT_FOUND';
      code: 'LOCATION_NOT_FOUND';
      locationId: UuidString;
      message: string;
    }
  | {
      case: 'CASE_D_CANONICAL_VERIFIED';
      locationId: UuidString;
      location: { id: string; name: string; slug: string; type?: string };
    };

/**
 * Classifies standalone locality input strictly into Cases A, B, C, or D (Decision 4 / Correction 2).
 *
 * - Case A: locationId is null/undefined/blank -> requires SUPER_ADMIN audited exception (never allowed for normal staff).
 * - Case B: locationId is non-null but not a valid UUID -> ALWAYS REJECT (never coerced to null, even for SUPER_ADMIN).
 * - Case C: locationId is a valid UUID not found in `locations` -> ALWAYS REJECT (never fabricated, even for SUPER_ADMIN).
 * - Case D: locationId is a valid UUID matching an existing row in `locations` -> ACCEPT.
 */
export async function resolveStandaloneLocationCase(
  rawLocationId: unknown,
  findLocationById: (
    id: string
  ) => Promise<{ id: string; name: string; slug: string; type?: string } | null>
): Promise<StandaloneLocationResolution> {
  if (rawLocationId === undefined || rawLocationId === null) {
    return { case: 'CASE_A_CUSTOM_LOCALITY', locationId: null };
  }
  if (typeof rawLocationId !== 'string') {
    return {
      case: 'CASE_B_INVALID_UUID',
      code: 'INVALID_LOCATION_ID_FORMAT',
      rawLocationId: String(rawLocationId),
      message: `INVALID_LOCATION_ID_FORMAT: locationId '${String(rawLocationId)}' is not a valid UUID.`,
    };
  }
  const trimmed = rawLocationId.trim();
  if (!trimmed) {
    return { case: 'CASE_A_CUSTOM_LOCALITY', locationId: null };
  }
  if (!isValidUuid(trimmed, false)) {
    return {
      case: 'CASE_B_INVALID_UUID',
      code: 'INVALID_LOCATION_ID_FORMAT',
      rawLocationId: trimmed,
      message: `INVALID_LOCATION_ID_FORMAT: locationId '${trimmed}' is not a valid UUID.`,
    };
  }
  const found = await findLocationById(trimmed);
  if (!found) {
    return {
      case: 'CASE_C_NOT_FOUND',
      code: 'LOCATION_NOT_FOUND',
      locationId: trimmed as UuidString,
      message: `LOCATION_NOT_FOUND: Canonical location '${trimmed}' does not exist.`,
    };
  }
  return {
    case: 'CASE_D_CANONICAL_VERIFIED',
    locationId: found.id as UuidString,
    location: found,
  };
}

/**
 * Validates whether `plotArea` is applicable for a given `(propertyType, typology)` pair.
 */
export function isPlotAreaAllowedForClassification(
  propertyType: PropertyType,
  typology: ConfigurationTypology
): boolean {
  if (propertyType === 'PLOT') return true;
  if (propertyType === 'INDEPENDENT_HOUSE' || propertyType === 'VILLA') return true;
  if (propertyType === 'DUPLEX' && (typology === 'VILLA' || typology === 'BUNGALOW')) return true;
  return false;
}

/**
 * Validates whether `isCornerPlot` is eligible for a given `(propertyType, typology)` pair (Decision 3 / Correction 3).
 *
 * Eligible:
 * - PLOT + OTHER
 * - INDEPENDENT_HOUSE + supported residential typologies
 * - VILLA + supported residential typologies
 * - DUPLEX + VILLA | BUNGALOW
 *
 * Prohibited:
 * - DUPLEX + DUPLEX | APARTMENT | OTHER
 * - APARTMENT / FLAT / PENTHOUSE (including STUDIO)
 */
export function isCornerPlotAllowedForClassification(
  propertyType: PropertyType,
  typology: ConfigurationTypology
): boolean {
  if (propertyType === 'PLOT') return typology === 'OTHER';
  if (propertyType === 'INDEPENDENT_HOUSE' || propertyType === 'VILLA') {
    return isTypologyAllowedForPropertyType(propertyType, typology);
  }
  if (propertyType === 'DUPLEX') {
    return typology === 'VILLA' || typology === 'BUNGALOW';
  }
  return false;
}

/**
 * Normalizes optional, editable free-text `configuration` name (Correction 1).
 *
 * - Blank / whitespace-only / null -> `null`
 * - NEVER auto-generates `'2 BHK'`, `'2.5 BHK'`, `'Studio'`, or area labels.
 * - Max 80 characters.
 */
export function normalizeConfigurationName<TError extends Error>(
  rawConfiguration: unknown,
  ErrorClass: new (message: string) => TError
): string | null {
  if (rawConfiguration === undefined || rawConfiguration === null) {
    return null;
  }
  if (typeof rawConfiguration !== 'string') {
    throw new ErrorClass('Configuration name must be a string or null.');
  }
  const trimmed = rawConfiguration.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > MAX_CONFIGURATION_NAME_LENGTH) {
    throw new ErrorClass(
      `Configuration name cannot exceed ${MAX_CONFIGURATION_NAME_LENGTH} characters.`
    );
  }
  return trimmed;
}

/**
 * Losslessly normalizes FloorCategory across Customer Submission & Admin vocabularies.
 */
export function normalizeFloorCategory(
  raw: unknown
): { valid: true; value: FloorCategory | null; error?: string } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Invalid floor category.' };
  }
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) return { valid: true, value: null };

  const aliasMap: Record<string, FloorCategory> = {
    GROUND_FLOOR: 'GROUND_FLOOR',
    GROUND: 'GROUND_FLOOR',
    LOWER_FLOOR: 'LOWER_FLOOR',
    LOW: 'LOWER_FLOOR',
    LOWER: 'LOWER_FLOOR',
    MID_FLOOR: 'MID_FLOOR',
    MID: 'MID_FLOOR',
    MIDDLE: 'MID_FLOOR',
    MIDDLE_FLOOR: 'MID_FLOOR',
    HIGHER_FLOOR: 'HIGHER_FLOOR',
    HIGHER: 'HIGHER_FLOOR',
    HIGH_FLOOR: 'HIGH_FLOOR',
    HIGH: 'HIGH_FLOOR',
  };

  const resolved = aliasMap[upper];
  if (!resolved) {
    return {
      valid: false,
      error: `Invalid floor category '${raw}'. Allowed values: ${CANONICAL_FLOOR_CATEGORIES.join(', ')}.`,
    };
  }
  return { valid: true, value: resolved };
}

/**
 * Losslessly normalizes PossessionStatus (maps legacy `READY_TO_MOVE` -> `READY`).
 */
export function normalizePossessionStatus(
  raw: unknown,
  defaultStatus: PossessionStatus = 'READY'
): { valid: true; value: PossessionStatus; error?: string } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: defaultStatus };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Invalid possession status.' };
  }
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) return { valid: true, value: defaultStatus };

  if (upper === 'READY' || upper === 'READY_TO_MOVE') {
    return { valid: true, value: 'READY' };
  }
  if (
    upper === 'UNDER_CONSTRUCTION' ||
    upper === 'OCCUPIED' ||
    upper === 'AVAILABLE_FROM_DATE'
  ) {
    return { valid: true, value: upper };
  }
  return {
    valid: false,
    error: `Invalid possession status '${raw}'. Allowed values: ${CANONICAL_POSSESSION_STATUSES.join(', ')}.`,
  };
}

/**
 * Normalizes FurnishingStatus (nullable; never forces a default unless explicitly passed).
 */
export function normalizeFurnishingStatus(
  raw: unknown
): { valid: true; value: FurnishingStatus | null; error?: string } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Invalid furnishing status.' };
  }
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) return { valid: true, value: null };
  if (
    upper === 'UNFURNISHED' ||
    upper === 'SEMI_FURNISHED' ||
    upper === 'FULLY_FURNISHED'
  ) {
    return { valid: true, value: upper };
  }
  return {
    valid: false,
    error: `Invalid furnishing status '${raw}'. Allowed values: ${CANONICAL_FURNISHING_STATUSES.join(', ')}.`,
  };
}

/**
 * Normalizes FacingDirection.
 *
 * - Direct Admin writes MUST pass `allowLegacyCornerPlot: false` (default) so `'CORNER_PLOT'` is rejected.
 * - Submission conversion passes `allowLegacyCornerPlot: true` to convert `'CORNER_PLOT'` -> `facing = 'UNKNOWN'`, `legacyCornerPlotDetected = true`.
 */
export function normalizeFacingDirection(
  raw: unknown,
  options?: { allowLegacyCornerPlot?: boolean; defaultFacing?: FacingDirection }
):
  | { valid: true; value: FacingDirection; legacyCornerPlotDetected: boolean; error?: string }
  | { valid: false; error: string } {
  const defaultFacing = options?.defaultFacing ?? 'UNKNOWN';
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: defaultFacing, legacyCornerPlotDetected: false };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Invalid facing direction.' };
  }
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) {
    return { valid: true, value: defaultFacing, legacyCornerPlotDetected: false };
  }
  if (upper === 'CORNER_PLOT') {
    if (options?.allowLegacyCornerPlot) {
      return { valid: true, value: 'UNKNOWN', legacyCornerPlotDetected: true };
    }
    return {
      valid: false,
      error:
        "Invalid facing direction 'CORNER_PLOT'. Corner plot is an independent property attribute; use a valid compass facing direction or 'UNKNOWN'.",
    };
  }
  if ((CANONICAL_FACING_DIRECTIONS as readonly string[]).includes(upper)) {
    return {
      valid: true,
      value: upper as FacingDirection,
      legacyCornerPlotDetected: false,
    };
  }
  return {
    valid: false,
    error: `Invalid facing direction '${raw}'. Allowed values: ${CANONICAL_FACING_DIRECTIONS.join(', ')}.`,
  };
}

/**
 * Normalizes listing media category onto the canonical 12-value `CanonicalListingMediaCategory` set,
 * preserving lossless legacy mappings while rejecting unknown/garbage categories.
 */
export function normalizeListingMediaCategory(
  raw: unknown
): { valid: true; value: CanonicalListingMediaCategory; error?: string } | { valid: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: 'GALLERY' };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Media category must be a string.' };
  }
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!upper) {
    return { valid: true, value: 'GALLERY' };
  }
  if ((CANONICAL_LISTING_MEDIA_CATEGORIES as readonly string[]).includes(upper)) {
    return { valid: true, value: upper as CanonicalListingMediaCategory };
  }
  const legacyMap: Record<string, CanonicalListingMediaCategory> = {
    COVER: 'HERO',
    BUILDING_EXTERIOR: 'EXTERIOR',
    PLOT_VIEW: 'EXTERIOR',
    STREET_VIEW: 'EXTERIOR',
    CONSTRUCTION: 'EXTERIOR',
    LIVING_ROOM: 'LIVING',
    HALL: 'LIVING',
    MASTER_BEDROOM: 'BEDROOM',
    BEDROOMS: 'BEDROOM',
    BATHROOMS: 'BATHROOM',
    FLOOR_PLANS: 'FLOOR_PLAN',
    MASTER_PLAN: 'FLOOR_PLAN',
    AMENITIES: 'AMENITY',
    CLUBHOUSE: 'AMENITY',
    OTHER: 'GALLERY',
  };
  const mapped = legacyMap[upper];
  if (mapped) {
    return { valid: true, value: mapped };
  }
  return {
    valid: false,
    error: `Invalid media category '${raw}'. Allowed canonical categories: ${CANONICAL_LISTING_MEDIA_CATEGORIES.join(', ')}.`,
  };
}

export interface CanonicalAreaValidationInput {
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  carpetArea: number | null | undefined;
  builtUpArea: number | null | undefined;
  superBuiltUpArea: number | null | undefined;
  plotArea: number | null | undefined;
  /**
   * When true, allows an existing legacy non-Plot listing with `carpetArea === null`
   * to remain editable for unrelated fields without fabricating Carpet Area (Decision 2).
   */
  allowLegacyNullCarpetArea?: boolean;
  /**
   * Existing listing's Carpet Area (used to block clearing a populated Carpet Area back to null).
   */
  existingCarpetArea?: number | null;
}

export interface CanonicalAreaValidationResult {
  valid: boolean;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  errors: string[];
  fieldErrors: Record<string, string>;
  warnings: LegacyListingWarningCode[];
}

function parseOptionalPositiveArea(
  raw: number | null | undefined,
  label: string,
  fieldKey: string,
  errors: string[],
  fieldErrors: Record<string, string>
): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    const msg = `${label} must be a positive number.`;
    errors.push(msg);
    fieldErrors[fieldKey] = msg;
    return null;
  }
  return raw;
}

/**
 * Validates canonical Area Policy (Decision 2) across all workflows:
 * - PLOT: `plotArea > 0` required; `carpetArea = builtUpArea = superBuiltUpArea = null`.
 * - Non-Plot new creates / publishes: `carpetArea > 0` REQUIRED; `carpet <= builtUp <= superBuiltUp`.
 * - Existing legacy non-Plot rows with `carpetArea === null`: editable when `allowLegacyNullCarpetArea` is true,
 *   emitting `MISSING_CARPET_AREA_REQUIRES_REMEDIATION`; once populated, clearing back to `null` is rejected.
 * - `plotArea` allowed ONLY on `PLOT`, `INDEPENDENT_HOUSE`, `VILLA`, and `DUPLEX` with `VILLA`/`BUNGALOW` typology.
 */
export function validateCanonicalAreas(
  input: CanonicalAreaValidationInput
): CanonicalAreaValidationResult {
  const errors: string[] = [];
  const warnings: LegacyListingWarningCode[] = [];
  const fErr: Record<string, string> = {};

  const isPlot = input.propertyType === 'PLOT';
  const plotAllowed = isPlotAreaAllowedForClassification(input.propertyType, input.typology);

  if (isPlot) {
    if (input.carpetArea !== undefined && input.carpetArea !== null) {
      const msg = 'Carpet area must be null for PLOT listings.';
      errors.push(msg);
      fErr.carpetArea = msg;
    }
    if (input.builtUpArea !== undefined && input.builtUpArea !== null) {
      const msg = 'Built-up area must be null for PLOT listings.';
      errors.push(msg);
      fErr.builtUpArea = msg;
    }
    if (input.superBuiltUpArea !== undefined && input.superBuiltUpArea !== null) {
      const msg = 'Super built-up area must be null for PLOT listings.';
      errors.push(msg);
      fErr.superBuiltUpArea = msg;
    }
    const plotArea = parseOptionalPositiveArea(
      input.plotArea,
      'Plot area',
      'plotArea',
      errors,
      fErr
    );
    if (plotArea === null && !fErr.plotArea) {
      const msg = 'Plot area (> 0) is required for PLOT listings.';
      errors.push(msg);
      fErr.plotArea = msg;
    }
    return {
      valid: errors.length === 0,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea,
      errors,
      fieldErrors: fErr,
      warnings,
    };
  }

  // Non-Plot residential
  const carpetArea = parseOptionalPositiveArea(
    input.carpetArea,
    'Carpet area',
    'carpetArea',
    errors,
    fErr
  );
  const builtUpArea = parseOptionalPositiveArea(
    input.builtUpArea,
    'Built-up area',
    'builtUpArea',
    errors,
    fErr
  );
  const superBuiltUpArea = parseOptionalPositiveArea(
    input.superBuiltUpArea,
    'Super built-up area',
    'superBuiltUpArea',
    errors,
    fErr
  );

  let plotArea: number | null = null;
  if (input.plotArea !== undefined && input.plotArea !== null) {
    if (!plotAllowed) {
      const msg = `Plot area is not allowed for ${input.propertyType} (${input.typology}) listings.`;
      errors.push(msg);
      fErr.plotArea = msg;
    } else {
      plotArea = parseOptionalPositiveArea(
        input.plotArea,
        'Plot area',
        'plotArea',
        errors,
        fErr
      );
    }
  }

  // Carpet Area mandatory policy with legacy NULL transition
  if (carpetArea === null && !fErr.carpetArea) {
    const existingHadCarpet =
      typeof input.existingCarpetArea === 'number' &&
      Number.isFinite(input.existingCarpetArea) &&
      input.existingCarpetArea > 0;

    if (existingHadCarpet) {
      const msg = 'Carpet area cannot be cleared to null once populated on a residential listing.';
      errors.push(msg);
      fErr.carpetArea = msg;
    } else if (input.allowLegacyNullCarpetArea) {
      warnings.push('MISSING_CARPET_AREA_REQUIRES_REMEDIATION');
    } else {
      const msg = 'Carpet area (> 0) is required for non-Plot residential listings.';
      errors.push(msg);
      fErr.carpetArea = msg;
    }
  }

  if (carpetArea !== null && builtUpArea !== null && carpetArea > builtUpArea) {
    const msg = 'Carpet area cannot exceed built-up area.';
    errors.push(msg);
    fErr.carpetArea = fErr.carpetArea || msg;
  }
  if (builtUpArea !== null && superBuiltUpArea !== null && builtUpArea > superBuiltUpArea) {
    const msg = 'Built-up area cannot exceed super built-up area.';
    errors.push(msg);
    fErr.builtUpArea = fErr.builtUpArea || msg;
  }
  if (carpetArea !== null && superBuiltUpArea !== null && carpetArea > superBuiltUpArea) {
    const msg = 'Carpet area cannot exceed super built-up area.';
    errors.push(msg);
    fErr.carpetArea = fErr.carpetArea || msg;
  }

  return {
    valid: errors.length === 0,
    carpetArea,
    builtUpArea,
    superBuiltUpArea,
    plotArea,
    errors,
    fieldErrors: fErr,
    warnings,
  };
}

/**
 * Provenance-aware Bathroom Count validator (Correction 5 & Final Validation Correction):
 *
 * - PLOT: MUST be `null` (any non-null value rejected).
 * - Zero (`0`) and negative values: ALWAYS REJECTED (never coerced to `null`).
 * - `CUSTOMER_SUBMITTED`: `null` or integer `1..10`; `11+` REJECTED.
 * - `STAFF_CURATED` (backed by verified staff curation audit event) / `ADMIN_DIRECT`:
 *   `null` or integer `1..30`; `31+` REJECTED.
 */
export function validateCanonicalBathroomCount(input: {
  propertyType: PropertyType | string;
  bathroomCount: unknown;
  provenance: FieldValueProvenance;
}): { valid: true; value: number | null; error?: string } | { valid: false; error: string } {
  const { propertyType, bathroomCount, provenance } = input;
  const isPlot = propertyType === 'PLOT';

  if (bathroomCount === undefined || bathroomCount === null || bathroomCount === '') {
    return { valid: true, value: null };
  }

  if (isPlot) {
    return {
      valid: false,
      error: 'Bathroom count is not applicable to PLOT properties and must be null.',
    };
  }

  if (typeof bathroomCount !== 'number' || !Number.isInteger(bathroomCount)) {
    return {
      valid: false,
      error: 'Bathroom count must be a whole integer or null.',
    };
  }

  const maxAllowed =
    provenance === 'CUSTOMER_SUBMITTED' ? CUSTOMER_BATHROOM_MAX : ADMIN_BATHROOM_MAX;

  if (bathroomCount < 1) {
    return {
      valid: false,
      error: `Bathroom count must be at least 1 (or null if unspecified); zero and negative values are not allowed.`,
    };
  }

  if (bathroomCount > maxAllowed) {
    if (provenance === 'CUSTOMER_SUBMITTED') {
      return {
        valid: false,
        error: `Customer-submitted bathroom count cannot exceed ${CUSTOMER_BATHROOM_MAX}. Values between 11 and ${ADMIN_BATHROOM_MAX} require explicit staff curation.`,
      };
    }
    return {
      valid: false,
      error: `Bathroom count cannot exceed ${ADMIN_BATHROOM_MAX}.`,
    };
  }

  return { valid: true, value: bathroomCount };
}

/**
 * Computes non-blocking legacy integrity warnings for Admin DTOs (Decision 2 & Correction 4).
 * Never exposed on Public DTOs.
 */
export function computeLegacyListingWarnings(listing: {
  propertyType: string;
  carpetArea?: number | null;
  projectId?: string | null;
  locationId?: string | null;
}): LegacyListingWarningCode[] {
  const warnings: LegacyListingWarningCode[] = [];
  if (
    listing.propertyType !== 'PLOT' &&
    (listing.carpetArea === null ||
      listing.carpetArea === undefined ||
      !Number.isFinite(listing.carpetArea) ||
      listing.carpetArea <= 0)
  ) {
    warnings.push('MISSING_CARPET_AREA_REQUIRES_REMEDIATION');
  }
  if (Boolean(listing.projectId) && Boolean(listing.locationId)) {
    warnings.push('LEGACY_PROJECT_LOCATION_CONFLICT_REQUIRES_REVIEW');
  }
  return warnings;
}

/**
 * Shared canonical property data contract for resale & rental listings.
 * Explicitly excludes private street address (`private_address` / `location.address`) per Decision 1.
 */
export interface CanonicalListingWriteContract {
  listingType: 'RESALE' | 'RENTAL';
  // Classification
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  bedroomCount: number | null;
  configuration: string | null;
  // Geography (mutually exclusive projectId vs locationId)
  projectId: UuidString | null;
  projectConfigurationId: UuidString | null;
  locationId: UuidString | null;
  customLocalityDisplay: string | null;
  customProjectDisplay: string | null;
  latitude: number | null;
  longitude: number | null;
  // Areas
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  // Attributes
  furnishing: FurnishingStatus | null;
  facing: FacingDirection;
  floorCategory: FloorCategory | null;
  possession: PossessionStatus;
  possessionDate?: Date | null;
  availabilityDate?: Date | null;
  leaseDuration?: string | null;
  noticePeriod?: string | null;
  // Pricing
  askingPrice?: number;
  monthlyRent?: number;
  maintenance?: number | null;
  securityDeposit?: number | null;
  // Copy & Party
  description: string | null;
  listingPartyType: ListingPartyType;
  listingPartyDisplayName: string | null;
}
