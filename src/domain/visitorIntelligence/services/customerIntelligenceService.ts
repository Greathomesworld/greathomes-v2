import crypto from 'crypto';
import { sql } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { getDbReady } from '../../../db/client.ts';
import {
  AreaBasisType,
  AttributionSummaryDto,
  Customer360ProfileDto,
  CustomerDirectoryFilterDto,
  CustomerDirectoryItemDto,
  CustomerEnquirySummaryDto,
  CustomerIntentSummaryDto,
  CustomerSiteVisitSummaryDto,
  CustomerTimelineItemDto,
  EvidenceIndicatorDto,
  IngestTelemetryEventInput,
  VisitorDetailDto,
  VisitorDeviceClass,
  VisitorEventEntity,
  VisitorEventType,
  VisitorIntelligenceOverviewDto,
} from '../entities.ts';
import {
  extractCookiesFromRequest,
  hashVisitorIp,
  isOptedOutRequest,
  normalizeBrowserFamily,
  normalizeDeviceClass,
   redactSensitiveStringValue,
  sanitizeEventMetadata,
  sanitizeShortText,
  sanitizeUrlPath,
  validateAreaBasis,
  validateEntityType,
  validateEventType,
} from '../validation.ts';
import { visitorIntelligenceRepository } from '../repositories/visitorIntelligenceRepository.ts';
import {
  customerPreferenceRepository,
  customerRepository,
  locationWatchRepository,
  projectWatchRepository,
  recentlyViewedRepository,
  savedItemRepository,
} from '../../customer/repositories/index.ts';
import { customerService } from '../../customer/services/customerService.ts';
import { watchlistService } from '../../customer/services/watchlistService.ts';
import { enquiryRepository } from '../../enquiry/repositories/enquiryRepository.ts';
import { ENQUIRY_STATUS_LABELS, EnquiryEntity } from '../../enquiry/entities/enquiryEntity.ts';
import {
  siteVisitRepository,
  isMissingSiteVisitsRelationError,
} from '../../../infrastructure/repositories/postgres/siteVisitRepositoryPostgres.ts';
import { projectRepository } from '../../../infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { developerRepository } from '../../../infrastructure/repositories/memory/developerRepositoryMemory.ts';
import { isStrictTestEnvironment } from '../../../lib/persistenceGuard.ts';
import { resaleListingRepository } from '../../projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../../projects/repositories/rentalRepository.ts';
import { locationIntelligenceService } from '../../locationIntelligence/services/locationIntelligenceService.ts';
import { linkVisitorIdentityToCustomer } from './identityLinkingService.ts';
import { customerInterestRepository } from '../repositories/customerInterestRepository.ts';
import { buyingIntentService } from './buyingIntentService.ts';
import { canonicalizeSearchEventMetadata, type PublishedSearchCatalog } from '../searchTelemetry.ts';

const SEARCH_CATALOG_CACHE_TTL_MS = 30_000;
let cachedSearchCatalog: { catalog: PublishedSearchCatalog; expiresAt: number } | null = null;

async function getPublishedSearchCatalog(): Promise<PublishedSearchCatalog> {
  const now = Date.now();
  if (!isStrictTestEnvironment() && cachedSearchCatalog && cachedSearchCatalog.expiresAt > now) {
    return cachedSearchCatalog.catalog;
  }

  const [locations, projects, developers] = await Promise.all([
    locationRepository.findAll().catch(() => []),
    projectRepository.list({ lifecycleStatus: 'PUBLISHED', isPublished: true }).catch(() => []),
    developerRepository.list({ status: 'PUBLISHED' }).catch(() => []),
  ]);

  const catalog: PublishedSearchCatalog = { locations, projects, developers };
  if (!isStrictTestEnvironment()) {
    cachedSearchCatalog = { catalog, expiresAt: now + SEARCH_CATALOG_CACHE_TTL_MS };
  }
  return catalog;
}

export interface TelemetryIngestionResult {
  accepted: boolean;
  optedOut?: boolean;
  deduplicated?: boolean;
  visitorId: string;
  sessionId: string;
  cookiesRotated: boolean;
  eventId?: string;
  error?: string;
}

export interface StaffViewerContext {
  staffId: string;
  role: string;
  canViewPii: boolean;
  canWriteIntelligence?: boolean;
  canViewPreciseLocation?: boolean;
}

export function maskPhoneNumber(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `+91 ••••• •${digits.slice(-4)}`;
}

export function maskEmailAddress(email?: string | null): string | null {
  if (!email) return null;
  const parts = email.split('@');
  if (parts.length !== 2) return '•••@•••';
  const [local, domain] = parts;
  const visible = local.slice(0, 2);
  return `${visible}•••@${domain}`;
}

export function maskCustomerName(name?: string | null): string {
  if (!name || !name.trim()) return 'Customer';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => (part.length <= 1 ? `${part}•••` : `${part[0]}•••`))
    .join(' ');
}

export function redactMetadataForRole(
  metadata: Record<string, any> | null | undefined,
  canViewPii: boolean
): Record<string, any> {
  if (!metadata) return {};
  if (canViewPii) return metadata;
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (typeof v === 'string') {
      copy[k] = redactSensitiveStringValue(v);
    } else if (Array.isArray(v)) {
      copy[k] = v.map((item) =>
        typeof item === 'string' ? redactSensitiveStringValue(item) : item
      );
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

function normalizePhone10(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export class CustomerIntelligenceService {
  /**
   * Resolves a human-readable entity title and slug from canonical repositories
   */
  async resolveEntityLabel(
    entityType: string | null | undefined,
    entityId: string | null | undefined,
    fallbackSlug?: string | null
  ): Promise<{ title: string; slug: string | null; locationName?: string }> {
    if (!entityId) {
      return { title: fallbackSlug || 'Unknown', slug: fallbackSlug || null };
    }
    try {
      if (entityType === 'PROJECT') {
        const proj =
          (await projectRepository.findById(entityId)) ||
          (await projectRepository.findBySlug(entityId));
        if (proj) {
          let locName: string | undefined;
          if (proj.locationId) {
            const loc = await locationRepository.findById(proj.locationId);
            locName = loc?.name;
          }
          return { title: proj.name, slug: proj.slug, locationName: locName };
        }
      } else if (entityType === 'LOCATION') {
        const loc =
          (await locationRepository.findById(entityId)) ||
          (await locationRepository.findBySlug(entityId));
        if (loc) {
          return { title: loc.name, slug: loc.slug, locationName: loc.name };
        }
      } else if (entityType === 'RESALE_LISTING') {
        const listing =
          (await resaleListingRepository.findById(entityId)) ||
          (await resaleListingRepository.findBySlug(entityId));
        if (listing) {
          return {
            title: `${listing.bedroomCount} BHK ${listing.propertyType} Resale`,
            slug: listing.slug || listing.id,
          };
        }
      } else if (entityType === 'RENTAL_LISTING') {
        const listing =
          (await rentalListingRepository.findById(entityId)) ||
          (await rentalListingRepository.findBySlug(entityId));
        if (listing) {
          return {
            title: `${listing.bedroomCount} BHK ${listing.propertyType} Rental`,
            slug: listing.slug || listing.id,
          };
        }
      }
    } catch {
      // Safe fallback
    }
    return { title: fallbackSlug || entityId, slug: fallbackSlug || entityId };
  }

  /**
   * Batch-resolves entity labels for projects, locations, resale listings, and rental listings
   * upfront before entering formatting/timeline loops, eliminating N+1 repository lookups.
   */
  private async preloadEntityLabelCache(
    labelCache: Map<string, Promise<{ title: string; slug: string | null; locationName?: string }>>,
    refs: Array<{
      entityType: string | null | undefined;
      entityId: string | null | undefined;
      fallbackSlug?: string | null;
    }>
  ): Promise<void> {
    const projectIds = new Set<string>();
    const locationIds = new Set<string>();
    const resaleIds = new Set<string>();
    const rentalIds = new Set<string>();

    const normalizeUuid = (val: string) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

    for (const ref of refs) {
      if (!ref.entityId || !ref.entityType) continue;
      const keyNoSlug = `${ref.entityType}:${ref.entityId}`;
      const keyWithSlug = `${ref.entityType}:${ref.entityId}:${ref.fallbackSlug || ''}`;
      if (labelCache.has(keyNoSlug) && labelCache.has(keyWithSlug)) continue;

      if (ref.entityType === 'PROJECT' && normalizeUuid(ref.entityId)) {
        projectIds.add(ref.entityId);
      } else if (ref.entityType === 'LOCATION' && normalizeUuid(ref.entityId)) {
        locationIds.add(ref.entityId);
      } else if (ref.entityType === 'RESALE_LISTING') {
        resaleIds.add(ref.entityId);
      } else if (ref.entityType === 'RENTAL_LISTING') {
        rentalIds.add(ref.entityId);
      }
    }

    if (
      projectIds.size === 0 &&
      locationIds.size === 0 &&
      resaleIds.size === 0 &&
      rentalIds.size === 0
    ) {
      return;
    }

    const [projRows, locRows, resaleRows, rentalRows] = await Promise.all([
      projectIds.size > 0
        ? projectRepository.findByIds(Array.from(projectIds)).catch(() => [])
        : Promise.resolve([]),
      locationIds.size > 0
        ? locationRepository.findByIds(Array.from(locationIds)).catch(() => [])
        : Promise.resolve([]),
      resaleIds.size > 0
        ? resaleListingRepository.findByIds(Array.from(resaleIds)).catch(() => [])
        : Promise.resolve([]),
      rentalIds.size > 0
        ? rentalListingRepository.findByIds(Array.from(rentalIds)).catch(() => [])
        : Promise.resolve([]),
    ]);

    const locMap = new Map(locRows.map((l) => [l.id, l]));
    const missingProjLocIds = Array.from(
      new Set(
        projRows
          .map((p) => p.locationId)
          .filter((lid): lid is string => Boolean(lid) && !locMap.has(lid) && normalizeUuid(lid))
      )
    );
    if (missingProjLocIds.length > 0) {
      const extraLocs = await locationRepository.findByIds(missingProjLocIds).catch(() => []);
      for (const l of extraLocs) {
        locMap.set(l.id, l);
      }
    }

    const projMap = new Map<string, any>();
    for (const p of projRows) projMap.set(p.id, p);
    const resaleMap = new Map<string, any>();
    for (const r of resaleRows) resaleMap.set(r.id, r);
    const rentalMap = new Map<string, any>();
    for (const r of rentalRows) rentalMap.set(r.id, r);

    for (const ref of refs) {
      if (!ref.entityId || !ref.entityType) continue;
      let resolved: { title: string; slug: string | null; locationName?: string } | null = null;

      if (ref.entityType === 'PROJECT') {
        const proj = projMap.get(ref.entityId);
        if (proj) {
          resolved = {
            title: proj.name,
            slug: proj.slug,
            locationName: proj.locationId ? locMap.get(proj.locationId)?.name : undefined,
          };
        } else if (normalizeUuid(ref.entityId)) {
          resolved = {
            title: ref.fallbackSlug || ref.entityId,
            slug: ref.fallbackSlug || ref.entityId,
          };
        }
      } else if (ref.entityType === 'LOCATION') {
        const loc = locMap.get(ref.entityId);
        if (loc) {
          resolved = {
            title: loc.name,
            slug: loc.slug,
            locationName: loc.name,
          };
        } else if (normalizeUuid(ref.entityId)) {
          resolved = {
            title: ref.fallbackSlug || ref.entityId,
            slug: ref.fallbackSlug || ref.entityId,
          };
        }
      } else if (ref.entityType === 'RESALE_LISTING') {
        const listing = resaleMap.get(ref.entityId);
        if (listing) {
          resolved = {
            title: `${listing.bedroomCount} BHK ${listing.propertyType} Resale`,
            slug: listing.slug || listing.id,
          };
        }
      } else if (ref.entityType === 'RENTAL_LISTING') {
        const listing = rentalMap.get(ref.entityId);
        if (listing) {
          resolved = {
            title: `${listing.bedroomCount} BHK ${listing.propertyType} Rental`,
            slug: listing.slug || listing.id,
          };
        }
      }

      if (resolved) {
        const promise = Promise.resolve(resolved);
        labelCache.set(`${ref.entityType}:${ref.entityId}`, promise);
        labelCache.set(`${ref.entityType}:${ref.entityId}:${ref.fallbackSlug || ''}`, promise);
      }
    }
  }

  /**
   * Validates and persists a first-party behavioral event
   */
  async ingestEvent(
    req: Request | NextRequest,
    rawBody: any,
    authenticatedCustomerId?: string | null,
    ipAddress?: string | null
  ): Promise<TelemetryIngestionResult> {
    const cookies = extractCookiesFromRequest(req);
    let visitorId =
      cookies.visitorId ||
      (typeof rawBody?.visitorId === 'string' && rawBody.visitorId.length <= 64
        ? rawBody.visitorId
        : '') ||
      crypto.randomUUID();
    let sessionId =
      cookies.sessionId ||
      (typeof rawBody?.sessionId === 'string' && rawBody.sessionId.length <= 64
        ? rawBody.sessionId
        : '') ||
      crypto.randomUUID();

    if (isOptedOutRequest(req) || rawBody?.optOut === true) {
      return {
        accepted: false,
        optedOut: true,
        visitorId,
        sessionId,
        cookiesRotated: false,
      };
    }

    const eventType = validateEventType(rawBody?.eventType);
    if (!eventType) {
      return {
        accepted: false,
        visitorId,
        sessionId,
        cookiesRotated: false,
        error: 'Invalid or unsupported telemetry eventType.',
      };
    }

    const entityType = validateEntityType(rawBody?.entityType);
    if (rawBody?.entityType !== undefined && rawBody?.entityType !== null && !entityType && rawBody?.entityType !== '') {
      return {
        accepted: false,
        visitorId,
        sessionId,
        cookiesRotated: false,
        error: 'Invalid entityType.',
      };
    }

    const areaBasis = validateAreaBasis(rawBody?.areaBasis);
    if (rawBody?.areaBasis !== undefined && rawBody?.areaBasis !== null && !areaBasis && rawBody?.areaBasis !== '') {
      return {
        accepted: false,
        visitorId,
        sessionId,
        cookiesRotated: false,
        error: 'Invalid areaBasis. Must be CARPET, BUILT_UP, or SUPER_BUILT_UP.',
      };
    }

    const metadataCheck = sanitizeEventMetadata(rawBody?.metadata);
    if (!metadataCheck.valid) {
      return {
        accepted: false,
        visitorId,
        sessionId,
        cookiesRotated: false,
        error: metadataCheck.error,
      };
    }

    const pagePath = sanitizeUrlPath(rawBody?.pagePath, 500) || '/';
    const pageTitle = sanitizeShortText(rawBody?.pageTitle, 200);
    const referrerUrl = sanitizeShortText(rawBody?.referrerUrl, 500);
    const utmSource = sanitizeShortText(rawBody?.utmSource, 120);
    const utmMedium = sanitizeShortText(rawBody?.utmMedium, 120);
    const utmCampaign = sanitizeShortText(rawBody?.utmCampaign, 160);
    const utmTerm = sanitizeShortText(rawBody?.utmTerm, 160);
    const utmContent = sanitizeShortText(rawBody?.utmContent, 160);
    const entityId = sanitizeShortText(rawBody?.entityId, 128);
    const entitySlug = sanitizeShortText(rawBody?.entitySlug, 220);
    const clientEventId = sanitizeShortText(rawBody?.clientEventId, 128);
    const durationSeconds =
      typeof rawBody?.durationSeconds === 'number' &&
      Number.isFinite(rawBody.durationSeconds) &&
      rawBody.durationSeconds >= 0
        ? Math.min(Math.round(rawBody.durationSeconds), 86400)
        : null;

    const userAgent = req.headers.get('user-agent');
    const deviceClass: VisitorDeviceClass = rawBody?.deviceClass
      ? normalizeDeviceClass(String(rawBody.deviceClass))
      : normalizeDeviceClass(userAgent);
    const browserFamily = normalizeBrowserFamily(userAgent);
    const ipHash = hashVisitorIp(ipAddress);

    let cookiesRotated = false;
    const effectiveCustomerId = authenticatedCustomerId || null;

    // Check existing visitor to prevent both shared-device cross-customer contamination
    // AND unauthenticated spoofing/replay of an already customer-linked visitorId!
    let existingVisitor = await visitorIntelligenceRepository.findVisitorById(visitorId);
    if (
      existingVisitor &&
      existingVisitor.customerId &&
      existingVisitor.customerId !== effectiveCustomerId
    ) {
      visitorId = crypto.randomUUID();
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
      existingVisitor = null;
    }

    // Check if session exists or belongs to a different visitor or different customer
    let existingSession = await visitorIntelligenceRepository.findSessionById(sessionId);
    if (
      existingSession &&
      (existingSession.visitorId !== visitorId ||
        (existingSession.customerId && existingSession.customerId !== effectiveCustomerId))
    ) {
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
      existingSession = null;
    }

    // Ensure visitor row exists WITHOUT incrementing sessionCount until deduplication check passes
    await visitorIntelligenceRepository.upsertVisitor({
      id: visitorId,
      customerId: effectiveCustomerId,
      utmSource,
      utmMedium,
      utmCampaign,
      utmTerm,
      utmContent,
      referrerUrl,
      landingPath: pagePath,
      deviceClass,
      browserFamily,
      ipHash,
      incrementSessionCount: false,
    });

    if (effectiveCustomerId) {
      const linkResult = await linkVisitorIdentityToCustomer(
        visitorId,
        effectiveCustomerId
      );
      if (linkResult.conflictDifferentCustomer) {
        visitorId = crypto.randomUUID();
        sessionId = crypto.randomUUID();
        cookiesRotated = true;
        existingVisitor = null;
        existingSession = null;
        await visitorIntelligenceRepository.upsertVisitor({
          id: visitorId,
          customerId: effectiveCustomerId,
          utmSource,
          utmMedium,
          utmCampaign,
          utmTerm,
          utmContent,
          referrerUrl,
          landingPath: pagePath,
          deviceClass,
          browserFamily,
          ipHash,
          incrementSessionCount: false,
        });
      }
    }

    // Ensure session row exists WITHOUT incrementing counters before recordEvent deduplication
    await visitorIntelligenceRepository.upsertSession({
      id: sessionId,
      visitorId,
      customerId: effectiveCustomerId,
      utmSource,
      utmMedium,
      utmCampaign,
      utmTerm,
      utmContent,
      referrerUrl,
      entryPath: pagePath,
      exitPath: pagePath,
      deviceClass,
      browserFamily,
      ipHash,
      incrementPageViews: false,
      incrementEvents: false,
      durationSeconds: durationSeconds ?? undefined,
    });

    let resolvedEntityType = entityType;
    let resolvedEntityId = entityId;
    let resolvedEntitySlug = entitySlug;
    let resolvedMetadata = metadataCheck.sanitized;

    if (
      eventType === 'SEARCH_EXECUTED' ||
      eventType === 'FILTER_APPLIED' ||
      eventType === 'NEARBY_SEARCH_EXECUTED'
    ) {
      const catalog = await getPublishedSearchCatalog();
      const canonicalized = canonicalizeSearchEventMetadata({
        eventType,
        pagePath,
        entityType: resolvedEntityType,
        entityId: resolvedEntityId,
        entitySlug: resolvedEntitySlug,
        metadata: resolvedMetadata,
        catalog,
      });
      resolvedEntityType = canonicalized.entityType ?? resolvedEntityType;
      resolvedEntityId = canonicalized.entityId ?? resolvedEntityId;
      resolvedEntitySlug = canonicalized.entitySlug ?? resolvedEntitySlug;
      resolvedMetadata = canonicalized.metadata;
    }

    const recorded = await visitorIntelligenceRepository.recordEvent({
      visitorId,
      sessionId,
      customerId: effectiveCustomerId,
      eventType,
      pagePath,
      pageTitle,
      entityType: resolvedEntityType,
      entityId: resolvedEntityId,
      entitySlug: resolvedEntitySlug,
      areaBasis,
      durationSeconds,
      clientEventId,
      metadata: resolvedMetadata,
    });

    // Only increment visitor & session counters when the event is NOT a duplicate!
    if (!recorded.deduplicated) {
      const updatedSession = await visitorIntelligenceRepository.upsertSession({
        id: sessionId,
        visitorId,
        customerId: effectiveCustomerId,
        utmSource,
        utmMedium,
        utmCampaign,
        utmTerm,
        utmContent,
        referrerUrl,
        entryPath: pagePath,
        exitPath: pagePath,
        deviceClass,
        browserFamily,
        ipHash,
        incrementPageViews: eventType === 'PAGE_VIEW',
        incrementEvents: true,
        durationSeconds: durationSeconds ?? undefined,
      });

      // Only the single atomic request that transitions a session's eventCount from 0 -> 1
      // may increment the visitor's sessionCount, and only when the visitor already had a prior session.
      if (updatedSession.eventCount === 1) {
        const visitorSessions = await visitorIntelligenceRepository.listSessionsByVisitorId(
          visitorId,
          2
        );
        const hasPriorSession = visitorSessions.some((s) => s.id !== sessionId);
        if (hasPriorSession) {
          await visitorIntelligenceRepository.upsertVisitor({
            id: visitorId,
            customerId: effectiveCustomerId,
            landingPath: pagePath,
            deviceClass,
            browserFamily,
            ipHash,
            incrementSessionCount: true,
          });
        }
      }
    }

    // If customer is authenticated and viewing a property, automatically keep recently_viewed in sync
    if (effectiveCustomerId && entityId && !recorded.deduplicated) {
      try {
        if (eventType === 'PROJECT_VIEW') {
          await recentlyViewedRepository.recordView(effectiveCustomerId, 'PROJECT', entityId);
        } else if (eventType === 'RESALE_LISTING_VIEW') {
          await recentlyViewedRepository.recordView(effectiveCustomerId, 'RESALE_LISTING', entityId);
        } else if (eventType === 'RENTAL_LISTING_VIEW') {
          await recentlyViewedRepository.recordView(effectiveCustomerId, 'RENTAL_LISTING', entityId);
        }
      } catch {
        // Non-fatal
      }
    }

    // Passively capture IP/Edge approximate geographic origin (zero external APIs, once per session)
    if (!recorded.deduplicated) {
      try {
        await locationIntelligenceService.captureIpOriginForSession({
          req,
          visitorId,
          sessionId,
          customerId: effectiveCustomerId,
          ipAddress,
        });
      } catch {
        // Non-blocking location intelligence capture
      }
    }

    return {
      accepted: true,
      deduplicated: recorded.deduplicated,
      visitorId,
      sessionId,
      cookiesRotated,
      eventId: recorded.event.id,
    };
  }

  /**
   * Prevents unauthenticated or cross-customer enquiry attribution poisoning AND guarantees
   * that every non-null visitorId and sessionId referenced by an enquiry exists in
   * `visitors` and `visitor_sessions` BEFORE the enquiry row is inserted.
   *
   * If telemetry opt-out is active or if attribution persistence encounters a database error,
   * safely falls back to `{ visitorId: null, sessionId: null, rotated: false }` so enquiry
   * submission remains reliable without violating foreign-key constraints.
   */
  async resolveSafeEnquiryAttribution(params: {
    visitorId: string | null;
    sessionId: string | null;
    authenticatedCustomerId: string | null;
    req?: Request | NextRequest | null;
    sourcePage?: string | null;
    ipAddress?: string | null;
    deferTask?: (task: () => Promise<void>) => void;
  }): Promise<{
    visitorId: string | null;
    sessionId: string | null;
    rotated: boolean;
  }> {
    if (params.req && isOptedOutRequest(params.req)) {
      return { visitorId: null, sessionId: null, rotated: false };
    }

    let visitorId =
      typeof params.visitorId === 'string' && params.visitorId.trim().length > 0
        ? params.visitorId.trim()
        : null;
    let sessionId =
      typeof params.sessionId === 'string' && params.sessionId.trim().length > 0
        ? params.sessionId.trim()
        : null;

    if (!visitorId && !sessionId) {
      return { visitorId: null, sessionId: null, rotated: false };
    }

    const effectiveCustomerId = params.authenticatedCustomerId || null;
    let rotated = false;

    try {
      if (visitorId && visitorId.length > 64) {
        visitorId = crypto.randomUUID();
        rotated = true;
      }
      if (sessionId && sessionId.length > 64) {
        sessionId = crypto.randomUUID();
        rotated = true;
      }

      // A session row requires a non-null parent visitorId
      if (sessionId && !visitorId) {
        visitorId = crypto.randomUUID();
        rotated = true;
      }

      // Parallelize independent read checks (1 round-trip instead of 2 sequential reads)
      let existingVisitor = null;
      let existingSession = null;
      if (!rotated) {
        const [v, s] = await Promise.all([
          visitorId ? visitorIntelligenceRepository.findVisitorById(visitorId) : Promise.resolve(null),
          sessionId ? visitorIntelligenceRepository.findSessionById(sessionId) : Promise.resolve(null),
        ]);
        existingVisitor = v;
        existingSession = s;
      }

      if (
        visitorId &&
        existingVisitor &&
        existingVisitor.customerId &&
        existingVisitor.customerId !== effectiveCustomerId
      ) {
        visitorId = crypto.randomUUID();
        if (sessionId) {
          sessionId = crypto.randomUUID();
        }
        rotated = true;
        existingVisitor = null;
        existingSession = null;
      }

      if (
        sessionId &&
        !rotated &&
        existingSession &&
        ((visitorId && existingSession.visitorId !== visitorId) ||
          (existingSession.customerId && existingSession.customerId !== effectiveCustomerId))
      ) {
        sessionId = crypto.randomUUID();
        rotated = true;
        existingSession = null;
      }

      // Fast path: when existing visitor/session rows ALREADY exist in PostgreSQL, belong together,
      // have zero customer conflict, and (if authenticated) are already linked to this exact customer,
      // FK constraints are guaranteed satisfied with 0 blocking write round-trips.
      // Post-response telemetry (`ENQUIRY_SUBMITTED`) refreshes timestamps asynchronously.
      const visitorAlreadyValid =
        !visitorId ||
        (Boolean(existingVisitor) &&
          (!effectiveCustomerId || existingVisitor!.customerId === effectiveCustomerId));
      const sessionAlreadyValid =
        !sessionId ||
        (Boolean(existingSession) &&
          existingSession!.visitorId === visitorId &&
          (!effectiveCustomerId || existingSession!.customerId === effectiveCustomerId));

      if (!rotated && visitorAlreadyValid && sessionAlreadyValid) {
        return { visitorId, sessionId, rotated: false };
      }

      const userAgent = params.req?.headers?.get('user-agent') || null;
      const deviceClass = normalizeDeviceClass(userAgent);
      const browserFamily = normalizeBrowserFamily(userAgent);
      const ipHash = hashVisitorIp(params.ipAddress);
      const landingPath = sanitizeUrlPath(params.sourcePage, 500) || '/';

      const needsVisitorUpsert = !visitorAlreadyValid || rotated;
      if (visitorId && needsVisitorUpsert) {
        const upsertedVisitor = await visitorIntelligenceRepository.upsertVisitor({
          id: visitorId,
          customerId: effectiveCustomerId,
          landingPath,
          deviceClass,
          browserFamily,
          ipHash,
          incrementSessionCount: false,
        });

        // Detect concurrent cross-customer race atomically from COALESCE-protected RETURNING row
        if (
          effectiveCustomerId &&
          upsertedVisitor.customerId &&
          upsertedVisitor.customerId !== effectiveCustomerId
        ) {
          visitorId = crypto.randomUUID();
          if (sessionId) {
            sessionId = crypto.randomUUID();
          }
          rotated = true;
          existingSession = null;
          await visitorIntelligenceRepository.upsertVisitor({
            id: visitorId,
            customerId: effectiveCustomerId,
            landingPath,
            deviceClass,
            browserFamily,
            ipHash,
            incrementSessionCount: false,
          });
        } else if (effectiveCustomerId) {
          // Backfill prior anonymous sessions/events for this visitor without blocking HTTP 201
          // when a post-response scheduler (`after()`) is available.
          const linkVisitorId = visitorId;
          const runBackfillLink = async () => {
            await linkVisitorIdentityToCustomer(
              linkVisitorId,
              effectiveCustomerId
            );
          };
          if (params.deferTask) {
            params.deferTask(runBackfillLink);
          } else {
            const linkResult = await linkVisitorIdentityToCustomer(
              linkVisitorId,
              effectiveCustomerId
            );
            if (linkResult.conflictDifferentCustomer) {
              visitorId = crypto.randomUUID();
              if (sessionId) {
                sessionId = crypto.randomUUID();
              }
              rotated = true;
              existingSession = null;
              await visitorIntelligenceRepository.upsertVisitor({
                id: visitorId,
                customerId: effectiveCustomerId,
                landingPath,
                deviceClass,
                browserFamily,
                ipHash,
                incrementSessionCount: false,
              });
            }
          }
        }
      }

      const needsSessionUpsert = Boolean(sessionId && visitorId) && (!sessionAlreadyValid || rotated);
      if (sessionId && visitorId && needsSessionUpsert) {
        await visitorIntelligenceRepository.upsertSession({
          id: sessionId,
          visitorId,
          customerId: effectiveCustomerId,
          entryPath: landingPath,
          exitPath: landingPath,
          deviceClass,
          browserFamily,
          ipHash,
          incrementPageViews: false,
          incrementEvents: false,
        });
      }

      return { visitorId, sessionId, rotated };
    } catch {
      // Safe fallback: if attribution persistence fails, clear visitor/session attribution
      // so the customer's enquiry still succeeds without foreign-key violations.
      return { visitorId: null, sessionId: null, rotated: false };
    }
  }

  /**
   * Links an anonymous first-party visitor/session to a newly OTP-authenticated customer.
   * Preserves shared-device isolation (rotates visitor/session cookies if prior visitor belonged to a different customer).
   */
  async handleCustomerAuthenticated(params: {
    req: Request | NextRequest;
    customerId: string;
    isNewProfile?: boolean;
    ipAddress?: string | null;
  }): Promise<{
    visitorId: string;
    sessionId: string;
    cookiesRotated: boolean;
    backfilledEvents: number;
  }> {
    const cookies = extractCookiesFromRequest(params.req);
    let visitorId = cookies.visitorId || crypto.randomUUID();
    let sessionId = cookies.sessionId || crypto.randomUUID();
    let cookiesRotated = !cookies.visitorId || !cookies.sessionId;
    let backfilledEvents = 0;

    const userAgent = params.req.headers.get('user-agent');
    const deviceClass = normalizeDeviceClass(userAgent);
    const browserFamily = normalizeBrowserFamily(userAgent);
    const ipHash = hashVisitorIp(params.ipAddress);

    // Ensure visitor exists before linking
    await visitorIntelligenceRepository.upsertVisitor({
      id: visitorId,
      deviceClass,
      browserFamily,
      ipHash,
      landingPath: '/',
    });

    const linkResult = await linkVisitorIdentityToCustomer(
      visitorId,
      params.customerId
    );

    if (linkResult.conflictDifferentCustomer) {
      // Shared device where previous visitor was linked to another customer!
      // Rotate to a clean visitor & session for the new customer.
      visitorId = crypto.randomUUID();
      sessionId = crypto.randomUUID();
      cookiesRotated = true;
      await visitorIntelligenceRepository.upsertVisitor({
        id: visitorId,
        customerId: params.customerId,
        deviceClass,
        browserFamily,
        ipHash,
        landingPath: '/',
        incrementSessionCount: true,
      });
    } else {
      backfilledEvents = linkResult.backfilledEvents;

      // Sync prior anonymous property views from this visitor into recently_viewed
      try {
        const priorEvents = await visitorIntelligenceRepository.listEvents({
          visitorId,
          limit: 50,
        });
        for (const ev of priorEvents.slice().reverse()) {
          if (!ev.entityId) continue;
          if (ev.eventType === 'PROJECT_VIEW') {
            await recentlyViewedRepository.recordView(params.customerId, 'PROJECT', ev.entityId);
          } else if (ev.eventType === 'RESALE_LISTING_VIEW') {
            await recentlyViewedRepository.recordView(params.customerId, 'RESALE_LISTING', ev.entityId);
          } else if (ev.eventType === 'RENTAL_LISTING_VIEW') {
            await recentlyViewedRepository.recordView(params.customerId, 'RENTAL_LISTING', ev.entityId);
          }
        }
      } catch {
        // Non-fatal
      }
    }

    await visitorIntelligenceRepository.upsertSession({
      id: sessionId,
      visitorId,
      customerId: params.customerId,
      entryPath: '/',
      exitPath: '/',
      deviceClass,
      browserFamily,
      ipHash,
      incrementEvents: true,
    });

    await visitorIntelligenceRepository.recordEvent({
      visitorId,
      sessionId,
      customerId: params.customerId,
      eventType: 'OTP_VERIFIED',
      pagePath: '/account',
      metadata: {
        isNewProfile: Boolean(params.isNewProfile),
        linkedPriorEvents: backfilledEvents,
      },
    });

    if (params.isNewProfile) {
      await visitorIntelligenceRepository.recordEvent({
        visitorId,
        sessionId,
        customerId: params.customerId,
        eventType: 'PROFILE_COMPLETED',
        pagePath: '/account',
        metadata: {},
      });
    }

    return {
      visitorId,
      sessionId,
      cookiesRotated,
      backfilledEvents,
    };
  }

  /**
   * Builds explainable, factual evidence indicators (never opaque 0-100 or speculative AI scores)
   */
  private buildEvidenceIndicators(params: {
    hasOtpPhone: boolean;
    enquiryCount: number;
    siteVisitCount: number;
    savedCount: number;
    watchedLocationsCount: number;
    watchedProjectsCount: number;
    comparisonCount: number;
    repeatedViews: Array<{ title: string; count: number }>;
    sessionCount: number;
    startedUnsubmitEnquiryCount: number;
  }): EvidenceIndicatorDto[] {
    const indicators: EvidenceIndicatorDto[] = [];

    if (params.siteVisitCount > 0) {
      indicators.push({
        code: 'SITE_VISIT_REQUESTED',
        label: 'Site visit requested',
        detail: `${params.siteVisitCount} site visit${params.siteVisitCount > 1 ? 's' : ''} requested or scheduled`,
        tone: 'emerald',
      });
    }

    if (params.enquiryCount > 0) {
      indicators.push({
        code: 'ENQUIRY_SUBMITTED',
        label: 'Enquiry submitted',
        detail: `${params.enquiryCount} verified property enquir${params.enquiryCount > 1 ? 'ies' : 'y'} submitted`,
        tone: 'emerald',
      });
    }

    if (params.repeatedViews.length > 0) {
      const top = params.repeatedViews[0];
      indicators.push({
        code: 'REPEATED_VIEWS',
        label: 'Repeated property views',
        detail: `Viewed ${top.title} ${top.count} times`,
        tone: 'amber',
      });
    }

    if (params.savedCount > 0 || params.watchedProjectsCount > 0) {
      const totalShortlisted = params.savedCount + params.watchedProjectsCount;
      indicators.push({
        code: 'SAVED_PROPERTY',
        label: 'Saved property',
        detail: `${totalShortlisted} home${totalShortlisted > 1 ? 's' : ''} saved or watched`,
        tone: 'amber',
      });
    }

    if (params.watchedLocationsCount > 0) {
      indicators.push({
        code: 'WATCHED_LOCATION',
        label: 'Watched micro-market',
        detail: `Monitoring ${params.watchedLocationsCount} Kolkata locality${params.watchedLocationsCount > 1 ? 'ies' : ''}`,
        tone: 'slate',
      });
    }

    if (params.comparisonCount > 0) {
      indicators.push({
        code: 'PROPERTY_COMPARISON',
        label: 'Compared properties',
        detail: `Used side-by-side comparison ${params.comparisonCount} time${params.comparisonCount > 1 ? 's' : ''}`,
        tone: 'slate',
      });
    }

    if (params.enquiryCount === 0 && params.startedUnsubmitEnquiryCount > 0) {
      indicators.push({
        code: 'ENQUIRY_STARTED_UNSUBMITTED',
        label: 'Opened enquiry form (unsubmitted)',
        detail: `Opened enquiry dialog ${params.startedUnsubmitEnquiryCount} time${params.startedUnsubmitEnquiryCount > 1 ? 's' : ''} without submitting`,
        tone: 'amber',
      });
    }

    if (params.sessionCount > 1) {
      indicators.push({
        code: 'RETURNING_VISITOR',
        label: 'Returning visitor',
        detail: `${params.sessionCount} browsing sessions recorded`,
        tone: 'slate',
      });
    }

    if (params.hasOtpPhone) {
      indicators.push({
        code: 'OTP_VERIFIED_MOBILE',
        label: 'OTP-verified mobile',
        detail: 'Authenticated via first-party mobile OTP',
        tone: 'emerald',
      });
    }

    return indicators;
  }

  /**
   * Computes the Admin Visitor & Customer 360 Overview Dashboard
   */
  async getOverview(staff?: { canViewPii?: boolean }): Promise<VisitorIntelligenceOverviewDto> {
    const canViewPii = staff?.canViewPii ?? true;
    const repoStats = await visitorIntelligenceRepository.getOverviewStats();
    const { total: totalCustomers } = await customerRepository.list({ limit: 1 });
    const allEnquiries = await enquiryRepository.list({ limit: 1000 });
    let allVisits: any[] = [];
    try {
      allVisits = await siteVisitRepository.list({ limit: 1000 });
    } catch (err: any) {
      if (isMissingSiteVisitsRelationError(err)) {
        allVisits = [];
      } else {
        throw err;
      }
    }

    const customersWithEnquiries = new Set<string>();
    const visitorsWithEnquiries = new Set<string>();
    for (const enq of allEnquiries.items) {
      const cid = enq.customerId || enq.metadata?.customerId;
      if (cid) customersWithEnquiries.add(cid);
      if (enq.visitorId) visitorsWithEnquiries.add(enq.visitorId);
    }

    const customersWithSiteVisits = new Set<string>();
    for (const v of allVisits) {
      if (v.customerId) customersWithSiteVisits.add(v.customerId);
    }

    // Batch-resolve labels for top viewed projects, listings, and locations
    const overviewLabelCache = new Map<
      string,
      Promise<{ title: string; slug: string | null; locationName?: string }>
    >();
    await this.preloadEntityLabelCache(overviewLabelCache, [
      ...repoStats.topProjectsRaw.map((item) => ({
        entityType: 'PROJECT',
        entityId: item.entityId,
        fallbackSlug: item.entitySlug,
      })),
      ...repoStats.topListingsRaw.map((item) => ({
        entityType: item.entityType,
        entityId: item.entityId,
        fallbackSlug: item.entitySlug,
      })),
      ...repoStats.topLocationsRaw.map((item) => ({
        entityType: 'LOCATION',
        entityId: item.entityId,
        fallbackSlug: item.entitySlug,
      })),
    ]);
    const getOverviewLabel = (
      type: string,
      id: string,
      fallbackSlug?: string | null
    ) => {
      const key = `${type}:${id}:${fallbackSlug || ''}`;
      if (!overviewLabelCache.has(key)) {
        overviewLabelCache.set(key, this.resolveEntityLabel(type, id, fallbackSlug));
      }
      return overviewLabelCache.get(key)!;
    };

    const topViewedProjects = await Promise.all(
      repoStats.topProjectsRaw.map(async (item) => {
        const resolved = await getOverviewLabel('PROJECT', item.entityId, item.entitySlug);
        return {
          entityId: item.entityId,
          title: resolved.title,
          slug: resolved.slug,
          views: item.views,
          uniqueVisitors: item.uniqueVisitors,
        };
      })
    );

    const topViewedListings = await Promise.all(
      repoStats.topListingsRaw.map(async (item) => {
        const resolved = await getOverviewLabel(item.entityType, item.entityId, item.entitySlug);
        return {
          entityId: item.entityId,
          entityType: item.entityType,
          title: resolved.title,
          slug: resolved.slug,
          views: item.views,
          uniqueVisitors: item.uniqueVisitors,
        };
      })
    );

    const topLocations = await Promise.all(
      repoStats.topLocationsRaw.map(async (item) => {
        const resolved = await getOverviewLabel('LOCATION', item.entityId, item.entitySlug);
        return {
          locationId: item.entityId,
          name: resolved.title,
          slug: resolved.slug,
          views: item.views,
          uniqueVisitors: item.uniqueVisitors,
        };
      })
    );

    const totalVisitors = Math.max(repoStats.totalVisitors, 1);
    const enquiriesVisitorsCount = Math.max(
      visitorsWithEnquiries.size,
      customersWithEnquiries.size,
      allEnquiries.total > 0 ? Math.min(allEnquiries.total, repoStats.totalVisitors) : 0
    );
    const siteVisitCount = Math.max(
      customersWithSiteVisits.size,
      allVisits.length > 0 ? Math.min(allVisits.length, repoStats.totalVisitors) : 0
    );

    const funnel = [
      {
        stage: 'VISITORS',
        label: '1. Total Visitors',
        count: repoStats.totalVisitors,
        conversionRateFromPrevious: 100,
        conversionRateFromTop: 100,
      },
      {
        stage: 'PROPERTY_VIEWS',
        label: '2. Viewed Properties',
        count: repoStats.visitorsWithPropertyViews,
        conversionRateFromPrevious: Math.round((repoStats.visitorsWithPropertyViews / totalVisitors) * 100),
        conversionRateFromTop: Math.round((repoStats.visitorsWithPropertyViews / totalVisitors) * 100),
      },
      {
        stage: 'SEARCH_FILTER',
        label: '3. Searched / Filtered',
        count: repoStats.visitorsWithSearchFilter,
        conversionRateFromPrevious:
          repoStats.visitorsWithPropertyViews > 0
            ? Math.round((repoStats.visitorsWithSearchFilter / repoStats.visitorsWithPropertyViews) * 100)
            : 0,
        conversionRateFromTop: Math.round((repoStats.visitorsWithSearchFilter / totalVisitors) * 100),
      },
      {
        stage: 'SHORTLISTED',
        label: '4. Saved / Watched / Compared',
        count: repoStats.visitorsWithShortlist,
        conversionRateFromPrevious:
          repoStats.visitorsWithSearchFilter > 0
            ? Math.round((repoStats.visitorsWithShortlist / repoStats.visitorsWithSearchFilter) * 100)
            : 0,
        conversionRateFromTop: Math.round((repoStats.visitorsWithShortlist / totalVisitors) * 100),
      },
      {
        stage: 'OTP_VERIFIED',
        label: '5. OTP-Authenticated Customers',
        count: Math.max(repoStats.authenticatedVisitors, totalCustomers),
        conversionRateFromPrevious:
          repoStats.visitorsWithShortlist > 0
            ? Math.min(
                100,
                Math.round(
                  (Math.max(repoStats.authenticatedVisitors, totalCustomers) /
                    repoStats.visitorsWithShortlist) *
                    100
                )
              )
            : 0,
        conversionRateFromTop: Math.min(
          100,
          Math.round((Math.max(repoStats.authenticatedVisitors, totalCustomers) / totalVisitors) * 100)
        ),
      },
      {
        stage: 'ENQUIRIES',
        label: '6. Submitted Enquiries',
        count: allEnquiries.total,
        conversionRateFromPrevious:
          Math.max(repoStats.authenticatedVisitors, totalCustomers) > 0
            ? Math.min(
                100,
                Math.round(
                  (enquiriesVisitorsCount /
                    Math.max(repoStats.authenticatedVisitors, totalCustomers)) *
                    100
                )
              )
            : 0,
        conversionRateFromTop: Math.min(100, Math.round((enquiriesVisitorsCount / totalVisitors) * 100)),
      },
      {
        stage: 'SITE_VISITS',
        label: '7. Site Visits Requested',
        count: allVisits.length,
        conversionRateFromPrevious:
          allEnquiries.total > 0 ? Math.min(100, Math.round((allVisits.length / allEnquiries.total) * 100)) : 0,
        conversionRateFromTop: Math.min(100, Math.round((siteVisitCount / totalVisitors) * 100)),
      },
    ];

    const topSearchFilters = repoStats.topSearchFilters.map((f) => ({
      label: canViewPii ? f.label : redactSensitiveStringValue(f.label),
      count: f.count,
    }));

    return {
      kpis: {
        totalVisitors: repoStats.totalVisitors,
        anonymousVisitors: repoStats.anonymousVisitors,
        authenticatedVisitors: repoStats.authenticatedVisitors,
        returningVisitors: repoStats.returningVisitors,
        totalCustomers,
        totalSessions: repoStats.totalSessions,
        totalPropertyViews: repoStats.totalPropertyViews,
        totalSearches: repoStats.totalSearches,
        totalShortlists: repoStats.totalShortlists,
        totalComparisons: repoStats.totalComparisons,
        customersWithEnquiries: customersWithEnquiries.size,
        customersWithSiteVisits: customersWithSiteVisits.size,
      },
      funnel,
      topViewedProjects,
      topViewedListings,
      topLocations,
      topSearchFilters,
      trafficSources: repoStats.trafficSources,
      deviceBreakdown: repoStats.deviceBreakdown,
    };
  }

  /**
   * Lists OTP-authenticated customers with batched 360 signals and strict role-aware PII masking.
   * Uses a bounded SQL-first CTE query + page-only hydration in PostgreSQL, preserving exact
   * parity with the in-memory chunked path for non-DB test suites.
   */
  async listCustomers(
    filter: CustomerDirectoryFilterDto,
    staff: StaffViewerContext
  ): Promise<{ items: CustomerDirectoryItemDto[]; total: number }> {
    const db = await getDbReady();
    if (db) {
      return this.listCustomersPostgres(db, filter, staff);
    }
    return this.listCustomersInMemory(filter, staff);
  }

  private async listCustomersPostgres(
    db: NonNullable<Awaited<ReturnType<typeof getDbReady>>>,
    filter: CustomerDirectoryFilterDto,
    staff: StaffViewerContext
  ): Promise<{ items: CustomerDirectoryItemDto[]; total: number }> {
    const limit = Math.min(Math.max(1, Number(filter.limit || 50)), 250);
    const offset = Math.max(0, Number(filter.offset || 0));

    const escapeLike = (raw: string) => raw.replace(/[\\%_]/g, '\\$&');
    const extractRows = (res: any): any[] => (Array.isArray(res) ? res : res?.rows || []);

    const customerPredicates = [sql`1 = 1`];
    if (filter.status && filter.status !== 'ALL') {
      customerPredicates.push(sql`c.status::text = ${filter.status}`);
    }
    if (filter.search && filter.search.trim()) {
      const searchPattern = `%${escapeLike(filter.search.trim().toLowerCase())}%`;
      if (!staff.canViewPii) {
        customerPredicates.push(sql`LOWER(c.id) LIKE ${searchPattern} ESCAPE '\\'`);
      } else {
        customerPredicates.push(
          sql`(LOWER(COALESCE(c.name, '')) LIKE ${searchPattern} ESCAPE '\\' OR LOWER(COALESCE(c.email, '')) LIKE ${searchPattern} ESCAPE '\\' OR LOWER(COALESCE(c.phone, '')) LIKE ${searchPattern} ESCAPE '\\' OR LOWER(c.id) LIKE ${searchPattern} ESCAPE '\\')`
        );
      }
    }
    const customerWhereSql = sql.join(customerPredicates, sql` AND `);

    const postPredicates = [sql`1 = 1`];
    if (filter.hasEnquiry === true) {
      postPredicates.push(sql`cm.enquiry_count > 0`);
    } else if (filter.hasEnquiry === false) {
      postPredicates.push(sql`cm.enquiry_count = 0`);
    }
    if (filter.hasSiteVisit === true) {
      postPredicates.push(sql`cm.site_visit_count > 0`);
    } else if (filter.hasSiteVisit === false) {
      postPredicates.push(sql`cm.site_visit_count = 0`);
    }
    if (filter.hasSavedItems === true) {
      postPredicates.push(sql`(cm.saved_count > 0 OR cm.active_pw_count > 0)`);
    }
    if (filter.preferredLocation && filter.preferredLocation.trim()) {
      const locPattern = `%${escapeLike(filter.preferredLocation.trim().toLowerCase())}%`;
      postPredicates.push(sql`(
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(cp.preferred_locations) = 'array' THEN cp.preferred_locations ELSE '[]'::jsonb END
          ) AS loc_el(val)
          WHERE LOWER(loc_el.val) LIKE ${locPattern} ESCAPE '\\'
        )
        OR EXISTS (
          SELECT 1
          FROM location_watchlists lw
          INNER JOIN locations l ON l.id = lw.location_id
          WHERE lw.customer_id = cm.id
            AND lw.enabled = true
            AND LOWER(l.name) LIKE ${locPattern} ESCAPE '\\'
        )
        OR EXISTS (
          SELECT 1
          FROM verified_enquiries ve
          WHERE ve.resolved_customer_id = cm.id
            AND ve.location_name IS NOT NULL
            AND LOWER(ve.location_name) LIKE ${locPattern} ESCAPE '\\'
        )
      )`);
    }
    if (filter.preferredBhk && filter.preferredBhk.trim()) {
      const bhkPattern = `%${escapeLike(filter.preferredBhk.trim().toLowerCase())}%`;
      postPredicates.push(sql`(
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(cp.preferred_bhk) = 'array' THEN cp.preferred_bhk ELSE '[]'::jsonb END
          ) AS bhk_el(elem)
          WHERE LOWER(
            CASE WHEN jsonb_typeof(bhk_el.elem) = 'number'
              THEN (bhk_el.elem #>> '{}') || ' BHK'
              ELSE (bhk_el.elem #>> '{}')
            END
          ) LIKE ${bhkPattern} ESCAPE '\\'
        )
        OR EXISTS (
          SELECT 1
          FROM verified_enquiries ve
          WHERE ve.resolved_customer_id = cm.id
            AND (
              (ve.configuration IS NOT NULL AND LOWER(ve.configuration) LIKE ${bhkPattern} ESCAPE '\\')
              OR (
                ve.metadata IS NOT NULL
                AND position('"preferredBhk"' in ve.metadata) > 0
                AND LOWER(COALESCE(substring(ve.metadata from '"preferredBhk"\\s*:\\s*"?([^",}]+)"?'), '')) LIKE ${bhkPattern} ESCAPE '\\'
              )
            )
        )
      )`);
    }
    if (filter.activeWithinDays && filter.activeWithinDays > 0) {
      const cutoffIso = new Date(Date.now() - filter.activeWithinDays * 24 * 60 * 60 * 1000).toISOString();
      postPredicates.push(sql`cm.last_active_at >= ${cutoffIso}::timestamp`);
    }
    const postWhereSql = sql.join(postPredicates, sql` AND `);

    const sortBy = filter.sortBy || 'lastActiveAt';
    const isAsc = filter.sortOrder === 'asc';
    const orderBySql = (() => {
      switch (sortBy) {
        case 'createdAt':
          return isAsc ? sql`cm.created_at ASC, cm.id ASC` : sql`cm.created_at DESC, cm.id DESC`;
        case 'enquiryCount':
          return isAsc
            ? sql`cm.enquiry_count ASC, cm.id ASC`
            : sql`cm.enquiry_count DESC, cm.id DESC`;
        case 'propertyViewCount':
          return isAsc
            ? sql`cm.property_view_count ASC, cm.id ASC`
            : sql`cm.property_view_count DESC, cm.id DESC`;
        case 'lastActiveAt':
        default:
          return isAsc
            ? sql`cm.last_active_at ASC, cm.id ASC`
            : sql`cm.last_active_at DESC, cm.id DESC`;
      }
    })();

    const buildCteBase = (withSiteVisits: boolean) => sql`
      WITH target_customers AS (
        SELECT c.id, c.name, c.email, c.phone, c.status::text AS status, c.created_at, c.updated_at
        FROM customers c
        WHERE ${customerWhereSql}
      ),
      cust_visitors AS (
        SELECT v.id AS visitor_id, v.customer_id, v.linked_at, v.last_seen_at
        FROM visitors v
        INNER JOIN target_customers tc ON tc.id = v.customer_id
      ),
      direct_enquiries AS (
        SELECT
          e.id,
          COALESCE(e.customer_id, tc.id) AS resolved_customer_id,
          e.location_name,
          e.configuration,
          e.metadata,
          e.created_at
        FROM enquiries e
        INNER JOIN target_customers tc
          ON e.customer_id = tc.id
          OR (
            e.customer_id IS NULL
            AND e.metadata IS NOT NULL
            AND position(('"customerId":"' || tc.id || '"') in replace(e.metadata, ': ', ':')) > 0
          )
      ),
      anon_lineage_enquiries AS (
        SELECT
          e.id,
          cv.customer_id AS resolved_customer_id,
          e.location_name,
          e.configuration,
          e.metadata,
          e.created_at
        FROM enquiries e
        INNER JOIN cust_visitors cv ON cv.visitor_id = e.visitor_id
        INNER JOIN target_customers tc ON tc.id = cv.customer_id
        WHERE e.customer_id IS NULL
          AND (e.metadata IS NULL OR position('"customerId"' in e.metadata) = 0)
          AND (cv.linked_at IS NULL OR e.created_at <= cv.linked_at + interval '5 seconds')
          AND (
            tc.phone IS NULL
            OR e.buyer_phone IS NULL
            OR right(regexp_replace(e.buyer_phone, '\\D', '', 'g'), 10) = right(regexp_replace(tc.phone, '\\D', '', 'g'), 10)
          )
      ),
      verified_enquiries AS (
        SELECT id, resolved_customer_id, location_name, configuration, metadata, created_at FROM direct_enquiries
        UNION
        SELECT id, resolved_customer_id, location_name, configuration, metadata, created_at FROM anon_lineage_enquiries
      ),
      visitor_agg AS (
        SELECT customer_id, MAX(last_seen_at) AS max_last_seen_at
        FROM cust_visitors
        GROUP BY customer_id
      ),
      event_agg AS (
        SELECT
          ve.customer_id,
          COUNT(*) FILTER (WHERE ve.event_type IN ('PROJECT_VIEW', 'RESALE_LISTING_VIEW', 'RENTAL_LISTING_VIEW'))::int AS event_view_count,
          MAX(ve.occurred_at) AS max_occurred_at
        FROM visitor_events ve
        INNER JOIN target_customers tc ON tc.id = ve.customer_id
        GROUP BY ve.customer_id
      ),
      recent_agg AS (
        SELECT rv.customer_id, COALESCE(SUM(rv.view_count), 0)::int AS recent_views_sum
        FROM recently_viewed rv
        INNER JOIN target_customers tc ON tc.id = rv.customer_id
        GROUP BY rv.customer_id
      ),
      saved_agg AS (
        SELECT si.customer_id, COUNT(*)::int AS saved_count
        FROM saved_items si
        INNER JOIN target_customers tc ON tc.id = si.customer_id
        GROUP BY si.customer_id
      ),
      pw_agg AS (
        SELECT pw.customer_id, COUNT(*) FILTER (WHERE pw.enabled = true)::int AS active_pw_count
        FROM project_watchlists pw
        INNER JOIN target_customers tc ON tc.id = pw.customer_id
        GROUP BY pw.customer_id
      ),
      enq_agg AS (
        SELECT resolved_customer_id AS customer_id, COUNT(*)::int AS enquiry_count, MAX(created_at) AS max_created_at
        FROM verified_enquiries
        GROUP BY resolved_customer_id
      ),
      sv_agg AS (
        ${
          withSiteVisits
            ? sql`SELECT resolved_customer_id AS customer_id, COUNT(DISTINCT sv_id)::int AS site_visit_count
                  FROM (
                    SELECT sv.id AS sv_id, sv.customer_id AS resolved_customer_id
                    FROM site_visits sv
                    INNER JOIN target_customers tc ON tc.id = sv.customer_id
                    UNION
                    SELECT sv.id AS sv_id, ve.resolved_customer_id
                    FROM site_visits sv
                    INNER JOIN verified_enquiries ve ON ve.id = sv.enquiry_id
                  ) sv_union
                  GROUP BY resolved_customer_id`
            : sql`SELECT NULL::text AS customer_id, 0::int AS site_visit_count WHERE false`
        }
      ),
      customer_metrics AS (
        SELECT
          tc.id,
          tc.name,
          tc.email,
          tc.phone,
          tc.status,
          tc.created_at,
          tc.updated_at,
          GREATEST(
            tc.updated_at,
            COALESCE(va.max_last_seen_at, tc.updated_at),
            COALESCE(eva.max_occurred_at, tc.updated_at),
            COALESCE(ea.max_created_at, tc.updated_at)
          ) AS last_active_at,
          COALESCE(ea.enquiry_count, 0)::int AS enquiry_count,
          COALESCE(sva.site_visit_count, 0)::int AS site_visit_count,
          GREATEST(COALESCE(eva.event_view_count, 0), COALESCE(ra.recent_views_sum, 0))::int AS property_view_count,
          COALESCE(sa.saved_count, 0)::int AS saved_count,
          COALESCE(pwa.active_pw_count, 0)::int AS active_pw_count
        FROM target_customers tc
        LEFT JOIN visitor_agg va ON va.customer_id = tc.id
        LEFT JOIN event_agg eva ON eva.customer_id = tc.id
        LEFT JOIN recent_agg ra ON ra.customer_id = tc.id
        LEFT JOIN saved_agg sa ON sa.customer_id = tc.id
        LEFT JOIN pw_agg pwa ON pwa.customer_id = tc.id
        LEFT JOIN enq_agg ea ON ea.customer_id = tc.id
        LEFT JOIN sv_agg sva ON sva.customer_id = tc.id
      )
    `;

    const runPageQuery = async (withSiteVisits: boolean) => {
      const cte = buildCteBase(withSiteVisits);
      const pageRes = await db.execute(sql`
        ${cte}
        SELECT
          cm.id,
          cm.name,
          cm.email,
          cm.phone,
          cm.status,
          cm.created_at,
          cm.updated_at,
          COUNT(*) OVER()::int AS total_count
        FROM customer_metrics cm
        LEFT JOIN customer_preferences cp ON cp.customer_id = cm.id
        WHERE ${postWhereSql}
        ORDER BY ${orderBySql}
        LIMIT ${limit} OFFSET ${offset}
      `);
      const rows = extractRows(pageRes);
      let totalCount = rows.length > 0 ? Number(rows[0].total_count || 0) : 0;
      if (rows.length === 0 && offset > 0) {
        const countRes = await db.execute(sql`
          ${cte}
          SELECT COUNT(*)::int AS total_count
          FROM customer_metrics cm
          LEFT JOIN customer_preferences cp ON cp.customer_id = cm.id
          WHERE ${postWhereSql}
        `);
        totalCount = Number(extractRows(countRes)[0]?.total_count || 0);
      }
      return { rows, totalCount };
    };

    let pageRows: any[] = [];
    let total = 0;
    try {
      const res = await runPageQuery(true);
      pageRows = res.rows;
      total = res.totalCount;
    } catch (err: any) {
      if (isMissingSiteVisitsRelationError(err)) {
        const res = await runPageQuery(false);
        pageRows = res.rows;
        total = res.totalCount;
      } else {
        throw err;
      }
    }

    if (pageRows.length === 0) {
      return { items: [], total };
    }

    const pageCustomers = pageRows.map((row) => ({
      id: String(row.id),
      name: String(row.name || 'Customer'),
      email: row.email ?? null,
      phone: row.phone ?? null,
      accountType: null,
      passwordHash: null,
      avatarUrl: null,
      status: (row.status || 'ACTIVE') as 'ACTIVE' | 'DISABLED' | 'DELETED',
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
      lastLoginAt: null,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    }));

    const labelCache = new Map<
      string,
      Promise<{ title: string; slug: string | null; locationName?: string }>
    >();
    const hydrated = await this.hydrateCustomerDirectoryChunk(pageCustomers, staff, labelCache);

    // Preserve exact SQL ordering & pagination slice
    const byId = new Map(hydrated.map((item) => [item.id, item]));
    const orderedItems = pageCustomers
      .map((c) => byId.get(c.id))
      .filter((item): item is CustomerDirectoryItemDto => Boolean(item));

    return { items: orderedItems, total };
  }

  private async listCustomersInMemory(
    filter: CustomerDirectoryFilterDto,
    staff: StaffViewerContext
  ): Promise<{ items: CustomerDirectoryItemDto[]; total: number }> {
    const CHUNK_SIZE = 200;
    const rawCustomers: Awaited<ReturnType<typeof customerRepository.list>>['items'] = [];

    // Page through all matching customers in bounded chunks (eliminates hard 250-customer cap)
    let pageOffset = 0;
    let totalInStore = Infinity;
    while (pageOffset < totalInStore) {
      const page = await customerRepository.list({
        search: filter.search,
        allowPiiSearch: Boolean(staff.canViewPii),
        status: filter.status as any,
        limit: CHUNK_SIZE,
        offset: pageOffset,
      });
      totalInStore = page.total;
      if (page.items.length === 0) break;
      rawCustomers.push(...page.items);
      pageOffset += page.items.length;
    }

    if (rawCustomers.length === 0) {
      return { items: [], total: 0 };
    }

    // Cache entity label resolutions across the full batch to avoid N+1 entity lookups
    const labelCache = new Map<
      string,
      Promise<{ title: string; slug: string | null; locationName?: string }>
    >();
    const directoryItems: CustomerDirectoryItemDto[] = [];

    // Process customers in constant-query batches (O(1) batched queries per 200-customer chunk;
    // zero per-customer N+1 queries and zero 500/1,000-row enquiry or site-visit truncation)
    for (let start = 0; start < rawCustomers.length; start += CHUNK_SIZE) {
      const chunk = rawCustomers.slice(start, start + CHUNK_SIZE);
      const chunkItems = await this.hydrateCustomerDirectoryChunk(
        chunk,
        staff,
        labelCache,
        filter
      );
      directoryItems.push(...chunkItems);
    }

    const sortBy = filter.sortBy || 'lastActiveAt';
    const sortOrder = filter.sortOrder || 'desc';
    const dir = sortOrder === 'asc' ? 1 : -1;

    directoryItems.sort((a, b) => {
      if (sortBy === 'createdAt') {
        return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
      }
      if (sortBy === 'enquiryCount') {
        return (a.enquiryCount - b.enquiryCount) * dir;
      }
      if (sortBy === 'propertyViewCount') {
        return (a.propertyViewCount - b.propertyViewCount) * dir;
      }
      return (new Date(a.lastActiveAt).getTime() - new Date(b.lastActiveAt).getTime()) * dir;
    });

    const total = directoryItems.length;
    const offset = filter.offset || 0;
    const limit = filter.limit || 50;

    return {
      items: directoryItems.slice(offset, offset + limit),
      total,
    };
  }

  private async hydrateCustomerDirectoryChunk(
    chunk: Awaited<ReturnType<typeof customerRepository.list>>['items'],
    staff: StaffViewerContext,
    labelCache: Map<string, Promise<{ title: string; slug: string | null; locationName?: string }>>,
    filter?: CustomerDirectoryFilterDto
  ): Promise<CustomerDirectoryItemDto[]> {
    const chunkIds = chunk.map((c) => c.id);
    if (chunkIds.length === 0) return [];

    const getCachedLabel = (type: string | null | undefined, id: string | null | undefined) => {
      const key = `${type || ''}:${id || ''}`;
      if (!labelCache.has(key)) {
        labelCache.set(key, this.resolveEntityLabel(type, id));
      }
      return labelCache.get(key)!;
    };

    const [
      batchedIntel,
      prefsRows,
      savedRows,
      projectWatchRows,
      locationWatchRows,
      recentViewRows,
      interestsByCust,
    ] = await Promise.all([
      visitorIntelligenceRepository.getBatchedCustomerIntelligence(chunkIds),
      customerPreferenceRepository.findByCustomerIds(chunkIds),
      savedItemRepository.listByCustomerIds(chunkIds),
      projectWatchRepository.listByCustomerIds(chunkIds),
      locationWatchRepository.listByCustomerIds(chunkIds),
      recentlyViewedRepository.listByCustomerIds(chunkIds),
      customerInterestRepository.listActiveSummaryByCustomerIds(chunkIds).catch(() => new Map()),
    ]);

    const allChunkVisitorIds: string[] = [];
    for (const cid of chunkIds) {
      const linked = batchedIntel.visitorsByCustomer.get(cid);
      if (linked) {
        for (const v of linked) {
          allChunkVisitorIds.push(v.id);
        }
      }
    }

    const chunkEnquiries = await enquiryRepository.listForCustomers({
      customerIds: chunkIds,
      visitorIds: allChunkVisitorIds,
    });

    // Index batched rows by customerId in O(N)
    const prefsByCust = new Map(prefsRows.map((p) => [p.customerId, p]));
    const savedByCust = new Map<string, typeof savedRows>();
    for (const s of savedRows) {
      const arr = savedByCust.get(s.customerId) || [];
      arr.push(s);
      savedByCust.set(s.customerId, arr);
    }
    const projWatchByCust = new Map<string, typeof projectWatchRows>();
    for (const pw of projectWatchRows) {
      const arr = projWatchByCust.get(pw.customerId) || [];
      arr.push(pw);
      projWatchByCust.set(pw.customerId, arr);
    }
    const locWatchByCust = new Map<string, typeof locationWatchRows>();
    for (const lw of locationWatchRows) {
      const arr = locWatchByCust.get(lw.customerId) || [];
      arr.push(lw);
      locWatchByCust.set(lw.customerId, arr);
    }
    const recentByCust = new Map<string, typeof recentViewRows>();
    for (const rv of recentViewRows) {
      const arr = recentByCust.get(rv.customerId) || [];
      if (arr.length < 30) {
        arr.push(rv);
        recentByCust.set(rv.customerId, arr);
      }
    }

    // Batch-preload ALL watched locations and repeated-view resource labels BEFORE customer loop
    const labelRefsToPreload: Array<{ entityType: string; entityId: string }> = [];
    for (const lw of locationWatchRows) {
      if (lw.enabled && lw.locationId) {
        labelRefsToPreload.push({ entityType: 'LOCATION', entityId: lw.locationId });
      }
    }
    for (const rv of recentViewRows) {
      if (rv.viewCount >= 2 && rv.resourceId) {
        labelRefsToPreload.push({ entityType: rv.resourceType, entityId: rv.resourceId });
      }
    }
    await this.preloadEntityLabelCache(labelCache, labelRefsToPreload);

    // Index enquiries by direct customerId and anonymous visitorId for O(1) per-customer assembly
    const enquiriesByDirectCust = new Map<string, EnquiryEntity[]>();
    const enquiriesByAnonVisitor = new Map<string, EnquiryEntity[]>();
    for (const e of chunkEnquiries) {
      const directCid = e.customerId || e.metadata?.customerId || null;
      if (directCid) {
        const arr = enquiriesByDirectCust.get(directCid) || [];
        arr.push(e);
        enquiriesByDirectCust.set(directCid, arr);
      } else if (e.visitorId) {
        const arr = enquiriesByAnonVisitor.get(e.visitorId) || [];
        arr.push(e);
        enquiriesByAnonVisitor.set(e.visitorId, arr);
      }
    }

    // Resolve verified enquiries for every customer in the chunk first so we can fetch
    // ALL matching site visits in ONE batched SQL query
    const verifiedEnquiriesByCust = new Map<string, EnquiryEntity[]>();
    const allChunkVerifiedEnquiryIds: string[] = [];

    for (const cust of chunk) {
      const linkedVisitors = batchedIntel.visitorsByCustomer.get(cust.id) || [];
      const custPhone10 = normalizePhone10(cust.phone);
      const seenEnqIds = new Set<string>();
      const verified: EnquiryEntity[] = [];

      for (const e of enquiriesByDirectCust.get(cust.id) || []) {
        if (!seenEnqIds.has(e.id)) {
          seenEnqIds.add(e.id);
          verified.push(e);
          allChunkVerifiedEnquiryIds.push(e.id);
        }
      }
      for (const lv of linkedVisitors) {
        for (const e of enquiriesByAnonVisitor.get(lv.id) || []) {
          if (seenEnqIds.has(e.id)) continue;
          const withinPreAuthWindow =
            !lv.linkedAt || e.createdAt.getTime() <= lv.linkedAt.getTime() + 5000;
          const phoneConsistent =
            !custPhone10 || !e.buyerPhone || normalizePhone10(e.buyerPhone) === custPhone10;
          if (withinPreAuthWindow && phoneConsistent) {
            seenEnqIds.add(e.id);
            verified.push(e);
            allChunkVerifiedEnquiryIds.push(e.id);
          }
        }
      }

      verifiedEnquiriesByCust.set(cust.id, verified);
    }

    const chunkVisits = await siteVisitRepository
      .listForCustomersOrEnquiries({
        customerIds: chunkIds,
        enquiryIds: allChunkVerifiedEnquiryIds,
      })
      .catch((err: any) => {
        if (isMissingSiteVisitsRelationError(err)) return [];
        throw err;
      });

    const visitsByCust = new Map<string, typeof chunkVisits>();
    const visitsByEnquiry = new Map<string, typeof chunkVisits>();
    for (const v of chunkVisits) {
      if (v.customerId) {
        const arr = visitsByCust.get(v.customerId) || [];
        arr.push(v);
        visitsByCust.set(v.customerId, arr);
      }
      if (v.enquiryId) {
        const arr = visitsByEnquiry.get(v.enquiryId) || [];
        arr.push(v);
        visitsByEnquiry.set(v.enquiryId, arr);
      }
    }

    const directoryItems: CustomerDirectoryItemDto[] = [];

    for (const cust of chunk) {
      const prefs = prefsByCust.get(cust.id) || null;
      const savedItems = savedByCust.get(cust.id) || [];
      const projectWatches = projWatchByCust.get(cust.id) || [];
      const locationWatches = locWatchByCust.get(cust.id) || [];
      const recentlyViewed = recentByCust.get(cust.id) || [];
      const linkedVisitors = batchedIntel.visitorsByCustomer.get(cust.id) || [];
      const custEvents = batchedIntel.eventsByCustomer.get(cust.id) || [];
      const verifiedEnquiries = verifiedEnquiriesByCust.get(cust.id) || [];

      const seenVisitIds = new Set<string>();
      const custVisits: typeof chunkVisits = [];
      for (const v of visitsByCust.get(cust.id) || []) {
        if (!seenVisitIds.has(v.id)) {
          seenVisitIds.add(v.id);
          custVisits.push(v);
        }
      }
      for (const e of verifiedEnquiries) {
        for (const v of visitsByEnquiry.get(e.id) || []) {
          if (!seenVisitIds.has(v.id)) {
            seenVisitIds.add(v.id);
            custVisits.push(v);
          }
        }
      }

      const activeProjectWatches = projectWatches.filter((w: any) => w.enabled);
      const activeLocationWatches = locationWatches.filter((w: any) => w.enabled);

      const sessionCount = linkedVisitors.reduce((sum, v) => sum + (v.sessionCount || 1), 0);
      const propertyViewEvents = custEvents.filter((e) =>
        ['PROJECT_VIEW', 'RESALE_LISTING_VIEW', 'RENTAL_LISTING_VIEW'].includes(e.eventType)
      );
      const recentViewsSum = recentlyViewed.reduce((sum: number, r: any) => sum + (r.viewCount || 1), 0);
      const propertyViewCount = Math.max(propertyViewEvents.length, recentViewsSum);

      const comparisonCount = custEvents.filter((e) =>
        ['COMPARE_ADDED', 'COMPARE_VIEWED'].includes(e.eventType)
      ).length;
      const startedUnsubmitEnquiryCount = custEvents.filter(
        (e) => e.eventType === 'ENQUIRY_MODAL_OPENED'
      ).length;

      const repeatedViews: Array<{ title: string; count: number }> = [];
      for (const rv of recentlyViewed) {
        if (rv.viewCount >= 2) {
          const resolved = await getCachedLabel(rv.resourceType, rv.resourceId);
          repeatedViews.push({ title: resolved.title, count: rv.viewCount });
        }
      }

      const preferredLocationsSet = new Set<string>(prefs?.preferredLocations || []);
      for (const lw of activeLocationWatches) {
        const resolved = await getCachedLabel('LOCATION', lw.locationId);
        if (resolved.title && resolved.title !== lw.locationId) {
          preferredLocationsSet.add(resolved.title);
        }
      }
      for (const enq of verifiedEnquiries) {
        if (enq.locationName) preferredLocationsSet.add(enq.locationName);
      }

      const preferredBhkSet = new Set<string>(
        (prefs?.preferredBhk || []).map((b: any) =>
          typeof b === 'number' ? `${b} BHK` : String(b)
        )
      );
      for (const enq of verifiedEnquiries) {
        if (enq.configuration) preferredBhkSet.add(enq.configuration);
        if (enq.metadata?.preferredBhk) preferredBhkSet.add(String(enq.metadata.preferredBhk));
      }

      let lastActiveMs = cust.updatedAt.getTime();
      for (const v of linkedVisitors) {
        if (v.lastSeenAt.getTime() > lastActiveMs) lastActiveMs = v.lastSeenAt.getTime();
      }
      for (const ev of custEvents) {
        if (ev.occurredAt.getTime() > lastActiveMs) lastActiveMs = ev.occurredAt.getTime();
      }
      for (const enq of verifiedEnquiries) {
        if (enq.createdAt.getTime() > lastActiveMs) lastActiveMs = enq.createdAt.getTime();
      }

      if (filter) {
        if (filter.hasEnquiry === true && verifiedEnquiries.length === 0) continue;
        if (filter.hasEnquiry === false && verifiedEnquiries.length > 0) continue;
        if (filter.hasSiteVisit === true && custVisits.length === 0) continue;
        if (filter.hasSiteVisit === false && custVisits.length > 0) continue;
        if (
          filter.hasSavedItems === true &&
          savedItems.length === 0 &&
          activeProjectWatches.length === 0
        ) {
          continue;
        }
        if (filter.preferredLocation) {
          const locQuery = filter.preferredLocation.toLowerCase();
          const hasLoc = Array.from(preferredLocationsSet).some((l) =>
            l.toLowerCase().includes(locQuery)
          );
          if (!hasLoc) continue;
        }
        if (filter.preferredBhk) {
          const bhkQuery = filter.preferredBhk.toLowerCase();
          const hasBhk = Array.from(preferredBhkSet).some((b) =>
            b.toLowerCase().includes(bhkQuery)
          );
          if (!hasBhk) continue;
        }
        if (filter.activeWithinDays && filter.activeWithinDays > 0) {
          const cutoff = Date.now() - filter.activeWithinDays * 24 * 60 * 60 * 1000;
          if (lastActiveMs < cutoff) continue;
        }
      }

      const evidenceIndicators = this.buildEvidenceIndicators({
        hasOtpPhone: Boolean(cust.phone),
        enquiryCount: verifiedEnquiries.length,
        siteVisitCount: custVisits.length,
        savedCount: savedItems.length,
        watchedLocationsCount: activeLocationWatches.length,
        watchedProjectsCount: activeProjectWatches.length,
        comparisonCount,
        repeatedViews,
        sessionCount,
        startedUnsubmitEnquiryCount,
      });

      const firstVisitor = linkedVisitors[linkedVisitors.length - 1] || linkedVisitors[0];
      const activeInterests = interestsByCust.get(cust.id) || [];
      const topInterestRow = activeInterests[0] || null;

      let primaryNba: CustomerDirectoryItemDto['nextBestAction'] = null;
      const pendingVisit = custVisits.find((v: any) => v.status === 'REQUESTED');
      if (pendingVisit) {
        primaryNba = {
          code: 'CONFIRM_PENDING_SITE_VISIT',
          priority: 'HIGH',
          title: 'Confirm pending site visit',
        };
      } else {
        const openEnq = verifiedEnquiries.find((e) =>
          ['NEW', 'CONTACTED', 'FOLLOW_UP'].includes(String(e.status).toUpperCase())
        );
        if (openEnq) {
          primaryNba = {
            code: 'FOLLOW_UP_OPEN_ENQUIRY',
            priority: openEnq.status === 'NEW' ? 'HIGH' : 'MEDIUM',
            title: `Follow up ${openEnq.projectName || openEnq.listingTitle || 'enquiry'}`,
          };
        } else if (verifiedEnquiries.length === 0 && startedUnsubmitEnquiryCount > 0) {
          primaryNba = {
            code: 'CONVERT_UNSUBMITTED_ENQUIRY',
            priority: 'HIGH',
            title: 'Convert unsubmitted enquiry form',
          };
        } else if (verifiedEnquiries.length === 0 && (repeatedViews.length > 0 || topInterestRow)) {
          primaryNba = {
            code: 'SCHEDULE_VISIT_FOR_HIGH_INTENT_PROPERTY',
            priority: repeatedViews.length > 0 ? 'HIGH' : 'MEDIUM',
            title: `Propose visit: ${topInterestRow?.title || repeatedViews[0]?.title}`,
          };
        } else if (preferredLocationsSet.size > 0) {
          primaryNba = {
            code: 'SHARE_CORRIDOR_INVENTORY_OPTIONS',
            priority: 'LOW',
            title: `Share ${Array.from(preferredLocationsSet)[0]} options`,
          };
        }
      }

      directoryItems.push({
        id: cust.id,
        name: staff.canViewPii ? cust.name : maskCustomerName(cust.name),
        phone: staff.canViewPii ? cust.phone || null : maskPhoneNumber(cust.phone),
        email: (staff.canViewPii ? cust.email : maskEmailAddress(cust.email)) || '•••@•••',
        status: cust.status,
        createdAt: cust.createdAt.toISOString(),
        lastActiveAt: new Date(lastActiveMs).toISOString(),
        linkedVisitorCount: linkedVisitors.length,
        sessionCount,
        propertyViewCount,
        savedCount: savedItems.length,
        watchedProjectsCount: activeProjectWatches.length,
        watchedLocationsCount: activeLocationWatches.length,
        enquiryCount: verifiedEnquiries.length,
        siteVisitCount: custVisits.length,
        preferredMode: prefs?.preferredMode || 'ALL',
        preferredLocations: Array.from(preferredLocationsSet),
        preferredBhk: Array.from(preferredBhkSet),
        budgetMin: prefs?.budgetMin ?? null,
        budgetMax: prefs?.budgetMax ?? null,
        firstTouchSource: firstVisitor?.firstUtmSource || null,
        evidenceIndicators,
        activeInterestsCount: activeInterests.length,
        topInterest: topInterestRow
          ? {
              id: topInterestRow.id,
              title: topInterestRow.title,
              interestType: topInterestRow.interestType,
              status: topInterestRow.status,
              priority: topInterestRow.priority,
            }
          : null,
        nextBestAction: primaryNba,
      });
    }

    return directoryItems;
  }

  /**
   * Maps an EnquiryEntity to CustomerEnquirySummaryDto with role-aware message redaction
   */
  private mapEnquirySummary(
    enq: EnquiryEntity,
    associationType: 'VERIFIED_CUSTOMER_SESSION' | 'VERIFIED_VISITOR_LINEAGE' | 'PHONE_MATCH_CANDIDATE',
    associationReason: string,
    canViewPii = true
  ): CustomerEnquirySummaryDto {
    const referenceNumber =
      enq.metadata?.referenceNumber || `GH-ENQ-${enq.id.slice(-6).toUpperCase()}`;
    return {
      id: enq.id,
      referenceNumber,
      contextType: enq.contextType,
      propertyName: enq.projectName || enq.listingTitle || 'Great Homes Discovery',
      propertySlug: enq.projectSlug || enq.listingSlug || null,
      configuration: enq.configuration || null,
      priceDisplay: enq.priceDisplay || null,
      locationName: enq.locationName || null,
      status: enq.status,
      statusLabel: ENQUIRY_STATUS_LABELS[enq.status] || enq.status,
      priority: enq.priority,
      assignedTo: enq.assignedTo || null,
      assignedToName: enq.assignedToName || null,
      nextFollowUpAt: enq.nextFollowUpAt ? enq.nextFollowUpAt.toISOString() : null,
      requestSiteVisit: enq.requestSiteVisit,
      siteVisitId: enq.siteVisitId || null,
      message: canViewPii
        ? enq.message || null
        : enq.message
        ? '[Redacted — requires PII access]'
        : null,
      createdAt: enq.createdAt.toISOString(),
      associationType,
      associationReason,
    };
  }

  /**
   * Builds the full Customer 360 Profile + Unified Timeline + CRM Context
   */
  async getCustomer360(
    customerId: string,
    staff: StaffViewerContext,
    timelineCategory?: string,
    timelineOptions?: { cursor?: string; limit?: number }
  ): Promise<Customer360ProfileDto | null> {
    const cust = await customerRepository.findById(customerId);
    if (!cust) return null;

    const requestedTimelineLimit = timelineOptions?.limit
      ? Math.min(Math.max(1, Number(timelineOptions.limit)), 250)
      : 250;
    const explicitCursor =
      typeof timelineOptions?.cursor === 'string' && timelineOptions.cursor.trim()
        ? timelineOptions.cursor.trim()
        : undefined;
    const useSeparateTimelineQuery = Boolean(explicitCursor) || requestedTimelineLimit !== 250;

    const [
      prefs,
      savedItems,
      watchedProjects,
      watchedLocations,
      recentlyViewed,
      linkedVisitors,
      signalEventsRaw,
      custSessions,
      pagedTimelineEventsRaw,
      customerInterestsDtos,
    ] = await Promise.all([
      customerService.getPreferences(customerId),
      customerService.listSavedItems(customerId),
      watchlistService.getProjectWatchlist(customerId),
      watchlistService.getLocationWatchlist(customerId),
      customerService.listRecentlyViewed(customerId, 25),
      visitorIntelligenceRepository.listVisitorsByCustomerId(customerId),
      visitorIntelligenceRepository.listEvents({
        customerId,
        limit: useSeparateTimelineQuery ? 250 : 251,
      }),
      visitorIntelligenceRepository.listSessionsByCustomerId(customerId, 50),
      useSeparateTimelineQuery
        ? visitorIntelligenceRepository.listEvents({
            customerId,
            cursor: explicitCursor,
            limit: requestedTimelineLimit + 1,
          })
        : Promise.resolve(null),
      buyingIntentService.listForCustomer(customerId, { status: 'ALL' }).catch(() => []),
    ]);

    const custEvents = useSeparateTimelineQuery
      ? signalEventsRaw
      : signalEventsRaw.slice(0, 250);
    const timelineEventsSource = useSeparateTimelineQuery
      ? pagedTimelineEventsRaw || []
      : signalEventsRaw;
    const timelineHasMore = timelineEventsSource.length > requestedTimelineLimit;
    const timelineEventsPage = timelineEventsSource.slice(0, requestedTimelineLimit);
    const lastTimelineEvent = timelineEventsPage[timelineEventsPage.length - 1];
    const timelineNextCursor =
      timelineHasMore && lastTimelineEvent
        ? `${lastTimelineEvent.occurredAt.toISOString()}::${lastTimelineEvent.id}`
        : null;

    const linkedVisitorById = new Map(linkedVisitors.map((v) => [v.id, v]));
    const custPhone10 = normalizePhone10(cust.phone);

    // Fetch ALL enquiries belonging to this customer, their linked visitors, or matching phone
    // via targeted SQL predicates (eliminates silent 500-row global table truncation).
    const customerCandidateEnquiries = await enquiryRepository.listForCustomers({
      customerIds: [customerId],
      visitorIds: linkedVisitors.map((v) => v.id),
      buyerPhones10: custPhone10 ? [custPhone10] : [],
    });

    // Separate verified enquiries from unverified phone-matched historical enquiry candidates
    const verifiedEnquiries: CustomerEnquirySummaryDto[] = [];
    const phoneMatchedEnquiryCandidates: CustomerEnquirySummaryDto[] = [];

    for (const enq of customerCandidateEnquiries) {
      if (enq.customerId === customerId || enq.metadata?.customerId === customerId) {
        verifiedEnquiries.push(
          this.mapEnquirySummary(
            enq,
            'VERIFIED_CUSTOMER_SESSION',
            'Submitted during an authenticated OTP customer session',
            staff.canViewPii
          )
        );
      } else if (!enq.customerId && enq.visitorId && linkedVisitorById.has(enq.visitorId)) {
        const linkedVis = linkedVisitorById.get(enq.visitorId)!;
        const withinPreAuthWindow =
          !linkedVis.linkedAt || enq.createdAt.getTime() <= linkedVis.linkedAt.getTime() + 5000;
        const phoneConsistent =
          !custPhone10 || !enq.buyerPhone || normalizePhone10(enq.buyerPhone) === custPhone10;

        if (withinPreAuthWindow && phoneConsistent) {
          verifiedEnquiries.push(
            this.mapEnquirySummary(
              enq,
              'VERIFIED_VISITOR_LINEAGE',
              `Submitted from linked first-party visitor cookie (${enq.visitorId.slice(0, 8)}…) prior to OTP linking`,
              staff.canViewPii
            )
          );
        } else if (custPhone10 && normalizePhone10(enq.buyerPhone) === custPhone10) {
          phoneMatchedEnquiryCandidates.push(
            this.mapEnquirySummary(
              enq,
              'PHONE_MATCH_CANDIDATE',
              'Phone-matched enquiry candidate (unauthenticated post-link session — isolated from verified account)',
              staff.canViewPii
            )
          );
        }
      } else if (custPhone10 && normalizePhone10(enq.buyerPhone) === custPhone10 && !enq.customerId) {
        phoneMatchedEnquiryCandidates.push(
          this.mapEnquirySummary(
            enq,
            'PHONE_MATCH_CANDIDATE',
            'Phone-matched historical enquiry candidate (unverified anonymous session — not exposed in self-service customer account)',
            staff.canViewPii
          )
        );
      }
    }

    const verifiedEnquiryIds = verifiedEnquiries.map((e) => e.id);
    const custVisitsRaw = await siteVisitRepository
      .listForCustomersOrEnquiries({
        customerIds: [customerId],
        enquiryIds: verifiedEnquiryIds,
      })
      .catch((err: any) => {
        if (isMissingSiteVisitsRelationError(err)) return [];
        throw err;
      });

    // Memoize and batch-preload entity label lookups BEFORE site visits and timeline assembly
    const labelCache = new Map<string, Promise<{ title: string; slug: string | null; locationName?: string }>>();
    await this.preloadEntityLabelCache(labelCache, [
      ...custVisitsRaw
        .filter((v) => Boolean(v.projectId))
        .map((v) => ({ entityType: 'PROJECT', entityId: v.projectId! })),
      ...timelineEventsPage
        .filter((ev) => Boolean(ev.entityId && ev.entityType))
        .map((ev) => ({
          entityType: ev.entityType,
          entityId: ev.entityId,
          fallbackSlug: ev.entitySlug,
        })),
    ]);

    const getCachedLabel = (
      type: string | null | undefined,
      id: string | null | undefined,
      fallbackSlug?: string | null
    ) => {
      const key = `${type || ''}:${id || ''}:${fallbackSlug || ''}`;
      if (!labelCache.has(key)) {
        labelCache.set(key, this.resolveEntityLabel(type, id, fallbackSlug));
      }
      return labelCache.get(key)!;
    };

    const siteVisits: CustomerSiteVisitSummaryDto[] = await Promise.all(
      custVisitsRaw.map(async (v) => {
        let projectName = 'Great Homes Property';
        if (v.projectId) {
          const resolved = await getCachedLabel('PROJECT', v.projectId);
          projectName = resolved.title;
        }
        return {
          id: v.id,
          enquiryId: v.enquiryId,
          projectId: v.projectId || null,
          projectName,
          visitType: v.visitType,
          status: v.status,
          preferredDate: v.preferredDate,
          preferredTimeWindow: v.preferredTimeWindow,
          confirmedDate:
            (v as any).confirmedDate ||
            (v.confirmedAt ? new Date(v.confirmedAt).toISOString().split('T')[0] : null),
          confirmedTimeWindow:
            (v as any).confirmedTimeWindow || (v.status === 'CONFIRMED' ? v.preferredTimeWindow : null),
          assignedStaffName: v.assignedToName || (v as any).assignedStaffName || null,
          createdAt: v.createdAt.toISOString(),
        };
      })
    );

    // Attribution summary
    const sortedVisitorsAsc = [...linkedVisitors].sort(
      (a, b) => a.firstSeenAt.getTime() - b.firstSeenAt.getTime()
    );
    const firstVisitor = sortedVisitorsAsc[0];
    const latestVisitor = sortedVisitorsAsc[sortedVisitorsAsc.length - 1];
    const latestSession = custSessions[0];

    const devicesUsed = Array.from(
      new Set(
        [
          ...linkedVisitors.map((v) => v.deviceClass),
          ...custSessions.map((s) => s.deviceClass),
        ].filter(Boolean)
      )
    );

    const attribution: AttributionSummaryDto = {
      firstTouch: {
        utmSource: firstVisitor?.firstUtmSource || null,
        utmMedium: firstVisitor?.firstUtmMedium || null,
        utmCampaign: firstVisitor?.firstUtmCampaign || null,
        referrerUrl: firstVisitor?.firstReferrerUrl || null,
        landingPath: firstVisitor?.firstLandingPath || null,
        firstSeenAt: (firstVisitor?.firstSeenAt || cust.createdAt).toISOString(),
      },
      latestTouch: {
        utmSource: latestSession?.utmSource || latestVisitor?.firstUtmSource || null,
        utmMedium: latestSession?.utmMedium || latestVisitor?.firstUtmMedium || null,
        utmCampaign: latestSession?.utmCampaign || latestVisitor?.firstUtmCampaign || null,
        referrerUrl: latestSession?.referrerUrl || latestVisitor?.firstReferrerUrl || null,
        landingPath: latestVisitor?.lastLandingPath || latestSession?.entryPath || null,
        lastSeenAt: (latestVisitor?.lastSeenAt || cust.updatedAt).toISOString(),
      },
      totalSessions: Math.max(
        custSessions.length,
        linkedVisitors.reduce((s, v) => s + v.sessionCount, 0)
      ),
      linkedVisitorIds: linkedVisitors.map((v) => v.id),
      devicesUsed,
    };

    // Observed behavioral signals & strict areaBasis separation
    const locationCounts = new Map<string, number>();
    const bhkCounts = new Map<string, number>();
    const propTypeCounts = new Map<string, number>();
    const areaBasisMap = new Map<
      AreaBasisType,
      { eventCount: number; minSqft: number | null; maxSqft: number | null }
    >();
    let observedMinPrice: number | null = null;
    let observedMaxPrice: number | null = null;

    for (const rv of recentlyViewed) {
      if (rv.resource.locationName) {
        locationCounts.set(
          rv.resource.locationName,
          (locationCounts.get(rv.resource.locationName) || 0) + rv.viewCount
        );
      }
    }

    for (const ev of custEvents) {
      const meta = ev.metadata || {};
      if (typeof meta.location === 'string' && meta.location.trim()) {
        locationCounts.set(meta.location, (locationCounts.get(meta.location) || 0) + 1);
      }
      if (typeof meta.locationName === 'string' && meta.locationName.trim()) {
        locationCounts.set(meta.locationName, (locationCounts.get(meta.locationName) || 0) + 1);
      }
      const bhkVal = meta.bhk || meta.bedroomCount || meta.configuration;
      if (bhkVal) {
        const label = typeof bhkVal === 'number' ? `${bhkVal} BHK` : String(bhkVal);
        bhkCounts.set(label, (bhkCounts.get(label) || 0) + 1);
      }
      if (typeof meta.propertyType === 'string' && meta.propertyType.trim()) {
        propTypeCounts.set(
          meta.propertyType,
          (propTypeCounts.get(meta.propertyType) || 0) + 1
        );
      }
      if (typeof meta.minPrice === 'number' && meta.minPrice > 0) {
        observedMinPrice =
          observedMinPrice === null ? meta.minPrice : Math.min(observedMinPrice, meta.minPrice);
      }
      if (typeof meta.maxPrice === 'number' && meta.maxPrice > 0) {
        observedMaxPrice =
          observedMaxPrice === null ? meta.maxPrice : Math.max(observedMaxPrice, meta.maxPrice);
      }
      if (typeof meta.price === 'number' && meta.price > 0) {
        observedMinPrice =
          observedMinPrice === null ? meta.price : Math.min(observedMinPrice, meta.price);
        observedMaxPrice =
          observedMaxPrice === null ? meta.price : Math.max(observedMaxPrice, meta.price);
      }

      // Preserve strict separation between CARPET, BUILT_UP, and SUPER_BUILT_UP
      const basis = ev.areaBasis || validateAreaBasis(meta.areaBasis);
      if (basis) {
        const curr = areaBasisMap.get(basis) || {
          eventCount: 0,
          minSqft: null,
          maxSqft: null,
        };
        curr.eventCount += 1;
        const sqft =
          typeof meta.areaSqft === 'number'
            ? meta.areaSqft
            : typeof meta.carpetArea === 'number' && basis === 'CARPET'
            ? meta.carpetArea
            : typeof meta.builtUpArea === 'number' && basis === 'BUILT_UP'
            ? meta.builtUpArea
            : typeof meta.superBuiltUpArea === 'number' && basis === 'SUPER_BUILT_UP'
            ? meta.superBuiltUpArea
            : null;
        if (sqft && sqft > 0) {
          curr.minSqft = curr.minSqft === null ? sqft : Math.min(curr.minSqft, sqft);
          curr.maxSqft = curr.maxSqft === null ? sqft : Math.max(curr.maxSqft, sqft);
        }
        areaBasisMap.set(basis, curr);
      }
    }

    const repeatedPropertyViews = recentlyViewed
      .filter((rv) => rv.viewCount >= 2)
      .map((rv) => ({
        entityType: rv.resourceType,
        entityId: rv.resourceId,
        title: rv.resource.title,
        slug: rv.resource.slug,
        viewCount: rv.viewCount,
        lastViewedAt: rv.lastViewedAt,
      }));

    const comparisonCount = custEvents.filter((e) =>
      ['COMPARE_ADDED', 'COMPARE_VIEWED'].includes(e.eventType)
    ).length;
    const searchCount = custEvents.filter((e) =>
      ['SEARCH_EXECUTED', 'FILTER_APPLIED'].includes(e.eventType)
    ).length;
    const propertyViewEventsCount = custEvents.filter((e) =>
      ['PROJECT_VIEW', 'RESALE_LISTING_VIEW', 'RENTAL_LISTING_VIEW'].includes(e.eventType)
    ).length;
    const totalPropertyViews = Math.max(
      propertyViewEventsCount,
      recentlyViewed.reduce((s, r) => s + r.viewCount, 0)
    );
    const startedUnsubmitEnquiryCount = custEvents.filter(
      (e) => e.eventType === 'ENQUIRY_MODAL_OPENED'
    ).length;

    const evidenceIndicators = this.buildEvidenceIndicators({
      hasOtpPhone: Boolean(cust.phone),
      enquiryCount: verifiedEnquiries.length,
      siteVisitCount: siteVisits.length,
      savedCount: savedItems.length,
      watchedLocationsCount: watchedLocations.length,
      watchedProjectsCount: watchedProjects.length,
      comparisonCount,
      repeatedViews: repeatedPropertyViews.map((r) => ({
        title: r.title,
        count: r.viewCount,
      })),
      sessionCount: attribution.totalSessions,
      startedUnsubmitEnquiryCount,
    });

    const intent: CustomerIntentSummaryDto = {
      explicitChoices: {
        preferredMode: prefs.preferredMode || 'ALL',
        preferredLocations: prefs.preferredLocations || [],
        preferredBhk: (prefs.preferredBhk || []).map((b: any) =>
          typeof b === 'number' ? `${b} BHK` : String(b)
        ),
        preferredPropertyTypes: prefs.preferredPropertyTypes || [],
        budgetMin: prefs.budgetMin,
        budgetMax: prefs.budgetMax,
        savedResourcesCount: savedItems.length,
        watchedLocations: watchedLocations.map((w) => w.locationName || w.locationId),
        watchedProjects: watchedProjects.map((w) => w.project?.title || w.projectId),
      },
      observedSignals: {
        mostViewedLocations: Array.from(locationCounts.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5),
        mostSearchedBhk: Array.from(bhkCounts.entries())
          .map(([bhk, count]) => ({ bhk, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5),
        mostViewedPropertyTypes: Array.from(propTypeCounts.entries())
          .map(([propertyType, count]) => ({ propertyType, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5),
        observedPriceRange: {
          minPrice: observedMinPrice,
          maxPrice: observedMaxPrice,
        },
        areaBasisBreakdown: Array.from(areaBasisMap.entries()).map(([areaBasis, stats]) => ({
          areaBasis,
          eventCount: stats.eventCount,
          minSqft: stats.minSqft,
          maxSqft: stats.maxSqft,
        })),
        comparisonCount,
        repeatedPropertyViews,
      },
      evidenceIndicators,
    };

    const locationIntelligence = await locationIntelligenceService
      .getCustomerLocationIntelligence(
        customerId,
        linkedVisitors.map((v) => v.id),
        {
          staffId: staff.staffId,
          role: staff.role,
          canViewPreciseCoordinates: Boolean(staff.canViewPreciseLocation),
        }
      )
      .catch(() => null);

    // Build unified chronological timeline
    const timeline = await this.buildUnifiedCustomerTimeline({
      events: timelineEventsPage,
      allCustomerEvents: custEvents,
      savedItems,
      watchedProjects,
      watchedLocations,
      verifiedEnquiries: explicitCursor ? [] : verifiedEnquiries,
      siteVisits: explicitCursor ? [] : siteVisits,
      interests: explicitCursor ? [] : customerInterestsDtos,
      locationObservations: explicitCursor ? [] : locationIntelligence?.recentObservations || [],
      canViewPreciseLocation: Boolean(staff.canViewPreciseLocation),
      categoryFilter: timelineCategory,
      canViewPii: staff.canViewPii,
      resolveLabel: getCachedLabel,
    });

    let lastActiveMs = cust.updatedAt.getTime();
    if (timeline.length > 0) {
      const topTime = new Date(timeline[0].occurredAt).getTime();
      if (topTime > lastActiveMs) lastActiveMs = topTime;
    }
    for (const interest of customerInterestsDtos) {
      const sigTime = new Date(interest.lastSignalAt).getTime();
      if (sigTime > lastActiveMs) lastActiveMs = sigTime;
    }

    const nextBestActions = buyingIntentService.computeNextBestActions({
      customerId,
      lastActiveAtIso: new Date(lastActiveMs).toISOString(),
      interests: customerInterestsDtos,
      intent,
      verifiedEnquiries,
      phoneMatchedEnquiryCandidates,
      siteVisits,
      startedUnsubmitEnquiryCount,
      locationIntelligence,
    });

    const activeInterestsCount = customerInterestsDtos.filter((i) => i.status === 'ACTIVE').length;

    return {
      customer: {
        id: cust.id,
        name: staff.canViewPii ? cust.name : maskCustomerName(cust.name),
        phone: staff.canViewPii ? cust.phone || null : maskPhoneNumber(cust.phone),
        email: (staff.canViewPii ? cust.email : maskEmailAddress(cust.email)) || '•••@•••',
        phoneMasked: maskPhoneNumber(cust.phone),
        emailMasked: maskEmailAddress(cust.email),
        piiRedacted: !staff.canViewPii,
        status: cust.status,
        createdAt: cust.createdAt.toISOString(),
        lastActiveAt: new Date(lastActiveMs).toISOString(),
      },
      summaryCounts: {
        sessions: attribution.totalSessions,
        propertyViews: totalPropertyViews,
        searchesAndFilters: searchCount,
        comparisons: comparisonCount,
        savedItems: savedItems.length,
        watchedProjects: watchedProjects.length,
        watchedLocations: watchedLocations.length,
        verifiedEnquiries: verifiedEnquiries.length,
        phoneMatchedEnquiryCandidates: phoneMatchedEnquiryCandidates.length,
        siteVisits: siteVisits.length,
        activeInterests: activeInterestsCount,
      },
      attribution,
      intent,
      interests: customerInterestsDtos,
      nextBestActions,
      canWriteIntelligence: Boolean(staff.canWriteIntelligence),
      preferences: prefs,
      savedItems,
      watchedProjects,
      watchedLocations,
      recentlyViewed,
      verifiedEnquiries,
      phoneMatchedEnquiryCandidates,
      siteVisits,
      // Explicit allowlist mapping (strictly omits ipHash and internal fields)
      linkedVisitors: linkedVisitors.map((v) => ({
        id: v.id,
        firstSeenAt: v.firstSeenAt.toISOString(),
        lastSeenAt: v.lastSeenAt.toISOString(),
        linkedAt: v.linkedAt ? v.linkedAt.toISOString() : null,
        sessionCount: v.sessionCount,
        firstUtmSource: v.firstUtmSource,
        firstUtmMedium: v.firstUtmMedium,
        firstUtmCampaign: v.firstUtmCampaign,
        firstLandingPath: v.firstLandingPath,
        deviceClass: v.deviceClass,
        browserFamily: v.browserFamily,
      })),
      sessions: custSessions.map((s) => ({
        id: s.id,
        visitorId: s.visitorId,
        startedAt: s.startedAt.toISOString(),
        lastActivityAt: s.lastActivityAt.toISOString(),
        utmSource: s.utmSource,
        utmMedium: s.utmMedium,
        utmCampaign: s.utmCampaign,
        referrerUrl: s.referrerUrl,
        entryPath: s.entryPath,
        exitPath: s.exitPath,
        deviceClass: s.deviceClass,
        browserFamily: s.browserFamily,
        pageViewCount: s.pageViewCount,
        eventCount: s.eventCount,
        durationSeconds: s.durationSeconds,
      })),
      timeline,
      timelineNextCursor,
      timelineHasMore,
      locationIntelligence,
    };
  }

  /**
   * Composes events, saved items, watches, enquiries, and site visits into a single chronological timeline
   */
  private async buildUnifiedCustomerTimeline(params: {
    events: VisitorEventEntity[];
    allCustomerEvents?: VisitorEventEntity[];
    savedItems: any[];
    watchedProjects: any[];
    watchedLocations: any[];
    verifiedEnquiries: CustomerEnquirySummaryDto[];
    siteVisits: CustomerSiteVisitSummaryDto[];
    interests?: any[];
    locationObservations?: any[];
    canViewPreciseLocation?: boolean;
    categoryFilter?: string;
    canViewPii: boolean;
    resolveLabel?: (
      type: string | null | undefined,
      id: string | null | undefined,
      fallbackSlug?: string | null
    ) => Promise<{ title: string; slug: string | null; locationName?: string }>;
  }): Promise<CustomerTimelineItemDto[]> {
    const items: CustomerTimelineItemDto[] = [];
    const locationEventTimestamps: number[] = [];

    for (const ev of params.allCustomerEvents || params.events) {
      if (ev.eventType.startsWith('LOCATION_')) {
        locationEventTimestamps.push(ev.occurredAt.getTime());
      }
    }

    for (const ev of params.events) {
      const mapped = await this.mapEventToTimelineItem(ev, params.canViewPii, params.resolveLabel);
      items.push(mapped);
    }

    for (const enq of params.verifiedEnquiries) {
      items.push({
        id: `tl-enq-${enq.id}`,
        occurredAt: enq.createdAt,
        category: 'ENQUIRIES_VISITS',
        eventType: 'ENQUIRY_SUBMITTED',
        title: `Submitted ${enq.contextType} Enquiry (${enq.referenceNumber})`,
        subtitle: `${enq.propertyName}${enq.configuration ? ` • ${enq.configuration}` : ''}${enq.priceDisplay ? ` • ${enq.priceDisplay}` : ''}`,
        entityType: enq.contextType === 'PROJECT' ? 'PROJECT' : 'ENQUIRY',
        entityId: enq.id,
        entitySlug: enq.propertySlug,
        areaBasis: null,
        visitorId: null,
        sessionId: null,
        isPreAuthAnonymous: enq.associationType === 'VERIFIED_VISITOR_LINEAGE',
        metadata: {
          status: enq.statusLabel,
          associationReason: enq.associationReason,
        },
      });
    }

    for (const sv of params.siteVisits) {
      items.push({
        id: `tl-sv-${sv.id}`,
        occurredAt: sv.createdAt,
        category: 'ENQUIRIES_VISITS',
        eventType: 'SITE_VISIT_REQUESTED',
        title: `Site Visit (${sv.visitType.replace('_', ' ')}) — ${sv.projectName}`,
        subtitle: `Preferred: ${sv.preferredDate} (${sv.preferredTimeWindow}) • Status: ${sv.status}`,
        entityType: 'SITE_VISIT',
        entityId: sv.id,
        entitySlug: null,
        areaBasis: null,
        visitorId: null,
        sessionId: null,
        isPreAuthAnonymous: false,
        metadata: {
          enquiryId: sv.enquiryId,
          status: sv.status,
        },
      });
    }

    for (const interest of params.interests || []) {
      items.push({
        id: `tl-int-${interest.id}`,
        occurredAt: interest.lastSignalAt,
        category: 'INTENT_MILESTONES',
        eventType: 'BUYING_INTEREST_SIGNAL',
        title: `Buying Intent (${interest.status}): ${interest.title}`,
        subtitle: [
          interest.interestType.replace(/_/g, ' '),
          interest.preferredBhk ? `${interest.preferredBhk} BHK` : null,
          interest.targetLocationName || null,
        ]
          .filter(Boolean)
          .join(' • ') || null,
        entityType: interest.interestType,
        entityId:
          interest.projectId ||
          interest.resaleListingId ||
          interest.rentalListingId ||
          interest.locationId ||
          interest.id,
        entitySlug: interest.targetSlug || null,
        areaBasis: interest.areaBasis || null,
        visitorId: interest.visitorId || null,
        sessionId: null,
        isPreAuthAnonymous: false,
        metadata: {
          interestId: interest.id,
          status: interest.status,
          priority: interest.priority,
        },
      });
    }

    for (const obs of params.locationObservations || []) {
      const obsMs = new Date(obs.observedAt).getTime();
      const hasMatchingLocationEvent = locationEventTimestamps.some(
        (ts) => Math.abs(ts - obsMs) <= 10_000
      );
      if (hasMatchingLocationEvent) continue;

      const isGps = obs.sourceType === 'BROWSER_GPS';
      items.push({
        id: `tl-loc-${obs.id}`,
        occurredAt: obs.observedAt,
        category: 'LOCATION_GEO',
        eventType: isGps ? 'LOCATION_GPS_UPDATED' : 'LOCATION_IP_CAPTURED',
        title: isGps
          ? `GPS Proximity Observation${obs.nearestLocationName ? ` near ${obs.nearestLocationName}` : ''}`
          : `Session Geographic Origin (${obs.city || obs.regionName || obs.countryCode || 'Unknown'})`,
        subtitle: [
          obs.nearestLocationName
            ? `Corridor: ${obs.nearestLocationName}${obs.nearestDistanceKm !== null && obs.nearestDistanceKm !== undefined ? ` (${obs.nearestDistanceKm} km)` : ''}`
            : null,
          obs.isSignificantMove && obs.movementDeltaKm
            ? `Moved ${obs.movementDeltaKm} km`
            : null,
          `Consent: ${obs.consentState}`,
        ]
          .filter(Boolean)
          .join(' • '),
        entityType: obs.nearestLocationId ? 'LOCATION' : 'PAGE',
        entityId: obs.nearestLocationId || null,
        entitySlug: null,
        areaBasis: null,
        visitorId: obs.visitorId || null,
        sessionId: obs.sessionId || null,
        isPreAuthAnonymous: false,
        metadata: {
          sourceType: obs.sourceType,
          city: obs.city || null,
          countryCode: obs.countryCode || null,
          nearestLocationName: obs.nearestLocationName || null,
          nearestDistanceKm: obs.nearestDistanceKm ?? null,
          ...(params.canViewPreciseLocation && obs.preciseLatitude !== null && obs.preciseLatitude !== undefined
            ? {
                preciseLatitude: obs.preciseLatitude,
                preciseLongitude: obs.preciseLongitude,
                accuracyMeters: obs.accuracyMeters ?? null,
              }
            : { preciseRedacted: Boolean(obs.preciseRedacted) }),
        },
      });
    }

    items.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    if (
      params.categoryFilter &&
      params.categoryFilter !== 'ALL'
    ) {
      return items.filter((item) => item.category === params.categoryFilter);
    }

    return items;
  }

  private async mapEventToTimelineItem(
    ev: VisitorEventEntity,
    canViewPii = true,
    resolveLabel?: (
      type: string | null | undefined,
      id: string | null | undefined,
      fallbackSlug?: string | null
    ) => Promise<{ title: string; slug: string | null; locationName?: string }>
  ): Promise<CustomerTimelineItemDto> {
    let category: CustomerTimelineItemDto['category'] = 'PROPERTY_VIEWS';
    let title = ev.eventType.replace(/_/g, ' ');
    let subtitle = ev.pagePath || null;

    const safeMeta = redactMetadataForRole(ev.metadata, canViewPii);

    const resolver = resolveLabel || this.resolveEntityLabel.bind(this);
    const resolved = ev.entityId
      ? await resolver(ev.entityType, ev.entityId, ev.entitySlug)
      : { title: ev.entitySlug || '', slug: ev.entitySlug || null };

    switch (ev.eventType) {
      case 'PROJECT_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Viewed Project: ${resolved.title || ev.pageTitle || ev.pagePath}`;
        subtitle = [
          resolved.locationName ? `In ${resolved.locationName}` : null,
          ev.areaBasis ? `Area Basis: ${ev.areaBasis.replace(/_/g, ' ')}` : null,
          ev.durationSeconds ? `${ev.durationSeconds}s dwell time` : null,
        ]
          .filter(Boolean)
          .join(' • ');
        break;
      case 'RESALE_LISTING_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Viewed Resale Listing: ${resolved.title || ev.pageTitle || ev.pagePath}`;
        subtitle = ev.areaBasis ? `Area Basis: ${ev.areaBasis.replace(/_/g, ' ')}` : ev.pagePath;
        break;
      case 'RENTAL_LISTING_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Viewed Rental Listing: ${resolved.title || ev.pageTitle || ev.pagePath}`;
        subtitle = ev.pagePath;
        break;
      case 'LOCATION_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Explored Micro-Market: ${resolved.title || ev.pageTitle || ev.pagePath}`;
        subtitle = ev.pagePath;
        break;
      case 'DEVELOPER_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Viewed Developer Profile: ${ev.pageTitle || ev.entitySlug || ev.pagePath}`;
        subtitle = ev.pagePath;
        break;
      case 'PAGE_VIEW':
        category = 'PROPERTY_VIEWS';
        title = `Visited Page: ${ev.pageTitle || ev.pagePath}`;
        subtitle = ev.pagePath;
        break;
      case 'SEARCH_EXECUTED':
      case 'FILTER_APPLIED': {
        category = 'SEARCH_FILTERS';
        title = ev.eventType === 'SEARCH_EXECUTED' ? 'Executed Property Search' : 'Applied Discovery Filters';
        const parts: string[] = [];
        if (safeMeta?.query) parts.push(`Query: "${safeMeta.query}"`);
        if (safeMeta?.location) parts.push(`Locality: ${safeMeta.location}`);
        if (safeMeta?.bhk) parts.push(`BHK: ${safeMeta.bhk}`);
        if (safeMeta?.propertyType) parts.push(`Type: ${safeMeta.propertyType}`);
        if (ev.areaBasis) parts.push(`Area Basis: ${ev.areaBasis}`);
        subtitle = parts.join(' • ') || ev.pagePath;
        break;
      }
      case 'ITEM_SAVED':
      case 'ITEM_UNSAVED':
        category = 'SHORTLIST_COMPARE';
        title = `${ev.eventType === 'ITEM_SAVED' ? 'Saved' : 'Removed'} Property: ${resolved.title}`;
        break;
      case 'PROJECT_WATCHED':
      case 'PROJECT_UNWATCHED':
        category = 'SHORTLIST_COMPARE';
        title = `${ev.eventType === 'PROJECT_WATCHED' ? 'Started Watching' : 'Unwatched'} Project: ${resolved.title}`;
        break;
      case 'LOCATION_WATCHED':
      case 'LOCATION_UNWATCHED':
        category = 'SHORTLIST_COMPARE';
        title = `${ev.eventType === 'LOCATION_WATCHED' ? 'Started Watching' : 'Unwatched'} Micro-Market: ${resolved.title}`;
        break;
      case 'COMPARE_ADDED':
      case 'COMPARE_REMOVED':
      case 'COMPARE_VIEWED':
        category = 'SHORTLIST_COMPARE';
        title =
          ev.eventType === 'COMPARE_VIEWED'
            ? 'Opened Side-by-Side Property Comparison'
            : `${ev.eventType === 'COMPARE_ADDED' ? 'Added to' : 'Removed from'} Comparison: ${resolved.title}`;
        break;
      case 'ENQUIRY_MODAL_OPENED':
      case 'ENQUIRY_STEP_COMPLETED':
      case 'ENQUIRY_SUBMITTED':
      case 'SITE_VISIT_REQUESTED':
        category = 'ENQUIRIES_VISITS';
        title =
          ev.eventType === 'ENQUIRY_MODAL_OPENED'
            ? `Opened Enquiry Dialog${resolved.title ? ` for ${resolved.title}` : ''}`
            : ev.eventType === 'ENQUIRY_STEP_COMPLETED'
            ? `Completed Enquiry Form Step${safeMeta?.step ? ` (${safeMeta.step})` : ''}`
            : ev.eventType === 'SITE_VISIT_REQUESTED'
            ? `Requested Site Visit${resolved.title ? `: ${resolved.title}` : ''}`
            : `Submitted Enquiry${resolved.title ? `: ${resolved.title}` : ''}`;
        break;
      case 'OTP_REQUESTED':
      case 'OTP_VERIFIED':
        category = 'AUTH_SESSION';
        title =
          ev.eventType === 'OTP_VERIFIED'
            ? 'Verified Mobile Number via OTP'
            : 'Requested Mobile OTP Code';
        break;
      case 'PROFILE_COMPLETED':
      case 'PREFERENCES_UPDATED':
        category = 'INTENT_MILESTONES';
        title =
          ev.eventType === 'PROFILE_COMPLETED'
            ? 'Completed Customer Account Profile'
            : 'Updated Property Discovery Preferences';
        if (ev.eventType === 'PREFERENCES_UPDATED' && safeMeta?.preferredMode) {
          subtitle = [
            `Mode: ${safeMeta.preferredMode}`,
            safeMeta.preferredLocationsCount
              ? `${safeMeta.preferredLocationsCount} locality preference(s)`
              : null,
            safeMeta.preferredBhkCount
              ? `${safeMeta.preferredBhkCount} BHK preference(s)`
              : null,
          ]
            .filter(Boolean)
            .join(' • ');
        }
        break;
      case 'LOCATION_IP_CAPTURED':
      case 'LOCATION_GPS_PROMPTED':
      case 'LOCATION_GPS_GRANTED':
      case 'LOCATION_GPS_DENIED':
      case 'LOCATION_GPS_REVOKED':
      case 'LOCATION_GPS_UPDATED':
      case 'NEARBY_SEARCH_EXECUTED':
        category = ev.eventType === 'NEARBY_SEARCH_EXECUTED' ? 'SEARCH_FILTERS' : 'LOCATION_GEO';
        title =
          ev.eventType === 'LOCATION_GPS_GRANTED'
            ? 'Shared GPS Location for Nearby Discovery'
            : ev.eventType === 'LOCATION_GPS_REVOKED'
            ? 'Revoked GPS Location Access'
            : ev.eventType === 'LOCATION_GPS_DENIED'
            ? 'Declined GPS Location Request'
            : ev.eventType === 'LOCATION_GPS_PROMPTED'
            ? 'Prompted for GPS Location Consent'
            : ev.eventType === 'LOCATION_GPS_UPDATED'
            ? 'Updated Active Session Location'
            : ev.eventType === 'NEARBY_SEARCH_EXECUTED'
            ? 'Searched Nearby Properties'
            : 'Recorded Approximate Geographic Origin';
        subtitle = safeMeta?.nearestLocationName
          ? `Nearest Corridor: ${safeMeta.nearestLocationName}${safeMeta.nearestDistanceKm !== undefined && safeMeta.nearestDistanceKm !== null ? ` (${safeMeta.nearestDistanceKm} km)` : ''}`
          : safeMeta?.radiusKm
          ? `Mode: ${safeMeta.mode || 'ALL'} • Radius: ${safeMeta.radiusKm} km`
          : ev.pagePath;
        break;
    }

    return {
      id: ev.id,
      occurredAt: ev.occurredAt.toISOString(),
      category,
      eventType: ev.eventType,
      title,
      subtitle,
      entityType: ev.entityType,
      entityId: ev.entityId,
      entitySlug: ev.entitySlug || resolved.slug,
      areaBasis: ev.areaBasis,
      visitorId: ev.visitorId,
      sessionId: ev.sessionId,
      isPreAuthAnonymous: Boolean(ev.metadata?.backfilledFromAnonymous),
      metadata: safeMeta,
    };
  }

  /**
   * Lists anonymous or linked visitors for the Visitor Analytics tab
   */
  async listVisitors(params?: {
    onlyAnonymous?: boolean;
    limit?: number;
    offset?: number;
  }) {
    const res = await visitorIntelligenceRepository.listVisitors(params);
    return {
      total: res.total,
      // Explicit allowlist mapping (strictly omits ipHash)
      items: res.items.map((v) => ({
        id: v.id,
        customerId: v.customerId,
        firstSeenAt: v.firstSeenAt.toISOString(),
        lastSeenAt: v.lastSeenAt.toISOString(),
        linkedAt: v.linkedAt ? v.linkedAt.toISOString() : null,
        sessionCount: v.sessionCount,
        firstUtmSource: v.firstUtmSource,
        firstUtmMedium: v.firstUtmMedium,
        firstUtmCampaign: v.firstUtmCampaign,
        firstUtmTerm: v.firstUtmTerm,
        firstUtmContent: v.firstUtmContent,
        firstReferrerUrl: v.firstReferrerUrl,
        firstLandingPath: v.firstLandingPath,
        lastLandingPath: v.lastLandingPath,
        deviceClass: v.deviceClass,
        browserFamily: v.browserFamily,
      })),
    };
  }

  /**
   * Retrieves a single anonymous/linked visitor's sessions, events, and linked enquiries
   */
  async getVisitorDetail(
    visitorId: string,
    staff: StaffViewerContext
  ): Promise<VisitorDetailDto | null> {
    const visitor = await visitorIntelligenceRepository.findVisitorById(visitorId);
    if (!visitor) return null;

    const [sessions, events, enquiriesRes] = await Promise.all([
      visitorIntelligenceRepository.listSessionsByVisitorId(visitorId, 50),
      visitorIntelligenceRepository.listEvents({ visitorId, limit: 200 }),
      enquiryRepository.list({ visitorId, limit: 50 }),
    ]);

    let linkedCustomer: VisitorDetailDto['linkedCustomer'] = null;
    if (visitor.customerId) {
      const cust = await customerRepository.findById(visitor.customerId);
      if (cust) {
        linkedCustomer = {
          id: cust.id,
          name: staff.canViewPii ? cust.name : maskCustomerName(cust.name),
          phoneMasked: staff.canViewPii ? cust.phone || null : maskPhoneNumber(cust.phone),
        };
      }
    }

    const enquiries = enquiriesRes.items.map((e) =>
      this.mapEnquirySummary(
        e,
        'VERIFIED_VISITOR_LINEAGE',
        'Submitted from this first-party visitor cookie',
        staff.canViewPii
      )
    );

    return {
      // Explicit allowlist mapping (strictly omits ipHash)
      visitor: {
        id: visitor.id,
        customerId: visitor.customerId,
        firstSeenAt: visitor.firstSeenAt.toISOString(),
        lastSeenAt: visitor.lastSeenAt.toISOString(),
        linkedAt: visitor.linkedAt ? visitor.linkedAt.toISOString() : null,
        sessionCount: visitor.sessionCount,
        firstUtmSource: visitor.firstUtmSource,
        firstUtmMedium: visitor.firstUtmMedium,
        firstUtmCampaign: visitor.firstUtmCampaign,
        firstReferrerUrl: visitor.firstReferrerUrl,
        firstLandingPath: visitor.firstLandingPath,
        lastLandingPath: visitor.lastLandingPath,
        deviceClass: visitor.deviceClass,
        browserFamily: visitor.browserFamily,
      },
      linkedCustomer,
      sessions: sessions.map((s) => ({
        id: s.id,
        startedAt: s.startedAt.toISOString(),
        lastActivityAt: s.lastActivityAt.toISOString(),
        entryPath: s.entryPath,
        exitPath: s.exitPath,
        utmSource: s.utmSource,
        utmMedium: s.utmMedium,
        utmCampaign: s.utmCampaign,
        deviceClass: s.deviceClass,
        browserFamily: s.browserFamily,
        pageViewCount: s.pageViewCount,
        eventCount: s.eventCount,
        durationSeconds: s.durationSeconds,
      })),
      events: events.map((ev) => ({
        id: ev.id,
        sessionId: ev.sessionId,
        eventType: ev.eventType,
        pagePath: ev.pagePath,
        pageTitle: ev.pageTitle,
        entityType: ev.entityType,
        entityId: ev.entityId,
        entitySlug: ev.entitySlug,
        areaBasis: ev.areaBasis,
        durationSeconds: ev.durationSeconds,
        metadata: redactMetadataForRole(ev.metadata, staff.canViewPii),
        occurredAt: ev.occurredAt.toISOString(),
      })),
      enquiries,
    };
  }
}

export const customerIntelligenceService = new CustomerIntelligenceService();
