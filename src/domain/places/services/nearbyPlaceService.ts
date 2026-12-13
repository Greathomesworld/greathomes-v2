import {
  PlaceCategory,
  NearbyPlace,
  NearbyPlaceDto,
  PLACE_CATEGORY_REGISTRY,
} from '../entities';
import { PlaceRepository } from '../repositories/placeRepository';
import { placeRepository as defaultPlaceRepository } from '../../../infrastructure/repositories/placeProvider';
import { LatLng } from '../spatial/distance';
import {
  CoordinateSource,
  isValidCoordinate,
  ProjectLocationStatus,
  resolveProjectCoordinates,
} from '../../projects/viewModels/projectLocationViewModel';
import {
  ProjectRouteOriginInput,
  RoutingProviderId,
} from '../routing/types';
import {
  RoadRoutingService,
  roadRoutingService as defaultRoadRoutingService,
} from '../routing/roadRoutingService';
import {
  DEFAULT_CATEGORY_DISCOVERY_POLICIES,
  CategoryDiscoveryPolicy,
  detectHooghlyRiverCrossing,
  evaluateLocalityRelevance,
  getPlaceCoordinatePrecisionMeta,
  isEligibleOperationalPlace,
  isExactEntranceToEntrancePair,
  resolveGeographicCorridor,
  resolvePlaceCoordinatePrecisionStatus,
} from '../poiGovernance';

export interface NearbyPlaceServiceOptions {
  radiusKm?: number;
  category?: PlaceCategory | PlaceCategory[];
  limit?: number;
  routingService?: RoadRoutingService;
  /** Maximum number of POIs to enrich when using legacy per-place routing */
  maxRoutedPlaces?: number;
  /** Whether road-routing enrichment is permitted for this call */
  allowRoadRouting?: boolean;
  /** Overall wall-clock deadline in ms for road-routing enrichment before geodesic fallback */
  overallDeadlineMs?: number;
  /**
   * Use Tier 1 Matrix API (1 batched call for all selected candidates).
   * Defaults to true unless a legacy caller explicitly passes maxRoutedPlaces without useMatrixApi.
   */
  useMatrixApi?: boolean;
  /** Optional custom category discovery radius & balance policies */
  categoryPolicies?: Partial<Record<PlaceCategory, CategoryDiscoveryPolicy>>;
  /** Optional locality or corridor hint for corridor-aware relevance scoring */
  originLocalityName?: string | null;
  /** Disable category-aware radius caps (defaults to true = category-aware filtering active) */
  enforceCategoryPolicies?: boolean;
}

export type NearbyDiscoveryMode =
  | 'VERIFIED_PROJECT_DISCOVERY'
  | 'APPROXIMATE_LOCALITY_DISCOVERY'
  | 'AREA_LEVEL_DISCOVERY'
  | 'UNAVAILABLE';

export interface ProjectNearbyConnectivityResult {
  originStatus: ProjectLocationStatus;
  coordinateSource: CoordinateSource;
  hasVerifiedProjectCoordinates: boolean;
  canComputeExactProjectDistance: boolean;
  isApproximateOrigin?: boolean;
  discoveryMode?: NearbyDiscoveryMode;
  routingProvider: RoutingProviderId;
  isRoutingProviderConfigured: boolean;
  places: NearbyPlaceDto[];
  attribution: string | null;
  disclosureMessage: string | null;
}

/**
 * Selects locality-relevant, category-balanced verified & operational POIs.
 *
 * Rules:
 * 1. Strictly excludes unverified or non-operational POIs (e.g. UNDER_CONSTRUCTION).
 * 2. Applies category-specific radius policies so cross-city POIs (e.g., New Town POIs for
 *    Entally/Elgin/Konnagar) are never leaked into local results.
 * 3. Balances categories using per-category caps so METRO/HEALTHCARE/EDUCATION/AIRPORT/COMMERCIAL/RETAIL
 *    all get fair representation within the total candidate budget (~16–20 places).
 */
export function selectBalancedNearbyCandidates(params: {
  candidates: NearbyPlace[];
  origin: LatLng;
  originLocalityName?: string | null;
  limit: number;
  requestedCategories?: PlaceCategory[] | null;
  categoryPolicies?: Partial<Record<PlaceCategory, CategoryDiscoveryPolicy>>;
  enforceCategoryPolicies?: boolean;
}): Array<NearbyPlace & { relevanceScore: number; withinPreferredRadius: boolean }> {
  const {
    candidates,
    origin,
    originLocalityName,
    limit,
    requestedCategories,
    categoryPolicies,
    enforceCategoryPolicies = true,
  } = params;

  const originCorridor = resolveGeographicCorridor({
    latitude: origin.latitude,
    longitude: origin.longitude,
    localityHint: originLocalityName,
  });
  const scored: Array<NearbyPlace & { relevanceScore: number; withinPreferredRadius: boolean }> = [];

  for (const place of candidates) {
    if (!isEligibleOperationalPlace(place)) {
      continue;
    }

    if (
      requestedCategories &&
      requestedCategories.length > 0 &&
      !requestedCategories.includes(place.category)
    ) {
      continue;
    }

    const policy =
      categoryPolicies?.[place.category] ??
      DEFAULT_CATEGORY_DISCOVERY_POLICIES[place.category];

    if (enforceCategoryPolicies && policy && place.distanceKm > policy.maxRadiusKm) {
      continue;
    }

    const placeCorridor = resolveGeographicCorridor({
      latitude: place.latitude,
      longitude: place.longitude,
      localityHint: place.corridor ?? place.locality,
    });

    const relevance = evaluateLocalityRelevance({
      originCorridor,
      placeCorridor,
      category: place.category,
      distanceKm: place.distanceKm,
      policy,
    });

    if (enforceCategoryPolicies && !relevance.allowed) {
      continue;
    }

    const withinPreferredRadius = place.distanceKm <= policy.preferredRadiusKm;
    const proximityScore = Math.max(0, 10 - place.distanceKm);
    const relevanceScore = Number(
      (proximityScore * policy.priorityWeight + relevance.scoreBonus).toFixed(3)
    );

    scored.push({
      ...place,
      corridor: place.corridor ?? placeCorridor?.slug ?? undefined,
      relevanceScore,
      withinPreferredRadius,
    });
  }

  // Group by category and sort within each category by relevanceScore DESC, then distanceKm ASC
  const byCategory = new Map<
    PlaceCategory,
    Array<NearbyPlace & { relevanceScore: number; withinPreferredRadius: boolean }>
  >();

  for (const item of scored) {
    const bucket = byCategory.get(item.category) ?? [];
    bucket.push(item);
    byCategory.set(item.category, bucket);
  }

  for (const bucket of byCategory.values()) {
    bucket.sort(
      (a, b) =>
        b.relevanceScore - a.relevanceScore ||
        a.distanceKm - b.distanceKm ||
        a.name.localeCompare(b.name)
    );
  }

  // If caller requested a single category, return top N up to limit
  if (requestedCategories && requestedCategories.length === 1) {
    const onlyBucket = byCategory.get(requestedCategories[0]) ?? [];
    return onlyBucket.slice(0, limit);
  }

  // Balanced round-robin selection respecting each category's maxPerCategory cap
  const categoryOrder: PlaceCategory[] = [
    'METRO',
    'TRANSIT',
    'HEALTHCARE',
    'EDUCATION',
    'COMMERCIAL',
    'RETAIL',
    'DAILY_CONVENIENCE',
    'RECREATION',
    'AIRPORT',
    'LANDMARK',
  ];

  const selected: Array<NearbyPlace & { relevanceScore: number; withinPreferredRadius: boolean }> = [];
  const selectedIds = new Set<string>();
  const pickedCountByCategory = new Map<PlaceCategory, number>();

  // Pass 1: pick top items per category in priority rounds until limit or category caps reached
  let madeProgress = true;
  while (selected.length < limit && madeProgress) {
    madeProgress = false;
    for (const cat of categoryOrder) {
      if (selected.length >= limit) break;
      const bucket = byCategory.get(cat);
      if (!bucket || bucket.length === 0) continue;

      const policy = categoryPolicies?.[cat] ?? DEFAULT_CATEGORY_DISCOVERY_POLICIES[cat];
      const maxForCat = policy?.maxSelectedPerCategory ?? 3;
      const alreadyPicked = pickedCountByCategory.get(cat) ?? 0;
      if (alreadyPicked >= maxForCat) continue;

      const nextCandidate = bucket[alreadyPicked];
      if (!nextCandidate || selectedIds.has(nextCandidate.id)) continue;

      selected.push(nextCandidate);
      selectedIds.add(nextCandidate.id);
      pickedCountByCategory.set(cat, alreadyPicked + 1);
      madeProgress = true;
    }
  }

  // Final initial ordering: distance ascending (will be re-ranked by road travel time after Matrix routing)
  selected.sort((a, b) => a.distanceKm - b.distanceKm || b.relevanceScore - a.relevanceScore);
  return selected.slice(0, limit);
}

/**
 * Re-ranks routed nearby places by actual road travel time / road distance while
 * preserving verified geodesic fallbacks cleanly after routed items within comparable proximity.
 */
export function rerankPlacesAfterRouting(places: NearbyPlaceDto[]): NearbyPlaceDto[] {
  return [...places].sort((a, b) => {
    const aTime =
      a.isRoadRouteAvailable && typeof a.estimatedDurationMinutes === 'number'
        ? a.estimatedDurationMinutes
        : null;
    const bTime =
      b.isRoadRouteAvailable && typeof b.estimatedDurationMinutes === 'number'
        ? b.estimatedDurationMinutes
        : null;

    if (aTime !== null && bTime !== null) {
      if (aTime !== bTime) return aTime - bTime;
      const aDist = a.routeDistanceKm ?? a.distanceKm;
      const bDist = b.routeDistanceKm ?? b.distanceKm;
      return aDist - bDist;
    }

    if (aTime !== null && bTime === null) {
      return -1;
    }
    if (aTime === null && bTime !== null) {
      return 1;
    }

    return a.distanceKm - b.distanceKm;
  });
}

export class NearbyPlaceService {
  constructor(
    private repo: PlaceRepository = defaultPlaceRepository,
    private routingService: RoadRoutingService = defaultRoadRoutingService
  ) {}

  /**
   * Resolves nearby places from an arbitrary (non-project-verified) coordinate.
   * Never classifies arbitrary coordinates as VERIFIED_PROJECT_LOCATION, never
   * invokes upstream road routing, and sets hasVerifiedProjectCoordinates and
   * isExactEntranceToEntrance to false.
   */
  async getArbitraryCoordinateConnectivity(
    origin: LatLng | null | undefined,
    options?: NearbyPlaceServiceOptions
  ): Promise<ProjectNearbyConnectivityResult> {
    if (!origin || !isValidCoordinate(origin.latitude, origin.longitude)) {
      return {
        originStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        isApproximateOrigin: false,
        discoveryMode: 'UNAVAILABLE',
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: [],
        attribution: null,
        disclosureMessage: 'Valid coordinates are required for nearby landmark lookup.',
      };
    }

    const radiusKm = options?.radiusKm ?? 15;
    const limit = options?.limit ?? 18;
    const requestedCategories = options?.category
      ? Array.isArray(options.category)
        ? options.category
        : [options.category]
      : null;

    const rawPlaces = await this.repo.findNearby({
      origin,
      radiusKm,
      category: options?.category,
      limit: Math.max(limit * 4, 80),
      verifiedOnly: true,
      operationalOnly: true,
    });

    const selected = selectBalancedNearbyCandidates({
      candidates: rawPlaces,
      origin,
      originLocalityName: options?.originLocalityName,
      limit,
      requestedCategories,
      categoryPolicies: options?.categoryPolicies,
      enforceCategoryPolicies: options?.enforceCategoryPolicies ?? false,
    });

    const disclosureMessage =
      'Arbitrary coordinate lookup returns straight-line geodesic distances only. Destination coordinate precision is labeled per landmark. Pass a verified projectId or projectSlug for project road-route connectivity.';

    const places: NearbyPlaceDto[] = selected.map((p) => {
      const categoryDisplay =
        PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;
      const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
        p.coordinatePrecisionStatus
      );
      const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
      const riverCrossing = detectHooghlyRiverCrossing(origin, p);
      const baseDisclosure =
        coordinatePrecisionStatus === 'VERIFIED_ENTRANCE'
          ? 'Straight-line distance from arbitrary coordinate to verified landmark entrance.'
          : precisionMeta.geodesicDisclosure;
      const effectiveDisclosure =
        riverCrossing.crossesRiver &&
        riverCrossing.disclosure &&
        !baseDisclosure.includes('Hooghly River')
          ? `${baseDisclosure} ${riverCrossing.disclosure}`
          : baseDisclosure;

      return {
        id: p.id,
        name: p.name,
        category: p.category,
        categoryDisplay,
        latitude: p.latitude,
        longitude: p.longitude,
        address: p.address,
        locality: p.locality,
        corridor: p.corridor,
        city: p.city,
        isVerified: p.isVerified,
        operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
        importanceTier: p.importanceTier,
        sourceProvider: p.sourceProvider,
        coordinatePrecisionStatus,
        isExactEntranceToEntrance: false,
        distanceKm: p.distanceKm,
        formattedDistance: p.formattedDistance,
        distanceMetric: 'GEODESIC_STRAIGHT_LINE',
        routeStatus: 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE',
        isRoadRouteAvailable: false,
        routeDistanceKm: null,
        formattedRouteDistance: null,
        estimatedDurationMinutes: null,
        estimatedDurationSeconds: null,
        formattedDuration: null,
        geodesicDistanceKm: p.distanceKm,
        formattedGeodesicDistance: p.formattedDistance,
        routingProvider: 'NONE',
        attribution: null,
        isApproximateOrigin: true,
        disclosureMessage: effectiveDisclosure,
        relevanceScore: p.relevanceScore,
        withinPreferredRadius: p.withinPreferredRadius,
      };
    });

    return {
      originStatus: 'UNVERIFIED_COORDINATES',
      coordinateSource: 'NONE',
      hasVerifiedProjectCoordinates: false,
      canComputeExactProjectDistance: false,
      isApproximateOrigin: true,
      discoveryMode: 'APPROXIMATE_LOCALITY_DISCOVERY',
      routingProvider: 'NONE',
      isRoutingProviderConfigured: false,
      places,
      attribution: null,
      disclosureMessage,
    };
  }

  /**
   * Resolves nearby places from arbitrary origin coordinates.
   * Always treats raw lat/lng queries as unverified origins (never VERIFIED_PROJECT_LOCATION),
   * returning straight-line geodesic distances with isExactEntranceToEntrance = false.
   */
  async getNearbyPlaces(
    origin: LatLng | null | undefined,
    options?: NearbyPlaceServiceOptions
  ): Promise<NearbyPlaceDto[]> {
    const connectivity = await this.getArbitraryCoordinateConnectivity(origin, options);
    return connectivity.places;
  }

  /**
   * Unified Discovery Engine for Location Landing Pages (locality centroid origin).
   * Uses the exact same category-aware & corridor-aware POI selection rules as Project pages,
   * never calls road routing on approximate centroids, and explicitly labels all distances as
   * approximate straight-line distances from the locality centre.
   */
  async getLocationCentroidConnectivity(
    location: {
      id?: string;
      name?: string;
      slug?: string;
      latitude?: number | null;
      longitude?: number | null;
    } | null | undefined,
    options?: {
      limit?: number;
      category?: PlaceCategory | PlaceCategory[];
      categoryPolicies?: Partial<Record<PlaceCategory, CategoryDiscoveryPolicy>>;
    }
  ): Promise<ProjectNearbyConnectivityResult> {
    if (
      !location ||
      !isValidCoordinate(location.latitude ?? null, location.longitude ?? null)
    ) {
      return {
        originStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        isApproximateOrigin: true,
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: [],
        attribution: null,
        disclosureMessage:
          'Locality coordinates are currently unavailable for connectivity discovery.',
      };
    }

    const origin: LatLng = {
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
    };
    const requestedCategories = options?.category
      ? Array.isArray(options.category)
        ? options.category
        : [options.category]
      : null;
    const limit = options?.limit ?? 18;

    // Query with 35 km outer bound so AIRPORT (up to 35 km) can be evaluated while all
    // local categories are strictly capped by their category-specific policy (3–10 km).
    const rawPlaces = await this.repo.findNearby({
      origin,
      radiusKm: 35,
      category: options?.category,
      limit: 120,
      verifiedOnly: true,
      operationalOnly: true,
    });

    const balanced = selectBalancedNearbyCandidates({
      candidates: rawPlaces,
      origin,
      originLocalityName: location.name ?? location.slug,
      limit,
      requestedCategories,
      categoryPolicies: options?.categoryPolicies,
      enforceCategoryPolicies: true,
    });

    const baseDisclosure = location.name
      ? `Approximate straight-line distance from ${location.name} locality centre.`
      : 'Approximate straight-line distance from locality centre.';

    const places: NearbyPlaceDto[] = balanced.map((p) => {
      const categoryDisplay =
        PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;
      const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
        p.coordinatePrecisionStatus
      );
      const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
      const riverCrossing = detectHooghlyRiverCrossing(origin, p);
      const disclosureParts = [baseDisclosure];
      if (!precisionMeta.isVerifiedEntrance && precisionMeta.routeDisclosure) {
        disclosureParts.push(precisionMeta.routeDisclosure);
      }
      if (riverCrossing.crossesRiver && riverCrossing.disclosure) {
        disclosureParts.push(riverCrossing.disclosure);
      }
      const itemDisclosure = disclosureParts.join(' ');
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        categoryDisplay,
        latitude: p.latitude,
        longitude: p.longitude,
        address: p.address,
        locality: p.locality,
        corridor: p.corridor,
        city: p.city,
        isVerified: p.isVerified,
        operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
        importanceTier: p.importanceTier,
        sourceProvider: p.sourceProvider,
        coordinatePrecisionStatus,
        isExactEntranceToEntrance: false,
        distanceKm: p.distanceKm,
        formattedDistance: p.formattedDistance,
        distanceMetric: 'GEODESIC_STRAIGHT_LINE',
        routeStatus: 'ORIGIN_APPROXIMATE_NOT_ELIGIBLE',
        isRoadRouteAvailable: false,
        routeDistanceKm: null,
        formattedRouteDistance: null,
        estimatedDurationMinutes: null,
        estimatedDurationSeconds: null,
        formattedDuration: null,
        geodesicDistanceKm: p.distanceKm,
        formattedGeodesicDistance: p.formattedDistance,
        routingProvider: 'NONE',
        attribution: null,
        disclosureMessage: itemDisclosure,
        relevanceScore: p.relevanceScore,
        withinPreferredRadius: p.withinPreferredRadius,
      };
    });

    const disclosure = baseDisclosure;

    return {
      originStatus: 'APPROXIMATE_LOCATION',
      coordinateSource: 'LOCATION',
      hasVerifiedProjectCoordinates: false,
      canComputeExactProjectDistance: false,
      isApproximateOrigin: true,
      routingProvider: 'NONE',
      isRoutingProviderConfigured: false,
      places,
      attribution: null,
      disclosureMessage: disclosure,
    };
  }

  /**
   * Resolves nearby places and road-route connectivity for a project origin while strictly
   * enforcing the 3-state coordinate integrity model:
   * - VERIFIED_PROJECT_LOCATION: Resolves locality-relevant, category-balanced verified &
   *   operational POIs and enriches them with Tier 1 Matrix road distances & driving times.
   * - APPROXIMATE_LOCATION: Does NOT request routes or present locality-centroid distances as
   *   exact project distances. Returns an explicit disclosure message.
   * - LOCATION_UNAVAILABLE: Returns an empty list with an explicit unavailable status.
   */
  async getProjectNearbyConnectivity(
    originInput: ProjectRouteOriginInput | null | undefined,
    options?: NearbyPlaceServiceOptions
  ): Promise<ProjectNearbyConnectivityResult> {
    const activeRoutingService = options?.routingService ?? this.routingService;
    const routingProvider = activeRoutingService.getProviderId();
    const isRoutingProviderConfigured = activeRoutingService.isProviderConfigured();

    if (!originInput) {
      return {
        originStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        discoveryMode: 'UNAVAILABLE',
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: [],
        attribution: null,
        disclosureMessage:
          'Exact project coordinates are currently unavailable. Nearby places, distances and driving times will appear once the project location is verified.',
      };
    }

    const resolved = resolveProjectCoordinates(originInput, originInput.location);
    const effectiveStatus = originInput.locationStatus ?? resolved.locationStatus;
    const effectiveSource = originInput.coordinateSource ?? resolved.source;

    if (effectiveStatus === 'LOCATION_UNAVAILABLE' || effectiveSource === 'NONE') {
      return {
        originStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        discoveryMode: 'UNAVAILABLE',
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: [],
        attribution: null,
        disclosureMessage:
          'Exact project coordinates are currently unavailable. Nearby places, distances and driving times will appear once the project location is verified.',
      };
    }

    const {
      radiusKm = 35,
      category,
      limit = 18,
      maxRoutedPlaces,
      allowRoadRouting = true,
      overallDeadlineMs = 3000,
      categoryPolicies,
      originLocalityName,
      enforceCategoryPolicies = true,
    } = options || {};

    const requestedCategories = category
      ? Array.isArray(category)
        ? category
        : [category]
      : null;

    // Helper for Part 4.7: Approximate locality / area-level discovery with ZERO exact project
    // distances and ZERO road routing calls.
    const buildApproximateAreaDiscovery = async (
      mode: 'APPROXIMATE_LOCALITY_DISCOVERY' | 'AREA_LEVEL_DISCOVERY',
      anchorOrigin: LatLng | null,
      originStatus: 'UNVERIFIED_COORDINATES' | 'APPROXIMATE_LOCATION',
      coordinateSource: CoordinateSource,
      disclosureMessage: string
    ): Promise<ProjectNearbyConnectivityResult> => {
      if (!anchorOrigin || !isValidCoordinate(anchorOrigin.latitude, anchorOrigin.longitude)) {
        return {
          originStatus,
          coordinateSource,
          hasVerifiedProjectCoordinates: false,
          canComputeExactProjectDistance: false,
          isApproximateOrigin: true,
          discoveryMode: mode,
          routingProvider: 'NONE',
          isRoutingProviderConfigured: false,
          places: [],
          attribution: null,
          disclosureMessage,
        };
      }

      const queryRadiusKm = enforceCategoryPolicies ? Math.max(radiusKm, 35) : radiusKm;
      const rawFetched = await this.repo.findNearby({
        origin: anchorOrigin,
        radiusKm: queryRadiusKm,
        category,
        limit: Math.max(limit * 4, 80),
        verifiedOnly: true,
        operationalOnly: true,
      });

      const selectedPlaces = selectBalancedNearbyCandidates({
        candidates: rawFetched,
        origin: anchorOrigin,
        originLocalityName: originLocalityName ?? originInput.location?.name ?? originInput.location?.slug,
        limit,
        requestedCategories,
        categoryPolicies,
        enforceCategoryPolicies,
      });

      const areaPlaces: NearbyPlaceDto[] = selectedPlaces.map((p) => {
        const categoryDisplay =
          PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;
        const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
          p.coordinatePrecisionStatus
        );
        const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
        const destinationPrecisionNote =
          precisionMeta.routeDisclosure ||
          `Destination precision: ${precisionMeta.badgeLabel}.`;
        const itemDisclosure = `${disclosureMessage} ${destinationPrecisionNote}`;
        return {
          id: p.id,
          name: p.name,
          category: p.category,
          categoryDisplay,
          latitude: p.latitude,
          longitude: p.longitude,
          address: p.address,
          locality: p.locality,
          corridor: p.corridor,
          city: p.city,
          isVerified: p.isVerified,
          operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
          importanceTier: p.importanceTier,
          sourceProvider: p.sourceProvider,
          coordinatePrecisionStatus,
          isExactEntranceToEntrance: false,
          // Strictly suppress exact project distances for unverified/approximate origins
          distanceKm: 0,
          formattedDistance:
            mode === 'APPROXIMATE_LOCALITY_DISCOVERY' ? 'Approximate area' : 'Area landmark',
          distanceMetric: 'UNAVAILABLE',
          routeStatus:
            originStatus === 'UNVERIFIED_COORDINATES'
              ? 'ORIGIN_UNVERIFIED_NOT_ELIGIBLE'
              : 'ORIGIN_APPROXIMATE_NOT_ELIGIBLE',
          isRoadRouteAvailable: false,
          routeDistanceKm: null,
          formattedRouteDistance: null,
          estimatedDurationMinutes: null,
          estimatedDurationSeconds: null,
          formattedDuration: null,
          geodesicDistanceKm: null,
          formattedGeodesicDistance: null,
          routingProvider: 'NONE',
          attribution: null,
          isApproximateOrigin: true,
          disclosureMessage: itemDisclosure,
          relevanceScore: p.relevanceScore,
          withinPreferredRadius: p.withinPreferredRadius,
        };
      });

      return {
        originStatus,
        coordinateSource,
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        isApproximateOrigin: true,
        discoveryMode: mode,
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: areaPlaces,
        attribution: null,
        disclosureMessage,
      };
    };

    if (effectiveStatus === 'UNVERIFIED_COORDINATES') {
      const locLat = originInput.location?.latitude;
      const locLng = originInput.location?.longitude;
      const hasLocCentroid =
        isValidCoordinate(locLat, locLng) && locLat !== null && locLat !== undefined && locLng !== null && locLng !== undefined;
      const anchorOrigin: LatLng | null = hasLocCentroid
        ? { latitude: Number(locLat), longitude: Number(locLng) }
        : resolved.latitude !== null && resolved.longitude !== null
          ? { latitude: resolved.latitude, longitude: resolved.longitude }
          : null;
      const locName = originInput.location?.name;
      return buildApproximateAreaDiscovery(
        'APPROXIMATE_LOCALITY_DISCOVERY',
        anchorOrigin,
        'UNVERIFIED_COORDINATES',
        'PROJECT',
        locName
          ? `Showing approximate locality landmarks around ${locName}. Project site coordinates await verification, so exact project distances and driving routes are disabled.`
          : 'Showing approximate locality landmarks only. Project site coordinates await verification, so exact project distances and driving routes are disabled.'
      );
    }

    if (
      effectiveStatus === 'APPROXIMATE_LOCATION' ||
      effectiveSource === 'LOCATION' ||
      originInput.hasVerifiedProjectCoordinates === false
    ) {
      const locName = originInput.location?.name;
      const anchorOrigin: LatLng | null =
        resolved.latitude !== null && resolved.longitude !== null
          ? { latitude: resolved.latitude, longitude: resolved.longitude }
          : null;
      return buildApproximateAreaDiscovery(
        'AREA_LEVEL_DISCOVERY',
        anchorOrigin,
        'APPROXIMATE_LOCATION',
        'LOCATION',
        locName
          ? `Showing area-level landmarks for ${locName}. Only approximate locality coordinates are on file, so exact project distances and driving routes are disabled until the project site pin is verified.`
          : 'Showing area-level landmarks only. Exact project distances and driving routes are disabled until the project site pin is verified.'
      );
    }

    if (
      effectiveStatus !== 'VERIFIED_PROJECT_LOCATION' ||
      !resolved.hasVerifiedProjectCoordinates ||
      resolved.latitude === null ||
      resolved.longitude === null
    ) {
      return {
        originStatus: 'LOCATION_UNAVAILABLE',
        coordinateSource: 'NONE',
        hasVerifiedProjectCoordinates: false,
        canComputeExactProjectDistance: false,
        discoveryMode: 'UNAVAILABLE',
        routingProvider: 'NONE',
        isRoutingProviderConfigured: false,
        places: [],
        attribution: null,
        disclosureMessage:
          'Exact project coordinates are currently unavailable. Nearby places, distances and driving times will appear once the project location is verified.',
      };
    }

    // Case A: VERIFIED_PROJECT_LOCATION
    // Use Tier 1 Matrix API by default unless legacy per-place cap (`maxRoutedPlaces`) was
    // explicitly specified without opting into `useMatrixApi: true`.
    // Strictly respect `allowRoadRouting === false` — cannot be bypassed via useMatrixApi or injected routingService.
    const effectiveAllowRoadRouting = allowRoadRouting !== false;
    const shouldUseMatrixApi =
      effectiveAllowRoadRouting &&
      (options?.useMatrixApi !== undefined
        ? options.useMatrixApi
        : maxRoutedPlaces === undefined);

    const origin: LatLng = {
      latitude: resolved.latitude,
      longitude: resolved.longitude,
    };

    const queryRadiusKm = enforceCategoryPolicies ? Math.max(radiusKm, 35) : radiusKm;
    const rawFetched = await this.repo.findNearby({
      origin,
      radiusKm: queryRadiusKm,
      category,
      limit: Math.max(limit * 4, 80),
      verifiedOnly: true,
      operationalOnly: true,
    });

    const selectedPlaces = selectBalancedNearbyCandidates({
      candidates: rawFetched,
      origin,
      originLocalityName: originLocalityName ?? originInput.location?.name ?? originInput.location?.slug,
      limit,
      requestedCategories,
      categoryPolicies,
      enforceCategoryPolicies,
    });

    const buildGeodesicFallbackDto = (
      p: (typeof selectedPlaces)[number],
      routeStatus: NearbyPlaceDto['routeStatus'] = 'PROVIDER_UNCONFIGURED',
      provider: RoutingProviderId = 'NONE',
      disclosure?: string | null
    ): NearbyPlaceDto => {
      const categoryDisplay =
        PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;
      const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
        p.coordinatePrecisionStatus
      );
      const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
      const isExactEntranceToEntrance = isExactEntranceToEntrancePair(
        'VERIFIED_PROJECT_LOCATION',
        coordinatePrecisionStatus
      );
      const precisionQualification =
        coordinatePrecisionStatus !== 'VERIFIED_ENTRANCE'
          ? precisionMeta.routeDisclosure || precisionMeta.geodesicDisclosure
          : null;
      const baseDisclosure = disclosure
        ? precisionQualification &&
          !disclosure.toLowerCase().includes(precisionQualification.toLowerCase().slice(0, 24))
          ? `${disclosure} ${precisionQualification}`
          : disclosure
        : precisionMeta.geodesicDisclosure;
      const riverCrossing = detectHooghlyRiverCrossing(origin, p);
      const effectiveDisclosure =
        riverCrossing.crossesRiver &&
        riverCrossing.disclosure &&
        !baseDisclosure.includes('Hooghly River')
          ? `${baseDisclosure} ${riverCrossing.disclosure}`
          : baseDisclosure;
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        categoryDisplay,
        latitude: p.latitude,
        longitude: p.longitude,
        address: p.address,
        locality: p.locality,
        corridor: p.corridor,
        city: p.city,
        isVerified: p.isVerified,
        operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
        importanceTier: p.importanceTier,
        sourceProvider: p.sourceProvider,
        coordinatePrecisionStatus,
        isExactEntranceToEntrance,
        distanceKm: p.distanceKm,
        formattedDistance: p.formattedDistance,
        distanceMetric: 'GEODESIC_STRAIGHT_LINE',
        routeStatus,
        isRoadRouteAvailable: false,
        routeDistanceKm: null,
        formattedRouteDistance: null,
        estimatedDurationMinutes: null,
        estimatedDurationSeconds: null,
        formattedDuration: null,
        geodesicDistanceKm: p.distanceKm,
        formattedGeodesicDistance: p.formattedDistance,
        routingProvider: provider,
        attribution: null,
        disclosureMessage: effectiveDisclosure,
        relevanceScore: p.relevanceScore,
        withinPreferredRadius: p.withinPreferredRadius,
      };
    };

    const enrichedPlaces: NearbyPlaceDto[] = selectedPlaces.map((p) =>
      buildGeodesicFallbackDto(p)
    );

    if (!effectiveAllowRoadRouting || selectedPlaces.length === 0) {
      return {
        originStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        hasVerifiedProjectCoordinates: true,
        canComputeExactProjectDistance: true,
        discoveryMode: 'VERIFIED_PROJECT_DISCOVERY',
        routingProvider: effectiveAllowRoadRouting ? routingProvider : 'NONE',
        isRoutingProviderConfigured: effectiveAllowRoadRouting ? isRoutingProviderConfigured : false,
        places: enrichedPlaces,
        attribution: null,
        disclosureMessage: null,
      };
    }

    const normalizedOrigin: ProjectRouteOriginInput = {
      projectId: originInput.projectId,
      projectSlug: originInput.projectSlug,
      projectName: originInput.projectName,
      projectLatitude: resolved.latitude,
      projectLongitude: resolved.longitude,
      latitude: resolved.latitude,
      longitude: resolved.longitude,
      locationStatus: 'VERIFIED_PROJECT_LOCATION',
      coordinateSource: 'PROJECT',
      hasVerifiedProjectCoordinates: true,
      location: originInput.location,
    };

    let activeAttribution: string | null = null;
    const effectiveOverallDeadlineMs =
      Number.isFinite(overallDeadlineMs) && overallDeadlineMs > 0
        ? overallDeadlineMs
        : 3000;

    // -------------------------------------------------------------------------
    // TIER 1 PATH: Single Batched Matrix API Call for all selected candidates
    // -------------------------------------------------------------------------
    if (shouldUseMatrixApi && isRoutingProviderConfigured) {
      const destInputs = selectedPlaces.map((p) => ({
        destinationId: p.id,
        name: p.name,
        latitude: p.latitude,
        longitude: p.longitude,
        coordinatePrecisionStatus: resolvePlaceCoordinatePrecisionStatus(
          p.coordinatePrecisionStatus
        ),
      }));

      let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
      const deadlinePromise = new Promise<'DEADLINE_EXCEEDED'>((resolve) => {
        deadlineTimer = setTimeout(
          () => resolve('DEADLINE_EXCEEDED'),
          Math.max(10, effectiveOverallDeadlineMs)
        );
      });

      try {
        const outcome = await Promise.race([
          activeRoutingService
            .getProjectRoadRoutesMatrix(normalizedOrigin, destInputs, {
              timeoutMs: effectiveOverallDeadlineMs,
            })
            .then((matrixResults) => ({ kind: 'COMPLETED' as const, matrixResults })),
          deadlinePromise.then(() => ({ kind: 'DEADLINE_EXCEEDED' as const })),
        ]);

        if (outcome.kind === 'DEADLINE_EXCEEDED') {
          for (let i = 0; i < selectedPlaces.length; i++) {
            enrichedPlaces[i] = buildGeodesicFallbackDto(
              selectedPlaces[i],
              'PROVIDER_TIMEOUT',
              routingProvider,
              'Road-routing deadline exceeded; falling back to straight-line geodesic distance.'
            );
          }
        } else {
          outcome.matrixResults.forEach((routeResult, idx) => {
            const p = selectedPlaces[idx];
            if (!p) return;
            const categoryDisplay =
              PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;

            if (
              routeResult.isRoadRouteAvailable &&
              routeResult.routeStatus === 'ROUTE_AVAILABLE' &&
              routeResult.routeDistanceKm !== null &&
              routeResult.formattedRouteDistance !== null
            ) {
              if (routeResult.attribution && !activeAttribution) {
                activeAttribution = routeResult.attribution;
              }
              const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
                p.coordinatePrecisionStatus
              );
              const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
              const isExactEntranceToEntrance = isExactEntranceToEntrancePair(
                'VERIFIED_PROJECT_LOCATION',
                coordinatePrecisionStatus
              );
              enrichedPlaces[idx] = {
                id: p.id,
                name: p.name,
                category: p.category,
                categoryDisplay,
                latitude: p.latitude,
                longitude: p.longitude,
                address: p.address,
                locality: p.locality,
                corridor: p.corridor,
                city: p.city,
                isVerified: p.isVerified,
                operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
                importanceTier: p.importanceTier,
                sourceProvider: p.sourceProvider,
                coordinatePrecisionStatus,
                isExactEntranceToEntrance,
                distanceKm: routeResult.routeDistanceKm,
                formattedDistance: routeResult.formattedRouteDistance,
                distanceMetric: 'ROAD_ROUTE',
                routeStatus: routeResult.routeStatus,
                isRoadRouteAvailable: true,
                routeDistanceKm: routeResult.routeDistanceKm,
                formattedRouteDistance: routeResult.formattedRouteDistance,
                estimatedDurationMinutes: routeResult.estimatedDurationMinutes,
                estimatedDurationSeconds: routeResult.estimatedDurationSeconds,
                formattedDuration: routeResult.formattedDuration,
                geodesicDistanceKm: p.distanceKm,
                formattedGeodesicDistance: p.formattedDistance,
                routingProvider: routeResult.provider,
                attribution: routeResult.attribution,
                disclosureMessage: precisionMeta.routeDisclosure,
                relevanceScore: p.relevanceScore,
                withinPreferredRadius: p.withinPreferredRadius,
              };
            } else {
              enrichedPlaces[idx] = buildGeodesicFallbackDto(
                p,
                routeResult.routeStatus,
                routeResult.provider,
                routeResult.disclosureMessage
              );
            }
          });
        }
      } finally {
        if (deadlineTimer) clearTimeout(deadlineTimer);
      }

      return {
        originStatus: 'VERIFIED_PROJECT_LOCATION',
        coordinateSource: 'PROJECT',
        hasVerifiedProjectCoordinates: true,
        canComputeExactProjectDistance: true,
        discoveryMode: 'VERIFIED_PROJECT_DISCOVERY',
        routingProvider,
        isRoutingProviderConfigured,
        places: rerankPlacesAfterRouting(enrichedPlaces),
        attribution: activeAttribution,
        disclosureMessage: null,
      };
    }

    // -------------------------------------------------------------------------
    // LEGACY / PER-PLACE BOUNDED PATH (used when maxRoutedPlaces is explicitly passed or provider unconfigured)
    // -------------------------------------------------------------------------
    const effectiveMaxRouted = maxRoutedPlaces ?? 9;
    const boundedRoutedCap = isRoutingProviderConfigured
      ? Math.max(0, Math.min(selectedPlaces.length, limit, effectiveMaxRouted))
      : selectedPlaces.length;

    const startedAtMs = Date.now();
    const batchSize = 3;
    const resolvedIndices = new Set<number>();

    for (let i = 0; i < boundedRoutedCap; i += batchSize) {
      const elapsedMs = Date.now() - startedAtMs;
      const remainingMs = effectiveOverallDeadlineMs - elapsedMs;

      if (isRoutingProviderConfigured && remainingMs <= 0) {
        for (let k = i; k < boundedRoutedCap; k++) {
          if (!resolvedIndices.has(k)) {
            enrichedPlaces[k] = buildGeodesicFallbackDto(
              selectedPlaces[k],
              'PROVIDER_TIMEOUT',
              routingProvider,
              'Road-routing deadline exceeded; falling back to straight-line geodesic distance.'
            );
          }
        }
        break;
      }

      const batchSlice = selectedPlaces.slice(i, Math.min(i + batchSize, boundedRoutedCap));
      const batchPromises = batchSlice.map(async (p, batchIdx) => {
        const globalIdx = i + batchIdx;
        const categoryDisplay =
          PLACE_CATEGORY_REGISTRY[p.category]?.shortLabel || p.categoryDisplay;

        const coordinatePrecisionStatus = resolvePlaceCoordinatePrecisionStatus(
          p.coordinatePrecisionStatus
        );
        const precisionMeta = getPlaceCoordinatePrecisionMeta(coordinatePrecisionStatus);
        const isExactEntranceToEntrance = isExactEntranceToEntrancePair(
          'VERIFIED_PROJECT_LOCATION',
          coordinatePrecisionStatus
        );

        const routeResult = await activeRoutingService.getProjectRoadRoute(
          normalizedOrigin,
          {
            destinationId: p.id,
            name: p.name,
            latitude: p.latitude,
            longitude: p.longitude,
            coordinatePrecisionStatus,
          },
          isRoutingProviderConfigured
            ? { timeoutMs: Math.max(50, remainingMs) }
            : undefined
        );

        if (
          routeResult.isRoadRouteAvailable &&
          routeResult.routeStatus === 'ROUTE_AVAILABLE' &&
          routeResult.routeDistanceKm !== null &&
          routeResult.formattedRouteDistance !== null
        ) {
          if (routeResult.attribution && !activeAttribution) {
            activeAttribution = routeResult.attribution;
          }

          enrichedPlaces[globalIdx] = {
            id: p.id,
            name: p.name,
            category: p.category,
            categoryDisplay,
            latitude: p.latitude,
            longitude: p.longitude,
            address: p.address,
            locality: p.locality,
            corridor: p.corridor,
            city: p.city,
            isVerified: p.isVerified,
            operationalStatus: p.operationalStatus ?? 'OPERATIONAL',
            importanceTier: p.importanceTier,
            sourceProvider: p.sourceProvider,
            coordinatePrecisionStatus,
            isExactEntranceToEntrance,
            distanceKm: routeResult.routeDistanceKm,
            formattedDistance: routeResult.formattedRouteDistance,
            distanceMetric: 'ROAD_ROUTE',
            routeStatus: routeResult.routeStatus,
            isRoadRouteAvailable: true,
            routeDistanceKm: routeResult.routeDistanceKm,
            formattedRouteDistance: routeResult.formattedRouteDistance,
            estimatedDurationMinutes: routeResult.estimatedDurationMinutes,
            estimatedDurationSeconds: routeResult.estimatedDurationSeconds,
            formattedDuration: routeResult.formattedDuration,
            geodesicDistanceKm: p.distanceKm,
            formattedGeodesicDistance: p.formattedDistance,
            routingProvider: routeResult.provider,
            attribution: routeResult.attribution,
            disclosureMessage: precisionMeta.routeDisclosure,
            relevanceScore: p.relevanceScore,
            withinPreferredRadius: p.withinPreferredRadius,
          };
        } else {
          enrichedPlaces[globalIdx] = buildGeodesicFallbackDto(
            p,
            routeResult.routeStatus,
            routeResult.provider,
            routeResult.disclosureMessage
          );
        }
        resolvedIndices.add(globalIdx);
      });

      if (!isRoutingProviderConfigured) {
        await Promise.all(batchPromises);
        continue;
      }

      let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
      const deadlineRacePromise = new Promise<'DEADLINE_EXCEEDED'>((resolve) => {
        deadlineTimer = setTimeout(
          () => resolve('DEADLINE_EXCEEDED'),
          Math.max(10, remainingMs)
        );
      });

      try {
        const outcome = await Promise.race([
          Promise.all(batchPromises).then(() => 'COMPLETED' as const),
          deadlineRacePromise,
        ]);

        if (outcome === 'DEADLINE_EXCEEDED') {
          for (let k = i; k < boundedRoutedCap; k++) {
            if (!resolvedIndices.has(k)) {
              enrichedPlaces[k] = buildGeodesicFallbackDto(
                selectedPlaces[k],
                'PROVIDER_TIMEOUT',
                routingProvider,
                'Road-routing deadline exceeded; falling back to straight-line geodesic distance.'
              );
            }
          }
          break;
        }
      } finally {
        if (deadlineTimer) {
          clearTimeout(deadlineTimer);
        }
      }
    }

    return {
      originStatus: 'VERIFIED_PROJECT_LOCATION',
      coordinateSource: 'PROJECT',
      hasVerifiedProjectCoordinates: true,
      canComputeExactProjectDistance: true,
      discoveryMode: 'VERIFIED_PROJECT_DISCOVERY',
      routingProvider,
      isRoutingProviderConfigured,
      places: enrichedPlaces,
      attribution: activeAttribution,
      disclosureMessage: null,
    };
  }

  /**
   * Returns list of unique categories available in the registry.
   */
  getRegisteredCategories(): {
    key: PlaceCategory;
    label: string;
    shortLabel: string;
    icon: string;
  }[] {
    return Object.values(PLACE_CATEGORY_REGISTRY).map((c) => ({
      key: c.key,
      label: c.label,
      shortLabel: c.shortLabel,
      icon: c.icon,
    }));
  }
}

export const nearbyPlaceService = new NearbyPlaceService();
