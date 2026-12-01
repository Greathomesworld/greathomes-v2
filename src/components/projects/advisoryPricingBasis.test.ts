import assert from 'node:assert/strict';
import type { PublicProjectConfigurationDto, PublicProjectDto } from '../../domain/projects/dto/projectDto';
import type { PriceBasis } from '../../domain/projects/entities';
import {
  isCanonicalPriceBasis,
  resolveAdvisoryRateAreaBasis,
} from './advisoryPricingBasis';

type ResolverInput = Pick<PublicProjectDto, 'priceOnRequest' | 'pricing' | 'configurations'>;

function makeConfig(
  overrides: Partial<PublicProjectConfigurationDto> & { priceBasis?: PriceBasis | string | null }
): PublicProjectConfigurationDto {
  return {
    id: 'cfg-1',
    name: '3 BHK',
    bedroomCount: 3,
    typology: 'APARTMENT',
    carpetArea: 1000,
    builtUpArea: 1150,
    superBuiltUpArea: 1300,
    price: 10500000,
    priceBasis: 'CARPET_AREA',
    priceOnRequest: false,
    effectivePricePerSqft: 10500,
    availability: 'AVAILABLE',
    ...overrides,
  } as PublicProjectConfigurationDto;
}

function makeProject(overrides: Partial<ResolverInput> = {}): ResolverInput {
  return {
    priceOnRequest: false,
    pricing: {
      startingPrice: 10500000,
      maximumPrice: 15000000,
      lowestEffectivePricePerSqft: 10500,
      priceBasis: 'CARPET_AREA',
      priceOnRequest: false,
    },
    configurations: [makeConfig({})],
    ...overrides,
  };
}

let passed = 0;

function runTest(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✔ ${name}`);
}

// 1. CARPET_AREA
runTest('1. Resolves CARPET_AREA to "On Carpet Area"', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 10502,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'CARPET_AREA', effectivePricePerSqft: 10502 }),
      ],
    })
  );
  assert.deepEqual(result, { basis: 'CARPET_AREA', label: 'On Carpet Area' });
});

// 2. BUILT_UP_AREA
runTest('2. Resolves BUILT_UP_AREA to "On Built-up Area"', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 7100000,
        maximumPrice: 10300000,
        lowestEffectivePricePerSqft: 10192,
        priceBasis: 'BUILT_UP_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'BUILT_UP_AREA', effectivePricePerSqft: 10192 }),
      ],
    })
  );
  assert.deepEqual(result, { basis: 'BUILT_UP_AREA', label: 'On Built-up Area' });
});

// 3. SUPER_BUILT_UP_AREA
runTest('3. Resolves SUPER_BUILT_UP_AREA to "On Super Built-up Area"', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 6700000,
        maximumPrice: 11200000,
        lowestEffectivePricePerSqft: 10502,
        priceBasis: 'SUPER_BUILT_UP_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'SUPER_BUILT_UP_AREA', effectivePricePerSqft: 10502 }),
      ],
    })
  );
  assert.deepEqual(result, { basis: 'SUPER_BUILT_UP_AREA', label: 'On Super Built-up Area' });
});

// 4. Missing basis
runTest('4. Returns null when winning configuration basis is missing', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9000000,
        maximumPrice: 9000000,
        lowestEffectivePricePerSqft: 9000,
        priceBasis: null,
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: undefined as unknown as PriceBasis, effectivePricePerSqft: 9000 }),
      ],
    })
  );
  assert.equal(result, null);
});

// 5. Invalid basis
runTest('5. Returns null when winning configuration basis is invalid', () => {
  assert.equal(isCanonicalPriceBasis('PLOT_AREA'), false);
  assert.equal(isCanonicalPriceBasis(''), false);
  assert.equal(isCanonicalPriceBasis(null), false);

  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9000000,
        maximumPrice: 9000000,
        lowestEffectivePricePerSqft: 9000,
        priceBasis: 'UNKNOWN_BASIS' as unknown as PriceBasis,
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'UNKNOWN_BASIS' as unknown as PriceBasis, effectivePricePerSqft: 9000 }),
      ],
    })
  );
  assert.equal(result, null);
});

// 6. Multiple configurations with same lowest rate and same basis
runTest('6. Resolves unique basis when multiple configurations tie at lowest rate with same basis', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 8000000,
        maximumPrice: 15000000,
        lowestEffectivePricePerSqft: 9500,
        priceBasis: 'CARPET_AREA', // deliberately stale summary basis
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'CARPET_AREA', effectivePricePerSqft: 12000 }),
        makeConfig({ id: 'c2', priceBasis: 'SUPER_BUILT_UP_AREA', effectivePricePerSqft: 9500 }),
        makeConfig({ id: 'c3', priceBasis: 'SUPER_BUILT_UP_AREA', effectivePricePerSqft: 9500.4 }),
      ],
    })
  );
  assert.deepEqual(result, { basis: 'SUPER_BUILT_UP_AREA', label: 'On Super Built-up Area' });
});

// 7. Lowest-rate tie across different bases
runTest('7. Returns null when lowest rate is tied across different area bases', () => {
  const result = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 8000000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 10000,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'CARPET_AREA', effectivePricePerSqft: 10000 }),
        makeConfig({ id: 'c2', priceBasis: 'BUILT_UP_AREA', effectivePricePerSqft: 10000 }),
      ],
    })
  );
  assert.equal(result, null);
});

// 8. Configurations exist but winning basis is invalid (must NOT fall back to pricing.priceBasis)
runTest('8. Does not fall back to pricing.priceBasis when configurations exist but winning basis is invalid or unmatched', () => {
  const invalidWinning = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 8000000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 9200,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'CARPET_AREA', effectivePricePerSqft: 11000 }),
        makeConfig({ id: 'c2', priceBasis: 'INVALID_ENUM' as unknown as PriceBasis, effectivePricePerSqft: 9200 }),
      ],
    })
  );
  assert.equal(invalidWinning, null);

  // Also ensure PoR winning config is ignored and does not fall back to pricing.priceBasis
  const porOnlyWinner = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 8000000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 9200,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
      configurations: [
        makeConfig({ id: 'c1', priceBasis: 'CARPET_AREA', effectivePricePerSqft: 11000 }),
        makeConfig({ id: 'c2', priceBasis: 'SUPER_BUILT_UP_AREA', effectivePricePerSqft: 9200, priceOnRequest: true }),
      ],
    })
  );
  assert.equal(porOnlyWinner, null);
});

// 9. Summary fallback when configurations are absent or empty
runTest('9. Falls back to validated pricing.priceBasis when configurations are empty or absent', () => {
  const emptyConfigs = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9200000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 6800,
        priceBasis: 'BUILT_UP_AREA',
        priceOnRequest: false,
      },
      configurations: [],
    })
  );
  assert.deepEqual(emptyConfigs, { basis: 'BUILT_UP_AREA', label: 'On Built-up Area' });

  const missingConfigs = resolveAdvisoryRateAreaBasis({
    priceOnRequest: false,
    pricing: {
      startingPrice: 9200000,
      maximumPrice: 12000000,
      lowestEffectivePricePerSqft: 6800,
      priceBasis: 'SUPER_BUILT_UP_AREA',
      priceOnRequest: false,
    },
    configurations: undefined as unknown as PublicProjectConfigurationDto[],
  });
  assert.deepEqual(missingConfigs, { basis: 'SUPER_BUILT_UP_AREA', label: 'On Super Built-up Area' });
});

// 10. Summary fallback with invalid or missing basis
runTest('10. Summary fallback returns null when pricing.priceBasis is invalid or missing', () => {
  const invalidSummary = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9200000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 6800,
        priceBasis: 'SALEABLE_AREA' as unknown as PriceBasis,
        priceOnRequest: false,
      },
      configurations: [],
    })
  );
  assert.equal(invalidSummary, null);

  const nullSummary = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9200000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 6800,
        priceBasis: null,
        priceOnRequest: false,
      },
      configurations: [],
    })
  );
  assert.equal(nullSummary, null);
});

// 11. Price on Request (both project-level and pricing-level)
runTest('11. Returns null when project or pricing is Price on Request (even with stale rate)', () => {
  const projectPor = resolveAdvisoryRateAreaBasis(
    makeProject({
      priceOnRequest: true,
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 10500,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(projectPor, null);

  const pricingPor = resolveAdvisoryRateAreaBasis(
    makeProject({
      priceOnRequest: false,
      pricing: {
        startingPrice: null,
        maximumPrice: null,
        lowestEffectivePricePerSqft: 10500,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: true,
      },
    })
  );
  assert.equal(pricingPor, null);
});

// 12. Missing rate
runTest('12. Returns null when lowestEffectivePricePerSqft is null or undefined', () => {
  const nullRate = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: null,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(nullRate, null);
});

// 13. Zero or negative rate
runTest('13. Returns null when lowestEffectivePricePerSqft is zero or negative', () => {
  const zeroRate = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: 0,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(zeroRate, null);

  const negativeRate = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: -5000,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(negativeRate, null);
});

// 14. Non-finite rate
runTest('14. Returns null when lowestEffectivePricePerSqft is NaN or Infinity', () => {
  const nanRate = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: Number.NaN,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(nanRate, null);

  const infRate = resolveAdvisoryRateAreaBasis(
    makeProject({
      pricing: {
        startingPrice: 9500000,
        maximumPrice: 12000000,
        lowestEffectivePricePerSqft: Number.POSITIVE_INFINITY,
        priceBasis: 'CARPET_AREA',
        priceOnRequest: false,
      },
    })
  );
  assert.equal(infRate, null);
});

console.log(`\nAll ${passed} advisoryPricingBasis unit tests passed.`);
