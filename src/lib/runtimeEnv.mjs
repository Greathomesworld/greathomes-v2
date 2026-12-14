/**
 * Canonical server-side runtime environment classifier for Great Homes V2.
 *
 * Shared single source of truth imported by:
 * - next.config.mjs (Node ESM security headers)
 * - src/db/client.ts (database isolation & safety guards)
 * - src/lib/config.ts (application config & deployment checks)
 * - src/lib/csrf.ts (Edge Runtime CSRF enforcement)
 *
 * SECURITY:
 * - Never imports Node-only or database modules so it runs safely in Node, Next config, and Edge Runtime.
 * - Never inspects client-prefixed NEXT_PUBLIC_* variables (such as NEXT_PUBLIC_APP_ENV).
 * - Resolves conflicting server environment markers fail-safely so Preview / Staging / AI Studio / Dev
 *   markers always prevent Production DB access and Production-only behavior consistently everywhere.
 */

function norm(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Detects AI Studio Cloud Run sandbox/preview runtimes via K_SERVICE prefix
 * (e.g. ais-dev-*, ais-pre-*). Takes highest precedence regardless of VERCEL or NODE_ENV.
 */
export function isAiStudioRuntime(env = process.env) {
  const kService = typeof env?.K_SERVICE === 'string' ? env.K_SERVICE.trim() : '';
  return /^ais-(dev|pre)-/i.test(kService);
}

function sanitizeDiagnosticFlag(value) {
  const cleaned = norm(value).replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 32) || 'invalid';
}

/**
 * Resolves the canonical server runtime environment across all supported platforms:
 * 1. AI Studio (K_SERVICE=ais-dev-* / ais-pre-*) -> 'ai-studio'
 * 2. Authoritative Vercel platform environment (VERCEL === '1' && VERCEL_ENV in ['production', 'preview', 'development']):
 *    - VERCEL_ENV='production' always resolves to 'production' and CANNOT be downgraded by GH_RUNTIME_ENV, APP_ENV, or GH_DEPLOYMENT_ENV
 *      (emits a safe non-secret diagnostic warning when conflicting lower-trust markers are present).
 *    - VERCEL_ENV='preview' always resolves to 'preview'.
 *    - VERCEL_ENV='development' resolves to 'development'.
 * 3. Non-Vercel explicit server markers (VERCEL_ENV, APP_ENV, GH_DEPLOYMENT_ENV, GH_RUNTIME_ENV):
 *    - 'preview' or 'staging' -> 'preview' | 'staging' (fails safe even if another marker says 'production')
 *    - 'development' or 'test' -> 'development' | 'test'
 *    - 'production' -> 'production'
 * 4. Fallback to NODE_ENV ('production' | 'test' | 'development')
 */
export function resolveRuntimeEnvironment(env = process.env) {
  const safeEnv = env || {};
  if (isAiStudioRuntime(safeEnv)) {
    return 'ai-studio';
  }

  const isVercelPlatform = norm(safeEnv.VERCEL) === '1';
  const vercelEnv = norm(safeEnv.VERCEL_ENV);
  const appEnv = norm(safeEnv.APP_ENV);
  const ghDeploymentEnv = norm(safeEnv.GH_DEPLOYMENT_ENV);
  const ghRuntimeEnv = norm(safeEnv.GH_RUNTIME_ENV);
  const nodeEnv = norm(safeEnv.NODE_ENV);

  if (
    isVercelPlatform &&
    (vercelEnv === 'production' || vercelEnv === 'preview' || vercelEnv === 'development')
  ) {
    if (vercelEnv === 'production') {
      const conflicts = [];
      if (appEnv && appEnv !== 'production') {
        conflicts.push(`APP_ENV=${sanitizeDiagnosticFlag(safeEnv.APP_ENV)}`);
      }
      if (ghDeploymentEnv && ghDeploymentEnv !== 'production') {
        conflicts.push(`GH_DEPLOYMENT_ENV=${sanitizeDiagnosticFlag(safeEnv.GH_DEPLOYMENT_ENV)}`);
      }
      if (ghRuntimeEnv && ghRuntimeEnv !== 'production') {
        conflicts.push(`GH_RUNTIME_ENV=${sanitizeDiagnosticFlag(safeEnv.GH_RUNTIME_ENV)}`);
      }
      if (conflicts.length > 0 && typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn(
          `[runtimeEnv] Ignoring conflicting lower-trust environment flag(s) in authoritative Vercel Production runtime: ${conflicts.join(', ')}`
        );
      }
    }
    return vercelEnv;
  }

  const explicitFlags = [vercelEnv, appEnv, ghDeploymentEnv, ghRuntimeEnv].filter(Boolean);

  if (explicitFlags.includes('preview') || explicitFlags.includes('staging')) {
    return explicitFlags.includes('preview') ? 'preview' : 'staging';
  }

  if (explicitFlags.includes('development') || explicitFlags.includes('test')) {
    return explicitFlags.includes('test') && !explicitFlags.includes('development')
      ? 'test'
      : 'development';
  }

  if (explicitFlags.includes('production')) {
    return 'production';
  }

  if (nodeEnv === 'production') {
    return 'production';
  }
  if (nodeEnv === 'test') {
    return 'test';
  }
  return 'development';
}

export function isPreviewRuntime(env = process.env) {
  const resolved = resolveRuntimeEnvironment(env);
  return resolved === 'ai-studio' || resolved === 'preview' || resolved === 'staging';
}

export function isProductionRuntime(env = process.env) {
  return resolveRuntimeEnvironment(env) === 'production';
}

export function isPreviewOrProdDeployment(env = process.env) {
  const resolved = resolveRuntimeEnvironment(env);
  if (resolved === 'production' || resolved === 'preview' || resolved === 'staging') {
    return true;
  }
  if (resolved === 'ai-studio') {
    const nodeEnv = norm(env?.NODE_ENV);
    return nodeEnv !== 'test';
  }
  return false;
}

export function isServerlessRuntime(env = process.env) {
  const safeEnv = env || {};
  return (
    norm(safeEnv.VERCEL) === '1' ||
    Boolean(norm(safeEnv.VERCEL_ENV)) ||
    Boolean(typeof safeEnv.AWS_LAMBDA_FUNCTION_NAME === 'string' && safeEnv.AWS_LAMBDA_FUNCTION_NAME.trim()) ||
    Boolean(typeof safeEnv.K_SERVICE === 'string' && safeEnv.K_SERVICE.trim())
  );
}
