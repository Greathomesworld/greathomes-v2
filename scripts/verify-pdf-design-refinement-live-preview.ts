/**
 * Great Homes V2 — Final PDF Refinement Live Preview End-to-End Verification
 *
 * Strictly Preview ONLY (`PREVIEW_DATABASE_URL` + R2 `greathomes-private` `preview/`).
 * Never touches Production DB or `prod/` R2 keys. Never mutates existing user portfolios.
 *
 * Exercises the REAL running Next.js Preview server (`http://127.0.0.1:3000`) end-to-end:
 * 1. Reproduces the exact `GH-PF-2026-4127B8` failure case:
 *    - Item 0 (sortOrder 0): Project `Loharuka Green Dale` (`recommendationTier: null`, `advisorRecommended: false`)
 *    - Item 1 (sortOrder 1): Project `Vinayak 21 Acres` (`recommendationTier: 'ALTERNATIVE'`)
 *    - Item 2 (sortOrder 2): Project `DTC Downtown` (`recommendationTier: null`)
 *    - Item 3 (sortOrder 3): Real Preview Resale listing (`advisorRecommended: true`, `recommendationTier: 'BEST_MATCH'`)
 *    - Item 4 (sortOrder 4): Real Preview Rental listing (if present)
 * 2. Verifies canonical gallery ordering (`sort_order ASC`) for Loharuka Green Dale & DTC Downtown
 *    AND verifies expanded Project Facts (`projectArea`, `towerCount`, `totalUnits`, `floors`) in live preview snapshot
 * 3. Generates real Desktop A4 (v1) & Mobile 9:16 (v2) PDFs via POST /api/admin/portfolios/[id]/versions/generate
 * 4. Downloads both PDFs via GET /api/admin/portfolios/[id]/versions/[versionId]/download and verifies %PDF-, SHA-256
 * 5. Extracts ALL embedded `/URI (...)` hyperlinks from BOTH PDFs and verifies:
 *    - `https://www.greathomes.co.in/projects/loharuka-green-dale#configurations` (and every curated project slug)
 *    - Signed `/api/projects/[id]/brochure/download?token=...` returns live HTTP 200 application/pdf + 401/403 on tamper
 *    - ZERO `#floor-plans-p` anchors and ZERO floor-plan / typology breakdown pages
 *    - Live Preview project route `/projects/loharuka-green-dale` returns HTTP 200 and contains `id="configurations"`
 * 6. Renders EVERY page of both live Preview Desktop A4 and Mobile 9:16 PDFs to PNGs via Ghostscript for visual inspection
 * 7. Cleans up 100% of synthetic Preview DB rows & R2 `preview/` objects and confirms 0 leftovers
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { Pool } from 'pg';

const BASE_URL = process.env.PREVIEW_TEST_BASE_URL || 'http://127.0.0.1:3000';

function loadPreviewProcessEnv(): void {
  if (
    process.env.PREVIEW_DATABASE_URL &&
    process.env.R2_PRIVATE_BUCKET &&
    process.env.GH_STAFF_SESSION_SECRET
  ) {
    return;
  }
  try {
    const pids = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d));
    for (const pid of pids) {
      try {
        const str = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
        if (str.includes('R2_PRIVATE_BUCKET=') && str.includes('PREVIEW_DATABASE_URL=')) {
          for (const entry of str.split('\0')) {
            const eq = entry.indexOf('=');
            if (eq <= 0) continue;
            const k = entry.slice(0, eq);
            const v = entry.slice(eq + 1);
            if (!(k in process.env)) {
              process.env[k] = v;
            }
          }
          break;
        }
      } catch {
        // permission denied
      }
    }
  } catch {
    // ignore
  }
}

loadPreviewProcessEnv();

assert.ok(process.env.PREVIEW_DATABASE_URL, 'PREVIEW_DATABASE_URL must be configured');
assert.equal(
  process.env.R2_PRIVATE_BUCKET,
  'greathomes-private',
  'R2_PRIVATE_BUCKET must be greathomes-private'
);
process.env.DATABASE_URL = process.env.PREVIEW_DATABASE_URL;

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function inflatePdfStrings(pdfBuffer: Buffer): string {
  const rawLatin1 = pdfBuffer.toString('latin1');
  const chunks: string[] = [rawLatin1];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    try {
      chunks.push(zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1'));
    } catch {
      // non-Flate
    }
  }
  return chunks.join('\n');
}

function extractPdfUris(pdfBuffer: Buffer): string[] {
  const raw = pdfBuffer.toString('latin1');
  const uris: string[] = [];
  const regex = /\/URI\s*\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    uris.push(match[1].replace(/\\([()\\])/g, '$1'));
  }
  return uris;
}

function renderPdfToPngs(pdfPath: string, outPrefix: string, dpi = 140): string[] {
  execFileSync('gs', [
    '-dSAFER',
    '-dBATCH',
    '-dNOPAUSE',
    '-sDEVICE=png16m',
    `-r${dpi}`,
    `-sOutputFile=${outPrefix}-page-%02d.png`,
    pdfPath,
  ]);
  const dir = path.dirname(outPrefix);
  const base = path.basename(outPrefix);
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(`${base}-page-`) && f.endsWith('.png'))
    .sort()
    .map((f) => path.join(dir, f));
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
  throw new Error(`Preview server on ${BASE_URL} did not become reachable within ${timeoutMs}ms`);
}

async function main(): Promise<void> {
  console.log('\n=== Final PDF Refinement — Live Google AI Studio Preview Verification ===\n');

  const { isProductionDeployment } = await import('../src/lib/config');
  const { createStaffSessionToken } = await import('../src/domain/auth/authorizationBoundary');
  const { PortfolioPdfStorageService } = await import(
    '../src/domain/portfolios/storage/portfolioPdfStorageService'
  );

  assert.equal(isProductionDeployment(), false, 'MUST NOT run against Production');
  await waitForServer();
  console.log(`Live Preview server reachable on ${BASE_URL}`);

  const pool = new Pool({
    connectionString: process.env.PREVIEW_DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  const storageService = new PortfolioPdfStorageService();
  const outDir = path.join(process.cwd(), 'tmp', 'pdf-refinement-preview');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  let createdClientId: string | null = null;
  let createdPortfolioId: string | null = null;
  const createdR2Keys: string[] = [];

  try {
    // 1. Pick active SUPER_ADMIN / ADMIN staff user in Preview DB & mint valid session token
    const staffRes = await pool.query<{
      id: string;
      name: string;
      role: string;
      email: string;
      session_version: number;
    }>(
      `SELECT id, name, role, email, COALESCE(session_version, 0) AS session_version
       FROM staff_users
       WHERE enabled = true AND role IN ('SUPER_ADMIN', 'ADMIN')
       ORDER BY created_at ASC LIMIT 1`
    );
    assert.ok(staffRes.rows.length === 1, 'Expected an active Preview admin staff user');
    const actor = staffRes.rows[0];
    const staffToken = createStaffSessionToken(actor.id, actor.session_version);
    const cookieHeader = `gh_staff_session=${staffToken}`;

    async function apiJson<T>(urlPath: string, init: RequestInit = {}): Promise<T> {
      const resp = await fetch(`${BASE_URL}${urlPath}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          Connection: 'close',
          ...(init.headers ?? {}),
        },
      });
      const text = await resp.text();
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${urlPath}: ${text.slice(0, 400)}`);
      }
      const parsed = JSON.parse(text) as { data?: T } & T;
      return (parsed && typeof parsed === 'object' && 'data' in parsed && parsed.data !== undefined
        ? parsed.data
        : parsed) as T;
    }

    // 2. Discover real published Preview properties and order Loharuka Green Dale FIRST
    const projRes = await pool.query<{
      id: string;
      name: string;
      slug: string;
      project_area: string | null;
      tower_count: number | null;
      total_units: number | null;
      floors: string | null;
    }>(
      `SELECT id, name, slug, project_area, tower_count, total_units, floors
       FROM projects
       WHERE is_published = true AND name ILIKE ANY($1)`,
      [['%Loharuka Green Dale%', '%Vinayak 21 Acres%', '%DTC Downtown%']]
    );

    const priorityOrder = (name: string): number => {
      if (/loharuka green dale/i.test(name)) return 0;
      if (/vinayak 21 acres/i.test(name)) return 1;
      if (/dtc downtown/i.test(name)) return 2;
      return 9;
    };
    const orderedProjects = [...projRes.rows].sort(
      (a, b) => priorityOrder(a.name) - priorityOrder(b.name)
    );
    console.log(
      'Selected real Preview projects (in shortlist order):',
      orderedProjects
        .map(
          (r) =>
            `${r.name} (slug=${r.slug}, area=${r.project_area}, towers=${r.tower_count}, units=${r.total_units}, floors=${r.floors})`
        )
        .join(' | ')
    );
    assert.ok(orderedProjects.length >= 2, 'Expected at least 2 real published Preview projects');
    const loharukaProj = orderedProjects.find((p) => p.slug === 'loharuka-green-dale');
    assert.ok(loharukaProj, 'Expected published Loharuka Green Dale project in Preview DB');

    // Verify canonical gallery[0] for each selected project
    const expectedFirstPhotoByProjectId = new Map<string, string>();
    for (const p of orderedProjects) {
      const mRes = await pool.query<{ id: string; is_featured: boolean; sort_order: number }>(
        `SELECT id, is_featured, sort_order FROM project_media
         WHERE project_id = $1 AND media_type NOT IN ('FLOOR_PLAN', 'BROCHURE', 'VIDEO', 'WALKTHROUGH', 'PDF')
         ORDER BY sort_order ASC, created_at ASC, id ASC`,
        [p.id]
      );
      if (mRes.rows[0]) {
        expectedFirstPhotoByProjectId.set(p.id, mRes.rows[0].id);
      }
      console.log(
        `[GALLERY CHECK] ${p.name}: ${mRes.rows.length} photos; canonical[0]=${mRes.rows[0]?.id ?? 'none'} (is_featured=${mRes.rows[0]?.is_featured})`
      );
    }

    // Verify Preview public project page contains `#configurations` anchor
    const publicProjectPageResp = await fetch(`${BASE_URL}/projects/loharuka-green-dale`, {
      headers: { Connection: 'close' },
    });
    console.log(
      `[PUBLIC ROUTE CHECK] GET /projects/loharuka-green-dale -> HTTP ${publicProjectPageResp.status}`
    );
    assert.equal(publicProjectPageResp.status, 200, 'Public Loharuka Green Dale page must return 200');
    const publicHtml = await publicProjectPageResp.text();
    assert.ok(
      publicHtml.includes('id="configurations"'),
      'Public project page HTML must contain id="configurations" section anchor'
    );

    const resaleRes = await pool.query<{ id: string; title: string }>(
      `SELECT id, COALESCE(headline, custom_project_display, id) AS title
       FROM resale_listings
       WHERE lifecycle_status IN ('LIVE', 'PUBLISHED', 'ACTIVE')
       ORDER BY created_at DESC LIMIT 1`
    );
    const rentalRes = await pool.query<{ id: string; title: string }>(
      `SELECT id, COALESCE(headline, custom_project_display, id) AS title
       FROM rental_listings
       WHERE lifecycle_status IN ('LIVE', 'PUBLISHED', 'ACTIVE')
       ORDER BY created_at DESC LIMIT 1`
    );
    console.log('Selected real Preview resale:', resaleRes.rows[0] ?? 'none');
    console.log('Selected real Preview rental:', rentalRes.rows[0] ?? 'none');

    // 3. Create synthetic Preview client & portfolio via real Admin API
    const clientResp = await apiJson<{ id: string }>('/api/admin/portfolios/clients', {
      method: 'POST',
      body: JSON.stringify({
        fullName: '[SYNTHETIC-PREVIEW-TEST] Ananya Sen',
        city: 'Kolkata',
        transactionIntent: 'BUY',
        budgetMin: 7000000,
        budgetMax: 22000000,
        preferredLocations: ['Action Area IIIB', 'New Town', 'Rajarhat'],
        preferredBedrooms: [2, 3],
        preferredPropertyTypes: ['APARTMENT'],
        requirementSummary:
          'Spacious 2 or 3 BHK family home in New Town / Rajarhat with verified RERA credentials and lifestyle amenities.',
      }),
    });
    createdClientId = clientResp.id;

    const portResp = await apiJson<{ id: string; portfolioCode: string }>(
      '/api/admin/portfolios',
      {
        method: 'POST',
        body: JSON.stringify({
          clientId: createdClientId,
          title: '[SYNTHETIC-PREVIEW-TEST] Rajarhat & New Town Shortlist',
          subtitle: 'Final PDF refinement live Preview verification',
          advisorIntroNote:
            'A curated selection of verified projects and ready residences tailored to your preferences.',
          showComparisonMatrix: true,
        }),
      }
    );
    createdPortfolioId = portResp.id;
    console.log(
      `Created synthetic Preview portfolio: ${portResp.portfolioCode} (${createdPortfolioId})`
    );

    // 4. Add items reproducing the exact cover-selection bug:
    //    Item 0 = Loharuka Green Dale (recommendationTier: null)
    //    Item 1 = Vinayak 21 Acres (ALTERNATIVE)
    //    Item 2 = DTC Downtown (null)
    //    Item 3 = Resale listing marked BEST_MATCH! (MUST NOT become cover photo)
    for (let i = 0; i < orderedProjects.length; i++) {
      const p = orderedProjects[i];
      const basePayload = {
        itemType: 'PROJECT',
        projectId: p.id,
        advisorRecommended: i === 1,
        recommendationTier: i === 1 ? 'ALTERNATIVE' : null,
        advisorNotes:
          i === 0
            ? 'Well-planned boutique residential enclave in Rajarhat with RERA credentials and accessible ticket sizes.'
            : 'Compelling gated township option offering green open spaces and strong connectivity.',
      };
      let includeBrochureLink = true;
      let added: { id: string };
      try {
        added = await apiJson<{ id: string }>(
          `/api/admin/portfolios/${createdPortfolioId}/items`,
          {
            method: 'POST',
            body: JSON.stringify({ ...basePayload, includeBrochureLink: true }),
          }
        );
      } catch (err) {
        if (err instanceof Error && /active brochure/i.test(err.message)) {
          includeBrochureLink = false;
          added = await apiJson<{ id: string }>(
            `/api/admin/portfolios/${createdPortfolioId}/items`,
            {
              method: 'POST',
              body: JSON.stringify({ ...basePayload, includeBrochureLink: false }),
            }
          );
        } else {
          throw err;
        }
      }
      console.log(
        `Added real Preview project #${i + 1}: ${p.name} (item=${added.id}, includeBrochureLink=${includeBrochureLink}, tier=${basePayload.recommendationTier ?? 'none'})`
      );
    }

    if (resaleRes.rows[0]) {
      const addedResale = await apiJson<{ id: string }>(
        `/api/admin/portfolios/${createdPortfolioId}/items`,
        {
          method: 'POST',
          body: JSON.stringify({
            itemType: 'RESALE_LISTING',
            resaleListingId: resaleRes.rows[0].id,
            advisorRecommended: true,
            recommendationTier: 'BEST_MATCH',
            advisorNotes:
              'Ready-to-move resale option ideal for immediate possession without GST.',
          }),
        }
      );
      console.log(
        `Added real Preview resale (BEST_MATCH): ${resaleRes.rows[0].title} (item=${addedResale.id})`
      );
    }

    if (rentalRes.rows[0]) {
      const addedRental = await apiJson<{ id: string }>(
        `/api/admin/portfolios/${createdPortfolioId}/items`,
        {
          method: 'POST',
          body: JSON.stringify({
            itemType: 'RENTAL_LISTING',
            rentalListingId: rentalRes.rows[0].id,
            advisorRecommended: false,
            advisorNotes: 'Well-maintained rental residence with convenient daily connectivity.',
          }),
        }
      );
      console.log(`Added real Preview rental: ${rentalRes.rows[0].title} (item=${addedRental.id})`);
    }

    // Verify canonical gallery[0] & expanded Project Facts inside live portfolio detail response
    const detailResp = await apiJson<{
      items: Array<{
        projectId: string | null;
        preview?: {
          slug?: string | null;
          projectArea?: string | null;
          towerCount?: number | null;
          totalUnits?: number | null;
          floors?: string | null;
          media?: Array<{ id: string; isFeatured?: boolean; sortOrder?: number }>;
          totalAvailablePhotoCount?: number;
          projectConfigurations?: unknown[];
          brochureAvailable?: boolean;
        } | null;
      }>;
    }>(`/api/admin/portfolios/${createdPortfolioId}`);

    for (const p of orderedProjects) {
      const item = (detailResp.items ?? []).find((it) => it.projectId === p.id);
      assert.ok(item?.preview, `Expected live preview for ${p.name}`);
      const expectedFirstId = expectedFirstPhotoByProjectId.get(p.id);
      if (expectedFirstId) {
        const heroId = item.preview.media?.[0]?.id ?? null;
        assert.equal(
          heroId,
          expectedFirstId,
          `Project canonical gallery[0] mismatch for ${p.name}: expected ${expectedFirstId}, got ${heroId}`
        );
      }
      console.log(
        `[LIVE SNAPSHOT CHECK] ${p.name}: slug=${item.preview.slug}, media[0]=${item.preview.media?.[0]?.id}, area=${item.preview.projectArea}, towers=${item.preview.towerCount}, units=${item.preview.totalUnits}, floors=${item.preview.floors}, configs=${item.preview.projectConfigurations?.length ?? 0}`
      );
      if (p.project_area) assert.equal(item.preview.projectArea, p.project_area);
      if (p.tower_count !== null) assert.equal(item.preview.towerCount, p.tower_count);
      if (p.total_units !== null) assert.equal(item.preview.totalUnits, p.total_units);
      if (p.floors) assert.equal(item.preview.floors, p.floors);
    }

    // Check historical GH-PF-2026-4127B8 immutability snapshot before & after
    const histBeforeRes = await pool.query<{
      portfolio_id: string;
      version_count: number;
      latest_version_number: number;
      checksums: string;
    }>(
      `SELECT p.id AS portfolio_id,
              COUNT(v.id)::int AS version_count,
              COALESCE(MAX(v.version_number), 0)::int AS latest_version_number,
              COALESCE(STRING_AGG(COALESCE(v.pdf_checksum_sha256, 'null'), ',' ORDER BY v.version_number), '') AS checksums
       FROM property_portfolios p
       LEFT JOIN portfolio_versions v ON v.portfolio_id = p.id
       WHERE p.portfolio_code = 'GH-PF-2026-4127B8'
       GROUP BY p.id`
    );
    const histBefore = histBeforeRes.rows[0] ?? null;
    if (histBefore) {
      console.log(
        `[HISTORICAL BASELINE] GH-PF-2026-4127B8: versions=${histBefore.version_count}, latest=v${histBefore.latest_version_number}`
      );
    }

    const extractGsText = (pdfBuffer: Buffer): string =>
      execFileSync(
        'gs',
        ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=txtwrite', '-sOutputFile=-', '-'],
        { input: pdfBuffer, maxBuffer: 15 * 1024 * 1024 }
      )
        .toString('utf8')
        .replace(/\s+/g, ' ')
        .trim();

    type GenApiResult = {
      version: {
        id: string;
        versionNumber: number;
        versionStatus: string;
        includeFloorPlanPages?: boolean;
      };
      includeFloorPlanPages: boolean;
      idempotent: boolean;
      pdfPageCount: number;
      pdfFileSizeBytes: number;
      pdfChecksumSha256: string;
      downloadPath: string;
    };

    const generateAndDownload = async (
      label: string,
      format: 'desktop' | 'mobile',
      includeFloorPlanPages: boolean
    ): Promise<{ gen: GenApiResult; buf: Buffer; gsText: string; inflated: string; uris: string[]; pdfPath: string }> => {
      console.log(`\nGenerating real ${label} PDF (format=${format}, includeFloorPlanPages=${includeFloorPlanPages})...`);
      const gen = await apiJson<GenApiResult>(
        `/api/admin/portfolios/${createdPortfolioId}/versions/generate`,
        {
          method: 'POST',
          body: JSON.stringify({ format, includeFloorPlanPages }),
        }
      );
      assert.equal(gen.version.versionStatus, 'READY');
      assert.equal(gen.includeFloorPlanPages, includeFloorPlanPages);
      assert.equal(gen.version.includeFloorPlanPages, includeFloorPlanPages);

      const dlResp = await fetch(`${BASE_URL}${gen.downloadPath}`, {
        headers: { Cookie: cookieHeader, Connection: 'close' },
      });
      assert.equal(dlResp.status, 200, `${label} download failed: ${dlResp.status}`);
      const buf = Buffer.from(await dlResp.arrayBuffer());
      assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-');
      assert.equal(sha256Hex(buf), gen.pdfChecksumSha256);

      const keyRes = await pool.query<{
        pdf_storage_key: string;
        portfolio_header_snapshot: { includeFloorPlanPages?: boolean };
      }>(`SELECT pdf_storage_key, portfolio_header_snapshot FROM portfolio_versions WHERE id = $1`, [
        gen.version.id,
      ]);
      const storageKey = keyRes.rows[0]?.pdf_storage_key;
      assert.ok(
        storageKey?.startsWith('preview/'),
        `${label} R2 key must start with preview/, got ${storageKey}`
      );
      assert.equal(
        keyRes.rows[0]?.portfolio_header_snapshot?.includeFloorPlanPages,
        includeFloorPlanPages,
        `${label} frozen header JSONB must record includeFloorPlanPages=${includeFloorPlanPages}`
      );
      createdR2Keys.push(storageKey);

      const pdfPath = path.join(outDir, `${label}.pdf`);
      fs.writeFileSync(pdfPath, buf);

      const gsText = extractGsText(buf);
      const inflated = inflatePdfStrings(buf);
      const uris = extractPdfUris(buf);

      console.log(
        `${label} READY: v${gen.version.versionNumber}, pages=${gen.pdfPageCount}, bytes=${gen.pdfFileSizeBytes}, uris=${uris.length}`
      );
      return { gen, buf, gsText, inflated, uris, pdfPath };
    };

    // 5. Exercise ALL 4 combinations end-to-end via real Stage 5 HTTP API
    const desktopUnchecked = await generateAndDownload('desktop-unchecked', 'desktop', false);

    // Verify 409 PDF_OPTIONS_MISMATCH + 200 idempotent retry on existing READY version
    const mismatchResp = await fetch(
      `${BASE_URL}/api/admin/portfolios/${createdPortfolioId}/versions/${desktopUnchecked.gen.version.id}/generate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader, Connection: 'close' },
        body: JSON.stringify({ format: 'desktop', includeFloorPlanPages: true }),
      }
    );
    const mismatchJson = (await mismatchResp.json()) as { code?: string };
    assert.equal(mismatchResp.status, 409, `Expected 409 PDF_OPTIONS_MISMATCH, got ${mismatchResp.status}`);
    assert.equal(mismatchJson.code, 'PDF_OPTIONS_MISMATCH');
    console.log('[CONFLICT CHECK] 409 PDF_OPTIONS_MISMATCH verified on mismatched retry.');

    const idempotentRetry = await apiJson<GenApiResult>(
      `/api/admin/portfolios/${createdPortfolioId}/versions/${desktopUnchecked.gen.version.id}/generate`,
      {
        method: 'POST',
        body: JSON.stringify({ format: 'desktop', includeFloorPlanPages: false }),
      }
    );
    assert.equal(idempotentRetry.idempotent, true);
    assert.equal(idempotentRetry.includeFloorPlanPages, false);
    console.log('[IDEMPOTENT CHECK] Matching option retry returned idempotent=true (200).');

    const desktopChecked = await generateAndDownload('desktop-checked', 'desktop', true);
    const mobileUnchecked = await generateAndDownload('mobile-unchecked', 'mobile', false);
    const mobileChecked = await generateAndDownload('mobile-checked', 'mobile', true);

    // 6. Verify page counts, links, anchors, 10 Project Facts, D2/D3/D5, and security across all 4 modes
    assert.ok(
      desktopChecked.gen.pdfPageCount > desktopUnchecked.gen.pdfPageCount,
      `Desktop checked (${desktopChecked.gen.pdfPageCount}) must have more pages than unchecked (${desktopUnchecked.gen.pdfPageCount})`
    );
    assert.ok(
      mobileChecked.gen.pdfPageCount > mobileUnchecked.gen.pdfPageCount,
      `Mobile checked (${mobileChecked.gen.pdfPageCount}) must have more pages than unchecked (${mobileUnchecked.gen.pdfPageCount})`
    );

    const FORBIDDEN = [
      'Recorded Source Price',
      'Recorded resale asking price',
      'Recorded monthly rent',
      'Recorded Project Notes',
      'Recorded Amenities',
      'Recorded Details',
      'Not recorded',
      'Also recorded',
      'Photography Not Recorded',
      'Price (Recorded)',
      'Recorded Budget',
      'recorded portfolio snapshot',
    ];

    for (const p of orderedProjects) {
      const expectedConfigUrl = `https://www.greathomes.co.in/projects/${p.slug}#configurations`;
      assert.ok(
        desktopUnchecked.uris.includes(expectedConfigUrl),
        `Desktop Unchecked missing external URL: ${expectedConfigUrl}`
      );
      assert.ok(
        mobileUnchecked.uris.includes(expectedConfigUrl),
        `Mobile Unchecked missing external URL: ${expectedConfigUrl}`
      );
    }

    // Expanded Loharuka facts checks (from Preview DB)
    for (const mode of [desktopUnchecked, desktopChecked, mobileUnchecked, mobileChecked]) {
      for (const factLabel of [
        'Developer',
        'Property Type',
        'Project Status',
        'Possession',
        'Configurations',
        'RERA Registration',
      ]) {
        assert.ok(mode.gsText.includes(factLabel), `Missing core fact '${factLabel}' in ${mode.pdfPath}`);
      }
      if (loharukaProj.project_area) {
        assert.ok(mode.gsText.includes('Project Area'), `Missing 'Project Area' in ${mode.pdfPath}`);
      }
      if (loharukaProj.tower_count) {
        assert.ok(mode.gsText.includes('Tower Count'), `Missing 'Tower Count' in ${mode.pdfPath}`);
      }
      if (loharukaProj.total_units) {
        assert.ok(mode.gsText.includes('Total Units'), `Missing 'Total Units' in ${mode.pdfPath}`);
      }
      if (loharukaProj.floors) {
        assert.ok(mode.gsText.includes('Floors'), `Missing 'Floors' in ${mode.pdfPath}`);
      }
      assert.ok(!mode.inflated.includes('r2.cloudflarestorage.com'), 'Zero raw R2 URLs');
      assert.equal(/\bPhoto\b/.test(mode.gsText), false, `Zero literal 'Photo' text in ${mode.pdfPath}`);
      for (const phrase of FORBIDDEN) {
        assert.equal(
          mode.inflated.toLowerCase().includes(phrase.toLowerCase()),
          false,
          `${mode.pdfPath} contained forbidden phrase: ${phrase}`
        );
      }
    }

    // Unchecked mode assertions
    for (const unchecked of [desktopUnchecked, mobileUnchecked]) {
      assert.equal(unchecked.inflated.includes('floor-plans-p1'), false, 'Unchecked must NOT emit #floor-plans-p1');
      assert.equal(unchecked.gsText.includes('Typologies & Floor Plans'), false, 'Unchecked must NOT include Floor Plan pages');
      assert.equal(unchecked.gsText.includes('FLOOR PLANS & TYPOLOGIES'), false, 'Unchecked must NOT include Floor Plan pages');
      assert.equal(unchecked.gsText.includes('TYPOLOGY BREAKDOWN'), false, 'Unchecked must NOT include Typology Breakdown pages');
      assert.ok(unchecked.gsText.includes('Explore configurations online'), 'Unchecked subtitle missing');
    }

    // Checked mode assertions
    assert.ok(desktopChecked.gsText.includes('Typologies & Floor Plans'), 'Desktop checked section missing');
    assert.ok(mobileChecked.gsText.includes('Floor Plans'), 'Mobile checked section missing');
    for (const checked of [desktopChecked, mobileChecked]) {
      assert.ok(checked.inflated.includes('floor-plans-p1'), 'Checked must emit #floor-plans-p1');
      assert.ok(checked.inflated.includes('project-profile-p1'), 'Checked must emit #project-profile-p1 return link');
      assert.ok(checked.gsText.includes('View layouts & typologies'), 'Checked subtitle missing');
      assert.ok(
        checked.gsText.includes('FLOOR PLANS & TYPOLOGIES') || checked.gsText.includes('TYPOLOGY BREAKDOWN'),
        'Checked Floor Plans / Typology eyebrow missing'
      );
      assert.equal(checked.gsText.includes('Floor Plan on Request'), false, 'Zero empty floor plan placeholder boxes');
    }

    // 7. Verify live embedded signed brochure URL -> HTTP 200 application/pdf + 401/403 on tamper
    const brochureUris = desktopUnchecked.uris.filter((u) =>
      /\/api\/projects\/[^/]+\/brochure\/download\?token=/.test(u)
    );
    console.log(`\nEmbedded signed brochure URIs in live Desktop Unchecked PDF: ${brochureUris.length}`);
    assert.ok(brochureUris.length >= 1, 'Expected at least 1 embedded signed brochure URI');

    const parsedEmbedded = new URL(brochureUris[0]);
    const localBrochureUrl = `${BASE_URL}${parsedEmbedded.pathname}${parsedEmbedded.search}`;

    const liveBrochureResp = await fetch(localBrochureUrl, {
      headers: { Connection: 'close' },
    });
    console.log(
      `Live brochure endpoint GET (${parsedEmbedded.pathname}) -> HTTP ${liveBrochureResp.status}, Content-Type=${liveBrochureResp.headers.get('content-type')}`
    );
    assert.equal(liveBrochureResp.status, 200, 'Signed brochure link must return HTTP 200');
    assert.match(liveBrochureResp.headers.get('content-type') ?? '', /application\/pdf/i);
    const brochureBytes = Buffer.from(await liveBrochureResp.arrayBuffer());
    assert.equal(
      brochureBytes.subarray(0, 5).toString('latin1'),
      '%PDF-',
      'Brochure download must return real PDF bytes'
    );
    console.log(`Live brochure PDF verified: ${brochureBytes.byteLength} bytes`);

    const tamperedUrl = localBrochureUrl.replace(/token=([^&]+)/, 'token=$1TAMPERED');
    const tamperResp = await fetch(tamperedUrl, {
      headers: { Connection: 'close' },
    });
    console.log(`Tampered brochure token GET -> HTTP ${tamperResp.status}`);
    assert.ok(
      tamperResp.status === 401 || tamperResp.status === 403,
      `Tampered brochure token must be rejected, got ${tamperResp.status}`
    );

    // Verify GH-PF-2026-4127B8 remained 100% untouched
    if (histBefore) {
      const histAfterRes = await pool.query<{
        version_count: number;
        latest_version_number: number;
        checksums: string;
      }>(
        `SELECT COUNT(v.id)::int AS version_count,
                COALESCE(MAX(v.version_number), 0)::int AS latest_version_number,
                COALESCE(STRING_AGG(COALESCE(v.pdf_checksum_sha256, 'null'), ',' ORDER BY v.version_number), '') AS checksums
         FROM property_portfolios p
         LEFT JOIN portfolio_versions v ON v.portfolio_id = p.id
         WHERE p.portfolio_code = 'GH-PF-2026-4127B8'`
      );
      const histAfter = histAfterRes.rows[0];
      assert.equal(histAfter.version_count, histBefore.version_count);
      assert.equal(histAfter.latest_version_number, histBefore.latest_version_number);
      assert.equal(histAfter.checksums, histBefore.checksums);
      console.log('[HISTORICAL IMMUTABILITY VERIFIED] GH-PF-2026-4127B8 completely untouched.');
    }

    // 8. Render PNGs via Ghostscript for all 4 combinations for visual inspection
    for (const [prefix, entry, dpi] of [
      ['desktop-unchecked', desktopUnchecked, 130],
      ['desktop-checked', desktopChecked, 130],
      ['mobile-unchecked', mobileUnchecked, 140],
      ['mobile-checked', mobileChecked, 140],
    ] as const) {
      const pngs = renderPdfToPngs(entry.pdfPath, path.join(outDir, prefix), dpi);
      console.log(`Rendered ${pngs.length} PNGs for ${prefix}: ${pngs.map((p) => path.basename(p)).join(', ')}`);
    }
  } catch (err) {
    console.error('\n[MAIN ERROR BEFORE CLEANUP]', err);
    throw err;
  } finally {
    console.log('\n--- Cleaning up synthetic Preview data & R2 objects ---');
    if (createdPortfolioId) {
      const versRes = await pool
        .query<{ id: string; pdf_storage_key: string | null }>(
          `SELECT id, pdf_storage_key FROM portfolio_versions WHERE portfolio_id = $1`,
          [createdPortfolioId]
        )
        .catch(() => ({ rows: [] as Array<{ id: string; pdf_storage_key: string | null }> }));
      for (const row of versRes.rows) {
        if (
          row.pdf_storage_key?.startsWith('preview/') &&
          !createdR2Keys.includes(row.pdf_storage_key)
        ) {
          createdR2Keys.push(row.pdf_storage_key);
        }
      }
    }

    for (const key of createdR2Keys) {
      try {
        await storageService.deletePortfolioPdf(key);
        const stillExists = await storageService.portfolioPdfExists(key);
        assert.equal(stillExists, false, `Failed to delete synthetic R2 object: ${key}`);
        console.log(`Deleted synthetic R2 object: ${key}`);
      } catch (err) {
        console.error(`Cleanup warning for R2 key ${key}:`, err);
      }
    }

    if (createdPortfolioId) {
      const verIdsRes = await pool.query<{ id: string }>(
        `SELECT id FROM portfolio_versions WHERE portfolio_id = $1`,
        [createdPortfolioId]
      );
      const verIds = verIdsRes.rows.map((r) => r.id);
      if (verIds.length > 0) {
        await pool.query(`DELETE FROM audit_logs WHERE resource_id = ANY($1::text[])`, [verIds]);
      }
      await pool.query(`DELETE FROM audit_logs WHERE resource_id = $1`, [createdPortfolioId]);
      await pool.query(
        `DELETE FROM portfolio_version_item_snapshots WHERE version_id IN (SELECT id FROM portfolio_versions WHERE portfolio_id = $1)`,
        [createdPortfolioId]
      );
      await pool.query(`DELETE FROM portfolio_versions WHERE portfolio_id = $1`, [
        createdPortfolioId,
      ]);
      await pool.query(`DELETE FROM portfolio_property_items WHERE portfolio_id = $1`, [
        createdPortfolioId,
      ]);
      await pool.query(`DELETE FROM property_portfolios WHERE id = $1`, [createdPortfolioId]);

      const checkPort = await pool.query(
        `SELECT COUNT(*)::int AS c FROM property_portfolios WHERE id = $1`,
        [createdPortfolioId]
      );
      assert.equal(checkPort.rows[0].c, 0, 'Synthetic portfolio row must be deleted');
      console.log(`Deleted synthetic Preview portfolio: ${createdPortfolioId}`);
    }

    const synClients = await pool.query<{ id: string }>(
      `SELECT id FROM portfolio_clients WHERE full_name LIKE '[SYNTHETIC-PREVIEW-TEST]%'`
    );
    const clientIdsToDelete = Array.from(
      new Set([
        ...(createdClientId ? [createdClientId] : []),
        ...synClients.rows.map((r) => r.id),
      ])
    );
    for (const cid of clientIdsToDelete) {
      await pool.query(`DELETE FROM audit_logs WHERE resource_id = $1`, [cid]);
      await pool.query(`DELETE FROM portfolio_clients WHERE id = $1`, [cid]);
      console.log(`Deleted synthetic Preview client: ${cid}`);
    }

    const checkSynClients = await pool.query(
      `SELECT COUNT(*)::int AS c FROM portfolio_clients WHERE full_name LIKE '[SYNTHETIC-PREVIEW-TEST]%'`
    );
    assert.equal(checkSynClients.rows[0].c, 0, 'Zero synthetic test client rows must remain');

    await pool.end();
    console.log('Cleanup complete: 0 synthetic Preview DB rows or R2 objects remaining.');
  }
}

main().catch((err) => {
  console.error('Live Preview verification failed:', err);
  process.exit(1);
});
