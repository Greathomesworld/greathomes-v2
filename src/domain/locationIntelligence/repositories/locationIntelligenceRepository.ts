import crypto from 'crypto';
import { and, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { getDbReady } from '../../../db/client.ts';
import {
  locationRetentionRuns,
  visitorLocationConsents,
  visitorLocations,
  visitorLocationSessions,
} from '../../../db/schema.ts';
import { registerCustomerDeletionHook } from '../../customer/repositories/inMemoryCustomerRepository.ts';
import {
  LOCATION_RETENTION_POLICY,
  LocationConsentStatus,
  LocationRetentionRunEntity,
  LocationSourceType,
  VisitorLocationConsentEntity,
  VisitorLocationEntity,
  VisitorLocationSessionEntity,
} from '../entities.ts';

export interface RecordLocationObservationParams {
  id?: string;
  visitorId: string;
  sessionId?: string | null;
  customerId?: string | null;
  sourceType: LocationSourceType;
  sourceHeader?: string | null;
  consentState: LocationConsentStatus;
  countryCode?: string | null;
  countryName?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
  city?: string | null;
  postalCode?: string | null;
  timezone?: string | null;
  approxLatitude?: number | null;
  approxLongitude?: number | null;
  preciseLatitude?: number | null;
  preciseLongitude?: number | null;
  accuracyMeters?: number | null;
  nearestLocationId?: string | null;
  nearestLocationName?: string | null;
  nearestDistanceKm?: number | null;
  movementDeltaKm?: number | null;
  isSignificantMove?: boolean;
  ipHash?: string | null;
  observedAt?: Date;
}

export interface UpsertLocationConsentParams {
  id?: string;
  visitorId: string;
  customerId?: string | null;
  consentStatus: LocationConsentStatus;
  triggerContext?: string | null;
  policyVersion?: string;
  now?: Date;
}

export interface UpsertLocationSessionParams {
  sessionId: string;
  visitorId: string;
  customerId?: string | null;
  originCountryCode?: string | null;
  originCountryName?: string | null;
  originRegionName?: string | null;
  originCity?: string | null;
  originTimezone?: string | null;
  originSourceType?: string | null;
  originLatitude?: number | null;
  originLongitude?: number | null;
  gpsShared?: boolean;
  latestGpsLatitude?: number | null;
  latestGpsLongitude?: number | null;
  latestGpsAccuracyMeters?: number | null;
  latestGpsObservedAt?: Date | null;
  nearestLocationId?: string | null;
  nearestLocationName?: string | null;
  nearestDistanceKm?: number | null;
  incrementMovement?: boolean;
  incrementSignificantMove?: boolean;
  movementDeltaKm?: number | null;
  clearGps?: boolean;
  observedAt?: Date;
}

export interface RetentionExecutionOptions {
  dryRun?: boolean;
  triggeredByStaffId?: string | null;
  now?: Date;
  anonymousTelemetryPurgedCount?: number;
}

export interface LocationStatsSnapshot {
  locations: VisitorLocationEntity[];
  consents: VisitorLocationConsentEntity[];
  sessions: VisitorLocationSessionEntity[];
  lastRetentionRun: LocationRetentionRunEntity | null;
}

export interface LocationAdminOverviewAggregates {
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
  corridorHits: Array<{
    locationId: string | null;
    locationName: string;
    visitorHits: number;
    gpsHits: number;
    avgDistanceKm: number | null;
  }>;
  dailyTrend: Array<{
    date: string;
    ipCaptures: number;
    gpsCaptures: number;
    significantMoves: number;
  }>;
  recentObservations: VisitorLocationEntity[];
  lastRetentionRun: LocationRetentionRunEntity | null;
}

export interface ILocationIntelligenceRepository {
  recordLocationObservation(params: RecordLocationObservationParams): Promise<VisitorLocationEntity>;
  listLocationsByVisitor(visitorId: string, limit?: number): Promise<VisitorLocationEntity[]>;
  listLocationsByCustomer(customerId: string, limit?: number): Promise<VisitorLocationEntity[]>;
  listRecentObservations(limit?: number): Promise<VisitorLocationEntity[]>;

  upsertLocationConsent(params: UpsertLocationConsentParams): Promise<VisitorLocationConsentEntity>;
  getLatestConsentByVisitor(visitorId: string): Promise<VisitorLocationConsentEntity | null>;
  getLatestConsentByCustomer(customerId: string): Promise<VisitorLocationConsentEntity | null>;

  upsertLocationSession(params: UpsertLocationSessionParams): Promise<VisitorLocationSessionEntity>;
  findLocationSession(sessionId: string): Promise<VisitorLocationSessionEntity | null>;

  revokeVisitorPreciseData(visitorId: string): Promise<{ clearedObservations: number; clearedSessions: number }>;
  closeActiveGpsSessions(visitorId: string, sessionId?: string | null): Promise<{ closedSessions: number }>;
  purgeUnlinkedVisitorLocationData(visitorId: string): Promise<{
    deletedLocations: number;
    deletedConsents: number;
    deletedSessions: number;
  }>;
  purgePreciseLocationForCustomer(customerId: string): Promise<{
    clearedObservations: number;
    clearedSessions: number;
  }>;
  linkVisitorLocationDataToCustomer(visitorId: string, customerId: string): Promise<void>;
  getStatsSnapshot(limit?: number): Promise<LocationStatsSnapshot>;
  getAdminOverviewAggregates(): Promise<LocationAdminOverviewAggregates>;
  purgeExpiredLocationData(options?: RetentionExecutionOptions): Promise<LocationRetentionRunEntity>;
  getLastRetentionRun(): Promise<LocationRetentionRunEntity | null>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function isMissingLocationTablesError(err: unknown): boolean {
  const e = err as any;
  const code = e?.code || e?.cause?.code;
  if (code === '42P01') return true;
  const msg = String(e?.message || e?.cause?.message || '').toLowerCase();
  return (
    msg.includes('visitor_locations') ||
    msg.includes('visitor_location_consents') ||
    msg.includes('visitor_location_sessions') ||
    msg.includes('location_retention_runs')
  ) && msg.includes('does not exist');
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toNullableDecimalString(value: number | null | undefined, digits = 6): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value.toFixed(digits);
}

interface GlobalLocationMemoryStore {
  locations: VisitorLocationEntity[];
  consents: VisitorLocationConsentEntity[];
  sessions: Map<string, VisitorLocationSessionEntity>;
  retentionRuns: LocationRetentionRunEntity[];
}

const globalForLocationIntel = globalThis as unknown as {
  __ghLocationIntelStore?: GlobalLocationMemoryStore;
};

function getLocationMemoryStore(): GlobalLocationMemoryStore {
  if (!globalForLocationIntel.__ghLocationIntelStore) {
    globalForLocationIntel.__ghLocationIntelStore = {
      locations: [],
      consents: [],
      sessions: new Map(),
      retentionRuns: [],
    };
  }
  return globalForLocationIntel.__ghLocationIntelStore;
}

export function resetLocationIntelligenceMemoryStoreForTest(): void {
  globalForLocationIntel.__ghLocationIntelStore = {
    locations: [],
    consents: [],
    sessions: new Map(),
    retentionRuns: [],
  };
}

registerCustomerDeletionHook((customerId: string) => {
  const store = getLocationMemoryStore();
  const now = new Date();
  for (let i = 0; i < store.locations.length; i++) {
    if (store.locations[i].customerId === customerId) {
      store.locations[i] = {
        ...store.locations[i],
        customerId: null,
        preciseLatitude: null,
        preciseLongitude: null,
        accuracyMeters: null,
        preciseExpiresAt: null,
      };
    }
  }
  for (let i = 0; i < store.consents.length; i++) {
    if (store.consents[i].customerId === customerId) {
      store.consents[i] = {
        ...store.consents[i],
        customerId: null,
        consentStatus:
          store.consents[i].consentStatus === 'GRANTED'
            ? 'REVOKED'
            : store.consents[i].consentStatus,
        revokedAt: store.consents[i].revokedAt || now,
        updatedAt: now,
      };
    }
  }
  for (const [sid, sess] of store.sessions.entries()) {
    if (sess.customerId === customerId) {
      store.sessions.set(sid, {
        ...sess,
        customerId: null,
        gpsShared: false,
        latestGpsLatitude: null,
        latestGpsLongitude: null,
        latestGpsAccuracyMeters: null,
        latestGpsObservedAt: null,
        updatedAt: now,
      });
    }
  }
});

function computeExpirationDates(sourceType: LocationSourceType, hasPrecise: boolean, observedAt: Date) {
  const retentionExpiresAt =
    sourceType === 'IP_EDGE' || sourceType === 'IP_FALLBACK'
      ? new Date(observedAt.getTime() + LOCATION_RETENTION_POLICY.IP_GEO_DAYS * DAY_MS)
      : new Date(observedAt.getTime() + LOCATION_RETENTION_POLICY.IP_GEO_DAYS * DAY_MS);

  const preciseExpiresAt = hasPrecise
    ? new Date(observedAt.getTime() + LOCATION_RETENTION_POLICY.PRECISE_GPS_DAYS * DAY_MS)
    : null;

  return { retentionExpiresAt, preciseExpiresAt };
}

export class LocationIntelligenceRepositoryMemory implements ILocationIntelligenceRepository {
  async recordLocationObservation(
    params: RecordLocationObservationParams
  ): Promise<VisitorLocationEntity> {
    const store = getLocationMemoryStore();
    const observedAt = params.observedAt || new Date();
    const allowPrecise =
      params.sourceType === 'BROWSER_GPS' &&
      params.consentState === 'GRANTED' &&
      params.preciseLatitude !== null &&
      params.preciseLatitude !== undefined &&
      params.preciseLongitude !== null &&
      params.preciseLongitude !== undefined;

    const { retentionExpiresAt, preciseExpiresAt } = computeExpirationDates(
      params.sourceType,
      allowPrecise,
      observedAt
    );

    const entity: VisitorLocationEntity = {
      id: params.id || `vloc-${crypto.randomUUID()}`,
      visitorId: params.visitorId,
      sessionId: params.sessionId ?? null,
      customerId: params.customerId ?? null,
      sourceType: params.sourceType,
      sourceHeader: params.sourceHeader ?? null,
      consentState: params.consentState,
      countryCode: params.countryCode ?? null,
      countryName: params.countryName ?? null,
      regionCode: params.regionCode ?? null,
      regionName: params.regionName ?? null,
      city: params.city ?? null,
      postalCode: params.postalCode ?? null,
      timezone: params.timezone ?? null,
      approxLatitude: params.approxLatitude ?? null,
      approxLongitude: params.approxLongitude ?? null,
      preciseLatitude: allowPrecise ? (params.preciseLatitude ?? null) : null,
      preciseLongitude: allowPrecise ? (params.preciseLongitude ?? null) : null,
      accuracyMeters: allowPrecise ? (params.accuracyMeters ?? null) : null,
      nearestLocationId: params.nearestLocationId ?? null,
      nearestLocationName: params.nearestLocationName ?? null,
      nearestDistanceKm: params.nearestDistanceKm ?? null,
      movementDeltaKm: params.movementDeltaKm ?? null,
      isSignificantMove: Boolean(params.isSignificantMove),
      ipHash: params.ipHash ?? null,
      retentionExpiresAt,
      preciseExpiresAt,
      observedAt,
      createdAt: observedAt,
    };

    store.locations.push(entity);
    if (store.locations.length > 5000) {
      store.locations.splice(0, store.locations.length - 5000);
    }
    return entity;
  }

  async listLocationsByVisitor(visitorId: string, limit = 50): Promise<VisitorLocationEntity[]> {
    return getLocationMemoryStore()
      .locations.filter((l) => l.visitorId === visitorId)
      .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())
      .slice(0, limit);
  }

  async listLocationsByCustomer(customerId: string, limit = 50): Promise<VisitorLocationEntity[]> {
    return getLocationMemoryStore()
      .locations.filter((l) => l.customerId === customerId)
      .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())
      .slice(0, limit);
  }

  async listRecentObservations(limit = 50): Promise<VisitorLocationEntity[]> {
    return [...getLocationMemoryStore().locations]
      .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())
      .slice(0, limit);
  }

  async upsertLocationConsent(
    params: UpsertLocationConsentParams
  ): Promise<VisitorLocationConsentEntity> {
    const store = getLocationMemoryStore();
    const now = params.now || new Date();
    const expiresAt = new Date(
      now.getTime() + LOCATION_RETENTION_POLICY.CONSENT_RECORD_DAYS * DAY_MS
    );

    const record: VisitorLocationConsentEntity = {
      id: params.id || `vlcon-${crypto.randomUUID()}`,
      visitorId: params.visitorId,
      customerId: params.customerId ?? null,
      consentStatus: params.consentStatus,
      triggerContext: params.triggerContext ?? null,
      policyVersion: params.policyVersion || 'phase7-v1',
      grantedAt: params.consentStatus === 'GRANTED' ? now : null,
      revokedAt: params.consentStatus === 'REVOKED' ? now : null,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    };

    store.consents.push(record);
    return record;
  }

  async getLatestConsentByVisitor(
    visitorId: string
  ): Promise<VisitorLocationConsentEntity | null> {
    const matches = getLocationMemoryStore()
      .consents.filter((c) => c.visitorId === visitorId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return matches[0] || null;
  }

  async getLatestConsentByCustomer(
    customerId: string
  ): Promise<VisitorLocationConsentEntity | null> {
    const matches = getLocationMemoryStore()
      .consents.filter((c) => c.customerId === customerId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return matches[0] || null;
  }

  async upsertLocationSession(
    params: UpsertLocationSessionParams
  ): Promise<VisitorLocationSessionEntity> {
    const store = getLocationMemoryStore();
    const now = params.observedAt || new Date();
    const existing = store.sessions.get(params.sessionId);

    if (existing) {
      const nextDelta = params.movementDeltaKm ?? 0;
      const updated: VisitorLocationSessionEntity = {
        ...existing,
        customerId: existing.customerId || params.customerId || null,
        originCountryCode: existing.originCountryCode || params.originCountryCode || null,
        originCountryName: existing.originCountryName || params.originCountryName || null,
        originRegionName: existing.originRegionName || params.originRegionName || null,
        originCity: existing.originCity || params.originCity || null,
        originTimezone: existing.originTimezone || params.originTimezone || null,
        originSourceType: existing.originSourceType || params.originSourceType || null,
        originLatitude: existing.originLatitude ?? params.originLatitude ?? null,
        originLongitude: existing.originLongitude ?? params.originLongitude ?? null,
        gpsShared: params.clearGps ? false : (params.gpsShared ?? existing.gpsShared),
        latestGpsLatitude: params.clearGps
          ? null
          : (params.latestGpsLatitude ?? existing.latestGpsLatitude),
        latestGpsLongitude: params.clearGps
          ? null
          : (params.latestGpsLongitude ?? existing.latestGpsLongitude),
        latestGpsAccuracyMeters: params.clearGps
          ? null
          : (params.latestGpsAccuracyMeters ?? existing.latestGpsAccuracyMeters),
        latestGpsObservedAt: params.clearGps
          ? null
          : (params.latestGpsObservedAt ?? existing.latestGpsObservedAt),
        nearestLocationId: params.nearestLocationId ?? existing.nearestLocationId,
        nearestLocationName: params.nearestLocationName ?? existing.nearestLocationName,
        nearestDistanceKm: params.nearestDistanceKm ?? existing.nearestDistanceKm,
        movementCount: params.incrementMovement
          ? existing.movementCount + 1
          : existing.movementCount,
        significantMoveCount: params.incrementSignificantMove
          ? existing.significantMoveCount + 1
          : existing.significantMoveCount,
        maxMovementKm: Math.max(existing.maxMovementKm, nextDelta),
        lastObservedAt: now,
        updatedAt: now,
      };
      store.sessions.set(params.sessionId, updated);
      return updated;
    }

    const created: VisitorLocationSessionEntity = {
      sessionId: params.sessionId,
      visitorId: params.visitorId,
      customerId: params.customerId ?? null,
      originCountryCode: params.originCountryCode ?? null,
      originCountryName: params.originCountryName ?? null,
      originRegionName: params.originRegionName ?? null,
      originCity: params.originCity ?? null,
      originTimezone: params.originTimezone ?? null,
      originSourceType: params.originSourceType ?? null,
      originLatitude: params.originLatitude ?? null,
      originLongitude: params.originLongitude ?? null,
      gpsShared: params.clearGps ? false : Boolean(params.gpsShared),
      latestGpsLatitude: params.clearGps ? null : (params.latestGpsLatitude ?? null),
      latestGpsLongitude: params.clearGps ? null : (params.latestGpsLongitude ?? null),
      latestGpsAccuracyMeters: params.clearGps ? null : (params.latestGpsAccuracyMeters ?? null),
      latestGpsObservedAt: params.clearGps ? null : (params.latestGpsObservedAt ?? null),
      nearestLocationId: params.nearestLocationId ?? null,
      nearestLocationName: params.nearestLocationName ?? null,
      nearestDistanceKm: params.nearestDistanceKm ?? null,
      movementCount: params.incrementMovement ? 1 : 0,
      significantMoveCount: params.incrementSignificantMove ? 1 : 0,
      maxMovementKm: params.movementDeltaKm ?? 0,
      lastObservedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    store.sessions.set(params.sessionId, created);
    return created;
  }

  async findLocationSession(sessionId: string): Promise<VisitorLocationSessionEntity | null> {
    return getLocationMemoryStore().sessions.get(sessionId) || null;
  }

  async revokeVisitorPreciseData(
    visitorId: string
  ): Promise<{ clearedObservations: number; clearedSessions: number }> {
    const store = getLocationMemoryStore();
    let clearedObservations = 0;
    let clearedSessions = 0;

    for (let i = 0; i < store.locations.length; i++) {
      const row = store.locations[i];
      if (
        row.visitorId === visitorId &&
        (row.preciseLatitude !== null || row.preciseLongitude !== null)
      ) {
        store.locations[i] = {
          ...row,
          preciseLatitude: null,
          preciseLongitude: null,
          accuracyMeters: null,
          consentState: 'REVOKED',
          preciseExpiresAt: null,
        };
        clearedObservations++;
      }
    }

    for (const [sid, sess] of store.sessions.entries()) {
      if (
        sess.visitorId === visitorId &&
        (sess.gpsShared || sess.latestGpsLatitude !== null || sess.latestGpsLongitude !== null)
      ) {
        store.sessions.set(sid, {
          ...sess,
          gpsShared: false,
          latestGpsLatitude: null,
          latestGpsLongitude: null,
          latestGpsAccuracyMeters: null,
          latestGpsObservedAt: null,
          updatedAt: new Date(),
        });
        clearedSessions++;
      }
    }

    return { clearedObservations, clearedSessions };
  }

  async closeActiveGpsSessions(
    visitorId: string,
    sessionId?: string | null
  ): Promise<{ closedSessions: number }> {
    const store = getLocationMemoryStore();
    let closedSessions = 0;
    const now = new Date();

    for (const [sid, sess] of store.sessions.entries()) {
      const matchesTarget =
        sess.visitorId === visitorId || (Boolean(sessionId) && sid === sessionId);
      if (
        matchesTarget &&
        (sess.gpsShared || sess.latestGpsLatitude !== null || sess.latestGpsLongitude !== null)
      ) {
        store.sessions.set(sid, {
          ...sess,
          gpsShared: false,
          latestGpsLatitude: null,
          latestGpsLongitude: null,
          latestGpsAccuracyMeters: null,
          latestGpsObservedAt: null,
          updatedAt: now,
        });
        closedSessions++;
      }
    }

    return { closedSessions };
  }

  async purgeUnlinkedVisitorLocationData(visitorId: string): Promise<{
    deletedLocations: number;
    deletedConsents: number;
    deletedSessions: number;
  }> {
    const store = getLocationMemoryStore();
    const beforeLocations = store.locations.length;
    store.locations = store.locations.filter(
      (l) => !(l.visitorId === visitorId && l.customerId === null)
    );
    const deletedLocations = beforeLocations - store.locations.length;

    const beforeConsents = store.consents.length;
    store.consents = store.consents.filter(
      (c) => !(c.visitorId === visitorId && c.customerId === null)
    );
    const deletedConsents = beforeConsents - store.consents.length;

    let deletedSessions = 0;
    for (const [sid, sess] of store.sessions.entries()) {
      if (sess.visitorId === visitorId && sess.customerId === null) {
        store.sessions.delete(sid);
        deletedSessions++;
      }
    }

    return { deletedLocations, deletedConsents, deletedSessions };
  }

  async purgePreciseLocationForCustomer(customerId: string): Promise<{
    clearedObservations: number;
    clearedSessions: number;
  }> {
    const store = getLocationMemoryStore();
    const now = new Date();
    let clearedObservations = 0;
    for (let i = 0; i < store.locations.length; i++) {
      const loc = store.locations[i];
      if (loc.customerId === customerId && (loc.preciseLatitude !== null || loc.preciseLongitude !== null)) {
        store.locations[i] = {
          ...loc,
          preciseLatitude: null,
          preciseLongitude: null,
          accuracyMeters: null,
          preciseExpiresAt: null,
        };
        clearedObservations++;
      }
    }
    for (let i = 0; i < store.consents.length; i++) {
      if (store.consents[i].customerId === customerId && store.consents[i].consentStatus === 'GRANTED') {
        store.consents[i] = {
          ...store.consents[i],
          consentStatus: 'REVOKED',
          revokedAt: now,
          updatedAt: now,
        };
      }
    }
    let clearedSessions = 0;
    for (const [sid, sess] of store.sessions.entries()) {
      if (sess.customerId === customerId && (sess.gpsShared || sess.latestGpsLatitude !== null)) {
        store.sessions.set(sid, {
          ...sess,
          gpsShared: false,
          latestGpsLatitude: null,
          latestGpsLongitude: null,
          latestGpsAccuracyMeters: null,
          latestGpsObservedAt: null,
          updatedAt: now,
        });
        clearedSessions++;
      }
    }
    return { clearedObservations, clearedSessions };
  }

  async linkVisitorLocationDataToCustomer(
    visitorId: string,
    customerId: string
  ): Promise<void> {
    const store = getLocationMemoryStore();
    for (let i = 0; i < store.locations.length; i++) {
      if (store.locations[i].visitorId === visitorId && !store.locations[i].customerId) {
        store.locations[i] = { ...store.locations[i], customerId };
      }
    }
    for (let i = 0; i < store.consents.length; i++) {
      if (store.consents[i].visitorId === visitorId && !store.consents[i].customerId) {
        store.consents[i] = { ...store.consents[i], customerId };
      }
    }
    for (const [sid, sess] of store.sessions.entries()) {
      if (sess.visitorId === visitorId && !sess.customerId) {
        store.sessions.set(sid, { ...sess, customerId });
      }
    }
  }

  async getStatsSnapshot(limit = 1000): Promise<LocationStatsSnapshot> {
    const store = getLocationMemoryStore();
    const locations = [...store.locations]
      .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())
      .slice(0, limit);
    const consents = [...store.consents].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
    );
    const sessions = Array.from(store.sessions.values()).sort(
      (a, b) => b.lastObservedAt.getTime() - a.lastObservedAt.getTime()
    );
    const lastRetentionRun =
      store.retentionRuns.length > 0
        ? store.retentionRuns[store.retentionRuns.length - 1]
        : null;

    return { locations, consents, sessions, lastRetentionRun };
  }

  async getAdminOverviewAggregates(): Promise<LocationAdminOverviewAggregates> {
    const store = getLocationMemoryStore();
    const obsList = [...store.locations].sort(
      (a, b) => b.observedAt.getTime() - a.observedAt.getTime()
    );
    const consents = [...store.consents].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
    );
    const sessions = Array.from(store.sessions.values()).sort(
      (a, b) => b.lastObservedAt.getTime() - a.lastObservedAt.getTime()
    );
    const lastRetentionRun =
      store.retentionRuns.length > 0
        ? store.retentionRuns[store.retentionRuns.length - 1]
        : null;

    const latestConsentByVisitor = new Map<string, LocationConsentStatus>();
    for (const c of consents) {
      if (!latestConsentByVisitor.has(c.visitorId)) {
        latestConsentByVisitor.set(c.visitorId, c.consentStatus);
      }
    }

    const uniqueVisitors = new Set<string>();
    const cityMap = new Map<
      string,
      {
        city: string;
        regionName: string;
        countryCode: string;
        visitors: Set<string>;
        sessions: Set<string>;
        gpsVisitors: Set<string>;
      }
    >();
    const countryMap = new Map<
      string,
      { countryCode: string; countryName: string; visitors: Set<string> }
    >();
    const corridorMap = new Map<
      string,
      {
        locationId: string | null;
        locationName: string;
        visitorHits: number;
        gpsHits: number;
        distanceSum: number;
        distanceCount: number;
      }
    >();
    const significantMoverVisitors = new Set<string>();

    const trendMap = new Map<
      string,
      { date: string; ipCaptures: number; gpsCaptures: number; significantMoves: number }
    >();
    const today = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getTime() - i * DAY_MS);
      const key = d.toISOString().slice(0, 10);
      trendMap.set(key, { date: key, ipCaptures: 0, gpsCaptures: 0, significantMoves: 0 });
    }

    let totalDistanceSum = 0;
    let totalDistanceCount = 0;
    let unresolvedIpObservationsCount = 0;

    for (const obs of obsList) {
      uniqueVisitors.add(obs.visitorId);
      if (obs.isSignificantMove) significantMoverVisitors.add(obs.visitorId);
      if (obs.nearestDistanceKm !== null) {
        totalDistanceSum += obs.nearestDistanceKm;
        totalDistanceCount++;
      }

      const dayKey = obs.observedAt.toISOString().slice(0, 10);
      const bucket = trendMap.get(dayKey);
      if (bucket) {
        if (obs.sourceType === 'BROWSER_GPS') bucket.gpsCaptures++;
        else if (obs.sourceType === 'IP_EDGE' || obs.sourceType === 'IP_FALLBACK') {
          bucket.ipCaptures++;
        }
        if (obs.isSignificantMove) bucket.significantMoves++;
      }

      const isIpSource = obs.sourceType === 'IP_EDGE' || obs.sourceType === 'IP_FALLBACK';
      if (isIpSource && !obs.city && !obs.countryCode) {
        unresolvedIpObservationsCount++;
      }

      if (obs.city) {
        const cityName = obs.city;
        const regionName = obs.regionName || '—';
        const countryCode = obs.countryCode || '—';
        const cityKey = `${countryCode}|${regionName}|${cityName}`;
        const cityEntry = cityMap.get(cityKey) || {
          city: cityName,
          regionName,
          countryCode,
          visitors: new Set<string>(),
          sessions: new Set<string>(),
          gpsVisitors: new Set<string>(),
        };
        cityEntry.visitors.add(obs.visitorId);
        if (obs.sessionId) cityEntry.sessions.add(obs.sessionId);
        if (obs.sourceType === 'BROWSER_GPS') cityEntry.gpsVisitors.add(obs.visitorId);
        cityMap.set(cityKey, cityEntry);
      }

      if (obs.countryCode) {
        const countryCode = obs.countryCode;
        const countryName = obs.countryName || countryCode;
        const countryEntry = countryMap.get(countryCode) || {
          countryCode,
          countryName,
          visitors: new Set<string>(),
        };
        countryEntry.visitors.add(obs.visitorId);
        countryMap.set(countryCode, countryEntry);
      }

      if (obs.nearestLocationName) {
        const corKey = obs.nearestLocationId || obs.nearestLocationName;
        const cor = corridorMap.get(corKey) || {
          locationId: obs.nearestLocationId,
          locationName: obs.nearestLocationName,
          visitorHits: 0,
          gpsHits: 0,
          distanceSum: 0,
          distanceCount: 0,
        };
        cor.visitorHits++;
        if (obs.sourceType === 'BROWSER_GPS') cor.gpsHits++;
        if (obs.nearestDistanceKm !== null) {
          cor.distanceSum += obs.nearestDistanceKm;
          cor.distanceCount++;
        }
        corridorMap.set(corKey, cor);
      }
    }

    const consentCounts: Record<LocationConsentStatus, number> = {
      NOT_ASKED: 0,
      GRANTED: 0,
      DENIED: 0,
      REVOKED: 0,
      EXPIRED: 0,
    };
    for (const status of latestConsentByVisitor.values()) {
      consentCounts[status] = (consentCounts[status] || 0) + 1;
    }

    const totalConsentsLogged = Math.max(latestConsentByVisitor.size, 1);
    const gpsConsentedVisitors = consentCounts.GRANTED;
    const gpsDeniedVisitors = consentCounts.DENIED;
    const gpsRevokedVisitors = consentCounts.REVOKED;
    const consentPromptedTotal = gpsConsentedVisitors + gpsDeniedVisitors + gpsRevokedVisitors;
    const gpsOptInRatePct =
      consentPromptedTotal > 0
        ? Math.round((gpsConsentedVisitors / consentPromptedTotal) * 100)
        : 0;

    const totalUniqueGeo = Math.max(uniqueVisitors.size, 1);

    return {
      kpis: {
        totalGeoObservations: obsList.length,
        uniqueGeoVisitors: uniqueVisitors.size,
        ipOriginSessions: sessions.filter((s) => Boolean(s.originSourceType)).length,
        unresolvedIpObservationsCount,
        gpsConsentedVisitors,
        gpsDeniedVisitors,
        gpsRevokedVisitors,
        gpsOptInRatePct,
        activeGpsSessions: sessions.filter((s) => s.gpsShared).length,
        completedSessions: sessions.filter((s) => !s.gpsShared).length,
        significantMoversCount: significantMoverVisitors.size,
        avgNearestCorridorKm:
          totalDistanceCount > 0
            ? Number((totalDistanceSum / totalDistanceCount).toFixed(2))
            : null,
      },
      originByCity: Array.from(cityMap.values())
        .map((entry) => ({
          city: entry.city,
          regionName: entry.regionName,
          countryCode: entry.countryCode,
          visitors: entry.visitors.size,
          sessions: entry.sessions.size,
          gpsOptInCount: entry.gpsVisitors.size,
        }))
        .sort((a, b) => b.visitors - a.visitors)
        .slice(0, 12),
      originByCountry: Array.from(countryMap.values())
        .map((entry) => ({
          countryCode: entry.countryCode,
          countryName: entry.countryName,
          visitors: entry.visitors.size,
          percentage: Math.round((entry.visitors.size / totalUniqueGeo) * 100),
        }))
        .sort((a, b) => b.visitors - a.visitors)
        .slice(0, 10),
      consentBreakdown: (
        ['GRANTED', 'DENIED', 'REVOKED', 'NOT_ASKED', 'EXPIRED'] as LocationConsentStatus[]
      ).map((status) => ({
        status,
        count: consentCounts[status] || 0,
        percentage:
          latestConsentByVisitor.size > 0
            ? Math.round(((consentCounts[status] || 0) / totalConsentsLogged) * 100)
            : 0,
      })),
      corridorHits: Array.from(corridorMap.values()).map((cor) => ({
        locationId: cor.locationId,
        locationName: cor.locationName,
        visitorHits: cor.visitorHits,
        gpsHits: cor.gpsHits,
        avgDistanceKm:
          cor.distanceCount > 0 ? Number((cor.distanceSum / cor.distanceCount).toFixed(2)) : null,
      })),
      dailyTrend: Array.from(trendMap.values()),
      recentObservations: obsList.slice(0, 30),
      lastRetentionRun,
    };
  }

  async purgeExpiredLocationData(
    options?: RetentionExecutionOptions
  ): Promise<LocationRetentionRunEntity> {
    const store = getLocationMemoryStore();
    const now = options?.now || new Date();
    const dryRun = Boolean(options?.dryRun);

    const ipCutoff = new Date(now.getTime() - LOCATION_RETENTION_POLICY.IP_GEO_DAYS * DAY_MS);
    const preciseCutoff = new Date(
      now.getTime() - LOCATION_RETENTION_POLICY.PRECISE_GPS_DAYS * DAY_MS
    );
    const consentCutoff = new Date(
      now.getTime() - LOCATION_RETENTION_POLICY.CONSENT_RECORD_DAYS * DAY_MS
    );

    const expiredIpLocations = store.locations.filter(
      (l) =>
        (l.sourceType === 'IP_EDGE' || l.sourceType === 'IP_FALLBACK') &&
        (l.observedAt.getTime() <= ipCutoff.getTime() ||
          (l.retentionExpiresAt !== null && l.retentionExpiresAt.getTime() <= now.getTime()))
    );

    const expiredPreciseLocations = store.locations.filter(
      (l) =>
        (l.preciseLatitude !== null || l.preciseLongitude !== null) &&
        (l.observedAt.getTime() <= preciseCutoff.getTime() ||
          (l.preciseExpiresAt !== null && l.preciseExpiresAt.getTime() <= now.getTime()))
    );

    const expiredConsents = store.consents.filter(
      (c) =>
        c.expiresAt.getTime() <= now.getTime() ||
        c.updatedAt.getTime() <= consentCutoff.getTime()
    );

    if (!dryRun) {
      const expiredIpIds = new Set(expiredIpLocations.map((l) => l.id));
      store.locations = store.locations.filter((l) => !expiredIpIds.has(l.id));

      for (let i = 0; i < store.locations.length; i++) {
        const l = store.locations[i];
        if (
          (l.preciseLatitude !== null || l.preciseLongitude !== null) &&
          (l.observedAt.getTime() <= preciseCutoff.getTime() ||
            (l.preciseExpiresAt !== null && l.preciseExpiresAt.getTime() <= now.getTime()))
        ) {
          store.locations[i] = {
            ...l,
            preciseLatitude: null,
            preciseLongitude: null,
            accuracyMeters: null,
            preciseExpiresAt: null,
          };
        }
      }

      for (const [sid, sess] of store.sessions.entries()) {
        if (
          sess.latestGpsObservedAt &&
          sess.latestGpsObservedAt.getTime() <= preciseCutoff.getTime()
        ) {
          store.sessions.set(sid, {
            ...sess,
            gpsShared: false,
            latestGpsLatitude: null,
            latestGpsLongitude: null,
            latestGpsAccuracyMeters: null,
            latestGpsObservedAt: null,
            updatedAt: now,
          });
        }
      }

      const expiredConsentIds = new Set(expiredConsents.map((c) => c.id));
      store.consents = store.consents.filter((c) => !expiredConsentIds.has(c.id));
    }

    const run: LocationRetentionRunEntity = {
      id: `lret-${crypto.randomUUID()}`,
      triggeredByStaffId: options?.triggeredByStaffId ?? null,
      dryRun,
      anonymousTelemetryPurged: options?.anonymousTelemetryPurgedCount ?? 0,
      ipLocationsPurged: expiredIpLocations.length,
      preciseGpsCleared: expiredPreciseLocations.length,
      consentsPurged: expiredConsents.length,
      executedAt: now,
    };

    store.retentionRuns.push(run);
    return run;
  }

  async getLastRetentionRun(): Promise<LocationRetentionRunEntity | null> {
    const runs = getLocationMemoryStore().retentionRuns;
    return runs.length > 0 ? runs[runs.length - 1] : null;
  }
}

export class LocationIntelligenceRepositoryPostgres implements ILocationIntelligenceRepository {
  private memoryFallback = new LocationIntelligenceRepositoryMemory();

  private mapLocation(row: any): VisitorLocationEntity {
    return {
      id: row.id,
      visitorId: row.visitorId,
      sessionId: row.sessionId ?? null,
      customerId: row.customerId ?? null,
      sourceType: row.sourceType as LocationSourceType,
      sourceHeader: row.sourceHeader ?? null,
      consentState: (row.consentState as LocationConsentStatus) || 'NOT_ASKED',
      countryCode: row.countryCode ?? null,
      countryName: row.countryName ?? null,
      regionCode: row.regionCode ?? null,
      regionName: row.regionName ?? null,
      city: row.city ?? null,
      postalCode: row.postalCode ?? null,
      timezone: row.timezone ?? null,
      approxLatitude: toNullableNumber(row.approxLatitude),
      approxLongitude: toNullableNumber(row.approxLongitude),
      preciseLatitude: toNullableNumber(row.preciseLatitude),
      preciseLongitude: toNullableNumber(row.preciseLongitude),
      accuracyMeters: toNullableNumber(row.accuracyMeters),
      nearestLocationId: row.nearestLocationId ?? null,
      nearestLocationName: row.nearestLocationName ?? null,
      nearestDistanceKm: toNullableNumber(row.nearestDistanceKm),
      movementDeltaKm: toNullableNumber(row.movementDeltaKm),
      isSignificantMove: Boolean(row.isSignificantMove),
      ipHash: row.ipHash ?? null,
      retentionExpiresAt: row.retentionExpiresAt ? new Date(row.retentionExpiresAt) : null,
      preciseExpiresAt: row.preciseExpiresAt ? new Date(row.preciseExpiresAt) : null,
      observedAt: row.observedAt ? new Date(row.observedAt) : new Date(),
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
    };
  }

  private mapConsent(row: any): VisitorLocationConsentEntity {
    return {
      id: row.id,
      visitorId: row.visitorId,
      customerId: row.customerId ?? null,
      consentStatus: (row.consentStatus as LocationConsentStatus) || 'NOT_ASKED',
      triggerContext: row.triggerContext ?? null,
      policyVersion: row.policyVersion || 'phase7-v1',
      grantedAt: row.grantedAt ? new Date(row.grantedAt) : null,
      revokedAt: row.revokedAt ? new Date(row.revokedAt) : null,
      expiresAt: row.expiresAt ? new Date(row.expiresAt) : new Date(),
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : new Date(),
    };
  }

  private mapSession(row: any): VisitorLocationSessionEntity {
    return {
      sessionId: row.sessionId,
      visitorId: row.visitorId,
      customerId: row.customerId ?? null,
      originCountryCode: row.originCountryCode ?? null,
      originCountryName: row.originCountryName ?? null,
      originRegionName: row.originRegionName ?? null,
      originCity: row.originCity ?? null,
      originTimezone: row.originTimezone ?? null,
      originSourceType: row.originSourceType ?? null,
      originLatitude: toNullableNumber(row.originLatitude),
      originLongitude: toNullableNumber(row.originLongitude),
      gpsShared: Boolean(row.gpsShared),
      latestGpsLatitude: toNullableNumber(row.latestGpsLatitude),
      latestGpsLongitude: toNullableNumber(row.latestGpsLongitude),
      latestGpsAccuracyMeters: toNullableNumber(row.latestGpsAccuracyMeters),
      latestGpsObservedAt: row.latestGpsObservedAt ? new Date(row.latestGpsObservedAt) : null,
      nearestLocationId: row.nearestLocationId ?? null,
      nearestLocationName: row.nearestLocationName ?? null,
      nearestDistanceKm: toNullableNumber(row.nearestDistanceKm),
      movementCount: Number(row.movementCount ?? 0),
      significantMoveCount: Number(row.significantMoveCount ?? 0),
      maxMovementKm: Number(row.maxMovementKm ?? 0),
      lastObservedAt: row.lastObservedAt ? new Date(row.lastObservedAt) : new Date(),
      createdAt: row.createdAt ? new Date(row.createdAt) : new Date(),
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : new Date(),
    };
  }

  private mapRetentionRun(row: any): LocationRetentionRunEntity {
    return {
      id: row.id,
      triggeredByStaffId: row.triggeredByStaffId ?? null,
      dryRun: Boolean(row.dryRun),
      anonymousTelemetryPurged: Number(row.anonymousTelemetryPurged ?? 0),
      ipLocationsPurged: Number(row.ipLocationsPurged ?? 0),
      preciseGpsCleared: Number(row.preciseGpsCleared ?? 0),
      consentsPurged: Number(row.consentsPurged ?? 0),
      executedAt: row.executedAt ? new Date(row.executedAt) : new Date(),
    };
  }

  async recordLocationObservation(
    params: RecordLocationObservationParams
  ): Promise<VisitorLocationEntity> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.recordLocationObservation(params);

    const observedAt = params.observedAt || new Date();
    const allowPrecise =
      params.sourceType === 'BROWSER_GPS' &&
      params.consentState === 'GRANTED' &&
      params.preciseLatitude !== null &&
      params.preciseLatitude !== undefined &&
      params.preciseLongitude !== null &&
      params.preciseLongitude !== undefined;

    const { retentionExpiresAt, preciseExpiresAt } = computeExpirationDates(
      params.sourceType,
      allowPrecise,
      observedAt
    );

    try {
      const [row] = await db
        .insert(visitorLocations)
        .values({
          id: params.id || `vloc-${crypto.randomUUID()}`,
          visitorId: params.visitorId,
          sessionId: params.sessionId ?? null,
          customerId: params.customerId ?? null,
          sourceType: params.sourceType,
          sourceHeader: params.sourceHeader ?? null,
          consentState: params.consentState,
          countryCode: params.countryCode ?? null,
          countryName: params.countryName ?? null,
          regionCode: params.regionCode ?? null,
          regionName: params.regionName ?? null,
          city: params.city ?? null,
          postalCode: params.postalCode ?? null,
          timezone: params.timezone ?? null,
          approxLatitude: toNullableDecimalString(params.approxLatitude, 6),
          approxLongitude: toNullableDecimalString(params.approxLongitude, 6),
          preciseLatitude: allowPrecise
            ? toNullableDecimalString(params.preciseLatitude, 6)
            : null,
          preciseLongitude: allowPrecise
            ? toNullableDecimalString(params.preciseLongitude, 6)
            : null,
          accuracyMeters: allowPrecise ? (params.accuracyMeters ?? null) : null,
          nearestLocationId: params.nearestLocationId ?? null,
          nearestLocationName: params.nearestLocationName ?? null,
          nearestDistanceKm: toNullableDecimalString(params.nearestDistanceKm, 2),
          movementDeltaKm: toNullableDecimalString(params.movementDeltaKm, 2),
          isSignificantMove: Boolean(params.isSignificantMove),
          ipHash: params.ipHash ?? null,
          retentionExpiresAt,
          preciseExpiresAt,
          observedAt,
          createdAt: observedAt,
        } as any)
        .returning();

      return this.mapLocation(row);
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.recordLocationObservation(params);
      }
      throw err;
    }
  }

  async listLocationsByVisitor(visitorId: string, limit = 50): Promise<VisitorLocationEntity[]> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.listLocationsByVisitor(visitorId, limit);

    try {
      const rows = await db
        .select()
        .from(visitorLocations)
        .where(eq(visitorLocations.visitorId, visitorId))
        .orderBy(desc(visitorLocations.observedAt))
        .limit(limit);
      return rows.map((r) => this.mapLocation(r));
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.listLocationsByVisitor(visitorId, limit);
      }
      throw err;
    }
  }

  async listLocationsByCustomer(customerId: string, limit = 50): Promise<VisitorLocationEntity[]> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.listLocationsByCustomer(customerId, limit);

    try {
      const rows = await db
        .select()
        .from(visitorLocations)
        .where(eq(visitorLocations.customerId, customerId))
        .orderBy(desc(visitorLocations.observedAt))
        .limit(limit);
      return rows.map((r) => this.mapLocation(r));
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.listLocationsByCustomer(customerId, limit);
      }
      throw err;
    }
  }

  async listRecentObservations(limit = 50): Promise<VisitorLocationEntity[]> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.listRecentObservations(limit);

    try {
      const rows = await db
        .select()
        .from(visitorLocations)
        .orderBy(desc(visitorLocations.observedAt))
        .limit(limit);
      return rows.map((r) => this.mapLocation(r));
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.listRecentObservations(limit);
      }
      throw err;
    }
  }

  async upsertLocationConsent(
    params: UpsertLocationConsentParams
  ): Promise<VisitorLocationConsentEntity> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.upsertLocationConsent(params);

    const now = params.now || new Date();
    const expiresAt = new Date(
      now.getTime() + LOCATION_RETENTION_POLICY.CONSENT_RECORD_DAYS * DAY_MS
    );

    try {
      const [row] = await db
        .insert(visitorLocationConsents)
        .values({
          id: params.id || `vlcon-${crypto.randomUUID()}`,
          visitorId: params.visitorId,
          customerId: params.customerId ?? null,
          consentStatus: params.consentStatus,
          triggerContext: params.triggerContext ?? null,
          policyVersion: params.policyVersion || 'phase7-v1',
          grantedAt: params.consentStatus === 'GRANTED' ? now : null,
          revokedAt: params.consentStatus === 'REVOKED' ? now : null,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        } as any)
        .returning();
      return this.mapConsent(row);
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.upsertLocationConsent(params);
      }
      throw err;
    }
  }

  async getLatestConsentByVisitor(
    visitorId: string
  ): Promise<VisitorLocationConsentEntity | null> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.getLatestConsentByVisitor(visitorId);

    try {
      const rows = await db
        .select()
        .from(visitorLocationConsents)
        .where(eq(visitorLocationConsents.visitorId, visitorId))
        .orderBy(desc(visitorLocationConsents.updatedAt))
        .limit(1);
      return rows[0] ? this.mapConsent(rows[0]) : null;
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.getLatestConsentByVisitor(visitorId);
      }
      throw err;
    }
  }

  async getLatestConsentByCustomer(
    customerId: string
  ): Promise<VisitorLocationConsentEntity | null> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.getLatestConsentByCustomer(customerId);

    try {
      const rows = await db
        .select()
        .from(visitorLocationConsents)
        .where(eq(visitorLocationConsents.customerId, customerId))
        .orderBy(desc(visitorLocationConsents.updatedAt))
        .limit(1);
      return rows[0] ? this.mapConsent(rows[0]) : null;
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.getLatestConsentByCustomer(customerId);
      }
      throw err;
    }
  }

  async upsertLocationSession(
    params: UpsertLocationSessionParams
  ): Promise<VisitorLocationSessionEntity> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.upsertLocationSession(params);

    const now = params.observedAt || new Date();
    const incMove = params.incrementMovement ? 1 : 0;
    const incSigMove = params.incrementSignificantMove ? 1 : 0;
    const deltaStr = toNullableDecimalString(params.movementDeltaKm ?? 0, 2) || '0.00';

    try {
      const [row] = await db
        .insert(visitorLocationSessions)
        .values({
          sessionId: params.sessionId,
          visitorId: params.visitorId,
          customerId: params.customerId ?? null,
          originCountryCode: params.originCountryCode ?? null,
          originCountryName: params.originCountryName ?? null,
          originRegionName: params.originRegionName ?? null,
          originCity: params.originCity ?? null,
          originTimezone: params.originTimezone ?? null,
          originSourceType: params.originSourceType ?? null,
          originLatitude: toNullableDecimalString(params.originLatitude, 6),
          originLongitude: toNullableDecimalString(params.originLongitude, 6),
          gpsShared: params.clearGps ? false : Boolean(params.gpsShared),
          latestGpsLatitude: params.clearGps
            ? null
            : toNullableDecimalString(params.latestGpsLatitude, 6),
          latestGpsLongitude: params.clearGps
            ? null
            : toNullableDecimalString(params.latestGpsLongitude, 6),
          latestGpsAccuracyMeters: params.clearGps
            ? null
            : (params.latestGpsAccuracyMeters ?? null),
          latestGpsObservedAt: params.clearGps ? null : (params.latestGpsObservedAt ?? null),
          nearestLocationId: params.nearestLocationId ?? null,
          nearestLocationName: params.nearestLocationName ?? null,
          nearestDistanceKm: toNullableDecimalString(params.nearestDistanceKm, 2),
          movementCount: incMove,
          significantMoveCount: incSigMove,
          maxMovementKm: deltaStr,
          lastObservedAt: now,
          createdAt: now,
          updatedAt: now,
        } as any)
        .onConflictDoUpdate({
          target: visitorLocationSessions.sessionId,
          set: {
            customerId: sql`COALESCE(${visitorLocationSessions.customerId}, ${params.customerId ?? null}::text)`,
            originCountryCode: sql`COALESCE(${visitorLocationSessions.originCountryCode}, ${params.originCountryCode ?? null}::text)`,
            originCountryName: sql`COALESCE(${visitorLocationSessions.originCountryName}, ${params.originCountryName ?? null}::text)`,
            originRegionName: sql`COALESCE(${visitorLocationSessions.originRegionName}, ${params.originRegionName ?? null}::text)`,
            originCity: sql`COALESCE(${visitorLocationSessions.originCity}, ${params.originCity ?? null}::text)`,
            originTimezone: sql`COALESCE(${visitorLocationSessions.originTimezone}, ${params.originTimezone ?? null}::text)`,
            originSourceType: sql`COALESCE(${visitorLocationSessions.originSourceType}, ${params.originSourceType ?? null}::text)`,
            gpsShared: params.clearGps
              ? false
              : params.gpsShared !== undefined
              ? params.gpsShared
              : visitorLocationSessions.gpsShared,
            latestGpsLatitude: params.clearGps
              ? null
              : params.latestGpsLatitude !== undefined
              ? toNullableDecimalString(params.latestGpsLatitude, 6)
              : visitorLocationSessions.latestGpsLatitude,
            latestGpsLongitude: params.clearGps
              ? null
              : params.latestGpsLongitude !== undefined
              ? toNullableDecimalString(params.latestGpsLongitude, 6)
              : visitorLocationSessions.latestGpsLongitude,
            latestGpsAccuracyMeters: params.clearGps
              ? null
              : params.latestGpsAccuracyMeters !== undefined
              ? params.latestGpsAccuracyMeters
              : visitorLocationSessions.latestGpsAccuracyMeters,
            latestGpsObservedAt: params.clearGps
              ? null
              : params.latestGpsObservedAt !== undefined
              ? params.latestGpsObservedAt
              : visitorLocationSessions.latestGpsObservedAt,
            nearestLocationId:
              params.nearestLocationId !== undefined
                ? params.nearestLocationId
                : visitorLocationSessions.nearestLocationId,
            nearestLocationName:
              params.nearestLocationName !== undefined
                ? params.nearestLocationName
                : visitorLocationSessions.nearestLocationName,
            nearestDistanceKm:
              params.nearestDistanceKm !== undefined
                ? toNullableDecimalString(params.nearestDistanceKm, 2)
                : visitorLocationSessions.nearestDistanceKm,
            movementCount: sql`${visitorLocationSessions.movementCount} + ${incMove}`,
            significantMoveCount: sql`${visitorLocationSessions.significantMoveCount} + ${incSigMove}`,
            maxMovementKm: sql`GREATEST(${visitorLocationSessions.maxMovementKm}, ${deltaStr}::numeric)`,
            lastObservedAt: now,
            updatedAt: now,
          } as any,
        })
        .returning();

      return this.mapSession(row);
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.upsertLocationSession(params);
      }
      throw err;
    }
  }

  async findLocationSession(sessionId: string): Promise<VisitorLocationSessionEntity | null> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.findLocationSession(sessionId);

    try {
      const rows = await db
        .select()
        .from(visitorLocationSessions)
        .where(eq(visitorLocationSessions.sessionId, sessionId))
        .limit(1);
      return rows[0] ? this.mapSession(rows[0]) : null;
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.findLocationSession(sessionId);
      }
      throw err;
    }
  }

  async revokeVisitorPreciseData(
    visitorId: string
  ): Promise<{ clearedObservations: number; clearedSessions: number }> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.revokeVisitorPreciseData(visitorId);

    try {
      const clearedObs = await db
        .update(visitorLocations)
        .set({
          preciseLatitude: null,
          preciseLongitude: null,
          accuracyMeters: null,
          consentState: 'REVOKED',
          preciseExpiresAt: null,
        } as any)
        .where(
          and(
            eq(visitorLocations.visitorId, visitorId),
            or(
              isNotNull(visitorLocations.preciseLatitude),
              isNotNull(visitorLocations.preciseLongitude)
            )
          )
        )
        .returning({ id: visitorLocations.id });

      const clearedSess = await db
        .update(visitorLocationSessions)
        .set({
          gpsShared: false,
          latestGpsLatitude: null,
          latestGpsLongitude: null,
          latestGpsAccuracyMeters: null,
          latestGpsObservedAt: null,
          updatedAt: new Date(),
        } as any)
        .where(
          and(
            eq(visitorLocationSessions.visitorId, visitorId),
            or(
              eq(visitorLocationSessions.gpsShared, true),
              isNotNull(visitorLocationSessions.latestGpsLatitude)
            )
          )
        )
        .returning({ sessionId: visitorLocationSessions.sessionId });

      return {
        clearedObservations: clearedObs.length,
        clearedSessions: clearedSess.length,
      };
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.revokeVisitorPreciseData(visitorId);
      }
      throw err;
    }
  }

  async closeActiveGpsSessions(
    visitorId: string,
    sessionId?: string | null
  ): Promise<{ closedSessions: number }> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.closeActiveGpsSessions(visitorId, sessionId);

    try {
      const targetMatch = sessionId
        ? or(
            eq(visitorLocationSessions.visitorId, visitorId),
            eq(visitorLocationSessions.sessionId, sessionId)
          )
        : eq(visitorLocationSessions.visitorId, visitorId);

      const closed = await db
        .update(visitorLocationSessions)
        .set({
          gpsShared: false,
          latestGpsLatitude: null,
          latestGpsLongitude: null,
          latestGpsAccuracyMeters: null,
          latestGpsObservedAt: null,
          updatedAt: new Date(),
        } as any)
        .where(
          and(
            targetMatch,
            or(
              eq(visitorLocationSessions.gpsShared, true),
              isNotNull(visitorLocationSessions.latestGpsLatitude)
            )
          )
        )
        .returning({ sessionId: visitorLocationSessions.sessionId });

      return { closedSessions: closed.length };
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.closeActiveGpsSessions(visitorId, sessionId);
      }
      throw err;
    }
  }

  async purgeUnlinkedVisitorLocationData(visitorId: string): Promise<{
    deletedLocations: number;
    deletedConsents: number;
    deletedSessions: number;
  }> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.purgeUnlinkedVisitorLocationData(visitorId);

    try {
      return await db.transaction(async (tx: any) => {
        const deletedLocs = await tx
          .delete(visitorLocations)
          .where(and(eq(visitorLocations.visitorId, visitorId), isNull(visitorLocations.customerId)))
          .returning({ id: visitorLocations.id });

        const deletedCons = await tx
          .delete(visitorLocationConsents)
          .where(
            and(
              eq(visitorLocationConsents.visitorId, visitorId),
              isNull(visitorLocationConsents.customerId)
            )
          )
          .returning({ id: visitorLocationConsents.id });

        const deletedSess = await tx
          .delete(visitorLocationSessions)
          .where(
            and(
              eq(visitorLocationSessions.visitorId, visitorId),
              isNull(visitorLocationSessions.customerId)
            )
          )
          .returning({ sessionId: visitorLocationSessions.sessionId });

        return {
          deletedLocations: deletedLocs.length,
          deletedConsents: deletedCons.length,
          deletedSessions: deletedSess.length,
        };
      });
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.purgeUnlinkedVisitorLocationData(visitorId);
      }
      throw err;
    }
  }

  async purgePreciseLocationForCustomer(customerId: string): Promise<{
    clearedObservations: number;
    clearedSessions: number;
  }> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.purgePreciseLocationForCustomer(customerId);

    try {
      const now = new Date();
      return await db.transaction(async (tx: any) => {
        const clearedLocs = await tx
          .update(visitorLocations)
          .set({
            preciseLatitude: null,
            preciseLongitude: null,
            accuracyMeters: null,
            preciseExpiresAt: null,
          } as any)
          .where(
            and(
              eq(visitorLocations.customerId, customerId),
              or(
                isNotNull(visitorLocations.preciseLatitude),
                isNotNull(visitorLocations.preciseLongitude)
              )
            )
          )
          .returning({ id: visitorLocations.id });

        await tx
          .update(visitorLocationConsents)
          .set({
            consentStatus: 'REVOKED',
            revokedAt: now,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(visitorLocationConsents.customerId, customerId),
              eq(visitorLocationConsents.consentStatus, 'GRANTED')
            )
          );

        const clearedSess = await tx
          .update(visitorLocationSessions)
          .set({
            gpsShared: false,
            latestGpsLatitude: null,
            latestGpsLongitude: null,
            latestGpsAccuracyMeters: null,
            latestGpsObservedAt: null,
            updatedAt: now,
          } as any)
          .where(eq(visitorLocationSessions.customerId, customerId))
          .returning({ sessionId: visitorLocationSessions.sessionId });

        return {
          clearedObservations: clearedLocs.length,
          clearedSessions: clearedSess.length,
        };
      });
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.purgePreciseLocationForCustomer(customerId);
      }
      throw err;
    }
  }

  async linkVisitorLocationDataToCustomer(
    visitorId: string,
    customerId: string
  ): Promise<void> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.linkVisitorLocationDataToCustomer(visitorId, customerId);

    try {
      await db.transaction(async (tx: any) => {
        await tx
          .update(visitorLocations)
          .set({ customerId } as any)
          .where(and(eq(visitorLocations.visitorId, visitorId), isNull(visitorLocations.customerId)));
        await tx
          .update(visitorLocationConsents)
          .set({ customerId } as any)
          .where(
            and(
              eq(visitorLocationConsents.visitorId, visitorId),
              isNull(visitorLocationConsents.customerId)
            )
          );
        await tx
          .update(visitorLocationSessions)
          .set({ customerId } as any)
          .where(
            and(
              eq(visitorLocationSessions.visitorId, visitorId),
              isNull(visitorLocationSessions.customerId)
            )
          );
      });
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.linkVisitorLocationDataToCustomer(visitorId, customerId);
      }
      throw err;
    }
  }

  async getStatsSnapshot(limit = 1000): Promise<LocationStatsSnapshot> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.getStatsSnapshot(limit);

    try {
      const [locRows, consentRows, sessRows, runRows] = await Promise.all([
        db
          .select()
          .from(visitorLocations)
          .orderBy(desc(visitorLocations.observedAt))
          .limit(limit),
        db
          .select()
          .from(visitorLocationConsents)
          .orderBy(desc(visitorLocationConsents.updatedAt))
          .limit(limit),
        db
          .select()
          .from(visitorLocationSessions)
          .orderBy(desc(visitorLocationSessions.lastObservedAt))
          .limit(limit),
        db
          .select()
          .from(locationRetentionRuns)
          .orderBy(desc(locationRetentionRuns.executedAt))
          .limit(1),
      ]);

      return {
        locations: locRows.map((r) => this.mapLocation(r)),
        consents: consentRows.map((r) => this.mapConsent(r)),
        sessions: sessRows.map((r) => this.mapSession(r)),
        lastRetentionRun: runRows[0] ? this.mapRetentionRun(runRows[0]) : null,
      };
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.getStatsSnapshot(limit);
      }
      throw err;
    }
  }

  async getAdminOverviewAggregates(): Promise<LocationAdminOverviewAggregates> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.getAdminOverviewAggregates();

    const extractRows = (res: any): any[] => (Array.isArray(res) ? res : res?.rows || []);

    const today = new Date();
    const trendDates: string[] = [];
    for (let i = 13; i >= 0; i--) {
      trendDates.push(new Date(today.getTime() - i * DAY_MS).toISOString().slice(0, 10));
    }
    const cutoffIso = `${trendDates[0]}T00:00:00.000Z`;

    try {
      const [
        locKpiRes,
        sessKpiRes,
        consentRes,
        cityRes,
        countryRes,
        corridorRes,
        trendRes,
        recentRows,
        runRows,
      ] = await Promise.all([
        db.execute(sql`
          SELECT
            COUNT(*)::int AS total_geo_observations,
            COUNT(DISTINCT visitor_id)::int AS unique_geo_visitors,
            COUNT(*) FILTER (
              WHERE source_type IN ('IP_EDGE', 'IP_FALLBACK')
                AND (city IS NULL OR city = '')
                AND (country_code IS NULL OR country_code = '')
            )::int AS unresolved_ip_count,
            COUNT(DISTINCT visitor_id) FILTER (WHERE is_significant_move = true)::int AS significant_movers_count,
            AVG(nearest_distance_km::double precision) AS avg_nearest_distance_km
          FROM visitor_locations
        `),
        db.execute(sql`
          SELECT
            COUNT(*) FILTER (WHERE origin_source_type IS NOT NULL AND origin_source_type <> '')::int AS ip_origin_sessions,
            COUNT(*) FILTER (WHERE gps_shared = true)::int AS active_gps_sessions,
            COUNT(*) FILTER (WHERE gps_shared = false)::int AS completed_sessions
          FROM visitor_location_sessions
        `),
        db.execute(sql`
          SELECT consent_status, COUNT(*)::int AS count
          FROM (
            SELECT DISTINCT ON (visitor_id) visitor_id, consent_status
            FROM visitor_location_consents
            ORDER BY visitor_id, updated_at DESC
          ) latest
          GROUP BY consent_status
        `),
        db.execute(sql`
          SELECT
            city,
            COALESCE(NULLIF(region_name, ''), '—') AS region_name,
            COALESCE(NULLIF(country_code, ''), '—') AS country_code,
            COUNT(DISTINCT visitor_id)::int AS visitors,
            COUNT(DISTINCT session_id) FILTER (WHERE session_id IS NOT NULL)::int AS sessions,
            COUNT(DISTINCT visitor_id) FILTER (WHERE source_type = 'BROWSER_GPS')::int AS gps_opt_in_count
          FROM visitor_locations
          WHERE city IS NOT NULL AND city <> ''
          GROUP BY city, COALESCE(NULLIF(region_name, ''), '—'), COALESCE(NULLIF(country_code, ''), '—')
          ORDER BY visitors DESC
          LIMIT 12
        `),
        db.execute(sql`
          SELECT
            country_code,
            COALESCE(NULLIF(MAX(country_name), ''), country_code) AS country_name,
            COUNT(DISTINCT visitor_id)::int AS visitors
          FROM visitor_locations
          WHERE country_code IS NOT NULL AND country_code <> ''
          GROUP BY country_code
          ORDER BY visitors DESC
          LIMIT 10
        `),
        db.execute(sql`
          SELECT
            nearest_location_id,
            nearest_location_name,
            COUNT(*)::int AS visitor_hits,
            COUNT(*) FILTER (WHERE source_type = 'BROWSER_GPS')::int AS gps_hits,
            AVG(nearest_distance_km::double precision) AS avg_distance_km
          FROM visitor_locations
          WHERE nearest_location_name IS NOT NULL AND nearest_location_name <> ''
          GROUP BY nearest_location_id, nearest_location_name
        `),
        db.execute(sql`
          SELECT
            TO_CHAR(observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
            COUNT(*) FILTER (WHERE source_type IN ('IP_EDGE', 'IP_FALLBACK'))::int AS ip_captures,
            COUNT(*) FILTER (WHERE source_type = 'BROWSER_GPS')::int AS gps_captures,
            COUNT(*) FILTER (WHERE is_significant_move = true)::int AS significant_moves
          FROM visitor_locations
          WHERE observed_at >= ${cutoffIso}::timestamptz
          GROUP BY day_key
        `),
        db
          .select()
          .from(visitorLocations)
          .orderBy(desc(visitorLocations.observedAt))
          .limit(30),
        db
          .select()
          .from(locationRetentionRuns)
          .orderBy(desc(locationRetentionRuns.executedAt))
          .limit(1),
      ]);

      const locKpi: any = extractRows(locKpiRes)[0] || {};
      const sessKpi: any = extractRows(sessKpiRes)[0] || {};
      const consentRows = extractRows(consentRes);
      const cityRows = extractRows(cityRes);
      const countryRows = extractRows(countryRes);
      const corridorRows = extractRows(corridorRes);
      const trendRows = extractRows(trendRes);

      const totalGeoObservations = Number(locKpi.total_geo_observations ?? 0);
      const uniqueGeoVisitors = Number(locKpi.unique_geo_visitors ?? 0);
      const totalUniqueGeo = Math.max(uniqueGeoVisitors, 1);

      const consentCounts: Record<LocationConsentStatus, number> = {
        NOT_ASKED: 0,
        GRANTED: 0,
        DENIED: 0,
        REVOKED: 0,
        EXPIRED: 0,
      };
      let totalLatestConsents = 0;
      for (const r of consentRows) {
        const status = r.consent_status as LocationConsentStatus;
        const cnt = Number(r.count ?? 0);
        if (status in consentCounts) {
          consentCounts[status] = cnt;
          totalLatestConsents += cnt;
        }
      }

      const gpsConsentedVisitors = consentCounts.GRANTED;
      const gpsDeniedVisitors = consentCounts.DENIED;
      const gpsRevokedVisitors = consentCounts.REVOKED;
      const consentPromptedTotal = gpsConsentedVisitors + gpsDeniedVisitors + gpsRevokedVisitors;
      const gpsOptInRatePct =
        consentPromptedTotal > 0
          ? Math.round((gpsConsentedVisitors / consentPromptedTotal) * 100)
          : 0;

      const totalConsentsDenom = Math.max(totalLatestConsents, 1);

      const trendByDay = new Map<
        string,
        { ipCaptures: number; gpsCaptures: number; significantMoves: number }
      >();
      for (const r of trendRows) {
        if (r.day_key) {
          trendByDay.set(String(r.day_key), {
            ipCaptures: Number(r.ip_captures ?? 0),
            gpsCaptures: Number(r.gps_captures ?? 0),
            significantMoves: Number(r.significant_moves ?? 0),
          });
        }
      }

      const avgDistRaw = locKpi.avg_nearest_distance_km;
      const avgNearestCorridorKm =
        avgDistRaw !== null && avgDistRaw !== undefined && Number.isFinite(Number(avgDistRaw))
          ? Number(Number(avgDistRaw).toFixed(2))
          : null;

      return {
        kpis: {
          totalGeoObservations,
          uniqueGeoVisitors,
          ipOriginSessions: Number(sessKpi.ip_origin_sessions ?? 0),
          unresolvedIpObservationsCount: Number(locKpi.unresolved_ip_count ?? 0),
          gpsConsentedVisitors,
          gpsDeniedVisitors,
          gpsRevokedVisitors,
          gpsOptInRatePct,
          activeGpsSessions: Number(sessKpi.active_gps_sessions ?? 0),
          completedSessions: Number(sessKpi.completed_sessions ?? 0),
          significantMoversCount: Number(locKpi.significant_movers_count ?? 0),
          avgNearestCorridorKm,
        },
        originByCity: cityRows.map((r: any) => ({
          city: String(r.city),
          regionName: String(r.region_name || '—'),
          countryCode: String(r.country_code || '—'),
          visitors: Number(r.visitors ?? 0),
          sessions: Number(r.sessions ?? 0),
          gpsOptInCount: Number(r.gps_opt_in_count ?? 0),
        })),
        originByCountry: countryRows.map((r: any) => {
          const visitors = Number(r.visitors ?? 0);
          return {
            countryCode: String(r.country_code),
            countryName: String(r.country_name || r.country_code),
            visitors,
            percentage: Math.round((visitors / totalUniqueGeo) * 100),
          };
        }),
        consentBreakdown: (
          ['GRANTED', 'DENIED', 'REVOKED', 'NOT_ASKED', 'EXPIRED'] as LocationConsentStatus[]
        ).map((status) => ({
          status,
          count: consentCounts[status] || 0,
          percentage:
            totalLatestConsents > 0
              ? Math.round(((consentCounts[status] || 0) / totalConsentsDenom) * 100)
              : 0,
        })),
        corridorHits: corridorRows.map((r: any) => {
          const avgCorRaw = r.avg_distance_km;
          return {
            locationId: r.nearest_location_id ?? null,
            locationName: String(r.nearest_location_name),
            visitorHits: Number(r.visitor_hits ?? 0),
            gpsHits: Number(r.gps_hits ?? 0),
            avgDistanceKm:
              avgCorRaw !== null && avgCorRaw !== undefined && Number.isFinite(Number(avgCorRaw))
                ? Number(Number(avgCorRaw).toFixed(2))
                : null,
          };
        }),
        dailyTrend: trendDates.map((date) => {
          const hit = trendByDay.get(date);
          return {
            date,
            ipCaptures: hit?.ipCaptures ?? 0,
            gpsCaptures: hit?.gpsCaptures ?? 0,
            significantMoves: hit?.significantMoves ?? 0,
          };
        }),
        recentObservations: recentRows.map((r) => this.mapLocation(r)),
        lastRetentionRun: runRows[0] ? this.mapRetentionRun(runRows[0]) : null,
      };
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.getAdminOverviewAggregates();
      }
      throw err;
    }
  }

  async purgeExpiredLocationData(
    options?: RetentionExecutionOptions
  ): Promise<LocationRetentionRunEntity> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.purgeExpiredLocationData(options);

    const now = options?.now || new Date();
    const dryRun = Boolean(options?.dryRun);
    const ipCutoff = new Date(now.getTime() - LOCATION_RETENTION_POLICY.IP_GEO_DAYS * DAY_MS);
    const preciseCutoff = new Date(
      now.getTime() - LOCATION_RETENTION_POLICY.PRECISE_GPS_DAYS * DAY_MS
    );
    const consentCutoff = new Date(
      now.getTime() - LOCATION_RETENTION_POLICY.CONSENT_RECORD_DAYS * DAY_MS
    );

    try {
      const ipWhere = and(
        inArray(visitorLocations.sourceType, ['IP_EDGE', 'IP_FALLBACK']),
        or(
          lte(visitorLocations.observedAt, ipCutoff),
          lte(visitorLocations.retentionExpiresAt, now)
        )
      );

      const preciseWhere = and(
        or(
          isNotNull(visitorLocations.preciseLatitude),
          isNotNull(visitorLocations.preciseLongitude)
        ),
        or(
          lte(visitorLocations.observedAt, preciseCutoff),
          lte(visitorLocations.preciseExpiresAt, now)
        )
      );

      const consentWhere = or(
        lte(visitorLocationConsents.expiresAt, now),
        lte(visitorLocationConsents.updatedAt, consentCutoff)
      );

      let ipLocationsPurged = 0;
      let preciseGpsCleared = 0;
      let consentsPurged = 0;

      if (dryRun) {
        const [ipCountRes, gpsCountRes, consentCountRes] = await Promise.all([
          db.select({ count: sql<number>`count(*)::int` }).from(visitorLocations).where(ipWhere),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(visitorLocations)
            .where(preciseWhere),
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(visitorLocationConsents)
            .where(consentWhere),
        ]);
        ipLocationsPurged = Number(ipCountRes[0]?.count ?? 0);
        preciseGpsCleared = Number(gpsCountRes[0]?.count ?? 0);
        consentsPurged = Number(consentCountRes[0]?.count ?? 0);
      } else {
        const deletedIp = await db
          .delete(visitorLocations)
          .where(ipWhere)
          .returning({ id: visitorLocations.id });
        ipLocationsPurged = deletedIp.length;

        const clearedPrecise = await db
          .update(visitorLocations)
          .set({
            preciseLatitude: null,
            preciseLongitude: null,
            accuracyMeters: null,
            preciseExpiresAt: null,
          } as any)
          .where(preciseWhere)
          .returning({ id: visitorLocations.id });
        preciseGpsCleared = clearedPrecise.length;

        await db
          .update(visitorLocationSessions)
          .set({
            gpsShared: false,
            latestGpsLatitude: null,
            latestGpsLongitude: null,
            latestGpsAccuracyMeters: null,
            latestGpsObservedAt: null,
            updatedAt: now,
          } as any)
          .where(lte(visitorLocationSessions.latestGpsObservedAt, preciseCutoff));

        const deletedConsents = await db
          .delete(visitorLocationConsents)
          .where(consentWhere)
          .returning({ id: visitorLocationConsents.id });
        consentsPurged = deletedConsents.length;
      }

      const [runRow] = await db
        .insert(locationRetentionRuns)
        .values({
          id: `lret-${crypto.randomUUID()}`,
          triggeredByStaffId: options?.triggeredByStaffId ?? null,
          dryRun,
          anonymousTelemetryPurged: options?.anonymousTelemetryPurgedCount ?? 0,
          ipLocationsPurged,
          preciseGpsCleared,
          consentsPurged,
          executedAt: now,
        } as any)
        .returning();

      return this.mapRetentionRun(runRow);
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.purgeExpiredLocationData(options);
      }
      throw err;
    }
  }

  async getLastRetentionRun(): Promise<LocationRetentionRunEntity | null> {
    const db = await getDbReady();
    if (!db) return this.memoryFallback.getLastRetentionRun();

    try {
      const rows = await db
        .select()
        .from(locationRetentionRuns)
        .orderBy(desc(locationRetentionRuns.executedAt))
        .limit(1);
      return rows[0] ? this.mapRetentionRun(rows[0]) : null;
    } catch (err) {
      if (isMissingLocationTablesError(err)) {
        return this.memoryFallback.getLastRetentionRun();
      }
      throw err;
    }
  }
}

export const locationIntelligenceRepository: ILocationIntelligenceRepository =
  new LocationIntelligenceRepositoryPostgres();
