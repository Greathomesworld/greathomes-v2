/**
 * Phase A — AI Studio Disposable Clone Migration Rehearsal Bridge Security & Safety Test Suite
 *
 * Strictly unit/mocked: NEVER connects to Production, Preview, or the disposable clone database.
 * Verifies all 20 mandatory bridge security assertions + migration-safety.ts direct-clone guards.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthResult } from '../src/domain/auth/authorizationBoundary.ts';
import type { RateLimitResult } from '../src/lib/rateLimit.ts';
import { RateLimitUnavailableError } from '../src/lib/rateLimit.ts';
import {
  DISPOSABLE_CLONE_URL_ENV,
  KNOWN_PRODUCTION_COMPUTE_HOSTS,
  resolveAndClassifyMigrationTarget,
  type EnvMap,
  type QueryableClient,
} from './lib/migration-safety.ts';
import {
  MIGRATION_0022_EXPECTED_FK_COUNT,
  MIGRATION_0022_REQUIRED_INDEXES,
  MIGRATION_0022_REQUIRED_TRIGGER,
  MIGRATION_0022_TABLES,
  MIGRATION_0022_TAG,
  MIGRATION_0022_WHEN,
  loadAndValidateJournal,
  runMigrations,
  verifyMigration0022Integrity,
  type MigrationClient,
  type RunMigrationsOptions,
  type RunMigrationsResult,
} from './run-migrations.ts';
import {
  CLONE_APPLY_CONFIRMATION,
  CLONE_REHEARSAL_ROUTE,
  CLONE_REHEARSAL_TARGET_TO,
  createMigrationCloneRehearsalMethodNotAllowedHandler,
  createMigrationCloneRehearsalPostHandler,
  getActiveCloneRehearsalExecution,
  getLastSettledCloneRehearsalExecution,
  isCloneRehearsalApplyInProgress,
  isCloneRehearsalExecutionInProgress,
  markActiveCloneRehearsalUnknownOnTermination,
  resetCloneRehearsalLockForTesting,
  scrubCloneRehearsalText,
  validateCloneDirectTargetInMemory,
  waitForActiveCloneRehearsalSettlementForTesting,
  type CloneRehearsalAuditEvent,
} from '../src/domain/system/migrationCloneRehearsalHandler.ts';

const unhandledRejections: unknown[] = [];
process.on('unhandledRejection', (reason) => {
  unhandledRejections.push(reason);
});

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: unknown) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.stack || err.message : String(err));
  }
}

const PROD_COMPUTE_HOST = `${KNOWN_PRODUCTION_COMPUTE_HOSTS[0]}.c-4.ap-southeast-1.aws.neon.tech`;
const PREVIEW_POOLER_URL =
  'postgresql://preview_user:FakePreviewPass123@ep-preview-branch-111111-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';
const PREVIEW_DIRECT_URL =
  'postgresql://preview_user:FakePreviewPass123@ep-preview-branch-111111.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';
const CLONE_DIRECT_VALID_URL =
  'postgresql://clone_user:npg_FakeCloneSecret987654@ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';
const CLONE_POOLER_INVALID_URL =
  'postgresql://clone_user:npg_FakeCloneSecret987654@ep-rehearsal-clone-999999-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';
const PROD_DIRECT_URL = `postgresql://prod_user:FakeProdSecret999@${PROD_COMPUTE_HOST}/greathomes-production?sslmode=require`;

function makeAiStudioEnv(overrides: Record<string, string | undefined> = {}): EnvMap {
  return {
    NODE_ENV: 'development',
    K_SERVICE: 'ais-dev-greathomes-preview',
    PREVIEW_DATABASE_URL: PREVIEW_POOLER_URL,
    CLONE_DIRECT_URL: CLONE_DIRECT_VALID_URL,
    ...overrides,
  };
}

function makeSuperAdminAuth(): AuthResult {
  return {
    authorized: true,
    authenticated: true,
    status: 200,
    statusCode: 200,
    role: 'SUPER_ADMIN',
    staff: {
      id: 'staff_super_admin_01',
      email: 'superadmin@greathomes.invalid',
      name: 'Super Admin',
      role: 'SUPER_ADMIN',
    },
  };
}

function makeAllowedRateLimit(): RateLimitResult {
  return { allowed: true, limit: 10, remaining: 9, resetMs: 60_000 };
}

function makePostRequest(
  body: unknown,
  url: string = `https://preview.greathomes.invalid${CLONE_REHEARSAL_ROUTE}`,
  headers: Record<string, string> = {}
): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeMockRunResult(mode: RunMigrationsResult['mode']): RunMigrationsResult {
  return {
    mode,
    target: {
      classification: 'VERIFIED_PREVIEW',
      allowedForMode: true,
      requestedTarget: 'preview',
      envSource: DISPOSABLE_CLONE_URL_ENV,
      redactedUrl: 'postgresql://***:***@ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech/greathomes-production',
      hostname: 'ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech',
      baseComputeId: 'ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech',
      isKnownProductionComputeHost: false,
      matchesDatabaseUrlHost: false,
      warnings: [
        `Mock warning mentioning ${CLONE_DIRECT_VALID_URL} and host ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech`,
      ],
    },
    applied: mode === 'APPLY' ? 11 : 0,
    pending: ['0015_visitor_location_intelligence'],
    selected: ['0015_visitor_location_intelligence'],
  };
}

interface RecordedQuery {
  text: string;
  values: unknown[] | undefined;
}

interface Mock0022StateOverrides {
  tables?: string[];
  triggers?: string[];
  fkCount?: number;
  validatedFkCount?: number;
  unvalidatedConstraints?: string[];
  indexes?: string[];
  invalidOrUnreadyIndexes?: string[];
  ledgerRows?: Array<{ id: number; hash: string; created_at: string }>;
  failOnQuery?: 'tables' | 'trigger' | 'fk' | 'unvalidated' | 'indexes' | 'invalid_indexes' | 'ledger';
  queryErrorMessage?: string;
}

/**
 * Validates PostgreSQL positional placeholder binding ($1..$N) strictly.
 * Throws the exact PostgreSQL error ("there is no parameter $N") if values are omitted
 * or shorter than the highest referenced placeholder, preventing silent regression.
 */
function assertStrictPostgresPlaceholders(text: string, values?: unknown[]): void {
  const matches = [...text.matchAll(/\$(\d+)/g)];
  if (matches.length === 0) return;
  const maxIndex = Math.max(...matches.map((m) => Number(m[1])));
  if (!Array.isArray(values) || values.length < maxIndex) {
    const missingIdx = !Array.isArray(values) ? 1 : values.length + 1;
    throw new Error(`there is no parameter $${missingIdx}`);
  }
}

function assertStrictlyReadOnlySelect(text: string): void {
  const normalized = text.replace(/\s+/g, ' ').trim();
  assert.match(
    normalized,
    /^SELECT\b/i,
    `Expected strictly read-only SELECT query, got: ${normalized.slice(0, 80)}`
  );
  assert.equal(
    /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|TRUNCATE|GRANT|REVOKE|BEGIN|COMMIT)\b/i.test(
      normalized
    ),
    false,
    `Forbidden mutating/transaction SQL detected in read-only verifier: ${normalized.slice(0, 120)}`
  );
}

function createStrictOffline0022Client(
  expectedHash: string,
  overrides: Mock0022StateOverrides = {}
): { client: QueryableClient; queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];
  const defaultTotalIndexes = [
    ...MIGRATION_0022_REQUIRED_INDEXES,
    'portfolio_clients_pkey',
    'property_portfolios_pkey',
    'property_portfolios_share_token_key',
    'portfolio_property_items_pkey',
    'portfolio_versions_pkey',
    'portfolio_versions_portfolio_id_version_number_key',
    'portfolio_version_item_snapshots_pkey',
    'portfolio_sharing_events_pkey',
    'portfolio_sharing_events_share_token_key',
  ];

  const client: QueryableClient = {
    async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
      queries.push({ text, values });
      assertStrictlyReadOnlySelect(text);
      assertStrictPostgresPlaceholders(text, values);

      const normalized = text.replace(/\s+/g, ' ').trim();

      if (normalized.includes('FROM pg_tables')) {
        if (overrides.failOnQuery === 'tables') {
          throw new Error(overrides.queryErrorMessage ?? 'mock pg_tables query error');
        }
        const tables = overrides.tables ?? [...MIGRATION_0022_TABLES];
        return { rows: tables.map((tablename) => ({ tablename })) as T[] };
      }

      if (normalized.includes('FROM pg_trigger')) {
        if (overrides.failOnQuery === 'trigger') {
          throw new Error(overrides.queryErrorMessage ?? 'mock pg_trigger query error');
        }
        const triggers = overrides.triggers ?? [MIGRATION_0022_REQUIRED_TRIGGER];
        return { rows: triggers.map((tgname) => ({ tgname })) as T[] };
      }

      if (normalized.includes('AS fk_count')) {
        if (overrides.failOnQuery === 'fk') {
          throw new Error(overrides.queryErrorMessage ?? 'connection terminated unexpectedly');
        }
        const fkCount = overrides.fkCount ?? MIGRATION_0022_EXPECTED_FK_COUNT;
        const validatedFkCount = overrides.validatedFkCount ?? fkCount;
        return {
          rows: [{ fk_count: fkCount, validated_fk_count: validatedFkCount }] as T[],
        };
      }

      if (normalized.includes('NOT c.convalidated')) {
        if (overrides.failOnQuery === 'unvalidated') {
          throw new Error(overrides.queryErrorMessage ?? 'mock unvalidated constraint query error');
        }
        const bad = overrides.unvalidatedConstraints ?? [];
        return { rows: bad.map((conname) => ({ conname })) as T[] };
      }

      if (normalized.includes('FROM pg_indexes')) {
        if (overrides.failOnQuery === 'indexes') {
          throw new Error(overrides.queryErrorMessage ?? 'mock pg_indexes query error');
        }
        const indexes = overrides.indexes ?? defaultTotalIndexes;
        return { rows: indexes.map((indexname) => ({ indexname })) as T[] };
      }

      if (normalized.includes('NOT i.indisvalid OR NOT i.indisready')) {
        if (overrides.failOnQuery === 'invalid_indexes') {
          throw new Error(overrides.queryErrorMessage ?? 'mock pg_index query error');
        }
        const invalid = overrides.invalidOrUnreadyIndexes ?? [];
        return { rows: invalid.map((indexname) => ({ indexname })) as T[] };
      }

      if (normalized.includes('FROM "drizzle"."__drizzle_migrations"')) {
        if (overrides.failOnQuery === 'ledger') {
          throw new Error(overrides.queryErrorMessage ?? 'mock ledger query error');
        }
        const rows =
          overrides.ledgerRows ?? [
            { id: 23, hash: expectedHash, created_at: String(MIGRATION_0022_WHEN) },
          ];
        return { rows: rows as T[] };
      }

      throw new Error(`Unexpected SQL query in strict offline 0022 mock: ${normalized}`);
    },
  };

  return { client, queries };
}

async function runMigration0022VerificationTests() {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const localMigrations = loadAndValidateJournal(drizzleDir);
  const local0022 = localMigrations.find((m) => m.idx === 22);
  assert.ok(local0022, 'Local drizzle journal must contain Migration 0022');
  const expected0022Hash = local0022.hash;

  await test('30. verifyMigration0022Integrity passes on valid 0022 state with bound $1 parameters and strictly read-only SELECT queries', async () => {
    const { client, queries } = createStrictOffline0022Client(expected0022Hash);
    const summary = await verifyMigration0022Integrity(client, expected0022Hash);

    assert.equal(summary.tablesVerified.length, 6);
    assert.deepEqual(summary.tablesVerified, [...MIGRATION_0022_TABLES]);
    assert.equal(summary.triggerVerified, MIGRATION_0022_REQUIRED_TRIGGER);
    assert.equal(summary.foreignKeyCount, MIGRATION_0022_EXPECTED_FK_COUNT);
    assert.equal(summary.validatedForeignKeyCount, MIGRATION_0022_EXPECTED_FK_COUNT);
    assert.equal(summary.unvalidatedConstraintCount, 0);
    assert.equal(summary.requiredIndexesVerified, MIGRATION_0022_REQUIRED_INDEXES.length);
    assert.equal(summary.totalIndexCount, 27);
    assert.equal(summary.invalidOrUnreadyIndexCount, 0);
    assert.equal(summary.ledgerRowId, 23);

    // Explicitly verify all 7 queries ran and FK count query received [MIGRATION_0022_TABLES]
    assert.equal(queries.length, 7);
    const fkQuery = queries.find((q) => q.text.includes('AS fk_count'));
    assert.ok(fkQuery, 'Foreign-key count verification query must execute');
    assert.deepEqual(fkQuery.values, [[...MIGRATION_0022_TABLES]]);

    const triggerQuery = queries.find((q) => q.text.includes('FROM pg_trigger'));
    assert.ok(triggerQuery, 'Trigger verification query must execute');
    assert.deepEqual(triggerQuery.values, [
      'portfolio_property_items',
      MIGRATION_0022_REQUIRED_TRIGGER,
    ]);

    const ledgerQuery = queries.find((q) => q.text.includes('__drizzle_migrations'));
    assert.ok(ledgerQuery, 'Ledger verification query must execute');
    assert.deepEqual(ledgerQuery.values, [MIGRATION_0022_WHEN]);
  });

  await test('31. Parameter-binding regression guard: strict offline mock rejects unbound $1 while verifier binds every placeholder cleanly', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash);

    // Prove the mock faithfully reproduces the PostgreSQL bug if values are omitted
    await assert.rejects(
      async () => {
        await client.query(
          `SELECT count(*)::int AS fk_count FROM pg_constraint c JOIN pg_class cls ON cls.oid = c.conrelid WHERE cls.relname = ANY($1::text[]) AND c.contype = 'f'`
        );
      },
      /there is no parameter \$1/
    );

    // And prove verifyMigration0022Integrity never triggers that defect
    const summary = await verifyMigration0022Integrity(client, expected0022Hash);
    assert.equal(summary.foreignKeyCount, 25);
  });

  await test('32. verifyMigration0022Integrity fails cleanly when a required portfolio table is missing', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash, {
      tables: MIGRATION_0022_TABLES.filter((t) => t !== 'portfolio_sharing_events'),
    });

    await assert.rejects(
      () => verifyMigration0022Integrity(client, expected0022Hash),
      /missing portfolio table\(s\): portfolio_sharing_events/
    );
  });

  await test('33. verifyMigration0022Integrity fails cleanly when trg_enforce_portfolio_items_max_limit trigger is missing', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash, {
      triggers: [],
    });

    await assert.rejects(
      () => verifyMigration0022Integrity(client, expected0022Hash),
      /missing trigger trg_enforce_portfolio_items_max_limit/
    );
  });

  await test('34. verifyMigration0022Integrity fails cleanly when portfolio foreign-key count is genuinely wrong (24 or 26 instead of 25)', async () => {
    const under = createStrictOffline0022Client(expected0022Hash, {
      fkCount: 24,
      validatedFkCount: 24,
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(under.client, expected0022Hash),
      /expected 25 portfolio foreign keys, found 24/
    );

    const over = createStrictOffline0022Client(expected0022Hash, {
      fkCount: 26,
      validatedFkCount: 26,
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(over.client, expected0022Hash),
      /expected 25 portfolio foreign keys, found 26/
    );
  });

  await test('35. verifyMigration0022Integrity fails cleanly when an FK or other constraint is unvalidated', async () => {
    const unvalidatedFk = createStrictOffline0022Client(expected0022Hash, {
      fkCount: 25,
      validatedFkCount: 24,
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(unvalidatedFk.client, expected0022Hash),
      /found 1 unvalidated portfolio foreign key\(s\)/
    );

    const unvalidatedConstraint = createStrictOffline0022Client(expected0022Hash, {
      unvalidatedConstraints: ['chk_portfolio_versions_invalid'],
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(unvalidatedConstraint.client, expected0022Hash),
      /unvalidated constraint\(s\) detected on portfolio tables: chk_portfolio_versions_invalid/
    );
  });

  await test('36. verifyMigration0022Integrity fails cleanly when a required portfolio index is missing', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash, {
      indexes: MIGRATION_0022_REQUIRED_INDEXES.filter((i) => i !== 'idx_portfolio_sharing_expires'),
    });

    await assert.rejects(
      () => verifyMigration0022Integrity(client, expected0022Hash),
      /missing portfolio index\(es\): idx_portfolio_sharing_expires/
    );
  });

  await test('37. verifyMigration0022Integrity fails cleanly when an invalid or unready portfolio index exists', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash, {
      invalidOrUnreadyIndexes: ['idx_portfolio_clients_assigned_staff'],
    });

    await assert.rejects(
      () => verifyMigration0022Integrity(client, expected0022Hash),
      /invalid or unready portfolio index\(es\) detected: idx_portfolio_clients_assigned_staff/
    );
  });

  await test('38. verifyMigration0022Integrity fails cleanly when Migration 0022 ledger row is missing or SHA-256 hash mismatches', async () => {
    const missingLedger = createStrictOffline0022Client(expected0022Hash, {
      ledgerRows: [],
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(missingLedger.client, expected0022Hash),
      /Migration 0022 \(created_at=1802500000000\) is missing from drizzle\.__drizzle_migrations/
    );

    const wrongHash = createStrictOffline0022Client(expected0022Hash, {
      ledgerRows: [
        {
          id: 23,
          hash: '0000000000000000000000000000000000000000000000000000000000000000',
          created_at: String(MIGRATION_0022_WHEN),
        },
      ],
    });
    await assert.rejects(
      () => verifyMigration0022Integrity(wrongHash.client, expected0022Hash),
      /Migration 0022 ledger hash mismatch/
    );
  });

  await test('39. verifyMigration0022Integrity surfaces database query errors cleanly without swallowing them', async () => {
    const { client } = createStrictOffline0022Client(expected0022Hash, {
      failOnQuery: 'fk',
      queryErrorMessage: 'connection terminated unexpectedly',
    });

    await assert.rejects(
      () => verifyMigration0022Integrity(client, expected0022Hash),
      /connection terminated unexpectedly/
    );
  });

  await test('40. Offline runMigrations() resuming from committed 0000-0022 never reruns 0022 and runs parameterized verifyMigration0022Integrity cleanly', async () => {
    const committedRows = localMigrations
      .filter((m) => m.idx <= 22)
      .map((m, i) => ({ id: i + 1, hash: m.hash, created_at: String(m.when) }));
    const insertedWhenValues: number[] = [];
    const strict0022 = createStrictOffline0022Client(expected0022Hash);

    const requiredPhase3Tables = [
      'projects',
      'project_configurations',
      'customers',
      'customer_otp_challenges',
      'customer_auth_sessions',
      'customer_partner_profiles',
      'customer_partner_audit_history',
      'property_submissions',
      'property_submission_reviews',
      'partner_attestations',
      'property_submission_duplicate_flags',
      'property_submission_change_requests',
      'resale_listings',
      'rental_listings',
      'site_visits',
      'enquiries',
      'audit_logs',
      'media_assets',
      'notifications',
      'rate_limit_buckets',
    ];

    const offlineResumeClient: MigrationClient = {
      async connect() {},
      async end() {},
      async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
        assertStrictPostgresPlaceholders(text, values);
        const normalized = text.replace(/\s+/g, ' ').trim();

        if (normalized.startsWith('SELECT current_database() AS db_name')) {
          return {
            rows: [
              {
                db_name: 'greathomes-production',
                db_user: 'clone_offline_mock_user',
                pg_version: 'PostgreSQL 17.2 (Offline Mock)',
              },
            ] as T[],
          };
        }
        if (normalized.startsWith('SELECT pg_try_advisory_lock($1)')) {
          return { rows: [{ locked: true }] as T[] };
        }
        if (normalized.startsWith('SELECT pg_advisory_unlock($1)')) {
          return { rows: [{ pg_advisory_unlock: true }] as T[] };
        }
        if (normalized.startsWith("SELECT to_regclass('drizzle.__drizzle_migrations')")) {
          return { rows: [{ reg: 'drizzle.__drizzle_migrations' }] as T[] };
        }
        if (
          normalized.startsWith(
            'SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY'
          )
        ) {
          return { rows: committedRows as T[] };
        }
        if (normalized.startsWith('INSERT INTO "drizzle"."__drizzle_migrations"')) {
          insertedWhenValues.push(Number(values?.[1]));
          return { rows: [] as T[] };
        }
        // Delegate all Migration 0022 verifier queries to strict offline 0022 mock
        if (
          (Array.isArray(values?.[0]) &&
            (values[0] as unknown[]).includes('portfolio_clients')) ||
          values?.[1] === MIGRATION_0022_REQUIRED_TRIGGER ||
          (normalized.includes('FROM "drizzle"."__drizzle_migrations"') &&
            values?.[0] === MIGRATION_0022_WHEN)
        ) {
          return strict0022.client.query<T>(text, values);
        }
        // Phase 3 verifySchemaIntegrity queries
        if (
          normalized.startsWith('SELECT tablename FROM pg_tables') &&
          Array.isArray(values?.[0]) &&
          (values[0] as unknown[]).includes('property_submissions')
        ) {
          return { rows: requiredPhase3Tables.map((tablename) => ({ tablename })) as T[] };
        }
        if (normalized.includes("cls.relname IN ( 'property_submissions'")) {
          return {
            rows: [
              { conname: 'property_submissions_submitter_customer_id_fk', relname: 'property_submissions', confdeltype: 'r' },
              { conname: 'property_submission_reviews_submission_id_fk', relname: 'property_submission_reviews', confdeltype: 'r' },
              { conname: 'fk_partner_attestation_ownership', relname: 'partner_attestations', confdeltype: 'r' },
              { conname: 'customer_partner_profiles_customer_id_fk', relname: 'customer_partner_profiles', confdeltype: 'r' },
              { conname: 'customer_partner_audit_history_customer_id_fk', relname: 'customer_partner_audit_history', confdeltype: 'r' },
            ] as T[],
          };
        }
        if (normalized.includes("tgname IN ( 'trg_partner_attestations_immutable'")) {
          return {
            rows: [
              { tgname: 'trg_partner_attestations_immutable' },
              { tgname: 'trg_property_submission_reviews_immutable' },
              { tgname: 'trg_customer_partner_audit_immutable' },
              { tgname: 'trg_prevent_truncate_attestations' },
              { tgname: 'trg_prevent_truncate_reviews' },
              { tgname: 'trg_prevent_truncate_audit' },
            ] as T[],
          };
        }
        if (normalized.includes("column_name = 'plot_area'")) {
          return {
            rows: [
              { table_name: 'resale_listings', data_type: 'numeric', numeric_precision: 12, numeric_scale: 2 },
              { table_name: 'rental_listings', data_type: 'numeric', numeric_precision: 12, numeric_scale: 2 },
            ] as T[],
          };
        }
        if (normalized.includes("column_name IN ('bedroom_count', 'typology')")) {
          return {
            rows: [
              { column_name: 'bedroom_count', data_type: 'numeric', numeric_precision: 4, numeric_scale: 1, is_nullable: 'YES' },
              { column_name: 'typology', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'NO' },
            ] as T[],
          };
        }
        if (normalized.includes("c.conname = ANY($1::text[])")) {
          const requested = (values?.[0] as string[]) ?? [];
          return { rows: requested.map((conname) => ({ conname })) as T[] };
        }
        if (normalized.includes("indexname = ANY($1::text[])")) {
          const requested = (values?.[0] as string[]) ?? [];
          return { rows: requested.map((indexname) => ({ indexname })) as T[] };
        }
        // Migration 0018 verification queries
        if (normalized.includes("column_name = 'coordinate_precision_status'")) {
          return {
            rows: [
              {
                column_name: 'coordinate_precision_status',
                data_type: 'character varying',
                character_maximum_length: 40,
                is_nullable: 'NO',
                column_default: "'UNVERIFIED_LEGACY_COORDINATE'::character varying",
              },
            ] as T[],
          };
        }
        if (normalized.includes("chk_places_coordinate_precision_status")) {
          return { rows: [{ conname: 'chk_places_coordinate_precision_status' }] as T[] };
        }
        if (normalized.includes('WHERE created_at = $1') && values?.[0] === 1800500000000) {
          const mig0018 = localMigrations.find((m) => m.idx === 18)!;
          return { rows: [{ id: 19, hash: mig0018.hash, created_at: '1800500000000' }] as T[] };
        }
        // Transaction/DDL statements for 0023-0025 apply in offline mock
        return { rows: [] as T[] };
      },
    };

    const originalLog = console.log;
    console.log = () => {};
    let result: RunMigrationsResult;
    try {
      result = await runMigrations({
        target: 'preview',
        urlEnvName: DISPOSABLE_CLONE_URL_ENV,
        redactConnectionLogs: true,
        envOverride: makeAiStudioEnv({ ALLOW_DB_MIGRATIONS: 'true' }),
        clientFactory: () => offlineResumeClient,
      });
    } finally {
      console.log = originalLog;
    }

    assert.equal(result.applied, 3);
    assert.deepEqual(
      result.selected,
      localMigrations.filter((m) => m.idx >= 23).map((m) => m.tag)
    );
    assert.equal(result.selected.includes(MIGRATION_0022_TAG), false);
    assert.equal(insertedWhenValues.includes(MIGRATION_0022_WHEN), false);
    assert.ok(result.migration0022Integrity);
    assert.equal(result.migration0022Integrity!.foreignKeyCount, 25);
    assert.equal(result.migration0022Integrity!.tablesVerified.length, 6);
    assert.equal(result.migration0022Integrity!.unvalidatedConstraintCount, 0);
    assert.equal(result.migration0022Integrity!.invalidOrUnreadyIndexCount, 0);
    assert.equal(strict0022.queries.length, 7);
  });
}

async function run() {
  const only0022 = process.argv.includes('--only-0022');

  if (only0022) {
    console.log('\n=== Migration 0022 Post-Commit Verification Offline Regression Suite ===\n');
    await runMigration0022VerificationTests();
    console.log(`\n=== MIGRATION 0022 VERIFICATION SUMMARY: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) {
      process.exit(1);
    }
    return;
  }

  console.log('\n=== Phase A: AI Studio Migration Clone Rehearsal Bridge Security Suite ===\n');

  // Test 20: Module initialization must not trigger any migration execution or lock
  await test('20. No migration execution occurs during test/module initialization', () => {
    assert.equal(isCloneRehearsalApplyInProgress(), false);
  });

  // Test 1: Production deployment is rejected (even if NEXT_PUBLIC_APP_ENV=preview is misconfigured)
  await test('1. Production deployment is rejected (including VERCEL_ENV=production with misconfigured NEXT_PUBLIC_APP_ENV)', async () => {
    let runnerCalled = false;
    const audits: CloneRehearsalAuditEvent[] = [];
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () =>
        makeAiStudioEnv({
          K_SERVICE: undefined,
          VERCEL_ENV: 'production',
          NEXT_PUBLIC_APP_ENV: 'preview',
          NODE_ENV: 'production',
        }),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('PREFLIGHT');
      },
    });

    const res = await handler(makePostRequest({ action: 'preflight' }));
    const data = await res.json();
    assert.equal(res.status, 403);
    assert.equal(data.error.code, 'PRODUCTION_BRIDGE_DISABLED');
    assert.equal(runnerCalled, false);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].failureCategory, 'PRODUCTION_BRIDGE_DISABLED');
  });

  // Test 2: Production runtime is rejected (APP_ENV=production or NODE_ENV=production without AI Studio)
  await test('2. Production runtime is rejected (APP_ENV=production and generic NODE_ENV=production)', async () => {
    for (const prodOverrides of [
      { K_SERVICE: 'ais-dev-test', APP_ENV: 'production' },
      { K_SERVICE: undefined, NODE_ENV: 'production' },
      { K_SERVICE: 'ais-dev-test', GH_RUNTIME_ENV: 'production' },
    ]) {
      let runnerCalled = false;
      const handler = createMigrationCloneRehearsalPostHandler({
        getEnv: () => makeAiStudioEnv(prodOverrides),
        verifyStaff: async () => makeSuperAdminAuth(),
        checkRateLimit: async () => makeAllowedRateLimit(),
        recordAudit: async () => {},
        executeMigrations: async () => {
          runnerCalled = true;
          return makeMockRunResult('PREFLIGHT');
        },
      });
      const res = await handler(makePostRequest({ action: 'preflight' }));
      const data = await res.json();
      assert.equal(res.status, 403);
      assert.equal(data.error.code, 'PRODUCTION_BRIDGE_DISABLED');
      assert.equal(runnerCalled, false);
    }
  });

  // Test 3: Missing CLONE_DIRECT_URL is rejected
  await test('3. Missing CLONE_DIRECT_URL is rejected in both handler and migration-safety', async () => {
    const env = makeAiStudioEnv({ CLONE_DIRECT_URL: '' });
    const v = validateCloneDirectTargetInMemory(env);
    assert.equal(v.valid, false);
    assert.equal(v.code, 'CLONE_TARGET_MISSING');

    const safety = resolveAndClassifyMigrationTarget({
      target: 'preview',
      urlEnvName: DISPOSABLE_CLONE_URL_ENV,
      mode: 'PREFLIGHT',
      env,
    });
    assert.equal(safety.classification.allowedForMode, false);

    let runnerCalled = false;
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => env,
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('PREFLIGHT');
      },
    });
    const res = await handler(makePostRequest({ action: 'preflight' }));
    assert.equal(res.status, 403);
    assert.equal(runnerCalled, false);
  });

  // Test 4: Invalid URL is rejected
  await test('4. Invalid PostgreSQL URL in CLONE_DIRECT_URL is rejected', () => {
    for (const badUrl of ['not-a-url', 'https://example.com/db', 'mysql://user:pass@host/db']) {
      const env = makeAiStudioEnv({ CLONE_DIRECT_URL: badUrl });
      const v = validateCloneDirectTargetInMemory(env);
      assert.equal(v.valid, false);
      assert.equal(v.code, 'CLONE_TARGET_INVALID_URL');

      const safety = resolveAndClassifyMigrationTarget({
        target: 'preview',
        urlEnvName: DISPOSABLE_CLONE_URL_ENV,
        mode: 'PLAN',
        env,
      });
      assert.equal(safety.classification.allowedForMode, false);
    }
  });

  // Test 5: Pooler hostname is rejected (including on target: preview) while legitimate Preview pooled URL stays allowed
  await test('5. Pooler hostname is rejected for CLONE_DIRECT_URL across all modes without breaking standard PREVIEW_DATABASE_URL', () => {
    const clonePoolerEnv = makeAiStudioEnv({ CLONE_DIRECT_URL: CLONE_POOLER_INVALID_URL });
    const v = validateCloneDirectTargetInMemory(clonePoolerEnv);
    assert.equal(v.valid, false);
    assert.equal(v.code, 'CLONE_TARGET_POOLER_REJECTED');

    for (const mode of ['PREFLIGHT', 'PLAN', 'VERIFY', 'DRY_RUN', 'APPLY'] as const) {
      const safety = resolveAndClassifyMigrationTarget({
        target: 'preview',
        urlEnvName: DISPOSABLE_CLONE_URL_ENV,
        mode,
        env: clonePoolerEnv,
      });
      assert.equal(safety.classification.allowedForMode, false, `Expected pooler blocked in ${mode}`);
      assert.match(safety.classification.blockReason || '', /direct, unpooled/i);
    }

    // Legitimate Preview DB pooled workflow remains intact
    const normalPreview = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'PREFLIGHT',
      env: { PREVIEW_DATABASE_URL: PREVIEW_POOLER_URL },
    });
    assert.equal(normalPreview.classification.classification, 'VERIFIED_PREVIEW');
    assert.equal(normalPreview.classification.allowedForMode, true);
  });

  // Test 6: Known Production host is rejected
  await test('6. Known Production compute host in CLONE_DIRECT_URL is rejected', () => {
    const env = makeAiStudioEnv({ CLONE_DIRECT_URL: PROD_DIRECT_URL });
    const v = validateCloneDirectTargetInMemory(env);
    assert.equal(v.valid, false);
    assert.equal(v.code, 'CLONE_TARGET_PRODUCTION_REJECTED');

    const safety = resolveAndClassifyMigrationTarget({
      target: 'preview',
      urlEnvName: DISPOSABLE_CLONE_URL_ENV,
      mode: 'PREFLIGHT',
      env,
    });
    assert.equal(safety.classification.allowedForMode, false);
    assert.equal(safety.classification.classification, 'BLOCKED_PRODUCTION_TARGET');
  });

  // Test 7: Active Preview host is rejected (both exact match and base compute match against -pooler Preview)
  await test('7. Active Preview database compute host in CLONE_DIRECT_URL is rejected', () => {
    const env = makeAiStudioEnv({
      PREVIEW_DATABASE_URL: PREVIEW_POOLER_URL,
      CLONE_DIRECT_URL: PREVIEW_DIRECT_URL,
    });
    const v = validateCloneDirectTargetInMemory(env);
    assert.equal(v.valid, false);
    assert.equal(v.code, 'CLONE_TARGET_PREVIEW_COLLISION');

    const safety = resolveAndClassifyMigrationTarget({
      target: 'preview',
      urlEnvName: DISPOSABLE_CLONE_URL_ENV,
      mode: 'PREFLIGHT',
      env,
    });
    assert.equal(safety.classification.allowedForMode, false);
    assert.match(safety.classification.blockReason || '', /Preview/i);
  });

  // Test 8: Direct distinct clone host passes target validation
  await test('8. Direct distinct clone host passes target validation in both handler and migration-safety', () => {
    const env = makeAiStudioEnv();
    const v = validateCloneDirectTargetInMemory(env);
    assert.equal(v.valid, true);
    assert.equal(v.cloneUrl, CLONE_DIRECT_VALID_URL);

    const safety = resolveAndClassifyMigrationTarget({
      target: 'preview',
      urlEnvName: DISPOSABLE_CLONE_URL_ENV,
      mode: 'PREFLIGHT',
      env,
    });
    assert.equal(safety.classification.allowedForMode, true);
    assert.equal(safety.classification.classification, 'VERIFIED_PREVIEW');
  });

  // Test 9: Unauthenticated request is rejected
  await test('9. Unauthenticated request is rejected with 401 before target check or runner call', async () => {
    let runnerCalled = false;
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => ({
        authorized: false,
        authenticated: false,
        status: 401,
        statusCode: 401,
        error: 'Staff session missing',
      }),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('PREFLIGHT');
      },
    });
    const res = await handler(makePostRequest({ action: 'preflight' }));
    assert.equal(res.status, 401);
    assert.equal(runnerCalled, false);
  });

  // Test 10: Non-SUPER_ADMIN request is rejected
  await test('10. Non-SUPER_ADMIN staff roles (ADMIN, SALES, ANALYST) are rejected with 403', async () => {
    for (const role of ['ADMIN', 'SALES', 'ANALYST'] as const) {
      let runnerCalled = false;
      const handler = createMigrationCloneRehearsalPostHandler({
        getEnv: () => makeAiStudioEnv(),
        verifyStaff: async () => ({
          authorized: true,
          authenticated: true,
          status: 200,
          statusCode: 200,
          role,
          staff: {
            id: `staff_${role.toLowerCase()}`,
            email: `${role.toLowerCase()}@greathomes.invalid`,
            name: role,
            role,
          },
        }),
        checkRateLimit: async () => makeAllowedRateLimit(),
        recordAudit: async () => {},
        executeMigrations: async () => {
          runnerCalled = true;
          return makeMockRunResult('PREFLIGHT');
        },
      });
      const res = await handler(makePostRequest({ action: 'preflight' }));
      const data = await res.json();
      assert.equal(res.status, 403);
      assert.equal(data.error.code, 'FORBIDDEN');
      assert.equal(runnerCalled, false);
    }
  });

  // Test 11: Unknown action is rejected
  await test('11. Unknown action is rejected with 400 VALIDATION_ERROR', async () => {
    let runnerCalled = false;
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('PREFLIGHT');
      },
    });
    for (const badAction of ['drop', 'exec', 'rollback', 'dry-run', '']) {
      const res = await handler(makePostRequest({ action: badAction }));
      const data = await res.json();
      assert.equal(res.status, 400);
      assert.equal(data.error.code, 'VALIDATION_ERROR');
      assert.equal(runnerCalled, false);
    }
  });

  // Test 12: Arbitrary request fields and query parameters are rejected
  await test('12. Arbitrary request fields (sql, target, urlEnvName, flags, to, cmd) and query params are rejected', async () => {
    let runnerCalled = false;
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('PREFLIGHT');
      },
    });

    for (const payload of [
      { action: 'preflight', target: 'production' },
      { action: 'preflight', urlEnvName: 'DATABASE_URL' },
      { action: 'preflight', sql: 'SELECT 1' },
      { action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION, to: '0014' },
      { action: 'plan', flags: ['--allow-production-read'] },
    ]) {
      const res = await handler(makePostRequest(payload));
      const data = await res.json();
      assert.equal(res.status, 400);
      assert.equal(data.error.code, 'VALIDATION_ERROR');
      assert.equal(runnerCalled, false);
    }

    const resQuery = await handler(
      makePostRequest(
        { action: 'preflight' },
        `https://preview.greathomes.invalid${CLONE_REHEARSAL_ROUTE}?target=production`
      )
    );
    assert.equal(resQuery.status, 400);
    assert.equal(runnerCalled, false);
  });

  // Test 13: Wrong confirmation string is rejected for apply
  await test('13. Missing or wrong confirmation string is rejected for apply with 400 CONFIRMATION_REQUIRED', async () => {
    let runnerCalled = false;
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerCalled = true;
        return makeMockRunResult('APPLY');
      },
    });

    for (const payload of [
      { action: 'apply' },
      { action: 'apply', confirmAction: '' },
      { action: 'apply', confirmAction: 'APPLY_DISPOSABLE_CLONE_0015_0024' },
      { action: 'apply', confirmAction: 'apply_disposable_clone_0015_0025' },
    ]) {
      const res = await handler(makePostRequest(payload));
      const data = await res.json();
      assert.equal(res.status, 400);
      assert.equal(data.error.code, 'CONFIRMATION_REQUIRED');
      assert.equal(runnerCalled, false);
    }
  });

  // Test 14: Exact confirmation is accepted for apply and invokes mocked runner with fixed clone options
  await test('14. Exact confirmation is required and passes fixed clone options (target=preview, CLONE_DIRECT_URL, to=0025, approve0014=false) to runner', async () => {
    resetCloneRehearsalLockForTesting();
    let capturedOpts: RunMigrationsOptions | null = null;
    const audits: CloneRehearsalAuditEvent[] = [];

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      executeMigrations: async (opts) => {
        capturedOpts = opts;
        return makeMockRunResult('APPLY');
      },
    });

    const res = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.mode, 'APPLY');
    assert.ok(capturedOpts);
    assert.equal(capturedOpts!.target, 'preview');
    assert.equal(capturedOpts!.urlEnvName, DISPOSABLE_CLONE_URL_ENV);
    assert.equal(capturedOpts!.to, CLONE_REHEARSAL_TARGET_TO);
    assert.equal(capturedOpts!.approve0014, false);
    assert.equal(capturedOpts!.redactConnectionLogs, true);
    assert.equal(capturedOpts!.envOverride?.ALLOW_DB_MIGRATIONS, 'true');
    assert.equal('DATABASE_URL' in (capturedOpts!.envOverride || {}), false);
    assert.equal('DIRECT_DATABASE_URL' in (capturedOpts!.envOverride || {}), false);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorId, 'staff_super_admin_01');
    assert.equal(audits[0].action, 'MIGRATION_CLONE_REHEARSAL_APPLY');
    assert.equal(audits[0].result, 'SUCCESS');
  });

  // Test 15: Concurrent apply is rejected with HTTP 409
  await test('15. Concurrent apply is rejected with HTTP 409 APPLY_IN_PROGRESS and lock releases cleanly', async () => {
    resetCloneRehearsalLockForTesting();
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let runnerInvocations = 0;

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => {
        runnerInvocations++;
        await firstBlocked;
        return makeMockRunResult('APPLY');
      },
    });

    const firstPromise = handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    // Allow first request to acquire lock
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(isCloneRehearsalApplyInProgress(), true);

    const secondRes = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const secondData = await secondRes.json();
    assert.equal(secondRes.status, 409);
    assert.equal(secondData.error.code, 'APPLY_IN_PROGRESS');
    assert.equal(runnerInvocations, 1);

    releaseFirst();
    const firstRes = await firstPromise;
    assert.equal(firstRes.status, 200);
    assert.equal(isCloneRehearsalApplyInProgress(), false);
  });

  // Test 16: Secrets, credentials, URLs, and hostnames are completely redacted in responses and audit logs
  await test('16. Secrets, credentials, URLs, and Neon hostnames are redacted in responses and audit logs', async () => {
    const scrubbed = scrubCloneRehearsalText(
      `Failed connecting to ${CLONE_DIRECT_VALID_URL} (host ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech, token npg_FakeCloneSecret987654)`,
      [CLONE_DIRECT_VALID_URL]
    );
    assert.equal(scrubbed.includes('FakeCloneSecret987654'), false);
    assert.equal(scrubbed.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(scrubbed.includes('neon.tech'), false);
    assert.equal(scrubbed.includes('postgresql://'), false);

    // Test both success warning scrubbing and error failure scrubbing
    const audits: CloneRehearsalAuditEvent[] = [];
    const okHandler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      executeMigrations: async () => makeMockRunResult('PREFLIGHT'),
    });

    const okRes = await okHandler(makePostRequest({ action: 'preflight' }));
    const okText = await okRes.text();
    assert.equal(okRes.status, 200);
    assert.equal(okText.includes('FakeCloneSecret987654'), false);
    assert.equal(okText.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(okText.includes('neon.tech'), false);
    assert.equal(okText.includes('postgresql://'), false);

    const errHandler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      executeMigrations: async () => {
        throw new Error(
          `Driver failure on ${CLONE_DIRECT_VALID_URL} with password=SuperSecretPassword123`
        );
      },
    });
    const errRes = await errHandler(makePostRequest({ action: 'verify' }));
    const errText = await errRes.text();
    assert.equal(errRes.status, 500);
    assert.equal(errText.includes('FakeCloneSecret987654'), false);
    assert.equal(errText.includes('SuperSecretPassword123'), false);
    assert.equal(errText.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(errText.includes('postgresql://'), false);

    const auditDump = JSON.stringify(audits);
    assert.equal(auditDump.includes('FakeCloneSecret987654'), false);
    assert.equal(auditDump.includes('SuperSecretPassword123'), false);
    assert.equal(auditDump.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(auditDump.includes('postgresql://'), false);
  });

  // Test 17 & 18: DATABASE_URL and DIRECT_DATABASE_URL are NEVER read (enforced via throwing Proxy)
  await test('17 & 18. DATABASE_URL and DIRECT_DATABASE_URL are never read during validation or execution', async () => {
    const baseEnv = makeAiStudioEnv();
    const readKeys: string[] = [];
    const guardedEnv = new Proxy(baseEnv, {
      get(target, prop, receiver) {
        if (typeof prop === 'string') {
          readKeys.push(prop);
          if (prop === 'DATABASE_URL' || prop === 'DIRECT_DATABASE_URL') {
            throw new Error(`SECURITY VIOLATION: Forbidden env var "${prop}" was accessed!`);
          }
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const validation = validateCloneDirectTargetInMemory(guardedEnv);
    assert.equal(validation.valid, true);

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => guardedEnv,
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async (opts) => {
        assert.equal('DATABASE_URL' in (opts.envOverride || {}), false);
        assert.equal('DIRECT_DATABASE_URL' in (opts.envOverride || {}), false);
        return makeMockRunResult('PLAN');
      },
    });

    const res = await handler(makePostRequest({ action: 'plan' }));
    assert.equal(res.status, 200);
    assert.equal(readKeys.includes('DATABASE_URL'), false);
    assert.equal(readKeys.includes('DIRECT_DATABASE_URL'), false);
  });

  // Test 19: No child_process, exec, or spawn is used anywhere in the handler or route
  await test('19. Handler and API route contain zero child_process, exec, or spawn references', () => {
    const filesToScan = [
      path.resolve(process.cwd(), 'src/domain/system/migrationCloneRehearsalHandler.ts'),
      path.resolve(process.cwd(), 'app/api/admin/system/migration-clone-rehearsal/route.ts'),
    ];
    for (const file of filesToScan) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(/\bchild_process\b/.test(content), false, `Found child_process in ${file}`);
      assert.equal(/\b(?:execSync|execFile|execFileSync|spawnSync)\b/.test(content), false, `Found shell exec in ${file}`);
      assert.equal(/\b(?:exec|spawn)\s*\(/.test(content), false, `Found exec()/spawn() in ${file}`);
    }
  });

  // Additional hardening tests: Rate limiting (429 + fail-closed 503), Method Not Allowed (405), Cross-Site (403), Timeout (504)
  await test('21. Distributed rate limiting enforces 429 on limit exceeded and fails closed 503 when backend unavailable', async () => {
    const limitedHandler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => ({ allowed: false, limit: 10, remaining: 0, resetMs: 30_000 }),
      recordAudit: async () => {},
      executeMigrations: async () => makeMockRunResult('PREFLIGHT'),
    });
    const res429 = await limitedHandler(makePostRequest({ action: 'preflight' }));
    assert.equal(res429.status, 429);

    const unavailableHandler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => {
        throw new RateLimitUnavailableError();
      },
      recordAudit: async () => {},
      executeMigrations: async () => makeMockRunResult('PREFLIGHT'),
    });
    const res503 = await unavailableHandler(makePostRequest({ action: 'preflight' }));
    assert.equal(res503.status, 503);
  });

  await test('22. Non-POST methods return 405 METHOD_NOT_ALLOWED with Allow: POST and zero env disclosure', async () => {
    const methodHandler = createMigrationCloneRehearsalMethodNotAllowedHandler();
    const res = await methodHandler(
      new Request(`https://preview.greathomes.invalid${CLONE_REHEARSAL_ROUTE}`, { method: 'GET' })
    );
    const data = await res.json();
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('Allow'), 'POST');
    assert.equal(data.error.code, 'METHOD_NOT_ALLOWED');
  });

  await test('23. Slow APPLY exceeding HTTP wait returns 202, retains lock, rejects overlapping APPLY/PREFLIGHT/PLAN/VERIFY with 409, and records true final SUCCESS on settlement', async () => {
    resetCloneRehearsalLockForTesting();
    let resolveRunner!: (value: RunMigrationsResult) => void;
    let runnerInvocations = 0;
    const audits: CloneRehearsalAuditEvent[] = [];

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      applyTimeoutMs: 25,
      executeMigrations: async (opts) => {
        runnerInvocations++;
        assert.equal(opts.redactConnectionLogs, true);
        return new Promise<RunMigrationsResult>((resolve) => {
          resolveRunner = resolve;
        });
      },
    });

    // 1-6. Slow APPLY exceeds HTTP wait threshold -> HTTP 202 with unambiguous still-running fields
    const res = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const data = await res.json();
    assert.equal(res.status, 202);
    assert.equal(data.accepted, true);
    assert.equal(data.status, 'STILL_RUNNING_AFTER_HTTP_WAIT');
    assert.equal(data.executionStillRunning, true);
    assert.equal(data.cancelled, false);
    assert.equal(data.rollbackGuaranteed, false);
    assert.equal(data.doNotRetry, true);
    assert.equal(typeof data.requestId, 'string');
    assert.ok(data.requestId.length > 0);
    assert.equal(
      data.message,
      'The operation has exceeded the HTTP response wait period but is still executing. It has not been cancelled or rolled back. Do not retry this operation. Wait for the final execution outcome.'
    );

    // 7. Active lock remains held and execution is tracked as STILL_RUNNING_AFTER_HTTP_WAIT
    assert.equal(isCloneRehearsalApplyInProgress(), true);
    assert.equal(isCloneRehearsalExecutionInProgress(), true);
    const activeSnapshot = getActiveCloneRehearsalExecution();
    assert.ok(activeSnapshot);
    assert.equal(activeSnapshot!.requestId, data.requestId);
    assert.equal(activeSnapshot!.action, 'apply');
    assert.equal(activeSnapshot!.status, 'STILL_RUNNING_AFTER_HTTP_WAIT');
    assert.equal(activeSnapshot!.httpWaitStatus, 'EXCEEDED_HTTP_WAIT');
    assert.equal(activeSnapshot!.lockHeld, true);
    assert.equal(activeSnapshot!.settledAt, null);

    // 8. Second APPLY returns HTTP 409 APPLY_IN_PROGRESS
    const secondApplyRes = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const secondApplyData = await secondApplyRes.json();
    assert.equal(secondApplyRes.status, 409);
    assert.equal(secondApplyData.error.code, 'APPLY_IN_PROGRESS');
    assert.equal(secondApplyData.error.executionStillRunning, true);

    // 9. PREFLIGHT (precheck), PLAN, and VERIFY are rejected with 409 while APPLY remains active
    for (const readAction of ['preflight', 'plan', 'verify'] as const) {
      const readRes = await handler(makePostRequest({ action: readAction }));
      const readData = await readRes.json();
      assert.equal(readRes.status, 409, `Expected ${readAction} to be rejected with 409 while apply active`);
      assert.equal(readData.error.code, 'APPLY_IN_PROGRESS');
    }

    // 10. Zero additional runner invocations occurred
    assert.equal(runnerInvocations, 1);

    // 11, 13, 14, 15. Resolve real runner promise -> final SUCCESS recorded, lock released only now, audit redacted
    resolveRunner(makeMockRunResult('APPLY'));
    await waitForActiveCloneRehearsalSettlementForTesting();

    assert.equal(isCloneRehearsalApplyInProgress(), false);
    assert.equal(isCloneRehearsalExecutionInProgress(), false);
    assert.equal(getActiveCloneRehearsalExecution(), null);

    const settled = getLastSettledCloneRehearsalExecution();
    assert.ok(settled);
    assert.equal(settled!.requestId, data.requestId);
    assert.equal(settled!.status, 'SUCCEEDED');
    assert.equal(settled!.httpWaitStatus, 'EXCEEDED_HTTP_WAIT');
    assert.equal(settled!.lockHeld, false);
    assert.ok(settled!.settledAt);
    assert.equal(settled!.finalOutcome?.status, 'SUCCEEDED');
    assert.equal(settled!.finalOutcome?.applied, 11);

    const finalAudit = audits[audits.length - 1];
    assert.equal(finalAudit.requestId, data.requestId);
    assert.equal(finalAudit.action, 'MIGRATION_CLONE_REHEARSAL_APPLY');
    assert.equal(finalAudit.result, 'SUCCESS');
    assert.equal(finalAudit.metadata?.settledAfterHttpWait, true);
    assert.equal(finalAudit.metadata?.finalStatus, 'SUCCEEDED');

    const auditDump = JSON.stringify(audits);
    assert.equal(auditDump.includes('FakeCloneSecret987654'), false);
    assert.equal(auditDump.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(auditDump.includes('neon.tech'), false);
    assert.equal(auditDump.includes('postgresql://'), false);
  });

  await test('24. Cross-site Sec-Fetch-Site header is rejected with 403', async () => {
    resetCloneRehearsalLockForTesting();
    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async () => makeMockRunResult('PREFLIGHT'),
    });
    const res = await handler(
      makePostRequest({ action: 'preflight' }, undefined, { 'Sec-Fetch-Site': 'cross-site' })
    );
    assert.equal(res.status, 403);
  });

  await test('25. Slow APPLY that later rejects records redacted FAILED outcome, releases lock only on settlement, and emits zero unhandled rejections', async () => {
    resetCloneRehearsalLockForTesting();
    let rejectRunner!: (err: Error) => void;
    let runnerInvocations = 0;
    const audits: CloneRehearsalAuditEvent[] = [];

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async (_req, ev) => {
        audits.push(ev);
      },
      applyTimeoutMs: 20,
      executeMigrations: async () => {
        runnerInvocations++;
        return new Promise<RunMigrationsResult>((_resolve, reject) => {
          rejectRunner = reject;
        });
      },
    });

    const res = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const data = await res.json();
    assert.equal(res.status, 202);
    assert.equal(data.executionStillRunning, true);
    assert.equal(isCloneRehearsalApplyInProgress(), true);

    // Reject underlying runner promise with sensitive connection string & credentials
    rejectRunner(
      new Error(
        `SQL failure on ${CLONE_DIRECT_VALID_URL} host ep-rehearsal-clone-999999.c-4.ap-southeast-1.aws.neon.tech password=TopSecretClonePass99`
      )
    );
    await waitForActiveCloneRehearsalSettlementForTesting();
    // Give microtasks/timers a cycle to ensure no unhandledRejection fires
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(isCloneRehearsalApplyInProgress(), false);
    assert.equal(isCloneRehearsalExecutionInProgress(), false);
    assert.equal(runnerInvocations, 1);

    const settled = getLastSettledCloneRehearsalExecution();
    assert.ok(settled);
    assert.equal(settled!.requestId, data.requestId);
    assert.equal(settled!.status, 'FAILED');
    assert.equal(settled!.redactedErrorCategory, 'RUNNER_ERROR');
    assert.equal(settled!.finalOutcome?.status, 'FAILED');
    assert.ok(settled!.settledAt);

    const settledDump = JSON.stringify(settled);
    assert.equal(settledDump.includes('FakeCloneSecret987654'), false);
    assert.equal(settledDump.includes('TopSecretClonePass99'), false);
    assert.equal(settledDump.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(settledDump.includes('neon.tech'), false);
    assert.equal(settledDump.includes('postgresql://'), false);

    const finalAudit = audits[audits.length - 1];
    assert.equal(finalAudit.requestId, data.requestId);
    assert.equal(finalAudit.result, 'FAILED');
    assert.equal(finalAudit.failureCategory, 'RUNNER_ERROR');
    assert.equal(finalAudit.metadata?.settledAfterHttpWait, true);
    assert.equal(finalAudit.metadata?.finalStatus, 'FAILED');

    const auditDump = JSON.stringify(audits);
    assert.equal(auditDump.includes('FakeCloneSecret987654'), false);
    assert.equal(auditDump.includes('TopSecretClonePass99'), false);
    assert.equal(auditDump.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(auditDump.includes('neon.tech'), false);
    assert.equal(auditDump.includes('postgresql://'), false);

    assert.equal(unhandledRejections.length, 0);
  });

  await test('26. Runner receives redactConnectionLogs: true for all bridge actions (preflight, plan, verify, apply)', async () => {
    resetCloneRehearsalLockForTesting();
    const observedFlags: Array<{ action: string; redactConnectionLogs: boolean | undefined }> = [];

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      executeMigrations: async (opts) => {
        const mode = opts.verifyOnly
          ? 'VERIFY'
          : opts.planOnly
            ? 'PLAN'
            : opts.preflightOnly
              ? 'PREFLIGHT'
              : 'APPLY';
        observedFlags.push({ action: mode, redactConnectionLogs: opts.redactConnectionLogs });
        return makeMockRunResult(mode);
      },
    });

    for (const payload of [
      { action: 'preflight' },
      { action: 'plan' },
      { action: 'verify' },
      { action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION },
    ]) {
      const res = await handler(makePostRequest(payload));
      assert.equal(res.status, 200);
    }

    assert.equal(observedFlags.length, 4);
    for (const entry of observedFlags) {
      assert.equal(
        entry.redactConnectionLogs,
        true,
        `Expected redactConnectionLogs=true for ${entry.action}`
      );
    }
  });

  await test('27. runMigrations() redacts hostname and db username from stdout when redactConnectionLogs: true and preserves CLI output when omitted', async () => {
    const createOfflinePreflightClient = (): MigrationClient => ({
      async connect() {},
      async end() {},
      async query<T = Record<string, unknown>>(text: string) {
        const normalized = text.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('SELECT current_database() AS db_name')) {
          return {
            rows: [
              {
                db_name: 'greathomes-production',
                db_user: 'clone_secret_db_user',
                pg_version: 'PostgreSQL 17.2 (Offline Mock)',
              },
            ] as T[],
          };
        }
        if (normalized.startsWith("SELECT to_regclass('drizzle.__drizzle_migrations')")) {
          return { rows: [{ reg: 'drizzle.__drizzle_migrations' }] as T[] };
        }
        if (normalized.includes('AS invalid_bedroom_configs')) {
          return {
            rows: [
              {
                total_configs: 0,
                null_bedroom_configs: 0,
                invalid_bedroom_configs: 0,
                min_bedroom: null,
                max_bedroom: null,
              },
            ] as T[],
          };
        }
        return { rows: [] as T[] };
      },
    });

    const captureStdoutLogs = async (fn: () => Promise<void>): Promise<string[]> => {
      const captured: string[] = [];
      const originalLog = console.log;
      console.log = (...args: unknown[]) => {
        captured.push(args.map((a) => String(a)).join(' '));
      };
      try {
        await fn();
      } finally {
        console.log = originalLog;
      }
      return captured;
    };

    const env = makeAiStudioEnv();

    // Case A: redactConnectionLogs: true (bridge invocation)
    const redactedLines = await captureStdoutLogs(async () => {
      await runMigrations({
        target: 'preview',
        urlEnvName: DISPOSABLE_CLONE_URL_ENV,
        preflightOnly: true,
        redactConnectionLogs: true,
        envOverride: env,
        clientFactory: () => createOfflinePreflightClient(),
      });
    });

    const redactedStdout = redactedLines.join('\n');
    assert.match(redactedStdout, /Host:\s*\[REDACTED_HOST\]/);
    assert.match(redactedStdout, /User:\s*\[REDACTED_USER\]/);
    assert.equal(redactedStdout.includes('ep-rehearsal-clone-999999'), false);
    assert.equal(redactedStdout.includes('neon.tech'), false);
    assert.equal(redactedStdout.includes('clone_secret_db_user'), false);
    assert.equal(redactedStdout.includes('FakeCloneSecret987654'), false);
    assert.equal(redactedStdout.includes('postgresql://'), false);

    // Case B: redactConnectionLogs omitted (default CLI compatibility)
    const cliLines = await captureStdoutLogs(async () => {
      await runMigrations({
        target: 'preview',
        urlEnvName: DISPOSABLE_CLONE_URL_ENV,
        preflightOnly: true,
        envOverride: env,
        clientFactory: () => createOfflinePreflightClient(),
      });
    });

    const cliStdout = cliLines.join('\n');
    assert.match(
      cliStdout,
      /Host:\s*ep-rehearsal-clone-999999\.c-4\.ap-southeast-1\.aws\.neon\.tech/
    );
    assert.match(cliStdout, /User:\s*clone_secret_db_user/);
  });

  await test('28. Process termination while execution is active marks outcome UNKNOWN without claiming failure or rollback', async () => {
    resetCloneRehearsalLockForTesting();
    let releaseDangling!: (value: RunMigrationsResult) => void;

    const handler = createMigrationCloneRehearsalPostHandler({
      getEnv: () => makeAiStudioEnv(),
      verifyStaff: async () => makeSuperAdminAuth(),
      checkRateLimit: async () => makeAllowedRateLimit(),
      recordAudit: async () => {},
      applyTimeoutMs: 20,
      executeMigrations: async () =>
        new Promise<RunMigrationsResult>((resolve) => {
          releaseDangling = resolve;
        }),
    });

    const res = await handler(
      makePostRequest({ action: 'apply', confirmAction: CLONE_APPLY_CONFIRMATION })
    );
    const data = await res.json();
    assert.equal(res.status, 202);
    assert.equal(isCloneRehearsalApplyInProgress(), true);

    const terminatedSnapshot = markActiveCloneRehearsalUnknownOnTermination();
    assert.ok(terminatedSnapshot);
    assert.equal(terminatedSnapshot!.requestId, data.requestId);
    assert.equal(terminatedSnapshot!.status, 'UNKNOWN');
    assert.equal(terminatedSnapshot!.finalOutcome?.status, 'UNKNOWN');
    assert.equal(terminatedSnapshot!.redactedErrorCategory, 'PROCESS_TERMINATED_WHILE_RUNNING');
    assert.equal(isCloneRehearsalApplyInProgress(), false);
    assert.equal(getLastSettledCloneRehearsalExecution()?.status, 'UNKNOWN');

    // Cleanly resolve dangling promise so Node process can exit with zero unhandled rejections
    releaseDangling(makeMockRunResult('APPLY'));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(unhandledRejections.length, 0);
  });

  await runMigration0022VerificationTests();

  await test('29. Zero unhandled promise rejections occurred across the entire security & lifecycle suite', () => {
    assert.equal(unhandledRejections.length, 0);
  });

  console.log(`\n=== CLONE REHEARSAL BRIDGE SECURITY SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
