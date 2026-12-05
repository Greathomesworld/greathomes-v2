export const LOCATION_RETENTION_POLICY = {
  ANONYMOUS_TELEMETRY_DAYS: 90,
  IP_GEO_DAYS: 180,
  PRECISE_GPS_DAYS: 30,
  CONSENT_RECORD_DAYS: 365,
} as const;

export const GPS_MOVEMENT_POLICY = {
  SIGNIFICANT_MOVE_KM: 1.5,
  MIN_RECORDABLE_MOVE_KM: 0.25,
  MIN_UPDATE_INTERVAL_MS: 30_000,
  MAX_ACCEPTABLE_ACCURACY_METERS: 2000,
  CONSENT_POLICY_VERSION: 'phase7-v1',
} as const;

export type LocationSourceType =
  | 'IP_EDGE'
  | 'IP_FALLBACK'
  | 'BROWSER_GPS'
  | 'MANUAL_SELECTION';

export type LocationConsentStatus =
  | 'NOT_ASKED'
  | 'GRANTED'
  | 'DENIED'
  | 'REVOKED'
  | 'EXPIRED';

export type LocationTriggerContext =
  | 'FIRST_VISIT_BANNER'
  | 'SEARCH_BAR'
  | 'FIND_NEAR_ME'
  | 'NEARBY_PAGE'
  | 'DISCOVERY_FILTER'
  | 'PROJECT_DETAIL'
  | 'ACCOUNT_PREFERENCES'
  | 'SESSION_WATCH';

export interface ResolvedIpGeo {
  sourceType: 'IP_EDGE' | 'IP_FALLBACK';
  sourceHeader: string;
  countryCode: string | null;
  countryName: string | null;
  regionCode: string | null;
  regionName: string | null;
  city: string | null;
  postalCode: string | null;
  timezone: string | null;
  approxLatitude: number | null;
  approxLongitude: number | null;
  isLocalNetwork: boolean;
}

export interface VisitorLocationEntity {
  id: string;
  visitorId: string;
  sessionId: string | null;
  customerId: string | null;
  sourceType: LocationSourceType;
  sourceHeader: string | null;
  consentState: LocationConsentStatus;
  countryCode: string | null;
  countryName: string | null;
  regionCode: string | null;
  regionName: string | null;
  city: string | null;
  postalCode: string | null;
  timezone: string | null;
  approxLatitude: number | null;
  approxLongitude: number | null;
  preciseLatitude: number | null;
  preciseLongitude: number | null;
  accuracyMeters: number | null;
  nearestLocationId: string | null;
  nearestLocationName: string | null;
  nearestDistanceKm: number | null;
  movementDeltaKm: number | null;
  isSignificantMove: boolean;
  ipHash: string | null;
  retentionExpiresAt: Date | null;
  preciseExpiresAt: Date | null;
  observedAt: Date;
  createdAt: Date;
}

export interface VisitorLocationConsentEntity {
  id: string;
  visitorId: string;
  customerId: string | null;
  consentStatus: LocationConsentStatus;
  triggerContext: string | null;
  policyVersion: string;
  grantedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface VisitorLocationSessionEntity {
  sessionId: string;
  visitorId: string;
  customerId: string | null;
  originCountryCode: string | null;
  originCountryName: string | null;
  originRegionName: string | null;
  originCity: string | null;
  originTimezone: string | null;
  originSourceType: string | null;
  originLatitude: number | null;
  originLongitude: number | null;
  gpsShared: boolean;
  latestGpsLatitude: number | null;
  latestGpsLongitude: number | null;
  latestGpsAccuracyMeters: number | null;
  latestGpsObservedAt: Date | null;
  nearestLocationId: string | null;
  nearestLocationName: string | null;
  nearestDistanceKm: number | null;
  movementCount: number;
  significantMoveCount: number;
  maxMovementKm: number;
  lastObservedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface LocationRetentionRunEntity {
  id: string;
  triggeredByStaffId: string | null;
  dryRun: boolean;
  anonymousTelemetryPurged: number;
  ipLocationsPurged: number;
  preciseGpsCleared: number;
  consentsPurged: number;
  executedAt: Date;
}

export interface PublicVisitorLocationContextDto {
  optedOut: boolean;
  visitorId: string | null;
  sessionId: string | null;
  approximateOrigin: {
    countryCode: string | null;
    countryName: string | null;
    regionName: string | null;
    city: string | null;
    timezone: string | null;
    sourceType: LocationSourceType | null;
    inKolkataMetro: boolean;
  } | null;
  gpsConsent: {
    status: LocationConsentStatus;
    policyVersion: string;
    grantedAt: string | null;
    revokedAt: string | null;
    expiresAt: string | null;
  };
  activeSessionGps: {
    shared: boolean;
    nearestLocationId: string | null;
    nearestLocationName: string | null;
    nearestLocationSlug: string | null;
    nearestDistanceKm: number | null;
    accuracyMeters: number | null;
    lastUpdatedAt: string | null;
    movementCount: number;
  };
}

export interface NearbyPropertyItemDto {
  id: string;
  entityType: 'PROJECT' | 'RESALE' | 'RENTAL';
  title: string;
  slug: string;
  href: string;
  locationId: string | null;
  locationName: string;
  locationSlug: string | null;
  distanceKm: number;
  /** Accuracy-aware formatted distance string (never exceeds GPS/area precision) */
  formattedDistance?: string;
  coordinateSource: 'PROPERTY' | 'MICRO_MARKET';
  /** Distinguishes public project map pins from approximate locality-only private resale/rental inventory */
  locationDisclosure: 'PUBLIC_PROJECT_PIN' | 'APPROXIMATE_AREA_ONLY';
  priceDisplay: string;
  priceNumeric: number | null;
  propertyType: string;
  statusLabel: string;
  bhkLabel: string | null;
  bedroomCount?: number | null;
  imageUrl: string | null;
  /** Strictly populated ONLY for published PROJECT entities; always null for private RESALE/RENTAL listings */
  latitude: number | null;
  longitude: number | null;
}

export interface NearbyDiscoveryResultDto {
  referencePoint: {
    source: 'GPS' | 'IP_APPROXIMATE' | 'MICRO_MARKET' | 'DEFAULT_KOLKATA';
    nearestMicroMarket: {
      id: string;
      name: string;
      slug: string;
      distanceKm: number;
    } | null;
    radiusKm: number;
    inKolkataMetro: boolean;
    accuracyMeters?: number | null;
    approximateCity?: string | null;
  };
  counts: {
    total: number;
    projects: number;
    resale: number;
    rental: number;
  };
  items: NearbyPropertyItemDto[];
}

export interface AdminLocationObservationDto {
  id: string;
  visitorId: string;
  sessionId: string | null;
  customerId: string | null;
  sourceType: LocationSourceType;
  consentState: LocationConsentStatus;
  countryCode: string | null;
  countryName: string | null;
  regionName: string | null;
  city: string | null;
  timezone: string | null;
  nearestLocationName: string | null;
  nearestDistanceKm: number | null;
  movementDeltaKm: number | null;
  isSignificantMove: boolean;
  /** Strictly populated ONLY when caller has `customer_intelligence.location_precise` (SUPER_ADMIN / ADMIN) */
  preciseLatitude: number | null;
  preciseLongitude: number | null;
  accuracyMeters: number | null;
  preciseRedacted: boolean;
  observedAt: string;
}

export interface AdminLocationIntelligenceOverviewDto {
  accessLevel: {
    canViewPreciseCoordinates: boolean;
    role: string;
  };
  retentionPolicy: typeof LOCATION_RETENTION_POLICY;
  kpis: {
    totalGeoObservations: number;
    uniqueGeoVisitors: number;
    ipOriginSessions: number;
    unresolvedIpObservationsCount: number;
    gpsConsentedVisitors: number;
    gpsDeniedVisitors: number;
    gpsRevokedVisitors: number;
    gpsOptInRatePct: number;
    activeGpsSessions: number;
    completedSessions: number;
    significantMoversCount: number;
    avgNearestCorridorKm: number | null;
  };
  originByCity: Array<{
    city: string;
    regionName: string;
    countryCode: string;
    visitors: number;
    sessions: number;
    gpsOptInCount: number;
  }>;
  originByCountry: Array<{
    countryCode: string;
    countryName: string;
    visitors: number;
    percentage: number;
  }>;
  consentBreakdown: Array<{
    status: LocationConsentStatus;
    count: number;
    percentage: number;
  }>;
  corridorDemand: Array<{
    locationId: string | null;
    locationName: string;
    slug: string | null;
    visitorHits: number;
    gpsHits: number;
    avgDistanceKm: number | null;
    publishedProjectsCount: number;
    activeInterestsCount: number;
    interestedCustomersCount: number;
    latitude: number | null;
    longitude: number | null;
  }>;
  dailyTrend: Array<{
    date: string;
    ipCaptures: number;
    gpsCaptures: number;
    significantMoves: number;
  }>;
  recentObservations: AdminLocationObservationDto[];
  lastRetentionRun: LocationRetentionRunEntity | null;
}

export interface CustomerLocationIntelligenceDto {
  canViewPreciseCoordinates: boolean;
  origin: {
    city: string | null;
    regionName: string | null;
    countryName: string | null;
    countryCode: string | null;
    timezone: string | null;
    sourceType: LocationSourceType | null;
    firstObservedAt: string | null;
  } | null;
  gpsConsent: {
    status: LocationConsentStatus;
    grantedAt: string | null;
    revokedAt: string | null;
    expiresAt: string | null;
  };
  latestGps: {
    observedAt: string;
    nearestLocationName: string | null;
    nearestDistanceKm: number | null;
    accuracyMeters: number | null;
    preciseLatitude: number | null;
    preciseLongitude: number | null;
    preciseRedacted: boolean;
  } | null;
  movementSummary: {
    totalGpsPoints: number;
    significantMoves: number;
    maxMovementKm: number;
    topMicroMarkets: Array<{ name: string; count: number }>;
  };
  recentObservations: AdminLocationObservationDto[];
}
