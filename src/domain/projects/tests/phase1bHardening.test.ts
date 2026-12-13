/**
 * Great Homes V2 — Phase 1B Hardening Verification Suite
 * Covers RBAC scoping, zero cross-type capability bleed, create/update validation parity,
 * PLOT normalization, verification state integrity, cache invalidation, and media route security.
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.GH_STAFF_SESSION_SECRET = 'phase1b-staff-session-secret-minimum-32-chars';
process.env.GH_STAFF_TEST_SHARED_SECRET = 'phase1b-staff-test-shared-secret-minimum-32-chars';

import {
  hasCapability,
  getRequiredMediaCapabilities,
  type StaffCapability,
} from '@/src/domain/auth/capabilities';
import {
  ResaleListingRepositoryMemory,
  resaleListingRepository as singletonResaleRepo,
} from '@/src/domain/projects/repositories/resaleRepository';
import {
  RentalListingRepositoryMemory,
  rentalListingRepository as singletonRentalRepo,
} from '@/src/domain/projects/repositories/rentalRepository';
import { ResaleListingService, ValidationError as ResaleValidationError } from '@/src/domain/projects/services/resaleService';
import { RentalService, ValidationError as RentalValidationError } from '@/src/domain/projects/services/rentalService';
import { ProjectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import {
  projectRepository,
  projectConfigurationRepository,
  projectMediaRepository,
  projectReraRepository,
  amenityRepository,
  projectFaqRepository,
} from '@/src/infrastructure/repositories/memory/projectRepositoryMemory';
import { developerRepository } from '@/src/infrastructure/repositories/memory/developerRepositoryMemory';
import { locationRepository } from '@/src/infrastructure/repositories/memory/locationRepositoryMemory';
import { mediaRepository } from '@/src/domain/media/repositories/mediaRepository';
import { runInTestIsolation } from '@/src/lib/testIsolationContext';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`[FAIL] ${name}`);
    console.error(`       ${err?.stack || err?.message || err}`);
  }
}

function makeStaffRequest(
  url: string,
  options: {
    method?: string;
    role?: string | null;
    body?: any;
    rawBody?: string;
    testIsolated?: boolean;
  } = {}
): NextRequest {
  const headers: Record<string, string> = {};
  if (options.role) {
    headers['x-staff-test-token'] = process.env.GH_STAFF_TEST_SHARED_SECRET!;
    headers['x-staff-role'] = options.role;
    headers['x-staff-user'] = `test-${options.role.toLowerCase()}`;
  }
  if (options.testIsolated) {
    headers['x-test-isolated'] = 'true';
    if (!headers['x-staff-test-token']) {
      headers['x-staff-test-token'] = process.env.GH_STAFF_TEST_SHARED_SECRET!;
    }
  }
  const hasJson = options.body !== undefined || options.rawBody !== undefined;
  if (hasJson) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method: options.method || 'GET',
    headers,
    body:
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
  });
}

async function expectRejectsWithValidation(fn: () => Promise<any>, messagePattern?: RegExp) {
  let caught: any = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, 'Expected function to throw an error');
  if (messagePattern) {
    assert.match(String(caught.message || ''), messagePattern);
  }
}

async function main() {
  console.log('==============================================================');
  console.log('GREAT HOMES V2 — PHASE 1B HARDENING VERIFICATION SUITE');
  console.log('==============================================================\n');

  singletonResaleRepo.enableTestMemoryPersistence(true);
  singletonResaleRepo.clearMemoryForTesting();
  singletonRentalRepo.enableTestMemoryPersistence(true);
  singletonRentalRepo.clearMemoryForTesting();

  // Seed in-memory master records used by singletons & API routes
  const dev = await developerRepository.create({
    name: 'Phase1B Dev',
    slug: 'phase1b-dev',
    status: 'PUBLISHED',
    featured: false,
  } as any);

  const location = await locationRepository.create({
    name: 'Phase1B Locality',
    slug: 'phase1b-locality',
    type: 'LOCALITY',
    status: 'PUBLISHED',
    featured: false,
  } as any);

  const projServiceSingleton = new ProjectIntelligenceService(
    projectRepository,
    projectConfigurationRepository,
    projectMediaRepository,
    projectReraRepository,
    amenityRepository,
    projectFaqRepository,
    developerRepository,
    locationRepository
  );

  const project = await projServiceSingleton.createProject({
    developerId: dev.id,
    locationId: location.id,
    name: 'Phase1B Heights',
    slug: 'phase1b-heights',
    status: 'READY_TO_MOVE',
    propertyType: 'APARTMENT',
    lifecycleStatus: 'PUBLISHED',
  });

  // ---------------------------------------------------------------------------
  // 1. RBAC Scoping & Zero Cross-Type Bleed
  // ---------------------------------------------------------------------------
  await runTest('RBAC-01: Sales roles have amenity/media capabilities strictly scoped to resale & rental', () => {
    for (const role of ['SALES', 'SALES_EXECUTIVE', 'SALES_MANAGER'] as const) {
      assert.equal(hasCapability(role, 'amenity.read'), true, `${role} needs amenity.read`);
      assert.equal(hasCapability(role, 'resale.manageAmenities'), true, `${role} needs resale.manageAmenities`);
      assert.equal(hasCapability(role, 'rental.manageAmenities'), true, `${role} needs rental.manageAmenities`);
      assert.equal(hasCapability(role, 'resale.manageMedia'), true, `${role} needs resale.manageMedia`);
      assert.equal(hasCapability(role, 'rental.manageMedia'), true, `${role} needs rental.manageMedia`);

      // Denied broad / elevated capabilities
      assert.equal(hasCapability(role, 'MANAGE_MEDIA'), false, `${role} must not have MANAGE_MEDIA`);
      assert.equal(hasCapability(role, 'MANAGE_RESALE'), false, `${role} must not have MANAGE_RESALE`);
      assert.equal(hasCapability(role, 'MANAGE_RENTAL'), false, `${role} must not have MANAGE_RENTAL`);
      assert.equal(hasCapability(role, 'project.create'), false, `${role} must not have project.create`);
      assert.equal(hasCapability(role, 'project.update'), false, `${role} must not have project.update`);
      assert.equal(hasCapability(role, 'project.publish'), false, `${role} must not have project.publish`);
      assert.equal(hasCapability(role, 'MANAGE_PROJECTS'), false, `${role} must not have MANAGE_PROJECTS`);
      assert.equal(hasCapability(role, 'resale.publish'), false, `${role} must not have resale.publish`);
      assert.equal(hasCapability(role, 'rental.publish'), false, `${role} must not have rental.publish`);
      assert.equal(hasCapability(role, 'resale.manageVerification'), false, `${role} must not manage resale verification`);
      assert.equal(hasCapability(role, 'rental.manageVerification'), false, `${role} must not manage rental verification`);
      assert.equal(hasCapability(role, 'furnishing.read'), true, `${role} needs scoped furnishing.read`);
      assert.equal(hasCapability(role, 'resale.manageFurnishings'), true, `${role} needs resale.manageFurnishings`);
      assert.equal(hasCapability(role, 'rental.manageFurnishings'), true, `${role} needs rental.manageFurnishings`);
      assert.equal(hasCapability(role, 'furnishing.create'), false, `${role} must not create master furnishing items`);
      assert.equal(hasCapability(role, 'furnishing.update'), false, `${role} must not update master furnishing items`);
      assert.equal(hasCapability(role, 'furnishing.delete'), false, `${role} must not delete master furnishing items`);
    }
  });

  await runTest('RBAC-02: Zero cross-type listing.* bleed and strict media cap mapping', () => {
    assert.equal(hasCapability('SALES', 'listing.manageMedia'), false);
    assert.equal(hasCapability('SALES', 'listing.manageAmenities'), false);
    assert.equal(hasCapability('SALES', 'listing.manageFurnishings'), false);
    assert.equal(hasCapability('SALES_MANAGER', 'listing.manageMedia'), false);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'listing.manageAmenities'), false);
    assert.equal(hasCapability('SALES_EXECUTIVE', 'listing.manageFurnishings'), false);
    assert.equal(hasCapability('PROPERTY_MANAGER', 'resale.publish'), false);
    assert.equal(hasCapability('PROPERTY_MANAGER', 'rental.publish'), false);

    assert.deepEqual(getRequiredMediaCapabilities('RESALE'), ['resale.manageMedia', 'MANAGE_MEDIA']);
    assert.deepEqual(getRequiredMediaCapabilities('RENTAL'), ['rental.manageMedia', 'MANAGE_MEDIA']);
    assert.deepEqual(getRequiredMediaCapabilities('PROJECT'), ['MANAGE_MEDIA']);
    assert.deepEqual(getRequiredMediaCapabilities('DEVELOPER'), ['MANAGE_MEDIA']);
    assert.deepEqual(getRequiredMediaCapabilities('GENERAL'), ['MANAGE_MEDIA']);
    assert.deepEqual(getRequiredMediaCapabilities(''), ['MANAGE_MEDIA']);
  });

  // ---------------------------------------------------------------------------
  // 2. Service Hardening: Allowlists, Parity, PLOT Normalization, Verification & Cache
  // ---------------------------------------------------------------------------
  await runTest('SVC-01: ResaleListingService rejects protected/unknown fields & enforces validation parity on create/update', async () => {
    const repo = new ResaleListingRepositoryMemory();
    const svc = new ResaleListingService(repo, projServiceSingleton);

    // Reject protected fields on create
    for (const key of ['id', 'slug', 'lifecycleStatus', 'verificationStatus', 'verifiedAt', 'verifiedBy', 'createdAt', 'updatedAt', 'unknownField'] as const) {
      await expectRejectsWithValidation(() =>
        svc.createListing({
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          askingPrice: 8000000,
          furnishing: 'UNFURNISHED',
          listingPartyType: 'OWNER',
          [key]: 'tampered',
        } as any)
      );
    }

    // Reject invalid non-half-step bedroomCount (2.3 is invalid; 0.5 increments like 2.5 are valid in Phase 2A) & negative askingPrice & inverted areas
    await expectRejectsWithValidation(() =>
      svc.createListing({
        projectId: project.id,
        propertyType: 'APARTMENT',
        configuration: '2.3 BHK',
        bedroomCount: 2.3,
        askingPrice: 8000000,
        furnishing: 'UNFURNISHED',
        listingPartyType: 'OWNER',
      })
    );
    await expectRejectsWithValidation(() =>
      svc.createListing({
        projectId: project.id,
        propertyType: 'APARTMENT',
        configuration: '2 BHK',
        bedroomCount: 2,
        askingPrice: -100,
        furnishing: 'UNFURNISHED',
        listingPartyType: 'OWNER',
      })
    );
    await expectRejectsWithValidation(() =>
      svc.createListing({
        projectId: project.id,
        propertyType: 'APARTMENT',
        configuration: '2 BHK',
        bedroomCount: 2,
        carpetArea: 1400,
        builtUpArea: 1200,
        askingPrice: 8000000,
        furnishing: 'UNFURNISHED',
        listingPartyType: 'OWNER',
      })
    );

    const created = await svc.createListing({
      projectId: project.id,
      propertyType: 'INDEPENDENT_HOUSE',
      configuration: '3 BHK',
      bedroomCount: 3,
      carpetArea: 1200,
      builtUpArea: 1500,
      superBuiltUpArea: 1800,
      askingPrice: 12000000,
      furnishing: 'SEMI_FURNISHED',
      listingPartyType: 'LISTING_PARTNER',
      listingPartyDisplayName: 'Partner Advisory',
      customLocalityDisplay: 'Golf Green',
      brokerName: 'Broker A',
    });
    assert.equal(created.propertyType, 'INDEPENDENT_HOUSE');
    assert.equal(created.listingPartyDisplayName, 'Partner Advisory');

    // Update parity: reject protected/unknown keys, invalid area inversion, negative price
    for (const key of ['id', 'slug', 'lifecycleStatus', 'verificationStatus', 'verifiedAt', 'verifiedBy', 'createdAt', 'updatedAt', 'rogueKey'] as const) {
      await expectRejectsWithValidation(() =>
        svc.updateListing(created.id, { [key]: 'tampered' } as any)
      );
    }
    await expectRejectsWithValidation(() =>
      svc.updateListing(created.id, { bedroomCount: 2.3 })
    );
    await expectRejectsWithValidation(() =>
      svc.updateListing(created.id, { askingPrice: 0 })
    );
    await expectRejectsWithValidation(() =>
      svc.updateListing(created.id, { carpetArea: 1900 })
    );

    // Omitted undefined fields preserved while explicit null clears optional fields
    const patched = await svc.updateListing(created.id, {
      askingPrice: 12500000,
      customLocalityDisplay: null,
    });
    assert.equal(patched.askingPrice, 12500000);
    assert.equal(patched.customLocalityDisplay, null);
    assert.equal(patched.brokerName, 'Broker A', 'Omitted optional field must be preserved');
    assert.equal(patched.bedroomCount, 3);
  });

  await runTest('SVC-02: RentalService enforces allowlists, non-negative deposit/maintenance, admin DTO displayName & PLOT normalization', async () => {
    const repo = new RentalListingRepositoryMemory();
    const svc = new RentalService(repo, projServiceSingleton);

    for (const key of ['id', 'slug', 'lifecycleStatus', 'verificationStatus', 'verifiedAt', 'verifiedBy', 'createdAt', 'updatedAt', 'extraCol'] as const) {
      await expectRejectsWithValidation(() =>
        svc.createListing({
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          monthlyRent: 35000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
          [key]: 'bad',
        } as any)
      );
    }

    await expectRejectsWithValidation(() =>
      svc.createListing({
        projectId: project.id,
        propertyType: 'APARTMENT',
        configuration: '2 BHK',
        bedroomCount: 2,
        monthlyRent: 35000,
        maintenance: -1,
        furnishing: 'SEMI_FURNISHED',
        listingPartyType: 'OWNER',
      })
    );
    await expectRejectsWithValidation(() =>
      svc.createListing({
        projectId: project.id,
        propertyType: 'PLOT',
        monthlyRent: 35000,
        listingPartyType: 'OWNER',
      })
    );

    const created = await svc.createListing({
      projectId: project.id,
      propertyType: 'APARTMENT',
      configuration: '2 BHK',
      bedroomCount: 2,
      carpetArea: 950,
      builtUpArea: 1150,
      monthlyRent: 40000,
      maintenance: 4000,
      securityDeposit: 120000,
      furnishing: 'FULLY_FURNISHED',
      listingPartyType: 'LISTING_PARTNER',
      listingPartyDisplayName: 'Bengal Rentals Desk',
      brokerName: 'Rental Broker',
    });

    assert.equal(created.listingPartyDisplayName, 'Bengal Rentals Desk');
    const pub = await (async () => {
      await svc.transitionLifecycle(created.id, 'SUBMITTED');
      await svc.transitionLifecycle(created.id, 'UNDER_REVIEW');
      await svc.transitionLifecycle(created.id, 'APPROVED');
      await svc.transitionLifecycle(created.id, 'PUBLISHED');
      return svc.getPublicListingById(created.id);
    })();
    assert.ok(pub);
    assert.equal((pub as any).listingPartyDisplayName, undefined, 'PublicRentalListingDto must not expose internal partner display override if stripped');

    // Update parity + PLOT normalization
    await expectRejectsWithValidation(() => svc.updateListing(created.id, { securityDeposit: -50 }));
    await expectRejectsWithValidation(() => svc.updateListing(created.id, { bedroomCount: 2.3 }));
    await expectRejectsWithValidation(() => svc.updateListing(created.id, { builtUpArea: 800 })); // below existing carpetArea 950

    const convertedToPlot = await svc.updateListing(created.id, {
      propertyType: 'PLOT',
      plotArea: 2400,
    });
    assert.equal(convertedToPlot.propertyType, 'PLOT');
    assert.equal(convertedToPlot.bedroomCount, null);
    assert.equal(convertedToPlot.carpetArea, null);
    assert.equal(convertedToPlot.builtUpArea, null);
    assert.equal(convertedToPlot.superBuiltUpArea, null);
    assert.equal(convertedToPlot.floorCategory, null);
    assert.equal(convertedToPlot.plotArea, 2400);
  });

  await runTest('SVC-03: Verification state integrity & cache invalidation timing for Resale and Rental', async () => {
    const resaleRepo = new ResaleListingRepositoryMemory();
    const resaleSvc = new ResaleListingService(resaleRepo, projServiceSingleton);
    let resaleCacheInvalidations = 0;
    const origResaleInvalidate = resaleSvc.invalidatePublishedCache.bind(resaleSvc);
    resaleSvc.invalidatePublishedCache = () => {
      resaleCacheInvalidations++;
      origResaleInvalidate();
    };

    const r = await resaleSvc.createListing({
      locationId: location.id,
      propertyType: 'PLOT',
      plotArea: 1800,
      askingPrice: 9500000,
      listingPartyType: 'OWNER',
    });
    assert.equal(r.bedroomCount, null);
    assert.equal(r.carpetArea, null);
    assert.equal(resaleCacheInvalidations, 1, 'Create invalidates cache once');

    // Failed update / transition / nonexistent delete MUST NOT invalidate cache
    await expectRejectsWithValidation(() => resaleSvc.updateListing(r.id, { askingPrice: -10 }));
    await expectRejectsWithValidation(() => resaleSvc.transitionLifecycle(r.id, 'PUBLISHED'));
    const deletedMissing = await resaleSvc.deleteListing('non-existent-resale-id');
    assert.equal(deletedMissing, false);
    assert.equal(resaleCacheInvalidations, 1, 'Failed mutations must not invalidate cache');

    const verified = await resaleSvc.setVerificationStatus(r.id, 'VERIFIED', 'verifier-1');
    assert.equal(verified.verificationStatus, 'VERIFIED');
    assert.ok(verified.verifiedAt);
    assert.equal(verified.verifiedBy, 'verifier-1');
    assert.equal(resaleCacheInvalidations, 2);

    const rejected = await resaleSvc.setVerificationStatus(r.id, 'REJECTED', 'verifier-1');
    assert.equal(rejected.verificationStatus, 'REJECTED');
    assert.equal(rejected.verifiedAt, null, 'Rejecting must clear verifiedAt');
    assert.equal(rejected.verifiedBy, null, 'Rejecting must clear verifiedBy');
    assert.equal(resaleCacheInvalidations, 3);

    const deletedReal = await resaleSvc.deleteListing(r.id);
    assert.equal(deletedReal, true);
    assert.equal(resaleCacheInvalidations, 4);

    // Rental cache & verification check
    const rentalRepo = new RentalListingRepositoryMemory();
    const rentalSvc = new RentalService(rentalRepo, projServiceSingleton);
    let rentalCacheInvalidations = 0;
    const origRentalInvalidate = rentalSvc.invalidatePublishedCache.bind(rentalSvc);
    rentalSvc.invalidatePublishedCache = () => {
      rentalCacheInvalidations++;
      origRentalInvalidate();
    };

    const rent = await rentalSvc.createListing({
      locationId: location.id,
      propertyType: 'VILLA',
      configuration: '4 BHK',
      bedroomCount: 4,
      carpetArea: 2800,
      monthlyRent: 110000,
      furnishing: 'SEMI_FURNISHED',
      listingPartyType: 'OWNER',
    });
    assert.equal(rentalCacheInvalidations, 1);

    await expectRejectsWithValidation(() => rentalSvc.updateListing(rent.id, { monthlyRent: -5 }));
    await expectRejectsWithValidation(() => rentalSvc.transitionLifecycle(rent.id, 'PUBLISHED'));
    assert.equal(await rentalSvc.deleteListing('missing-rental-id'), false);
    assert.equal(rentalCacheInvalidations, 1, 'Failed rental mutations must not invalidate cache');

    const rentVerified = await rentalSvc.updateVerification(rent.id, 'VERIFIED', 'verifier-2');
    assert.equal(rentVerified.verificationStatus, 'VERIFIED');
    assert.ok(rentVerified.verifiedAt);
    assert.equal(rentVerified.verifiedBy, 'verifier-2');

    const rentUnverified = await rentalSvc.updateVerification(rent.id, 'UNVERIFIED', 'verifier-2');
    assert.equal(rentUnverified.verifiedAt, null, 'Reverting to UNVERIFIED must clear verifiedAt');
    assert.equal(rentUnverified.verifiedBy, null, 'Reverting to UNVERIFIED must clear verifiedBy');
  });

  // ---------------------------------------------------------------------------
  // 3. Resale & Rental API Routes: Query Validation, Malformed JSON, RBAC, Media Ownership
  // ---------------------------------------------------------------------------
  await runTest('API-LIST-01: GET /api/resale & /api/rent validate half-step BHK & reject malformed query params', async () => {
    const { GET: getResale } = await import('../../../../app/api/resale/route');
    const { GET: getRent } = await import('../../../../app/api/rent/route');

    for (const bad of ['2.3', '0', '2abc', '-1']) {
      const r1 = await getResale(makeStaffRequest(`http://localhost:3000/api/resale?bedroomCount=${bad}`));
      assert.equal(r1.status, 400, `/api/resale?bedroomCount=${bad} must return 400`);
      const r2 = await getRent(makeStaffRequest(`http://localhost:3000/api/rent?bedroomCount=${bad}`));
      assert.equal(r2.status, 400, `/api/rent?bedroomCount=${bad} must return 400`);
    }

    for (const good of ['2', '2.5']) {
      const ok1 = await getResale(makeStaffRequest(`http://localhost:3000/api/resale?bedroomCount=${good}`));
      assert.equal(ok1.status, 200, `/api/resale?bedroomCount=${good} must return 200`);
      const ok2 = await getRent(makeStaffRequest(`http://localhost:3000/api/rent?bedroomCount=${good}`));
      assert.equal(ok2.status, 200, `/api/rent?bedroomCount=${good} must return 200`);
    }
  });

  await runTest('API-LIST-02: Resale & Rental POST/PATCH/Status/Lifecycle/Verification enforce RBAC & 400 validation', async () => {
    const { POST: postResale } = await import('../../../../app/api/resale/route');
    const { PATCH: patchResale } = await import('../../../../app/api/resale/[id]/route');
    const { POST: postResaleStatus } = await import('../../../../app/api/resale/[id]/status/route');
    const { POST: postRent } = await import('../../../../app/api/rent/route');
    const { PATCH: patchRent } = await import('../../../../app/api/rent/[id]/route');
    const { PATCH: patchRentLifecycle } = await import('../../../../app/api/rent/[id]/lifecycle/route');
    const { PATCH: patchRentVerification } = await import('../../../../app/api/rent/[id]/verification/route');

    // Malformed JSON -> 400
    const badJsonResale = await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        rawBody: '{bad-json',
      })
    );
    assert.equal(badJsonResale.status, 400);

    // Create valid resale & rental as SALES
    const createResaleRes = await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          carpetArea: 1000,
          askingPrice: 9000000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    );
    assert.equal(createResaleRes.status, 201);
    const resaleId = (await createResaleRes.json()).data.id;

    // Protected field injection on PATCH -> 400
    const patchResaleProtected = await patchResale(
      makeStaffRequest(`http://localhost:3000/api/resale/${resaleId}`, {
        method: 'PATCH',
        role: 'SALES',
        body: { lifecycleStatus: 'PUBLISHED' },
      }),
      { params: Promise.resolve({ id: resaleId }) }
    );
    assert.equal(patchResaleProtected.status, 400);

    // SALES & PROPERTY_MANAGER blocked from resale.publish and resale.manageVerification (403)
    const resalePublishDenied = await postResaleStatus(
      makeStaffRequest(`http://localhost:3000/api/resale/${resaleId}/status`, {
        method: 'POST',
        role: 'PROPERTY_MANAGER',
        body: { action: 'transition', status: 'PUBLISHED' },
      }),
      { params: Promise.resolve({ id: resaleId }) }
    );
    assert.equal(resalePublishDenied.status, 403);

    const resaleVerifyDenied = await postResaleStatus(
      makeStaffRequest(`http://localhost:3000/api/resale/${resaleId}/status`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        body: { action: 'verify', status: 'VERIFIED' },
      }),
      { params: Promise.resolve({ id: resaleId }) }
    );
    assert.equal(resaleVerifyDenied.status, 403);

    // Rental create & lifecycle/verification enforcement
    const createRentRes = await postRent(
      makeStaffRequest('http://localhost:3000/api/rent', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          carpetArea: 1000,
          monthlyRent: 38000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    );
    assert.equal(createRentRes.status, 201);
    const rentalId = (await createRentRes.json()).data.id;

    const patchRentProtected = await patchRent(
      makeStaffRequest(`http://localhost:3000/api/rent/${rentalId}`, {
        method: 'PATCH',
        role: 'SALES',
        body: { verificationStatus: 'VERIFIED' },
      }),
      { params: Promise.resolve({ id: rentalId }) }
    );
    assert.equal(patchRentProtected.status, 400);

    const rentPublishDenied = await patchRentLifecycle(
      makeStaffRequest(`http://localhost:3000/api/rent/${rentalId}/lifecycle`, {
        method: 'PATCH',
        role: 'PROPERTY_MANAGER',
        body: { lifecycleStatus: 'PUBLISHED' },
      }),
      { params: Promise.resolve({ id: rentalId }) }
    );
    assert.equal(rentPublishDenied.status, 403);

    const rentVerifyDenied = await patchRentVerification(
      makeStaffRequest(`http://localhost:3000/api/rent/${rentalId}/verification`, {
        method: 'PATCH',
        role: 'SALES_MANAGER',
        body: { verificationStatus: 'VERIFIED' },
      }),
      { params: Promise.resolve({ id: rentalId }) }
    );
    assert.equal(rentVerifyDenied.status, 403);
  });

  await runTest('API-MEDIA-01: Listing media routes enforce existence (404), ownership (404), allowlist (400), and RBAC (401/403)', async () => {
    const { POST: postResale } = await import('../../../../app/api/resale/route');
    const { POST: postResaleMedia, PATCH: reorderResaleMedia } = await import('../../../../app/api/resale/[id]/media/route');
    const { PATCH: patchResaleMediaItem, DELETE: deleteResaleMediaItem } = await import('../../../../app/api/resale/[id]/media/[mediaId]/route');
    const { POST: postRent } = await import('../../../../app/api/rent/route');
    const { POST: postRentMedia, PATCH: reorderRentMedia } = await import('../../../../app/api/rent/[id]/media/route');
    const { PATCH: patchRentMediaItem, DELETE: deleteRentMediaItem } = await import('../../../../app/api/rent/[id]/media/[mediaId]/route');

    const rA = await (await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          askingPrice: 8000000,
          furnishing: 'UNFURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json();
    const rB = await (await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '3 BHK',
          bedroomCount: 3,
          askingPrice: 11000000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json();

    // Missing listing -> 404
    const missingResaleUpload = await postResaleMedia(
      makeStaffRequest('http://localhost:3000/api/resale/missing-resale/media', {
        method: 'POST',
        role: 'SALES',
        body: { url: '/uploads/a.webp' },
      }),
      { params: Promise.resolve({ id: 'missing-resale' }) }
    );
    assert.equal(missingResaleUpload.status, 404);

    // Add media to B
    const mediaBRes = await postResaleMedia(
      makeStaffRequest(`http://localhost:3000/api/resale/${rB.data.id}/media`, {
        method: 'POST',
        role: 'SALES',
        body: { url: '/uploads/resale-b.webp', caption: 'B Photo' },
      }),
      { params: Promise.resolve({ id: rB.data.id }) }
    );
    assert.equal(mediaBRes.status, 201);
    const mediaBId = (await mediaBRes.json()).data.id;

    // Cross-listing ownership checks on A using B's mediaId -> 404
    const crossPatch = await patchResaleMediaItem(
      makeStaffRequest(`http://localhost:3000/api/resale/${rA.data.id}/media/${mediaBId}`, {
        method: 'PATCH',
        role: 'SALES',
        body: { caption: 'Hijacked' },
      }),
      { params: Promise.resolve({ id: rA.data.id, mediaId: mediaBId }) }
    );
    assert.equal(crossPatch.status, 404);

    const crossDelete = await deleteResaleMediaItem(
      makeStaffRequest(`http://localhost:3000/api/resale/${rA.data.id}/media/${mediaBId}`, {
        method: 'DELETE',
        role: 'SALES',
      }),
      { params: Promise.resolve({ id: rA.data.id, mediaId: mediaBId }) }
    );
    assert.equal(crossDelete.status, 404);

    const crossReorder = await reorderResaleMedia(
      makeStaffRequest(`http://localhost:3000/api/resale/${rA.data.id}/media`, {
        method: 'PATCH',
        role: 'SALES',
        body: { items: [{ id: mediaBId, sortOrder: 5 }] },
      }),
      { params: Promise.resolve({ id: rA.data.id }) }
    );
    assert.equal(crossReorder.status, 404);

    // Allowlist check on valid item
    const badFieldPatch = await patchResaleMediaItem(
      makeStaffRequest(`http://localhost:3000/api/resale/${rB.data.id}/media/${mediaBId}`, {
        method: 'PATCH',
        role: 'SALES',
        body: { resaleListingId: rA.data.id },
      }),
      { params: Promise.resolve({ id: rB.data.id, mediaId: mediaBId }) }
    );
    assert.equal(badFieldPatch.status, 400);

    // Same cross-listing checks for Rental
    const rentA = await (await postRent(
      makeStaffRequest('http://localhost:3000/api/rent', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          monthlyRent: 32000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json();
    const rentB = await (await postRent(
      makeStaffRequest('http://localhost:3000/api/rent', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '3 BHK',
          bedroomCount: 3,
          monthlyRent: 52000,
          furnishing: 'FULLY_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json();

    const rentMediaB = await (await postRentMedia(
      makeStaffRequest(`http://localhost:3000/api/rent/${rentB.data.id}/media`, {
        method: 'POST',
        role: 'SALES',
        body: { url: '/uploads/rent-b.webp' },
      }),
      { params: Promise.resolve({ id: rentB.data.id }) }
    )).json();

    assert.equal(
      (await patchRentMediaItem(
        makeStaffRequest(`http://localhost:3000/api/rent/${rentA.data.id}/media/${rentMediaB.data.id}`, {
          method: 'PATCH',
          role: 'SALES',
          body: { caption: 'Hijacked' },
        }),
        { params: Promise.resolve({ id: rentA.data.id, mediaId: rentMediaB.data.id }) }
      )).status,
      404
    );
    assert.equal(
      (await deleteRentMediaItem(
        makeStaffRequest(`http://localhost:3000/api/rent/${rentA.data.id}/media/${rentMediaB.data.id}`, {
          method: 'DELETE',
          role: 'SALES',
        }),
        { params: Promise.resolve({ id: rentA.data.id, mediaId: rentMediaB.data.id }) }
      )).status,
      404
    );
    assert.equal(
      (await reorderRentMedia(
        makeStaffRequest(`http://localhost:3000/api/rent/${rentA.data.id}/media`, {
          method: 'PATCH',
          role: 'SALES',
          body: { items: [{ id: rentMediaB.data.id, sortOrder: 2 }] },
        }),
        { params: Promise.resolve({ id: rentA.data.id }) }
      )).status,
      404
    );
  });

  // ---------------------------------------------------------------------------
  // 4. Unified Admin Media Routes: Scoped RBAC & Atomic Reorder
  // ---------------------------------------------------------------------------
  await runTest('API-MEDIA-02: /api/admin/media/* enforces entity-scoped RBAC for SALES roles and atomic reorder', async () => {
    const { GET: listAdminMedia } = await import('../../../../app/api/admin/media/route');
    const { POST: uploadAdminMedia } = await import('../../../../app/api/admin/media/upload/route');
    const { GET: getMediaById, PATCH: patchMediaById, DELETE: deleteMediaById } = await import('../../../../app/api/admin/media/[id]/route');
    const { PATCH: patchFeatured } = await import('../../../../app/api/admin/media/[id]/featured/route');
    const { POST: replaceMedia } = await import('../../../../app/api/admin/media/[id]/replace/route');
    const { PATCH: reorderAdminMedia } = await import('../../../../app/api/admin/media/reorder/route');
    const { POST: postResale } = await import('../../../../app/api/resale/route');
    const { POST: postRent } = await import('../../../../app/api/rent/route');

    // Create real listings for upload checks (non-isolated)
    const resale1 = (await (await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          askingPrice: 8200000,
          furnishing: 'UNFURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json()).data;

    const resale2 = (await (await postResale(
      makeStaffRequest('http://localhost:3000/api/resale', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '3 BHK',
          bedroomCount: 3,
          askingPrice: 10200000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json()).data;

    const rental1 = (await (await postRent(
      makeStaffRequest('http://localhost:3000/api/rent', {
        method: 'POST',
        role: 'SALES',
        body: {
          projectId: project.id,
          propertyType: 'APARTMENT',
          configuration: '2 BHK',
          bedroomCount: 2,
          monthlyRent: 34000,
          furnishing: 'SEMI_FURNISHED',
          listingPartyType: 'OWNER',
        },
      })
    )).json()).data;

    // 401 on unauthenticated
    assert.equal(
      (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=RESALE'))).status,
      401
    );

    // Unfiltered / PROJECT / DEVELOPER / GENERAL blocked (403) for all SALES variants
    for (const role of ['SALES', 'SALES_EXECUTIVE', 'SALES_MANAGER'] as const) {
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media', { role }))).status,
        403,
        `${role} must get 403 on unfiltered GET /api/admin/media`
      );
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=PROJECT', { role }))).status,
        403
      );
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=DEVELOPER', { role }))).status,
        403
      );
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=RESALE', { role }))).status,
        200
      );
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=RENTAL', { role }))).status,
        200
      );
    }

    const svgPayload = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
    ).toString('base64');

    // Non-isolated RESALE/RENTAL upload to nonexistent listing returns 404
    const missingListingUpload = await uploadAdminMedia(
      makeStaffRequest('http://localhost:3000/api/admin/media/upload', {
        method: 'POST',
        role: 'SALES',
        body: {
          filename: 'plan.svg',
          mimeType: 'image/svg+xml',
          entityType: 'RESALE',
          entityId: 'non-existent-resale-listing',
          data: svgPayload,
        },
      })
    );
    assert.equal(missingListingUpload.status, 404);

    // SALES blocked from uploading PROJECT asset (403)
    const deniedProjectUpload = await uploadAdminMedia(
      makeStaffRequest('http://localhost:3000/api/admin/media/upload', {
        method: 'POST',
        role: 'SALES',
        body: {
          filename: 'proj.svg',
          mimeType: 'image/svg+xml',
          entityType: 'PROJECT',
          entityId: project.id,
          data: svgPayload,
        },
      })
    );
    assert.equal(deniedProjectUpload.status, 403);

    // Create a PROJECT asset in isolated store or directly via repo, and verify SALES gets 403 on [id] endpoints
    const projAsset = await mediaRepository.create({
      id: `media_proj_phase1b_${Date.now()}`,
      entityType: 'PROJECT',
      entityId: project.id,
      filename: 'proj.svg',
      mimeType: 'image/svg+xml',
      category: 'EXTERIOR',
      mediaType: 'IMAGE',
      width: 100,
      height: 100,
      fileSizeBytes: 100,
      storageProvider: 'local',
      storageKey: 'test/proj.svg',
      url: '/uploads/test/proj.svg',
      originalUrl: '/uploads/test/proj.svg',
      watermarkApplied: false,
      sortOrder: 0,
      isFeatured: false,
      processingStatus: 'READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    assert.equal(
      (await getMediaById(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${projAsset.id}`, { role: 'SALES' }),
        { params: Promise.resolve({ id: projAsset.id }) }
      )).status,
      403
    );
    assert.equal(
      (await patchMediaById(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${projAsset.id}`, {
          method: 'PATCH',
          role: 'SALES',
          body: { caption: 'Denied' },
        }),
        { params: Promise.resolve({ id: projAsset.id }) }
      )).status,
      403
    );
    assert.equal(
      (await deleteMediaById(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${projAsset.id}`, {
          method: 'DELETE',
          role: 'SALES',
        }),
        { params: Promise.resolve({ id: projAsset.id }) }
      )).status,
      403
    );
    assert.equal(
      (await patchFeatured(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${projAsset.id}/featured`, {
          method: 'PATCH',
          role: 'SALES',
          body: { isFeatured: true },
        }),
        { params: Promise.resolve({ id: projAsset.id }) }
      )).status,
      403
    );
    assert.equal(
      (await replaceMedia(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${projAsset.id}/replace`, {
          method: 'POST',
          role: 'SALES',
          body: { filename: 'x.svg', mimeType: 'image/svg+xml', data: svgPayload },
        }),
        { params: Promise.resolve({ id: projAsset.id }) }
      )).status,
      403
    );

    // Create RESALE & RENTAL media assets and verify atomic reorder + scoped SALES access
    const rAsset1 = await mediaRepository.create({
      id: `media_res1_a_${Date.now()}`,
      entityType: 'RESALE',
      entityId: resale1.id,
      filename: 'res1a.svg',
      mimeType: 'image/svg+xml',
      category: 'INTERIOR',
      mediaType: 'IMAGE',
      width: 100,
      height: 100,
      fileSizeBytes: 100,
      storageProvider: 'local',
      storageKey: 'test/res1a.svg',
      url: '/uploads/test/res1a.svg',
      originalUrl: '/uploads/test/res1a.svg',
      watermarkApplied: false,
      sortOrder: 0,
      isFeatured: false,
      processingStatus: 'READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const rAsset2 = await mediaRepository.create({
      id: `media_res1_b_${Date.now()}`,
      entityType: 'RESALE',
      entityId: resale1.id,
      filename: 'res1b.svg',
      mimeType: 'image/svg+xml',
      category: 'EXTERIOR',
      mediaType: 'IMAGE',
      width: 100,
      height: 100,
      fileSizeBytes: 100,
      storageProvider: 'local',
      storageKey: 'test/res1b.svg',
      url: '/uploads/test/res1b.svg',
      originalUrl: '/uploads/test/res1b.svg',
      watermarkApplied: false,
      sortOrder: 1,
      isFeatured: false,
      processingStatus: 'READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const rOtherListingAsset = await mediaRepository.create({
      id: `media_res2_a_${Date.now()}`,
      entityType: 'RESALE',
      entityId: resale2.id,
      filename: 'res2a.svg',
      mimeType: 'image/svg+xml',
      category: 'INTERIOR',
      mediaType: 'IMAGE',
      width: 100,
      height: 100,
      fileSizeBytes: 100,
      storageProvider: 'local',
      storageKey: 'test/res2a.svg',
      url: '/uploads/test/res2a.svg',
      originalUrl: '/uploads/test/res2a.svg',
      watermarkApplied: false,
      sortOrder: 0,
      isFeatured: false,
      processingStatus: 'READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const rentAsset1 = await mediaRepository.create({
      id: `media_rent1_a_${Date.now()}`,
      entityType: 'RENTAL',
      entityId: rental1.id,
      filename: 'rent1a.svg',
      mimeType: 'image/svg+xml',
      category: 'INTERIOR',
      mediaType: 'IMAGE',
      width: 100,
      height: 100,
      fileSizeBytes: 100,
      storageProvider: 'local',
      storageKey: 'test/rent1a.svg',
      url: '/uploads/test/rent1a.svg',
      originalUrl: '/uploads/test/rent1a.svg',
      watermarkApplied: false,
      sortOrder: 0,
      isFeatured: false,
      processingStatus: 'READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Reject non-integer sortOrder on PATCH [id]
    assert.equal(
      (await patchMediaById(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${rAsset1.id}`, {
          method: 'PATCH',
          role: 'SALES',
          body: { sortOrder: 1.5 },
        }),
        { params: Promise.resolve({ id: rAsset1.id }) }
      )).status,
      400
    );

    // Atomic reorder rejections (zero partial mutation):
    // a) Missing asset ID -> 404, rAsset1 remains sortOrder 0
    assert.equal(
      (await reorderAdminMedia(
        makeStaffRequest('http://localhost:3000/api/admin/media/reorder', {
          method: 'PATCH',
          role: 'SALES',
          body: {
            items: [
              { id: rAsset1.id, sortOrder: 99 },
              { id: 'non-existent-media-id', sortOrder: 100 },
            ],
          },
        })
      )).status,
      404
    );
    assert.equal((await mediaRepository.findById(rAsset1.id))?.sortOrder, 0, 'Missing ID reorder must not partially mutate');

    // b) Cross-listing same entityType -> 400
    assert.equal(
      (await reorderAdminMedia(
        makeStaffRequest('http://localhost:3000/api/admin/media/reorder', {
          method: 'PATCH',
          role: 'SALES',
          body: {
            items: [
              { id: rAsset1.id, sortOrder: 10 },
              { id: rOtherListingAsset.id, sortOrder: 20 },
            ],
          },
        })
      )).status,
      400
    );
    assert.equal((await mediaRepository.findById(rAsset1.id))?.sortOrder, 0);

    // c) Mixed entityType (RESALE + RENTAL) -> 400
    assert.equal(
      (await reorderAdminMedia(
        makeStaffRequest('http://localhost:3000/api/admin/media/reorder', {
          method: 'PATCH',
          role: 'SUPER_ADMIN',
          body: {
            items: [
              { id: rAsset1.id, sortOrder: 10 },
              { id: rentAsset1.id, sortOrder: 20 },
            ],
          },
        })
      )).status,
      400
    );

    // d) SALES blocked from reordering PROJECT media -> 403
    assert.equal(
      (await reorderAdminMedia(
        makeStaffRequest('http://localhost:3000/api/admin/media/reorder', {
          method: 'PATCH',
          role: 'SALES',
          body: { items: [{ id: projAsset.id, sortOrder: 5 }] },
        })
      )).status,
      403
    );
    assert.equal((await mediaRepository.findById(projAsset.id))?.sortOrder, 0);

    // e) Valid RESALE same-listing reorder as SALES -> 200
    assert.equal(
      (await reorderAdminMedia(
        makeStaffRequest('http://localhost:3000/api/admin/media/reorder', {
          method: 'PATCH',
          role: 'SALES',
          body: {
            items: [
              { id: rAsset1.id, sortOrder: 2 },
              { id: rAsset2.id, sortOrder: 0 },
            ],
          },
        })
      )).status,
      200
    );
    assert.equal((await mediaRepository.findById(rAsset1.id))?.sortOrder, 2);
    assert.equal((await mediaRepository.findById(rAsset2.id))?.sortOrder, 0);

    // SALES can toggle featured on RESALE & RENTAL and isolated sandbox context works too
    assert.equal(
      (await patchFeatured(
        makeStaffRequest(`http://localhost:3000/api/admin/media/${rentAsset1.id}/featured`, {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          body: { isFeatured: true },
        }),
        { params: Promise.resolve({ id: rentAsset1.id }) }
      )).status,
      200
    );

    await runInTestIsolation(async () => {
      assert.equal(
        (await listAdminMedia(makeStaffRequest('http://localhost:3000/api/admin/media?entityType=RESALE', { role: 'SALES', testIsolated: true }))).status,
        200
      );
    });
  });

  console.log('\n==============================================================');
  console.log(`PHASE 1B HARDENING SUITE SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('==============================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled error in phase1bHardening.test.ts:', err);
  process.exit(1);
});
