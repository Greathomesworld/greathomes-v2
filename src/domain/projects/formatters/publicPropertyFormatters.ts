import type { PublicListingFurnishingDto } from '../../furnishings/dto';
import {
  type ConfigurationTypology,
  formatBhkNumber,
  resolveConfigurationTypology,
} from '../typology';

/**
 * Neutral, public-safe property formatting utilities shared across public
 * property detail pages, discovery surfaces, and admin display adapters.
 *
 * STRICT PRIVACY & ACCURACY INVARIANTS:
 * - Never imports Admin DTOs or operational fields.
 * - Never fabricates missing values (e.g. NULL possession NEVER defaults to "Ready to Move").
 * - Always distinguishes 0 and false from NULL / undefined.
 * - Never exposes furnishing `internalNotes` or staff metadata.
 */

export interface ZeroAwareSpecFormatResult {
  text: string | null;
  isMissing: boolean;
  isZero: boolean;
}

export interface TriStateBooleanFormatResult {
  text: 'Yes' | 'No' | null;
  isMissing: boolean;
  isFalse: boolean;
}

export interface PublicFurnishingDisplayItem {
  id: string;
  furnishingItemId: string;
  name: string;
  slug: string;
  category: string;
  categoryLabel: string;
  icon: string;
  quantity: number;
  unit: string;
  unitLabel: string;
  quantityDisplay: string | null;
  brand: string | null;
  condition: string | null;
  conditionLabel: string | null;
  specification: string | null;
  sortOrder: number;
}

export interface GroupedPublicFurnishingCategory {
  categoryKey: string;
  categoryLabel: string;
  items: PublicFurnishingDisplayItem[];
}

export function formatEnumDisplayLabel(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatPublicPropertyTypeLabel(propertyType?: string | null): string | null {
  if (!propertyType || typeof propertyType !== 'string') return null;
  const normalized = propertyType.trim().toUpperCase();
  if (!normalized) return null;
  switch (normalized) {
    case 'APARTMENT':
      return 'Apartment';
    case 'FLAT':
      return 'Flat';
    case 'VILLA':
      return 'Villa';
    case 'INDEPENDENT_HOUSE':
      return 'Independent House';
    case 'PLOT':
      return 'Residential Plot';
    case 'DUPLEX':
      return 'Duplex';
    case 'PENTHOUSE':
      return 'Penthouse';
    case 'STUDIO':
      return 'Studio';
    case 'BUNGALOW':
      return 'Bungalow';
    case 'OTHER':
      return 'Residence';
    default:
      return formatEnumDisplayLabel(propertyType);
  }
}

export function formatPublicTypologyLabel(typology?: string | null): string | null {
  if (!typology || typeof typology !== 'string') return null;
  const normalized = typology.trim().toUpperCase();
  if (!normalized) return null;
  switch (normalized) {
    case 'APARTMENT':
      return 'Apartment';
    case 'STUDIO':
      return 'Studio';
    case 'DUPLEX':
      return 'Duplex';
    case 'PENTHOUSE':
      return 'Penthouse';
    case 'VILLA':
      return 'Villa';
    case 'BUNGALOW':
      return 'Bungalow';
    case 'PLOT':
      return 'Plot';
    case 'INDEPENDENT_HOUSE':
      return 'Independent House';
    default:
      return formatEnumDisplayLabel(typology);
  }
}

export function formatPublicFacingLabel(facing?: string | null): string | null {
  if (!facing || typeof facing !== 'string') return null;
  const normalized = facing.trim().toUpperCase();
  if (!normalized || normalized === 'UNKNOWN' || normalized === 'UNSPECIFIED') {
    return null;
  }
  switch (normalized) {
    case 'NORTH':
      return 'North';
    case 'SOUTH':
      return 'South';
    case 'EAST':
      return 'East';
    case 'WEST':
      return 'West';
    case 'NORTH_EAST':
      return 'North-East';
    case 'NORTH_WEST':
      return 'North-West';
    case 'SOUTH_EAST':
      return 'South-East';
    case 'SOUTH_WEST':
      return 'South-West';
    case 'MAIN_ROAD':
      return 'Main Road';
    case 'PARK':
      return 'Park / Garden';
    case 'POOL':
      return 'Pool';
    case 'CORNER_PLOT':
      return 'Corner Plot (Legacy)';
    default:
      return formatEnumDisplayLabel(facing);
  }
}

/**
 * Formats coarse floor band only. Never exposes exact floor numbers.
 */
export function formatPublicFloorBandLabel(floorCategory?: string | null): string | null {
  if (!floorCategory || typeof floorCategory !== 'string') return null;
  const normalized = floorCategory.trim().toUpperCase();
  if (!normalized) return null;
  switch (normalized) {
    case 'GROUND_FLOOR':
      return 'Ground Floor';
    case 'LOWER_FLOOR':
    case 'LOW_FLOOR':
      return 'Lower Floor';
    case 'MID_FLOOR':
      return 'Mid Floor';
    case 'HIGHER_FLOOR':
    case 'HIGH_FLOOR':
      return 'Higher Floor';
    case 'TOP_FLOOR':
      return 'Top Floor';
    default:
      return formatEnumDisplayLabel(floorCategory);
  }
}

export function formatPublicFurnishingStatusLabel(furnishing?: string | null): string | null {
  if (!furnishing || typeof furnishing !== 'string') return null;
  const normalized = furnishing.trim().toUpperCase();
  if (!normalized) return null;
  switch (normalized) {
    case 'FULLY_FURNISHED':
      return 'Fully Furnished';
    case 'SEMI_FURNISHED':
      return 'Semi-Furnished';
    case 'UNFURNISHED':
      return 'Unfurnished';
    default:
      return formatEnumDisplayLabel(furnishing);
  }
}

export function formatIndianDateDisplay(dateInput?: string | Date | null): string | null {
  if (!dateInput) return null;
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Canonical formatter for Resale possession and Rental availability status.
 *
 * STRICT INVARIANT:
 * - Never fabricates "Ready to Move" when `possession` is null, undefined, or empty.
 * - Preserves actual recorded dates where available.
 * - Never infers availability from parent project completion status.
 */
export function formatPossessionOrAvailability(
  possession?: string | null,
  dateInput?: string | Date | null
): string | null {
  if (!possession || typeof possession !== 'string') return null;
  const normalized = possession.trim().toUpperCase();
  if (!normalized) return null;

  const formattedDate = formatIndianDateDisplay(dateInput);

  switch (normalized) {
    case 'READY':
    case 'READY_TO_MOVE':
      return 'Ready to Move';
    case 'UNDER_CONSTRUCTION':
      return formattedDate ? `Under Construction (by ${formattedDate})` : 'Under Construction';
    case 'OCCUPIED':
      return 'Occupied';
    case 'AVAILABLE_FROM_DATE':
      return formattedDate ? `From ${formattedDate}` : 'Available from Date';
    default:
      return formatEnumDisplayLabel(possession);
  }
}

export function formatPublicProjectStatusLabel(status?: string | null): string | null {
  if (!status || typeof status !== 'string') return null;
  const normalized = status.trim().toUpperCase();
  if (!normalized) return null;
  switch (normalized) {
    case 'UPCOMING':
      return 'Upcoming';
    case 'NEW_LAUNCH':
      return 'New Launch';
    case 'UNDER_CONSTRUCTION':
      return 'Under Construction';
    case 'READY_TO_MOVE':
      return 'Ready to Move';
    case 'COMPLETED':
      return 'Completed';
    case 'SOLD_OUT':
      return 'Sold Out';
    default:
      return formatEnumDisplayLabel(status);
  }
}

export function formatSqftDisplay(sqft?: number | null): string | null {
  if (typeof sqft !== 'number' || !Number.isFinite(sqft) || sqft <= 0) return null;
  return `${sqft.toLocaleString('en-IN')} sq.ft.`;
}

/**
 * Zero-aware integer structural specification formatter.
 * Strictly distinguishes valid stored `0` from missing `null`/`undefined`.
 */
export function formatZeroAwareIntegerSpec(
  val: number | null | undefined,
  options?: {
    zeroLabel?: string;
    singular?: string;
    plural?: string;
  }
): ZeroAwareSpecFormatResult {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { text: null, isMissing: true, isZero: false };
  }
  if (val === 0) {
    if (options?.zeroLabel) {
      return { text: options.zeroLabel, isMissing: false, isZero: true };
    }
    const unit = options?.plural ? ` ${options.plural}` : '';
    return { text: `0${unit}`, isMissing: false, isZero: true };
  }
  if (options?.singular && options?.plural) {
    return {
      text: `${val} ${val === 1 ? options.singular : options.plural}`,
      isMissing: false,
      isZero: false,
    };
  }
  return { text: String(val), isMissing: false, isZero: false };
}

/**
 * Tri-state boolean formatter.
 * Strictly distinguishes stored `false` ("No") from missing `null`/`undefined` (null).
 */
export function formatTriStateBoolean(val?: boolean | null): TriStateBooleanFormatResult {
  if (val === true) {
    return { text: 'Yes', isMissing: false, isFalse: false };
  }
  if (val === false) {
    return { text: 'No', isMissing: false, isFalse: true };
  }
  return { text: null, isMissing: true, isFalse: false };
}

/**
 * Resolves a public listing's display title with custom headline precedence
 * and safe, property-type-aware structured fallback.
 * Never fabricates residential BHK for Plots.
 */
export function resolvePublicListingTitle(
  dto: {
    headline?: string | null;
    propertyType: string;
    typology?: ConfigurationTypology | string | null;
    bedroomCount?: number | null;
    configuration?: string | null;
    plotArea?: number | null;
    project?: { name: string } | null;
    customProjectDisplay?: string | null;
    customLocalityDisplay?: string | null;
  },
  resolvedLoc: { name: string } | null
): {
  title: string;
  headline: string | null;
  hasCustomHeadline: boolean;
  structuredTitle: string;
} {
  const isPlot = (dto.propertyType || '').toUpperCase() === 'PLOT';
  const resolvedTypology = resolveConfigurationTypology(dto.typology, dto.propertyType);
  const isStudio = resolvedTypology === 'STUDIO';
  const propTypeDisplay = formatPublicPropertyTypeLabel(dto.propertyType) || 'Residential';
  const formattedBhk = formatBhkNumber(dto.bedroomCount);
  const plotAreaFormatted = formatSqftDisplay(dto.plotArea);

  let subject = propTypeDisplay;
  if (isPlot) {
    subject = plotAreaFormatted ? `Residential Plot (${plotAreaFormatted})` : 'Residential Plot';
  } else if (isStudio) {
    subject = propTypeDisplay.toLowerCase().includes('studio')
      ? propTypeDisplay
      : `Studio ${propTypeDisplay}`;
  } else if (formattedBhk) {
    subject = `${formattedBhk} BHK ${propTypeDisplay}`;
  } else if (dto.configuration && dto.configuration.trim().length > 0) {
    const cfg = dto.configuration.trim();
    subject = cfg.toLowerCase().includes(propTypeDisplay.toLowerCase())
      ? cfg
      : `${cfg} ${propTypeDisplay}`;
  }

  const placeSuffix = dto.project?.name
    ? ` at ${dto.project.name}`
    : dto.customProjectDisplay?.trim()
      ? ` at ${dto.customProjectDisplay.trim()}`
      : resolvedLoc?.name
        ? ` in ${resolvedLoc.name}`
        : dto.customLocalityDisplay?.trim()
          ? ` in ${dto.customLocalityDisplay.trim()}`
          : '';

  const structuredTitle = `${subject}${placeSuffix}`;
  const trimmedHeadline = typeof dto.headline === 'string' ? dto.headline.trim() : '';

  if (trimmedHeadline.length > 0) {
    return {
      title: trimmedHeadline,
      headline: trimmedHeadline,
      hasCustomHeadline: true,
      structuredTitle,
    };
  }

  return {
    title: structuredTitle,
    headline: null,
    hasCustomHeadline: false,
    structuredTitle,
  };
}

/**
 * Builds a null-safe breadcrumb leaf label for Resale and Rental detail pages.
 * Never outputs "null Resale" or "null For Rent".
 */
export function buildPublicBreadcrumbLeafLabel(listing: {
  mode: 'RESALE' | 'RENTAL';
  propertyType: string;
  propertyTypeDisplay?: string | null;
  typology?: string | null;
  configuration?: string | null;
  bedroomCount?: number | null;
  plotAreaDisplay?: string | null;
  headline?: string | null;
}): string {
  const isResale = listing.mode === 'RESALE';
  const suffix = isResale ? 'Resale' : 'For Rent';
  const isPlot = (listing.propertyType || '').toUpperCase() === 'PLOT';
  const isStudio = (listing.typology || '').toUpperCase() === 'STUDIO';
  const propLabel =
    listing.propertyTypeDisplay?.trim() ||
    formatPublicPropertyTypeLabel(listing.propertyType) ||
    'Property';
  const trimmedConfig = listing.configuration?.trim() || null;
  const trimmedHeadline = listing.headline?.trim() || null;

  if (isPlot) {
    if (trimmedHeadline) return trimmedHeadline;
    return listing.plotAreaDisplay
      ? `Residential Plot (${listing.plotAreaDisplay}) ${suffix}`
      : `Residential Plot ${suffix}`;
  }

  if (trimmedConfig) {
    return `${trimmedConfig} ${suffix}`;
  }

  if (isStudio) {
    return `Studio ${suffix}`;
  }

  const bhkText = formatBhkNumber(listing.bedroomCount);
  if (bhkText) {
    return `${bhkText} BHK ${suffix}`;
  }

  if (trimmedHeadline) {
    return trimmedHeadline;
  }

  return `${propLabel} ${suffix}`;
}

export function formatFurnishingUnitLabel(unit?: string | null, quantity = 1): string {
  if (!unit) return quantity === 1 ? 'Unit' : 'Units';
  switch (unit.toUpperCase()) {
    case 'PIECE':
    case 'PIECES':
    case 'UNIT':
    case 'UNITS':
    case 'COUNT':
      return quantity === 1 ? 'Unit' : 'Units';
    case 'SET':
    case 'SETS':
      return quantity === 1 ? 'Set' : 'Sets';
    case 'PAIR':
    case 'PAIRS':
      return quantity === 1 ? 'Pair' : 'Pairs';
    case 'SQ_FT':
    case 'SQFT':
      return 'Sq. Ft.';
    case 'RUNNING_FT':
      return 'Running Ft.';
    case 'ROOM':
    case 'ROOMS':
      return quantity === 1 ? 'Room' : 'Rooms';
    case 'TON':
    case 'TONS':
      return quantity === 1 ? 'Ton' : 'Tons';
    default:
      return formatEnumDisplayLabel(unit) || (quantity === 1 ? 'Unit' : 'Units');
  }
}

export function formatFurnishingConditionLabel(condition?: string | null): string | null {
  if (!condition) return null;
  switch (condition.toUpperCase()) {
    case 'BRAND_NEW':
    case 'NEW':
      return 'Brand New';
    case 'EXCELLENT':
      return 'Excellent';
    case 'GOOD':
      return 'Good';
    case 'FAIR':
      return 'Fair';
    case 'USED':
      return 'Used';
    case 'NEEDS_ATTENTION':
      return 'Needs Attention';
    default:
      return formatEnumDisplayLabel(condition);
  }
}

const CANONICAL_FURNISHING_CATEGORY_LABELS: Record<string, string> = {
  FURNITURE: 'Furniture',
  APPLIANCES: 'Appliances',
  ELECTRICAL_FITTINGS: 'Electrical & Lighting Fittings',
  KITCHEN_BATH_FIXTURES: 'Kitchen & Bath Fixtures',
  INTERIOR_FINISHES: 'Interior Finishes',
};

/**
 * Explicit allow-list sanitizer for public furnishing DTOs.
 * Defensively strips any non-public fields (including `internalNotes`, staff metadata, or timestamps).
 */
export function sanitizePublicListingFurnishingDto(
  item: PublicListingFurnishingDto
): PublicListingFurnishingDto {
  return {
    id: item.id,
    furnishingItemId: item.furnishingItemId,
    name: item.name,
    slug: item.slug,
    category: item.category,
    icon: item.icon,
    quantity: item.quantity,
    unit: item.unit,
    brand: item.brand ?? null,
    condition: item.condition ?? null,
    specification: item.specification ?? null,
    sortOrder: item.sortOrder,
  };
}

/**
 * Groups public-safe listing furnishing items by category.
 * Accepts ONLY PublicListingFurnishingDto-shaped objects and never copies `internalNotes`.
 */
export function groupPublicFurnishingsByCategory(
  furnishings?: ReadonlyArray<PublicListingFurnishingDto> | null
): GroupedPublicFurnishingCategory[] {
  if (!Array.isArray(furnishings) || furnishings.length === 0) return [];

  const sorted = [...furnishings].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const groups = new Map<string, GroupedPublicFurnishingCategory>();

  for (const rawItem of sorted) {
    if (!rawItem || !rawItem.id || !rawItem.name) continue;
    const item = sanitizePublicListingFurnishingDto(rawItem);
    const rawCat = (item.category || 'GENERAL').toUpperCase();
    const categoryLabel =
      CANONICAL_FURNISHING_CATEGORY_LABELS[rawCat] || formatEnumDisplayLabel(rawCat) || 'General';
    const unitLabel = formatFurnishingUnitLabel(item.unit, item.quantity);
    const quantityDisplay =
      typeof item.quantity === 'number' && Number.isFinite(item.quantity)
        ? `${item.quantity} ${unitLabel}`
        : null;

    const safeItem: PublicFurnishingDisplayItem = {
      id: item.id,
      furnishingItemId: item.furnishingItemId,
      name: item.name,
      slug: item.slug,
      category: rawCat,
      categoryLabel,
      icon: item.icon,
      quantity: item.quantity,
      unit: item.unit,
      unitLabel,
      quantityDisplay,
      brand: item.brand?.trim() || null,
      condition: item.condition ?? null,
      conditionLabel: formatFurnishingConditionLabel(item.condition),
      specification: item.specification?.trim() || null,
      sortOrder: item.sortOrder ?? 0,
    };

    let bucket = groups.get(rawCat);
    if (!bucket) {
      bucket = {
        categoryKey: rawCat,
        categoryLabel,
        items: [],
      };
      groups.set(rawCat, bucket);
    }
    bucket.items.push(safeItem);
  }

  return Array.from(groups.values());
}

export interface DeduplicatableAmenityLike {
  id: string;
  name: string;
  slug?: string | null;
  category?: string | null;
  icon?: string | null;
  isFeatured?: boolean;
  sortOrder?: number;
}

function normalizeAmenityIdentityKeys(item: DeduplicatableAmenityLike): string[] {
  const keys: string[] = [];
  if (item.id && item.id.trim()) {
    keys.push(`id::${item.id.trim().toLowerCase()}`);
  }
  if (item.slug && item.slug.trim()) {
    keys.push(`slug::${item.slug.trim().toLowerCase()}`);
  }
  if (item.name && item.name.trim()) {
    keys.push(`name::${item.name.trim().toLowerCase().replace(/\s+/g, ' ')}`);
  }
  return keys;
}

/**
 * Separates and deduplicates canonical Project Amenities ("Amenities in This Project")
 * and Listing-level Amenities ("Amenities in This Property").
 *
 * Guarantees:
 * - Project amenities are never copied into listing-level amenities.
 * - Neither section contains internal duplicates.
 * - No amenity appears in both sections (project amenities take precedence when the same
 *   canonical amenity is attached to both the project and the listing).
 */
export function resolveSeparateAmenityGroups<T extends DeduplicatableAmenityLike>(
  listingAmenities?: ReadonlyArray<T> | null,
  projectAmenities?: ReadonlyArray<T> | null
): {
  projectAmenities: T[];
  propertyAmenities: T[];
} {
  const seenProjectKeys = new Set<string>();
  const cleanProjectAmenities: T[] = [];

  if (Array.isArray(projectAmenities)) {
    for (const item of projectAmenities) {
      if (!item || !item.name || !item.name.trim()) continue;
      const keys = normalizeAmenityIdentityKeys(item);
      if (keys.some((k) => seenProjectKeys.has(k))) continue;
      for (const k of keys) seenProjectKeys.add(k);
      cleanProjectAmenities.push(item);
    }
  }

  const seenListingKeys = new Set<string>(seenProjectKeys);
  const cleanPropertyAmenities: T[] = [];

  if (Array.isArray(listingAmenities)) {
    for (const item of listingAmenities) {
      if (!item || !item.name || !item.name.trim()) continue;
      const keys = normalizeAmenityIdentityKeys(item);
      if (keys.some((k) => seenListingKeys.has(k))) continue;
      for (const k of keys) seenListingKeys.add(k);
      cleanPropertyAmenities.push(item);
    }
  }

  return {
    projectAmenities: cleanProjectAmenities,
    propertyAmenities: cleanPropertyAmenities,
  };
}

export type TenantFriendlyFurnishingCategoryKey =
  | 'FURNITURE'
  | 'APPLIANCES'
  | 'BEDROOM'
  | 'KITCHEN'
  | 'BATHROOM'
  | 'OTHER';

export const TENANT_FRIENDLY_FURNISHING_CATEGORY_ORDER: readonly TenantFriendlyFurnishingCategoryKey[] =
  ['FURNITURE', 'APPLIANCES', 'BEDROOM', 'KITCHEN', 'BATHROOM', 'OTHER'] as const;

export const TENANT_FRIENDLY_FURNISHING_CATEGORY_LABELS: Record<
  TenantFriendlyFurnishingCategoryKey,
  string
> = {
  FURNITURE: 'Furniture',
  APPLIANCES: 'Appliances',
  BEDROOM: 'Bedroom',
  KITCHEN: 'Kitchen',
  BATHROOM: 'Bathroom',
  OTHER: 'Other',
};

export interface TenantFriendlyConditionDisplay {
  label: string;
  tone: 'positive' | 'neutral' | 'attention';
}

export interface TenantFriendlyFurnishingDisplayItem {
  id: string;
  furnishingItemId: string;
  name: string;
  slug: string;
  canonicalCategory: string;
  categoryKey: TenantFriendlyFurnishingCategoryKey;
  categoryLabel: string;
  icon: string;
  quantity: number;
  unit: string;
  quantityLabel: string | null;
  brand: string | null;
  condition: string | null;
  conditionLabel: string | null;
  conditionTone: 'positive' | 'neutral' | 'attention' | null;
  specification: string | null;
  sortOrder: number;
}

export interface GroupedTenantFriendlyFurnishingCategory {
  categoryKey: TenantFriendlyFurnishingCategoryKey;
  categoryLabel: string;
  items: TenantFriendlyFurnishingDisplayItem[];
}

export function formatTenantFriendlyQuantityNumber(quantity: number): string {
  if (!Number.isFinite(quantity)) return '';
  if (Number.isInteger(quantity)) {
    return quantity.toLocaleString('en-IN');
  }
  return quantity.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/**
 * Formats canonical furnishing quantities and units into warm, tenant-friendly labels
 * without exposing technical unit enums (UNIT, PAIR, SET, SQ_FT, RUNNING_FT).
 * Preserves decimal quantities accurately.
 */
export function formatTenantFriendlyFurnishingQuantity(
  quantity: number | null | undefined,
  unit?: string | null
): string | null {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }

  const numStr = formatTenantFriendlyQuantityNumber(quantity);
  const normalizedUnit = (unit || 'UNIT').trim().toUpperCase();

  switch (normalizedUnit) {
    case 'UNIT':
    case 'UNITS':
    case 'PIECE':
    case 'PIECES':
    case 'COUNT':
      return `${numStr} included`;
    case 'PAIR':
    case 'PAIRS':
      return quantity === 1 ? `${numStr} pair` : `${numStr} pairs`;
    case 'SET':
    case 'SETS':
      return quantity === 1 ? `${numStr} set` : `${numStr} sets`;
    case 'SQ_FT':
    case 'SQFT':
      return `${numStr} sq. ft.`;
    case 'RUNNING_FT':
      return `${numStr} running ft.`;
    case 'ROOM':
    case 'ROOMS':
      return quantity === 1 ? `${numStr} room` : `${numStr} rooms`;
    case 'TON':
    case 'TONS':
      return quantity === 1 ? `${numStr} ton` : `${numStr} tons`;
    default:
      return `${numStr} included`;
  }
}

/**
 * Formats canonical furnishing condition into honest, tenant-friendly language.
 * Never exposes raw enums such as NEEDS_ATTENTION, and never hides genuine condition info.
 */
export function formatTenantFriendlyFurnishingCondition(
  condition?: string | null
): TenantFriendlyConditionDisplay | null {
  if (!condition || typeof condition !== 'string') return null;
  const normalized = condition.trim().toUpperCase();
  if (!normalized) return null;

  switch (normalized) {
    case 'NEW':
    case 'BRAND_NEW':
      return { label: 'Brand new', tone: 'positive' };
    case 'EXCELLENT':
      return { label: 'Excellent condition', tone: 'positive' };
    case 'GOOD':
      return { label: 'Good condition', tone: 'neutral' };
    case 'FAIR':
      return { label: 'Fair condition', tone: 'neutral' };
    case 'USED':
      return { label: 'Previously used', tone: 'neutral' };
    case 'NEEDS_ATTENTION':
      return { label: 'Minor maintenance needed', tone: 'attention' };
    default: {
      const label = formatEnumDisplayLabel(condition);
      return label ? { label, tone: 'neutral' } : null;
    }
  }
}

/**
 * Maps canonical furnishing items into tenant-friendly public display groups:
 * Furniture, Appliances, Bedroom, Kitchen, Bathroom, Other.
 * Does NOT alter canonical database categories or admin terminology.
 */
export function resolveTenantFriendlyFurnishingCategory(item: {
  slug?: string | null;
  name?: string | null;
  category?: string | null;
}): TenantFriendlyFurnishingCategoryKey {
  const slug = (item.slug || '').trim().toLowerCase();
  const name = (item.name || '').trim().toLowerCase();
  const canonicalCategory = (item.category || '').trim().toUpperCase();
  const combined = `${slug} ${name}`;

  if (
    slug === 'bed' ||
    slug === 'wardrobe' ||
    slug === 'dressing-table' ||
    /\b(bed|beds|wardrobe|wardrobes|mattress|dressing|almirah|nightstand|bedside)\b/.test(combined)
  ) {
    return 'BEDROOM';
  }

  if (
    slug === 'modular-kitchen' ||
    slug === 'kitchen-chimney' ||
    slug === 'built-in-hob' ||
    /\b(kitchen|chimney|hob|gas stove|cooktop|gas-stove|sink)\b/.test(combined)
  ) {
    return 'KITCHEN';
  }

  if (
    slug === 'bathroom-fittings' ||
    slug === 'bathroom-vanity' ||
    slug === 'shower-enclosure' ||
    slug === 'geyser' ||
    /\b(bathroom|bath|shower|vanity|geyser|water heater|water-heater|sanitary)\b/.test(combined)
  ) {
    return 'BATHROOM';
  }

  if (
    canonicalCategory === 'APPLIANCES' ||
    slug === 'air-conditioner' ||
    slug === 'refrigerator' ||
    slug === 'washing-machine' ||
    slug === 'microwave' ||
    slug === 'television' ||
    slug === 'water-purifier' ||
    slug === 'dishwasher' ||
    /\b(air conditioner|split ac|refrigerator|fridge|washing machine|microwave|television|water purifier|dishwasher|oven)\b/.test(
      combined
    )
  ) {
    return 'APPLIANCES';
  }

  if (canonicalCategory === 'FURNITURE') {
    return 'FURNITURE';
  }

  return 'OTHER';
}

/**
 * Groups public-safe listing furnishing items into tenant-friendly public categories.
 * Strictly strips internalNotes via allow-list sanitizer and omits empty categories.
 */
export function groupFurnishingsForPublicDisplay(
  furnishings?: ReadonlyArray<PublicListingFurnishingDto> | null
): GroupedTenantFriendlyFurnishingCategory[] {
  if (!Array.isArray(furnishings) || furnishings.length === 0) return [];

  const sorted = [...furnishings].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const buckets = new Map<
    TenantFriendlyFurnishingCategoryKey,
    TenantFriendlyFurnishingDisplayItem[]
  >();

  for (const rawItem of sorted) {
    if (!rawItem || !rawItem.id || !rawItem.name) continue;
    const item = sanitizePublicListingFurnishingDto(rawItem);
    const categoryKey = resolveTenantFriendlyFurnishingCategory(item);
    const categoryLabel = TENANT_FRIENDLY_FURNISHING_CATEGORY_LABELS[categoryKey];
    const conditionDisplay = formatTenantFriendlyFurnishingCondition(item.condition);

    const displayItem: TenantFriendlyFurnishingDisplayItem = {
      id: item.id,
      furnishingItemId: item.furnishingItemId,
      name: item.name,
      slug: item.slug,
      canonicalCategory: item.category,
      categoryKey,
      categoryLabel,
      icon: item.icon,
      quantity: item.quantity,
      unit: item.unit,
      quantityLabel: formatTenantFriendlyFurnishingQuantity(item.quantity, item.unit),
      brand: item.brand?.trim() || null,
      condition: item.condition ?? null,
      conditionLabel: conditionDisplay?.label ?? null,
      conditionTone: conditionDisplay?.tone ?? null,
      specification: item.specification?.trim() || null,
      sortOrder: item.sortOrder ?? 0,
    };

    const list = buckets.get(categoryKey) || [];
    list.push(displayItem);
    buckets.set(categoryKey, list);
  }

  const ordered: GroupedTenantFriendlyFurnishingCategory[] = [];
  for (const key of TENANT_FRIENDLY_FURNISHING_CATEGORY_ORDER) {
    const items = buckets.get(key);
    if (items && items.length > 0) {
      ordered.push({
        categoryKey: key,
        categoryLabel: TENANT_FRIENDLY_FURNISHING_CATEGORY_LABELS[key],
        items,
      });
    }
  }

  return ordered;
}

