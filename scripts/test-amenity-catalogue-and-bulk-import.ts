import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AMENITY_ICON_METADATA,
  APPROVED_AMENITY_ICON_KEYS,
  CANONICAL_AMENITY_CATEGORIES,
  detectAmenityDuplicateOrOverlap,
  getEquivalentAmenitySlugs,
  isApprovedAmenityIconKey,
  isValidAmenityCategory,
  normalizeAmenityCategory,
  parseAmenitiesCsv,
  resolveCanonicalAmenitySlug,
} from '../src/domain/amenities/amenityTaxonomy';
import {
  evaluateBulkImportRows,
  isRoleAllowedForAmenityBulkImport,
} from '../src/domain/amenities/amenityBulkImport';
import {
  AMENITY_ICON_COMPONENTS,
  AMENITY_ICON_REGISTRY,
  getLucideIconByKey,
} from '../src/components/amenities/amenityIconRegistry';
import { resolveAmenityIcon } from '../src/components/amenities/amenityIcons';
import { AmenityRepositoryMemory } from '../src/infrastructure/repositories/memory/projectRepositoryMemory';

const EXISTING_PREVIEW_AMENITIES = [
  {
    id: 'am-1',
    name: 'Landscaped Reflexology Gardens',
    slug: 'landscaped-gardens',
    category: 'OUTDOOR',
    icon: 'trees',
  },
  {
    id: 'am-2',
    name: 'Luxury Clubhouse',
    slug: 'clubhouse',
    category: 'COMMUNITY',
    icon: 'building',
  },
  {
    id: 'am-3',
    name: 'State-of-the-Art Fitness Center',
    slug: 'fitness-center',
    category: 'FITNESS',
    icon: 'dumbbell',
  },
  {
    id: 'am-4',
    name: 'Swimming Pool',
    slug: 'swimming-pool',
    category: 'WELLNESS',
    icon: 'waves',
  },
];

async function runTests() {
  let passed = 0;

  // TEST 1: Curated icon registry count & Lucide verification (65-80 icons)
  assert.ok(
    AMENITY_ICON_METADATA.length >= 65 && AMENITY_ICON_METADATA.length <= 80,
    `Expected 65-80 curated icons, got ${AMENITY_ICON_METADATA.length}`
  );
  assert.equal(AMENITY_ICON_REGISTRY.length, AMENITY_ICON_METADATA.length);
  for (const entry of AMENITY_ICON_REGISTRY) {
    assert.ok(entry.icon, `Missing Lucide component for key "${entry.key}"`);
    assert.ok(APPROVED_AMENITY_ICON_KEYS.has(entry.key));
    assert.equal(getLucideIconByKey(entry.key), entry.icon);
  }
  console.log(`PASS [1/9] Curated Icon Registry verified (${AMENITY_ICON_REGISTRY.length} icons, 100% valid Lucide components)`);
  passed++;

  // TEST 2: Legacy icon key backward compatibility & disambiguation guards
  assert.equal(isApprovedAmenityIconKey('check-circle2'), true);
  assert.equal(isApprovedAmenityIconKey('building'), true);
  assert.equal(isApprovedAmenityIconKey('shield'), true);
  assert.equal(isApprovedAmenityIconKey('totally-fake-icon'), false);

  assert.equal(
    resolveAmenityIcon({ name: 'Billiards & Snooker Lounge', category: 'INDOOR' }),
    AMENITY_ICON_COMPONENTS['circle-dot'],
    'Billiards must not resolve to swimming pool waves'
  );
  assert.equal(
    resolveAmenityIcon({ name: 'Carrom & Chess Lounge', category: 'INDOOR' }),
    AMENITY_ICON_COMPONENTS['dices'],
    'Carrom must not resolve to car'
  );
  assert.equal(
    resolveAmenityIcon({ name: 'Daycare & Nursing Room', category: 'COMMUNITY' }),
    AMENITY_ICON_COMPONENTS['heart-handshake'],
    'Daycare must not resolve to car'
  );
  assert.equal(
    resolveAmenityIcon({ name: 'Sunken Seating Courtyard', category: 'CLUBHOUSE' }),
    AMENITY_ICON_COMPONENTS['armchair'],
    'Sunken seating must not resolve to sun'
  );
  console.log('PASS [2/9] Legacy icon compatibility & false-substring disambiguation verified');
  passed++;

  // TEST 3: Cleaned 200-record CSV validation (0 category errors, 0 icon errors, 0 duplicate slugs)
  const csvPath = path.join(process.cwd(), 'data/amenities/Great_Homes_200_Amenities_Cleaned.csv');
  const csvRaw = fs.readFileSync(csvPath, 'utf8');
  const parsed = parseAmenitiesCsv(csvRaw);
  assert.equal(parsed.fatalError, undefined, `Unexpected CSV parse error: ${parsed.fatalError}`);
  assert.equal(parsed.rows.length, 200, `Expected 200 CSV rows, got ${parsed.rows.length}`);

  const evaluation = evaluateBulkImportRows(parsed.rows, EXISTING_PREVIEW_AMENITIES);
  assert.equal(evaluation.summary.totalRows, 200);
  assert.equal(evaluation.summary.validationErrorCount, 0, 'Expected 0 validation errors in cleaned CSV');
  assert.equal(evaluation.summary.exactDuplicateCount, 1, 'Expected exactly 1 exact duplicate (Swimming Pool)');
  assert.equal(evaluation.summary.semanticOverlapCount, 3, 'Expected 3 semantic overlaps (Equipped Gym, Grand Clubhouse, Landscaped Gardens)');
  assert.equal(evaluation.summary.readyCount, 196, 'Expected 196 clean ready-to-import rows');

  // Verify approved special-case decisions
  const rowPool = evaluation.rows.find((r) => r.slug === 'swimming-pool');
  assert.equal(rowPool?.status, 'EXACT_DUPLICATE');
  assert.equal(rowPool?.selectedByDefault, false);

  const rowGym = evaluation.rows.find((r) => r.slug === 'equipped-gym');
  assert.equal(rowGym?.status, 'SEMANTIC_OVERLAP');
  assert.equal(rowGym?.selectedByDefault, true);

  const rowClub = evaluation.rows.find((r) => r.slug === 'grand-clubhouse');
  assert.equal(rowClub?.status, 'SEMANTIC_OVERLAP');
  assert.equal(rowClub?.selectedByDefault, true);

  const rowGardens = evaluation.rows.find((r) => r.slug === 'landscaped-gardens-enclave');
  assert.equal(rowGardens?.category, 'OUTDOOR');
  assert.equal(rowGardens?.status, 'SEMANTIC_OVERLAP');

  const rowDaycare = evaluation.rows.find((r) => r.slug === 'daycare-and-nursing-room');
  assert.equal(rowDaycare?.icon, 'heart-handshake');
  const rowNursing = evaluation.rows.find((r) => r.slug === 'nursing-and-baby-care-room');
  assert.equal(rowNursing?.icon, 'baby');

  console.log('PASS [3/9] Cleaned 200-record CSV validated (0 errors, 1 exact duplicate, 3 overlaps, 196 ready)');
  passed++;

  // TEST 4: Exact category distribution matches approved totals
  assert.deepEqual(evaluation.summary.categoryDistribution, {
    OUTDOOR: 41,
    INDOOR: 12,
    CLUBHOUSE: 20,
    COMMUNITY: 18,
    FITNESS: 27,
    WELLNESS: 21,
    SECURITY: 21,
    ECO: 16,
    GENERAL: 24,
  });
  console.log('PASS [4/9] Category distribution matches canonical 9-category taxonomy exactly');
  passed++;

  // TEST 5: Canonical submission slug aliases & LIFESTYLE normalization
  assert.equal(resolveCanonicalAmenitySlug('childrens-play-area'), 'children-play-area');
  assert.equal(resolveCanonicalAmenitySlug('intercom-facility'), 'intercom');
  assert.equal(resolveCanonicalAmenitySlug('firefighting-system'), 'fire-safety');
  assert.equal(resolveCanonicalAmenitySlug('100-percent-dg-power-backup'), 'power-backup');
  assert.equal(resolveCanonicalAmenitySlug('high-speed-elevators'), 'lift-elevator');
  assert.ok(getEquivalentAmenitySlugs('power-backup').includes('100-percent-dg-power-backup'));
  assert.ok(getEquivalentAmenitySlugs('lift-elevator').includes('high-speed-elevators'));
  assert.equal(normalizeAmenityCategory('LIFESTYLE'), 'COMMUNITY');
  assert.equal(isValidAmenityCategory('LIFESTYLE'), false);
  for (const cat of CANONICAL_AMENITY_CATEGORIES) {
    assert.equal(isValidAmenityCategory(cat), true);
  }
  console.log('PASS [5/9] All 5 canonical submission slug aliases & LIFESTYLE normalization verified');
  passed++;

  // TEST 6: Strict Bulk Import RBAC (SUPER_ADMIN & ADMIN ONLY)
  assert.equal(isRoleAllowedForAmenityBulkImport('SUPER_ADMIN'), true);
  assert.equal(isRoleAllowedForAmenityBulkImport('ADMIN'), true);
  assert.equal(isRoleAllowedForAmenityBulkImport('CONTENT_MANAGER'), false);
  assert.equal(isRoleAllowedForAmenityBulkImport('PROPERTY_MANAGER'), false);
  assert.equal(isRoleAllowedForAmenityBulkImport('VERIFICATION_EXECUTIVE'), false);
  assert.equal(isRoleAllowedForAmenityBulkImport('SALES'), false);
  assert.equal(isRoleAllowedForAmenityBulkImport(null), false);
  console.log('PASS [6/9] Bulk import RBAC strictly restricts access to SUPER_ADMIN & ADMIN only');
  passed++;

  // TEST 7: Malformed CSV & validation error rejection
  const badCsv = `Amenity Name,Canonical Category,Proposed Slug,Proposed Icon Key
Valid Row,OUTDOOR,valid-row,trees
Duplicate In Batch,OUTDOOR,valid-row,trees
Invalid Cat,LIFESTYLE,bad-cat,trees
Invalid Icon,GENERAL,bad-icon,not-a-lucide-icon`;
  const parsedBad = parseAmenitiesCsv(badCsv);
  assert.equal(parsedBad.fatalError, undefined);
  const evalBad = evaluateBulkImportRows(parsedBad.rows, EXISTING_PREVIEW_AMENITIES);
  assert.equal(evalBad.summary.readyCount, 1);
  assert.equal(evalBad.summary.validationErrorCount, 3);

  const unclosedCsv = `Amenity Name,Canonical Category,Proposed Icon Key\n"Broken Quote,OUTDOOR,trees`;
  const parsedUnclosed = parseAmenitiesCsv(unclosedCsv);
  assert.ok(parsedUnclosed.fatalError?.includes('unclosed quoted field'));
  console.log('PASS [7/9] CSV error detection (in-batch duplicates, invalid category/icon, unclosed quote) verified');
  passed++;

  // TEST 8: In-memory idempotent bulk creation & re-run safety (ZERO DB WRITES)
  const memRepo = new AmenityRepositoryMemory();
  for (const seed of EXISTING_PREVIEW_AMENITIES) {
    await memRepo.create({
      name: seed.name,
      slug: seed.slug,
      category: seed.category,
      icon: seed.icon,
    });
  }
  const importable = evaluation.rows
    .filter((r) => r.status === 'READY_TO_IMPORT' || r.status === 'SEMANTIC_OVERLAP')
    .map((r) => ({
      name: r.name,
      slug: r.slug,
      category: r.category,
      icon: r.icon,
    }));

  const firstRun = await memRepo.createManyIdempotent(importable);
  assert.equal(firstRun.created.length, 199);
  assert.equal(firstRun.skippedSlugs.length, 0);

  const secondRun = await memRepo.createManyIdempotent(importable);
  assert.equal(secondRun.created.length, 0, 'Idempotent re-run must insert 0 duplicate rows');
  assert.equal(secondRun.skippedSlugs.length, 199);

  const allAfter = await memRepo.findAll();
  assert.equal(allAfter.length, 203, 'Expected 4 existing + 199 imported = 203 unique amenities');
  console.log('PASS [8/9] Idempotent transactional bulk create & re-run safety verified in memory (zero DB writes)');
  passed++;

  // TEST 9: Multi-entity delete protection counts (projects + resale + rental)
  const targetAmenity = allAfter[0];
  await memRepo.associateWithProject('proj-1', targetAmenity.id, true, 0);
  await memRepo.associateWithResale('resale-1', targetAmenity.id);
  await memRepo.associateWithRental('rental-1', targetAmenity.id);

  const singleCounts = await memRepo.getAssociationCounts(targetAmenity.id);
  assert.deepEqual(singleCounts, {
    projectCount: 1,
    resaleCount: 1,
    rentalCount: 1,
    totalCount: 3,
  });

  const groupedCounts = await memRepo.getAssociationCountsByAmenityIds([
    targetAmenity.id,
    allAfter[1].id,
  ]);
  assert.equal(groupedCounts.get(targetAmenity.id)?.totalCount, 3);
  assert.equal(groupedCounts.get(allAfter[1].id)?.totalCount, 0);

  const dupCanonical = detectAmenityDuplicateOrOverlap(
    { name: 'Intercom Facility', slug: 'intercom-facility' },
    [{ id: 'x', name: 'Intercom', slug: 'intercom', category: 'SECURITY', icon: 'phone' }]
  );
  assert.equal(dupCanonical.status, 'EXACT_DUPLICATE');

  console.log('PASS [9/9] Multi-entity association counts (project/resale/rental) & alias duplicate detection verified');
  passed++;

  console.log(`\nALL ${passed}/9 AMENITY CATALOGUE & BULK IMPORT TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
