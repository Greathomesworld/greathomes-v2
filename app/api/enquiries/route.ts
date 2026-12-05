import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import {
  enquiryService,
  EnquiryValidationError,
  type ResolvedSafeEnquiryAttribution,
} from '@/src/domain/enquiry/services/enquiryService';
import { verifyCustomerAuth } from '@/src/domain/customer/customerAuth';
import { customerIntelligenceService } from '@/src/domain/visitorIntelligence/services/customerIntelligenceService';
import { buyingIntentService } from '@/src/domain/visitorIntelligence/services/buyingIntentService';
import { extractCookiesFromRequest, isOptedOutRequest, setVisitorSessionCookies } from '@/src/domain/visitorIntelligence/validation';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { schedulePostResponseTask } from '@/src/lib/postResponse';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
} from '@/src/lib/rateLimit';

export async function POST(req: NextRequest) {
  const { requestId, ipAddress } = extractRequestContext(req);

  // Rate limiting: max 100 enquiry submissions per minute per IP (or fail closed 503)
  const rateLimitKey = `enquiry_post_${ipAddress || 'anonymous'}`;
  try {
    const rateLimitResult = await checkRateLimit(rateLimitKey, 100, 60000);
    if (!rateLimitResult.allowed) {
      return createRateLimitResponse(requestId, rateLimitResult);
    }
  } catch (err) {
    if (isRateLimitUnavailableError(err)) {
      return createRateLimitUnavailableResponse(requestId);
    }
    throw err;
  }

  let attributionPromise: Promise<ResolvedSafeEnquiryAttribution> | null = null;

  try {
    await ensureSeedData();
    let body: any;
    try {
      body = await req.json();
    } catch {
      const response = NextResponse.json(
        { success: false, message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
      return withCorrelationHeaders(response, requestId);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      const response = NextResponse.json(
        { success: false, message: 'Request body must be a JSON object.' },
        { status: 400 }
      );
      return withCorrelationHeaders(response, requestId);
    }

    // Strip client-provided private/sensitive/internal fields before submitting
    // Never trust client-sent customerId, lifecycle status, or continuation fields
    const sanitizedBody = { ...body };
    delete sanitizedBody.ownerPhone;
    delete sanitizedBody.ownerEmail;
    delete sanitizedBody.crmId;
    delete sanitizedBody.internalNotes;
    delete sanitizedBody.assignedTo;
    delete sanitizedBody.assignedToName;
    delete sanitizedBody.staffRole;
    delete sanitizedBody.verification;
    delete sanitizedBody.customerId;
    delete sanitizedBody.status;
    delete sanitizedBody.priority;
    delete sanitizedBody.siteVisitId;
    delete sanitizedBody.metadata;
    delete sanitizedBody._continuation;
    delete sanitizedBody.continuationToken;
    delete sanitizedBody.continuationExpiresAt;
    delete sanitizedBody.leadCaptureStage;
    delete sanitizedBody.requirementsStatus;
    delete sanitizedBody.requirementsProvidedCount;
    delete sanitizedBody.requirementsUpdatedAt;

    const deferTask = (task: () => Promise<void>) =>
      schedulePostResponseTask(task, 'enquiry-post-response');

    // Verify customer session server-side (0 DB queries for anonymous requests;
    // defers stale last_seen_at writes via Next.js after())
    let verifiedCustomerId: string | null = null;
    try {
      const auth = await verifyCustomerAuth(req, {
        deferLastSeenUpdate: (task) =>
          schedulePostResponseTask(task, 'customer-auth-last-seen'),
      });
      if (auth.authorized && auth.customerId) {
        verifiedCustomerId = auth.customerId;
      }
    } catch {
      // Unauthenticated submission allowed
    }

    const cookies = extractCookiesFromRequest(req);
    const optedOut = isOptedOutRequest(req);
    const rawVisitorId = optedOut ? null : cookies.visitorId || sanitizedBody.visitorId || null;
    const rawSessionId = optedOut ? null : cookies.sessionId || sanitizedBody.sessionId || null;

    // Start safe attribution resolution ONCE without blocking project-context lookup:
    // resolveSafeEnquiryAttribution runs concurrently with enquiryService.resolveEnquiryContext().
    attributionPromise = optedOut
      ? Promise.resolve({ visitorId: null, sessionId: null, rotated: false })
      : customerIntelligenceService
          .resolveSafeEnquiryAttribution({
            visitorId: rawVisitorId,
            sessionId: rawSessionId,
            authenticatedCustomerId: verifiedCustomerId,
            req,
            sourcePage: sanitizedBody.sourcePage || '/',
            ipAddress,
            deferTask,
          })
          .catch(() => ({ visitorId: null, sessionId: null, rotated: false }));

    sanitizedBody.customerId = verifiedCustomerId || undefined;
    sanitizedBody.visitorId = undefined;
    sanitizedBody.sessionId = undefined;

    const result = await enquiryService.submitEnquiry(sanitizedBody, req, {
      attributionPromise,
      attributionPreResolved: true,
      deferTask,
    });

    const safeAttribution = await attributionPromise;
    const visitorId = safeAttribution.visitorId;
    const sessionId = safeAttribution.sessionId;

    const response = NextResponse.json(result, { status: 201 });
    if (result.continuationToken) {
      response.headers.set('Cache-Control', 'no-store');
    }

    // Preserve visitor/session cookie rotation & first-visit cookie issuance before flushing HTTP 201
    let telemetryVisitorId = visitorId;
    let telemetrySessionId = sessionId;

    if (!optedOut) {
      if (!result.deduplicated) {
        if (!telemetryVisitorId) telemetryVisitorId = crypto.randomUUID();
        if (!telemetrySessionId) telemetrySessionId = crypto.randomUUID();
        setVisitorSessionCookies(response, telemetryVisitorId, telemetrySessionId);
      } else if (safeAttribution.rotated && visitorId && sessionId) {
        setVisitorSessionCookies(response, visitorId, sessionId);
      }
    }

    // Defer ENQUIRY_SUBMITTED (and optional SITE_VISIT_REQUESTED) telemetry via Next.js after()
    // ONLY for newly created enquiries (never on idempotent replay).
    if (!optedOut && !result.deduplicated && result.enquiryId) {
      // Snapshot only minimal telemetry headers (excluding raw cookies/auth) so ingestEvent
      // always uses the exact verified/rotated telemetryVisitorId & telemetrySessionId.
      const telemetryHeaders = new Headers();
      const ua = req.headers.get('user-agent');
      if (ua) telemetryHeaders.set('user-agent', ua);
      const dnt = req.headers.get('dnt');
      if (dnt) telemetryHeaders.set('dnt', dnt);
      const gpc = req.headers.get('sec-gpc');
      if (gpc) telemetryHeaders.set('sec-gpc', gpc);
      const telemetryReqSnapshot = new Request(req.url, {
        headers: telemetryHeaders,
      });
      const entityType =
        sanitizedBody.contextType === 'RESALE'
          ? 'RESALE_LISTING'
          : sanitizedBody.contextType === 'RENTAL'
            ? 'RENTAL_LISTING'
            : sanitizedBody.contextType === 'PROJECT' || sanitizedBody.contextType === 'CONFIGURATION'
              ? 'PROJECT'
              : 'ENQUIRY';
      const entitySlug = sanitizedBody.projectSlug || sanitizedBody.listingSlug || null;
      const pagePath = sanitizedBody.sourcePage || '/';
      const enquiryId = result.enquiryId;
      const referenceNumber = result.referenceNumber;
      const siteVisitId = result.siteVisitId;
      const requestSiteVisit = Boolean(sanitizedBody.requestSiteVisit);
      const visitType = sanitizedBody.visitType || 'IN_PERSON';
      const contextType = sanitizedBody.contextType;
      const preferredBhk = sanitizedBody.preferredBhk || null;
      const ctaSource =
        typeof sanitizedBody.ctaSource === 'string' ? sanitizedBody.ctaSource.slice(0, 64) : null;
      const flowMode =
        sanitizedBody.flowMode === 'LEAD_FIRST_PROJECT' ? 'LEAD_FIRST_PROJECT' : 'STANDARD';

      schedulePostResponseTask(async () => {
        const ingested = await customerIntelligenceService.ingestEvent(
          telemetryReqSnapshot,
          {
            visitorId: telemetryVisitorId,
            sessionId: telemetrySessionId,
            eventType: 'ENQUIRY_SUBMITTED',
            pagePath,
            entityType,
            entityId: enquiryId,
            entitySlug,
            metadata: {
              contextType,
              referenceNumber,
              requestSiteVisit,
              preferredBhk,
              ctaSource,
              flowMode,
            },
          },
          verifiedCustomerId,
          ipAddress
        );

        if (requestSiteVisit && siteVisitId) {
          await customerIntelligenceService.ingestEvent(
            telemetryReqSnapshot,
            {
              visitorId: ingested.visitorId,
              sessionId: ingested.sessionId,
              eventType: 'SITE_VISIT_REQUESTED',
              pagePath,
              entityType: 'SITE_VISIT',
              entityId: siteVisitId,
              entitySlug,
              metadata: {
                enquiryId,
                visitType,
              },
            },
            verifiedCustomerId,
            ipAddress
          );
        }

        if (verifiedCustomerId) {
          if (sanitizedBody.projectId && sanitizedBody.configurationId) {
            await buyingIntentService.upsertDerivedInterestSignal({
              customerId: verifiedCustomerId,
              visitorId: ingested.visitorId,
              sourceEnquiryId: enquiryId,
              interestType: 'CONFIGURATION',
              projectId: sanitizedBody.projectId,
              configurationId: sanitizedBody.configurationId,
              title: sanitizedBody.projectName || 'Configuration Enquiry',
              priority: 10,
              evidenceSource: 'ENQUIRY_SUBMITTED',
              evidenceDetail: `Enquiry ${referenceNumber}`,
            });
          } else if (sanitizedBody.projectId) {
            await buyingIntentService.upsertDerivedInterestSignal({
              customerId: verifiedCustomerId,
              visitorId: ingested.visitorId,
              sourceEnquiryId: enquiryId,
              interestType: 'PROJECT',
              projectId: sanitizedBody.projectId,
              title: sanitizedBody.projectName || 'Project Enquiry',
              priority: 15,
              evidenceSource: 'ENQUIRY_SUBMITTED',
              evidenceDetail: `Enquiry ${referenceNumber}`,
            });
          } else if (sanitizedBody.listingId && contextType === 'RESALE') {
            await buyingIntentService.upsertDerivedInterestSignal({
              customerId: verifiedCustomerId,
              visitorId: ingested.visitorId,
              sourceEnquiryId: enquiryId,
              interestType: 'RESALE_LISTING',
              resaleListingId: sanitizedBody.listingId,
              title: sanitizedBody.listingTitle || 'Resale Enquiry',
              priority: 15,
              evidenceSource: 'ENQUIRY_SUBMITTED',
              evidenceDetail: `Enquiry ${referenceNumber}`,
            });
          } else if (sanitizedBody.listingId && contextType === 'RENTAL') {
            await buyingIntentService.upsertDerivedInterestSignal({
              customerId: verifiedCustomerId,
              visitorId: ingested.visitorId,
              sourceEnquiryId: enquiryId,
              interestType: 'RENTAL_LISTING',
              rentalListingId: sanitizedBody.listingId,
              title: sanitizedBody.listingTitle || 'Rental Enquiry',
              priority: 15,
              evidenceSource: 'ENQUIRY_SUBMITTED',
              evidenceDetail: `Enquiry ${referenceNumber}`,
            });
          }
        }
      }, 'enquiry-telemetry');
    }

    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    if (attributionPromise) {
      void attributionPromise.catch(() => null);
    }
    if (error instanceof EnquiryValidationError) {
      const response = NextResponse.json(
        { success: false, message: error.message },
        { status: 400 }
      );
      return withCorrelationHeaders(response, requestId);
    }
    if (isRateLimitUnavailableError(error)) {
      return createRateLimitUnavailableResponse(requestId);
    }
    if (isPersistenceUnavailableError(error)) {
      const response = NextResponse.json(
        {
          success: false,
          code: 'PERSISTENCE_UNAVAILABLE',
          message: error.message,
        },
        { status: 503 }
      );
      return withCorrelationHeaders(response, requestId);
    }
    console.error('Enquiry API error:', error?.message || 'Unexpected error');
    const response = NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', message: 'An unexpected error occurred while processing your enquiry. Please try again.' },
      { status: 500 }
    );
    return withCorrelationHeaders(response, requestId);
  }
}
