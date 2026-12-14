#!/usr/bin/env tsx
/**
 * Great Homes V2 — Comprehensive Migration Safety, Runner, Reconciliation & Typology Tests
 *
 * Uses strictly offline deterministic fake query clients and temp directories.
 * ZERO network connections, ZERO PostgreSQL sockets, ZERO writes to any database.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeMigrationSql,
  loadAndValidateJournal,
  reconcileLedgerWithJournal,
  resolveAndClassifyMigrationTarget,
  runReadOnlyPreflightReport,
  selectMigrationsForExecution,
  type MigrationLedgerRow,
} from './lib/migration-safety';
import { formatPreflightReportText } from './migration-preflight';
import { runMigrations, type MigrationClient } from './run-migrations';
import {
  isValidHalfBedroomIncrement,
  normalizeBhk,
  parseBhkQueryParamStrict,
  resolveConfigurationTypology,
  validateBhk,
} from '../src/domain/projects/typology';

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
const PROD_DIRECT_URL =
  'postgresql://neondb_owner:prodSecretPass123@ep-royal-smoke-b3uti4fv.c-4.ap-southeast-1.aws.neon.tech/greathomes-production';

interface MockDbState {
  dbName?: string;
  dbUser?: string;
  advisoryLockGranted?: boolean;
  trackingTableExists?: boolean;
  ledgerRows?: MigrationLedgerRow[];
  existingTables?: string[];
  existingColumns?: Array<{
    table_name: string;
    column_name: string;
    data_type: string;
    numeric_precision: number | null;
    numeric_scale: number | null;
    is_nullable: string;
  }>;
  restrictedFks?: Array<{ conname: string; relname: string; confdeltype: string }>;
  triggers?: Array<{ tgname: string; relname: string }>;
  procs?: string[];
  extensions?: string[];
  indexes?: string[];
  configChecks?: string[];
  bhkStats?: {
    total_configs: number;
    null_bedroom_configs: number;
    invalid_bedroom_configs: number;
    min_bedroom: string | null;
    max_bedroom: string | null;
  };
  nullBedroomSamples?: Array<{
    config_id: string;
    config_name: string;
    project_id: string;
    project_name: string;
    property_type: string;
  }>;
  propertyTypeDist?: Array<{ property_type: string; config_count: number }>;
  failOnSqlMatch?: RegExp;
}

function createMockMigrationClient(state: MockDbState) {
  const executedSql: string[] = [];

  const client: MigrationClient = {
    async connect() {
      // No-op in memory
    },
    async end() {
      // No-op in memory
    },
    async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
      const normalized = text.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);

      if (state.failOnSqlMatch && state.failOnSqlMatch.test(normalized)) {
        throw new Error(`Simulated SQL failure matching ${state.failOnSqlMatch}`);
      }

      if (normalized.startsWith('SELECT current_database() AS db_name')) {
        return {
          rows: [
            {
              db_name: state.dbName ?? 'greathomes-production',
              db_user: state.dbUser ?? 'neondb_owner',
              pg_version: 'PostgreSQL 17.2 (Neon Mock)',
            },
          ] as T[],
        };
      }

      if (normalized.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: state.advisoryLockGranted ?? true }] as T[] };
      }

      if (normalized.startsWith('SELECT pg_advisory_unlock')) {
        return { rows: [{ pg_advisory_unlock: true }] as T[] };
      }

      if (normalized.startsWith("SELECT to_regclass('drizzle.__drizzle_migrations')")) {
        return {
          rows: [
            { reg: (state.trackingTableExists ?? true) ? 'drizzle.__drizzle_migrations' : null },
          ] as T[],
        };
      }

      if (normalized.includes('FROM "drizzle"."__drizzle_migrations"')) {
        return { rows: [...(state.ledgerRows ?? [])] as T[] };
      }

      if (normalized.startsWith('INSERT INTO "drizzle"."__drizzle_migrations"')) {
        const rows = state.ledgerRows ?? [];
        rows.push({
          id: rows.length + 1,
          hash: String(values?.[0] ?? ''),
          created_at: Number(values?.[1] ?? 0),
        });
        state.ledgerRows = rows;
        return { rows: [] as T[], rowCount: 1 };
      }

      if (normalized.includes('FROM pg_tables WHERE schemaname')) {
        const tables = state.existingTables ?? [];
        return { rows: tables.map((tablename) => ({ tablename })) as T[] };
      }

      if (normalized.includes('FROM information_schema.columns') && normalized.includes('table_name IN')) {
        return { rows: (state.existingColumns ?? []) as T[] };
      }

      if (normalized.includes('FROM information_schema.columns') && normalized.includes("column_name = 'typology'")) {
        const hasTyp = (state.existingColumns ?? []).some(
          (c) => c.table_name === 'project_configurations' && c.column_name === 'typology'
        );
        return { rows: (hasTyp ? [{ column_name: 'typology' }] : []) as T[] };
      }

      if (normalized.includes('FROM pg_constraint c') && normalized.includes("c.contype = 'f'")) {
        return { rows: (state.restrictedFks ?? []) as T[] };
      }

      if (normalized.includes('FROM pg_trigger')) {
        return { rows: (state.triggers ?? []) as T[] };
      }

      if (normalized.includes('FROM pg_proc')) {
        return { rows: (state.procs ?? []).map((proname) => ({ proname })) as T[] };
      }

      if (normalized.includes('FROM pg_extension')) {
        return { rows: (state.extensions ?? []).map((extname) => ({ extname })) as T[] };
      }

      if (normalized.includes('FROM pg_indexes')) {
        return { rows: (state.indexes ?? []).map((indexname) => ({ indexname })) as T[] };
      }

      if (normalized.includes('FROM pg_constraint c') && normalized.includes("c.contype = 'c'")) {
        return { rows: (state.configChecks ?? []).map((conname) => ({ conname })) as T[] };
      }

      if (normalized.includes('AS invalid_bedroom_configs')) {
        return {
          rows: [
            state.bhkStats ?? {
              total_configs: 141,
              null_bedroom_configs: 1,
              invalid_bedroom_configs: 0,
              min_bedroom: '2',
              max_bedroom: '5',
            },
          ] as T[],
        };
      }

      if (normalized.includes('WHERE pc.bedroom_count IS NULL')) {
        return { rows: (state.nullBedroomSamples ?? []) as T[] };
      }

      if (normalized.includes('GROUP BY p.property_type::text')) {
        return { rows: (state.propertyTypeDist ?? []) as T[] };
      }

      return { rows: [] as T[] };
    },
  };

  return { client, executedSql };
}

function buildSimulatedTestDbState(migrations: ReturnType<typeof loadAndValidateJournal>): MockDbState {
  // Reflect exact user-confirmed findings on Neon Preview branch `test_DB`:
  // - 8 ledger rows (0000..0007)
  // - property_submissions & immutability BEFORE UPDATE/DELETE triggers exist, trg_prevent_truncate_* missing
  // - 0013 idx_property_submissions_customer_status_updated missing (index_count = 0)
  // - 141 configs, invalid_bhk_records = 0, 1 intentional NULL (Ascon Advika / 3 BHK - 1430)
  const baselineLedger = migrations.slice(0, 8).map((m, i) => ({
    id: i + 1,
    hash: m.hash,
    created_at: m.when,
  }));

  return {
    dbName: 'greathomes-production',
    dbUser: 'neondb_owner',
    trackingTableExists: true,
    ledgerRows: baselineLedger,
    existingTables: [
      'projects',
      'project_configurations',
      'project_considerations',
      'location_market_snapshots',
      'market_events',
      'data_quality_issues',
      'editorial_articles',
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
    ],
    existingColumns: [
      { table_name: 'customer_otp_challenges', column_name: 'purpose', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'NO' },
      { table_name: 'customer_otp_challenges', column_name: 'target_phone', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'YES' },
      { table_name: 'media_assets', column_name: 'customer_id', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'YES' },
      { table_name: 'enquiries', column_name: 'idempotency_key', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'YES' },
      { table_name: 'resale_listings', column_name: 'plot_area', data_type: 'numeric', numeric_precision: 12, numeric_scale: 2, is_nullable: 'YES' },
      { table_name: 'rental_listings', column_name: 'plot_area', data_type: 'numeric', numeric_precision: 12, numeric_scale: 2, is_nullable: 'YES' },
      { table_name: 'property_submissions', column_name: 'submitter_customer_id', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'NO' },
      { table_name: 'property_submissions', column_name: 'submission_status', data_type: 'text', numeric_precision: null, numeric_scale: null, is_nullable: 'NO' },
      { table_name: 'property_submissions', column_name: 'updated_at', data_type: 'timestamp with time zone', numeric_precision: null, numeric_scale: null, is_nullable: 'NO' },
      { table_name: 'project_configurations', column_name: 'bedroom_count', data_type: 'integer', numeric_precision: 32, numeric_scale: 0, is_nullable: 'YES' },
    ],
    restrictedFks: [
      { conname: 'property_submissions_submitter_customer_id_customers_id_fk', relname: 'property_submissions', confdeltype: 'r' },
      { conname: 'property_submission_reviews_submission_id_property_submissions_id_fk', relname: 'property_submission_reviews', confdeltype: 'r' },
      { conname: 'fk_partner_attestation_ownership', relname: 'partner_attestations', confdeltype: 'r' },
      { conname: 'customer_partner_profiles_customer_id_customers_id_fk', relname: 'customer_partner_profiles', confdeltype: 'r' },
      { conname: 'customer_partner_audit_history_customer_id_customers_id_fk', relname: 'customer_partner_audit_history', confdeltype: 'r' },
    ],
    triggers: [
      { tgname: 'trg_partner_attestations_immutable', relname: 'partner_attestations' },
      { tgname: 'trg_property_submission_reviews_immutable', relname: 'property_submission_reviews' },
      { tgname: 'trg_customer_partner_audit_immutable', relname: 'customer_partner_audit_history' },
      // Notice trg_prevent_truncate_* missing in test_DB preflight findings!
    ],
    procs: ['prevent_modification'],
    extensions: ['postgis'],
    indexes: [
      'idx_customers_canonical_phone_unique',
      'idx_media_assets_customer',
      'idx_media_assets_entity_sort',
      'uq_enquiries_idempotency_key',
      'idx_rate_limit_buckets_expires_at',
      'uq_site_visits_active_enquiry_slot',
      'uq_resale_listings_slug_not_null',
      'uq_rental_listings_slug_not_null',
      // 0013 idx_property_submissions_customer_status_updated is intentionally MISSING
      // 0014 idx_project_configurations_typology_bhk is intentionally MISSING
    ],
    configChecks: [],
    bhkStats: {
      total_configs: 141,
      null_bedroom_configs: 1,
      invalid_bedroom_configs: 0,
      min_bedroom: '2',
      max_bedroom: '5',
    },
    nullBedroomSamples: [
      {
        config_id: 'c0972c6f-2cc7-4fa2-b345-33117f5170d6',
        config_name: '3 BHK - 1430',
        project_id: '6dbfeada-95fe-48f2-88fe-e0263543a3a9',
        project_name: 'Ascon Advika',
        property_type: 'APARTMENT',
      },
    ],
    propertyTypeDist: [
      { property_type: 'APARTMENT', config_count: 132 },
      { property_type: 'VILLA', config_count: 9 },
    ],
  };
}

async function main() {
  console.log('\n=== MIGRATION SAFETY, RUNNER & PREFLIGHT TEST SUITE ===\n');

  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const realMigrations = loadAndValidateJournal(drizzleDir);

  // =========================================================================
  // 1. Environment & Target Protection Tests
  // =========================================================================
  console.log('1. Environment Protection & Target Classification Tests');

  await test('Blocks known Production compute host for preview target even if ALLOW_PRODUCTION_MIGRATIONS=true', () => {
    const res = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'APPLY',
      env: {
        PREVIEW_DATABASE_URL: PROD_URL,
        ALLOW_PRODUCTION_MIGRATIONS: 'true',
      },
    });
    assert.equal(res.classification.classification, 'BLOCKED_PRODUCTION_TARGET');
    assert.equal(res.classification.allowedForMode, false);
    assert.ok(res.classification.blockReason?.includes('ep-royal-smoke-b3uti4fv'));
    assert.ok(!res.classification.blockReason?.includes('prodSecretPass123'));
  });

  await test('Accepts verified Preview compute host with current_database()="greathomes-production"', () => {
    const res = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'PREFLIGHT',
      env: {
        PREVIEW_DATABASE_URL: PREVIEW_URL,
        DATABASE_URL: PROD_URL,
      },
      dbMetadata: {
        currentDatabase: 'greathomes-production',
        currentUser: 'neondb_owner',
      },
    });
    assert.equal(res.classification.classification, 'VERIFIED_PREVIEW');
    assert.equal(res.classification.allowedForMode, true);
    assert.equal(res.classification.isKnownProductionComputeHost, false);
    assert.equal(res.classification.matchesDatabaseUrlHost, false);
    assert.ok(res.classification.warnings.some((w) => w.includes('greathomes-production')));
  });

  await test('Fails closed as AMBIGUOUS_TARGET when --target is omitted despite NODE_ENV=development', () => {
    const res = resolveAndClassifyMigrationTarget({
      mode: 'APPLY',
      env: {
        NODE_ENV: 'development',
        PREVIEW_DATABASE_URL: PREVIEW_URL,
      },
      dbMetadata: {
        currentDatabase: 'greathomes-production',
      },
    });
    assert.equal(res.classification.classification, 'AMBIGUOUS_TARGET');
    assert.equal(res.classification.allowedForMode, false);
    assert.ok(res.classification.blockReason?.includes('--target=preview'));
  });

  await test('Blocks preview target when compute endpoint matches DATABASE_URL base host (pooler vs direct)', () => {
    const res = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'APPLY',
      env: {
        PREVIEW_DATABASE_URL: 'postgresql://u:p@ep-shared-compute.c-4.aws.neon.tech/greathomes-production',
        DATABASE_URL: 'postgresql://u:p@ep-shared-compute-pooler.c-4.aws.neon.tech/greathomes-production',
      },
    });
    assert.equal(res.classification.classification, 'BLOCKED_PRODUCTION_TARGET');
    assert.equal(res.classification.allowedForMode, false);
    assert.equal(res.classification.matchesDatabaseUrlHost, true);
  });

  await test('Fails closed when connection URL is missing', () => {
    const res = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'PREFLIGHT',
      env: {},
    });
    assert.equal(res.classification.classification, 'AMBIGUOUS_TARGET');
    assert.equal(res.classification.allowedForMode, false);
    assert.ok(res.classification.blockReason?.includes('PREVIEW_DATABASE_URL'));
  });

  await test('Blocks Production migrations unless ALLOW_PRODUCTION_MIGRATIONS=true and blocks AI Studio runtime unconditionally', () => {
    const blockedFlag = resolveAndClassifyMigrationTarget({
      target: 'production',
      mode: 'APPLY',
      env: { DATABASE_URL: PROD_DIRECT_URL },
    });
    assert.equal(blockedFlag.classification.classification, 'PRODUCTION');
    assert.equal(blockedFlag.classification.allowedForMode, false);

    const blockedAiStudio = resolveAndClassifyMigrationTarget({
      target: 'production',
      mode: 'APPLY',
      env: {
        K_SERVICE: 'ais-pre-625b',
        DATABASE_URL: PROD_DIRECT_URL,
        ALLOW_PRODUCTION_MIGRATIONS: 'true',
      },
      allowProductionMigrations: true,
    });
    assert.equal(blockedAiStudio.classification.allowedForMode, false);
    assert.ok(blockedAiStudio.classification.blockReason?.includes('AI Studio'));
  });

  await test('Rejects Production APPLY without explicit ALLOW_DB_MIGRATIONS=true', async () => {
    const { client } = createMockMigrationClient({});
    await assert.rejects(
      () =>
        runMigrations({
          target: 'production',
          envOverride: { DATABASE_URL: PROD_URL, ALLOW_PRODUCTION_MIGRATIONS: 'true' },
          clientFactory: () => client,
        }),
      /ALLOW_DB_MIGRATIONS="true" is strictly required/
    );
  });

  await test('Rejects Neon -pooler hostnames for Production APPLY and DRY_RUN while allowing direct unpooled host', async () => {
    const blockedPoolerApply = resolveAndClassifyMigrationTarget({
      target: 'production',
      mode: 'APPLY',
      env: {
        DATABASE_URL: PROD_URL,
        ALLOW_PRODUCTION_MIGRATIONS: 'true',
      },
      allowProductionMigrations: true,
    });
    assert.equal(blockedPoolerApply.classification.classification, 'PRODUCTION');
    assert.equal(blockedPoolerApply.classification.allowedForMode, false);
    assert.ok(blockedPoolerApply.classification.blockReason?.includes('-pooler'));
    assert.ok(blockedPoolerApply.classification.blockReason?.includes('direct, unpooled'));

    const blockedPoolerDryRun = resolveAndClassifyMigrationTarget({
      target: 'production',
      mode: 'DRY_RUN',
      env: {
        DATABASE_URL: PROD_URL,
        ALLOW_PRODUCTION_MIGRATIONS: 'true',
      },
      allowProductionMigrations: true,
      allowProductionRead: true,
    });
    assert.equal(blockedPoolerDryRun.classification.allowedForMode, false);
    assert.ok(blockedPoolerDryRun.classification.blockReason?.includes('-pooler'));

    const { client } = createMockMigrationClient({});
    await assert.rejects(
      () =>
        runMigrations({
          target: 'production',
          envOverride: {
            DATABASE_URL: PROD_URL,
            ALLOW_DB_MIGRATIONS: 'true',
            ALLOW_PRODUCTION_MIGRATIONS: 'true',
          },
          allowProductionMigrations: true,
          clientFactory: () => client,
        }),
      /direct, unpooled Neon connection/
    );

    const allowedDirectApply = resolveAndClassifyMigrationTarget({
      target: 'production',
      mode: 'APPLY',
      env: {
        DATABASE_URL: PROD_DIRECT_URL,
        ALLOW_PRODUCTION_MIGRATIONS: 'true',
      },
      allowProductionMigrations: true,
    });
    assert.equal(allowedDirectApply.classification.classification, 'PRODUCTION');
    assert.equal(allowedDirectApply.classification.allowedForMode, true);
  });

  // =========================================================================
  // 2. Migration Integrity & SQL Analysis Tests
  // =========================================================================
  console.log('\n2. Migration Journal Integrity & SQL Policy Tests');

  const expectedLastIdxPadded = String(realMigrations[realMigrations.length - 1].idx).padStart(4, '0');
  await test(`Journal covers all ${realMigrations.length} files (0000..${expectedLastIdxPadded}) with contiguous idx, strictly increasing when, and deterministic SHA-256`, () => {
    const journalPath = path.resolve(process.cwd(), 'drizzle', 'meta', '_journal.json');
    const rawJournal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number; tag: string }> };
    assert.equal(realMigrations.length, rawJournal.entries.length);
    assert.equal(realMigrations.length, 26);
    assert.equal(expectedLastIdxPadded, '0025');
    assert.equal(
      realMigrations[13].hash,
      '67c1df862d5dd7b1f954a976f885cc872490be432d4c663fd83b528996d6568c'
    );
    assert.equal(
      realMigrations[14].hash,
      '2691450fc6ee24d1523fdfd6e99b4d40c3c835fa4031223359ff3fc540d0ef91'
    );
    assert.equal(realMigrations[15].tag, '0015_visitor_location_intelligence');
    assert.ok(realMigrations[realMigrations.length - 1].tag.startsWith(`${expectedLastIdxPadded}_`));
    for (const m of realMigrations) {
      assert.equal(m.hasCrLf, false, `${m.tag} unexpectedly has CRLF`);
      const recomputed = crypto.createHash('sha256').update(m.sql, 'utf8').digest('hex');
      assert.equal(m.hash, recomputed);
    }
  });

  await test('Detects file modification via SHA-256 hash mismatch against recorded ledger', () => {
    const modifiedRows: MigrationLedgerRow[] = realMigrations.slice(0, 8).map((m, i) => ({
      id: i + 1,
      hash: i === 7 ? '0'.repeat(64) : m.hash,
      created_at: m.when,
    }));
    const audit = reconcileLedgerWithJournal(realMigrations, modifiedRows, true);
    assert.equal(audit.checksumMismatches.length, 1);
    assert.equal(audit.checksumMismatches[0].tag, realMigrations[7].tag);
  });

  await test('Detects duplicate timestamps and out-of-order ledger holes cleanly', () => {
    const dupRows: MigrationLedgerRow[] = [
      { id: 1, hash: realMigrations[0].hash, created_at: realMigrations[0].when },
      { id: 2, hash: realMigrations[0].hash, created_at: realMigrations[0].when },
    ];
    const dupAudit = reconcileLedgerWithJournal(realMigrations, dupRows, true);
    assert.deepEqual(dupAudit.duplicateTimestamps, [realMigrations[0].when]);

    const holeRows: MigrationLedgerRow[] = [
      { id: 1, hash: realMigrations[0].hash, created_at: realMigrations[0].when },
      { id: 2, hash: realMigrations[2].hash, created_at: realMigrations[2].when },
    ];
    const holeAudit = reconcileLedgerWithJournal(realMigrations, holeRows, true);
    assert.deepEqual(holeAudit.outOfOrderTags, [realMigrations[2].tag]);
  });

  await test('Detects CONCURRENTLY statements as NON_TRANSACTIONAL and analyzes lock risks accurately', () => {
    const concurrentAnalysis = analyzeMigrationSql(
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_foo ON bar (baz);',
      99
    );
    assert.equal(concurrentAnalysis.requiresNonTransactional, true);
    assert.equal(concurrentAnalysis.hasBlockingIndexBuild, false);

    const m0011Analysis = analyzeMigrationSql(realMigrations[11].sql, 11);
    assert.equal(m0011Analysis.lockRisk, 'HIGH');
    assert.equal(m0011Analysis.hasExplicitTableLock, true);

    const m0014Analysis = analyzeMigrationSql(realMigrations[14].sql, 14);
    assert.equal(m0014Analysis.lockRisk, 'HIGH');
    assert.equal(m0014Analysis.hasColumnTypeAlter, true);

    const m0015Analysis = analyzeMigrationSql(realMigrations[15].sql, 15);
    assert.equal(m0015Analysis.hasColumnTypeAlter, false);
    assert.equal(m0015Analysis.hasExplicitTableLock, false);
    assert.equal(m0015Analysis.requiresNonTransactional, false);
  });

  // =========================================================================
  // 3. Migration Runner & Simulated test_DB Preflight / Plan Tests
  // =========================================================================
  console.log('\n3. Migration Runner, Target Selection & Simulated test_DB Preflight Tests');

  await test('Simulated test_DB preflight classifies VERIFIED_PREVIEW, detects 0012 partial & 0013 missing, and preserves Ascon Advika NULL', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    const { client, executedSql } = createMockMigrationClient(state);

    const res = await runMigrations({
      preflightOnly: true,
      target: 'preview',
      envOverride: { PREVIEW_DATABASE_URL: PREVIEW_URL, DATABASE_URL: PROD_URL },
      clientFactory: () => client,
    });

    assert.equal(res.target.classification, 'VERIFIED_PREVIEW');
    assert.equal(res.applied, 0);
    assert.equal(res.pending.length, realMigrations.length - 8); // 0008..0025 derived from current journal
    assert.ok(res.report);
    assert.equal(res.report.readiness, 'READY_WITH_WARNINGS');
    assert.equal(res.report.phase3Readiness.totalConfigs, 141);
    assert.equal(res.report.phase3Readiness.invalidBedroomConfigs, 0);
    assert.equal(res.report.phase3Readiness.nullBedroomConfigs, 1);
    assert.equal(res.report.phase3Readiness.nullBedroomSamples[0].projectName, 'Ascon Advika');
    assert.equal(
      res.report.phase3Readiness.nullBedroomSamples[0].preservedAction,
      'RETAIN_NULL_BEDROOM_COUNT'
    );

    const recon12 = res.report.reconciliationMatrix.find((r) => r.idx === 12);
    const recon13 = res.report.reconciliationMatrix.find((r) => r.idx === 13);
    assert.equal(recon12?.objectStatus, 'PARTIAL'); // trg_prevent_truncate_* missing while tables exist
    assert.equal(recon13?.objectStatus, 'MISSING');

    const step14 = res.report.plan.find((p) => p.idx === 14);
    assert.equal(step14?.gateStatus, 'BLOCKED');

    // Strictly read-only: ZERO INSERT/UPDATE/DELETE/CREATE/ALTER executed!
    const writeSql = executedSql.filter((s) =>
      /^(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|LOCK)\b/i.test(s)
    );
    assert.equal(writeSql.length, 0, `Preflight executed unexpected write SQL: ${writeSql.join('; ')}`);
    assert.ok(executedSql.includes('BEGIN TRANSACTION READ ONLY'));
    assert.ok(executedSql.includes('ROLLBACK'));

    const formatted = formatPreflightReportText(res.report);
    assert.ok(formatted.includes('Ascon Advika'));
    assert.ok(formatted.includes('VERIFIED_PREVIEW'));
  });

  await test('--dry-run executes zero writes and blocks 0014 when prerequisites or approval are missing', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    const { client, executedSql } = createMockMigrationClient(state);

    // Without --to=0013 or --approve-0014, dry-run catches 0014 gate cleanly
    await assert.rejects(
      () =>
        runMigrations({
          dryRun: true,
          target: 'preview',
          envOverride: { PREVIEW_DATABASE_URL: PREVIEW_URL },
          clientFactory: () => client,
        }),
      /MIGRATION 0014 APPROVAL REQUIRED/
    );

    // With --to=0013, dry-run succeeds cleanly with zero DDL/DML writes
    const dryRes = await runMigrations({
      dryRun: true,
      target: 'preview',
      to: '0013',
      envOverride: { PREVIEW_DATABASE_URL: PREVIEW_URL },
      clientFactory: () => client,
    });
    assert.equal(dryRes.applied, 0);
    assert.deepEqual(dryRes.selected, [
      '0008_customer_phone_change_security',
      '0009_submission_media_assets',
      '0010_pp10b_enquiry_idempotency_and_rate_limits',
      '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
      '0012_post_property_phase1_full_parity',
      '0013_post_property_perf_indexes',
    ]);
    const writeSql = executedSql.filter((s) =>
      /^(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|LOCK)\b/i.test(s)
    );
    assert.equal(writeSql.length, 0);
  });

  await test('Blocks --only=0014 while prerequisites 0008..0013 are unresolved', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    const { client } = createMockMigrationClient(state);

    await assert.rejects(
      () =>
        runMigrations({
          target: 'preview',
          only: '0014',
          approve0014: true,
          envOverride: {
            PREVIEW_DATABASE_URL: PREVIEW_URL,
            ALLOW_DB_MIGRATIONS: 'true',
          },
          clientFactory: () => client,
        }),
      /PREREQUISITE MIGRATIONS UNRESOLVED/
    );
  });

  await test('Single-migration targeting applies only --only=0008 and --to=0010 stops at 0010 without 0014', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    const { client } = createMockMigrationClient(state);

    const onlyRes = await runMigrations({
      target: 'preview',
      only: '0008',
      envOverride: {
        PREVIEW_DATABASE_URL: PREVIEW_URL,
        ALLOW_DB_MIGRATIONS: 'true',
      },
      clientFactory: () => client,
    });
    assert.equal(onlyRes.applied, 1);
    assert.deepEqual(onlyRes.selected, ['0008_customer_phone_change_security']);
    assert.equal(state.ledgerRows?.length, 9);

    const toRes = await runMigrations({
      target: 'preview',
      to: '0010',
      envOverride: {
        PREVIEW_DATABASE_URL: PREVIEW_URL,
        ALLOW_DB_MIGRATIONS: 'true',
      },
      clientFactory: () => client,
    });
    assert.equal(toRes.applied, 2); // 0009 and 0010
    assert.deepEqual(toRes.selected, [
      '0009_submission_media_assets',
      '0010_pp10b_enquiry_idempotency_and_rate_limits',
    ]);
    assert.equal(state.ledgerRows?.length, 11);
  });

  await test('Executes ROLLBACK cleanly on SQL error without recording ledger row and releases advisory lock', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    state.failOnSqlMatch = /idx_customers_canonical_phone_unique/i;
    const { client, executedSql } = createMockMigrationClient(state);

    await assert.rejects(
      () =>
        runMigrations({
          target: 'preview',
          only: '0008',
          envOverride: {
            PREVIEW_DATABASE_URL: PREVIEW_URL,
            ALLOW_DB_MIGRATIONS: 'true',
          },
          clientFactory: () => client,
        }),
      /failed and was rolled back cleanly/
    );
    assert.equal(state.ledgerRows?.length, 8);
    assert.ok(executedSql.includes('ROLLBACK'));
    assert.ok(executedSql.some((s) => s.includes('pg_advisory_unlock')));
  });

  await test('Aborts cleanly when PostgreSQL advisory lock is held by another runner', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    state.advisoryLockGranted = false;
    const { client } = createMockMigrationClient(state);

    await assert.rejects(
      () =>
        runMigrations({
          target: 'preview',
          to: '0013',
          envOverride: {
            PREVIEW_DATABASE_URL: PREVIEW_URL,
            ALLOW_DB_MIGRATIONS: 'true',
          },
          clientFactory: () => client,
        }),
      /advisory lock/
    );
  });

  await test('Executes CONCURRENTLY migrations outside BEGIN/COMMIT and records ledger transactionally afterward', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-conc-test-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
      const sqlContent = 'CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_demo ON demo(id);\n';
      fs.writeFileSync(path.join(tmpDir, '0000_conc.sql'), sqlContent);
      fs.writeFileSync(
        path.join(tmpDir, 'meta', '_journal.json'),
        JSON.stringify({
          version: '7',
          dialect: 'postgresql',
          entries: [{ idx: 0, version: '7', when: 1799000000000, tag: '0000_conc', breakpoints: true }],
        })
      );

      const state: MockDbState = { trackingTableExists: true, ledgerRows: [] };
      const { client, executedSql } = createMockMigrationClient(state);

      await runMigrations({
        target: 'preview',
        drizzleDirOverride: tmpDir,
        envOverride: { PREVIEW_DATABASE_URL: PREVIEW_URL, ALLOW_DB_MIGRATIONS: 'true' },
        clientFactory: () => client,
      });

      const concIdx = executedSql.findIndex((s) => s.includes('CREATE INDEX CONCURRENTLY'));
      const firstBeginIdx = executedSql.findIndex((s) => s === 'BEGIN');
      assert.ok(concIdx >= 0);
      assert.ok(firstBeginIdx > concIdx, 'CONCURRENTLY must run BEFORE BEGIN for ledger insert');
      assert.equal(state.ledgerRows?.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('runReadOnlyPreflightReport detects missing ON DELETE RESTRICT FK when evidentiary tables already exist', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    state.restrictedFks = state.restrictedFks?.filter((f) => f.relname !== 'property_submissions');
    const { client } = createMockMigrationClient(state);

    const targetRes = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'PREFLIGHT',
      env: { PREVIEW_DATABASE_URL: PREVIEW_URL },
      dbMetadata: { currentDatabase: 'greathomes-production' },
    });

    const report = await runReadOnlyPreflightReport({
      client,
      target: targetRes.classification,
      drizzleDir,
      mode: 'PREFLIGHT',
    });

    assert.equal(report.readiness, 'BLOCKED');
    assert.ok(report.blockers.some((b) => b.includes('ON DELETE RESTRICT FKs')));
  });

  // =========================================================================
  // 4. Phase 3 Typology & Ascon Advika Exception Preservation Tests
  // =========================================================================
  console.log('\n4. Phase 3 Typology & Ascon Advika Exception Preservation Tests');

  await test('Supports 0.5 BHK increments, rejects invalid fractions, preserves Studio NULL and Ascon Advika NULL', () => {
    for (const valid of [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5.5, 12.5]) {
      assert.equal(isValidHalfBedroomIncrement(valid), true, `Expected ${valid} valid`);
      assert.equal(normalizeBhk(valid), valid);
      const checked = validateBhk(valid);
      assert.equal(checked.valid, true);
    }

    for (const bad of [0, 0.5, -1, 2.3, 3.7, 100]) {
      assert.equal(isValidHalfBedroomIncrement(bad), false, `Expected ${bad} invalid`);
      const parsed = parseBhkQueryParamStrict(String(bad));
      assert.equal(parsed.status, 'invalid');
      const checked = validateBhk(bad);
      assert.equal(checked.valid, false);
    }

    assert.equal(validateBhk(null).valid, false);
    assert.deepEqual(validateBhk(null, { allowNull: true }), { valid: true, value: null });
    assert.deepEqual(validateBhk(null, { typology: 'STUDIO' }), { valid: true, value: null });
    assert.equal(normalizeBhk(null), null);

    // Ascon Advika exception: parent project is APARTMENT, bedroomCount is NULL, config name is '3 BHK - 1430'.
    // Typology remains APARTMENT (NOT forced to STUDIO) and bedroom_count remains NULL.
    const asconTypology = resolveConfigurationTypology(undefined, 'APARTMENT');
    assert.equal(asconTypology, 'APARTMENT');
    assert.notEqual(asconTypology, 'STUDIO');
  });

  // =========================================================================
  // 5. Production Maintenance Individual & Group Approval Gate Tests (0015..0025)
  // =========================================================================
  console.log('\n5. Production Maintenance Individual & Group Approval Gate Tests');

  const productionMaintenanceIndices = [15, 16, 17, 18, 19, 20, 25];

  for (const idx of productionMaintenanceIndices) {
    const mig = realMigrations.find((m) => m.idx === idx)!;
    await test(`Production migration ${String(idx).padStart(4, '0')} requires maintenance approval`, () => {
      const partialLedger = realMigrations.slice(0, idx).map((m, i) => ({ id: i + 1, hash: m.hash, created_at: m.when }));
      const audit = reconcileLedgerWithJournal(realMigrations, partialLedger, true);
      const blocked = selectMigrationsForExecution(realMigrations, audit, {
        only: mig.tag,
        isProductionTarget: true,
        approve0015: true, approve0016: true, approve0017: true, approve0018: true,
        approve0019: true, approve0020: true, approve0021: true, approve0022: true,
        approve0023: true, approve0024: true, approve0025: true,
        prodMaintApprove0015: idx !== 15,
        prodMaintApprove0016: idx !== 16,
        prodMaintApprove0017: idx !== 17,
        prodMaintApprove0018: idx !== 18,
        prodMaintApprove0019: idx !== 19,
        prodMaintApprove0020: idx !== 20,
        prodMaintApprove0025: idx !== 25,
      });
      assert.match(blocked.blockedReason ?? '', /PRODUCTION MAINTENANCE APPROVAL REQUIRED/);
      const allowed = selectMigrationsForExecution(realMigrations, audit, {
        only: mig.tag,
        isProductionTarget: true,
        approve0015: true, approve0016: true, approve0017: true, approve0018: true,
        approve0019: true, approve0020: true, approve0021: true, approve0022: true,
        approve0023: true, approve0024: true, approve0025: true,
        prodMaintApprove0015: true, prodMaintApprove0016: true, prodMaintApprove0017: true,
        prodMaintApprove0018: true, prodMaintApprove0019: true, prodMaintApprove0020: true,
        prodMaintApprove0025: true,
      });
      assert.equal(allowed.blockedReason, undefined);
      assert.equal(allowed.selected.length, 1);
      assert.equal(allowed.selected[0].idx, idx);
    });
  }

  await test('Preview migration selection does not require Production maintenance approval', () => {
    const idx = 15;
    const mig = realMigrations.find((m) => m.idx === idx)!;
    const partialLedger = realMigrations.slice(0, idx).map((m, i) => ({ id: i + 1, hash: m.hash, created_at: m.when }));
    const audit = reconcileLedgerWithJournal(realMigrations, partialLedger, true);
    const allowed = selectMigrationsForExecution(realMigrations, audit, {
      only: mig.tag, isProductionTarget: false, approve0015: true,
    });
    assert.equal(allowed.blockedReason, undefined);
    assert.equal(allowed.selected.length, 1);
  });

  const maintenanceMigrationIndices = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];

  for (const idx of maintenanceMigrationIndices) {
    const mig = realMigrations.find((m) => m.idx === idx)!;
    await test(`Migration ${String(idx).padStart(4, '0')} (${mig.tag}) independently requires explicit approval`, () => {
      const partialLedger = realMigrations.slice(0, idx).map((m, i) => ({
        id: i + 1,
        hash: m.hash,
        created_at: m.when,
      }));
      const audit = reconcileLedgerWithJournal(realMigrations, partialLedger, true);

      const approvals: Record<string, boolean> = {
        approve0014: true,
        approve0015: true,
        approve0016: true,
        approve0017: true,
        approve0018: true,
        approve0019: true,
        approve0020: true,
        approve0021: true,
        approve0022: true,
        approve0023: true,
        approve0024: true,
        approve0025: true,
      };
      approvals[`approve${String(idx).padStart(4, '0')}`] = false;

      const sel = selectMigrationsForExecution(realMigrations, audit, {
        only: mig.tag,
        ...approvals,
      });
      assert.ok(sel.blockedReason?.includes('APPROVAL REQUIRED'), `Expected approval block for ${mig.tag}`);

      approvals[`approve${String(idx).padStart(4, '0')}`] = true;
      const selApproved = selectMigrationsForExecution(realMigrations, audit, {
        only: mig.tag,
        ...approvals,
      });
      assert.equal(selApproved.blockedReason, undefined);
      assert.equal(selApproved.selected.length, 1);
      assert.equal(selApproved.selected[0].idx, idx);
    });
  }

  await test('Providing all required maintenance approvals succeeds for full pending run up to 0025', () => {
    const baseLedger = realMigrations.slice(0, 14).map((m, i) => ({
      id: i + 1,
      hash: m.hash,
      created_at: m.when,
    }));
    const audit = reconcileLedgerWithJournal(realMigrations, baseLedger, true);

    const selSuccess = selectMigrationsForExecution(realMigrations, audit, {
      to: '0025',
      approve0014: true,
      approve0015: true,
      approve0016: true,
      approve0017: true,
      approve0018: true,
      approve0019: true,
      approve0020: true,
      approve0021: true,
      approve0022: true,
      approve0023: true,
      approve0024: true,
      approve0025: true,
    });
    assert.equal(selSuccess.blockedReason, undefined);
    assert.ok(selSuccess.selected.length > 0);
  });

  await test('Non-APPLY modes (PREFLIGHT / PLAN) do not accidentally require APPLY approval flags', async () => {
    const state = buildSimulatedTestDbState(realMigrations);
    const { client } = createMockMigrationClient(state);

    const targetRes = resolveAndClassifyMigrationTarget({
      target: 'preview',
      mode: 'PREFLIGHT',
      env: { PREVIEW_DATABASE_URL: PREVIEW_URL },
      dbMetadata: { currentDatabase: 'greathomes-production' },
    });

    const report = await runReadOnlyPreflightReport({
      client,
      target: targetRes.classification,
      drizzleDir,
      mode: 'PREFLIGHT',
    });
    assert.equal(report.readiness, 'READY_WITH_WARNINGS');
    const plan0014 = report.plan.find((p) => p.idx === 14);
    assert.equal(plan0014?.gateStatus, 'BLOCKED');
  });

  console.log(`\n=== MIGRATION SYSTEM SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
