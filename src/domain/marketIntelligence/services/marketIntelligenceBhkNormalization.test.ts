import assert from 'node:assert/strict';
import {
  classifySupplyBhkBucket,
  computeConfigurationDistribution,
  marketIntelligenceService,
  normalizeSupplyBedroomCount,
} from './marketIntelligenceService';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

export async function runMarketIntelligenceBhkNormalizationTests() {
  console.log('=== Market Intelligence BHK Normalization & Supply Metrics Tests ===');

  await test('normalizes integer numeric and Drizzle numeric(4,1) string values safely', () => {
    assert.equal(normalizeSupplyBedroomCount(1), 1);
    assert.equal(normalizeSupplyBedroomCount(2), 2);
    assert.equal(normalizeSupplyBedroomCount(3), 3);
    assert.equal(normalizeSupplyBedroomCount(4), 4);
    assert.equal(normalizeSupplyBedroomCount(5), 5);
    assert.equal(normalizeSupplyBedroomCount(6), 6);

    assert.equal(normalizeSupplyBedroomCount('1'), 1);
    assert.equal(normalizeSupplyBedroomCount('1.0'), 1);
    assert.equal(normalizeSupplyBedroomCount('2.0'), 2);
    assert.equal(normalizeSupplyBedroomCount('3.0'), 3);
    assert.equal(normalizeSupplyBedroomCount('4.0'), 4);
    assert.equal(normalizeSupplyBedroomCount('5.0'), 5);
    assert.equal(normalizeSupplyBedroomCount(' 3.0 '), 3);
    assert.equal(normalizeSupplyBedroomCount('6.00'), 6);
  });

  await test('normalizes valid half-bedroom fractional numeric and string values', () => {
    assert.equal(normalizeSupplyBedroomCount(1.5), 1.5);
    assert.equal(normalizeSupplyBedroomCount('1.5'), 1.5);
    assert.equal(normalizeSupplyBedroomCount(2.5), 2.5);
    assert.equal(normalizeSupplyBedroomCount('2.5'), 2.5);
    assert.equal(normalizeSupplyBedroomCount(3.5), 3.5);
    assert.equal(normalizeSupplyBedroomCount('3.5'), 3.5);
    assert.equal(normalizeSupplyBedroomCount(4.5), 4.5);
    assert.equal(normalizeSupplyBedroomCount('4.5'), 4.5);
    assert.equal(normalizeSupplyBedroomCount(5.5), 5.5);
    assert.equal(normalizeSupplyBedroomCount('5.5'), 5.5);
    assert.equal(normalizeSupplyBedroomCount('99.5'), 99.5);
  });

  await test('returns null for NULL, blank, out-of-range, non-half-step, and malformed inputs without silent rounding', () => {
    const invalidInputs: unknown[] = [
      null,
      undefined,
      '',
      '   ',
      0,
      '0',
      '0.0',
      -1,
      '-2.0',
      0.5,
      '0.5',
      2.3,
      '3.7',
      2.04,
      '2.04',
      3.52,
      '3.52',
      5.2,
      '5.25',
      100,
      100.5,
      'abc',
      '2.5abc',
      '3 BHK',
      NaN,
      Infinity,
      -Infinity,
      {},
      [],
      true,
      false,
    ];

    for (const input of invalidInputs) {
      assert.equal(
        normalizeSupplyBedroomCount(input),
        null,
        `Expected normalizeSupplyBedroomCount(${JSON.stringify(input)}) to return null`
      );
    }
  });

  await test('classifies integer BHK buckets (1, 2, 3, 4, 5+) identically for numbers and strings', () => {
    assert.equal(classifySupplyBhkBucket(1), 'BHK_1');
    assert.equal(classifySupplyBhkBucket('1.0'), 'BHK_1');
    assert.equal(classifySupplyBhkBucket(2), 'BHK_2');
    assert.equal(classifySupplyBhkBucket('2.0'), 'BHK_2');
    assert.equal(classifySupplyBhkBucket(3), 'BHK_3');
    assert.equal(classifySupplyBhkBucket('3.0'), 'BHK_3');
    assert.equal(classifySupplyBhkBucket(4), 'BHK_4');
    assert.equal(classifySupplyBhkBucket('4.0'), 'BHK_4');
    assert.equal(classifySupplyBhkBucket(5), 'BHK_5_PLUS');
    assert.equal(classifySupplyBhkBucket('5.0'), 'BHK_5_PLUS');
    assert.equal(classifySupplyBhkBucket(6), 'BHK_5_PLUS');
    assert.equal(classifySupplyBhkBucket('7.0'), 'BHK_5_PLUS');
  });

  await test('classifies fractional BHKs (1.5, 2.5, 3.5, 4.5, 5.5) explicitly as FRACTIONAL_BHK', () => {
    for (const value of [1.5, '1.5', 2.5, '2.5', 3.5, '3.5', 4.5, '4.5', 5.5, '5.5']) {
      assert.equal(
        classifySupplyBhkBucket(value),
        'FRACTIONAL_BHK',
        `Expected ${String(value)} to be classified as FRACTIONAL_BHK`
      );
    }
  });

  await test('classifies NULL and invalid/unexpected values safely as OTHER', () => {
    for (const value of [null, undefined, 0, -2, 2.3, '3.7', '5.2', 'invalid', '3abc', NaN, {}]) {
      assert.equal(classifySupplyBhkBucket(value), 'OTHER');
    }
  });

  await test('computeConfigurationDistribution preserves existing integer BHK unique-project metrics', () => {
    const dist = computeConfigurationDistribution([
      { id: 'c1', projectId: 'p1', bedroomCount: 1 },
      { id: 'c2', projectId: 'p1', bedroomCount: 2 },
      { id: 'c3', projectId: 'p1', bedroomCount: 2 }, // duplicate 2 BHK variant in same project
      { id: 'c4', projectId: 'p2', bedroomCount: 3 },
      { id: 'c5', projectId: 'p2', bedroomCount: 3 },
      { id: 'c6', projectId: 'p3', bedroomCount: 3 },
      { id: 'c7', projectId: 'p3', bedroomCount: 4 },
      { id: 'c8', projectId: 'p4', bedroomCount: 5 },
      { id: 'c9', projectId: 'p4', bedroomCount: 6 }, // 5+ in same project counted once
    ]);

    assert.deepEqual(dist, {
      bhk1Count: 1,
      bhk2Count: 1,
      bhk3Count: 2,
      bhk4Count: 1,
      bhk5PlusCount: 1,
      otherCount: 0,
    });
  });

  await test('produces identical results for repository numeric rows and Drizzle numeric(4,1) string rows', () => {
    const numericRows = [
      { id: 'c1', projectId: 'p1', bedroomCount: 1 },
      { id: 'c2', projectId: 'p2', bedroomCount: 2 },
      { id: 'c3', projectId: 'p3', bedroomCount: 3 },
      { id: 'c4', projectId: 'p4', bedroomCount: 4 },
      { id: 'c5', projectId: 'p5', bedroomCount: 5 },
      { id: 'c6', projectId: 'p6', bedroomCount: 3.5 },
      { id: 'c7', projectId: 'p7', bedroomCount: 4.5 },
      { id: 'c8', projectId: 'p8', bedroomCount: 5.5 },
      { id: 'c9', projectId: 'p9', bedroomCount: null },
    ];

    const drizzleStringRows = [
      { id: 'c1', projectId: 'p1', bedroomCount: '1.0' },
      { id: 'c2', projectId: 'p2', bedroomCount: '2.0' },
      { id: 'c3', projectId: 'p3', bedroomCount: '3.0' },
      { id: 'c4', projectId: 'p4', bedroomCount: '4.0' },
      { id: 'c5', projectId: 'p5', bedroomCount: '5.0' },
      { id: 'c6', projectId: 'p6', bedroomCount: '3.5' },
      { id: 'c7', projectId: 'p7', bedroomCount: '4.5' },
      { id: 'c8', projectId: 'p8', bedroomCount: '5.5' },
      { id: 'c9', projectId: 'p9', bedroomCount: null },
    ];

    const distNumeric = computeConfigurationDistribution(numericRows);
    const distStrings = computeConfigurationDistribution(drizzleStringRows);

    assert.deepEqual(distStrings, distNumeric);
    assert.deepEqual(distNumeric, {
      bhk1Count: 1,
      bhk2Count: 1,
      bhk3Count: 1,
      bhk4Count: 1,
      bhk5PlusCount: 1,
      otherCount: 4, // p6 (3.5), p7 (4.5), p8 (5.5), p9 (null) — never misclassified as integer BHK
    });
  });

  await test('fractional BHKs never leak into integer buckets and invalid values never crash', () => {
    const dist = computeConfigurationDistribution([
      { id: 'c1', projectId: 'p-frac-1', bedroomCount: '1.5' },
      { id: 'c2', projectId: 'p-frac-2', bedroomCount: '2.5' },
      { id: 'c3', projectId: 'p-frac-3', bedroomCount: 3.5 },
      { id: 'c4', projectId: 'p-frac-4', bedroomCount: 4.5 },
      { id: 'c5', projectId: 'p-frac-5', bedroomCount: '5.5' },
      { id: 'c6', projectId: 'p-null', bedroomCount: null },
      { id: 'c7', projectId: 'p-invalid-1', bedroomCount: '2.3' },
      { id: 'c8', projectId: 'p-invalid-2', bedroomCount: '5.2' },
      { id: 'c9', projectId: 'p-invalid-3', bedroomCount: 'invalid' },
      { id: 'c10', projectId: 'p-invalid-4', bedroomCount: -1 },
      { id: 'c11', projectId: 'p-invalid-5', bedroomCount: 0 },
      { id: 'c12', projectId: 'p-invalid-6', bedroomCount: {} },
    ]);

    assert.equal(dist.bhk1Count, 0);
    assert.equal(dist.bhk2Count, 0);
    assert.equal(dist.bhk3Count, 0);
    assert.equal(dist.bhk4Count, 0);
    assert.equal(dist.bhk5PlusCount, 0);
    assert.equal(dist.otherCount, 12);
  });

  await test('getSupplyMetrics preserves API contract and stays consistent across numeric and string rows', async () => {
    const publishedProjects = [
      { id: 'proj-a', lifecycleStatus: 'PUBLISHED', status: 'UNDER_CONSTRUCTION' },
      { id: 'proj-b', lifecycleStatus: 'PUBLISHED', status: 'READY_TO_MOVE' },
      { id: 'proj-c', lifecycleStatus: 'PUBLISHED', status: 'NEW_LAUNCH' },
    ];

    const numericSupply = await marketIntelligenceService.getSupplyMetrics(
      'loc-unit-test',
      'DESCENDANT',
      ['loc-unit-test'],
      {
        publishedProjects,
        projectConfigurationRows: [
          { id: 'a1', projectId: 'proj-a', bedroomCount: 2 },
          { id: 'a2', projectId: 'proj-a', bedroomCount: 3.5 },
          { id: 'b1', projectId: 'proj-b', bedroomCount: 3 },
          { id: 'b2', projectId: 'proj-b', bedroomCount: 5 },
          { id: 'c1', projectId: 'proj-c', bedroomCount: null },
        ],
        verifiedResaleRows: [],
        unverifiedResaleRows: [],
        verifiedRentalRows: [],
        unverifiedRentalRows: [],
      }
    );

    const stringSupply = await marketIntelligenceService.getSupplyMetrics(
      'loc-unit-test',
      'DESCENDANT',
      ['loc-unit-test'],
      {
        publishedProjects,
        projectConfigurationRows: [
          { id: 'a1', projectId: 'proj-a', bedroomCount: '2.0' },
          { id: 'a2', projectId: 'proj-a', bedroomCount: '3.5' },
          { id: 'b1', projectId: 'proj-b', bedroomCount: '3.0' },
          { id: 'b2', projectId: 'proj-b', bedroomCount: '5.0' },
          { id: 'c1', projectId: 'proj-c', bedroomCount: null },
        ],
        verifiedResaleRows: [],
        unverifiedResaleRows: [],
        verifiedRentalRows: [],
        unverifiedRentalRows: [],
      }
    );

    assert.deepEqual(stringSupply.configurationDistribution, numericSupply.configurationDistribution);
    assert.deepEqual(
      Object.keys(numericSupply.configurationDistribution).sort(),
      ['bhk1Count', 'bhk2Count', 'bhk3Count', 'bhk4Count', 'bhk5PlusCount', 'otherCount']
    );
    assert.deepEqual(numericSupply.configurationDistribution, {
      bhk1Count: 0,
      bhk2Count: 1,
      bhk3Count: 1,
      bhk4Count: 0,
      bhk5PlusCount: 1,
      otherCount: 2, // proj-a (3.5 BHK fractional) and proj-c (null)
    });
  });

  console.log(`=== PASSED: ${passed} / ${passed} Market Intelligence BHK Normalization tests ===`);
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('marketIntelligenceBhkNormalization.test.ts');

if (isDirectEntry) {
  runMarketIntelligenceBhkNormalizationTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
