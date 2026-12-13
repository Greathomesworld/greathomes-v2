'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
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
  Sparkles,
  Image as ImageIcon,
  UserCheck,
  ArrowLeft,
  Save,
  Plus,
  Trash2,
  Calendar,
  MapPin,
} from 'lucide-react';
import {
  LocationMapPicker,
  CanonicalLocationOption,
} from '@/src/components/admin/maps/LocationMapPicker';
import { AdminAmenitySelector } from '@/src/components/admin/amenities/AdminAmenitySelector';
import { AdminSelectedAmenitiesPanel } from '@/src/components/admin/amenities/AdminSelectedAmenitiesPanel';
import type { PropertyType } from '@/src/domain/projects/entities';
import type { ConfigurationTypology } from '@/src/domain/projects/typology';
import { parseNullableNonNegativeFloatInput } from '@/src/domain/properties/structuralSpecsValidation';
import { AdminListingStructuralSpecsSection } from '@/src/components/admin/listings/AdminListingStructuralSpecsSection';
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

export default function NewRentalListingPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [projects, setProjects] = useState<any[]>([]);
  const [projectConfigs, setProjectConfigs] = useState<ProjectConfigOption[]>([]);
  const [locations, setLocations] = useState<CanonicalLocationOption[]>([]);
  const [availableAmenities, setAvailableAmenities] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorCategory, setErrorCategory] = useState<SafeApiErrorCategory | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ListingFormFieldErrors>({});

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
  const [bedroomCount, setBedroomCount] = useState<string>('2');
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
  const [furnishing, setFurnishing] = useState<string>('SEMI_FURNISHED');
  const [facing, setFacing] = useState<string>('EAST');
  const [floorCategory, setFloorCategory] = useState<string>('MID_FLOOR');
  const [possession, setPossession] = useState<string>('READY');
  const [availabilityDate, setAvailabilityDate] = useState('');
  const [leaseDuration, setLeaseDuration] = useState('11 Months');
  const [noticePeriod, setNoticePeriod] = useState('1 Month');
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
  const [source, setSource] = useState('ADMIN_PORTAL');
  const [crmId, setCrmId] = useState('');

  // Amenities & Media
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [mediaList, setMediaList] = useState<
    Array<{ url: string; caption: string; category: string; isFeatured: boolean }>
  >([{ url: '', caption: '', category: 'INTERIOR', isFeatured: true }]);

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
    const fetchDependencies = async () => {
      try {
        const [projRes, locRes, amenRes] = await Promise.all([
          safeFetchJson<any>('/api/projects?limit=100', { headers: getAdminHeaders() }),
          safeFetchJson<any>('/api/locations', { headers: getAdminHeaders() }),
          safeFetchJson<any>('/api/admin/amenities', { headers: getAdminHeaders() }),
        ]);

        if (projRes.ok && projRes.data) {
          const projList = projRes.data.data || [];
          setProjects(projList);
          if (projList.length > 0) {
            setProjectId(projList[0].id);
          }
        }

        if (locRes.ok && locRes.data) {
          const lJson = locRes.data;
          const locList = Array.isArray(lJson) ? lJson : lJson.data || [];
          setLocations(locList);
          if (locList.length > 0) {
            setLocationId(locList[0].id);
          }
        }

        if (amenRes.ok && amenRes.data) {
          setAvailableAmenities(amenRes.data.data || []);
        }
      } catch (err) {
        console.error('Error fetching dependencies:', err);
      }
    };

    fetchDependencies();
  }, []);

  useEffect(() => {
    if (!isLinkedProject || !projectId) {
      setProjectConfigs([]);
      setProjectConfigurationId('');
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
      setProjectConfigurationId((prev) =>
        cfgs.some((c: any) => c.id === prev) ? prev : ''
      );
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
    } else if (!bedroomCount && nextTypology !== 'STUDIO') {
      setBedroomCount('2');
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

  const handleMediaChange = (index: number, field: string, value: any) => {
    const updated = [...mediaList];
    updated[index] = { ...updated[index], [field]: value };
    setMediaList(updated);
  };

  const addMediaRow = () => {
    setMediaList([
      ...mediaList,
      { url: '', caption: '', category: 'INTERIOR', isFeatured: false },
    ]);
  };

  const removeMediaRow = (index: number) => {
    setMediaList(mediaList.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCategory(null);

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

    if (isLinkedProject && !projectId) {
      messages.push('Please select an associated catalog project.');
    }

    if (!isLinkedProject && !locationId) {
      nextErrors.locationId = 'Canonical location is required for standalone listings.';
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
      setLoading(true);

      const payload = {
        projectId: isLinkedProject && projectId ? projectId : null,
        projectConfigurationId:
          isLinkedProject && projectId && projectConfigurationId
            ? projectConfigurationId
            : null,
        locationId: !isLinkedProject && locationId ? locationId : null,
        latitude: !isLinkedProject && latitude !== null ? latitude : null,
        longitude: !isLinkedProject && longitude !== null ? longitude : null,
        customProjectDisplay:
          !isLinkedProject && customProjectDisplay.trim()
            ? customProjectDisplay.trim()
            : null,
        propertyType,
        typology,
        configuration: bhkRes.configuration,
        bedroomCount: bhkRes.bedroomCount,
        carpetArea: areasRes.carpetArea,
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
        source: source.trim() || 'ADMIN_PORTAL',
        crmId: crmId.trim() || null,
      };

      const res = await safeFetchJson<{ data?: { id?: string } }>('/api/rent', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data?.data?.id) {
        setErrorCategory(res.errorCategory ?? 'server');
        setError(res.error || 'Failed to create rental listing');
        return;
      }

      const createdListing = res.data.data;

      // Associate Amenities in a single transactional batch request
      if (createdListing?.id && selectedAmenities.length > 0) {
        const batchRes = await safeFetchJson(`/api/rent/${createdListing.id}/amenities`, {
          method: 'POST',
          headers: getAdminHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({ amenityIds: selectedAmenities }),
        });
        if (!batchRes.ok) {
          console.error('Batch rental amenity attachment failed:', batchRes.error);
        }
      }

      // Add valid Media
      if (createdListing?.id && mediaList.length > 0) {
        for (const m of mediaList) {
          if (m.url && m.url.trim()) {
            await safeFetchJson(`/api/rent/${createdListing.id}/media`, {
              method: 'POST',
              headers: getAdminHeaders(),
              body: JSON.stringify({
                mediaType: 'IMAGE',
                category: m.category,
                url: m.url.trim(),
                caption: m.caption.trim() || null,
                isFeatured: m.isFeatured,
              }),
            }).catch(console.error);
          }
        }
      }

      router.push(`/admin/listings/rent/${createdListing.id}`);
    } catch (err: any) {
      setErrorCategory('network');
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <AdminPageHeader
        title="Create Rental Listing"
        description="Add a new residential rental listing with canonical classification, Migration 0021 structural specs, lease terms, and verified disclosures."
        breadcrumbs={[
          { label: 'Listings', href: '/admin/listings/rent' },
          { label: 'Rentals', href: '/admin/listings/rent' },
          { label: 'Create New' },
        ]}
        secondaryActions={[
          {
            label: 'Back to Rental List',
            onClick: () => router.push('/admin/listings/rent'),
            icon: <ArrowLeft className="h-4 w-4" />,
          },
        ]}
      />

      <div className="max-w-4xl mx-auto px-6">
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-body">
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
                      placeholder="e.g. Sunita Sen"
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
                      placeholder="+919830012345"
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
                      placeholder="owner@example.com"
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
                      placeholder="e.g. Bengal Rental Advisory"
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
                      placeholder="+919830099999"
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
                      placeholder="partner@realtor.com"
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
                    placeholder="Optional internal phone"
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
                    placeholder="Optional internal email"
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
                      placeholder="Optional"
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
                  placeholder="Tenant preferences, viewing times, society move-in rules..."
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
                        onChange={(e) => setProjectId(e.target.value)}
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
                  <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200 text-xs text-neutral-600 font-body">
                    Listing will be created as an independent standalone rental in the marketplace.
                  </div>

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
                    placeholder="e.g. 2, 2.5, 3"
                    className={`w-full px-3 py-2 bg-white border ${
                      fieldErrors.bedroomCount ? 'border-rose-400' : 'border-neutral-300'
                    } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600`}
                  />
                  {fieldErrors.bedroomCount ? (
                    <p className="text-xs text-rose-600 font-body mt-1">
                      {fieldErrors.bedroomCount}
                    </p>
                  ) : (
                    <p className="text-[11px] text-neutral-400 font-body mt-1">
                      Supports 0.5 increments (e.g. 2.5 BHK, 3.5 BHK).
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
                  placeholder={
                    isPlot
                      ? 'e.g. Residential Plot for Lease (optional)'
                      : 'e.g. 2 BHK Semi Furnished Corner Unit (optional)'
                  }
                  className={`w-full px-3 py-2 bg-white border ${
                    fieldErrors.configuration ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-blue-600`}
                />
                {fieldErrors.configuration ? (
                  <p className="text-xs text-rose-600 font-body mt-1">
                    {fieldErrors.configuration}
                  </p>
                ) : (
                  <p className="text-[11px] text-neutral-400 font-body mt-1">
                    Leave blank if no custom label is needed (never auto-generated).
                  </p>
                )}
              </div>
            </div>

            {/* Area Grid (including Super Built-up Area & conditional Plot Area) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {!isPlot && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Carpet Area (sq.ft) *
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
                      placeholder="e.g. 950"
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
                      placeholder="e.g. 1120"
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
                      placeholder="e.g. 1280"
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
                    placeholder="e.g. 2200"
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

            {/* Qualitative Attributes */}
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
                placeholder="Bright corner residence with modular kitchen, fitted wardrobes, and open balcony view..."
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
                    placeholder="e.g. 35000"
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
                  placeholder="e.g. 3500 (0 if included)"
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
                  placeholder="e.g. 70000"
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
                  placeholder="e.g. 11 Months"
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
                  placeholder="e.g. 1 Month"
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>
            </div>
          </div>

          {/* SECTION 5: AMENITIES (STRICTLY SEPARATE FROM FURNISHINGS) */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <Sparkles className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="text-base font-bold text-neutral-900 font-display">
                  5. Canonical Amenities Selection
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5 font-body">
                  Select building/society amenities below. In-unit Furnishing Inventory can be
                  managed after creating the listing on the Edit screen.
                </p>
              </div>
            </div>

            <AdminSelectedAmenitiesPanel
              title="Selected Amenities"
              amenities={selectedAmenities
                .map((amenId) => availableAmenities.find((a) => a.id === amenId))
                .filter(Boolean)}
              emptyTitle="No amenities selected yet."
              onRemove={(amenId) =>
                setSelectedAmenities((prev) => prev.filter((id) => id !== amenId))
              }
            />

            <AdminAmenitySelector
              amenities={availableAmenities}
              mode="multi"
              selectedIds={selectedAmenities}
              onChangeMulti={setSelectedAmenities}
              accentColor="blue"
              showInlineChips={false}
              maxHeightClass="max-h-96"
              placeholder="Search master amenities by name, slug, or category..."
            />
          </div>

          {/* SECTION 6: INITIAL MEDIA */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div className="flex items-center gap-3">
                <ImageIcon className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-bold text-neutral-900 font-display">
                  6. Residence Photography &amp; Media
                </h2>
              </div>
              <button
                type="button"
                onClick={addMediaRow}
                className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-900 hover:text-blue-600 font-display cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Image URL</span>
              </button>
            </div>

            <div className="space-y-3">
              {mediaList.map((media, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap md:flex-nowrap items-center gap-3 bg-neutral-50 p-3 rounded-lg border border-neutral-200"
                >
                  <div className="flex-1 min-w-[200px]">
                    <input
                      type="url"
                      placeholder="https://images.unsplash.com/..."
                      value={media.url}
                      onChange={(e) => handleMediaChange(idx, 'url', e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-neutral-300 rounded text-xs text-neutral-800 font-mono"
                    />
                  </div>
                  <div className="w-36">
                    <select
                      value={media.category}
                      onChange={(e) => handleMediaChange(idx, 'category', e.target.value)}
                      className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded text-xs text-neutral-800 font-body"
                    >
                      <option value="INTERIOR">Interior</option>
                      <option value="EXTERIOR">Exterior</option>
                      <option value="LOBBY">Lobby</option>
                      <option value="AMENITIES">Amenities</option>
                      <option value="BALCONY_VIEW">Balcony View</option>
                    </select>
                  </div>
                  <div className="w-48">
                    <input
                      type="text"
                      placeholder="Caption (e.g. Living Room)"
                      value={media.caption}
                      onChange={(e) => handleMediaChange(idx, 'caption', e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-neutral-300 rounded text-xs text-neutral-800 font-body"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-neutral-600 font-body whitespace-nowrap cursor-pointer">
                    <input
                      type="checkbox"
                      checked={media.isFeatured}
                      onChange={(e) => handleMediaChange(idx, 'isFeatured', e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Featured</span>
                  </label>
                  {mediaList.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeMediaRow(idx)}
                      className="p-1.5 text-neutral-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* SUBMIT BUTTON */}
          <div className="flex items-center justify-end gap-4 pt-4 border-t border-neutral-200">
            <Link
              href="/admin/listings/rent"
              className="px-5 py-2.5 text-sm font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-xl hover:bg-neutral-50 transition-colors font-display"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-neutral-900 hover:bg-neutral-800 rounded-xl transition-colors font-display disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <Save className="h-4 w-4" />
              <span>{loading ? 'Creating Rental...' : 'Create Rental Listing'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
