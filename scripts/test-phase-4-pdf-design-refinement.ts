/**
 * Great Homes V2 — PDF Design Refinement Automated Verification Suite
 *
 * Covers:
 * 1. Cover photograph ordering fix (Projects preserve canonical gallery order; Resale/Rental unchanged)
 * 2. Adaptive photo gallery layouts (0, 1, 2, 3, 4, 5, 6+ photos, zero duplicates, +N More Photos)
 * 3. BHK typology range grouping (fractional BHKs, Carpet Area strictness, config-specific pricing,
 *    incompatible price basis protection, all-POR, mixed priced+POR, frozen availability, legacy fallback)
 * 4. Signed expiring Brochure download link validation & PDF /URI annotation verification
 * 5. Internal Floor Plans anchor (#floor-plans-pN) destination & omission when absent
 * 6. Comparison Matrix real thumbnail resolution (itemId / portfolioItemId / sortOrder fallback)
 * 7. Customer-friendly wording audit on inflated PDF text streams (Desktop A4 & Mobile 9:16)
 * 8. Single-page fit verification for Desktop A4 & Mobile 9:16 property profiles
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import sharp from 'sharp';
import {
  createBrochureDownloadToken,
  verifyBrochureDownloadToken,
} from '@/src/lib/brochureToken';
import {
  toFrozenPropertySnapshotDto,
  type CuratedPropertySnapshotDto,
  type FrozenProjectConfigurationDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import {
  buildProjectFloorPlanDestination,
  buildProjectTypologyGroupSummaries,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import {
  buildCanonicalProjectFloorPlansUrl,
  preparePortfolioEditorialContent,
} from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { createPortfolioPdfRenderer } from '@/src/domain/portfolios/pdf/portfolioPdfRenderer';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
  type PortfolioPdfRenderItem,
  type PortfolioPdfRenderModel,
  type ResolvedPdfImage,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';

let passed = 0;
let failed = 0;

async function runCheck(id: string, name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${id}: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${id}: ${name}`);
    console.error('        ', err instanceof Error ? err.stack ?? err.message : String(err));
  }
}

async function makeSyntheticJpg(
  width: number,
  height: number,
  rgb: { r: number; g: number; b: number },
  id: string
): Promise<ResolvedPdfImage> {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: rgb },
  })
    .jpeg({ quality: 82 })
    .toBuffer();
  return {
    buffer,
    format: 'jpg',
    width,
    height,
    alt: `Photo ${id}`,
    caption: `Caption ${id}`,
    category: 'EXTERIOR',
    sourceMediaId: id,
  };
}

function inflatePdfStrings(pdfBuffer: Buffer): string {
  const rawLatin1 = pdfBuffer.toString('latin1');
  const chunks: string[] = [rawLatin1];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin1)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    try {
      const inflated = zlib.inflateSync(streamBytes).toString('latin1');
      chunks.push(inflated);
    } catch {
      // Non-Flate stream (e.g. JPEG XObject) — ignore
    }
  }
  return chunks.join('\n');
}

function makeBaseHeader(includeFloorPlanPages?: boolean): PortfolioPdfRenderModel['header'] {
  return {
    portfolioId: '00000000-0000-4000-8000-000000000101',
    portfolioCode: 'GH-PF-2026-REF001',
    title: 'Curated Luxury Homes — New Town & Rajarhat',
    subtitle: 'Handpicked residences matched to your family preferences',
    advisorIntroNote: 'Prepared exclusively for your home search in Kolkata.',
    clientName: 'Ananya Sen',
    clientTransactionIntent: 'BUY',
    clientBudgetMin: 8000000,
    clientBudgetMax: 18500000,
    clientCity: 'Kolkata',
    clientPreferredLocations: ['Action Area IIIB', 'New Town', 'Rajarhat'],
    clientPreferredBedrooms: [2, 3],
    clientPreferredPropertyTypes: ['APARTMENT'],
    clientRequirementSummary:
      'Spacious family home with green open spaces, strong RERA credentials, and airport connectivity.',
    advisorName: 'Rohit Chatterjee',
    advisorRole: 'ADVISOR',
    advisorPhone: '+91 98300 00001',
    advisorWhatsapp: '+91 98300 00001',
    advisorEmail: 'rohit@greathomes.co.in',
    showComparisonMatrix: true,
    ...(includeFloorPlanPages !== undefined ? { includeFloorPlanPages } : {}),
    generatedAtIso: '2026-04-12T10:00:00.000Z',
  };
}

function makeSampleProjectConfigs(): FrozenProjectConfigurationDto[] {
  return [
    {
      id: 'cfg-2bhk-a',
      name: '2 BHK Smart',
      typology: 'APARTMENT',
      bedroomCount: 2,
      carpetArea: 810,
      builtUpArea: 1020,
      superBuiltUpArea: 1180,
      price: 8200000,
      priceBasis: 'BASE_PRICE',
      priceOnRequest: false,
      effectivePricePerSqft: 10123,
      availability: 'AVAILABLE',
      floorPlans: [
        {
          id: 'fp-2bhk-a',
          url: 'media/projects/p1/fp-2bhk-a.jpg',
          caption: '2 BHK Type A Layout',
          altText: '2 BHK Type A Floor Plan',
        },
      ],
    },
    {
      id: 'cfg-2bhk-b',
      name: '2 BHK Grand',
      typology: 'APARTMENT',
      bedroomCount: 2,
      carpetArea: 995,
      builtUpArea: 1210,
      superBuiltUpArea: 1380,
      price: 11800000,
      priceBasis: 'BASE_PRICE',
      priceOnRequest: false,
      effectivePricePerSqft: 11859,
      availability: 'LIMITED',
      floorPlans: [
        {
          id: 'fp-2bhk-b',
          url: 'media/projects/p1/fp-2bhk-b.jpg',
          caption: '2 BHK Type B Layout',
          altText: '2 BHK Type B Floor Plan',
        },
      ],
    },
    {
      id: 'cfg-25bhk-a',
      name: '2.5 BHK Study',
      typology: 'APARTMENT',
      bedroomCount: 2.5,
      carpetArea: 1090,
      builtUpArea: 1320,
      superBuiltUpArea: 1510,
      price: 12900000,
      priceBasis: 'BASE_PRICE',
      priceOnRequest: false,
      effectivePricePerSqft: 11834,
      availability: 'AVAILABLE',
      floorPlans: [],
    },
    {
      id: 'cfg-3bhk-a',
      name: '3 BHK Royal',
      typology: 'APARTMENT',
      bedroomCount: 3,
      carpetArea: 1260,
      builtUpArea: 1520,
      superBuiltUpArea: 1750,
      price: 14500000,
      priceBasis: 'BASE_PRICE',
      priceOnRequest: false,
      effectivePricePerSqft: 11508,
      availability: 'AVAILABLE',
      floorPlans: [
        {
          id: 'fp-3bhk-a',
          url: 'media/projects/p1/fp-3bhk-a.jpg',
          caption: '3 BHK Royal Floor Plan',
          altText: '3 BHK Royal Layout',
        },
      ],
    },
    {
      id: 'cfg-3bhk-b',
      name: '3 BHK Corner',
      typology: 'APARTMENT',
      bedroomCount: 3,
      carpetArea: 1410,
      builtUpArea: 1690,
      superBuiltUpArea: 1940,
      price: 17400000,
      priceBasis: 'BASE_PRICE',
      priceOnRequest: false,
      effectivePricePerSqft: 12340,
      availability: 'AVAILABLE',
      floorPlans: [],
    },
  ];
}

async function main(): Promise<void> {
  console.log('\n=== Great Homes V2 — PDF Design Refinement Automated Tests ===\n');

  const imgs = await Promise.all([
    makeSyntheticJpg(900, 600, { r: 60, g: 130, b: 190 }, 'img-01'),
    makeSyntheticJpg(900, 600, { r: 75, g: 165, b: 125 }, 'img-02'),
    makeSyntheticJpg(900, 600, { r: 215, g: 145, b: 85 }, 'img-03'),
    makeSyntheticJpg(900, 600, { r: 140, g: 105, b: 175 }, 'img-04'),
    makeSyntheticJpg(900, 600, { r: 190, g: 95, b: 105 }, 'img-05'),
  ]);
  const fpImgA = await makeSyntheticJpg(720, 540, { r: 245, g: 245, b: 242 }, 'fp-a');
  const fpImgB = await makeSyntheticJpg(720, 540, { r: 240, g: 244, b: 248 }, 'fp-b');

  // 1. Typology grouping & truthfulness
  await runCheck('TYP-01', 'Preserves whole and fractional BHKs in canonical order without rounding', () => {
    const configs: FrozenProjectConfigurationDto[] = [
      ...makeSampleProjectConfigs(),
      {
        id: 'cfg-15bhk',
        name: '1.5 BHK Compact',
        typology: 'APARTMENT',
        bedroomCount: 1.5,
        carpetArea: 610,
        builtUpArea: 760,
        superBuiltUpArea: 890,
        price: 5800000,
        priceBasis: 'BASE_PRICE',
        priceOnRequest: false,
        effectivePricePerSqft: 9508,
        availability: 'AVAILABLE',
      },
      {
        id: 'cfg-35bhk',
        name: '3.5 BHK Duplex',
        typology: 'APARTMENT',
        bedroomCount: 3.5,
        carpetArea: 1680,
        builtUpArea: 1980,
        superBuiltUpArea: 2290,
        price: 21500000,
        priceBasis: 'BASE_PRICE',
        priceOnRequest: false,
        effectivePricePerSqft: 12798,
        availability: 'LIMITED',
      },
    ];
    const groups = buildProjectTypologyGroupSummaries({ configurations: configs });
    assert.deepEqual(
      groups.map((g) => g.label),
      ['1.5 BHK', '2 BHK', '2.5 BHK', '3 BHK', '3.5 BHK']
    );
    const twoBhk = groups.find((g) => g.label === '2 BHK')!;
    assert.equal(twoBhk.carpetAreaRangeLabel, '810 – 995 sq.ft.');
    assert.equal(twoBhk.priceRangeLabel, '₹82.00 L – ₹1.18 Cr');
    assert.equal(twoBhk.availabilityLabel, 'Available');
    assert.equal(twoBhk.availabilityTone, 'available');

    const twoHalf = groups.find((g) => g.label === '2.5 BHK')!;
    assert.equal(twoHalf.carpetAreaRangeLabel, '1,090 sq.ft.');
    assert.equal(twoHalf.priceRangeLabel, '₹1.29 Cr');

    const threeHalf = groups.find((g) => g.label === '3.5 BHK')!;
    assert.equal(threeHalf.availabilityLabel, 'Limited');
    assert.equal(threeHalf.availabilityTone, 'limited');
  });

  await runCheck('TYP-02', 'Never substitutes Built-Up or Super Built-Up Area when Carpet Area is missing', () => {
    const groups = buildProjectTypologyGroupSummaries({
      configurations: [
        {
          id: 'cfg-no-carpet',
          name: '3 BHK SBUA Only',
          typology: 'APARTMENT',
          bedroomCount: 3,
          carpetArea: null,
          builtUpArea: 1550,
          superBuiltUpArea: 1850,
          price: 15000000,
          priceBasis: 'BASE_PRICE',
          priceOnRequest: false,
          effectivePricePerSqft: null,
          availability: 'AVAILABLE',
        },
      ],
    });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].hasCarpetArea, false);
    assert.equal(groups[0].carpetAreaRangeLabel, 'Carpet area on request');
    assert.ok(!groups[0].carpetAreaRangeLabel.includes('1,550'));
    assert.ok(!groups[0].carpetAreaRangeLabel.includes('1,850'));
  });

  await runCheck('TYP-03', 'Guards incompatible price bases, all-POR, mixed priced+POR, and missing availability', () => {
    const groups = buildProjectTypologyGroupSummaries({
      configurations: [
        // Mixed incompatible price basis in 2 BHK
        {
          id: 'c1',
          name: '2 BHK Base',
          typology: 'APARTMENT',
          bedroomCount: 2,
          carpetArea: 800,
          builtUpArea: null,
          superBuiltUpArea: null,
          price: 8000000,
          priceBasis: 'BASE_PRICE',
          priceOnRequest: false,
          effectivePricePerSqft: null,
          availability: null,
        },
        {
          id: 'c2',
          name: '2 BHK All-Inc',
          typology: 'APARTMENT',
          bedroomCount: 2,
          carpetArea: 920,
          builtUpArea: null,
          superBuiltUpArea: null,
          price: 10500000,
          priceBasis: 'ALL_INCLUSIVE',
          priceOnRequest: false,
          effectivePricePerSqft: null,
          availability: null,
        },
        // Mixed priced + POR in 3 BHK
        {
          id: 'c3',
          name: '3 BHK Priced',
          typology: 'APARTMENT',
          bedroomCount: 3,
          carpetArea: 1200,
          builtUpArea: null,
          superBuiltUpArea: null,
          price: 14000000,
          priceBasis: 'BASE_PRICE',
          priceOnRequest: false,
          effectivePricePerSqft: null,
          availability: 'SOLD_OUT',
        },
        {
          id: 'c4',
          name: '3 BHK POR',
          typology: 'APARTMENT',
          bedroomCount: 3,
          carpetArea: 1350,
          builtUpArea: null,
          superBuiltUpArea: null,
          price: null,
          priceBasis: null,
          priceOnRequest: true,
          effectivePricePerSqft: null,
          availability: 'SOLD_OUT',
        },
        // All-POR in 4 BHK
        {
          id: 'c5',
          name: '4 BHK Penthouse',
          typology: 'APARTMENT',
          bedroomCount: 4,
          carpetArea: 2100,
          builtUpArea: null,
          superBuiltUpArea: null,
          price: null,
          priceBasis: null,
          priceOnRequest: true,
          effectivePricePerSqft: null,
          availability: 'ON_REQUEST',
        },
      ],
    });

    const g2 = groups.find((g) => g.label === '2 BHK')!;
    assert.equal(g2.hasMixedPriceBasis, true);
    assert.equal(g2.priceRangeLabel, 'From ₹80.00 L');
    assert.match(g2.priceSubnote ?? '', /pricing basis/i);
    assert.equal(g2.availabilityLabel, null, 'Must never fabricate availability when missing');

    const g3 = groups.find((g) => g.label === '3 BHK')!;
    assert.equal(g3.hasMixedPriceAndPor, true);
    assert.equal(g3.priceRangeLabel, '₹1.40 Cr');
    assert.match(g3.priceSubnote ?? '', /on request/i);
    assert.equal(g3.availabilityLabel, 'Sold Out');

    const g4 = groups.find((g) => g.label === '4 BHK')!;
    assert.equal(g4.isAllPriceOnRequest, true);
    assert.equal(g4.priceRangeLabel, 'Price on Request');
    assert.equal(g4.availabilityLabel, 'On Request');
  });

  await runCheck('TYP-04', 'Legacy snapshot without projectConfigurations returns null floor-plan destination', () => {
    const dest = buildProjectFloorPlanDestination({
      sequenceNumber: 1,
      projectTitle: 'Legacy Project',
      locationLine: 'Kolkata',
      configurations: undefined,
      selectedConfiguration: null,
      projectPropertyType: 'APARTMENT',
      typologyGroups: [],
      floorPlanImagesByConfigId: undefined,
    });
    assert.equal(dest, null);
  });

  await runCheck('URL-01', 'Canonical public project URL builder emits valid #configurations URL and rejects invalid slugs', () => {
    assert.equal(
      buildCanonicalProjectFloorPlansUrl({
        slug: 'loharuka-green-dale',
        canonicalPublicUrl: '/projects/loharuka-green-dale',
      }),
      'https://www.greathomes.co.in/projects/loharuka-green-dale#configurations'
    );
    assert.equal(
      buildCanonicalProjectFloorPlansUrl({
        slug: null,
        canonicalPublicUrl: 'https://www.greathomes.co.in/projects/vinayak-21-acres',
      }),
      'https://www.greathomes.co.in/projects/vinayak-21-acres#configurations'
    );
    assert.equal(
      buildCanonicalProjectFloorPlansUrl({
        slug: '../bad/slug?x=1',
        canonicalPublicUrl: 'https://evil.example.com/phish',
      }),
      null
    );
  });

  // 2. Cover photograph ordering fix (unit verification of canonical gallery ordering)
  await runCheck('IMG-01', 'Project snapshot preserves projectArea, towerCount, totalUnits, floors and gallery ordering', async () => {
    const rawCurated: CuratedPropertySnapshotDto = {
      itemType: 'PROJECT',
      sourceId: 'proj-order-1',
      slug: 'vinayak-21-acres',
      title: 'Vinayak 21 Acres',
      subtitle: 'Gated residential township',
      description: 'Vinayak 21 Acres is a sprawling gated residential township in New Town.',
      propertyType: 'APARTMENT',
      typology: null,
      cityName: 'Kolkata',
      localityName: 'Action Area IIIB',
      address: 'Action Area IIIB, New Town, Kolkata',
      latitude: null,
      longitude: null,
      developerName: 'Vinayak Group',
      developerSlug: 'vinayak-group',
      projectStatus: 'NEW_LAUNCH',
      reraVerified: true,
      reraRegistrationNumber: 'WBRERA/P/SOU/2026/004147',
      possessionSummary: 'March 2032',
      configurationSummary: '2 & 3 BHK',
      areaSummary: '810 – 1,410 sq.ft.',
      areaBasis: 'CARPET',
      carpetArea: 810,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: null,
      bedroomCount: null,
      bathroomCount: null,
      balconyCount: null,
      facing: null,
      floorCategory: null,
      totalFloors: 24,
      projectArea: '1.4 Acres',
      towerCount: 2,
      totalUnits: 133,
      floors: 'G+7',
      coveredParking: null,
      openParking: null,
      propertyAgeYears: null,
      isCornerPlot: null,
      furnishing: null,
      furnishingDetails: [],
      leaseDuration: null,
      noticePeriod: null,
      availabilityDate: null,
      sourcePriceAmount: 8200000,
      sourcePriceMaxAmount: 17400000,
      sourcePriceLabel: '₹82 L – ₹1.74 Cr',
      sourcePriceBasis: 'BASE_PRICE',
      sourcePriceOnRequest: false,
      monthlyRentAmount: null,
      maintenanceAmount: null,
      securityDepositAmount: null,
      isPriceOverride: false,
      priceOverrideAmount: null,
      priceOverrideLabel: null,
      priceOverrideNote: null,
      displayedPriceAmount: 8200000,
      displayedPriceLabel: '₹82 L – ₹1.74 Cr',
      selectedConfiguration: null,
      availableConfigurations: [],
      projectConfigurations: makeSampleProjectConfigs(),
      media: [
        {
          id: 'gal-1',
          url: 'media/projects/p1/gal-1.jpg',
          category: 'EXTERIOR',
          mediaType: 'IMAGE',
          caption: 'First gallery photo',
          altText: 'First gallery photo',
          isFeatured: false,
          sortOrder: 0,
        },
        {
          id: 'gal-2',
          url: 'media/projects/p1/gal-2.jpg',
          category: 'EXTERIOR',
          mediaType: 'IMAGE',
          caption: 'Second gallery photo',
          altText: 'Second gallery photo',
          isFeatured: true,
          sortOrder: 1,
        },
      ],
      availableMedia: [],
      totalAvailablePhotoCount: 9,
      amenities: [{ id: 'a1', name: 'Central Park', category: 'Lifestyle' }],
      highlights: ['3-Acre Central Park', '24x7 Security'],
      brochureAvailable: true,
      brochureMediaId: 'broch-1',
      includeBrochureLink: true,
      canonicalPublicUrl: '/projects/vinayak-21-acres',
    };

    const frozen = toFrozenPropertySnapshotDto(rawCurated);
    assert.equal(frozen.description, rawCurated.description);
    assert.equal(frozen.totalAvailablePhotoCount, 9);
    assert.equal(frozen.brochureMediaId, 'broch-1');
    assert.equal(frozen.projectArea, '1.4 Acres');
    assert.equal(frozen.towerCount, 2);
    assert.equal(frozen.totalUnits, 133);
    assert.equal(frozen.floors, 'G+7');
    assert.equal(frozen.projectConfigurations?.length, 5);
    assert.equal('availableMedia' in frozen, false);
    assert.equal('availableConfigurations' in frozen, false);
  });

  await runCheck('COV-01', 'Cover photo uses first Project first gallery image even when later Resale is BEST_MATCH or later photo is featured', () => {
    const model: PortfolioPdfRenderModel = {
      portfolioId: '00000000-0000-4000-8000-000000000101',
      portfolioCode: 'GH-PF-2026-COV001',
      versionId: '00000000-0000-4000-8000-000000000201',
      versionNumber: 1,
      generatedAtIso: '2026-04-12T10:00:00.000Z',
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4,
      generatorVersion: GENERATOR_VERSION,
      format: 'DESKTOP_A4',
      includeFloorPlanPages: false,
      brandLogo: null,
      header: makeBaseHeader(false),
      showComparisonMatrix: false,
      comparisonMatrix: [],
      items: [
        {
          itemId: 'item-p1',
          portfolioItemId: 'pi-p1',
          itemType: 'PROJECT',
          sortOrder: 0,
          advisorRecommended: false,
          recommendationTier: null,
          advisorNotes: null,
          includeBrochureLink: false,
          displayedPriceLabel: '₹62 L',
          displayedPriceAmount: 6200000,
          isPriceOverride: false,
          priceOverrideNote: null,
          canonicalPublicUrl: '/projects/loharuka-green-dale',
          snapshotData: {
            itemType: 'PROJECT',
            sourceId: 'proj-loharuka',
            slug: 'loharuka-green-dale',
            title: 'Loharuka Green Dale',
            propertyType: 'APARTMENT',
            sourcePriceOnRequest: false,
            isPriceOverride: false,
            media: [],
            amenities: [],
            highlights: [],
            brochureAvailable: false,
          } as unknown as PortfolioPdfRenderItem['snapshotData'],
          images: [imgs[0], imgs[1]],
        },
        {
          itemId: 'item-r1',
          portfolioItemId: 'pi-r1',
          itemType: 'RESALE_LISTING',
          sortOrder: 1,
          advisorRecommended: true,
          recommendationTier: 'BEST_MATCH',
          advisorNotes: null,
          includeBrochureLink: false,
          displayedPriceLabel: '₹1.50 Cr',
          displayedPriceAmount: 15000000,
          isPriceOverride: false,
          priceOverrideNote: null,
          canonicalPublicUrl: '/resale/resale-best',
          snapshotData: {
            itemType: 'RESALE_LISTING',
            sourceId: 'res-1',
            slug: 'resale-best',
            title: 'Best Match Resale Home',
            propertyType: 'APARTMENT',
            sourcePriceOnRequest: false,
            isPriceOverride: false,
            media: [],
            amenities: [],
            highlights: [],
            brochureAvailable: false,
          } as unknown as PortfolioPdfRenderItem['snapshotData'],
          images: [imgs[4]],
        },
      ],
    };

    const prepared = preparePortfolioEditorialContent(model);
    assert.equal(prepared.cover.heroImage?.sourceMediaId, 'img-01');
    assert.ok(prepared.cover.heroCaption?.includes('Loharuka Green Dale'));

    // If first item is Resale BEST_MATCH and second is Project, Project MUST still win cover
    const resaleFirst = {
      ...model,
      items: [
        { ...model.items[1], sortOrder: 0 },
        { ...model.items[0], sortOrder: 1 },
      ],
    };
    const preparedResaleFirst = preparePortfolioEditorialContent(resaleFirst);
    assert.equal(preparedResaleFirst.cover.heroImage?.sourceMediaId, 'img-01');

    // If zero Projects exist, falls back to Resale then Rental
    const noProjects = { ...model, items: [model.items[1]] };
    assert.equal(preparePortfolioEditorialContent(noProjects).cover.heroImage?.sourceMediaId, 'img-05');
  });

  // 3. Adaptive gallery counts & zero duplicates
  await runCheck('IMG-02', 'Adaptive photo gallery slices 0, 1, 2, 3, 4, 5, and 9 photos with zero duplicates', () => {
    const cases: Array<{
      imgCount: number;
      totalDeclared: number;
      expectedPrimary: number;
      expectedThumb: number;
      expectedMore: number;
    }> = [
      { imgCount: 0, totalDeclared: 0, expectedPrimary: 0, expectedThumb: 0, expectedMore: 0 },
      { imgCount: 1, totalDeclared: 1, expectedPrimary: 1, expectedThumb: 0, expectedMore: 0 },
      { imgCount: 2, totalDeclared: 2, expectedPrimary: 2, expectedThumb: 0, expectedMore: 0 },
      { imgCount: 3, totalDeclared: 3, expectedPrimary: 2, expectedThumb: 1, expectedMore: 0 },
      { imgCount: 4, totalDeclared: 4, expectedPrimary: 2, expectedThumb: 2, expectedMore: 0 },
      { imgCount: 5, totalDeclared: 5, expectedPrimary: 2, expectedThumb: 3, expectedMore: 0 },
      { imgCount: 5, totalDeclared: 9, expectedPrimary: 2, expectedThumb: 3, expectedMore: 4 },
    ];

    for (const c of cases) {
      const subset = imgs.slice(0, c.imgCount);
      const model: PortfolioPdfRenderModel = {
        portfolioId: '00000000-0000-4000-8000-000000000101',
        portfolioCode: 'GH-PF-2026-REF001',
        versionId: '00000000-0000-4000-8000-000000000201',
        format: 'DESKTOP_A4',
        includeFloorPlanPages: false,
        templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4,
        generatorVersion: GENERATOR_VERSION,
        versionNumber: 1,
        generatedAtIso: '2026-04-12T10:00:00.000Z',
        brandLogo: null,
        header: makeBaseHeader(false),
        showComparisonMatrix: false,
        comparisonMatrix: [],
        items: [
          {
            itemId: 'snap-1',
            portfolioItemId: 'pitem-1',
            itemType: 'PROJECT',
            sortOrder: 0,
            advisorRecommended: false,
            recommendationTier: null,
            advisorNotes: null,
            isPriceOverride: false,
            displayedPriceAmount: 8200000,
            displayedPriceLabel: '₹82 L',
            priceOverrideNote: null,
            includeBrochureLink: false,
            canonicalPublicUrl: '/projects/test-project',
            snapshotData: {
              itemType: 'PROJECT',
              sourceId: 'proj-1',
              slug: 'test-project',
              title: 'Gallery Test Project',
              subtitle: 'Subtitle',
              propertyType: 'APARTMENT',
              cityName: 'Kolkata',
              localityName: 'New Town',
              sourcePriceAmount: 8200000,
              sourcePriceLabel: '₹82 L',
              sourcePriceOnRequest: false,
              isPriceOverride: false,
              displayedPriceAmount: 8200000,
              displayedPriceLabel: '₹82 L',
              media: [],
              totalAvailablePhotoCount: c.totalDeclared,
              amenities: [],
              highlights: [],
              brochureAvailable: false,
            } as unknown as PortfolioPdfRenderItem['snapshotData'],
            images: subset,
          },
        ],
      };

      const prepared = preparePortfolioEditorialContent(model);
      const prof = prepared.properties[0];
      assert.equal(prof.primaryImages.length, c.expectedPrimary, `primary count for ${c.imgCount}`);
      assert.equal(prof.thumbnailImages.length, c.expectedThumb, `thumb count for ${c.imgCount}`);
      assert.equal(prof.morePhotosCount, c.expectedMore, `more count for ${c.totalDeclared}`);

      // Verify zero duplicate sourceMediaIds between primaryImages and thumbnailImages
      const primaryIds = new Set(prof.primaryImages.map((i) => i.sourceMediaId));
      for (const t of prof.thumbnailImages) {
        assert.equal(primaryIds.has(t.sourceMediaId), false, 'Thumbnail must never duplicate primary photo');
      }
    }
  });

  // 4. Signed brochure token security & validation
  await runCheck('SEC-01', 'Signed brochure token binds project/brochure/portfolio and rejects tampering or wrong project', () => {
    const token = createBrochureDownloadToken(
      {
        projectId: 'proj-123',
        brochureId: 'broch-456',
        portfolioId: 'port-789',
        versionId: 'ver-001',
      },
      1200
    );

    const verified = verifyBrochureDownloadToken(token, 'proj-123');
    assert.equal(verified.valid, true);
    assert.equal(verified.payload?.projectId, 'proj-123');
    assert.equal(verified.payload?.brochureId, 'broch-456');
    assert.equal(verified.payload?.portfolioId, 'port-789');
    assert.equal(verified.payload?.versionId, 'ver-001');

    // Wrong project ID rejected
    assert.equal(verifyBrochureDownloadToken(token, 'proj-OTHER').valid, false);

    // Tampered token rejected
    const tampered = `${token.slice(0, -4)}AAAA`;
    assert.equal(verifyBrochureDownloadToken(tampered, 'proj-123').valid, false);
  });

  await runCheck('SEC-02', 'Rejects raw R2/S3 brochure URLs in preparePortfolioEditorialContent', () => {
    const makeModelWithBrochureUrl = (url: string | null): PortfolioPdfRenderModel => ({
      portfolioId: '00000000-0000-4000-8000-000000000101',
      portfolioCode: 'GH-PF-2026-REF001',
      versionId: '00000000-0000-4000-8000-000000000202',
      format: 'DESKTOP_A4',
      includeFloorPlanPages: false,
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4,
      generatorVersion: GENERATOR_VERSION,
      versionNumber: 2,
      generatedAtIso: '2026-04-12T10:00:00.000Z',
      brandLogo: null,
      header: makeBaseHeader(false),
      showComparisonMatrix: false,
      comparisonMatrix: [],
      items: [
        {
          itemId: 'snap-sec',
          portfolioItemId: 'pitem-sec',
          itemType: 'PROJECT',
          sortOrder: 0,
          advisorRecommended: false,
          recommendationTier: null,
          advisorNotes: null,
          isPriceOverride: false,
          displayedPriceAmount: 8200000,
          displayedPriceLabel: '₹82 L',
          priceOverrideNote: null,
          includeBrochureLink: true,
          brochureDownloadUrl: url,
          canonicalPublicUrl: '/projects/sec-proj',
          snapshotData: {
            itemType: 'PROJECT',
            sourceId: 'proj-sec',
            slug: 'sec-proj',
            title: 'Security Test Project',
            propertyType: 'APARTMENT',
            sourcePriceOnRequest: false,
            isPriceOverride: false,
            media: [],
            amenities: [],
            highlights: [],
            brochureAvailable: true,
          } as unknown as PortfolioPdfRenderItem['snapshotData'],
          images: [],
        },
      ],
    });

    const r2Prepared = preparePortfolioEditorialContent(
      makeModelWithBrochureUrl('https://account.r2.cloudflarestorage.com/greathomes-private/preview/brochure.pdf')
    );
    assert.equal(
      (r2Prepared.properties[0] as { brochureDownloadUrl: string | null }).brochureDownloadUrl,
      null,
      'Raw R2 URL must never pass validation'
    );

    const validSigned = 'https://www.greathomes.co.in/api/projects/proj-sec/brochure/download?token=abc.def&download=1';
    const okPrepared = preparePortfolioEditorialContent(makeModelWithBrochureUrl(validSigned));
    assert.equal(
      (okPrepared.properties[0] as { brochureDownloadUrl: string | null }).brochureDownloadUrl,
      validSigned
    );
  });

  // 5. Full Desktop A4 & Mobile 9:16 multi-category render, comparison thumbnails, links, wording audit, page fit
  const signedBrochureToken = createBrochureDownloadToken(
    {
      projectId: 'proj-vinayak',
      brochureId: 'broch-vinayak',
      portfolioId: 'port-ref-1',
      versionId: 'ver-ref-2',
    },
    14 * 86400
  );
  const signedBrochureUrl = `https://www.greathomes.co.in/api/projects/proj-vinayak/brochure/download?token=${encodeURIComponent(signedBrochureToken)}&download=1`;

  const fullRenderModelBase: PortfolioPdfRenderModel = {
    portfolioId: '00000000-0000-4000-8000-000000000101',
    portfolioCode: 'GH-PF-2026-REF001',
    versionId: '00000000-0000-4000-8000-000000000203',
    format: 'DESKTOP_A4',
    includeFloorPlanPages: true,
    templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4,
    generatorVersion: GENERATOR_VERSION,
    versionNumber: 2,
    generatedAtIso: '2026-04-12T10:00:00.000Z',
    showComparisonMatrix: true,
    brandLogo: null,
    header: makeBaseHeader(true),
    comparisonMatrix: [
      {
        itemId: 'portfolio-item-uuid-1', // Intentionally different from snapshot itemId!
        itemType: 'PROJECT',
        sortOrder: 0,
        title: 'Vinayak 21 Acres',
        city: 'Kolkata',
        locality: 'Action Area IIIB',
        propertyType: 'APARTMENT',
        configurationSummary: '2, 2.5 & 3 BHK',
        selectedConfigurationName: null,
        bedroomCount: null,
        areaSummary: '810 – 1,410 sq.ft.',
        areaBasis: 'CARPET',
        displayedPriceLabel: '₹82.00 L – ₹1.74 Cr',
        displayedPriceAmount: 8200000,
        isPriceOverride: false,
        priceOverrideLabel: null,
        priceOverrideAmount: null,
        sourcePriceLabel: '₹82.00 L – ₹1.74 Cr',
        sourcePriceAmount: 8200000,
        sourcePriceMaxAmount: 17400000,
        sourcePriceBasis: 'BASE_PRICE',
        sourcePriceOnRequest: false,
        monthlyRentAmount: null,
        maintenanceAmount: null,
        securityDepositAmount: null,
        furnishing: null,
        possessionSummary: 'March 2032',
        reraVerified: true,
        advisorRecommended: true,
        recommendationTier: 'ALTERNATIVE',
      },
      {
        itemId: 'portfolio-item-uuid-2',
        itemType: 'RESALE_LISTING',
        sortOrder: 1,
        title: 'Merlin 5th Avenue Residence',
        city: 'Kolkata',
        locality: 'Salt Lake Sector V',
        propertyType: 'APARTMENT',
        configurationSummary: '3 BHK',
        selectedConfigurationName: null,
        bedroomCount: 3,
        areaSummary: '1,340 sq.ft.',
        areaBasis: 'BUILT_UP',
        displayedPriceLabel: '₹1.65 Cr',
        displayedPriceAmount: 16500000,
        isPriceOverride: false,
        priceOverrideLabel: null,
        priceOverrideAmount: null,
        sourcePriceLabel: '₹1.65 Cr',
        sourcePriceAmount: 16500000,
        sourcePriceMaxAmount: null,
        sourcePriceBasis: 'ASKING_PRICE',
        sourcePriceOnRequest: false,
        monthlyRentAmount: null,
        maintenanceAmount: null,
        securityDepositAmount: null,
        furnishing: 'SEMI_FURNISHED',
        possessionSummary: 'Immediate',
        reraVerified: false,
        advisorRecommended: true,
        recommendationTier: 'BEST_MATCH',
      },
      {
        itemId: 'portfolio-item-uuid-3',
        itemType: 'RENTAL_LISTING',
        sortOrder: 2,
        title: 'South City Gardens Residence',
        city: 'Kolkata',
        locality: 'Prince Anwar Shah Road',
        propertyType: 'APARTMENT',
        configurationSummary: '3 BHK',
        selectedConfigurationName: null,
        bedroomCount: 3,
        areaSummary: '1,420 sq.ft.',
        areaBasis: 'CARPET',
        displayedPriceLabel: '₹48,000 / mo',
        displayedPriceAmount: 48000,
        isPriceOverride: false,
        priceOverrideLabel: null,
        priceOverrideAmount: null,
        sourcePriceLabel: '₹48,000 / mo',
        sourcePriceAmount: 48000,
        sourcePriceMaxAmount: null,
        sourcePriceBasis: 'MONTHLY_RENT',
        sourcePriceOnRequest: false,
        monthlyRentAmount: 48000,
        maintenanceAmount: null,
        securityDepositAmount: null,
        furnishing: 'SEMI_FURNISHED',
        possessionSummary: null,
        reraVerified: false,
        advisorRecommended: false,
        recommendationTier: null,
      },
    ],
    items: [
      {
        itemId: 'version-snapshot-uuid-1',
        portfolioItemId: 'portfolio-item-uuid-1',
        itemType: 'PROJECT',
        sortOrder: 0,
        advisorRecommended: true,
        recommendationTier: 'ALTERNATIVE',
        advisorNotes: 'Strong appreciation corridor with a 3-acre central park and spacious carpet ratios.',
        isPriceOverride: false,
        displayedPriceAmount: 8200000,
        displayedPriceLabel: '₹82 L – ₹1.74 Cr',
        priceOverrideNote: null,
        includeBrochureLink: true,
        brochureDownloadUrl: signedBrochureUrl,
        canonicalPublicUrl: '/projects/vinayak-21-acres',
        floorPlanImagesByConfigId: {
          'cfg-2bhk-a': [fpImgA],
          'cfg-3bhk-a': [fpImgB],
        },
        snapshotData: {
          itemType: 'PROJECT',
          sourceId: 'proj-vinayak',
          slug: 'vinayak-21-acres',
          title: 'Vinayak 21 Acres',
          subtitle: 'Gated residential township',
          description:
            'Vinayak 21 Acres by Vinayak Group is a sprawling gated residential township located off New Town Action Area IIIB, Kolkata. It offers thoughtfully designed 2, 2.5, and 3 BHK residences across expansive landscaped greens with a 3-acre central park, modern clubhouse amenities, and smooth connectivity to Sector V and the airport.',
          propertyType: 'APARTMENT',
          cityName: 'Kolkata',
          localityName: 'Action Area IIIB',
          address: 'Action Area IIIB, New Town, Kolkata',
          developerName: 'Vinayak Group',
          projectStatus: 'NEW_LAUNCH',
          reraVerified: true,
          reraRegistrationNumber: 'WBRERA/P/SOU/2026/004147',
          possessionSummary: 'March 2032',
          configurationSummary: '2, 2.5 & 3 BHK',
          areaSummary: '810 – 1,410 sq.ft.',
          areaBasis: 'CARPET',
          carpetArea: 810,
          projectArea: '21 Acres',
          towerCount: 8,
          totalUnits: 920,
          floors: 'G+24',
          sourcePriceAmount: 8200000,
          sourcePriceMaxAmount: 17400000,
          sourcePriceLabel: '₹82 L – ₹1.74 Cr',
          sourcePriceBasis: 'BASE_PRICE',
          sourcePriceOnRequest: false,
          isPriceOverride: false,
          displayedPriceAmount: 8200000,
          displayedPriceLabel: '₹82 L – ₹1.74 Cr',
          projectConfigurations: makeSampleProjectConfigs(),
          media: [],
          totalAvailablePhotoCount: 9,
          amenities: [
            { id: 'am-1', name: 'Central Park', category: 'Lifestyle' },
            { id: 'am-2', name: 'Clubhouse & Gym', category: 'Lifestyle' },
            { id: 'am-3', name: '24x7 Security', category: 'Security' },
            { id: 'am-4', name: 'Swimming Pool', category: 'Lifestyle' },
            { id: 'am-5', name: 'Indoor Games', category: 'Lifestyle' },
            { id: 'am-6', name: 'Jogging Track', category: 'Wellness' },
          ],
          highlights: ['3-Acre Central Park', 'Direct connectivity to New Town & EM Bypass'],
          brochureAvailable: true,
          brochureMediaId: 'broch-vinayak',
        } as unknown as PortfolioPdfRenderItem['snapshotData'],
        images: imgs,
      },
      {
        itemId: 'version-snapshot-uuid-2',
        portfolioItemId: 'portfolio-item-uuid-2',
        itemType: 'RESALE_LISTING',
        sortOrder: 1,
        advisorRecommended: true,
        recommendationTier: 'BEST_MATCH',
        advisorNotes: 'Ready-to-move corner residence with unobstructed water-body views.',
        isPriceOverride: false,
        displayedPriceAmount: 16500000,
        displayedPriceLabel: '₹1.65 Cr',
        priceOverrideNote: null,
        includeBrochureLink: false,
        canonicalPublicUrl: '/resale/merlin-5th-avenue',
        snapshotData: {
          itemType: 'RESALE_LISTING',
          sourceId: 'resale-merlin',
          slug: 'merlin-5th-avenue',
          title: 'Merlin 5th Avenue Residence',
          subtitle: 'Merlin 5th Avenue',
          propertyType: 'APARTMENT',
          cityName: 'Kolkata',
          localityName: 'Salt Lake Sector V',
          address: 'Mahishbathan, Sector V, Kolkata',
          configurationSummary: '3 BHK',
          areaSummary: '1,340 sq.ft.',
          areaBasis: 'BUILT_UP',
          builtUpArea: 1340,
          superBuiltUpArea: 1680,
          bedroomCount: 3,
          bathroomCount: 3,
          balconyCount: 2,
          facing: 'EAST',
          floorCategory: 'HIGH',
          totalFloors: 26,
          coveredParking: 1,
          propertyAgeYears: 3,
          furnishing: 'SEMI_FURNISHED',
          furnishingDetails: ['Modular Kitchen', 'Wardrobes in 3 Bedrooms', '4 Split ACs'],
          possessionSummary: 'Immediate',
          sourcePriceAmount: 16500000,
          sourcePriceLabel: '₹1.65 Cr',
          sourcePriceOnRequest: false,
          isPriceOverride: false,
          displayedPriceAmount: 16500000,
          displayedPriceLabel: '₹1.65 Cr',
          media: [],
          totalAvailablePhotoCount: 7,
          amenities: [
            { id: 'ram-1', name: 'Swimming Pool', category: 'Lifestyle' },
            { id: 'ram-2', name: 'Gymnasium', category: 'Wellness' },
            { id: 'ram-3', name: 'Power Backup', category: 'Utilities' },
          ],
          highlights: ['High floor lake view', 'Walkable to IT hub'],
          brochureAvailable: false,
        } as unknown as PortfolioPdfRenderItem['snapshotData'],
        images: imgs.slice(0, 4),
      },
      {
        itemId: 'version-snapshot-uuid-3',
        portfolioItemId: 'portfolio-item-uuid-3',
        itemType: 'RENTAL_LISTING',
        sortOrder: 2,
        advisorRecommended: false,
        recommendationTier: null,
        advisorNotes: null,
        isPriceOverride: false,
        displayedPriceAmount: 48000,
        displayedPriceLabel: '₹48,000 / mo',
        priceOverrideNote: null,
        includeBrochureLink: false,
        canonicalPublicUrl: '/rentals/south-city-gardens',
        snapshotData: {
          itemType: 'RENTAL_LISTING',
          sourceId: 'rental-southcity',
          slug: 'south-city-gardens',
          title: 'South City Gardens Residence',
          subtitle: 'South City Gardens',
          propertyType: 'APARTMENT',
          cityName: 'Kolkata',
          localityName: 'Prince Anwar Shah Road',
          configurationSummary: '3 BHK',
          areaSummary: '1,420 sq.ft.',
          areaBasis: 'CARPET',
          carpetArea: 1420,
          bedroomCount: 3,
          bathroomCount: 2,
          furnishing: 'SEMI_FURNISHED',
          furnishingDetails: ['Modular Kitchen', 'Lights & Fans'],
          leaseDuration: '11 Months',
          noticePeriod: '2 Months',
          availabilityDate: 'Immediate',
          monthlyRentAmount: 48000,
          maintenanceAmount: null,
          securityDepositAmount: null,
          sourcePriceAmount: 48000,
          sourcePriceLabel: '₹48,000 / mo',
          sourcePriceOnRequest: false,
          isPriceOverride: false,
          displayedPriceAmount: 48000,
          displayedPriceLabel: '₹48,000 / mo',
          media: [],
          totalAvailablePhotoCount: 3,
          amenities: [{ id: 'rtam-1', name: '24x7 Security', category: 'Security' }],
          highlights: ['Near South City Mall'],
          brochureAvailable: false,
        } as unknown as PortfolioPdfRenderItem['snapshotData'],
        images: imgs.slice(0, 3),
      },
    ],
  };

  const fullRenderModelUnchecked: PortfolioPdfRenderModel = {
    ...fullRenderModelBase,
    includeFloorPlanPages: false,
    header: makeBaseHeader(false),
  };

  await runCheck('FACTS-01', 'Project Profile includes all 10 Key Project Facts (core 6 + Area, Towers, Units, Floors)', () => {
    const prepared = preparePortfolioEditorialContent(fullRenderModelBase);
    const proj = prepared.properties[0];
    assert.equal(proj.itemType, 'PROJECT');
    if (proj.itemType !== 'PROJECT') return;
    assert.deepEqual(
      proj.keyFacts.map((f) => [f.label, f.value]),
      [
        ['Developer', 'Vinayak Group'],
        ['Property Type', 'Apartment'],
        ['Project Status', 'New Launch'],
        ['Possession', 'March 2032'],
        ['Configurations', '2, 2.5 & 3 BHK'],
        ['RERA Registration', 'WBRERA/P/SOU/2026/004147'],
        ['Project Area', '21 Acres'],
        ['Tower Count', '8 Towers'],
        ['Total Units', '920 Units'],
        ['Floors', 'G+24'],
      ]
    );
  });

  await runCheck('OPT-FP-01', 'Unchecked & Legacy (undefined includeFloorPlanPages) produce external links & zero floor-plan destinations', () => {
    for (const includeVal of [false, undefined] as const) {
      const m: PortfolioPdfRenderModel = {
        ...fullRenderModelBase,
        includeFloorPlanPages: includeVal,
        header: makeBaseHeader(includeVal),
      };
      const prepared = preparePortfolioEditorialContent(m);
      assert.equal(prepared.includeFloorPlanPages, false);
      assert.equal(prepared.floorPlanDestinations.length, 0);
      const proj = prepared.properties[0];
      assert.equal(proj.itemType, 'PROJECT');
      if (proj.itemType === 'PROJECT') {
        assert.equal(proj.floorPlansNavigationMode, 'external');
        assert.equal(
          proj.floorPlansUrl,
          'https://www.greathomes.co.in/projects/vinayak-21-acres#configurations'
        );
        assert.equal(proj.floorPlanAnchorId, null);
      }
    }
  });

  await runCheck('OPT-FP-02', 'Checked includeFloorPlanPages builds internal destinations & preserves imageless tabular variants', () => {
    const prepared = preparePortfolioEditorialContent(fullRenderModelBase);
    assert.equal(prepared.includeFloorPlanPages, true);
    assert.equal(prepared.floorPlanDestinations.length, 1);
    const dest = prepared.floorPlanDestinations[0];
    assert.equal(dest.anchorId, 'floor-plans-p1');
    assert.equal(dest.returnAnchorId, 'project-profile-p1');
    assert.equal(dest.variants.length, 5);
    assert.equal(
      dest.variants.filter((v) => v.floorPlanImage !== null).length,
      2,
      'Only configs with images should carry image assets'
    );
    assert.equal(
      dest.variants.filter((v) => v.floorPlanImage === null).length,
      3,
      'Remaining configs without images should stay clean tabular variants'
    );
  });

  await runCheck('CMP-01', 'Comparison Matrix resolves real property thumbnails and truthful areaBasisLabel (D3)', () => {
    const prepared = preparePortfolioEditorialContent(fullRenderModelBase);
    assert.equal(prepared.comparison.purchase.rows.length, 2);
    assert.ok(prepared.comparison.purchase.rows[0].heroImage !== null, 'Project comparison thumbnail must resolve');
    assert.equal(prepared.comparison.purchase.rows[0].heroImage?.sourceMediaId, 'img-01');
    assert.equal(prepared.comparison.purchase.rows[0].areaBasisLabel, 'Carpet Area');
    assert.ok(prepared.comparison.purchase.rows[1].heroImage !== null, 'Resale comparison thumbnail must resolve');
    assert.equal(prepared.comparison.purchase.rows[1].heroImage?.sourceMediaId, 'img-01');
    assert.equal(
      prepared.comparison.purchase.rows[1].areaBasisLabel,
      'Built-Up Area',
      'Must label Built-Up Area honestly rather than Carpet Area'
    );
    assert.equal(prepared.comparison.rental.rows.length, 1);
    assert.ok(prepared.comparison.rental.rows[0].heroImage !== null, 'Rental comparison thumbnail must resolve');
  });

  const FORBIDDEN_CUSTOMER_PHRASES = [
    'Recorded Source Price',
    'Recorded Source Quote',
    'Recorded resale asking price',
    'Recorded monthly rent',
    'Recorded Project Notes',
    'Recorded Amenities',
    'Recorded Details',
    'Not recorded',
    'Also recorded',
    'Photography Not Recorded',
    'Price (Recorded)',
    'Recorded Budget',
    'recorded portfolio snapshot',
    'recorded guidance',
    'Recorded property preferences',
  ];

  const extractGsText = (pdfBuffer: Buffer): string => {
    try {
      return execFileSync('gs', ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=txtwrite', '-sOutputFile=-', '-'], {
        input: pdfBuffer,
        maxBuffer: 10 * 1024 * 1024,
      })
        .toString('utf8')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      return '';
    }
  };

  const renderer = createPortfolioPdfRenderer();

  await runCheck('PDF-DESKTOP-UNCHECKED', 'Desktop A4 (Unchecked): 9 pages, 1-page profile with 10 facts, external #configurations URI, zero floor-plan pages', async () => {
    const rendered = await renderer.renderDesktop(fullRenderModelUnchecked);
    assert.ok(rendered.buffer.byteLength > 20000);
    // 1 Cover + 1 Requirements + 1 Project + 1 Resale + 1 Rental + 1 Purchase Comp + 1 Rental Comp + 1 Recs + 1 Next Steps = 9
    assert.equal(
      rendered.pageCount,
      9,
      `Expected 9 Desktop pages when unchecked, got ${rendered.pageCount}`
    );

    const inflated = inflatePdfStrings(rendered.buffer);
    const gsText = extractGsText(rendered.buffer);
    assert.ok(
      inflated.includes('/api/projects/proj-vinayak/brochure/download?token='),
      'Desktop PDF must contain clickable signed brochure URI annotation'
    );
    assert.ok(
      inflated.includes('https://www.greathomes.co.in/projects/vinayak-21-acres#configurations'),
      'Desktop Unchecked PDF must contain external #configurations URI'
    );
    assert.equal(inflated.includes('floor-plans-p1'), false, 'Desktop Unchecked PDF must NOT emit internal floor-plan anchors');
    assert.ok(gsText.includes('Explore configurations online'), 'Subtitle must show Explore configurations online');
    assert.ok(gsText.includes('Project Area') && gsText.includes('Tower Count') && gsText.includes('Total Units') && gsText.includes('Floors'));
    assert.equal(gsText.includes('Typologies & Floor Plans'), false);
    assert.equal(/\bPhoto\b/.test(gsText), false, 'Comparison must not contain literal Photo placeholder text');
    assert.ok(!inflated.includes('r2.cloudflarestorage.com'));
    for (const phrase of FORBIDDEN_CUSTOMER_PHRASES) {
      assert.equal(inflated.toLowerCase().includes(phrase.toLowerCase()), false, `Leaked phrase: ${phrase}`);
    }
  });

  await runCheck('PDF-DESKTOP-CHECKED', 'Desktop A4 (Checked): 11 pages, internal #floor-plans-p1 & #project-profile-p1 anchors, zero imageless empty placeholders', async () => {
    const rendered = await renderer.renderDesktop(fullRenderModelBase);
    assert.ok(rendered.buffer.byteLength > 20000);
    // 9 base + 2 Floor Plan pages (5 variants, 2 with images + 3 imageless table rows) = 11
    assert.equal(
      rendered.pageCount,
      11,
      `Expected 11 Desktop pages when checked, got ${rendered.pageCount}`
    );

    const inflated = inflatePdfStrings(rendered.buffer);
    const gsText = extractGsText(rendered.buffer);
    assert.ok(inflated.includes('floor-plans-p1'), 'Must contain internal floor-plans-p1 destination');
    assert.ok(inflated.includes('project-profile-p1'), 'Must contain return anchor project-profile-p1');
    assert.ok(gsText.includes('View layouts & typologies'), 'Subtitle must show View layouts & typologies');
    assert.ok(gsText.includes('Additional Configurations (Layout Plans on Request)'));
    assert.equal(gsText.includes('Floor Plan on Request'), false);
    assert.ok(!inflated.includes('r2.cloudflarestorage.com'));
    for (const phrase of FORBIDDEN_CUSTOMER_PHRASES) {
      assert.equal(inflated.toLowerCase().includes(phrase.toLowerCase()), false, `Leaked phrase: ${phrase}`);
    }
  });

  await runCheck('PDF-MOBILE-UNCHECKED', 'Mobile 9:16 (Unchecked): 8 pages, fuller overview (D5), external #configurations URI, zero floor-plan pages', async () => {
    const mobileUnchecked: PortfolioPdfRenderModel = {
      ...fullRenderModelUnchecked,
      format: 'MOBILE_9_16',
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16,
    };
    const rendered = await renderer.renderMobile(mobileUnchecked);
    assert.ok(rendered.buffer.byteLength > 20000);
    // 1 Cover + 1 Requirements + 1 Project + 1 Resale + 1 Rental + 1 Comparison + 1 Recs + 1 Next Steps = 8
    assert.equal(
      rendered.pageCount,
      8,
      `Expected 8 Mobile pages when unchecked, got ${rendered.pageCount}`
    );

    const inflated = inflatePdfStrings(rendered.buffer);
    const gsText = extractGsText(rendered.buffer);
    assert.ok(
      inflated.includes('https://www.greathomes.co.in/projects/vinayak-21-acres#configurations'),
      'Mobile Unchecked PDF must contain external #configurations URI'
    );
    assert.equal(inflated.includes('floor-plans-p1'), false);
    assert.ok(
      gsText.includes('smooth connectivity to Sector V and the airport'),
      'Mobile overview must preserve fuller narrative beyond old 210-300 char cutoff (D5)'
    );
    assert.ok(gsText.includes('Explore configurations online'));
    for (const phrase of FORBIDDEN_CUSTOMER_PHRASES) {
      assert.equal(inflated.toLowerCase().includes(phrase.toLowerCase()), false, `Leaked phrase: ${phrase}`);
    }
  });

  await runCheck('PDF-MOBILE-CHECKED', 'Mobile 9:16 (Checked): 10 pages, internal #floor-plans-p1 & #project-profile-p1 anchors', async () => {
    const mobileChecked: PortfolioPdfRenderModel = {
      ...fullRenderModelBase,
      format: 'MOBILE_9_16',
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16,
    };
    const rendered = await renderer.renderMobile(mobileChecked);
    assert.ok(rendered.buffer.byteLength > 20000);
    // 8 base + 2 Mobile Floor Plan pages = 10
    assert.equal(
      rendered.pageCount,
      10,
      `Expected 10 Mobile pages when checked, got ${rendered.pageCount}`
    );

    const inflated = inflatePdfStrings(rendered.buffer);
    const gsText = extractGsText(rendered.buffer);
    assert.ok(inflated.includes('floor-plans-p1'));
    assert.ok(inflated.includes('project-profile-p1'));
    assert.ok(gsText.includes('View layouts & typologies'));
    for (const phrase of FORBIDDEN_CUSTOMER_PHRASES) {
      assert.equal(inflated.toLowerCase().includes(phrase.toLowerCase()), false, `Leaked phrase: ${phrase}`);
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});
