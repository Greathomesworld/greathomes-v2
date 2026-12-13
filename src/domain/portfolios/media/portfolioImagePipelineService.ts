import type {
  CuratedMediaItemDto,
  FrozenFloorPlanMediaDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import type {
  PortfolioPdfLayoutFormat,
  ResolvedPdfImage,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import {
  assertServerOnlyImagePipeline,
  DEFAULT_IMAGE_FETCH_CONCURRENCY,
  DEFAULT_IMAGE_SHARP_CONCURRENCY,
  FLOOR_PLAN_PIPELINE_TIMEOUT_MS,
  IMAGE_PIPELINE_TIMEOUT_MS,
  IMAGE_PROCESSING_TIMEOUT_MS,
  MAX_AGGREGATE_OUTPUT_IMAGE_BYTES,
  MAX_CONCURRENT_IMAGE_JOBS,
  MAX_FLOOR_PLAN_AGGREGATE_OUTPUT_BYTES,
  MAX_FLOOR_PLAN_SINGLE_OUTPUT_BYTES,
  MAX_PDF_FLOOR_PLANS_PER_PROJECT,
  MAX_PDF_PHOTOS_PER_PROPERTY,
  MAX_PDF_PROPERTIES,
  MAX_PDF_TOTAL_FLOOR_PLAN_IMAGES,
  MAX_PDF_TOTAL_IMAGES,
  MAX_SINGLE_OUTPUT_IMAGE_BYTES,
  PortfolioImageError,
  redactImageUrlForDiagnostics,
  type PortfolioImageErrorCode,
  type PortfolioImageSlotRole,
} from './portfolioImagePolicy';
import {
  ensureSharpConfiguredForPortfolioPdf,
  processPortfolioImageForPdf,
  type ProcessedPortfolioImageResult,
} from './portfolioImageProcessor';
import {
  resolvePortfolioImageSource,
  type PortfolioImageSourceResolverOptions,
  type ResolvedImageBytes,
} from './portfolioImageSourceResolver';
import {
  buildCatalogImageVariantCacheKey,
  getGlobalPortfolioImageVariantCache,
  type CachedCatalogImageVariantPayload,
  type PortfolioImageVariantCache,
} from './portfolioImageVariantCache';

export interface PortfolioPropertyImageCandidateInput {
  readonly itemId: string;
  readonly media: readonly CuratedMediaItemDto[];
}

export interface PortfolioImageSkipDiagnostic {
  readonly itemId: string;
  readonly mediaId: string | null;
  readonly candidateIndex: number;
  readonly slotRole: PortfolioImageSlotRole;
  readonly redactedUrl: string;
  readonly reasonCode: PortfolioImageErrorCode;
  readonly message: string;
}

export interface PreparedPropertyPdfImages {
  readonly itemId: string;
  readonly images: readonly ResolvedPdfImage[];
  readonly totalBytes: number;
  readonly attemptedCount: number;
  readonly skippedCount: number;
}

export interface PortfolioImagePipelineDiagnostics {
  readonly propertiesRequested: number;
  readonly propertiesProcessed: number;
  readonly totalCandidatesEvaluated: number;
  readonly totalImagesAccepted: number;
  readonly totalImagesSkipped: number;
  readonly totalOutputBytes: number;
  readonly peakConcurrentJobs: number;
  readonly peakConcurrentFetchJobs?: number;
  readonly peakConcurrentSharpJobs?: number;
  readonly pipelineTimedOut: boolean;
  readonly aggregateBudgetReached: boolean;
  readonly durationMs: number;
  readonly skipped: readonly PortfolioImageSkipDiagnostic[];
}

export interface PreparePortfolioImagesResult {
  readonly byItemId: ReadonlyMap<string, PreparedPropertyPdfImages>;
  readonly orderedProperties: readonly PreparedPropertyPdfImages[];
  readonly diagnostics: PortfolioImagePipelineDiagnostics;
}

export interface SharedPipelineStageQueues {
  readonly fetchQueue: BoundedImageJobQueue;
  readonly sharpQueue: BoundedImageJobQueue;
}

export interface PortfolioImagePipelineOptions {
  readonly format?: PortfolioPdfLayoutFormat;
  readonly maxPhotosPerProperty?: number;
  readonly maxProperties?: number;
  readonly maxTotalImages?: number;
  readonly maxConcurrentJobs?: number;
  readonly fetchConcurrency?: number;
  readonly sharpConcurrency?: number;
  readonly sharedQueues?: SharedPipelineStageQueues;
  readonly maxSingleOutputBytes?: number;
  readonly maxAggregateOutputBytes?: number;
  readonly processingTimeoutMs?: number;
  readonly pipelineTimeoutMs?: number;
  readonly sourceResolverOptions?: PortfolioImageSourceResolverOptions;
  /**
   * Optional overrides strictly for unit/concurrency testing.
   */
  readonly sourceResolverImpl?: (
    rawUrl: string,
    opts?: PortfolioImageSourceResolverOptions
  ) => Promise<ResolvedImageBytes>;
  readonly imageProcessorImpl?: typeof processPortfolioImageForPdf;
  readonly variantCache?: PortfolioImageVariantCache | null;
  readonly bypassVariantCache?: boolean;
}

export interface PortfolioFloorPlanConfigCandidateInput {
  readonly configId: string;
  readonly floorPlans: readonly FrozenFloorPlanMediaDto[];
}

export interface PortfolioProjectFloorPlanCandidateInput {
  readonly itemId: string;
  readonly configurations: readonly PortfolioFloorPlanConfigCandidateInput[];
}

export interface PrepareFloorPlanImagesOptions {
  readonly format?: PortfolioPdfLayoutFormat;
  readonly maxFloorPlansPerProject?: number;
  readonly maxTotalImages?: number;
  readonly maxConcurrentJobs?: number;
  readonly fetchConcurrency?: number;
  readonly sharpConcurrency?: number;
  readonly sharedQueues?: SharedPipelineStageQueues;
  readonly maxSingleOutputBytes?: number;
  readonly maxAggregateOutputBytes?: number;
  readonly processingTimeoutMs?: number;
  readonly pipelineTimeoutMs?: number;
  readonly sourceResolverOptions?: PortfolioImageSourceResolverOptions;
  readonly sourceResolverImpl?: (
    rawUrl: string,
    opts?: PortfolioImageSourceResolverOptions
  ) => Promise<ResolvedImageBytes>;
  readonly imageProcessorImpl?: typeof processPortfolioImageForPdf;
  readonly variantCache?: PortfolioImageVariantCache | null;
  readonly bypassVariantCache?: boolean;
}

export interface PrepareFloorPlanImagesResult {
  readonly byItemId: ReadonlyMap<string, Readonly<Record<string, readonly ResolvedPdfImage[]>>>;
  readonly totalAcceptedImages: number;
  readonly totalSkippedImages: number;
  readonly totalOutputBytes: number;
  readonly peakConcurrentJobs: number;
  readonly peakConcurrentFetchJobs?: number;
  readonly peakConcurrentSharpJobs?: number;
  readonly pipelineTimedOut: boolean;
  readonly aggregateBudgetReached: boolean;
  readonly durationMs: number;
}

/**
 * Bounded FIFO Promise queue guaranteeing at most `maxConcurrency` active jobs at
 * any moment, with guaranteed permit release on completion or failure.
 */
export class BoundedImageJobQueue {
  private readonly maxConcurrency: number;
  private activeCount = 0;
  private peakActiveCount = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    maxConcurrency: number = MAX_CONCURRENT_IMAGE_JOBS,
    maxCap: number = 16
  ) {
    this.maxConcurrency = Math.max(1, Math.min(maxCap, Math.floor(maxConcurrency)));
  }

  public getPeakActiveCount(): number {
    return this.peakActiveCount;
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  private async acquire(): Promise<void> {
    if (this.activeCount < this.maxConcurrency) {
      this.activeCount++;
      if (this.activeCount > this.peakActiveCount) {
        this.peakActiveCount = this.activeCount;
      }
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
    this.activeCount++;
    if (this.activeCount > this.peakActiveCount) {
      this.peakActiveCount = this.activeCount;
    }
  }

  private release(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }

  public async enqueue<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }
}

interface RawFetchOutcome {
  readonly candidateIndex: number;
  readonly media: CuratedMediaItemDto;
  rawResolved: ResolvedImageBytes | null;
  readonly cachedPayload?: CachedCatalogImageVariantPayload;
  readonly cachedRole?: PortfolioImageSlotRole;
  readonly skip?: PortfolioImageSkipDiagnostic;
}

interface CandidateAttemptOutcome {
  readonly candidateIndex: number;
  readonly media: CuratedMediaItemDto;
  readonly slotRole: PortfolioImageSlotRole;
  readonly processed?: ProcessedPortfolioImageResult;
  readonly skip?: PortfolioImageSkipDiagnostic;
}

function toCachedPayload(
  res: ProcessedPortfolioImageResult
): CachedCatalogImageVariantPayload {
  return {
    buffer: res.image.buffer,
    width: res.image.width,
    height: res.image.height,
    inputFormat: res.inputFormat,
    inputWidth: res.inputWidth,
    inputHeight: res.inputHeight,
    inputBytes: res.inputBytes,
    outputBytes: res.outputBytes,
    usedRetryQuality: res.usedRetryQuality,
  };
}

function rebuildProcessedResultFromCache(
  payload: CachedCatalogImageVariantPayload,
  meta: {
    readonly id?: string | null;
    readonly altText?: string | null;
    readonly caption?: string | null;
    readonly category?: string | null;
  }
): ProcessedPortfolioImageResult {
  return {
    image: {
      buffer: payload.buffer,
      format: 'jpg',
      width: payload.width,
      height: payload.height,
      alt: meta.altText ?? null,
      caption: meta.caption ?? null,
      category: meta.category ?? null,
      sourceMediaId: meta.id ?? null,
    },
    inputFormat: payload.inputFormat,
    inputWidth: payload.inputWidth,
    inputHeight: payload.inputHeight,
    inputBytes: payload.inputBytes,
    outputBytes: payload.outputBytes,
    usedRetryQuality: payload.usedRetryQuality,
  };
}

function resolveEffectiveVariantCache(options: {
  readonly variantCache?: PortfolioImageVariantCache | null;
  readonly bypassVariantCache?: boolean;
  readonly sourceResolverImpl?: unknown;
  readonly imageProcessorImpl?: unknown;
  readonly sourceResolverOptions?: PortfolioImageSourceResolverOptions;
}): PortfolioImageVariantCache | null {
  if (options.bypassVariantCache === true || options.variantCache === null) {
    return null;
  }
  if (options.variantCache) {
    return options.variantCache;
  }
  // Keep unit/fault-injection tests with custom providers or stubs isolated from the global cache
  const sr = options.sourceResolverOptions;
  if (
    options.sourceResolverImpl ||
    options.imageProcessorImpl ||
    sr?.storageProvider ||
    sr?.uploadsBaseDir ||
    sr?.httpsRequestImpl ||
    sr?.dnsResolver
  ) {
    return null;
  }
  return getGlobalPortfolioImageVariantCache();
}

function toSkipDiagnostic(
  itemId: string,
  media: CuratedMediaItemDto,
  candidateIndex: number,
  slotRole: PortfolioImageSlotRole,
  err: unknown
): PortfolioImageSkipDiagnostic {
  const code: PortfolioImageErrorCode =
    err instanceof PortfolioImageError ? err.code : 'INVALID_OR_CORRUPT_IMAGE';
  const rawMsg =
    err instanceof Error && err.message
      ? err.message
      : 'Image failed validation or processing.';
  return {
    itemId,
    mediaId: media?.id ?? null,
    candidateIndex,
    slotRole,
    redactedUrl: redactImageUrlForDiagnostics(media?.url),
    reasonCode: code,
    message: rawMsg.slice(0, 220),
  };
}

function resolveTwoStageConcurrency(opts: {
  readonly explicitMaxConcurrentJobs?: number;
  readonly explicitFetchConcurrency?: number;
  readonly explicitSharpConcurrency?: number;
}): { fetchConcurrency: number; sharpConcurrency: number } {
  const hasExplicitLegacyCap = typeof opts.explicitMaxConcurrentJobs === 'number';
  const legacyCap = hasExplicitLegacyCap
    ? Math.max(1, Math.floor(opts.explicitMaxConcurrentJobs!))
    : null;

  const baseFetch = opts.explicitFetchConcurrency ?? DEFAULT_IMAGE_FETCH_CONCURRENCY;
  const baseSharp = opts.explicitSharpConcurrency ?? DEFAULT_IMAGE_SHARP_CONCURRENCY;

  const fetchConcurrency = legacyCap !== null
    ? Math.max(1, Math.min(baseFetch, legacyCap))
    : Math.max(1, Math.min(16, Math.floor(baseFetch)));
  const sharpConcurrency = legacyCap !== null
    ? Math.max(1, Math.min(baseSharp, legacyCap))
    : Math.max(1, Math.min(4, Math.floor(baseSharp)));

  return { fetchConcurrency, sharpConcurrency };
}

/**
 * Prepares validated, baseline-JPEG `ResolvedPdfImage` arrays for all properties
 * in a frozen portfolio snapshot without mutating source items or builder selections.
 *
 * Uses a two-stage bounded queue architecture:
 * - Stage 1 (I/O Fetch): up to 8 concurrent R2/HTTPS retrievals, overlapping hero + gallery
 *   and evaluating up to 12 properties concurrently.
 * - Stage 2 (Sharp Decode/Encode): strictly bounded at 2 concurrent libvips jobs (cache 32 MB)
 *   to prevent heap/RSS spikes while maximizing throughput.
 */
export class PortfolioImagePipelineService {
  private readonly defaultOptions: PortfolioImagePipelineOptions;

  constructor(options: PortfolioImagePipelineOptions = {}) {
    assertServerOnlyImagePipeline('PortfolioImagePipelineService');
    this.defaultOptions = options;
  }

  public createSharedQueues(options?: {
    readonly maxConcurrentJobs?: number;
    readonly fetchConcurrency?: number;
    readonly sharpConcurrency?: number;
  }): SharedPipelineStageQueues {
    const { fetchConcurrency, sharpConcurrency } = resolveTwoStageConcurrency({
      explicitMaxConcurrentJobs:
        options?.maxConcurrentJobs ?? this.defaultOptions.maxConcurrentJobs,
      explicitFetchConcurrency:
        options?.fetchConcurrency ?? this.defaultOptions.fetchConcurrency,
      explicitSharpConcurrency:
        options?.sharpConcurrency ?? this.defaultOptions.sharpConcurrency,
    });
    return {
      fetchQueue: new BoundedImageJobQueue(fetchConcurrency, 16),
      sharpQueue: new BoundedImageJobQueue(sharpConcurrency, 4),
    };
  }

  public async preparePortfolioImages(
    propertyInputs: readonly PortfolioPropertyImageCandidateInput[],
    callOptions: PortfolioImagePipelineOptions = {}
  ): Promise<PreparePortfolioImagesResult> {
    assertServerOnlyImagePipeline('PortfolioImagePipelineService');
    ensureSharpConfiguredForPortfolioPdf();

    const startedAt = Date.now();
    const merged: PortfolioImagePipelineOptions = {
      ...this.defaultOptions,
      ...callOptions,
      sourceResolverOptions: {
        ...this.defaultOptions.sourceResolverOptions,
        ...callOptions.sourceResolverOptions,
      },
    };

    const maxPhotosPerProperty = Math.max(
      1,
      Math.min(MAX_PDF_PHOTOS_PER_PROPERTY, merged.maxPhotosPerProperty ?? MAX_PDF_PHOTOS_PER_PROPERTY)
    );
    const maxProperties = Math.max(
      1,
      Math.min(MAX_PDF_PROPERTIES, merged.maxProperties ?? MAX_PDF_PROPERTIES)
    );
    const maxTotalImages = Math.max(
      1,
      Math.min(MAX_PDF_TOTAL_IMAGES, merged.maxTotalImages ?? MAX_PDF_TOTAL_IMAGES)
    );

    const { fetchConcurrency, sharpConcurrency } = resolveTwoStageConcurrency({
      explicitMaxConcurrentJobs:
        callOptions.maxConcurrentJobs ?? this.defaultOptions.maxConcurrentJobs,
      explicitFetchConcurrency:
        callOptions.fetchConcurrency ?? this.defaultOptions.fetchConcurrency,
      explicitSharpConcurrency:
        callOptions.sharpConcurrency ?? this.defaultOptions.sharpConcurrency,
    });

    const fetchQueue =
      merged.sharedQueues?.fetchQueue ?? new BoundedImageJobQueue(fetchConcurrency, 16);
    const sharpQueue =
      merged.sharedQueues?.sharpQueue ?? new BoundedImageJobQueue(sharpConcurrency, 4);

    const maxSingleOutputBytes = Math.min(
      MAX_SINGLE_OUTPUT_IMAGE_BYTES,
      merged.maxSingleOutputBytes ?? MAX_SINGLE_OUTPUT_IMAGE_BYTES
    );
    const maxAggregateOutputBytes = Math.min(
      MAX_AGGREGATE_OUTPUT_IMAGE_BYTES,
      merged.maxAggregateOutputBytes ?? MAX_AGGREGATE_OUTPUT_IMAGE_BYTES
    );
    const processingTimeoutMs = merged.processingTimeoutMs ?? IMAGE_PROCESSING_TIMEOUT_MS;
    const pipelineTimeoutMs = merged.pipelineTimeoutMs ?? IMAGE_PIPELINE_TIMEOUT_MS;
    const deadlineMs = startedAt + pipelineTimeoutMs;

    const resolveSource = merged.sourceResolverImpl ?? resolvePortfolioImageSource;
    const processImage = merged.imageProcessorImpl ?? processPortfolioImageForPdf;
    const targetFormat: PortfolioPdfLayoutFormat = merged.format ?? 'DESKTOP_A4';
    const activeCache = resolveEffectiveVariantCache({
      variantCache: callOptions.variantCache ?? this.defaultOptions.variantCache,
      bypassVariantCache:
        callOptions.bypassVariantCache ?? this.defaultOptions.bypassVariantCache,
      sourceResolverImpl: merged.sourceResolverImpl,
      imageProcessorImpl: merged.imageProcessorImpl,
      sourceResolverOptions: merged.sourceResolverOptions,
    });

    // Enforce max 12 properties without mutating caller's array
    const boundedProperties = propertyInputs.slice(0, maxProperties);

    // Shared synchronous accounting across bounded workers (atomic in Node's single JS thread)
    let totalAcceptedImages = 0;
    let totalAcceptedBytes = 0;
    let totalCandidatesEvaluated = 0;
    let pipelineTimedOut = false;
    let aggregateBudgetReached = false;
    const skipped: PortfolioImageSkipDiagnostic[] = [];

    const remainingMs = (): number => Math.max(0, deadlineMs - Date.now());

    const computeAndCacheVariantForRole = async (
      itemId: string,
      media: CuratedMediaItemDto,
      candidateIndex: number,
      role: PortfolioImageSlotRole
    ): Promise<RawFetchOutcome> => {
      const cacheKey = activeCache
        ? buildCatalogImageVariantCacheKey({
            rawUrl: media.url,
            sourceUpdatedAt: media.updatedAt ?? null,
            sourceVersion: media.version ?? null,
            slotRole: role,
            format: targetFormat,
            maxSingleOutputBytes,
          })
        : null;

      if (activeCache && !cacheKey) {
        activeCache.recordBypassedUnsafeOrPrivate();
      }

      if (activeCache && cacheKey) {
        const directHit = activeCache.get(cacheKey);
        if (directHit) {
          totalCandidatesEvaluated++;
          return {
            candidateIndex,
            media,
            rawResolved: null,
            cachedPayload: directHit,
            cachedRole: role,
          };
        }

        let capturedSkip: PortfolioImageSkipDiagnostic | undefined;
        try {
          const { payload } = await activeCache.getOrCompute(cacheKey, async () => {
            const raw = await fetchQueue.enqueue(async (): Promise<ResolvedImageBytes> => {
              const timeLeft = remainingMs();
              if (timeLeft <= 0) {
                pipelineTimedOut = true;
                throw new PortfolioImageError(
                  'PIPELINE_TIMEOUT',
                  `Overall ${pipelineTimeoutMs} ms pipeline timeout reached before fetching candidate.`
                );
              }
              const retrievalBudget = Math.min(
                merged.sourceResolverOptions?.retrievalTimeoutMs ?? 8_000,
                timeLeft
              );
              return await resolveSource(media.url, {
                ...merged.sourceResolverOptions,
                retrievalTimeoutMs: retrievalBudget,
              });
            });

            let rawRef: ResolvedImageBytes | null = raw;
            return await sharpQueue.enqueue(async (): Promise<CachedCatalogImageVariantPayload> => {
              const postFetchTimeLeft = remainingMs();
              if (postFetchTimeLeft <= 0) {
                rawRef = null;
                pipelineTimedOut = true;
                throw new PortfolioImageError(
                  'PIPELINE_TIMEOUT',
                  `Overall ${pipelineTimeoutMs} ms pipeline timeout reached after fetching candidate.`
                );
              }
              try {
                const processed = await processImage({
                  rawBuffer: rawRef!.buffer,
                  slotRole: role,
                  format: targetFormat,
                  alt: null,
                  caption: null,
                  category: null,
                  sourceMediaId: null,
                  processingTimeoutMs: Math.min(processingTimeoutMs, postFetchTimeLeft),
                  maxSingleOutputBytes,
                });
                return toCachedPayload(processed);
              } finally {
                rawRef = null;
              }
            });
          });

          totalCandidatesEvaluated++;
          if (payload) {
            return {
              candidateIndex,
              media,
              rawResolved: null,
              cachedPayload: payload,
              cachedRole: role,
            };
          }
        } catch (err) {
          totalCandidatesEvaluated++;
          capturedSkip = toSkipDiagnostic(itemId, media, candidateIndex, role, err);
          return {
            candidateIndex,
            media,
            rawResolved: null,
            skip: capturedSkip,
          };
        }
      }

      return fetchQueue.enqueue(async (): Promise<RawFetchOutcome> => {
        totalCandidatesEvaluated++;

        const timeLeft = remainingMs();
        if (timeLeft <= 0) {
          pipelineTimedOut = true;
          return {
            candidateIndex,
            media,
            rawResolved: null,
            skip: {
              itemId,
              mediaId: media?.id ?? null,
              candidateIndex,
              slotRole: role,
              redactedUrl: redactImageUrlForDiagnostics(media?.url),
              reasonCode: 'PIPELINE_TIMEOUT',
              message: `Overall ${pipelineTimeoutMs} ms pipeline timeout reached before fetching candidate.`,
            },
          };
        }

        try {
          const retrievalBudget = Math.min(
            merged.sourceResolverOptions?.retrievalTimeoutMs ?? 8_000,
            timeLeft
          );
          const rawResolved = await resolveSource(media.url, {
            ...merged.sourceResolverOptions,
            retrievalTimeoutMs: retrievalBudget,
          });
          return {
            candidateIndex,
            media,
            rawResolved,
          };
        } catch (err) {
          return {
            candidateIndex,
            media,
            rawResolved: null,
            skip: toSkipDiagnostic(itemId, media, candidateIndex, role, err),
          };
        }
      });
    };

    const fetchCandidateRaw = (
      itemId: string,
      media: CuratedMediaItemDto,
      candidateIndex: number
    ): Promise<RawFetchOutcome> => {
      const initialRole: PortfolioImageSlotRole = candidateIndex === 0 ? 'hero' : 'gallery';

      if (remainingMs() <= 0) {
        pipelineTimedOut = true;
        return Promise.resolve({
          candidateIndex,
          media,
          rawResolved: null,
          skip: {
            itemId,
            mediaId: media?.id ?? null,
            candidateIndex,
            slotRole: initialRole,
            redactedUrl: redactImageUrlForDiagnostics(media?.url),
            reasonCode: 'PIPELINE_TIMEOUT',
            message: `Skipped candidate because overall ${pipelineTimeoutMs} ms pipeline timeout was reached.`,
          },
        });
      }

      if (totalAcceptedImages >= maxTotalImages || totalAcceptedBytes >= maxAggregateOutputBytes) {
        aggregateBudgetReached = true;
        return Promise.resolve({
          candidateIndex,
          media,
          rawResolved: null,
          skip: {
            itemId,
            mediaId: media?.id ?? null,
            candidateIndex,
            slotRole: initialRole,
            redactedUrl: redactImageUrlForDiagnostics(media?.url),
            reasonCode: 'AGGREGATE_BUDGET_EXCEEDED',
            message: 'Portfolio aggregate image budget reached.',
          },
        });
      }

      // Reject non-image media types (e.g. VIDEO / DOCUMENT) before queuing network/disk fetch
      if (media?.mediaType && media.mediaType.toUpperCase() !== 'IMAGE') {
        totalCandidatesEvaluated++;
        return Promise.resolve({
          candidateIndex,
          media,
          rawResolved: null,
          skip: {
            itemId,
            mediaId: media.id ?? null,
            candidateIndex,
            slotRole: initialRole,
            redactedUrl: redactImageUrlForDiagnostics(media.url),
            reasonCode: 'UNSUPPORTED_FORMAT',
            message: `Non-image mediaType '${media.mediaType}' skipped.`,
          },
        });
      }

      return computeAndCacheVariantForRole(itemId, media, candidateIndex, initialRole);
    };

    const processFetchedOutcome = async (
      itemId: string,
      fetched: RawFetchOutcome,
      slotRole: PortfolioImageSlotRole
    ): Promise<CandidateAttemptOutcome> => {
      if (fetched.cachedPayload) {
        if (fetched.cachedRole === slotRole) {
          return {
            candidateIndex: fetched.candidateIndex,
            media: fetched.media,
            slotRole,
            processed: rebuildProcessedResultFromCache(fetched.cachedPayload, fetched.media),
          };
        }
        // Rare backfill promotion (prefetched as 'gallery', promoted to 'hero')
        const promotedOutcome = await computeAndCacheVariantForRole(
          itemId,
          fetched.media,
          fetched.candidateIndex,
          slotRole
        );
        if (promotedOutcome.cachedPayload) {
          return {
            candidateIndex: fetched.candidateIndex,
            media: fetched.media,
            slotRole,
            processed: rebuildProcessedResultFromCache(
              promotedOutcome.cachedPayload,
              fetched.media
            ),
          };
        }
        fetched = promotedOutcome;
      }

      if (!fetched.rawResolved) {
        return {
          candidateIndex: fetched.candidateIndex,
          media: fetched.media,
          slotRole,
          skip: fetched.skip
            ? { ...fetched.skip, slotRole }
            : toSkipDiagnostic(
                itemId,
                fetched.media,
                fetched.candidateIndex,
                slotRole,
                new Error('Missing raw image payload.')
              ),
        };
      }

      if (totalAcceptedImages >= maxTotalImages || totalAcceptedBytes >= maxAggregateOutputBytes) {
        fetched.rawResolved = null;
        aggregateBudgetReached = true;
        return {
          candidateIndex: fetched.candidateIndex,
          media: fetched.media,
          slotRole,
          skip: {
            itemId,
            mediaId: fetched.media?.id ?? null,
            candidateIndex: fetched.candidateIndex,
            slotRole,
            redactedUrl: redactImageUrlForDiagnostics(fetched.media?.url),
            reasonCode: 'AGGREGATE_BUDGET_EXCEEDED',
            message: 'Portfolio aggregate image budget reached.',
          },
        };
      }

      return await sharpQueue.enqueue(async (): Promise<CandidateAttemptOutcome> => {
        const postFetchTimeLeft = remainingMs();
        if (postFetchTimeLeft <= 0) {
          fetched.rawResolved = null;
          pipelineTimedOut = true;
          return {
            candidateIndex: fetched.candidateIndex,
            media: fetched.media,
            slotRole,
            skip: {
              itemId,
              mediaId: fetched.media?.id ?? null,
              candidateIndex: fetched.candidateIndex,
              slotRole,
              redactedUrl: redactImageUrlForDiagnostics(fetched.media?.url),
              reasonCode: 'PIPELINE_TIMEOUT',
              message: `Overall ${pipelineTimeoutMs} ms pipeline timeout reached after fetching candidate.`,
            },
          };
        }

        try {
          const rawBuf = fetched.rawResolved!.buffer;
          const processed = await processImage({
            rawBuffer: rawBuf,
            slotRole,
            format: targetFormat,
            alt: fetched.media.altText ?? null,
            caption: fetched.media.caption ?? null,
            category: fetched.media.category ?? null,
            sourceMediaId: fetched.media.id ?? null,
            processingTimeoutMs: Math.min(processingTimeoutMs, postFetchTimeLeft),
            maxSingleOutputBytes,
          });
          return {
            candidateIndex: fetched.candidateIndex,
            media: fetched.media,
            slotRole,
            processed,
          };
        } catch (err) {
          return {
            candidateIndex: fetched.candidateIndex,
            media: fetched.media,
            slotRole,
            skip: toSkipDiagnostic(itemId, fetched.media, fetched.candidateIndex, slotRole, err),
          };
        } finally {
          // Drop reference to raw fetched buffer immediately so GC can reclaim memory
          fetched.rawResolved = null;
        }
      });
    };

    const acceptProcessedIfWithinBudget = (
      itemId: string,
      outcome: CandidateAttemptOutcome,
      acceptedList: ResolvedPdfImage[]
    ): boolean => {
      if (!outcome.processed) {
        if (outcome.skip) skipped.push(outcome.skip);
        return false;
      }

      const outBytes = outcome.processed.outputBytes;
      if (
        totalAcceptedImages + 1 > maxTotalImages ||
        totalAcceptedBytes + outBytes > maxAggregateOutputBytes
      ) {
        aggregateBudgetReached = true;
        skipped.push({
          itemId,
          mediaId: outcome.media?.id ?? null,
          candidateIndex: outcome.candidateIndex,
          slotRole: outcome.slotRole,
          redactedUrl: redactImageUrlForDiagnostics(outcome.media?.url),
          reasonCode: 'AGGREGATE_BUDGET_EXCEEDED',
          message: `Accepting processed image (${outBytes} bytes) would exceed aggregate 25 MB / 60-image budget.`,
        });
        return false;
      }

      totalAcceptedImages++;
      totalAcceptedBytes += outBytes;
      acceptedList.push(outcome.processed.image);
      return true;
    };

    /**
     * Processes a single property's candidates with overlapped fetching & bounded Sharp processing:
     * 1. Pre-fetches the initial window `[0 .. maxPhotosPerProperty - 1]` concurrently via `fetchQueue`
     *    so hero + gallery network I/O overlaps from the start.
     * 2. Evaluates candidates in strict index order for the `'hero'` slot (dynamically prefetches
     *    backfill candidates if any earlier candidate fails).
     * 3. Processes remaining needed `'gallery'` slots concurrently on `sharpQueue`, preserving exact
     *    advisor candidate order and backfilling failures up to `maxPhotosPerProperty`.
     */
    const processSingleProperty = async (
      prop: PortfolioPropertyImageCandidateInput
    ): Promise<PreparedPropertyPdfImages> => {
      const candidates = Array.isArray(prop.media) ? prop.media : [];
      const accepted: ResolvedPdfImage[] = [];
      let attemptedCount = 0;
      let skippedCount = 0;

      if (candidates.length === 0) {
        return {
          itemId: prop.itemId,
          images: [],
          totalBytes: 0,
          attemptedCount: 0,
          skippedCount: 0,
        };
      }

      const prefetched = new Map<number, Promise<RawFetchOutcome>>();
      let nextPrefetchIndex = 0;

      const ensurePrefetchWindow = (targetAhead: number): void => {
        while (
          nextPrefetchIndex < candidates.length &&
          prefetched.size < targetAhead &&
          !pipelineTimedOut &&
          !aggregateBudgetReached
        ) {
          const idx = nextPrefetchIndex++;
          prefetched.set(idx, fetchCandidateRaw(prop.itemId, candidates[idx], idx));
        }
      };

      const takePrefetch = (idx: number): Promise<RawFetchOutcome> => {
        const existing = prefetched.get(idx);
        if (existing) {
          prefetched.delete(idx);
          return existing;
        }
        nextPrefetchIndex = Math.max(nextPrefetchIndex, idx + 1);
        return fetchCandidateRaw(prop.itemId, candidates[idx], idx);
      };

      try {
        // Launch overlapped fetches for hero + gallery window simultaneously!
        ensurePrefetchWindow(Math.min(maxPhotosPerProperty, candidates.length));

        // Phase 1: Hero slot (strict index order 0..N, backfilling on failure)
        let cursor = 0;
        while (
          cursor < candidates.length &&
          accepted.length === 0 &&
          !pipelineTimedOut &&
          !aggregateBudgetReached
        ) {
          const idx = cursor++;
          attemptedCount++;
          const fetched = await takePrefetch(idx);
          const outcome = await processFetchedOutcome(prop.itemId, fetched, 'hero');
          const kept = acceptProcessedIfWithinBudget(prop.itemId, outcome, accepted);
          if (!kept) {
            skippedCount++;
            // Pre-fetch next backfill candidate immediately if needed
            const stillNeeded = maxPhotosPerProperty - accepted.length;
            ensurePrefetchWindow(stillNeeded);
          }
        }

        // Phase 2: Gallery slots (process already-fetched window concurrently in Sharp, preserving order)
        while (
          cursor < candidates.length &&
          accepted.length < maxPhotosPerProperty &&
          !pipelineTimedOut &&
          !aggregateBudgetReached
        ) {
          const needed = maxPhotosPerProperty - accepted.length;
          const batchIndices: number[] = [];
          while (batchIndices.length < needed && cursor < candidates.length) {
            batchIndices.push(cursor++);
          }
          attemptedCount += batchIndices.length;

          // Ensure every candidate in this batch is queued for fetch right away
          const batchFetchPromises = batchIndices.map((idx) => takePrefetch(idx));

          const batchOutcomes = await Promise.all(
            batchFetchPromises.map(async (p) => {
              const fetched = await p;
              return await processFetchedOutcome(prop.itemId, fetched, 'gallery');
            })
          );

          // Preserve exact candidate index ordering when committing accepted gallery images
          batchOutcomes.sort((a, b) => a.candidateIndex - b.candidateIndex);

          for (const outcome of batchOutcomes) {
            if (accepted.length >= maxPhotosPerProperty) break;
            const kept = acceptProcessedIfWithinBudget(prop.itemId, outcome, accepted);
            if (!kept) {
              skippedCount++;
            }
          }
        }
      } finally {
        // Release any unconsumed prefetched buffers cleanly so GC can reclaim them
        for (const pending of prefetched.values()) {
          void pending
            .then((res) => {
              res.rawResolved = null;
            })
            .catch(() => undefined);
        }
        prefetched.clear();
      }

      const propertyBytes = accepted.reduce((sum, img) => sum + img.buffer.byteLength, 0);

      return {
        itemId: prop.itemId,
        images: accepted,
        totalBytes: propertyBytes,
        attemptedCount,
        skippedCount,
      };
    };

    // Bounded worker pool across properties (evaluates up to 12 properties concurrently onto the 8/2 queues)
    const orderedResults = new Array<PreparedPropertyPdfImages>(boundedProperties.length);
    let nextPropertyIndex = 0;

    const propertyWorker = async (): Promise<void> => {
      while (nextPropertyIndex < boundedProperties.length) {
        const currentIdx = nextPropertyIndex++;
        const prop = boundedProperties[currentIdx];
        orderedResults[currentIdx] = await processSingleProperty(prop);
      }
    };

    const workerCount = Math.min(maxProperties, Math.max(1, boundedProperties.length));
    await Promise.all(Array.from({ length: workerCount }, () => propertyWorker()));

    const byItemId = new Map<string, PreparedPropertyPdfImages>();
    for (const res of orderedResults) {
      byItemId.set(res.itemId, res);
    }

    return {
      byItemId,
      orderedProperties: orderedResults,
      diagnostics: {
        propertiesRequested: propertyInputs.length,
        propertiesProcessed: orderedResults.length,
        totalCandidatesEvaluated,
        totalImagesAccepted: totalAcceptedImages,
        totalImagesSkipped: skipped.length,
        totalOutputBytes: totalAcceptedBytes,
        peakConcurrentJobs: sharpQueue.getPeakActiveCount(),
        peakConcurrentFetchJobs: fetchQueue.getPeakActiveCount(),
        peakConcurrentSharpJobs: sharpQueue.getPeakActiveCount(),
        pipelineTimedOut,
        aggregateBudgetReached,
        durationMs: Date.now() - startedAt,
        skipped,
      },
    };
  }

  /**
   * Prepares bounded, print-ready floor-plan images strictly for frozen project
   * configurations when `includeFloorPlanPages === true`.
   *
   * Uses the same two-stage bounded concurrency (`fetchQueue` up to 8, `sharpQueue` 2),
   * deduplicates identical floor-plan URLs within the same render run, and enforces
   * per-image (450 KB), aggregate (12 MB), and timeout (20s) limits.
   */
  public async prepareFloorPlanImages(
    projectInputs: readonly PortfolioProjectFloorPlanCandidateInput[],
    callOptions: PrepareFloorPlanImagesOptions = {}
  ): Promise<PrepareFloorPlanImagesResult> {
    assertServerOnlyImagePipeline('PortfolioImagePipelineService');
    ensureSharpConfiguredForPortfolioPdf();

    const startedAt = Date.now();
    const mergedSourceOptions: PortfolioImageSourceResolverOptions = {
      ...this.defaultOptions.sourceResolverOptions,
      ...callOptions.sourceResolverOptions,
    };

    const maxFloorPlansPerProject = Math.max(
      1,
      Math.min(
        MAX_PDF_FLOOR_PLANS_PER_PROJECT,
        callOptions.maxFloorPlansPerProject ?? MAX_PDF_FLOOR_PLANS_PER_PROJECT
      )
    );
    const maxTotalImages = Math.max(
      1,
      Math.min(
        MAX_PDF_TOTAL_FLOOR_PLAN_IMAGES,
        callOptions.maxTotalImages ?? MAX_PDF_TOTAL_FLOOR_PLAN_IMAGES
      )
    );

    const { fetchConcurrency, sharpConcurrency } = resolveTwoStageConcurrency({
      explicitMaxConcurrentJobs:
        callOptions.maxConcurrentJobs ?? this.defaultOptions.maxConcurrentJobs,
      explicitFetchConcurrency:
        callOptions.fetchConcurrency ?? this.defaultOptions.fetchConcurrency,
      explicitSharpConcurrency:
        callOptions.sharpConcurrency ?? this.defaultOptions.sharpConcurrency,
    });

    const fetchQueue =
      callOptions.sharedQueues?.fetchQueue ??
      this.defaultOptions.sharedQueues?.fetchQueue ??
      new BoundedImageJobQueue(fetchConcurrency, 16);
    const sharpQueue =
      callOptions.sharedQueues?.sharpQueue ??
      this.defaultOptions.sharedQueues?.sharpQueue ??
      new BoundedImageJobQueue(sharpConcurrency, 4);

    const maxSingleOutputBytes = Math.min(
      MAX_SINGLE_OUTPUT_IMAGE_BYTES,
      callOptions.maxSingleOutputBytes ?? MAX_FLOOR_PLAN_SINGLE_OUTPUT_BYTES
    );
    const maxAggregateOutputBytes = Math.min(
      MAX_AGGREGATE_OUTPUT_IMAGE_BYTES,
      callOptions.maxAggregateOutputBytes ?? MAX_FLOOR_PLAN_AGGREGATE_OUTPUT_BYTES
    );
    const processingTimeoutMs =
      callOptions.processingTimeoutMs ??
      this.defaultOptions.processingTimeoutMs ??
      IMAGE_PROCESSING_TIMEOUT_MS;
    const pipelineTimeoutMs = callOptions.pipelineTimeoutMs ?? FLOOR_PLAN_PIPELINE_TIMEOUT_MS;
    const deadlineMs = startedAt + pipelineTimeoutMs;

    const resolveSource =
      callOptions.sourceResolverImpl ??
      this.defaultOptions.sourceResolverImpl ??
      resolvePortfolioImageSource;
    const processImage =
      callOptions.imageProcessorImpl ??
      this.defaultOptions.imageProcessorImpl ??
      processPortfolioImageForPdf;
    const targetFormat: PortfolioPdfLayoutFormat = callOptions.format ?? 'DESKTOP_A4';
    const activeCache = resolveEffectiveVariantCache({
      variantCache: callOptions.variantCache ?? this.defaultOptions.variantCache,
      bypassVariantCache:
        callOptions.bypassVariantCache ?? this.defaultOptions.bypassVariantCache,
      sourceResolverImpl: callOptions.sourceResolverImpl ?? this.defaultOptions.sourceResolverImpl,
      imageProcessorImpl: callOptions.imageProcessorImpl ?? this.defaultOptions.imageProcessorImpl,
      sourceResolverOptions: mergedSourceOptions,
    });

    const remainingMs = (): number => Math.max(0, deadlineMs - Date.now());

    interface FlatFloorPlanTask {
      readonly itemId: string;
      readonly configId: string;
      readonly candidates: readonly FrozenFloorPlanMediaDto[];
    }
    const flatTasks: FlatFloorPlanTask[] = [];
    for (const proj of projectInputs.slice(0, MAX_PDF_PROPERTIES)) {
      let projectCount = 0;
      for (const cfg of proj.configurations) {
        if (projectCount >= maxFloorPlansPerProject) break;
        const validCandidates = Array.isArray(cfg.floorPlans)
          ? cfg.floorPlans.filter(
              (fp) => fp && typeof fp.url === 'string' && fp.url.trim().length > 0
            )
          : [];
        if (validCandidates.length === 0) continue;
        flatTasks.push({
          itemId: proj.itemId,
          configId: cfg.configId,
          candidates: validCandidates,
        });
        projectCount++;
      }
    }

    if (flatTasks.length === 0) {
      return {
        byItemId: new Map(),
        totalAcceptedImages: 0,
        totalSkippedImages: 0,
        totalOutputBytes: 0,
        peakConcurrentJobs: 0,
        peakConcurrentFetchJobs: 0,
        peakConcurrentSharpJobs: 0,
        pipelineTimedOut: false,
        aggregateBudgetReached: false,
        durationMs: Date.now() - startedAt,
      };
    }

    let totalAcceptedImages = 0;
    let totalSkippedImages = 0;
    let totalOutputBytes = 0;
    let pipelineTimedOut = false;
    let aggregateBudgetReached = false;

    // Deduplicate identical floor-plan URLs within the same render run
    const processedByUrl = new Map<string, Promise<ProcessedPortfolioImageResult | null>>();

    const fetchAndProcessUrl = (
      fp: FrozenFloorPlanMediaDto
    ): Promise<ProcessedPortfolioImageResult | null> => {
      const urlKey = fp.url.trim();
      const cacheKey = activeCache
        ? buildCatalogImageVariantCacheKey({
            rawUrl: urlKey,
            sourceUpdatedAt: fp.updatedAt ?? null,
            sourceVersion: fp.version ?? null,
            slotRole: 'floor_plan',
            format: targetFormat,
            maxSingleOutputBytes,
          })
        : null;
      const dedupKey = cacheKey ?? urlKey;
      const existing = processedByUrl.get(dedupKey);
      if (existing) return existing;

      if (activeCache && !cacheKey) {
        activeCache.recordBypassedUnsafeOrPrivate();
      }

      const fetchAndEncodeRaw = async (): Promise<ProcessedPortfolioImageResult | null> => {
        const fetchedBuffer = await fetchQueue.enqueue(async (): Promise<ResolvedImageBytes | null> => {
          const timeLeft = remainingMs();
          if (timeLeft <= 0) {
            pipelineTimedOut = true;
            return null;
          }
          if (totalAcceptedImages >= maxTotalImages || totalOutputBytes >= maxAggregateOutputBytes) {
            aggregateBudgetReached = true;
            return null;
          }
          try {
            const retrievalBudget = Math.min(
              mergedSourceOptions.retrievalTimeoutMs ?? 8_000,
              timeLeft
            );
            return await resolveSource(urlKey, {
              ...mergedSourceOptions,
              retrievalTimeoutMs: retrievalBudget,
            });
          } catch {
            return null;
          }
        });

        if (!fetchedBuffer) return null;

        let rawRef: ResolvedImageBytes | null = fetchedBuffer;
        return await sharpQueue.enqueue(async (): Promise<ProcessedPortfolioImageResult | null> => {
          const postFetchLeft = remainingMs();
          if (postFetchLeft <= 0) {
            rawRef = null;
            pipelineTimedOut = true;
            return null;
          }
          try {
            return await processImage({
              rawBuffer: rawRef!.buffer,
              slotRole: 'floor_plan',
              format: targetFormat,
              alt: null,
              caption: null,
              category: 'FLOOR_PLANS',
              sourceMediaId: null,
              processingTimeoutMs: Math.min(processingTimeoutMs, postFetchLeft),
              maxSingleOutputBytes,
            });
          } catch {
            return null;
          } finally {
            rawRef = null;
          }
        });
      };

      const taskPromise = (async (): Promise<ProcessedPortfolioImageResult | null> => {
        if (activeCache && cacheKey) {
          const { payload } = await activeCache.getOrCompute(cacheKey, async () => {
            const computed = await fetchAndEncodeRaw();
            return computed ? toCachedPayload(computed) : null;
          });
          if (!payload) return null;
          return rebuildProcessedResultFromCache(payload, {
            id: fp.id ?? null,
            altText: fp.altText ?? null,
            caption: fp.caption ?? null,
            category: 'FLOOR_PLANS',
          });
        }
        return await fetchAndEncodeRaw();
      })();

      processedByUrl.set(dedupKey, taskPromise);
      return taskPromise;
    };

    const rawResults = await Promise.all(
      flatTasks.map(async (task) => {
        for (const fp of task.candidates) {
          if (remainingMs() <= 0) {
            pipelineTimedOut = true;
            break;
          }
          if (totalAcceptedImages >= maxTotalImages || totalOutputBytes >= maxAggregateOutputBytes) {
            aggregateBudgetReached = true;
            break;
          }
          const processed = await fetchAndProcessUrl(fp);
          if (processed) {
            return { task, processed, fp };
          }
        }
        return { task, processed: null, fp: null };
      })
    );

    const byItemId = new Map<string, Record<string, ResolvedPdfImage[]>>();
    const countedUrls = new Set<string>();

    for (const entry of rawResults) {
      if (!entry.processed || !entry.fp) {
        totalSkippedImages++;
        continue;
      }
      const urlKey = entry.fp.url.trim();
      const alreadyCounted = countedUrls.has(urlKey);
      const addedBytes = alreadyCounted ? 0 : entry.processed.outputBytes;

      if (
        totalAcceptedImages + 1 > maxTotalImages ||
        totalOutputBytes + addedBytes > maxAggregateOutputBytes
      ) {
        aggregateBudgetReached = true;
        totalSkippedImages++;
        continue;
      }

      if (!alreadyCounted) {
        countedUrls.add(urlKey);
        totalOutputBytes += addedBytes;
      }
      totalAcceptedImages++;

      let itemMap = byItemId.get(entry.task.itemId);
      if (!itemMap) {
        itemMap = {};
        byItemId.set(entry.task.itemId, itemMap);
      }
      const imgWithMeta: ResolvedPdfImage = {
        ...entry.processed.image,
        alt: entry.fp.altText ?? entry.processed.image.alt,
        caption: entry.fp.caption ?? entry.processed.image.caption,
        sourceMediaId: entry.fp.id ?? entry.processed.image.sourceMediaId,
      };
      itemMap[entry.task.configId] = [imgWithMeta];
    }

    return {
      byItemId,
      totalAcceptedImages,
      totalSkippedImages,
      totalOutputBytes,
      peakConcurrentJobs: sharpQueue.getPeakActiveCount(),
      peakConcurrentFetchJobs: fetchQueue.getPeakActiveCount(),
      peakConcurrentSharpJobs: sharpQueue.getPeakActiveCount(),
      pipelineTimedOut,
      aggregateBudgetReached,
      durationMs: Date.now() - startedAt,
    };
  }
}

export const portfolioImagePipelineService = new PortfolioImagePipelineService();
