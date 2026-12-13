/**
 * Great Homes V2 — Property Portfolio Engine — Phase 1 Verification Suite
 *
 * Verifies:
 *  1. Staff capability RBAC matrix & strict Owner/Listing Partner/Unauthenticated isolation
 *  2. Role ownership scoping (SALES_EXECUTIVE / SALES vs SALES_MANAGER / ADMIN / SUPER_ADMIN)
 *  3. Published-only inventory eligibility across PROJECT, RESALE_LISTING, and RENTAL_LISTING
 *  4. Private PII exclusion across live item previews & immutable version snapshots
 *  5. POR-only indicative price override without mutating source inventory pricing
 *  6. Project-only brochure access (30d default) & projectConfigurationId integrity
 *  7. Transactional & concurrent 12-property limit enforcement + duplicate prevention + reorder + remove
 *  8. Draft-only permanent deletion vs READY/versioned portfolio rejection
 *  9. Live Preview PostgreSQL schema/constraint/trigger verification with full cleanup in finally
 *     (strictly uses PREVIEW_DATABASE_URL only; refuses Production Neon endpoints).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { NextRequest } from 'next/server';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { eq, inArray, sql } from 'drizzle-orm';

// Load local env files if present (without overriding explicit shell vars) so Preview DB URL is available for Part F
for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

// Force isolated memory mode for API/service Parts A–E
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.ENABLE_SEEDING = 'false';
process.env.ALLOW_DEV_MEMORY_RATE_LIMIT = 'true';
process.env.CUSTOMER_AUTH_SECRET = 'phase1-portfolio-customer-secret-min-32-chars';
process.env.GH_STAFF_SESSION_SECRET = 'phase1-portfolio-staff-secret-min-32-chars';
const TEST_RUNNER_SECRET = 'phase1-portfolio-runner-shared-secret-32-chars';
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
    disabled?: boolean;
    omitTestSecret?: boolean;
    cookie?: string;
    authorization?: string;
  }
): NextRequest {
  const headers: Record<string, string> = {};
  if (!options.omitTestSecret && options.role) {
    headers['x-staff-test-token'] = TEST_RUNNER_SECRET;
    headers['x-staff-role'] = options.role;
    headers['x-staff-user'] = options.staffId || 'staff-default';
    headers['x-staff-email'] = `${options.staffId || 'staff-default'}@greathomes.test`;
  }
  if (options.disabled) {
    headers['x-staff-disabled'] = 'true';
  }
  if (options.cookie) {
    headers['cookie'] = options.cookie;
  }
  if (options.authorization) {
    headers['authorization'] = options.authorization;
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
  console.log('=== Property Portfolio Engine — Phase 1 Backend Foundation Verification ===\n');

  const { ROLE_CAPABILITIES, hasCapability } = await import('../src/domain/auth/capabilityModel');
  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { createCustomerToken } = await import('../src/domain/customer/customerAuth');
  const {
    enablePortfolioTestMemoryPersistence,
    portfolioRepository,
    resetPortfolioMemoryStore,
  } = await import('../src/domain/portfolios/repositories/portfolioRepository');
  const { portfolioService } = await import('../src/domain/portfolios/services/portfolioService');
  const { assertZeroPrivatePiiInObject } = await import('../src/domain/portfolios/dto/portfolioDto');
  const {
    DEFAULT_BROCHURE_ACCESS_EXPIRY_DAYS,
    DEFAULT_PORTFOLIO_SHARE_EXPIRY_DAYS,
    MAX_PORTFOLIO_ITEMS,
    PortfolioConflictError,
    PortfolioLimitExceededError,
  } = await import('../src/domain/portfolios/entities/portfolioEntities');
  const { auditService } = await import('../src/domain/audit/auditService');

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

  enablePortfolioTestMemoryPersistence(true);
  resetPortfolioMemoryStore();
  resaleListingRepository.enableTestMemoryPersistence(true);
  resaleListingRepository.clearMemoryForTesting();
  rentalListingRepository.enableTestMemoryPersistence(true);
  rentalListingRepository.clearMemoryForTesting();

  // Seed Staff Users
  const execA = await staffRepository.create({
    id: 'pf-exec-a',
    email: 'pf.exec.a@greathomes.test',
    name: 'Aarav Portfolio Exec',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const execB = await staffRepository.create({
    id: 'pf-exec-b',
    email: 'pf.exec.b@greathomes.test',
    name: 'Meera Portfolio Exec',
    role: 'SALES_EXECUTIVE',
    enabled: true,
    sessionVersion: 0,
  });
  const salesC = await staffRepository.create({
    id: 'pf-sales-c',
    email: 'pf.sales.c@greathomes.test',
    name: 'Kabir Sales Rep',
    role: 'SALES',
    enabled: true,
    sessionVersion: 0,
  });
  const manager1 = await staffRepository.create({
    id: 'pf-mgr-1',
    email: 'pf.mgr@greathomes.test',
    name: 'Rhea Sales Manager',
    role: 'SALES_MANAGER',
    enabled: true,
    sessionVersion: 0,
  });
  const admin1 = await staffRepository.create({
    id: 'pf-admin-1',
    email: 'pf.admin@greathomes.test',
    name: 'Dev Admin',
    role: 'ADMIN',
    enabled: true,
    sessionVersion: 0,
  });
  const disabledRep = await staffRepository.create({
    id: 'pf-disabled-1',
    email: 'pf.disabled@greathomes.test',
    name: 'Disabled Rep',
    role: 'SALES_EXECUTIVE',
    enabled: false,
    sessionVersion: 0,
  });

  // Seed Developer, Location & Inventory
  const dev = await developerRepository.create({
    name: 'Sahyadri Estates',
    slug: 'sahyadri-estates',
    shortBio: 'Luxury developer in Pune',
    trustScore: 90,
    isVerified: true,
    status: 'PUBLISHED',
  } as any);
  const cityLoc = await locationRepository.create({
    name: 'Pune',
    slug: 'pune-city',
    type: 'CITY',
    parentId: null,
  } as any);
  const localityLoc = await locationRepository.create({
    name: 'Baner',
    slug: 'baner-pune',
    type: 'LOCALITY',
    parentId: cityLoc.id,
    latitude: 18.559,
    longitude: 73.786,
  } as any);

  // Create 15 published projects so we can test 15-item concurrent bursts + individual priced vs POR scenarios
  const publishedProjects: any[] = [];
  for (let i = 0; i < 15; i++) {
    const isPorProject = i === 1;
    const proj = await projectRepository.create({
      developerId: dev.id,
      locationId: localityLoc.id,
      name: `Sahyadri Crest Phase ${i + 1}`,
      slug: `sahyadri-crest-phase-${i + 1}`,
      shortDescription: `Curated residences in Baner (${i + 1})`,
      description: `Detailed overview for Sahyadri Crest Phase ${i + 1}.`,
      status: 'UNDER_CONSTRUCTION',
      lifecycleStatus: 'PUBLISHED',
      propertyType: 'APARTMENT',
      startingPrice: isPorProject ? 0 : 12_500_000 + i * 500_000,
      priceOnRequest: isPorProject,
      possession: 'Dec 2027',
      featured: i === 0,
      isPublished: true,
      hasBrochure: i === 0 || i === 1,
      brochureUrl: i === 0 || i === 1 ? 'https://cdn.greathomes.test/brochures/sahyadri.pdf' : null,
      address: 'Baner High Street, Pune',
      latitude: 18.559,
      longitude: 73.786,
    } as any);

    await projectMediaRepository.create({
      projectId: proj.id,
      url: `https://cdn.greathomes.test/projects/${proj.slug}-hero.jpg`,
      category: 'EXTERIOR',
      mediaType: 'IMAGE',
      isFeatured: true,
      sortOrder: 0,
    } as any);

    if (i === 0 || i === 1) {
      await projectMediaRepository.create({
        projectId: proj.id,
        url: `https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev/media/brochures/${proj.slug}.pdf`,
        category: 'BROCHURE',
        mediaType: 'PDF',
        isFeatured: false,
        sortOrder: 1,
      } as any);
    }

    await projectReraRepository.upsert({
      projectId: proj.id,
      reraNumber: `P5210000${1000 + i}`,
      authorityName: 'MahaRERA',
      status: 'REGISTERED',
    } as any);

    const cfgPriced = await projectConfigurationRepository.create({
      projectId: proj.id,
      name: '3 BHK Grande',
      bedroomCount: 3,
      typology: '3BHK',
      carpetArea: 1240,
      builtUpArea: 1480,
      superBuiltUpArea: 1650,
      price: isPorProject ? 0 : 14_500_000,
      priceOnRequest: isPorProject,
      priceBasis: 'CARPET_AREA',
    } as any);

    const cfgPor = await projectConfigurationRepository.create({
      projectId: proj.id,
      name: '4 BHK Penthouse SkyVilla',
      bedroomCount: 4,
      typology: '4BHK',
      carpetArea: 2250,
      builtUpArea: 2680,
      superBuiltUpArea: 3100,
      price: 0,
      priceOnRequest: true,
      priceBasis: 'CARPET_AREA',
    } as any);

    publishedProjects.push({ proj, cfgPriced, cfgPor });
  }

  const draftProject = await projectRepository.create({
    developerId: dev.id,
    locationId: localityLoc.id,
    name: 'Unpublished Draft Project',
    slug: 'unpublished-draft-project',
    status: 'UPCOMING',
    lifecycleStatus: 'DRAFT',
    propertyType: 'APARTMENT',
    startingPrice: 9_000_000,
    priceOnRequest: false,
    isPublished: false,
  } as any);

  // Published & ineligible resale listings (including private seller/broker fields to verify zero PII leakage!)
  const pubResale = await resaleListingRepository.create({
    projectId: publishedProjects[0].proj.id,
    locationId: localityLoc.id,
    slug: 'baner-3bhk-resale-pub',
    headline: 'Corner 3 BHK Park Facing Resale',
    propertyType: 'APARTMENT',
    typology: '3BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    bathroomCount: 3,
    carpetArea: 1280,
    builtUpArea: 1520,
    superBuiltUpArea: 1700,
    askingPrice: 16_800_000,
    furnishing: 'SEMI_FURNISHED',
    facing: 'EAST',
    floorCategory: 'MID',
    possession: 'READY_TO_MOVE',
    coveredParking: 2,
    openParking: 0,
    listingPartyType: 'OWNER',
    ownerName: 'SECRET OWNER SHARMA',
    ownerPhone: '+919999888877',
    ownerEmail: 'secret.owner@private.test',
    brokerName: null,
    brokerPhone: null,
    internalNotes: 'CONFIDENTIAL MARGIN 2% DO NOT SHARE',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
    isFeatured: false,
  } as any);

  const draftResale = await resaleListingRepository.create({
    locationId: localityLoc.id,
    slug: 'baner-2bhk-resale-draft',
    headline: 'Draft 2 BHK Resale',
    propertyType: 'APARTMENT',
    typology: '2BHK',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: 950,
    askingPrice: 9_800_000,
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'PENDING',
    isVerified: false,
  } as any);

  const pausedResale = await resaleListingRepository.create({
    locationId: localityLoc.id,
    slug: 'baner-2bhk-resale-paused',
    headline: 'Paused 2 BHK Resale',
    propertyType: 'APARTMENT',
    typology: '2BHK',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: 950,
    askingPrice: 9_900_000,
    listingPartyType: 'OWNER',
    lifecycleStatus: 'PAUSED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  } as any);

  const soldResale = await resaleListingRepository.create({
    locationId: localityLoc.id,
    slug: 'baner-2bhk-resale-sold',
    headline: 'Sold 2 BHK Resale',
    propertyType: 'APARTMENT',
    typology: '2BHK',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: 950,
    askingPrice: 10_200_000,
    listingPartyType: 'OWNER',
    lifecycleStatus: 'SOLD_RENTED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  } as any);

  const resaleWithDraftProject = await resaleListingRepository.create({
    projectId: draftProject.id,
    locationId: localityLoc.id,
    slug: 'baner-resale-under-draft-proj',
    headline: 'Resale Under Unpublished Project',
    propertyType: 'APARTMENT',
    typology: '3BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    carpetArea: 1150,
    askingPrice: 11_500_000,
    listingPartyType: 'OWNER',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  } as any);

  // Published & draft rental listings (with private PII fields to verify zero PII leakage!)
  const pubRental = await rentalListingRepository.create({
    projectId: publishedProjects[0].proj.id,
    locationId: localityLoc.id,
    slug: 'baner-3bhk-rental-pub',
    headline: 'Fully Furnished 3 BHK for Rent in Baner',
    propertyType: 'APARTMENT',
    typology: '3BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    bathroomCount: 3,
    carpetArea: 1300,
    monthlyRent: 58_000,
    securityDeposit: 180_000,
    maintenance: 4500,
    furnishing: 'FULLY_FURNISHED',
    facing: 'NORTH',
    floorCategory: 'HIGH',
    possession: 'READY_TO_MOVE',
    leaseDuration: '11 Months',
    listingPartyType: 'BROKER',
    brokerName: 'SECRET PARTNER BROKER',
    brokerPhone: '+919876543210',
    brokerEmail: 'secret.partner@agency.test',
    internalNotes: 'PRIVATE PARTNER COMMISSION DETAILS',
    lifecycleStatus: 'PUBLISHED',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  } as any);

  const draftRental = await rentalListingRepository.create({
    locationId: localityLoc.id,
    slug: 'baner-2bhk-rental-draft',
    headline: 'Draft Rental 2 BHK',
    propertyType: 'APARTMENT',
    typology: '2BHK',
    configuration: '2 BHK',
    bedroomCount: 2,
    carpetArea: 900,
    monthlyRent: 34_000,
    listingPartyType: 'OWNER',
    lifecycleStatus: 'DRAFT',
    verificationStatus: 'PENDING',
    isVerified: false,
  } as any);

  // API route imports
  const clientsCollectionRoute = await import('../app/api/admin/portfolios/clients/route');
  const clientDetailRoute = await import('../app/api/admin/portfolios/clients/[clientId]/route');
  const portfoliosCollectionRoute = await import('../app/api/admin/portfolios/route');
  const portfolioDetailRoute = await import('../app/api/admin/portfolios/[id]/route');
  const portfolioItemsRoute = await import('../app/api/admin/portfolios/[id]/items/route');
  const portfolioItemDetailRoute = await import('../app/api/admin/portfolios/[id]/items/[itemId]/route');

  // ---------------------------------------------------------------------------
  // A. Capability Matrix & Auth Isolation
  // ---------------------------------------------------------------------------
  await runTest('P1-CAP-01: Staff capability matrix grants portfolio.* exclusively to Admin/Sales roles', () => {
    const allPortfolioCaps = [
      'portfolio.read',
      'portfolio.create',
      'portfolio.update',
      'portfolio.publish',
      'portfolio.share',
      'portfolio.delete',
      'portfolio.manageAll',
    ] as const;

    for (const role of ['SUPER_ADMIN', 'ADMIN', 'SALES_MANAGER'] as const) {
      for (const cap of allPortfolioCaps) {
        assert.equal(hasCapability(role, cap), true, `${role} must have ${cap}`);
      }
    }

    for (const role of ['SALES_EXECUTIVE', 'SALES'] as const) {
      for (const cap of allPortfolioCaps.filter((c) => c !== 'portfolio.manageAll')) {
        assert.equal(hasCapability(role, cap), true, `${role} must have ${cap}`);
      }
      assert.equal(hasCapability(role, 'portfolio.manageAll'), false, `${role} must NOT have portfolio.manageAll`);
    }

    for (const nonSales of ['VERIFICATION_EXECUTIVE', 'CONTENT_MANAGER', 'PROPERTY_MANAGER', 'TELECALLER', 'ANALYST'] as const) {
      for (const cap of allPortfolioCaps) {
        assert.equal(hasCapability(nonSales, cap), false, `${nonSales} must NOT have ${cap}`);
      }
      assert.ok(Array.isArray(ROLE_CAPABILITIES[nonSales]));
    }
  });

  await runTest('P1-AUTH-01: Rejects unauthenticated, disabled staff, Owner/Partner tokens (401) and non-sales roles (403)', async () => {
    const ownerToken = createCustomerToken('cust-owner-1');
    const partnerToken = createCustomerToken('cust-listing-partner-1');

    // Unauthenticated -> 401
    for (const resPromise of [
      clientsCollectionRoute.GET(makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {})),
      clientsCollectionRoute.POST(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
          method: 'POST',
          body: { fullName: 'Unauth Client', transactionIntent: 'BUY' },
        })
      ),
      portfoliosCollectionRoute.GET(makeStaffRequest('http://localhost:3000/api/admin/portfolios', {})),
      portfoliosCollectionRoute.POST(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
          method: 'POST',
          body: { clientId: crypto.randomUUID(), title: 'Blocked' },
        })
      ),
    ]) {
      const res = await resPromise;
      assert.equal(res.status, 401);
    }

    // Owner & Listing Partner cookies/bearer tokens cannot access staff portfolio APIs -> 401
    for (const custTok of [ownerToken, partnerToken]) {
      const cookieRes = await portfoliosCollectionRoute.GET(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
          omitTestSecret: true,
          cookie: `gh_customer_token=${encodeURIComponent(custTok)}`,
        })
      );
      assert.equal(cookieRes.status, 401, 'Customer/Partner cookie must be rejected as 401 on admin portfolio route');

      const bearerRes = await clientsCollectionRoute.POST(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
          method: 'POST',
          omitTestSecret: true,
          authorization: `Bearer ${custTok}`,
          body: { fullName: 'Blocked Client', transactionIntent: 'BUY' },
        })
      );
      assert.equal(bearerRes.status, 401, 'Customer/Partner Bearer token must be rejected as 401');
    }

    // Disabled staff -> 401
    const disabledRes = await portfoliosCollectionRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        role: 'SALES_EXECUTIVE',
        staffId: disabledRep.id,
        disabled: true,
      })
    );
    assert.equal(disabledRes.status, 401);

    // Non-sales staff roles -> 403
    for (const blockedRole of ['VERIFICATION_EXECUTIVE', 'CONTENT_MANAGER', 'PROPERTY_MANAGER', 'TELECALLER', 'ANALYST']) {
      const r1 = await clientsCollectionRoute.GET(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
          role: blockedRole,
          staffId: `staff-${blockedRole}`,
        })
      );
      assert.equal(r1.status, 403, `${blockedRole} must get 403 on GET clients`);

      const r2 = await portfoliosCollectionRoute.POST(
        makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
          method: 'POST',
          role: blockedRole,
          staffId: `staff-${blockedRole}`,
          body: { clientId: crypto.randomUUID(), title: 'No Access' },
        })
      );
      assert.equal(r2.status, 403, `${blockedRole} must get 403 on POST portfolios`);
    }
  });

  // ---------------------------------------------------------------------------
  // B. Client & Portfolio Ownership Scoping
  // ---------------------------------------------------------------------------
  let clientAId = '';
  let portfolioAId = '';

  await runTest('P1-SCOPE-01: Scoped sales ownership, anti-spoofing, and manager reassignment', async () => {
    // Exec A cannot assign new client to Exec B
    const crossAssignClient = await clientsCollectionRoute.POST(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          fullName: 'Rohan Kulkarni',
          city: 'Pune',
          transactionIntent: 'BUY',
          assignedStaffId: execB.id,
        },
      })
    );
    assert.equal(crossAssignClient.status, 403);

    // Exec A creates own client -> 201
    const createClientA = await clientsCollectionRoute.POST(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios/clients', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          fullName: 'Rohan Kulkarni',
          email: 'rohan.k@buyer.test',
          phone: '+919822001122',
          whatsappNumber: '+919822001122',
          city: 'Pune',
          requirementSummary: '3 BHK gated community in Baner',
          budgetMin: 12_000_000,
          budgetMax: 20_000_000,
          preferredBedrooms: [3, 4],
          preferredLocations: ['Baner', 'Balewadi'],
          preferredPropertyTypes: ['APARTMENT', 'PENTHOUSE'],
          transactionIntent: 'BUY',
        },
      })
    );
    assert.equal(createClientA.status, 201);
    const clientAJson = await createClientA.json();
    clientAId = clientAJson.data.id;
    assert.equal(clientAJson.data.assignedStaffId, execA.id);
    assert.equal(clientAJson.data.createdByStaffId, execA.id);

    // Exec A creates Portfolio A -> 201 with approved defaults (30d share & brochure expiry, DRAFT status)
    const createPfA = await portfoliosCollectionRoute.POST(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          clientId: clientAId,
          title: 'Baner Luxury Shortlist for Rohan',
          subtitle: 'Handpicked projects and resale homes',
          advisorIntroNote: 'Curated based on our call regarding Baner 3 BHK options.',
        },
      })
    );
    assert.equal(createPfA.status, 201);
    const pfAJson = await createPfA.json();
    portfolioAId = pfAJson.data.id;
    assert.equal(pfAJson.data.status, 'DRAFT');
    assert.equal(pfAJson.data.defaultShareExpiryDays, DEFAULT_PORTFOLIO_SHARE_EXPIRY_DAYS);
    assert.equal(pfAJson.data.defaultBrochureExpiryDays, DEFAULT_BROCHURE_ACCESS_EXPIRY_DAYS);
    assert.equal(pfAJson.data.ownerStaffId, execA.id);
    assert.equal(pfAJson.data.assignedStaffId, execA.id);

    // Exec B sees 0 portfolios, 403 on querying Exec A, 403 on Client A & Portfolio A detail/mutations
    const listB = await portfoliosCollectionRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', { role: 'SALES_EXECUTIVE', staffId: execB.id })
    );
    assert.equal(listB.status, 200);
    assert.equal((await listB.json()).total, 0);

    const spoofListB = await portfoliosCollectionRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios?assignedStaffId=${execA.id}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
      })
    );
    assert.equal(spoofListB.status, 403);

    const getClientB = await clientDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/clients/${clientAId}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
      }),
      { params: Promise.resolve({ clientId: clientAId }) }
    );
    assert.equal(getClientB.status, 403);

    const getPfB = await portfolioDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(getPfB.status, 403);

    const patchPfB = await portfolioDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execB.id,
        body: { title: 'Hijacked' },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(patchPfB.status, 403);

    // Manager sees Portfolio A, rejects disabled staff assignment (400), and assigns to Sales C (200)
    const mgrList = await portfoliosCollectionRoute.GET(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        role: 'SALES_MANAGER',
        staffId: manager1.id,
      })
    );
    assert.equal(mgrList.status, 200);
    assert.equal((await mgrList.json()).total, 1);

    const badAssign = await portfolioDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'PATCH',
        role: 'SALES_MANAGER',
        staffId: manager1.id,
        body: { assignedStaffId: disabledRep.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(badAssign.status, 400);

    const okAssign = await portfolioDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'PATCH',
        role: 'ADMIN',
        staffId: admin1.id,
        body: { assignedStaffId: salesC.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(okAssign.status, 200);
    assert.equal((await okAssign.json()).data.assignedStaffId, salesC.id);

    // Sales C can now read Portfolio A, while Exec B remains blocked
    const getPfC = await portfolioDetailRoute.GET(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        role: 'SALES',
        staffId: salesC.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(getPfC.status, 200);
  });

  // ---------------------------------------------------------------------------
  // C. Published-Only Eligibility, Brochure & Config Restrictions, PII Safety
  // ---------------------------------------------------------------------------
  let addedProjectItemId = '';
  let addedPorProjectItemId = '';
  let addedResaleItemId = '';
  let addedRentalItemId = '';

  await runTest('P1-INV-01: Enforces published-only inventory, polymorphic checks, project-only brochures, and zero PII', async () => {
    // Draft Project -> 422
    const rDraftProj = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemType: 'PROJECT', projectId: draftProject.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rDraftProj.status, 422);

    // Draft / Paused / Sold / Draft-parent Resale -> 422
    for (const badResale of [draftResale, pausedResale, soldResale, resaleWithDraftProject]) {
      const r = await portfolioItemsRoute.POST(
        makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
          method: 'POST',
          role: 'SALES_EXECUTIVE',
          staffId: execA.id,
          body: { itemType: 'RESALE_LISTING', resaleListingId: badResale.id },
        }),
        { params: Promise.resolve({ id: portfolioAId }) }
      );
      assert.equal(r.status, 422, `Resale ${badResale.slug} must be rejected with 422`);
    }

    // Draft Rental -> 422
    const rDraftRental = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemType: 'RENTAL_LISTING', rentalListingId: draftRental.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rDraftRental.status, 422);

    // Brochure on RESALE_LISTING / RENTAL_LISTING -> 400
    const rResaleBrochure = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemType: 'RESALE_LISTING', resaleListingId: pubResale.id, includeBrochureLink: true },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rResaleBrochure.status, 400);

    const rRentalBrochure = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemType: 'RENTAL_LISTING', rentalListingId: pubRental.id, includeBrochureLink: true },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rRentalBrochure.status, 400);

    // Polymorphic mismatch & foreign projectConfigurationId -> 400
    const rCrossConfig = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: publishedProjects[0].proj.id,
          projectConfigurationId: publishedProjects[2].cfgPriced.id,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rCrossConfig.status, 400);

    // Valid Published Project (priced) with valid configuration & brochure -> 201
    const rAddProj = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: publishedProjects[0].proj.id,
          projectConfigurationId: publishedProjects[0].cfgPriced.id,
          advisorRecommended: true,
          advisorNotes: 'Best clubhouse and layout.',
          includeBrochureLink: true,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rAddProj.status, 201);
    const addProjJson = await rAddProj.json();
    addedProjectItemId = addProjJson.data.id;
    assert.equal(addProjJson.data.includeBrochureLink, true);
    assertZeroPrivatePiiInObject(addProjJson.data);

    // Valid Published Resale -> 201 & verifies zero private seller PII leaked!
    const rAddResale = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'RESALE_LISTING',
          resaleListingId: pubResale.id,
          advisorNotes: 'Ready possession option.',
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rAddResale.status, 201);
    const addResaleJson = await rAddResale.json();
    addedResaleItemId = addResaleJson.data.id;
    assertZeroPrivatePiiInObject(addResaleJson.data);
    const serializedResale = JSON.stringify(addResaleJson);
    assert.equal(serializedResale.includes('SECRET OWNER SHARMA'), false);
    assert.equal(serializedResale.includes('9999888877'), false);
    assert.equal(serializedResale.includes('CONFIDENTIAL MARGIN'), false);

    // Valid Published Rental -> 201 & verifies zero private broker PII leaked!
    const rAddRental = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'RENTAL_LISTING',
          rentalListingId: pubRental.id,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rAddRental.status, 201);
    const addRentalJson = await rAddRental.json();
    addedRentalItemId = addRentalJson.data.id;
    assertZeroPrivatePiiInObject(addRentalJson.data);
    const serializedRental = JSON.stringify(addRentalJson);
    assert.equal(serializedRental.includes('SECRET PARTNER BROKER'), false);
    assert.equal(serializedRental.includes('9876543210'), false);
    assert.equal(serializedRental.includes('PRIVATE PARTNER COMMISSION'), false);

    // Duplicate same property in same portfolio -> 409
    const rDup = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemType: 'PROJECT', projectId: publishedProjects[0].proj.id },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rDup.status, 409);
  });

  // ---------------------------------------------------------------------------
  // D. POR-Only Indicative Price Override
  // ---------------------------------------------------------------------------
  await runTest('P1-POR-01: Indicative price override permitted ONLY on POR inventory and never mutates source pricing', async () => {
    // Reject override on priced project item -> 400
    const rBadProjOverride = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${addedProjectItemId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { priceOverrideAmount: 19_900_000, priceOverrideNote: 'Not allowed on priced inventory' },
      }),
      { params: Promise.resolve({ id: portfolioAId, itemId: addedProjectItemId }) }
    );
    assert.equal(rBadProjOverride.status, 400);

    // Reject override on priced resale listing -> 400
    const rBadResaleOverride = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${addedResaleItemId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { priceOverrideAmount: 17_000_000 },
      }),
      { params: Promise.resolve({ id: portfolioAId, itemId: addedResaleItemId }) }
    );
    assert.equal(rBadResaleOverride.status, 400);

    // Reject brochure enable via PATCH on resale listing -> 400
    const rBadResaleBrochure = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${addedResaleItemId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { includeBrochureLink: true },
      }),
      { params: Promise.resolve({ id: portfolioAId, itemId: addedResaleItemId }) }
    );
    assert.equal(rBadResaleBrochure.status, 400);

    // Add POR Project WITH indicative override -> 201
    const porProj = publishedProjects[1].proj;
    const rAddPor = await portfolioItemsRoute.POST(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: {
          itemType: 'PROJECT',
          projectId: porProj.id,
          projectConfigurationId: publishedProjects[1].cfgPor.id,
          priceOverrideAmount: 32_500_000,
          priceOverrideNote: 'Indicative developer quote for top floor unit.',
          includeBrochureLink: true,
        },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(rAddPor.status, 201);
    const porJson = await rAddPor.json();
    addedPorProjectItemId = porJson.data.id;
    assert.equal(porJson.data.priceOverrideAmount, 32_500_000);
    assert.equal(porJson.data.preview.sourcePriceOnRequest, true);
    assert.equal(porJson.data.preview.isPriceOverride, true);
    assert.equal(porJson.data.preview.displayedPriceAmount, 32_500_000);

    // Confirm underlying source project remains POR and unmodified
    const sourceProjAfter = await projectRepository.findById(porProj.id);
    assert.equal(sourceProjAfter?.priceOnRequest, true);
    assert.equal(sourceProjAfter?.startingPrice, 0);

    // Clear override -> reverts displayed label to Price on Request
    const rClearPor = await portfolioItemDetailRoute.PATCH(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${addedPorProjectItemId}`, {
        method: 'PATCH',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { clearPriceOverride: true },
      }),
      { params: Promise.resolve({ id: portfolioAId, itemId: addedPorProjectItemId }) }
    );
    assert.equal(rClearPor.status, 200);
    const clearedJson = await rClearPor.json();
    assert.equal(clearedJson.data.priceOverrideAmount, null);
    assert.equal(clearedJson.data.preview.isPriceOverride, false);
    assert.equal(clearedJson.data.preview.displayedPriceLabel, 'Price on Request');
  });

  // ---------------------------------------------------------------------------
  // E. Max-12 Concurrency, Reorder, Remove, Version Snapshot, Draft Delete
  // ---------------------------------------------------------------------------
  await runTest('P1-LIMIT-01: Concurrent Promise.all bursts enforce strict MAX_PORTFOLIO_ITEMS = 12 limit', async () => {
    const burstPfRes = await portfoliosCollectionRoute.POST(
      makeStaffRequest('http://localhost:3000/api/admin/portfolios', {
        method: 'POST',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { clientId: clientAId, title: 'Concurrency Limit Burst Test' },
      })
    );
    assert.equal(burstPfRes.status, 201);
    const burstPfId = (await burstPfRes.json()).data.id;

    // Fire 15 concurrent adds simultaneously
    const responses = await Promise.all(
      publishedProjects.map(({ proj }) =>
        portfolioItemsRoute.POST(
          makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${burstPfId}/items`, {
            method: 'POST',
            role: 'SALES_EXECUTIVE',
            staffId: execA.id,
            body: { itemType: 'PROJECT', projectId: proj.id },
          }),
          { params: Promise.resolve({ id: burstPfId }) }
        )
      )
    );

    const createdCount = responses.filter((r) => r.status === 201).length;
    const rejectedLimitCount = responses.filter((r) => r.status === 422).length;
    assert.equal(createdCount, MAX_PORTFOLIO_ITEMS, 'Exactly 12 concurrent requests must succeed');
    assert.equal(rejectedLimitCount, 15 - MAX_PORTFOLIO_ITEMS, 'Excess concurrent requests must return 422');

    const storedItems = await portfolioRepository.listItemsByPortfolioId(burstPfId);
    assert.equal(storedItems.length, MAX_PORTFOLIO_ITEMS);

    // Permanent delete works on DRAFT with 12 items and 0 versions
    const delDraftRes = await portfolioDetailRoute.DELETE(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${burstPfId}`, {
        method: 'DELETE',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: burstPfId }) }
    );
    assert.equal(delDraftRes.status, 200);
    assert.equal((await portfolioRepository.findPortfolioById(burstPfId)), null);
    assert.equal((await portfolioRepository.listItemsByPortfolioId(burstPfId)).length, 0);
  });

  await runTest('P1-FLOW-01: Reorder, remove, version snapshot baseline (30d), and versioned delete guard', async () => {
    const reversedIds = [addedRentalItemId, addedResaleItemId, addedPorProjectItemId, addedProjectItemId];

    // Partial/duplicate reorder rejected -> 400
    const badReorder = await portfolioItemsRoute.PUT(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'PUT',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemIds: [addedRentalItemId, addedResaleItemId] },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(badReorder.status, 400);

    const okReorder = await portfolioItemsRoute.PUT(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items`, {
        method: 'PUT',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
        body: { itemIds: reversedIds },
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(okReorder.status, 200);
    const reorderedJson = await okReorder.json();
    assert.deepEqual(
      reorderedJson.data.map((i: any) => i.id),
      reversedIds
    );
    assert.deepEqual(
      reorderedJson.data.map((i: any) => i.sortOrder),
      [0, 1, 2, 3]
    );

    // Remove rental item -> remaining sortOrders compact to [0, 1, 2]
    const rmRes = await portfolioItemDetailRoute.DELETE(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}/items/${addedRentalItemId}`, {
        method: 'DELETE',
        role: 'SALES_EXECUTIVE',
        staffId: execA.id,
      }),
      { params: Promise.resolve({ id: portfolioAId, itemId: addedRentalItemId }) }
    );
    assert.equal(rmRes.status, 200);

    const remaining = await portfolioRepository.listItemsByPortfolioId(portfolioAId);
    assert.equal(remaining.length, 3);
    assert.deepEqual(remaining.map((i) => i.sortOrder), [0, 1, 2]);

    // Prepare immutable version snapshot baseline via service
    const versionDto = await portfolioService.prepareVersionSnapshot(portfolioAId, {}, {
      role: 'SALES_EXECUTIVE',
      staff: execA,
    });
    assert.equal(versionDto.versionNumber, 1);
    assert.equal(versionDto.versionStatus, 'READY');
    assert.equal(versionDto.shareExpiryDays, 30);
    assert.equal(versionDto.brochureAccessExpiryDays, 30);
    assert.equal(versionDto.items.length, 3);
    assertZeroPrivatePiiInObject(versionDto);
    assert.ok(Array.isArray(versionDto.comparisonMatrixSnapshot));
    assert.equal(versionDto.comparisonMatrixSnapshot?.length, 3);

    // Now portfolio has a prepared version and status=READY -> permanent delete MUST fail (409)
    const delVersionedRes = await portfolioDetailRoute.DELETE(
      makeStaffRequest(`http://localhost:3000/api/admin/portfolios/${portfolioAId}`, {
        method: 'DELETE',
        role: 'ADMIN',
        staffId: admin1.id,
      }),
      { params: Promise.resolve({ id: portfolioAId }) }
    );
    assert.equal(delVersionedRes.status, 409);

    // Audit records emitted
    const auditList = await auditService.list({ resourceType: 'PROPERTY_PORTFOLIO', pageSize: 50 });
    const actions = new Set(auditList.items.map((a) => a.action));
    assert.equal(actions.has('PORTFOLIO_CREATED'), true);
    assert.equal(actions.has('PORTFOLIO_ITEMS_REORDERED'), true);
    assert.equal(actions.has('PORTFOLIO_DRAFT_DELETED'), true);
  });

  // ---------------------------------------------------------------------------
  // F. Live Preview PostgreSQL Schema, Partial Unique Index & Trigger Test
  //    (PREVIEW_DATABASE_URL ONLY — cleans up 100% of temporary rows in finally)
  // ---------------------------------------------------------------------------
  const previewUrl = (process.env.PREVIEW_DATABASE_URL || '').trim().replace(/^["']|["']$/g, '');
  if (previewUrl) {
    await runTest('P1-PG-PREVIEW: Live Preview Postgres FK, partial unique index, FOR UPDATE & max-12 trigger enforcement (zero leftovers)', async () => {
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

      const pool = new Pool({ connectionString: sslUrl, max: 16 });
      const previewDb = drizzle(pool, { schema: pgSchema });
      const pgRepo = new PortfolioRepositoryPostgres(() => previewDb as any);

      const suffix = crypto.randomBytes(4).toString('hex');
      const tempStaffId = `test-pf-staff-${suffix}`;
      const tempProjectIds: string[] = [];
      let tempDeveloperId: string | null = null;
      let tempLocationId: string | null = null;
      const createdClientIds: string[] = [];
      const createdPortfolioIds: string[] = [];

      // Clear PERSISTENCE_PROVIDER=memory temporarily just for runWithPersistenceGuard inside pgRepo calls
      const prevProvider = process.env.PERSISTENCE_PROVIDER;
      process.env.PERSISTENCE_PROVIDER = 'postgres';

      try {
        await previewDb.insert(pgSchema.staffUsers).values({
          id: tempStaffId,
          email: `${tempStaffId}@test.local`,
          name: 'Temp Portfolio Tester',
          role: 'SALES_EXECUTIVE',
          enabled: true,
        } as any);

        const [devRow] = await previewDb
          .insert(pgSchema.developers)
          .values({
            name: `Temp Dev ${suffix}`,
            slug: `temp-dev-${suffix}`,
          } as any)
          .returning();
        tempDeveloperId = devRow.id;

        const [locRow] = await previewDb
          .insert(pgSchema.locations)
          .values({
            name: `Temp Loc ${suffix}`,
            slug: `temp-loc-${suffix}`,
            type: 'CITY',
          } as any)
          .returning();
        tempLocationId = locRow.id;

        for (let i = 0; i < 14; i++) {
          const [projRow] = await previewDb
            .insert(pgSchema.projects)
            .values({
              developerId: tempDeveloperId,
              locationId: tempLocationId,
              name: `Temp Proj ${suffix}-${i}`,
              slug: `temp-proj-${suffix}-${i}`,
              status: 'UNDER_CONSTRUCTION',
              lifecycleStatus: 'PUBLISHED',
              propertyType: 'APARTMENT',
              startingPrice: 10_000_000,
              priceOnRequest: false,
              isPublished: true,
            } as any)
            .returning();
          tempProjectIds.push(projRow.id);
        }

        const client = await pgRepo.createClient({
          fullName: `PG Preview Client ${suffix}`,
          city: 'Pune',
          transactionIntent: 'BUY',
          assignedStaffId: tempStaffId,
          createdByStaffId: tempStaffId,
        });
        createdClientIds.push(client.id);

        const pf = await pgRepo.createPortfolio({
          portfolioCode: `GH-PF-TEST-${suffix.toUpperCase()}`,
          clientId: client.id,
          title: 'Preview PG Concurrency Portfolio',
          ownerStaffId: tempStaffId,
          assignedStaffId: tempStaffId,
          showComparisonMatrix: true,
          defaultShareExpiryDays: 30,
          defaultBrochureExpiryDays: 30,
        });
        createdPortfolioIds.push(pf.id);

        // Concurrent Promise.all inserts against live Postgres (14 distinct projects) -> strictly 12 commit
        const outcomes = await Promise.allSettled(
          tempProjectIds.map((projectId) =>
            pgRepo.addItem({
              portfolioId: pf.id,
              itemType: 'PROJECT',
              projectId,
              advisorRecommended: false,
              includeBrochureLink: false,
              addedByStaffId: tempStaffId,
            })
          )
        );

        const okCount = outcomes.filter((o) => o.status === 'fulfilled').length;
        const limitErrCount = outcomes.filter(
          (o) => o.status === 'rejected' && o.reason instanceof PortfolioLimitExceededError
        ).length;
        assert.equal(okCount, 12, 'Postgres transactional FOR UPDATE must allow strictly 12 items');
        assert.equal(limitErrCount, 2, 'Excess Postgres concurrent items must fail with PortfolioLimitExceededError');

        // Verify trigger rejects raw SQL 13th insert bypassing repo check!
        await assert.rejects(
          async () => {
            await previewDb.execute(sql`
              INSERT INTO portfolio_property_items (portfolio_id, item_type, project_id, sort_order)
              VALUES (${pf.id}, 'PROJECT', ${tempProjectIds[13]}, 99)
            `);
          },
          (err: any) => String(err?.message || err?.cause?.message || '').includes('PORTFOLIO_MAX_ITEMS_EXCEEDED'),
          'DB trigger trg_enforce_portfolio_items_max_limit must block raw SQL 13th insert'
        );

        // Duplicate partial unique index check -> PortfolioConflictError
        const storedPgItems = await pgRepo.listItemsByPortfolioId(pf.id);
        await assert.rejects(
          () =>
            pgRepo.addItem({
              portfolioId: pf.id,
              itemType: 'PROJECT',
              projectId: storedPgItems[0].projectId,
              advisorRecommended: false,
              includeBrochureLink: false,
              addedByStaffId: tempStaffId,
            }),
          (err: any) => err instanceof PortfolioConflictError
        );

        // Version creation & draft-delete restriction
        const pgVer = await pgRepo.createPreparedVersion({
          portfolioId: pf.id,
          portfolioHeaderSnapshot: {
            portfolioId: pf.id,
            portfolioCode: pf.portfolioCode,
            title: pf.title,
            subtitle: null,
            advisorIntroNote: null,
            clientName: client.fullName,
            clientCity: 'Pune',
            clientTransactionIntent: 'BUY',
            clientRequirementSummary: null,
            clientBudgetMin: null,
            clientBudgetMax: null,
            advisorName: 'Temp Portfolio Tester',
            advisorRole: 'SALES_EXECUTIVE',
            advisorPhone: null,
            advisorWhatsapp: null,
            advisorEmail: null,
            showComparisonMatrix: true,
            generatedAtIso: new Date().toISOString(),
          },
          comparisonMatrixSnapshot: [],
          shareExpiryDays: 30,
          brochureAccessExpiryDays: 30,
          generatedByStaffId: tempStaffId,
          items: [
            {
              portfolioItemId: storedPgItems[0].id,
              itemType: 'PROJECT',
              projectId: storedPgItems[0].projectId,
              resaleListingId: null,
              rentalListingId: null,
              projectConfigurationId: null,
              sortOrder: 0,
              advisorRecommended: false,
              advisorNotes: null,
              includeBrochureLink: false,
              displayedPriceLabel: '₹1 Cr',
              displayedPriceAmount: 10_000_000,
              isPriceOverride: false,
              priceOverrideNote: null,
              canonicalPublicUrl: '/projects/temp',
              snapshotData: { title: 'Temp' },
            },
          ],
        });
        assert.equal(pgVer.version.versionNumber, 1);

        await assert.rejects(
          () => pgRepo.deleteDraftPortfolio(pf.id),
          (err: any) => err instanceof PortfolioConflictError
        );

        // Separate draft portfolio with 1 item and 0 versions deletes cleanly
        const draftPf = await pgRepo.createPortfolio({
          portfolioCode: `GH-PF-DRAFT-${suffix.toUpperCase()}`,
          clientId: client.id,
          title: 'Disposable PG Draft',
          ownerStaffId: tempStaffId,
          assignedStaffId: tempStaffId,
          showComparisonMatrix: false,
          defaultShareExpiryDays: 30,
          defaultBrochureExpiryDays: 30,
        });
        createdPortfolioIds.push(draftPf.id);
        await pgRepo.addItem({
          portfolioId: draftPf.id,
          itemType: 'PROJECT',
          projectId: tempProjectIds[0],
          advisorRecommended: false,
          includeBrochureLink: false,
          addedByStaffId: tempStaffId,
        });
        const deletedOk = await pgRepo.deleteDraftPortfolio(draftPf.id);
        assert.equal(deletedOk, true);
        assert.equal(await pgRepo.findPortfolioById(draftPf.id), null);
      } finally {
        // Guaranteed cleanup so 0 disposable rows remain on Preview Neon
        process.env.PERSISTENCE_PROVIDER = prevProvider;
        if (createdPortfolioIds.length > 0) {
          await previewDb
            .delete(pgSchema.portfolioVersions)
            .where(inArray(pgSchema.portfolioVersions.portfolioId, createdPortfolioIds));
          await previewDb
            .delete(pgSchema.propertyPortfolios)
            .where(inArray(pgSchema.propertyPortfolios.id, createdPortfolioIds));
        }
        if (createdClientIds.length > 0) {
          await previewDb
            .delete(pgSchema.portfolioClients)
            .where(inArray(pgSchema.portfolioClients.id, createdClientIds));
        }
        if (tempProjectIds.length > 0) {
          await previewDb
            .delete(pgSchema.projects)
            .where(inArray(pgSchema.projects.id, tempProjectIds));
        }
        if (tempLocationId) {
          await previewDb.delete(pgSchema.locations).where(eq(pgSchema.locations.id, tempLocationId));
        }
        if (tempDeveloperId) {
          await previewDb.delete(pgSchema.developers).where(eq(pgSchema.developers.id, tempDeveloperId));
        }
        await previewDb.delete(pgSchema.staffUsers).where(eq(pgSchema.staffUsers.id, tempStaffId));
        await pool.end();
      }
    });
  } else {
    console.log('  SKIP  P1-PG-PREVIEW (PREVIEW_DATABASE_URL not present in shell environment)');
  }

  console.log(`\nPhase 1 Portfolio Foundation Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Phase 1 Portfolio Foundation suite crashed:', err);
  process.exit(1);
});
