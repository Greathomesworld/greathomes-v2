/**
 * Phase 3.31 Admin Configuration Edit Safeguards
 *
 * Pure helper utilities shared by the unified ConfigurationEditorModal and automated tests:
 *  - Normalizes nullable/empty config names consistently.
 *  - Performs full dirty-field diffing so PATCH payloads contain ONLY modified fields,
 *    preserving untouched legacy values (e.g. NULL bedroomCount or NULL carpetArea).
 *  - Detects intentional clearing of an existing non-empty Config Name so the UI can
 *    require explicit administrator confirmation via AdminConfirmDialog before submitting `name: ""`.
 *  - Distinguishes explicit internal price clearing (`clearPrice: true`) from omitted `price`.
 *  - Detects unsaved changes to guard against accidental modal dismissal.
 */

import type { ConfigurationTypology } from '@/src/domain/projects/typology';

export interface ConfigNameEditEvaluation {
  originalNormalized: string;
  currentNormalized: string;
  hasNameChanged: boolean;
  isIntentionalClear: boolean;
}

export interface ConfigurationOriginalSnapshot {
  name?: string | null;
  typology?: ConfigurationTypology | null;
  bedroomCount?: number | null;
  price?: number | null;
  priceOnRequest?: boolean | null;
  priceBasis?: string | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  availability?: string | null;
  availabilityInternalNotes?: string | null;
}

export interface BuildConfigurationPatchPayloadParams {
  originalName: string | null | undefined;
  currentName: string;
  original?: ConfigurationOriginalSnapshot;
  typology?: ConfigurationTypology;
  bedroomCount?: number | null;
  price?: number;
  clearPrice?: boolean;
  priceOnRequest: boolean;
  priceBasis: string;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  availability: string;
  availabilityInternalNotes?: string | null;
  confirmNameClear?: boolean;
}

export type BuildConfigurationPatchPayloadResult =
  | {
      requiresClearConfirmation: true;
      originalName: string;
      payload: null;
      changedFields: string[];
    }
  | {
      requiresClearConfirmation: false;
      originalName: string;
      payload: Record<string, any>;
      changedFields: string[];
    };

export function normalizeComparableConfigName(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeComparableNullableNumber(value?: number | null): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function normalizeComparableNotes(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function evaluateConfigNameEdit(
  originalName: string | null | undefined,
  currentName: string
): ConfigNameEditEvaluation {
  const originalNormalized = normalizeComparableConfigName(originalName);
  const currentNormalized = normalizeComparableConfigName(currentName);
  const hasNameChanged = currentNormalized !== originalNormalized;
  const isIntentionalClear = originalNormalized.length > 0 && currentNormalized.length === 0;

  return {
    originalNormalized,
    currentNormalized,
    hasNameChanged,
    isIntentionalClear,
  };
}

/**
 * Evaluates whether an intentional clearing of an existing non-empty configuration name
 * requires administrator confirmation before submission.
 */
export function confirmIntentionalNameClear(
  originalName: string | null | undefined,
  currentName: string,
  alreadyConfirmed = false
): {
  requiresConfirmation: boolean;
  originalName: string;
  title: string;
  message: string;
} {
  const evaluation = evaluateConfigNameEdit(originalName, currentName);
  const requiresConfirmation = evaluation.isIntentionalClear && !alreadyConfirmed;

  return {
    requiresConfirmation,
    originalName: evaluation.originalNormalized,
    title: 'Clear Configuration Label?',
    message: `This will permanently clear the existing configuration label "${evaluation.originalNormalized}" and leave it blank. The structured typology and BHK will remain intact. Do you want to continue?`,
  };
}

/**
 * Builds a safe PATCH payload containing ONLY modified fields when `original` snapshot is provided,
 * preventing untouched legacy fields (such as NULL bedroomCount, NULL carpetArea, or legacy areas)
 * from being overwritten or triggering spurious validation failures.
 */
export function buildConfigurationPatchPayload(
  params: BuildConfigurationPatchPayloadParams
): BuildConfigurationPatchPayloadResult {
  const effectiveOriginalName = params.original?.name ?? params.originalName;
  const nameEval = evaluateConfigNameEdit(effectiveOriginalName, params.currentName);

  if (nameEval.isIntentionalClear && !params.confirmNameClear) {
    return {
      requiresClearConfirmation: true,
      originalName: nameEval.originalNormalized,
      payload: null,
      changedFields: ['name'],
    };
  }

  const orig = params.original;
  const payload: Record<string, any> = {};
  const changedFields: string[] = [];

  if (nameEval.hasNameChanged) {
    payload.name = nameEval.currentNormalized;
    changedFields.push('name');
  }

  if (!orig) {
    // Legacy call signature without full original snapshot: preserve backwards-compatible fields
    if (params.typology !== undefined) {
      payload.typology = params.typology;
      changedFields.push('typology');
    }
    if (params.bedroomCount !== undefined) {
      payload.bedroomCount = params.bedroomCount;
      changedFields.push('bedroomCount');
    }
    payload.priceOnRequest = params.priceOnRequest;
    changedFields.push('priceOnRequest');
    payload.priceBasis = params.priceBasis;
    changedFields.push('priceBasis');
    if (params.carpetArea !== undefined) {
      payload.carpetArea = params.carpetArea;
      changedFields.push('carpetArea');
    }
    if (params.builtUpArea !== undefined) {
      payload.builtUpArea = params.builtUpArea;
      changedFields.push('builtUpArea');
    }
    if (params.superBuiltUpArea !== undefined) {
      payload.superBuiltUpArea = params.superBuiltUpArea;
      changedFields.push('superBuiltUpArea');
    }
    payload.availability = params.availability;
    changedFields.push('availability');
    if (params.clearPrice) {
      payload.clearPrice = true;
      changedFields.push('clearPrice');
    } else if (params.price !== undefined) {
      payload.price = params.price;
      changedFields.push('price');
    }
    if (params.availabilityInternalNotes !== undefined) {
      payload.availabilityInternalNotes = params.availabilityInternalNotes;
      changedFields.push('availabilityInternalNotes');
    }

    return {
      requiresClearConfirmation: false,
      originalName: nameEval.originalNormalized,
      payload,
      changedFields,
    };
  }

  // Full dirty-field comparison against original snapshot
  if (params.typology !== undefined && params.typology !== orig.typology) {
    payload.typology = params.typology;
    changedFields.push('typology');
  }

  const origBhk = normalizeComparableNullableNumber(orig.bedroomCount);
  const nextBhk = normalizeComparableNullableNumber(params.bedroomCount);
  if (params.bedroomCount !== undefined && nextBhk !== origBhk) {
    payload.bedroomCount = nextBhk;
    changedFields.push('bedroomCount');
  }

  const origPor = Boolean(orig.priceOnRequest);
  const nextPor = Boolean(params.priceOnRequest);
  if (nextPor !== origPor) {
    payload.priceOnRequest = nextPor;
    changedFields.push('priceOnRequest');
  }

  const origPrice = normalizeComparableNullableNumber(orig.price) ?? 0;
  if (params.clearPrice && nextPor) {
    if (origPrice > 0) {
      payload.clearPrice = true;
      changedFields.push('clearPrice');
    }
  } else if (params.price !== undefined && params.price !== origPrice) {
    payload.price = params.price;
    changedFields.push('price');
  }

  if (params.priceBasis !== (orig.priceBasis || 'CARPET_AREA')) {
    payload.priceBasis = params.priceBasis;
    changedFields.push('priceBasis');
  }

  const origCarpet = normalizeComparableNullableNumber(orig.carpetArea);
  const nextCarpet = normalizeComparableNullableNumber(params.carpetArea);
  if (params.carpetArea !== undefined && nextCarpet !== origCarpet) {
    payload.carpetArea = nextCarpet;
    changedFields.push('carpetArea');
  }

  const origBuiltUp = normalizeComparableNullableNumber(orig.builtUpArea);
  const nextBuiltUp = normalizeComparableNullableNumber(params.builtUpArea);
  if (params.builtUpArea !== undefined && nextBuiltUp !== origBuiltUp) {
    payload.builtUpArea = nextBuiltUp;
    changedFields.push('builtUpArea');
  }

  const origSuperBuiltUp = normalizeComparableNullableNumber(orig.superBuiltUpArea);
  const nextSuperBuiltUp = normalizeComparableNullableNumber(params.superBuiltUpArea);
  if (params.superBuiltUpArea !== undefined && nextSuperBuiltUp !== origSuperBuiltUp) {
    payload.superBuiltUpArea = nextSuperBuiltUp;
    changedFields.push('superBuiltUpArea');
  }

  const origAvailability = orig.availability || 'NOT_AVAILABLE';
  if (params.availability !== origAvailability) {
    payload.availability = params.availability;
    changedFields.push('availability');
  }

  if (params.availabilityInternalNotes !== undefined) {
    const origNotes = normalizeComparableNotes(orig.availabilityInternalNotes);
    const nextNotes = normalizeComparableNotes(params.availabilityInternalNotes);
    if (nextNotes !== origNotes) {
      payload.availabilityInternalNotes = nextNotes.length > 0 ? nextNotes : null;
      changedFields.push('availabilityInternalNotes');
    }
  }

  return {
    requiresClearConfirmation: false,
    originalName: nameEval.originalNormalized,
    payload,
    changedFields,
  };
}

/**
 * Checks whether the current editor form state differs from its initial baseline
 * so accidental modal close / Escape can be guarded with a confirmation dialog.
 */
export function hasUnsavedConfigurationChanges(
  initial: Record<string, string | boolean>,
  current: Record<string, string | boolean>
): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(current)]);
  for (const key of keys) {
    const a = initial[key];
    const b = current[key];
    if (typeof a === 'string' && typeof b === 'string') {
      if (a.trim() !== b.trim()) return true;
    } else if (a !== b) {
      return true;
    }
  }
  return false;
}

/**
 * Computes a stable session key for ConfigurationEditorModal initialization.
 * Initialization should only run when this key transitions (opening the modal
 * or switching to a different configuration/mode), never on parent re-renders
 * or unstable object/array prop references.
 */
export function getConfigurationEditorSessionKey(params: {
  isOpen: boolean;
  mode: 'create' | 'edit';
  configId?: string | null;
  projectId?: string | null;
}): string | null {
  if (!params.isOpen) return null;
  if (params.mode === 'edit') {
    return `edit:${params.configId ?? 'missing'}:${params.projectId ?? ''}`;
  }
  return `create:${params.projectId ?? 'directory'}`;
}

