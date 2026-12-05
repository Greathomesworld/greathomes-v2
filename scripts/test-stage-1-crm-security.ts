/**
 * Great Homes V2 — Phase 7.3 Stage 1 CRM Security, Ownership & RBAC Regression Suite
 *
 * Strictly executes in isolated test mode (NODE_ENV=test, PERSISTENCE_PROVIDER=memory).
 * Verifies every Stage 1 security control, ownership scoping, assignee verification,
 * filtered count parity, role capability preservation, and CSP header configuration.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'stage1-test-customer-secret-minimum-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'stage1-test-staff-secret-minimum-32-chars';
const TEST_RUNNER_SECRET = 'stage1-runner-shared-secret-minimum-32-chars-ok';
process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err?.message || err}`);
  }
}

function makeStaffRequest(
  url: string,
  options: {
    method?: string;
    role: string;
    staffId: string;
    body?: unknown;
    disabled?: boolean;
  }
): NextRequest {
  const headers: Record<string, string> = {
    'x-staff-test-token': TEST_RUNNER_SECRET,
    'x-staff-role': options.role,
    'x-staff-user': options.staffId,
    'x-staff-email': `${options.staffId}@greathomes.test`,
  };
  if (options.disabled) {
    headers['x-staff-disabled'] = 'true';
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function main() {
  console.log('=== Phase 7.3 Stage 1 CRM Security & Ownership Verification Suite ===\n');

  const { ROLE_CAPABILITIES, hasCapability } = await import('../src/domain/auth/capabilityModel');
  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository');
  const {
    siteVisitRepository,
    SiteVisitRepositoryPostgres,
  } = await import('../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres');

  enquiryRepository.enableTestMemoryPersistence(true);
  enquiryRepository.clearMemoryForTesting();
  siteVisitRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.clearMemoryForTesting();

  // Seed isolated staff directory
  const execA = await staffRepository.create({
    id: 'staff-exec-a',
    email: 'exec.a@greathomes.test',
    name: 'Arjun Exec A',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const execB = await staffRepository.create({
    id: 'staff-exec-b',
    email: 'exec.b@greathomes.test',
    name: 'Priya Exec B',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const salesA = await staffRepository.create({
    id: 'staff-sales-a',
    email: 'sales.a@greathomes.test',
    name: 'Rohan Sales A',
    role: 'SALES',
    enabled: true,
    sessionVersion: 0,
  });
  const teleA = await staffRepository.create({
    id: 'staff-tele-a',
    email: 'tele.a@greathomes.test',
    name: 'Neha Tele A',
    role: 'TELECALLER',
    enabled: true,
    sessionVersion: 0,
  });
  const manager1 = await staffRepository.create({
    id: 'staff-mgr-1',
    email: 'mgr.1@greathomes.test',
    name: 'Vikram Manager',
    role: 'SALES_MANAGER',
    enabled: true,
    sessionVersion: 0,
  });
  const disabledStaff = await staffRepository.create({
    id: 'staff-disabled',
    email: 'disabled@greathomes.test',
    name: 'Disabled Staff',
    role: 'SALES_EXECUTIVE',
    enabled: false,
    sessionVersion: 0,
  });

  // Seed isolated enquiries
  const enqA = await enquiryRepository.create({
    contextType: 'PROJECT',
    projectId: 'proj-stage1-1',
    projectName: 'Emerald Heights',
    customerId: 'cust-1',
    buyerName: 'Buyer One',
    buyerPhone: '+919800000001',
    preferredContact: 'PHONE',
    requestSiteVisit: false,
    assignedTo: execA.id,
    assignedToName: execA.name,
  });
  const enqB = await enquiryRepository.create({
    contextType: 'PROJECT',
    projectId: 'proj-stage1-2',
    projectName: 'Silvercrest',
    customerId: 'cust-2',
    buyerName: 'Buyer Two',
    buyerPhone: '+919800000002',
    preferredContact: 'WHATSAPP',
    requestSiteVisit: false,
    assignedTo: execB.id,
    assignedToName: execB.name,
  });
  const enqTele = await enquiryRepository.create({
    contextType: 'PROJECT',
    projectId: 'proj-stage1-3',
    projectName: 'Greenwood Residency',
    customerId: 'cust-3',
    buyerName: 'Buyer Three',
    buyerPhone: '+919800000003',
    preferredContact: 'PHONE',
    requestSiteVisit: false,
    assignedTo: teleA.id,
    assignedToName: teleA.name,
  });
  const enqSales = await enquiryRepository.create({
    contextType: 'RESALE',
    listingId: 'resale-stage1-1',
    listingTitle: '3 BHK Park Street Resale',
    customerId: 'cust-4',
    buyerName: 'Buyer Four',
    buyerPhone: '+919800000004',
    preferredContact: 'EMAIL',
    requestSiteVisit: false,
    assignedTo: salesA.id,
    assignedToName: salesA.name,
  });
  const enqUnassigned = await enquiryRepository.create({
    contextType: 'PROJECT',
    projectId: 'proj-stage1-4',
    projectName: 'Unassigned Tower',
    customerId: 'cust-5',
    buyerName: 'Buyer Five',
    buyerPhone: '+919800000005',
    preferredContact: 'PHONE',
    requestSiteVisit: false,
    assignedTo: null,
    assignedToName: null,
  });

  // Seed isolated site visits
  const futureDate = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
  const svA = await siteVisitRepository.create({
    enquiryId: enqA.id,
    customerId: 'cust-1',
    projectId: 'proj-stage1-1',
    preferredDate: futureDate,
    preferredTimeWindow: '10:00 AM - 12:00 PM',
    visitType: 'IN_PERSON',
    status: 'REQUESTED',
    assignedTo: execA.id,
    assignedToName: execA.name,
  });
  const svB = await siteVisitRepository.create({
    enquiryId: enqB.id,
    customerId: 'cust-2',
    projectId: 'proj-stage1-2',
    preferredDate: futureDate,
    preferredTimeWindow: '02:00 PM - 04:00 PM',
    visitType: 'IN_PERSON',
    status: 'REQUESTED',
    assignedTo: execB.id,
    assignedToName: execB.name,
  });
  const svUnassigned = await siteVisitRepository.create({
    enquiryId: enqUnassigned.id,
    customerId: 'cust-5',
    projectId: 'proj-stage1-4',
    preferredDate: futureDate,
    preferredTimeWindow: '04:00 PM - 06:00 PM',
    visitType: 'VIRTUAL',
    status: 'REQUESTED',
    assignedTo: null,
    assignedToName: null,
  });

  // ---------------------------------------------------------------------------
  // 1. Capability Matrix Preservation & Least Privilege
  // ---------------------------------------------------------------------------
  await runTest('S1-CAP-01: CONTENT_MANAGER and PROPERTY_MANAGER capability grants remain untouched', () => {
    const contentCaps = new Set(ROLE_CAPABILITIES.CONTENT_MANAGER);
    assert.equal(contentCaps.has('location.create'), true);
    assert.equal(contentCaps.has('developer.create'), true);
    assert.equal(contentCaps.has('project.publish'), true);
    assert.equal(contentCaps.has('VIEW_ENQUIRIES'), true);
    assert.equal(contentCaps.has('enquiry.read'), true);
    assert.equal(contentCaps.has('customer_intelligence.read'), false);
    assert.equal(contentCaps.has('enquiry.assign'), false);
    assert.equal(contentCaps.has('enquiry.intent_summary.read'), false);

    const propCaps = new Set(ROLE_CAPABILITIES.PROPERTY_MANAGER);
    assert.equal(propCaps.has('resale.create'), true);
    assert.equal(propCaps.has('rental.create'), true);
    assert.equal(propCaps.has('project.publish'), true);
    assert.equal(propCaps.has('resale.publish'), false);
    assert.equal(propCaps.has('rental.publish'), false);
    assert.equal(propCaps.has('listing.publish'), false);
    assert.equal(propCaps.has('customer_intelligence.read'), false);
    assert.equal(propCaps.has('enquiry.assign'), false);
    assert.equal(propCaps.has('enquiry.intent_summary.read'), false);
  });

  await runTest('S1-CAP-02: SALES aligned with SALES_EXECUTIVE; TELECALLER holds scoped intent summary only', () => {
    assert.equal(hasCapability('SALES', 'MANAGE_ENQUIRIES'), false);
    assert.equal(hasCapability('SALES', 'enquiry.assign'), false);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'MANAGE_ENQUIRIES'), false);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'enquiry.assign'), false);
    assert.equal(hasCapability('SALES', 'customer_intelligence.read'), true);
    assert.equal(hasCapability('SALES', 'customer_intelligence.pii'), true);
    assert.equal(hasCapability('SALES', 'enquiry.intent_summary.read'), true);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'enquiry.intent_summary.read'), true);

    assert.equal(hasCapability('TELECALLER', 'enquiry.read'), true);
    assert.equal(hasCapability('TELECALLER', 'enquiry.manageFollowUp'), true);
    assert.equal(hasCapability('TELECALLER', 'enquiry.intent_summary.read'), true);
    assert.equal(hasCapability('TELECALLER', 'enquiry.manageSiteVisit'), false);
    assert.equal(hasCapability('TELECALLER', 'enquiry.assign'), false);
    assert.equal(hasCapability('TELECALLER', 'customer_intelligence.read'), false);
    assert.equal(hasCapability('TELECALLER', 'customer_intelligence.pii'), false);

    assert.equal(hasCapability('SALES_MANAGER', 'enquiry.assign'), true);
    assert.equal(hasCapability('SALES_MANAGER', 'MANAGE_ENQUIRIES'), true);
  });

  // ---------------------------------------------------------------------------
  // 2. Scoped Enquiry List, Detail, Metrics & Anti-Spoofing
  // ---------------------------------------------------------------------------
  const enquiriesListRoute = await import('../app/api/admin/enquiries/route');
  const enquiriesMetricsRoute = await import('../app/api/admin/enquiries/metrics/route');
  const enquiryDetailRoute = await import('../app/api/admin/enquiries/[id]/route');
  const enquiryAssignRoute = await import('../app/api/admin/enquiries/[id]/assign/route');
  const enquiryStatusRoute = await import('../app/api/admin/enquiries/[id]/status/route');
  const enquiryNotesRoute = await import('../app/api/admin/enquiries/[id]/notes/route');
  const enquiryFollowUpRoute = await import('../app/api/admin/enquiries/[id]/follow-up/route');
  const enquiryIntentRoute = await import('../app/api/admin/enquiries/[id]/intent/route');

  await runTest('S1-ENQ-01: Scoped roles see ONLY assigned enquiries and reject assignedTo spoofing with 403', async () => {
    for (const actor of [
      { role: 'SALES_EXECUTIVE', staff: execA, expectedId: enqA.id },
      { role: 'SALES', staff: salesA, expectedId: enqSales.id },
      { role: 'TELECALLER', staff: teleA, expectedId: enqTele.id },
    ]) {
      const res = await enquiriesListRoute.GET(
        makeStaffRequest('http://localhost:3000/api/admin/enquiries', {
          role: actor.role,
          staffId: actor.staff.id,
        })
      );
      assert.equal(res.status, 200, `${actor.role} list should return 200`);
      const json = await res.json();
      assert.equal(json.total, 1, `${actor.role} total must match own assigned enquiries`);
      assert.equal(json.data.length, 1);
      assert.equal(json.data[0].id, actor.expectedId);

      // Spoofing another rep's ID -> 403
      const spoofOther = await enquiriesListRoute.GET(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries?assignedTo=${execB.id}`, {
          role: actor.role,
          staffId: actor.staff.id,
        })
      );
      assert.equal(spoofOther.status, 403, `${actor.role} must be blocked (403) querying another rep`);

      // Spoofing UNASSIGNED -> 403
      const spoofUnassigned = await enquiriesListRoute.GET(
        makeStaffRequest('http://localhost:3000/api/admin/enquiries?assignedTo=UNASSIGNED', {
          role: actor.role,
          staffId: actor.staff.id,
        })
      );
      assert.equal(spoofUnassigned.status, 403, `${actor.role} must be blocked (403) querying UNASSIGNED`);
    }

    // SALES_MANAGER sees all enquiries and can filter UNASSIGNED
    const mgrAll = await enquiriesListRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/enquiries', {
        role: 'SALES_MANAGER',
        staffId: manager1.id,
      })
    );
    assert.equal(mgrAll.status, 200);
    const mgrJson = await mgrAll.json();
    assert.equal(mgrJson.total, 5);

    const mgrUnassigned = await enquiriesListRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/enquiries?assignedTo=UNASSIGNED', {
        role: 'SALES_MANAGER',
        staffId: manager1.id,
      })
    );
    assert.equal(mgrUnassigned.status, 200);
    const mgrUnassignedJson = await mgrUnassigned.json();
    assert.equal(mgrUnassignedJson.total, 1);
    assert.equal(mgrUnassignedJson.data[0].id, enqUnassigned.id);
  });

  await runTest('S1-ENQ-02: Enquiry metrics are strictly scoped per rep and reject spoofing', async () => {
    const execMetricsRes = await enquiriesMetricsRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/enquiries/metrics', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execMetricsRes.status, 200);
    const execMetrics = await execMetricsRes.json();
    assert.equal(execMetrics.data.total, 1);

    const spoofMetricsRes = await enquiriesMetricsRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/metrics?assignedTo=${execB.id}`, {
        role: 'SALES',
        staffId: salesA.id,
      })
    );
    assert.equal(spoofMetricsRes.status, 403);

    const mgrMetricsRes = await enquiriesMetricsRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/enquiries/metrics', {
        role: 'SALES_MANAGER',
        staffId: manager1.id,
      })
    );
    assert.equal(mgrMetricsRes.status, 200);
    const mgrMetrics = await mgrMetricsRes.json();
    assert.equal(mgrMetrics.data.total, 5);
  });

  await runTest('S1-ENQ-03: Enquiry detail, PATCH, status, notes, and follow-up block non-owned/unassigned access (403)', async () => {
    // Own enquiry succeeds
    const ownDetail = await enquiryDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqA.id}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: enqA.id }) }
    );
    assert.equal(ownDetail.status, 200);

    // Non-owned and unassigned enquiries return 403 across all mutation & read endpoints
    for (const targetId of [enqB.id, enqUnassigned.id]) {
      const getOther = await enquiryDetailRoute.GET(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${targetId}`, {
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
        }),
        { params: Promise.resolve({ id: targetId }) }
      );
      assert.equal(getOther.status, 403);

      const patchOther = await enquiryDetailRoute.PATCH(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${targetId}`, {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { status: 'CONTACTED' },
        }),
        { params: Promise.resolve({ id: targetId }) }
      );
      assert.equal(patchOther.status, 403);

      const statusOther = await enquiryStatusRoute.POST(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${targetId}/status`, {
          method: 'POST',
          role: 'TELECALLER',
          staffId: teleA.id,
          body: { status: 'CONTACTED' },
        }),
        { params: Promise.resolve({ id: targetId }) }
      );
      assert.equal(statusOther.status, 403);

      const notesOther = await enquiryNotesRoute.POST(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${targetId}/notes`, {
          method: 'POST',
          role: 'SALES',
          staffId: salesA.id,
          body: { internalNotes: 'Unauthorized note' },
        }),
        { params: Promise.resolve({ id: targetId }) }
      );
      assert.equal(notesOther.status, 403);

      const followUpOther = await enquiryFollowUpRoute.POST(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${targetId}/follow-up`, {
          method: 'POST',
          role: 'TELECALLER',
          staffId: teleA.id,
          body: { lastContactedAt: new Date().toISOString() },
        }),
        { params: Promise.resolve({ id: targetId }) }
      );
      assert.equal(followUpOther.status, 403);
    }

    // Own follow-up for TELECALLER succeeds
    const teleOwnFollowUp = await enquiryFollowUpRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqTele.id}/follow-up`, {
        method: 'POST',
        role: 'TELECALLER',
        staffId: teleA.id,
        body: { lastContactedAt: new Date().toISOString() },
      }),
      { params: Promise.resolve({ id: enqTele.id }) }
    );
    assert.equal(teleOwnFollowUp.status, 200);
  });

  await runTest('S1-ENQ-04: Enquiry assignment blocked for reps/TELECALLER and validates real enabled staff', async () => {
    // SALES_EXECUTIVE, SALES, TELECALLER cannot assign
    for (const actor of [
      { role: 'SALES_EXECUTIVE', staffId: execA.id, enqId: enqA.id },
      { role: 'SALES', staffId: salesA.id, enqId: enqSales.id },
      { role: 'TELECALLER', staffId: teleA.id, enqId: enqTele.id },
    ]) {
      const assignRes = await enquiryAssignRoute.POST(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${actor.enqId}/assign`, {
          method: 'POST',
          role: actor.role,
          staffId: actor.staffId,
          body: { assignedTo: execB.id },
        }),
        { params: Promise.resolve({ id: actor.enqId }) }
      );
      assert.equal(assignRes.status, 403, `${actor.role} must be blocked from POST /assign`);

      const patchAssign = await enquiryDetailRoute.PATCH(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${actor.enqId}`, {
          method: 'PATCH',
          role: actor.role,
          staffId: actor.staffId,
          body: { assignedTo: execB.id },
        }),
        { params: Promise.resolve({ id: actor.enqId }) }
      );
      assert.equal(patchAssign.status, 403, `${actor.role} must be blocked from PATCH assignedTo`);
    }

    // SALES_MANAGER cannot assign to non-existent or disabled staff
    const fakeAssign = await enquiryAssignRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqUnassigned.id}/assign`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { assignedTo: 'non-existent-staff-id' },
      }),
      { params: Promise.resolve({ id: enqUnassigned.id }) }
    );
    assert.equal(fakeAssign.status, 400);

    const disabledAssign = await enquiryAssignRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqUnassigned.id}/assign`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { assignedTo: disabledStaff.id },
      }),
      { params: Promise.resolve({ id: enqUnassigned.id }) }
    );
    assert.equal(disabledAssign.status, 400);

    // SALES_MANAGER assigns to enabled execA -> stores canonical staff.name
    const okAssign = await enquiryAssignRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqUnassigned.id}/assign`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { assignedTo: execA.id },
      }),
      { params: Promise.resolve({ id: enqUnassigned.id }) }
    );
    assert.equal(okAssign.status, 200);
    const okJson = await okAssign.json();
    assert.equal(okJson.data.assignedTo, execA.id);
    assert.equal(okJson.data.assignedToName, 'Arjun Exec A');

    // Revert unassigned back to null for subsequent dashboard/site-visit checks
    const unassignRes = await enquiryAssignRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqUnassigned.id}/assign`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { assignedTo: null },
      }),
      { params: Promise.resolve({ id: enqUnassigned.id }) }
    );
    assert.equal(unassignRes.status, 200);
    assert.equal((await unassignRes.json()).data.assignedTo, null);
  });

  await runTest('S1-INTENT-01: Scoped intent route enforces ownership, TELECALLER masking, and blocks non-CRM roles', async () => {
    const teleOwn = await enquiryIntentRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqTele.id}/intent`, {
        role: 'TELECALLER',
        staffId: teleA.id,
      }),
      { params: Promise.resolve({ id: enqTele.id }) }
    );
    assert.equal(
      teleOwn.status,
      200,
      `Expected 200 from intent route, got ${teleOwn.status}: ${await teleOwn.clone().text()}`
    );
    assert.equal(teleOwn.headers.get('Cache-Control'), 'no-store');
    const teleJson = await teleOwn.json();
    assert.equal(teleJson.data.scope, 'MASKED_TELECALLER_SUMMARY');
    assert.equal(teleJson.data.piiIncluded, false);
    assert.equal(teleJson.data.exactLocationIncluded, false);
    assert.equal(teleJson.data.fullTimelineIncluded, false);

    // TELECALLER blocked from other rep's or unassigned intent
    for (const forbiddenId of [enqA.id, enqUnassigned.id]) {
      const r = await enquiryIntentRoute.GET(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${forbiddenId}/intent`, {
          role: 'TELECALLER',
          staffId: teleA.id,
        }),
        { params: Promise.resolve({ id: forbiddenId }) }
      );
      assert.equal(r.status, 403);
    }

    // ANALYST, CONTENT_MANAGER, PROPERTY_MANAGER blocked
    for (const nonCrmRole of ['ANALYST', 'CONTENT_MANAGER', 'PROPERTY_MANAGER']) {
      const r = await enquiryIntentRoute.GET(
        makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqA.id}/intent`, {
          role: nonCrmRole,
          staffId: `staff-${nonCrmRole.toLowerCase()}`,
        }),
        { params: Promise.resolve({ id: enqA.id }) }
      );
      assert.equal(r.status, 403);
    }

    // Assigned SALES_EXECUTIVE gets FULL_INTENT_SUMMARY without raw GPS/full timeline
    const execOwn = await enquiryIntentRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/enquiries/${enqA.id}/intent`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: enqA.id }) }
    );
    assert.equal(execOwn.status, 200);
    const execJson = await execOwn.json();
    assert.equal(execJson.data.scope, 'FULL_INTENT_SUMMARY');
    assert.equal(execJson.data.exactLocationIncluded, false);
    assert.equal(execJson.data.fullTimelineIncluded, false);
  });

  // ---------------------------------------------------------------------------
  // 3. Site Visit Scoping, Assignee Validation & Filtered Count Parity
  // ---------------------------------------------------------------------------
  const svListRoute = await import('../app/api/admin/site-visits/route');
  const svDetailRoute = await import('../app/api/admin/site-visits/[id]/route');
  const svStatusRoute = await import('../app/api/admin/site-visits/[id]/status/route');
  const svAssignRoute = await import('../app/api/admin/site-visits/[id]/assign/route');

  await runTest('S1-SV-01: Site Visits block TELECALLER, enforce ownership for SALES/SALES_EXECUTIVE, and validate assignee', async () => {
    const teleSv = await svListRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/site-visits', {
        role: 'TELECALLER',
        staffId: teleA.id,
      })
    );
    assert.equal(teleSv.status, 403, 'TELECALLER lacks enquiry.manageSiteVisit');

    // Exec A sees only svA
    const execList = await svListRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/site-visits', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execList.status, 200);
    const execListJson = await execList.json();
    assert.equal(execListJson.total, 1);
    assert.equal(execListJson.items[0].id, svA.id);

    // Spoofing another rep rejected
    const spoofSv = await svListRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/site-visits?assignedTo=${execB.id}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(spoofSv.status, 403);

    // Non-owned site visit detail & status blocked
    for (const forbiddenSv of [svB.id, svUnassigned.id]) {
      const g = await svDetailRoute.GET(
        makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${forbiddenSv}`, {
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
        }),
        { params: Promise.resolve({ id: forbiddenSv }) }
      );
      assert.equal(g.status, 403);

      const p = await svStatusRoute.PATCH(
        makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${forbiddenSv}/status`, {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { status: 'CONFIRMED' },
        }),
        { params: Promise.resolve({ id: forbiddenSv }) }
      );
      assert.equal(p.status, 403);
    }

    // Own site visit status succeeds
    const ownStatus = await svStatusRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${svA.id}/status`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { status: 'CONFIRMED', internalNote: 'Confirmed with buyer' },
      }),
      { params: Promise.resolve({ id: svA.id }) }
    );
    assert.equal(ownStatus.status, 200);

    // Assign requires enquiry.assign & real active staff
    const repAssign = await svAssignRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${svA.id}/assign`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { staffId: execB.id },
      }),
      { params: Promise.resolve({ id: svA.id }) }
    );
    assert.equal(repAssign.status, 403);

    const mgrBadAssign = await svAssignRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${svUnassigned.id}/assign`, {
        method: 'PATCH',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { staffId: disabledStaff.id },
      }),
      { params: Promise.resolve({ id: svUnassigned.id }) }
    );
    assert.equal(mgrBadAssign.status, 400);

    const mgrOkAssign = await svAssignRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/site-visits/${svUnassigned.id}/assign`, {
        method: 'PATCH',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { staffId: execA.id },
      }),
      { params: Promise.resolve({ id: svUnassigned.id }) }
    );
    assert.equal(mgrOkAssign.status, 200);
    const mgrSvJson = await mgrOkAssign.json();
    assert.equal(mgrSvJson.assignedTo, execA.id);
    assert.equal(mgrSvJson.assignedToName, 'Arjun Exec A');
  });

  await runTest('S1-SV-02: SiteVisitRepositoryPostgres listAdmin uses filtered count(*) query instead of rows.length fallback', async () => {
    let whereCallsOnCount = 0;
    let queryCount = 0;
    const mockDb: any = {
      select: (fields?: any) => {
        queryCount++;
        const isCount = Boolean(fields && 'count' in fields);
        const chain: any = {
          from: () => chain,
          $dynamic: () => chain,
          where: (clause: any) => {
            if (isCount && clause !== undefined) whereCallsOnCount++;
            return chain;
          },
          orderBy: () => chain,
          limit: () => chain,
          offset: async () => (isCount ? [{ count: 14 }] : []),
          then: (resolve: any) => resolve(isCount ? [{ count: 14 }] : []),
        };
        return chain;
      },
    };
    const pgRepo = new SiteVisitRepositoryPostgres(() => mockDb);
    const res = await pgRepo.listAdmin({ assignedTo: execA.id, limit: 5, offset: 0 });
    assert.equal(queryCount, 2, 'Expected separate rows query and count(*) query');
    assert.equal(whereCallsOnCount, 1, 'count(*) query must apply the exact same whereClause');
    assert.equal(res.total, 14, 'total must come from filtered count(*) even when current page rows are 0 or < total');
  });

  // ---------------------------------------------------------------------------
  // 4. Staff Directory Minimization, Dashboard Scoping & CSP Header
  // ---------------------------------------------------------------------------
  const staffRoute = await import('../app/api/admin/staff/route');
  const dashboardRoute = await import('../app/api/admin/dashboard/route');

  await runTest('S1-STAFF-01: GET /api/admin/staff allows minimized active directory for SALES_MANAGER, blocks reps', async () => {
    const execStaff = await staffRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/staff', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execStaff.status, 403);

    const mgrStaff = await staffRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/staff?enabled=false', {
        role: 'SALES_MANAGER',
        staffId: manager1.id,
      })
    );
    assert.equal(mgrStaff.status, 200);
    const json = await mgrStaff.json();
    assert.ok(json.data.length >= 5);
    for (const item of json.data) {
      assert.equal(item.enabled, true, 'Disabled accounts must be excluded even if enabled=false passed');
      assert.equal('email' in item, false, 'Minimized staff response must not leak email PII');
      assert.ok(item.id && item.name && item.role);
    }
  });

  await runTest('S1-DASH-01: GET /api/admin/dashboard scopes enquiriesTotal & recentEnquiries per role', async () => {
    const execDash = await dashboardRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/dashboard', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execDash.status, 200);
    const execJson = await execDash.json();
    assert.equal(execJson.metrics.enquiriesTotal, 1);
    assert.equal(execJson.recentEnquiries.length, 1);
    assert.equal(execJson.recentEnquiries[0].id, enqA.id);

    const analystDash = await dashboardRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/dashboard', {
        role: 'ANALYST',
        staffId: 'analyst-1',
      })
    );
    assert.equal(analystDash.status, 200);
    const analystJson = await analystDash.json();
    assert.equal(analystJson.metrics.enquiriesTotal, 0);
    assert.equal(analystJson.recentEnquiries.length, 0);
  });

  await runTest('S1-CSP-01: next.config.mjs defines non-production Content-Security-Policy-Report-Only header', async () => {
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevGhRuntime = process.env.GH_RUNTIME_ENV;
    try {
      delete process.env.VERCEL_ENV;
      delete process.env.GH_RUNTIME_ENV;
      const nextConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'next.config.mjs'), 'utf8');
      assert.ok(nextConfigSrc.includes('Content-Security-Policy-Report-Only'));
      const mod = await import('../next.config.mjs');
      const config: any = typeof mod.default === 'function' ? (mod.default as any)('phase-development-server') : mod.default;
      const headersList = await config.headers();
      const catchAll = headersList.find((h: any) => h.source === '/(.*)');
      assert.ok(catchAll, 'Expected catch-all security header rule');
      const cspHeader = catchAll.headers.find(
        (h: any) => h.key === 'Content-Security-Policy-Report-Only'
      );
      assert.ok(cspHeader, 'Expected Content-Security-Policy-Report-Only in non-production headers()');
      assert.ok(cspHeader.value.includes('basemaps.cartocdn.com'));
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevGhRuntime === undefined) delete process.env.GH_RUNTIME_ENV;
      else process.env.GH_RUNTIME_ENV = prevGhRuntime;
    }
  });

  console.log(`\nStage 1 Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Stage 1 suite crashed:', err);
  process.exit(1);
});
