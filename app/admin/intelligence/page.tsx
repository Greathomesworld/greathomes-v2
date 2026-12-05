'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Compass,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { IntelligenceWorkspaceNav } from '@/src/components/admin/intelligence/IntelligenceWorkspaceNav';
import { useIntelligenceCache } from '@/src/components/admin/intelligence/IntelligenceCacheContext';
import { IntelligenceOverviewSkeleton } from '@/src/components/admin/intelligence/IntelligenceSkeletons';
import type {
  CustomerDirectoryItemDto,
  VisitorIntelligenceOverviewDto,
} from '@/src/domain/visitorIntelligence/entities';
import type { AdminLocationIntelligenceOverviewDto } from '@/src/domain/locationIntelligence/entities';

const OVERVIEW_CUSTOMERS_QUERY = 'limit=6&sortBy=lastActiveAt';

export default function AdminIntelligenceOverviewPage() {
  const {
    sharedCounts,
    isAnyFetching,
    getCachedCustomerOverview,
    getCachedLocationOverview,
    getCachedCustomersList,
    fetchCustomerOverview,
    fetchLocationOverview,
    fetchCustomersList,
  } = useIntelligenceCache();

  const initialOverview = getCachedCustomerOverview();
  const initialLocation = getCachedLocationOverview();
  const initialCustomers = getCachedCustomersList(OVERVIEW_CUSTOMERS_QUERY);

  const [visitorOverview, setVisitorOverview] = useState<VisitorIntelligenceOverviewDto | null>(
    initialOverview?.data ?? null
  );
  const [locationOverview, setLocationOverview] =
    useState<AdminLocationIntelligenceOverviewDto | null>(initialLocation?.data ?? null);
  const [recentCustomers, setRecentCustomers] = useState<CustomerDirectoryItemDto[]>(
    initialCustomers?.items ?? []
  );
  const [customerTotal, setCustomerTotal] = useState(initialCustomers?.total ?? 0);
  const [canViewPii, setCanViewPii] = useState(initialOverview?.canViewPii ?? true);
  const [loading, setLoading] = useState(!initialOverview);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (force || !getCachedCustomerOverview()) {
          setLoading(true);
        }
        setError(null);

        const [overviewRes, customersRes, locationRes] = await Promise.all([
          fetchCustomerOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setVisitorOverview(fresh.data);
              setCanViewPii(fresh.canViewPii);
            },
          }),
          fetchCustomersList(OVERVIEW_CUSTOMERS_QUERY, {
            force,
            onBackgroundUpdate: (fresh) => {
              setRecentCustomers(fresh.items);
              setCustomerTotal(fresh.total);
            },
          }).catch(() => null),
          fetchLocationOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setLocationOverview(fresh.data);
            },
          }).catch(() => null),
        ]);

        setVisitorOverview(overviewRes.data || null);
        setCanViewPii(Boolean(overviewRes.canViewPii));

        if (customersRes) {
          setRecentCustomers(customersRes.items || []);
          setCustomerTotal(customersRes.total || 0);
        }

        if (locationRes) {
          setLocationOverview(locationRes.data || null);
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to load unified intelligence data.');
      } finally {
        setLoading(false);
      }
    },
    [
      fetchCustomerOverview,
      fetchCustomersList,
      fetchLocationOverview,
      getCachedCustomerOverview,
    ]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const kpis = visitorOverview?.kpis;
  const locKpis = locationOverview?.kpis;
  const canViewPreciseGps = Boolean(locationOverview?.accessLevel?.canViewPreciseCoordinates);

  const totalActiveInterests = (locationOverview?.corridorDemand || []).reduce(
    (sum, item) => sum + (item.activeInterestsCount || 0),
    0
  );

  const topCorridors = (locationOverview?.corridorDemand || []).slice(0, 6);
  const topBuyersWithAction = recentCustomers.slice(0, 6);

  return (
    <div className="pb-16">
      <AdminPageHeader
        title="Intelligence"
        description="Unified first-party visitor journeys, OTP-verified Customer 360 profiles, Kolkata corridor location intelligence, and structured buying intent."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Intelligence' },
          { label: 'Overview' },
        ]}
        primaryAction={{
          label: 'Refresh',
          onClick: () => void loadData(true),
          icon: <RefreshCw className="w-3.5 h-3.5" />,
        }}
      />

      <IntelligenceWorkspaceNav
        activeSection="overview"
        isFetching={loading || isAnyFetching}
        counts={{
          visitors: kpis?.totalVisitors ?? sharedCounts.visitors,
          customers: customerTotal || kpis?.totalCustomers || sharedCounts.customers,
        }}
      />

      {error && !visitorOverview ? (
        <div className="px-4 sm:px-6 pt-6">
          <AdminErrorState
            title="Intelligence Workspace Unavailable"
            error={error}
            onRetry={() => void loadData(true)}
          />
        </div>
      ) : loading && !visitorOverview ? (
        <IntelligenceOverviewSkeleton />
      ) : (
      <div className="px-4 sm:px-6 pt-6 space-y-6">
        {/* Role Privacy Scope Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-neutral-200 text-xs font-body">
          <div className="flex flex-wrap items-center gap-4 text-neutral-700">
            <span className="inline-flex items-center gap-1.5">
              {canViewPii ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <strong className="font-display text-neutral-900">
                {canViewPii ? 'Standard PII Access' : 'PII Redacted for Role'}
              </strong>
            </span>
            <span className="text-neutral-300" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5">
              {canViewPreciseGps ? (
                <Compass className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <strong className="font-display text-neutral-900">
                {canViewPreciseGps ? 'Precise GPS Coordinates Enabled' : 'City & Corridor Location Scope'}
              </strong>
            </span>
          </div>
          <Link
            href="/admin/intelligence/reports"
            className="inline-flex items-center gap-1 font-display font-semibold text-neutral-800 hover:text-[#E85D3F] transition-colors"
          >
            View Reports &amp; Insights
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Executive KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <Link
            href="/admin/intelligence/customers?tab=VISITORS"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>Visitors</span>
              <Activity className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {kpis?.totalVisitors ?? 0}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {kpis?.totalSessions ?? 0} sessions · {kpis?.returningVisitors ?? 0} returning
            </div>
          </Link>

          <Link
            href="/admin/intelligence/customers?tab=CUSTOMERS"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>Customers 360</span>
              <Users className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-emerald-700 tabular-nums">
              {kpis?.totalCustomers ?? 0}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {kpis?.authenticatedVisitors ?? 0} OTP-linked profiles
            </div>
          </Link>

          <Link
            href="/admin/intelligence/buying-intent"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>Active Interests</span>
              <Target className="w-3.5 h-3.5 text-neutral-400 group-hover:text-[#E85D3F]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {totalActiveInterests}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {kpis?.totalShortlists ?? 0} saved homes &amp; watches
            </div>
          </Link>

          <Link
            href="/admin/intelligence/reports"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>Enquiry Buyers</span>
              <BarChart3 className="w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-900" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {kpis?.customersWithEnquiries ?? 0}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {kpis?.customersWithSiteVisits ?? 0} with site visits
            </div>
          </Link>

          <Link
            href="/admin/intelligence/locations"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>IP Origins</span>
              <MapPin className="w-3.5 h-3.5 text-neutral-400 group-hover:text-[#E85D3F]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {locKpis?.ipOriginSessions ?? 0}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {locKpis?.totalGeoObservations ?? 0} geo captures
            </div>
          </Link>

          <Link
            href="/admin/intelligence/locations"
            className="group bg-white p-4 rounded-xl border border-neutral-200 hover:border-neutral-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              <span>GPS Consented</span>
              <Compass className="w-3.5 h-3.5 text-neutral-400 group-hover:text-emerald-700" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {locKpis?.gpsConsentedVisitors ?? 0}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              {locKpis?.gpsDeniedVisitors ?? 0} declined · {locKpis?.gpsRevokedVisitors ?? 0} revoked
            </div>
          </Link>
        </div>

        {/* Workspace Quick-Access Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Active Customers & Next Best Actions */}
          <section className="lg:col-span-7 bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-neutral-900">
                  Recent Active Customers &amp; Next Best Actions
                </h2>
                <p className="text-xs text-neutral-500 font-body mt-0.5">
                  Jump straight into a 6-tab Customer 360 profile or review the full Buying Intent queue.
                </p>
              </div>
              <Link
                href="/admin/intelligence/buying-intent"
                className="text-xs font-display font-semibold text-neutral-900 hover:text-[#E85D3F] inline-flex items-center gap-1 shrink-0"
              >
                Buying Intent
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {topBuyersWithAction.length === 0 ? (
              <div className="p-8 text-center text-sm text-neutral-500 font-body">
                No OTP-verified customer profiles recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {topBuyersWithAction.map((cust) => (
                  <div
                    key={cust.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/admin/intelligence/customers/${encodeURIComponent(cust.id)}`}
                          className="text-sm font-display font-semibold text-neutral-900 hover:text-[#E85D3F] truncate"
                        >
                          {cust.name}
                        </Link>
                        {typeof cust.activeInterestsCount === 'number' && cust.activeInterestsCount > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            {cust.activeInterestsCount} active
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-neutral-600 font-body line-clamp-1">
                        {cust.nextBestAction?.title ||
                          cust.topInterest?.title ||
                          (cust.preferredLocations.length > 0
                            ? `Exploring ${cust.preferredLocations.slice(0, 2).join(', ')}`
                            : 'Active property discovery session')}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-neutral-500">
                        {cust.enquiryCount} enq · {cust.savedCount} saved
                      </span>
                      <Link
                        href={`/admin/intelligence/customers/${encodeURIComponent(cust.id)}`}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-display font-semibold text-neutral-900 border border-neutral-300 rounded-lg hover:bg-neutral-900 hover:text-white hover:border-neutral-900 transition-colors"
                      >
                        Open 360
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Kolkata Corridor Demand Snapshot */}
          <section className="lg:col-span-5 bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-neutral-900">
                  Kolkata Corridor Demand
                </h2>
                <p className="text-xs text-neutral-500 font-body mt-0.5">
                  Combined proximity signals and structured buying interests by micro-market.
                </p>
              </div>
              <Link
                href="/admin/intelligence/locations"
                className="text-xs font-display font-semibold text-neutral-900 hover:text-[#E85D3F] inline-flex items-center gap-1 shrink-0"
              >
                Open Map
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {topCorridors.length === 0 ? (
              <div className="p-8 text-center text-sm text-neutral-500 font-body">
                Corridor signals will populate as visitors explore Kolkata micro-markets.
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {topCorridors.map((corridor) => (
                  <div
                    key={corridor.slug || corridor.locationName}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-display font-semibold text-neutral-900 truncate">
                        {corridor.locationName}
                      </div>
                      <div className="text-xs text-neutral-500 font-body tabular-nums">
                        {corridor.visitorHits} hits · {corridor.gpsHits} GPS ·{' '}
                        {corridor.activeInterestsCount || 0} active interests
                      </div>
                    </div>
                    <Link
                      href={`/admin/intelligence/customers?tab=CUSTOMERS&preferredLocation=${encodeURIComponent(
                        corridor.locationName
                      )}`}
                      className="text-xs font-display font-semibold text-neutral-700 hover:text-[#E85D3F] whitespace-nowrap shrink-0"
                    >
                      View Buyers →
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
