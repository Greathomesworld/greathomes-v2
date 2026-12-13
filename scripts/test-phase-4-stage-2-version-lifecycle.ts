/**
 * Great Homes V2 — Property Portfolio Engine — Phase 4, Stage 2
 * Database Version Lifecycle, Concurrency Protection & Snapshot Enrichment Verification Suite
 *
 * Covers:
 *  1. Lifecycle State Machine:
 *     - Valid transitions (GENERATING -> READY, GENERATING -> FAILED, READY -> SUPERSEDED)
 *     - Invalid transitions strictly rejected (FAILED -> READY, SUPERSEDED -> READY, READY -> FAILED, etc.)
 *     - initiateVersionGeneration creates GENERATING (never READY) with template/generator versions
 *     - completeVersionGeneration validates PDF artifact prerequisites before READY
 *     - failVersionGeneration sanitizes secrets/URLs/PII in failureReason & preserves prior READY version
 *     - Replacement READY version atomically supersedes prior READY while preserving full historical snapshot
 *  2. Concurrency Protection & Safe Abandoned-Generation Recovery:
 *     - Concurrent initiateVersionGeneration for same portfolio -> 1 succeeds, 1 gets 409 VERSION_GENERATION_IN_PROGRESS
 *     - Independent portfolios generate concurrently without blocking each other
 *     - Failure releases lock for subsequent retry
 *     - Abandoned GENERATING recovery NEVER auto-fails purely on timeout:
 *       - Refuses when operation is active locally or externally (VERSION_GENERATION_STILL_ACTIVE)
 *       - Refuses when below inactivity threshold (VERSION_GENERATION_NOT_STALE)
 *       - Aborts if heartbeat advances updatedAt concurrently (VERSION_GENERATION_ACTIVITY_DETECTED)
 *       - Safely recovers genuinely abandoned inactive records and unlocks future generation
 *  3. Snapshot Enrichment & Immutability:
 *     - Complete client requirement snapshot (preferredBedrooms, preferredLocations, preferredPropertyTypes, budget, intent, summary)
 *     - Missing client preferences and advisor phone/WhatsApp stay null (never invented)
 *     - Category-aware comparison matrix across Project, Resale, Rental, and POR Indicative Override:
 *       - Monthly rent, maintenance, security deposit strictly separate + pricingUnit='MONTHLY_RENT'
 *       - Source pricing vs POR indicative override kept separate without mutating source inventory
 *       - Area basis, price basis, furnishing & furnishingDetails preserved
 *     - Full immutability after editing source listings, reordering items, and modifying client requirements
 *  4. Security, Allowlist & Enum/Role Validation:
 *     - Frozen snapshotData strictly excludes availableMedia, availableConfigurations, and private/internal keys
 *     - Frozen portfolioHeaderSnapshot strictly excludes client private contact fields, notes, and staff IDs
 *     - Invalid transactionIntent, preferredPropertyTypes, and staff roles rejected before storing snapshots
 *     - assertCleanFrozenSnapshot & assertZeroPrivatePiiInObject verified
 *  5. Live Neon Preview PostgreSQL Verification (isolated Preview only, never Production):
 *     - Concurrent initiateVersionGeneration via PortfolioRepositoryPostgres
 *     - Raw duplicate GENERATING insert blocked by DB partial unique index uq_portfolio_versions_single_generating (23505)
 *     - Atomic READY + SUPERSEDED + FAILED persistence & 100% cleanup in finally
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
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

function makeSha256(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex');
}

async function main() {
  console.log('=== Property Portfolio Engine — Phase 4, Stage 2 Version Lifecycle & Snapshot Verification ===\n');

  const {
    assertValidPortfolioVersionTransition,
    isValidPortfolioVersionTransition,
    PortfolioConflictError,
    PortfolioValidationError,
  } = await import('../src/domain/portfolios/entities/portfolioEntities');
  const {
    assertCleanFrozenSnapshot,
    assertZeroPrivatePiiInObject,
    sanitizeVersionFailureReason,
  } = await import('../src/domain/portfolios/dto/portfolioDto');
  const {
    enablePortfolioTestMemoryPersistence,
    portfolioRepository,
    resetPortfolioMemoryStore,
  } = await import('../src/domain/portfolios/repositories/portfolioRepository');
  const { PortfolioInventoryService } = await import(
    '../src/domain/portfolios/services/portfolioInventoryService'
  );
  const { PortfolioClientService } = await import('../src/domain/portfolios/services/portfolioClientService');
  const { PortfolioService } = await import('../src/domain/portfolios/services/portfolioService');
  const {
    buildValidatedHeaderSnapshot,
    PortfolioVersionLifecycleService,
  } = await import('../src/domain/portfolios/services/portfolioVersionLifecycleService');
  const { GENERATOR_VERSION, TEMPLATE_VERSION } = await import(
    '../src/domain/portfolios/pdf/portfolioPdfTypes'
  );
  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');

  enablePortfolioTestMemoryPersistence(true);
  resetPortfolioMemoryStore();

  // Seed test staff advisor
  const staffId = 'p4s2-sales-exec-1';
  const existingStaff = await staffRepository.findById(staffId);
  if (!existingStaff) {
    await staffRepository.create({
      id: staffId,
      email: 'advisor.stage2@greathomes.test',
      name: 'Meera Kulkarni',
      role: 'SALES_EXECUTIVE',
      enabled: true,
    } as any);
  }

  const actor: any = {
    staff: {
      id: staffId,
      email: 'advisor.stage2@greathomes.test',
      name: 'Meera Kulkarni',
      role: 'SALES_EXECUTIVE',
      enabled: true,
    },
    role: 'SALES_EXECUTIVE',
  };

  // Mutable mock public inventory store to test snapshot enrichment AND immutability
  const project1Id = crypto.randomUUID();
  const project1CfgA = crypto.randomUUID();
  const project1CfgB = crypto.randomUUID();
  const porProjectId = crypto.randomUUID();
  const resale1Id = 'resale-stage2-001';
  const rental1Id = 'rental-stage2-001';
  const devId = crypto.randomUUID();

  const mockProjects = new Map<string, any>();
  const mockResales = new Map<string, any>();
  const mockRentals = new Map<string, any>();

  mockProjects.set(project1Id, {
    id: project1Id,
    developerId: devId,
    name: 'Koregaon Crest Residences',
    slug: 'koregaon-crest-residences',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    propertyType: 'APARTMENT',
    startingPrice: 28500000,
    priceOnRequest: false,
    possession: 'Dec 2027',
    projectArea: '6.5 Acres',
    address: 'Lane 7, Koregaon Park, Pune',
    developer: { id: devId, name: 'Crestline Estates', slug: 'crestline-estates' },
    location: {
      id: 'loc-kp',
      name: 'Koregaon Park',
      slug: 'koregaon-park',
      latitude: 18.5362,
      longitude: 73.894,
      path: [{ name: 'Pune', type: 'CITY' }],
    },
    rera: { hasVerifiedReraBadge: true, registrationNumber: 'P52100044112' },
    amenities: [
      { id: 'am-1', name: 'Infinity Pool', category: 'LEISURE' },
      { id: 'am-2', name: 'Private Clubhouse', category: 'SOCIAL' },
    ],
    configurations: [
      {
        id: project1CfgA,
        name: '3 BHK Grand',
        bedroomCount: 3,
        typology: '3 BHK',
        carpetArea: 1480,
        builtUpArea: 1790,
        superBuiltUpArea: 2050,
        price: 28500000,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
        effectivePricePerSqft: 19257,
        availability: 'AVAILABLE',
      },
      {
        id: project1CfgB,
        name: '4 BHK Sky Suite',
        bedroomCount: 4,
        typology: '4 BHK',
        carpetArea: 2150,
        builtUpArea: 2560,
        superBuiltUpArea: 2920,
        price: 42000000,
        priceBasis: 'SUPER_BUILT_UP_AREA',
        priceOnRequest: false,
        effectivePricePerSqft: 14384,
        availability: 'FEW_UNITS_LEFT',
      },
    ],
    media: [
      {
        id: 'pm-1',
        url: 'https://media.greathomes.co.in/projects/koregaon-crest/exterior-1.jpg',
        category: 'EXTERIOR',
        mediaType: 'IMAGE',
        altText: 'Facade View',
        caption: 'Evening facade',
        sortOrder: 0,
        isFeatured: true,
      },
      {
        id: 'pm-2',
        url: 'https://media.greathomes.co.in/projects/koregaon-crest/living-2.jpg',
        category: 'INTERIOR',
        mediaType: 'IMAGE',
        altText: 'Living Room',
        caption: null,
        sortOrder: 1,
        isFeatured: false,
      },
      {
        id: 'pm-3',
        url: 'https://media.greathomes.co.in/projects/koregaon-crest/pool-3.jpg',
        category: 'AMENITIES',
        mediaType: 'IMAGE',
        altText: 'Infinity Pool',
        caption: null,
        sortOrder: 2,
        isFeatured: false,
      },
    ],
    hasBrochure: true,
    brochure: { available: true, url: 'https://media.greathomes.co.in/brochures/kc.pdf' },
  });

  mockProjects.set(porProjectId, {
    id: porProjectId,
    developerId: devId,
    name: 'Banyan Reserve Villas',
    slug: 'banyan-reserve-villas',
    status: 'NEW_LAUNCH',
    lifecycleStatus: 'PUBLISHED',
    isPublished: true,
    propertyType: 'VILLA',
    startingPrice: null,
    priceOnRequest: true,
    possession: 'Jun 2028',
    projectArea: '14 Acres',
    address: 'Baner Hills, Pune',
    developer: { id: devId, name: 'Crestline Estates', slug: 'crestline-estates' },
    location: {
      id: 'loc-baner',
      name: 'Baner',
      slug: 'baner',
      latitude: 18.559,
      longitude: 73.7868,
      path: [{ name: 'Pune', type: 'CITY' }],
    },
    rera: { hasVerifiedReraBadge: true, registrationNumber: 'P52100088991' },
    amenities: [{ id: 'am-3', name: 'Private Garden', category: 'LEISURE' }],
    configurations: [],
    media: [
      {
        id: 'por-m-1',
        url: 'https://media.greathomes.co.in/projects/banyan/villa-1.jpg',
        category: 'EXTERIOR',
        mediaType: 'IMAGE',
        altText: 'Villa Exterior',
        caption: null,
        sortOrder: 0,
        isFeatured: true,
      },
    ],
    brochures: [],
  });

  mockResales.set(resale1Id, {
    id: resale1Id,
    slug: 'kalyani-nagar-3bhk-resale',
    status: 'PUBLISHED',
    isVerified: true,
    headline: 'Corner 3 BHK Overlooking Park',
    propertyType: 'APARTMENT',
    typology: '3 BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    askingPrice: 19500000,
    carpetArea: 1320,
    builtUpArea: 1620,
    superBuiltUpArea: 1880,
    plotArea: null,
    possession: 'Immediate',
    furnishing: 'SEMI_FURNISHED',
    furnishings: [
      { id: 'f-1', furnishingItemId: 'fi-1', name: 'Modular Kitchen', slug: 'modular-kitchen', category: 'KITCHEN', icon: 'utensils', quantity: 1, unit: 'SET', brand: 'Hettich', condition: 'EXCELLENT', specification: null, sortOrder: 1 },
      { id: 'f-2', furnishingItemId: 'fi-2', name: 'Wardrobe', slug: 'wardrobe', category: 'BEDROOM', icon: 'door', quantity: 3, unit: 'COUNT', brand: null, condition: 'GOOD', specification: null, sortOrder: 2 },
    ],
    facing: 'EAST',
    floorCategory: 'HIGH',
    bathroomCount: 3,
    balconyCount: 2,
    coveredParking: 2,
    openParking: 0,
    propertyAgeYears: 4,
    totalFloors: 18,
    isCornerPlot: false,
    project: {
      id: 'proj-resale-parent',
      name: 'Verde Enclave',
      developerName: 'Verde Builders',
      developerSlug: 'verde-builders',
      status: 'COMPLETED',
      reraVerified: true,
      location: {
        id: 'loc-kn',
        name: 'Kalyani Nagar',
        slug: 'kalyani-nagar',
        latitude: 18.5463,
        longitude: 73.9033,
        path: [{ name: 'Pune', type: 'CITY' }],
      },
    },
    location: {
      id: 'loc-kn',
      name: 'Kalyani Nagar',
      slug: 'kalyani-nagar',
      latitude: 18.5463,
      longitude: 73.9033,
      path: [{ name: 'Pune', type: 'CITY' }],
    },
    amenities: [{ id: 'am-r1', name: 'Gymnasium', category: 'FITNESS' }],
    media: [
      {
        id: 'rm-1',
        url: 'https://media.greathomes.co.in/resale/verde/living-1.jpg',
        category: 'INTERIOR',
        mediaType: 'IMAGE',
        altText: 'Living area',
        caption: null,
        sortOrder: 0,
        isFeatured: true,
      },
      {
        id: 'rm-2',
        url: 'https://media.greathomes.co.in/resale/verde/balcony-2.jpg',
        category: 'EXTERIOR',
        mediaType: 'IMAGE',
        altText: 'Balcony view',
        caption: null,
        sortOrder: 1,
        isFeatured: false,
      },
    ],
  });

  mockRentals.set(rental1Id, {
    id: rental1Id,
    slug: 'baner-furnished-3bhk-rent',
    status: 'PUBLISHED',
    isVerified: true,
    headline: 'Executive Fully Furnished 3 BHK in Baner',
    propertyType: 'APARTMENT',
    typology: '3 BHK',
    configuration: '3 BHK',
    bedroomCount: 3,
    monthlyRent: 85000,
    maintenance: 8500,
    securityDeposit: 250000,
    carpetArea: 1410,
    builtUpArea: 1720,
    superBuiltUpArea: null,
    plotArea: null,
    furnishing: 'FULLY_FURNISHED',
    furnishings: [
      { id: 'rf-1', furnishingItemId: 'rfi-1', name: 'Split AC', slug: 'split-ac', category: 'APPLIANCE', icon: 'wind', quantity: 4, unit: 'COUNT', brand: 'Daikin', condition: 'EXCELLENT', specification: null, sortOrder: 1 },
      { id: 'rf-2', furnishingItemId: 'rfi-2', name: 'Designer Sofa Set', slug: 'sofa', category: 'LIVING', icon: 'sofa', quantity: 1, unit: 'SET', brand: null, condition: 'EXCELLENT', specification: null, sortOrder: 2 },
      { id: 'rf-3', furnishingItemId: 'rfi-3', name: 'King Bed', slug: 'king-bed', category: 'BEDROOM', icon: 'bed', quantity: 3, unit: 'COUNT', brand: null, condition: 'GOOD', specification: null, sortOrder: 3 },
    ],
    leaseDuration: '11 Months',
    noticePeriod: '2 Months',
    availabilityDate: '2026-05-01',
    facing: 'NORTH',
    floorCategory: 'MID',
    bathroomCount: 3,
    balconyCount: 2,
    coveredParking: 2,
    openParking: 0,
    propertyAgeYears: 2,
    totalFloors: 22,
    project: {
      id: 'proj-rental-parent',
      name: 'Skyline Residences',
      developerName: 'Skyline Group',
      developerSlug: 'skyline-group',
      status: 'COMPLETED',
      reraVerified: true,
      location: {
        id: 'loc-baner',
        name: 'Baner',
        slug: 'baner',
        latitude: 18.559,
        longitude: 73.7868,
        path: [{ name: 'Pune', type: 'CITY' }],
      },
    },
    location: {
      id: 'loc-baner',
      name: 'Baner',
      slug: 'baner',
      latitude: 18.559,
      longitude: 73.7868,
      path: [{ name: 'Pune', type: 'CITY' }],
    },
    amenities: [{ id: 'am-rt1', name: '24x7 Security', category: 'SECURITY' }],
    media: [
      {
        id: 'rtm-1',
        url: 'https://media.greathomes.co.in/rental/skyline/room-1.jpg',
        category: 'INTERIOR',
        mediaType: 'IMAGE',
        altText: 'Furnished living room',
        caption: null,
        sortOrder: 0,
        isFeatured: true,
      },
    ],
  });

  const inventoryService = new PortfolioInventoryService({
    getPublicProjectById: async (id) => mockProjects.get(id) ?? null,
    getPublicResaleById: async (id) => mockResales.get(id) ?? null,
    getPublicRentalById: async (id) => mockRentals.get(id) ?? null,
    getDeveloperById: async (id) => ({ id, status: 'PUBLISHED', slug: 'crestline-estates' }),
  });

  const clientService = new PortfolioClientService(portfolioRepository);
  const portfolioService = new PortfolioService(portfolioRepository, clientService, inventoryService);

  let externalActiveVersionIds = new Set<string>();
  const lifecycleService = new PortfolioVersionLifecycleService(
    portfolioRepository,
    inventoryService,
    {
      isOperationActive: (ver) => externalActiveVersionIds.has(ver.id),
    }
  );

  // Create primary client & portfolio with rich requirements + mixed shortlist
  const clientFull = await clientService.createClient(
    {
      fullName: 'Rohan & Ananya Deshmukh',
      email: 'rohan.deshmukh@private-client.example',
      phone: '+91 98220 11223',
      whatsappNumber: '+91 98220 11223',
      city: 'Pune',
      requirementSummary: 'Looking for a 3-4 BHK luxury residence in East Pune or Baner, plus an interim rental option.',
      budgetMin: 18000000,
      budgetMax: 45000000,
      preferredBedrooms: [4, 3, 3],
      preferredLocations: ['Koregaon Park', 'Kalyani Nagar', 'Baner', 'koregaon park'],
      preferredPropertyTypes: ['APARTMENT', 'VILLA'],
      transactionIntent: 'BOTH',
      notes: 'PRIVATE INTERNAL NOTE: Client has pre-approved loan of 3Cr; prefers quick decision.',
      assignedStaffId: staffId,
    },
    actor
  );

  const portfolioA = await portfolioService.createPortfolio(
    {
      clientId: clientFull.id,
      title: 'Curated Luxury Homes — Pune Shortlist',
      subtitle: 'Handpicked residences aligned with your brief',
      advisorIntroNote: 'We selected four high-conviction options across new launches, ready resale, and executive rental.',
      assignedStaffId: staffId,
      showComparisonMatrix: true,
      // Deliberately omit advisorPhoneOverride / advisorWhatsappOverride to confirm null preservation
    },
    actor
  );

  const itemProj = await portfolioService.addItemToPortfolio(
    portfolioA.id,
    {
      itemType: 'PROJECT',
      projectId: project1Id,
      projectConfigurationId: project1CfgA,
      recommendationTier: 'BEST_MATCH',
      advisorNotes: 'Best match for East Pune lifestyle and carpet area efficiency.',
      curatedMediaIds: ['pm-1', 'pm-2'],
      includeBrochureLink: true,
    },
    actor
  );

  const itemPorProj = await portfolioService.addItemToPortfolio(
    portfolioA.id,
    {
      itemType: 'PROJECT',
      projectId: porProjectId,
      recommendationTier: 'ALTERNATIVE',
      advisorNotes: 'Low-density villa option with indicative pricing.',
      priceOverrideAmount: 22500000,
      priceOverrideLabel: '₹2.25 Cr (Indicative)',
      priceOverrideNote: 'Indicative launch guide shared by developer desk.',
    },
    actor
  );

  const itemResale = await portfolioService.addItemToPortfolio(
    portfolioA.id,
    {
      itemType: 'RESALE_LISTING',
      resaleListingId: resale1Id,
      advisorNotes: 'Immediate possession corner unit.',
      curatedMediaIds: ['rm-1'],
    },
    actor
  );

  const itemRental = await portfolioService.addItemToPortfolio(
    portfolioA.id,
    {
      itemType: 'RENTAL_LISTING',
      rentalListingId: rental1Id,
      advisorNotes: 'Executive interim rental option.',
    },
    actor
  );

  // =========================================================================
  // 1. LIFECYCLE STATE MACHINE TESTS
  // =========================================================================
  console.log('\n[1] Version Lifecycle State Machine');

  await runTest('L1: Valid & invalid portfolio version state transitions enforced', () => {
    assert.equal(isValidPortfolioVersionTransition('GENERATING', 'READY'), true);
    assert.equal(isValidPortfolioVersionTransition('GENERATING', 'FAILED'), true);
    assert.equal(isValidPortfolioVersionTransition('READY', 'SUPERSEDED'), true);

    const invalidPairs: Array<[any, any]> = [
      ['FAILED', 'READY'],
      ['FAILED', 'GENERATING'],
      ['FAILED', 'SUPERSEDED'],
      ['SUPERSEDED', 'READY'],
      ['SUPERSEDED', 'GENERATING'],
      ['SUPERSEDED', 'FAILED'],
      ['READY', 'FAILED'],
      ['READY', 'GENERATING'],
      ['READY', 'READY'],
      ['GENERATING', 'SUPERSEDED'],
      ['GENERATING', 'GENERATING'],
    ];

    for (const [from, to] of invalidPairs) {
      assert.equal(isValidPortfolioVersionTransition(from, to), false, `Expected ${from} -> ${to} invalid`);
      assert.throws(
        () => assertValidPortfolioVersionTransition(from, to),
        (err: any) => err instanceof PortfolioConflictError && err.code === 'INVALID_VERSION_STATE_TRANSITION'
      );
    }
  });

  let v1Id = '';
  await runTest('L2: initiateVersionGeneration creates GENERATING (never READY) and preserves portfolio pointers', async () => {
    const started = await lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor);
    v1Id = started.id;

    assert.equal(started.versionNumber, 1);
    assert.equal(started.versionStatus, 'GENERATING');
    assert.equal(started.templateVersion, TEMPLATE_VERSION);
    assert.equal(started.generatorVersion, GENERATOR_VERSION);
    assert.ok(started.generationStartedAt);
    assert.equal(started.generationCompletedAt, null);
    assert.equal(started.failureReason, null);
    assert.equal(started.supersededAt, null);
    assert.equal(started.pdfFilename, null);
    assert.equal(started.items.length, 4);

    const pf = await portfolioRepository.findPortfolioById(portfolioA.id);
    assert.equal(pf?.latestVersionNumber, 0, 'Portfolio latestVersionNumber must not advance until READY');
    assert.equal(pf?.status, 'DRAFT', 'Portfolio status must remain DRAFT until version becomes READY');
    assert.equal(await lifecycleService.getLatestReadyVersion(portfolioA.id, actor), null);
  });

  await runTest('L3: completeVersionGeneration rejects missing/invalid PDF prerequisites (cannot become READY without artifact)', async () => {
    const validSha = makeSha256('pdf-v1-bytes');

    // Empty storage key
    await assert.rejects(
      () =>
        lifecycleService.completeVersionGeneration(
          portfolioA.id,
          v1Id,
          {
            pdfStorageProvider: 'r2-private',
            pdfStorageKey: '   ',
            pdfFilename: 'portfolio-v1.pdf',
            pdfFileSizeBytes: 120_000,
            pdfPageCount: 6,
            pdfChecksumSha256: validSha,
          },
          actor
        ),
      (err: any) => err instanceof PortfolioValidationError
    );

    // Non-positive file size
    await assert.rejects(
      () =>
        lifecycleService.completeVersionGeneration(
          portfolioA.id,
          v1Id,
          {
            pdfStorageProvider: 'r2-private',
            pdfStorageKey: 'portfolios/test/v1.pdf',
            pdfFilename: 'portfolio-v1.pdf',
            pdfFileSizeBytes: 0,
            pdfPageCount: 6,
            pdfChecksumSha256: validSha,
          },
          actor
        ),
      (err: any) => err instanceof PortfolioValidationError
    );

    // Invalid SHA-256
    await assert.rejects(
      () =>
        lifecycleService.completeVersionGeneration(
          portfolioA.id,
          v1Id,
          {
            pdfStorageProvider: 'r2-private',
            pdfStorageKey: 'portfolios/test/v1.pdf',
            pdfFilename: 'portfolio-v1.pdf',
            pdfFileSizeBytes: 120_000,
            pdfPageCount: 6,
            pdfChecksumSha256: 'not-a-valid-sha256',
          },
          actor
        ),
      (err: any) => err instanceof PortfolioValidationError
    );

    // Version remains GENERATING
    const active = await lifecycleService.getActiveGeneratingVersion(portfolioA.id, actor);
    assert.equal(active?.id, v1Id);
    assert.equal(active?.versionStatus, 'GENERATING');
  });

  await runTest('L4: completeVersionGeneration transitions GENERATING -> READY and updates portfolio', async () => {
    const readyV1 = await lifecycleService.completeVersionGeneration(
      portfolioA.id,
      v1Id,
      {
        pdfStorageProvider: 'r2-private',
        pdfStorageKey: `portfolios/${portfolioA.id}/v1.pdf`,
        pdfFilename: 'GH-PF-v1.pdf',
        pdfFileSizeBytes: 345_678,
        pdfPageCount: 7,
        pdfChecksumSha256: makeSha256('pdf-v1-content'),
      },
      actor
    );

    assert.equal(readyV1.versionStatus, 'READY');
    assert.equal(readyV1.pdfFilename, 'GH-PF-v1.pdf');
    assert.equal(readyV1.pdfFileSizeBytes, 345_678);
    assert.equal(readyV1.pdfPageCount, 7);
    assert.equal(readyV1.failureReason, null);
    assert.equal(readyV1.supersededAt, null);
    assert.ok(readyV1.generationCompletedAt);

    const pf = await portfolioRepository.findPortfolioById(portfolioA.id);
    assert.equal(pf?.latestVersionNumber, 1);
    assert.equal(pf?.status, 'READY');
    assert.ok(pf?.lastGeneratedAt);
  });

  let v2Id = '';
  await runTest('L5: failVersionGeneration records sanitized failureReason and preserves prior READY v1 intact', async () => {
    const startedV2 = await lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor);
    v2Id = startedV2.id;
    assert.equal(startedV2.versionNumber, 2);
    assert.equal(startedV2.versionStatus, 'GENERATING');

    const unsafeErr =
      'R2 upload failed for https://acct.r2.cloudflarestorage.com/greathomes-private/secret.pdf token=gh_secret_abc123456789012345678901234567890 contact admin@greathomes.co.in or +91 98220 11223';

    const failedV2 = await lifecycleService.failVersionGeneration(portfolioA.id, v2Id, unsafeErr, actor);
    assert.equal(failedV2.versionStatus, 'FAILED');
    assert.ok(failedV2.generationCompletedAt);
    assert.ok(failedV2.failureReason);
    assert.equal(failedV2.failureReason?.includes('r2.cloudflarestorage.com'), false, 'URL must be redacted');
    assert.equal(failedV2.failureReason?.includes('gh_secret_'), false, 'Token must be redacted');
    assert.equal(failedV2.failureReason?.includes('admin@greathomes.co.in'), false, 'Email must be redacted');
    assert.equal(failedV2.failureReason?.includes('98220'), false, 'Phone must be redacted');

    // Prior READY v1 must remain completely untouched
    const latestReady = await lifecycleService.getLatestReadyVersion(portfolioA.id, actor);
    assert.equal(latestReady?.id, v1Id);
    assert.equal(latestReady?.versionNumber, 1);
    assert.equal(latestReady?.versionStatus, 'READY');
    assert.equal(latestReady?.supersededAt, null);

    const pf = await portfolioRepository.findPortfolioById(portfolioA.id);
    assert.equal(pf?.latestVersionNumber, 1, 'Failed v2 must not overwrite latestVersionNumber');
  });

  let v3Id = '';
  await runTest('L6: New READY v3 atomically supersedes prior READY v1 while preserving v1 historical snapshot', async () => {
    const startedV3 = await lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor);
    v3Id = startedV3.id;
    assert.equal(startedV3.versionNumber, 3);
    assert.equal(startedV3.versionStatus, 'GENERATING');

    // While v3 is still GENERATING, v1 MUST STILL be READY
    const stillReady = await lifecycleService.getLatestReadyVersion(portfolioA.id, actor);
    assert.equal(stillReady?.id, v1Id);
    assert.equal(stillReady?.versionStatus, 'READY');

    const readyV3 = await lifecycleService.completeVersionGeneration(
      portfolioA.id,
      v3Id,
      {
        pdfStorageProvider: 'r2-private',
        pdfStorageKey: `portfolios/${portfolioA.id}/v3.pdf`,
        pdfFilename: 'GH-PF-v3.pdf',
        pdfFileSizeBytes: 412_000,
        pdfPageCount: 8,
        pdfChecksumSha256: makeSha256('pdf-v3-content'),
      },
      actor
    );
    assert.equal(readyV3.versionStatus, 'READY');
    assert.equal(readyV3.versionNumber, 3);

    // v1 is now SUPERSEDED with full historical snapshot preserved; v2 remains FAILED
    const v1Detail = await portfolioService.getVersionDetail(portfolioA.id, v1Id, actor);
    assert.equal(v1Detail.versionStatus, 'SUPERSEDED');
    assert.ok(v1Detail.supersededAt);
    assert.equal(v1Detail.items.length, 4, 'Historical v1 snapshot items must remain preserved');
    assert.equal(v1Detail.portfolioHeaderSnapshot.clientName, 'Rohan & Ananya Deshmukh');

    const v2Detail = await portfolioService.getVersionDetail(portfolioA.id, v2Id, actor);
    assert.equal(v2Detail.versionStatus, 'FAILED');

    const latestReady = await lifecycleService.getLatestReadyVersion(portfolioA.id, actor);
    assert.equal(latestReady?.id, v3Id);
    assert.equal(latestReady?.versionNumber, 3);

    const pf = await portfolioRepository.findPortfolioById(portfolioA.id);
    assert.equal(pf?.latestVersionNumber, 3);
  });

  await runTest('L7: Persisted invalid transitions (FAILED->READY, SUPERSEDED->READY, READY->FAILED) throw 409', async () => {
    const dummyArtifact = {
      pdfStorageProvider: 'r2-private',
      pdfStorageKey: 'portfolios/x/y.pdf',
      pdfFilename: 'y.pdf',
      pdfFileSizeBytes: 10_000,
      pdfPageCount: 2,
      pdfChecksumSha256: makeSha256('dummy'),
    };

    await assert.rejects(
      () => lifecycleService.completeVersionGeneration(portfolioA.id, v2Id, dummyArtifact, actor),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'INVALID_VERSION_STATE_TRANSITION'
    );
    await assert.rejects(
      () => lifecycleService.completeVersionGeneration(portfolioA.id, v1Id, dummyArtifact, actor),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'INVALID_VERSION_STATE_TRANSITION'
    );
    await assert.rejects(
      () => lifecycleService.failVersionGeneration(portfolioA.id, v3Id, 'should fail', actor),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'INVALID_VERSION_STATE_TRANSITION'
    );
    await assert.rejects(
      () => lifecycleService.failVersionGeneration(portfolioA.id, v1Id, 'should fail', actor),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'INVALID_VERSION_STATE_TRANSITION'
    );
  });

  // =========================================================================
  // 2. CONCURRENCY PROTECTION & SAFE RECOVERY TESTS
  // =========================================================================
  console.log('\n[2] Concurrency Protection & Safe Abandoned-Generation Recovery');

  const portfolioB = await portfolioService.createPortfolio(
    {
      clientId: clientFull.id,
      title: 'Secondary Shortlist — Concurrency Check',
      assignedStaffId: staffId,
      showComparisonMatrix: true,
    },
    actor
  );
  await portfolioService.addItemToPortfolio(
    portfolioB.id,
    {
      itemType: 'RESALE_LISTING',
      resaleListingId: resale1Id,
    },
    actor
  );

  let concurrentActiveId = '';
  await runTest('C1: Simultaneous generation requests for same portfolio -> 1 succeeds, 1 gets 409 VERSION_GENERATION_IN_PROGRESS', async () => {
    const results = await Promise.allSettled([
      lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor),
      lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor),
    ]);

    const fulfilled = results.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    assert.equal(fulfilled.length, 1, 'Exactly one concurrent generation request must succeed');
    assert.equal(rejected.length, 1, 'Second concurrent generation request must be rejected');

    const conflictErr = rejected[0].reason;
    assert.ok(conflictErr instanceof PortfolioConflictError);
    assert.equal(conflictErr.statusCode, 409);
    assert.equal(conflictErr.code, 'VERSION_GENERATION_IN_PROGRESS');

    concurrentActiveId = fulfilled[0].value.id;
    assert.equal(fulfilled[0].value.versionNumber, 4);
    assert.equal(fulfilled[0].value.versionStatus, 'GENERATING');
  });

  await runTest('C2: Different portfolios can generate concurrently without blocking each other', async () => {
    const pfBVersion = await lifecycleService.initiateVersionGeneration(portfolioB.id, {}, actor);
    assert.equal(pfBVersion.versionStatus, 'GENERATING');
    assert.equal(pfBVersion.versionNumber, 1);

    await lifecycleService.failVersionGeneration(portfolioB.id, pfBVersion.id, 'Clean up test run', actor);
  });

  await runTest('C3: Safe abandoned-generation recovery verifies active state before failing (never blind timeout)', async () => {
    const thirtyMinutesLater = new Date(Date.now() + 30 * 60 * 1000);

    // 1. Locally active -> MUST refuse even when 30 minutes past threshold!
    await assert.rejects(
      () =>
        lifecycleService.recoverAbandonedGeneratingVersion(portfolioA.id, concurrentActiveId, actor, {
          staleThresholdMs: 60_000,
          now: thirtyMinutesLater,
        }),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'VERSION_GENERATION_STILL_ACTIVE'
    );

    // 2. Unregister locally, mark externally active -> MUST STILL refuse!
    lifecycleService.unregisterActiveOperation(concurrentActiveId);
    externalActiveVersionIds.add(concurrentActiveId);

    await assert.rejects(
      () =>
        lifecycleService.recoverAbandonedGeneratingVersion(portfolioA.id, concurrentActiveId, actor, {
          staleThresholdMs: 60_000,
          now: thirtyMinutesLater,
        }),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'VERSION_GENERATION_STILL_ACTIVE'
    );

    // 3. External worker confirmed dead, BUT elapsed time is below stale threshold -> refuse
    externalActiveVersionIds.delete(concurrentActiveId);
    await assert.rejects(
      () =>
        lifecycleService.recoverAbandonedGeneratingVersion(portfolioA.id, concurrentActiveId, actor, {
          staleThresholdMs: 5 * 60 * 1000,
          now: new Date(Date.now() + 30_000),
        }),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'VERSION_GENERATION_NOT_STALE'
    );

    // 4. Optimistic concurrency check: if heartbeat touches updatedAt between read & write, repository rejects
    const snapshotBeforeHeartbeat = await portfolioRepository.findVersionById(portfolioA.id, concurrentActiveId);
    assert.ok(snapshotBeforeHeartbeat);
    await new Promise((r) => setTimeout(r, 15));
    await lifecycleService.recordGenerationHeartbeat(portfolioA.id, concurrentActiveId);

    await assert.rejects(
      () =>
        portfolioRepository.markVersionFailed({
          portfolioId: portfolioA.id,
          versionId: concurrentActiveId,
          failureReason: 'stale check race',
          expectedUpdatedAt: snapshotBeforeHeartbeat!.version.updatedAt,
        }),
      (err: any) => err instanceof PortfolioConflictError && err.code === 'VERSION_GENERATION_ACTIVITY_DETECTED'
    );

    // 5. Genuinely abandoned (inactive locally & externally + past threshold + stable updatedAt) -> recovers cleanly!
    const recovered = await lifecycleService.recoverAbandonedGeneratingVersion(
      portfolioA.id,
      concurrentActiveId,
      actor,
      {
        staleThresholdMs: 60_000,
        now: thirtyMinutesLater,
      }
    );
    assert.equal(recovered.versionStatus, 'FAILED');
    assert.ok(recovered.failureReason?.includes('abandoned'));

    // Prior READY v3 remains preserved & lock is released so v5 can start cleanly!
    const latestReady = await lifecycleService.getLatestReadyVersion(portfolioA.id, actor);
    assert.equal(latestReady?.id, v3Id);
    const v5 = await lifecycleService.initiateVersionGeneration(portfolioA.id, {}, actor);
    assert.equal(v5.versionNumber, 5);
    assert.equal(v5.versionStatus, 'GENERATING');
    await lifecycleService.failVersionGeneration(portfolioA.id, v5.id, 'Reset lock for snapshot tests', actor);
  });

  // =========================================================================
  // 3. SNAPSHOT ENRICHMENT & IMMUTABILITY TESTS
  // =========================================================================
  console.log('\n[3] Snapshot Enrichment & Immutability');

  await runTest('S1: Header snapshot includes complete client requirements & excludes private contact/notes', async () => {
    const v3Detail = await portfolioService.getVersionDetail(portfolioA.id, v3Id, actor);
    const hdr = v3Detail.portfolioHeaderSnapshot;

    assert.equal(hdr.clientName, 'Rohan & Ananya Deshmukh');
    assert.equal(hdr.clientCity, 'Pune');
    assert.equal(hdr.clientTransactionIntent, 'BOTH');
    assert.equal(hdr.clientBudgetMin, 18000000);
    assert.equal(hdr.clientBudgetMax, 45000000);
    assert.deepEqual(hdr.clientPreferredBedrooms, [3, 4], 'Bedrooms deduplicated and sorted');
    assert.deepEqual(hdr.clientPreferredLocations, ['Koregaon Park', 'Kalyani Nagar', 'Baner']);
    assert.deepEqual(hdr.clientPreferredPropertyTypes, ['APARTMENT', 'VILLA']);
    assert.ok(hdr.clientRequirementSummary?.includes('3-4 BHK'));
    assert.equal(hdr.advisorRole, 'SALES_EXECUTIVE');
    // Missing advisor phone & WhatsApp stay null (omitted in PDF)
    assert.equal(hdr.advisorPhone, null);
    assert.equal(hdr.advisorWhatsapp, null);

    // Private client info MUST NOT exist on header snapshot
    const hdrRecord = hdr as unknown as Record<string, unknown>;
    for (const forbidden of [
      'email',
      'phone',
      'whatsappNumber',
      'clientEmail',
      'clientPhone',
      'clientWhatsapp',
      'notes',
      'customerId',
      'sourceEnquiryId',
      'ownerStaffId',
      'assignedStaffId',
    ]) {
      assert.equal(forbidden in hdrRecord, false, `Header snapshot must not contain '${forbidden}'`);
    }
    assertCleanFrozenSnapshot(hdr, 'v3HeaderSnapshot');
  });

  await runTest('S2: Missing client preferences remain null — never invented', async () => {
    const minimalClient = await clientService.createClient(
      {
        fullName: 'Vikram Rao',
        transactionIntent: 'BUY',
        assignedStaffId: staffId,
      },
      actor
    );
    const minimalPortfolio = await portfolioService.createPortfolio(
      {
        clientId: minimalClient.id,
        title: 'Minimal Brief Portfolio',
        assignedStaffId: staffId,
      },
      actor
    );
    await portfolioService.addItemToPortfolio(
      minimalPortfolio.id,
      { itemType: 'RESALE_LISTING', resaleListingId: resale1Id },
      actor
    );

    const minVer = await lifecycleService.initiateVersionGeneration(minimalPortfolio.id, {}, actor);
    assert.equal(minVer.portfolioHeaderSnapshot.clientPreferredBedrooms, null);
    assert.equal(minVer.portfolioHeaderSnapshot.clientPreferredLocations, null);
    assert.equal(minVer.portfolioHeaderSnapshot.clientPreferredPropertyTypes, null);
    assert.equal(minVer.portfolioHeaderSnapshot.clientBudgetMin, null);
    assert.equal(minVer.portfolioHeaderSnapshot.clientBudgetMax, null);
    assert.equal(minVer.portfolioHeaderSnapshot.clientRequirementSummary, null);
    assert.equal(minVer.portfolioHeaderSnapshot.advisorPhone, null);
    assert.equal(minVer.portfolioHeaderSnapshot.advisorWhatsapp, null);
    await lifecycleService.failVersionGeneration(minimalPortfolio.id, minVer.id, 'test cleanup', actor);
  });

  await runTest('S3: Category-aware comparison matrix separates Project, Resale, Rental & POR Override cleanly', async () => {
    const v3Detail = await portfolioService.getVersionDetail(portfolioA.id, v3Id, actor);
    const matrix = v3Detail.comparisonMatrixSnapshot;
    assert.ok(matrix && matrix.length === 4);

    const projRow = matrix.find((r) => r.itemId === itemProj.id)!;
    assert.equal(projRow.comparisonCategory, 'PROJECT');
    assert.equal(projRow.pricingUnit, 'TOTAL_PRICE');
    assert.equal(projRow.projectName, 'Koregaon Crest Residences');
    assert.equal(projRow.selectedConfigurationName, '3 BHK Grand');
    assert.equal(projRow.sourcePriceAmount, 28500000);
    assert.equal(projRow.sourcePriceBasis, 'CARPET_AREA');
    assert.equal(projRow.areaBasis, 'CARPET');
    assert.equal(projRow.isPriceOverride, false);
    assert.equal(projRow.priceOverrideAmount, null);
    assert.equal(projRow.monthlyRentAmount, null);
    assert.equal(projRow.maintenanceAmount, null);
    assert.equal(projRow.securityDepositAmount, null);
    assert.equal(projRow.recommendationTier, 'BEST_MATCH');

    const porRow = matrix.find((r) => r.itemId === itemPorProj.id)!;
    assert.equal(porRow.comparisonCategory, 'PROJECT');
    assert.equal(porRow.pricingUnit, 'TOTAL_PRICE');
    assert.equal(porRow.sourcePriceOnRequest, true);
    assert.equal(porRow.sourcePriceAmount, null);
    assert.equal(porRow.sourcePriceLabel, 'Price on Request');
    assert.equal(porRow.isPriceOverride, true);
    assert.equal(porRow.priceOverrideAmount, 22500000);
    assert.equal(porRow.priceOverrideLabel, '₹2.25 Cr (Indicative)');
    assert.equal(porRow.priceOverrideNote, 'Indicative launch guide shared by developer desk.');
    assert.equal(porRow.displayedPriceAmount, 22500000);
    // Source project remains completely unmutated!
    assert.equal(mockProjects.get(porProjectId).startingPrice, null);
    assert.equal(mockProjects.get(porProjectId).priceOnRequest, true);

    const resaleRow = matrix.find((r) => r.itemId === itemResale.id)!;
    assert.equal(resaleRow.comparisonCategory, 'RESALE');
    assert.equal(resaleRow.pricingUnit, 'TOTAL_PRICE');
    assert.equal(resaleRow.projectName, 'Verde Enclave');
    assert.equal(resaleRow.sourcePriceAmount, 19500000);
    assert.equal(resaleRow.sourcePriceBasis, 'ASKING_PRICE');
    assert.equal(resaleRow.areaBasis, 'CARPET');
    assert.equal(resaleRow.furnishing, 'SEMI_FURNISHED');
    assert.deepEqual(resaleRow.furnishingDetails, ['Modular Kitchen (Hettich)', 'Wardrobe × 3']);
    assert.equal(resaleRow.monthlyRentAmount, null);
    assert.equal(resaleRow.maintenanceAmount, null);
    assert.equal(resaleRow.securityDepositAmount, null);

    const rentalRow = matrix.find((r) => r.itemId === itemRental.id)!;
    assert.equal(rentalRow.comparisonCategory, 'RENTAL');
    assert.equal(rentalRow.pricingUnit, 'MONTHLY_RENT', 'Rental pricingUnit must be distinct from purchase TOTAL_PRICE');
    assert.equal(rentalRow.projectName, 'Skyline Residences');
    assert.equal(rentalRow.monthlyRentAmount, 85000);
    assert.equal(rentalRow.maintenanceAmount, 8500);
    assert.equal(rentalRow.securityDepositAmount, 250000);
    assert.equal(rentalRow.sourcePriceBasis, 'MONTHLY_RENT');
    assert.equal(rentalRow.furnishing, 'FULLY_FURNISHED');
    assert.deepEqual(rentalRow.furnishingDetails, ['Split AC × 4 (Daikin)', 'Designer Sofa Set', 'King Bed × 3']);

    const rentalSnap = v3Detail.items.find((i) => i.portfolioItemId === itemRental.id)!.snapshotData;
    assert.equal(rentalSnap.monthlyRentAmount, 85000);
    assert.equal(rentalSnap.maintenanceAmount, 8500);
    assert.equal(rentalSnap.securityDepositAmount, 250000);
    assert.equal(rentalSnap.leaseDuration, '11 Months');
    assert.equal(rentalSnap.noticePeriod, '2 Months');
    assert.equal(rentalSnap.availabilityDate, '2026-05-01');
  });

  await runTest('S4: Full immutability after editing source listings, reordering items & modifying client requirements', async () => {
    const beforeV3 = await portfolioService.getVersionDetail(portfolioA.id, v3Id, actor);
    const beforeJson = JSON.stringify(beforeV3);

    // Mutate source inventory
    mockProjects.get(project1Id).name = 'MUTATED PROJECT TITLE';
    mockProjects.get(project1Id).configurations[0].price = 99900000;
    mockResales.get(resale1Id).askingPrice = 55500000;
    mockRentals.get(rental1Id).monthlyRent = 199000;
    mockRentals.get(rental1Id).securityDeposit = 999000;

    // Reorder items in portfolioA
    await portfolioService.reorderPortfolioItems(
      portfolioA.id,
      { itemIds: [itemRental.id, itemResale.id, itemPorProj.id, itemProj.id] },
      actor
    );

    // Modify client requirements
    await clientService.updateClient(
      clientFull.id,
      {
        fullName: 'MUTATED CLIENT NAME',
        budgetMax: 90000000,
        preferredBedrooms: [5],
        preferredLocations: ['Viman Nagar'],
        preferredPropertyTypes: ['PENTHOUSE'],
      },
      actor
    );

    const afterV3 = await portfolioService.getVersionDetail(portfolioA.id, v3Id, actor);
    assert.equal(JSON.stringify(afterV3), beforeJson, 'Frozen v3 snapshot must be 100% immutable');
    assert.equal(afterV3.portfolioHeaderSnapshot.clientName, 'Rohan & Ananya Deshmukh');
    assert.deepEqual(afterV3.portfolioHeaderSnapshot.clientPreferredBedrooms, [3, 4]);
    assert.equal(afterV3.items[0].snapshotData.title, 'Koregaon Crest Residences');
    assert.equal(afterV3.items[0].displayedPriceAmount, 28500000);
  });

  // =========================================================================
  // 4. SECURITY, ALLOWLIST & ENUM/ROLE VALIDATION TESTS
  // =========================================================================
  console.log('\n[4] Security, Allowlist & Enum/Role Validation');

  await runTest('SEC1: Frozen snapshotData strictly excludes availableMedia, availableConfigurations & private keys', async () => {
    const v3Detail = await portfolioService.getVersionDetail(portfolioA.id, v3Id, actor);
    for (const item of v3Detail.items) {
      const snapObj = item.snapshotData as unknown as Record<string, unknown>;
      assert.equal('availableMedia' in snapObj, false, 'availableMedia must NEVER be persisted in frozen snapshotData');
      assert.equal(
        'availableConfigurations' in snapObj,
        false,
        'availableConfigurations must NEVER be persisted in frozen snapshotData'
      );
      assert.equal('curatedMediaIds' in snapObj, false, 'curatedMediaIds must NEVER be persisted in frozen snapshotData');
      assertCleanFrozenSnapshot(item.snapshotData, `v3Item.${item.id}`);
      assertZeroPrivatePiiInObject(item.snapshotData, `v3ItemPii.${item.id}`);
    }
    assertZeroPrivatePiiInObject(v3Detail, 'v3DetailTopLevel');
  });

  await runTest('SEC2: assertCleanFrozenSnapshot & assertZeroPrivatePiiInObject reject forbidden/editor/PII keys', () => {
    for (const key of [
      'availableMedia',
      'availableConfigurations',
      'ownerPhone',
      'brokerEmail',
      'partnerName',
      'internalNotes',
      'clientPhone',
      'assignedStaffId',
    ]) {
      assert.throws(() => assertCleanFrozenSnapshot({ nested: { [key]: 'leak' } }, 'test'));
    }
    assert.throws(() => assertZeroPrivatePiiInObject({ ownerPhone: '+919999999999' }, 'test'));
    assert.equal(
      sanitizeVersionFailureReason('Error connecting postgres://user:pass@host/db password=supersecret').includes('pass@'),
      false
    );
  });

  await runTest('SEC3: Invalid enum/role values rejected BEFORE storing snapshot', async () => {
    const pf = (await portfolioRepository.findPortfolioById(portfolioA.id))!;
    const client = (await portfolioRepository.findClientById(portfolioA.clientId))!;

    // Invalid transactionIntent
    assert.throws(
      () =>
        buildValidatedHeaderSnapshot(
          pf,
          { ...client, transactionIntent: 'INVALID_INTENT' as any },
          null,
          actor,
          new Date().toISOString()
        ),
      (err: any) => err instanceof PortfolioValidationError
    );

    // Invalid preferredPropertyTypes
    assert.throws(
      () =>
        buildValidatedHeaderSnapshot(
          pf,
          { ...client, preferredPropertyTypes: ['APARTMENT', 'SPACESHIP' as any] },
          null,
          actor,
          new Date().toISOString()
        ),
      (err: any) => err instanceof PortfolioValidationError
    );

    // Invalid staff role when no advisorRoleOverride is set
    assert.throws(
      () =>
        buildValidatedHeaderSnapshot(
          { ...pf, advisorRoleOverride: null },
          client,
          { name: 'Rogue', role: 'HACKER_ROOT', email: 'r@x.test' },
          actor,
          new Date().toISOString()
        ),
      (err: any) => err instanceof PortfolioValidationError
    );
  });

  await runTest('SEC4: Legacy prepareVersionSnapshot also outputs strictly clean FrozenPropertySnapshotDto', async () => {
    const legacyPrepared = await portfolioService.prepareVersionSnapshot(portfolioB.id, {}, actor);
    assert.equal(legacyPrepared.versionStatus, 'READY');
    for (const item of legacyPrepared.items) {
      const snapObj = item.snapshotData as unknown as Record<string, unknown>;
      assert.equal('availableMedia' in snapObj, false);
      assert.equal('availableConfigurations' in snapObj, false);
      assertCleanFrozenSnapshot(item.snapshotData, 'legacyPreparedItem');
    }
    assertCleanFrozenSnapshot(legacyPrepared.portfolioHeaderSnapshot, 'legacyPreparedHeader');
    assertCleanFrozenSnapshot(legacyPrepared.comparisonMatrixSnapshot, 'legacyPreparedMatrix');
  });

  // =========================================================================
  // 5. LIVE NEON PREVIEW POSTGRESQL VERIFICATION
  // =========================================================================
  console.log('\n[5] Live Neon Preview PostgreSQL Concurrency & Lifecycle Parity');

  const previewUrl = process.env.PREVIEW_DATABASE_URL?.trim();
  if (previewUrl) {
    await runTest('PG-PREVIEW: Live Postgres partial unique index, concurrency 409, READY supersession & FAILED preservation', async () => {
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

      const pool = new Pool({ connectionString: sslUrl, max: 8 });
      const previewDb = drizzle(pool, { schema: pgSchema });
      const pgRepo = new PortfolioRepositoryPostgres(() => previewDb as any);

      const suffix = crypto.randomBytes(4).toString('hex');
      const tempStaffId = `p4s2-pg-staff-${suffix}`;
      const tempDevId = crypto.randomUUID();
      const tempLocId = crypto.randomUUID();
      const tempProjId = crypto.randomUUID();
      const createdClientIds: string[] = [];
      const createdPortfolioIds: string[] = [];

      const prevProvider = process.env.PERSISTENCE_PROVIDER;
      process.env.PERSISTENCE_PROVIDER = 'postgres';

      try {
        await previewDb.insert(pgSchema.staffUsers).values({
          id: tempStaffId,
          email: `${tempStaffId}@test.local`,
          name: 'Phase 4 Stage 2 PG Tester',
          role: 'SALES_EXECUTIVE',
          enabled: true,
        } as any);

        await previewDb.insert(pgSchema.developers).values({
          id: tempDevId,
          name: `P4S2 PG Dev ${suffix}`,
          slug: `test-p4s2-pg-dev-${suffix}`,
          status: 'PUBLISHED',
        } as any);

        await previewDb.insert(pgSchema.locations).values({
          id: tempLocId,
          name: `P4S2 PG Loc ${suffix}`,
          slug: `test-p4s2-pg-loc-${suffix}`,
          type: 'AREA',
        } as any);

        await previewDb.insert(pgSchema.projects).values({
          id: tempProjId,
          developerId: tempDevId,
          locationId: tempLocId,
          name: `P4S2 PG Proj ${suffix}`,
          slug: `test-p4s2-pg-proj-${suffix}`,
          status: 'UNDER_CONSTRUCTION',
          lifecycleStatus: 'PUBLISHED',
          propertyType: 'APARTMENT',
          startingPrice: 15000000,
          isPublished: true,
        } as any);

        const client = await pgRepo.createClient({
          fullName: `P4S2 PG Client ${suffix}`,
          transactionIntent: 'BUY',
          preferredBedrooms: [3, 4],
          preferredLocations: ['Koregaon Park'],
          preferredPropertyTypes: ['APARTMENT'],
          assignedStaffId: tempStaffId,
          createdByStaffId: tempStaffId,
        });
        createdClientIds.push(client.id);

        const pf = await pgRepo.createPortfolio({
          portfolioCode: `GH-PF-P4S2-${suffix.toUpperCase()}`,
          clientId: client.id,
          title: `P4S2 PG Portfolio ${suffix}`,
          ownerStaffId: tempStaffId,
          assignedStaffId: tempStaffId,
          showComparisonMatrix: true,
          defaultShareExpiryDays: 30,
          defaultBrochureExpiryDays: 30,
        });
        createdPortfolioIds.push(pf.id);

        const item = await pgRepo.addItem({
          portfolioId: pf.id,
          itemType: 'PROJECT',
          projectId: tempProjId,
          recommendationTier: 'BEST_MATCH',
          advisorRecommended: true,
          includeBrochureLink: false,
          addedByStaffId: tempStaffId,
        });

        const baseHeader = {
          portfolioId: pf.id,
          portfolioCode: pf.portfolioCode,
          title: pf.title,
          subtitle: null,
          advisorIntroNote: null,
          clientName: client.fullName,
          clientCity: null,
          clientTransactionIntent: 'BUY' as const,
          clientRequirementSummary: null,
          clientBudgetMin: null,
          clientBudgetMax: null,
          clientPreferredBedrooms: [3, 4],
          clientPreferredLocations: ['Koregaon Park'],
          clientPreferredPropertyTypes: ['APARTMENT' as const],
          advisorName: 'PG Tester',
          advisorRole: 'SALES_EXECUTIVE',
          advisorPhone: null,
          advisorWhatsapp: null,
          advisorEmail: null,
          showComparisonMatrix: true,
          generatedAtIso: new Date().toISOString(),
        };

        const baseItem = {
          portfolioItemId: item.id,
          itemType: 'PROJECT' as const,
          projectId: tempProjId,
          resaleListingId: null,
          rentalListingId: null,
          projectConfigurationId: null,
          sortOrder: 0,
          advisorRecommended: true,
          recommendationTier: 'BEST_MATCH' as const,
          advisorNotes: null,
          includeBrochureLink: false,
          displayedPriceLabel: '₹1.50 Cr',
          displayedPriceAmount: 15000000,
          isPriceOverride: false,
          priceOverrideNote: null,
          canonicalPublicUrl: `/projects/test-p4s2-pg-proj-${suffix}`,
          snapshotData: {
            itemType: 'PROJECT',
            sourceId: tempProjId,
            title: `P4S2 PG Proj ${suffix}`,
            propertyType: 'APARTMENT',
          },
        };

        // 1. Concurrent initiateVersionGeneration on live Postgres -> strictly 1 succeeds, 1 gets 409
        const concurrent = await Promise.allSettled([
          pgRepo.initiateVersionGeneration({
            portfolioId: pf.id,
            portfolioHeaderSnapshot: baseHeader,
            comparisonMatrixSnapshot: null,
            templateVersion: TEMPLATE_VERSION,
            generatorVersion: GENERATOR_VERSION,
            shareExpiryDays: 30,
            brochureAccessExpiryDays: 30,
            generatedByStaffId: tempStaffId,
            items: [baseItem],
          }),
          pgRepo.initiateVersionGeneration({
            portfolioId: pf.id,
            portfolioHeaderSnapshot: baseHeader,
            comparisonMatrixSnapshot: null,
            templateVersion: TEMPLATE_VERSION,
            generatorVersion: GENERATOR_VERSION,
            shareExpiryDays: 30,
            brochureAccessExpiryDays: 30,
            generatedByStaffId: tempStaffId,
            items: [baseItem],
          }),
        ]);

        const ok = concurrent.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
        const err = concurrent.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        assert.equal(ok.length, 1, 'Live Postgres must allow only 1 active GENERATING version');
        assert.equal(err.length, 1, 'Live Postgres must reject second concurrent GENERATING');
        assert.ok(err[0].reason instanceof PortfolioConflictError);
        assert.equal(err[0].reason.code, 'VERSION_GENERATION_IN_PROGRESS');

        const pgV1 = ok[0].value.version;
        assert.equal(pgV1.versionNumber, 1);
        assert.equal(pgV1.versionStatus, 'GENERATING');
        assert.equal(pgV1.templateVersion, TEMPLATE_VERSION);
        assert.equal(pgV1.generatorVersion, GENERATOR_VERSION);

        // 2. Direct raw INSERT of a second GENERATING row hits partial unique index uq_portfolio_versions_single_generating (23505)
        let rawUniqueViolation = false;
        try {
          await previewDb.insert(pgSchema.portfolioVersions).values({
            portfolioId: pf.id,
            versionNumber: 99,
            versionStatus: 'GENERATING',
            itemCount: 1,
            portfolioHeaderSnapshot: baseHeader as any,
            templateVersion: TEMPLATE_VERSION,
            generatorVersion: GENERATOR_VERSION,
            generationStartedAt: new Date(),
            shareExpiryDays: 30,
            brochureAccessExpiryDays: 30,
            generatedByStaffId: tempStaffId,
          });
        } catch (pgErr: any) {
          const code = pgErr?.code ?? pgErr?.cause?.code;
          const constraint = pgErr?.constraint ?? pgErr?.cause?.constraint;
          if (code === '23505' && constraint === 'uq_portfolio_versions_single_generating') {
            rawUniqueViolation = true;
          }
        }
        assert.equal(
          rawUniqueViolation,
          true,
          'Raw duplicate GENERATING insert must be blocked by uq_portfolio_versions_single_generating'
        );

        // 3. Mark v1 READY
        const pgV1Ready = await pgRepo.markVersionReady({
          portfolioId: pf.id,
          versionId: pgV1.id,
          pdfStorageProvider: 'r2-private',
          pdfStorageKey: `portfolios/${pf.id}/v1.pdf`,
          pdfFilename: 'pg-v1.pdf',
          pdfFileSizeBytes: 220_000,
          pdfPageCount: 5,
          pdfChecksumSha256: makeSha256('pg-v1'),
        });
        assert.equal(pgV1Ready.versionStatus, 'READY');
        assert.ok(pgV1Ready.generationCompletedAt);

        // 4. Start v2 and fail it -> v1 remains READY
        const pgV2 = (
          await pgRepo.initiateVersionGeneration({
            portfolioId: pf.id,
            portfolioHeaderSnapshot: baseHeader,
            comparisonMatrixSnapshot: null,
            templateVersion: TEMPLATE_VERSION,
            generatorVersion: GENERATOR_VERSION,
            shareExpiryDays: 30,
            brochureAccessExpiryDays: 30,
            generatedByStaffId: tempStaffId,
            items: [baseItem],
          })
        ).version;
        const pgV2Failed = await pgRepo.markVersionFailed({
          portfolioId: pf.id,
          versionId: pgV2.id,
          failureReason: 'Simulated PDF renderer crash',
        });
        assert.equal(pgV2Failed.versionStatus, 'FAILED');
        assert.equal(pgV2Failed.failureReason, 'Simulated PDF renderer crash');

        const latestReadyAfterFail = await pgRepo.findLatestReadyVersionByPortfolioId(pf.id);
        assert.equal(latestReadyAfterFail?.version.id, pgV1.id);

        // 5. Start v3 and mark READY -> atomically supersedes v1 with supersededAt
        const pgV3 = (
          await pgRepo.initiateVersionGeneration({
            portfolioId: pf.id,
            portfolioHeaderSnapshot: baseHeader,
            comparisonMatrixSnapshot: null,
            templateVersion: TEMPLATE_VERSION,
            generatorVersion: GENERATOR_VERSION,
            shareExpiryDays: 30,
            brochureAccessExpiryDays: 30,
            generatedByStaffId: tempStaffId,
            items: [baseItem],
          })
        ).version;
        const pgV3Ready = await pgRepo.markVersionReady({
          portfolioId: pf.id,
          versionId: pgV3.id,
          pdfStorageProvider: 'r2-private',
          pdfStorageKey: `portfolios/${pf.id}/v3.pdf`,
          pdfFilename: 'pg-v3.pdf',
          pdfFileSizeBytes: 250_000,
          pdfPageCount: 6,
          pdfChecksumSha256: makeSha256('pg-v3'),
        });
        assert.equal(pgV3Ready.versionStatus, 'READY');

        const reloadedV1 = await pgRepo.findVersionById(pf.id, pgV1.id);
        assert.equal(reloadedV1?.version.versionStatus, 'SUPERSEDED');
        assert.ok(reloadedV1?.version.supersededAt);
        assert.equal(reloadedV1?.items.length, 1, 'Superseded v1 snapshot items must remain preserved in Postgres');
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
        await previewDb.delete(pgSchema.projects).where(eq(pgSchema.projects.id, tempProjId));
        await previewDb.delete(pgSchema.locations).where(eq(pgSchema.locations.id, tempLocId));
        await previewDb.delete(pgSchema.developers).where(eq(pgSchema.developers.id, tempDevId));
        await previewDb.delete(pgSchema.staffUsers).where(eq(pgSchema.staffUsers.id, tempStaffId));
        await pool.end();
      }
    });
  } else {
    console.log('  SKIP  PG-PREVIEW (PREVIEW_DATABASE_URL not present in shell environment)');
  }

  console.log(`\nPhase 4 Stage 2 Verification Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Phase 4 Stage 2 suite crashed:', err);
  process.exit(1);
});
