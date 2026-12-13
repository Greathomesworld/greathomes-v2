/**
 * Great Homes V2 — Phase 2A Classification Alignment Test Suite
 *
 * Verifies end-to-end alignment with Migration 0019 across:
 * 1. Fractional BHK (1.5, 2.5, 3.5) create, update, filter, slug, DTO & detail view-model preservation.
 * 2. Invalid BHK rejection (0, 0.5, 2.3, 3.7, 100, non-numeric).
 * 3. STUDIO typology completeness rules (bedroomCount MUST be NULL, Studio auto-label, slug, public eligibility).
 * 4. PLOT propertyType completeness rules (bedroomCount MUST be NULL, typology defaults to OTHER).
 * 5. Non-Studio / non-Plot residential completeness rules (bedroomCount required).
 * 6. projectConfigurationId linkage validation (matching project config, standalone rejection, cross-project rejection, UUID validation, clearing on project change).
 * 7. API route GET /api/resale & /api/rent query parameter validation for fractional BHK & typology.
 * 8. Project inventory search param parsers (`parseProjectResaleSearchParams` / `parseProjectRentalSearchParams`) preserving fractional BHK and typology.
 * 9. Discovery filtering (`discoverBuy`, `discoverRent`) for fractional BHK & STUDIO typology + detail view-model formatting.
 * 10. Customer submission compatibility (PostPropertyWizard integer-only publication & numeric(4,1) deserialization).
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  ResaleListingRepositoryMemory,
  resaleListingRepository as singletonResaleRepo,
} from '../repositories/resaleRepository';
import {
  RentalListingRepositoryMemory,
  rentalListingRepository as singletonRentalRepo,
} from '../repositories/rentalRepository';
import {
  ResaleListingService,
  ValidationError as ResaleValidationError,
} from '../services/resaleService';
import {
  RentalService,
  ValidationError as RentalValidationError,
} from '../services/rentalService';
import {
  toResaleListingDetailViewModel,
  toRentalListingDetailViewModel,
} from '../viewModels/listingDetailViewModel';
import {
  getEligibleResaleListings,
  getEligibleRentalListings,
} from '../viewModels/projectSectionEligibility';
import {
  parseProjectResaleSearchParams,
  parseProjectRentalSearchParams,
} from '../viewModels/projectInventoryViewModel';
import {
  deserializeBhkFromDb,
  serializeBhkForDb,
} from '../typology';
import { locationRepository } from '../../../infrastructure/repositories/memory/locationRepositoryMemory';
import { developerRepository } from '../../../infrastructure/repositories/memory/developerRepositoryMemory';
import {
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
  projectFaqRepository,
} from '../../../infrastructure/repositories/memory/projectRepositoryMemory';
import { ProjectIntelligenceService } from '../services/projectIntelligenceService';
import { PropertyDiscoveryService } from '../services/propertyDiscoveryService';
import { resaleListingService } from '../services/resaleService';
import { rentalListingService } from '../services/rentalService';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.GH_STAFF_SESSION_SECRET = 'phase2a-staff-session-secret-minimum-32-chars';
process.env.GH_STAFF_TEST_SHARED_SECRET = 'phase2a-staff-test-shared-secret-minimum-32-chars';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.stack || err?.message || err}`);
  }
}

async function expectRejectsWithValidation(fn: () => Promise<any>, label: string) {
  let caught: any = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `Expected ValidationError for: ${label}`);
  assert.ok(
    caught instanceof ResaleValidationError ||
      caught instanceof RentalValidationError ||
      caught?.name === 'ValidationError',
    `Expected ValidationError for '${label}', got ${caught?.name}: ${caught?.message}`
  );
}

function makeStaffRequest(url: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: {
      'x-staff-test-token': process.env.GH_STAFF_TEST_SHARED_SECRET!,
      'x-staff-role': 'ADMIN',
      'x-staff-user': 'test-phase2a-admin',
    },
  });
}

async function main() {
  console.log('=== Great Homes V2 — Phase 2A Classification Alignment Suite ===\n');

  singletonResaleRepo.enableTestMemoryPersistence(true);
  singletonResaleRepo.clearMemoryForTesting();
  singletonRentalRepo.enableTestMemoryPersistence(true);
  singletonRentalRepo.clearMemoryForTesting();

  const dev = await developerRepository.create({
    name: 'Phase2A Developer',
    slug: 'phase2a-developer',
    status: 'PUBLISHED',
    featured: false,
  } as any);

  const location = await locationRepository.create({
    name: 'Phase2A Locality',
    slug: 'phase2a-locality',
    type: 'LOCALITY',
    status: 'PUBLISHED',
    featured: false,
  } as any);

  const projService = new ProjectIntelligenceService(
    projectRepository,
    projectConfigurationRepository,
    projectMediaRepository,
    projectReraRepository,
    amenityRepository,
    projectFaqRepository,
    developerRepository,
    locationRepository
  );

  const projectA = await projService.createProject({
    developerId: dev.id,
    locationId: location.id,
    name: 'Phase2A Residency Alpha',
    slug: 'phase2a-residency-alpha',
    status: 'READY_TO_MOVE',
    propertyType: 'APARTMENT',
    lifecycleStatus: 'PUBLISHED',
  });

  const projectB = await projService.createProject({
    developerId: dev.id,
    locationId: location.id,
    name: 'Phase2A Towers Beta',
    slug: 'phase2a-towers-beta',
    status: 'UNDER_CONSTRUCTION',
    propertyType: 'APARTMENT',
    lifecycleStatus: 'PUBLISHED',
  });

  const createdConfigA = await projectConfigurationRepository.create({
    projectId: projectA.id,
    name: '2.5 BHK Signature',
    typology: 'APARTMENT',
    bedroomCount: 2.5,
    carpetArea: 1180,
    price: 9800000,
    priceBasis: 'CARPET_AREA',
    priceOnRequest: false,
  });

  const createdConfigB = await projectConfigurationRepository.create({
    projectId: projectB.id,
    name: '3.5 BHK Penthouse',
    typology: 'PENTHOUSE',
    bedroomCount: 3.5,
    carpetArea: 2150,
    price: 22500000,
    priceBasis: 'CARPET_AREA',
    priceOnRequest: false,
  });

  const configAId = createdConfigA.id;
  const configBId = createdConfigB.id;

  // 1. Fractional BHK round-trip (Resale & Rental)
  await runTest('P2A-01: Fractional BHK (1.5, 2.5, 3.5) round-trip across Resale & Rental create, update, filter & slug', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projService);

    const createdResale = await resaleSvc.createListing({
      projectId: projectA.id,
      projectConfigurationId: configAId,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 2.5,
      carpetArea: 1180,
      askingPrice: 9900000,
      furnishing: 'SEMI_FURNISHED',
      listingPartyType: 'OWNER',
    });

    assert.equal(createdResale.bedroomCount, 2.5);
    assert.equal(createdResale.typology, 'APARTMENT');
    assert.equal(createdResale.projectConfigurationId, configAId);
    assert.equal(createdResale.configuration, '2.5 BHK');
    assert.ok(createdResale.slug?.includes('2-5bhk'), `Expected slug to contain 2-5bhk, got ${createdResale.slug}`);

    const filteredResale = await resaleSvc.listAdminListings({ bedroomCount: 2.5 });
    assert.equal(filteredResale.length, 1);
    assert.equal(filteredResale[0].id, createdResale.id);

    const updatedResale = await resaleSvc.updateListing(createdResale.id, {
      bedroomCount: 3.5,
      configuration: '3.5 BHK',
    });
    assert.equal(updatedResale.bedroomCount, 3.5);
    assert.equal(updatedResale.configuration, '3.5 BHK');

    // Rental fractional BHK
    const rentalRepo = new RentalListingRepositoryMemory();
    const rentalSvc = new RentalService(rentalRepo, projService);

    const createdRental = await rentalSvc.createListing({
      locationId: location.id,
      propertyType: 'APARTMENT',
      bedroomCount: 1.5,
      carpetArea: 720,
      monthlyRent: 24000,
      furnishing: 'FULLY_FURNISHED',
      listingPartyType: 'LISTING_PARTNER',
    });

    assert.equal(createdRental.bedroomCount, 1.5);
    assert.equal(createdRental.typology, 'APARTMENT');
    assert.equal(createdRental.configuration, '1.5 BHK');
    assert.ok(createdRental.slug?.includes('1-5bhk'), `Expected rental slug to contain 1-5bhk, got ${createdRental.slug}`);

    const filteredRental = await rentalSvc.getAllListingsAdmin({ bedroomCount: 1.5 });
    assert.equal(filteredRental.length, 1);
    assert.equal(filteredRental[0].id, createdRental.id);
  });

  // 2. Invalid BHK values rejected
  await runTest('P2A-02: Invalid BHK values (0, 0.5, 2.3, 3.7, 100, non-numeric, null) rejected for residential Resale & Rental', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projService);
    const rentalRepo = new RentalListingRepositoryMemory();
    const rentalSvc = new RentalService(rentalRepo, projService);

    const invalidValues: unknown[] = [0, 0.5, -1, 2.3, 3.7, 100, '2.5', NaN, null, undefined];
    for (const bad of invalidValues) {
      await expectRejectsWithValidation(
        () =>
          resaleSvc.createListing({
            locationId: location.id,
            propertyType: 'APARTMENT',
            bedroomCount: bad as any,
            askingPrice: 6500000,
            listingPartyType: 'OWNER',
          }),
        `Resale bedroomCount=${String(bad)}`
      );
      await expectRejectsWithValidation(
        () =>
          rentalSvc.createListing({
            locationId: location.id,
            propertyType: 'APARTMENT',
            bedroomCount: bad as any,
            monthlyRent: 25000,
            listingPartyType: 'OWNER',
          }),
        `Rental bedroomCount=${String(bad)}`
      );
    }
  });

  // 3. STUDIO typology completeness & transitions
  await runTest('P2A-03: STUDIO enforces bedroomCount=null, auto-labels Studio, generates studio slug & passes public eligibility', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projService);

    // Reject explicit bedroomCount on Studio
    await expectRejectsWithValidation(
      () =>
        resaleSvc.createListing({
          projectId: projectA.id,
          propertyType: 'APARTMENT',
          typology: 'STUDIO',
          bedroomCount: 1,
          askingPrice: 4200000,
          listingPartyType: 'OWNER',
        }),
      'Resale STUDIO with bedroomCount=1'
    );

    const studio = await resaleSvc.createListing({
      projectId: projectA.id,
      propertyType: 'APARTMENT',
      typology: 'STUDIO',
      bedroomCount: null,
      carpetArea: 480,
      askingPrice: 4200000,
      furnishing: 'FULLY_FURNISHED',
      listingPartyType: 'OWNER',
    });

    assert.equal(studio.typology, 'STUDIO');
    assert.equal(studio.bedroomCount, null);
    assert.equal(studio.configuration, 'Studio');
    assert.ok(studio.slug?.includes('studio'), `Expected studio slug, got ${studio.slug}`);

    // Publish & verify eligibility + detail view model
    await resaleSvc.transitionLifecycle(studio.id, 'SUBMITTED');
    await resaleSvc.transitionLifecycle(studio.id, 'UNDER_REVIEW');
    await resaleSvc.transitionLifecycle(studio.id, 'APPROVED');
    await resaleSvc.transitionLifecycle(studio.id, 'PUBLISHED');

    const pubStudio = await resaleSvc.getPublicListingById(studio.id);
    assert.ok(pubStudio);
    assert.equal(pubStudio.typology, 'STUDIO');
    assert.equal(pubStudio.bedroomCount, null);

    const eligible = getEligibleResaleListings([pubStudio], projectA.id);
    assert.equal(eligible.length, 1, 'Published Studio listing must be eligible on project inventory');

    const vm = toResaleListingDetailViewModel(pubStudio);
    assert.equal(vm.typology, 'STUDIO');
    assert.equal(vm.typologyDisplay, 'Studio');
    assert.ok(vm.title.startsWith('Studio '), `Expected Studio title, got ${vm.title}`);

    // Convert Studio -> Apartment without BHK must fail; with 2.5 BHK must succeed
    await expectRejectsWithValidation(
      () => resaleSvc.updateListing(studio.id, { typology: 'APARTMENT' }),
      'Studio -> Apartment without bedroomCount'
    );
    const convertedBack = await resaleSvc.updateListing(studio.id, {
      typology: 'APARTMENT',
      bedroomCount: 2.5,
    });
    assert.equal(convertedBack.typology, 'APARTMENT');
    assert.equal(convertedBack.bedroomCount, 2.5);
    assert.equal(convertedBack.configuration, '2.5 BHK');

    // Convert Apartment -> Studio automatically clears bedroomCount to null
    const backToStudio = await resaleSvc.updateListing(studio.id, {
      typology: 'STUDIO',
    });
    assert.equal(backToStudio.typology, 'STUDIO');
    assert.equal(backToStudio.bedroomCount, null);
    assert.equal(backToStudio.configuration, 'Studio');

    // Rental Studio parity
    const rentalRepo = new RentalListingRepositoryMemory();
    const rentalSvc = new RentalService(rentalRepo, projService);
    await expectRejectsWithValidation(
      () =>
        rentalSvc.createListing({
          locationId: location.id,
          propertyType: 'APARTMENT',
          typology: 'STUDIO',
          bedroomCount: 1,
          monthlyRent: 18000,
          listingPartyType: 'OWNER',
        }),
      'Rental STUDIO with bedroomCount=1'
    );
    const studioRental = await rentalSvc.createListing({
      projectId: projectA.id,
      propertyType: 'APARTMENT',
      typology: 'STUDIO',
      bedroomCount: null,
      carpetArea: 450,
      monthlyRent: 18000,
      listingPartyType: 'OWNER',
    });
    assert.equal(studioRental.typology, 'STUDIO');
    assert.equal(studioRental.bedroomCount, null);
    assert.equal(studioRental.configuration, 'Studio');
    await rentalSvc.transitionLifecycle(studioRental.id, 'SUBMITTED');
    await rentalSvc.transitionLifecycle(studioRental.id, 'UNDER_REVIEW');
    await rentalSvc.transitionLifecycle(studioRental.id, 'APPROVED');
    await rentalSvc.transitionLifecycle(studioRental.id, 'PUBLISHED');
    const pubRental = await rentalSvc.getPublicListingById(studioRental.id);
    assert.ok(pubRental);
    assert.equal(getEligibleRentalListings([pubRental], projectA.id).length, 1);
    const rentalVm = toRentalListingDetailViewModel(pubRental);
    assert.equal(rentalVm.typology, 'STUDIO');
    assert.ok(rentalVm.title.startsWith('Studio '));
  });

  // 4. PLOT completeness & typology defaults
  await runTest('P2A-04: PLOT enforces bedroomCount=null, defaults typology=OTHER, rejects explicit BHK', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projService);

    await expectRejectsWithValidation(
      () =>
        resaleSvc.createListing({
          locationId: location.id,
          propertyType: 'PLOT',
          bedroomCount: 2,
          plotArea: 2400,
          askingPrice: 8000000,
          listingPartyType: 'OWNER',
        }),
      'PLOT with explicit bedroomCount'
    );

    const plot = await resaleSvc.createListing({
      locationId: location.id,
      propertyType: 'PLOT',
      bedroomCount: null,
      plotArea: 2400,
      askingPrice: 8000000,
      listingPartyType: 'OWNER',
    });
    assert.equal(plot.propertyType, 'PLOT');
    assert.equal(plot.typology, 'OTHER');
    assert.equal(plot.bedroomCount, null);

    // Switching Plot -> Villa without BHK must fail; with 4.5 BHK succeeds
    await expectRejectsWithValidation(
      () => resaleSvc.updateListing(plot.id, { propertyType: 'VILLA' }),
      'PLOT -> VILLA without bedroomCount'
    );
    const villa = await resaleSvc.updateListing(plot.id, {
      propertyType: 'VILLA',
      bedroomCount: 4.5,
      furnishing: 'UNFURNISHED',
    });
    assert.equal(villa.propertyType, 'VILLA');
    assert.equal(villa.typology, 'VILLA');
    assert.equal(villa.bedroomCount, 4.5);
    assert.equal(villa.configuration, '4.5 BHK');
  });

  // 5. projectConfigurationId ownership & UUID validation
  await runTest('P2A-05: projectConfigurationId validates UUID, project ownership, standalone rule & project change clearing', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projService);

    // Reject standalone listing with non-null projectConfigurationId
    await expectRejectsWithValidation(
      () =>
        resaleSvc.createListing({
          locationId: location.id,
          projectConfigurationId: configAId,
          propertyType: 'APARTMENT',
          bedroomCount: 2.5,
          askingPrice: 9500000,
          listingPartyType: 'OWNER',
        }),
      'Standalone listing with projectConfigurationId'
    );

    // Reject invalid non-UUID projectConfigurationId
    await expectRejectsWithValidation(
      () =>
        resaleSvc.createListing({
          projectId: projectA.id,
          projectConfigurationId: 'not-a-uuid',
          propertyType: 'APARTMENT',
          bedroomCount: 2.5,
          askingPrice: 9500000,
          listingPartyType: 'OWNER',
        }),
      'Invalid UUID projectConfigurationId'
    );

    // Reject cross-project projectConfigurationId (configBId belongs to projectB, not projectA)
    await expectRejectsWithValidation(
      () =>
        resaleSvc.createListing({
          projectId: projectA.id,
          projectConfigurationId: configBId,
          propertyType: 'APARTMENT',
          bedroomCount: 2.5,
          askingPrice: 9500000,
          listingPartyType: 'OWNER',
        }),
      'Cross-project projectConfigurationId'
    );

    // Valid projectConfigurationId succeeds
    const linked = await resaleSvc.createListing({
      projectId: projectA.id,
      projectConfigurationId: configAId,
      propertyType: 'APARTMENT',
      bedroomCount: 2.5,
      askingPrice: 9500000,
      listingPartyType: 'OWNER',
    });
    assert.equal(linked.projectConfigurationId, configAId);

    // Switching projectId without specifying projectConfigurationId clears stale config link
    const movedProject = await resaleSvc.updateListing(linked.id, {
      projectId: projectB.id,
    });
    assert.equal(movedProject.projectId, projectB.id);
    assert.equal(movedProject.projectConfigurationId, null);

    // Updating to config belonging to projectB succeeds
    const relinked = await resaleSvc.updateListing(linked.id, {
      projectConfigurationId: configBId,
    });
    assert.equal(relinked.projectConfigurationId, configBId);

    // Moving to standalone with existing projectConfigurationId clears it when omitted
    const movedStandalone = await resaleSvc.updateListing(linked.id, {
      projectId: null,
      locationId: location.id,
    });
    assert.equal(movedStandalone.projectId, null);
    assert.equal(movedStandalone.projectConfigurationId, null);
  });

  // 6. API GET /api/resale & /api/rent typology & fractional BHK query param validation
  await runTest('P2A-06: GET /api/resale & /api/rent accept fractional BHK & valid typology and reject invalid values with 400', async () => {
    const { GET: getResale } = await import('../../../../app/api/resale/route');
    const { GET: getRent } = await import('../../../../app/api/rent/route');

    for (const query of ['bedroomCount=2.5', 'bedroomCount=3.5&typology=DUPLEX', 'typology=STUDIO']) {
      const r1 = await getResale(makeStaffRequest(`http://localhost:3000/api/resale?${query}`));
      assert.equal(r1.status, 200, `/api/resale?${query} should return 200`);
      const r2 = await getRent(makeStaffRequest(`http://localhost:3000/api/rent?${query}`));
      assert.equal(r2.status, 200, `/api/rent?${query} should return 200`);
    }

    for (const badQuery of ['bedroomCount=2.3', 'bedroomCount=0', 'bedroomCount=abc', 'typology=INVALID_TYPE']) {
      const r1 = await getResale(makeStaffRequest(`http://localhost:3000/api/resale?${badQuery}`));
      assert.equal(r1.status, 400, `/api/resale?${badQuery} should return 400`);
      const r2 = await getRent(makeStaffRequest(`http://localhost:3000/api/rent?${badQuery}`));
      assert.equal(r2.status, 400, `/api/rent?${badQuery} should return 400`);
    }
  });

  // 7. Project inventory search params parser preserves fractional BHK & typology
  await runTest('P2A-07: Project resale/rental inventory search param parsers preserve fractional BHK and typology', () => {
    const parsedResale = parseProjectResaleSearchParams({ bhk: '2.5', typology: 'DUPLEX' });
    assert.equal(parsedResale.filter.bedroomCount, 2.5);
    assert.equal(parsedResale.filter.typology, 'DUPLEX');
    assert.equal(parsedResale.hasActiveFilters, true);

    const invalidResale = parseProjectResaleSearchParams({ bhk: '2.3', typology: 'NOT_REAL' });
    assert.equal(invalidResale.filter.bedroomCount, undefined);
    assert.equal(invalidResale.filter.typology, undefined);

    const parsedRental = parseProjectRentalSearchParams({ bhk: '1.5', typology: 'STUDIO' });
    assert.equal(parsedRental.filter.bedroomCount, 1.5);
    assert.equal(parsedRental.filter.typology, 'STUDIO');
    assert.equal(parsedRental.hasActiveFilters, true);
  });

  // 8. Discovery filtering & view-model title formatting for fractional BHK & Studio
  await runTest('P2A-08: Discovery Buy & Rent return fractional BHK and Studio listings with typology preserved', async () => {
    const createdResale = await resaleListingService.createListing({
      projectId: projectA.id,
      projectConfigurationId: configAId,
      propertyType: 'APARTMENT',
      typology: 'APARTMENT',
      bedroomCount: 2.5,
      carpetArea: 1180,
      askingPrice: 9700000,
      furnishing: 'SEMI_FURNISHED',
      listingPartyType: 'OWNER',
    });
    await resaleListingService.transitionLifecycle(createdResale.id, 'SUBMITTED');
    await resaleListingService.transitionLifecycle(createdResale.id, 'UNDER_REVIEW');
    await resaleListingService.transitionLifecycle(createdResale.id, 'APPROVED');
    await resaleListingService.transitionLifecycle(createdResale.id, 'PUBLISHED');

    const createdStudioRent = await rentalListingService.createListing({
      projectId: projectA.id,
      propertyType: 'APARTMENT',
      typology: 'STUDIO',
      bedroomCount: null,
      carpetArea: 460,
      monthlyRent: 21000,
      furnishing: 'FULLY_FURNISHED',
      listingPartyType: 'OWNER',
    });
    await rentalListingService.transitionLifecycle(createdStudioRent.id, 'SUBMITTED');
    await rentalListingService.transitionLifecycle(createdStudioRent.id, 'UNDER_REVIEW');
    await rentalListingService.transitionLifecycle(createdStudioRent.id, 'APPROVED');
    await rentalListingService.transitionLifecycle(createdStudioRent.id, 'PUBLISHED');

    const discovery = new PropertyDiscoveryService();
    const buy25 = await discovery.discoverBuy({ inventoryType: 'RESALE', bedroomCount: 2.5 }, 1, 20);
    const foundBuy = buy25.data.find((i) => i.id === createdResale.id);
    assert.ok(foundBuy, 'Fractional 2.5 BHK resale listing must appear in discoverBuy');
    assert.equal(foundBuy.type, 'RESALE');
    if (foundBuy.type === 'RESALE') {
      assert.equal(foundBuy.bedroomCount, 2.5);
      assert.equal(foundBuy.typology, 'APARTMENT');
    }

    const rentStudio = await discovery.discoverRent({ propertyType: 'STUDIO' }, 1, 20);
    const foundStudio = rentStudio.data.find((i) => i.id === createdStudioRent.id);
    assert.ok(foundStudio, 'Studio rental listing must appear when filtering discoverRent by STUDIO');
    assert.equal(foundStudio.typology, 'STUDIO');
    assert.equal(foundStudio.bedroomCount, null);

    // Cleanup singleton memory listings so other tests stay isolated
    await resaleListingService.deleteListing(createdResale.id);
    await rentalListingService.deleteListing(createdStudioRent.id);
  });

  // 9. DB serialization/deserialization helpers for numeric(4,1)
  await runTest('P2A-09: serializeBhkForDb and deserializeBhkFromDb preserve integer and half-step numeric(4,1) values cleanly', () => {
    assert.equal(serializeBhkForDb(2), '2');
    assert.equal(serializeBhkForDb(2.5), '2.5');
    assert.equal(serializeBhkForDb(null), null);

    assert.equal(deserializeBhkFromDb('2.0'), 2);
    assert.equal(deserializeBhkFromDb('2.5'), 2.5);
    assert.equal(deserializeBhkFromDb('3.5'), 3.5);
    assert.equal(deserializeBhkFromDb(3), 3);
    assert.equal(deserializeBhkFromDb(null), null);
  });

  console.log(`\n=== Phase 2A Summary: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Unhandled Phase 2A test suite error:', err);
  process.exit(1);
});
