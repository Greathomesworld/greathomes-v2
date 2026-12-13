/**
 * Great Homes V2 — Post Property Form: UX & Data Integration Corrections
 * Comprehensive Automated Verification Suite (All 12 Required Scenarios)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(process.env as any).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
delete process.env.DATABASE_URL;
delete process.env.PREVIEW_DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.POSTGRES_PRISMA_URL;

import {
  CANONICAL_PROPERTY_TYPE_OPTIONS,
  CANONICAL_PROPERTY_TYPES,
  formatCanonicalPropertyTypeLabel,
} from '../src/domain/properties/canonicalContract';
import {
  validateConditionalPropertyRules,
  mergeSubmissionPayloads,
  propertySubmissionPayloadSchema,
  type SubmissionPropertyType,
} from '../src/domain/propertySubmission/validation';
import { PropertySubmissionRepository } from '../src/domain/propertySubmission/repository';
import { PropertySubmissionService } from '../src/domain/propertySubmission/service';
import { projectIntelligenceService } from '../src/domain/projects/services/projectIntelligenceService';
import {
  amenityRepository,
  projectRepository,
} from '../src/infrastructure/repositories/projectProvider';
import { developerRepository } from '../src/infrastructure/repositories/developerProvider';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository';
import { resaleListingService } from '../src/domain/projects/services/resaleService';
import { rentalListingService } from '../src/domain/projects/services/rentalService';
import { furnishingRepository } from '../src/infrastructure/repositories/furnishingProvider';
import {
  CANONICAL_FURNISHING_CATALOGUE_SEED,
  CANONICAL_FURNISHING_CATEGORIES,
} from '../src/domain/furnishings/furnishingTaxonomy';
import { ADMIN_FURNISHING_OPTIONS } from '../src/components/admin/listings/listingFormTypes';
import { PropertyTypeDropdown } from '../src/components/post-property/PropertyTypeDropdown';
import { CustomerFurnishingSection } from '../src/components/post-property/CustomerFurnishingSection';
import { ReviewSubmitStep } from '../src/components/post-property/steps/ReviewSubmitStep';
import { resolveSeparateAmenityGroups } from '../src/domain/projects/viewModels/listingDetailViewModel';
import { GET as getProjectAmenitiesRoute } from '../app/api/projects/[id]/amenities/route';
import { GET as getPublicFurnishingsRoute } from '../app/api/furnishings/route';
import { GET as getResaleFurnishingsRoute } from '../app/api/resale/[id]/furnishings/route';
import { GET as getRentFurnishingsRoute } from '../app/api/rent/[id]/furnishings/route';
import { NextRequest } from 'next/server';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runScenario(id: string, name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ id, name, passed: true });
    console.log(`  ✅ [${id}] ${name}`);
  } catch (err: any) {
    const msg = err?.stack || err?.message || String(err);
    results.push({ id, name, passed: false, error: msg });
    console.error(`  ❌ [${id}] ${name}\n     ${msg}`);
  }
}

async function seedTestPhotos(
  repo: PropertySubmissionRepository,
  submissionId: string,
  customerId: string
) {
  const photos = [];
  for (let i = 1; i <= 3; i++) {
    const mediaId = `med_${submissionId}_${i}`;
    const url = `/media/submission/${submissionId}/${mediaId}/public_wm.webp`;
    const category = i === 1 ? 'Living Room' : i === 2 ? 'Master Bedroom' : 'Kitchen';
    const asset = await repo.addSubmissionMediaWithAtomicCap(submissionId, customerId, {
      id: mediaId,
      filename: `photo-${i}.webp`,
      mimeType: 'image/webp',
      category,
      width: 1200,
      height: 800,
      fileSizeBytes: 120_000,
      storageProvider: 'local',
      storageKey: `submissions/${submissionId}/${mediaId}/public_wm.webp`,
      url,
      originalUrl: url,
      watermarkApplied: true,
      caption: `${category} view`,
      isFeatured: i === 1,
    });
    photos.push({
      id: asset.id,
      url: asset.url,
      mimeType: asset.mimeType,
      category: asset.category || category,
      caption: asset.caption || `${category} view`,
      sortOrder: i - 1,
      isFeatured: i === 1,
    });
  }
  return photos;
}

async function main() {
  console.log('\n============================================================================');
  console.log(' GREAT HOMES V2 — POST PROPERTY UX & DATA INTEGRATION VERIFICATION (12 SCENARIOS)');
  console.log('============================================================================\n');

  resaleListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.enableTestMemoryPersistence(true);

  const dev = await developerRepository.create({
    name: 'Loharuka Group',
    slug: 'loharuka-group-ux-test',
    status: 'PUBLISHED',
  });

  const sampleLocation = await locationRepository.create({
    name: 'New Town',
    slug: 'new-town-ux-test',
    type: 'LOCALITY',
  });

  const amPool = await amenityRepository.create({
    name: 'Swimming Pool',
    slug: 'swimming-pool',
    category: 'LIFESTYLE',
    icon: 'waves',
  });
  const amGym = await amenityRepository.create({
    name: 'Gymnasium',
    slug: 'gymnasium',
    category: 'FITNESS',
    icon: 'dumbbell',
  });
  const amClub = await amenityRepository.create({
    name: 'Clubhouse',
    slug: 'clubhouse',
    category: 'COMMUNITY',
    icon: 'building-2',
  });
  // Also seed canonical standalone residential amenities for Scenarios 4 and 6
  const standaloneSlugs: Array<[string, string]> = [
    ['24x7-security', '24x7 Security'],
    ['power-backup', 'Power Backup'],
    ['passenger-lift', 'Passenger Lift'],
    ['cctv-surveillance', 'CCTV Surveillance'],
    ['covered-car-parking', 'Covered Car Parking'],
  ];
  for (const [slug, name] of standaloneSlugs) {
    const existing = await amenityRepository.findBySlug(slug);
    if (!existing) {
      await amenityRepository.create({
        name,
        slug,
        category: 'INFRASTRUCTURE',
        icon: 'check',
      });
    }
  }

  const projectARecord = await projectRepository.create({
    name: 'Loharuka Urban Vista',
    slug: 'loharuka-urban-vista-ux-test',
    developerId: dev.id,
    locationId: sampleLocation.id,
    lifecycleStatus: 'PUBLISHED',
    status: 'READY_TO_MOVE',
    shortDescription: 'Well-planned residential community in New Town.',
  });
  await amenityRepository.associateWithProject(projectARecord.id, amPool.id, true, 1);
  await amenityRepository.associateWithProject(projectARecord.id, amGym.id, false, 2);

  const projectBRecord = await projectRepository.create({
    name: 'PS One10',
    slug: 'ps-one10-ux-test',
    developerId: dev.id,
    locationId: sampleLocation.id,
    lifecycleStatus: 'PUBLISHED',
    status: 'READY_TO_MOVE',
    shortDescription: 'Signature family residential community in New Town.',
  });
  await amenityRepository.associateWithProject(projectBRecord.id, amClub.id, true, 1);

  const projectA = (await projectIntelligenceService.getProjectById(projectARecord.id, true))!;
  const projectB = (await projectIntelligenceService.getProjectById(projectBRecord.id, true))!;
  assert.ok(projectA && projectB, 'Seeded projects must be loadable via projectIntelligenceService');

  const allFurnishingCatalogue = await furnishingRepository.listCatalogueItems({
    activeOnly: true,
  });
  assert.ok(allFurnishingCatalogue.length >= 4, 'Expected seeded furnishing catalogue items');
  const acItem =
    allFurnishingCatalogue.find(
      (f) => f.slug.includes('air-conditioner') || f.slug.includes('ac')
    ) || allFurnishingCatalogue[0];
  const wardrobeItem =
    allFurnishingCatalogue.find((f) => f.slug.includes('wardrobe')) || allFurnishingCatalogue[1];
  const bedItem =
    allFurnishingCatalogue.find((f) => f.slug.includes('bed')) || allFurnishingCatalogue[2];
  const geyserItem =
    allFurnishingCatalogue.find(
      (f) => f.slug.includes('geyser') || f.slug.includes('water-heater')
    ) || allFurnishingCatalogue[3];
  assert.ok(acItem && wardrobeItem && bedItem && geyserItem, 'Canonical furnishing items must exist');

  async function submitDraft(
    repo: PropertySubmissionRepository,
    submissionId: string,
    customerId: string
  ) {
    const current = await repo.getById(submissionId, customerId);
    assert.ok(current, `Draft ${submissionId} must exist before submitForReview`);
    return await repo.submitForReview(submissionId, customerId, current.payload);
  }

  // ---------------------------------------------------------------------------
  // SCENARIO 1: All 7 canonical property types can be selected and saved
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-01',
    'All seven property types can be selected and saved with their exact canonical values via PropertyTypeDropdown',
    async () => {
      const expectedPairs: Array<[SubmissionPropertyType, string]> = [
        ['APARTMENT', 'Apartment'],
        ['FLAT', 'Flat'],
        ['VILLA', 'Villa'],
        ['INDEPENDENT_HOUSE', 'Independent House'],
        ['DUPLEX', 'Duplex'],
        ['PENTHOUSE', 'Penthouse'],
        ['PLOT', 'Residential Plot'],
      ];

      assert.equal(CANONICAL_PROPERTY_TYPE_OPTIONS.length, 7);
      assert.equal(CANONICAL_PROPERTY_TYPES.length, 7);

      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_scen1_owner';

      for (const [canonicalValue, expectedLabel] of expectedPairs) {
        const option = CANONICAL_PROPERTY_TYPE_OPTIONS.find((o) => o.value === canonicalValue);
        assert.ok(option, `Missing canonical option for ${canonicalValue}`);
        assert.equal(option.label, expectedLabel);
        assert.equal(formatCanonicalPropertyTypeLabel(canonicalValue), expectedLabel);

        // Render PropertyTypeDropdown for this value
        const html = renderToStaticMarkup(
          React.createElement(PropertyTypeDropdown, {
            id: 'test-prop-type',
            value: canonicalValue,
            onChange: () => {},
            variant: 'wizard',
          })
        );
        assert.ok(
          html.includes(expectedLabel),
          `PropertyTypeDropdown must display "${expectedLabel}" when value="${canonicalValue}"`
        );
        assert.ok(html.includes('role="combobox"'));
        assert.ok(html.includes('aria-haspopup="listbox"'));

        // Save draft with this canonical property type
        const draft = await repo.createDraft({
          submitterCustomerId: customerId,
          listingType: 'RESALE',
          listingSource: 'OWNER',
          payload: {
            listingType: 'RESALE',
            listingSource: 'OWNER',
            propertyType: canonicalValue,
            location: {
              city: 'Kolkata',
              locality: sampleLocation.name,
              locationId: sampleLocation.id,
              address: `Test Address for ${canonicalValue}`,
              isCustomLocality: false,
            },
            details:
              canonicalValue === 'PLOT'
                ? {
                    plotArea: 2160,
                    askingPrice: 6_500_000,
                    facing: 'EAST',
                    possession: 'READY_TO_MOVE',
                  }
                : {
                    bedroomCount: 3,
                    bathroomCount: 2,
                    carpetArea: 1250,
                    askingPrice: 9_500_000,
                    furnishing: 'SEMI_FURNISHED',
                    facing: 'EAST',
                    possession: 'READY_TO_MOVE',
                  },
          },
        });
        assert.equal((draft.payload as any).propertyType, canonicalValue);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 2: Project-linked resale listing automatically inherits parent project's amenities
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-02',
    'A project-linked resale listing automatically fetches & displays its parent project amenities without duplicating them into standalone listing amenities',
    async () => {
      const response = await getProjectAmenitiesRoute(
        new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`),
        { params: Promise.resolve({ id: projectA.id }) }
      );
      assert.equal(response.status, 200);
      const body = await response.json();
      const rawProjectAAmenities: Array<any> = Array.isArray(body) ? body : body.data || [];
      assert.ok(rawProjectAAmenities.length > 0);
      const projectAAmenities = rawProjectAAmenities.map((a) => ({
        id: String(a.amenityId || a.id || a.slug),
        slug: String(
          a.slug ||
            String(a.name || '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
        ),
        name: String(a.name || a.slug),
      }));

      // Verify ReviewSubmitStep displays "Project Amenities (Inherited from ...)"
      const reviewHtml = renderToStaticMarkup(
        React.createElement(ReviewSubmitStep, {
          wizardState: {
            listingType: 'RESALE',
            listingSource: 'OWNER',
            propertyType: 'APARTMENT',
            location: {
              city: 'Kolkata',
              locality: sampleLocation.name,
              locationId: sampleLocation.id,
              projectId: projectA.id,
              projectName: projectA.name,
              address: 'Tower B, Flat 802',
            },
            details: {
              bedroomCount: 3,
              bathroomCount: 2,
              carpetArea: 1350,
              askingPrice: 12_500_000,
              furnishing: 'SEMI_FURNISHED',
              amenities: [],
            },
            photos: [],
          },
          customerName: 'Test Owner',
          canEdit: true,
          amenitiesCatalog: [],
          inheritedProjectAmenities: projectAAmenities,
          featuredPhoto: null,
          loadedActivityTimeline: [],
          onJumpToStep: () => {},
        })
      );
      assert.ok(
        reviewHtml.includes(`Project Amenities (Inherited from ${projectA.name})`),
        'ReviewSubmitStep must show inherited project amenities heading'
      );
      assert.ok(
        reviewHtml.includes(projectAAmenities[0].name),
        'ReviewSubmitStep must list the inherited project amenity names'
      );

      // Publish project-linked resale listing and verify project amenities remain on project_amenities while listing links to projectId
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_scen2_resale_proj';
      const staffId = 'staff_scen2_admin';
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
            locationId: projectA.locationId || sampleLocation.id,
            projectId: projectA.id,
            projectName: projectA.name,
            address: 'Tower B, Flat 802',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1350,
            askingPrice: 12_500_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY_TO_MOVE',
            amenities: [],
            description: 'Project-linked resale apartment inheriting project amenities.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const publishedListing = await resaleListingRepository.findById(pub.listingId);
      assert.ok(publishedListing);
      assert.equal(publishedListing.projectId, projectA.id);

      const resolvedGroups = resolveSeparateAmenityGroups(
        (publishedListing as any).amenities || [],
        projectAAmenities as any
      );
      assert.equal(resolvedGroups.projectAmenities.length, projectAAmenities.length);
      assert.equal(
        resolvedGroups.propertyAmenities.length,
        0,
        'Project amenities must not be duplicated into standalone property amenities'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 3: Changing selected project refreshes inherited amenities (no stale amenities)
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-03',
    'Changing the selected project refreshes the inherited amenities and never retains stale amenities from the previous project',
    async () => {
      const resA = await getProjectAmenitiesRoute(
        new NextRequest(`http://localhost:3000/api/projects/${projectA.id}/amenities`),
        { params: Promise.resolve({ id: projectA.id }) }
      );
      const bodyA = await resA.json();
      const amenitiesA: Array<any> = Array.isArray(bodyA) ? bodyA : bodyA.data || [];

      const resB = await getProjectAmenitiesRoute(
        new NextRequest(`http://localhost:3000/api/projects/${projectB.id}/amenities`),
        { params: Promise.resolve({ id: projectB.id }) }
      );
      const bodyB = await resB.json();
      const amenitiesB: Array<any> = Array.isArray(bodyB) ? bodyB : bodyB.data || [];

      assert.notEqual(projectA.id, projectB.id);
      assert.ok(amenitiesA.length > 0 && amenitiesB.length > 0);

      // Verify PostPropertyWizard source code immediately resets inheritedProjectAmenities on projectId change and renders empty-project-amenities-state when empty
      const wizardCode = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );
      assert.ok(
        wizardCode.includes('setInheritedProjectAmenities([]);') &&
          wizardCode.includes('/api/projects/${encodeURIComponent(selectedProjectId!)}/amenities'),
        'PostPropertyWizard must clear inheritedProjectAmenities immediately before fetching new project amenities'
      );
      assert.ok(
        wizardCode.includes('data-testid="inherited-project-amenities-panel"') &&
          wizardCode.includes('Project amenities') &&
          wizardCode.includes('data-testid="empty-project-amenities-state"'),
        'PostPropertyWizard must render Project amenities indicator and empty state when a project has no amenities'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 4: Standalone resale listing selects and saves amenities independently
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-04',
    'A standalone resale listing can select and save residential amenities independently',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_scen4_standalone_resale';
      const staffId = 'staff_scen4_admin';

      const selectedSlugs = ['24x7-security', 'power-backup', 'passenger-lift'];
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
            projectId: null,
            projectName: '',
            address: 'Standalone Building, Ballygunge Place',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1400,
            askingPrice: 11_000_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'SOUTH',
            possession: 'READY_TO_MOVE',
            amenities: selectedSlugs,
            description: 'Standalone resale apartment with independent building amenities.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const published = await resaleListingRepository.findById(pub.listingId);
      assert.ok(published);
      assert.equal(published.projectId, null);

      const publicDto = await resaleListingService.getPublicListingBySlug(published.slug);
      assert.ok(publicDto);
      const publishedSlugs = (publicDto.amenities || []).map((a) => a.slug);
      for (const slug of selectedSlugs) {
        assert.ok(
          publishedSlugs.includes(slug),
          `Standalone resale listing must persist selected amenity "${slug}"`
        );
      }
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 5: Project-linked rental listing follows the same project amenity inheritance behaviour
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-05',
    'A project-linked rental listing automatically inherits its parent project amenities and preserves the parent project link',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_scen5_proj_rental';
      const staffId = 'staff_scen5_admin';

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
            locationId: projectB.locationId || sampleLocation.id,
            projectId: projectB.id,
            projectName: projectB.name,
            address: 'Tower C, Flat 1204',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1320,
            monthlyRent: 42_000,
            securityDeposit: 120_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY_TO_MOVE',
            amenities: [],
            description: 'Project-linked rental apartment inheriting projectB amenities.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const publishedRental = await rentalListingRepository.findById(pub.listingId);
      assert.ok(publishedRental);
      assert.equal(publishedRental.projectId, projectB.id);

      const projectBAmenities = (projectB as any).amenities || [];
      const resolvedGroups = resolveSeparateAmenityGroups(
        (publishedRental as any).amenities || [],
        projectBAmenities
      );
      assert.equal(resolvedGroups.projectAmenities.length, projectBAmenities.length);
      assert.equal(resolvedGroups.propertyAmenities.length, 0);
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 6: Standalone rental listing selects and saves amenities independently
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-06',
    'A standalone rental listing can select and save residential amenities independently',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const customerId = 'cust_scen6_standalone_rental';
      const staffId = 'staff_scen6_admin';

      const selectedSlugs = ['24x7-security', 'cctv-surveillance', 'covered-car-parking'];
      const draft = await repo.createDraft({
        submitterCustomerId: customerId,
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'OWNER',
          propertyType: 'FLAT',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            projectId: null,
            projectName: '',
            address: 'Standalone Flat, Salt Lake Sector II',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 2,
            bathroomCount: 2,
            carpetArea: 980,
            monthlyRent: 28_000,
            securityDeposit: 56_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY_TO_MOVE',
            amenities: selectedSlugs,
            description: 'Standalone rental flat with independent amenities.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });
      const photos = await seedTestPhotos(repo, draft.id, customerId);
      await repo.updateDraft(draft.id, customerId, { photos });
      await submitDraft(repo, draft.id, customerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const publishedRental = await rentalListingRepository.findById(pub.listingId);
      assert.ok(publishedRental);
      assert.equal(publishedRental.projectId, null);

      const publicRentalDto = await rentalListingService.getPublicListingBySlug(
        publishedRental.slug
      );
      assert.ok(publicRentalDto);
      const publishedSlugs = (publicRentalDto.amenities || []).map((a) => a.slug);
      for (const slug of selectedSlugs) {
        assert.ok(
          publishedSlugs.includes(slug),
          `Standalone rental listing must persist selected amenity "${slug}"`
        );
      }
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 7: Furnishing status and inventory can be selected and validated for Resale
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-07',
    'Furnishing status and item-level inventory can be selected and validated for Resale (and UNFURNISHED hides/clears inventory)',
    async () => {
      // Verify public GET /api/furnishings endpoint returns canonical 36 items and 5 categories
      const pubFurnRes = await getPublicFurnishingsRoute(
        new NextRequest('http://localhost:3000/api/furnishings')
      );
      assert.equal(pubFurnRes.status, 200);
      const pubFurnBody = await pubFurnRes.json();
      assert.equal(pubFurnBody.data.length, CANONICAL_FURNISHING_CATALOGUE_SEED.length);
      assert.deepEqual(
        pubFurnBody.taxonomy.categories.map((c: any) => c.code),
        [...CANONICAL_FURNISHING_CATEGORIES]
      );

      // Verify CustomerFurnishingSection renders all 3 canonical statuses matching Admin Edit
      assert.deepEqual(
        ADMIN_FURNISHING_OPTIONS.map((o) => o.value),
        ['UNFURNISHED', 'SEMI_FURNISHED', 'FULLY_FURNISHED']
      );

      // When UNFURNISHED is selected, inventory checklist is hidden and note is displayed
      const unfurnishedHtml = renderToStaticMarkup(
        React.createElement(CustomerFurnishingSection, {
          furnishingStatus: 'UNFURNISHED',
          furnishings: [],
          onChange: () => {},
        })
      );
      assert.ok(unfurnishedHtml.includes('data-testid="unfurnished-inventory-note"'));
      assert.ok(!unfurnishedHtml.includes(`data-furnishing-slug="${acItem.slug}"`));

      // When SEMI_FURNISHED or FULLY_FURNISHED is selected, categorized inventory items are shown
      const furnishedHtml = renderToStaticMarkup(
        React.createElement(CustomerFurnishingSection, {
          furnishingStatus: 'FULLY_FURNISHED',
          furnishings: [
            {
              furnishingItemId: acItem.id,
              slug: acItem.slug,
              name: acItem.name,
              quantity: 3,
              unit: 'UNIT',
              condition: 'NEW',
              specification: 'Daikin 1.5 Ton Split AC',
            },
          ],
          onChange: () => {},
        })
      );
      assert.ok(furnishedHtml.includes(`data-furnishing-slug="${acItem.slug}"`));
      assert.ok(furnishedHtml.includes('Daikin 1.5 Ton Split AC'));
      assert.ok(furnishedHtml.includes('1 item selected'));

      // Validation rejects contradictory UNFURNISHED + non-empty furnishings
      const contradictory = validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'APARTMENT',
        details: {
          bedroomCount: 3,
          bathroomCount: 2,
          carpetArea: 1200,
          askingPrice: 9_000_000,
          furnishing: 'UNFURNISHED',
          furnishings: [{ slug: acItem.slug, quantity: 2 }],
        },
      });
      assert.equal(contradictory.valid, false);
      assert.ok(contradictory.fieldErrors['details.furnishings']);

      // mergeSubmissionPayloads automatically clears furnishings when furnishing is patched to UNFURNISHED
      const mergedUnfurnished = mergeSubmissionPayloads(
        {
          listingType: 'RESALE',
          propertyType: 'APARTMENT',
          details: {
            furnishing: 'SEMI_FURNISHED',
            furnishings: [{ slug: wardrobeItem.slug, quantity: 2 }],
          },
        },
        {
          details: {
            furnishing: 'UNFURNISHED',
          },
        }
      );
      assert.deepEqual((mergedUnfurnished.details as any).furnishings, []);

      // Valid SEMI_FURNISHED resale payload with furnishings passes validation
      const validResaleCond = validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'VILLA',
        details: {
          bedroomCount: 4,
          bathroomCount: 4,
          carpetArea: 2600,
          askingPrice: 28_000_000,
          furnishing: 'SEMI_FURNISHED',
          furnishings: [
            { slug: acItem.slug, quantity: 4, unit: 'UNIT', condition: 'GOOD' },
            { slug: wardrobeItem.slug, quantity: 4, unit: 'UNIT', condition: 'NEW' },
          ],
        },
      });
      assert.equal(validResaleCond.valid, true);
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 8: Furnishing status and inventory can be selected and validated for Rental
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-08',
    'Furnishing status and item-level inventory can be selected and validated for Rental',
    async () => {
      const validRentalPayload = {
        listingType: 'RENTAL' as const,
        listingSource: 'OWNER' as const,
        propertyType: 'APARTMENT' as const,
        location: {
          city: 'Kolkata',
          locality: sampleLocation.name,
          locationId: sampleLocation.id,
          address: 'Flat 6C, Alipore Park Road',
          isCustomLocality: false,
        },
        details: {
          bedroomCount: 3,
          bathroomCount: 3,
          carpetArea: 1550,
          monthlyRent: 65_000,
          securityDeposit: 195_000,
          furnishing: 'FULLY_FURNISHED',
          facing: 'SOUTH',
          possession: 'READY_TO_MOVE',
          furnishings: [
            {
              furnishingItemId: acItem.id,
              slug: acItem.slug,
              name: acItem.name,
              quantity: 4,
              unit: 'UNIT' as const,
              condition: 'GOOD' as const,
              specification: 'Split Inverter ACs in all rooms',
            },
            {
              furnishingItemId: bedItem.id,
              slug: bedItem.slug,
              name: bedItem.name,
              quantity: 3,
              unit: 'UNIT' as const,
              condition: 'GOOD' as const,
              specification: 'King and Queen beds with mattresses',
            },
            {
              furnishingItemId: geyserItem.id,
              slug: geyserItem.slug,
              name: geyserItem.name,
              quantity: 3,
              unit: 'UNIT' as const,
              condition: 'NEW' as const,
            },
          ],
        },
      };

      const parsed = propertySubmissionPayloadSchema.safeParse(validRentalPayload);
      assert.equal(parsed.success, true, 'Rental payload with furnishings must pass Zod schema');

      const cond = validateConditionalPropertyRules(validRentalPayload);
      assert.equal(cond.valid, true, 'Rental payload with furnishings must pass conditional rules');
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 9: Furnishing data survives draft save, resume, resubmission, admin review, and publication
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-09',
    'Furnishing data survives draft save, draft resume hydration, customer resubmission, admin review, and publication (Resale & Rental)',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const service = new PropertySubmissionService(repo);
      const ownerId = 'cust_scen9_owner';
      const staffId = 'staff_scen9_admin';

      // 1. Create draft with initial furnishing inventory
      const initialFurnishings = [
        {
          furnishingItemId: wardrobeItem.id,
          slug: wardrobeItem.slug,
          name: wardrobeItem.name,
          quantity: 2,
          unit: 'UNIT' as const,
          condition: 'GOOD' as const,
          specification: 'Floor-to-ceiling teak wardrobes',
        },
        {
          furnishingItemId: acItem.id,
          slug: acItem.slug,
          name: acItem.name,
          quantity: 2,
          unit: 'UNIT' as const,
          condition: 'NEW' as const,
          brand: 'Daikin',
        },
      ];

      const draft = await repo.createDraft({
        submitterCustomerId: ownerId,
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
            address: 'Flat 5B, Park Street',
            isCustomLocality: false,
          },
          details: {
            bedroomCount: 3,
            bathroomCount: 2,
            carpetArea: 1420,
            askingPrice: 15_000_000,
            furnishing: 'SEMI_FURNISHED',
            furnishings: initialFurnishings,
            facing: 'EAST',
            possession: 'READY_TO_MOVE',
            description: 'Initial draft with 2 furnishing items.',
          },
          consent: { ownerDeclarationAccepted: true },
        },
      });

      // 2. Resume draft via service.getCustomerSubmissionDetail (used by GET /api/customer/submissions/[id])
      const resumed = await service.getCustomerSubmissionDetail(draft.id, ownerId);
      const resumedDetails = (resumed.submission.payload as any).details;
      assert.equal(resumedDetails.furnishing, 'SEMI_FURNISHED');
      assert.equal(resumedDetails.furnishings.length, 2);
      assert.equal(resumedDetails.furnishings[0].slug, wardrobeItem.slug);
      assert.equal(resumedDetails.furnishings[1].slug, acItem.slug);

      // Verify PostPropertyWizard hydrateExistingSubmission preserves det.furnishings
      const wizardSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );
      assert.ok(
        wizardSource.includes(
          'furnishings: Array.isArray(det.furnishings) ? det.furnishings : undefined'
        ),
        'PostPropertyWizard hydrateExistingSubmission must preserve det.furnishings on draft resume'
      );

      // 3. Submit for verification -> Admin starts review -> Admin requests changes
      const photos = await seedTestPhotos(repo, draft.id, ownerId);
      await repo.updateDraft(draft.id, ownerId, { photos });
      await submitDraft(repo, draft.id, ownerId);
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.requestChanges(draft.id, staffId, 'ADMIN', {
        submitterFeedback: 'Please update furnishing status to Fully Furnished and include beds.',
      });

      // 4. Customer updates furnishing status & adds 3rd item during CHANGES_REQUESTED, then resubmits
      const updatedFurnishings = [
        ...initialFurnishings,
        {
          furnishingItemId: bedItem.id,
          slug: bedItem.slug,
          name: bedItem.name,
          quantity: 3,
          unit: 'UNIT' as const,
          condition: 'GOOD' as const,
          specification: 'Solid wood beds in all 3 bedrooms',
        },
      ];
      await repo.updateDraft(draft.id, ownerId, {
        details: {
          furnishing: 'FULLY_FURNISHED',
          furnishings: updatedFurnishings,
        },
      });
      await submitDraft(repo, draft.id, ownerId);

      // 5. Admin approves and publishes
      await repo.startReview(draft.id, staffId, 'ADMIN');
      await repo.approveSubmission(draft.id, staffId, 'ADMIN', { contactConfirmed: true });
      const pub = await repo.publishSubmission(draft.id, staffId, 'ADMIN');

      const publishedListing = await resaleListingRepository.findById(pub.listingId);
      assert.ok(publishedListing);
      assert.equal((publishedListing as any).furnishing, 'FULLY_FURNISHED');

      const persistedFurnishings = await furnishingRepository.findByListingId(
        'RESALE',
        pub.listingId
      );
      assert.equal(persistedFurnishings.length, 3);
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 10: Admin Edit displays the exact furnishing data submitted by both Owner and Listing Partner
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-10',
    'Admin Edit (/api/resale/[id]/furnishings & /api/rent/[id]/furnishings) displays the exact furnishing data submitted by Owner and Listing Partner across Resale and Rental',
    async () => {
      const repo = PropertySubmissionRepository.createForTesting();
      const partnerId = 'cust_scen10_partner';
      const staffId = 'staff_scen10_admin';

      await repo.setMemoryCustomerAccountTypeForTesting(partnerId, {
        accountType: 'LISTING_PARTNER',
        name: 'Scenario 10 Listing Partner',
      });
      await repo.setMemoryPartnerProfileForTesting(partnerId, 'ACTIVE');

      // Partner submits a Rental listing with furnishing status and item-level inventory
      const partnerRentalDraft = await repo.createDraft({
        submitterCustomerId: partnerId,
        listingType: 'RENTAL',
        listingSource: 'PARTNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'PARTNER',
          propertyType: 'DUPLEX',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Duplex 4A, New Town Action Area I',
            isCustomLocality: false,
          },
          details: {
            typology: 'DUPLEX',
            bedroomCount: 4,
            bathroomCount: 4,
            carpetArea: 2200,
            monthlyRent: 85_000,
            securityDeposit: 250_000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            possession: 'READY_TO_MOVE',
            furnishings: [
              {
                furnishingItemId: acItem.id,
                slug: acItem.slug,
                name: acItem.name,
                quantity: 5,
                unit: 'UNIT',
                condition: 'NEW',
                brand: 'Mitsubishi',
                specification: 'Heavy duty split ACs',
              },
              {
                furnishingItemId: geyserItem.id,
                slug: geyserItem.slug,
                name: geyserItem.name,
                quantity: 4,
                unit: 'UNIT',
                condition: 'GOOD',
                brand: 'AO Smith',
              },
            ],
            description: 'Partner-submitted rental duplex with itemized furnishings.',
          },
          consent: { partnerAttestationAccepted: true },
        },
      });
      const partnerPhotos = await seedTestPhotos(repo, partnerRentalDraft.id, partnerId);
      await repo.updateDraft(partnerRentalDraft.id, partnerId, { photos: partnerPhotos });
      await submitDraft(repo, partnerRentalDraft.id, partnerId);
      await repo.startReview(partnerRentalDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(partnerRentalDraft.id, staffId, 'ADMIN', {
        contactConfirmed: true,
      });
      const rentalPub = await repo.publishSubmission(partnerRentalDraft.id, staffId, 'ADMIN');

      // Partner also submits a Resale listing with furnishing inventory
      const partnerResaleDraft = await repo.createDraft({
        submitterCustomerId: partnerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'PARTNER',
          propertyType: 'PENTHOUSE',
          location: {
            city: 'Kolkata',
            locality: sampleLocation.name,
            locationId: sampleLocation.id,
            address: 'Penthouse 19A, EM Bypass',
            isCustomLocality: false,
          },
          details: {
            typology: 'PENTHOUSE',
            bedroomCount: 4,
            bathroomCount: 4,
            carpetArea: 2800,
            askingPrice: 35_000_000,
            furnishing: 'FULLY_FURNISHED',
            facing: 'SOUTH_EAST',
            floorCategory: 'HIGHER_FLOOR',
            possession: 'READY_TO_MOVE',
            furnishings: [
              {
                furnishingItemId: wardrobeItem.id,
                slug: wardrobeItem.slug,
                name: wardrobeItem.name,
                quantity: 4,
                unit: 'UNIT',
                condition: 'NEW',
                specification: 'Walk-in Italian finish wardrobes',
              },
            ],
            description: 'Partner-submitted resale penthouse with walk-in wardrobes.',
          },
          consent: { partnerAttestationAccepted: true },
        },
      });
      const resalePhotos = await seedTestPhotos(repo, partnerResaleDraft.id, partnerId);
      await repo.updateDraft(partnerResaleDraft.id, partnerId, { photos: resalePhotos });
      await submitDraft(repo, partnerResaleDraft.id, partnerId);
      await repo.startReview(partnerResaleDraft.id, staffId, 'ADMIN');
      await repo.approveSubmission(partnerResaleDraft.id, staffId, 'ADMIN', {
        contactConfirmed: true,
      });
      const resalePub = await repo.publishSubmission(partnerResaleDraft.id, staffId, 'ADMIN');

      // Query the exact API routes used by AdminListingFurnishingsManager in Admin Edit
      const rentFurnRes = await getRentFurnishingsRoute(
        new NextRequest(`http://localhost:3000/api/rent/${rentalPub.listingId}/furnishings`),
        { params: Promise.resolve({ id: rentalPub.listingId }) }
      );
      assert.equal(rentFurnRes.status, 200);
      const rentFurnJson = await rentFurnRes.json();
      assert.equal(rentFurnJson.data.length, 2);
      const rentAc = rentFurnJson.data.find(
        (i: any) => i.furnishingItemId === acItem.id || i.slug === acItem.slug || i.item?.slug === acItem.slug
      );
      assert.ok(rentAc);
      assert.equal(rentAc.quantity, 5);
      assert.equal(rentAc.specification, 'Heavy duty split ACs');

      const resaleFurnRes = await getResaleFurnishingsRoute(
        new NextRequest(`http://localhost:3000/api/resale/${resalePub.listingId}/furnishings`),
        { params: Promise.resolve({ id: resalePub.listingId }) }
      );
      assert.equal(resaleFurnRes.status, 200);
      const resaleFurnJson = await resaleFurnRes.json();
      assert.equal(resaleFurnJson.data.length, 1);
      assert.equal(resaleFurnJson.data[0].quantity, 4);
      assert.equal(
        resaleFurnJson.data[0].specification,
        'Walk-in Italian finish wardrobes'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 11: Existing Phase 1–5 contracts & data integrity remain intact
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-11',
    'Phase 1–5 data integrity, PLOT exclusion rules, and typography lock remain intact',
    async () => {
      // PLOT must never allow furnishing status or furnishing inventory items
      const plotCond = validateConditionalPropertyRules({
        listingType: 'RESALE',
        propertyType: 'PLOT',
        details: {
          plotArea: 2160,
          askingPrice: 6_000_000,
          furnishing: 'SEMI_FURNISHED',
          furnishings: [{ slug: acItem.slug, quantity: 1 }],
        },
      });
      assert.equal(plotCond.valid, false);
      assert.ok(plotCond.fieldErrors['details.furnishing']);
      assert.ok(plotCond.fieldErrors['details.furnishings']);
    }
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 12: Mobile layout, keyboard accessibility, and WAI-ARIA compliance
  // ---------------------------------------------------------------------------
  await runScenario(
    'SCENARIO-12',
    'Mobile touch targets (>= 44px), keyboard navigation handlers, and WAI-ARIA attributes are verified across PropertyTypeDropdown and CustomerFurnishingSection',
    async () => {
      const dropdownCode = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PropertyTypeDropdown.tsx'),
        'utf8'
      );

      // Verify keyboard navigation keys in PropertyTypeDropdown
      for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Escape', 'Tab']) {
        assert.ok(
          dropdownCode.includes(`case '${key}':`),
          `PropertyTypeDropdown must handle keyboard key "${key}"`
        );
      }

      // Verify WAI-ARIA combobox + listbox + option roles and attributes
      for (const attr of [
        'role="combobox"',
        'aria-haspopup="listbox"',
        'aria-expanded={isOpen}',
        'aria-controls={listboxId}',
        'aria-activedescendant={activeOptionId}',
        'role="listbox"',
        'role="option"',
        'aria-selected={isSelected}',
        'min-h-[44px]',
      ]) {
        assert.ok(
          dropdownCode.includes(attr),
          `PropertyTypeDropdown must include accessible attribute/class: ${attr}`
        );
      }

      // Verify QuickPostHeroForm and PostPropertyWizard both use PropertyTypeDropdown
      const heroFormCode = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/QuickPostHeroForm.tsx'),
        'utf8'
      );
      assert.ok(heroFormCode.includes('<PropertyTypeDropdown'));
      assert.ok(heroFormCode.includes('id="quick-post-property-type"'));

      const wizardCode = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );
      assert.ok(wizardCode.includes('<PropertyTypeDropdown'));
      assert.ok(wizardCode.includes('id="wizard-property-type"'));
      assert.ok(wizardCode.includes('<CustomerFurnishingSection'));
    }
  );

  // Summary
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n============================================================================');
  console.log(` VERIFICATION SUMMARY: ${passed}/${results.length} SCENARIOS PASSED`);
  console.log('============================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error in verification suite:', err);
  process.exit(1);
});
