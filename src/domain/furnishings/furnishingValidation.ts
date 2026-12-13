import {
  CANONICAL_FURNISHING_CATEGORIES,
  CANONICAL_FURNISHING_CONDITIONS,
  CANONICAL_FURNISHING_UNITS,
  FURNISHING_ICON_REGEX,
  FURNISHING_SLUG_REGEX,
  isDiscreteFurnishingUnit,
  isValidFurnishingCategory,
  isValidFurnishingCondition,
  isValidFurnishingUnit,
  slugifyFurnishingName,
  type FurnishingCategory,
  type FurnishingCondition,
  type FurnishingUnit,
} from './furnishingTaxonomy';
import {
  FurnishingValidationError,
  type CreateFurnishingItemInput,
  type FurnishingItem,
  type UpdateFurnishingItemInput,
  type UpdateListingFurnishingInput,
  type UpsertListingFurnishingInput,
} from './entities';

export const MAX_FURNISHING_QUANTITY = 999999.99;
export const MAX_FURNISHING_TEXT_LENGTH = 500;
export const MAX_FURNISHING_SHORT_TEXT_LENGTH = 160;
export const MAX_FURNISHING_NOTES_LENGTH = 2000;

function normalizeOptionalString(
  raw: unknown,
  fieldLabel: string,
  maxLength: number
): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new FurnishingValidationError(`${fieldLabel} must be a string.`);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new FurnishingValidationError(
      `${fieldLabel} must be at most ${maxLength} characters.`
    );
  }
  return trimmed;
}

function normalizeSortOrder(raw: unknown, defaultValue = 0): number {
  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
    throw new FurnishingValidationError('sortOrder must be a non-negative integer.');
  }
  return parsed;
}

export function normalizeAllowedUnits(raw: unknown): FurnishingUnit[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new FurnishingValidationError(
      'allowedUnits must be a non-empty array of canonical furnishing units.'
    );
  }
  if (raw.length > CANONICAL_FURNISHING_UNITS.length) {
    throw new FurnishingValidationError(
      `allowedUnits cannot contain more than ${CANONICAL_FURNISHING_UNITS.length} units.`
    );
  }

  const seen = new Set<FurnishingUnit>();
  const normalized: FurnishingUnit[] = [];

  for (const entry of raw) {
    if (typeof entry !== 'string') {
      throw new FurnishingValidationError(
        `Invalid allowed unit "${String(entry)}". Allowed units: ${CANONICAL_FURNISHING_UNITS.join(', ')}.`
      );
    }
    const upper = entry.trim().toUpperCase();
    if (!isValidFurnishingUnit(upper)) {
      throw new FurnishingValidationError(
        `Invalid allowed unit "${entry}". Allowed units: ${CANONICAL_FURNISHING_UNITS.join(', ')}.`
      );
    }
    if (seen.has(upper)) {
      throw new FurnishingValidationError(
        `allowedUnits cannot contain duplicate unit "${upper}".`
      );
    }
    seen.add(upper);
    normalized.push(upper);
  }

  return normalized;
}

export function normalizeFurnishingUnit(raw: unknown, fieldLabel = 'unit'): FurnishingUnit {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new FurnishingValidationError(
      `${fieldLabel} is required. Allowed units: ${CANONICAL_FURNISHING_UNITS.join(', ')}.`
    );
  }
  const upper = raw.trim().toUpperCase();
  if (!isValidFurnishingUnit(upper)) {
    throw new FurnishingValidationError(
      `Invalid ${fieldLabel} "${raw}". Allowed units: ${CANONICAL_FURNISHING_UNITS.join(', ')}.`
    );
  }
  return upper;
}

export function normalizeFurnishingCategory(raw: unknown): FurnishingCategory {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new FurnishingValidationError(
      `category is required. Allowed categories: ${CANONICAL_FURNISHING_CATEGORIES.join(', ')}.`
    );
  }
  const upper = raw.trim().toUpperCase();
  if (!isValidFurnishingCategory(upper)) {
    throw new FurnishingValidationError(
      `Invalid category "${raw}". Allowed categories: ${CANONICAL_FURNISHING_CATEGORIES.join(', ')}.`
    );
  }
  return upper;
}

export function normalizeFurnishingCondition(raw: unknown): FurnishingCondition | null {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new FurnishingValidationError(
      `condition must be one of: ${CANONICAL_FURNISHING_CONDITIONS.join(', ')}.`
    );
  }
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  if (!isValidFurnishingCondition(upper)) {
    throw new FurnishingValidationError(
      `Invalid condition "${raw}". Allowed values: ${CANONICAL_FURNISHING_CONDITIONS.join(', ')}.`
    );
  }
  return upper;
}

/**
 * Validates quantity against Migration 0020 rules:
 * - Strictly numeric, finite, > 0 and <= 999999.99, at most 2 decimal places.
 * - Discrete units (UNIT, SET, PAIR): whole integers >= 1.
 * - Continuous units (SQ_FT, RUNNING_FT): positive decimals preserved up to 2 decimal places.
 */
export function normalizeAndValidateQuantity(raw: unknown, unit: FurnishingUnit): number {
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string' && raw.trim() !== '') {
    // Reject non-numeric capacity strings like "1.5 Ton" or "200L" inside quantity
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw.trim())) {
      throw new FurnishingValidationError(
        'quantity must be a plain positive number. Record capacity or sizing (such as tonnage, litres, or seater count) in specification.'
      );
    }
    num = Number(raw.trim());
  } else {
    throw new FurnishingValidationError('quantity must be a positive number.');
  }

  if (!Number.isFinite(num) || num <= 0 || num > MAX_FURNISHING_QUANTITY) {
    throw new FurnishingValidationError(
      `quantity must be greater than 0 and at most ${MAX_FURNISHING_QUANTITY}.`
    );
  }

  // Verify precision fits PostgreSQL numeric(10, 2) without silent rounding loss
  const scaled = Math.round(num * 100);
  if (Math.abs(num * 100 - scaled) > 1e-6) {
    throw new FurnishingValidationError(
      'quantity supports at most 2 decimal places.'
    );
  }

  if (isDiscreteFurnishingUnit(unit)) {
    if (num < 1 || !Number.isInteger(num)) {
      throw new FurnishingValidationError(
        `Discrete unit "${unit}" requires a whole-number quantity of at least 1.`
      );
    }
    return num;
  }

  return Number((scaled / 100).toFixed(2));
}

export function serializeQuantityForDb(quantity: number): string {
  return quantity.toFixed(2);
}

export function deserializeQuantityFromDb(raw: string | number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return 1;
  }
  return Number(num.toFixed(2));
}

export interface ValidatedCreateFurnishingItem {
  name: string;
  slug: string;
  category: FurnishingCategory;
  defaultUnit: FurnishingUnit;
  allowedUnits: FurnishingUnit[];
  icon: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
}

export function validateCreateFurnishingItemInput(
  raw: CreateFurnishingItemInput
): ValidatedCreateFurnishingItem {
  if (!raw || typeof raw !== 'object') {
    throw new FurnishingValidationError('Invalid furnishing catalogue payload.');
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new FurnishingValidationError('Furnishing item name is required.');
  }
  const name = raw.name.trim();
  if (name.length > MAX_FURNISHING_SHORT_TEXT_LENGTH) {
    throw new FurnishingValidationError(
      `Furnishing item name must be at most ${MAX_FURNISHING_SHORT_TEXT_LENGTH} characters.`
    );
  }

  const slug =
    raw.slug !== undefined && raw.slug !== null && String(raw.slug).trim() !== ''
      ? String(raw.slug).trim().toLowerCase()
      : slugifyFurnishingName(name);

  if (!slug || !FURNISHING_SLUG_REGEX.test(slug)) {
    throw new FurnishingValidationError(
      'Furnishing slug must use lowercase kebab-case alphanumeric characters (e.g., "modular-switches").'
    );
  }

  const category = normalizeFurnishingCategory(raw.category);
  const allowedUnits = normalizeAllowedUnits(raw.allowedUnits);
  const defaultUnit = normalizeFurnishingUnit(raw.defaultUnit, 'defaultUnit');

  if (!allowedUnits.includes(defaultUnit)) {
    throw new FurnishingValidationError(
      `defaultUnit "${defaultUnit}" must be included in allowedUnits (${allowedUnits.join(', ')}).`
    );
  }

  if (typeof raw.icon !== 'string' || !raw.icon.trim()) {
    throw new FurnishingValidationError('icon key is required.');
  }
  const icon = raw.icon.trim().toLowerCase();
  if (!FURNISHING_ICON_REGEX.test(icon)) {
    throw new FurnishingValidationError(
      'icon must be a lowercase kebab-case icon identifier (e.g., "ceiling-fan" or "toggle-right").'
    );
  }

  const description = normalizeOptionalString(
    raw.description,
    'description',
    MAX_FURNISHING_TEXT_LENGTH
  );
  const sortOrder = normalizeSortOrder(raw.sortOrder, 0);
  const isActive = raw.isActive === undefined ? true : Boolean(raw.isActive);

  return {
    name,
    slug,
    category,
    defaultUnit,
    allowedUnits,
    icon,
    description,
    sortOrder,
    isActive,
  };
}

export interface ValidatedUpdateFurnishingItem {
  name?: string;
  slug?: string;
  category?: FurnishingCategory;
  defaultUnit?: FurnishingUnit;
  allowedUnits?: FurnishingUnit[];
  icon?: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export function validateUpdateFurnishingItemInput(
  raw: UpdateFurnishingItemInput,
  existing: FurnishingItem
): ValidatedUpdateFurnishingItem {
  if (!raw || typeof raw !== 'object') {
    throw new FurnishingValidationError('Invalid furnishing catalogue update payload.');
  }

  const patch: ValidatedUpdateFurnishingItem = {};

  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string' || !raw.name.trim()) {
      throw new FurnishingValidationError('Furnishing item name cannot be empty.');
    }
    const name = raw.name.trim();
    if (name.length > MAX_FURNISHING_SHORT_TEXT_LENGTH) {
      throw new FurnishingValidationError(
        `Furnishing item name must be at most ${MAX_FURNISHING_SHORT_TEXT_LENGTH} characters.`
      );
    }
    patch.name = name;
  }

  if (raw.slug !== undefined) {
    if (typeof raw.slug !== 'string' || !raw.slug.trim()) {
      throw new FurnishingValidationError('Furnishing slug cannot be empty.');
    }
    const slug = raw.slug.trim().toLowerCase();
    if (!FURNISHING_SLUG_REGEX.test(slug)) {
      throw new FurnishingValidationError(
        'Furnishing slug must use lowercase kebab-case alphanumeric characters.'
      );
    }
    patch.slug = slug;
  }

  if (raw.category !== undefined) {
    patch.category = normalizeFurnishingCategory(raw.category);
  }

  if (raw.allowedUnits !== undefined) {
    patch.allowedUnits = normalizeAllowedUnits(raw.allowedUnits);
  }

  if (raw.defaultUnit !== undefined) {
    patch.defaultUnit = normalizeFurnishingUnit(raw.defaultUnit, 'defaultUnit');
  }

  const effectiveAllowedUnits = patch.allowedUnits ?? existing.allowedUnits;
  const effectiveDefaultUnit = patch.defaultUnit ?? existing.defaultUnit;
  if (!effectiveAllowedUnits.includes(effectiveDefaultUnit)) {
    throw new FurnishingValidationError(
      `defaultUnit "${effectiveDefaultUnit}" must be included in allowedUnits (${effectiveAllowedUnits.join(', ')}).`
    );
  }

  if (raw.icon !== undefined) {
    if (typeof raw.icon !== 'string' || !raw.icon.trim()) {
      throw new FurnishingValidationError('icon key cannot be empty.');
    }
    const icon = raw.icon.trim().toLowerCase();
    if (!FURNISHING_ICON_REGEX.test(icon)) {
      throw new FurnishingValidationError(
        'icon must be a lowercase kebab-case icon identifier.'
      );
    }
    patch.icon = icon;
  }

  if (raw.description !== undefined) {
    patch.description = normalizeOptionalString(
      raw.description,
      'description',
      MAX_FURNISHING_TEXT_LENGTH
    );
  }

  if (raw.sortOrder !== undefined) {
    patch.sortOrder = normalizeSortOrder(raw.sortOrder, existing.sortOrder);
  }

  if (raw.isActive !== undefined) {
    if (typeof raw.isActive !== 'boolean') {
      throw new FurnishingValidationError('isActive must be a boolean.');
    }
    patch.isActive = raw.isActive;
  }

  return patch;
}

export interface ValidatedListingFurnishingEntry {
  furnishingItemId: string;
  quantity: number;
  unit: FurnishingUnit;
  brand: string | null;
  condition: FurnishingCondition | null;
  specification: string | null;
  internalNotes: string | null;
  sortOrder: number;
}

export function validateUpsertListingFurnishingInput(
  raw: UpsertListingFurnishingInput,
  catalogueItem: FurnishingItem,
  options?: { allowInactiveItem?: boolean }
): ValidatedListingFurnishingEntry {
  if (!raw || typeof raw !== 'object') {
    throw new FurnishingValidationError('Invalid furnishing inventory item payload.');
  }

  if (!catalogueItem.isActive && !options?.allowInactiveItem) {
    throw new FurnishingValidationError(
      `Furnishing item "${catalogueItem.name}" is inactive and cannot be newly added.`
    );
  }

  const unit =
    raw.unit !== undefined && raw.unit !== null && String(raw.unit).trim() !== ''
      ? normalizeFurnishingUnit(raw.unit, 'unit')
      : catalogueItem.defaultUnit;

  if (!catalogueItem.allowedUnits.includes(unit)) {
    throw new FurnishingValidationError(
      `Unit "${unit}" is not allowed for "${catalogueItem.name}". Allowed units: ${catalogueItem.allowedUnits.join(', ')}.`
    );
  }

  const quantity = normalizeAndValidateQuantity(raw.quantity, unit);
  const brand = normalizeOptionalString(raw.brand, 'brand', MAX_FURNISHING_SHORT_TEXT_LENGTH);
  const condition = normalizeFurnishingCondition(raw.condition);
  const specification = normalizeOptionalString(
    raw.specification,
    'specification',
    MAX_FURNISHING_TEXT_LENGTH
  );
  const internalNotes = normalizeOptionalString(
    raw.internalNotes,
    'internalNotes',
    MAX_FURNISHING_NOTES_LENGTH
  );
  const sortOrder = normalizeSortOrder(raw.sortOrder, 0);

  return {
    furnishingItemId: catalogueItem.id,
    quantity,
    unit,
    brand,
    condition,
    specification,
    internalNotes,
    sortOrder,
  };
}

export function validateUpdateListingFurnishingInput(
  raw: UpdateListingFurnishingInput,
  existing: {
    quantity: number;
    unit: FurnishingUnit;
    brand: string | null;
    condition: FurnishingCondition | null;
    specification: string | null;
    internalNotes: string | null;
    sortOrder: number;
  },
  catalogueItem: FurnishingItem
): {
  quantity: number;
  unit: FurnishingUnit;
  brand: string | null;
  condition: FurnishingCondition | null;
  specification: string | null;
  internalNotes: string | null;
  sortOrder: number;
} {
  if (!raw || typeof raw !== 'object') {
    throw new FurnishingValidationError('Invalid furnishing inventory update payload.');
  }

  const unit =
    raw.unit !== undefined
      ? normalizeFurnishingUnit(raw.unit, 'unit')
      : existing.unit;

  if (!catalogueItem.allowedUnits.includes(unit)) {
    throw new FurnishingValidationError(
      `Unit "${unit}" is not allowed for "${catalogueItem.name}". Allowed units: ${catalogueItem.allowedUnits.join(', ')}.`
    );
  }

  const quantity =
    raw.quantity !== undefined
      ? normalizeAndValidateQuantity(raw.quantity, unit)
      : normalizeAndValidateQuantity(existing.quantity, unit);

  const brand =
    raw.brand !== undefined
      ? normalizeOptionalString(raw.brand, 'brand', MAX_FURNISHING_SHORT_TEXT_LENGTH)
      : existing.brand;

  const condition =
    raw.condition !== undefined
      ? normalizeFurnishingCondition(raw.condition)
      : existing.condition;

  const specification =
    raw.specification !== undefined
      ? normalizeOptionalString(raw.specification, 'specification', MAX_FURNISHING_TEXT_LENGTH)
      : existing.specification;

  const internalNotes =
    raw.internalNotes !== undefined
      ? normalizeOptionalString(raw.internalNotes, 'internalNotes', MAX_FURNISHING_NOTES_LENGTH)
      : existing.internalNotes;

  const sortOrder =
    raw.sortOrder !== undefined
      ? normalizeSortOrder(raw.sortOrder, existing.sortOrder)
      : existing.sortOrder;

  return {
    quantity,
    unit,
    brand,
    condition,
    specification,
    internalNotes,
    sortOrder,
  };
}
