import type { AdminResaleListingDto, AdminLinkedProjectConfigurationDto } from '@/src/domain/projects/dto/resaleDto';
import type { AdminRentalListingDto } from '@/src/domain/projects/dto/rentalDto';
import type { AdminListingFurnishingDto } from '@/src/domain/furnishings/dto';
import { formatIndianPrice } from '@/src/components/discovery/formatters';
import { parseVideoUrl, getVideoThumbnail } from '@/src/lib/videoUtils';
import {
  formatEnumDisplayLabel,
  formatFurnishingConditionLabel as sharedFormatFurnishingConditionLabel,
  formatFurnishingUnitLabel as sharedFormatFurnishingUnitLabel,
  formatIndianDateDisplay,
  formatPossessionOrAvailability,
  formatPublicFacingLabel,
  formatPublicFloorBandLabel,
  formatPublicFurnishingStatusLabel,
  formatPublicPropertyTypeLabel,
  formatPublicTypologyLabel,
  formatTriStateBoolean,
  formatZeroAwareIntegerSpec,
  groupPublicFurnishingsByCategory,
} from '@/src/domain/projects/formatters/publicPropertyFormatters';

export type AdminDetailListingKind = 'RESALE' | 'RENTAL';

export type AdminDetailListingData = AdminResaleListingDto | AdminRentalListingDto;

export interface PropertySpecItem {
  key: string;
  label: string;
  value: string;
  isMissing: boolean;
  isZeroOrFalse: boolean;
  helperText?: string;
}

export interface GroupedAmenityCategory {
  categoryKey: string;
  categoryLabel: string;
  items: Array<{
    id: string;
    name: string;
    category: string;
    icon?: string | null;
  }>;
}

export interface SafeFurnishingDisplayItem {
  id: string;
  furnishingItemId: string;
  name: string;
  category: string;
  categoryLabel: string;
  quantity: number;
  unit: string;
  unitLabel: string;
  quantityDisplay: string;
  brand: string | null;
  condition: string | null;
  conditionLabel: string | null;
  specification: string | null;
  sortOrder: number;
}

export interface GroupedFurnishingCategory {
  categoryKey: string;
  categoryLabel: string;
  items: SafeFurnishingDisplayItem[];
}

export interface NormalizedDetailMediaItem {
  id: string;
  url: string;
  mediaType: 'IMAGE' | 'VIDEO';
  category: string;
  categoryLabel: string;
  altText: string | null;
  caption: string | null;
  sortOrder: number;
  isFeatured: boolean;
  isVideo: boolean;
  videoThumbnail: string | null;
  videoProviderLabel: string | null;
}

export const MISSING_VALUE_LABEL = 'Not specified';

export function formatEnumLabel(value?: string | null): string {
  return formatEnumDisplayLabel(value) ?? MISSING_VALUE_LABEL;
}

export function formatPropertyTypeLabel(propertyType?: string | null): string {
  return formatPublicPropertyTypeLabel(propertyType) ?? MISSING_VALUE_LABEL;
}

export function formatTypologyLabel(typology?: string | null): string {
  return formatPublicTypologyLabel(typology) ?? MISSING_VALUE_LABEL;
}

export function formatFacingLabel(facing?: string | null): string {
  return formatPublicFacingLabel(facing) ?? MISSING_VALUE_LABEL;
}

export function formatFloorBandLabel(floorCategory?: string | null): string {
  return formatPublicFloorBandLabel(floorCategory) ?? MISSING_VALUE_LABEL;
}

export function formatFurnishingStatusLabel(furnishing?: string | null): string {
  return formatPublicFurnishingStatusLabel(furnishing) ?? MISSING_VALUE_LABEL;
}

export function formatPossessionLabel(possession?: string | null): string {
  return formatPossessionOrAvailability(possession) ?? MISSING_VALUE_LABEL;
}

export function formatExactDate(dateStr?: string | null): string {
  return formatIndianDateDisplay(dateStr) ?? MISSING_VALUE_LABEL;
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return MISSING_VALUE_LABEL;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return MISSING_VALUE_LABEL;
  return parsed.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

export function formatSqftValue(val?: number | null): { text: string; isMissing: boolean } {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { text: MISSING_VALUE_LABEL, isMissing: true };
  }
  return {
    text: `${val.toLocaleString('en-IN')} sq.ft.`,
    isMissing: false,
  };
}

export function formatIntegerSpec(
  val: number | null | undefined,
  options?: {
    zeroLabel?: string;
    singular?: string;
    plural?: string;
  }
): { text: string; isMissing: boolean; isZeroOrFalse: boolean } {
  const result = formatZeroAwareIntegerSpec(val, options);
  return {
    text: result.text ?? MISSING_VALUE_LABEL,
    isMissing: result.isMissing,
    isZeroOrFalse: result.isZero,
  };
}

export function formatBooleanTriState(val?: boolean | null): {
  text: string;
  isMissing: boolean;
  isZeroOrFalse: boolean;
} {
  const result = formatTriStateBoolean(val);
  return {
    text: result.text ?? MISSING_VALUE_LABEL,
    isMissing: result.isMissing,
    isZeroOrFalse: result.isFalse,
  };
}

export function formatZeroAwareCurrency(
  amount: number | null | undefined,
  options?: { suffix?: string; compact?: boolean }
): { text: string; exactText: string | null; isMissing: boolean; isZero: boolean } {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return {
      text: MISSING_VALUE_LABEL,
      exactText: null,
      isMissing: true,
      isZero: false,
    };
  }
  const suffix = options?.suffix ? ` ${options.suffix}` : '';
  if (amount === 0) {
    return {
      text: `₹0${suffix}`,
      exactText: null,
      isMissing: false,
      isZero: true,
    };
  }
  const primary = options?.compact
    ? `${formatIndianPrice(amount)}${suffix}`
    : `₹${amount.toLocaleString('en-IN')}${suffix}`;
  const exact = options?.compact && amount >= 100000
    ? `₹${amount.toLocaleString('en-IN')}`
    : null;
  return {
    text: primary,
    exactText: exact,
    isMissing: false,
    isZero: false,
  };
}

export function formatBhkAndConfig(listing: {
  propertyType?: string | null;
  typology?: string | null;
  bedroomCount?: number | null;
  configuration?: string | null;
}): {
  applicable: boolean;
  bhkLabel: string | null;
  configLabel: string | null;
  combined: string;
} {
  const isPlot = (listing.propertyType || '').toUpperCase() === 'PLOT';
  const isStudio = (listing.typology || '').toUpperCase() === 'STUDIO';
  const hasBeds =
    typeof listing.bedroomCount === 'number' &&
    Number.isFinite(listing.bedroomCount) &&
    listing.bedroomCount > 0;
  const configTrimmed = listing.configuration?.trim() || null;

  if (isPlot) {
    return {
      applicable: Boolean(configTrimmed),
      bhkLabel: null,
      configLabel: configTrimmed,
      combined: configTrimmed || 'Not applicable (Plot)',
    };
  }

  if (isStudio) {
    return {
      applicable: true,
      bhkLabel: 'Studio',
      configLabel: configTrimmed,
      combined: configTrimmed && configTrimmed.toLowerCase() !== 'studio'
        ? `Studio · ${configTrimmed}`
        : 'Studio',
    };
  }

  const bhkLabel = hasBeds ? `${listing.bedroomCount} BHK` : null;
  const parts = [bhkLabel, configTrimmed].filter(Boolean) as string[];
  return {
    applicable: true,
    bhkLabel,
    configLabel: configTrimmed,
    combined: parts.length > 0 ? parts.join(' · ') : MISSING_VALUE_LABEL,
  };
}

export function formatLinkedProjectConfig(
  cfg?: AdminLinkedProjectConfigurationDto | null,
  fallbackId?: string | null
): string | null {
  if (cfg) {
    const parts: string[] = [];
    if (cfg.typology === 'STUDIO') {
      parts.push('Studio');
    } else if (typeof cfg.bhk === 'number' && Number.isFinite(cfg.bhk) && cfg.bhk > 0) {
      parts.push(`${cfg.bhk} BHK`);
    }
    if (cfg.name && cfg.name.trim()) {
      parts.push(cfg.name.trim());
    }
    if (cfg.typology && cfg.typology !== 'STUDIO' && cfg.typology !== 'APARTMENT') {
      parts.push(formatTypologyLabel(cfg.typology));
    }
    return parts.length > 0 ? parts.join(' · ') : `Configuration (${cfg.id.slice(0, 8)})`;
  }
  if (fallbackId) {
    return `Linked Config ID: ${fallbackId}`;
  }
  return null;
}

export function resolveListingDetailHeadline(
  listing: {
    headline?: string | null;
    propertyType?: string | null;
    typology?: string | null;
    bedroomCount?: number | null;
    configuration?: string | null;
    plotArea?: number | null;
  },
  mode: AdminDetailListingKind
): { primaryHeadline: string; hasCustomHeadline: boolean; structuredTitle: string } {
  const propLabel = formatPropertyTypeLabel(listing.propertyType);
  const isPlot = (listing.propertyType || '').toUpperCase() === 'PLOT';
  const isStudio = (listing.typology || '').toUpperCase() === 'STUDIO';
  const hasBeds =
    typeof listing.bedroomCount === 'number' &&
    Number.isFinite(listing.bedroomCount) &&
    listing.bedroomCount > 0;

  let structuredTitle: string;
  if (isPlot) {
    structuredTitle =
      typeof listing.plotArea === 'number' && listing.plotArea > 0
        ? `Residential Plot (${listing.plotArea.toLocaleString('en-IN')} sq.ft.)`
        : 'Residential Plot';
  } else if (isStudio) {
    structuredTitle =
      propLabel.toLowerCase() === 'apartment'
        ? 'Studio Apartment'
        : `Studio ${propLabel}`;
  } else if (hasBeds) {
    structuredTitle = `${listing.bedroomCount} BHK ${propLabel}`;
  } else if (listing.configuration?.trim()) {
    structuredTitle = `${listing.configuration.trim()} ${propLabel}`;
  } else {
    structuredTitle = propLabel;
  }

  if (mode === 'RENTAL') {
    structuredTitle = `${structuredTitle} for Rent`;
  }

  const trimmedHeadline = typeof listing.headline === 'string' ? listing.headline.trim() : '';
  if (trimmedHeadline.length > 0) {
    return {
      primaryHeadline: trimmedHeadline,
      hasCustomHeadline: true,
      structuredTitle,
    };
  }

  return {
    primaryHeadline: structuredTitle,
    hasCustomHeadline: false,
    structuredTitle,
  };
}

/**
 * Builds the ordered list of applicable property specifications for the Admin
 * Detail page. Faithfully displays stored values (including 0, false, and any
 * legacy stored fields) without running mutation validation or fabricating defaults.
 */
export function buildPropertySpecificationsList(
  listing: AdminDetailListingData
): PropertySpecItem[] {
  const propType = (listing.propertyType || '').toUpperCase();
  const isPlot = propType === 'PLOT';
  const supportsPlotArea =
    isPlot || propType === 'VILLA' || propType === 'INDEPENDENT_HOUSE' || listing.plotArea != null;
  const supportsCornerPlot =
    isPlot || propType === 'VILLA' || propType === 'INDEPENDENT_HOUSE' || listing.isCornerPlot != null;

  const specs: PropertySpecItem[] = [];

  if (!isPlot) {
    const carpet = formatSqftValue(listing.carpetArea);
    specs.push({
      key: 'carpetArea',
      label: 'Carpet Area',
      value: carpet.text,
      isMissing: carpet.isMissing,
      isZeroOrFalse: false,
    });

    const builtUp = formatSqftValue(listing.builtUpArea);
    specs.push({
      key: 'builtUpArea',
      label: 'Built-up Area',
      value: builtUp.text,
      isMissing: builtUp.isMissing,
      isZeroOrFalse: false,
    });

    const superBuiltUp = formatSqftValue(listing.superBuiltUpArea);
    specs.push({
      key: 'superBuiltUpArea',
      label: 'Super Built-up Area',
      value: superBuiltUp.text,
      isMissing: superBuiltUp.isMissing,
      isZeroOrFalse: false,
    });
  }

  if (supportsPlotArea) {
    const plot = formatSqftValue(listing.plotArea);
    specs.push({
      key: 'plotArea',
      label: 'Plot Area',
      value: plot.text,
      isMissing: plot.isMissing,
      isZeroOrFalse: false,
    });
  }

  // Structural counts: show on all built structures, or on PLOT only if a legacy value is stored.
  if (!isPlot || listing.bathroomCount != null) {
    const bath = formatIntegerSpec(listing.bathroomCount, {
      singular: 'Bathroom',
      plural: 'Bathrooms',
    });
    specs.push({
      key: 'bathroomCount',
      label: 'Bathroom Count',
      value: bath.text,
      isMissing: bath.isMissing,
      isZeroOrFalse: bath.isZeroOrFalse,
    });
  }

  if (!isPlot || listing.balconyCount != null) {
    const balc = formatIntegerSpec(listing.balconyCount, {
      zeroLabel: '0 Balconies',
      singular: 'Balcony',
      plural: 'Balconies',
    });
    specs.push({
      key: 'balconyCount',
      label: 'Balcony Count',
      value: balc.text,
      isMissing: balc.isMissing,
      isZeroOrFalse: balc.isZeroOrFalse,
    });
  }

  if (!isPlot || listing.coveredParking != null) {
    const cov = formatIntegerSpec(listing.coveredParking, {
      zeroLabel: '0 Covered',
      singular: 'Covered Slot',
      plural: 'Covered Slots',
    });
    specs.push({
      key: 'coveredParking',
      label: 'Covered Parking',
      value: cov.text,
      isMissing: cov.isMissing,
      isZeroOrFalse: cov.isZeroOrFalse,
    });
  }

  if (!isPlot || listing.openParking != null) {
    const open = formatIntegerSpec(listing.openParking, {
      zeroLabel: '0 Open',
      singular: 'Open Slot',
      plural: 'Open Slots',
    });
    specs.push({
      key: 'openParking',
      label: 'Open Parking',
      value: open.text,
      isMissing: open.isMissing,
      isZeroOrFalse: open.isZeroOrFalse,
    });
  }

  if (!isPlot || listing.propertyAgeYears != null) {
    const age = formatIntegerSpec(listing.propertyAgeYears, {
      zeroLabel: '0 Years (New)',
      singular: 'Year',
      plural: 'Years',
    });
    specs.push({
      key: 'propertyAgeYears',
      label: 'Property Age',
      value: age.text,
      isMissing: age.isMissing,
      isZeroOrFalse: age.isZeroOrFalse,
    });
  }

  if (!isPlot || listing.totalFloors != null) {
    const floors = formatIntegerSpec(listing.totalFloors, {
      singular: 'Floor',
      plural: 'Floors',
    });
    specs.push({
      key: 'totalFloors',
      label: 'Total Floors',
      value: floors.text,
      isMissing: floors.isMissing,
      isZeroOrFalse: floors.isZeroOrFalse,
    });
  }

  if (supportsCornerPlot) {
    const corner = formatBooleanTriState(listing.isCornerPlot);
    specs.push({
      key: 'isCornerPlot',
      label: 'Corner Plot',
      value: corner.text,
      isMissing: corner.isMissing,
      isZeroOrFalse: corner.isZeroOrFalse,
    });
  }

  const facingText = formatFacingLabel(listing.facing);
  specs.push({
    key: 'facing',
    label: 'Facing',
    value: facingText,
    isMissing: facingText === MISSING_VALUE_LABEL,
    isZeroOrFalse: false,
  });

  if (!isPlot || listing.floorCategory != null) {
    const floorBandText = formatFloorBandLabel(listing.floorCategory);
    specs.push({
      key: 'floorCategory',
      label: 'Floor Category',
      value: floorBandText,
      isMissing: floorBandText === MISSING_VALUE_LABEL,
      isZeroOrFalse: false,
      helperText: !isPlot && floorBandText !== MISSING_VALUE_LABEL ? 'Coarse floor band' : undefined,
    });
  }

  if (!isPlot || listing.furnishing != null) {
    const furnishingText = formatFurnishingStatusLabel(listing.furnishing);
    specs.push({
      key: 'furnishing',
      label: 'Furnishing Status',
      value: furnishingText,
      isMissing: furnishingText === MISSING_VALUE_LABEL,
      isZeroOrFalse: false,
    });
  }

  const possessionText = formatPossessionLabel(listing.possession);
  const resalePossessionDate =
    'possessionDate' in listing && listing.possessionDate
      ? formatExactDate(listing.possessionDate)
      : null;
  specs.push({
    key: 'possession',
    label: 'Possession',
    value: possessionText,
    isMissing: possessionText === MISSING_VALUE_LABEL,
    isZeroOrFalse: false,
    helperText:
      resalePossessionDate && resalePossessionDate !== MISSING_VALUE_LABEL
        ? `Target date: ${resalePossessionDate}`
        : undefined,
  });

  return specs;
}

export function groupAmenitiesByCategory(
  amenities?: Array<{
    id: string;
    name: string;
    category?: string | null;
    icon?: string | null;
  }> | null
): GroupedAmenityCategory[] {
  if (!Array.isArray(amenities) || amenities.length === 0) return [];
  const groups = new Map<string, GroupedAmenityCategory>();

  for (const item of amenities) {
    if (!item || !item.id || !item.name) continue;
    const rawCat = (item.category || 'GENERAL').toUpperCase();
    let bucket = groups.get(rawCat);
    if (!bucket) {
      bucket = {
        categoryKey: rawCat,
        categoryLabel: formatEnumLabel(rawCat),
        items: [],
      };
      groups.set(rawCat, bucket);
    }
    bucket.items.push({
      id: item.id,
      name: item.name,
      category: rawCat,
      icon: item.icon ?? null,
    });
  }

  return Array.from(groups.values());
}

export function formatFurnishingUnitLabel(unit?: string | null, quantity = 1): string {
  return sharedFormatFurnishingUnitLabel(unit, quantity);
}

export function formatFurnishingConditionLabel(condition?: string | null): string | null {
  return sharedFormatFurnishingConditionLabel(condition);
}

/**
 * Projects AdminListingFurnishingDto items into safe read-only display items
 * grouped by category. Explicitly excludes `internalNotes` and staff metadata.
 */
export function groupFurnishingsByCategory(
  furnishings?: AdminListingFurnishingDto[] | null
): GroupedFurnishingCategory[] {
  const grouped = groupPublicFurnishingsByCategory(furnishings);
  return grouped.map((group) => ({
    categoryKey: group.categoryKey,
    categoryLabel: group.categoryLabel,
    items: group.items.map((item) => ({
      id: item.id,
      furnishingItemId: item.furnishingItemId,
      name: item.name,
      category: item.category,
      categoryLabel: item.categoryLabel,
      quantity: item.quantity,
      unit: item.unit,
      unitLabel: item.unitLabel,
      quantityDisplay: item.quantityDisplay ?? MISSING_VALUE_LABEL,
      brand: item.brand,
      condition: item.condition,
      conditionLabel: item.conditionLabel,
      specification: item.specification,
      sortOrder: item.sortOrder,
    })),
  }));
}

export interface AdminDetailMediaInput {
  id: string;
  url: string;
  mediaType?: string | null;
  category?: string | null;
  altText?: string | null;
  caption?: string | null;
  sortOrder?: number;
  isFeatured?: boolean;
}

/**
 * Normalizes listing media (images and videos) while preserving exact sortOrder
 * and featured distinction without creating duplicate records.
 */
export function normalizeMediaGalleryItems(
  media?: AdminDetailMediaInput[] | null
): NormalizedDetailMediaItem[] {
  if (!Array.isArray(media) || media.length === 0) return [];

  const seenIds = new Set<string>();
  const indexed = media
    .map((item, originalIndex) => ({ item, originalIndex }))
    .filter(({ item }) => {
      if (!item || !item.id || typeof item.url !== 'string' || !item.url.trim()) return false;
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    })
    .sort((a, b) => {
      const orderDiff = (a.item.sortOrder ?? 0) - (b.item.sortOrder ?? 0);
      return orderDiff !== 0 ? orderDiff : a.originalIndex - b.originalIndex;
    });

  return indexed.map(({ item }) => {
    const parsedVideo = parseVideoUrl(item.url);
    const isVideo =
      (item.mediaType || '').toUpperCase() === 'VIDEO' ||
      (item.category || '').toUpperCase() === 'WALKTHROUGH' ||
      parsedVideo.isValid;

    return {
      id: item.id,
      url: item.url.trim(),
      mediaType: isVideo ? 'VIDEO' : 'IMAGE',
      category: item.category || (isVideo ? 'WALKTHROUGH' : 'INTERIOR'),
      categoryLabel: formatEnumLabel(item.category || (isVideo ? 'WALKTHROUGH' : 'INTERIOR')),
      altText: item.altText ?? null,
      caption: item.caption ?? null,
      sortOrder: item.sortOrder ?? 0,
      isFeatured: Boolean(item.isFeatured),
      isVideo,
      videoThumbnail: isVideo ? getVideoThumbnail(parsedVideo) : null,
      videoProviderLabel: isVideo ? parsedVideo.providerLabel || 'Video' : null,
    };
  });
}

export function formatLegacyWarningLabel(code: string): string {
  switch (code) {
    case 'LEGACY_NULL_CARPET_AREA':
      return 'Legacy record with missing carpet area (preserved as stored).';
    case 'LEGACY_PROJECT_LOCATION_CONFLICT':
      return 'Legacy record linked to both a catalog project and a standalone location (both preserved).';
    default:
      return formatEnumLabel(code);
  }
}
