'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  safeFetchJson,
  getSafeApiErrorTitle,
  type SafeApiErrorCategory,
} from '@/src/lib/safeApiFetch';
import {
  Building2,
  Home,
  IndianRupee,
  UserCheck,
  ArrowLeft,
  Save,
  MapPin,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import {
  LocationMapPicker,
  CanonicalLocationOption,
} from '@/src/components/admin/maps/LocationMapPicker';
import type { PropertyType } from '@/src/domain/projects/entities';
import type { ConfigurationTypology } from '@/src/domain/projects/typology';
import {
  formatNullableNumberForInput,
  parseNullableNonNegativeFloatInput,
} from '@/src/domain/properties/structuralSpecsValidation';
import { AdminListingStructuralSpecsSection } from '@/src/components/admin/listings/AdminListingStructuralSpecsSection';
import { AdminListingFurnishingsManager } from '@/src/components/admin/listings/AdminListingFurnishingsManager';
import {
  ADMIN_FACING_OPTIONS,
  ADMIN_FLOOR_CATEGORY_OPTIONS,
  ADMIN_FURNISHING_OPTIONS,
  ADMIN_POSSESSION_OPTIONS_RENTAL,
  ADMIN_PROPERTY_TYPE_OPTIONS,
  type ListingFormFieldErrors,
  type StructuralSpecsFormState,
  createEmptyStructuralSpecsState,
  getAllowedTypologyOptions,
  isBhkApplicable,
  isPlotAreaVisible,
  parseAndValidateStructuralSpecsForm,
  reconcileTypologyForPropertyType,
  structuralSpecsFromAdminDto,
  validateAreasFormClient,
  validateBhkAndConfigurationClient,
} from '@/src/components/admin/listings/listingFormTypes';

interface ProjectConfigOption {
  id: string;
  name?: string | null;
  bedroomCount?: number | null;
  typology?: string | null;
  carpetArea?: number | null;
}

interface InitialGeographySnapshot {
  isLinkedProject: boolean;
  projectId: string;
  projectConfigurationId: string;
  locationId: string;
  latitude: number | null;
  longitude: number | null;
  customProjectDisplay: string;
  hadLegacyNullCarpetArea: boolean;
  existingCarpetArea: number | null;
}

export default function EditRentalListingPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCategory, setErrorCategory] = useState<SafeApiErrorCategory | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ListingFormFieldErrors>({});
  const [projects, setProjects] = useState<any[]>([]);
  const [projectConfigs, setProjectConfigs] = useState<ProjectConfigOption[]>([]);
  const [locations, setLocations] = useState<CanonicalLocationOption[]>([]);
  const [legacyWarnings, setLegacyWarnings] = useState<string[]>([]);
  const snapshotRef = useRef<InitialGeographySnapshot | null>(null);

  // Geography & Association
  const [isLinkedProject, setIsLinkedProject] = useState(true);
  const [projectId, setProjectId] = useState<string>('');
  const [projectConfigurationId, setProjectConfigurationId] = useState<string>('');
  const [locationId, setLocationId] = useState<string>('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [customProjectDisplay, setCustomProjectDisplay] = useState('');

  // Property Classification & Areas
  const [propertyType, setPropertyType] = useState<PropertyType>('APARTMENT');
  const [typology, setTypology] = useState<ConfigurationTypology>('APARTMENT');
  const [configuration, setConfiguration] = useState('');
  const [bedroomCount, setBedroomCount] = useState<string>('');
  const [carpetArea, setCarpetArea] = useState<string>('');
  const [builtUpArea, setBuiltUpArea] = useState<string>('');
  const [superBuiltUpArea, setSuperBuiltUpArea] = useState<string>('');
  const [plotArea, setPlotArea] = useState<string>('');

  // Migration 0021 Structural Specifications
  const [structuralSpecs, setStructuralSpecs] = useState<StructuralSpecsFormState>(
    createEmptyStructuralSpecsState()
  );

  // Rental Financial Details
  const [monthlyRent, setMonthlyRent] = useState<string>('');
  const [maintenance, setMaintenance] = useState<string>('');
  const [securityDeposit, setSecurityDeposit] = useState<string>('');

  // Qualitative Specs & Lease Terms
  const [furnishing, setFurnishing] = useState<string>('');
  const [facing, setFacing] = useState<string>('UNKNOWN');
  const [floorCategory, setFloorCategory] = useState<string>('');
  const [possession, setPossession] = useState<string>('READY');
  const [availabilityDate, setAvailabilityDate] = useState('');
  const [leaseDuration, setLeaseDuration] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [description, setDescription] = useState('');

  // Ownership & Identity
  const [listingPartyType, setListingPartyType] = useState<'OWNER' | 'LISTING_PARTNER'>('OWNER');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [brokerName, setBrokerName] = useState('');
  const [brokerPhone, setBrokerPhone] = useState('');
  const [brokerEmail, setBrokerEmail] = useState('');
  const [privatePhone, setPrivatePhone] = useState('');
  const [privateEmail, setPrivateEmail] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [source, setSource] = useState('');
  const [crmId, setCrmId] = useState('');

  const isPlot = propertyType === 'PLOT';
  const showBhk = isBhkApplicable(propertyType, typology);
  const showPlotArea = isPlotAreaVisible(propertyType, typology);
  const allowedTypologies = getAllowedTypologyOptions(propertyType);

  const clearFieldError = (field: keyof ListingFormFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        setInitialLoading(true);
        setLoadError(null);
        const [listingRes, projRes, locRes] = await Promise.all([
          safeFetchJson<any>(`/api/rent/${id}`, { headers: getAdminHeaders() }),
          safeFetchJson<any>('/api/projects?limit=100', { headers: getAdminHeaders() }),
          safeFetchJson<any>('/api/locations', { headers: getAdminHeaders() }),
        ]);

        if (!listingRes.ok || !listingRes.data?.data) {
          setErrorCategory(listingRes.errorCategory ?? 'server');
          setLoadError(listingRes.error || 'Failed to load rental listing for editing');
          return;
        }

        const l = listingRes.data.data;

        if (projRes.ok && projRes.data) {
          setProjects(projRes.data.data || []);
        }

        if (locRes.ok && locRes.data) {
          const locJson = locRes.data;
          setLocations(Array.isArray(locJson) ? locJson : locJson.data || []);
        }

        const linked = Boolean(l.projectId || l.project?.id);
        const initProjId = l.projectId || l.project?.id || '';
        const initProjConfigId = l.projectConfigurationId || '';
        const initLocId = l.locationId || l.location?.id || '';
        const initLat =
          l.latitude !== undefined && l.latitude !== null ? Number(l.latitude) : null;
        const initLng =
          l.longitude !== undefined && l.longitude !== null ? Number(l.longitude) : null;
        const initCustomProj = l.customProjectDisplay ?? '';
        const initCarpetNum =
          l.carpetArea !== undefined && l.carpetArea !== null ? Number(l.carpetArea) : null;
        const loadedType = (l.propertyType || 'APARTMENT') as PropertyType;
        const loadedTypology = reconcileTypologyForPropertyType(
          loadedType,
          (l.typology || 'APARTMENT') as ConfigurationTypology
        );

        snapshotRef.current = {
          isLinkedProject: linked,
          projectId: initProjId,
          projectConfigurationId: initProjConfigId,
          locationId: initLocId,
          latitude: initLat,
          longitude: initLng,
          customProjectDisplay: initCustomProj,
          hadLegacyNullCarpetArea: loadedType !== 'PLOT' && initCarpetNum === null,
          existingCarpetArea: initCarpetNum,
        };

        setLegacyWarnings(Array.isArray(l.legacyWarnings) ? l.legacyWarnings : []);
        setIsLinkedProject(linked);
        setProjectId(initProjId);
        setProjectConfigurationId(initProjConfigId);
        setLocationId(initLocId);
        setLatitude(initLat);
        setLongitude(initLng);
        setCustomProjectDisplay(initCustomProj);

        setPropertyType(loadedType);
        setTypology(loadedTypology);
        setConfiguration(l.configuration ?? '');
        setBedroomCount(formatNullableNumberForInput(l.bedroomCount));
        setCarpetArea(formatNullableNumberForInput(l.carpetArea));
        setBuiltUpArea(formatNullableNumberForInput(l.builtUpArea));
        setSuperBuiltUpArea(formatNullableNumberForInput(l.superBuiltUpArea));
        setPlotArea(formatNullableNumberForInput(l.plotArea));
        setStructuralSpecs(structuralSpecsFromAdminDto(l));

        setMonthlyRent(formatNullableNumberForInput(l.monthlyRent));
        setMaintenance(formatNullableNumberForInput(l.maintenance));
        setSecurityDeposit(formatNullableNumberForInput(l.securityDeposit));

        setFurnishing(l.furnishing ?? '');
        setFacing(l.facing || 'UNKNOWN');
        setFloorCategory(l.floorCategory ?? '');
        setPossession(l.possession || 'READY');
        setAvailabilityDate(l.availabilityDate ? String(l.availabilityDate).split('T')[0] : '');
        setLeaseDuration(l.leaseDuration ?? '');
        setNoticePeriod(l.noticePeriod ?? '');
        setDescription(l.description ?? '');

        setListingPartyType(l.listingPartyType || 'OWNER');
        setOwnerName(l.ownerName ?? '');
        setOwnerPhone(l.ownerPhone ?? '');
        setOwnerEmail(l.ownerEmail ?? '');
        setBrokerName(l.brokerName ?? '');
        setBrokerPhone(l.brokerPhone ?? '');
        setBrokerEmail(l.brokerEmail ?? '');
        setPrivatePhone(l.privatePhone ?? '');
        setPrivateEmail(l.privateEmail ?? '');
        setInternalNotes(l.internalNotes ?? '');
        setSource(l.source ?? '');
        setCrmId(l.crmId ?? '');
      } catch (err: any) {
        setErrorCategory('network');
        setLoadError(err.message || 'Error fetching rental details');
      } finally {
        setInitialLoading(false);
      }
    };

    if (id) {
      fetchData();
    }
  }, [id]);

  useEffect(() => {
    if (!isLinkedProject || !projectId) {
      setProjectConfigs([]);
      return;
    }

    let cancelled = false;
    async function loadProjectConfigs() {
      const res = await safeFetchJson<any>(`/api/projects/${projectId}`, {
        headers: getAdminHeaders(),
      });
      if (cancelled) return;
      const cfgs = Array.isArray(res.data?.data?.configurations)
        ? res.data.data.configurations
        : [];
      setProjectConfigs(cfgs);
    }

    loadProjectConfigs();
    return () => {
      cancelled = true;
    };
  }, [isLinkedProject, projectId]);

  const handlePropertyTypeChange = (nextType: PropertyType) => {
    setPropertyType(nextType);
    const nextTypology = reconcileTypologyForPropertyType(nextType, typology);
    setTypology(nextTypology);
    if (nextType === 'PLOT') {
      setBedroomCount('');
    }
    setFieldErrors({});
  };

  const handleTypologyChange = (nextTypology: ConfigurationTypology) => {
    setTypology(nextTypology);
    if (nextTypology === 'STUDIO') {
      setBedroomCount('');
    }
    clearFieldError('typology');
    clearFieldError('bedroomCount');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCategory(null);

    const snap = snapshotRef.current;
    const nextErrors: ListingFormFieldErrors = {};
    const messages: string[] = [];

    const bhkRes = validateBhkAndConfigurationClient({
      propertyType,
      typology,
      bedroomCountRaw: bedroomCount,
      configurationRaw: configuration,
    });
    if (!bhkRes.valid) {
      Object.assign(nextErrors, bhkRes.fieldErrors);
      messages.push(...bhkRes.errors);
    }

    const areasRes = validateAreasFormClient({
      propertyType,
      typology,
      carpetAreaRaw: carpetArea,
      builtUpAreaRaw: builtUpArea,
      superBuiltUpAreaRaw: superBuiltUpArea,
      plotAreaRaw: plotArea,
      allowLegacyNullCarpetArea: snap?.hadLegacyNullCarpetArea ?? false,
      existingCarpetArea: snap?.existingCarpetArea ?? null,
    });
    if (!areasRes.valid) {
      Object.assign(nextErrors, areasRes.fieldErrors);
      messages.push(...areasRes.errors);
    }

    const specsRes = parseAndValidateStructuralSpecsForm(propertyType, structuralSpecs);
    if (!specsRes.valid) {
      Object.assign(nextErrors, specsRes.fieldErrors);
      messages.push(...specsRes.errors);
    }

    const rentNum = parseFloat(monthlyRent);
    if (isNaN(rentNum) || rentNum <= 0) {
      nextErrors.monthlyRent = 'A valid positive monthly rent is required.';
      messages.push(nextErrors.monthlyRent);
    }

    const maintParsed = parseNullableNonNegativeFloatInput(maintenance, 'Monthly Maintenance');
    if (!maintParsed.ok && maintParsed.error) {
      nextErrors.maintenance = maintParsed.error;
      messages.push(maintParsed.error);
    }

    const depParsed = parseNullableNonNegativeFloatInput(securityDeposit, 'Security Deposit');
    if (!depParsed.ok && depParsed.error) {
      nextErrors.securityDeposit = depParsed.error;
      messages.push(depParsed.error);
    }

    const geographyChanged =
      !snap ||
      isLinkedProject !== snap.isLinkedProject ||
      projectId !== snap.projectId ||
      projectConfigurationId !== snap.projectConfigurationId ||
      locationId !== snap.locationId ||
      latitude !== snap.latitude ||
      longitude !== snap.longitude ||
      customProjectDisplay.trim() !== snap.customProjectDisplay.trim();

    if (geographyChanged) {
      if (isLinkedProject && !projectId) {
        messages.push('Please select an associated catalog project.');
      }
      if (!isLinkedProject && !locationId) {
        nextErrors.locationId = 'Canonical location is required for standalone rental listings.';
        messages.push(nextErrors.locationId);
      }
      if (
        !isLinkedProject &&
        ((latitude !== null && longitude === null) ||
          (latitude === null && longitude !== null))
      ) {
        nextErrors.coordinates = 'Both latitude and longitude must be provided together.';
        messages.push(nextErrors.coordinates);
      }
    }

    if (
      messages.length > 0 ||
      !bhkRes.valid ||
      !areasRes.valid ||
      !specsRes.valid ||
      !maintParsed.ok ||
      !depParsed.ok
    ) {
      setFieldErrors(nextErrors);
      setErrorCategory('validation');
      setError(messages[0] || 'Please review the highlighted fields.');
      return;
    }

    setFieldErrors({});

    try {
      setSaving(true);

      const payload: Record<string, unknown> = {
        propertyType,
        typology,
        configuration: bhkRes.configuration,
        bedroomCount: bhkRes.bedroomCount,
        builtUpArea: areasRes.builtUpArea,
        superBuiltUpArea: areasRes.superBuiltUpArea,
        plotArea: areasRes.plotArea,
        monthlyRent: rentNum,
        maintenance: maintParsed.value,
        securityDeposit: depParsed.value,
        furnishing: isPlot ? null : furnishing || null,
        facing,
        floorCategory: isPlot ? null : floorCategory || null,
        possession,
        availabilityDate: availabilityDate || null,
        leaseDuration: leaseDuration.trim() || null,
        noticePeriod: noticePeriod.trim() || null,
        description: description.trim() || null,
        ...specsRes.payload,
        listingPartyType,
        ownerName: listingPartyType === 'OWNER' ? ownerName.trim() || null : null,
        ownerPhone: listingPartyType === 'OWNER' ? ownerPhone.trim() || null : null,
        ownerEmail: listingPartyType === 'OWNER' ? ownerEmail.trim() || null : null,
        brokerName: listingPartyType === 'LISTING_PARTNER' ? brokerName.trim() || null : null,
        brokerPhone: listingPartyType === 'LISTING_PARTNER' ? brokerPhone.trim() || null : null,
        brokerEmail: listingPartyType === 'LISTING_PARTNER' ? brokerEmail.trim() || null : null,
        privatePhone: privatePhone.trim() || null,
        privateEmail: privateEmail.trim() || null,
        internalNotes: internalNotes.trim() || null,
        source: source.trim() || null,
        crmId: crmId.trim() || null,
      };

      // Preserve legacy null carpetArea on non-Plot listings unless staff enters a value
      if (isPlot) {
        payload.carpetArea = null;
      } else if (areasRes.carpetArea !== null || !snap?.hadLegacyNullCarpetArea) {
        payload.carpetArea = areasRes.carpetArea;
      }

      // Only send geography fields when changed to avoid disturbing legacy records
      if (geographyChanged) {
        payload.projectId = isLinkedProject && projectId ? projectId : null;
        payload.projectConfigurationId =
          isLinkedProject && projectId && projectConfigurationId
            ? projectConfigurationId
            : null;
        payload.locationId = !isLinkedProject && locationId ? locationId : null;
        payload.latitude = !isLinkedProject && latitude !== null ? latitude : null;
        payload.longitude = !isLinkedProject && longitude !== null ? longitude : null;
        payload.customProjectDisplay =
          !isLinkedProject && customProjectDisplay.trim()
            ? customProjectDisplay.trim()
            : null;
      }

      const res = await safeFetchJson(`/api/rent/${id}`, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        setErrorCategory(res.errorCategory ?? 'server');
        setError(res.error || 'Failed to update rental listing');
        return;
      }

      router.push(`/admin/listings/rent/${id}`);
    } catch (err: any) {
      setErrorCategory('network');
      setError(err.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  if (initialLoading) {
    return <AdminLoadingState message="Loading rental listing for edit..." />;
  }

  if (loadError) {
    return (
      <AdminErrorState
        title="Error Loading Listing"
        error={loadError}
        onRetry={() => router.refresh()}
      />
    );
  }

  const displayTitle =
    configuration.trim() ||
    (bedroomCount ? `${bedroomCount} BHK ${propertyType.replace(/_/g, ' ')}` : propertyType.replace(/_/g, ' '));

  return (
    <div className="space-y-6 pb-20">
      <AdminPageHeader
        title={`Edit Rental Listing: ${displayTitle}`}
        description="Update specifications, Migration 0021 structural details, lease terms, furnishing inventory, or private ownership records."
        breadcrumbs={[
          { label: 'Listings', href: '/admin/listings/rent' },
          { label: 'Rentals', href: '/admin/listings/rent' },
          { label: displayTitle, href: `/admin/listings/rent/${id}` },
          { label: 'Edit' },
        ]}
        secondaryActions={[
          {
            label: 'Cancel',
            onClick: () => router.push(`/admin/listings/rent/${id}`),
            icon: <ArrowLeft className="h-4 w-4" />,
          },
        ]}
      />

      <div className="max-w-4xl mx-auto px-6 space-y-8">
        {legacyWarnings.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-body flex items-start gap-3">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-display font-semibold text-amber-950">
                Legacy Record Notices ({legacyWarnings.length})
              </p>
              <p>
                This listing carries legacy data flags ({legacyWarnings.join(', ')}). Untouched
                legacy fields are safely preserved during partial updates.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-body">
            <strong className="font-semibold font-display">
              {getSafeApiErrorTitle(errorCategory)}:{' '}
            </strong>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          {/* SECTION 1: LISTING PARTY & CLASSIFICATION */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <UserCheck className="h-5 w-5 text-blue-600" />
              <h2 className="text-base font-bold text-neutral-900 font-display">
                1. Listing Party &amp; Classification
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Listing Party Type *
                </label>
                <div className="flex items-center gap-4 pt-1.5">
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-body text-neutral-800">
                    <input
                      type="radio"
                      name="partyType"
                      checked={listingPartyType === 'OWNER'}
                      onChange={() => setListingPartyType('OWNER')}
                      className="text-blue-600 focus:ring-blue-600"
                    />
                    <span>Owner Listed</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-body text-neutral-800">
                    <input
                      type="radio"
                      name="partyType"
                      checked={listingPartyType === 'LISTING_PARTNER'}
                      onChange={() => setListingPartyType('LISTING_PARTNER')}
                      className="text-blue-600 focus:ring-blue-600"
                    />
                    <span>Listing Partner</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Property Type *
                </label>
                <select
                  value={propertyType}
                  onChange={(e) => handlePropertyTypeChange(e.target.value as PropertyType)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                >
                  {ADMIN_PROPERTY_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Structured Typology *
                </label>
                <select
                  value={typology}
                  onChange={(e) =>
                    handleTypologyChange(e.target.value as ConfigurationTypology)
                  }
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                >
                  {allowedTypologies.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-200/80 space-y-4">
              <p className="text-xs text-neutral-500 font-display uppercase tracking-wider font-semibold">
                Protected Contact Records (Internal Use Only — Never Exposed to Public API)
              </p>
              {listingPartyType === 'OWNER' ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Owner Name
                    </label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Owner Phone
                    </label>
                    <input
                      type="tel"
                      value={ownerPhone}
                      onChange={(e) => setOwnerPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Owner Email
                    </label>
                    <input
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Partner / Agency Name
                    </label>
                    <input
                      type="text"
                      value={brokerName}
                      onChange={(e) => setBrokerName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Partner Phone
                    </label>
                    <input
                      type="tel"
                      value={brokerPhone}
                      onChange={(e) => setBrokerPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Partner Email
                    </label>
                    <input
                      type="email"
                      value={brokerEmail}
                      onChange={(e) => setBrokerEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-neutral-200/70">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                    Private Backup Phone
                  </label>
                  <input
                    type="tel"
                    value={privatePhone}
                    onChange={(e) => setPrivatePhone(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                    Private Backup Email
                  </label>
                  <input
                    type="email"
                    value={privateEmail}
                    onChange={(e) => setPrivateEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      Source
                    </label>
                    <input
                      type="text"
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                      CRM ID
                    </label>
                    <input
                      type="text"
                      value={crmId}
                      onChange={(e) => setCrmId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                  Internal Operational Notes
                </label>
                <textarea
                  rows={2}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: PROJECT OR STANDALONE LOCATION */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <Building2 className="h-5 w-5 text-blue-600" />
              <h2 className="text-base font-bold text-neutral-900 font-display">
                2. Project Association or Standalone Location
              </h2>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsLinkedProject(true)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg font-display transition-colors ${
                    isLinkedProject
                      ? 'bg-neutral-900 text-white'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                  }`}
                >
                  Link to Catalog Project
                </button>
                <button
                  type="button"
                  onClick={() => setIsLinkedProject(false)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg font-display transition-colors ${
                    !isLinkedProject
                      ? 'bg-neutral-900 text-white'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                  }`}
                >
                  Standalone / Unlinked Rental
                </button>
              </div>

              {isLinkedProject ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                        Select Associated Project *
                      </label>
                      <select
                        value={projectId}
                        onChange={(e) => {
                          setProjectId(e.target.value);
                          setProjectConfigurationId('');
                        }}
                        className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="">Select a project...</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.location ? `(${p.location.name})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                        Project Configuration (Optional)
                      </label>
                      <select
                        value={projectConfigurationId}
                        onChange={(e) => setProjectConfigurationId(e.target.value)}
                        disabled={projectConfigs.length === 0}
                        className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600 disabled:bg-neutral-50 disabled:text-neutral-400"
                      >
                        <option value="">
                          {projectConfigs.length === 0
                            ? 'No catalog configurations available'
                            : 'None / Custom listing unit'}
                        </option>
                        {projectConfigs.map((cfg) => (
                          <option key={cfg.id} value={cfg.id}>
                            {cfg.name ||
                              `${cfg.bedroomCount ? `${cfg.bedroomCount} BHK ` : ''}${cfg.typology || 'Unit'}`}
                            {cfg.carpetArea ? ` · ${cfg.carpetArea} sq.ft` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(() => {
                    const selProj = projects.find((p) => p.id === projectId);
                    return selProj ? (
                      <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200/80 text-xs font-body text-neutral-700 space-y-1">
                        <div className="flex items-center gap-1.5 font-display font-semibold text-neutral-900">
                          <MapPin className="h-3.5 w-3.5 text-blue-600" />
                          <span>Inherited Geographic Context</span>
                        </div>
                        <p className="text-neutral-600">
                          Location:{' '}
                          <strong className="text-neutral-800">
                            {selProj.location?.name || 'Kolkata'}
                          </strong>
                          {selProj.developer ? ` · Developer: ${selProj.developer.name}` : ''}
                        </p>
                      </div>
                    ) : null;
                  })()}
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Standalone Building / Society Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={customProjectDisplay}
                      onChange={(e) => setCustomProjectDisplay(e.target.value)}
                      placeholder="e.g. Lake Gardens Enclave"
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                    />
                  </div>

                  <LocationMapPicker
                    locationId={locationId}
                    latitude={latitude}
                    longitude={longitude}
                    onChangeLocation={(newLocId) => {
                      setLocationId(newLocId);
                      clearFieldError('locationId');
                    }}
                    onChangeCoordinates={({ latitude: newLat, longitude: newLng }) => {
                      setLatitude(newLat);
                      setLongitude(newLng);
                      clearFieldError('coordinates');
                    }}
                    locations={locations}
                    error={fieldErrors.locationId || fieldErrors.coordinates || null}
                  />
                </div>
              )}
            </div>
          </div>

          {/* SECTION 3: PHYSICAL RESIDENCE SPECIFICATIONS */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <Home className="h-5 w-5 text-blue-600" />
              <h2 className="text-base font-bold text-neutral-900 font-display">
                3. Physical Residence Specifications &amp; Areas
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {showBhk && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                    Bedrooms (BHK) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99.5}
                    step={0.5}
                    value={bedroomCount}
                    onChange={(e) => {
                      setBedroomCount(e.target.value);
                      clearFieldError('bedroomCount');
                    }}
                    className={`w-full px-3 py-2 bg-white border ${
                      fieldErrors.bedroomCount ? 'border-rose-400' : 'border-neutral-300'
                    } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600`}
                  />
                  {fieldErrors.bedroomCount && (
                    <p className="text-xs text-rose-600 font-body mt-1">
                      {fieldErrors.bedroomCount}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Configuration Label (Optional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={configuration}
                  onChange={(e) => {
                    setConfiguration(e.target.value);
                    clearFieldError('configuration');
                  }}
                  placeholder="Optional custom label"
                  className={`w-full px-3 py-2 bg-white border ${
                    fieldErrors.configuration ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600`}
                />
                {fieldErrors.configuration && (
                  <p className="text-xs text-rose-600 font-body mt-1">
                    {fieldErrors.configuration}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {!isPlot && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Carpet Area (sq.ft) {snapshotRef.current?.hadLegacyNullCarpetArea ? '' : '*'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={1}
                      value={carpetArea}
                      onChange={(e) => {
                        setCarpetArea(e.target.value);
                        clearFieldError('carpetArea');
                      }}
                      className={`w-full px-3 py-2 bg-white border ${
                        fieldErrors.carpetArea ? 'border-rose-400' : 'border-neutral-300'
                      } rounded-lg text-sm text-neutral-800 font-body`}
                    />
                    {fieldErrors.carpetArea && (
                      <p className="text-xs text-rose-600 font-body mt-1">
                        {fieldErrors.carpetArea}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Built-up Area (sq.ft)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={1}
                      value={builtUpArea}
                      onChange={(e) => {
                        setBuiltUpArea(e.target.value);
                        clearFieldError('builtUpArea');
                      }}
                      className={`w-full px-3 py-2 bg-white border ${
                        fieldErrors.builtUpArea ? 'border-rose-400' : 'border-neutral-300'
                      } rounded-lg text-sm text-neutral-800 font-body`}
                    />
                    {fieldErrors.builtUpArea && (
                      <p className="text-xs text-rose-600 font-body mt-1">
                        {fieldErrors.builtUpArea}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Super Built-up Area (sq.ft)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={1}
                      value={superBuiltUpArea}
                      onChange={(e) => {
                        setSuperBuiltUpArea(e.target.value);
                        clearFieldError('superBuiltUpArea');
                      }}
                      className={`w-full px-3 py-2 bg-white border ${
                        fieldErrors.superBuiltUpArea ? 'border-rose-400' : 'border-neutral-300'
                      } rounded-lg text-sm text-neutral-800 font-body`}
                    />
                    {fieldErrors.superBuiltUpArea && (
                      <p className="text-xs text-rose-600 font-body mt-1">
                        {fieldErrors.superBuiltUpArea}
                      </p>
                    )}
                  </div>
                </>
              )}

              {showPlotArea && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                    Plot Area (sq.ft) {isPlot ? '*' : '(Optional)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={1}
                    value={plotArea}
                    onChange={(e) => {
                      setPlotArea(e.target.value);
                      clearFieldError('plotArea');
                    }}
                    className={`w-full px-3 py-2 bg-white border ${
                      fieldErrors.plotArea ? 'border-rose-400' : 'border-neutral-300'
                    } rounded-lg text-sm text-neutral-800 font-body`}
                  />
                  {fieldErrors.plotArea && (
                    <p className="text-xs text-rose-600 font-body mt-1">
                      {fieldErrors.plotArea}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {!isPlot && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                    Furnishing Status
                  </label>
                  <select
                    value={furnishing}
                    onChange={(e) => setFurnishing(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Not Specified</option>
                    {ADMIN_FURNISHING_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Facing Direction *
                </label>
                <select
                  value={facing}
                  onChange={(e) => setFacing(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                >
                  {ADMIN_FACING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {!isPlot && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                    Floor Level Category
                  </label>
                  <select
                    value={floorCategory}
                    onChange={(e) => setFloorCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Not Specified</option>
                    {ADMIN_FLOOR_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Occupancy / Possession *
                </label>
                <select
                  value={possession}
                  onChange={(e) => setPossession(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
                >
                  {ADMIN_POSSESSION_OPTIONS_RENTAL.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                Editorial Description
              </label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* SECTION 3B: MIGRATION 0021 STRUCTURAL SPECIFICATIONS */}
          <AdminListingStructuralSpecsSection
            propertyType={propertyType}
            value={structuralSpecs}
            onChange={setStructuralSpecs}
            fieldErrors={fieldErrors}
            onClearFieldError={clearFieldError}
            accent="blue"
          />

          {/* SECTION 4: RENTAL FINANCIALS & LEASE TERMS */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <IndianRupee className="h-5 w-5 text-blue-600" />
              <h2 className="text-base font-bold text-neutral-900 font-display">
                4. Rental Financials &amp; Lease Terms
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Monthly Rent (₹) *
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-400 font-display font-bold">
                    ₹
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={monthlyRent}
                    onChange={(e) => {
                      setMonthlyRent(e.target.value);
                      clearFieldError('monthlyRent');
                    }}
                    required
                    className={`w-full pl-8 pr-3 py-2 bg-white border ${
                      fieldErrors.monthlyRent ? 'border-rose-400' : 'border-neutral-300'
                    } rounded-lg text-base font-bold text-neutral-900 font-display font-mono focus:ring-2 focus:ring-blue-600`}
                  />
                </div>
                {fieldErrors.monthlyRent && (
                  <p className="text-xs text-rose-600 font-body mt-1">
                    {fieldErrors.monthlyRent}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Monthly Maintenance (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={maintenance}
                  onChange={(e) => {
                    setMaintenance(e.target.value);
                    clearFieldError('maintenance');
                  }}
                  placeholder="Blank if unknown, 0 if included"
                  className={`w-full px-3 py-2 bg-white border ${
                    fieldErrors.maintenance ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-sm text-neutral-800 font-mono`}
                />
                {fieldErrors.maintenance && (
                  <p className="text-xs text-rose-600 font-body mt-1">
                    {fieldErrors.maintenance}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Security Deposit (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={securityDeposit}
                  onChange={(e) => {
                    setSecurityDeposit(e.target.value);
                    clearFieldError('securityDeposit');
                  }}
                  placeholder="Blank if unknown, 0 if none"
                  className={`w-full px-3 py-2 bg-white border ${
                    fieldErrors.securityDeposit ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-sm text-neutral-800 font-mono`}
                />
                {fieldErrors.securityDeposit && (
                  <p className="text-xs text-rose-600 font-body mt-1">
                    {fieldErrors.securityDeposit}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-neutral-100">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                  <span>Available From</span>
                </label>
                <input
                  type="date"
                  value={availabilityDate}
                  onChange={(e) => setAvailabilityDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Lease Duration
                </label>
                <input
                  type="text"
                  value={leaseDuration}
                  onChange={(e) => setLeaseDuration(e.target.value)}
                  placeholder="Leave blank if not specified"
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Notice Period
                </label>
                <input
                  type="text"
                  value={noticePeriod}
                  onChange={(e) => setNoticePeriod(e.target.value)}
                  placeholder="Leave blank if not specified"
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>
            </div>
          </div>

          {/* SUBMIT BUTTON */}
          <div className="flex items-center justify-end gap-4 pt-4 border-t border-neutral-200">
            <Link
              href={`/admin/listings/rent/${id}`}
              className="px-5 py-2.5 text-sm font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-xl hover:bg-neutral-50 transition-colors font-display"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-neutral-900 hover:bg-neutral-800 rounded-xl transition-colors font-display disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving Changes...' : 'Save Rental Changes'}</span>
            </button>
          </div>
        </form>

        {/* SECTION 5: INDEPENDENT IN-UNIT FURNISHING INVENTORY */}
        <AdminListingFurnishingsManager
          listingType="rent"
          listingId={id}
          propertyType={propertyType}
          accent="blue"
        />
      </div>
    </div>
  );
}
