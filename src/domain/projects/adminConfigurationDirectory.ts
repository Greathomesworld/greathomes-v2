import {
  compareEffectiveRates,
  comparePricesWithPorLast,
  isConfigurationPriceOnRequest,
  isPositivePrice,
} from '@/src/lib/priceUtils';
import {
  ConfigurationTypology,
  formatBuyerConfigurationLabel,
  formatStructuredTypologyDisplay,
  parseBhkQueryParamStrict,
  parseConfigurationTypology,
} from '@/src/domain/projects/typology';

export interface AdminDirectoryConfigurationRecord {
  id: string;
  projectId: string;
  name: string;
  bedroomCount?: number | null;
  typology: ConfigurationTypology;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  priceBasis: string;
  price: number;
  priceOnRequest?: boolean;
  projectPriceOnRequest?: boolean;
  effectivePricePerSqft: number;
  availability: string;
  hasFloorPlan: boolean;
  floorPlanCount?: number;
  projectName?: string;
  developerName?: string | null;
  locationName?: string | null;
  createdAt: string | Date;
}

export interface AdminConfigurationDirectoryFilters {
  projectId?: string | null;
  bhk?: string | null;
  typology?: string | null;
  priceBasis?: string | null;
  hasFloorPlan?: string | null;
  availabilityStatus?: string | null;
  query?: string | null;
  sort?: string | null;
  page?: number;
  limit?: number;
}

export interface AdminConfigurationDirectoryStats {
  totalConfigs: number;
  totalProjects: number;
  withFloorPlans: number;
  pricedCount: number;
  porCount: number;
  availableCount: number;
  avgEffectiveRate: number;
}

export interface AdminConfigurationDirectoryPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export type AdminConfigurationDirectoryResult<T extends AdminDirectoryConfigurationRecord> =
  | {
      ok: true;
      data: T[];
      total: number;
      allCount: number;
      stats: AdminConfigurationDirectoryStats;
      pagination: AdminConfigurationDirectoryPagination;
    }
  | {
      ok: false;
      errorCode: 'INVALID_BHK_FILTER';
      message: string;
    };

/**
 * Pure server-side filter, sort, stats aggregation, and pagination engine for
 * `/api/admin/configurations`.
 *
 * Guarantees:
 * - Config-level OR project-level PoR configurations sort last in both `price` and `effectiveRate` sorts.
 * - PoR configurations are excluded from `stats.avgEffectiveRate` so internal reference prices never skew KPIs.
 * - `STUDIO` BHK filter strictly matches `typology === 'STUDIO'` (never misclassifying legacy NULL-BHK Apartments).
 * - Pagination handles arbitrarily large datasets cleanly beyond 200 entries.
 */
export function queryAdminConfigurationDirectory<T extends AdminDirectoryConfigurationRecord>(
  allConfigs: T[],
  filters: AdminConfigurationDirectoryFilters
): AdminConfigurationDirectoryResult<T> {
  const projectIdFilter = filters.projectId?.trim() || null;
  const bhkFilter = filters.bhk ?? null;
  const typologyFilter = filters.typology?.trim() || null;
  const priceBasisFilter = filters.priceBasis?.trim() || null;
  const hasFloorPlanFilter = filters.hasFloorPlan ?? null;
  const availabilityFilter = filters.availabilityStatus?.trim() || null;
  const searchQuery = filters.query?.trim() || '';
  const sort = filters.sort?.trim() || 'createdAt:desc';

  const rawPage = Number.isFinite(filters.page) ? Math.floor(filters.page as number) : 1;
  const requestedPage = Math.max(1, rawPage);
  const rawLimit = Number.isFinite(filters.limit) ? Math.floor(filters.limit as number) : 25;
  const limit = Math.min(200, Math.max(1, rawLimit));

  let adminBhkFilterMode:
    | { kind: 'ALL' }
    | { kind: 'STUDIO' }
    | { kind: '5_PLUS' }
    | { kind: 'EXACT'; value: number } = { kind: 'ALL' };

  if (bhkFilter !== null && bhkFilter.trim() !== '') {
    const trimmedBhk = bhkFilter.trim().toUpperCase();
    if (trimmedBhk === 'ALL') {
      adminBhkFilterMode = { kind: 'ALL' };
    } else if (trimmedBhk === 'STUDIO' || trimmedBhk === 'NULL') {
      adminBhkFilterMode = { kind: 'STUDIO' };
    } else if (trimmedBhk === '5+' || trimmedBhk === '5_PLUS') {
      adminBhkFilterMode = { kind: '5_PLUS' };
    } else {
      const parsedBhk = parseBhkQueryParamStrict(bhkFilter);
      if (parsedBhk.status === 'invalid') {
        return {
          ok: false,
          errorCode: 'INVALID_BHK_FILTER',
          message: parsedBhk.error,
        };
      }
      if (parsedBhk.status === 'valid') {
        adminBhkFilterMode = { kind: 'EXACT', value: parsedBhk.value };
      }
    }
  }

  const parsedTypologyFilter =
    typologyFilter && typologyFilter.toUpperCase() !== 'ALL'
      ? parseConfigurationTypology(typologyFilter)
      : null;

  const filtered = allConfigs.filter((c) => {
    if (projectIdFilter && projectIdFilter !== 'ALL' && c.projectId !== projectIdFilter) {
      return false;
    }

    if (adminBhkFilterMode.kind === 'STUDIO') {
      // Strictly match structured STUDIO typology (does not misclassify legacy APARTMENT with NULL BHK)
      if (c.typology !== 'STUDIO') {
        return false;
      }
    } else if (adminBhkFilterMode.kind === '5_PLUS') {
      if (c.bedroomCount == null || c.bedroomCount < 5) {
        return false;
      }
    } else if (adminBhkFilterMode.kind === 'EXACT') {
      if (c.bedroomCount !== adminBhkFilterMode.value) {
        return false;
      }
    }

    if (parsedTypologyFilter && c.typology !== parsedTypologyFilter) {
      return false;
    }

    if (priceBasisFilter && priceBasisFilter !== 'ALL' && c.priceBasis !== priceBasisFilter) {
      return false;
    }

    if (hasFloorPlanFilter !== null && hasFloorPlanFilter !== undefined && hasFloorPlanFilter !== '' && hasFloorPlanFilter !== 'ALL') {
      const normalizedFp = hasFloorPlanFilter.toLowerCase();
      if (normalizedFp === 'true' || normalizedFp === '1' || normalizedFp === 'yes') {
        if (!c.hasFloorPlan) return false;
      } else if (normalizedFp === 'false' || normalizedFp === '0' || normalizedFp === 'no') {
        if (c.hasFloorPlan) return false;
      }
    }

    if (availabilityFilter && availabilityFilter !== 'ALL' && c.availability !== availabilityFilter) {
      return false;
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchName = (c.name || '').toLowerCase().includes(q);
      const matchProject = (c.projectName || '').toLowerCase().includes(q);
      const matchDev = (c.developerName || '').toLowerCase().includes(q);
      const matchLoc = (c.locationName || '').toLowerCase().includes(q);
      const matchStructured = formatStructuredTypologyDisplay({
        bedroomCount: c.bedroomCount,
        typology: c.typology,
      })
        .toLowerCase()
        .includes(q);
      const matchBuyerLabel = formatBuyerConfigurationLabel({
        bedroomCount: c.bedroomCount,
        typology: c.typology,
        name: c.name,
      })
        .toLowerCase()
        .includes(q);
      if (!matchName && !matchProject && !matchDev && !matchLoc && !matchStructured && !matchBuyerLabel) {
        return false;
      }
    }

    return true;
  });

  // Helper for effective PoR state (config-level OR project-level OR non-positive price)
  const isEffectivelyPor = (c: T): boolean =>
    isConfigurationPriceOnRequest(
      { priceOnRequest: c.priceOnRequest, price: c.price },
      { priceOnRequest: c.projectPriceOnRequest }
    );

  // Sort deterministically across all matching rows before slicing page
  filtered.sort((a, b) => {
    const porA = isEffectivelyPor(a);
    const porB = isEffectivelyPor(b);

    switch (sort) {
      case 'name:asc': {
        const labelA = formatBuyerConfigurationLabel(a);
        const labelB = formatBuyerConfigurationLabel(b);
        return labelA.localeCompare(labelB);
      }
      case 'name:desc': {
        const labelA = formatBuyerConfigurationLabel(a);
        const labelB = formatBuyerConfigurationLabel(b);
        return labelB.localeCompare(labelA);
      }
      case 'price:asc':
        return comparePricesWithPorLast(a.price, b.price, 'asc', porA, porB);
      case 'price:desc':
        return comparePricesWithPorLast(a.price, b.price, 'desc', porA, porB);
      case 'effectiveRate:asc':
        return compareEffectiveRates(
          porA ? null : a.effectivePricePerSqft,
          porB ? null : b.effectivePricePerSqft,
          'asc'
        );
      case 'effectiveRate:desc':
        return compareEffectiveRates(
          porA ? null : a.effectivePricePerSqft,
          porB ? null : b.effectivePricePerSqft,
          'desc'
        );
      case 'createdAt:asc':
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      case 'createdAt:desc':
      default:
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
  });

  // Compute aggregate stats across ALL filtered configurations (excluding PoR from average effective rate)
  const uniqueProjects = new Set<string>();
  let withFloorPlans = 0;
  let pricedCount = 0;
  let porCount = 0;
  let availableCount = 0;
  let validRateSum = 0;
  let validRateCount = 0;

  for (const c of filtered) {
    uniqueProjects.add(c.projectId);
    if (c.hasFloorPlan) withFloorPlans++;
    if (c.availability === 'AVAILABLE') availableCount++;

    const por = isEffectivelyPor(c);
    if (por) {
      porCount++;
    } else if (isPositivePrice(c.price)) {
      pricedCount++;
      if (typeof c.effectivePricePerSqft === 'number' && Number.isFinite(c.effectivePricePerSqft) && c.effectivePricePerSqft > 0) {
        validRateSum += c.effectivePricePerSqft;
        validRateCount++;
      }
    }
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(requestedPage, totalPages);
  const startIndex = (safePage - 1) * limit;
  const paginated = filtered.slice(startIndex, startIndex + limit);

  return {
    ok: true,
    data: paginated,
    total,
    allCount: allConfigs.length,
    stats: {
      totalConfigs: total,
      totalProjects: uniqueProjects.size,
      withFloorPlans,
      pricedCount,
      porCount,
      availableCount,
      avgEffectiveRate: validRateCount > 0 ? Math.round(validRateSum / validRateCount) : 0,
    },
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
}
