import sharp, { type Metadata, type OutputInfo } from 'sharp';
import type {
  PortfolioPdfLayoutFormat,
  ResolvedPdfImage,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import { validateBinarySignature } from '@/src/lib/fileSecurity';
import {
  assertServerOnlyImagePipeline,
  getDimensionBoundsForSlot,
  getPrimaryJpegQualityForSlot,
  IMAGE_PROCESSING_TIMEOUT_MS,
  JPEG_RETRY_QUALITY,
  MAX_INPUT_ASPECT_RATIO,
  MAX_INPUT_IMAGE_BYTES,
  MAX_INPUT_IMAGE_DIMENSION,
  MAX_INPUT_IMAGE_PIXELS,
  MAX_SINGLE_OUTPUT_IMAGE_BYTES,
  MIN_INPUT_IMAGE_DIMENSION,
  PortfolioImageError,
  SHARP_CACHE_ITEMS,
  SHARP_CACHE_MEMORY_MB,
  SHARP_CONCURRENCY,
  type PortfolioImageSlotRole,
  type SupportedPdfInputImageFormat,
} from './portfolioImagePolicy';

let sharpConfigured = false;
let cachedAvifSupport: boolean | null = null;

/**
 * Configures Sharp global cache and thread concurrency once per Node process
 * so concurrent portfolio PDF image jobs stay memory-bounded.
 */
export function ensureSharpConfiguredForPortfolioPdf(): void {
  if (sharpConfigured) return;
  sharp.cache({
    memory: SHARP_CACHE_MEMORY_MB,
    files: 0,
    items: SHARP_CACHE_ITEMS,
  });
  sharp.concurrency(SHARP_CONCURRENCY);
  sharpConfigured = true;
}

/**
 * Verifies whether the installed Sharp/libvips runtime includes libheif AVIF buffer decoding.
 */
export function isSharpAvifDecodeSupported(): boolean {
  if (cachedAvifSupport !== null) return cachedAvifSupport;
  const heifInput = sharp.format?.heif?.input;
  cachedAvifSupport = Boolean(
    heifInput &&
      heifInput.buffer === true &&
      Array.isArray(heifInput.fileSuffix) &&
      heifInput.fileSuffix.includes('.avif')
  );
  return cachedAvifSupport;
}

/**
 * Strictly detects a supported raster format via binary magic bytes and explicitly
 * rejects SVG, GIF, BMP, TIFF, ICO, PDF, HTML, and unknown binary payloads.
 */
export function detectSupportedImageFormat(buffer: Buffer): SupportedPdfInputImageFormat {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 12) {
    throw new PortfolioImageError(
      'INVALID_OR_CORRUPT_IMAGE',
      'Image buffer is empty or too short to contain a valid image signature.'
    );
  }

  // Explicit fast rejection of disallowed formats before Sharp ever touches the buffer
  const headAscii4 = buffer.subarray(0, 4).toString('ascii');
  const headAscii6 = buffer.subarray(0, 6).toString('ascii');
  const headText = buffer
    .subarray(0, Math.min(256, buffer.byteLength))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (headAscii6 === 'GIF87a' || headAscii6 === 'GIF89a') {
    throw new PortfolioImageError('UNSUPPORTED_FORMAT', 'GIF images are not supported for portfolio PDFs.');
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    throw new PortfolioImageError('UNSUPPORTED_FORMAT', 'BMP images are not supported for portfolio PDFs.');
  }
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    throw new PortfolioImageError('UNSUPPORTED_FORMAT', 'TIFF images are not supported for portfolio PDFs.');
  }
  if (
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    (buffer[2] === 0x01 || buffer[2] === 0x02) &&
    buffer[3] === 0x00
  ) {
    throw new PortfolioImageError('UNSUPPORTED_FORMAT', 'ICO/CUR images are not supported for portfolio PDFs.');
  }
  if (headAscii4 === '%PDF' || buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    throw new PortfolioImageError('UNSUPPORTED_FORMAT', 'PDF documents are not valid property images.');
  }
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<head') ||
    headText.startsWith('<body') ||
    headText.startsWith('<script') ||
    headText.startsWith('<!doctype svg')
  ) {
    throw new PortfolioImageError(
      'UNSUPPORTED_FORMAT',
      'SVG, XML, and HTML payloads are strictly rejected by the portfolio image pipeline.'
    );
  }

  if (validateBinarySignature(buffer, 'image/jpeg').valid) {
    return 'jpeg';
  }
  if (validateBinarySignature(buffer, 'image/png').valid) {
    return 'png';
  }
  if (validateBinarySignature(buffer, 'image/webp').valid) {
    return 'webp';
  }
  if (validateBinarySignature(buffer, 'image/avif').valid) {
    if (!isSharpAvifDecodeSupported()) {
      throw new PortfolioImageError(
        'UNSUPPORTED_FORMAT',
        'AVIF images are not supported by the installed Sharp/libvips stack.'
      );
    }
    return 'avif';
  }

  throw new PortfolioImageError(
    'UNSUPPORTED_FORMAT',
    'Unrecognized or unsupported image format. Only JPEG, PNG, WebP, and AVIF are accepted.'
  );
}

export interface ProcessPortfolioImageInput {
  readonly rawBuffer: Buffer;
  readonly slotRole: PortfolioImageSlotRole;
  readonly format?: PortfolioPdfLayoutFormat;
  readonly alt: string | null;
  readonly caption: string | null;
  readonly category: string | null;
  readonly sourceMediaId: string | null;
  readonly processingTimeoutMs?: number;
  readonly maxSingleOutputBytes?: number;
}

export interface ProcessedPortfolioImageResult {
  readonly image: ResolvedPdfImage;
  readonly inputFormat: SupportedPdfInputImageFormat;
  readonly inputWidth: number;
  readonly inputHeight: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly usedRetryQuality: boolean;
}

function withProcessingTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new PortfolioImageError(
            'PROCESSING_TIMEOUT',
            `Sharp image processing exceeded timeout budget (${timeoutMs} ms).`
          )
        );
      }, timeoutMs);
    }),
  ]);
}

async function encodeBaselineJpeg(
  rawBuffer: Buffer,
  maxWidth: number,
  maxHeight: number,
  quality: number
): Promise<{ data: Buffer; info: OutputInfo }> {
  return await sharp(rawBuffer, {
    failOn: 'error',
    limitInputPixels: MAX_INPUT_IMAGE_PIXELS,
    sequentialRead: true,
  })
    .rotate() // Apply EXIF orientation physically and strip orientation tag
    .resize({
      width: maxWidth,
      height: maxHeight,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .flatten({ background: '#FFFFFF' }) // Flatten alpha transparency cleanly against white
    .toColorspace('srgb')
    // Deliberately omit `.withMetadata()` so EXIF, GPS, IPTC, and XMP are stripped completely
    .jpeg({
      quality,
      progressive: false, // Standard baseline JPEG for deterministic react-pdf embedding
      optimiseCoding: true,
    })
    .toBuffer({ resolveWithObject: true });
}

interface FastHeaderMetadata {
  readonly width: number;
  readonly height: number;
}

/**
 * Synchronously extracts raster pixel dimensions from JPEG SOF, PNG IHDR, and WebP
 * VP8/VP8L/VP8X headers without spawning a separate `sharp().metadata()` libuv pass.
 * Returns null if the header layout is unusual or AVIF (where container/compression check needs libheif).
 */
function tryParseRasterHeaderDimensions(
  buffer: Buffer,
  format: SupportedPdfInputImageFormat
): FastHeaderMetadata | null {
  if (format === 'png') {
    if (
      buffer.byteLength >= 24 &&
      buffer.subarray(12, 16).toString('ascii') === 'IHDR'
    ) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }
    return null;
  }

  if (format === 'webp') {
    if (buffer.byteLength >= 30 && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
      const chunkId = buffer.subarray(12, 16).toString('ascii');
      if (
        chunkId === 'VP8 ' &&
        buffer[23] === 0x9d &&
        buffer[24] === 0x01 &&
        buffer[25] === 0x2a
      ) {
        const width = buffer.readUInt16LE(26) & 0x3fff;
        const height = buffer.readUInt16LE(28) & 0x3fff;
        if (width > 0 && height > 0) return { width, height };
      } else if (chunkId === 'VP8L' && buffer[20] === 0x2f) {
        const b0 = buffer[21];
        const b1 = buffer[22];
        const b2 = buffer[23];
        const b3 = buffer[24];
        const width = 1 + (((b1 & 0x3f) << 8) | b0);
        const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        if (width > 0 && height > 0) return { width, height };
      } else if (chunkId === 'VP8X' && buffer.byteLength >= 30) {
        const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
        const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
        if (width > 0 && height > 0) return { width, height };
      }
    }
    return null;
  }

  if (format === 'jpeg') {
    if (buffer.byteLength < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
      return null;
    }
    let offset = 2;
    while (offset + 4 <= buffer.byteLength) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < buffer.byteLength && buffer[offset] === 0xff) {
        offset++;
      }
      if (offset >= buffer.byteLength) break;
      const marker = buffer[offset];
      offset++;

      // Standalone markers without length field
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        continue;
      }
      // EOI / SOS — stop scanning before entropy-coded scan data
      if (marker === 0xd9 || marker === 0xda) {
        break;
      }
      if (offset + 2 > buffer.byteLength) break;
      const segLen = buffer.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buffer.byteLength) {
        break;
      }

      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7 && offset + 7 <= buffer.byteLength) {
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        if (width > 0 && height > 0) {
          return { width, height };
        }
        return null;
      }

      offset += segLen;
    }
  }

  return null;
}

/**
 * Validates and deterministically transforms a single raw raster image buffer into
 * a PDF-ready baseline JPEG `ResolvedPdfImage` (never returning unprocessed originals).
 */
export async function processPortfolioImageForPdf(
  input: ProcessPortfolioImageInput
): Promise<ProcessedPortfolioImageResult> {
  assertServerOnlyImagePipeline('PortfolioImageProcessor');
  ensureSharpConfiguredForPortfolioPdf();

  const { rawBuffer, slotRole } = input;
  const timeoutMs = input.processingTimeoutMs ?? IMAGE_PROCESSING_TIMEOUT_MS;
  const maxOutputBytes = input.maxSingleOutputBytes ?? MAX_SINGLE_OUTPUT_IMAGE_BYTES;

  if (!Buffer.isBuffer(rawBuffer) || rawBuffer.byteLength === 0) {
    throw new PortfolioImageError('INVALID_OR_CORRUPT_IMAGE', 'Input image buffer is empty.');
  }

  if (rawBuffer.byteLength > MAX_INPUT_IMAGE_BYTES) {
    throw new PortfolioImageError(
      'IMAGE_TOO_LARGE',
      `Input image (${rawBuffer.byteLength} bytes) exceeds 10 MB limit.`
    );
  }

  const detectedFormat = detectSupportedImageFormat(rawBuffer);

  const runProcessing = async (): Promise<ProcessedPortfolioImageResult> => {
    const fastDims = tryParseRasterHeaderDimensions(rawBuffer, detectedFormat);
    let rawWidth: number;
    let rawHeight: number;

    if (fastDims && detectedFormat !== 'avif') {
      rawWidth = fastDims.width;
      rawHeight = fastDims.height;
    } else {
      let meta: Metadata;
      try {
        meta = await sharp(rawBuffer, {
          failOn: 'error',
          limitInputPixels: MAX_INPUT_IMAGE_PIXELS,
          sequentialRead: true,
        }).metadata();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/pixel limit/i.test(msg)) {
          throw new PortfolioImageError(
            'PIXEL_LIMIT_EXCEEDED',
            `Input image exceeds maximum pixel limit (${MAX_INPUT_IMAGE_PIXELS} pixels).`
          );
        }
        throw new PortfolioImageError(
          'INVALID_OR_CORRUPT_IMAGE',
          `Failed to parse image metadata: ${msg.slice(0, 160)}`
        );
      }

      // Confirm Sharp's decoded format matches magic-byte signature
      if (detectedFormat === 'avif') {
        if (meta.format !== 'heif' || meta.compression !== 'av1') {
          throw new PortfolioImageError(
            'UNSUPPORTED_FORMAT',
            `Disguised or non-AV1 HEIF container rejected (format='${String(meta.format)}', compression='${String(meta.compression)}').`
          );
        }
      } else if (meta.format !== detectedFormat) {
        throw new PortfolioImageError(
          'UNSUPPORTED_FORMAT',
          `Image format mismatch (signature='${detectedFormat}', decoded='${String(meta.format)}').`
        );
      }

      rawWidth = meta.width ?? 0;
      rawHeight = meta.height ?? 0;
    }

    if (!Number.isInteger(rawWidth) || !Number.isInteger(rawHeight) || rawWidth <= 0 || rawHeight <= 0) {
      throw new PortfolioImageError('INVALID_OR_CORRUPT_IMAGE', 'Image dimensions are missing or invalid.');
    }

    if (
      rawWidth < MIN_INPUT_IMAGE_DIMENSION ||
      rawHeight < MIN_INPUT_IMAGE_DIMENSION ||
      rawWidth > MAX_INPUT_IMAGE_DIMENSION ||
      rawHeight > MAX_INPUT_IMAGE_DIMENSION
    ) {
      throw new PortfolioImageError(
        'DIMENSION_OUT_OF_BOUNDS',
        `Image dimensions (${rawWidth}x${rawHeight}) violate bounds (${MIN_INPUT_IMAGE_DIMENSION}..${MAX_INPUT_IMAGE_DIMENSION} px).`
      );
    }

    const totalPixels = rawWidth * rawHeight;
    if (totalPixels > MAX_INPUT_IMAGE_PIXELS) {
      throw new PortfolioImageError(
        'PIXEL_LIMIT_EXCEEDED',
        `Image pixel count (${totalPixels}) exceeds 40 MP limit (${MAX_INPUT_IMAGE_PIXELS}).`
      );
    }

    const aspectRatio = Math.max(rawWidth, rawHeight) / Math.min(rawWidth, rawHeight);
    if (aspectRatio > MAX_INPUT_ASPECT_RATIO) {
      throw new PortfolioImageError(
        'ASPECT_RATIO_EXCEEDED',
        `Image aspect ratio (${aspectRatio.toFixed(2)}:1) exceeds maximum 10:1 limit.`
      );
    }

    const targetFormat = input.format ?? 'DESKTOP_A4';
    const bounds = getDimensionBoundsForSlot(slotRole, targetFormat);
    const primaryQuality = getPrimaryJpegQualityForSlot(slotRole, targetFormat);

    let encoded: { data: Buffer; info: OutputInfo };
    let usedRetryQuality = false;

    try {
      encoded = await encodeBaselineJpeg(rawBuffer, bounds.maxWidth, bounds.maxHeight, primaryQuality);

      // Single controlled lower-quality retry if output exceeds 1.5 MB
      if (encoded.data.byteLength > maxOutputBytes) {
        usedRetryQuality = true;
        encoded = await encodeBaselineJpeg(rawBuffer, bounds.maxWidth, bounds.maxHeight, JPEG_RETRY_QUALITY);
      }
    } catch (err) {
      if (err instanceof PortfolioImageError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/pixel limit/i.test(msg)) {
        throw new PortfolioImageError(
          'PIXEL_LIMIT_EXCEEDED',
          `Input image exceeded pixel limit during decode (${MAX_INPUT_IMAGE_PIXELS}).`
        );
      }
      throw new PortfolioImageError(
        'INVALID_OR_CORRUPT_IMAGE',
        `Sharp failed to normalize image: ${msg.slice(0, 160)}`
      );
    }

    if (encoded.data.byteLength === 0) {
      throw new PortfolioImageError('INVALID_OR_CORRUPT_IMAGE', 'Processed JPEG output was empty.');
    }

    if (encoded.data.byteLength > maxOutputBytes) {
      throw new PortfolioImageError(
        'OUTPUT_TOO_LARGE',
        `Processed JPEG (${encoded.data.byteLength} bytes) still exceeds ${maxOutputBytes} byte single-image limit after retry.`
      );
    }

    // Verify processed JPEG binary signature & clean metadata
    const sigCheck = validateBinarySignature(encoded.data, 'image/jpeg');
    if (!sigCheck.valid) {
      throw new PortfolioImageError(
        'INVALID_OR_CORRUPT_IMAGE',
        'Processed output failed JPEG binary signature verification.'
      );
    }

    const outWidth = encoded.info.width;
    const outHeight = encoded.info.height;
    if (!outWidth || !outHeight || outWidth > bounds.maxWidth || outHeight > bounds.maxHeight) {
      throw new PortfolioImageError(
        'DIMENSION_OUT_OF_BOUNDS',
        `Processed JPEG dimensions (${outWidth}x${outHeight}) exceeded slot bounds (${bounds.maxWidth}x${bounds.maxHeight}).`
      );
    }

    const resolvedPdfImage: ResolvedPdfImage = {
      buffer: encoded.data,
      format: 'jpg',
      width: outWidth,
      height: outHeight,
      alt: input.alt,
      caption: input.caption,
      category: input.category,
      sourceMediaId: input.sourceMediaId,
    };

    return {
      image: resolvedPdfImage,
      inputFormat: detectedFormat,
      inputWidth: rawWidth,
      inputHeight: rawHeight,
      inputBytes: rawBuffer.byteLength,
      outputBytes: encoded.data.byteLength,
      usedRetryQuality,
    };
  };

  return await withProcessingTimeout(runProcessing(), timeoutMs);
}
