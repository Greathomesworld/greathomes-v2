import type { PropertyType } from '../projects/entities';

/**
 * Migration 0021 Structural Property Specification Validation & Helpers.
 *
 * Enforces the live Neon Preview database CHECK constraints for resale_listings
 * and rental_listings without mutating Phase 2D canonicalContract.ts constants.
 *
 * Known Phase 3A contract discrepancies documented in the Phase 3A report:
 * 1. Bathroom Count max is 20 in Migration 0021 DB CHECK constraints (vs ADMIN_BATHROOM_MAX = 30 in canonicalContract.ts).
 * 2. Corner Plot TRUE is restricted to PLOT / VILLA / INDEPENDENT_HOUSE in Migration 0021 DB CHECK constraints
 *    (vs canonicalContract.ts also allowing DUPLEX + VILLA/BUNGALOW typology).
 * 3. Total Floors must be NULL for PLOT in Migration 0021 DB CHECK constraints.
 */

export const MIGRATION_0021_BOUNDS = {
  bathroomCount: { min: 1, max: 20, label: 'Bathroom Count' },
  balconyCount: { min: 0, max: 20, label: 'Balcony Count' },
  coveredParking: { min: 0, max: 20, label: 'Covered Parking' },
  openParking: { min: 0, max: 20, label: 'Open Parking' },
  propertyAgeYears: { min: 0, max: 200, label: 'Property Age (Years)' },
  totalFloors: { min: 1, max: 200, label: 'Total Floors' },
  headlineMaxLength: 200,
} as const;

export const CORNER_PLOT_DB_ELIGIBLE_PROPERTY_TYPES = new Set<PropertyType>([
  'PLOT',
  'VILLA',
  'INDEPENDENT_HOUSE',
]);

export interface ListingStructuralSpecs {
  bathroomCount: number | null;
  balconyCount: number | null;
  coveredParking: number | null;
  openParking: number | null;
  propertyAgeYears: number | null;
  totalFloors: number | null;
  isCornerPlot: boolean | null;
  headline: string | null;
}

export type StructuralSpecField = keyof ListingStructuralSpecs;

export interface RawListingStructuralSpecsInput {
  bathroomCount?: unknown;
  balconyCount?: unknown;
  coveredParking?: unknown;
  openParking?: unknown;
  propertyAgeYears?: unknown;
  totalFloors?: unknown;
  isCornerPlot?: unknown;
  headline?: unknown;
}

export interface StructuralSpecsValidationResult {
  valid: boolean;
  values: ListingStructuralSpecs;
  patch: Partial<ListingStructuralSpecs>;
  errors: string[];
  fieldErrors: Partial<Record<StructuralSpecField, string>>;
}

export interface ParsedNullableNumberResult {
  ok: boolean;
  value: number | null;
  error?: string;
}

export function isBuiltStructurePropertyType(
  propertyType: PropertyType | string | null | undefined
): boolean {
  return propertyType !== 'PLOT';
}

export function isCornerPlotEligibleForDb(
  propertyType: PropertyType | string | null | undefined
): boolean {
  if (!propertyType) return false;
  return CORNER_PLOT_DB_ELIGIBLE_PROPERTY_TYPES.has(propertyType as PropertyType);
}

const NON_PLOT_INT_FIELDS = [
  'bathroomCount',
  'balconyCount',
  'coveredParking',
  'openParking',
  'propertyAgeYears',
  'totalFloors',
] as const;

export function validateListingStructuralSpecs(params: {
  propertyType: PropertyType;
  input: RawListingStructuralSpecsInput;
  existing?: Partial<ListingStructuralSpecs>;
  mode: 'CREATE' | 'UPDATE';
}): StructuralSpecsValidationResult {
  const { propertyType, input, existing, mode } = params;
  const isPlot = !isBuiltStructurePropertyType(propertyType);
  const cornerPlotEligible = isCornerPlotEligibleForDb(propertyType);

  const errors: string[] = [];
  const fieldErrors: Partial<Record<StructuralSpecField, string>> = {};
  const values: ListingStructuralSpecs = {
    bathroomCount: null,
    balconyCount: null,
    coveredParking: null,
    openParking: null,
    propertyAgeYears: null,
    totalFloors: null,
    isCornerPlot: null,
    headline: null,
  };
  const patch: Partial<ListingStructuralSpecs> = {};

  // 1. Validate the 6 non-Plot structural integer columns
  for (const field of NON_PLOT_INT_FIELDS) {
    const raw = input[field];
    const bounds = MIGRATION_0021_BOUNDS[field];

    if (isPlot) {
      if (raw !== undefined && raw !== null) {
        const msg = `${bounds.label} is not applicable for Plot listings and must be left empty (null).`;
        errors.push(msg);
        fieldErrors[field] = msg;
      }
      values[field] = null;
      if (
        mode === 'UPDATE' &&
        (raw !== undefined || (existing?.[field] !== null && existing?.[field] !== undefined))
      ) {
        patch[field] = null;
      }
      continue;
    }

    if (raw === undefined) {
      values[field] = mode === 'UPDATE' ? (existing?.[field] ?? null) : null;
      continue;
    }

    if (raw === null) {
      values[field] = null;
      if (mode === 'UPDATE') {
        patch[field] = null;
      }
      continue;
    }

    if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
      const msg = `${bounds.label} must be a whole number between ${bounds.min} and ${bounds.max}, or left blank.`;
      errors.push(msg);
      fieldErrors[field] = msg;
      continue;
    }

    if (raw < bounds.min || raw > bounds.max) {
      const msg = `${bounds.label} must be between ${bounds.min} and ${bounds.max}.`;
      errors.push(msg);
      fieldErrors[field] = msg;
      continue;
    }

    values[field] = raw;
    if (mode === 'UPDATE') {
      patch[field] = raw;
    }
  }

  // 2. Validate isCornerPlot
  const rawCornerPlot = input.isCornerPlot;
  if (rawCornerPlot === undefined) {
    if (mode === 'UPDATE') {
      if (!cornerPlotEligible && existing?.isCornerPlot === true) {
        // Switching to a property type where is_corner_plot = TRUE violates DB CHECK
        values.isCornerPlot = null;
        patch.isCornerPlot = null;
      } else {
        values.isCornerPlot = existing?.isCornerPlot ?? null;
      }
    } else {
      values.isCornerPlot = null;
    }
  } else if (rawCornerPlot === null) {
    values.isCornerPlot = null;
    if (mode === 'UPDATE') {
      patch.isCornerPlot = null;
    }
  } else if (typeof rawCornerPlot !== 'boolean') {
    const msg = 'Corner Plot must be true, false, or null.';
    errors.push(msg);
    fieldErrors.isCornerPlot = msg;
  } else if (rawCornerPlot === true && !cornerPlotEligible) {
    const msg =
      'Corner Plot can only be set to Yes for Plot, Villa, or Independent House listings.';
    errors.push(msg);
    fieldErrors.isCornerPlot = msg;
  } else {
    values.isCornerPlot = rawCornerPlot;
    if (mode === 'UPDATE') {
      patch.isCornerPlot = rawCornerPlot;
    }
  }

  // 3. Validate headline (allowed across all property types, trimmed 1..200 chars or null)
  const rawHeadline = input.headline;
  if (rawHeadline === undefined) {
    values.headline = mode === 'UPDATE' ? (existing?.headline ?? null) : null;
  } else if (rawHeadline === null) {
    values.headline = null;
    if (mode === 'UPDATE') {
      patch.headline = null;
    }
  } else if (typeof rawHeadline !== 'string') {
    const msg = 'Headline must be a text string or left blank.';
    errors.push(msg);
    fieldErrors.headline = msg;
  } else {
    const trimmed = rawHeadline.trim();
    if (trimmed.length === 0) {
      values.headline = null;
      if (mode === 'UPDATE') {
        patch.headline = null;
      }
    } else if (trimmed.length > MIGRATION_0021_BOUNDS.headlineMaxLength) {
      const msg = `Headline must be ${MIGRATION_0021_BOUNDS.headlineMaxLength} characters or fewer (currently ${trimmed.length}).`;
      errors.push(msg);
      fieldErrors.headline = msg;
    } else {
      values.headline = trimmed;
      if (mode === 'UPDATE') {
        patch.headline = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, values, patch, errors, fieldErrors };
  }

  return { valid: true, values, patch, errors: [], fieldErrors: {} };
}

// ---------------------------------------------------------------------------
// Safe Client Form Input Helpers (preserve 0, false, and null accurately)
// ---------------------------------------------------------------------------

export function formatNullableNumberForInput(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return String(val);
}

export function formatTriStateBooleanForInput(
  val: boolean | null | undefined
): '' | 'true' | 'false' {
  if (val === true) return 'true';
  if (val === false) return 'false';
  return '';
}

export function parseTriStateBooleanInput(val: '' | 'true' | 'false'): boolean | null {
  if (val === 'true') return true;
  if (val === 'false') return false;
  return null;
}

export function parseNullableWholeIntInput(
  raw: string,
  label: string,
  min: number,
  max: number
): ParsedNullableNumberResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return {
      ok: false,
      value: null,
      error: `${label} must be a whole number between ${min} and ${max}.`,
    };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return {
      ok: false,
      value: null,
      error: `${label} must be between ${min} and ${max}.`,
    };
  }
  return { ok: true, value: num };
}

export function parseNullablePositiveFloatInput(
  raw: string,
  label: string
): ParsedNullableNumberResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, value: null, error: `${label} must be a positive number.` };
  }
  return { ok: true, value: num };
}

export function parseNullableNonNegativeFloatInput(
  raw: string,
  label: string
): ParsedNullableNumberResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, value: null, error: `${label} cannot be negative.` };
  }
  return { ok: true, value: num };
}
