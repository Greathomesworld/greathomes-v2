import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  amenityRepository,
  projectRepository,
} from '@/src/infrastructure/repositories/projectProvider';
import { projectIntelligenceService } from '@/src/domain/projects/services/projectIntelligenceService';
import { resaleListingRepository } from '@/src/domain/projects/repositories/resaleRepository';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { rentalListingRepository } from '@/src/domain/projects/repositories/rentalRepository';
import { rentalService } from '@/src/domain/projects/services/rentalService';
import {
  normalizeAmenityBatchIds,
  isValidUuidFormat,
  MAX_AMENITY_ASSOCIATION_BATCH_SIZE,
} from '@/src/domain/amenities/amenityAssociationBatch';
import {
  POST as projectAmenitiesPost,
  PATCH as projectAmenitiesPatch,
  DELETE as projectAmenitiesDelete,
} from '@/app/api/projects/[id]/amenities/route';
import {
  POST as resaleAmenitiesPost,
  DELETE as resaleAmenitiesDelete,
} from '@/app/api/resale/[id]/amenities/route';
import {
  POST as rentalAmenitiesPost,
  DELETE as rentalAmenitiesDelete,
} from '@/app/api/rent/[id]/amenities/route';
import {
  initializeTestRunnerSecret,
  resetTestSandbox,
} from '@/src/lib/testIsolationContext';

function makeAuthHeaders(role?: string, token?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (role && token) {
    headers['x-staff-test-token'] = token;
    headers['x-staff-role'] = role;
  }
  return headers;
}

async function runTests() {
  console.log('=== GREAT HOMES V2 — 12-POINT ADMIN AMENITIES MULTI-SELECT VERIFICATION ===\n');

  assert.equal(
    process.env.NODE_ENV,
    'test',
    'Test suite must run with NODE_ENV=test so Neon Preview is never touched.'
  );
  assert.equal(
    process.env.PERSISTENCE_PROVIDER,
    'memory',
    'Test suite must run with PERSISTENCE_PROVIDER=memory.'
  );

  resetTestSandbox();
  const testToken = initializeTestRunnerSecret();

  // Activate strict isolated test memory persistence on the singleton guarded repos
  resaleListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.clearMemoryForTesting();

  const resaleRepo = resaleListingRepository;
  const rentalRepo = rentalListingRepository;
  const resaleSvc = resaleListingService;
  const rentalSvc = rentalService;

  // Seed 6 master amenities in memory across multiple canonical categories
  const masterSeeds = [
    { name: 'Swimming Pool', slug: 'swimming-pool', category: 'LEISURE', icon: 'waves' },
    { name: 'Clubhouse', slug: 'clubhouse', category: 'SOCIAL', icon: 'building-2' },
    { name: 'Fitness Center', slug: 'fitness-center', category: 'WELLNESS', icon: 'dumbbell' },
    {
      name: 'Landscaped Central Courtyard with Reflection Ponds',
      slug: 'landscaped-central-courtyard',
      category: 'OUTDOOR',
      icon: 'trees',
    },
    { name: '24x7 Multi-Tier CCTV Security', slug: 'cctv-security', category: 'SECURITY', icon: 'shield-check' },
    { name: 'EV Fast Charging Bays', slug: 'ev-fast-charging', category: 'ECO', icon: 'zap' },
  ];

  const masterAmenities = [];
  for (const seed of masterSeeds) {
    const existing = await amenityRepository.findBySlug(seed.slug);
    if (existing) {
      masterAmenities.push(existing);
    } else {
      masterAmenities.push(await amenityRepository.create(seed));
    }
  }
  const [amPool, amClub, amGym, amGarden, amSec, amEv] = masterAmenities;
  assert.equal(masterAmenities.length, 6, 'Expected 6 seeded master amenities');

  // Seed 1 developer and 1 location in memory so projectIntelligenceService resolves full DTOs
  const { developerRepository } = await import('@/src/infrastructure/repositories/developerProvider');
  const { locationRepository } = await import('@/src/infrastructure/repositories/locationProvider');

  const testDev = await developerRepository.create({
    name: 'Test Developer Guild',
    slug: `test-dev-${Date.now()}`,
    status: 'PUBLISHED',
  } as any);

  const testLoc = await locationRepository.create({
    name: 'New Town Test',
    slug: `new-town-test-${Date.now()}`,
    type: 'LOCALITY',
    path: '/kolkata/new-town-test',
  } as any);

  // Seed 2 projects in memory
  const projectA = await projectRepository.create({
    name: 'Test Enclave Alpha',
    slug: `test-enclave-alpha-${Date.now()}`,
    developerId: testDev.id,
    locationId: testLoc.id,
    propertyType: 'RESIDENTIAL',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    reraStatus: 'VERIFIED',
  } as any);

  const projectB = await projectRepository.create({
    name: 'Test Enclave Beta',
    slug: `test-enclave-beta-${Date.now()}`,
    developerId: testDev.id,
    locationId: testLoc.id,
    propertyType: 'RESIDENTIAL',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    reraStatus: 'VERIFIED',
  } as any);

  // Seed 2 resale listings & 2 rental listings in memory
  const resaleA = await resaleRepo.create({
    slug: `resale-alpha-${Date.now()}`,
    projectId: projectA.id,
    locationId: null,
    propertyType: 'APARTMENT',
    configuration: '3 BHK Executive',
    bedroomCount: 3,
    askingPrice: 12500000,
    facing: 'NORTH_EAST',
    possession: 'READY',
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'UNVERIFIED',
  } as any);

  const resaleB = await resaleRepo.create({
    slug: `resale-beta-${Date.now()}`,
    projectId: projectB.id,
    locationId: null,
    propertyType: 'APARTMENT',
    configuration: '2 BHK Corner',
    bedroomCount: 2,
    askingPrice: 8500000,
    facing: 'EAST',
    possession: 'READY',
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'UNVERIFIED',
  } as any);

  const rentalA = await rentalRepo.create({
    slug: `rental-alpha-${Date.now()}`,
    projectId: projectA.id,
    locationId: null,
    propertyType: 'APARTMENT',
    configuration: '3 BHK Park View',
    bedroomCount: 3,
    monthlyRent: 45000,
    facing: 'NORTH',
    possession: 'READY',
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'UNVERIFIED',
    verifiedAt: null,
    verifiedBy: null,
  } as any);

  const rentalB = await rentalRepo.create({
    slug: `rental-beta-${Date.now()}`,
    projectId: projectB.id,
    locationId: null,
    propertyType: 'APARTMENT',
    configuration: '2 BHK Terrace',
    bedroomCount: 2,
    monthlyRent: 32000,
    facing: 'SOUTH',
    possession: 'READY',
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'UNVERIFIED',
    verifiedAt: null,
    verifiedBy: null,
  } as any);

  // ── POINT 1: Batch input normalization, deduplication, UUID guard, max-size guard ──
  const normalized = normalizeAmenityBatchIds({
    amenityIds: [amPool.id, amClub.id, amPool.id, ` ${amGym.id} `],
  });
  assert.equal(normalized.error, undefined);
  assert.deepEqual(
    normalized.amenityIds,
    [amPool.id, amClub.id, amGym.id],
    'Must deduplicate while preserving order'
  );
  assert.equal(isValidUuidFormat(amPool.id), true);
  assert.equal(isValidUuidFormat('not-a-uuid'), false);
  assert.equal(MAX_AMENITY_ASSOCIATION_BATCH_SIZE, 250);
  console.log('1. Multi-select batch normalization & deduplication: PASSED');

  // ── POINT 2 & 3: Auth/Capability enforcement (401 unauthenticated, 403 unauthorized) ──
  {
    const unauthProjRes = await projectAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(unauthProjRes.status, 401, 'Project amenities POST without auth must return 401');

    const unauthResaleRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(unauthResaleRes.status, 401, 'Resale amenities POST without auth must return 401');

    const unauthRentalRes = await rentalAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/rent/${rentalA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: rentalA.id }) }
    );
    assert.equal(unauthRentalRes.status, 401, 'Rental amenities POST without auth must return 401');

    const forbiddenResaleRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('CONTENT_VIEWER', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(forbiddenResaleRes.status, 403, 'Resale amenities POST with viewer role must return 403');
  }
  console.log('2. Auth & RBAC enforcement (401/403 across Project, Resale, Rental): PASSED');

  // ── POINT 4: Atomic invalid-ID rejection (zero partial writes across all 3 entity types) ──
  const fakeUuid = crypto.randomUUID();
  {
    const badProjRes = await projectAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id, fakeUuid] }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(badProjRes.status, 400, 'Project batch with invalid ID must return 400');
    const badProjJson = await badProjRes.json();
    assert.deepEqual(badProjJson.invalidIds, [fakeUuid]);
    assert.equal(
      (await projectIntelligenceService.getProjectById(projectA.id, true))?.amenities.length,
      0,
      'Project must have zero partial writes after atomic batch rejection'
    );

    const badResaleRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id, 'bad-format-id'] }),
      }),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(badResaleRes.status, 400, 'Resale batch with invalid ID must return 400');
    assert.equal(
      (await resaleSvc.findAmenitiesByListingId(resaleA.id)).length,
      0,
      'Resale must have zero partial writes after atomic batch rejection'
    );

    const badRentalRes = await rentalAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/rent/${rentalA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id, fakeUuid] }),
      }),
      { params: Promise.resolve({ id: rentalA.id }) }
    );
    assert.equal(badRentalRes.status, 400, 'Rental batch with invalid ID must return 400');
    assert.equal(
      (await rentalSvc.findAmenitiesByListingId(rentalA.id)).length,
      0,
      'Rental must have zero partial writes after atomic batch rejection'
    );
  }
  console.log('3. Atomic invalid-ID rejection with zero partial writes (Project, Resale, Rental): PASSED');

  // ── POINT 5: Batch attach 3 amenities (after simulating 4 selected -> 1 deselected -> 3 attached) ──
  {
    const stagedSelection = [amPool.id, amClub.id, amGym.id, amGarden.id].filter(
      (id) => id !== amGarden.id
    );
    assert.equal(stagedSelection.length, 3);

    const projPostRes = await projectAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: stagedSelection, isFeatured: false }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(projPostRes.status, 201);
    const projPostJson = await projPostRes.json();
    assert.equal(projPostJson.attachedCount, 3);
    assert.equal(projPostJson.skippedCount, 0);
    assert.equal(projPostJson.amenities.length, 3);

    // Verify incremental sortOrders (1, 2, 3) and icon/category metadata
    const sortOrders = projPostJson.amenities.map((a: any) => a.sortOrder);
    assert.deepEqual(sortOrders, [1, 2, 3], 'Project batch attach must assign incremental sort orders');
    assert.equal(projPostJson.amenities[0].icon, 'waves');
    assert.equal(projPostJson.amenities[0].category, 'LEISURE');

    const resalePostRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: stagedSelection }),
      }),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(resalePostRes.status, 201);
    const resalePostJson = await resalePostRes.json();
    assert.equal(resalePostJson.attachedCount, 3);
    assert.equal(resalePostJson.data.length, 3);
    assert.equal('isFeatured' in resalePostJson.data[0], false, 'Resale amenities must not have project-only isFeatured');

    const rentalPostRes = await rentalAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/rent/${rentalA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: stagedSelection }),
      }),
      { params: Promise.resolve({ id: rentalA.id }) }
    );
    assert.equal(rentalPostRes.status, 201);
    const rentalPostJson = await rentalPostRes.json();
    assert.equal(rentalPostJson.attachedCount, 3);
    assert.equal(rentalPostJson.data.length, 3);
    assert.equal('isFeatured' in rentalPostJson.data[0], false, 'Rental amenities must not have project-only isFeatured');
  }
  console.log('4. Batch multi-select attachment of 3 amenities (Project, Resale, Rental): PASSED');

  // ── POINT 6: Duplicate prevention & preserving existing project metadata on mixed batch ──
  {
    // First feature amClub (sortOrder 2) via PATCH
    const patchRes = await projectAmenitiesPatch(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'PATCH',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityId: amClub.id, isFeatured: true }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    const clubAfterPatch = patchJson.amenities.find((a: any) => a.id === amClub.id);
    assert.equal(clubAfterPatch.isFeatured, true, 'PATCH must set isFeatured = true');
    assert.equal(clubAfterPatch.sortOrder, 2, 'PATCH must strictly preserve existing sortOrder (2)');

    // Now send mixed batch with already-attached amClub + new amGarden (with isFeatured: false)
    const mixedProjRes = await projectAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amClub.id, amGarden.id], isFeatured: false }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(mixedProjRes.status, 201);
    const mixedProjJson = await mixedProjRes.json();
    assert.equal(mixedProjJson.attachedCount, 1);
    assert.equal(mixedProjJson.skippedCount, 1);
    assert.equal(mixedProjJson.amenities.length, 4);
    const clubAfterMixed = mixedProjJson.amenities.find((a: any) => a.id === amClub.id);
    assert.equal(clubAfterMixed.isFeatured, true, 'Duplicate skip must preserve existing isFeatured=true');
    assert.equal(clubAfterMixed.sortOrder, 2, 'Duplicate skip must preserve existing sortOrder=2');

    // Resale duplicate skip
    const mixedResaleRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id, amSec.id] }),
      }),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(mixedResaleRes.status, 201);
    const mixedResaleJson = await mixedResaleRes.json();
    assert.equal(mixedResaleJson.attachedCount, 1);
    assert.equal(mixedResaleJson.skippedCount, 1);
    assert.equal(mixedResaleJson.data.length, 4);

    // Rental duplicate skip
    const mixedRentalRes = await rentalAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/rent/${rentalA.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id, amEv.id] }),
      }),
      { params: Promise.resolve({ id: rentalA.id }) }
    );
    assert.equal(mixedRentalRes.status, 201);
    const mixedRentalJson = await mixedRentalRes.json();
    assert.equal(mixedRentalJson.attachedCount, 1);
    assert.equal(mixedRentalJson.skippedCount, 1);
    assert.equal(mixedRentalJson.data.length, 4);
  }
  console.log('5. Duplicate prevention & Project featured/sortOrder preservation: PASSED');

  // ── POINT 7: Project Featured Highlights toggle round-trip preserving sortOrder ──
  {
    const unfeatureRes = await projectAmenitiesPatch(
      new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`, {
        method: 'PATCH',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityId: amClub.id, isFeatured: false }),
      }),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(unfeatureRes.status, 200);
    const unfeatureJson = await unfeatureRes.json();
    const clubAfterUnfeature = unfeatureJson.amenities.find((a: any) => a.id === amClub.id);
    assert.equal(clubAfterUnfeature.isFeatured, false);
    assert.equal(clubAfterUnfeature.sortOrder, 2, 'Unfeaturing must preserve sortOrder');
  }
  console.log('6. Project Featured Highlights toggle (feature + unfeature preserving sortOrder): PASSED');

  // ── POINT 8: Cross-entity isolation (Project B, Resale B, Rental B untouched) ──
  {
    const projBState = await projectIntelligenceService.getProjectById(projectB.id, true);
    const resaleBState = await resaleSvc.findAmenitiesByListingId(resaleB.id);
    const rentalBState = await rentalSvc.findAmenitiesByListingId(rentalB.id);
    assert.equal(projBState?.amenities.length, 0, 'Project B must remain isolated (0 amenities)');
    assert.equal(resaleBState.length, 0, 'Resale B must remain isolated (0 amenities)');
    assert.equal(rentalBState.length, 0, 'Rental B must remain isolated (0 amenities)');

    // Attach 1 different amenity to Project B and verify Project A unaffected
    await projectAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/projects/${projectB.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amEv.id], isFeatured: true }),
      }),
      { params: Promise.resolve({ id: projectB.id }) }
    );
    const projAAfterB = await projectIntelligenceService.getProjectById(projectA.id, true);
    const projBAfterB = await projectIntelligenceService.getProjectById(projectB.id, true);
    assert.equal(projAAfterB?.amenities.length, 4);
    assert.equal(projBAfterB?.amenities.length, 1);
    assert.equal(projBAfterB?.amenities[0].id, amEv.id);
  }
  console.log('7. Cross-entity isolation (Project A/B, Resale A/B, Rental A/B): PASSED');

  // ── POINT 9: Individual removal removes ONLY join-table link, leaves others + master intact ──
  {
    const delProjRes = await projectAmenitiesDelete(
      new NextRequest(
        `http://localhost:3000/api/projects/${projectA.id}/amenities?amenityId=${amGym.id}`,
        { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
      ),
      { params: Promise.resolve({ id: projectA.id }) }
    );
    assert.equal(delProjRes.status, 200);
    const delProjJson = await delProjRes.json();
    assert.equal(delProjJson.amenities.length, 3);
    assert.equal(delProjJson.amenities.some((a: any) => a.id === amGym.id), false);

    const delResaleRes = await resaleAmenitiesDelete(
      new NextRequest(
        `http://localhost:3000/api/resale/${resaleA.id}/amenities?amenityId=${amGym.id}`,
        { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
      ),
      { params: Promise.resolve({ id: resaleA.id }) }
    );
    assert.equal(delResaleRes.status, 200);
    const delResaleJson = await delResaleRes.json();
    assert.equal(delResaleJson.data.length, 3);
    assert.equal(delResaleJson.data.some((a: any) => a.id === amGym.id), false);

    const delRentalRes = await rentalAmenitiesDelete(
      new NextRequest(
        `http://localhost:3000/api/rent/${rentalA.id}/amenities?amenityId=${amGym.id}`,
        { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
      ),
      { params: Promise.resolve({ id: rentalA.id }) }
    );
    assert.equal(delRentalRes.status, 200);
    const delRentalJson = await delRentalRes.json();
    assert.equal(delRentalJson.data.length, 3);
    assert.equal(delRentalJson.data.some((a: any) => a.id === amGym.id), false);

    // Master amenity MUST still exist in master catalog!
    const masterStillExists = await amenityRepository.findById(amGym.id);
    assert.ok(masterStillExists, 'Master amenity must NEVER be deleted when removing associations');
    assert.equal(masterStillExists?.name, 'Fitness Center');
  }
  console.log('8. Individual removal preserves remaining links and master catalog record: PASSED');

  // ── POINT 10: Persistence across refetch & DTO icon/category/full-name integrity ──
  {
    const refetchedProject = await projectIntelligenceService.getProjectById(projectA.id, true);
    const longAmenity = refetchedProject?.amenities.find((a) => a.id === amGarden.id);
    assert.ok(longAmenity, 'Long-named amenity must persist after refetch');
    assert.equal(longAmenity.name, 'Landscaped Central Courtyard with Reflection Ponds');
    assert.equal(longAmenity.icon, 'trees');
    assert.equal(longAmenity.category, 'OUTDOOR');

    const refetchedResale = await resaleSvc.getAdminListingById(resaleA.id);
    assert.equal(refetchedResale?.amenities.length, 3);
    assert.ok(refetchedResale?.amenities.every((a) => Boolean(a.name && a.category && a.icon)));

    const refetchedRental = await rentalSvc.getAdminListingById(rentalA.id);
    assert.equal(refetchedRental?.amenities.length, 3);
    assert.ok(refetchedRental?.amenities.every((a) => Boolean(a.name && a.category && a.icon)));
  }
  console.log('9. Persistence across refetch & full DTO metadata (name/category/icon): PASSED');

  // ── POINT 11: Backward compatibility with legacy single-item POST { amenityId } ──
  {
    const legacyRes = await resaleAmenitiesPost(
      new NextRequest(`http://localhost:3000/api/resale/${resaleB.id}/amenities`, {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityId: amPool.id }),
      }),
      { params: Promise.resolve({ id: resaleB.id }) }
    );
    assert.equal(legacyRes.status, 201);
    const legacyJson = await legacyRes.json();
    assert.equal(legacyJson.attachedCount, 1);
    assert.equal(legacyJson.data.length, 1);
  }
  console.log('10. Backward compatibility with legacy single amenityId payload: PASSED');

  // ── POINT 12: Remove all remaining associations -> clean empty state ──
  {
    for (const id of [amPool.id, amClub.id, amGarden.id]) {
      const r = await projectAmenitiesDelete(
        new NextRequest(
          `http://localhost:3000/api/projects/${projectA.id}/amenities?amenityId=${id}`,
          { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
        ),
        { params: Promise.resolve({ id: projectA.id }) }
      );
      assert.equal(r.status, 200);
    }
    const emptyProj = await projectIntelligenceService.getProjectById(projectA.id, true);
    assert.equal(emptyProj?.amenities.length, 0, 'Project A should reach clean empty state');

    for (const id of [amPool.id, amClub.id, amSec.id]) {
      const r = await resaleAmenitiesDelete(
        new NextRequest(
          `http://localhost:3000/api/resale/${resaleA.id}/amenities?amenityId=${id}`,
          { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
        ),
        { params: Promise.resolve({ id: resaleA.id }) }
      );
      assert.equal(r.status, 200);
    }
    assert.equal((await resaleSvc.findAmenitiesByListingId(resaleA.id)).length, 0);

    for (const id of [amPool.id, amClub.id, amEv.id]) {
      const r = await rentalAmenitiesDelete(
        new NextRequest(
          `http://localhost:3000/api/rent/${rentalA.id}/amenities?amenityId=${id}`,
          { method: 'DELETE', headers: makeAuthHeaders('ADMIN', testToken) }
        ),
        { params: Promise.resolve({ id: rentalA.id }) }
      );
      assert.equal(r.status, 200);
    }
    assert.equal((await rentalSvc.findAmenitiesByListingId(rentalA.id)).length, 0);

    // Master catalog still has all 6 records intact
    const finalMasters = await amenityRepository.findAll();
    assert.equal(finalMasters.length, 6, 'All 6 master amenities must remain intact after removing all associations');
  }
  console.log('11. Clean empty state after removing all associations + master catalog intact: PASSED');

  // ── POINT 12B: Non-existent entity returns 404 ──
  {
    const missingResale = await resaleAmenitiesPost(
      new NextRequest('http://localhost:3000/api/resale/nonexistent-id/amenities', {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: 'nonexistent-id' }) }
    );
    assert.equal(missingResale.status, 404, 'Non-existent resale listing must return 404');

    const missingRental = await rentalAmenitiesPost(
      new NextRequest('http://localhost:3000/api/rent/nonexistent-id/amenities', {
        method: 'POST',
        headers: makeAuthHeaders('ADMIN', testToken),
        body: JSON.stringify({ amenityIds: [amPool.id] }),
      }),
      { params: Promise.resolve({ id: 'nonexistent-id' }) }
    );
    assert.equal(missingRental.status, 404, 'Non-existent rental listing must return 404');
  }
  console.log('12. Non-existent entity 404 guard (Resale & Rental): PASSED');

  console.log('\nALL 12 ADMIN AMENITIES MULTI-SELECT VERIFICATION CHECKS PASSED!');
}

runTests().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
