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
import { AdminListingStructuralSpecsSection } from '@/src/components/admin/listings/AdminListingStructuralSpecsSection';
import {
  ADMIN_FACING_OPTIONS,
  ADMIN_FLOOR_CATEGORY_OPTIONS,
  ADMIN_FURNISHING_OPTIONS,
  ADMIN_POSSESSION_OPTIONS_RESALE,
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

export default function NewResaleListingPage() {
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
  const [bedroomCount, setBedroomCount] = useState<string>('3');
  const [carpetArea, setCarpetArea] = useState<string>('');
  const [builtUpArea, setBuiltUpArea] = useState<string>('');
  const [superBuiltUpArea, setSuperBuiltUpArea] = useState<string>('');
  const [plotArea, setPlotArea] = useState<string>('');

  // Migration 0021 Structural Specifications
  const [structuralSpecs, setStructuralSpecs] = useState<StructuralSpecsFormState>(
    createEmptyStructuralSpecsState()
  );

  // Financial & Qualitative Specs
  const [askingPrice, setAskingPrice] = useState<string>('');
  const [furnishing, setFurnishing] = useState<string>('SEMI_FURNISHED');
  const [facing, setFacing] = useState<string>('NORTH_EAST');
  const [floorCategory, setFloorCategory] = useState<string>('MID_FLOOR');
  const [possession, setPossession] = useState<string>('READY');
  const [possessionDate, setPossessionDate] = useState('');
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
      setBedroomCount('3');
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

    const priceNum = parseFloat(askingPrice);
    if (isNaN(priceNum) || priceNum <= 0) {
      nextErrors.askingPrice = 'A valid positive total asking price is required.';
      messages.push(nextErrors.askingPrice);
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

    if (messages.length > 0 || !bhkRes.valid || !areasRes.valid || !specsRes.valid) {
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
        askingPrice: priceNum,
        furnishing: isPlot ? null : furnishing || null,
        facing,
        floorCategory: isPlot ? null : floorCategory || null,
        possession,
        possessionDate: possessionDate || null,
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

      const res = await safeFetchJson<{ data?: { id?: string } }>('/api/resale', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data?.data?.id) {
        setErrorCategory(res.errorCategory ?? 'server');
        setError(res.error || 'Failed to create resale listing');
        return;
      }

      const createdListing = res.data.data;

      // Associate Amenities in a single transactional batch request
      if (createdListing?.id && selectedAmenities.length > 0) {
        const batchRes = await safeFetchJson(`/api/resale/${createdListing.id}/amenities`, {
          method: 'POST',
          headers: getAdminHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({ amenityIds: selectedAmenities }),
        });
        if (!batchRes.ok) {
          console.error('Batch resale amenity attachment failed:', batchRes.error);
        }
      }

      // Add valid Media
      if (createdListing?.id && mediaList.length > 0) {
        for (const m of mediaList) {
          if (m.url && m.url.trim()) {
            await safeFetchJson(`/api/resale/${createdListing.id}/media`, {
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

      router.push(`/admin/listings/resale/${createdListing.id}`);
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
        title="Create Resale Listing"
        description="Add a new residential resale listing with canonical classification, Migration 0021 structural specs, and verified owner or partner disclosures."
        breadcrumbs={[
          { label: 'Listings', href: '/admin/listings/resale' },
          { label: 'Resale', href: '/admin/listings/resale' },
          { label: 'Create New' },
        ]}
        secondaryActions={[
          {
            label: 'Back to Resale List',
            onClick: () => router.push('/admin/listings/resale'),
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
              <UserCheck className="h-5 w-5 text-terracotta" />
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
                      className="text-terracotta focus:ring-terracotta"
                    />
                    <span>Owner Listed</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-body text-neutral-800">
                    <input
                      type="radio"
                      name="partyType"
                      checked={listingPartyType === 'LISTING_PARTNER'}
                      onChange={() => setListingPartyType('LISTING_PARTNER')}
                      className="text-terracotta focus:ring-terracotta"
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
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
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
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
                >
                  {allowedTypologies.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Owner or Broker Contact Information (Protected Admin Only) */}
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
                      placeholder="e.g. Ramesh Chandra"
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
                      placeholder="e.g. Apex Luxury Realtors"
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
                  placeholder="Inspection notes, owner negotiation constraints, key handover details..."
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: PROJECT OR STANDALONE LOCATION */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <Building2 className="h-5 w-5 text-terracotta" />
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
                  Standalone / Unlinked Resale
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
                        className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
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
                        className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-400"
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
                          <MapPin className="h-3.5 w-3.5 text-terracotta" />
                          <span>Inherited Geographic Context</span>
                        </div>
                        <p className="text-neutral-600">
                          Location:{' '}
                          <strong className="text-neutral-800">
                            {selProj.location?.name || 'Kolkata'}
                          </strong>
                          {selProj.developer ? ` · Developer: ${selProj.developer.name}` : ''}
                        </p>
                        <p className="text-neutral-500 text-[11px]">
                          Project-linked residences resolve location taxonomy through the catalog project.
                        </p>
                      </div>
                    ) : null;
                  })()}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200 text-xs text-neutral-600 font-body">
                    Listing will be created as an independent standalone residence in the secondary marketplace.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                      Standalone Building / Society Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={customProjectDisplay}
                      onChange={(e) => setCustomProjectDisplay(e.target.value)}
                      placeholder="e.g. Shantiniketan Residency"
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
              <Home className="h-5 w-5 text-terracotta" />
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
                    placeholder="e.g. 2, 2.5, 3, 3.5"
                    className={`w-full px-3 py-2 bg-white border ${
                      fieldErrors.bedroomCount ? 'border-rose-400' : 'border-neutral-300'
                    } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900`}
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
                      ? 'e.g. Residential Corner Plot (optional)'
                      : 'e.g. 3 BHK + Study Executive (optional)'
                  }
                  className={`w-full px-3 py-2 bg-white border ${
                    fieldErrors.configuration ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900`}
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

            {/* Area Grid */}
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
                      placeholder="e.g. 1250"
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
                      placeholder="e.g. 1450"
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
                      placeholder="e.g. 1650"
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
                    placeholder="e.g. 2400"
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
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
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
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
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
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Not Specified</option>
                    {ADMIN_FLOOR_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-neutral-400 font-body mt-1">
                    Exact floor number is never disclosed publicly.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Possession Status *
                </label>
                <select
                  value={possession}
                  onChange={(e) => setPossession(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
                >
                  {ADMIN_POSSESSION_OPTIONS_RESALE.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(possession === 'UNDER_CONSTRUCTION' || possession === 'AVAILABLE_FROM_DATE') && (
              <div className="max-w-xs">
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                  Possession / Availability Date (Optional)
                </label>
                <input
                  type="date"
                  value={possessionDate}
                  onChange={(e) => setPossessionDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                Editorial Description
              </label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="High-floor residence overlooking landscaped central spine, custom modular kitchen, natural light..."
                className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-sm text-neutral-800 font-body focus:ring-2 focus:ring-neutral-900"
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
            accent="emerald"
          />

          {/* SECTION 4: FINANCIAL GOVERNANCE */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <IndianRupee className="h-5 w-5 text-terracotta" />
              <h2 className="text-base font-bold text-neutral-900 font-display">
                4. Financial Governance (Single Asking Price Standard)
              </h2>
            </div>

            <div className="max-w-md">
              <label className="block text-xs font-semibold text-neutral-700 font-display mb-1.5">
                Total Asking Price (₹) *
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-neutral-400 font-display font-bold">
                  ₹
                </span>
                <input
                  type="number"
                  step="any"
                  value={askingPrice}
                  onChange={(e) => {
                    setAskingPrice(e.target.value);
                    clearFieldError('askingPrice');
                  }}
                  placeholder="e.g. 7500000"
                  required
                  className={`w-full pl-8 pr-3 py-2 bg-white border ${
                    fieldErrors.askingPrice ? 'border-rose-400' : 'border-neutral-300'
                  } rounded-lg text-base font-bold text-neutral-900 font-display font-mono focus:ring-2 focus:ring-neutral-900`}
                />
              </div>
              {fieldErrors.askingPrice && (
                <p className="text-xs text-rose-600 font-body mt-1">
                  {fieldErrors.askingPrice}
                </p>
              )}
              <p className="text-xs text-neutral-500 font-body mt-2 leading-relaxed">
                <strong className="text-neutral-700">Strict Financial Rule:</strong> Only total
                asking price is permitted. Great Homes policy prohibits configuring or exposing
                price/sq.ft calculations for secondary resale listings.
              </p>
            </div>
          </div>

          {/* SECTION 5: AMENITIES (STRICTLY SEPARATE FROM FURNISHINGS) */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
              <Sparkles className="h-5 w-5 text-terracotta" />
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
                <ImageIcon className="h-5 w-5 text-terracotta" />
                <h2 className="text-base font-bold text-neutral-900 font-display">
                  6. Residence Photography &amp; Media
                </h2>
              </div>
              <button
                type="button"
                onClick={addMediaRow}
                className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-900 hover:text-terracotta font-display cursor-pointer"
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
                      placeholder="Caption (e.g. Master Bedroom)"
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
                      className="rounded text-terracotta"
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
              href="/admin/listings/resale"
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
              <span>{loading ? 'Creating Listing...' : 'Create Resale Listing'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
