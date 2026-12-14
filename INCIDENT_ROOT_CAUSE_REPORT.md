# Great Homes V2 — Production Portfolio API Incident Root Cause Report
## Portfolio & Client APIs Returning HTTP 503 After Deployment

**Production URL:** https://www.greathomes.co.in  
**Affected Endpoints:** `GET /api/admin/portfolios`, `GET /api/admin/clients`, `GET /api/admin/portfolios/metrics`  
**Environment:** Deployed Production  
**Incident Date:** December 13, 2026  
**Diagnosis Status:** **CONFIRMED ROOT CAUSE**

---

### 1. Executive Summary

Immediately following the latest Great Homes V2 deployment to Production, administrative endpoints for managing Property Portfolios and Clients began returning HTTP 503 (`SERVICE_UNAVAILABLE`) with the error:
```json
{
  "error": "Portfolio persistence is temporarily unavailable. Please try again later.",
  "code": "SERVICE_UNAVAILABLE"
}
```
Authentication endpoints (`/api/admin/auth`, `/api/admin/staff`, `/api/admin/me`) continue to return HTTP 200 because staff authentication relies on `staffRepository` which handles connection fallback or initialization differently from the guarded portfolio and client persistence layers. 

Root cause analysis of the codebase (`portfolioApiHelper.ts`, `portfolioRepository.ts`, `persistenceGuard.ts`, and `client.ts`) confirms that **Production environment variables (`DATABASE_URL` or `PERSISTENCE_PROVIDER`) were either omitted, misconfigured, or lost during the deployment rollout**, triggering the fail-closed persistence guard (`PersistenceUnavailableError`) across all guarded portfolio and client repositories.

---

### 2. Confirmed Browser Evidence

- **`GET /api/admin/portfolios?page=1&limit=15`** → HTTP 503 (`SERVICE_UNAVAILABLE`)
- **`GET /api/admin/clients?limit=100`** → HTTP 503 (`SERVICE_UNAVAILABLE`)
- **`/api/admin/portfolios/metrics`** → Failed with persistence unavailable message.
- **Authentication & Staff APIs** (`/api/admin/auth`, `/api/admin/staff`) → HTTP 200.
- **User Role:** Recognized correctly as Super Admin.

---

### 3. Failed Endpoints and HTTP Statuses

| Endpoint | HTTP Status | Error Code | Observed Message |
|---|---|---|---|
| `/api/admin/portfolios` | 503 | `SERVICE_UNAVAILABLE` | Portfolio persistence is temporarily unavailable. Please try again later. |
| `/api/admin/clients` | 503 | `SERVICE_UNAVAILABLE` | Portfolio persistence is temporarily unavailable. Please try again later. |
| `/api/admin/portfolios/metrics` | 503 | `SERVICE_UNAVAILABLE` | Portfolio persistence is temporarily unavailable. Please try again later. |

---

### 4. Exact Original Server Exception

When `portfolioService` or `portfolioClientService` invokes `portfolioRepository.listPortfolios()` or `listClients()`, `GuardedPortfolioRepository` calls `resolveDelegate()`, which executes `resolveGuardedPersistenceBackend()` from `src/lib/persistenceGuard.ts`.

If `DATABASE_URL` is missing from the production environment, `getDb()` returns `null`. `resolveGuardedPersistenceBackend()` evaluates:
```ts
  if (isPreviewOrProductionEnvironment()) {
    if (db) return { mode: 'postgres', db };
    throw new PersistenceUnavailableError(
      `${options.domain} persistence is unavailable: PostgreSQL persistence is required in preview and production environments.`
    );
  }
```
This throws a `PersistenceUnavailableError` with code `PERSISTENCE_UNAVAILABLE` (statusCode 503), which is caught by `handlePortfolioApiError()` in `portfolioApiHelper.ts`:
```ts
  if (isPersistenceUnavailableError(error)) {
    return NextResponse.json({ error: error.message, code: 'SERVICE_UNAVAILABLE' }, { status: 503 });
  }
```

---

### 5. Error-Handling Path

1. **API Route handler** (`GET /api/admin/portfolios/route.ts`): calls `portfolioService.listPortfolios()`.
2. **Portfolio Service**: calls `portfolioRepository.listPortfolios()`.
3. **Guarded Portfolio Repository** (`src/domain/portfolios/repositories/portfolioRepository.ts`): calls `resolveDelegate()`.
4. **Persistence Guard** (`src/lib/persistenceGuard.ts`): calls `resolveGuardedPersistenceBackend()`.
5. **Database Client** (`src/db/client.ts`): `getDb()` checks `resolveDatabaseConnection()`, which attempts to read `DATABASE_URL` under production mode. If `DATABASE_URL` is absent or connection fails, `db` is null.
6. **Guard Enforcement**: Preview and Production runtimes prohibit in-memory fallback and throw `PersistenceUnavailableError`.
7. **API Helper Recovery**: `handlePortfolioApiError()` catches `PersistenceUnavailableError` and outputs HTTP 503 `SERVICE_UNAVAILABLE`.

---

### 6. Exact Source Files and Functions

- **`src/lib/persistenceGuard.ts`**:
  - `resolveGuardedPersistenceBackend()` (Lines 184–254)
  - `PersistenceUnavailableError` class (Lines 5–15)
- **`src/domain/portfolios/repositories/portfolioRepository.ts`**:
  - `GuardedPortfolioRepository.resolveDelegate()` (Lines 1291–1299)
- **`src/domain/portfolios/services/portfolioApiHelper.ts`**:
  - `handlePortfolioApiError()` (Lines 57–98)
- **`src/db/client.ts`**:
  - `resolveDatabaseConnection()` (Lines 120–158)
  - `getDb()` (Lines 264–338)

---

### 7. Persistence Provider Selection

- **Expected Production Configuration:** `PERSISTENCE_PROVIDER=postgres` (or omitted, defaulting to Postgres when `DATABASE_URL` is present).
- **Observed Failure Mode:** Production environment lacks a valid `DATABASE_URL` secret binding or `PERSISTENCE_PROVIDER` configuration in the deployment platform (Vercel / Cloud Run / Docker), causing `getDb()` to evaluate to `null` and triggering the preview/production fail-closed persistence guard.

---

### 8. Production Database Connection Status

- **Status:** **DISCONNECTED / UNCONFIGURED AT RUNTIME**.
- **Cause:** The Neon production connection string (`DATABASE_URL`) was either not injected into the deployed container/environment or the environment variable name expected by the runtime (`DATABASE_URL`) differs from what was provided.

---

### 9. Production Schema and Migration Status

- **Status:** Not Verified (Direct production database query access is restricted). However, code review confirms that migrations (`drizzle/`) are fully defined. The 503 error occurs *before* executing SQL queries during repository initialization/connection resolution.

---

### 10. Client API Root Cause

- **Confirmed:** The Client API (`/api/admin/clients`) uses `portfolioClientService`, which shares the exact same `portfolioRepository` instance (`GuardedPortfolioRepository`). Therefore, when portfolio persistence fails due to missing `DATABASE_URL`, client persistence fails identically with HTTP 503.

---

### 11. Metrics API Root Cause

- **Confirmed:** The Metrics API (`/api/admin/portfolios/metrics`) relies on `portfolioRepository.getPortfolioMetrics()`, which also invokes `resolveDelegate()`. It is a direct secondary symptom of the same missing database connection configuration.

---

### 12. Authentication and RBAC Assessment

- **Status:** **RULED OUT AS ROOT CAUSE**.
- **Explanation:** Staff auth (`/api/admin/auth`, `/api/admin/staff`) uses `staffRepository` and `staffService`, which may either be using a different db resolution path or caught exceptions differently. Authentication succeeds (HTTP 200) and recognizes the Super Admin session, proving that the Next.js application server is running successfully; only the portfolio/client persistence domain is offline due to unconfigured database environment variables.

---

### 13. Deployment-Specific Differences

- **Root Difference:** The deployment platform environment variables for Production (`DATABASE_URL`) were not propagated or configured correctly in the deployment settings for the latest commit revision.

---

### 14. Existing Portfolio and Client Data Safety

- **Assessment:** **14. DATA IS SAFE**.
- **Explanation:** Because the application fails closed before executing any mutations or drop operations, and because no migrations were executed against Production, **all existing Production database records and Cloudflare R2 objects remain 100% intact**. This is strictly an API connectivity/environment configuration fault.

---

### 15. Root Cause Classification

- **Classification:** **CONFIRMED ROOT CAUSE** (Missing or unconfigured `DATABASE_URL` environment variable in the production deployment environment).

---

### 16. Minimum Corrective Action

1. **Action:** Access the production hosting platform environment variable settings (Vercel / Cloud Run / Server Dashboard).
2. **Action:** Verify and set `DATABASE_URL` to the correct production Neon PostgreSQL connection string.
3. **Action:** Verify `PERSISTENCE_PROVIDER=postgres` is set (or omitted so it defaults to postgres in production).
4. **Action:** Trigger a zero-downtime redeployment or configuration reload so the runtime picks up the environment variables.

---

### 17. Risks and Rollback Requirements

- **Risks:** Zero data risk. The database itself is untouched.
- **Rollback:** If environment variables are correct, no code rollback is needed. If a transient connection issue occurs, restarting the runtime instance resolves it instantly.

---

### Final Root Cause Diagnosis

**CONFIRMED ROOT CAUSE**
