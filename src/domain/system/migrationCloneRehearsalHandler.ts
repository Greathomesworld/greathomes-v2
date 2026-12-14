import crypto from 'node:crypto';
import { z } from 'zod';
import {
  isAiStudioRuntime,
  isPreviewRuntime,
  isProductionComputeHost,
  isProductionRuntime,
  redactConnectionSecrets,
} from '@/src/db/client';
import { isProductionDeployment } from '@/src/lib/config';
import { verifyInternalStaff, type AuthResult } from '@/src/domain/auth/authorizationBoundary';
import { auditService } from '@/src/domain/audit/auditService';
import { logger } from '@/src/lib/logger';
import {
  checkRateLimit,
  createRateLimitResponse,
  createRateLimitUnavailableResponse,
  isRateLimitUnavailableError,
  type RateLimitResult,
} from '@/src/lib/rateLimit';
import { extractRequestContext } from '@/src/lib/requestContext';
import {
  DISPOSABLE_CLONE_URL_ENV,
  extractComputeHostAndBase,
  isKnownProductionComputeHost,
  isNeonPoolerHostname,
  redactSecretsInText,
  resolveAndClassifyMigrationTarget,
  sanitizeUrlValue,
  type EnvMap,
  type PreflightReport,
} from '@/scripts/lib/migration-safety';
import {
  runMigrations,
  type RunMigrationsOptions,
  type RunMigrationsResult,
} from '@/scripts/run-migrations';

export const CLONE_REHEARSAL_ROUTE = '/api/admin/system/migration-clone-rehearsal' as const;
export const CLONE_REHEARSAL_ALLOWED_ACTIONS = ['preflight', 'plan', 'apply', 'verify'] as const;
export type CloneRehearsalAction = (typeof CLONE_REHEARSAL_ALLOWED_ACTIONS)[number];

export const CLONE_APPLY_CONFIRMATION = 'APPLY_DISPOSABLE_CLONE_0015_0025' as const;
export const CLONE_REHEARSAL_TARGET_TO = '0025' as const;

const DEFAULT_RATE_LIMIT_MAX = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_READ_TIMEOUT_MS = 60_000;
const DEFAULT_APPLY_TIMEOUT_MS = 120_000;

const cloneRehearsalBodySchema = z
  .object({
    action: z.enum(CLONE_REHEARSAL_ALLOWED_ACTIONS),
    confirmAction: z.string().optional(),
  })
  .strict();

export interface CloneRehearsalAuditEvent {
  actorId: string | null;
  actorRole: string | null;
  action: string;
  timestamp: string;
  result: string;
  failureCategory?: string;
  requestId: string;
  metadata?: Record<string, unknown>;
}

export interface MigrationCloneRehearsalHandlerDeps {
  getEnv?: () => EnvMap;
  verifyStaff?: (request: Request) => Promise<AuthResult>;
  checkRateLimit?: (key: string, limit: number, windowMs: number) => Promise<RateLimitResult>;
  recordAudit?: (req: Request, event: CloneRehearsalAuditEvent) => Promise<void>;
  executeMigrations?: (options: RunMigrationsOptions) => Promise<RunMigrationsResult>;
  readTimeoutMs?: number;
  applyTimeoutMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

export interface CloneTargetValidationResult {
  valid: boolean;
  code?: string;
  reason?: string;
  cloneUrl?: string;
  previewUrl?: string;
}

export type CloneRehearsalExecutionStatus =
  | 'RUNNING'
  | 'STILL_RUNNING_AFTER_HTTP_WAIT'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'UNKNOWN';

export type CloneRehearsalHttpWaitStatus =
  | 'WAITING'
  | 'COMPLETED_WITHIN_WAIT'
  | 'EXCEEDED_HTTP_WAIT';

export interface CloneRehearsalFinalOutcome {
  status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  mode?: RunMigrationsResult['mode'];
  applied?: number;
  pendingCount?: number;
  selectedCount?: number;
  errorCategory?: string;
  redactedDetail?: string;
}

export interface CloneRehearsalExecutionRecord {
  requestId: string;
  action: CloneRehearsalAction;
  startedAt: string;
  status: CloneRehearsalExecutionStatus;
  httpWaitStatus: CloneRehearsalHttpWaitStatus;
  runnerPromise: Promise<RunMigrationsResult>;
  settledAt: string | null;
  finalOutcome: CloneRehearsalFinalOutcome | null;
  redactedErrorCategory: string | null;
}

export interface CloneRehearsalExecutionSnapshot {
  requestId: string;
  action: CloneRehearsalAction;
  startedAt: string;
  status: CloneRehearsalExecutionStatus;
  httpWaitStatus: CloneRehearsalHttpWaitStatus;
  settledAt: string | null;
  finalOutcome: CloneRehearsalFinalOutcome | null;
  redactedErrorCategory: string | null;
  lockHeld: boolean;
}

interface InternalTrackedExecution extends CloneRehearsalExecutionRecord {
  settledPromise: Promise<unknown>;
}

const HTTP_WAIT_STILL_RUNNING_MESSAGE =
  'The operation has exceeded the HTTP response wait period but is still executing. It has not been cancelled or rolled back. Do not retry this operation. Wait for the final execution outcome.';

let activeExecution: InternalTrackedExecution | null = null;
let lastSettledExecution: CloneRehearsalExecutionSnapshot | null = null;
let processExitHookRegistered = false;

function toExecutionSnapshot(
  record: CloneRehearsalExecutionRecord,
  lockHeld: boolean
): CloneRehearsalExecutionSnapshot {
  return {
    requestId: record.requestId,
    action: record.action,
    startedAt: record.startedAt,
    status: record.status,
    httpWaitStatus: record.httpWaitStatus,
    settledAt: record.settledAt,
    finalOutcome: record.finalOutcome ? { ...record.finalOutcome } : null,
    redactedErrorCategory: record.redactedErrorCategory,
    lockHeld,
  };
}

/**
 * In-process tracker termination hook: if the Node process terminates while a
 * disposable-clone migration execution is still active, record its outcome as UNKNOWN.
 * Never claim failure or rollback, and never trigger an automatic retry.
 */
export function markActiveCloneRehearsalUnknownOnTermination(): CloneRehearsalExecutionSnapshot | null {
  if (!activeExecution) return null;
  const execution = activeExecution;
  const terminatedAt = new Date().toISOString();

  execution.status = 'UNKNOWN';
  execution.settledAt = terminatedAt;
  execution.redactedErrorCategory = 'PROCESS_TERMINATED_WHILE_RUNNING';
  execution.finalOutcome = {
    status: 'UNKNOWN',
    errorCategory: 'PROCESS_TERMINATED_WHILE_RUNNING',
    redactedDetail:
      'Server process terminated while execution was active. Final state is UNKNOWN; do not assume failure or rollback and do not automatically retry.',
  };

  const snapshot = toExecutionSnapshot(execution, false);
  lastSettledExecution = snapshot;
  activeExecution = null;

  try {
    logger.warn('Server process terminated while disposable clone migration execution was active', {
      requestId: snapshot.requestId,
      route: CLONE_REHEARSAL_ROUTE,
      action: snapshot.action,
      executionStatus: 'UNKNOWN',
      errorCode: 'PROCESS_TERMINATED_WHILE_RUNNING',
      settledAt: terminatedAt,
    });
  } catch {
    // Never throw during process exit
  }

  return snapshot;
}

function ensureProcessExitHook(): void {
  if (processExitHookRegistered) return;
  processExitHookRegistered = true;
  process.on('exit', () => {
    markActiveCloneRehearsalUnknownOnTermination();
  });
}

export function resetCloneRehearsalLockForTesting(): void {
  activeExecution = null;
  lastSettledExecution = null;
}

export function isCloneRehearsalApplyInProgress(): boolean {
  return activeExecution !== null && activeExecution.action === 'apply';
}

export function isCloneRehearsalExecutionInProgress(): boolean {
  return activeExecution !== null;
}

export function getActiveCloneRehearsalExecution(): CloneRehearsalExecutionSnapshot | null {
  return activeExecution ? toExecutionSnapshot(activeExecution, true) : null;
}

export function getLastSettledCloneRehearsalExecution(): CloneRehearsalExecutionSnapshot | null {
  return lastSettledExecution ? { ...lastSettledExecution } : null;
}

export async function waitForActiveCloneRehearsalSettlementForTesting(): Promise<void> {
  const current = activeExecution;
  if (!current) return;
  await current.settledPromise.catch(() => undefined);
}

/**
 * Redacts all PostgreSQL URLs, Neon hostnames, compute IDs, Neon password tokens,
 * credential fragments, and any explicitly supplied raw secret strings.
 */
export function scrubCloneRehearsalText(
  raw: string,
  extraSecrets: ReadonlyArray<string | null | undefined> = []
): string {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw;

  for (const secret of extraSecrets) {
    if (secret && secret.trim().length >= 4) {
      const trimmed = secret.trim();
      cleaned = cleaned.split(trimmed).join('[REDACTED_SECRET]');
      try {
        const parsed = new URL(trimmed);
        if (parsed.password) {
          cleaned = cleaned.split(parsed.password).join('[REDACTED_SECRET]');
          cleaned = cleaned
            .split(decodeURIComponent(parsed.password))
            .join('[REDACTED_SECRET]');
        }
        if (parsed.username) {
          cleaned = cleaned.split(`${parsed.username}:`).join('[REDACTED_USER]:');
        }
        if (parsed.hostname) {
          cleaned = cleaned.split(parsed.hostname).join('[REDACTED_HOST]');
        }
      } catch {
        // Not a URL; raw literal replacement above already handled it.
      }
    }
  }

  cleaned = redactSecretsInText(redactConnectionSecrets(cleaned));
  cleaned = cleaned.replace(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi, '[REDACTED_HOST]');
  cleaned = cleaned.replace(/\bep-[a-z0-9-]{4,}\b/gi, '[REDACTED_COMPUTE_ID]');
  cleaned = cleaned.replace(/\bnpg_[a-z0-9_-]{6,}\b/gi, '[REDACTED_TOKEN]');
  cleaned = cleaned.replace(
    /((?:password|passwd|secret|token|apikey|api_key)\s*[=:]\s*)([^\s,;'"`]+)/gi,
    '$1[REDACTED]'
  );

  return cleaned;
}

/**
 * Authoritative Production exclusion & runtime eligibility check.
 * Fails closed whenever ANY Production indicator is active, regardless of other flags.
 */
export function checkCloneRehearsalEnvironment(env: EnvMap): {
  allowed: boolean;
  code?: string;
  reason?: string;
} {
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.APP_ENV || '').trim().toLowerCase();
  const ghDeployEnv = (env.GH_DEPLOYMENT_ENV || '').trim().toLowerCase();
  const ghRuntimeEnv = (env.GH_RUNTIME_ENV || '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();

  if (
    vercelEnv === 'production' ||
    appEnv === 'production' ||
    ghDeployEnv === 'production' ||
    ghRuntimeEnv === 'production' ||
    isProductionRuntime(env as NodeJS.ProcessEnv) ||
    isProductionDeployment(env as NodeJS.ProcessEnv)
  ) {
    return {
      allowed: false,
      code: 'PRODUCTION_BRIDGE_DISABLED',
      reason:
        'Migration clone rehearsal bridge is permanently disabled in Production environments.',
    };
  }

  const inAiStudio = isAiStudioRuntime(env as NodeJS.ProcessEnv);
  const explicitNonProdOptIn =
    (env.ALLOW_CLONE_REHEARSAL_BRIDGE || '').trim().toLowerCase() === 'true' &&
    (isPreviewRuntime(env as NodeJS.ProcessEnv) ||
      nodeEnv === 'development' ||
      nodeEnv === 'test');

  if (!inAiStudio && !explicitNonProdOptIn) {
    return {
      allowed: false,
      code: 'RUNTIME_NOT_PERMITTED',
      reason:
        'Migration clone rehearsal bridge is only available in verified Google AI Studio or explicitly opted-in non-production runtimes.',
    };
  }

  return { allowed: true };
}

/**
 * Evaluates all four mandatory disposable-clone target invariants entirely in memory
 * before opening any network socket or invoking the migration runner.
 *
 * CRITICAL: NEVER reads DATABASE_URL or DIRECT_DATABASE_URL.
 */
export function validateCloneDirectTargetInMemory(env: EnvMap): CloneTargetValidationResult {
  const rawCloneUrl = sanitizeUrlValue(env[DISPOSABLE_CLONE_URL_ENV]);
  if (!rawCloneUrl) {
    return {
      valid: false,
      code: 'CLONE_TARGET_MISSING',
      reason: 'CLONE_DIRECT_URL is not configured in the server execution environment.',
    };
  }

  // Invariant 1: Valid PostgreSQL URL
  const cloneHostInfo = extractComputeHostAndBase(rawCloneUrl);
  if (!cloneHostInfo.valid || !cloneHostInfo.hostname) {
    return {
      valid: false,
      code: 'CLONE_TARGET_INVALID_URL',
      reason: 'CLONE_DIRECT_URL is not a valid PostgreSQL connection URL.',
    };
  }

  // Invariant 2: Direct, unpooled Neon endpoint (reject any -pooler hostname)
  if (
    isNeonPoolerHostname(cloneHostInfo.hostname) ||
    cloneHostInfo.hostname.includes('-pooler')
  ) {
    return {
      valid: false,
      code: 'CLONE_TARGET_POOLER_REJECTED',
      reason:
        'CLONE_DIRECT_URL must use a direct, unpooled Neon endpoint; pooled (-pooler) hostnames are strictly rejected.',
    };
  }

  // Invariant 3: Must not match any known Production compute host
  if (
    isKnownProductionComputeHost(cloneHostInfo.hostname) ||
    isProductionComputeHost(rawCloneUrl)
  ) {
    return {
      valid: false,
      code: 'CLONE_TARGET_PRODUCTION_REJECTED',
      reason:
        'CLONE_DIRECT_URL resolved to a known Production compute endpoint and was strictly rejected.',
    };
  }

  // Invariant 4: Must be affirmatively verified distinct from the active Preview database compute host
  const rawPreviewUrl = sanitizeUrlValue(env.PREVIEW_DATABASE_URL);
  if (!rawPreviewUrl) {
    return {
      valid: false,
      code: 'PREVIEW_TARGET_UNVERIFIABLE',
      reason:
        'Active PREVIEW_DATABASE_URL is unavailable; refusing to proceed without verifying disposable clone host isolation.',
    };
  }

  const previewHostInfo = extractComputeHostAndBase(rawPreviewUrl);
  if (!previewHostInfo.valid || !previewHostInfo.hostname) {
    return {
      valid: false,
      code: 'PREVIEW_TARGET_UNVERIFIABLE',
      reason:
        'Active PREVIEW_DATABASE_URL could not be parsed to verify disposable clone host isolation.',
    };
  }

  if (
    previewHostInfo.baseComputeId === cloneHostInfo.baseComputeId ||
    previewHostInfo.hostname === cloneHostInfo.hostname
  ) {
    return {
      valid: false,
      code: 'CLONE_TARGET_PREVIEW_COLLISION',
      reason:
        'CLONE_DIRECT_URL matches the active Preview database compute endpoint and was strictly rejected.',
    };
  }

  // Cross-check through migration-safety.ts with an isolated env that excludes DATABASE_URL & DIRECT_DATABASE_URL
  const isolatedEnv: EnvMap = {
    [DISPOSABLE_CLONE_URL_ENV]: rawCloneUrl,
    ...(rawPreviewUrl ? { PREVIEW_DATABASE_URL: rawPreviewUrl } : {}),
    K_SERVICE: env.K_SERVICE,
    VERCEL_ENV: env.VERCEL_ENV,
    APP_ENV: env.APP_ENV,
    NODE_ENV: env.NODE_ENV,
  };

  const safetyCheck = resolveAndClassifyMigrationTarget({
    target: 'preview',
    urlEnvName: DISPOSABLE_CLONE_URL_ENV,
    mode: 'PREFLIGHT',
    env: isolatedEnv,
    requireDirectConnection: true,
  });

  if (!safetyCheck.resolvedUrl || !safetyCheck.classification.allowedForMode) {
    return {
      valid: false,
      code: 'CLONE_TARGET_SAFETY_BLOCKED',
      reason: scrubCloneRehearsalText(
        safetyCheck.classification.blockReason ||
          'Disposable clone target failed migration safety verification.',
        [rawCloneUrl, rawPreviewUrl]
      ),
    };
  }

  return {
    valid: true,
    cloneUrl: rawCloneUrl,
    previewUrl: rawPreviewUrl ?? undefined,
  };
}

function buildJsonResponse(
  body: Record<string, unknown>,
  status: number,
  requestId: string,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'x-request-id': requestId,
    ...(extraHeaders ?? {}),
  });
  return new Response(JSON.stringify(body), { status, headers });
}

async function defaultRecordAudit(req: Request, event: CloneRehearsalAuditEvent): Promise<void> {
  try {
    await auditService.record(
      req,
      event.actorId ? { id: event.actorId, role: event.actorRole || 'SUPER_ADMIN' } : null,
      {
        action: event.action,
        resourceType: 'SYSTEM_MIGRATION_CLONE_REHEARSAL',
        resourceId: 'disposable_clone_0015_0025',
        resourceLabel: 'Disposable Neon Clone Rehearsal Bridge',
        requestId: event.requestId,
        success: event.result === 'SUCCESS',
        failureReason: event.failureCategory || null,
        metadata: {
          timestamp: event.timestamp,
          result: event.result,
          failureCategory: event.failureCategory ?? null,
          ...(event.metadata ?? {}),
        },
      }
    );
  } catch (err) {
    // Audit persistence failure must never leak secrets or mask the security response
    logger.warn('Failed to persist clone rehearsal audit log entry', {
      requestId: event.requestId,
      route: CLONE_REHEARSAL_ROUTE,
      action: event.action,
      result: event.result,
      detail: scrubCloneRehearsalText(err instanceof Error ? err.message : String(err)),
    });
  }
}

function sanitizePreflightReport(
  report: PreflightReport | undefined,
  secrets: ReadonlyArray<string | null | undefined>
): Record<string, unknown> | undefined {
  if (!report) return undefined;
  return {
    generatedAt: report.generatedAt,
    mode: report.mode,
    readiness: report.readiness,
    journalCount: report.journalCount,
    ledger: {
      trackingTableExists: report.ledger.trackingTableExists,
      recordedCount: report.ledger.recordedCount,
      appliedTags: report.ledger.appliedTags,
      pendingTags: report.ledger.pendingTags,
      checksumMismatchCount: report.ledger.checksumMismatches.length,
      duplicateTimestampCount: report.ledger.duplicateTimestamps.length,
      outOfOrderCount: report.ledger.outOfOrderTags.length,
      unknownTimestampCount: report.ledger.unknownTimestamps.length,
    },
    plan: report.plan.map((step) => ({
      idx: step.idx,
      tag: step.tag,
      when: step.when,
      selectedForExecution: step.selectedForExecution,
      executionMode: step.executionMode,
      lockRisk: step.lockRisk,
      objectStatus: step.objectStatus,
      gateStatus: step.gateStatus,
      gateReason: step.gateReason ? scrubCloneRehearsalText(step.gateReason, secrets) : undefined,
    })),
    warnings: report.warnings.map((w) => scrubCloneRehearsalText(w, secrets)),
    blockers: report.blockers.map((b) => scrubCloneRehearsalText(b, secrets)),
  };
}

type SettledRunnerState =
  | { ok: true; result: RunMigrationsResult }
  | { ok: false; error: unknown; safeDetail: string; failureCategory: string };

type HttpWaitOutcome =
  | { kind: 'SETTLED'; settled: SettledRunnerState }
  | { kind: 'HTTP_WAIT_EXCEEDED' };

/**
 * Waits up to waitMs for the real runner settlement promise to finish.
 * Does NOT cancel the underlying runner and does NOT release the execution lock
 * if the HTTP wait window expires before settlement.
 */
async function waitForSettlementOrHttpWindow(
  settledPromise: Promise<SettledRunnerState>,
  waitMs: number
): Promise<HttpWaitOutcome> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const waitTimerPromise = new Promise<HttpWaitOutcome>((resolve) => {
    timer = setTimeout(() => {
      resolve({ kind: 'HTTP_WAIT_EXCEEDED' });
    }, waitMs);
  });

  try {
    return await Promise.race([
      settledPromise.then((settled): HttpWaitOutcome => ({ kind: 'SETTLED', settled })),
      waitTimerPromise,
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

export function createMigrationCloneRehearsalMethodNotAllowedHandler() {
  return async function methodNotAllowed(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    return buildJsonResponse(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Only POST is permitted for the migration clone rehearsal endpoint.',
          requestId,
        },
      },
      405,
      requestId,
      { Allow: 'POST' }
    );
  };
}

export function createMigrationCloneRehearsalPostHandler(
  deps: MigrationCloneRehearsalHandlerDeps = {}
) {
  const getEnv = deps.getEnv ?? (() => process.env as EnvMap);
  const verifyStaff = deps.verifyStaff ?? verifyInternalStaff;
  const rateLimiter = deps.checkRateLimit ?? checkRateLimit;
  const recordAudit = deps.recordAudit ?? defaultRecordAudit;
  const executeMigrations = deps.executeMigrations ?? runMigrations;
  const readTimeoutMs = deps.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS;
  const applyTimeoutMs = deps.applyTimeoutMs ?? DEFAULT_APPLY_TIMEOUT_MS;
  const rateLimitMax = deps.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX;
  const rateLimitWindowMs = deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;

  return async function handleMigrationCloneRehearsalPost(req: Request): Promise<Response> {
    const reqCtx = extractRequestContext(req);
    const requestId = reqCtx.requestId || crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const env = getEnv();

    // 1. Authoritative Production fail-closed exclusion & non-prod runtime verification
    const envCheck = checkCloneRehearsalEnvironment(env);
    if (!envCheck.allowed) {
      logger.warn('Blocked migration clone rehearsal request due to environment guard', {
        requestId,
        route: CLONE_REHEARSAL_ROUTE,
        method: 'POST',
        status: 403,
        errorCode: envCheck.code,
      });
      await recordAudit(req, {
        actorId: null,
        actorRole: null,
        action: 'MIGRATION_CLONE_REHEARSAL_BLOCKED',
        timestamp,
        result: 'REJECTED',
        failureCategory: envCheck.code || 'PRODUCTION_BRIDGE_DISABLED',
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code: envCheck.code || 'PRODUCTION_BRIDGE_DISABLED',
            message: envCheck.reason || 'Endpoint is disabled in this environment.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // 1b. Block cross-site browser requests (defense-in-depth alongside SameSite cookie checks)
    const secFetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      await recordAudit(req, {
        actorId: null,
        actorRole: null,
        action: 'MIGRATION_CLONE_REHEARSAL_CROSS_SITE',
        timestamp,
        result: 'REJECTED',
        failureCategory: 'CROSS_SITE_BLOCKED',
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code: 'FORBIDDEN',
            message: 'Cross-site requests to the migration clone rehearsal bridge are not permitted.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // 2. Internal staff authentication
    let auth: AuthResult;
    try {
      auth = await verifyStaff(req);
    } catch {
      logger.error('Staff authentication check failed on clone rehearsal endpoint', {
        requestId,
        route: CLONE_REHEARSAL_ROUTE,
        method: 'POST',
        status: 503,
      });
      return buildJsonResponse(
        {
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Staff authentication is temporarily unavailable.',
            requestId,
          },
        },
        503,
        requestId
      );
    }

    if (!auth.authorized || !auth.authenticated || !auth.staff) {
      const status = auth.statusCode || auth.status || 401;
      const code =
        status === 503 ? 'SERVICE_UNAVAILABLE' : status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED';
      await recordAudit(req, {
        actorId: null,
        actorRole: null,
        action: 'MIGRATION_CLONE_REHEARSAL_UNAUTH',
        timestamp,
        result: 'REJECTED',
        failureCategory: code,
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code,
            message: auth.error || 'Authentication required.',
            requestId,
          },
        },
        status,
        requestId
      );
    }

    // 3. Strict SUPER_ADMIN role enforcement
    if (auth.role !== 'SUPER_ADMIN' || auth.staff.role !== 'SUPER_ADMIN') {
      logger.warn('Rejected non-SUPER_ADMIN access to migration clone rehearsal bridge', {
        requestId,
        route: CLONE_REHEARSAL_ROUTE,
        method: 'POST',
        status: 403,
        staffId: auth.staff.id,
        role: auth.role,
        errorCode: 'FORBIDDEN',
      });
      await recordAudit(req, {
        actorId: auth.staff.id,
        actorRole: auth.staff.role,
        action: 'MIGRATION_CLONE_REHEARSAL_FORBIDDEN',
        timestamp,
        result: 'REJECTED',
        failureCategory: 'FORBIDDEN',
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code: 'FORBIDDEN',
            message:
              'Forbidden: SUPER_ADMIN role is strictly required for disposable clone migration rehearsal.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    const actorId = auth.staff.id;
    const actorRole = auth.staff.role;

    // 4. Distributed rate limiting (fail closed)
    const rateLimitKey = `migration_clone_rehearsal:${actorId}:${reqCtx.ipAddress || 'unknown'}`;
    try {
      const rl = await rateLimiter(rateLimitKey, rateLimitMax, rateLimitWindowMs);
      if (!rl.allowed) {
        await recordAudit(req, {
          actorId,
          actorRole,
          action: 'MIGRATION_CLONE_REHEARSAL_RATE_LIMITED',
          timestamp,
          result: 'REJECTED',
          failureCategory: 'RATE_LIMITED',
          requestId,
        });
        return createRateLimitResponse(requestId, rl);
      }
    } catch (err) {
      if (isRateLimitUnavailableError(err)) {
        await recordAudit(req, {
          actorId,
          actorRole,
          action: 'MIGRATION_CLONE_REHEARSAL_RATE_LIMIT_UNAVAILABLE',
          timestamp,
          result: 'REJECTED',
          failureCategory: 'RATE_LIMIT_UNAVAILABLE',
          requestId,
        });
        return createRateLimitUnavailableResponse(requestId);
      }
      await recordAudit(req, {
        actorId,
        actorRole,
        action: 'MIGRATION_CLONE_REHEARSAL_RATE_LIMIT_ERROR',
        timestamp,
        result: 'REJECTED',
        failureCategory: 'RATE_LIMIT_UNAVAILABLE',
        requestId,
      });
      return createRateLimitUnavailableResponse(requestId);
    }

    // 5. Reject query parameters (zero query parameter surface)
    try {
      const parsedUrl = new URL(req.url);
      if (Array.from(parsedUrl.searchParams.keys()).length > 0) {
        await recordAudit(req, {
          actorId,
          actorRole,
          action: 'MIGRATION_CLONE_REHEARSAL_INVALID_QUERY',
          timestamp,
          result: 'REJECTED',
          failureCategory: 'VALIDATION_ERROR',
          requestId,
        });
        return buildJsonResponse(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Query parameters are not permitted on this endpoint.',
              requestId,
            },
          },
          400,
          requestId
        );
      }
    } catch {
      return buildJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request URL.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    // 6. Strict request body parsing & schema validation (only action + optional confirmAction)
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      await recordAudit(req, {
        actorId,
        actorRole,
        action: 'MIGRATION_CLONE_REHEARSAL_INVALID_JSON',
        timestamp,
        result: 'REJECTED',
        failureCategory: 'VALIDATION_ERROR',
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request body must be valid JSON.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    const parsedBody = cloneRehearsalBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      await recordAudit(req, {
        actorId,
        actorRole,
        action: 'MIGRATION_CLONE_REHEARSAL_INVALID_PAYLOAD',
        timestamp,
        result: 'REJECTED',
        failureCategory: 'VALIDATION_ERROR',
        requestId,
      });
      return buildJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message:
              'Invalid request payload. Only allowlisted action ("preflight", "plan", "apply", "verify") and optional confirmAction are permitted.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    const { action, confirmAction } = parsedBody.data;
    const auditAction = `MIGRATION_CLONE_REHEARSAL_${action.toUpperCase()}`;

    // 7. Exact confirmation gate for apply
    if (action === 'apply' && confirmAction !== CLONE_APPLY_CONFIRMATION) {
      await recordAudit(req, {
        actorId,
        actorRole,
        action: auditAction,
        timestamp,
        result: 'REJECTED',
        failureCategory: 'CONFIRMATION_REQUIRED',
        requestId,
        metadata: { requestedAction: action },
      });
      return buildJsonResponse(
        {
          error: {
            code: 'CONFIRMATION_REQUIRED',
            message: `Exact typed confirmation "${CLONE_APPLY_CONFIRMATION}" is strictly required to apply migrations to the disposable clone.`,
            requestId,
          },
        },
        400,
        requestId
      );
    }

    // 8. Evaluate all 4 mandatory disposable-clone target invariants entirely in memory
    const targetValidation = validateCloneDirectTargetInMemory(env);
    if (!targetValidation.valid || !targetValidation.cloneUrl) {
      const safeReason = scrubCloneRehearsalText(
        targetValidation.reason || 'Disposable clone target validation failed.',
        [env[DISPOSABLE_CLONE_URL_ENV], env.PREVIEW_DATABASE_URL]
      );
      logger.warn('Rejected clone rehearsal due to target safety invariant failure', {
        requestId,
        route: CLONE_REHEARSAL_ROUTE,
        staffId: actorId,
        action,
        errorCode: targetValidation.code,
      });
      await recordAudit(req, {
        actorId,
        actorRole,
        action: auditAction,
        timestamp,
        result: 'REJECTED',
        failureCategory: targetValidation.code || 'TARGET_INVARIANT_FAILED',
        requestId,
        metadata: { requestedAction: action, reason: safeReason },
      });
      return buildJsonResponse(
        {
          error: {
            code: targetValidation.code || 'TARGET_INVARIANT_FAILED',
            message: safeReason,
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // 9. Single-flight execution lock owned by the underlying runner promise.
    // Prevents any overlapping apply, preflight, plan, or verify execution (and prevents creating
    // a second database connection) while an execution is still active.
    if (activeExecution !== null) {
      const isApplyActive = activeExecution.action === 'apply';
      const conflictCode = isApplyActive ? 'APPLY_IN_PROGRESS' : 'EXECUTION_IN_PROGRESS';
      const failureCategory = isApplyActive ? 'CONCURRENT_APPLY' : 'CONCURRENT_EXECUTION';
      await recordAudit(req, {
        actorId,
        actorRole,
        action: auditAction,
        timestamp,
        result: 'REJECTED',
        failureCategory,
        requestId,
        metadata: {
          requestedAction: action,
          activeRequestId: activeExecution.requestId,
          activeAction: activeExecution.action,
          activeStatus: activeExecution.status,
        },
      });
      return buildJsonResponse(
        {
          error: {
            code: conflictCode,
            message: isApplyActive
              ? 'Another disposable clone migration apply execution is already in progress. Wait for the active execution to settle before retrying or running read checks.'
              : 'Another disposable clone migration rehearsal execution is already in progress. Wait for it to settle before starting a new request.',
            requestId,
            activeRequestId: activeExecution.requestId,
            activeAction: activeExecution.action,
            activeStatus: activeExecution.status,
            executionStillRunning: true,
          },
        },
        409,
        requestId
      );
    }

    const secretsToScrub = [targetValidation.cloneUrl, targetValidation.previewUrl];

    // Construct strictly isolated envOverride — NEVER reads or passes DATABASE_URL or DIRECT_DATABASE_URL
    const isolatedEnv: EnvMap = {
      [DISPOSABLE_CLONE_URL_ENV]: targetValidation.cloneUrl,
      ...(targetValidation.previewUrl
        ? { PREVIEW_DATABASE_URL: targetValidation.previewUrl }
        : {}),
      K_SERVICE: env.K_SERVICE,
      VERCEL_ENV: env.VERCEL_ENV,
      APP_ENV: env.APP_ENV,
      NODE_ENV: env.NODE_ENV,
      ...(action === 'apply' ? { ALLOW_DB_MIGRATIONS: 'true' } : {}),
    };

    const runnerOptions: RunMigrationsOptions = {
      target: 'preview',
      urlEnvName: DISPOSABLE_CLONE_URL_ENV,
      preflightOnly: action === 'preflight',
      planOnly: action === 'plan',
      verifyOnly: action === 'verify',
      to: action === 'apply' || action === 'plan' ? CLONE_REHEARSAL_TARGET_TO : undefined,
      approve0014: false,
      redactConnectionLogs: true,
      envOverride: isolatedEnv,
    };

    const timeoutMs = action === 'apply' ? applyTimeoutMs : readTimeoutMs;
    const startedAt = new Date().toISOString();

    ensureProcessExitHook();

    let runnerPromise: Promise<RunMigrationsResult>;
    try {
      runnerPromise = Promise.resolve(executeMigrations(runnerOptions));
    } catch (syncErr) {
      runnerPromise = Promise.reject(syncErr);
    }

    let runnerHasSettled = false;

    // Placeholder reference populated immediately below before any await
    const execution: InternalTrackedExecution = {
      requestId,
      action,
      startedAt,
      status: 'RUNNING',
      httpWaitStatus: 'WAITING',
      runnerPromise,
      settledAt: null,
      finalOutcome: null,
      redactedErrorCategory: null,
      settledPromise: Promise.resolve(),
    };

    // Acquire execution-owned single-flight lock synchronously before awaiting settlement.
    // The lock is released ONLY in the runnerPromise settlement cleanup path below —
    // never in an HTTP timeout/finally block.
    activeExecution = execution;

    const settledPromise: Promise<SettledRunnerState> = runnerPromise
      .then(
        async (result): Promise<SettledRunnerState> => {
          runnerHasSettled = true;
          const settledAt = new Date().toISOString();
          const exceededHttpWait = execution.httpWaitStatus === 'EXCEEDED_HTTP_WAIT';

          try {
            if (!exceededHttpWait) {
              execution.httpWaitStatus = 'COMPLETED_WITHIN_WAIT';
            }
            execution.status = 'SUCCEEDED';
            execution.settledAt = settledAt;
            execution.redactedErrorCategory = null;
            execution.finalOutcome = {
              status: 'SUCCEEDED',
              mode: result.mode,
              applied: result.applied,
              pendingCount: result.pending.length,
              selectedCount: result.selected.length,
            };

            try {
              logger.info(
                exceededHttpWait
                  ? 'Disposable clone migration rehearsal completed after HTTP wait period'
                  : 'Completed disposable clone migration rehearsal action',
                {
                  requestId,
                  route: CLONE_REHEARSAL_ROUTE,
                  method: 'POST',
                  status: exceededHttpWait ? 202 : 200,
                  staffId: actorId,
                  role: actorRole,
                  action,
                  mode: result.mode,
                  applied: result.applied,
                  pendingCount: result.pending.length,
                  selectedCount: result.selected.length,
                  settledAfterHttpWait: exceededHttpWait,
                  settledAt,
                }
              );
            } catch {
              // Logger failure must never prevent audit or lock cleanup
            }

            try {
              await recordAudit(req, {
                actorId,
                actorRole,
                action: auditAction,
                timestamp: settledAt,
                result: 'SUCCESS',
                requestId,
                metadata: {
                  requestedAction: action,
                  mode: result.mode,
                  applied: result.applied,
                  selectedCount: result.selected.length,
                  pendingCount: result.pending.length,
                  startedAt,
                  settledAt,
                  settledAfterHttpWait: exceededHttpWait,
                  finalStatus: 'SUCCEEDED',
                },
              });
            } catch (auditErr) {
              try {
                logger.warn('Failed to persist final success audit event for clone rehearsal', {
                  requestId,
                  route: CLONE_REHEARSAL_ROUTE,
                  action,
                  detail: scrubCloneRehearsalText(
                    auditErr instanceof Error ? auditErr.message : String(auditErr),
                    secretsToScrub
                  ),
                });
              } catch {
                // Ignore nested logger failure
              }
            }

            return { ok: true, result };
          } finally {
            if (activeExecution === execution) {
              lastSettledExecution = toExecutionSnapshot(execution, false);
              activeExecution = null;
            }
          }
        },
        async (err: unknown): Promise<SettledRunnerState> => {
          runnerHasSettled = true;
          const settledAt = new Date().toISOString();
          const exceededHttpWait = execution.httpWaitStatus === 'EXCEEDED_HTTP_WAIT';
          const rawMessage = err instanceof Error ? err.message : String(err);
          const safeDetail = scrubCloneRehearsalText(rawMessage, secretsToScrub);
          const failureCategory = 'RUNNER_ERROR';

          try {
            if (!exceededHttpWait) {
              execution.httpWaitStatus = 'COMPLETED_WITHIN_WAIT';
            }
            execution.status = 'FAILED';
            execution.settledAt = settledAt;
            execution.redactedErrorCategory = failureCategory;
            execution.finalOutcome = {
              status: 'FAILED',
              errorCategory: failureCategory,
              redactedDetail: safeDetail,
            };

            try {
              logger.error(
                exceededHttpWait
                  ? 'Disposable clone migration rehearsal failed after HTTP wait period'
                  : 'Disposable clone migration rehearsal action failed',
                {
                  requestId,
                  route: CLONE_REHEARSAL_ROUTE,
                  method: 'POST',
                  status: exceededHttpWait ? 202 : 500,
                  staffId: actorId,
                  role: actorRole,
                  action,
                  errorCode: failureCategory,
                  detail: safeDetail,
                  settledAfterHttpWait: exceededHttpWait,
                  settledAt,
                }
              );
            } catch {
              // Logger failure must never prevent audit or lock cleanup
            }

            try {
              await recordAudit(req, {
                actorId,
                actorRole,
                action: auditAction,
                timestamp: settledAt,
                result: 'FAILED',
                failureCategory,
                requestId,
                metadata: {
                  requestedAction: action,
                  detail: safeDetail,
                  startedAt,
                  settledAt,
                  settledAfterHttpWait: exceededHttpWait,
                  finalStatus: 'FAILED',
                },
              });
            } catch (auditErr) {
              try {
                logger.warn('Failed to persist final failure audit event for clone rehearsal', {
                  requestId,
                  route: CLONE_REHEARSAL_ROUTE,
                  action,
                  detail: scrubCloneRehearsalText(
                    auditErr instanceof Error ? auditErr.message : String(auditErr),
                    secretsToScrub
                  ),
                });
              } catch {
                // Ignore nested logger failure
              }
            }

            return { ok: false, error: err, safeDetail, failureCategory };
          } finally {
            if (activeExecution === execution) {
              lastSettledExecution = toExecutionSnapshot(execution, false);
              activeExecution = null;
            }
          }
        }
      )
      .catch((unexpectedErr: unknown): SettledRunnerState => {
        const safeDetail = scrubCloneRehearsalText(
          unexpectedErr instanceof Error ? unexpectedErr.message : String(unexpectedErr),
          secretsToScrub
        );
        if (activeExecution === execution) {
          execution.status = 'FAILED';
          execution.settledAt = execution.settledAt ?? new Date().toISOString();
          execution.redactedErrorCategory = 'RUNNER_ERROR';
          execution.finalOutcome = {
            status: 'FAILED',
            errorCategory: 'RUNNER_ERROR',
            redactedDetail: safeDetail,
          };
          lastSettledExecution = toExecutionSnapshot(execution, false);
          activeExecution = null;
        }
        return {
          ok: false,
          error: unexpectedErr,
          safeDetail,
          failureCategory: 'RUNNER_ERROR',
        };
      });

    execution.settledPromise = settledPromise;

    const waitOutcome = await waitForSettlementOrHttpWindow(settledPromise, timeoutMs);

    if (waitOutcome.kind === 'HTTP_WAIT_EXCEEDED' && !runnerHasSettled) {
      // Underlying runner is still executing — keep lock held and transition tracked state.
      execution.httpWaitStatus = 'EXCEEDED_HTTP_WAIT';
      execution.status = 'STILL_RUNNING_AFTER_HTTP_WAIT';

      logger.warn('Disposable clone migration rehearsal exceeded HTTP wait period and is still running', {
        requestId,
        route: CLONE_REHEARSAL_ROUTE,
        method: 'POST',
        status: 202,
        staffId: actorId,
        role: actorRole,
        action,
        httpWaitMs: timeoutMs,
        executionStillRunning: true,
        cancelled: false,
        rollbackGuaranteed: false,
      });

      await recordAudit(req, {
        actorId,
        actorRole,
        action: auditAction,
        timestamp: new Date().toISOString(),
        result: 'STILL_RUNNING_AFTER_HTTP_WAIT',
        failureCategory: 'HTTP_WAIT_EXCEEDED',
        requestId,
        metadata: {
          requestedAction: action,
          startedAt,
          httpWaitMs: timeoutMs,
          executionStillRunning: true,
          cancelled: false,
          rollbackGuaranteed: false,
          doNotRetry: true,
        },
      });

      return buildJsonResponse(
        {
          accepted: true,
          requestId,
          action,
          status: 'STILL_RUNNING_AFTER_HTTP_WAIT',
          executionStillRunning: true,
          cancelled: false,
          rollbackGuaranteed: false,
          doNotRetry: true,
          message: HTTP_WAIT_STILL_RUNNING_MESSAGE,
        },
        202,
        requestId
      );
    }

    const settled =
      waitOutcome.kind === 'SETTLED' ? waitOutcome.settled : await settledPromise;

    if (settled.ok) {
      const result = settled.result;
      const safeReport = sanitizePreflightReport(result.report, secretsToScrub);

      return buildJsonResponse(
        {
          success: true,
          requestId,
          action,
          mode: result.mode,
          target: {
            classification: result.target.classification,
            envSource: DISPOSABLE_CLONE_URL_ENV,
            directUnpooled: true,
            distinctFromPreview: true,
            distinctFromProduction: true,
          },
          applied: result.applied,
          pending: result.pending,
          selected: result.selected,
          warnings: (result.target.warnings || []).map((w) =>
            scrubCloneRehearsalText(w, secretsToScrub)
          ),
          ...(safeReport ? { report: safeReport } : {}),
        },
        200,
        requestId
      );
    }

    const failureCategory =
      'failureCategory' in settled ? settled.failureCategory : 'RUNNER_ERROR';

    return buildJsonResponse(
      {
        error: {
          code: failureCategory,
          message:
            'Disposable clone migration rehearsal failed. Inspect redacted server logs using the requestId.',
          requestId,
        },
      },
      500,
      requestId
    );
  };
}
