import crypto from 'node:crypto';
import { z } from 'zod';
import { isPreviewRuntime } from '@/src/db/client';
import { createBrochureDownloadToken } from '@/src/lib/brochureToken';
import { isTestIsolationActive } from '@/src/lib/testIsolationContext';
import { auditService } from '../../audit/auditService';
import {
  assertCleanFrozenSnapshot,
  type CuratedMediaItemDto,
  type FrozenPropertySnapshotDto,
  type PortfolioVersionSummaryDto,
  sanitizeVersionFailureReason,
  toPortfolioVersionSummaryDto,
} from '../dto/portfolioDto';
import {
  MAX_PORTFOLIO_ITEMS,
  PortfolioNotFoundError,
  PortfolioValidationError,
  type PortfolioComparisonMatrixRow,
  type PortfolioHeaderSnapshot,
  type PortfolioVersion,
  type PortfolioVersionItemSnapshot,
  type PropertyPortfolio,
} from '../entities/portfolioEntities';
import {
  PortfolioImagePipelineService,
  portfolioImagePipelineService,
  type PortfolioProjectFloorPlanCandidateInput,
  type PortfolioPropertyImageCandidateInput,
} from '../media/portfolioImagePipelineService';
import {
  DEFAULT_PRIVATE_CACHE_CONTROL,
  redactPrivateStorageSecrets,
  resolvePrivateStorageEnvPrefix,
} from '../../media/storage/privateStorageProvider';
import { loadPortfolioPdfBrandLogo } from '../pdf/portfolioPdfFonts';
import {
  createPortfolioPdfRenderer,
  resolvePortfolioPdfBinaryValidation,
  validatePortfolioPdfBinary,
} from '../pdf/portfolioPdfRenderer';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
  TEMPLATE_VERSION,
  type PortfolioPdfLayoutFormat,
  type PortfolioPdfRenderItem,
  type PortfolioPdfRenderModel,
  type PortfolioPdfRenderResult,
  type PortfolioPdfRenderer,
  type ResolvedPdfImage,
} from '../pdf/portfolioPdfTypes';
import {
  portfolioRepository,
  type PortfolioRepository,
} from '../repositories/portfolioRepository';
import {
  buildPortfolioPdfContentDisposition,
  buildSafePortfolioPdfDownloadFilename,
  parsePortfolioPdfObjectKey,
} from '../storage/portfolioPdfObjectKey';
import {
  PORTFOLIO_PDF_CACHE_CONTROL,
  PORTFOLIO_PDF_CONTENT_TYPE,
  PortfolioPdfStorageService,
  portfolioPdfStorageService,
  type UploadedPortfolioPdfMetadata,
} from '../storage/portfolioPdfStorageService';
import {
  isPortfolioUuid,
  preparePortfolioVersionSchema,
} from '../validation/portfolioValidation';
import {
  assertPortfolioOwnershipAccess,
  type PortfolioActorContext,
} from './portfolioAccessControl';
import { resolveStaffDisplayNameMap } from './portfolioStaffResolver';
import {
  PortfolioVersionLifecycleService,
  portfolioVersionLifecycleService,
} from './portfolioVersionLifecycleService';

export const MAX_CONCURRENT_PDF_RENDERS = 2 as const;
export const DEFAULT_PDF_RENDER_TIMEOUT_MS = 45_000 as const;
export const MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES = 35 * 1024 * 1024; // 35 MB hard safety cap

import {
  classifyPortfolioPdfRenderFailure,
  extractPortfolioPdfInternalErrorSummary,
  PortfolioPdfDiagnosticError,
  PortfolioPdfOperationError,
  type PortfolioPdfDiagnosticCategory,
  type PortfolioPdfOperationErrorCode,
} from '../errors/portfolioPdfErrors';
export {
  classifyPortfolioPdfRenderFailure,
  PortfolioPdfDiagnosticError,
  PortfolioPdfOperationError,
  PortfolioPdfOperationErrorCode,
  type PortfolioPdfDiagnosticCategory,
};

export const PORTFOLIO_PDF_FORMAT_ALIASES: Readonly<Record<string, PortfolioPdfLayoutFormat>> = {
  desktop: 'DESKTOP_A4',
  desktop_a4: 'DESKTOP_A4',
  'desktop-a4': 'DESKTOP_A4',
  a4: 'DESKTOP_A4',
  mobile: 'MOBILE_9_16',
  mobile_9_16: 'MOBILE_9_16',
  'mobile-9-16': 'MOBILE_9_16',
  'mobile_9x16': 'MOBILE_9_16',
  'mobile-9x16': 'MOBILE_9_16',
  '9:16': 'MOBILE_9_16',
};

/**
 * Strictly parses an explicit PDF format string.
 * Rejects omitted, empty, or unknown values — never silently substitutes formats.
 */
export function parseExplicitPortfolioPdfFormat(raw: unknown): PortfolioPdfLayoutFormat {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new PortfolioPdfOperationError(
      'INVALID_PDF_FORMAT',
      'Explicit PDF format is required. Supported formats: "desktop" (DESKTOP_A4) or "mobile" (MOBILE_9_16).',
      400
    );
  }
  const normalized = raw.trim().toLowerCase();
  const mapped = PORTFOLIO_PDF_FORMAT_ALIASES[normalized];
  if (!mapped) {
    throw new PortfolioPdfOperationError(
      'INVALID_PDF_FORMAT',
      `Unsupported PDF format '${raw.trim().slice(0, 40)}'. Supported formats: "desktop" (DESKTOP_A4) or "mobile" (MOBILE_9_16).`,
      400
    );
  }
  return mapped;
}

/**
 * Parses an optional PDF format string (used on download query parameters).
 * Returns `null` when omitted, or throws `400 INVALID_PDF_FORMAT` if present and invalid.
 */
export function parseOptionalPortfolioPdfFormat(raw: unknown): PortfolioPdfLayoutFormat | null {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return null;
  }
  return parseExplicitPortfolioPdfFormat(raw);
}

/**
 * Resolves the canonical `PortfolioPdfLayoutFormat` recorded in a version's `templateVersion`.
 * Returns `null` when `templateVersion` is absent or the legacy format-agnostic Stage 1 value.
 */
export function resolveFormatFromTemplateVersion(
  templateVersion: string | null | undefined
): PortfolioPdfLayoutFormat | null {
  const normalized = (templateVersion || '').trim().toLowerCase();
  if (!normalized || normalized === TEMPLATE_VERSION) {
    return null;
  }
  if (
    normalized === PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4.toLowerCase() ||
    normalized.includes('desktop')
  ) {
    return 'DESKTOP_A4';
  }
  if (
    normalized === PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16.toLowerCase() ||
    normalized.includes('mobile')
  ) {
    return 'MOBILE_9_16';
  }
  return null;
}

export function formatToClientLabel(format: PortfolioPdfLayoutFormat): 'desktop' | 'mobile' {
  return format === 'MOBILE_9_16' ? 'mobile' : 'desktop';
}

export const generateExistingVersionPdfSchema = z
  .object({
    format: z.string().trim().min(1, 'PDF format is required ("desktop" or "mobile").'),
    includeFloorPlanPages: z.boolean().optional(),
  })
  .strict();

export const initiateAndGeneratePdfSchema = z
  .object({
    format: z.string().trim().min(1, 'PDF format is required ("desktop" or "mobile").'),
    includeFloorPlanPages: z.boolean().optional(),
    shareExpiryDays: preparePortfolioVersionSchema.shape.shareExpiryDays,
    brochureAccessExpiryDays: preparePortfolioVersionSchema.shape.brochureAccessExpiryDays,
  })
  .strict();

export interface GeneratePortfolioVersionPdfInput {
  readonly format: PortfolioPdfLayoutFormat | string;
  readonly includeFloorPlanPages?: boolean;
}

export interface InitiateAndGeneratePortfolioPdfInput {
  readonly format: PortfolioPdfLayoutFormat | string;
  readonly includeFloorPlanPages?: boolean;
  readonly shareExpiryDays?: number;
  readonly brochureAccessExpiryDays?: number;
}

/**
 * Safe client-facing generation API response.
 * Deliberately excludes private storage object keys, R2 endpoints, credentials,
 * and public/signed storage URLs.
 */
export interface PortfolioPdfGenerationResultDto {
  readonly version: PortfolioVersionSummaryDto;
  readonly format: PortfolioPdfLayoutFormat;
  readonly formatLabel: 'desktop' | 'mobile';
  readonly includeFloorPlanPages: boolean;
  readonly pdfFilename: string;
  readonly pdfFileSizeBytes: number;
  readonly pdfPageCount: number;
  readonly pdfChecksumSha256: string;
  readonly templateVersion: string;
  readonly generatorVersion: string;
  readonly idempotent: boolean;
  readonly renderDurationMs: number | null;
  readonly downloadPath: string;
}

export interface PortfolioPdfDownloadStreamResult {
  readonly stream: ReadableStream<Uint8Array>;
  readonly contentType: typeof PORTFOLIO_PDF_CONTENT_TYPE;
  readonly contentLength: number;
  readonly contentDisposition: string;
  readonly cacheControl: typeof PORTFOLIO_PDF_CACHE_CONTROL;
  readonly filename: string;
  readonly format: PortfolioPdfLayoutFormat | null;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly checksumSha256: string;
}

/**
 * Bounded FIFO concurrency gate for server-side `@react-pdf/renderer` execution.
 * Prevents unbounded simultaneous PDF renders from exhausting container RAM.
 */
export class BoundedPdfRenderLimiter {
  private readonly maxConcurrent: number;
  private activeCount = 0;
  private peakActiveCount = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(maxConcurrent: number = MAX_CONCURRENT_PDF_RENDERS) {
    this.maxConcurrent = Math.max(1, Math.min(4, Math.floor(maxConcurrent)));
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public getPeakActiveCount(): number {
    return this.peakActiveCount;
  }

  public async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeCount >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    this.activeCount++;
    if (this.activeCount > this.peakActiveCount) {
      this.peakActiveCount = this.activeCount;
    }
    try {
      return await task();
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}

interface InFlightGenerationEntry {
  readonly portfolioId: string;
  readonly versionId: string;
  readonly format: PortfolioPdfLayoutFormat;
  readonly startedAt: Date;
}

const globalForPdfGen = globalThis as unknown as {
  __gh_pdf_render_limiter?: BoundedPdfRenderLimiter;
  __gh_pdf_inflight_versions?: Map<string, InFlightGenerationEntry>;
};

function getGlobalRenderLimiter(): BoundedPdfRenderLimiter {
  if (!globalForPdfGen.__gh_pdf_render_limiter) {
    globalForPdfGen.__gh_pdf_render_limiter = new BoundedPdfRenderLimiter(MAX_CONCURRENT_PDF_RENDERS);
  }
  return globalForPdfGen.__gh_pdf_render_limiter;
}

function getGlobalInFlightVersions(): Map<string, InFlightGenerationEntry> {
  if (!globalForPdfGen.__gh_pdf_inflight_versions) {
    globalForPdfGen.__gh_pdf_inflight_versions = new Map();
  }
  return globalForPdfGen.__gh_pdf_inflight_versions;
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
    // Lock already released
  }
}

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;
const VERIFIED_PDF_STREAM_CHUNK_BYTES = 64 * 1024; // 64 KB response flush slices

function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_REGEX.test(value.trim());
}

/**
 * Reads the complete private PDF object into a strictly bounded buffer BEFORE
 * any HTTP 200 headers are emitted, enforcing:
 *  1. Hard byte cap (`MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES`) and `expectedByteLength` before buffering each chunk
 *  2. Exact byte length match at EOF (detects truncation or unexpected trailing bytes)
 *  3. Structural `%PDF-` magic header check
 *  4. Constant-time SHA-256 verification against persisted `portfolio_versions.pdf_checksum_sha256`
 *
 * Guarantees corrupted, truncated, or oversized objects fail with HTTP 502 before any PDF byte is sent.
 */
async function readAndVerifyPrivatePdfBuffer(
  upstreamStream: ReadableStream<Uint8Array>,
  expectedByteLength: number,
  expectedSha256: string,
  maxBytes: number = MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES
): Promise<Buffer> {
  if (
    !Number.isInteger(expectedByteLength) ||
    expectedByteLength <= 0 ||
    expectedByteLength > maxBytes
  ) {
    await upstreamStream.cancel().catch(() => undefined);
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Stored portfolio PDF metadata size is invalid or exceeds maximum permitted download size.',
      502
    );
  }

  if (!isValidSha256Hex(expectedSha256)) {
    await upstreamStream.cancel().catch(() => undefined);
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Persisted portfolio PDF checksum metadata is missing or malformed.',
      502
    );
  }

  const effectiveMaxBytes = Math.min(maxBytes, expectedByteLength);
  const reader = upstreamStream.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const hash = crypto.createHash('sha256');

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (totalBytes + value.byteLength > effectiveMaxBytes) {
        chunks.length = 0;
        await reader.cancel().catch(() => undefined);
        throw new PortfolioPdfOperationError(
          'STORED_PDF_CORRUPTED',
          'Stored portfolio PDF exceeded expected size bounds and failed integrity verification.',
          502
        );
      }

      const chunkBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      hash.update(chunkBuf);
      chunks.push(chunkBuf);
      totalBytes += chunkBuf.byteLength;
    }
  } catch (err) {
    chunks.length = 0;
    await reader.cancel().catch(() => undefined);
    if (err instanceof PortfolioPdfOperationError) throw err;
    throw new PortfolioPdfOperationError(
      'STORAGE_READ_FAILED',
      'Failed to read portfolio PDF from private storage.',
      502
    );
  } finally {
    releaseReaderLockSafely(reader);
  }

  if (totalBytes < 5) {
    chunks.length = 0;
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Stored portfolio PDF is empty or truncated and failed integrity verification.',
      502
    );
  }

  if (totalBytes !== expectedByteLength) {
    chunks.length = 0;
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Stored portfolio PDF byte size does not match persisted version metadata.',
      502
    );
  }

  const verifiedBuffer = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, totalBytes);
  chunks.length = 0;

  if (verifiedBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Stored portfolio PDF binary failed structural PDF validation.',
      502
    );
  }

  const actualSha256 = hash.digest('hex');
  if (!constantTimeHexEqual(actualSha256, expectedSha256)) {
    throw new PortfolioPdfOperationError(
      'STORED_PDF_CORRUPTED',
      'Stored portfolio PDF SHA-256 checksum does not match persisted version metadata.',
      502
    );
  }

  return verifiedBuffer;
}

/**
 * Wraps an already-verified PDF Buffer into a chunked Web ReadableStream so audit logging
 * truthfully distinguishes complete verified server-side response flush (`success: true`)
 * from client-cancelled / interrupted streams (`success: false`).
 */
function createAuditedVerifiedPdfStream(
  verifiedBuffer: Buffer,
  callbacks: {
    onCompleteDelivery: (bytesFlushed: number) => Promise<void>;
    onCancelledDelivery: (bytesFlushed: number) => Promise<void>;
  }
): ReadableStream<Uint8Array> {
  let offset = 0;
  let finalized = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (finalized) return;

      if (offset >= verifiedBuffer.byteLength) {
        finalized = true;
        await callbacks.onCompleteDelivery(offset).catch(() => undefined);
        controller.close();
        return;
      }

      const end = Math.min(offset + VERIFIED_PDF_STREAM_CHUNK_BYTES, verifiedBuffer.byteLength);
      const slice = verifiedBuffer.subarray(offset, end);
      offset = end;
      controller.enqueue(new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength));
    },
    async cancel() {
      if (finalized) return;
      finalized = true;
      await callbacks.onCancelledDelivery(offset).catch(() => undefined);
    },
  });
}

async function runWithTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
  onTimeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new PortfolioPdfOperationError('PDF_RENDER_TIMEOUT', onTimeoutMessage, 504));
    }, timeoutMs);
  });

  try {
    return await Promise.race([task, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function validateFrozenHeaderSnapshot(
  rawHeader: unknown,
  portfolio: PropertyPortfolio
): PortfolioHeaderSnapshot {
  if (!rawHeader || typeof rawHeader !== 'object' || Array.isArray(rawHeader)) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      'Frozen portfolio header snapshot is missing or malformed.',
      422
    );
  }

  try {
    assertCleanFrozenSnapshot(rawHeader, 'portfolioHeaderSnapshot');
  } catch (err) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      err instanceof Error ? err.message : 'Frozen header snapshot failed privacy validation.',
      422
    );
  }

  const header = rawHeader as PortfolioHeaderSnapshot;
  if (!header.portfolioCode || !header.title || !header.clientName) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      'Frozen portfolio header snapshot is missing required title, portfolioCode, or clientName.',
      422
    );
  }
  if (header.portfolioId && header.portfolioId !== portfolio.id) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      'Frozen portfolio header snapshot portfolioId does not match the requested portfolio.',
      422
    );
  }
  return header;
}

function validateFrozenVersionItems(
  items: readonly PortfolioVersionItemSnapshot[]
): PortfolioVersionItemSnapshot[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      'Frozen portfolio version contains no property snapshots to render.',
      422
    );
  }
  if (items.length > MAX_PORTFOLIO_ITEMS) {
    throw new PortfolioPdfOperationError(
      'SNAPSHOT_INVALID',
      `Frozen portfolio version exceeds the maximum supported ${MAX_PORTFOLIO_ITEMS} properties.`,
      422
    );
  }

  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const item of ordered) {
    if (!item.snapshotData || typeof item.snapshotData !== 'object' || Array.isArray(item.snapshotData)) {
      throw new PortfolioPdfOperationError(
        'SNAPSHOT_INVALID',
        `Frozen snapshot data is missing for version item '${item.id}'.`,
        422
      );
    }
    try {
      assertCleanFrozenSnapshot(item.snapshotData, `versionItemSnapshot.${item.sortOrder}`);
    } catch (err) {
      throw new PortfolioPdfOperationError(
        'SNAPSHOT_INVALID',
        err instanceof Error ? err.message : 'Frozen property snapshot failed privacy validation.',
        422
      );
    }
    const snap = item.snapshotData as unknown as Partial<FrozenPropertySnapshotDto>;
    if (!snap.title || !snap.itemType) {
      throw new PortfolioPdfOperationError(
        'SNAPSHOT_INVALID',
        `Frozen snapshot for item '${item.id}' is missing required title or itemType.`,
        422
      );
    }
  }
  return ordered;
}

function buildDownloadPath(portfolioId: string, versionId: string): string {
  return `/api/admin/portfolios/${portfolioId}/versions/${versionId}/download`;
}

export interface PortfolioPdfGenerationServiceDeps {
  readonly repo?: PortfolioRepository;
  readonly lifecycleService?: PortfolioVersionLifecycleService;
  readonly imagePipeline?: PortfolioImagePipelineService;
  readonly pdfRenderer?: PortfolioPdfRenderer;
  readonly storageService?: PortfolioPdfStorageService;
  readonly brandLogoLoader?: () => ResolvedPdfImage | null;
  readonly renderLimiter?: BoundedPdfRenderLimiter;
  readonly renderTimeoutMs?: number;
  readonly inFlightMap?: Map<string, InFlightGenerationEntry>;
  /**
   * When true (default for production/preview), refuses non-`r2_private` storage providers
   * whenever running in Preview/Production outside an isolated test sandbox.
   */
  readonly enforcePrivateR2InPreview?: boolean;
}

/**
 * Central Stage 5 orchestration service for Portfolio PDF Generation & Secure Download.
 *
 * Strictly integrates:
 * - Stage 1 PDF Engine (`PortfolioPdfRenderer`, `validatePortfolioPdfBinary`, local OFL fonts & logo)
 * - Stage 2 Version Lifecycle (`PortfolioVersionLifecycleService`, frozen immutable snapshots)
 * - Stage 3 Image Pipeline & Private Storage (`PortfolioImagePipelineService`, `PortfolioPdfStorageService`)
 * - Stage 4 Dual-Format Editorial Templates (`DESKTOP_A4` and `MOBILE_9_16`)
 */
export class PortfolioPdfGenerationService {
  private readonly repo: PortfolioRepository;
  private readonly lifecycleService: PortfolioVersionLifecycleService;
  private readonly imagePipeline: PortfolioImagePipelineService;
  private readonly pdfRenderer: PortfolioPdfRenderer;
  private readonly storageService: PortfolioPdfStorageService;
  private readonly brandLogoLoader: () => ResolvedPdfImage | null;
  private readonly renderLimiter: BoundedPdfRenderLimiter;
  private readonly renderTimeoutMs: number;
  private readonly inFlightMap: Map<string, InFlightGenerationEntry>;
  private readonly enforcePrivateR2InPreview: boolean;

  constructor(deps: PortfolioPdfGenerationServiceDeps = {}) {
    this.repo = deps.repo ?? portfolioRepository;
    this.lifecycleService = deps.lifecycleService ?? portfolioVersionLifecycleService;
    this.imagePipeline = deps.imagePipeline ?? portfolioImagePipelineService;
    this.pdfRenderer = deps.pdfRenderer ?? createPortfolioPdfRenderer();
    this.storageService = deps.storageService ?? portfolioPdfStorageService;
    this.brandLogoLoader =
      deps.brandLogoLoader ??
      (() => {
        try {
          return loadPortfolioPdfBrandLogo();
        } catch (err) {
          console.warn(
            '[PortfolioPdfGenerationService] Brand logo unavailable; falling back to text wordmark:',
            {
              category: 'PDF_LOGO_ASSET_MISSING' as PortfolioPdfDiagnosticCategory,
              ...extractPortfolioPdfInternalErrorSummary(err),
            }
          );
          return null;
        }
      });
    this.renderLimiter = deps.renderLimiter ?? getGlobalRenderLimiter();
    this.renderTimeoutMs = Math.max(
      1_000,
      deps.renderTimeoutMs ?? DEFAULT_PDF_RENDER_TIMEOUT_MS
    );
    this.inFlightMap = deps.inFlightMap ?? getGlobalInFlightVersions();
    this.enforcePrivateR2InPreview = deps.enforcePrivateR2InPreview ?? true;
  }

  /**
   * Fails closed if Preview/Production runtime attempts to use non-R2 storage
   * outside isolated test sandboxes.
   */
  private assertSafeStorageRuntime(uploadedProvider?: string): void {
    if (!this.enforcePrivateR2InPreview || isTestIsolationActive()) {
      return;
    }
    const envPrefix = resolvePrivateStorageEnvPrefix();
    const previewOrProd = envPrefix === 'prod' || isPreviewRuntime();
    if (previewOrProd && uploadedProvider && uploadedProvider !== 'r2_private') {
      throw new PortfolioPdfOperationError(
        'PRIVATE_STORAGE_UNAVAILABLE',
        'Private Cloudflare R2 storage is mandatory in Preview and Production runtimes.',
        503
      );
    }
  }

  /**
   * Constructs an immutable `PortfolioPdfRenderModel` strictly from persisted
   * frozen snapshot rows (`PortfolioVersion` + `PortfolioVersionItemSnapshot[]`).
   * Never queries live builder items or live inventory pricing/details.
   */
  public async buildRenderModelFromFrozenVersion(
    portfolio: PropertyPortfolio,
    version: PortfolioVersion,
    versionItems: readonly PortfolioVersionItemSnapshot[],
    format: PortfolioPdfLayoutFormat
  ): Promise<PortfolioPdfRenderModel> {
    const header = validateFrozenHeaderSnapshot(version.portfolioHeaderSnapshot, portfolio);
    const orderedItems = validateFrozenVersionItems(versionItems);

    if (version.comparisonMatrixSnapshot !== null && version.comparisonMatrixSnapshot !== undefined) {
      if (!Array.isArray(version.comparisonMatrixSnapshot)) {
        throw new PortfolioPdfOperationError(
          'SNAPSHOT_INVALID',
          'Frozen comparison matrix snapshot must be an array or null.',
          422
        );
      }
      try {
        assertCleanFrozenSnapshot(version.comparisonMatrixSnapshot, 'comparisonMatrixSnapshot');
      } catch (err) {
        throw new PortfolioPdfOperationError(
          'SNAPSHOT_INVALID',
          err instanceof Error ? err.message : 'Frozen comparison matrix failed privacy validation.',
          422
        );
      }
    }

    // Prepare frozen curated property photos + optional floor-plan images concurrently
    const imageInputs: PortfolioPropertyImageCandidateInput[] = orderedItems.map((item) => {
      const snap = item.snapshotData as unknown as FrozenPropertySnapshotDto;
      const frozenMedia: CuratedMediaItemDto[] = Array.isArray(snap.media) ? snap.media : [];
      return {
        itemId: item.id,
        media: frozenMedia,
      };
    });

    const includeFloorPlanPages = Boolean(header.includeFloorPlanPages);
    const floorPlanInputs: PortfolioProjectFloorPlanCandidateInput[] = [];
    if (includeFloorPlanPages) {
      for (const item of orderedItems) {
        if (item.itemType !== 'PROJECT') continue;
        const snap = item.snapshotData as unknown as FrozenPropertySnapshotDto;
        const configs = Array.isArray(snap.projectConfigurations) ? snap.projectConfigurations : [];
        const configCandidates = configs
          .filter(
            (cfg) =>
              cfg &&
              typeof cfg.id === 'string' &&
              Array.isArray(cfg.floorPlans) &&
              cfg.floorPlans.length > 0
          )
          .map((cfg) => ({
            configId: cfg.id,
            floorPlans: cfg.floorPlans!,
          }));
        if (configCandidates.length > 0) {
          floorPlanInputs.push({
            itemId: item.id,
            configurations: configCandidates,
          });
        }
      }
    }

    const sharedQueues =
      typeof this.imagePipeline.createSharedQueues === 'function'
        ? this.imagePipeline.createSharedQueues()
        : undefined;

    const [preparedImages, preparedFloorPlans] = await Promise.all([
      this.imagePipeline.preparePortfolioImages(imageInputs, {
        format,
        ...(sharedQueues ? { sharedQueues } : {}),
      }),
      includeFloorPlanPages &&
      floorPlanInputs.length > 0 &&
      typeof this.imagePipeline.prepareFloorPlanImages === 'function'
        ? this.imagePipeline.prepareFloorPlanImages(floorPlanInputs, {
            format,
            ...(sharedQueues ? { sharedQueues } : {}),
          })
        : Promise.resolve(null),
    ]);

    const preparedFloorPlanByItemId: ReadonlyMap<
      string,
      Readonly<Record<string, readonly ResolvedPdfImage[]>>
    > = preparedFloorPlans ? preparedFloorPlans.byItemId : new Map();

    const brandLogo = this.brandLogoLoader();

    // Resolve safe absolute application origin for signed expiring brochure links (never exposes raw R2 URLs)
    const resolveAppBaseUrl = (): string => {
      const candidates = [
        process.env.NEXT_PUBLIC_APP_URL,
        process.env.APP_URL,
        process.env.NEXT_PUBLIC_SITE_URL,
        'https://www.greathomes.co.in',
      ];
      for (const raw of candidates) {
        if (!raw || typeof raw !== 'string') continue;
        const trimmed = raw.trim().replace(/\/+$/, '');
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return `${parsed.protocol}//${parsed.host}`;
          }
        } catch {
          // try next candidate
        }
      }
      return 'https://www.greathomes.co.in';
    };

    const appBaseUrl = resolveAppBaseUrl();
    const brochureExpiryDays = Math.max(1, Math.min(90, Number(version.brochureAccessExpiryDays) || 7));
    const brochureTtlSeconds = brochureExpiryDays * 86_400;

    const renderItems: PortfolioPdfRenderItem[] = [];
    for (const item of orderedItems) {
      const snap = item.snapshotData as unknown as FrozenPropertySnapshotDto;
      const propertyImages = preparedImages.byItemId.get(item.id)?.images ?? [];

      let brochureDownloadUrl: string | null = null;
      if (
        item.itemType === 'PROJECT' &&
        (item.includeBrochureLink || snap.includeBrochureLink) &&
        snap.brochureAvailable &&
        typeof snap.brochureMediaId === 'string' &&
        snap.brochureMediaId.trim().length > 0
      ) {
        try {
          const token = createBrochureDownloadToken(
            {
              projectId: snap.sourceId,
              brochureId: snap.brochureMediaId.trim(),
              portfolioId: portfolio.id,
              versionId: version.id,
            },
            brochureTtlSeconds
          );
          brochureDownloadUrl = `${appBaseUrl}/api/projects/${encodeURIComponent(
            snap.sourceId
          )}/brochure/download?token=${encodeURIComponent(token)}&download=1`;
        } catch {
          brochureDownloadUrl = null;
        }
      }

      const floorPlanImagesByConfigId =
        includeFloorPlanPages && item.itemType === 'PROJECT'
          ? preparedFloorPlanByItemId.get(item.id)
          : undefined;

      renderItems.push({
        itemId: item.id,
        portfolioItemId: item.portfolioItemId ?? null,
        itemType: item.itemType,
        sortOrder: item.sortOrder,
        advisorRecommended: item.advisorRecommended,
        recommendationTier: item.recommendationTier ?? (item.advisorRecommended ? 'BEST_MATCH' : null),
        advisorNotes: item.advisorNotes,
        includeBrochureLink: item.includeBrochureLink,
        brochureDownloadUrl,
        displayedPriceLabel: item.displayedPriceLabel,
        displayedPriceAmount: item.displayedPriceAmount,
        isPriceOverride: item.isPriceOverride,
        priceOverrideNote: item.priceOverrideNote,
        canonicalPublicUrl: item.canonicalPublicUrl,
        snapshotData: snap,
        images: propertyImages,
        ...(floorPlanImagesByConfigId ? { floorPlanImagesByConfigId } : {}),
      });
    }

    const comparisonMatrix: readonly PortfolioComparisonMatrixRow[] = Array.isArray(
      version.comparisonMatrixSnapshot
    )
      ? version.comparisonMatrixSnapshot
      : [];

    return {
      portfolioId: portfolio.id,
      portfolioCode: header.portfolioCode,
      versionId: version.id,
      versionNumber: version.versionNumber,
      generatedAtIso: header.generatedAtIso || version.generatedAt.toISOString(),
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS[format],
      generatorVersion: this.pdfRenderer.generatorVersion || GENERATOR_VERSION,
      format,
      includeFloorPlanPages,
      header,
      showComparisonMatrix: Boolean(header.showComparisonMatrix) && comparisonMatrix.length > 0,
      comparisonMatrix,
      items: renderItems,
      brandLogo,
    };
  }

  /**
   * Freezes a new immutable portfolio version in `GENERATING` state and immediately
   * executes the complete Stage 5 PDF rendering, validation, private R2 upload,
   * SHA-256 verification, and `READY` / `FAILED` lifecycle transition pipeline.
   */
  public async initiateAndGeneratePortfolioPdf(
    portfolioId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioPdfGenerationResultDto> {
    if (!isPortfolioUuid(portfolioId)) {
      throw new PortfolioValidationError('Invalid portfolio ID format.');
    }

    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
      throw new PortfolioValidationError('PDF generation request body must be a JSON object.');
    }

    const format = parseExplicitPortfolioPdfFormat((rawInput as Record<string, unknown>).format);

    const parsedBody = initiateAndGeneratePdfSchema.safeParse(rawInput);
    if (!parsedBody.success) {
      throw new PortfolioValidationError(
        parsedBody.error.issues[0]?.message || 'Invalid PDF generation request body.'
      );
    }

    const targetTemplateVersion = PORTFOLIO_PDF_TEMPLATE_VERSIONS[format];
    const includeFloorPlanPages = Boolean(parsedBody.data.includeFloorPlanPages);

    // Step 1-4: Authenticate (caller), authorize ownership, freeze immutable snapshot in GENERATING
    const initiated = await this.lifecycleService.initiateVersionGeneration(
      portfolioId,
      {
        shareExpiryDays: parsedBody.data.shareExpiryDays,
        brochureAccessExpiryDays: parsedBody.data.brochureAccessExpiryDays,
        includeFloorPlanPages,
        templateVersion: targetTemplateVersion,
        generatorVersion: this.pdfRenderer.generatorVersion || GENERATOR_VERSION,
      },
      actor,
      req
    );

    // Execute generation on the newly created frozen GENERATING version
    return await this.executeGenerationForOwnedGeneratingVersion(
      portfolioId,
      initiated.id,
      format,
      actor,
      req
    );
  }

  /**
   * Generates a PDF for an already persisted frozen portfolio version (`versionId`).
   *
   * - If the version is `GENERATING` and not currently being executed, renders from
   *   its frozen snapshot, uploads to private storage, verifies SHA-256, and marks `READY`.
   * - If the version is already `READY` with a verified PDF in the matching format,
   *   returns an idempotent `200` response without re-rendering or overwriting storage.
   * - Rejects `READY` format mismatches, `FAILED`/`SUPERSEDED` terminal versions, and
   *   concurrent duplicate generation attempts cleanly with `409 Conflict`.
   */
  public async generatePdfForExistingVersion(
    portfolioId: string,
    versionId: string,
    rawInput: unknown,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioPdfGenerationResultDto> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }

    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
      throw new PortfolioValidationError('PDF generation request body must be a JSON object.');
    }

    const format = parseExplicitPortfolioPdfFormat((rawInput as Record<string, unknown>).format);

    const parsedBody = generateExistingVersionPdfSchema.safeParse(rawInput);
    if (!parsedBody.success) {
      throw new PortfolioValidationError(
        parsedBody.error.issues[0]?.message || 'Invalid PDF generation request body.'
      );
    }

    // 1. Load portfolio & enforce ownership access
    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    // 2. Load persisted frozen version
    const found = await this.repo.findVersionById(portfolioId, versionId);
    if (!found) {
      throw new PortfolioNotFoundError(`Portfolio version '${versionId}' not found.`);
    }
    const { version } = found;

    const existingIncludeFloorPlanPages = Boolean(
      version.portfolioHeaderSnapshot?.includeFloorPlanPages
    );
    const requestedIncludeFloorPlanPages = parsedBody.data.includeFloorPlanPages;

    // 3. Handle idempotent READY version
    if (version.versionStatus === 'READY') {
      if (
        !version.pdfStorageKey ||
        !version.pdfChecksumSha256 ||
        !version.pdfFilename ||
        !version.pdfFileSizeBytes ||
        !version.pdfPageCount
      ) {
        throw new PortfolioPdfOperationError(
          'VERSION_NOT_ELIGIBLE_FOR_GENERATION',
          `Version v${version.versionNumber} is already marked READY without a stored PDF artifact. Initiate a new version generation instead.`,
          409,
          { versionId: version.id, versionStatus: version.versionStatus }
        );
      }

      const existingFormat = resolveFormatFromTemplateVersion(version.templateVersion);
      if (existingFormat && existingFormat !== format) {
        throw new PortfolioPdfOperationError(
          'PDF_FORMAT_MISMATCH',
          `Version v${version.versionNumber} is already READY in '${formatToClientLabel(existingFormat)}' format and is immutable. Generate a new version for '${formatToClientLabel(format)}' format.`,
          409,
          {
            versionId: version.id,
            existingFormat,
            requestedFormat: format,
          }
        );
      }

      if (
        requestedIncludeFloorPlanPages !== undefined &&
        requestedIncludeFloorPlanPages !== existingIncludeFloorPlanPages
      ) {
        throw new PortfolioPdfOperationError(
          'PDF_OPTIONS_MISMATCH',
          `Version v${version.versionNumber} is already READY with floor-plan pages ${existingIncludeFloorPlanPages ? 'included' : 'excluded'} and is immutable. Generate a new version to change PDF options.`,
          409,
          {
            versionId: version.id,
            existingIncludeFloorPlanPages,
            requestedIncludeFloorPlanPages,
          }
        );
      }

      let existsInStorage = false;
      try {
        existsInStorage = await this.storageService.portfolioPdfExists(version.pdfStorageKey);
      } catch {
        throw new PortfolioPdfOperationError(
          'STORAGE_READ_FAILED',
          'Unable to verify existing portfolio PDF in private storage.',
          502
        );
      }

      if (!existsInStorage) {
        throw new PortfolioPdfOperationError(
          'STORED_PDF_MISSING',
          `Version v${version.versionNumber} is marked READY, but its PDF artifact is missing from private storage.`,
          404,
          { versionId: version.id, versionNumber: version.versionNumber }
        );
      }

      const staffNames = await resolveStaffDisplayNameMap([version.generatedByStaffId]);
      const summary = toPortfolioVersionSummaryDto(version, {
        generatedByStaffName: version.generatedByStaffId
          ? staffNames.get(version.generatedByStaffId) ?? null
          : null,
      });

      return {
        version: summary,
        format: existingFormat ?? format,
        formatLabel: formatToClientLabel(existingFormat ?? format),
        includeFloorPlanPages: existingIncludeFloorPlanPages,
        pdfFilename: version.pdfFilename,
        pdfFileSizeBytes: version.pdfFileSizeBytes,
        pdfPageCount: version.pdfPageCount,
        pdfChecksumSha256: version.pdfChecksumSha256,
        templateVersion: version.templateVersion ?? PORTFOLIO_PDF_TEMPLATE_VERSIONS[format],
        generatorVersion: version.generatorVersion ?? GENERATOR_VERSION,
        idempotent: true,
        renderDurationMs: null,
        downloadPath: buildDownloadPath(portfolio.id, version.id),
      };
    }

    // 4. Reject terminal FAILED or SUPERSEDED versions
    if (version.versionStatus !== 'GENERATING') {
      throw new PortfolioPdfOperationError(
        'VERSION_NOT_ELIGIBLE_FOR_GENERATION',
        `Version v${version.versionNumber} is in '${version.versionStatus}' status and cannot be generated. Start a new version generation to retry.`,
        409,
        { versionId: version.id, versionStatus: version.versionStatus }
      );
    }

    // 5. Reject format conflict if GENERATING version was already locked to the opposite format
    const declaredFormat = resolveFormatFromTemplateVersion(version.templateVersion);
    if (declaredFormat && declaredFormat !== format) {
      throw new PortfolioPdfOperationError(
        'PDF_FORMAT_MISMATCH',
        `Version v${version.versionNumber} was initiated for '${formatToClientLabel(declaredFormat)}' format and cannot be rendered as '${formatToClientLabel(format)}'.`,
        409,
        {
          versionId: version.id,
          expectedFormat: declaredFormat,
          requestedFormat: format,
        }
      );
    }

    if (
      requestedIncludeFloorPlanPages !== undefined &&
      requestedIncludeFloorPlanPages !== existingIncludeFloorPlanPages
    ) {
      throw new PortfolioPdfOperationError(
        'PDF_OPTIONS_MISMATCH',
        `Version v${version.versionNumber} was frozen with floor-plan pages ${existingIncludeFloorPlanPages ? 'included' : 'excluded'} and cannot be rendered with conflicting options.`,
        409,
        {
          versionId: version.id,
          expectedIncludeFloorPlanPages: existingIncludeFloorPlanPages,
          requestedIncludeFloorPlanPages,
        }
      );
    }

    return await this.executeGenerationForOwnedGeneratingVersion(
      portfolioId,
      versionId,
      format,
      actor,
      req
    );
  }

  /**
   * Core synchronized execution pipeline for a `GENERATING` version.
   * Prevents duplicate concurrent runs, renders strictly from the frozen snapshot,
   * validates binary + checksum, uploads to private storage, verifies stored object,
   * transitions to `READY` only when every prerequisite passes, and transitions to
   * `FAILED` (with best-effort orphan cleanup) on any error.
   */
  private async executeGenerationForOwnedGeneratingVersion(
    portfolioId: string,
    versionId: string,
    format: PortfolioPdfLayoutFormat,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioPdfGenerationResultDto> {
    if (this.inFlightMap.has(versionId)) {
      const existing = this.inFlightMap.get(versionId)!;
      throw new PortfolioPdfOperationError(
        'VERSION_GENERATION_IN_PROGRESS',
        'PDF generation is already in progress for this portfolio version.',
        409,
        {
          portfolioId,
          versionId,
          format: existing.format,
          startedAt: existing.startedAt.toISOString(),
        }
      );
    }

    // Claim synchronous in-process lock BEFORE any await so simultaneous calls collide cleanly
    this.inFlightMap.set(versionId, {
      portfolioId,
      versionId,
      format,
      startedAt: new Date(),
    });
    this.lifecycleService.registerActiveOperation(portfolioId, versionId, `stage5-${format}`);

    let uploadedArtifact: UploadedPortfolioPdfMetadata | null = null;
    let renderBufferRef: Buffer | null = null;

    try {
      const portfolio = await this.repo.findPortfolioById(portfolioId);
      if (!portfolio) {
        throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
      }
      assertPortfolioOwnershipAccess(actor, portfolio);

      const found = await this.repo.findVersionById(portfolioId, versionId);
      if (!found) {
        throw new PortfolioNotFoundError(`Portfolio version '${versionId}' not found.`);
      }
      const { version, items } = found;

      if (version.versionStatus !== 'GENERATING') {
        throw new PortfolioPdfOperationError(
          'VERSION_NOT_ELIGIBLE_FOR_GENERATION',
          `Version v${version.versionNumber} is in '${version.versionStatus}' status and is no longer eligible for generation.`,
          409,
          { versionId: version.id, versionStatus: version.versionStatus }
        );
      }

      // Heartbeat before image preparation & rendering
      await this.lifecycleService.recordGenerationHeartbeat(portfolioId, versionId).catch(() => undefined);

      // Build immutable render model strictly from frozen snapshot
      const renderModel = await this.buildRenderModelFromFrozenVersion(
        portfolio,
        version,
        items,
        format
      );

      // Render PDF under global bounded concurrency + render timeout
      let renderResult: PortfolioPdfRenderResult;
      try {
        renderResult = await this.renderLimiter.run(async () => {
          return await runWithTimeout(
            this.pdfRenderer.render(renderModel, { format }),
            this.renderTimeoutMs,
            `PDF rendering exceeded the ${Math.round(this.renderTimeoutMs / 1000)}s timeout limit.`
          );
        });
      } catch (err) {
        const diagnosticCategory = classifyPortfolioPdfRenderFailure(err);
        const rawSummary = extractPortfolioPdfInternalErrorSummary(err);
        console.error('[PortfolioPdfGenerationService] PDF render failed:', {
          category: diagnosticCategory,
          portfolioId,
          versionId,
          versionNumber: version.versionNumber,
          format,
          itemCount: renderModel.items.length,
          includeFloorPlanPages: renderModel.includeFloorPlanPages,
          brandLogoLoaded: renderModel.brandLogo !== null,
          errorName: rawSummary.errorName,
          errorCode: rawSummary.errorCode,
          errorMessage: redactPrivateStorageSecrets(rawSummary.errorMessage),
          errorStack: rawSummary.errorStack
            ? redactPrivateStorageSecrets(rawSummary.errorStack)
            : null,
          cause: rawSummary.cause
            ? {
                errorName: rawSummary.cause.errorName,
                errorCode: rawSummary.cause.errorCode,
                errorMessage: redactPrivateStorageSecrets(rawSummary.cause.errorMessage),
                errorStack: rawSummary.cause.errorStack
                  ? redactPrivateStorageSecrets(rawSummary.cause.errorStack)
                  : null,
              }
            : null,
        });
        if (err instanceof PortfolioPdfOperationError) throw err;
        throw new PortfolioPdfOperationError(
          'PDF_RENDER_FAILED',
          'Failed to render portfolio PDF document from frozen snapshot.',
          500
        );
      }

      renderBufferRef = renderResult.buffer;

      // Single-pass authoritative binary check (reuses WeakMap validation from ReactPdfPortfolioRenderer)
      let binaryCheck;
      try {
        binaryCheck = resolvePortfolioPdfBinaryValidation(renderBufferRef);
        if (
          binaryCheck.byteLength <= 0 ||
          binaryCheck.byteLength !== renderResult.byteLength ||
          binaryCheck.pageCount < 1 ||
          !constantTimeHexEqual(binaryCheck.checksumSha256, renderResult.checksumSha256)
        ) {
          throw new Error('Rendered PDF metadata mismatch.');
        }
      } catch {
        throw new PortfolioPdfOperationError(
          'PDF_VALIDATION_FAILED',
          'Rendered PDF binary failed structural or checksum validation.',
          500
        );
      }

      await this.lifecycleService.recordGenerationHeartbeat(portfolioId, versionId).catch(() => undefined);

      // Upload exclusively via Stage 3 PortfolioPdfStorageService
      try {
        uploadedArtifact = await this.storageService.uploadPortfolioPdf({
          portfolioId: portfolio.id,
          versionId: version.id,
          versionNumber: version.versionNumber,
          portfolioCode: renderModel.portfolioCode,
          buffer: renderBufferRef,
          expectedChecksumSha256: binaryCheck.checksumSha256,
          templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS[format],
          generatorVersion: renderResult.generatorVersion || this.pdfRenderer.generatorVersion,
        });
      } catch (err) {
        if (err instanceof PortfolioPdfOperationError) throw err;
        throw new PortfolioPdfOperationError(
          'STORAGE_UPLOAD_FAILED',
          'Failed to upload generated portfolio PDF to private storage.',
          502
        );
      }

      // Release rendered PDF buffer immediately after upload completes
      renderBufferRef = null;

      // Verify Preview/Production storage runtime isolation (no silent local fallback)
      this.assertSafeStorageRuntime(uploadedArtifact.pdfStorageProvider);

      // Verify stored object key format & existence + SHA-256 in private storage BEFORE READY
      try {
        const parsedKey = parsePortfolioPdfObjectKey(uploadedArtifact.pdfStorageKey);
        if (
          parsedKey.portfolioId !== portfolio.id.toLowerCase() ||
          parsedKey.versionId !== version.id.toLowerCase() ||
          parsedKey.versionNumber !== version.versionNumber
        ) {
          throw new Error('Uploaded object key does not match portfolio version identifiers.');
        }

        const integrityCheck = await this.storageService.verifyUploadedPortfolioPdfIntegrity({
          storageKey: uploadedArtifact.pdfStorageKey,
          expectedByteLength: binaryCheck.byteLength,
          expectedChecksumSha256: binaryCheck.checksumSha256,
        });
        if (
          !integrityCheck.exists ||
          !integrityCheck.matches ||
          integrityCheck.byteLength !== binaryCheck.byteLength
        ) {
          throw new Error('Stored object checksum or byte length verification failed.');
        }
      } catch (err) {
        if (err instanceof PortfolioPdfOperationError) throw err;
        throw new PortfolioPdfOperationError(
          'STORED_PDF_VERIFICATION_FAILED',
          'Stored portfolio PDF failed post-upload integrity verification in private storage.',
          502
        );
      }

      // Transition GENERATING -> READY atomically (superseding prior READY version ONLY now)
      const readyVersion = await this.lifecycleService.completeVersionGeneration(
        portfolio.id,
        version.id,
        {
          pdfStorageProvider: uploadedArtifact.pdfStorageProvider,
          pdfStorageKey: uploadedArtifact.pdfStorageKey,
          pdfFilename: uploadedArtifact.pdfFilename,
          pdfFileSizeBytes: uploadedArtifact.pdfFileSizeBytes,
          pdfPageCount: uploadedArtifact.pdfPageCount,
          pdfChecksumSha256: uploadedArtifact.pdfChecksumSha256,
          templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS[format],
          generatorVersion: renderResult.generatorVersion || this.pdfRenderer.generatorVersion,
        },
        actor,
        req
      );

      // Clear uploadedArtifact marker since DB commit succeeded — object is now committed!
      const committedArtifact = uploadedArtifact;
      uploadedArtifact = null;

      return {
        version: readyVersion,
        format,
        formatLabel: formatToClientLabel(format),
        includeFloorPlanPages: Boolean(renderModel.includeFloorPlanPages),
        pdfFilename: committedArtifact.pdfFilename,
        pdfFileSizeBytes: committedArtifact.pdfFileSizeBytes,
        pdfPageCount: committedArtifact.pdfPageCount,
        pdfChecksumSha256: committedArtifact.pdfChecksumSha256,
        templateVersion: readyVersion.templateVersion ?? PORTFOLIO_PDF_TEMPLATE_VERSIONS[format],
        generatorVersion: readyVersion.generatorVersion ?? GENERATOR_VERSION,
        idempotent: false,
        renderDurationMs: renderResult.renderDurationMs,
        downloadPath: buildDownloadPath(portfolio.id, version.id),
      };
    } catch (err) {
      // If this exact attempt uploaded an object to storage, but verification or DB READY
      // transition failed, clean up ONLY that newly created orphan object.
      if (uploadedArtifact?.pdfStorageKey) {
        await this.storageService
          .deletePortfolioPdf(uploadedArtifact.pdfStorageKey)
          .catch(() => undefined);
      }

      // Record safe FAILED status on the GENERATING version (never touches prior READY versions)
      const safeFailureMsg = sanitizeVersionFailureReason(
        err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      );
      await this.lifecycleService
        .failVersionGeneration(portfolioId, versionId, safeFailureMsg, actor, req)
        .catch(() => undefined);

      throw err;
    } finally {
      renderBufferRef = null;
      this.lifecycleService.unregisterActiveOperation(versionId);
      this.inFlightMap.delete(versionId);
    }
  }

  /**
   * Authorizes and opens a verified private PDF stream for an authenticated requester.
   *
   * - Enforces staff ownership / role access via `assertPortfolioOwnershipAccess`.
   * - Requires `versionStatus === 'READY'` and complete storage metadata.
   * - Validates optional `?format=...` against the version's recorded format.
   * - Reads exclusively through `PortfolioPdfStorageService.readPortfolioPdfStream`.
   * - Verifies non-empty, bounded size, structural PDF integrity, and SHA-256 checksum
   *   before emitting HTTP 200 streaming headers so missing or corrupted files fail safely.
   * - Never returns public URLs, signed URLs, or private object keys.
   */
  public async openAuthorizedPdfDownload(
    portfolioId: string,
    versionId: string,
    options: { readonly format?: string | null } | undefined,
    actor: PortfolioActorContext,
    req?: Request
  ): Promise<PortfolioPdfDownloadStreamResult> {
    if (!isPortfolioUuid(portfolioId) || !isPortfolioUuid(versionId)) {
      throw new PortfolioValidationError('Invalid portfolio or version ID format.');
    }

    const requestedFormat = parseOptionalPortfolioPdfFormat(options?.format);

    // 1. Load portfolio & enforce ownership authorization
    const portfolio = await this.repo.findPortfolioById(portfolioId);
    if (!portfolio) {
      throw new PortfolioNotFoundError(`Portfolio '${portfolioId}' not found.`);
    }
    assertPortfolioOwnershipAccess(actor, portfolio);

    // 2. Load version scoped to this portfolio
    const found = await this.repo.findVersionById(portfolioId, versionId);
    if (!found) {
      throw new PortfolioNotFoundError(`Portfolio version '${versionId}' not found.`);
    }
    const { version } = found;

    // 3. Enforce READY status strictly
    if (version.versionStatus !== 'READY') {
      const statusDetail =
        version.versionStatus === 'GENERATING'
          ? 'PDF generation is still in progress for this version.'
          : version.versionStatus === 'FAILED'
            ? 'PDF generation failed for this version and cannot be downloaded.'
            : 'This portfolio version has been superseded and is no longer the active READY version.';

      throw new PortfolioPdfOperationError('PDF_NOT_READY', statusDetail, 409, {
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: version.versionStatus,
      });
    }

    // 4. Verify persisted storage metadata is complete
    if (
      !version.pdfStorageKey ||
      !version.pdfChecksumSha256 ||
      !version.pdfFileSizeBytes ||
      version.pdfFileSizeBytes <= 0
    ) {
      throw new PortfolioPdfOperationError(
        'PDF_NOT_READY',
        `Version v${version.versionNumber} does not have a completed PDF artifact available for download.`,
        409,
        {
          versionId: version.id,
          versionNumber: version.versionNumber,
        }
      );
    }

    // 5. Enforce format match when caller explicitly specifies a format
    const storedFormat = resolveFormatFromTemplateVersion(version.templateVersion);
    if (requestedFormat && storedFormat && requestedFormat !== storedFormat) {
      throw new PortfolioPdfOperationError(
        'PDF_FORMAT_MISMATCH',
        `Version v${version.versionNumber} was generated in '${formatToClientLabel(storedFormat)}' format, not '${formatToClientLabel(requestedFormat)}'.`,
        409,
        {
          versionId: version.id,
          storedFormat,
          requestedFormat,
        }
      );
    }

    // 6. Validate storage key structure & ownership binding before touching storage
    try {
      const parsedKey = parsePortfolioPdfObjectKey(version.pdfStorageKey);
      if (
        parsedKey.portfolioId !== portfolio.id.toLowerCase() ||
        parsedKey.versionId !== version.id.toLowerCase() ||
        parsedKey.versionNumber !== version.versionNumber
      ) {
        throw new Error('Stored key identifiers do not match version record.');
      }
    } catch {
      throw new PortfolioPdfOperationError(
        'STORED_PDF_CORRUPTED',
        'Persisted PDF storage reference failed integrity validation.',
        502
      );
    }

    const safeFilename =
      version.pdfFilename?.trim() ||
      buildSafePortfolioPdfDownloadFilename({
        portfolioCode: version.portfolioHeaderSnapshot?.portfolioCode ?? portfolio.portfolioCode,
        versionNumber: version.versionNumber,
      });
    const contentDisposition = buildPortfolioPdfContentDisposition(safeFilename);

    const recordDownloadAudit = async (params: {
      success: boolean;
      integrityVerified: boolean;
      deliverySemantics:
        | 'PRE_HEADER_REJECTED'
        | 'VERIFIED_RESPONSE_FLUSHED'
        | 'CLIENT_CANCELLED_OR_INTERRUPTED';
      bytesFlushed?: number;
      failureCode?: string;
      failureReason?: string;
    }): Promise<void> => {
      await auditService
        .record(
          req ?? null,
          { id: actor.staff.id, role: actor.role },
          {
            action: 'PORTFOLIO_VERSION_PDF_DOWNLOADED',
            resourceType: 'PORTFOLIO_VERSION',
            resourceId: version.id,
            resourceLabel: `${portfolio.portfolioCode} v${version.versionNumber}`,
            after: {
              portfolioId: portfolio.id,
              versionNumber: version.versionNumber,
              format: storedFormat,
              pdfFilename: safeFilename,
              pdfFileSizeBytes: version.pdfFileSizeBytes,
              integrityVerified: params.integrityVerified,
              deliverySemantics: params.deliverySemantics,
              ...(typeof params.bytesFlushed === 'number'
                ? { bytesFlushed: params.bytesFlushed }
                : {}),
              ...(params.failureCode ? { failureCode: params.failureCode } : {}),
              ...(params.failureReason ? { failureReason: params.failureReason } : {}),
            },
            success: params.success,
          }
        )
        .catch((err) => {
          console.error('[PortfolioPdfGenerationService] Download audit logging failed:', err);
        });
    };

    // 7. Enforce hard size cap & checksum metadata validity before touching storage
    if (version.pdfFileSizeBytes > MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES) {
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: 'STORED_PDF_CORRUPTED',
        failureReason: 'Stored portfolio PDF exceeds maximum permitted download size.',
      });
      throw new PortfolioPdfOperationError(
        'STORED_PDF_CORRUPTED',
        'Stored portfolio PDF exceeds maximum permitted download size.',
        502
      );
    }

    if (!isValidSha256Hex(version.pdfChecksumSha256)) {
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: 'STORED_PDF_CORRUPTED',
        failureReason: 'Persisted portfolio PDF checksum metadata is missing or malformed.',
      });
      throw new PortfolioPdfOperationError(
        'STORED_PDF_CORRUPTED',
        'Persisted portfolio PDF checksum metadata is missing or malformed.',
        502
      );
    }

    // 8. Open private stream exclusively through Stage 3 PortfolioPdfStorageService
    let streamResult;
    try {
      streamResult = await this.storageService.readPortfolioPdfStream(version.pdfStorageKey, {
        downloadFilename: safeFilename,
      });
    } catch (err) {
      const failureErr =
        err instanceof PortfolioPdfOperationError
          ? err
          : new PortfolioPdfOperationError(
              'STORAGE_READ_FAILED',
              'Failed to retrieve portfolio PDF from private storage.',
              502
            );
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: failureErr.code,
        failureReason: failureErr.message,
      });
      throw failureErr;
    }

    if (!streamResult) {
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: 'STORED_PDF_MISSING',
        failureReason: 'Stored PDF file could not be found in private storage.',
      });
      throw new PortfolioPdfOperationError(
        'STORED_PDF_MISSING',
        'The stored PDF file for this portfolio version could not be found in private storage.',
        404,
        {
          versionId: version.id,
          versionNumber: version.versionNumber,
        }
      );
    }

    if (
      typeof streamResult.contentLength === 'number' &&
      (streamResult.contentLength <= 0 ||
        streamResult.contentLength > MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES ||
        streamResult.contentLength !== version.pdfFileSizeBytes)
    ) {
      await streamResult.stream.cancel().catch(() => undefined);
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: 'STORED_PDF_CORRUPTED',
        failureReason: 'Stored portfolio PDF Content-Length does not match persisted metadata.',
      });
      throw new PortfolioPdfOperationError(
        'STORED_PDF_CORRUPTED',
        'Stored portfolio PDF length does not match persisted metadata.',
        502
      );
    }

    // 9. Option A — Strict pre-header bounded buffering & full cryptographic integrity verification:
    //    Verify exact byte length, `%PDF-` magic header, and constant-time SHA-256 against
    //    persisted `version.pdfChecksumSha256` BEFORE emitting HTTP 200 headers or any PDF bytes.
    let verifiedBuffer: Buffer;
    try {
      verifiedBuffer = await readAndVerifyPrivatePdfBuffer(
        streamResult.stream,
        version.pdfFileSizeBytes,
        version.pdfChecksumSha256,
        MAX_PORTFOLIO_PDF_DOWNLOAD_BYTES
      );
    } catch (err) {
      const failureErr =
        err instanceof PortfolioPdfOperationError
          ? err
          : new PortfolioPdfOperationError(
              'STORAGE_READ_FAILED',
              'Failed to verify portfolio PDF from private storage.',
              502
            );
      await recordDownloadAudit({
        success: false,
        integrityVerified: false,
        deliverySemantics: 'PRE_HEADER_REJECTED',
        failureCode: failureErr.code,
        failureReason: failureErr.message,
      });
      throw failureErr;
    }

    // 10. Prepare verified download stream with truthful delivery vs cancellation audit semantics.
    //     `success: true` is recorded ONLY once all verified bytes are flushed to the HTTP response
    //     stream (explicitly marked `VERIFIED_RESPONSE_FLUSHED`, distinct from client disk receipt).
    //     Cancelled / interrupted downloads are NEVER recorded as `success: true`.
    const outputStream = createAuditedVerifiedPdfStream(verifiedBuffer, {
      onCompleteDelivery: async (bytesFlushed) => {
        await recordDownloadAudit({
          success: true,
          integrityVerified: true,
          deliverySemantics: 'VERIFIED_RESPONSE_FLUSHED',
          bytesFlushed,
        });
      },
      onCancelledDelivery: async (bytesFlushed) => {
        await recordDownloadAudit({
          success: false,
          integrityVerified: true,
          deliverySemantics: 'CLIENT_CANCELLED_OR_INTERRUPTED',
          bytesFlushed,
          failureCode: 'DOWNLOAD_INTERRUPTED',
          failureReason: 'Client cancelled or interrupted download stream before full response flush.',
        });
      },
    });

    return {
      stream: outputStream,
      contentType: PORTFOLIO_PDF_CONTENT_TYPE,
      contentLength: verifiedBuffer.byteLength,
      contentDisposition,
      cacheControl: DEFAULT_PRIVATE_CACHE_CONTROL,
      filename: safeFilename,
      format: storedFormat,
      versionId: version.id,
      versionNumber: version.versionNumber,
      checksumSha256: version.pdfChecksumSha256,
    };
  }
}

export const portfolioPdfGenerationService = new PortfolioPdfGenerationService();
