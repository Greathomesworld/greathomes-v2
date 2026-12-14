# Great Homes production cutover checklist

This runbook is a gate, not proof that production has been changed. Keep the PR in draft until every applicable check is complete.

## Dependency security baseline

- `next` and `eslint-config-next` must remain on the patched `15.5.29`-or-later 15.x security line (do not use `15.5.28` or earlier for a production release).
- Transitive security overrides in `package.json` (`postcss@^8.5.35`, `ws@^8.23.2`, `cross-spawn@^7.1.2`) must remain enforced and reflected identically in `package-lock.json` and `bun.lock`.
- `sharp` must remain on `0.35.5` or later to pair with the patched Next.js image-optimization path.
- `drizzle-orm` and `drizzle-kit` must remain on `0.45.4` and `0.31.11` respectively (`uuid` pinned to `11.1.1`); keep both `package-lock.json` and `bun.lock` synchronized and rerun CI after future upgrades.
- CI blocks high/critical npm audit findings on supported production paths and performs TypeScript, authentication, CSRF, header, and build smoke checks. Passing CI still does not prove live SMS delivery, R2 bucket readiness, or production database readiness.

## 1. Preview gate

- Confirm the latest Vercel Preview deployment is successful and verify preview traffic uses an isolated non-production Neon branch via `PREVIEW_DATABASE_URL` (never Production `DATABASE_URL`).
- Confirm Production HTTP security headers (`Content-Security-Policy` enforced without `Report-Only`, `X-Frame-Options: SAMEORIGIN`) cannot be downgraded via `NEXT_PUBLIC_APP_ENV`.
- Complete the real SMS flow with a test phone: send OTP, reject an incorrect OTP, reject an expired/reused OTP, sign in to an existing verified account, complete a new profile (name + email), refresh a protected page, and log out.
- Verify same-origin browser mutations (`POST`/`PUT`/`PATCH`/`DELETE`) succeed across admin, customer, enquiry, and `multipart/form-data` media uploads while cross-site `Origin` / `Sec-Fetch-Site` requests receive `403`.

## 2. Production environment gate

Before the production deployment, configure the following in Vercel **Production** (Preview-only values do not carry over automatically):

### Core URLs & Environment
- `APP_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL` — canonical HTTPS Production origin (used for `metadataBase`, sitemaps, and origin/CSRF validation). Do NOT rely on `NEXT_PUBLIC_APP_ENV` for security behavior.

### Database Connections (Neon)
- `DATABASE_URL` — verified Production Neon pooled connection string (`-pooler`) for runtime queries.
- `DIRECT_DATABASE_URL` — direct unpooled Production Neon connection string used **strictly** by CLI migration scripts (`scripts/run-migrations.ts`, `scripts/migration-preflight.ts`); must never contain `-pooler`.
- `PREVIEW_DATABASE_URL` — never point this to Production; keep separated for Preview/AI Studio branches.
- `PERSISTENCE_PROVIDER=postgres`.
- `ENABLE_SEEDING=false` (never enable seeding or set `ALLOW_PRODUCTION_SEED` in Production).

### Cryptographic Secrets (Independent CSPRNG >= 32 characters each)
- `CUSTOMER_AUTH_SECRET` — independent random secret >= 32 chars (do not reuse across services).
- `GH_STAFF_SESSION_SECRET` — independent random secret >= 32 chars.
- `BROCHURE_TOKEN_SECRET` — independent random secret >= 32 chars (Phase F removed all fallback to auth/staff secrets; missing or < 32 chars fails closed with `503`).
- `VISITOR_IP_HASH_SALT` — independent random salt >= 32 chars (Phase F removed all fallback to session/auth secrets; missing or < 32 chars fails closed with `503`).

### Proxy IP Trust & Rate Limiting (Vercel Edge)
- Fail-closed defaults in `.env.example` keep `TRUST_VERCEL_PROXY="false"` and `VERCEL_EDGE_INGRESS_ENFORCED="false"`.
- On **Vercel Production** deployments where ingress is strictly behind Vercel Edge, set:
  - `TRUST_VERCEL_PROXY=true`
  - `VERCEL_EDGE_INGRESS_ENFORCED=true`
  - `TRUSTED_PROXY_COUNT=1`
- If fronting Vercel behind an additional custom reverse proxy/CDN, configure `ORIGIN_INGRESS_SHARED_SECRET` (or Cloudflare mTLS variables) and adjust `TRUSTED_PROXY_COUNT` deliberately.

### Auth, SMS, Media Storage & Road Routing
- `TWOFACTOR_API_KEY` — secret value, server-side only.
- `TWOFACTOR_OTP_TEMPLATE=Greathomes`, `TWOFACTOR_OTP_LENGTH=4`.
- `STORAGE_PROVIDER=s3`, `S3_ENDPOINT`, `S3_REGION=auto`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL` — verify actual public R2 bucket naming and DNS/SSL status in Cloudflare R2 before flipping `MEDIA_CUSTOM_DOMAIN_VERIFIED=true`.
- `R2_PRIVATE_ACCOUNT_ID`, `R2_PRIVATE_ENDPOINT`, `R2_PRIVATE_REGION=auto`, `R2_PRIVATE_BUCKET`, `R2_PRIVATE_ACCESS_KEY_ID`, `R2_PRIVATE_SECRET_ACCESS_KEY` — dedicated private bucket for portfolio PDFs and private assets.
- `REQUIRE_BROCHURE_SHA256=false` — keep disabled by default; enable only after confirming every active project brochure metadata record contains a verified SHA-256 checksum.
- `ROAD_ROUTING_PROVIDER=openrouteservice`, `OPENROUTESERVICE_API_KEY`, `OPENROUTESERVICE_BASE_URL=https://api.heigit.org`, `ROAD_ROUTING_TIMEOUT_MS=2000`, `ROAD_ROUTING_CACHE_TTL=86400`, `ROAD_ROUTING_CACHE_TTL_SECONDS=86400`, `ROAD_ROUTING_DAILY_BUDGET=1500`.

### Strictly Prohibited in Production
- Never prefix any secret with `NEXT_PUBLIC_`.
- Never configure `GH_STAFF_BOOTSTRAP_ENABLED`, `GH_SUPER_ADMIN_BOOTSTRAP_TOKEN`, `GH_STAFF_TEST_SHARED_SECRET`, `ALLOW_PRODUCTION_SEED`, `ALLOW_DEV_MEMORY_RATE_LIMIT=true`, `OTP_TEST_ISOLATED=true`, or `MEDIA_TEST_ISOLATED=true` in Production.

## 3. Database readiness

1. Take or verify a restorable Neon snapshot and confirm `DIRECT_DATABASE_URL` targets the verified direct unpooled Production endpoint (never `-pooler`, never Preview).
2. Run migration preflight and plan inspection via `scripts/migration-preflight.ts` before applying migrations.
3. Apply migrations `0000`–`0025` sequentially via `scripts/run-migrations.ts` (all 26 migrations were rehearsed on disposable clone `rehearsal-prod-clone-0015-0025`). Confirm 26 ledger rows, zero checksum mismatches, zero invalid indexes, and zero unvalidated constraints.
4. Keep `ALLOW_RUNTIME_DDL` disabled (`false`); never rely on runtime DDL in Production.

## 4. Staff admin readiness

Before opening Production traffic, verify that at least one active `SUPER_ADMIN` with a working password exists in the **production** `staff_users` table. Do not use Preview data, Preview bootstrap tokens, or Preview passwords. Production web bootstrap is intentionally disabled.

Verify that staff login, page refresh, logout, disabled-account denial, role changes, and last-super-admin protections work against Preview before Production cutover.

## 5. Release and rollback

- Confirm CI checks pass (TypeScript, ESLint, Phase F security suite, existing migration and domain tests, plus Production build smoke in CI).
- Confirm separate Preview/Production Neon branches, Production Vercel environment variables, Production R2 bucket connectivity, schema migration verification, and Super Admin readiness.
- After deployment, smoke-test response headers (`Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`), CSRF enforcement, public pages, admin login, customer OTP, brochure downloads, and enquiry submission.
- If a smoke test fails, roll back the Vercel deployment to the previous known-good build and investigate before retrying.

## Current known limitation

This checklist documents configuration requirements only and does not claim any live Production environment variables, R2 buckets, SSL custom domains, Production migrations, or Super Admin accounts have been provisioned or modified. Those require explicit operator execution and verification in the hosting, R2, and Neon consoles.
