import {
  PublicProjectConfigurationDto,
  PublicProjectMediaDto,
  getConfigurationCardAreaInfo,
  formatStartingPrice,
  sortConfigurations,
} from '@/src/domain/projects/dto/projectDto';
import { PriceBasis, PropertyType } from '@/src/domain/projects/entities';
import {
  ConfigurationTypology,
  compareStructuredTypologies,
  formatBhkNumber,
  formatStructuredTypologyDisplay,
  formatTypologyLabel,
  resolveConfigurationTypology,
} from '@/src/domain/projects/typology';
import { formatIndianPrice } from '@/src/components/discovery/formatters';

const SQFT_TO_SQM = 0.092903;

/**
 * Future Floor Plan Viewer Contract definition (Phase 05F.5.A foundation)
 */
export interface OpenFloorPlansParams {
  projectId: string;
  configurationId?: string;
  initialMediaId?: string;
}

/**
 * Clean Frontend View Model for a Project Configuration
 * Derived purely from the PublicProjectConfigurationDto and media list.
 */
export interface ProjectConfigurationViewModel {
  id: string;
  projectId?: string;
  name: string;
  typology: ConfigurationTypology; // Canonical structured typology (APARTMENT, STUDIO, DUPLEX, PENTHOUSE, VILLA, BUNGALOW, OTHER)
  typologyCategory: string; // Structured category key & label (e.g. "2.5 BHK Apartment", "3 BHK Duplex", "Studio")
  bedroomCount: number | null;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  primaryAreaValue: number | null;
  primaryAreaDisplay: string | null; // e.g. "1,260 sq.ft."
  primaryAreaSqmDisplay: string | null; // e.g. "117.06 sq.m."
  primaryAreaBasis: PriceBasis;
  primaryAreaBasisLabel: string; // "Carpet Area" | "Built-up Area" | "Super Built-up Area"
  startingPrice: number;
  startingPriceFormatted: string;
  compactPriceFormatted: string; // e.g. "₹89.41 L" or "Price on Request"
  priceOnRequest: boolean;
  priceBasis: PriceBasis;
  effectivePricePerSqft: number | null;
  rateDisplay: string | null; // e.g. "₹8,450/sq.ft. · Carpet"
  rateBasisLabel: string; // "Carpet", "Built-up", or "Super Built-up"
  hasRate: boolean;
  carpetAreaDisplay: string | null;
  builtUpAreaDisplay: string | null;
  superBuiltUpAreaDisplay: string | null;
  secondaryAreaLabel: string | null;
  secondaryAreaDisplay: string | null;
  floorPlans: PublicProjectMediaDto[];
  floorPlanCount: number;
  hasFloorPlans: boolean;
  availability: string;
}

export interface TypologyAreaBasisRange {
  basis: PriceBasis;
  label: string; // "Carpet Area" | "Built-up Area" | "Super Built-up Area"
  shortLabel: string; // "Carpet" | "Built-up" | "Super Built-up"
  min: number;
  max: number;
  display: string; // e.g. "876 – 1,525 sq.ft." or "1,120 sq.ft."
  count: number;
}

export interface TypologyCategorySummary {
  key: string; // Structured category key (e.g. "2 BHK Apartment", "3 BHK Duplex", "Studio")
  typology: ConfigurationTypology;
  bedroomCount: number | null;
  label: string; // e.g. "2 BHK Apartment", "3 BHK Duplex", "4 BHK Penthouse", "Studio"
  shortLabel: string; // Concise label when project has single typology (e.g. "2 BHK", "3.5 BHK"), or full structured label when mixed
  layoutCount: number;
  totalFloorPlansCount: number;
  /**
   * Basis-safe area ranges. Never mixes Carpet, Built-up, and Super Built-up in the same range.
   * When all configurations in a category share a canonical basis, this array has 1 entry.
   * When configurations use differing area bases, each basis is kept in its own entry.
   */
  areaBasisRanges: TypologyAreaBasisRange[];
  hasMixedAreaBases: boolean;
  minPrice: number | null;
  maxPrice: number | null;
  pricedLayoutCount: number;
  porLayoutCount: number;
  isPriceOnRequest: boolean;
  hasMixedPriceOnRequest: boolean;
  priceRangeDisplay: string; // e.g. "₹89.41 L – ₹1.03 Cr" | "₹78 L" | "Price on Request"
  layouts: ProjectConfigurationViewModel[];
}

export type CanonicalConfigurationAvailability =
  | 'AVAILABLE'
  | 'LIMITED'
  | 'FEW_UNITS_LEFT'
  | 'ON_REQUEST'
  | 'SOLD_OUT'
  | 'NOT_AVAILABLE';

export interface ConfigurationAvailabilityBadgeInfo {
  status: CanonicalConfigurationAvailability;
  label: string;
  tone: 'available' | 'limited' | 'request' | 'sold_out';
}

const CANONICAL_AVAILABILITY_MAP: Record<
  CanonicalConfigurationAvailability,
  { label: string; tone: 'available' | 'limited' | 'request' | 'sold_out' }
> = {
  AVAILABLE: { label: 'Available', tone: 'available' },
  LIMITED: { label: 'Limited Units', tone: 'limited' },
  FEW_UNITS_LEFT: { label: 'Few Units Left', tone: 'limited' },
  ON_REQUEST: { label: 'On Request', tone: 'request' },
  SOLD_OUT: { label: 'Sold Out', tone: 'sold_out' },
  NOT_AVAILABLE: { label: 'Not Available', tone: 'sold_out' },
};

/**
 * Resolves a canonical configuration availability status to its display badge.
 * Never invents availability statuses or infers availability from price or floor plans.
 */
export function getConfigurationAvailabilityBadge(
  rawAvailability?: string | null
): ConfigurationAvailabilityBadgeInfo | null {
  if (!rawAvailability || typeof rawAvailability !== 'string') {
    return null;
  }
  const normalized = rawAvailability.trim().toUpperCase() as CanonicalConfigurationAvailability;
  const mapped = CANONICAL_AVAILABILITY_MAP[normalized];
  if (!mapped) {
    return null;
  }
  return {
    status: normalized,
    label: mapped.label,
    tone: mapped.tone,
  };
}

/**
 * Merges genuine configuration availability overrides onto canonical project configurations.
 * - Matches strictly by configurationId === config.id.
 * - Never allows synthetic fallback_<id> records or invalid statuses to overwrite canonical availability.
 * - Preserves each configuration's canonical availability when no explicit override exists.
 */
export function mergeConfigurationAvailabilityOverrides(
  configurations: PublicProjectConfigurationDto[] = [],
  overrides: Array<{
    id?: string | null;
    configurationId?: string | null;
    availabilityStatus?: string | null;
  }> = []
): PublicProjectConfigurationDto[] {
  if (!configurations || configurations.length === 0) return [];
  if (!overrides || overrides.length === 0) return configurations;

  const overrideMap = new Map<string, CanonicalConfigurationAvailability>();
  for (const record of overrides) {
    if (!record || !record.configurationId) continue;
    if (typeof record.id === 'string' && record.id.startsWith('fallback_')) {
      continue;
    }
    const badge = getConfigurationAvailabilityBadge(record.availabilityStatus);
    if (badge) {
      overrideMap.set(record.configurationId, badge.status);
    }
  }

  if (overrideMap.size === 0) return configurations;

  return configurations.map((cfg) => {
    const overrideStatus = overrideMap.get(cfg.id);
    return overrideStatus ? { ...cfg, availability: overrideStatus } : cfg;
  });
}

/**
 * Typology Filter item for dynamic client-side filtering
 */
export interface TypologyFilterItem {
  key: string;
  label: string;
  count: number;
}

/**
 * Maps PriceBasis enum to user-facing labels.
 */
export function getPriceBasisLabels(basis?: PriceBasis | null): {
  full: string;
  short: string;
} {
  switch (basis) {
    case 'BUILT_UP_AREA':
      return { full: 'Built-up Area', short: 'Built-up' };
    case 'SUPER_BUILT_UP_AREA':
      return { full: 'Super Built-up Area', short: 'Super Built-up' };
    case 'CARPET_AREA':
    default:
      return { full: 'Carpet Area', short: 'Carpet' };
  }
}

function isPositiveFinite(val?: number | null): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

/**
 * Formats square-feet numeric values with Indian number grouping.
 */
export function formatSqftValue(sqft: number): string {
  const rounded = Math.round(sqft * 100) / 100;
  return `${rounded.toLocaleString('en-IN')} sq.ft.`;
}

/**
 * Formats an area range strictly within the same measurement basis.
 */
export function formatSqftRange(min: number, max: number): string {
  const cleanMin = Math.round(min * 100) / 100;
  const cleanMax = Math.round(max * 100) / 100;
  if (cleanMin === cleanMax) {
    return `${cleanMin.toLocaleString('en-IN')} sq.ft.`;
  }
  return `${cleanMin.toLocaleString('en-IN')} – ${cleanMax.toLocaleString('en-IN')} sq.ft.`;
}

/**
 * Converts sq.ft. to sq.m. display string (e.g. "117.06 sq.m.").
 */
export function formatSqmFromSqft(sqft?: number | null): string | null {
  if (!isPositiveFinite(sqft)) return null;
  const sqm = Math.round(sqft * SQFT_TO_SQM * 100) / 100;
  return `${sqm.toLocaleString('en-IN', { maximumFractionDigits: 2 })} sq.m.`;
}

/**
 * Resolves the canonical structured typology category string from structured `bedroomCount` + `typology`.
 * Never infers typology from `config.name` when structured typology or bedroomCount is present.
 * Falls back to name parsing ONLY if both `typology` and `bedroomCount` are completely absent (legacy mock fallback).
 */
export function extractTypologyCategory(
  config: PublicProjectConfigurationDto,
  propertyType?: PropertyType | string | null
): string {
  const hasStructuredTypology = Boolean(config.typology);
  const hasStructuredBhk =
    typeof config.bedroomCount === 'number' &&
    Number.isFinite(config.bedroomCount) &&
    config.bedroomCount > 0;

  if (hasStructuredTypology || hasStructuredBhk) {
    const resolvedTypology = resolveConfigurationTypology(config.typology, propertyType);
    return formatStructuredTypologyDisplay({
      bedroomCount: hasStructuredBhk ? config.bedroomCount : null,
      typology: resolvedTypology,
    });
  }

  // Legacy fallback strictly when neither structured typology nor bedroomCount exists
  const rawName = (config.name || '').trim();
  const bhkMatch = rawName.match(/(\d+(?:\.\d+)?)\s*BHK/i);
  if (bhkMatch) {
    const resolvedTypology = resolveConfigurationTypology(null, propertyType);
    return formatStructuredTypologyDisplay({
      bedroomCount: Number(bhkMatch[1]),
      typology: resolvedTypology,
    });
  }

  const lower = rawName.toLowerCase();
  if (lower.includes('studio')) return 'Studio';
  if (lower.includes('penthouse')) return 'Penthouse';
  if (lower.includes('duplex')) return 'Duplex';
  if (lower.includes('villa')) return 'Villa';
  if (lower.includes('bungalow')) return 'Bungalow';
  if (lower.includes('plot')) return 'Plot';

  return rawName || 'Configuration';
}

/**
 * Formats a typology category label.
 * When `category` is already a structured display string (e.g. "3 BHK Duplex", "4 BHK Penthouse", "Studio"),
 * returns it unchanged without overriding its independent typology with the project-level propertyType.
 */
export function formatTypologyCategoryLabel(
  category: string,
  propertyType?: PropertyType | string | null
): string {
  const cleanCategory = category.trim();
  const isBareBhk = /^\d+(?:\.\d+)?\s*BHK$/i.test(cleanCategory);

  if (isBareBhk) {
    const bhkNum = Number(cleanCategory.replace(/\s*BHK$/i, ''));
    const resolvedTypology = resolveConfigurationTypology(null, propertyType);
    return formatStructuredTypologyDisplay({
      bedroomCount: Number.isFinite(bhkNum) ? bhkNum : null,
      typology: resolvedTypology,
    });
  }

  return cleanCategory;
}

const GENERIC_NON_VARIANT_WORDS = new Set([
  'apartment',
  'apartments',
  'flat',
  'flats',
  'unit',
  'units',
  'configuration',
  'configurations',
  'config',
  'floor',
  'plan',
  'plans',
  'floorplan',
  'floorplans',
  'layout',
  'layouts',
  'carpet',
  'built',
  'up',
  'builtup',
  'super',
  'area',
  'sba',
  'sbu',
  'bua',
  'ca',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const STRUCTURAL_NON_BHK_CATEGORIES = new Set([
  'studio',
  'penthouse',
  'duplex',
  'villa',
  'bungalow',
  'plot',
]);

/**
 * Deterministically extracts meaningful custom/variant label text from a configuration's
 * stored `name` (e.g. "Premium", "Luxury", "Corner Unit", "Type A", "Sky Residence", "Garden Home",
 * or any arbitrary administrator-entered label).
 *
 * Returns `null` when `name` is blank or merely repeats the structured BHK/typology, area values/units,
 * area basis labels, or generic filler words. Uses no hardcoded allowlist of custom labels and
 * never mutates IDs, UUIDs, or stored configuration names.
 */
export function formatConfigurationVariantLabel(input: {
  name?: string | null;
  typology?: ConfigurationTypology | null;
  typologyCategory?: string | null;
  bedroomCount?: number | null;
  primaryAreaValue?: number | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
}): string | null {
  const rawName = (input.name || '').trim();
  if (!rawName) return null;

  let cleaned = rawName;

  // 1. Strip explicit BHK tokens (e.g. "2 BHK", "3.5 BHK", "2BHK")
  cleaned = cleaned.replace(/\b\d+(?:\.\d+)?\s*bhk\b/gi, ' ');

  // 2. Avoid duplicating the exact standalone structured typology word when `cleaned` ONLY repeats it
  //    (e.g., typology=PENTHOUSE with name="Penthouse" -> null, whereas typology=APARTMENT with name="Duplex" -> preserved "Duplex",
  //    and typology=PENTHOUSE with name="Sky Residence" -> preserved "Sky Residence").
  const structuredTypologyLabel = input.typology ? formatTypologyLabel(input.typology).toLowerCase() : null;
  if (
    structuredTypologyLabel &&
    structuredTypologyLabel !== 'other' &&
    cleaned.trim().toLowerCase() === structuredTypologyLabel
  ) {
    return null;
  }

  // Legacy non-BHK standalone category dedup (e.g. category="Studio" & name="Studio")
  const category = (input.typologyCategory || '').trim();
  const hasNumericBhk =
    /^\d+(?:\.\d+)?\s*bhk\b/i.test(category) ||
    (typeof input.bedroomCount === 'number' && Number.isFinite(input.bedroomCount) && input.bedroomCount > 0);
  if (
    !hasNumericBhk &&
    category &&
    STRUCTURAL_NON_BHK_CATEGORIES.has(category.toLowerCase()) &&
    cleaned.trim().toLowerCase() === category.toLowerCase()
  ) {
    return null;
  }

  // 3. Strip area values with units (e.g. "676 Sq.ft.", "725 Sq.ft", "1,260 sqft", "105.4 sq.m.")
  cleaned = cleaned.replace(
    /\b\d[\d,]*(?:\.\d+)?\s*(?:sq\.?\s*ft\.?|sqft|sft|sq\.?\s*m\.?|sqm|sq\.?\s*yd\.?|sqyd)\b\.?/gi,
    ' '
  );

  // 4. Strip parenthetical area-basis tags like "(SBA)", "(SBU)", "(Carpet)", "(Built-up)"
  cleaned = cleaned.replace(
    /\(\s*(?:(?:super\s+)?built[\s-]*up(?:\s+area)?|carpet(?:\s+area)?|sba|sbu|bua|ca)\s*\)/gi,
    ' '
  );

  // 5. Strip standalone area-basis phrases (e.g. "Super Built-up Area", "Carpet Area", "SBA", "SBU")
  cleaned = cleaned.replace(
    /\b(?:super\s+built[\s-]*up(?:\s+area)?|built[\s-]*up(?:\s+area)?|carpet\s+area|sba|sbu|bua)\b/gi,
    ' '
  );

  // 6. Strip standalone numeric tokens matching any known area on the configuration
  const knownAreas = [
    input.primaryAreaValue,
    input.carpetArea,
    input.builtUpArea,
    input.superBuiltUpArea,
  ].filter((v): v is number => isPositiveFinite(v));

  for (const area of knownAreas) {
    const rounded = Math.round(area);
    const formatted = rounded.toLocaleString('en-IN');
    const plain = String(rounded);
    for (const token of new Set([formatted, plain, String(area)])) {
      cleaned = cleaned.replace(new RegExp(`\\b${escapeRegex(token)}\\b`, 'g'), ' ');
    }
  }

  // 7. Clean empty parentheses/brackets and dangling leading/trailing separators (including "+")
  cleaned = cleaned
    .replace(/\(\s*[-–—·|/:,+]*\s*\)/g, ' ')
    .replace(/\[\s*[-–—·|/:,+]*\s*\]/g, ' ')
    .replace(/^[\s\-–—·|/:,.)+]+/, '')
    .replace(/[\s\-–—·|/:,.(+]+$/, '')
    .replace(/\s*[-–—·|/]+\s*[-–—·|/]+\s*/g, ' · ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return null;

  // 8. Suppress bare 3+ digit area-only numbers left without units (e.g. "844", "1105", "1430")
  if (/^\d[\d,]*(?:\.\d+)?$/.test(cleaned) && cleaned.replace(/[^\d]/g, '').length >= 3) {
    return null;
  }

  // 9. Suppress purely generic words left behind without a distinguishing qualifier (e.g. "Apartment", "Unit", "Layout")
  const tokens = cleaned
    .toLowerCase()
    .split(/[\s\-–—·|/:,]+/)
    .filter(Boolean);

  if (tokens.length === 0 || tokens.every((t) => GENERIC_NON_VARIANT_WORDS.has(t))) {
    return null;
  }

  return cleaned;
}

/**
 * Formats a safe, human-readable display title for accessibility labels, image alt text,
 * and enquiry context without duplicating BHK/area and without ever returning an empty string
 * when `config.name` is intentionally left blank.
 */
export function formatConfigurationDisplayTitle(
  config: Pick<
    ProjectConfigurationViewModel,
    | 'name'
    | 'typology'
    | 'typologyCategory'
    | 'bedroomCount'
    | 'primaryAreaValue'
    | 'carpetArea'
    | 'builtUpArea'
    | 'superBuiltUpArea'
  >
): string {
  const variant = formatConfigurationVariantLabel(config);
  const category = (config.typologyCategory || '').trim();
  if (category && variant) {
    return `${category} · ${variant}`;
  }
  return category || variant || (config.name || '').trim() || 'Configuration';
}

/**
 * Formats a concise, non-redundant configuration summary for New Booking discovery cards
 * and New Booking sections. Uses structured `(bedroomCount, typology)` directly when provided,
 * preventing outputs like "3 BHK · 3 BHK" or empty headings while preserving fractional BHKs,
 * Studio, independent typologies, and any meaningful custom label.
 */
export function formatNewBookingConfigurationSummary(input: {
  configurationName?: string | null;
  typology?: ConfigurationTypology | null;
  propertyType?: PropertyType | string | null;
  bedroomCount?: number | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
}): string {
  const rawName = (input.configurationName || '').trim();
  const hasStructuredBhk =
    typeof input.bedroomCount === 'number' &&
    Number.isFinite(input.bedroomCount) &&
    input.bedroomCount > 0;

  let category: string | null = null;
  if (input.typology || hasStructuredBhk) {
    const resolvedTypology = input.typology
      ? input.typology
      : input.propertyType
      ? resolveConfigurationTypology(null, input.propertyType)
      : undefined;
    category = formatStructuredTypologyDisplay({
      bedroomCount: hasStructuredBhk ? input.bedroomCount : null,
      typology: resolvedTypology,
    });
  } else if (rawName) {
    const bhkMatch = rawName.match(/(\d+(?:\.\d+)?)\s*BHK/i);
    if (bhkMatch) {
      category = `${formatBhkNumber(Number(bhkMatch[1]))} BHK`;
    } else {
      const lower = rawName.toLowerCase();
      if (lower.includes('studio')) category = 'Studio';
      else if (lower.includes('penthouse')) category = 'Penthouse';
      else if (lower.includes('duplex')) category = 'Duplex';
      else if (lower.includes('villa')) category = 'Villa';
      else if (lower.includes('bungalow')) category = 'Bungalow';
      else if (lower.includes('plot')) category = 'Plot';
    }
  }

  const variant = formatConfigurationVariantLabel({
    name: rawName,
    typology: input.typology,
    typologyCategory: category,
    bedroomCount: input.bedroomCount,
    carpetArea: input.carpetArea,
    builtUpArea: input.builtUpArea,
    superBuiltUpArea: input.superBuiltUpArea,
  });

  const combined = [category, variant].filter(Boolean).join(' · ');
  return combined || rawName || 'Configuration';
}

/**
 * Formats a concise chip label for configuration switching inside ProjectFloorPlanViewer.
 * When category tabs are active (`omitCategory: true`), omits the repeated BHK category
 * so chips stay short and scannable (e.g. "676 sq.ft." or "1,240 sq.ft. · Corner Unit").
 */
export function formatViewerChipLabel(
  config: ProjectConfigurationViewModel,
  options?: { omitCategory?: boolean }
): string {
  const omitCategory = Boolean(options?.omitCategory);
  const variant = formatConfigurationVariantLabel(config);

  if (omitCategory) {
    if (config.primaryAreaDisplay && variant) {
      return `${config.primaryAreaDisplay} · ${variant}`;
    }
    if (config.primaryAreaDisplay) {
      return config.primaryAreaDisplay;
    }
    if (variant) {
      return variant;
    }
    return config.name || config.typologyCategory || 'Layout';
  }

  if (variant && config.primaryAreaDisplay) {
    return `${config.typologyCategory} · ${variant}`;
  }
  if (config.primaryAreaDisplay) {
    return `${config.typologyCategory} · ${config.primaryAreaDisplay}`;
  }
  if (variant) {
    return `${config.typologyCategory} · ${variant}`;
  }
  return config.typologyCategory || config.name || 'Layout';
}

/**
 * Formats the primary active-layout heading inside ProjectFloorPlanViewer header
 * so the selected layout identity is prioritized over a long project name on mobile.
 */
export function formatViewerHeaderTitle(config: ProjectConfigurationViewModel): string {
  const variant = formatConfigurationVariantLabel(config);
  const basisShort = getPriceBasisLabels(config.primaryAreaBasis).full;

  if (variant && config.primaryAreaDisplay) {
    return `${variant} · ${config.primaryAreaDisplay}`;
  }
  if (config.primaryAreaDisplay) {
    return `${config.primaryAreaDisplay} · ${basisShort}`;
  }
  if (variant) {
    return variant;
  }
  return config.name || config.typologyCategory || 'Floor Plan';
}

/**
 * Resolves the primary area value & basis for a configuration without mixing bases.
 * Follows the configuration's canonical `priceBasis` first, only falling back when that basis field is absent.
 */
function resolvePrimaryAreaForConfig(dto: PublicProjectConfigurationDto): {
  value: number | null;
  basis: PriceBasis;
} {
  if (dto.priceBasis === 'SUPER_BUILT_UP_AREA') {
    if (isPositiveFinite(dto.superBuiltUpArea)) {
      return { value: dto.superBuiltUpArea, basis: 'SUPER_BUILT_UP_AREA' };
    }
  } else if (dto.priceBasis === 'BUILT_UP_AREA') {
    if (isPositiveFinite(dto.builtUpArea)) {
      return { value: dto.builtUpArea, basis: 'BUILT_UP_AREA' };
    }
  } else if (dto.priceBasis === 'CARPET_AREA') {
    if (isPositiveFinite(dto.carpetArea)) {
      return { value: dto.carpetArea, basis: 'CARPET_AREA' };
    }
  }

  // Safe fallback strictly preserving the actual basis of whichever populated area exists
  if (isPositiveFinite(dto.carpetArea)) {
    return { value: dto.carpetArea, basis: 'CARPET_AREA' };
  }
  if (isPositiveFinite(dto.builtUpArea)) {
    return { value: dto.builtUpArea, basis: 'BUILT_UP_AREA' };
  }
  if (isPositiveFinite(dto.superBuiltUpArea)) {
    return { value: dto.superBuiltUpArea, basis: 'SUPER_BUILT_UP_AREA' };
  }

  return { value: null, basis: dto.priceBasis || 'CARPET_AREA' };
}

/**
 * Maps a PublicProjectConfigurationDto to the clean ProjectConfigurationViewModel.
 * Adheres strictly to canonical pricing rules and area breakdown.
 */
export function mapDtoToConfigurationViewModel(
  dto: PublicProjectConfigurationDto,
  mediaList: PublicProjectMediaDto[] = [],
  projectId?: string,
  projectPriceOnRequest = false,
  propertyType?: PropertyType | string | null
): ProjectConfigurationViewModel {
  const areaInfo = getConfigurationCardAreaInfo(dto);
  const primaryArea = resolvePrimaryAreaForConfig(dto);
  const primaryBasisLabels = getPriceBasisLabels(primaryArea.basis);

  // Resolve floor plans for this specific configuration
  const configFloorPlans: PublicProjectMediaDto[] = (() => {
    // 1. Direct floorPlans array on the DTO
    if (dto.floorPlans && dto.floorPlans.length > 0) {
      return dto.floorPlans;
    }
    // 2. Search project media matching configurationId or floorPlanMediaId
    if (mediaList.length > 0) {
      const matched = mediaList.filter(
        (m) =>
          (m.configurationId === dto.id ||
            (dto.floorPlanMediaId && (m.id === dto.floorPlanMediaId || m.mediaId === dto.floorPlanMediaId))) &&
          m.category === 'FLOOR_PLANS'
      );
      if (matched.length > 0) return matched;

      if (dto.floorPlanMediaId) {
        const direct = mediaList.find((m) => m.id === dto.floorPlanMediaId || m.mediaId === dto.floorPlanMediaId);
        if (direct) return [direct];
      }
    }
    return [];
  })();

  const typology = resolveConfigurationTypology(dto.typology, propertyType);
  const typologyCategory = extractTypologyCategory(dto, propertyType);

  const isPor =
    Boolean(projectPriceOnRequest) ||
    Boolean(dto.priceOnRequest) ||
    !isPositiveFinite(dto.price);

  const validPrice = isPor ? 0 : dto.price;

  return {
    id: dto.id,
    projectId,
    name: dto.name,
    typology,
    typologyCategory,
    bedroomCount: dto.bedroomCount ?? null,
    carpetArea: isPositiveFinite(dto.carpetArea) ? dto.carpetArea : null,
    builtUpArea: isPositiveFinite(dto.builtUpArea) ? dto.builtUpArea : null,
    superBuiltUpArea: isPositiveFinite(dto.superBuiltUpArea) ? dto.superBuiltUpArea : null,
    primaryAreaValue: primaryArea.value,
    primaryAreaDisplay: primaryArea.value ? formatSqftValue(primaryArea.value) : null,
    primaryAreaSqmDisplay: formatSqmFromSqft(primaryArea.value),
    primaryAreaBasis: primaryArea.basis,
    primaryAreaBasisLabel: primaryBasisLabels.full,
    startingPrice: validPrice,
    startingPriceFormatted: isPor ? 'Price on Request' : formatStartingPrice(validPrice),
    compactPriceFormatted: isPor ? 'Price on Request' : formatIndianPrice(validPrice),
    priceOnRequest: isPor,
    priceBasis: dto.priceBasis,
    effectivePricePerSqft: isPor ? null : (dto.effectivePricePerSqft ?? null),
    rateDisplay: isPor ? null : areaInfo.rateDisplay,
    rateBasisLabel: areaInfo.rateBasisLabel,
    hasRate: !isPor && Boolean(areaInfo.rateDisplay),
    carpetAreaDisplay: areaInfo.carpetAreaDisplay,
    builtUpAreaDisplay: isPositiveFinite(dto.builtUpArea) ? formatSqftValue(dto.builtUpArea) : null,
    superBuiltUpAreaDisplay: isPositiveFinite(dto.superBuiltUpArea)
      ? formatSqftValue(dto.superBuiltUpArea)
      : null,
    secondaryAreaLabel: areaInfo.secondaryAreaLabel,
    secondaryAreaDisplay: areaInfo.secondaryAreaDisplay,
    floorPlans: configFloorPlans,
    floorPlanCount: configFloorPlans.length,
    hasFloorPlans: configFloorPlans.length > 0,
    availability: dto.availability || 'NOT_AVAILABLE',
  };
}

/**
 * Helper to extract numerical BHK value for consistent ordering.
 */
function getBhkSortNumber(category: string): number | null {
  const match = category.match(/(\d+(\.\d+)?)\s*BHK/i);
  return match ? parseFloat(match[1]) : null;
}

/**
 * Sorts typology category keys numerically by BHK ascending, then alphabetically for non-BHK types.
 */
function compareCategoryKeys(a: string, b: string): number {
  const aNum = getBhkSortNumber(a);
  const bNum = getBhkSortNumber(b);

  if (aNum != null && bNum != null) {
    return aNum - bNum;
  }
  if (aNum != null) return -1;
  if (bNum != null) return 1;
  return a.localeCompare(b);
}

/**
 * Dynamically generates typology filters from the actual configuration set.
 * Zero hardcoded values: dynamically discovers all categories.
 */
export function extractDynamicTypologyFilters(
  configs: ProjectConfigurationViewModel[],
  propertyType?: PropertyType | string | null
): TypologyFilterItem[] {
  if (configs.length === 0) return [];

  const categoryCounts = new Map<string, number>();
  const categorySample = new Map<string, ProjectConfigurationViewModel>();

  for (const c of configs) {
    const cat = c.typologyCategory;
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    if (!categorySample.has(cat)) {
      categorySample.set(cat, c);
    }
  }

  const categories = Array.from(categoryCounts.keys()).sort((keyA, keyB) => {
    const repA = categorySample.get(keyA);
    const repB = categorySample.get(keyB);
    if (repA && repB) {
      const cmp = compareStructuredTypologies(
        { bedroomCount: repA.bedroomCount, typology: repA.typology },
        { bedroomCount: repB.bedroomCount, typology: repB.typology }
      );
      if (cmp !== 0) return cmp;
    }
    return compareCategoryKeys(keyA, keyB);
  });

  const filters: TypologyFilterItem[] = [
    { key: 'ALL', label: 'All', count: configs.length },
    ...categories.map((cat) => ({
      key: cat,
      label: propertyType ? formatTypologyCategoryLabel(cat, propertyType) : cat,
      count: categoryCounts.get(cat) || 0,
    })),
  ];

  return filters;
}

/**
 * Derives basis-safe area ranges for a group of configurations belonging to the same BHK category.
 *
 * Rules enforced:
 * - Never mixes Carpet Area, Built-up Area, and Super Built-up Area in the same range.
 * - Uses each configuration's resolved primary area basis (`primaryAreaBasis` + `primaryAreaValue`).
 * - If all configurations share the same basis, returns 1 unified range for that basis.
 * - If configurations use differing bases, groups strictly by basis and returns separate ranges
 *   (ordered: Super Built-up, Built-up, Carpet).
 */
export function deriveBasisSafeAreaRanges(
  configs: ProjectConfigurationViewModel[]
): { areaBasisRanges: TypologyAreaBasisRange[]; hasMixedAreaBases: boolean } {
  const grouped = new Map<PriceBasis, number[]>();

  for (const cfg of configs) {
    if (!isPositiveFinite(cfg.primaryAreaValue)) continue;
    const basis = cfg.primaryAreaBasis;
    const arr = grouped.get(basis) || [];
    arr.push(cfg.primaryAreaValue);
    grouped.set(basis, arr);
  }

  const basisOrder: PriceBasis[] = ['SUPER_BUILT_UP_AREA', 'BUILT_UP_AREA', 'CARPET_AREA'];
  const areaBasisRanges: TypologyAreaBasisRange[] = [];

  for (const basis of basisOrder) {
    const values = grouped.get(basis);
    if (!values || values.length === 0) continue;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const labels = getPriceBasisLabels(basis);
    areaBasisRanges.push({
      basis,
      label: labels.full,
      shortLabel: labels.short,
      min,
      max,
      display: formatSqftRange(min, max),
      count: values.length,
    });
  }

  return {
    areaBasisRanges,
    hasMixedAreaBases: areaBasisRanges.length > 1,
  };
}

/**
 * Derives Price-on-Request-safe min/max pricing summary for a group of configurations.
 * Excludes null, zero, invalid, and Price-on-Request values.
 */
export function deriveCategoryPriceSummary(
  configs: ProjectConfigurationViewModel[],
  projectPriceOnRequest = false
): {
  minPrice: number | null;
  maxPrice: number | null;
  pricedLayoutCount: number;
  porLayoutCount: number;
  isPriceOnRequest: boolean;
  hasMixedPriceOnRequest: boolean;
  priceRangeDisplay: string;
} {
  if (projectPriceOnRequest || configs.length === 0) {
    return {
      minPrice: null,
      maxPrice: null,
      pricedLayoutCount: 0,
      porLayoutCount: configs.length,
      isPriceOnRequest: true,
      hasMixedPriceOnRequest: false,
      priceRangeDisplay: 'Price on Request',
    };
  }

  const validPrices: number[] = [];
  let porCount = 0;

  for (const cfg of configs) {
    if (cfg.priceOnRequest || !isPositiveFinite(cfg.startingPrice)) {
      porCount++;
    } else {
      validPrices.push(cfg.startingPrice);
    }
  }

  if (validPrices.length === 0) {
    return {
      minPrice: null,
      maxPrice: null,
      pricedLayoutCount: 0,
      porLayoutCount: porCount,
      isPriceOnRequest: true,
      hasMixedPriceOnRequest: false,
      priceRangeDisplay: 'Price on Request',
    };
  }

  const minPrice = Math.min(...validPrices);
  const maxPrice = Math.max(...validPrices);
  const minStr = formatIndianPrice(minPrice);
  const maxStr = formatIndianPrice(maxPrice);
  const priceRangeDisplay = minPrice === maxPrice ? minStr : `${minStr} – ${maxStr}`;

  return {
    minPrice,
    maxPrice,
    pricedLayoutCount: validPrices.length,
    porLayoutCount: porCount,
    isPriceOnRequest: false,
    hasMixedPriceOnRequest: porCount > 0,
    priceRangeDisplay,
  };
}

/**
 * Sorts individual layouts inside a BHK category deterministically:
 * 1. Primary area ascending (natural floor-plan progression: smallest to largest)
 * 2. Valid public price ascending (Price on Request placed after priced layouts)
 * 3. Stable alphabetical name fallback
 */
export function sortLayoutsWithinCategory(
  layouts: ProjectConfigurationViewModel[]
): ProjectConfigurationViewModel[] {
  return [...layouts].sort((a, b) => {
    const aArea = a.primaryAreaValue;
    const bArea = b.primaryAreaValue;
    if (aArea != null && bArea != null && aArea !== bArea) {
      return aArea - bArea;
    }
    if (aArea != null && bArea == null) return -1;
    if (aArea == null && bArea != null) return 1;

    if (!a.priceOnRequest && !b.priceOnRequest && a.startingPrice !== b.startingPrice) {
      return a.startingPrice - b.startingPrice;
    }
    if (!a.priceOnRequest && b.priceOnRequest) return -1;
    if (a.priceOnRequest && !b.priceOnRequest) return 1;

    return a.name.localeCompare(b.name);
  });
}

/**
 * Derives grouped BHK configuration summaries from normalized view models.
 * Strictly data-driven — never hardcodes categories, areas, or prices.
 */
export function deriveTypologyCategorySummaries(
  configs: ProjectConfigurationViewModel[],
  options?: {
    propertyType?: PropertyType | string | null;
    projectPriceOnRequest?: boolean;
  }
): TypologyCategorySummary[] {
  if (!configs || configs.length === 0) return [];

  const propertyType = options?.propertyType;
  const projectPriceOnRequest = Boolean(options?.projectPriceOnRequest);

  const byCategory = new Map<string, ProjectConfigurationViewModel[]>();
  for (const cfg of configs) {
    const list = byCategory.get(cfg.typologyCategory) || [];
    list.push(cfg);
    byCategory.set(cfg.typologyCategory, list);
  }

  const distinctTypologies = new Set(configs.map((c) => c.typology));
  const hasMultipleTypologies = distinctTypologies.size > 1;

  const entries = Array.from(byCategory.entries()).sort(([keyA, listA], [keyB, listB]) => {
    const repA = listA[0];
    const repB = listB[0];
    if (repA && repB) {
      const cmp = compareStructuredTypologies(
        { bedroomCount: repA.bedroomCount, typology: repA.typology },
        { bedroomCount: repB.bedroomCount, typology: repB.typology }
      );
      if (cmp !== 0) return cmp;
    }
    return compareCategoryKeys(keyA, keyB);
  });

  return entries.map(([key, rawLayouts]) => {
    const layouts = sortLayoutsWithinCategory(rawLayouts);
    const { areaBasisRanges, hasMixedAreaBases } = deriveBasisSafeAreaRanges(layouts);
    const priceSummary = deriveCategoryPriceSummary(layouts, projectPriceOnRequest);
    const totalFloorPlansCount = layouts.reduce((acc, item) => acc + item.floorPlanCount, 0);
    const rep = layouts[0];
    const typology = rep?.typology ?? resolveConfigurationTypology(null, propertyType);
    const bedroomCount = rep?.bedroomCount ?? null;
    const label = formatTypologyCategoryLabel(key, propertyType);
    const shortLabel =
      !hasMultipleTypologies && bedroomCount != null && bedroomCount > 0
        ? `${formatBhkNumber(bedroomCount)} BHK`
        : label;

    return {
      key,
      typology,
      bedroomCount,
      label,
      shortLabel,
      layoutCount: layouts.length,
      totalFloorPlansCount,
      areaBasisRanges,
      hasMixedAreaBases,
      ...priceSummary,
      layouts,
    };
  });
}

/**
 * Transforms a list of DTOs into sorted, view models.
 */
export function prepareProjectConfigurations(
  configurations: PublicProjectConfigurationDto[],
  mediaList: PublicProjectMediaDto[] = [],
  projectId?: string,
  projectPriceOnRequest = false,
  propertyType?: PropertyType | string | null
): ProjectConfigurationViewModel[] {
  const sortedDtos = sortConfigurations(configurations || []);
  return sortedDtos.map((dto) =>
    mapDtoToConfigurationViewModel(dto, mediaList, projectId, projectPriceOnRequest, propertyType)
  );
}
