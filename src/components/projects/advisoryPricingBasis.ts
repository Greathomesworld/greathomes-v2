import type { PriceBasis } from '../../domain/projects/entities';
import type { PublicProjectDto } from '../../domain/projects/dto/projectDto';
import { formatPriceBasisLabel } from '../../domain/projects/typology';

const CANONICAL_PRICE_BASES = new Set<string>([
  'CARPET_AREA',
  'BUILT_UP_AREA',
  'SUPER_BUILT_UP_AREA',
]);

export interface ResolvedAdvisoryRateBasis {
  basis: PriceBasis;
  label: string;
}

export function isCanonicalPriceBasis(value: unknown): value is PriceBasis {
  return typeof value === 'string' && CANONICAL_PRICE_BASES.has(value);
}

/**
 * Pure, zero-side-effect resolver that determines the exact canonical area basis
 * corresponding to the project's displayed lowest effective price per sq. ft.
 *
 * Rules:
 * 1. Guard: returns null for Price on Request or missing/non-positive/non-finite rates.
 * 2. Configuration attribution: when `project.configurations` is non-empty, attributes
 *    the basis strictly to eligible (non-PoR, positive finite rate) configuration(s) whose
 *    rounded `effectivePricePerSqft` equals the rounded displayed lowest rate.
 * 3. Uniqueness & ambiguity safeguard: returns a basis only when ALL matching winning
 *    configurations share a single valid canonical `PriceBasis`. Ties across different
 *    bases, missing/invalid winning bases, or unmatched configs return null (never guesses
 *    and never falls back to `project.pricing.priceBasis` when configurations exist).
 * 4. Summary fallback: only when `project.configurations` is absent or empty, validates
 *    `project.pricing.priceBasis` against the canonical allowlist.
 */
export function resolveAdvisoryRateAreaBasis(
  project:
    | Pick<PublicProjectDto, 'priceOnRequest' | 'pricing' | 'configurations'>
    | null
    | undefined
): ResolvedAdvisoryRateBasis | null {
  if (!project) {
    return null;
  }

  if (project.priceOnRequest === true || project.pricing?.priceOnRequest === true) {
    return null;
  }

  const lowestRate = project.pricing?.lowestEffectivePricePerSqft;
  if (typeof lowestRate !== 'number' || !Number.isFinite(lowestRate) || lowestRate <= 0) {
    return null;
  }

  const roundedLowestRate = Math.round(lowestRate);
  const configurations = project.configurations;

  if (Array.isArray(configurations) && configurations.length > 0) {
    const winningConfigs = configurations.filter((config) => {
      if (!config || config.priceOnRequest === true) {
        return false;
      }
      const rate = config.effectivePricePerSqft;
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
        return false;
      }
      return Math.round(rate) === roundedLowestRate;
    });

    if (winningConfigs.length === 0) {
      return null;
    }

    const distinctBases = new Set<PriceBasis>();
    for (const config of winningConfigs) {
      if (!isCanonicalPriceBasis(config.priceBasis)) {
        return null;
      }
      distinctBases.add(config.priceBasis);
    }

    if (distinctBases.size !== 1) {
      return null;
    }

    const [resolvedBasis] = Array.from(distinctBases);
    return {
      basis: resolvedBasis,
      label: `On ${formatPriceBasisLabel(resolvedBasis)}`,
    };
  }

  const summaryBasis = project.pricing?.priceBasis;
  if (isCanonicalPriceBasis(summaryBasis)) {
    return {
      basis: summaryBasis,
      label: `On ${formatPriceBasisLabel(summaryBasis)}`,
    };
  }

  return null;
}
