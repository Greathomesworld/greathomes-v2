/**
 * Great Homes V2 — Phase 1: Data Integrity & Submission Correctness Test Suite
 *
 * Verifies:
 * 1. Resale & Rental publication preserves all 7 Migration 0021 structural specs + curated headline
 *    (including valid 0 values, null/optional fields, corner-plot eligibility, and public DTO readback).
 * 2. Customer resubmission data precedence: latest customer corrections take priority over stale
 *    originalPayload and pre-resubmission curatedPayload; non-conflicting staff curations stay intact;
 *    conflicts are explicitly surfaced to admin; review history & immutable originalPayload are preserved;
 *    post-resubmission staff curations resolve conflicts cleanly without reverting customer updates.
 * 3. Furnishing data integrity: status preservation, optional item-level furnishing preservation on
 *    Resale & Rental publish, zero fabrication when omitted, strict rejection of unresolved/PLOT items,
 *    and compatibility with admin furnishing management.
 * 4. Repository parity between In-Memory and PostgreSQL transactional paths (verifying exact PG insert
 *    values for structural specs, headline, furnishings, resubmission reconciliation, and review history).
 */

import assert from 'node:assert/strict';

// Configure isolated in-memory test mode BEFORE importing persistence providers
// (never touches any external or production database)
(process.env as any).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.POSTGRES_PRISMA_URL;

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err?.stack || err?.message || String(err)}`);
  }
}

async function main() {
  const [
    { mapSubmissionToListingInput, resolveBathroomCountProvenance, SubmissionMappingError },
    { PropertySubmissionRepository },
    { validateConditionalPropertyRules, validateSubmissionForSubmit },
    { resaleListingRepository },
    { rentalListingRepository },
    { resaleListingService },
    { rentalListingService },
    { furnishingRepository },
    { furnishingService },
    { amenityRepository },
    { locationRepository },
    { customerRepository },
    {
      resaleListings,
      rentalListings,
      resaleListingFurnishings,
      rentalListingFurnishings,
      propertySubmissions,
      propertySubmissionReviews,
      mediaAssets,
      amenities,
      furnishingItems,
      customers,
      locations: locationsTable,
    },
  ] = await Promise.all([
    import('../src/domain/propertySubmission/mapSubmissionToListingInput.ts'),
    import('../src/domain/propertySubmission/repository.ts'),
    import('../src/domain/propertySubmission/validation.ts'),
    import('../src/domain/projects/repositories/resaleRepository.ts'),
    import('../src/domain/projects/repositories/rentalRepository.ts'),
    import('../src/domain/projects/services/resaleService.ts'),
    import('../src/domain/projects/services/rentalService.ts'),
    import('../src/infrastructure/repositories/furnishingProvider.ts'),
    import('../src/domain/furnishings/services/furnishingService.ts'),
    import('../src/infrastructure/repositories/projectProvider.ts'),
    import('../src/infrastructure/repositories/locationProvider.ts'),
    import('../src/domain/customer/repositories/index.ts'),
    import('../src/db/schema.ts'),
  ]);

  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);

  async function seedTestPhotos(
    repo: InstanceType<typeof PropertySubmissionRepository>,
    submissionId: string,
    customerId: string
  ) {
    const photos = [];
    for (let i = 1; i <= 3; i++) {
      const mediaId = `med_${submissionId}_${i}`;
      const url = `/media/submission/${submissionId}/${mediaId}/public_wm.webp`;
      const asset = await repo.addSubmissionMediaWithAtomicCap(submissionId, customerId, {
        id: mediaId,
        filename: `photo-${i}.webp`,
        mimeType: 'image/webp',
        category: i === 1 ? 'Living Room' : i === 2 ? 'Master Bedroom' : 'Kitchen',
        width: 1200,
        height: 800,
        fileSizeBytes: 120_000,
        storageProvider: 'local',
        storageKey: `submissions/${submissionId}/${mediaId}/public_wm.webp`,
        url,
        originalUrl: url,
        watermarkApplied: true,
      });
      photos.push({
        id: asset.id,
        url: asset.url,
        mimeType: asset.mimeType,
        filename: asset.filename,
        category: asset.category,
        sortOrder: i - 1,
        isFeatured: i === 1,
      });
    }
    return photos;
  }

  async function submitDraft(
    repo: InstanceType<typeof PropertySubmissionRepository>,
    submissionId: string,
    customerId: string
  ) {
    const current = await repo.getById(submissionId, customerId);
    assert.ok(current, `Draft ${submissionId} must exist before submitForReview`);
    return await repo.submitForReview(submissionId, customerId, current.payload);
  }

  console.log('\n=== Great Homes V2 — Phase 1: Data Integrity & Submission Correctness ===\n');

  let locations = await locationRepository.findAll();
  if (locations.length === 0) {
    await locationRepository.create({
      name: 'New Town',
      slug: 'new-town-phase1-test',
      type: 'LOCALITY',
      city: 'Kolkata',
      isActive: true,
    } as any);
    locations = await locationRepository.findAll();
  }
  const sampleLocation = locations[0];
  assert.ok(sampleLocation, 'Expected at least one seeded location in memory repository');

  let allAmenities = await amenityRepository.findAll();
  if (allAmenities.length < 2) {
    await amenityRepository.create({
      name: '24x7 Power Backup',
      slug: 'power-backup',
      category: 'GENERAL',
      icon: 'zap',
    } as any);
    await amenityRepository.create({
      name: '24x7 Security & CCTV',
      slug: 'security-cctv',
      category: 'SECURITY',
      icon: 'shield-check',
    } as any);
    allAmenities = await amenityRepository.findAll();
  }
  assert.ok(allAmenities.length >= 2, 'Expected seeded amenities in memory repository');
  const sampleAmenitySlugs = allAmenities.slice(0, 2).map((a) => a.slug);

  const allFurnishingCatalogue = await furnishingRepository.listCatalogueItems({ activeOnly: true });
  assert.ok(allFurnishingCatalogue.length >= 3, 'Expected seeded furnishing catalogue items');
  const acItem =
    allFurnishingCatalogue.find((f) => f.slug.includes('air-conditioner') || f.slug.includes('ac')) ||
    allFurnishingCatalogue[0];
  const wardrobeItem =
    allFurnishingCatalogue.find((f) => f.slug.includes('wardrobe')) || allFurnishingCatalogue[1];
  const geyserItem =
    allFurnishingCatalogue.find((f) => f.slug.includes('geyser') || f.slug.includes('water-heater')) ||
    allFurnishingCatalogue[2];

  // =========================================================================
  // 1. RESALE PUBLICATION MAPPING & PERSISTENCE (7 STRUCTURAL FIELDS + HEADLINE)
  // =========================================================================
  await runTest(
    '1.1 Resale Owner publication persists all 7 structural fields + curated headline + public DTO',
    async () => {
      // Isolated in-memory repository per test
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_resale_1';
      const staffId = 'staff_phase1_admin';

      const draft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'INDEPENDENT_HOUSE',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: '42B Private Secret Lane, Near Water Tank',
            isCustomLocality: false,
            latitude: 22.572645,
            longitude: 88.363892,
          },
          details: {
            bedroomCount: 4,
            bathroomCount: 3,
            balconies: 2,
            coveredParking: 2,
            openParking: 1,
            propertyAgeYears: 6,
            totalFloors: 3,
            isCornerPlot: true,
            carpetArea: 1850,
            builtUpArea: 2100,
            superBuiltUpArea: 2350,
            plotArea: 2400,
            askingPrice: 18_500_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY',
            amenities: sampleAmenitySlugs,
            description: 'Well-maintained corner independent house with garden.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });

      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');

      // Staff curates public headline
      await repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        title: 'East-Facing Corner 4 BHK Independent House with Private Garden',
      });

      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');
      assert.equal(pub.submissionStatus, 'PUBLISHED');
      assert.ok(pub.listingId);

      // Verify raw persisted resale listing
      const listing = await resaleListingRepository.findById(pub.listingId);
      assert.ok(listing, 'Published resale listing must exist');
      assert.equal(listing.bathroomCount, 3);
      assert.equal(listing.balconyCount, 2);
      assert.equal(listing.coveredParking, 2);
      assert.equal(listing.openParking, 1);
      assert.equal(listing.propertyAgeYears, 6);
      assert.equal(listing.totalFloors, 3);
      assert.equal(listing.isCornerPlot, true);
      assert.equal(
        listing.headline,
        'East-Facing Corner 4 BHK Independent House with Private Garden'
      );
      assert.equal(listing.furnishing, 'SEMI_FURNISHED');
      assert.ok(
        !JSON.stringify(listing).includes('42B Private Secret Lane'),
        'Private street address must NEVER leak into published listing'
      );

      // Verify Public DTO readback
      const publicDto = await resaleListingService.getPublicListingBySlug(listing.slug);
      assert.ok(publicDto, 'Public resale DTO must resolve by slug');
      assert.equal(publicDto.bathroomCount, 3);
      assert.equal(publicDto.balconyCount, 2);
      assert.equal(publicDto.coveredParking, 2);
      assert.equal(publicDto.openParking, 1);
      assert.equal(publicDto.propertyAgeYears, 6);
      assert.equal(publicDto.totalFloors, 3);
      assert.equal(publicDto.isCornerPlot, true);
      assert.equal(
        publicDto.headline,
        'East-Facing Corner 4 BHK Independent House with Private Garden'
      );
    }
  );

  await runTest(
    '1.2 Resale preserves valid zero values (0 balconies, 0 parking, 0 age) and sets isCornerPlot=null on APARTMENT',
    async () => {
      // Isolated in-memory repository per test
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_zeros';
      const staffId = 'staff_phase1_admin';
      await repo.setMemoryCustomerAccountTypeForTesting(customerId, {
        accountType: 'LISTING_PARTNER',
        name: 'Phase 1 Test Partner',
      });
      await repo.setMemoryPartnerProfileForTesting(customerId, 'ACTIVE');

      const draft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'PARTNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Tower B, Flat 502, Private Address',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            balconies: 0,
            coveredParking: 0,
            openParking: 0,
            propertyAgeYears: 0,
            totalFloors: 14,
            isCornerPlot: false, // Ineligible on APARTMENT -> must coerce to null for Migration 0021 DB CHECK
            carpetArea: 860,
            askingPrice: 6_200_000,
            furnishing: 'UNFURNISHED',
            facing: 'NORTH',
            floorCategory: 'MID_FLOOR',
            possession: 'READY',
            description: 'Brand-new apartment with zero age and zero parking.',
          },
          consent: { partnerAttestationAccepted: true },
        },
      });

      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');

      // Staff sets curated headline via `headline` field directly
      await repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        headline: 'Brand-New North-Facing 2 BHK Apartment',
      });

      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const listing = await resaleListingRepository.findById(pub.listingId);
      assert.ok(listing);
      assert.equal(listing.bathroomCount, 2);
      assert.equal(listing.balconyCount, 0, '0 balconies must be preserved as 0, not null');
      assert.equal(listing.coveredParking, 0, '0 coveredParking must be preserved as 0, not null');
      assert.equal(listing.openParking, 0, '0 openParking must be preserved as 0, not null');
      assert.equal(listing.propertyAgeYears, 0, '0 propertyAgeYears must be preserved as 0, not null');
      assert.equal(listing.totalFloors, 14);
      assert.equal(
        listing.isCornerPlot,
        null,
        'isCornerPlot must be null on APARTMENT to satisfy DB CHECK constraint'
      );
      assert.equal(listing.headline, 'Brand-New North-Facing 2 BHK Apartment');
      assert.equal(listing.listingPartyType, 'LISTING_PARTNER');
    }
  );

  // =========================================================================
  // 2. RENTAL PUBLICATION MAPPING & PERSISTENCE
  // =========================================================================
  await runTest(
    '2.1 Rental publication persists all 7 structural fields + curated headline + rental terms + public DTO',
    async () => {
      // Isolated in-memory repository per test
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_rental_1';
      const staffId = 'staff_phase1_admin';

      const draft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 9C, Hidden Address Street',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 3,
            balconies: 2,
            coveredParking: 1,
            openParking: 0,
            propertyAgeYears: 4,
            totalFloors: 18,
            carpetArea: 1280,
            builtUpArea: 1490,
            monthlyRent: 42_000,
            securityDeposit: 126_000,
            maintenance: 3_500,
            furnishing: 'FULLY_FURNISHED',
            facing: 'SOUTH_EAST',
            floorCategory: 'HIGHER_FLOOR',
            possession: 'READY',
            availabilityDate: '2026-05-01',
            leaseDuration: '11 Months',
            noticePeriod: '2 Months',
            amenities: sampleAmenitySlugs,
            description: 'High-floor sunlit 3 BHK available for family tenants.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });

      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        title: 'High-Floor Fully Furnished 3 BHK Residence for Rent',
      });
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });

      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');
      assert.equal(pub.submissionStatus, 'PUBLISHED');

      const listing = await rentalListingRepository.findById(pub.listingId);
      assert.ok(listing, 'Published rental listing must exist');
      assert.equal(listing.bathroomCount, 3);
      assert.equal(listing.balconyCount, 2);
      assert.equal(listing.coveredParking, 1);
      assert.equal(listing.openParking, 0);
      assert.equal(listing.propertyAgeYears, 4);
      assert.equal(listing.totalFloors, 18);
      assert.equal(listing.isCornerPlot, null);
      assert.equal(listing.headline, 'High-Floor Fully Furnished 3 BHK Residence for Rent');
      assert.equal(listing.furnishing, 'FULLY_FURNISHED');
      assert.equal(listing.monthlyRent, 42_000);
      assert.equal(listing.securityDeposit, 126_000);
      assert.equal(listing.maintenance, 3_500);
      assert.equal(listing.leaseDuration, '11 Months');
      assert.equal(listing.noticePeriod, '2 Months');

      const publicDto = await rentalListingService.getPublicListingBySlug(listing.slug);
      assert.ok(publicDto);
      assert.equal(publicDto.bathroomCount, 3);
      assert.equal(publicDto.balconyCount, 2);
      assert.equal(publicDto.coveredParking, 1);
      assert.equal(publicDto.openParking, 0);
      assert.equal(publicDto.propertyAgeYears, 4);
      assert.equal(publicDto.totalFloors, 18);
      assert.equal(publicDto.headline, 'High-Floor Fully Furnished 3 BHK Residence for Rent');
    }
  );

  await runTest(
    '2.2 PLOT preserves tri-state isCornerPlot (true/false/null) while built-structure fields stay null, and minimal APARTMENT preserves omitted optional fields as null',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_nulls';
      const staffId = 'staff_phase1_admin';

      // A) PLOT with isCornerPlot: true
      const plotTrueDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'PLOT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Plot 19, Sector IV',
            isCustomLocality: false,
          },
          details: {
            plotArea: 3200,
            askingPrice: 9_600_000,
            facing: 'NORTH',
            possession: 'READY',
            isCornerPlot: true,
            description: 'Corner residential plot ready for construction.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photosTrue = await seedTestPhotos(repo, plotTrueDraft.id, customerId);
      await repo.updateDraft(plotTrueDraft.id, customerId, { photos: photosTrue });
      await submitDraft(repo, plotTrueDraft.id, customerId);
      await repo.startReview(plotTrueDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(plotTrueDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pubTrue = await repo.publishSubmission(plotTrueDraft.id, staffId, 'ADMIN');

      const plotTrueListing = await resaleListingRepository.findById(pubTrue.listingId);
      assert.ok(plotTrueListing);
      assert.equal(plotTrueListing.typology, 'OTHER');
      assert.equal(plotTrueListing.bathroomCount, null);
      assert.equal(plotTrueListing.balconyCount, null);
      assert.equal(plotTrueListing.coveredParking, null);
      assert.equal(plotTrueListing.openParking, null);
      assert.equal(plotTrueListing.propertyAgeYears, null);
      assert.equal(plotTrueListing.totalFloors, null);
      assert.equal(plotTrueListing.isCornerPlot, true, 'PLOT + OTHER must preserve isCornerPlot=true');
      assert.equal(plotTrueListing.headline, null);
      assert.equal(plotTrueListing.furnishing, null);

      // B) PLOT with isCornerPlot: false (explicit false must persist as false, NOT null)
      const plotFalseDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'PLOT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Plot 20, Sector IV',
            isCustomLocality: false,
          },
          details: {
            plotArea: 2800,
            askingPrice: 8_400_000,
            facing: 'EAST',
            possession: 'READY',
            isCornerPlot: false,
            description: 'Non-corner residential plot.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photosFalse = await seedTestPhotos(repo, plotFalseDraft.id, customerId);
      await repo.updateDraft(plotFalseDraft.id, customerId, { photos: photosFalse });
      await submitDraft(repo, plotFalseDraft.id, customerId);
      await repo.startReview(plotFalseDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(plotFalseDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pubFalse = await repo.publishSubmission(plotFalseDraft.id, staffId, 'ADMIN');

      const plotFalseListing = await resaleListingRepository.findById(pubFalse.listingId);
      assert.ok(plotFalseListing);
      assert.equal(plotFalseListing.isCornerPlot, false, 'PLOT + OTHER must preserve explicit isCornerPlot=false');

      // C) PLOT with isCornerPlot omitted -> persists as null
      const plotOmittedDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'PLOT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Plot 21, Sector IV',
            isCustomLocality: false,
          },
          details: {
            plotArea: 2500,
            askingPrice: 7_500_000,
            facing: 'SOUTH',
            possession: 'READY',
            description: 'Residential plot with unspecified corner status.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photosOmitted = await seedTestPhotos(repo, plotOmittedDraft.id, customerId);
      await repo.updateDraft(plotOmittedDraft.id, customerId, { photos: photosOmitted });
      await submitDraft(repo, plotOmittedDraft.id, customerId);
      await repo.startReview(plotOmittedDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(plotOmittedDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pubOmitted = await repo.publishSubmission(plotOmittedDraft.id, staffId, 'ADMIN');

      const plotOmittedListing = await resaleListingRepository.findById(pubOmitted.listingId);
      assert.ok(plotOmittedListing);
      assert.equal(plotOmittedListing.isCornerPlot, null, 'PLOT with omitted isCornerPlot must persist null');

      // D) Minimal APARTMENT with all optional structural specs omitted -> all stay null
      const minAptDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 1A, Minimal Residency',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            carpetArea: 840,
            askingPrice: 5_800_000,
            facing: 'NORTH',
            possession: 'READY',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photosApt = await seedTestPhotos(repo, minAptDraft.id, customerId);
      await repo.updateDraft(minAptDraft.id, customerId, { photos: photosApt });
      await submitDraft(repo, minAptDraft.id, customerId);
      await repo.startReview(minAptDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(minAptDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pubApt = await repo.publishSubmission(minAptDraft.id, staffId, 'ADMIN');

      const minAptListing = await resaleListingRepository.findById(pubApt.listingId);
      assert.ok(minAptListing);
      assert.equal(minAptListing.bathroomCount, null);
      assert.equal(minAptListing.balconyCount, null);
      assert.equal(minAptListing.coveredParking, null);
      assert.equal(minAptListing.openParking, null);
      assert.equal(minAptListing.propertyAgeYears, null);
      assert.equal(minAptListing.totalFloors, null);
      assert.equal(minAptListing.isCornerPlot, null);
      assert.equal(minAptListing.headline, null);
    }
  );

  // =========================================================================
  // 3. CUSTOMER RESUBMISSION DATA PRECEDENCE & CONFLICT VISIBILITY
  // =========================================================================
  await runTest(
    '3.1 Resubmission precedence: latest customer edits beat stale originalPayload & pre-resubmission curatedPayload while keeping non-conflicting staff curations and flagging conflicts',
    async () => {
      // Isolated in-memory repository per test
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_resub_1';
      const staffId = 'staff_phase1_reviewer';

      // v1: Initial customer submission
      const draft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 3A, Residency Road',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            balconies: 1,
            coveredParking: 1,
            openParking: 0,
            propertyAgeYears: 5,
            totalFloors: 10,
            carpetArea: 1000,
            askingPrice: 8_000_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            floorCategory: 'MID_FLOOR',
            possession: 'READY',
            description: 'Original v1 customer description.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });

      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');

      // Staff curates 3 fields: headline (non-conflicting), description (will conflict), askingPrice (will conflict)
      await repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        title: 'Curated Headline That Customer Does Not Touch',
        description: 'Staff curated v1 description.',
        details: {
          askingPrice: 8_200_000,
        },
      });

      // Staff requests changes
      await repo.requestChanges(draft.id, staffId, 'ADMIN', {
        submitterFeedback: 'Please confirm carpet area, balconies, asking price, and description.',
      });

      // Customer updates draft with v2 corrections:
      // - carpetArea: 1000 -> 1180 (non-conflicting customer fix)
      // - balconies: 1 -> 2 (non-conflicting customer fix)
      // - coveredParking: 1 -> 2 (non-conflicting customer fix)
      // - askingPrice: 8_000_000 -> 8_500_000 (CONFLICTS with staff curated 8_200_000!)
      // - description: changed to v2 (CONFLICTS with staff curated description!)
      await repo.updateDraft(draft.id, customerId, {
        details: {
          carpetArea: 1180,
          balconies: 2,
          coveredParking: 2,
          askingPrice: 8_500_000,
          description: 'Updated v2 customer description with balcony details.',
        },
      });

      // Customer resubmits
      await submitDraft(repo, draft.id, customerId);

      // Inspect staff detail view right after resubmission
      const detail = await repo.getSubmissionDetailForStaff(draft.id);

      // 1. originalPayload stays immutable v1
      assert.equal(detail.originalPayload.details.askingPrice, 8_000_000);
      assert.equal(detail.originalPayload.details.carpetArea, 1000);
      assert.equal(detail.originalPayload.details.balconies, 1);
      assert.equal(detail.originalPayload.details.description, 'Original v1 customer description.');

      // 2. effectivePayload has latest customer values (never overwritten by stale v1 or stale curatedPayload)
      assert.equal(detail.effectivePayload.details.askingPrice, 8_500_000);
      assert.equal(detail.effectivePayload.details.carpetArea, 1180);
      assert.equal(detail.effectivePayload.details.balconies, 2);
      assert.equal(detail.effectivePayload.details.coveredParking, 2);
      assert.equal(
        detail.effectivePayload.details.description,
        'Updated v2 customer description with balcony details.'
      );

      // 3. Non-conflicting staff curation (headline/title) remains intact!
      assert.equal(
        detail.effectivePayload.details.title,
        'Curated Headline That Customer Does Not Touch'
      );

      // 4. Conflicts are explicitly visible to staff
      assert.equal(detail.curationConflicts.length, 2);
      const priceConflict = detail.curationConflicts.find(
        (c: any) => c.field === 'details.askingPrice'
      );
      const descConflict = detail.curationConflicts.find(
        (c: any) => c.field === 'details.description'
      );
      assert.ok(priceConflict, 'Expected conflict on details.askingPrice');
      assert.equal(priceConflict.originalValue, 8_000_000);
      assert.equal(priceConflict.previousCuratedValue, 8_200_000);
      assert.equal(priceConflict.latestCustomerValue, 8_500_000);
      assert.equal(priceConflict.resolvedValue, 8_500_000);
      assert.equal(priceConflict.resolution, 'LATEST_CUSTOMER_PRIORITY');

      assert.ok(descConflict, 'Expected conflict on details.description');
      assert.equal(descConflict.previousCuratedValue, 'Staff curated v1 description.');
      assert.equal(
        descConflict.latestCustomerValue,
        'Updated v2 customer description with balcony details.'
      );

      // 5. Admin review history & version snapshots are preserved
      const resubRev = detail.reviews.find((r: any) => r.eventType === 'RESUBMITTED');
      const editRev = detail.reviews.find((r: any) => r.eventType === 'EDIT_CURATED');
      assert.ok(resubRev, 'RESUBMITTED review event must exist');
      assert.ok(editRev, 'Prior EDIT_CURATED review event must remain preserved');
      assert.equal(
        (resubRev.metadata as any)?.previousSubmittedPayload?.details?.carpetArea,
        1000
      );
      assert.equal((resubRev.metadata as any)?.resubmittedPayload?.details?.carpetArea, 1180);

      // 6. Staff queue shows updated price label & curated headline
      const queue = await repo.listSubmissionsForStaff({ status: 'SUBMITTED' });
      const qItem = queue.items.find((i) => i.id === draft.id);
      assert.ok(qItem);
      assert.equal(qItem.title, 'Curated Headline That Customer Does Not Touch');
      assert.ok(qItem.priceLabel?.includes('85'), `Expected ₹85 L label, got ${qItem.priceLabel}`);

      // 7. Staff reviews conflict and re-curates ONLY description after resubmission
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.editCuratedData(draft.id, staffId, 'ADMIN', {
        description: 'Final reviewed description combining v2 balcony details.',
      });

      const detailAfterReCurate = await repo.getSubmissionDetailForStaff(draft.id);
      // Re-curating description resolves description conflict, keeps askingPrice conflict visible,
      // and NEVER reverts customer's carpetArea=1180, balconies=2, coveredParking=2, askingPrice=8_500_000!
      assert.equal(detailAfterReCurate.effectivePayload.details.carpetArea, 1180);
      assert.equal(detailAfterReCurate.effectivePayload.details.balconies, 2);
      assert.equal(detailAfterReCurate.effectivePayload.details.coveredParking, 2);
      assert.equal(detailAfterReCurate.effectivePayload.details.askingPrice, 8_500_000);
      assert.equal(
        detailAfterReCurate.effectivePayload.details.description,
        'Final reviewed description combining v2 balcony details.'
      );
      assert.equal(
        detailAfterReCurate.effectivePayload.details.title,
        'Curated Headline That Customer Does Not Touch'
      );
      assert.equal(detailAfterReCurate.curationConflicts.length, 1);
      assert.equal(detailAfterReCurate.curationConflicts[0].field, 'details.askingPrice');

      // 8. Approve & publish -> live listing receives exact latest reviewed values
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');
      const live = await resaleListingRepository.findById(pub.listingId);
      assert.ok(live);
      assert.equal(live.carpetArea, 1180);
      assert.equal(live.balconyCount, 2);
      assert.equal(live.coveredParking, 2);
      assert.equal(live.askingPrice, 8_500_000);
      assert.equal(live.headline, 'Curated Headline That Customer Does Not Touch');
      assert.equal(live.description, 'Final reviewed description combining v2 balcony details.');
    }
  );

  await runTest(
    '3.2 Direct mapSubmissionToListingInput enforces latest customer precedence even against unreconciled stale curatedPayload',
    async () => {
      const originalV1 = {
        listingType: 'RESALE',
        listingSource: 'OWNER',
        propertyType: 'APARTMENT',
        location: {
          city: 'Kolkata',
          locality: sampleLocation.name,
          locationId: sampleLocation.id,
          address: 'Private Addr',
        },
        details: {
          bedroomCount: 2,
          bathroomCount: 2,
          balconies: 1,
          carpetArea: 900,
          askingPrice: 5_000_000,
          furnishing: 'UNFURNISHED',
          facing: 'NORTH',
          possession: 'READY',
          description: 'v1 text',
        },
      };

      // Stale full-copy curatedPayload created on v1 where staff only added headline & tweaked askingPrice
      const staleCuratedV1 = {
        ...originalV1,
        details: {
          ...originalV1.details,
          title: 'Staff Curated Headline',
          askingPrice: 5_200_000,
        },
      };

      // Customer v2 resubmitted payload updated carpetArea, balconies, and askingPrice
      const latestCustomerV2 = {
        ...originalV1,
        details: {
          ...originalV1.details,
          carpetArea: 1050,
          balconies: 3,
          askingPrice: 5_500_000,
        },
      };

      const mapped = await mapSubmissionToListingInput({
        submission: {
          id: 'sub_direct_precedence',
          listingType: 'RESALE',
          listingSource: 'OWNER',
          payload: latestCustomerV2,
          originalPayload: originalV1,
          curatedPayload: staleCuratedV1,
        },
        availableAmenities: allAmenities.map((a) => ({
          id: a.id,
          name: a.name,
          slug: a.slug,
          category: a.category,
        })),
        findProjectById: async () => null,
        findLocationById: async (id) =>
          id === sampleLocation.id
            ? {
                id: sampleLocation.id,
                name: sampleLocation.name,
                slug: sampleLocation.slug,
                type: sampleLocation.type,
              }
            : null,
      });

      assert.equal(mapped.carpetArea, 1050, 'Customer v2 carpetArea must win over stale curatedPayload');
      assert.equal(mapped.balconyCount, 3, 'Customer v2 balconyCount must win over stale curatedPayload');
      assert.equal(mapped.askingPrice, 5_500_000, 'Customer v2 askingPrice must win over stale curatedPayload');
      assert.equal(mapped.headline, 'Staff Curated Headline', 'Non-conflicting staff headline preserved');
      assert.equal(mapped.curationConflicts.length, 1);
      assert.equal(mapped.curationConflicts[0].field, 'details.askingPrice');
    }
  );

  await runTest(
    '3.3 Bathroom provenance resets to CUSTOMER_SUBMITTED when customer overrides previously staff-curated bathroomCount on resubmission',
    async () => {
      const t1 = new Date('2026-01-01T10:00:00Z');
      const t2 = new Date('2026-01-02T10:00:00Z');
      const prov = resolveBathroomCountProvenance(
        { details: { bathroomCount: 3 } },
        { details: { bathroomCount: 12 } },
        [
          {
            eventType: 'EDIT_CURATED',
            staffUserId: 'staff_1',
            createdAt: t1,
            metadata: {
              staffRole: 'ADMIN',
              fieldChanges: [{ field: 'details.bathroomCount', before: 3, after: 12 }],
            },
          },
          {
            eventType: 'RESUBMITTED',
            createdAt: t2,
            metadata: {
              customerChangedSincePrevious: [
                { field: 'details.bathroomCount', before: 3, after: 12 },
              ],
            },
          },
        ]
      );
      assert.equal(prov, 'CUSTOMER_SUBMITTED');
    }
  );

  // =========================================================================
  // 4. FURNISHING DATA INTEGRITY (STATUS + ITEM-LEVEL + ADMIN COMPATIBILITY)
  // =========================================================================
  await runTest(
    '4.1 Furnishing status and optional item-level furnishings are preserved on Resale & Rental publish without fabricating items',
    async () => {
      // Isolated in-memory repository per test
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_phase1_furn_1';
      const staffId = 'staff_phase1_admin';

      // A) Rental with item-level furnishings
      const rentalDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 7D, Park View',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            balconies: 1,
            carpetArea: 950,
            monthlyRent: 28_000,
            furnishing: 'FULLY_FURNISHED',
            facing: 'WEST',
            possession: 'READY',
            furnishings: [
              {
                slug: acItem.slug,
                quantity: 2,
                brand: 'Daikin',
                condition: 'GOOD',
                specification: '1.5 Ton Split Inverter',
              },
              {
                furnishingItemId: wardrobeItem.id,
                quantity: 2,
                condition: 'NEW',
              },
            ],
            description: 'Fully furnished rental with Daikin ACs and modular wardrobes.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });

      const rentalPhotos = await seedTestPhotos(repo, rentalDraft.id, customerId);
      await repo.updateDraft(rentalDraft.id, customerId, { photos: rentalPhotos });
      await submitDraft(repo, rentalDraft.id, customerId);
      await repo.startReview(rentalDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(rentalDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const rentalPub = await repo.publishSubmission(rentalDraft.id, staffId, 'ADMIN');

      const rentalFurnishings = await furnishingRepository.findByListingId(
        'RENTAL',
        rentalPub.listingId
      );
      assert.equal(rentalFurnishings.length, 2, 'Both furnishing items must persist on rental listing');
      const persistedAc = rentalFurnishings.find((f) => f.furnishingItemId === acItem.id);
      const persistedWardrobe = rentalFurnishings.find(
        (f) => f.furnishingItemId === wardrobeItem.id
      );
      assert.ok(persistedAc);
      assert.equal(persistedAc.quantity, 2);
      assert.equal(persistedAc.brand, 'Daikin');
      assert.equal(persistedAc.condition, 'GOOD');
      assert.equal(persistedAc.specification, '1.5 Ton Split Inverter');
      assert.ok(persistedWardrobe);
      assert.equal(persistedWardrobe.quantity, 2);
      assert.equal(persistedWardrobe.condition, 'NEW');

      // Admin furnishing management still works seamlessly on published listing
      await furnishingService.addListingFurnishing(
        'RENTAL',
        rentalPub.listingId,
        { furnishingItemId: geyserItem.id, quantity: 2, condition: 'GOOD' },
        { id: staffId, role: 'ADMIN' }
      );
      const afterAdminAdd = await furnishingRepository.findByListingId(
        'RENTAL',
        rentalPub.listingId
      );
      assert.equal(afterAdminAdd.length, 3);

      // B) Resale with item-level furnishings (Listing Partner channel)
      const partnerId = 'cust_phase1_furn_partner';
      await repo.setMemoryCustomerAccountTypeForTesting(partnerId, {
        accountType: 'LISTING_PARTNER',
        name: 'Phase 1 Furnishing Partner',
      });
      await repo.setMemoryPartnerProfileForTesting(partnerId, 'ACTIVE');

      const resaleDraft = await repo.createDraft({
        submitterCustomerId: partnerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'PARTNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 11A, Lake Gardens',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1200,
            askingPrice: 9_800_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY',
            furnishings: [{ name: wardrobeItem.name, quantity: 3, condition: 'GOOD' }],
            description: 'Semi-furnished resale with built-in wardrobes.',
          },
          consent: { partnerAttestationAccepted: true },
        },
      });
      const resalePhotos = await seedTestPhotos(repo, resaleDraft.id, partnerId);
      await repo.updateDraft(resaleDraft.id, partnerId, { photos: resalePhotos });
      await submitDraft(repo, resaleDraft.id, partnerId);
      await repo.startReview(resaleDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(resaleDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const resalePub = await repo.publishSubmission(resaleDraft.id, staffId, 'ADMIN');

      const resaleFurnishings = await furnishingRepository.findByListingId(
        'RESALE',
        resalePub.listingId
      );
      assert.equal(resaleFurnishings.length, 1);
      assert.equal(resaleFurnishings[0].furnishingItemId, wardrobeItem.id);
      assert.equal(resaleFurnishings[0].quantity, 3);

      // C) Omitted furnishing items -> zero fabricated items
      const minimalDraft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 2B, Salt Lake',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            carpetArea: 850,
            monthlyRent: 22_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'NORTH',
            possession: 'READY',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const minPhotos = await seedTestPhotos(repo, minimalDraft.id, customerId);
      await repo.updateDraft(minimalDraft.id, customerId, { photos: minPhotos });
      await submitDraft(repo, minimalDraft.id, customerId);
      await repo.startReview(minimalDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(minimalDraft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const minPub = await repo.publishSubmission(minimalDraft.id, staffId, 'ADMIN');

      const minFurnishings = await furnishingRepository.findByListingId('RENTAL', minPub.listingId);
      assert.equal(minFurnishings.length, 0, 'Must NEVER fabricate furnishing items when omitted');
    }
  );

  await runTest(
    '4.2 Unresolved furnishing references and PLOT furnishing items fail explicitly (zero silent drops)',
    async () => {
      // PLOT conditional validation rejects details.furnishings
      const cond = validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'PLOT',
        details: {
          plotArea: 2000,
          askingPrice: 5_000_000,
          furnishings: [{ slug: acItem.slug, quantity: 1 }],
        },
      });
      assert.equal(cond.valid, false);
      assert.ok(cond.fieldErrors['details.furnishings']);

      // Unresolved furnishing slug fails explicitly with UNRESOLVED_FURNISHING_REFERENCES
      await assert.rejects(
        async () => {
          await mapSubmissionToListingInput({
            submission: {
              id: 'sub_bad_furn',
              listingType: 'RENTAL',
              listingSource: 'OWNER',
              payload: {
                listingType: 'RENTAL',
                listingSource: 'OWNER',
                propertyType: 'APARTMENT',
                location: {
                  city: 'Kolkata',
                  locality: sampleLocation.name,
                  locationId: sampleLocation.id,
                  address: 'Private',
                },
                details: {
                  bedroomCount: 2,
                  carpetArea: 900,
                  monthlyRent: 25_000,
                  furnishing: 'SEMI_FURNISHED',
                  furnishings: [{ slug: 'nonexistent-gold-chandelier', quantity: 1 }],
                },
              },
            },
            availableAmenities: [],
            availableFurnishingItems: allFurnishingCatalogue,
            findProjectById: async () => null,
            findLocationById: async (id) =>
              id === sampleLocation.id
                ? {
                    id: sampleLocation.id,
                    name: sampleLocation.name,
                    slug: sampleLocation.slug,
                    type: sampleLocation.type,
                  }
                : null,
          });
        },
        (err: any) =>
          err instanceof SubmissionMappingError && err.code === 'UNRESOLVED_FURNISHING_REFERENCES'
      );
    }
  );

  // =========================================================================
  // 5. POSTGRESQL vs IN-MEMORY REPOSITORY PARITY HARNESS
  // =========================================================================
  await runTest(
    '5.1 PostgreSQL transactional publish & resubmission paths mirror In-Memory mapping, 8 Migration 0021 columns, furnishing inserts, and conflict metadata',
    async () => {
      // Build a faithful transactional PG mock matching Drizzle query builders used by PropertySubmissionRepository
      const capturedInserts: Array<{ table: unknown; values: any }> = [];
      const capturedUpdates: Array<{ table: unknown; values: any }> = [];

      const subId = 'sub_pg_parity_1';
      const customerId = 'cust_pg_parity_1';
      const staffId = 'staff_pg_parity_admin';
      const now = new Date();

      if (!(await customerRepository.findById(customerId))) {
        await customerRepository.create({
          id: customerId,
          name: 'PG Owner',
          phone: '9830011122',
          email: 'pg@test.in',
          accountType: 'OWNER',
          isVerified: true,
        } as any);
      }

      const originalPayload = {
        listingType: 'RESALE',
        listingSource: 'OWNER',
        propertyType: 'INDEPENDENT_HOUSE',
        location: {
          city: 'Kolkata',
          locality: sampleLocation.name,
          locationId: sampleLocation.id,
          address: 'Private PG Street',
          isCustomLocality: false,
          latitude: 22.58,
          longitude: 88.41,
        },
        details: {
          bedroomCount: 3,
          bathroomCount: 3,
          balconies: 2,
          coveredParking: 1,
          openParking: 1,
          propertyAgeYears: 8,
          totalFloors: 2,
          isCornerPlot: true,
          carpetArea: 1600,
          askingPrice: 14_000_000,
          furnishing: 'SEMI_FURNISHED',
          facing: 'EAST',
          possession: 'READY',
          furnishings: [{ slug: acItem.slug, quantity: 3, brand: 'Voltas', condition: 'GOOD' }],
          description: 'PG v1 description.',
        },
        photos: [
          { id: 'm1', url: '/media/submission/sub_pg_parity_1/m1/public_wm.webp', mimeType: 'image/webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
          { id: 'm2', url: '/media/submission/sub_pg_parity_1/m2/public_wm.webp', mimeType: 'image/webp', category: 'Master Bedroom', sortOrder: 1, isFeatured: false },
          { id: 'm3', url: '/media/submission/sub_pg_parity_1/m3/public_wm.webp', mimeType: 'image/webp', category: 'Kitchen', sortOrder: 2, isFeatured: false },
        ],
        consent: { ownerDeclarationAccepted: true },
      };

      const curatedV1 = {
        ...originalPayload,
        details: {
          ...originalPayload.details,
          title: 'PG Curated Corner Villa Residence',
          askingPrice: 14_200_000,
        },
      };

      const resubmittedV2 = {
        ...originalPayload,
        details: {
          ...originalPayload.details,
          carpetArea: 1750,
          askingPrice: 14_500_000,
        },
      };

      const submissionRow: Record<string, any> = {
        id: subId,
        submitterCustomerId: customerId,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        submissionStatus: 'CHANGES_REQUESTED',
        resaleListingId: null,
        rentalListingId: null,
        assignedReviewerId: staffId,
        payload: resubmittedV2,
        originalPayload,
        curatedPayload: curatedV1,
        reviewChecklist: { contactConfirmed: true },
        contactConfirmed: true,
        version: 3,
        submittedAt: now,
        reviewedAt: now,
        approvedAt: null,
        publishedAt: null,
        publishedByStaffId: null,
        deactivatedAt: null,
        deactivatedByStaffId: null,
        overrideReason: null,
        overrideByStaffId: null,
        overrideAt: null,
        withdrawnAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const reviewRows: any[] = [
        {
          id: 'rev_pg_edit_1',
          submissionId: subId,
          staffUserId: staffId,
          eventType: 'EDIT_CURATED',
          previousStatus: 'UNDER_REVIEW',
          newStatus: 'UNDER_REVIEW',
          metadata: {
            before: originalPayload,
            after: curatedV1,
            staffRole: 'ADMIN',
            fieldChanges: [
              { field: 'details.title', before: null, after: 'PG Curated Corner Villa Residence' },
              { field: 'details.askingPrice', before: 14_000_000, after: 14_200_000 },
            ],
          },
          createdAt: new Date(now.getTime() - 60_000),
        },
      ];

      const mediaRows = originalPayload.photos.map((p, idx) => ({
        id: p.id,
        entityType: 'SUBMISSION',
        entityId: subId,
        customerId,
        filename: `p${idx + 1}.jpg`,
        mimeType: 'image/jpeg',
        category: p.category,
        width: 1200,
        height: 800,
        fileSizeBytes: 100_000,
        storageProvider: 'local',
        storageKey: `submissions/${subId}/p${idx + 1}.jpg`,
        url: p.url,
        originalUrl: p.url,
        thumbnailUrl: null,
        webpUrl: null,
        avifUrl: null,
        watermarkedUrl: null,
        watermarkApplied: false,
        altText: null,
        caption: null,
        sortOrder: idx,
        isFeatured: idx === 0,
        processingStatus: 'READY',
        variants: null,
        createdAt: now,
        updatedAt: now,
      }));

      const makeChain = (rowsToReturn: any[]) => {
        const chain: any = {
          where: () => chain,
          orderBy: () => chain,
          limit: () => Promise.resolve(rowsToReturn),
          then: (resolve: any, reject: any) => Promise.resolve(rowsToReturn).then(resolve, reject),
        };
        return chain;
      };

      const mockTx: any = {
        execute: async () => ({
          rows: [
            { table_name: 'property_submissions', column_name: 'version' },
            { table_name: 'property_submission_reviews', column_name: 'metadata' },
            { table_name: 'property_submission_duplicate_flags', column_name: 'id' },
            { table_name: 'property_submission_change_requests', column_name: 'id' },
            { table_name: 'resale_listings', column_name: 'custom_locality_display' },
            { table_name: 'resale_listings', column_name: 'typology' },
            { table_name: 'resale_listings', column_name: 'bathroom_count' },
            { table_name: 'rental_listings', column_name: 'headline' },
            { table_name: 'furnishing_items', column_name: 'id' },
            { table_name: 'resale_listing_furnishings', column_name: 'id' },
            { table_name: 'rental_listing_furnishings', column_name: 'id' },
            { table_name: 'media_assets', column_name: 'customer_id' },
            { table_name: 'partner_attestations', column_name: 'id' },
          ],
        }),
        select: (_projection?: any) => ({
          from: (table: any) => {
            if (table === propertySubmissions) return makeChain([submissionRow]);
            if (table === propertySubmissionReviews) return makeChain([...reviewRows]);
            if (table === resaleListings || table === rentalListings) return makeChain([]);
            if (table === mediaAssets) return makeChain(mediaRows);
            if (table === amenities) return makeChain([]);
            if (table === furnishingItems) return makeChain(allFurnishingCatalogue);
            if (table === customers) {
              return makeChain([
                {
                  id: customerId,
                  name: 'PG Owner',
                  fullName: 'PG Owner',
                  phone: '9830011122',
                  email: 'pg@test.in',
                  accountType: 'OWNER',
                  status: 'ACTIVE',
                },
              ]);
            }
            if (table === locationsTable) {
              return makeChain([
                {
                  id: sampleLocation.id,
                  name: sampleLocation.name,
                  slug: sampleLocation.slug,
                  type: sampleLocation.type,
                },
              ]);
            }
            return makeChain([]);
          },
        }),
        insert: (table: any) => ({
          values: (vals: any) => {
            capturedInserts.push({ table, values: vals });
            if (table === propertySubmissionReviews) {
              reviewRows.push(vals);
            }
            const res = Array.isArray(vals) ? vals : [vals];
            return {
              returning: async () => res,
              then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject),
            };
          },
        }),
        update: (table: any) => ({
          set: (patch: any) => ({
            where: () => {
              capturedUpdates.push({ table, values: patch });
              if (table === propertySubmissions) {
                Object.assign(submissionRow, patch);
              }
              return {
                returning: async () => [submissionRow],
                then: (resolve: any, reject: any) =>
                  Promise.resolve([submissionRow]).then(resolve, reject),
              };
            },
          }),
        }),
      };

      const mockPgDb: any = {
        ...mockTx,
        transaction: async (fn: (tx: any) => Promise<any>) => fn(mockTx),
      };

      const pgRepo = new PropertySubmissionRepository();
      // Inject mocked PostgreSQL backend cleanly without touching any real database
      (pgRepo as any).resolvePersistenceBackend = () => ({ mode: 'postgres', db: mockPgDb });

      // Step 1: Execute PG resubmission from CHANGES_REQUESTED -> SUBMITTED
      await pgRepo.submitForReview(subId, customerId, resubmittedV2);

      // Verify PG resubmission reconciled curatedPayload & recorded conflict metadata
      assert.equal(submissionRow.submissionStatus, 'SUBMITTED');
      assert.equal(submissionRow.originalPayload.details.carpetArea, 1600, 'PG originalPayload stays immutable');
      assert.equal(submissionRow.curatedPayload.details.carpetArea, 1750, 'PG reconciled curatedPayload reflects v2 carpetArea');
      assert.equal(submissionRow.curatedPayload.details.askingPrice, 14_500_000, 'PG reconciled curatedPayload reflects v2 askingPrice');
      assert.equal(
        submissionRow.curatedPayload.details.title,
        'PG Curated Corner Villa Residence',
        'PG reconciled curatedPayload retains non-conflicting staff headline'
      );

      const pgResubRev = reviewRows.find((r) => r.eventType === 'RESUBMITTED');
      assert.ok(pgResubRev, 'PG RESUBMITTED review event must be recorded');
      assert.equal(pgResubRev.metadata.curationConflicts.length, 1);
      assert.equal(pgResubRev.metadata.curationConflicts[0].field, 'details.askingPrice');

      // Step 2: Move to APPROVED and execute PG transactional publish
      submissionRow.submissionStatus = 'APPROVED';
      const pgPub = await pgRepo.publishSubmission(subId, staffId, 'ADMIN');
      assert.equal(pgPub.submissionStatus, 'PUBLISHED');

      // Verify PG inserted ALL 8 Migration 0021 columns + geometry on resale_listings
      const resaleInsert = capturedInserts.find((i) => i.table === resaleListings);
      assert.ok(resaleInsert, 'PG publish must insert into resale_listings');
      assert.equal(resaleInsert.values.bathroomCount, 3);
      assert.equal(resaleInsert.values.balconyCount, 2);
      assert.equal(resaleInsert.values.coveredParking, 1);
      assert.equal(resaleInsert.values.openParking, 1);
      assert.equal(resaleInsert.values.propertyAgeYears, 8);
      assert.equal(resaleInsert.values.totalFloors, 2);
      assert.equal(resaleInsert.values.isCornerPlot, true);
      assert.equal(resaleInsert.values.headline, 'PG Curated Corner Villa Residence');
      assert.equal(resaleInsert.values.carpetArea, '1750.00');
      assert.equal(resaleInsert.values.askingPrice, '14500000.00');
      assert.equal(resaleInsert.values.furnishing, 'SEMI_FURNISHED');
      assert.ok(resaleInsert.values.geometry, 'PG publish must persist coarsened geometry');

      // Verify PG inserted item-level furnishings into resale_listing_furnishings
      const furnInsert = capturedInserts.find((i) => i.table === resaleListingFurnishings);
      assert.ok(furnInsert, 'PG publish must insert item-level furnishings into resale_listing_furnishings');
      assert.equal(furnInsert.values.length, 1);
      assert.equal(furnInsert.values[0].furnishingItemId, acItem.id);
      assert.equal(furnInsert.values[0].quantity, '3.00');
      assert.equal(furnInsert.values[0].brand, 'Voltas');
      assert.equal(furnInsert.values[0].condition, 'GOOD');
    }
  );

  await runTest(
    '5.2 PostgreSQL transactional RENTAL publish inserts all 8 Migration 0021 columns + rental_listing_furnishings',
    async () => {
      const capturedInserts: Array<{ table: unknown; values: any }> = [];
      const subId = 'sub_pg_rental_1';
      const customerId = 'cust_pg_parity_1';
      const staffId = 'staff_pg_parity_admin';
      const now = new Date();

      const rentalPayload = {
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        propertyType: 'APARTMENT',
        location: {
          city: 'Kolkata',
          locality: sampleLocation.name,
          locationId: sampleLocation.id,
          address: 'Private Rental Flat',
          isCustomLocality: false,
          latitude: 22.59,
          longitude: 88.42,
        },
        details: {
          bedroomCount: 2,
          bathroomCount: 2,
          balconies: 1,
          coveredParking: 1,
          openParking: 0,
          propertyAgeYears: 3,
          totalFloors: 12,
          carpetArea: 920,
          monthlyRent: 32_000,
          securityDeposit: 64_000,
          maintenance: 2_500,
          furnishing: 'FULLY_FURNISHED',
          facing: 'NORTH',
          floorCategory: 'MID_FLOOR',
          possession: 'READY',
          furnishings: [
            { slug: acItem.slug, quantity: 2, brand: 'LG', condition: 'NEW' },
            { furnishingItemId: wardrobeItem.id, quantity: 2, condition: 'GOOD' },
          ],
          description: 'PG Rental description.',
        },
        photos: [
          { id: 'rm1', url: '/media/submission/sub_pg_rental_1/rm1/public_wm.webp', mimeType: 'image/webp', filename: 'rm1.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
          { id: 'rm2', url: '/media/submission/sub_pg_rental_1/rm2/public_wm.webp', mimeType: 'image/webp', filename: 'rm2.webp', category: 'Master Bedroom', sortOrder: 1, isFeatured: false },
          { id: 'rm3', url: '/media/submission/sub_pg_rental_1/rm3/public_wm.webp', mimeType: 'image/webp', filename: 'rm3.webp', category: 'Kitchen', sortOrder: 2, isFeatured: false },
        ],
        consent: { ownerDeclarationAccepted: true },
      };

      const curatedRental = {
        ...rentalPayload,
        details: {
          ...rentalPayload.details,
          headline: 'PG Curated Fully Furnished 2 BHK Rental',
        },
      };

      const submissionRow: Record<string, any> = {
        id: subId,
        submitterCustomerId: customerId,
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        submissionStatus: 'APPROVED',
        resaleListingId: null,
        rentalListingId: null,
        assignedReviewerId: staffId,
        payload: rentalPayload,
        originalPayload: rentalPayload,
        curatedPayload: curatedRental,
        reviewChecklist: { contactConfirmed: true },
        contactConfirmed: true,
        version: 2,
        submittedAt: now,
        reviewedAt: now,
        approvedAt: now,
        publishedAt: null,
        publishedByStaffId: null,
        deactivatedAt: null,
        deactivatedByStaffId: null,
        overrideReason: null,
        overrideByStaffId: null,
        overrideAt: null,
        withdrawnAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const mediaRows = rentalPayload.photos.map((p, idx) => ({
        id: p.id,
        entityType: 'SUBMISSION',
        entityId: subId,
        customerId,
        filename: p.filename,
        mimeType: p.mimeType,
        category: p.category,
        width: 1200,
        height: 800,
        fileSizeBytes: 90_000,
        storageProvider: 'local',
        storageKey: `submissions/${subId}/${p.filename}`,
        url: p.url,
        originalUrl: p.url,
        thumbnailUrl: null,
        webpUrl: null,
        avifUrl: null,
        watermarkedUrl: null,
        watermarkApplied: true,
        altText: null,
        caption: null,
        sortOrder: idx,
        isFeatured: idx === 0,
        processingStatus: 'READY',
        variants: null,
        createdAt: now,
        updatedAt: now,
      }));

      const makeChain = (rowsToReturn: any[]) => {
        const chain: any = {
          where: () => chain,
          orderBy: () => chain,
          limit: () => Promise.resolve(rowsToReturn),
          then: (resolve: any, reject: any) => Promise.resolve(rowsToReturn).then(resolve, reject),
        };
        return chain;
      };

      const mockTx: any = {
        execute: async () => ({
          rows: [
            { table_name: 'property_submissions', column_name: 'version' },
            { table_name: 'property_submission_reviews', column_name: 'metadata' },
            { table_name: 'property_submission_duplicate_flags', column_name: 'id' },
            { table_name: 'property_submission_change_requests', column_name: 'id' },
            { table_name: 'resale_listings', column_name: 'custom_locality_display' },
            { table_name: 'resale_listings', column_name: 'typology' },
            { table_name: 'resale_listings', column_name: 'bathroom_count' },
            { table_name: 'rental_listings', column_name: 'headline' },
            { table_name: 'furnishing_items', column_name: 'id' },
            { table_name: 'resale_listing_furnishings', column_name: 'id' },
            { table_name: 'rental_listing_furnishings', column_name: 'id' },
            { table_name: 'media_assets', column_name: 'customer_id' },
            { table_name: 'partner_attestations', column_name: 'id' },
          ],
        }),
        select: () => ({
          from: (table: any) => {
            if (table === propertySubmissions) return makeChain([submissionRow]);
            if (table === propertySubmissionReviews) return makeChain([]);
            if (table === resaleListings || table === rentalListings) return makeChain([]);
            if (table === mediaAssets) return makeChain(mediaRows);
            if (table === amenities) return makeChain([]);
            if (table === furnishingItems) return makeChain(allFurnishingCatalogue);
            if (table === locationsTable) {
              return makeChain([
                {
                  id: sampleLocation.id,
                  name: sampleLocation.name,
                  slug: sampleLocation.slug,
                  type: sampleLocation.type,
                },
              ]);
            }
            return makeChain([]);
          },
        }),
        insert: (table: any) => ({
          values: (vals: any) => {
            capturedInserts.push({ table, values: vals });
            const res = Array.isArray(vals) ? vals : [vals];
            return {
              returning: async () => res,
              then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject),
            };
          },
        }),
        update: (table: any) => ({
          set: (patch: any) => ({
            where: () => {
              if (table === propertySubmissions) Object.assign(submissionRow, patch);
              return {
                returning: async () => [submissionRow],
                then: (resolve: any, reject: any) =>
                  Promise.resolve([submissionRow]).then(resolve, reject),
              };
            },
          }),
        }),
      };

      const mockPgDb: any = {
        ...mockTx,
        transaction: async (fn: (tx: any) => Promise<any>) => fn(mockTx),
      };

      const pgRepo = new PropertySubmissionRepository();
      (pgRepo as any).resolvePersistenceBackend = () => ({ mode: 'postgres', db: mockPgDb });

      const pgPub = await pgRepo.publishSubmission(subId, staffId, 'ADMIN');
      assert.equal(pgPub.submissionStatus, 'PUBLISHED');

      const rentalInsert = capturedInserts.find((i) => i.table === rentalListings);
      assert.ok(rentalInsert, 'PG publish must insert into rental_listings');
      assert.equal(rentalInsert.values.bathroomCount, 2);
      assert.equal(rentalInsert.values.balconyCount, 1);
      assert.equal(rentalInsert.values.coveredParking, 1);
      assert.equal(rentalInsert.values.openParking, 0);
      assert.equal(rentalInsert.values.propertyAgeYears, 3);
      assert.equal(rentalInsert.values.totalFloors, 12);
      assert.equal(rentalInsert.values.isCornerPlot, null);
      assert.equal(rentalInsert.values.headline, 'PG Curated Fully Furnished 2 BHK Rental');
      assert.equal(rentalInsert.values.monthlyRent, '32000.00');
      assert.equal(rentalInsert.values.furnishing, 'FULLY_FURNISHED');

      const rentalFurnInsert = capturedInserts.find((i) => i.table === rentalListingFurnishings);
      assert.ok(rentalFurnInsert, 'PG publish must insert into rental_listing_furnishings');
      assert.equal(rentalFurnInsert.values.length, 2);
      assert.equal(rentalFurnInsert.values[0].furnishingItemId, acItem.id);
      assert.equal(rentalFurnInsert.values[0].brand, 'LG');
      assert.equal(rentalFurnInsert.values[1].furnishingItemId, wardrobeItem.id);
    }
  );

  await runTest(
    '5.3 Rollback safety: furnishing persistence failure rolls back transaction in PG and cleans up orphaned listing in In-Memory',
    async () => {
      // Part A: PostgreSQL transaction rollback (resale & rental)
      for (const mode of ['RESALE', 'RENTAL'] as const) {
        const subId = `sub_pg_rollback_${mode.toLowerCase()}`;
        const customerId = 'cust_pg_parity_1';
        const staffId = 'staff_pg_parity_admin';
        const now = new Date();
        let txRolledBack = false;
        let submissionUpdated = false;
        let publishReviewInserted = false;

        const payload = {
          listingType: mode,
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Private Rollback Street',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            carpetArea: 900,
            ...(mode === 'RESALE' ? { askingPrice: 7_500_000 } : { monthlyRent: 28_000 }),
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY',
            furnishings: [{ slug: acItem.slug, quantity: 1, condition: 'GOOD' }],
          },
          photos: [
            { id: 'rb1', url: `/uploads/media/submission/${subId}/rb1/public_wm.webp`, mimeType: 'image/webp', filename: 'rb1.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
            { id: 'rb2', url: `/uploads/media/submission/${subId}/rb2/public_wm.webp`, mimeType: 'image/webp', filename: 'rb2.webp', category: 'Master Bedroom', sortOrder: 1, isFeatured: false },
            { id: 'rb3', url: `/uploads/media/submission/${subId}/rb3/public_wm.webp`, mimeType: 'image/webp', filename: 'rb3.webp', category: 'Kitchen', sortOrder: 2, isFeatured: false },
          ],
          consent: { ownerDeclarationAccepted: true },
        };

        const submissionRow: Record<string, any> = {
          id: subId,
          submitterCustomerId: customerId,
          listingType: mode,
          listingSource: 'OWNER',
          submissionStatus: 'APPROVED',
          resaleListingId: null,
          rentalListingId: null,
          assignedReviewerId: staffId,
          payload,
          originalPayload: payload,
          curatedPayload: null,
          reviewChecklist: { contactConfirmed: true },
          contactConfirmed: true,
          version: 2,
          submittedAt: now,
          reviewedAt: now,
          approvedAt: now,
          publishedAt: null,
          publishedByStaffId: null,
          deactivatedAt: null,
          deactivatedByStaffId: null,
          overrideReason: null,
          overrideByStaffId: null,
          overrideAt: null,
          withdrawnAt: null,
          createdAt: now,
          updatedAt: now,
        };

        const mediaRows = payload.photos.map((p, idx) => ({
          id: p.id,
          entityType: 'SUBMISSION',
          entityId: subId,
          customerId,
          filename: p.filename,
          mimeType: p.mimeType,
          category: p.category,
          width: 1200,
          height: 800,
          fileSizeBytes: 80_000,
          storageProvider: 'local',
          storageKey: `submissions/${subId}/${p.filename}`,
          url: p.url,
          originalUrl: p.url,
          thumbnailUrl: null,
          webpUrl: null,
          avifUrl: null,
          watermarkedUrl: null,
          watermarkApplied: true,
          altText: null,
          caption: null,
          sortOrder: idx,
          isFeatured: idx === 0,
          processingStatus: 'READY',
          variants: null,
          createdAt: now,
          updatedAt: now,
        }));

        const makeChain = (rowsToReturn: any[]) => {
          const chain: any = {
            where: () => chain,
            orderBy: () => chain,
            limit: () => Promise.resolve(rowsToReturn),
            then: (resolve: any, reject: any) => Promise.resolve(rowsToReturn).then(resolve, reject),
          };
          return chain;
        };

        const mockTx: any = {
          execute: async () => ({
            rows: [
              { table_name: 'property_submissions', column_name: 'version' },
              { table_name: 'property_submission_reviews', column_name: 'metadata' },
              { table_name: 'property_submission_duplicate_flags', column_name: 'id' },
              { table_name: 'property_submission_change_requests', column_name: 'id' },
              { table_name: 'resale_listings', column_name: 'custom_locality_display' },
              { table_name: 'resale_listings', column_name: 'typology' },
              { table_name: 'resale_listings', column_name: 'bathroom_count' },
              { table_name: 'rental_listings', column_name: 'headline' },
              { table_name: 'furnishing_items', column_name: 'id' },
              { table_name: 'resale_listing_furnishings', column_name: 'id' },
              { table_name: 'rental_listing_furnishings', column_name: 'id' },
              { table_name: 'media_assets', column_name: 'customer_id' },
              { table_name: 'partner_attestations', column_name: 'id' },
            ],
          }),
          select: () => ({
            from: (table: any) => {
              if (table === propertySubmissions) return makeChain([submissionRow]);
              if (table === propertySubmissionReviews) return makeChain([]);
              if (table === resaleListings || table === rentalListings) return makeChain([]);
              if (table === mediaAssets) return makeChain(mediaRows);
              if (table === amenities) return makeChain([]);
              if (table === furnishingItems) return makeChain(allFurnishingCatalogue);
              if (table === locationsTable) {
                return makeChain([
                  {
                    id: sampleLocation.id,
                    name: sampleLocation.name,
                    slug: sampleLocation.slug,
                    type: sampleLocation.type,
                  },
                ]);
              }
              return makeChain([]);
            },
          }),
          insert: (table: any) => ({
            values: (vals: any) => {
              if (table === resaleListingFurnishings || table === rentalListingFurnishings) {
                return {
                  returning: async () => {
                    throw new Error('SIMULATED_FURNISHING_INSERT_FAILURE');
                  },
                  then: (_resolve: any, reject: any) =>
                    Promise.reject(new Error('SIMULATED_FURNISHING_INSERT_FAILURE')).catch(reject),
                };
              }
              if (table === propertySubmissionReviews) {
                publishReviewInserted = true;
              }
              const res = Array.isArray(vals) ? vals : [vals];
              return {
                returning: async () => res,
                then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject),
              };
            },
          }),
          update: (table: any) => ({
            set: () => ({
              where: () => {
                if (table === propertySubmissions) submissionUpdated = true;
                return {
                  returning: async () => [submissionRow],
                  then: (resolve: any, reject: any) =>
                    Promise.resolve([submissionRow]).then(resolve, reject),
                };
              },
            }),
          }),
        };

        const mockPgDb: any = {
          ...mockTx,
          transaction: async (fn: (tx: any) => Promise<any>) => {
            try {
              return await fn(mockTx);
            } catch (err) {
              txRolledBack = true;
              throw err;
            }
          },
        };

        const pgRepo = new PropertySubmissionRepository();
        (pgRepo as any).resolvePersistenceBackend = () => ({ mode: 'postgres', db: mockPgDb });

        await assert.rejects(
          () => pgRepo.publishSubmission(subId, staffId, 'ADMIN'),
          (err: any) =>
            err?.name === 'PropertySubmissionPersistenceError' ||
            /SIMULATED_FURNISHING_INSERT_FAILURE|temporarily unavailable/i.test(String(err?.message))
        );
        assert.equal(txRolledBack, true, `PG ${mode} transaction must roll back on furnishing insert failure`);
        assert.equal(submissionUpdated, false, `PG ${mode} submission must NOT update to PUBLISHED after furnishing failure`);
        assert.equal(publishReviewInserted, false, `PG ${mode} PUBLISHED review must NOT be inserted after furnishing failure`);
      }

      // Part B: In-Memory compensating rollback when furnishingRepository.replaceListingFurnishings throws
      const memRepo = PropertySubmissionRepository.createForTesting();
      const memCustomer = 'cust_mem_rollback_1';
      const memStaff = 'staff_mem_rollback_admin';
      const beforeResaleCount = (await resaleListingRepository.findAll()).length;

      const draft = await memRepo.createDraft({
        submitterCustomerId: memCustomer,
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Flat 4B, Rollback Towers',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            carpetArea: 920,
            askingPrice: 6_800_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'NORTH',
            possession: 'READY',
            furnishings: [{ slug: acItem.slug, quantity: 1, condition: 'GOOD' }],
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photos = await seedTestPhotos(memRepo, draft.id, memCustomer);
      await memRepo.updateDraft(draft.id, memCustomer, { photos });
      await submitDraft(memRepo, draft.id, memCustomer);
      await memRepo.startReview(draft.id, memStaff, 'ADMIN');
      await memRepo.approveSubmission(draft.id, memStaff, 'ADMIN', { contactConfirmed: true });

      const originalReplace = furnishingRepository.replaceListingFurnishings.bind(furnishingRepository);
      (furnishingRepository as any).replaceListingFurnishings = async () => {
        throw new Error('SIMULATED_MEM_FURNISHING_FAILURE');
      };
      try {
        await assert.rejects(
          () => memRepo.publishSubmission(draft.id, memStaff, 'ADMIN'),
          /SIMULATED_MEM_FURNISHING_FAILURE/
        );
      } finally {
        (furnishingRepository as any).replaceListingFurnishings = originalReplace;
      }

      const afterResaleCount = (await resaleListingRepository.findAll()).length;
      assert.equal(
        afterResaleCount,
        beforeResaleCount,
        'In-Memory publish must roll back newly created listing if furnishing persistence fails'
      );
      const subAfterFail = await memRepo.getById(draft.id);
      assert.equal(subAfterFail?.submissionStatus, 'APPROVED');
      assert.equal(subAfterFail?.resaleListingId, null);
    }
  );

  // =========================================================================
  // 6. VALIDATION SCHEMA SANITY (OPTIONAL FURNISHINGS & HEADLINE)
  // =========================================================================
  await runTest(
    '6.1 Submission validation keeps furnishings optional while validating provided items',
    async () => {
      const base = {
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        propertyType: 'APARTMENT',
        location: {
          city: 'Kolkata',
          locality: 'New Town',
          address: 'Block A, Flat 101',
        },
        details: {
          bedroomCount: 2,
          carpetArea: 900,
          monthlyRent: 24_000,
          furnishing: 'SEMI_FURNISHED',
        },
        photos: [
          { id: 'p1', url: '/uploads/media/submission/sub_x/p1/public_wm.webp', mimeType: 'image/webp', filename: 'p1.webp', category: 'Living Room', sortOrder: 0, isFeatured: true },
          { id: 'p2', url: '/uploads/media/submission/sub_x/p2/public_wm.webp', mimeType: 'image/webp', filename: 'p2.webp', category: 'Master Bedroom', sortOrder: 1, isFeatured: false },
          { id: 'p3', url: '/uploads/media/submission/sub_x/p3/public_wm.webp', mimeType: 'image/webp', filename: 'p3.webp', category: 'Kitchen', sortOrder: 2, isFeatured: false },
        ],
        consent: { ownerDeclarationAccepted: true },
      };

      const withoutFurnishings = validateSubmissionForSubmit(base);
      assert.equal(
        withoutFurnishings.success,
        true,
        `Furnishing items must remain strictly optional: ${JSON.stringify(withoutFurnishings.errors)}`
      );

      const withValidFurnishings = validateSubmissionForSubmit({
        ...base,
        details: {
          ...base.details,
          furnishings: [{ slug: acItem.slug, quantity: 2, condition: 'GOOD' }],
        },
      });
      assert.equal(
        withValidFurnishings.success,
        true,
        `Valid furnishings must pass: ${JSON.stringify(withValidFurnishings.errors)}`
      );

      const withInvalidFurnishings = validateSubmissionForSubmit({
        ...base,
        details: {
          ...base.details,
          furnishings: [{ quantity: 2 }], // missing id/slug/name
        },
      });
      assert.equal(withInvalidFurnishings.success, false);
    }
  );

  console.log(`\n=== Phase 1 Results: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled error in Phase 1 test suite:', err);
  process.exit(1);
});
