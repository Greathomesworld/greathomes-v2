#!/usr/bin/env tsx
/**
 * Great Homes V2 — Phase 3.20 Migration Reconciliation Engine (0008–0012) Test Suite
 *
 * Covers target isolation, read-only transaction + rollback enforcement,
 * all object/migration classification verdicts, 0009/0011/0012 deep checks,
 * RBAC/auth fail-closed enforcement, 405/400/409 guards, and secret redaction.
 *
 * Strictly offline using deterministic mock PostgreSQL catalog clients.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { loadAndValidateJournal } from './lib/migration-safety';
import {
  DiagnosticTargetBlockedError,
  verifyPreviewDiagnosticTarget,
  type DiagnosticQueryableClient,
} from '../src/domain/system/migrationDiagnosticService';
import {
  ReconciliationInProgressError,
  classifyColumnAgainstSpec,
  classifyForeignKeyAgainstSpec,
  classifyFunctionAgainstSpec,
  classifyIndexAgainstSpec,
  classifyRlsAndPoliciesAgainstSpec,
  classifyTableAgainstSpec,
  classifyTriggerAgainstSpec,
  computeMigrationVerdict,
  runReadOnlyMigrationReconciliation,
  type CatalogColumnRow,
  type CatalogConstraintRow,
  type CatalogFunctionRow,
  type CatalogIndexRow,
  type CatalogTableRow,
  type CatalogTriggerRow,
} from '../src/domain/system/migrationReconciliationService';
import {
  createMigrationReconciliationGetHandler,
  createMigrationReconciliationMethodNotAllowedHandler,
} from '../src/domain/system/migrationReconciliationHandler';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`\x1b[32mPASS\x1b[0m  ${name}`);
  } catch (err) {
    failed++;
    console.error(`\x1b[31mFAIL\x1b[0m  ${name}`);
    console.error('     ', err instanceof Error ? err.stack || err.message : err);
  }
}

const PREVIEW_URL =
  'postgresql://neondb_owner:previewSecretPass987@ep-billowing-sound-b31orpm0-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';
const PROD_URL =
  'postgresql://neondb_owner:prodSecretPass123@ep-royal-smoke-b3uti4fv-pooler.c-4.ap-southeast-1.aws.neon.tech/greathomes-production?sslmode=require';

const AI_STUDIO_PREVIEW_ENV = {
  K_SERVICE: 'ais-dev-625b6c99',
  PREVIEW_DATABASE_URL: PREVIEW_URL,
  DATABASE_URL: PROD_URL,
};

interface MockCatalogConfig {
  readOnlyValue?: string;
  throwOnQuery?: RegExp;
  tables?: CatalogTableRow[];
  columns?: CatalogColumnRow[];
  constraints?: CatalogConstraintRow[];
  indexes?: CatalogIndexRow[];
  functions?: CatalogFunctionRow[];
  triggers?: CatalogTriggerRow[];
  hasPostgis?: boolean;
  orphanedMediaIds?: string[];
  dupPhoneGroups?: number;
  dupEnquiryIdempGroups?: number;
  svDupGroups?: number;
  svExtraRows?: number;
  svCancelledRows?: number;
}

function buildBaselineColumns(): CatalogColumnRow[] {
  const mkCol = (
    table_name: string,
    column_name: string,
    data_type: string,
    is_nullable: 'YES' | 'NO' = 'NO',
    column_default: string | null = null,
    numeric_precision: number | null = null,
    numeric_scale: number | null = null
  ): CatalogColumnRow => ({
    table_name,
    column_name,
    ordinal_position: 1,
    data_type,
    udt_name: data_type,
    character_maximum_length: null,
    numeric_precision,
    numeric_scale,
    is_nullable,
    column_default,
    is_identity: 'NO',
    identity_generation: null,
    is_generated: 'NEVER',
  });

  return [
    mkCol('customer_otp_challenges', 'purpose', 'text', 'NO', "'CUSTOMER_LOGIN'::text"),
    mkCol('customer_otp_challenges', 'target_phone', 'text', 'YES'),
    mkCol('media_assets', 'customer_id', 'text', 'YES'),
    mkCol('enquiries', 'idempotency_key', 'text', 'YES'),
    mkCol('rate_limit_buckets', 'id', 'text', 'NO'),
    mkCol('rate_limit_buckets', 'window_start', 'timestamp with time zone', 'NO', 'now()'),
    mkCol('rate_limit_buckets', 'request_count', 'integer', 'NO', '0'),
    mkCol('rate_limit_buckets', 'expires_at', 'timestamp with time zone', 'NO'),
    mkCol('rate_limit_buckets', 'updated_at', 'timestamp with time zone', 'NO', 'now()'),
    mkCol('staff_users', 'password_hash', 'text', 'YES'),
    mkCol('staff_users', 'session_version', 'integer', 'NO', '0'),
    mkCol('staff_users', 'avatar_url', 'text', 'YES'),
    mkCol('projects', 'latitude', 'numeric', 'YES', null, 9, 6),
    mkCol('projects', 'longitude', 'numeric', 'YES', null, 9, 6),
    mkCol('project_media', 'media_id', 'text', 'YES'),
    mkCol('customers', 'email', 'text', 'YES'),
    mkCol('customers', 'account_type', 'text', 'YES'),
    mkCol('notifications', 'dedup_key', 'text', 'YES'),
    mkCol('resale_listings', 'plot_area', 'numeric', 'YES', null, 12, 2),
    mkCol('resale_listings', 'latitude', 'numeric', 'YES', null, 9, 6),
    mkCol('resale_listings', 'longitude', 'numeric', 'YES', null, 9, 6),
    mkCol('rental_listings', 'plot_area', 'numeric', 'YES', null, 12, 2),
    mkCol('rental_listings', 'latitude', 'numeric', 'YES', null, 9, 6),
    mkCol('rental_listings', 'longitude', 'numeric', 'YES', null, 9, 6),
    mkCol('property_submissions', 'id', 'text', 'NO'),
    mkCol('property_submissions', 'submitter_customer_id', 'text', 'NO'),
    mkCol('property_submissions', 'listing_type', 'text', 'NO'),
    mkCol('property_submissions', 'listing_source', 'text', 'NO'),
    mkCol('property_submissions', 'submission_status', 'text', 'NO', "'DRAFT'::text"),
    mkCol('property_submissions', 'payload', 'jsonb', 'NO'),
    mkCol('property_submissions', 'contact_confirmed', 'boolean', 'NO', 'false'),
    mkCol('property_submissions', 'version', 'integer', 'NO', '1'),
    mkCol('property_submissions', 'created_at', 'timestamp with time zone', 'NO', 'now()'),
    mkCol('property_submissions', 'updated_at', 'timestamp with time zone', 'NO', 'now()'),
  ];
}

function createMockReconciliationClient(
  migrations: ReturnType<typeof loadAndValidateJournal>,
  cfg: MockCatalogConfig = {}
) {
  const executedSql: string[] = [];
  const ledgerRows = migrations.slice(0, 8).map((m, i) => ({
    id: i + 1,
    hash: m.hash,
    created_at: m.when,
  }));

  const defaultTables: CatalogTableRow[] = [
    'customers',
    'customer_otp_challenges',
    'media_assets',
    'enquiries',
    'rate_limit_buckets',
    'site_visits',
    'staff_users',
    'projects',
    'project_media',
    'notifications',
    'resale_listings',
    'rental_listings',
    'property_submissions',
    'property_submission_reviews',
    'partner_attestations',
    'customer_partner_profiles',
    'customer_partner_audit_history',
    'property_submission_duplicate_flags',
    'property_submission_change_requests',
  ].map((tablename) => ({ tablename, rowsecurity: false, forcerowsecurity: false }));

  const tables = cfg.tables ?? defaultTables;
  const columns = cfg.columns ?? buildBaselineColumns();
  const constraints = cfg.constraints ?? [];
  const indexes = cfg.indexes ?? [];
  const functions = cfg.functions ?? [];
  const triggers = cfg.triggers ?? [];

  const client: DiagnosticQueryableClient = {
    release() {},
    async query<T = Record<string, unknown>>(text: string) {
      const normalized = text.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);

      if (cfg.throwOnQuery && cfg.throwOnQuery.test(normalized)) {
        throw new Error(
          'query error against postgresql://neondb_owner:previewSecretPass987@ep-billowing-sound.neon.tech/greathomes-production'
        );
      }

      if (normalized === 'SHOW transaction_read_only') {
        return { rows: [{ transaction_read_only: cfg.readOnlyValue ?? 'on' }] as T[] };
      }

      if (normalized.includes('AS database_name') && normalized.includes('AS postgres_version')) {
        return {
          rows: [
            {
              database_name: 'greathomes-production',
              postgres_version: 'PostgreSQL 18.7 on x86_64-pc-linux-gnu',
              server_timestamp: '2026-11-28T11:00:00Z',
            },
          ] as T[],
        };
      }

      if (normalized.startsWith("SELECT to_regclass('drizzle.__drizzle_migrations')")) {
        return { rows: [{ reg: 'drizzle.__drizzle_migrations' }] as T[] };
      }

      if (normalized.includes('FROM "drizzle"."__drizzle_migrations"')) {
        return { rows: ledgerRows as T[] };
      }

      if (normalized.includes('FROM pg_class c JOIN pg_namespace n')) {
        return { rows: tables as T[] };
      }

      if (normalized.includes('FROM information_schema.columns')) {
        return { rows: columns as T[] };
      }

      if (normalized.includes('FROM pg_constraint c')) {
        return { rows: constraints as T[] };
      }

      if (normalized.includes('pg_get_indexdef(ix.indexrelid)')) {
        return {
          rows: indexes.map((i) => ({
            table_name: i.table_name,
            index_name: i.index_name,
            amname: i.amname,
            indisunique: i.indisunique,
            indisvalid: i.indisvalid,
            indisready: i.indisready,
            indislive: i.indislive,
            indnkeyatts: i.indnkeyatts,
            indnatts: i.indnatts,
            indexdef: i.indexdef,
            predicate: i.predicate,
            expressions: i.expressions,
          })) as T[],
        };
      }

      if (normalized.includes('CROSS JOIN LATERAL unnest(ix.indkey, ix.indoption)')) {
        const colRows = indexes.flatMap((i) =>
          i.columns.map((c) => ({ index_name: i.index_name, ...c }))
        );
        return { rows: colRows as T[] };
      }

      if (normalized.includes('FROM pg_proc p')) {
        return { rows: functions as T[] };
      }

      if (normalized.includes('FROM pg_trigger t')) {
        return { rows: triggers as T[] };
      }

      if (normalized.includes('FROM pg_extension')) {
        return {
          rows: (cfg.hasPostgis ?? true
            ? [{ extname: 'postgis', extversion: '3.5.0' }]
            : []) as T[],
        };
      }

      if (normalized.includes('FROM pg_policies')) {
        return {
          rows: [
            { tablename: 'customers', policyname: 'customers_self_read', permissive: 'PERMISSIVE', cmd: 'SELECT' },
          ] as T[],
        };
      }

      if (normalized.includes('FROM information_schema.table_privileges')) {
        return {
          rows: [
            { table_name: 'customers', grantee: 'neondb_owner', privilege_type: 'SELECT' },
          ] as T[],
        };
      }

      if (normalized.includes('FROM public.customers') && normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: cfg.dupPhoneGroups ?? 0 }] as T[] };
      }

      if (normalized.includes('FROM public.media_assets m') && normalized.includes('AS cnt')) {
        const ids = cfg.orphanedMediaIds ?? [];
        return { rows: [{ cnt: ids.length }] as T[] };
      }

      if (normalized.includes('FROM public.media_assets m') && normalized.includes('AS id')) {
        const ids = cfg.orphanedMediaIds ?? [];
        return { rows: ids.map((id) => ({ id })) as T[] };
      }

      if (normalized.includes('FROM public.enquiries') && normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: cfg.dupEnquiryIdempGroups ?? 0 }] as T[] };
      }

      if (normalized.includes('AS cancelled_rows')) {
        return {
          rows: [
            {
              dup_groups: cfg.svDupGroups ?? 0,
              extra_rows: cfg.svExtraRows ?? 0,
              cancelled_rows: cfg.svCancelledRows ?? 4,
            },
          ] as T[],
        };
      }

      if (normalized.includes('AS active_count')) {
        if ((cfg.svDupGroups ?? 0) > 0) {
          return {
            rows: [
              {
                enquiry_id: 'enq-sensitive-123456',
                preferred_date: '2026-12-01',
                preferred_time_window: '10:00-11:00',
                visit_type: 'IN_PERSON',
                active_count: 2,
              },
            ] as T[],
          };
        }
        return { rows: [] as T[] };
      }

      if (normalized.includes('FROM public.resale_listings') && normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: 0 }] as T[] };
      }

      if (normalized.includes('FROM public.rental_listings') && normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: 0 }] as T[] };
      }

      return { rows: [] as T[] };
    },
  };

  return { client, executedSql };
}

async function main() {
  console.log('\n=== PHASE 3.20 MIGRATION RECONCILIATION (0008–0012) TEST SUITE ===\n');

  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const migrations = loadAndValidateJournal(drizzleDir);

  // 1-3: Target safety isolation
  await test('1-3. Target safety verifies AI Studio PREVIEW_DATABASE_URL, blocks Production endpoint & missing Preview URL without DATABASE_URL fallback', () => {
    const ok = verifyPreviewDiagnosticTarget(AI_STUDIO_PREVIEW_ENV);
    assert.equal(ok.allowed, true);
    assert.equal(ok.envSource, 'PREVIEW_DATABASE_URL');

    const prod = verifyPreviewDiagnosticTarget({
      K_SERVICE: 'ais-dev-625b6c99',
      PREVIEW_DATABASE_URL: PROD_URL,
    });
    assert.equal(prod.allowed, false);
    assert.equal(prod.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');

    const missingPreview = verifyPreviewDiagnosticTarget({
      K_SERVICE: 'ais-dev-625b6c99',
      DATABASE_URL: PROD_URL,
    });
    assert.equal(missingPreview.allowed, false);
    assert.equal(missingPreview.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');
  });

  // 4-6: Read-only transaction & rollback enforcement
  await test('4-6. Enforces BEGIN TRANSACTION READ ONLY -> SHOW transaction_read_only = on -> ROLLBACK on both success and SQL failure', async () => {
    const { client: okClient, executedSql: okSql } = createMockReconciliationClient(migrations);
    const report = await runReadOnlyMigrationReconciliation({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: okClient,
    });
    assert.equal(report.targetIdentity.guards.readOnlyTransactionVerified, true);
    assert.equal(report.targetIdentity.guards.rollbackVerified, true);
    assert.equal(okSql[0], 'BEGIN TRANSACTION READ ONLY');
    assert.ok(okSql.includes('SHOW transaction_read_only'));
    assert.equal(okSql[okSql.length - 1], 'ROLLBACK');
    const writeSql = okSql.filter((s) =>
      /^(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|LOCK)\b/i.test(s)
    );
    assert.equal(writeSql.length, 0);

    const { client: notRoClient, executedSql: notRoSql } = createMockReconciliationClient(
      migrations,
      { readOnlyValue: 'off' }
    );
    await assert.rejects(
      () =>
        runReadOnlyMigrationReconciliation({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: notRoClient,
        }),
      /transaction_read_only/
    );
    assert.ok(notRoSql.includes('ROLLBACK'));

    const { client: errClient, executedSql: errSql } = createMockReconciliationClient(migrations, {
      throwOnQuery: /FROM pg_trigger/i,
    });
    await assert.rejects(
      () =>
        runReadOnlyMigrationReconciliation({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: errClient,
        }),
      /query error/
    );
    assert.ok(errSql.includes('ROLLBACK'));
  });

  // 7-12: All 6 ObjectVerdicts
  await test('7. Object classification produces EXACT_MATCH for identical column, FK, index, and trigger specs', () => {
    const colRes = classifyColumnAgainstSpec(
      {
        table_name: 'customer_otp_challenges',
        column_name: 'purpose',
        ordinal_position: 1,
        data_type: 'text',
        udt_name: 'text',
        character_maximum_length: null,
        numeric_precision: null,
        numeric_scale: null,
        is_nullable: 'NO',
        column_default: "'CUSTOMER_LOGIN'::text",
        is_identity: 'NO',
        identity_generation: null,
        is_generated: 'NEVER',
      },
      { name: 'purpose', type: 'text', nullable: false, defaultExpr: "'CUSTOMER_LOGIN'" }
    );
    assert.equal(colRes.verdict, 'EXACT_MATCH');

    const fkRes = classifyForeignKeyAgainstSpec(
      [
        {
          table_name: 'media_assets',
          constraint_name: 'media_assets_customer_id_customers_id_fk',
          contype: 'f',
          confdeltype: 'n',
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['customer_id'],
          ref_columns: ['id'],
          definition: 'FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL',
        },
      ],
      {
        table: 'media_assets',
        columns: ['customer_id'],
        refTable: 'customers',
        refColumns: ['id'],
        onDelete: 'SET NULL',
        preferredName: 'media_assets_customer_id_customers_id_fk',
      }
    );
    assert.equal(fkRes.verdict, 'EXACT_MATCH');
  });

  await test('8. Object classification produces EQUIVALENT for alternate FK names, uuid_generate_v4, and normalized index predicates', () => {
    const colRes = classifyColumnAgainstSpec(
      {
        table_name: 'rate_limit_buckets',
        column_name: 'id',
        ordinal_position: 1,
        data_type: 'text',
        udt_name: 'text',
        character_maximum_length: null,
        numeric_precision: null,
        numeric_scale: null,
        is_nullable: 'NO',
        column_default: 'uuid_generate_v4()::text',
        is_identity: 'NO',
        identity_generation: null,
        is_generated: 'NEVER',
      },
      { name: 'id', type: 'text', nullable: false, defaultExpr: 'gen_random_uuid()' }
    );
    assert.equal(colRes.verdict, 'EQUIVALENT');

    const fkRes = classifyForeignKeyAgainstSpec(
      [
        {
          table_name: 'property_submissions',
          constraint_name: 'fk_custom_auto_generated_01',
          contype: 'f',
          confdeltype: 'r',
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['submitter_customer_id'],
          ref_columns: ['id'],
          definition: 'FOREIGN KEY (submitter_customer_id) REFERENCES customers(id) ON DELETE RESTRICT',
        },
      ],
      {
        table: 'property_submissions',
        columns: ['submitter_customer_id'],
        refTable: 'customers',
        refColumns: ['id'],
        onDelete: 'RESTRICT',
        preferredName: 'property_submissions_submitter_customer_id_customers_id_fk',
      }
    );
    assert.equal(fkRes.verdict, 'EQUIVALENT');

    const idxRes = classifyIndexAgainstSpec(
      {
        table_name: 'enquiries',
        index_name: 'uq_enquiries_idempotency_key',
        amname: 'btree',
        indisunique: true,
        indisvalid: true,
        indisready: true,
        indislive: true,
        indnkeyatts: 1,
        indnatts: 1,
        indexdef:
          'CREATE UNIQUE INDEX uq_enquiries_idempotency_key ON public.enquiries USING btree (idempotency_key) WHERE (idempotency_key IS NOT NULL)',
        predicate: '(idempotency_key IS NOT NULL)',
        expressions: null,
        columns: [
          { ord: 1, column_name: 'idempotency_key', is_desc: false, nulls_first: false, is_included: false },
        ],
      },
      {
        name: 'uq_enquiries_idempotency_key',
        table: 'enquiries',
        unique: true,
        method: 'btree',
        columns: [{ name: 'idempotency_key' }],
        predicateIncludes: ['idempotency_key is not null'],
      }
    );
    assert.equal(idxRes.verdict, 'EQUIVALENT');
  });

  await test('9. Object classification produces PARTIAL when an existing table lacks an expected column or primary key', () => {
    const tblRes = classifyTableAgainstSpec({
      tableName: 'rate_limit_buckets',
      tableRow: { tablename: 'rate_limit_buckets', rowsecurity: false, forcerowsecurity: false },
      columns: [],
      constraints: [],
      expectedColumns: [{ name: 'id', type: 'text', nullable: false }],
      expectedPkColumns: ['id'],
    });
    assert.equal(tblRes.verdict, 'PARTIAL');
  });

  await test('10. Object classification produces DIVERGENT for FK delete rule drift, wrong sort direction, disabled trigger, and type mismatch', () => {
    const fkDiv = classifyForeignKeyAgainstSpec(
      [
        {
          table_name: 'property_submissions',
          constraint_name: 'property_submissions_submitter_customer_id_customers_id_fk',
          contype: 'f',
          confdeltype: 'c', // CASCADE
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['submitter_customer_id'],
          ref_columns: ['id'],
          definition: 'FOREIGN KEY (submitter_customer_id) REFERENCES customers(id) ON DELETE CASCADE',
        },
      ],
      {
        table: 'property_submissions',
        columns: ['submitter_customer_id'],
        refTable: 'customers',
        refColumns: ['id'],
        onDelete: 'RESTRICT',
      }
    );
    assert.equal(fkDiv.verdict, 'DIVERGENT');

    const trgDiv = classifyTriggerAgainstSpec(
      {
        table_name: 'partner_attestations',
        trigger_name: 'trg_partner_attestations_immutable',
        tgenabled: 'D',
        tgtype: 27, // BEFORE ROW UPDATE DELETE
        function_name: 'prevent_modification',
        definition: 'CREATE TRIGGER ...',
      },
      {
        name: 'trg_partner_attestations_immutable',
        table: 'partner_attestations',
        timing: 'BEFORE',
        level: 'ROW',
        events: ['UPDATE', 'DELETE'],
        functionName: 'prevent_modification',
      }
    );
    assert.equal(trgDiv.verdict, 'DIVERGENT');
  });

  await test('11-12. Object classification produces MISSING for absent objects and NOT_VERIFIABLE when function/expression/duplicate FK cannot be proven', () => {
    const missFn = classifyFunctionAgainstSpec(undefined, {
      name: 'prevent_truncate',
      returnType: 'trigger',
      volatility: 'VOLATILE',
      securityDefiner: false,
      expectedBodyTokens: ['raise exception', 'truncate'],
    });
    assert.equal(missFn.verdict, 'MISSING');

    const unverifiedFn = classifyFunctionAgainstSpec(
      {
        proname: 'prevent_modification',
        signature: 'prevent_modification()',
        return_type: 'trigger',
        volatility: 'v',
        security_definer: false,
        config: null,
        definition: 'CREATE FUNCTION prevent_modification() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql',
      },
      {
        name: 'prevent_modification',
        returnType: 'trigger',
        volatility: 'VOLATILE',
        securityDefiner: false,
        expectedBodyTokens: ['raise exception', 'append-only', 'tg_table_name'],
      }
    );
    assert.equal(unverifiedFn.verdict, 'NOT_VERIFIABLE');

    const dupFks = classifyForeignKeyAgainstSpec(
      [
        {
          table_name: 'media_assets',
          constraint_name: 'fk1',
          contype: 'f',
          confdeltype: 'n',
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['customer_id'],
          ref_columns: ['id'],
          definition: 'fk1',
        },
        {
          table_name: 'media_assets',
          constraint_name: 'fk2',
          contype: 'f',
          confdeltype: 'n',
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['customer_id'],
          ref_columns: ['id'],
          definition: 'fk2',
        },
      ],
      {
        table: 'media_assets',
        columns: ['customer_id'],
        refTable: 'customers',
        refColumns: ['id'],
        onDelete: 'SET NULL',
      }
    );
    assert.equal(dupFks.verdict, 'NOT_VERIFIABLE');
  });

  // 13-17: All 5 MigrationReconciliationVerdicts
  await test('13-17. computeMigrationVerdict yields SAFE_TO_RECORD, SAFE_TO_APPLY, REQUIRES_REPAIR, REQUIRES_MANUAL_REVIEW, and BLOCKED', () => {
    const mkObj = (verdict: 'EXACT_MATCH' | 'EQUIVALENT' | 'PARTIAL' | 'DIVERGENT' | 'MISSING' | 'NOT_VERIFIABLE') => ({
      id: 'x',
      migrationIdx: 8,
      migrationTag: '0008',
      objectName: 'obj',
      kind: 'column' as const,
      verdict,
      expectedSummary: 'e',
      liveSummary: 'l',
      differences: [],
    });

    assert.equal(
      computeMigrationVerdict({
        targetBlocked: false,
        objects: [mkObj('EXACT_MATCH'), mkObj('EQUIVALENT')],
        dataFindings: [],
      }),
      'SAFE_TO_RECORD'
    );
    assert.equal(
      computeMigrationVerdict({
        targetBlocked: false,
        objects: [mkObj('MISSING'), mkObj('MISSING')],
        dataFindings: [],
      }),
      'SAFE_TO_APPLY'
    );
    assert.equal(
      computeMigrationVerdict({
        targetBlocked: false,
        objects: [mkObj('EXACT_MATCH'), mkObj('MISSING')],
        dataFindings: [],
      }),
      'REQUIRES_REPAIR'
    );
    assert.equal(
      computeMigrationVerdict({
        targetBlocked: false,
        objects: [mkObj('EXACT_MATCH'), mkObj('DIVERGENT')],
        dataFindings: [],
      }),
      'REQUIRES_MANUAL_REVIEW'
    );
    assert.equal(
      computeMigrationVerdict({
        targetBlocked: true,
        objects: [mkObj('EXACT_MATCH')],
        dataFindings: [],
      }),
      'BLOCKED'
    );
  });

  // 18-23: API handler RBAC, fail-closed auth, 405, 400, 409, secret redaction
  await test('18-22. API GET handler enforces SUPER_ADMIN (401/503/403), rejects queries (400), enforces 405, and redacts URIs/hostnames', async () => {
    const url = 'http://127.0.0.1:3000/api/admin/system/migration-reconciliation';
    const req = new Request(url);

    const authThrows = createMigrationReconciliationGetHandler({
      verifyStaff: async () => {
        throw new Error('auth down');
      },
    });
    assert.equal((await authThrows(req)).status, 503);

    const unauth = createMigrationReconciliationGetHandler({
      verifyStaff: async () => ({
        authorized: false,
        authenticated: false,
        statusCode: 401,
        error: 'Authentication required.',
      }),
    });
    const r401 = await unauth(req);
    assert.equal(r401.status, 401);
    assert.equal(r401.headers.get('cache-control'), 'no-store, max-age=0');

    for (const nonSuper of ['ADMIN', 'SALES', 'ANALYST'] as const) {
      const h = createMigrationReconciliationGetHandler({
        verifyStaff: async () => ({
          authorized: true,
          authenticated: true,
          role: nonSuper,
          staff: { id: 's1', role: nonSuper, enabled: true },
        }),
      });
      assert.equal((await h(req)).status, 403);
    }

    const superVerify = async () => ({
      authorized: true,
      authenticated: true,
      role: 'SUPER_ADMIN' as const,
      staff: { id: 'super-1', role: 'SUPER_ADMIN' as const, enabled: true },
    });

    const queryReject = createMigrationReconciliationGetHandler({ verifyStaff: superVerify });
    assert.equal(
      (await queryReject(new Request(`${url}?migration=0012&table=customers`))).status,
      400
    );

    const methodHandler = createMigrationReconciliationMethodNotAllowedHandler();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const r405 = await methodHandler(new Request(url, { method }));
      assert.equal(r405.status, 405);
      assert.equal(r405.headers.get('allow'), 'GET');
    }

    const blockedHandler = createMigrationReconciliationGetHandler({
      verifyStaff: superVerify,
      runReconciliation: async () => {
        throw new DiagnosticTargetBlockedError(
          'Blocked postgresql://owner:secret@ep-royal-smoke-b3uti4fv.neon.tech/greathomes-production',
          403
        );
      },
    });
    const rBlocked = await blockedHandler(req);
    assert.equal(rBlocked.status, 403);
    const blockedBody = await rBlocked.text();
    assert.ok(!blockedBody.includes('secret'));
    assert.ok(!blockedBody.includes('ep-royal-smoke-b3uti4fv'));
  });

  await test('23. API handler returns 409 RECONCILIATION_IN_PROGRESS when concurrency lock is active', async () => {
    const h = createMigrationReconciliationGetHandler({
      verifyStaff: async () => ({
        authorized: true,
        authenticated: true,
        role: 'SUPER_ADMIN',
        staff: { id: 'super-1', role: 'SUPER_ADMIN', enabled: true },
      }),
      runReconciliation: async () => {
        throw new ReconciliationInProgressError();
      },
    });
    const res = await h(new Request('http://127.0.0.1:3000/api/admin/system/migration-reconciliation'));
    assert.equal(res.status, 409);
    const json = (await res.json()) as { error: { code: string } };
    assert.equal(json.error.code, 'RECONCILIATION_IN_PROGRESS');
  });

  // 24-25: Deep 0009, 0011, and 0012 investigations
  await test('24. Deep 0012 investigation detects non-RESTRICT FKs under CREATE IF NOT EXISTS, missing prevent_truncate triggers, and GiST/RLS status', async () => {
    const { client } = createMockReconciliationClient(migrations, {
      constraints: [
        {
          table_name: 'property_submissions',
          constraint_name: 'property_submissions_submitter_customer_id_customers_id_fk',
          contype: 'f',
          confdeltype: 'c', // CASCADE conflict!
          confupdtype: 'a',
          condeferrable: false,
          condeferred: false,
          convalidated: true,
          ref_table: 'customers',
          columns: ['submitter_customer_id'],
          ref_columns: ['id'],
          definition: 'FOREIGN KEY (submitter_customer_id) REFERENCES customers(id) ON DELETE CASCADE',
        },
      ],
      functions: [
        {
          proname: 'prevent_modification',
          signature: 'prevent_modification()',
          return_type: 'trigger',
          volatility: 'v',
          security_definer: false,
          config: null,
          definition:
            "CREATE FUNCTION prevent_modification() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'Cannot modify or delete append-only records in table %', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;",
        },
      ],
      triggers: [
        {
          table_name: 'partner_attestations',
          trigger_name: 'trg_partner_attestations_immutable',
          tgenabled: 'O',
          tgtype: 27,
          function_name: 'prevent_modification',
          definition: 'CREATE TRIGGER ...',
        },
      ],
    });

    const report = await runReadOnlyMigrationReconciliation({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    const m12 = report.migrations.find((m) => m.idx === 12)!;
    assert.equal(m12.verdict, 'REQUIRES_MANUAL_REVIEW');
    assert.ok(m12.silentSkipRisks.length > 0);
    assert.equal(report.specialInvestigations.migration0012.nonRestrictExistingFks.length, 1);
    assert.equal(
      report.specialInvestigations.migration0012.nonRestrictExistingFks[0]?.actualDeleteRule,
      'CASCADE'
    );
    assert.ok(
      report.specialInvestigations.migration0012.missingOrDisabledTriggers.some(
        (t) => t.triggerName === 'trg_prevent_truncate_attestations' && !t.present
      )
    );
    assert.equal(
      report.specialInvestigations.migration0012.functionAudits.find(
        (f) => f.functionName === 'prevent_modification'
      )?.verdict,
      'EQUIVALENT'
    );
    assert.equal(
      report.specialInvestigations.migration0012.functionAudits.find(
        (f) => f.functionName === 'prevent_truncate'
      )?.verdict,
      'MISSING'
    );
  });

  await test('25. Deep 0009 & 0011 investigations detect orphaned media_assets rows, variant site_visits indexes, legacy duplicate index, and active slot conflicts with masked IDs', async () => {
    const { client } = createMockReconciliationClient(migrations, {
      orphanedMediaIds: ['media-orphan-secret-1'],
      svDupGroups: 1,
      svExtraRows: 1,
      svCancelledRows: 7,
      indexes: [
        {
          table_name: 'enquiries',
          index_name: 'uq_enquiries_idempotency_key_not_null',
          amname: 'btree',
          indisunique: true,
          indisvalid: true,
          indisready: true,
          indislive: true,
          indnkeyatts: 1,
          indnatts: 1,
          indexdef: 'CREATE UNIQUE INDEX uq_enquiries_idempotency_key_not_null ON public.enquiries (idempotency_key)',
          predicate: '(idempotency_key IS NOT NULL)',
          expressions: null,
          columns: [
            { ord: 1, column_name: 'idempotency_key', is_desc: false, nulls_first: false, is_included: false },
          ],
        },
        {
          table_name: 'site_visits',
          index_name: 'us_site_visits_active_enquiry_slot',
          amname: 'btree',
          indisunique: true,
          indisvalid: true,
          indisready: true,
          indislive: true,
          indnkeyatts: 4,
          indnatts: 4,
          indexdef: 'CREATE UNIQUE INDEX us_site_visits_active_enquiry_slot ON public.site_visits (enquiry_id, preferred_date, preferred_time_window, visit_type)',
          predicate: "(status <> 'CANCELLED'::text)",
          expressions: null,
          columns: [
            { ord: 1, column_name: 'enquiry_id', is_desc: false, nulls_first: false, is_included: false },
            { ord: 2, column_name: 'preferred_date', is_desc: false, nulls_first: false, is_included: false },
            { ord: 3, column_name: 'preferred_time_window', is_desc: false, nulls_first: false, is_included: false },
            { ord: 4, column_name: 'visit_type', is_desc: false, nulls_first: false, is_included: false },
          ],
        },
      ],
    });

    const report = await runReadOnlyMigrationReconciliation({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(report.specialInvestigations.migration0009.orphanedMediaCustomerCount, 1);
    assert.equal(report.specialInvestigations.migration0009.canCompleteSafely, false);
    assert.ok(!JSON.stringify(report).includes('media-orphan-secret-1'));
    assert.ok(!JSON.stringify(report).includes('enq-sensitive-123456'));

    assert.equal(report.specialInvestigations.migration0011.legacyDuplicateIndexAbsent, false);
    assert.equal(report.specialInvestigations.migration0011.duplicateActiveSlotGroupCount, 1);
    assert.equal(report.specialInvestigations.migration0011.cancelledVisitCount, 7);
    assert.ok(
      report.specialInvestigations.migration0011.variantIndexNamesFound.includes(
        'us_site_visits_active_enquiry_slot'
      )
    );
  });

  await test('26. Phase 3.23: classifyIndexAgainstSpec rejects indisvalid/indisready/indislive=false and never converts empty/unmatched expressions to PASS', () => {
    const baseIdx: CatalogIndexRow = {
      table_name: 'resale_listings',
      index_name: 'uq_resale_listings_slug_not_null',
      amname: 'btree',
      indisunique: true,
      indisvalid: false,
      indisready: true,
      indislive: true,
      indnkeyatts: 1,
      indnatts: 1,
      indexdef: 'CREATE UNIQUE INDEX uq_resale_listings_slug_not_null ON public.resale_listings (slug)',
      predicate: "(slug IS NOT NULL) AND (btrim(slug) <> ''::text)",
      expressions: 'lower(btrim(slug))',
      columns: [],
    };
    const invalidRes = classifyIndexAgainstSpec(baseIdx, {
      name: 'uq_resale_listings_slug_not_null',
      table: 'resale_listings',
      unique: true,
      method: 'btree',
      columns: [],
      expressionOnly: true,
      expressionTokens: ['lower', 'btrim', 'slug'],
      predicateIncludes: ['slug is not null', 'btrim'],
    });
    assert.equal(invalidRes.verdict, 'DIVERGENT');

    const unmatchedTokenRes = classifyIndexAgainstSpec(
      { ...baseIdx, indisvalid: true, expressions: 'lower(slug)' },
      {
        name: 'uq_resale_listings_slug_not_null',
        table: 'resale_listings',
        unique: true,
        method: 'btree',
        columns: [],
        expressionOnly: true,
        expressionTokens: ['lower', 'btrim', 'slug'],
      }
    );
    assert.equal(unmatchedTokenRes.verdict, 'NOT_VERIFIABLE');

    const nonExprInvalid = classifyIndexAgainstSpec(
      {
        ...baseIdx,
        index_name: 'idx_media_assets_customer',
        table_name: 'media_assets',
        indisunique: false,
        indisvalid: false,
        indisready: false,
        indislive: false,
        predicate: null,
        expressions: null,
        columns: [{ ord: 1, column_name: 'customer_id', is_desc: false, nulls_first: false, is_included: false }],
      },
      {
        name: 'idx_media_assets_customer',
        table: 'media_assets',
        unique: false,
        method: 'btree',
        columns: [{ name: 'customer_id' }],
      }
    );
    assert.equal(nonExprInvalid.verdict, 'DIVERGENT');

    const emptyExprRes = classifyIndexAgainstSpec(
      { ...baseIdx, indisvalid: true, expressions: '', indexdef: '' },
      {
        name: 'uq_resale_listings_slug_not_null',
        table: 'resale_listings',
        unique: true,
        method: 'btree',
        columns: [],
        expressionOnly: true,
        expressionTokens: ['lower', 'btrim', 'slug'],
      }
    );
    assert.equal(emptyExprRes.verdict, 'NOT_VERIFIABLE');
  });

  await test('27. Phase 3.23: classifyColumnAgainstSpec detects identity/generated/collation drift and function checks signatureArgs & searchPath', () => {
    const colDiv = classifyColumnAgainstSpec(
      {
        table_name: 'property_submissions',
        column_name: 'version',
        ordinal_position: 1,
        data_type: 'integer',
        udt_name: 'int4',
        character_maximum_length: null,
        numeric_precision: 32,
        numeric_scale: 0,
        is_nullable: 'NO',
        column_default: '1',
        is_identity: 'YES',
        identity_generation: 'ALWAYS',
        is_generated: 'ALWAYS',
        collation_name: 'C',
      },
      {
        name: 'version',
        type: 'integer',
        nullable: false,
        defaultExpr: '1',
        identity: false,
        generated: false,
        collation: null,
      }
    );
    assert.equal(colDiv.verdict, 'DIVERGENT');
    assert.ok(colDiv.differences.some((d) => d.includes('Identity')));
    assert.ok(colDiv.differences.some((d) => d.includes('Generated')));
    assert.ok(colDiv.differences.some((d) => d.includes('Collation')));

    const fnDiv = classifyFunctionAgainstSpec(
      {
        proname: 'prevent_modification',
        signature: 'prevent_modification(text)',
        return_type: 'trigger',
        volatility: 'v',
        security_definer: false,
        config: ['search_path=pg_temp'],
        definition: "CREATE FUNCTION prevent_modification() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'append-only %', TG_TABLE_NAME; END $$ LANGUAGE plpgsql",
      },
      {
        name: 'prevent_modification',
        signatureArgs: '',
        returnType: 'trigger',
        volatility: 'VOLATILE',
        securityDefiner: false,
        expectedSearchPath: null,
        expectedBodyTokens: ['append-only', 'tg_table_name'],
      }
    );
    assert.equal(fnDiv.verdict, 'DIVERGENT');
  });

  await test('28. Phase 3.23: classifyTriggerAgainstSpec returns NOT_VERIFIABLE when pg_get_triggerdef is empty or unmatched', () => {
    const emptyDef = classifyTriggerAgainstSpec(
      {
        table_name: 'partner_attestations',
        trigger_name: 'trg_partner_attestations_immutable',
        tgenabled: 'O',
        tgtype: 27,
        function_name: 'prevent_modification',
        definition: '',
      },
      {
        name: 'trg_partner_attestations_immutable',
        table: 'partner_attestations',
        timing: 'BEFORE',
        level: 'ROW',
        events: ['UPDATE', 'DELETE'],
        functionName: 'prevent_modification',
      }
    );
    assert.equal(emptyDef.verdict, 'NOT_VERIFIABLE');
  });

  await test('29. Phase 3.23: classifyRlsAndPoliciesAgainstSpec & rlsSummary inspect RLS flags, policies, and table grants', async () => {
    const rlsMatch = classifyRlsAndPoliciesAgainstSpec({
      tableName: 'customers',
      tableRow: { tablename: 'customers', rowsecurity: true, forcerowsecurity: false },
      policies: [{ tablename: 'customers', policyname: 'customers_self_read', permissive: 'PERMISSIVE', cmd: 'SELECT' }],
      expectedRlsEnabled: true,
      expectedRlsForced: false,
      expectedPolicyCount: 1,
    });
    assert.equal(rlsMatch.verdict, 'EXACT_MATCH');

    const rlsDrift = classifyRlsAndPoliciesAgainstSpec({
      tableName: 'customers',
      tableRow: { tablename: 'customers', rowsecurity: false, forcerowsecurity: false },
      policies: [],
      expectedRlsEnabled: true,
      expectedPolicyCount: 1,
    });
    assert.equal(rlsDrift.verdict, 'DIVERGENT');

    const { client } = createMockReconciliationClient(migrations);
    const report = await runReadOnlyMigrationReconciliation({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });
    const custRls = report.specialInvestigations.migration0012.rlsSummary.find(
      (r) => r.tableName === 'customers'
    );
    assert.ok(custRls);
    assert.equal(custRls?.policyCount, 1);
    assert.ok(custRls?.grants.includes('neondb_owner:SELECT'));
  });

  console.log(`\n=== RECONCILIATION TEST SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal reconciliation test error:', err);
  process.exit(1);
});
