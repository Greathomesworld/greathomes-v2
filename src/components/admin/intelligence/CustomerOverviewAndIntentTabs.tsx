'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Compass,
  Edit3,
  Lock,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import {
  CUSTOMER_INTEREST_STATUSES,
  CUSTOMER_INTEREST_TYPES,
  type AreaBasisType,
  type Customer360ProfileDto,
  type CustomerInterestDto,
  type CustomerInterestStatus,
  type CustomerInterestType,
} from '@/src/domain/visitorIntelligence/entities';
import {
  AREA_BASIS_OPTIONS,
  formatAreaBasisLabel,
  formatIndianPrice,
  formatInterestTypeLabel,
  type CustomerWorkspaceTabId,
} from './CustomerWorkspaceShared';

interface CatalogOption {
  id: string;
  label: string;
  locationName?: string;
}

interface ConfigOption {
  id: string;
  projectId: string;
  label: string;
}

export function CustomerOverviewTab({
  profile,
  onJumpToTab,
}: {
  profile: Customer360ProfileDto;
  onJumpToTab: (tab: CustomerWorkspaceTabId) => void;
}) {
  const actions = profile.nextBestActions || [];
  const { intent, attribution } = profile;

  return (
    <div className="space-y-6">
      {/* Recommended Next Best Actions (Factual & Evidence-Backed) */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-3">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#E85D3F]" />
              Recommended Next Best Actions ({actions.length})
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Deterministic CRM follow-up recommendations derived strictly from enquiries, site visits, buying interests, and observed discovery behavior.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab('intent')}
            className="px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Manage Buying Interests ({profile.interests?.length ?? 0})
          </button>
        </div>

        {actions.length === 0 ? (
          <div className="py-6 text-center text-xs font-body text-neutral-500 bg-neutral-50 rounded-lg border border-neutral-200">
            No pending CRM actions triggered for this buyer right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {actions.map((nba) => (
              <div
                key={nba.id}
                className="p-4 rounded-xl border border-neutral-200 bg-[#FAFAF8] flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-display font-semibold">
                    <span
                      className={`px-2 py-0.5 rounded border ${
                        nba.priority === 'HIGH'
                          ? 'bg-[#FFF5EE] text-[#C84327] border-[rgba(232,93,63,0.3)]'
                          : nba.priority === 'MEDIUM'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-neutral-100 text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {nba.priority} PRIORITY
                    </span>
                    <span className="text-neutral-500 font-mono">
                      Channel: {nba.recommendedChannel.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="text-sm font-display font-bold text-neutral-900">
                    {nba.title}
                  </div>
                  <p className="text-xs font-body text-neutral-600 leading-relaxed">
                    {nba.rationale}
                  </p>

                  {nba.evidenceFacts.length > 0 && (
                    <ul className="space-y-1 pt-1 text-[11px] font-body text-neutral-600">
                      {nba.evidenceFacts.map((fact, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-neutral-400 select-none">·</span>
                          <span>{fact}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="pt-2 border-t border-neutral-200/80 flex items-center justify-between text-xs">
                  <span className="text-[11px] font-body text-neutral-500 truncate max-w-[60%]">
                    {nba.relatedTitle || nba.code.replace(/_/g, ' ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpToTab(nba.targetTab)}
                    className="inline-flex items-center gap-1 font-display font-semibold text-[#111111] hover:text-[#E85D3F] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open {nba.targetTab}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Explicit Choices vs Observed Discovery Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="border-b border-neutral-100 pb-3">
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Explicit Customer Choices
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Declared in Preferences, Saved Homes, and Watchlists.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-neutral-500 font-display font-semibold">Preferred Mode</div>
              <div className="font-display font-bold text-neutral-900 mt-0.5">
                {intent.explicitChoices.preferredMode}
              </div>
            </div>
            <div>
              <div className="text-neutral-500 font-display font-semibold">Stated Budget Range</div>
              <div className="font-mono tabular-nums font-bold text-emerald-800 mt-0.5">
                {formatIndianPrice(intent.explicitChoices.budgetMin)} –{' '}
                {formatIndianPrice(intent.explicitChoices.budgetMax)}
              </div>
            </div>
            <div>
              <div className="text-neutral-500 font-display font-semibold">Preferred Localities</div>
              <div className="font-body font-medium text-neutral-900 mt-0.5">
                {intent.explicitChoices.preferredLocations.length > 0
                  ? intent.explicitChoices.preferredLocations.join(', ')
                  : 'None explicitly saved'}
              </div>
            </div>
            <div>
              <div className="text-neutral-500 font-display font-semibold">Preferred BHK</div>
              <div className="font-body font-medium text-neutral-900 mt-0.5 tabular-nums">
                {intent.explicitChoices.preferredBhk.length > 0
                  ? intent.explicitChoices.preferredBhk.join(', ')
                  : 'None explicitly saved'}
              </div>
            </div>
            <div>
              <div className="text-neutral-500 font-display font-semibold">Watched Localities</div>
              <div className="font-body font-medium text-neutral-900 mt-0.5">
                {intent.explicitChoices.watchedLocations.length > 0
                  ? intent.explicitChoices.watchedLocations.join(', ')
                  : 'None'}
              </div>
            </div>
            <div>
              <div className="text-neutral-500 font-display font-semibold">Watched Projects</div>
              <div className="font-body font-medium text-neutral-900 mt-0.5">
                {intent.explicitChoices.watchedProjects.length > 0
                  ? intent.explicitChoices.watchedProjects.join(', ')
                  : 'None'}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="border-b border-neutral-100 pb-3">
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Observed Discovery Signals
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Aggregated from views, filters, and comparisons. Carpet, Built-Up, and Super Built-Up bases remain separated.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-neutral-500 font-display font-semibold">
                Most Browsed Localities
              </div>
              <div className="mt-1 space-y-1 font-body">
                {intent.observedSignals.mostViewedLocations.length === 0 ? (
                  <span className="text-neutral-400">No locality views yet</span>
                ) : (
                  intent.observedSignals.mostViewedLocations.map((loc) => (
                    <div key={loc.name} className="flex items-center justify-between pr-3">
                      <span className="font-medium text-neutral-900 truncate">{loc.name}</span>
                      <span className="font-mono tabular-nums text-neutral-500">{loc.count}x</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="text-neutral-500 font-display font-semibold">
                Most Searched / Viewed BHK
              </div>
              <div className="mt-1 space-y-1 font-body">
                {intent.observedSignals.mostSearchedBhk.length === 0 ? (
                  <span className="text-neutral-400">No BHK signals yet</span>
                ) : (
                  intent.observedSignals.mostSearchedBhk.map((b) => (
                    <div key={b.bhk} className="flex items-center justify-between pr-3">
                      <span className="font-medium text-neutral-900">{b.bhk}</span>
                      <span className="font-mono tabular-nums text-neutral-500">{b.count}x</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="col-span-2 pt-3 border-t border-neutral-100">
              <div className="text-neutral-500 font-display font-semibold mb-2">
                Observed Area-Basis Breakdown (Never Mixed)
              </div>
              {intent.observedSignals.areaBasisBreakdown.length === 0 ? (
                <div className="text-neutral-400 font-body">
                  No area-basis specific events recorded yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {intent.observedSignals.areaBasisBreakdown.map((ab) => (
                    <div
                      key={ab.areaBasis}
                      className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200"
                    >
                      <div className="font-display text-[11px] font-bold text-neutral-900">
                        {formatAreaBasisLabel(ab.areaBasis)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-neutral-600 mt-0.5">
                        {ab.eventCount} event(s)
                        {ab.minSqft
                          ? ` · ${ab.minSqft}${
                              ab.maxSqft && ab.maxSqft !== ab.minSqft ? `–${ab.maxSqft}` : ''
                            } sq.ft.`
                          : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {intent.observedSignals.repeatedPropertyViews.length > 0 && (
              <div className="col-span-2 pt-3 border-t border-neutral-100">
                <div className="text-neutral-500 font-display font-semibold mb-1.5">
                  Repeatedly Viewed Properties
                </div>
                <div className="space-y-1.5 font-body">
                  {intent.observedSignals.repeatedPropertyViews.slice(0, 5).map((rv) => (
                    <div
                      key={`${rv.entityType}-${rv.entityId}`}
                      className="flex items-center justify-between text-xs py-1 border-b border-neutral-100 last:border-0"
                    >
                      <span className="font-medium text-neutral-900">{rv.title}</span>
                      <span className="font-mono tabular-nums text-amber-800 font-semibold">
                        {rv.viewCount} views
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Attribution & Factual Evidence Strip */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-3">
          <h2 className="text-sm font-display font-bold text-neutral-900">
            Acquisition Attribution & Factual Evidence Indicators
          </h2>
          <button
            type="button"
            onClick={() => onJumpToTab('location')}
            className="text-xs font-display font-semibold text-[#E85D3F] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Sessions & Location Details →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <div className="text-neutral-500 font-display font-semibold">First Touch</div>
            <div className="font-mono text-neutral-900 mt-0.5">
              {attribution.firstTouch.utmSource || 'direct'} /{' '}
              {attribution.firstTouch.utmMedium || 'none'}
            </div>
            <div className="text-[11px] font-body text-neutral-500 truncate">
              Landing: {attribution.firstTouch.landingPath || '/'}
            </div>
          </div>
          <div>
            <div className="text-neutral-500 font-display font-semibold">Latest Touch</div>
            <div className="font-mono text-neutral-900 mt-0.5">
              {attribution.latestTouch.utmSource || 'direct'} /{' '}
              {attribution.latestTouch.utmMedium || 'none'}
            </div>
            <div className="text-[11px] font-body text-neutral-500 truncate">
              Landing: {attribution.latestTouch.landingPath || '/'}
            </div>
          </div>
          <div>
            <div className="text-neutral-500 font-display font-semibold">Devices & Identity Links</div>
            <div className="font-display font-bold text-neutral-900 mt-0.5 tabular-nums">
              {attribution.devicesUsed.join(', ') || 'UNKNOWN'}
            </div>
            <div className="text-[11px] font-body text-neutral-500 tabular-nums">
              {attribution.linkedVisitorIds.length} linked browser ID(s) ·{' '}
              {attribution.totalSessions} session(s)
            </div>
          </div>
        </div>

        {intent.evidenceIndicators.length > 0 && (
          <div className="pt-3 border-t border-neutral-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {intent.evidenceIndicators.map((ind, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg bg-neutral-50 border border-neutral-200"
              >
                <div className="font-display font-semibold text-neutral-900">{ind.label}</div>
                <div className="text-[11px] font-body text-neutral-600 mt-0.5">{ind.detail}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CustomerIntentTab({
  customerId,
  profile,
  onMutated,
}: {
  customerId: string;
  profile: Customer360ProfileDto;
  onMutated: () => Promise<void>;
}) {
  const canWrite = Boolean(profile.canWriteIntelligence);
  const interests = profile.interests || [];

  const [statusFilter, setStatusFilter] = useState<'ALL' | CustomerInterestStatus>('ALL');
  const [syncing, setSyncing] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  // Create / Edit drawer modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingInterest, setEditingInterest] = useState<CustomerInterestDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [interestType, setInterestType] = useState<CustomerInterestType>('PROJECT');
  const [projectId, setProjectId] = useState('');
  const [configurationId, setConfigurationId] = useState('');
  const [resaleListingId, setResaleListingId] = useState('');
  const [rentalListingId, setRentalListingId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [title, setTitle] = useState('');
  const [preferredBhk, setPreferredBhk] = useState('');
  const [areaBasis, setAreaBasis] = useState<'' | AreaBasisType>('');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [status, setStatus] = useState<CustomerInterestStatus>('ACTIVE');
  const [priority, setPriority] = useState('50');
  const [notes, setNotes] = useState('');

  // Catalog dropdown data
  const [projects, setProjects] = useState<CatalogOption[]>([]);
  const [locations, setLocations] = useState<CatalogOption[]>([]);
  const [resaleListings, setResaleListings] = useState<CatalogOption[]>([]);
  const [rentalListings, setRentalListings] = useState<CatalogOption[]>([]);
  const [configsForProject, setConfigsForProject] = useState<ConfigOption[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<CustomerInterestDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!editorOpen || catalogLoaded) return;
    let active = true;
    (async () => {
      try {
        const headers = getAdminHeaders();
        const [projRes, locRes, resaleRes, rentalRes] = await Promise.all([
          fetch('/api/projects?fields=minimal&limit=100', { headers }).catch(() => null),
          fetch('/api/locations?fields=minimal', { headers }).catch(() => null),
          fetch('/api/resale?lifecycleStatus=PUBLISHED', { headers }).catch(() => null),
          fetch('/api/rent?lifecycleStatus=PUBLISHED', { headers }).catch(() => null),
        ]);
        if (!active) return;

        if (projRes?.ok) {
          const j = await projRes.json().catch(() => ({}));
          const rows = Array.isArray(j?.data) ? j.data : [];
          setProjects(
            rows.map((p: any) => ({
              id: p.id,
              label: p.name,
              locationName: p.locationName || undefined,
            }))
          );
        }
        if (locRes?.ok) {
          const j = await locRes.json().catch(() => []);
          const rows = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [];
          setLocations(
            rows.map((l: any) => ({
              id: l.id,
              label: l.name,
            }))
          );
        }
        if (resaleRes?.ok) {
          const j = await resaleRes.json().catch(() => ({}));
          const rows = Array.isArray(j?.data) ? j.data : [];
          setResaleListings(
            rows.map((r: any) => ({
              id: r.id,
              label:
                r.title ||
                `${r.bedroomCount || ''} BHK ${r.propertyType || 'Resale'} (${r.slug || r.id.slice(0, 8)})`.trim(),
            }))
          );
        }
        if (rentalRes?.ok) {
          const j = await rentalRes.json().catch(() => ({}));
          const rows = Array.isArray(j?.data) ? j.data : [];
          setRentalListings(
            rows.map((r: any) => ({
              id: r.id,
              label:
                r.title ||
                `${r.bedroomCount || ''} BHK ${r.propertyType || 'Rental'} (${r.slug || r.id.slice(0, 8)})`.trim(),
            }))
          );
        }
        setCatalogLoaded(true);
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      active = false;
    };
  }, [editorOpen, catalogLoaded]);

  useEffect(() => {
    if (!editorOpen || interestType !== 'CONFIGURATION' || !projectId) {
      setConfigsForProject([]);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/configurations?projectId=${encodeURIComponent(projectId)}&limit=100`,
          { headers: getAdminHeaders() }
        );
        if (!active || !res.ok) return;
        const json = await res.json().catch(() => ({}));
        const rows = Array.isArray(json?.data) ? json.data : [];
        setConfigsForProject(
          rows.map((c: any) => ({
            id: c.id,
            projectId: c.projectId || projectId,
            label: `${c.name}${c.bedroomCount ? ` (${c.bedroomCount} BHK)` : ''}`,
          }))
        );
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      active = false;
    };
  }, [editorOpen, interestType, projectId]);

  const filteredInterests = useMemo(() => {
    if (statusFilter === 'ALL') return interests;
    return interests.filter((i) => i.status === statusFilter);
  }, [interests, statusFilter]);

  const openCreateModal = () => {
    setEditingInterest(null);
    setInterestType('PROJECT');
    setProjectId('');
    setConfigurationId('');
    setResaleListingId('');
    setRentalListingId('');
    setLocationId('');
    setTitle('');
    setPreferredBhk('');
    setAreaBasis('');
    setBudgetMin('');
    setBudgetMax('');
    setStatus('ACTIVE');
    setPriority('50');
    setNotes('');
    setFormErr(null);
    setEditorOpen(true);
  };

  const openEditModal = (item: CustomerInterestDto) => {
    setEditingInterest(item);
    setInterestType(item.interestType);
    setProjectId(item.projectId || '');
    setConfigurationId(item.configurationId || '');
    setResaleListingId(item.resaleListingId || '');
    setRentalListingId(item.rentalListingId || '');
    setLocationId(item.locationId || '');
    setTitle(item.title || '');
    setPreferredBhk(item.preferredBhk !== null && item.preferredBhk !== undefined ? String(item.preferredBhk) : '');
    setAreaBasis(item.areaBasis || '');
    setBudgetMin(item.budgetMin !== null && item.budgetMin !== undefined ? String(item.budgetMin) : '');
    setBudgetMax(item.budgetMax !== null && item.budgetMax !== undefined ? String(item.budgetMax) : '');
    setStatus(item.status);
    setPriority(String(item.priority ?? 100));
    setNotes(item.notes || '');
    setFormErr(null);
    setEditorOpen(true);
  };

  const handleSyncSignals = async () => {
    setSyncing(true);
    setActionMsg(null);
    setActionErr(null);
    try {
      const res = await fetch(
        `/api/admin/customer-intelligence/customers/${encodeURIComponent(customerId)}/interests`,
        {
          method: 'POST',
          headers: {
            ...getAdminHeaders(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ mode: 'RECONCILE_SIGNALS' }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to sync buying signals.');
      }
      setActionMsg(
        `Signals synchronized: ${json.createdCount ?? 0} new interest(s) created, ${json.updatedCount ?? 0} updated.`
      );
      await onMutated();
    } catch (err: any) {
      setActionErr(err?.message || 'Unable to synchronize buying signals.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setActionErr(null);
    setActionMsg(null);

    if (preferredBhk.trim()) {
      const parsed = Number(preferredBhk);
      if (!Number.isFinite(parsed) || Math.abs(parsed * 2 - Math.round(parsed * 2)) > 1e-6) {
        setFormErr('Preferred BHK must be in 0.5 increments (for example 2, 2.5, or 3).');
        return;
      }
    }

    const payload: Record<string, any> = {
      interestType,
      projectId:
        interestType === 'PROJECT' || interestType === 'CONFIGURATION' ? projectId || null : null,
      configurationId: interestType === 'CONFIGURATION' ? configurationId || null : null,
      resaleListingId: interestType === 'RESALE_LISTING' ? resaleListingId || null : null,
      rentalListingId: interestType === 'RENTAL_LISTING' ? rentalListingId || null : null,
      locationId: interestType === 'LOCATION' ? locationId || null : null,
      title: title.trim(),
      preferredBhk: preferredBhk.trim() ? Number(preferredBhk) : null,
      areaBasis: areaBasis || null,
      budgetMin: budgetMin.trim() ? Number(budgetMin) : null,
      budgetMax: budgetMax.trim() ? Number(budgetMax) : null,
      status,
      priority: priority.trim() ? Number(priority) : 100,
      notes: notes.trim() || null,
    };

    setSaving(true);
    try {
      const url = editingInterest
        ? `/api/admin/customer-intelligence/customers/${encodeURIComponent(
            customerId
          )}/interests/${encodeURIComponent(editingInterest.id)}`
        : `/api/admin/customer-intelligence/customers/${encodeURIComponent(customerId)}/interests`;
      const res = await fetch(url, {
        method: editingInterest ? 'PATCH' : 'POST',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to save buying interest.');
      }
      setEditorOpen(false);
      setActionMsg(
        editingInterest
          ? `Updated interest "${json.item?.title || title}".`
          : `Added buying interest "${json.item?.title || title}".`
      );
      await onMutated();
    } catch (err: any) {
      setFormErr(err?.message || 'Unable to save buying interest.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPatch = async (
    item: CustomerInterestDto,
    patch: { status?: CustomerInterestStatus; priority?: number }
  ) => {
    setActionErr(null);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/admin/customer-intelligence/customers/${encodeURIComponent(
          customerId
        )}/interests/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',
          headers: {
            ...getAdminHeaders(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(patch),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to update interest.');
      }
      setActionMsg(`Updated "${item.title}" to ${patch.status || `priority ${patch.priority}`}.`);
      await onMutated();
    } catch (err: any) {
      setActionErr(err?.message || 'Failed to update buying interest.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/admin/customer-intelligence/customers/${encodeURIComponent(
          customerId
        )}/interests/${encodeURIComponent(deleteTarget.id)}`,
        {
          method: 'DELETE',
          headers: getAdminHeaders(),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to delete interest.');
      }
      setActionMsg(`Deleted buying interest "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await onMutated();
    } catch (err: any) {
      setActionErr(err?.message || 'Unable to delete buying interest.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {!canWrite && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-body">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Read-only intelligence role: creating, editing, syncing, or deleting structured buying interests requires a Sales or Admin role.
          </span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-base font-display font-bold text-neutral-900 flex items-center gap-2">
              <Target className="w-4 h-4 text-[#E85D3F]" />
              Structured Buying Interests ({interests.length})
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Canonical property, configuration, and micro-market buying requirements with separated area bases and factual signal provenance.
            </p>
          </div>

          {canWrite && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleSyncSignals}
                disabled={syncing}
                data-testid="sync-buying-signals-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing Signals…' : 'Sync Signals'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                data-testid="add-buying-interest-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#E85D3F]" />
                <span>Add Buying Interest</span>
              </button>
            </div>
          )}
        </div>

        {actionMsg && (
          <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-body text-emerald-900">
            {actionMsg}
          </div>
        )}
        {actionErr && (
          <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-body text-red-800">
            {actionErr}
          </div>
        )}

        {/* Status filter controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...CUSTOMER_INTEREST_STATUSES] as const).map((st) => {
            const count =
              st === 'ALL'
                ? interests.length
                : interests.filter((i) => i.status === st).length;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-display font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-neutral-900 text-white'
                    : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                }`}
              >
                {st} ({count})
              </button>
            );
          })}
        </div>

        {filteredInterests.length === 0 ? (
          <div className="py-10 text-center bg-[#FAFAF8] rounded-xl border border-neutral-200 space-y-3 px-4">
            <p className="text-xs font-body text-neutral-600">
              {interests.length === 0
                ? 'No structured buying interests saved for this customer yet.'
                : `No buying interests with status ${statusFilter}.`}
            </p>
            {canWrite && interests.length === 0 && (
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSyncSignals}
                  disabled={syncing}
                  className="px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-800 cursor-pointer"
                >
                  Sync From Existing Signals
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="px-3.5 py-2 rounded-lg bg-[#111111] text-white text-xs font-display font-semibold cursor-pointer"
                >
                  Add First Interest
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
            {filteredInterests.map((item) => (
              <div
                key={item.id}
                className="p-4 bg-white hover:bg-neutral-50/70 transition-colors space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-display font-semibold ${
                          item.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : item.status === 'CONVERTED'
                            ? 'bg-[#FFF5EE] text-[#C84327] border-[rgba(232,93,63,0.3)]'
                            : item.status === 'PAUSED'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-neutral-100 text-neutral-700 border-neutral-200'
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="font-display font-bold text-sm text-neutral-900 truncate">
                        {item.title}
                      </span>
                      <span className="text-[11px] font-body text-neutral-500">
                        · {formatInterestTypeLabel(item.interestType)}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                        · Priority {item.priority}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-body text-neutral-600 tabular-nums">
                      {item.targetLocationName && <span>Corridor: {item.targetLocationName}</span>}
                      {item.preferredBhk !== null && <span>· {item.preferredBhk} BHK</span>}
                      {item.areaBasis && <span>· {formatAreaBasisLabel(item.areaBasis)}</span>}
                      {(item.budgetMin !== null || item.budgetMax !== null) && (
                        <span className="font-mono text-emerald-800 font-medium">
                          · {formatIndianPrice(item.budgetMin)} – {formatIndianPrice(item.budgetMax)}
                        </span>
                      )}
                      {item.targetSlug && item.interestType === 'PROJECT' && (
                        <Link
                          href={`/projects/${item.targetSlug}`}
                          target="_blank"
                          className="inline-flex items-center gap-0.5 text-[#E85D3F] font-display font-semibold hover:underline"
                        >
                          View Project
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      )}
                    </div>

                    {item.notes && (
                      <p className="text-xs font-body text-neutral-600">{item.notes}</p>
                    )}

                    <div className="text-[11px] font-body text-neutral-400 tabular-nums flex flex-wrap items-center gap-3">
                      <span>
                        Last signal: {new Date(item.lastSignalAt).toLocaleString('en-IN')}
                      </span>
                      {item.evidenceSummary?.source && (
                        <span>· Source: {String(item.evidenceSummary.source).replace(/_/g, ' ')}</span>
                      )}
                      {item.evidenceSummary?.detail && (
                        <span>· {String(item.evidenceSummary.detail)}</span>
                      )}
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {item.status !== 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleQuickPatch(item, { status: 'ACTIVE' })}
                          className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-display font-semibold text-neutral-800 whitespace-nowrap cursor-pointer"
                        >
                          Activate
                        </button>
                      )}
                      {item.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleQuickPatch(item, { status: 'PAUSED' })}
                          className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-display font-semibold text-neutral-700 whitespace-nowrap cursor-pointer"
                        >
                          Pause
                        </button>
                      )}
                      {item.status !== 'CONVERTED' && (
                        <button
                          type="button"
                          onClick={() => handleQuickPatch(item, { status: 'CONVERTED' })}
                          className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-display font-semibold text-emerald-900 whitespace-nowrap cursor-pointer"
                        >
                          Mark Converted
                        </button>
                      )}
                      {item.status !== 'ARCHIVED' && (
                        <button
                          type="button"
                          onClick={() => handleQuickPatch(item, { status: 'ARCHIVED' })}
                          className="px-2.5 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-display font-semibold text-neutral-600 whitespace-nowrap cursor-pointer"
                        >
                          Archive
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label={`Edit ${item.title}`}
                        className="p-1.5 rounded border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-700 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded border border-neutral-200 bg-white hover:bg-red-50 text-neutral-600 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Buying Interest Modal */}
      {editorOpen && canWrite && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingInterest ? 'Edit Buying Interest' : 'Add Buying Interest'}
        >
          <div className="bg-white rounded-xl border border-neutral-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h3 className="text-base font-display font-bold text-neutral-900">
                {editingInterest ? 'Edit Buying Interest' : 'Add Structured Buying Interest'}
              </h3>
              <button
                type="button"
                onClick={() => !saving && setEditorOpen(false)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formErr && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-body text-red-800">
                {formErr}
              </div>
            )}

            <form onSubmit={handleSaveInterest} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Interest Target Type
                  </label>
                  <select
                    value={interestType}
                    onChange={(e) => {
                      const next = e.target.value as CustomerInterestType;
                      setInterestType(next);
                      if (next !== 'PROJECT' && next !== 'CONFIGURATION') setProjectId('');
                      if (next !== 'CONFIGURATION') setConfigurationId('');
                      if (next !== 'RESALE_LISTING') setResaleListingId('');
                      if (next !== 'RENTAL_LISTING') setRentalListingId('');
                      if (next !== 'LOCATION') setLocationId('');
                    }}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                  >
                    {CUSTOMER_INTEREST_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {formatInterestTypeLabel(t)}
                      </option>
                    ))}
                  </select>
                </div>

                {(interestType === 'PROJECT' || interestType === 'CONFIGURATION') && (
                  <div>
                    <label className="block font-display font-semibold text-neutral-700 mb-1">
                      Project
                    </label>
                    <select
                      value={projectId}
                      required
                      onChange={(e) => {
                        const val = e.target.value;
                        setProjectId(val);
                        setConfigurationId('');
                        if (!title.trim()) {
                          const found = projects.find((p) => p.id === val);
                          if (found) setTitle(found.label);
                        }
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                    >
                      <option value="">Select Project…</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {interestType === 'CONFIGURATION' && (
                  <div className="sm:col-span-2">
                    <label className="block font-display font-semibold text-neutral-700 mb-1">
                      Unit Configuration (Paired with Project)
                    </label>
                    <select
                      value={configurationId}
                      required
                      disabled={!projectId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfigurationId(val);
                        const found = configsForProject.find((c) => c.id === val);
                        if (found && !title.trim()) setTitle(found.label);
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900 disabled:bg-neutral-100"
                    >
                      <option value="">
                        {projectId ? 'Select Configuration…' : 'Select a Project first…'}
                      </option>
                      {configsForProject.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {interestType === 'RESALE_LISTING' && (
                  <div>
                    <label className="block font-display font-semibold text-neutral-700 mb-1">
                      Resale Listing
                    </label>
                    <select
                      value={resaleListingId}
                      required
                      onChange={(e) => {
                        const val = e.target.value;
                        setResaleListingId(val);
                        if (!title.trim()) {
                          const found = resaleListings.find((r) => r.id === val);
                          if (found) setTitle(found.label);
                        }
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                    >
                      <option value="">Select Resale Listing…</option>
                      {resaleListings.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {interestType === 'RENTAL_LISTING' && (
                  <div>
                    <label className="block font-display font-semibold text-neutral-700 mb-1">
                      Rental Listing
                    </label>
                    <select
                      value={rentalListingId}
                      required
                      onChange={(e) => {
                        const val = e.target.value;
                        setRentalListingId(val);
                        if (!title.trim()) {
                          const found = rentalListings.find((r) => r.id === val);
                          if (found) setTitle(found.label);
                        }
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                    >
                      <option value="">Select Rental Listing…</option>
                      {rentalListings.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {interestType === 'LOCATION' && (
                  <div>
                    <label className="block font-display font-semibold text-neutral-700 mb-1">
                      Kolkata Micro-Market / Corridor
                    </label>
                    <select
                      value={locationId}
                      required
                      onChange={(e) => {
                        const val = e.target.value;
                        setLocationId(val);
                        if (!title.trim()) {
                          const found = locations.find((l) => l.id === val);
                          if (found) setTitle(`${found.label} Requirement`);
                        }
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                    >
                      <option value="">Select Micro-Market…</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-display font-semibold text-neutral-700 mb-1">
                  Requirement Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required={interestType === 'OTHER'}
                  placeholder="e.g., 3 BHK Carpet Corner Unit in New Town (auto-filled if left blank for catalog target)"
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-body text-neutral-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Preferred BHK
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="99.5"
                    value={preferredBhk}
                    onChange={(e) => setPreferredBhk(e.target.value)}
                    placeholder="e.g. 2.5"
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono tabular-nums text-neutral-900"
                  />
                </div>

                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Area Basis
                  </label>
                  <select
                    value={areaBasis}
                    onChange={(e) => setAreaBasis(e.target.value as any)}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                  >
                    <option value="">Not specified</option>
                    {AREA_BASIS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CustomerInterestStatus)}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-body text-neutral-900"
                  >
                    {CUSTOMER_INTEREST_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Priority (Lower = Higher)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono tabular-nums text-neutral-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Budget Min (INR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50000"
                    value={budgetMin}
                    onChange={(e) => setBudgetMin(e.target.value)}
                    placeholder="e.g. 8500000"
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono tabular-nums text-neutral-900"
                  />
                </div>
                <div>
                  <label className="block font-display font-semibold text-neutral-700 mb-1">
                    Budget Max (INR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50000"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(e.target.value)}
                    placeholder="e.g. 12000000"
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono tabular-nums text-neutral-900"
                  />
                </div>
              </div>

              <div>
                <label className="block font-display font-semibold text-neutral-700 mb-1">
                  Sales Advisor Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Vastu facing preference, possession window, financing readiness..."
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-body text-neutral-900"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-display font-semibold text-neutral-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving…' : editingInterest ? 'Save Changes' : 'Create Interest'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AdminConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete Buying Interest"
        message={`Remove "${deleteTarget?.title || ''}" from this customer's structured buying interests? Historical telemetry and CRM enquiries remain preserved.`}
        confirmLabel="Delete Interest"
        isDestructive
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}
