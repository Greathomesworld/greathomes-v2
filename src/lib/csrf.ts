import { NextRequest, NextResponse } from 'next/server';
import {
  isAiStudioRuntime,
  isProductionRuntime,
  resolveRuntimeEnvironment,
} from './runtimeEnv.mjs';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const SESSION_COOKIE_NAMES = [
  'gh_staff_session',
  'gh_customer_token',
  'gh_staff_token',
  'gh_staff_role',
] as const;

const SESSION_ISSUER = 'greathomes-admin';
const CONTINUATION_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const LOOPBACK_HOST_RE = /^(localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const AI_STUDIO_SANDBOX_RUN_APP_HOST_RE =
  /^ais-(?:dev|pre)-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/i;

/**
 * Webhook CSRF exemptions are intentionally empty until an authenticated, signature-verified
 * webhook endpoint exists in app/api/. Never add speculative path exemptions here.
 */
const CSRF_EXEMPT_PATH_PREFIXES: readonly string[] = [];

const ANONYMOUS_COOKIE_OPTIONAL_POST_PATTERNS: readonly RegExp[] = [
  /^\/api\/enquiries\/?$/,
  /^\/api\/location\/consent\/?$/,
  /^\/api\/location\/gps\/?$/,
  /^\/api\/telemetry\/events\/?$/,
];

const NON_MUTATING_ADMIN_OR_STUB_PATTERNS: readonly RegExp[] = [
  /^\/api\/admin\/audit(?:\/[^/]+)?\/?$/i,
  /^\/api\/admin\/system\/migration-(?:compare|diagnostic|reconciliation|recovery-plan)\/?$/i,
];

interface StaffBearerRouteRule {
  readonly methods: readonly string[];
  readonly pattern: RegExp;
}

const STAFF_BEARER_MUTATION_RULES: readonly StaffBearerRouteRule[] = [
  { methods: ['DELETE'], pattern: /^\/api\/admin\/auth\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/amenities\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/amenities\/bulk-import\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/amenities\/[^/]+\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/content\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/admin\/content\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/content\/[^/]+\/(approve|archive|publish|submit)\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/customer-intelligence\/customer-interests\/?$/i,
  },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/admin\/customer-intelligence\/customer-interests-item\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/customer-intelligence\/customers\/[^/]+\/interests\/?$/i,
  },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/admin\/customer-intelligence\/customers\/[^/]+\/interests\/[^/]+\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/developers\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/developers\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/developers\/[^/]+\/(archive|publish)\/?$/i,
  },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/enquiries\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/enquiries\/[^/]+\/(assign|follow-up|notes|status)\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/faqs\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/furnishings\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/furnishings\/[^/]+\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/google\/search-console\/inspect\/?$/i },
  { methods: ['POST', 'DELETE'], pattern: /^\/api\/admin\/google\/search-console\/sitemap\/?$/i },
  {
    methods: ['POST', 'PATCH'],
    pattern: /^\/api\/admin\/location-intelligence\/pois\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/location-intelligence\/pois\/overpass-preview\/?$/i,
  },
  {
    methods: ['PATCH'],
    pattern: /^\/api\/admin\/location-intelligence\/projects\/[^/]+\/pin\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/location-intelligence\/retention\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/locations\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/admin\/locations\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/locations\/[^/]+\/(archive|publish)\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/media\/upload\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/admin\/media\/reorder\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/media\/[^/]+\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/admin\/media\/[^/]+\/featured\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/media\/[^/]+\/(replace|reprocess)\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/partners\/[^/]+\/action\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/portfolios\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/admin\/portfolios\/clients\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/admin\/portfolios\/clients\/[^/]+\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/portfolios\/[^/]+\/?$/i },
  { methods: ['POST', 'PUT'], pattern: /^\/api\/admin\/portfolios\/[^/]+\/items\/?$/i },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/admin\/portfolios\/[^/]+\/items\/[^/]+\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/portfolios\/[^/]+\/versions\/generate\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/portfolios\/[^/]+\/versions\/[^/]+\/generate\/?$/i,
  },
  { methods: ['DELETE'], pattern: /^\/api\/admin\/projects\/[^/]+\/brochure\/?$/i },
  {
    methods: ['POST'],
    pattern:
      /^\/api\/admin\/property-submissions\/[^/]+\/(action|approve|deactivate|override|publish|reactivate|reject)\/?$/i,
  },
  {
    methods: ['PATCH', 'PUT'],
    pattern: /^\/api\/admin\/property-submissions\/[^/]+\/curated\/?$/i,
  },
  {
    methods: ['PATCH', 'POST'],
    pattern:
      /^\/api\/admin\/property-submissions\/[^/]+\/(change-requests|duplicate-flags)\/[^/]+\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/rera\/[^/]+\/(revoke|verify)\/?$/i,
  },
  {
    methods: ['PATCH'],
    pattern: /^\/api\/admin\/site-visits\/[^/]+\/(assign|status)\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/admin\/staff\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/admin\/staff\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/staff\/[^/]+\/(role|status)\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/admin\/system\/migration-clone-rehearsal\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/projects\/?$/i },
  { methods: ['PATCH'], pattern: /^\/api\/projects\/[^/]+\/?$/i },
  {
    methods: ['POST'],
    pattern: /^\/api\/projects\/[^/]+\/(publish|rent|resale)\/?$/i,
  },
  {
    methods: ['POST', 'PATCH'],
    pattern: /^\/api\/projects\/[^/]+\/(rera|seo)\/?$/i,
  },
  {
    methods: ['POST', 'PATCH', 'DELETE'],
    pattern:
      /^\/api\/projects\/[^/]+\/(amenities|configurations|configurations\/[^/]+\/floor-plan)\/?$/i,
  },
  {
    methods: ['POST'],
    pattern: /^\/api\/projects\/[^/]+\/(considerations|faqs|media|new-booking)\/?$/i,
  },
  {
    methods: ['PATCH'],
    pattern: /^\/api\/projects\/[^/]+\/considerations\/reorder\/?$/i,
  },
  {
    methods: ['PATCH', 'DELETE'],
    pattern:
      /^\/api\/projects\/[^/]+\/(configurations|considerations|faqs|media|new-booking)\/[^/]+\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/developers\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/developers\/[^/]+\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/developers\/[^/]+\/media\/?$/i },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/developers\/[^/]+\/media\/[^/]+\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/locations\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/rent\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/rent\/[^/]+\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/rent\/[^/]+\/status\/?$/i },
  {
    methods: ['PATCH'],
    pattern: /^\/api\/rent\/[^/]+\/(lifecycle|verification)\/?$/i,
  },
  { methods: ['POST', 'DELETE'], pattern: /^\/api\/rent\/[^/]+\/amenities\/?$/i },
  {
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: /^\/api\/rent\/[^/]+\/furnishings\/?$/i,
  },
  { methods: ['POST', 'PATCH'], pattern: /^\/api\/rent\/[^/]+\/media\/?$/i },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/rent\/[^/]+\/media\/[^/]+\/?$/i,
  },
  { methods: ['POST'], pattern: /^\/api\/resale\/?$/i },
  { methods: ['PATCH', 'DELETE'], pattern: /^\/api\/resale\/[^/]+\/?$/i },
  { methods: ['POST'], pattern: /^\/api\/resale\/[^/]+\/status\/?$/i },
  { methods: ['POST', 'DELETE'], pattern: /^\/api\/resale\/[^/]+\/amenities\/?$/i },
  {
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
    pattern: /^\/api\/resale\/[^/]+\/furnishings\/?$/i,
  },
  { methods: ['POST', 'PATCH'], pattern: /^\/api\/resale\/[^/]+\/media\/?$/i },
  {
    methods: ['PATCH', 'DELETE'],
    pattern: /^\/api\/resale\/[^/]+\/media\/[^/]+\/?$/i,
  },
];

export type CsrfRejectionCode =
  | 'CSRF_CROSS_SITE'
  | 'CSRF_INVALID_FETCH_SITE'
  | 'CSRF_ORIGIN_MISMATCH'
  | 'CSRF_REFERER_MISMATCH'
  | 'CSRF_ORIGIN_REQUIRED';

export type CsrfValidationResult =
  | {
      ok: true;
      reason:
        | 'safe_method'
        | 'non_api_path'
        | 'same_origin_verified'
        | 'scoped_non_cookie_credential'
        | 'anonymous_api_without_cookies';
    }
  | {
      ok: false;
      status: 403;
      code: CsrfRejectionCode;
      message: string;
    };

export function isSafeHttpMethod(method: string): boolean {
  return SAFE_HTTP_METHODS.has(method.trim().toUpperCase());
}

export function isCsrfExemptPath(pathname: string): boolean {
  return CSRF_EXEMPT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix.slice(0, -1) || pathname.startsWith(prefix)
  );
}

export function parseCookieNames(cookieHeader: string | null): Set<string> {
  const names = new Set<string>();
  if (!cookieHeader) return names;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (name && val) {
      names.add(name);
    }
  }
  return names;
}

export function hasSessionCookie(headers: Headers): boolean {
  const names = parseCookieNames(headers.get('cookie'));
  return SESSION_COOKIE_NAMES.some((cookieName) => names.has(cookieName));
}

function tryNormalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isValidHostAuthority(value: string): boolean {
  if (!value || value.length > 255) return false;
  if (/[\s/\\@?#]/.test(value)) return false;
  return /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(value) || /^\[[0-9a-f:]+\](?::\d{1,5})?$/i.test(value);
}

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOST_RE.test(host.trim().toLowerCase());
}

function isAiStudioRunAppHost(host: string): boolean {
  return AI_STUDIO_SANDBOX_RUN_APP_HOST_RE.test(host.trim().toLowerCase());
}

function decodeBase64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  return constantTimeBytesEqual(encoder.encode(a), encoder.encode(b));
}

/**
 * Edge-compatible cryptographic verification of staff session Bearer tokens
 * issued by createStaffSessionToken (HMAC-SHA256 using GH_STAFF_SESSION_SECRET).
 */
async function verifyStaffBearerSignatureEdge(
  token: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const secret = env.GH_STAFF_SESSION_SECRET;
  if (!secret || secret.length < 32 || !token || token.length > 4096) {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return false;
  }

  const [payloadB64, signatureB64] = parts;
  if (!payloadB64 || !signatureB64) {
    return false;
  }

  const suppliedSig = decodeBase64UrlToBytes(signatureB64);
  const payloadBytes = decodeBase64UrlToBytes(payloadB64);
  if (!suppliedSig || !payloadBytes) {
    return false;
  }

  try {
    const encoder = new TextEncoder();
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedBuffer = await globalThis.crypto.subtle.sign(
      'HMAC',
      cryptoKey,
      encoder.encode(payloadB64)
    );
    const expectedSig = new Uint8Array(expectedBuffer);

    if (!constantTimeBytesEqual(suppliedSig, expectedSig)) {
      return false;
    }

    const claimsJson = new TextDecoder().decode(payloadBytes);
    const claims = JSON.parse(claimsJson) as {
      sub?: unknown;
      ver?: unknown;
      iat?: unknown;
      exp?: unknown;
      iss?: unknown;
    };
    const nowSec = Math.floor(Date.now() / 1000);

    if (
      !claims ||
      claims.iss !== SESSION_ISSUER ||
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      !Number.isInteger(claims.ver) ||
      (claims.ver as number) < 0 ||
      !Number.isInteger(claims.exp) ||
      (claims.exp as number) <= nowSec ||
      !Number.isInteger(claims.iat) ||
      (claims.iat as number) > nowSec + 60
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function isEnquiryContinuationCredentialRoute(method: string, pathname: string): boolean {
  const upperMethod = method.trim().toUpperCase();
  if (upperMethod === 'PATCH' && /^\/api\/enquiries\/[^/]+\/requirements\/?$/i.test(pathname)) {
    return true;
  }
  if (upperMethod === 'POST' && /^\/api\/site-visits\/?$/i.test(pathname)) {
    return true;
  }
  return false;
}

export function isStaffBearerCredentialRoute(method: string, pathname: string): boolean {
  const upperMethod = method.trim().toUpperCase();
  if (isSafeHttpMethod(upperMethod)) {
    return false;
  }
  if (NON_MUTATING_ADMIN_OR_STUB_PATTERNS.some((pattern) => pattern.test(pathname))) {
    return false;
  }
  return STAFF_BEARER_MUTATION_RULES.some(
    (rule) => rule.methods.includes(upperMethod) && rule.pattern.test(pathname)
  );
}

function isAnonymousCookieOptionalPostRoute(method: string, pathname: string): boolean {
  if (method.trim().toUpperCase() !== 'POST') {
    return false;
  }
  return ANONYMOUS_COOKIE_OPTIONAL_POST_PATTERNS.some((pattern) => pattern.test(pathname));
}

/**
 * Verifies whether a headerless mutation carries an authenticated or endpoint-scoped
 * non-cookie credential intentionally accepted by the target route & HTTP method.
 *
 * Security invariants:
 * - Session cookies present -> ALWAYS false (browser cookie mutations must pass Origin/Sec-Fetch-Site).
 * - Global Authorization: Bearer bypass removed: only staff routes with valid cryptographic HMAC
 *   signatures against GH_STAFF_SESSION_SECRET are accepted. POST /api/admin/auth and /api/customer/*
 *   never accept Bearer headers as CSRF bypasses.
 * - x-enquiry-token accepted strictly on PATCH /api/enquiries/[id]/requirements and POST /api/site-visits
 *   and must match canonical 256-bit base64url token format (routes still verify DB hash & expiry).
 * - x-staff-test-token only permitted in non-production / non-NODE_ENV=production on staff routes.
 */
export async function verifyScopedNonCookieCredential(
  req: Pick<Request, 'headers' | 'method' | 'url'>,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (hasSessionCookie(req.headers)) {
    return false;
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    return false;
  }

  const method = req.method.trim().toUpperCase();
  const authHeader = req.headers.get('authorization')?.trim() || '';
  const enquiryToken = req.headers.get('x-enquiry-token')?.trim() || '';
  const staffTestToken = req.headers.get('x-staff-test-token')?.trim() || '';
  const customerTokenHeader = req.headers.get('x-customer-token')?.trim() || '';

  // Customer opaque DB-backed header tokens cannot be verified statelessly at Edge middleware
  if (customerTokenHeader.length > 0) {
    return false;
  }

  // Staff test token: strictly non-production and scoped to staff/site-visit routes
  if (staffTestToken.length > 0) {
    const isProd =
      isProductionRuntime(env) || (env.NODE_ENV || '').trim().toLowerCase() === 'production';
    if (isProd) {
      return false;
    }
    const eligibleStaffTestRoute =
      isStaffBearerCredentialRoute(method, pathname) ||
      (method === 'POST' && /^\/api\/site-visits\/?$/i.test(pathname));
    if (!eligibleStaffTestRoute) {
      return false;
    }
    const configuredSecret = (env.GH_STAFF_TEST_SHARED_SECRET || '').trim();
    if (configuredSecret.length < 32) {
      return false;
    }
    return constantTimeStringEqual(staffTestToken, configuredSecret);
  }

  // Staff Bearer HMAC verification: strictly scoped to staff routes (never POST /api/admin/auth or /api/customer/*)
  if (/^Bearer\s+\S+/i.test(authHeader)) {
    if (!isStaffBearerCredentialRoute(method, pathname)) {
      return false;
    }
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    return verifyStaffBearerSignatureEdge(bearer, env);
  }

  // Enquiry continuation token: strictly scoped to PATCH /api/enquiries/[id]/requirements & POST /api/site-visits
  if (enquiryToken.length > 0) {
    if (!isEnquiryContinuationCredentialRoute(method, pathname)) {
      return false;
    }
    return CONTINUATION_TOKEN_RE.test(enquiryToken);
  }

  return false;
}

export type CanonicalOriginErrorCode =
  | 'MISSING_CANONICAL_ORIGIN'
  | 'INSECURE_PRODUCTION_ORIGIN'
  | 'INSECURE_PREVIEW_ORIGIN'
  | 'MALFORMED_CANONICAL_ORIGIN'
  | 'CONFLICTING_CANONICAL_ORIGINS';

export interface CanonicalOriginConfigResult {
  origins: Set<string>;
  configError: {
    code: CanonicalOriginErrorCode;
    message: string;
  } | null;
}

function parseCanonicalConfiguredOrigin(raw: string): { origin: string; protocol: string; host: string } | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (!parsed.host || !isValidHostAuthority(parsed.host.toLowerCase())) {
      return null;
    }
    return {
      origin: parsed.origin.toLowerCase(),
      protocol: parsed.protocol,
      host: parsed.host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * Resolves and validates configured canonical origins fail-closed.
 * Request Host / X-Forwarded-Host headers are NEVER trusted in Production.
 */
export function resolveCanonicalOriginConfig(
  env: NodeJS.ProcessEnv = process.env
): CanonicalOriginConfigResult {
  const resolvedEnv = resolveRuntimeEnvironment(env);
  const isProd = resolvedEnv === 'production';
  const isPreviewOrStaging = resolvedEnv === 'preview' || resolvedEnv === 'staging';

  const origins = new Set<string>();
  const primaryOrigins = new Set<string>();
  let configError: CanonicalOriginConfigResult['configError'] = null;

  const setError = (code: CanonicalOriginErrorCode, message: string) => {
    if (!configError) {
      configError = { code, message };
    }
  };

  for (const rawUrl of [env.APP_URL, env.NEXT_PUBLIC_SITE_URL, env.NEXT_PUBLIC_APP_URL]) {
    if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
      continue;
    }
    const parsed = parseCanonicalConfiguredOrigin(rawUrl);
    if (!parsed) {
      setError(
        'MALFORMED_CANONICAL_ORIGIN',
        'Configured canonical application URL is malformed and cannot establish CSRF origin trust.'
      );
      continue;
    }
    if (isProd && parsed.protocol !== 'https:') {
      setError(
        'INSECURE_PRODUCTION_ORIGIN',
        'Production canonical origin configuration must use https://.'
      );
      continue;
    }
    if (isPreviewOrStaging && parsed.protocol !== 'https:' && !isLoopbackHost(parsed.host)) {
      setError(
        'INSECURE_PREVIEW_ORIGIN',
        'Preview canonical origin configuration must use https://.'
      );
      continue;
    }
    primaryOrigins.add(parsed.origin);
    origins.add(parsed.origin);
  }

  if (primaryOrigins.size > 1) {
    setError(
      'CONFLICTING_CANONICAL_ORIGINS',
      'Configured canonical origin environment variables conflict and cannot establish CSRF origin trust.'
    );
  }

  const addVercelHost = (rawHost: string | undefined) => {
    if (typeof rawHost !== 'string' || rawHost.trim() === '') {
      return;
    }
    const trimmed = rawHost.trim();
    if (/^[a-z]+:\/\//i.test(trimmed)) {
      const parsed = parseCanonicalConfiguredOrigin(trimmed);
      if (!parsed) {
        setError(
          'MALFORMED_CANONICAL_ORIGIN',
          'Configured Vercel host origin is malformed.'
        );
        return;
      }
      if (isProd && (parsed.protocol !== 'https:' || isLoopbackHost(parsed.host))) {
        setError(
          'INSECURE_PRODUCTION_ORIGIN',
          'Production deployment host must be a non-loopback HTTPS origin.'
        );
        return;
      }
      origins.add(parsed.origin);
      return;
    }
    const cleanHost = trimmed.toLowerCase();
    if (!isValidHostAuthority(cleanHost)) {
      setError(
        'MALFORMED_CANONICAL_ORIGIN',
        'Configured Vercel deployment host is malformed.'
      );
      return;
    }
    if (isProd && isLoopbackHost(cleanHost)) {
      setError(
        'INSECURE_PRODUCTION_ORIGIN',
        'Production deployment host cannot be a loopback address.'
      );
      return;
    }
    origins.add(`https://${cleanHost}`);
  };

  addVercelHost(env.VERCEL_PROJECT_PRODUCTION_URL);

  if ((env.VERCEL || '').trim() === '1') {
    addVercelHost(env.VERCEL_URL);
    addVercelHost(env.VERCEL_BRANCH_URL);
  }

  if (isProd && origins.size === 0 && !configError) {
    setError(
      'MISSING_CANONICAL_ORIGIN',
      'Production CSRF validation requires a configured HTTPS canonical origin.'
    );
  }

  if (configError && (isProd || isPreviewOrStaging)) {
    return {
      origins: new Set<string>(),
      configError,
    };
  }

  return {
    origins,
    configError,
  };
}

/**
 * Collects explicitly configured canonical server origins.
 * Request Host / X-Forwarded-Host headers are NEVER blindly trusted over configured canonical origins.
 */
export function getConfiguredCanonicalOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return resolveCanonicalOriginConfig(env).origins;
}

export function getAllowedMutationOrigins(
  req: Pick<Request, 'headers' | 'url'>,
  env: NodeJS.ProcessEnv = process.env
): Set<string> {
  const canonical = resolveCanonicalOriginConfig(env);
  const resolvedEnv = resolveRuntimeEnvironment(env);
  const isProd = resolvedEnv === 'production';
  const isPreviewOrStaging = resolvedEnv === 'preview' || resolvedEnv === 'staging';
  const isAiStudio = isAiStudioRuntime(env);

  if (isProd) {
    return canonical.configError ? new Set<string>() : new Set<string>(canonical.origins);
  }

  const allowed = new Set<string>(canonical.origins);

  let urlProtocol = 'https';
  let urlOrigin: string | null = null;
  let urlHost: string | null = null;
  try {
    const parsedUrl = new URL(req.url);
    if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
      urlProtocol = parsedUrl.protocol.slice(0, -1);
      urlOrigin = parsedUrl.origin.toLowerCase();
      urlHost = parsedUrl.host.toLowerCase();
    }
  } catch {
    // Ignored
  }

  const forwardedProtoRaw = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const effectiveProto =
    forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https'
      ? forwardedProtoRaw
      : urlProtocol;

  const hostHeader = req.headers.get('host')?.split(',')[0]?.trim().toLowerCase() || '';
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase() || '';

  // Local dev / test / AI Studio convenience: allow loopback dev origins
  if (!isProd && !isPreviewOrStaging) {
    if (hostHeader && isLoopbackHost(hostHeader)) {
      allowed.add(`http://${hostHeader}`);
      allowed.add(`${effectiveProto}://${hostHeader}`);
    }
    if (urlHost && isLoopbackHost(urlHost)) {
      allowed.add(`${urlProtocol}://${urlHost}`);
    }
  }

  // AI Studio sandbox fallback ONLY when no explicit canonical origin is configured
  if (isAiStudio && canonical.origins.size === 0) {
    if (forwardedHost && isAiStudioRunAppHost(forwardedHost)) {
      allowed.add(`https://${forwardedHost}`);
    }
    if (hostHeader && isAiStudioRunAppHost(hostHeader)) {
      allowed.add(`https://${hostHeader}`);
    }
  }

  // Local dev/test fallback ONLY when zero canonical/loopback origins exist outside Prod/Preview/Staging/AI Studio:
  // permit the request URL's own origin strictly when Host/X-Forwarded-Host do not contradict it.
  if (
    allowed.size === 0 &&
    !isProd &&
    !isPreviewOrStaging &&
    !isAiStudio &&
    urlOrigin &&
    urlHost
  ) {
    const hostMatches = !hostHeader || hostHeader === urlHost;
    const forwardedMatches = !forwardedHost || forwardedHost === urlHost;
    if (hostMatches && forwardedMatches) {
      allowed.add(urlOrigin);
    }
  }

  return allowed;
}

function validateHostHeaders(
  req: Pick<Request, 'headers' | 'url'>,
  allowedOrigins: Set<string>,
  env: NodeJS.ProcessEnv
): CsrfValidationResult | null {
  const allowedHosts = new Set<string>();
  for (const origin of allowedOrigins) {
    try {
      allowedHosts.add(new URL(origin).host.toLowerCase());
    } catch {
      // Ignore malformed origin
    }
  }

  const hostHeader = req.headers.get('host')?.split(',')[0]?.trim().toLowerCase() || '';
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase() || '';
  const isProd = isProductionRuntime(env);

  if (forwardedHost) {
    if (!isValidHostAuthority(forwardedHost) || !allowedHosts.has(forwardedHost)) {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Forwarded request host is not permitted for this mutation.',
      };
    }
  }

  if (hostHeader) {
    if (!isValidHostAuthority(hostHeader)) {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Request host is not permitted for this mutation.',
      };
    }

    const hostPermitted =
      allowedHosts.has(hostHeader) ||
      (!isProd && Boolean(forwardedHost) && allowedHosts.has(forwardedHost) && isLoopbackHost(hostHeader));

    if (!hostPermitted) {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Request host is not permitted for this mutation.',
      };
    }
  }

  return null;
}

export async function validateMutationCsrf(
  req: Pick<Request, 'method' | 'headers' | 'url'>,
  env: NodeJS.ProcessEnv = process.env
): Promise<CsrfValidationResult> {
  if (isSafeHttpMethod(req.method)) {
    return { ok: true, reason: 'safe_method' };
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    pathname = '/';
  }

  if (!pathname.startsWith('/api')) {
    return { ok: true, reason: 'non_api_path' };
  }

  const secFetchSiteRaw = req.headers.get('sec-fetch-site');
  if (secFetchSiteRaw !== null) {
    const secFetchSite = secFetchSiteRaw.trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_CROSS_SITE',
        message: 'Cross-site state-changing requests are not allowed.',
      };
    }
    if (secFetchSite !== 'same-origin') {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_INVALID_FETCH_SITE',
        message: 'State-changing requests must originate from the same origin.',
      };
    }
  }

  const canonical = resolveCanonicalOriginConfig(env);
  const resolvedEnv = resolveRuntimeEnvironment(env);
  if (
    canonical.configError &&
    (resolvedEnv === 'production' || resolvedEnv === 'preview' || resolvedEnv === 'staging')
  ) {
    return {
      ok: false,
      status: 403,
      code: 'CSRF_ORIGIN_REQUIRED',
      message: canonical.configError.message,
    };
  }

  const allowedOrigins = getAllowedMutationOrigins(req, env);
  const hostValidationError = validateHostHeaders(req, allowedOrigins, env);
  if (hostValidationError) {
    return hostValidationError;
  }

  const originRaw = req.headers.get('origin');
  if (originRaw !== null) {
    const normalizedOrigin = tryNormalizeOrigin(originRaw);
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Request origin is not permitted for this mutation.',
      };
    }
    return { ok: true, reason: 'same_origin_verified' };
  }

  const refererRaw = req.headers.get('referer');
  if (refererRaw !== null && refererRaw.trim() !== '') {
    const refererOrigin = tryNormalizeOrigin(refererRaw);
    if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
      return {
        ok: false,
        status: 403,
        code: 'CSRF_REFERER_MISMATCH',
        message: 'Request referer is not permitted for this mutation.',
      };
    }
    return { ok: true, reason: 'same_origin_verified' };
  }

  if (secFetchSiteRaw !== null) {
    // sec-fetch-site === 'same-origin' and canonical host headers verified above
    return { ok: true, reason: 'same_origin_verified' };
  }

  // Neither Origin, Referer, nor Sec-Fetch-Site is present.
  if (hasSessionCookie(req.headers)) {
    return {
      ok: false,
      status: 403,
      code: 'CSRF_ORIGIN_REQUIRED',
      message: 'Origin or Sec-Fetch-Site verification is required for cookie-authenticated mutations.',
    };
  }

  const hasAnyNonCookieAuthHeader = Boolean(
    req.headers.get('authorization')?.trim() ||
      req.headers.get('x-enquiry-token')?.trim() ||
      req.headers.get('x-staff-test-token')?.trim() ||
      req.headers.get('x-customer-token')?.trim()
  );

  if (hasAnyNonCookieAuthHeader) {
    if (await verifyScopedNonCookieCredential(req, env)) {
      return { ok: true, reason: 'scoped_non_cookie_credential' };
    }
    return {
      ok: false,
      status: 403,
      code: 'CSRF_ORIGIN_REQUIRED',
      message: 'Origin or Sec-Fetch-Site verification is required when non-cookie credentials cannot be verified for this endpoint.',
    };
  }

  if (isAnonymousCookieOptionalPostRoute(req.method, pathname)) {
    return { ok: true, reason: 'anonymous_api_without_cookies' };
  }

  return {
    ok: false,
    status: 403,
    code: 'CSRF_ORIGIN_REQUIRED',
    message: 'Origin or Sec-Fetch-Site header is required for protected API mutations.',
  };
}

export function buildCsrfForbiddenResponse(
  req: NextRequest | Request,
  result: Extract<CsrfValidationResult, { ok: false }>
): NextResponse {
  const rawRequestId = req.headers.get('x-request-id')?.trim();
  const requestId =
    rawRequestId && rawRequestId.length <= 100
      ? rawRequestId.replace(/[^a-zA-Z0-9_\-\.]/g, '').slice(0, 100) || crypto.randomUUID()
      : crypto.randomUUID();

  return NextResponse.json(
    {
      success: false,
      code: result.code,
      error: {
        code: result.code,
        message: result.message,
        requestId,
      },
      message: result.message,
    },
    {
      status: result.status,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
        'x-request-id': requestId,
      },
    }
  );
}
