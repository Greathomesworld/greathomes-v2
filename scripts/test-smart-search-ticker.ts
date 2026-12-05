import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPublicInventorySuggestions,
  buildSmartTickerSuggestions,
  isSafeTickerText,
  type SmartTickerPublicSeed,
} from '../src/domain/search/smartSearchTicker';
import {
  clearCustomerBrowserHistory,
  readComparisonContextNames,
  readRecentSearchesFromStorage,
  readSessionRecentViews,
  reconcileBrowserHistoryOwner,
  recordSessionRecentView,
  writeRecentSearchesToStorage,
} from '../src/lib/browserDiscoveryStorage';
import {
  clearCustomerDiscoveryCache,
  loadCustomerPreferences,
  loadCustomerRecentlyViewed,
} from '../src/components/customer/customerDiscoveryCache';

const PUBLIC_SEED: SmartTickerPublicSeed = {
  popularLocations: [
    { name: 'Rajarhat', slug: 'rajarhat' },
    { name: 'New Town', slug: 'new-town' },
    { name: 'EM Bypass', slug: 'em-bypass' },
    { name: 'Salt Lake', slug: 'salt-lake' },
  ],
  featuredProjects: [
    { name: 'Merlin Rise', slug: 'merlin-rise', locationName: 'Rajarhat' },
    { name: 'Siddha Sky', slug: 'siddha-sky', locationName: 'EM Bypass' },
  ],
  resaleSamples: [{ bhk: 3, locationName: 'New Town' }],
  rentalSamples: [{ bhk: 2, locationName: 'Salt Lake' }],
};

// Lightweight DOM storage & privacy shim for Node unit tests
function installBrowserShim(opts?: { dnt?: string | null; gpc?: boolean; cookie?: string }) {
  const localMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const events: string[] = [];

  const mkStorage = (map: Map<string, string>) => ({
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  });

  (globalThis as any).window = {
    localStorage: mkStorage(localMap),
    sessionStorage: mkStorage(sessionMap),
    navigator: {
      doNotTrack: opts?.dnt ?? null,
      globalPrivacyControl: opts?.gpc ?? false,
    },
    dispatchEvent: (ev: any) => {
      events.push(ev?.type || 'unknown');
      return true;
    },
  };
  (globalThis as any).document = {
    cookie: opts?.cookie ?? '',
  };
  (globalThis as any).CustomEvent = class {
    type: string;
    constructor(type: string) {
      this.type = type;
    }
  };

  return { localMap, sessionMap, events };
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('\n=== Phase 1 Smart Search Ticker — Unit & Privacy Regression Suite ===\n');

  await test('1. First-time anonymous visitor receives deterministic public inventory defaults', () => {
    const ssr = buildPublicInventorySuggestions(PUBLIC_SEED, 6);
    const client = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      publicInventoryDefaults: PUBLIC_SEED,
    });
    assert.equal(client.length, 6);
    assert.deepEqual(client, ssr);
    assert.ok(client.every((item) => item.source === 'PUBLIC_INVENTORY'));
    assert.equal(client[0].prefillQuery, 'Projects in Rajarhat');
  });

  await test('2. Returning anonymous visitor follows priority: session recent views > comparison > recent searches > location > public', () => {
    const items = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      sessionRecentlyViewed: [
        {
          resourceType: 'PROJECT',
          id: 'p1',
          title: 'Siddha Galaxia',
          locationName: 'Rajarhat',
          slug: 'siddha-galaxia',
          isAvailable: true,
        },
      ],
      comparisonNames: ['PS Amistad'],
      recentSearches: ['3 BHK Ballygunge', 'Duplex Park Street'],
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Action Area II',
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });

    assert.equal(items[0].source, 'RECENTLY_VIEWED');
    assert.equal(items[0].prefillQuery, 'Siddha Galaxia');
    assert.equal(items[1].source, 'COMPARISON');
    assert.equal(items[1].prefillQuery, 'PS Amistad');
    assert.equal(items[2].source, 'RECENT_SEARCH');
    assert.equal(items[2].prefillQuery, '3 BHK Ballygunge');
    assert.equal(items[3].source, 'RECENT_SEARCH');
    assert.equal(items[4].source, 'LOCATION_GPS');
    assert.equal(items[4].displayText, 'Search "Homes near Action Area II"');
    assert.equal(items[5].source, 'PUBLIC_INVENTORY');
  });

  await test('3. Authenticated customer with explicit preferences ranks preferences first (a > b > c > d > e)', () => {
    const items = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: true,
      preferences: {
        preferredMode: 'BUY',
        preferredLocations: ['New Town', 'Salt Lake'],
        preferredBhk: ['3'],
        budgetMax: 15_000_000,
      },
      authenticatedRecentlyViewed: [
        {
          resourceType: 'PROJECT',
          id: 'p-merlin',
          title: 'Merlin Serenia',
          locationName: 'New Town',
          slug: 'merlin-serenia',
          isAvailable: true,
        },
      ],
      recentSearches: ['4 BHK EM Bypass'],
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Rajarhat',
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });

    assert.equal(items[0].source, 'PREFERENCE');
    assert.equal(items[0].prefillQuery, '3 BHK resale in New Town');
    assert.equal(items[0].mode, 'BUY');
    assert.equal(items[1].source, 'PREFERENCE');
    assert.equal(items[1].prefillQuery, 'Homes in New Town under ₹1.5 Cr');
    assert.equal(items[2].source, 'RECENTLY_VIEWED');
    assert.equal(items[2].prefillQuery, 'Merlin Serenia');
    assert.equal(items[3].source, 'RECENT_SEARCH');
    assert.equal(items[3].prefillQuery, '4 BHK EM Bypass');
    assert.equal(items[4].source, 'LOCATION_GPS');
    assert.equal(items[5].source, 'PUBLIC_INVENTORY');
  });

  await test('4. Authenticated customer with recent views (no preferences) prioritises available recent views', () => {
    const items = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: true,
      preferences: {
        preferredMode: 'ALL',
        preferredLocations: [],
        preferredBhk: [],
        budgetMax: null,
      },
      authenticatedRecentlyViewed: [
        {
          resourceType: 'RENTAL_LISTING',
          id: 'r1',
          title: '2 BHK Furnished Flat',
          locationName: 'Salt Lake',
          isAvailable: true,
        },
      ],
      publicInventoryDefaults: PUBLIC_SEED,
    });

    assert.equal(items[0].source, 'RECENTLY_VIEWED');
    assert.equal(items[0].prefillQuery, 'Rentals in Salt Lake');
    assert.equal(items[0].mode, 'RENT');
  });

  await test('5. Unpublished, archived, and unavailable inventory is strictly excluded', () => {
    const items = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: true,
      authenticatedRecentlyViewed: [
        {
          resourceType: 'PROJECT',
          id: 'unpub-1',
          title: 'Draft Secret Tower',
          locationName: 'New Town',
          isAvailable: false,
        },
        {
          resourceType: 'PROJECT',
          id: 'unpub-2',
          title: 'Project not available',
          locationName: 'Rajarhat',
          isAvailable: true,
        },
        {
          resourceType: 'RESALE_LISTING',
          id: 'unpub-3',
          title: 'Archived Resale',
          locationName: 'Behala',
          isAvailable: false,
        },
        {
          resourceType: 'PROJECT',
          id: 'pub-ok',
          title: 'Verified Live Project',
          locationName: 'Tollygunge',
          isAvailable: true,
        },
      ],
      publicInventoryDefaults: PUBLIC_SEED,
    });

    const combinedText = items.map((i) => `${i.displayText} ${i.prefillQuery}`).join(' | ');
    assert.ok(!combinedText.includes('Draft Secret Tower'));
    assert.ok(!combinedText.includes('Project not available'));
    assert.ok(!combinedText.includes('Archived Resale'));
    assert.equal(items[0].source, 'RECENTLY_VIEWED');
    assert.equal(items[0].prefillQuery, 'Verified Live Project');
  });

  await test('6. Telemetry opt-out returns ONLY public inventory defaults', () => {
    const items = buildSmartTickerSuggestions({
      optedOut: true,
      isAuthenticated: true,
      preferences: { preferredLocations: ['New Town'], preferredBhk: ['3'] },
      authenticatedRecentlyViewed: [
        { resourceType: 'PROJECT', id: 'p1', title: 'Merlin Rise', isAvailable: true },
      ],
      recentSearches: ['Private Query'],
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Salt Lake',
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });

    assert.ok(items.length > 0);
    assert.ok(items.every((i) => i.source === 'PUBLIC_INVENTORY'));
    assert.ok(!items.some((i) => i.prefillQuery.includes('Private Query')));
  });

  await test('7. DNT and GPC block reading and writing behavioural browser storage', () => {
    // DNT = '1'
    const dntEnv = installBrowserShim({ dnt: '1' });
    dntEnv.localMap.set('gh_recent_searches', JSON.stringify(['3 BHK Salt Lake']));
    dntEnv.localMap.set('gh_compare_projects', JSON.stringify(['p1']));
    dntEnv.localMap.set('gh_compare_names', JSON.stringify({ p1: 'Merlin Rise' }));
    assert.deepEqual(readRecentSearchesFromStorage(), []);
    assert.deepEqual(readComparisonContextNames(), []);
    writeRecentSearchesToStorage(['Should Not Write']);
    recordSessionRecentView({
      resourceType: 'PROJECT',
      id: 'p9',
      title: 'Blocked View',
    });
    assert.equal(dntEnv.sessionMap.size, 0);
    assert.deepEqual(readSessionRecentViews(), []);

    // GPC = true
    const gpcEnv = installBrowserShim({ gpc: true });
    gpcEnv.localMap.set('gh_recent_searches', JSON.stringify(['2 BHK Rajarhat']));
    assert.deepEqual(readRecentSearchesFromStorage(), []);
    recordSessionRecentView({
      resourceType: 'PROJECT',
      id: 'p10',
      title: 'Blocked GPC View',
    });
    assert.equal(gpcEnv.sessionMap.size, 0);

    // Explicit opt-out cookie
    const optEnv = installBrowserShim({ cookie: 'gh_telemetry_opt_out=1' });
    optEnv.localMap.set('gh_recent_searches', JSON.stringify(['4 BHK Alipore']));
    assert.deepEqual(readRecentSearchesFromStorage(), []);
  });

  await test('8. Customer logout + switch clears browser history and in-memory customer discovery cache', async () => {
    const env = installBrowserShim();
    writeRecentSearchesToStorage(['Customer A Secret Search']);
    recordSessionRecentView({
      resourceType: 'PROJECT',
      id: 'p-cust-a',
      title: 'Customer A Project',
      locationName: 'New Town',
    });
    env.localMap.set('gh_compare_projects', JSON.stringify(['p-cust-a']));
    env.localMap.set('gh_compare_names', JSON.stringify({ 'p-cust-a': 'Customer A Project' }));

    assert.deepEqual(readRecentSearchesFromStorage(), ['Customer A Secret Search']);
    assert.equal(readSessionRecentViews().length, 1);
    assert.deepEqual(readComparisonContextNames(), ['Customer A Project']);

    // Simulate logout cleanup
    clearCustomerBrowserHistory();
    clearCustomerDiscoveryCache();

    assert.deepEqual(readRecentSearchesFromStorage(), []);
    assert.deepEqual(readSessionRecentViews(), []);
    assert.deepEqual(readComparisonContextNames(), []);
    assert.ok(env.events.includes('gh-browser-history-cleared'));

    // Verify customer discovery cache deduplication & cross-customer isolation
    let recentFetches = 0;
    let prefFetches = 0;
    const origFetch = globalThis.fetch;
    (globalThis as any).fetch = async (url: string) => {
      if (url.includes('/api/customer/recently-viewed')) {
        recentFetches += 1;
        return {
          ok: true,
          json: async () => ({
            items: [{ id: 'rv1', resourceType: 'PROJECT', resourceId: 'p1', resource: { title: 'Test A', isAvailable: true } }],
          }),
        };
      }
      if (url.includes('/api/customer/preferences')) {
        prefFetches += 1;
        return {
          ok: true,
          json: async () => ({
            preferences: { preferredLocations: ['New Town'], preferredBhk: ['3'], preferredMode: 'ALL' },
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    };

    try {
      // Concurrent calls from HomePersonalizedSection + useSmartSearchTicker share ONE request
      const [r1, r2, p1, p2] = await Promise.all([
        loadCustomerRecentlyViewed('cust-a'),
        loadCustomerRecentlyViewed('cust-a'),
        loadCustomerPreferences('cust-a'),
        loadCustomerPreferences('cust-a'),
      ]);
      assert.equal(recentFetches, 1, 'Expected exactly 1 deduplicated recently-viewed request');
      assert.equal(prefFetches, 1, 'Expected exactly 1 deduplicated preferences request');
      assert.equal(r1.length, 1);
      assert.equal(r2.length, 1);
      assert.equal(p1?.preferredLocations?.[0], 'New Town');
      assert.equal(p2?.preferredLocations?.[0], 'New Town');

      // Different customer ID never reuses Customer A's cached data
      await loadCustomerRecentlyViewed('cust-b');
      assert.equal(recentFetches, 2, 'Expected fresh fetch for Customer B');
    } finally {
      globalThis.fetch = origFetch;
      clearCustomerDiscoveryCache();
    }
  });

  await test('9. GPS not granted never emits LOCATION_GPS; GPS explicitly granted emits corridor without coordinates', () => {
    const notGranted = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'NOT_ASKED',
        activeSessionGpsShared: false,
        nearestLocationName: null,
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });
    assert.ok(!notGranted.some((i) => i.source === 'LOCATION_GPS'));

    const denied = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'DENIED',
        activeSessionGpsShared: false,
        nearestLocationName: null,
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });
    assert.ok(!denied.some((i) => i.source === 'LOCATION_GPS'));

    const granted = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      locationContext: {
        inKolkataMetro: true,
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Action Area II',
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });
    assert.equal(granted[0].source, 'LOCATION_GPS');
    assert.equal(granted[0].displayText, 'Search "Homes near Action Area II"');
    assert.ok(!/\d+\.\d{3,}/.test(granted[0].displayText));
  });

  await test('10. Outside Kolkata visitor stays anchored to Kolkata defaults (no non-Kolkata city leak)', () => {
    const outside = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      locationContext: {
        inKolkataMetro: false,
        approximateCity: 'Mumbai',
        gpsConsentStatus: 'GRANTED',
        activeSessionGpsShared: true,
        nearestLocationName: 'Bandra',
      },
      publicInventoryDefaults: PUBLIC_SEED,
    });

    const allText = outside.map((i) => `${i.displayText} ${i.prefillQuery}`).join(' ');
    assert.ok(!allText.includes('Mumbai'));
    assert.ok(!allText.includes('Bandra'));
    assert.ok(outside.every((i) => i.source === 'PUBLIC_INVENTORY'));
  });

  await test('11. PII, coordinates, URLs, and HTML markup are rejected from ticker phrases', () => {
    assert.equal(isSafeTickerText('test@example.com'), false);
    assert.equal(isSafeTickerText('+91 98300 12345'), false);
    assert.equal(isSafeTickerText('22.5726, 88.3639'), false);
    assert.equal(isSafeTickerText('<script>alert(1)</script>'), false);
    assert.equal(isSafeTickerText('https://evil.test'), false);
    assert.equal(isSafeTickerText('3 BHK in New Town'), true);

    const sanitized = buildSmartTickerSuggestions({
      optedOut: false,
      isAuthenticated: false,
      recentSearches: [
        'buyer@email.com',
        '9876543210',
        '22.5726, 88.3639',
        '<b>xss</b>',
        '3 BHK Ballygunge',
      ],
      publicInventoryDefaults: PUBLIC_SEED,
    });
    assert.equal(sanitized[0].source, 'RECENT_SEARCH');
    assert.equal(sanitized[0].prefillQuery, '3 BHK Ballygunge');
    assert.equal(
      sanitized.filter((i) => i.source === 'RECENT_SEARCH').length,
      1,
      'Only the single safe search should pass sanitization'
    );
  });

  await test('12. Cross-reload customer switch clears prior customer browser history without storing raw customerId', () => {
    const env = installBrowserShim();
    reconcileBrowserHistoryOwner('customer-alpha-uuid-12345');
    writeRecentSearchesToStorage(['Alpha Private Search']);
    recordSessionRecentView({
      resourceType: 'PROJECT',
      id: 'p-alpha',
      title: 'Alpha Private Project',
    });

    // Verify raw customerId is NOT stored in localStorage
    const allStoredValues = Array.from(env.localMap.values()).join(' ');
    assert.ok(!allStoredValues.includes('customer-alpha-uuid-12345'));

    // Customer B logs in after reload
    const cleared = reconcileBrowserHistoryOwner('customer-beta-uuid-67890');
    assert.equal(cleared, true);
    assert.deepEqual(readRecentSearchesFromStorage(), []);
    assert.deepEqual(readSessionRecentViews(), []);

    // Anonymous after authenticated session expires also clears prior customer history
    writeRecentSearchesToStorage(['Beta Search']);
    const clearedOnAnon = reconcileBrowserHistoryOwner(null);
    assert.equal(clearedOnAnon, true);
    assert.deepEqual(readRecentSearchesFromStorage(), []);
  });

  await test('13. Homepage ISR compliance & live Preview SSR HTML verification', async () => {
    const homeSource = fs.readFileSync(path.join(process.cwd(), 'app/page.tsx'), 'utf8');
    assert.ok(homeSource.includes('export const revalidate = 60;'), 'app/page.tsx must preserve revalidate = 60');
    assert.ok(!/\bcookies\s*\(/.test(homeSource), 'app/page.tsx must NOT call cookies()');
    assert.ok(!/\bheaders\s*\(/.test(homeSource), 'app/page.tsx must NOT call headers()');

    const res = await fetch('http://127.0.0.1:3000/');
    assert.equal(res.status, 200, 'Preview homepage must return HTTP 200');
    const html = await res.text();
    assert.ok(html.includes('data-testid="hero-universal-search"'), 'SSR HTML must include hero-universal-search');
    assert.ok(html.includes('data-testid="hero-universal-search-trigger"'), 'SSR HTML must include trigger');
    assert.ok(html.includes('data-ticker-source="PUBLIC_INVENTORY"'), 'SSR HTML must render deterministic PUBLIC_INVENTORY source');
    assert.ok(html.includes('data-testid="hero-search-ticker-text"'), 'SSR HTML must render ticker text element');
    assert.ok(html.includes('h-12 sm:h-[54px]'), 'SSR HTML must preserve exact Universal Search bar dimensions');
    assert.ok(!html.includes('data-ticker-prefill='), 'SSR HTML must NOT emit data-ticker-prefill (ticker is placeholder-only)');
    assert.ok(!html.includes('getPersonalizedDiscovery'), 'Smart ticker must not use legacy getPersonalizedDiscovery');
  });

  await test('14. Placeholder-only ticker contract: modal opens empty, never auto-prefills or auto-executes, and resumes same index on close', () => {
    const universalSearchSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/search/UniversalSearch.tsx'),
      'utf8'
    );
    const searchContextSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/context/SearchContext.tsx'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/search/ImmersiveSearchModal.tsx'),
      'utf8'
    );
    const hookSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/search/useSmartSearchTicker.ts'),
      'utf8'
    );

    // UniversalSearch must NOT prefill or auto-execute ticker text
    assert.ok(!universalSearchSrc.includes('openSearchModalWithSuggestion'), 'UniversalSearch must not call openSearchModalWithSuggestion');
    assert.ok(!universalSearchSrc.includes('prefillQuery'), 'UniversalSearch must not pass prefillQuery');
    assert.ok(!universalSearchSrc.includes('data-ticker-prefill'), 'UniversalSearch must not expose data-ticker-prefill');
    assert.ok(universalSearchSrc.includes("openSearchModal('ALL')"), 'UniversalSearch must open modal cleanly via openSearchModal');
    assert.ok(universalSearchSrc.includes('if (!isSearchModalOpen)'), 'UniversalSearch must clear hover/focus pause flags when modal closes');

    // SearchContext must NOT expose prefill helpers and must open/close with empty query
    assert.ok(!searchContextSrc.includes('openSearchModalWithSuggestion'), 'SearchContext must not define openSearchModalWithSuggestion');
    assert.ok(!searchContextSrc.includes('shouldSelectQueryOnOpen'), 'SearchContext must not define shouldSelectQueryOnOpen');
    assert.ok(!searchContextSrc.includes('tickerPrefillQueryRef'), 'SearchContext must not track tickerPrefillQueryRef');
    assert.match(
      searchContextSrc,
      /const openSearchModal = useCallback[\s\S]*?setQueryState\(''\)[\s\S]*?setIsSearchModalOpen\(true\)/,
      'openSearchModal must clear query so modal input always opens empty'
    );
    assert.match(
      searchContextSrc,
      /const closeSearchModal = useCallback[\s\S]*?setIsSearchModalOpen\(false\)[\s\S]*?setQueryState\(''\)/,
      'closeSearchModal must clear transient query on close'
    );

    // Modal must not auto-select prefilled ticker text
    assert.ok(!modalSrc.includes('shouldSelectQueryOnOpen'), 'ImmersiveSearchModal must not reference shouldSelectQueryOnOpen');
    assert.ok(!modalSrc.includes('inputRef.current.select()'), 'ImmersiveSearchModal must not auto-select prefilled query');

    // Hook must pause on modal open and retain activeIndex so ticker resumes from the exact same suggestion
    assert.ok(hookSrc.includes('isSearchModalOpen'), 'useSmartSearchTicker must pause while modal is open');
    assert.ok(
      !hookSrc.includes('if (isSearchModalOpen) setActiveIndex(0)'),
      'useSmartSearchTicker must not reset activeIndex when modal opens/closes'
    );
  });

  console.log(`\nALL ${passed} UNIT, PRIVACY & LIVE SSR TESTS PASSED.\n`);
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
