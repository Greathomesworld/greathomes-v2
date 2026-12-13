import type { PortfolioPdfLayoutFormat } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import {
  getDimensionBoundsForSlot,
  getPrimaryJpegQualityForSlot,
  type PortfolioImageSlotRole,
  type SupportedPdfInputImageFormat,
} from './portfolioImagePolicy';
import {
  extractFirstPartyR2StorageKey,
  getAllowedFirstPartyRemoteHosts,
} from './portfolioImageSourceResolver';

export const PORTFOLIO_IMAGE_VARIANT_PIPELINE_VERSION = 'v2-p0_3' as const;
export const DEFAULT_VARIANT_CACHE_MAX_BYTES = 64 * 1024 * 1024; // 64 MB
export const DEFAULT_VARIANT_CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutes

export interface CatalogImageVariantCacheKeyInput {
  readonly rawUrl: string;
  readonly sourceUpdatedAt?: string | null;
  readonly sourceVersion?: string | null;
  readonly slotRole: PortfolioImageSlotRole;
  readonly format: PortfolioPdfLayoutFormat;
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly jpegQuality?: number;
  readonly maxSingleOutputBytes?: number;
  readonly pipelineVersion?: string;
}

export interface CachedCatalogImageVariantPayload {
  readonly buffer: Buffer;
  readonly width: number;
  readonly height: number;
  readonly inputFormat: SupportedPdfInputImageFormat;
  readonly inputWidth: number;
  readonly inputHeight: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly usedRetryQuality: boolean;
}

interface VariantCacheEntry {
  readonly payload: CachedCatalogImageVariantPayload;
  readonly byteLength: number;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export interface PortfolioImageVariantCacheStats {
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly expirations: number;
  readonly singleFlightJoins: number;
  readonly bypassedUnsafeOrPrivate: number;
  readonly currentBytes: number;
  readonly entryCount: number;
  readonly maxBytes: number;
  readonly ttlMs: number;
}

const SIGNED_OR_SECRET_QUERY_REGEX =
  /(?:^|[?&])(token|sig|signature|x-amz-signature|x-amz-credential|awsaccesskeyid|expires|x-amz-security-token)=/i;

const PRIVATE_OR_SENSITIVE_PATH_REGEX =
  /(?:greathomes-private|preview\/portfolios\/|prod\/portfolios\/|dev\/portfolios\/|\/api\/admin\/portfolios\/|\/brochure\/download)/i;

/**
 * Verifies strictly that an image URL is a cache-safe, public catalog media URL
 * containing zero signed tokens, credentials, client PII, or private document paths.
 */
export function isCacheablePublicCatalogImageUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  if (SIGNED_OR_SECRET_QUERY_REGEX.test(trimmed)) return false;
  if (PRIVATE_OR_SENSITIVE_PATH_REGEX.test(trimmed)) return false;
  if (/^(?:data:|blob:|javascript:|file:|ftp:)/i.test(trimmed)) return false;

  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    return !trimmed.includes('?');
  }

  if (trimmed.startsWith('media/') || trimmed.startsWith('/media/')) {
    return !trimmed.includes('?');
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.search && parsed.search.length > 0) {
      // Allow only non-sensitive version query params (v, t, updatedAt) and reject unknown tokens
      const allowedParams = new Set(['v', 'ver', 'version', 't', 'updatedat', 'updated_at']);
      for (const [k] of parsed.searchParams.entries()) {
        if (!allowedParams.has(k.toLowerCase())) {
          return false;
        }
      }
    }
    const hosts = getAllowedFirstPartyRemoteHosts();
    return hosts.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeSourceIdentityForCache(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    return `local:${trimmed.split('?')[0].replace(/^\/+/, '')}`;
  }
  const r2Key = extractFirstPartyR2StorageKey(trimmed);
  if (r2Key) {
    return `r2:${r2Key}`;
  }
  try {
    const parsed = new URL(trimmed);
    return `https:${parsed.hostname.toLowerCase()}${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

/**
 * Builds a collision-free cache key scoped strictly to public catalog image properties:
 * source identity + version/updatedAt + slotRole + targetFormat + bounds + quality + pipeline version.
 * Never includes portfolio IDs, client IDs, PII, advisor notes, or price overrides.
 */
export function buildCatalogImageVariantCacheKey(
  input: CatalogImageVariantCacheKeyInput
): string | null {
  if (!isCacheablePublicCatalogImageUrl(input.rawUrl)) {
    return null;
  }

  const normalizedSource = normalizeSourceIdentityForCache(input.rawUrl);
  const versionToken =
    (input.sourceUpdatedAt && input.sourceUpdatedAt.trim()) ||
    (input.sourceVersion && input.sourceVersion.trim()) ||
    'unversioned';
  const defaultBounds = getDimensionBoundsForSlot(input.slotRole, input.format);
  const maxW = input.maxWidth ?? defaultBounds.maxWidth;
  const maxH = input.maxHeight ?? defaultBounds.maxHeight;
  const quality =
    input.jpegQuality ?? getPrimaryJpegQualityForSlot(input.slotRole, input.format);
  const capBytes = input.maxSingleOutputBytes ?? 0;
  const pipelineVer = input.pipelineVersion ?? PORTFOLIO_IMAGE_VARIANT_PIPELINE_VERSION;

  return [
    pipelineVer,
    input.format,
    input.slotRole,
    `${maxW}x${maxH}`,
    `q${quality}`,
    `cap${capBytes}`,
    normalizedSource,
    `ver=${versionToken}`,
  ].join('|');
}

/**
 * Bounded LRU + TTL + single-flight in-memory cache strictly for processed
 * public catalog JPEG variants (default 64 MB, 12-min TTL).
 */
export class PortfolioImageVariantCache {
  private readonly maxBytes: number;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly entries = new Map<string, VariantCacheEntry>();
  private readonly inFlight = new Map<
    string,
    Promise<CachedCatalogImageVariantPayload | null>
  >();

  private currentBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private expirations = 0;
  private singleFlightJoins = 0;
  private bypassedUnsafeOrPrivate = 0;

  constructor(options?: {
    readonly maxBytes?: number;
    readonly ttlMs?: number;
    readonly nowFn?: () => number;
  }) {
    if (typeof window !== 'undefined') {
      throw new Error(
        'PortfolioImageVariantCache is server-only and must never run in browser clients.'
      );
    }
    this.maxBytes = Math.max(64 * 1024, options?.maxBytes ?? DEFAULT_VARIANT_CACHE_MAX_BYTES);
    this.ttlMs = Math.max(1_000, options?.ttlMs ?? DEFAULT_VARIANT_CACHE_TTL_MS);
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public recordBypassedUnsafeOrPrivate(): void {
    this.bypassedUnsafeOrPrivate++;
  }

  private deleteEntry(key: string, countAs: 'eviction' | 'expiration' | 'none'): void {
    const existing = this.entries.get(key);
    if (!existing) return;
    this.entries.delete(key);
    this.currentBytes = Math.max(0, this.currentBytes - existing.byteLength);
    if (countAs === 'eviction') this.evictions++;
    if (countAs === 'expiration') this.expirations++;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.deleteEntry(key, 'expiration');
      }
    }
  }

  public get(key: string): CachedCatalogImageVariantPayload | null {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }

    const nowMs = this.nowFn();
    if (entry.expiresAtMs <= nowMs) {
      this.deleteEntry(key, 'expiration');
      this.misses++;
      return null;
    }

    // Refresh LRU recency
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits++;
    return entry.payload;
  }

  public set(key: string, payload: CachedCatalogImageVariantPayload): boolean {
    if (!Buffer.isBuffer(payload.buffer) || payload.buffer.byteLength <= 0) {
      return false;
    }
    const entryBytes = payload.buffer.byteLength;
    if (entryBytes > this.maxBytes) {
      return false;
    }

    const nowMs = this.nowFn();
    this.pruneExpired(nowMs);

    if (this.entries.has(key)) {
      this.deleteEntry(key, 'none');
    }

    while (this.currentBytes + entryBytes > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      if (typeof oldestKey !== 'string') break;
      this.deleteEntry(oldestKey, 'eviction');
    }

    if (this.currentBytes + entryBytes > this.maxBytes) {
      return false;
    }

    this.entries.set(key, {
      payload,
      byteLength: entryBytes,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
    });
    this.currentBytes += entryBytes;
    return true;
  }

  public async getOrCompute(
    key: string,
    computeFn: () => Promise<CachedCatalogImageVariantPayload | null>
  ): Promise<{
    readonly payload: CachedCatalogImageVariantPayload | null;
    readonly cacheStatus: 'hit' | 'miss' | 'single_flight';
  }> {
    const cached = this.get(key);
    if (cached) {
      return { payload: cached, cacheStatus: 'hit' };
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      this.singleFlightJoins++;
      const payload = await pending;
      return { payload, cacheStatus: 'single_flight' };
    }

    const taskPromise = (async () => {
      const result = await computeFn();
      if (result) {
        this.set(key, result);
      }
      return result;
    })();

    this.inFlight.set(key, taskPromise);
    try {
      const payload = await taskPromise;
      return { payload, cacheStatus: 'miss' };
    } finally {
      this.inFlight.delete(key);
    }
  }

  public clear(): void {
    this.entries.clear();
    this.inFlight.clear();
    this.currentBytes = 0;
  }

  public resetStats(): void {
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.expirations = 0;
    this.singleFlightJoins = 0;
    this.bypassedUnsafeOrPrivate = 0;
  }

  public getStats(): PortfolioImageVariantCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      singleFlightJoins: this.singleFlightJoins,
      bypassedUnsafeOrPrivate: this.bypassedUnsafeOrPrivate,
      currentBytes: this.currentBytes,
      entryCount: this.entries.size,
      maxBytes: this.maxBytes,
      ttlMs: this.ttlMs,
    };
  }
}

const globalForImageVariantCache = globalThis as unknown as {
  __gh_portfolio_image_variant_cache?: PortfolioImageVariantCache;
};

export function getGlobalPortfolioImageVariantCache(): PortfolioImageVariantCache {
  if (!globalForImageVariantCache.__gh_portfolio_image_variant_cache) {
    globalForImageVariantCache.__gh_portfolio_image_variant_cache =
      new PortfolioImageVariantCache();
  }
  return globalForImageVariantCache.__gh_portfolio_image_variant_cache;
}
