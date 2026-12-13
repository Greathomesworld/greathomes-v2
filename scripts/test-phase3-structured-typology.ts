/**
 * Phase 3 — Structured Typology Architecture Verification Suite
 *
 * Strictly pure + in-memory unit & integration tests.
 * ZERO database connections, ZERO migrations, ZERO Preview/Production mutations.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CONFIGURATION_TYPOLOGIES,
  ConfigurationTypology,
  compareStructuredTypologies,
  deserializeBhkFromDb,
  formatBhkLabel,
  formatBhkNumber,
  formatStructuredTypologyDisplay,
  formatTypologyLabel,
  formatTypologyPluralLabel,
  isValidConfigurationTypology,
  isValidHalfBedroomIncrement,
  normalizeBhk,
  parseBhkQueryParam,
  parseBhkQueryParamStrict,
  parseConfigurationTypology,
  resolveConfigurationTypology,
  serializeBhkForDb,
  validateBhk,
} from '../src/domain/projects/typology';
import {
  deriveTypologyCategorySummaries,
  formatConfigurationVariantLabel,
  formatNewBookingConfigurationSummary,
  prepareProjectConfigurations,
} from '../src/components/projects/typologies/typologyModel';
import { searchParser } from '../src/domain/search/searchParser';
import { SearchService } from '../src/domain/search/searchService';
import { PropertyDiscoveryService } from '../src/domain/projects/services/propertyDiscoveryService';
import {
  buildLockedProjectTitle,
  buildProjectMetaDescription,
  formatVerifiedConfigurationSummary,
} from '../src/domain/seo/metadataBuilder';
import {
  ProjectConfigurationRepositoryMemory,
  ProjectRepositoryMemory,
} from '../src/infrastructure/repositories/memory/projectRepositoryMemory';
import {
  DuplicateConfigurationError,
  ProjectIntelligenceService,
} from '../src/domain/projects/services/projectIntelligenceService';
import { formatNewBookingAuditResourceLabel } from '../src/domain/projects/services/newBookingService';
import { computeAffectedIntegerBhkPaths } from '../src/lib/revalidateListingPaths';
import {
  isSchemaMigrationPendingError,
  SchemaMigrationPendingError,
} from '../src/lib/persistenceGuard';
import {
  assertPhase3ConfigWriteSchemaReady,
  resetPhase3ConfigWriteSchemaCacheForTesting,
  translatePhase3ConfigWriteError,
} from '../src/infrastructure/repositories/postgres/projectRepositoryPostgres';
import { loadAndValidateJournal, splitMigrationStatements } from './run-migrations';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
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

async function run() {
  console.log('\n=== PHASE 3: STRUCTURED TYPOLOGY ARCHITECTURE TEST SUITE ===\n');

  // -------------------------------------------------------------------------
  // 1. BHK Validation, Precision & Formatting
  // -------------------------------------------------------------------------
  console.log('1. BHK Validation, Precision & Formatting');

  await test('accepts all valid integer and half-bedroom increments without arbitrary upper cap', () => {
    const validValues = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 12, 12.5, '2.5', '3.0'];
    for (const val of validValues) {
      const res = validateBhk(val, { typology: 'APARTMENT' });
      assert.equal(res.valid, true, `Expected ${String(val)} to be valid`);
      assert.equal(typeof res.value, 'number');
      assert.equal(isValidHalfBedroomIncrement(res.value!), true);
    }
  });

  await test('explicitly rejects invalid fractional BHK values without silent rounding', () => {
    const invalidValues = [1.2, 2.3, 3.7, 4.1, 0, -1, 0.5, 2.25, 3.75, '2.3', '3.7', '2.5abc', 'abc'];
    for (const val of invalidValues) {
      const res = validateBhk(val, { typology: 'APARTMENT' });
      assert.equal(res.valid, false, `Expected ${String(val)} to be rejected`);
      assert.ok(res.error && res.error.length > 0, `Expected descriptive error for ${String(val)}`);
    }
  });

  await test('formats BHK numbers cleanly (3.0 -> "3", 3.5 -> "3.5") and round-trips DB decimal', () => {
    assert.equal(formatBhkNumber(3.0), '3');
    assert.equal(formatBhkNumber(3.5), '3.5');
    assert.equal(formatBhkNumber(4.5), '4.5');
    assert.equal(formatBhkNumber(null), null);
    assert.equal(formatBhkLabel(3.0), '3 BHK');
    assert.equal(formatBhkLabel(2.5), '2.5 BHK');
    assert.equal(serializeBhkForDb(3), '3');
    assert.equal(serializeBhkForDb(3.5), '3.5');
    assert.equal(serializeBhkForDb(null), null);
    assert.equal(deserializeBhkFromDb('3.0'), 3);
    assert.equal(deserializeBhkFromDb('3.5'), 3.5);
    assert.equal(deserializeBhkFromDb(null), null);
    assert.equal(parseBhkQueryParam('3.5'), 3.5);
    assert.equal(parseBhkQueryParam('3.7'), undefined);
    assert.equal(normalizeBhk('4.50'), 4.5);
  });

  await test('handles Studio cleanly without forcing 1 BHK', () => {
    const studioNull = validateBhk(null, { typology: 'STUDIO' });
    assert.equal(studioNull.valid, true);
    assert.equal(studioNull.value, null);

    const studioBlank = validateBhk('', { typology: 'STUDIO' });
    assert.equal(studioBlank.valid, true);
    assert.equal(studioBlank.value, null);

    const studioInvalid = validateBhk(1.2, { typology: 'STUDIO' });
    assert.equal(studioInvalid.valid, false);

    assert.equal(formatStructuredTypologyDisplay({ bedroomCount: null, typology: 'STUDIO' }), 'Studio');
    assert.notEqual(formatStructuredTypologyDisplay({ bedroomCount: null, typology: 'STUDIO' }), '1 BHK');
  });

  // -------------------------------------------------------------------------
  // 2. Independent Typology Classification
  // -------------------------------------------------------------------------
  console.log('\n2. Independent Typology Classification');

  await test('supports all 7 canonical typologies and rejects invalid values', () => {
    assert.deepEqual(
      [...CONFIGURATION_TYPOLOGIES],
      ['APARTMENT', 'STUDIO', 'DUPLEX', 'PENTHOUSE', 'VILLA', 'BUNGALOW', 'OTHER']
    );
    for (const t of CONFIGURATION_TYPOLOGIES) {
      assert.equal(isValidConfigurationTypology(t), true);
      assert.equal(parseConfigurationTypology(t.toLowerCase()), t);
      assert.ok(formatTypologyLabel(t).length > 0);
      assert.ok(formatTypologyPluralLabel(t).length > 0);
    }
    assert.equal(isValidConfigurationTypology('MANSION'), false);
    assert.equal(parseConfigurationTypology('FARMHOUSE'), null);
  });

  await test('permits arbitrary independent BHK + Typology combinations with zero hardcoded couplings', () => {
    const cases: Array<[number | null, ConfigurationTypology, string]> = [
      [1.5, 'APARTMENT', '1.5 BHK Apartment'],
      [2.5, 'APARTMENT', '2.5 BHK Apartment'],
      [3.5, 'APARTMENT', '3.5 BHK Apartment'],
      [3, 'DUPLEX', '3 BHK Duplex'],
      [4, 'DUPLEX', '4 BHK Duplex'],
      [5, 'DUPLEX', '5 BHK Duplex'],
      [4, 'PENTHOUSE', '4 BHK Penthouse'],
      [5, 'PENTHOUSE', '5 BHK Penthouse'],
      [3, 'VILLA', '3 BHK Villa'],
      [4, 'VILLA', '4 BHK Villa'],
      [4, 'BUNGALOW', '4 BHK Bungalow'],
      [5, 'BUNGALOW', '5 BHK Bungalow'],
      [null, 'STUDIO', 'Studio'],
      [3, 'OTHER', '3 BHK'],
    ];

    for (const [bhk, typology, expected] of cases) {
      assert.equal(formatStructuredTypologyDisplay({ bedroomCount: bhk, typology }), expected);
    }
  });

  await test('deterministic sorting keeps Studio first, then bedroom count ascending, then typology order', () => {
    const unsorted: Array<{ bedroomCount: number | null; typology: ConfigurationTypology }> = [
      { bedroomCount: 4, typology: 'PENTHOUSE' },
      { bedroomCount: 3.5, typology: 'APARTMENT' },
      { bedroomCount: 3, typology: 'DUPLEX' },
      { bedroomCount: null, typology: 'STUDIO' },
      { bedroomCount: 3, typology: 'APARTMENT' },
      { bedroomCount: 4, typology: 'DUPLEX' },
    ];
    const sorted = [...unsorted].sort(compareStructuredTypologies);
    assert.deepEqual(
      sorted.map((x) => formatStructuredTypologyDisplay(x)),
      [
        'Studio',
        '3 BHK Apartment',
        '3 BHK Duplex',
        '3.5 BHK Apartment',
        '4 BHK Duplex',
        '4 BHK Penthouse',
      ]
    );
  });

  // -------------------------------------------------------------------------
  // 3. Public Typology Model & Phase 2 Custom Label Preservation
  // -------------------------------------------------------------------------
  console.log('\n3. Public Typology Model & Phase 2 Custom Label Preservation');

  await test('groups independent BHK + Typology categories separately without inferring from config.name', () => {
    const rawConfigs = [
      {
        id: 'c-studio',
        projectId: 'p1',
        name: '',
        bedroomCount: null,
        typology: 'STUDIO' as ConfigurationTypology,
        carpetArea: 420,
        price: 3800000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 9048,
        availability: 'AVAILABLE' as const,
      },
      {
        id: 'c-3apt',
        projectId: 'p1',
        name: 'Corner Unit',
        bedroomCount: 3,
        typology: 'APARTMENT' as ConfigurationTypology,
        carpetArea: 1210,
        price: 11500000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 9504,
        availability: 'AVAILABLE' as const,
      },
      {
        id: 'c-3dup',
        projectId: 'p1',
        name: 'Garden Home',
        bedroomCount: 3,
        typology: 'DUPLEX' as ConfigurationTypology,
        carpetArea: 1680,
        price: 16500000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 9821,
        availability: 'AVAILABLE' as const,
      },
      {
        id: 'c-35apt',
        projectId: 'p1',
        name: 'Premium',
        bedroomCount: 3.5,
        typology: 'APARTMENT' as ConfigurationTypology,
        carpetArea: 1490,
        price: 14500000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 9732,
        availability: 'AVAILABLE' as const,
      },
      {
        id: 'c-4ph',
        projectId: 'p1',
        name: 'Sky Residence',
        bedroomCount: 4,
        typology: 'PENTHOUSE' as ConfigurationTypology,
        carpetArea: 2650,
        price: 32000000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 12075,
        availability: 'AVAILABLE' as const,
      },
      {
        id: 'c-4ph-dup',
        projectId: 'p1',
        name: 'Penthouse',
        bedroomCount: 4,
        typology: 'PENTHOUSE' as ConfigurationTypology,
        carpetArea: 2800,
        price: 34000000,
        priceBasis: 'CARPET_AREA' as const,
        effectivePricePerSqft: 12143,
        availability: 'AVAILABLE' as const,
      },
    ];

    const prepared = prepareProjectConfigurations(rawConfigs, [], 'APARTMENT');
    const summaries = deriveTypologyCategorySummaries(prepared);

    assert.deepEqual(
      summaries.map((s) => s.label),
      ['Studio', '3 BHK Apartment', '3 BHK Duplex', '3.5 BHK Apartment', '4 BHK Penthouse']
    );

    // Phase 2 custom labels preserved, blank remains null, redundant standalone typology word suppressed
    const byId = new Map(prepared.map((c) => [c.id, c]));
    assert.equal(formatConfigurationVariantLabel(byId.get('c-studio')!), null);
    assert.equal(formatConfigurationVariantLabel(byId.get('c-3apt')!), 'Corner Unit');
    assert.equal(formatConfigurationVariantLabel(byId.get('c-3dup')!), 'Garden Home');
    assert.equal(formatConfigurationVariantLabel(byId.get('c-35apt')!), 'Premium');
    assert.equal(formatConfigurationVariantLabel(byId.get('c-4ph')!), 'Sky Residence');
    assert.equal(formatConfigurationVariantLabel(byId.get('c-4ph-dup')!), null);
  });

  await test('preserves Phase 2 redundant-label suppression while keeping all genuine custom labels', () => {
    const base = {
      id: 'x',
      projectId: 'p1',
      bedroomCount: 2,
      typology: 'APARTMENT' as ConfigurationTypology,
      carpetArea: 725,
      price: 6500000,
      priceBasis: 'CARPET_AREA' as const,
      effectivePricePerSqft: 8966,
      availability: 'AVAILABLE' as const,
    };
    const [redundant] = prepareProjectConfigurations([{ ...base, name: '2 BHK - 725 Sq.ft' }], [], 'APARTMENT');
    assert.equal(formatConfigurationVariantLabel(redundant), null);

    const [typeA] = prepareProjectConfigurations([{ ...base, name: 'Type A' }], [], 'APARTMENT');
    assert.equal(formatConfigurationVariantLabel(typeA), 'Type A');

    const [luxury] = prepareProjectConfigurations([{ ...base, name: 'Luxury' }], [], 'APARTMENT');
    assert.equal(formatConfigurationVariantLabel(luxury), 'Luxury');

    assert.equal(
      formatNewBookingConfigurationSummary({
        configurationName: 'Sky Residence',
        bedroomCount: 4,
        typology: 'PENTHOUSE',
      }),
      '4 BHK Penthouse · Sky Residence'
    );
    assert.equal(
      formatNewBookingConfigurationSummary({
        configurationName: '',
        bedroomCount: null,
        typology: 'STUDIO',
      }),
      'Studio'
    );
  });

  // -------------------------------------------------------------------------
  // 4. Service & In-Memory Repository Integration (Zero DB writes)
  // -------------------------------------------------------------------------
  console.log('\n4. Service & In-Memory Repository Integration');

  await test('creates, updates, validates, and deduplicates configurations by (project, name, bhk, typology)', async () => {
    const projectRepo = new ProjectRepositoryMemory();
    const configRepo = new ProjectConfigurationRepositoryMemory();
    const svc = new ProjectIntelligenceService(
      projectRepo,
      configRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );

    const proj = await projectRepo.create({
      name: 'Test Residence',
      slug: 'test-residence',
      developerId: 'dev-1',
      locationId: 'loc-1',
      propertyType: 'APARTMENT',
      status: 'UNDER_CONSTRUCTION',
      lifecycleStatus: 'PUBLISHED',
      isPublished: true,
      featured: false,
    });

    // Create 3 BHK Apartment (blank name) and 3 BHK Duplex (blank name) in the SAME project
    const c1 = await svc.createConfiguration(proj.id, {
      name: '',
      bedroomCount: 3,
      typology: 'APARTMENT',
      carpetArea: 1200,
      price: 11000000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c1.bedroomCount, 3);
    assert.equal(c1.typology, 'APARTMENT');
    assert.equal(c1.name, '');

    const c2 = await svc.createConfiguration(proj.id, {
      name: '',
      bedroomCount: 3,
      typology: 'DUPLEX',
      carpetArea: 1750,
      price: 18500000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c2.bedroomCount, 3);
    assert.equal(c2.typology, 'DUPLEX');
    assert.equal(c2.name, '');

    // Fractional 3.5 BHK Apartment
    const c3 = await svc.createConfiguration(proj.id, {
      name: 'Sky Suite',
      bedroomCount: 3.5,
      typology: 'APARTMENT',
      carpetArea: 1480,
      price: 15000000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c3.bedroomCount, 3.5);
    assert.equal(c3.name, 'Sky Suite');

    // Studio with null bedroomCount
    const c4 = await svc.createConfiguration(proj.id, {
      name: '',
      bedroomCount: null,
      typology: 'STUDIO',
      carpetArea: 410,
      price: 4200000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c4.bedroomCount, null);
    assert.equal(c4.typology, 'STUDIO');

    // Multiple blank-named layouts of the same (BHK, typology) are allowed (Phase 2 preservation)
    const c2b = await svc.createConfiguration(proj.id, {
      name: '',
      bedroomCount: 3,
      typology: 'DUPLEX',
      carpetArea: 1820,
      price: 19200000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c2b.name, '');

    // Same custom name across a DIFFERENT typology (3.5 BHK Duplex "Sky Suite") is allowed
    const c3Dup = await svc.createConfiguration(proj.id, {
      name: 'Sky Suite',
      bedroomCount: 3.5,
      typology: 'DUPLEX',
      carpetArea: 1900,
      price: 21000000,
      priceBasis: 'CARPET_AREA',
    });
    assert.equal(c3Dup.typology, 'DUPLEX');

    // Exact duplicate (same project, same custom name, same BHK, same typology) must fail
    await assert.rejects(
      () =>
        svc.createConfiguration(proj.id, {
          name: 'Sky Suite',
          bedroomCount: 3.5,
          typology: 'APARTMENT',
          carpetArea: 1520,
          price: 15500000,
          priceBasis: 'CARPET_AREA',
        }),
      /already exists/i
    );

    // Invalid fractional BHK (2.3) must fail without silent rounding
    await assert.rejects(
      () =>
        svc.createConfiguration(proj.id, {
          name: 'Invalid',
          bedroomCount: 2.3,
          typology: 'APARTMENT',
          carpetArea: 950,
          price: 8000000,
          priceBasis: 'CARPET_AREA',
        }),
      /half-bedroom/i
    );

    // Invalid typology must fail
    await assert.rejects(
      () =>
        svc.createConfiguration(proj.id, {
          name: 'Invalid Typology',
          bedroomCount: 4,
          typology: 'MANSION' as any,
          carpetArea: 2200,
          price: 25000000,
          priceBasis: 'CARPET_AREA',
        }),
      /Invalid typology/i
    );

    // Update c3 -> 4.5 BHK Penthouse while preserving custom name
    const updated = await svc.updateConfiguration(
      c3.id,
      {
        bedroomCount: 4.5,
        typology: 'PENTHOUSE',
      },
      true,
      proj.id
    );
    assert.equal(updated.bedroomCount, 4.5);
    assert.equal(updated.typology, 'PENTHOUSE');
    assert.equal(updated.name, 'Sky Suite');
  });

  // -------------------------------------------------------------------------
  // 5. Search Intent Parsing & SEO Metadata Accuracy
  // -------------------------------------------------------------------------
  console.log('\n5. Search Intent Parsing & SEO Metadata Accuracy');

  await test('SearchParser extracts fractional BHKs, exact integer BHKs, and structured typologies accurately', () => {
    const q3 = searchParser.parse('3 BHK in Rajarhat');
    assert.deepEqual(q3.bhk, [3]);

    const q35 = searchParser.parse('3.5 BHK in New Town');
    assert.deepEqual(q35.bhk, [3.5]);
    assert.equal(q35.locationQuery, 'New Town');

    const qMulti = searchParser.parse('2.5 and 3.5 BHK flats');
    assert.deepEqual(qMulti.bhk, [2.5, 3.5]);
    assert.ok(qMulti.propertyTypes.includes('APARTMENT'));

    const qInvalid = searchParser.parse('3.7 BHK flat');
    assert.deepEqual(qInvalid.bhk, []);

    const qPenthouse = searchParser.parse('4 BHK Penthouse in Kolkata');
    assert.deepEqual(qPenthouse.bhk, [4]);
    assert.ok(qPenthouse.propertyTypes.includes('PENTHOUSE'));

    const qDuplex = searchParser.parse('3 BHK Duplex');
    assert.deepEqual(qDuplex.bhk, [3]);
    assert.ok(qDuplex.propertyTypes.includes('DUPLEX'));

    const qVilla = searchParser.parse('3 BHK Villa');
    assert.deepEqual(qVilla.bhk, [3]);
    assert.ok(qVilla.propertyTypes.includes('VILLA'));

    const qBungalow = searchParser.parse('4 BHK Bungalow');
    assert.deepEqual(qBungalow.bhk, [4]);
    assert.ok(qBungalow.propertyTypes.includes('BUNGALOW'));

    const qStudio = searchParser.parse('Studio in Salt Lake');
    assert.deepEqual(qStudio.bhk, []);
    assert.ok(qStudio.propertyTypes.includes('STUDIO'));

    const qPlus = searchParser.parse('4+ BHK apartments');
    assert.equal(qPlus.bhkMin, 4);
  });

  await test('SEO metadataBuilder formats fractional BHKs, Studio, and structured typologies cleanly', () => {
    assert.equal(
      formatVerifiedConfigurationSummary([
        { bedroomCount: 3.5, typology: 'APARTMENT', name: 'Luxury' },
        { bedroomCount: 4.5, typology: 'APARTMENT', name: 'Luxury' },
      ]),
      '3.5 & 4.5 BHK'
    );

    assert.equal(
      formatVerifiedConfigurationSummary([
        { bedroomCount: 3, typology: 'VILLA', name: '' },
        { bedroomCount: 4, typology: 'VILLA', name: '' },
      ]),
      '3 & 4 BHK Villas'
    );

    assert.equal(
      formatVerifiedConfigurationSummary([
        { bedroomCount: 4, typology: 'PENTHOUSE', name: 'Sky Residence' },
      ]),
      '4 BHK Penthouses'
    );

    assert.equal(
      formatVerifiedConfigurationSummary([
        { bedroomCount: null, typology: 'STUDIO', name: '' },
      ]),
      'Studio Apartments'
    );

    assert.equal(
      formatVerifiedConfigurationSummary([
        { bedroomCount: null, typology: 'STUDIO', name: '' },
        { bedroomCount: 1.5, typology: 'APARTMENT', name: '' },
      ]),
      'Studio & 1.5 BHK'
    );

    const villaDesc = buildProjectMetaDescription({
      name: 'Emerald Greens',
      locationName: 'Rajarhat',
      configurations: [
        { bedroomCount: 3, typology: 'VILLA', name: '' },
        { bedroomCount: 4, typology: 'VILLA', name: '' },
      ],
    });
    assert.ok(villaDesc.includes('3 & 4 BHK villas'), `Unexpected villa description: ${villaDesc}`);
    assert.ok(!villaDesc.includes('villas homes'), `Should not duplicate noun: ${villaDesc}`);

    const fractionalTitle = buildLockedProjectTitle({
      name: 'Merlin Niyasa',
      locationName: 'EM Bypass',
      configurations: [
        { bedroomCount: 3.5, typology: 'APARTMENT', name: 'Luxury' },
        { bedroomCount: 4.5, typology: 'APARTMENT', name: 'Luxury' },
      ],
      hasPricing: true,
      hasFloorPlans: true,
    });
    assert.ok(fractionalTitle.includes('3.5 & 4.5 BHK'), `Unexpected title: ${fractionalTitle}`);
    assert.ok(fractionalTitle.length <= 65, `Title too long (${fractionalTitle.length}): ${fractionalTitle}`);

    // Fallback check: resolveConfigurationTypology still maps legacy project types safely
    assert.equal(resolveConfigurationTypology(undefined, 'VILLA'), 'VILLA');
    assert.equal(resolveConfigurationTypology(null, 'APARTMENT'), 'APARTMENT');
  });

  // -------------------------------------------------------------------------
  // 6. Phase 3.9 Critical Remediations (Stages 1, 2, 3, 6, 7, 8)
  // -------------------------------------------------------------------------
  console.log('\n6. Phase 3.9 Critical Remediations (Stages 1, 2, 3, 6, 7, 8)');

  await test('Stage 1: Migration journal registers 0013 & 0014 contiguously and rejects unregistered SQL files', () => {
    const drizzleDir = path.resolve(process.cwd(), 'drizzle');
    const entries = loadAndValidateJournal(drizzleDir);
    const numberedSqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f));
    assert.ok(
      entries.length >= 15,
      `Expected at least 15 contiguous migrations (0000..0014+), found ${entries.length}`
    );
    assert.equal(
      entries.length,
      numberedSqlFiles.length,
      'Journal entry count must match all numbered SQL migration files in drizzle/'
    );
    assert.equal(entries[13].tag, '0013_post_property_perf_indexes');
    assert.equal(entries[14].tag, '0014_structured_typology_architecture');
    assert.ok(entries[14].when > entries[13].when && entries[13].when > entries[12].when);

    const stmts0014 = splitMigrationStatements(entries[14].sql);
    assert.ok(stmts0014.length >= 6, 'Expected Migration 0014 to split into all DDL/DML statements cleanly');

    // Negative check: unregistered numbered migration SQL file MUST fail loudly
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-journal-test-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'meta'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'meta', '_journal.json'),
        JSON.stringify({
          version: '7',
          dialect: 'postgresql',
          entries: [{ idx: 0, version: '7', when: 1700000000000, tag: '0000_init', breakpoints: true }],
        })
      );
      fs.writeFileSync(path.join(tmpDir, '0000_init.sql'), 'SELECT 1;');
      fs.writeFileSync(path.join(tmpDir, '0001_unregistered_test.sql'), 'SELECT 2;');

      assert.throws(
        () => loadAndValidateJournal(tmpDir),
        /Unregistered migration SQL file.*0001_unregistered_test\.sql/i
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('Stage 2: Unmigrated database writes fail closed with SchemaMigrationPendingError (HTTP 503)', async () => {
    resetPhase3ConfigWriteSchemaCacheForTesting();

    // Simulate unmigrated DB (integer bedroom_count, no typology column)
    const unmigratedDb = {
      execute: async () => ({
        rows: [
          { column_name: 'bedroom_count', data_type: 'integer', numeric_precision: 32, numeric_scale: 0 },
          { column_name: 'price_on_request', data_type: 'boolean', numeric_precision: null, numeric_scale: null },
        ],
      }),
    } as any;

    await assert.rejects(
      () => assertPhase3ConfigWriteSchemaReady(unmigratedDb),
      (err: unknown) =>
        isSchemaMigrationPendingError(err) &&
        err.statusCode === 503 &&
        err.code === 'SCHEMA_MIGRATION_PENDING' &&
        err.message.includes('0014_structured_typology_architecture')
    );

    // Simulate migrated DB (numeric(4,1) bedroom_count + typology + price_on_request)
    const migratedDb = {
      execute: async () => ({
        rows: [
          { column_name: 'bedroom_count', data_type: 'numeric', numeric_precision: 4, numeric_scale: 1 },
          { column_name: 'typology', data_type: 'text', numeric_precision: null, numeric_scale: null },
          { column_name: 'price_on_request', data_type: 'boolean', numeric_precision: null, numeric_scale: null },
        ],
      }),
    } as any;

    await assertPhase3ConfigWriteSchemaReady(migratedDb);
    resetPhase3ConfigWriteSchemaCacheForTesting();

    // Error translation: PG 42703 (missing typology) and PG 22P02 (integer syntax for "3.5") -> SchemaMigrationPendingError
    const translated42703 = translatePhase3ConfigWriteError({
      code: '42703',
      message: 'column "typology" of relation "project_configurations" does not exist',
    });
    assert.ok(translated42703 instanceof SchemaMigrationPendingError);
    assert.equal(translated42703.statusCode, 503);

    const translated22P02 = translatePhase3ConfigWriteError({
      code: '22P02',
      message: 'invalid input syntax for type integer: "3.5"',
    });
    assert.ok(translated22P02 instanceof SchemaMigrationPendingError);
    assert.equal(translated22P02.statusCode, 503);
  });

  await test('Stage 3: Strict BHK filter parsing rejects invalid values and fails closed in discovery & search', async () => {
    // Absent / blank -> absent (unfiltered)
    for (const empty of [undefined, null, '', '   ']) {
      const res = parseBhkQueryParamStrict(empty);
      assert.equal(res.status, 'absent', `Expected "${String(empty)}" to be absent`);
      assert.equal(res.value, undefined);
    }

    // Valid half-bedroom increments -> valid
    for (const [raw, expected] of [
      ['1', 1],
      ['1.5', 1.5],
      ['2', 2],
      ['2.5', 2.5],
      ['3', 3],
      ['3.5', 3.5],
      ['4', 4],
      ['4.5', 4.5],
      ['5', 5],
    ] as const) {
      const res = parseBhkQueryParamStrict(raw);
      assert.equal(res.status, 'valid', `Expected "${raw}" to be valid`);
      if (res.status === 'valid') {
        assert.equal(res.value, expected);
      }
    }

    // Explicit invalid inputs -> invalid (NEVER silently treated as unfiltered)
    for (const bad of ['2.3', '3.7', '1.2', '4.1', '0', '-1', '0.5', '100', 'abc', '2.5abc']) {
      const res = parseBhkQueryParamStrict(bad);
      assert.equal(res.status, 'invalid', `Expected "${bad}" to be invalid`);
      if (res.status === 'invalid') {
        assert.ok(res.error.length > 0);
      }
    }

    // PropertyDiscoveryService returns 0 results immediately for invalid BHK filters without querying DB
    const discovery = new PropertyDiscoveryService();
    const projInvalid = await discovery.discoverProjects({ bedroomCount: 2.3 });
    assert.equal(projInvalid.data.length, 0);
    assert.equal(projInvalid.pagination.totalCount, 0);

    const buyInvalid = await discovery.discoverBuy({ invalidBhkFilter: true });
    assert.equal(buyInvalid.data.length, 0);
    assert.equal(buyInvalid.pagination.totalCount, 0);
    assert.deepEqual(buyInvalid.countsByType, { newBooking: 0, resale: 0 });

    const rentInvalid = await discovery.discoverRent({ bedroomCount: -1 });
    assert.equal(rentInvalid.data.length, 0);
    assert.equal(rentInvalid.pagination.totalCount, 0);

    // SearchParser + SearchService fail closed on invalid BHK queries like "2.3 bhk" / "3.7 bhk flat"
    const parsedInvalid = searchParser.parse('2.3 BHK flat in New Town');
    assert.deepEqual(parsedInvalid.bhk, []);
    assert.deepEqual(parsedInvalid.invalidBhkTerms, ['2.3 bhk']);

    const searchSvc = new SearchService();
    const searchRes = await searchSvc.search('3.7 BHK flat');
    assert.equal(searchRes.results.length, 0);
    assert.equal(searchRes.pagination.total, 0);
  });

  await test('Stage 6: updateConfiguration throws DuplicateConfigurationError (409 parity with createConfiguration)', async () => {
    const projectRepo = new ProjectRepositoryMemory();
    const configRepo = new ProjectConfigurationRepositoryMemory();
    const svc = new ProjectIntelligenceService(
      projectRepo,
      configRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );

    const proj = await projectRepo.create({
      name: 'Conflict Check Residency',
      slug: 'conflict-check-residency',
      developerId: 'dev-1',
      locationId: 'loc-1',
      propertyType: 'APARTMENT',
      status: 'UNDER_CONSTRUCTION',
      lifecycleStatus: 'PUBLISHED',
      isPublished: true,
      featured: false,
    });

    const a = await svc.createConfiguration(proj.id, {
      name: 'Signature',
      bedroomCount: 3,
      typology: 'APARTMENT',
      carpetArea: 1200,
      price: 11000000,
      priceBasis: 'CARPET_AREA',
    });
    const b = await svc.createConfiguration(proj.id, {
      name: 'Corner',
      bedroomCount: 3,
      typology: 'APARTMENT',
      carpetArea: 1250,
      price: 11500000,
      priceBasis: 'CARPET_AREA',
    });

    // Duplicate on CREATE throws DuplicateConfigurationError
    await assert.rejects(
      () =>
        svc.createConfiguration(proj.id, {
          name: 'Signature',
          bedroomCount: 3,
          typology: 'APARTMENT',
          carpetArea: 1300,
          price: 12000000,
          priceBasis: 'CARPET_AREA',
        }),
      (err: unknown) => err instanceof DuplicateConfigurationError
    );

    // Duplicate on UPDATE ALSO throws DuplicateConfigurationError (mapped to HTTP 409)
    await assert.rejects(
      () => svc.updateConfiguration(b.id, { name: 'Signature' }, true, proj.id),
      (err: unknown) => err instanceof DuplicateConfigurationError
    );
    assert.ok(a.id !== b.id);
  });

  await test('Stage 7: New Booking audit resourceLabel never has a trailing separator when config name is blank', () => {
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', ''), 'Merlin Rise');
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', '   '), 'Merlin Rise');
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', null), 'Merlin Rise');
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', undefined), 'Merlin Rise');
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', 'Luxury'), 'Merlin Rise · Luxury');
    assert.equal(formatNewBookingAuditResourceLabel('Merlin Rise', '  Sky Residence  '), 'Merlin Rise · Sky Residence');
  });

  await test('Stage 8: SEO path revalidation invalidates previous & updated integer BHK paths without creating fractional routes', () => {
    // 3 BHK -> 3.5 BHK must revalidate /buy/3-bhk-* and NEVER enqueue /buy/3.5-bhk-*
    const paths3To35 = computeAffectedIntegerBhkPaths([3, 3.5], ['new-town']);
    assert.deepEqual(paths3To35, ['/buy/3-bhk-flats-in-kolkata', '/buy/3-bhk-flats-in-new-town']);
    assert.equal(paths3To35.some((p) => p.includes('3.5')), false);

    // 3 BHK -> 4 BHK must revalidate BOTH 3 BHK and 4 BHK landing pages
    const paths3To4 = computeAffectedIntegerBhkPaths([3, 4], ['rajarhat']);
    assert.deepEqual(paths3To4, [
      '/buy/3-bhk-flats-in-kolkata',
      '/buy/3-bhk-flats-in-rajarhat',
      '/buy/4-bhk-flats-in-kolkata',
      '/buy/4-bhk-flats-in-rajarhat',
    ]);

    // 3.5 BHK -> 4.5 BHK must NOT create or enqueue fractional routes
    const pathsFractionalOnly = computeAffectedIntegerBhkPaths([3.5, 4.5], ['new-town']);
    assert.deepEqual(pathsFractionalOnly, []);
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
