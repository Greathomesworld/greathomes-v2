import assert from 'node:assert/strict';
import {
  assertDatabaseTargetSafety,
  getConciseDatabaseErrorReason,
  getDb,
  isAiStudioRuntime,
  isPostgresConfigured,
  isPostgresPersistenceEnabled,
  isPostgresRequired,
  isPreviewRuntime,
  isProductionComputeHost,
  isProductionRuntime,
  resetDbInstanceForTesting,
  resolveDatabaseConnection,
} from '../db/client.ts';
import {
  isPersistenceUnavailableError,
  requirePostgresDb,
  resolveGuardedPersistenceBackend,
} from './persistenceGuard.ts';
import {
  isProductionDeployment,
  resetConfigCacheForTesting,
  validateAndGetConfig,
} from './config.ts';
import { Logger } from './logger.ts';
import { sanitizeAuditPayload } from '../domain/audit/auditSanitizer.ts';
import {
  getOtpProvider,
  resetOtpProviderCacheForTesting,
} from '../domain/customer/otpProvider.ts';
import {
  ProjectConfigurationRepositoryPostgres,
  ProjectMediaRepositoryPostgres,
  ProjectRepositoryPostgres,
} from '../infrastructure/repositories/postgres/projectRepositoryPostgres.ts';
import { PlaceRepositoryPostgres } from '../infrastructure/repositories/postgres/placeRepositoryPostgres.ts';
import {
  projectRepository,
  projectConfigurationRepository,
} from '../infrastructure/repositories/projectProvider.ts';
import { developerRepository } from '../infrastructure/repositories/developerProvider.ts';
import { locationRepository } from '../infrastructure/repositories/locationProvider.ts';
import { staffRepository } from '../domain/auth/repositories/staffRepository.ts';

const FAKE_DEV_DB_URL =
  'postgresql://user:pass@ep-isolated-dev-branch-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-dev?sslmode=require';
const FAKE_PREVIEW_DB_URL =
  'postgresql://user:pass@ep-isolated-preview-branch-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-preview?sslmode=require';
const FAKE_PROD_DB_URL =
  'postgresql://user:pass@ep-royal-smoke-b3uti4fv-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';

const ISOLATED_ENV_KEYS = [
  'NODE_ENV',
  'K_SERVICE',
  'VERCEL_ENV',
  'APP_ENV',
  'GH_DEPLOYMENT_ENV',
  'NEXT_PUBLIC_APP_ENV',
  'PERSISTENCE_PROVIDER',
  'DATABASE_URL',
  'PREVIEW_DATABASE_URL',
  'TEST_DATABASE_URL',
  'OTP_TEST_ISOLATED',
  'ALLOW_DISPOSABLE_DB_TESTS',
  'NEXT_PHASE',
] as const;

async function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void | Promise<void>
): Promise<void> {
  const keys = Array.from(new Set([...ISOLATED_ENV_KEYS, ...Object.keys(overrides)]));
  const previous = new Map<string, string | undefined>();
  for (const key of keys) {
    previous.set(key, process.env[key]);
    if (key in overrides) {
      if (overrides[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = overrides[key];
      }
    } else {
      delete process.env[key];
    }
  }
  resetDbInstanceForTesting();
  resetConfigCacheForTesting();
  resetOtpProviderCacheForTesting();
  try {
    await fn();
  } finally {
    for (const key of keys) {
      const prev = previous.get(key);
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
    resetDbInstanceForTesting();
    resetConfigCacheForTesting();
    resetOtpProviderCacheForTesting();
  }
}

async function run(): Promise<void> {
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  await test('1. Centralized policy eliminates split-brain when only DATABASE_URL is configured in local dev/test', async () => {
    await withEnv(
      {
        NODE_ENV: 'development',
        DATABASE_URL: FAKE_DEV_DB_URL,
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), true);
        assert.equal(isPostgresConfigured(), true);
        assert.equal(validateAndGetConfig().persistenceProvider, 'postgres');
        assert.equal(validateAndGetConfig().databaseUrl, FAKE_DEV_DB_URL);
      }
    );

    await withEnv(
      {
        NODE_ENV: 'test',
        DATABASE_URL: FAKE_DEV_DB_URL,
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), true);
        assert.equal(isPostgresConfigured(), true);
        assert.equal(validateAndGetConfig().persistenceProvider, 'postgres');
      }
    );
  });

  await test('2. Explicit memory mode is permitted in development/test and prohibited in Preview/Staging/AI Studio/Production', async () => {
    await withEnv(
      {
        NODE_ENV: 'test',
        PERSISTENCE_PROVIDER: 'memory',
        DATABASE_URL: FAKE_DEV_DB_URL,
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), false);
        assert.equal(isPostgresConfigured(), false);
        assert.equal(getDb(), null);
        assert.equal(validateAndGetConfig().persistenceProvider, 'memory');
      }
    );

    for (const envCombo of [
      { NODE_ENV: 'development', VERCEL_ENV: 'preview', PERSISTENCE_PROVIDER: 'memory', PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL },
      { NODE_ENV: 'production', VERCEL_ENV: 'production', PERSISTENCE_PROVIDER: 'memory', DATABASE_URL: FAKE_DEV_DB_URL },
      { NODE_ENV: 'development', APP_ENV: 'staging', PERSISTENCE_PROVIDER: 'memory', PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL },
      { NODE_ENV: 'development', K_SERVICE: 'ais-dev-sandbox123', PERSISTENCE_PROVIDER: 'memory', PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL },
      { NODE_ENV: 'production', K_SERVICE: 'ais-pre-sandbox123', PERSISTENCE_PROVIDER: 'memory', PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL },
    ]) {
      await withEnv(envCombo, () => {
        assert.equal(isPostgresRequired(), true);
        assert.throws(
          () => isPostgresPersistenceEnabled(),
          /PERSISTENCE_PROVIDER=memory is strictly prohibited/
        );
        assert.throws(
          () => getDb(),
          /PERSISTENCE_PROVIDER=memory is strictly prohibited/
        );
      });
    }
  });

  await test('3. Unsupported PERSISTENCE_PROVIDER values fail closed everywhere', async () => {
    await withEnv(
      {
        NODE_ENV: 'test',
        PERSISTENCE_PROVIDER: 'sqlite',
      },
      () => {
        assert.throws(() => isPostgresPersistenceEnabled(), /Unsupported PERSISTENCE_PROVIDER/);
        assert.throws(() => getDb(), /Unsupported PERSISTENCE_PROVIDER/);
      }
    );
  });

  await test('4. Preview & Production select PostgreSQL even when PERSISTENCE_PROVIDER is omitted and fail closed without expected URL', async () => {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'preview',
        DATABASE_URL: FAKE_PROD_DB_URL,
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), true);
        assert.equal(isPostgresRequired(), true);
        assert.throws(() => getDb(), /PREVIEW_DATABASE_URL is required/);
      }
    );

    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), true);
        assert.equal(isPostgresRequired(), true);
        assert.throws(() => getDb(), /DATABASE_URL is required/);
      }
    );

    // Build phase without resolved DB URL remains safe
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'preview',
        NEXT_PHASE: 'phase-production-build',
      },
      () => {
        assert.equal(isPostgresPersistenceEnabled(), false);
        assert.equal(isPostgresRequired(), false);
        assert.equal(getDb(), null);
      }
    );
  });

  await test('5. Production compute endpoint safety guard blocks non-production runtimes before pool creation', async () => {
    assert.equal(isProductionComputeHost(FAKE_PROD_DB_URL), true);
    assert.equal(isProductionComputeHost(FAKE_DEV_DB_URL), false);
    assert.equal(isProductionComputeHost(FAKE_PREVIEW_DB_URL), false);

    // Non-production runtimes MUST reject Production Neon endpoint via DATABASE_URL or PREVIEW_DATABASE_URL
    for (const envCombo of [
      { NODE_ENV: 'development', DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'test', DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'production', VERCEL_ENV: 'preview', PREVIEW_DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'development', VERCEL_ENV: 'preview', PREVIEW_DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'production', APP_ENV: 'staging', PREVIEW_DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'development', K_SERVICE: 'ais-dev-abc123', PREVIEW_DATABASE_URL: FAKE_PROD_DB_URL },
      { NODE_ENV: 'production', K_SERVICE: 'ais-pre-abc123', PREVIEW_DATABASE_URL: FAKE_PROD_DB_URL },
    ]) {
      await withEnv(
        {
          ...envCombo,
          PERSISTENCE_PROVIDER: 'postgres',
        },
        () => {
          assert.equal(isProductionRuntime(), false);
          assert.throws(
            () => assertDatabaseTargetSafety(FAKE_PROD_DB_URL),
            /FATAL SAFETY GUARD/
          );
          assert.throws(() => getDb(), /FATAL SAFETY GUARD/);
          // Confirm safety guard executed BEFORE any Pool was created
          assert.equal((globalThis as Record<string, unknown>).__ghPgPool, null);
          assert.throws(
            () => requirePostgresDb('Project'),
            (err: unknown) =>
              isPersistenceUnavailableError(err) &&
              err.statusCode === 503 &&
              err.message.toLowerCase().includes('safety guard')
          );
          assert.equal((globalThis as Record<string, unknown>).__ghPgPool, null);
        }
      );
    }

    // Isolated non-production branch passes safety check in dev/preview/AI Studio
    await withEnv(
      {
        NODE_ENV: 'development',
        K_SERVICE: 'ais-dev-abc123',
      },
      () => {
        assert.doesNotThrow(() => assertDatabaseTargetSafety(FAKE_PREVIEW_DB_URL));
      }
    );

    // True production runtime allows the production compute endpoint
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
      },
      () => {
        assert.equal(isProductionRuntime(), true);
        assert.doesNotThrow(() => assertDatabaseTargetSafety(FAKE_PROD_DB_URL));
      }
    );
  });

  await test('6. PostgreSQL repositories never silently return empty arrays or null when DB is unavailable', async () => {
    await withEnv(
      {
        NODE_ENV: 'development',
        PERSISTENCE_PROVIDER: 'postgres',
      },
      async () => {
        const projRepo = new ProjectRepositoryPostgres();
        const cfgRepo = new ProjectConfigurationRepositoryPostgres();
        const mediaRepo = new ProjectMediaRepositoryPostgres();
        const placeRepo = new PlaceRepositoryPostgres();

        await assert.rejects(() => projRepo.list(), isPersistenceUnavailableError);
        await assert.rejects(() => projRepo.findBySlug('any-project'), isPersistenceUnavailableError);
        await assert.rejects(
          () => projRepo.findById('11111111-1111-4111-8111-111111111111'),
          isPersistenceUnavailableError
        );
        await assert.rejects(() => cfgRepo.findAll(), isPersistenceUnavailableError);
        await assert.rejects(() => mediaRepo.findAll(), isPersistenceUnavailableError);
        await assert.rejects(() => placeRepo.findAll(), isPersistenceUnavailableError);
      }
    );
  });

  await test('7. Dual-persistence proxy routes all catalog & auth repos identically across env transitions', async () => {
    await withEnv(
      {
        NODE_ENV: 'test',
        PERSISTENCE_PROVIDER: 'memory',
      },
      async () => {
        const projects = await projectRepository.list();
        const configs = await projectConfigurationRepository.findAll();
        const developers = await developerRepository.list();
        const locations = await locationRepository.findAll();
        const staff = await staffRepository.findByEmail('nonexistent@greathomes.test');
        assert.ok(Array.isArray(projects));
        assert.ok(Array.isArray(configs));
        assert.ok(Array.isArray(developers));
        assert.ok(Array.isArray(locations));
        assert.equal(staff, null);
      }
    );

    // Non-production runtime pointing at Production Neon endpoint with omitted PERSISTENCE_PROVIDER:
    // ALL repos consistently pick PostgreSQL and are blocked with 503 by the safety guard (zero silent memory fallback)
    await withEnv(
      {
        NODE_ENV: 'development',
        DATABASE_URL: FAKE_PROD_DB_URL,
      },
      async () => {
        await assert.rejects(() => projectRepository.list(), isPersistenceUnavailableError);
        await assert.rejects(() => projectConfigurationRepository.findAll(), isPersistenceUnavailableError);
      }
    );
  });

  await test('8. resolveGuardedPersistenceBackend aligns Preview/Prod behavior with centralized policy', async () => {
    const mockDb = {} as any;
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'preview',
        PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
      },
      () => {
        const resolved = resolveGuardedPersistenceBackend({
          domain: 'Enquiry',
          allowTestMemoryPersistence: false,
          dbResolver: () => mockDb,
        });
        assert.equal(resolved.mode, 'postgres');
      }
    );

    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'preview',
        DATABASE_URL: FAKE_PROD_DB_URL,
      },
      () => {
        assert.throws(
          () =>
            resolveGuardedPersistenceBackend({
              domain: 'Enquiry',
              allowTestMemoryPersistence: false,
              dbResolver: () => null,
            }),
          isPersistenceUnavailableError
        );
      }
    );
  });

  await test('9. AI Studio runtime (ais-dev-* and ais-pre-*, dev and prod NODE_ENV) exclusively selects PREVIEW_DATABASE_URL with zero fallback', async () => {
    for (const kService of ['ais-dev-demo123', 'AIS-DEV-UPPER', 'ais-pre-demo456', 'AIS-PRE-UPPER']) {
      for (const nodeEnv of ['development', 'production']) {
        // With PREVIEW_DATABASE_URL present alongside DATABASE_URL
        await withEnv(
          {
            K_SERVICE: kService,
            NODE_ENV: nodeEnv,
            PERSISTENCE_PROVIDER: 'postgres',
            PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
            DATABASE_URL: FAKE_PROD_DB_URL,
          },
          () => {
            assert.equal(isAiStudioRuntime(), true);
            assert.equal(isPreviewRuntime(), true);
            assert.equal(isProductionRuntime(), false);
            assert.equal(isProductionDeployment(), false);

            const resolved = resolveDatabaseConnection();
            assert.equal(resolved.url, FAKE_PREVIEW_DB_URL);
            assert.equal(resolved.source, 'PREVIEW_DATABASE_URL');
            assert.equal(resolved.expectedEnvVar, 'PREVIEW_DATABASE_URL');
            assert.equal(resolved.environment, 'ai-studio');

            assert.equal(isPostgresRequired(), true);
            assert.equal(isPostgresPersistenceEnabled(), true);
            assert.equal(isPostgresConfigured(), true);
            assert.equal(validateAndGetConfig().databaseUrl, FAKE_PREVIEW_DB_URL);
          }
        );

        // Missing or blank PREVIEW_DATABASE_URL MUST fail closed and NEVER fall back to DATABASE_URL
        for (const missingPreview of [undefined, '', '   ']) {
          await withEnv(
            {
              K_SERVICE: kService,
              NODE_ENV: nodeEnv,
              PERSISTENCE_PROVIDER: 'postgres',
              PREVIEW_DATABASE_URL: missingPreview,
              DATABASE_URL: FAKE_PROD_DB_URL,
            },
            () => {
              const resolved = resolveDatabaseConnection();
              assert.equal(resolved.url, null);
              assert.equal(resolved.source, null);
              assert.equal(resolved.expectedEnvVar, 'PREVIEW_DATABASE_URL');
              assert.equal(isPostgresConfigured(), false);
              assert.throws(() => getDb(), /PREVIEW_DATABASE_URL is required/);
              assert.equal((globalThis as Record<string, unknown>).__ghPgPool, null);
            }
          );
        }
      }
    }
  });

  await test('10. Vercel Preview exclusively selects PREVIEW_DATABASE_URL and never falls back to DATABASE_URL', async () => {
    for (const nodeEnv of ['development', 'production']) {
      await withEnv(
        {
          VERCEL_ENV: 'preview',
          NODE_ENV: nodeEnv,
          PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
          DATABASE_URL: FAKE_PROD_DB_URL,
        },
        () => {
          assert.equal(isAiStudioRuntime(), false);
          assert.equal(isPreviewRuntime(), true);
          assert.equal(isProductionRuntime(), false);
          assert.equal(isProductionDeployment(), false);

          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, FAKE_PREVIEW_DB_URL);
          assert.equal(resolved.source, 'PREVIEW_DATABASE_URL');
          assert.equal(resolved.environment, 'preview');
          assert.equal(validateAndGetConfig().databaseUrl, FAKE_PREVIEW_DB_URL);
        }
      );

      await withEnv(
        {
          VERCEL_ENV: 'preview',
          NODE_ENV: nodeEnv,
          PREVIEW_DATABASE_URL: undefined,
          DATABASE_URL: FAKE_PROD_DB_URL,
        },
        () => {
          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, null);
          assert.equal(resolved.source, null);
          assert.equal(resolved.expectedEnvVar, 'PREVIEW_DATABASE_URL');
          assert.equal(isPostgresConfigured(), false);
          assert.throws(() => getDb(), /PREVIEW_DATABASE_URL is required/);
          assert.equal((globalThis as Record<string, unknown>).__ghPgPool, null);
        }
      );
    }
  });

  await test('11. Staging (APP_ENV=staging, GH_DEPLOYMENT_ENV=staging) exclusively selects PREVIEW_DATABASE_URL with no fallback', async () => {
    for (const stagingFlag of [{ APP_ENV: 'staging' }, { GH_DEPLOYMENT_ENV: 'staging' }]) {
      await withEnv(
        {
          ...stagingFlag,
          NODE_ENV: 'production',
          PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
          DATABASE_URL: FAKE_PROD_DB_URL,
        },
        () => {
          assert.equal(isPreviewRuntime(), true);
          assert.equal(isProductionRuntime(), false);
          assert.equal(isProductionDeployment(), false);

          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, FAKE_PREVIEW_DB_URL);
          assert.equal(resolved.source, 'PREVIEW_DATABASE_URL');
          assert.equal(resolved.environment, 'staging');
          assert.equal(validateAndGetConfig().databaseUrl, FAKE_PREVIEW_DB_URL);
        }
      );

      await withEnv(
        {
          ...stagingFlag,
          NODE_ENV: 'production',
          PREVIEW_DATABASE_URL: undefined,
          DATABASE_URL: FAKE_PROD_DB_URL,
        },
        () => {
          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, null);
          assert.equal(resolved.source, null);
          assert.throws(() => getDb(), /PREVIEW_DATABASE_URL is required/);
          assert.equal((globalThis as Record<string, unknown>).__ghPgPool, null);
        }
      );
    }
  });

  await test('12. Production exclusively selects DATABASE_URL and ignores PREVIEW_DATABASE_URL', async () => {
    for (const prodCombo of [
      { VERCEL_ENV: 'production', NODE_ENV: 'production' },
      { APP_ENV: 'production', NODE_ENV: 'production' },
      { NODE_ENV: 'production' },
    ]) {
      await withEnv(
        {
          ...prodCombo,
          DATABASE_URL: FAKE_PROD_DB_URL,
          PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
        },
        () => {
          assert.equal(isAiStudioRuntime(), false);
          assert.equal(isPreviewRuntime(), false);
          assert.equal(isProductionRuntime(), true);
          assert.equal(isProductionDeployment(), true);

          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, FAKE_PROD_DB_URL);
          assert.equal(resolved.source, 'DATABASE_URL');
          assert.equal(resolved.expectedEnvVar, 'DATABASE_URL');
          assert.equal(resolved.environment, 'production');
          assert.equal(validateAndGetConfig().databaseUrl, FAKE_PROD_DB_URL);
        }
      );

      // Missing DATABASE_URL in Production fails closed and never uses PREVIEW_DATABASE_URL
      await withEnv(
        {
          ...prodCombo,
          DATABASE_URL: undefined,
          PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
        },
        () => {
          const resolved = resolveDatabaseConnection();
          assert.equal(resolved.url, null);
          assert.equal(resolved.source, null);
          assert.equal(resolved.expectedEnvVar, 'DATABASE_URL');
          assert.throws(() => getDb(), /DATABASE_URL is required/);
        }
      );
    }
  });

  await test('13. Local development (non-AI-Studio) preserves existing DATABASE_URL behavior', async () => {
    await withEnv(
      {
        NODE_ENV: 'development',
        DATABASE_URL: FAKE_DEV_DB_URL,
        PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
      },
      () => {
        assert.equal(isAiStudioRuntime(), false);
        assert.equal(isPreviewRuntime(), false);
        assert.equal(isProductionRuntime(), false);
        assert.equal(isProductionDeployment(), false);

        const resolved = resolveDatabaseConnection();
        assert.equal(resolved.url, FAKE_DEV_DB_URL);
        assert.equal(resolved.source, 'DATABASE_URL');
        assert.equal(resolved.expectedEnvVar, 'DATABASE_URL');
        assert.equal(resolved.environment, 'development');
        assert.equal(validateAndGetConfig().databaseUrl, FAKE_DEV_DB_URL);
      }
    );
  });

  await test('14. Logger, audit sanitizer, and DB error helpers redact PREVIEW_DATABASE_URL and embedded connection URIs', async () => {
    const captured: string[] = [];
    const origInfo = console.info;
    console.info = (msg?: unknown) => {
      captured.push(String(msg ?? ''));
    };
    try {
      const testLogger = new Logger();
      testLogger.info(`Connection failure for ${FAKE_PREVIEW_DB_URL}`, {
        DATABASE_URL: FAKE_PROD_DB_URL,
        databaseUrl: FAKE_PROD_DB_URL,
        PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
        previewDatabaseUrl: FAKE_PREVIEW_DB_URL,
        nested: {
          detail: `uri=${FAKE_DEV_DB_URL}`,
          preview_database_url: FAKE_PREVIEW_DB_URL,
        },
      });
    } finally {
      console.info = origInfo;
    }

    assert.equal(captured.length, 1);
    const logged = captured[0];
    assert.ok(!logged.includes('ep-isolated-preview-branch-pooler'));
    assert.ok(!logged.includes('ep-isolated-dev-branch-pooler'));
    assert.ok(!logged.includes('ep-royal-smoke-b3uti4fv'));
    assert.ok(!logged.includes('postgresql://'));
    assert.ok(logged.includes('[REDACTED_DATABASE_URL]'));

    const sanitizedAudit = sanitizeAuditPayload({
      previewDatabaseUrl: FAKE_PREVIEW_DB_URL,
      note: `db=${FAKE_PREVIEW_DB_URL}`,
    });
    assert.equal(sanitizedAudit?.previewDatabaseUrl, '[REDACTED]');
    assert.equal(sanitizedAudit?.note, 'db=[REDACTED_DATABASE_URL]');

    const concise = getConciseDatabaseErrorReason(
      new Error(`auth failed for ${FAKE_PREVIEW_DB_URL}`)
    );
    assert.ok(!concise.includes('postgresql://'));
    assert.ok(concise.includes('[REDACTED_DATABASE_URL]'));
  });

  await test('15. OTP test isolation guard rejects TEST_DATABASE_URL colliding with active PREVIEW_DATABASE_URL before creating a Pool', async () => {
    await withEnv(
      {
        K_SERVICE: 'ais-dev-demo123',
        NODE_ENV: 'development',
        OTP_TEST_ISOLATED: 'true',
        ALLOW_DISPOSABLE_DB_TESTS: '1',
        DATABASE_URL: FAKE_PROD_DB_URL,
        PREVIEW_DATABASE_URL: FAKE_PREVIEW_DB_URL,
        TEST_DATABASE_URL: FAKE_PREVIEW_DB_URL,
      },
      async () => {
        await assert.rejects(
          () => getOtpProvider('mock-api-key'),
          /FATAL SAFETY VIOLATION.*PREVIEW_DATABASE_URL/
        );
      }
    );
  });

  console.log(`\nALL PERSISTENCE POLICY TESTS PASSED (${passed}/${passed})`);
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
