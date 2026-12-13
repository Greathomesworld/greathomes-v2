/**
 * Great Homes V2 — Phase 4, Stage 3
 * Image Pipeline & Private PDF Storage Integration — Automated Verification Suite
 *
 * Covers:
 *  A. Image Validation & Sharp Processing (formats, limits, EXIF orientation, metadata strip,
 *     transparency flattening, hero/gallery resizing, baseline JPEG, 1.5 MB cap)
 *  B. Secure Retrieval, SSRF & DNS-Rebinding Protection (public R2 read(key), confined local
 *     /uploads + symlink block, exact HTTPS allowlist, IPv4/IPv6 blocklist, validated IP pinning,
 *     real TLS SNI & cert hostname verification, redirect rejection, 10 MB stream cap, timeout)
 *  C. Portfolio Image Selection, Bounded Concurrency & 12x5 (60-Image) Memory Stress Test
 *  D. Private PDF Storage Adapter (PII-free object key, Stage 1 binary validation, upload/read/
 *     stream/exists/checksum/delete, no public/signed URLs, no public fallback, secret redaction)
 *  E. Controlled Live Private R2 Round-Trip Check (strictly Preview + greathomes-private only;
 *     reports BLOCKED cleanly if Preview R2 credentials are not configured in this container)
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import dotenv from 'dotenv';
import sharp from 'sharp';

for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

import { isPreviewRuntime } from '../src/db/client';
import {
  DEFAULT_PRIVATE_CACHE_CONTROL,
  hasAnyPrivateR2EnvVar,
  PrivateR2StorageProvider,
  resolvePrivateR2Config,
  resolvePrivateStorageEnvPrefix,
  TestSandboxPrivateStorageProvider,
} from '../src/domain/media/storage/privateStorageProvider';
import type { StorageProvider } from '../src/domain/media/storage/storageProvider';
import type { CuratedMediaItemDto } from '../src/domain/portfolios/dto/portfolioDto';
import {
  GALLERY_IMAGE_MAX_HEIGHT,
  GALLERY_IMAGE_MAX_WIDTH,
  HERO_IMAGE_MAX_HEIGHT,
  HERO_IMAGE_MAX_WIDTH,
  MAX_INPUT_IMAGE_BYTES,
  PortfolioImageError,
} from '../src/domain/portfolios/media/portfolioImagePolicy';
import {
  PortfolioImagePipelineService,
  type PortfolioPropertyImageCandidateInput,
} from '../src/domain/portfolios/media/portfolioImagePipelineService';
import {
  detectSupportedImageFormat,
  isSharpAvifDecodeSupported,
  processPortfolioImageForPdf,
} from '../src/domain/portfolios/media/portfolioImageProcessor';
import {
  isBlockedIpv4Address,
  isBlockedIpv6Address,
  isIpLiteralHostname,
  resolvePortfolioImageSource,
  type PortfolioImageHttpsRequestFn,
} from '../src/domain/portfolios/media/portfolioImageSourceResolver';
import { createPortfolioPdfRenderer } from '../src/domain/portfolios/pdf/portfolioPdfRenderer';
import {
  buildPortfolioPdfContentDisposition,
  buildPortfolioPdfRelativeObjectKey,
  buildSafePortfolioPdfDownloadFilename,
  parsePortfolioPdfObjectKey,
} from '../src/domain/portfolios/storage/portfolioPdfObjectKey';
import {
  PortfolioPdfChecksumMismatchError,
  PortfolioPdfStorageService,
} from '../src/domain/portfolios/storage/portfolioPdfStorageService';

let passed = 0;
let failed = 0;
let blocked = 0;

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

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function makeCandidate(
  id: string,
  url: string,
  sortOrder: number,
  extra?: Partial<CuratedMediaItemDto>
): CuratedMediaItemDto {
  return {
    id,
    url,
    category: extra?.category ?? 'EXTERIOR',
    mediaType: extra?.mediaType ?? 'IMAGE',
    altText: extra?.altText ?? `Photo ${id}`,
    caption: extra?.caption ?? null,
    sortOrder,
    isFeatured: extra?.isFeatured ?? sortOrder === 0,
  };
}

function generateSelfSignedCert(tmpDir: string, cn: string, sanDns: string): { key: string; cert: string } {
  const keyPath = path.join(tmpDir, `${cn}.key`);
  const certPath = path.join(tmpDir, `${cn}.crt`);
  const cfgPath = path.join(tmpDir, `${cn}.cnf`);
  fs.writeFileSync(
    cfgPath,
    [
      '[req]',
      'distinguished_name=dn',
      'x509_extensions=v3_req',
      'prompt=no',
      '[dn]',
      `CN=${cn}`,
      '[v3_req]',
      'basicConstraints=CA:FALSE',
      'keyUsage=digitalSignature,keyEncipherment',
      'extendedKeyUsage=serverAuth',
      `subjectAltName=DNS:${sanDns}`,
    ].join('\n')
  );
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-days',
      '1',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-config',
      cfgPath,
    ],
    { stdio: 'ignore' }
  );
  return {
    key: fs.readFileSync(keyPath, 'utf8'),
    cert: fs.readFileSync(certPath, 'utf8'),
  };
}

/**
 * Helper for tests ONLY: forwards an outbound `https.request` whose `lookup` callback
 * was pinned by production code to a validated public IP (`expectedPinnedIp`) onto a
 * local test `https.createServer` port while running Node's REAL TLS handshake, REAL SNI,
 * and REAL `tls.checkServerIdentity` certificate hostname validation against `ca`.
 */
function createPinnedTlsTestRequestWrapper(params: {
  localPort: number;
  ca: string;
  expectedPinnedIp: string;
  expectedHost: string;
  observed: {
    lookupCalls: number;
    pinnedAddresses: string[];
    servernames: string[];
    hostHeaders: string[];
    rejectUnauthorizedFlags: boolean[];
  };
}): PortfolioImageHttpsRequestFn {
  return (options, callback) => {
    params.observed.servernames.push(String(options.servername || ''));
    params.observed.hostHeaders.push(String((options.headers as Record<string, unknown>)?.Host || ''));
    params.observed.rejectUnauthorizedFlags.push(options.rejectUnauthorized !== false);

    // Wrap production's pinned lookup callback: Node's real https.request invokes this,
    // which invokes production's pinned lookup, asserts it returned ONLY expectedPinnedIp
    // (never re-querying DNS), and then directs the local test socket to 127.0.0.1:<localPort>.
    assert.equal(typeof options.lookup, 'function', 'Resolver must supply a pinned lookup callback');
    const prodLookup = options.lookup as any;

    const testOpts: https.RequestOptions = {
      ...options,
      port: params.localPort,
      ca: params.ca,
      rejectUnauthorized: options.rejectUnauthorized,
      servername: options.servername,
      checkServerIdentity: options.checkServerIdentity ?? tls.checkServerIdentity,
      lookup: ((host: string, lookupOpts: any, cb?: any) => {
        const callbackFn = typeof lookupOpts === 'function' ? lookupOpts : cb;
        const optsArg = typeof lookupOpts === 'function' ? {} : lookupOpts;
        prodLookup(host, optsArg, (err: unknown, addrOrList: any) => {
          if (err) {
            callbackFn(err);
            return;
          }
          const actualIp = Array.isArray(addrOrList) ? addrOrList[0]?.address : addrOrList;
          params.observed.lookupCalls++;
          params.observed.pinnedAddresses.push(actualIp);
          try {
            assert.equal(
              actualIp,
              params.expectedPinnedIp,
              `Outbound connection must pin to validated IP ${params.expectedPinnedIp}`
            );
          } catch (assertErr) {
            callbackFn(assertErr);
            return;
          }
          if (optsArg?.all) {
            callbackFn(null, [{ address: '127.0.0.1', family: 4 }]);
          } else {
            callbackFn(null, '127.0.0.1', 4);
          }
        });
      }) as unknown as https.RequestOptions['lookup'],
    };
    return https.request(testOpts, callback);
  };
}

async function main() {
  console.log('=== Property Portfolio Engine — Phase 4, Stage 3 Image Pipeline & Private Storage Verification ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-p4s3-test-'));

  try {
    // Prepare reusable synthetic source raster buffers via Sharp
    const sampleJpeg = await sharp({
      create: { width: 1800, height: 1200, channels: 3, background: { r: 34, g: 82, b: 145 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();

    const samplePng = await sharp({
      create: { width: 1600, height: 1000, channels: 4, background: { r: 220, g: 50, b: 40, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

    const sampleWebp = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 40, g: 160, b: 95 } },
    })
      .webp({ quality: 88 })
      .toBuffer();

    const avifSupported = isSharpAvifDecodeSupported();
    const sampleAvif = avifSupported
      ? await sharp({
          create: { width: 800, height: 600, channels: 3, background: { r: 150, g: 90, b: 200 } },
        })
          .avif({ quality: 60 })
          .toBuffer()
      : null;

    // =========================================================================
    // A. IMAGE VALIDATION & SHARP PROCESSING
    // =========================================================================
    console.log('[A] Image Validation & Sharp Processing');

    await runTest('IMG-01: Accepts JPEG, PNG, WebP, and AVIF and normalizes all to standard baseline JPEG', async () => {
      const inputs: Array<{ label: string; buf: Buffer; expectedFmt: string }> = [
        { label: 'JPEG', buf: sampleJpeg, expectedFmt: 'jpeg' },
        { label: 'PNG', buf: samplePng, expectedFmt: 'png' },
        { label: 'WebP', buf: sampleWebp, expectedFmt: 'webp' },
      ];
      if (sampleAvif) {
        inputs.push({ label: 'AVIF', buf: sampleAvif, expectedFmt: 'avif' });
      }
      assert.equal(avifSupported, true, 'Installed sharp@0.33.5 runtime should support AVIF decoding');

      for (const item of inputs) {
        assert.equal(detectSupportedImageFormat(item.buf), item.expectedFmt);
        const res = await processPortfolioImageForPdf({
          rawBuffer: item.buf,
          slotRole: 'hero',
          alt: item.label,
          caption: null,
          category: 'EXTERIOR',
          sourceMediaId: `m-${item.label}`,
        });
        assert.equal(res.image.format, 'jpg');
        assert.equal(res.image.buffer[0], 0xff);
        assert.equal(res.image.buffer[1], 0xd8);
        assert.equal(res.image.buffer[2], 0xff);
        assert.ok(res.image.width <= HERO_IMAGE_MAX_WIDTH);
        assert.ok(res.image.height <= HERO_IMAGE_MAX_HEIGHT);
        const outMeta = await sharp(res.image.buffer).metadata();
        assert.equal(outMeta.format, 'jpeg');
        assert.equal(outMeta.isProgressive, false, `${item.label} output must be standard baseline JPEG (non-progressive)`);
        assert.equal(outMeta.space, 'srgb');
      }
    });

    await runTest('IMG-02: Strictly rejects SVG, GIF, BMP, TIFF, ICO, PDF, HTML, unknown & corrupt inputs', async () => {
      const validGif = await sharp({
        create: { width: 100, height: 100, channels: 3, background: { r: 255, g: 0, b: 0 } },
      })
        .gif()
        .toBuffer();
      const validTiff = await sharp({
        create: { width: 100, height: 100, channels: 3, background: { r: 0, g: 255, b: 0 } },
      })
        .tiff()
        .toBuffer();

      const rejectedPayloads: Array<{ name: string; buf: Buffer; expectedCodes: string[] }> = [
        { name: 'SVG', buf: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100"/></svg>'), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'XML SVG', buf: Buffer.from('<?xml version="1.0"?><svg></svg>'), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'GIF', buf: validGif, expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'BMP', buf: Buffer.concat([Buffer.from('BM'), Buffer.alloc(64)]), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'TIFF', buf: validTiff, expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'ICO', buf: Buffer.concat([Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00]), Buffer.alloc(64)]), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'PDF', buf: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'HTML', buf: Buffer.from('<!DOCTYPE html><html><body>not an image</body></html>'), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'Unknown binary', buf: crypto.randomBytes(64), expectedCodes: ['UNSUPPORTED_FORMAT'] },
        { name: 'Corrupt JPEG', buf: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(40)]), expectedCodes: ['INVALID_OR_CORRUPT_IMAGE'] },
        { name: 'Empty buffer', buf: Buffer.alloc(0), expectedCodes: ['INVALID_OR_CORRUPT_IMAGE'] },
      ];

      for (const tc of rejectedPayloads) {
        await assert.rejects(
          () =>
            processPortfolioImageForPdf({
              rawBuffer: tc.buf,
              slotRole: 'gallery',
              alt: null,
              caption: null,
              category: null,
              sourceMediaId: null,
            }),
          (err: any) =>
            err instanceof PortfolioImageError && tc.expectedCodes.includes(err.code),
          `Expected ${tc.name} to be rejected with ${tc.expectedCodes.join('|')}`
        );
      }
    });

    await runTest('IMG-03: Enforces 10 MB size cap, 40 MP pixel cap, 64..10,000 px bounds, and 10:1 aspect ratio', async () => {
      // > 10 MB buffer
      const oversizedBuf = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.alloc(MAX_INPUT_IMAGE_BYTES + 1024),
      ]);
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: oversizedBuf,
            slotRole: 'hero',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'IMAGE_TOO_LARGE'
      );

      // Too small (< 64px)
      const tinyPng = await sharp({
        create: { width: 48, height: 48, channels: 3, background: { r: 10, g: 20, b: 30 } },
      })
        .png()
        .toBuffer();
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: tinyPng,
            slotRole: 'gallery',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'DIMENSION_OUT_OF_BOUNDS'
      );

      // Extreme aspect ratio (> 10:1, e.g., 1200 x 100 = 12:1)
      const extremeStrip = await sharp({
        create: { width: 1200, height: 100, channels: 3, background: { r: 10, g: 20, b: 30 } },
      })
        .png()
        .toBuffer();
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: extremeStrip,
            slotRole: 'gallery',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'ASPECT_RATIO_EXCEEDED'
      );

      // > 10,000 px dimension (10,100 x 1000) — fast flat PNG compressed to tiny buffer
      const widePng = await sharp({
        create: { width: 10100, height: 1000, channels: 3, background: { r: 0, g: 0, b: 0 } },
      })
        .png({ compressionLevel: 9 })
        .toBuffer();
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: widePng,
            slotRole: 'hero',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'DIMENSION_OUT_OF_BOUNDS'
      );

      // > 40 MP pixel bomb (7000 x 6000 = 42,000,000 pixels, <= 10,000 px per side, flat PNG ~100 KB)
      const pixelBomb = await sharp({
        create: { width: 7000, height: 6000, channels: 3, background: { r: 128, g: 128, b: 128 } },
      })
        .png({ compressionLevel: 9 })
        .toBuffer();
      assert.ok(pixelBomb.byteLength < MAX_INPUT_IMAGE_BYTES);
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: pixelBomb,
            slotRole: 'hero',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'PIXEL_LIMIT_EXCEEDED'
      );
    });

    await runTest('IMG-04 & IMG-05: Applies EXIF orientation (90° CW) and strips EXIF/GPS metadata completely', async () => {
      // Raw landscape 800x400 with EXIF Orientation 6 (Rotate 90 CW) + Camera/GPS-like EXIF tags
      const orientedWithExif = await sharp({
        create: { width: 800, height: 400, channels: 3, background: { r: 90, g: 110, b: 130 } },
      })
        .withMetadata({
          orientation: 6,
          exif: {
            IFD0: {
              Make: 'SecretCameraBrand',
              Model: 'PrivatePhoneGPS99',
              Copyright: 'PRIVATE_EXIF_MARKER_12345',
            },
          },
        })
        .jpeg({ quality: 90 })
        .toBuffer();

      const inMeta = await sharp(orientedWithExif).metadata();
      assert.equal(inMeta.orientation, 6);
      assert.ok(inMeta.exif && inMeta.exif.byteLength > 0);

      const processed = await processPortfolioImageForPdf({
        rawBuffer: orientedWithExif,
        slotRole: 'hero',
        alt: 'Oriented',
        caption: null,
        category: 'INTERIOR',
        sourceMediaId: 'exif-1',
      });

      // Physically rotated: 400 wide x 800 tall!
      assert.equal(processed.image.width, 400);
      assert.equal(processed.image.height, 800);

      const outMeta = await sharp(processed.image.buffer).metadata();
      assert.equal(outMeta.exif, undefined, 'EXIF metadata must be completely stripped');
      assert.equal(outMeta.orientation, undefined, 'EXIF orientation tag must be stripped after rotation');
      assert.equal(outMeta.xmp, undefined);
      assert.equal(outMeta.iptc, undefined);
      assert.equal(
        processed.image.buffer.toString('latin1').includes('PRIVATE_EXIF_MARKER_12345'),
        false,
        'No EXIF string may survive in output JPEG'
      );
    });

    await runTest('IMG-06: Flattens alpha transparency cleanly against white (#FFFFFF)', async () => {
      // Fully transparent 200x200 PNG
      const transparentPng = await sharp({
        create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
      })
        .png()
        .toBuffer();

      const processed = await processPortfolioImageForPdf({
        rawBuffer: transparentPng,
        slotRole: 'gallery',
        alt: 'Transparent',
        caption: null,
        category: 'EXTERIOR',
        sourceMediaId: 'alpha-1',
      });

      const { data } = await sharp(processed.image.buffer)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      // Top-left pixel must be pure white (255, 255, 255)
      assert.ok(data[0] >= 253 && data[1] >= 253 && data[2] >= 253, `Expected white background, got RGB(${data[0]},${data[1]},${data[2]})`);
    });

    await runTest('IMG-07: Hero (<=1400x933) and Gallery (<=900x600) resize preserve aspect ratio without upscaling', async () => {
      // Large 2400x1600 (3:2) -> Hero 1400x933, Gallery 900x600
      const large32 = await sharp({
        create: { width: 2400, height: 1600, channels: 3, background: { r: 50, g: 100, b: 150 } },
      })
        .jpeg()
        .toBuffer();

      const hero = await processPortfolioImageForPdf({
        rawBuffer: large32,
        slotRole: 'hero',
        alt: null,
        caption: null,
        category: null,
        sourceMediaId: null,
      });
      assert.equal(hero.image.width, HERO_IMAGE_MAX_WIDTH);
      assert.equal(hero.image.height, HERO_IMAGE_MAX_HEIGHT);

      const gallery = await processPortfolioImageForPdf({
        rawBuffer: large32,
        slotRole: 'gallery',
        alt: null,
        caption: null,
        category: null,
        sourceMediaId: null,
      });
      assert.equal(gallery.image.width, GALLERY_IMAGE_MAX_WIDTH);
      assert.equal(gallery.image.height, GALLERY_IMAGE_MAX_HEIGHT);

      // Small 400x300 -> must NOT be upscaled
      const small43 = await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 80, g: 90, b: 100 } },
      })
        .png()
        .toBuffer();
      const smallHero = await processPortfolioImageForPdf({
        rawBuffer: small43,
        slotRole: 'hero',
        alt: null,
        caption: null,
        category: null,
        sourceMediaId: null,
      });
      assert.equal(smallHero.image.width, 400);
      assert.equal(smallHero.image.height, 300);
    });

    await runTest('IMG-08: Enforces single-image output cap with retry and rejects without returning raw original', async () => {
      // High-entropy random noise image produces large JPEG output
      const noiseRaw = crypto.randomBytes(1400 * 933 * 3);
      const noisyPng = await sharp(noiseRaw, { raw: { width: 1400, height: 933, channels: 3 } })
        .png({ compressionLevel: 1 })
        .toBuffer();

      // Use a tight test cap (50 KB) to exercise retry + strict OUTPUT_TOO_LARGE rejection
      await assert.rejects(
        () =>
          processPortfolioImageForPdf({
            rawBuffer: noisyPng,
            slotRole: 'hero',
            alt: null,
            caption: null,
            category: null,
            sourceMediaId: null,
            maxSingleOutputBytes: 50 * 1024,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'OUTPUT_TOO_LARGE'
      );
    });

    // =========================================================================
    // B. SECURE RETRIEVAL, SSRF & DNS-REBINDING PROTECTION
    // =========================================================================
    console.log('\n[B] Secure Retrieval, SSRF & DNS-Rebinding Protection');

    await runTest('RET-01: Reads verified public R2 media directly via StorageProvider.read(key) without constructing public URLs', async () => {
      const readCalls: string[] = [];
      let publicUrlCalls = 0;

      const mockPublicProvider: StorageProvider = {
        name: 's3',
        put: async () => { throw new Error('unused'); },
        upload: async () => { throw new Error('unused'); },
        replace: async () => { throw new Error('unused'); },
        delete: async () => false,
        exists: async () => true,
        read: async (key: string) => {
          readCalls.push(key);
          return key === 'media/projects/crest/hero.jpg' ? sampleJpeg : null;
        },
        getPublicUrl: () => {
          publicUrlCalls++;
          throw new Error('getPublicUrl must not be called');
        },
        getSignedUrl: async () => {
          throw new Error('getSignedUrl must not be called');
        },
      };

      const fromR2Url = await resolvePortfolioImageSource(
        'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/crest/hero.jpg',
        { storageProvider: mockPublicProvider }
      );
      assert.equal(fromR2Url.sourceType, 'r2_storage');
      assert.equal(fromR2Url.resolvedKey, 'media/projects/crest/hero.jpg');
      assert.equal(fromR2Url.buffer.equals(sampleJpeg), true);

      const fromBareKey = await resolvePortfolioImageSource('media/projects/crest/hero.jpg', {
        storageProvider: mockPublicProvider,
      });
      assert.equal(fromBareKey.sourceType, 'r2_storage');
      assert.equal(readCalls.length, 2);
      assert.equal(publicUrlCalls, 0);
    });

    await runTest('RET-02: Local /uploads/ reader succeeds on confined files and rejects traversal, encoded traversal & symlinks', async () => {
      const uploadsDir = path.join(tmpDir, 'uploads');
      const outsideDir = path.join(tmpDir, 'outside-secret');
      fs.mkdirSync(path.join(uploadsDir, 'properties'), { recursive: true });
      fs.mkdirSync(outsideDir, { recursive: true });

      const validFile = path.join(uploadsDir, 'properties', 'living.jpg');
      const secretFile = path.join(outsideDir, 'secret.jpg');
      const symlinkFile = path.join(uploadsDir, 'properties', 'escape-link.jpg');
      fs.writeFileSync(validFile, sampleJpeg);
      fs.writeFileSync(secretFile, sampleJpeg);
      fs.symlinkSync(secretFile, symlinkFile);

      const ok = await resolvePortfolioImageSource('/uploads/properties/living.jpg', {
        uploadsBaseDir: uploadsDir,
      });
      assert.equal(ok.sourceType, 'local_uploads');
      assert.equal(ok.buffer.equals(sampleJpeg), true);

      for (const badPath of [
        '/uploads/../outside-secret/secret.jpg',
        '/uploads/properties/../../outside-secret/secret.jpg',
        '/uploads/%2e%2e/outside-secret/secret.jpg',
        '/uploads/%252e%252e/outside-secret/secret.jpg',
        '/uploads/properties/a%2f..%2fsecret.jpg',
        '/uploads/properties\\secret.jpg',
        '/uploads/properties/living.jpg\0.png',
      ]) {
        await assert.rejects(
          () => resolvePortfolioImageSource(badPath, { uploadsBaseDir: uploadsDir }),
          (err: any) => err instanceof PortfolioImageError && err.code === 'PATH_TRAVERSAL_REJECTED',
          `Expected traversal path rejected: ${badPath}`
        );
      }

      await assert.rejects(
        () =>
          resolvePortfolioImageSource('/uploads/properties/escape-link.jpg', {
            uploadsBaseDir: uploadsDir,
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'SYMLINK_REJECTED'
      );
    });

    await runTest('RET-03: Rejects unapproved hosts (including wildcard *.r2.dev), HTTP, non-443 ports, credentials & IP literals', async () => {
      const cases: Array<{ url: string; code: string }> = [
        { url: 'https://evil-attacker.r2.dev/media/x.jpg', code: 'UNAPPROVED_HOST' },
        { url: 'https://images.unsplash.com/photo-123.jpg', code: 'UNAPPROVED_HOST' },
        { url: 'http://media.greathomes.co.in/media/x.jpg', code: 'INSECURE_PROTOCOL' },
        { url: 'https://media.greathomes.co.in:8443/media/x.jpg', code: 'DISALLOWED_PORT' },
        { url: 'https://user:pass@media.greathomes.co.in/media/x.jpg', code: 'INVALID_SOURCE_URL' },
        { url: 'https://93.184.216.34/media/x.jpg', code: 'IP_LITERAL_REJECTED' },
        { url: 'https://127.0.0.1/media/x.jpg', code: 'IP_LITERAL_REJECTED' },
        { url: 'https://[2606:2800:220:1:248:1893:25c8:1946]/media/x.jpg', code: 'IP_LITERAL_REJECTED' },
        { url: 'https://2130706433/media/x.jpg', code: 'IP_LITERAL_REJECTED' },
        { url: 'data:image/png;base64,iVBORw0KGgo=', code: 'INSECURE_PROTOCOL' },
      ];

      assert.equal(isIpLiteralHostname('0x7f000001'), true);
      assert.equal(isIpLiteralHostname('0177.0.0.1'), true);
      assert.equal(isIpLiteralHostname('media.greathomes.co.in'), false);

      for (const tc of cases) {
        await assert.rejects(
          () =>
            resolvePortfolioImageSource(tc.url, {
              // Ensure R2 direct storage is NOT used for this remote URL policy test
              allowRemoteFallbackWhenLocalStorageMisses: true,
            }),
          (err: any) => err instanceof PortfolioImageError && err.code === tc.code,
          `Expected ${tc.url} -> ${tc.code}`
        );
      }
    });

    await runTest('RET-04: Blocks all private, loopback, link-local, CGNAT, multicast, metadata IPv4 & IPv6 + mixed DNS responses', async () => {
      for (const badV4 of [
        '0.0.0.0',
        '10.0.0.1',
        '100.64.0.1',
        '127.0.0.1',
        '169.254.169.254',
        '172.16.0.1',
        '172.31.255.254',
        '192.168.1.1',
        '224.0.0.1',
        '240.0.0.1',
        '255.255.255.255',
      ]) {
        assert.equal(isBlockedIpv4Address(badV4), true, `IPv4 ${badV4} must be blocked`);
      }
      assert.equal(isBlockedIpv4Address('93.184.216.34'), false);

      for (const badV6 of [
        '::',
        '::1',
        'fc00::1',
        'fd00:ec2::254',
        'fe80::1',
        'ff02::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
        '64:ff9b::10.0.0.1',
        '2001:db8::1',
      ]) {
        assert.equal(isBlockedIpv6Address(badV6), true, `IPv6 ${badV6} must be blocked`);
      }
      assert.equal(isBlockedIpv6Address('2606:2800:220:1:248:1893:25c8:1946'), false);

      // Mixed DNS response (1 public IPv4 + 1 private IPv6) -> MUST reject entire fetch
      await assert.rejects(
        () =>
          resolvePortfolioImageSource('https://www.greathomes.co.in/img/house.jpg', {
            dnsResolver: async () => ({
              ipv4: ['93.184.216.34'],
              ipv6: ['fd00:ec2::254'],
            }),
          }),
        (err: any) => err instanceof PortfolioImageError && err.code === 'PRIVATE_OR_RESERVED_IP'
      );
    });

    await runTest('RET-05 & RET-06: Proves DNS-rebinding immunity (pinned IP, single DNS lookup) & real TLS SNI / hostname verification', async () => {
      const certDir = path.join(tmpDir, 'certs');
      fs.mkdirSync(certDir, { recursive: true });

      const validCert = generateSelfSignedCert(certDir, 'valid', 'www.greathomes.co.in');
      const wrongHostCert = generateSelfSignedCert(certDir, 'wrong', 'evil.example.com');

      const receivedHeaders: Record<string, string | string[] | undefined>[] = [];
      let receivedSni = '';

      const validServer = https.createServer(
        {
          key: validCert.key,
          cert: validCert.cert,
          SNICallback: (servername, cb) => {
            receivedSni = servername;
            cb(null, tls.createSecureContext({ key: validCert.key, cert: validCert.cert }));
          },
        },
        (req, res) => {
          receivedHeaders.push(req.headers);
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(sampleJpeg.byteLength) });
          res.end(sampleJpeg);
        }
      );

      const wrongServer = https.createServer(
        { key: wrongHostCert.key, cert: wrongHostCert.cert },
        (_req, res) => {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          res.end(sampleJpeg);
        }
      );

      await new Promise<void>((r) => validServer.listen(0, '127.0.0.1', r));
      await new Promise<void>((r) => wrongServer.listen(0, '127.0.0.1', r));

      const validPort = (validServer.address() as net.AddressInfo).port;
      const wrongPort = (wrongServer.address() as net.AddressInfo).port;

      try {
        // Adversarial DNS rebinding resolver: call 1 = public IP, call 2 = metadata IP (169.254.169.254)!
        let dnsCallCount = 0;
        const rebindingDns = async () => {
          dnsCallCount++;
          if (dnsCallCount === 1) {
            return { ipv4: ['93.184.216.34'], ipv6: [] };
          }
          return { ipv4: ['169.254.169.254'], ipv6: [] };
        };

        const observed = {
          lookupCalls: 0,
          pinnedAddresses: [] as string[],
          servernames: [] as string[],
          hostHeaders: [] as string[],
          rejectUnauthorizedFlags: [] as boolean[],
        };

        const fetched = await resolvePortfolioImageSource('https://www.greathomes.co.in/img/hero.jpg', {
          dnsResolver: rebindingDns,
          httpsRequestImpl: createPinnedTlsTestRequestWrapper({
            localPort: validPort,
            ca: validCert.cert,
            expectedPinnedIp: '93.184.216.34',
            expectedHost: 'www.greathomes.co.in',
            observed,
          }),
        });

        assert.equal(dnsCallCount, 1, 'DNS must be resolved strictly ONCE (zero re-resolution during connect)');
        assert.equal(observed.lookupCalls, 1);
        assert.deepEqual(observed.pinnedAddresses, ['93.184.216.34']);
        assert.deepEqual(observed.servernames, ['www.greathomes.co.in']);
        assert.deepEqual(observed.hostHeaders, ['www.greathomes.co.in']);
        assert.deepEqual(observed.rejectUnauthorizedFlags, [true]);
        assert.equal(receivedSni, 'www.greathomes.co.in', 'TLS SNI must carry original hostname');
        assert.equal(receivedHeaders[0]?.host, 'www.greathomes.co.in', 'HTTP Host header must carry original hostname');
        assert.equal(fetched.pinnedIp, '93.184.216.34');
        assert.equal(fetched.buffer.equals(sampleJpeg), true);

        // Mismatched certificate hostname MUST fail real Node TLS verification!
        const wrongObserved = {
          lookupCalls: 0,
          pinnedAddresses: [] as string[],
          servernames: [] as string[],
          hostHeaders: [] as string[],
          rejectUnauthorizedFlags: [] as boolean[],
        };
        await assert.rejects(
          () =>
            resolvePortfolioImageSource('https://www.greathomes.co.in/img/hero.jpg', {
              dnsResolver: async () => ({ ipv4: ['93.184.216.34'], ipv6: [] }),
              httpsRequestImpl: createPinnedTlsTestRequestWrapper({
                localPort: wrongPort,
                ca: wrongHostCert.cert,
                expectedPinnedIp: '93.184.216.34',
                expectedHost: 'www.greathomes.co.in',
                observed: wrongObserved,
              }),
            }),
          (err: any) => err instanceof PortfolioImageError && err.code === 'TLS_VERIFICATION_FAILED'
        );
      } finally {
        await new Promise<void>((r) => validServer.close(() => r()));
        await new Promise<void>((r) => wrongServer.close(() => r()));
      }
    });

    await runTest('RET-07, RET-08 & RET-09: Rejects redirects, oversized streamed responses (>10 MB), and slow timeouts', async () => {
      const certDir = path.join(tmpDir, 'certs-edge');
      fs.mkdirSync(certDir, { recursive: true });
      const certPair = generateSelfSignedCert(certDir, 'edge', 'www.greathomes.co.in');

      const edgeServer = https.createServer({ key: certPair.key, cert: certPair.cert }, (req, res) => {
        if (req.url === '/redirect') {
          res.writeHead(302, { Location: 'https://169.254.169.254/latest/meta-data/' });
          res.end();
          return;
        }
        if (req.url === '/oversized-stream') {
          // Chunked transfer with NO Content-Length header exceeding 10 MB
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          const chunk = Buffer.alloc(512 * 1024, 0x41);
          let sent = 0;
          const push = () => {
            if (res.destroyed || sent > MAX_INPUT_IMAGE_BYTES + 2 * 1024 * 1024) {
              if (!res.destroyed) res.end();
              return;
            }
            sent += chunk.byteLength;
            if (res.write(chunk)) {
              setImmediate(push);
            } else {
              res.once('drain', push);
            }
          };
          push();
          return;
        }
        if (req.url === '/slow') {
          // Deliberately stall response headers beyond retrievalTimeoutMs
          setTimeout(() => {
            if (!res.destroyed) {
              res.writeHead(200);
              res.end(sampleJpeg);
            }
          }, 1500);
          return;
        }
        res.writeHead(404);
        res.end();
      });

      await new Promise<void>((r) => edgeServer.listen(0, '127.0.0.1', r));
      const port = (edgeServer.address() as net.AddressInfo).port;

      try {
        const makeOpts = (timeoutMs = 5000) => ({
          retrievalTimeoutMs: timeoutMs,
          dnsResolver: async () => ({ ipv4: ['93.184.216.34'], ipv6: [] }),
          httpsRequestImpl: createPinnedTlsTestRequestWrapper({
            localPort: port,
            ca: certPair.cert,
            expectedPinnedIp: '93.184.216.34',
            expectedHost: 'www.greathomes.co.in',
            observed: {
              lookupCalls: 0,
              pinnedAddresses: [],
              servernames: [],
              hostHeaders: [],
              rejectUnauthorizedFlags: [],
            },
          }),
        });

        await assert.rejects(
          () => resolvePortfolioImageSource('https://www.greathomes.co.in/redirect', makeOpts()),
          (err: any) => err instanceof PortfolioImageError && err.code === 'REDIRECT_NOT_ALLOWED'
        );

        await assert.rejects(
          () => resolvePortfolioImageSource('https://www.greathomes.co.in/oversized-stream', makeOpts()),
          (err: any) => err instanceof PortfolioImageError && err.code === 'IMAGE_TOO_LARGE'
        );

        await assert.rejects(
          () => resolvePortfolioImageSource('https://www.greathomes.co.in/slow', makeOpts(200)),
          (err: any) => err instanceof PortfolioImageError && err.code === 'RETRIEVAL_TIMEOUT'
        );
      } finally {
        await new Promise<void>((r) => edgeServer.close(() => r()));
      }
    });

    // =========================================================================
    // C. PORTFOLIO IMAGE SELECTION, CONCURRENCY & 60-IMAGE STRESS TEST
    // =========================================================================
    console.log('\n[C] Portfolio Image Selection, Bounded Concurrency & 60-Image Stress');

    await runTest('SEL-01 & SEL-02: Caps at 5 valid photos, preserves order, backfills invalid hero/gallery, never mutates builder selection', async () => {
      const assetMap = new Map<string, Buffer>([
        ['media/p1/img-0.svg', Buffer.from('<svg><rect/></svg>')], // invalid hero #0 -> must skip & backfill!
        ['media/p1/img-1.jpg', sampleJpeg], // becomes HERO (1400x933)
        ['media/p1/img-2.corrupt', Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08])], // invalid gallery -> skip
        ['media/p1/img-3.png', samplePng], // gallery #1
        ['media/p1/img-4.webp', sampleWebp], // gallery #2
        // img-5 missing (null from storage) -> skip
        ['media/p1/img-6.jpg', sampleJpeg], // gallery #3 (backfilled from #6)
        ['media/p1/img-7.webp', sampleWebp], // gallery #4 (backfilled from #7)
      ]);

      const mockStore: StorageProvider = {
        name: 's3',
        put: async () => { throw new Error('unused'); },
        upload: async () => { throw new Error('unused'); },
        replace: async () => { throw new Error('unused'); },
        delete: async () => false,
        exists: async (k) => assetMap.has(k),
        read: async (k) => assetMap.get(k) ?? null,
        getPublicUrl: () => { throw new Error('unused'); },
        getSignedUrl: async () => { throw new Error('unused'); },
      };

      // Deeply frozen 8-photo builder selection (proves zero mutation!)
      const builderMedia: readonly CuratedMediaItemDto[] = Object.freeze([
        Object.freeze(makeCandidate('m0', 'media/p1/img-0.svg', 0)),
        Object.freeze(makeCandidate('m1', 'media/p1/img-1.jpg', 1)),
        Object.freeze(makeCandidate('m2', 'media/p1/img-2.corrupt', 2)),
        Object.freeze(makeCandidate('m3', 'media/p1/img-3.png', 3)),
        Object.freeze(makeCandidate('m4', 'media/p1/img-4.webp', 4)),
        Object.freeze(makeCandidate('m5', 'media/p1/img-5-missing.jpg', 5)),
        Object.freeze(makeCandidate('m6', 'media/p1/img-6.jpg', 6)),
        Object.freeze(makeCandidate('m7', 'media/p1/img-7.webp', 7)),
      ]);
      const originalSnapshotJson = JSON.stringify(builderMedia);

      const pipeline = new PortfolioImagePipelineService({
        sourceResolverOptions: { storageProvider: mockStore },
      });

      const result = await pipeline.preparePortfolioImages([
        Object.freeze({ itemId: 'prop-1', media: builderMedia }),
      ]);

      const prop1 = result.byItemId.get('prop-1')!;
      assert.equal(prop1.images.length, 5, 'Must backfill to exactly 5 valid PDF images');
      assert.deepEqual(
        prop1.images.map((i) => i.sourceMediaId),
        ['m1', 'm3', 'm4', 'm6', 'm7'],
        'Must preserve strict advisor selection order across backfills'
      );
      // m1 was backfilled into HERO slot -> sized to hero bounds (1400x933)
      assert.equal(prop1.images[0].width, HERO_IMAGE_MAX_WIDTH);
      assert.equal(prop1.images[0].height, HERO_IMAGE_MAX_HEIGHT);
      // m6 (same 1800x1200 source) is in GALLERY slot -> sized to gallery bounds (900x600)
      assert.equal(prop1.images[3].width, GALLERY_IMAGE_MAX_WIDTH);
      assert.equal(prop1.images[3].height, GALLERY_IMAGE_MAX_HEIGHT);

      // Builder's 8-photo selection array remained 100% unmutated!
      assert.equal(builderMedia.length, 8);
      assert.equal(JSON.stringify(builderMedia), originalSnapshotJson);
      assert.equal(result.diagnostics.totalImagesSkipped, 3);
    });

    await runTest('SEL-03: Enforces strict property association integrity & graceful empty-array fallback', async () => {
      const storeMap = new Map<string, Buffer>([
        ['media/propA/a1.jpg', sampleJpeg],
        ['media/propA/a2.png', samplePng],
        ['media/propB/b1.webp', sampleWebp],
      ]);
      const mockStore: StorageProvider = {
        name: 's3',
        put: async () => { throw new Error('unused'); },
        upload: async () => { throw new Error('unused'); },
        replace: async () => { throw new Error('unused'); },
        delete: async () => false,
        exists: async (k) => storeMap.has(k),
        read: async (k) => storeMap.get(k) ?? null,
        getPublicUrl: () => { throw new Error('unused'); },
        getSignedUrl: async () => { throw new Error('unused'); },
      };

      const pipeline = new PortfolioImagePipelineService({
        sourceResolverOptions: { storageProvider: mockStore },
      });

      const res = await pipeline.preparePortfolioImages([
        {
          itemId: 'prop-A',
          media: [makeCandidate('a1', 'media/propA/a1.jpg', 0), makeCandidate('a2', 'media/propA/a2.png', 1)],
        },
        {
          itemId: 'prop-B',
          media: [makeCandidate('b1', 'media/propB/b1.webp', 0)],
        },
        {
          itemId: 'prop-empty',
          media: [],
        },
        {
          itemId: 'prop-all-broken',
          media: [makeCandidate('bad1', 'media/missing/1.jpg', 0)],
        },
      ]);

      assert.deepEqual(res.byItemId.get('prop-A')!.images.map((i) => i.sourceMediaId), ['a1', 'a2']);
      assert.deepEqual(res.byItemId.get('prop-B')!.images.map((i) => i.sourceMediaId), ['b1']);
      assert.deepEqual(res.byItemId.get('prop-empty')!.images, []);
      assert.deepEqual(res.byItemId.get('prop-all-broken')!.images, []);
    });

    await runTest('SEL-04 & SEL-05: Enforces aggregate output budget and strictly bounds concurrent image jobs <= 4', async () => {
      let currentActive = 0;
      let observedPeak = 0;

      const pipeline = new PortfolioImagePipelineService({
        maxConcurrentJobs: 4,
        sourceResolverImpl: async () => {
          currentActive++;
          if (currentActive > observedPeak) observedPeak = currentActive;
          await new Promise((r) => setTimeout(r, 25));
          currentActive--;
          return { buffer: sampleJpeg, sourceType: 'r2_storage', byteLength: sampleJpeg.byteLength };
        },
      });

      const props: PortfolioPropertyImageCandidateInput[] = Array.from({ length: 6 }, (_, pIdx) => ({
        itemId: `conc-prop-${pIdx}`,
        media: Array.from({ length: 4 }, (_, mIdx) =>
          makeCandidate(`c-${pIdx}-${mIdx}`, `media/c/${pIdx}/${mIdx}.jpg`, mIdx)
        ),
      }));

      const res = await pipeline.preparePortfolioImages(props);
      assert.equal(res.diagnostics.totalImagesAccepted, 24);
      assert.ok(observedPeak <= 4, `Active jobs exceeded cap of 4 (observed peak=${observedPeak})`);
      assert.ok(res.diagnostics.peakConcurrentJobs <= 4);

      // Aggregate byte budget test (cap to 25 KB so budget stops further images cleanly)
      const budgeted = await pipeline.preparePortfolioImages(props, {
        maxAggregateOutputBytes: 25 * 1024,
      });
      assert.equal(budgeted.diagnostics.aggregateBudgetReached, true);
      assert.ok(budgeted.diagnostics.totalOutputBytes <= 25 * 1024);
    });

    await runTest('SEL-06: 12 properties x 5 photos (60-image) full portfolio stress test & memory observation', async () => {
      const mockStore: StorageProvider = {
        name: 's3',
        put: async () => { throw new Error('unused'); },
        upload: async () => { throw new Error('unused'); },
        replace: async () => { throw new Error('unused'); },
        delete: async () => false,
        exists: async () => true,
        read: async (k) => (k.endsWith('.png') ? samplePng : k.endsWith('.webp') ? sampleWebp : sampleJpeg),
        getPublicUrl: () => { throw new Error('unused'); },
        getSignedUrl: async () => { throw new Error('unused'); },
      };

      // Supply 13 properties x 6 photos each -> pipeline MUST cap at 12 properties x 5 photos = 60 images!
      const stressInputs: PortfolioPropertyImageCandidateInput[] = Array.from({ length: 13 }, (_, p) => ({
        itemId: `stress-prop-${p + 1}`,
        media: Array.from({ length: 6 }, (_, m) => {
          const ext = m % 3 === 0 ? 'jpg' : m % 3 === 1 ? 'png' : 'webp';
          return makeCandidate(`sp-${p + 1}-${m + 1}`, `media/stress/p${p + 1}/m${m + 1}.${ext}`, m);
        }),
      }));

      const memBefore = process.memoryUsage();
      const pipeline = new PortfolioImagePipelineService({
        sourceResolverOptions: { storageProvider: mockStore },
      });
      const stressRes = await pipeline.preparePortfolioImages(stressInputs);
      const memAfter = process.memoryUsage();

      assert.equal(stressRes.diagnostics.propertiesProcessed, 12, 'Must cap at 12 properties');
      assert.equal(stressRes.diagnostics.totalImagesAccepted, 60, 'Must produce exactly 60 validated images');
      assert.equal(stressRes.byItemId.has('stress-prop-13'), false, '13th property must be excluded');
      assert.ok(stressRes.diagnostics.peakConcurrentJobs <= 4);
      assert.ok(stressRes.diagnostics.totalOutputBytes <= 25 * 1024 * 1024);
      assert.equal(stressRes.diagnostics.pipelineTimedOut, false);

      console.log(
        `        [STRESS 12x5=60] duration=${stressRes.diagnostics.durationMs}ms | totalOutput=${(
          stressRes.diagnostics.totalOutputBytes / 1024
        ).toFixed(1)} KB | peakConcurrent=${stressRes.diagnostics.peakConcurrentJobs} | rss=${(
          memBefore.rss /
          (1024 * 1024)
        ).toFixed(1)}MB -> ${(memAfter.rss / (1024 * 1024)).toFixed(1)}MB | heapUsed=${(
          memBefore.heapUsed /
          (1024 * 1024)
        ).toFixed(1)}MB -> ${(memAfter.heapUsed / (1024 * 1024)).toFixed(1)}MB`
      );
    });

    // =========================================================================
    // D. PRIVATE PDF STORAGE ADAPTER
    // =========================================================================
    console.log('\n[D] Private Portfolio PDF Storage Adapter');

    const renderer = createPortfolioPdfRenderer();
    const smokePdf = await renderer.renderSmokeTest({ title: 'STAGE 3 STORAGE TEST PDF' });

    await runTest('PDF-01 & PDF-02: Generates PII-free keys, safe attachment headers & rejects invalid UUIDs/versions/non-PDFs', async () => {
      const pfId = crypto.randomUUID();
      const verId = crypto.randomUUID();

      const relKey = buildPortfolioPdfRelativeObjectKey({
        portfolioId: pfId.toUpperCase(),
        versionId: verId.toUpperCase(),
        versionNumber: 3,
      });
      assert.equal(relKey, `portfolios/${pfId.toLowerCase()}/v3-${verId.toLowerCase()}.pdf`);

      const parsed = parsePortfolioPdfObjectKey(`preview/${relKey}`);
      assert.equal(parsed.envPrefix, 'preview');
      assert.equal(parsed.portfolioId, pfId.toLowerCase());
      assert.equal(parsed.versionId, verId.toLowerCase());
      assert.equal(parsed.versionNumber, 3);

      const safeFile = buildSafePortfolioPdfDownloadFilename({
        portfolioCode: 'GH-PF-2026-4127B8',
        versionNumber: 3,
      });
      assert.equal(safeFile, 'Great-Homes-Portfolio-GH-PF-2026-4127B8-v3.pdf');
      const disp = buildPortfolioPdfContentDisposition('bad"\r\n;evil/name.pdf');
      assert.equal(disp.includes('\r'), false);
      assert.equal(disp.includes('\n'), false);
      assert.equal(disp.startsWith('attachment; filename="'), true);

      // Invalid UUIDs & version numbers rejected
      assert.throws(() =>
        buildPortfolioPdfRelativeObjectKey({ portfolioId: 'not-a-uuid', versionId: verId, versionNumber: 1 })
      );
      assert.throws(() =>
        buildPortfolioPdfRelativeObjectKey({ portfolioId: pfId, versionId: 'client-rohan-phone', versionNumber: 1 })
      );
      for (const badVer of [0, -1, 1.5, NaN]) {
        assert.throws(() =>
          buildPortfolioPdfRelativeObjectKey({ portfolioId: pfId, versionId: verId, versionNumber: badVer })
        );
      }
      assert.throws(() => parsePortfolioPdfObjectKey('preview/portfolios/../etc/passwd.pdf'));
      assert.throws(() => parsePortfolioPdfObjectKey('preview/portfolios/rohan-deshmukh/v1.pdf'));

      // Non-PDF rejected via Stage 1 validatePortfolioPdfBinary()
      const sandboxProvider = new TestSandboxPrivateStorageProvider('preview');
      const pdfStorage = new PortfolioPdfStorageService(sandboxProvider);
      await assert.rejects(() =>
        pdfStorage.uploadPortfolioPdf({
          portfolioId: pfId,
          versionId: verId,
          versionNumber: 1,
          buffer: Buffer.from('not a pdf document'),
        })
      );
    });

    await runTest('PDF-03 & PDF-04: Upload/read/stream/exists/checksum/delete lifecycle, zero public URLs & zero public fallback', async () => {
      const sandboxProvider = new TestSandboxPrivateStorageProvider('preview');
      const pdfStorage = new PortfolioPdfStorageService(sandboxProvider);

      // Confirm NO public or signed URL methods exist on adapter
      const adapterRecord = pdfStorage as unknown as Record<string, unknown>;
      assert.equal(adapterRecord.getPublicUrl, undefined);
      assert.equal(adapterRecord.getSignedUrl, undefined);

      // Confirm adapter refuses a public storage provider exposing getPublicUrl/getSignedUrl
      const roguePublicProvider = {
        name: 's3',
        envPrefix: 'preview',
        put: async () => { throw new Error('must not be called'); },
        read: async () => null,
        readStream: async () => null,
        exists: async () => false,
        delete: async () => false,
        getPublicUrl: () => 'https://pub.r2.dev/leak.pdf',
      } as any;
      const unsafeAdapter = new PortfolioPdfStorageService(roguePublicProvider);
      await assert.rejects(
        () =>
          unsafeAdapter.uploadPortfolioPdf({
            portfolioId: crypto.randomUUID(),
            versionId: crypto.randomUUID(),
            versionNumber: 1,
            buffer: smokePdf.buffer,
          }),
        /Security violation/
      );

      const pfId = crypto.randomUUID();
      const verId = crypto.randomUUID();
      let storedKey = '';

      try {
        const uploaded = await pdfStorage.uploadPortfolioPdf({
          portfolioId: pfId,
          versionId: verId,
          versionNumber: 2,
          portfolioCode: 'GH-PF-2026-TEST01',
          buffer: smokePdf.buffer,
          expectedChecksumSha256: smokePdf.checksumSha256,
          templateVersion: smokePdf.templateVersion,
          generatorVersion: smokePdf.generatorVersion,
        });

        storedKey = uploaded.pdfStorageKey;
        assert.equal(uploaded.pdfStorageProvider, 'test_sandbox');
        assert.equal(uploaded.pdfStorageKey, `preview/portfolios/${pfId}/v2-${verId}.pdf`);
        assert.equal(uploaded.pdfFilename, 'Great-Homes-Portfolio-GH-PF-2026-TEST01-v2.pdf');
        assert.equal(uploaded.pdfFileSizeBytes, smokePdf.byteLength);
        assert.equal(uploaded.pdfPageCount, smokePdf.pageCount);
        assert.equal(uploaded.pdfChecksumSha256, smokePdf.checksumSha256);
        assert.equal(uploaded.cacheControl, DEFAULT_PRIVATE_CACHE_CONTROL);
        assert.equal(uploaded.contentType, 'application/pdf');
        assert.equal('url' in (uploaded as unknown as Record<string, unknown>), false);

        assert.equal(await pdfStorage.portfolioPdfExists(storedKey), true);

        const readBuf = await pdfStorage.readPortfolioPdf(storedKey, {
          expectedChecksumSha256: smokePdf.checksumSha256,
        });
        assert.ok(readBuf && readBuf.equals(smokePdf.buffer));

        // Checksum mismatch on read throws PortfolioPdfChecksumMismatchError
        const wrongSha = '0'.repeat(64);
        await assert.rejects(
          () => pdfStorage.readPortfolioPdf(storedKey, { expectedChecksumSha256: wrongSha }),
          (err: any) => err instanceof PortfolioPdfChecksumMismatchError
        );

        // Stream read matches exact bytes and attaches private headers
        const streamRes = await pdfStorage.readPortfolioPdfStream(storedKey, {
          downloadFilename: uploaded.pdfFilename,
        });
        assert.ok(streamRes);
        assert.equal(streamRes!.contentType, 'application/pdf');
        assert.equal(streamRes!.cacheControl, DEFAULT_PRIVATE_CACHE_CONTROL);
        assert.equal(streamRes!.contentDisposition, `attachment; filename="${uploaded.pdfFilename}"`);
        const streamedBytes = await streamToBuffer(streamRes!.stream);
        assert.equal(streamedBytes.equals(smokePdf.buffer), true);

        // Checksum verification API (match & mismatch)
        const matchCheck = await pdfStorage.verifyPortfolioPdfChecksum(storedKey, smokePdf.checksumSha256);
        assert.equal(matchCheck.exists, true);
        assert.equal(matchCheck.matches, true);
        assert.equal(matchCheck.actualChecksumSha256, smokePdf.checksumSha256);

        const mismatchCheck = await pdfStorage.verifyPortfolioPdfChecksum(storedKey, wrongSha);
        assert.equal(mismatchCheck.exists, true);
        assert.equal(mismatchCheck.matches, false);

        // Cross-env key rejected by PrivateStorageProvider
        await assert.rejects(() =>
          pdfStorage.portfolioPdfExists(`prod/portfolios/${pfId}/v2-${verId}.pdf`)
        );
      } finally {
        if (storedKey) {
          const deleted = await pdfStorage.deletePortfolioPdf(storedKey);
          assert.equal(deleted, true);
          assert.equal(await pdfStorage.portfolioPdfExists(storedKey), false);
        }
      }
    });

    // =========================================================================
    // E. CONTROLLED LIVE PRIVATE R2 ROUND-TRIP CHECK (PREVIEW ONLY)
    // =========================================================================
    console.log('\n[E] Controlled Live Private R2 Round-Trip Check (Preview / greathomes-private only)');

    const envPrefix = resolvePrivateStorageEnvPrefix(process.env);
    const previewRuntime = isPreviewRuntime(process.env);
    const hasPrivateR2 = hasAnyPrivateR2EnvVar(process.env);

    if (!previewRuntime || envPrefix !== 'preview' || !hasPrivateR2) {
      blocked++;
      console.log(
        `  BLOCKED  LIVE-R2-PREVIEW: Cannot positively confirm live Preview private R2 target ` +
          `(isPreviewRuntime=${previewRuntime}, envPrefix='${envPrefix}', hasAnyPrivateR2EnvVar=${hasPrivateR2}). ` +
          `Skipping live R2 round-trip without guessing.`
      );
    } else {
      const cfg = resolvePrivateR2Config(process.env);
      if (cfg.bucket !== 'greathomes-private') {
        blocked++;
        console.log(
          `  BLOCKED  LIVE-R2-PREVIEW: Configured private bucket is not 'greathomes-private'. Skipping live R2 test.`
        );
      } else {
        await runTest('LIVE-R2-PREVIEW: Upload/exists/read/stream/checksum/delete round-trip on greathomes-private (preview/)', async () => {
          const liveProvider = new PrivateR2StorageProvider(process.env);
          const livePdfStorage = new PortfolioPdfStorageService(liveProvider);

          const testPfId = crypto.randomUUID();
          const testVerId = crypto.randomUUID();
          let uploadedKey: string | null = null;

          try {
            const uploaded = await livePdfStorage.uploadPortfolioPdf({
              portfolioId: testPfId,
              versionId: testVerId,
              versionNumber: 1,
              portfolioCode: 'GH-PF-STAGE3-LIVE-TEST',
              buffer: smokePdf.buffer,
              expectedChecksumSha256: smokePdf.checksumSha256,
              templateVersion: smokePdf.templateVersion,
              generatorVersion: smokePdf.generatorVersion,
            });
            uploadedKey = uploaded.pdfStorageKey;
            assert.equal(uploadedKey.startsWith('preview/portfolios/'), true);

            assert.equal(await livePdfStorage.portfolioPdfExists(uploadedKey), true);

            const buf = await livePdfStorage.readPortfolioPdf(uploadedKey, {
              expectedChecksumSha256: smokePdf.checksumSha256,
            });
            assert.ok(buf && buf.equals(smokePdf.buffer));

            const streamRes = await livePdfStorage.readPortfolioPdfStream(uploadedKey);
            assert.ok(streamRes);
            const streamed = await streamToBuffer(streamRes!.stream);
            assert.equal(streamed.equals(smokePdf.buffer), true);

            const check = await livePdfStorage.verifyPortfolioPdfChecksum(uploadedKey, smokePdf.checksumSha256);
            assert.equal(check.exists, true);
            assert.equal(check.matches, true);
          } finally {
            if (uploadedKey) {
              const del = await livePdfStorage.deletePortfolioPdf(uploadedKey);
              assert.equal(del, true, 'Live R2 cleanup delete must succeed');
              const stillExists = await livePdfStorage.portfolioPdfExists(uploadedKey);
              assert.equal(stillExists, false, 'Live R2 object must no longer exist after cleanup');
            }
          }
        });
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\nPhase 4 Stage 3 Verification Results: ${passed} passed, ${failed} failed, ${blocked} blocked`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Phase 4 Stage 3 suite crashed:', err);
  process.exit(1);
});
