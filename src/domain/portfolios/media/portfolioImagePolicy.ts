/**
 * Great Homes V2 — Phase 4, Stage 3
 * Portfolio PDF Image Pipeline Policy, Limits & Structured Diagnostics
 *
 * Centralizes all security, dimension, memory, concurrency, and timeout bounds
 * for preparing property photographs before `@react-pdf/renderer` embedding.
 */

import type { PortfolioPdfLayoutFormat } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';

export const MAX_PDF_PHOTOS_PER_PROPERTY = 5 as const;
export const MAX_PDF_PROPERTIES = 12 as const;
export const MAX_PDF_TOTAL_IMAGES = 60 as const; // 12 properties * 5 photos

export const MAX_PDF_FLOOR_PLANS_PER_PROJECT = 20 as const;
export const MAX_PDF_TOTAL_FLOOR_PLAN_IMAGES = 36 as const;
export const MAX_FLOOR_PLAN_SINGLE_OUTPUT_BYTES = 450 * 1024; // 450 KB per floor plan
export const MAX_FLOOR_PLAN_AGGREGATE_OUTPUT_BYTES = 12 * 1024 * 1024; // 12 MB aggregate cap for floor plans
export const FLOOR_PLAN_PIPELINE_TIMEOUT_MS = 20_000 as const;

export const HERO_IMAGE_MAX_WIDTH = 1400 as const;
export const HERO_IMAGE_MAX_HEIGHT = 933 as const;

export const GALLERY_IMAGE_MAX_WIDTH = 900 as const;
export const GALLERY_IMAGE_MAX_HEIGHT = 600 as const;

export const MOBILE_HERO_IMAGE_MAX_WIDTH = 900 as const;
export const MOBILE_HERO_IMAGE_MAX_HEIGHT = 600 as const;

export const MOBILE_GALLERY_IMAGE_MAX_WIDTH = 640 as const;
export const MOBILE_GALLERY_IMAGE_MAX_HEIGHT = 427 as const;

export const MOBILE_FLOOR_PLAN_IMAGE_MAX_WIDTH = 720 as const;
export const MOBILE_FLOOR_PLAN_IMAGE_MAX_HEIGHT = 720 as const;

export const DESKTOP_FLOOR_PLAN_IMAGE_MAX_WIDTH = GALLERY_IMAGE_MAX_WIDTH;
export const DESKTOP_FLOOR_PLAN_IMAGE_MAX_HEIGHT = GALLERY_IMAGE_MAX_HEIGHT;

export const MAX_INPUT_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_INPUT_IMAGE_PIXELS = 40_000_000; // 40 megapixels
export const MAX_INPUT_IMAGE_DIMENSION = 10_000; // 10,000 px max width or height
export const MIN_INPUT_IMAGE_DIMENSION = 64; // 64 px min width and height
export const MAX_INPUT_ASPECT_RATIO = 10; // 10:1 max aspect ratio

export const MAX_SINGLE_OUTPUT_IMAGE_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB (1,572,864 B)
export const MAX_AGGREGATE_OUTPUT_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB

export const JPEG_PRIMARY_QUALITY = 82 as const;
export const JPEG_MOBILE_PHOTO_QUALITY = 75 as const;
export const JPEG_MOBILE_FLOOR_PLAN_QUALITY = 76 as const;
export const JPEG_RETRY_QUALITY = 68 as const;

export const MAX_CONCURRENT_IMAGE_JOBS = 4 as const;
export const DEFAULT_IMAGE_FETCH_CONCURRENCY = 8 as const;
export const DEFAULT_IMAGE_SHARP_CONCURRENCY = 2 as const;
export const SHARP_CONCURRENCY = 2 as const;
export const SHARP_CACHE_MEMORY_MB = 32 as const;
export const SHARP_CACHE_ITEMS = 32 as const;

export const IMAGE_RETRIEVAL_TIMEOUT_MS = 8_000 as const;
export const IMAGE_PROCESSING_TIMEOUT_MS = 10_000 as const;
export const IMAGE_PIPELINE_TIMEOUT_MS = 35_000 as const;

export const ALLOWED_PDF_INPUT_IMAGE_FORMATS = ['jpeg', 'png', 'webp', 'avif'] as const;
export type SupportedPdfInputImageFormat = (typeof ALLOWED_PDF_INPUT_IMAGE_FORMATS)[number];

export type PortfolioImageSlotRole = 'hero' | 'gallery' | 'floor_plan';

export interface PortfolioImageDimensionBounds {
  readonly maxWidth: number;
  readonly maxHeight: number;
}

export function getPrimaryJpegQualityForSlot(
  slotRole: PortfolioImageSlotRole,
  format: PortfolioPdfLayoutFormat = 'DESKTOP_A4'
): number {
  if (format === 'MOBILE_9_16') {
    return slotRole === 'floor_plan' ? JPEG_MOBILE_FLOOR_PLAN_QUALITY : JPEG_MOBILE_PHOTO_QUALITY;
  }
  return JPEG_PRIMARY_QUALITY;
}

export function getDimensionBoundsForSlot(
  slotRole: PortfolioImageSlotRole,
  format: PortfolioPdfLayoutFormat = 'DESKTOP_A4'
): PortfolioImageDimensionBounds {
  if (format === 'MOBILE_9_16') {
    if (slotRole === 'hero') {
      return {
        maxWidth: MOBILE_HERO_IMAGE_MAX_WIDTH,
        maxHeight: MOBILE_HERO_IMAGE_MAX_HEIGHT,
      };
    }
    if (slotRole === 'floor_plan') {
      return {
        maxWidth: MOBILE_FLOOR_PLAN_IMAGE_MAX_WIDTH,
        maxHeight: MOBILE_FLOOR_PLAN_IMAGE_MAX_HEIGHT,
      };
    }
    return {
      maxWidth: MOBILE_GALLERY_IMAGE_MAX_WIDTH,
      maxHeight: MOBILE_GALLERY_IMAGE_MAX_HEIGHT,
    };
  }

  if (slotRole === 'hero') {
    return {
      maxWidth: HERO_IMAGE_MAX_WIDTH,
      maxHeight: HERO_IMAGE_MAX_HEIGHT,
    };
  }
  if (slotRole === 'floor_plan') {
    return {
      maxWidth: DESKTOP_FLOOR_PLAN_IMAGE_MAX_WIDTH,
      maxHeight: DESKTOP_FLOOR_PLAN_IMAGE_MAX_HEIGHT,
    };
  }
  return {
    maxWidth: GALLERY_IMAGE_MAX_WIDTH,
    maxHeight: GALLERY_IMAGE_MAX_HEIGHT,
  };
}

export type PortfolioImageErrorCode =
  | 'INVALID_SOURCE_URL'
  | 'UNAPPROVED_HOST'
  | 'INSECURE_PROTOCOL'
  | 'DISALLOWED_PORT'
  | 'IP_LITERAL_REJECTED'
  | 'PRIVATE_OR_RESERVED_IP'
  | 'DNS_RESOLUTION_FAILED'
  | 'REDIRECT_NOT_ALLOWED'
  | 'PATH_TRAVERSAL_REJECTED'
  | 'SYMLINK_REJECTED'
  | 'IMAGE_NOT_FOUND'
  | 'RETRIEVAL_TIMEOUT'
  | 'RETRIEVAL_FAILED'
  | 'IMAGE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'INVALID_OR_CORRUPT_IMAGE'
  | 'PIXEL_LIMIT_EXCEEDED'
  | 'DIMENSION_OUT_OF_BOUNDS'
  | 'ASPECT_RATIO_EXCEEDED'
  | 'PROCESSING_TIMEOUT'
  | 'OUTPUT_TOO_LARGE'
  | 'AGGREGATE_BUDGET_EXCEEDED'
  | 'PIPELINE_TIMEOUT'
  | 'TLS_VERIFICATION_FAILED';

export class PortfolioImageError extends Error {
  public readonly code: PortfolioImageErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(code: PortfolioImageErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'PortfolioImageError';
    this.code = code;
    this.details = details;
  }
}

export function redactImageUrlForDiagnostics(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '[EMPTY_URL]';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '[EMPTY_URL]';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    return trimmed.split('?')[0].slice(0, 140);
  }
  if (trimmed.startsWith('media/') || trimmed.startsWith('/media/')) {
    return trimmed.split('?')[0].slice(0, 140);
  }
  try {
    const parsed = new URL(trimmed);
    const safePath = parsed.pathname.slice(0, 100);
    return `${parsed.protocol}//${parsed.hostname}${safePath}`;
  } catch {
    return '[MALFORMED_URL]';
  }
}

export function assertServerOnlyImagePipeline(moduleName: string): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      `${moduleName} is server-only and must never be imported or executed in client components.`
    );
  }
}
