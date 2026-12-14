/**
 * Great Homes V2 — Phase 7 Security Remediation & Phase 8 DB Hardening Verification Suite
 *
 * Strictly isolated in-memory / local sandbox tests — ZERO Production connections,
 * ZERO live R2 mutations, ZERO Neon Preview mutations.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import { Pool } from 'pg';
import {
  MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES,
  PortfolioPdfGenerationService,
} from '@/src/domain/portfolios/services/portfolioPdfGenerationService';
import { buildPortfolioPdfRelativeObjectKey } from '@/src/domain/portfolios/storage/portfolioPdfObjectKey';
import { auditService } from '@/src/domain/audit/auditService';
import {
  extractStoredBrochureChecksum,
  readAndVerifyBrochureStream,
  verifyBrochureBufferIntegrity,
} from '@/src/lib/brochureIntegrity';
import {
  createBrochureDownloadToken,
  verifyBrochureDownloadToken,
} from '@/src/lib/brochureToken';
import { MAX_DOCUMENT_SIZE_BYTES } from '@/src/lib/fileSecurity';
import { MediaProcessingService } from '@/src/domain/media/services/mediaProcessingService';
import {
  buildPgPoolConfig,
  isServerlessRuntime,
  redactConnectionSecrets,
} from '@/src/db/client';
import {
  isNeonPoolerHostname,
  resolveAndClassifyMigrationTarget,
} from './lib/migration-safety';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.MEDIA_TEST_ISOLATED = 'true';
process.env.BROCHURE_TOKEN_SECRET = 'phase7-test-brochure-secret-min-32-chars-long';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: unknown) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(err instanceof Error ? err.stack || err.message : String(err));
  }
}

function makeChunkedWebStream(buf: Buffer, chunkSize = 16): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= buf.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, buf.byteLength);
      controller.enqueue(new Uint8Array(buf.subarray(offset, end)));
      offset = end;
    },
  });
}

function makeMinimalValidPdf(tag: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Title (${tag}) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    'utf8'
  );
}

async function main() {
  console.log('=== Great Homes V2 — Phase 7 & Phase 8 Security Hardening Suite ===\n');

  const portId = '11111111-1111-4111-8111-111111111111';
  const verId = '22222222-2222-4222-8222-222222222222';
  const clientId = '33333333-3333-4333-8333-333333333333';
  const storageKey =
    'preview/' +
    buildPortfolioPdfRelativeObjectKey({
      portfolioId: portId,
      versionId: verId,
      versionNumber: 1,
    });

  const validPdf = makeMinimalValidPdf('VALID-PORTFOLIO-001');
  const validSha256 = crypto.createHash('sha256').update(validPdf).digest('hex');

  // Same exact byte length + valid %PDF- header + %%EOF trailer, but tampered payload
  const tamperedPdf = makeMinimalValidPdf('TAMPR-PORTFOLIO-001');
  assert.equal(tamperedPdf.byteLength, validPdf.byteLength);

  const invalidHeaderPdf = Buffer.from('NOTPDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
  const truncatedPdf = validPdf.subarray(0, 24);

  let capturedAudits: any[] = [];
  const originalAuditRecord = auditService.record.bind(auditService);
  (auditService as any).record = async (_req: any, _actor: any, payload: any) => {
    capturedAudits.push(payload);
    return undefined;
  };

  function createDownloadService(opts: {
    stream: ReadableStream<Uint8Array>;
    advertisedContentLength?: number;
    persistedSizeBytes?: number;
    persistedSha256?: string;
    createdByStaffId?: string;
  }) {
    return new PortfolioPdfGenerationService({
      repo: {
        findPortfolioById: async () => ({
          id: portId,
          portfolioCode: 'GH-PF-SEC01',
          title: 'Security Verification Portfolio',
          clientId,
          createdByStaffId: opts.createdByStaffId ?? 'staff-owner',
          assignedStaffId: opts.createdByStaffId ?? 'staff-owner',
          status: 'ACTIVE',
        }),
        findVersionById: async () => ({
          version: {
            id: verId,
            portfolioId: portId,
            versionNumber: 1,
            versionStatus: 'READY',
            pdfStorageKey: storageKey,
            pdfFilename: 'GH-PF-SEC01-v1.pdf',
            pdfFileSizeBytes: opts.persistedSizeBytes ?? validPdf.byteLength,
            pdfChecksumSha256: opts.persistedSha256 ?? validSha256,
            templateVersion: 'editorial-v1-desktop-a4',
            portfolioHeaderSnapshot: { portfolioCode: 'GH-PF-SEC01' },
          },
        }),
      } as any,
      storageService: {
        readPortfolioPdfStream: async () => ({
          stream: opts.stream,
          contentLength: opts.advertisedContentLength,
        }),
      } as any,
    });
  }

  const adminActor: any = {
    staff: { id: 'staff-admin', email: 'admin@greathomes.co.in', name: 'Admin' },
    role: 'ADMIN',
    permissions: ['portfolio.read', 'portfolio.manageAll', 'portfolio.export'],
  };

  const otherSalesActor: any = {
    staff: { id: 'staff-sales-2', email: 'sales2@greathomes.co.in', name: 'Sales 2' },
    role: 'SALES',
    permissions: ['portfolio.read', 'portfolio.export'],
  };

  try {
    console.log('--- 1. Portfolio PDF Pre-Header Integrity & Audit Semantics ---');

    await runTest('1.1 Valid PDF passes pre-header SHA-256 verification and logs success=true with VERIFIED_RESPONSE_FLUSHED after full flush', async () => {
      capturedAudits = [];
      const svc = createDownloadService({
        stream: makeChunkedWebStream(validPdf, 16),
        advertisedContentLength: validPdf.byteLength,
      });

      const dl = await svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor);
      assert.equal(dl.contentLength, validPdf.byteLength);
      assert.equal(dl.cacheControl, 'private, no-cache, no-store, max-age=0');
      // Not yet logged as flushed before response body is consumed
      assert.equal(capturedAudits.length, 0);

      const reader = dl.stream.getReader();
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const received = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      assert.deepEqual(received, validPdf);

      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].action, 'PORTFOLIO_VERSION_PDF_DOWNLOADED');
      assert.equal(capturedAudits[0].success, true);
      assert.equal(capturedAudits[0].after.integrityVerified, true);
      assert.equal(capturedAudits[0].after.deliverySemantics, 'VERIFIED_RESPONSE_FLUSHED');
      assert.equal(capturedAudits[0].after.bytesFlushed, validPdf.byteLength);
      assert.equal(JSON.stringify(capturedAudits[0]).includes(storageKey), false);
    });

    await runTest('1.2 SHA-256 mismatch is rejected BEFORE headers (502, 0 bytes released) and logs audit success=false', async () => {
      capturedAudits = [];
      const svc = createDownloadService({
        stream: makeChunkedWebStream(tamperedPdf, 16),
        advertisedContentLength: tamperedPdf.byteLength,
        persistedSizeBytes: validPdf.byteLength,
        persistedSha256: validSha256,
      });

      await assert.rejects(
        () => svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) =>
          err?.statusCode === 502 &&
          err?.code === 'STORED_PDF_CORRUPTED' &&
          /SHA-256 checksum/i.test(err?.message || '')
      );

      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].action, 'PORTFOLIO_VERSION_PDF_DOWNLOADED');
      assert.equal(capturedAudits[0].success, false);
      assert.equal(capturedAudits[0].after.integrityVerified, false);
      assert.equal(capturedAudits[0].after.deliverySemantics, 'PRE_HEADER_REJECTED');
      assert.equal(capturedAudits[0].after.failureCode, 'STORED_PDF_CORRUPTED');
    });

    await runTest('1.3 Invalid %PDF- header is rejected BEFORE headers (502, 0 bytes released) and logs audit success=false', async () => {
      capturedAudits = [];
      const invalidSha = crypto.createHash('sha256').update(invalidHeaderPdf).digest('hex');
      const svc = createDownloadService({
        stream: makeChunkedWebStream(invalidHeaderPdf, 10),
        advertisedContentLength: invalidHeaderPdf.byteLength,
        persistedSizeBytes: invalidHeaderPdf.byteLength,
        persistedSha256: invalidSha,
      });

      await assert.rejects(
        () => svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) =>
          err?.statusCode === 502 &&
          err?.code === 'STORED_PDF_CORRUPTED' &&
          /structural PDF/i.test(err?.message || '')
      );

      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].success, false);
      assert.equal(capturedAudits[0].after.deliverySemantics, 'PRE_HEADER_REJECTED');
    });

    await runTest('1.4 Wrong Content-Length from storage is rejected BEFORE reading body (502) and logs audit success=false', async () => {
      capturedAudits = [];
      let streamWasRead = false;
      const guardedStream = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            streamWasRead = true;
            controller.close();
          },
        },
        { highWaterMark: 0 }
      );
      const svc = createDownloadService({
        stream: guardedStream,
        advertisedContentLength: validPdf.byteLength + 10,
        persistedSizeBytes: validPdf.byteLength,
        persistedSha256: validSha256,
      });

      await assert.rejects(
        () => svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) => err?.statusCode === 502 && err?.code === 'STORED_PDF_CORRUPTED'
      );

      assert.equal(streamWasRead, false);
      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].success, false);
    });

    await runTest('1.5 Truncated PDF stream is rejected BEFORE headers (502, 0 bytes released) and logs audit success=false', async () => {
      capturedAudits = [];
      const svc = createDownloadService({
        stream: makeChunkedWebStream(truncatedPdf, 8),
        advertisedContentLength: validPdf.byteLength,
        persistedSizeBytes: validPdf.byteLength,
        persistedSha256: validSha256,
      });

      await assert.rejects(
        () => svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) =>
          err?.statusCode === 502 &&
          err?.code === 'STORED_PDF_CORRUPTED' &&
          /byte size/i.test(err?.message || '')
      );

      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].success, false);
      assert.equal(capturedAudits[0].after.deliverySemantics, 'PRE_HEADER_REJECTED');
    });

    await runTest('1.6 Maximum PDF byte limit (35 MB) enforced before unbounded memory allocation', async () => {
      capturedAudits = [];
      // Case A: persisted size exceeds MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES
      const svcMetaOver = createDownloadService({
        stream: makeChunkedWebStream(validPdf),
        persistedSizeBytes: MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES + 1,
        persistedSha256: validSha256,
      });
      await assert.rejects(
        () => svcMetaOver.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) =>
          err?.statusCode === 502 &&
          err?.code === 'STORED_PDF_CORRUPTED' &&
          /maximum permitted download size/i.test(err?.message || '')
      );
      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].success, false);

      // Case B: lying storage stream tries to stream more bytes than expected/cap without Content-Length
      capturedAudits = [];
      let chunksPulled = 0;
      const hugeChunk = new Uint8Array(1024 * 1024); // 1 MB chunk
      const lyingStream = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            chunksPulled++;
            controller.enqueue(hugeChunk);
          },
        },
        { highWaterMark: 0 }
      );
      const svcStreamOver = createDownloadService({
        stream: lyingStream,
        advertisedContentLength: undefined,
        persistedSizeBytes: validPdf.byteLength,
        persistedSha256: validSha256,
      });
      await assert.rejects(
        () => svcStreamOver.openAuthorizedPdfDownload(portId, verId, undefined, adminActor),
        (err: any) => err?.statusCode === 502 && err?.code === 'STORED_PDF_CORRUPTED'
      );
      // Aborted on chunk 1 before allocating unbounded memory!
      assert.equal(chunksPulled, 1);
      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].success, false);
    });

    await runTest('1.7 Client-cancelled / interrupted download is NOT logged as success=true', async () => {
      capturedAudits = [];
      const svc = createDownloadService({
        stream: makeChunkedWebStream(validPdf, 16),
        advertisedContentLength: validPdf.byteLength,
      });

      const dl = await svc.openAuthorizedPdfDownload(portId, verId, undefined, adminActor);
      const reader = dl.stream.getReader();
      const first = await reader.read();
      assert.equal(first.done, false);
      await reader.cancel('client-disconnected');

      assert.equal(capturedAudits.length, 1);
      assert.equal(capturedAudits[0].action, 'PORTFOLIO_VERSION_PDF_DOWNLOADED');
      assert.equal(capturedAudits[0].success, false);
      assert.equal(capturedAudits[0].after.integrityVerified, true);
      assert.equal(capturedAudits[0].after.deliverySemantics, 'CLIENT_CANCELLED_OR_INTERRUPTED');
    });

    await runTest('1.8 Unauthorized staff download rejected (403) with zero bytes and zero download audit records', async () => {
      capturedAudits = [];
      const svc = createDownloadService({
        stream: makeChunkedWebStream(validPdf, 16),
        advertisedContentLength: validPdf.byteLength,
        createdByStaffId: 'staff-owner',
      });

      await assert.rejects(
        () => svc.openAuthorizedPdfDownload(portId, verId, undefined, otherSalesActor),
        (err: any) => err?.statusCode === 403
      );
      assert.equal(capturedAudits.length, 0);
    });

    console.log('\n--- 2. Brochure Pre-Header Integrity, Checksum Persistence & Token Security ---');

    await runTest('2.1 MediaProcessingService.processUpload persists authoritative SHA-256 in variants.checksumSha256 for uploaded PDFs', async () => {
      const processor = new MediaProcessingService();
      const brochurePdf = makeMinimalValidPdf('BROCHURE-UPLOAD-TEST');
      const expectedSha = crypto.createHash('sha256').update(brochurePdf).digest('hex');

      const processed = await processor.processUpload(
        brochurePdf,
        'Project_Brochure.pdf',
        'application/pdf',
        'BROCHURE',
        'PROJECT',
        'proj-sec-test'
      );

      assert.equal(processed.profile, 'DOCUMENT');
      assert.equal(processed.originalSizeBytes, brochurePdf.byteLength);
      assert.equal(extractStoredBrochureChecksum(processed.variants), expectedSha);
    });

    await runTest('2.2 Valid brochure passes pre-header size, PDF structure, and trusted SHA-256 verification', async () => {
      const brochurePdf = makeMinimalValidPdf('BROCHURE-VALID-001');
      const expectedSha = crypto.createHash('sha256').update(brochurePdf).digest('hex');

      const res = await readAndVerifyBrochureStream(makeChunkedWebStream(brochurePdf, 12), {
        maxBytes: MAX_DOCUMENT_SIZE_BYTES,
        expectedFileSizeBytes: brochurePdf.byteLength,
        streamContentLength: brochurePdf.byteLength,
        expectedSha256: expectedSha,
        requireChecksum: true,
      });

      assert.equal(res.valid, true);
      assert.equal(res.checksumVerified, true);
      assert.equal(res.actualSha256, expectedSha);
      assert.deepEqual(res.buffer, brochurePdf);
    });

    await runTest('2.3 Tampered brochure (SHA-256 mismatch with valid %PDF- / %%EOF and matching length) rejected before headers', async () => {
      const originalBrochure = makeMinimalValidPdf('BROCHURE-ORIG-001');
      const tamperedBrochure = makeMinimalValidPdf('BROCHURE-EVIL-001');
      assert.equal(originalBrochure.byteLength, tamperedBrochure.byteLength);
      const trustedSha = crypto.createHash('sha256').update(originalBrochure).digest('hex');

      const res = await readAndVerifyBrochureStream(makeChunkedWebStream(tamperedBrochure, 12), {
        maxBytes: MAX_DOCUMENT_SIZE_BYTES,
        expectedFileSizeBytes: originalBrochure.byteLength,
        streamContentLength: tamperedBrochure.byteLength,
        expectedSha256: trustedSha,
        requireChecksum: true,
      });

      assert.equal(res.valid, false);
      assert.equal(res.failureCode, 'BROCHURE_CHECKSUM_MISMATCH');
      assert.equal(res.buffer, undefined);
    });

    await runTest('2.4 Truncated, invalid, wrong-Content-Length, and oversize brochures rejected before headers', async () => {
      const brochurePdf = makeMinimalValidPdf('BROCHURE-LEN-001');
      const trustedSha = crypto.createHash('sha256').update(brochurePdf).digest('hex');

      // Truncated stream
      const truncRes = await readAndVerifyBrochureStream(
        makeChunkedWebStream(brochurePdf.subarray(0, 20), 10),
        {
          expectedFileSizeBytes: brochurePdf.byteLength,
          streamContentLength: brochurePdf.byteLength,
          expectedSha256: trustedSha,
        }
      );
      assert.equal(truncRes.valid, false);
      assert.equal(truncRes.failureCode, 'BROCHURE_LENGTH_MISMATCH');

      // Wrong storage Content-Length vs persisted fileSizeBytes
      let pulled = false;
      const clRes = await readAndVerifyBrochureStream(
        new ReadableStream({
          pull(c) {
            pulled = true;
            c.close();
          },
        }),
        {
          expectedFileSizeBytes: brochurePdf.byteLength,
          streamContentLength: brochurePdf.byteLength + 5,
          expectedSha256: trustedSha,
        }
      );
      assert.equal(clRes.valid, false);
      assert.equal(clRes.failureCode, 'BROCHURE_LENGTH_MISMATCH');
      assert.equal(pulled, false);

      // Invalid PDF header
      const badPdf = Buffer.from('HTML-NOT-A-PDF-DOCUMENT', 'utf8');
      const badRes = verifyBrochureBufferIntegrity(badPdf, {
        expectedFileSizeBytes: badPdf.byteLength,
        expectedSha256: crypto.createHash('sha256').update(badPdf).digest('hex'),
      });
      assert.equal(badRes.valid, false);
      assert.equal(badRes.failureCode, 'BROCHURE_INVALID_PDF');

      // Missing trusted checksum under strict mode fails closed (never invents checksum)
      const missingRes = verifyBrochureBufferIntegrity(brochurePdf, {
        expectedFileSizeBytes: brochurePdf.byteLength,
        expectedSha256: null,
        requireChecksum: true,
      });
      assert.equal(missingRes.valid, false);
      assert.equal(missingRes.failureCode, 'BROCHURE_CHECKSUM_MISSING');

      // Oversize stream aborted immediately before unbounded buffering
      let overChunks = 0;
      const overRes = await readAndVerifyBrochureStream(
        new ReadableStream({
          pull(c) {
            overChunks++;
            c.enqueue(new Uint8Array(1024));
          },
        }),
        { maxBytes: 512 }
      );
      assert.equal(overRes.valid, false);
      assert.equal(overRes.failureCode, 'BROCHURE_SIZE_EXCEEDED');
      assert.equal(overChunks, 1);
    });

    await runTest('2.5 Invalid, tampered, wrong-project, and expired brochure tokens are strictly rejected', () => {
      const validToken = createBrochureDownloadToken(
        { projectId: 'proj-alpha', brochureId: 'bro-1', enquiryId: 'enq-1' },
        300
      );
      assert.equal(verifyBrochureDownloadToken(validToken, 'proj-alpha').valid, true);
      assert.equal(verifyBrochureDownloadToken(validToken, 'proj-beta').valid, false);
      assert.equal(verifyBrochureDownloadToken(`${validToken}tamper`, 'proj-alpha').valid, false);
      assert.equal(verifyBrochureDownloadToken('malformed-token', 'proj-alpha').valid, false);

      // Explicitly expired token (exp = now - 60)
      const expPayload = Buffer.from(
        JSON.stringify({
          projectId: 'proj-alpha',
          brochureId: 'bro-1',
          iat: Math.floor(Date.now() / 1000) - 120,
          exp: Math.floor(Date.now() / 1000) - 60,
        }),
        'utf8'
      ).toString('base64url');
      const expSig = crypto
        .createHmac('sha256', process.env.BROCHURE_TOKEN_SECRET!)
        .update(expPayload)
        .digest('base64url');
      const expCheck = verifyBrochureDownloadToken(`${expPayload}.${expSig}`, 'proj-alpha');
      assert.equal(expCheck.valid, false);
      assert.match(expCheck.error || '', /expired/i);
    });

    console.log('\n--- 3. PostgreSQL Serverless Pool Hardening & Error Handling ---');

    await runTest('3.1 Serverless runtimes receive hardened pool config (max=5, idle=10s, keepAliveDelay=10s, allowExitOnIdle=true)', () => {
      const url = 'postgresql://user:pass@ep-test-pooler.aws.neon.tech/db?sslmode=verify-full';

      for (const env of [
        { VERCEL: '1', VERCEL_ENV: 'production' },
        { VERCEL_ENV: 'preview' },
        { K_SERVICE: 'ais-dev-625b' },
        { AWS_LAMBDA_FUNCTION_NAME: 'fn-1' },
      ]) {
        assert.equal(isServerlessRuntime(env), true);
        const cfg = buildPgPoolConfig(url, env);
        assert.equal(cfg.max, 5);
        assert.equal(cfg.idleTimeoutMillis, 10_000);
        assert.equal(cfg.connectionTimeoutMillis, 15_000);
        assert.equal(cfg.keepAlive, true);
        assert.equal(cfg.keepAliveInitialDelayMillis, 10_000);
        assert.equal(cfg.allowExitOnIdle, true);
      }
    });

    await runTest('3.2 Non-serverless runtimes preserve existing pool config (max=10, idle=30s)', () => {
      const url = 'postgresql://user:pass@localhost:5432/greathomes';
      const localEnv = { NODE_ENV: 'development' };
      assert.equal(isServerlessRuntime(localEnv), false);
      const cfg = buildPgPoolConfig(url, localEnv);
      assert.equal(cfg.max, 10);
      assert.equal(cfg.idleTimeoutMillis, 30_000);
      assert.equal(cfg.connectionTimeoutMillis, 15_000);
      assert.equal(cfg.keepAlive, true);
      assert.equal(cfg.allowExitOnIdle, undefined);
    });

    await runTest('3.3 pg.Pool instantiates hardened options cleanly, handles idle client errors with redaction, and evicts idle clients', async () => {
      class FakePgClient extends EventEmitter {
        public _queryable = true;
        public _ending = false;
        public ended = false;
        public unrefCount = 0;
        public refCount = 0;
        connect(cb?: (err?: Error) => void) {
          if (cb) cb();
          return Promise.resolve();
        }
        unref() {
          this.unrefCount++;
        }
        ref() {
          this.refCount++;
        }
        end(cb?: (err?: Error) => void) {
          this._ending = true;
          this._queryable = false;
          this.ended = true;
          if (cb) cb();
          return Promise.resolve();
        }
      }

      const cfg = buildPgPoolConfig('postgresql://user:superSecret@localhost:5432/db', {
        VERCEL: '1',
      });
      const testPool = new Pool({
        ...cfg,
        idleTimeoutMillis: 40, // shortened strictly for fast unit eviction check
        Client: FakePgClient as any,
      });

      const handledErrors: string[] = [];
      testPool.on('error', (err) => {
        handledErrors.push(redactConnectionSecrets(err?.message || String(err)));
      });

      // Acquire & release a client -> becomes idle -> allowExitOnIdle invokes client.unref()
      const client = (await testPool.connect()) as any;
      assert.equal(testPool.totalCount, 1);
      client.release();
      assert.equal(testPool.idleCount, 1);
      assert.equal(client.unrefCount, 1);

      // Simulate Neon/NAT idle socket drop (write ETIMEDOUT) with an embedded URL secret
      client.emit(
        'error',
        new Error('write ETIMEDOUT on postgresql://neondb_owner:secret123@ep-test.neon.tech/db')
      );
      assert.equal(handledErrors.length, 1);
      assert.ok(handledErrors[0].includes('write ETIMEDOUT'));
      assert.ok(!handledErrors[0].includes('secret123'));
      assert.ok(handledErrors[0].includes('[REDACTED_DATABASE_URL]'));

      // Acquire a fresh idle client and verify automatic idle eviction fires cleanly
      const client2 = (await testPool.connect()) as any;
      client2.release();
      assert.equal(testPool.idleCount, 1);
      await new Promise((r) => setTimeout(r, 90));
      assert.equal(testPool.idleCount, 0);
      assert.equal(client2.ended, true);

      await testPool.end();
    });

    console.log('\n--- 4. Migration Safety — Direct Unpooled Production Enforcement ---');

    await runTest('4.1 isNeonPoolerHostname accurately identifies -pooler vs direct Neon endpoints', () => {
      assert.equal(
        isNeonPoolerHostname(
          'postgresql://u:p@ep-royal-smoke-b3uti4fv-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production'
        ),
        true
      );
      assert.equal(
        isNeonPoolerHostname(
          'postgresql://u:p@ep-royal-smoke-b3uti4fv.c-4.ap-southeast-1.aws.neon.tech/greathomes-production'
        ),
        false
      );
      assert.equal(isNeonPoolerHostname('ep-any-branch-pooler.us-east-2.aws.neon.tech'), true);
      assert.equal(isNeonPoolerHostname('ep-any-branch.us-east-2.aws.neon.tech'), false);
    });

    await runTest('4.2 Non-hardcoded -pooler Production targets are also rejected for APPLY and DRY_RUN', () => {
      const genericProdPooler =
        'postgresql://neondb_owner:pass@ep-custom-prod-pooler.ap-southeast-1.aws.neon.tech/greathomes-production';
      const applyCheck = resolveAndClassifyMigrationTarget({
        target: 'production',
        mode: 'APPLY',
        env: { DATABASE_URL: genericProdPooler, ALLOW_PRODUCTION_MIGRATIONS: 'true' },
        allowProductionMigrations: true,
      });
      assert.equal(applyCheck.classification.allowedForMode, false);
      assert.match(applyCheck.classification.blockReason || '', /direct, unpooled Neon connection/i);

      const dryRunCheck = resolveAndClassifyMigrationTarget({
        target: 'production',
        mode: 'DRY_RUN',
        env: { DATABASE_URL: genericProdPooler, ALLOW_PRODUCTION_MIGRATIONS: 'true' },
        allowProductionMigrations: true,
        allowProductionRead: true,
      });
      assert.equal(dryRunCheck.classification.allowedForMode, false);
      assert.match(dryRunCheck.classification.blockReason || '', /direct, unpooled Neon connection/i);
    });
  } finally {
    (auditService as any).record = originalAuditRecord;
  }

  console.log(`\n=== PHASE 7 & 8 HARDENING SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
