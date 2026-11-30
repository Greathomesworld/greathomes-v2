'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Info,
  Layers,
  Loader2,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import {
  evaluateEffectiveRateSanity,
  formatIndianSqft,
  formatInrCompact,
  parseIndianCurrencyPriceDetailed,
  parsePositiveAreaSqft,
} from '@/src/lib/priceUtils';
import {
  CONFIGURATION_TYPOLOGY_OPTIONS,
  ConfigurationTypology,
  formatBhkNumber,
  formatBuyerConfigurationLabel,
  formatPriceBasisLabel,
  mapProjectPropertyTypeToDefaultTypology,
  resolveConfigurationTypology,
  validateAreaHierarchy,
  validateBhk,
} from '@/src/domain/projects/typology';
import {
  buildConfigurationPatchPayload,
  ConfigurationOriginalSnapshot,
  confirmIntentionalNameClear,
  getConfigurationEditorSessionKey,
  hasUnsavedConfigurationChanges,
} from '@/src/components/admin/typologies/configurationEditSafeguards';
import { normalizeAvailabilityStatus } from '@/src/components/admin/typologies/AvailabilityControlModal';

export interface ConfigurationEditorProjectOption {
  id: string;
  name: string;
  propertyType?: string;
  priceOnRequest?: boolean;
}

export interface ConfigurationEditorInitialData {
  id: string;
  projectId: string;
  name?: string | null;
  typology?: ConfigurationTypology | string | null;
  bedroomCount?: number | null;
  carpetArea?: number | null;
  builtUpArea?: number | null;
  superBuiltUpArea?: number | null;
  price?: number | null;
  priceOnRequest?: boolean | null;
  priceBasis?: string | null;
  availability?: string | null;
  availabilityInternalNotes?: string | null;
}

export interface ConfigurationEditorModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  /** Fixed project context (e.g. Project Admin page or Edit mode from directory). */
  project?: ConfigurationEditorProjectOption | null;
  /** Optional list of projects for selecting target project in Global Directory create mode. */
  projectsList?: ConfigurationEditorProjectOption[];
  /** Existing configuration when `mode === 'edit'`. */
  initialConfig?: ConfigurationEditorInitialData | null;
  onClose: () => void;
  onSaved: (savedConfig: any, mode: 'create' | 'edit') => void;
}

const BHK_QUICK_OPTIONS = ['1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5'] as const;

const AVAILABILITY_OPTIONS: Array<{
  value: string;
  label: string;
  visibilityHint: string;
}> = [
  {
    value: 'NOT_AVAILABLE',
    label: 'Not Available (Default)',
    visibilityHint: 'Hidden from public New Booking availability highlights (fail-closed default).',
  },
  {
    value: 'AVAILABLE',
    label: 'Available',
    visibilityHint: 'Shown publicly as Available for New Booking enquiries.',
  },
  {
    value: 'LIMITED',
    label: 'Limited Availability',
    visibilityHint: 'Shown publicly as Limited Availability to indicate scarce inventory.',
  },
  {
    value: 'ON_REQUEST',
    label: 'On Request',
    visibilityHint: 'Shown publicly as Availability on Request; buyers must enquire for unit status.',
  },
  {
    value: 'SOLD_OUT',
    label: 'Sold Out',
    visibilityHint: 'Marked Sold Out publicly and excluded from active booking supply.',
  },
];

function formatNumberForInput(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  return String(value);
}

const EMPTY_PROJECTS_LIST: ConfigurationEditorProjectOption[] = [];

export function ConfigurationEditorModal({
  isOpen,
  mode,
  project,
  projectsList = EMPTY_PROJECTS_LIST,
  initialConfig,
  onClose,
  onSaved,
}: ConfigurationEditorModalProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [typology, setTypology] = useState<ConfigurationTypology>('APARTMENT');
  const [bhkInput, setBhkInput] = useState<string>('');
  const [showCustomBhkInput, setShowCustomBhkInput] = useState<boolean>(false);
  const [name, setName] = useState<string>('');

  const [carpetAreaInput, setCarpetAreaInput] = useState<string>('');
  const [builtUpAreaInput, setBuiltUpAreaInput] = useState<string>('');
  const [superBuiltUpAreaInput, setSuperBuiltUpAreaInput] = useState<string>('');

  const [priceBasis, setPriceBasis] = useState<'CARPET_AREA' | 'BUILT_UP_AREA' | 'SUPER_BUILT_UP_AREA'>('CARPET_AREA');
  const [priceInput, setPriceInput] = useState<string>('');
  const [priceOnRequest, setPriceOnRequest] = useState<boolean>(false);
  const [porPriceAction, setPorPriceAction] = useState<'retain' | 'clear'>('retain');

  const [availability, setAvailability] = useState<string>('NOT_AVAILABLE');
  const [availabilityNotes, setAvailabilityNotes] = useState<string>('');

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Confirm dialogs
  const [pendingNameClearDialog, setPendingNameClearDialog] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  // Baseline snapshot for dirty detection & safe PATCH diffing (stored in state to avoid render-time ref reads)
  const [initialFormBaseline, setInitialFormBaseline] = useState<Record<string, string | boolean>>({});
  const [originalSnapshot, setOriginalSnapshot] = useState<ConfigurationOriginalSnapshot | null>(null);
  const initializedSessionKeyRef = useRef<string | null>(null);

  const activeProject = useMemo<ConfigurationEditorProjectOption | null>(() => {
    if (project) return project;
    if (selectedProjectId && projectsList.length > 0) {
      return projectsList.find((p) => p.id === selectedProjectId) ?? null;
    }
    return null;
  }, [project, projectsList, selectedProjectId]);

  const editorSessionKey = getConfigurationEditorSessionKey({
    isOpen,
    mode,
    configId: initialConfig?.id,
    projectId: project?.id ?? initialConfig?.projectId,
  });

  // Initialize form ONLY when modal opens or switches to a different target/mode — NEVER on re-renders or unstable prop references
  useEffect(() => {
    if (!isOpen || !editorSessionKey) {
      initializedSessionKeyRef.current = null;
      return;
    }

    if (initializedSessionKeyRef.current === editorSessionKey) {
      return;
    }

    initializedSessionKeyRef.current = editorSessionKey;
    setFormError(null);
    setFieldErrors({});
    setPendingNameClearDialog(null);
    setShowDiscardConfirm(false);

    if (mode === 'edit' && initialConfig) {
      const targetProjectId = project?.id || initialConfig.projectId || '';
      const resolvedProj =
        project || projectsList.find((p) => p.id === targetProjectId) || null;
      const resolvedTypology = resolveConfigurationTypology(
        initialConfig.typology,
        resolvedProj?.propertyType
      );
      const bhkFormatted =
        resolvedTypology === 'STUDIO'
          ? ''
          : formatBhkNumber(initialConfig.bedroomCount) ?? '';
      const isCustomBhk =
        bhkFormatted !== '' &&
        !(BHK_QUICK_OPTIONS as readonly string[]).includes(bhkFormatted);

      const initPriceBasis =
        initialConfig.priceBasis === 'BUILT_UP_AREA' ||
        initialConfig.priceBasis === 'SUPER_BUILT_UP_AREA'
          ? initialConfig.priceBasis
          : 'CARPET_AREA';
      const initPriceStr =
        typeof initialConfig.price === 'number' && initialConfig.price > 0
          ? initialConfig.price.toLocaleString('en-IN')
          : '';
      const initPor = Boolean(initialConfig.priceOnRequest);
      const initAvailability = normalizeAvailabilityStatus(initialConfig.availability);
      const initNotes = initialConfig.availabilityInternalNotes ?? '';
      const initCarpet = formatNumberForInput(initialConfig.carpetArea);
      const initBuiltUp = formatNumberForInput(initialConfig.builtUpArea);
      const initSuperBuiltUp = formatNumberForInput(initialConfig.superBuiltUpArea);
      const initName = initialConfig.name ?? '';

      setSelectedProjectId(targetProjectId);
      setTypology(resolvedTypology);
      setBhkInput(bhkFormatted);
      setShowCustomBhkInput(isCustomBhk);
      setName(initName);
      setCarpetAreaInput(initCarpet);
      setBuiltUpAreaInput(initBuiltUp);
      setSuperBuiltUpAreaInput(initSuperBuiltUp);
      setPriceBasis(initPriceBasis);
      setPriceInput(initPriceStr);
      setPriceOnRequest(initPor);
      setPorPriceAction('retain');
      setAvailability(initAvailability);
      setAvailabilityNotes(initNotes);

      setOriginalSnapshot({
        name: initName,
        typology: resolvedTypology,
        bedroomCount: initialConfig.bedroomCount ?? null,
        price: typeof initialConfig.price === 'number' ? initialConfig.price : 0,
        priceOnRequest: initPor,
        priceBasis: initPriceBasis,
        carpetArea: initialConfig.carpetArea ?? null,
        builtUpArea: initialConfig.builtUpArea ?? null,
        superBuiltUpArea: initialConfig.superBuiltUpArea ?? null,
        availability: initAvailability,
        availabilityInternalNotes: initNotes,
      });

      setInitialFormBaseline({
        selectedProjectId: targetProjectId,
        typology: resolvedTypology,
        bhkInput: bhkFormatted,
        name: initName,
        carpetAreaInput: initCarpet,
        builtUpAreaInput: initBuiltUp,
        superBuiltUpAreaInput: initSuperBuiltUp,
        priceBasis: initPriceBasis,
        priceInput: initPriceStr,
        priceOnRequest: initPor,
        porPriceAction: 'retain',
        availability: initAvailability,
        availabilityNotes: initNotes,
      });
    } else {
      const defaultProject = project ?? projectsList[0] ?? null;
      const defaultProjectId = defaultProject?.id ?? '';
      const defaultTypology = mapProjectPropertyTypeToDefaultTypology(
        defaultProject?.propertyType
      );

      setSelectedProjectId(defaultProjectId);
      setTypology(defaultTypology);
      setBhkInput('');
      setShowCustomBhkInput(false);
      setName('');
      setCarpetAreaInput('');
      setBuiltUpAreaInput('');
      setSuperBuiltUpAreaInput('');
      setPriceBasis('CARPET_AREA');
      setPriceInput('');
      setPriceOnRequest(false);
      setPorPriceAction('retain');
      setAvailability('NOT_AVAILABLE');
      setAvailabilityNotes('');

      setOriginalSnapshot(null);
      setInitialFormBaseline({
        selectedProjectId: defaultProjectId,
        typology: defaultTypology,
        bhkInput: '',
        name: '',
        carpetAreaInput: '',
        builtUpAreaInput: '',
        superBuiltUpAreaInput: '',
        priceBasis: 'CARPET_AREA',
        priceInput: '',
        priceOnRequest: false,
        porPriceAction: 'retain',
        availability: 'NOT_AVAILABLE',
        availabilityNotes: '',
      });
    }
  }, [isOpen, editorSessionKey, mode, initialConfig, project, projectsList]);

  // If projectsList loads asynchronously after Create modal opens in Global Directory, default the project once without wiping other fields
  useEffect(() => {
    if (!isOpen || mode !== 'create' || project || selectedProjectId !== '' || projectsList.length === 0) {
      return;
    }
    const defaultProject = projectsList[0];
    if (!defaultProject) return;
    const defaultTypology = mapProjectPropertyTypeToDefaultTypology(defaultProject.propertyType);
    setSelectedProjectId(defaultProject.id);
    setInitialFormBaseline((prev) => ({
      ...prev,
      selectedProjectId: defaultProject.id,
      ...(prev.typology === typology ? { typology: defaultTypology } : {}),
    }));
    if (initialFormBaseline.typology === typology) {
      setTypology(defaultTypology);
    }
  }, [isOpen, mode, project, selectedProjectId, projectsList, initialFormBaseline.typology, typology]);

  const currentFormSnapshot = useMemo<Record<string, string | boolean>>(
    () => ({
      selectedProjectId,
      typology,
      bhkInput,
      name,
      carpetAreaInput,
      builtUpAreaInput,
      superBuiltUpAreaInput,
      priceBasis,
      priceInput,
      priceOnRequest,
      porPriceAction,
      availability,
      availabilityNotes,
    }),
    [
      selectedProjectId,
      typology,
      bhkInput,
      name,
      carpetAreaInput,
      builtUpAreaInput,
      superBuiltUpAreaInput,
      priceBasis,
      priceInput,
      priceOnRequest,
      porPriceAction,
      availability,
      availabilityNotes,
    ]
  );

  const isDirty = useMemo(
    () =>
      Object.keys(initialFormBaseline).length > 0 &&
      hasUnsavedConfigurationChanges(initialFormBaseline, currentFormSnapshot),
    [initialFormBaseline, currentFormSnapshot]
  );

  const attemptClose = () => {
    if (isSaving) return;
    if (isDirty) {
      setShowDiscardConfirm(true);
    } else {
      onClose();
    }
  };

  // Intercept Escape key for unsaved-changes guard
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingNameClearDialog) {
          setPendingNameClearDialog(null);
          return;
        }
        if (showDiscardConfirm) {
          setShowDiscardConfirm(false);
          return;
        }
        e.preventDefault();
        if (isDirty) {
          setShowDiscardConfirm(true);
        } else if (!isSaving) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDirty, isSaving, onClose, pendingNameClearDialog, showDiscardConfirm]);

  // Live parsed measurements & pricing
  const parsedCarpet = useMemo(() => parsePositiveAreaSqft(carpetAreaInput), [carpetAreaInput]);
  const parsedBuiltUp = useMemo(() => parsePositiveAreaSqft(builtUpAreaInput), [builtUpAreaInput]);
  const parsedSuperBuiltUp = useMemo(
    () => parsePositiveAreaSqft(superBuiltUpAreaInput),
    [superBuiltUpAreaInput]
  );

  const bhkLiveValidation = useMemo(
    () => validateBhk(typology === 'STUDIO' ? null : bhkInput, { typology }),
    [bhkInput, typology]
  );

  const liveBuyerLabel = useMemo(
    () =>
      formatBuyerConfigurationLabel({
        bedroomCount: bhkLiveValidation.valid ? bhkLiveValidation.value : null,
        typology,
        name,
      }),
    [bhkLiveValidation, typology, name]
  );

  // Detect pre-existing legacy conditions in Edit mode
  const legacyConditions = useMemo(() => {
    if (mode !== 'edit' || !initialConfig) {
      return {
        hasLegacyNullBhk: false,
        hasLegacyNullCarpet: false,
        hasLegacyAreaAnomaly: false,
        messages: [] as string[],
      };
    }
    const resolvedTypology = resolveConfigurationTypology(
      initialConfig.typology,
      activeProject?.propertyType
    );
    const hasLegacyNullBhk =
      initialConfig.bedroomCount == null &&
      resolvedTypology !== 'STUDIO' &&
      resolvedTypology !== 'OTHER';
    const hasLegacyNullCarpet = initialConfig.carpetArea == null;
    const origHierarchy = validateAreaHierarchy({
      carpetArea: initialConfig.carpetArea,
      builtUpArea: initialConfig.builtUpArea,
      superBuiltUpArea: initialConfig.superBuiltUpArea,
    });
    const hasLegacyAreaAnomaly = !origHierarchy.valid;

    const messages: string[] = [];
    if (hasLegacyNullBhk) {
      messages.push('Bedroom Count is blank (legacy record) — preserved automatically unless you set one.');
    }
    if (hasLegacyNullCarpet) {
      messages.push('Carpet Area is blank (legacy record) — preserved automatically unless you enter one or switch Price Basis to Carpet Area.');
    }
    if (hasLegacyAreaAnomaly) {
      messages.push('Existing area measurements have a legacy hierarchy discrepancy — unrelated edits will still save safely.');
    }
    return { hasLegacyNullBhk, hasLegacyNullCarpet, hasLegacyAreaAnomaly, messages };
  }, [mode, initialConfig, activeProject?.propertyType]);

  // Did the user touch any area field in edit mode?
  const areasModified = useMemo(() => {
    if (mode !== 'edit') return true;
    const base = initialFormBaseline;
    return (
      carpetAreaInput.trim() !== String(base.carpetAreaInput ?? '').trim() ||
      builtUpAreaInput.trim() !== String(base.builtUpAreaInput ?? '').trim() ||
      superBuiltUpAreaInput.trim() !== String(base.superBuiltUpAreaInput ?? '').trim()
    );
  }, [mode, initialFormBaseline, carpetAreaInput, builtUpAreaInput, superBuiltUpAreaInput]);

  const liveAreaHierarchy = useMemo(
    () =>
      validateAreaHierarchy({
        carpetArea: parsedCarpet,
        builtUpArea: parsedBuiltUp,
        superBuiltUpArea: parsedSuperBuiltUp,
      }),
    [parsedCarpet, parsedBuiltUp, parsedSuperBuiltUp]
  );

  const carpetEfficiencyPct = useMemo(() => {
    if (!parsedCarpet || !parsedSuperBuiltUp || parsedCarpet > parsedSuperBuiltUp) return null;
    return Math.round((parsedCarpet / parsedSuperBuiltUp) * 100);
  }, [parsedCarpet, parsedSuperBuiltUp]);

  const parsedPriceResult = useMemo(() => {
    if (priceOnRequest && porPriceAction === 'clear') {
      return { valid: true, value: 0 };
    }
    if (priceInput.trim() === '') {
      if (priceOnRequest) return { valid: true, value: 0 };
      return { valid: false, error: 'Price is required unless Price on Request is enabled.' };
    }
    return parseIndianCurrencyPriceDetailed(priceInput);
  }, [priceInput, priceOnRequest, porPriceAction]);

  const basisAreaForLiveRate = useMemo(() => {
    if (priceBasis === 'CARPET_AREA') return parsedCarpet;
    if (priceBasis === 'BUILT_UP_AREA') return parsedBuiltUp;
    return parsedSuperBuiltUp;
  }, [priceBasis, parsedCarpet, parsedBuiltUp, parsedSuperBuiltUp]);

  const liveEffectiveRate = useMemo(() => {
    const numericPrice =
      parsedPriceResult.valid && typeof parsedPriceResult.value === 'number'
        ? parsedPriceResult.value
        : 0;
    if (numericPrice <= 0 || !basisAreaForLiveRate || basisAreaForLiveRate <= 0) return null;
    return Math.round(numericPrice / basisAreaForLiveRate);
  }, [parsedPriceResult, basisAreaForLiveRate]);

  const rateSanity = useMemo(
    () => evaluateEffectiveRateSanity(liveEffectiveRate),
    [liveEffectiveRate]
  );

  const selectedAvailabilityMeta = useMemo(
    () => AVAILABILITY_OPTIONS.find((o) => o.value === availability) ?? AVAILABILITY_OPTIONS[0],
    [availability]
  );

  const handleTypologyChange = (nextTypology: ConfigurationTypology) => {
    setTypology(nextTypology);
    if (nextTypology === 'STUDIO') {
      setBhkInput('');
      setShowCustomBhkInput(false);
    }
  };

  const handleBhkChipSelect = (chip: string) => {
    if (chip === 'STUDIO') {
      setTypology('STUDIO');
      setBhkInput('');
      setShowCustomBhkInput(false);
      return;
    }
    if (typology === 'STUDIO') {
      const fallback = mapProjectPropertyTypeToDefaultTypology(activeProject?.propertyType);
      setTypology(fallback === 'STUDIO' ? 'APARTMENT' : fallback);
    }
    if (chip === 'CUSTOM') {
      setShowCustomBhkInput(true);
      return;
    }
    setShowCustomBhkInput(false);
    setBhkInput(chip);
  };

  const performSubmit = async (confirmNameClear = false) => {
    setFormError(null);
    const nextErrors: Record<string, string> = {};

    const targetProjectId = project?.id || selectedProjectId;
    if (!targetProjectId) {
      nextErrors.projectId = 'Please select a project.';
    }

    if (name.trim().length > 120) {
      nextErrors.name = 'Configuration name must be 120 characters or fewer.';
    }

    const orig = originalSnapshot;
    const typologyChanged = mode === 'create' || (orig ? typology !== orig.typology : true);
    const bhkUntouchedLegacyNull =
      mode === 'edit' &&
      legacyConditions.hasLegacyNullBhk &&
      bhkInput.trim() === '' &&
      !typologyChanged;

    let validatedBhk: number | null = null;
    if (bhkUntouchedLegacyNull) {
      validatedBhk = null;
    } else {
      const bhkCheck = validateBhk(typology === 'STUDIO' ? null : bhkInput, { typology });
      if (!bhkCheck.valid) {
        nextErrors.bedroomCount = bhkCheck.error;
      } else {
        validatedBhk = bhkCheck.value;
      }
    }

    // Area validations
    const carpetUntouchedLegacyNull =
      mode === 'edit' &&
      legacyConditions.hasLegacyNullCarpet &&
      carpetAreaInput.trim() === '' &&
      priceBasis !== 'CARPET_AREA';

    if (carpetAreaInput.trim() !== '' && parsedCarpet === null) {
      nextErrors.carpetArea = 'Enter a valid positive number for Carpet Area (sq.ft.).';
    } else if (carpetAreaInput.trim() === '' && !carpetUntouchedLegacyNull) {
      nextErrors.carpetArea = 'Carpet Area is required and must be greater than 0.';
    }

    if (builtUpAreaInput.trim() !== '' && parsedBuiltUp === null) {
      nextErrors.builtUpArea = 'Enter a valid positive number for Built-up Area (sq.ft.).';
    } else if (priceBasis === 'BUILT_UP_AREA' && parsedBuiltUp === null) {
      nextErrors.builtUpArea = 'Built-up Area is required when Price Basis is Built-up Area.';
    }

    if (superBuiltUpAreaInput.trim() !== '' && parsedSuperBuiltUp === null) {
      nextErrors.superBuiltUpArea = 'Enter a valid positive number for Super Built-up Area (sq.ft.).';
    } else if (priceBasis === 'SUPER_BUILT_UP_AREA' && parsedSuperBuiltUp === null) {
      nextErrors.superBuiltUpArea = 'Super Built-up Area is required when Price Basis is Super Built-up Area.';
    }

    // Area hierarchy check: enforced on create and whenever staff edits any area field
    if ((mode === 'create' || areasModified) && !liveAreaHierarchy.valid) {
      if (liveAreaHierarchy.errors.builtUpArea) {
        nextErrors.builtUpArea = liveAreaHierarchy.errors.builtUpArea;
      }
      if (liveAreaHierarchy.errors.superBuiltUpArea) {
        nextErrors.superBuiltUpArea = liveAreaHierarchy.errors.superBuiltUpArea;
      }
      if (liveAreaHierarchy.errors.carpetArea) {
        nextErrors.carpetArea = liveAreaHierarchy.errors.carpetArea;
      }
    }

    // Price validation
    const explicitClearPrice = priceOnRequest && porPriceAction === 'clear';
    let finalPriceForPayload: number | undefined;
    if (explicitClearPrice) {
      finalPriceForPayload = 0;
    } else if (priceInput.trim() === '') {
      if (priceOnRequest) {
        finalPriceForPayload = mode === 'create' ? 0 : undefined;
      } else {
        nextErrors.price = 'Price is required unless Price on Request is enabled.';
      }
    } else {
      const check = parseIndianCurrencyPriceDetailed(priceInput);
      if (!check.valid || check.value === undefined) {
        nextErrors.price = check.error || 'Enter a valid positive price (e.g. 85,00,000 or 1.25 Cr).';
      } else {
        finalPriceForPayload = check.value;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError('Please review the highlighted fields before saving.');
      return;
    }

    setFieldErrors({});

    if (mode === 'edit' && initialConfig && orig) {
      // Check intentional name clear safeguard
      const clearCheck = confirmIntentionalNameClear(orig.name, name, confirmNameClear);
      if (clearCheck.requiresConfirmation) {
        setPendingNameClearDialog({
          title: clearCheck.title,
          message: clearCheck.message,
        });
        return;
      }

      const patchResult = buildConfigurationPatchPayload({
        originalName: orig.name,
        currentName: name,
        original: orig,
        typology,
        bedroomCount: validatedBhk,
        price: finalPriceForPayload,
        clearPrice: explicitClearPrice,
        priceOnRequest,
        priceBasis,
        carpetArea: parsedCarpet,
        builtUpArea: parsedBuiltUp,
        superBuiltUpArea: parsedSuperBuiltUp,
        availability,
        availabilityInternalNotes: availabilityNotes,
        confirmNameClear,
      });

      if (patchResult.requiresClearConfirmation) {
        setPendingNameClearDialog({
          title: 'Clear Configuration Label?',
          message: `This will permanently clear the existing configuration label "${patchResult.originalName}" and leave it blank. Do you want to continue?`,
        });
        return;
      }

      if (patchResult.changedFields.length === 0) {
        onClose();
        return;
      }

      try {
        setIsSaving(true);
        const res = await fetch(
          `/api/projects/${targetProjectId}/configurations/${initialConfig.id}`,
          {
            method: 'PATCH',
            headers: {
              ...getAdminHeaders(),
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(patchResult.payload),
          }
        );

        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
          throw new Error(data.error || data.message || 'Failed to update configuration.');
        }

        onSaved(data, 'edit');
        onClose();
      } catch (err: any) {
        setFormError(err.message || 'Failed to update configuration.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    // CREATE mode
    try {
      setIsSaving(true);
      const createPayload = {
        name: name.trim(),
        typology,
        bedroomCount: validatedBhk,
        price: finalPriceForPayload ?? 0,
        priceOnRequest,
        priceBasis,
        carpetArea: parsedCarpet,
        builtUpArea: parsedBuiltUp,
        superBuiltUpArea: parsedSuperBuiltUp,
        availability,
        availabilityInternalNotes: availabilityNotes.trim() || null,
      };

      const res = await fetch(`/api/projects/${targetProjectId}/configurations`, {
        method: 'POST',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(createPayload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.error || data.message || 'Failed to create configuration.');
      }

      onSaved(data, 'create');
      onClose();
    } catch (err: any) {
      setFormError(err.message || 'Failed to create configuration.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const isEffectiveProjectPor = Boolean(activeProject?.priceOnRequest);
  const existingPositivePriceInEdit =
    mode === 'edit' &&
    typeof originalSnapshot?.price === 'number' &&
    originalSnapshot.price > 0;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-neutral-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
        onClick={attemptClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="config-editor-modal-title"
      >
        <div
          className="bg-white rounded-2xl border border-neutral-200 max-w-2xl w-full shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-neutral-200 bg-neutral-50/70 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-900 text-white shrink-0">
                  <Layers className="h-3.5 w-3.5" />
                </span>
                <h3
                  id="config-editor-modal-title"
                  className="text-base font-bold text-neutral-900 font-display truncate"
                >
                  {mode === 'edit' ? 'Edit Configuration' : 'Create Configuration'}
                </h3>
              </div>
              <p className="text-xs text-neutral-500 font-body mt-1 truncate">
                {activeProject ? (
                  <>
                    Project: <span className="font-semibold text-neutral-700">{activeProject.name}</span>
                  </>
                ) : (
                  'Configure structured typology, bedroom count, measurements, valuation, and availability.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={attemptClose}
              aria-label="Close configuration editor"
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/70 transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable Form Body */}
          <form
            id="unified-config-editor-form"
            onSubmit={(e) => {
              e.preventDefault();
              void performSubmit(false);
            }}
            className="overflow-y-auto px-6 py-5 space-y-6 flex-1"
            noValidate
          >
            {/* Top Error Banner */}
            {formError && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-body">
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Legacy Data Preservation Notice (Edit Mode) */}
            {legacyConditions.messages.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-display font-bold">
                  <Info className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Legacy Record Safeguard Active</span>
                </div>
                <ul className="text-xs font-body text-amber-800 space-y-1 pl-6 list-disc">
                  {legacyConditions.messages.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Project Picker (Global Directory Create Mode only) */}
            {mode === 'create' && !project && (
              <div className="space-y-1.5">
                <label className="block text-xs font-display font-semibold text-neutral-700">
                  Target Project <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Building2 className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={selectedProjectId}
                    disabled={projectsList.length === 0}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedProjectId(nextId);
                      const proj = projectsList.find((p) => p.id === nextId);
                      if (proj) {
                        const mapped = mapProjectPropertyTypeToDefaultTypology(proj.propertyType);
                        setTypology(mapped);
                        if (mapped === 'STUDIO') {
                          setBhkInput('');
                          setShowCustomBhkInput(false);
                        }
                      }
                    }}
                    className={`w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.projectId ? 'border-rose-400' : 'border-neutral-200'
                    } bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-body text-neutral-900 disabled:opacity-60 disabled:cursor-not-allowed`}
                  >
                    <option value="">
                      {projectsList.length === 0 ? 'No projects available' : 'Select a project...'}
                    </option>
                    {projectsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {projectsList.length === 0 && !fieldErrors.projectId && (
                  <p className="text-xs text-amber-700 font-body">
                    Create or load a project first before adding a configuration.
                  </p>
                )}
                {fieldErrors.projectId && (
                  <p className="text-xs text-rose-600 font-body">{fieldErrors.projectId}</p>
                )}
              </div>
            )}

            {/* SECTION 1: UNIT IDENTITY */}
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                  1. Unit Identity
                </h4>
                <div className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-neutral-900 bg-neutral-100 px-2.5 py-1 rounded-lg border border-neutral-200/80">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  <span>Buyer Label: {liveBuyerLabel}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Typology <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={typology}
                    onChange={(e) => handleTypologyChange(e.target.value as ConfigurationTypology)}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-body text-neutral-900 transition"
                  >
                    {CONFIGURATION_TYPOLOGY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Variant / Config Label{' '}
                    <span className="text-neutral-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Sky Residence, Corner Unit, Type A"
                    maxLength={120}
                    className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.name ? 'border-rose-400' : 'border-neutral-200'
                    } bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-body text-neutral-900 transition`}
                  />
                  {fieldErrors.name ? (
                    <p className="text-xs text-rose-600 font-body mt-1">{fieldErrors.name}</p>
                  ) : (
                    <p className="text-[11px] text-neutral-400 font-body mt-1">
                      Leave blank if no custom marketing label is needed.
                    </p>
                  )}
                </div>
              </div>

              {/* BHK Quick-Select Chips + Optional Custom Decimal Input */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-display font-semibold text-neutral-700">
                    Bedroom Count (BHK){' '}
                    {typology === 'STUDIO' ? (
                      <span className="text-neutral-400 font-normal">(Not applicable for Studio)</span>
                    ) : typology === 'OTHER' ? (
                      <span className="text-neutral-400 font-normal">(Optional for Other)</span>
                    ) : (
                      <span className="text-rose-500">*</span>
                    )}
                  </label>
                  {typology === 'OTHER' && bhkInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setBhkInput('');
                        setShowCustomBhkInput(false);
                      }}
                      className="text-[11px] font-display font-medium text-neutral-500 hover:text-neutral-800 underline"
                    >
                      Clear BHK
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleBhkChipSelect('STUDIO')}
                    className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-display font-semibold border transition ${
                      typology === 'STUDIO'
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    Studio
                  </button>
                  {BHK_QUICK_OPTIONS.map((opt) => {
                    const isSelected = typology !== 'STUDIO' && !showCustomBhkInput && bhkInput === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleBhkChipSelect(opt)}
                        className={`px-3 py-2 min-h-[40px] min-w-[44px] rounded-lg text-xs font-mono font-semibold border transition tabular-nums ${
                          isSelected
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => handleBhkChipSelect('CUSTOM')}
                    className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-display font-semibold border transition ${
                      showCustomBhkInput && typology !== 'STUDIO'
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    Custom
                  </button>
                </div>

                {typology === 'STUDIO' ? (
                  <p className="text-[11px] text-neutral-500 font-body">
                    Studio configurations store a blank BHK count and always display as &ldquo;Studio&rdquo;. Select a BHK chip above to switch to an Apartment.
                  </p>
                ) : showCustomBhkInput ? (
                  <div className="pt-1">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={bhkInput}
                      onChange={(e) => setBhkInput(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      placeholder="e.g. 5.5, 6, 6.5 (0.5 increments)"
                      className={`w-full sm:w-64 px-3 py-2.5 min-h-[44px] rounded-xl border ${
                        fieldErrors.bedroomCount ? 'border-rose-400' : 'border-neutral-200'
                      } bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-mono tabular-nums text-neutral-900`}
                    />
                  </div>
                ) : null}

                {fieldErrors.bedroomCount && (
                  <p className="text-xs text-rose-600 font-body">{fieldErrors.bedroomCount}</p>
                )}
              </div>
            </section>

            {/* SECTION 2: AREA SPECIFICATIONS */}
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                  2. Area Specifications (sq.ft.)
                </h4>
                {carpetEfficiencyPct !== null && (
                  <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                    Carpet Efficiency: {carpetEfficiencyPct}%
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {/* Carpet Area */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-display font-semibold text-neutral-700">
                      Carpet Area{' '}
                      {!(mode === 'edit' && legacyConditions.hasLegacyNullCarpet && priceBasis !== 'CARPET_AREA') && (
                        <span className="text-rose-500">*</span>
                      )}
                    </label>
                    {priceBasis === 'CARPET_AREA' && (
                      <span className="text-[10px] font-display font-bold uppercase tracking-wider text-neutral-900">
                        Price Basis
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={carpetAreaInput}
                    onChange={(e) => setCarpetAreaInput(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="e.g. 1,045"
                    className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.carpetArea
                        ? 'border-rose-400 bg-rose-50/30'
                        : priceBasis === 'CARPET_AREA'
                        ? 'border-neutral-400 bg-white'
                        : 'border-neutral-200 bg-neutral-50'
                    } focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-mono tabular-nums text-neutral-900 transition`}
                  />
                  {fieldErrors.carpetArea && (
                    <p className="text-[11px] text-rose-600 font-body mt-1">{fieldErrors.carpetArea}</p>
                  )}
                </div>

                {/* Built-up Area */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-display font-semibold text-neutral-700">
                      Built-up Area{' '}
                      {priceBasis === 'BUILT_UP_AREA' && <span className="text-rose-500">*</span>}
                    </label>
                    {priceBasis === 'BUILT_UP_AREA' && (
                      <span className="text-[10px] font-display font-bold uppercase tracking-wider text-neutral-900">
                        Price Basis
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={builtUpAreaInput}
                    onChange={(e) => setBuiltUpAreaInput(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="e.g. 1,210"
                    className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.builtUpArea
                        ? 'border-rose-400 bg-rose-50/30'
                        : priceBasis === 'BUILT_UP_AREA'
                        ? 'border-neutral-400 bg-white'
                        : 'border-neutral-200 bg-neutral-50'
                    } focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-mono tabular-nums text-neutral-900 transition`}
                  />
                  {fieldErrors.builtUpArea && (
                    <p className="text-[11px] text-rose-600 font-body mt-1">{fieldErrors.builtUpArea}</p>
                  )}
                </div>

                {/* Super Built-up Area */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-display font-semibold text-neutral-700">
                      Super Built-up{' '}
                      {priceBasis === 'SUPER_BUILT_UP_AREA' && (
                        <span className="text-rose-500">*</span>
                      )}
                    </label>
                    {priceBasis === 'SUPER_BUILT_UP_AREA' && (
                      <span className="text-[10px] font-display font-bold uppercase tracking-wider text-neutral-900">
                        Price Basis
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={superBuiltUpAreaInput}
                    onChange={(e) => setSuperBuiltUpAreaInput(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="e.g. 1,420"
                    className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.superBuiltUpArea
                        ? 'border-rose-400 bg-rose-50/30'
                        : priceBasis === 'SUPER_BUILT_UP_AREA'
                        ? 'border-neutral-400 bg-white'
                        : 'border-neutral-200 bg-neutral-50'
                    } focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-mono tabular-nums text-neutral-900 transition`}
                  />
                  {fieldErrors.superBuiltUpArea && (
                    <p className="text-[11px] text-rose-600 font-body mt-1">
                      {fieldErrors.superBuiltUpArea}
                    </p>
                  )}
                </div>
              </div>

              {/* Live Area Hierarchy Warning */}
              {!liveAreaHierarchy.valid && (
                <div
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs font-body ${
                    mode === 'edit' && !areasModified
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-display font-semibold">
                      Area hierarchy check (Carpet ≤ Built-up ≤ Super Built-up)
                    </p>
                    {liveAreaHierarchy.messages.map((msg, idx) => (
                      <p key={idx}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* SECTION 3: PRICING & VALUATION */}
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                  3. Pricing &amp; Valuation
                </h4>
                {isEffectiveProjectPor && (
                  <span className="text-[11px] font-display font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    Parent Project is Price on Request
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Price Basis <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={priceBasis}
                    onChange={(e) =>
                      setPriceBasis(
                        e.target.value as 'CARPET_AREA' | 'BUILT_UP_AREA' | 'SUPER_BUILT_UP_AREA'
                      )
                    }
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-body text-neutral-900 transition"
                  >
                    <option value="CARPET_AREA">Carpet Area</option>
                    <option value="BUILT_UP_AREA">Built-up Area</option>
                    <option value="SUPER_BUILT_UP_AREA">Super Built-up Area</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-display font-semibold text-neutral-700">
                      {priceOnRequest ? 'Internal Reference Price (₹)' : 'Total Price (₹ INR)'}{' '}
                      {!priceOnRequest && <span className="text-rose-500">*</span>}
                    </label>
                    {parsedPriceResult.valid &&
                      typeof parsedPriceResult.value === 'number' &&
                      parsedPriceResult.value > 0 && (
                        <span className="text-xs font-mono font-semibold text-neutral-700 tabular-nums">
                          {formatInrCompact(parsedPriceResult.value)}
                        </span>
                      )}
                  </div>
                  <input
                    type="text"
                    value={priceOnRequest && porPriceAction === 'clear' ? '' : priceInput}
                    disabled={priceOnRequest && porPriceAction === 'clear'}
                    onChange={(e) => {
                      setPriceInput(e.target.value);
                      if (porPriceAction === 'clear') setPorPriceAction('retain');
                    }}
                    placeholder={
                      priceOnRequest
                        ? 'Optional internal ref (e.g. 85,00,000 or 1.25 Cr)'
                        : 'e.g. 85,00,000 or 85L or 1.25 Cr'
                    }
                    className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl border ${
                      fieldErrors.price ? 'border-rose-400 bg-rose-50/30' : 'border-neutral-200 bg-neutral-50'
                    } focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-mono tabular-nums text-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-400 transition`}
                  />
                  {fieldErrors.price ? (
                    <p className="text-[11px] text-rose-600 font-body mt-1">{fieldErrors.price}</p>
                  ) : mode === 'edit' &&
                    priceOnRequest &&
                    existingPositivePriceInEdit &&
                    porPriceAction === 'retain' &&
                    priceInput.trim() === '' ? (
                    <p className="text-[11px] text-amber-700 font-body mt-1">
                      Leaving this blank keeps the stored reference price (
                      {formatInrCompact(originalSnapshot?.price ?? 0)}). Select &ldquo;Clear stored
                      price&rdquo; below to reset it to ₹0.
                    </p>
                  ) : (
                    <p className="text-[11px] text-neutral-400 font-body mt-1">
                      Accepts exact INR (85,00,000) or shorthand (85L, 1.25 Cr).
                    </p>
                  )}
                </div>
              </div>

              {/* Live Calculation Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80">
                <div>
                  <span className="block text-[10px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    {priceOnRequest || isEffectiveProjectPor ? 'Public Display' : 'Formatted Price'}
                  </span>
                  <span className="block text-sm font-display font-bold text-neutral-900 mt-0.5 tabular-nums">
                    {priceOnRequest || isEffectiveProjectPor
                      ? 'Price on Request'
                      : parsedPriceResult.valid &&
                        typeof parsedPriceResult.value === 'number' &&
                        parsedPriceResult.value > 0
                      ? formatInrCompact(parsedPriceResult.value)
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    Effective Rate
                  </span>
                  <span className="block text-sm font-mono font-bold text-neutral-900 mt-0.5 tabular-nums">
                    {liveEffectiveRate
                      ? `₹${liveEffectiveRate.toLocaleString('en-IN')}/sq.ft.`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    Calculation Basis
                  </span>
                  <span className="block text-xs font-body font-medium text-neutral-700 mt-1">
                    {formatPriceBasisLabel(priceBasis)}
                    {basisAreaForLiveRate ? ` (${formatIndianSqft(basisAreaForLiveRate)} sq.ft.)` : ''}
                  </span>
                </div>
              </div>

              {/* Non-blocking Rate Sanity Warning */}
              {rateSanity.warning && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-body">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-display font-semibold">Rate Sanity Check (Advisory Only)</p>
                    <p className="mt-0.5">{rateSanity.warning}</p>
                  </div>
                </div>
              )}

              {/* Price on Request Toggle & Explicit Internal Reference Price Control */}
              <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={priceOnRequest}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      setPriceOnRequest(nextChecked);
                      if (!nextChecked) {
                        setPorPriceAction('retain');
                      }
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                  />
                  <div>
                    <span className="text-xs font-display font-bold text-neutral-900 block">
                      Mark Configuration as Price on Request
                    </span>
                    <span className="text-xs text-neutral-500 font-body block mt-0.5">
                      Public buyers see &ldquo;Price on Request&rdquo; and never see internal pricing or per-sq.ft. rates.
                    </span>
                  </div>
                </label>

                {priceOnRequest && (existingPositivePriceInEdit || priceInput.trim() !== '') && (
                  <div className="pl-7 pt-2 border-t border-neutral-200/80 space-y-2">
                    <p className="text-[11px] font-display font-semibold text-neutral-600">
                      Internal Reference Price Handling
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <label className="flex items-center gap-2 text-xs font-body text-neutral-800 cursor-pointer px-3 py-2 rounded-lg border border-neutral-200 bg-white flex-1">
                        <input
                          type="radio"
                          name="porPriceAction"
                          checked={porPriceAction === 'retain'}
                          onChange={() => setPorPriceAction('retain')}
                          className="text-neutral-900 focus:ring-neutral-900"
                        />
                        <span>Retain staff-only reference price</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs font-body text-neutral-800 cursor-pointer px-3 py-2 rounded-lg border border-neutral-200 bg-white flex-1">
                        <input
                          type="radio"
                          name="porPriceAction"
                          checked={porPriceAction === 'clear'}
                          onChange={() => setPorPriceAction('clear')}
                          className="text-neutral-900 focus:ring-neutral-900"
                        />
                        <span>Clear stored price (set to ₹0)</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* SECTION 4: AVAILABILITY */}
            <section className="space-y-4">
              <div className="border-b border-neutral-100 pb-2">
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                  4. Availability &amp; Verification
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Availability Status
                  </label>
                  <select
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value)}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-sm font-body text-neutral-900 transition"
                  >
                    {AVAILABILITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-neutral-500 font-body mt-1.5 flex items-start gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-neutral-400 shrink-0 mt-0.5" />
                    <span>{selectedAvailabilityMeta.visibilityHint}</span>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-display font-semibold text-neutral-700 mb-1.5">
                    Internal Verification Notes{' '}
                    <span className="text-neutral-400 font-normal">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={availabilityNotes}
                    onChange={(e) => setAvailabilityNotes(e.target.value)}
                    placeholder="e.g. Verified with developer sales desk on call..."
                    maxLength={500}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white focus:border-neutral-900 focus:outline-hidden text-xs font-body text-neutral-900 resize-none transition"
                  />
                </div>
              </div>
            </section>
          </form>

          {/* Sticky Modal Footer */}
          <div className="px-6 py-4 border-t border-neutral-200 bg-neutral-50/70 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-neutral-500 font-body hidden sm:inline">
              {mode === 'edit'
                ? isDirty
                  ? 'Only modified fields will be updated.'
                  : 'No changes made yet.'
                : 'Floor plans can be uploaded immediately after saving.'}
            </span>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={attemptClose}
                disabled={isSaving}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 text-xs font-display font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="unified-config-editor-form"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:bg-neutral-300 text-white text-xs font-display font-semibold transition shadow-xs"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{mode === 'edit' ? 'Saving...' : 'Creating...'}</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    <span>{mode === 'edit' ? 'Save Changes' : 'Create Configuration'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Intentional Name Clear Confirmation Dialog */}
      {pendingNameClearDialog && (
        <div className="fixed inset-0 z-[60]">
          <AdminConfirmDialog
            isOpen={true}
            title={pendingNameClearDialog.title}
            message={pendingNameClearDialog.message}
            confirmLabel="Clear Label & Save"
            cancelLabel="Keep Label"
            isDestructive={false}
            isLoading={isSaving}
            onCancel={() => setPendingNameClearDialog(null)}
            onConfirm={() => {
              setPendingNameClearDialog(null);
              void performSubmit(true);
            }}
          />
        </div>
      )}

      {/* Unsaved Changes Confirmation Dialog */}
      {showDiscardConfirm && (
        <div className="fixed inset-0 z-[60]">
          <AdminConfirmDialog
            isOpen={true}
            title="Discard Unsaved Changes?"
            message="You have unsaved edits in this configuration. Closing now will discard those changes."
            confirmLabel="Discard Changes"
            cancelLabel="Continue Editing"
            isDestructive={true}
            onCancel={() => setShowDiscardConfirm(false)}
            onConfirm={() => {
              setShowDiscardConfirm(false);
              onClose();
            }}
          />
        </div>
      )}
    </>
  );
}
