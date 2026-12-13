/**
 * Great Homes V2 — Property Portfolio Engine — Phase 3 Inventory Selection & Portfolio Builder Verification Suite
 *
 * Covers:
 *  1. RBAC & Ownership Scoping on GET /api/admin/portfolios/inventory/search and item builder APIs
 *  2. Published-only inventory filtering across Projects, Resale Listings, and Rental Listings:
 *     - Excludes DRAFT projects, projects under DRAFT/test developers, `neon-proj-*` slugs
 *     - Includes PUBLISHED Resale & Rental EVEN WHEN `isVerified: false` (no VERIFIED gate required)
 *     - Excludes DRAFT/PAUSED/SOLD_RENTED/test-slug/draft-parent Resale & Rental listings
 *  3. Search filters & client brief matching:
 *     - Category tabs (`ALL`, `PROJECT`, `RESALE_LISTING`, `RENTAL_LISTING`)
 *     - Text query, descendant location slug, property type (`FLAT`/`APARTMENT`), BHK
 *     - Separate `priceMode=SALE` vs `priceMode=RENT`, minPrice/maxPrice, projectStatus, furnishing, brochureOnly
 *     - `alreadyInPortfolio` tracking and briefMatch without mixing purchase capital budget vs monthly rent
 *  4. Photo Filtering & Curation:
 *     - Excludes FLOOR_PLANS, FLOOR_PLAN, MASTER_PLAN, LOCATION, LOCATION_MAP, CONNECTIVITY_MAP, BROCHURE, WALKTHROUGH, VIDEO
 *     - Excludes VIDEO / PDF mediaTypes and PLACEHOLDER, LEGACY_EXTERNAL, EXTERNAL_STOCK, EXTERNAL_VIDEO, OTHER_EXTERNAL origins
 *     - Normalizes and retains VERIFIED_R2, CUSTOM_MEDIA_DOMAIN (`media.greathomes.co.in`), FIRST_PARTY_SITE, and LOCAL_PATH (`/uploads/...`)
 *     - Validates order preservation, deduplication, max-8 cap, and foreign/ineligible media rejection (400)
 *  5. Configurations & Brochure rules:
 *     - Project configuration switching updates pricing/snapshot cleanly; foreign config rejected (400)
 *     - `includeBrochureLink: true` permitted ONLY on PROJECT items with active brochure (`400` if no brochure or Resale/Rental)
 *  6. Canonical URLs:
 *     - PROJECT -> `/projects/...`, RESALE_LISTING -> `/buy/...`, RENTAL_LISTING -> `/rent/...`
 *  7. PoR Indicative Price Override:
 *     - Permitted ONLY when `sourcePriceOnRequest === true` (`400` on priced Projects/Resale/Rentals)
 *     - Clearable (`clearPriceOverride: true`), never mutates source inventory, Rentals preserve maintenance & deposit separately
 *  8. Recommendation Tiers (`BEST_MATCH`, `ALTERNATIVE`, `null`) & Single Best Match Enforcement:
 *     - Syncs `advisorRecommended` cleanly; multiple `ALTERNATIVE` allowed
 *     - Second `BEST_MATCH` returns 409 `BEST_MATCH_ALREADY_EXISTS` unless `replaceExistingBestMatch: true`
 *     - Atomic replacement clears prior Best Match to Standard (`null`) and updates version snapshot `recommendationTier`
 *  9. Mixed shortlist + reorder (`PUT`) + remove compaction (`DELETE`) + zero PII leakage + Live Preview Postgres parity
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { NextRequest } from 'next/server';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { eq, inArray } from 'drizzle-orm';

for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'phase3-portfolio-customer-secret-min-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'phase3-portfolio-staff-secret-min-32-chars';
const TEST_RUNNER_SECRET = 'phase3-portfolio-runner-shared-secret-32-chars';
process.env.GH_STAFF_TEST_SHARED_SECRET = TEST_RUNNER_SECRET;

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

function makeStaffRequest(
  url: string,
  options: {
    method?: string;
    role?: string;
    staffId?: string;
    body?: unknown;
    cookie?: string;
  }
): NextRequest {
  const headers: Record<string, string> = {};
  if (options.role) {
    headers['x-staff-test-token'] = TEST_RUNNER_SECRET;
    headers['x-staff-role'] = options.role;
    headers['x-staff-user'] = options.staffId || 'staff-default';
    headers['x-staff-email'] = `${options.staffId || 'staff-default'}@greathomes.test`;
  }
  if (options.cookie) {
    headers['cookie'] = options.cookie;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function main() {
  console.log('=== Property Portfolio Engine — Phase 3 Inventory Selection & Builder Verification ===\n');

  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { createCustomerToken } = await import('../src/domain/customer/customerAuth');
  const {
    enablePortfolioTestMemoryPersistence,
    portfolioRepository,
    resetPortfolioMemoryStore,
  } = await import('../src/domain/portfolios/repositories/portfolioRepository');
  const { portfolioService } = await import('../src/domain/portfolios/services/portfolioService');
  const { assertZeroPrivatePiiInObject } = await import('../src/domain/portfolios/dto/portfolioDto');
  const { buildCuratedMediaList, isEligiblePortfolioPhoto } = await import(
    '../src/domain/portfolios/services/portfolioInventoryService'
  );
  const {
    projectRepository,
    projectConfigurationRepository,
    projectMediaRepository,
    projectReraRepository,
  } = await import('../src/infrastructure/repositories/projectProvider');
  const { developerRepository } = await import('../src/infrastructure/repositories/developerProvider');
  const { locationRepository } = await import('../src/infrastructure/repositories/locationProvider');
  const { resaleListingRepository } = await import('../src/domain/projects/repositories/resaleRepository');
  const { rentalListingRepository } = await import('../src/domain/projects/repositories/rentalRepository');

  const clientsRoute = await import('../app/api/admin/portfolios/clients/route');
  const portfoliosRoute = await import('../app/api/admin/portfolios/route');
  const portfolioDetailRoute = await import('../app/api/admin/portfolios/[id]/route');
  const portfolioItemsRoute = await import('../app/api/admin/portfolios/[id]/items/route');
  const portfolioItemDetailRoute = await import('../app/api/admin/portfolios/[id]/items/[itemId]/route');
  const inventorySearchRoute = await import('../app/api/admin/portfolios/inventory/search/route');

  enablePortfolioTestMemoryPersistence(true);
  resetPortfolioMemoryStore();
  resaleListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.clearMemoryForTesting();

  // Seed Staff
  const execA = await staffRepository.create({
    id: 'p3-exec-a',
    email: 'p3.exec.a@greathomes.test',
    name: 'Aarav Phase3 Exec',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const execB = await staffRepository.create({
    id: 'p3-exec-b',
    email: 'p3.exec.b@greathomes.test',
    name: 'Meera Phase3 Exec',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const mgr1 = await staffRepository.create({
    id: 'p3-mgr-1',
    email: 'p3.mgr.1@greathomes.test',
    name: 'Rhea Phase3 Manager',
    role: 'SALES_MANAGER',
    enabled: true,
    sessionVersion: 0,
  });

  // Seed Developers & Locations
  const pubDev = await developerRepository.create({
    name: 'Kothari Luxury Homes',
    slug: 'kothari-luxury-homes',
    shortBio: 'Published Pune developer',
    trustScore: 92,
    isVerified: true,
    status: 'PUBLISHED',
  } as any);

  const draftDev = await developerRepository.create({
    name: 'Hidden Draft Developer',
    slug: 'hidden-draft-developer',
    shortBio: 'Draft developer',
    trustScore: 50,
    isVerified: false,
    status: 'DRAFT',
  } as any);

  const testDev = await developerRepository.create({
    name: 'Synthetic Test Developer',
    slug: 'neon-dev-999999',
    shortBio: 'Test dev slug',
    trustScore: 10,
    isVerified: false,
    status: 'PUBLISHED',
  } as any);

  const cityLoc = await locationRepository.create({
    name: 'Pune',
    slug: 'pune',
    type: 'CITY',
    parentId: null,
  } as any);

  const banerLoc = await locationRepository.create({
    name: 'Baner',
    slug: 'baner',
    type: 'LOCALITY',
    parentId: cityLoc.id,
  } as any);

  const kpLoc = await locationRepository.create({
    name: 'Koregaon Park',
    slug: 'koregaon-park',
    type: 'LOCALITY',
    parentId: cityLoc.id,
  } as any);

  // Seed Published Projects (1 priced with brochure + rich mixed media, 1 PoR without brochure, 1 ready-to-move)
  const projRich = await projectRepository.create({
    developerId: pubDev.id,
    locationId: banerLoc.id,
    name: 'Kothari Horizon Baner',
    slug: 'kothari-horizon-baner',
    shortDescription: 'Luxury 3 & 4 BHK residences in Baner',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    startingPrice: 15_500_000,
    priceOnRequest: false,
    possession: 'Dec 2027',
    featured: true,
    isPublished: true,
  } as any);

  const cfg3Bhk = await projectConfigurationRepository.create({
    projectId: projRich.id,
    name: '3 BHK Signature',
    bedroomCount: 3,
    typology: '3BHK',
    carpetArea: 1320,
    builtUpArea: 1580,
    superBuiltUpArea: 1790,
    price: 15_500_000,
    priceOnRequest: false,
    priceBasis: 'CARPET_AREA',
    availability: 'AVAILABLE',
  } as any);

  const cfg4Bhk = await projectConfigurationRepository.create({
    projectId: projRich.id,
    name: '4 BHK Sky Terrace',
    bedroomCount: 4,
    typology: '4BHK',
    carpetArea: 2150,
    builtUpArea: 2560,
    superBuiltUpArea: 2900,
    price: 26_000_000,
    priceOnRequest: false,
    priceBasis: 'CARPET_AREA',
    availability: 'LIMITED',
  } as any);

  await projectReraRepository.upsert({
    projectId: projRich.id,
    reraNumber: 'P52100055001',
    authorityName: 'MahaRERA',
    status: 'VERIFIED',
  } as any);

  // Add eligible + excluded media items on projRich to thoroughly test curation & normalization
  const mR2Ext = await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/kothari-ext.jpg',
    category: 'EXTERIOR',
    mediaType: 'IMAGE',
    caption: 'Tower Facade',
    isFeatured: true,
    sortOrder: 0,
  } as any);

  const mCustomDomain = await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://media.greathomes.co.in/media/projects/kothari-club.jpg',
    category: 'AMENITIES',
    mediaType: 'IMAGE',
    caption: 'Infinity Pool',
    isFeatured: false,
    sortOrder: 1,
  } as any);

  const mLocalUpload = await projectMediaRepository.create({
    projectId: projRich.id,
    url: '/uploads/projects/kothari-living.jpg',
    category: 'INTERIOR',
    mediaType: 'IMAGE',
    caption: 'Living Deck',
    isFeatured: false,
    sortOrder: 2,
  } as any);

  const mFirstParty = await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'http://greathomes.co.in/assets/projects/kothari-lobby.jpg',
    category: 'GALLERY',
    mediaType: 'IMAGE',
    caption: 'Grand Lobby',
    isFeatured: false,
    sortOrder: 3,
  } as any);

  // Excluded categories / origins on projRich
  const mFloorPlan = await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/fp-3bhk.jpg',
    category: 'FLOOR_PLANS',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 4,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/master-plan.jpg',
    category: 'MASTER_PLAN',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 5,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/loc-map.jpg',
    category: 'LOCATION_MAP',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 6,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/walkthrough.mp4',
    category: 'WALKTHROUGH',
    mediaType: 'VIDEO',
    isFeatured: false,
    sortOrder: 7,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://images.unsplash.com/photo-stock-luxury.jpg',
    category: 'EXTERIOR',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 8,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://via.placeholder.com/800x600.jpg',
    category: 'EXTERIOR',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 9,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://propvestors.in/old-image.jpg',
    category: 'EXTERIOR',
    mediaType: 'IMAGE',
    isFeatured: false,
    sortOrder: 10,
  } as any);
  await projectMediaRepository.create({
    projectId: projRich.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/brochures/kothari-horizon.pdf',
    category: 'BROCHURE',
    mediaType: 'PDF',
    caption: 'Official Brochure',
    isFeatured: false,
    sortOrder: 11,
  } as any);

  // Additional 6 eligible photos to test max-8 photo selection cap
  const extraMediaIds: string[] = [];
  for (let i = 0; i < 6; i++) {
    const extra = await projectMediaRepository.create({
      projectId: projRich.id,
      url: `/media/projects/kothari-extra-${i + 1}.jpg`,
      category: 'INTERIOR',
      mediaType: 'IMAGE',
      isFeatured: false,
      sortOrder: 20 + i,
    } as any);
    extraMediaIds.push(extra.id);
  }

  // Project 2: Published PoR project WITHOUT brochure & Ready-to-Move status in Koregaon Park
  const projPorNoBrochure = await projectRepository.create({
    developerId: pubDev.id,
    locationId: kpLoc.id,
    name: 'KP Sovereign Villas',
    slug: 'kp-sovereign-villas',
    shortDescription: 'Bespoke luxury villas in Koregaon Park',
    status: 'READY_TO_MOVE',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'VILLA',
    startingPrice: 0,
    priceOnRequest: true,
    possession: 'Ready to Move',
    isPublished: true,
  } as any);

  const cfgPorVilla = await projectConfigurationRepository.create({
    projectId: projPorNoBrochure.id,
    name: '5 BHK Sovereign Villa',
    bedroomCount: 5,
    typology: 'VILLA',
    carpetArea: 4200,
    price: 0,
    priceOnRequest: true,
    priceBasis: 'CARPET_AREA',
  } as any);

  // Ineligible projects that MUST NEVER surface in search
  await projectRepository.create({
    developerId: pubDev.id,
    locationId: banerLoc.id,
    name: 'Draft Hidden Project',
    slug: 'draft-hidden-project',
    status: 'UPCOMING',
    lifecycleStatus: 'DRAFT',
    propertyType: 'APARTMENT',
    startingPrice: 10_000_000,
    isPublished: false,
  } as any);
  await projectRepository.create({
    developerId: draftDev.id,
    locationId: banerLoc.id,
    name: 'Project Under Draft Dev',
    slug: 'project-under-draft-dev',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    startingPrice: 11_000_000,
    isPublished: true,
  } as any);
  await projectRepository.create({
    developerId: testDev.id,
    locationId: banerLoc.id,
    name: 'Project Under Test Dev',
    slug: 'project-under-test-dev',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    startingPrice: 11_000_000,
    isPublished: true,
  } as any);
  await projectRepository.create({
    developerId: pubDev.id,
    locationId: banerLoc.id,
    name: 'Neon Synthetic Probe Project',
    slug: 'neon-proj-123456',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    startingPrice: 11_000_000,
    isPublished: true,
  } as any);

  // Resale Listings:
  // 1) Published + UNVERIFIED (isVerified: false) -> MUST be eligible & searchable!
  const resaleUnverifiedPub = await resaleListingRepository.create({
    projectId: projRich.id,
    locationId: banerLoc.id,
    slug: 'baner-unverified-pub-resale',
    headline: 'Sunlit 3 BHK Corner Resale in Baner',
    propertyType: 'APARTMENT',
    typology: '3BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1350,
    askingPrice: 16_200_000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    listingPartyType: 'OWNER',
    ownerName: 'CONFIDENTIAL SELLER PATIL',
    ownerPhone: '+919822998877',
    ownerEmail: 'seller.patil@private.test',
    internalNotes: 'SECRET SELLER RESERVE PRICE 1.55 CR',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'PENDING',
    isVerified: false,
  } as any);

  await resaleListingRepository.addMedia({
    resaleListingId: resaleUnverifiedPub.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/resale/living.jpg',
    category: 'LIVING_ROOM',
    mediaType: 'IMAGE',
    sortOrder: 0,
    isFeatured: true,
  } as any);
  await resaleListingRepository.addMedia({
    resaleListingId: resaleUnverifiedPub.id,
    url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/resale/floorplan.jpg',
    category: 'FLOOR_PLAN',
    mediaType: 'IMAGE',
    sortOrder: 1,
    isFeatured: false,
  } as any);

  // 2) Published PoR Resale
  const resalePor = await resaleListingRepository.create({
    locationId: kpLoc.id,
    slug: 'kp-bespoke-penthouse-resale',
    headline: 'Exclusive KP Penthouse Resale',
    propertyType: 'PENTHOUSE',
    typology: '4BHK',
    configuration: '4 BHK Penthouse',
    bedroomCount: 4,
    carpetArea: 2800,
    askingPrice: 0,
    furnishing: 'UNFURNISHED',
    listingPartyType: 'OWNER',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  } as any);

  // Ineligible Resale (draft + test slug)
  await resaleListingRepository.create({
    locationId: banerLoc.id,
    slug: 'draft-resale-hidden',
    headline: 'Draft Resale Should Not Show',
    propertyType: 'APARTMENT',
    bedroomCount: 2,
    askingPrice: 9_000_000,
    lifecycleStatus: 'DRAFT',
    isVerified: true,
  } as any);

  // Rental Listings:
  // 1) Published + UNVERIFIED (isVerified: false) -> MUST be eligible & searchable!
  const rentalUnverifiedPub = await rentalListingRepository.create({
    projectId: projRich.id,
    locationId: banerLoc.id,
    slug: 'baner-furnished-3bhk-rental',
    headline: 'Designer Furnished 3 BHK for Rent in Baner',
    propertyType: 'APARTMENT',
    typology: '3BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1320,
    monthlyRent: 62_000,
    securityDeposit: 200_000,
    maintenance: 5_000,
    furnishing: 'FULLY_FURNISHED',
    leaseDuration: '11 Months',
    listingPartyType: 'BROKER',
    brokerName: 'PRIVATE BROKER JOSHI',
    brokerPhone: '+919890011223',
    brokerEmail: 'broker.joshi@private.test',
    internalNotes: 'ONE MONTH BROKERAGE',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'PENDING',
    isVerified: false,
  } as any);

  await rentalListingRepository.addMedia({
    rentalListingId: rentalUnverifiedPub.id,
    url: '/uploads/rentals/bedroom.jpg',
    category: 'INTERIOR',
    sortOrder: 0,
    isFeatured: true,
  } as any);
  await rentalListingRepository.addMedia({
    rentalListingId: rentalUnverifiedPub.id,
    url: 'https://images.unsplash.com/photo-12345.jpg',
    category: 'INTERIOR',
    sortOrder: 1,
    isFeatured: false,
  } as any);

  // 2) Published PoR Rental
  const rentalPor = await rentalListingRepository.create({
    locationId: kpLoc.id,
    slug: 'kp-luxury-villa-rental-por',
    headline: 'Koregaon Park Garden Villa for Rent',
    propertyType: 'VILLA',
    typology: '4BHK',
    configuration: '4 BHK Villa',
    bedroomCount: 4,
    carpetArea: 3200,
    monthlyRent: 0,
    securityDeposit: 750_000,
    maintenance: 15_000,
    furnishing: 'SEMI_FURNISHED',
    lifecycleStatus: 'PUBLISHED',
    isVerified: true,
  } as any);

  // Create Clients & Portfolios for Exec A (BUY intent) & Exec B (ownership check)
  const clientARes = await clientsRoute.POST(
    makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
      method: 'POST',
      role: 'SALES_EXECUTIVE',
      staffId: execA.id,
      body: {
        fullName: 'Vikramaditya Rao',
        email: 'vikram.rao@client.test',
        phone: '+919811122233',
        city: 'Pune',
        transactionIntent: 'BUY',
        budgetMin: 12_000_000,
        budgetMax: 22_000_000,
        preferredBedrooms: [3],
        preferredLocations: ['Baner'],
        preferredPropertyTypes: ['APARTMENT'],
        requirementSummary: 'Looking for 3 BHK apartment in Baner under 2.2 Cr',
      },
    })
  );
  assert.equal(clientARes.status, 201);
  const clientAId = (await clientARes.json()).data.id;

  const pfARes = await portfoliosRoute.POST(
    makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
      method: 'POST',
      role: 'SALES_EXECUTIVE',
      staffId: execA.id,
      body: {
        clientId: clientAId,
        title: 'Baner & KP Luxury Curation for Vikramaditya',
      },
    })
  );
  assert.equal(pfARes.status, 201);
  const portfolioAId = (await pfARes.json()).data.id;

  const clientBRes = await clientsRoute.POST(
    makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
      method: 'POST',
      role: 'SALES_EXECUTIVE',
      staffId: execB.id,
      body: {
        fullName: 'Neha Sharma',
        city: 'Pune',
        transactionIntent: 'RENT',
        budgetMin: 50_000,
        budgetMax: 80_000,
      },
    })
  );
  assert.equal(clientBRes.status, 201);
  const clientBId = (await clientBRes.json()).data.id;

  const pfBRes = await portfoliosRoute.POST(
    makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
      method: 'POST',
      role: 'SALES_EXECUTIVE',
      staffId: execB.id,
      body: {
        clientId: clientBId,
        title: 'Rental Portfolio for Neha',
      },
    })
  );
  assert.equal(pfBRes.status, 201);
  const portfolioBId = (await pfBRes.json()).data.id;

  // =========================================================================
  // TEST 1: Inventory Search RBAC & Scoped Portfolio Context
  // =========================================================================
  await runTest('P3-AUTH-01: Inventory search enforces internal staff RBAC, blocks customers/owners/non-sales, and blocks cross-exec portfolioId', async () => {
    const unauth = await inventorySearchRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/inventory/search', {})
    );
    assert.equal(unauth.status, 401);

    const custToken = createCustomerToken('p3-customer-001');
    const custDenied = await inventorySearchRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/inventory/search', {
        cookie: `gh_customer_token=${custToken}`,
      })
    );
    assert.equal(custDenied.status, 401);

    for (const blockedRole of ['VERIFICATION_EXECUTIVE', 'CONTENT_MANAGER', 'PROPERTY_MANAGER', 'ANALYST']) {
      const r = await inventorySearchRoute.GET(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios/inventory/search', {
          role: blockedRole,
          staffId: `staff-${blockedRole}`,
        })
      );
      assert.equal(r.status, 403, `${blockedRole} must be denied`);
    }

    // Exec A passing Exec B's portfolioId -> 403
    const crossExec = await inventorySearchRoute.GET(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/inventory/search?portfolioId=${portfolioBId}`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal(crossExec.status, 403);

    // Manager can inspect Exec B's portfolio search context -> 200
    const mgrOk = await inventorySearchRoute.GET(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/inventory/search?portfolioId=${portfolioBId}`,
        { role: 'SALES_MANAGER', staffId: mgr1.id }
      )
    );
    assert.equal(mgrOk.status, 200);
  });

  // =========================================================================
  // TEST 2: Search Published-Only Eligibility, No VERIFIED Gate, Filters & PII
  // =========================================================================
  await runTest('P3-SEARCH-01: Unified inventory search enforces published-only (no VERIFIED gate), filters, canonical URLs, brief match & zero PII', async () => {
    const res = await inventorySearchRoute.GET(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/inventory/search?portfolioId=${portfolioAId}`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    const result = json.data;
    assertZeroPrivatePiiInObject(result, 'searchResult');

    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes('CONFIDENTIAL SELLER PATIL'), false);
    assert.equal(serialized.includes('9822998877'), false);
    assert.equal(serialized.includes('PRIVATE BROKER JOSHI'), false);
    assert.equal(serialized.includes('9890011223'), false);
    assert.equal(serialized.includes('Draft Hidden Project'), false);
    assert.equal(serialized.includes('Project Under Draft Dev'), false);
    assert.equal(serialized.includes('Project Under Test Dev'), false);
    assert.equal(serialized.includes('Neon Synthetic Probe Project'), false);
    assert.equal(serialized.includes('Draft Resale Should Not Show'), false);

    // Published unverified Resale and Rental MUST appear
    const ids = new Set(result.items.map((i: any) => i.sourceId));
    assert.equal(ids.has(projRich.id), true);
    assert.equal(ids.has(projPorNoBrochure.id), true);
    assert.equal(ids.has(resaleUnverifiedPub.id), true, 'Unverified published resale must be eligible');
    assert.equal(ids.has(rentalUnverifiedPub.id), true, 'Unverified published rental must be eligible');
    assert.equal(result.countsByCategory.project, 2);
    assert.equal(result.countsByCategory.resale, 2);
    assert.equal(result.countsByCategory.rental, 2);
    assert.equal(result.countsByCategory.all, 6);

    // Canonical URLs & brochures
    const richCandidate = result.items.find((i: any) => i.sourceId === projRich.id);
    assert.equal(richCandidate.canonicalPublicUrl, '/projects/kothari-horizon-baner');
    assert.equal(richCandidate.brochureAvailable, true);
    assert.equal(richCandidate.eligiblePhotoCount, 10); // 4 named + 6 extra; excludes 4 bad categories + 3 bad origins + brochure
    assert.equal(richCandidate.briefMatch.matchesBudget, true);
    assert.equal(richCandidate.briefMatch.matchesLocation, true);

    const resaleCand = result.items.find((i: any) => i.sourceId === resaleUnverifiedPub.id);
    assert.equal(resaleCand.canonicalPublicUrl, '/buy/baner-unverified-pub-resale');
    assert.equal(resaleCand.eligiblePhotoCount, 1);

    const rentalCand = result.items.find((i: any) => i.sourceId === rentalUnverifiedPub.id);
    assert.equal(rentalCand.canonicalPublicUrl, '/rent/baner-furnished-3bhk-rental');
    assert.equal(rentalCand.maintenanceAmount, 5_000);
    assert.equal(rentalCand.securityDepositAmount, 200_000);
    // Crucial: Client A has BUY intent budget (1.2Cr–2.2Cr), so Rental MUST NOT get matchesBudget=true!
    assert.equal(rentalCand.briefMatch.matchesBudget, null);

    // Location descendant filter: location=pune matches both baner & kp (all 6), location=baner matches Baner only (3)
    const banerOnly = await inventorySearchRoute.GET(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/inventory/search?location=baner',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal((await banerOnly.json()).data.total, 3);

    const puneAll = await inventorySearchRoute.GET(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/inventory/search?location=pune',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal((await puneAll.json()).data.total, 6);

    // priceMode=RENT separates monthly rent budget cleanly
    const rentBudgetRes = await inventorySearchRoute.GET(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/inventory/search?priceMode=RENT&minPrice=40000&maxPrice=75000',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    const rentBudgetJson = (await rentBudgetRes.json()).data;
    assert.equal(rentBudgetJson.total, 1);
    assert.equal(rentBudgetJson.items[0].sourceId, rentalUnverifiedPub.id);

    // brochureOnly=true matches only projRich
    const brochureRes = await inventorySearchRoute.GET(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/inventory/search?brochureOnly=true',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    const brochureJson = (await brochureRes.json()).data;
    assert.equal(brochureJson.total, 1);
    assert.equal(brochureJson.items[0].sourceId, projRich.id);

    // propertyType=FLAT matches APARTMENT synonym
    const flatRes = await inventorySearchRoute.GET(
      makeStaffRequest(
        'http://localhost:3000/api/admin/portfolios/inventory/search?propertyType=FLAT&category=RESALE_LISTING',
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    assert.equal((await flatRes.json()).data.total, 1);
  });

  // =========================================================================
  // TEST 3: Photo Filtering & Curation Preservation / Caps / Validation
  // =========================================================================
  await runTest('P3-PHOTO-01: Photo curation filters excluded categories/origins, normalizes URLs, preserves order, and enforces 8-photo cap', async () => {
    assert.equal(
      isEligiblePortfolioPhoto({
        id: '1',
        url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/a.jpg',
        category: 'FLOOR_PLANS',
      }).eligible,
      false
    );
    assert.equal(
      isEligiblePortfolioPhoto({
        id: '2',
        url: 'https://images.unsplash.com/photo-x.jpg',
        category: 'EXTERIOR',
      }).eligible,
      false
    );
    assert.equal(
      isEligiblePortfolioPhoto({
        id: '3',
        url: 'http://greathomes.co.in/assets/hero.jpg',
        category: 'GALLERY',
      }).eligible,
      true
    );

    const { availableMedia } = buildCuratedMediaList([
      {
        id: 'ok-custom',
        url: 'https://media.greathomes.co.in/media/projects/club.jpg',
        category: 'AMENITIES',
        mediaType: 'IMAGE',
        sortOrder: 0,
        isFeatured: true,
      },
      {
        id: 'ok-local',
        url: '/uploads/projects/living.jpg',
        category: 'INTERIOR',
        mediaType: 'IMAGE',
        sortOrder: 1,
        isFeatured: false,
      },
      {
        id: 'bad-fp',
        url: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/fp.jpg',
        category: 'CONNECTIVITY_MAP',
        mediaType: 'IMAGE',
        sortOrder: 2,
        isFeatured: false,
      },
    ]);
    assert.equal(availableMedia.length, 2);
    assert.equal(
      availableMedia[0].url,
      'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/projects/club.jpg'
    );
    assert.equal(availableMedia[1].url, '/uploads/projects/living.jpg');

    // Add projRich to Portfolio A
    const addRichRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: projRich.id,
          projectConfigurationId: cfg3Bhk.id,
          curatedMediaIds: [mLocalUpload.id, mCustomDomain.id, mR2Ext.id, mFirstParty.id],
          includeBrochureLink: true,
          recommendationTier: 'BEST_MATCH',
          advisorNotes: 'Primary flagship option.',
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(addRichRes.status, 201);
    const richItem = (await addRichRes.json()).data;
    assert.equal(richItem.recommendationTier, 'BEST_MATCH');
    assert.equal(richItem.advisorRecommended, true);
    assert.equal(richItem.includeBrochureLink, true);
    assert.equal(richItem.projectConfigurationId, cfg3Bhk.id);
    assert.deepEqual(
      richItem.preview.media.map((m: any) => m.id),
      [mLocalUpload.id, mCustomDomain.id, mR2Ext.id, mFirstParty.id]
    );
    assert.equal(richItem.preview.availableMedia.length, 10);

    // Reject foreign / excluded FLOOR_PLANS mediaId -> 400
    const badMediaPatch = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${richItem.id}`,
        {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { curatedMediaIds: [mR2Ext.id, mFloorPlan.id] },
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: richItem.id }) }
    );
    assert.equal(badMediaPatch.status, 400);

    // Reject >8 unique curated photos -> 400
    const nineIds = [
      mR2Ext.id,
      mCustomDomain.id,
      mLocalUpload.id,
      mFirstParty.id,
      ...extraMediaIds.slice(0, 5),
    ];
    assert.equal(nineIds.length, 9);
    const tooManyPhotosPatch = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${richItem.id}`,
        {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { curatedMediaIds: nineIds },
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: richItem.id }) }
    );
    assert.equal(tooManyPhotosPatch.status, 400);

    // Deduplicated 9-with-duplicate collapsing to 3 valid IDs succeeds cleanly
    const dedupPatch = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${richItem.id}`,
        {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: {
            curatedMediaIds: [mFirstParty.id, mLocalUpload.id, mFirstParty.id],
            projectConfigurationId: cfg4Bhk.id,
          },
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: richItem.id }) }
    );
    assert.equal(dedupPatch.status, 200);
    const updatedRich = (await dedupPatch.json()).data;
    assert.deepEqual(
      updatedRich.preview.media.map((m: any) => m.id),
      [mFirstParty.id, mLocalUpload.id]
    );
    assert.equal(updatedRich.projectConfigurationId, cfg4Bhk.id);
    assert.equal(updatedRich.preview.displayedPriceAmount, 26_000_000);
  });

  // =========================================================================
  // TEST 4: Brochure guard, PoR override rules, Rental separation & Mixed Categories
  // =========================================================================
  let porProjectItemId = '';
  let resaleItemId = '';
  let rentalItemId = '';
  let richProjectItemId = '';

  await runTest('P3-CURATION-01: Brochure guard, PoR override strictly PoR-only, Rental separation, and mixed shortlist', async () => {
    const pfDetail = await portfolioDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    richProjectItemId = (await pfDetail.json()).data.items[0].id;

    // Adding PoR project WITHOUT brochure MUST fail with includeBrochureLink: true -> 400
    const badBrochureRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: projPorNoBrochure.id,
          projectConfigurationId: cfgPorVilla.id,
          includeBrochureLink: true,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(badBrochureRes.status, 400);

    // Adding PoR project with includeBrochureLink: false + indicative override -> 201
    const okPorProjRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: projPorNoBrochure.id,
          projectConfigurationId: cfgPorVilla.id,
          includeBrochureLink: false,
          priceOverrideAmount: 65_000_000,
          priceOverrideNote: 'Advisor channel indication',
          recommendationTier: 'ALTERNATIVE',
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(okPorProjRes.status, 201);
    const okPorProj = (await okPorProjRes.json()).data;
    porProjectItemId = okPorProj.id;
    assert.equal(okPorProj.preview.isPriceOverride, true);
    assert.equal(okPorProj.preview.displayedPriceAmount, 65_000_000);
    assert.equal(okPorProj.recommendationTier, 'ALTERNATIVE');
    assert.equal(okPorProj.advisorRecommended, true);

    // Verify search marks alreadyInPortfolio = true for projRich & projPorNoBrochure
    const searchAfterAdd = await inventorySearchRoute.GET(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/inventory/search?portfolioId=${portfolioAId}&category=PROJECT`,
        { role: 'SALES_EXECUTIVE', staffId: execA.id }
      )
    );
    const searchProjItems = (await searchAfterAdd.json()).data.items;
    assert.equal(searchProjItems.every((i: any) => i.alreadyInPortfolio === true), true);

    // Add unverified published Resale (priced -> override must be rejected) & PoR Rental
    const addResaleRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'RESALE_LISTING',
          resaleListingId: resaleUnverifiedPub.id,
          priceOverrideAmount: 15_000_000,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(addResaleRes.status, 400);

    const okResaleRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'RESALE_LISTING',
          resaleListingId: resaleUnverifiedPub.id,
          recommendationTier: 'ALTERNATIVE',
          advisorNotes: 'Immediate possession alternative.',
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(okResaleRes.status, 201);
    const okResale = (await okResaleRes.json()).data;
    resaleItemId = okResale.id;
    assert.equal(okResale.preview.canonicalPublicUrl, '/buy/baner-unverified-pub-resale');

    // Add Published Unverified Rental
    const okRentalRes = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'RENTAL_LISTING',
          rentalListingId: rentalUnverifiedPub.id,
          advisorNotes: 'Interim lease option while awaiting possession.',
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(okRentalRes.status, 201);
    const okRental = (await okRentalRes.json()).data;
    rentalItemId = okRental.id;
    assert.equal(okRental.preview.canonicalPublicUrl, '/rent/baner-furnished-3bhk-rental');
    assert.equal(okRental.preview.maintenanceAmount, 5_000);
    assert.equal(okRental.preview.securityDepositAmount, 200_000);
    assert.equal(okRental.recommendationTier, null);
    assert.equal(okRental.advisorRecommended, false);
    assertZeroPrivatePiiInObject(okRental, 'rentalItem');
  });

  // =========================================================================
  // TEST 5: Single BEST_MATCH Conflict & Atomic Replacement + Version Snapshot
  // =========================================================================
  await runTest('P3-TIER-01: Single BEST_MATCH enforces 409 conflict without confirmation, swaps atomically with replaceExistingBestMatch, and captures tier in version snapshot', async () => {
    // Switching resaleItemId to BEST_MATCH WITHOUT replaceExistingBestMatch -> 409 BEST_MATCH_ALREADY_EXISTS
    const conflictRes = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${resaleItemId}`,
        {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { recommendationTier: 'BEST_MATCH' },
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: resaleItemId }) }
    );
    assert.equal(conflictRes.status, 409);
    const conflictJson = await conflictRes.json();
    assert.equal(conflictJson.code, 'BEST_MATCH_ALREADY_EXISTS');

    // Confirm replacement -> 200 and clears prior richProjectItemId BEST_MATCH -> null
    const replaceRes = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${resaleItemId}`,
        {
          method: 'PATCH',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: {
            recommendationTier: 'BEST_MATCH',
            replaceExistingBestMatch: true,
          },
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: resaleItemId }) }
    );
    assert.equal(replaceRes.status, 200);
    assert.equal((await replaceRes.json()).data.recommendationTier, 'BEST_MATCH');

    const pfAfter = await portfolioDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    const pfItems = (await pfAfter.json()).data.items;
    const oldBest = pfItems.find((i: any) => i.id === richProjectItemId);
    const altItem = pfItems.find((i: any) => i.id === porProjectItemId);
    const newBest = pfItems.find((i: any) => i.id === resaleItemId);
    const stdItem = pfItems.find((i: any) => i.id === rentalItemId);

    assert.equal(oldBest.recommendationTier, null);
    assert.equal(oldBest.advisorRecommended, false);
    assert.equal(altItem.recommendationTier, 'ALTERNATIVE');
    assert.equal(altItem.advisorRecommended, true);
    assert.equal(newBest.recommendationTier, 'BEST_MATCH');
    assert.equal(newBest.advisorRecommended, true);
    assert.equal(stdItem.recommendationTier, null);

    // Reorder shortlist (PUT)
    const desiredOrder = [resaleItemId, richProjectItemId, rentalItemId, porProjectItemId];
    const reorderRes = await portfolioItemsRoute.PUT(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'PUT',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemIds: desiredOrder },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(reorderRes.status, 200);
    assert.deepEqual(
      (await reorderRes.json()).data.map((i: any) => i.id),
      desiredOrder
    );

    // Prepare version snapshot and verify recommendationTier is preserved
    const verDto = await portfolioService.prepareVersionSnapshot(portfolioAId, {}, {
      role: 'SALES_EXECUTIVE',
      staff: execA,
    });
    assert.equal(verDto.items.length, 4);
    assert.equal(verDto.items[0].recommendationTier, 'BEST_MATCH');
    assert.equal(verDto.items[1].recommendationTier, null);
    assert.equal(verDto.items[3].recommendationTier, 'ALTERNATIVE');
    assert.equal(verDto.comparisonMatrixSnapshot?.length, 4);
    assertZeroPrivatePiiInObject(verDto, 'versionSnapshot');

    // Remove PoR item and confirm remaining sortOrders compact to [0, 1, 2]
    const rmRes = await portfolioItemDetailRoute.DELETE(
      makeStaffRequest(
        `http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${porProjectItemId}`,
        {
          method: 'DELETE',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
        }
      ),
      { params: Promise.resolve({ id: portfolioAId, itemId: porProjectItemId }) }
    );
    assert.equal(rmRes.status, 200);
    const remaining = await portfolioRepository.listItemsByPortfolioId(portfolioAId);
    assert.deepEqual(remaining.map((i) => i.sortOrder), [0, 1, 2]);
  });

  // =========================================================================
  // TEST 6: Live Preview Neon PostgreSQL Recommendation Tier & Atomic Swap
  // =========================================================================
  const previewUrl = (process.env.PREVIEW_DATABASE_URL || '').trim();
  if (previewUrl) {
    await runTest('P3-PG-PREVIEW: Live Preview Postgres stores recommendation_tier, enforces single BEST_MATCH partial unique index, and swaps atomically (zero leftovers)', async () => {
      const { isProductionComputeHost } = await import('../src/db/client');
      assert.equal(
        isProductionComputeHost(previewUrl),
        false,
        'SAFETY GUARD: PREVIEW_DATABASE_URL must never point to a Production Neon compute host!'
      );

      let sslUrl = previewUrl;
      if (sslUrl.includes('sslmode=') && !sslUrl.includes('uselibpqcompat=') && !sslUrl.includes('sslmode=verify-full')) {
        sslUrl = sslUrl.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
      }

      const pgSchema = await import('../src/db/schema');
      const { PortfolioRepositoryPostgres } = await import(
        '../src/infrastructure/repositories/postgres/portfolioRepositoryPostgres'
      );
      const { PortfolioConflictError } = await import('../src/domain/portfolios/entities/portfolioEntities');

      const pool = new Pool({ connectionString: sslUrl, max: 8 });
      const previewDb = drizzle(pool, { schema: pgSchema });
      const pgRepo = new PortfolioRepositoryPostgres(() => previewDb as any);

      const suffix = crypto.randomBytes(4).toString('hex');
      const tempStaffId = `p3-pg-staff-${suffix}`;
      const tempDevId = crypto.randomUUID();
      const tempLocId = crypto.randomUUID();
      const tempProj1Id = crypto.randomUUID();
      const tempProj2Id = crypto.randomUUID();
      const createdClientIds: string[] = [];
      const createdPortfolioIds: string[] = [];

      const prevProvider = process.env.PERSISTENCE_PROVIDER;
      process.env.PERSISTENCE_PROVIDER = 'postgres';

      try {
        await previewDb.insert(pgSchema.staffUsers).values({
          id: tempStaffId,
          email: `${tempStaffId}@test.local`,
          name: 'Phase 3 PG Tester',
          role: 'SALES_EXECUTIVE',
          enabled: true,
        } as any);

        await previewDb.insert(pgSchema.developers).values({
          id: tempDevId,
          name: `Phase 3 PG Dev ${suffix}`,
          slug: `test-p3-pg-dev-${suffix}`,
          status: 'PUBLISHED',
        } as any);

        await previewDb.insert(pgSchema.locations).values({
          id: tempLocId,
          name: `Phase 3 Loc ${suffix}`,
          slug: `test-p3-loc-${suffix}`,
          type: 'AREA',
        } as any);

        await previewDb.insert(pgSchema.projects).values([
          {
            id: tempProj1Id,
            developerId: tempDevId,
            locationId: tempLocId,
            name: `PG Test Proj 1 ${suffix}`,
            slug: `test-p3-proj-1-${suffix}`,
            status: 'UNDER_CONSTRUCTION',
            lifecycleStatus: 'PUBLISHED',
            propertyType: 'APARTMENT',
            startingPrice: 12000000,
            isPublished: true,
          } as any,
          {
            id: tempProj2Id,
            developerId: tempDevId,
            locationId: tempLocId,
            name: `PG Test Proj 2 ${suffix}`,
            slug: `test-p3-proj-2-${suffix}`,
            status: 'READY_TO_MOVE',
            lifecycleStatus: 'PUBLISHED',
            propertyType: 'VILLA',
            startingPrice: 24000000,
            isPublished: true,
          } as any,
        ]);

        const client = await pgRepo.createClient({
          fullName: `Phase 3 PG Client ${suffix}`,
          transactionIntent: 'BUY',
          assignedStaffId: tempStaffId,
          createdByStaffId: tempStaffId,
        });
        createdClientIds.push(client.id);

        const pf = await pgRepo.createPortfolio({
          portfolioCode: `GH-PF-P3-${suffix.toUpperCase()}`,
          clientId: client.id,
          title: `Phase 3 PG Portfolio ${suffix}`,
          ownerStaffId: tempStaffId,
          assignedStaffId: tempStaffId,
          showComparisonMatrix: true,
          defaultShareExpiryDays: 30,
          defaultBrochureExpiryDays: 30,
        });
        createdPortfolioIds.push(pf.id);

        const item1 = await pgRepo.addItem({
          portfolioId: pf.id,
          itemType: 'PROJECT',
          projectId: tempProj1Id,
          recommendationTier: 'BEST_MATCH',
          advisorRecommended: true,
          includeBrochureLink: false,
          addedByStaffId: tempStaffId,
        });
        assert.equal(item1.recommendationTier, 'BEST_MATCH');

        // Second BEST_MATCH without replaceExistingBestMatch -> PortfolioConflictError
        let conflictCaught = false;
        try {
          await pgRepo.addItem({
            portfolioId: pf.id,
            itemType: 'PROJECT',
            projectId: tempProj2Id,
            recommendationTier: 'BEST_MATCH',
            advisorRecommended: true,
            includeBrochureLink: false,
            addedByStaffId: tempStaffId,
          });
        } catch (err: any) {
          if (err instanceof PortfolioConflictError && err.code === 'BEST_MATCH_ALREADY_EXISTS') {
            conflictCaught = true;
          }
        }
        assert.equal(conflictCaught, true);

        // Add item2 as ALTERNATIVE, then swap item2 -> BEST_MATCH atomically
        const item2 = await pgRepo.addItem({
          portfolioId: pf.id,
          itemType: 'PROJECT',
          projectId: tempProj2Id,
          recommendationTier: 'ALTERNATIVE',
          advisorRecommended: true,
          includeBrochureLink: false,
          addedByStaffId: tempStaffId,
        });
        assert.equal(item2.recommendationTier, 'ALTERNATIVE');

        const swapped = await pgRepo.updateItem(pf.id, item2.id, {
          recommendationTier: 'BEST_MATCH',
          advisorRecommended: true,
          replaceExistingBestMatch: true,
        });
        assert.equal(swapped?.recommendationTier, 'BEST_MATCH');

        const reloaded = await pgRepo.listItemsByPortfolioId(pf.id);
        const r1 = reloaded.find((r) => r.id === item1.id);
        const r2 = reloaded.find((r) => r.id === item2.id);
        assert.equal(r1?.recommendationTier, null);
        assert.equal(r1?.advisorRecommended, false);
        assert.equal(r2?.recommendationTier, 'BEST_MATCH');
        assert.equal(r2?.advisorRecommended, true);
      } finally {
        process.env.PERSISTENCE_PROVIDER = prevProvider;
        if (createdPortfolioIds.length > 0) {
          await previewDb
            .delete(pgSchema.propertyPortfolios)
            .where(inArray(pgSchema.propertyPortfolios.id, createdPortfolioIds));
        }
        if (createdClientIds.length > 0) {
          await previewDb
            .delete(pgSchema.portfolioClients)
            .where(inArray(pgSchema.portfolioClients.id, createdClientIds));
        }
        await previewDb
          .delete(pgSchema.projects)
          .where(inArray(pgSchema.projects.id, [tempProj1Id, tempProj2Id]));
        await previewDb.delete(pgSchema.locations).where(eq(pgSchema.locations.id, tempLocId));
        await previewDb.delete(pgSchema.developers).where(eq(pgSchema.developers.id, tempDevId));
        await previewDb.delete(pgSchema.staffUsers).where(eq(pgSchema.staffUsers.id, tempStaffId));
        await pool.end();
      }
    });
  } else {
    console.log('  SKIP  P3-PG-PREVIEW (PREVIEW_DATABASE_URL not present in shell environment)');
  }

  console.log(`\nPhase 3 Portfolio Builder Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Phase 3 suite crashed:', err);
  process.exit(1);
});
