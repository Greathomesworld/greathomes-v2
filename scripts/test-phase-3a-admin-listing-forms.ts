/**
 * Great Homes V2 — Phase 3A Admin Listing Forms & Structural Specs Verification Suite
 *
 * STRICTLY ISOLATED IN-MEMORY EXECUTION:
 * - Forces NODE_ENV=test, PERSISTENCE_PROVIDER=memory, clears DB URLs.
 * - Uses in-memory repositories only.
 * - ZERO database connections, ZERO migrations, ZERO Preview/Production mutations.
 */

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.DATABASE_URL;

import assert from 'node:assert/strict';
import {
  MIGRATION_0021_BOUNDS,
  formatNullableNumberForInput,
  formatTriStateBooleanForInput,
  isBuiltStructurePropertyType,
  isCornerPlotEligibleForDb,
  parseNullableNonNegativeFloatInput,
  parseNullablePositiveFloatInput,
  parseNullableWholeIntInput,
  parseTriStateBooleanInput,
  validateListingStructuralSpecs,
} from '../src/domain/properties/structuralSpecsValidation.ts';
import {
  ADMIN_FACING_OPTIONS,
  ADMIN_FLOOR_CATEGORY_OPTIONS,
  ADMIN_POSSESSION_OPTIONS_RENTAL,
  ADMIN_POSSESSION_OPTIONS_RESALE,
  ADMIN_PROPERTY_TYPE_OPTIONS,
  createEmptyStructuralSpecsState,
  isBhkApplicable,
  isPlotAreaVisible,
  parseAndValidateStructuralSpecsForm,
  reconcileTypologyForPropertyType,
  structuralSpecsFromAdminDto,
  validateAreasFormClient,
  validateBhkAndConfigurationClient,
} from '../src/components/admin/listings/listingFormTypes.ts';
import { ResaleListingService } from '../src/domain/projects/services/resaleService.ts';
import { RentalService } from '../src/domain/projects/services/rentalService.ts';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository.ts';
import { projectRepository } from '../src/infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../src/infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { developerRepository } from '../src/infrastructure/repositories/memory/developerRepositoryMemory.ts';

resaleListingRepository.enableTestMemoryPersistence(true);
rentalListingRepository.enableTestMemoryPersistence(true);

const resaleService = new ResaleListingService(resaleListingRepository);
const rentalService = new RentalService(rentalListingRepository);

let VALID_LOC_UUID = '';
let VALID_PROJ_UUID = '';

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
    console.error('       ', err instanceof Error ? err.stack || err.message : err);
  }
}

async function seedIsolatedGeography() {
  const loc = await locationRepository.create({
    name: 'Salt Lake Sector V',
    slug: 'salt-lake-sector-v-kolkata',
    type: 'LOCALITY',
    city: 'Kolkata',
    isActive: true,
  } as any);
  VALID_LOC_UUID = loc.id;

  const dev = await developerRepository.create({
    name: 'Merlin Group Phase3A',
    slug: 'merlin-group-phase3a',
    status: 'PUBLISHED',
  } as any);
  await developerRepository.update(dev.id, { status: 'PUBLISHED' } as any);

  const proj = await projectRepository.create({
    name: 'Merlin Rise Phase3A',
    slug: 'merlin-rise-phase3a',
    developerId: dev.id,
    locationId: VALID_LOC_UUID,
    lifecycleStatus: 'PUBLISHED',
  } as any);
  await projectRepository.update(proj.id, { lifecycleStatus: 'PUBLISHED' } as any);
  VALID_PROJ_UUID = proj.id;
}

async function run() {
  console.log('\n=== PHASE 3A: ADMIN LISTING FORMS & STRUCTURAL SPECS TEST SUITE ===\n');
  await seedIsolatedGeography();

  console.log('1. Structural Specs Validation Bounds & Property-Type Rules');

  await test('validates exact Migration 0021 bounds for built structures', () => {
    assert.equal(MIGRATION_0021_BOUNDS.bathroomCount.min, 1);
    assert.equal(MIGRATION_0021_BOUNDS.bathroomCount.max, 20);
    assert.equal(MIGRATION_0021_BOUNDS.balconyCount.min, 0);
    assert.equal(MIGRATION_0021_BOUNDS.balconyCount.max, 20);
    assert.equal(MIGRATION_0021_BOUNDS.coveredParking.min, 0);
    assert.equal(MIGRATION_0021_BOUNDS.coveredParking.max, 20);
    assert.equal(MIGRATION_0021_BOUNDS.openParking.min, 0);
    assert.equal(MIGRATION_0021_BOUNDS.openParking.max, 20);
    assert.equal(MIGRATION_0021_BOUNDS.propertyAgeYears.min, 0);
    assert.equal(MIGRATION_0021_BOUNDS.propertyAgeYears.max, 200);
    assert.equal(MIGRATION_0021_BOUNDS.totalFloors.min, 1);
    assert.equal(MIGRATION_0021_BOUNDS.totalFloors.max, 200);
    assert.equal(MIGRATION_0021_BOUNDS.headlineMaxLength, 200);

    const minOk = validateListingStructuralSpecs({
      propertyType: 'VILLA',
      mode: 'CREATE',
      input: {
        bathroomCount: 1,
        balconyCount: 0,
        coveredParking: 0,
        openParking: 0,
        propertyAgeYears: 0,
        totalFloors: 1,
        isCornerPlot: false,
        headline: 'A',
      },
    });
    assert.equal(minOk.valid, true);
    assert.equal(minOk.values.bathroomCount, 1);
    assert.equal(minOk.values.balconyCount, 0);
    assert.equal(minOk.values.coveredParking, 0);
    assert.equal(minOk.values.openParking, 0);
    assert.equal(minOk.values.propertyAgeYears, 0);
    assert.equal(minOk.values.totalFloors, 1);
    assert.equal(minOk.values.isCornerPlot, false);
    assert.equal(minOk.values.headline, 'A');

    const maxHeadline = 'H'.repeat(200);
    const maxOk = validateListingStructuralSpecs({
      propertyType: 'INDEPENDENT_HOUSE',
      mode: 'CREATE',
      input: {
        bathroomCount: 20,
        balconyCount: 20,
        coveredParking: 20,
        openParking: 20,
        propertyAgeYears: 200,
        totalFloors: 200,
        isCornerPlot: true,
        headline: `  ${maxHeadline}  `,
      },
    });
    assert.equal(maxOk.valid, true);
    assert.equal(maxOk.values.headline, maxHeadline);
    assert.equal(maxOk.values.isCornerPlot, true);

    const badRes = validateListingStructuralSpecs({
      propertyType: 'APARTMENT',
      mode: 'CREATE',
      input: {
        bathroomCount: 0,
        balconyCount: -1,
        coveredParking: 21,
        openParking: 1.5,
        propertyAgeYears: 201,
        totalFloors: 0,
        isCornerPlot: true,
        headline: 'X'.repeat(201),
      },
    });
    assert.equal(badRes.valid, false);
    assert.ok(badRes.fieldErrors.bathroomCount);
    assert.ok(badRes.fieldErrors.balconyCount);
    assert.ok(badRes.fieldErrors.coveredParking);
    assert.ok(badRes.fieldErrors.openParking);
    assert.ok(badRes.fieldErrors.propertyAgeYears);
    assert.ok(badRes.fieldErrors.totalFloors);
    assert.ok(badRes.fieldErrors.isCornerPlot);
    assert.ok(badRes.fieldErrors.headline);

    const bath21 = validateListingStructuralSpecs({
      propertyType: 'VILLA',
      mode: 'CREATE',
      input: { bathroomCount: 21 },
    });
    assert.equal(bath21.valid, false);

    const blankHeadline = validateListingStructuralSpecs({
      propertyType: 'FLAT',
      mode: 'CREATE',
      input: { headline: '    ' },
    });
    assert.equal(blankHeadline.valid, true);
    assert.equal(blankHeadline.values.headline, null);
  });

  await test('enforces Plot structural rules and Corner Plot eligibility per Migration 0021', () => {
    assert.equal(isBuiltStructurePropertyType('PLOT'), false);
    assert.equal(isBuiltStructurePropertyType('APARTMENT'), true);
    assert.equal(isBuiltStructurePropertyType('FLAT'), true);
    assert.equal(isBuiltStructurePropertyType('VILLA'), true);
    assert.equal(isBuiltStructurePropertyType('INDEPENDENT_HOUSE'), true);
    assert.equal(isBuiltStructurePropertyType('DUPLEX'), true);
    assert.equal(isBuiltStructurePropertyType('PENTHOUSE'), true);

    assert.equal(isCornerPlotEligibleForDb('PLOT'), true);
    assert.equal(isCornerPlotEligibleForDb('VILLA'), true);
    assert.equal(isCornerPlotEligibleForDb('INDEPENDENT_HOUSE'), true);
    assert.equal(isCornerPlotEligibleForDb('APARTMENT'), false);
    assert.equal(isCornerPlotEligibleForDb('FLAT'), false);
    assert.equal(isCornerPlotEligibleForDb('DUPLEX'), false);
    assert.equal(isCornerPlotEligibleForDb('PENTHOUSE'), false);

    const plotOk = validateListingStructuralSpecs({
      propertyType: 'PLOT',
      mode: 'CREATE',
      input: { isCornerPlot: true, headline: 'East-facing corner plot' },
    });
    assert.equal(plotOk.valid, true);

    const plotRejectsBuilt = validateListingStructuralSpecs({
      propertyType: 'PLOT',
      mode: 'CREATE',
      input: {
        bathroomCount: 2,
        balconyCount: 0,
        coveredParking: 1,
        openParking: 1,
        propertyAgeYears: 0,
        totalFloors: 2,
      },
    });
    assert.equal(plotRejectsBuilt.valid, false);
    assert.equal(Object.keys(plotRejectsBuilt.fieldErrors).length, 6);

    for (const pt of ['APARTMENT', 'FLAT', 'DUPLEX', 'PENTHOUSE'] as const) {
      const res = validateListingStructuralSpecs({
        propertyType: pt,
        mode: 'CREATE',
        input: { isCornerPlot: true },
      });
      assert.equal(res.valid, false, `Expected ${pt} to reject isCornerPlot=true`);
    }
  });

  console.log('2. Resale Service End-to-End (Create, Edit, Partial PATCH, Transitions, Isolation)');

  await test('Resale create + admin DTO + update preserve 0, false, and null accurately', async () => {
    const created = await resaleService.createListing({
      listingPartyType: 'OWNER',
      propertyType: 'VILLA',
      typology: 'VILLA',
      locationId: VALID_LOC_UUID,
      bedroomCount: 4.5,
      configuration: '4.5 BHK Garden Villa',
      carpetArea: 2800,
      builtUpArea: 3200,
      superBuiltUpArea: 3600,
      plotArea: 2200,
      askingPrice: 45000000,
      furnishing: 'SEMI_FURNISHED',
      facing: 'NORTH_EAST',
      floorCategory: 'GROUND_FLOOR',
      possession: 'READY',
      bathroomCount: 5,
      balconyCount: 0,
      coveredParking: 0,
      openParking: 2,
      propertyAgeYears: 0,
      totalFloors: 2,
      isCornerPlot: false,
      headline: '  Brand new 4.5 BHK Villa  ',
      ownerName: 'Anita Roy',
      ownerPhone: '+919830011223',
      internalNotes: 'Private seller instructions',
    });

    assert.equal(created.bathroomCount, 5);
    assert.equal(created.balconyCount, 0);
    assert.equal(created.coveredParking, 0);
    assert.equal(created.openParking, 2);
    assert.equal(created.propertyAgeYears, 0);
    assert.equal(created.totalFloors, 2);
    assert.equal(created.isCornerPlot, false);
    assert.equal(created.headline, 'Brand new 4.5 BHK Villa');

    const hydrated = structuralSpecsFromAdminDto(created);
    assert.equal(hydrated.bathroomCount, '5');
    assert.equal(hydrated.balconyCount, '0');
    assert.equal(hydrated.coveredParking, '0');
    assert.equal(hydrated.openParking, '2');
    assert.equal(hydrated.propertyAgeYears, '0');
    assert.equal(hydrated.totalFloors, '2');
    assert.equal(hydrated.isCornerPlot, 'false');
    assert.equal(hydrated.headline, 'Brand new 4.5 BHK Villa');

    // Partial PATCH of unrelated field preserves all 8 structural fields
    const afterPartial = await resaleService.updateListing(created.id, {
      askingPrice: 46500000,
    });
    assert.equal(afterPartial.askingPrice, 46500000);
    assert.equal(afterPartial.bathroomCount, 5);
    assert.equal(afterPartial.balconyCount, 0);
    assert.equal(afterPartial.coveredParking, 0);
    assert.equal(afterPartial.openParking, 2);
    assert.equal(afterPartial.propertyAgeYears, 0);
    assert.equal(afterPartial.totalFloors, 2);
    assert.equal(afterPartial.isCornerPlot, false);
    assert.equal(afterPartial.headline, 'Brand new 4.5 BHK Villa');

    // Explicit null clearing works cleanly
    const afterClear = await resaleService.updateListing(created.id, {
      balconyCount: null,
      isCornerPlot: true,
      headline: '   ',
    });
    assert.equal(afterClear.balconyCount, null);
    assert.equal(afterClear.isCornerPlot, true);
    assert.equal(afterClear.headline, null);
    assert.equal(afterClear.bathroomCount, 5);

    // Transitioning VILLA (with cornerPlot=true) -> APARTMENT clears isCornerPlot to null
    const afterToApt = await resaleService.updateListing(created.id, {
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      plotArea: null,
    });
    assert.equal(afterToApt.propertyType, 'APARTMENT');
    assert.equal(afterToApt.isCornerPlot, null);
    assert.equal(afterToApt.bathroomCount, 5);

    // Transitioning APARTMENT -> PLOT clears all 6 built-structure fields while accepting isCornerPlot=true
    const afterToPlot = await resaleService.updateListing(created.id, {
      propertyType: 'PLOT',
      typology: 'OTHER',
      bedroomCount: null,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: 2400,
      isCornerPlot: true,
      headline: 'Corner residential plot',
    });
    assert.equal(afterToPlot.propertyType, 'PLOT');
    assert.equal(afterToPlot.bathroomCount, null);
    assert.equal(afterToPlot.balconyCount, null);
    assert.equal(afterToPlot.coveredParking, null);
    assert.equal(afterToPlot.openParking, null);
    assert.equal(afterToPlot.propertyAgeYears, null);
    assert.equal(afterToPlot.totalFloors, null);
    assert.equal(afterToPlot.isCornerPlot, true);
    assert.equal(afterToPlot.headline, 'Corner residential plot');
  });

  await test('Resale rejects invalid structural specs and unknown/protected fields', async () => {
    await assert.rejects(
      () =>
        resaleService.createListing({
          listingPartyType: 'OWNER',
          propertyType: 'APARTMENT',
          typology: 'APARTMENT',
          projectId: VALID_PROJ_UUID,
          bedroomCount: 3,
          carpetArea: 1200,
          askingPrice: 12000000,
          bathroomCount: 25,
        }),
      /Bathroom Count/i
    );

    await assert.rejects(
      () =>
        resaleService.createListing({
          listingPartyType: 'OWNER',
          propertyType: 'PLOT',
          typology: 'OTHER',
          locationId: VALID_LOC_UUID,
          plotArea: 1800,
          askingPrice: 9000000,
          totalFloors: 2,
        }),
      /Total Floors/i
    );

    await assert.rejects(
      () =>
        resaleService.createListing({
          listingPartyType: 'OWNER',
          propertyType: 'FLAT',
          typology: 'APARTMENT',
          projectId: VALID_PROJ_UUID,
          bedroomCount: 2,
          carpetArea: 950,
          askingPrice: 8000000,
          isCornerPlot: true,
        }),
      /Corner Plot/i
    );

    await assert.rejects(
      () =>
        resaleService.createListing({
          listingPartyType: 'OWNER',
          propertyType: 'APARTMENT',
          typology: 'APARTMENT',
          projectId: VALID_PROJ_UUID,
          bedroomCount: 2,
          carpetArea: 950,
          askingPrice: 8000000,
          lifecycleStatus: 'PUBLISHED',
        } as any),
      /System-managed field|cannot be modified/i
    );
  });

  await test('Public Resale DTO remains completely isolated from PII/Admin fields while allow-listing Migration 0021 structural fields', async () => {
    const created = await resaleService.createListing({
      listingPartyType: 'OWNER',
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      projectId: VALID_PROJ_UUID,
      bedroomCount: 3,
      carpetArea: 1300,
      askingPrice: 15000000,
      bathroomCount: 3,
      balconyCount: 2,
      coveredParking: 1,
      openParking: 0,
      propertyAgeYears: 4,
      totalFloors: 18,
      isCornerPlot: null,
      headline: 'Admin headline only for Phase 3A',
      ownerName: 'Secret Owner',
      ownerPhone: '+919999988888',
      internalNotes: 'Admin secret note',
    });

    await resaleListingRepository.update(created.id, {
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
    });

    const pub = await resaleService.getPublicListingById(created.id);
    assert.ok(pub, 'Expected published listing to resolve publicly');
    assert.equal('ownerName' in (pub as any), false);
    assert.equal('ownerPhone' in (pub as any), false);
    assert.equal('internalNotes' in (pub as any), false);
    assert.equal('privatePhone' in (pub as any), false);
    assert.equal('privateEmail' in (pub as any), false);
    // Phase 4A.1: the 8 Migration 0021 structural fields are safely allow-listed on PublicResaleListingDto
    assert.equal(pub.bathroomCount, 3);
    assert.equal(pub.balconyCount, 2);
    assert.equal(pub.coveredParking, 1);
    assert.equal(pub.openParking, 0);
    assert.equal(pub.propertyAgeYears, 4);
    assert.equal(pub.totalFloors, 18);
    assert.equal(pub.isCornerPlot, null);
    assert.equal(pub.headline, 'Admin headline only for Phase 3A');
  });

  console.log('3. Rental Service End-to-End (Create, Edit, Partial PATCH, Transitions, Isolation)');

  await test('Rental create + admin DTO + update preserve 0, false, null, and rental terms', async () => {
    const created = await rentalService.createListing({
      listingPartyType: 'OWNER',
      propertyType: 'INDEPENDENT_HOUSE',
      typology: 'BUNGALOW',
      locationId: VALID_LOC_UUID,
      bedroomCount: 3,
      configuration: '3 BHK Bungalow',
      carpetArea: 1900,
      builtUpArea: 2200,
      superBuiltUpArea: 2400,
      plotArea: 2000,
      monthlyRent: 65000,
      maintenance: 0,
      securityDeposit: 0,
      leaseDuration: null,
      noticePeriod: null,
      furnishing: 'UNFURNISHED',
      facing: 'EAST',
      floorCategory: 'GROUND_FLOOR',
      possession: 'READY',
      bathroomCount: 3,
      balconyCount: 0,
      coveredParking: 1,
      openParking: 0,
      propertyAgeYears: 0,
      totalFloors: 2,
      isCornerPlot: true,
      headline: 'Quiet corner bungalow for long lease',
      ownerName: 'Debashis Sen',
      ownerPhone: '+919830044556',
      internalNotes: 'Zero maintenance included in rent',
    });

    assert.equal(created.maintenance, 0);
    assert.equal(created.securityDeposit, 0);
    assert.equal(created.leaseDuration, null);
    assert.equal(created.noticePeriod, null);
    assert.equal(created.bathroomCount, 3);
    assert.equal(created.balconyCount, 0);
    assert.equal(created.coveredParking, 1);
    assert.equal(created.openParking, 0);
    assert.equal(created.propertyAgeYears, 0);
    assert.equal(created.totalFloors, 2);
    assert.equal(created.isCornerPlot, true);
    assert.equal(created.headline, 'Quiet corner bungalow for long lease');

    const updated = await rentalService.updateListing(created.id, {
      monthlyRent: 68000,
    });
    assert.equal(updated.monthlyRent, 68000);
    assert.equal(updated.maintenance, 0);
    assert.equal(updated.securityDeposit, 0);
    assert.equal(updated.bathroomCount, 3);
    assert.equal(updated.balconyCount, 0);
    assert.equal(updated.coveredParking, 1);
    assert.equal(updated.openParking, 0);
    assert.equal(updated.propertyAgeYears, 0);
    assert.equal(updated.totalFloors, 2);
    assert.equal(updated.isCornerPlot, true);
    assert.equal(updated.headline, 'Quiet corner bungalow for long lease');

    const toDuplex = await rentalService.updateListing(created.id, {
      propertyType: 'DUPLEX',
      typology: 'DUPLEX',
      plotArea: null,
    });
    assert.equal(toDuplex.propertyType, 'DUPLEX');
    assert.equal(toDuplex.isCornerPlot, null);
    assert.equal(toDuplex.bathroomCount, 3);

    const toPlot = await rentalService.updateListing(created.id, {
      propertyType: 'PLOT',
      typology: 'OTHER',
      bedroomCount: null,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: 2100,
      isCornerPlot: false,
    });
    assert.equal(toPlot.propertyType, 'PLOT');
    assert.equal(toPlot.bathroomCount, null);
    assert.equal(toPlot.balconyCount, null);
    assert.equal(toPlot.coveredParking, null);
    assert.equal(toPlot.openParking, null);
    assert.equal(toPlot.propertyAgeYears, null);
    assert.equal(toPlot.totalFloors, null);
    assert.equal(toPlot.isCornerPlot, false);
  });

  await test('Rental rejects invalid structural specs and keeps Public Rental DTO isolated', async () => {
    await assert.rejects(
      () =>
        rentalService.createListing({
          listingPartyType: 'OWNER',
          propertyType: 'PENTHOUSE',
          typology: 'PENTHOUSE',
          projectId: VALID_PROJ_UUID,
          bedroomCount: 4,
          carpetArea: 2500,
          monthlyRent: 150000,
          totalFloors: 201,
        }),
      /Total Floors/i
    );

    const created = await rentalService.createListing({
      listingPartyType: 'OWNER',
      propertyType: 'PENTHOUSE',
      typology: 'PENTHOUSE',
      projectId: VALID_PROJ_UUID,
      bedroomCount: 4,
      carpetArea: 2500,
      monthlyRent: 150000,
      bathroomCount: 4,
      balconyCount: 3,
      coveredParking: 2,
      openParking: 1,
      propertyAgeYears: 2,
      totalFloors: 24,
      headline: 'Penthouse private admin headline',
      ownerPhone: '+919800000001',
      internalNotes: 'Do not expose publicly',
    });

    await rentalListingRepository.update(created.id, {
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
    });

    const pub = await rentalService.getPublicListingById(created.id);
    assert.ok(pub);
    assert.equal('ownerPhone' in (pub as any), false);
    assert.equal('internalNotes' in (pub as any), false);
    assert.equal('privatePhone' in (pub as any), false);
    // Phase 4A.1: the 8 Migration 0021 structural fields are safely allow-listed on PublicRentalListingDto
    assert.equal(pub.bathroomCount, 4);
    assert.equal(pub.balconyCount, 3);
    assert.equal(pub.coveredParking, 2);
    assert.equal(pub.openParking, 1);
    assert.equal(pub.propertyAgeYears, 2);
    assert.equal(pub.totalFloors, 24);
    assert.equal(pub.headline, 'Penthouse private admin headline');
  });

  console.log('4. Client Form Helpers Parity & Option Lists');

  await test('exposes complete canonical option sets across Create and Edit forms', () => {
    assert.deepEqual(
      ADMIN_PROPERTY_TYPE_OPTIONS.map((o) => o.value),
      ['APARTMENT', 'FLAT', 'VILLA', 'INDEPENDENT_HOUSE', 'DUPLEX', 'PENTHOUSE', 'PLOT']
    );
    assert.equal(ADMIN_FACING_OPTIONS.length, 9);
    assert.ok(ADMIN_FACING_OPTIONS.some((o) => o.value === 'UNKNOWN'));
    assert.equal(ADMIN_FLOOR_CATEGORY_OPTIONS.length, 5);
    assert.equal(ADMIN_POSSESSION_OPTIONS_RESALE.length, 4);
    assert.equal(ADMIN_POSSESSION_OPTIONS_RENTAL.length, 4);
  });

  await test('client structural parsing/formatting preserves 0, false, null and enforces Plot & bounds', () => {
    assert.equal(formatNullableNumberForInput(0), '0');
    assert.equal(formatNullableNumberForInput(null), '');
    assert.equal(formatTriStateBooleanForInput(true), 'true');
    assert.equal(formatTriStateBooleanForInput(false), 'false');
    assert.equal(formatTriStateBooleanForInput(null), '');
    assert.equal(parseTriStateBooleanInput('true'), true);
    assert.equal(parseTriStateBooleanInput('false'), false);
    assert.equal(parseTriStateBooleanInput(''), null);

    const zeroInt = parseNullableWholeIntInput('0', 'Balcony Count', 0, 20);
    assert.equal(zeroInt.ok, true);
    assert.equal(zeroInt.value, 0);

    const floatInt = parseNullableWholeIntInput('2.5', 'Bathroom Count', 1, 20);
    assert.equal(floatInt.ok, false);

    const negFloat = parseNullableNonNegativeFloatInput('0', 'Maintenance');
    assert.equal(negFloat.ok, true);
    assert.equal(negFloat.value, 0);

    const zeroPosFloat = parseNullablePositiveFloatInput('0', 'Carpet Area');
    assert.equal(zeroPosFloat.ok, false);

    const plotForm = {
      ...createEmptyStructuralSpecsState(),
      bathroomCount: '3',
      totalFloors: '2',
      isCornerPlot: 'true' as const,
      headline: '  Corner Plot Headline  ',
    };
    const plotParsed = parseAndValidateStructuralSpecsForm('PLOT', plotForm);
    assert.equal(plotParsed.valid, true);
    assert.equal(plotParsed.payload.bathroomCount, null);
    assert.equal(plotParsed.payload.totalFloors, null);
    assert.equal(plotParsed.payload.isCornerPlot, true);
    assert.equal(plotParsed.payload.headline, 'Corner Plot Headline');

    const aptParsed = parseAndValidateStructuralSpecsForm('APARTMENT', {
      ...createEmptyStructuralSpecsState(),
      bathroomCount: '2',
      balconyCount: '0',
      isCornerPlot: 'true',
    });
    assert.equal(aptParsed.valid, true);
    assert.equal(aptParsed.payload.bathroomCount, 2);
    assert.equal(aptParsed.payload.balconyCount, 0);
    assert.equal(aptParsed.payload.isCornerPlot, null);
  });

  await test('client typology reconciliation, BHK validation, and area hierarchy parity', () => {
    assert.equal(reconcileTypologyForPropertyType('PLOT', 'APARTMENT'), 'OTHER');
    assert.equal(reconcileTypologyForPropertyType('VILLA', 'BUNGALOW'), 'BUNGALOW');
    assert.equal(reconcileTypologyForPropertyType('PENTHOUSE', 'STUDIO'), 'PENTHOUSE');
    assert.equal(isBhkApplicable('PLOT', 'OTHER'), false);
    assert.equal(isBhkApplicable('APARTMENT', 'STUDIO'), false);
    assert.equal(isBhkApplicable('APARTMENT', 'APARTMENT'), true);
    assert.equal(isPlotAreaVisible('PLOT', 'OTHER'), true);
    assert.equal(isPlotAreaVisible('VILLA', 'VILLA'), true);
    assert.equal(isPlotAreaVisible('INDEPENDENT_HOUSE', 'BUNGALOW'), true);
    assert.equal(isPlotAreaVisible('APARTMENT', 'APARTMENT'), false);

    const bhkOk = validateBhkAndConfigurationClient({
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCountRaw: '2.5',
      configurationRaw: '2.5 BHK + Study',
    });
    assert.equal(bhkOk.valid, true);
    assert.equal(bhkOk.bedroomCount, 2.5);
    assert.equal(bhkOk.configuration, '2.5 BHK + Study');

    const bhkBad = validateBhkAndConfigurationClient({
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCountRaw: '2.3',
      configurationRaw: '',
    });
    assert.equal(bhkBad.valid, false);

    const plotAreaMissing = validateAreasFormClient({
      propertyType: 'PLOT',
      typology: 'OTHER',
      carpetAreaRaw: '',
      builtUpAreaRaw: '',
      superBuiltUpAreaRaw: '',
      plotAreaRaw: '',
    });
    assert.equal(plotAreaMissing.valid, false);

    const plotAreaOk = validateAreasFormClient({
      propertyType: 'PLOT',
      typology: 'OTHER',
      carpetAreaRaw: '1200',
      builtUpAreaRaw: '',
      superBuiltUpAreaRaw: '',
      plotAreaRaw: '2400',
    });
    assert.equal(plotAreaOk.valid, true);
    assert.equal(plotAreaOk.carpetArea, null);
    assert.equal(plotAreaOk.plotArea, 2400);

    const legacyNullOk = validateAreasFormClient({
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      carpetAreaRaw: '',
      builtUpAreaRaw: '1400',
      superBuiltUpAreaRaw: '1600',
      plotAreaRaw: '',
      allowLegacyNullCarpetArea: true,
      existingCarpetArea: null,
    });
    assert.equal(legacyNullOk.valid, true);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
