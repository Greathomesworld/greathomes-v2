'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Download,
  EyeOff,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { IntelligenceWorkspaceNav } from '@/src/components/admin/intelligence/IntelligenceWorkspaceNav';
import { useIntelligenceCache } from '@/src/components/admin/intelligence/IntelligenceCacheContext';
import { IntelligenceReportsSkeleton } from '@/src/components/admin/intelligence/IntelligenceSkeletons';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import type { VisitorIntelligenceOverviewDto } from '@/src/domain/visitorIntelligence/entities';
import type { AdminLocationIntelligenceOverviewDto } from '@/src/domain/locationIntelligence/entities';
import type { AdminTrendingInsightsReport } from '@/src/domain/search/trendingSearchService';

function safePct(numerator: number, denominator: number): string {
  if (!denominator || denominator <= 0) return '0%';
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function escapeSafeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

const MODE_BADGE_STYLES: Record<string, string> = {
  PROJECTS: 'bg-neutral-900 text-white',
  BUY: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
  RENT: 'bg-sky-50 text-sky-800 border border-sky-200',
  ALL: 'bg-neutral-100 text-neutral-700 border border-neutral-200',
};

const CATEGORY_LABELS: Record<string, string> = {
  BHK_LOCALITY: 'BHK + Locality',
  LOCALITY: 'Locality',
  STAGE_LOCALITY: 'Project Stage',
  PROJECT: 'Project',
  DEVELOPER: 'Developer',
};

const SUPPLY_STATUS_LABELS: Record<'AVAILABLE' | 'LIMITED' | 'NO_INVENTORY', string> = {
  AVAILABLE: 'Available',
  LIMITED: 'Limited',
  NO_INVENTORY: 'No inventory',
};

const SUPPLY_STATUS_STYLES: Record<'AVAILABLE' | 'LIMITED' | 'NO_INVENTORY', string> = {
  AVAILABLE: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
  LIMITED: 'bg-amber-50 text-amber-800 border border-amber-200',
  NO_INVENTORY: 'bg-neutral-100 text-neutral-600 border border-neutral-200',
};

function resolveSupplyStatus(
  status: 'AVAILABLE' | 'LIMITED' | 'NO_INVENTORY' | undefined,
  inventoryCount: number
): 'AVAILABLE' | 'LIMITED' | 'NO_INVENTORY' {
  if (status) return status;
  if (inventoryCount <= 0) return 'NO_INVENTORY';
  if (inventoryCount <= 3) return 'LIMITED';
  return 'AVAILABLE';
}

export default function AdminIntelligenceReportsPage() {
  const {
    sharedCounts,
    isAnyFetching,
    getCachedCustomerOverview,
    getCachedLocationOverview,
    getCachedTrendingInsights,
    fetchCustomerOverview,
    fetchLocationOverview,
    fetchTrendingInsights,
  } = useIntelligenceCache();

  const initialVis = getCachedCustomerOverview();
  const initialLoc = getCachedLocationOverview();
  const initialTrend = getCachedTrendingInsights();

  const [visitorOverview, setVisitorOverview] = useState<VisitorIntelligenceOverviewDto | null>(
    initialVis?.data ?? null
  );
  const [locationOverview, setLocationOverview] =
    useState<AdminLocationIntelligenceOverviewDto | null>(initialLoc?.data ?? null);
  const [trendingReport, setTrendingReport] = useState<AdminTrendingInsightsReport | null>(
    initialTrend?.data ?? null
  );
  const [trendingWindow, setTrendingWindow] = useState<14 | 30>(14);
  const [exportingTrendingCsv, setExportingTrendingCsv] = useState(false);
  const [canViewPii, setCanViewPii] = useState(initialVis?.canViewPii ?? true);
  const [loading, setLoading] = useState(!initialVis);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (force || !getCachedCustomerOverview()) {
          setLoading(true);
        }
        setError(null);

        const [visRes, locRes, trendRes] = await Promise.all([
          fetchCustomerOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setVisitorOverview(fresh.data);
              setCanViewPii(fresh.canViewPii);
            },
          }),
          fetchLocationOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setLocationOverview(fresh.data);
            },
          }).catch(() => null),
          fetchTrendingInsights({
            force,
            onBackgroundUpdate: (fresh) => {
              setTrendingReport(fresh.data);
            },
          }).catch(() => null),
        ]);

        setVisitorOverview(visRes.data || null);
        setCanViewPii(Boolean(visRes.canViewPii));

        if (locRes) {
          setLocationOverview(locRes.data || null);
        }
        if (trendRes) {
          setTrendingReport(trendRes.data || null);
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to load Reports & Insights.');
      } finally {
        setLoading(false);
      }
    },
    [
      fetchCustomerOverview,
      fetchLocationOverview,
      fetchTrendingInsights,
      getCachedCustomerOverview,
    ]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleExportAggregateCsv = () => {
    if (!locationOverview && !visitorOverview) return;
    const rows: string[][] = [
      ['Section', 'Metric / Corridor', 'Primary Count', 'Secondary Detail'],
    ];

    if (visitorOverview) {
      const k = visitorOverview.kpis;
      rows.push(['Funnel', 'Total Visitors', String(k.totalVisitors), `${k.returningVisitors} returning`]);
      rows.push(['Funnel', 'OTP-Verified Customers', String(k.totalCustomers), `${k.authenticatedVisitors} linked visitors`]);
      rows.push(['Funnel', 'Property Views', String(k.totalPropertyViews), `${k.totalSessions} sessions`]);
      rows.push(['Funnel', 'Shortlists & Watches', String(k.totalShortlists), `${k.totalComparisons} comparisons`]);
      rows.push([
        'Funnel',
        'Customers With Enquiries',
        String(k.customersWithEnquiries),
        `${k.customersWithSiteVisits} with site visits`,
      ]);
    }

    for (const c of locationOverview?.corridorDemand || []) {
      rows.push([
        'Corridor Demand',
        c.locationName,
        String(c.visitorHits),
        `${c.gpsHits} GPS / ${c.activeInterestsCount || 0} active interests`,
      ]);
    }

    for (const city of locationOverview?.originByCity || []) {
      rows.push([
        'IP Origin City',
        city.city,
        String(city.sessions),
        `${city.visitors} visitors`,
      ]);
    }

    const csv = rows.map((r) => r.map(escapeSafeCsvCell).join(',')).join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `great-homes-intelligence-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportTrendingCsv = async () => {
    if (exportingTrendingCsv) return;
    setExportingTrendingCsv(true);
    try {
      const res = await fetch('/api/admin/customer-intelligence/trending?format=csv', {
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `great-homes-trending-search-insights-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || 'Unable to export trending search insights CSV.');
    } finally {
      setExportingTrendingCsv(false);
    }
  };

  const kpis = visitorOverview?.kpis;
  const locKpis = locationOverview?.kpis;
  const funnelSteps = [
    {
      label: 'First-Party Visitors',
      count: kpis?.totalVisitors ?? 0,
      pct: '100%',
    },
    {
      label: 'Property Discovery Views',
      count: kpis?.totalPropertyViews ?? 0,
      pct: `${kpis?.totalSessions ?? 0} sessions`,
    },
    {
      label: 'OTP-Verified Customers',
      count: kpis?.totalCustomers ?? 0,
      pct: safePct(kpis?.totalCustomers ?? 0, kpis?.totalVisitors ?? 0),
    },
    {
      label: 'Shortlists & Saved Homes',
      count: kpis?.totalShortlists ?? 0,
      pct: `${kpis?.totalComparisons ?? 0} comparisons`,
    },
    {
      label: 'Customers w/ Enquiries',
      count: kpis?.customersWithEnquiries ?? 0,
      pct: safePct(kpis?.customersWithEnquiries ?? 0, kpis?.totalCustomers ?? 0),
    },
    {
      label: 'Site Visits Booked',
      count: kpis?.customersWithSiteVisits ?? 0,
      pct: safePct(kpis?.customersWithSiteVisits ?? 0, kpis?.customersWithEnquiries ?? 0),
    },
  ];

  const consentPrompted =
    (locKpis?.gpsConsentedVisitors ?? 0) +
    (locKpis?.gpsDeniedVisitors ?? 0) +
    (locKpis?.gpsRevokedVisitors ?? 0);

  const activeTrendingList =
    trendingWindow === 14
      ? trendingReport?.trendingSearches14d || []
      : trendingReport?.trendingSearches30d || [];

  const activeSuppressedList =
    trendingWindow === 14
      ? trendingReport?.suppressedLowVolume14d || []
      : trendingReport?.suppressedLowVolume30d || trendingReport?.suppressedLowVolume || [];

  const visiblePopularLocalities = [...(trendingReport?.popularLocalities || [])]
    .filter((loc) => (trendingWindow === 14 ? loc.distinctVisitors14d : loc.distinctVisitors30d) > 0)
    .sort((a, b) =>
      trendingWindow === 14
        ? b.distinctVisitors14d - a.distinctVisitors14d ||
          b.distinctVisitors30d - a.distinctVisitors30d ||
          a.locationName.localeCompare(b.locationName)
        : b.distinctVisitors30d - a.distinctVisitors30d ||
          b.distinctVisitors14d - a.distinctVisitors14d ||
          a.locationName.localeCompare(b.locationName)
    );

  const visibleBhkDemand = [...(trendingReport?.bhkLocalityDemand || [])]
    .filter((row) => (trendingWindow === 14 ? row.distinctVisitors14d : row.distinctVisitors30d) > 0)
    .sort((a, b) =>
      trendingWindow === 14
        ? b.distinctVisitors14d - a.distinctVisitors14d ||
          b.distinctVisitors30d - a.distinctVisitors30d ||
          a.label.localeCompare(b.label)
        : b.distinctVisitors30d - a.distinctVisitors30d ||
          b.distinctVisitors14d - a.distinctVisitors14d ||
          a.label.localeCompare(b.label)
    );

  const visiblePopularProjects = [...(trendingReport?.popularProjects || [])]
    .filter(
      (proj) => (trendingWindow === 14 ? proj.distinctVisitors14d : proj.distinctVisitors30d) > 0
    )
    .sort((a, b) =>
      trendingWindow === 14
        ? b.distinctVisitors14d - a.distinctVisitors14d ||
          b.distinctVisitors30d - a.distinctVisitors30d ||
          a.projectName.localeCompare(b.projectName)
        : b.distinctVisitors30d - a.distinctVisitors30d ||
          b.distinctVisitors14d - a.distinctVisitors14d ||
          a.projectName.localeCompare(b.projectName)
    );

  const visiblePopularDevelopers = [...(trendingReport?.popularDevelopers || [])]
    .filter((dev) => (trendingWindow === 14 ? dev.distinctVisitors14d : dev.distinctVisitors30d) > 0)
    .sort((a, b) =>
      trendingWindow === 14
        ? b.distinctVisitors14d - a.distinctVisitors14d ||
          b.distinctVisitors30d - a.distinctVisitors30d ||
          a.developerName.localeCompare(b.developerName)
        : b.distinctVisitors30d - a.distinctVisitors30d ||
          b.distinctVisitors14d - a.distinctVisitors14d ||
          a.developerName.localeCompare(b.developerName)
    );

  const activeProjectsCount = trendingReport?.summary.activePublishedProjectCount ?? 0;
  const activeResaleCount = trendingReport?.summary.activeResaleInventoryCount ?? 0;
  const activeRentalCount = trendingReport?.summary.activeRentalInventoryCount ?? 0;

  return (
    <div className="pb-16">
      <AdminPageHeader
        title="Reports & Insights"
        description="Aggregate conversion funnel, privacy-thresholded trending search demand, Kolkata corridor insights, GPS consent adoption, and CSV exports."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Intelligence', href: '/admin/intelligence' },
          { label: 'Reports & Insights' },
        ]}
        secondaryActions={[
          {
            label: exportingTrendingCsv ? 'Exporting Trending…' : 'Export Trending CSV',
            onClick: () => void handleExportTrendingCsv(),
            icon: <Download className="w-3.5 h-3.5" />,
          },
          {
            label: 'Export Summary CSV',
            onClick: handleExportAggregateCsv,
            icon: <Download className="w-3.5 h-3.5" />,
          },
        ]}
        primaryAction={{
          label: 'Refresh',
          onClick: () => void loadData(true),
          icon: <RefreshCw className="w-3.5 h-3.5" />,
        }}
      />

      <IntelligenceWorkspaceNav
        activeSection="reports"
        isFetching={loading || isAnyFetching}
        counts={{
          visitors: kpis?.totalVisitors ?? sharedCounts.visitors,
          customers: kpis?.totalCustomers ?? sharedCounts.customers,
        }}
      />

      {error && !visitorOverview ? (
        <div className="px-4 sm:px-6 pt-6">
          <AdminErrorState
            title="Reports Unavailable"
            error={error}
            onRetry={() => void loadData(true)}
          />
        </div>
      ) : loading && !visitorOverview ? (
        <IntelligenceReportsSkeleton />
      ) : (
        <div className="px-4 sm:px-6 pt-6 space-y-6">
          {/* Privacy Guarantee Notice */}
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-neutral-200 text-xs font-body text-neutral-700">
            <div className="flex items-start gap-2 max-w-3xl">
              {canViewPii ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div>
                  Aggregate reports and CSV exports use canonical templates only and exclude raw free-text search history, PII, visitor IDs, and precise GPS coordinates.
                </div>
                {locationOverview?.retentionPolicy && (
                  <div className="text-[11px] text-neutral-500">
                    Retention policy: Opt-in precise GPS coordinates (collected only with explicit consent; purged immediately on revoke or deny) expire after{' '}
                    {locationOverview.retentionPolicy.PRECISE_GPS_DAYS}d · Approximate IP geo{' '}
                    {locationOverview.retentionPolicy.IP_GEO_DAYS}d · Anonymous telemetry{' '}
                    {locationOverview.retentionPolicy.ANONYMOUS_TELEMETRY_DAYS}d · Consent logs{' '}
                    {locationOverview.retentionPolicy.CONSENT_RECORD_DAYS}d (enforced via Admin Retention Maintenance).
                  </div>
                )}
              </div>
            </div>
            {locationOverview?.retentionPolicy && (
              <span className="font-mono tabular-nums text-[11px] text-neutral-500 shrink-0">
                Public Threshold: ≥{trendingReport?.minDistinctVisitorsThreshold ?? 5} visitors/window · Opt-in GPS{' '}
                {locationOverview.retentionPolicy.PRECISE_GPS_DAYS}d · IP Geo{' '}
                {locationOverview.retentionPolicy.IP_GEO_DAYS}d
              </span>
            )}
          </div>

          {/* Conversion Funnel */}
          <section className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-neutral-900">
                  Discovery-to-Enquiry Conversion Funnel
                </h2>
                <p className="text-xs text-neutral-500 font-body mt-0.5">
                  End-to-end progression from first-party visitor discovery to verified enquiry and site visit.
                </p>
              </div>
              <Link
                href="/admin/intelligence/customers?tab=CUSTOMERS"
                className="text-xs font-display font-semibold text-neutral-900 hover:text-[#E85D3F] inline-flex items-center gap-1"
              >
                Customers 360
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              {funnelSteps.map((step) => (
                <div
                  key={step.label}
                  className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50"
                >
                  <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    {step.label}
                  </div>
                  <div className="mt-1.5 text-2xl font-display font-bold text-neutral-900 tabular-nums">
                    {step.count}
                  </div>
                  <div className="mt-1 text-xs text-neutral-500 font-mono tabular-nums">
                    {step.pct}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Trending Search Intelligence (14-Day & 30-Day Aggregate) */}
          <section className="bg-white rounded-xl border border-neutral-200 p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#E85D3F]" />
                  <h2 className="text-sm font-display font-bold text-neutral-900">
                    Trending Search Intelligence
                  </h2>
                </div>
                <p className="text-xs text-neutral-500 font-body mt-0.5">
                  Distinct-visitor canonical search demand across bounded 14-day and 30-day windows, validated against live published inventory.
                </p>
              </div>

              <div className="inline-flex items-center rounded-lg border border-neutral-200 bg-neutral-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setTrendingWindow(14)}
                  className={`px-3 py-1.5 rounded-md text-xs font-display font-semibold transition-colors ${
                    trendingWindow === 14
                      ? 'bg-neutral-900 text-white shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  14 Days
                </button>
                <button
                  type="button"
                  onClick={() => setTrendingWindow(30)}
                  className={`px-3 py-1.5 rounded-md text-xs font-display font-semibold transition-colors ${
                    trendingWindow === 30
                      ? 'bg-neutral-900 text-white shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  30 Days
                </button>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Public Trending ({trendingWindow}d)
                </div>
                <div className="mt-1 text-xl font-display font-bold text-neutral-900 tabular-nums">
                  {trendingWindow === 14
                    ? trendingReport?.summary.eligiblePublic14d ?? 0
                    : trendingReport?.summary.eligiblePublic30d ?? 0}
                </div>
                <div className="text-[11px] font-body text-neutral-500">
                  ≥{trendingReport?.minDistinctVisitorsThreshold ?? 5} distinct visitors
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Suppressed (&lt;5)
                </div>
                <div className="mt-1 text-xl font-display font-bold text-amber-700 tabular-nums">
                  {trendingWindow === 14
                    ? trendingReport?.summary.suppressedLowVolume14d ?? 0
                    : trendingReport?.summary.suppressedLowVolume30d ?? 0}
                </div>
                <div className="text-[11px] font-body text-neutral-500">
                  Admin diagnostics only
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Published Projects
                </div>
                <div className="mt-1 text-xl font-display font-bold text-neutral-900 tabular-nums">
                  {activeProjectsCount}
                </div>
                <div className="text-[11px] font-body text-neutral-500">
                  {SUPPLY_STATUS_LABELS[resolveSupplyStatus(undefined, activeProjectsCount)]} · live catalog
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Verified Resale
                </div>
                <div className="mt-1 text-xl font-display font-bold text-neutral-900 tabular-nums">
                  {activeResaleCount}
                </div>
                <div className="text-[11px] font-body text-neutral-500">
                  {SUPPLY_STATUS_LABELS[resolveSupplyStatus(undefined, activeResaleCount)]} · verified listings
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-neutral-200 bg-neutral-50/50">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Verified Rentals
                </div>
                <div className="mt-1 text-xl font-display font-bold text-neutral-900 tabular-nums">
                  {activeRentalCount}
                </div>
                <div className="text-[11px] font-body text-neutral-500">
                  {SUPPLY_STATUS_LABELS[resolveSupplyStatus(undefined, activeRentalCount)]} · verified listings
                </div>
              </div>
            </div>

            {/* Eligible Trending Searches + Buy vs Rent Demand */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                    Public-Eligible Trending Searches ({trendingWindow} Days)
                  </h3>
                  <span className="text-[11px] font-mono text-neutral-400">
                    1 visitor = max 1 vote
                  </span>
                </div>

                {activeTrendingList.length === 0 ? (
                  <div className="p-4 rounded-lg border border-dashed border-neutral-200 bg-neutral-50/60 text-xs font-body text-neutral-500">
                    No canonical suggestions have reached the minimum public threshold of{' '}
                    {trendingReport?.minDistinctVisitorsThreshold ?? 5} distinct visitors in the last{' '}
                    {trendingWindow} days. Public Smart Search automatically uses published inventory defaults.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-neutral-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-neutral-50 border-b border-neutral-200 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                          <th className="py-2.5 px-3">Canonical Suggestion</th>
                          <th className="py-2.5 px-3">Mode</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3 text-right">Visitors ({trendingWindow}d)</th>
                          <th className="py-2.5 px-3 text-right">Inventory</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {activeTrendingList.slice(0, 10).map((item) => (
                          <tr key={item.id} className="hover:bg-neutral-50/70">
                            <td className="py-2.5 px-3 font-display font-semibold text-neutral-900">
                              {item.label}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-display font-semibold ${
                                  MODE_BADGE_STYLES[item.mode] || MODE_BADGE_STYLES.ALL
                                }`}
                              >
                                {item.mode}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-neutral-600 font-body">
                              {CATEGORY_LABELS[item.category] || item.category}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-neutral-900">
                              {trendingWindow === 14
                                ? item.distinctVisitors14d
                                : item.distinctVisitors30d}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-neutral-600">
                              {item.inventoryCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Search Demand vs. Available Inventory */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Demand vs. Available Inventory ({trendingWindow}d)
                </h3>
                <div className="p-4 rounded-lg border border-neutral-200 bg-neutral-50/40 space-y-3.5">
                  {(trendingReport?.buyVsRentDemand || []).length === 0 ? (
                    <p className="text-xs text-neutral-400 font-body">
                      No search intent volume recorded in this window.
                    </p>
                  ) : (
                    (trendingReport?.buyVsRentDemand || []).map((row) => {
                      const visitors =
                        trendingWindow === 14 ? row.distinctVisitors14d : row.distinctVisitors30d;
                      const share = trendingWindow === 14 ? row.share14dPct : row.share30dPct;
                      const invCount = row.availableInventoryCount ?? 0;
                      const supplyStatus = resolveSupplyStatus(row.supplyStatus, invCount);
                      return (
                        <div key={row.mode} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-display font-semibold text-neutral-800">
                              {row.label}
                            </span>
                            <span className="font-mono tabular-nums text-neutral-600 shrink-0">
                              {visitors} {visitors === 1 ? 'visitor' : 'visitors'} · {share}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-neutral-200/80 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-neutral-900 transition-all"
                              style={{ width: `${Math.min(100, Math.max(share, visitors > 0 ? 4 : 0))}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-body text-neutral-500 truncate">
                              {invCount} {row.inventoryUnitLabel || 'live listings'}
                              {row.inventoryDetailNote ? ` (${row.inventoryDetailNote})` : ''}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-display font-semibold shrink-0 ${SUPPLY_STATUS_STYLES[supplyStatus]}`}
                            >
                              {SUPPLY_STATUS_LABELS[supplyStatus]}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Popular Localities + BHK Locality Demand */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-neutral-100">
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-neutral-500" />
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                    Popular Localities ({trendingWindow}d Distinct Visitors)
                  </h3>
                </div>
                {visiblePopularLocalities.length === 0 ? (
                  <p className="text-xs text-neutral-400 font-body">
                    No locality search activity in the last {trendingWindow} days.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg bg-white">
                    {visiblePopularLocalities.slice(0, 8).map((loc) => {
                      const visitors =
                        trendingWindow === 14 ? loc.distinctVisitors14d : loc.distinctVisitors30d;
                      const isEligible =
                        trendingWindow === 14 ? loc.publicEligible14d : loc.publicEligible30d;
                      const totalInv =
                        loc.totalInventoryCount ??
                        loc.projectCount + loc.resaleCount + loc.rentalCount;
                      const supplyStatus = resolveSupplyStatus(loc.supplyStatus, totalInv);
                      return (
                        <li
                          key={loc.locationId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-display font-semibold text-neutral-900 truncate">
                              {loc.locationName}
                            </div>
                            <div className="text-[11px] font-body text-neutral-500">
                              {loc.projectCount} projects · {loc.resaleCount} resale · {loc.rentalCount} rent ·{' '}
                              {SUPPLY_STATUS_LABELS[supplyStatus]}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-neutral-900">
                              {visitors} vis
                            </div>
                            <div
                              className={`text-[10px] font-display font-medium ${
                                isEligible ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isEligible
                                ? 'Public eligible'
                                : totalInv <= 0
                                  ? 'No inventory'
                                  : '<5 suppressed'}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                  BHK + Locality Demand ({trendingWindow}d Distinct Visitors)
                </h3>
                {visibleBhkDemand.length === 0 ? (
                  <p className="text-xs text-neutral-400 font-body">
                    No BHK + locality combinations captured in the last {trendingWindow} days.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg bg-white">
                    {visibleBhkDemand.slice(0, 8).map((row) => {
                      const visitors =
                        trendingWindow === 14 ? row.distinctVisitors14d : row.distinctVisitors30d;
                      const isEligible =
                        trendingWindow === 14 ? row.publicEligible14d : row.publicEligible30d;
                      const supplyStatus = resolveSupplyStatus(row.supplyStatus, row.inventoryCount);
                      return (
                        <li
                          key={`${row.locationId}-${row.bhk}-${row.mode}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-display font-semibold text-neutral-900 truncate">
                              {row.label}
                            </div>
                            <div className="text-[11px] font-body text-neutral-500">
                              {row.mode} · {row.inventoryCount} live{' '}
                              {row.inventoryCount === 1 ? 'match' : 'matches'} ·{' '}
                              {SUPPLY_STATUS_LABELS[supplyStatus]}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-neutral-900">
                              {visitors} vis
                            </div>
                            <div
                              className={`text-[10px] font-display font-medium ${
                                isEligible ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isEligible
                                ? 'Public eligible'
                                : row.inventoryCount <= 0
                                  ? 'No inventory'
                                  : '<5 suppressed'}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Popular Projects + Popular Developers */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-neutral-100">
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-neutral-500" />
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                    Popular Projects ({trendingWindow}d)
                  </h3>
                </div>
                {visiblePopularProjects.length === 0 ? (
                  <p className="text-xs text-neutral-400 font-body">
                    No project demand recorded in the last {trendingWindow} days.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg bg-white">
                    {visiblePopularProjects.slice(0, 6).map((proj) => {
                      const visitors =
                        trendingWindow === 14 ? proj.distinctVisitors14d : proj.distinctVisitors30d;
                      const isEligible =
                        trendingWindow === 14 ? proj.publicEligible14d : proj.publicEligible30d;
                      return (
                        <li
                          key={proj.projectId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-display font-semibold text-neutral-900 truncate">
                              {proj.projectName}
                            </div>
                            {proj.locationName && (
                              <div className="text-[11px] font-body text-neutral-500 truncate">
                                {proj.locationName}
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-neutral-900">
                              {visitors} vis
                            </div>
                            <div
                              className={`text-[10px] font-display font-medium ${
                                isEligible ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isEligible ? 'Public eligible' : '<5 suppressed'}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Popular Developers ({trendingWindow}d)
                </h3>
                {visiblePopularDevelopers.length === 0 ? (
                  <p className="text-xs text-neutral-400 font-body">
                    No developer demand recorded in the last {trendingWindow} days.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg bg-white">
                    {visiblePopularDevelopers.slice(0, 6).map((dev) => {
                      const visitors =
                        trendingWindow === 14 ? dev.distinctVisitors14d : dev.distinctVisitors30d;
                      const isEligible =
                        trendingWindow === 14 ? dev.publicEligible14d : dev.publicEligible30d;
                      const supplyStatus = resolveSupplyStatus(
                        dev.supplyStatus,
                        dev.publishedProjectCount
                      );
                      return (
                        <li
                          key={dev.developerId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-display font-semibold text-neutral-900 truncate">
                              {dev.developerName}
                            </div>
                            <div className="text-[11px] font-body text-neutral-500">
                              {dev.publishedProjectCount} published{' '}
                              {dev.publishedProjectCount === 1 ? 'project' : 'projects'} ·{' '}
                              {SUPPLY_STATUS_LABELS[supplyStatus]}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-neutral-900">
                              {visitors} vis
                            </div>
                            <div
                              className={`text-[10px] font-display font-medium ${
                                isEligible ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isEligible ? 'Public eligible' : '<5 suppressed'}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Suppressed Low-Volume Diagnostics (Admin Only) */}
            <div className="pt-4 border-t border-neutral-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-700">
                    Suppressed Low-Volume Diagnostics ({trendingWindow}d · &lt;
                    {trendingReport?.minDistinctVisitorsThreshold ?? 5} Distinct Visitors)
                  </h3>
                </div>
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-display font-semibold text-amber-800">
                  Admin Only · Excluded from Public Trending
                </span>
              </div>

              {activeSuppressedList.length === 0 ? (
                <p className="text-xs text-neutral-400 font-body">
                  No suppressed low-volume canonical buckets in the current {trendingWindow}-day window.
                </p>
              ) : (
                <div className="overflow-x-auto border border-amber-200/80 rounded-lg bg-amber-50/20">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-amber-50/70 border-b border-amber-200/80 text-[11px] font-display font-semibold uppercase tracking-wider text-amber-900">
                        <th className="py-2 px-3">Canonical Bucket</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3 text-right">14d Visitors</th>
                        <th className="py-2 px-3 text-right">30d Visitors</th>
                        <th className="py-2 px-3 text-right">Live Inventory</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {activeSuppressedList.slice(0, 10).map((item) => (
                        <tr key={item.id}>
                          <td className="py-2 px-3 font-display font-medium text-neutral-900">
                            {item.label}
                          </td>
                          <td className="py-2 px-3 text-neutral-600 font-body">
                            {CATEGORY_LABELS[item.category] || item.category}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums ${
                              trendingWindow === 14
                                ? 'font-semibold text-amber-800'
                                : 'text-neutral-700'
                            }`}
                          >
                            {item.distinctVisitors14d}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums ${
                              trendingWindow === 30
                                ? 'font-semibold text-amber-800'
                                : 'text-neutral-700'
                            }`}
                          >
                            {item.distinctVisitors30d}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-neutral-600">
                            {item.inventoryCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* Two-Column Breakdown: Demand Signals + Geographic & Consent Insights */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Searched Localities, BHKs & Devices */}
            <section className="bg-white rounded-xl border border-neutral-200 p-5 space-y-5">
              <div>
                <h2 className="text-sm font-display font-bold text-neutral-900">
                  Search &amp; Demand Signals
                </h2>
                <p className="text-xs text-neutral-500 font-body mt-0.5">
                  Most explored Kolkata micro-markets, configurations, and device channels.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500 mb-2.5">
                    Top Localities
                  </h3>
                  {(visitorOverview?.topLocations || []).length === 0 ? (
                    <p className="text-xs text-neutral-400 font-body">No locality search data yet.</p>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {(visitorOverview?.topLocations || []).slice(0, 6).map((loc) => (
                        <li key={loc.locationId || loc.name} className="flex items-center justify-between gap-2">
                          <span className="text-neutral-800 font-body truncate">{loc.name}</span>
                          <span className="font-mono tabular-nums text-neutral-600">
                            {loc.views} views
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500 mb-2.5">
                    Top Search Filters &amp; Devices
                  </h3>
                  <div className="space-y-4">
                    {(visitorOverview?.topSearchFilters || []).length === 0 ? (
                      <p className="text-xs text-neutral-400 font-body">No search filters recorded yet.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {(visitorOverview?.topSearchFilters || []).slice(0, 4).map((f) => (
                          <li key={f.label} className="flex items-center justify-between gap-2">
                            <span className="text-neutral-800 font-body truncate">{f.label}</span>
                            <span className="font-mono tabular-nums text-neutral-600">{f.count}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {(visitorOverview?.deviceBreakdown || []).length > 0 && (
                      <div className="pt-3 border-t border-neutral-100">
                        <ul className="space-y-1.5 text-xs">
                          {(visitorOverview?.deviceBreakdown || []).map((d) => (
                            <li key={d.deviceClass} className="flex items-center justify-between gap-2">
                              <span className="text-neutral-700 font-body capitalize">
                                {d.deviceClass.toLowerCase()}
                              </span>
                              <span className="font-mono tabular-nums text-neutral-600">{d.count}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Geographic Origin & GPS Consent */}
            <section className="bg-white rounded-xl border border-neutral-200 p-5 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-display font-bold text-neutral-900">
                    Location Origin &amp; GPS Consent Adoption
                  </h2>
                  <p className="text-xs text-neutral-500 font-body mt-0.5">
                    Approximate IP origins paired with explicit opt-in GPS proximity consent rates.
                  </p>
                </div>
                <Link
                  href="/admin/intelligence/locations"
                  className="text-xs font-display font-semibold text-neutral-900 hover:text-[#E85D3F] inline-flex items-center gap-1 shrink-0"
                >
                  Corridor Map
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50/50">
                  <div className="text-[11px] font-display font-semibold text-neutral-500 uppercase">
                    Granted
                  </div>
                  <div className="mt-1 text-xl font-display font-bold text-emerald-700 tabular-nums">
                    {locKpis?.gpsConsentedVisitors ?? 0}
                  </div>
                  <div className="text-[11px] font-mono text-neutral-500 tabular-nums">
                    {safePct(locKpis?.gpsConsentedVisitors ?? 0, consentPrompted)} opt-in
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50/50">
                  <div className="text-[11px] font-display font-semibold text-neutral-500 uppercase">
                    Declined
                  </div>
                  <div className="mt-1 text-xl font-display font-bold text-neutral-900 tabular-nums">
                    {locKpis?.gpsDeniedVisitors ?? 0}
                  </div>
                  <div className="text-[11px] font-mono text-neutral-500 tabular-nums">
                    IP fallback active
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-neutral-200 bg-neutral-50/50">
                  <div className="text-[11px] font-display font-semibold text-neutral-500 uppercase">
                    Revoked
                  </div>
                  <div className="mt-1 text-xl font-display font-bold text-amber-700 tabular-nums">
                    {locKpis?.gpsRevokedVisitors ?? 0}
                  </div>
                  <div className="text-[11px] font-mono text-neutral-500 tabular-nums">
                    GPS purged
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-500 mb-2.5">
                  Top IP Origin Cities
                </h3>
                {(locationOverview?.originByCity || []).length === 0 ? (
                  <p className="text-xs text-neutral-400 font-body">
                    No IP origin sessions recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {(locationOverview?.originByCity || []).slice(0, 6).map((city) => (
                      <li
                        key={`${city.city}-${city.countryCode}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="text-neutral-800 font-body truncate">{city.city}</span>
                        <span className="font-mono tabular-nums text-neutral-600">
                          {city.sessions} sess · {city.visitors} vis
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
