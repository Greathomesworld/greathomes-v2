import crypto from 'node:crypto';
import { verifyInternalStaff, type AuthResult } from '@/src/domain/auth/authorizationBoundary';
import { redactConnectionSecrets } from '@/src/db/client';
import { logger } from '@/src/lib/logger';
import { redactSecretsInText } from '@/scripts/lib/migration-safety';
import { DiagnosticTargetBlockedError } from './migrationDiagnosticService';
import {
  RecoveryPlanInProgressError,
  runReadOnlyMigrationRecoveryPlan,
  type MigrationRecoveryPlanReport,
  type RunRecoveryPlanOptions,
} from './migrationRecoveryPlanService';

export interface MigrationRecoveryPlanHandlerDeps {
  verifyStaff?: (request: Request) => Promise<AuthResult>;
  runPlan?: (options: RunRecoveryPlanOptions) => Promise<MigrationRecoveryPlanReport>;
}

function scrubPlanErrorText(raw: string): string {
  let cleaned = redactSecretsInText(redactConnectionSecrets(raw || ''));
  cleaned = cleaned.replace(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech/gi, '[REDACTED_HOST]');
  return cleaned;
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

export function createMigrationRecoveryPlanMethodNotAllowedHandler() {
  return async function methodNotAllowed(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    return buildJsonResponse(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message:
            'Only GET is permitted for the read-only migration recovery planner endpoint. Execution via HTTP is prohibited.',
          requestId,
        },
      },
      405,
      requestId,
      { Allow: 'GET' }
    );
  };
}

export function createMigrationRecoveryPlanGetHandler(
  deps: MigrationRecoveryPlanHandlerDeps = {}
) {
  const verifyStaff = deps.verifyStaff ?? verifyInternalStaff;
  const executePlan = deps.runPlan ?? runReadOnlyMigrationRecoveryPlan;

  return async function handleMigrationRecoveryPlanGet(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    const startedAt = Date.now();
    const route = '/api/admin/system/migration-recovery-plan';

    let auth: AuthResult;
    try {
      auth = await verifyStaff(req);
    } catch {
      logger.error('Staff authentication check failed on migration recovery planner endpoint', {
        requestId,
        route,
        method: 'GET',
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
      const logUnauth = status === 401 ? logger.info.bind(logger) : logger.warn.bind(logger);
      logUnauth('Rejected unauthenticated or unavailable access to migration recovery planner', {
        requestId,
        route,
        method: 'GET',
        status,
        errorCode: code,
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

    if (auth.role !== 'SUPER_ADMIN' || auth.staff.role !== 'SUPER_ADMIN') {
      logger.warn('Rejected non-SUPER_ADMIN access to migration recovery planner', {
        requestId,
        route,
        method: 'GET',
        status: 403,
        staffId: auth.staff.id,
        role: auth.role,
        errorCode: 'FORBIDDEN',
      });
      return buildJsonResponse(
        {
          error: {
            code: 'FORBIDDEN',
            message:
              'Forbidden: SUPER_ADMIN role is strictly required to view the migration recovery plan.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // Strict zero-parameter endpoint: reject any client query parameters (sql, table, schema, execute, etc.)
    let searchParamCount = 0;
    try {
      const parsedUrl = new URL(req.url);
      searchParamCount = Array.from(parsedUrl.searchParams.keys()).length;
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

    if (searchParamCount > 0) {
      logger.warn('Rejected query parameters on migration recovery planner endpoint', {
        requestId,
        route,
        method: 'GET',
        status: 400,
        staffId: auth.staff.id,
        role: auth.role,
        errorCode: 'VALIDATION_ERROR',
      });
      return buildJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'This read-only recovery planner endpoint accepts no query parameters.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    try {
      const plan = await executePlan({
        actor: { staffId: auth.staff.id, role: auth.role },
      });

      const durationMs = Date.now() - startedAt;
      logger.info('Generated read-only Preview migration recovery plan (0008-0012)', {
        requestId,
        route,
        method: 'GET',
        status: 200,
        durationMs,
        staffId: auth.staff.id,
        role: auth.role,
        action: 'SYSTEM_MIGRATION_RECOVERY_PLAN_READ',
        resourceType: 'SYSTEM_MIGRATION_RECOVERY_PLAN',
        recordedCount: plan.ledgerBaseline.recordedCount,
        journalCount: plan.ledgerBaseline.journalCount,
        totalExecutionSteps: plan.orderedExecutionProposal.totalSteps,
      });

      return buildJsonResponse(
        {
          success: true,
          requestId,
          readOnly: true,
          planningOnly: true,
          executionDisabled: true,
          plan,
        },
        200,
        requestId
      );
    } catch (error: unknown) {
      const durationMs = Date.now() - startedAt;

      if (error instanceof DiagnosticTargetBlockedError) {
        const safeMsg = scrubPlanErrorText(error.message);
        logger.warn('Migration recovery planner blocked by target safety guard', {
          requestId,
          route,
          method: 'GET',
          status: error.statusCode,
          durationMs,
          staffId: auth.staff.id,
          role: auth.role,
          errorCode: error.code,
          reason: safeMsg,
        });
        return buildJsonResponse(
          {
            error: {
              code: error.code,
              message: safeMsg,
              requestId,
            },
          },
          error.statusCode,
          requestId
        );
      }

      if (error instanceof RecoveryPlanInProgressError) {
        logger.warn('Migration recovery planner rejected due to concurrent run lock', {
          requestId,
          route,
          method: 'GET',
          status: error.statusCode,
          durationMs,
          staffId: auth.staff.id,
          role: auth.role,
          errorCode: error.code,
        });
        return buildJsonResponse(
          {
            error: {
              code: error.code,
              message: error.message,
              requestId,
            },
          },
          error.statusCode,
          requestId
        );
      }

      const rawMessage = error instanceof Error ? error.message : String(error);
      const isUnavailable =
        /ECONN|timeout|connect|\bpool\b|PREVIEW_DATABASE_URL|unavailable|terminated/i.test(rawMessage);
      const status = isUnavailable ? 503 : 500;
      const code = isUnavailable ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR';
      const safeDetail = scrubPlanErrorText(rawMessage);

      logger.error('Migration recovery planner execution failed', {
        requestId,
        route,
        method: 'GET',
        status,
        durationMs,
        staffId: auth.staff.id,
        role: auth.role,
        errorCode: code,
        detail: safeDetail,
      });

      return buildJsonResponse(
        {
          error: {
            code,
            message: isUnavailable
              ? 'Preview database connection is temporarily unavailable for read-only recovery planning.'
              : 'Read-only migration recovery planner failed due to an internal error.',
            requestId,
          },
        },
        status,
        requestId
      );
    }
  };
}
