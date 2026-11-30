/**
 * Great Homes V2 — Phase 3 Real PostgreSQL Integration Test Suite
 *
 * Strictly guarded for ISOLATED DISPOSABLE PostgreSQL databases ONLY.
 * NEVER connects to Production, Preview/Test_DB, or the active application DATABASE_URL.
 *
 * Required environment variables to execute:
 *   ALLOW_DISPOSABLE_DB_TESTS=1
 *   TEST_DATABASE_URL=postgresql://... (must point to an isolated disposable compute endpoint)
 *
 * Usage:
 *   ALLOW_DISPOSABLE_DB_TESTS=1 TEST_DATABASE_URL="postgresql://..." npx tsx scripts/test-phase3-postgres-integration.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { validateTestDatabaseUrl } from './lib/db-safety-validation.mjs';
import {
  loadAndValidateJournal,
  splitMigrationStatements,
} from './run-migrations';
import {
  CONFIGURATION_TYPOLOGIES,
  deserializeBhkFromDb,
  serializeBhkForDb,
} from '../src/domain/projects/typology';

function normalizeDatabaseUrl(rawUrl: string): string {
  if (
    rawUrl.includes('sslmode=') &&
    !rawUrl.includes('uselibpqcompat=') &&
    !rawUrl.includes('sslmode=verify-full')
  ) {
    return rawUrl.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
  }
  return rawUrl;
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : err);
  }
}

async function main() {
  console.log('\n=== PHASE 3: REAL POSTGRESQL INTEGRATION TEST SUITE ===\n');

  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  const prodOrAppUrl = process.env.DATABASE_URL?.trim() || process.env.PREVIEW_DATABASE_URL?.trim();
  const allowDisposable = process.env.ALLOW_DISPOSABLE_DB_TESTS?.trim();

  // Enforce strict isolation against Production, DATABASE_URL, and PREVIEW_DATABASE_URL
  const validation = validateTestDatabaseUrl({
    testUrl,
    prodUrl: prodOrAppUrl,
    allowDisposable,
  });

  if (!validation.valid) {
    console.error(`[SAFETY GUARD] ${validation.error}`);
    console.error(
      '[SAFETY GUARD] Real PostgreSQL integration tests did NOT execute. Live Preview and Production databases were NOT touched.'
    );
    process.exit(validation.code || 2);
  }

  // Secondary check against PREVIEW_DATABASE_URL explicitly if both DATABASE_URL and PREVIEW_DATABASE_URL exist
  if (process.env.PREVIEW_DATABASE_URL?.trim()) {
    const previewCheck = validateTestDatabaseUrl({
      testUrl,
      prodUrl: process.env.PREVIEW_DATABASE_URL.trim(),
      allowDisposable,
    });
    if (!previewCheck.valid) {
      console.error(`[SAFETY GUARD] ${previewCheck.error}`);
      process.exit(previewCheck.code || 1);
    }
  }

  console.log(`[db-safety] Verified isolated disposable test target: ${validation.redactedUrl}`);

  const client = new Client({ connectionString: normalizeDatabaseUrl(testUrl!) });
  await client.connect();

  const tempSchema = `phase3_test_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const migration0014Path = path.join(drizzleDir, '0014_structured_typology_architecture.sql');
  const migration0014RawSql = fs.readFileSync(migration0014Path, 'utf8');

  // Rewrite `public.project_configurations` regclass references inside 0014 to current schema for isolated test execution
  const isolated0014Sql = migration0014RawSql.replace(
    /'public\.project_configurations'::regclass/g,
    `'${tempSchema}.project_configurations'::regclass`
  );

  try {
    await client.query(`CREATE SCHEMA "${tempSchema}"`);
    await client.query(`SET search_path TO "${tempSchema}", public`);

    // Bootstrap minimal pre-Phase-3 schema matching Production/Preview pre-0014
    await client.query(`
      CREATE TABLE "projects" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "slug" text NOT NULL UNIQUE,
        "property_type" text NOT NULL DEFAULT 'APARTMENT'
      );

      CREATE TABLE "project_configurations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
        "name" text NOT NULL,
        "bedroom_count" integer,
        "carpet_area" numeric(10, 2),
        "built_up_area" numeric(10, 2),
        "super_built_up_area" numeric(10, 2),
        "price" numeric(15, 2) NOT NULL DEFAULT 0,
        "price_basis" text NOT NULL DEFAULT 'CARPET_AREA',
        "price_on_request" boolean NOT NULL DEFAULT false,
        "floor_plan_media_id" uuid,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
    `);

    // Seed pre-migration projects & configurations across property types
    const aptProj = (
      await client.query<{ id: string }>(
        `INSERT INTO "projects" ("name", "slug", "property_type") VALUES ('Skyline Apt', 'skyline-apt', 'APARTMENT') RETURNING id`
      )
    ).rows[0].id;
    const villaProj = (
      await client.query<{ id: string }>(
        `INSERT INTO "projects" ("name", "slug", "property_type") VALUES ('Emerald Villas', 'emerald-villas', 'VILLA') RETURNING id`
      )
    ).rows[0].id;
    const houseProj = (
      await client.query<{ id: string }>(
        `INSERT INTO "projects" ("name", "slug", "property_type") VALUES ('Heritage Homes', 'heritage-homes', 'INDEPENDENT_HOUSE') RETURNING id`
      )
    ).rows[0].id;

    const legacyAptCfgId = (
      await client.query<{ id: string }>(
        `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "price") VALUES ($1, '3 BHK Luxury', 3, 12000000) RETURNING id`,
        [aptProj]
      )
    ).rows[0].id;
    const legacyVillaCfgId = (
      await client.query<{ id: string }>(
        `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "price") VALUES ($1, '', 4, 34000000) RETURNING id`,
        [villaProj]
      )
    ).rows[0].id;
    const legacyHouseCfgId = (
      await client.query<{ id: string }>(
        `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "price") VALUES ($1, 'Corner Bungalow', 5, 45000000) RETURNING id`,
        [houseProj]
      )
    ).rows[0].id;

    // 1. Journal integrity check
    await test('journal includes 0013 and 0014 in valid contiguous order', async () => {
      const entries = loadAndValidateJournal(drizzleDir);
      assert.ok(entries.some((e) => e.tag === '0013_post_property_perf_indexes'));
      assert.ok(entries.some((e) => e.tag === '0014_structured_typology_architecture'));
    });

    // 2. Apply Migration 0014 cleanly in a transaction
    await test('executes Migration 0014 cleanly over pre-Phase-3 data and backfills typology deterministically', async () => {
      const statements = splitMigrationStatements(isolated0014Sql);
      await client.query('BEGIN');
      try {
        for (const stmt of statements) {
          await client.query(stmt);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }

      const rows = (
        await client.query<{ id: string; bedroom_count: string | null; typology: string; name: string }>(
          `SELECT id, bedroom_count, typology, name FROM "project_configurations"`
        )
      ).rows;
      const byId = new Map(rows.map((r) => [r.id, r]));

      assert.equal(byId.get(legacyAptCfgId)?.typology, 'APARTMENT');
      assert.equal(deserializeBhkFromDb(byId.get(legacyAptCfgId)?.bedroom_count), 3);
      assert.equal(byId.get(legacyAptCfgId)?.name, '3 BHK Luxury');

      assert.equal(byId.get(legacyVillaCfgId)?.typology, 'VILLA');
      assert.equal(deserializeBhkFromDb(byId.get(legacyVillaCfgId)?.bedroom_count), 4);
      assert.equal(byId.get(legacyVillaCfgId)?.name, '');

      assert.equal(byId.get(legacyHouseCfgId)?.typology, 'BUNGALOW');
      assert.equal(deserializeBhkFromDb(byId.get(legacyHouseCfgId)?.bedroom_count), 5);
    });

    // 3. Re-running Migration 0014 is idempotent
    await test('Migration 0014 SQL is idempotent when re-executed', async () => {
      const statements = splitMigrationStatements(isolated0014Sql);
      await client.query('BEGIN');
      try {
        for (const stmt of statements) {
          await client.query(stmt);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    });

    // 4. Schema metadata checks (NUMERIC(4,1), NOT NULL typology, CHECK constraints, index)
    await test('verifies NUMERIC(4,1), NOT NULL typology, both CHECK constraints, and index in PostgreSQL catalogs', async () => {
      const cols = (
        await client.query<{
          column_name: string;
          data_type: string;
          numeric_precision: number | null;
          numeric_scale: number | null;
          is_nullable: string;
        }>(
          `SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
           FROM information_schema.columns
           WHERE table_schema = $1 AND table_name = 'project_configurations'
             AND column_name IN ('bedroom_count', 'typology')`,
          [tempSchema]
        )
      ).rows;

      const bhkCol = cols.find((c) => c.column_name === 'bedroom_count');
      assert.equal(bhkCol?.data_type, 'numeric');
      assert.equal(Number(bhkCol?.numeric_precision), 4);
      assert.equal(Number(bhkCol?.numeric_scale), 1);

      const typCol = cols.find((c) => c.column_name === 'typology');
      assert.equal(typCol?.is_nullable, 'NO');

      const checks = (
        await client.query<{ conname: string }>(
          `SELECT c.conname FROM pg_constraint c
           JOIN pg_class cls ON cls.oid = c.conrelid
           JOIN pg_namespace ns ON ns.oid = cls.relnamespace
           WHERE ns.nspname = $1 AND cls.relname = 'project_configurations' AND c.contype = 'c'`,
          [tempSchema]
        )
      ).rows.map((r) => r.conname);

      assert.ok(checks.includes('chk_project_configurations_typology'));
      assert.ok(checks.includes('chk_project_configurations_bedroom_count_half_step'));

      const indexes = (
        await client.query<{ indexname: string }>(
          `SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND tablename = 'project_configurations'`,
          [tempSchema]
        )
      ).rows.map((r) => r.indexname);
      assert.ok(indexes.includes('idx_project_configurations_typology_bhk'));
    });

    // 5. NUMERIC(4,1) round-trip for half-step values & NULL for Studio
    await test('round-trips half-bedroom NUMERIC(4,1) values (1, 1.5, 2.5, 3.5, 4.5, 12.5) and Studio NULL BHK', async () => {
      const testCases: Array<{ bhk: number | null; typology: string; name: string }> = [
        { bhk: 1, typology: 'APARTMENT', name: '1 BHK Compact' },
        { bhk: 1.5, typology: 'APARTMENT', name: '1.5 BHK Study' },
        { bhk: 2.5, typology: 'APARTMENT', name: '2.5 BHK Smart' },
        { bhk: 3.5, typology: 'DUPLEX', name: '3.5 BHK Duplex' },
        { bhk: 4.5, typology: 'PENTHOUSE', name: 'Sky Crown' },
        { bhk: 12.5, typology: 'BUNGALOW', name: 'Estate' },
        { bhk: null, typology: 'STUDIO', name: '' },
      ];

      for (const tc of testCases) {
        const inserted = (
          await client.query<{ id: string; bedroom_count: string | null; typology: string }>(
            `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "typology", "price")
             VALUES ($1, $2, $3, $4, 10000000)
             RETURNING id, bedroom_count, typology`,
            [aptProj, tc.name, serializeBhkForDb(tc.bhk), tc.typology]
          )
        ).rows[0];

        assert.equal(deserializeBhkFromDb(inserted.bedroom_count), tc.bhk);
        assert.equal(inserted.typology, tc.typology);
      }

      // All 7 canonical typologies persist cleanly
      for (const typ of CONFIGURATION_TYPOLOGIES) {
        const res = await client.query<{ typology: string }>(
          `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "typology", "price")
           VALUES ($1, $2, $3, $4, 9000000) RETURNING typology`,
          [aptProj, `Canonical ${typ}`, typ === 'STUDIO' ? null : '3', typ]
        );
        assert.equal(res.rows[0].typology, typ);
      }
    });

    // 6. Database CHECK constraint rejection of invalid BHK fractions and out-of-range values
    await test('PostgreSQL CHECK constraint rejects invalid BHK values (1.2, 2.3, 3.7, 0, 0.5, -1, 100)', async () => {
      const invalidBhks = ['1.2', '2.3', '3.7', '4.1', '0', '0.5', '-1', '100'];
      for (const bad of invalidBhks) {
        await assert.rejects(
          async () => {
            await client.query(
              `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "typology", "price")
               VALUES ($1, 'Bad BHK', $2, 'APARTMENT', 5000000)`,
              [aptProj, bad]
            );
          },
          (err: any) => err?.code === '23514' || err?.code === '22003',
          `Expected PostgreSQL CHECK/numeric error for bedroom_count=${bad}`
        );
      }
    });

    // 7. Database CHECK constraint rejection of invalid typologies and NULL typology
    await test('PostgreSQL CHECK/NOT NULL constraints reject invalid typologies (MANSION, FLAT, empty, NULL)', async () => {
      for (const badTyp of ['MANSION', 'FLAT', 'FARMHOUSE', '']) {
        await assert.rejects(
          async () => {
            await client.query(
              `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "typology", "price")
               VALUES ($1, 'Bad Typology', 3, $2, 5000000)`,
              [aptProj, badTyp]
            );
          },
          (err: any) => err?.code === '23514',
          `Expected PostgreSQL CHECK violation for typology='${badTyp}'`
        );
      }

      await assert.rejects(
        async () => {
          await client.query(
            `INSERT INTO "project_configurations" ("project_id", "name", "bedroom_count", "typology", "price")
             VALUES ($1, 'Null Typology', 3, NULL, 5000000)`,
            [aptProj]
          );
        },
        (err: any) => err?.code === '23502',
        'Expected PostgreSQL NOT NULL violation for typology=NULL'
      );
    });
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE`).catch(() => undefined);
    await client.end().catch(() => undefined);
  }

  console.log(`\n=== POSTGRES INTEGRATION SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal PostgreSQL integration test error:', err);
  process.exit(1);
});
