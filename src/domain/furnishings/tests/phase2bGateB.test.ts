/**
 * Phase 2B Gate B — Migration 0020 Application Alignment Verification Suite
 *
 * Covers:
 * 1. Canonical 36-item master catalogue & 5 restored categories (separate from Amenities)
 * 2. Resale & Rental listing inventory CRUD independence
 * 3. Decimal quantity preservation (SQ_FT, RUNNING_FT) & discrete unit integer enforcement
 * 4. Catalogue allowed_units enforcement & shrink protection
 * 5. Duplicate item rejection (single add + batch replace)
 * 6. Capacity/specification separation & optional metadata validation
 * 7. Strict public/admin DTO privacy (internalNotes never exposed publicly; draft listings 404 publicly)
 * 8. Non-fabrication, non-auto-mutation of furnishing status, and UNFURNISHED inventory preservation
 * 9. Complete RBAC matrix across all 10 staff roles + unauthenticated requests
 * 10. Cache invalidation triggers on resale & rental furnishing inventory mutations
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  CANONICAL_FURNISHING_CATALOGUE_SEED,
  CANONICAL_FURNISHING_CATEGORIES,
  CANONICAL_FURNISHING_UNITS,
} from '../furnishingTaxonomy';
import {
  FurnishingConflictError,
  FurnishingValidationError,
} from '../entities';
import {
  MemoryFurnishingRepository,
} from '../repositories/furnishingRepository';
import {
  furnishingRepository,
} from '@/src/infrastructure/repositories/furnishingProvider';
import {
  FurnishingService,
  furnishingService,
} from '../services/furnishingService';
import {
  hasCapability,
  type StaffCapability,
} from '@/src/domain/auth/capabilityModel';
import { ALLOWED_STAFF_ROLES, type StaffRole } from '@/src/domain/auth/roles';
import { locationRepository } from '@/src/infrastructure/repositories/locationProvider';
import { resaleListingRepository } from '@/src/domain/projects/repositories/resaleRepository';
import { rentalListingRepository } from '@/src/domain/projects/repositories/rentalRepository';
import { resaleListingService } from '@/src/domain/projects/services/resaleService';
import { rentalListingService } from '@/src/domain/projects/services/rentalService';
import { GET as getPublicCatalogue } from '@/app/api/furnishings/route';
import {
  GET as getAdminCatalogue,
  POST as postAdminCatalogue,
} from '@/app/api/admin/furnishings/route';
import {
  GET as getAdminCatalogueById,
  PATCH as patchAdminCatalogueById,
  DELETE as deleteAdminCatalogueById,
} from '@/app/api/admin/furnishings/[id]/route';
import {
  GET as getResaleFurnishings,
  POST as postResaleFurnishings,
  PUT as putResaleFurnishings,
  PATCH as patchResaleFurnishings,
  DELETE as deleteResaleFurnishings,
} from '@/app/api/resale/[id]/furnishings/route';
import {
  GET as getRentalFurnishings,
  POST as postRentalFurnishings,
  PUT as putRentalFurnishings,
  PATCH as patchRentalFurnishings,
  DELETE as deleteRentalFurnishings,
} from '@/app/api/rent/[id]/furnishings/route';

const TEST_RUNNER_SECRET = 'phase2b-gateb-isolated-test-runner-secret-key-2026';

function makeRequest(
  url: string,
  options?: {
    method?: string;
    role?: StaffRole | null;
    body?: unknown;
  }
): NextRequest {
  const headers = new Headers();
  if (options?.body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  if (options?.role) {
    headers.set('x-staff-test-token', TEST_RUNNER_SECRET);
    headers.set('x-staff-role', options.role);
    headers.set('x-staff-user', `test-${options.role.toLowerCase()}`);
    headers.set('x-staff-email', `${options.role.toLowerCase()}@greathomes.test`);
  }
  return new NextRequest(url, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function runTests() {
  process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;
  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.clearMemoryForTesting();

  // Reset in-memory furnishing repository to clean 36-item canonical baseline
  if (typeof (furnishingRepository as MemoryFurnishingRepository).reset === 'function') {
    (furnishingRepository as MemoryFurnishingRepository).reset();
  }

  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  }

  console.log('\n=== Phase 2B Gate B Application Alignment Tests ===');

  // -------------------------------------------------------------------------
  // 1. Canonical 36-Item Catalogue & 5 Categories
  // -------------------------------------------------------------------------
  await test('Canonical seed contains exact 36 items across 5 restored categories', async () => {
    assert.equal(CANONICAL_FURNISHING_CATALOGUE_SEED.length, 36);
    assert.deepEqual([...CANONICAL_FURNISHING_CATEGORIES], [
      'FURNITURE',
      'APPLIANCES',
      'ELECTRICAL_FITTINGS',
      'KITCHEN_BATH_FIXTURES',
      'INTERIOR_FINISHES',
    ]);
    assert.deepEqual([...CANONICAL_FURNISHING_UNITS], [
      'UNIT',
      'SET',
      'PAIR',
      'SQ_FT',
      'RUNNING_FT',
    ]);

    const counts: Record<string, number> = {};
    for (const item of CANONICAL_FURNISHING_CATALOGUE_SEED) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    assert.deepEqual(counts, {
      FURNITURE: 11,
      APPLIANCES: 7,
      ELECTRICAL_FITTINGS: 7,
      KITCHEN_BATH_FIXTURES: 6,
      INTERIOR_FINISHES: 5,
    });

    const slugs = new Set(CANONICAL_FURNISHING_CATALOGUE_SEED.map((i) => i.slug));
    assert.equal(slugs.size, 36);
    assert.ok(slugs.has('modular-switches'), 'Modular Switches must exist as a separate item');
    assert.ok(slugs.has('lights-and-fixtures'), 'Lights & Fixtures must exist as a separate item');
  });

  await test('Public GET /api/furnishings returns all 36 active items and supports category filtering', async () => {
    const resAll = await getPublicCatalogue(makeRequest('http://localhost:3000/api/furnishings'));
    assert.equal(resAll.status, 200);
    const jsonAll = await resAll.json();
    assert.equal(jsonAll.total, 36);
    assert.equal(jsonAll.data.length, 36);
    assert.equal(jsonAll.taxonomy.categories.length, 5);
    assert.equal(jsonAll.taxonomy.units.length, 5);
    assert.equal(jsonAll.taxonomy.conditions.length, 4);

    const resCat = await getPublicCatalogue(
      makeRequest('http://localhost:3000/api/furnishings?category=INTERIOR_FINISHES')
    );
    assert.equal(resCat.status, 200);
    const jsonCat = await resCat.json();
    assert.equal(jsonCat.total, 5);

    const resBad = await getPublicCatalogue(
      makeRequest('http://localhost:3000/api/furnishings?category=INVALID_CAT')
    );
    assert.equal(resBad.status, 400);
  });

  // Seed a test location, resale listing, and rental listing for integration tests
  const testLocation = await locationRepository.create({
    name: 'New Town Action Area I',
    slug: 'new-town-action-area-i-gateb',
    type: 'AREA',
    status: 'PUBLISHED',
    featured: false,
  });

  const createdResale = await resaleListingService.createListing({
    locationId: testLocation.id,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    bedroomCount: 3,
    carpetArea: 1250,
    askingPrice: 9500000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    possession: 'READY',
    listingPartyType: 'OWNER',
    ownerName: 'Gate B Owner',
  });

  const createdRental = await rentalListingService.createListing({
    locationId: testLocation.id,
    propertyType: 'APARTMENT',
    typology: 'APARTMENT',
    bedroomCount: 2.5,
    carpetArea: 1050,
    monthlyRent: 34000,
    furnishing: 'FULLY_FURNISHED',
    facing: 'NORTH',
    possession: 'READY',
    listingPartyType: 'OWNER',
    ownerName: 'Gate B Landlord',
  });

  // Lookup key catalogue items
  const catalogue = await furnishingService.listPublicCatalogue();
  const bySlug = new Map(catalogue.map((i) => [i.slug, i]));
  const acItem = bySlug.get('air-conditioner')!;
  const fridgeItem = bySlug.get('refrigerator')!;
  const falseCeilingItem = bySlug.get('false-ceiling')!;
  const curtainsItem = bySlug.get('curtains')!;
  const wardrobeItem = bySlug.get('wardrobe')!;
  const modularSwitchesItem = bySlug.get('modular-switches')!;
  assert.ok(acItem && fridgeItem && falseCeilingItem && curtainsItem && wardrobeItem && modularSwitchesItem);

  // -------------------------------------------------------------------------
  // 2. Non-Fabrication & Draft Privacy Before Publishing
  // -------------------------------------------------------------------------
  await test('New resale and rental listings start with zero fabricated furnishings', async () => {
    assert.deepEqual(createdResale.furnishings, []);
    assert.deepEqual(createdRental.furnishings, []);
  });

  await test('Public GET /api/resale/[id]/furnishings & /api/rent/[id]/furnishings return 404 for DRAFT listings', async () => {
    const resaleRes = await getResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(resaleRes.status, 404);

    const rentalRes = await getRentalFurnishings(
      makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(rentalRes.status, 404);
  });

  // Publish both listings cleanly via workflow transitions
  await resaleListingService.transitionLifecycle(createdResale.id, 'SUBMITTED');
  await resaleListingService.transitionLifecycle(createdResale.id, 'UNDER_REVIEW');
  await resaleListingService.transitionLifecycle(createdResale.id, 'APPROVED');
  await resaleListingService.transitionLifecycle(createdResale.id, 'PUBLISHED');

  await rentalListingService.transitionLifecycle(createdRental.id, 'SUBMITTED');
  await rentalListingService.transitionLifecycle(createdRental.id, 'UNDER_REVIEW');
  await rentalListingService.transitionLifecycle(createdRental.id, 'APPROVED');
  await rentalListingService.transitionLifecycle(createdRental.id, 'PUBLISHED');

  // -------------------------------------------------------------------------
  // 3. Resale & Rental Independent CRUD, Decimals, Allowed Units & Duplicates
  // -------------------------------------------------------------------------
  await test('Resale inventory CRUD supports decimals (SQ_FT, RUNNING_FT), optional metadata, and enforces allowed_units', async () => {
    // Add Air Conditioner (discrete UNIT, capacity in specification, internalNotes included)
    const postRes1 = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        body: {
          furnishingItemId: acItem.id,
          quantity: 3,
          unit: 'UNIT',
          brand: 'Daikin',
          condition: 'GOOD',
          specification: '1.5 Ton 5-Star Inverter Split',
          internalNotes: 'Compressor serviced March 2026; invoice in owner folder.',
        },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(postRes1.status, 201);
    const body1 = await postRes1.json();
    assert.equal(body1.data.quantity, 3);
    assert.equal(body1.data.unit, 'UNIT');
    assert.equal(body1.data.brand, 'Daikin');
    assert.equal(body1.data.condition, 'GOOD');
    assert.equal(body1.data.specification, '1.5 Ton 5-Star Inverter Split');
    assert.equal(body1.data.internalNotes, 'Compressor serviced March 2026; invoice in owner folder.');

    // Add False Ceiling with decimal SQ_FT quantity
    const postRes2 = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'SALES_MANAGER',
        body: {
          furnishingItemId: falseCeilingItem.id,
          quantity: 184.75,
          unit: 'SQ_FT',
          specification: 'Gypsum cove ceiling in living and master bedroom',
          internalNotes: 'Minor hairline paint touch-up needed near balcony.',
        },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(postRes2.status, 201);
    const body2 = await postRes2.json();
    assert.equal(body2.data.quantity, 184.75);
    assert.equal(body2.data.unit, 'SQ_FT');

    // Add Wardrobe with decimal RUNNING_FT quantity
    const postRes3 = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: {
          furnishingItemId: wardrobeItem.id,
          quantity: 22.5,
          unit: 'RUNNING_FT',
          condition: 'NEW',
        },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(postRes3.status, 201);
    assert.equal((await postRes3.json()).data.quantity, 22.5);

    // Reject duplicate furnishingItemId on same listing (409 Conflict)
    const dupRes = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: { furnishingItemId: acItem.id, quantity: 2, unit: 'UNIT' },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(dupRes.status, 409);

    // Reject disallowed unit for Refrigerator (only UNIT allowed; SQ_FT rejected with 400)
    const badUnitRes = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: { furnishingItemId: fridgeItem.id, quantity: 12.5, unit: 'SQ_FT' },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(badUnitRes.status, 400);

    // Reject fractional quantity on discrete UNIT (400)
    const badFracRes = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: { furnishingItemId: fridgeItem.id, quantity: 1.5, unit: 'UNIT' },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(badFracRes.status, 400);

    // Reject capacity text stuffed inside quantity (400)
    const badCapRes = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: { furnishingItemId: fridgeItem.id, quantity: '260L', unit: 'UNIT' },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(badCapRes.status, 400);

    // Reject invalid condition (400)
    const badCondRes = await postResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'POST',
        role: 'ADMIN',
        body: { furnishingItemId: fridgeItem.id, quantity: 1, unit: 'UNIT', condition: 'BROKEN' },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(badCondRes.status, 400);

    // PATCH single item
    const patchRes = await patchResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
        method: 'PATCH',
        role: 'SALES',
        body: {
          furnishingItemId: acItem.id,
          quantity: 4,
          specification: '1.5 Ton 5-Star Inverter Split (3 bedrooms + living)',
        },
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.equal(patchJson.data.quantity, 4);
    assert.equal(patchJson.data.brand, 'Daikin'); // preserved

    // Verify rental listing inventory remains completely independent (empty)
    const rentalCheck = await furnishingService.getAdminRentalFurnishings(createdRental.id);
    assert.equal(rentalCheck.length, 0);
  });

  await test('Rental inventory PUT replace, duplicate rejection, and DELETE work independently', async () => {
    // Reject batch with duplicate furnishingItemId (409)
    const dupPut = await putRentalFurnishings(
      makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`, {
        method: 'PUT',
        role: 'PROPERTY_MANAGER',
        body: {
          items: [
            { furnishingItemId: curtainsItem.id, quantity: 4, unit: 'PAIR' },
            { furnishingItemId: curtainsItem.id, quantity: 2, unit: 'SET' },
          ],
        },
      }),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(dupPut.status, 409);

    // Valid PUT replace with PAIR + RUNNING_FT decimal + Modular Switches
    const okPut = await putRentalFurnishings(
      makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`, {
        method: 'PUT',
        role: 'SALES_EXECUTIVE',
        body: {
          items: [
            {
              furnishingItemId: curtainsItem.id,
              quantity: 14.25,
              unit: 'RUNNING_FT',
              condition: 'GOOD',
              specification: 'Sheer + blackout track curtains',
              internalNotes: 'Dry-cleaned prior to tenant handover.',
            },
            {
              furnishingItemId: modularSwitchesItem.id,
              quantity: 12,
              unit: 'UNIT',
              brand: 'Legrand',
              condition: 'NEW',
              specification: 'Myrius modular switchboards across rooms',
              internalNotes: 'Spare faceplate in kitchen drawer.',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(okPut.status, 200);
    const putJson = await okPut.json();
    assert.equal(putJson.total, 2);
    assert.equal(putJson.data[0].quantity, 14.25);
    assert.equal(putJson.data[0].unit, 'RUNNING_FT');
    assert.equal(putJson.data[1].slug, 'modular-switches');

    // DELETE one item
    const delRes = await deleteRentalFurnishings(
      makeRequest(
        `http://localhost:3000/api/rent/${createdRental.id}/furnishings?furnishingItemId=${modularSwitchesItem.id}`,
        { method: 'DELETE', role: 'SALES_MANAGER' }
      ),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.deleted, true);
    assert.equal(delJson.total, 1);
  });

  // -------------------------------------------------------------------------
  // 4. Strict internalNotes Privacy in Public vs Admin DTOs & APIs
  // -------------------------------------------------------------------------
  await test('Public DTOs and public API routes NEVER expose internalNotes; Admin routes do', async () => {
    // Public API routes
    const pubResaleRes = await getResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(pubResaleRes.status, 200);
    const pubResaleJson = await pubResaleRes.json();
    assert.equal(pubResaleJson.total, 3);
    for (const item of pubResaleJson.data) {
      assert.equal('internalNotes' in item, false, 'Public resale furnishing must NOT have internalNotes key');
    }

    const pubRentalRes = await getRentalFurnishings(
      makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(pubRentalRes.status, 200);
    const pubRentalJson = await pubRentalRes.json();
    assert.equal(pubRentalJson.total, 1);
    for (const item of pubRentalJson.data) {
      assert.equal('internalNotes' in item, false, 'Public rental furnishing must NOT have internalNotes key');
    }

    // Unauthenticated ?scope=admin or ?includeInternal=true MUST be rejected with 401
    const unauthAdminResale = await getResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings?scope=admin`),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(unauthAdminResale.status, 401);

    const unauthAdminRental = await getRentalFurnishings(
      makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings?includeInternal=true`),
      { params: Promise.resolve({ id: createdRental.id }) }
    );
    assert.equal(unauthAdminRental.status, 401);

    // Authenticated staff ?scope=admin returns internalNotes
    const staffAdminResale = await getResaleFurnishings(
      makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings?scope=admin`, {
        role: 'VERIFICATION_EXECUTIVE',
      }),
      { params: Promise.resolve({ id: createdResale.id }) }
    );
    assert.equal(staffAdminResale.status, 200);
    const staffAdminJson = await staffAdminResale.json();
    const acAdmin = staffAdminJson.data.find((i: any) => i.slug === 'air-conditioner');
    assert.equal(acAdmin.internalNotes, 'Compressor serviced March 2026; invoice in owner folder.');

    // Public vs Admin listing service DTOs
    const publicResaleDto = await resaleListingService.getPublicListingById(createdResale.id);
    assert.ok(publicResaleDto);
    assert.equal(publicResaleDto.furnishings?.length, 3);
    for (const f of publicResaleDto.furnishings || []) {
      assert.equal('internalNotes' in f, false);
    }

    const adminResaleDto = await resaleListingService.getAdminListingById(createdResale.id);
    assert.ok(adminResaleDto);
    assert.equal(adminResaleDto.furnishings?.length, 3);
    assert.ok(
      adminResaleDto.furnishings?.some(
        (f) => f.internalNotes === 'Compressor serviced March 2026; invoice in owner folder.'
      )
    );

    const publicRentalDto = await rentalListingService.getPublicListingById(createdRental.id);
    assert.ok(publicRentalDto);
    assert.equal(publicRentalDto.furnishings?.length, 1);
    for (const f of publicRentalDto.furnishings || []) {
      assert.equal('internalNotes' in f, false);
    }

    const adminRentalDto = await rentalListingService.getAdminListingById(createdRental.id);
    assert.ok(adminRentalDto);
    assert.equal(adminRentalDto.furnishings?.length, 1);
    assert.equal(
      adminRentalDto.furnishings?.[0]?.internalNotes,
      'Dry-cleaned prior to tenant handover.'
    );
  });

  // -------------------------------------------------------------------------
  // 5. Non-Auto-Mutation of furnishing Status & UNFURNISHED Preservation
  // -------------------------------------------------------------------------
  await test('Furnishing inventory mutations never alter listing.furnishing; setting UNFURNISHED preserves inventory', async () => {
    const beforeResale = await resaleListingService.getAdminListingById(createdResale.id);
    assert.equal(beforeResale?.furnishing, 'SEMI_FURNISHED');

    const beforeRental = await rentalListingService.getAdminListingById(createdRental.id);
    assert.equal(beforeRental?.furnishing, 'FULLY_FURNISHED');

    // Change both listings to UNFURNISHED — inventory MUST remain intact
    const updatedResale = await resaleListingService.updateListing(createdResale.id, {
      furnishing: 'UNFURNISHED',
    });
    assert.equal(updatedResale.furnishing, 'UNFURNISHED');
    assert.equal(updatedResale.furnishings?.length, 3);

    const updatedRental = await rentalListingService.updateListing(createdRental.id, {
      furnishing: 'UNFURNISHED',
    });
    assert.equal(updatedRental.furnishing, 'UNFURNISHED');
    assert.equal(updatedRental.furnishings?.length, 1);
  });

  // -------------------------------------------------------------------------
  // 6. Catalogue Admin CRUD, allowed_units Shrink Protection, & Delete Restrict
  // -------------------------------------------------------------------------
  await test('Admin catalogue CRUD enforces allowed_units shrink protection and ON DELETE RESTRICT', async () => {
    // Cannot remove SQ_FT from false-ceiling while resale listing references it with SQ_FT
    const shrinkRes = await patchAdminCatalogueById(
      makeRequest(`http://localhost:3000/api/admin/furnishings/${falseCeilingItem.id}`, {
        method: 'PATCH',
        role: 'ADMIN',
        body: { allowedUnits: ['SET', 'UNIT'], defaultUnit: 'UNIT' },
      }),
      { params: Promise.resolve({ id: falseCeilingItem.id }) }
    );
    assert.equal(shrinkRes.status, 400);

    // Cannot delete a catalogue item referenced by a listing (409)
    const delReferenced = await deleteAdminCatalogueById(
      makeRequest(`http://localhost:3000/api/admin/furnishings/${acItem.id}`, {
        method: 'DELETE',
        role: 'SUPER_ADMIN',
      }),
      { params: Promise.resolve({ id: acItem.id }) }
    );
    assert.equal(delReferenced.status, 409);

    // Create, inspect, update, and delete an unreferenced custom item
    const createRes = await postAdminCatalogue(
      makeRequest('http://localhost:3000/api/admin/furnishings', {
        method: 'POST',
        role: 'CONTENT_MANAGER',
        body: {
          name: 'Bar Counter Cabinet',
          category: 'FURNITURE',
          defaultUnit: 'UNIT',
          allowedUnits: ['UNIT', 'RUNNING_FT'],
          icon: 'wine',
          description: 'Custom bar counter cabinetry.',
          sortOrder: 400,
        },
      })
    );
    assert.equal(createRes.status, 201);
    const createdItem = (await createRes.json()).data;
    assert.equal(createdItem.slug, 'bar-counter-cabinet');

    // Duplicate name rejected (409)
    const dupNameRes = await postAdminCatalogue(
      makeRequest('http://localhost:3000/api/admin/furnishings', {
        method: 'POST',
        role: 'ADMIN',
        body: {
          name: 'bar counter cabinet',
          slug: 'bar-counter-cabinet-2',
          category: 'FURNITURE',
          defaultUnit: 'UNIT',
          allowedUnits: ['UNIT'],
          icon: 'wine',
        },
      })
    );
    assert.equal(dupNameRes.status, 409);

    const getByIdRes = await getAdminCatalogueById(
      makeRequest(`http://localhost:3000/api/admin/furnishings/${createdItem.id}`, {
        role: 'ADMIN',
      }),
      { params: Promise.resolve({ id: createdItem.id }) }
    );
    assert.equal(getByIdRes.status, 200);

    const delUnreferenced = await deleteAdminCatalogueById(
      makeRequest(`http://localhost:3000/api/admin/furnishings/${createdItem.id}`, {
        method: 'DELETE',
        role: 'CONTENT_MANAGER',
      }),
      { params: Promise.resolve({ id: createdItem.id }) }
    );
    assert.equal(delUnreferenced.status, 200);
  });

  // -------------------------------------------------------------------------
  // 7. Complete RBAC Matrix Across All 10 Staff Roles + Unauthenticated
  // -------------------------------------------------------------------------
  await test('RBAC capability model enforces least privilege across all 10 staff roles', async () => {
    const catalogueReadAllowed = new Set<StaffRole>([
      'SUPER_ADMIN',
      'ADMIN',
      'PROPERTY_MANAGER',
      'CONTENT_MANAGER',
      'SALES_MANAGER',
      'SALES_EXECUTIVE',
      'SALES',
      'VERIFICATION_EXECUTIVE',
    ]);
    const catalogueWriteAllowed = new Set<StaffRole>([
      'SUPER_ADMIN',
      'ADMIN',
      'PROPERTY_MANAGER',
      'CONTENT_MANAGER',
    ]);
    const inventoryWriteAllowed = new Set<StaffRole>([
      'SUPER_ADMIN',
      'ADMIN',
      'PROPERTY_MANAGER',
      'SALES_MANAGER',
      'SALES_EXECUTIVE',
      'SALES',
    ]);

    for (const role of ALLOWED_STAFF_ROLES) {
      assert.equal(
        hasCapability(role, 'furnishing.read'),
        catalogueReadAllowed.has(role),
        `furnishing.read mismatch for ${role}`
      );
      for (const cap of ['furnishing.create', 'furnishing.update', 'furnishing.delete'] as StaffCapability[]) {
        assert.equal(
          hasCapability(role, cap),
          catalogueWriteAllowed.has(role),
          `${cap} mismatch for ${role}`
        );
      }
      assert.equal(
        hasCapability(role, 'resale.manageFurnishings'),
        inventoryWriteAllowed.has(role),
        `resale.manageFurnishings mismatch for ${role}`
      );
      assert.equal(
        hasCapability(role, 'rental.manageFurnishings'),
        inventoryWriteAllowed.has(role),
        `rental.manageFurnishings mismatch for ${role}`
      );
    }

    // Sales roles must NOT gain broad MANAGE_RESALE / MANAGE_RENTAL / publish permissions
    for (const salesRole of ['SALES_MANAGER', 'SALES_EXECUTIVE', 'SALES'] as StaffRole[]) {
      assert.equal(hasCapability(salesRole, 'MANAGE_RESALE'), false);
      assert.equal(hasCapability(salesRole, 'MANAGE_RENTAL'), false);
      assert.equal(hasCapability(salesRole, 'resale.publish'), false);
      assert.equal(hasCapability(salesRole, 'rental.publish'), false);
      assert.equal(hasCapability(salesRole, 'furnishing.create'), false);
      assert.equal(hasCapability(salesRole, 'furnishing.update'), false);
      assert.equal(hasCapability(salesRole, 'furnishing.delete'), false);
    }
  });

  await test('API routes enforce RBAC server-side for every role (positive & negative)', async () => {
    // Unauthenticated rejected 401 across admin catalogue and inventory writes
    assert.equal((await getAdminCatalogue(makeRequest('http://localhost:3000/api/admin/furnishings'))).status, 401);
    assert.equal(
      (
        await postAdminCatalogue(
          makeRequest('http://localhost:3000/api/admin/furnishings', { method: 'POST', body: {} })
        )
      ).status,
      401
    );
    assert.equal(
      (
        await postResaleFurnishings(
          makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
            method: 'POST',
            body: {},
          }),
          { params: Promise.resolve({ id: createdResale.id }) }
        )
      ).status,
      401
    );
    assert.equal(
      (
        await postRentalFurnishings(
          makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`, {
            method: 'POST',
            body: {},
          }),
          { params: Promise.resolve({ id: createdRental.id }) }
        )
      ).status,
      401
    );

    // Roles forbidden from admin catalogue mutations (403)
    for (const role of [
      'SALES_MANAGER',
      'SALES_EXECUTIVE',
      'SALES',
      'VERIFICATION_EXECUTIVE',
      'TELECALLER',
      'ANALYST',
    ] as StaffRole[]) {
      const res = await postAdminCatalogue(
        makeRequest('http://localhost:3000/api/admin/furnishings', {
          method: 'POST',
          role,
          body: {
            name: `Forbidden ${role}`,
            category: 'FURNITURE',
            defaultUnit: 'UNIT',
            allowedUnits: ['UNIT'],
            icon: 'sofa',
          },
        })
      );
      assert.equal(res.status, 403, `Expected 403 for ${role} on POST /api/admin/furnishings`);
    }

    // TELECALLER and ANALYST forbidden even on admin catalogue GET (403)
    for (const role of ['TELECALLER', 'ANALYST'] as StaffRole[]) {
      const res = await getAdminCatalogue(
        makeRequest('http://localhost:3000/api/admin/furnishings', { role })
      );
      assert.equal(res.status, 403, `Expected 403 for ${role} on GET /api/admin/furnishings`);
    }

    // Roles forbidden from listing inventory mutations (403) on BOTH resale and rental
    for (const role of [
      'CONTENT_MANAGER',
      'VERIFICATION_EXECUTIVE',
      'TELECALLER',
      'ANALYST',
    ] as StaffRole[]) {
      const rResale = await postResaleFurnishings(
        makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
          method: 'POST',
          role,
          body: { furnishingItemId: fridgeItem.id, quantity: 1, unit: 'UNIT' },
        }),
        { params: Promise.resolve({ id: createdResale.id }) }
      );
      assert.equal(rResale.status, 403, `Expected 403 for ${role} on resale furnishings POST`);

      const rRental = await putRentalFurnishings(
        makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`, {
          method: 'PUT',
          role,
          body: { items: [] },
        }),
        { params: Promise.resolve({ id: createdRental.id }) }
      );
      assert.equal(rRental.status, 403, `Expected 403 for ${role} on rental furnishings PUT`);
    }
  });

  // -------------------------------------------------------------------------
  // 8. Cache Invalidation Verification on Inventory Mutations
  // -------------------------------------------------------------------------
  await test('Resale and Rental furnishing mutations invoke invalidatePublishedCache()', async () => {
    let resaleInvalidations = 0;
    let rentalInvalidations = 0;

    const origResaleInvalidate = resaleListingService.invalidatePublishedCache.bind(resaleListingService);
    const origRentalInvalidate = rentalListingService.invalidatePublishedCache.bind(rentalListingService);

    resaleListingService.invalidatePublishedCache = () => {
      resaleInvalidations += 1;
      origResaleInvalidate();
    };
    rentalListingService.invalidatePublishedCache = () => {
      rentalInvalidations += 1;
      origRentalInvalidate();
    };

    try {
      const r1 = await postResaleFurnishings(
        makeRequest(`http://localhost:3000/api/resale/${createdResale.id}/furnishings`, {
          method: 'POST',
          role: 'ADMIN',
          body: { furnishingItemId: fridgeItem.id, quantity: 1, unit: 'UNIT' },
        }),
        { params: Promise.resolve({ id: createdResale.id }) }
      );
      assert.equal(r1.status, 201);

      const r2 = await deleteResaleFurnishings(
        makeRequest(
          `http://localhost:3000/api/resale/${createdResale.id}/furnishings?furnishingItemId=${fridgeItem.id}`,
          { method: 'DELETE', role: 'ADMIN' }
        ),
        { params: Promise.resolve({ id: createdResale.id }) }
      );
      assert.equal(r2.status, 200);
      assert.equal(resaleInvalidations, 2);

      const t1 = await patchRentalFurnishings(
        makeRequest(`http://localhost:3000/api/rent/${createdRental.id}/furnishings`, {
          method: 'PATCH',
          role: 'ADMIN',
          body: { furnishingItemId: curtainsItem.id, quantity: 16.5 },
        }),
        { params: Promise.resolve({ id: createdRental.id }) }
      );
      assert.equal(t1.status, 200);
      assert.equal(rentalInvalidations, 1);
    } finally {
      resaleListingService.invalidatePublishedCache = origResaleInvalidate;
      rentalListingService.invalidatePublishedCache = origRentalInvalidate;
    }
  });

  // -------------------------------------------------------------------------
  // 9. Isolated Service Edge Cases (Inactive Item Handling & Unknown Listing)
  // -------------------------------------------------------------------------
  await test('FurnishingService blocks newly adding inactive catalogue items & unknown listings', async () => {
    const isolatedRepo = new MemoryFurnishingRepository();
    const isolatedService = new FurnishingService({
      repo: isolatedRepo,
      resaleExists: async (id) => id === 'resale-1',
      rentalExists: async () => false,
    });

    const items = await isolatedRepo.listCatalogueItems();
    const geyser = items.find((i) => i.slug === 'geyser')!;
    await isolatedService.updateCatalogueItem(geyser.id, { isActive: false });

    await assert.rejects(
      () =>
        isolatedService.addListingFurnishing('RESALE', 'resale-1', {
          furnishingItemId: geyser.id,
          quantity: 2,
          unit: 'UNIT',
        }),
      FurnishingValidationError
    );

    await assert.rejects(
      () =>
        isolatedService.addListingFurnishing('RENTAL', 'nonexistent-rental', {
          furnishingItemId: items[0].id,
          quantity: 1,
          unit: 'UNIT',
        }),
      (err: unknown) => err instanceof Error && err.name === 'FurnishingNotFoundError'
    );

    // Duplicate item conflict in isolated repo
    const fan = items.find((i) => i.slug === 'ceiling-fan')!;
    await isolatedService.addListingFurnishing('RESALE', 'resale-1', {
      furnishingItemId: fan.id,
      quantity: 4,
      unit: 'UNIT',
    });
    await assert.rejects(
      () =>
        isolatedService.addListingFurnishing('RESALE', 'resale-1', {
          furnishingItemId: fan.id,
          quantity: 2,
          unit: 'UNIT',
        }),
      FurnishingConflictError
    );
  });

  console.log(`\nALL ${passed} GATE B TESTS PASSED.\n`);
}

runTests().catch((err) => {
  console.error('\nGATE B TEST FAILED:', err);
  process.exit(1);
});
