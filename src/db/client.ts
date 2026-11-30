import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

export const KNOWN_PRODUCTION_COMPUTE_IDS = [
  'ep-royal-smoke-b3uti4fv',
] as const;

const globalForDb = globalThis as unknown as {
  __ghPgPool?: Pool | null;
  __ghDbInstance?: DrizzleDb | null;
};

let pool: Pool | null = globalForDb.__ghPgPool ?? null;
let dbInstance: DrizzleDb | null = globalForDb.__ghDbInstance ?? null;

export type DatabaseConnectionSource = 'PREVIEW_DATABASE_URL' | 'DATABASE_URL' | null;
export type DatabaseRuntimeEnvironment =
  | 'ai-studio'
  | 'preview'
  | 'staging'
  | 'production'
  | 'development'
  | 'test';

export interface ResolvedDatabaseConnection {
  url: string | null;
  source: DatabaseConnectionSource;
  expectedEnvVar: 'PREVIEW_DATABASE_URL' | 'DATABASE_URL';
  environment: DatabaseRuntimeEnvironment;
}

function sanitizeConnectionString(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function redactConnectionSecrets(input: string): string {
  if (!input || typeof input !== 'string') return '';
  return input.replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[REDACTED_DATABASE_URL]');
}

/**
 * Explicitly detects AI Studio Cloud Run sandbox/preview runtimes via K_SERVICE prefix
 * (e.g., ais-dev-*, ais-pre-*). Case-insensitive and trimmed.
 */
export function isAiStudioRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  const kService = (env.K_SERVICE || '').trim();
  return /^ais-(dev|pre)-/i.test(kService);
}

/**
 * True for AI Studio sandbox/preview, Vercel Preview, and explicit preview/staging runtimes.
 */
export function isPreviewRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isAiStudioRuntime(env)) {
    return true;
  }
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.APP_ENV || env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  return vercelEnv === 'preview' || appEnv === 'preview' || appEnv === 'staging';
}

/**
 * True ONLY when running in an actual Production deployment.
 * AI Studio, Preview, staging, development, test, and local sandboxes always return false.
 * Preview/Staging/AI Studio detection strictly takes precedence over generic NODE_ENV.
 */
export function isProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isAiStudioRuntime(env) || isPreviewRuntime(env)) {
    return false;
  }

  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.APP_ENV || env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();

  if (vercelEnv === 'production' || appEnv === 'production') {
    return true;
  }
  if (vercelEnv === 'development' || appEnv === 'development') {
    return false;
  }
  return nodeEnv === 'production';
}

export function isPreviewOrProdDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.APP_ENV || env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();

  if (isProductionRuntime(env)) {
    return true;
  }

  // Explicit deployment flags are always preview/prod even under NODE_ENV=test
  if (vercelEnv === 'preview' || appEnv === 'preview' || appEnv === 'staging') {
    return true;
  }

  // AI Studio runtime is a preview deployment (while still permitting isolated NODE_ENV=test unit runs)
  if (isAiStudioRuntime(env)) {
    return nodeEnv !== 'test';
  }

  return false;
}

/**
 * Single centralized database connection resolver.
 *
 * Routing rules:
 * - AI Studio / Preview / Staging: PREVIEW_DATABASE_URL exclusively. Never falls back to DATABASE_URL.
 * - Production: DATABASE_URL exclusively. Ignores PREVIEW_DATABASE_URL.
 * - Local Development / Test: preserves existing DATABASE_URL behavior.
 */
export function resolveDatabaseConnection(
  env: NodeJS.ProcessEnv = process.env
): ResolvedDatabaseConnection {
  const appEnv = (env.APP_ENV || env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();

  if (isPreviewRuntime(env)) {
    const previewUrl = sanitizeConnectionString(env.PREVIEW_DATABASE_URL);
    const environment: DatabaseRuntimeEnvironment = isAiStudioRuntime(env)
      ? 'ai-studio'
      : appEnv === 'staging'
        ? 'staging'
        : 'preview';
    return {
      url: previewUrl,
      source: previewUrl ? 'PREVIEW_DATABASE_URL' : null,
      expectedEnvVar: 'PREVIEW_DATABASE_URL',
      environment,
    };
  }

  if (isProductionRuntime(env)) {
    const prodUrl = sanitizeConnectionString(env.DATABASE_URL);
    return {
      url: prodUrl,
      source: prodUrl ? 'DATABASE_URL' : null,
      expectedEnvVar: 'DATABASE_URL',
      environment: 'production',
    };
  }

  const localUrl = sanitizeConnectionString(env.DATABASE_URL);
  return {
    url: localUrl,
    source: localUrl ? 'DATABASE_URL' : null,
    expectedEnvVar: 'DATABASE_URL',
    environment: nodeEnv === 'test' ? 'test' : 'development',
  };
}

export function isProductionComputeHost(connectionString: string): boolean {
  if (!connectionString || typeof connectionString !== 'string') return false;
  try {
    const parsed = new URL(connectionString.trim());
    const hostname = parsed.hostname.toLowerCase();
    return KNOWN_PRODUCTION_COMPUTE_IDS.some((prodId) =>
      hostname.includes(prodId.toLowerCase())
    );
  } catch {
    return false;
  }
}

/**
 * Blocks non-production runtimes (AI Studio sandbox/preview, Vercel Preview, staging, local dev, tests)
 * from ever opening a PostgreSQL pool against the known Production Neon compute endpoint.
 */
export function assertDatabaseTargetSafety(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (!isProductionRuntime(env) && isProductionComputeHost(connectionString)) {
    const expectedVar = isPreviewRuntime(env) ? 'PREVIEW_DATABASE_URL' : 'DATABASE_URL';
    const err = new Error(
      `FATAL SAFETY GUARD: Refusing to connect a non-production runtime to the Production Neon compute endpoint. Point ${expectedVar} to an isolated development or preview Neon branch.`
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'PERSISTENCE_UNAVAILABLE';
    throw err;
  }
}

export function isPostgresRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const resolved = resolveDatabaseConnection(env);
  const isBuildPhase = env.NEXT_PHASE === 'phase-production-build' && !resolved.url;
  if (isBuildPhase) {
    return false;
  }
  if (isPreviewOrProdDeployment(env)) {
    return true;
  }
  const provider = (env.PERSISTENCE_PROVIDER || '').trim().toLowerCase();
  if (provider === 'memory') {
    return false;
  }
  return provider === 'postgres';
}

/**
 * Single centralized persistence provider policy for all application modules.
 *
 * Rules:
 * 1. Rejects unsupported PERSISTENCE_PROVIDER values everywhere.
 * 2. AI Studio / Preview / Staging / Production fail closed: memory mode is prohibited, and PostgreSQL
 *    is always enabled using the environment-isolated connection variable.
 * 3. Local Development & Test:
 *    - PERSISTENCE_PROVIDER=postgres -> PostgreSQL (requires the resolved database URL).
 *    - PERSISTENCE_PROVIDER=memory   -> Memory (permitted in dev/test only).
 *    - PERSISTENCE_PROVIDER omitted  -> PostgreSQL whenever the resolved database URL is present,
 *      otherwise Memory.
 */
export function isPostgresPersistenceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const provider = (env.PERSISTENCE_PROVIDER || '').trim().toLowerCase();
  const resolved = resolveDatabaseConnection(env);
  const hasDatabaseUrl = Boolean(resolved.url);
  const isPreviewOrProd = isPreviewOrProdDeployment(env);
  const isBuildPhase = env.NEXT_PHASE === 'phase-production-build' && !hasDatabaseUrl;

  if (provider !== '' && provider !== 'postgres' && provider !== 'memory') {
    throw new Error(
      'FATAL: Unsupported PERSISTENCE_PROVIDER configuration. Expected "postgres" or "memory".'
    );
  }

  if (provider === 'memory') {
    if (isPreviewOrProd && !isBuildPhase) {
      throw new Error(
        'FATAL: PERSISTENCE_PROVIDER=memory is strictly prohibited in Preview and Production environments.'
      );
    }
    return false;
  }

  if (isPreviewOrProd) {
    if (isBuildPhase) {
      return false;
    }
    return true;
  }

  if (provider === 'postgres') {
    return true;
  }

  return hasDatabaseUrl;
}

export function resetDbInstanceForTesting(): void {
  pool = null;
  dbInstance = null;
  globalForDb.__ghPgPool = null;
  globalForDb.__ghDbInstance = null;
}

export function getDb() {
  const isPreviewOrProd = isPreviewOrProdDeployment();
  const provider = (process.env.PERSISTENCE_PROVIDER || '').trim().toLowerCase();

  if (provider !== '' && provider !== 'postgres' && provider !== 'memory') {
    throw new Error(
      'FATAL: Unsupported PERSISTENCE_PROVIDER configuration. Expected "postgres" or "memory".'
    );
  }

  if (provider === 'memory') {
    if (isPreviewOrProd && process.env.NEXT_PHASE !== 'phase-production-build') {
      throw new Error(
        'FATAL: PERSISTENCE_PROVIDER=memory is strictly prohibited in Preview and Production environments.'
      );
    }
    return null;
  }
  if (!dbInstance && globalForDb.__ghDbInstance) {
    pool = globalForDb.__ghPgPool ?? null;
    dbInstance = globalForDb.__ghDbInstance;
  }
  const postgresRequired = isPostgresRequired();
  if (!dbInstance) {
    const resolved = resolveDatabaseConnection();
    let connectionString = resolved.url;
    if (!connectionString) {
      if (postgresRequired) {
        if (resolved.expectedEnvVar === 'PREVIEW_DATABASE_URL') {
          throw new Error(
            `FATAL: PostgreSQL PREVIEW_DATABASE_URL is required in ${resolved.environment} environment. Fallback to DATABASE_URL or in-memory mode is disabled.`
          );
        }
        throw new Error(
          `FATAL: PostgreSQL DATABASE_URL is required in ${resolved.environment} environment or when PERSISTENCE_PROVIDER=postgres. Silent fallback to in-memory mode is disabled.`
        );
      }
      return null;
    }

    // Fail closed before opening any socket or creating a Pool if a non-production runtime targets Production Neon
    assertDatabaseTargetSafety(connectionString);

    if (
      connectionString.includes('sslmode=') &&
      !connectionString.includes('uselibpqcompat=') &&
      !connectionString.includes('sslmode=verify-full')
    ) {
      connectionString = connectionString.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
    }
    try {
      pool = new Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
        keepAlive: true,
      });
      pool.on('error', (err) => {
        console.warn('PostgreSQL pool idle client error (handled):', redactConnectionSecrets(err?.message || String(err)));
      });
      dbInstance = drizzle(pool, { schema });
      globalForDb.__ghPgPool = pool;
      globalForDb.__ghDbInstance = dbInstance;
    } catch (err: any) {
      if (postgresRequired) {
        throw new Error(
          `FATAL: Failed to connect to PostgreSQL database: ${redactConnectionSecrets(err?.message || String(err))}`
        );
      }
      return null;
    }
  }
  return dbInstance;
}

export async function getDbReady() {
  return getDb();
}

export function getPgPool(): Pool | null {
  getDb();
  return pool ?? globalForDb.__ghPgPool ?? null;
}

export function isPostgresConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    const resolved = resolveDatabaseConnection(env);
    return Boolean(resolved.url && isPostgresPersistenceEnabled(env));
  } catch {
    return false;
  }
}

export function getConciseDatabaseErrorReason(err: unknown): string {
  if (!err) return 'Database unavailable';
  if (typeof err === 'string') return redactConnectionSecrets(err);
  if (err instanceof Error) return redactConnectionSecrets(err.message || err.name);
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return redactConnectionSecrets((err as { message: string }).message);
  }
  return 'Database unavailable';
}
