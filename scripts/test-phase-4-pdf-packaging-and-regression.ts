/**
 * Great Homes V2 — Phase 2 Corrective Implementation
 * Portfolio PDF Packaging, Isolated-Bundle & Regression Verification Suite
 *
 * Strictly local & isolated:
 * - Zero real Cloudflare R2 credentials, network calls, uploads, or deletes.
 * - Zero Postgres/Neon queries or writes (uses in-memory persistence provider).
 * - Zero modifications to workspace source files or dependencies.
 * - Cleans up all temporary /tmp directories and synthetic fixtures on exit.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';

const WORKSPACE_ROOT = process.cwd();

const EXPECTED_TTF_FILES = [
  'FjallaOne-Regular.ttf',
  'PlusJakartaSans-Medium.ttf',
  'PlusJakartaSans-SemiBold.ttf',
  'PlusJakartaSans-Bold.ttf',
  'Inter-Regular.ttf',
  'Inter-Medium.ttf',
  'Inter-SemiBold.ttf',
] as const;

const ROUTE_MANIFESTS = [
  {
    label: 'POST /api/admin/portfolios/[id]/versions/generate',
    routeRelPath: '.next/server/app/api/admin/portfolios/[id]/versions/generate/route.js',
    nftRelPath: '.next/server/app/api/admin/portfolios/[id]/versions/generate/route.js.nft.json',
  },
  {
    label: 'POST /api/admin/portfolios/[id]/versions/[versionId]/generate',
    routeRelPath: '.next/server/app/api/admin/portfolios/[id]/versions/[versionId]/generate/route.js',
    nftRelPath:
      '.next/server/app/api/admin/portfolios/[id]/versions/[versionId]/generate/route.js.nft.json',
  },
] as const;

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: unknown) {
    failed++;
    console.error(`  FAIL  ${name}`);
    const message = err instanceof Error ? err.stack || err.message : String(err);
    console.error(`        ${message}`);
  }
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function resolveNftEntries(nftAbsPath: string): {
  rawFiles: string[];
  repoRelSet: Set<string>;
} {
  const parsed = JSON.parse(fs.readFileSync(nftAbsPath, 'utf8')) as {
    version?: number;
    files?: string[];
  };
  assert.ok(Array.isArray(parsed.files), `Expected files[] in ${nftAbsPath}`);
  const manifestDir = path.dirname(nftAbsPath);
  const repoRelSet = new Set<string>();
  for (const rel of parsed.files) {
    const abs = path.resolve(manifestDir, rel);
    const repoRel = path.relative(WORKSPACE_ROOT, abs).replace(/\\/g, '/');
    repoRelSet.add(repoRel);
  }
  return { rawFiles: parsed.files, repoRelSet };
}

function copyFilePreservingLayout(srcRoot: string, destRoot: string, repoRel: string): boolean {
  const srcAbs = path.resolve(srcRoot, repoRel);
  if (!fs.existsSync(srcAbs)) return false;
  const stat = fs.statSync(srcAbs);
  if (!stat.isFile()) return false;
  const destAbs = path.resolve(destRoot, repoRel);
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.copyFileSync(srcAbs, destAbs);
  return true;
}

function createSanitizedIsolatedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    NODE_ENV: 'production',
  };
  // Explicitly omit NODE_PATH, DATABASE_URL, and any R2 / cloud credentials
  return env;
}

/**
 * In-memory mock PrivateStorageProvider — zero real R2 credentials or network I/O.
 */
class IsolatedMockPrivateStorage {
  public readonly name = 'test_sandbox' as const;
  public readonly envPrefix = 'preview' as const;
  public readonly objects = new Map<
    string,
    { buffer: Buffer; contentType: string; cacheControl?: string; contentDisposition?: string }
  >();
  public readonly deletedKeys: string[] = [];
  public corruptNextPut = false;

  private normalizeKey(rawKey: string): string {
    const trimmed = rawKey.replace(/^\/+/, '');
    if (trimmed.startsWith('prod/')) {
      throw new Error('Blocked prod/ prefix access in isolated mock storage.');
    }
    return trimmed.startsWith(`${this.envPrefix}/`) ? trimmed : `${this.envPrefix}/${trimmed}`;
  }

  public async put(
    key: string,
    buffer: Buffer,
    options: { contentType: string; cacheControl?: string; contentDisposition?: string }
  ) {
    const fullKey = this.normalizeKey(key);
    const stored = Buffer.from(buffer);
    if (this.corruptNextPut) {
      this.corruptNextPut = false;
      stored[Math.floor(stored.length / 2)] ^= 0xff;
    }
    this.objects.set(fullKey, {
      buffer: stored,
      contentType: options.contentType,
      cacheControl: options.cacheControl,
      contentDisposition: options.contentDisposition,
    });
    return {
      key: fullKey,
      provider: this.name,
      sizeBytes: buffer.byteLength,
      contentType: options.contentType,
    };
  }

  public async read(key: string): Promise<Buffer | null> {
    const entry = this.objects.get(this.normalizeKey(key));
    return entry ? Buffer.from(entry.buffer) : null;
  }

  public async readStream(key: string) {
    const entry = this.objects.get(this.normalizeKey(key));
    if (!entry) return null;
    const copy = Buffer.from(entry.buffer);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength));
        controller.close();
      },
    });
    return {
      stream,
      contentType: entry.contentType,
      contentLength: copy.byteLength,
    };
  }

  public async exists(key: string): Promise<boolean> {
    return this.objects.has(this.normalizeKey(key));
  }

  public async delete(key: string): Promise<boolean> {
    const fullKey = this.normalizeKey(key);
    this.deletedKeys.push(fullKey);
    return this.objects.delete(fullKey);
  }
}

async function createSyntheticJpegFixture(
  filePath: string,
  width: number,
  height: number,
  rgb: { r: number; g: number; b: number }
): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const buf = await sharp({
    create: { width, height, channels: 3, background: rgb },
  })
    .jpeg({ quality: 82 })
    .toBuffer();
  fs.writeFileSync(filePath, buf);
}

async function main() {
  console.log('\n======================================================================');
  console.log('GREAT HOMES V2 — PHASE 2 PDF PACKAGING & REGRESSION VERIFICATION SUITE');
  console.log('======================================================================\n');

  const {
    classifyPortfolioPdfRenderFailure,
    extractPortfolioPdfInternalErrorSummary,
    PortfolioPdfDiagnosticError,
    PortfolioPdfOperationError,
  } = await import('@/src/domain/portfolios/errors/portfolioPdfErrors');
  const { handlePortfolioApiError } = await import(
    '@/src/domain/portfolios/services/portfolioApiHelper'
  );
  const {
    loadPortfolioPdfBrandLogo,
    verifyPortfolioPdfFontAssets,
  } = await import('@/src/domain/portfolios/pdf/portfolioPdfFonts');
  const {
    createPortfolioPdfRenderer,
    validatePortfolioPdfBinary,
  } = await import('@/src/domain/portfolios/pdf/portfolioPdfRenderer');
  const { PortfolioPdfGenerationService } = await import(
    '@/src/domain/portfolios/services/portfolioPdfGenerationService'
  );
  const { PortfolioImagePipelineService } = await import(
    '@/src/domain/portfolios/media/portfolioImagePipelineService'
  );
  const { PortfolioPdfStorageService } = await import(
    '@/src/domain/portfolios/storage/portfolioPdfStorageService'
  );
  const { portfolioRepository } = await import(
    '@/src/domain/portfolios/repositories/portfolioRepository'
  );
  const { PortfolioClientService } = await import(
    '@/src/domain/portfolios/services/portfolioClientService'
  );
  const { PortfolioInventoryService } = await import(
    '@/src/domain/portfolios/services/portfolioInventoryService'
  );
  const { PortfolioService } = await import('@/src/domain/portfolios/services/portfolioService');
  const { PortfolioVersionLifecycleService } = await import(
    '@/src/domain/portfolios/services/portfolioVersionLifecycleService'
  );
  const { PortfolioGeneratePdfModal } = await import(
    '@/src/components/admin/portfolios/PortfolioGeneratePdfModal'
  );

  // ---------------------------------------------------------------------------
  // SUITE 1: Production .nft.json Trace Manifest Verification
  // ---------------------------------------------------------------------------
  console.log('[Suite 1] Production .nft.json Trace Manifest Inspection');

  const tracedMaps = new Map<string, Set<string>>();

  for (const routeMeta of ROUTE_MANIFESTS) {
    await runTest(`1.x ${routeMeta.label} — .nft.json includes all 7 TTFs, logo, and PDFKit standard-fonts`, () => {
      const nftAbs = path.resolve(WORKSPACE_ROOT, routeMeta.nftRelPath);
      const routeAbs = path.resolve(WORKSPACE_ROOT, routeMeta.routeRelPath);
      assert.ok(fs.existsSync(routeAbs), `Missing compiled route entry: ${routeMeta.routeRelPath}`);
      assert.ok(
        fs.existsSync(nftAbs),
        `Missing trace manifest: ${routeMeta.nftRelPath} (run npm run build first)`
      );

      const { repoRelSet } = resolveNftEntries(nftAbs);
      tracedMaps.set(routeMeta.nftRelPath, repoRelSet);

      // All 7 custom static TTF font files
      for (const ttf of EXPECTED_TTF_FILES) {
        const expectedRel = `src/domain/portfolios/pdf/fonts/${ttf}`;
        assert.ok(
          repoRelSet.has(expectedRel),
          `Trace manifest ${routeMeta.nftRelPath} missing TTF asset: ${expectedRel}`
        );
      }

      // Brand logo PNG
      const logoRel = 'src/domain/portfolios/pdf/assets/gh-logo-print.png';
      assert.ok(
        repoRelSet.has(logoRel),
        `Trace manifest ${routeMeta.nftRelPath} missing brand logo: ${logoRel}`
      );

      // PDFKit standard-fonts (Helvetica + glyph-name chunks)
      assert.ok(
        repoRelSet.has('node_modules/pdfkit/js/standard-fonts/Helvetica.cjs'),
        `Trace manifest ${routeMeta.nftRelPath} missing node_modules/pdfkit/js/standard-fonts/Helvetica.cjs`
      );
      assert.ok(
        repoRelSet.has('node_modules/pdfkit/js/standard-fonts/Helvetica.mjs'),
        `Trace manifest ${routeMeta.nftRelPath} missing node_modules/pdfkit/js/standard-fonts/Helvetica.mjs`
      );

      const tracedChunks = [...repoRelSet].filter((f) =>
        f.startsWith('node_modules/pdfkit/js/standard-fonts/chunks/standardGlyphNames-')
      );
      assert.ok(
        tracedChunks.some((f) => f.endsWith('.cjs')),
        `Trace manifest ${routeMeta.nftRelPath} missing PDFKit CJS standardGlyphNames chunk`
      );
      assert.ok(
        tracedChunks.some((f) => f.endsWith('.mjs')),
        `Trace manifest ${routeMeta.nftRelPath} missing PDFKit ESM standardGlyphNames chunk`
      );

      // Externalized PDF runtime packages
      for (const runtimeFile of [
        'node_modules/@react-pdf/renderer/lib/react-pdf.js',
        'node_modules/@react-pdf/font/lib/index.js',
        'node_modules/pdfkit/js/pdfkit.node.mjs',
        'node_modules/yoga-layout/package.json',
      ]) {
        assert.ok(
          repoRelSet.has(runtimeFile),
          `Trace manifest ${routeMeta.nftRelPath} missing runtime dependency: ${runtimeFile}`
        );
      }

      console.log(
        `        -> Verified ${repoRelSet.size} traced files (7 TTFs, 1 PNG logo, ${tracedChunks.length} PDFKit glyph-name chunks)`
      );
    });
  }

  // ---------------------------------------------------------------------------
  // SUITE 2: Isolated-Bundle Execution (Positive + 2 Mandatory Negative Tests)
  // ---------------------------------------------------------------------------
  console.log('\n[Suite 2] Isolated-Bundle Execution Verification (/tmp, outside workspace)');

  const tempDirs: string[] = [];
  const primaryRoute = ROUTE_MANIFESTS[0];
  const primaryTraceSet = tracedMaps.get(primaryRoute.nftRelPath);

  function assembleIsolatedBundle(prefix: string): {
    bundleRoot: string;
    copiedCount: number;
  } {
    assert.ok(primaryTraceSet && primaryTraceSet.size > 0, 'Primary trace set unavailable');
    const bundleRoot = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(bundleRoot);

    // Ensure temp bundle is genuinely outside the workspace (no parent node_modules inheritance)
    assert.ok(
      !bundleRoot.startsWith(WORKSPACE_ROOT),
      `Isolated bundle ${bundleRoot} must reside outside workspace ${WORKSPACE_ROOT}`
    );

    let copiedCount = 0;

    // 1. Copy compiled route entry points + webpack runtime preserving exact .next/server layout
    const entryArtifacts = [
      primaryRoute.routeRelPath,
      ROUTE_MANIFESTS[1].routeRelPath,
      '.next/server/webpack-runtime.js',
      '.next/package.json',
    ];
    for (const rel of entryArtifacts) {
      if (copyFilePreservingLayout(WORKSPACE_ROOT, bundleRoot, rel)) {
        copiedCount++;
      }
    }

    // 2. Copy every file listed in route.js.nft.json preserving exact relative paths
    for (const rel of primaryTraceSet) {
      if (copyFilePreservingLayout(WORKSPACE_ROOT, bundleRoot, rel)) {
        copiedCount++;
      }
    }

    return { bundleRoot, copiedCount };
  }

  const ISOLATED_CHILD_RUNNER = `
    import fs from 'node:fs';
    import path from 'node:path';
    import { fileURLToPath } from 'node:url';
    import { createRequire } from 'node:module';

    const root = process.cwd();
    const workspaceRoot = process.env.FORBIDDEN_WORKSPACE_ROOT || '';
    const require = createRequire(path.join(root, 'package.json'));

    function assertInsideBundle(label, resolvedPath) {
      const normalized = path.resolve(resolvedPath);
      if (!normalized.startsWith(root)) {
        throw new Error(\`ISOLATION_BREACH: \${label} resolved outside bundle: \${normalized}\`);
      }
      if (workspaceRoot && normalized.startsWith(workspaceRoot)) {
        throw new Error(\`ISOLATION_BREACH: \${label} resolved from workspace: \${normalized}\`);
      }
    }

    // Verify route entry artifacts exist in exact traced layout
    const route1 = path.join(root, '.next/server/app/api/admin/portfolios/[id]/versions/generate/route.js');
    const route2 = path.join(root, '.next/server/app/api/admin/portfolios/[id]/versions/[versionId]/generate/route.js');
    if (!fs.existsSync(route1) || !fs.existsSync(route2)) {
      throw new Error('Missing compiled route entry files in isolated bundle.');
    }

    // Verify all external runtime modules resolve strictly inside isolated bundle root via ESM resolution
    const reactPdfPkg = fileURLToPath(import.meta.resolve('@react-pdf/renderer'));
    const pdfkitEntry = fileURLToPath(import.meta.resolve('pdfkit'));
    const reactPkg = require.resolve('react');
    assertInsideBundle('@react-pdf/renderer', reactPdfPkg);
    assertInsideBundle('pdfkit', pdfkitEntry);
    assertInsideBundle('react', reactPkg);

    // Verify all 7 custom TTF assets and brand logo under process.cwd()
    const fontsDir = path.resolve(root, 'src/domain/portfolios/pdf/fonts');
    const assetsDir = path.resolve(root, 'src/domain/portfolios/pdf/assets');
    const requiredTtf = [
      'FjallaOne-Regular.ttf',
      'PlusJakartaSans-Medium.ttf',
      'PlusJakartaSans-SemiBold.ttf',
      'PlusJakartaSans-Bold.ttf',
      'Inter-Regular.ttf',
      'Inter-Medium.ttf',
      'Inter-SemiBold.ttf',
    ];
    const missingTtf = requiredTtf
      .map((f) => path.join(fontsDir, f))
      .filter((p) => !fs.existsSync(p) || fs.statSync(p).size === 0);
    if (missingTtf.length > 0) {
      throw new Error('Missing required local portfolio PDF font assets:\\n' + missingTtf.map((m) => ' - ' + m).join('\\n'));
    }
    const logoPath = path.join(assetsDir, 'gh-logo-print.png');
    if (!fs.existsSync(logoPath)) {
      throw new Error('Missing required Great Homes PDF brand logo asset at: ' + logoPath);
    }
    const logoBuffer = fs.readFileSync(logoPath);

    // Import React and @react-pdf/renderer strictly from isolated bundle's node_modules
    const ReactMod = await import(path.join(root, 'node_modules/react/index.js'));
    const React = ReactMod.default ?? ReactMod;
    const ReactPdf = await import(path.join(root, 'node_modules/@react-pdf/renderer/lib/react-pdf.js'));
    const { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } = ReactPdf;

    Font.register({
      family: 'Fjalla One',
      fonts: [{ src: path.join(fontsDir, 'FjallaOne-Regular.ttf'), fontWeight: 400, fontStyle: 'normal' }],
    });
    Font.register({
      family: 'Plus Jakarta Sans',
      fonts: [
        { src: path.join(fontsDir, 'PlusJakartaSans-Medium.ttf'), fontWeight: 500, fontStyle: 'normal' },
        { src: path.join(fontsDir, 'PlusJakartaSans-SemiBold.ttf'), fontWeight: 600, fontStyle: 'normal' },
        { src: path.join(fontsDir, 'PlusJakartaSans-Bold.ttf'), fontWeight: 700, fontStyle: 'normal' },
      ],
    });
    Font.register({
      family: 'Inter',
      fonts: [
        { src: path.join(fontsDir, 'Inter-Regular.ttf'), fontWeight: 400, fontStyle: 'normal' },
        { src: path.join(fontsDir, 'Inter-Medium.ttf'), fontWeight: 500, fontStyle: 'normal' },
        { src: path.join(fontsDir, 'Inter-SemiBold.ttf'), fontWeight: 600, fontStyle: 'normal' },
      ],
    });

    const styles = StyleSheet.create({
      page: { padding: 28, fontFamily: 'Inter', fontSize: 10 },
      title: { fontFamily: 'Fjalla One', fontSize: 22, marginBottom: 8 },
      price: { fontFamily: 'Plus Jakarta Sans', fontWeight: 700, fontSize: 14, marginBottom: 6 },
      logo: { width: 120, height: 16, marginBottom: 12 },
    });

    function buildDoc(size) {
      return React.createElement(
        Document,
        { title: 'Isolated Bundle Verification' },
        React.createElement(
          Page,
          { size, style: styles.page },
          React.createElement(Image, { src: { data: logoBuffer, format: 'png' }, style: styles.logo }),
          React.createElement(Text, { style: styles.title }, 'GREAT HOMES ISOLATED TRACE CHECK'),
          React.createElement(Text, { style: styles.price }, 'Guide Price: ₹1.85 Cr · Rent: ₹62,000 / mo'),
          React.createElement(Text, null, 'Verified strictly from .nft.json traced assets.')
        )
      );
    }

    const desktopBuf = Buffer.from(await renderToBuffer(buildDoc('A4')));
    const mobileBuf = Buffer.from(await renderToBuffer(buildDoc([360, 640])));

    // Verify compiled route chunk presence & report direct require status honestly
    let routeModuleDirectLoadNote = 'not_attempted';
    try {
      const mod = require(route1);
      routeModuleDirectLoadNote = mod && typeof mod === 'object' ? 'loaded_directly' : 'loaded_empty';
    } catch (routeErr) {
      routeModuleDirectLoadNote = 'requires_next_server_runtime:' + (routeErr?.code || routeErr?.message?.slice(0, 80) || 'error');
    }

    console.log(JSON.stringify({
      ok: true,
      bundleRoot: root,
      resolvedReactPdf: reactPdfPkg,
      resolvedPdfkit: pdfkitEntry,
      desktopBytes: desktopBuf.byteLength,
      desktopHeader: desktopBuf.subarray(0, 8).toString('ascii'),
      desktopHasEof: desktopBuf.toString('latin1').includes('%%EOF'),
      mobileBytes: mobileBuf.byteLength,
      mobileHeader: mobileBuf.subarray(0, 8).toString('ascii'),
      mobileHasEof: mobileBuf.toString('latin1').includes('%%EOF'),
      routeModuleDirectLoadNote,
    }));
  `;

  function runIsolatedChild(bundleRoot: string) {
    const env = {
      ...createSanitizedIsolatedEnv(),
      FORBIDDEN_WORKSPACE_ROOT: WORKSPACE_ROOT,
    };
    return spawnSync(
      process.execPath,
      ['--input-type=module', '-e', ISOLATED_CHILD_RUNNER],
      {
        cwd: bundleRoot,
        env,
        encoding: 'utf8',
        timeout: 30_000,
      }
    );
  }

  try {
    await runTest(
      '2.1 Positive isolated-bundle test: renders Desktop A4 & Mobile 9:16 strictly from .nft.json traced files with zero workspace resolution',
      () => {
        const { bundleRoot, copiedCount } = assembleIsolatedBundle('gh-pdf-isolated-pos-');
        const res = runIsolatedChild(bundleRoot);
        assert.equal(
          res.status,
          0,
          `Isolated child exited with ${res.status}.\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`
        );
        const lines = res.stdout.trim().split('\n');
        const payload = JSON.parse(lines[lines.length - 1]);
        assert.equal(payload.ok, true);
        assert.ok(payload.resolvedReactPdf.startsWith(bundleRoot));
        assert.ok(payload.resolvedPdfkit.startsWith(bundleRoot));
        assert.ok(!payload.resolvedReactPdf.startsWith(WORKSPACE_ROOT));
        assert.ok(!payload.resolvedPdfkit.startsWith(WORKSPACE_ROOT));
        assert.ok(payload.desktopHeader.startsWith('%PDF-'));
        assert.equal(payload.desktopHasEof, true);
        assert.ok(payload.desktopBytes > 10_000);
        assert.ok(payload.mobileHeader.startsWith('%PDF-'));
        assert.equal(payload.mobileHasEof, true);
        assert.ok(payload.mobileBytes > 10_000);

        console.log(
          `        -> Copied ${copiedCount} traced files into ${bundleRoot}; Desktop=${payload.desktopBytes}B, Mobile=${payload.mobileBytes}B; route.js direct load: ${payload.routeModuleDirectLoadNote}`
        );
      }
    );

    await runTest(
      '2.2 Negative isolated-bundle test A: removing pdfkit/js/standard-fonts causes real PDFKit 0.21.0 failure classified as PDFKIT_STANDARD_FONT_MISSING',
      () => {
        const { bundleRoot } = assembleIsolatedBundle('gh-pdf-isolated-neg-pdfkit-');
        const stdFontsDir = path.join(bundleRoot, 'node_modules/pdfkit/js/standard-fonts');
        assert.ok(fs.existsSync(stdFontsDir), 'Expected standard-fonts dir before negative deletion');
        fs.rmSync(stdFontsDir, { recursive: true, force: true });

        const res = runIsolatedChild(bundleRoot);
        assert.notEqual(
          res.status,
          0,
          'Expected isolated render to FAIL when node_modules/pdfkit/js/standard-fonts is removed'
        );
        const stderr = res.stderr || '';
        assert.match(
          stderr,
          /Cannot load the standard font "Helvetica"/i,
          `Expected PDFKit Helvetica error in stderr, got:\n${stderr}`
        );
        assert.match(
          stderr,
          /MODULE_NOT_FOUND/,
          `Expected MODULE_NOT_FOUND cause in stderr, got:\n${stderr}`
        );

        // Verify our classifier classifies this exact actual PDFKit 0.21.0 exception message
        const simulatedActualErr = new Error(stderr);
        assert.equal(
          classifyPortfolioPdfRenderFailure(simulatedActualErr),
          'PDFKIT_STANDARD_FONT_MISSING'
        );
        console.log('        -> Confirmed failure + PDFKIT_STANDARD_FONT_MISSING classification');
      }
    );

    await runTest(
      '2.3 Negative isolated-bundle test B: removing a custom TTF font asset causes failure classified as FONT_ASSETS_MISSING',
      () => {
        const { bundleRoot } = assembleIsolatedBundle('gh-pdf-isolated-neg-font-');
        const interRegular = path.join(bundleRoot, 'src/domain/portfolios/pdf/fonts/Inter-Regular.ttf');
        assert.ok(fs.existsSync(interRegular), 'Expected Inter-Regular.ttf before negative deletion');
        fs.rmSync(interRegular, { force: true });

        const res = runIsolatedChild(bundleRoot);
        assert.notEqual(
          res.status,
          0,
          'Expected isolated render to FAIL when a custom TTF asset is removed'
        );
        const stderr = res.stderr || '';
        assert.match(
          stderr,
          /Missing required local portfolio PDF font assets/i,
          `Expected missing font error in stderr, got:\n${stderr}`
        );
        assert.equal(
          classifyPortfolioPdfRenderFailure(new Error(stderr)),
          'FONT_ASSETS_MISSING'
        );
        console.log('        -> Confirmed failure + FONT_ASSETS_MISSING classification');
      }
    );

    // ---------------------------------------------------------------------------
    // SUITE 3: Structured Diagnostics, Timeout (504), Render Failure (500) & API Shape
    // ---------------------------------------------------------------------------
    console.log('\n[Suite 3] Structured Diagnostics, Timeout (504) vs Render (500) & API Shape');

    await runTest('3.1 Typed PortfolioPdfDiagnosticError classification covers all 6 categories & preserves cause', () => {
      const rootCause = Object.assign(new Error("Cannot find module './standard-fonts/Helvetica.cjs'"), {
        code: 'MODULE_NOT_FOUND',
      });
      const cases: Array<{
        err: unknown;
        expected: ReturnType<typeof classifyPortfolioPdfRenderFailure>;
      }> = [
        {
          err: new PortfolioPdfDiagnosticError('FONT_ASSETS_MISSING', 'missing ttf'),
          expected: 'FONT_ASSETS_MISSING',
        },
        {
          err: new PortfolioPdfDiagnosticError('PDFKIT_STANDARD_FONT_MISSING', 'missing helvetica', {
            cause: rootCause,
          }),
          expected: 'PDFKIT_STANDARD_FONT_MISSING',
        },
        {
          err: new PortfolioPdfDiagnosticError('PDF_LOGO_ASSET_MISSING', 'missing logo'),
          expected: 'PDF_LOGO_ASSET_MISSING',
        },
        {
          err: new PortfolioPdfOperationError('PDF_RENDER_TIMEOUT', 'PDF rendering exceeded the 45s timeout limit.', 504),
          expected: 'PDF_RENDER_TIMEOUT',
        },
        {
          err: new PortfolioPdfDiagnosticError('PDF_LAYOUT_EXCEPTION', 'layout boom'),
          expected: 'PDF_LAYOUT_EXCEPTION',
        },
        {
          err: new PortfolioPdfDiagnosticError('PDF_RENDER_EXCEPTION', 'render boom'),
          expected: 'PDF_RENDER_EXCEPTION',
        },
      ];

      for (const c of cases) {
        assert.equal(classifyPortfolioPdfRenderFailure(c.err), c.expected);
      }

      // Verify cause chain extraction for internal logs
      const summary = extractPortfolioPdfInternalErrorSummary(cases[1].err);
      assert.equal(summary.errorName, 'PortfolioPdfDiagnosticError');
      assert.ok(summary.cause);
      assert.equal(summary.cause.errorCode, 'MODULE_NOT_FOUND');
      assert.match(summary.cause.errorMessage, /Helvetica\.cjs/);

      // Verify fallback classification on untyped errors (including real pdfkit 0.21.0 error format)
      const untypedPdfkitErr = new Error(
        'Cannot load the standard font "Helvetica" from pdfkit\'s package directory...',
        { cause: rootCause }
      );
      assert.equal(
        classifyPortfolioPdfRenderFailure(untypedPdfkitErr),
        'PDFKIT_STANDARD_FONT_MISSING'
      );
      const untypedYogaErr = new Error('Yoga layout node failed');
      untypedYogaErr.stack = 'Error: Yoga layout\n    at layoutPage (node_modules/@react-pdf/layout/lib/index.js:12:3)';
      assert.equal(classifyPortfolioPdfRenderFailure(untypedYogaErr), 'PDF_LAYOUT_EXCEPTION');
      assert.equal(classifyPortfolioPdfRenderFailure(new Error('unexpected failure')), 'PDF_RENDER_EXCEPTION');
    });

    await runTest('3.2 Renderer throws typed PDF_LAYOUT_EXCEPTION when documentBuilder throws and preserves cause', async () => {
      const boom = new Error('Simulated template layout crash');
      const renderer = createPortfolioPdfRenderer({
        documentBuilder: () => {
          throw boom;
        },
      });
      const verifiedFonts = verifyPortfolioPdfFontAssets();
      assert.equal(verifiedFonts.length, 7);

      let caught: unknown = null;
      try {
        await renderer.render({
          portfolioId: '11111111-1111-4111-8111-111111111111',
          portfolioCode: 'PF-DIAG-1',
          versionId: '22222222-2222-4222-8222-222222222222',
          versionNumber: 1,
          generatedAtIso: new Date().toISOString(),
          templateVersion: 'gh-portfolio-desktop-a4-v1',
          generatorVersion: 'gh-pdf-engine-v1',
          format: 'DESKTOP_A4',
          includeFloorPlanPages: false,
          header: {} as never,
          showComparisonMatrix: false,
          comparisonMatrix: [],
          items: [],
          brandLogo: null,
        });
      } catch (err) {
        caught = err;
      }

      assert.ok(caught instanceof PortfolioPdfDiagnosticError);
      assert.equal(caught.category, 'PDF_LAYOUT_EXCEPTION');
      assert.equal(caught.cause, boom);
    });

    await runTest('3.3 handlePortfolioApiError preserves exact HTTP 500 & 504 response shapes with zero leaked paths/details', async () => {
      const renderErr = new PortfolioPdfOperationError(
        'PDF_RENDER_FAILED',
        'Failed to render portfolio PDF document from frozen snapshot.',
        500
      );
      const renderResp = handlePortfolioApiError(renderErr, 'fallback');
      assert.equal(renderResp.status, 500);
      const renderJson = (await renderResp.json()) as Record<string, unknown>;
      assert.deepEqual(Object.keys(renderJson).sort(), ['code', 'error']);
      assert.equal(renderJson.code, 'PDF_RENDER_FAILED');
      assert.equal(renderJson.error, 'Failed to render portfolio PDF document from frozen snapshot.');
      assert.equal('details' in renderJson, false);

      const timeoutErr = new PortfolioPdfOperationError(
        'PDF_RENDER_TIMEOUT',
        'PDF rendering exceeded the 45s timeout limit.',
        504
      );
      const timeoutResp = handlePortfolioApiError(timeoutErr, 'fallback');
      assert.equal(timeoutResp.status, 504);
      const timeoutJson = (await timeoutResp.json()) as Record<string, unknown>;
      assert.deepEqual(Object.keys(timeoutJson).sort(), ['code', 'error']);
      assert.equal(timeoutJson.code, 'PDF_RENDER_TIMEOUT');
      assert.match(String(timeoutJson.error), /timeout limit/i);
      assert.equal('details' in timeoutJson, false);
    });

    // ---------------------------------------------------------------------------
    // SUITE 4: End-to-End Render, Snapshot Edge Cases, Mock Storage & Lifecycle
    // ---------------------------------------------------------------------------
    console.log('\n[Suite 4] Full Render, Snapshot Edge Cases, Mock Storage & Lifecycle');

    const fixtureDirName = `.tmp-phase2-pdf-fixtures-${crypto.randomBytes(4).toString('hex')}`;
    const fixtureRelDir = `images/${fixtureDirName}`;
    const fixtureAbsDir = path.resolve(WORKSPACE_ROOT, 'public', fixtureRelDir);

    try {
      await createSyntheticJpegFixture(path.join(fixtureAbsDir, 'project-hero.jpg'), 1200, 800, {
        r: 42,
        g: 74,
        b: 108,
      });
      await createSyntheticJpegFixture(path.join(fixtureAbsDir, 'floorplan-3bhk.jpg'), 1000, 750, {
        r: 235,
        g: 232,
        b: 224,
      });

      const ownerActor = {
        role: 'ADMIN' as const,
        staff: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'advisor@greathomes.test',
          name: 'Aarav Kulkarni',
          role: 'ADMIN',
        },
      };

      const projectId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const devId = '99999999-9999-4999-8999-999999999999';
      const mockProjects = new Map<string, any>([
        [
          projectId,
          {
            id: projectId,
            developerId: devId,
            slug: 'synthetic-baner-enclave',
            name: 'Synthetic Baner Enclave',
            status: 'UNDER_CONSTRUCTION',
            lifecycleStatus: 'PUBLISHED',
            isPublished: true,
            propertyType: 'APARTMENT',
            startingPrice: 16500000,
            priceOnRequest: false,
            possession: 'Dec 2028',
            projectArea: '4.5 Acres',
            address: 'Synthetic Avenue, Baner, Pune',
            overview: 'Curated luxury residences priced from ₹1.65 Cr with ₹0 hidden fees.',
            amenities: ['Clubhouse', 'Swimming Pool', 'EV Charging'],
            developer: { id: devId, name: 'Great Homes Partner Dev', slug: 'gh-partner-dev' },
            location: {
              id: 'loc-p2-baner',
              name: 'Baner',
              slug: 'baner',
              city: 'Pune',
              region: 'West Pune',
            },
            rera: { hasVerifiedReraBadge: true, registrationNumber: 'P52100099999' },
            media: [
              {
                id: 'p2-pm-1',
                url: `/${fixtureRelDir}/project-hero.jpg`,
                category: 'EXTERIOR',
                mediaType: 'IMAGE',
                altText: 'Synthetic Project Exterior',
                sortOrder: 0,
                isFeatured: true,
              },
              {
                id: 'p2-pm-skip',
                url: '/non-existent-image-skip.jpg',
                category: 'EXTERIOR',
                mediaType: 'IMAGE',
                altText: 'Missing image candidate to verify skip resilience',
                sortOrder: 1,
                isFeatured: false,
              },
            ],
            configurations: [
              {
                id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                name: '3 BHK Luxe',
                bedroomCount: 3,
                typology: '3 BHK',
                carpetArea: 1120,
                builtUpArea: 1420,
                price: 16500000,
                priceBasis: 'CARPET_AREA',
                priceOnRequest: false,
                availability: 'AVAILABLE',
                floorPlans: [
                  {
                    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
                    url: `/${fixtureRelDir}/floorplan-3bhk.jpg`,
                    mediaType: 'FLOOR_PLAN',
                    caption: '3 BHK Typical Unit Plan',
                    altText: '3 BHK Typical Unit Plan',
                    sortOrder: 0,
                  },
                ],
              },
            ],
          },
        ],
      ]);

      const mockInventoryService = new PortfolioInventoryService({
        getPublicProjectById: async (id: string) => mockProjects.get(id) ?? null,
        getPublicResaleById: async () => null,
        getPublicRentalById: async () => null,
      } as never);

      const clientService = new PortfolioClientService(portfolioRepository);
      const portfolioService = new PortfolioService(
        portfolioRepository,
        clientService,
        mockInventoryService
      );
      const lifecycleService = new PortfolioVersionLifecycleService(
        portfolioRepository,
        mockInventoryService
      );
      const mockStorage = new IsolatedMockPrivateStorage();
      const storageService = new PortfolioPdfStorageService(mockStorage as never);
      const imagePipeline = new PortfolioImagePipelineService();
      const realRenderer = createPortfolioPdfRenderer();

      const client = await clientService.createClient(
        {
          fullName: 'Meera Deshmukh',
          phone: '+919999000222',
          email: 'meera.deshmukh@example.test',
          transactionIntent: 'BUY',
          preferredLocations: ['Baner'],
          preferredBedrooms: [3],
          preferredPropertyTypes: ['APARTMENT'],
          budgetMin: 15000000,
          budgetMax: 25000000,
          requirementSummary: 'Looking for 3 BHK options in Baner under ₹2.50 Cr.',
        },
        ownerActor
      );

      const portfolio = await portfolioService.createPortfolio(
        {
          clientId: client.id,
          title: 'Baner Curated Shortlist',
          subtitle: 'Verified 3 BHK Residences',
          showComparisonMatrix: true,
        },
        ownerActor
      );

      await portfolioService.addItemToPortfolio(
        portfolio.id,
        {
          itemType: 'PROJECT',
          projectId,
          advisorRecommended: true,
          recommendationTier: 'BEST_MATCH',
          advisorNotes: 'Strong layout and carpet efficiency at ₹1.65 Cr entry.',
        },
        ownerActor
      );

      const makeService = (overrides: Record<string, unknown> = {}) =>
        new PortfolioPdfGenerationService({
          repo: portfolioRepository,
          lifecycleService,
          imagePipeline,
          pdfRenderer: realRenderer,
          storageService,
          inFlightMap: new Map(),
          enforcePrivateR2InPreview: false,
          ...overrides,
        });

      let readyVersionId = '';

      await runTest(
        '4.1 Desktop A4 end-to-end generation with ₹ glyphs, property image, floor plan, SHA-256 & mock storage verification',
        async () => {
          const service = makeService();
          const res = await service.initiateAndGeneratePortfolioPdf(
            portfolio.id,
            { format: 'desktop', includeFloorPlanPages: true },
            ownerActor
          );
          assert.equal(res.version.versionStatus, 'READY');
          assert.equal(res.format, 'DESKTOP_A4');
          assert.equal(res.includeFloorPlanPages, true);
          assert.ok(res.pdfPageCount >= 2);
          assert.ok(res.pdfFileSizeBytes > 20_000);
          assert.equal('pdfStorageKey' in res.version, false, 'Public version DTO must never expose pdfStorageKey');

          const persisted = await portfolioRepository.findVersionById(portfolio.id, res.version.id);
          assert.ok(persisted?.version.pdfStorageKey, 'Expected internal persisted pdfStorageKey');

          const stored = await mockStorage.read(persisted.version.pdfStorageKey);
          assert.ok(stored, 'Expected PDF persisted in isolated mock storage');
          assert.equal(sha256Hex(stored), res.pdfChecksumSha256);
          const validated = validatePortfolioPdfBinary(stored);
          assert.equal(validated.hasPdfHeader, true);
          assert.equal(validated.hasEofMarker, true);
          readyVersionId = res.version.id;
        }
      );

      await runTest(
        '4.2 Mobile 9:16 end-to-end generation supersedes prior READY v1 and validates cleanly',
        async () => {
          const service = makeService();
          const res = await service.initiateAndGeneratePortfolioPdf(
            portfolio.id,
            { format: 'mobile', includeFloorPlanPages: true },
            ownerActor
          );
          assert.equal(res.version.versionStatus, 'READY');
          assert.equal(res.format, 'MOBILE_9_16');
          assert.ok(res.pdfPageCount >= 2);

          const v1 = await portfolioRepository.findVersionById(portfolio.id, readyVersionId);
          assert.equal(v1?.version.versionStatus, 'SUPERSEDED');
          readyVersionId = res.version.id;
        }
      );

      await runTest(
        '4.3 Legacy snapshot (no projectConfigurations, no includeFloorPlanPages, null optional fields, brandLogo: null) renders without logo warning',
        async () => {
          const warnCalls: unknown[][] = [];
          const origWarn = console.warn;
          console.warn = (...args: unknown[]) => {
            warnCalls.push(args);
          };
          try {
            const legacyModel = {
              portfolioId: portfolio.id,
              portfolioCode: portfolio.portfolioCode,
              versionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
              versionNumber: 99,
              generatedAtIso: new Date().toISOString(),
              templateVersion: 'gh-portfolio-desktop-a4-v1',
              generatorVersion: 'gh-pdf-engine-v1',
              format: 'DESKTOP_A4' as const,
              includeFloorPlanPages: false,
              header: {
                portfolioId: portfolio.id,
                portfolioCode: portfolio.portfolioCode,
                title: 'Legacy Shortlist',
                subtitle: null,
                clientName: 'Legacy Client',
                clientCity: null,
                clientTransactionIntent: null,
                clientPreferredLocations: null,
                clientPreferredBedrooms: null,
                clientPreferredPropertyTypes: null,
                clientBudgetMin: null,
                clientBudgetMax: null,
                clientRequirementSummary: null,
                advisorName: null,
                advisorRole: null,
                advisorPhone: null,
                advisorWhatsapp: null,
                advisorEmail: null,
                advisorIntroNote: null,
                showComparisonMatrix: false,
                generatedAtIso: new Date().toISOString(),
              } as any,
              showComparisonMatrix: false,
              comparisonMatrix: [],
              items: [
                {
                  itemId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
                  portfolioItemId: null,
                  itemType: 'PROJECT' as const,
                  sortOrder: 1,
                  advisorRecommended: false,
                  recommendationTier: null,
                  advisorNotes: null,
                  includeBrochureLink: false,
                  brochureDownloadUrl: null,
                  displayedPriceLabel: '₹1.25 Cr',
                  displayedPriceAmount: 12500000,
                  isPriceOverride: false,
                  priceOverrideNote: null,
                  canonicalPublicUrl: null,
                  snapshotData: {
                    sourceId: projectId,
                    itemType: 'PROJECT',
                    title: 'Legacy Tower',
                    subtitle: null,
                    locality: 'Wakad',
                    city: 'Pune',
                    propertyType: 'APARTMENT',
                    displayedPriceLabel: '₹1.25 Cr',
                    media: [],
                  } as any,
                  images: [],
                },
              ],
              brandLogo: null,
            };

            const rendered = await realRenderer.render(legacyModel, { format: 'DESKTOP_A4' });
            assert.ok(rendered.byteLength > 10_000);
            assert.ok(rendered.pageCount >= 1);
            assert.equal(
              warnCalls.some((c) => JSON.stringify(c).includes('PDF_LOGO_ASSET_MISSING')),
              false,
              'Injected null brandLogo must not emit spurious PDF_LOGO_ASSET_MISSING warnings'
            );
          } finally {
            console.warn = origWarn;
          }
        }
      );

      await runTest(
        '4.4 Generic render failure returns HTTP 500 PDF_RENDER_FAILED, logs structured category+cause, marks new version FAILED, and preserves prior READY version',
        async () => {
          const errorLogs: unknown[][] = [];
          const origError = console.error;
          console.error = (...args: unknown[]) => {
            errorLogs.push(args);
          };

          try {
            const rootCause = Object.assign(new Error("Cannot find module './standard-fonts/Helvetica.cjs'"), {
              code: 'MODULE_NOT_FOUND',
            });
            const failingRenderer = {
              generatorVersion: realRenderer.generatorVersion,
              templateVersion: realRenderer.templateVersion,
              render: async () => {
                throw new PortfolioPdfDiagnosticError(
                  'PDFKIT_STANDARD_FONT_MISSING',
                  'Cannot load the standard font "Helvetica"',
                  { cause: rootCause }
                );
              },
              renderDesktop: realRenderer.renderDesktop.bind(realRenderer),
              renderMobile: realRenderer.renderMobile.bind(realRenderer),
              renderSmokeTest: realRenderer.renderSmokeTest.bind(realRenderer),
            };

            const service = makeService({ pdfRenderer: failingRenderer });
            let caught: unknown = null;
            try {
              await service.initiateAndGeneratePortfolioPdf(
                portfolio.id,
                { format: 'desktop' },
                ownerActor
              );
            } catch (err) {
              caught = err;
            }

            assert.ok(caught instanceof PortfolioPdfOperationError);
            assert.equal(caught.code, 'PDF_RENDER_FAILED');
            assert.equal(caught.statusCode, 500);
            assert.equal(caught.message, 'Failed to render portfolio PDF document from frozen snapshot.');
            assert.equal(caught.details, undefined);

            const structuredLog = errorLogs.find(
              (args) =>
                typeof args[0] === 'string' &&
                args[0].includes('[PortfolioPdfGenerationService] PDF render failed:') &&
                typeof args[1] === 'object' &&
                args[1] !== null
            );
            assert.ok(structuredLog, 'Expected structured server error log');
            const logPayload = structuredLog[1] as Record<string, any>;
            assert.equal(logPayload.category, 'PDFKIT_STANDARD_FONT_MISSING');
            assert.equal(logPayload.cause?.errorCode, 'MODULE_NOT_FOUND');

            // Prior READY version remains untouched
            const priorReady = await portfolioRepository.findVersionById(portfolio.id, readyVersionId);
            assert.equal(priorReady?.version.versionStatus, 'READY');

            // Failed version is immutable and cannot be retried directly
            const allVersions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
            const failedVer = allVersions.find((v) => v.versionStatus === 'FAILED');
            assert.ok(failedVer, 'Expected a persisted FAILED version record');
            await assert.rejects(
              () =>
                service.generatePdfForExistingVersion(
                  portfolio.id,
                  failedVer.id,
                  { format: 'desktop' },
                  ownerActor
                ),
              (err: unknown) =>
                err instanceof PortfolioPdfOperationError && err.statusCode === 409
            );
          } finally {
            console.error = origError;
          }
        }
      );

      await runTest(
        '4.5 Render timeout returns HTTP 504 PDF_RENDER_TIMEOUT, logs PDF_RENDER_TIMEOUT category, and preserves prior READY version',
        async () => {
          const errorLogs: unknown[][] = [];
          const origError = console.error;
          console.error = (...args: unknown[]) => {
            errorLogs.push(args);
          };

          try {
            const slowRenderer = {
              generatorVersion: realRenderer.generatorVersion,
              templateVersion: realRenderer.templateVersion,
              render: async () => {
                await new Promise((resolve) => setTimeout(resolve, 1_500));
                return realRenderer.renderSmokeTest();
              },
              renderDesktop: realRenderer.renderDesktop.bind(realRenderer),
              renderMobile: realRenderer.renderMobile.bind(realRenderer),
              renderSmokeTest: realRenderer.renderSmokeTest.bind(realRenderer),
            };

            const service = makeService({
              pdfRenderer: slowRenderer,
              renderTimeoutMs: 1_000,
            });

            let caught: unknown = null;
            try {
              await service.initiateAndGeneratePortfolioPdf(
                portfolio.id,
                { format: 'desktop' },
                ownerActor
              );
            } catch (err) {
              caught = err;
            }

            assert.ok(caught instanceof PortfolioPdfOperationError);
            assert.equal(caught.code, 'PDF_RENDER_TIMEOUT');
            assert.equal(caught.statusCode, 504);

            const structuredLog = errorLogs.find(
              (args) =>
                typeof args[0] === 'string' &&
                args[0].includes('[PortfolioPdfGenerationService] PDF render failed:') &&
                typeof args[1] === 'object' &&
                args[1] !== null
            );
            assert.ok(structuredLog, 'Expected structured server log for timeout');
            assert.equal((structuredLog[1] as Record<string, any>).category, 'PDF_RENDER_TIMEOUT');

            const priorReady = await portfolioRepository.findVersionById(portfolio.id, readyVersionId);
            assert.equal(priorReady?.version.versionStatus, 'READY');
          } finally {
            console.error = origError;
          }
        }
      );

      await runTest(
        '4.6 Corrupted mock storage upload triggers post-upload verification failure, deletes orphan object, and preserves prior READY version',
        async () => {
          mockStorage.corruptNextPut = true;
          const deletedBefore = mockStorage.deletedKeys.length;
          const service = makeService();
          await assert.rejects(
            () =>
              service.initiateAndGeneratePortfolioPdf(
                portfolio.id,
                { format: 'desktop' },
                ownerActor
              ),
            (err: unknown) =>
              err instanceof PortfolioPdfOperationError &&
              err.code === 'STORED_PDF_VERIFICATION_FAILED' &&
              err.statusCode === 502
          );
          assert.ok(
            mockStorage.deletedKeys.length > deletedBefore,
            'Expected corrupted orphan object to be deleted from mock storage'
          );
          const priorReady = await portfolioRepository.findVersionById(portfolio.id, readyVersionId);
          assert.equal(priorReady?.version.versionStatus, 'READY');
        }
      );
    } finally {
      fs.rmSync(fixtureAbsDir, { recursive: true, force: true });
    }

    // ---------------------------------------------------------------------------
    // SUITE 5: Retry UX Failure-Refresh Verification
    // ---------------------------------------------------------------------------
    console.log('\n[Suite 5] Retry UX Failure-Refresh Verification');

    await runTest('5.1 PortfolioGeneratePdfModal invokes onRefreshStatus in failure catch block without masking primary error', () => {
      const modalSrc = fs.readFileSync(
        path.resolve(WORKSPACE_ROOT, 'src/components/admin/portfolios/PortfolioGeneratePdfModal.tsx'),
        'utf8'
      );
      const catchIdx = modalSrc.indexOf('setErrorMessage(mapPortfolioPdfErrorMessage(err));');
      assert.ok(catchIdx > 0, 'Expected setErrorMessage(mapPortfolioPdfErrorMessage(err)) in modal');
      const catchSlice = modalSrc.slice(catchIdx, catchIdx + 350);
      assert.match(
        catchSlice,
        /try\s*\{\s*await onRefreshStatus\(\);\s*\}\s*catch/,
        'Expected non-throwing await onRefreshStatus() inside handleSubmit catch block'
      );

      // Verify modal renders cleanly via SSR when FAILED and READY versions coexist
      const html = renderToStaticMarkup(
        React.createElement(PortfolioGeneratePdfModal, {
          isOpen: true,
          portfolio: {
            id: '11111111-1111-4111-8111-111111111111',
            portfolioCode: 'PF-MODAL-1',
            clientId: '22222222-2222-4222-8222-222222222222',
            clientName: 'Test Client',
            title: 'Test Portfolio',
            subtitle: null,
            status: 'ACTIVE',
            ownerStaffId: '33333333-3333-4333-8333-333333333333',
            ownerStaffName: 'Advisor',
            assignedStaffId: '33333333-3333-4333-8333-333333333333',
            assignedStaffName: 'Advisor',
            itemCount: 1,
            latestVersionNumber: 2,
            showComparisonMatrix: true,
            defaultShareExpiryDays: 30,
            defaultBrochureExpiryDays: 30,
            lastGeneratedAt: '2026-12-12T10:00:00.000Z',
            lastSharedAt: null,
            archivedAt: null,
            createdAt: '2026-12-12T10:00:00.000Z',
            updatedAt: '2026-12-12T10:00:00.000Z',
            advisorIntroNote: null,
            advisorNameOverride: null,
            advisorRoleOverride: null,
            advisorPhoneOverride: null,
            advisorWhatsappOverride: null,
            advisorEmailOverride: null,
            client: null,
            items: [],
            versions: [],
          },
          versions: [
            {
              id: '44444444-4444-4444-8444-444444444444',
              portfolioId: '11111111-1111-4111-8111-111111111111',
              versionNumber: 2,
              versionStatus: 'FAILED',
              itemCount: 1,
              shareExpiryDays: 30,
              brochureAccessExpiryDays: 30,
              generatedByStaffId: '33333333-3333-4333-8333-333333333333',
              generatedByStaffName: 'Advisor',
              generatedAt: '2026-12-12T10:30:00.000Z',
              generationStartedAt: '2026-12-12T10:29:50.000Z',
              generationCompletedAt: null,
              supersededAt: null,
              failureReason: 'Failed to render portfolio PDF document from frozen snapshot.',
              templateVersion: 'gh-portfolio-desktop-a4-v1',
              generatorVersion: 'gh-pdf-engine-v1',
              pdfFilename: null,
              pdfFileSizeBytes: null,
              pdfPageCount: null,
              pdfChecksumSha256: null,
              pdfStorageProvider: null,
              includeFloorPlanPages: false,
            },
          ],
          canPublish: true,
          canRead: true,
          hasUnsavedChanges: false,
          unsavedAreas: [],
          onClose: () => undefined,
          onNavigateToUnsaved: () => undefined,
          onGenerated: () => undefined,
          onRefreshStatus: () => undefined,
          onOpenHistory: () => undefined,
        })
      );
      assert.ok(html.includes('Generate Portfolio PDF'));
      assert.ok(loadPortfolioPdfBrandLogo().buffer.byteLength > 10_000);
    });
  } finally {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  console.log('\n----------------------------------------------------------------------');
  console.log(`PHASE 2 VERIFICATION SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('----------------------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
