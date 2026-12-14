/**
 * Great Homes V2 — Property Portfolio Engine — Phase 4, Stage 5
 * PDF Generation & Download APIs — Comprehensive Automated Verification Suite
 *
 * Uses strictly synthetic test portfolios, clients, and inventory in an isolated
 * in-memory repository + controllable sandbox private storage provider, executing
 * the REAL Stage 1 PDF renderer, Stage 2 version lifecycle, Stage 3 image pipeline
 * & PDF storage adapter, Stage 4 Desktop A4 + Mobile 9:16 editorial templates, and
 * Stage 5 orchestration service + Next.js App Router route handlers.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import sharp from 'sharp';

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
  } catch (err: unknown) {
    failed++;
    console.error(`  FAIL  ${name}`);
    const message = err instanceof Error ? err.stack || err.message : String(err);
    console.error(`        ${message}`);
  }
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractMediaBox(pdfBuffer: Buffer): { width: number; height: number } | null {
  const text = pdfBuffer.toString('latin1');
  const match = text.match(
    /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/
  );
  if (!match) return null;
  const x0 = Number(match[1]);
  const y0 = Number(match[2]);
  const x1 = Number(match[3]);
  const y1 = Number(match[4]);
  return { width: Number((x1 - x0).toFixed(2)), height: Number((y1 - y0).toFixed(2)) };
}

async function readStreamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  }
  return Buffer.concat(chunks);
}

/**
 * Controllable in-memory PrivateStorageProvider for deterministic Stage 5 tests.
 * Enforces `preview/` prefixing identically to Stage 3 `PrivateStorageProvider`
 * and supports fault injection for failure/corruption/missing-object scenarios.
 */
class ControllableSandboxPrivateStorage {
  public readonly name = 'test_sandbox' as const;
  public readonly envPrefix = 'preview' as const;
  public readonly objects = new Map<
    string,
    { buffer: Buffer; contentType: string; cacheControl?: string; contentDisposition?: string }
  >();
  public readonly deletedKeys: string[] = [];
  public failNextPutWith: Error | null = null;
  public corruptAfterPut = false;
  public hideAfterPut = false;
  public failNextReadStreamWith: Error | null = null;

  private normalizeKey(rawKey: string): string {
    const trimmed = rawKey.replace(/^\/+/, '');
    if (trimmed.startsWith('prod/')) {
      throw new Error('Blocked prod/ prefix access in Preview/Test storage provider.');
    }
    return trimmed.startsWith(`${this.envPrefix}/`) ? trimmed : `${this.envPrefix}/${trimmed}`;
  }

  public async put(
    key: string,
    buffer: Buffer,
    options: { contentType: string; cacheControl?: string; contentDisposition?: string }
  ) {
    if (this.failNextPutWith) {
      const err = this.failNextPutWith;
      this.failNextPutWith = null;
      throw err;
    }
    const fullKey = this.normalizeKey(key);
    const stored = Buffer.from(buffer);
    if (this.corruptAfterPut) {
      this.corruptAfterPut = false;
      stored[Math.floor(stored.length / 2)] ^= 0xff;
    }
    if (this.hideAfterPut) {
      this.hideAfterPut = false;
      return {
        key: fullKey,
        provider: this.name,
        sizeBytes: buffer.byteLength,
        contentType: options.contentType,
      };
    }
    this.objects.set(fullKey, {
      buffer: stored,
      contentType: options.contentType,
      cacheControl: options.cacheControl,
      contentDisposition: options.contentDisposition,
    });
    return {
      key: fullKey,
      provider: this.name,
      sizeBytes: buffer.byteLength,
      contentType: options.contentType,
    };
  }

  public async read(key: string): Promise<Buffer | null> {
    const fullKey = this.normalizeKey(key);
    const entry = this.objects.get(fullKey);
    return entry ? Buffer.from(entry.buffer) : null;
  }

  public async readStream(key: string) {
    if (this.failNextReadStreamWith) {
      const err = this.failNextReadStreamWith;
      this.failNextReadStreamWith = null;
      throw err;
    }
    const fullKey = this.normalizeKey(key);
    const entry = this.objects.get(fullKey);
    if (!entry) return null;
    const copy = Buffer.from(entry.buffer);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const mid = Math.max(1, Math.floor(copy.byteLength / 2));
        controller.enqueue(new Uint8Array(copy.subarray(0, mid)));
        if (mid < copy.byteLength) {
          controller.enqueue(new Uint8Array(copy.subarray(mid)));
        }
        controller.close();
      },
    });
    return {
      stream,
      contentType: entry.contentType,
      contentLength: copy.byteLength,
    };
  }

  public async exists(key: string): Promise<boolean> {
    const fullKey = this.normalizeKey(key);
    return this.objects.has(fullKey);
  }

  public async delete(key: string): Promise<boolean> {
    const fullKey = this.normalizeKey(key);
    this.deletedKeys.push(fullKey);
    return this.objects.delete(fullKey);
  }
}

async function createSyntheticJpegFixture(
  dir: string,
  filename: string,
  r: number,
  g: number,
  b: number
): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const absPath = path.join(dir, filename);
  await sharp({
    create: {
      width: 960,
      height: 600,
      channels: 3,
      background: { r, g, b },
    },
  })
    .jpeg({ quality: 82 })
    .toFile(absPath);
  return absPath;
}

async function main() {
  console.log(
    '=== Property Portfolio Engine — Phase 4, Stage 5 PDF Generation & Download API Verification ===\n'
  );

  // Set test runner secret via GH_STAFF_TEST_SHARED_SECRET (>=32 chars) so route handlers can exercise real auth & RBAC
  const testSecret = `stage5_test_secret_${crypto.randomBytes(20).toString('hex')}`;
  process.env.GH_STAFF_TEST_SHARED_SECRET = testSecret;

  const {
    enablePortfolioTestMemoryPersistence,
    portfolioRepository,
    resetPortfolioMemoryStore,
  } = await import('../src/domain/portfolios/repositories/portfolioRepository');
  const { staffRepository } = await import('../src/domain/auth/repositories/staffRepository');
  const { PortfolioClientService } = await import(
    '../src/domain/portfolios/services/portfolioClientService'
  );
  const { PortfolioInventoryService } = await import(
    '../src/domain/portfolios/services/portfolioInventoryService'
  );
  const { PortfolioService } = await import('../src/domain/portfolios/services/portfolioService');
  const { PortfolioVersionLifecycleService } = await import(
    '../src/domain/portfolios/services/portfolioVersionLifecycleService'
  );
  const { PortfolioImagePipelineService } = await import(
    '../src/domain/portfolios/media/portfolioImagePipelineService'
  );
  const { PortfolioPdfStorageService } = await import(
    '../src/domain/portfolios/storage/portfolioPdfStorageService'
  );
  const { createPortfolioPdfRenderer, validatePortfolioPdfBinary } = await import(
    '../src/domain/portfolios/pdf/portfolioPdfRenderer'
  );
  const { PORTFOLIO_PDF_TEMPLATE_VERSIONS } = await import(
    '../src/domain/portfolios/pdf/portfolioPdfTypes'
  );
  const {
    BoundedPdfRenderLimiter,
    PortfolioPdfGenerationService,
    PortfolioPdfOperationError,
    parseExplicitPortfolioPdfFormat,
  } = await import('../src/domain/portfolios/services/portfolioPdfGenerationService');
  const { PortfolioForbiddenError } = await import(
    '../src/domain/portfolios/entities/portfolioEntities'
  );

  enablePortfolioTestMemoryPersistence(true);
  resetPortfolioMemoryStore();

  // Create tiny synthetic local fixture images under public/uploads/stage5-test-fixtures
  const fixtureRelDir = 'uploads/stage5-test-fixtures';
  const fixtureAbsDir = path.resolve(process.cwd(), 'public', fixtureRelDir);
  await createSyntheticJpegFixture(fixtureAbsDir, 'project-hero.jpg', 34, 84, 126);
  await createSyntheticJpegFixture(fixtureAbsDir, 'resale-hero.jpg', 120, 78, 48);
  await createSyntheticJpegFixture(fixtureAbsDir, 'rental-hero.jpg', 54, 108, 86);

  try {
    const ownerExecId = 's5-sales-exec-owner';
    const otherExecId = 's5-sales-exec-other';
    const managerId = 's5-sales-manager';
    const telecallerId = 's5-telecaller-unauth';

    const seedStaff = async (id: string, name: string, role: string) => {
      const existing = await staffRepository.findById(id);
      if (!existing) {
        await staffRepository.create({
          id,
          email: `${id}@greathomes.test`,
          name,
          role,
          enabled: true,
        } as never);
      }
      return {
        staff: {
          id,
          email: `${id}@greathomes.test`,
          name,
          role,
          enabled: true,
          sessionVersion: 1,
        },
        role,
      } as never;
    };

    const ownerActor: any = await seedStaff(ownerExecId, 'Synthetic Advisor One', 'SALES_EXECUTIVE');
    const otherExecActor: any = await seedStaff(otherExecId, 'Synthetic Advisor Two', 'SALES_EXECUTIVE');
    const managerActor: any = await seedStaff(managerId, 'Synthetic Sales Manager', 'SALES_MANAGER');
    const telecallerActor: any = await seedStaff(telecallerId, 'Synthetic Telecaller', 'TELECALLER');

    const projectId = crypto.randomUUID();
    const projectCfgId = crypto.randomUUID();
    const porProjectId = crypto.randomUUID();
    const resaleId = 's5-resale-001';
    const rentalId = 's5-rental-001';
    const devId = crypto.randomUUID();

    const mockProjects = new Map<string, any>([
      [
        projectId,
        {
          id: projectId,
          developerId: devId,
          name: 'Synthetic Crest Residences',
          slug: 'synthetic-crest-residences',
          status: 'UNDER_CONSTRUCTION',
          lifecycleStatus: 'PUBLISHED',
          isPublished: true,
          propertyType: 'APARTMENT',
          startingPrice: 24500000,
          priceOnRequest: false,
          possession: 'Dec 2027',
          projectArea: '5.2 Acres',
          address: 'Synthetic Lane 4, Kalyani Nagar, Pune',
          overview: 'Synthetic low-density residences designed for Stage 5 automated testing.',
          amenities: ['Swimming Pool', 'Clubhouse', 'Fitness Studio', 'EV Charging'],
          developer: { id: devId, name: 'Synthetic Urban Spaces', slug: 'synthetic-urban-spaces' },
          location: {
            id: 'loc-s5-kn',
            name: 'Kalyani Nagar',
            slug: 'kalyani-nagar',
            city: 'Pune',
            region: 'East Pune',
          },
          rera: { hasVerifiedReraBadge: true, registrationNumber: 'P52100099901' },
          media: [
            {
              id: 's5-pm-1',
              url: `/${fixtureRelDir}/project-hero.jpg`,
              category: 'EXTERIOR',
              mediaType: 'IMAGE',
              altText: 'Synthetic Project Exterior',
              sortOrder: 0,
              isFeatured: true,
            },
          ],
          configurations: [
            {
              id: projectCfgId,
              name: '3 BHK Grande',
              bedroomCount: 3,
              typology: '3 BHK',
              carpetArea: 1485,
              builtUpArea: 1810,
              price: 24500000,
              priceBasis: 'CARPET_AREA',
              priceOnRequest: false,
              availability: 'AVAILABLE',
              floorPlans: [
                {
                  id: 's5-fp-1',
                  url: `/${fixtureRelDir}/project-hero.jpg`,
                  mediaType: 'FLOOR_PLAN',
                  caption: '3 BHK Grande Layout',
                  altText: '3 BHK Grande Floor Plan',
                  sortOrder: 0,
                },
              ],
            },
          ],
        },
      ],
      [
        porProjectId,
        {
          id: porProjectId,
          developerId: devId,
          name: 'Synthetic Pavilion Suites',
          slug: 'synthetic-pavilion-suites',
          status: 'NEW_LAUNCH',
          lifecycleStatus: 'PUBLISHED',
          isPublished: true,
          propertyType: 'APARTMENT',
          startingPrice: null,
          priceOnRequest: true,
          possession: 'Jun 2029',
          projectArea: '3.1 Acres',
          address: 'Synthetic Avenue, Koregaon Park, Pune',
          overview: 'Synthetic POR luxury project verifying indicative override separation.',
          amenities: ['Concierge', 'Sky Lounge'],
          developer: { id: devId, name: 'Synthetic Urban Spaces', slug: 'synthetic-urban-spaces' },
          location: {
            id: 'loc-s5-kp',
            name: 'Koregaon Park',
            slug: 'koregaon-park',
            city: 'Pune',
            region: 'East Pune',
          },
          rera: { hasVerifiedReraBadge: true, registrationNumber: 'P52100099902' },
          media: [
            {
              id: 's5-pm-2',
              url: `/${fixtureRelDir}/project-hero.jpg`,
              category: 'EXTERIOR',
              mediaType: 'IMAGE',
              altText: 'Synthetic Pavilion Exterior',
              sortOrder: 0,
              isFeatured: true,
            },
          ],
          configurations: [],
        },
      ],
    ]);

    const mockResales = new Map<string, any>([
      [
        resaleId,
        {
          id: resaleId,
          slug: 'synthetic-resale-kalyani-nagar',
          title: 'Synthetic Enclave Residence — East Pune',
          projectName: 'Synthetic Enclave Tower A',
          propertyType: 'APARTMENT',
          locality: 'Kalyani Nagar',
          city: 'Pune',
          bedrooms: 3,
          bathrooms: 3,
          carpetArea: 1180,
          builtUpArea: 1460,
          askingPrice: 15500000,
          priceDisplay: '₹1.55 Cr',
          furnishing: 'SEMI_FURNISHED',
          floor: '11 of 14',
          facing: 'East',
          parking: '2 Covered',
          status: 'PUBLISHED',
          isPublished: true,
          images: [`/${fixtureRelDir}/resale-hero.jpg`],
          amenities: ['Clubhouse', '24x7 Security'],
          description: 'Synthetic resale property for automated Stage 5 PDF generation.',
        },
      ],
    ]);

    const mockRentals = new Map<string, any>([
      [
        rentalId,
        {
          id: rentalId,
          slug: 'synthetic-rental-baner',
          title: 'Synthetic Veranda Court',
          projectName: 'Synthetic Veranda Court',
          propertyType: 'APARTMENT',
          locality: 'Baner',
          city: 'Pune',
          bedrooms: 3,
          bathrooms: 3,
          carpetArea: 1290,
          monthlyRent: 62000,
          maintenanceMonthly: 5500,
          securityDeposit: 186000,
          furnishing: 'FULLY_FURNISHED',
          leaseTenure: '11 Months (Renewable)',
          noticePeriod: '1 Month',
          parking: '2 Covered',
          status: 'PUBLISHED',
          isPublished: true,
          images: [`/${fixtureRelDir}/rental-hero.jpg`],
          amenities: ['Swimming Pool', 'Power Backup'],
          description: 'Synthetic rental home verifying separate rent, maintenance, and deposit.',
        },
      ],
    ]);

    const mockInventoryService = new PortfolioInventoryService({
      getPublicProjectById: async (id: string) => mockProjects.get(id) ?? null,
      getPublicResaleById: async (id: string) => mockResales.get(id) ?? null,
      getPublicRentalById: async (id: string) => mockRentals.get(id) ?? null,
    } as never);

    const clientService = new PortfolioClientService(portfolioRepository);
    const portfolioService = new PortfolioService(
      portfolioRepository,
      clientService,
      mockInventoryService
    );
    const lifecycleService = new PortfolioVersionLifecycleService(
      portfolioRepository,
      mockInventoryService
    );
    const sandboxStorage = new ControllableSandboxPrivateStorage();
    const storageService = new PortfolioPdfStorageService(sandboxStorage as never);
    const imagePipeline = new PortfolioImagePipelineService();
    const realRenderer = createPortfolioPdfRenderer();

    const makeGenerationService = (overrides: Record<string, unknown> = {}) =>
      new PortfolioPdfGenerationService({
        repo: portfolioRepository,
        lifecycleService,
        imagePipeline,
        pdfRenderer: realRenderer,
        storageService,
        inFlightMap: new Map(),
        enforcePrivateR2InPreview: false,
        ...overrides,
      });

    const genService = makeGenerationService();

    const client = await clientService.createClient(
      {
        fullName: 'Synthetic Client Alpha',
        phone: '+919999000111',
        email: 'synthetic.alpha@example.test',
        transactionIntent: 'BOTH',
        preferredLocations: ['Kalyani Nagar', 'Baner'],
        preferredBedrooms: [3, 4],
        preferredPropertyTypes: ['APARTMENT'],
        budgetMin: 15000000,
        budgetMax: 28000000,
        requirementSummary: 'Synthetic multi-category shortlist for Stage 5 automated testing.',
      },
      ownerActor
    );

    const portfolio = await portfolioService.createPortfolio(
      {
        clientId: client.id,
        title: 'Synthetic East Pune Residential Comparison',
        subtitle: 'Automated Stage 5 mixed Project, Resale and Rental test portfolio.',
        advisorIntroNote: 'Synthetic advisor executive summary for testing.',
        showComparisonMatrix: true,
      },
      ownerActor
    );

    await portfolioService.addItemToPortfolio(
      portfolio.id,
      {
        itemType: 'PROJECT',
        projectId,
        projectConfigurationId: projectCfgId,
        advisorRecommended: true,
        recommendationTier: 'BEST_MATCH',
        advisorNotes: 'Synthetic primary project option.',
      },
      ownerActor
    );
    await portfolioService.addItemToPortfolio(
      portfolio.id,
      {
        itemType: 'PROJECT',
        projectId: porProjectId,
        priceOverrideLabel: '₹3.15 Cr (Indicative)',
        priceOverrideAmount: 31500000,
        priceOverrideNote: 'Indicative developer quote',
        advisorNotes: 'Synthetic POR override test item.',
      },
      ownerActor
    );
    await portfolioService.addItemToPortfolio(
      portfolio.id,
      {
        itemType: 'RESALE_LISTING',
        resaleListingId: resaleId,
        advisorNotes: 'Synthetic resale comparison option.',
      },
      ownerActor
    );
    await portfolioService.addItemToPortfolio(
      portfolio.id,
      {
        itemType: 'RENTAL_LISTING',
        rentalListingId: rentalId,
        advisorNotes: 'Synthetic furnished rental option.',
      },
      ownerActor
    );

    console.log('\n--- Section A: PDF Generation Tests ---');

    let v1DesktopResult: any;
    await runTest('A1. Desktop A4 PDF generation succeeds with valid A4 MediaBox, metadata, and preview/ key', async () => {
      v1DesktopResult = await genService.initiateAndGeneratePortfolioPdf(
        portfolio.id,
        { format: 'desktop' },
        ownerActor
      );

      assert.equal(v1DesktopResult.format, 'DESKTOP_A4');
      assert.equal(v1DesktopResult.formatLabel, 'desktop');
      assert.equal(v1DesktopResult.idempotent, false);
      assert.equal(v1DesktopResult.version.versionStatus, 'READY');
      assert.equal(v1DesktopResult.version.versionNumber, 1);
      assert.equal(v1DesktopResult.templateVersion, PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4);
      assert.ok(v1DesktopResult.pdfFileSizeBytes > 5_000, 'Desktop PDF should be > 5KB');
      assert.ok(v1DesktopResult.pdfPageCount >= 5, 'Mixed 4-property portfolio should have >= 5 pages');
      assert.match(v1DesktopResult.pdfChecksumSha256, /^[a-f0-9]{64}$/);
      assert.equal(
        v1DesktopResult.downloadPath,
        `/api/admin/portfolios/${portfolio.id}/versions/${v1DesktopResult.version.id}/download`
      );

      const serialized = JSON.stringify(v1DesktopResult);
      assert.ok(!serialized.includes('preview/portfolios/'), 'Must not leak private storage key in DTO');
      assert.ok(!serialized.includes('r2.cloudflarestorage.com'), 'Must not leak R2 endpoint');
      assert.ok(!serialized.includes('X-Amz-Signature'), 'Must not expose signed URL');

      const storedVersion = await portfolioRepository.findVersionById(
        portfolio.id,
        v1DesktopResult.version.id
      );
      assert.ok(storedVersion);
      const expectedKey = `preview/portfolios/${portfolio.id.toLowerCase()}/v1-${v1DesktopResult.version.id.toLowerCase()}.pdf`;
      assert.equal(storedVersion.version.pdfStorageKey, expectedKey);
      assert.equal(storedVersion.version.pdfStorageProvider, 'test_sandbox');

      const storedBytes = await sandboxStorage.read(expectedKey);
      assert.ok(storedBytes);
      const check = validatePortfolioPdfBinary(storedBytes);
      assert.equal(check.checksumSha256, v1DesktopResult.pdfChecksumSha256);
      assert.equal(check.byteLength, v1DesktopResult.pdfFileSizeBytes);
      const box = extractMediaBox(storedBytes);
      assert.ok(box, 'MediaBox must be present in Desktop PDF');
      assert.ok(
        Math.abs(box.width - 595.28) < 1 && Math.abs(box.height - 841.89) < 1,
        `Expected A4 MediaBox, got ${JSON.stringify(box)}`
      );
    });

    let v2MobileResult: any;
    await runTest('A2. Mobile 9:16 PDF generation succeeds with exact 360x640 MediaBox & supersedes v1', async () => {
      v2MobileResult = await genService.initiateAndGeneratePortfolioPdf(
        portfolio.id,
        { format: 'mobile' },
        ownerActor
      );

      assert.equal(v2MobileResult.format, 'MOBILE_9_16');
      assert.equal(v2MobileResult.formatLabel, 'mobile');
      assert.equal(v2MobileResult.version.versionStatus, 'READY');
      assert.equal(v2MobileResult.version.versionNumber, 2);
      assert.equal(v2MobileResult.templateVersion, PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16);
      assert.ok(v2MobileResult.pdfFileSizeBytes > 5_000);
      assert.ok(v2MobileResult.pdfPageCount >= 5);

      const expectedKey = `preview/portfolios/${portfolio.id.toLowerCase()}/v2-${v2MobileResult.version.id.toLowerCase()}.pdf`;
      const storedBytes = await sandboxStorage.read(expectedKey);
      assert.ok(storedBytes);
      const box = extractMediaBox(storedBytes);
      assert.ok(box, 'MediaBox must be present in Mobile PDF');
      assert.ok(
        Math.abs(box.width - 360) < 1 && Math.abs(box.height - 640) < 1,
        `Expected 9:16 360x640 MediaBox, got ${JSON.stringify(box)}`
      );

      const v1Record = await portfolioRepository.findVersionById(portfolio.id, v1DesktopResult.version.id);
      assert.equal(v1Record?.version.versionStatus, 'SUPERSEDED');
      assert.ok(v1Record?.version.supersededAt);
    });

    await runTest('A3. Explicit format validation rejects omitted, empty, and unknown formats with 400 INVALID_PDF_FORMAT', async () => {
      for (const bad of [undefined, null, '', '   ', 'tablet', 'A3', 'landscape']) {
        assert.throws(
          () => parseExplicitPortfolioPdfFormat(bad),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'INVALID_PDF_FORMAT' &&
            err.statusCode === 400
        );
      }
      await assert.rejects(
        () => genService.initiateAndGeneratePortfolioPdf(portfolio.id, {}, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'INVALID_PDF_FORMAT' &&
          err.statusCode === 400
      );
      await assert.rejects(
        () => genService.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'print-a3' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'INVALID_PDF_FORMAT' &&
          err.statusCode === 400
      );
    });

    await runTest('A4. Frozen snapshot immutability: mutating live portfolio & inventory after version freeze does NOT change rendered model', async () => {
      const frozenV3 = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        { templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4 },
        ownerActor
      );

      await portfolioService.updatePortfolio(
        portfolio.id,
        { title: 'MUTATED LIVE TITLE AFTER FREEZE' },
        ownerActor
      );
      mockProjects.get(projectId).startingPrice = 99900000;
      mockProjects.get(projectId).name = 'MUTATED LIVE PROJECT NAME';

      let capturedModel: any = null;
      const spyRenderer = {
        ...realRenderer,
        render: async (model: any, options: any) => {
          capturedModel = model;
          return realRenderer.render(model, options);
        },
      };
      const spyService = makeGenerationService({ pdfRenderer: spyRenderer });

      const v3Result = await spyService.generatePdfForExistingVersion(
        portfolio.id,
        frozenV3.id,
        { format: 'desktop' },
        ownerActor
      );

      assert.equal(v3Result.version.versionStatus, 'READY');
      assert.ok(capturedModel, 'Renderer must have received renderModel');
      assert.equal(capturedModel.header.title, 'Synthetic East Pune Residential Comparison');
      assert.notEqual(capturedModel.header.title, 'MUTATED LIVE TITLE AFTER FREEZE');
      const projectItem = capturedModel.items.find((i: any) => i.itemType === 'PROJECT' && !i.isPriceOverride);
      assert.equal(projectItem.snapshotData.title, 'Synthetic Crest Residences');
      assert.ok(
        projectItem.displayedPriceLabel.includes('2.45 Cr'),
        `Expected frozen price label to retain ₹2.45 Cr, got ${projectItem.displayedPriceLabel}`
      );
      assert.equal(projectItem.displayedPriceAmount, 24500000);
      const porItem = capturedModel.items.find((i: any) => i.isPriceOverride);
      assert.equal(porItem.displayedPriceLabel, '₹3.15 Cr (Indicative)');
      assert.equal(porItem.snapshotData.isPriceOverride, true);
      assert.equal(porItem.snapshotData.sourcePriceLabel, 'Price on Request');
      const rentalItem = capturedModel.items.find((i: any) => i.itemType === 'RENTAL_LISTING');
      assert.equal(rentalItem.snapshotData.monthlyRentAmount, 62000);
      assert.equal(rentalItem.snapshotData.securityDepositAmount, 186000);

      mockProjects.get(projectId).startingPrice = 24500000;
      mockProjects.get(projectId).name = 'Synthetic Crest Residences';
    });

    const activeReadyV3 = (await portfolioRepository.listVersionsByPortfolioId(portfolio.id)).find(
      (v) => v.versionStatus === 'READY'
    )!;
    assert.equal(activeReadyV3.versionNumber, 3);

    console.log('\n--- Section B: Lifecycle, Idempotency & Failure Recovery Tests ---');

    await runTest('B1. Rendering failure marks GENERATING -> FAILED, sanitizes secrets, and preserves prior READY v3', async () => {
      const failingRenderer = {
        ...realRenderer,
        render: async () => {
          throw new Error(
            'Render crash with leaked R2_PRIVATE_SECRET_ACCESS_KEY=supersecret https://acc123.r2.cloudflarestorage.com/greathomes-private'
          );
        },
      };
      const failGen = makeGenerationService({ pdfRenderer: failingRenderer });

      await assert.rejects(
        () => failGen.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_RENDER_FAILED' &&
          err.statusCode === 500
      );

      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      const v4 = versions.find((v) => v.versionNumber === 4);
      const v3 = versions.find((v) => v.versionNumber === 3);
      assert.equal(v4?.versionStatus, 'FAILED');
      assert.ok(v4?.failureReason);
      assert.ok(!v4.failureReason.includes('supersecret'), 'Must not leak secret in failureReason');
      assert.ok(!v4.failureReason.includes('r2.cloudflarestorage.com'), 'Must not leak R2 URL in failureReason');
      assert.equal(v3?.versionStatus, 'READY', 'Previous READY version must stay READY on failure');
    });

    await runTest('B2. Render timeout marks GENERATING -> FAILED (504 PDF_RENDER_TIMEOUT) and preserves prior READY v3', async () => {
      const slowRenderer = {
        ...realRenderer,
        render: async () => {
          await new Promise((resolve) => setTimeout(resolve, 1_500));
          return realRenderer.renderSmokeTest({ title: 'late' });
        },
      };
      const timeoutGen = makeGenerationService({
        pdfRenderer: slowRenderer,
        renderTimeoutMs: 1_000,
      });

      await assert.rejects(
        () => timeoutGen.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'mobile' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_RENDER_TIMEOUT' &&
          err.statusCode === 504
      );

      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      assert.equal(versions.find((v) => v.versionNumber === 5)?.versionStatus, 'FAILED');
      assert.equal(versions.find((v) => v.versionNumber === 3)?.versionStatus, 'READY');
    });

    await runTest('B3. Storage upload failure marks GENERATING -> FAILED (502 STORAGE_UPLOAD_FAILED) and preserves READY v3', async () => {
      sandboxStorage.failNextPutWith = new Error(
        'Simulated S3 PutObject failure https://acct.r2.cloudflarestorage.com/greathomes-private'
      );

      await assert.rejects(
        () => genService.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'STORAGE_UPLOAD_FAILED' &&
          err.statusCode === 502 &&
          !err.message.includes('r2.cloudflarestorage.com')
      );

      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      assert.equal(versions.find((v) => v.versionNumber === 6)?.versionStatus, 'FAILED');
      assert.equal(versions.find((v) => v.versionNumber === 3)?.versionStatus, 'READY');
    });

    await runTest('B4. Post-upload checksum verification failure deletes ONLY orphan object, marks FAILED, preserves READY v3', async () => {
      const existingKeysBefore = new Set(sandboxStorage.objects.keys());
      sandboxStorage.corruptAfterPut = true;

      await assert.rejects(
        () => genService.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'STORED_PDF_VERIFICATION_FAILED' &&
          err.statusCode === 502
      );

      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      const v7 = versions.find((v) => v.versionNumber === 7)!;
      assert.equal(v7.versionStatus, 'FAILED');
      assert.equal(versions.find((v) => v.versionNumber === 3)?.versionStatus, 'READY');

      const v7Key = `preview/portfolios/${portfolio.id.toLowerCase()}/v7-${v7.id.toLowerCase()}.pdf`;
      assert.equal(await sandboxStorage.exists(v7Key), false, 'Orphan v7 object must be deleted');
      for (const k of existingKeysBefore) {
        assert.equal(await sandboxStorage.exists(k), true, `Prior object ${k} must NOT be deleted`);
      }
    });

    await runTest('B5. Post-upload DB commit failure cleans up orphan storage object and marks FAILED', async () => {
      const existingKeysBefore = new Set(sandboxStorage.objects.keys());
      const v8 = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        { templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16 },
        ownerActor
      );

      const failingCompleteLifecycle = Object.create(lifecycleService);
      failingCompleteLifecycle.completeVersionGeneration = async () => {
        throw new Error('Simulated DB commit failure after upload');
      };

      const failCommitGen = makeGenerationService({ lifecycleService: failingCompleteLifecycle });
      await assert.rejects(
        () => failCommitGen.generatePdfForExistingVersion(portfolio.id, v8.id, { format: 'mobile' }, ownerActor),
        /Simulated DB commit failure/
      );

      const v8Key = `preview/portfolios/${portfolio.id.toLowerCase()}/v8-${v8.id.toLowerCase()}.pdf`;
      assert.equal(await sandboxStorage.exists(v8Key), false, 'Orphan v8 object must be deleted after DB failure');
      for (const k of existingKeysBefore) {
        assert.equal(await sandboxStorage.exists(k), true, `Prior object ${k} must NOT be deleted`);
      }
      const v8Record = await portfolioRepository.findVersionById(portfolio.id, v8.id);
      assert.equal(v8Record?.version.versionStatus, 'FAILED');
      const v3Record = await portfolioRepository.findVersionById(portfolio.id, activeReadyV3.id);
      assert.equal(v3Record?.version.versionStatus, 'READY');
    });

    await runTest('B6. Duplicate concurrent generation for same version rejected (409 VERSION_GENERATION_IN_PROGRESS)', async () => {
      const v9 = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        { templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4 },
        ownerActor
      );

      let releaseRender!: () => void;
      let sharedDelayedRenderer: any;
      const renderStarted = new Promise<void>((res) => {
        const delayedRenderer = {
          ...realRenderer,
          render: async (model: any, options: any) => {
            res();
            await new Promise<void>((r) => {
              releaseRender = r;
            });
            return realRenderer.render(model, options);
          },
        };
        sharedDelayedRenderer = delayedRenderer;
      });

      const sharedInFlight = new Map();
      const slowGen = makeGenerationService({
        pdfRenderer: sharedDelayedRenderer,
        inFlightMap: sharedInFlight,
      });

      const firstPromise = slowGen.generatePdfForExistingVersion(
        portfolio.id,
        v9.id,
        { format: 'desktop' },
        ownerActor
      );
      await renderStarted;

      await assert.rejects(
        () => slowGen.generatePdfForExistingVersion(portfolio.id, v9.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'VERSION_GENERATION_IN_PROGRESS' &&
          err.statusCode === 409
      );

      await assert.rejects(
        () => slowGen.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'mobile' }, ownerActor),
        (err: any) => err?.code === 'VERSION_GENERATION_IN_PROGRESS'
      );

      releaseRender();
      const firstResult = await firstPromise;
      assert.equal(firstResult.version.versionStatus, 'READY');
      assert.equal(firstResult.version.versionNumber, 9);
    });

    const activeReadyV9 = (await portfolioRepository.listVersionsByPortfolioId(portfolio.id)).find(
      (v) => v.versionStatus === 'READY'
    )!;
    assert.equal(activeReadyV9.versionNumber, 9);

    await runTest('B7. Idempotent READY retry returns idempotent:true without re-rendering; opposite format rejected (409 PDF_FORMAT_MISMATCH)', async () => {
      let renderCalls = 0;
      const countingRenderer = {
        ...realRenderer,
        render: async (model: any, options: any) => {
          renderCalls++;
          return realRenderer.render(model, options);
        },
      };
      const idempotentGen = makeGenerationService({ pdfRenderer: countingRenderer });

      const retry = await idempotentGen.generatePdfForExistingVersion(
        portfolio.id,
        activeReadyV9.id,
        { format: 'desktop' },
        ownerActor
      );
      assert.equal(retry.idempotent, true);
      assert.equal(retry.format, 'DESKTOP_A4');
      assert.equal(retry.pdfChecksumSha256, activeReadyV9.pdfChecksumSha256);
      assert.equal(renderCalls, 0, 'Idempotent READY retry must NOT re-render PDF');

      await assert.rejects(
        () =>
          idempotentGen.generatePdfForExistingVersion(
            portfolio.id,
            activeReadyV9.id,
            { format: 'mobile' },
            ownerActor
          ),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_FORMAT_MISMATCH' &&
          err.statusCode === 409
      );
    });

    await runTest('B8. Regenerating FAILED or SUPERSEDED versions rejected (409 VERSION_NOT_ELIGIBLE_FOR_GENERATION)', async () => {
      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      const failedVersion = versions.find((v) => v.versionStatus === 'FAILED')!;
      const supersededVersion = versions.find((v) => v.versionStatus === 'SUPERSEDED')!;

      await assert.rejects(
        () => genService.generatePdfForExistingVersion(portfolio.id, failedVersion.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'VERSION_NOT_ELIGIBLE_FOR_GENERATION' &&
          err.statusCode === 409
      );
      await assert.rejects(
        () => genService.generatePdfForExistingVersion(portfolio.id, supersededVersion.id, { format: 'desktop' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'VERSION_NOT_ELIGIBLE_FOR_GENERATION' &&
          err.statusCode === 409
      );
    });

    await runTest('B9. GENERATING version initialized for desktop rejects mobile generation (409 PDF_FORMAT_MISMATCH)', async () => {
      const v10 = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        { templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4 },
        ownerActor
      );
      await assert.rejects(
        () => genService.generatePdfForExistingVersion(portfolio.id, v10.id, { format: 'mobile' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_FORMAT_MISMATCH' &&
          err.statusCode === 409
      );
      await lifecycleService.failVersionGeneration(portfolio.id, v10.id, 'Test cleanup', ownerActor);
    });

    console.log('\n--- Section C: Download & API Route Handler Tests ---');

    await runTest('C1. Authorized download streams byte-for-byte identical PDF with security headers', async () => {
      const dl = await genService.openAuthorizedPdfDownload(
        portfolio.id,
        activeReadyV9.id,
        { format: 'desktop' },
        ownerActor
      );

      assert.equal(dl.contentType, 'application/pdf');
      assert.equal(dl.cacheControl, 'private, no-cache, no-store, max-age=0');
      assert.match(dl.contentDisposition, /^attachment; filename=".+\.pdf"/);
      assert.equal(dl.format, 'DESKTOP_A4');
      assert.equal(dl.versionNumber, 9);

      const streamedBytes = await readStreamToBuffer(dl.stream);
      assert.equal(streamedBytes.byteLength, dl.contentLength);
      assert.equal(streamedBytes.byteLength, activeReadyV9.pdfFileSizeBytes);
      assert.equal(sha256Hex(streamedBytes), activeReadyV9.pdfChecksumSha256);
      assert.equal(streamedBytes.subarray(0, 5).toString('ascii'), '%PDF-');
    });

    await runTest('C2. Download format query parameter mismatch rejected (409) & invalid format rejected (400)', async () => {
      await assert.rejects(
        () => genService.openAuthorizedPdfDownload(portfolio.id, activeReadyV9.id, { format: 'mobile' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_FORMAT_MISMATCH' &&
          err.statusCode === 409
      );
      await assert.rejects(
        () => genService.openAuthorizedPdfDownload(portfolio.id, activeReadyV9.id, { format: 'epub' }, ownerActor),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'INVALID_PDF_FORMAT' &&
          err.statusCode === 400
      );
    });

    await runTest('C3. Non-READY versions (GENERATING, FAILED, SUPERSEDED) rejected for download (409 PDF_NOT_READY)', async () => {
      const versions = await portfolioRepository.listVersionsByPortfolioId(portfolio.id);
      const failedV = versions.find((v) => v.versionStatus === 'FAILED')!;
      const supersededV = versions.find((v) => v.versionStatus === 'SUPERSEDED')!;
      const generatingV = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        { templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16 },
        ownerActor
      );

      for (const v of [generatingV, failedV, supersededV]) {
        await assert.rejects(
          () => genService.openAuthorizedPdfDownload(portfolio.id, v.id, undefined, ownerActor),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'PDF_NOT_READY' &&
            err.statusCode === 409
        );
      }

      await lifecycleService.failVersionGeneration(portfolio.id, generatingV.id, 'Test cleanup', ownerActor);
    });

    await runTest('C4. Missing stored PDF returns 404 STORED_PDF_MISSING; corrupted stored PDF returns 502 STORED_PDF_CORRUPTED pre-header', async () => {
      const key = activeReadyV9.pdfStorageKey!;
      const originalBackup = Buffer.from(sandboxStorage.objects.get(key)!.buffer);

      try {
        // Option A: bit-flipped payload with valid %PDF- header and matching byte length
        // must be rejected BEFORE emitting HTTP 200 headers or releasing any PDF bytes.
        const bitFlipped = Buffer.from(originalBackup);
        bitFlipped[Math.floor(bitFlipped.byteLength / 2)] ^= 0x01;
        sandboxStorage.objects.get(key)!.buffer = bitFlipped;

        await assert.rejects(
          () =>
            genService.openAuthorizedPdfDownload(
              portfolio.id,
              activeReadyV9.id,
              undefined,
              ownerActor
            ),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'STORED_PDF_CORRUPTED' &&
            err.statusCode === 502
        );

        sandboxStorage.objects.get(key)!.buffer = Buffer.alloc(originalBackup.byteLength, 0x41);
        await assert.rejects(
          () => genService.openAuthorizedPdfDownload(portfolio.id, activeReadyV9.id, undefined, ownerActor),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'STORED_PDF_CORRUPTED' &&
            err.statusCode === 502
        );

        sandboxStorage.objects.delete(key);
        await assert.rejects(
          () => genService.openAuthorizedPdfDownload(portfolio.id, activeReadyV9.id, undefined, ownerActor),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'STORED_PDF_MISSING' &&
            err.statusCode === 404
        );
      } finally {
        sandboxStorage.objects.set(key, {
          buffer: originalBackup,
          contentType: 'application/pdf',
          cacheControl: 'private, no-cache, no-store, max-age=0',
        });
      }
    });

    await runTest('C5. Cross-user SALES_EXECUTIVE rejected (403) on generate & download; SALES_MANAGER allowed', async () => {
      await assert.rejects(
        () => genService.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'desktop' }, otherExecActor),
        (err: unknown) => err instanceof PortfolioForbiddenError
      );
      await assert.rejects(
        () => genService.generatePdfForExistingVersion(portfolio.id, activeReadyV9.id, { format: 'desktop' }, otherExecActor),
        (err: unknown) => err instanceof PortfolioForbiddenError
      );
      await assert.rejects(
        () => genService.openAuthorizedPdfDownload(portfolio.id, activeReadyV9.id, undefined, otherExecActor),
        (err: unknown) => err instanceof PortfolioForbiddenError
      );

      const managerDl = await genService.openAuthorizedPdfDownload(
        portfolio.id,
        activeReadyV9.id,
        undefined,
        managerActor
      );
      const bytes = await readStreamToBuffer(managerDl.stream);
      assert.equal(sha256Hex(bytes), activeReadyV9.pdfChecksumSha256);
    });

    await runTest('C6. Next.js API Route Handlers enforce auth (401), RBAC (403), ownership (403), and format validation (400)', async () => {
      const { POST: postInitiateGenerate } = await import(
        '../app/api/admin/portfolios/[id]/versions/generate/route'
      );
      const { POST: postVersionGenerate } = await import(
        '../app/api/admin/portfolios/[id]/versions/[versionId]/generate/route'
      );
      const { GET: getVersionDownload } = await import(
        '../app/api/admin/portfolios/[id]/versions/[versionId]/download/route'
      );

      const authHeaders = (userId: string, role: string) => ({
        'x-staff-test-token': testSecret,
        'x-staff-user': userId,
        'x-staff-role': role,
        'content-type': 'application/json',
      });

      const unauthDlRes = await getVersionDownload(
        new NextRequest(
          `http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/${activeReadyV9.id}/download`
        ),
        { params: Promise.resolve({ id: portfolio.id, versionId: activeReadyV9.id }) }
      );
      assert.equal(unauthDlRes.status, 401);

      const unauthGenRes = await postInitiateGenerate(
        new NextRequest(`http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ format: 'desktop' }),
        }),
        { params: Promise.resolve({ id: portfolio.id }) }
      );
      assert.equal(unauthGenRes.status, 401);

      const telecallerGenRes = await postInitiateGenerate(
        new NextRequest(`http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/generate`, {
          method: 'POST',
          headers: authHeaders(telecallerActor.staff.id, 'TELECALLER'),
          body: JSON.stringify({ format: 'desktop' }),
        }),
        { params: Promise.resolve({ id: portfolio.id }) }
      );
      assert.equal(telecallerGenRes.status, 403);

      const telecallerDlRes = await getVersionDownload(
        new NextRequest(
          `http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/${activeReadyV9.id}/download`,
          { headers: authHeaders(telecallerActor.staff.id, 'TELECALLER') }
        ),
        { params: Promise.resolve({ id: portfolio.id, versionId: activeReadyV9.id }) }
      );
      assert.equal(telecallerDlRes.status, 403);

      const otherExecGenRes = await postVersionGenerate(
        new NextRequest(
          `http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/${activeReadyV9.id}/generate`,
          {
            method: 'POST',
            headers: authHeaders(otherExecId, 'SALES_EXECUTIVE'),
            body: JSON.stringify({ format: 'desktop' }),
          }
        ),
        { params: Promise.resolve({ id: portfolio.id, versionId: activeReadyV9.id }) }
      );
      assert.equal(otherExecGenRes.status, 403);

      const otherExecDlRes = await getVersionDownload(
        new NextRequest(
          `http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/${activeReadyV9.id}/download`,
          { headers: authHeaders(otherExecId, 'SALES_EXECUTIVE') }
        ),
        { params: Promise.resolve({ id: portfolio.id, versionId: activeReadyV9.id }) }
      );
      assert.equal(otherExecDlRes.status, 403);

      const missingFmtRes = await postInitiateGenerate(
        new NextRequest(`http://localhost:3000/api/admin/portfolios/${portfolio.id}/versions/generate`, {
          method: 'POST',
          headers: authHeaders(ownerExecId, 'SALES_EXECUTIVE'),
          body: JSON.stringify({}),
        }),
        { params: Promise.resolve({ id: portfolio.id }) }
      );
      assert.equal(missingFmtRes.status, 400);
      const missingFmtBody = await missingFmtRes.json();
      assert.equal(missingFmtBody.code, 'INVALID_PDF_FORMAT');
    });

    console.log('\n--- Section D: Concurrency & Isolation Tests ---');

    await runTest('D1. BoundedPdfRenderLimiter enforces max concurrency <= 2 across 5 parallel tasks', async () => {
      const limiter = new BoundedPdfRenderLimiter(2);
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          limiter.run(async () => {
            assert.ok(limiter.getActiveCount() <= 2, 'Active count must never exceed 2');
            await new Promise((r) => setTimeout(r, 30));
            return n * 2;
          })
        )
      );
      assert.deepEqual(results, [2, 4, 6, 8, 10]);
      assert.equal(limiter.getPeakActiveCount(), 2);
      assert.equal(limiter.getActiveCount(), 0);
    });

    await runTest('D2. Preview/Production fail-closed guard rejects non-r2_private provider outside test sandbox', async () => {
      const prevIsolated = process.env.MEDIA_TEST_ISOLATED;
      const prevPreviewFlag = process.env.PREVIEW_DATABASE_URL;
      delete process.env.MEDIA_TEST_ISOLATED;
      process.env.PREVIEW_DATABASE_URL = 'postgresql://synthetic-preview-check';
      try {
        const strictGen = makeGenerationService({ enforcePrivateR2InPreview: true });
        await assert.rejects(
          () => strictGen.initiateAndGeneratePortfolioPdf(portfolio.id, { format: 'desktop' }, ownerActor),
          (err: unknown) =>
            err instanceof PortfolioPdfOperationError &&
            err.code === 'PRIVATE_STORAGE_UNAVAILABLE' &&
            err.statusCode === 503
        );
      } finally {
        if (prevPreviewFlag === undefined) {
          delete process.env.PREVIEW_DATABASE_URL;
        } else {
          process.env.PREVIEW_DATABASE_URL = prevPreviewFlag;
        }
        if (prevIsolated === undefined) {
          delete process.env.MEDIA_TEST_ISOLATED;
        } else {
          process.env.MEDIA_TEST_ISOLATED = prevIsolated;
        }
      }
    });

    await runTest('D3. Zero prod/ keys ever touched in private storage', async () => {
      for (const k of sandboxStorage.objects.keys()) {
        assert.ok(k.startsWith('preview/portfolios/'), `Unexpected storage key: ${k}`);
        assert.ok(!k.startsWith('prod/'), `Production key must never be created: ${k}`);
      }
      for (const k of sandboxStorage.deletedKeys) {
        assert.ok(!k.startsWith('prod/'), `Production key must never be deleted: ${k}`);
      }
    });

    console.log('\n--- Section E: Optional Floor Plan Pages Freezing & Option Mismatch Tests ---');

    await runTest('E1. Unchecked generation (default) freezes includeFloorPlanPages:false and performs ZERO floor-plan image fetches', async () => {
      let floorPlanFetchCalls = 0;
      const spyPipeline = Object.create(imagePipeline);
      spyPipeline.prepareFloorPlanImages = async (...args: any[]) => {
        floorPlanFetchCalls += 1;
        return imagePipeline.prepareFloorPlanImages.apply(imagePipeline, args as any);
      };
      const spyGen = makeGenerationService({ imagePipeline: spyPipeline });

      const res = await spyGen.initiateAndGeneratePortfolioPdf(
        portfolio.id,
        { format: 'desktop', includeFloorPlanPages: false },
        ownerActor
      );
      assert.equal(res.includeFloorPlanPages, false);
      assert.equal(res.version.includeFloorPlanPages, false);
      assert.equal(floorPlanFetchCalls, 0, 'Must NOT call prepareFloorPlanImages when unchecked');

      const stored = await portfolioRepository.findVersionById(portfolio.id, res.version.id);
      assert.equal(stored?.version.portfolioHeaderSnapshot.includeFloorPlanPages, false);
    });

    await runTest('E2. Checked generation freezes includeFloorPlanPages:true, fetches floor plans, increases page count, and rejects mismatched retry (409 PDF_OPTIONS_MISMATCH)', async () => {
      let floorPlanFetchCalls = 0;
      const spyPipeline = Object.create(imagePipeline);
      spyPipeline.prepareFloorPlanImages = async (...args: any[]) => {
        floorPlanFetchCalls += 1;
        return imagePipeline.prepareFloorPlanImages.apply(imagePipeline, args as any);
      };
      const spyGen = makeGenerationService({ imagePipeline: spyPipeline });

      const checkedRes = await spyGen.initiateAndGeneratePortfolioPdf(
        portfolio.id,
        { format: 'desktop', includeFloorPlanPages: true },
        ownerActor
      );
      assert.equal(checkedRes.includeFloorPlanPages, true);
      assert.equal(checkedRes.version.includeFloorPlanPages, true);
      assert.equal(floorPlanFetchCalls, 1, 'Must call prepareFloorPlanImages once when checked');
      assert.ok(checkedRes.pdfPageCount > v1DesktopResult.pdfPageCount, 'Checked PDF should have more pages than compact unchecked PDF');

      const stored = await portfolioRepository.findVersionById(portfolio.id, checkedRes.version.id);
      assert.equal(stored?.version.portfolioHeaderSnapshot.includeFloorPlanPages, true);

      // Idempotent retry with matching includeFloorPlanPages:true succeeds with idempotent:true
      const matchedRetry = await spyGen.generatePdfForExistingVersion(
        portfolio.id,
        checkedRes.version.id,
        { format: 'desktop', includeFloorPlanPages: true },
        ownerActor
      );
      assert.equal(matchedRetry.idempotent, true);
      assert.equal(matchedRetry.includeFloorPlanPages, true);

      // Retry with mismatched includeFloorPlanPages:false rejected with 409 PDF_OPTIONS_MISMATCH
      await assert.rejects(
        () =>
          spyGen.generatePdfForExistingVersion(
            portfolio.id,
            checkedRes.version.id,
            { format: 'desktop', includeFloorPlanPages: false },
            ownerActor
          ),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_OPTIONS_MISMATCH' &&
          err.statusCode === 409
      );

      // GENERATING version initialized with includeFloorPlanPages:false rejects includeFloorPlanPages:true
      const genVer = await lifecycleService.initiateVersionGeneration(
        portfolio.id,
        {
          templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16,
          includeFloorPlanPages: false,
        },
        ownerActor
      );
      await assert.rejects(
        () =>
          spyGen.generatePdfForExistingVersion(
            portfolio.id,
            genVer.id,
            { format: 'mobile', includeFloorPlanPages: true },
            ownerActor
          ),
        (err: unknown) =>
          err instanceof PortfolioPdfOperationError &&
          err.code === 'PDF_OPTIONS_MISMATCH' &&
          err.statusCode === 409
      );
      await lifecycleService.failVersionGeneration(portfolio.id, genVer.id, 'Test cleanup', ownerActor);
    });
  } finally {
    fs.rmSync(fixtureAbsDir, { recursive: true, force: true });
  }

  console.log(`\nStage 5 Automated Suite Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error in Stage 5 test suite:', err);
  process.exit(1);
});
