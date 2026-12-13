/**
 * Great Homes V2 — Property Portfolio Engine — Phase 4, Stage 5
 * Controlled Live Preview End-to-End Verification (Google AI Studio + Neon Preview + Cloudflare R2)
 *
 * Strictly Preview-only (`isProductionDeployment() === false`, `envPrefix === 'preview'`,
 * `greathomes-private`). Uses 100% synthetic, PII-free test records, exercises live HTTP
 * requests against the running Next.js server (`http://127.0.0.1:3000`), verifies real
 * Neon Preview DB persistence + real Cloudflare R2 `greathomes-private` (`preview/`) upload,
 * streaming download, SHA-256 byte equality, RBAC/ownership rejections, idempotency,
 * concurrent duplicate protection, and cleans up ALL synthetic DB & R2 artifacts in `finally`.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, inArray } from 'drizzle-orm';
import {
  auditLogs,
  portfolioClients,
  portfolioVersionItemSnapshots,
  portfolioVersions,
  propertyPortfolios,
  staffUsers,
} from '../src/db/schema';
import { isProductionDeployment } from '../src/lib/config';
import { isPreviewRuntime } from '../src/db/client';
import { resolvePrivateStorageEnvPrefix } from '../src/domain/media/storage/privateStorageProvider';
import { PortfolioPdfStorageService } from '../src/domain/portfolios/storage/portfolioPdfStorageService';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
} from '../src/domain/portfolios/pdf/portfolioPdfTypes';
import { createStaffSessionToken } from '../src/domain/auth/authorizationBoundary';

const BASE_URL = process.env.PREVIEW_TEST_BASE_URL || 'http://127.0.0.1:3000';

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

async function waitForServer(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Live Preview server on ${BASE_URL} did not become reachable within ${timeoutMs}ms`);
}

async function main() {
  console.log('=== Great Homes V2 — Phase 4, Stage 5 Live Preview End-to-End Verification ===');

  // 1. Environment & Production Isolation Safety Gate
  assert.equal(isProductionDeployment(), false, 'MUST NOT run against Production');
  assert.equal(isPreviewRuntime(), true, 'Expected Preview runtime');
  const envPrefix = resolvePrivateStorageEnvPrefix();
  assert.equal(envPrefix, 'preview', 'Expected preview envPrefix');
  assert.equal(process.env.R2_PRIVATE_BUCKET, 'greathomes-private', 'Expected greathomes-private bucket');
  const dbUrl = process.env.PREVIEW_DATABASE_URL || process.env.DATABASE_URL;
  assert.ok(dbUrl, 'Neon Preview DB URL must be present');
  assert.ok(process.env.GH_STAFF_SESSION_SECRET, 'Staff session secret must be present');
  console.log(
    '  ENV   isProductionDeployment=false | isPreviewRuntime=true | envPrefix=preview | bucket=greathomes-private'
  );

  await waitForServer();
  console.log(`  HTTP  Live Preview server reachable on ${BASE_URL}`);

  const pool = new Pool({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  const db = drizzle(pool);
  const storageService = new PortfolioPdfStorageService();

  const runTag = crypto.randomBytes(4).toString('hex');
  const ownerStaffId = `syn-s5-owner-${runTag}`;
  const otherStaffId = `syn-s5-other-${runTag}`;
  const telecallerStaffId = `syn-s5-tele-${runTag}`;
  const clientId = crypto.randomUUID();
  const portfolioId = crypto.randomUUID();
  const v1Id = crypto.randomUUID();
  const v2Id = crypto.randomUUID();
  const portfolioCode = `SYN-PF-S5-${runTag.toUpperCase()}`;
  const uploadedKeysToClean: string[] = [];

  const now = new Date();
  const headerSnapshot = {
    portfolioId,
    portfolioCode,
    title: 'Synthetic Live Preview Portfolio — Stage 5',
    subtitle: 'Controlled end-to-end verification across Project, Resale and Rental',
    clientName: 'Synthetic Test Buyer',
    transactionIntent: 'BOTH',
    clientBudgetMin: 15000000,
    clientBudgetMax: 28000000,
    preferredLocations: ['Kalyani Nagar', 'Baner'],
    preferredBedrooms: [3, 4],
    preferredPropertyTypes: ['APARTMENT'],
    requirementSummary: 'Synthetic requirement summary for live Preview API verification.',
    advisorName: 'Synthetic Advisor Live',
    advisorRole: 'Property Advisor',
    advisorEmail: null,
    advisorPhone: null,
    advisorWhatsapp: null,
    advisorIntroNote: 'Synthetic executive overview.',
    showComparisonMatrix: true,
    generatedAtIso: now.toISOString(),
  };

  const comparisonMatrix = [
    {
      itemId: 'syn-item-1',
      itemType: 'PROJECT',
      comparisonCategory: 'PURCHASE',
      title: 'Synthetic Live Crest Residences',
      locationLabel: 'Kalyani Nagar, Pune',
      configurationLabel: '3 BHK Grande',
      carpetAreaSqft: 1485,
      areaBasisLabel: 'Carpet Area',
      displayedPriceLabel: '₹2.45 Cr',
      displayedPriceAmount: 24500000,
      pricingUnit: 'TOTAL_PRICE',
      isPriceOverride: false,
      sourcePriceLabel: '₹2.45 Cr',
      maintenanceAmount: null,
      securityDepositAmount: null,
      statusLabel: 'Under Construction',
      possessionLabel: 'Dec 2027',
      advisorRecommended: true,
      recommendationTier: 'BEST_MATCH',
      reraVerified: true,
    },
    {
      itemId: 'syn-item-2',
      itemType: 'RESALE_LISTING',
      comparisonCategory: 'PURCHASE',
      title: 'Synthetic Live Resale Residence',
      locationLabel: 'Kalyani Nagar, Pune',
      configurationLabel: '3 BHK',
      carpetAreaSqft: 1180,
      areaBasisLabel: 'Carpet Area',
      displayedPriceLabel: '₹1.55 Cr',
      displayedPriceAmount: 15500000,
      pricingUnit: 'TOTAL_PRICE',
      isPriceOverride: false,
      sourcePriceLabel: '₹1.55 Cr',
      maintenanceAmount: null,
      securityDepositAmount: null,
      statusLabel: 'Ready to Move',
      possessionLabel: 'Immediate',
      advisorRecommended: false,
      recommendationTier: null,
      reraVerified: false,
    },
    {
      itemId: 'syn-item-3',
      itemType: 'RENTAL_LISTING',
      comparisonCategory: 'RENTAL',
      title: 'Synthetic Live Veranda Court',
      locationLabel: 'Baner, Pune',
      configurationLabel: '3 BHK',
      carpetAreaSqft: 1290,
      areaBasisLabel: 'Carpet Area',
      displayedPriceLabel: '₹62,000 / mo',
      displayedPriceAmount: 62000,
      pricingUnit: 'MONTHLY_RENT',
      isPriceOverride: false,
      sourcePriceLabel: '₹62,000 / mo',
      maintenanceAmount: 5500,
      securityDepositAmount: 186000,
      statusLabel: 'Available',
      possessionLabel: 'Immediate',
      advisorRecommended: false,
      recommendationTier: null,
      reraVerified: false,
    },
  ];

  const makeItemSnapshots = (versionId: string) => [
    {
      id: crypto.randomUUID(),
      versionId,
      portfolioItemId: null,
      itemType: 'PROJECT',
      projectId: null,
      resaleListingId: null,
      rentalListingId: null,
      projectConfigurationId: null,
      sortOrder: 0,
      advisorRecommended: true,
      recommendationTier: 'BEST_MATCH',
      advisorNotes: 'Synthetic primary project option for live Preview test.',
      includeBrochureLink: false,
      displayedPriceLabel: '₹2.45 Cr',
      displayedPriceAmount: 24500000,
      isPriceOverride: false,
      priceOverrideNote: null,
      canonicalPublicUrl: '/projects/synthetic-live-crest',
      snapshotData: {
        itemType: 'PROJECT',
        title: 'Synthetic Live Crest Residences',
        subtitle: 'Synthetic Urban Spaces',
        locationLabel: 'Kalyani Nagar, Pune',
        developerName: 'Synthetic Urban Spaces',
        propertyType: 'APARTMENT',
        statusLabel: 'Under Construction',
        reraVerified: true,
        reraNumber: 'P52100099900',
        sourcePriceLabel: '₹2.45 Cr',
        sourcePriceAmount: 24500000,
        displayedPriceLabel: '₹2.45 Cr',
        displayedPriceAmount: 24500000,
        isPriceOverride: false,
        priceOverrideNote: null,
        maintenanceAmount: null,
        securityDepositAmount: null,
        possessionSummary: 'Dec 2027',
        areaSummary: '1,485 sq.ft. Carpet',
        configurationSummary: '3 BHK Grande',
        overview: 'Synthetic project snapshot for Stage 5 live Preview verification.',
        highlights: ['Low-density courtyard layout', 'EV charging ready'],
        amenities: ['Swimming Pool', 'Clubhouse', 'Fitness Studio'],
        media: [],
      },
      createdAt: now,
    },
    {
      id: crypto.randomUUID(),
      versionId,
      portfolioItemId: null,
      itemType: 'RESALE_LISTING',
      projectId: null,
      resaleListingId: null,
      rentalListingId: null,
      projectConfigurationId: null,
      sortOrder: 1,
      advisorRecommended: false,
      recommendationTier: null,
      advisorNotes: 'Synthetic resale option for live Preview test.',
      includeBrochureLink: false,
      displayedPriceLabel: '₹1.55 Cr',
      displayedPriceAmount: 15500000,
      isPriceOverride: false,
      priceOverrideNote: null,
      canonicalPublicUrl: '/resale/synthetic-live-resale',
      snapshotData: {
        itemType: 'RESALE_LISTING',
        title: 'Synthetic Live Resale Residence',
        subtitle: 'Enclave Tower A',
        locationLabel: 'Kalyani Nagar, Pune',
        propertyType: 'APARTMENT',
        statusLabel: 'Ready to Move',
        reraVerified: false,
        sourcePriceLabel: '₹1.55 Cr',
        sourcePriceAmount: 15500000,
        displayedPriceLabel: '₹1.55 Cr',
        displayedPriceAmount: 15500000,
        isPriceOverride: false,
        priceOverrideNote: null,
        maintenanceAmount: null,
        securityDepositAmount: null,
        possessionSummary: 'Immediate',
        areaSummary: '1,180 sq.ft. Carpet',
        configurationSummary: '3 BHK',
        furnishing: 'SEMI_FURNISHED',
        overview: 'Synthetic resale home snapshot for live Preview verification.',
        highlights: ['East Facing', '2 Covered Parking'],
        amenities: ['Clubhouse', '24x7 Security'],
        media: [],
      },
      createdAt: now,
    },
    {
      id: crypto.randomUUID(),
      versionId,
      portfolioItemId: null,
      itemType: 'RENTAL_LISTING',
      projectId: null,
      resaleListingId: null,
      rentalListingId: null,
      projectConfigurationId: null,
      sortOrder: 2,
      advisorRecommended: false,
      recommendationTier: null,
      advisorNotes: 'Synthetic rental option for live Preview test.',
      includeBrochureLink: false,
      displayedPriceLabel: '₹62,000 / mo',
      displayedPriceAmount: 62000,
      isPriceOverride: false,
      priceOverrideNote: null,
      canonicalPublicUrl: '/rentals/synthetic-live-veranda',
      snapshotData: {
        itemType: 'RENTAL_LISTING',
        title: 'Synthetic Live Veranda Court',
        subtitle: 'Baner, Pune',
        locationLabel: 'Baner, Pune',
        propertyType: 'APARTMENT',
        statusLabel: 'Available',
        reraVerified: false,
        sourcePriceLabel: '₹62,000 / mo',
        sourcePriceAmount: 62000,
        displayedPriceLabel: '₹62,000 / mo',
        displayedPriceAmount: 62000,
        isPriceOverride: false,
        priceOverrideNote: null,
        monthlyRentAmount: 62000,
        maintenanceAmount: 5500,
        securityDepositAmount: 186000,
        possessionSummary: 'Immediate',
        areaSummary: '1,290 sq.ft. Carpet',
        configurationSummary: '3 BHK',
        furnishing: 'FULLY_FURNISHED',
        leaseTenure: '11 Months (Renewable)',
        overview: 'Synthetic furnished rental home for live Preview verification.',
        highlights: ['Fully Furnished', '2 Covered Parking'],
        amenities: ['Swimming Pool', 'Power Backup'],
        media: [],
      },
      createdAt: now,
    },
  ];

  try {
    // Seed strictly synthetic staff, client, portfolio, and frozen GENERATING v1 in Neon Preview
    await db.insert(staffUsers).values([
      {
        id: ownerStaffId,
        email: `${ownerStaffId}@synthetic.test`,
        name: 'Synthetic Advisor Live',
        role: 'SALES_EXECUTIVE',
        enabled: true,
        sessionVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: otherStaffId,
        email: `${otherStaffId}@synthetic.test`,
        name: 'Synthetic Other Advisor',
        role: 'SALES_EXECUTIVE',
        enabled: true,
        sessionVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: telecallerStaffId,
        email: `${telecallerStaffId}@synthetic.test`,
        name: 'Synthetic Telecaller Live',
        role: 'TELECALLER',
        enabled: true,
        sessionVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await db.insert(portfolioClients).values({
      id: clientId,
      fullName: 'Synthetic Test Buyer',
      email: `synthetic.buyer.${runTag}@example.test`,
      phone: '+919999000999',
      city: 'Pune',
      transactionIntent: 'BOTH',
      assignedStaffId: ownerStaffId,
      createdByStaffId: ownerStaffId,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(propertyPortfolios).values({
      id: portfolioId,
      portfolioCode,
      clientId,
      title: 'Synthetic Live Preview Portfolio — Stage 5',
      subtitle: 'Controlled end-to-end verification across Project, Resale and Rental',
      status: 'DRAFT',
      ownerStaffId,
      assignedStaffId: ownerStaffId,
      showComparisonMatrix: true,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(portfolioVersions).values({
      id: v1Id,
      portfolioId,
      versionNumber: 1,
      versionStatus: 'GENERATING',
      portfolioHeaderSnapshot: headerSnapshot,
      comparisonMatrixSnapshot: comparisonMatrix,
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4,
      generatorVersion: GENERATOR_VERSION,
      generationStartedAt: now,
      generatedByStaffId: ownerStaffId,
      generatedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(portfolioVersionItemSnapshots).values(makeItemSnapshots(v1Id));

    const ownerToken = createStaffSessionToken(ownerStaffId, 1);
    const otherToken = createStaffSessionToken(otherStaffId, 1);
    const teleToken = createStaffSessionToken(telecallerStaffId, 1);

    // L-1: Unauthenticated POST rejected (401)
    const rUnauth = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format: 'desktop' }),
      }
    );
    assert.equal(rUnauth.status, 401);
    console.log('  PASS  L-1: Unauthenticated POST generate rejected (401)');

    // L-2: Unauthorized role TELECALLER rejected (403)
    const rTele = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${teleToken}` },
        body: JSON.stringify({ format: 'desktop' }),
      }
    );
    assert.equal(rTele.status, 403);
    console.log('  PASS  L-2: Unauthorized TELECALLER POST generate rejected (403)');

    // L-3: Cross-user SALES_EXECUTIVE rejected (403)
    const rOther = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${otherToken}` },
        body: JSON.stringify({ format: 'desktop' }),
      }
    );
    assert.equal(rOther.status, 403);
    console.log('  PASS  L-3: Cross-user SALES_EXECUTIVE POST generate rejected (403)');

    // L-4: Missing & invalid format rejected (400 INVALID_PDF_FORMAT)
    const rNoFmt = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({}),
      }
    );
    assert.equal(rNoFmt.status, 400);
    assert.equal((await rNoFmt.json()).code, 'INVALID_PDF_FORMAT');
    console.log('  PASS  L-4: Missing format rejected (400 INVALID_PDF_FORMAT)');

    // L-5: Live Desktop A4 PDF generation + live Cloudflare R2 private upload
    const rGenV1 = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ format: 'desktop' }),
      }
    );
    const genV1Body = await rGenV1.json();
    assert.equal(
      rGenV1.status,
      201,
      `Expected 201 on v1 desktop generation, got ${rGenV1.status} ${JSON.stringify(genV1Body)}`
    );
    assert.equal(rGenV1.headers.get('cache-control'), 'private, no-cache, no-store, max-age=0');
    assert.equal(genV1Body.data.format, 'DESKTOP_A4');
    assert.equal(genV1Body.data.version.versionStatus, 'READY');
    assert.equal(genV1Body.data.idempotent, false);
    assert.ok(genV1Body.data.pdfFileSizeBytes > 5000);
    assert.ok(genV1Body.data.pdfPageCount >= 5);
    assert.match(genV1Body.data.pdfChecksumSha256, /^[a-f0-9]{64}$/);
    const v1JsonStr = JSON.stringify(genV1Body);
    assert.ok(!v1JsonStr.includes('preview/portfolios/'), 'No storage key in JSON');
    assert.ok(!v1JsonStr.includes('r2.cloudflarestorage.com'), 'No R2 endpoint in JSON');
    assert.ok(!v1JsonStr.includes('X-Amz-Signature'), 'No signed URL in JSON');
    console.log(
      `  PASS  L-5: Live Desktop A4 generation succeeded (201, pages=${genV1Body.data.pdfPageCount}, bytes=${genV1Body.data.pdfFileSizeBytes}, renderMs=${genV1Body.data.renderDurationMs})`
    );

    // L-6: Verify Neon Preview DB metadata + live Cloudflare R2 greathomes-private object
    const [v1DbRow] = await db.select().from(portfolioVersions).where(eq(portfolioVersions.id, v1Id));
    assert.equal(v1DbRow.versionStatus, 'READY');
    assert.equal(v1DbRow.pdfStorageProvider, 'r2_private');
    const expectedV1Key = `preview/portfolios/${portfolioId.toLowerCase()}/v1-${v1Id.toLowerCase()}.pdf`;
    assert.equal(v1DbRow.pdfStorageKey, expectedV1Key);
    uploadedKeysToClean.push(expectedV1Key);
    const r2V1Check = await storageService.verifyPortfolioPdfChecksum(
      expectedV1Key,
      genV1Body.data.pdfChecksumSha256
    );
    assert.equal(r2V1Check.exists, true);
    assert.equal(r2V1Check.matches, true);
    assert.equal(r2V1Check.byteLength, genV1Body.data.pdfFileSizeBytes);
    console.log(
      `  PASS  L-6: Live R2 greathomes-private object verified (provider=r2_private, key=${expectedV1Key}, sha256 match)`
    );

    // L-7: Live authenticated streaming download of Desktop A4 PDF
    const rDlV1 = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download`,
      { headers: { authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(rDlV1.status, 200);
    assert.equal(rDlV1.headers.get('content-type'), 'application/pdf');
    assert.match(rDlV1.headers.get('content-disposition') || '', /^attachment; filename=".+\.pdf"/);
    assert.equal(rDlV1.headers.get('cache-control'), 'private, no-cache, no-store, max-age=0');
    assert.equal(rDlV1.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rDlV1.headers.get('x-portfolio-pdf-format'), 'DESKTOP_A4');
    const dlV1Buf = Buffer.from(await rDlV1.arrayBuffer());
    assert.equal(dlV1Buf.byteLength, genV1Body.data.pdfFileSizeBytes);
    assert.equal(sha256Hex(dlV1Buf), genV1Body.data.pdfChecksumSha256);
    assert.equal(dlV1Buf.subarray(0, 5).toString('ascii'), '%PDF-');
    const v1Box = extractMediaBox(dlV1Buf);
    assert.ok(v1Box && Math.abs(v1Box.width - 595.28) < 1 && Math.abs(v1Box.height - 841.89) < 1);
    console.log(
      `  PASS  L-7: Live Desktop A4 streaming download verified (200, A4 MediaBox=${v1Box.width}x${v1Box.height}, SHA-256 byte-exact)`
    );

    // L-8: Live download auth/RBAC/ownership/format checks
    const rDlUnauth = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download`
    );
    assert.equal(rDlUnauth.status, 401);
    const rDlTele = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download`,
      { headers: { authorization: `Bearer ${teleToken}` } }
    );
    assert.equal(rDlTele.status, 403);
    const rDlOther = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download`,
      { headers: { authorization: `Bearer ${otherToken}` } }
    );
    assert.equal(rDlOther.status, 403);
    const rDlWrongFmt = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download?format=mobile`,
      { headers: { authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(rDlWrongFmt.status, 409);
    assert.equal((await rDlWrongFmt.json()).code, 'PDF_FORMAT_MISMATCH');
    console.log(
      '  PASS  L-8: Live download rejections verified (401 unauth, 403 telecaller, 403 cross-user, 409 format mismatch)'
    );

    // L-9: Live idempotency & format immutability on READY v1
    const rIdem = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ format: 'desktop' }),
      }
    );
    assert.equal(rIdem.status, 200);
    const idemBody = await rIdem.json();
    assert.equal(idemBody.data.idempotent, true);
    assert.equal(idemBody.data.pdfChecksumSha256, genV1Body.data.pdfChecksumSha256);

    const rMismatch = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ format: 'mobile' }),
      }
    );
    assert.equal(rMismatch.status, 409);
    assert.equal((await rMismatch.json()).code, 'PDF_FORMAT_MISMATCH');
    console.log(
      '  PASS  L-9: Live idempotent retry (200 idempotent:true) & opposite-format conflict (409) verified'
    );

    // L-10: Live Mobile 9:16 concurrent generation, supersession, R2 upload & download
    await db.insert(portfolioVersions).values({
      id: v2Id,
      portfolioId,
      versionNumber: 2,
      versionStatus: 'GENERATING',
      portfolioHeaderSnapshot: headerSnapshot,
      comparisonMatrixSnapshot: comparisonMatrix,
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16,
      generatorVersion: GENERATOR_VERSION,
      generationStartedAt: new Date(),
      generatedByStaffId: ownerStaffId,
      generatedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db.insert(portfolioVersionItemSnapshots).values(makeItemSnapshots(v2Id));

    const [rConcA, rConcB] = await Promise.all([
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2Id}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ format: 'mobile' }),
      }),
      fetch(`${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2Id}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ format: 'mobile' }),
      }),
    ]);
    const [bConcA, bConcB] = await Promise.all([rConcA.json(), rConcB.json()]);
    const statuses = [rConcA.status, rConcB.status].sort((a, b) => a - b);
    assert.deepEqual(
      statuses,
      [201, 409],
      `Expected [201, 409] for concurrent live generation, got ${JSON.stringify(statuses)}`
    );
    const okV2Body = rConcA.status === 201 ? bConcA : bConcB;
    const conflictBody = rConcA.status === 409 ? bConcA : bConcB;
    assert.equal(conflictBody.code, 'VERSION_GENERATION_IN_PROGRESS');
    assert.equal(okV2Body.data.format, 'MOBILE_9_16');
    assert.equal(okV2Body.data.version.versionStatus, 'READY');

    const expectedV2Key = `preview/portfolios/${portfolioId.toLowerCase()}/v2-${v2Id.toLowerCase()}.pdf`;
    uploadedKeysToClean.push(expectedV2Key);

    const [v2DbRow] = await db.select().from(portfolioVersions).where(eq(portfolioVersions.id, v2Id));
    const [v1AfterSup] = await db.select().from(portfolioVersions).where(eq(portfolioVersions.id, v1Id));
    assert.equal(v2DbRow.versionStatus, 'READY');
    assert.equal(v2DbRow.pdfStorageProvider, 'r2_private');
    assert.equal(v2DbRow.pdfStorageKey, expectedV2Key);
    assert.equal(v1AfterSup.versionStatus, 'SUPERSEDED', 'v1 must transition to SUPERSEDED after v2 reaches READY');

    // Download v2 Mobile 9:16
    const rDlV2 = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v2Id}/download?format=mobile`,
      { headers: { authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(rDlV2.status, 200);
    assert.equal(rDlV2.headers.get('x-portfolio-pdf-format'), 'MOBILE_9_16');
    const dlV2Buf = Buffer.from(await rDlV2.arrayBuffer());
    assert.equal(sha256Hex(dlV2Buf), okV2Body.data.pdfChecksumSha256);
    const v2Box = extractMediaBox(dlV2Buf);
    assert.ok(v2Box && Math.abs(v2Box.width - 360) < 1 && Math.abs(v2Box.height - 640) < 1);

    // Download superseded v1 rejected (409 PDF_NOT_READY)
    const rDlSup = await fetch(
      `${BASE_URL}/api/admin/portfolios/${portfolioId}/versions/${v1Id}/download`,
      { headers: { authorization: `Bearer ${ownerToken}` } }
    );
    assert.equal(rDlSup.status, 409);
    assert.equal((await rDlSup.json()).code, 'PDF_NOT_READY');

    console.log(
      `  PASS  L-10: Live Mobile 9:16 concurrent protection ([201, 409]), R2 upload (pages=${okV2Body.data.pdfPageCount}, bytes=${okV2Body.data.pdfFileSizeBytes}), 360x640 download, v1 SUPERSEDED & superseded-download 409 all verified`
    );
  } finally {
    console.log('  CLEAN Cleaning up ONLY synthetic live Preview R2 objects and Neon Preview test rows...');
    for (const key of uploadedKeysToClean) {
      await storageService.deletePortfolioPdf(key);
      const stillExists = await storageService.portfolioPdfExists(key);
      assert.equal(stillExists, false, `Synthetic R2 object must be deleted: ${key}`);
    }
    await db
      .delete(auditLogs)
      .where(inArray(auditLogs.resourceId, [v1Id, v2Id, portfolioId]))
      .catch(() => undefined);
    await db
      .delete(portfolioVersionItemSnapshots)
      .where(inArray(portfolioVersionItemSnapshots.versionId, [v1Id, v2Id]))
      .catch(() => undefined);
    await db
      .delete(portfolioVersions)
      .where(eq(portfolioVersions.portfolioId, portfolioId))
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
    await pool.end();
    console.log(
      `  PASS  CLEANUP: Deleted ${uploadedKeysToClean.length} synthetic R2 objects (verified absent) and all synthetic Neon Preview DB rows`
    );
  }
  console.log('=== LIVE PREVIEW END-TO-END VERIFICATION PASSED (10/10 + CLEANUP) ===');
}

main().catch((err) => {
  console.error('LIVE PREVIEW VERIFICATION FAILED:', err);
  process.exit(1);
});
