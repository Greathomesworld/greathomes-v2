import { getDb, isPostgresPersistenceEnabled, isPreviewOrProdDeployment } from '../db/client.ts';
import { resolveRuntimeEnvironment } from './runtimeEnv.mjs';

export type DbClient = NonNullable<ReturnType<typeof getDb>>;

export class PersistenceUnavailableError extends Error {
  public readonly statusCode: number = 503;
  public readonly code: string = 'PERSISTENCE_UNAVAILABLE';

  constructor(
    message: string = 'Persistence service is temporarily unavailable. Please try again later.'
  ) {
    super(message);
    this.name = 'PersistenceUnavailableError';
  }
}

export function isPersistenceUnavailableError(
  err: unknown
): err is PersistenceUnavailableError {
  if (err instanceof PersistenceUnavailableError) {
    return true;
  }
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: unknown }).code === 'PERSISTENCE_UNAVAILABLE'
  ) {
    return true;
  }
  return false;
}

export class SchemaMigrationPendingError extends Error {
  public readonly statusCode: number = 503;
  public readonly code: string = 'SCHEMA_MIGRATION_PENDING';
  public readonly requiredMigration: string;

  constructor(
    message: string = 'Database schema migration is pending. Configuration writes are blocked to prevent data loss.',
    requiredMigration: string = '0014_structured_typology_architecture'
  ) {
    super(message);
    this.name = 'SchemaMigrationPendingError';
    this.requiredMigration = requiredMigration;
  }
}

export function isSchemaMigrationPendingError(
  err: unknown
): err is SchemaMigrationPendingError {
  if (err instanceof SchemaMigrationPendingError) {
    return true;
  }
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: unknown }).code === 'SCHEMA_MIGRATION_PENDING'
  ) {
    return true;
  }
  return false;
}

export function isPreviewOrProductionEnvironment(): boolean {
  return isPreviewOrProdDeployment();
}

export function isStrictTestEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  if ((env.NODE_ENV || '').trim().toLowerCase() !== 'test') {
    return false;
  }

  const resolved = resolveRuntimeEnvironment(env);
  if (
    resolved === 'production' ||
    resolved === 'preview' ||
    resolved === 'staging' ||
    resolved === 'development'
  ) {
    return false;
  }

  // Inside AI Studio sandboxes running automated test suites (K_SERVICE=ais-dev-*/ais-pre-* with NODE_ENV=test),
  // permit isolated test memory mode only if no explicit non-test deployment marker is set.
  if (resolved === 'ai-studio') {
    const explicitFlags = [env.VERCEL_ENV, env.APP_ENV, env.GH_DEPLOYMENT_ENV, env.GH_RUNTIME_ENV]
      .map((val) => (val || '').trim().toLowerCase())
      .filter(Boolean);
    if (explicitFlags.some((flag) => flag !== 'test')) {
      return false;
    }
  }

  return true;
}

/**
 * Obtains a guaranteed non-null PostgreSQL Drizzle client for PostgreSQL repositories.
 * Never silently returns null or masquerades an uninitialized database as an empty dataset.
 */
export function requirePostgresDb(domain: string): DbClient {
  let db: ReturnType<typeof getDb> = null;
  try {
    db = getDb();
  } catch (err: unknown) {
    if (isPersistenceUnavailableError(err)) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('FATAL SAFETY GUARD')) {
      throw new PersistenceUnavailableError(
        `${domain} persistence blocked by safety guard: non-production runtime cannot connect to the Production database.`
      );
    }
    throw new PersistenceUnavailableError(
      `${domain} persistence is temporarily unavailable. Database connection could not be initialized.`
    );
  }

  if (!db) {
    throw new PersistenceUnavailableError(
      `${domain} persistence is temporarily unavailable. PostgreSQL database instance is not initialized.`
    );
  }

  return db;
}

/**
 * Creates a dynamically routed repository proxy backed by the centralized
 * isPostgresPersistenceEnabled() policy, caching Postgres and Memory singletons
 * separately on globalThis so runtime or test environment changes never cause
 * stale split-brain singletons.
 */
export function createDualPersistenceRepository<T extends object>(options: {
  key: string;
  createPostgres: () => T;
  createMemory: () => T;
}): T {
  const globalStore = globalThis as unknown as Record<string, unknown>;
  const pgKey = `__ghRepoPg_${options.key}`;
  const memKey = `__ghRepoMem_${options.key}`;

  const resolveActive = (): T => {
    const usePostgres = isPostgresPersistenceEnabled();
    if (usePostgres) {
      if (!globalStore[pgKey]) {
        globalStore[pgKey] = options.createPostgres();
      }
      return globalStore[pgKey] as T;
    }
    if (!globalStore[memKey]) {
      globalStore[memKey] = options.createMemory();
    }
    return globalStore[memKey] as T;
  };

  return new Proxy({} as T, {
    get(_target, prop, receiver) {
      const active = resolveActive();
      const value = Reflect.get(active, prop, receiver);
      return typeof value === 'function' ? value.bind(active) : value;
    },
    set(_target, prop, value) {
      const active = resolveActive();
      return Reflect.set(active, prop, value);
    },
    has(_target, prop) {
      return Reflect.has(resolveActive(), prop);
    },
    deleteProperty(_target, prop) {
      return Reflect.deleteProperty(resolveActive(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(resolveActive());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(resolveActive(), prop);
    },
  });
}

export interface GuardedBackendOptions {
  domain: string;
  allowTestMemoryPersistence: boolean;
  dbResolver: () => ReturnType<typeof getDb>;
}

export type GuardedBackendResult =
  | { mode: 'postgres'; db: DbClient }
  | { mode: 'memory' };

export function resolveGuardedPersistenceBackend(
  options: GuardedBackendOptions
): GuardedBackendResult {
  const rawProvider = process.env.PERSISTENCE_PROVIDER;
  const provider = rawProvider === undefined ? '' : rawProvider.trim().toLowerCase();

  // Reject any unsupported persistence provider in all environments
  if (provider !== '' && provider !== 'postgres' && provider !== 'memory') {
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is unavailable: unsupported persistence provider configuration.`
    );
  }

  // Preview and Production strictly prohibit memory mode and fail closed without PostgreSQL
  if (isPreviewOrProductionEnvironment() && provider === 'memory') {
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is unavailable: PostgreSQL persistence is required in preview and production environments.`
    );
  }

  // Explicit memory mode is permitted ONLY in strict isolated test execution with explicit opt-in
  if (provider === 'memory') {
    if (isStrictTestEnvironment() && options.allowTestMemoryPersistence === true) {
      return { mode: 'memory' };
    }
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is unavailable: in-memory persistence is disabled outside isolated test execution.`
    );
  }

  let db: ReturnType<typeof getDb> = null;
  try {
    db = options.dbResolver();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('FATAL SAFETY GUARD')) {
      throw new PersistenceUnavailableError(
        `${options.domain} persistence blocked by safety guard: non-production runtime cannot connect to the Production database.`
      );
    }
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is temporarily unavailable. Database connection could not be established.`
    );
  }

  if (db) {
    return { mode: 'postgres', db };
  }

  // Preview and Production must never fall back to memory when PostgreSQL is unavailable
  if (isPreviewOrProductionEnvironment()) {
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is unavailable: PostgreSQL persistence is required in preview and production environments.`
    );
  }

  // Explicit postgres mode must never fall back to memory even in test environments
  if (provider === 'postgres') {
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is temporarily unavailable. PostgreSQL connection is not configured.`
    );
  }

  if (isStrictTestEnvironment() && options.allowTestMemoryPersistence === true) {
    return { mode: 'memory' };
  }

  throw new PersistenceUnavailableError(
    `${options.domain} persistence is temporarily unavailable. PostgreSQL persistence is required.`
  );
}

export async function runWithPersistenceGuard<T>(
  domain: string,
  fn: () => Promise<T>,
  passthroughCheck?: (err: unknown) => boolean
): Promise<T> {
  try {
    return await fn();
  } catch (err: unknown) {
    if (isPersistenceUnavailableError(err)) {
      throw err;
    }
    if (passthroughCheck && passthroughCheck(err)) {
      throw err;
    }
    // Never leak database credentials, SQL statements, or internal driver stack traces
    throw new PersistenceUnavailableError(
      `${domain} persistence is temporarily unavailable. Please try again later.`
    );
  }
}
