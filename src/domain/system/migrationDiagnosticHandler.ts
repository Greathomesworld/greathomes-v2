import crypto from 'node:crypto';
import { verifyInternalStaff, type AuthResult } from '@/src/domain/auth/authorizationBoundary';
import { redactConnectionSecrets } from '@/src/db/client';
import { logger } from '@/src/lib/logger';
import { redactSecretsInText } from '@/scripts/lib/migration-safety';
import {
  DiagnosticTargetBlockedError,
  runLiveMigrationDiagnostic,
  type MigrationDiagnosticReport,
  type RunLiveDiagnosticOptions,
} from './migrationDiagnosticService';

export interface MigrationDiagnosticHandlerDeps {
  verifyStaff?: (request: Request) => Promise<AuthResult>;
  runDiagnostic?: (options: RunLiveDiagnosticOptions) => Promise<MigrationDiagnosticReport>;
}

function scrubDiagnosticErrorText(raw: string): string {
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

export function createMigrationDiagnosticMethodNotAllowedHandler() {
  return async function methodNotAllowed(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    return buildJsonResponse(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Only GET is permitted for the read-only migration diagnostic endpoint.',
          requestId,
        },
      },
      405,
      requestId,
      { Allow: 'GET' }
    );
  };
}

export function createMigrationDiagnosticGetHandler(deps: MigrationDiagnosticHandlerDeps = {}) {
  const verifyStaff = deps.verifyStaff ?? verifyInternalStaff;
  const executeDiagnostic = deps.runDiagnostic ?? runLiveMigrationDiagnostic;

  return async function handleMigrationDiagnosticGet(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    const startedAt = Date.now();

    let auth: AuthResult;
    try {
      auth = await verifyStaff(req);
    } catch {
      logger.error('Staff authentication check failed on migration diagnostic endpoint', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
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
      logger.warn('Rejected unauthenticated or unavailable access to migration diagnostic', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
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
      logger.warn('Rejected non-SUPER_ADMIN access to migration diagnostic', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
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
            message: 'Forbidden: SUPER_ADMIN role is strictly required to run system migration diagnostics.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    // Reject any client-supplied query parameters (strict zero-parameter surface)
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
      logger.warn('Rejected query parameters on migration diagnostic endpoint', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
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
            message: 'This diagnostic endpoint accepts no query parameters.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    try {
      const report = await executeDiagnostic({
        actor: { staffId: auth.staff.id, role: auth.role },
        securityContext: {
          authenticationVerified: true,
          superAdminVerified: true,
        },
      });

      const durationMs = Date.now() - startedAt;
      logger.info('Completed read-only Preview migration diagnostic', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
        method: 'GET',
        status: 200,
        durationMs,
        staffId: auth.staff.id,
        role: auth.role,
        action: 'SYSTEM_MIGRATION_DIAGNOSTIC_READ',
        resourceType: 'SYSTEM_MIGRATION_DIAGNOSTIC',
        verdict: report.verdict,
        recordedCount: report.migrationLedger.recordedCount,
        journalCount: report.migrationLedger.journalCount,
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
        const safeMsg = scrubDiagnosticErrorText(error.message);
        logger.warn('Migration diagnostic blocked by target safety guard', {
          requestId,
          route: '/api/admin/system/migration-diagnostic',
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

      const rawMessage = error instanceof Error ? error.message : String(error);
      const isUnavailable =
        /ECONN|timeout|connect|pool|PREVIEW_DATABASE_URL|unavailable|terminated/i.test(rawMessage);
      const status = isUnavailable ? 503 : 500;
      const code = isUnavailable ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR';
      const safeDetail = scrubDiagnosticErrorText(rawMessage);

      logger.error('Migration diagnostic execution failed', {
        requestId,
        route: '/api/admin/system/migration-diagnostic',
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
              ? 'Preview database connection is temporarily unavailable for read-only diagnostics.'
              : 'Read-only migration diagnostic failed due to an internal error.',
            requestId,
          },
        },
        status,
        requestId
      );
    }
  };
}
