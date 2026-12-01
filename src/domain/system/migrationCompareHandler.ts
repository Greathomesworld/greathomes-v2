import crypto from 'node:crypto';
import { verifyInternalStaff, type AuthResult } from '@/src/domain/auth/authorizationBoundary';
import { redactConnectionSecrets } from '@/src/db/client';
import { logger } from '@/src/lib/logger';
import { redactSecretsInText } from '@/scripts/lib/migration-safety';
import {
  CompareAuditInProgressError,
  runLivePreviewVsProductionAudit,
  type LiveDatabaseComparisonReport,
} from './migrationCompareService';

export interface MigrationCompareHandlerDeps {
  verifyStaff?: (request: Request) => Promise<AuthResult>;
  runAudit?: () => Promise<LiveDatabaseComparisonReport>;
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

export function createMigrationCompareMethodNotAllowedHandler() {
  return async function methodNotAllowed(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    return buildJsonResponse(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Only GET is permitted for the strictly read-only Preview vs. Production audit endpoint.',
          requestId,
        },
      },
      405,
      requestId,
      { Allow: 'GET' }
    );
  };
}

export function createMigrationCompareGetHandler(deps: MigrationCompareHandlerDeps = {}) {
  const verifyStaff = deps.verifyStaff ?? verifyInternalStaff;
  const runAudit = deps.runAudit ?? (() => runLivePreviewVsProductionAudit());

  return async function handleMigrationCompareGet(req: Request): Promise<Response> {
    const requestId = req.headers.get('x-request-id')?.trim() || crypto.randomUUID();
    const startedAt = Date.now();

    let auth: AuthResult;
    try {
      auth = await verifyStaff(req);
    } catch {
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
      return buildJsonResponse(
        {
          error: {
            code: 'FORBIDDEN',
            message: 'Forbidden: SUPER_ADMIN role is strictly required to run Preview vs. Production audits.',
            requestId,
          },
        },
        403,
        requestId
      );
    }

    let searchParamCount = 0;
    try {
      searchParamCount = Array.from(new URL(req.url).searchParams.keys()).length;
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
      return buildJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'This read-only comparison endpoint accepts no query parameters.',
            requestId,
          },
        },
        400,
        requestId
      );
    }

    try {
      const report = await runAudit();
      const durationMs = Date.now() - startedAt;

      logger.info('Completed read-only Preview vs Production database audit', {
        requestId,
        route: '/api/admin/system/migration-compare',
        method: 'GET',
        status: 200,
        durationMs,
        staffId: auth.staff.id,
        role: auth.role,
        previewStatus: report.preview.status,
        productionStatus: report.production.status,
        productionHost: report.production.identity.configuredHost,
        productionError: report.production.error,
        computeHostsIsolated: report.comparison.computeHostsIsolated,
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
      if (error instanceof CompareAuditInProgressError) {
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

      const safeDetail = redactSecretsInText(
        redactConnectionSecrets(error instanceof Error ? error.message : String(error))
      );
      logger.error('Preview vs Production read-only audit failed', {
        requestId,
        route: '/api/admin/system/migration-compare',
        staffId: auth.staff.id,
        detail: safeDetail,
      });

      return buildJsonResponse(
        {
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Read-only Preview vs. Production audit failed unexpectedly.',
            requestId,
          },
        },
        500,
        requestId
      );
    }
  };
}
