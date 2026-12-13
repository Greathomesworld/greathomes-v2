/**
 * Great Homes V2 — Phase 2D Canonical Property Contract & Submission Remediation
 * Comprehensive Isolated Unit & Integration Regression Test Suite
 *
 * STRICTLY ISOLATED IN-MEMORY EXECUTION:
 * - Forces NODE_ENV=test, PERSISTENCE_PROVIDER=memory, clears DB URLs.
 * - Uses in-memory repositories & mock lookups only.
 * - ZERO database connections, ZERO migrations, ZERO Preview/Production mutations.
 */

// Enforce strict memory isolation BEFORE importing application modules
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.DATABASE_URL;

import assert from 'node:assert/strict';
import {
  ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE,
  CANONICAL_LISTING_MEDIA_CATEGORIES,
  isCornerPlotAllowedForClassification,
  isPlotAreaAllowedForClassification,
  isTypologyAllowedForPropertyType,
  isValidUuid,
  normalizeConfigurationName,
  normalizeFacingDirection,
  normalizeListingMediaCategory,
  resolveStandaloneLocationCase,
  validateCanonicalAreas,
  validateCanonicalBathroomCount,
} from '../src/domain/properties/canonicalContract.ts';
import {
  resolveAndValidateListingClassification,
  resolveProjectConfigurationId,
} from '../src/domain/projects/listingClassification.ts';
import {
  mapSubmissionToListingInput,
  recoverDeferredStructuralSpecsForMigration0021,
  resolveBathroomCountProvenance,
  resolveDeterministicBalconyCount,
  SubmissionMappingError,
} from '../src/domain/propertySubmission/mapSubmissionToListingInput.ts';
import {
  curatedDetailsPatchSchema,
  curatedLocationPatchSchema,
  mergeSubmissionPayloads,
  propertyDetailsPayloadSchema,
  validateConditionalPropertyRules,
  validateSubmissionForSubmit,
  validateWizardStep,
} from '../src/domain/propertySubmission/validation.ts';
import { PropertySubmissionRepository } from '../src/domain/propertySubmission/repository.ts';
import { ResaleListingService } from '../src/domain/projects/services/resaleService.ts';
import { RentalService } from '../src/domain/projects/services/rentalService.ts';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository.ts';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository.ts';
import { listLegacyProjectLocationConflicts } from '../src/domain/projects/services/listingIntegrityDiagnostics.ts';
import { projectRepository } from '../src/infrastructure/repositories/memory/projectRepositoryMemory.ts';
import { locationRepository } from '../src/infrastructure/repositories/memory/locationRepositoryMemory.ts';
import { developerRepository } from '../src/infrastructure/repositories/memory/developerRepositoryMemory.ts';

resaleListingRepository.enableTestMemoryPersistence(true);
rentalListingRepository.enableTestMemoryPersistence(true);

const UNKNOWN_LOC_UUID = '99999999-9999-4999-8999-999999999999';
const VALID_PROJ_CONFIG_UUID = '44444444-4444-4444-8444-444444444444';

let VALID_LOC_UUID = '';
let VALID_LOC_2_UUID = '';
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
  const loc1 = await locationRepository.create({
    name: 'New Town',
    slug: 'new-town-kolkata',
    type: 'LOCALITY',
    city: 'Kolkata',
    isActive: true,
  } as any);
  VALID_LOC_UUID = loc1.id;

  const loc2 = await locationRepository.create({
    name: 'Ballygunge',
    slug: 'ballygunge-kolkata',
    type: 'LOCALITY',
    city: 'Kolkata',
    isActive: true,
  } as any);
  VALID_LOC_2_UUID = loc2.id;

  const dev = await developerRepository.create({
    name: 'South City Projects',
    slug: 'south-city-projects-kolkata',
    status: 'PUBLISHED',
  } as any);
  await developerRepository.update(dev.id, { status: 'PUBLISHED' } as any);

  const proj = await projectRepository.create({
    name: 'South City Heritage',
    slug: 'south-city-heritage-kolkata',
    developerId: dev.id,
    locationId: VALID_LOC_UUID,
    lifecycleStatus: 'PUBLISHED',
  } as any);
  await projectRepository.update(proj.id, { lifecycleStatus: 'PUBLISHED' } as any);
  VALID_PROJ_UUID = proj.id;
}

async function runSuite() {
  await seedIsolatedGeography();

  const mockFindLocation = async (id: string) => {
    const loc = await locationRepository.findById(id);
    return loc ? { id: loc.id, name: loc.name, slug: loc.slug } : null;
  };
  const mockFindProject = async (id: string) => {
    const proj = await projectRepository.findById(id);
    return proj
      ? { id: proj.id, name: proj.name, slug: proj.slug, locationId: proj.locationId }
      : null;
  };

  console.log('\n=== Group 1: Classification, Fractional BHK & PropertyType x Typology Matrix ===');

  await test('Accepts fractional BHK (1.5, 2.5, 3.5) and rejects 0, 0.5, 2.25, 100', () => {
    for (const bhk of [1, 1.5, 2, 2.5, 3.5, 99.5]) {
      const resolved = resolveAndValidateListingClassification(
        {
          propertyType: 'APARTMENT',
          rawTypology: 'APARTMENT',
          rawBedroomCount: bhk,
        },
        Error
      );
      assert.equal(resolved.bedroomCount, bhk);
    }

    for (const invalidBhk of [0, 0.5, 2.25, 100, -1]) {
      assert.throws(
        () =>
          resolveAndValidateListingClassification(
            {
              propertyType: 'APARTMENT',
              rawTypology: 'APARTMENT',
              rawBedroomCount: invalidBhk,
            },
            Error
          ),
        /bedroom|BHK|increment|between 1/i
      );
    }
  });

  await test('STUDIO and PLOT enforce bedroomCount = null', () => {
    const studio = resolveAndValidateListingClassification(
      {
        propertyType: 'APARTMENT',
        rawTypology: 'STUDIO',
        rawBedroomCount: null,
      },
      Error
    );
    assert.equal(studio.typology, 'STUDIO');
    assert.equal(studio.bedroomCount, null);

    assert.throws(
      () =>
        resolveAndValidateListingClassification(
          {
            propertyType: 'APARTMENT',
            rawTypology: 'STUDIO',
            rawBedroomCount: 1,
          },
          Error
        ),
      /Studio/i
    );

    const plot = resolveAndValidateListingClassification(
      {
        propertyType: 'PLOT',
        rawTypology: 'OTHER',
        rawBedroomCount: null,
      },
      Error
    );
    assert.equal(plot.propertyType, undefined);
    assert.equal(plot.isPlot, true);
    assert.equal(plot.bedroomCount, null);
  });

  await test('Enforces PropertyType x Typology compatibility matrix', () => {
    assert.equal(isTypologyAllowedForPropertyType('APARTMENT', 'VILLA'), false);
    assert.equal(isTypologyAllowedForPropertyType('PLOT', 'APARTMENT'), false);
    assert.equal(isTypologyAllowedForPropertyType('DUPLEX', 'VILLA'), true);
    assert.equal(isTypologyAllowedForPropertyType('DUPLEX', 'BUNGALOW'), true);
    assert.ok(ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE.PLOT.includes('OTHER'));

    assert.throws(
      () =>
        resolveAndValidateListingClassification(
          {
            propertyType: 'APARTMENT',
            rawTypology: 'VILLA',
            rawBedroomCount: 3,
          },
          Error
        ),
      /not compatible|Allowed typologies/i
    );

    assert.throws(
      () =>
        resolveAndValidateListingClassification(
          {
            propertyType: 'PLOT',
            rawTypology: 'APARTMENT',
            rawBedroomCount: null,
          },
          Error
        ),
      /not compatible|Allowed typologies/i
    );
  });

  console.log('\n=== Group 2: Correction 1 — Configuration Name Never Auto-Generated ===');

  await test('Blank/omitted configuration resolves to null (never auto-generated BHK or Studio)', () => {
    assert.equal(normalizeConfigurationName(undefined, Error), null);
    assert.equal(normalizeConfigurationName(null, Error), null);
    assert.equal(normalizeConfigurationName('   ', Error), null);

    const res = resolveAndValidateListingClassification(
      {
        propertyType: 'APARTMENT',
        rawTypology: 'APARTMENT',
        rawBedroomCount: 2.5,
      },
      Error
    );
    assert.equal(res.configuration, null);

    const studio = resolveAndValidateListingClassification(
      {
        propertyType: 'APARTMENT',
        rawTypology: 'STUDIO',
        rawBedroomCount: null,
      },
      Error
    );
    assert.equal(studio.configuration, null);
  });

  await test('Preserves custom configuration text verbatim on omitted update & rejects >80 chars', () => {
    const custom = resolveAndValidateListingClassification(
      {
        propertyType: 'APARTMENT',
        rawTypology: 'APARTMENT',
        rawBedroomCount: 3,
        existing: {
          propertyType: 'APARTMENT',
          typology: 'APARTMENT',
          bedroomCount: 3,
          configuration: 'Tower B Corner Sky Suite',
        },
      },
      Error
    );
    assert.equal(custom.configuration, 'Tower B Corner Sky Suite');

    assert.throws(
      () => normalizeConfigurationName('A'.repeat(81), Error),
      /80 characters/i
    );
  });

  await test('Configuration name is independent of projectConfigurationId', () => {
    const res = resolveAndValidateListingClassification(
      {
        propertyType: 'APARTMENT',
        rawTypology: 'APARTMENT',
        rawBedroomCount: 2.5,
        rawConfiguration: 'Park-Facing 2.5 BHK Study',
      },
      Error
    );
    const configId = resolveProjectConfigurationId(
      {
        effectiveProjectId: VALID_PROJ_UUID,
        rawProjectConfigurationId: VALID_PROJ_CONFIG_UUID,
        projectConfigurations: [{ id: VALID_PROJ_CONFIG_UUID }],
      },
      Error
    );
    assert.equal(res.configuration, 'Park-Facing 2.5 BHK Study');
    assert.equal(configId, VALID_PROJ_CONFIG_UUID);
  });

  console.log('\n=== Group 3: Decision 4 / Correction 2 — 4-Case Standalone Locality Validation ===');

  await test('resolveStandaloneLocationCase distinguishes Cases A, B, C, D strictly', async () => {
    assert.equal(isValidUuid(VALID_LOC_UUID, false), true);
    assert.equal(isValidUuid('not-a-uuid', false), false);

    assert.equal(
      (await resolveStandaloneLocationCase(null, mockFindLocation)).case,
      'CASE_A_CUSTOM_LOCALITY'
    );
    assert.equal(
      (await resolveStandaloneLocationCase('   ', mockFindLocation)).case,
      'CASE_A_CUSTOM_LOCALITY'
    );
    assert.equal(
      (await resolveStandaloneLocationCase('not-a-uuid', mockFindLocation)).case,
      'CASE_B_INVALID_UUID'
    );
    assert.equal(
      (await resolveStandaloneLocationCase(UNKNOWN_LOC_UUID, mockFindLocation)).case,
      'CASE_C_NOT_FOUND'
    );
    assert.equal(
      (await resolveStandaloneLocationCase(VALID_LOC_UUID, mockFindLocation)).case,
      'CASE_D_CANONICAL_VERIFIED'
    );
  });

  await test('ResaleService enforces Cases A/B/C/D including SUPER_ADMIN fail-closed on B & C', async () => {
    const svc = new ResaleListingService();
    const basePayload = {
      propertyType: 'APARTMENT' as const,
      typology: 'APARTMENT' as const,
      bedroomCount: 3,
      carpetArea: 1200,
      askingPrice: 12000000,
      listingPartyType: 'OWNER' as const,
      ownerName: 'Anita Roy',
      ownerPhone: '+919876543210',
    };

    // Case A as regular ADMIN -> REJECTED
    await assert.rejects(
      () =>
        svc.createListing(
          { ...basePayload, locationId: null, customLocalityDisplay: 'Unlisted Pocket' },
          { actor: { id: 'staff_admin', role: 'ADMIN' } }
        ),
      /CANONICAL_LOCALITY_REQUIRED|canonical locality/i
    );

    // Case A as SUPER_ADMIN with short reason -> REJECTED
    await assert.rejects(
      () =>
        svc.createListing(
          { ...basePayload, locationId: null, customLocalityDisplay: 'Unlisted Pocket' },
          {
            actor: { id: 'staff_super', role: 'SUPER_ADMIN' },
            customLocalityException: {
              authorized: true,
              reason: 'too short',
            },
          }
        ),
      /10 characters|reason/i
    );

    // Case A as SUPER_ADMIN with valid audited exception -> ACCEPTED with locationId = null
    const caseAListing = await svc.createListing(
      { ...basePayload, locationId: null, customLocalityDisplay: 'Emerging New Town Pocket' },
      {
        actor: { id: 'staff_super', role: 'SUPER_ADMIN' },
        customLocalityException: {
          authorized: true,
          reason: 'Verified emerging micro-locality pending canonical taxonomy addition.',
        },
      }
    );
    assert.equal(caseAListing.locationId, null);
    assert.equal(caseAListing.projectId, null);
    assert.equal(caseAListing.customLocalityDisplay, 'Emerging New Town Pocket');

    // Case B ('not-a-uuid') EVEN AS SUPER_ADMIN with exception -> MUST REJECT
    await assert.rejects(
      () =>
        svc.createListing(
          { ...basePayload, locationId: 'not-a-uuid', customLocalityDisplay: 'Anything' },
          {
            actor: { id: 'staff_super', role: 'SUPER_ADMIN' },
            customLocalityException: {
              authorized: true,
              reason: 'Attempting to bypass Case B invalid UUID check.',
            },
          }
        ),
      /INVALID_LOCATION_ID_FORMAT|UUID/i
    );

    // Case C (valid UUID not found) EVEN AS SUPER_ADMIN with exception -> MUST REJECT
    await assert.rejects(
      () =>
        svc.createListing(
          { ...basePayload, locationId: UNKNOWN_LOC_UUID, customLocalityDisplay: 'Anything' },
          {
            actor: { id: 'staff_super', role: 'SUPER_ADMIN' },
            customLocalityException: {
              authorized: true,
              reason: 'Attempting to bypass Case C missing location check.',
            },
          }
        ),
      /LOCATION_NOT_FOUND|does not exist|not found/i
    );

    // Case D (valid existing UUID) -> ACCEPTED
    const caseDListing = await svc.createListing(
      { ...basePayload, locationId: VALID_LOC_UUID, customLocalityDisplay: 'New Town Action Area II' },
      { actor: { id: 'staff_admin', role: 'ADMIN' } }
    );
    assert.equal(caseDListing.locationId, VALID_LOC_UUID);
    assert.equal(caseDListing.projectId, null);
    assert.equal(caseDListing.configuration, null);
  });

  console.log('\n=== Group 4: Correction 5 + Final Sign-Off — Provenance-Aware Bathroom Count ===');

  await test('validateCanonicalBathroomCount enforces CUSTOMER (1..10), STAFF/ADMIN (1..30), PLOT (null)', () => {
    const nullOk = validateCanonicalBathroomCount({
      bathroomCount: null,
      propertyType: 'APARTMENT',
      provenance: 'CUSTOMER_SUBMITTED',
    });
    assert.equal(nullOk.valid, true);
    assert.equal(nullOk.valid && nullOk.value, null);

    const tenOk = validateCanonicalBathroomCount({
      bathroomCount: 10,
      propertyType: 'APARTMENT',
      provenance: 'CUSTOMER_SUBMITTED',
    });
    assert.equal(tenOk.valid, true);
    assert.equal(tenOk.valid && tenOk.value, 10);

    const zeroFail = validateCanonicalBathroomCount({
      bathroomCount: 0,
      propertyType: 'APARTMENT',
      provenance: 'CUSTOMER_SUBMITTED',
    });
    assert.equal(zeroFail.valid, false);

    const elevenCustomerFail = validateCanonicalBathroomCount({
      bathroomCount: 11,
      propertyType: 'APARTMENT',
      provenance: 'CUSTOMER_SUBMITTED',
    });
    assert.equal(elevenCustomerFail.valid, false);

    const eighteenStaffOk = validateCanonicalBathroomCount({
      bathroomCount: 18,
      propertyType: 'INDEPENDENT_HOUSE',
      provenance: 'STAFF_CURATED',
    });
    assert.equal(eighteenStaffOk.valid, true);
    assert.equal(eighteenStaffOk.valid && eighteenStaffOk.value, 18);

    const thirtyOneStaffFail = validateCanonicalBathroomCount({
      bathroomCount: 31,
      propertyType: 'INDEPENDENT_HOUSE',
      provenance: 'STAFF_CURATED',
    });
    assert.equal(thirtyOneStaffFail.valid, false);

    const plotNonNullFail = validateCanonicalBathroomCount({
      bathroomCount: 1,
      propertyType: 'PLOT',
      provenance: 'ADMIN_DIRECT',
    });
    assert.equal(plotNonNullFail.valid, false);
  });

  await test('Unverified curatedPayload bathroomCount=15 WITHOUT authorized staff review event MUST FAIL', async () => {
    const provenance = resolveBathroomCountProvenance(
      { details: { bathroomCount: 6 } },
      { details: { bathroomCount: 15 } },
      []
    );
    assert.equal(provenance, 'CUSTOMER_SUBMITTED');

    await assert.rejects(
      () =>
        mapSubmissionToListingInput({
          submission: {
            id: 'sub_unverified_bath',
            listingType: 'RESALE',
            listingSource: 'OWNER',
            payload: {
              propertyType: 'INDEPENDENT_HOUSE',
              location: {
                city: 'Kolkata',
                locality: 'Ballygunge',
                locationId: VALID_LOC_2_UUID,
                address: 'Private House 44, Ballygunge',
              },
              details: {
                bedroomCount: 6,
                bathroomCount: 6,
                carpetArea: 3200,
                askingPrice: 55000000,
              },
            },
            curatedPayload: {
              details: {
                bathroomCount: 15,
              },
            },
          },
          reviews: [], // No authorized EDIT_CURATED audit event!
          mediaAssets: [],
          availableAmenities: [],
          findProjectById: mockFindProject,
          findLocationById: mockFindLocation,
          actor: { id: 'staff_admin', role: 'ADMIN' },
        }),
      (err: any) =>
        err instanceof SubmissionMappingError &&
        err.code === 'INVALID_BATHROOM_COUNT' &&
        /10|staff curation/i.test(err.message)
    );
  });

  await test('Verified staff curation review event allows bathroomCount=15 on publish', async () => {
    const mapped = await mapSubmissionToListingInput({
      submission: {
        id: 'sub_verified_bath',
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          propertyType: 'INDEPENDENT_HOUSE',
          location: {
            city: 'Kolkata',
            locality: 'Ballygunge',
            locationId: VALID_LOC_2_UUID,
            address: 'Private Mansion 44, Ballygunge',
          },
          details: {
            bedroomCount: 6,
            bathroomCount: 10,
            carpetArea: 4800,
            askingPrice: 95000000,
          },
        },
        curatedPayload: {
          details: {
            bathroomCount: 15,
          },
        },
      },
      reviews: [
        {
          eventType: 'EDIT_CURATED',
          staffUserId: 'staff_verif_1',
          createdAt: new Date().toISOString(),
          metadata: {
            staffRole: 'VERIFICATION_EXECUTIVE',
            fieldChanges: [
              { field: 'details.bathroomCount', before: 10, after: 15 },
            ],
          },
        },
      ],
      mediaAssets: [],
      availableAmenities: [],
      findProjectById: mockFindProject,
      findLocationById: mockFindLocation,
      actor: { id: 'staff_admin', role: 'ADMIN' },
    });

    assert.equal(mapped.bathroomCountProvenance, 'STAFF_CURATED');
    assert.equal(mapped.deferredAuditMetadata?.code, 'PRE_0021_STRUCTURAL_SPECS_DEFERRED');
    assert.equal(mapped.deferredAuditMetadata?.fields.bathroomCount, 15);
    assert.equal(mapped.deferredAuditMetadata?.fields.bathroomCountProvenance, 'STAFF_CURATED');
    assert.equal(mapped.configuration, null);
  });

  console.log('\n=== Group 5: Decision 2 — Area Policy & Legacy NULL Carpet Area Transition ===');

  await test('New non-Plot without carpetArea rejected; plotArea disallowed on APARTMENT, allowed on INDEPENDENT_HOUSE', () => {
    const missingCarpet = validateCanonicalAreas({
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      carpetArea: null,
      builtUpArea: 1400,
      superBuiltUpArea: 1600,
      plotArea: null,
    });
    assert.equal(missingCarpet.valid, false);
    assert.ok(missingCarpet.fieldErrors.carpetArea);

    const aptPlotArea = validateCanonicalAreas({
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      carpetArea: 1100,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: 2000,
    });
    assert.equal(aptPlotArea.valid, false);
    assert.ok(aptPlotArea.fieldErrors.plotArea);

    const houseAreas = validateCanonicalAreas({
      propertyType: 'INDEPENDENT_HOUSE',
      typology: 'BUNGALOW',
      carpetArea: 2200,
      builtUpArea: 2600,
      superBuiltUpArea: null,
      plotArea: 3600,
    });
    assert.equal(houseAreas.valid, true);
    assert.equal(houseAreas.carpetArea, 2200);
    assert.equal(houseAreas.plotArea, 3600);
    assert.equal(isPlotAreaAllowedForClassification('DUPLEX', 'VILLA'), true);
    assert.equal(isPlotAreaAllowedForClassification('DUPLEX', 'APARTMENT'), false);
  });

  await test('Legacy NULL carpetArea row remains editable for unrelated fields, emits Admin warning only, cannot clear once populated, and gates publish unless SUPER_ADMIN audited exception', async () => {
    const svc = new ResaleListingService();
    const legacyId = 'resale_legacy_null_carpet_01';
    const legacySlug = 'ballygunge-heritage-null-carpet-resale';
    await resaleListingRepository.create({
      id: legacyId,
      slug: legacySlug,
      projectId: VALID_PROJ_UUID,
      locationId: null,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 3,
      configuration: null,
      carpetArea: null,
      builtUpArea: 1450,
      superBuiltUpArea: 1650,
      askingPrice: 9500000,
      lifecycleStatus: 'PAUSED',
      verificationStatus: 'VERIFIED',
      listingPartyType: 'OWNER',
      ownerName: 'Legacy Owner',
      ownerPhone: '+919800000001',
    } as any);

    // 1. Unrelated PATCH (askingPrice) succeeds while carpetArea remains null
    const updated = await svc.updateListing(
      legacyId,
      { askingPrice: 9800000 },
      { actor: { id: 'staff_admin', role: 'ADMIN' } }
    );
    assert.equal(updated.askingPrice, 9800000);
    assert.equal(updated.carpetArea, null);
    assert.ok(updated.legacyWarnings?.includes('MISSING_CARPET_AREA_REQUIRES_REMEDIATION'));

    // 2. Normal ADMIN cannot publish without carpetArea
    await assert.rejects(
      () =>
        svc.transitionLifecycle(legacyId, 'PUBLISHED', {
          actor: { id: 'staff_admin', role: 'ADMIN' },
        }),
      /carpetArea|Carpet area/i
    );

    // 3. SUPER_ADMIN CAN publish with audited legacyCarpetAreaException (reason >= 10 chars)
    const published = await svc.transitionLifecycle(legacyId, 'PUBLISHED', {
      actor: { id: 'staff_super', role: 'SUPER_ADMIN' },
      legacyCarpetAreaException: {
        authorized: true,
        reason: 'Legacy pre-2D listing verified manually via builder floor plan; carpet area remediation queued.',
      },
    });
    assert.equal(published.lifecycleStatus, 'PUBLISHED');

    // 4. Public DTO NEVER leaks legacyWarnings
    const publicDto = await svc.getPublicListingBySlug(legacySlug);
    assert.ok(publicDto);
    assert.equal('legacyWarnings' in publicDto, false);

    // 5. Once populated, clearing carpetArea back to null is REJECTED
    const populated = await svc.updateListing(
      legacyId,
      { carpetArea: 1180 },
      { actor: { id: 'staff_admin', role: 'ADMIN' } }
    );
    assert.equal(populated.carpetArea, 1180);
    assert.ok(!populated.legacyWarnings?.includes('MISSING_CARPET_AREA_REQUIRES_REMEDIATION'));

    await assert.rejects(
      () =>
        svc.updateListing(
          legacyId,
          { carpetArea: null },
          { actor: { id: 'staff_admin', role: 'ADMIN' } }
        ),
      /carpetArea|cannot be cleared|required/i
    );
  });

  console.log('\n=== Group 6: Decision 3 / Correction 3 — Corner Plot Independence ===');

  await test('Direct Admin facing=CORNER_PLOT rejected; legacy submission facing=CORNER_PLOT converts safely on eligible types & rejects on APARTMENT', async () => {
    const directCorner = normalizeFacingDirection('CORNER_PLOT');
    assert.equal(directCorner.valid, false);
    assert.equal(isCornerPlotAllowedForClassification('PLOT', 'OTHER'), true);
    assert.equal(isCornerPlotAllowedForClassification('INDEPENDENT_HOUSE', 'BUNGALOW'), true);
    assert.equal(isCornerPlotAllowedForClassification('DUPLEX', 'VILLA'), true);
    assert.equal(isCornerPlotAllowedForClassification('DUPLEX', 'APARTMENT'), false);
    assert.equal(isCornerPlotAllowedForClassification('APARTMENT', 'APARTMENT'), false);

    // Legacy PLOT submission with facing='CORNER_PLOT' -> facing='UNKNOWN', deferred metadata isCornerPlot=true, NOT in description
    const mappedPlot = await mapSubmissionToListingInput({
      submission: {
        id: 'sub_legacy_corner_plot',
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          propertyType: 'PLOT',
          location: {
            city: 'Kolkata',
            locality: 'New Town',
            locationId: VALID_LOC_UUID,
            address: 'Plot 77, Street 4, New Town',
          },
          details: {
            plotArea: 2880,
            askingPrice: 18500000,
            facing: 'CORNER_PLOT',
            description: 'Clean residential plot near park.',
          },
        },
      },
      reviews: [],
      mediaAssets: [],
      availableAmenities: [],
      findProjectById: mockFindProject,
      findLocationById: mockFindLocation,
      actor: { id: 'staff_admin', role: 'ADMIN' },
    });

    assert.equal(mappedPlot.facing, 'UNKNOWN');
    assert.equal(mappedPlot.deferredAuditMetadata?.code, 'PRE_0021_STRUCTURAL_SPECS_DEFERRED');
    assert.equal(mappedPlot.deferredAuditMetadata?.fields.isCornerPlot, true);
    assert.ok(mappedPlot.warnings.includes('LEGACY_CORNER_PLOT_FACING'));
    assert.equal(mappedPlot.description, 'Clean residential plot near park.');
    assert.ok(!mappedPlot.description?.includes('Corner Plot'));

    // APARTMENT submission with facing='CORNER_PLOT' -> REJECTED
    await assert.rejects(
      () =>
        mapSubmissionToListingInput({
          submission: {
            id: 'sub_invalid_corner_apt',
            listingType: 'RESALE',
            listingSource: 'OWNER',
            payload: {
              propertyType: 'APARTMENT',
              location: {
                city: 'Kolkata',
                locality: 'New Town',
                locationId: VALID_LOC_UUID,
                address: 'Flat 9A, Tower 1',
              },
              details: {
                bedroomCount: 3,
                bathroomCount: 2,
                carpetArea: 1200,
                askingPrice: 11000000,
                facing: 'CORNER_PLOT',
              },
            },
          },
          reviews: [],
          mediaAssets: [],
          availableAmenities: [],
          findProjectById: mockFindProject,
          findLocationById: mockFindLocation,
          actor: { id: 'staff_admin', role: 'ADMIN' },
        }),
      (err: any) => err instanceof SubmissionMappingError && err.code === 'CORNER_PLOT_INELIGIBLE'
    );
  });

  console.log('\n=== Group 7: Decision 1 — Private Street Address Excluded ===');

  await test('Customer street address NEVER leaks into mapped listing fields or description, and direct Admin privateAddress is rejected', async () => {
    const secretAddress = 'Flat 12B, Wing C, 45/2 Secret Lane, Behind Water Tank';
    const mapped = await mapSubmissionToListingInput({
      submission: {
        id: 'sub_privacy_check',
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: 'New Town',
            locationId: VALID_LOC_UUID,
            address: secretAddress,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            carpetArea: 920,
            monthlyRent: 28000,
            securityDeposit: 56000,
            description: 'Bright airy flat overlooking landscaped garden.',
          },
        },
      },
      reviews: [],
      mediaAssets: [],
      availableAmenities: [],
      findProjectById: mockFindProject,
      findLocationById: mockFindLocation,
      actor: { id: 'staff_admin', role: 'ADMIN' },
    });

    const serialized = JSON.stringify(mapped);
    assert.ok(!serialized.includes(secretAddress), 'Private address leaked into mapped listing input');
    assert.ok(!serialized.includes('Flat 12B'), 'Flat number leaked into mapped listing input');
    assert.equal('privateAddress' in mapped, false);
    assert.equal('private_address' in mapped, false);

    // Direct Admin write attempting privateAddress / private_address -> REJECTED by strict field allowlist
    const rentalSvc = new RentalService();
    await assert.rejects(
      () =>
        rentalSvc.createListing(
          {
            propertyType: 'APARTMENT',
            typology: 'APARTMENT',
            bedroomCount: 2,
            carpetArea: 950,
            monthlyRent: 25000,
            locationId: VALID_LOC_UUID,
            listingPartyType: 'OWNER',
            ownerName: 'Priya Sen',
            ownerPhone: '+919800000011',
            privateAddress: secretAddress,
          } as any,
          { actor: { id: 'staff_admin', role: 'ADMIN' } }
        ),
      /privateAddress|Unexpected field|prohibited/i
    );
  });

  console.log('\n=== Group 8: Amenities Strict Resolution, Furnishings Empty & 12-Category Media ===');

  await test('Unresolved amenities fail with UNRESOLVED_AMENITY_REFERENCES; resolved amenities map cleanly with furnishings=[] and canonical 12-value media', async () => {
    await assert.rejects(
      () =>
        mapSubmissionToListingInput({
          submission: {
            id: 'sub_bad_amenity',
            listingType: 'RESALE',
            listingSource: 'OWNER',
            payload: {
              propertyType: 'APARTMENT',
              location: {
                city: 'Kolkata',
                locality: 'New Town',
                locationId: VALID_LOC_UUID,
                address: 'Flat 3A',
              },
              details: {
                bedroomCount: 3,
                bathroomCount: 2,
                carpetArea: 1200,
                askingPrice: 12000000,
                amenities: ['lift', 'non_existent_helipad_999'],
              },
            },
          },
          reviews: [],
          mediaAssets: [],
          availableAmenities: [{ id: 'am_1', slug: 'lift', name: 'Lift' }],
          findProjectById: mockFindProject,
          findLocationById: mockFindLocation,
          actor: { id: 'staff_admin', role: 'ADMIN' },
        }),
      (err: any) => err instanceof SubmissionMappingError && err.code === 'UNRESOLVED_AMENITY_REFERENCES'
    );

    const mapped = await mapSubmissionToListingInput({
      submission: {
        id: 'sub_good_media_amenities',
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: 'New Town',
            locationId: VALID_LOC_UUID,
            address: 'Flat 4B',
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1250,
            askingPrice: 13500000,
            amenities: ['lift'],
          },
        },
      },
      reviews: [],
      mediaAssets: [
        { id: 'm1', url: '/media/submission/s/1/public_wm.webp', category: 'Living Room', sortOrder: 0, isFeatured: false },
        { id: 'm2', url: '/media/submission/s/2/public_wm.webp', category: 'Master Bedroom', sortOrder: 1, isFeatured: true },
        { id: 'm3', url: '/media/submission/s/3/public_wm.webp', category: 'Balcony / View', sortOrder: 2, isFeatured: true },
      ],
      availableAmenities: [{ id: 'am_1', slug: 'lift', name: 'Lift' }],
      findProjectById: mockFindProject,
      findLocationById: mockFindLocation,
      actor: { id: 'staff_admin', role: 'ADMIN' },
    });

    assert.deepEqual(mapped.amenityIds, ['am_1']);
    assert.deepEqual(mapped.furnishings, []);
    assert.equal(mapped.listingPartyType, 'LISTING_PARTNER');
    assert.equal(mapped.media.length, 3);
    assert.equal(mapped.media[0].category, 'LIVING');
    assert.equal(mapped.media[1].category, 'BEDROOM');
    assert.equal(mapped.media[2].category, 'BALCONY');
    // Deterministic single featured cover
    const featuredCount = mapped.media.filter((m) => m.isFeatured).length;
    assert.equal(featuredCount, 1);
    assert.equal(mapped.media[1].isFeatured, true);

    // Media category taxonomy check
    assert.equal(CANONICAL_LISTING_MEDIA_CATEGORIES.length, 12);
    const kitchenNorm = normalizeListingMediaCategory('Kitchen');
    assert.equal(kitchenNorm.valid, true);
    assert.equal(kitchenNorm.valid && kitchenNorm.value, 'KITCHEN');
    const badNorm = normalizeListingMediaCategory('NOT_A_VALID_CATEGORY_XYZ');
    assert.equal(badNorm.valid, false);
  });

  console.log('\n=== Group 9: Atomic/Idempotent Publish, Post-Publish Lock, Non-Destructive Reactivation & Live My Properties ===');

  await test('End-to-end isolated lifecycle: publish -> idempotent retry -> post-publish 409 lock -> Admin edit -> deactivate -> non-destructive reactivate -> My Properties live read', async () => {
    const repo = PropertySubmissionRepository.createForTesting();
    const customerId = 'cust_phase2d_e2e';
    const staffId = 'staff_admin_phase2d';

    const payload = {
      listingType: 'RESALE',
      listingSource: 'OWNER',
      propertyType: 'APARTMENT',
      location: {
        city: 'Kolkata',
        locality: 'New Town',
        locationId: VALID_LOC_UUID,
        address: 'Private Flat 802, Tower Alpha',
      },
      details: {
        bedroomCount: 3,
        bathroomCount: 2,
        carpetArea: 1280,
        superBuiltUpArea: 1620,
        askingPrice: 12800000,
        facing: 'EAST',
        furnishing: 'SEMI_FURNISHED',
        possession: 'READY_TO_MOVE',
        description: 'Well maintained corner apartment in New Town.',
      },
      photos: [
        { id: 'm_e2e_1', url: '/media/submission/s/img_1/public_wm.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
        { id: 'm_e2e_2', url: '/media/submission/s/img_2/public_wm.webp', category: 'Kitchen', sortOrder: 1, isFeatured: false },
        { id: 'm_e2e_3', url: '/media/submission/s/img_3/public_wm.webp', category: 'Balcony / View', sortOrder: 2, isFeatured: false },
      ],
      consent: {
        ownerDeclarationAccepted: true,
        declarationText: 'Canonical declaration',
        attestationVersion: 'v1.0',
      },
    };

    const draft = await repo.createDraft({
      submitterCustomerId: customerId,
      listingType: 'RESALE',
      listingSource: 'OWNER',
      payload,
    });

    for (let i = 1; i <= 3; i++) {
      await repo.addSubmissionMediaWithAtomicCap(draft.id, customerId, {
        id: `m_e2e_${i}`,
        filename: `photo_${i}.webp`,
        mimeType: 'image/webp',
        category: i === 1 ? 'Living Room' : i === 2 ? 'Kitchen' : 'Balcony / View',
        storageProvider: 'local',
        storageKey: `sub/${draft.id}/${i}.webp`,
        url: `/media/submission/${draft.id}/img_${i}/public_wm.webp`,
        originalUrl: `/media/submission/${draft.id}/img_${i}/orig.webp`,
        width: 1600,
        height: 1200,
        fileSizeBytes: 50000,
        watermarkApplied: true,
      });
    }

    await repo.submitForReview(draft.id, customerId, payload);

    // Staff curates bathroomCount to 12 BEFORE publish (must succeed & log verified review event)
    await repo.editCuratedData(draft.id, staffId, 'VERIFICATION_EXECUTIVE', {
      details: { bathroomCount: 12 },
    });

    await repo.approveSubmission(draft.id, staffId, 'ADMIN', {
      contactConfirmed: true,
      checklist: { ownershipClaimReviewed: true },
    });

    // Publish
    const pub1 = await repo.publishSubmission(draft.id, staffId, 'ADMIN');
    assert.equal(pub1.idempotent, false);
    assert.ok(pub1.listingId);

    const createdListing = await resaleListingRepository.findById(pub1.listingId);
    assert.ok(createdListing);
    assert.equal(createdListing.configuration, null);
    assert.equal(createdListing.locationId, VALID_LOC_UUID);
    assert.equal(createdListing.projectId, null);

    // Idempotent second publish must NOT mutate or create a second listing
    const pub2 = await repo.publishSubmission(draft.id, staffId, 'ADMIN');
    assert.equal(pub2.idempotent, true);
    assert.equal(pub2.listingId, pub1.listingId);

    // Post-publish editCuratedData MUST fail with 409
    await assert.rejects(
      () =>
        repo.editCuratedData(draft.id, staffId, 'ADMIN', {
          details: { askingPrice: 9999999 },
        }),
      (err: any) => err?.statusCode === 409 || /published|Admin Listing/i.test(String(err?.message))
    );

    // Admin edits the live listing directly (fractional BHK + custom configuration + new price)
    const resaleSvc = new ResaleListingService();
    await resaleSvc.updateListing(
      pub1.listingId,
      {
        bedroomCount: 3.5,
        configuration: '3.5 BHK Terrace Signature',
        askingPrice: 14200000,
      },
      { actor: { id: staffId, role: 'ADMIN' } }
    );

    // Deactivate then Reactivate via overrideSubmission('PUBLISHED') -> MUST preserve Admin edits!
    await repo.deactivateListing(draft.id, staffId, 'ADMIN', 'Temporary seller hold');
    const afterDeact = await resaleListingRepository.findById(pub1.listingId);
    assert.equal(afterDeact?.lifecycleStatus, 'PAUSED');

    await repo.overrideSubmission(draft.id, 'staff_super', 'SUPER_ADMIN', {
      targetStatus: 'PUBLISHED',
      reason: 'Seller ready to resume listing',
    });

    const afterReact = await resaleListingRepository.findById(pub1.listingId);
    assert.equal(afterReact?.lifecycleStatus, 'PUBLISHED');
    assert.equal(afterReact?.bedroomCount, 3.5);
    assert.equal(afterReact?.configuration, '3.5 BHK Terrace Signature');
    assert.equal(afterReact?.askingPrice, 14200000);

    // My Properties detail & list read LIVE linked listing snapshot (never stale submission price/BHK)
    const detail = await repo.getSubmissionDetailForCustomer(draft.id, customerId);
    assert.ok(detail);
    assert.equal(detail.bedroomCount, 3.5);
    assert.equal(detail.configuration, '3.5 BHK Terrace Signature');
    assert.equal(detail.priceLabel, '₹1.42 Cr');
    assert.equal((detail.payload.details as any)?.askingPrice, 14200000);
    assert.equal(detail.linkedListingStatus?.lifecycleStatus, 'PUBLISHED');

    const listPage = await repo.listCustomerSubmissionsPaginated(customerId, { limit: 10 });
    const item = listPage.items.find((i) => i.id === draft.id);
    assert.ok(item);
    assert.equal(item.bedroomCount, 3.5);
    assert.equal(item.configuration, '3.5 BHK Terrace Signature');
    assert.equal(item.priceLabel, '₹1.42 Cr');
  });

  console.log('\n=== Group 10: Correction 4 — Non-Destructive Legacy Project+Location Conflict ===');

  await test('Read-only diagnostic reports legacy conflicts without mutation; Admin DTO emits warning; unrelated PATCH preserves BOTH FKs; simultaneous new write rejected', async () => {
    const resaleSvc = new ResaleListingService();
    const conflictId = 'list_conflict_legacy_resale_01';
    const conflictSlug = 'south-city-heritage-conflict-resale-01';
    await resaleListingRepository.create({
      id: conflictId,
      slug: conflictSlug,
      projectId: VALID_PROJ_UUID,
      locationId: VALID_LOC_2_UUID, // BOTH populated!
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 3,
      configuration: null,
      carpetArea: 1300,
      askingPrice: 15000000,
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      listingPartyType: 'OWNER',
      ownerName: 'Conflict Owner',
      ownerPhone: '+919800000022',
    } as any);

    // 1. Read-only diagnostic reports conflict cleanly
    const report = await listLegacyProjectLocationConflicts({
      memorySnapshot: {
        resale: [
          {
            id: 'list_ebe1356b-28cd-4e58-b46e-f596dc47df93',
            slug: 'preview-resale-conflict',
            lifecycleStatus: 'PUBLISHED',
            projectId: VALID_PROJ_UUID,
            locationId: VALID_LOC_UUID,
          },
        ],
        rental: [
          {
            id: 'list_d047418b-6c82-4208-b34e-2414f5696656',
            slug: 'preview-rental-conflict',
            lifecycleStatus: 'PUBLISHED',
            projectId: VALID_PROJ_UUID,
            locationId: VALID_LOC_2_UUID,
          },
        ],
        projects: [{ id: VALID_PROJ_UUID, name: 'South City Heritage', locationId: VALID_LOC_UUID }],
        locations: [
          { id: VALID_LOC_UUID, name: 'New Town' },
          { id: VALID_LOC_2_UUID, name: 'Ballygunge' },
        ],
        submissions: [{ id: 'sub_linked_1', resaleListingId: 'list_ebe1356b-28cd-4e58-b46e-f596dc47df93' }],
      },
    });
    assert.equal(report.readOnly, true);
    assert.equal(report.summary.totalConflicts, 2);
    assert.equal(report.summary.resaleCount, 1);
    assert.equal(report.summary.rentalCount, 1);
    assert.equal(report.summary.matchingLocationCount, 1);
    assert.equal(report.summary.divergentLocationCount, 1);

    // 2. Unrelated PATCH preserves BOTH projectId and locationId untouched + emits Admin warning
    const patched = await resaleSvc.updateListing(
      conflictId,
      { askingPrice: 15500000 },
      { actor: { id: 'staff_admin', role: 'ADMIN' } }
    );
    assert.equal(patched.askingPrice, 15500000);
    assert.equal(patched.projectId, VALID_PROJ_UUID);
    assert.equal(patched.locationId, VALID_LOC_2_UUID);
    assert.ok(patched.legacyWarnings?.includes('LEGACY_PROJECT_LOCATION_CONFLICT_REQUIRES_REVIEW'));

    // 3. Public DTO does NOT expose legacyWarnings
    const pub = await resaleSvc.getPublicListingBySlug(conflictSlug);
    assert.ok(pub);
    assert.equal('legacyWarnings' in pub, false);

    // 4. New write setting BOTH projectId and locationId is REJECTED
    await assert.rejects(
      () =>
        resaleSvc.createListing(
          {
            projectId: VALID_PROJ_UUID,
            locationId: VALID_LOC_UUID,
            propertyType: 'APARTMENT',
            typology: 'APARTMENT',
            bedroomCount: 2,
            carpetArea: 950,
            askingPrice: 8000000,
            listingPartyType: 'OWNER',
            ownerName: 'Bad Geo',
            ownerPhone: '+919800000033',
          },
          { actor: { id: 'staff_admin', role: 'ADMIN' } }
        ),
      /mutually exclusive|both projectId and locationId/i
    );
  });

  console.log('\n=== Group 11: Customer Post Property Validation & Hygiene Regression ===');

  await test('Customer schema enforces bathroomCount 1..10, staff schema 1..30, mandatory carpetArea on non-Plot, Case B locationId UUID, plotArea & maintenance hygiene', () => {
    // Customer bathroomCount = 0 or 11 rejected; 1..10 & null accepted
    assert.equal(propertyDetailsPayloadSchema.safeParse({ bathroomCount: 0 }).success, false);
    assert.equal(propertyDetailsPayloadSchema.safeParse({ bathroomCount: 11 }).success, false);
    assert.equal(propertyDetailsPayloadSchema.safeParse({ bathroomCount: 1 }).success, true);
    assert.equal(propertyDetailsPayloadSchema.safeParse({ bathroomCount: 10 }).success, true);
    assert.equal(propertyDetailsPayloadSchema.safeParse({ bathroomCount: null }).success, true);

    // Staff curated schema allows 1..30, rejects 0 & 31
    assert.equal(curatedDetailsPatchSchema.safeParse({ bathroomCount: 0 }).success, false);
    assert.equal(curatedDetailsPatchSchema.safeParse({ bathroomCount: 30 }).success, true);
    assert.equal(curatedDetailsPatchSchema.safeParse({ bathroomCount: 31 }).success, false);
    assert.equal(curatedDetailsPatchSchema.safeParse({ bedroomCount: 2.5 }).success, true);

    // Case B UUID syntax check on curatedLocationPatchSchema
    assert.equal(curatedLocationPatchSchema.safeParse({ locationId: 'not-a-uuid' }).success, false);
    assert.equal(curatedLocationPatchSchema.safeParse({ locationId: VALID_LOC_UUID }).success, true);

    // Step 3 & submit require carpetArea > 0 for non-Plot (builtUpArea alone is NOT sufficient)
    const step3NoCarpet = validateWizardStep(3, {
      listingType: 'RESALE',
      propertyType: 'APARTMENT',
      details: {
        bedroomCount: 3,
        bathroomCount: 2,
        builtUpArea: 1400,
        askingPrice: 12000000,
      },
    });
    assert.equal(step3NoCarpet.valid, false);
    assert.ok(step3NoCarpet.fieldErrors?.['details.carpetArea']);

    const submitNoCarpet = validateSubmissionForSubmit({
      listingType: 'RESALE',
      listingSource: 'OWNER',
      propertyType: 'APARTMENT',
      location: { city: 'Kolkata', locality: 'New Town', address: 'Flat 1A' },
      details: {
        bedroomCount: 3,
        bathroomCount: 2,
        builtUpArea: 1400,
        askingPrice: 12000000,
      },
      photos: [
        { id: '1', url: '/media/submission/s/1/public_wm.webp' },
        { id: '2', url: '/media/submission/s/2/public_wm.webp' },
        { id: '3', url: '/media/submission/s/3/public_wm.webp' },
      ],
      consent: { ownerDeclarationAccepted: true },
    });
    assert.equal(submitNoCarpet.success, false);

    // APARTMENT rejects plotArea & isCornerPlot
    const aptPlotAreaCheck = validateConditionalPropertyRules({
      listingType: 'RESALE',
      propertyType: 'APARTMENT',
      details: { plotArea: 1800, isCornerPlot: true },
    });
    assert.equal(aptPlotAreaCheck.valid, false);
    assert.ok(aptPlotAreaCheck.fieldErrors['details.plotArea']);
    assert.ok(aptPlotAreaCheck.fieldErrors['details.isCornerPlot']);

    // mergeSubmissionPayloads preserves plotArea on INDEPENDENT_HOUSE, clears on APARTMENT, clears maintenance on RENTAL->RESALE
    const mergedResaleFromRental = mergeSubmissionPayloads(
      {
        listingType: 'RENTAL',
        propertyType: 'INDEPENDENT_HOUSE',
        details: {
          plotArea: 3200,
          monthlyRent: 45000,
          maintenance: 3500,
          securityDeposit: 90000,
        },
      },
      {
        listingType: 'RESALE',
        details: { askingPrice: 35000000 },
      }
    );
    const mergedDet = mergedResaleFromRental.details as Record<string, unknown>;
    assert.equal(mergedDet.plotArea, 3200);
    assert.equal(mergedDet.maintenance, undefined);
    assert.equal(mergedDet.monthlyRent, undefined);

    const mergedToApt = mergeSubmissionPayloads(
      {
        listingType: 'RESALE',
        propertyType: 'INDEPENDENT_HOUSE',
        details: { plotArea: 3200, isCornerPlot: true, carpetArea: 1800 },
      },
      { propertyType: 'APARTMENT' }
    );
    const aptDet = mergedToApt.details as Record<string, unknown>;
    assert.equal(aptDet.plotArea, undefined);
    assert.equal(aptDet.isCornerPlot, undefined);
  });

  console.log('\n=== Group 12: Phase 2D.1 Hardening — Concurrency, Reactivation, Discovery Privacy & Balcony Recovery ===');

  await test('Concurrent publication and curated editing: editCuratedData acquires FOR UPDATE lock, re-reads locked row, and rejects post-publish edit with HTTP 409', async () => {
    const repo = PropertySubmissionRepository.createForTesting();
    const customerId = 'cust_race_pub_edit';
    const staffId = 'staff_race_admin';

    const payload = {
      listingType: 'RESALE',
      listingSource: 'OWNER',
      propertyType: 'APARTMENT',
      location: {
        city: 'Kolkata',
        locality: 'New Town',
        locationId: VALID_LOC_UUID,
        address: 'Private Flat 9C',
      },
      details: {
        bedroomCount: 3,
        bathroomCount: 2,
        carpetArea: 1210,
        askingPrice: 11800000,
      },
      photos: [
        { id: 'm_race_1', url: '/media/submission/s/r1/public_wm.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
        { id: 'm_race_2', url: '/media/submission/s/r2/public_wm.webp', category: 'Kitchen', sortOrder: 1, isFeatured: false },
        { id: 'm_race_3', url: '/media/submission/s/r3/public_wm.webp', category: 'Bedroom', sortOrder: 2, isFeatured: false },
      ],
      consent: {
        ownerDeclarationAccepted: true,
        declarationText: 'Canonical declaration',
        attestationVersion: 'v1.0',
      },
    };

    const draft = await repo.createDraft({
      submitterCustomerId: customerId,
      listingType: 'RESALE',
      listingSource: 'OWNER',
      payload,
    });
    for (let i = 1; i <= 3; i++) {
      await repo.addSubmissionMediaWithAtomicCap(draft.id, customerId, {
        id: `m_race_${i}`,
        filename: `race_${i}.webp`,
        mimeType: 'image/webp',
        category: i === 1 ? 'Living Room' : i === 2 ? 'Kitchen' : 'Bedroom',
        storageProvider: 'local',
        storageKey: `sub/${draft.id}/r_${i}.webp`,
        url: `/media/submission/${draft.id}/r_${i}/public_wm.webp`,
        originalUrl: `/media/submission/${draft.id}/r_${i}/orig.webp`,
        width: 1600,
        height: 1200,
        fileSizeBytes: 42000,
        watermarkApplied: true,
      });
    }
    await repo.submitForReview(draft.id, customerId, payload);
    await repo.approveSubmission(draft.id, staffId, 'ADMIN', {
      contactConfirmed: true,
      checklist: { ownershipClaimReviewed: true },
    });

    // Launch publishSubmission and editCuratedData concurrently on the same submissionId
    const [pubOutcome, editOutcome] = await Promise.allSettled([
      repo.publishSubmission(draft.id, staffId, 'ADMIN'),
      repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        details: { askingPrice: 7777777 },
      }),
    ]);

    assert.equal(pubOutcome.status, 'fulfilled');
    assert.equal(editOutcome.status, 'rejected');
    assert.equal((editOutcome.reason as any)?.statusCode, 409);

    // Verify PostgreSQL transaction path of editCuratedData directly via instrumented mock DB:
    // Simulates a submission that transitioned to PUBLISHED right before FOR UPDATE lock is acquired
    const executedSqlStrings: string[] = [];
    let dbUpdateCalled = false;
    const pgSimRepo = Object.create(repo) as any;
    pgSimRepo.resolvePersistenceBackend = () => ({
      mode: 'postgres',
      db: {
        transaction: async (cb: (tx: any) => Promise<any>) => {
          const mockTx = {
            execute: async (queryObj: any) => {
              executedSqlStrings.push(JSON.stringify(queryObj));
              return { rows: [{ id: draft.id }] };
            },
          };
          return await cb(mockTx);
        },
      },
    });
    pgSimRepo.runWithPersistenceGuard = async (fn: () => Promise<any>) => await fn();
    pgSimRepo.dbSelectSubmissions = async () => [
      {
        id: draft.id,
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        submissionStatus: 'PUBLISHED',
        resaleListingId: 'list_already_live_01',
        rentalListingId: null,
        payload,
        originalPayload: payload,
        curatedPayload: null,
        version: 4,
      },
    ];
    pgSimRepo.dbUpdateSubmission = async () => {
      dbUpdateCalled = true;
      return [];
    };

    await assert.rejects(
      () =>
        pgSimRepo.editCuratedData(draft.id, staffId, 'ADMIN', {
          details: { askingPrice: 8888888 },
        }),
      (err: any) => err?.statusCode === 409 && /after publication/i.test(String(err?.message))
    );
    assert.equal(executedSqlStrings.length, 1, 'Expected SELECT ... FOR UPDATE inside PostgreSQL transaction');
    assert.ok(executedSqlStrings[0].includes('FOR UPDATE'), 'Expected FOR UPDATE lock in SQL');
    assert.equal(dbUpdateCalled, false, 'Must NEVER execute UPDATE after re-reading PUBLISHED/linked state');
  });

  await test('Reactivation transaction consistency: re-reads locked row inside FOR UPDATE transaction, rejects concurrent duplicate reactivation, and preserves Admin-curated fields', async () => {
    const repo = PropertySubmissionRepository.createForTesting();
    const customerId = 'cust_react_consistency';
    const staffId = 'staff_react_admin';

    const payload = {
      listingType: 'RESALE',
      listingSource: 'OWNER',
      propertyType: 'APARTMENT',
      location: {
        city: 'Kolkata',
        locality: 'New Town',
        locationId: VALID_LOC_UUID,
        address: 'Private Flat 4D',
      },
      details: {
        bedroomCount: 2,
        bathroomCount: 2,
        carpetArea: 980,
        askingPrice: 8900000,
      },
      photos: [
        { id: 'm_rc_1', url: '/media/submission/s/rc1/public_wm.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
        { id: 'm_rc_2', url: '/media/submission/s/rc2/public_wm.webp', category: 'Kitchen', sortOrder: 1, isFeatured: false },
        { id: 'm_rc_3', url: '/media/submission/s/rc3/public_wm.webp', category: 'Bedroom', sortOrder: 2, isFeatured: false },
      ],
      consent: {
        ownerDeclarationAccepted: true,
        declarationText: 'Canonical declaration',
        attestationVersion: 'v1.0',
      },
    };

    const draft = await repo.createDraft({
      submitterCustomerId: customerId,
      listingType: 'RESALE',
      listingSource: 'OWNER',
      payload,
    });
    for (let i = 1; i <= 3; i++) {
      await repo.addSubmissionMediaWithAtomicCap(draft.id, customerId, {
        id: `m_rc_${i}`,
        filename: `rc_${i}.webp`,
        mimeType: 'image/webp',
        category: i === 1 ? 'Living Room' : i === 2 ? 'Kitchen' : 'Bedroom',
        storageProvider: 'local',
        storageKey: `sub/${draft.id}/rc_${i}.webp`,
        url: `/media/submission/${draft.id}/rc_${i}/public_wm.webp`,
        originalUrl: `/media/submission/${draft.id}/rc_${i}/orig.webp`,
        width: 1600,
        height: 1200,
        fileSizeBytes: 41000,
        watermarkApplied: true,
      });
    }
    await repo.submitForReview(draft.id, customerId, payload);
    await repo.approveSubmission(draft.id, staffId, 'ADMIN', {
      contactConfirmed: true,
      checklist: { ownershipClaimReviewed: true },
    });
    const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

    // Admin curates live listing price, configuration, and bedroomCount
    const resaleSvc = new ResaleListingService();
    await resaleSvc.updateListing(
      pub.listingId,
      {
        askingPrice: 9650000,
        bedroomCount: 2.5,
        configuration: '2.5 BHK Study Corner',
      },
      { actor: { id: staffId, role: 'ADMIN' } }
    );

    await repo.deactivateListing(draft.id, staffId, 'ADMIN', 'Temporary pause');

    // Fire two concurrent reactivateListing() calls: first succeeds, second sees PUBLISHED inside lock and rejects 409
    const [react1, react2] = await Promise.allSettled([
      repo.reactivateListing(draft.id, staffId, 'ADMIN'),
      repo.reactivateListing(draft.id, staffId, 'ADMIN'),
    ]);

    const fulfilledCount = [react1, react2].filter((r) => r.status === 'fulfilled').length;
    const rejectedList = [react1, react2].filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );
    assert.equal(fulfilledCount, 1, 'Exactly one concurrent reactivation must succeed');
    assert.equal(rejectedList.length, 1, 'Concurrent duplicate reactivation must be rejected');
    assert.equal((rejectedList[0].reason as any)?.statusCode, 409);

    // Confirm Admin-curated fields were never overwritten
    const liveAfter = await resaleListingRepository.findById(pub.listingId);
    assert.equal(liveAfter?.lifecycleStatus, 'PUBLISHED');
    assert.equal(liveAfter?.askingPrice, 9650000);
    assert.equal(liveAfter?.bedroomCount, 2.5);
    assert.equal(liveAfter?.configuration, '2.5 BHK Study Corner');

    // Verify PostgreSQL transaction path of reactivateListing directly:
    // Ensure it does NOT call getSubmissionDetailForStaff before tx and uses locked row's version & listingId
    let preTxSnapshotCalled = false;
    let lockedSelectCalled = false;
    let updatedWithExpectedVersion: number | undefined;
    let listingSetPayload: Record<string, unknown> | null = null;

    const pgReactRepo = Object.create(repo) as any;
    pgReactRepo.getSubmissionDetailForStaff = async () => {
      preTxSnapshotCalled = true;
      throw new Error('Should not rely on pre-transaction getSubmissionDetailForStaff snapshot');
    };
    pgReactRepo.resolvePersistenceBackend = () => ({
      mode: 'postgres',
      db: {
        transaction: async (cb: (tx: any) => Promise<any>) => {
          const mockTx = {
            execute: async () => ({ rows: [{ id: draft.id }] }),
            select: () => ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      id: 'list_fresh_from_lock',
                      slug: 'fresh-locked-slug',
                      propertyType: 'APARTMENT',
                      carpetArea: 980,
                    },
                  ],
                }),
              }),
            }),
            update: () => ({
              set: (vals: Record<string, unknown>) => {
                listingSetPayload = vals;
                return {
                  where: async () => [],
                };
              },
            }),
          };
          return await cb(mockTx);
        },
      },
    });
    pgReactRepo.runWithPersistenceGuard = async (fn: () => Promise<any>) => await fn();
    pgReactRepo.dbSelectSubmissions = async () => {
      lockedSelectCalled = true;
      return [
        {
          id: draft.id,
          submitterCustomerId: customerId,
          listingType: 'RESALE',
          listingSource: 'OWNER',
          submissionStatus: 'DEACTIVATED',
          resaleListingId: 'list_fresh_from_lock',
          rentalListingId: null,
          version: 7,
        },
      ];
    };
    pgReactRepo.dbUpdateSubmission = async (_tx: any, _id: string, patch: any, opts: any) => {
      updatedWithExpectedVersion = opts?.expectedVersion;
      return [{ id: draft.id, version: patch.version }];
    };
    pgReactRepo.dbInsertReview = async () => {};

    const pgResult = await pgReactRepo.reactivateListing(draft.id, staffId, 'ADMIN');
    assert.equal(preTxSnapshotCalled, false, 'Must not read pre-transaction submission snapshot');
    assert.equal(lockedSelectCalled, true, 'Must re-read locked row inside transaction');
    assert.equal(updatedWithExpectedVersion, 7, 'Must use locked row version (7) for optimistic update');
    assert.equal(pgResult.listingId, 'list_fresh_from_lock');
    assert.equal(pgResult.slug, 'fresh-locked-slug');
    assert.ok(listingSetPayload);
    assert.deepEqual(
      Object.keys(listingSetPayload!).sort(),
      ['lifecycleStatus', 'updatedAt'],
      'Reactivation must update ONLY lifecycleStatus and updatedAt on listing table'
    );
  });

  await test('Public discovery loaders never leak owner/broker contacts, private phone/email, internal notes, CRM IDs, source metadata, or coordinates', async () => {
    const resaleSvc = new ResaleListingService();
    const rentalSvc = new RentalService();

    const resalePrivacyId = 'list_privacy_loader_resale_01';
    await resaleListingRepository.create({
      id: resalePrivacyId,
      slug: 'privacy-loader-resale-01',
      projectId: VALID_PROJ_UUID,
      locationId: null,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 3,
      configuration: '3 BHK Luxury',
      carpetArea: 1400,
      askingPrice: 16500000,
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      listingPartyType: 'OWNER',
      ownerName: 'SECRET_OWNER_NAME_RESALE',
      ownerPhone: '+919999911111',
      ownerEmail: 'secret.owner.resale@example.com',
      brokerName: 'SECRET_BROKER_RESALE',
      brokerPhone: '+919999922222',
      brokerEmail: 'secret.broker.resale@example.com',
      privatePhone: '+919999933333',
      privateEmail: 'private.resale@example.com',
      internalNotes: 'CONFIDENTIAL_STAFF_NOTE_RESALE_DO_NOT_LEAK',
      crmId: 'CRM_SECRET_RESALE_99',
      source: 'INTERNAL_PARTNER_FEED',
      latitude: 22.581234,
      longitude: 88.471234,
    } as any);

    const rentalPrivacyId = 'list_privacy_loader_rental_01';
    await rentalListingRepository.create({
      id: rentalPrivacyId,
      slug: 'privacy-loader-rental-01',
      projectId: null,
      locationId: VALID_LOC_UUID,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 2,
      configuration: '2 BHK Corner',
      carpetArea: 950,
      monthlyRent: 32000,
      maintenance: 2500,
      securityDeposit: 64000,
      lifecycleStatus: 'PUBLISHED',
      verificationStatus: 'VERIFIED',
      listingPartyType: 'OWNER',
      ownerName: 'SECRET_OWNER_NAME_RENTAL',
      ownerPhone: '+918888811111',
      ownerEmail: 'secret.owner.rental@example.com',
      brokerName: 'SECRET_BROKER_RENTAL',
      brokerPhone: '+918888822222',
      brokerEmail: 'secret.broker.rental@example.com',
      privatePhone: '+918888833333',
      privateEmail: 'private.rental@example.com',
      internalNotes: 'CONFIDENTIAL_STAFF_NOTE_RENTAL_DO_NOT_LEAK',
      crmId: 'CRM_SECRET_RENTAL_99',
      source: 'INTERNAL_OWNER_CALL',
      latitude: 22.591234,
      longitude: 88.481234,
    } as any);

    resaleSvc.invalidatePublishedCache();
    rentalSvc.invalidatePublishedCache();

    const resaleItems = await resaleSvc.getPublishedListingsWithMedia();
    const rentalItems = await rentalSvc.getPublishedListingsWithMedia();

    const targetResale = resaleItems.find((i) => i.id === resalePrivacyId);
    const targetRental = rentalItems.find((i) => i.id === rentalPrivacyId);
    assert.ok(targetResale, 'Expected published resale item in discovery loader');
    assert.ok(targetRental, 'Expected published rental item in discovery loader');

    const forbiddenKeys = [
      'ownerName',
      'ownerPhone',
      'ownerEmail',
      'brokerName',
      'brokerPhone',
      'brokerEmail',
      'privatePhone',
      'privateEmail',
      'internalNotes',
      'crmId',
      'source',
      'privateAddress',
      'address',
      'latitude',
      'longitude',
      'verifiedBy',
      'verifiedAt',
      'listingPartyType',
    ];

    for (const key of forbiddenKeys) {
      assert.equal(
        key in (targetResale as Record<string, unknown>),
        false,
        `Resale discovery loader must not expose '${key}'`
      );
      assert.equal(
        key in (targetRental as Record<string, unknown>),
        false,
        `Rental discovery loader must not expose '${key}'`
      );
    }

    const serializedResale = JSON.stringify(targetResale);
    const serializedRental = JSON.stringify(targetRental);
    assert.ok(!serializedResale.includes('SECRET_OWNER_NAME_RESALE'));
    assert.ok(!serializedResale.includes('+919999911111'));
    assert.ok(!serializedResale.includes('CONFIDENTIAL_STAFF_NOTE_RESALE_DO_NOT_LEAK'));
    assert.ok(!serializedResale.includes('CRM_SECRET_RESALE_99'));
    assert.ok(!serializedRental.includes('SECRET_OWNER_NAME_RENTAL'));
    assert.ok(!serializedRental.includes('+918888811111'));
    assert.ok(!serializedRental.includes('CONFIDENTIAL_STAFF_NOTE_RENTAL_DO_NOT_LEAK'));
    assert.ok(!serializedRental.includes('CRM_SECRET_RENTAL_99'));
  });

  await test('Deferred balcony metadata recovery contract preserves fields.balconies and deterministically maps to Migration 0021 balcony_count without double-counting', async () => {
    const mappedCanonical = await mapSubmissionToListingInput({
      submission: {
        id: 'sub_balcony_recovery_01',
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: 'New Town',
            locationId: VALID_LOC_UUID,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 3,
            balconies: 2,
            totalFloors: 18,
            coveredParking: 1,
            openParking: 1,
            propertyAgeYears: 4,
            carpetArea: 1320,
            askingPrice: 13800000,
          },
        },
      },
      reviews: [],
      mediaAssets: [],
      availableAmenities: [],
      findProjectById: mockFindProject,
      findLocationById: mockFindLocation,
      actor: { id: 'staff_admin', role: 'ADMIN' },
    });

    // 1. Existing stored metadata key 'balconies' is strictly preserved
    assert.ok(mappedCanonical.deferredAuditMetadata);
    assert.equal(mappedCanonical.deferredAuditMetadata.code, 'PRE_0021_STRUCTURAL_SPECS_DEFERRED');
    assert.equal(mappedCanonical.deferredAuditMetadata.fields.balconies, 2);

    // 2. Recovery helper maps stored review/audit metadata to Migration 0021 canonical 'balcony_count'
    const recoveredFromReviewMeta = recoverDeferredStructuralSpecsForMigration0021({
      deferredStructuralSpecs: mappedCanonical.deferredAuditMetadata,
    });
    assert.ok(recoveredFromReviewMeta);
    assert.equal(recoveredFromReviewMeta.balcony_count, 2);
    assert.equal(recoveredFromReviewMeta.balconyCount, 2);
    assert.equal(recoveredFromReviewMeta.bathroom_count, 3);
    assert.equal(recoveredFromReviewMeta.bathroom_count_provenance, 'CUSTOMER_SUBMITTED');
    assert.equal(recoveredFromReviewMeta.total_floors, 18);
    assert.equal(recoveredFromReviewMeta.covered_parking, 1);
    assert.equal(recoveredFromReviewMeta.open_parking, 1);
    assert.equal(recoveredFromReviewMeta.property_age_years, 4);

    // 3. Deterministic precedence when both 'balconies' and alternate 'balconyCount' are present (never sums/double-counts)
    assert.equal(resolveDeterministicBalconyCount({ balconies: 2, balconyCount: 5 }), 2);
    assert.equal(resolveDeterministicBalconyCount({ balconyCount: 3 }), 3);
    assert.equal(resolveDeterministicBalconyCount({ balconies: 0, balconyCount: 4 }), 0);

    const recoveredBothKeys = recoverDeferredStructuralSpecsForMigration0021({
      code: 'PRE_0021_STRUCTURAL_SPECS_DEFERRED',
      fields: {
        balconies: 2,
        balconyCount: 4,
      },
    });
    assert.ok(recoveredBothKeys);
    assert.equal(recoveredBothKeys.balcony_count, 2, 'Canonical balconies key must win without double-counting');
  });

  console.log(`\n=== Phase 2D Test Summary: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
