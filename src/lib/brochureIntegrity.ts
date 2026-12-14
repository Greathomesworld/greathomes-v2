import crypto from 'node:crypto';
import { MAX_DOCUMENT_SIZE_BYTES, validatePdfContent } from '@/src/lib/fileSecurity';

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

export type BrochureIntegrityFailureCode =
  | 'BROCHURE_SIZE_EXCEEDED'
  | 'BROCHURE_LENGTH_MISMATCH'
  | 'BROCHURE_TRUNCATED_OR_EMPTY'
  | 'BROCHURE_INVALID_PDF'
  | 'BROCHURE_CHECKSUM_MISSING'
  | 'BROCHURE_CHECKSUM_MALFORMED'
  | 'BROCHURE_CHECKSUM_MISMATCH'
  | 'BROCHURE_STREAM_READ_ERROR';

export interface BrochureIntegrityVerificationResult {
  readonly valid: boolean;
  readonly buffer?: Buffer;
  readonly byteLength?: number;
  readonly actualSha256?: string;
  readonly checksumVerified: boolean;
  readonly failureCode?: BrochureIntegrityFailureCode;
  readonly error?: string;
}

export interface BrochureVerificationParams {
  readonly maxBytes?: number;
  /** Authoritative byte length from persisted `media_assets.file_size_bytes` (if present and > 0). */
  readonly expectedFileSizeBytes?: number | null;
  /** Storage-reported `Content-Length` header (if available). */
  readonly streamContentLength?: number | null;
  /**
   * Authoritative SHA-256 hex digest from trusted persisted metadata (`media_assets.variants.checksumSha256`).
   * NEVER derived from the downloaded object itself.
   */
  readonly expectedSha256?: string | null;
  /**
   * When true, rejects brochures that lack a persisted authoritative SHA-256 checksum.
   * Controlled by `REQUIRE_BROCHURE_SHA256=true` so legacy brochures can be safely backfilled first.
   */
  readonly requireChecksum?: boolean;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim().toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.trim().toLowerCase(), 'utf8');
  if (bufA.byteLength !== bufB.byteLength) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function releaseReaderLockSafely(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    reader.releaseLock();
  } catch {
    // Already released
  }
}

/**
 * Extracts a trusted SHA-256 hex digest from persisted `media_assets.variants` metadata, if present.
 * Returns `null` when absent (never invents or computes a checksum from storage output).
 */
export function extractStoredBrochureChecksum(variants: unknown): string | null {
  if (!variants || typeof variants !== 'object') return null;
  const raw = (variants as Record<string, unknown>).checksumSha256;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Verifies a complete brochure PDF buffer against size bounds, structural PDF rules
 * (`%PDF-` header + `%%EOF` trailer), expected persisted size, and trusted SHA-256 checksum
 * BEFORE emitting HTTP 200 headers.
 */
export function verifyBrochureBufferIntegrity(
  buffer: Buffer,
  params: BrochureVerificationParams = {}
): BrochureIntegrityVerificationResult {
  const maxBytes = params.maxBytes ?? MAX_DOCUMENT_SIZE_BYTES;
  const expectedFileSize =
    typeof params.expectedFileSizeBytes === 'number' && params.expectedFileSizeBytes > 0
      ? params.expectedFileSizeBytes
      : null;
  const streamContentLength =
    typeof params.streamContentLength === 'number' ? params.streamContentLength : null;

  if (expectedFileSize !== null && expectedFileSize > maxBytes) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_SIZE_EXCEEDED',
      error: 'Stored brochure metadata exceeds maximum permitted document size.',
    };
  }

  if (streamContentLength !== null) {
    if (streamContentLength <= 0 || streamContentLength > maxBytes) {
      return {
        valid: false,
        checksumVerified: false,
        failureCode: 'BROCHURE_SIZE_EXCEEDED',
        error: 'Stored brochure Content-Length is invalid or exceeds maximum permitted size.',
      };
    }
    if (expectedFileSize !== null && streamContentLength !== expectedFileSize) {
      return {
        valid: false,
        checksumVerified: false,
        failureCode: 'BROCHURE_LENGTH_MISMATCH',
        error: 'Stored brochure Content-Length does not match persisted asset metadata.',
      };
    }
  }

  if (!buffer || buffer.byteLength < 5) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_TRUNCATED_OR_EMPTY',
      error: 'Stored brochure document is empty or truncated.',
    };
  }

  if (buffer.byteLength > maxBytes) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_SIZE_EXCEEDED',
      error: 'Stored brochure document exceeds maximum permitted size.',
    };
  }

  if (expectedFileSize !== null && buffer.byteLength !== expectedFileSize) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_LENGTH_MISMATCH',
      error: 'Stored brochure byte size does not match persisted asset metadata.',
    };
  }

  if (streamContentLength !== null && buffer.byteLength !== streamContentLength) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_LENGTH_MISMATCH',
      error: 'Stored brochure byte size does not match reported Content-Length.',
    };
  }

  const pdfCheck = validatePdfContent(buffer);
  if (!pdfCheck.valid) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_INVALID_PDF',
      error: pdfCheck.error || 'Stored brochure failed PDF structural validation.',
    };
  }

  const expectedSha = typeof params.expectedSha256 === 'string' ? params.expectedSha256.trim() : '';
  if (expectedSha.length > 0) {
    if (!SHA256_HEX_REGEX.test(expectedSha)) {
      return {
        valid: false,
        checksumVerified: false,
        failureCode: 'BROCHURE_CHECKSUM_MALFORMED',
        error: 'Persisted brochure SHA-256 checksum metadata is malformed.',
      };
    }
    const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    if (!constantTimeHexEqual(actualSha256, expectedSha)) {
      return {
        valid: false,
        checksumVerified: false,
        actualSha256,
        failureCode: 'BROCHURE_CHECKSUM_MISMATCH',
        error: 'Stored brochure SHA-256 checksum does not match persisted metadata.',
      };
    }
    return {
      valid: true,
      buffer,
      byteLength: buffer.byteLength,
      actualSha256,
      checksumVerified: true,
    };
  }

  if (params.requireChecksum) {
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_CHECKSUM_MISSING',
      error: 'Brochure SHA-256 checksum metadata is missing and strict verification is enabled.',
    };
  }

  return {
    valid: true,
    buffer,
    byteLength: buffer.byteLength,
    checksumVerified: false,
  };
}

/**
 * Reads a brochure upstream ReadableStream into a strictly bounded buffer BEFORE emitting HTTP 200
 * headers, enforcing size caps, expected persisted size, PDF structure, and trusted SHA-256.
 */
export async function readAndVerifyBrochureStream(
  upstreamStream: ReadableStream<Uint8Array>,
  params: BrochureVerificationParams = {}
): Promise<BrochureIntegrityVerificationResult> {
  const maxBytes = params.maxBytes ?? MAX_DOCUMENT_SIZE_BYTES;
  const expectedFileSize =
    typeof params.expectedFileSizeBytes === 'number' && params.expectedFileSizeBytes > 0
      ? params.expectedFileSizeBytes
      : null;
  const streamContentLength =
    typeof params.streamContentLength === 'number' ? params.streamContentLength : null;

  // Fail closed before reading any chunk if metadata bounds are already violated
  if (expectedFileSize !== null && expectedFileSize > maxBytes) {
    await upstreamStream.cancel().catch(() => undefined);
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_SIZE_EXCEEDED',
      error: 'Stored brochure metadata exceeds maximum permitted document size.',
    };
  }

  if (streamContentLength !== null) {
    if (streamContentLength <= 0 || streamContentLength > maxBytes) {
      await upstreamStream.cancel().catch(() => undefined);
      return {
        valid: false,
        checksumVerified: false,
        failureCode: 'BROCHURE_SIZE_EXCEEDED',
        error: 'Stored brochure Content-Length is invalid or exceeds maximum permitted size.',
      };
    }
    if (expectedFileSize !== null && streamContentLength !== expectedFileSize) {
      await upstreamStream.cancel().catch(() => undefined);
      return {
        valid: false,
        checksumVerified: false,
        failureCode: 'BROCHURE_LENGTH_MISMATCH',
        error: 'Stored brochure Content-Length does not match persisted asset metadata.',
      };
    }
  }

  const expectedSha = typeof params.expectedSha256 === 'string' ? params.expectedSha256.trim() : '';
  if (expectedSha.length > 0 && !SHA256_HEX_REGEX.test(expectedSha)) {
    await upstreamStream.cancel().catch(() => undefined);
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_CHECKSUM_MALFORMED',
      error: 'Persisted brochure SHA-256 checksum metadata is malformed.',
    };
  }
  if (expectedSha.length === 0 && params.requireChecksum) {
    await upstreamStream.cancel().catch(() => undefined);
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_CHECKSUM_MISSING',
      error: 'Brochure SHA-256 checksum metadata is missing and strict verification is enabled.',
    };
  }

  const effectiveMaxBytes = Math.min(
    maxBytes,
    expectedFileSize ?? maxBytes,
    streamContentLength ?? maxBytes
  );

  const reader = upstreamStream.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (totalBytes + value.byteLength > effectiveMaxBytes) {
        chunks.length = 0;
        await reader.cancel().catch(() => undefined);
        return {
          valid: false,
          checksumVerified: false,
          failureCode: 'BROCHURE_SIZE_EXCEEDED',
          error: 'Stored brochure stream exceeded expected size bounds.',
        };
      }

      const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      chunks.push(buf);
      totalBytes += buf.byteLength;
    }
  } catch {
    chunks.length = 0;
    await reader.cancel().catch(() => undefined);
    return {
      valid: false,
      checksumVerified: false,
      failureCode: 'BROCHURE_STREAM_READ_ERROR',
      error: 'Failed to read brochure stream from storage.',
    };
  } finally {
    releaseReaderLockSafely(reader);
  }

  const assembled = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, totalBytes);
  chunks.length = 0;

  return verifyBrochureBufferIntegrity(assembled, params);
}
