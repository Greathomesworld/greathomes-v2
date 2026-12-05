import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatAccuracyAwareDistanceKm } from '../src/domain/locationIntelligence/geoMath';
import { locationIntelligenceService } from '../src/domain/locationIntelligence/services/locationIntelligenceService';
import { sanitizeEventMetadata } from '../src/domain/visitorIntelligence/validation';

const ROOT = process.cwd();
const BASE_URL = process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:3000';

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function run() {
  console.log('=== Search Bar GPS & Nearby Discovery Integration Verification ===\n');

  // 1. Accuracy-aware distance formatting checks (never fake precision)
  assert.equal(
    formatAccuracyAwareDistanceKm(2.43, { source: 'GPS', accuracyMeters: 45, approximateAreaOnly: false }),
    '2.4 km',
    'High-accuracy GPS on public project should show 0.1 km precision'
  );
  assert.equal(
    formatAccuracyAwareDistanceKm(0.12, { source: 'GPS', accuracyMeters: 40, approximateAreaOnly: false }),
    '< 0.2 km',
    'Very close high-accuracy GPS should clamp to < 0.2 km'
  );
  assert.equal(
    formatAccuracyAwareDistanceKm(2.43, { source: 'GPS', accuracyMeters: 1400, approximateAreaOnly: false }),
    '~2 km',
    'Coarse GPS (>= 1000m) must round to whole km with ~ prefix'
  );
  assert.equal(
    formatAccuracyAwareDistanceKm(2.43, { source: 'GPS', accuracyMeters: 500, approximateAreaOnly: false }),
    '~2.5 km',
    'Moderate GPS (250m–999m) must round to 0.5 km with ~ prefix'
  );
  assert.equal(
    formatAccuracyAwareDistanceKm(3.42, { source: 'IP_APPROXIMATE', accuracyMeters: null, approximateAreaOnly: false }),
    '~3 km',
    'IP approximate source must show rounded ~X km'
  );
  assert.equal(
    formatAccuracyAwareDistanceKm(2.38, { source: 'GPS', accuracyMeters: 30, approximateAreaOnly: true }),
    '~2.4 km',
    'Private resale/rental generalized centroid must show ~ prefix even with accurate GPS'
  );
  console.log('✓ 1. Accuracy-aware distance formatting verified');

  // 2. Source-code verification of single consent pipeline & zero auto-GPS triggers
  const locationCtxSrc = readSource('src/components/location/LocationIntelligenceContext.tsx');
  assert.ok(
    locationCtxSrc.includes('requestCurrentLocation'),
    'LocationIntelligenceContext must expose unified requestCurrentLocation'
  );
  assert.ok(
    locationCtxSrc.includes('GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS'),
    'LocationIntelligenceContext must enforce 2000m GPS accuracy threshold via GPS_MOVEMENT_POLICY.MAX_ACCEPTABLE_ACCURACY_METERS'
  );
  // Ensure navigator.geolocation.getCurrentPosition is ONLY called inside LocationIntelligenceContext
  const searchFiles = [
    'src/components/search/UseCurrentLocationAction.tsx',
    'src/components/search/UniversalSearch.tsx',
    'src/components/search/StickySearchHeader.tsx',
    'src/components/search/ImmersiveSearchModal.tsx',
    'src/components/discovery/DiscoveryFilterBar.tsx',
    'src/components/discovery/DiscoveryNearbyBanner.tsx',
    'src/components/location/NearbyDiscoveryClient.tsx',
    'src/context/SearchContext.tsx',
  ];
  for (const rel of searchFiles) {
    const src = readSource(rel);
    assert.ok(
      !src.includes('getCurrentPosition') && !src.includes('watchPosition'),
      `${rel} must NEVER directly call browser geolocation APIs (must go through LocationIntelligenceContext)`
    );
  }
  console.log('✓ 2. Single GPS consent & permission pipeline verified (zero duplicate geolocation callers)');

  // 3. Verify all required search surfaces expose "Use my current location" & LocateFixed icon
  const actionSrc = readSource('src/components/search/UseCurrentLocationAction.tsx');
  assert.ok(actionSrc.includes('Use my current location'), 'UseCurrentLocationAction must show "Use my current location"');
  assert.ok(actionSrc.includes('LocateFixed'), 'UseCurrentLocationAction must use LocateFixed crosshair icon');
  assert.ok(actionSrc.includes('min-h-[44px]'), 'UseCurrentLocationAction mobile-row must have >=44px touch target');

  const surfaces = [
    'src/components/search/UniversalSearch.tsx',
    'src/components/search/StickySearchHeader.tsx',
    'src/components/search/ImmersiveSearchModal.tsx',
    'src/components/discovery/DiscoveryFilterBar.tsx',
  ];
  for (const rel of surfaces) {
    const src = readSource(rel);
    assert.ok(
      src.includes('UseCurrentLocationAction'),
      `${rel} must integrate UseCurrentLocationAction`
    );
  }
  const nearbyClientSrc = readSource('src/components/location/NearbyDiscoveryClient.tsx');
  assert.ok(
    nearbyClientSrc.includes('Use my current location') && nearbyClientSrc.includes('LocateFixed'),
    'NearbyDiscoveryClient must expose "Use my current location" with LocateFixed icon'
  );
  assert.ok(
    !nearbyClientSrc.includes("params.set('lat'") && !nearbyClientSrc.includes("params.set('lng'"),
    'NearbyDiscoveryClient must NEVER pass raw lat/lng in /api/discovery/nearby request URLs'
  );
  console.log('✓ 3. All desktop & mobile search bars + /nearby verified');

  // 4. Verify SearchContext.executeNearbySearch never puts raw coordinates in URLs
  const searchCtxSrc = readSource('src/context/SearchContext.tsx');
  assert.ok(searchCtxSrc.includes('executeNearbySearch'), 'SearchContext must export executeNearbySearch');
  assert.ok(searchCtxSrc.includes("params.set('nearMe'"), 'SearchContext must use privacy-safe nearMe URL param');
  assert.ok(
    !searchCtxSrc.includes("params.set('lat'") && !searchCtxSrc.includes("params.set('lng'"),
    'SearchContext must NEVER put raw lat/lng in browser navigation URLs'
  );
  console.log('✓ 4. Privacy-safe URL navigation (?nearMe=true|approx) verified');

  // 5. Verify telemetry metadata sanitization strips any accidental raw GPS fields
  const metaResult = sanitizeEventMetadata({
    mode: 'ALL',
    radiusKm: 10,
    nearestLocationName: 'New Town',
    latitude: 22.58,
    longitude: 88.45,
    precise_lat: 22.58,
    coords: '22.58,88.45',
  });
  assert.equal(metaResult.valid, true, 'Sanitized metadata must be valid');
  assert.equal(metaResult.sanitized?.latitude, undefined, 'Metadata sanitizer must strip latitude');
  assert.equal(metaResult.sanitized?.longitude, undefined, 'Metadata sanitizer must strip longitude');
  assert.equal(metaResult.sanitized?.precise_lat, undefined, 'Metadata sanitizer must strip precise_lat');
  assert.equal(metaResult.sanitized?.coords, undefined, 'Metadata sanitizer must strip coords');
  assert.equal(metaResult.sanitized?.nearestLocationName, 'New Town', 'Non-PII corridor name should be kept');
  console.log('✓ 5. Telemetry & analytics metadata raw-GPS stripping verified');

  // 6. Server-side visitor reference resolution: Opt-out, IP fallback, Default Kolkata
  const optOutRef = await locationIntelligenceService.resolveVisitorDiscoveryReference({
    optedOut: true,
    headers: new Headers({
      'x-vercel-ip-country': 'IN',
      'x-vercel-ip-city': 'Kolkata',
      'x-vercel-ip-latitude': '22.58',
      'x-vercel-ip-longitude': '88.45',
    }),
  });
  assert.equal(optOutRef.source, 'DEFAULT_KOLKATA', 'Opted-out visitor must resolve to DEFAULT_KOLKATA');

  const ipFallbackRef = await locationIntelligenceService.resolveVisitorDiscoveryReference({
    optedOut: false,
    preferApproximateOnly: true,
    headers: new Headers(),
    ipAddress: '103.21.124.55',
  });
  assert.equal(ipFallbackRef.source, 'IP_APPROXIMATE', 'Kolkata IP must resolve to IP_APPROXIMATE fallback');
  assert.equal(ipFallbackRef.approximateCity, 'Kolkata', 'Kolkata IP must resolve city Kolkata');
  assert.equal(ipFallbackRef.inKolkataMetro, true, 'Kolkata IP coordinates must be inside Kolkata Metro');
  console.log('✓ 6. Opt-out & IP approximate fallback resolution verified');

  // 7. Live Preview server end-to-end checks (GPS API, Nearby Projects/Resale/Rentals, Combined Filters, Pages, Privacy, Opt-Out, Revoke)
  console.log(`\nRunning live Preview checks against ${BASE_URL}...`);

  // 7a. Reject missing explicit consentGranted: true
  const noConsentRes = await fetch(`${BASE_URL}/api/location/gps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      latitude: 22.5867,
      longitude: 88.4751,
      accuracyMeters: 50,
      triggerContext: 'SEARCH_BAR',
      pagePath: '/',
    }),
  });
  assert.equal(noConsentRes.status, 400, 'GPS without consentGranted: true must be rejected with HTTP 400');

  // 7b. Reject > 2000m accuracy GPS (accuracy threshold enforcement)
  const lowAccRes = await fetch(`${BASE_URL}/api/location/gps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      latitude: 22.5867,
      longitude: 88.4751,
      accuracyMeters: 2500,
      consentGranted: true,
      triggerContext: 'SEARCH_BAR',
      pagePath: '/',
    }),
  });
  assert.equal(lowAccRes.status, 400, 'GPS with accuracy > 2000m must be rejected with HTTP 400');

  // 7c. Accept valid GPS with triggerContext: SEARCH_BAR and capture HttpOnly session cookies
  const goodGpsRes = await fetch(`${BASE_URL}/api/location/gps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      latitude: 22.5867123,
      longitude: 88.4751456,
      accuracyMeters: 55,
      consentGranted: true,
      triggerContext: 'SEARCH_BAR',
      pagePath: '/',
    }),
  });
  assert.equal(goodGpsRes.status, 200, 'Valid GPS grant with SEARCH_BAR context must return HTTP 200');
  const goodGpsJson = await goodGpsRes.json();
  assert.equal(goodGpsJson.success, true);
  const goodGpsBodyStr = JSON.stringify(goodGpsJson);
  assert.ok(!goodGpsBodyStr.includes('22.5867123'), 'GPS API response must not echo raw precise latitude');
  assert.ok(!goodGpsBodyStr.includes('88.4751456'), 'GPS API response must not echo raw precise longitude');

  const setCookies = goodGpsRes.headers.getSetCookie?.() || [];
  const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
  assert.ok(
    cookieHeader.includes('gh_visitor_id=') && cookieHeader.includes('gh_session_id='),
    'GPS API must establish visitor & session cookies'
  );
  console.log('✓ 7. Live GPS grant (SEARCH_BAR) & 2,000m accuracy threshold verified');

  // 8. Live Nearby Discovery across ALL, PROJECTS, RESALE, RENTAL, Combined Filters, IP Fallback & Manual Locality
  const [allRes, projRes, resaleRes, rentalRes, filteredRes, approxRes, manualRes] = await Promise.all([
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=ALL&radiusKm=25&sort=NEAREST`, {
      headers: { Cookie: cookieHeader },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=PROJECTS&radiusKm=25&sort=NEAREST`, {
      headers: { Cookie: cookieHeader },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=RESALE&radiusKm=25&sort=NEAREST`, {
      headers: { Cookie: cookieHeader },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=RENTAL&radiusKm=25&sort=NEAREST`, {
      headers: { Cookie: cookieHeader },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=ALL&radiusKm=25&bedroomCount=3&maxPrice=50000000&sort=NEAREST`, {
      headers: { Cookie: cookieHeader },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?nearMe=approx&mode=PROJECTS&radiusKm=25&sort=NEAREST`, {
      headers: { 'x-forwarded-for': '103.21.124.55' },
    }),
    fetch(`${BASE_URL}/api/discovery/nearby?locationSlug=new-town&mode=ALL&radiusKm=10&sort=NEAREST`),
  ]);

  assert.equal(allRes.status, 200);
  assert.equal(projRes.status, 200);
  assert.equal(resaleRes.status, 200);
  assert.equal(rentalRes.status, 200);
  assert.equal(filteredRes.status, 200);
  assert.equal(approxRes.status, 200);
  assert.equal(manualRes.status, 200);

  const [allJson, projJson, resaleJson, rentalJson, filteredJson, approxJson, manualJson] = await Promise.all([
    allRes.json(),
    projRes.json(),
    resaleRes.json(),
    rentalRes.json(),
    filteredRes.json(),
    approxRes.json(),
    manualRes.json(),
  ]);

  // Privacy: ZERO user lat/lng in referencePoint or anywhere in JSON payload
  for (const payload of [allJson, projJson, resaleJson, rentalJson, filteredJson]) {
    assert.equal(payload.success, true);
    assert.equal(payload.data.referencePoint.source, 'GPS', 'Session-backed nearMe=true must resolve source: GPS');
    assert.equal(payload.data.referencePoint.latitude, undefined, 'Public nearby API must NEVER return user latitude');
    assert.equal(payload.data.referencePoint.longitude, undefined, 'Public nearby API must NEVER return user longitude');
    const txt = JSON.stringify(payload);
    assert.ok(!txt.includes('22.5867123') && !txt.includes('88.4751456'), 'Nearby API must NEVER leak raw user GPS coords');
    // Verify monotonic ascending distance sorting
    for (let i = 1; i < payload.data.items.length; i++) {
      assert.ok(
        payload.data.items[i - 1].distanceKm <= payload.data.items[i].distanceKm,
        'NEAREST sort must be monotonically ascending by distanceKm'
      );
    }
  }

  // Generalized approximate formatting for private Resale & Rental listings
  for (const item of [...resaleJson.data.items, ...rentalJson.data.items]) {
    assert.ok(
      typeof item.formattedDistance === 'string' && item.formattedDistance.startsWith('~'),
      `Private listing distance "${item.formattedDistance}" must use generalized ~ formatting`
    );
  }

  // Approximate IP fallback must never resolve GPS
  assert.ok(
    approxJson.data.referencePoint.source === 'IP_APPROXIMATE' ||
      approxJson.data.referencePoint.source === 'DEFAULT_KOLKATA',
    'nearMe=approx must resolve IP_APPROXIMATE or DEFAULT_KOLKATA'
  );

  // Manual locality selection must resolve MICRO_MARKET
  assert.equal(
    manualJson.data.referencePoint.source,
    'MICRO_MARKET',
    'Manual locationSlug=new-town must resolve source: MICRO_MARKET'
  );

  console.log(
    `✓ 8. Live Nearby API verified (All: ${allJson.data.counts.total}, Projects: ${projJson.data.counts.projects}, Resale: ${resaleJson.data.counts.resale}, Rentals: ${rentalJson.data.counts.rental}, Combined 3BHK<=5Cr: ${filteredJson.data.counts.total}, Manual New Town: ${manualJson.data.counts.total})`
  );

  // 9. Live Preview SSR HTML checks across Home, Buy, Rent, Projects, Nearby (desktop & mobile markup + zero GPS leak)
  const pageChecks = [
    { path: '/', expectText: 'Use my current location' },
    { path: '/buy', expectText: 'Use my current location' },
    { path: '/buy?nearMe=true&sort=NEAREST', expectText: 'Near your current location' },
    { path: '/buy?nearMe=true&bedroomCount=3&sort=NEAREST', expectText: 'Near your current location' },
    { path: '/buy?nearMe=true&inventoryType=RESALE&sort=NEAREST', expectText: 'Near your current location' },
    { path: '/buy?nearMe=approx&sort=NEAREST', expectText: 'Near your approximate location' },
    { path: '/rent?nearMe=true&sort=NEAREST', expectText: 'Near your current location' },
    { path: '/projects?nearMe=true&sort=NEAREST', expectText: 'Near your current location' },
    { path: '/nearby', expectText: 'Use my current location' },
  ];

  for (const check of pageChecks) {
    const res = await fetch(`${BASE_URL}${check.path}`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(res.status, 200, `Live Preview GET ${check.path} must return HTTP 200`);
    const html = await res.text();
    assert.ok(
      html.includes(check.expectText),
      `Live Preview GET ${check.path} must render "${check.expectText}"`
    );
    assert.ok(
      !html.includes('22.5867123') && !html.includes('88.4751456'),
      `Live Preview GET ${check.path} must NEVER expose raw GPS coordinates in HTML/RSC payload`
    );
  }
  console.log('✓ 9. All 9 live Preview SSR routes (Home, Buy, Buy+Filters, Buy+Resale, Buy+Approx, Rent, Projects, Nearby) verified');

  // 10. Opt-Out cookie & GPS Revocation cleanup verification
  const optOutNearby = await fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=ALL&radiusKm=10`, {
    headers: { Cookie: `${cookieHeader}; gh_telemetry_opt_out=1` },
  });
  assert.equal(optOutNearby.status, 200);
  const optOutJson = await optOutNearby.json();
  assert.equal(
    optOutJson.data.referencePoint.source,
    'DEFAULT_KOLKATA',
    'Opted-out visitor must ignore GPS and fall back to DEFAULT_KOLKATA'
  );

  const revokeRes = await fetch(`${BASE_URL}/api/location/consent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({
      consentStatus: 'REVOKED',
      triggerContext: 'SEARCH_BAR',
    }),
  });
  assert.equal(revokeRes.status, 200, 'GPS consent revocation must succeed with HTTP 200');

  const postRevokeNearby = await fetch(`${BASE_URL}/api/discovery/nearby?nearMe=true&mode=ALL&radiusKm=10`, {
    headers: { Cookie: cookieHeader },
  });
  assert.equal(postRevokeNearby.status, 200);
  const postRevokeJson = await postRevokeNearby.json();
  assert.notEqual(
    postRevokeJson.data.referencePoint.source,
    'GPS',
    'After GPS revocation, nearMe=true must no longer resolve source: GPS'
  );
  console.log('✓ 10. Opt-out isolation, GPS revocation, and post-revoke fallback verified cleanly');

  console.log('\nALL SEARCH BAR GPS & NEARBY DISCOVERY TESTS PASSED ✓');
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
