/**
 * Great Homes V2 — Phase 4 Stage 1 Smoke Verification Script
 *
 * Run with:
 *   npx tsx scripts/verify-pdf-stage1-smoke.ts
 *
 * Verifies:
 * 1. Local OFL TTF font assets exist and include Indian Rupee glyph ₹ (U+20B9).
 * 2. Great Homes print PNG logo exists, is valid transparent PNG, and loads cleanly.
 * 3. `@react-pdf/renderer` v4 `renderToBuffer()` works cleanly under Node.js + React 19.
 * 4. Output binary starts with `%PDF-`, ends with `%%EOF`, is non-empty, has >= 1 page,
 *    embeds TrueType fonts, and encodes the Unicode Rupee glyph (U+20B9) in ToUnicode CMaps.
 * 5. Records render timing and Node.js memory observations.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import React from 'react';
import sharp from 'sharp';
import {
  PORTFOLIO_PDF_FONT_MANIFEST,
  loadPortfolioPdfBrandLogo,
  resolvePortfolioPdfFontsDir,
  verifyPortfolioPdfFontAssets,
} from '@/src/domain/portfolios/pdf/portfolioPdfFonts';
import {
  createPortfolioPdfRenderer,
  validatePortfolioPdfBinary,
} from '@/src/domain/portfolios/pdf/portfolioPdfRenderer';

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Inspects compressed FlateDecode streams inside the generated PDF binary to confirm
 * that the embedded font ToUnicode CMap actually maps Unicode U+20B9 (₹).
 */
function inspectGeneratedPdfStreams(pdfBuffer: Buffer): {
  embeddedFontCount: number;
  toUnicodeMatchesForRupee: number;
  mediaBoxA4Match: boolean;
  mediaBoxRaw: string | null;
} {
  const raw = pdfBuffer.toString('latin1');
  const fontDescriptorMatches = raw.match(/\/FontFile2\b/g);
  const embeddedFontCount = fontDescriptorMatches ? fontDescriptorMatches.length : 0;
  const mediaBoxMatch = raw.match(
    /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/
  );
  const mediaBoxRaw = mediaBoxMatch ? mediaBoxMatch[0] : null;
  const mediaBoxA4Match = Boolean(
    mediaBoxMatch &&
      Math.abs(Number(mediaBoxMatch[1])) < 0.01 &&
      Math.abs(Number(mediaBoxMatch[2])) < 0.01 &&
      Math.abs(Number(mediaBoxMatch[3]) - 595.28) < 0.1 &&
      Math.abs(Number(mediaBoxMatch[4]) - 841.89) < 0.1
  );

  let toUnicodeMatchesForRupee = 0;
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    let decodedText = '';
    try {
      decodedText = zlib.inflateSync(streamBytes).toString('latin1');
    } catch {
      decodedText = match[1];
    }

    if (decodedText.includes('begincmap') && /<20B9>/i.test(decodedText)) {
      toUnicodeMatchesForRupee += 1;
    }
  }

  return {
    embeddedFontCount,
    toUnicodeMatchesForRupee,
    mediaBoxA4Match,
    mediaBoxRaw,
  };
}

async function main(): Promise<void> {
  console.log('=== Great Homes V2 — Phase 4 Stage 1 PDF Engine Smoke Test ===');
  console.log(`Node.js: ${process.version} | React: ${React.version}`);

  // 1. Verify local fonts & OFL licence notices
  const verifiedFonts = verifyPortfolioPdfFontAssets();
  const fontsDir = resolvePortfolioPdfFontsDir();
  const uniqueLicences = Array.from(
    new Set(PORTFOLIO_PDF_FONT_MANIFEST.map((f) => f.licenseFile))
  );
  for (const licence of uniqueLicences) {
    const licencePath = path.join(fontsDir, licence);
    if (!fs.existsSync(licencePath)) {
      throw new Error(`Missing font licence file: ${licencePath}`);
    }
  }
  console.log(
    `[PASS] Verified ${verifiedFonts.length} local static TTF fonts and ${uniqueLicences.length} SIL OFL 1.1 licence files.`
  );

  // 2. Verify brand logo PNG
  const brandLogo = loadPortfolioPdfBrandLogo();
  const logoMeta = await sharp(brandLogo.buffer).metadata();
  if (!logoMeta.hasAlpha || logoMeta.format !== 'png') {
    throw new Error('Brand logo PNG is missing alpha channel or invalid format.');
  }
  console.log(
    `[PASS] Verified print PNG logo: ${logoMeta.width}x${logoMeta.height}px, alpha=${logoMeta.hasAlpha}, ${brandLogo.buffer.byteLength} bytes.`
  );

  // 3. Measure memory before rendering
  const memBefore = process.memoryUsage();

  // 4. Render Stage 1 smoke test PDF via @react-pdf/renderer v4 renderToBuffer()
  const renderer = createPortfolioPdfRenderer();
  const result = await renderer.renderSmokeTest({
    title: 'GREAT HOMES — CURATED PORTFOLIO FOUNDATION',
    subtitle:
      'Verified A4 portrait PDF smoke test under Next.js 15.5.28, React 19.0.0, and Node.js server runtime.',
    samplePrices: ['₹85.00 L', '₹1.45 Cr', '₹42,000 / mo'],
  });

  const memAfterFirst = process.memoryUsage();

  // Run a second warm render to verify idempotent font registration & warm latency
  const warmResult = await renderer.renderSmokeTest({
    title: 'GREAT HOMES — WARM RENDER CHECK',
    samplePrices: ['₹64.50 L', '₹2.10 Cr', '₹38,500 / mo'],
  });
  const memAfterSecond = process.memoryUsage();

  // 5. Binary validation & stream inspection
  const binaryCheck = validatePortfolioPdfBinary(result.buffer);
  const streamCheck = inspectGeneratedPdfStreams(result.buffer);

  if (!streamCheck.mediaBoxA4Match) {
    throw new Error('Generated PDF MediaBox does not match A4 portrait (595.28 x 841.89 pt).');
  }
  if (streamCheck.embeddedFontCount < 3) {
    throw new Error(
      `Expected >= 3 embedded TrueType font streams (/FontFile2), found ${streamCheck.embeddedFontCount}.`
    );
  }
  if (streamCheck.toUnicodeMatchesForRupee < 1) {
    throw new Error(
      'Indian Rupee glyph U+20B9 (₹) was NOT found in any embedded PDF ToUnicode CMap stream.'
    );
  }

  // Write temporary artifact outside repository for optional manual inspection
  const tmpOutPath = '/tmp/gh-phase4-stage1-smoke.pdf';
  fs.writeFileSync(tmpOutPath, result.buffer);

  console.log('[PASS] Binary PDF validation:', {
    header: result.buffer.subarray(0, 8).toString('latin1').trim(),
    hasPdfHeader: binaryCheck.hasPdfHeader,
    hasEofMarker: binaryCheck.hasEofMarker,
    byteLength: binaryCheck.byteLength,
    pageCount: binaryCheck.pageCount,
    checksumSha256: binaryCheck.checksumSha256,
  });
  console.log('[PASS] Structural PDF inspection:', {
    a4PortraitMediaBox: streamCheck.mediaBoxA4Match,
    embeddedTrueTypeFonts: streamCheck.embeddedFontCount,
    rupeeU20B9ToUnicodeCMaps: streamCheck.toUnicodeMatchesForRupee,
    outputPath: tmpOutPath,
  });
  console.log('[PASS] Render timing:', {
    coldRenderMs: result.renderDurationMs,
    warmRenderMs: warmResult.renderDurationMs,
    warmByteLength: warmResult.byteLength,
  });
  console.log('[INFO] Memory observations:', {
    before: {
      rss: formatMb(memBefore.rss),
      heapUsed: formatMb(memBefore.heapUsed),
      external: formatMb(memBefore.external),
    },
    afterColdRender: {
      rss: formatMb(memAfterFirst.rss),
      heapUsed: formatMb(memAfterFirst.heapUsed),
      external: formatMb(memAfterFirst.external),
    },
    afterWarmRender: {
      rss: formatMb(memAfterSecond.rss),
      heapUsed: formatMb(memAfterSecond.heapUsed),
      external: formatMb(memAfterSecond.external),
    },
  });
  console.log('=== STAGE 1 SMOKE TEST PASSED ===');
}

main().catch((err) => {
  console.error('=== STAGE 1 SMOKE TEST FAILED ===');
  console.error(err);
  process.exit(1);
});
