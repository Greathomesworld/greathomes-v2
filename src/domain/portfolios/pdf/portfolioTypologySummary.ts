import type {
  CuratedConfigurationOptionDto,
  FrozenProjectConfigurationDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import {
  compareStructuredTypologies,
  formatBhkLabel,
  formatPriceBasisLabel,
  formatTypologyLabel,
  normalizeBhk,
  parseConfigurationTypology,
  type ConfigurationTypology,
} from '@/src/domain/projects/typology';
import { formatIndianSqft, formatInrCompact, isPositivePrice } from '@/src/lib/priceUtils';

export type TypologyAvailabilityTone = 'available' | 'limited' | 'on_request' | 'sold_out' | 'none';

export interface ProjectTypologyGroupSummary {
  readonly groupKey: string;
  readonly label: string;
  readonly bedroomCount: number | null;
  readonly typology: ConfigurationTypology | null;
  readonly variantCount: number;
  /**
   * Carpet area min–max range computed strictly from positive `carpetArea` values.
   * NEVER substitutes Built-up Area or Super Built-up Area as Carpet Area.
   */
  readonly carpetAreaRangeLabel: string;
  readonly hasCarpetArea: boolean;
  /**
   * Configuration-specific price range computed strictly from priced configurations
   * in this group. Never borrows a project-level starting price.
   */
  readonly priceRangeLabel: string;
  readonly priceSubnote: string | null;
  readonly isAllPriceOnRequest: boolean;
  readonly hasMixedPriceAndPor: boolean;
  readonly hasMixedPriceBasis: boolean;
  readonly availabilityLabel: string | null;
  readonly availabilityTone: TypologyAvailabilityTone;
  readonly isSelectedHighlight: boolean;
}


function normalizeAvailabilityCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return cleaned.length > 0 ? cleaned : null;
}

function deriveGroupAvailability(
  codes: readonly (string | null)[]
): { label: string | null; tone: TypologyAvailabilityTone } {
  const valid = codes.filter((c): c is string => Boolean(c));
  if (valid.length === 0) {
    return { label: null, tone: 'none' };
  }
  if (valid.includes('AVAILABLE')) {
    return { label: 'Available', tone: 'available' };
  }
  if (valid.includes('LIMITED') || valid.includes('LIMITED_AVAILABILITY')) {
    return { label: 'Limited', tone: 'limited' };
  }
  if (valid.includes('ON_REQUEST')) {
    return { label: 'On Request', tone: 'on_request' };
  }
  if (valid.includes('SOLD_OUT')) {
    return { label: 'Sold Out', tone: 'sold_out' };
  }
  // NOT_AVAILABLE is the system fail-closed default when unit inventory is not tracked;
  // omit the badge rather than displaying a misleading "Unavailable" label on active projects.
  return { label: null, tone: 'none' };
}

function deriveSingleAvailability(
  raw: string | null | undefined
): { label: string | null; tone: TypologyAvailabilityTone } {
  return deriveGroupAvailability([normalizeAvailabilityCode(raw)]);
}

function parseBedroomCountFallback(config: {
  bedroomCount?: number | null;
  name?: string | null;
  typology?: string | null;
}): number | null {
  const direct = normalizeBhk(config.bedroomCount);
  if (direct !== null && !Number.isNaN(direct) && direct > 0) {
    return direct;
  }
  // Safe fallback ONLY for legacy snapshots where bedroomCount was null but name/typology explicitly states e.g. "2.5 BHK"
  const probe = `${config.name ?? ''} ${config.typology ?? ''}`;
  const match = probe.match(/\b(\d+(?:\.5)?)\s*bhk\b/i);
  if (match) {
    const parsed = normalizeBhk(match[1]);
    if (parsed !== null && !Number.isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function formatAreaRange(values: readonly number[]): string | null {
  if (values.length === 0) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (Math.abs(max - min) < 0.5) {
    return `${formatIndianSqft(min)} sq.ft.`;
  }
  return `${formatIndianSqft(min)} – ${formatIndianSqft(max)} sq.ft.`;
}

function formatVariantDisplayName(
  config: CuratedConfigurationOptionDto,
  groupLabel: string
): string {
  const rawName = typeof config.name === 'string' ? config.name.trim() : '';
  if (rawName) return rawName;
  if (typeof config.carpetArea === 'number' && Number.isFinite(config.carpetArea) && config.carpetArea > 0) {
    return `${groupLabel} · ${formatIndianSqft(config.carpetArea)} sq.ft.`;
  }
  return groupLabel;
}

/**
 * Computes truthful BHK-wise typology range summaries strictly from frozen
 * project configuration records.
 *
 * Guarantees:
 * - Preserves fractional BHKs (`1.5 BHK`, `2.5 BHK`, `3.5 BHK`, etc.) without rounding.
 * - Uses Carpet Area strictly as primary area; NEVER substitutes Built-Up or SBUA as Carpet Area.
 * - Uses configuration-level prices strictly; NEVER applies a project starting price across configs.
 * - Guards against silently merging incompatible price bases within the same BHK group.
 * - Handles all-POR and mixed priced+POR groups clearly and accurately.
 * - Preserves frozen availability status without fabricating availability when missing.
 */
export function buildProjectTypologyGroupSummaries(params: {
  configurations?: readonly FrozenProjectConfigurationDto[] | null;
  selectedConfiguration?: CuratedConfigurationOptionDto | null;
  projectPropertyType?: string | null;
}): ProjectTypologyGroupSummary[] {
  const rawList: FrozenProjectConfigurationDto[] =
    Array.isArray(params.configurations) && params.configurations.length > 0
      ? [...params.configurations]
      : params.selectedConfiguration
        ? [params.selectedConfiguration]
        : [];

  if (rawList.length === 0) {
    return [];
  }

  const selectedId = params.selectedConfiguration?.id ?? null;

  // Detect whether multiple distinct non-Apartment typologies exist so "3 BHK Villa" never merges with "3 BHK Apartment"
  const distinctTypologies = new Set<ConfigurationTypology>();
  for (const cfg of rawList) {
    const parsedTyp = parseConfigurationTypology(cfg.typology);
    if (parsedTyp) distinctTypologies.add(parsedTyp);
  }
  const hasMultipleTypologies = distinctTypologies.size > 1;

  interface Bucket {
    groupKey: string;
    label: string;
    bedroomCount: number | null;
    typology: ConfigurationTypology | null;
    configs: FrozenProjectConfigurationDto[];
  }

  const buckets = new Map<string, Bucket>();

  for (const cfg of rawList) {
    const bhk = parseBedroomCountFallback(cfg);
    const parsedTyp = parseConfigurationTypology(cfg.typology);
    const bhkLabel = formatBhkLabel(bhk);

    let groupKey: string;
    let label: string;

    if (parsedTyp === 'STUDIO' && bhk === null) {
      groupKey = 'STUDIO';
      label = 'Studio';
    } else if (bhk !== null && bhkLabel) {
      const shouldQualifyTypology =
        parsedTyp !== null &&
        parsedTyp !== 'APARTMENT' &&
        parsedTyp !== 'OTHER' &&
        (hasMultipleTypologies || parsedTyp === 'VILLA' || parsedTyp === 'PENTHOUSE' || parsedTyp === 'DUPLEX' || parsedTyp === 'BUNGALOW');
      groupKey = shouldQualifyTypology ? `${bhk}::${parsedTyp}` : `${bhk}::BHK`;
      label = shouldQualifyTypology ? `${bhkLabel} ${formatTypologyLabel(parsedTyp)}` : bhkLabel;
    } else if (parsedTyp && parsedTyp !== 'OTHER') {
      groupKey = `TYP::${parsedTyp}`;
      label = formatTypologyLabel(parsedTyp);
    } else {
      const cleanName = typeof cfg.name === 'string' && cfg.name.trim() ? cfg.name.trim() : 'Configuration';
      groupKey = `NAME::${cleanName.toLowerCase()}`;
      label = cleanName;
    }

    const existing = buckets.get(groupKey);
    if (existing) {
      existing.configs.push(cfg);
    } else {
      buckets.set(groupKey, {
        groupKey,
        label,
        bedroomCount: bhk,
        typology: parsedTyp ?? parseConfigurationTypology(params.projectPropertyType) ?? null,
        configs: [cfg],
      });
    }
  }

  const sortedBuckets = Array.from(buckets.values()).sort((a, b) =>
    compareStructuredTypologies(
      { bedroomCount: a.bedroomCount, typology: a.typology },
      { bedroomCount: b.bedroomCount, typology: b.typology }
    )
  );

  return sortedBuckets.map((bucket) => {
    // 1. Carpet Area strictly from positive carpetArea values (NEVER substitute Built-Up / SBUA)
    const carpetValues = bucket.configs
      .map((c) => c.carpetArea)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const carpetRange = formatAreaRange(carpetValues);

    // 2. Pricing strictly from configuration-specific positive non-POR prices
    const pricedConfigs = bucket.configs.filter(
      (c) => !c.priceOnRequest && isPositivePrice(c.price)
    );
    const porConfigs = bucket.configs.filter(
      (c) => c.priceOnRequest || !isPositivePrice(c.price)
    );

    const distinctPriceBases = new Set(
      pricedConfigs
        .map((c) => (typeof c.priceBasis === 'string' && c.priceBasis.trim() ? c.priceBasis.trim().toUpperCase() : null))
        .filter((b): b is string => Boolean(b))
    );
    const hasMixedPriceBasis = distinctPriceBases.size > 1;
    const isAllPriceOnRequest = pricedConfigs.length === 0;
    const hasMixedPriceAndPor = pricedConfigs.length > 0 && porConfigs.length > 0;

    let priceRangeLabel: string;
    let priceSubnote: string | null = null;

    if (isAllPriceOnRequest) {
      priceRangeLabel = 'Price on Request';
    } else if (hasMixedPriceBasis) {
      // Do not falsely merge incompatible pricing bases into a single misleading range
      const prices = pricedConfigs.map((c) => c.price as number);
      const minPrice = Math.min(...prices);
      priceRangeLabel = `From ${formatInrCompact(minPrice)}`;
      priceSubnote = hasMixedPriceAndPor
        ? 'Varies by pricing basis · Some variants on request'
        : 'Varies by pricing basis';
    } else {
      const prices = pricedConfigs.map((c) => c.price as number);
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      priceRangeLabel =
        Math.abs(maxPrice - minPrice) < 1
          ? formatInrCompact(minPrice)
          : `${formatInrCompact(minPrice)} – ${formatInrCompact(maxPrice)}`;

      if (hasMixedPriceAndPor) {
        priceSubnote = 'Select variants on request';
      } else if (distinctPriceBases.size === 1) {
        const onlyBasis = Array.from(distinctPriceBases)[0];
        if (onlyBasis === 'CARPET_AREA' || onlyBasis === 'BUILT_UP_AREA' || onlyBasis === 'SUPER_BUILT_UP_AREA') {
          priceSubnote = `Basis: ${formatPriceBasisLabel(onlyBasis)}`;
        }
      }
    }

    // 3. Frozen availability status
    const availability = deriveGroupAvailability(
      bucket.configs.map((c) => normalizeAvailabilityCode(c.availability))
    );

    const isSelectedHighlight = Boolean(
      selectedId && bucket.configs.some((c) => c.id === selectedId)
    );

    return {
      groupKey: bucket.groupKey,
      label: bucket.label,
      bedroomCount: bucket.bedroomCount,
      typology: bucket.typology,
      variantCount: bucket.configs.length,
      carpetAreaRangeLabel: carpetRange ?? 'Carpet area on request',
      hasCarpetArea: carpetRange !== null,
      priceRangeLabel,
      priceSubnote,
      isAllPriceOnRequest,
      hasMixedPriceAndPor,
      hasMixedPriceBasis,
      availabilityLabel: availability.label,
      availabilityTone: availability.tone,
      isSelectedHighlight,
    };
  });
}

export interface ProjectFloorPlanVariantView {
  readonly configId: string;
  readonly variantLabel: string;
  readonly bedroomCount: number | null;
  readonly typology: ConfigurationTypology | null;
  /** Strictly from positive `carpetArea` — NEVER substitutes Built-Up or SBUA. */
  readonly carpetAreaLabel: string | null;
  readonly builtUpAreaLabel: string | null;
  readonly superBuiltUpAreaLabel: string | null;
  readonly priceLabel: string;
  readonly priceBasisLabel: string | null;
  readonly isPriceOnRequest: boolean;
  readonly availabilityLabel: string | null;
  readonly availabilityTone: TypologyAvailabilityTone;
  readonly floorPlanImage: ResolvedPdfImage | null;
  readonly floorPlanCaption: string | null;
}

export interface ProjectFloorPlanDestinationView {
  readonly sequenceNumber: number;
  readonly anchorId: string;
  readonly returnAnchorId: string;
  readonly projectTitle: string;
  readonly locationLine: string | null;
  readonly typologyGroups: readonly ProjectTypologyGroupSummary[];
  readonly variants: readonly ProjectFloorPlanVariantView[];
  readonly hasAnyFloorPlanImages: boolean;
}

function isValidResolvedPdfImage(img: ResolvedPdfImage | null | undefined): img is ResolvedPdfImage {
  return Boolean(
    img &&
      Buffer.isBuffer(img.buffer) &&
      img.buffer.byteLength > 0 &&
      (img.format === 'jpg' || img.format === 'png') &&
      typeof img.width === 'number' &&
      Number.isFinite(img.width) &&
      img.width > 0 &&
      typeof img.height === 'number' &&
      Number.isFinite(img.height) &&
      img.height > 0
  );
}

function sanitizeCaption(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 110 ? `${cleaned.slice(0, 109).trimEnd()}…` : cleaned;
}

/**
 * Builds the optional Floor Plans & Configuration Breakdown destination view for a
 * project strictly from frozen configuration records and pre-resolved floor-plan images.
 *
 * Returns `null` when the project has no frozen configurations to display.
 */
export function buildProjectFloorPlanDestination(params: {
  sequenceNumber: number;
  projectTitle: string;
  locationLine: string | null;
  configurations?: readonly FrozenProjectConfigurationDto[] | null;
  selectedConfiguration?: CuratedConfigurationOptionDto | null;
  projectPropertyType?: string | null;
  typologyGroups: readonly ProjectTypologyGroupSummary[];
  floorPlanImagesByConfigId?: Readonly<Record<string, readonly ResolvedPdfImage[]>>;
}): ProjectFloorPlanDestinationView | null {
  const rawList: FrozenProjectConfigurationDto[] =
    Array.isArray(params.configurations) && params.configurations.length > 0
      ? [...params.configurations]
      : params.selectedConfiguration
        ? [params.selectedConfiguration]
        : [];

  if (rawList.length === 0) {
    return null;
  }

  const variants: ProjectFloorPlanVariantView[] = rawList.map((cfg, idx) => {
    const bhk = parseBedroomCountFallback(cfg);
    const parsedTyp = parseConfigurationTypology(cfg.typology) ?? parseConfigurationTypology(params.projectPropertyType) ?? null;
    const bhkLabel = formatBhkLabel(bhk);
    const cleanName = typeof cfg.name === 'string' ? cfg.name.trim() : '';

    let variantLabel: string;
    if (cleanName) {
      variantLabel = cleanName.length > 72 ? `${cleanName.slice(0, 71).trimEnd()}…` : cleanName;
    } else if (bhkLabel && parsedTyp && parsedTyp !== 'APARTMENT' && parsedTyp !== 'OTHER') {
      variantLabel = `${bhkLabel} ${formatTypologyLabel(parsedTyp)}`;
    } else if (bhkLabel) {
      variantLabel = bhkLabel;
    } else if (parsedTyp && parsedTyp !== 'OTHER') {
      variantLabel = formatTypologyLabel(parsedTyp);
    } else {
      variantLabel = `Configuration ${idx + 1}`;
    }

    const carpetAreaLabel =
      typeof cfg.carpetArea === 'number' && Number.isFinite(cfg.carpetArea) && cfg.carpetArea > 0
        ? `${formatIndianSqft(cfg.carpetArea)} sq.ft.`
        : null;
    const builtUpAreaLabel =
      typeof cfg.builtUpArea === 'number' && Number.isFinite(cfg.builtUpArea) && cfg.builtUpArea > 0
        ? `${formatIndianSqft(cfg.builtUpArea)} sq.ft.`
        : null;
    const superBuiltUpAreaLabel =
      typeof cfg.superBuiltUpArea === 'number' &&
      Number.isFinite(cfg.superBuiltUpArea) &&
      cfg.superBuiltUpArea > 0
        ? `${formatIndianSqft(cfg.superBuiltUpArea)} sq.ft.`
        : null;

    const isPriceOnRequest = Boolean(cfg.priceOnRequest) || !isPositivePrice(cfg.price);
    const priceLabel = isPriceOnRequest ? 'Price on Request' : formatInrCompact(cfg.price);

    let priceBasisLabel: string | null = null;
    if (!isPriceOnRequest && typeof cfg.priceBasis === 'string' && cfg.priceBasis.trim()) {
      const upperBasis = cfg.priceBasis.trim().toUpperCase();
      if (
        upperBasis === 'CARPET_AREA' ||
        upperBasis === 'BUILT_UP_AREA' ||
        upperBasis === 'SUPER_BUILT_UP_AREA'
      ) {
        priceBasisLabel = `Basis: ${formatPriceBasisLabel(upperBasis)}`;
      }
    }

    const availability = deriveGroupAvailability([normalizeAvailabilityCode(cfg.availability)]);

    const candidateImages = params.floorPlanImagesByConfigId?.[cfg.id] ?? [];
    const validImage = candidateImages.find(isValidResolvedPdfImage) ?? null;
    const floorPlanCaption = validImage
      ? sanitizeCaption(validImage.caption ?? cfg.floorPlans?.[0]?.caption ?? null)
      : null;

    return {
      configId: cfg.id || `cfg-${idx}`,
      variantLabel,
      bedroomCount: bhk,
      typology: parsedTyp,
      carpetAreaLabel,
      builtUpAreaLabel,
      superBuiltUpAreaLabel,
      priceLabel,
      priceBasisLabel,
      isPriceOnRequest,
      availabilityLabel: availability.label,
      availabilityTone: availability.tone,
      floorPlanImage: validImage,
      floorPlanCaption,
    };
  });

  // Sort variants deterministically by BHK/typology ascending, then carpet area ascending
  variants.sort((a, b) => {
    const cmp = compareStructuredTypologies(
      { bedroomCount: a.bedroomCount, typology: a.typology },
      { bedroomCount: b.bedroomCount, typology: b.typology }
    );
    if (cmp !== 0) return cmp;
    return a.variantLabel.localeCompare(b.variantLabel);
  });

  return {
    sequenceNumber: params.sequenceNumber,
    anchorId: `floor-plans-p${params.sequenceNumber}`,
    returnAnchorId: `project-profile-p${params.sequenceNumber}`,
    projectTitle: params.projectTitle,
    locationLine: params.locationLine,
    typologyGroups: params.typologyGroups,
    variants,
    hasAnyFloorPlanImages: variants.some((v) => v.floorPlanImage !== null),
  };
}
