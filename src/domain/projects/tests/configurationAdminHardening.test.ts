import assert from 'node:assert/strict';
import {
  ProjectRepositoryMemory,
  ProjectConfigurationRepositoryMemory,
  ProjectMediaRepositoryMemory,
  ProjectReraRepositoryMemory,
  AmenityRepositoryMemory,
  ProjectFaqRepositoryMemory,
} from '../../../infrastructure/repositories/memory/projectRepositoryMemory';
import { DeveloperRepositoryMemory } from '../../../infrastructure/repositories/memory/developerRepositoryMemory';
import { LocationRepositoryMemory } from '../../../infrastructure/repositories/memory/locationRepositoryMemory';
import {
  ProjectIntelligenceService,
  ValidationError,
} from '../services/projectIntelligenceService';
import {
  buildFloorPlanFilename,
  formatBuyerConfigurationLabel,
  formatPriceBasisLabel,
  formatPriceBasisShortLabel,
  formatStructuredTypologyDisplay,
  getDistinctConfigVariantLabel,
  resolveFloorPlanConfigLabel,
  validateAreaHierarchy,
  validateBhk,
} from '../typology';
import {
  evaluateEffectiveRateSanity,
  formatIndianSqft,
  formatInrCompact,
  parseIndianCurrencyPriceDetailed,
} from '../../../lib/priceUtils';
import {
  buildConfigurationPatchPayload,
  confirmIntentionalNameClear,
  getConfigurationEditorSessionKey,
  hasUnsavedConfigurationChanges,
} from '../../../components/admin/typologies/configurationEditSafeguards';
import {
  AdminDirectoryConfigurationRecord,
  queryAdminConfigurationDirectory,
} from '../adminConfigurationDirectory';

async function runConfigurationAdminHardeningTests() {
  console.log('===================================================================');
  console.log('GREAT HOMES V2 — PHASE 3.31 CONFIGURATION ADMIN HARDENING SUITE');
  console.log('===================================================================\n');

  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  };

  // ---------------------------------------------------------------------------
  // 1. DOMAIN VALIDATION & STRUCTURED TYPOLOGY TESTS
  // ---------------------------------------------------------------------------
  console.log('1. Domain Validation & Typology Display');

  await check('OTHER typology accepts null/blank bedroomCount', () => {
    const resNull = validateBhk(null, { typology: 'OTHER' });
    assert.equal(resNull.valid, true);
    if (resNull.valid) assert.equal(resNull.value, null);

    const resBlank = validateBhk('', { typology: 'OTHER' });
    assert.equal(resBlank.valid, true);
    if (resBlank.valid) assert.equal(resBlank.value, null);

    const resNumeric = validateBhk(3.5, { typology: 'OTHER' });
    assert.equal(resNumeric.valid, true);
    if (resNumeric.valid) assert.equal(resNumeric.value, 3.5);
  });

  await check('STUDIO typology accepts null/blank and rejects > 1 BHK', () => {
    const resNull = validateBhk(null, { typology: 'STUDIO' });
    assert.equal(resNull.valid, true);
    if (resNull.valid) assert.equal(resNull.value, null);

    const resInvalidStudio = validateBhk(3.5, { typology: 'STUDIO' });
    assert.equal(resInvalidStudio.valid, false);

    const resInvalidStudio2 = validateBhk(2, { typology: 'STUDIO' });
    assert.equal(resInvalidStudio2.valid, false);
  });

  await check('STUDIO display never renders misleading multi-BHK combinations', () => {
    assert.equal(
      formatStructuredTypologyDisplay({ bedroomCount: null, typology: 'STUDIO' }),
      'Studio'
    );
    assert.equal(
      formatStructuredTypologyDisplay({ bedroomCount: 3.5, typology: 'STUDIO' }),
      'Studio'
    );
  });

  await check('Half-step fractional BHK values (1.5, 2.5, 3.5, 4.5) preserved without rounding', () => {
    for (const val of [1.5, 2.5, 3.5, 4.5]) {
      const res = validateBhk(val, { typology: 'APARTMENT' });
      assert.equal(res.valid, true);
      if (res.valid) assert.equal(res.value, val);
    }
  });

  await check('Invalid fractional BHK values (2.3, 3.7, 0.5, 100) rejected', () => {
    for (const bad of [2.3, 3.7, 0.5, 100, -2, 'abc']) {
      const res = validateBhk(bad, { typology: 'APARTMENT' });
      assert.equal(res.valid, false);
    }
  });

  await check('validateAreaHierarchy enforces Carpet <= Built-up <= Super Built-up', () => {
    assert.equal(
      validateAreaHierarchy({ carpetArea: 1000, builtUpArea: 1200, superBuiltUpArea: 1450 }).valid,
      true
    );
    assert.equal(
      validateAreaHierarchy({ carpetArea: 1000, builtUpArea: null, superBuiltUpArea: 1400 }).valid,
      true
    );
    const inv1 = validateAreaHierarchy({ carpetArea: 1300, builtUpArea: 1200, superBuiltUpArea: 1450 });
    assert.equal(inv1.valid, false);
    assert.ok(inv1.errors.builtUpArea);

    const inv2 = validateAreaHierarchy({ carpetArea: 1500, builtUpArea: null, superBuiltUpArea: 1400 });
    assert.equal(inv2.valid, false);
    assert.ok(inv2.errors.superBuiltUpArea);

    const inv3 = validateAreaHierarchy({ carpetArea: 1000, builtUpArea: 850850, superBuiltUpArea: 1420 });
    assert.equal(inv3.valid, false);
    assert.ok(inv3.errors.superBuiltUpArea);
  });

  await check('Buyer configuration label deduplicates redundant name/typology and formats cleanly', () => {
    assert.equal(
      formatBuyerConfigurationLabel({ bedroomCount: 3.5, typology: 'DUPLEX', name: 'Sky Residence' }),
      '3.5 BHK Duplex • Sky Residence'
    );
    assert.equal(
      getDistinctConfigVariantLabel({ bedroomCount: 3, typology: 'APARTMENT', name: '3 BHK' }),
      null
    );
    assert.equal(
      getDistinctConfigVariantLabel({ bedroomCount: 3, typology: 'APARTMENT', name: '3 BHK Apartment' }),
      null
    );
    assert.equal(
      formatBuyerConfigurationLabel({ bedroomCount: 3, typology: 'APARTMENT', name: '3 BHK Apartment - Corner' }),
      '3 BHK Apartment • Corner'
    );
    assert.equal(formatPriceBasisLabel('SUPER_BUILT_UP_AREA'), 'Super Built-up Area');
    assert.equal(formatPriceBasisShortLabel('BUILT_UP_AREA'), 'Built-up');
  });

  await check('Floor-plan metadata fallbacks handle blank config.name safely', () => {
    const blankConfig = { name: '   ', bedroomCount: 3.5, typology: 'DUPLEX' as const };
    assert.equal(resolveFloorPlanConfigLabel(blankConfig), '3.5 BHK Duplex');
    assert.equal(buildFloorPlanFilename(blankConfig), '3-5-bhk-duplex-floor-plan.png');
    assert.ok(!buildFloorPlanFilename(blankConfig).startsWith('-'));

    const blankOther = { name: '', bedroomCount: null, typology: 'OTHER' as const };
    assert.equal(resolveFloorPlanConfigLabel(blankOther), 'Configuration');
    assert.equal(buildFloorPlanFilename(blankOther), 'configuration-floor-plan.png');
  });

  // ---------------------------------------------------------------------------
  // 2. SERVICE HARDENING, LEGACY SAFE EDITING, POR & ATOMICITY TESTS
  // ---------------------------------------------------------------------------
  console.log('\n2. Service Hardening, Legacy Editing, PoR & Floor-Plan Counts');

  const projectRepo = new ProjectRepositoryMemory();
  const mediaRepo = new ProjectMediaRepositoryMemory();
  const configRepo = new ProjectConfigurationRepositoryMemory(mediaRepo);
  const reraRepo = new ProjectReraRepositoryMemory();
  const amenityRepo = new AmenityRepositoryMemory();
  const faqRepo = new ProjectFaqRepositoryMemory();
  const devRepo = new DeveloperRepositoryMemory();
  const locRepo = new LocationRepositoryMemory();

  // In-memory availability repository supporting fault injection for rollback tests
  const availabilityStore = new Map<string, any>();
  let failNextAvailabilityUpsert = false;
  const availabilityRepo: any = {
    findAll: async () => Array.from(availabilityStore.values()),
    findByConfigurationId: async (configId: string) => availabilityStore.get(configId) ?? null,
    findByConfigurationIds: async (configIds: string[]) =>
      configIds.map((id) => availabilityStore.get(id)).filter(Boolean),
    findByProjectId: async (projectId: string) =>
      Array.from(availabilityStore.values()).filter((r) => r.projectId === projectId),
    findByProjectIds: async (projectIds: string[]) =>
      Array.from(availabilityStore.values()).filter((r) => projectIds.includes(r.projectId)),
    upsert: async (input: any) => {
      if (failNextAvailabilityUpsert) {
        failNextAvailabilityUpsert = false;
        throw new Error('Simulated availability write failure');
      }
      const existing = availabilityStore.get(input.configurationId);
      const record = {
        id: existing?.id ?? `av-${input.configurationId}`,
        projectId: input.projectId,
        configurationId: input.configurationId,
        availabilityStatus: input.availabilityStatus,
        lastVerifiedAt: input.lastVerifiedAt ?? new Date(),
        updatedByStaffId: input.updatedByStaffId ?? null,
        updatedByStaffName: input.updatedByStaffId ? 'Admin Tester' : null,
        source: input.source ?? 'TEST',
        internalNotes: input.internalNotes ?? null,
        createdAt: existing?.createdAt ?? new Date(),
        updatedAt: new Date(),
      };
      availabilityStore.set(input.configurationId, record);
      return record;
    },
    deleteByConfigurationId: async (configId: string) => availabilityStore.delete(configId),
  };

  const service = new ProjectIntelligenceService(
    projectRepo,
    configRepo,
    mediaRepo,
    reraRepo,
    amenityRepo,
    faqRepo,
    devRepo,
    locRepo,
    undefined,
    undefined,
    availabilityRepo
  );

  const loc = await locRepo.create({
    name: 'New Town',
    slug: 'new-town-test',
    type: 'AREA',
    status: 'PUBLISHED',
    featured: false,
  });
  const dev = await devRepo.create({
    name: 'Test Realty',
    slug: 'test-realty-331',
    shortDescription: 'Test Developer',
    description: 'Isolated in-memory test developer',
    websiteUrl: 'https://example.com',
    status: 'PUBLISHED',
    featured: false,
  });
  const proj = await service.createProject({
    developerId: dev.id,
    locationId: loc.id,
    name: 'Hardening Heights',
    slug: 'hardening-heights',
    status: 'UNDER_CONSTRUCTION',
    lifecycleStatus: 'PUBLISHED',
    propertyType: 'APARTMENT',
    startingPrice: 7500000,
    priceOnRequest: false,
  });

  await check('createConfiguration enforces area hierarchy and allows OTHER with null BHK', async () => {
    await assert.rejects(
      () =>
        service.createConfiguration(
          proj.id,
          {
            name: 'Invalid Area Hierarchy',
            typology: 'APARTMENT',
            bedroomCount: 3,
            price: 9000000,
            priceBasis: 'CARPET_AREA',
            carpetArea: 1400,
            builtUpArea: 1200,
          },
          true
        ),
      ValidationError
    );

    const otherConfig = await service.createConfiguration(
      proj.id,
      {
        name: 'Custom Sky Loft',
        typology: 'OTHER',
        bedroomCount: null,
        price: 15000000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 1800,
        builtUpArea: 2100,
        superBuiltUpArea: 2400,
        availability: 'AVAILABLE',
        availabilityInternalNotes: 'Verified by unit test',
      },
      true,
      'staff-test-1'
    );
    assert.equal(otherConfig.typology, 'OTHER');
    assert.equal(otherConfig.bedroomCount, null);
    assert.equal(otherConfig.availability, 'AVAILABLE');
    assert.equal(otherConfig.availabilityInternalNotes, 'Verified by unit test');
    assert.equal(otherConfig.availabilityUpdatedByStaffId, 'staff-test-1');
    assert.equal(otherConfig.availabilityUpdatedByStaffName, 'Admin Tester');
    assert.ok(otherConfig.availabilityRecordId);
    assert.ok(otherConfig.availabilityLastVerifiedAt);
  });

  await check('Atomicity: createConfiguration & updateConfiguration roll back cleanly if availability write fails', async () => {
    const countBeforeCreate = (await configRepo.findByProjectId(proj.id)).length;
    failNextAvailabilityUpsert = true;
    await assert.rejects(
      () =>
        service.createConfiguration(
          proj.id,
          {
            name: 'Rollback Create Unit',
            typology: 'APARTMENT',
            bedroomCount: 2,
            price: 6000000,
            priceBasis: 'CARPET_AREA',
            carpetArea: 750,
            availability: 'AVAILABLE',
          },
          true
        ),
      /Simulated availability write failure/
    );
    const countAfterFailedCreate = (await configRepo.findByProjectId(proj.id)).length;
    assert.equal(countAfterFailedCreate, countBeforeCreate);

    const cfg = await service.createConfiguration(
      proj.id,
      {
        name: 'Rollback Update Unit',
        typology: 'APARTMENT',
        bedroomCount: 2,
        price: 6200000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 780,
        availability: 'NOT_AVAILABLE',
      },
      true
    );

    failNextAvailabilityUpsert = true;
    await assert.rejects(
      () =>
        service.updateConfiguration(
          cfg.id,
          { price: 6900000, availability: 'AVAILABLE' },
          true,
          proj.id
        ),
      /Simulated availability write failure/
    );

    const afterFailedUpdate = await configRepo.findById(cfg.id);
    assert.equal(afterFailedUpdate?.price, 6200000);
    assert.equal(afterFailedUpdate?.availability, 'NOT_AVAILABLE');
  });

  await check('updateConfiguration strips untrusted payload fields (floorPlanMediaId, projectId)', async () => {
    const cfg = await service.createConfiguration(
      proj.id,
      {
        name: 'Safe Patch Unit',
        typology: 'APARTMENT',
        bedroomCount: 2.5,
        price: 8200000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 950,
        superBuiltUpArea: 1250,
      },
      true
    );

    // Attach a real floorPlanMediaId directly on repo to simulate existing link
    await configRepo.update(cfg.id, { floorPlanMediaId: 'fp-protected-media-id' });

    // Send untrusted fields in PATCH payload
    const updated = await service.updateConfiguration(
      cfg.id,
      {
        name: 'Safe Patch Unit Updated',
        floorPlanMediaId: 'attacker-overwritten-id',
        projectId: 'attacker-other-project',
      } as any,
      true,
      proj.id,
      'staff-test-2'
    );

    const persisted = await configRepo.findById(cfg.id);
    assert.equal(updated.name, 'Safe Patch Unit Updated');
    assert.equal(updated.floorPlanMediaId, 'fp-protected-media-id');
    assert.equal(persisted?.projectId, proj.id);
    assert.equal(persisted?.floorPlanMediaId, 'fp-protected-media-id');
    assert.equal(updated.bedroomCount, 2.5);
    assert.ok(updated.availabilityLastVerifiedAt !== undefined);
  });

  await check('Legacy NULL bedroomCount (Ascon Advika scenario) allows unrelated edit without breaking', async () => {
    const legacyNullBhk = await configRepo.create({
      projectId: proj.id,
      name: '3 BHK - 1430',
      typology: 'APARTMENT',
      bedroomCount: null,
      carpetArea: 1050,
      builtUpArea: 1200,
      superBuiltUpArea: 1430,
      price: 9500000,
      priceOnRequest: false,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      floorPlanMediaId: null,
      availability: 'NOT_AVAILABLE',
    });

    const updated = await service.updateConfiguration(
      legacyNullBhk.id,
      { price: 9800000 },
      true,
      proj.id
    );
    assert.equal(updated.price, 9800000);
    assert.equal(updated.bedroomCount, null);
  });

  await check('Legacy NULL carpetArea (Merlin 5th Avenue scenario) allows unrelated edit when basis is Super Built-up', async () => {
    const legacyNullCarpet = await configRepo.create({
      projectId: proj.id,
      name: '2 BHK Legacy',
      typology: 'APARTMENT',
      bedroomCount: 2,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: 1120,
      price: 7200000,
      priceOnRequest: false,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      floorPlanMediaId: null,
      availability: 'NOT_AVAILABLE',
    });

    const updated = await service.updateConfiguration(
      legacyNullCarpet.id,
      { availability: 'AVAILABLE' },
      true,
      proj.id
    );
    assert.equal(updated.availability, 'AVAILABLE');
    assert.equal(updated.carpetArea, null);
  });

  await check('Legacy area hierarchy anomaly (Merlin Skygaze scenario) allows unrelated edit but blocks bad area edits', async () => {
    const legacyAnomaly = await configRepo.create({
      projectId: proj.id,
      name: 'Legacy Anomaly Unit',
      typology: 'APARTMENT',
      bedroomCount: 3,
      carpetArea: 950,
      builtUpArea: 850850,
      superBuiltUpArea: 1420,
      price: 9200000,
      priceOnRequest: false,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      floorPlanMediaId: null,
      availability: 'NOT_AVAILABLE',
    });

    // Unrelated edit (availability) succeeds without modifying legacy areas
    const updated = await service.updateConfiguration(
      legacyAnomaly.id,
      { availability: 'LIMITED' },
      true,
      proj.id
    );
    assert.equal(updated.availability, 'LIMITED');
    assert.equal(updated.builtUpArea, 850850);

    // Modifying an area into an invalid hierarchy fails validation
    await assert.rejects(
      () =>
        service.updateConfiguration(
          legacyAnomaly.id,
          { carpetArea: 1500 },
          true,
          proj.id
        ),
      ValidationError
    );

    // Fixing the area hierarchy succeeds
    const fixed = await service.updateConfiguration(
      legacyAnomaly.id,
      { builtUpArea: 1180 },
      true,
      proj.id
    );
    assert.equal(fixed.builtUpArea, 1180);
  });

  await check('PoR supports retaining internal price (omitted) AND explicit clearing (clearPrice / null)', async () => {
    const cfg = await service.createConfiguration(
      proj.id,
      {
        name: 'PoR Price Flow Unit',
        typology: 'APARTMENT',
        bedroomCount: 3,
        price: 11000000,
        priceOnRequest: false,
        priceBasis: 'CARPET_AREA',
        carpetArea: 1100,
      },
      true
    );

    // Enable PoR while omitting price -> preserves 11,000,000 internally
    const porRetained = await service.updateConfiguration(
      cfg.id,
      { priceOnRequest: true },
      true,
      proj.id
    );
    assert.equal(porRetained.priceOnRequest, true);
    assert.equal(porRetained.price, 11000000);

    // Explicitly clear price under PoR via clearPrice: true -> sets to 0
    const porCleared = await service.updateConfiguration(
      cfg.id,
      { priceOnRequest: true, clearPrice: true },
      true,
      proj.id
    );
    assert.equal(porCleared.priceOnRequest, true);
    assert.equal(porCleared.price, 0);
    assert.equal(porCleared.effectivePricePerSqft, 0);

    // Disabling PoR without supplying a positive price must fail
    await assert.rejects(
      () =>
        service.updateConfiguration(
          cfg.id,
          { priceOnRequest: false },
          true,
          proj.id
        ),
      ValidationError
    );

    // Disabling PoR with a valid positive price succeeds
    const restored = await service.updateConfiguration(
      cfg.id,
      { priceOnRequest: false, price: 11500000 },
      true,
      proj.id
    );
    assert.equal(restored.priceOnRequest, false);
    assert.equal(restored.price, 11500000);
  });

  await check('Floor-plan counting deduplicates primary floorPlanMediaId and project_media (0, 1, 4 plans)', async () => {
    const cfg0 = await service.createConfiguration(
      proj.id,
      {
        name: 'FP Zero',
        typology: 'APARTMENT',
        bedroomCount: 1,
        price: 4500000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 550,
      },
      true
    );

    const cfg1 = await service.createConfiguration(
      proj.id,
      {
        name: 'FP Single Dedup',
        typology: 'APARTMENT',
        bedroomCount: 2,
        price: 6500000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 800,
      },
      true
    );
    const pm1 = await mediaRepo.create({
      projectId: proj.id,
      mediaId: 'media-fp-1',
      configurationId: cfg1.id,
      mediaType: 'IMAGE',
      category: 'FLOOR_PLANS',
      url: '/uploads/fp1.webp',
      altText: 'FP 1',
      caption: null,
      sortOrder: 0,
      isFeatured: true,
    });
    await configRepo.update(cfg1.id, { floorPlanMediaId: pm1.mediaId });

    const cfg4 = await service.createConfiguration(
      proj.id,
      {
        name: 'FP Quad',
        typology: 'APARTMENT',
        bedroomCount: 4,
        price: 16500000,
        priceBasis: 'CARPET_AREA',
        carpetArea: 1850,
      },
      true
    );
    for (let i = 1; i <= 4; i++) {
      await mediaRepo.create({
        projectId: proj.id,
        mediaId: `media-fp-quad-${i}`,
        configurationId: cfg4.id,
        mediaType: 'IMAGE',
        category: 'FLOOR_PLANS',
        url: `/uploads/fp-quad-${i}.webp`,
        altText: `FP Quad ${i}`,
        caption: null,
        sortOrder: i - 1,
        isFeatured: i === 1,
      });
    }
    await configRepo.update(cfg4.id, { floorPlanMediaId: 'media-fp-quad-1' });

    const directoryRows = await service.getAllConfigurationsWithProjects();
    const row0 = directoryRows.find((r) => r.id === cfg0.id)!;
    const row1 = directoryRows.find((r) => r.id === cfg1.id)!;
    const row4 = directoryRows.find((r) => r.id === cfg4.id)!;

    assert.equal(row0.floorPlanCount, 0);
    assert.equal(row0.hasFloorPlan, false);
    assert.equal(row1.floorPlanCount, 1); // NOT 2!
    assert.equal(row1.hasFloorPlan, true);
    assert.equal(row4.floorPlanCount, 4); // NOT 5!
    assert.equal(row4.hasFloorPlan, true);
  });

  // ---------------------------------------------------------------------------
  // 3. DIRECTORY ENGINE: PAGINATION > 200, POR SORTING, STATS & STUDIO FILTER
  // ---------------------------------------------------------------------------
  console.log('\n3. Global Directory Engine (Pagination > 200, PoR Sorting & Stats)');

  const makeDirRow = (
    idx: number,
    overrides: Partial<AdminDirectoryConfigurationRecord> = {}
  ): AdminDirectoryConfigurationRecord => ({
    id: `cfg-${idx}`,
    projectId: `proj-${idx % 5}`,
    name: `Unit ${idx}`,
    bedroomCount: 3,
    typology: 'APARTMENT',
    carpetArea: 1000,
    builtUpArea: 1200,
    superBuiltUpArea: 1400,
    priceBasis: 'CARPET_AREA',
    price: 8_000_000 + idx * 100_000,
    priceOnRequest: false,
    projectPriceOnRequest: false,
    effectivePricePerSqft: 8000 + idx * 100,
    availability: 'AVAILABLE',
    hasFloorPlan: idx % 2 === 0,
    floorPlanCount: idx % 2 === 0 ? 1 : 0,
    projectName: `Project ${idx % 5}`,
    createdAt: new Date(Date.now() - idx * 1000).toISOString(),
    ...overrides,
  });

  await check('Directory paginates cleanly beyond 200 entries (215 records)', () => {
    const dataset: AdminDirectoryConfigurationRecord[] = [];
    for (let i = 1; i <= 215; i++) {
      dataset.push(makeDirRow(i));
    }

    const page1 = queryAdminConfigurationDirectory(dataset, { page: 1, limit: 25 });
    assert.equal(page1.ok, true);
    if (page1.ok) {
      assert.equal(page1.total, 215);
      assert.equal(page1.allCount, 215);
      assert.equal(page1.data.length, 25);
      assert.equal(page1.pagination.totalPages, 9);
      assert.equal(page1.pagination.hasNextPage, true);
      assert.equal(page1.pagination.hasPrevPage, false);
    }

    const page9 = queryAdminConfigurationDirectory(dataset, { page: 9, limit: 25 });
    assert.equal(page9.ok, true);
    if (page9.ok) {
      assert.equal(page9.data.length, 15);
      assert.equal(page9.pagination.page, 9);
      assert.equal(page9.pagination.hasNextPage, false);
      assert.equal(page9.pagination.hasPrevPage, true);
    }
  });

  await check('PoR (config-level & project-level) sort LAST for price & effectiveRate and excluded from avgEffectiveRate', () => {
    const dataset: AdminDirectoryConfigurationRecord[] = [
      makeDirRow(1, { id: 'priced-low', price: 6_000_000, effectivePricePerSqft: 6000 }),
      makeDirRow(2, { id: 'priced-high', price: 12_000_000, effectivePricePerSqft: 12000 }),
      makeDirRow(3, {
        id: 'config-por-with-internal-ref',
        price: 50_000_000,
        effectivePricePerSqft: 50000,
        priceOnRequest: true,
      }),
      makeDirRow(4, {
        id: 'project-por-with-internal-ref',
        price: 40_000_000,
        effectivePricePerSqft: 40000,
        priceOnRequest: false,
        projectPriceOnRequest: true,
      }),
    ];

    const ascPrice = queryAdminConfigurationDirectory(dataset, { sort: 'price:asc' });
    assert.equal(ascPrice.ok, true);
    if (ascPrice.ok) {
      assert.deepEqual(
        ascPrice.data.slice(0, 2).map((r) => r.id),
        ['priced-low', 'priced-high']
      );
      // Average effective rate must ONLY average 6000 and 12000 = 9000 (PoR 50000 & 40000 excluded!)
      assert.equal(ascPrice.stats.avgEffectiveRate, 9000);
      assert.equal(ascPrice.stats.pricedCount, 2);
      assert.equal(ascPrice.stats.porCount, 2);
    }

    const descPrice = queryAdminConfigurationDirectory(dataset, { sort: 'price:desc' });
    assert.equal(descPrice.ok, true);
    if (descPrice.ok) {
      assert.deepEqual(
        descPrice.data.slice(0, 2).map((r) => r.id),
        ['priced-high', 'priced-low']
      );
    }

    const descRate = queryAdminConfigurationDirectory(dataset, { sort: 'effectiveRate:desc' });
    assert.equal(descRate.ok, true);
    if (descRate.ok) {
      assert.deepEqual(
        descRate.data.slice(0, 2).map((r) => r.id),
        ['priced-high', 'priced-low']
      );
    }
  });

  await check('STUDIO filter matches structured STUDIO typology and excludes legacy NULL-BHK APARTMENT', () => {
    const dataset: AdminDirectoryConfigurationRecord[] = [
      makeDirRow(1, { id: 'real-studio', typology: 'STUDIO', bedroomCount: null }),
      makeDirRow(2, { id: 'legacy-null-bhk-apt', typology: 'APARTMENT', bedroomCount: null }),
      makeDirRow(3, { id: 'other-null-bhk', typology: 'OTHER', bedroomCount: null }),
    ];

    const res = queryAdminConfigurationDirectory(dataset, { bhk: 'STUDIO' });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.deepEqual(
        res.data.map((r) => r.id),
        ['real-studio']
      );
    }
  });

  // ---------------------------------------------------------------------------
  // 4. EDITOR SAFEGUARDS, INDIAN CURRENCY PARSING & RATE SANITY CHECKS
  // ---------------------------------------------------------------------------
  console.log('\n4. Editor Safeguards, Indian Currency & Rate Sanity');

  await check('buildConfigurationPatchPayload diffs dirty fields and omits untouched legacy NULLs', () => {
    const orig = {
      name: '3 BHK - 1430',
      typology: 'APARTMENT' as const,
      bedroomCount: null,
      price: 9_500_000,
      priceOnRequest: false,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      carpetArea: null,
      builtUpArea: 1200,
      superBuiltUpArea: 1430,
      availability: 'NOT_AVAILABLE',
      availabilityInternalNotes: '',
    };

    const res = buildConfigurationPatchPayload({
      originalName: orig.name,
      currentName: orig.name,
      original: orig,
      typology: orig.typology,
      bedroomCount: null,
      price: 9_800_000,
      priceOnRequest: false,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      carpetArea: null,
      builtUpArea: 1200,
      superBuiltUpArea: 1430,
      availability: 'AVAILABLE',
      availabilityInternalNotes: '',
    });

    assert.equal(res.requiresClearConfirmation, false);
    if (!res.requiresClearConfirmation) {
      assert.deepEqual(res.payload, { price: 9_800_000, availability: 'AVAILABLE' });
      assert.equal('bedroomCount' in res.payload, false);
      assert.equal('carpetArea' in res.payload, false);
      assert.equal('name' in res.payload, false);
    }
  });

  await check('confirmIntentionalNameClear blocks accidental clear until explicitly confirmed', () => {
    const unconfirmed = confirmIntentionalNameClear('Sky Villa A', '   ', false);
    assert.equal(unconfirmed.requiresConfirmation, true);

    const confirmed = confirmIntentionalNameClear('Sky Villa A', '   ', true);
    assert.equal(confirmed.requiresConfirmation, false);

    const unchangedBlank = confirmIntentionalNameClear('', '', false);
    assert.equal(unchangedBlank.requiresConfirmation, false);
  });

  await check('hasUnsavedConfigurationChanges detects dirty edits and ignores whitespace noise', () => {
    const base = { name: 'Tower A', priceInput: '85,00,000', priceOnRequest: false };
    assert.equal(
      hasUnsavedConfigurationChanges(base, { name: ' Tower A ', priceInput: '85,00,000', priceOnRequest: false }),
      false
    );
    assert.equal(
      hasUnsavedConfigurationChanges(base, { name: 'Tower B', priceInput: '85,00,000', priceOnRequest: false }),
      true
    );
    assert.equal(
      hasUnsavedConfigurationChanges(base, { name: 'Tower A', priceInput: '85,00,000', priceOnRequest: true }),
      true
    );
  });

  await check('Indian currency parser & rate sanity warnings handle commas, Lakhs, Crores & anomalies', () => {
    assert.equal(parseIndianCurrencyPriceDetailed('85,00,000').value, 8_500_000);
    assert.equal(parseIndianCurrencyPriceDetailed('85L').value, 8_500_000);
    assert.equal(parseIndianCurrencyPriceDetailed('1.25 Cr').value, 12_500_000);
    assert.equal(formatInrCompact(12_500_000), '₹1.25 Cr');
    assert.equal(formatInrCompact(8_500_000), '₹85.00 L');
    assert.equal(formatIndianSqft(1430.5), '1,430.5');

    assert.equal(evaluateEffectiveRateSanity(900).level, 'low');
    assert.ok(evaluateEffectiveRateSanity(900).warning);
    assert.equal(evaluateEffectiveRateSanity(65000).level, 'high');
    assert.ok(evaluateEffectiveRateSanity(65000).warning);
    assert.equal(evaluateEffectiveRateSanity(8500).level, 'normal');
    assert.equal(evaluateEffectiveRateSanity(8500).warning, null);
  });

  await check('Phase 3.32: getConfigurationEditorSessionKey remains stable across parent re-renders and resets on close/switch', () => {
    // Closed modal always yields null
    assert.equal(
      getConfigurationEditorSessionKey({ isOpen: false, mode: 'create', projectId: 'proj-1' }),
      null
    );
    assert.equal(
      getConfigurationEditorSessionKey({ isOpen: false, mode: 'edit', configId: 'cfg-1', projectId: 'proj-1' }),
      null
    );

    // Same create session produces identical key across re-renders (even when new object/array props are constructed)
    const createKeyA = getConfigurationEditorSessionKey({ isOpen: true, mode: 'create', projectId: 'proj-1' });
    const createKeyB = getConfigurationEditorSessionKey({ isOpen: true, mode: 'create', projectId: 'proj-1' });
    assert.equal(createKeyA, 'create:proj-1');
    assert.equal(createKeyA, createKeyB);

    // Global directory create mode without fixed project uses stable directory key
    assert.equal(
      getConfigurationEditorSessionKey({ isOpen: true, mode: 'create', projectId: null }),
      'create:directory'
    );

    // Same edit session produces identical key, while switching config or mode changes the key
    const editKey1 = getConfigurationEditorSessionKey({
      isOpen: true,
      mode: 'edit',
      configId: 'cfg-1',
      projectId: 'proj-1',
    });
    const editKey2 = getConfigurationEditorSessionKey({
      isOpen: true,
      mode: 'edit',
      configId: 'cfg-2',
      projectId: 'proj-1',
    });
    assert.equal(editKey1, 'edit:cfg-1:proj-1');
    assert.notEqual(editKey1, editKey2);
    assert.notEqual(editKey1, createKeyA);
  });

  console.log(`\nALL ${passed}/${passed} PHASE 3.31 + 3.32 CONFIGURATION ADMIN TESTS PASSED.\n`);
}

runConfigurationAdminHardeningTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
