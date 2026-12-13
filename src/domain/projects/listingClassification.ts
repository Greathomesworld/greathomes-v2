import {
  CONFIGURATION_TYPOLOGIES,
  ConfigurationTypology,
  mapProjectPropertyTypeToDefaultTypology,
  parseConfigurationTypology,
  validateBhk,
} from './typology';
import {
  ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE,
  isTypologyAllowedForPropertyType,
  normalizeConfigurationName,
} from '../properties/canonicalContract';
import type { PropertyType } from './entities';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ResolvedListingClassification {
  typology: ConfigurationTypology;
  bedroomCount: number | null;
  configuration: string | null;
  isPlot: boolean;
  isStudio: boolean;
}

/**
 * Validates and resolves canonical resale/rental listing classification rules
 * matching Migration 0019 database constraints and Phase 2C Final Consolidated Blueprint:
 *
 * - `typology` must be a valid canonical ConfigurationTypology AND compatible with `propertyType`
 *   per `ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE` (defaults deterministically from `propertyType` when omitted).
 * - `propertyType === 'PLOT'` -> `typology` MUST be `'OTHER'` and `bedroomCount` MUST be `null`.
 * - `typology === 'STUDIO'`   -> `bedroomCount` MUST be `null`.
 * - All other residential listings -> `bedroomCount` REQUIRED, half-step increment in [1.0, 99.5] (1, 1.5, 2, 2.5, ...).
 * - `configuration` (Correction 1): Optional, editable free-text label (max 80 chars).
 *   Blank/whitespace-only normalizes to `null`. NEVER auto-generated from `bedroomCount` or `typology`.
 *   Preserved verbatim on update when omitted (`rawConfiguration === undefined`).
 */
export function resolveAndValidateListingClassification<TError extends Error>(
  input: {
    propertyType: string;
    rawTypology?: unknown;
    rawBedroomCount?: unknown;
    rawConfiguration?: unknown;
    existing?: {
      propertyType: string;
      typology?: ConfigurationTypology | null;
      bedroomCount?: number | null;
      configuration?: string | null;
    };
  },
  ErrorClass: new (message: string) => TError
): ResolvedListingClassification {
  const { propertyType, rawTypology, rawBedroomCount, rawConfiguration, existing } = input;
  const isPlot = propertyType === 'PLOT';
  const propertyTypeChanged = Boolean(existing && existing.propertyType !== propertyType);

  // 1. Resolve and validate typology + PropertyType x ConfigurationTypology compatibility
  let typology: ConfigurationTypology;
  if (rawTypology !== undefined && rawTypology !== null && rawTypology !== '') {
    const parsed = parseConfigurationTypology(rawTypology);
    if (!parsed) {
      throw new ErrorClass(
        `Invalid typology '${String(rawTypology)}'. Allowed values: ${CONFIGURATION_TYPOLOGIES.join(', ')}.`
      );
    }
    typology = parsed;
  } else if (existing) {
    if (isPlot && propertyTypeChanged) {
      typology = 'OTHER';
    } else if (
      !isPlot &&
      propertyTypeChanged &&
      (!existing.typology ||
        existing.typology === 'OTHER' ||
        !isTypologyAllowedForPropertyType(propertyType as PropertyType, existing.typology))
    ) {
      typology = mapProjectPropertyTypeToDefaultTypology(propertyType);
    } else if (existing.typology) {
      typology = existing.typology;
    } else {
      typology = mapProjectPropertyTypeToDefaultTypology(propertyType);
    }
  } else {
    typology = mapProjectPropertyTypeToDefaultTypology(propertyType);
  }

  const allowedTypologies =
    ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE[propertyType as PropertyType];
  if (allowedTypologies && !isTypologyAllowedForPropertyType(propertyType as PropertyType, typology)) {
    throw new ErrorClass(
      `Typology '${typology}' is not compatible with propertyType '${propertyType}'. Allowed typologies for ${propertyType}: ${allowedTypologies.join(', ')}.`
    );
  }

  const isStudio = typology === 'STUDIO';

  // 2. Resolve and validate bedroomCount (BHK completeness + half-step rules)
  let bedroomCount: number | null;
  if (isPlot) {
    if (rawBedroomCount !== undefined && rawBedroomCount !== null && rawBedroomCount !== '') {
      throw new ErrorClass('Plot listings cannot have a bedroom count (bedroomCount must be null).');
    }
    bedroomCount = null;
  } else if (isStudio) {
    if (rawBedroomCount !== undefined && rawBedroomCount !== null && rawBedroomCount !== '') {
      throw new ErrorClass('Studio listings cannot have a bedroom count (bedroomCount must be null).');
    }
    bedroomCount = null;
  } else {
    const candidateBedroom =
      rawBedroomCount !== undefined ? rawBedroomCount : existing?.bedroomCount;

    if (candidateBedroom === undefined || candidateBedroom === null || candidateBedroom === '') {
      throw new ErrorClass(
        'Bedroom count (BHK) is required for non-Studio, non-Plot residential listings and must be in 0.5 increments (e.g., 1, 1.5, 2, 2.5, 3, 3.5).'
      );
    }

    if (typeof candidateBedroom !== 'number') {
      throw new ErrorClass(
        'Bedroom count (BHK) must be a valid number between 1 and 99.5 in 0.5 increments (e.g., 1, 1.5, 2, 2.5, 3, 3.5).'
      );
    }

    const bhkResult = validateBhk(candidateBedroom, {
      typology,
      allowNull: false,
    });
    if (!bhkResult.valid || bhkResult.value === null) {
      throw new ErrorClass(bhkResult.error || 'Invalid bedroom count (BHK).');
    }
    bedroomCount = bhkResult.value;
  }

  // 3. Resolve optional editable free-text configuration name (Correction 1: NEVER auto-generated)
  let configuration: string | null;
  if (rawConfiguration !== undefined) {
    configuration = normalizeConfigurationName(rawConfiguration, ErrorClass);
  } else if (existing) {
    configuration =
      typeof existing.configuration === 'string' && existing.configuration.trim().length > 0
        ? existing.configuration.trim()
        : null;
  } else {
    configuration = null;
  }

  return {
    typology,
    bedroomCount,
    configuration,
    isPlot,
    isStudio,
  };
}

/**
 * Normalizes and validates `projectConfigurationId` linkage against the resolved `projectId`.
 *
 * Rules matching Migration 0019 constraints:
 * - Optional / nullable for both project-linked and standalone listings.
 * - Standalone listings (`projectId === null`) MUST have `projectConfigurationId === null`.
 * - Non-null `projectConfigurationId` MUST be a valid UUID belonging to `projectId`.
 * - On update, when `projectId` changes and `rawProjectConfigurationId` is omitted (`undefined`),
 *   clears the previous `projectConfigurationId` to `null` rather than leaving an orphaned cross-project link.
 */
export function resolveProjectConfigurationId<TError extends Error>(
  input: {
    effectiveProjectId: string | null | undefined;
    rawProjectConfigurationId: unknown;
    existingProjectId?: string | null;
    existingProjectConfigurationId?: string | null;
    projectConfigurations?: Array<{ id: string }> | null;
  },
  ErrorClass: new (message: string) => TError
): string | null {
  const {
    effectiveProjectId,
    rawProjectConfigurationId,
    existingProjectId,
    existingProjectConfigurationId,
    projectConfigurations,
  } = input;

  const projectChanged =
    existingProjectId !== undefined && (effectiveProjectId ?? null) !== (existingProjectId ?? null);

  let normalizedConfigId: string | null;
  if (rawProjectConfigurationId === undefined) {
    normalizedConfigId = projectChanged ? null : (existingProjectConfigurationId ?? null);
  } else if (rawProjectConfigurationId === null) {
    normalizedConfigId = null;
  } else if (typeof rawProjectConfigurationId === 'string') {
    const trimmed = rawProjectConfigurationId.trim();
    normalizedConfigId = trimmed.length > 0 ? trimmed : null;
  } else {
    throw new ErrorClass('Project configuration ID must be a valid UUID string or null.');
  }

  if (normalizedConfigId === null) {
    return null;
  }

  if (!effectiveProjectId) {
    throw new ErrorClass(
      'Standalone listings cannot reference a projectConfigurationId. Link a valid projectId or clear projectConfigurationId.'
    );
  }

  if (!UUID_REGEX.test(normalizedConfigId)) {
    throw new ErrorClass(
      `Invalid projectConfigurationId '${normalizedConfigId}'. Must be a valid UUID.`
    );
  }

  if (Array.isArray(projectConfigurations)) {
    const belongsToProject = projectConfigurations.some((c) => c && c.id === normalizedConfigId);
    if (!belongsToProject) {
      throw new ErrorClass(
        `Project configuration '${normalizedConfigId}' does not belong to project '${effectiveProjectId}'.`
      );
    }
  }

  return normalizedConfigId;
}
