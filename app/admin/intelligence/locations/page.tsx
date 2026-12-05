'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  Compass,
  Globe,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { IntelligenceWorkspaceNav } from '@/src/components/admin/intelligence/IntelligenceWorkspaceNav';
import { useIntelligenceCache } from '@/src/components/admin/intelligence/IntelligenceCacheContext';
import { IntelligenceLocationSkeleton } from '@/src/components/admin/intelligence/IntelligenceSkeletons';
import { KolkataCorridorSvgMap } from '@/src/components/admin/location/KolkataCorridorSvgMap';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import type {
  AdminLocationIntelligenceOverviewDto,
  AdminLocationObservationDto,
  LocationConsentStatus,
  LocationRetentionRunEntity,
} from '@/src/domain/locationIntelligence/entities';

function formatSourceLabel(sourceType: string): string {
  if (sourceType === 'BROWSER_GPS') return 'Browser GPS';
  if (sourceType === 'IP_EDGE') return 'Edge IP Geo';
  if (sourceType === 'IP_FALLBACK') return 'Local IP Geo';
  return sourceType;
}

export default function AdminLocationIntelligencePage() {
  const {
    sharedCounts,
    isAnyFetching,
    getCachedLocationOverview,
    fetchLocationOverview,
    invalidateLocationIntelligence,
    invalidateCustomerIntelligence,
  } = useIntelligenceCache();

  const initialLoc = getCachedLocationOverview();
  const [overview, setOverview] = useState<AdminLocationIntelligenceOverviewDto | null>(
    initialLoc?.data ?? null
  );
  const [loading, setLoading] = useState(!initialLoc);
  const [error, setError] = useState<string | null>(null);

  const [retentionBusy, setRetentionBusy] = useState(false);
  const [retentionMessage, setRetentionMessage] = useState<string | null>(null);
  const [retentionError, setRetentionError] = useState<string | null>(null);

  // Recent Observations Filters
  const [obsSourceFilter, setObsSourceFilter] = useState<string>('ALL');
  const [obsCorridorFilter, setObsCorridorFilter] = useState<string>('ALL');
  const [obsOnlyMoves, setObsOnlyMoves] = useState<boolean>(false);

  // Slide-over Visitor Geo History Drawer
  const [selectedVisitor, setSelectedVisitor] = useState<{
    visitorId: string;
    customerId: string | null;
  } | null>(null);
  const [visitorGeoLoading, setVisitorGeoLoading] = useState(false);
  const [visitorGeoError, setVisitorGeoError] = useState<string | null>(null);
  const [visitorGeoHistory, setVisitorGeoHistory] = useState<{
    visitorId: string;
    canViewPreciseCoordinates: boolean;
    consent: {
      status: LocationConsentStatus;
      triggerContext: string | null;
      policyVersion: string;
      grantedAt: string | null;
      revokedAt: string | null;
      expiresAt: string | null;
    } | null;
    observations: AdminLocationObservationDto[];
  } | null>(null);

  const loadOverview = useCallback(
    async (force = false) => {
      try {
        if (force || !getCachedLocationOverview()) {
          setLoading(true);
        }
        setError(null);
        const res = await fetchLocationOverview({
          force,
          onBackgroundUpdate: (fresh) => {
            setOverview(fresh.data);
          },
        });
        setOverview(res.data);
      } catch (err: any) {
        setError(err?.message || 'Unable to load Location Intelligence dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [fetchLocationOverview, getCachedLocationOverview]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const handleRetentionRun = async (dryRun: boolean) => {
    setRetentionBusy(true);
    setRetentionMessage(null);
    setRetentionError(null);
    try {
      const res = await fetch('/api/admin/location-intelligence/retention', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dryRun }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Retention maintenance request failed.');
      }
      const run = json.data as LocationRetentionRunEntity;
      setRetentionMessage(
        `${dryRun ? 'Dry-run preview' : 'Retention cleanup'} completed: ${
          run.preciseGpsCleared
        } GPS rows nullified, ${run.ipLocationsPurged} IP geo rows purged, ${
          run.consentsPurged
        } consent records purged, ${run.anonymousTelemetryPurged} anonymous visitors purged.`
      );
      if (!dryRun) {
        invalidateLocationIntelligence();
        invalidateCustomerIntelligence();
      }
      await loadOverview(true);
    } catch (err: any) {
      setRetentionError(err?.message || 'Unable to execute retention maintenance.');
    } finally {
      setRetentionBusy(false);
    }
  };

  const handleInspectVisitorGeo = async (visitorId: string, customerId: string | null) => {
    setSelectedVisitor({ visitorId, customerId });
    setVisitorGeoLoading(true);
    setVisitorGeoError(null);
    setVisitorGeoHistory(null);
    try {
      const res = await fetch(
        `/api/admin/location-intelligence/visitors/${encodeURIComponent(visitorId)}`,
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to load visitor location history.');
      }
      setVisitorGeoHistory(json.data);
    } catch (err: any) {
      setVisitorGeoError(err?.message || 'Unable to load visitor location history.');
    } finally {
      setVisitorGeoLoading(false);
    }
  };

  const availableCorridors = useMemo(() => {
    if (!overview?.recentObservations) return [];
    const set = new Set<string>();
    for (const obs of overview.recentObservations) {
      if (obs.nearestLocationName) set.add(obs.nearestLocationName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [overview?.recentObservations]);

  const filteredObservations = useMemo(() => {
    if (!overview?.recentObservations) return [];
    return overview.recentObservations.filter((obs) => {
      if (obsSourceFilter !== 'ALL' && obs.sourceType !== obsSourceFilter) return false;
      if (obsCorridorFilter !== 'ALL' && obs.nearestLocationName !== obsCorridorFilter) {
        return false;
      }
      if (obsOnlyMoves && !obs.isSignificantMove) return false;
      return true;
    });
  }, [overview?.recentObservations, obsSourceFilter, obsCorridorFilter, obsOnlyMoves]);

  const headerBlock = (
    <div>
      <AdminPageHeader
        title="Location Intelligence"
        description="First-party IP geographic origin, explicit browser GPS proximity, session movement, and Kolkata corridor demand."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Intelligence', href: '/admin/intelligence' },
          { label: 'Location Intelligence' },
        ]}
        primaryAction={{
          label: 'Refresh',
          onClick: () => void loadOverview(true),
          icon: <RefreshCw className="w-3.5 h-3.5" />,
        }}
      />
      <IntelligenceWorkspaceNav
        activeSection="locations"
        isFetching={loading || isAnyFetching}
        counts={{
          visitors: sharedCounts.visitors,
          customers: sharedCounts.customers,
        }}
      />
    </div>
  );

  if (loading && !overview) {
    return (
      <div className="space-y-6 pb-20">
        {headerBlock}
        <div className="px-4 sm:px-6">
          <IntelligenceLocationSkeleton />
        </div>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="space-y-6 pb-20">
        {headerBlock}
        <div className="px-4 sm:px-6">
          <AdminErrorState
            title="Location Intelligence Unavailable"
            error={error || 'No location intelligence payload returned.'}
            onRetry={() => void loadOverview(true)}
          />
        </div>
      </div>
    );
  }

  const { accessLevel, kpis, retentionPolicy } = overview;
  const canViewPreciseCoordinates = Boolean(accessLevel?.canViewPreciseCoordinates);
  const consentPromptedTotal =
    kpis.gpsConsentedVisitors + kpis.gpsDeniedVisitors + kpis.gpsRevokedVisitors;
  const hasAnyObservations = kpis.totalGeoObservations > 0;
  const hasAnyIpOrigin = kpis.ipOriginSessions > 0 || overview.originByCity.length > 0;
  const hasDailyTrendData = overview.dailyTrend.some(
    (d) => d.ipCaptures > 0 || d.gpsCaptures > 0 || d.significantMoves > 0
  );

  return (
    <div className="space-y-6 pb-20">
      {headerBlock}

      {/* RBAC Precision Scope Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-neutral-200 text-xs">
        <div className="flex items-center gap-2 text-neutral-700">
          {canViewPreciseCoordinates ? (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong className="font-display text-neutral-900">
                  Privileged Location Scope Active
                </strong>{' '}
                — Exact GPS coordinates and retention maintenance actions are enabled for your role.
              </span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong className="font-display text-neutral-900">
                  City & Corridor Scope Only (RBAC Restricted)
                </strong>{' '}
                — Precise GPS coordinates are masked and restricted to Admin / Super Admin roles.
              </span>
            </>
          )}
        </div>
        <span className="text-[11px] font-mono text-neutral-500">
          IP Geo vs Browser GPS strictly separated
        </span>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            Geo Visitors
          </div>
          <div className="text-2xl font-display font-bold text-neutral-900 tabular-nums mt-1">
            {kpis.uniqueGeoVisitors.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">Unique resolved</div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            IP Origin Sessions
          </div>
          <div className="text-2xl font-display font-bold text-neutral-900 tabular-nums mt-1">
            {kpis.ipOriginSessions.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            {kpis.ipOriginSessions > 0 ? 'Edge + local geo' : 'Unavailable / none yet'}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            GPS Opt-In Rate
          </div>
          <div className="text-2xl font-display font-bold text-[#E85D3F] tabular-nums mt-1">
            {consentPromptedTotal > 0 ? `${kpis.gpsOptInRatePct}%` : '—'}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            {consentPromptedTotal > 0
              ? `${kpis.gpsConsentedVisitors} granted · ${kpis.gpsDeniedVisitors} denied · ${kpis.gpsRevokedVisitors} revoked`
              : 'No GPS consent responses yet'}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            Active GPS Sessions
          </div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {kpis.activeGpsSessions.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            {kpis.completedSessions} completed / non-GPS
          </div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            Significant Movers
          </div>
          <div className="text-2xl font-display font-bold text-neutral-900 tabular-nums mt-1">
            {kpis.significantMoversCount.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">&ge; 1.5 km shift</div>
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
            Avg Corridor Dist.
          </div>
          <div className="text-2xl font-display font-bold text-neutral-900 tabular-nums mt-1">
            {kpis.avgNearestCorridorKm !== null ? `${kpis.avgNearestCorridorKm} km` : '—'}
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">To nearest Kolkata hub</div>
        </div>
      </div>

      {/* Explicit Data-State Clarity Strip (Zero Observations / Unavailable IP / Consent States) */}
      {(!hasAnyObservations || !hasAnyIpOrigin || consentPromptedTotal === 0) && (
        <div className="rounded-xl border border-neutral-200 bg-[#FAFAF8] px-4 py-3 text-xs text-neutral-700 space-y-1.5">
          {!hasAnyObservations ? (
            <p>
              <strong className="font-display text-neutral-900">No visitor location observations recorded yet.</strong>{' '}
              Kolkata corridor markers below reflect published project inventory only — no visitor locations or city coordinates are fabricated.
            </p>
          ) : (
            !hasAnyIpOrigin && (
              <p>
                <strong className="font-display text-neutral-900">IP geolocation unavailable for recorded sessions</strong>{' '}
                (local/private network or edge geolocation headers absent). Approximate city coordinates are never invented.
              </p>
            )
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-600 tabular-nums">
            <span>
              GPS Consent State:{' '}
              <strong className="text-neutral-900">
                {consentPromptedTotal === 0
                  ? 'No GPS consent granted or declined yet'
                  : `${kpis.gpsConsentedVisitors} Granted · ${kpis.gpsDeniedVisitors} Denied · ${kpis.gpsRevokedVisitors} Revoked`}
              </strong>
            </span>
            {kpis.unresolvedIpObservationsCount > 0 && (
              <span>
                Unresolved IP observations:{' '}
                <strong className="text-neutral-900">{kpis.unresolvedIpObservationsCount}</strong>
              </span>
            )}
          </div>
        </div>
      )}

      {/* 2-Column Analytical Split: Kolkata SVG Map + Origin Cities & Consent Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div>
              <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#E85D3F]" />
                Kolkata Micro-Market Demand & Inventory Map
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Hover or click any corridor to compare visitor demand, GPS proximity hits, and published projects.
              </p>
            </div>
          </div>
          <KolkataCorridorSvgMap corridors={overview.corridorDemand} />
        </div>

        <div className="xl:col-span-5 space-y-6">
          {/* Top Origin Cities Bar Chart */}
          <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
            <div className="border-b border-neutral-100 pb-3">
              <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
                <Globe className="w-4 h-4 text-neutral-600" />
                Top Visitor Origin Cities
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Approximate IP-derived origin distribution across active sessions.
              </p>
            </div>
            {overview.originByCity.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center px-4 text-xs text-neutral-500 space-y-1">
                <span className="font-display font-semibold text-neutral-700">
                  {hasAnyObservations
                    ? 'IP Geolocation Unavailable'
                    : 'No Visitor City Observations Yet'}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {hasAnyObservations
                    ? 'Recorded traffic came from local/private networks or lacked edge geo headers. City origins are never fabricated.'
                    : 'City origin bars will appear once visitors arrive with resolvable edge geolocation headers.'}
                </span>
              </div>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={overview.originByCity.slice(0, 6)}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#F0F0EC" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#737373' }} allowDecimals={false} />
                    <YAxis
                      type="category"
                      dataKey="city"
                      width={96}
                      tick={{ fontSize: 11, fill: '#262626' }}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '8px',
                        border: '1px solid #E5E5E5',
                      }}
                    />
                    <Bar dataKey="visitors" name="Visitors" fill="#111111" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="gpsOptInCount" name="GPS Shared" fill="#E85D3F" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Consent Funnel */}
          <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-3">
            <div className="border-b border-neutral-100 pb-2.5">
              <h2 className="text-sm font-display font-bold text-neutral-900">
                GPS Consent Ledger Breakdown
              </h2>
            </div>
            <div className="space-y-2.5 text-xs">
              {overview.consentBreakdown.map((item) => (
                <div key={item.status} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold text-neutral-800">
                      {item.status.replace('_', ' ')}
                    </span>
                    <span className="font-mono text-neutral-600 tabular-nums">
                      {item.count} ({item.percentage}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        item.status === 'GRANTED'
                          ? 'bg-emerald-600'
                          : item.status === 'REVOKED'
                          ? 'bg-red-500'
                          : item.status === 'DENIED'
                          ? 'bg-amber-500'
                          : 'bg-neutral-400'
                      }`}
                      style={{ width: `${Math.min(100, item.percentage)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 14-Day Capture Trend */}
      <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
        <div className="border-b border-neutral-100 pb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-neutral-600" />
              14-Day Location Capture Trend (IP Origin vs Browser GPS)
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Daily separation of passive edge IP resolutions, explicit GPS grants/updates, and significant moves (&ge; 1.5 km).
            </p>
          </div>
        </div>
        {!hasDailyTrendData ? (
          <div className="h-40 flex flex-col items-center justify-center text-center text-xs text-neutral-500 bg-[#FAFAF8] rounded-lg border border-dashed border-neutral-200 px-4">
            <span className="font-display font-semibold text-neutral-700">
              No Location Capture Activity in the Last 14 Days
            </span>
            <span className="text-[11px] text-neutral-400 mt-1">
              IP origin captures, explicit GPS shares, and significant moves (&ge; 1.5 km) will plot here automatically.
            </span>
          </div>
        ) : (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={overview.dailyTrend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F0F0EC" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: '#737373' }}
                tickFormatter={(val: string) => val.slice(5)}
              />
              <YAxis tick={{ fontSize: 11, fill: '#737373' }} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  fontSize: '12px',
                  borderRadius: '8px',
                  border: '1px solid #E5E5E5',
                }}
              />
              <Area
                type="monotone"
                dataKey="ipCaptures"
                name="IP Origin Captures"
                stroke="#111111"
                fill="#111111"
                fillOpacity={0.08}
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="gpsCaptures"
                name="Explicit GPS Captures"
                stroke="#E85D3F"
                fill="#E85D3F"
                fillOpacity={0.14}
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="significantMoves"
                name="Significant Moves (>=1.5km)"
                stroke="#059669"
                fill="#059669"
                fillOpacity={0.1}
                strokeWidth={1.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        )}
      </div>

      {/* Corridor Demand vs Published Inventory Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#E85D3F]" />
              Kolkata Corridor Demand, Buying Interests & Published Inventory
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Combines geographic demand, active tracked buyer interests, and published projects per corridor.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                <th className="py-3 px-5">Corridor</th>
                <th className="py-3 px-4 text-right">Total Geo Hits</th>
                <th className="py-3 px-4 text-right">Explicit GPS Hits</th>
                <th className="py-3 px-4 text-right">Active Buying Interests</th>
                <th className="py-3 px-4 text-right">Avg Distance</th>
                <th className="py-3 px-4 text-right">Published Projects</th>
                <th className="py-3 px-5 text-right">Buyers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 font-body">
              {overview.corridorDemand.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-neutral-400">
                    No Kolkata corridor activity recorded yet.
                  </td>
                </tr>
              ) : (
                overview.corridorDemand.map((row) => (
                  <tr
                    key={row.locationId || row.locationName}
                    className="hover:bg-neutral-50/80 transition-colors"
                  >
                    <td className="py-3 px-5 font-display font-semibold text-neutral-900">
                      {row.locationName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-800">
                      {row.visitorHits}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#E85D3F] font-semibold">
                      {row.gpsHits}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className="font-semibold text-emerald-700">
                        {row.activeInterestsCount ?? 0}
                      </span>
                      {(row.interestedCustomersCount ?? 0) > 0 && (
                        <span className="text-[11px] text-neutral-500 font-body ml-1.5">
                          ({row.interestedCustomersCount} buyer
                          {row.interestedCustomersCount === 1 ? '' : 's'})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-600">
                      {row.avgDistanceKm !== null ? `${row.avgDistanceKm.toFixed(2)} km` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-900">
                      {row.publishedProjectsCount}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <Link
                        href={`/admin/intelligence/customers?preferredLocation=${encodeURIComponent(
                          row.locationName
                        )}`}
                        className="inline-flex items-center gap-1 font-display font-semibold text-neutral-800 hover:text-[#E85D3F] hover:underline"
                      >
                        View Buyers
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Location Observations Table (RBAC-Gated GPS Column + Filters) */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Recent Location Observations ({filteredObservations.length}
              {filteredObservations.length !== overview.recentObservations.length
                ? ` of ${overview.recentObservations.length}`
                : ''}
              )
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Source types are labeled explicitly. Raw IP addresses are never stored.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Filter by source type"
              value={obsSourceFilter}
              onChange={(e) => setObsSourceFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-white font-display font-medium text-neutral-800"
            >
              <option value="ALL">Source: All</option>
              <option value="BROWSER_GPS">Browser GPS</option>
              <option value="IP_EDGE">Edge IP Geo</option>
              <option value="IP_FALLBACK">Local IP Geo</option>
            </select>

            <select
              aria-label="Filter by corridor"
              value={obsCorridorFilter}
              onChange={(e) => setObsCorridorFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-white font-display font-medium text-neutral-800"
            >
              <option value="ALL">Corridor: All</option>
              {availableCorridors.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 bg-neutral-50 font-display font-medium text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={obsOnlyMoves}
                onChange={(e) => setObsOnlyMoves(e.target.checked)}
                className="rounded border-neutral-300"
              />
              Shifts only
            </label>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                <th className="py-3 px-5">Observed At</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Origin City / Region</th>
                <th className="py-3 px-4">Nearest Corridor</th>
                <th className="py-3 px-4">Movement</th>
                <th className="py-3 px-4">Precise GPS (RBAC)</th>
                <th className="py-3 px-5 text-right">Profile & Geo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 font-body">
              {filteredObservations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-neutral-400">
                    {overview.recentObservations.length === 0
                      ? 'No location observations recorded yet.'
                      : 'No observations match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredObservations.map((obs) => (
                  <tr key={obs.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3 px-5 font-mono text-[11px] text-neutral-600 whitespace-nowrap tabular-nums">
                      {new Date(obs.observedAt).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-display font-semibold ${
                          obs.sourceType === 'BROWSER_GPS'
                            ? 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.25)]'
                            : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                        }`}
                      >
                        {formatSourceLabel(obs.sourceType)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-neutral-800">
                      {[obs.city, obs.regionName, obs.countryCode].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-4 text-neutral-700 tabular-nums">
                      {obs.nearestLocationName
                        ? `${obs.nearestLocationName}${
                            obs.nearestDistanceKm !== null
                              ? ` (${obs.nearestDistanceKm.toFixed(1)} km)`
                              : ''
                          }`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {obs.movementDeltaKm !== null ? (
                        <span
                          className={
                            obs.isSignificantMove
                              ? 'text-emerald-700 font-semibold'
                              : 'text-neutral-600'
                          }
                        >
                          {obs.movementDeltaKm.toFixed(2)} km
                          {obs.isSignificantMove ? ' (Shift)' : ''}
                        </span>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] tabular-nums">
                      {obs.preciseLatitude !== null && obs.preciseLongitude !== null ? (
                        <span className="text-neutral-900">
                          {obs.preciseLatitude.toFixed(5)}, {obs.preciseLongitude.toFixed(5)}
                          {obs.accuracyMeters !== null ? ` (±${obs.accuracyMeters}m)` : ''}
                        </span>
                      ) : obs.preciseRedacted ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-body">
                          <Lock className="w-3 h-3" />
                          City-level only (RBAC restricted)
                        </span>
                      ) : (
                        <span className="text-neutral-400">None</span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleInspectVisitorGeo(obs.visitorId, obs.customerId)}
                          className="font-display font-semibold text-neutral-700 hover:text-neutral-900 hover:underline cursor-pointer"
                        >
                          Geo History
                        </button>
                        {obs.customerId && (
                          <Link
                            href={`/admin/intelligence/customers/${obs.customerId}?tab=location`}
                            className="font-display font-semibold text-[#E85D3F] hover:underline"
                          >
                            Customer 360
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Locked Retention Policy & Admin Maintenance Panel */}
      <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Data Retention Policy & Maintenance
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Enforces locked Phase 7 lifecycle limits. Expired precise GPS coordinates are nullified while preserving anonymous city/corridor aggregates.
            </p>
          </div>

          {canViewPreciseCoordinates && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={retentionBusy}
                onClick={() => handleRetentionRun(true)}
                className="px-3.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                {retentionBusy ? 'Running…' : 'Preview Dry Run'}
              </button>
              <button
                type="button"
                disabled={retentionBusy}
                onClick={() => handleRetentionRun(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs font-display font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5 text-[#E85D3F]" />
                <span>Execute Retention Cleanup</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-neutral-500 font-display font-semibold">Anonymous Telemetry</div>
            <div
              data-testid="retention-anonymous-days"
              className="text-base font-display font-bold text-neutral-900 tabular-nums mt-0.5"
            >
              {retentionPolicy.ANONYMOUS_TELEMETRY_DAYS} days
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-neutral-500 font-display font-semibold">IP Geo Origin</div>
            <div
              data-testid="retention-ip-geo-days"
              className="text-base font-display font-bold text-neutral-900 tabular-nums mt-0.5"
            >
              {retentionPolicy.IP_GEO_DAYS} days
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-neutral-500 font-display font-semibold">Precise GPS Coords</div>
            <div
              data-testid="retention-precise-gps-days"
              className="text-base font-display font-bold text-[#E85D3F] tabular-nums mt-0.5"
            >
              {retentionPolicy.PRECISE_GPS_DAYS} days
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-neutral-500 font-display font-semibold">Consent Audit Records</div>
            <div
              data-testid="retention-consent-days"
              className="text-base font-display font-bold text-neutral-900 tabular-nums mt-0.5"
            >
              {retentionPolicy.CONSENT_RECORD_DAYS} days
            </div>
          </div>
        </div>

        {retentionMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {retentionMessage}
          </div>
        )}

        {retentionError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {retentionError}
          </div>
        )}

        {overview.lastRetentionRun && (
          <div className="text-[11px] text-neutral-500 font-mono">
            Last run ({overview.lastRetentionRun.dryRun ? 'Dry Run' : 'Executed'}):{' '}
            {new Date(overview.lastRetentionRun.executedAt).toLocaleString('en-IN')} · GPS nullified:{' '}
            {overview.lastRetentionRun.preciseGpsCleared} · IP purged:{' '}
            {overview.lastRetentionRun.ipLocationsPurged} · Consents purged:{' '}
            {overview.lastRetentionRun.consentsPurged}
          </div>
        )}
      </div>

      {/* Visitor Geo History Slide-Over Drawer (Strict RBAC Coordinate Masking) */}
      {selectedVisitor && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Visitor Location History"
        >
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto p-6 space-y-5 border-l border-neutral-200">
            <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
              <div className="space-y-1">
                <h3 className="text-base font-display font-bold text-neutral-900">
                  Visitor Location & Consent History
                </h3>
                <p className="text-xs font-mono text-neutral-500">
                  Visitor ID: {selectedVisitor.visitorId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => {
                  setSelectedVisitor(null);
                  setVisitorGeoHistory(null);
                  setVisitorGeoError(null);
                }}
                className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedVisitor.customerId && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                <div className="text-xs font-body text-emerald-900">
                  Linked to OTP-verified Customer{' '}
                  <span className="font-mono font-semibold">{selectedVisitor.customerId}</span>
                </div>
                <Link
                  href={`/admin/intelligence/customers/${selectedVisitor.customerId}?tab=location`}
                  className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-display font-semibold hover:bg-emerald-900 whitespace-nowrap"
                >
                  Open Customer 360
                </Link>
              </div>
            )}

            {visitorGeoLoading ? (
              <div className="py-12 text-center text-xs font-body text-neutral-500">
                Loading visitor location audit trail…
              </div>
            ) : visitorGeoError ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs font-body text-red-800">
                {visitorGeoError}
              </div>
            ) : visitorGeoHistory ? (
              <div className="space-y-5">
                {!visitorGeoHistory.canViewPreciseCoordinates && (
                  <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-body text-amber-900 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      City & corridor scope active — precise GPS coordinates are redacted for your
                      role.
                    </span>
                  </div>
                )}

                <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold uppercase tracking-wider text-neutral-600 text-[11px]">
                      Browser GPS Consent Record
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-neutral-200 font-display font-semibold text-neutral-900">
                      {visitorGeoHistory.consent?.status.replace('_', ' ') || 'NOT ASKED'}
                    </span>
                  </div>
                  {visitorGeoHistory.consent ? (
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-body text-neutral-600 pt-1">
                      <div>
                        Policy:{' '}
                        <span className="font-mono text-neutral-800">
                          {visitorGeoHistory.consent.policyVersion}
                        </span>
                      </div>
                      <div>
                        Trigger:{' '}
                        <span className="font-mono text-neutral-800">
                          {visitorGeoHistory.consent.triggerContext || '—'}
                        </span>
                      </div>
                      <div>
                        Granted:{' '}
                        <span className="font-mono tabular-nums text-neutral-800">
                          {visitorGeoHistory.consent.grantedAt
                            ? new Date(visitorGeoHistory.consent.grantedAt).toLocaleString('en-IN')
                            : '—'}
                        </span>
                      </div>
                      <div>
                        Revoked:{' '}
                        <span className="font-mono tabular-nums text-neutral-800">
                          {visitorGeoHistory.consent.revokedAt
                            ? new Date(visitorGeoHistory.consent.revokedAt).toLocaleString('en-IN')
                            : '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] font-body text-neutral-500">
                      No explicit browser GPS consent prompt recorded for this visitor.
                    </p>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                    Recorded Observations ({visitorGeoHistory.observations.length})
                  </h4>
                  {visitorGeoHistory.observations.length === 0 ? (
                    <p className="text-xs font-body text-neutral-500 py-4">
                      No observations recorded for this visitor.
                    </p>
                  ) : (
                    visitorGeoHistory.observations.map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-xl border border-neutral-200 bg-white space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-display font-semibold ${
                              item.sourceType === 'BROWSER_GPS'
                                ? 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.25)]'
                                : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                            }`}
                          >
                            {formatSourceLabel(item.sourceType)}
                          </span>
                          <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                            {new Date(item.observedAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="font-body text-neutral-800">
                          Origin:{' '}
                          <strong className="font-medium">
                            {[item.city, item.regionName, item.countryCode]
                              .filter(Boolean)
                              .join(', ') || 'Unavailable'}
                          </strong>
                          {item.nearestLocationName && (
                            <>
                              {' · '}Nearest corridor:{' '}
                              <strong className="font-medium">
                                {item.nearestLocationName}
                                {item.nearestDistanceKm !== null
                                  ? ` (${item.nearestDistanceKm.toFixed(1)} km)`
                                  : ''}
                              </strong>
                            </>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600">
                          <span className="font-mono tabular-nums">
                            {item.preciseLatitude !== null && item.preciseLongitude !== null ? (
                              <>
                                GPS: {item.preciseLatitude.toFixed(5)},{' '}
                                {item.preciseLongitude.toFixed(5)}
                                {item.accuracyMeters !== null ? ` (±${item.accuracyMeters}m)` : ''}
                              </>
                            ) : item.preciseRedacted ? (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-body">
                                <Lock className="w-3 h-3" />
                                Precise GPS redacted for role
                              </span>
                            ) : (
                              'No precise GPS'
                            )}
                          </span>
                          {item.movementDeltaKm !== null && (
                            <span
                              className={`font-mono tabular-nums ${
                                item.isSignificantMove
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-neutral-500'
                              }`}
                            >
                              Delta: {item.movementDeltaKm.toFixed(2)} km
                              {item.isSignificantMove ? ' (Shift)' : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
