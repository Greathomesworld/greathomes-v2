import { sql } from 'drizzle-orm';
import { getDb } from '@/src/db/client';
import { isStrictTestEnvironment } from '@/src/lib/persistenceGuard';
import {
  projectRepository,
  projectConfigurationRepository,
} from '@/src/infrastructure/repositories/projectProvider';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { developerRepository } from '@/src/infrastructure/repositories/developerProvider';
import {
  isKnownTestDeveloperSlug,
} from '@/src/domain/developers/services/developerService';
import {
  isKnownTestResaleListing,
  resaleListingService,
} from '@/src/domain/projects/services/resaleService';
import {
  isKnownTestRentalListing,
  rentalListingService,
} from '@/src/domain/projects/services/rentalService';
import { visitorIntelligenceRepository } from '@/src/domain/visitorIntelligence/repositories/visitorIntelligenceRepository';
import {
  normalizeCanonicalBhk,
  normalizeCanonicalStage,
  normalizeIntentMode,
  resolvePublishedDeveloperFromCatalog,
  resolvePublishedLocationFromCatalog,
  resolvePublishedProjectFromCatalog,
  type CanonicalIntentMode,
  type CanonicalProjectStage,
} from '@/src/domain/visitorIntelligence/searchTelemetry';
import { formatBhkNumber } from '@/src/domain/projects/typology';
import { sanitizeTickerFragment } from './smartSearchTicker';

export const MIN_DISTINCT_VISITORS_PUBLIC = 5;
export const TRENDING_PRIMARY_WINDOW_DAYS = 14 as const;
export const TRENDING_SECONDARY_WINDOW_DAYS = 30 as const;
export const TRENDING_CACHE_TTL_MS = 300_000; // 5 minutes

export const TRENDING_EVENT_TYPES = [
  'SEARCH_EXECUTED',
  'FILTER_APPLIED',
  'PROJECT_VIEW',
  'LOCATION_VIEW',
  'DEVELOPER_VIEW',
] as const;

export type TrendingModeFilter = CanonicalIntentMode; // 'ALL' | 'PROJECTS' | 'BUY' | 'RENT'

export type TrendingSuggestionCategory =
  | 'BHK_LOCALITY'
  | 'LOCALITY'
  | 'STAGE_LOCALITY'
  | 'PROJECT'
  | 'DEVELOPER';

/**
 * Strictly sanitized public trending suggestion payload.
 * Never includes raw visitor counts, suppression diagnostics, raw free-text queries,
 * visitor/session/customer IDs, or GPS coordinates.
 */
export interface PublicTrendingSuggestion {
  id: string;
  label: string;
  query: string;
  mode: TrendingModeFilter;
  category: TrendingSuggestionCategory;
  entitySlug?: string;
}

export interface PublicTrendingResponse {
  items: PublicTrendingSuggestion[];
  source: 'TRENDING' | 'PUBLIC_FALLBACK';
  windowDays: 14 | 30;
  mode: TrendingModeFilter;
  generatedAt: string;
}

export type InventorySupplyStatus = 'AVAILABLE' | 'LIMITED' | 'NO_INVENTORY';

export function computeInventorySupplyStatus(inventoryCount: number): InventorySupplyStatus {
  if (!Number.isFinite(inventoryCount) || inventoryCount <= 0) return 'NO_INVENTORY';
  if (inventoryCount <= 3) return 'LIMITED';
  return 'AVAILABLE';
}

export interface AdminTrendingItem {
  id: string;
  label: string;
  query: string;
  mode: TrendingModeFilter;
  category: TrendingSuggestionCategory;
  entitySlug?: string;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
  publicEligible14d: boolean;
  publicEligible30d: boolean;
  suppressionReason: 'BELOW_THRESHOLD' | 'NO_INVENTORY' | null;
  suppressionReason14d: 'BELOW_THRESHOLD' | 'NO_INVENTORY' | null;
  suppressionReason30d: 'BELOW_THRESHOLD' | 'NO_INVENTORY' | null;
  inventoryCount: number;
  supplyStatus: InventorySupplyStatus;
}

export interface AdminPopularLocalityInsight {
  locationId: string;
  locationName: string;
  locationSlug: string;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
  projectCount: number;
  resaleCount: number;
  rentalCount: number;
  totalInventoryCount: number;
  supplyStatus: InventorySupplyStatus;
  publicEligible14d: boolean;
  publicEligible30d: boolean;
}

export interface AdminBhkLocalityDemandInsight {
  bhk: number;
  bhkLabel: string;
  locationId: string;
  locationName: string;
  locationSlug: string;
  mode: TrendingModeFilter;
  label: string;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
  inventoryCount: number;
  supplyStatus: InventorySupplyStatus;
  publicEligible14d: boolean;
  publicEligible30d: boolean;
}

export interface AdminBuyVsRentDemandInsight {
  mode: 'PROJECTS' | 'BUY' | 'RENT' | 'ALL';
  label: string;
  distinctVisitors14d: number;
  share14dPct: number;
  distinctVisitors30d: number;
  share30dPct: number;
  availableInventoryCount: number;
  inventoryUnitLabel: string;
  inventoryDetailNote: string | null;
  supplyStatus: InventorySupplyStatus;
}

export interface AdminPopularProjectInsight {
  projectId: string;
  projectName: string;
  projectSlug: string;
  locationName: string | null;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
  supplyStatus: InventorySupplyStatus;
  publicEligible14d: boolean;
  publicEligible30d: boolean;
}

export interface AdminPopularDeveloperInsight {
  developerId: string;
  developerName: string;
  developerSlug: string;
  publishedProjectCount: number;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
  supplyStatus: InventorySupplyStatus;
  publicEligible14d: boolean;
  publicEligible30d: boolean;
}

export interface AdminTrendingInsightsReport {
  generatedAt: string;
  minDistinctVisitorsThreshold: number;
  windows: {
    primaryDays: 14;
    secondaryDays: 30;
  };
  summary: {
    eligiblePublic14d: number;
    eligiblePublic30d: number;
    suppressedLowVolume14d: number;
    suppressedLowVolume30d: number;
    totalCanonicalBuckets30d: number;
    activePublishedProjectCount: number;
    activeResaleInventoryCount: number;
    activeRentalInventoryCount: number;
  };
  trendingSearches14d: AdminTrendingItem[];
  trendingSearches30d: AdminTrendingItem[];
  popularLocalities: AdminPopularLocalityInsight[];
  bhkLocalityDemand: AdminBhkLocalityDemandInsight[];
  buyVsRentDemand: AdminBuyVsRentDemandInsight[];
  popularProjects: AdminPopularProjectInsight[];
  popularDevelopers: AdminPopularDeveloperInsight[];
  /** Admin-only low-volume aggregate diagnostics (< 5 distinct visitors in 14d). Never exposed publicly. */
  suppressedLowVolume14d: AdminTrendingItem[];
  /** Admin-only low-volume aggregate diagnostics (< 5 distinct visitors in 30d). Never exposed publicly. */
  suppressedLowVolume30d: AdminTrendingItem[];
  /** Backward-compatible alias for suppressedLowVolume30d. Never exposed publicly. */
  suppressedLowVolume: AdminTrendingItem[];
}

export interface PublishedInventorySnapshot {
  locations: Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      featured: boolean;
      projectCount: number;
      resaleCount: number;
      rentalCount: number;
      stageCounts: Map<CanonicalProjectStage, number>;
      projectBhkCounts: Map<string, number>;
      resaleBhkCounts: Map<string, number>;
      rentalBhkCounts: Map<string, number>;
    }
  >;
  projects: Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      locationId: string | null;
      locationName: string | null;
      developerId: string | null;
      status: string | null;
      featured: boolean;
      bhks: Set<string>;
    }
  >;
  developers: Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      publishedProjectCount: number;
    }
  >;
  totals: {
    projects: number;
    resale: number;
    rental: number;
  };
}

export interface RawAggregatedBucketRow {
  bucketType: 'BHK_LOCALITY' | 'STAGE_LOCALITY' | 'LOCALITY' | 'PROJECT' | 'DEVELOPER' | 'INTENT_DEMAND';
  locationId: string | null;
  projectId: string | null;
  developerId: string | null;
  bhk: string | null;
  stage: string | null;
  mode: TrendingModeFilter;
  distinctVisitors14d: number;
  distinctVisitors30d: number;
}

interface InternalTrendingSnapshot {
  generatedAt: string;
  inventory: PublishedInventorySnapshot;
  allCanonicalItems: AdminTrendingItem[];
  publicEligible14d: AdminTrendingItem[];
  publicEligible30d: AdminTrendingItem[];
  suppressedLowVolume14d: AdminTrendingItem[];
  suppressedLowVolume30d: AdminTrendingItem[];
  suppressedLowVolume: AdminTrendingItem[];
  popularLocalities: AdminPopularLocalityInsight[];
  bhkLocalityDemand: AdminBhkLocalityDemandInsight[];
  buyVsRentDemand: AdminBuyVsRentDemandInsight[];
  popularProjects: AdminPopularProjectInsight[];
  popularDevelopers: AdminPopularDeveloperInsight[];
  publicFallbacks: PublicTrendingSuggestion[];
}

const EXCLUDED_ADMIN_LOCATION_TYPES = new Set(['STATE', 'CITY', 'DISTRICT']);

const STAGE_LABEL_MAP: Partial<Record<CanonicalProjectStage, string>> = {
  READY_TO_MOVE: 'Ready to move',
  NEW_LAUNCH: 'New launch',
  UNDER_CONSTRUCTION: 'Under construction',
  UPCOMING: 'Upcoming',
};

const CATEGORY_RANK_WEIGHT: Record<TrendingSuggestionCategory, number> = {
  BHK_LOCALITY: 5,
  LOCALITY: 4,
  STAGE_LOCALITY: 3,
  PROJECT: 2,
  DEVELOPER: 1,
};

let cachedSnapshot: { data: InternalTrendingSnapshot; expiresAt: number } | null = null;
let inFlightSnapshotPromise: Promise<InternalTrendingSnapshot> | null = null;
let testSnapshotLoaderOverride: (() => Promise<InternalTrendingSnapshot>) | null = null;

export function clearTrendingSearchCacheForTesting(): void {
  cachedSnapshot = null;
  inFlightSnapshotPromise = null;
  testSnapshotLoaderOverride = null;
}

export function setTrendingSnapshotLoaderForTesting(
  loader: (() => Promise<InternalTrendingSnapshot>) | null
): void {
  if (!isStrictTestEnvironment()) return;
  testSnapshotLoaderOverride = loader;
  cachedSnapshot = null;
  inFlightSnapshotPromise = null;
}

function normalizeBhkKey(raw: unknown): string | null {
  const num = normalizeCanonicalBhk(raw);
  if (num === null) return null;
  return formatBhkNumber(num);
}

function toSafeLabel(raw: string, maxLen = 44): string | null {
  return sanitizeTickerFragment(raw, maxLen);
}

function sortAdminItems(a: AdminTrendingItem, b: AdminTrendingItem, primaryWindow: 14 | 30): number {
  const primaryDiff =
    primaryWindow === 14
      ? b.distinctVisitors14d - a.distinctVisitors14d
      : b.distinctVisitors30d - a.distinctVisitors30d;
  if (primaryDiff !== 0) return primaryDiff;

  const secondaryDiff =
    primaryWindow === 14
      ? b.distinctVisitors30d - a.distinctVisitors30d
      : b.distinctVisitors14d - a.distinctVisitors14d;
  if (secondaryDiff !== 0) return secondaryDiff;

  const weightDiff = CATEGORY_RANK_WEIGHT[b.category] - CATEGORY_RANK_WEIGHT[a.category];
  if (weightDiff !== 0) return weightDiff;

  return a.label.localeCompare(b.label);
}

function toPublicTrendingItem(item: AdminTrendingItem): PublicTrendingSuggestion {
  const out: PublicTrendingSuggestion = {
    id: item.id,
    label: item.label,
    query: item.query,
    mode: item.mode,
    category: item.category,
  };
  if (item.entitySlug) {
    out.entitySlug = item.entitySlug;
  }
  return out;
}

/**
 * Builds verified published-inventory fallback suggestions when live trending volume
 * is below the privacy threshold (5 distinct visitors) or unavailable.
 */
export function buildSafePublicInventoryFallback(
  inventory: PublishedInventorySnapshot,
  mode: TrendingModeFilter = 'ALL',
  limit = 6
): PublicTrendingSuggestion[] {
  const results: PublicTrendingSuggestion[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: PublicTrendingSuggestion) => {
    if (results.length >= limit) return;
    const key = item.query.toLowerCase().trim();
    if (!key || seen.has(key)) return;
    const safeLabel = toSafeLabel(item.label);
    const safeQuery = toSafeLabel(item.query);
    if (!safeLabel || !safeQuery) return;
    seen.add(key);
    results.push({ ...item, label: safeLabel, query: safeQuery });
  };

  const sortedLocations = Array.from(inventory.locations.values()).sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const scoreA =
      mode === 'RENT'
        ? a.rentalCount
        : mode === 'BUY'
          ? a.resaleCount + a.projectCount
          : a.projectCount + a.resaleCount + a.rentalCount;
    const scoreB =
      mode === 'RENT'
        ? b.rentalCount
        : mode === 'BUY'
          ? b.resaleCount + b.projectCount
          : b.projectCount + b.resaleCount + b.rentalCount;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.name.localeCompare(b.name);
  });

  const sortedProjects = Array.from(inventory.projects.values()).sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  // 1. Mode-aware BHK + Locality from verified live inventory
  for (const loc of sortedLocations) {
    if (results.length >= limit) break;
    if (mode === 'RENT') {
      if (loc.rentalCount <= 0) continue;
      const topBhk = Array.from(loc.rentalBhkCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (topBhk) {
        pushUnique({
          id: `fallback:rent:${loc.slug}:${topBhk}bhk`,
          label: `${topBhk} BHK flats for rent in ${loc.name}`,
          query: `${topBhk} BHK for rent in ${loc.name}`,
          mode: 'RENT',
          category: 'BHK_LOCALITY',
          entitySlug: loc.slug,
        });
      } else {
        pushUnique({
          id: `fallback:rent:${loc.slug}`,
          label: `Rentals in ${loc.name}`,
          query: `Rentals in ${loc.name}`,
          mode: 'RENT',
          category: 'LOCALITY',
          entitySlug: loc.slug,
        });
      }
      continue;
    }

    if (mode === 'BUY') {
      if (loc.resaleCount > 0) {
        const topBhk = Array.from(loc.resaleBhkCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
        if (topBhk) {
          pushUnique({
            id: `fallback:buy:${loc.slug}:${topBhk}bhk`,
            label: `${topBhk} BHK resale flats in ${loc.name}`,
            query: `${topBhk} BHK resale in ${loc.name}`,
            mode: 'BUY',
            category: 'BHK_LOCALITY',
            entitySlug: loc.slug,
          });
          continue;
        }
      }
      if (loc.projectCount > 0) {
        pushUnique({
          id: `fallback:buy:${loc.slug}`,
          label: `Flats in ${loc.name}`,
          query: `Flats in ${loc.name}`,
          mode: 'BUY',
          category: 'LOCALITY',
          entitySlug: loc.slug,
        });
      }
      continue;
    }

    // ALL or PROJECTS
    if (loc.projectCount > 0) {
      const topBhk = Array.from(loc.projectBhkCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (topBhk) {
        pushUnique({
          id: `fallback:bhk:${loc.slug}:${topBhk}bhk`,
          label: `${topBhk} BHK flats in ${loc.name}`,
          query: `${topBhk} BHK in ${loc.name}`,
          mode: mode === 'PROJECTS' ? 'PROJECTS' : 'ALL',
          category: 'BHK_LOCALITY',
          entitySlug: loc.slug,
        });
      }
      pushUnique({
        id: `fallback:loc:${loc.slug}`,
        label: `Projects in ${loc.name}`,
        query: `Projects in ${loc.name}`,
        mode: 'PROJECTS',
        category: 'LOCALITY',
        entitySlug: loc.slug,
      });
    }
  }

  // 2. Featured published projects (for ALL / PROJECTS / BUY)
  if (mode !== 'RENT') {
    for (const proj of sortedProjects.slice(0, 3)) {
      if (results.length >= limit) break;
      pushUnique({
        id: `fallback:project:${proj.slug}`,
        label: proj.locationName ? `${proj.name}, ${proj.locationName}` : proj.name,
        query: proj.name,
        mode: 'PROJECTS',
        category: 'PROJECT',
        entitySlug: proj.slug,
      });
    }
  }

  // 3. Verified rental sample for ALL mode (only if live rental inventory actually exists!)
  if (mode === 'ALL' && results.length < limit) {
    const rentalLoc = sortedLocations.find((l) => l.rentalCount > 0);
    if (rentalLoc) {
      const topBhk = Array.from(rentalLoc.rentalBhkCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      pushUnique({
        id: `fallback:rent:${rentalLoc.slug}:${topBhk || 'any'}`,
        label: topBhk
          ? `${topBhk} BHK flats for rent in ${rentalLoc.name}`
          : `Rentals in ${rentalLoc.name}`,
        query: topBhk
          ? `${topBhk} BHK for rent in ${rentalLoc.name}`
          : `Rentals in ${rentalLoc.name}`,
        mode: 'RENT',
        category: topBhk ? 'BHK_LOCALITY' : 'LOCALITY',
        entitySlug: rentalLoc.slug,
      });
    }
  }

  // 4. Ready to move stage in top location with verified RTM projects
  if (mode !== 'RENT' && results.length < limit) {
    const rtmLoc = sortedLocations.find((l) => (l.stageCounts.get('READY_TO_MOVE') || 0) > 0);
    if (rtmLoc) {
      pushUnique({
        id: `fallback:stage:rtm:${rtmLoc.slug}`,
        label: `Ready to move in ${rtmLoc.name}`,
        query: `Ready to move in ${rtmLoc.name}`,
        mode: 'PROJECTS',
        category: 'STAGE_LOCALITY',
        entitySlug: rtmLoc.slug,
      });
    }
  }

  return results.slice(0, limit);
}

/**
 * Pure canonical evaluator that validates SQL-aggregated (or test-aggregated)
 * distinct-visitor counts against live published inventory and builds both
 * public-eligible and admin-diagnostic datasets.
 */
export function buildTrendingSnapshotFromBuckets(
  buckets: RawAggregatedBucketRow[],
  inventory: PublishedInventorySnapshot,
  generatedAt: string = new Date().toISOString()
): InternalTrendingSnapshot {
  const canonicalItemsMap = new Map<string, AdminTrendingItem>();

  const computeWindowSuppression = (
    inventoryCount: number,
    distinctVisitors: number
  ): 'BELOW_THRESHOLD' | 'NO_INVENTORY' | null =>
    inventoryCount <= 0
      ? 'NO_INVENTORY'
      : distinctVisitors < MIN_DISTINCT_VISITORS_PUBLIC
        ? 'BELOW_THRESHOLD'
        : null;

  const upsertCanonicalItem = (item: AdminTrendingItem) => {
    const existing = canonicalItemsMap.get(item.id);
    if (!existing) {
      canonicalItemsMap.set(item.id, item);
      return;
    }
    // Keep the highest distinct visitor count if duplicate template keys collide
    if (item.distinctVisitors14d > existing.distinctVisitors14d) {
      existing.distinctVisitors14d = item.distinctVisitors14d;
    }
    if (item.distinctVisitors30d > existing.distinctVisitors30d) {
      existing.distinctVisitors30d = item.distinctVisitors30d;
    }
    existing.publicEligible14d =
      existing.inventoryCount > 0 && existing.distinctVisitors14d >= MIN_DISTINCT_VISITORS_PUBLIC;
    existing.publicEligible30d =
      existing.inventoryCount > 0 && existing.distinctVisitors30d >= MIN_DISTINCT_VISITORS_PUBLIC;
    existing.suppressionReason14d = computeWindowSuppression(
      existing.inventoryCount,
      existing.distinctVisitors14d
    );
    existing.suppressionReason30d = computeWindowSuppression(
      existing.inventoryCount,
      existing.distinctVisitors30d
    );
    existing.suppressionReason = existing.suppressionReason30d;
    existing.supplyStatus = computeInventorySupplyStatus(existing.inventoryCount);
  };

  const localityStats = new Map<
    string,
    { distinctVisitors14d: number; distinctVisitors30d: number; hasAllRow: boolean }
  >();
  const bhkLocalityDemand: AdminBhkLocalityDemandInsight[] = [];
  const projectDemand: AdminPopularProjectInsight[] = [];
  const developerDemand: AdminPopularDeveloperInsight[] = [];
  const intentDemandCounts = new Map<
    'PROJECTS' | 'BUY' | 'RENT' | 'ALL',
    { v14: number; v30: number }
  >();

  for (const row of buckets) {
    const v14 = Math.max(0, Math.floor(Number(row.distinctVisitors14d) || 0));
    const v30 = Math.max(v14, Math.floor(Number(row.distinctVisitors30d) || 0));
    if (v30 <= 0) continue;

    if (row.bucketType === 'INTENT_DEMAND') {
      const m = row.mode;
      const prev = intentDemandCounts.get(m) || { v14: 0, v30: 0 };
      intentDemandCounts.set(m, {
        v14: Math.max(prev.v14, v14),
        v30: Math.max(prev.v30, v30),
      });
      continue;
    }

    if (row.bucketType === 'BHK_LOCALITY' && row.locationId && row.bhk) {
      const loc = inventory.locations.get(row.locationId);
      const bhkKey = normalizeBhkKey(row.bhk);
      const bhkNum = normalizeCanonicalBhk(row.bhk);
      if (!loc || !bhkKey || bhkNum === null) continue;

      let inventoryCount = 0;
      let label = '';
      let query = '';
      let canonicalMode: TrendingModeFilter = row.mode;

      if (row.mode === 'RENT') {
        inventoryCount = loc.rentalBhkCounts.get(bhkKey) || 0;
        label = `${bhkKey} BHK flats for rent in ${loc.name}`;
        query = `${bhkKey} BHK for rent in ${loc.name}`;
        canonicalMode = 'RENT';
      } else if (row.mode === 'BUY') {
        const resaleCount = loc.resaleBhkCounts.get(bhkKey) || 0;
        const projCount = loc.projectBhkCounts.get(bhkKey) || 0;
        if (resaleCount > 0) {
          inventoryCount = resaleCount;
          label = `${bhkKey} BHK resale flats in ${loc.name}`;
          query = `${bhkKey} BHK resale in ${loc.name}`;
          canonicalMode = 'BUY';
        } else {
          inventoryCount = projCount;
          label = `${bhkKey} BHK flats in ${loc.name}`;
          query = `${bhkKey} BHK in ${loc.name}`;
          canonicalMode = 'BUY';
        }
      } else {
        inventoryCount =
          (loc.projectBhkCounts.get(bhkKey) || 0) + (loc.resaleBhkCounts.get(bhkKey) || 0);
        label = `${bhkKey} BHK flats in ${loc.name}`;
        query = `${bhkKey} BHK in ${loc.name}`;
        canonicalMode = row.mode === 'PROJECTS' ? 'PROJECTS' : 'ALL';
      }

      const safeLabel = toSafeLabel(label);
      const safeQuery = toSafeLabel(query);
      if (!safeLabel || !safeQuery) continue;

      const publicEligible14d = inventoryCount > 0 && v14 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const publicEligible30d = inventoryCount > 0 && v30 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const suppressionReason14d = computeWindowSuppression(inventoryCount, v14);
      const suppressionReason30d = computeWindowSuppression(inventoryCount, v30);
      const supplyStatus = computeInventorySupplyStatus(inventoryCount);

      upsertCanonicalItem({
        id: `trend:bhk-loc:${canonicalMode.toLowerCase()}:${loc.slug}:${bhkKey}`,
        label: safeLabel,
        query: safeQuery,
        mode: canonicalMode,
        category: 'BHK_LOCALITY',
        entitySlug: loc.slug,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        publicEligible14d,
        publicEligible30d,
        suppressionReason: suppressionReason30d,
        suppressionReason14d,
        suppressionReason30d,
        inventoryCount,
        supplyStatus,
      });

      bhkLocalityDemand.push({
        bhk: bhkNum,
        bhkLabel: `${bhkKey} BHK`,
        locationId: loc.id,
        locationName: loc.name,
        locationSlug: loc.slug,
        mode: canonicalMode,
        label: safeLabel,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        inventoryCount,
        supplyStatus,
        publicEligible14d,
        publicEligible30d,
      });
      continue;
    }

    if (row.bucketType === 'STAGE_LOCALITY' && row.locationId && row.stage) {
      const loc = inventory.locations.get(row.locationId);
      const stage = normalizeCanonicalStage(row.stage);
      if (!loc || !stage) continue;
      const stagePrefix = STAGE_LABEL_MAP[stage];
      if (!stagePrefix) continue;

      const inventoryCount = loc.stageCounts.get(stage) || 0;
      const label = `${stagePrefix} in ${loc.name}`;
      const safeLabel = toSafeLabel(label);
      if (!safeLabel) continue;

      const publicEligible14d = inventoryCount > 0 && v14 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const publicEligible30d = inventoryCount > 0 && v30 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const suppressionReason14d = computeWindowSuppression(inventoryCount, v14);
      const suppressionReason30d = computeWindowSuppression(inventoryCount, v30);

      upsertCanonicalItem({
        id: `trend:stage-loc:${stage.toLowerCase()}:${loc.slug}`,
        label: safeLabel,
        query: safeLabel,
        mode: 'PROJECTS',
        category: 'STAGE_LOCALITY',
        entitySlug: loc.slug,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        publicEligible14d,
        publicEligible30d,
        suppressionReason: suppressionReason30d,
        suppressionReason14d,
        suppressionReason30d,
        inventoryCount,
        supplyStatus: computeInventorySupplyStatus(inventoryCount),
      });
      continue;
    }

    if (row.bucketType === 'LOCALITY' && row.locationId) {
      const loc = inventory.locations.get(row.locationId);
      if (!loc) continue;

      // Track overall locality popularity: prefer authoritative ALL-mode DISTINCT visitor count,
      // otherwise fall back to max across per-mode rows to avoid double counting the same visitor.
      const prevLoc = localityStats.get(loc.id) || {
        distinctVisitors14d: 0,
        distinctVisitors30d: 0,
        hasAllRow: false,
      };
      if (row.mode === 'ALL') {
        localityStats.set(loc.id, {
          distinctVisitors14d: v14,
          distinctVisitors30d: v30,
          hasAllRow: true,
        });
      } else if (!prevLoc.hasAllRow) {
        localityStats.set(loc.id, {
          distinctVisitors14d: Math.max(prevLoc.distinctVisitors14d, v14),
          distinctVisitors30d: Math.max(prevLoc.distinctVisitors30d, v30),
          hasAllRow: false,
        });
      }

      let inventoryCount = 0;
      let label = '';
      let query = '';
      let canonicalMode: TrendingModeFilter = row.mode;

      if (row.mode === 'RENT') {
        inventoryCount = loc.rentalCount;
        label = `Rentals in ${loc.name}`;
        query = `Rentals in ${loc.name}`;
        canonicalMode = 'RENT';
      } else if (row.mode === 'BUY') {
        inventoryCount = loc.resaleCount > 0 ? loc.resaleCount : loc.projectCount;
        label = loc.resaleCount > 0 ? `Resale homes in ${loc.name}` : `Flats in ${loc.name}`;
        query = label;
        canonicalMode = 'BUY';
      } else {
        inventoryCount = loc.projectCount > 0 ? loc.projectCount : loc.resaleCount + loc.rentalCount;
        label = loc.projectCount > 0 ? `Projects in ${loc.name}` : `Homes in ${loc.name}`;
        query = label;
        canonicalMode = loc.projectCount > 0 ? 'PROJECTS' : 'ALL';
      }

      const safeLabel = toSafeLabel(label);
      const safeQuery = toSafeLabel(query);
      if (!safeLabel || !safeQuery) continue;

      const publicEligible14d = inventoryCount > 0 && v14 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const publicEligible30d = inventoryCount > 0 && v30 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const suppressionReason14d = computeWindowSuppression(inventoryCount, v14);
      const suppressionReason30d = computeWindowSuppression(inventoryCount, v30);

      upsertCanonicalItem({
        id: `trend:loc:${canonicalMode.toLowerCase()}:${loc.slug}`,
        label: safeLabel,
        query: safeQuery,
        mode: canonicalMode,
        category: 'LOCALITY',
        entitySlug: loc.slug,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        publicEligible14d,
        publicEligible30d,
        suppressionReason: suppressionReason30d,
        suppressionReason14d,
        suppressionReason30d,
        inventoryCount,
        supplyStatus: computeInventorySupplyStatus(inventoryCount),
      });
      continue;
    }

    if (row.bucketType === 'PROJECT' && row.projectId) {
      const proj = inventory.projects.get(row.projectId);
      if (!proj) continue;

      const label = proj.locationName ? `${proj.name}, ${proj.locationName}` : proj.name;
      const safeLabel = toSafeLabel(label);
      const safeQuery = toSafeLabel(proj.name);
      if (!safeLabel || !safeQuery) continue;

      const publicEligible14d = v14 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const publicEligible30d = v30 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const suppressionReason14d = computeWindowSuppression(1, v14);
      const suppressionReason30d = computeWindowSuppression(1, v30);

      upsertCanonicalItem({
        id: `trend:project:${proj.slug}`,
        label: safeLabel,
        query: safeQuery,
        mode: 'PROJECTS',
        category: 'PROJECT',
        entitySlug: proj.slug,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        publicEligible14d,
        publicEligible30d,
        suppressionReason: suppressionReason30d,
        suppressionReason14d,
        suppressionReason30d,
        inventoryCount: 1,
        supplyStatus: 'AVAILABLE',
      });

      projectDemand.push({
        projectId: proj.id,
        projectName: proj.name,
        projectSlug: proj.slug,
        locationName: proj.locationName,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        supplyStatus: 'AVAILABLE',
        publicEligible14d,
        publicEligible30d,
      });
      continue;
    }

    if (row.bucketType === 'DEVELOPER' && row.developerId) {
      const dev = inventory.developers.get(row.developerId);
      if (!dev || dev.publishedProjectCount <= 0) continue;

      const label = `Projects by ${dev.name}`;
      const safeLabel = toSafeLabel(label);
      if (!safeLabel) continue;

      const publicEligible14d = v14 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const publicEligible30d = v30 >= MIN_DISTINCT_VISITORS_PUBLIC;
      const suppressionReason14d = computeWindowSuppression(dev.publishedProjectCount, v14);
      const suppressionReason30d = computeWindowSuppression(dev.publishedProjectCount, v30);
      const supplyStatus = computeInventorySupplyStatus(dev.publishedProjectCount);

      upsertCanonicalItem({
        id: `trend:dev:${dev.slug}`,
        label: safeLabel,
        query: safeLabel,
        mode: 'PROJECTS',
        category: 'DEVELOPER',
        entitySlug: dev.slug,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        publicEligible14d,
        publicEligible30d,
        suppressionReason: suppressionReason30d,
        suppressionReason14d,
        suppressionReason30d,
        inventoryCount: dev.publishedProjectCount,
        supplyStatus,
      });

      developerDemand.push({
        developerId: dev.id,
        developerName: dev.name,
        developerSlug: dev.slug,
        publishedProjectCount: dev.publishedProjectCount,
        distinctVisitors14d: v14,
        distinctVisitors30d: v30,
        supplyStatus,
        publicEligible14d,
        publicEligible30d,
      });
    }
  }

  const allCanonicalItems = Array.from(canonicalItemsMap.values());

  const publicEligible14d = allCanonicalItems
    .filter(
      (item) =>
        item.inventoryCount > 0 &&
        item.publicEligible14d &&
        item.distinctVisitors14d >= MIN_DISTINCT_VISITORS_PUBLIC
    )
    .sort((a, b) => sortAdminItems(a, b, 14));

  const publicEligible30d = allCanonicalItems
    .filter(
      (item) =>
        item.inventoryCount > 0 &&
        item.publicEligible30d &&
        item.distinctVisitors30d >= MIN_DISTINCT_VISITORS_PUBLIC
    )
    .sort((a, b) => sortAdminItems(a, b, 30));

  const suppressedLowVolume14d = allCanonicalItems
    .filter(
      (item) =>
        item.inventoryCount > 0 &&
        !item.publicEligible14d &&
        item.distinctVisitors14d > 0 &&
        item.distinctVisitors14d < MIN_DISTINCT_VISITORS_PUBLIC
    )
    .sort((a, b) => sortAdminItems(a, b, 14));

  const suppressedLowVolume30d = allCanonicalItems
    .filter(
      (item) =>
        item.inventoryCount > 0 &&
        !item.publicEligible30d &&
        item.distinctVisitors30d > 0 &&
        item.distinctVisitors30d < MIN_DISTINCT_VISITORS_PUBLIC
    )
    .sort((a, b) => sortAdminItems(a, b, 30));

  const suppressedLowVolume = suppressedLowVolume30d;

  const popularLocalities: AdminPopularLocalityInsight[] = Array.from(localityStats.entries())
    .map(([locId, stats]) => {
      const loc = inventory.locations.get(locId)!;
      const totalInv = loc.projectCount + loc.resaleCount + loc.rentalCount;
      return {
        locationId: loc.id,
        locationName: loc.name,
        locationSlug: loc.slug,
        distinctVisitors14d: stats.distinctVisitors14d,
        distinctVisitors30d: stats.distinctVisitors30d,
        projectCount: loc.projectCount,
        resaleCount: loc.resaleCount,
        rentalCount: loc.rentalCount,
        totalInventoryCount: totalInv,
        supplyStatus: computeInventorySupplyStatus(totalInv),
        publicEligible14d:
          totalInv > 0 && stats.distinctVisitors14d >= MIN_DISTINCT_VISITORS_PUBLIC,
        publicEligible30d:
          totalInv > 0 && stats.distinctVisitors30d >= MIN_DISTINCT_VISITORS_PUBLIC,
      };
    })
    .sort(
      (a, b) =>
        b.distinctVisitors14d - a.distinctVisitors14d ||
        b.distinctVisitors30d - a.distinctVisitors30d ||
        a.locationName.localeCompare(b.locationName)
    );

  bhkLocalityDemand.sort(
    (a, b) =>
      b.distinctVisitors14d - a.distinctVisitors14d ||
      b.distinctVisitors30d - a.distinctVisitors30d ||
      a.label.localeCompare(b.label)
  );

  projectDemand.sort(
    (a, b) =>
      b.distinctVisitors14d - a.distinctVisitors14d ||
      b.distinctVisitors30d - a.distinctVisitors30d ||
      a.projectName.localeCompare(b.projectName)
  );

  developerDemand.sort(
    (a, b) =>
      b.distinctVisitors14d - a.distinctVisitors14d ||
      b.distinctVisitors30d - a.distinctVisitors30d ||
      a.developerName.localeCompare(b.developerName)
  );

  const intentModes: Array<{ mode: 'PROJECTS' | 'BUY' | 'RENT' | 'ALL'; label: string }> = [
    { mode: 'PROJECTS', label: 'New Projects' },
    { mode: 'BUY', label: 'Buy & Resale' },
    { mode: 'RENT', label: 'Rentals' },
    { mode: 'ALL', label: 'All Residential' },
  ];
  const totalIntent14 = intentModes.reduce(
    (sum, m) => sum + (intentDemandCounts.get(m.mode)?.v14 || 0),
    0
  );
  const totalIntent30 = intentModes.reduce(
    (sum, m) => sum + (intentDemandCounts.get(m.mode)?.v30 || 0),
    0
  );
  const buyVsRentDemand: AdminBuyVsRentDemandInsight[] = intentModes.map(({ mode, label }) => {
    const v14 = intentDemandCounts.get(mode)?.v14 || 0;
    const v30 = intentDemandCounts.get(mode)?.v30 || 0;

    let availableInventoryCount = 0;
    let inventoryUnitLabel = '';
    let inventoryDetailNote: string | null = null;

    if (mode === 'PROJECTS') {
      availableInventoryCount = inventory.totals.projects;
      inventoryUnitLabel =
        availableInventoryCount === 1 ? 'published project' : 'published projects';
    } else if (mode === 'BUY') {
      availableInventoryCount = inventory.totals.resale;
      inventoryUnitLabel =
        availableInventoryCount === 1 ? 'verified resale listing' : 'verified resale listings';
      if (inventory.totals.projects > 0) {
        inventoryDetailNote = `+ ${inventory.totals.projects} published ${
          inventory.totals.projects === 1 ? 'project' : 'projects'
        }`;
      }
    } else if (mode === 'RENT') {
      availableInventoryCount = inventory.totals.rental;
      inventoryUnitLabel =
        availableInventoryCount === 1 ? 'verified rental listing' : 'verified rental listings';
    } else {
      availableInventoryCount =
        inventory.totals.projects + inventory.totals.resale + inventory.totals.rental;
      inventoryUnitLabel = 'published projects & verified listings';
    }

    return {
      mode,
      label,
      distinctVisitors14d: v14,
      share14dPct: totalIntent14 > 0 ? Math.round((v14 / totalIntent14) * 100) : 0,
      distinctVisitors30d: v30,
      share30dPct: totalIntent30 > 0 ? Math.round((v30 / totalIntent30) * 100) : 0,
      availableInventoryCount,
      inventoryUnitLabel,
      inventoryDetailNote,
      supplyStatus: computeInventorySupplyStatus(availableInventoryCount),
    };
  });

  return {
    generatedAt,
    inventory,
    allCanonicalItems,
    publicEligible14d,
    publicEligible30d,
    suppressedLowVolume14d,
    suppressedLowVolume30d,
    suppressedLowVolume,
    popularLocalities,
    bhkLocalityDemand,
    buyVsRentDemand,
    popularProjects: projectDemand,
    popularDevelopers: developerDemand,
    publicFallbacks: buildSafePublicInventoryFallback(inventory, 'ALL', 8),
  };
}

/**
 * Loads live published inventory snapshot directly from PostgreSQL (or repositories in strict test mode).
 */
async function loadPublishedInventorySnapshot(): Promise<PublishedInventorySnapshot> {
  const db = getDb();
  if (db) {
    const [locRes, devRes, projRes, cfgRes, resaleRes, rentalRes] = await Promise.all([
      db.execute(sql`
        SELECT id::text AS id, slug, name, type, COALESCE(featured, false) AS featured
        FROM locations
        WHERE status = 'PUBLISHED'
          AND UPPER(COALESCE(type::text, '')) NOT IN ('STATE', 'CITY', 'DISTRICT')
      `),
      db.execute(sql`
        SELECT id::text AS id, slug, name
        FROM developers
        WHERE status = 'PUBLISHED'
      `),
      db.execute(sql`
        SELECT
          id::text AS id,
          slug,
          name,
          location_id::text AS location_id,
          developer_id::text AS developer_id,
          status,
          COALESCE(featured, false) AS featured
        FROM projects
        WHERE lifecycle_status = 'PUBLISHED'
          AND is_published = true
          AND COALESCE(status::text, '') <> 'SOLD_OUT'
      `),
      db.execute(sql`
        SELECT
          pc.project_id::text AS project_id,
          pc.bedroom_count::text AS bedroom_count
        FROM project_configurations pc
        INNER JOIN projects p ON p.id = pc.project_id
        WHERE p.lifecycle_status = 'PUBLISHED'
          AND p.is_published = true
          AND COALESCE(p.status::text, '') <> 'SOLD_OUT'
          AND pc.bedroom_count IS NOT NULL
          AND pc.bedroom_count > 0
      `),
      db.execute(sql`
        SELECT
          rl.id,
          rl.slug,
          COALESCE(rl.location_id::text, p.location_id::text) AS location_id,
          rl.project_id::text AS project_id,
          rl.bedroom_count
        FROM resale_listings rl
        LEFT JOIN projects p ON p.id = rl.project_id
        WHERE rl.lifecycle_status = 'PUBLISHED'
          AND rl.verification_status = 'VERIFIED'
      `),
      db.execute(sql`
        SELECT
          rl.id,
          rl.slug,
          COALESCE(rl.location_id::text, p.location_id::text) AS location_id,
          rl.project_id::text AS project_id,
          rl.bedroom_count
        FROM rental_listings rl
        LEFT JOIN projects p ON p.id = rl.project_id
        WHERE rl.lifecycle_status = 'PUBLISHED'
          AND rl.verification_status = 'VERIFIED'
      `),
    ]);

    return assembleInventorySnapshot({
      locations: locRes.rows as any[],
      developers: devRes.rows as any[],
      projects: projRes.rows as any[],
      configurations: cfgRes.rows as any[],
      resales: resaleRes.rows as any[],
      rentals: rentalRes.rows as any[],
    });
  }

  // Strict test in-memory repository fallback
  const [allLocations, allDevelopers, allProjects, publicResales, publicRentals] = await Promise.all([
    locationRepository.findAll().catch(() => []),
    developerRepository.list({ status: 'PUBLISHED' }).catch(() => []),
    projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true }).catch(() => []),
    resaleListingService
      .listPublicListings({ verificationStatus: 'VERIFIED', onlyEligiblePublic: true })
      .catch(() => []),
    rentalListingService
      .listPublicListings({ verificationStatus: 'VERIFIED', onlyEligiblePublic: true })
      .catch(() => []),
  ]);

  const activeProjects = allProjects.filter(
    (p: any) =>
      (p.lifecycleStatus ? p.lifecycleStatus === 'PUBLISHED' : p.isPublished === true) &&
      p.isPublished !== false &&
      p.status !== 'SOLD_OUT'
  );
  const projectIds = activeProjects.map((p: any) => p.id);
  const allConfigs =
    projectIds.length > 0 && typeof projectConfigurationRepository.findByProjectIds === 'function'
      ? await projectConfigurationRepository.findByProjectIds(projectIds).catch(() => [])
      : [];

  return assembleInventorySnapshot({
    locations: allLocations
      .filter(
        (l: any) =>
          (!l.status || l.status === 'PUBLISHED') &&
          !EXCLUDED_ADMIN_LOCATION_TYPES.has(String(l.type || '').toUpperCase())
      )
      .map((l: any) => ({
        id: l.id,
        slug: l.slug,
        name: l.name,
        featured: Boolean(l.featured),
      })),
    developers: allDevelopers
      .filter((d: any) => d.status === 'PUBLISHED')
      .map((d: any) => ({ id: d.id, slug: d.slug, name: d.name })),
    projects: activeProjects.map((p: any) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      location_id: p.locationId ?? null,
      developer_id: p.developerId ?? null,
      status: p.status ?? null,
      featured: Boolean(p.featured),
    })),
    configurations: allConfigs.map((c: any) => ({
      project_id: c.projectId,
      bedroom_count: c.bedroomCount ?? c.bedrooms ?? null,
    })),
    resales: (publicResales || [])
      .filter((r: any) => r.isVerified === true || r.verificationStatus === 'VERIFIED')
      .map((r: any) => ({
        id: r.id,
        slug: r.slug ?? null,
        location_id: r.locationId ?? r.location?.id ?? r.project?.locationId ?? null,
        project_id: r.projectId ?? null,
        bedroom_count: r.bedroomCount ?? null,
      })),
    rentals: (publicRentals || [])
      .filter((r: any) => r.isVerified === true || r.verificationStatus === 'VERIFIED')
      .map((r: any) => ({
        id: r.id,
        slug: r.slug ?? null,
        location_id: r.locationId ?? r.location?.id ?? r.project?.locationId ?? null,
        project_id: r.projectId ?? null,
        bedroom_count: r.bedroomCount ?? null,
      })),
  });
}

function assembleInventorySnapshot(raw: {
  locations: Array<{ id: string; slug: string; name: string; featured?: boolean }>;
  developers: Array<{ id: string; slug: string; name: string }>;
  projects: Array<{
    id: string;
    slug: string;
    name: string;
    location_id?: string | null;
    developer_id?: string | null;
    status?: string | null;
    featured?: boolean;
  }>;
  configurations: Array<{ project_id: string; bedroom_count?: string | number | null }>;
  resales: Array<{
    id: string;
    slug?: string | null;
    location_id?: string | null;
    project_id?: string | null;
    bedroom_count?: string | number | null;
  }>;
  rentals: Array<{
    id: string;
    slug?: string | null;
    location_id?: string | null;
    project_id?: string | null;
    bedroom_count?: string | number | null;
  }>;
}): PublishedInventorySnapshot {
  const developers = new Map<
    string,
    { id: string; slug: string; name: string; publishedProjectCount: number }
  >();
  for (const d of raw.developers) {
    if (!d.id || !d.slug || !d.name) continue;
    if (isKnownTestDeveloperSlug(d.slug) || /^neon-dev-\d+$/i.test(d.slug)) continue;
    developers.set(d.id, {
      id: d.id,
      slug: d.slug,
      name: d.name,
      publishedProjectCount: 0,
    });
  }

  const locations = new Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      featured: boolean;
      projectCount: number;
      resaleCount: number;
      rentalCount: number;
      stageCounts: Map<CanonicalProjectStage, number>;
      projectBhkCounts: Map<string, number>;
      resaleBhkCounts: Map<string, number>;
      rentalBhkCounts: Map<string, number>;
    }
  >();
  for (const l of raw.locations) {
    if (!l.id || !l.slug || !l.name) continue;
    locations.set(l.id, {
      id: l.id,
      slug: l.slug,
      name: l.name,
      featured: Boolean(l.featured),
      projectCount: 0,
      resaleCount: 0,
      rentalCount: 0,
      stageCounts: new Map(),
      projectBhkCounts: new Map(),
      resaleBhkCounts: new Map(),
      rentalBhkCounts: new Map(),
    });
  }

  const projects = new Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      locationId: string | null;
      locationName: string | null;
      developerId: string | null;
      status: string | null;
      featured: boolean;
      bhks: Set<string>;
    }
  >();

  for (const p of raw.projects) {
    if (!p.id || !p.slug || !p.name) continue;
    if (/^neon-proj-\d+$/i.test(p.slug)) continue;
    if (p.developer_id && !developers.has(p.developer_id)) continue;

    const loc = p.location_id ? locations.get(p.location_id) : null;
    if (p.location_id && !loc) continue;

    projects.set(p.id, {
      id: p.id,
      slug: p.slug,
      name: p.name,
      locationId: loc?.id ?? null,
      locationName: loc?.name ?? null,
      developerId: p.developer_id ?? null,
      status: p.status ?? null,
      featured: Boolean(p.featured),
      bhks: new Set(),
    });

    if (p.developer_id) {
      const dev = developers.get(p.developer_id);
      if (dev) dev.publishedProjectCount += 1;
    }

    if (loc) {
      loc.projectCount += 1;
      const stage = normalizeCanonicalStage(p.status);
      if (stage) {
        loc.stageCounts.set(stage, (loc.stageCounts.get(stage) || 0) + 1);
      }
    }
  }

  for (const cfg of raw.configurations) {
    const proj = projects.get(cfg.project_id);
    if (!proj) continue;
    const bhkKey = normalizeBhkKey(cfg.bedroom_count);
    if (!bhkKey) continue;
    if (!proj.bhks.has(bhkKey)) {
      proj.bhks.add(bhkKey);
      if (proj.locationId) {
        const loc = locations.get(proj.locationId);
        if (loc) {
          loc.projectBhkCounts.set(bhkKey, (loc.projectBhkCounts.get(bhkKey) || 0) + 1);
        }
      }
    }
  }

  let totalResale = 0;
  for (const r of raw.resales) {
    if (isKnownTestResaleListing({ id: r.id, slug: r.slug })) continue;
    if (r.project_id && !projects.has(r.project_id)) continue;
    const loc = r.location_id ? locations.get(r.location_id) : null;
    if (!loc) continue;
    totalResale += 1;
    loc.resaleCount += 1;
    const bhkKey = normalizeBhkKey(r.bedroom_count);
    if (bhkKey) {
      loc.resaleBhkCounts.set(bhkKey, (loc.resaleBhkCounts.get(bhkKey) || 0) + 1);
    }
  }

  let totalRental = 0;
  for (const r of raw.rentals) {
    if (isKnownTestRentalListing({ id: r.id, slug: r.slug })) continue;
    if (r.project_id && !projects.has(r.project_id)) continue;
    const loc = r.location_id ? locations.get(r.location_id) : null;
    if (!loc) continue;
    totalRental += 1;
    loc.rentalCount += 1;
    const bhkKey = normalizeBhkKey(r.bedroom_count);
    if (bhkKey) {
      loc.rentalBhkCounts.set(bhkKey, (loc.rentalBhkCounts.get(bhkKey) || 0) + 1);
    }
  }

  // Exclude developers with 0 published projects
  for (const [id, dev] of developers.entries()) {
    if (dev.publishedProjectCount <= 0) {
      developers.delete(id);
    }
  }

  // Exclude locations with 0 total active inventory
  for (const [id, loc] of locations.entries()) {
    if (loc.projectCount + loc.resaleCount + loc.rentalCount <= 0) {
      locations.delete(id);
    }
  }

  return {
    locations,
    projects,
    developers,
    totals: {
      projects: projects.size,
      resale: totalResale,
      rental: totalRental,
    },
  };
}

/**
 * Executes a single bounded PostgreSQL aggregation query leveraging the existing
 * composite index `idx_visitor_events_type_occurred` on `(event_type, occurred_at)`.
 *
 * Guarantees:
 * - Zero raw visitor_events rows are loaded into Node.js memory.
 * - Distinct visitor counting (`COUNT(DISTINCT visitor_id)`) ensures 1 visitor = at most 1 vote
 *   per canonical suggestion per window.
 * - Never returns raw free-text query strings, PII, visitor IDs, session IDs, or GPS coordinates.
 */
async function queryAggregatedBucketsFromPostgres(
  now: Date = new Date()
): Promise<RawAggregatedBucketRow[]> {
  const db = getDb();
  if (!db) return [];

  const cutoff14d = new Date(now.getTime() - TRENDING_PRIMARY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const cutoff30d = new Date(now.getTime() - TRENDING_SECONDARY_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const result = await db.execute(sql`
    WITH raw_events AS (
      SELECT
        ve.visitor_id,
        ve.event_type,
        ve.occurred_at,
        (ve.occurred_at >= ${cutoff14d}) AS is_14d,
        CASE
          WHEN UPPER(COALESCE(ve.metadata->>'intentMode', ve.metadata->>'mode', '')) IN ('RENT', 'RENTAL')
            OR LOWER(COALESCE(ve.page_path, '')) LIKE '/rent%'
            THEN 'RENT'
          WHEN UPPER(COALESCE(ve.metadata->>'intentMode', ve.metadata->>'mode', '')) IN ('BUY', 'RESALE')
            OR UPPER(COALESCE(ve.metadata->>'inventoryType', '')) = 'RESALE'
            OR LOWER(COALESCE(ve.page_path, '')) LIKE '/buy%'
            THEN 'BUY'
          WHEN UPPER(COALESCE(ve.metadata->>'intentMode', ve.metadata->>'mode', '')) IN ('PROJECTS', 'PROJECT')
            OR LOWER(COALESCE(ve.page_path, '')) LIKE '/projects%'
            THEN 'PROJECTS'
          ELSE 'ALL'
        END AS effective_mode,
        CASE
          WHEN COALESCE(ve.metadata->>'normalizedBhk', ve.metadata->>'bhk', ve.metadata->>'bedroomCount', '')
            ~* '^\s*([1-9](?:\.5)?)\s*(?:bhk|bedrooms?|beds?)?\s*$'
          THEN REGEXP_REPLACE(
            LOWER(BTRIM(COALESCE(ve.metadata->>'normalizedBhk', ve.metadata->>'bhk', ve.metadata->>'bedroomCount', ''))),
            '\s*(bhk|bedrooms?|beds?)$',
            ''
          )
          ELSE NULL
        END AS bhk_val,
        CASE
          WHEN UPPER(COALESCE(ve.metadata->>'normalizedStage', ve.metadata->>'stage', ''))
            IN ('UPCOMING', 'NEW_LAUNCH', 'UNDER_CONSTRUCTION', 'READY_TO_MOVE')
          THEN UPPER(COALESCE(ve.metadata->>'normalizedStage', ve.metadata->>'stage', ''))
          ELSE NULL
        END AS stage_val,
        NULLIF(BTRIM(COALESCE(
          CASE WHEN ve.entity_type = 'LOCATION' THEN COALESCE(ve.entity_id, ve.entity_slug) END,
          ve.metadata->>'canonicalLocationId',
          ve.metadata->>'canonicalLocationSlug',
          ve.metadata->>'locationSlug',
          ve.metadata->>'location'
        )), '') AS loc_ref,
        NULLIF(BTRIM(COALESCE(
          CASE WHEN ve.entity_type = 'PROJECT' THEN COALESCE(ve.entity_id, ve.entity_slug) END,
          ve.metadata->>'canonicalProjectId'
        )), '') AS proj_ref,
        NULLIF(BTRIM(COALESCE(
          CASE WHEN ve.entity_type = 'DEVELOPER' THEN COALESCE(ve.entity_id, ve.entity_slug) END,
          ve.metadata->>'canonicalDeveloperId'
        )), '') AS dev_ref
      FROM visitor_events ve
      WHERE ve.event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED', 'PROJECT_VIEW', 'LOCATION_VIEW', 'DEVELOPER_VIEW')
        AND ve.occurred_at >= ${cutoff30d}
        AND ve.visitor_id IS NOT NULL
        AND BTRIM(ve.visitor_id) <> ''
    ),
    resolved_events AS (
      SELECT
        re.visitor_id,
        re.event_type,
        re.is_14d,
        re.effective_mode,
        re.bhk_val,
        re.stage_val,
        l.id::text AS resolved_location_id,
        p.id::text AS resolved_project_id,
        d.id::text AS resolved_developer_id
      FROM raw_events re
      LEFT JOIN locations l
        ON re.loc_ref IS NOT NULL
        AND l.status = 'PUBLISHED'
        AND UPPER(COALESCE(l.type::text, '')) NOT IN ('STATE', 'CITY', 'DISTRICT')
        AND (
          l.id::text = re.loc_ref
          OR LOWER(l.slug) = LOWER(re.loc_ref)
          OR LOWER(l.name) = LOWER(re.loc_ref)
        )
      LEFT JOIN projects p
        ON re.proj_ref IS NOT NULL
        AND p.lifecycle_status = 'PUBLISHED'
        AND p.is_published = true
        AND (
          p.id::text = re.proj_ref
          OR LOWER(p.slug) = LOWER(re.proj_ref)
        )
      LEFT JOIN developers d
        ON re.dev_ref IS NOT NULL
        AND d.status = 'PUBLISHED'
        AND (
          d.id::text = re.dev_ref
          OR LOWER(d.slug) = LOWER(re.dev_ref)
        )
    ),
    bhk_loc_agg AS (
      SELECT
        'BHK_LOCALITY'::text AS bucket_type,
        resolved_location_id AS location_id,
        NULL::text AS project_id,
        NULL::text AS developer_id,
        bhk_val AS bhk,
        NULL::text AS stage,
        effective_mode AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED')
        AND resolved_location_id IS NOT NULL
        AND bhk_val IS NOT NULL
      GROUP BY resolved_location_id, bhk_val, effective_mode
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 50
    ),
    stage_loc_agg AS (
      SELECT
        'STAGE_LOCALITY'::text AS bucket_type,
        resolved_location_id AS location_id,
        NULL::text AS project_id,
        NULL::text AS developer_id,
        NULL::text AS bhk,
        stage_val AS stage,
        'PROJECTS'::text AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED')
        AND resolved_location_id IS NOT NULL
        AND stage_val IS NOT NULL
      GROUP BY resolved_location_id, stage_val
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 30
    ),
    loc_agg_mode AS (
      SELECT
        'LOCALITY'::text AS bucket_type,
        resolved_location_id AS location_id,
        NULL::text AS project_id,
        NULL::text AS developer_id,
        NULL::text AS bhk,
        NULL::text AS stage,
        effective_mode AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED', 'LOCATION_VIEW')
        AND resolved_location_id IS NOT NULL
      GROUP BY resolved_location_id, effective_mode
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 50
    ),
    loc_agg_all AS (
      SELECT
        'LOCALITY'::text AS bucket_type,
        resolved_location_id AS location_id,
        NULL::text AS project_id,
        NULL::text AS developer_id,
        NULL::text AS bhk,
        NULL::text AS stage,
        'ALL'::text AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED', 'LOCATION_VIEW')
        AND resolved_location_id IS NOT NULL
      GROUP BY resolved_location_id
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 50
    ),
    proj_agg AS (
      SELECT
        'PROJECT'::text AS bucket_type,
        NULL::text AS location_id,
        resolved_project_id AS project_id,
        NULL::text AS developer_id,
        NULL::text AS bhk,
        NULL::text AS stage,
        'PROJECTS'::text AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'PROJECT_VIEW')
        AND resolved_project_id IS NOT NULL
      GROUP BY resolved_project_id
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 50
    ),
    dev_agg AS (
      SELECT
        'DEVELOPER'::text AS bucket_type,
        NULL::text AS location_id,
        NULL::text AS project_id,
        resolved_developer_id AS developer_id,
        NULL::text AS bhk,
        NULL::text AS stage,
        'PROJECTS'::text AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'DEVELOPER_VIEW')
        AND resolved_developer_id IS NOT NULL
      GROUP BY resolved_developer_id
      ORDER BY distinct_visitors_14d DESC, distinct_visitors_30d DESC
      LIMIT 50
    ),
    intent_agg AS (
      SELECT
        'INTENT_DEMAND'::text AS bucket_type,
        NULL::text AS location_id,
        NULL::text AS project_id,
        NULL::text AS developer_id,
        NULL::text AS bhk,
        NULL::text AS stage,
        effective_mode AS mode,
        COUNT(DISTINCT visitor_id) FILTER (WHERE is_14d)::int AS distinct_visitors_14d,
        COUNT(DISTINCT visitor_id)::int AS distinct_visitors_30d
      FROM resolved_events
      WHERE event_type IN ('SEARCH_EXECUTED', 'FILTER_APPLIED')
      GROUP BY effective_mode
    )
    SELECT * FROM bhk_loc_agg
    UNION ALL SELECT * FROM stage_loc_agg
    UNION ALL SELECT * FROM loc_agg_mode
    UNION ALL SELECT * FROM loc_agg_all
    UNION ALL SELECT * FROM proj_agg
    UNION ALL SELECT * FROM dev_agg
    UNION ALL SELECT * FROM intent_agg
  `);

  return (result.rows as any[]).map((row) => ({
    bucketType: row.bucket_type,
    locationId: row.location_id || null,
    projectId: row.project_id || null,
    developerId: row.developer_id || null,
    bhk: row.bhk || null,
    stage: row.stage || null,
    mode: normalizeIntentMode(row.mode),
    distinctVisitors14d: Number(row.distinct_visitors_14d) || 0,
    distinctVisitors30d: Number(row.distinct_visitors_30d) || 0,
  }));
}

/**
 * Parity in-memory aggregator used ONLY in strict NODE_ENV=test environments when PostgreSQL
 * is intentionally not configured. Uses identical distinct-visitor counting & window logic.
 */
async function queryAggregatedBucketsFromTestMemory(
  inventory: PublishedInventorySnapshot,
  now: Date = new Date()
): Promise<RawAggregatedBucketRow[]> {
  const cutoff14dMs = now.getTime() - TRENDING_PRIMARY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const cutoff30dMs = now.getTime() - TRENDING_SECONDARY_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  const events = await visitorIntelligenceRepository.listEvents({
    eventTypes: [...TRENDING_EVENT_TYPES],
    limit: 5000,
    offset: 0,
  });

  const locationCatalog = Array.from(inventory.locations.values()).map((l) => ({
    id: l.id,
    slug: l.slug,
    name: l.name,
    status: 'PUBLISHED',
  }));
  const projectCatalog = Array.from(inventory.projects.values()).map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    locationId: p.locationId,
    developerId: p.developerId,
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
  }));
  const developerCatalog = Array.from(inventory.developers.values()).map((d) => ({
    id: d.id,
    slug: d.slug,
    name: d.name,
    status: 'PUBLISHED',
  }));

  interface BucketTracker {
    meta: Omit<RawAggregatedBucketRow, 'distinctVisitors14d' | 'distinctVisitors30d'>;
    visitors14d: Set<string>;
    visitors30d: Set<string>;
  }

  const map = new Map<string, BucketTracker>();

  const recordVote = (
    key: string,
    meta: Omit<RawAggregatedBucketRow, 'distinctVisitors14d' | 'distinctVisitors30d'>,
    visitorId: string,
    is14d: boolean
  ) => {
    let entry = map.get(key);
    if (!entry) {
      entry = { meta, visitors14d: new Set(), visitors30d: new Set() };
      map.set(key, entry);
    }
    entry.visitors30d.add(visitorId);
    if (is14d) entry.visitors14d.add(visitorId);
  };

  for (const ev of events) {
    const visitorId = (ev.visitorId || '').trim();
    if (!visitorId) continue;
    const occurredMs = ev.occurredAt ? new Date(ev.occurredAt).getTime() : 0;
    if (!Number.isFinite(occurredMs) || occurredMs < cutoff30dMs) continue;
    const is14d = occurredMs >= cutoff14dMs;
    const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<
      string,
      any
    >;

    const effectiveMode = normalizeIntentMode(
      meta.intentMode ?? meta.mode ?? (meta.inventoryType === 'RESALE' ? 'BUY' : undefined),
      ev.pagePath
    );
    const bhkKey = normalizeBhkKey(meta.normalizedBhk ?? meta.bhk ?? meta.bedroomCount);
    const stage = normalizeCanonicalStage(meta.normalizedStage ?? meta.stage);

    const resolvedLoc = resolvePublishedLocationFromCatalog(
      [
        ev.entityType === 'LOCATION' ? ev.entityId : undefined,
        ev.entityType === 'LOCATION' ? ev.entitySlug : undefined,
        meta.canonicalLocationId,
        meta.canonicalLocationSlug,
        meta.locationSlug,
        meta.location,
      ],
      locationCatalog
    );
    const resolvedProj = resolvePublishedProjectFromCatalog(
      [
        ev.entityType === 'PROJECT' ? ev.entityId : undefined,
        ev.entityType === 'PROJECT' ? ev.entitySlug : undefined,
        meta.canonicalProjectId,
      ],
      projectCatalog
    );
    const resolvedDev = resolvePublishedDeveloperFromCatalog(
      [
        ev.entityType === 'DEVELOPER' ? ev.entityId : undefined,
        ev.entityType === 'DEVELOPER' ? ev.entitySlug : undefined,
        meta.canonicalDeveloperId,
      ],
      developerCatalog
    );

    if (ev.eventType === 'SEARCH_EXECUTED' || ev.eventType === 'FILTER_APPLIED') {
      recordVote(
        `INTENT:${effectiveMode}`,
        {
          bucketType: 'INTENT_DEMAND',
          locationId: null,
          projectId: null,
          developerId: null,
          bhk: null,
          stage: null,
          mode: effectiveMode,
        },
        visitorId,
        is14d
      );

      if (resolvedLoc && bhkKey) {
        recordVote(
          `BHK_LOC:${resolvedLoc.id}:${bhkKey}:${effectiveMode}`,
          {
            bucketType: 'BHK_LOCALITY',
            locationId: resolvedLoc.id,
            projectId: null,
            developerId: null,
            bhk: bhkKey,
            stage: null,
            mode: effectiveMode,
          },
          visitorId,
          is14d
        );
      }

      if (resolvedLoc && stage && STAGE_LABEL_MAP[stage]) {
        recordVote(
          `STAGE_LOC:${resolvedLoc.id}:${stage}`,
          {
            bucketType: 'STAGE_LOCALITY',
            locationId: resolvedLoc.id,
            projectId: null,
            developerId: null,
            bhk: null,
            stage,
            mode: 'PROJECTS',
          },
          visitorId,
          is14d
        );
      }
    }

    if (
      (ev.eventType === 'SEARCH_EXECUTED' ||
        ev.eventType === 'FILTER_APPLIED' ||
        ev.eventType === 'LOCATION_VIEW') &&
      resolvedLoc
    ) {
      recordVote(
        `LOC:${resolvedLoc.id}:${effectiveMode}`,
        {
          bucketType: 'LOCALITY',
          locationId: resolvedLoc.id,
          projectId: null,
          developerId: null,
          bhk: null,
          stage: null,
          mode: effectiveMode,
        },
        visitorId,
        is14d
      );
      recordVote(
        `LOC:${resolvedLoc.id}:ALL`,
        {
          bucketType: 'LOCALITY',
          locationId: resolvedLoc.id,
          projectId: null,
          developerId: null,
          bhk: null,
          stage: null,
          mode: 'ALL',
        },
        visitorId,
        is14d
      );
    }

    if ((ev.eventType === 'SEARCH_EXECUTED' || ev.eventType === 'PROJECT_VIEW') && resolvedProj) {
      recordVote(
        `PROJ:${resolvedProj.id}`,
        {
          bucketType: 'PROJECT',
          locationId: null,
          projectId: resolvedProj.id,
          developerId: null,
          bhk: null,
          stage: null,
          mode: 'PROJECTS',
        },
        visitorId,
        is14d
      );
    }

    if ((ev.eventType === 'SEARCH_EXECUTED' || ev.eventType === 'DEVELOPER_VIEW') && resolvedDev) {
      recordVote(
        `DEV:${resolvedDev.id}`,
        {
          bucketType: 'DEVELOPER',
          locationId: null,
          projectId: null,
          developerId: resolvedDev.id,
          bhk: null,
          stage: null,
          mode: 'PROJECTS',
        },
        visitorId,
        is14d
      );
    }
  }

  return Array.from(map.values()).map((entry) => ({
    ...entry.meta,
    distinctVisitors14d: entry.visitors14d.size,
    distinctVisitors30d: entry.visitors30d.size,
  }));
}

async function computeFreshTrendingSnapshot(): Promise<InternalTrendingSnapshot> {
  if (testSnapshotLoaderOverride && isStrictTestEnvironment()) {
    return testSnapshotLoaderOverride();
  }

  const now = new Date();
  const inventory = await loadPublishedInventorySnapshot();
  const db = getDb();
  const buckets = db
    ? await queryAggregatedBucketsFromPostgres(now)
    : isStrictTestEnvironment()
      ? await queryAggregatedBucketsFromTestMemory(inventory, now)
      : [];

  return buildTrendingSnapshotFromBuckets(buckets, inventory, now.toISOString());
}

async function getCachedTrendingSnapshot(options?: {
  bypassCache?: boolean;
}): Promise<InternalTrendingSnapshot> {
  const bypass = Boolean(options?.bypassCache) || isStrictTestEnvironment();
  const nowMs = Date.now();

  if (!bypass && cachedSnapshot && cachedSnapshot.expiresAt > nowMs) {
    return cachedSnapshot.data;
  }

  if (!bypass && inFlightSnapshotPromise) {
    return inFlightSnapshotPromise;
  }

  const promise = computeFreshTrendingSnapshot()
    .then((snapshot) => {
      if (!isStrictTestEnvironment()) {
        cachedSnapshot = {
          data: snapshot,
          expiresAt: Date.now() + TRENDING_CACHE_TTL_MS,
        };
      }
      return snapshot;
    })
    .finally(() => {
      if (inFlightSnapshotPromise === promise) {
        inFlightSnapshotPromise = null;
      }
    });

  if (!bypass) {
    inFlightSnapshotPromise = promise;
  }

  return promise;
}

const STATIC_KOLKATA_SAFETY_FALLBACK: PublicTrendingSuggestion[] = [
  {
    id: 'fallback:static:projects-rajarhat',
    label: 'Projects in Rajarhat',
    query: 'Projects in Rajarhat',
    mode: 'PROJECTS',
    category: 'LOCALITY',
    entitySlug: 'rajarhat',
  },
  {
    id: 'fallback:static:3bhk-new-town',
    label: '3 BHK flats in New Town',
    query: '3 BHK in New Town',
    mode: 'ALL',
    category: 'BHK_LOCALITY',
    entitySlug: 'new-town',
  },
  {
    id: 'fallback:static:projects-em-bypass',
    label: 'Projects in EM Bypass',
    query: 'Projects in EM Bypass',
    mode: 'PROJECTS',
    category: 'LOCALITY',
    entitySlug: 'em-bypass',
  },
];

/**
 * Public read-only trending search service (ISR-safe, no cookies/headers, ~300s cached).
 * Strictly enforces >= 5 distinct visitors, canonical templates, live inventory validation,
 * and zero visitor-count / PII exposure.
 */
export async function getPublicTrendingSuggestions(options?: {
  mode?: TrendingModeFilter;
  limit?: number;
}): Promise<PublicTrendingResponse> {
  const mode: TrendingModeFilter = options?.mode ?? 'ALL';
  const limit = Math.max(1, Math.min(12, Math.floor(options?.limit ?? 6)));

  try {
    const snapshot = await getCachedTrendingSnapshot();

    const matchesMode = (item: AdminTrendingItem) => {
      if (mode === 'ALL') return true;
      if (mode === 'PROJECTS') return item.mode === 'PROJECTS' || item.mode === 'ALL';
      return item.mode === mode;
    };

    const selected: PublicTrendingSuggestion[] = [];
    const seen = new Set<string>();
    let windowUsed: 14 | 30 = 14;

    // 1. Primary 14-day public-eligible trending items (>= 5 distinct visitors in 14d + live inventory)
    for (const item of snapshot.publicEligible14d) {
      if (selected.length >= limit) break;
      if (
        !item.publicEligible14d ||
        item.distinctVisitors14d < MIN_DISTINCT_VISITORS_PUBLIC ||
        item.inventoryCount <= 0
      ) {
        continue;
      }
      if (!matchesMode(item)) continue;
      const key = item.query.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      selected.push(toPublicTrendingItem(item));
    }

    // 2. Backfill from 30-day public-eligible trending items (>= 5 distinct visitors in 30d + live inventory)
    if (selected.length < limit) {
      for (const item of snapshot.publicEligible30d) {
        if (selected.length >= limit) break;
        if (
          !item.publicEligible30d ||
          item.distinctVisitors30d < MIN_DISTINCT_VISITORS_PUBLIC ||
          item.inventoryCount <= 0
        ) {
          continue;
        }
        if (!matchesMode(item)) continue;
        const key = item.query.toLowerCase().trim();
        if (seen.has(key)) continue;
        seen.add(key);
        if (selected.length === 0) {
          windowUsed = 30;
        }
        selected.push(toPublicTrendingItem(item));
      }
    }

    if (selected.length > 0) {
      return {
        items: selected,
        source: 'TRENDING',
        windowDays: windowUsed,
        mode,
        generatedAt: snapshot.generatedAt,
      };
    }

    // 3. Safe published-inventory fallback when trending volume is below threshold
    const fallbackItems = buildSafePublicInventoryFallback(snapshot.inventory, mode, limit);
    return {
      items:
        fallbackItems.length > 0
          ? fallbackItems
          : mode === 'RENT'
            ? []
            : STATIC_KOLKATA_SAFETY_FALLBACK.slice(0, limit),
      source: 'PUBLIC_FALLBACK',
      windowDays: 14,
      mode,
      generatedAt: snapshot.generatedAt,
    };
  } catch (err: any) {
    console.error('[TrendingSearchService] Public trending fallback triggered:', err?.message || err);
    return {
      items: mode === 'RENT' ? [] : STATIC_KOLKATA_SAFETY_FALLBACK.slice(0, limit),
      source: 'PUBLIC_FALLBACK',
      windowDays: 14,
      mode,
      generatedAt: new Date().toISOString(),
    };
  }
}

/**
 * Authorized Admin Reports & Insights aggregate trending report.
 * Aggregate-only: zero raw free-text queries, zero PII, zero visitor/session/customer IDs.
 */
export async function getAdminTrendingInsights(options?: {
  bypassCache?: boolean;
}): Promise<AdminTrendingInsightsReport> {
  const snapshot = await getCachedTrendingSnapshot({ bypassCache: options?.bypassCache });

  return {
    generatedAt: snapshot.generatedAt,
    minDistinctVisitorsThreshold: MIN_DISTINCT_VISITORS_PUBLIC,
    windows: {
      primaryDays: TRENDING_PRIMARY_WINDOW_DAYS,
      secondaryDays: TRENDING_SECONDARY_WINDOW_DAYS,
    },
    summary: {
      eligiblePublic14d: snapshot.publicEligible14d.length,
      eligiblePublic30d: snapshot.publicEligible30d.length,
      suppressedLowVolume14d: snapshot.suppressedLowVolume14d.length,
      suppressedLowVolume30d: snapshot.suppressedLowVolume30d.length,
      totalCanonicalBuckets30d: snapshot.allCanonicalItems.length,
      activePublishedProjectCount: snapshot.inventory.totals.projects,
      activeResaleInventoryCount: snapshot.inventory.totals.resale,
      activeRentalInventoryCount: snapshot.inventory.totals.rental,
    },
    trendingSearches14d: snapshot.publicEligible14d.slice(0, 20),
    trendingSearches30d: snapshot.publicEligible30d.slice(0, 20),
    popularLocalities: snapshot.popularLocalities.slice(0, 25),
    bhkLocalityDemand: snapshot.bhkLocalityDemand.slice(0, 25),
    buyVsRentDemand: snapshot.buyVsRentDemand,
    popularProjects: snapshot.popularProjects.slice(0, 25),
    popularDevelopers: snapshot.popularDevelopers.slice(0, 25),
    suppressedLowVolume14d: snapshot.suppressedLowVolume14d.slice(0, 25),
    suppressedLowVolume30d: snapshot.suppressedLowVolume30d.slice(0, 25),
    suppressedLowVolume: snapshot.suppressedLowVolume30d.slice(0, 25),
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and escapes RFC-4180 CSV cells.
 */
function escapeSafeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function formatEligibilityCsvStatus(eligible: boolean, inventoryCount: number): string {
  if (eligible) return 'PUBLIC_ELIGIBLE';
  if (inventoryCount <= 0) return 'SUPPRESSED_NO_INVENTORY';
  return 'SUPPRESSED_BELOW_THRESHOLD';
}

/**
 * Builds an aggregate-only, formula-safe CSV export for authorized Admin Reports & Insights.
 * Contains zero raw free-text queries, zero PII, and zero visitor/session/customer IDs.
 */
export function buildAdminTrendingCsv(report: AdminTrendingInsightsReport): string {
  const rows: string[][] = [
    [
      'Section',
      'Canonical Label',
      'Mode',
      'Category',
      'Distinct Visitors (14d)',
      'Distinct Visitors (30d)',
      'Available Inventory',
      'Supply Status',
      'Public Status (14d)',
      'Public Status (30d)',
    ],
  ];

  for (const item of report.trendingSearches14d) {
    rows.push([
      'Trending Searches (14d)',
      item.label,
      item.mode,
      item.category,
      String(item.distinctVisitors14d),
      String(item.distinctVisitors30d),
      String(item.inventoryCount),
      item.supplyStatus,
      formatEligibilityCsvStatus(item.publicEligible14d, item.inventoryCount),
      formatEligibilityCsvStatus(item.publicEligible30d, item.inventoryCount),
    ]);
  }

  for (const item of report.trendingSearches30d) {
    rows.push([
      'Trending Searches (30d)',
      item.label,
      item.mode,
      item.category,
      String(item.distinctVisitors14d),
      String(item.distinctVisitors30d),
      String(item.inventoryCount),
      item.supplyStatus,
      formatEligibilityCsvStatus(item.publicEligible14d, item.inventoryCount),
      formatEligibilityCsvStatus(item.publicEligible30d, item.inventoryCount),
    ]);
  }

  for (const loc of report.popularLocalities) {
    const totalInv = loc.projectCount + loc.resaleCount + loc.rentalCount;
    rows.push([
      'Popular Localities',
      loc.locationName,
      'ALL',
      'LOCALITY',
      String(loc.distinctVisitors14d),
      String(loc.distinctVisitors30d),
      String(totalInv),
      loc.supplyStatus,
      formatEligibilityCsvStatus(loc.publicEligible14d, totalInv),
      formatEligibilityCsvStatus(loc.publicEligible30d, totalInv),
    ]);
  }

  for (const bhk of report.bhkLocalityDemand) {
    rows.push([
      'BHK + Locality Demand',
      bhk.label,
      bhk.mode,
      'BHK_LOCALITY',
      String(bhk.distinctVisitors14d),
      String(bhk.distinctVisitors30d),
      String(bhk.inventoryCount),
      bhk.supplyStatus,
      formatEligibilityCsvStatus(bhk.publicEligible14d, bhk.inventoryCount),
      formatEligibilityCsvStatus(bhk.publicEligible30d, bhk.inventoryCount),
    ]);
  }

  for (const demand of report.buyVsRentDemand) {
    rows.push([
      'Buy vs Rent Demand',
      demand.label,
      demand.mode,
      'INTENT_DEMAND',
      `${demand.distinctVisitors14d} (${demand.share14dPct}%)`,
      `${demand.distinctVisitors30d} (${demand.share30dPct}%)`,
      `${demand.availableInventoryCount} ${demand.inventoryUnitLabel}`,
      demand.supplyStatus,
      'ADMIN_AGGREGATE',
      'ADMIN_AGGREGATE',
    ]);
  }

  for (const proj of report.popularProjects) {
    rows.push([
      'Popular Projects',
      proj.locationName ? `${proj.projectName}, ${proj.locationName}` : proj.projectName,
      'PROJECTS',
      'PROJECT',
      String(proj.distinctVisitors14d),
      String(proj.distinctVisitors30d),
      '1',
      proj.supplyStatus,
      formatEligibilityCsvStatus(proj.publicEligible14d, 1),
      formatEligibilityCsvStatus(proj.publicEligible30d, 1),
    ]);
  }

  for (const dev of report.popularDevelopers) {
    rows.push([
      'Popular Developers',
      dev.developerName,
      'PROJECTS',
      'DEVELOPER',
      String(dev.distinctVisitors14d),
      String(dev.distinctVisitors30d),
      String(dev.publishedProjectCount),
      dev.supplyStatus,
      formatEligibilityCsvStatus(dev.publicEligible14d, dev.publishedProjectCount),
      formatEligibilityCsvStatus(dev.publicEligible30d, dev.publishedProjectCount),
    ]);
  }

  for (const suppressed of report.suppressedLowVolume14d) {
    rows.push([
      'Suppressed Low-Volume 14d (<5 Visitors, Admin Only)',
      suppressed.label,
      suppressed.mode,
      suppressed.category,
      String(suppressed.distinctVisitors14d),
      String(suppressed.distinctVisitors30d),
      String(suppressed.inventoryCount),
      suppressed.supplyStatus,
      'SUPPRESSED_ADMIN_ONLY',
      formatEligibilityCsvStatus(suppressed.publicEligible30d, suppressed.inventoryCount),
    ]);
  }

  for (const suppressed of report.suppressedLowVolume30d) {
    rows.push([
      'Suppressed Low-Volume (<5 Visitors, Admin Only)',
      suppressed.label,
      suppressed.mode,
      suppressed.category,
      String(suppressed.distinctVisitors14d),
      String(suppressed.distinctVisitors30d),
      String(suppressed.inventoryCount),
      suppressed.supplyStatus,
      formatEligibilityCsvStatus(suppressed.publicEligible14d, suppressed.inventoryCount),
      'SUPPRESSED_ADMIN_ONLY',
    ]);
  }

  return rows.map((row) => row.map(escapeSafeCsvCell).join(',')).join('\n');
}
