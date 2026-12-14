#!/usr/bin/env tsx
/**
 * Great Homes V2 — Phase 3.18 Migration Diagnostic Security, RBAC, Isolation & Contract Tests
 *
 * Strictly offline using deterministic mock PostgreSQL clients and injected handlers.
 * ZERO live network sockets, ZERO real database connections, ZERO database writes.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadAndValidateJournal } from './lib/migration-safety';
import {
  ASCON_ADVIKA_CONFIG_ID,
  ASCON_ADVIKA_PROJECT_ID,
  DiagnosticTargetBlockedError,
  formatDiagnosticReportText,
  runLiveMigrationDiagnostic,
  verifyPreviewDiagnosticTarget,
  type DiagnosticQueryableClient,
} from '../src/domain/system/migrationDiagnosticService';
import {
  createMigrationDiagnosticGetHandler,
  createMigrationDiagnosticMethodNotAllowedHandler,
} from '../src/domain/system/migrationDiagnosticHandler';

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

interface MockDiagnosticOptions {
  asconBedroomCount?: string | null;
  include0013Index?: boolean;
  idx0013Order?: Array<{ ord: number; column_name: string; is_desc: boolean }>;
  idx0013Valid?: boolean;
  evidentiaryFks?: Array<{
    table_name: string;
    constraint_name: string;
    confdeltype: string;
    definition: string;
  }>;
  throwOnQueryMatch?: RegExp;
  invalidBhkCount?: number;
}

function createMockDiagnosticClient(
  migrations: ReturnType<typeof loadAndValidateJournal>,
  opts: MockDiagnosticOptions = {}
) {
  const executedSql: string[] = [];
  const ledgerRows = migrations.slice(0, 8).map((m, i) => ({
    id: i + 1,
    hash: m.hash,
    created_at: m.when,
  }));

  const defaultEvidentiaryFks = [
    {
      table_name: 'customer_partner_profiles',
      constraint_name: 'customer_partner_profiles_customer_id_customers_id_fk',
      confdeltype: 'r',
      definition: 'FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT',
    },
    {
      table_name: 'customer_partner_audit_history',
      constraint_name: 'customer_partner_audit_history_customer_id_customers_id_fk',
      confdeltype: 'r',
      definition: 'FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT',
    },
    {
      table_name: 'property_submissions',
      constraint_name: 'property_submissions_submitter_customer_id_customers_id_fk',
      confdeltype: 'r',
      definition: 'FOREIGN KEY (submitter_customer_id) REFERENCES customers(id) ON DELETE RESTRICT',
    },
    {
      table_name: 'property_submission_reviews',
      constraint_name: 'property_submission_reviews_submission_id_property_submissions_id_fk',
      confdeltype: 'r',
      definition: 'FOREIGN KEY (submission_id) REFERENCES property_submissions(id) ON DELETE RESTRICT',
    },
    {
      table_name: 'partner_attestations',
      constraint_name: 'fk_partner_attestation_ownership',
      confdeltype: 'r',
      definition: 'FOREIGN KEY (partner_profile_id) REFERENCES customer_partner_profiles(id) ON DELETE RESTRICT',
    },
  ];

  const fks = opts.evidentiaryFks ?? defaultEvidentiaryFks;
  const include0013 = opts.include0013Index ?? false;
  const idx0013Order = opts.idx0013Order ?? [
    { ord: 1, column_name: 'submitter_customer_id', is_desc: false },
    { ord: 2, column_name: 'submission_status', is_desc: false },
    { ord: 3, column_name: 'updated_at', is_desc: true },
  ];

  const tables = [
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
    'media_assets',
    'rate_limit_buckets',
  ];

  const client: DiagnosticQueryableClient = {
    release() {
      // No-op in mock
    },
    async query<T = Record<string, unknown>>(text: string) {
      const normalized = text.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);

      if (opts.throwOnQueryMatch && opts.throwOnQueryMatch.test(normalized)) {
        throw new Error(
          'connection error to postgresql://user:superSecret999@ep-secret-node.neon.tech/greathomes-production'
        );
      }

      if (normalized === 'SHOW transaction_read_only') {
        return { rows: [{ transaction_read_only: 'on' }] as T[] };
      }

      if (normalized.includes('AS database_name') && normalized.includes('AS postgres_version')) {
        return {
          rows: [
            {
              database_name: 'greathomes-production',
              postgres_version: 'PostgreSQL 17.2 on x86_64-pc-linux-gnu',
              server_timestamp: '2026-11-28T10:00:00Z',
            },
          ] as T[],
        };
      }

      if (normalized.startsWith('SELECT current_database() AS db_name')) {
        return {
          rows: [
            {
              db_name: 'greathomes-production',
              db_user: 'neondb_owner',
              pg_version: 'PostgreSQL 17.2',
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

      if (normalized.includes('FROM pg_tables WHERE schemaname')) {
        return { rows: tables.map((tablename) => ({ tablename })) as T[] };
      }

      if (normalized.includes('FROM information_schema.columns') && normalized.includes("column_name = 'typology'")) {
        return { rows: [] as T[] };
      }

      if (normalized.includes('FROM information_schema.columns') && normalized.includes('table_name IN')) {
        return {
          rows: [
            {
              table_name: 'customer_otp_challenges',
              column_name: 'purpose',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'NO',
            },
            {
              table_name: 'customer_otp_challenges',
              column_name: 'target_phone',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'YES',
            },
            {
              table_name: 'media_assets',
              column_name: 'customer_id',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'YES',
            },
            {
              table_name: 'enquiries',
              column_name: 'idempotency_key',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'YES',
            },
            {
              table_name: 'resale_listings',
              column_name: 'plot_area',
              data_type: 'numeric',
              numeric_precision: 12,
              numeric_scale: 2,
              is_nullable: 'YES',
            },
            {
              table_name: 'rental_listings',
              column_name: 'plot_area',
              data_type: 'numeric',
              numeric_precision: 12,
              numeric_scale: 2,
              is_nullable: 'YES',
            },
            {
              table_name: 'property_submissions',
              column_name: 'submitter_customer_id',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'NO',
            },
            {
              table_name: 'property_submissions',
              column_name: 'submission_status',
              data_type: 'text',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'NO',
            },
            {
              table_name: 'property_submissions',
              column_name: 'updated_at',
              data_type: 'timestamp with time zone',
              numeric_precision: null,
              numeric_scale: null,
              is_nullable: 'NO',
            },
            {
              table_name: 'project_configurations',
              column_name: 'bedroom_count',
              data_type: 'integer',
              numeric_precision: 32,
              numeric_scale: 0,
              is_nullable: 'YES',
            },
          ] as T[],
        };
      }

      if (normalized.includes("cls.relname = 'media_assets'") && normalized.includes("c.contype = 'f'")) {
        return {
          rows: [
            {
              conname: 'media_assets_customer_id_customers_id_fk',
              confdeltype: 'n',
              definition: 'FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL',
            },
          ] as T[],
        };
      }

      if (normalized.includes('AS table_name') && normalized.includes('AS constraint_name')) {
        return { rows: fks as T[] };
      }

      if (normalized.includes('FROM pg_constraint c') && normalized.includes("c.contype = 'f'")) {
        return {
          rows: fks
            .filter((f) => f.confdeltype === 'r')
            .map((f) => ({
              conname: f.constraint_name,
              relname: f.table_name,
              confdeltype: f.confdeltype,
            })) as T[],
        };
      }

      if (normalized.includes('AS trigger_name')) {
        return {
          rows: [
            { table_name: 'partner_attestations', trigger_name: 'trg_partner_attestations_immutable', tgenabled: 'O' },
            { table_name: 'property_submission_reviews', trigger_name: 'trg_property_submission_reviews_immutable', tgenabled: 'O' },
            { table_name: 'customer_partner_audit_history', trigger_name: 'trg_customer_partner_audit_immutable', tgenabled: 'O' },
          ] as T[],
        };
      }

      if (normalized.includes('FROM pg_trigger')) {
        return {
          rows: [
            { tgname: 'trg_partner_attestations_immutable', relname: 'partner_attestations' },
            { tgname: 'trg_property_submission_reviews_immutable', relname: 'property_submission_reviews' },
            { tgname: 'trg_customer_partner_audit_immutable', relname: 'customer_partner_audit_history' },
          ] as T[],
        };
      }

      if (normalized.includes('FROM pg_proc')) {
        return { rows: [{ proname: 'prevent_modification' }] as T[] };
      }

      if (normalized.includes('FROM pg_extension')) {
        return { rows: [{ extname: 'postgis', extversion: '3.5.0' }] as T[] };
      }

      if (normalized.includes('FROM pg_indexes pi')) {
        const rows = [
          { indexname: 'idx_customers_canonical_phone_unique', indexdef: 'CREATE UNIQUE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'idx_media_assets_customer', indexdef: 'CREATE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'idx_media_assets_entity_sort', indexdef: 'CREATE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'uq_enquiries_idempotency_key', indexdef: 'CREATE UNIQUE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'idx_rate_limit_buckets_expires_at', indexdef: 'CREATE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'uq_site_visits_active_enquiry_slot', indexdef: 'CREATE UNIQUE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'uq_resale_listings_slug_not_null', indexdef: 'CREATE UNIQUE INDEX ...', indisvalid: true, indisready: true },
          { indexname: 'uq_rental_listings_slug_not_null', indexdef: 'CREATE UNIQUE INDEX ...', indisvalid: true, indisready: true },
        ];
        if (include0013) {
          rows.push({
            indexname: 'idx_property_submissions_customer_status_updated',
            indexdef:
              'CREATE INDEX idx_property_submissions_customer_status_updated ON public.property_submissions USING btree (submitter_customer_id, submission_status, updated_at DESC)',
            indisvalid: opts.idx0013Valid ?? true,
            indisready: opts.idx0013Valid ?? true,
          });
        }
        return { rows: rows as T[] };
      }

      if (normalized.includes('FROM pg_indexes')) {
        const names = [
          'idx_customers_canonical_phone_unique',
          'idx_media_assets_customer',
          'idx_media_assets_entity_sort',
          'uq_enquiries_idempotency_key',
          'idx_rate_limit_buckets_expires_at',
          'uq_site_visits_active_enquiry_slot',
          'uq_resale_listings_slug_not_null',
          'uq_rental_listings_slug_not_null',
        ];
        if (include0013) names.push('idx_property_submissions_customer_status_updated');
        return { rows: names.map((indexname) => ({ indexname })) as T[] };
      }

      if (normalized.includes('unnest(ix.indkey, ix.indoption)')) {
        return { rows: (include0013 ? idx0013Order : []) as T[] };
      }

      if (normalized.includes('AS invalid_bhk')) {
        const invalid = opts.invalidBhkCount ?? 0;
        return {
          rows: [
            {
              total_configs: 141,
              null_bhk: 1,
              negative_bhk: 0,
              zero_bhk: 0,
              integer_bhk: 140 - invalid,
              fractional_half_step_bhk: 0,
              invalid_bhk: invalid,
            },
          ] as T[],
        };
      }

      if (normalized.includes('AS invalid_bedroom_configs')) {
        return {
          rows: [
            {
              total_configs: 141,
              null_bedroom_configs: 1,
              invalid_bedroom_configs: opts.invalidBhkCount ?? 0,
              min_bedroom: '2',
              max_bedroom: '5',
            },
          ] as T[],
        };
      }

      if (normalized.includes('WHERE p.id = $1::uuid AND pc.id = $2::uuid')) {
        const bedroom = opts.asconBedroomCount === undefined ? null : opts.asconBedroomCount;
        return {
          rows: [
            {
              project_id: ASCON_ADVIKA_PROJECT_ID,
              project_name: 'Ascon Advika',
              config_id: ASCON_ADVIKA_CONFIG_ID,
              config_name: '3 BHK - 1430',
              bedroom_count: bedroom,
              typology: null,
            },
          ] as T[],
        };
      }

      if (normalized.includes('WHERE pc.bedroom_count IS NULL')) {
        return {
          rows: [
            {
              config_id: ASCON_ADVIKA_CONFIG_ID,
              config_name: '3 BHK - 1430',
              project_id: ASCON_ADVIKA_PROJECT_ID,
              project_name: 'Ascon Advika',
              property_type: 'APARTMENT',
            },
          ] as T[],
        };
      }

      if (normalized.includes('GROUP BY p.property_type::text')) {
        return {
          rows: [
            { property_type: 'APARTMENT', config_count: 132 },
            { property_type: 'VILLA', config_count: 9 },
          ] as T[],
        };
      }

      if (normalized.includes('GROUP BY p.lifecycle_status, p.property_type')) {
        return {
          rows: [
            { lifecycle_status: 'PUBLISHED', property_type: 'APARTMENT', config_count: 132 },
            { lifecycle_status: 'PUBLISHED', property_type: 'VILLA', config_count: 9 },
          ] as T[],
        };
      }

      if (normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: 0 }] as T[] };
      }

      if (normalized.includes('AS orphan_count')) {
        return { rows: [{ orphan_count: 0 }] as T[] };
      }

      return { rows: [] as T[] };
    },
  };

  return { client, executedSql };
}

async function main() {
  console.log('\n=== PHASE 3.18 MIGRATION DIAGNOSTIC TEST SUITE ===\n');

  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const migrations = loadAndValidateJournal(drizzleDir);

  await test('Target safety blocks Production runtime, Production compute host, non-AI Studio, and missing PREVIEW_DATABASE_URL without DATABASE_URL fallback', () => {
    const prodRuntime = verifyPreviewDiagnosticTarget({
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      DATABASE_URL: PROD_URL,
      PREVIEW_DATABASE_URL: PREVIEW_URL,
    });
    assert.equal(prodRuntime.allowed, false);
    assert.equal(prodRuntime.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');

    const prodHost = verifyPreviewDiagnosticTarget({
      K_SERVICE: 'ais-dev-625b6c99',
      PREVIEW_DATABASE_URL: PROD_URL,
    });
    assert.equal(prodHost.allowed, false);
    assert.equal(prodHost.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');

    const nonAiStudio = verifyPreviewDiagnosticTarget({
      NODE_ENV: 'development',
      PREVIEW_DATABASE_URL: PREVIEW_URL,
    });
    assert.equal(nonAiStudio.allowed, false);
    assert.equal(nonAiStudio.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');

    const missingPreviewUrl = verifyPreviewDiagnosticTarget({
      K_SERVICE: 'ais-dev-625b6c99',
      DATABASE_URL: PROD_URL,
    });
    assert.equal(missingPreviewUrl.allowed, false);
    assert.equal(missingPreviewUrl.code, 'DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET');

    const verifiedPreview = verifyPreviewDiagnosticTarget(AI_STUDIO_PREVIEW_ENV);
    assert.equal(verifiedPreview.allowed, true);
    assert.equal(verifiedPreview.envSource, 'PREVIEW_DATABASE_URL');
    assert.equal(verifiedPreview.targetClassification?.classification, 'VERIFIED_PREVIEW');
  });

  await test('Diagnostic executes strictly inside BEGIN TRANSACTION READ ONLY -> SHOW transaction_read_only -> ROLLBACK and preserves Ascon Advika NULL', async () => {
    const { client, executedSql } = createMockDiagnosticClient(migrations);

    const report = await runLiveMigrationDiagnostic({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
      actor: { staffId: 'staff-super', role: 'SUPER_ADMIN' },
      securityContext: { authenticationVerified: true, superAdminVerified: true },
    });

    assert.equal(report.summary.targetVerification, 'VERIFIED_PREVIEW');
    assert.equal(report.summary.databaseConnectionStatus, 'CONNECTED_READ_ONLY');
    assert.equal(report.targetIdentity.databaseName, 'greathomes-production');
    assert.equal(report.migrationLedger.recordedCount, 8);
    const rawJournal = JSON.parse(
      fs.readFileSync(path.join(drizzleDir, 'meta', '_journal.json'), 'utf8')
    ) as { entries?: unknown[] };
    const expectedJournalCount = Array.isArray(rawJournal.entries) ? rawJournal.entries.length : 0;
    assert.equal(report.migrationLedger.journalCount, migrations.length);
    assert.equal(migrations.length, expectedJournalCount);
    assert.ok(migrations.length >= 26, `Expected >=26 journal entries, got ${migrations.length}`);
    assert.equal(report.migration0013IndexDetail.exists, false);
    assert.equal(report.dataIntegrity.invalidBhk, 0);
    assert.equal(report.dataIntegrity.nullBhk, 1);
    assert.equal(report.dataIntegrity.exceptionRecords[0]?.preservedAsNull, true);
    assert.equal(report.dataIntegrity.exceptionRecords[0]?.expectedTreatment, 'RETAIN_NULL_BEDROOM_COUNT');
    assert.equal(report.securityAudit.readOnlyTransactionVerified, true);
    assert.equal(report.securityAudit.rollbackVerified, true);
    assert.equal(report.verdict, 'READY_WITH_BLOCKERS');

    assert.equal(executedSql[0], 'BEGIN TRANSACTION READ ONLY');
    assert.ok(executedSql.includes('SHOW transaction_read_only'));
    assert.equal(executedSql[executedSql.length - 1], 'ROLLBACK');
    const writeSql = executedSql.filter((s) =>
      /^(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|LOCK)\b/i.test(s)
    );
    assert.equal(writeSql.length, 0);

    const text = formatDiagnosticReportText(report);
    assert.ok(text.includes('Ascon Advika'));
    assert.ok(!text.includes('previewSecretPass987'));
    assert.ok(!text.includes('ep-billowing-sound'));
  });

  await test('Always executes ROLLBACK in finally block when a diagnostic SQL query throws', async () => {
    const { client, executedSql } = createMockDiagnosticClient(migrations, {
      throwOnQueryMatch: /AS invalid_bhk/i,
    });

    await assert.rejects(
      () =>
        runLiveMigrationDiagnostic({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
      /connection error/
    );

    assert.ok(executedSql.includes('BEGIN TRANSACTION READ ONLY'));
    assert.ok(executedSql.includes('ROLLBACK'));
  });

  await test('Flags 0012 non-RESTRICT FK on existing table as CRITICAL (BLOCKED) and checks 0013 exact column order + ASC/ASC/DESC', async () => {
    const { client } = createMockDiagnosticClient(migrations, {
      include0013Index: true,
      evidentiaryFks: [
        {
          table_name: 'property_submissions',
          constraint_name: 'property_submissions_submitter_customer_id_customers_id_fk',
          confdeltype: 'c', // CASCADE instead of RESTRICT
          definition: 'FOREIGN KEY (submitter_customer_id) REFERENCES customers(id) ON DELETE CASCADE',
        },
      ],
    });

    const report = await runLiveMigrationDiagnostic({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(report.verdict, 'BLOCKED');
    assert.ok(
      report.riskMatrix.some(
        (r) => r.severity === 'CRITICAL' && r.code === 'EVIDENTIARY_FK_NOT_RESTRICT'
      )
    );
    assert.equal(report.migration0013IndexDetail.exists, true);
    assert.equal(report.migration0013IndexDetail.exactColumnOrderMatch, true);
    assert.equal(report.migration0013IndexDetail.exactSortDirectionMatch, true);
  });

  await test('API GET handler fails closed: 401 unauthenticated, 503 auth unavailable, 403 for ADMIN/SALES/ANALYST', async () => {
    const req = new Request('http://127.0.0.1:3000/api/admin/system/migration-diagnostic');

    const unauthHandler = createMigrationDiagnosticGetHandler({
      verifyStaff: async () => ({
        authorized: false,
        authenticated: false,
        statusCode: 401,
        error: 'Authentication required.',
      }),
    });
    const r401 = await unauthHandler(req);
    assert.equal(r401.status, 401);
    assert.equal(r401.headers.get('cache-control'), 'no-store, max-age=0');

    const authDownHandler = createMigrationDiagnosticGetHandler({
      verifyStaff: async () => ({
        authorized: false,
        authenticated: false,
        statusCode: 503,
        error: 'Staff authentication is temporarily unavailable.',
      }),
    });
    const r503 = await authDownHandler(req);
    assert.equal(r503.status, 503);

    for (const nonSuperRole of ['ADMIN', 'SALES', 'ANALYST'] as const) {
      const roleHandler = createMigrationDiagnosticGetHandler({
        verifyStaff: async () => ({
          authorized: true,
          authenticated: true,
          role: nonSuperRole,
          staff: { id: 'staff-1', role: nonSuperRole, enabled: true },
        }),
      });
      const r403 = await roleHandler(req);
      assert.equal(r403.status, 403, `Expected 403 for role ${nonSuperRole}`);
      const body = (await r403.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'FORBIDDEN');
    }
  });

  await test('API handler rejects query parameters (400), rejects POST/PUT/PATCH/DELETE (405), and redacts DB URIs/hostnames on failure', async () => {
    const superAuth = async () => ({
      authorized: true,
      authenticated: true,
      role: 'SUPER_ADMIN' as const,
      staff: { id: 'super-1', role: 'SUPER_ADMIN' as const, enabled: true },
    });

    const queryRejectHandler = createMigrationDiagnosticGetHandler({ verifyStaff: superAuth });
    const badQueryRes = await queryRejectHandler(
      new Request('http://127.0.0.1:3000/api/admin/system/migration-diagnostic?sql=SELECT+1')
    );
    assert.equal(badQueryRes.status, 400);

    const blockedTargetHandler = createMigrationDiagnosticGetHandler({
      verifyStaff: superAuth,
      runDiagnostic: async () => {
        throw new DiagnosticTargetBlockedError(
          'Blocked target postgresql://user:pass@ep-royal-smoke-b3uti4fv.neon.tech/greathomes-production',
          403
        );
      },
    });
    const blockedRes = await blockedTargetHandler(
      new Request('http://127.0.0.1:3000/api/admin/system/migration-diagnostic')
    );
    assert.equal(blockedRes.status, 403);
    const blockedText = await blockedRes.text();
    assert.ok(blockedText.includes('DIAGNOSTIC_BLOCKED_UNVERIFIED_TARGET'));
    assert.ok(!blockedText.includes('pass'));
    assert.ok(!blockedText.includes('ep-royal-smoke-b3uti4fv'));

    const methodHandler = createMigrationDiagnosticMethodNotAllowedHandler();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const mRes = await methodHandler(
        new Request('http://127.0.0.1:3000/api/admin/system/migration-diagnostic', { method })
      );
      assert.equal(mRes.status, 405);
      assert.equal(mRes.headers.get('allow'), 'GET');
    }
  });

  await test('API handler succeeds for SUPER_ADMIN and exposes zero secrets or hostnames in JSON response', async () => {
    const { client } = createMockDiagnosticClient(migrations);
    const okHandler = createMigrationDiagnosticGetHandler({
      verifyStaff: async () => ({
        authorized: true,
        authenticated: true,
        role: 'SUPER_ADMIN',
        staff: { id: 'super-1', role: 'SUPER_ADMIN', enabled: true },
      }),
      runDiagnostic: (opts) =>
        runLiveMigrationDiagnostic({
          ...opts,
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
    });

    const res = await okHandler(
      new Request('http://127.0.0.1:3000/api/admin/system/migration-diagnostic')
    );
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes('previewSecretPass987'));
    assert.ok(!raw.includes('prodSecretPass123'));
    assert.ok(!raw.includes('ep-billowing-sound'));
    assert.ok(!raw.includes('ep-royal-smoke'));
    const parsed = JSON.parse(raw) as { success: boolean; readOnly: boolean; report: { verdict: string } };
    assert.equal(parsed.success, true);
    assert.equal(parsed.readOnly, true);
    assert.equal(parsed.report.verdict, 'READY_WITH_BLOCKERS');
  });

  console.log(`\n=== DIAGNOSTIC TEST SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal diagnostic test error:', err);
  process.exit(1);
});
