'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { AdminProjectPinMap } from '@/src/components/admin/AdminProjectPinMap';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  MapPin,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Compass,
  Plus,
  RefreshCw,
  ExternalLink,
  Search,
  Database,
  CheckCircle2,
  Download,
  X,
} from 'lucide-react';

type ActiveTab = 'PROJECTS' | 'POIS' | 'OVERPASS' | 'MIGRATION';

interface ProjectAuditRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  locationName: string;
  locationType: string | null;
  projectLatitude: number | null;
  projectLongitude: number | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  classification:
    | 'VERIFIED_PROJECT_LOCATION'
    | 'UNVERIFIED_COORDINATES'
    | 'APPROXIMATE_LOCATION'
    | 'LOCATION_PENDING';
  remediationStatus: string;
  isExactCentroidMatch: boolean;
  offsetFromLocalityKm: number | null;
  warnings: Array<{ code: string; severity: 'ERROR' | 'WARNING' | 'INFO'; message: string }>;
}

interface PoiRow {
  id: string;
  name: string;
  category: string;
  categoryDisplay: string;
  latitude: number;
  longitude: number;
  locality?: string;
  corridor?: string;
  city: string;
  isVerified: boolean;
  operationalStatus?: string;
  importanceTier?: string;
  sourceProvider?: string;
  coordinatePrecisionStatus?: string;
  lastVerifiedAt?: string | null;
  dataProvenance?: string | null;
}

const PRECISION_OPTIONS = [
  {
    value: 'VERIFIED_ENTRANCE',
    label: 'Verified Entrance',
    shortDesc: 'Surveyed pedestrian/vehicular gate or station entrance coordinate.',
  },
  {
    value: 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE',
    label: 'Facility Reference',
    shortDesc: 'Verified campus, mall, hospital, or airport reference point (actual gate may differ).',
  },
  {
    value: 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW',
    label: 'Under Review (Candidate)',
    shortDesc: 'Excluded from public discovery, Tier 2 routing, and external directions until reviewed.',
  },
  {
    value: 'UNVERIFIED_LEGACY_COORDINATE',
    label: 'Approximate Reference',
    shortDesc: 'Unverified legacy seed coordinate; never labeled as Verified Entrance.',
  },
] as const;

const SOURCE_PROVIDER_OPTIONS = [
  'LEGACY_SEED',
  'OFFICIAL_TRANSIT',
  'OFFICIAL_INSTITUTION',
  'OPENSTREETMAP_OVERPASS',
  'CURATED_VERIFIED',
] as const;

function getAdminPrecisionBadge(status?: string): { label: string; className: string } {
  switch (status) {
    case 'VERIFIED_ENTRANCE':
      return {
        label: 'Verified Entrance',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE':
      return {
        label: 'Facility Reference',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW':
      return {
        label: 'Under Review',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'UNVERIFIED_LEGACY_COORDINATE':
    default:
      return {
        label: 'Approximate Reference',
        className: 'bg-stone-100 text-stone-700 border-stone-200',
      };
  }
}

interface CorridorCoverageRow {
  slug: string;
  name: string;
  zone: string;
  radiusKm: number;
  poiCount: number;
}

const POI_CATEGORIES = [
  'METRO',
  'TRANSIT',
  'AIRPORT',
  'HEALTHCARE',
  'EDUCATION',
  'RETAIL',
  'COMMERCIAL',
  'RECREATION',
  'DAILY_CONVENIENCE',
  'LANDMARK',
];

export default function AdminLocationIntelligenceHubPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('PROJECTS');

  // Project audit state
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSummary, setAuditSummary] = useState<Record<string, number> | null>(null);
  const [auditItems, setAuditItems] = useState<ProjectAuditRow[]>([]);
  const [projectSearch, setProjectSearch] = useState('');
  const [projectClassFilter, setProjectClassFilter] = useState('ALL');
  const [selectedPinProject, setSelectedPinProject] = useState<ProjectAuditRow | null>(null);

  // POI inventory state
  const [poiLoading, setPoiLoading] = useState(true);
  const [poiError, setPoiError] = useState<string | null>(null);
  const [poiSummary, setPoiSummary] = useState<any>(null);
  const [corridorCoverage, setCorridorCoverage] = useState<CorridorCoverageRow[]>([]);
  const [poiDuplicates, setPoiDuplicates] = useState<any[]>([]);
  const [poiItems, setPoiItems] = useState<PoiRow[]>([]);
  const [poiSearch, setPoiSearch] = useState('');
  const [poiCategoryFilter, setPoiCategoryFilter] = useState('ALL');
  const [poiVerifiedFilter, setPoiVerifiedFilter] = useState('ALL');
  const [poiPrecisionFilter, setPoiPrecisionFilter] = useState('ALL');

  // Precision classification review modal state
  const [reviewingPoi, setReviewingPoi] = useState<PoiRow | null>(null);
  const [reviewPrecisionValue, setReviewPrecisionValue] = useState<string>(
    'UNVERIFIED_LEGACY_COORDINATE'
  );
  const [reviewProvenanceNote, setReviewProvenanceNote] = useState<string>('');
  const [reviewConfirmChecked, setReviewConfirmChecked] = useState<boolean>(false);
  const [reviewSaving, setReviewSaving] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Add POI modal/inline form state
  const [showAddPoi, setShowAddPoi] = useState(false);
  const [poiForm, setPoiForm] = useState({
    name: '',
    category: 'METRO',
    latitude: '',
    longitude: '',
    locality: '',
    address: '',
    city: '',
    isVerified: false,
    sourceProvider: 'LEGACY_SEED',
    coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
    dataProvenance: '',
  });
  const [poiConfirmVerifiedEntrance, setPoiConfirmVerifiedEntrance] = useState(false);
  const [poiSubmitStatus, setPoiSubmitStatus] = useState<string | null>(null);
  const [poiSubmitting, setPoiSubmitting] = useState(false);

  // Overpass dry-run preview state
  const [selectedCorridor, setSelectedCorridor] = useState('entally');
  const [overpassRadius, setOverpassRadius] = useState(3500);
  const [overpassLoading, setOverpassLoading] = useState(false);
  const [overpassResult, setOverpassResult] = useState<any>(null);
  const [overpassError, setOverpassError] = useState<string | null>(null);

  const loadProjectsAudit = useCallback(async () => {
    try {
      setAuditLoading(true);
      setAuditError(null);
      const params = new URLSearchParams({
        status: 'PUBLISHED',
        classification: projectClassFilter,
        search: projectSearch,
      });
      const res = await fetch(
        `/api/admin/location-intelligence/projects-audit?${params.toString()}`,
        { headers: getAdminHeaders() }
      );
      if (!res.ok) throw new Error(`Audit request failed (${res.status})`);
      const json = await res.json();
      setAuditSummary(json.summary || null);
      setAuditItems(json.items || []);
    } catch (err: any) {
      setAuditError(err.message || 'Unable to load project coordinate audit.');
    } finally {
      setAuditLoading(false);
    }
  }, [projectClassFilter, projectSearch]);

  const loadPois = useCallback(async () => {
    try {
      setPoiLoading(true);
      setPoiError(null);
      const params = new URLSearchParams({
        category: poiCategoryFilter,
        verified: poiVerifiedFilter,
        precision: poiPrecisionFilter,
        search: poiSearch,
      });
      const res = await fetch(
        `/api/admin/location-intelligence/pois?${params.toString()}`,
        { headers: getAdminHeaders() }
      );
      if (!res.ok) throw new Error(`POI request failed (${res.status})`);
      const json = await res.json();
      setPoiSummary(json.summary || null);
      setCorridorCoverage(json.corridorCoverage || []);
      setPoiDuplicates(json.duplicates || []);
      setPoiItems(json.items || []);
    } catch (err: any) {
      setPoiError(err.message || 'Unable to load POI governance inventory.');
    } finally {
      setPoiLoading(false);
    }
  }, [poiCategoryFilter, poiVerifiedFilter, poiPrecisionFilter, poiSearch]);

  useEffect(() => {
    loadProjectsAudit();
  }, [loadProjectsAudit]);

  useEffect(() => {
    loadPois();
  }, [loadPois]);

  const handleTogglePoiVerify = async (poi: PoiRow) => {
    try {
      const res = await fetch('/api/admin/location-intelligence/pois', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(),
        },
        body: JSON.stringify({
          id: poi.id,
          isVerified: !poi.isVerified,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Update failed');
      }
      await loadPois();
    } catch (err: any) {
      setPoiError(err.message || 'Failed to toggle verification status.');
    }
  };

  const openPrecisionReviewModal = (poi: PoiRow) => {
    setReviewingPoi(poi);
    setReviewPrecisionValue(poi.coordinatePrecisionStatus || 'UNVERIFIED_LEGACY_COORDINATE');
    setReviewProvenanceNote(poi.dataProvenance || '');
    setReviewConfirmChecked(false);
    setReviewError(null);
  };

  const handleSavePrecisionClassification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingPoi) return;

    const currentStatus =
      reviewingPoi.coordinatePrecisionStatus || 'UNVERIFIED_LEGACY_COORDINATE';
    const isEntranceTransition =
      reviewPrecisionValue === 'VERIFIED_ENTRANCE' && currentStatus !== 'VERIFIED_ENTRANCE';
    const isPromotion =
      isEntranceTransition ||
      ((currentStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW' ||
        currentStatus === 'UNVERIFIED_LEGACY_COORDINATE') &&
        reviewPrecisionValue === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');

    if (isPromotion && !reviewConfirmChecked) {
      setReviewError(
        isEntranceTransition
          ? 'Please confirm that these coordinates have been verified as an exact gate or station entrance.'
          : 'Please confirm that you have verified whether these coordinates represent an actual entrance or a facility/campus reference.'
      );
      return;
    }

    const trimmedProvenance = reviewProvenanceNote.trim();
    if (isEntranceTransition && trimmedProvenance.length < 10) {
      setReviewError(
        'Non-empty provenance/evidence information of at least 10 characters is required before marking a POI as Verified Entrance.'
      );
      return;
    }

    try {
      setReviewSaving(true);
      setReviewError(null);
      const res = await fetch('/api/admin/location-intelligence/pois', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(),
        },
        body: JSON.stringify({
          id: reviewingPoi.id,
          coordinatePrecisionStatus: reviewPrecisionValue,
          ...(isEntranceTransition ? { confirmVerifiedEntrance: reviewConfirmChecked } : {}),
          ...(isEntranceTransition ||
          trimmedProvenance !== (reviewingPoi.dataProvenance || '').trim()
            ? { dataProvenance: trimmedProvenance }
            : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || `Update failed (${res.status})`);
      }
      setReviewingPoi(null);
      await loadPois();
    } catch (err: any) {
      setReviewError(err.message || 'Unable to update coordinate precision status.');
    } finally {
      setReviewSaving(false);
    }
  };

  const handleCreatePoi = async (e: React.FormEvent) => {
    e.preventDefault();
    const isCreatingVerifiedEntrance =
      poiForm.coordinatePrecisionStatus === 'VERIFIED_ENTRANCE';
    if (isCreatingVerifiedEntrance && !poiConfirmVerifiedEntrance) {
      setPoiSubmitStatus(
        'Error: Please confirm that these coordinates represent an exact verified entrance.'
      );
      return;
    }
    if (isCreatingVerifiedEntrance && poiForm.dataProvenance.trim().length < 10) {
      setPoiSubmitStatus(
        'Error: Non-empty provenance/evidence information of at least 10 characters is required for Verified Entrance.'
      );
      return;
    }
    try {
      setPoiSubmitting(true);
      setPoiSubmitStatus(null);
      const res = await fetch('/api/admin/location-intelligence/pois', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(),
        },
        body: JSON.stringify({
          ...poiForm,
          latitude: Number(poiForm.latitude),
          longitude: Number(poiForm.longitude),
          ...(isCreatingVerifiedEntrance
            ? { confirmVerifiedEntrance: poiConfirmVerifiedEntrance }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Validation failed');
      }
      setPoiSubmitStatus(`Added POI "${json.place?.name || poiForm.name}".`);
      setPoiForm({
        name: '',
        category: 'METRO',
        latitude: '',
        longitude: '',
        locality: '',
        address: '',
        city: '',
        isVerified: false,
        sourceProvider: 'LEGACY_SEED',
        coordinatePrecisionStatus: 'UNVERIFIED_LEGACY_COORDINATE',
        dataProvenance: '',
      });
      setPoiConfirmVerifiedEntrance(false);
      setShowAddPoi(false);
      await loadPois();
    } catch (err: any) {
      setPoiSubmitStatus(`Error: ${err.message}`);
    } finally {
      setPoiSubmitting(false);
    }
  };

  const handleRunOverpassPreview = async () => {
    try {
      setOverpassLoading(true);
      setOverpassError(null);
      setOverpassResult(null);
      const res = await fetch('/api/admin/location-intelligence/pois/overpass-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(),
        },
        body: JSON.stringify({
          corridorSlug: selectedCorridor,
          radiusMeters: overpassRadius,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Overpass preview failed');
      setOverpassResult(json);
    } catch (err: any) {
      setOverpassError(err.message || 'Unable to run Overpass dry-run preview.');
    } finally {
      setOverpassLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Location & POI Governance Hub"
        description="Audit project coordinate accuracy across India, manage verified POIs, preview OpenStreetMap Overpass ingestion, and review schema governance."
        secondaryActions={[
          {
            label: 'Refresh Data',
            icon: <RefreshCw className="h-3.5 w-3.5" />,
            onClick: () => {
              loadProjectsAudit();
              loadPois();
            },
          },
        ]}
        primaryAction={{
          label: 'Add City-Wide POI',
          icon: <Plus className="h-3.5 w-3.5" />,
          onClick: () => {
            setActiveTab('POIS');
            setShowAddPoi(true);
          },
        }}
      />

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-3">
        {(
          [
            { id: 'PROJECTS', label: 'Project Coordinate Audit', icon: MapPin },
            { id: 'POIS', label: 'City-Wide POI Manager', icon: Compass },
            { id: 'OVERPASS', label: 'OSM Overpass Preview (Dry-Run)', icon: Download },
            { id: 'MIGRATION', label: 'Schema Migration Gate', icon: Database },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-display font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#111111] text-white shadow-xs'
                  : 'bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROJECT COORDINATE AUDIT */}
      {activeTab === 'PROJECTS' && (
        <div className="space-y-5">
          {auditSummary && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white border border-neutral-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-neutral-500 block">
                  Published Projects
                </span>
                <span className="text-2xl font-display font-bold text-neutral-900">
                  {auditSummary.totalProjects}
                </span>
              </div>
              <div className="bg-white border border-emerald-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-emerald-700 block">
                  Verified Site Pins
                </span>
                <span className="text-2xl font-display font-bold text-emerald-700">
                  {auditSummary.verifiedCount ?? 0}
                </span>
              </div>
              <div className="bg-white border border-indigo-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-indigo-700 block">
                  Unverified Coords
                </span>
                <span className="text-2xl font-display font-bold text-indigo-700">
                  {auditSummary.unverifiedCount ?? 0}
                </span>
              </div>
              <div className="bg-white border border-amber-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-amber-700 block">
                  Approximate Only
                </span>
                <span className="text-2xl font-display font-bold text-amber-700">
                  {auditSummary.approximateCount ?? 0}
                </span>
              </div>
              <div className="bg-white border border-rose-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-rose-700 block">
                  Location Pending
                </span>
                <span className="text-2xl font-display font-bold text-rose-700">
                  {auditSummary.pendingCount ?? 0}
                </span>
              </div>
              <div className="bg-white border border-rose-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-rose-700 block">
                  Centroid Copies
                </span>
                <span className="text-2xl font-display font-bold text-rose-700">
                  {auditSummary.centroidCopyCount ?? 0}
                </span>
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3 bg-white border border-neutral-200 rounded-xl p-3.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Search project name, slug, or locality..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-neutral-900"
              />
            </div>
            <select
              value={projectClassFilter}
              onChange={(e) => setProjectClassFilter(e.target.value)}
              className="text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">All Classifications</option>
              <option value="VERIFIED_PROJECT_LOCATION">Verified Project Location</option>
              <option value="UNVERIFIED_COORDINATES">Unverified Coordinates (Review)</option>
              <option value="APPROXIMATE_LOCATION">Approximate Location</option>
              <option value="LOCATION_PENDING">Location Pending</option>
            </select>
          </div>

          {auditLoading ? (
            <AdminLoadingState />
          ) : auditError ? (
            <AdminErrorState error={auditError} onRetry={loadProjectsAudit} />
          ) : (
            <div className="bg-white border border-neutral-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-display uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4">Project</th>
                    <th className="py-3 px-4">Assigned Locality</th>
                    <th className="py-3 px-4">Classification</th>
                    <th className="py-3 px-4">Site Coordinates</th>
                    <th className="py-3 px-4">Locality Offset</th>
                    <th className="py-3 px-4">Governance Flags</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {auditItems.map((row) => (
                    <tr key={row.id} className="hover:bg-neutral-50/70">
                      <td className="py-3 px-4 font-display font-semibold text-neutral-900">
                        <div>{row.name}</div>
                        <div className="text-[10px] font-mono font-normal text-neutral-400">
                          /{row.slug}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-neutral-700">
                        <div>{row.locationName}</div>
                        {row.locationType && (
                          <span className="text-[10px] font-mono text-neutral-400">
                            {row.locationType}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {row.classification === 'VERIFIED_PROJECT_LOCATION' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-mono font-semibold">
                            <ShieldCheck className="h-3 w-3" />
                            VERIFIED
                          </span>
                        ) : row.classification === 'UNVERIFIED_COORDINATES' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-mono font-semibold">
                            <AlertTriangle className="h-3 w-3" />
                            UNVERIFIED
                          </span>
                        ) : row.classification === 'APPROXIMATE_LOCATION' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-mono font-semibold">
                            <AlertTriangle className="h-3 w-3" />
                            APPROXIMATE
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-mono font-semibold">
                            <AlertCircle className="h-3 w-3" />
                            PENDING
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-neutral-700">
                        {row.projectLatitude !== null && row.projectLongitude !== null
                          ? `${Number(row.projectLatitude).toFixed(5)}, ${Number(row.projectLongitude).toFixed(5)}`
                          : 'Not Set'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-neutral-600">
                        {row.offsetFromLocalityKm !== null
                          ? `${row.offsetFromLocalityKm.toFixed(2)} km`
                          : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {row.warnings
                            .filter((w) => w.severity !== 'INFO')
                            .slice(0, 3)
                            .map((w) => (
                              <span
                                key={w.code}
                                title={w.message}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                  w.severity === 'ERROR'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {w.code}
                              </span>
                            ))}
                          {row.warnings.filter((w) => w.severity !== 'INFO').length === 0 && (
                            <span className="text-[11px] text-emerald-700 font-medium">Clean</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedPinProject(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111111] text-white hover:bg-neutral-800 text-[11px] font-display font-semibold cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-[#E85D3F]" />
                            <span>Verify Pin</span>
                          </button>
                          <Link
                            href={`/admin/projects/${row.id}/edit`}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-display font-semibold text-[11px]"
                            title="Open full project editor"
                          >
                            <span>Edit</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Inline Admin Project Pin Verification Drawer / Modal */}
          {selectedPinProject && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center p-4 sm:p-6 overflow-y-auto"
              role="dialog"
              aria-modal="true"
              aria-label={`Verify project pin for ${selectedPinProject.name}`}
            >
              <div className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-4xl my-6 overflow-hidden">
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-200 bg-neutral-50">
                  <div>
                    <h3 className="text-sm font-display font-bold text-neutral-900">
                      Verify Project Pin — {selectedPinProject.name}
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      /{selectedPinProject.slug} • Locality: {selectedPinProject.locationName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPinProject(null)}
                    className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/70"
                    aria-label="Close pin verification modal"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="p-5">
                  <AdminProjectPinMap
                    projectId={selectedPinProject.id}
                    projectName={selectedPinProject.name}
                    projectLat={selectedPinProject.projectLatitude}
                    projectLng={selectedPinProject.projectLongitude}
                    locationMaster={{
                      id: '',
                      name: selectedPinProject.locationName,
                      type: selectedPinProject.locationType || 'LOCALITY',
                      latitude: selectedPinProject.locationLatitude,
                      longitude: selectedPinProject.locationLongitude,
                    }}
                    onPinPersisted={() => {
                      loadProjectsAudit();
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CITY-WIDE POI MANAGER */}
      {activeTab === 'POIS' && (
        <div className="space-y-5">
          {poiSummary && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white border border-neutral-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-neutral-500 block">Total POIs</span>
                <span className="text-2xl font-display font-bold text-neutral-900">
                  {poiSummary.totalPois}
                </span>
              </div>
              <div className="bg-white border border-emerald-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-emerald-700 block">
                  Public Eligible
                </span>
                <span className="text-2xl font-display font-bold text-emerald-700">
                  {poiSummary.publicEligibleCount}
                </span>
              </div>
              <div className="bg-white border border-amber-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-amber-700 block">Unverified</span>
                <span className="text-2xl font-display font-bold text-amber-700">
                  {poiSummary.unverifiedCount}
                </span>
              </div>
              <div className="bg-white border border-rose-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-rose-700 block">
                  Non-Operational
                </span>
                <span className="text-2xl font-display font-bold text-rose-700">
                  {poiSummary.nonOperationalCount}
                </span>
              </div>
              <div className="bg-white border border-neutral-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-neutral-500 block">
                  Corridors Covered
                </span>
                <span className="text-2xl font-display font-bold text-neutral-900">
                  {poiSummary.corridorsWithPois}/{poiSummary.corridorsTotal}
                </span>
              </div>
              <div className="bg-white border border-amber-200 rounded-xl p-3.5">
                <span className="text-[11px] font-display text-amber-700 block">
                  Duplicate Alerts
                </span>
                <span className="text-2xl font-display font-bold text-amber-700">
                  {poiSummary.duplicatePairCount}
                </span>
              </div>
            </div>
          )}

          {poiSummary?.precisionCounts && (
            <div
              data-admin-precision-summary="true"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs"
            >
              <div className="bg-white border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-display text-emerald-700 font-medium">Verified Entrance</span>
                <span className="font-mono font-bold text-emerald-800">
                  {poiSummary.precisionCounts.VERIFIED_ENTRANCE ?? 0}
                </span>
              </div>
              <div className="bg-white border border-sky-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-display text-sky-800 font-medium">Facility Reference</span>
                <span className="font-mono font-bold text-sky-900">
                  {poiSummary.precisionCounts.VERIFIED_FACILITY_OR_CAMPUS_REFERENCE ?? 0}
                </span>
              </div>
              <div className="bg-white border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-display text-amber-800 font-medium">Under Review</span>
                <span className="font-mono font-bold text-amber-900">
                  {poiSummary.precisionCounts.CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW ?? 0}
                </span>
              </div>
              <div className="bg-white border border-stone-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-display text-stone-700 font-medium">Approximate Ref</span>
                <span className="font-mono font-bold text-stone-800">
                  {poiSummary.precisionCounts.UNVERIFIED_LEGACY_COORDINATE ?? 0}
                </span>
              </div>
              <div className="bg-white border border-rose-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <span className="font-display text-rose-700 font-medium">Manual Review</span>
                <span className="font-mono font-bold text-rose-800">
                  {poiSummary.needsManualVerificationCount ?? 0}
                </span>
              </div>
            </div>
          )}

          {/* Add City-Wide POI Form */}
          {showAddPoi && (
            <form
              onSubmit={handleCreatePoi}
              className="bg-white border border-neutral-200 rounded-xl p-4 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                <h3 className="text-sm font-display font-bold text-neutral-900">
                  Add City-Wide POI Record
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddPoi(false)}
                  className="text-xs text-neutral-500 hover:text-neutral-900"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">POI Name *</label>
                  <input
                    required
                    value={poiForm.name}
                    onChange={(e) => setPoiForm({ ...poiForm, name: e.target.value })}
                    placeholder="e.g. Sealdah Metro Station"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">Category *</label>
                  <select
                    value={poiForm.category}
                    onChange={(e) => setPoiForm({ ...poiForm, category: e.target.value })}
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {POI_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">Latitude *</label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={poiForm.latitude}
                    onChange={(e) => setPoiForm({ ...poiForm, latitude: e.target.value })}
                    placeholder="22.5646"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">Longitude *</label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={poiForm.longitude}
                    onChange={(e) => setPoiForm({ ...poiForm, longitude: e.target.value })}
                    placeholder="88.3712"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">City *</label>
                  <input
                    required
                    value={poiForm.city}
                    onChange={(e) => setPoiForm({ ...poiForm, city: e.target.value })}
                    placeholder="e.g. Kolkata, Howrah, Mumbai"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">Locality</label>
                  <input
                    value={poiForm.locality}
                    onChange={(e) => setPoiForm({ ...poiForm, locality: e.target.value })}
                    placeholder="e.g. Entally"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    Coordinate Precision *
                  </label>
                  <select
                    value={poiForm.coordinatePrecisionStatus}
                    onChange={(e) => {
                      setPoiForm({ ...poiForm, coordinatePrecisionStatus: e.target.value });
                      setPoiConfirmVerifiedEntrance(false);
                    }}
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {PRECISION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    Source Provider
                  </label>
                  <select
                    value={poiForm.sourceProvider}
                    onChange={(e) => setPoiForm({ ...poiForm, sourceProvider: e.target.value })}
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {SOURCE_PROVIDER_OPTIONS.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-neutral-700 mb-1">
                    Address / Gate Note
                  </label>
                  <input
                    value={poiForm.address}
                    onChange={(e) => setPoiForm({ ...poiForm, address: e.target.value })}
                    placeholder="Street address or gate identifier"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    Data Provenance / Evidence Note
                    {poiForm.coordinatePrecisionStatus === 'VERIFIED_ENTRANCE'
                      ? ' * (min 10 chars)'
                      : ''}
                  </label>
                  <input
                    required={poiForm.coordinatePrecisionStatus === 'VERIFIED_ENTRANCE'}
                    minLength={poiForm.coordinatePrecisionStatus === 'VERIFIED_ENTRANCE' ? 10 : undefined}
                    value={poiForm.dataProvenance}
                    onChange={(e) => setPoiForm({ ...poiForm, dataProvenance: e.target.value })}
                    placeholder="Source verification reference or gate survey evidence"
                    className="w-full border border-neutral-300 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div className="flex items-end">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 pb-2">
                    <input
                      type="checkbox"
                      checked={poiForm.isVerified}
                      onChange={(e) => setPoiForm({ ...poiForm, isVerified: e.target.checked })}
                    />
                    <span>Mark Verified (Public Eligible)</span>
                  </label>
                </div>
              </div>
              {poiForm.coordinatePrecisionStatus === 'VERIFIED_ENTRANCE' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5">
                  <div className="font-display font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>Verified Entrance Governance Confirmation Required</span>
                  </div>
                  <p className="text-[11px] text-amber-900">
                    Only SUPER_ADMIN, ADMIN, and VERIFICATION_EXECUTIVE may create a Verified Entrance record. Provide at least 10 characters of provenance evidence.
                  </p>
                  <label className="flex items-start gap-2 pt-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={poiConfirmVerifiedEntrance}
                      onChange={(e) => setPoiConfirmVerifiedEntrance(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className="text-[11px] font-medium">
                      I confirm these coordinates represent a verified exact entrance or gate and not a facility/campus centre.
                    </span>
                  </label>
                </div>
              )}
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-neutral-600">{poiSubmitStatus}</span>
                <button
                  type="submit"
                  disabled={poiSubmitting}
                  className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-display font-semibold hover:bg-neutral-800 disabled:opacity-50"
                >
                  {poiSubmitting ? 'Saving…' : 'Save POI Record'}
                </button>
              </div>
            </form>
          )}

          {/* Corridor Coverage Grid */}
          <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-700">
                Metro &amp; Regional Corridor POI Coverage ({corridorCoverage.length} Registered Corridors)
              </h3>
              <span className="text-[11px] text-neutral-500">
                Zero-POI corridors require verified OSM/official curation
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
              {corridorCoverage.map((c) => (
                <div
                  key={c.slug}
                  className={`px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between ${
                    c.poiCount > 0
                      ? 'bg-emerald-50/50 border-emerald-200 text-neutral-800'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-500'
                  }`}
                >
                  <span className="truncate font-medium">{c.name}</span>
                  <span className="font-mono font-bold ml-1 shrink-0">{c.poiCount}</span>
                </div>
              ))}
            </div>
          </div>

          {poiDuplicates.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 space-y-1">
              <div className="font-display font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Duplicate POI Candidates Detected ({poiDuplicates.length})</span>
              </div>
              {poiDuplicates.slice(0, 5).map((d, idx) => (
                <div key={idx} className="font-mono text-[11px]">
                  {d.primaryName} ↔ {d.duplicateName} ({d.reason})
                </div>
              ))}
            </div>
          )}

          {/* POI Filters & Table */}
          <div className="flex flex-wrap items-center gap-3 bg-white border border-neutral-200 rounded-xl p-3.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={poiSearch}
                onChange={(e) => setPoiSearch(e.target.value)}
                placeholder="Search POI name, locality, address..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <select
              value={poiCategoryFilter}
              onChange={(e) => setPoiCategoryFilter(e.target.value)}
              className="text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">All Categories</option>
              {POI_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={poiVerifiedFilter}
              onChange={(e) => setPoiVerifiedFilter(e.target.value)}
              className="text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="VERIFIED">Verified Only</option>
              <option value="UNVERIFIED">Unverified Only</option>
              <option value="NON_OPERATIONAL">Non-Operational</option>
            </select>
            <select
              value={poiPrecisionFilter}
              onChange={(e) => setPoiPrecisionFilter(e.target.value)}
              className="text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white"
            >
              <option value="ALL">All Precision States</option>
              <option value="VERIFIED_ENTRANCE">Verified Entrance</option>
              <option value="VERIFIED_FACILITY_OR_CAMPUS_REFERENCE">Facility Reference</option>
              <option value="CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW">
                Under Review (Candidate)
              </option>
              <option value="UNVERIFIED_LEGACY_COORDINATE">Approximate Reference (Legacy)</option>
              <option value="NEEDS_MANUAL_VERIFICATION">Needs Manual Verification</option>
            </select>
          </div>

          {poiLoading ? (
            <AdminLoadingState />
          ) : poiError ? (
            <AdminErrorState error={poiError} onRetry={loadPois} />
          ) : (
            <div className="bg-white border border-neutral-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-display uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4">POI Name</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Locality / Corridor</th>
                    <th className="py-3 px-4">Coordinates</th>
                    <th className="py-3 px-4">Coordinate Precision</th>
                    <th className="py-3 px-4">Source &amp; Provenance</th>
                    <th className="py-3 px-4">Operational Status</th>
                    <th className="py-3 px-4 text-right">Governance Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {poiItems.map((poi) => {
                    const precisionBadge = getAdminPrecisionBadge(poi.coordinatePrecisionStatus);
                    const needsReview =
                      !poi.isVerified ||
                      poi.coordinatePrecisionStatus ===
                        'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW';
                    return (
                      <tr key={poi.id} className="hover:bg-neutral-50/70">
                        <td className="py-3 px-4 font-display font-semibold text-neutral-900">
                          <div>{poi.name}</div>
                          {needsReview && (
                            <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-mono text-amber-800">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              Needs Manual Review
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-neutral-700">
                          {poi.category}
                        </td>
                        <td className="py-3 px-4 text-neutral-600">
                          {poi.locality || '—'}
                          {poi.corridor && (
                            <span className="ml-1.5 text-[10px] font-mono text-neutral-400">
                              ({poi.corridor})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-neutral-600 whitespace-nowrap">
                          {poi.latitude.toFixed(5)}, {poi.longitude.toFixed(5)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            data-admin-precision-badge={
                              poi.coordinatePrecisionStatus || 'UNVERIFIED_LEGACY_COORDINATE'
                            }
                            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-display font-semibold whitespace-nowrap ${precisionBadge.className}`}
                          >
                            {precisionBadge.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-neutral-600 max-w-[200px]">
                          <div className="font-mono text-[10px] text-neutral-700">
                            {poi.sourceProvider || 'LEGACY_SEED'}
                          </div>
                          {poi.dataProvenance && (
                            <div
                              title={poi.dataProvenance}
                              className="text-[10px] text-neutral-500 truncate mt-0.5"
                            >
                              {poi.dataProvenance}
                            </div>
                          )}
                          <div className="text-[10px] font-mono text-neutral-400 mt-0.5">
                            {poi.lastVerifiedAt
                              ? `Verified: ${new Date(poi.lastVerifiedAt).toLocaleDateString()}`
                              : 'Unverified timestamp'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                              poi.operationalStatus === 'OPERATIONAL' || !poi.operationalStatus
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {poi.operationalStatus || 'OPERATIONAL'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPrecisionReviewModal(poi)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-display font-semibold border border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50 cursor-pointer"
                            >
                              Classify
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePoiVerify(poi)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-semibold border cursor-pointer ${
                                poi.isVerified
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                  : 'bg-neutral-100 border-neutral-300 text-neutral-700 hover:bg-neutral-200'
                              }`}
                            >
                              {poi.isVerified ? 'Verified' : 'Unverified'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Coordinate Precision Review & Classification Modal */}
          {reviewingPoi && (() => {
            const currentStatus =
              reviewingPoi.coordinatePrecisionStatus || 'UNVERIFIED_LEGACY_COORDINATE';
            const isEntranceTransition =
              reviewPrecisionValue === 'VERIFIED_ENTRANCE' &&
              currentStatus !== 'VERIFIED_ENTRANCE';
            const isPromotion =
              isEntranceTransition ||
              ((currentStatus === 'CANDIDATE_COORDINATE_REQUIRES_ADMIN_REVIEW' ||
                currentStatus === 'UNVERIFIED_LEGACY_COORDINATE') &&
                reviewPrecisionValue === 'VERIFIED_FACILITY_OR_CAMPUS_REFERENCE');

            return (
              <div
                className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center p-4 sm:p-6 overflow-y-auto"
                role="dialog"
                aria-modal="true"
                aria-label={`Classify coordinate precision for ${reviewingPoi.name}`}
              >
                <form
                  onSubmit={handleSavePrecisionClassification}
                  className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-xl my-8 overflow-hidden text-xs"
                >
                  <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-200 bg-neutral-50">
                    <div>
                      <h3 className="text-sm font-display font-bold text-neutral-900">
                        Coordinate Precision Review — {reviewingPoi.name}
                      </h3>
                      <p className="text-[11px] text-neutral-500">
                        {reviewingPoi.category} · {reviewingPoi.locality || reviewingPoi.city}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReviewingPoi(null)}
                      className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/70"
                      aria-label="Close precision review modal"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4">
                    {/* Preserved coordinate & provenance snapshot */}
                    <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider font-display text-neutral-500 block">
                          Preserved Coordinates (Unchanged)
                        </span>
                        <span className="font-mono font-semibold text-neutral-900">
                          {reviewingPoi.latitude.toFixed(6)}, {reviewingPoi.longitude.toFixed(6)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider font-display text-neutral-500 block">
                          Verification &amp; Source
                        </span>
                        <span className="font-mono text-neutral-800">
                          {reviewingPoi.isVerified ? 'is_verified = true' : 'is_verified = false'} ·{' '}
                          {reviewingPoi.sourceProvider || 'LEGACY_SEED'}
                        </span>
                      </div>
                    </div>

                    {/* 4-state precision selector */}
                    <div className="space-y-2">
                      <label className="block font-display font-bold text-neutral-800">
                        Coordinate Precision Classification
                      </label>
                      <div className="space-y-2">
                        {PRECISION_OPTIONS.map((opt) => {
                          const selected = reviewPrecisionValue === opt.value;
                          return (
                            <label
                              key={opt.value}
                              className={`block p-3 rounded-xl border cursor-pointer transition-colors ${
                                selected
                                  ? 'border-[#111111] bg-neutral-50'
                                  : 'border-neutral-200 hover:border-neutral-300'
                              }`}
                            >
                              <div className="flex items-start gap-2.5">
                                <input
                                  type="radio"
                                  name="coordinatePrecisionStatus"
                                  value={opt.value}
                                  checked={selected}
                                  onChange={() => {
                                    setReviewPrecisionValue(opt.value);
                                    setReviewConfirmChecked(false);
                                    setReviewError(null);
                                  }}
                                  className="mt-0.5"
                                />
                                <div>
                                  <div className="font-display font-semibold text-neutral-900">
                                    {opt.label}{' '}
                                    <span className="font-mono text-[10px] font-normal text-neutral-500">
                                      ({opt.value})
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-neutral-600 mt-0.5">
                                    {opt.shortDesc}
                                  </p>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Provenance note */}
                    <div>
                      <label className="block font-display font-semibold text-neutral-700 mb-1">
                        Data Provenance / Evidence Note{' '}
                        {isEntranceTransition
                          ? '(Required — minimum 10 characters for Verified Entrance)'
                          : '(Optional — leave unchanged if no new evidence)'}
                      </label>
                      <input
                        type="text"
                        required={isEntranceTransition}
                        minLength={isEntranceTransition ? 10 : undefined}
                        value={reviewProvenanceNote}
                        onChange={(e) => setReviewProvenanceNote(e.target.value)}
                        placeholder="Record audit ledger, gate survey, or official evidence reference"
                        className="w-full border border-neutral-300 rounded-lg px-3 py-2 text-xs"
                      />
                    </div>

                    {/* Promotion warning & explicit confirmation */}
                    {isPromotion && (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                        <div className="flex items-center gap-1.5 font-display font-bold text-amber-900">
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                          <span>
                            {isEntranceTransition
                              ? 'Verified Entrance Governance Confirmation Required'
                              : 'Promotion Governance Confirmation Required'}
                          </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-900">
                          You are transitioning this record from <code>{currentStatus}</code> to{' '}
                          <code>{reviewPrecisionValue}</code>. Choose{' '}
                          <strong>Verified Entrance</strong> ONLY if the exact gate or station
                          entrance has been verified with documented provenance (restricted to
                          SUPER_ADMIN, ADMIN, and VERIFICATION_EXECUTIVE); use{' '}
                          <strong>Facility Reference</strong> for campus or building centres. Saving
                          this classification preserves existing coordinates and will NOT
                          automatically change <code>is_verified</code> or{' '}
                          <code>last_verified_at</code>.
                        </p>
                        <label className="flex items-start gap-2 pt-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={reviewConfirmChecked}
                            onChange={(e) => setReviewConfirmChecked(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span className="text-[11px] font-medium text-amber-950">
                            {isEntranceTransition
                              ? 'I confirm these coordinates represent a verified exact entrance/gate backed by the provenance evidence above.'
                              : 'I confirm the selected precision state accurately reflects whether these coordinates represent an exact entrance or a facility/campus reference.'}
                          </span>
                        </label>
                      </div>
                    )}

                    {reviewError && (
                      <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                        {reviewError}
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-3.5 border-t border-neutral-200 bg-neutral-50 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewingPoi(null)}
                      className="px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-neutral-700 font-display font-semibold hover:bg-neutral-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        reviewSaving ||
                        (isPromotion && !reviewConfirmChecked) ||
                        (isEntranceTransition && reviewProvenanceNote.trim().length < 10)
                      }
                      className="px-4 py-2 rounded-lg bg-[#111111] text-white font-display font-semibold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                    >
                      {reviewSaving ? 'Saving…' : 'Save Precision Classification'}
                    </button>
                  </div>
                </form>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 3: OSM OVERPASS DRY-RUN PREVIEW */}
      {activeTab === 'OVERPASS' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
            <div className="space-y-1">
              <h3 className="text-sm font-display font-bold text-neutral-900">
                OpenStreetMap Overpass Corridor Preview (Strictly Read-Only Dry-Run)
              </h3>
              <p className="text-xs text-neutral-600">
                Queries permitted public OpenStreetMap Overpass API endpoints (ODbL) for a registered corridor without mutating the database. Under-construction or disused tags are automatically flagged.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                  Target Corridor
                </label>
                <select
                  value={selectedCorridor}
                  onChange={(e) => setSelectedCorridor(e.target.value)}
                  className="text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white min-w-[200px]"
                >
                  {(corridorCoverage.length > 0
                    ? corridorCoverage
                    : [{ slug: 'entally', name: 'Entally' }]
                  ).map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">
                  Search Radius (m)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={8000}
                  step={500}
                  value={overpassRadius}
                  onChange={(e) => setOverpassRadius(Number(e.target.value))}
                  className="text-xs font-mono border border-neutral-300 rounded-lg px-3 py-2 w-28"
                />
              </div>
              <button
                type="button"
                disabled={overpassLoading}
                onClick={handleRunOverpassPreview}
                className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-display font-semibold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
              >
                {overpassLoading ? 'Querying Overpass…' : 'Run Dry-Run Preview'}
              </button>
            </div>
          </div>

          {overpassError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800">
              {overpassError}
            </div>
          )}

          {overpassResult && (
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2">
                <div className="font-display font-bold text-neutral-900">
                  Corridor: {overpassResult.corridor?.name} — {overpassResult.candidates?.length || 0} Parsed Candidates
                </div>
                <span className="text-[11px] text-neutral-500">{overpassResult.attribution}</span>
              </div>
              {overpassResult.error && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                  {overpassResult.error}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  Valid New: <strong>{overpassResult.validNewCandidates}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200">
                  Duplicates: <strong>{overpassResult.duplicateCandidates}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  Non-Operational: <strong>{overpassResult.nonOperationalCandidates}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                  Invalid: <strong>{overpassResult.invalidCandidates}</strong>
                </div>
              </div>
              {Array.isArray(overpassResult.candidates) && overpassResult.candidates.length > 0 && (
                <div className="max-h-80 overflow-y-auto border border-neutral-200 rounded-lg divide-y divide-neutral-100">
                  {overpassResult.candidates.slice(0, 40).map((c: any) => (
                    <div
                      key={c.externalProviderId}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-neutral-900">{c.name}</span>
                        <span className="ml-2 text-[10px] font-mono text-neutral-500">
                          {c.category} · {c.operationalStatus}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                        {c.latitude}, {c.longitude}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SCHEMA MIGRATION GATE */}
      {activeTab === 'MIGRATION' && (
        <div className="bg-white border border-neutral-200 rounded-xl p-5 space-y-4 text-xs">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-display font-bold text-neutral-900">
                Database Migration Approval Gate (Migration 0017 Applied · Migration 0018 Pending Approval)
              </h3>
              <p className="text-neutral-600 mt-1 leading-relaxed">
                Migration <code>0017_location_connectivity_governance.sql</code> is applied on Neon Preview <code>test_DB</code>. Migration <code>0018_poi_coordinate_precision_governance.sql</code> (and rollback <code>docs/poi-coordinate-precision-migration-0018-rollback.sql</code>) are prepared in the workspace and await explicit execution approval.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
              <div className="font-display font-bold text-neutral-900">
                1. Migration 0017 — Provenance &amp; Routes (Applied)
              </div>
              <p className="text-neutral-600 leading-relaxed">
                Added 7 project provenance columns, 7 POI governance columns on <code>places</code>, and the persistent <code>project_place_routes</code> cache table.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1">
              <div className="font-display font-bold text-amber-950">
                2. Migration 0018 — Coordinate Precision (Pending)
              </div>
              <p className="text-amber-900 leading-relaxed">
                Adds <code>places.coordinate_precision_status</code> (<code>VARCHAR(48) NOT NULL DEFAULT &apos;UNVERIFIED_LEGACY_COORDINATE&apos;</code>) with a strict 4-state <code>CHECK</code> constraint and zero row rewrites.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
              <div className="font-display font-bold text-neutral-900">
                3. Pre-Migration Compatibility Fallback
              </div>
              <p className="text-neutral-600 leading-relaxed">
                Until Migration 0018 is executed, reads safely fall back to <code>UNVERIFIED_LEGACY_COORDINATE</code> while preserving all 0017 columns; precision writes fail explicitly with HTTP 409 until 0018 is applied.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
