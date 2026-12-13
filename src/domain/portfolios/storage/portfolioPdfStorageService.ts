import crypto from 'node:crypto';
import {
  DEFAULT_PRIVATE_CACHE_CONTROL,
  getPrivateStorageProvider,
  redactPrivateStorageSecrets,
  type PrivateStorageEnvPrefix,
  type PrivateStorageProvider,
  type PrivateStorageProviderName,
  type PrivateStorageReadStreamResult,
} from '@/src/domain/media/storage/privateStorageProvider';
import {
  resolvePortfolioPdfBinaryValidation,
} from '@/src/domain/portfolios/pdf/portfolioPdfRenderer';
import {
  buildPortfolioPdfContentDisposition,
  buildPortfolioPdfRelativeObjectKey,
  buildSafePortfolioPdfDownloadFilename,
  parsePortfolioPdfObjectKey,
} from './portfolioPdfObjectKey';

export const PORTFOLIO_PDF_CONTENT_TYPE = 'application/pdf' as const;
export const PORTFOLIO_PDF_CACHE_CONTROL = DEFAULT_PRIVATE_CACHE_CONTROL;

export interface UploadPortfolioPdfInput {
  readonly portfolioId: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly portfolioCode?: string | null;
  readonly buffer: Buffer;
  readonly expectedChecksumSha256?: string;
  readonly templateVersion?: string;
  readonly generatorVersion?: string;
}

/**
 * Metadata returned after a validated private PDF upload.
 * Maps directly to Stage 2's `CompleteVersionGenerationInput` / `markVersionReady()`.
 * Deliberately contains ZERO public or signed URLs.
 */
export interface UploadedPortfolioPdfMetadata {
  readonly pdfStorageProvider: PrivateStorageProviderName;
  readonly pdfStorageKey: string;
  readonly pdfFilename: string;
  readonly pdfFileSizeBytes: number;
  readonly pdfPageCount: number;
  readonly pdfChecksumSha256: string;
  readonly envPrefix: PrivateStorageEnvPrefix;
  readonly contentType: typeof PORTFOLIO_PDF_CONTENT_TYPE;
  readonly cacheControl: typeof PORTFOLIO_PDF_CACHE_CONTROL;
  readonly contentDisposition: string;
}

export interface PortfolioPdfReadStreamResult extends PrivateStorageReadStreamResult {
  readonly contentType: typeof PORTFOLIO_PDF_CONTENT_TYPE;
  readonly cacheControl: typeof PORTFOLIO_PDF_CACHE_CONTROL;
  readonly contentDisposition?: string;
}

export interface PortfolioPdfChecksumVerificationResult {
  readonly exists: boolean;
  readonly matches: boolean;
  readonly expectedChecksumSha256: string;
  readonly actualChecksumSha256: string | null;
  readonly byteLength: number | null;
}

export interface PortfolioPdfIntegrityVerificationResult
  extends PortfolioPdfChecksumVerificationResult {
  readonly verificationMethod: 'r2_head_sha256' | 'stream_sha256';
}

export class PortfolioPdfChecksumMismatchError extends Error {
  public readonly code = 'PDF_CHECKSUM_MISMATCH' as const;
  public readonly expectedChecksumSha256: string;
  public readonly actualChecksumSha256: string;

  constructor(expectedChecksumSha256: string, actualChecksumSha256: string) {
    super('Private portfolio PDF SHA-256 checksum verification failed.');
    this.name = 'PortfolioPdfChecksumMismatchError';
    this.expectedChecksumSha256 = expectedChecksumSha256;
    this.actualChecksumSha256 = actualChecksumSha256;
  }
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

function assertServerOnlyRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      'PortfolioPdfStorageService is server-only and must never be imported into client components.'
    );
  }
}

function normalizeSha256Hex(raw: string, label: string): string {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!SHA256_HEX_REGEX.test(normalized)) {
    throw new Error(`Invalid ${label}: expected a 64-character hexadecimal SHA-256 digest.`);
  }
  return normalized;
}

function sha256HexToBase64(hexDigest: string): string {
  return Buffer.from(hexDigest, 'hex').toString('base64');
}

function sha256Base64ToHexOrNull(base64Digest: string): string | null {
  const trimmed = typeof base64Digest === 'string' ? base64Digest.trim() : '';
  if (!trimmed) return null;
  const raw = Buffer.from(trimmed, 'base64');
  if (raw.byteLength !== 32) return null;
  // Reject non-canonical base64 inputs that silently truncated/ignored padding
  if (raw.toString('base64') !== trimmed) return null;
  return raw.toString('hex').toLowerCase();
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  if (bufA.byteLength !== bufB.byteLength) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Dedicated private storage adapter for Great Homes portfolio PDF artifacts.
 *
 * Security invariants:
 * - Wraps `getPrivateStorageProvider()` exclusively (never touches public storage or `greathomes-media`).
 * - Exposes ZERO `getPublicUrl()` or `getSignedUrl()` methods.
 * - Validates every PDF binary with Stage 1 `validatePortfolioPdfBinary()` prior to upload.
 * - Uses strictly PII-free keys `portfolios/{portfolioId}/v{versionNumber}-{versionId}.pdf`
 *   with mandatory environment prefix enforcement from `PrivateStorageProvider`.
 * - Redacts credentials and internal secrets from all propagated error messages.
 */
export class PortfolioPdfStorageService {
  private readonly providerResolver: () => PrivateStorageProvider;

  constructor(provider?: PrivateStorageProvider | (() => PrivateStorageProvider)) {
    assertServerOnlyRuntime();
    if (typeof provider === 'function') {
      this.providerResolver = provider;
    } else if (provider) {
      this.providerResolver = () => provider;
    } else {
      this.providerResolver = () => getPrivateStorageProvider();
    }
  }

  private getProvider(): PrivateStorageProvider {
    assertServerOnlyRuntime();
    const provider = this.providerResolver();

    // Defensive check: refuse any provider exposing public/signed URL capabilities
    const providerRecord = provider as unknown as Record<string, unknown>;
    if (
      typeof providerRecord.getPublicUrl !== 'undefined' ||
      typeof providerRecord.getSignedUrl !== 'undefined'
    ) {
      throw new Error(
        '[PortfolioPdfStorageService] Security violation: Refusing to use a storage provider that exposes public or signed URL methods for private portfolio PDFs.'
      );
    }

    return provider;
  }

  private wrapRedactedError(operation: string, err: unknown, key?: string): Error {
    if (err instanceof PortfolioPdfChecksumMismatchError) {
      return err;
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactPrivateStorageSecrets(rawMsg, process.env, [key]);
    return new Error(`[PortfolioPdfStorageService] ${operation} failed: ${safeMsg}`);
  }

  /**
   * Validates the PDF binary with Stage 1's validator and uploads it exclusively
   * to private storage with strict no-cache and safe attachment disposition headers.
   */
  public async uploadPortfolioPdf(
    input: UploadPortfolioPdfInput
  ): Promise<UploadedPortfolioPdfMetadata> {
    assertServerOnlyRuntime();

    const relativeKey = buildPortfolioPdfRelativeObjectKey({
      portfolioId: input.portfolioId,
      versionId: input.versionId,
      versionNumber: input.versionNumber,
    });

    const pdfValidation = resolvePortfolioPdfBinaryValidation(input.buffer);

    if (input.expectedChecksumSha256 !== undefined) {
      const expected = normalizeSha256Hex(input.expectedChecksumSha256, 'expectedChecksumSha256');
      if (!constantTimeHexEqual(pdfValidation.checksumSha256, expected)) {
        throw new PortfolioPdfChecksumMismatchError(expected, pdfValidation.checksumSha256);
      }
    }

    const pdfFilename = buildSafePortfolioPdfDownloadFilename({
      portfolioCode: input.portfolioCode,
      versionNumber: input.versionNumber,
    });
    const contentDisposition = buildPortfolioPdfContentDisposition(pdfFilename);

    const metadata: Record<string, string> = {
      portfolio_id: input.portfolioId.trim().toLowerCase(),
      version_id: input.versionId.trim().toLowerCase(),
      version_number: String(input.versionNumber),
      sha256: pdfValidation.checksumSha256,
      page_count: String(pdfValidation.pageCount),
    };
    if (input.templateVersion?.trim()) {
      metadata.template_version = input.templateVersion.trim().slice(0, 80);
    }
    if (input.generatorVersion?.trim()) {
      metadata.generator_version = input.generatorVersion.trim().slice(0, 80);
    }

    const provider = this.getProvider();

    try {
      const putResult = await provider.put(relativeKey, input.buffer, {
        contentType: PORTFOLIO_PDF_CONTENT_TYPE,
        cacheControl: PORTFOLIO_PDF_CACHE_CONTROL,
        contentDisposition,
        metadata,
        checksumSha256Base64: sha256HexToBase64(pdfValidation.checksumSha256),
      });

      return {
        pdfStorageProvider: putResult.provider,
        pdfStorageKey: putResult.key,
        pdfFilename,
        pdfFileSizeBytes: pdfValidation.byteLength,
        pdfPageCount: pdfValidation.pageCount,
        pdfChecksumSha256: pdfValidation.checksumSha256,
        envPrefix: provider.envPrefix,
        contentType: PORTFOLIO_PDF_CONTENT_TYPE,
        cacheControl: PORTFOLIO_PDF_CACHE_CONTROL,
        contentDisposition,
      };
    } catch (err) {
      throw this.wrapRedactedError('uploadPortfolioPdf', err, relativeKey);
    }
  }

  /**
   * Reads a stored portfolio PDF as a Buffer. Optionally validates SHA-256 integrity.
   */
  public async readPortfolioPdf(
    storageKey: string,
    options?: { readonly expectedChecksumSha256?: string }
  ): Promise<Buffer | null> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(storageKey);

    const expectedSha =
      options?.expectedChecksumSha256 !== undefined
        ? normalizeSha256Hex(options.expectedChecksumSha256, 'expectedChecksumSha256')
        : null;

    const provider = this.getProvider();

    try {
      const buffer = await provider.read(storageKey);
      if (buffer === null) return null;

      if (expectedSha) {
        const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
        if (!constantTimeHexEqual(actualSha, expectedSha)) {
          throw new PortfolioPdfChecksumMismatchError(expectedSha, actualSha);
        }
      }

      return buffer;
    } catch (err) {
      throw this.wrapRedactedError('readPortfolioPdf', err, storageKey);
    }
  }

  /**
   * Opens a server-side Web ReadableStream for private PDF delivery along with
   * safe attachment disposition and private no-store cache-control headers.
   */
  public async readPortfolioPdfStream(
    storageKey: string,
    options?: { readonly downloadFilename?: string }
  ): Promise<PortfolioPdfReadStreamResult | null> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(storageKey);

    const provider = this.getProvider();

    try {
      const streamRes = await provider.readStream(storageKey);
      if (!streamRes) return null;

      return {
        ...streamRes,
        contentType: PORTFOLIO_PDF_CONTENT_TYPE,
        cacheControl: PORTFOLIO_PDF_CACHE_CONTROL,
        ...(options?.downloadFilename
          ? { contentDisposition: buildPortfolioPdfContentDisposition(options.downloadFilename) }
          : {}),
      };
    } catch (err) {
      throw this.wrapRedactedError('readPortfolioPdfStream', err, storageKey);
    }
  }

  /**
   * Checks whether a validated portfolio PDF key exists in private storage.
   */
  public async portfolioPdfExists(storageKey: string): Promise<boolean> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(storageKey);

    const provider = this.getProvider();
    try {
      return await provider.exists(storageKey);
    } catch (err) {
      throw this.wrapRedactedError('portfolioPdfExists', err, storageKey);
    }
  }

  /**
   * Streams (or reads as fallback) the stored PDF artifact and compares its SHA-256 digest
   * in constant time against the expected checksum stored on `portfolio_versions.pdf_checksum_sha256`.
   */
  public async verifyPortfolioPdfChecksum(
    storageKey: string,
    expectedChecksumSha256: string
  ): Promise<PortfolioPdfChecksumVerificationResult> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(storageKey);
    const expected = normalizeSha256Hex(expectedChecksumSha256, 'expectedChecksumSha256');

    const provider = this.getProvider();
    try {
      if (typeof provider.readStream === 'function') {
        const streamRes = await provider.readStream(storageKey);
        if (streamRes === null) {
          return {
            exists: false,
            matches: false,
            expectedChecksumSha256: expected,
            actualChecksumSha256: null,
            byteLength: null,
          };
        }
        const hash = crypto.createHash('sha256');
        let byteLength = 0;
        const reader = streamRes.stream.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              hash.update(value);
              byteLength += value.byteLength;
            }
          }
        } finally {
          try {
            reader.releaseLock();
          } catch {
            // ignore
          }
        }
        const actual = hash.digest('hex');
        return {
          exists: true,
          matches: constantTimeHexEqual(actual, expected),
          expectedChecksumSha256: expected,
          actualChecksumSha256: actual,
          byteLength,
        };
      }

      const buffer = await provider.read(storageKey);
      if (buffer === null) {
        return {
          exists: false,
          matches: false,
          expectedChecksumSha256: expected,
          actualChecksumSha256: null,
          byteLength: null,
        };
      }

      const actual = crypto.createHash('sha256').update(buffer).digest('hex');
      return {
        exists: true,
        matches: constantTimeHexEqual(actual, expected),
        expectedChecksumSha256: expected,
        actualChecksumSha256: actual,
        byteLength: buffer.byteLength,
      };
    } catch (err) {
      throw this.wrapRedactedError('verifyPortfolioPdfChecksum', err, storageKey);
    }
  }

  /**
   * Verifies post-upload existence, byte length, and cryptographic SHA-256 integrity.
   * When backed by Cloudflare R2 (`head()` returning `ChecksumSHA256`), validates in a
   * single metadata round-trip without re-downloading the full PDF binary. Falls back
   * automatically to stream-hashing if server-side SHA-256 metadata is unavailable.
   */
  public async verifyUploadedPortfolioPdfIntegrity(input: {
    readonly storageKey: string;
    readonly expectedByteLength: number;
    readonly expectedChecksumSha256: string;
  }): Promise<PortfolioPdfIntegrityVerificationResult> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(input.storageKey);
    const expected = normalizeSha256Hex(input.expectedChecksumSha256, 'expectedChecksumSha256');
    const provider = this.getProvider();

    try {
      if (typeof provider.head === 'function') {
        const head = await provider.head(input.storageKey);
        if (!head) {
          return {
            exists: false,
            matches: false,
            expectedChecksumSha256: expected,
            actualChecksumSha256: null,
            byteLength: null,
            verificationMethod: 'r2_head_sha256',
          };
        }

        if (
          typeof head.contentLength === 'number' &&
          head.contentLength !== input.expectedByteLength
        ) {
          return {
            exists: true,
            matches: false,
            expectedChecksumSha256: expected,
            actualChecksumSha256: null,
            byteLength: head.contentLength,
            verificationMethod: 'r2_head_sha256',
          };
        }

        if (head.checksumSha256Base64 && typeof head.contentLength === 'number') {
          const actualHex = sha256Base64ToHexOrNull(head.checksumSha256Base64);
          return {
            exists: true,
            matches:
              actualHex !== null &&
              head.contentLength === input.expectedByteLength &&
              constantTimeHexEqual(actualHex, expected),
            expectedChecksumSha256: expected,
            actualChecksumSha256: actualHex,
            byteLength: head.contentLength,
            verificationMethod: 'r2_head_sha256',
          };
        }
      }

      const fallback = await this.verifyPortfolioPdfChecksum(input.storageKey, expected);
      return {
        ...fallback,
        matches:
          fallback.exists &&
          fallback.matches &&
          fallback.byteLength === input.expectedByteLength,
        verificationMethod: 'stream_sha256',
      };
    } catch (err) {
      throw this.wrapRedactedError('verifyUploadedPortfolioPdfIntegrity', err, input.storageKey);
    }
  }

  /**
   * Deletes a portfolio PDF object by validated key (used for failed-generation
   * cleanup or isolated test cleanup; retention jobs are strictly out of Stage 3 scope).
   */
  public async deletePortfolioPdf(storageKey: string): Promise<boolean> {
    assertServerOnlyRuntime();
    parsePortfolioPdfObjectKey(storageKey);

    const provider = this.getProvider();
    try {
      return await provider.delete(storageKey);
    } catch (err) {
      throw this.wrapRedactedError('deletePortfolioPdf', err, storageKey);
    }
  }
}

export const portfolioPdfStorageService = new PortfolioPdfStorageService();
