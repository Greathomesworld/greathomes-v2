import { visitorIntelligenceRepository } from '../repositories/visitorIntelligenceRepository.ts';
import { locationIntelligenceRepository } from '../../locationIntelligence/repositories/locationIntelligenceRepository.ts';

export interface CanonicalIdentityLinkResult {
  linked: boolean;
  conflictDifferentCustomer: boolean;
  backfilledEvents: number;
  locationLinked: boolean;
}

/**
 * Canonical, idempotent visitor-to-customer identity linking operation (P0-3).
 *
 * All visitor-to-customer linking paths (OTP verification, authenticated telemetry
 * ingestion, authenticated enquiry attribution, and explicit GPS grant) MUST route
 * through this single entry point so:
 *   1. `visitors`, `visitor_sessions`, and `visitor_events` link atomically with
 *      preserved anonymous provenance (`metadata.backfilledFromAnonymous`).
 *   2. `visitor_locations`, `visitor_location_consents`, and `visitor_location_sessions`
 *      link consistently in the same flow whenever visitor linking succeeds.
 *   3. Cross-customer shared-device conflicts are detected cleanly and never overwrite
 *      another customer's records.
 */
export async function linkVisitorIdentityToCustomer(
  visitorId: string,
  customerId: string
): Promise<CanonicalIdentityLinkResult> {
  if (!visitorId || !customerId) {
    return {
      linked: false,
      conflictDifferentCustomer: false,
      backfilledEvents: 0,
      locationLinked: false,
    };
  }

  const linkResult = await visitorIntelligenceRepository.linkVisitorToCustomer(
    visitorId,
    customerId
  );

  if (linkResult.conflictDifferentCustomer || !linkResult.linked) {
    return {
      linked: linkResult.linked,
      conflictDifferentCustomer: linkResult.conflictDifferentCustomer,
      backfilledEvents: linkResult.backfilledEvents,
      locationLinked: false,
    };
  }

  let locationLinked = false;
  try {
    await locationIntelligenceRepository.linkVisitorLocationDataToCustomer(
      visitorId,
      customerId
    );
    locationLinked = true;
  } catch {
    // Non-fatal if location tables are not yet migrated in the target DB
    locationLinked = false;
  }

  return {
    linked: true,
    conflictDifferentCustomer: false,
    backfilledEvents: linkResult.backfilledEvents,
    locationLinked,
  };
}
