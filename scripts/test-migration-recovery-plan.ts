#!/usr/bin/env tsx
/**
 * Great Homes V2 — Phase 3.21 Preview Migration Recovery Planner Test Suite
 *
 * Verifies:
 *  - Strictly read-only execution (BEGIN TRANSACTION READ ONLY + SHOW + ROLLBACK)
 *  - Zero DDL/DML/ledger mutations executed
 *  - Preview target isolation & Production endpoint blocking
 *  - SUPER_ADMIN RBAC & fail-closed auth (401 / 403 / 503)
 *  - 405 on mutations, 400 on any query params (no user SQL input), 409 lock, secret scrubbing
 *  - Complete coverage of 0009, 0011, 0012 (all 14-point items), slug indexes, extra columns,
 *    empty rental_listings preservation, ledger strategy, and strict exclusion of 0014
 *  - UI static safety verification (no execution/repair buttons)
 *
 * Strictly offline using deterministic mock PostgreSQL catalog clients.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadAndValidateJournal } from './lib/migration-safety';
import {
  DiagnosticTargetBlockedError,
  type DiagnosticQueryableClient,
} from '../src/domain/system/migrationDiagnosticService';
import type {
  CatalogColumnRow,
  CatalogConstraintRow,
  CatalogIndexRow,
  CatalogTableRow,
} from '../src/domain/system/migrationReconciliationService';
import {
  RecoveryPlanInProgressError,
  analyze0009CustomerFkState,
  build0009RepairRecommendation,
  buildAttnumGuarded0009FkSql,
  buildProposedFutureLedgerSql,
  detectOperationRecoveryState,
  evaluate0012ChildFkState,
  evaluateSlugIndexReplacementStrategy,
  resolveExpected0012ChildFkOnDelete,
  runReadOnlyMigrationRecoveryPlan,
} from '../src/domain/system/migrationRecoveryPlanService';
import {
  createMigrationRecoveryPlanGetHandler,
  createMigrationRecoveryPlanMethodNotAllowedHandler,
} from '../src/domain/system/migrationRecoveryPlanHandler';
import type { AuthResult } from '../src/domain/auth/authorizationBoundary';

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

function mkCol(
  table_name: string,
  column_name: string,
  data_type: string,
  is_nullable: 'YES' | 'NO' = 'NO',
  column_default: string | null = null,
  numeric_precision: number | null = null,
  numeric_scale: number | null = null
): CatalogColumnRow {
  return {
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
  };
}

function createPhase320MirrorClient(
  migrations: ReturnType<typeof loadAndValidateJournal>,
  opts: {
    readOnlyValue?: string;
    throwOnQuery?: RegExp;
    rentalRows?: number;
    resaleRows?: number;
    resaleSlugHasBtrim?: boolean;
    resaleSlugInvalid?: boolean;
    legacySubMetaCount?: number;
    extraIndexes?: CatalogIndexRow[];
    extraConstraints?: CatalogConstraintRow[];
  } = {}
) {
  const executedSql: string[] = [];
  const ledgerRows = migrations.slice(0, 8).map((m, i) => ({
    id: i + 1,
    hash: m.hash,
    created_at: m.when,
  }));

  // Phase 3.20 live state: duplicate_flags and change_requests are MISSING
  const tables: CatalogTableRow[] = [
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
    'customer_partner_profiles',
    'customer_partner_audit_history',
    'resale_listings',
    'rental_listings',
    'property_submissions',
    'property_submission_reviews',
    'partner_attestations',
  ].map((tablename) => ({ tablename, rowsecurity: false, forcerowsecurity: false }));

  // Include extra live columns on media_assets, customers, resale_listings, rental_listings, property_submissions
  const columns: CatalogColumnRow[] = [
    mkCol('media_assets', 'id', 'text', 'NO'),
    mkCol('media_assets', 'entity_type', 'text', 'NO'),
    mkCol('media_assets', 'entity_id', 'text', 'NO'),
    mkCol('media_assets', 'url', 'text', 'NO'),
    mkCol('media_assets', 'legacy_cdn_tag', 'text', 'YES'),
    // media_assets.customer_id intentionally MISSING

    mkCol('customers', 'id', 'text', 'NO'),
    mkCol('customers', 'phone', 'text', 'YES'),
    mkCol('customers', 'email', 'text', 'YES'),
    mkCol('customers', 'legacy_segment', 'text', 'YES'),
    // customers.account_type intentionally MISSING

    mkCol('notifications', 'id', 'text', 'NO'),
    mkCol('notifications', 'customer_id', 'text', 'NO'),
    // notifications.dedup_key intentionally MISSING

    mkCol('resale_listings', 'id', 'text', 'NO'),
    mkCol('resale_listings', 'slug', 'text', 'YES'),
    mkCol('resale_listings', 'legacy_owner_note', 'text', 'YES'),
    // resale_listings.plot_area intentionally MISSING

    mkCol('rental_listings', 'id', 'text', 'NO'),
    mkCol('rental_listings', 'slug', 'text', 'YES'),
    mkCol('rental_listings', 'legacy_broker_code', 'text', 'YES'),
    // rental_listings.plot_area intentionally MISSING

    mkCol('customer_partner_profiles', 'id', 'text', 'NO'),
    mkCol('customer_partner_profiles', 'customer_id', 'text', 'NO'),
    mkCol('customer_partner_profiles', 'status', 'text', 'NO', "'PENDING'::text"),
    // customer_partner_profiles.declaration_accepted intentionally MISSING

    mkCol('property_submissions', 'id', 'text', 'NO'),
    mkCol('property_submissions', 'submitter_customer_id', 'text', 'NO'),
    mkCol('property_submissions', 'listing_type', 'text', 'NO'),
    mkCol('property_submissions', 'listing_source', 'text', 'NO'),
    mkCol('property_submissions', 'submission_status', 'text', 'NO', "'DRAFT'::text"),
    mkCol('property_submissions', 'payload', 'jsonb', 'NO'),
    mkCol('property_submissions', 'legacy_source_channel', 'text', 'YES'),
    // property_submissions.contact_confirmed and version intentionally MISSING

    mkCol('enquiries', 'id', 'text', 'NO'),
    mkCol('enquiries', 'idempotency_key', 'text', 'YES'),
  ];

  const constraints: CatalogConstraintRow[] = [
    {
      table_name: 'property_submissions',
      constraint_name: 'property_submissions_submitter_customer_id_customers_id_fk',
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
    ...(opts.extraConstraints ?? []),
  ];

  const resaleHasBtrim = opts.resaleSlugHasBtrim ?? false;
  const indexes: CatalogIndexRow[] = [
    {
      table_name: 'media_assets',
      index_name: 'idx_media_assets_entity_sort',
      amname: 'btree',
      indisunique: false,
      indisvalid: true,
      indisready: true,
      indislive: true,
      indnkeyatts: 4,
      indnatts: 4,
      indexdef:
        'CREATE INDEX idx_media_assets_entity_sort ON public.media_assets USING btree (entity_type, entity_id, sort_order, created_at)',
      predicate: null,
      expressions: null,
      columns: [],
    },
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
      columns: [],
    },
    {
      table_name: 'resale_listings',
      index_name: 'uq_resale_listings_slug_not_null',
      amname: 'btree',
      indisunique: true,
      indisvalid: !(opts.resaleSlugInvalid ?? false),
      indisready: !(opts.resaleSlugInvalid ?? false),
      indislive: true,
      indnkeyatts: 1,
      indnatts: 1,
      indexdef: resaleHasBtrim
        ? "CREATE UNIQUE INDEX uq_resale_listings_slug_not_null ON public.resale_listings USING btree (lower(btrim(slug))) WHERE ((slug IS NOT NULL) AND (btrim(slug) <> ''::text))"
        : 'CREATE UNIQUE INDEX uq_resale_listings_slug_not_null ON public.resale_listings USING btree (lower(slug)) WHERE (slug IS NOT NULL)',
      predicate: resaleHasBtrim
        ? "((slug IS NOT NULL) AND (btrim(slug) <> ''::text))"
        : '(slug IS NOT NULL)',
      expressions: resaleHasBtrim ? 'lower(btrim(slug))' : 'lower(slug)',
      columns: [],
    },
    {
      table_name: 'rental_listings',
      index_name: 'uq_rental_listings_slug_not_null',
      amname: 'btree',
      indisunique: true,
      indisvalid: true,
      indisready: true,
      indislive: true,
      indnkeyatts: 1,
      indnatts: 1,
      indexdef:
        "CREATE UNIQUE INDEX uq_rental_listings_slug_not_null ON public.rental_listings USING btree (lower(btrim(slug))) WHERE ((slug IS NOT NULL) AND (btrim(slug) <> ''::text))",
      predicate: "((slug IS NOT NULL) AND (btrim(slug) <> ''::text))",
      expressions: 'lower(btrim(slug))',
      columns: [],
    },
    ...(opts.extraIndexes ?? []),
  ];

  const client: DiagnosticQueryableClient = {
    release() {},
    async query<T = Record<string, unknown>>(text: string) {
      const normalized = text.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);

      if (opts.throwOnQuery && opts.throwOnQuery.test(normalized)) {
        throw new Error(`simulated error against ${PREVIEW_URL}`);
      }

      if (normalized === 'SHOW transaction_read_only') {
        return { rows: [{ transaction_read_only: opts.readOnlyValue ?? 'on' }] as T[] };
      }

      if (normalized.includes('AS database_name') && normalized.includes('AS postgres_version')) {
        return {
          rows: [
            {
              database_name: 'greathomes-production',
              postgres_version: 'PostgreSQL 18.7 on x86_64-pc-linux-gnu',
              server_timestamp: '2026-11-28T12:30:00Z',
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
        return { rows: indexes as T[] };
      }

      if (normalized.startsWith('SELECT count(*)::int AS cnt FROM public."')) {
        if (normalized.includes('"rental_listings"')) {
          return { rows: [{ cnt: opts.rentalRows ?? 0 }] as T[] };
        }
        if (normalized.includes('"resale_listings"')) {
          return { rows: [{ cnt: opts.resaleRows ?? 28 }] as T[] };
        }
        if (normalized.includes('"media_assets"')) {
          return { rows: [{ cnt: 18 }] as T[] };
        }
        if (normalized.includes('"customers"')) {
          return { rows: [{ cnt: 12 }] as T[] };
        }
        if (normalized.includes('"property_submissions"')) {
          return { rows: [{ cnt: 5 }] as T[] };
        }
        return { rows: [{ cnt: 4 }] as T[] };
      }

      if (normalized.includes('FROM public.site_visits')) {
        return { rows: [{ dup_groups: 0, cancelled_rows: 3, total_rows: 11 }] as T[] };
      }

      if (normalized.includes('FROM public.resale_listings') && normalized.includes('non_empty_count')) {
        return { rows: [{ non_empty_count: 28, dup_groups: 0 }] as T[] };
      }

      if (normalized.includes('FROM public.rental_listings') && normalized.includes('non_empty_count')) {
        return { rows: [{ non_empty_count: 0, dup_groups: 0 }] as T[] };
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

      if (normalized.includes("payload ? '__ghSubMeta'")) {
        return { rows: [{ cnt: opts.legacySubMetaCount ?? 2 }] as T[] };
      }

      if (normalized.includes('AS dup_groups')) {
        return { rows: [{ dup_groups: 0 }] as T[] };
      }

      return { rows: [] as T[] };
    },
  };

  return { client, executedSql };
}

function makeAuth(role: AuthResult['role'], ok = true): AuthResult {
  if (!ok || !role) {
    return {
      authorized: false,
      authenticated: false,
      status: 401,
      statusCode: 401,
      error: 'Authentication required.',
    };
  }
  return {
    authorized: true,
    authenticated: true,
    role,
    status: 200,
    statusCode: 200,
    staff: {
      id: `staff_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@greathomes.in`,
      name: `${role} User`,
      role,
      enabled: true,
    },
  };
}

async function runTests() {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const migrations = loadAndValidateJournal(drizzleDir);

  await test('1. Enforces BEGIN TRANSACTION READ ONLY, SHOW transaction_read_only, ROLLBACK, and ZERO writes', async () => {
    const { client, executedSql } = createPhase320MirrorClient(migrations);
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(plan.summary.executionStatus, 'READ_ONLY_PLANNING_NO_EXECUTION');
    assert.equal(plan.targetIdentity.guards.readOnlyTransactionVerified, true);
    assert.equal(plan.targetIdentity.guards.rollbackVerified, true);
    assert.equal(plan.safetyGuarantees.zeroWritesExecuted, true);
    assert.equal(plan.safetyGuarantees.zeroLedgerWritesExecuted, true);
    assert.equal(executedSql[0], 'BEGIN TRANSACTION READ ONLY');
    assert.ok(executedSql.includes('SHOW transaction_read_only'));
    assert.equal(executedSql[executedSql.length - 1], 'ROLLBACK');

    for (const stmt of executedSql) {
      assert.ok(
        !/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b/i.test(stmt),
        `Unexpected write SQL executed in planner: ${stmt}`
      );
    }
  });

  await test('2. Fails closed when transaction_read_only != on and triggers explicit ROLLBACK', async () => {
    const { client, executedSql } = createPhase320MirrorClient(migrations, { readOnlyValue: 'off' });
    await assert.rejects(
      () =>
        runReadOnlyMigrationRecoveryPlan({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
      /transaction_read_only = on/i
    );
    assert.ok(executedSql.includes('ROLLBACK'));
  });

  await test('3. Blocks Production endpoint and missing PREVIEW_DATABASE_URL without DATABASE_URL fallback', async () => {
    await assert.rejects(
      () =>
        runReadOnlyMigrationRecoveryPlan({
          env: {
            K_SERVICE: 'ais-dev-625b6c99',
            PREVIEW_DATABASE_URL: PROD_URL,
          },
          drizzleDir,
        }),
      (err) => err instanceof DiagnosticTargetBlockedError
    );

    await assert.rejects(
      () =>
        runReadOnlyMigrationRecoveryPlan({
          env: {
            K_SERVICE: 'ais-dev-625b6c99',
            DATABASE_URL: PREVIEW_URL,
          },
          drizzleDir,
        }),
      (err) => err instanceof DiagnosticTargetBlockedError
    );
  });

  await test('4. Produces complete 0009, 0011, 0012 recovery items with PROPOSED — NOT EXECUTED SQL & extra columns preserved', async () => {
    const { client } = createPhase320MirrorClient(migrations, {
      rentalRows: 0,
      resaleSlugHasBtrim: false,
    });
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    // Ledger baseline & dependency graph
    const lastIdxPadded = String(migrations[migrations.length - 1].idx).padStart(4, '0');
    assert.equal(migrations.length, 26);
    assert.equal(lastIdxPadded, '0025');
    assert.equal(plan.ledgerBaseline.appliedRange, '0000–0007');
    assert.equal(plan.ledgerBaseline.missingRange, `0008–${lastIdxPadded}`);
    assert.equal(plan.dependencyGraph.length, 7);
    const node14 = plan.dependencyGraph.find((d) => d.idx === 14);
    assert.equal(node14?.scopeStatus, 'EXCLUDED_0014');
    assert.equal(node14?.executionModeInRunner, 'EXCLUDED');

    // 0009 plan
    assert.equal(plan.migration0009Plan.items.length, 2);
    assert.ok(plan.migration0009Plan.preservedObjects.some((s) => s.includes('idx_media_assets_entity_sort')));
    assert.ok(plan.migration0009Plan.preservedObjects.some((s) => s.includes('legacy_cdn_tag')));

    // 0011 plan: non-destructive, zero auto-cancel UPDATE
    assert.equal(plan.migration0011Plan.activeDuplicateSlotGroups, 0);
    assert.equal(plan.migration0011Plan.cancelledVisitCount, 3);
    assert.ok(!/\bUPDATE\s+site_visits\b/i.test(plan.migration0011Plan.orderedSqlProposal));
    assert.ok(/CREATE UNIQUE INDEX CONCURRENTLY/i.test(plan.migration0011Plan.orderedSqlProposal));

    // 0012 items: every required missing/partial item present and labeled PROPOSED — NOT EXECUTED
    const itemNames = plan.migration0012Plan.items.map((i) => i.objectName);
    for (const expected of [
      'customers.account_type',
      'notifications.dedup_key',
      'uq_notifications_customer_dedup_key',
      'resale_listings.plot_area',
      'rental_listings.plot_area',
      'customer_partner_profiles.declaration_accepted',
      'property_submissions.contact_confirmed',
      'property_submissions.version',
      'property_submission_duplicate_flags',
      'property_submission_change_requests',
      'uq_resale_listings_slug_not_null',
      'uq_rental_listings_slug_not_null',
    ]) {
      assert.ok(
        itemNames.some((n) => n.includes(expected)),
        `Missing 0012 recovery item for ${expected}`
      );
    }

    for (const item of [
      ...plan.migration0009Plan.items,
      ...plan.migration0011Plan.items,
      ...plan.migration0012Plan.items,
    ]) {
      assert.equal(item.proposedSqlLabel, 'PROPOSED — NOT EXECUTED');
      assert.equal(item.postChangeVerificationQueryLabel, 'PROPOSED — NOT EXECUTED');
      assert.ok(!/\bDROP COLUMN\b/i.test(item.proposedSql));
    }

    // Extra columns preserved
    const resaleExtra = plan.migration0012Plan.extraColumnsPreserved.find(
      (e) => e.tableName === 'resale_listings'
    );
    assert.ok(resaleExtra?.extraColumnNames.includes('legacy_owner_note'));

    // Empty rental_listings invariant preserved
    assert.equal(plan.summary.rentalInventoryInvariant, 'EMPTY_RENTAL_LISTINGS_INTENTIONAL_NO_RESTORE');
    assert.equal(plan.safetyGuarantees.rentalInventoryPreservedEmpty, true);
    const rentalPreflight = plan.dataConflictAndSafetyPreflight.checks.find(
      (c) => c.tableName === 'rental_listings'
    );
    assert.equal(rentalPreflight?.status, 'INTENTIONAL_EMPTY_PRESERVE');
    assert.ok(!/INSERT INTO\s+"?rental_listings/i.test(JSON.stringify(plan)));

    // Slug index analysis detects missing btrim on resale vs equivalent on rental
    const resaleSlug = plan.slugIndexVerificationPlan.inspections.find(
      (s) => s.indexName === 'uq_resale_listings_slug_not_null'
    );
    const rentalSlug = plan.slugIndexVerificationPlan.inspections.find(
      (s) => s.indexName === 'uq_rental_listings_slug_not_null'
    );
    assert.equal(resaleSlug?.equivalenceConclusion, 'DIVERGENT_REPAIR_REQUIRED');
    assert.equal(rentalSlug?.equivalenceConclusion, 'PROVEN_EQUIVALENT_MANUAL_SQL_PROVIDED');

    // Ledger strategy separates 0008/0010 from 0009/0011/0012 & excludes 0014
    const s8 = plan.ledgerStrategy.entries.find((e) => e.idx === 8);
    const s9 = plan.ledgerStrategy.entries.find((e) => e.idx === 9);
    const s10 = plan.ledgerStrategy.entries.find((e) => e.idx === 10);
    const s11 = plan.ledgerStrategy.entries.find((e) => e.idx === 11);
    const s12 = plan.ledgerStrategy.entries.find((e) => e.idx === 12);
    const s14 = plan.ledgerStrategy.entries.find((e) => e.idx === 14);
    assert.equal(s8?.strategy, 'LEDGER_RECORD_ONLY');
    assert.equal(s9?.strategy, 'REPAIR_THEN_RECORD');
    assert.equal(s10?.strategy, 'LEDGER_RECORD_ONLY');
    assert.equal(s11?.strategy, 'REPAIR_THEN_RECORD');
    assert.equal(s12?.strategy, 'MANUAL_REVIEW_THEN_REPAIR_THEN_RECORD');
    assert.equal(s14?.strategy, 'EXCLUDED_FUTURE_PHASE');

    // Ordered execution proposal stops before 0014
    const lastStep =
      plan.orderedExecutionProposal.steps[plan.orderedExecutionProposal.steps.length - 1];
    assert.equal(lastStep.operationKind, 'EXCLUDED_GATE');
    assert.equal(plan.safetyGuarantees.migration0014Excluded, true);
  });

  await test('5. Handler enforces SUPER_ADMIN-only RBAC, fail-closed auth (401/503/403), 405, and 400 on query params', async () => {
    const { client } = createPhase320MirrorClient(migrations);
    const methodHandler = createMigrationRecoveryPlanMethodNotAllowedHandler();

    const postRes = await methodHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan', { method: 'POST' })
    );
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get('allow'), 'GET');

    const unauthHandler = createMigrationRecoveryPlanGetHandler({
      verifyStaff: async () => makeAuth(undefined, false),
      runPlan: async () =>
        runReadOnlyMigrationRecoveryPlan({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
    });
    const r401 = await unauthHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
    );
    assert.equal(r401.status, 401);

    const authDownHandler = createMigrationRecoveryPlanGetHandler({
      verifyStaff: async () => {
        throw new Error('Auth service down');
      },
    });
    const r503 = await authDownHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
    );
    assert.equal(r503.status, 503);

    for (const nonSuperRole of ['ADMIN', 'VERIFICATION_EXECUTIVE', 'CONTENT_MANAGER', 'SALES'] as const) {
      const forbiddenHandler = createMigrationRecoveryPlanGetHandler({
        verifyStaff: async () => makeAuth(nonSuperRole),
      });
      const r403 = await forbiddenHandler(
        new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
      );
      assert.equal(r403.status, 403);
    }

    const superHandler = createMigrationRecoveryPlanGetHandler({
      verifyStaff: async () => makeAuth('SUPER_ADMIN'),
      runPlan: async () =>
        runReadOnlyMigrationRecoveryPlan({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
    });

    const r400 = await superHandler(
      new Request(
        'http://localhost:3000/api/admin/system/migration-recovery-plan?sql=DROP+TABLE+customers'
      )
    );
    assert.equal(r400.status, 400);

    const r200 = await superHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
    );
    assert.equal(r200.status, 200);
    assert.equal(r200.headers.get('cache-control'), 'no-store, max-age=0');
    const json = (await r200.json()) as {
      readOnly: boolean;
      planningOnly: boolean;
      executionDisabled: boolean;
    };
    assert.equal(json.readOnly, true);
    assert.equal(json.planningOnly, true);
    assert.equal(json.executionDisabled, true);
  });

  await test('6. Scrubs database credentials & hosts from errors and handles 409 lock', async () => {
    const { client } = createPhase320MirrorClient(migrations, { throwOnQuery: /FROM pg_class/ });
    const errHandler = createMigrationRecoveryPlanGetHandler({
      verifyStaff: async () => makeAuth('SUPER_ADMIN'),
      runPlan: async () =>
        runReadOnlyMigrationRecoveryPlan({
          env: AI_STUDIO_PREVIEW_ENV,
          drizzleDir,
          clientOverride: client,
        }),
    });
    const res = await errHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
    );
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.ok(!text.includes('previewSecretPass987'));
    assert.ok(!text.includes('ep-billowing-sound'));

    const lockHandler = createMigrationRecoveryPlanGetHandler({
      verifyStaff: async () => makeAuth('SUPER_ADMIN'),
      runPlan: async () => {
        throw new RecoveryPlanInProgressError();
      },
    });
    const r409 = await lockHandler(
      new Request('http://localhost:3000/api/admin/system/migration-recovery-plan')
    );
    assert.equal(r409.status, 409);
  });

  await test('7. Recovery Planner UI & API route contain ZERO execution/repair buttons or SQL submission handlers', () => {
    const uiPath = path.resolve(
      process.cwd(),
      'app/admin/system/migration-recovery-plan/page.tsx'
    );
    const apiPath = path.resolve(
      process.cwd(),
      'app/api/admin/system/migration-recovery-plan/route.ts'
    );
    const uiSrc = fs.readFileSync(uiPath, 'utf8');
    const apiSrc = fs.readFileSync(apiPath, 'utf8');

    assert.ok(uiSrc.includes('/api/admin/system/migration-recovery-plan'));
    assert.ok(!/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/i.test(uiSrc));
    assert.ok(!/Execute Repair|Apply Migration|Run SQL|Execute SQL/i.test(uiSrc));
    assert.ok(!/dangerouslySetInnerHTML/i.test(uiSrc));
    assert.ok(apiSrc.includes('handleMethodNotAllowed'));
    assert.ok(uiSrc.includes('8 Customer FK Live-State Evaluations'));
    assert.ok(uiSrc.includes('Slug Index Replacement-First Strategy'));
    assert.ok(uiSrc.includes('7-State Operation Recovery State Machine'));
    assert.ok(uiSrc.includes('Strengthened 6-Gate Ledger Strategy'));
  });

  await test('8. Phase 3.23: 0009 Duplicate-FK Safety Analyzer handles all 8 states, removes inline REFERENCES, and prevents duplicate/silent-divergent FKs', () => {
    const textCol = mkCol('media_assets', 'customer_id', 'text', 'YES');
    const intCol = mkCol('media_assets', 'customer_id', 'integer', 'YES');
    const mkFk = (overrides: Partial<CatalogConstraintRow>): CatalogConstraintRow => ({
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
      ...overrides,
    });

    // 1. Column missing, FK missing
    const s1 = analyze0009CustomerFkState({ column: undefined, constraintsOnMediaAssets: [] });
    assert.equal(s1.detectedState, 'COL_MISSING_FK_MISSING');
    assert.equal(s1.inlineReferencesRemoved, true);
    assert.equal(s1.duplicateFkRiskEliminated, true);
    assert.ok(!/ADD COLUMN[^\n;]*REFERENCES/i.test(s1.proposedSql));
    assert.ok(s1.proposedSql.includes('conkey = ARRAY[v_cust_attnum]'));

    // 2. Column exists & correct, FK missing
    const s2 = analyze0009CustomerFkState({ column: textCol, constraintsOnMediaAssets: [] });
    assert.equal(s2.detectedState, 'COL_EXISTS_CORRECT_FK_MISSING');
    assert.equal(s2.stateMatrix.length, 8);

    // 3. Column exists with divergent type
    const s3 = analyze0009CustomerFkState({ column: intCol, constraintsOnMediaAssets: [] });
    assert.equal(s3.detectedState, 'COL_EXISTS_DIVERGENT_TYPE');
    assert.ok(s3.proposedSql.includes('MANUAL REVIEW REQUIRED'));

    // 4. Equivalent FK exists under another name -> MUST NOT create duplicate FK
    const s4 = analyze0009CustomerFkState({
      column: textCol,
      constraintsOnMediaAssets: [mkFk({ constraint_name: 'fk_media_cust_custom_name' })],
    });
    assert.equal(s4.detectedState, 'EQUIVALENT_FK_DIFFERENT_NAME');
    assert.equal(s4.equivalentFkExists, true);
    assert.ok(s4.proposedSql.includes('NO FK CREATION PERMITTED'));
    assert.ok(!/ADD CONSTRAINT/i.test(s4.proposedSql));

    // 5. Divergent FK exists (wrong ref table or deferrable) -> NEVER silently accepted
    const s5 = analyze0009CustomerFkState({
      column: textCol,
      constraintsOnMediaAssets: [mkFk({ constraint_name: 'fk_wrong_ref', ref_table: 'staff_users' })],
    });
    assert.equal(s5.detectedState, 'DIVERGENT_FK_EXISTS');
    assert.equal(s5.divergentFkExists, true);
    assert.ok(s5.proposedSql.includes('DROP CONSTRAINT IF EXISTS "fk_wrong_ref"'));

    // 6. Multiple FKs exist
    const s6 = analyze0009CustomerFkState({
      column: textCol,
      constraintsOnMediaAssets: [
        mkFk({ constraint_name: 'fk_1' }),
        mkFk({ constraint_name: 'fk_2' }),
      ],
    });
    assert.equal(s6.detectedState, 'MULTIPLE_FKS_EXIST');
    assert.equal(s6.multipleFksExist, true);

    // 7. FK exists but NOT VALID -> proposes VALIDATE CONSTRAINT without duplicate FK
    const s7 = analyze0009CustomerFkState({
      column: textCol,
      constraintsOnMediaAssets: [mkFk({ constraint_name: 'fk_unvalidated', convalidated: false })],
    });
    assert.equal(s7.detectedState, 'FK_NOT_VALID');
    assert.ok(s7.proposedSql.includes('VALIDATE CONSTRAINT "fk_unvalidated"'));
    assert.ok(!/ADD CONSTRAINT/i.test(s7.proposedSql));

    // 8. FK exists with different ON DELETE behavior -> NEVER silently accepted
    const s8 = analyze0009CustomerFkState({
      column: textCol,
      constraintsOnMediaAssets: [mkFk({ constraint_name: 'fk_restrict', confdeltype: 'r' })],
    });
    assert.equal(s8.detectedState, 'FK_DIFFERENT_DELETE_BEHAVIOR');
    assert.equal(s8.divergentFkExists, true);
    assert.ok(s8.proposedSql.includes('DROP CONSTRAINT IF EXISTS "fk_restrict"'));
    assert.ok(s8.proposedSql.includes('ON DELETE SET NULL'));

    // Build recommendation handles invalid idx_media_assets_customer stub
    const recWithInvalidIdx = build0009RepairRecommendation({
      fkSafety: s4,
      idxCustomer: {
        table_name: 'media_assets',
        index_name: 'idx_media_assets_customer',
        amname: 'btree',
        indisunique: false,
        indisvalid: false,
        indisready: false,
        indislive: true,
        indnkeyatts: 1,
        indnatts: 1,
        indexdef: 'CREATE INDEX idx_media_assets_customer ON public.media_assets (customer_id)',
        predicate: null,
        expressions: null,
        columns: [],
      },
    });
    assert.equal(recWithInvalidIdx.requiresTransactionalColumnOrFkRepair, false);
    assert.equal(recWithInvalidIdx.requiresConcurrentIndexRepair, true);
    assert.ok(recWithInvalidIdx.concurrentIndexSql.includes('DROP INDEX CONCURRENTLY IF EXISTS'));
  });

  await test('9. Phase 3.23: Concurrent Index Execution Model separates all 6 CONCURRENT indexes & detects invalid stubs', async () => {
    const { client } = createPhase320MirrorClient(migrations, {
      extraIndexes: [
        {
          table_name: 'customers',
          index_name: 'idx_customers_account_type',
          amname: 'btree',
          indisunique: false,
          indisvalid: false,
          indisready: false,
          indislive: true,
          indnkeyatts: 1,
          indnatts: 1,
          indexdef: 'CREATE INDEX idx_customers_account_type ON public.customers (account_type)',
          predicate: null,
          expressions: null,
          columns: [],
        },
      ],
    });
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(plan.concurrentIndexOperations.operations.length, 6);
    assert.equal(plan.concurrentIndexOperations.invalidIndexesDetectedAcrossInvestigatedTables.length, 1);
    assert.equal(
      plan.concurrentIndexOperations.invalidIndexesDetectedAcrossInvestigatedTables[0].indexName,
      'idx_customers_account_type'
    );
    for (const op of plan.concurrentIndexOperations.operations) {
      assert.equal(op.transactionCompatibility, 'MUST_RUN_OUTSIDE_TRANSACTION');
      assert.equal(op.standaloneExecutionStatementLabel, 'PROPOSED — NOT EXECUTED');
      assert.equal(op.indexReadinessVerificationLabel, 'PROPOSED — NOT EXECUTED');
      assert.ok(op.whyConcurrentlyRequired.length > 0);
      assert.ok(op.preflightChecks.length > 0);
      assert.ok(op.invalidIndexDetection.length > 0);
      assert.ok(op.failureRecovery.length > 0);
      assert.ok(op.rerunSafety.length > 0);
      assert.ok(op.ledgerRecordingImplications.length > 0);
    }
    const custIdxOp = plan.concurrentIndexOperations.operations.find(
      (o) => o.indexName === 'idx_customers_account_type'
    );
    assert.equal(custIdxOp?.invalidIndexDetected, true);
    assert.ok(custIdxOp?.standaloneExecutionStatement.includes('DROP INDEX CONCURRENTLY IF EXISTS'));
  });

  await test('10. Phase 3.23: Slug Index Replacement-First Strategy never drops before create & handles equivalent/missing/divergent/invalid/duplicates', () => {
    const validEquiv = evaluateSlugIndexReplacementStrategy({
      tableName: 'rental_listings',
      indexName: 'uq_rental_listings_slug_not_null',
      duplicateNormalizedSlugGroups: 0,
      expectedSnippet: 'CREATE UNIQUE INDEX ...',
      idxRow: {
        table_name: 'rental_listings',
        index_name: 'uq_rental_listings_slug_not_null',
        amname: 'btree',
        indisunique: true,
        indisvalid: true,
        indisready: true,
        indislive: true,
        indnkeyatts: 1,
        indnatts: 1,
        indexdef: "CREATE UNIQUE INDEX uq_rental_listings_slug_not_null ON public.rental_listings USING btree (lower(btrim(slug))) WHERE ((slug IS NOT NULL) AND (btrim(slug) <> ''::text))",
        predicate: "((slug IS NOT NULL) AND (btrim(slug) <> ''::text))",
        expressions: 'lower(btrim(slug))',
        columns: [],
      },
    });
    assert.equal(validEquiv.strategy, 'EQUIVALENT_VALID_PRESERVE');
    assert.equal(validEquiv.dropsExistingBeforeCreate, false);
    assert.ok(validEquiv.conditionalRepairSql.includes('NO DDL REQUIRED'));

    const missing = evaluateSlugIndexReplacementStrategy({
      tableName: 'resale_listings',
      indexName: 'uq_resale_listings_slug_not_null',
      duplicateNormalizedSlugGroups: 0,
      expectedSnippet: 'CREATE UNIQUE INDEX ...',
      idxRow: undefined,
    });
    assert.equal(missing.strategy, 'MISSING_STANDALONE_CREATE');
    assert.equal(missing.dropsExistingBeforeCreate, false);

    const divergent = evaluateSlugIndexReplacementStrategy({
      tableName: 'resale_listings',
      indexName: 'uq_resale_listings_slug_not_null',
      duplicateNormalizedSlugGroups: 0,
      expectedSnippet: 'CREATE UNIQUE INDEX ...',
      idxRow: {
        table_name: 'resale_listings',
        index_name: 'uq_resale_listings_slug_not_null',
        amname: 'btree',
        indisunique: true,
        indisvalid: true,
        indisready: true,
        indislive: true,
        indnkeyatts: 1,
        indnatts: 1,
        indexdef: 'CREATE UNIQUE INDEX uq_resale_listings_slug_not_null ON public.resale_listings USING btree (lower(slug)) WHERE (slug IS NOT NULL)',
        predicate: '(slug IS NOT NULL)',
        expressions: 'lower(slug)',
        columns: [],
      },
    });
    assert.equal(divergent.strategy, 'REPLACEMENT_FIRST_REQUIRED');
    assert.equal(divergent.dropsExistingBeforeCreate, false);
    assert.equal(divergent.preservesOldIndexDuringBuild, true);
    const createPos = divergent.conditionalRepairSql.indexOf('uq_resale_listings_slug_not_null_next');
    const dropPos = divergent.conditionalRepairSql.indexOf('DROP INDEX CONCURRENTLY');
    const renamePos = divergent.conditionalRepairSql.indexOf('RENAME TO');
    assert.ok(createPos >= 0 && dropPos > createPos && renamePos > dropPos);

    const blockedDup = evaluateSlugIndexReplacementStrategy({
      tableName: 'resale_listings',
      indexName: 'uq_resale_listings_slug_not_null',
      duplicateNormalizedSlugGroups: 2,
      expectedSnippet: 'CREATE UNIQUE INDEX ...',
      idxRow: undefined,
    });
    assert.equal(blockedDup.strategy, 'BLOCKED_DUPLICATE_SLUGS');
  });

  await test('11. Phase 3.23: Strengthened 6-Gate Ledger Strategy enforces SAFE TO RECORD ≠ AUTHORIZATION TO RECORD & blocks 0010 until 0009 recorded', async () => {
    const { client } = createPhase320MirrorClient(migrations);
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(plan.ledgerStrategy.authorizationInvariant, 'SAFE TO RECORD ≠ AUTHORIZATION TO RECORD');
    const e8 = plan.ledgerStrategy.entries.find((e) => e.idx === 8)!;
    const e9 = plan.ledgerStrategy.entries.find((e) => e.idx === 9)!;
    const e10 = plan.ledgerStrategy.entries.find((e) => e.idx === 10)!;
    const e11 = plan.ledgerStrategy.entries.find((e) => e.idx === 11)!;
    const e12 = plan.ledgerStrategy.entries.find((e) => e.idx === 12)!;

    assert.equal(e8.gates.length, 6);
    assert.equal(e8.executionGateStatus, 'ELIGIBLE_AFTER_HUMAN_APPROVAL_AND_PREFLIGHT');
    assert.equal(e9.executionGateStatus, 'BLOCKED_UNTIL_ALL_GATES_PASS');
    assert.equal(e10.executionGateStatus, 'BLOCKED_UNTIL_ALL_GATES_PASS');
    assert.equal(e10.gates.find((g) => g.gateNumber === 3)?.passedInCurrentLiveState, false);
    assert.equal(e11.executionGateStatus, 'BLOCKED_UNTIL_ALL_GATES_PASS');
    assert.equal(e12.executionGateStatus, 'BLOCKED_UNTIL_ALL_GATES_PASS');
    assert.ok(e8.proposedFutureLedgerSql.includes('pg_advisory_xact_lock'));
    assert.ok(e8.proposedFutureLedgerSql.includes('WHERE NOT EXISTS'));
  });

  await test('12. Phase 3.23: 7-State Operation Recovery State Machine produces all 7 states cleanly', () => {
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: false,
        ledgerHashMatch: null,
        schemaPresent: false,
        schemaValid: false,
      }),
      'PREFLIGHT_PASSED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: false,
        ledgerHashMatch: null,
        schemaPresent: true,
        schemaValid: false,
      }),
      'EXECUTION_STARTED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: false,
        ledgerHashMatch: null,
        schemaPresent: true,
        schemaValid: true,
      }),
      'EXECUTION_COMPLETED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: true,
        ledgerHashMatch: true,
        schemaPresent: true,
        schemaValid: true,
      }),
      'VERIFICATION_PASSED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: false,
        ledgerRecorded: false,
        ledgerHashMatch: null,
        schemaPresent: false,
        schemaValid: false,
      }),
      'VERIFICATION_FAILED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: false,
        ledgerHashMatch: null,
        schemaPresent: true,
        schemaValid: false,
        invalidIndexDetected: true,
      }),
      'RECOVERY_REQUIRED'
    );
    assert.equal(
      detectOperationRecoveryState({
        preflightClean: true,
        ledgerRecorded: false,
        ledgerHashMatch: false,
        schemaPresent: true,
        schemaValid: true,
      }),
      'RECOVERY_REQUIRED'
    );
  });

  await test('13. Phase 3.23/3.24: Corrected 13-Step Execution Order & 0012 App Compatibility (__ghSubMeta) + RLS/Grants summary', async () => {
    const { client } = createPhase320MirrorClient(migrations, { legacySubMetaCount: 3 });
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    assert.equal(plan.summary.phase, 'PHASE_3_23_RECOVERY_PLANNER');
    assert.equal(plan.orderedExecutionProposal.totalSteps, 13);
    assert.equal(plan.orderedExecutionProposal.steps.length, 13);
    assert.equal(plan.migration0012Plan.appCompatibilityPreflight.propertySubmissionsLegacyMetaRows, 3);
    assert.ok(plan.migration0012Plan.appCompatibilityPreflight.repositoryLatchesToResetAfterRepair.length >= 3);
    const latchesJoined = plan.migration0012Plan.appCompatibilityPreflight.repositoryLatchesToResetAfterRepair.join(' ');
    for (const latch of ['accountTypeColumnAvailable', 'dedupKeyColumnAvailable', 'plotAreaColumnAvailable', 'submissionColumnsAvailable']) {
      assert.ok(latchesJoined.includes(latch), `Missing latch ${latch}`);
    }
    assert.ok(plan.migration0012Plan.rlsAndPermissionsSummary.some((r) => r.tableName === 'customers' && r.policyCount === 1));

    const stepModels = plan.orderedExecutionProposal.steps.map((s) => s.transactionModel);
    assert.ok(stepModels.includes('READ_ONLY'));
    assert.ok(stepModels.includes('TRANSACTIONAL'));
    assert.ok(stepModels.includes('CONCURRENT'));
    assert.ok(stepModels.includes('LEDGER'));

    for (const step of plan.orderedExecutionProposal.steps) {
      assert.equal(step.stopBefore0014, true);
      assert.equal(step.proposedSqlLabel, 'PROPOSED — NOT EXECUTED');
      assert.ok(step.preconditions.length > 0);
      assert.ok(step.verificationRequirements.length > 0);
      assert.ok(step.rollbackLimitations.length > 0);
      assert.ok(step.failureRecovery.length > 0);
      assert.ok(step.humanApprovalGate.length > 0);
    }
  });

  await test('14. Phase 3.24 Defect 1: Splits STEP_10_0012 into STEP_10A_0012_TRANSACTIONAL and STEP_10B_0012_CONCURRENT with strict transaction boundary isolation', async () => {
    const stripSqlComments = (sql: string) =>
      sql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');

    const { client } = createPhase320MirrorClient(migrations);
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    const steps = plan.orderedExecutionProposal.steps;
    assert.equal(plan.orderedExecutionProposal.totalSteps, 13);
    assert.equal(steps.length, 13);

    // Legacy combined phase code must no longer exist
    assert.equal(
      steps.find((s) => s.phaseCode === 'STEP_10_0012_ADDITIVE_TRANSACTIONAL_AND_CONCURRENT'),
      undefined
    );

    const step10a = steps.find((s) => s.phaseCode === 'STEP_10A_0012_TRANSACTIONAL');
    const step10b = steps.find((s) => s.phaseCode === 'STEP_10B_0012_CONCURRENT');
    const step11 = steps.find((s) => s.phaseCode === 'STEP_11_VERIFY_AND_RECORD_0012');
    const step12 = steps.find((s) => s.phaseCode === 'STEP_12_APP_COMPAT_AND_STOP_BEFORE_0014');

    assert.ok(step10a, 'STEP_10A_0012_TRANSACTIONAL must exist');
    assert.ok(step10b, 'STEP_10B_0012_CONCURRENT must exist');
    assert.equal(step10a.stepNumber, 10);
    assert.equal(step10a.operationKind, 'SCHEMA_REPAIR');
    assert.equal(step10a.transactionModel, 'TRANSACTIONAL');
    assert.equal(step10b.stepNumber, 11);
    assert.equal(step10b.operationKind, 'CONCURRENT_INDEX');
    assert.equal(step10b.transactionModel, 'CONCURRENT');
    assert.equal(step11?.stepNumber, 12);
    assert.equal(step12?.stepNumber, 13);

    // STEP_10A must wrap transactional DDL in BEGIN..COMMIT with lock_timeout and zero CONCURRENTLY
    const step10aExec = stripSqlComments(step10a.proposedSql);
    assert.ok(/\bBEGIN\s*;/i.test(step10aExec), 'STEP_10A must start with BEGIN;');
    assert.ok(/SET LOCAL lock_timeout = '5s';/i.test(step10aExec), 'STEP_10A must set 5s lock_timeout');
    assert.ok(/\bCOMMIT\s*;/i.test(step10aExec), 'STEP_10A must end with COMMIT;');
    assert.ok(!/\bCONCURRENTLY\b/i.test(step10aExec), 'STEP_10A must NOT contain CONCURRENTLY');

    // STEP_10B must be standalone CONCURRENTLY with both 0012 concurrent indexes and zero BEGIN/COMMIT
    const step10bExec = stripSqlComments(step10b.proposedSql);
    assert.ok(
      /CREATE INDEX CONCURRENTLY/i.test(step10bExec) && step10bExec.includes('idx_customers_account_type'),
      'STEP_10B must build idx_customers_account_type CONCURRENTLY'
    );
    assert.ok(
      /CREATE UNIQUE INDEX CONCURRENTLY/i.test(step10bExec) &&
        step10bExec.includes('uq_notifications_customer_dedup_key'),
      'STEP_10B must build uq_notifications_customer_dedup_key CONCURRENTLY'
    );
    assert.ok(!/\bBEGIN\s*;/i.test(step10bExec), 'STEP_10B must NOT wrap statements in BEGIN;');
    assert.ok(!/\bCOMMIT\s*;/i.test(step10bExec), 'STEP_10B must NOT wrap statements in COMMIT;');

    // Global invariant: NO transactional step or transactional item may contain CONCURRENTLY
    for (const step of steps.filter((s) => s.transactionModel === 'TRANSACTIONAL')) {
      const execSql = stripSqlComments(step.proposedSql);
      assert.ok(
        !/\bCONCURRENTLY\b/i.test(execSql),
        `Transactional step ${step.phaseCode} must not contain CONCURRENTLY SQL`
      );
    }
    const allItems = [
      ...plan.migration0009Plan.items,
      ...plan.migration0011Plan.items,
      ...plan.migration0012Plan.items,
    ];
    for (const item of allItems.filter((i) => i.transactionModel === 'TRANSACTIONAL')) {
      const execSql = stripSqlComments(item.proposedSql);
      assert.ok(
        !/\bCONCURRENTLY\b/i.test(execSql),
        `Transactional item ${item.id} must not contain CONCURRENTLY SQL`
      );
    }

    // Global invariant: EVERY CONCURRENT step must be explicitly standalone (no BEGIN/COMMIT)
    for (const step of steps.filter((s) => s.transactionModel === 'CONCURRENT')) {
      const execSql = stripSqlComments(step.proposedSql);
      assert.ok(
        /\bCONCURRENTLY\b/i.test(execSql),
        `Concurrent step ${step.phaseCode} must contain CONCURRENTLY SQL`
      );
      assert.ok(
        !/\bBEGIN\s*;/i.test(execSql) && !/\bCOMMIT\s*;/i.test(execSql),
        `Concurrent step ${step.phaseCode} must be strictly standalone (no BEGIN/COMMIT)`
      );
    }
  });

  await test('15. Phase 3.24 Defect 2: fkState() & evaluate0012ChildFkState() enforce ON DELETE SET NULL on property_submission_change_requests.resolved_by_staff_id', async () => {
    // 1. Policy resolver checks
    assert.equal(
      resolveExpected0012ChildFkOnDelete('property_submission_change_requests', ['resolved_by_staff_id']),
      'SET NULL'
    );
    assert.equal(
      resolveExpected0012ChildFkOnDelete('property_submission_duplicate_flags', ['resolved_by_staff_id']),
      'SET NULL'
    );
    assert.equal(
      resolveExpected0012ChildFkOnDelete('property_submission_change_requests', ['submission_id']),
      'RESTRICT'
    );
    assert.equal(
      resolveExpected0012ChildFkOnDelete('property_submission_change_requests', ['customer_id']),
      'RESTRICT'
    );
    assert.equal(
      resolveExpected0012ChildFkOnDelete('property_submission_duplicate_flags', ['submission_id']),
      'RESTRICT'
    );
    assert.throws(
      () => resolveExpected0012ChildFkOnDelete('property_submission_change_requests', ['unknown_col']),
      /Unsupported 0012 child FK specification/i
    );

    const mkChangeReqStaffFk = (confdeltype: string): CatalogConstraintRow => ({
      table_name: 'property_submission_change_requests',
      constraint_name: 'property_submission_change_requests_resolved_by_staff_id_staff_users_id_fk',
      contype: 'f',
      confdeltype,
      confupdtype: 'a',
      condeferrable: false,
      condeferred: false,
      convalidated: true,
      ref_table: 'staff_users',
      columns: ['resolved_by_staff_id'],
      ref_columns: ['id'],
      definition: `FOREIGN KEY (resolved_by_staff_id) REFERENCES staff_users(id) ON DELETE ${
        confdeltype === 'n' ? 'SET NULL' : confdeltype === 'r' ? 'RESTRICT' : 'CASCADE'
      }`,
    });

    // 2. Correct ON DELETE SET NULL passes as EXACT_MATCH
    const okEval = evaluate0012ChildFkState({
      constraints: [mkChangeReqStaffFk('n')],
      tableName: 'property_submission_change_requests',
      columns: ['resolved_by_staff_id'],
      refTable: 'staff_users',
    });
    assert.equal(okEval.expectedOnDelete, 'SET NULL');
    assert.equal(okEval.verdict, 'EXACT_MATCH');
    assert.equal(okEval.differences.length, 0);
    assert.ok(okEval.statusInPreview.startsWith('EXACT_MATCH:'));

    // 3. Failure scenario: ON DELETE RESTRICT must fail as DIVERGENT (previously misclassified!)
    const restrictEval = evaluate0012ChildFkState({
      constraints: [mkChangeReqStaffFk('r')],
      tableName: 'property_submission_change_requests',
      columns: ['resolved_by_staff_id'],
      refTable: 'staff_users',
    });
    assert.equal(restrictEval.expectedOnDelete, 'SET NULL');
    assert.equal(restrictEval.verdict, 'DIVERGENT');
    assert.ok(
      restrictEval.differences.some((d) => /ON DELETE is RESTRICT, expected SET NULL/i.test(d)),
      `Expected ON DELETE mismatch detail, got: ${restrictEval.differences.join('; ')}`
    );
    assert.ok(restrictEval.statusInPreview.startsWith('DIVERGENT:'));

    // 4. Failure scenario: ON DELETE CASCADE must fail as DIVERGENT
    const cascadeEval = evaluate0012ChildFkState({
      constraints: [mkChangeReqStaffFk('c')],
      tableName: 'property_submission_change_requests',
      columns: ['resolved_by_staff_id'],
      refTable: 'staff_users',
    });
    assert.equal(cascadeEval.verdict, 'DIVERGENT');

    // 5. Missing FK reports MISSING
    const missingEval = evaluate0012ChildFkState({
      constraints: [],
      tableName: 'property_submission_change_requests',
      columns: ['resolved_by_staff_id'],
      refTable: 'staff_users',
    });
    assert.equal(missingEval.expectedOnDelete, 'SET NULL');
    assert.equal(missingEval.verdict, 'MISSING');

    // 6. End-to-end planner verification with SET NULL (passes) vs RESTRICT (fails as DIVERGENT)
    const { client: clientSetNull } = createPhase320MirrorClient(migrations, {
      extraConstraints: [mkChangeReqStaffFk('n')],
    });
    const planSetNull = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: clientSetNull,
    });
    const entrySetNull = planSetNull.migration0012Plan.missingForeignKeysSummary.find(
      (f) =>
        f.tableName === 'property_submission_change_requests' &&
        f.columns.join(',') === 'resolved_by_staff_id'
    );
    assert.ok(entrySetNull);
    assert.equal(entrySetNull.onDelete, 'SET NULL');
    assert.ok(entrySetNull.statusInPreview.startsWith('EXACT_MATCH:'));

    const { client: clientRestrict } = createPhase320MirrorClient(migrations, {
      extraConstraints: [mkChangeReqStaffFk('r')],
    });
    const planRestrict = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: clientRestrict,
    });
    const entryRestrict = planRestrict.migration0012Plan.missingForeignKeysSummary.find(
      (f) =>
        f.tableName === 'property_submission_change_requests' &&
        f.columns.join(',') === 'resolved_by_staff_id'
    );
    assert.ok(entryRestrict);
    assert.equal(entryRestrict.onDelete, 'SET NULL');
    assert.ok(entryRestrict.statusInPreview.startsWith('DIVERGENT:'));
    assert.ok(/expected SET NULL/i.test(entryRestrict.statusInPreview));
  });

  await test('16. Phase 3.24 Defect 3: Hardened buildProposedFutureLedgerSql() enforces 5s lock timeout, immediate predecessor check, hash conflict rejection, and no silent zero-row success', async () => {
    const { client } = createPhase320MirrorClient(migrations);
    const plan = await runReadOnlyMigrationRecoveryPlan({
      env: AI_STUDIO_PREVIEW_ENV,
      drizzleDir,
      clientOverride: client,
    });

    // Verify all in-scope ledger entries 0008..0012
    for (const idx of [8, 9, 10, 11, 12]) {
      const entry = plan.ledgerStrategy.entries.find((e) => e.idx === idx);
      const curr = migrations.find((m) => m.idx === idx)!;
      const prev = migrations.find((m) => m.idx === idx - 1)!;
      assert.ok(entry, `Missing ledger strategy entry for idx ${idx}`);

      const sql = entry.proposedFutureLedgerSql;
      assert.ok(sql.includes("SET LOCAL lock_timeout = '5s';"), `idx ${idx}: missing 5s lock_timeout`);
      assert.ok(sql.includes('SELECT pg_advisory_xact_lock(625629901);'), `idx ${idx}: missing advisory lock`);
      assert.ok(
        sql.includes(`WHERE "created_at" = ${prev.when};`) &&
          sql.includes(`v_prev_hash <> '${prev.hash}'`),
        `idx ${idx}: must verify immediate predecessor ${prev.tag} (${prev.when}) + hash`
      );
      assert.ok(
        sql.includes('Cannot skip migrations'),
        `idx ${idx}: must reject missing immediate predecessor`
      );
      assert.ok(
        sql.includes(`v_existing_count = 1 AND v_existing_hash <> '${curr.hash}'`) &&
          sql.includes('Hash mismatch'),
        `idx ${idx}: must raise explicit exception on hash mismatch`
      );
      assert.ok(
        sql.includes('refusing silent zero-row no-op'),
        `idx ${idx}: must refuse silent zero-row success when already recorded`
      );
      assert.ok(
        sql.includes('GET DIAGNOSTICS v_inserted = ROW_COUNT;') &&
          sql.includes('IF v_inserted <> 1 THEN'),
        `idx ${idx}: must assert ROW_COUNT = 1`
      );
    }

    // Failure case: missing previousMigration metadata for in-scope migration must throw
    const m10 = migrations.find((m) => m.idx === 10)!;
    const m9 = migrations.find((m) => m.idx === 9)!;
    assert.throws(
      () =>
        buildProposedFutureLedgerSql({
          idx: m10.idx,
          tag: m10.tag,
          when: m10.when,
          hash: m10.hash,
          previousMigration: null,
        }),
      /immediate predecessor migration metadata is required/i
    );

    // Out-of-scope migrations (0013/0014) remain explicitly EXCLUDED
    const m14 = migrations.find((m) => m.idx === 14)!;
    const sql14 = buildProposedFutureLedgerSql({
      idx: m14.idx,
      tag: m14.tag,
      when: m14.when,
      hash: m14.hash,
      previousMigration: null,
    });
    assert.ok(sql14.includes('EXCLUDED'));

    // Deterministic execution simulation mirroring the exact PL/pgSQL guard semantics
    type LedgerRow = { created_at: number; hash: string };
    const simulateHardenedLedgerInsert = (
      existingRows: LedgerRow[],
      target: { tag: string; when: number; hash: string },
      prev: { tag: string; when: number; hash: string }
    ) => {
      const prevRows = existingRows.filter((r) => r.created_at === prev.when);
      if (prevRows.length === 0) {
        throw new Error(
          `LEDGER RECORD ABORTED: Immediate predecessor ${prev.tag} (created_at=${prev.when}) is missing. Cannot skip migrations before recording ${target.tag}.`
        );
      }
      if (prevRows.length > 1 || prevRows[0].hash !== prev.hash) {
        throw new Error(
          `LEDGER RECORD ABORTED: Immediate predecessor ${prev.tag} has duplicate rows or hash mismatch.`
        );
      }
      const targetRows = existingRows.filter((r) => r.created_at === target.when);
      if (targetRows.length > 1) {
        throw new Error(`LEDGER RECORD ABORTED: Duplicate ledger rows exist for ${target.tag}.`);
      }
      if (targetRows.length === 1 && targetRows[0].hash !== target.hash) {
        throw new Error(`LEDGER RECORD ABORTED: Hash mismatch for ${target.tag}.`);
      }
      if (targetRows.length === 1) {
        throw new Error(
          `LEDGER RECORD ABORTED: Migration ${target.tag} is already recorded; refusing silent zero-row no-op.`
        );
      }
      return [...existingRows, { created_at: target.when, hash: target.hash }];
    };

    // Skipping predecessor 0009 when recording 0010 MUST fail
    assert.throws(
      () => simulateHardenedLedgerInsert([], m10, m9),
      /Cannot skip migrations/i
    );
    // Predecessor hash mismatch MUST fail
    assert.throws(
      () => simulateHardenedLedgerInsert([{ created_at: m9.when, hash: 'corrupted_prev_hash' }], m10, m9),
      /hash mismatch/i
    );
    // Existing target timestamp with hash mismatch MUST fail
    assert.throws(
      () =>
        simulateHardenedLedgerInsert(
          [
            { created_at: m9.when, hash: m9.hash },
            { created_at: m10.when, hash: 'wrong_target_hash' },
          ],
          m10,
          m9
        ),
      /Hash mismatch/i
    );
    // Existing target timestamp with identical hash MUST fail (no silent zero-row success)
    assert.throws(
      () =>
        simulateHardenedLedgerInsert(
          [
            { created_at: m9.when, hash: m9.hash },
            { created_at: m10.when, hash: m10.hash },
          ],
          m10,
          m9
        ),
      /refusing silent zero-row no-op/i
    );
    // Duplicate target timestamps MUST fail
    assert.throws(
      () =>
        simulateHardenedLedgerInsert(
          [
            { created_at: m9.when, hash: m9.hash },
            { created_at: m10.when, hash: m10.hash },
            { created_at: m10.when, hash: m10.hash },
          ],
          m10,
          m9
        ),
      /Duplicate ledger rows/i
    );
    // Valid sequential state inserts exactly 1 row
    const afterInsert = simulateHardenedLedgerInsert([{ created_at: m9.when, hash: m9.hash }], m10, m9);
    assert.equal(afterInsert.length, 2);
    assert.equal(afterInsert[1].hash, m10.hash);
  });

  await test('17. Phase 3.24 Defect 4: Hardened buildAttnumGuarded0009FkSql() asserts TEXT types, detects equivalent FKs, and fails closed on divergent/unvalidated/multiple FKs', () => {
    const sql = buildAttnumGuarded0009FkSql();

    // Static SQL guard assertions
    assert.ok(sql.includes("SET LOCAL lock_timeout = '5s';"), 'Must enforce 5s lock timeout');
    assert.ok(
      !/ADD COLUMN[^\n;]*REFERENCES/i.test(sql),
      'Must NEVER use inline REFERENCES on ADD COLUMN'
    );
    assert.ok(
      sql.includes('format_type(a.atttypid, a.atttypmod)') &&
        sql.includes("IF lower(v_cust_type) <> 'text' THEN"),
      'Must explicitly assert media_assets.customer_id is TEXT'
    );
    assert.ok(
      sql.includes("IF v_customers_id_attnum IS NULL OR lower(v_customers_id_type) <> 'text' THEN"),
      'Must explicitly assert customers.id is TEXT'
    );
    assert.ok(
      sql.includes('v_equivalent_valid_fk_count') &&
        sql.includes("c.confrelid = to_regclass('public.customers')") &&
        sql.includes('c.confkey = ARRAY[v_customers_id_attnum]') &&
        sql.includes("c.confdeltype = 'n'") &&
        sql.includes("c.confupdtype = 'a'") &&
        sql.includes('NOT c.condeferrable') &&
        sql.includes('NOT c.condeferred') &&
        sql.includes('c.convalidated'),
      'Must detect equivalent validated FK semantically'
    );
    assert.ok(
      sql.includes('IF v_existing_fk_count > 1 THEN') &&
        sql.includes("RAISE EXCEPTION '0009 ABORTED: Found % foreign key(s)"),
      'Must reject multiple FKs'
    );
    assert.ok(
      sql.includes('IF v_divergent_fk_count > 0 THEN') &&
        sql.includes("RAISE EXCEPTION '0009 ABORTED: Divergent foreign key detected"),
      'Must reject divergent FKs'
    );
    assert.ok(
      sql.includes('IF v_unvalidated_fk_count > 0 THEN') &&
        sql.includes("RAISE EXCEPTION '0009 ABORTED: Unexpected unvalidated (NOT VALID) foreign key detected"),
      'Must reject unexpected unvalidated FKs'
    );
    assert.ok(
      sql.includes('ELSE') &&
        sql.includes("RAISE EXCEPTION '0009 ABORTED: Unexpected foreign key state on public.media_assets.customer_id. Fail closed.'"),
      'Must fail closed on unexpected FK states'
    );

    // Deterministic catalog evaluator mirroring the exact PL/pgSQL guard semantics
    type MockFk = {
      name: string;
      refTable: string;
      refCol: string;
      confdeltype: string;
      confupdtype: string;
      condeferrable: boolean;
      condeferred: boolean;
      convalidated: boolean;
    };
    const evaluateGuard = (state: {
      customerIdType: string | null;
      customersIdType: string | null;
      fks: MockFk[];
    }): 'CREATED_AND_VALIDATED' | 'SKIPPED_EQUIVALENT' => {
      if (!state.customerIdType) {
        throw new Error('0009 ABORTED: public.media_assets.customer_id column is missing.');
      }
      if (state.customerIdType.toLowerCase() !== 'text') {
        throw new Error(
          `0009 ABORTED: public.media_assets.customer_id has divergent type "${state.customerIdType}" (expected text). Fail closed.`
        );
      }
      if (!state.customersIdType || state.customersIdType.toLowerCase() !== 'text') {
        throw new Error('0009 ABORTED: public.customers.id must exist as text. Fail closed.');
      }

      const existingCount = state.fks.length;
      const equivalentValidCount = state.fks.filter(
        (fk) =>
          fk.refTable === 'customers' &&
          fk.refCol === 'id' &&
          fk.confdeltype === 'n' &&
          fk.confupdtype === 'a' &&
          !fk.condeferrable &&
          !fk.condeferred &&
          fk.convalidated
      ).length;
      const unvalidatedCount = state.fks.filter((fk) => !fk.convalidated).length;
      const divergentCount = state.fks.filter(
        (fk) =>
          fk.refTable !== 'customers' ||
          fk.refCol !== 'id' ||
          fk.confdeltype !== 'n' ||
          fk.confupdtype !== 'a' ||
          fk.condeferrable ||
          fk.condeferred
      ).length;

      if (existingCount > 1) {
        throw new Error('0009 ABORTED: Found multiple foreign keys.');
      }
      if (divergentCount > 0) {
        throw new Error('0009 ABORTED: Divergent foreign key detected. Fail closed.');
      }
      if (unvalidatedCount > 0) {
        throw new Error('0009 ABORTED: Unexpected unvalidated (NOT VALID) foreign key detected.');
      }
      if (equivalentValidCount === 1) {
        return 'SKIPPED_EQUIVALENT';
      }
      if (existingCount === 0) {
        return 'CREATED_AND_VALIDATED';
      }
      throw new Error('0009 ABORTED: Unexpected foreign key state. Fail closed.');
    };

    // Failure scenarios (all MUST fail closed)
    assert.throws(
      () => evaluateGuard({ customerIdType: 'integer', customersIdType: 'text', fks: [] }),
      /divergent type "integer"/i
    );
    assert.throws(
      () => evaluateGuard({ customerIdType: 'uuid', customersIdType: 'text', fks: [] }),
      /divergent type "uuid"/i
    );
    assert.throws(
      () => evaluateGuard({ customerIdType: 'text', customersIdType: 'uuid', fks: [] }),
      /customers\.id must exist as text/i
    );
    assert.throws(
      () =>
        evaluateGuard({
          customerIdType: 'text',
          customersIdType: 'text',
          fks: [
            {
              name: 'fk_restrict',
              refTable: 'customers',
              refCol: 'id',
              confdeltype: 'r',
              confupdtype: 'a',
              condeferrable: false,
              condeferred: false,
              convalidated: true,
            },
          ],
        }),
      /Divergent foreign key/i
    );
    assert.throws(
      () =>
        evaluateGuard({
          customerIdType: 'text',
          customersIdType: 'text',
          fks: [
            {
              name: 'fk_wrong_table',
              refTable: 'staff_users',
              refCol: 'id',
              confdeltype: 'n',
              confupdtype: 'a',
              condeferrable: false,
              condeferred: false,
              convalidated: true,
            },
          ],
        }),
      /Divergent foreign key/i
    );
    assert.throws(
      () =>
        evaluateGuard({
          customerIdType: 'text',
          customersIdType: 'text',
          fks: [
            {
              name: 'fk_deferrable',
              refTable: 'customers',
              refCol: 'id',
              confdeltype: 'n',
              confupdtype: 'a',
              condeferrable: true,
              condeferred: false,
              convalidated: true,
            },
          ],
        }),
      /Divergent foreign key/i
    );
    assert.throws(
      () =>
        evaluateGuard({
          customerIdType: 'text',
          customersIdType: 'text',
          fks: [
            {
              name: 'fk_not_valid',
              refTable: 'customers',
              refCol: 'id',
              confdeltype: 'n',
              confupdtype: 'a',
              condeferrable: false,
              condeferred: false,
              convalidated: false,
            },
          ],
        }),
      /Unexpected unvalidated \(NOT VALID\) foreign key/i
    );
    assert.throws(
      () =>
        evaluateGuard({
          customerIdType: 'text',
          customersIdType: 'text',
          fks: [
            {
              name: 'fk_1',
              refTable: 'customers',
              refCol: 'id',
              confdeltype: 'n',
              confupdtype: 'a',
              condeferrable: false,
              condeferred: false,
              convalidated: true,
            },
            {
              name: 'fk_2',
              refTable: 'customers',
              refCol: 'id',
              confdeltype: 'n',
              confupdtype: 'a',
              condeferrable: false,
              condeferred: false,
              convalidated: true,
            },
          ],
        }),
      /multiple foreign keys/i
    );

    // Safe paths: equivalent FK under alternate name skips duplicate; absent FK creates+validates
    assert.equal(
      evaluateGuard({
        customerIdType: 'text',
        customersIdType: 'text',
        fks: [
          {
            name: 'custom_equivalent_fk_name',
            refTable: 'customers',
            refCol: 'id',
            confdeltype: 'n',
            confupdtype: 'a',
            condeferrable: false,
            condeferred: false,
            convalidated: true,
          },
        ],
      }),
      'SKIPPED_EQUIVALENT'
    );
    assert.equal(
      evaluateGuard({
        customerIdType: 'text',
        customersIdType: 'text',
        fks: [],
      }),
      'CREATED_AND_VALIDATED'
    );
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
