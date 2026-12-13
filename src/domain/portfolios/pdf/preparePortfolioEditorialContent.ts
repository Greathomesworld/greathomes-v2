import type {
  CuratedConfigurationOptionDto,
  CuratedPropertySnapshotDto,
  FrozenPropertySnapshotDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import type {
  PortfolioAreaBasis,
  PortfolioComparisonMatrixRow,
  PortfolioItemType,
  PortfolioRecommendationTier,
  PortfolioTransactionIntent,
} from '@/src/domain/portfolios/entities/portfolioEntities';
import type {
  PortfolioPdfRenderItem,
  PortfolioPdfRenderModel,
  ResolvedPdfImage,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import {
  buildProjectFloorPlanDestination,
  buildProjectTypologyGroupSummaries,
  type ProjectFloorPlanDestinationView,
  type ProjectTypologyGroupSummary,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import { formatIndianSqft, formatInrCompact, isPositivePrice } from '@/src/lib/priceUtils';

export const MAX_EDITORIAL_PHOTOS_PER_PROPERTY = 5 as const;
export const GREAT_HOMES_PUBLIC_WEBSITE_ORIGIN = 'https://www.greathomes.co.in' as const;

/**
 * Builds the validated canonical public project configurations URL
 * (`https://www.greathomes.co.in/projects/{canonical-slug}#configurations`)
 * strictly from frozen snapshot data. Returns `null` when no valid slug is available.
 */
export function buildCanonicalProjectFloorPlansUrl(
  snap: Pick<FrozenPropertySnapshotDto | CuratedPropertySnapshotDto, 'slug' | 'canonicalPublicUrl'>
): string | null {
  const sanitizeSlug = (raw: string | null | undefined): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
    if (!trimmed || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  };

  let slug = sanitizeSlug(snap.slug);
  if (!slug && typeof snap.canonicalPublicUrl === 'string' && snap.canonicalPublicUrl.trim()) {
    const rawUrl = snap.canonicalPublicUrl.trim();
    try {
      const parsed = rawUrl.startsWith('/')
        ? new URL(rawUrl, GREAT_HOMES_PUBLIC_WEBSITE_ORIGIN)
        : new URL(rawUrl);
      const match = parsed.pathname.match(/^\/projects\/([^/?#]+)\/?$/i);
      if (match?.[1]) {
        slug = sanitizeSlug(match[1]);
      }
    } catch {
      // Ignore malformed canonicalPublicUrl
    }
  }

  if (!slug) {
    return null;
  }

  return `${GREAT_HOMES_PUBLIC_WEBSITE_ORIGIN}/projects/${slug}#configurations`;
}

export interface EditorialFactItem {
  readonly label: string;
  readonly value: string;
}

export interface EditorialIndicativeOverride {
  readonly label: string;
  readonly disclaimer: string;
  readonly note: string | null;
}

export interface EditorialSelectedConfiguration {
  readonly name: string;
  readonly typology: string | null;
  readonly priceLabel: string;
  readonly priceBasisLabel: string | null;
  readonly effectiveRateLabel: string | null;
  readonly availabilityLabel: string | null;
  readonly areaBreakdown: readonly EditorialFactItem[];
}

export interface EditorialAmenityGroup {
  readonly categoryLabel: string;
  readonly items: readonly string[];
}

export interface EditorialCoverViewModel {
  readonly brandLogo: ResolvedPdfImage | null;
  readonly documentTitle: 'Property Portfolio';
  readonly portfolioTitle: string;
  readonly portfolioSubtitle: string | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
  readonly preparedForName: string | null;
  readonly preparedForFallback: string;
  readonly preparedDateLabel: string;
  readonly advisorName: string | null;
  readonly advisorRoleLabel: string | null;
  readonly advisorAttributionFallback: string;
  readonly introNote: string | null;
  readonly defaultIntroCopy: string;
  readonly heroImage: ResolvedPdfImage | null;
  readonly heroCaption: string | null;
  readonly propertyCount: number;
  readonly categorySummaryLabel: string;
}

export interface EditorialRequirementsViewModel {
  readonly hasAnyRecordedRequirements: boolean;
  readonly clientDisplayName: string | null;
  readonly intentLabel: string;
  readonly intentKey: PortfolioTransactionIntent;
  readonly budgetBlockLabel: string;
  readonly budgetValueLabel: string | null;
  readonly budgetScopeNote: string | null;
  readonly cityLabel: string | null;
  readonly preferredLocations: readonly string[];
  readonly preferredBedroomsLabel: string | null;
  readonly preferredPropertyTypes: readonly string[];
  readonly requirementSummary: string | null;
  readonly curatedCountLabel: string;
  readonly categoryBreakdown: readonly EditorialFactItem[];
}

export interface EditorialBasePropertyProfile {
  readonly sequenceNumber: number;
  readonly totalProperties: number;
  readonly itemType: PortfolioItemType;
  readonly categoryBadgeLabel: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly overviewText: string | null;
  readonly locationLine: string | null;
  readonly address: string | null;
  readonly propertyTypeLabel: string;
  readonly typologyLabel: string | null;
  readonly reraVerified: boolean;
  readonly reraRegistrationNumber: string | null;
  readonly advisorRecommended: boolean;
  readonly recommendationTier: PortfolioRecommendationTier | null;
  readonly recommendationBadgeLabel: string | null;
  readonly advisorNotes: string | null;
  readonly heroImage: ResolvedPdfImage | null;
  readonly galleryImages: readonly ResolvedPdfImage[];
  /** Primary top photo blocks (1 full-width when 1 photo, 2 side-by-side when >=2 photos). */
  readonly primaryImages: readonly ResolvedPdfImage[];
  /** Supporting thumbnail strip below primary photos (strictly non-duplicate). */
  readonly thumbnailImages: readonly ResolvedPdfImage[];
  /** Count of additional eligible property photos beyond those rendered in this profile. */
  readonly morePhotosCount: number;
  readonly highlights: readonly string[];
  readonly amenityGroups: readonly EditorialAmenityGroup[];
  readonly flatAmenities: readonly string[];
  readonly areaSummary: string | null;
  readonly areaBasisLabel: string | null;
  readonly carpetAreaLabel: string | null;
  readonly areaBreakdown: readonly EditorialFactItem[];
  readonly bedroomCount: number | null;
  readonly bathroomCount: number | null;
  readonly facingLabel: string | null;
  readonly floorSummary: string | null;
  readonly parkingSummary: string | null;
  readonly indicativeOverride: EditorialIndicativeOverride | null;
}

export interface EditorialProjectProfileViewModel extends EditorialBasePropertyProfile {
  readonly itemType: 'PROJECT';
  readonly developerName: string | null;
  readonly projectStatusLabel: string | null;
  readonly possessionSummary: string | null;
  readonly configurationSummary: string | null;
  readonly selectedConfiguration: EditorialSelectedConfiguration | null;
  readonly typologyGroups: readonly ProjectTypologyGroupSummary[];
  readonly sourcePriceLabel: string;
  readonly sourcePriceBasisLabel: string | null;
  readonly sourcePriceOnRequest: boolean;
  readonly brochureIncluded: boolean;
  /** Validated cryptographically signed, expiring brochure download URL (never raw R2/S3). */
  readonly brochureDownloadUrl: string | null;
  /** Internal PDF anchor ID for this Project Profile page (e.g. `project-profile-p1`). */
  readonly profileAnchorId: string;
  /** Internal PDF anchor target (e.g. `floor-plans-p1`) present ONLY when optional floor-plan pages are enabled and built. */
  readonly floorPlanAnchorId: string | null;
  readonly hasFloorPlanDestination: boolean;
  /** Validated canonical external URL (`https://www.greathomes.co.in/projects/{slug}#configurations`). */
  readonly floorPlansUrl: string | null;
  readonly floorPlansNavigationMode: 'internal' | 'external' | 'none';
  readonly keyFacts: readonly EditorialFactItem[];
  readonly locationHighlights: readonly string[];
  readonly importantProjectInfo: readonly EditorialFactItem[];
  readonly hasPageTwoContent: boolean;
}

export interface EditorialResaleProfileViewModel extends EditorialBasePropertyProfile {
  readonly itemType: 'RESALE_LISTING';
  readonly communityName: string | null;
  readonly developerName: string | null;
  readonly configurationLabel: string | null;
  readonly askingPriceLabel: string;
  readonly sourcePriceOnRequest: boolean;
  readonly furnishingLabel: string | null;
  readonly furnishingDetails: readonly string[];
  readonly possessionSummary: string | null;
  readonly keyFacts: readonly EditorialFactItem[];
}

export interface EditorialRentalProfileViewModel extends EditorialBasePropertyProfile {
  readonly itemType: 'RENTAL_LISTING';
  readonly communityName: string | null;
  readonly configurationLabel: string | null;
  readonly monthlyRentLabel: string;
  readonly sourcePriceOnRequest: boolean;
  readonly maintenanceLabel: string | null;
  readonly securityDepositLabel: string | null;
  readonly furnishingLabel: string | null;
  readonly furnishingDetails: readonly string[];
  readonly leaseDuration: string | null;
  readonly noticePeriod: string | null;
  readonly availabilityDate: string | null;
  readonly keyFacts: readonly EditorialFactItem[];
}

export type EditorialPropertyProfileViewModel =
  | EditorialProjectProfileViewModel
  | EditorialResaleProfileViewModel
  | EditorialRentalProfileViewModel;

export interface EditorialProjectComparisonRow {
  readonly sequenceNumber: number;
  readonly title: string;
  readonly location: string;
  readonly configuration: string;
  readonly area: string;
  readonly sourcePriceLabel: string;
  readonly sourcePriceBasis: string | null;
  readonly indicativeOverrideLabel: string | null;
  readonly possession: string;
  readonly reraVerified: boolean;
  readonly recommendationLabel: string | null;
}

export interface EditorialResaleComparisonRow {
  readonly sequenceNumber: number;
  readonly title: string;
  readonly location: string;
  readonly configuration: string;
  readonly area: string;
  readonly askingPriceLabel: string;
  readonly indicativeOverrideLabel: string | null;
  readonly furnishingOrCondition: string;
  readonly recommendationLabel: string | null;
}

export interface EditorialPurchaseComparisonRow {
  readonly sequenceNumber: number;
  readonly itemType: 'PROJECT' | 'RESALE_LISTING';
  readonly title: string;
  readonly shortCategoryTag: 'Project' | 'Resale';
  readonly propertyTypeLabel: string;
  readonly location: string;
  readonly configuration: string;
  readonly area: string;
  /** Explicit measurement basis for `area` (e.g. 'Carpet Area', 'Built-Up Area', 'Plot Area') — never mislabels fallback area as Carpet Area. */
  readonly areaBasisLabel: string | null;
  readonly recordedPriceLabel: string;
  readonly sourcePriceBasis: string | null;
  readonly indicativeOverrideLabel: string | null;
  readonly statusLabel: string;
  readonly possession: string;
  readonly reraVerified: boolean;
  readonly recommendationLabel: string | null;
  readonly heroImage: ResolvedPdfImage | null;
}

export interface EditorialRentalComparisonRow {
  readonly sequenceNumber: number;
  readonly title: string;
  readonly location: string;
  readonly configuration: string;
  readonly area: string;
  /** Explicit measurement basis for `area` (e.g. 'Carpet Area', 'Built-Up Area', 'Super Built-Up Area'). */
  readonly areaBasisLabel: string | null;
  readonly monthlyRentLabel: string;
  readonly indicativeOverrideLabel: string | null;
  readonly maintenanceLabel: string;
  readonly securityDepositLabel: string;
  readonly furnishing: string;
  readonly leaseTenure: string;
  readonly recommendationLabel: string | null;
  readonly heroImage: ResolvedPdfImage | null;
}

export interface EditorialComparisonViewModel {
  readonly shouldRender: boolean;
  readonly isMixedCategory: boolean;
  readonly purchase: {
    readonly rows: readonly EditorialPurchaseComparisonRow[];
    readonly hasAnyOverride: boolean;
  };
  readonly projects: {
    readonly rows: readonly EditorialProjectComparisonRow[];
    readonly hasAnyOverride: boolean;
  };
  readonly resale: {
    readonly rows: readonly EditorialResaleComparisonRow[];
    readonly hasAnyOverride: boolean;
  };
  readonly rental: {
    readonly rows: readonly EditorialRentalComparisonRow[];
    readonly hasAnyOverride: boolean;
  };
}

export interface EditorialPriorityRecommendationItem {
  readonly sequenceNumber: number;
  readonly title: string;
  readonly categoryLabel: string;
  readonly location: string | null;
  readonly tierLabel: string | null;
  readonly primaryPriceLabel: string;
  readonly isPriceIndicative: boolean;
  readonly advisorNote: string | null;
}

export interface EditorialAdvisorContact {
  readonly name: string | null;
  readonly roleLabel: string | null;
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
}

export interface EditorialClosingViewModel {
  readonly priorityItems: readonly EditorialPriorityRecommendationItem[];
  readonly additionalAdvisorNotes: readonly EditorialPriorityRecommendationItem[];
  readonly considerations: readonly string[];
  readonly nextSteps: readonly string[];
  readonly advisorContact: EditorialAdvisorContact;
  readonly hasAdvisorContactDetails: boolean;
  readonly brandWebsite: 'www.greathomes.co.in';
  readonly portfolioCode: string | null;
  readonly preparedDateLabel: string;
  readonly brandLogo: ResolvedPdfImage | null;
}

export interface PreparedPortfolioEditorialDocument {
  readonly documentTitle: string;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
  readonly preparedDateLabel: string;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly cover: EditorialCoverViewModel;
  readonly requirements: EditorialRequirementsViewModel;
  readonly properties: readonly EditorialPropertyProfileViewModel[];
  readonly includeFloorPlanPages: boolean;
  readonly floorPlanDestinations: readonly ProjectFloorPlanDestinationView[];
  readonly comparison: EditorialComparisonViewModel;
  readonly closing: EditorialClosingViewModel;
}

const PROPERTY_TYPE_LABELS: Readonly<Record<string, string>> = {
  APARTMENT: 'Apartment',
  FLAT: 'Apartment',
  VILLA: 'Villa',
  PENTHOUSE: 'Penthouse',
  ROW_HOUSE: 'Row House',
  PLOT: 'Residential Plot',
  LAND: 'Residential Plot',
  STUDIO: 'Studio',
  DUPLEX: 'Duplex',
  TOWNHOUSE: 'Townhouse',
  INDEPENDENT_HOUSE: 'Independent House',
  BUILDER_FLOOR: 'Builder Floor',
  COMMERCIAL: 'Commercial',
};

const PROJECT_STATUS_LABELS: Readonly<Record<string, string>> = {
  READY_TO_MOVE: 'Ready to Move',
  UNDER_CONSTRUCTION: 'Under Construction',
  NEW_LAUNCH: 'New Launch',
  UPCOMING: 'Upcoming',
  COMPLETED: 'Completed',
  PRE_LAUNCH: 'Pre-Launch',
};

const FURNISHING_LABELS: Readonly<Record<string, string>> = {
  FURNISHED: 'Fully Furnished',
  FULLY_FURNISHED: 'Fully Furnished',
  SEMI_FURNISHED: 'Semi-Furnished',
  UNFURNISHED: 'Unfurnished',
};

const FLOOR_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  GROUND: 'Ground Floor',
  LOW: 'Lower Floor',
  LOWER: 'Lower Floor',
  MID: 'Mid Floor',
  MIDDLE: 'Mid Floor',
  HIGH: 'High Floor',
  HIGHER: 'High Floor',
  TOP: 'Top Floor',
  PENTHOUSE: 'Penthouse Level',
};

const AREA_BASIS_LABELS: Readonly<Record<PortfolioAreaBasis, string>> = {
  PLOT: 'Plot Area',
  CARPET: 'Carpet Area',
  SUPER_BUILT_UP: 'Super Built-Up Area',
  BUILT_UP: 'Built-Up Area',
  PROJECT_AREA: 'Project Area',
};

const PRICE_BASIS_LABELS: Readonly<Record<string, string>> = {
  ALL_INCLUSIVE: 'All-Inclusive',
  BASE_PRICE: 'Base Price',
  AGREEMENT_VALUE: 'Agreement Value',
  ASKING_PRICE: 'Asking Price',
  MONTHLY_RENT: 'Monthly Rent',
  PER_SQFT: 'Per Sq.Ft.',
  STARTING_FROM: 'Starting Price',
};

const STAFF_ROLE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  SUPER_ADMIN: 'Senior Property Advisor',
  ADMIN: 'Property Advisory Lead',
  MANAGER: 'Advisory Manager',
  ADVISOR: 'Property Advisor',
  EDITOR: 'Advisory Specialist',
};

const TRANSACTION_INTENT_LABELS: Readonly<Record<PortfolioTransactionIntent, string>> = {
  BUY: 'Home Purchase',
  RENT: 'Residential Rental',
  INVEST: 'Property Investment',
  BOTH: 'Purchase & Rental',
};

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const LOCATION_AMENITY_CATEGORY_PATTERN = /location|connect|transit|access|infra|neighbourhood|neighborhood|surround/i;
const RAW_STORAGE_OR_URL_PATTERN = /(?:https?:\/\/|s3:\/\/|r2:\/\/|(?:^|\s)(?:preview|prod|dev)\/portfolios\/|(?:^|\s)media\/)/i;

function sanitizeText(raw: unknown, maxLen = 600): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

function sanitizeNarrativeText(raw: unknown, maxLen = 700): string | null {
  const cleaned = sanitizeText(raw, maxLen);
  if (!cleaned) return null;
  // Defensively ensure no raw URLs or private storage paths leak into editorial text
  const withoutRawPaths = cleaned
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/\b(?:preview|prod|dev)\/portfolios\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return withoutRawPaths || null;
}

/**
 * Cleans multi-sentence overview text without abrupt mid-word ellipsis truncation.
 * Preserves full prose up to `maxLen`; if longer, trims cleanly at the last complete sentence.
 */
function sanitizeOverviewParagraph(raw: unknown, maxLen = 540): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/\b(?:preview|prod|dev)\/portfolios\/[^\s]+/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (cleaned.length <= maxLen) return cleaned;

  const candidate = cleaned.slice(0, maxLen);
  const lastPeriod = Math.max(
    candidate.lastIndexOf('. '),
    candidate.lastIndexOf('! '),
    candidate.lastIndexOf('? ')
  );
  if (lastPeriod >= Math.floor(maxLen * 0.55)) {
    return candidate.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = candidate.lastIndexOf(' ');
  const trimmed = lastSpace > 40 ? candidate.slice(0, lastSpace).trimEnd() : candidate.trimEnd();
  return trimmed.replace(/[,;:\-]+$/, '') + '.';
}

function validateSignedBrochureUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Never expose direct R2/S3/object-storage URLs in customer PDFs
    const host = parsed.hostname.toLowerCase();
    if (
      host.includes('r2.cloudflarestorage.com') ||
      host.includes('.r2.dev') ||
      host.includes('amazonaws.com')
    ) {
      return null;
    }
    if (!parsed.pathname.includes('/brochure/download') || !parsed.searchParams.get('token')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function toTitleCaseToken(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

function formatEnumLabel(
  raw: string | null | undefined,
  dictionary: Readonly<Record<string, string>>
): string | null {
  const cleaned = sanitizeText(raw, 120);
  if (!cleaned) return null;
  const key = cleaned.toUpperCase().replace(/[\s-]+/g, '_');
  if (dictionary[key]) return dictionary[key];
  if (cleaned === cleaned.toUpperCase() || cleaned.includes('_')) {
    return toTitleCaseToken(cleaned);
  }
  return cleaned;
}

function formatFacingLabel(raw: string | null | undefined): string | null {
  const cleaned = sanitizeText(raw, 60);
  if (!cleaned) return null;
  return cleaned
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join('-');
}

function formatAdvisorRole(raw: string | null | undefined): string | null {
  const cleaned = sanitizeText(raw, 120);
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase().replace(/[\s-]+/g, '_');
  if (STAFF_ROLE_DISPLAY_LABELS[upper]) {
    return STAFF_ROLE_DISPLAY_LABELS[upper];
  }
  return cleaned;
}

function formatDateIso(iso: string | null | undefined): string {
  const raw = sanitizeText(iso, 64);
  if (!raw) return 'Current Edition';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw.slice(0, 10);
  }
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = MONTH_NAMES[parsed.getUTCMonth()] ?? 'Jan';
  const year = parsed.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

function formatPortfolioCode(raw: string | null | undefined): string | null {
  const cleaned = sanitizeText(raw, 48);
  if (!cleaned) return null;
  // Never surface a raw UUID as a client-facing code
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function formatLocationLine(
  locality: string | null | undefined,
  city: string | null | undefined
): string | null {
  const loc = sanitizeText(locality, 120);
  const c = sanitizeText(city, 80);
  if (loc && c) {
    if (loc.toLowerCase() === c.toLowerCase()) return loc;
    return `${loc}, ${c}`;
  }
  return loc || c || null;
}

function formatBudgetRange(
  min: number | null | undefined,
  max: number | null | undefined,
  isMonthlyRent: boolean
): string | null {
  const hasMin = isPositivePrice(min);
  const hasMax = isPositivePrice(max);
  const suffix = isMonthlyRent ? ' / mo' : '';
  if (hasMin && hasMax) {
    if (min === max) return `${formatInrCompact(min)}${suffix}`;
    return `${formatInrCompact(min)} – ${formatInrCompact(max)}${suffix}`;
  }
  if (hasMin) return `From ${formatInrCompact(min)}${suffix}`;
  if (hasMax) return `Up to ${formatInrCompact(max)}${suffix}`;
  return null;
}

function formatBedroomsPreference(bedrooms: readonly number[] | null | undefined): string | null {
  if (!Array.isArray(bedrooms) || bedrooms.length === 0) return null;
  const valid = Array.from(
    new Set(bedrooms.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0))
  ).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  if (valid.length === 1) return `${valid[0]} BHK`;
  return `${valid.join(', ')} BHK`;
}

function filterValidPdfImages(images: readonly ResolvedPdfImage[] | null | undefined): ResolvedPdfImage[] {
  if (!Array.isArray(images) || images.length === 0) return [];
  const valid: ResolvedPdfImage[] = [];
  for (const img of images) {
    if (valid.length >= MAX_EDITORIAL_PHOTOS_PER_PROPERTY) break;
    if (
      !img ||
      !Buffer.isBuffer(img.buffer) ||
      img.buffer.byteLength === 0 ||
      (img.format !== 'jpg' && img.format !== 'png') ||
      typeof img.width !== 'number' ||
      !Number.isFinite(img.width) ||
      img.width <= 0 ||
      typeof img.height !== 'number' ||
      !Number.isFinite(img.height) ||
      img.height <= 0
    ) {
      continue;
    }
    valid.push({
      buffer: img.buffer,
      format: img.format,
      width: img.width,
      height: img.height,
      alt: sanitizeText(img.alt, 160),
      caption: sanitizeNarrativeText(img.caption, 140),
      category: sanitizeText(img.category, 60),
      sourceMediaId: img.sourceMediaId ?? null,
    });
  }
  return valid;
}

function buildAreaBreakdown(parts: {
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  plotArea?: number | null;
}): EditorialFactItem[] {
  const facts: EditorialFactItem[] = [];
  if (typeof parts.carpetArea === 'number' && Number.isFinite(parts.carpetArea) && parts.carpetArea > 0) {
    facts.push({ label: 'Carpet Area', value: `${formatIndianSqft(parts.carpetArea)} sq.ft.` });
  }
  if (typeof parts.builtUpArea === 'number' && Number.isFinite(parts.builtUpArea) && parts.builtUpArea > 0) {
    facts.push({ label: 'Built-Up Area', value: `${formatIndianSqft(parts.builtUpArea)} sq.ft.` });
  }
  if (
    typeof parts.superBuiltUpArea === 'number' &&
    Number.isFinite(parts.superBuiltUpArea) &&
    parts.superBuiltUpArea > 0
  ) {
    facts.push({
      label: 'Super Built-Up Area',
      value: `${formatIndianSqft(parts.superBuiltUpArea)} sq.ft.`,
    });
  }
  if (typeof parts.plotArea === 'number' && Number.isFinite(parts.plotArea) && parts.plotArea > 0) {
    facts.push({ label: 'Plot Area', value: `${formatIndianSqft(parts.plotArea)} sq.ft.` });
  }
  return facts;
}

function buildAmenityGroups(
  amenities: ReadonlyArray<{ id?: string; name: string; category: string }> | null | undefined
): { groups: EditorialAmenityGroup[]; flat: string[]; locationAmenities: string[] } {
  if (!Array.isArray(amenities) || amenities.length === 0) {
    return { groups: [], flat: [], locationAmenities: [] };
  }

  const byCat = new Map<string, string[]>();
  const flatSeen = new Set<string>();
  const flat: string[] = [];
  const locationAmenities: string[] = [];

  for (const a of amenities) {
    const name = sanitizeText(a?.name, 80);
    if (!name) continue;
    const lowerName = name.toLowerCase();
    if (flatSeen.has(lowerName)) continue;
    flatSeen.add(lowerName);
    flat.push(name);

    const rawCat = sanitizeText(a?.category, 60) ?? 'Amenities';
    const catLabel = toTitleCaseToken(rawCat);
    if (LOCATION_AMENITY_CATEGORY_PATTERN.test(rawCat)) {
      locationAmenities.push(name);
    }
    const existing = byCat.get(catLabel) ?? [];
    existing.push(name);
    byCat.set(catLabel, existing);
  }

  const groups: EditorialAmenityGroup[] = Array.from(byCat.entries()).map(([categoryLabel, items]) => ({
    categoryLabel,
    items,
  }));

  return { groups, flat, locationAmenities };
}

function humanizeHighlightEntry(raw: string): string {
  return raw
    .replace(/\bNORTH-EAST\b/g, 'North-East')
    .replace(/\bNORTH-WEST\b/g, 'North-West')
    .replace(/\bSOUTH-EAST\b/g, 'South-East')
    .replace(/\bSOUTH-WEST\b/g, 'South-West')
    .replace(/\b(NORTH|SOUTH|EAST|WEST)\s+Facing\b/g, (_, dir: string) => `${dir[0]}${dir.slice(1).toLowerCase()} Facing`)
    .replace(/\bSEMI[\s_-]+FURNISHED\b/g, 'Semi-Furnished')
    .replace(/\bFULLY[\s_-]+FURNISHED\b/g, 'Fully Furnished')
    .replace(/\bUNFURNISHED\b/g, 'Unfurnished')
    .replace(/\bREADY\b/g, 'Ready to Move');
}

function formatCustomerPossessionOrDate(raw: string | null | undefined): string | null {
  const cleaned = sanitizeText(raw, 80);
  if (!cleaned) return null;
  if (/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(cleaned)) {
    return formatDateIso(cleaned);
  }
  if (/^READY(?:_TO_MOVE)?$/i.test(cleaned)) {
    return 'Ready to Move';
  }
  return cleaned;
}

function sanitizeHighlights(raw: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    const text = sanitizeNarrativeText(entry, 180);
    if (!text) continue;
    if (RAW_STORAGE_OR_URL_PATTERN.test(text)) continue;
    const humanized = humanizeHighlightEntry(text);
    const key = humanized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(humanized);
  }
  return cleaned;
}

function buildSelectedConfigurationView(
  config: CuratedConfigurationOptionDto | null | undefined
): EditorialSelectedConfiguration | null {
  if (!config) return null;
  const name = sanitizeText(config.name, 100);
  if (!name) return null;

  const isPor = Boolean(config.priceOnRequest) || !isPositivePrice(config.price);
  const priceLabel = isPor ? 'Price on Request' : formatInrCompact(config.price);
  const effectiveRateLabel =
    !isPor && isPositivePrice(config.effectivePricePerSqft)
      ? `${formatInrCompact(config.effectivePricePerSqft)} / sq.ft.`
      : null;

  return {
    name,
    typology: sanitizeText(config.typology, 60),
    priceLabel,
    priceBasisLabel: formatEnumLabel(config.priceBasis, PRICE_BASIS_LABELS),
    effectiveRateLabel,
    availabilityLabel: formatEnumLabel(config.availability, {
      AVAILABLE: 'Available',
      LIMITED: 'Limited Availability',
      SOLD_OUT: 'Sold Out',
      ON_REQUEST: 'On Request',
    }),
    areaBreakdown: buildAreaBreakdown({
      carpetArea: config.carpetArea,
      builtUpArea: config.builtUpArea,
      superBuiltUpArea: config.superBuiltUpArea,
    }),
  };
}

function resolveIndicativeOverride(
  item: PortfolioPdfRenderItem,
  snap: FrozenPropertySnapshotDto | CuratedPropertySnapshotDto,
  category: PortfolioItemType
): EditorialIndicativeOverride | null {
  const isOverride = Boolean(item.isPriceOverride || snap.isPriceOverride);
  if (!isOverride) return null;

  const rawLabel =
    sanitizeText(snap.priceOverrideLabel, 80) ??
    sanitizeText(item.displayedPriceLabel, 80) ??
    (isPositivePrice(snap.priceOverrideAmount ?? item.displayedPriceAmount)
      ? `${formatInrCompact(snap.priceOverrideAmount ?? item.displayedPriceAmount)} (Indicative)`
      : null);

  if (!rawLabel) return null;

  const disclaimer =
    category === 'PROJECT'
      ? 'Indicative advisor estimate — not a confirmed developer price'
      : category === 'RESALE_LISTING'
        ? 'Indicative advisor estimate — not a confirmed asking price'
        : 'Indicative advisor estimate — not a confirmed monthly rental quote';

  return {
    label: rawLabel,
    disclaimer,
    note: sanitizeNarrativeText(item.priceOverrideNote ?? snap.priceOverrideNote, 260),
  };
}

function resolveProjectSourcePriceLabel(
  snap: FrozenPropertySnapshotDto | CuratedPropertySnapshotDto
): string {
  if (snap.sourcePriceOnRequest) {
    return 'Price on Request';
  }
  const explicit = sanitizeText(snap.sourcePriceLabel, 80);
  if (explicit && !/indicative/i.test(explicit)) {
    return explicit;
  }
  if (isPositivePrice(snap.sourcePriceAmount)) {
    if (isPositivePrice(snap.sourcePriceMaxAmount) && snap.sourcePriceMaxAmount > snap.sourcePriceAmount) {
      return `${formatInrCompact(snap.sourcePriceAmount)} – ${formatInrCompact(snap.sourcePriceMaxAmount)}`;
    }
    return formatInrCompact(snap.sourcePriceAmount);
  }
  return 'Price on Request';
}

function resolveResaleAskingPriceLabel(
  snap: FrozenPropertySnapshotDto | CuratedPropertySnapshotDto
): string {
  if (snap.sourcePriceOnRequest) {
    return 'Price on Request';
  }
  if (isPositivePrice(snap.sourcePriceAmount)) {
    return formatInrCompact(snap.sourcePriceAmount);
  }
  const explicit = sanitizeText(snap.sourcePriceLabel, 80);
  if (explicit && !/indicative/i.test(explicit)) {
    return explicit;
  }
  return 'Price on Request';
}

function resolveRentalMonthlyRentLabel(
  snap: FrozenPropertySnapshotDto | CuratedPropertySnapshotDto
): string {
  if (snap.sourcePriceOnRequest) {
    return 'Price on Request';
  }
  const rentAmount = isPositivePrice(snap.monthlyRentAmount)
    ? snap.monthlyRentAmount
    : isPositivePrice(snap.sourcePriceAmount)
      ? snap.sourcePriceAmount
      : null;
  if (rentAmount !== null) {
    return `${formatInrCompact(rentAmount)} / mo`;
  }
  const explicit = sanitizeText(snap.sourcePriceLabel, 80);
  if (explicit && !/indicative/i.test(explicit)) {
    return explicit;
  }
  return 'Price on Request';
}

function resolveRecommendationBadge(
  recommended: boolean,
  tier: PortfolioRecommendationTier | null
): string | null {
  if (tier === 'BEST_MATCH') return 'Best Match';
  if (tier === 'ALTERNATIVE') return 'Strong Alternative';
  if (recommended) return 'Advisor Recommended';
  return null;
}

function buildCategorySummaryLabel(items: readonly PortfolioPdfRenderItem[]): string {
  const counts = {
    PROJECT: 0,
    RESALE_LISTING: 0,
    RENTAL_LISTING: 0,
  };
  for (const item of items) {
    if (item.itemType in counts) {
      counts[item.itemType] += 1;
    }
  }
  const parts: string[] = [];
  if (counts.PROJECT > 0) {
    parts.push(`${counts.PROJECT} ${counts.PROJECT === 1 ? 'Project' : 'Projects'}`);
  }
  if (counts.RESALE_LISTING > 0) {
    parts.push(`${counts.RESALE_LISTING} ${counts.RESALE_LISTING === 1 ? 'Resale Home' : 'Resale Homes'}`);
  }
  if (counts.RENTAL_LISTING > 0) {
    parts.push(`${counts.RENTAL_LISTING} ${counts.RENTAL_LISTING === 1 ? 'Rental Home' : 'Rental Homes'}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Curated Shortlist';
}

function buildParkingSummary(covered: number | null | undefined, open: number | null | undefined): string | null {
  const parts: string[] = [];
  if (typeof covered === 'number' && Number.isFinite(covered) && covered > 0) {
    parts.push(`${covered} Covered`);
  }
  if (typeof open === 'number' && Number.isFinite(open) && open > 0) {
    parts.push(`${open} Open`);
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

function buildPropertyProfile(
  item: PortfolioPdfRenderItem,
  sequenceNumber: number,
  totalProperties: number,
  includeFloorPlanPages: boolean
): {
  profile: EditorialPropertyProfileViewModel;
  floorPlanDestination: ProjectFloorPlanDestinationView | null;
} {
  const snap = item.snapshotData;
  const images = filterValidPdfImages(item.images);
  const cappedImages = images.slice(0, MAX_EDITORIAL_PHOTOS_PER_PROPERTY);
  const heroImage = cappedImages[0] ?? null;
  const galleryImages = cappedImages.slice(1, MAX_EDITORIAL_PHOTOS_PER_PROPERTY);
  const primaryImages = cappedImages.slice(0, 2);
  const thumbnailImages = cappedImages.slice(2, MAX_EDITORIAL_PHOTOS_PER_PROPERTY);
  const declaredTotalPhotos = Math.max(
    typeof snap.totalAvailablePhotoCount === 'number' && Number.isFinite(snap.totalAvailablePhotoCount)
      ? Math.floor(snap.totalAvailablePhotoCount)
      : 0,
    Array.isArray(snap.media) ? snap.media.length : 0,
    images.length
  );
  const morePhotosCount = Math.max(0, declaredTotalPhotos - cappedImages.length);

  const { groups: amenityGroups, flat: flatAmenities, locationAmenities } = buildAmenityGroups(snap.amenities);
  const highlights = sanitizeHighlights(snap.highlights);
  const locationLine = formatLocationLine(snap.localityName, snap.cityName);
  const areaBasisLabel = snap.areaBasis ? AREA_BASIS_LABELS[snap.areaBasis] ?? null : null;
  const areaBreakdown = buildAreaBreakdown({
    carpetArea: snap.carpetArea,
    builtUpArea: snap.builtUpArea,
    superBuiltUpArea: snap.superBuiltUpArea,
    plotArea: snap.plotArea,
  });
  const propertyTypeLabel = formatEnumLabel(snap.propertyType, PROPERTY_TYPE_LABELS) ?? 'Residential';
  const typologyLabel = sanitizeText(snap.typology, 60);
  const recommendationTier = item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null);
  const recommendationBadgeLabel = resolveRecommendationBadge(item.advisorRecommended, recommendationTier);
  const advisorNotes = sanitizeNarrativeText(item.advisorNotes, 520);
  const indicativeOverride = resolveIndicativeOverride(item, snap, item.itemType);

  const carpetAreaLabel =
    typeof snap.carpetArea === 'number' && Number.isFinite(snap.carpetArea) && snap.carpetArea > 0
      ? `${formatIndianSqft(snap.carpetArea)} sq.ft.`
      : typeof snap.selectedConfiguration?.carpetArea === 'number' &&
          Number.isFinite(snap.selectedConfiguration.carpetArea) &&
          snap.selectedConfiguration.carpetArea > 0
        ? `${formatIndianSqft(snap.selectedConfiguration.carpetArea)} sq.ft.`
        : null;
  const baseFacingLabel = formatFacingLabel(snap.facing);
  const rawFloorLabel = formatEnumLabel(snap.floorCategory, FLOOR_CATEGORY_LABELS);
  const floorSummary = rawFloorLabel
    ? typeof snap.totalFloors === 'number' && snap.totalFloors > 0
      ? `${rawFloorLabel} (of ${snap.totalFloors})`
      : rawFloorLabel
    : null;
  const parkingSummary = buildParkingSummary(snap.coveredParking, snap.openParking);

  const rawOverviewSource =
    (typeof snap.description === 'string' && snap.description.trim().length > 0
      ? snap.description
      : null) ?? snap.subtitle;
  const overviewText = sanitizeOverviewParagraph(rawOverviewSource, 540);

  const base: Omit<EditorialBasePropertyProfile, 'itemType' | 'categoryBadgeLabel'> = {
    sequenceNumber,
    totalProperties,
    title: sanitizeText(snap.title, 140) ?? 'Curated Property',
    subtitle: sanitizeOverviewParagraph(snap.subtitle, 460),
    overviewText,
    locationLine,
    address: sanitizeNarrativeText(snap.address, 220),
    propertyTypeLabel,
    typologyLabel,
    reraVerified: Boolean(snap.reraVerified),
    reraRegistrationNumber: sanitizeText(snap.reraRegistrationNumber, 80),
    advisorRecommended: Boolean(item.advisorRecommended || recommendationTier !== null),
    recommendationTier,
    recommendationBadgeLabel,
    advisorNotes,
    heroImage,
    galleryImages,
    primaryImages,
    thumbnailImages,
    morePhotosCount,
    highlights,
    amenityGroups,
    flatAmenities,
    areaSummary: sanitizeText(snap.areaSummary, 100),
    areaBasisLabel,
    carpetAreaLabel,
    areaBreakdown,
    bedroomCount:
      typeof snap.bedroomCount === 'number' && Number.isFinite(snap.bedroomCount) && snap.bedroomCount > 0
        ? snap.bedroomCount
        : null,
    bathroomCount:
      typeof snap.bathroomCount === 'number' && Number.isFinite(snap.bathroomCount) && snap.bathroomCount > 0
        ? snap.bathroomCount
        : null,
    facingLabel: baseFacingLabel,
    floorSummary,
    parkingSummary,
    indicativeOverride,
  };

  if (item.itemType === 'PROJECT') {
    const developerName = sanitizeText(snap.developerName, 120);
    const projectStatusLabel = formatEnumLabel(snap.projectStatus, PROJECT_STATUS_LABELS);
    const possessionSummary = sanitizeText(snap.possessionSummary, 100);
    const typologyGroups = buildProjectTypologyGroupSummaries({
      configurations: snap.projectConfigurations,
      selectedConfiguration: snap.selectedConfiguration,
      projectPropertyType: snap.propertyType,
    });
    const derivedConfigSummary =
      typologyGroups.length > 0 ? typologyGroups.map((g) => g.label).join(', ') : null;
    const configurationSummary =
      sanitizeText(snap.configurationSummary, 120) ?? derivedConfigSummary;
    const selectedConfiguration = buildSelectedConfigurationView(snap.selectedConfiguration);
    const sourcePriceLabel = resolveProjectSourcePriceLabel(snap);
    const sourcePriceBasisLabel = formatEnumLabel(snap.sourcePriceBasis, PRICE_BASIS_LABELS);

    const brochureIncluded = Boolean(item.includeBrochureLink && snap.brochureAvailable);
    const brochureDownloadUrl = brochureIncluded
      ? validateSignedBrochureUrl(item.brochureDownloadUrl)
      : null;

    const profileAnchorId = `project-profile-p${sequenceNumber}`;
    const floorPlansUrl = buildCanonicalProjectFloorPlansUrl(snap);
    const floorPlanDestination = includeFloorPlanPages
      ? buildProjectFloorPlanDestination({
          sequenceNumber,
          projectTitle: base.title,
          locationLine,
          configurations: snap.projectConfigurations,
          selectedConfiguration: snap.selectedConfiguration,
          projectPropertyType: snap.propertyType,
          typologyGroups,
          floorPlanImagesByConfigId: item.floorPlanImagesByConfigId,
        })
      : null;
    const floorPlanAnchorId = floorPlanDestination ? floorPlanDestination.anchorId : null;
    const floorPlansNavigationMode: 'internal' | 'external' | 'none' =
      includeFloorPlanPages && floorPlanAnchorId
        ? 'internal'
        : floorPlansUrl
          ? 'external'
          : 'none';

    // Key Project Facts (core 6 retained + expanded project facts whenever present in frozen snapshot)
    const keyFacts: EditorialFactItem[] = [];
    if (developerName) keyFacts.push({ label: 'Developer', value: developerName });
    keyFacts.push({ label: 'Property Type', value: propertyTypeLabel });
    if (projectStatusLabel) keyFacts.push({ label: 'Project Status', value: projectStatusLabel });
    if (possessionSummary) keyFacts.push({ label: 'Possession', value: possessionSummary });
    if (configurationSummary) keyFacts.push({ label: 'Configurations', value: configurationSummary });
    if (base.reraRegistrationNumber) {
      keyFacts.push({
        label: base.reraVerified ? 'RERA Registration' : 'RERA Number',
        value: base.reraRegistrationNumber,
      });
    }

    const projectAreaLabel = sanitizeText(snap.projectArea, 80);
    if (projectAreaLabel) {
      keyFacts.push({ label: 'Project Area', value: projectAreaLabel });
    }
    if (typeof snap.towerCount === 'number' && Number.isFinite(snap.towerCount) && snap.towerCount > 0) {
      keyFacts.push({
        label: 'Tower Count',
        value: `${snap.towerCount} ${snap.towerCount === 1 ? 'Tower' : 'Towers'}`,
      });
    }
    if (typeof snap.totalUnits === 'number' && Number.isFinite(snap.totalUnits) && snap.totalUnits > 0) {
      keyFacts.push({
        label: 'Total Units',
        value: `${snap.totalUnits.toLocaleString('en-IN')} Units`,
      });
    }
    const floorsLabel =
      sanitizeText(snap.floors, 80) ??
      (typeof snap.totalFloors === 'number' && Number.isFinite(snap.totalFloors) && snap.totalFloors > 0
        ? `${snap.totalFloors} Floors`
        : null);
    if (floorsLabel) {
      keyFacts.push({ label: 'Floors', value: floorsLabel });
    }

    const importantProjectInfo: EditorialFactItem[] = [];
    if (base.reraVerified) {
      importantProjectInfo.push({
        label: 'RERA Verification',
        value: base.reraRegistrationNumber
          ? `Verified (${base.reraRegistrationNumber})`
          : 'Verified on Great Homes',
      });
    }
    if (projectStatusLabel) {
      importantProjectInfo.push({ label: 'Construction Stage', value: projectStatusLabel });
    }
    if (possessionSummary) {
      importantProjectInfo.push({ label: 'Possession', value: possessionSummary });
    }
    if (sourcePriceBasisLabel) {
      importantProjectInfo.push({ label: 'Pricing Basis', value: sourcePriceBasisLabel });
    }
    if (selectedConfiguration?.availabilityLabel) {
      importantProjectInfo.push({
        label: 'Selected Unit Availability',
        value: selectedConfiguration.availabilityLabel,
      });
    }
    if (brochureIncluded) {
      importantProjectInfo.push({
        label: 'Project Brochure',
        value: brochureDownloadUrl ? 'Official PDF linked' : 'Available via your Great Homes advisor',
      });
    }

    const locationHighlights: string[] = [];
    if (base.address) locationHighlights.push(base.address);
    for (const locAm of locationAmenities) {
      if (!locationHighlights.includes(locAm)) locationHighlights.push(locAm);
    }

    const hasPageTwoContent =
      galleryImages.length > 0 ||
      flatAmenities.length > 0 ||
      locationHighlights.length > 0 ||
      highlights.length > 0 ||
      importantProjectInfo.length > 0 ||
      Boolean(advisorNotes) ||
      Boolean(indicativeOverride?.note);

    return {
      profile: {
        ...base,
        itemType: 'PROJECT',
        categoryBadgeLabel: 'New Project',
        developerName,
        projectStatusLabel,
        possessionSummary,
        configurationSummary,
        selectedConfiguration,
        typologyGroups,
        sourcePriceLabel,
        sourcePriceBasisLabel,
        sourcePriceOnRequest: Boolean(snap.sourcePriceOnRequest),
        brochureIncluded,
        brochureDownloadUrl,
        profileAnchorId,
        floorPlanAnchorId,
        hasFloorPlanDestination: floorPlanDestination !== null,
        floorPlansUrl,
        floorPlansNavigationMode,
        keyFacts,
        locationHighlights,
        importantProjectInfo,
        hasPageTwoContent,
      },
      floorPlanDestination,
    };
  }

  if (item.itemType === 'RESALE_LISTING') {
    const communityName = sanitizeText(snap.subtitle, 120);
    const developerName = sanitizeText(snap.developerName, 120);
    const configurationLabel =
      sanitizeText(snap.configurationSummary, 80) ??
      (typeof snap.bedroomCount === 'number' && snap.bedroomCount > 0
        ? `${snap.bedroomCount} BHK`
        : typologyLabel);
    const askingPriceLabel = resolveResaleAskingPriceLabel(snap);
    const furnishingLabel = formatEnumLabel(snap.furnishing, FURNISHING_LABELS);
    const furnishingDetails = Array.isArray(snap.furnishingDetails)
      ? snap.furnishingDetails
          .map((d) => sanitizeText(d, 80))
          .filter((d): d is string => Boolean(d))
      : [];
    const possessionSummary = formatCustomerPossessionOrDate(snap.possessionSummary);

    const keyFacts: EditorialFactItem[] = [];
    keyFacts.push({ label: 'Property Type', value: propertyTypeLabel });
    if (configurationLabel) keyFacts.push({ label: 'Configuration', value: configurationLabel });
    if (base.areaSummary) {
      keyFacts.push({ label: areaBasisLabel ?? 'Area', value: base.areaSummary });
    }
    if (furnishingLabel) keyFacts.push({ label: 'Furnishing', value: furnishingLabel });
    const facingLabel = formatFacingLabel(snap.facing);
    if (facingLabel) keyFacts.push({ label: 'Facing', value: facingLabel });
    const floorLabel = formatEnumLabel(snap.floorCategory, FLOOR_CATEGORY_LABELS);
    if (floorLabel) {
      keyFacts.push({
        label: 'Floor',
        value:
          typeof snap.totalFloors === 'number' && snap.totalFloors > 0
            ? `${floorLabel} (of ${snap.totalFloors})`
            : floorLabel,
      });
    } else if (typeof snap.totalFloors === 'number' && snap.totalFloors > 0) {
      keyFacts.push({ label: 'Total Floors', value: `${snap.totalFloors} Floors` });
    }
    if (typeof snap.bathroomCount === 'number' && snap.bathroomCount > 0) {
      keyFacts.push({ label: 'Bathrooms', value: String(snap.bathroomCount) });
    }
    if (typeof snap.balconyCount === 'number' && snap.balconyCount > 0) {
      keyFacts.push({ label: 'Balconies', value: String(snap.balconyCount) });
    }
    const parking = buildParkingSummary(snap.coveredParking, snap.openParking);
    if (parking) keyFacts.push({ label: 'Parking', value: parking });
    if (typeof snap.propertyAgeYears === 'number' && snap.propertyAgeYears >= 0) {
      keyFacts.push({
        label: 'Property Age',
        value:
          snap.propertyAgeYears === 0
            ? 'New / Under 1 Year'
            : `${snap.propertyAgeYears} ${snap.propertyAgeYears === 1 ? 'Year' : 'Years'}`,
      });
    }
    if (possessionSummary) keyFacts.push({ label: 'Possession', value: possessionSummary });
    if (snap.isCornerPlot === true) keyFacts.push({ label: 'Plot Position', value: 'Corner Plot' });

    return {
      profile: {
        ...base,
        itemType: 'RESALE_LISTING',
        categoryBadgeLabel: 'Resale Residence',
        communityName,
        developerName,
        configurationLabel,
        askingPriceLabel,
        sourcePriceOnRequest: Boolean(snap.sourcePriceOnRequest),
        furnishingLabel,
        furnishingDetails,
        possessionSummary,
        keyFacts,
      },
      floorPlanDestination: null,
    };
  }

  // RENTAL_LISTING
  const communityName = sanitizeText(snap.subtitle, 120);
  const configurationLabel =
    sanitizeText(snap.configurationSummary, 80) ??
    (typeof snap.bedroomCount === 'number' && snap.bedroomCount > 0
      ? `${snap.bedroomCount} BHK`
      : typologyLabel);
  const monthlyRentLabel = resolveRentalMonthlyRentLabel(snap);
  const maintenanceLabel = isPositivePrice(snap.maintenanceAmount)
    ? `${formatInrCompact(snap.maintenanceAmount)} / mo`
    : snap.maintenanceAmount === 0
      ? 'Included (₹0)'
      : null;
  const securityDepositLabel = isPositivePrice(snap.securityDepositAmount)
    ? formatInrCompact(snap.securityDepositAmount)
    : null;
  const furnishingLabel = formatEnumLabel(snap.furnishing, FURNISHING_LABELS);
  const furnishingDetails = Array.isArray(snap.furnishingDetails)
    ? snap.furnishingDetails
        .map((d) => sanitizeText(d, 80))
        .filter((d): d is string => Boolean(d))
    : [];
  const leaseDuration = sanitizeText(snap.leaseDuration, 80);
  const noticePeriod = sanitizeText(snap.noticePeriod, 80);
  const availabilityDate = formatCustomerPossessionOrDate(snap.availabilityDate);

  const keyFacts: EditorialFactItem[] = [];
  keyFacts.push({ label: 'Property Type', value: propertyTypeLabel });
  if (configurationLabel) keyFacts.push({ label: 'Configuration', value: configurationLabel });
  if (base.areaSummary) {
    keyFacts.push({ label: areaBasisLabel ?? 'Area', value: base.areaSummary });
  }
  if (furnishingLabel) keyFacts.push({ label: 'Furnishing', value: furnishingLabel });
  if (leaseDuration) keyFacts.push({ label: 'Lease Tenure', value: leaseDuration });
  if (noticePeriod) keyFacts.push({ label: 'Notice Period', value: noticePeriod });
  if (availabilityDate) keyFacts.push({ label: 'Availability', value: availabilityDate });
  const facingLabel = formatFacingLabel(snap.facing);
  if (facingLabel) keyFacts.push({ label: 'Facing', value: facingLabel });
  const floorLabel = formatEnumLabel(snap.floorCategory, FLOOR_CATEGORY_LABELS);
  if (floorLabel) keyFacts.push({ label: 'Floor', value: floorLabel });
  if (typeof snap.bathroomCount === 'number' && snap.bathroomCount > 0) {
    keyFacts.push({ label: 'Bathrooms', value: String(snap.bathroomCount) });
  }
  if (typeof snap.balconyCount === 'number' && snap.balconyCount > 0) {
    keyFacts.push({ label: 'Balconies', value: String(snap.balconyCount) });
  }
  const parking = buildParkingSummary(snap.coveredParking, snap.openParking);
  if (parking) keyFacts.push({ label: 'Parking', value: parking });

  return {
    profile: {
      ...base,
      itemType: 'RENTAL_LISTING',
      categoryBadgeLabel: 'Rental Residence',
      communityName,
      configurationLabel,
      monthlyRentLabel,
      sourcePriceOnRequest: Boolean(snap.sourcePriceOnRequest),
      maintenanceLabel,
      securityDepositLabel,
      furnishingLabel,
      furnishingDetails,
      leaseDuration,
      noticePeriod,
      availabilityDate,
      keyFacts,
    },
    floorPlanDestination: null,
  };
}

function buildComparisonViewModel(
  model: PortfolioPdfRenderModel,
  orderedItems: readonly PortfolioPdfRenderItem[],
  preparedProfiles: readonly EditorialPropertyProfileViewModel[]
): EditorialComparisonViewModel {
  const show = Boolean(model.showComparisonMatrix && model.header.showComparisonMatrix);
  if (!show || orderedItems.length === 0) {
    return {
      shouldRender: false,
      isMixedCategory: false,
      purchase: { rows: [], hasAnyOverride: false },
      projects: { rows: [], hasAnyOverride: false },
      resale: { rows: [], hasAnyOverride: false },
      rental: { rows: [], hasAnyOverride: false },
    };
  }

  const profileByItemId = new Map<string, EditorialPropertyProfileViewModel>();
  const profileBySortAndType = new Map<string, EditorialPropertyProfileViewModel>();
  orderedItems.forEach((item, idx) => {
    const profile = preparedProfiles[idx];
    profileByItemId.set(item.itemId, profile);
    if (item.portfolioItemId) {
      profileByItemId.set(item.portfolioItemId, profile);
    }
    profileBySortAndType.set(`${item.sortOrder}::${item.itemType}`, profile);
  });

  // Prefer frozen comparisonMatrix rows when provided, falling back to prepared profiles
  const matrixRows: readonly PortfolioComparisonMatrixRow[] =
    Array.isArray(model.comparisonMatrix) && model.comparisonMatrix.length > 0
      ? [...model.comparisonMatrix].sort((a, b) => a.sortOrder - b.sortOrder)
      : [];

  const purchaseRows: EditorialPurchaseComparisonRow[] = [];
  const projectRows: EditorialProjectComparisonRow[] = [];
  const resaleRows: EditorialResaleComparisonRow[] = [];
  const rentalRows: EditorialRentalComparisonRow[] = [];

  if (matrixRows.length > 0) {
    matrixRows.forEach((row, idx) => {
      const profile =
        profileByItemId.get(row.itemId) ??
        profileBySortAndType.get(`${row.sortOrder}::${row.itemType}`) ??
        preparedProfiles[idx];
      const seq = profile?.sequenceNumber ?? idx + 1;
      const location = formatLocationLine(row.locality, row.city) ?? '—';
      const config =
        sanitizeText(row.selectedConfigurationName, 60) ??
        sanitizeText(row.configurationSummary, 60) ??
        (typeof row.bedroomCount === 'number' && row.bedroomCount > 0 ? `${row.bedroomCount} BHK` : '—');
      const projectCarpetRange = (() => {
        if (profile?.itemType !== 'PROJECT' || profile.typologyGroups.length === 0) return null;
        const nums: number[] = [];
        for (const g of profile.typologyGroups) {
          if (!g.hasCarpetArea) continue;
          const matches = g.carpetAreaRangeLabel.match(/\d[\d,]*/g);
          if (matches) {
            for (const m of matches) {
              const n = Number(m.replace(/,/g, ''));
              if (Number.isFinite(n) && n > 0) nums.push(n);
            }
          }
        }
        if (nums.length === 0) return null;
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        return Math.abs(max - min) < 1
          ? `${formatIndianSqft(min)} sq.ft.`
          : `${formatIndianSqft(min)} – ${formatIndianSqft(max)} sq.ft.`;
      })();
      const resolvedArea: { area: string; areaBasisLabel: string | null } = (() => {
        if (profile?.carpetAreaLabel) {
          return { area: profile.carpetAreaLabel, areaBasisLabel: 'Carpet Area' };
        }
        if (projectCarpetRange) {
          return { area: projectCarpetRange, areaBasisLabel: 'Carpet Area' };
        }
        if (typeof row.carpetArea === 'number' && Number.isFinite(row.carpetArea) && row.carpetArea > 0) {
          return { area: `${formatIndianSqft(row.carpetArea)} sq.ft.`, areaBasisLabel: 'Carpet Area' };
        }
        const rawSummary = sanitizeText(row.areaSummary, 60);
        if (rawSummary) {
          const basisFromRow = row.areaBasis ? AREA_BASIS_LABELS[row.areaBasis] ?? null : null;
          return {
            area: rawSummary,
            areaBasisLabel: basisFromRow ?? profile?.areaBasisLabel ?? null,
          };
        }
        if (
          typeof row.superBuiltUpArea === 'number' &&
          Number.isFinite(row.superBuiltUpArea) &&
          row.superBuiltUpArea > 0
        ) {
          return {
            area: `${formatIndianSqft(row.superBuiltUpArea)} sq.ft.`,
            areaBasisLabel: 'Super Built-Up Area',
          };
        }
        if (
          typeof row.builtUpArea === 'number' &&
          Number.isFinite(row.builtUpArea) &&
          row.builtUpArea > 0
        ) {
          return {
            area: `${formatIndianSqft(row.builtUpArea)} sq.ft.`,
            areaBasisLabel: 'Built-Up Area',
          };
        }
        if (typeof row.plotArea === 'number' && Number.isFinite(row.plotArea) && row.plotArea > 0) {
          return { area: `${formatIndianSqft(row.plotArea)} sq.ft.`, areaBasisLabel: 'Plot Area' };
        }
        return { area: '—', areaBasisLabel: null };
      })();
      const area = resolvedArea.area;
      const areaBasisLabel = resolvedArea.areaBasisLabel;
      const recLabel = resolveRecommendationBadge(row.advisorRecommended, row.recommendationTier);
      const overrideLabel = row.isPriceOverride
        ? sanitizeText(row.priceOverrideLabel, 60) ??
          sanitizeText(row.displayedPriceLabel, 60) ??
          (isPositivePrice(row.priceOverrideAmount ?? row.displayedPriceAmount)
            ? `${formatInrCompact(row.priceOverrideAmount ?? row.displayedPriceAmount)} (Indicative)`
            : null)
        : null;

      if (row.itemType === 'PROJECT') {
        const sourcePrice =
          row.sourcePriceOnRequest
            ? 'Price on Request'
            : sanitizeText(row.sourcePriceLabel, 60) ??
              (isPositivePrice(row.sourcePriceAmount)
                ? isPositivePrice(row.sourcePriceMaxAmount) && row.sourcePriceMaxAmount > row.sourcePriceAmount
                  ? `${formatInrCompact(row.sourcePriceAmount)} – ${formatInrCompact(row.sourcePriceMaxAmount)}`
                  : formatInrCompact(row.sourcePriceAmount)
                : profile?.itemType === 'PROJECT'
                  ? profile.sourcePriceLabel
                  : 'Price on Request');
        const sourcePriceBasis = formatEnumLabel(row.sourcePriceBasis, PRICE_BASIS_LABELS);
        const possession = formatCustomerPossessionOrDate(row.possessionSummary) ?? '—';
        const statusLabel =
          profile?.itemType === 'PROJECT' && profile.projectStatusLabel
            ? profile.projectStatusLabel
            : possession !== '—' && /ready|immediate/i.test(possession)
              ? 'Ready to Move'
              : '—';

        projectRows.push({
          sequenceNumber: seq,
          title: sanitizeText(row.title, 100) ?? 'Project',
          location,
          configuration: config,
          area: projectCarpetRange ?? sanitizeText(row.areaSummary, 60) ?? '—',
          sourcePriceLabel: sourcePrice,
          sourcePriceBasis,
          indicativeOverrideLabel: overrideLabel,
          possession,
          reraVerified: Boolean(row.reraVerified),
          recommendationLabel: recLabel,
        });

        purchaseRows.push({
          sequenceNumber: seq,
          itemType: 'PROJECT',
          title: sanitizeText(row.title, 100) ?? 'Project',
          shortCategoryTag: 'Project',
          propertyTypeLabel: 'New Project',
          location,
          configuration: config,
          area,
          areaBasisLabel,
          recordedPriceLabel: sourcePrice,
          sourcePriceBasis,
          indicativeOverrideLabel: overrideLabel,
          statusLabel,
          possession,
          reraVerified: Boolean(row.reraVerified),
          recommendationLabel: recLabel,
          heroImage: profile?.heroImage ?? null,
        });
      } else if (row.itemType === 'RESALE_LISTING') {
        const askingPrice = row.sourcePriceOnRequest
          ? 'Price on Request'
          : isPositivePrice(row.sourcePriceAmount)
            ? formatInrCompact(row.sourcePriceAmount)
            : sanitizeText(row.sourcePriceLabel, 60) ??
              (profile?.itemType === 'RESALE_LISTING' ? profile.askingPriceLabel : 'Price on Request');
        const possession = formatCustomerPossessionOrDate(row.possessionSummary) ?? '—';
        const conditionParts = [
          formatEnumLabel(row.furnishing, FURNISHING_LABELS),
          possession !== '—' ? possession : null,
        ].filter(Boolean);
        const statusLabel =
          possession !== '—' && /ready|immediate/i.test(possession)
            ? 'Ready to Move'
            : formatEnumLabel(row.furnishing, FURNISHING_LABELS) ?? 'Resale';

        resaleRows.push({
          sequenceNumber: seq,
          title: sanitizeText(row.title, 100) ?? 'Resale Home',
          location,
          configuration: config,
          area: sanitizeText(row.areaSummary, 60) ?? '—',
          askingPriceLabel: askingPrice,
          indicativeOverrideLabel: overrideLabel,
          furnishingOrCondition: conditionParts.length > 0 ? conditionParts.join(' · ') : '—',
          recommendationLabel: recLabel,
        });

        purchaseRows.push({
          sequenceNumber: seq,
          itemType: 'RESALE_LISTING',
          title: sanitizeText(row.title, 100) ?? 'Resale Home',
          shortCategoryTag: 'Resale',
          propertyTypeLabel: 'Resale',
          location,
          configuration: config,
          area,
          areaBasisLabel,
          recordedPriceLabel: askingPrice,
          sourcePriceBasis: null,
          indicativeOverrideLabel: overrideLabel,
          statusLabel,
          possession,
          reraVerified: Boolean(row.reraVerified),
          recommendationLabel: recLabel,
          heroImage: profile?.heroImage ?? null,
        });
      } else {
        const monthlyRent = row.sourcePriceOnRequest
          ? 'Price on Request'
          : isPositivePrice(row.monthlyRentAmount ?? row.sourcePriceAmount)
            ? `${formatInrCompact(row.monthlyRentAmount ?? row.sourcePriceAmount)} / mo`
            : sanitizeText(row.sourcePriceLabel, 60) ??
              (profile?.itemType === 'RENTAL_LISTING' ? profile.monthlyRentLabel : 'Price on Request');
        const maintenance = isPositivePrice(row.maintenanceAmount)
          ? `${formatInrCompact(row.maintenanceAmount)} / mo`
          : row.maintenanceAmount === 0
            ? 'Included'
            : '—';
        const deposit = isPositivePrice(row.securityDepositAmount)
          ? formatInrCompact(row.securityDepositAmount)
          : '—';
        const leaseTenure =
          profile?.itemType === 'RENTAL_LISTING' && profile.leaseDuration
            ? profile.leaseDuration
            : '—';

        rentalRows.push({
          sequenceNumber: seq,
          title: sanitizeText(row.title, 100) ?? 'Rental Home',
          location,
          configuration: config,
          area,
          areaBasisLabel,
          monthlyRentLabel: monthlyRent,
          indicativeOverrideLabel: overrideLabel,
          maintenanceLabel: maintenance,
          securityDepositLabel: deposit,
          furnishing: formatEnumLabel(row.furnishing, FURNISHING_LABELS) ?? '—',
          leaseTenure,
          recommendationLabel: recLabel,
          heroImage: profile?.heroImage ?? null,
        });
      }
    });
  } else {
    for (const profile of preparedProfiles) {
      const location = profile.locationLine ?? '—';
      const area = profile.carpetAreaLabel ?? profile.areaSummary ?? '—';
      const areaBasisLabel = profile.carpetAreaLabel
        ? 'Carpet Area'
        : profile.areaSummary
          ? profile.areaBasisLabel
          : null;
      if (profile.itemType === 'PROJECT') {
        const config = profile.selectedConfiguration?.name ?? profile.configurationSummary ?? '—';
        const possession = profile.possessionSummary ?? '—';
        projectRows.push({
          sequenceNumber: profile.sequenceNumber,
          title: profile.title,
          location,
          configuration: config,
          area: profile.areaSummary ?? '—',
          sourcePriceLabel: profile.sourcePriceLabel,
          sourcePriceBasis: profile.sourcePriceBasisLabel,
          indicativeOverrideLabel: profile.indicativeOverride?.label ?? null,
          possession,
          reraVerified: profile.reraVerified,
          recommendationLabel: profile.recommendationBadgeLabel,
        });
        purchaseRows.push({
          sequenceNumber: profile.sequenceNumber,
          itemType: 'PROJECT',
          title: profile.title,
          shortCategoryTag: 'Project',
          propertyTypeLabel: 'New Project',
          location,
          configuration: config,
          area,
          areaBasisLabel,
          recordedPriceLabel: profile.sourcePriceLabel,
          sourcePriceBasis: profile.sourcePriceBasisLabel,
          indicativeOverrideLabel: profile.indicativeOverride?.label ?? null,
          statusLabel: profile.projectStatusLabel ?? '—',
          possession,
          reraVerified: profile.reraVerified,
          recommendationLabel: profile.recommendationBadgeLabel,
          heroImage: profile.heroImage,
        });
      } else if (profile.itemType === 'RESALE_LISTING') {
        const conditionParts = [profile.furnishingLabel, profile.possessionSummary].filter(Boolean);
        const possession = profile.possessionSummary ?? '—';
        resaleRows.push({
          sequenceNumber: profile.sequenceNumber,
          title: profile.title,
          location,
          configuration: profile.configurationLabel ?? '—',
          area: profile.areaSummary ?? '—',
          askingPriceLabel: profile.askingPriceLabel,
          indicativeOverrideLabel: profile.indicativeOverride?.label ?? null,
          furnishingOrCondition: conditionParts.length > 0 ? conditionParts.join(' · ') : '—',
          recommendationLabel: profile.recommendationBadgeLabel,
        });
        purchaseRows.push({
          sequenceNumber: profile.sequenceNumber,
          itemType: 'RESALE_LISTING',
          title: profile.title,
          shortCategoryTag: 'Resale',
          propertyTypeLabel: 'Resale',
          location,
          configuration: profile.configurationLabel ?? '—',
          area,
          areaBasisLabel,
          recordedPriceLabel: profile.askingPriceLabel,
          sourcePriceBasis: null,
          indicativeOverrideLabel: profile.indicativeOverride?.label ?? null,
          statusLabel:
            possession !== '—' && /ready|immediate/i.test(possession)
              ? 'Ready to Move'
              : profile.furnishingLabel ?? 'Resale',
          possession,
          reraVerified: profile.reraVerified,
          recommendationLabel: profile.recommendationBadgeLabel,
          heroImage: profile.heroImage,
        });
      } else {
        rentalRows.push({
          sequenceNumber: profile.sequenceNumber,
          title: profile.title,
          location,
          configuration: profile.configurationLabel ?? '—',
          area,
          areaBasisLabel,
          monthlyRentLabel: profile.monthlyRentLabel,
          indicativeOverrideLabel: profile.indicativeOverride?.label ?? null,
          maintenanceLabel: profile.maintenanceLabel ?? '—',
          securityDepositLabel: profile.securityDepositLabel ?? '—',
          furnishing: profile.furnishingLabel ?? '—',
          leaseTenure: profile.leaseDuration ?? '—',
          recommendationLabel: profile.recommendationBadgeLabel,
          heroImage: profile.heroImage,
        });
      }
    }
  }

  const activeCategoryCount =
    (projectRows.length > 0 ? 1 : 0) +
    (resaleRows.length > 0 ? 1 : 0) +
    (rentalRows.length > 0 ? 1 : 0);

  return {
    shouldRender: activeCategoryCount > 0,
    isMixedCategory: activeCategoryCount > 1,
    purchase: {
      rows: purchaseRows,
      hasAnyOverride: purchaseRows.some((r) => Boolean(r.indicativeOverrideLabel)),
    },
    projects: {
      rows: projectRows,
      hasAnyOverride: projectRows.some((r) => Boolean(r.indicativeOverrideLabel)),
    },
    resale: {
      rows: resaleRows,
      hasAnyOverride: resaleRows.some((r) => Boolean(r.indicativeOverrideLabel)),
    },
    rental: {
      rows: rentalRows,
      hasAnyOverride: rentalRows.some((r) => Boolean(r.indicativeOverrideLabel)),
    },
  };
}

/**
 * Pure, immutable content preparation layer separating frozen Stage 2 snapshots
 * and Stage 3 processed images from `@react-pdf/renderer` presentation templates.
 *
 * Guarantees:
 * - Zero mutation of input `PortfolioPdfRenderModel` or nested snapshots.
 * - Zero fabricated values for missing prices, dates, amenities, or recommendations.
 * - Strict privacy filtering: never surfaces internal UUIDs, staff IDs, raw URLs,
 *   storage keys, private owner/partner data, or internal notes.
 * - Strict category separation across Projects, Resale, and Rental pricing.
 */
export function preparePortfolioEditorialContent(
  model: PortfolioPdfRenderModel
): PreparedPortfolioEditorialDocument {
  const header = model.header;
  const portfolioCode = formatPortfolioCode(model.portfolioCode || header.portfolioCode);
  const versionNumber =
    typeof model.versionNumber === 'number' && Number.isFinite(model.versionNumber) && model.versionNumber >= 1
      ? Math.floor(model.versionNumber)
      : 1;
  const versionLabel = `Edition v${versionNumber}`;
  const preparedDateLabel = formatDateIso(model.generatedAtIso || header.generatedAtIso);

  const includeFloorPlanPages = Boolean(
    model.includeFloorPlanPages ?? header.includeFloorPlanPages
  );

  // Copy & sort items without mutating caller's array
  const orderedItems = [...(model.items || [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const builtProfiles = orderedItems.map((item, idx) =>
    buildPropertyProfile(item, idx + 1, orderedItems.length, includeFloorPlanPages)
  );
  const properties = builtProfiles.map((entry) => entry.profile);
  const floorPlanDestinations = includeFloorPlanPages
    ? builtProfiles
        .map((entry) => entry.floorPlanDestination)
        .filter((dest): dest is ProjectFloorPlanDestinationView => dest !== null)
    : [];

  // Cover photograph MUST use the first canonical gallery image of the first Project in shortlist order.
  // BEST_MATCH / advisorRecommended flags or Resale / Rental listings must never override a Project photograph.
  const firstProjectWithImage = properties.find((p) => p.itemType === 'PROJECT' && p.heroImage);
  const firstResaleWithImage = properties.find(
    (p) => p.itemType === 'RESALE_LISTING' && p.heroImage
  );
  const firstRentalWithImage = properties.find(
    (p) => p.itemType === 'RENTAL_LISTING' && p.heroImage
  );
  const coverSourceProperty =
    firstProjectWithImage ?? firstResaleWithImage ?? firstRentalWithImage ?? null;

  const clientDisplayName = sanitizeText(header.clientName, 120);
  const advisorName = sanitizeText(header.advisorName, 120);
  const advisorRoleLabel = formatAdvisorRole(header.advisorRole);
  const portfolioTitle = sanitizeText(header.title, 140) ?? 'Curated Property Shortlist';
  const portfolioSubtitle = sanitizeNarrativeText(header.subtitle, 220);
  const introNote = sanitizeNarrativeText(header.advisorIntroNote, 600);
  const categorySummaryLabel = buildCategorySummaryLabel(orderedItems);

  const brandLogo =
    model.brandLogo &&
    Buffer.isBuffer(model.brandLogo.buffer) &&
    model.brandLogo.buffer.byteLength > 0 &&
    (model.brandLogo.format === 'png' || model.brandLogo.format === 'jpg')
      ? model.brandLogo
      : null;

  const cover: EditorialCoverViewModel = {
    brandLogo,
    documentTitle: 'Property Portfolio',
    portfolioTitle,
    portfolioSubtitle,
    portfolioCode,
    versionLabel,
    preparedForName: clientDisplayName,
    preparedForFallback: 'Private Client Shortlist',
    preparedDateLabel,
    advisorName,
    advisorRoleLabel,
    advisorAttributionFallback: 'Great Homes Advisory Team',
    introNote,
    defaultIntroCopy:
      'A curated residential shortlist prepared by Great Homes based on your property preferences, verified project details, and clear pricing.',
    heroImage: coverSourceProperty?.heroImage ?? null,
    heroCaption: coverSourceProperty
      ? [coverSourceProperty.title, coverSourceProperty.locationLine].filter(Boolean).join(' · ')
      : null,
    propertyCount: properties.length,
    categorySummaryLabel,
  };

  // Client Requirements
  const intentKey: PortfolioTransactionIntent = header.clientTransactionIntent ?? 'BUY';
  const intentLabel = TRANSACTION_INTENT_LABELS[intentKey] ?? 'Home Purchase';
  const isRentalIntent = intentKey === 'RENT';
  const budgetBlockLabel =
    intentKey === 'RENT'
      ? 'Monthly Rental Budget'
      : intentKey === 'INVEST'
        ? 'Investment Budget'
        : intentKey === 'BOTH'
          ? 'Target Budget'
          : 'Purchase Budget';
  const budgetValueLabel = formatBudgetRange(
    header.clientBudgetMin,
    header.clientBudgetMax,
    isRentalIntent
  );
  const budgetScopeNote =
    budgetValueLabel && intentKey === 'RENT'
      ? 'Per month (excluding separate maintenance & security deposit unless noted)'
      : budgetValueLabel && intentKey === 'BOTH'
        ? 'Purchase & rental brief'
        : null;

  const preferredLocations = Array.isArray(header.clientPreferredLocations)
    ? header.clientPreferredLocations
        .map((l) => sanitizeText(l, 100))
        .filter((l): l is string => Boolean(l))
    : [];
  const preferredBedroomsLabel = formatBedroomsPreference(header.clientPreferredBedrooms);
  const preferredPropertyTypes = Array.isArray(header.clientPreferredPropertyTypes)
    ? header.clientPreferredPropertyTypes
        .map((t) => formatEnumLabel(t, PROPERTY_TYPE_LABELS))
        .filter((t): t is string => Boolean(t))
    : [];
  const requirementSummary = sanitizeNarrativeText(header.clientRequirementSummary, 600);
  const cityLabel = sanitizeText(header.clientCity, 80);

  const projectCount = properties.filter((p) => p.itemType === 'PROJECT').length;
  const resaleCount = properties.filter((p) => p.itemType === 'RESALE_LISTING').length;
  const rentalCount = properties.filter((p) => p.itemType === 'RENTAL_LISTING').length;
  const categoryBreakdown: EditorialFactItem[] = [];
  if (projectCount > 0) {
    categoryBreakdown.push({
      label: 'New Projects',
      value: `${projectCount} ${projectCount === 1 ? 'Option' : 'Options'}`,
    });
  }
  if (resaleCount > 0) {
    categoryBreakdown.push({
      label: 'Resale Homes',
      value: `${resaleCount} ${resaleCount === 1 ? 'Option' : 'Options'}`,
    });
  }
  if (rentalCount > 0) {
    categoryBreakdown.push({
      label: 'Rental Homes',
      value: `${rentalCount} ${rentalCount === 1 ? 'Option' : 'Options'}`,
    });
  }

  const hasAnyRecordedRequirements = Boolean(
    budgetValueLabel ||
      preferredLocations.length > 0 ||
      preferredBedroomsLabel ||
      preferredPropertyTypes.length > 0 ||
      requirementSummary ||
      cityLabel
  );

  const requirements: EditorialRequirementsViewModel = {
    hasAnyRecordedRequirements,
    clientDisplayName,
    intentLabel,
    intentKey,
    budgetBlockLabel,
    budgetValueLabel,
    budgetScopeNote,
    cityLabel,
    preferredLocations,
    preferredBedroomsLabel,
    preferredPropertyTypes,
    requirementSummary,
    curatedCountLabel: `${properties.length} Curated ${properties.length === 1 ? 'Property' : 'Properties'}`,
    categoryBreakdown,
  };

  // Comparison
  const comparison = buildComparisonViewModel(model, orderedItems, properties);

  // Executive Recommendations & Closing
  const toClosingItem = (p: EditorialPropertyProfileViewModel): EditorialPriorityRecommendationItem => {
    const primaryPrice =
      p.itemType === 'PROJECT'
        ? p.sourcePriceLabel
        : p.itemType === 'RESALE_LISTING'
          ? p.askingPriceLabel
          : p.monthlyRentLabel;
    return {
      sequenceNumber: p.sequenceNumber,
      title: p.title,
      categoryLabel: p.categoryBadgeLabel,
      location: p.locationLine,
      tierLabel: p.recommendationBadgeLabel,
      primaryPriceLabel: primaryPrice,
      isPriceIndicative: Boolean(p.indicativeOverride),
      advisorNote: p.advisorNotes,
    };
  };

  const priorityItems = properties
    .filter((p) => p.advisorRecommended || p.recommendationTier !== null)
    .sort((a, b) => {
      const rank = (tier: PortfolioRecommendationTier | null) =>
        tier === 'BEST_MATCH' ? 0 : tier === 'ALTERNATIVE' ? 1 : 2;
      return rank(a.recommendationTier) - rank(b.recommendationTier) || a.sequenceNumber - b.sequenceNumber;
    })
    .map(toClosingItem);

  const prioritySeqSet = new Set(priorityItems.map((i) => i.sequenceNumber));
  const additionalAdvisorNotes = properties
    .filter((p) => !prioritySeqSet.has(p.sequenceNumber) && Boolean(p.advisorNotes))
    .map(toClosingItem);

  const considerations: string[] = [];
  const overriddenProperties = properties.filter((p) => Boolean(p.indicativeOverride));
  if (overriddenProperties.length > 0) {
    considerations.push(
      'Where a property is listed as Price on Request, any advisor estimate shown is strictly indicative and should be confirmed directly prior to making an offer.'
    );
    for (const op of overriddenProperties) {
      if (op.indicativeOverride?.note) {
        considerations.push(`${op.title}: ${op.indicativeOverride.note}`);
      }
    }
  }
  if (rentalCount > 0) {
    considerations.push(
      'For rental properties, monthly rent, society maintenance, and refundable security deposit are presented separately and remain subject to final lease terms.'
    );
  }
  if (projectCount > 0) {
    considerations.push(
      'Project specifications, possession timelines, and pricing are indicative as of the preparation date and should be confirmed against current developer availability.'
    );
  }

  const nextSteps: string[] = [
    'Review the shortlisted properties and note your preferred top choices for discussion.',
    'Confirm preferred dates and times with your Great Homes advisor to schedule guided site visits.',
    'Request updated availability, detailed cost sheets, or lease term breakdowns for any shortlisted option.',
  ];

  const advisorContact: EditorialAdvisorContact = {
    name: advisorName,
    roleLabel: advisorRoleLabel,
    phone: sanitizeText(header.advisorPhone, 40),
    whatsapp: sanitizeText(header.advisorWhatsapp, 40),
    email: sanitizeText(header.advisorEmail, 120),
  };

  const hasAdvisorContactDetails = Boolean(
    advisorContact.name ||
      advisorContact.phone ||
      advisorContact.whatsapp ||
      advisorContact.email
  );

  const closing: EditorialClosingViewModel = {
    priorityItems,
    additionalAdvisorNotes,
    considerations,
    nextSteps,
    advisorContact,
    hasAdvisorContactDetails,
    brandWebsite: 'www.greathomes.co.in',
    portfolioCode,
    preparedDateLabel,
    brandLogo,
  };

  return {
    documentTitle: `Great Homes — ${portfolioTitle}`,
    portfolioCode,
    versionLabel,
    preparedDateLabel,
    brandLogo,
    cover,
    requirements,
    properties,
    includeFloorPlanPages,
    floorPlanDestinations,
    comparison,
    closing,
  };
}
