/**
 * Great Homes V2 — Combined Phase 4 + Phase 5 Acceptance & Regression Verification Suite
 *
 * Strictly isolated in-memory hermetic test execution — NEVER writes to Preview or Production DB.
 *
 * Covers:
 *   Part A (Phase 4):
 *     1. All 7 canonical residential property types end-to-end (APARTMENT, FLAT, VILLA,
 *        INDEPENDENT_HOUSE, DUPLEX, PENTHOUSE, PLOT) across customer submission, validation,
 *        admin review, resale/rental publication, and public DTO readback.
 *     2. Typology compatibility (`ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE`), fractional BHK
 *        (1.5, 2.5, 3.5, 4.5), Studio (`bedroomCount: null`), area hierarchy, and Migration 0021
 *        corner plot eligibility.
 *     3. All 17 Canonical Location Search & Autocomplete acceptance criteria against the real
 *        163-record Kolkata canonical locations catalogue + project hints + server validation.
 *   Part B (Phase 5):
 *     4. Complete Property Owner end-to-end workflow (draft, edit, delete draft, submit,
 *        changes requested, resubmit preserving curation, approve, publish, dashboard, public DTO privacy).
 *     5. Complete Listing Partner end-to-end workflow (self-declaration, draft delete, withdraw,
 *        publish with partner attribution, suspend/reinstate without unpublishing live listings).
 *     6. Admin moderation, cross-platform duplicate detection/resolution, lifecycle sync & RBAC.
 */

import assert from 'node:assert/strict';
import {
  CANONICAL_PROPERTY_TYPES,
  CANONICAL_PROPERTY_TYPE_OPTIONS,
  CUSTOMER_ALLOWED_PROPERTY_TYPES,
  formatCanonicalPropertyTypeLabel,
} from '../src/domain/properties/canonicalContract';
import {
  propertyTypeSchema,
  validateConditionalPropertyRules,
  validateSubmissionForSubmit,
  validateWizardStep,
  CANONICAL_RESIDENTIAL_AMENITIES,
  CANONICAL_OWNER_DECLARATION_TEXT,
  CANONICAL_PARTNER_ATTESTATION_TEXT,
  CANONICAL_ATTESTATION_VERSION,
} from '../src/domain/propertySubmission/validation';
import { resolvePage2EntryParams } from '../src/components/post-property/wizardStepMapping';
import {
  PropertySubmissionRepository,
  PropertySubmissionDomainError,
} from '../src/domain/propertySubmission/repository';
import { PropertySubmissionService } from '../src/domain/propertySubmission/service';
import {
  CURATED_LOCATION_SEARCH_ALIASES,
  searchCanonicalLocations,
} from '../src/domain/locations/locationSearch';
import { executeLocationSearchQuery } from '../app/api/locations/search/route';
import { LOCATION_MASTER_RECORDS } from '../src/infrastructure/data/locations';
import { ensureSeedData } from '../src/infrastructure/seed';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import {
  projectRepository,
  amenityRepository,
} from '../src/infrastructure/repositories/projectProvider';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository';
import { resaleListingService } from '../src/domain/projects/services/resaleService';
import { rentalService } from '../src/domain/projects/services/rentalService';
import type { PropertyType } from '../src/domain/projects/entities/resaleEntities';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.message || err}`);
  }
}

function makeValidPhotos(subId: string, count = 3) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `photo_${subId}_${idx + 1}`,
    url: `/uploads/media/submission/${subId}/m_${idx + 1}/public_wm.webp`,
    mimeType: 'image/webp',
    filename: `${subId}_${idx + 1}.webp`,
    category: idx === 0 ? 'Living Room' : 'Building Exterior',
    sortOrder: idx,
    isFeatured: idx === 0,
    watermarkApplied: true,
    storageKey: `media/submission/${subId}/m_${idx + 1}/public_wm.webp`,
  }));
}

async function attachSubmissionPhotos(
  repo: PropertySubmissionRepository,
  subId: string,
  customerId: string,
  count = 3
) {
  const photos = makeValidPhotos(subId, count);
  for (const p of photos) {
    await repo.addSubmissionMediaWithAtomicCap(subId, customerId, {
      id: p.id,
      filename: p.filename,
      mimeType: p.mimeType,
      category: p.category,
      width: 1200,
      height: 800,
      fileSizeBytes: 95000,
      storageProvider: 'local',
      storageKey: p.storageKey,
      url: p.url,
      originalUrl: p.url,
      watermarkApplied: true,
    });
  }
  return photos;
}

async function run() {
  console.log('\n=== Great Homes V2 — Phase 4 + Phase 5 Acceptance Verification ===\n');

  // Enable isolated in-memory persistence and seed ALL 163 real Kolkata master locations + a published project
  resaleListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.clearMemoryForTesting();

  const slugToId = new Map<string, string>();
  for (const rec of LOCATION_MASTER_RECORDS) {
    const existing = await locationRepository.findBySlug(rec.slug);
    if (existing) {
      slugToId.set(rec.slug, existing.id);
      continue;
    }
    const created = await locationRepository.create({
      name: rec.name,
      slug: rec.slug,
      type: rec.type,
      parentId: rec.parentSlug ? slugToId.get(rec.parentSlug) ?? null : null,
      description: rec.description ?? null,
      shortDescription: rec.shortDescription ?? null,
      latitude: rec.latitude ?? null,
      longitude: rec.longitude ?? null,
      status: 'PUBLISHED',
      featured: Boolean(rec.featured),
    } as any);
    slugToId.set(rec.slug, created.id);
  }

  const seededLocations = await locationRepository.findAll();
  const newTownForProject = seededLocations.find((l) => l.slug === 'new-town');
  assert.ok(newTownForProject, 'Expected seeded canonical location new-town');

  await projectRepository.create({
    name: 'PS One10',
    slug: 'ps-one10-p45',
    developerId: '33333333-3333-4333-8333-333333333301',
    locationId: newTownForProject.id,
    propertyType: 'APARTMENT',
    status: 'PUBLISHED',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    startingPrice: 9_800_000,
  } as any);

  const seededProjects = await projectRepository.findAll();

  // Seed canonical residential amenities into in-memory amenityRepository
  const existingAmenities = await amenityRepository.findAll();
  const existingAmenitySlugs = new Set(existingAmenities.map((a) => a.slug));
  for (const am of CANONICAL_RESIDENTIAL_AMENITIES) {
    if (existingAmenitySlugs.has(am.slug)) continue;
    await amenityRepository.create({
      name: am.name,
      slug: am.slug,
      category: am.category,
      icon: am.icon,
    } as any);
  }

  const findLocBySlug = (slug: string) => {
    const loc = seededLocations.find((l) => l.slug === slug);
    assert.ok(loc, `Expected seeded canonical location '${slug}' to exist`);
    return loc;
  };

  const locNewTown = findLocBySlug('new-town');
  const locSaltLake = findLocBySlug('salt-lake');
  const locBallygunge = findLocBySlug('ballygunge');
  const locAlipore = findLocBySlug('alipore');
  const locActionArea2 = findLocBySlug('action-area-2');

  const repo = PropertySubmissionRepository.createForTesting({ dbResolver: () => null });
  repo.clearMemoryForTesting();
  const service = new PropertySubmissionService(repo);

  const ownerId = 'cust_p45_owner_1';
  const partnerId = 'cust_p45_partner_1';
  const staffAdminId = 'staff_p45_admin';
  const superAdminId = 'staff_p45_super';
  await repo.setMemoryPartnerProfileForTesting(partnerId, 'ACTIVE');

  // ===========================================================================
  // PART A.1 — CANONICAL PROPERTY TYPES & TYPOLOGY ALIGNMENT (ALL 7 TYPES)
  // ===========================================================================
  console.log('--- Part A.1: Canonical Property Types, Typologies & Fractional BHK ---');

  await test('All 7 canonical residential property types are aligned across contract, Zod schema, UI options, and wizard URL params', () => {
    const expected: PropertyType[] = [
      'APARTMENT',
      'FLAT',
      'VILLA',
      'INDEPENDENT_HOUSE',
      'DUPLEX',
      'PENTHOUSE',
      'PLOT',
    ];
    assert.deepEqual([...CANONICAL_PROPERTY_TYPES], expected);
    assert.deepEqual([...CUSTOMER_ALLOWED_PROPERTY_TYPES], expected);
    assert.deepEqual(
      CANONICAL_PROPERTY_TYPE_OPTIONS.map((o) => o.value),
      expected
    );

    for (const pt of expected) {
      assert.equal(propertyTypeSchema.safeParse(pt).success, true, `Zod accepts ${pt}`);
      const urlRes = resolvePage2EntryParams({
        listingType: 'RESALE',
        propertyType: pt,
        locationId: locNewTown.id,
      });
      assert.equal(urlRes.requiresRedirectToPage1, false, `Page 2 entry accepts ${pt}`);
      assert.equal(urlRes.propertyType, pt);
      assert.ok(formatCanonicalPropertyTypeLabel(pt).length > 0);
    }
  });

  const sevenTypeScenarios: Array<{
    propertyType: PropertyType;
    listingType: 'RESALE' | 'RENTAL';
    typology: string;
    bedroomCount: number | null;
    carpetArea?: number;
    builtUpArea?: number;
    superBuiltUpArea?: number;
    plotArea?: number;
    isCornerPlot?: boolean;
    totalFloors?: number;
    floorCategory?: string;
    amenities: string[];
  }> = [
    {
      propertyType: 'APARTMENT',
      listingType: 'RESALE',
      typology: 'APARTMENT',
      bedroomCount: 2.5,
      carpetArea: 1120,
      builtUpArea: 1320,
      superBuiltUpArea: 1490,
      floorCategory: 'MID_FLOOR',
      amenities: ['lift-elevator', 'security-cctv'],
    },
    {
      propertyType: 'FLAT',
      listingType: 'RENTAL',
      typology: 'STUDIO',
      bedroomCount: null,
      carpetArea: 480,
      builtUpArea: 560,
      floorCategory: 'HIGHER_FLOOR',
      amenities: ['lift-elevator', 'power-backup'],
    },
    {
      propertyType: 'VILLA',
      listingType: 'RESALE',
      typology: 'VILLA',
      bedroomCount: 4.5,
      carpetArea: 2850,
      builtUpArea: 3250,
      plotArea: 3600,
      isCornerPlot: true,
      totalFloors: 2,
      amenities: ['clubhouse', 'landscaped-gardens', 'security-cctv'],
    },
    {
      propertyType: 'INDEPENDENT_HOUSE',
      listingType: 'RENTAL',
      typology: 'BUNGALOW',
      bedroomCount: 3,
      carpetArea: 1950,
      builtUpArea: 2200,
      plotArea: 2400,
      isCornerPlot: false,
      totalFloors: 2,
      amenities: ['power-backup', 'visitor-parking'],
    },
    {
      propertyType: 'DUPLEX',
      listingType: 'RESALE',
      typology: 'DUPLEX',
      bedroomCount: 3.5,
      carpetArea: 2100,
      builtUpArea: 2450,
      totalFloors: 2,
      amenities: ['lift-elevator', 'swimming-pool'],
    },
    {
      propertyType: 'PENTHOUSE',
      listingType: 'RESALE',
      typology: 'PENTHOUSE',
      bedroomCount: 4,
      carpetArea: 3100,
      builtUpArea: 3600,
      superBuiltUpArea: 4100,
      floorCategory: 'HIGHER_FLOOR',
      amenities: ['lift-elevator', 'fitness-center'],
    },
    {
      propertyType: 'PLOT',
      listingType: 'RESALE',
      typology: 'OTHER',
      bedroomCount: null,
      plotArea: 2160,
      isCornerPlot: true,
      amenities: ['security-cctv', 'landscaped-gardens'],
    },
  ];

  for (const sc of sevenTypeScenarios) {
    await test(`End-to-end Draft -> Submit -> Approve -> Publish -> Public DTO for ${sc.propertyType} (${sc.listingType}, typology=${sc.typology}, bhk=${sc.bedroomCount})`, async () => {
      const detailsPayload: Record<string, unknown> = {
        typology: sc.typology,
        facing: 'EAST',
        possession: 'READY_TO_MOVE',
        amenities: sc.amenities,
        description: `Verified ${sc.propertyType} in Kolkata.`,
      };

      if (sc.propertyType === 'PLOT') {
        detailsPayload.plotArea = sc.plotArea;
        detailsPayload.isCornerPlot = sc.isCornerPlot;
      } else {
        if (sc.bedroomCount !== null) detailsPayload.bedroomCount = sc.bedroomCount;
        detailsPayload.bathroomCount = 2;
        detailsPayload.balconies = 1;
        detailsPayload.coveredParking = 1;
        detailsPayload.openParking = 0;
        detailsPayload.propertyAgeYears = 3;
        detailsPayload.carpetArea = sc.carpetArea;
        if (sc.builtUpArea) detailsPayload.builtUpArea = sc.builtUpArea;
        if (sc.superBuiltUpArea) detailsPayload.superBuiltUpArea = sc.superBuiltUpArea;
        if (sc.plotArea) detailsPayload.plotArea = sc.plotArea;
        if (sc.isCornerPlot !== undefined) detailsPayload.isCornerPlot = sc.isCornerPlot;
        if (sc.totalFloors) detailsPayload.totalFloors = sc.totalFloors;
        if (sc.floorCategory) detailsPayload.floorCategory = sc.floorCategory;
        detailsPayload.furnishing = 'SEMI_FURNISHED';
      }

      if (sc.listingType === 'RESALE') {
        detailsPayload.askingPrice = 12_500_000;
      } else {
        detailsPayload.monthlyRent = 42_000;
        detailsPayload.securityDeposit = 84_000;
        detailsPayload.leaseDuration = '11 Months';
        detailsPayload.noticePeriod = '1 Month';
      }

      // 1. Create Draft
      const draft = await service.createDraft(ownerId, {
        listingType: sc.listingType,
        listingSource: 'OWNER',
        payload: {
          propertyType: sc.propertyType,
          location: {
            city: 'Kolkata',
            locality: locNewTown.name,
            locationId: locNewTown.id,
            address: `Private Street 12B, ${sc.propertyType} Block, New Town`,
            isCustomLocality: false,
          },
          details: detailsPayload,
        },
      });
      assert.equal((draft.payload as any).propertyType, sc.propertyType);

      // 2. Attach photos & consent, edit draft, and verify preservation
      const photos = await attachSubmissionPhotos(repo, draft.id, ownerId, 3);
      const updated = await service.updateDraft(draft.id, ownerId, {
        expectedVersion: draft.version,
        payload: {
          photos,
          consent: {
            ownerDeclarationAccepted: true,
            declarationText: CANONICAL_OWNER_DECLARATION_TEXT,
            attestationVersion: CANONICAL_ATTESTATION_VERSION,
          },
        },
      });
      assert.equal((updated.payload as any).propertyType, sc.propertyType);
      assert.equal((updated.payload as any).location.locationId, locNewTown.id);

      // 3. Submit
      const submitted = await service.submitForReview(draft.id, ownerId);
      assert.equal(submitted.submissionStatus, 'SUBMITTED');

      // 4. Staff Review -> Approve -> Publish
      await service.startReview(submitted.id, staffAdminId, 'ADMIN');
      await service.approveSubmission(submitted.id, staffAdminId, 'ADMIN', {
        contactConfirmed: true,
      });
      const published = await service.publishSubmission(
        submitted.id,
        staffAdminId,
        'ADMIN'
      );
      assert.equal(published.submissionStatus, 'PUBLISHED');
      assert.ok(published.listingId);

      // 5. Read back published listing & real Public DTO
      if (sc.listingType === 'RESALE') {
        const listing = await resaleListingRepository.findById(published.listingId!);
        assert.ok(listing, `Published resale listing exists for ${sc.propertyType}`);
        assert.equal(listing.propertyType, sc.propertyType);
        assert.equal(listing.typology, sc.typology);
        assert.equal(listing.bedroomCount, sc.bedroomCount);
        assert.equal(listing.locationId, locNewTown.id);
        const dto = await resaleListingService.getPublicListingById(published.listingId!);
        assert.ok(dto, `Public Resale DTO exists for ${sc.propertyType}`);
        assert.equal(dto.propertyType, sc.propertyType);
        assert.equal(JSON.stringify(dto).includes('Private Street 12B'), false);
      } else {
        const listing = await rentalListingRepository.findById(published.listingId!);
        assert.ok(listing, `Published rental listing exists for ${sc.propertyType}`);
        assert.equal(listing.propertyType, sc.propertyType);
        assert.equal(listing.typology, sc.typology);
        assert.equal(listing.bedroomCount, sc.bedroomCount);
        assert.equal(listing.locationId, locNewTown.id);
        const dto = await rentalService.getPublicListingById(published.listingId!);
        assert.ok(dto, `Public Rental DTO exists for ${sc.propertyType}`);
        assert.equal(dto.propertyType, sc.propertyType);
        assert.equal(JSON.stringify(dto).includes('Private Street 12B'), false);
      }
    });
  }

  await test('Typology compatibility, Studio bedroomCount=null, fractional BHK, area hierarchy, and Migration 0021 corner plot rules reject invalid inputs', () => {
    // Incompatible typology pairs
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'PLOT',
        details: { typology: 'STUDIO', plotArea: 2000 },
      }).valid,
      false,
      'PLOT + STUDIO must fail'
    );
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'APARTMENT',
        details: { typology: 'VILLA', bedroomCount: 3, carpetArea: 1200 },
      }).valid,
      false,
      'APARTMENT + VILLA must fail'
    );
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'VILLA',
        details: { typology: 'STUDIO', carpetArea: 1800 },
      }).valid,
      false,
      'VILLA + STUDIO must fail'
    );

    // Studio with bedroomCount > 0 rejected
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RENTAL',
        propertyType: 'FLAT',
        details: { typology: 'STUDIO', bedroomCount: 1, carpetArea: 450 },
      }).valid,
      false,
      'STUDIO with bedroomCount=1 must fail'
    );

    // Studio with bedroomCount omitted passes Step 3
    assert.equal(
      validateWizardStep(3, {
        listingType: 'RENTAL',
        propertyType: 'FLAT',
        details: {
          typology: 'STUDIO',
          bathroomCount: 1,
          carpetArea: 450,
          monthlyRent: 22_000,
        },
      }).valid,
      true,
      'STUDIO without bedroomCount must pass Step 3'
    );

    // Fractional BHK: 2.5 passes, 2.3 rejected
    assert.equal(
      validateWizardStep(3, {
        listingType: 'RESALE',
        propertyType: 'APARTMENT',
        details: {
          typology: 'APARTMENT',
          bedroomCount: 2.5,
          bathroomCount: 2,
          carpetArea: 1100,
          askingPrice: 9_000_000,
        },
      }).valid,
      true,
      '2.5 BHK must pass Step 3'
    );
    assert.equal(
      validateWizardStep(3, {
        listingType: 'RESALE',
        propertyType: 'APARTMENT',
        details: {
          typology: 'APARTMENT',
          bedroomCount: 2.3,
          bathroomCount: 2,
          carpetArea: 1100,
          askingPrice: 9_000_000,
        },
      }).valid,
      false,
      '2.3 BHK (non-0.5 step) must fail'
    );

    // Migration 0021: DUPLEX rejects isCornerPlot=true; PENTHOUSE rejects plotArea; DUPLEX+VILLA allows plotArea
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'DUPLEX',
        details: { typology: 'DUPLEX', bedroomCount: 3, carpetArea: 1800, isCornerPlot: true },
      }).valid,
      false,
      'DUPLEX + isCornerPlot=true must fail'
    );
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'DUPLEX',
        details: { typology: 'VILLA', bedroomCount: 4, carpetArea: 2200, plotArea: 2800 },
      }).valid,
      true,
      'DUPLEX + VILLA + plotArea must pass'
    );
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'PENTHOUSE',
        details: { typology: 'PENTHOUSE', bedroomCount: 4, carpetArea: 2800, plotArea: 3000 },
      }).valid,
      false,
      'PENTHOUSE + plotArea must fail'
    );

    // PLOT rejects built-structure fields & lift-elevator
    assert.equal(
      validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'PLOT',
        details: { plotArea: 2000, carpetArea: 1200, amenities: ['lift-elevator'] },
      }).valid,
      false,
      'PLOT + carpetArea + lift-elevator must fail'
    );

    // Area hierarchy: Carpet > Built-Up rejected
    assert.equal(
      validateWizardStep(3, {
        listingType: 'RESALE',
        propertyType: 'VILLA',
        details: {
          typology: 'VILLA',
          bedroomCount: 4,
          bathroomCount: 4,
          carpetArea: 2500,
          builtUpArea: 2100,
          askingPrice: 25_000_000,
        },
      }).valid,
      false,
      'Carpet > Built-Up must fail'
    );
  });

  // ===========================================================================
  // PART A.2 — CANONICAL LOCATION SEARCH & AUTOCOMPLETE (ALL 17 CRITERIA)
  // ===========================================================================
  console.log('\n--- Part A.2: Canonical Location Search & Autocomplete (17 Criteria) ---');

  await test('Every curated location alias maps strictly to a real slug in the 163-record master catalogue (zero fabricated aliases)', () => {
    const masterSlugSet = new Set(LOCATION_MASTER_RECORDS.map((l) => l.slug));
    assert.ok(masterSlugSet.size >= 160, `Expected >=160 master locations, got ${masterSlugSet.size}`);
    for (const slug of Object.keys(CURATED_LOCATION_SEARCH_ALIASES)) {
      assert.ok(
        masterSlugSet.has(slug),
        `Curated alias key '${slug}' does not exist in LOCATION_MASTER_RECORDS`
      );
    }
  });

  await test('1-3. Exact canonical name, partial match, and case-insensitive search work accurately', async () => {
    const exact = await executeLocationSearchQuery({ q: 'Salt Lake', limit: 10 });
    assert.equal(exact.locations[0]?.slug, 'salt-lake');
    assert.equal(exact.locations[0]?.matchType, 'EXACT_NAME');

    const partial = await executeLocationSearchQuery({ q: 'Ballyg', limit: 10 });
    assert.ok(partial.locations.some((l) => l.slug === 'ballygunge'));
    assert.equal(partial.locations[0]?.slug, 'ballygunge');

    const caseInsensitive = await executeLocationSearchQuery({ q: 'nEw tOwN', limit: 10 });
    assert.equal(caseInsensitive.locations[0]?.slug, 'new-town');
    assert.equal(caseInsensitive.locations[0]?.matchType, 'EXACT_NAME');
  });

  await test('4. Curated Kolkata aliases and alternate spellings resolve cleanly to canonical locations', async () => {
    const aliasChecks: Array<[string, string]> = [
      ['Bidhannagar', 'salt-lake'],
      ['Newtown', 'new-town'],
      ['Kestopur', 'keshtopur'],
      ['Bhawanipur', 'bhowanipore'],
      ['E.M. Bypass', 'em-bypass'],
      ['Sector 5', 'sector-v'],
      ['Action Area 2', 'action-area-2'],
      ['Shakespeare Sarani', 'theatre-road'],
      ['Ballygunj', 'ballygunge'],
      ['Alipur', 'alipore'],
    ];

    for (const [query, expectedSlug] of aliasChecks) {
      const res = await executeLocationSearchQuery({ q: query, limit: 10 });
      assert.equal(
        res.locations[0]?.slug,
        expectedSlug,
        `Alias query '${query}' should rank '${expectedSlug}' #1 (got '${res.locations[0]?.slug}')`
      );
    }
  });

  await test('5. Common spelling mistakes / typos resolve safely via conservative Damerau-Levenshtein matching', async () => {
    const typoChecks: Array<[string, string]> = [
      ['Salte Lake', 'salt-lake'],
      ['Rajarht', 'rajarhat'],
      ['Balygunge', 'ballygunge'],
      ['Newtwon', 'new-town'],
      ['Gariaht', 'gariahat'],
      ['Alipre', 'alipore'],
    ];

    for (const [query, expectedSlug] of typoChecks) {
      const res = await executeLocationSearchQuery({ q: query, limit: 10 });
      assert.ok(
        res.locations.some((l) => l.slug === expectedSlug),
        `Typo query '${query}' should surface '${expectedSlug}' (got: ${res.locations.map((l) => l.slug).join(', ')})`
      );
    }
  });

  await test('6-7. Similar locality names, parent hierarchy display, and 5-tier ranking order hold deterministically', async () => {
    const aliporeRes = await executeLocationSearchQuery({ q: 'Alipore', limit: 10 });
    assert.equal(aliporeRes.locations[0]?.slug, 'alipore');
    assert.ok(aliporeRes.locations.some((l) => l.slug === 'new-alipore'));

    const actionAreaRes = await executeLocationSearchQuery({ q: 'Action Area II', limit: 10 });
    assert.equal(actionAreaRes.locations[0]?.slug, 'action-area-2');
    assert.equal(actionAreaRes.locations[0]?.parentName, 'New Town');
    assert.ok(actionAreaRes.locations[0]?.regionLabel.includes('New Town'));

    // Exact match ranks above prefix & partial matches
    const gariaRes = await executeLocationSearchQuery({ q: 'Garia', limit: 10 });
    assert.equal(gariaRes.locations[0]?.slug, 'garia');
    assert.equal(gariaRes.locations[0]?.matchType, 'EXACT_NAME');
    assert.ok(gariaRes.locations.some((l) => l.slug === 'gariahat'));
  });

  await test('8. Project/building-name search surfaces the project canonical location with project hint context', async () => {
    const publishedProj = seededProjects.find(
      (p) => p.status === 'PUBLISHED' && Boolean(p.locationId) && p.name.length >= 4
    );
    assert.ok(publishedProj, 'Expected at least one seeded published project');
    const results = searchCanonicalLocations(seededLocations, publishedProj.name, {
      limit: 10,
      projects: seededProjects,
    });
    const matched = results.find((r) => r.id === publishedProj.locationId);
    assert.ok(
      matched,
      `Searching project '${publishedProj.name}' should return its canonical locationId`
    );
    assert.equal(matched.matchedViaProject, publishedProj.name);
  });

  await test('9-10. No-results queries return empty (never substituting unrelated locations), and non-selectable/draft locations are excluded', async () => {
    const countBefore = (await locationRepository.findAll()).length;

    const garbage1 = await executeLocationSearchQuery({ q: 'ZzzzzNonExistentColony999', limit: 10 });
    assert.equal(garbage1.locations.length, 0);

    const garbage2 = await executeLocationSearchQuery({ q: 'Mars Colony Sector 9', limit: 10 });
    assert.equal(garbage2.locations.length, 0);

    // Search must NEVER create or mutate canonical locations
    const countAfter = (await locationRepository.findAll()).length;
    assert.equal(countAfter, countBefore);

    // STATE / CITY / DRAFT locations never leak into autocomplete results
    const withUnpublished = searchCanonicalLocations(
      [
        ...seededLocations,
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Secret Draft Colony',
          slug: 'secret-draft-colony',
          type: 'AREA',
          status: 'DRAFT',
        },
      ],
      'Secret Draft Colony',
      { limit: 10 }
    );
    assert.equal(withUnpublished.length, 0, 'DRAFT locations must never appear in autocomplete');

    const citySearch = await executeLocationSearchQuery({ q: 'West Bengal', limit: 10 });
    assert.equal(
      citySearch.locations.some((l) => l.type === 'STATE' || l.type === 'CITY'),
      false,
      'STATE and CITY hierarchy roots must not be selectable localities'
    );
  });

  await test('11-17. Server rejects invalid non-UUID locationId, fabricated non-existent UUID locationId, and custom+locationId combinations', async () => {
    // Non-UUID (Case B) rejected on createDraft
    await assert.rejects(
      () =>
        service.createDraft(ownerId, {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          payload: {
            propertyType: 'APARTMENT',
            location: {
              city: 'Kolkata',
              locality: 'Salt Lake',
              locationId: 'not-a-valid-uuid',
              address: 'Block AE, Salt Lake',
            },
          },
        }),
      (err: any) => err instanceof PropertySubmissionDomainError && err.statusCode === 400
    );

    // Valid UUID that does NOT exist in canonical locations (Case C) rejected on createDraft
    const fabricatedUuid = '99999999-9999-4999-8999-999999999999';
    await assert.rejects(
      () =>
        service.createDraft(ownerId, {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          payload: {
            propertyType: 'APARTMENT',
            location: {
              city: 'Kolkata',
              locality: 'Imaginary Locality',
              locationId: fabricatedUuid,
              address: 'Road 1, Imaginary Locality',
            },
          },
        }),
      (err: any) =>
        err instanceof PropertySubmissionDomainError &&
        err.statusCode === 400 &&
        /LOCATION_NOT_FOUND/i.test(err.message)
    );

    // Custom locality + canonical locationId rejected
    await assert.rejects(
      () =>
        service.createDraft(ownerId, {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          payload: {
            propertyType: 'APARTMENT',
            location: {
              city: 'Kolkata',
              locality: 'Custom Place',
              locationId: locSaltLake.id,
              isCustomLocality: true,
              address: 'Lane 2',
            },
          },
        }),
      (err: any) => err instanceof PropertySubmissionDomainError && err.statusCode === 400
    );
  });

  // ===========================================================================
  // PART B — COMPLETE PHASE 5 END-TO-END WORKFLOWS (OWNER, PARTNER, ADMIN)
  // ===========================================================================
  console.log('\n--- Part B: Complete Phase 5 End-to-End Workflows ---');

  await test('Owner E2E: Draft -> Edit -> Delete Draft -> New Draft -> Submit -> Changes Requested -> Resubmit (preserving staff curation) -> Approve -> Publish -> Dashboard & Public Privacy', async () => {
    // A. Create and permanently delete a draft
    const disposableDraft = await service.createDraft(ownerId, {
      listingType: 'RESALE',
      listingSource: 'OWNER',
      payload: {
        propertyType: 'FLAT',
        location: {
          city: 'Kolkata',
          locality: locAlipore.name,
          locationId: locAlipore.id,
          address: '42B Alipore Private Lane',
        },
        details: { typology: 'APARTMENT', bedroomCount: 2, carpetArea: 980, askingPrice: 11_000_000 },
      },
    });
    const deletedRes = await service.deleteDraft(disposableDraft.id, ownerId);
    assert.equal(deletedRes.deleted, true);
    assert.equal(deletedRes.submissionId, disposableDraft.id);
    await assert.rejects(() => service.getSubmission(disposableDraft.id, ownerId));

    // B. Create real Owner submission (Action Area II canonical neighbourhood + 3.5 BHK Duplex)
    const draft = await service.createDraft(ownerId, {
      listingType: 'RESALE',
      listingSource: 'OWNER',
      payload: {
        propertyType: 'DUPLEX',
        location: {
          city: 'Kolkata',
          locality: locActionArea2.name,
          locationId: locActionArea2.id,
          address: 'Private Flat 9C, Tower Ivory, Action Area II',
          isCustomLocality: false,
        },
        details: {
          typology: 'DUPLEX',
          bedroomCount: 3.5,
          bathroomCount: 3,
          balconies: 2,
          coveredParking: 2,
          openParking: 0,
          propertyAgeYears: 1,
          carpetArea: 1920,
          builtUpArea: 2240,
          superBuiltUpArea: 2560,
          totalFloors: 14,
          furnishing: 'SEMI_FURNISHED',
          facing: 'SOUTH_EAST',
          possession: 'READY_TO_MOVE',
          askingPrice: 18_500_000,
          amenities: ['lift-elevator', 'swimming-pool', 'security-cctv'],
          description: 'Bright corner duplex overlooking park.',
        },
      },
    });

    const ownerPhotos = await attachSubmissionPhotos(repo, draft.id, ownerId, 4);
    await service.updateDraft(draft.id, ownerId, {
      expectedVersion: draft.version,
      payload: {
        photos: ownerPhotos,
        consent: {
          ownerDeclarationAccepted: true,
          declarationText: CANONICAL_OWNER_DECLARATION_TEXT,
          attestationVersion: CANONICAL_ATTESTATION_VERSION,
        },
      },
    });

    const submitted = await service.submitForReview(draft.id, ownerId);
    assert.equal(submitted.submissionStatus, 'SUBMITTED');

    // C. Staff curates headline, then requests changes
    await service.startReview(submitted.id, staffAdminId, 'ADMIN');
    await service.editCuratedData(submitted.id, staffAdminId, 'ADMIN', {
      headline: 'Verified 3.5 BHK Duplex in Action Area II',
    });
    const changesReq = await service.requestChanges(submitted.id, staffAdminId, 'ADMIN', {
      submitterFeedback: 'Please confirm carpet area and parking.',
    });
    assert.equal(changesReq.submissionStatus, 'CHANGES_REQUESTED');

    // D. Owner edits and resubmits; curated headline & canonical locationId must survive!
    const refreshedBeforeEdit = await service.getSubmission(submitted.id, ownerId);
    await service.updateDraft(submitted.id, ownerId, {
      expectedVersion: refreshedBeforeEdit.version,
      payload: {
        details: {
          carpetArea: 1940,
        },
      },
    });
    const resubmitted = await service.submitForReview(submitted.id, ownerId);
    assert.equal(resubmitted.submissionStatus, 'SUBMITTED');
    assert.equal((resubmitted.payload as any).location.locationId, locActionArea2.id);

    // E. Staff approves & publishes
    await service.startReview(submitted.id, staffAdminId, 'ADMIN');
    await service.approveSubmission(submitted.id, staffAdminId, 'ADMIN', {
      contactConfirmed: true,
    });
    const pub = await service.publishSubmission(submitted.id, staffAdminId, 'ADMIN');
    assert.equal(pub.submissionStatus, 'PUBLISHED');

    // F. Verify published listing, curated headline preserved, and Public DTO privacy
    const publishedListing = await resaleListingRepository.findById(pub.listingId!);
    assert.ok(publishedListing);
    assert.equal(publishedListing.propertyType, 'DUPLEX');
    assert.equal(publishedListing.bedroomCount, 3.5);
    assert.equal(publishedListing.locationId, locActionArea2.id);
    assert.equal(publishedListing.headline, 'Verified 3.5 BHK Duplex in Action Area II');

    const publicDto = await resaleListingService.getPublicListingById(pub.listingId!);
    assert.ok(publicDto, 'Public Resale DTO should be returned for published Owner listing');
    const serializedDto = JSON.stringify(publicDto);
    assert.equal(
      serializedDto.includes('Private Flat 9C'),
      false,
      'Private street address must NEVER leak in public DTO'
    );
    assert.equal(publicDto.listingParty?.type, 'OWNER');

    // G. Owner Dashboard sees the published submission
    const dashboard = await service.getCustomerSubmissionsPaginated(ownerId, { page: 1, limit: 20 });
    assert.ok(dashboard.items.some((i) => i.id === submitted.id && i.submissionStatus === 'PUBLISHED'));
  });

  await test('Partner E2E: Self-declaration, draft delete, withdraw submitted, publish with partner attribution, and partner suspension/reinstatement leaving live listings LIVE', async () => {
    // 1. Partner creates and withdraws a submitted property
    const withdrawable = await service.createDraft(partnerId, {
      listingType: 'RENTAL',
      listingSource: 'PARTNER',
      payload: {
        propertyType: 'APARTMENT',
        location: {
          city: 'Kolkata',
          locality: locBallygunge.name,
          locationId: locBallygunge.id,
          address: '18 Ballygunge Circular Private Apt 4A',
        },
        details: {
          typology: 'APARTMENT',
          bedroomCount: 2,
          bathroomCount: 2,
          carpetArea: 950,
          monthlyRent: 48_000,
          furnishing: 'FULLY_FURNISHED',
        },
      },
    });
    const withdrawPhotos = await attachSubmissionPhotos(repo, withdrawable.id, partnerId, 3);
    await service.updateDraft(withdrawable.id, partnerId, {
      expectedVersion: withdrawable.version,
      payload: {
        photos: withdrawPhotos,
        consent: {
          partnerAttestationAccepted: true,
          declarationText: CANONICAL_PARTNER_ATTESTATION_TEXT,
          attestationVersion: CANONICAL_ATTESTATION_VERSION,
        },
      },
    });
    await service.submitForReview(withdrawable.id, partnerId);
    const withdrawn = await service.withdraw(withdrawable.id, partnerId);
    assert.equal(withdrawn.submissionStatus, 'WITHDRAWN');

    // 2. Partner publishes a Villa listing
    const partnerSub = await service.createDraft(partnerId, {
      listingType: 'RESALE',
      listingSource: 'PARTNER',
      payload: {
        propertyType: 'VILLA',
        location: {
          city: 'Kolkata',
          locality: locSaltLake.name,
          locationId: locSaltLake.id,
          address: 'Private Plot 88, Sector II, Salt Lake',
        },
        details: {
          typology: 'VILLA',
          bedroomCount: 4,
          bathroomCount: 4,
          carpetArea: 2600,
          builtUpArea: 3000,
          plotArea: 3400,
          isCornerPlot: true,
          totalFloors: 2,
          furnishing: 'SEMI_FURNISHED',
          askingPrice: 34_000_000,
        },
      },
    });
    const partnerPhotos = await attachSubmissionPhotos(repo, partnerSub.id, partnerId, 3);
    await service.updateDraft(partnerSub.id, partnerId, {
      expectedVersion: partnerSub.version,
      payload: {
        photos: partnerPhotos,
        consent: {
          partnerAttestationAccepted: true,
          declarationText: CANONICAL_PARTNER_ATTESTATION_TEXT,
          attestationVersion: CANONICAL_ATTESTATION_VERSION,
        },
      },
    });
    const partnerSubmitted = await service.submitForReview(partnerSub.id, partnerId);
    assert.equal((partnerSubmitted.payload as any).consent.partnerAttestationAccepted, true);

    await service.startReview(partnerSubmitted.id, staffAdminId, 'ADMIN');
    await service.approveSubmission(partnerSubmitted.id, staffAdminId, 'ADMIN', {
      contactConfirmed: true,
    });
    const partnerPub = await service.publishSubmission(
      partnerSubmitted.id,
      staffAdminId,
      'ADMIN'
    );
    assert.equal(partnerPub.submissionStatus, 'PUBLISHED');

    const liveVilla = await resaleListingRepository.findById(partnerPub.listingId!);
    assert.ok(liveVilla);
    assert.equal(liveVilla.listingPartyType, 'LISTING_PARTNER');
    assert.equal(liveVilla.lifecycleStatus, 'PUBLISHED');

    // 3. Suspend partner -> new drafts/submissions blocked, but existing live Villa MUST stay PUBLISHED!
    await repo.setMemoryPartnerProfileForTesting(partnerId, 'SUSPENDED');
    await assert.rejects(
      () =>
        service.createDraft(partnerId, {
          listingType: 'RESALE',
          listingSource: 'PARTNER',
          payload: { propertyType: 'APARTMENT' },
        }),
      (err: any) => err instanceof PropertySubmissionDomainError && err.statusCode === 403
    );

    const villaAfterSuspend = await resaleListingRepository.findById(partnerPub.listingId!);
    assert.equal(
      villaAfterSuspend?.lifecycleStatus,
      'PUBLISHED',
      'Suspending partner must NEVER unpublish existing live listings'
    );

    // 4. Reinstate partner -> can create drafts again
    await repo.setMemoryPartnerProfileForTesting(partnerId, 'ACTIVE');
    const reinstatedDraft = await service.createDraft(partnerId, {
      listingType: 'RESALE',
      listingSource: 'PARTNER',
      payload: {
        propertyType: 'PENTHOUSE',
        location: {
          city: 'Kolkata',
          locality: locSaltLake.name,
          locationId: locSaltLake.id,
          address: 'Penthouse 12A, Salt Lake',
        },
      },
    });
    assert.equal(reinstatedDraft.submissionStatus, 'DRAFT');
    await service.deleteDraft(reinstatedDraft.id, partnerId);
  });

  await test('Admin Workflow: Lifecycle sync (Deactivate & Reactivate), RBAC boundary, and Cross-Platform Duplicate Detection (non-blocking)', async () => {
    // 1. Create two similar submissions in the same canonical location -> duplicate flagged, NOT blocked
    const makeDupSub = async (tag: string) => {
      const d = await service.createDraft(ownerId, {
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: locBallygunge.name,
            locationId: locBallygunge.id,
            projectName: 'Ballygunge Residency',
            address: `Flat ${tag}, Ballygunge Residency`,
          },
          details: {
            typology: 'APARTMENT',
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1350,
            askingPrice: 15_000_000,
          },
        },
      });
      const dupPhotos = await attachSubmissionPhotos(repo, d.id, ownerId, 3);
      await service.updateDraft(d.id, ownerId, {
        expectedVersion: d.version,
        payload: {
          photos: dupPhotos,
          consent: {
            ownerDeclarationAccepted: true,
            declarationText: CANONICAL_OWNER_DECLARATION_TEXT,
            attestationVersion: CANONICAL_ATTESTATION_VERSION,
          },
        },
      });
      return await service.submitForReview(d.id, ownerId);
    };

    const subA = await makeDupSub('5A');
    await service.startReview(subA.id, staffAdminId, 'ADMIN');
    await service.approveSubmission(subA.id, staffAdminId, 'ADMIN', {
      contactConfirmed: true,
    });
    const pubA = await service.publishSubmission(subA.id, staffAdminId, 'ADMIN');

    const subB = await makeDupSub('5B');
    const detailB = await service.getSubmissionDetailForStaff(subB.id);
    assert.ok(
      detailB.duplicateFlags.length >= 1,
      'Cross-platform duplicate flag should be raised against published resale listing'
    );

    // 2. RBAC: unauthorized role blocked from approving/publishing/overriding
    await assert.rejects(
      () => service.approveSubmission(subB.id, 'staff_viewer', 'TELECALLER', { contactConfirmed: true }),
      (err: any) => err instanceof PropertySubmissionDomainError && err.statusCode === 403
    );

    // 3. Lifecycle sync: Deactivate published submission -> live listing unpublishes; Super Admin reactivates -> live listing republishes
    const deactivated = await service.deactivateListing(
      subA.id,
      staffAdminId,
      'ADMIN',
      'Owner requested temporary pause'
    );
    assert.equal(deactivated.submissionStatus, 'DEACTIVATED');
    const listingAfterDeactivate = await resaleListingRepository.findById(pubA.listingId!);
    assert.notEqual(listingAfterDeactivate?.lifecycleStatus, 'PUBLISHED');

    const reactivated = await service.overrideSubmission(subA.id, superAdminId, 'SUPER_ADMIN', {
      targetStatus: 'PUBLISHED',
      reason: 'Owner confirmed property is back on the market',
    });
    assert.equal(reactivated.submissionStatus, 'PUBLISHED');
    const listingAfterReactivate = await resaleListingRepository.findById(pubA.listingId!);
    assert.equal(listingAfterReactivate?.lifecycleStatus, 'PUBLISHED');
  });

  console.log(`\n=== Phase 4 + Phase 5 Results: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
