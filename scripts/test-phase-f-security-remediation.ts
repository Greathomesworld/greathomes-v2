import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { v4 as uuidv4, validate as uuidValidate, version as uuidVersion } from 'uuid';
import { sql } from 'drizzle-orm';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import nextConfigFactory from '../next.config.mjs';
import { middleware, config as middlewareConfig } from '../middleware.ts';
import {
  getAllowedMutationOrigins,
  isCsrfExemptPath,
  isStaffBearerCredentialRoute,
  resolveCanonicalOriginConfig,
  validateMutationCsrf,
  verifyScopedNonCookieCredential,
  hasSessionCookie,
} from '../src/lib/csrf.ts';
import { isProductionDeployment } from '../src/lib/config.ts';
import { isPreviewRuntime, isProductionRuntime } from '../src/db/client.ts';
import { isStrictTestEnvironment } from '../src/lib/persistenceGuard.ts';
import { isPrivateR2RequiredRuntime } from '../src/domain/media/storage/privateStorageProvider.ts';
import { createStaffSessionToken } from '../src/domain/auth/authorizationBoundary.ts';
import { issueContinuationToken } from '../src/domain/enquiry/services/enquiryContinuationToken.ts';
import {
  createBrochureDownloadToken,
  verifyBrochureDownloadToken,
} from '../src/lib/brochureToken.ts';
import { hashVisitorIp } from '../src/domain/visitorIntelligence/validation.ts';
import {
  extractTrustedClientIp,
  hasVerifiedVercelProvenance,
} from '../src/lib/requestContext.ts';
import * as dbSchema from '../src/db/schema.ts';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.stack || err.message : String(err));
  }
}

async function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<T> | T
): Promise<T> {
  const prev = new Map<string, string | undefined>();
  for (const key of Object.keys(overrides)) {
    prev.set(key, process.env[key]);
    const val = overrides[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [key, val] of prev.entries()) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  }
}

function makeEnvCopy(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const copy: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) {
      delete copy[k];
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

function getHeaderValue(
  headers: Array<{ key: string; value: string }>,
  key: string
): string | undefined {
  return headers.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;
}

async function main(): Promise<void> {
  console.log('\n============================================================');
  console.log('  Great Homes V2 — Phase F Security & Dependency Tests');
  console.log('============================================================\n');

  // ---------------------------------------------------------------------------
  // A. Production HTTP Headers & CSP Enforcement
  // ---------------------------------------------------------------------------
  console.log('[A] Security Headers & Content-Security-Policy');

  await runTest('HDR-01: Production runtime emits active Content-Security-Policy and X-Frame-Options: SAMEORIGIN without unsafe-eval or Report-Only', async () => {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        K_SERVICE: undefined,
        APP_ENV: undefined,
        GH_RUNTIME_ENV: undefined,
        GH_DEPLOYMENT_ENV: undefined,
        NEXT_PUBLIC_APP_ENV: undefined,
      },
      async () => {
        const cfg = nextConfigFactory(PHASE_PRODUCTION_BUILD);
        assert.ok(cfg.headers);
        const rules = await cfg.headers();
        const rootRule = rules.find((r) => r.source === '/(.*)');
        assert.ok(rootRule);

        const xfo = getHeaderValue(rootRule.headers, 'X-Frame-Options');
        const csp = getHeaderValue(rootRule.headers, 'Content-Security-Policy');
        const cspRo = getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only');

        assert.equal(xfo, 'SAMEORIGIN');
        assert.equal(cspRo, undefined, 'Production must not emit Report-Only CSP');
        assert.ok(csp, 'Production must emit enforced Content-Security-Policy');
        assert.ok(!csp.includes("'unsafe-eval'"), 'Production CSP must exclude unsafe-eval');
        assert.ok(csp.includes("object-src 'none'"));
        assert.ok(csp.includes("frame-ancestors 'self'"));
        assert.ok(csp.includes("base-uri 'self'"));
        assert.ok(csp.includes("form-action 'self'"));
        assert.ok(csp.includes('upgrade-insecure-requests'));
        assert.ok(csp.includes('https://www.youtube.com'));
        assert.ok(csp.includes('https://player.vimeo.com'));
        assert.ok(csp.includes('https://media.greathomes.co.in'));
        assert.ok(csp.includes('https://nominatim.openstreetmap.org'));
        assert.ok(csp.includes('https://*.basemaps.cartocdn.com'));
      }
    );
  });

  await runTest('HDR-02: NEXT_PUBLIC_APP_ENV cannot downgrade Production security headers', async () => {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NEXT_PUBLIC_APP_ENV: 'preview',
        K_SERVICE: undefined,
        APP_ENV: undefined,
        GH_RUNTIME_ENV: undefined,
        GH_DEPLOYMENT_ENV: undefined,
      },
      async () => {
        const cfg = nextConfigFactory(PHASE_PRODUCTION_BUILD);
        assert.ok(cfg.headers);
        const rules = await cfg.headers();
        const rootRule = rules.find((r) => r.source === '/(.*)');
        assert.ok(rootRule);
        assert.equal(getHeaderValue(rootRule.headers, 'X-Frame-Options'), 'SAMEORIGIN');
        assert.ok(getHeaderValue(rootRule.headers, 'Content-Security-Policy'));
        assert.equal(getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only'), undefined);
      }
    );
  });

  await runTest('HDR-03: AI Studio sandbox, Preview, and Dev server preserve Content-Security-Policy-Report-Only and omit X-Frame-Options', async () => {
    // 1) AI Studio sandbox
    await withEnv(
      {
        NODE_ENV: 'production',
        K_SERVICE: 'ais-dev-demo-123',
        VERCEL: undefined,
        VERCEL_ENV: undefined,
      },
      async () => {
        const cfg = nextConfigFactory(PHASE_PRODUCTION_BUILD);
        assert.ok(cfg.headers);
        const rules = await cfg.headers();
        const rootRule = rules.find((r) => r.source === '/(.*)');
        assert.ok(rootRule);
        assert.equal(getHeaderValue(rootRule.headers, 'X-Frame-Options'), undefined);
        assert.equal(getHeaderValue(rootRule.headers, 'Content-Security-Policy'), undefined);
        const ro = getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only');
        assert.ok(ro);
        assert.ok(ro.includes('https://aistudio.google.com'));
      }
    );

    // 2) Vercel Preview
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        K_SERVICE: undefined,
      },
      async () => {
        const cfg = nextConfigFactory(PHASE_PRODUCTION_BUILD);
        assert.ok(cfg.headers);
        const rules = await cfg.headers();
        const rootRule = rules.find((r) => r.source === '/(.*)');
        assert.ok(rootRule);
        assert.equal(getHeaderValue(rootRule.headers, 'X-Frame-Options'), undefined);
        assert.equal(getHeaderValue(rootRule.headers, 'Content-Security-Policy'), undefined);
        assert.ok(getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only'));
      }
    );

    // 3) Next dev server phase
    await withEnv(
      {
        NODE_ENV: 'development',
        K_SERVICE: undefined,
        VERCEL: undefined,
      },
      async () => {
        const cfg = nextConfigFactory(PHASE_DEVELOPMENT_SERVER);
        assert.ok(cfg.headers);
        const rules = await cfg.headers();
        const rootRule = rules.find((r) => r.source === '/(.*)');
        assert.ok(rootRule);
        assert.equal(getHeaderValue(rootRule.headers, 'X-Frame-Options'), undefined);
        assert.ok(getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only'));
      }
    );
  });

  // ---------------------------------------------------------------------------
  // B. Production Environment Detection Hardening
  // ---------------------------------------------------------------------------
  console.log('\n[B] Environment Detection Hardening');

  await runTest('ENV-01: isProductionDeployment ignores client NEXT_PUBLIC_APP_ENV and aligns with server runtime flags', () => {
    assert.equal(
      isProductionDeployment(
        makeEnvCopy({
          NODE_ENV: 'production',
          VERCEL_ENV: 'production',
          NEXT_PUBLIC_APP_ENV: 'preview',
          K_SERVICE: undefined,
          APP_ENV: undefined,
          GH_DEPLOYMENT_ENV: undefined,
        })
      ),
      true
    );

    assert.equal(
      isProductionDeployment(
        makeEnvCopy({
          NODE_ENV: 'production',
          APP_ENV: 'production',
          NEXT_PUBLIC_APP_ENV: 'development',
          VERCEL_ENV: undefined,
          K_SERVICE: undefined,
        })
      ),
      true
    );

    assert.equal(
      isProductionDeployment(
        makeEnvCopy({
          NODE_ENV: 'production',
          K_SERVICE: 'ais-pre-xyz',
          VERCEL: undefined,
        })
      ),
      false
    );

    assert.equal(
      isProductionDeployment(
        makeEnvCopy({
          NODE_ENV: 'production',
          VERCEL_ENV: 'preview',
          K_SERVICE: undefined,
        })
      ),
      false
    );

    assert.equal(
      isProductionDeployment(
        makeEnvCopy({
          NODE_ENV: 'production',
          APP_ENV: 'staging',
          VERCEL_ENV: undefined,
          K_SERVICE: undefined,
        })
      ),
      false
    );
  });

  await runTest('ENV-02: Authoritative Vercel Production & conflicting server markers resolve identically across next.config.mjs, db/client.ts, config.ts, csrf.ts, persistenceGuard.ts, and privateStorageProvider.ts', async () => {
    const conflicts: Array<{
      label: string;
      env: Record<string, string | undefined>;
      expectedProd: boolean;
      expectedPreview: boolean;
      expectedR2Required: boolean;
      expectedAiStudioHeader: boolean;
      expectedWarningToken?: string;
    }> = [
      {
        label: 'APP_ENV=production + GH_DEPLOYMENT_ENV=preview (non-Vercel)',
        env: {
          NODE_ENV: 'production',
          APP_ENV: 'production',
          GH_DEPLOYMENT_ENV: 'preview',
          VERCEL_ENV: undefined,
          GH_RUNTIME_ENV: undefined,
          K_SERVICE: undefined,
          VERCEL: undefined,
        },
        expectedProd: false,
        expectedPreview: true,
        expectedR2Required: true,
        expectedAiStudioHeader: false,
      },
      {
        label: 'K_SERVICE=ais-dev + VERCEL=1 + VERCEL_ENV=production (AI Studio isolation wins)',
        env: {
          NODE_ENV: 'production',
          K_SERVICE: 'ais-dev-sandbox-1',
          VERCEL: '1',
          VERCEL_ENV: 'production',
          APP_ENV: undefined,
          GH_DEPLOYMENT_ENV: undefined,
          GH_RUNTIME_ENV: undefined,
        },
        expectedProd: false,
        expectedPreview: true,
        expectedR2Required: false,
        expectedAiStudioHeader: true,
      },
      {
        label: 'Vercel Preview (VERCEL=1 + VERCEL_ENV=preview) cannot be promoted by APP_ENV=production',
        env: {
          NODE_ENV: 'production',
          VERCEL: '1',
          VERCEL_ENV: 'preview',
          APP_ENV: 'production',
          GH_RUNTIME_ENV: 'production',
          GH_DEPLOYMENT_ENV: 'production',
          K_SERVICE: undefined,
        },
        expectedProd: false,
        expectedPreview: true,
        expectedR2Required: true,
        expectedAiStudioHeader: false,
      },
      {
        label: 'Genuine Vercel Production (VERCEL=1 + VERCEL_ENV=production) cannot be downgraded by APP_ENV=staging + GH_RUNTIME_ENV=development + GH_DEPLOYMENT_ENV=preview',
        env: {
          NODE_ENV: 'production',
          VERCEL: '1',
          VERCEL_ENV: 'production',
          APP_ENV: 'staging',
          GH_RUNTIME_ENV: 'development',
          GH_DEPLOYMENT_ENV: 'preview',
          K_SERVICE: undefined,
        },
        expectedProd: true,
        expectedPreview: false,
        expectedR2Required: true,
        expectedAiStudioHeader: false,
        expectedWarningToken: 'GH_RUNTIME_ENV=development',
      },
      {
        label: 'Genuine Vercel Production (VERCEL=1 + VERCEL_ENV=production) with GH_RUNTIME_ENV=development stays Production',
        env: {
          NODE_ENV: 'production',
          VERCEL: '1',
          VERCEL_ENV: 'production',
          GH_RUNTIME_ENV: 'development',
          APP_ENV: undefined,
          GH_DEPLOYMENT_ENV: undefined,
          K_SERVICE: undefined,
        },
        expectedProd: true,
        expectedPreview: false,
        expectedR2Required: true,
        expectedAiStudioHeader: false,
        expectedWarningToken: 'GH_RUNTIME_ENV=development',
      },
      {
        label: 'VERCEL_ENV=production + NEXT_PUBLIC_APP_ENV=preview (untrusted client env ignored)',
        env: {
          NODE_ENV: 'production',
          VERCEL: '1',
          VERCEL_ENV: 'production',
          NEXT_PUBLIC_APP_ENV: 'preview',
          APP_ENV: undefined,
          GH_DEPLOYMENT_ENV: undefined,
          GH_RUNTIME_ENV: undefined,
          K_SERVICE: undefined,
        },
        expectedProd: true,
        expectedPreview: false,
        expectedR2Required: true,
        expectedAiStudioHeader: false,
      },
    ];

    for (const c of conflicts) {
      const capturedWarnings: string[] = [];
      const origWarn = console.warn;
      console.warn = (...args: unknown[]) => {
        capturedWarnings.push(args.map((a) => String(a)).join(' '));
      };
      let envObj: NodeJS.ProcessEnv;
      try {
        envObj = makeEnvCopy(c.env);
        assert.equal(isProductionRuntime(envObj), c.expectedProd, `${c.label}: isProductionRuntime`);
        assert.equal(isProductionDeployment(envObj), c.expectedProd, `${c.label}: isProductionDeployment`);
        assert.equal(isPreviewRuntime(envObj), c.expectedPreview, `${c.label}: isPreviewRuntime`);
        assert.equal(
          isPrivateR2RequiredRuntime(envObj),
          c.expectedR2Required,
          `${c.label}: isPrivateR2RequiredRuntime`
        );
        assert.equal(
          isStrictTestEnvironment(makeEnvCopy({ ...c.env, NODE_ENV: 'test' })),
          false,
          `${c.label}: isStrictTestEnvironment must fail closed`
        );
      } finally {
        console.warn = origWarn;
      }

      if (c.expectedWarningToken) {
        assert.ok(
          capturedWarnings.some((w) => w.includes(c.expectedWarningToken!)),
          `${c.label}: expected safe diagnostic console.warn containing ${c.expectedWarningToken}`
        );
      } else {
        assert.equal(
          capturedWarnings.length,
          0,
          `${c.label}: unexpected warning emitted`
        );
      }

      // Silence expected diagnostic warnings during cross-module check calls
      const prevWarn = console.warn;
      console.warn = () => {};
      try {
        await withEnv(c.env, async () => {
          const cfg = nextConfigFactory(PHASE_PRODUCTION_BUILD);
          assert.ok(cfg.headers);
          const rules = await cfg.headers();
          const rootRule = rules.find((r) => r.source === '/(.*)');
          assert.ok(rootRule);
          const xfo = getHeaderValue(rootRule.headers, 'X-Frame-Options');
          const csp = getHeaderValue(rootRule.headers, 'Content-Security-Policy');
          const cspRo = getHeaderValue(rootRule.headers, 'Content-Security-Policy-Report-Only');

          if (c.expectedProd) {
            assert.equal(xfo, 'SAMEORIGIN', `${c.label}: XFO`);
            assert.ok(csp, `${c.label}: enforced CSP`);
            assert.equal(cspRo, undefined, `${c.label}: no Report-Only CSP`);
          } else {
            assert.equal(xfo, undefined, `${c.label}: no XFO`);
            assert.equal(csp, undefined, `${c.label}: no enforced CSP`);
            assert.ok(cspRo, `${c.label}: Report-Only CSP`);
            if (c.expectedAiStudioHeader) {
              assert.ok(
                cspRo.includes('https://aistudio.google.com'),
                `${c.label}: AI Studio frame-ancestors`
              );
            }
          }
        });

        // Verify csrf.ts follows the identical precedence for x-staff-test-token blocking
        const testTokReq = new NextRequest('https://greathomes.co.in/api/admin/developers', {
          method: 'POST',
          headers: {
            host: 'greathomes.co.in',
            'x-staff-test-token': 'S'.repeat(40),
          },
        });
        const csrfCheck = await validateMutationCsrf(
          testTokReq,
          makeEnvCopy({
            ...c.env,
            NODE_ENV: 'test',
            APP_URL: 'https://greathomes.co.in',
            NEXT_PUBLIC_SITE_URL: undefined,
            NEXT_PUBLIC_APP_URL: undefined,
            GH_STAFF_TEST_SHARED_SECRET: 'S'.repeat(40),
          })
        );
        // Must fail closed in Production even when NODE_ENV=test and GH_STAFF_TEST_SHARED_SECRET are set
        assert.equal(
          csrfCheck.ok,
          !c.expectedProd,
          `${c.label}: csrf.ts production precedence (got ${JSON.stringify(csrfCheck)})`
        );
      } finally {
        console.warn = prevWarn;
      }
    }
  });

  // ---------------------------------------------------------------------------
  // C. Centralized CSRF Protection Middleware
  // ---------------------------------------------------------------------------
  console.log('\n[C] Centralized API CSRF Protection');

  await runTest('CSRF-01: Middleware matcher covers /api/:path* and CSRF helper is Edge-safe', () => {
    assert.deepEqual(middlewareConfig.matcher, ['/api/:path*']);
    const csrfSrc = fs.readFileSync(path.resolve('src/lib/csrf.ts'), 'utf8');
    assert.ok(!csrfSrc.includes("from 'node:"), 'csrf.ts must not import node:* built-ins for Edge compatibility');
    assert.ok(!csrfSrc.includes("from 'crypto'"), 'csrf.ts must use Web Crypto rather than Node crypto');
    assert.ok(!csrfSrc.includes('../db'), 'csrf.ts must not import database modules');
  });

  await runTest('CSRF-02: Safe GET/HEAD/OPTIONS pass through middleware unconditionally', async () => {
    await withEnv(
      {
        APP_URL: 'https://greathomes.co.in',
        K_SERVICE: undefined,
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      async () => {
        for (const method of ['GET', 'HEAD', 'OPTIONS']) {
          const req = new NextRequest('https://greathomes.co.in/api/admin/projects', {
            method,
            headers: {
              host: 'greathomes.co.in',
              'sec-fetch-site': 'cross-site',
              origin: 'https://evil.example',
            },
          });
          const res = await middleware(req);
          assert.equal(res.status, 200);
          assert.equal(res.headers.get('x-middleware-next'), '1');
        }
      }
    );
  });

  await runTest('CSRF-03: Rejects cross-site Origin, Sec-Fetch-Site, null Origin, and cross-site Referer with 403 JSON', async () => {
    await withEnv(
      {
        APP_URL: 'https://greathomes.co.in',
        K_SERVICE: undefined,
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      async () => {
        const scenarios: Array<{ label: string; headers: Record<string, string>; expectedCode: string }> = [
          {
            label: 'mismatched Origin',
            headers: {
              host: 'greathomes.co.in',
              origin: 'https://evil.attacker',
              'sec-fetch-site': 'same-origin',
              cookie: 'gh_staff_session=abc',
            },
            expectedCode: 'CSRF_ORIGIN_MISMATCH',
          },
          {
            label: 'Sec-Fetch-Site: cross-site',
            headers: {
              host: 'greathomes.co.in',
              origin: 'https://greathomes.co.in',
              'sec-fetch-site': 'cross-site',
              cookie: 'gh_staff_session=abc',
            },
            expectedCode: 'CSRF_CROSS_SITE',
          },
          {
            label: 'Sec-Fetch-Site: same-site',
            headers: {
              host: 'greathomes.co.in',
              origin: 'https://greathomes.co.in',
              'sec-fetch-site': 'same-site',
            },
            expectedCode: 'CSRF_INVALID_FETCH_SITE',
          },
          {
            label: 'Sec-Fetch-Site: none',
            headers: {
              host: 'greathomes.co.in',
              'sec-fetch-site': 'none',
            },
            expectedCode: 'CSRF_INVALID_FETCH_SITE',
          },
          {
            label: 'Origin: null',
            headers: {
              host: 'greathomes.co.in',
              origin: 'null',
              cookie: 'gh_customer_token=xyz',
            },
            expectedCode: 'CSRF_ORIGIN_MISMATCH',
          },
          {
            label: 'Cross-site Referer without Origin',
            headers: {
              host: 'greathomes.co.in',
              referer: 'https://phish.example/submit',
              cookie: 'gh_customer_token=xyz',
            },
            expectedCode: 'CSRF_REFERER_MISMATCH',
          },
        ];

        for (const s of scenarios) {
          const req = new NextRequest('https://greathomes.co.in/api/customer/profile', {
            method: 'POST',
            headers: s.headers,
          });
          const res = await middleware(req);
          assert.equal(res.status, 403, `Expected 403 for ${s.label}`);
          assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
          assert.ok(res.headers.get('x-request-id'));
          const json = await res.json();
          assert.equal(json.success, false);
          assert.equal(json.code, s.expectedCode);
        }
      }
    );
  });

  await runTest('CSRF-04: Rejects headerless cookie-authenticated mutations and headerless protected API mutations', async () => {
    await withEnv(
      {
        APP_URL: 'https://greathomes.co.in',
        K_SERVICE: undefined,
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      async () => {
        const cookieReq = new NextRequest('https://greathomes.co.in/api/enquiries', {
          method: 'POST',
          headers: {
            host: 'greathomes.co.in',
            cookie: 'gh_customer_token=secret_tok',
          },
        });
        const cookieRes = await middleware(cookieReq);
        assert.equal(cookieRes.status, 403);
        assert.equal((await cookieRes.json()).code, 'CSRF_ORIGIN_REQUIRED');

        for (const [method, url] of [
          ['DELETE', 'https://greathomes.co.in/api/admin/projects'],
          ['DELETE', 'https://greathomes.co.in/api/customer/auth/logout'],
          ['POST', 'https://greathomes.co.in/api/projects'],
          ['POST', 'https://greathomes.co.in/api/site-visits'],
        ] as const) {
          const req = new NextRequest(url, {
            method,
            headers: { host: 'greathomes.co.in' },
          });
          const res = await middleware(req);
          assert.equal(res.status, 403, `Expected 403 for headerless ${method} ${url}`);
          assert.equal((await res.json()).code, 'CSRF_ORIGIN_REQUIRED');
        }
      }
    );
  });

  await runTest('CSRF-05: Allows legitimate same-origin requests including multipart uploads with lossless FormData read-back', async () => {
    await withEnv(
      {
        APP_URL: 'https://greathomes.co.in',
        K_SERVICE: undefined,
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      async () => {
        const form = new FormData();
        form.set('file', new Blob(['fake-image'], { type: 'image/webp' }), 'photo.webp');
        form.set('caption', 'Main elevation');
        const uploadReq = new NextRequest('https://greathomes.co.in/api/admin/media/upload', {
          method: 'POST',
          headers: {
            host: 'greathomes.co.in',
            origin: 'https://greathomes.co.in',
            'sec-fetch-site': 'same-origin',
            cookie: 'gh_staff_session=valid_session',
          },
          body: form,
        });

        const uploadRes = await middleware(uploadReq);
        assert.equal(uploadRes.headers.get('x-middleware-next'), '1');
        assert.equal(uploadReq.bodyUsed, false, 'CSRF middleware must never consume request body stream');

        // Confirm downstream handler can consume full multipart FormData payload after middleware
        const downstreamForm = await uploadReq.formData();
        const uploadedFile = downstreamForm.get('file') as Blob | null;
        assert.ok(uploadedFile, 'Uploaded file field must survive middleware intact');
        assert.equal(await uploadedFile.text(), 'fake-image');
        assert.equal(downstreamForm.get('caption'), 'Main elevation');

        for (const [method, url] of [
          ['PATCH', 'https://greathomes.co.in/api/customer/submissions/sub-1/media'],
          ['POST', 'https://greathomes.co.in/api/enquiries'],
          ['POST', 'https://greathomes.co.in/api/customer/auth/login'],
        ] as const) {
          const req = new NextRequest(url, {
            method,
            headers: {
              host: 'greathomes.co.in',
              origin: 'https://greathomes.co.in',
              'sec-fetch-site': 'same-origin',
              cookie: 'gh_customer_token=valid_tok',
            },
          });
          const res = await middleware(req);
          assert.equal(res.headers.get('x-middleware-next'), '1');
        }
      }
    );
  });

  await runTest('CSRF-06: Rejects hostile Host & X-Forwarded-Host spoofing when canonical origins exist (with or without Origin/Sec-Fetch-Site)', async () => {
    const prodEnv = makeEnvCopy({
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      K_SERVICE: undefined,
      APP_URL: 'https://greathomes.co.in',
      NEXT_PUBLIC_SITE_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      VERCEL_URL: undefined,
      VERCEL_BRANCH_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
    });

    // Attacker sends Host + X-Forwarded-Host + Origin matching attacker domain -> rejected
    const spoofWithOrigin = new NextRequest('https://greathomes.co.in/api/admin/projects', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'https',
        origin: 'https://evil.example',
      },
    });
    const allowedFromSpoof = getAllowedMutationOrigins(spoofWithOrigin, prodEnv);
    assert.equal(allowedFromSpoof.has('https://evil.example'), false);
    assert.ok(allowedFromSpoof.has('https://greathomes.co.in'));
    const spoofWithOriginRes = await validateMutationCsrf(spoofWithOrigin, prodEnv);
    assert.equal(spoofWithOriginRes.ok, false);
    if (!spoofWithOriginRes.ok) assert.equal(spoofWithOriginRes.code, 'CSRF_ORIGIN_MISMATCH');

    // Attacker sends matching Origin & Sec-Fetch-Site but hostile X-Forwarded-Host -> rejected
    const spoofForwardedOnly = new NextRequest('https://greathomes.co.in/api/customer/profile', {
      method: 'PATCH',
      headers: {
        host: 'greathomes.co.in',
        'x-forwarded-host': 'evil.example',
        origin: 'https://greathomes.co.in',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal((await validateMutationCsrf(spoofForwardedOnly, prodEnv)).ok, false);

    // Attacker sends NO Origin and NO Sec-Fetch-Site with hostile Host/X-Forwarded-Host on anonymous route -> rejected
    const spoofHeaderless = new NextRequest('https://greathomes.co.in/api/enquiries', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        'x-forwarded-host': 'evil.example',
      },
    });
    const spoofHeaderlessRes = await validateMutationCsrf(spoofHeaderless, prodEnv);
    assert.equal(spoofHeaderlessRes.ok, false);
    if (!spoofHeaderlessRes.ok) assert.equal(spoofHeaderlessRes.code, 'CSRF_ORIGIN_MISMATCH');

    // Vercel Preview platform host works without blindly trusting arbitrary X-Forwarded-Host
    const previewEnv = makeEnvCopy({
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      K_SERVICE: undefined,
      APP_URL: 'https://greathomes.co.in',
      VERCEL_URL: 'preview.greathomes.co.in',
    });
    const legitPreviewReq = new NextRequest('https://preview.greathomes.co.in/api/projects', {
      method: 'POST',
      headers: {
        host: 'preview.greathomes.co.in',
        'x-forwarded-host': 'preview.greathomes.co.in',
        'x-forwarded-proto': 'https',
        origin: 'https://preview.greathomes.co.in',
        'sec-fetch-site': 'same-origin',
        cookie: 'gh_staff_session=valid',
      },
    });
    assert.equal((await validateMutationCsrf(legitPreviewReq, previewEnv)).ok, true);

    const evilPreviewSpoof = new NextRequest('https://preview.greathomes.co.in/api/projects', {
      method: 'POST',
      headers: {
        host: 'attacker.example',
        'x-forwarded-host': 'attacker.example',
        origin: 'https://attacker.example',
        cookie: 'gh_staff_session=valid',
      },
    });
    assert.equal((await validateMutationCsrf(evilPreviewSpoof, previewEnv)).ok, false);
  });

  await runTest('CSRF-08: Removes global Bearer bypass and unused /api/webhooks/ exemption; scopes Bearer STRICTLY to HMAC-verified staff routes', async () => {
    const secret = 'Z'.repeat(48);
    const prodEnv = makeEnvCopy({
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      K_SERVICE: undefined,
      APP_URL: 'https://greathomes.co.in',
      GH_STAFF_SESSION_SECRET: secret,
    });

    // Unused /api/webhooks/ exemption removed
    assert.equal(isCsrfExemptPath('/api/webhooks/payment'), false);
    const webhookRes = await validateMutationCsrf(
      new NextRequest('https://greathomes.co.in/api/webhooks/payment', {
        method: 'POST',
        headers: { host: 'greathomes.co.in' },
      }),
      prodEnv
    );
    assert.equal(webhookRes.ok, false);

    // Real signed staff token created under test env
    let validStaffToken = '';
    await withEnv({ GH_STAFF_SESSION_SECRET: secret }, () => {
      validStaffToken = createStaffSessionToken('staff-user-1', 0);
    });

    // Arbitrary Bearer strings MUST NOT bypass CSRF on staff, auth, or customer routes
    for (const [method, url] of [
      ['POST', 'https://greathomes.co.in/api/admin/auth'],
      ['POST', 'https://greathomes.co.in/api/admin/developers'],
      ['POST', 'https://greathomes.co.in/api/projects'],
      ['POST', 'https://greathomes.co.in/api/customer/profile'],
      ['PATCH', 'https://greathomes.co.in/api/customer/profile'],
      ['POST', 'https://greathomes.co.in/api/site-visits'],
    ] as const) {
      const arbitraryReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          authorization: 'Bearer automation-token-123',
        },
      });
      assert.equal(
        await verifyScopedNonCookieCredential(arbitraryReq, prodEnv),
        false,
        `Arbitrary Bearer must be rejected for ${method} ${url}`
      );
      assert.equal((await validateMutationCsrf(arbitraryReq, prodEnv)).ok, false);
    }

    // Even a cryptographically valid staff Bearer MUST NOT bypass POST /api/admin/auth (login/bootstrap/reset) or /api/customer/*
    for (const [method, url] of [
      ['POST', 'https://greathomes.co.in/api/admin/auth'],
      ['POST', 'https://greathomes.co.in/api/customer/profile'],
      ['PATCH', 'https://greathomes.co.in/api/customer/profile'],
    ] as const) {
      const wrongEndpointReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          authorization: `Bearer ${validStaffToken}`,
        },
      });
      assert.equal(
        (await validateMutationCsrf(wrongEndpointReq, prodEnv)).ok,
        false,
        `Staff Bearer must not exempt non-staff-bearer endpoint ${method} ${url}`
      );
    }

    // Cryptographically valid staff Bearer IS accepted on staff Bearer routes without cookies/cross-site headers
    for (const [method, url] of [
      ['POST', 'https://greathomes.co.in/api/admin/developers'],
      ['POST', 'https://greathomes.co.in/api/projects'],
      ['DELETE', 'https://greathomes.co.in/api/admin/auth'],
    ] as const) {
      const okStaffReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          authorization: `Bearer ${validStaffToken}`,
        },
      });
      const res = await validateMutationCsrf(okStaffReq, prodEnv);
      assert.equal(res.ok, true, `Valid signed staff Bearer must pass on ${method} ${url}`);
      if (res.ok) assert.equal(res.reason, 'scoped_non_cookie_credential');

      // Session cookies + Bearer NEVER bypasses
      const cookieBypassReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          authorization: `Bearer ${validStaffToken}`,
          cookie: 'gh_staff_session=forged',
        },
      });
      assert.equal(hasSessionCookie(cookieBypassReq.headers), true);
      assert.equal((await validateMutationCsrf(cookieBypassReq, prodEnv)).ok, false);

      // Cross-site headers + valid Bearer NEVER bypasses
      const crossSiteReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          authorization: `Bearer ${validStaffToken}`,
          'sec-fetch-site': 'cross-site',
        },
      });
      assert.equal((await validateMutationCsrf(crossSiteReq, prodEnv)).ok, false);
    }
  });

  await runTest('CSRF-09: Endpoint-specific x-enquiry-token exemption applies ONLY to PATCH /api/enquiries/[id]/requirements and POST /api/site-visits with canonical token shape', async () => {
    const prodEnv = makeEnvCopy({
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      K_SERVICE: undefined,
      APP_URL: 'https://greathomes.co.in',
    });
    const issued = issueContinuationToken();

    // Valid token accepted on the two designated continuation endpoints
    for (const [method, url] of [
      ['PATCH', 'https://greathomes.co.in/api/enquiries/enq-123/requirements'],
      ['POST', 'https://greathomes.co.in/api/site-visits'],
    ] as const) {
      const okReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          'x-enquiry-token': issued.rawToken,
        },
      });
      const okRes = await validateMutationCsrf(okReq, prodEnv);
      assert.equal(okRes.ok, true);
      if (okRes.ok) assert.equal(okRes.reason, 'scoped_non_cookie_credential');

      // Malformed / short x-enquiry-token rejected
      const badShapeReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          'x-enquiry-token': 'short-forged-token',
        },
      });
      assert.equal((await validateMutationCsrf(badShapeReq, prodEnv)).ok, false);
    }

    // Valid x-enquiry-token MUST be rejected on ALL unrelated routes & methods
    for (const [method, url] of [
      ['POST', 'https://greathomes.co.in/api/enquiries'],
      ['POST', 'https://greathomes.co.in/api/enquiries/enq-123/requirements'],
      ['DELETE', 'https://greathomes.co.in/api/site-visits'],
      ['POST', 'https://greathomes.co.in/api/admin/projects'],
      ['POST', 'https://greathomes.co.in/api/customer/profile'],
      ['POST', 'https://greathomes.co.in/api/projects/p1/brochure/request'],
    ] as const) {
      const unrelatedReq = new NextRequest(url, {
        method,
        headers: {
          host: 'greathomes.co.in',
          'x-enquiry-token': issued.rawToken,
        },
      });
      assert.equal(
        (await validateMutationCsrf(unrelatedReq, prodEnv)).ok,
        false,
        `x-enquiry-token must not bypass CSRF on ${method} ${url}`
      );
    }
  });

  await runTest('CSRF-10: Production fails closed when canonical origins are missing, insecure http://, malformed, or conflicting (never derives from req.url/Host)', async () => {
    const bareProdOverrides: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      K_SERVICE: undefined,
      APP_URL: undefined,
      NEXT_PUBLIC_SITE_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      VERCEL_URL: undefined,
      VERCEL_BRANCH_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
    };
    const bareProdEnv = makeEnvCopy(bareProdOverrides);

    // 1. Missing canonical origins -> empty allowed set, configError, 403 even with matching req.url/Host/Origin
    assert.equal(resolveCanonicalOriginConfig(bareProdEnv).configError?.code, 'MISSING_CANONICAL_ORIGIN');
    const bareReq = new NextRequest('https://spoofed-prod.example/api/enquiries', {
      method: 'POST',
      headers: {
        host: 'spoofed-prod.example',
        origin: 'https://spoofed-prod.example',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal(getAllowedMutationOrigins(bareReq, bareProdEnv).size, 0);
    const bareRes = await validateMutationCsrf(bareReq, bareProdEnv);
    assert.equal(bareRes.ok, false);
    if (!bareRes.ok) assert.equal(bareRes.code, 'CSRF_ORIGIN_REQUIRED');

    await withEnv(bareProdOverrides, async () => {
      const mwRes = await middleware(bareReq);
      assert.equal(mwRes.status, 403);
      assert.equal((await mwRes.json()).code, 'CSRF_ORIGIN_REQUIRED');
    });

    // 2. Insecure http:// canonical origin in Production -> rejected fail closed
    const insecureHttpEnv = makeEnvCopy({
      ...bareProdOverrides,
      APP_URL: 'http://greathomes.co.in',
    });
    assert.equal(
      resolveCanonicalOriginConfig(insecureHttpEnv).configError?.code,
      'INSECURE_PRODUCTION_ORIGIN'
    );
    const httpReq = new NextRequest('http://greathomes.co.in/api/enquiries', {
      method: 'POST',
      headers: {
        host: 'greathomes.co.in',
        origin: 'http://greathomes.co.in',
      },
    });
    const httpRes = await validateMutationCsrf(httpReq, insecureHttpEnv);
    assert.equal(httpRes.ok, false);
    if (!httpRes.ok) assert.equal(httpRes.code, 'CSRF_ORIGIN_REQUIRED');

    // 3. Conflicting canonical origins across APP_URL vs NEXT_PUBLIC_SITE_URL -> fail closed
    const conflictingEnv = makeEnvCopy({
      ...bareProdOverrides,
      APP_URL: 'https://greathomes.co.in',
      NEXT_PUBLIC_SITE_URL: 'https://other.greathomes.co.in',
    });
    assert.equal(
      resolveCanonicalOriginConfig(conflictingEnv).configError?.code,
      'CONFLICTING_CANONICAL_ORIGINS'
    );
    const conflictReq = new NextRequest('https://greathomes.co.in/api/customer/profile', {
      method: 'PATCH',
      headers: {
        host: 'greathomes.co.in',
        origin: 'https://greathomes.co.in',
        'sec-fetch-site': 'same-origin',
      },
    });
    const conflictRes = await validateMutationCsrf(conflictReq, conflictingEnv);
    assert.equal(conflictRes.ok, false);
    if (!conflictRes.ok) assert.equal(conflictRes.code, 'CSRF_ORIGIN_REQUIRED');

    // 4. Malformed canonical origin -> fail closed
    const malformedEnv = makeEnvCopy({
      ...bareProdOverrides,
      APP_URL: 'https://user:pass@greathomes.co.in',
    });
    assert.equal(
      resolveCanonicalOriginConfig(malformedEnv).configError?.code,
      'MALFORMED_CANONICAL_ORIGIN'
    );
    assert.equal((await validateMutationCsrf(conflictReq, malformedEnv)).ok, false);
  });

  await runTest('CSRF-11: AI Studio *.run.app origin trust pins strictly to configured canonical APP_URL and narrows unconfigured fallback', async () => {
    const pinnedAiStudioEnv = makeEnvCopy({
      NODE_ENV: 'development',
      K_SERVICE: 'ais-dev-demo-123',
      APP_URL: 'https://ais-dev-demo-123-as.a.run.app',
      NEXT_PUBLIC_SITE_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      VERCEL: undefined,
      VERCEL_ENV: undefined,
    });

    const foreignSandboxReq = new NextRequest('https://ais-dev-demo-123-as.a.run.app/api/admin/projects', {
      method: 'POST',
      headers: {
        host: 'ais-dev-other-attacker.run.app',
        'x-forwarded-host': 'ais-dev-other-attacker.run.app',
        origin: 'https://ais-dev-other-attacker.run.app',
      },
    });
    assert.equal((await validateMutationCsrf(foreignSandboxReq, pinnedAiStudioEnv)).ok, false);

    const validPinnedReq = new NextRequest('https://ais-dev-demo-123-as.a.run.app/api/admin/projects', {
      method: 'POST',
      headers: {
        host: 'ais-dev-demo-123-as.a.run.app',
        origin: 'https://ais-dev-demo-123-as.a.run.app',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal((await validateMutationCsrf(validPinnedReq, pinnedAiStudioEnv)).ok, true);

    // Unconfigured AI Studio fallback only matches ais-(dev|pre)-*.run.app, never generic *.run.app
    const unpinnedAiStudioEnv = makeEnvCopy({
      NODE_ENV: 'development',
      K_SERVICE: 'ais-dev-demo-123',
      APP_URL: undefined,
      NEXT_PUBLIC_SITE_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      VERCEL: undefined,
      VERCEL_ENV: undefined,
    });
    const genericRunAppReq = new NextRequest('https://evil-service.run.app/api/admin/projects', {
      method: 'POST',
      headers: {
        host: 'evil-service.run.app',
        origin: 'https://evil-service.run.app',
      },
    });
    assert.equal((await validateMutationCsrf(genericRunAppReq, unpinnedAiStudioEnv)).ok, false);

    const sandboxFallbackReq = new NextRequest('https://ais-dev-demo-123.asia-southeast1.run.app/api/admin/projects', {
      method: 'POST',
      headers: {
        host: 'ais-dev-demo-123.asia-southeast1.run.app',
        origin: 'https://ais-dev-demo-123.asia-southeast1.run.app',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal((await validateMutationCsrf(sandboxFallbackReq, unpinnedAiStudioEnv)).ok, true);
  });

  await runTest('CSRF-12: x-staff-test-token never falls back to token-length self-certification without GH_STAFF_TEST_SHARED_SECRET', async () => {
    const noSecretTestEnv = makeEnvCopy({
      NODE_ENV: 'test',
      K_SERVICE: undefined,
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      APP_URL: 'http://localhost:3000',
      GH_STAFF_TEST_SHARED_SECRET: undefined,
    });

    const reqWithoutConfiguredSecret = new NextRequest('http://localhost:3000/api/admin/developers', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        'x-staff-test-token': 'T'.repeat(48),
      },
    });
    assert.equal(await verifyScopedNonCookieCredential(reqWithoutConfiguredSecret, noSecretTestEnv), false);
    assert.equal((await validateMutationCsrf(reqWithoutConfiguredSecret, noSecretTestEnv)).ok, false);

    const shortSecretEnv = makeEnvCopy({
      NODE_ENV: 'test',
      K_SERVICE: undefined,
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      APP_URL: 'http://localhost:3000',
      GH_STAFF_TEST_SHARED_SECRET: 'short',
    });
    assert.equal((await validateMutationCsrf(reqWithoutConfiguredSecret, shortSecretEnv)).ok, false);

    const validSecret = 'S'.repeat(40);
    const validSecretEnv = makeEnvCopy({
      NODE_ENV: 'test',
      K_SERVICE: undefined,
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      APP_URL: 'http://localhost:3000',
      GH_STAFF_TEST_SHARED_SECRET: validSecret,
    });
    const validReq = new NextRequest('http://localhost:3000/api/admin/developers', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        'x-staff-test-token': validSecret,
      },
    });
    assert.equal((await validateMutationCsrf(validReq, validSecretEnv)).ok, true);
  });

  await runTest('CSRF-13: Brochure request is no longer anonymously CSRF-exempt and Bearer rules exclude 405 stubs and GET-only routes', async () => {
    const prodEnv = makeEnvCopy({
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
      K_SERVICE: undefined,
      APP_URL: 'https://greathomes.co.in',
      NEXT_PUBLIC_SITE_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
    });

    // Headerless brochure request without Origin/Sec-Fetch-Site MUST fail closed with 403 CSRF_ORIGIN_REQUIRED
    const headerlessBrochureReq = new NextRequest(
      'https://greathomes.co.in/api/projects/proj-1/brochure/request',
      {
        method: 'POST',
        headers: { host: 'greathomes.co.in' },
      }
    );
    const brochureCsrfRes = await validateMutationCsrf(headerlessBrochureReq, prodEnv);
    assert.equal(brochureCsrfRes.ok, false);
    if (!brochureCsrfRes.ok) assert.equal(brochureCsrfRes.code, 'CSRF_ORIGIN_REQUIRED');

    // Same-origin brochure request still passes CSRF
    const sameOriginBrochureReq = new NextRequest(
      'https://greathomes.co.in/api/projects/proj-1/brochure/request',
      {
        method: 'POST',
        headers: {
          host: 'greathomes.co.in',
          origin: 'https://greathomes.co.in',
          'sec-fetch-site': 'same-origin',
        },
      }
    );
    assert.equal((await validateMutationCsrf(sameOriginBrochureReq, prodEnv)).ok, true);

    // Remaining 4 genuinely anonymous cookie-optional POST routes pass without cookies
    for (const anonPath of [
      '/api/enquiries',
      '/api/location/consent',
      '/api/location/gps',
      '/api/telemetry/events',
    ]) {
      const anonReq = new NextRequest(`https://greathomes.co.in${anonPath}`, {
        method: 'POST',
        headers: { host: 'greathomes.co.in' },
      });
      const res = await validateMutationCsrf(anonReq, prodEnv);
      assert.equal(res.ok, true, `Anonymous cookie-optional POST must remain allowed: ${anonPath}`);
      if (res.ok) assert.equal(res.reason, 'anonymous_api_without_cookies');
    }

    // Narrowed STAFF_BEARER_MUTATION_RULES: exclude 405 stubs and GET-only subroutes
    for (const [method, stubOrReadPath] of [
      ['POST', '/api/admin/audit'],
      ['DELETE', '/api/admin/audit/id-1'],
      ['POST', '/api/admin/system/migration-compare'],
      ['POST', '/api/admin/system/migration-diagnostic'],
      ['POST', '/api/admin/system/migration-reconciliation'],
      ['POST', '/api/admin/system/migration-recovery-plan'],
      ['PATCH', '/api/admin/system/migration-clone-rehearsal'],
      ['POST', '/api/locations/new-town/activity'],
      ['POST', '/api/projects/p1/brochure/request'],
      ['GET', '/api/admin/projects/p1/brochure'],
    ] as const) {
      assert.equal(
        isStaffBearerCredentialRoute(method, stubOrReadPath),
        false,
        `Non-mutation/stub route must not accept Bearer CSRF exemption: ${method} ${stubOrReadPath}`
      );
    }

    // Real staff mutation endpoints remain covered
    for (const [method, staffPath] of [
      ['POST', '/api/admin/system/migration-clone-rehearsal'],
      ['POST', '/api/admin/portfolios/clients'],
      ['POST', '/api/admin/portfolios/p1/versions/generate'],
      ['POST', '/api/locations'],
      ['PATCH', '/api/projects/p1/rera'],
      ['POST', '/api/rent/r1/status'],
      ['DELETE', '/api/resale/r2'],
    ] as const) {
      assert.equal(
        isStaffBearerCredentialRoute(method, staffPath),
        true,
        `Real staff mutation must remain covered: ${method} ${staffPath}`
      );
    }
  });

  await runTest('AUTH-01: Route-level authentication rejects unauthenticated/invalid-token mutations with 401/403', async () => {
    const { PATCH: patchCustomerProfile } = await import('../app/api/customer/profile/route.ts');
    const { POST: postProjects } = await import('../app/api/projects/route.ts');
    const { POST: postSiteVisits } = await import('../app/api/site-visits/route.ts');
    const { PATCH: patchEnquiryReq } = await import('../app/api/enquiries/[id]/requirements/route.ts');
    const { enquiryRepository } = await import('../src/domain/enquiry/repositories/enquiryRepository.ts');
    const { enableTestMemoryRateLimit } = await import('../src/lib/rateLimit.ts');

    await withEnv(
      {
        NODE_ENV: 'test',
        PERSISTENCE_PROVIDER: 'memory',
        K_SERVICE: undefined,
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        APP_ENV: undefined,
        GH_DEPLOYMENT_ENV: undefined,
        GH_RUNTIME_ENV: undefined,
      },
      async () => {
        enableTestMemoryRateLimit(true);
        enquiryRepository.enableTestMemoryPersistence(true);
        enquiryRepository.clearMemoryForTesting();
        // Unauthenticated staff route -> 401
        const projRes = await postProjects(
          new NextRequest('http://localhost:3000/api/projects', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer forged.invalid.token',
            },
            body: JSON.stringify({ name: 'Test' }),
          })
        );
        assert.equal(projRes.status, 401);

        // Unauthenticated customer route -> 401
        const custRes = await patchCustomerProfile(
          new NextRequest('http://localhost:3000/api/customer/profile', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'Test' }),
          })
        );
        assert.equal(custRes.status, 401);

        // Unauthenticated standalone site-visit scheduling -> 401
        const svUnauthRes = await postSiteVisits(
          new NextRequest('http://localhost:3000/api/site-visits', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              enquiryId: 'enq-any',
              visitType: 'IN_PERSON',
              preferredDate: '2026-12-28',
              preferredTimeWindow: '10:00 AM - 12:00 PM',
            }),
          })
        );
        assert.equal(svUnauthRes.status, 401);

        // Missing or wrong continuation token on PATCH /api/enquiries/[id]/requirements -> 403
        const issued = issueContinuationToken();
        const createdEnq = await enquiryRepository.create({
          contextType: 'PROJECT',
          projectId: 'p1',
          buyerName: 'Buyer',
          buyerPhone: '+919830011223',
          preferredContact: 'CALL',
          metadata: { _continuation: issued.record },
        });
        const noTokenReqRes = await patchEnquiryReq(
          new NextRequest(`http://localhost:3000/api/enquiries/${createdEnq.id}/requirements`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
            },
            body: JSON.stringify({ preferredBhk: '3 BHK' }),
          }),
          { params: Promise.resolve({ id: createdEnq.id }) }
        );
        assert.equal(noTokenReqRes.status, 403);

        const bogusToken = issueContinuationToken().rawToken; // syntactically 43-char valid, wrong hash
        const badReqRes = await patchEnquiryReq(
          new NextRequest(`http://localhost:3000/api/enquiries/${createdEnq.id}/requirements`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              'x-enquiry-token': bogusToken,
            },
            body: JSON.stringify({ preferredBhk: '3 BHK' }),
          }),
          { params: Promise.resolve({ id: createdEnq.id }) }
        );
        assert.equal(badReqRes.status, 403);
      }
    );
  });

  await runTest('CSRF-07: All API mutation route files reside under /api/* covered by middleware matcher', () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name === 'route.ts' || entry.name === 'route.js') out.push(full);
      }
      return out;
    };
    const apiRoot = path.resolve('app/api');
    const allRoutes = walk(apiRoot);
    let mutationRouteFiles = 0;
    for (const r of allRoutes) {
      const content = fs.readFileSync(r, 'utf8');
      if (/export\s+async\s+function\s+(POST|PUT|PATCH|DELETE)\b/.test(content)) {
        mutationRouteFiles++;
        const rel = path.relative(path.resolve('app'), r).replace(/\\/g, '/');
        assert.ok(rel.startsWith('api/'), `Mutation route outside /api: ${rel}`);
      }
    }
    assert.ok(allRoutes.length >= 220, `Expected >=220 API routes, found ${allRoutes.length}`);
    assert.ok(mutationRouteFiles >= 153, `Expected >=153 mutation route files, found ${mutationRouteFiles}`);
  });

  // ---------------------------------------------------------------------------
  // D. Cryptographic Secret Isolation
  // ---------------------------------------------------------------------------
  console.log('\n[D] Cryptographic Secret & Salt Isolation');

  await runTest('SEC-01: BROCHURE_TOKEN_SECRET fails closed in Production and never falls back to auth/staff secrets', async () => {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        K_SERVICE: undefined,
        BROCHURE_TOKEN_SECRET: undefined,
        CUSTOMER_AUTH_SECRET: 'C'.repeat(48),
        GH_STAFF_SESSION_SECRET: 'S'.repeat(48),
        CUSTOMER_SESSION_SECRET: 'U'.repeat(48),
        ADMIN_JWT_SECRET: 'A'.repeat(48),
      },
      () => {
        assert.throws(
          () => createBrochureDownloadToken({ projectId: 'p1', brochureId: 'b1' }),
          (err: any) => err?.statusCode === 503 && err?.code === 'BROCHURE_SECRET_UNCONFIGURED'
        );

        process.env.BROCHURE_TOKEN_SECRET = 'too-short-secret';
        assert.throws(
          () => createBrochureDownloadToken({ projectId: 'p1', brochureId: 'b1' }),
          (err: any) => err?.statusCode === 503 && err?.code === 'BROCHURE_SECRET_UNCONFIGURED'
        );

        process.env.BROCHURE_TOKEN_SECRET = 'B'.repeat(40);
        const token = createBrochureDownloadToken({ projectId: 'p1', brochureId: 'b1' });
        const verified = verifyBrochureDownloadToken(token, 'p1');
        assert.equal(verified.valid, true);
        assert.equal(verified.payload?.brochureId, 'b1');
      }
    );
  });

  await runTest('SEC-02: VISITOR_IP_HASH_SALT fails closed in Production and never falls back to session/auth secrets', async () => {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        K_SERVICE: undefined,
        VISITOR_IP_HASH_SALT: undefined,
        SESSION_SECRET: 'S'.repeat(48),
        CUSTOMER_AUTH_SECRET: 'C'.repeat(48),
        GH_STAFF_SESSION_SECRET: 'G'.repeat(48),
      },
      () => {
        assert.throws(
          () => hashVisitorIp('203.0.113.10'),
          (err: any) => err?.statusCode === 503 && err?.code === 'VISITOR_IP_HASH_SALT_UNCONFIGURED'
        );

        process.env.VISITOR_IP_HASH_SALT = 'short-salt';
        assert.throws(
          () => hashVisitorIp('203.0.113.10'),
          (err: any) => err?.statusCode === 503 && err?.code === 'VISITOR_IP_HASH_SALT_UNCONFIGURED'
        );

        process.env.VISITOR_IP_HASH_SALT = 'V'.repeat(40);
        const h1 = hashVisitorIp('203.0.113.10');
        const h2 = hashVisitorIp('203.0.113.10');
        assert.ok(h1 && h1.length === 32);
        assert.equal(h1, h2);
      }
    );

    await withEnv(
      {
        NODE_ENV: 'test',
        K_SERVICE: undefined,
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        VISITOR_IP_HASH_SALT: undefined,
      },
      () => {
        const testHash = hashVisitorIp('203.0.113.10');
        assert.ok(testHash && testHash.length === 32);
      }
    );
  });

  // ---------------------------------------------------------------------------
  // E. Proxy IP Trust & Provenance Verification
  // ---------------------------------------------------------------------------
  console.log('\n[E] Proxy IP Trust & Ingress Provenance');

  await runTest('PRX-01: Default configuration fails closed and rejects forged proxy headers', async () => {
    await withEnv(
      {
        TRUST_VERCEL_PROXY: undefined,
        VERCEL_EDGE_INGRESS_ENFORCED: undefined,
        TRUST_CLOUDFLARE_PROXY: undefined,
        TRUST_REVERSE_PROXY: undefined,
        ORIGIN_INGRESS_SHARED_SECRET: undefined,
        TRUSTED_PROXY_COUNT: '1',
      },
      () => {
        const headers = new Headers({
          'x-vercel-id': 'bom1::edge-123',
          'x-vercel-forwarded-for': '198.51.100.25',
          'x-forwarded-for': '198.51.100.25',
        });
        assert.equal(hasVerifiedVercelProvenance(headers), false);
        assert.equal(extractTrustedClientIp(headers), null);
      }
    );
  });

  await runTest('PRX-02: Attested Vercel ingress extracts right-to-left hop and constant-time secret handles mismatched lengths cleanly', async () => {
    await withEnv(
      {
        TRUST_VERCEL_PROXY: 'true',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VERCEL_EDGE_INGRESS_ENFORCED: 'true',
        ORIGIN_INGRESS_SHARED_SECRET: 'expected-ingress-secret-123456',
        TRUSTED_PROXY_COUNT: '1',
      },
      () => {
        const badSecretHeaders = new Headers({
          'x-vercel-id': 'bom1::edge-123',
          'x-origin-ingress-secret': 'short',
          'x-vercel-forwarded-for': '198.51.100.77',
        });
        assert.equal(hasVerifiedVercelProvenance(badSecretHeaders), false);
        assert.equal(extractTrustedClientIp(badSecretHeaders), null);

        const goodHeaders = new Headers({
          'x-vercel-id': 'bom1::edge-123',
          'x-origin-ingress-secret': 'expected-ingress-secret-123456',
          'x-vercel-forwarded-for': '1.2.3.4, 203.0.113.42',
        });
        assert.equal(hasVerifiedVercelProvenance(goodHeaders), true);
        assert.equal(extractTrustedClientIp(goodHeaders), '203.0.113.42');
      }
    );
  });

  // ---------------------------------------------------------------------------
  // F. Dependency Alignment & Smoke Execution
  // ---------------------------------------------------------------------------
  console.log('\n[F] Dependency Baseline, Lockfiles & Runtime Smoke');

  await runTest('DEP-01: package.json, package-lock.json, bun.lock, and node_modules align upgraded security baselines and overrides', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    const pkgLock = JSON.parse(fs.readFileSync(path.resolve('package-lock.json'), 'utf8'));
    const bunLockText = fs.readFileSync(path.resolve('bun.lock'), 'utf8');

    const expected: Record<string, { depKey: 'dependencies' | 'devDependencies'; ver: string }> = {
      next: { depKey: 'dependencies', ver: '15.5.29' },
      'eslint-config-next': { depKey: 'devDependencies', ver: '15.5.29' },
      sharp: { depKey: 'dependencies', ver: '0.35.5' },
      'drizzle-orm': { depKey: 'dependencies', ver: '0.45.4' },
      'drizzle-kit': { depKey: 'devDependencies', ver: '0.31.11' },
      uuid: { depKey: 'dependencies', ver: '11.1.1' },
    };

    for (const [name, spec] of Object.entries(expected)) {
      assert.equal(pkg[spec.depKey][name], spec.ver, `package.json ${name} mismatch`);
      assert.equal(
        pkgLock.packages?.[`node_modules/${name}`]?.version,
        spec.ver,
        `package-lock.json ${name} mismatch`
      );
      assert.ok(
        bunLockText.includes(`"${name}@${spec.ver}"`),
        `bun.lock must pin ${name}@${spec.ver}`
      );
      const installedPkg = JSON.parse(
        fs.readFileSync(path.resolve(`node_modules/${name}/package.json`), 'utf8')
      );
      assert.equal(installedPkg.version, spec.ver, `node_modules/${name} mismatch`);
    }

    // Verify transitive vulnerability fixes & zero nested postcss 8.4.31
    assert.equal(fs.existsSync(path.resolve('node_modules/next/node_modules/postcss')), false);
    const postcssPkg = JSON.parse(fs.readFileSync(path.resolve('node_modules/postcss/package.json'), 'utf8'));
    const wsPkg = JSON.parse(fs.readFileSync(path.resolve('node_modules/ws/package.json'), 'utf8'));
    const crossSpawnPkg = JSON.parse(fs.readFileSync(path.resolve('node_modules/cross-spawn/package.json'), 'utf8'));
    assert.equal(postcssPkg.version, '8.5.35');
    assert.equal(wsPkg.version, '8.23.2');
    assert.equal(crossSpawnPkg.version, '7.1.2');
    assert.equal(pkgLock.packages?.['node_modules/postcss']?.version, '8.5.35');
    assert.equal(pkgLock.packages?.['node_modules/ws']?.version, '8.23.2');
    assert.equal(pkgLock.packages?.['node_modules/cross-spawn']?.version, '7.1.2');
    assert.equal(pkgLock.packages?.['node_modules/next/node_modules/postcss'], undefined);
  });

  await runTest('DEP-02: sharp@0.35.5, uuid@11.1.1, and drizzle-orm@0.45.4 execute cleanly offline', async () => {
    const id = uuidv4();
    assert.equal(uuidValidate(id), true);
    assert.equal(uuidVersion(id), 4);

    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const webpBuf = await sharp(pngBuf).webp({ quality: 80 }).toBuffer();
    const avifBuf = await sharp(pngBuf).avif({ quality: 55 }).toBuffer();
    const meta = await sharp(webpBuf).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 64);
    assert.ok(avifBuf.byteLength > 0);

    const q = sql`SELECT 1`;
    assert.ok(q);
    assert.ok(dbSchema.projects);
    assert.ok(dbSchema.propertyPortfolios);
  });

  // ---------------------------------------------------------------------------
  // G. Documentation & Env Consistency
  // ---------------------------------------------------------------------------
  console.log('\n[G] Environment & Cutover Documentation Consistency');

  await runTest('DOC-01: .env.example and production-cutover.md document required Phase F/F.2 keys and fail-closed defaults', () => {
    const envEx = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    for (const required of [
      'DATABASE_URL=',
      'DIRECT_DATABASE_URL=',
      'PREVIEW_DATABASE_URL=',
      'TRUST_VERCEL_PROXY="false"',
      'VERCEL_EDGE_INGRESS_ENFORCED="false"',
      'TRUSTED_PROXY_COUNT="1"',
      'BROCHURE_TOKEN_SECRET=',
      'VISITOR_IP_HASH_SALT=',
      'REQUIRE_BROCHURE_SHA256="false"',
      'ENABLE_SEEDING="false"',
      'MEDIA_CUSTOM_DOMAIN_VERIFIED="false"',
      'R2_PRIVATE_BUCKET=',
      'NEXT_PUBLIC_CARTO_API_KEY=',
      'NEXT_PUBLIC_CARTO_BASEMAP_STYLE=',
    ]) {
      assert.ok(envEx.includes(required), `.env.example missing: ${required}`);
    }

    const cutover = fs.readFileSync(path.resolve('docs/deployment/production-cutover.md'), 'utf8');
    for (const docToken of [
      '15.5.29',
      '8.5.35',
      '8.23.2',
      '7.1.2',
      '0.35.5',
      '0.45.4',
      '0.31.11',
      '11.1.1',
      'VISITOR_IP_HASH_SALT',
      'BROCHURE_TOKEN_SECRET',
      'DIRECT_DATABASE_URL',
      'TRUST_VERCEL_PROXY=true',
      'VERCEL_EDGE_INGRESS_ENFORCED=true',
      'REQUIRE_BROCHURE_SHA256=false',
    ]) {
      assert.ok(cutover.includes(docToken), `production-cutover.md missing: ${docToken}`);
    }
  });

  console.log('\n============================================================');
  console.log(`  Phase F Test Summary: ${passed} passed, ${failed} failed`);
  console.log('============================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
