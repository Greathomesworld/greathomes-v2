import crypto from 'node:crypto';
import { verifyInternalStaff, type AuthResult } from '@/src/domain/auth/authorizationBoundary';
import { redactConnectionSecrets } from '@/src/db/client';
import { logger } from '@/src/lib/logger';
import { redactSecretsInText } from '@/scripts/lib/migration-safety';
import { DiagnosticTargetBlockedError } from './migrationDiagnosticService';
import {
  ReconciliationInProgressError,
  runReadOnlyMigrationReconciliation,
  type MigrationReconciliationReport,
  type RunReconciliationOptions,
} from './migrationReconciliationService';

export interface MigrationReconciliationHandlerDeps {
  verifyStaff?: (request: Request) => Promise<AuthResult>;
  runReconciliation?: (
    options: RunReconciliationOptions
  ) => Promise<MigrationReconciliationReport>;
}

function scrubReconciliationErrorText(raw: string): string {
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

export function createMigrationReconciliationMethodNotAllowedHandler() {
  return async function methodNotAllowed(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    return buildJsonResponse(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Only GET is permitted for the read-only migration reconciliation endpoint.',
          requestId,
        },
      },
      405,
      requestId,
      { Allow: 'GET' }
    );
  };
}

export function createMigrationReconciliationGetHandler(
  deps: MigrationReconciliationHandlerDeps = {}
) {
  const verifyStaff = deps.verifyStaff ?? verifyInternalStaff;
  const executeReconciliation = deps.runReconciliation ?? runReadOnlyMigrationReconciliation;

  return async function handleMigrationReconciliationGet(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    const startedAt = Date.now();
    const route = '/api/admin/system/migration-reconciliation';

    let auth: AuthResult;
    try {
      auth = await verifyStaff(req);
    } catch {
      logger.error('Staff authentication check failed on migration reconciliation endpoint', {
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
      logUnauth('Rejected unauthenticated or unavailable access to migration reconciliation', {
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
      logger.warn('Rejected non-SUPER_ADMIN access to migration reconciliation', {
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
              'Forbidden: SUPER_ADMIN role is strictly required to run system migration reconciliation.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // Strict zero-parameter endpoint: reject any query parameters (e.g. sql, table, migration, schema)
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
      logger.warn('Rejected query parameters on migration reconciliation endpoint', {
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
            message: 'This read-only reconciliation endpoint accepts no query parameters.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    try {
      const report = await executeReconciliation({
        actor: { staffId: auth.staff.id, role: auth.role },
      });

      const durationMs = Date.now() - startedAt;
      logger.info('Completed read-only Preview migration reconciliation (0008-0012)', {
        requestId,
        route,
        method: 'GET',
        status: 200,
        durationMs,
        staffId: auth.staff.id,
        role: auth.role,
        action: 'SYSTEM_MIGRATION_RECONCILIATION_READ',
        resourceType: 'SYSTEM_MIGRATION_RECONCILIATION',
        overallVerdict: report.summary.overallVerdict,
        recordedCount: report.ledgerSummary.recordedCount,
        journalCount: report.ledgerSummary.journalCount,
      });

      return buildJsonResponse(
        {
          success: true,
          requestId,
          readOnly: true,
          report,
        },
        200,
        requestId
      );
    } catch (error: unknown) {
      const durationMs = Date.now() - startedAt;

      if (error instanceof DiagnosticTargetBlockedError) {
        const safeMsg = scrubReconciliationErrorText(error.message);
        logger.warn('Migration reconciliation blocked by target safety guard', {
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

      if (error instanceof ReconciliationInProgressError) {
        logger.warn('Migration reconciliation rejected due to concurrent run lock', {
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
        /ECONN|timeout|connect|pool|PREVIEW_DATABASE_URL|unavailable|terminated/i.test(rawMessage);
      const status = isUnavailable ? 503 : 500;
      const code = isUnavailable ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR';
      const safeDetail = scrubReconciliationErrorText(rawMessage);

      logger.error('Migration reconciliation execution failed', {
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
              ? 'Preview database connection is temporarily unavailable for read-only reconciliation.'
              : 'Read-only migration reconciliation failed due to an internal error.',
            requestId,
          },
        },
        status,
        requestId
      );
    }
  };
}
