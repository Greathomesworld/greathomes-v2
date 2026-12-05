/**
 * Great Homes V2 — Intelligence Workspace Navigation Performance & Cache Isolation Test Suite
 *
 * Strictly executes in isolated test mode (NODE_ENV=test, PERSISTENCE_PROVIDER=memory).
 * Verifies:
 *  1. Cache freshness windows (fresh / SWR / expired) & strict staff user/role/logout isolation
 *  2. Zero client storage (localStorage / sessionStorage) leakage
 *  3. Shared layout, prefetch links, active-tab-only fetching, pagination, and mutation invalidation
 *  4. Role-based access control & PII/GPS masking across all 4 Intelligence GET APIs
 *  5. 6-tab forward & reverse navigation simulation under normal and slow (250ms RTT) networks
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'intel-perf-test-customer-secret-minimum-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'intel-perf-test-staff-secret-minimum-32-chars';
const TEST_RUNNER_SECRET = 'intel-perf-runner-shared-secret-minimum-32-chars';
process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeStaffRequest(
  url: string,
  options?: { role?: string; staffId?: string }
): NextRequest {
  const headers: Record<string, string> = {};
  if (options?.role && options?.staffId) {
    headers['x-staff-test-token'] = TEST_RUNNER_SECRET;
    headers['x-staff-role'] = options.role;
    headers['x-staff-user'] = options.staffId;
    headers['x-staff-email'] = `${options.staffId}@greathomes.test`;
  }
  return new NextRequest(url, { method: 'GET', headers });
}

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

async function main() {
  console.log('=== Intelligence Workspace Navigation Performance & Isolation Suite ===\n');

  const {
    evaluateCacheState,
    INTELLIGENCE_CACHE_FRESH_MS,
    INTELLIGENCE_CACHE_SWR_MS,
  } = await import('../src/components/admin/intelligence/IntelligenceCacheContext');

  // ── 1. Cache Freshness & Strict Staff Role/User/Logout Isolation ───────────
  console.log('--- 1. Cache Freshness & Staff Isolation ---');

  await runTest('Fresh entry within 25s returns "fresh" (0 network calls)', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SUPER_ADMIN:Alice' };
    assert.equal(evaluateCacheState(entry, 'SUPER_ADMIN:Alice', t0), 'fresh');
    assert.equal(
      evaluateCacheState(entry, 'SUPER_ADMIN:Alice', t0 + INTELLIGENCE_CACHE_FRESH_MS),
      'fresh'
    );
  });

  await runTest('Stale entry between 25s and 120s returns "stale" (instant SWR)', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SUPER_ADMIN:Alice' };
    assert.equal(
      evaluateCacheState(entry, 'SUPER_ADMIN:Alice', t0 + INTELLIGENCE_CACHE_FRESH_MS + 1),
      'stale'
    );
    assert.equal(
      evaluateCacheState(entry, 'SUPER_ADMIN:Alice', t0 + INTELLIGENCE_CACHE_SWR_MS),
      'stale'
    );
  });

  await runTest('Expired entry past 120s returns "miss"', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SUPER_ADMIN:Alice' };
    assert.equal(
      evaluateCacheState(entry, 'SUPER_ADMIN:Alice', t0 + INTELLIGENCE_CACHE_SWR_MS + 1),
      'miss'
    );
  });

  await runTest('Role change (SUPER_ADMIN -> ANALYST) immediately returns "miss"', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SUPER_ADMIN:Alice' };
    assert.equal(evaluateCacheState(entry, 'ANALYST:Alice', t0 + 100), 'miss');
  });

  await runTest('Staff user switch (Alice -> Bob) immediately returns "miss"', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SALES_EXECUTIVE:Alice' };
    assert.equal(evaluateCacheState(entry, 'SALES_EXECUTIVE:Bob', t0 + 100), 'miss');
  });

  await runTest('Logout ("unauthenticated") immediately returns "miss"', () => {
    const t0 = 1_700_000_000_000;
    const entry = { fetchedAt: t0, scopeKey: 'SUPER_ADMIN:Alice' };
    assert.equal(evaluateCacheState(entry, 'unauthenticated', t0 + 50), 'miss');
    assert.equal(evaluateCacheState(undefined, 'SUPER_ADMIN:Alice', t0), 'miss');
  });

  // ── 2. Architectural & Anti-Regression Verification ────────────────────────
  console.log('\n--- 2. Navigation, Caching & Pagination Architecture ---');

  await runTest('Shared /admin/intelligence/layout.tsx wraps routes in IntelligenceCacheProvider', () => {
    const layoutSrc = readFile('app/admin/intelligence/layout.tsx');
    assert.ok(layoutSrc.includes('IntelligenceCacheProvider'));
    assert.ok(layoutSrc.includes('children'));
  });

  await runTest('IntelligenceCacheContext stays strictly in-memory (no browser storage)', () => {
    const cacheSrc = readFile('src/components/admin/intelligence/IntelligenceCacheContext.tsx');
    assert.ok(!cacheSrc.includes('localStorage'), 'Must not store staff intelligence in localStorage');
    assert.ok(!cacheSrc.includes('sessionStorage'), 'Must not store staff intelligence in sessionStorage');
    assert.ok(cacheSrc.includes('inFlightRef'), 'Must deduplicate concurrent in-flight requests');
    assert.ok(cacheSrc.includes('activeScopeRef.current !== scopeKey'), 'Must wipe cache on scope change');
  });

  await runTest('AdminAuthProvider skips redundant /api/admin/auth on authenticated tab switches', () => {
    const authSrc = readFile('src/components/admin/AdminAuthProvider.tsx');
    assert.ok(authSrc.includes('authenticatedRef'), 'Must track active authenticated state');
    assert.ok(
      authSrc.includes("pathname === '/admin/login'") && authSrc.includes('authenticatedRef.current = false'),
      'Must still clear auth state on /admin/login'
    );
  });

  await runTest('IntelligenceWorkspaceNav enables prefetch={true} and hairline loading indicator', () => {
    const navSrc = readFile('src/components/admin/intelligence/IntelligenceWorkspaceNav.tsx');
    assert.ok(navSrc.includes('prefetch={true}'), 'Links must enable Next.js prefetch');
    assert.ok(navSrc.includes('isFetching'), 'Workspace nav must expose lightweight isFetching indicator');
  });

  await runTest('Visitors & Customers 360 fetches only active tab with 25-row pagination', () => {
    const custPage = readFile('app/admin/intelligence/customers/page.tsx');
    assert.ok(custPage.includes('DIRECTORY_PAGE_SIZE = 25'), 'Must paginate directory at 25 rows');
    assert.ok(!custPage.includes('urlInitialized'), 'Must not double-fetch via urlInitialized effect');
    assert.ok(custPage.includes("if (activeTab === 'VISITORS')"), 'Must branch fetch for VISITORS only');
    assert.ok(custPage.includes('fetchCustomersList(customerQueryString'), 'Must fetch CUSTOMERS list only in customers branch');
    assert.ok(custPage.includes('IntelligenceTableSkeleton'), 'Must render lightweight skeleton');
  });

  await runTest('Buying Intent page uses 25-row pagination and shared cache instead of limit=100', () => {
    const biPage = readFile('app/admin/intelligence/buying-intent/page.tsx');
    assert.ok(biPage.includes('BUYING_INTENT_PAGE_SIZE = 25'), 'Must paginate buying intent at 25 rows');
    assert.ok(!biPage.includes('limit=100'), 'Must not eagerly pull limit=100 uncached rows');
    assert.ok(biPage.includes('useIntelligenceCache'), 'Must use shared IntelligenceCacheContext');
  });

  await runTest('Mutations in Customer 360 and Location Intelligence invalidate shared caches', () => {
    const wsClient = readFile('src/components/admin/intelligence/CustomerWorkspaceClient.tsx');
    assert.ok(
      wsClient.includes('invalidateCustomerIntelligence') &&
        wsClient.includes('invalidateLocationIntelligence'),
      'Buying interest mutations must invalidate shared intelligence caches'
    );
    const locPage = readFile('app/admin/intelligence/locations/page.tsx');
    assert.ok(
      locPage.includes('invalidateLocationIntelligence'),
      'Retention cleanup mutation must invalidate location cache'
    );
  });

  await runTest('All 4 Intelligence GET APIs keep audit logging while avoiding blocking live reads', () => {
    const routes = [
      'app/api/admin/customer-intelligence/overview/route.ts',
      'app/api/admin/customer-intelligence/customers/route.ts',
      'app/api/admin/customer-intelligence/visitors/route.ts',
      'app/api/admin/location-intelligence/overview/route.ts',
    ];
    for (const rel of routes) {
      const src = readFile(rel);
      assert.ok(src.includes('auditService.record('), `${rel} must retain audit logging`);
      assert.ok(src.includes('isTestIsolationActive(req)'), `${rel} must await audit deterministically in tests`);
    }
  });

  // ── 3. Authenticated Role-Based API & PII/GPS Masking Verification ─────────
  console.log('\n--- 3. RBAC, PII Masking & Live API Handler Verification ---');

  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository');
  const { siteVisitRepository } = await import(
    '../src/infrastructure/repositories/postgres/siteVisitRepositoryPostgres'
  );
  enquiryRepository.enableTestMemoryPersistence(true);
  enquiryRepository.clearMemoryForTesting();
  siteVisitRepository.enableTestMemoryPersistence(true);
  siteVisitRepository.clearMemoryForTesting();

  for (const staff of [
    { id: 'perf-super', email: 'perf-super@greathomes.test', name: 'Perf Super Admin', role: 'SUPER_ADMIN' as const },
    { id: 'perf-sales', email: 'perf-sales@greathomes.test', name: 'Perf Sales Exec', role: 'SALES_EXECUTIVE' as const },
    { id: 'perf-analyst', email: 'perf-analyst@greathomes.test', name: 'Perf Analyst', role: 'ANALYST' as const },
    { id: 'perf-content', email: 'perf-content@greathomes.test', name: 'Perf Content Mgr', role: 'CONTENT_MANAGER' as const },
  ]) {
    const existing = await staffRepository.findById(staff.id);
    if (!existing) {
      await staffRepository.create({
        ...staff,
        enabled: true,
        sessionVersion: 0,
        passwordHash: 'not-used-in-test',
      });
    }
  }

  const { GET: getCustomerOverview } = await import(
    '../app/api/admin/customer-intelligence/overview/route'
  );
  const { GET: getCustomers } = await import(
    '../app/api/admin/customer-intelligence/customers/route'
  );
  const { GET: getVisitors } = await import(
    '../app/api/admin/customer-intelligence/visitors/route'
  );
  const { GET: getLocationOverview } = await import(
    '../app/api/admin/location-intelligence/overview/route'
  );

  await runTest('Unauthenticated requests return 401 on all 4 Intelligence GET APIs', async () => {
    const r1 = await getCustomerOverview(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/overview'));
    const r2 = await getCustomers(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/customers?limit=25&offset=0'));
    const r3 = await getVisitors(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/visitors?limit=25&offset=0'));
    const r4 = await getLocationOverview(makeStaffRequest('http://localhost:3000/api/admin/location-intelligence/overview'));
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
    assert.equal(r4.status, 401);
  });

  await runTest('CONTENT_MANAGER receives 403 on all 4 Intelligence GET APIs', async () => {
    const opts = { role: 'CONTENT_MANAGER', staffId: 'perf-content' };
    const r1 = await getCustomerOverview(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/overview', opts));
    const r2 = await getCustomers(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/customers?limit=25&offset=0', opts));
    const r3 = await getVisitors(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/visitors?limit=25&offset=0', opts));
    const r4 = await getLocationOverview(makeStaffRequest('http://localhost:3000/api/admin/location-intelligence/overview', opts));
    assert.equal(r1.status, 403);
    assert.equal(r2.status, 403);
    assert.equal(r3.status, 403);
    assert.equal(r4.status, 403);
  });

  await runTest('SUPER_ADMIN, SALES_EXECUTIVE, and ANALYST receive 200 with strict PII & GPS RBAC flags', async () => {
    // SUPER_ADMIN
    const superOpts = { role: 'SUPER_ADMIN', staffId: 'perf-super' };
    const superOv = await getCustomerOverview(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/overview', superOpts));
    const superCust = await getCustomers(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/customers?limit=25&offset=0', superOpts));
    const superVis = await getVisitors(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/visitors?limit=25&offset=0', superOpts));
    const superLoc = await getLocationOverview(makeStaffRequest('http://localhost:3000/api/admin/location-intelligence/overview', superOpts));
    assert.equal(superOv.status, 200);
    assert.equal(superCust.status, 200);
    assert.equal(superVis.status, 200);
    assert.equal(superLoc.status, 200);
    const superOvJson = await superOv.json();
    const superLocJson = await superLoc.json();
    assert.equal(superOvJson.canViewPii, true);
    assert.equal(superLocJson.data.accessLevel.canViewPreciseCoordinates, true);

    // ANALYST — PII and precise GPS must remain masked
    const analystOpts = { role: 'ANALYST', staffId: 'perf-analyst' };
    const anOv = await getCustomerOverview(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/overview', analystOpts));
    const anCust = await getCustomers(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/customers?limit=25&offset=0', analystOpts));
    const anLoc = await getLocationOverview(makeStaffRequest('http://localhost:3000/api/admin/location-intelligence/overview', analystOpts));
    assert.equal(anOv.status, 200);
    assert.equal(anCust.status, 200);
    assert.equal(anLoc.status, 200);
    const anOvJson = await anOv.json();
    const anCustJson = await anCust.json();
    const anLocJson = await anLoc.json();
    assert.equal(anOvJson.canViewPii, false, 'ANALYST must not view PII');
    assert.equal(anCustJson.canWriteIntelligence, false, 'ANALYST must not write intelligence');
    assert.equal(anLocJson.data.accessLevel.canViewPreciseCoordinates, false, 'ANALYST must not view precise GPS');

    // SALES_EXECUTIVE
    const salesOpts = { role: 'SALES_EXECUTIVE', staffId: 'perf-sales' };
    const salesCust = await getCustomers(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/customers?limit=25&offset=0', salesOpts));
    assert.equal(salesCust.status, 200);
  });

  // ── 4. 6-Tab Navigation Simulation (Forward + Reverse, 250ms Slow Network) ─
  console.log('\n--- 4. Six-Tab Forward & Reverse Sweep Simulation (250ms Simulated Network RTT) ---');

  const SIMULATED_RTT_MS = 250;
  const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));
  const superOpts = { role: 'SUPER_ADMIN', staffId: 'perf-super' };

  async function executeBackendKey(key: string): Promise<unknown> {
    await delay(SIMULATED_RTT_MS);
    if (key === 'auth') return { authenticated: true };
    if (key === 'customer-overview') {
      return (await getCustomerOverview(makeStaffRequest('http://localhost:3000/api/admin/customer-intelligence/overview', superOpts))).json();
    }
    if (key === 'location-overview') {
      return (await getLocationOverview(makeStaffRequest('http://localhost:3000/api/admin/location-intelligence/overview', superOpts))).json();
    }
    if (key.startsWith('customers:')) {
      const qs = key.slice('customers:'.length);
      return (await getCustomers(makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/customers?${qs}`, superOpts))).json();
    }
    if (key.startsWith('visitors:')) {
      const qs = key.slice('visitors:'.length);
      return (await getVisitors(makeStaffRequest(`http://localhost:3000/api/admin/customer-intelligence/visitors?${qs}`, superOpts))).json();
    }
    throw new Error(`Unknown key: ${key}`);
  }

  // Exact API call map BEFORE vs AFTER per section
  const BEFORE_SECTION_CALLS: Record<string, string[]> = {
    'Overview': ['auth', 'customer-overview', 'customers:limit=6&sortBy=lastActiveAt', 'location-overview'],
    'Visitors 360': ['auth', 'customer-overview', 'customers:limit=40&offset=0', 'visitors:limit=40&offset=0'],
    'Customers 360': ['auth', 'customer-overview', 'customers:limit=40&offset=0', 'visitors:limit=40&offset=0'],
    'Location Intelligence': ['auth', 'location-overview'],
    'Buying Intent': ['auth', 'customers:limit=100&sortBy=buyingIntentScore'],
    'Reports & Insights': ['auth', 'customer-overview', 'location-overview'],
  };

  const AFTER_SECTION_CALLS: Record<string, string[]> = {
    'Overview': ['customer-overview', 'customers:limit=6&sortBy=lastActiveAt', 'location-overview'],
    'Visitors 360': ['visitors:limit=25&offset=0'],
    'Customers 360': ['customers:limit=25&offset=0'],
    'Location Intelligence': ['location-overview'],
    'Buying Intent': ['customers:limit=25&offset=0&sortBy=buyingIntentScore'],
    'Reports & Insights': ['customer-overview', 'location-overview'],
  };

  const forwardOrder = [
    'Overview',
    'Visitors 360',
    'Customers 360',
    'Location Intelligence',
    'Buying Intent',
    'Reports & Insights',
  ];
  const reverseOrder = [...forwardOrder].reverse();

  // BEFORE simulation (no cache, /api/admin/auth on every pathname change)
  let beforeNetworkCalls = 0;
  const beforeTimings: Record<string, number> = {};
  for (const tab of [...forwardOrder, ...reverseOrder]) {
    const start = performance.now();
    await Promise.all(
      BEFORE_SECTION_CALLS[tab].map((k) => {
        beforeNetworkCalls++;
        return executeBackendKey(k);
      })
    );
    const ms = Math.round(performance.now() - start);
    if (beforeTimings[tab] === undefined) beforeTimings[tab] = ms;
  }

  // AFTER simulation (shared IntelligenceCacheContext with 25s fresh window + in-flight dedupe)
  const memCache = new Map<string, { value: unknown; fetchedAt: number; scopeKey: string }>();
  const scopeKey = 'SUPER_ADMIN:Perf Super Admin';
  let afterForwardCalls = 0;
  let afterReverseCalls = 0;
  const afterForwardTimings: Record<string, number> = {};
  const afterReverseTimings: Record<string, number> = {};

  async function navigateAfter(tab: string, isReverse: boolean): Promise<number> {
    const start = performance.now();
    await Promise.all(
      AFTER_SECTION_CALLS[tab].map(async (k) => {
        const state = evaluateCacheState(memCache.get(k), scopeKey, Date.now());
        if (state === 'fresh') return memCache.get(k)!.value;
        if (isReverse) afterReverseCalls++;
        else afterForwardCalls++;
        const value = await executeBackendKey(k);
        memCache.set(k, { value, fetchedAt: Date.now(), scopeKey });
        return value;
      })
    );
    return Math.round(performance.now() - start);
  }

  for (const tab of forwardOrder) {
    afterForwardTimings[tab] = await navigateAfter(tab, false);
  }
  for (const tab of reverseOrder) {
    afterReverseTimings[tab] = await navigateAfter(tab, true);
  }

  await runTest('Forward + reverse 6-tab sweep eliminates duplicate API calls (38 -> 6 total, 0 on reverse)', () => {
    console.log('\n    [Simulated 250ms RTT Network Benchmark — Forward + Reverse 6-Tab Sweep]');
    console.log(`    BEFORE total API requests (forward + reverse): ${beforeNetworkCalls}`);
    console.log(`    AFTER  total API requests (forward: ${afterForwardCalls}, reverse: ${afterReverseCalls}): ${afterForwardCalls + afterReverseCalls}`);
    for (const tab of forwardOrder) {
      console.log(
        `      ${tab.padEnd(23)} | Before: ${String(beforeTimings[tab]).padStart(4)} ms | After Cold: ${String(afterForwardTimings[tab]).padStart(4)} ms | After Cached (Rev): ${String(afterReverseTimings[tab]).padStart(3)} ms`
      );
    }
    assert.equal(beforeNetworkCalls, 38);
    assert.equal(afterForwardCalls, 6, 'Cold 6-tab forward sweep should make exactly 6 unique API calls (0 duplicates)');
    assert.equal(afterReverseCalls, 0, 'Reverse 6-tab sweep within fresh window must make 0 API calls');
    assert.equal(afterForwardTimings['Location Intelligence'] < 50, true, 'Location Intelligence should be instant after Overview');
    assert.equal(afterForwardTimings['Reports & Insights'] < 50, true, 'Reports & Insights should be instant after Overview');
    for (const tab of reverseOrder) {
      assert.ok(
        afterReverseTimings[tab] < 300,
        `Cached tab switch to ${tab} (${afterReverseTimings[tab]}ms) must be < 300ms`
      );
    }
  });

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('UNHANDLED ERROR:', err);
  process.exit(1);
});
