import type { PropertyType } from './entities';

/**
 * Canonical configuration-level property typologies (Phase 3: Structured Typology Architecture).
 * Completely independent of BHK / bedroomCount and optional free-text configuration name.
 */
export const CONFIGURATION_TYPOLOGIES = [
  'APARTMENT',
  'STUDIO',
  'DUPLEX',
  'PENTHOUSE',
  'VILLA',
  'BUNGALOW',
  'OTHER',
] as const;

export type ConfigurationTypology = (typeof CONFIGURATION_TYPOLOGIES)[number];

export interface ConfigurationTypologyOption {
  value: ConfigurationTypology;
  label: string;
  pluralLabel: string;
  sortOrder: number;
}

export const CONFIGURATION_TYPOLOGY_OPTIONS: readonly ConfigurationTypologyOption[] = [
  { value: 'STUDIO', label: 'Studio', pluralLabel: 'Studios', sortOrder: 0 },
  { value: 'APARTMENT', label: 'Apartment', pluralLabel: 'Apartments', sortOrder: 1 },
  { value: 'DUPLEX', label: 'Duplex', pluralLabel: 'Duplexes', sortOrder: 2 },
  { value: 'PENTHOUSE', label: 'Penthouse', pluralLabel: 'Penthouses', sortOrder: 3 },
  { value: 'VILLA', label: 'Villa', pluralLabel: 'Villas', sortOrder: 4 },
  { value: 'BUNGALOW', label: 'Bungalow', pluralLabel: 'Bungalows', sortOrder: 5 },
  { value: 'OTHER', label: 'Other', pluralLabel: 'Residences', sortOrder: 6 },
] as const;

const TYPOLOGY_META_MAP = new Map<ConfigurationTypology, ConfigurationTypologyOption>(
  CONFIGURATION_TYPOLOGY_OPTIONS.map((opt) => [opt.value, opt])
);

/**
 * Type guard verifying a value is one of the canonical ConfigurationTypology literals.
 */
export function isValidConfigurationTypology(value: unknown): value is ConfigurationTypology {
  return (
    typeof value === 'string' &&
    (CONFIGURATION_TYPOLOGIES as readonly string[]).includes(value)
  );
}

/**
 * Strict parser for canonical typology values at application boundaries.
 * Accepts case-insensitive exact canonical values only; rejects unknown strings without silent coercion.
 */
export function parseConfigurationTypology(value: unknown): ConfigurationTypology | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (isValidConfigurationTypology(normalized)) {
    return normalized;
  }
  return null;
}

/**
 * Deterministic mapping from legacy project-level PropertyType to a default ConfigurationTypology.
 * Used ONLY when creating default form values or reading legacy unmigrated rows that lack a stored `typology`.
 * Never overrides a persisted configuration-level typology and never parses configuration names.
 */
export function mapProjectPropertyTypeToDefaultTypology(
  propertyType?: PropertyType | string | null
): ConfigurationTypology {
  if (!propertyType || typeof propertyType !== 'string') {
    return 'APARTMENT';
  }
  const normalized = propertyType.trim().toUpperCase();
  switch (normalized) {
    case 'APARTMENT':
    case 'FLAT':
      return 'APARTMENT';
    case 'STUDIO':
      return 'STUDIO';
    case 'DUPLEX':
      return 'DUPLEX';
    case 'PENTHOUSE':
      return 'PENTHOUSE';
    case 'VILLA':
      return 'VILLA';
    case 'BUNGALOW':
    case 'INDEPENDENT_HOUSE':
      return 'BUNGALOW';
    case 'PLOT':
    case 'OTHER':
      return 'OTHER';
    default:
      return 'APARTMENT';
  }
}

/**
 * Resolves the authoritative configuration typology:
 * 1. Stored structured `configTypology` when valid (canonical source of truth).
 * 2. Deterministic fallback from project-level `propertyType` ONLY when `configTypology` is missing
 *    (e.g., unmigrated database rows prior to Phase 3 migration execution).
 */
export function resolveConfigurationTypology(
  configTypology?: ConfigurationTypology | string | null,
  fallbackProjectPropertyType?: PropertyType | string | null
): ConfigurationTypology {
  const parsed = parseConfigurationTypology(configTypology);
  if (parsed) return parsed;
  return mapProjectPropertyTypeToDefaultTypology(fallbackProjectPropertyType);
}

/**
 * Maximum BHK bound aligned with PostgreSQL NUMERIC(4,1) precision (99.5).
 * Removes the legacy artificial 1..20 cap while maintaining numeric safety.
 */
export const MAX_BHK_VALUE = 99.5;
export const MIN_BHK_VALUE = 1;

/**
 * Checks whether a finite number is a valid half-bedroom increment (e.g., 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5...).
 * Rejects invalid fractions such as 1.2, 2.3, 3.7, 4.1 without silent rounding.
 */
export function isValidHalfBedroomIncrement(value: number): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < MIN_BHK_VALUE || value > MAX_BHK_VALUE) return false;
  const doubled = value * 2;
  return Math.abs(doubled - Math.round(doubled)) < 1e-9;
}

/**
 * Normalizes a numeric or string BHK value to a clean JS number preserving .5 increments,
 * or null if empty/missing, or NaN if unparseable.
 * Never uses parseInt and never silently truncates or rounds decimals.
 */
export function normalizeBhk(raw: number | string | null | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return NaN;
    // Strip floating point noise only at 6th decimal so 3.0 -> 3 and 3.5 -> 3.5, while 2.3 stays 2.3
    return Number(raw.toFixed(6));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    // Reject strings with trailing non-numeric characters (e.g. "2.5abc") that parseFloat would silently truncate
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      return NaN;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return NaN;
    return Number(parsed.toFixed(6));
  }
  return NaN;
}

export type ParsedBhkQueryResult =
  | { status: 'absent'; value: undefined }
  | { status: 'valid'; value: number }
  | { status: 'invalid'; raw: string; error: string };

/**
 * Strict parser for URL query parameters / filter inputs (e.g. `?bhk=3.5`, `?bedroomCount=2.5`).
 * Distinguishes:
 * - 'absent'  -> parameter omitted or blank/whitespace (unfiltered)
 * - 'valid'   -> valid half-bedroom increment (1, 1.5, 2, 2.5, ..., 99.5)
 * - 'invalid' -> explicitly provided non-half-step, out-of-range, or non-numeric input
 *                (e.g. 2.3, 3.7, 0, -1, abc, 2.5abc) — must NEVER be silently ignored as unfiltered.
 */
export function parseBhkQueryParamStrict(raw: string | null | undefined): ParsedBhkQueryResult {
  if (raw === undefined || raw === null) {
    return { status: 'absent', value: undefined };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { status: 'absent', value: undefined };
  }
  const normalized = normalizeBhk(trimmed);
  if (normalized === null || Number.isNaN(normalized) || !isValidHalfBedroomIncrement(normalized)) {
    return {
      status: 'invalid',
      raw: trimmed,
      error: `Invalid BHK filter '${trimmed}'. BHK must be between ${MIN_BHK_VALUE} and ${MAX_BHK_VALUE} in whole or half-bedroom increments (e.g., 1, 1.5, 2, 2.5, 3, 3.5).`,
    };
  }
  const cleanValue = Math.round(normalized * 2) / 2;
  return { status: 'valid', value: cleanValue };
}

/**
 * Convenience wrapper returning a valid normalized half-bedroom number or undefined if empty/invalid.
 * For API routes and discovery filters where invalid input must be rejected (HTTP 400 or 0 results),
 * use `parseBhkQueryParamStrict` instead.
 */
export function parseBhkQueryParam(raw: string | null | undefined): number | undefined {
  const parsed = parseBhkQueryParamStrict(raw);
  return parsed.status === 'valid' ? parsed.value : undefined;
}

export type BhkValidationResult =
  | { valid: true; value: number | null; error?: never }
  | { valid: false; value?: never; error: string };

/**
 * Centralized BHK validation helper used across services, APIs, and admin forms.
 *
 * Rules:
 * - Half-bedroom increments only (1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, ...).
 * - Invalid fractions (1.2, 2.3, 3.7, 4.1) are explicitly rejected without silent rounding.
 * - STUDIO and OTHER allow null/blank BHK.
 * - STUDIO rejects multi-bedroom combinations (> 1 BHK) to prevent misleading labels like "3.5 BHK Studio".
 * - All other typologies require a valid half-bedroom count unless `allowNull` is explicitly true.
 */
export function validateBhk(
  raw: unknown,
  options?: {
    typology?: ConfigurationTypology | null;
    allowNull?: boolean;
  }
): BhkValidationResult {
  const typology = options?.typology ?? null;
  const isStudio = typology === 'STUDIO';
  const isOther = typology === 'OTHER';
  const allowNull = options?.allowNull ?? (isStudio || isOther);

  const isBlank =
    raw === undefined ||
    raw === null ||
    (typeof raw === 'string' && raw.trim() === '');

  if (isBlank) {
    if (allowNull) {
      return { valid: true, value: null };
    }
    return {
      valid: false,
      error: 'Bedroom count (BHK) is required and must be in 0.5 increments (e.g., 1, 1.5, 2, 2.5, 3, 3.5).',
    };
  }

  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return {
      valid: false,
      error: 'Bedroom count (BHK) must be a valid number in 0.5 increments (e.g., 2, 2.5, 3, 3.5).',
    };
  }

  const normalized = normalizeBhk(raw);
  if (normalized === null || Number.isNaN(normalized)) {
    return {
      valid: false,
      error: 'Bedroom count (BHK) must be a valid number in 0.5 increments (e.g., 2, 2.5, 3, 3.5).',
    };
  }

  if (normalized < MIN_BHK_VALUE || normalized > MAX_BHK_VALUE) {
    return {
      valid: false,
      error: `Bedroom count (BHK) must be between ${MIN_BHK_VALUE} and ${MAX_BHK_VALUE} in 0.5 increments.`,
    };
  }

  if (!isValidHalfBedroomIncrement(normalized)) {
    return {
      valid: false,
      error: `Invalid bedroom count (${normalized}). BHK must be in whole or half-bedroom increments (e.g., 1, 1.5, 2, 2.5, 3, 3.5).`,
    };
  }

  // Canonical clean float (e.g., 3.0 -> 3, 3.5 -> 3.5)
  const cleanValue = Math.round(normalized * 2) / 2;

  if (isStudio && cleanValue > 1) {
    return {
      valid: false,
      error: 'Studio configurations cannot have more than 1 bedroom. Leave Bedroom Count blank for Studio, or select another typology.',
    };
  }

  return { valid: true, value: cleanValue };
}

export interface AreaHierarchyValidationResult {
  valid: boolean;
  errors: {
    carpetArea?: string;
    builtUpArea?: string;
    superBuiltUpArea?: string;
  };
  messages: string[];
}

/**
 * Validates the canonical physical area hierarchy for populated measurements:
 *   Carpet Area <= Built-up Area <= Super Built-up Area
 *
 * Only compares populated positive finite values; missing optional fields are allowed.
 */
export function validateAreaHierarchy(areas: {
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
}): AreaHierarchyValidationResult {
  const carpet =
    typeof areas.carpetArea === 'number' && Number.isFinite(areas.carpetArea) && areas.carpetArea > 0
      ? areas.carpetArea
      : null;
  const builtUp =
    typeof areas.builtUpArea === 'number' && Number.isFinite(areas.builtUpArea) && areas.builtUpArea > 0
      ? areas.builtUpArea
      : null;
  const superBuiltUp =
    typeof areas.superBuiltUpArea === 'number' &&
    Number.isFinite(areas.superBuiltUpArea) &&
    areas.superBuiltUpArea > 0
      ? areas.superBuiltUpArea
      : null;

  const errors: AreaHierarchyValidationResult['errors'] = {};
  const messages: string[] = [];

  if (carpet !== null && builtUp !== null && carpet > builtUp) {
    const msg = `Built-up Area (${builtUp.toLocaleString('en-IN')} sq.ft.) cannot be smaller than Carpet Area (${carpet.toLocaleString('en-IN')} sq.ft.).`;
    errors.builtUpArea = msg;
    messages.push(msg);
  }

  if (carpet !== null && superBuiltUp !== null && carpet > superBuiltUp) {
    const msg = `Super Built-up Area (${superBuiltUp.toLocaleString('en-IN')} sq.ft.) cannot be smaller than Carpet Area (${carpet.toLocaleString('en-IN')} sq.ft.).`;
    errors.superBuiltUpArea = msg;
    messages.push(msg);
  }

  if (builtUp !== null && superBuiltUp !== null && builtUp > superBuiltUp) {
    const msg = `Super Built-up Area (${superBuiltUp.toLocaleString('en-IN')} sq.ft.) cannot be smaller than Built-up Area (${builtUp.toLocaleString('en-IN')} sq.ft.).`;
    errors.superBuiltUpArea = errors.superBuiltUpArea
      ? `${errors.superBuiltUpArea} Also smaller than Built-up Area (${builtUp.toLocaleString('en-IN')} sq.ft.).`
      : msg;
    messages.push(msg);
  }

  return {
    valid: messages.length === 0,
    errors,
    messages,
  };
}

/**
 * Formats a PriceBasis enum value into human-readable display copy.
 */
export function formatPriceBasisLabel(priceBasis?: string | null): string {
  switch (priceBasis) {
    case 'CARPET_AREA':
      return 'Carpet Area';
    case 'BUILT_UP_AREA':
      return 'Built-up Area';
    case 'SUPER_BUILT_UP_AREA':
      return 'Super Built-up Area';
    default:
      return priceBasis ? priceBasis.replace(/_/g, ' ') : 'Area Basis';
  }
}

export function formatPriceBasisShortLabel(priceBasis?: string | null): string {
  switch (priceBasis) {
    case 'CARPET_AREA':
      return 'Carpet';
    case 'BUILT_UP_AREA':
      return 'Built-up';
    case 'SUPER_BUILT_UP_AREA':
      return 'Super Built-up';
    default:
      return priceBasis ? priceBasis.replace(/_/g, ' ') : '—';
  }
}

/**
 * Formats a numeric BHK count canonically without trailing `.0`:
 * - 3.0 -> "3"
 * - 3.5 -> "3.5"
 * - 4.0 -> "4"
 * - 4.5 -> "4.5"
 * Returns null if null/undefined/invalid/<=0.
 */
export function formatBhkNumber(value: number | string | null | undefined): string | null {
  const normalized = normalizeBhk(value);
  if (normalized === null || Number.isNaN(normalized) || normalized <= 0) {
    return null;
  }
  return Number.isInteger(normalized) ? String(normalized) : String(Number(normalized.toFixed(1)));
}

/**
 * Formats a canonical BHK string: e.g., "3 BHK", "3.5 BHK", or null when absent.
 */
export function formatBhkLabel(value: number | string | null | undefined): string | null {
  const numStr = formatBhkNumber(value);
  return numStr ? `${numStr} BHK` : null;
}

/**
 * Serializes a validated BHK number for PostgreSQL NUMERIC(4,1) storage (string | null).
 * Whole numbers serialize as "3" (compatible with both NUMERIC(4,1) and pre-migration INTEGER columns),
 * while fractional values serialize as "3.5".
 */
export function serializeBhkForDb(value: number | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (!Number.isFinite(value)) return null;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * Deserializes a PostgreSQL NUMERIC(4,1) or legacy INTEGER value into a clean JS number | null.
 */
export function deserializeBhkFromDb(raw: number | string | null | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw));
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 10) / 10;
}

export function formatTypologyLabel(typology?: ConfigurationTypology | string | null): string {
  const parsed = parseConfigurationTypology(typology);
  if (!parsed) return 'Apartment';
  return TYPOLOGY_META_MAP.get(parsed)?.label ?? 'Apartment';
}

export function formatTypologyPluralLabel(typology?: ConfigurationTypology | string | null): string {
  const parsed = parseConfigurationTypology(typology);
  if (!parsed) return 'Apartments';
  return TYPOLOGY_META_MAP.get(parsed)?.pluralLabel ?? 'Apartments';
}

export function getTypologySortOrder(typology?: ConfigurationTypology | string | null): number {
  const parsed = parseConfigurationTypology(typology);
  if (!parsed) return 99;
  return TYPOLOGY_META_MAP.get(parsed)?.sortOrder ?? 99;
}

/**
 * Canonical public display label built purely from structured (bedroomCount, typology):
 * - (2, APARTMENT)   -> "2 BHK Apartment"
 * - (1.5, APARTMENT) -> "1.5 BHK Apartment"
 * - (3, DUPLEX)      -> "3 BHK Duplex"
 * - (4, PENTHOUSE)   -> "4 BHK Penthouse"
 * - (3, VILLA)       -> "3 BHK Villa"
 * - (4, BUNGALOW)    -> "4 BHK Bungalow"
 * - (null, STUDIO)   -> "Studio"
 * - (3, OTHER)       -> "3 BHK"
 * - (null, OTHER)    -> "Configuration"
 */
export function formatStructuredTypologyDisplay(input: {
  bedroomCount?: number | null;
  typology?: ConfigurationTypology | null;
}): string {
  const bhkLabel = formatBhkLabel(input.bedroomCount);
  const typology = input.typology ?? null;

  if (typology === 'STUDIO') {
    return 'Studio';
  }

  if (typology === 'OTHER') {
    return bhkLabel || 'Configuration';
  }

  if (typology) {
    const typeLabel = formatTypologyLabel(typology);
    return bhkLabel ? `${bhkLabel} ${typeLabel}` : typeLabel;
  }

  return bhkLabel || 'Configuration';
}

/**
 * Returns the optional variant/config name ONLY when it adds distinct information beyond
 * the structured (bedroomCount, typology) display label. Prevents redundant stacked displays
 * such as "3 BHK" above "3 BHK Apartment" or "Studio" above "Studio".
 */
export function getDistinctConfigVariantLabel(input: {
  bedroomCount?: number | null;
  typology?: ConfigurationTypology | null;
  name?: string | null;
}): string | null {
  const trimmed = typeof input.name === 'string' ? input.name.trim() : '';
  if (!trimmed) return null;

  const structured = formatStructuredTypologyDisplay({
    bedroomCount: input.bedroomCount,
    typology: input.typology,
  });
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]/g, '');

  if (norm(trimmed) === norm(structured) || compact(trimmed) === compact(structured)) {
    return null;
  }

  const bhkLabel = formatBhkLabel(input.bedroomCount);
  if (bhkLabel && (norm(trimmed) === norm(bhkLabel) || compact(trimmed) === compact(bhkLabel))) {
    return null;
  }

  if (input.typology === 'STUDIO' && norm(trimmed) === 'studio') {
    return null;
  }

  return trimmed;
}

/**
 * Formats a clean buyer-facing configuration label combining structured identity with
 * an optional non-redundant variant name, e.g. "3.5 BHK Duplex • Sky Residence".
 */
export function formatBuyerConfigurationLabel(input: {
  bedroomCount?: number | null;
  typology?: ConfigurationTypology | null;
  name?: string | null;
}): string {
  const structured = formatStructuredTypologyDisplay({
    bedroomCount: input.bedroomCount,
    typology: input.typology,
  });
  const variant = getDistinctConfigVariantLabel(input);
  if (!variant) return structured;

  // If the variant already begins with the exact structured label (e.g. "3.5 BHK Duplex - Sky Residence"),
  // strip the duplicated leading structured prefix so the preview does not repeat BHK/typology.
  const escapedStructured = structured.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = variant
    .replace(new RegExp(`^${escapedStructured}\\s*(?:[-–—·•:|]\\s*)?`, 'i'), '')
    .trim();

  if (!stripped) return structured;
  return `${structured} • ${stripped}`;
}

/**
 * Deterministic comparator for structured (bedroomCount, typology) pairs:
 * 1. Studio (with null bedroomCount) first, followed by numeric bedroomCount ascending (1, 1.5, 2, 2.5, 3, 3.5...)
 * 2. Typology canonical sort order (STUDIO -> APARTMENT -> DUPLEX -> PENTHOUSE -> VILLA -> BUNGALOW -> OTHER)
 */
export function compareStructuredTypologies(
  a: { bedroomCount?: number | null; typology?: ConfigurationTypology | null },
  b: { bedroomCount?: number | null; typology?: ConfigurationTypology | null }
): number {
  const aIsNullStudio = a.typology === 'STUDIO' && (a.bedroomCount == null || a.bedroomCount <= 0);
  const bIsNullStudio = b.typology === 'STUDIO' && (b.bedroomCount == null || b.bedroomCount <= 0);
  if (aIsNullStudio !== bIsNullStudio) return aIsNullStudio ? -1 : 1;

  const aBhk = typeof a.bedroomCount === 'number' && Number.isFinite(a.bedroomCount) && a.bedroomCount > 0 ? a.bedroomCount : null;
  const bBhk = typeof b.bedroomCount === 'number' && Number.isFinite(b.bedroomCount) && b.bedroomCount > 0 ? b.bedroomCount : null;

  if (aBhk !== null && bBhk !== null) {
    if (aBhk !== bBhk) return aBhk - bBhk;
  } else if (aBhk !== null) {
    return -1;
  } else if (bBhk !== null) {
    return 1;
  }

  return getTypologySortOrder(a.typology) - getTypologySortOrder(b.typology);
}

/**
 * Resolves a human-readable configuration label for floor-plan metadata (altText, caption, audit labels).
 * Never returns an empty string: falls back to structured typology display, then "Configuration".
 */
export function resolveFloorPlanConfigLabel(config: {
  name?: string | null;
  bedroomCount?: number | null;
  typology?: ConfigurationTypology | null;
}): string {
  const trimmedName = typeof config.name === 'string' ? config.name.trim() : '';
  if (trimmedName) {
    return trimmedName;
  }
  const structured = formatStructuredTypologyDisplay({
    bedroomCount: config.bedroomCount,
    typology: config.typology,
  }).trim();
  return structured || 'Configuration';
}

/**
 * Builds a clean, URL/filesystem-safe floor plan filename slug.
 * Never produces leading/trailing hyphens (e.g. "-floor-plan.png") when config.name is blank.
 */
export function buildFloorPlanFilename(
  config: {
    name?: string | null;
    bedroomCount?: number | null;
    typology?: ConfigurationTypology | null;
  },
  extension = 'png'
): string {
  const label = resolveFloorPlanConfigLabel(config);
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const safeSlug = slug || 'configuration';
  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  return `${safeSlug}-floor-plan.${safeExt}`;
}

