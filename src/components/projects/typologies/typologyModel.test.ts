import React from 'react';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as unknown as { React: typeof React }).React = React;

import type {
  PublicProjectConfigurationDto,
  PublicProjectMediaDto,
} from '@/src/domain/projects/dto/projectDto';
import {
  deriveBasisSafeAreaRanges,
  deriveCategoryPriceSummary,
  deriveTypologyCategorySummaries,
  extractDynamicTypologyFilters,
  formatConfigurationDisplayTitle,
  formatConfigurationVariantLabel,
  formatNewBookingConfigurationSummary,
  formatSqftRange,
  formatSqmFromSqft,
  formatTypologyCategoryLabel,
  formatViewerChipLabel,
  formatViewerHeaderTitle,
  getConfigurationAvailabilityBadge,
  mapDtoToConfigurationViewModel,
  mergeConfigurationAvailabilityOverrides,
  prepareProjectConfigurations,
  sortLayoutsWithinCategory,
} from './typologyModel';
import { ProjectTypologiesSection } from './ProjectTypologiesSection';
import { ProjectConfigurationCarousel } from './ProjectConfigurationCarousel';
import { ProjectFloorPlanViewer } from '../ProjectFloorPlanViewer';
import { NewBookingSection } from '../NewBookingSection';
import { EnquiryProvider } from '@/src/components/enquiry/EnquiryContext';
import {
  buildLockedProjectTitle,
  formatVerifiedConfigurationSummary,
} from '@/src/domain/seo/metadataBuilder';

function makeConfig(
  overrides: Partial<PublicProjectConfigurationDto> & { id: string; name: string }
): PublicProjectConfigurationDto {
  return {
    bedroomCount: 3,
    carpetArea: null,
    builtUpArea: null,
    superBuiltUpArea: null,
    price: 0,
    priceOnRequest: false,
    priceBasis: 'SUPER_BUILT_UP_AREA',
    effectivePricePerSqft: null,
    floorPlanMediaId: null,
    floorPlans: [],
    availability: 'AVAILABLE',
    ...overrides,
  };
}

function makeFloorPlanMedia(
  id: string,
  configurationId: string,
  url = 'https://cdn.example.com/floor-plan.webp'
): PublicProjectMediaDto {
  return {
    id,
    mediaId: id,
    url,
    mediaType: 'IMAGE',
    category: 'FLOOR_PLANS',
    configurationId,
    caption: `Floor plan ${id}`,
    isFeatured: false,
    sortOrder: 0,
  };
}

function runTests() {
  console.log('=== TYPOLOGY MODEL & CONFIGURATIONS UX UNIT TESTS ===');

  // 1. Multi-layout 3 BHK grouping, area-ascending sorting, and dynamic min/max ranges
  const multi3BhkDtos: PublicProjectConfigurationDto[] = [
    makeConfig({
      id: 'cfg-3d',
      name: '3 BHK Layout D',
      bedroomCount: 3,
      superBuiltUpArea: 1525,
      carpetArea: 1120,
      price: 10300000,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      availability: 'LIMITED',
      floorPlans: [makeFloorPlanMedia('fp-3d', 'cfg-3d')],
    }),
    makeConfig({
      id: 'cfg-3a',
      name: '3 BHK Layout A',
      bedroomCount: 3,
      superBuiltUpArea: 1120,
      carpetArea: 830,
      price: 8941000,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      availability: 'AVAILABLE',
      floorPlans: [makeFloorPlanMedia('fp-3a', 'cfg-3a')],
    }),
    makeConfig({
      id: 'cfg-3c',
      name: '3 BHK Layout C',
      bedroomCount: 3,
      superBuiltUpArea: 1410,
      carpetArea: 1035,
      price: 9850000,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      availability: 'AVAILABLE',
      floorPlans: [
        makeFloorPlanMedia('fp-3c-1', 'cfg-3c'),
        makeFloorPlanMedia('fp-3c-2', 'cfg-3c'),
      ],
    }),
    makeConfig({
      id: 'cfg-3b',
      name: '3 BHK Layout B',
      bedroomCount: 3,
      superBuiltUpArea: 1260,
      carpetArea: 920,
      price: 9300000,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      availability: 'SOLD_OUT',
    }),
    makeConfig({
      id: 'cfg-2a',
      name: '2 BHK Smart',
      bedroomCount: 2,
      builtUpArea: 676,
      price: 7100000,
      priceBasis: 'BUILT_UP_AREA',
      availability: 'AVAILABLE',
    }),
    makeConfig({
      id: 'cfg-2b',
      name: '2 BHK Comfort',
      bedroomCount: 2,
      builtUpArea: 788,
      price: 8043000,
      priceBasis: 'BUILT_UP_AREA',
      availability: 'AVAILABLE',
    }),
  ];

  const prepared = prepareProjectConfigurations(multi3BhkDtos, [], 'proj-1', false);
  const summaries = deriveTypologyCategorySummaries(prepared, {
    propertyType: 'APARTMENT',
    projectPriceOnRequest: false,
  });

  assert.equal(summaries.length, 2, 'Should derive exactly 2 BHK summary categories');
  assert.equal(summaries[0].key, '2 BHK Apartment');
  assert.equal(summaries[0].shortLabel, '2 BHK');
  assert.equal(summaries[0].label, '2 BHK Apartment');
  assert.equal(summaries[0].layoutCount, 2);
  assert.equal(summaries[0].areaBasisRanges.length, 1);
  assert.equal(summaries[0].areaBasisRanges[0].label, 'Built-up Area');
  assert.equal(summaries[0].areaBasisRanges[0].display, '676 – 788 sq.ft.');
  assert.equal(summaries[0].minPrice, 7100000);
  assert.equal(summaries[0].maxPrice, 8043000);
  assert.equal(summaries[0].isPriceOnRequest, false);

  const summary3 = summaries[1];
  assert.equal(summary3.key, '3 BHK Apartment');
  assert.equal(summary3.shortLabel, '3 BHK');
  assert.equal(summary3.label, '3 BHK Apartment');
  assert.equal(summary3.layoutCount, 4);
  assert.equal(summary3.totalFloorPlansCount, 4);
  assert.equal(summary3.areaBasisRanges.length, 1);
  assert.equal(summary3.areaBasisRanges[0].basis, 'SUPER_BUILT_UP_AREA');
  assert.equal(summary3.areaBasisRanges[0].min, 1120);
  assert.equal(summary3.areaBasisRanges[0].max, 1525);
  assert.equal(summary3.areaBasisRanges[0].display, '1,120 – 1,525 sq.ft.');
  assert.equal(summary3.minPrice, 8941000);
  assert.equal(summary3.maxPrice, 10300000);
  assert.deepEqual(
    summary3.layouts.map((l) => l.primaryAreaValue),
    [1120, 1260, 1410, 1525],
    'Layouts inside category must be sorted ascending by primary area'
  );
  console.log('✔ 1. Multi-layout grouping, min/max derivation & area-ascending sorting verified');

  // 2. Single-value formatting (no redundant min == max range)
  assert.equal(formatSqftRange(1120, 1120), '1,120 sq.ft.');
  assert.equal(formatSqftRange(876, 1525), '876 – 1,525 sq.ft.');
  assert.equal(formatSqmFromSqft(1120), '104.05 sq.m.');
  assert.equal(formatSqmFromSqft(0), null);
  assert.equal(formatSqmFromSqft(null), null);

  const singleLayoutSummary = deriveTypologyCategorySummaries(
    prepareProjectConfigurations([multi3BhkDtos[4]], [], 'proj-1', false),
    { propertyType: 'APARTMENT' }
  );
  assert.equal(singleLayoutSummary[0].areaBasisRanges[0].display, '676 sq.ft.');
  assert.equal(
    singleLayoutSummary[0].priceRangeDisplay.includes('–'),
    false,
    'Single layout price must not render a duplicated range'
  );
  console.log('✔ 2. Single-value range formatting & sq.m. conversion verified');

  // 3. Strict non-mixing of area bases
  const mixedBasisVms = prepareProjectConfigurations(
    [
      makeConfig({
        id: 'mix-carpet',
        name: '3 BHK Carpet Layout',
        bedroomCount: 3,
        carpetArea: 950,
        price: 8500000,
        priceBasis: 'CARPET_AREA',
      }),
      makeConfig({
        id: 'mix-sbu',
        name: '3 BHK SBU Layout',
        bedroomCount: 3,
        superBuiltUpArea: 1450,
        price: 11200000,
        priceBasis: 'SUPER_BUILT_UP_AREA',
      }),
    ],
    [],
    'proj-mix',
    false
  );
  const mixedAreaRes = deriveBasisSafeAreaRanges(mixedBasisVms);
  assert.equal(mixedAreaRes.hasMixedAreaBases, true, 'Mixed area bases must be flagged');
  assert.equal(
    mixedAreaRes.areaBasisRanges.length,
    2,
    'Carpet Area and Super Built-up Area must NEVER be merged into one range'
  );
  assert.equal(mixedAreaRes.areaBasisRanges[0].basis, 'SUPER_BUILT_UP_AREA');
  assert.equal(mixedAreaRes.areaBasisRanges[0].display, '1,450 sq.ft.');
  assert.equal(mixedAreaRes.areaBasisRanges[1].basis, 'CARPET_AREA');
  assert.equal(mixedAreaRes.areaBasisRanges[1].display, '950 sq.ft.');
  console.log('✔ 3. Strict non-mixing of Carpet / Built-up / Super Built-up area bases verified');

  // 4. Price on Request, zero/invalid price exclusion & project-level PoR enforcement
  const SECRET_INTERNAL_PRICE = 106997760;
  const mixedPriceVms = prepareProjectConfigurations(
    [
      makeConfig({
        id: 'p-valid-1',
        name: '3 BHK Priced 1',
        superBuiltUpArea: 1200,
        price: 9000000,
        priceOnRequest: false,
      }),
      makeConfig({
        id: 'p-por',
        name: '3 BHK PoR',
        superBuiltUpArea: 1350,
        price: SECRET_INTERNAL_PRICE,
        priceOnRequest: true,
      }),
      makeConfig({
        id: 'p-zero',
        name: '3 BHK Zero Price',
        superBuiltUpArea: 1400,
        price: 0,
        priceOnRequest: false,
      }),
      makeConfig({
        id: 'p-nan',
        name: '3 BHK NaN Price',
        superBuiltUpArea: 1450,
        price: Number.NaN,
        priceOnRequest: false,
      }),
    ],
    [],
    'proj-price',
    false
  );

  const mixedPriceSummary = deriveCategoryPriceSummary(mixedPriceVms, false);
  assert.equal(mixedPriceSummary.isPriceOnRequest, false);
  assert.equal(mixedPriceSummary.hasMixedPriceOnRequest, true);
  assert.equal(mixedPriceSummary.pricedLayoutCount, 1);
  assert.equal(mixedPriceSummary.porLayoutCount, 3);
  assert.equal(mixedPriceSummary.minPrice, 9000000);
  assert.equal(mixedPriceSummary.maxPrice, 9000000);
  assert.equal(
    JSON.stringify(mixedPriceVms).includes(String(SECRET_INTERNAL_PRICE)),
    false,
    'Internal price on a PoR configuration must never leak into view models'
  );

  // Project-level Price on Request overrides everything
  const projectPorVms = prepareProjectConfigurations(multi3BhkDtos, [], 'proj-por', true);
  const projectPorSummaries = deriveTypologyCategorySummaries(projectPorVms, {
    propertyType: 'APARTMENT',
    projectPriceOnRequest: true,
  });
  for (const vm of projectPorVms) {
    assert.equal(vm.priceOnRequest, true);
    assert.equal(vm.startingPrice, 0);
    assert.equal(vm.compactPriceFormatted, 'Price on Request');
    assert.equal(vm.rateDisplay, null);
  }
  for (const s of projectPorSummaries) {
    assert.equal(s.isPriceOnRequest, true);
    assert.equal(s.minPrice, null);
    assert.equal(s.maxPrice, null);
    assert.equal(s.priceRangeDisplay, 'Price on Request');
  }
  console.log('✔ 4. Price on Request, zero/NaN exclusion & zero internal-price leakage verified');

  // 5. Property type labels, canonical availability & override guard
  assert.equal(formatTypologyCategoryLabel('2 BHK', 'APARTMENT'), '2 BHK Apartment');
  assert.equal(formatTypologyCategoryLabel('4 BHK', 'VILLA'), '4 BHK Villa');
  assert.equal(formatTypologyCategoryLabel('Studio', 'APARTMENT'), 'Studio');
  assert.equal(formatTypologyCategoryLabel('Penthouse', 'APARTMENT'), 'Penthouse');

  const unreviewedVm = mapDtoToConfigurationViewModel(
    { ...multi3BhkDtos[0], availability: undefined },
    [],
    'proj-1'
  );
  assert.equal(unreviewedVm.availability, 'NOT_AVAILABLE', 'Missing availability must fail closed');
  assert.equal(getConfigurationAvailabilityBadge('LIMITED')?.label, 'Limited Units');
  assert.equal(getConfigurationAvailabilityBadge('SOLD_OUT')?.label, 'Sold Out');
  assert.equal(getConfigurationAvailabilityBadge('INVALID_STATUS'), null);

  const merged = mergeConfigurationAvailabilityOverrides(
    [multi3BhkDtos[0]],
    [
      { id: 'fallback_1', configurationId: 'cfg-3d', availabilityStatus: 'AVAILABLE' },
      { id: 'real_1', configurationId: 'cfg-3d', availabilityStatus: 'ON_REQUEST' },
    ]
  );
  assert.equal(merged[0].availability, 'ON_REQUEST');

  const filters = extractDynamicTypologyFilters(prepared, 'APARTMENT');
  assert.deepEqual(
    filters.map((f) => f.key),
    ['ALL', '2 BHK Apartment', '3 BHK Apartment']
  );
  assert.deepEqual(
    filters.map((f) => f.label),
    ['All', '2 BHK Apartment', '3 BHK Apartment']
  );

  // Sorting places priced layouts before PoR when areas match
  const sortedTie = sortLayoutsWithinCategory([
    mapDtoToConfigurationViewModel(
      makeConfig({ id: 't1', name: 'A PoR', superBuiltUpArea: 1200, price: 0, priceOnRequest: true })
    ),
    mapDtoToConfigurationViewModel(
      makeConfig({ id: 't2', name: 'B Priced', superBuiltUpArea: 1200, price: 9500000 })
    ),
  ]);
  assert.equal(sortedTie[0].id, 't2');
  console.log('✔ 5. Labels, canonical availability, overrides & tie-break sorting verified');

  // 6. SSR markup checks for ProjectTypologiesSection
  const renderSection = (props: React.ComponentProps<typeof ProjectTypologiesSection>) =>
    renderToStaticMarkup(
      React.createElement(
        EnquiryProvider,
        null,
        React.createElement(ProjectTypologiesSection, props)
      )
    );

  const htmlNormal = renderSection({
    projectName: 'Skyline Residency',
    propertyType: 'APARTMENT',
    projectPriceOnRequest: false,
    configurations: multi3BhkDtos,
    mediaList: [],
  });
  assert.ok(htmlNormal.includes('Configurations Summary'), 'Must render Part A heading');
  assert.ok(htmlNormal.includes('Floor Plans &amp; Pricing'), 'Must render Part B heading');
  assert.ok(htmlNormal.includes('2 BHK Apartment'), 'Must render 2 BHK summary card');
  assert.ok(htmlNormal.includes('3 BHK Apartment'), 'Must render 3 BHK summary card');
  assert.ok(htmlNormal.includes('676 – 788 sq.ft.'), 'Must render basis-safe 2 BHK area range');
  assert.ok(htmlNormal.includes('1,120 – 1,525 sq.ft.'), 'Must render basis-safe 3 BHK area range');
  assert.ok(
    htmlNormal.includes('grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]') &&
      htmlNormal.includes('sm:block sm:space-y-3 sm:pt-3'),
    'Must render compact 2-column mobile summary layout while preserving sm+ desktop vertical stack'
  );
  assert.ok(
    htmlNormal.includes('hidden sm:flex w-9 h-9') && htmlNormal.includes('sm:hidden text-xs'),
    'Must hide oversized icon box on mobile and render inline layout count while preserving desktop header'
  );
  assert.equal(
    htmlNormal.includes('Project Walkthrough'),
    false,
    'Must NOT render walkthrough button when project has no walkthrough video'
  );

  // With valid walkthrough media, walkthrough shortcut appears
  const htmlWithWalkthrough = renderSection({
    projectName: 'Skyline Residency',
    propertyType: 'APARTMENT',
    projectPriceOnRequest: false,
    configurations: multi3BhkDtos,
    mediaList: [
      {
        id: 'vid-1',
        mediaId: 'vid-1',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mediaType: 'VIDEO',
        category: 'WALKTHROUGH',
        caption: 'Official Walkthrough',
        isFeatured: false,
        sortOrder: 0,
      },
    ],
  });
  assert.ok(
    htmlWithWalkthrough.includes('Project Walkthrough'),
    'Must render Project Walkthrough button when valid walkthrough media exists'
  );

  // PoR project SSR never leaks internal prices
  const htmlPor = renderSection({
    projectName: 'The Balmoral',
    propertyType: 'APARTMENT',
    projectPriceOnRequest: true,
    configurations: [
      makeConfig({
        id: 'b-1',
        name: '4 BHK Residence',
        bedroomCount: 4,
        carpetArea: 3200,
        price: SECRET_INTERNAL_PRICE,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      }),
    ],
    mediaList: [],
  });
  assert.ok(htmlPor.includes('Price on Request'));
  assert.equal(htmlPor.includes(String(SECRET_INTERNAL_PRICE)), false);
  console.log('✔ 6. SSR markup checks (Part A, Part B, walkthrough guard, PoR privacy) verified');

  // 7. Phase 1 Task 3: Deterministic variant-label & New Booking deduplication
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK', typologyCategory: '3 BHK', primaryAreaValue: 940 }),
    null,
    'Exact BHK-only name must be suppressed'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '2 BHK - 676 Sq.ft.', typologyCategory: '2 BHK', primaryAreaValue: 676 }),
    null,
    'BHK + area name must be suppressed'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '2 BHK - 725 Sq.ft.', typologyCategory: '2 BHK', primaryAreaValue: 732 }),
    null,
    'BHK + typo area with sq.ft. unit must be suppressed'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK - 1,120 Sq.ft (SBA)', typologyCategory: '3 BHK', primaryAreaValue: 1120 }),
    null,
    'BHK + area + basis abbreviation must be suppressed'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3.5 BHK Luxury', typologyCategory: '3.5 BHK', primaryAreaValue: 2100 }),
    'Luxury',
    'Meaningful Luxury variant must be preserved'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '5 BHK Luxury Penthouse', typologyCategory: '5 BHK', primaryAreaValue: 4200 }),
    'Luxury Penthouse',
    'Subtype Penthouse alongside BHK must be preserved'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK Corner Unit - 1,240 sq.ft.', typologyCategory: '3 BHK', primaryAreaValue: 1240 }),
    'Corner Unit',
    'Corner Unit variant must be preserved while stripping area'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK Type A', typologyCategory: '3 BHK', primaryAreaValue: 1120 }),
    'Type A'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK Duplex', typologyCategory: '3 BHK', primaryAreaValue: 1850 }),
    'Duplex'
  );

  assert.equal(
    formatNewBookingConfigurationSummary({ bedroomCount: 3, configurationName: '3 BHK', carpetArea: 940 }),
    '3 BHK'
  );
  assert.equal(
    formatNewBookingConfigurationSummary({ bedroomCount: 2, configurationName: '2 BHK - 676 Sq.ft.', carpetArea: 608 }),
    '2 BHK'
  );
  assert.equal(
    formatNewBookingConfigurationSummary({ bedroomCount: 3.5, configurationName: '3.5 BHK Luxury', carpetArea: 1650 }),
    '3.5 BHK · Luxury'
  );
  assert.equal(
    formatNewBookingConfigurationSummary({ bedroomCount: 3, configurationName: '3 BHK Corner Unit', carpetArea: 1100 }),
    '3 BHK · Corner Unit'
  );
  console.log('✔ 7. Phase 1 variant-label & New Booking deduplication verified');

  // 8. Phase 1 Task 4: Compact carousel pagination for >7 layouts vs dots for <=7
  const fourteenConfigs = Array.from({ length: 14 }, (_, idx) =>
    makeConfig({
      id: `cfg-many-${idx + 1}`,
      name: `3 BHK - ${900 + idx * 40} Sq.ft.`,
      bedroomCount: 3,
      builtUpArea: 900 + idx * 40,
      carpetArea: 720 + idx * 30,
      price: 7500000 + idx * 250000,
      priceBasis: 'BUILT_UP_AREA',
      floorPlans: [makeFloorPlanMedia(`fp-many-${idx + 1}`, `cfg-many-${idx + 1}`, `https://cdn.example.com/plan-${idx + 1}.webp`)],
    })
  );
  const fourteenVms = prepareProjectConfigurations(fourteenConfigs, [], 'proj-many', false);
  const carouselLargeHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectConfigurationCarousel, {
        configurations: fourteenVms,
        resetKey: '3 BHK',
        projectName: 'Loharuka Green Dale',
      })
    )
  );
  assert.ok(
    carouselLargeHtml.includes('data-testid="floor-plans-compact-pagination"') &&
      carouselLargeHtml.includes('1 / 14'),
    'Carousel with >7 layouts must render compact 1 / 14 pagination indicator'
  );
  assert.equal(
    carouselLargeHtml.includes('<h4'),
    false,
    'Floor plan card body must not render an <h4> when config.name only repeats BHK + area'
  );
  const meaningfulVariantHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectConfigurationCarousel, {
        configurations: prepareProjectConfigurations(
          [
            makeConfig({
              id: 'cfg-lux',
              name: '3.5 BHK Luxury',
              bedroomCount: 3.5,
              typology: 'APARTMENT',
              superBuiltUpArea: 2100,
              price: 19500000,
              priceBasis: 'SUPER_BUILT_UP_AREA',
            }),
          ],
          [],
          'proj-lux',
          false
        ),
        resetKey: '3.5 BHK Apartment',
        projectName: 'Merlin Niyasa',
      })
    )
  );
  assert.ok(
    meaningfulVariantHtml.includes('<h4') && meaningfulVariantHtml.includes('>Luxury</h4>'),
    'Floor plan card must render meaningful variant subtitle when name carries distinct info'
  );
  console.log('✔ 8. Phase 1 compact pagination (>7 layouts) & redundant card h4 suppression verified');

  // 9. Phase 1 Tasks 1, 2, 5, 6, 7, 8: Floor Plan Viewer SSR verification
  const eighteenConfigs: PublicProjectConfigurationDto[] = [
    ...Array.from({ length: 4 }, (_, idx) =>
      makeConfig({
        id: `cfg-2-${idx + 1}`,
        name: `2 BHK - ${676 + idx * 25} Sq.ft.`,
        bedroomCount: 2,
        builtUpArea: 676 + idx * 25,
        carpetArea: 540 + idx * 20,
        price: 5400000 + idx * 200000,
        priceBasis: 'BUILT_UP_AREA',
        floorPlans: [makeFloorPlanMedia(`fp-2-${idx + 1}`, `cfg-2-${idx + 1}`, `https://cdn.example.com/2bhk-${idx + 1}.webp`)],
      })
    ),
    ...fourteenConfigs,
  ];
  const viewerLargeHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectFloorPlanViewer, {
        configurations: eighteenConfigs,
        mediaList: [],
        projectName: 'Loharuka Green Dale',
        projectSlug: 'loharuka-green-dale',
        isOpen: true,
        mode: 'project',
        activeConfigurationId: 'cfg-2-1',
      })
    )
  );
  assert.equal(
    viewerLargeHtml.includes('max-h-[60vh]') || viewerLargeHtml.includes('max-h-[58vh]') || viewerLargeHtml.includes('max-h-[66vh]'),
    false,
    'Floor Plan Viewer must not apply restrictive 58vh/60vh/66vh caps'
  );
  assert.ok(
    viewerLargeHtml.includes('2 BHK (4)') && viewerLargeHtml.includes('3 BHK (14)'),
    'Floor Plan Viewer must render BHK category tabs for large multi-category projects'
  );
  assert.ok(
    viewerLargeHtml.includes('data-testid="viewer-category-badge"') &&
      viewerLargeHtml.includes('>2 BHK Apartment<'),
    'Floor Plan Viewer must display active structured typology badge even in project mode'
  );
  assert.ok(
    viewerLargeHtml.includes('referrerPolicy="no-referrer"') || viewerLargeHtml.includes('referrerpolicy="no-referrer"'),
    'Floor Plan Viewer img must include referrerPolicy="no-referrer"'
  );
  assert.ok(
    viewerLargeHtml.includes('min-h-[40px]'),
    'Floor Plan Viewer Enquire CTA must have touch-friendly min-h-[40px]'
  );

  // Verify concise viewer chip & header formatting
  const sample2Vm = prepareProjectConfigurations([eighteenConfigs[0]])[0];
  assert.equal(formatViewerChipLabel(sample2Vm, { omitCategory: true }), '676 sq.ft.');
  assert.equal(formatViewerChipLabel(sample2Vm, { omitCategory: false }), '2 BHK Apartment · 676 sq.ft.');
  assert.equal(formatViewerHeaderTitle(sample2Vm), '676 sq.ft. · Built-up Area');

  // Verify viewer footer has zero orphan leading middle-dot when carpetArea is null (Merlin 5th Avenue case)
  const sbuOnlyConfig = makeConfig({
    id: 'cfg-sbu-only',
    name: '2 BHK',
    bedroomCount: 2,
    carpetArea: null,
    builtUpArea: null,
    superBuiltUpArea: 1061,
    price: 10800000,
    priceBasis: 'SUPER_BUILT_UP_AREA',
    effectivePricePerSqft: 10179,
    floorPlans: [makeFloorPlanMedia('fp-sbu', 'cfg-sbu-only', 'https://cdn.example.com/sbu.webp')],
  });
  const viewerSbuHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectFloorPlanViewer, {
        configurations: [sbuOnlyConfig],
        mediaList: [],
        projectName: 'Merlin 5th Avenue',
        isOpen: true,
        activeConfigurationId: 'cfg-sbu-only',
      })
    )
  );
  const footerMatch = viewerSbuHtml.match(/<footer[\s\S]*?<\/footer>/);
  assert.ok(footerMatch, 'Viewer footer must render');
  const footerTextOnly = footerMatch[0].replace(/<[^>]+>/g, '').trim();
  assert.equal(
    footerTextOnly.startsWith('·'),
    false,
    `Viewer footer must NEVER start with an orphan middle-dot (got: "${footerTextOnly}")`
  );
  assert.ok(
    footerTextOnly.includes('Super Built-up: 1,061 sq.ft.'),
    'Viewer footer must render basis-accurate Super Built-up label'
  );
  console.log('✔ 9. Phase 1 Floor Plan Viewer stage, navigation, header, footer & referrerPolicy verified');

  // 10. Phase 1 Task 9 + Phase 3: SEO title floor-plan accuracy & structured fractional BHK alignment
  assert.equal(
    formatVerifiedConfigurationSummary([
      { bedroomCount: 3.5, typology: 'APARTMENT', name: 'Luxury' },
      { bedroomCount: 4, typology: 'APARTMENT', name: '' },
      { bedroomCount: 4.5, typology: 'APARTMENT', name: 'Luxury' },
    ]),
    '3.5, 4 & 4.5 BHK',
    'SEO configuration summary must preserve structured fractional BHK values aligned with typologyModel'
  );
  const titleNoFloorPlans = buildLockedProjectTitle({
    name: 'Merlin Elements',
    locationName: 'New Alipore',
    configurations: [{ bedroomCount: 3, name: '3 BHK Premium' }],
    hasPricing: true,
    hasFloorPlans: false,
  });
  assert.equal(
    titleNoFloorPlans.includes('Floor Plans'),
    false,
    `SEO title must not claim Floor Plans when hasFloorPlans=false (got: "${titleNoFloorPlans}")`
  );
  console.log('✔ 10. Phase 1 SEO floor-plan accuracy & fractional BHK alignment verified');

  // 11. Phase 2: Custom labels (free-text, no allowlist), blank names, and zero duplication across public renderers
  const customLabels = [
    'Premium',
    'Corner Unit',
    'Luxury',
    'Duplex',
    'Type A',
    'Garden Facing',
    'Penthouse',
    'River View Wing',
    'Sky Deck East',
  ];
  for (const label of customLabels) {
    assert.equal(
      formatConfigurationVariantLabel({
        name: label,
        typologyCategory: '3 BHK',
        bedroomCount: 3,
        primaryAreaValue: 1120,
      }),
      label,
      `Custom label "${label}" must be preserved verbatim alongside 3 BHK`
    );
    // Even if legacy bedroomCount is null and typologyCategory fell back to the custom name, do not erase custom label
    if (label !== 'Duplex' && label !== 'Penthouse') {
      assert.equal(
        formatConfigurationVariantLabel({
          name: label,
          typologyCategory: label,
          bedroomCount: null,
          primaryAreaValue: 1120,
        }),
        label,
        `Custom label "${label}" must not be erased when legacy bedroomCount is null`
      );
    }
  }

  // Redundant labels suppressed; blank produces null (zero fallback)
  assert.equal(
    formatConfigurationVariantLabel({ name: '', typologyCategory: '2 BHK', bedroomCount: 2, primaryAreaValue: 725 }),
    null,
    'Blank Config Name must produce null variant label'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '   ', typologyCategory: '3 BHK', bedroomCount: 3, primaryAreaValue: 940 }),
    null,
    'Whitespace-only Config Name must produce null variant label'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '2 BHK - 725 Sq.ft', typologyCategory: '2 BHK', bedroomCount: 2, primaryAreaValue: 725 }),
    null
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK - 1430', typologyCategory: '3 BHK', bedroomCount: 3, primaryAreaValue: 1430 }),
    null
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '844', typologyCategory: '2 BHK', bedroomCount: 2, primaryAreaValue: 844 }),
    null
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '2BHK + 2T', typologyCategory: '2 BHK', bedroomCount: 2, primaryAreaValue: 700 }),
    '2T',
    'Dangling leading + after BHK removal must be cleaned'
  );
  assert.equal(
    formatConfigurationVariantLabel({ name: '3 BHK + S + 3T', typologyCategory: '3 BHK', bedroomCount: 3, primaryAreaValue: 1200 }),
    'S + 3T',
    'Dangling leading + on multi-part label must be cleaned'
  );

  // Blank name vs custom label SSR checks on ProjectConfigurationCard, Viewer, and NewBookingSection
  const blankAndCustomDtos: PublicProjectConfigurationDto[] = [
    makeConfig({
      id: 'cfg-blank-1',
      name: '',
      bedroomCount: 2,
      carpetArea: 680,
      builtUpArea: 820,
      price: 7200000,
      priceBasis: 'BUILT_UP_AREA',
      floorPlans: [makeFloorPlanMedia('fp-blank', 'cfg-blank-1', 'https://cdn.example.com/blank.webp')],
    }),
    makeConfig({
      id: 'cfg-custom-1',
      name: 'Corner Unit',
      bedroomCount: 3,
      carpetArea: 980,
      builtUpArea: 1180,
      price: 11200000,
      priceBasis: 'BUILT_UP_AREA',
      floorPlans: [makeFloorPlanMedia('fp-custom', 'cfg-custom-1', 'https://cdn.example.com/custom.webp')],
    }),
    makeConfig({
      id: 'cfg-arb-1',
      name: 'River View Wing',
      bedroomCount: 3,
      carpetArea: 1050,
      builtUpArea: 1260,
      price: 12400000,
      priceBasis: 'BUILT_UP_AREA',
      floorPlans: [makeFloorPlanMedia('fp-arb', 'cfg-arb-1', 'https://cdn.example.com/arb.webp')],
    }),
  ];
  const blankAndCustomVms = prepareProjectConfigurations(blankAndCustomDtos, [], 'proj-p2', false);
  const blankVm = blankAndCustomVms.find((v) => v.id === 'cfg-blank-1')!;
  const cornerVm = blankAndCustomVms.find((v) => v.id === 'cfg-custom-1')!;
  const arbVm = blankAndCustomVms.find((v) => v.id === 'cfg-arb-1')!;

  assert.equal(blankVm.typologyCategory, '2 BHK Apartment');
  assert.equal(formatConfigurationDisplayTitle(blankVm), '2 BHK Apartment');
  assert.equal(formatViewerChipLabel(blankVm, { omitCategory: false }), '2 BHK Apartment · 820 sq.ft.');
  assert.equal(formatViewerHeaderTitle(blankVm), '820 sq.ft. · Built-up Area');

  assert.equal(cornerVm.typologyCategory, '3 BHK Apartment');
  assert.equal(formatConfigurationDisplayTitle(cornerVm), '3 BHK Apartment · Corner Unit');
  assert.equal(formatViewerChipLabel(cornerVm, { omitCategory: true }), '1,180 sq.ft. · Corner Unit');
  assert.equal(formatViewerHeaderTitle(cornerVm), 'Corner Unit · 1,180 sq.ft.');

  assert.equal(formatConfigurationDisplayTitle(arbVm), '3 BHK Apartment · River View Wing');
  assert.equal(
    formatNewBookingConfigurationSummary({ configurationName: '', bedroomCount: 2, carpetArea: 680 }),
    '2 BHK'
  );
  assert.equal(
    formatNewBookingConfigurationSummary({ configurationName: 'Corner Unit', bedroomCount: 3, carpetArea: 980 }),
    '3 BHK · Corner Unit'
  );

  // SSR render of blank-name card must NOT render <h4> and must have clean aria-label
  const blankCardHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectConfigurationCarousel, {
        configurations: [blankVm],
        resetKey: '2 BHK Apartment',
        projectName: 'Phase 2 Residences',
      })
    )
  );
  assert.equal(blankCardHtml.includes('<h4'), false, 'Blank config name must not render an <h4> custom label');
  assert.ok(
    blankCardHtml.includes('aria-label="2 BHK Apartment floor plan configuration"'),
    'Blank config name card must have clean structured typology aria-label'
  );

  // SSR render of custom-label cards must display custom labels visibly without duplicating BHK/area
  const customCardHtml = renderToStaticMarkup(
    React.createElement(
      EnquiryProvider,
      null,
      React.createElement(ProjectConfigurationCarousel, {
        configurations: [cornerVm, arbVm],
        resetKey: '3 BHK Apartment',
        projectName: 'Phase 2 Residences',
      })
    )
  );
  assert.ok(customCardHtml.includes('>Corner Unit</h4>'), 'Corner Unit custom label must render on public card');
  assert.ok(customCardHtml.includes('>River View Wing</h4>'), 'Arbitrary custom label must render on public card');

  // SSR render of NewBookingSection with blank name, redundant name, and custom label
  const nbPhase2Html = renderToStaticMarkup(
    React.createElement(NewBookingSection, {
      configurations: [
        {
          id: 'nb-blank',
          configurationId: 'nb-blank',
          name: '',
          bedroomCount: 2,
          carpetArea: 680,
          builtUpArea: 820,
          price: 7200000,
          priceBasis: 'BUILT_UP_AREA',
          effectivePricePerSqft: 8780,
          availabilityStatus: 'AVAILABLE',
          lastVerifiedAt: new Date().toISOString(),
        },
        {
          id: 'nb-custom',
          configurationId: 'nb-custom',
          name: 'Corner Unit',
          bedroomCount: 3,
          carpetArea: 980,
          builtUpArea: 1180,
          price: 11200000,
          priceBasis: 'BUILT_UP_AREA',
          effectivePricePerSqft: 9492,
          availabilityStatus: 'AVAILABLE',
          lastVerifiedAt: new Date().toISOString(),
        },
      ],
    })
  );
  assert.ok(nbPhase2Html.includes('>2 BHK</h3>'), 'NewBookingSection must display 2 BHK when Config Name is blank');
  assert.ok(nbPhase2Html.includes('>3 BHK · Corner Unit</h3>'), 'NewBookingSection must display custom label alongside BHK');
  console.log('✔ 11. Phase 2 custom labels, blank-name safety & non-duplicated rendering verified');

  // 12. Phase 3: Mixed typology grouping, fractional BHK, Studio (null BHK), independence from config.name & parent propertyType
  const mixedPhase3Dtos: PublicProjectConfigurationDto[] = [
    makeConfig({
      id: 'p3-studio',
      name: '',
      bedroomCount: null,
      typology: 'STUDIO',
      carpetArea: 420,
      price: 3900000,
      priceBasis: 'CARPET_AREA',
    }),
    makeConfig({
      id: 'p3-15apt',
      name: 'Smart Study',
      bedroomCount: 1.5,
      typology: 'APARTMENT',
      carpetArea: 640,
      price: 5800000,
      priceBasis: 'CARPET_AREA',
    }),
    makeConfig({
      id: 'p3-3apt-misleading-name',
      name: 'Sky Penthouse Suite',
      bedroomCount: 3,
      typology: 'APARTMENT',
      carpetArea: 1220,
      price: 11800000,
      priceBasis: 'CARPET_AREA',
    }),
    makeConfig({
      id: 'p3-3dup',
      name: 'Garden Home',
      bedroomCount: 3,
      typology: 'DUPLEX',
      carpetArea: 1780,
      price: 18500000,
      priceBasis: 'CARPET_AREA',
    }),
    makeConfig({
      id: 'p3-4villa-under-apt-project',
      name: '',
      bedroomCount: 4,
      typology: 'VILLA',
      carpetArea: 2850,
      price: 34000000,
      priceBasis: 'CARPET_AREA',
    }),
    makeConfig({
      id: 'p3-45ph',
      name: 'Signature Crown',
      bedroomCount: 4.5,
      typology: 'PENTHOUSE',
      carpetArea: 3600,
      price: 49500000,
      priceBasis: 'CARPET_AREA',
    }),
  ];

  // Pass parent propertyType: 'APARTMENT' explicitly to verify it NEVER overrides persisted config.typology
  const p3Prepared = prepareProjectConfigurations(mixedPhase3Dtos, [], 'proj-p3', false, 'APARTMENT');
  const p3Summaries = deriveTypologyCategorySummaries(p3Prepared, { propertyType: 'APARTMENT' });

  assert.deepEqual(
    p3Summaries.map((s) => s.label),
    [
      'Studio',
      '1.5 BHK Apartment',
      '3 BHK Apartment',
      '3 BHK Duplex',
      '4 BHK Villa',
      '4.5 BHK Penthouse',
    ],
    'Mixed typologies must group independently by structured (bedroomCount, typology) in canonical order'
  );

  // Mixed-typology project filter tabs must use full structured labels to prevent ambiguity
  const p3Filters = extractDynamicTypologyFilters(p3Prepared, 'APARTMENT');
  assert.deepEqual(
    p3Filters.map((f) => f.label),
    [
      'All',
      'Studio',
      '1.5 BHK Apartment',
      '3 BHK Apartment',
      '3 BHK Duplex',
      '4 BHK Villa',
      '4.5 BHK Penthouse',
    ]
  );

  // Verify NO typology inference from config.name ("Sky Penthouse Suite" stays APARTMENT, not PENTHOUSE)
  const misleadingVm = p3Prepared.find((v) => v.id === 'p3-3apt-misleading-name')!;
  assert.equal(misleadingVm.typology, 'APARTMENT');
  assert.equal(misleadingVm.typologyCategory, '3 BHK Apartment');
  assert.equal(formatConfigurationVariantLabel(misleadingVm), 'Sky Penthouse Suite');
  assert.equal(formatConfigurationDisplayTitle(misleadingVm), '3 BHK Apartment · Sky Penthouse Suite');

  // Verify parent propertyType ('APARTMENT') never overrides stored config.typology ('VILLA')
  const villaUnderAptVm = p3Prepared.find((v) => v.id === 'p3-4villa-under-apt-project')!;
  assert.equal(villaUnderAptVm.typology, 'VILLA');
  assert.equal(villaUnderAptVm.typologyCategory, '4 BHK Villa');
  assert.equal(formatConfigurationVariantLabel(villaUnderAptVm), null);
  assert.equal(formatConfigurationDisplayTitle(villaUnderAptVm), '4 BHK Villa');

  // Verify Studio with null bedroomCount never becomes 1 BHK
  const studioVm = p3Prepared.find((v) => v.id === 'p3-studio')!;
  assert.equal(studioVm.bedroomCount, null);
  assert.equal(studioVm.typology, 'STUDIO');
  assert.equal(studioVm.typologyCategory, 'Studio');
  assert.equal(formatConfigurationDisplayTitle(studioVm), 'Studio');

  // Verify New Booking structured display with fractional BHK + independent typology + custom label
  assert.equal(
    formatNewBookingConfigurationSummary({
      bedroomCount: 4.5,
      typology: 'PENTHOUSE',
      configurationName: 'Signature Crown',
    }),
    '4.5 BHK Penthouse · Signature Crown'
  );
  assert.equal(
    formatNewBookingConfigurationSummary({
      bedroomCount: null,
      typology: 'STUDIO',
      configurationName: '',
    }),
    'Studio'
  );
  console.log('✔ 12. Phase 3 mixed typology grouping, fractional BHK, Studio & parent-override immunity verified');

  console.log('\n🎉 ALL TYPOLOGY MODEL & CONFIGURATIONS UX TESTS PASSED!');
}

runTests();
