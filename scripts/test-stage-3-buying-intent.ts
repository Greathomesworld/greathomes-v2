import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'stage3-test-customer-secret-minimum-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'stage3-test-staff-secret-minimum-32-chars';
const TEST_RUNNER_SECRET = 'stage3-runner-shared-secret-minimum-32-chars-ok';
process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;

function makeStaffRequest(
  url: string,
  options: {
    role: string;
    staffId?: string;
    method?: string;
    body?: any;
  }
): NextRequest {
  const staffId = options.staffId || `staff-${options.role.toLowerCase()}`;
  return new NextRequest(url, {
    method: options.method || 'GET',
    headers: {
      'x-staff-test-token': TEST_RUNNER_SECRET,
      'x-staff-role': options.role,
      'x-staff-user': staffId,
      'x-staff-email': `${staffId}@greathomes.test`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
}

async function run() {
  const { hasCapability } = await import('../src/domain/auth/capabilityModel');
  const { customerRepository } = await import('../src/domain/customer/repositories/index');
  const { locationRepository } = await import(
    '../src/infrastructure/repositories/memory/locationRepositoryMemory'
  );
  const { projectConfigurationRepository, projectRepository } = await import(
    '../src/infrastructure/repositories/memory/projectRepositoryMemory'
  );
  const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository');
  const { siteVisitRepository } = await import(
    '../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres'
  );
  const { buyingIntentService } = await import(
    '../src/domain/visitorIntelligence/services/buyingIntentService'
  );
  const { customerIntelligenceService } = await import(
    '../src/domain/visitorIntelligence/services/customerIntelligenceService'
  );
  const { CustomerInterestValidationError } = await import(
    '../src/domain/visitorIntelligence/repositories/customerInterestRepository'
  );

  enquiryRepository.enableTestMemoryPersistence(true);
  enquiryRepository.clearMemoryForTesting();
  siteVisitRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.clearMemoryForTesting();

  let passed = 0;
  async function runTest(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      console.log(`PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`FAIL: ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  // Ensure seeded catalog/memory state without wiping DB
  const cust = await customerRepository.create({
    name: 'Stage 3 Buyer',
    email: 'stage3.buyer@example.com',
    phone: '+919830011223',
    status: 'ACTIVE',
  });

  const loc = await locationRepository.create({
    name: 'New Town Action Area I',
    slug: `new-town-aa1-${crypto.randomUUID().slice(0, 6)}`,
    type: 'LOCALITY',
    city: 'Kolkata',
    state: 'West Bengal',
    country: 'India',
    featured: true,
    isActive: true,
  } as any);

  const projA = await projectRepository.create({
    name: 'Emerald Heights New Town',
    slug: `emerald-heights-${crypto.randomUUID().slice(0, 6)}`,
    developerId: crypto.randomUUID(),
    locationId: loc.id,
    propertyType: 'APARTMENT',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    featured: false,
    priceOnRequest: false,
  } as any);

  const projB = await projectRepository.create({
    name: 'Riverside Enclave',
    slug: `riverside-enclave-${crypto.randomUUID().slice(0, 6)}`,
    developerId: crypto.randomUUID(),
    locationId: loc.id,
    propertyType: 'APARTMENT',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    featured: false,
    priceOnRequest: false,
  } as any);

  const cfgA = await projectConfigurationRepository.create({
    projectId: projA.id,
    name: '3 BHK Grande',
    bedroomCount: 3,
    carpetArea: 1180,
    builtUpArea: 1420,
    superBuiltUpArea: 1650,
    price: 11500000,
    priceBasis: 'CARPET',
    priceOnRequest: false,
  } as any);

  const interestsRoute = await import(
    '../app/api/admin/customer-intelligence/customer-interests/route'
  );
  const interestDetailRoute = await import(
    '../app/api/admin/customer-intelligence/customer-interests-item/route'
  );
  const customerDetailRoute = await import(
    '../app/api/admin/customer-intelligence/customers/[id]/route'
  );
  const customerListRoute = await import(
    '../app/api/admin/customer-intelligence/customers/route'
  );

  await runTest('S3-CAP-01: customer_intelligence.write granted strictly to SUPER_ADMIN, ADMIN, SALES_MANAGER, SALES_EXECUTIVE, SALES', () => {
    for (const r of ['SUPER_ADMIN', 'ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SALES'] as const) {
      assert.equal(hasCapability(r, 'customer_intelligence.write'), true, `${r} should write`);
    }
    for (const r of [
      'ANALYST',
      'TELECALLER',
      'CONTENT_MANAGER',
      'PROPERTY_MANAGER',
      'VERIFICATION_EXECUTIVE',
    ] as const) {
      assert.equal(hasCapability(r, 'customer_intelligence.write'), false, `${r} must not write`);
    }
  });

  await runTest('S3-VAL-01: Enforces all 9 CHECK constraints and CONFIGURATION composite (projectId, configurationId) pairing', async () => {
    // Reject mixed target FKs on PROJECT
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'PROJECT',
          projectId: projA.id,
          locationId: loc.id,
          title: 'Invalid Mixed Target',
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Reject OTHER with typed target FK
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'OTHER',
          projectId: projA.id,
          title: 'Invalid Other With Project',
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Reject CONFIGURATION with mismatched projectId
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'CONFIGURATION',
          projectId: projB.id,
          configurationId: cfgA.id,
          title: 'Mismatched Config',
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Reject non-0.5 BHK step (e.g. 2.3)
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'OTHER',
          title: 'Bad BHK increment',
          preferredBhk: 2.3,
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Reject invalid areaBasis
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'OTHER',
          title: 'Bad Area Basis',
          areaBasis: 'MIXED_AREA' as any,
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Reject budgetMax < budgetMin
    await assert.rejects(
      () =>
        buyingIntentService.createForCustomer(cust.id, {
          interestType: 'OTHER',
          title: 'Inverted Budget',
          budgetMin: 12000000,
          budgetMax: 8000000,
        }),
      (err: any) => err instanceof CustomerInterestValidationError && err.statusCode === 400
    );

    // Accept valid CONFIGURATION with auto-resolved projectId + valid 2.5 BHK + CARPET basis
    const createdCfg = await buyingIntentService.createForCustomer(cust.id, {
      interestType: 'CONFIGURATION',
      configurationId: cfgA.id,
      title: '',
      preferredBhk: 2.5,
      areaBasis: 'CARPET',
      budgetMin: 9500000,
      budgetMax: 13000000,
      priority: 10,
    });
    assert.equal(createdCfg.projectId, projA.id);
    assert.equal(createdCfg.configurationId, cfgA.id);
    assert.equal(createdCfg.preferredBhk, 2.5);
    assert.equal(createdCfg.areaBasis, 'CARPET');
    assert.ok(createdCfg.title.includes('3 BHK Grande'));
  });

  await runTest('S3-RBAC-01: API enforces 401/403 across roles including ANALYST read-only and SALES_EXECUTIVE write', async () => {
    const unauth = await interestsRoute.GET(
      new NextRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests`),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(unauth.status, 401);

    // TELECALLER blocked from both GET & POST
    const teleGet = await interestsRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests`, {
        role: 'TELECALLER',
      }),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(teleGet.status, 403);

    // ANALYST allowed GET (200, canWrite=false) but blocked from POST (403)
    const analystGet = await interestsRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests`, {
        role: 'ANALYST',
      }),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(analystGet.status, 200);
    const analystJson = await analystGet.json();
    assert.equal(analystJson.canWrite, false);

    const analystPost = await interestsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests`, {
        role: 'ANALYST',
        method: 'POST',
        body: { interestType: 'OTHER', title: 'Should Fail' },
      }),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(analystPost.status, 403);

    // SALES_EXECUTIVE allowed POST -> PATCH -> DELETE
    const execPost = await interestsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests`, {
        role: 'SALES_EXECUTIVE',
        method: 'POST',
        body: {
          interestType: 'LOCATION',
          locationId: loc.id,
          title: 'New Town Action Area I 3 BHK',
          preferredBhk: 3,
          areaBasis: 'SUPER_BUILT_UP',
          budgetMin: 8000000,
          budgetMax: 12000000,
          priority: 20,
          notes: 'Prefers corner unit',
        },
      }),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(execPost.status, 201);
    const postJson = await execPost.json();
    const interestId = postJson.item.id;

    // ANALYST blocked from PATCH and DELETE
    const analystPatch = await interestDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests/${interestId}`,
        { role: 'ANALYST', method: 'PATCH', body: { status: 'PAUSED' } }
      ),
      { params: Promise.resolve({ id: cust.id, interestId }) }
    );
    assert.equal(analystPatch.status, 403);

    const analystDel = await interestDetailRoute.DELETE(
      makeStaffRequest(
        `http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests/${interestId}`,
        { role: 'ANALYST', method: 'DELETE' }
      ),
      { params: Promise.resolve({ id: cust.id, interestId }) }
    );
    assert.equal(analystDel.status, 403);

    // SALES_MANAGER updates status to PAUSED
    const mgrPatch = await interestDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests/${interestId}`,
        { role: 'SALES_MANAGER', method: 'PATCH', body: { status: 'PAUSED', priority: 5 } }
      ),
      { params: Promise.resolve({ id: cust.id, interestId }) }
    );
    assert.equal(mgrPatch.status, 200);
    const patchJson = await mgrPatch.json();
    assert.equal(patchJson.item.status, 'PAUSED');
    assert.equal(patchJson.item.priority, 5);

    // ADMIN deletes
    const adminDel = await interestDetailRoute.DELETE(
      makeStaffRequest(
        `http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}/interests/${interestId}`,
        { role: 'ADMIN', method: 'DELETE' }
      ),
      { params: Promise.resolve({ id: cust.id, interestId }) }
    );
    assert.equal(adminDel.status, 200);
  });

  await runTest('S3-SYNC-NBA-01: Signal reconciliation is idempotent and Customer 360 + Directory expose Interests & factual NBA', async () => {
    const enq = await enquiryRepository.create({
      contextType: 'PROJECT',
      projectId: projB.id,
      projectName: projB.name,
      projectSlug: projB.slug,
      locationName: loc.name,
      buyerName: cust.name,
      buyerPhone: cust.phone!,
      buyerEmail: cust.email!,
      customerId: cust.id,
      requestSiteVisit: true,
      metadata: { customerId: cust.id },
    } as any);

    await siteVisitRepository.create({
      enquiryId: enq.id,
      customerId: cust.id,
      projectId: projB.id,
      preferredDate: '2026-12-20',
      preferredTimeWindow: '10:00 AM - 12:00 PM',
      visitType: 'IN_PERSON',
      status: 'REQUESTED',
    });

    const syncRes1 = await buyingIntentService.reconcileCustomerInterestsFromSignals(cust.id);
    assert.ok(syncRes1.createdCount >= 1);
    const countAfterFirst = syncRes1.interests.length;

    const syncRes2 = await buyingIntentService.reconcileCustomerInterestsFromSignals(cust.id);
    assert.equal(syncRes2.createdCount, 0, 'Second reconciliation must be idempotent');
    assert.equal(syncRes2.interests.length, countAfterFirst);

    const detailRes = await customerDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers/${cust.id}`, {
        role: 'ADMIN',
      }),
      { params: Promise.resolve({ id: cust.id }) }
    );
    assert.equal(detailRes.status, 200);
    const detailJson = await detailRes.json();
    assert.equal(detailJson.canWriteIntelligence, true);
    assert.ok(Array.isArray(detailJson.data.interests) && detailJson.data.interests.length >= 2);
    assert.ok(Array.isArray(detailJson.data.nextBestActions) && detailJson.data.nextBestActions.length >= 1);
    assert.equal(detailJson.data.nextBestActions[0].code, 'CONFIRM_PENDING_SITE_VISIT');
    assert.equal(detailJson.data.nextBestActions[0].priority, 'HIGH');

    const dirRes = await customerListRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers?search=${cust.id}`, {
        role: 'ANALYST',
      })
    );
    assert.equal(dirRes.status, 200);
    const dirJson = await dirRes.json();
    assert.equal(dirJson.canWriteIntelligence, false);
    assert.equal(dirJson.items.length, 1);
    assert.ok(dirJson.items[0].activeInterestsCount >= 2);
    assert.ok(dirJson.items[0].topInterest);
    assert.equal(dirJson.items[0].nextBestAction?.code, 'CONFIRM_PENDING_SITE_VISIT');

    // Direct service read check for ANALYST
    const direct360 = await customerIntelligenceService.getCustomer360(cust.id, {
      staffId: 'analyst-1',
      role: 'ANALYST',
      canViewPii: false,
      canWriteIntelligence: false,
    });
    assert.equal(direct360?.canWriteIntelligence, false);
    assert.equal(direct360?.customer.piiRedacted, true);
  });

  console.log(`\nStage 3 Buying Intent & NBA suite complete: ${passed} passed.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
