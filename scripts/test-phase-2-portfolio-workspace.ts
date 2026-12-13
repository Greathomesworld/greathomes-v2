/**
 * Great Homes V2 — Property Portfolio Engine — Phase 2 Verification Suite
 *
 * Covers:
 *  - Step A: Auth context staffId exposure & sourceEnquiryId ownership enforcement
 *  - Step B: Scoped metrics, client search + customerId + portfolioCount + staff names,
 *            workspace & per-portfolio history without audit.read, version snapshot inspector,
 *            and /api/admin/staff safe display-name listing for portfolio.manageAll
 *  - Lifecycle: Archive, restore, draft-only delete, executive reassignment, RBAC rejections
 *  - Live Preview Postgres parity for Phase 2 repository queries (strictly PREVIEW_DATABASE_URL, full cleanup)
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { NextRequest } from 'next/server';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { eq, inArray } from 'drizzle-orm';

for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'phase2-portfolio-customer-secret-min-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'phase2-portfolio-staff-secret-min-32-chars';
const TEST_RUNNER_SECRET = 'phase2-portfolio-runner-shared-secret-32-chars';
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
    role?: string;
    staffId?: string;
    body?: unknown;
    cookie?: string;
  }
): NextRequest {
  const headers: Record<string, string> = {};
  if (options.role) {
    headers['x-staff-test-token'] = TEST_RUNNER_SECRET;
    headers['x-staff-role'] = options.role;
    headers['x-staff-user'] = options.staffId || 'staff-default';
    headers['x-staff-email'] = `${options.staffId || 'staff-default'}@greathomes.test`;
  }
  if (options.cookie) {
    headers['cookie'] = options.cookie;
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
  console.log('=== Property Portfolio Engine — Phase 2 Workspace & Client Management Verification ===\n');

  const { hasCapability } = await import('../src/domain/auth/capabilityModel');
  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { hashStaffPassword } = await import('../src/domain/auth/password');
  const { enableTestMemoryRateLimit } = await import('../src/lib/rateLimit');
  const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository');
  const { customerRepository } = await import('../src/domain/customer/repositories');
  const { createCustomerToken } = await import('../src/domain/customer/customerAuth');
  const {
    enablePortfolioTestMemoryPersistence,
    portfolioRepository,
    resetPortfolioMemoryStore,
  } = await import('../src/domain/portfolios/repositories/portfolioRepository');
  const { auditService } = await import('../src/domain/audit/auditService');

  const { GET: authGet, POST: authPost } = await import('../app/api/admin/auth/route');
  const { GET: staffGet } = await import('../app/api/admin/staff/route');
  const { GET: listClientsRoute, POST: createClientRoute } = await import(
    '../app/api/admin/portfolios/clients/route'
  );
  const { PATCH: patchClientRoute } = await import(
    '../app/api/admin/portfolios/clients/[clientId]/route'
  );
  const { GET: listPortfoliosRoute, POST: createPortfolioRoute } = await import(
    '../app/api/admin/portfolios/route'
  );
  const {
    GET: getPortfolioRoute,
    PATCH: patchPortfolioRoute,
    DELETE: deletePortfolioRoute,
  } = await import('../app/api/admin/portfolios/[id]/route');
  const { GET: getMetricsRoute } = await import('../app/api/admin/portfolios/metrics/route');
  const { GET: getWorkspaceHistoryRoute } = await import('../app/api/admin/portfolios/history/route');
  const { GET: getPortfolioHistoryRoute } = await import(
    '../app/api/admin/portfolios/[id]/history/route'
  );
  const { GET: getVersionDetailRoute } = await import(
    '../app/api/admin/portfolios/[id]/versions/[versionId]/route'
  );

  enableTestMemoryRateLimit(true);
  enablePortfolioTestMemoryPersistence(true);
  resetPortfolioMemoryStore();
  enquiryRepository.enableTestMemoryPersistence(true);
  enquiryRepository.clearMemoryForTesting();

  const passwordHash = await hashStaffPassword('StrongPortfolioPass123!');

  const execA = await staffRepository.create({
    id: 'p2-exec-a',
    email: 'p2.exec.a@greathomes.test',
    name: 'Aarav Executive',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    passwordHash,
    sessionVersion: 0,
  });
  const execB = await staffRepository.create({
    id: 'p2-exec-b',
    email: 'p2.exec.b@greathomes.test',
    name: 'Meera Executive',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    passwordHash,
    sessionVersion: 0,
  });
  const mgr1 = await staffRepository.create({
    id: 'p2-mgr-1',
    email: 'p2.mgr.1@greathomes.test',
    name: 'Rhea Manager',
    role: 'SALES_MANAGER',
    enabled: true,
    passwordHash,
    sessionVersion: 0,
  });

  const enqOwnedByB = await enquiryRepository.create({
    contextType: 'PROJECT',
    buyerName: 'Secret Buyer B',
    buyerPhone: '+919876500002',
    buyerEmail: 'secret.b@example.com',
    preferredContact: 'PHONE',
    requestSiteVisit: false,
    assignedTo: execB.id,
    assignedToName: execB.name,
  });
  const enqOwnedByA = await enquiryRepository.create({
    contextType: 'PROJECT',
    buyerName: 'Buyer A',
    buyerPhone: '+919876500001',
    buyerEmail: 'buyer.a@example.com',
    preferredContact: 'PHONE',
    requestSiteVisit: false,
    assignedTo: execA.id,
    assignedToName: execA.name,
  });

  await customerRepository.create({
    id: 'cust-alpha-001',
    name: 'Buyer Alpha',
    email: 'buyer.a.portfolio@example.com',
    phone: '+919830011111',
    status: 'ACTIVE',
  });
  await customerRepository.create({
    id: 'cust-beta-002',
    name: 'Buyer Beta',
    email: 'buyer.b.portfolio@example.com',
    phone: '+919830022222',
    status: 'ACTIVE',
  });

  await runTest('P2-STEP-A-1: GET & POST /api/admin/auth expose server-derived staffId in context', async () => {
    const loginRes = await authPost(
      new NextRequest('http://localhost:3000/api/admin/auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'login',
          email: execA.email,
          password: 'StrongPortfolioPass123!',
        }),
      })
    );
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.context.staffId, execA.id);
    assert.equal(loginJson.context.role, 'SALES_EXECUTIVE');

    const getRes = await authGet(
      makeStaffRequest('http://localhost:3000/api/admin/auth', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.context.staffId, execA.id);
  });

  let clientAId = '';
  let clientBId = '';
  let portfolioAId = '';
  let portfolioBId = '';
  let versionAId = '';
  let versionBId = '';

  await runTest('P2-STEP-A-2: Executive cannot link another executive sourceEnquiryId on client create or update', async () => {
    const forbiddenCreate = await createClientRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          fullName: 'Probe Client',
          transactionIntent: 'BUY',
          sourceEnquiryId: enqOwnedByB.id,
        },
      })
    );
    assert.equal(forbiddenCreate.status, 403);
    const errJson = await forbiddenCreate.json();
    assert.equal(JSON.stringify(errJson).includes('Secret Buyer B'), false);
    assert.equal(JSON.stringify(errJson).includes(execB.id), false);

    const okCreate = await createClientRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          customerId: 'cust-alpha-001',
          fullName: 'Buyer A Portfolio Client',
          phone: '+919830011111',
          whatsappNumber: '+919830099999',
          email: 'buyer.a.portfolio@example.com',
          city: 'Kolkata',
          requirementSummary: 'South Kolkata gated 3 BHK near Ballygunge',
          transactionIntent: 'BUY',
          sourceEnquiryId: enqOwnedByA.id,
        },
      })
    );
    assert.equal(okCreate.status, 201);
    const createdClient = (await okCreate.json()).data;
    clientAId = createdClient.id;
    assert.equal(createdClient.assignedStaffName, execA.name);
    assert.equal(createdClient.createdByStaffName, execA.name);

    const forbiddenPatch = await patchClientRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/clients/${clientAId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { sourceEnquiryId: enqOwnedByB.id },
      }),
      { params: Promise.resolve({ clientId: clientAId }) }
    );
    assert.equal(forbiddenPatch.status, 403);

    const createClientB = await createClientRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
        body: {
          customerId: 'cust-beta-002',
          fullName: 'Buyer B Private Client',
          phone: '+919830022222',
          city: 'New Town',
          requirementSummary: 'Action Area II 4 BHK duplex',
          transactionIntent: 'INVEST',
        },
      })
    );
    assert.equal(createClientB.status, 201);
    clientBId = (await createClientB.json()).data.id;
  });

  await runTest('P2-STEP-B-1: Client search across city/requirementSummary/whatsapp, customerId filter, portfolioCount & safe staff names', async () => {
    // Seed portfolio for Client A and Client B
    const createPfA = await createPortfolioRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          clientId: clientAId,
          title: 'Ballygunge Heritage Shortlist',
          subtitle: 'Curated residences',
          advisorIntroNote: 'Top picks for Anirban',
          showComparisonMatrix: true,
        },
      })
    );
    assert.equal(createPfA.status, 201);
    const pfA = (await createPfA.json()).data;
    portfolioAId = pfA.id;
    assert.equal(pfA.ownerStaffName, execA.name);
    assert.equal(pfA.assignedStaffName, execA.name);

    const createPfB = await createPortfolioRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
        body: {
          clientId: clientBId,
          title: 'New Town Duplex Portfolio',
        },
      })
    );
    assert.equal(createPfB.status, 201);
    portfolioBId = (await createPfB.json()).data.id;

    // Search by requirementSummary + city + customerId
    const bySummary = await listClientsRoute(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/clients?search=Ballygunge',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal(bySummary.status, 200);
    const summaryJson = await bySummary.json();
    assert.equal(summaryJson.data.length, 1);
    assert.equal(summaryJson.data[0].id, clientAId);
    assert.equal(summaryJson.data[0].portfolioCount, 1);
    assert.equal(summaryJson.data[0].assignedStaffName, execA.name);
    assert.equal(JSON.stringify(summaryJson).includes(execA.email), false);

    const byCustomer = await listClientsRoute(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/clients?customerId=cust-alpha-001',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal(byCustomer.status, 200);
    assert.equal((await byCustomer.json()).data.length, 1);

    // Exec A must NOT see Exec B's client via customerId probe
    const probeB = await listClientsRoute(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/clients?customerId=cust-beta-002',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal(probeB.status, 200);
    assert.equal((await probeB.json()).data.length, 0);
  });

  await runTest('P2-STEP-B-2: Metrics endpoint enforces role access & scoped counts', async () => {
    const execMetricsRes = await getMetricsRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/metrics', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execMetricsRes.status, 200);
    const execMetrics = (await execMetricsRes.json()).data;
    assert.equal(execMetrics.totalPortfolios, 1);
    assert.equal(execMetrics.draftCount, 1);
    assert.equal(execMetrics.activeClientCount, 1);

    // Manager sees both Exec A & Exec B portfolios (2 total)
    const mgrMetricsRes = await getMetricsRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/metrics', {
        role: 'SALES_MANAGER',
        staffId: mgr1.id,
      })
    );
    assert.equal(mgrMetricsRes.status, 200);
    const mgrMetrics = (await mgrMetricsRes.json()).data;
    assert.equal(mgrMetrics.totalPortfolios, 2);
    assert.equal(mgrMetrics.activeClientCount, 2);

    // Non-sales roles & customers blocked
    for (const blockedRole of ['VERIFICATION_EXECUTIVE', 'CONTENT_MANAGER', 'PROPERTY_MANAGER', 'ANALYST']) {
      const denied = await getMetricsRoute(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios/metrics', {
          role: blockedRole,
          staffId: 'blocked-staff',
        })
      );
      assert.equal(denied.status, 403);
    }

    const custToken = createCustomerToken('cust-alpha-001');
    const unauth = await getMetricsRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/metrics', {
        cookie: `gh_customer_token=${custToken}`,
      })
    );
    assert.equal(unauth.status, 401);
  });

  await runTest('P2-STEP-B-3: History & Version Inspector work without audit.read, isolate reps, and strip sensitive fields', async () => {
    assert.equal(hasCapability('SALES_EXECUTIVE', 'audit.read'), false);

    // Prepare version snapshots & sharing events for A and B to test history & inspector
    const verA = await portfolioRepository.createPreparedVersion({
      portfolioId: portfolioAId,
      portfolioHeaderSnapshot: {
        portfolioId: portfolioAId,
        portfolioCode: 'GH-PF-TEST-A',
        title: 'Ballygunge Heritage Shortlist',
        subtitle: 'Curated residences',
        advisorIntroNote: null,
        clientName: 'Buyer A Portfolio Client',
        clientCity: 'Kolkata',
        clientTransactionIntent: 'BUY',
        clientRequirementSummary: 'South Kolkata 3 BHK',
        clientBudgetMin: 9000000,
        clientBudgetMax: 15000000,
        advisorName: execA.name,
        advisorRole: 'SALES_EXECUTIVE',
        advisorPhone: null,
        advisorWhatsapp: null,
        advisorEmail: null,
        showComparisonMatrix: true,
        generatedAtIso: new Date().toISOString(),
      },
      comparisonMatrixSnapshot: [],
      shareExpiryDays: 30,
      brochureAccessExpiryDays: 30,
      generatedByStaffId: execA.id,
      items: [
        {
          portfolioItemId: null,
          itemType: 'PROJECT',
          projectId: '00000000-0000-4000-8000-000000000101',
          resaleListingId: null,
          rentalListingId: null,
          projectConfigurationId: null,
          sortOrder: 0,
          advisorRecommended: true,
          advisorNotes: 'Best east-facing unit',
          includeBrochureLink: true,
          displayedPriceLabel: '₹1.25 Cr',
          displayedPriceAmount: 12500000,
          isPriceOverride: false,
          priceOverrideNote: null,
          canonicalPublicUrl: '/projects/ballygunge-heritage',
          snapshotData: {
            itemType: 'PROJECT',
            sourceId: '00000000-0000-4000-8000-000000000101',
            title: 'Ballygunge Heritage',
            localityName: 'Ballygunge',
            cityName: 'Kolkata',
            reraVerified: true,
          },
        },
      ],
    });
    versionAId = verA.version.id;

    const verB = await portfolioRepository.createPreparedVersion({
      portfolioId: portfolioBId,
      portfolioHeaderSnapshot: {
        portfolioId: portfolioBId,
        portfolioCode: 'GH-PF-TEST-B',
        title: 'New Town Duplex Portfolio',
        subtitle: null,
        advisorIntroNote: null,
        clientName: 'Buyer B Private Client',
        clientCity: 'New Town',
        clientTransactionIntent: 'INVEST',
        clientRequirementSummary: null,
        clientBudgetMin: null,
        clientBudgetMax: null,
        advisorName: execB.name,
        advisorRole: 'SALES_EXECUTIVE',
        advisorPhone: null,
        advisorWhatsapp: null,
        advisorEmail: null,
        showComparisonMatrix: true,
        generatedAtIso: new Date().toISOString(),
      },
      comparisonMatrixSnapshot: [],
      shareExpiryDays: 30,
      brochureAccessExpiryDays: 30,
      generatedByStaffId: execB.id,
      items: [
        {
          portfolioItemId: null,
          itemType: 'PROJECT',
          projectId: '00000000-0000-4000-8000-000000000102',
          resaleListingId: null,
          rentalListingId: null,
          projectConfigurationId: null,
          sortOrder: 0,
          advisorRecommended: false,
          advisorNotes: null,
          includeBrochureLink: false,
          displayedPriceLabel: '₹2.10 Cr',
          displayedPriceAmount: 21000000,
          isPriceOverride: false,
          priceOverrideNote: null,
          canonicalPublicUrl: '/projects/new-town-duplex',
          snapshotData: {
            itemType: 'PROJECT',
            sourceId: '00000000-0000-4000-8000-000000000102',
            title: 'New Town Duplex',
            localityName: 'New Town',
            cityName: 'Kolkata',
            reraVerified: true,
          },
        },
      ],
    });
    versionBId = verB.version.id;

    // Record raw audit entry containing IP/UA/sensitive fields to ensure sanitizer never leaks them
    await auditService.record(
      new NextRequest('http://localhost:3000/api/admin/portfolios', {
        headers: {
          'x-forwarded-for': '203.0.113.77',
          'user-agent': 'SuperSecretInternalScanner/9.9',
        },
      }),
      { id: execA.id, role: 'SALES_EXECUTIVE' },
      {
        action: 'PORTFOLIO_VERSION_PREPARED',
        resourceType: 'PORTFOLIO_VERSION',
        resourceId: versionAId,
        resourceLabel: 'GH-PF-TEST-A v1',
        after: {
          portfolioId: portfolioAId,
          versionNumber: 1,
          itemCount: 1,
          shareTokenHash: 'deadbeef-secret-hash',
        },
        success: true,
      }
    );

    const historyARes = await getWorkspaceHistoryRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/history', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(historyARes.status, 200);
    const historyAJson = await historyARes.json();
    const rawStr = JSON.stringify(historyAJson);

    // Must not expose IP, User-Agent, shareTokenHash, staff emails, or Exec B's portfolio
    assert.equal(rawStr.includes('203.0.113.77'), false);
    assert.equal(rawStr.includes('SuperSecretInternalScanner'), false);
    assert.equal(rawStr.includes('deadbeef-secret-hash'), false);
    assert.equal(rawStr.includes(execA.email), false);
    assert.equal(rawStr.includes(portfolioBId), false);
    assert.equal(rawStr.includes('Buyer B Private Client'), false);
    assert.equal(
      historyAJson.data.some((e: any) => e.category === 'VERSION' && e.versionId === versionAId),
      true
    );

    // Invalid category returns 400
    const badCat = await getWorkspaceHistoryRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/history?category=INVALID', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(badCat.status, 400);

    // Cross-executive portfolio history & version detail access -> 403
    const crossHistory = await getPortfolioHistoryRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioBId}/history`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: portfolioBId }) }
    );
    assert.equal(crossHistory.status, 403);

    const crossVersion = await getVersionDetailRoute(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioBId}/versions/${versionBId}`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      ),
      { params: Promise.resolve({ id: portfolioBId, versionId: versionBId }) }
    );
    assert.equal(crossVersion.status, 403);

    // Owner CAN inspect own version snapshot
    const ownVersion = await getVersionDetailRoute(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/versions/${versionAId}`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      ),
      { params: Promise.resolve({ id: portfolioAId, versionId: versionAId }) }
    );
    assert.equal(ownVersion.status, 200);
    const verDto = (await ownVersion.json()).data;
    assert.equal(verDto.versionNumber, 1);
    assert.equal(verDto.generatedByStaffName, execA.name);
    assert.equal(verDto.items.length, 1);
    assert.equal(verDto.items[0].displayedPriceLabel, '₹1.25 Cr');

    // Nonexistent version -> 404
    const missingVersion = await getVersionDetailRoute(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/versions/00000000-0000-4000-8000-000000000999`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      ),
      {
        params: Promise.resolve({
          id: portfolioAId,
          versionId: '00000000-0000-4000-8000-000000000999',
        }),
      }
    );
    assert.equal(missingVersion.status, 404);
  });

  await runTest('P2-STEP-B-4: /api/admin/staff grants portfolio.manageAll minimal staff directory without emails', async () => {
    const mgrStaffRes = await staffGet(
      makeStaffRequest('http://localhost:3000/api/admin/staff', {
        role: 'SALES_MANAGER',
        staffId: mgr1.id,
      })
    );
    assert.equal(mgrStaffRes.status, 200);
    const mgrStaffJson = await mgrStaffRes.json();
    assert.equal(Array.isArray(mgrStaffJson.data), true);
    assert.equal(mgrStaffJson.data.some((s: any) => s.id === execA.id && s.name === execA.name), true);
    assert.equal(JSON.stringify(mgrStaffJson).includes(execA.email), false);

    const execDenied = await staffGet(
      makeStaffRequest('http://localhost:3000/api/admin/staff', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(execDenied.status, 403);
  });

  await runTest('P2-LIFECYCLE-1: Archive, restore, draft-only delete, and executive reassignment guards', async () => {
    // Versioned portfolio A cannot be deleted -> 409
    const delVersioned = await deletePortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'DELETE',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(delVersioned.status, 409);

    // Exec A cannot reassign portfolio to Exec B -> 403
    const forbiddenReassign = await patchPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { assignedStaffId: execB.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(forbiddenReassign.status, 403);

    // Manager CAN reassign portfolio B to Exec A
    const mgrReassign = await patchPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioBId}`, {
        method: 'PATCH',
        role: 'SALES_MANAGER',
        staffId: mgr1.id,
        body: { assignedStaffId: execA.id },
      }),
      { params: Promise.resolve({ id: portfolioBId }) }
    );
    assert.equal(mgrReassign.status, 200);
    assert.equal((await mgrReassign.json()).data.assignedStaffId, execA.id);

    // Create disposable draft -> archive -> reject edit while archived -> restore -> delete draft
    const draftRes = await createPortfolioRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          clientId: clientAId,
          title: 'Disposable Lifecycle Draft',
        },
      })
    );
    assert.equal(draftRes.status, 201);
    const draftId = (await draftRes.json()).data.id;

    const archiveRes = await patchPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${draftId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { status: 'ARCHIVED' },
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    assert.equal(archiveRes.status, 200);
    assert.equal((await archiveRes.json()).data.status, 'ARCHIVED');

    // Archived edit blocked -> 409
    const blockedEdit = await patchPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${draftId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { title: 'Should Fail While Archived' },
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    assert.equal(blockedEdit.status, 409);

    // Restore to DRAFT
    const restoreRes = await patchPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${draftId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { status: 'DRAFT' },
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    assert.equal(restoreRes.status, 200);
    assert.equal((await restoreRes.json()).data.status, 'DRAFT');

    // Delete clean draft (0 versions)
    const delRes = await deletePortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${draftId}`, {
        method: 'DELETE',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    assert.equal(delRes.status, 200);

    const afterDelGet = await getPortfolioRoute(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${draftId}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    assert.equal(afterDelGet.status, 404);

    // Confirm listPortfolios honors status filter
    const listArchived = await listPortfoliosRoute(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios?status=ARCHIVED', {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      })
    );
    assert.equal(listArchived.status, 200);
    assert.equal((await listArchived.json()).data.length, 0);
  });

  // Live Preview Neon PostgreSQL parity test for Phase 2 queries
  const previewUrl = (process.env.PREVIEW_DATABASE_URL || '').trim();
  if (previewUrl) {
    await runTest('P2-PG-PREVIEW: Live Preview Postgres Phase 2 metrics, client filters, counts & sanitized audit summaries (zero leftovers)', async () => {
      const { isProductionComputeHost } = await import('../src/db/client');
      assert.equal(
        isProductionComputeHost(previewUrl),
        false,
        'SAFETY GUARD: PREVIEW_DATABASE_URL must never point to a Production Neon compute host!'
      );

      let sslUrl = previewUrl;
      if (sslUrl.includes('sslmode=') && !sslUrl.includes('uselibpqcompat=') && !sslUrl.includes('sslmode=verify-full')) {
        sslUrl = sslUrl.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
      }

      const pgSchema = await import('../src/db/schema');
      const { PortfolioRepositoryPostgres } = await import(
        '../src/infrastructure/repositories/postgres/portfolioRepositoryPostgres'
      );

      const pool = new Pool({ connectionString: sslUrl, max: 8 });
      const previewDb = drizzle(pool, { schema: pgSchema });
      const pgRepo = new PortfolioRepositoryPostgres(() => previewDb as any);

      const suffix = crypto.randomBytes(4).toString('hex');
      const tempStaffId = `p2-pg-staff-${suffix}`;
      const tempCustomerId = `p2-cust-${suffix}`;
      const createdClientIds: string[] = [];
      const createdPortfolioIds: string[] = [];

      const prevProvider = process.env.PERSISTENCE_PROVIDER;
      process.env.PERSISTENCE_PROVIDER = 'postgres';

      try {
        await previewDb.insert(pgSchema.staffUsers).values({
          id: tempStaffId,
          email: `${tempStaffId}@test.local`,
          name: 'Phase 2 PG Tester',
          role: 'SALES_EXECUTIVE',
          enabled: true,
        } as any);

        await previewDb.insert(pgSchema.customers).values({
          id: tempCustomerId,
          name: `Phase 2 PG Customer ${suffix}`,
          status: 'ACTIVE',
        } as any);

        const client = await pgRepo.createClient({
          customerId: tempCustomerId,
          fullName: `Phase 2 PG Client ${suffix}`,
          city: `Salt Lake ${suffix}`,
          requirementSummary: `Luxury villa requirement ${suffix}`,
          transactionIntent: 'BUY',
          assignedStaffId: tempStaffId,
          createdByStaffId: tempStaffId,
        });
        createdClientIds.push(client.id);

        const pf = await pgRepo.createPortfolio({
          portfolioCode: `GH-PF-P2-${suffix.toUpperCase()}`,
          clientId: client.id,
          title: `Phase 2 PG Portfolio ${suffix}`,
          ownerStaffId: tempStaffId,
          assignedStaffId: tempStaffId,
          showComparisonMatrix: true,
          defaultShareExpiryDays: 30,
          defaultBrochureExpiryDays: 30,
        });
        createdPortfolioIds.push(pf.id);

        // Test customerId filter + city/requirementSummary search + portfolio count map
        const foundByCust = await pgRepo.listClients({
          scopedStaffId: tempStaffId,
          customerId: tempCustomerId,
          page: 1,
          limit: 10,
        });
        assert.equal(foundByCust.total, 1);
        assert.equal(foundByCust.items[0].id, client.id);

        const foundByReq = await pgRepo.listClients({
          scopedStaffId: tempStaffId,
          search: `Luxury villa requirement ${suffix}`,
          page: 1,
          limit: 10,
        });
        assert.equal(foundByReq.total, 1);

        const countsMap = await pgRepo.countPortfoliosByClientIds([client.id]);
        assert.equal(countsMap[client.id], 1);

        const metrics = await pgRepo.getPortfolioMetrics(tempStaffId);
        assert.equal(metrics.totalPortfolios, 1);
        assert.equal(metrics.draftCount, 1);
        assert.equal(metrics.activeClientCount, 1);

        const refs = await pgRepo.listAccessiblePortfolioRefs(tempStaffId);
        assert.equal(refs.some((r) => r.id === pf.id), true);

        const auditSummaries = await pgRepo.listPortfolioAuditSummaries({
          portfolioIds: [pf.id],
          clientIds: [client.id],
          limit: 20,
        });
        assert.equal(Array.isArray(auditSummaries), true);
      } finally {
        process.env.PERSISTENCE_PROVIDER = prevProvider;
        if (createdPortfolioIds.length > 0) {
          await previewDb
            .delete(pgSchema.propertyPortfolios)
            .where(inArray(pgSchema.propertyPortfolios.id, createdPortfolioIds));
        }
        if (createdClientIds.length > 0) {
          await previewDb
            .delete(pgSchema.portfolioClients)
            .where(inArray(pgSchema.portfolioClients.id, createdClientIds));
        }
        await previewDb.delete(pgSchema.customers).where(eq(pgSchema.customers.id, tempCustomerId));
        await previewDb.delete(pgSchema.staffUsers).where(eq(pgSchema.staffUsers.id, tempStaffId));
        await pool.end();
      }
    });
  } else {
    console.log('  SKIP  P2-PG-PREVIEW (PREVIEW_DATABASE_URL not present in shell environment)');
  }

  console.log(`\nPhase 2 Workspace Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Phase 2 suite crashed:', err);
  process.exit(1);
});
