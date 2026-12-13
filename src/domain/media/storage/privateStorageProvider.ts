import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { isPreviewRuntime } from '@/src/db/client';
import { isProductionDeployment } from '@/src/lib/config';
import {
  TEST_PRIVATE_STORAGE_DIR,
  isTestIsolationActive,
} from '@/src/lib/testIsolationContext';

export const REQUIRED_PRODUCTION_PRIVATE_BUCKET = 'greathomes-private' as const;
export const DEFAULT_PRIVATE_CACHE_CONTROL = 'private, no-cache, no-store, max-age=0' as const;
export const DEFAULT_LOCAL_PRIVATE_DIR_NAME = '.local-private-storage' as const;

export type PrivateStorageProviderName = 'r2_private' | 'local_private' | 'test_sandbox';
export type PrivateStorageEnvPrefix = 'prod' | 'preview' | 'dev';

export interface PrivateStoragePutOptions {
  readonly contentType: string;
  readonly cacheControl?: string;
  readonly contentDisposition?: string;
  readonly metadata?: Record<string, string>;
  readonly checksumSha256Base64?: string;
}

/**
 * Intentionally excludes any `url` or public URL field so private objects can never
 * be surfaced as browser-accessible R2 URLs.
 */
export interface PrivateStoragePutResult {
  readonly key: string;
  readonly provider: PrivateStorageProviderName;
  readonly sizeBytes: number;
  readonly contentType: string;
  readonly checksumAlgorithm?: 'SHA256';
  readonly checksumSha256Base64?: string;
}

export interface PrivateStorageHeadResult {
  readonly exists: true;
  readonly contentType?: string;
  readonly contentLength?: number;
  readonly etag?: string;
  readonly checksumSha256Base64?: string;
}

export interface PrivateStorageReadStreamResult {
  readonly stream: ReadableStream<Uint8Array>;
  readonly contentType?: string;
  readonly contentLength?: number;
  readonly etag?: string;
}

/**
 * Dedicated server-only private object storage abstraction.
 *
 * Strictly omits `getPublicUrl()` and `getSignedUrl()` so private documents
 * (such as personalised client property portfolio PDFs) are only ever delivered
 * through authenticated server-side streaming routes.
 */
export interface PrivateStorageProvider {
  readonly name: PrivateStorageProviderName;
  readonly envPrefix: PrivateStorageEnvPrefix;
  put(
    key: string,
    buffer: Buffer,
    options: PrivateStoragePutOptions
  ): Promise<PrivateStoragePutResult>;
  read(key: string): Promise<Buffer | null>;
  readStream(key: string): Promise<PrivateStorageReadStreamResult | null>;
  head?(key: string): Promise<PrivateStorageHeadResult | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<boolean>;
}

export interface ResolvedPrivateR2Config {
  readonly accountId: string | null;
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly envPrefix: PrivateStorageEnvPrefix;
}

export interface SafePrivateStorageErrorDiagnostics {
  readonly errorName: string;
  readonly s3ErrorCode?: string;
  readonly httpStatus?: number;
  readonly operation: 'config' | 'put' | 'read' | 'readStream' | 'head' | 'exists' | 'delete';
  readonly provider: PrivateStorageProviderName;
  readonly envPrefix: PrivateStorageEnvPrefix;
}

const KNOWN_ENV_PREFIXES: readonly PrivateStorageEnvPrefix[] = ['prod', 'preview', 'dev'];
const PUBLIC_BUCKET_RESERVED_NAME = 'greathomes-media';
const MAX_PRIVATE_STORAGE_KEY_LENGTH = 512;

function assertServerOnlyRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      'PrivateStorageProvider is server-only and must never be imported or executed in client components.'
    );
  }
}

/**
 * Derives the mandatory environment key prefix (`prod`, `preview`, or `dev`)
 * using the existing deployment environment classification in `src/lib/config.ts`
 * and `src/db/client.ts` so Preview and Production objects can never collide.
 */
export function resolvePrivateStorageEnvPrefix(
  env: NodeJS.ProcessEnv = process.env
): PrivateStorageEnvPrefix {
  if (isProductionDeployment(env)) {
    return 'prod';
  }
  if (isPreviewRuntime(env)) {
    return 'preview';
  }
  return 'dev';
}

/**
 * Returns true when running in Production, Vercel Preview, or an explicit Preview/Staging
 * deployment where private R2 storage MUST fail closed instead of falling back to local disk.
 */
export function isPrivateR2RequiredRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProductionDeployment(env)) {
    return true;
  }
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.APP_ENV || env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  return vercelEnv === 'preview' || appEnv === 'preview' || appEnv === 'staging';
}

export function hasAnyPrivateR2EnvVar(env: NodeJS.ProcessEnv = process.env): boolean {
  const keys = [
    'R2_PRIVATE_ACCOUNT_ID',
    'R2_PRIVATE_ENDPOINT',
    'R2_PRIVATE_BUCKET',
    'R2_PRIVATE_ACCESS_KEY_ID',
    'R2_PRIVATE_SECRET_ACCESS_KEY',
  ] as const;

  return keys.some((k) => typeof env[k] === 'string' && env[k]!.trim().length > 0);
}

/**
 * Validates and normalizes a private object key, rejecting empty, malformed,
 * null-byte, control-character, URL-like, path-traversal, or cross-environment keys,
 * and guaranteeing the active environment prefix (`prod/`, `preview/`, or `dev/`).
 */
export function normalizePrivateStorageKey(
  rawKey: string,
  envPrefix: PrivateStorageEnvPrefix
): string {
  if (typeof rawKey !== 'string') {
    throw new Error('Security violation: Private storage key must be a non-empty string.');
  }

  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > MAX_PRIVATE_STORAGE_KEY_LENGTH) {
    throw new Error('Security violation: Private storage key is empty or exceeds maximum length.');
  }

  if (trimmed.includes('\0') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('Security violation: Private storage key contains disallowed control characters.');
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('://')) {
    throw new Error('Security violation: Private storage key must be an object key, not a URL.');
  }

  if (trimmed.includes('\\')) {
    throw new Error('Security violation: Backslashes are not permitted in private storage keys.');
  }

  if (trimmed.startsWith('/')) {
    throw new Error('Security violation: Private storage key must not start with a leading slash.');
  }

  const segments = trimmed.split('/');
  if (segments.length === 0 || segments.some((seg) => seg.length === 0)) {
    throw new Error('Security violation: Private storage key contains empty path segments.');
  }

  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.includes('..')) {
      throw new Error('Security violation: Private storage key path traversal detected.');
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(seg)) {
      throw new Error('Security violation: Private storage key contains invalid characters.');
    }
  }

  const firstSegment = segments[0] as PrivateStorageEnvPrefix;
  if ((KNOWN_ENV_PREFIXES as readonly string[]).includes(firstSegment)) {
    if (firstSegment !== envPrefix) {
      throw new Error(
        `Security violation: Cross-environment private storage key rejected (expected prefix "${envPrefix}/", received "${firstSegment}/").`
      );
    }
    if (segments.length < 2) {
      throw new Error('Security violation: Private storage key must include an object path after the environment prefix.');
    }
    return segments.join('/');
  }

  return `${envPrefix}/${segments.join('/')}`;
}

/**
 * Redacts private R2 credentials, account IDs, endpoints, and object keys from log/error text.
 */
export function redactPrivateStorageSecrets(
  input: string,
  env: NodeJS.ProcessEnv = process.env,
  extraSensitiveValues: readonly (string | null | undefined)[] = []
): string {
  if (!input || typeof input !== 'string') return '';

  let sanitized = input
    .replace(/https?:\/\/[a-z0-9.-]+\.r2\.cloudflarestorage\.com[^\s'"`]*/gi, '[REDACTED_R2_ENDPOINT]')
    .replace(/https?:\/\/[a-z0-9.-]+\.r2\.dev[^\s'"`]*/gi, '[REDACTED_R2_PUBLIC_URL]')
    .replace(/(X-Amz-Signature|X-Amz-Credential|AWSAccessKeyId)=[^&\s'"`]+/gi, '$1=[REDACTED]');

  const secretCandidates = [
    env.R2_PRIVATE_SECRET_ACCESS_KEY,
    env.R2_PRIVATE_ACCESS_KEY_ID,
    env.R2_PRIVATE_ACCOUNT_ID,
    env.R2_PRIVATE_ENDPOINT,
    ...extraSensitiveValues,
  ];

  for (const rawSecret of secretCandidates) {
    const val = typeof rawSecret === 'string' ? rawSecret.trim() : '';
    if (val.length >= 4) {
      sanitized = sanitized.split(val).join('[REDACTED]');
    }
  }

  return sanitized;
}

/**
 * Extracts a safe, credential-free diagnostic payload from any S3/R2 storage error.
 */
export function extractSafePrivateStorageErrorDiagnostics(
  err: unknown,
  context: {
    operation: SafePrivateStorageErrorDiagnostics['operation'];
    provider: PrivateStorageProviderName;
    envPrefix: PrivateStorageEnvPrefix;
  }
): SafePrivateStorageErrorDiagnostics {
  const errObj = err && typeof err === 'object' ? (err as Record<string, any>) : null;
  const rawName =
    err instanceof Error && typeof err.name === 'string' && err.name.trim()
      ? err.name.trim()
      : typeof errObj?.name === 'string' && errObj.name.trim()
        ? errObj.name.trim()
        : 'PrivateStorageError';

  const rawCode =
    typeof errObj?.Code === 'string' && errObj.Code.trim()
      ? errObj.Code.trim()
      : typeof errObj?.code === 'string' && errObj.code.trim()
        ? errObj.code.trim()
        : undefined;

  const rawStatus =
    typeof errObj?.$metadata?.httpStatusCode === 'number'
      ? errObj.$metadata.httpStatusCode
      : typeof errObj?.statusCode === 'number'
        ? errObj.statusCode
        : undefined;

  return {
    errorName: redactPrivateStorageSecrets(rawName).slice(0, 80),
    ...(rawCode ? { s3ErrorCode: redactPrivateStorageSecrets(rawCode).slice(0, 80) } : {}),
    ...(typeof rawStatus === 'number' ? { httpStatus: rawStatus } : {}),
    operation: context.operation,
    provider: context.provider,
    envPrefix: context.envPrefix,
  };
}

function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as Record<string, any>;
  const status = e.$metadata?.httpStatusCode ?? e.statusCode;
  const code = String(e.name || e.Code || e.code || '').toLowerCase();
  return status === 404 || code === 'nosuchkey' || code === 'notfound';
}

/**
 * Validates and resolves private Cloudflare R2 configuration strictly from `R2_PRIVATE_*`
 * environment variables. Never falls back to public `S3_*` or `R2_*` variables.
 */
export function resolvePrivateR2Config(
  env: NodeJS.ProcessEnv = process.env
): ResolvedPrivateR2Config {
  assertServerOnlyRuntime();

  const accountIdRaw = (env.R2_PRIVATE_ACCOUNT_ID || '').trim();
  const endpointRaw = (env.R2_PRIVATE_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (env.R2_PRIVATE_BUCKET || '').trim();
  const accessKeyId = (env.R2_PRIVATE_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.R2_PRIVATE_SECRET_ACCESS_KEY || '').trim();
  const region = (env.R2_PRIVATE_REGION || 'auto').trim() || 'auto';
  const envPrefix = resolvePrivateStorageEnvPrefix(env);

  const missing: string[] = [];
  if (!bucket) missing.push('R2_PRIVATE_BUCKET');
  if (!accessKeyId) missing.push('R2_PRIVATE_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_PRIVATE_SECRET_ACCESS_KEY');
  if (!endpointRaw && !accountIdRaw) {
    missing.push('R2_PRIVATE_ENDPOINT (or R2_PRIVATE_ACCOUNT_ID)');
  }

  if (missing.length > 0) {
    throw new Error(
      `[PrivateStorageProvider] Private R2 configuration is incomplete. Missing required server-only environment variables: ${missing.join(', ')}. Refusing to fall back to public S3 storage or local disk.`
    );
  }

  if (accountIdRaw && !/^[a-z0-9]{16,64}$/i.test(accountIdRaw)) {
    throw new Error(
      '[PrivateStorageProvider] R2_PRIVATE_ACCOUNT_ID format is invalid (expected 16–64 alphanumeric characters).'
    );
  }

  const endpoint = endpointRaw || `https://${accountIdRaw}.r2.cloudflarestorage.com`;

  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new Error('[PrivateStorageProvider] R2_PRIVATE_ENDPOINT is not a valid URL.');
  }

  if (parsedEndpoint.protocol !== 'https:') {
    throw new Error('[PrivateStorageProvider] R2_PRIVATE_ENDPOINT must use HTTPS.');
  }

  const hostLower = parsedEndpoint.hostname.toLowerCase();
  if (hostLower.endsWith('.r2.dev')) {
    throw new Error(
      '[PrivateStorageProvider] Security violation: R2_PRIVATE_ENDPOINT must be the private S3 API endpoint (*.r2.cloudflarestorage.com), never a public *.r2.dev URL.'
    );
  }

  if (accountIdRaw) {
    const expectedPrefix = `${accountIdRaw.toLowerCase()}.`;
    if (!hostLower.startsWith(expectedPrefix)) {
      throw new Error(
        '[PrivateStorageProvider] Configuration mismatch: R2_PRIVATE_ENDPOINT hostname does not match R2_PRIVATE_ACCOUNT_ID.'
      );
    }
  }

  // Enforce bucket collision protection against public media buckets
  const publicBuckets = new Set(
    [
      PUBLIC_BUCKET_RESERVED_NAME,
      (env.S3_BUCKET || '').trim().toLowerCase(),
      (env.R2_BUCKET || '').trim().toLowerCase(),
    ].filter(Boolean)
  );

  if (publicBuckets.has(bucket.toLowerCase())) {
    throw new Error(
      '[PrivateStorageProvider] Security violation: R2_PRIVATE_BUCKET must not equal the public media bucket (S3_BUCKET / R2_BUCKET / greathomes-media).'
    );
  }

  // Enforce canonical private bucket name in production deployments
  if (
    isProductionDeployment(env) &&
    bucket !== REQUIRED_PRODUCTION_PRIVATE_BUCKET
  ) {
    throw new Error(
      `[PrivateStorageProvider] Production configuration error: R2_PRIVATE_BUCKET must be "${REQUIRED_PRODUCTION_PRIVATE_BUCKET}".`
    );
  }

  return {
    accountId: accountIdRaw || null,
    endpoint: `${parsedEndpoint.origin}`,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    envPrefix,
  };
}

/**
 * Dedicated Private Cloudflare R2 Storage Provider.
 *
 * Instantiates its own isolated AWS S3Client bound exclusively to `R2_PRIVATE_*`
 * credentials and the private `greathomes-private` bucket. Never exposes public URLs.
 */
export class PrivateR2StorageProvider implements PrivateStorageProvider {
  public readonly name = 'r2_private' as const;
  public readonly envPrefix: PrivateStorageEnvPrefix;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly endpointForRedaction: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    assertServerOnlyRuntime();
    const config = resolvePrivateR2Config(env);
    this.bucket = config.bucket;
    this.envPrefix = config.envPrefix;
    this.endpointForRedaction = config.endpoint;

    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }

  private wrapRedactedError(
    err: unknown,
    operation: SafePrivateStorageErrorDiagnostics['operation'],
    key?: string
  ): Error {
    const diag = extractSafePrivateStorageErrorDiagnostics(err, {
      operation,
      provider: this.name,
      envPrefix: this.envPrefix,
    });
    const safeMsg = redactPrivateStorageSecrets(
      `[PrivateR2StorageProvider] ${operation} failed (${diag.s3ErrorCode || diag.errorName}${diag.httpStatus ? `, HTTP ${diag.httpStatus}` : ''}).`,
      process.env,
      [this.endpointForRedaction, key]
    );
    const wrapped = new Error(safeMsg);
    (wrapped as any).diagnostics = diag;
    return wrapped;
  }

  public async put(
    key: string,
    buffer: Buffer,
    options: PrivateStoragePutOptions
  ): Promise<PrivateStoragePutResult> {
    assertServerOnlyRuntime();
    if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
      throw new Error('[PrivateR2StorageProvider] Cannot upload an empty buffer.');
    }
    if (!options?.contentType || !options.contentType.trim()) {
      throw new Error('[PrivateR2StorageProvider] contentType is required for private object uploads.');
    }

    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);
    const cacheControl = options.cacheControl?.trim() || DEFAULT_PRIVATE_CACHE_CONTROL;
    const expectedChecksumBase64 =
      options.checksumSha256Base64?.trim() ||
      crypto.createHash('sha256').update(buffer).digest('base64');

    try {
      const putRes = await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
          Body: buffer,
          ContentType: options.contentType.trim(),
          CacheControl: cacheControl,
          ChecksumAlgorithm: 'SHA256',
          ChecksumSHA256: expectedChecksumBase64,
          ...(options.contentDisposition ? { ContentDisposition: options.contentDisposition } : {}),
          ...(options.metadata ? { Metadata: options.metadata } : {}),
        })
      );

      const echoedChecksum =
        typeof putRes.ChecksumSHA256 === 'string' && putRes.ChecksumSHA256.trim()
          ? putRes.ChecksumSHA256.trim()
          : undefined;

      if (echoedChecksum) {
        const expectedBuf = Buffer.from(expectedChecksumBase64, 'utf8');
        const echoedBuf = Buffer.from(echoedChecksum, 'utf8');
        if (
          expectedBuf.byteLength !== echoedBuf.byteLength ||
          !crypto.timingSafeEqual(expectedBuf, echoedBuf)
        ) {
          throw new Error(
            '[PrivateR2StorageProvider] Uploaded object SHA-256 checksum mismatch.'
          );
        }
      }

      return {
        key: normalizedKey,
        provider: this.name,
        sizeBytes: buffer.byteLength,
        contentType: options.contentType.trim(),
        checksumAlgorithm: 'SHA256',
        checksumSha256Base64: echoedChecksum ?? expectedChecksumBase64,
      };
    } catch (err) {
      throw this.wrapRedactedError(err, 'put', normalizedKey);
    }
  }

  public async read(key: string): Promise<Buffer | null> {
    assertServerOnlyRuntime();
    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);

    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
        })
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return null;
      }
      throw this.wrapRedactedError(err, 'read', normalizedKey);
    }
  }

  public async readStream(key: string): Promise<PrivateStorageReadStreamResult | null> {
    assertServerOnlyRuntime();
    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);

    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
        })
      );
      if (!res.Body) return null;

      let webStream: ReadableStream<Uint8Array>;
      if (typeof (res.Body as any).transformToWebStream === 'function') {
        webStream = (res.Body as any).transformToWebStream() as ReadableStream<Uint8Array>;
      } else if (res.Body instanceof Readable) {
        webStream = Readable.toWeb(res.Body) as unknown as ReadableStream<Uint8Array>;
      } else {
        const bytes = await res.Body.transformToByteArray();
        webStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(bytes));
            controller.close();
          },
        });
      }

      return {
        stream: webStream,
        contentType: res.ContentType,
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : undefined,
        etag: res.ETag,
      };
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return null;
      }
      throw this.wrapRedactedError(err, 'readStream', normalizedKey);
    }
  }

  public async head(key: string): Promise<PrivateStorageHeadResult | null> {
    assertServerOnlyRuntime();
    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);

    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
          ChecksumMode: 'ENABLED',
        })
      );
      return {
        exists: true,
        contentType: res.ContentType,
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : undefined,
        etag: res.ETag,
        checksumSha256Base64:
          typeof res.ChecksumSHA256 === 'string' && res.ChecksumSHA256.trim()
            ? res.ChecksumSHA256.trim()
            : undefined,
      };
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return null;
      }
      throw this.wrapRedactedError(err, 'head', normalizedKey);
    }
  }

  public async exists(key: string): Promise<boolean> {
    assertServerOnlyRuntime();
    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);

    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
        })
      );
      return true;
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return false;
      }
      throw this.wrapRedactedError(err, 'exists', normalizedKey);
    }
  }

  public async delete(key: string): Promise<boolean> {
    assertServerOnlyRuntime();
    const normalizedKey = normalizePrivateStorageKey(key, this.envPrefix);

    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: normalizedKey,
        })
      );
      return true;
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return false;
      }
      throw this.wrapRedactedError(err, 'delete', normalizedKey);
    }
  }
}

/**
 * Development-Only Local Private Storage Provider.
 *
 * Stores private objects strictly outside `public/` (default `.local-private-storage/`)
 * so Next.js static file serving can NEVER expose private documents at `/uploads/...`.
 */
export class LocalPrivateStorageProvider implements PrivateStorageProvider {
  public readonly name: PrivateStorageProviderName;
  public readonly envPrefix: PrivateStorageEnvPrefix;
  private readonly baseDir: string;

  constructor(options?: {
    baseDir?: string;
    envPrefix?: PrivateStorageEnvPrefix;
    providerName?: 'local_private' | 'test_sandbox';
    allowOutsideDevCheck?: boolean;
  }) {
    assertServerOnlyRuntime();

    const isSandbox = options?.providerName === 'test_sandbox';
    if (!isSandbox && !options?.allowOutsideDevCheck && isPrivateR2RequiredRuntime()) {
      throw new Error(
        '[PrivateStorageProvider] LocalPrivateStorageProvider is strictly prohibited in production and Vercel Preview. Configure R2_PRIVATE_* credentials.'
      );
    }

    const resolvedBaseDir = path.resolve(
      options?.baseDir || path.join(process.cwd(), DEFAULT_LOCAL_PRIVATE_DIR_NAME)
    );
    const publicDir = path.resolve(process.cwd(), 'public');
    const publicDirWithSep = publicDir.endsWith(path.sep) ? publicDir : `${publicDir}${path.sep}`;

    if (resolvedBaseDir === publicDir || resolvedBaseDir.startsWith(publicDirWithSep)) {
      throw new Error(
        '[PrivateStorageProvider] Security violation: Local private storage directory must never be inside public/.'
      );
    }

    this.baseDir = resolvedBaseDir;
    this.envPrefix = options?.envPrefix ?? resolvePrivateStorageEnvPrefix();
    this.name = options?.providerName ?? 'local_private';
  }

  public getBaseDirectory(): string {
    return this.baseDir;
  }

  private resolveSafeFilePath(rawKey: string): { normalizedKey: string; filePath: string } {
    const normalizedKey = normalizePrivateStorageKey(rawKey, this.envPrefix);
    const resolved = path.resolve(this.baseDir, normalizedKey);
    const baseWithSep = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : `${this.baseDir}${path.sep}`;

    if (resolved !== this.baseDir && !resolved.startsWith(baseWithSep)) {
      throw new Error('Security violation: Private local storage path traversal detected.');
    }

    return { normalizedKey, filePath: resolved };
  }

  public async put(
    key: string,
    buffer: Buffer,
    options: PrivateStoragePutOptions
  ): Promise<PrivateStoragePutResult> {
    assertServerOnlyRuntime();
    if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
      throw new Error('[LocalPrivateStorageProvider] Cannot upload an empty buffer.');
    }
    if (!options?.contentType || !options.contentType.trim()) {
      throw new Error('[LocalPrivateStorageProvider] contentType is required.');
    }

    const { normalizedKey, filePath } = this.resolveSafeFilePath(key);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    await fs.promises.writeFile(filePath, buffer, { mode: 0o600 });

    return {
      key: normalizedKey,
      provider: this.name,
      sizeBytes: buffer.byteLength,
      contentType: options.contentType.trim(),
    };
  }

  public async read(key: string): Promise<Buffer | null> {
    assertServerOnlyRuntime();
    const { filePath } = this.resolveSafeFilePath(key);
    if (!fs.existsSync(filePath)) {
      return null;
    }
    return fs.promises.readFile(filePath);
  }

  public async readStream(key: string): Promise<PrivateStorageReadStreamResult | null> {
    assertServerOnlyRuntime();
    const { filePath } = this.resolveSafeFilePath(key);
    if (!fs.existsSync(filePath)) {
      return null;
    }
    const stat = await fs.promises.stat(filePath);
    const nodeStream = fs.createReadStream(filePath);
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;

    return {
      stream: webStream,
      contentLength: stat.size,
    };
  }

  public async head(key: string): Promise<PrivateStorageHeadResult | null> {
    assertServerOnlyRuntime();
    const { filePath } = this.resolveSafeFilePath(key);
    try {
      const stat = await fs.promises.stat(filePath);
      return {
        exists: true,
        contentLength: stat.size,
      };
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  public async exists(key: string): Promise<boolean> {
    assertServerOnlyRuntime();
    const { filePath } = this.resolveSafeFilePath(key);
    return fs.existsSync(filePath);
  }

  public async delete(key: string): Promise<boolean> {
    assertServerOnlyRuntime();
    const { filePath } = this.resolveSafeFilePath(key);
    if (!fs.existsSync(filePath)) {
      return false;
    }
    await fs.promises.unlink(filePath);
    return true;
  }
}

/**
 * Isolated Test Sandbox Private Storage Provider.
 *
 * Writes exclusively to `/tmp/gh-media-test-sandbox/private-storage` and NEVER
 * touches live Cloudflare R2 buckets.
 */
export class TestSandboxPrivateStorageProvider extends LocalPrivateStorageProvider {
  constructor(envPrefix?: PrivateStorageEnvPrefix) {
    if (!fs.existsSync(TEST_PRIVATE_STORAGE_DIR)) {
      fs.mkdirSync(TEST_PRIVATE_STORAGE_DIR, { recursive: true, mode: 0o700 });
    }
    super({
      baseDir: TEST_PRIVATE_STORAGE_DIR,
      envPrefix: envPrefix ?? resolvePrivateStorageEnvPrefix(),
      providerName: 'test_sandbox',
      allowOutsideDevCheck: true,
    });
  }
}

let cachedPrivateProvider: PrivateStorageProvider | null = null;
let cachedTestPrivateProvider: PrivateStorageProvider | null = null;

/**
 * Clears cached singleton providers (strictly for unit/security test isolation).
 */
export function resetPrivateStorageProviderForTesting(): void {
  cachedPrivateProvider = null;
  cachedTestPrivateProvider = null;
}

/**
 * Returns the process-wide cached PrivateStorageProvider singleton, completely
 * independent of the public `getStorageProvider()` singleton.
 *
 * Routing rules:
 * 1. Test isolation active (`MEDIA_TEST_ISOLATED=true` / sandbox): `TestSandboxPrivateStorageProvider`.
 * 2. Production or Vercel Preview/Staging: `PrivateR2StorageProvider` (fails closed if credentials missing).
 * 3. Local dev with any `R2_PRIVATE_*` variable set: `PrivateR2StorageProvider` (fails loudly on partial config).
 * 4. Pure local development with no `R2_PRIVATE_*` vars: `LocalPrivateStorageProvider` (`.local-private-storage/`).
 */
export function getPrivateStorageProvider(): PrivateStorageProvider {
  assertServerOnlyRuntime();

  if (isTestIsolationActive()) {
    if (!cachedTestPrivateProvider) {
      cachedTestPrivateProvider = new TestSandboxPrivateStorageProvider();
    }
    return cachedTestPrivateProvider;
  }

  if (cachedPrivateProvider) {
    return cachedPrivateProvider;
  }

  if (isPrivateR2RequiredRuntime() || hasAnyPrivateR2EnvVar()) {
    cachedPrivateProvider = new PrivateR2StorageProvider();
    return cachedPrivateProvider;
  }

  cachedPrivateProvider = new LocalPrivateStorageProvider();
  return cachedPrivateProvider;
}
