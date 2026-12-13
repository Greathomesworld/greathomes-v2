import type { PropertyType } from '@/src/domain/projects/entities';
import type { ConfigurationTypology } from '@/src/domain/projects/typology';
import {
  CONFIGURATION_TYPOLOGY_OPTIONS,
  isValidHalfBedroomIncrement,
  mapProjectPropertyTypeToDefaultTypology,
  normalizeBhk,
} from '@/src/domain/projects/typology';
import {
  ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE,
  isPlotAreaAllowedForClassification,
  validateCanonicalAreas,
} from '@/src/domain/properties/canonicalContract';
import {
  MIGRATION_0021_BOUNDS,
  type ListingStructuralSpecs,
  type StructuralSpecField,
  formatNullableNumberForInput,
  formatTriStateBooleanForInput,
  isBuiltStructurePropertyType,
  isCornerPlotEligibleForDb,
  parseNullablePositiveFloatInput,
  parseNullableWholeIntInput,
  parseTriStateBooleanInput,
} from '@/src/domain/properties/structuralSpecsValidation';

export const ADMIN_PROPERTY_TYPE_OPTIONS: ReadonlyArray<{
  value: PropertyType;
  label: string;
}> = [
  { value: 'APARTMENT', label: 'Apartment' },
  { value: 'FLAT', label: 'Flat' },
  { value: 'VILLA', label: 'Villa' },
  { value: 'INDEPENDENT_HOUSE', label: 'Independent House' },
  { value: 'DUPLEX', label: 'Duplex' },
  { value: 'PENTHOUSE', label: 'Penthouse' },
  { value: 'PLOT', label: 'Plot' },
];

export const ADMIN_FACING_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'NORTH', label: 'North' },
  { value: 'NORTH_EAST', label: 'North-East' },
  { value: 'EAST', label: 'East' },
  { value: 'SOUTH_EAST', label: 'South-East' },
  { value: 'SOUTH', label: 'South' },
  { value: 'SOUTH_WEST', label: 'South-West' },
  { value: 'WEST', label: 'West' },
  { value: 'NORTH_WEST', label: 'North-West' },
  { value: 'UNKNOWN', label: 'Unknown / Not Specified' },
];

export const ADMIN_FLOOR_CATEGORY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'GROUND_FLOOR', label: 'Ground Floor' },
  { value: 'LOWER_FLOOR', label: 'Lower Floor (1st - 4th)' },
  { value: 'MID_FLOOR', label: 'Mid Floor (5th - 14th)' },
  { value: 'HIGHER_FLOOR', label: 'Higher Floor (15th - 24th)' },
  { value: 'HIGH_FLOOR', label: 'High Floor (High-Rise)' },
];

export const ADMIN_FURNISHING_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'UNFURNISHED', label: 'Unfurnished' },
  { value: 'SEMI_FURNISHED', label: 'Semi Furnished' },
  { value: 'FULLY_FURNISHED', label: 'Fully Furnished' },
];

export const ADMIN_POSSESSION_OPTIONS_RESALE: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'READY', label: 'Ready to Move' },
  { value: 'UNDER_CONSTRUCTION', label: 'Under Construction' },
  { value: 'OCCUPIED', label: 'Occupied' },
  { value: 'AVAILABLE_FROM_DATE', label: 'Available From Date' },
];

export const ADMIN_POSSESSION_OPTIONS_RENTAL: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'READY', label: 'Ready for Occupancy' },
  { value: 'UNDER_CONSTRUCTION', label: 'Under Construction / Finishing' },
  { value: 'OCCUPIED', label: 'Occupied' },
  { value: 'AVAILABLE_FROM_DATE', label: 'Available From Date' },
];

export interface StructuralSpecsFormState {
  bathroomCount: string;
  balconyCount: string;
  coveredParking: string;
  openParking: string;
  propertyAgeYears: string;
  totalFloors: string;
  isCornerPlot: '' | 'true' | 'false';
  headline: string;
}

export type ListingFormFieldErrors = Partial<
  Record<
    | StructuralSpecField
    | 'propertyType'
    | 'typology'
    | 'bedroomCount'
    | 'configuration'
    | 'carpetArea'
    | 'builtUpArea'
    | 'superBuiltUpArea'
    | 'plotArea'
    | 'askingPrice'
    | 'monthlyRent'
    | 'maintenance'
    | 'securityDeposit'
    | 'locationId'
    | 'coordinates',
    string
  >
>;

export interface ParsedStructuralSpecsFormResult {
  valid: boolean;
  payload: ListingStructuralSpecs;
  errors: string[];
  fieldErrors: Partial<Record<StructuralSpecField, string>>;
}

export interface ValidatedBhkConfigResult {
  valid: boolean;
  bedroomCount: number | null;
  configuration: string | null;
  errors: string[];
  fieldErrors: Partial<Record<'bedroomCount' | 'configuration', string>>;
}

export interface ValidatedAreasFormResult {
  valid: boolean;
  carpetArea: number | null;
  builtUpArea: number | null;
  superBuiltUpArea: number | null;
  plotArea: number | null;
  errors: string[];
  fieldErrors: Partial<
    Record<'carpetArea' | 'builtUpArea' | 'superBuiltUpArea' | 'plotArea', string>
  >;
}

export function createEmptyStructuralSpecsState(): StructuralSpecsFormState {
  return {
    bathroomCount: '',
    balconyCount: '',
    coveredParking: '',
    openParking: '',
    propertyAgeYears: '',
    totalFloors: '',
    isCornerPlot: '',
    headline: '',
  };
}

export function structuralSpecsFromAdminDto(dto: {
  bathroomCount?: number | null;
  balconyCount?: number | null;
  coveredParking?: number | null;
  openParking?: number | null;
  propertyAgeYears?: number | null;
  totalFloors?: number | null;
  isCornerPlot?: boolean | null;
  headline?: string | null;
}): StructuralSpecsFormState {
  return {
    bathroomCount: formatNullableNumberForInput(dto.bathroomCount),
    balconyCount: formatNullableNumberForInput(dto.balconyCount),
    coveredParking: formatNullableNumberForInput(dto.coveredParking),
    openParking: formatNullableNumberForInput(dto.openParking),
    propertyAgeYears: formatNullableNumberForInput(dto.propertyAgeYears),
    totalFloors: formatNullableNumberForInput(dto.totalFloors),
    isCornerPlot: formatTriStateBooleanForInput(dto.isCornerPlot),
    headline: dto.headline ?? '',
  };
}

export function getAllowedTypologyOptions(propertyType: PropertyType) {
  const allowed = ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE[propertyType] || ['APARTMENT'];
  return CONFIGURATION_TYPOLOGY_OPTIONS.filter((opt) => allowed.includes(opt.value));
}

export function reconcileTypologyForPropertyType(
  nextPropertyType: PropertyType,
  currentTypology: ConfigurationTypology
): ConfigurationTypology {
  const allowed = ALLOWED_TYPOLOGIES_BY_PROPERTY_TYPE[nextPropertyType];
  if (allowed && allowed.includes(currentTypology)) {
    return currentTypology;
  }
  return mapProjectPropertyTypeToDefaultTypology(nextPropertyType);
}

export function isBhkApplicable(
  propertyType: PropertyType,
  typology: ConfigurationTypology
): boolean {
  return propertyType !== 'PLOT' && typology !== 'STUDIO';
}

export function isPlotAreaVisible(
  propertyType: PropertyType,
  typology: ConfigurationTypology
): boolean {
  return isPlotAreaAllowedForClassification(propertyType, typology);
}

export function parseAndValidateStructuralSpecsForm(
  propertyType: PropertyType,
  form: StructuralSpecsFormState
): ParsedStructuralSpecsFormResult {
  const errors: string[] = [];
  const fieldErrors: Partial<Record<StructuralSpecField, string>> = {};
  const isBuilt = isBuiltStructurePropertyType(propertyType);
  const cornerEligible = isCornerPlotEligibleForDb(propertyType);

  let bathroomCount: number | null = null;
  let balconyCount: number | null = null;
  let coveredParking: number | null = null;
  let openParking: number | null = null;
  let propertyAgeYears: number | null = null;
  let totalFloors: number | null = null;

  if (isBuilt) {
    const checks = [
      {
        key: 'bathroomCount' as const,
        raw: form.bathroomCount,
        bounds: MIGRATION_0021_BOUNDS.bathroomCount,
        assign: (v: number | null) => {
          bathroomCount = v;
        },
      },
      {
        key: 'balconyCount' as const,
        raw: form.balconyCount,
        bounds: MIGRATION_0021_BOUNDS.balconyCount,
        assign: (v: number | null) => {
          balconyCount = v;
        },
      },
      {
        key: 'coveredParking' as const,
        raw: form.coveredParking,
        bounds: MIGRATION_0021_BOUNDS.coveredParking,
        assign: (v: number | null) => {
          coveredParking = v;
        },
      },
      {
        key: 'openParking' as const,
        raw: form.openParking,
        bounds: MIGRATION_0021_BOUNDS.openParking,
        assign: (v: number | null) => {
          openParking = v;
        },
      },
      {
        key: 'propertyAgeYears' as const,
        raw: form.propertyAgeYears,
        bounds: MIGRATION_0021_BOUNDS.propertyAgeYears,
        assign: (v: number | null) => {
          propertyAgeYears = v;
        },
      },
      {
        key: 'totalFloors' as const,
        raw: form.totalFloors,
        bounds: MIGRATION_0021_BOUNDS.totalFloors,
        assign: (v: number | null) => {
          totalFloors = v;
        },
      },
    ];

    for (const c of checks) {
      const parsed = parseNullableWholeIntInput(
        c.raw,
        c.bounds.label,
        c.bounds.min,
        c.bounds.max
      );
      if (!parsed.ok && parsed.error) {
        errors.push(parsed.error);
        fieldErrors[c.key] = parsed.error;
      } else {
        c.assign(parsed.value);
      }
    }
  }

  let isCornerPlot: boolean | null = null;
  if (cornerEligible) {
    isCornerPlot = parseTriStateBooleanInput(form.isCornerPlot);
  } else {
    const parsedBool = parseTriStateBooleanInput(form.isCornerPlot);
    isCornerPlot = parsedBool === false ? false : null;
  }

  const trimmedHeadline = form.headline.trim();
  let headline: string | null = null;
  if (trimmedHeadline.length > MIGRATION_0021_BOUNDS.headlineMaxLength) {
    const msg = `Headline must be ${MIGRATION_0021_BOUNDS.headlineMaxLength} characters or fewer (currently ${trimmedHeadline.length}).`;
    errors.push(msg);
    fieldErrors.headline = msg;
  } else if (trimmedHeadline.length > 0) {
    headline = trimmedHeadline;
  }

  const payload: ListingStructuralSpecs = {
    bathroomCount,
    balconyCount,
    coveredParking,
    openParking,
    propertyAgeYears,
    totalFloors,
    isCornerPlot,
    headline,
  };

  if (errors.length > 0) {
    return { valid: false, payload, errors, fieldErrors };
  }

  return {
    valid: true,
    payload,
    errors: [],
    fieldErrors: {},
  };
}

export function validateBhkAndConfigurationClient(params: {
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  bedroomCountRaw: string;
  configurationRaw: string;
}): ValidatedBhkConfigResult {
  const { propertyType, typology, bedroomCountRaw, configurationRaw } = params;
  const errors: string[] = [];
  const fieldErrors: Partial<Record<'bedroomCount' | 'configuration', string>> = {};

  let bedroomCount: number | null = null;
  if (isBhkApplicable(propertyType, typology)) {
    const normalized = normalizeBhk(bedroomCountRaw);
    if (normalized === null) {
      const msg = 'Bedroom count (BHK) is required for residential properties (e.g. 2, 2.5, 3).';
      errors.push(msg);
      fieldErrors.bedroomCount = msg;
    } else if (Number.isNaN(normalized) || !isValidHalfBedroomIncrement(normalized)) {
      const msg = 'Bedroom count must be in 0.5 increments between 1 and 99.5 (e.g. 2, 2.5, 3, 3.5).';
      errors.push(msg);
      fieldErrors.bedroomCount = msg;
    } else {
      bedroomCount = normalized;
    }
  }

  const trimmedConfig = configurationRaw.trim();
  let configuration: string | null = null;
  if (trimmedConfig.length > 80) {
    const msg = 'Configuration label must be 80 characters or fewer.';
    errors.push(msg);
    fieldErrors.configuration = msg;
  } else if (trimmedConfig.length > 0) {
    configuration = trimmedConfig;
  }

  if (errors.length > 0) {
    return { valid: false, bedroomCount, configuration, errors, fieldErrors };
  }
  return { valid: true, bedroomCount, configuration, errors: [], fieldErrors: {} };
}

export function validateAreasFormClient(params: {
  propertyType: PropertyType;
  typology: ConfigurationTypology;
  carpetAreaRaw: string;
  builtUpAreaRaw: string;
  superBuiltUpAreaRaw: string;
  plotAreaRaw: string;
  allowLegacyNullCarpetArea?: boolean;
  existingCarpetArea?: number | null;
}): ValidatedAreasFormResult {
  const {
    propertyType,
    typology,
    carpetAreaRaw,
    builtUpAreaRaw,
    superBuiltUpAreaRaw,
    plotAreaRaw,
    allowLegacyNullCarpetArea = false,
    existingCarpetArea = null,
  } = params;
  const isPlot = propertyType === 'PLOT';
  const plotAreaAllowed = isPlotAreaVisible(propertyType, typology);

  const errors: string[] = [];
  const fieldErrors: Partial<
    Record<'carpetArea' | 'builtUpArea' | 'superBuiltUpArea' | 'plotArea', string>
  > = {};

  const carpetParsed = isPlot
    ? { ok: true, value: null as number | null, error: undefined as string | undefined }
    : parseNullablePositiveFloatInput(carpetAreaRaw, 'Carpet Area');
  const builtUpParsed = isPlot
    ? { ok: true, value: null as number | null, error: undefined as string | undefined }
    : parseNullablePositiveFloatInput(builtUpAreaRaw, 'Built-up Area');
  const superBuiltUpParsed = isPlot
    ? { ok: true, value: null as number | null, error: undefined as string | undefined }
    : parseNullablePositiveFloatInput(superBuiltUpAreaRaw, 'Super Built-up Area');
  const plotParsed = plotAreaAllowed
    ? parseNullablePositiveFloatInput(plotAreaRaw, 'Plot Area')
    : { ok: true, value: null as number | null, error: undefined as string | undefined };

  if (!carpetParsed.ok && carpetParsed.error) {
    errors.push(carpetParsed.error);
    fieldErrors.carpetArea = carpetParsed.error;
  }
  if (!builtUpParsed.ok && builtUpParsed.error) {
    errors.push(builtUpParsed.error);
    fieldErrors.builtUpArea = builtUpParsed.error;
  }
  if (!superBuiltUpParsed.ok && superBuiltUpParsed.error) {
    errors.push(superBuiltUpParsed.error);
    fieldErrors.superBuiltUpArea = superBuiltUpParsed.error;
  }
  if (!plotParsed.ok && plotParsed.error) {
    errors.push(plotParsed.error);
    fieldErrors.plotArea = plotParsed.error;
  }

  if (errors.length > 0) {
    return {
      valid: false,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: null,
      errors,
      fieldErrors,
    };
  }

  const canonical = validateCanonicalAreas({
    propertyType,
    typology,
    carpetArea: carpetParsed.ok ? carpetParsed.value : null,
    builtUpArea: builtUpParsed.ok ? builtUpParsed.value : null,
    superBuiltUpArea: superBuiltUpParsed.ok ? superBuiltUpParsed.value : null,
    plotArea: plotParsed.ok ? plotParsed.value : null,
    allowLegacyNullCarpetArea,
    existingCarpetArea,
  });

  if (!canonical.valid) {
    const first = canonical.errors[0];
    if (/plotArea|Plot Area/i.test(first)) {
      fieldErrors.plotArea = first;
    } else if (/superBuiltUpArea|Super Built-up/i.test(first)) {
      fieldErrors.superBuiltUpArea = first;
    } else if (/builtUpArea|Built-up/i.test(first)) {
      fieldErrors.builtUpArea = first;
    } else if (/carpetArea|Carpet Area/i.test(first)) {
      fieldErrors.carpetArea = first;
    }
    return {
      valid: false,
      carpetArea: null,
      builtUpArea: null,
      superBuiltUpArea: null,
      plotArea: null,
      errors: canonical.errors,
      fieldErrors,
    };
  }

  return {
    valid: true,
    carpetArea: canonical.carpetArea,
    builtUpArea: canonical.builtUpArea,
    superBuiltUpArea: canonical.superBuiltUpArea,
    plotArea: canonical.plotArea,
    errors: [],
    fieldErrors: {},
  };
}
