import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INTELLIGENCE_NAV_SECTIONS,
  isUnifiedIntelligencePath,
} from '../src/components/admin/intelligence/IntelligenceWorkspaceNav';
import {
  shouldShowFirstVisitLocationPrompt,
  type FirstVisitPromptEligibilityInput,
} from '../src/components/location/firstVisitEligibility';
import type { PublicVisitorLocationContextDto } from '../src/domain/locationIntelligence/entities';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeBaseContext(
  overrides: Partial<PublicVisitorLocationContextDto> = {}
): PublicVisitorLocationContextDto {
  return {
    optedOut: false,
    visitorId: 'vis-test-1',
    sessionId: 'sess-test-1',
    approximateOrigin: {
      countryCode: 'IN',
      countryName: 'India',
      regionName: 'West Bengal',
      city: 'Kolkata',
      timezone: 'Asia/Kolkata',
      sourceType: 'IP_FALLBACK',
      inKolkataMetro: true,
    },
    gpsConsent: {
      status: 'NOT_ASKED',
      policyVersion: 'phase7-v1',
      grantedAt: null,
      revokedAt: null,
      expiresAt: null,
    },
    activeSessionGps: {
      shared: false,
      nearestLocationId: null,
      nearestLocationSlug: null,
      nearestLocationName: null,
      nearestDistanceKm: null,
      accuracyMeters: null,
      lastUpdatedAt: null,
      movementCount: 0,
    },
    ...overrides,
  };
}

function makeBaseEligibility(
  overrides: Partial<FirstVisitPromptEligibilityInput> = {}
): FirstVisitPromptEligibilityInput {
  return {
    isAdminRoute: false,
    loading: false,
    context: makeBaseContext(),
    optedOut: false,
    modalOpen: false,
    hasActiveCoords: false,
    localDecision: null,
    geolocationSupported: true,
    browserPermissionState: 'prompt',
    ...overrides,
  };
}

async function run() {
  console.log('=== PART A: Unified Intelligence Navigation & Workspace Checks ===');

  // 1. Sidebar consolidation check
  const sidebarSrc = readFile('src/components/admin/AdminSidebar.tsx');
  assert.ok(
    sidebarSrc.includes("title: 'Intelligence'") && sidebarSrc.includes("href: '/admin/intelligence'"),
    'AdminSidebar must expose single Intelligence entry pointing to /admin/intelligence'
  );
  assert.ok(
    !sidebarSrc.includes("title: 'Visitor & Customer 360'"),
    'Duplicate sidebar entry "Visitor & Customer 360" must be removed'
  );
  assert.ok(
    !sidebarSrc.includes("title: 'Location Intelligence'"),
    'Duplicate sidebar entry "Location Intelligence" must be removed'
  );
  assert.ok(
    sidebarSrc.includes("capability: 'customer_intelligence.read'"),
    'Intelligence sidebar entry must retain customer_intelligence.read RBAC capability'
  );
  console.log('  [PASS] AdminSidebar consolidated into single Intelligence entry with RBAC preserved');

  // 2. Active path isolation vs Project Intelligence routes
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/customers'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/customers/cust-123'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/customer-detail'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/locations'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/buying-intent'), true);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/reports'), true);

  // Must NOT collide with Project Intelligence routes
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/configurations'), false);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/rera'), false);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/media'), false);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/amenities'), false);
  assert.equal(isUnifiedIntelligencePath('/admin/intelligence/faqs'), false);
  assert.equal(isUnifiedIntelligencePath('/admin'), false);
  console.log('  [PASS] Sidebar active-state matcher isolates Unified Intelligence from Project Intelligence');

  // 3. All 6 required Intelligence sections configured
  const sectionLabels = INTELLIGENCE_NAV_SECTIONS.map((s) => s.label);
  assert.deepEqual(sectionLabels, [
    'Overview',
    'Visitors 360',
    'Customers 360',
    'Location Intelligence',
    'Buying Intent',
    'Reports & Insights',
  ]);
  console.log('  [PASS] Unified Intelligence nav exposes all 6 required sections');

  // 4. Verify all route files exist and integrate IntelligenceWorkspaceNav
  const requiredPages = [
    'app/admin/intelligence/page.tsx',
    'app/admin/intelligence/customers/page.tsx',
    'app/admin/intelligence/locations/page.tsx',
    'app/admin/intelligence/buying-intent/page.tsx',
    'app/admin/intelligence/reports/page.tsx',
    'src/components/admin/intelligence/CustomerWorkspaceClient.tsx',
  ];
  for (const rel of requiredPages) {
    const src = readFile(rel);
    assert.ok(
      src.includes('IntelligenceWorkspaceNav'),
      `${rel} must render unified IntelligenceWorkspaceNav`
    );
  }
  const workspaceShared = readFile('src/components/admin/intelligence/CustomerWorkspaceShared.ts');
  for (const tabId of ['overview', 'intent', 'timeline', 'location', 'shortlists', 'enquiries']) {
    assert.ok(
      workspaceShared.includes(`id: '${tabId}'`),
      `Customer 360 detail workspace must preserve tab "${tabId}"`
    );
  }
  console.log('  [PASS] All 6 Intelligence pages and 6-tab Customer 360 workspace are wired cleanly');

  console.log('\n=== PART B: First-Visit GPS Consent & Privacy Checks ===');

  // 5. Eligibility matrix
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility()),
    true,
    'Eligible first-time public visitor with NOT_ASKED consent should see prompt'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ browserPermissionState: 'unknown' })),
    true,
    'Eligible visitor when navigator.permissions is unsupported should see prompt'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ isAdminRoute: true })),
    false,
    'Prompt must never show on /admin routes'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ loading: true })),
    false,
    'Prompt must wait for /api/location/context load'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ optedOut: true })),
    false,
    'Prompt must suppress when opted out client-side'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(
      makeBaseEligibility({ context: makeBaseContext({ optedOut: true }) })
    ),
    false,
    'Prompt must suppress when opted out server-side'
  );
  for (const status of ['GRANTED', 'DENIED', 'REVOKED', 'EXPIRED'] as const) {
    assert.equal(
      shouldShowFirstVisitLocationPrompt(
        makeBaseEligibility({
          context: makeBaseContext({
            gpsConsent: {
              status,
              policyVersion: 'phase7-v1',
              grantedAt: null,
              revokedAt: null,
              expiresAt: null,
            },
          }),
        })
      ),
      false,
      `Prompt must not reappear when prior server consent is ${status}`
    );
  }
  for (const decision of ['granted', 'declined', 'dismissed'] as const) {
    assert.equal(
      shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ localDecision: decision })),
      false,
      `Prompt must not reappear when local decision is ${decision}`
    );
  }
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ browserPermissionState: 'denied' })),
    false,
    'Prompt must not show when browser permission is already denied'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ browserPermissionState: 'granted' })),
    false,
    'Prompt must not nag when browser permission is already granted'
  );
  assert.equal(
    shouldShowFirstVisitLocationPrompt(makeBaseEligibility({ hasActiveCoords: true })),
    false,
    'Prompt must not show when active GPS coords exist'
  );
  console.log('  [PASS] All 14 first-visit eligibility & suppression scenarios passed');

  // 6. Zero auto-geolocation on load & explicit action labels
  const bannerSrc = readFile('src/components/location/FirstVisitLocationBanner.tsx');
  assert.ok(
    !bannerSrc.includes('getCurrentPosition') && !bannerSrc.includes('watchPosition'),
    'FirstVisitLocationBanner must never directly call navigator.geolocation on mount or render'
  );
  assert.ok(
    bannerSrc.includes('Enable my location') && bannerSrc.includes('Not now'),
    'FirstVisitLocationBanner must expose exact "Enable my location" and "Not now" actions'
  );

  const modalSrc = readFile('src/components/location/GpsConsentModal.tsx');
  assert.ok(
    modalSrc.includes('Enable my location') && modalSrc.includes('Not now'),
    'GpsConsentModal must expose consistent "Enable my location" and "Not now" actions'
  );

  const contextSrc = readFile('src/components/location/LocationIntelligenceContext.tsx');
  assert.ok(
    contextSrc.includes('stopForegroundWatch()') && contextSrc.includes('setActiveCoords(null)'),
    'Logout / opt-out / revocation must immediately terminate GPS watcher and clear coords'
  );
  assert.ok(
    contextSrc.includes("consentStatus: 'DENIED'") && contextSrc.includes("consentStatus: 'REVOKED'"),
    'Browser denial and revocation must persist server-side via /api/location/consent'
  );
  console.log('  [PASS] Zero auto-geolocation on mount; explicit user action & revocation lifecycle verified');

  // 7. Accessible later opt-in entry points & GA4 coordinate safety
  const footerSrc = readFile('src/components/layout/Footer.tsx');
  const headerSrc = readFile('src/components/layout/Header.tsx');
  const prefsSrc = readFile('app/account/preferences/page.tsx');
  assert.ok(
    footerSrc.includes('footer-location-enable-btn') && footerSrc.includes('footer-location-manage-btn'),
    'Footer must provide accessible location enable/manage controls'
  );
  assert.ok(
    headerSrc.includes("href: '/nearby'"),
    'Header Explore menu must link to Nearby Properties'
  );
  assert.ok(
    prefsSrc.includes('enable-gps-preferences-btn') && prefsSrc.includes('revoke-gps-preferences-btn'),
    'Account Preferences must allow both enabling and revoking GPS'
  );

  const gaSrc = readFile('src/components/analytics/GoogleAnalytics.tsx');
  assert.ok(
    !gaSrc.includes('latitude') && !gaSrc.includes('longitude') && !gaSrc.includes('geolocation'),
    'GA4 integration must never transmit raw GPS coordinates'
  );
  console.log('  [PASS] Later opt-in entry points (Header, Footer, Account Preferences) & GA4 privacy verified');

  // 8. API route schemas accept FIRST_VISIT_BANNER
  const consentRouteSrc = readFile('app/api/location/consent/route.ts');
  const gpsRouteSrc = readFile('app/api/location/gps/route.ts');
  assert.ok(
    consentRouteSrc.includes("'FIRST_VISIT_BANNER'") && gpsRouteSrc.includes("'FIRST_VISIT_BANNER'"),
    'Both /api/location/consent and /api/location/gps must accept FIRST_VISIT_BANNER triggerContext'
  );
  console.log('  [PASS] Location consent & GPS endpoints accept FIRST_VISIT_BANNER trigger context');

  console.log('\nALL UNIFIED INTELLIGENCE & FIRST-VISIT GPS CONSENT UX CHECKS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
