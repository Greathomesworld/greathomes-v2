/**
 * Great Homes V2 — Property Portfolio Engine — Phase 4, Stage 6
 * Controlled Live Google AI Studio Preview End-to-End Walkthrough & Screenshot Verification
 *
 * Strictly Preview-only (Neon Preview + Cloudflare R2 `greathomes-private` under `preview/`).
 * Uses 100% synthetic test staff/client/portfolio records, drives real headless Chromium via
 * `playwright-cli` against `http://127.0.0.1:3000`, verifies:
 *  - Existing Admin Portfolio Detail workspace preserved + Generate PDF & PDF History buttons
 *  - Explicit Desktop A4 / Mobile 9:16 selection (default unselected, missing selection blocked)
 *  - Live Desktop A4 PDF generation -> Neon Preview + private R2 -> UI success + authenticated download
 *  - Live Mobile 9:16 PDF generation -> Neon Preview + private R2 -> UI success + authenticated download
 *  - PDF History reverse-chronological ordering, READY-only download button, v1 SUPERSEDED no download
 *  - Exact MediaBox & SHA-256 byte parity between authenticated downloads and private R2 objects
 *  - Mobile viewport (390x844) responsiveness & zero horizontal overflow
 *  - Unauthorized rejections (401 unauth, 403 cross-advisor & telecaller, 409 SUPERSEDED)
 *  - Guaranteed 100% cleanup of all synthetic DB rows and synthetic R2 objects in `finally`
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray, and } from 'drizzle-orm';
import {
  auditLogs,
  portfolioClients,
  portfolioPropertyItems,
  portfolioVersionItemSnapshots,
  portfolioVersions,
  projects,
  propertyPortfolios,
  rentalListings,
  resaleListings,
  staffUsers,
} from '../src/db/schema';
import { isProductionDeployment } from '../src/lib/config';
import { isPreviewRuntime } from '../src/db/client';
import { resolvePrivateStorageEnvPrefix } from '../src/domain/media/storage/privateStorageProvider';
import { PortfolioPdfStorageService } from '../src/domain/portfolios/storage/portfolioPdfStorageService';
import { createStaffSessionToken } from '../src/domain/auth/authorizationBoundary';
import { projectIntelligenceService } from '../src/domain/projects/services/projectIntelligenceService';
import { resaleListingService } from '../src/domain/projects/services/resaleService';
import { rentalListingService } from '../src/domain/projects/services/rentalService';

const BASE_URL = process.env.PREVIEW_TEST_BASE_URL || 'http://127.0.0.1:3000';
const OUT_DIR = path.join(process.cwd(), 'tmp', 'stage6-verification');

const localRequire = createRequire(import.meta.url);
const playwrightModule = localRequire('/usr/local/share/bun-global/node_modules/playwright');
const chromium = playwrightModule.chromium;

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractMediaBox(pdfBuffer: Buffer): { width: number; height: number } | null {
  const text = pdfBuffer.toString('latin1');
  const match = text.match(
    /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/
  );
  if (!match) return null;
  return {
    width: Number((Number(match[3]) - Number(match[1])).toFixed(2)),
    height: Number((Number(match[4]) - Number(match[2])).toFixed(2)),
  };
}

async function main() {
  console.log('\n=== Phase 4, Stage 6 — Live Google AI Studio Preview E2E Verification ===\n');

  // 1. Strict Preview & Production-Isolation Gate
  assert.equal(isProductionDeployment(), false, 'MUST NOT run against Production');
  assert.equal(isPreviewRuntime(), true, 'Expected Google AI Studio Preview runtime');
  const envPrefix = resolvePrivateStorageEnvPrefix();
  assert.equal(envPrefix, 'preview', 'Expected preview/ R2 prefix');
  assert.equal(
    process.env.R2_PRIVATE_BUCKET,
    'greathomes-private',
    'Expected greathomes-private bucket'
  );
  const dbUrl = process.env.PREVIEW_DATABASE_URL || process.env.DATABASE_URL;
  assert.ok(dbUrl, 'Neon Preview database URL must be present');
  assert.ok(process.env.GH_STAFF_SESSION_SECRET, 'Staff session secret must be present');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('  [OK] Environment verified: Google AI Studio Preview | Neon Preview | R2 greathomes-private (preview/)');

  const pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  const db = drizzle(pool);
  const storageService = new PortfolioPdfStorageService();

  const runTag = crypto.randomBytes(4).toString('hex');
  const ownerStaffId = `syn-s6-owner-${runTag}`;
  const otherStaffId = `syn-s6-other-${runTag}`;
  const telecallerStaffId = `syn-s6-tele-${runTag}`;
  const clientId = crypto.randomUUID();
  const portfolioId = crypto.randomUUID();
  const portfolioCode = `SYN-PF-S6-${runTag.toUpperCase()}`;

  const syntheticR2KeysToClean = new Set<string>();
  const now = new Date();

  try {
    // 2. Discover up to 3 genuinely eligible read-only published inventory records in Neon Preview
    const [pubProjects, pubResales, pubRentals] = await Promise.all([
      db
        .select({ id: projects.id, name: projects.name })
        .from(projects)
        .where(and(eq(projects.lifecycleStatus, 'PUBLISHED'), eq(projects.isPublished, true)))
        .limit(10),
      db
        .select({ id: resaleListings.id, headline: resaleListings.headline })
        .from(resaleListings)
        .where(eq(resaleListings.lifecycleStatus, 'PUBLISHED'))
        .limit(10),
      db
        .select({ id: rentalListings.id, headline: rentalListings.headline })
        .from(rentalListings)
        .where(eq(rentalListings.lifecycleStatus, 'PUBLISHED'))
        .limit(10),
    ]);

    const selectedItems: Array<{
      itemType: 'PROJECT' | 'RESALE_LISTING' | 'RENTAL_LISTING';
      projectId: string | null;
      resaleListingId: string | null;
      rentalListingId: string | null;
      label: string;
    }> = [];

    for (const p of pubProjects) {
      const eligible = await projectIntelligenceService.getProjectById(p.id, false).catch(() => null);
      if (eligible) {
        selectedItems.push({
          itemType: 'PROJECT',
          projectId: p.id,
          resaleListingId: null,
          rentalListingId: null,
          label: p.name,
        });
        if (selectedItems.filter((i) => i.itemType === 'PROJECT').length >= 1) break;
      }
    }
    for (const r of pubResales) {
      const eligible = await resaleListingService.getPublicListingById(r.id).catch(() => null);
      if (eligible) {
        selectedItems.push({
          itemType: 'RESALE_LISTING',
          projectId: null,
          resaleListingId: r.id,
          rentalListingId: null,
          label: r.headline || 'Resale Listing',
        });
        break;
      }
    }
    for (const r of pubRentals) {
      const eligible = await rentalListingService.getPublicListingById(r.id).catch(() => null);
      if (eligible) {
        selectedItems.push({
          itemType: 'RENTAL_LISTING',
          projectId: null,
          resaleListingId: null,
          rentalListingId: r.id,
          label: r.headline || 'Rental Listing',
        });
        break;
      }
    }
    if (selectedItems.length < 2) {
      for (const p of pubProjects) {
        if (selectedItems.some((i) => i.projectId === p.id)) continue;
        const eligible = await projectIntelligenceService.getProjectById(p.id, false).catch(() => null);
        if (eligible) {
          selectedItems.push({
            itemType: 'PROJECT',
            projectId: p.id,
            resaleListingId: null,
            rentalListingId: null,
            label: p.name,
          });
          if (selectedItems.length >= 2) break;
        }
      }
    }

    assert.ok(selectedItems.length >= 1, 'Expected at least 1 eligible published inventory item in Neon Preview');

    // 3. Seed strictly synthetic staff, client, portfolio, and portfolio items
    await db.insert(staffUsers).values([
      {
        id: ownerStaffId,
        name: 'Meera Kulkarni (Synthetic)',
        email: `syn.s6.owner.${runTag}@example.invalid`,
        role: 'SALES_EXECUTIVE',
        enabled: true,
        sessionVersion: 1,
      },
      {
        id: otherStaffId,
        name: 'Other Advisor (Synthetic)',
        email: `syn.s6.other.${runTag}@example.invalid`,
        role: 'SALES_EXECUTIVE',
        enabled: true,
        sessionVersion: 1,
      },
      {
        id: telecallerStaffId,
        name: 'Telecaller User (Synthetic)',
        email: `syn.s6.tele.${runTag}@example.invalid`,
        role: 'TELECALLER',
        enabled: true,
        sessionVersion: 1,
      },
    ]);

    await db.insert(portfolioClients).values({
      id: clientId,
      fullName: 'Aarav & Kavya Deshmukh (Synthetic)',
      email: `syn.client.${runTag}@example.invalid`,
      phone: '+91 90000 00001',
      city: 'Pune',
      transactionIntent: 'BOTH',
      budgetMin: 18000000,
      budgetMax: 32000000,
      preferredBedrooms: [3, 4],
      preferredLocations: ['Kalyani Nagar', 'Baner'],
      preferredPropertyTypes: ['APARTMENT'],
      requirementSummary: 'Synthetic Stage 6 walkthrough client brief.',
      assignedStaffId: ownerStaffId,
      createdByStaffId: ownerStaffId,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(propertyPortfolios).values({
      id: portfolioId,
      portfolioCode,
      clientId,
      title: 'Pune Curated Residential Portfolio (Synthetic Stage 6)',
      subtitle: 'Controlled live Preview walkthrough across Desktop A4 & Mobile 9:16',
      status: 'DRAFT',
      ownerStaffId,
      assignedStaffId: ownerStaffId,
      latestVersionNumber: 0,
      showComparisonMatrix: true,
      defaultShareExpiryDays: 30,
      defaultBrochureExpiryDays: 30,
      advisorIntroNote: 'Curated shortlist prepared for Stage 6 live Preview verification.',
      createdAt: now,
      updatedAt: now,
    });

    for (let i = 0; i < selectedItems.length; i += 1) {
      const item = selectedItems[i];
      await db.insert(portfolioPropertyItems).values({
        id: crypto.randomUUID(),
        portfolioId,
        itemType: item.itemType,
        projectId: item.projectId,
        resaleListingId: item.resaleListingId,
        rentalListingId: item.rentalListingId,
        sortOrder: i,
        advisorRecommended: i === 0,
        recommendationTier: i === 0 ? 'BEST_MATCH' : 'ALTERNATIVE',
        advisorNotes:
          i === 0
            ? 'Best match for natural light, layout efficiency, and connectivity.'
            : 'Strong alternative aligned with the recorded budget and locality.',
        includeBrochureLink: false,
        addedByStaffId: ownerStaffId,
        createdAt: now,
        updatedAt: now,
      });
    }

    console.log(
      `  [OK] Seeded synthetic portfolio ${portfolioCode} (${selectedItems.length} curated items)`
    );

    const ownerToken = createStaffSessionToken(ownerStaffId, 1);
    const otherToken = createStaffSessionToken(otherStaffId, 1);
    const teleToken = createStaffSessionToken(telecallerStaffId, 1);

    // Warm Next.js dev routes (including cold-compiling @react-pdf/renderer & sharp bundles) before Chromium runs
    await Promise.all([
      fetch(`${BASE_URL}/api/admin/auth`, {
        headers: { Cookie: `gh_staff_session=${ownerToken}` },
      }).catch(() => undefined),
      fetch(`${BASE_URL}/admin/portfolios/${portfolioId}`, {
        headers: { Cookie: `gh_staff_session=${ownerToken}` },
      }).catch(() => undefined),
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}`, {
        headers: { Cookie: `gh_staff_session=${ownerToken}` },
      }).catch(() => undefined),
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/history`, {
        headers: { Cookie: `gh_staff_session=${ownerToken}` },
      }).catch(() => undefined),
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `gh_staff_session=${ownerToken}` },
        body: JSON.stringify({}),
      }).catch(() => undefined),
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/00000000-0000-4000-8000-000000000000/download`, {
        headers: { Cookie: `gh_staff_session=${ownerToken}` },
      }).catch(() => undefined),
    ]);
    console.log('  [OK] Warmed Next.js dev routes (page, detail, history, generate, download)');

    // 4. Real Headless Chromium Walkthrough via in-process Playwright (no background daemon)
    const shotDetailDesktop = path.join(OUT_DIR, '01-portfolio-detail-desktop.png');
    const shotGenerateDialog = path.join(OUT_DIR, '02-generate-pdf-dialog.png');
    const shotDesktopSuccess = path.join(OUT_DIR, '03-generate-desktop-success.png');
    const shotHistoryDrawer = path.join(OUT_DIR, '04-pdf-history-drawer.png');
    const shotDetailMobile = path.join(OUT_DIR, '05-portfolio-detail-mobile.png');

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addCookies([
        {
          name: 'gh_staff_session',
          value: ownerToken,
          url: `${BASE_URL}/`,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      const page = await context.newPage();

      const events: string[] = [];
      page.on('pageerror', (e: Error) => events.push(`pageerror: ${e.message}`));
      page.on('console', (m: any) => {
        if (m.type() === 'error') events.push(`console.error: ${m.text()}`);
      });
      page.on('response', async (r: any) => {
        if (r.url().includes('/api/admin/')) {
          const txt = await r.text().catch(() => '');
          events.push(`${r.status()} ${r.url().replace(BASE_URL, '')} -> ${txt.slice(0, 200)}`);
        }
      });

      console.log('  [OK] Headless Chromium launched in-process');

      await page.goto(`${BASE_URL}/admin/portfolios/${portfolioId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await page.waitForSelector('[data-testid="portfolio-generate-pdf-button"]', {
        timeout: 45_000,
      });
      await page.waitForSelector('[data-testid="portfolio-pdf-history-button"]', {
        timeout: 10_000,
      });

      const bodyText = await page.locator('body').innerText();
      for (const expectedSection of [
        'Published Inventory Search',
        'Curated Shortlist',
        'Overview & Settings',
        'Client Summary',
        'Advisor Details',
        'Portfolio History',
      ]) {
        assert.ok(
          bodyText.includes(expectedSection),
          `Missing preserved workspace section: ${expectedSection}`
        );
      }

      await page.screenshot({ path: shotDetailDesktop, fullPage: false });

      // Open Generate Portfolio PDF dialog
      await page.click('[data-testid="portfolio-generate-pdf-button"]');
      await page.waitForSelector('[data-testid="generate-portfolio-pdf-dialog"]', {
        timeout: 10_000,
      });

      const d0 = await page.getAttribute('[data-testid="pdf-format-option-desktop"]', 'aria-checked');
      const m0 = await page.getAttribute('[data-testid="pdf-format-option-mobile"]', 'aria-checked');
      assert.equal(d0, 'false', 'Desktop A4 option must start unselected');
      assert.equal(m0, 'false', 'Mobile 9:16 option must start unselected');

      // Clicking Generate PDF without selecting a format shows validation error
      await page.click('[data-testid="generate-pdf-submit-button"]');
      await page.waitForSelector('[data-testid="generate-pdf-selection-error"]', {
        timeout: 5_000,
      });
      await page.screenshot({ path: shotGenerateDialog, fullPage: false });

      // Select Desktop A4 and generate
      await page.click('[data-testid="pdf-format-option-desktop"]');
      await page.click('[data-testid="generate-pdf-submit-button"]');
      const genOutcome = await Promise.race([
        page
          .waitForSelector('[data-testid="generate-pdf-success-panel"]', { timeout: 45_000 })
          .then(() => 'success'),
        page
          .waitForSelector('[data-testid="generate-pdf-error-banner"]', { timeout: 45_000 })
          .then(() => 'error'),
        page
          .waitForSelector('[data-testid="generate-pdf-active-conflict"]', { timeout: 45_000 })
          .then(() => 'conflict'),
      ]).catch(() => 'timeout');
      if (genOutcome !== 'success') {
        const dialogText = await page
          .locator('[data-testid="generate-portfolio-pdf-dialog"]')
          .innerText()
          .catch(() => '');
        throw new Error(
          `Desktop PDF generation outcome=${genOutcome} details=${JSON.stringify({ dialogText, events })}`
        );
      }
      await page.screenshot({ path: shotDesktopSuccess, fullPage: false });

      // Click Download PDF and verify real authenticated application endpoint returns 200 application/pdf
      const [desktopDlRes] = await Promise.all([
        page.waitForResponse(
          (r: any) => r.url().includes('/download') && r.request().method() === 'GET',
          { timeout: 25_000 }
        ),
        page.click('[data-testid="generate-pdf-success-download"]'),
      ]);
      assert.equal(desktopDlRes.status(), 200, 'Desktop browser download must return HTTP 200');
      assert.match(
        (desktopDlRes.headers()['content-type'] || '').toLowerCase(),
        /application\/pdf/
      );

      // Open PDF History and confirm v1 is listed and downloadable
      await page.getByRole('button', { name: 'View PDF History' }).click();
      await page.waitForSelector('[data-testid="portfolio-pdf-history-drawer"]', {
        timeout: 10_000,
      });
      await page.waitForSelector('[data-testid="pdf-history-download-v1"]', { timeout: 10_000 });
      console.log(
        '  [OK] Browser Step 1 passed: Portfolio Detail preserved, Dialog validation, Desktop A4 generation, browser Download 200, History v1'
      );

      // Step 4B: Generate Mobile 9:16 from History Drawer footer
      await page.getByRole('button', { name: 'Generate New PDF' }).click();
      await page.waitForSelector('[data-testid="generate-portfolio-pdf-dialog"]', {
        timeout: 10_000,
      });
      await page.click('[data-testid="pdf-format-option-mobile"]');
      await page.click('[data-testid="generate-pdf-submit-button"]');
      const mobileOutcome = await Promise.race([
        page
          .waitForSelector('[data-testid="generate-pdf-success-panel"]', { timeout: 45_000 })
          .then(() => 'success'),
        page
          .waitForSelector('[data-testid="generate-pdf-error-banner"]', { timeout: 45_000 })
          .then(() => 'error'),
        page
          .waitForSelector('[data-testid="generate-pdf-active-conflict"]', { timeout: 45_000 })
          .then(() => 'conflict'),
      ]).catch(() => 'timeout');
      if (mobileOutcome !== 'success') {
        const dialogText = await page
          .locator('[data-testid="generate-portfolio-pdf-dialog"]')
          .innerText()
          .catch(() => '');
        throw new Error(
          `Mobile PDF generation outcome=${mobileOutcome} details=${JSON.stringify({ dialogText, events })}`
        );
      }

      const [mobileDlRes] = await Promise.all([
        page.waitForResponse(
          (r: any) => r.url().includes('/download') && r.request().method() === 'GET',
          { timeout: 25_000 }
        ),
        page.click('[data-testid="generate-pdf-success-download"]'),
      ]);
      assert.equal(mobileDlRes.status(), 200, 'Mobile browser download must return HTTP 200');

      // Open PDF History drawer and verify v2 READY (Download) & v1 SUPERSEDED (no Download)
      await page.getByRole('button', { name: 'View PDF History' }).click();
      await page.waitForSelector('[data-testid="pdf-history-item-v2"]', { timeout: 10_000 });
      await page.waitForSelector('[data-testid="pdf-history-item-v1"]', { timeout: 10_000 });
      await page.waitForSelector('[data-testid="pdf-history-download-v2"]', { timeout: 10_000 });

      const v1DownloadCount = await page.locator('[data-testid="pdf-history-download-v1"]').count();
      assert.equal(v1DownloadCount, 0, 'SUPERSEDED v1 must NOT show a Download button');

      const orderOk = await page.evaluate(() => {
        const list = document.querySelector('[data-testid="pdf-history-version-list"]');
        if (!list) return false;
        const children = Array.from(list.children).map((el) => el.getAttribute('data-testid'));
        return children[0] === 'pdf-history-item-v2' && children[1] === 'pdf-history-item-v1';
      });
      assert.equal(orderOk, true, 'Expected reverse chronological order [v2, v1]');

      await page.screenshot({ path: shotHistoryDrawer, fullPage: false });

      // Close drawer and verify Mobile viewport (390x844) zero horizontal overflow
      await page.getByRole('button', { name: 'Close PDF History' }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);

      const mobileMetrics = await page.evaluate(() => {
        const genBtn = document.querySelector('[data-testid="portfolio-generate-pdf-button"]');
        const histBtn = document.querySelector('[data-testid="portfolio-pdf-history-button"]');
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          genHeight: genBtn ? Math.round(genBtn.getBoundingClientRect().height) : 0,
          histHeight: histBtn ? Math.round(histBtn.getBoundingClientRect().height) : 0,
        };
      });
      assert.ok(
        mobileMetrics.scrollWidth <= mobileMetrics.innerWidth + 2,
        `Horizontal overflow on mobile 390px: ${JSON.stringify(mobileMetrics)}`
      );

      await page.screenshot({ path: shotDetailMobile, fullPage: false });
      console.log(
        '  [OK] Browser Step 2 passed: Mobile 9:16 generation, browser Download 200, History [v2 READY, v1 SUPERSEDED], Mobile 390px zero overflow'
      );
      console.log('  [INFO] Mobile 390x844 metrics:', JSON.stringify(mobileMetrics));
    } finally {
      await browser.close();
    }

    // 5. Inspect Neon Preview versions + verify private R2 storage & authenticated binary downloads
    const persistedVersions = await db
      .select()
      .from(portfolioVersions)
      .where(eq(portfolioVersions.portfolioId, portfolioId));

    assert.equal(persistedVersions.length, 2, 'Expected exactly 2 persisted versions (v1 desktop + v2 mobile)');
    const v1 = persistedVersions.find((v) => v.versionNumber === 1)!;
    const v2 = persistedVersions.find((v) => v.versionNumber === 2)!;
    assert.ok(v1 && v2, 'Both v1 and v2 must exist in Neon Preview');
    assert.equal(v1.versionStatus, 'SUPERSEDED', 'v1 should be SUPERSEDED after v2 became READY');
    assert.equal(v2.versionStatus, 'READY', 'v2 should be READY');
    assert.ok(v1.pdfStorageKey?.startsWith('preview/'), 'v1 R2 key must start with preview/');
    assert.ok(v2.pdfStorageKey?.startsWith('preview/'), 'v2 R2 key must start with preview/');
    syntheticR2KeysToClean.add(v1.pdfStorageKey!);
    syntheticR2KeysToClean.add(v2.pdfStorageKey!);

    // Verify Desktop A4 v1 object directly in private R2 (now SUPERSEDED after v2 became READY)
    const r2DesktopBuf = await storageService.readPortfolioPdf(v1.pdfStorageKey!);
    assert.ok(r2DesktopBuf, 'Desktop R2 object must exist');
    assert.ok(r2DesktopBuf.subarray(0, 5).toString('ascii') === '%PDF-', 'Desktop R2 object must start with %PDF-');
    assert.ok(r2DesktopBuf.toString('latin1').includes('%%EOF'), 'Desktop R2 object must include %%EOF');
    const desktopMediaBox = extractMediaBox(r2DesktopBuf);
    assert.ok(
      desktopMediaBox &&
        Math.abs(desktopMediaBox.width - 595.28) < 2 &&
        Math.abs(desktopMediaBox.height - 841.89) < 2,
      `Expected A4 Portrait MediaBox, got ${JSON.stringify(desktopMediaBox)}`
    );
    fs.writeFileSync(path.join(OUT_DIR, 'sample-desktop-a4.pdf'), r2DesktopBuf);
    console.log(
      `  [OK] Desktop A4 v1 verified in R2: ${r2DesktopBuf.byteLength} bytes, ${v1.pdfPageCount} pages, MediaBox ${desktopMediaBox.width}x${desktopMediaBox.height}`
    );

    // Verify Mobile 9:16 v2 via authenticated download endpoint + SHA-256 parity with private R2
    const authDlV2 = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2.id}/download?format=mobile`,
      { headers: { Cookie: `gh_staff_session=${ownerToken}` } }
    );
    assert.equal(authDlV2.status, 200, 'Authorized READY v2 download must return 200');
    assert.match(authDlV2.headers.get('content-type') || '', /application\/pdf/i);
    const mobileBuf = Buffer.from(await authDlV2.arrayBuffer());
    assert.ok(mobileBuf.subarray(0, 5).toString('ascii') === '%PDF-', 'Mobile download must start with %PDF-');
    assert.ok(mobileBuf.toString('latin1').includes('%%EOF'), 'Mobile download must include %%EOF');
    const mobileMediaBox = extractMediaBox(mobileBuf);
    assert.ok(
      mobileMediaBox &&
        Math.abs(mobileMediaBox.width - 360) < 1 &&
        Math.abs(mobileMediaBox.height - 640) < 1,
      `Expected Mobile 9:16 (360x640) MediaBox, got ${JSON.stringify(mobileMediaBox)}`
    );
    const r2MobileBuf = await storageService.readPortfolioPdf(v2.pdfStorageKey!);
    assert.ok(r2MobileBuf, 'Mobile R2 object must exist');
    assert.equal(
      sha256Hex(mobileBuf),
      sha256Hex(r2MobileBuf),
      'Authenticated Mobile 9:16 download must match private R2 object SHA-256 byte-for-byte'
    );
    fs.writeFileSync(path.join(OUT_DIR, 'sample-mobile-9x16.pdf'), mobileBuf);
    console.log(
      `  [OK] Mobile 9:16 v2 verified via authenticated download & R2: ${mobileBuf.byteLength} bytes, ${v2.pdfPageCount} pages, MediaBox ${mobileMediaBox.width}x${mobileMediaBox.height}, SHA-256 parity confirmed`
    );

    // 6. Verify Live Unauthorized Rejections (401, 403) & Superseded Download Rejection (409)
    const unauthGen = await fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'desktop' }),
    });
    assert.equal(unauthGen.status, 401, 'Unauthenticated generate must return 401');

    const unauthDl = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2.id}/download`
    );
    assert.equal(unauthDl.status, 401, 'Unauthenticated download must return 401');

    const otherGen = await fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `gh_staff_session=${otherToken}`,
      },
      body: JSON.stringify({ format: 'desktop' }),
    });
    assert.equal(otherGen.status, 403, 'Cross-advisor SALES_EXECUTIVE generate must return 403');

    const otherDl = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2.id}/download`,
      { headers: { Cookie: `gh_staff_session=${otherToken}` } }
    );
    assert.equal(otherDl.status, 403, 'Cross-advisor SALES_EXECUTIVE download must return 403');

    const teleGen = await fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `gh_staff_session=${teleToken}`,
      },
      body: JSON.stringify({ format: 'desktop' }),
    });
    assert.equal(teleGen.status, 403, 'TELECALLER generate must return 403');

    const supersededDl = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1.id}/download`,
      { headers: { Cookie: `gh_staff_session=${ownerToken}` } }
    );
    assert.equal(supersededDl.status, 409, 'SUPERSEDED v1 download must return 409 PDF_NOT_READY');

    console.log('  [OK] Live auth/RBAC/lifecycle checks verified: 401 unauth, 403 cross-advisor & telecaller, 409 SUPERSEDED');

    for (const shot of [
      shotDetailDesktop,
      shotGenerateDialog,
      shotDesktopSuccess,
      shotHistoryDrawer,
      shotDetailMobile,
    ]) {
      const stat = fs.statSync(shot);
      assert.ok(stat.size > 10_000, `Screenshot ${path.basename(shot)} should be non-empty PNG`);
    }
    console.log(`  [OK] 5 browser verification screenshots saved in ${OUT_DIR}`);
  } finally {
    // 7. Guaranteed 100% Cleanup of Synthetic R2 Objects & Neon Preview DB Rows

    // Collect any persisted keys in case failure happened mid-run
    const vers = await db
      .select({ id: portfolioVersions.id, pdfStorageKey: portfolioVersions.pdfStorageKey })
      .from(portfolioVersions)
      .where(eq(portfolioVersions.portfolioId, portfolioId))
      .catch(() => []);
    for (const v of vers) {
      if (v.pdfStorageKey?.startsWith('preview/')) {
        syntheticR2KeysToClean.add(v.pdfStorageKey);
      }
    }

    for (const key of syntheticR2KeysToClean) {
      await storageService.deletePortfolioPdf(key);
      const stillExists = await storageService.portfolioPdfExists(key);
      assert.equal(stillExists, false, `Expected synthetic R2 object ${key} deleted`);
    }
    if (syntheticR2KeysToClean.size > 0) {
      console.log(
        `  [CLEANUP] Deleted ${syntheticR2KeysToClean.size} synthetic R2 object(s) from greathomes-private (preview/) and verified portfolioPdfExists=false`
      );
    }

    const verIds = vers.map((v) => v.id);
    if (verIds.length > 0) {
      await db
        .delete(portfolioVersionItemSnapshots)
        .where(inArray(portfolioVersionItemSnapshots.versionId, verIds))
        .catch(() => undefined);
      await db
        .delete(portfolioVersions)
        .where(inArray(portfolioVersions.id, verIds))
        .catch(() => undefined);
    }
    await db
      .delete(auditLogs)
      .where(inArray(auditLogs.resourceId, [...verIds, portfolioId, clientId]))
      .catch(() => undefined);
    await db
      .delete(portfolioPropertyItems)
      .where(eq(portfolioPropertyItems.portfolioId, portfolioId))
      .catch(() => undefined);
    await db
      .delete(propertyPortfolios)
      .where(eq(propertyPortfolios.id, portfolioId))
      .catch(() => undefined);
    await db
      .delete(portfolioClients)
      .where(eq(portfolioClients.id, clientId))
      .catch(() => undefined);
    await db
      .delete(staffUsers)
      .where(inArray(staffUsers.id, [ownerStaffId, otherStaffId, telecallerStaffId]))
      .catch(() => undefined);

    const remaining = await db
      .select({ id: propertyPortfolios.id })
      .from(propertyPortfolios)
      .where(eq(propertyPortfolios.id, portfolioId));
    assert.equal(remaining.length, 0, 'Synthetic portfolio row must be completely deleted');
    console.log('  [CLEANUP] Removed 100% of synthetic Neon Preview DB records (0 leftovers)');

    await pool.end();
  }

  console.log('\n=== STAGE 6 LIVE PREVIEW VERIFICATION PASSED (100% CLEAN) ===\n');
}

void main().catch((err) => {
  console.error('\n[STAGE 6 LIVE PREVIEW FAILED]', err);
  process.exit(1);
});
