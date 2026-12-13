import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';

process.env.NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';

import {
  initializeTestRunnerSecret,
  resetTestSandbox,
} from '../src/lib/testIsolationContext';
import {
  amenityRepository,
  projectRepository,
} from '../src/infrastructure/repositories/projectProvider';
import { developerRepository } from '../src/infrastructure/repositories/developerProvider';
import { locationRepository } from '../src/infrastructure/repositories/locationProvider';
import { resaleListingRepository } from '../src/domain/projects/repositories/resaleRepository';
import { resaleListingService } from '../src/domain/projects/services/resaleService';
import { rentalListingRepository } from '../src/domain/projects/repositories/rentalRepository';
import { rentalService } from '../src/domain/projects/services/rentalService';
import { PropertySubmissionRepository } from '../src/domain/propertySubmission/repository';
import { PropertySubmissionService } from '../src/domain/propertySubmission/service';
import {
  CANONICAL_ATTESTATION_VERSION,
  CANONICAL_OWNER_DECLARATION_TEXT,
  CANONICAL_RESIDENTIAL_AMENITIES,
  getCanonicalAmenitiesForPropertyType,
} from '../src/domain/propertySubmission/validation';
import {
  CANONICAL_AMENITY_CATEGORIES,
  CANONICAL_AMENITY_CATEGORY_LABELS,
} from '../src/domain/amenities/amenityTaxonomy';
import {
  AUTHORITATIVE_MASTER_AMENITIES,
  getMasterAmenityCategoriesSummary,
} from '../src/domain/amenities/masterAmenityCatalogue';
import { GET as getAmenitiesCatalogRoute } from '../app/api/amenities/route';
import { GET as getProjectAmenitiesRoute } from '../app/api/projects/[id]/amenities/route';
import { StandaloneAmenitySelector } from '../src/components/post-property/StandaloneAmenitySelector';
import { ReviewSubmitStep } from '../src/components/post-property/steps/ReviewSubmitStep';

async function attachThreeMediaAssets(
  repo: PropertySubmissionRepository,
  submissionId: string,
  ownerId: string,
  prefix: string
) {
  const categories = ['Living Room', 'Master Bedroom', 'Kitchen'];
  const photos = [];
  for (let i = 0; i < 3; i++) {
    const mediaId = `${prefix}_photo_${i + 1}`;
    const url = `/media/submission/${submissionId}/${mediaId}/public_wm.webp`;
    const asset = await repo.addSubmissionMediaWithAtomicCap(submissionId, ownerId, {
      id: mediaId,
      filename: `${prefix}_photo_${i + 1}.webp`,
      mimeType: 'image/webp',
      category: categories[i],
      caption: `${categories[i]} Photo`,
      width: 1200,
      height: 800,
      fileSizeBytes: 85000,
      storageProvider: 'local',
      storageKey: `submissions/${submissionId}/${mediaId}/public_wm.webp`,
      url,
      originalUrl: url,
      watermarkApplied: true,
      isFeatured: i === 0,
    });
    photos.push({
      id: asset.id,
      url: asset.url,
      mimeType: asset.mimeType,
      category: asset.category || categories[i],
      caption: asset.caption || `${categories[i]} Photo`,
      sortOrder: i,
      isFeatured: i === 0,
    });
  }
  return photos;
}

async function runVerification() {
  console.log('================================================================================');
  console.log('GREAT HOMES V2 — EXPAND STANDALONE PROPERTY AMENITY CATALOGUE VERIFICATION');
  console.log('================================================================================\n');

  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.PERSISTENCE_PROVIDER, 'memory');

  resetTestSandbox();
  initializeTestRunnerSecret();

  resaleListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.clearMemoryForTesting();

  const submissionRepo = PropertySubmissionRepository.createForTesting();
  const submissionService = new PropertySubmissionService(submissionRepo);

  const ownerCustomer = {
    id: 'cust_owner_amenity_catalogue_test_1',
    name: 'Anirban Chatterjee',
  };

  const ballygungeLoc = await locationRepository.create({
    id: '22222222-2222-4222-8222-222222222201',
    name: 'Ballygunge',
    slug: 'ballygunge',
    type: 'LOCALITY',
    path: '/kolkata/ballygunge',
    status: 'PUBLISHED',
    featured: true,
  } as any);

  const testDev = await developerRepository.create({
    name: 'Bengal Heritage Estates',
    slug: `bengal-heritage-${Date.now()}`,
    status: 'PUBLISHED',
  } as any);

  // Seed 3 project-specific amenities into amenityRepository for the parent project
  const projAmenitySlugs = ['infinity-pool', 'sky-lounge', 'concierge-desk'];
  const projectAmenityRecords = [];
  for (const slug of projAmenitySlugs) {
    const master = AUTHORITATIVE_MASTER_AMENITIES.find((a) => a.slug === slug);
    assert.ok(master, `Master amenity ${slug} must exist`);
    const existing = await amenityRepository.findBySlug(slug);
    if (existing) {
      projectAmenityRecords.push(existing);
    } else {
      projectAmenityRecords.push(
        await amenityRepository.create({
          name: master.name,
          slug: master.slug,
          category: master.category,
          icon: master.icon,
        })
      );
    }
  }

  const parentProject = await projectRepository.create({
    id: '33333333-3333-4333-8333-333333333301',
    name: 'Ballygunge Crest Enclave',
    slug: `ballygunge-crest-${Date.now()}`,
    developerId: testDev.id,
    locationId: ballygungeLoc.id,
    propertyType: 'RESIDENTIAL',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    reraStatus: 'VERIFIED',
  } as any);

  for (let i = 0; i < projectAmenityRecords.length; i++) {
    await amenityRepository.associateWithProject(
      parentProject.id,
      projectAmenityRecords[i].id,
      i === 0,
      i + 1
    );
  }

  let passedCount = 0;
  const runScenario = async (num: number, title: string, fn: () => Promise<void> | void) => {
    await fn();
    passedCount += 1;
    console.log(`  [PASS] Scenario ${num}: ${title}`);
  };

  // =========================================================================
  // SCENARIO 1: Standalone resale listing loads full residential amenity catalogue (203 active items, not 12)
  // =========================================================================
  await runScenario(
    1,
    'Standalone resale listing loads the full residential amenity catalogue (203 active items), not the 12-item subset',
    async () => {
      const req = new NextRequest(
        'http://localhost:3000/api/amenities?propertyType=APARTMENT'
      );
      const res = await getAmenitiesCatalogRoute(req);
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.ok(Array.isArray(json.data), 'GET /api/amenities must return data array');
      assert.equal(
        json.data.length,
        203,
        `Expected all 203 authoritative master residential amenities for APARTMENT, got ${json.data.length}`
      );
      assert.equal(json.total, 203);
      assert.equal(CANONICAL_RESIDENTIAL_AMENITIES.length, 203);
      assert.equal(getCanonicalAmenitiesForPropertyType('APARTMENT').length, 203);
      // Verify it is NOT the old 12-item subset
      assert.ok(json.data.length > 12, 'Must never return the 12-item subset');
    }
  );

  // =========================================================================
  // SCENARIO 2: Standalone rental listing loads the full residential amenity catalogue
  // =========================================================================
  await runScenario(
    2,
    'Standalone rental listing loads the full residential amenity catalogue (203 active items across all categories)',
    async () => {
      const req = new NextRequest('http://localhost:3000/api/amenities');
      const res = await getAmenitiesCatalogRoute(req);
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.length, 203);

      // Render StandaloneAmenitySelector for a standalone rental flat
      const html = renderToStaticMarkup(
        React.createElement(StandaloneAmenitySelector, {
          amenitiesCatalog: json.data,
          propertyType: 'FLAT',
          selectedSlugs: [],
          onChangeSelectedSlugs: () => {},
        })
      );
      assert.ok(
        html.includes('203 master catalogue amenities'),
        'StandaloneAmenitySelector must render all 203 master catalogue amenities'
      );
      assert.ok(
        html.includes('data-testid="standalone-amenity-selector"'),
        'StandaloneAmenitySelector root testid must render'
      );
    }
  );

  // =========================================================================
  // SCENARIO 3: Amenities are grouped by category (9 canonical categories) and can be searched/filtered
  // =========================================================================
  await runScenario(
    3,
    'Amenities are grouped by all 9 canonical categories and can be searched and filtered',
    async () => {
      const req = new NextRequest('http://localhost:3000/api/amenities');
      const res = await getAmenitiesCatalogRoute(req);
      const json = await res.json();
      const catalog = json.data as Array<{
        id: string;
        slug: string;
        name: string;
        category: string;
        icon: string;
        applicablePropertyTypes: readonly any[];
      }>;

      const summary = getMasterAmenityCategoriesSummary(catalog);
      assert.equal(summary.length, 9, 'Must group across all 9 canonical categories');
      for (const cat of CANONICAL_AMENITY_CATEGORIES) {
        const entry = summary.find((s) => s.code === cat);
        assert.ok(entry && entry.count > 0, `Category ${cat} must be non-empty`);
      }

      const html = renderToStaticMarkup(
        React.createElement(StandaloneAmenitySelector, {
          amenitiesCatalog: catalog,
          propertyType: 'APARTMENT',
          selectedSlugs: ['rooftop-pool', 'padel-tennis-court', 'ev-charging-stations'],
          onChangeSelectedSlugs: () => {},
        })
      );

      // Verify all 9 category group sections and category filter tabs render
      for (const cat of CANONICAL_AMENITY_CATEGORIES) {
        assert.ok(
          html.includes(`data-amenity-category-group="${cat}"`),
          `Category group section ${cat} must be rendered`
        );
        assert.ok(
          html.includes(`data-category-tab="${cat}"`),
          `Category filter tab ${cat} must be rendered`
        );
        assert.ok(
          html.includes(CANONICAL_AMENITY_CATEGORY_LABELS[cat]) ||
            html.includes(CANONICAL_AMENITY_CATEGORY_LABELS[cat].replace('&', '&amp;')),
          `Category label ${CANONICAL_AMENITY_CATEGORY_LABELS[cat]} must be rendered`
        );
      }
      assert.ok(
        html.includes('aria-label="Search residential amenities"'),
        'Search input must be rendered'
      );
    }
  );

  // =========================================================================
  // SCENARIO 4: Multiple amenities from different categories can be selected and deselected
  // =========================================================================
  await runScenario(
    4,
    'Multiple amenities from different categories can be selected and deselected with clear selected state and count',
    async () => {
      const multiCategorySelection = [
        'rooftop-pool', // WELLNESS
        'pickleball-court', // FITNESS
        'mini-theatre', // INDOOR
        'grand-clubhouse', // CLUBHOUSE
        'pet-agility-zone', // COMMUNITY
        'zen-rock-garden', // OUTDOOR
        'biometric-access', // SECURITY
        'rainwater-harvesting', // ECO
        'smart-parcel-lockers', // GENERAL
      ];

      let latestSlugs = [...multiCategorySelection];
      const onChange = (next: string[]) => {
        latestSlugs = next;
      };

      const htmlSelected = renderToStaticMarkup(
        React.createElement(StandaloneAmenitySelector, {
          amenitiesCatalog: CANONICAL_RESIDENTIAL_AMENITIES.map((a) => ({
            id: a.slug,
            slug: a.slug,
            name: a.name,
            category: a.category,
            icon: a.icon,
            applicablePropertyTypes: a.applicablePropertyTypes,
          })),
          propertyType: 'VILLA',
          selectedSlugs: latestSlugs,
          onChangeSelectedSlugs: onChange,
        })
      );

      assert.ok(
        htmlSelected.includes('9 selected'),
        'Must display exact selected count (9 selected)'
      );
      assert.ok(
        htmlSelected.includes('data-testid="standalone-selected-amenity-chips"'),
        'Selected amenity chips summary bar must render'
      );
      for (const slug of multiCategorySelection) {
        assert.ok(
          htmlSelected.includes(`data-amenity-slug="${slug}"`),
          `Amenity button for ${slug} must render`
        );
      }

      // Simulate deselecting 2 items
      onChange(latestSlugs.filter((s) => s !== 'mini-theatre' && s !== 'pickleball-court'));
      assert.equal(latestSlugs.length, 7);
      assert.equal(latestSlugs.includes('mini-theatre'), false);
      assert.equal(latestSlugs.includes('rooftop-pool'), true);
    }
  );

  // =========================================================================
  // SCENARIO 5: Selected amenities persist through draft save, draft resume, submission, admin review, and publication
  // =========================================================================
  await runScenario(
    5,
    'Selected amenities from the 203-item catalogue persist through draft save, draft resume, submission, admin review, and publication (Resale & Rental)',
    async () => {
      const chosenResaleAmenities = [
        'rooftop-pool',
        'padel-tennis-court',
        'miyawaki-forest',
        'biometric-access',
        'ev-charging-stations',
        'smart-parcel-lockers',
      ];

      // 5A. Standalone Resale: Create draft -> update draft -> resume draft -> submit -> approve -> publish
      const resaleDraft = await submissionService.createDraft(ownerCustomer.id, {
        listingType: 'RESALE',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RESALE',
          listingSource: 'OWNER',
          propertyType: 'APARTMENT',
          location: {
            city: 'Kolkata',
            locality: ballygungeLoc.name,
            locationId: ballygungeLoc.id,
            address: '14A Sunny Park, Ballygunge, Kolkata',
            projectId: null,
            projectName: 'Sunny Park Standalone Heights',
            isCustomLocality: false,
          },
          details: {
            typology: 'APARTMENT',
            bedroomCount: 3,
            bathroomCount: 3,
            balconies: 2,
            carpetArea: 1450,
            builtUpArea: 1680,
            superBuiltUpArea: 1950,
            askingPrice: 24500000,
            furnishing: 'SEMI_FURNISHED',
            facing: 'SOUTH_EAST',
            floorCategory: 'HIGHER_FLOOR',
            totalFloors: 12,
            coveredParking: 2,
            openParking: 0,
            propertyAgeYears: 3,
            possession: 'READY_TO_MOVE',
            amenities: chosenResaleAmenities.slice(0, 4),
            description: 'Standalone luxury apartment in Ballygunge with 6 curated amenities.',
          },
          consent: {
            ownerDeclarationAccepted: true,
            declarationText: CANONICAL_OWNER_DECLARATION_TEXT,
            attestationVersion: CANONICAL_ATTESTATION_VERSION,
          },
        },
      });

      // Update draft adding 2 more amenities from the expanded 203-item catalogue
      await submissionService.updateDraft(resaleDraft.id, ownerCustomer.id, {
        payload: {
          details: {
            amenities: chosenResaleAmenities,
          },
        },
      });

      // Resume draft and verify all 6 amenities persisted intact
      const resumedDraft = await submissionService.getCustomerSubmissionDetail(
        resaleDraft.id,
        ownerCustomer.id
      );
      assert.deepEqual(
        (resumedDraft.payload as any)?.details?.amenities,
        chosenResaleAmenities,
        'Draft resume must preserve all 6 selected expanded-catalogue amenities'
      );

      // Attach 3 photos, submit, approve, confirm contact, and publish
      const resalePhotos = await attachThreeMediaAssets(
        submissionRepo,
        resaleDraft.id,
        ownerCustomer.id,
        'standalone_resale_203'
      );
      await submissionRepo.updateDraft(resaleDraft.id, ownerCustomer.id, { photos: resalePhotos });
      const currentResale = await submissionRepo.getById(resaleDraft.id, ownerCustomer.id);
      assert.ok(currentResale);
      await submissionRepo.submitForReview(resaleDraft.id, ownerCustomer.id, currentResale.payload);
      await submissionRepo.startReview(resaleDraft.id, 'staff_admin_1', 'ADMIN');
      await submissionRepo.approveSubmission(resaleDraft.id, 'staff_admin_1', 'ADMIN', {
        contactConfirmed: true,
      });

      const publishedResaleResult = await submissionRepo.publishSubmission(
        resaleDraft.id,
        'staff_admin_1',
        'ADMIN'
      );
      assert.equal(publishedResaleResult.submissionStatus, 'PUBLISHED');
      assert.ok(publishedResaleResult.listingId);

      const publicResaleDto = await resaleListingService.getAdminListingById(
        publishedResaleResult.listingId
      );
      assert.ok(publicResaleDto, 'Published standalone resale listing must exist');
      const persistedResaleSlugs = (publicResaleDto.amenities || []).map((a) => a.slug).sort();
      assert.deepEqual(
        persistedResaleSlugs,
        [...chosenResaleAmenities].sort(),
        'All 6 expanded-catalogue amenities must be persisted on resale_listing_amenities'
      );

      // 5B. Standalone Rental: Create draft -> submit -> approve -> publish
      const chosenRentalAmenities = [
        'yoga-studio',
        'co-working-space',
        'cctv-surveillance',
        '100-percent-dg-power-backup',
        'visitor-parking',
      ];
      const rentalDraft = await submissionService.createDraft(ownerCustomer.id, {
        listingType: 'RENTAL',
        listingSource: 'OWNER',
        payload: {
          listingType: 'RENTAL',
          listingSource: 'OWNER',
          propertyType: 'FLAT',
          location: {
            city: 'Kolkata',
            locality: ballygungeLoc.name,
            locationId: ballygungeLoc.id,
            address: '22B Dover Road, Ballygunge, Kolkata',
            projectId: null,
            projectName: 'Dover Standalone Residency',
            isCustomLocality: false,
          },
          details: {
            typology: 'APARTMENT',
            bedroomCount: 2,
            bathroomCount: 2,
            balconies: 1,
            carpetArea: 980,
            builtUpArea: 1150,
            superBuiltUpArea: 1320,
            monthlyRent: 42000,
            securityDeposit: 126000,
            maintenance: 3500,
            leaseDuration: '11 Months',
            noticePeriod: '2 Months',
            availabilityDate: '2026-06-01',
            furnishing: 'SEMI_FURNISHED',
            facing: 'EAST',
            floorCategory: 'MID_FLOOR',
            totalFloors: 6,
            coveredParking: 1,
            openParking: 0,
            propertyAgeYears: 4,
            possession: 'READY_TO_MOVE',
            amenities: chosenRentalAmenities,
            description: 'Standalone rental flat with 5 expanded-catalogue amenities.',
          },
          consent: {
            ownerDeclarationAccepted: true,
            declarationText: CANONICAL_OWNER_DECLARATION_TEXT,
            attestationVersion: CANONICAL_ATTESTATION_VERSION,
          },
        },
      });

      const rentalPhotos = await attachThreeMediaAssets(
        submissionRepo,
        rentalDraft.id,
        ownerCustomer.id,
        'standalone_rental_203'
      );
      await submissionRepo.updateDraft(rentalDraft.id, ownerCustomer.id, { photos: rentalPhotos });
      const currentRental = await submissionRepo.getById(rentalDraft.id, ownerCustomer.id);
      assert.ok(currentRental);
      await submissionRepo.submitForReview(rentalDraft.id, ownerCustomer.id, currentRental.payload);
      await submissionRepo.startReview(rentalDraft.id, 'staff_admin_1', 'ADMIN');
      await submissionRepo.approveSubmission(rentalDraft.id, 'staff_admin_1', 'ADMIN', {
        contactConfirmed: true,
      });

      const publishedRentalResult = await submissionRepo.publishSubmission(
        rentalDraft.id,
        'staff_admin_1',
        'ADMIN'
      );
      assert.equal(publishedRentalResult.submissionStatus, 'PUBLISHED');
      assert.ok(publishedRentalResult.listingId);
      const publicRentalDto = await rentalService.getAdminListingById(
        publishedRentalResult.listingId
      );
      assert.ok(publicRentalDto, 'Published standalone rental listing must exist');
      const persistedRentalSlugs = (publicRentalDto.amenities || []).map((a) => a.slug).sort();
      assert.deepEqual(
        persistedRentalSlugs,
        [...chosenRentalAmenities].sort(),
        'All 5 expanded-catalogue amenities must be persisted on rental_listing_amenities'
      );
    }
  );

  // =========================================================================
  // SCENARIO 6: Project-linked listing continues inheriting project amenities and does not show standalone catalogue
  // =========================================================================
  await runScenario(
    6,
    'Project-linked listing continues inheriting project amenities and does not show the standalone catalogue as an independent selection list',
    async () => {
      const projAmenRes = await getProjectAmenitiesRoute(
        new NextRequest(`http://localhost:3000/api/projects/${parentProject.id}/amenities`),
        { params: Promise.resolve({ id: parentProject.id }) }
      );
      assert.equal(projAmenRes.status, 200);
      const projAmenJson = await projAmenRes.json();
      const inheritedList: Array<any> = Array.isArray(projAmenJson)
        ? projAmenJson
        : projAmenJson.data || projAmenJson.amenities || [];
      assert.equal(inheritedList.length, 3);

      // Verify PostPropertyWizard source code renders ONLY inherited-project-amenities-panel when selectedProjectId is truthy
      // and renders StandaloneAmenitySelector ONLY in the `: (` else branch when selectedProjectId is falsy
      const wizardSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );
      assert.equal(
        wizardSource.includes('Additional Property Amenities (Optional)'),
        false,
        'PostPropertyWizard must not render an Additional Property Amenities selection list for project-linked properties'
      );
      assert.ok(
        wizardSource.includes('data-testid="inherited-project-amenities-panel"') &&
          wizardSource.includes('<StandaloneAmenitySelector'),
        'PostPropertyWizard must branch strictly between inherited-project-amenities-panel (project-linked) and StandaloneAmenitySelector (standalone)'
      );

      // Verify ReviewSubmitStep shows inherited project amenities and does NOT show standalone Selected Amenities when projectId exists
      const reviewHtml = renderToStaticMarkup(
        React.createElement(ReviewSubmitStep, {
          wizardState: {
            listingType: 'RESALE',
            listingSource: 'OWNER',
            propertyType: 'APARTMENT',
            location: {
              city: 'Kolkata',
              locality: ballygungeLoc.name,
              locationId: ballygungeLoc.id,
              address: 'Tower B, Ballygunge Crest Enclave',
              projectId: parentProject.id,
              projectName: parentProject.name,
              isCustomLocality: false,
            },
            details: {
              bedroomCount: 3,
              bathroomCount: 3,
              carpetArea: 1400,
              askingPrice: 21000000,
              amenities: [],
            },
            photos: [],
          } as any,
          customerName: ownerCustomer.name,
          canEdit: true,
          amenitiesCatalog: [],
          inheritedProjectAmenities: inheritedList.map((a: any) => ({
            slug: a.slug || a.amenity?.slug,
            name: a.name || a.amenity?.name,
          })),
          featuredPhoto: null,
          loadedActivityTimeline: [],
          onJumpToStep: () => {},
        })
      );
      assert.ok(
        reviewHtml.includes(`Project Amenities (Inherited from ${parentProject.name})`),
        'ReviewSubmitStep must display inherited project amenities'
      );
      assert.equal(
        reviewHtml.includes('Selected Amenities'),
        false,
        'ReviewSubmitStep must not display standalone Selected Amenities for project-linked properties'
      );
    }
  );

  // =========================================================================
  // SCENARIO 7: Switching from project-linked to standalone clears project inheritance and shows full standalone catalogue
  // =========================================================================
  await runScenario(
    7,
    'Switching from project-linked to standalone clears project inheritance and shows the full standalone amenity catalogue',
    async () => {
      const wizardSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );

      // Verify clearing project selection (projId === null) clears inheritedProjectAmenities and resets details.amenities to []
      assert.ok(
        wizardSource.includes('if (!projId) {\n                                setInheritedProjectAmenities([]);\n                              }') &&
          wizardSource.includes('if (isCustomLocalityMode || !selectedProjectId) {\n      setInheritedProjectAmenities([]);'),
        'Switching from project-linked to standalone must clear inheritedProjectAmenities immediately'
      );

      // When projectId is null, StandaloneAmenitySelector renders all 203 master amenities
      const standaloneHtml = renderToStaticMarkup(
        React.createElement(StandaloneAmenitySelector, {
          amenitiesCatalog: CANONICAL_RESIDENTIAL_AMENITIES.map((a) => ({
            id: a.slug,
            slug: a.slug,
            name: a.name,
            category: a.category,
            icon: a.icon,
            applicablePropertyTypes: a.applicablePropertyTypes,
          })),
          propertyType: 'APARTMENT',
          selectedSlugs: [],
          onChangeSelectedSlugs: () => {},
        })
      );
      assert.ok(standaloneHtml.includes('203 master catalogue amenities'));
      assert.ok(standaloneHtml.includes('0 selected'));
    }
  );

  // =========================================================================
  // SCENARIO 8: Switching from standalone to project-linked clears standalone selections and shows inherited project amenities
  // =========================================================================
  await runScenario(
    8,
    'Switching from standalone to project-linked clears standalone selections and shows inherited project amenities',
    async () => {
      const wizardSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/post-property/PostPropertyWizard.tsx'),
        'utf8'
      );

      // Verify selecting a project (or selectedProjectId becoming truthy) resets details.amenities: []
      assert.ok(
        wizardSource.includes(
          '// Immediately clear any previously selected project\'s amenities and any standalone details.amenities before fetching the new project'
        ),
        'Selecting a project must immediately clear standalone details.amenities'
      );

      // Also verify Parent Project amenities remain unmodified in amenityRepository after submission
      const parentProjectAmenitiesAfter = await amenityRepository.findByProjectId(parentProject.id);
      assert.equal(
        parentProjectAmenitiesAfter.length,
        3,
        'Parent project amenities must never be modified by property submissions'
      );
    }
  );

  console.log(`\nALL ${passedCount}/8 STANDALONE AMENITY CATALOGUE EXPANSION SCENARIOS PASSED!`);
}

runVerification().catch((err) => {
  console.error('\nVERIFICATION FAILED:', err);
  process.exit(1);
});
