'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Filter,
  Lock,
  RefreshCw,
  Search,
  Target,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { IntelligenceWorkspaceNav } from '@/src/components/admin/intelligence/IntelligenceWorkspaceNav';
import { useIntelligenceCache } from '@/src/components/admin/intelligence/IntelligenceCacheContext';
import { IntelligenceTableSkeleton } from '@/src/components/admin/intelligence/IntelligenceSkeletons';
import type { CustomerDirectoryItemDto } from '@/src/domain/visitorIntelligence/entities';
import type { AdminLocationIntelligenceOverviewDto } from '@/src/domain/locationIntelligence/entities';

const BUYING_INTENT_PAGE_SIZE = 25;

const PRIORITY_RANK: Record<string, number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function priorityClass(priority?: string): string {
  switch (priority) {
    case 'HIGH':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'MEDIUM':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-neutral-100 text-neutral-700 border-neutral-200';
  }
}

export default function AdminBuyingIntentPage() {
  const {
    sharedCounts,
    isAnyFetching,
    getCachedCustomersList,
    getCachedLocationOverview,
    fetchCustomersList,
    fetchLocationOverview,
  } = useIntelligenceCache();

  const [page, setPage] = useState(0);
  const queryString = `limit=${BUYING_INTENT_PAGE_SIZE}&offset=${
    page * BUYING_INTENT_PAGE_SIZE
  }&sortBy=lastActiveAt`;

  const initialCustomers = getCachedCustomersList(queryString);
  const initialLocation = getCachedLocationOverview();

  const [customers, setCustomers] = useState<CustomerDirectoryItemDto[]>(
    initialCustomers?.items ?? []
  );
  const [totalCustomers, setTotalCustomers] = useState<number>(initialCustomers?.total ?? 0);
  const [locationOverview, setLocationOverview] =
    useState<AdminLocationIntelligenceOverviewDto | null>(initialLocation?.data ?? null);
  const [canViewPii, setCanViewPii] = useState(initialCustomers?.canViewPii ?? true);
  const [loading, setLoading] = useState(!initialCustomers);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
  const [corridorFilter, setCorridorFilter] = useState<string>('ALL');
  const [onlyActiveInterests, setOnlyActiveInterests] = useState(false);

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (force || !getCachedCustomersList(queryString)) {
          setLoading(true);
        }
        setError(null);

        const [custRes, locRes] = await Promise.all([
          fetchCustomersList(queryString, {
            force,
            onBackgroundUpdate: (fresh) => {
              setCustomers(fresh.items);
              setTotalCustomers(fresh.total);
              setCanViewPii(fresh.canViewPii);
            },
          }),
          fetchLocationOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setLocationOverview(fresh.data);
            },
          }).catch(() => null),
        ]);

        setCustomers(custRes.items || []);
        setTotalCustomers(custRes.total || 0);
        setCanViewPii(Boolean(custRes.canViewPii ?? true));

        if (locRes) {
          setLocationOverview(locRes.data || null);
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to load Buying Intent data.');
      } finally {
        setLoading(false);
      }
    },
    [
      fetchCustomersList,
      fetchLocationOverview,
      getCachedCustomersList,
      queryString,
    ]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const availableCorridors = useMemo(() => {
    const set = new Set<string>();
    for (const c of customers) {
      for (const loc of c.preferredLocations || []) {
        if (loc) set.add(loc);
      }
    }
    for (const cd of locationOverview?.corridorDemand || []) {
      if (cd.locationName) set.add(cd.locationName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [customers, locationOverview]);

  const filteredBuyers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (onlyActiveInterests && (c.activeInterestsCount || 0) === 0) return false;
        if (priorityFilter !== 'ALL') {
          const p = c.nextBestAction?.priority || 'LOW';
          if (p !== priorityFilter) return false;
        }
        if (corridorFilter !== 'ALL') {
          const matchesLoc = (c.preferredLocations || []).some(
            (loc) => loc.toLowerCase() === corridorFilter.toLowerCase()
          );
          const matchesTopInterest = c.topInterest?.title
            ?.toLowerCase()
            .includes(corridorFilter.toLowerCase());
          if (!matchesLoc && !matchesTopInterest) return false;
        }
        if (q) {
          const haystack = [
            c.name,
            c.email,
            c.phone,
            c.topInterest?.title,
            c.nextBestAction?.title,
            ...(c.preferredLocations || []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pa = PRIORITY_RANK[a.nextBestAction?.priority || 'LOW'] || 0;
        const pb = PRIORITY_RANK[b.nextBestAction?.priority || 'LOW'] || 0;
        if (pb !== pa) return pb - pa;
        return (b.activeInterestsCount || 0) - (a.activeInterestsCount || 0);
      });
  }, [customers, searchQuery, priorityFilter, corridorFilter, onlyActiveInterests]);

  const metrics = useMemo(() => {
    const totalActiveInterests = customers.reduce((sum, c) => sum + (c.activeInterestsCount || 0), 0);
    const buyersWithInterests = customers.filter((c) => (c.activeInterestsCount || 0) > 0).length;
    const highPriorityActions = customers.filter((c) => c.nextBestAction?.priority === 'HIGH').length;
    const corridorsWithIntent = (locationOverview?.corridorDemand || []).filter(
      (c) => (c.activeInterestsCount || 0) > 0
    ).length;

    return {
      totalActiveInterests,
      buyersWithInterests,
      highPriorityActions,
      corridorsWithIntent,
    };
  }, [customers, locationOverview]);

  const totalPages = Math.max(1, Math.ceil(totalCustomers / BUYING_INTENT_PAGE_SIZE));

  return (
    <div className="pb-16">
      <AdminPageHeader
        title="Buying Intent"
        description="Structured customer buying interests, corridor demand concentration, and prioritized Next Best Action follow-ups."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Intelligence', href: '/admin/intelligence' },
          { label: 'Buying Intent' },
        ]}
        primaryAction={{
          label: 'Refresh',
          onClick: () => void loadData(true),
          icon: <RefreshCw className="w-3.5 h-3.5" />,
        }}
      />

      <IntelligenceWorkspaceNav
        activeSection="buying-intent"
        isFetching={loading || isAnyFetching}
        counts={{
          visitors: sharedCounts.visitors,
          customers: totalCustomers || sharedCounts.customers,
        }}
      />

      {error && customers.length === 0 ? (
        <div className="px-4 sm:px-6 pt-6">
          <AdminErrorState
            title="Buying Intent Unavailable"
            error={error}
            onRetry={() => void loadData(true)}
          />
        </div>
      ) : loading && customers.length === 0 ? (
        <div className="px-4 sm:px-6 pt-6">
          <IntelligenceTableSkeleton rows={6} />
        </div>
      ) : (
      <div className="px-4 sm:px-6 pt-6 space-y-6">
        {!canViewPii && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-display font-medium">
            <Lock className="w-3.5 h-3.5" />
            PII Redacted for Role
          </div>
        )}

        {/* Buying Intent KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-neutral-200">
            <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              High-Priority Actions
            </div>
            <div className="mt-1.5 text-2xl font-display font-bold text-rose-700 tabular-nums">
              {metrics.highPriorityActions}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body">
              Immediate sales follow-up recommended
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-neutral-200">
            <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              Active Buying Interests
            </div>
            <div className="mt-1.5 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {metrics.totalActiveInterests}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body tabular-nums">
              Across {metrics.buyersWithInterests} verified buyers
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-neutral-200">
            <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              Active Corridors
            </div>
            <div className="mt-1.5 text-2xl font-display font-bold text-neutral-900 tabular-nums">
              {metrics.corridorsWithIntent}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body">
              Kolkata micro-markets with structured intent
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-neutral-200">
            <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
              Tracked Customers
            </div>
            <div className="mt-1.5 text-2xl font-display font-bold text-emerald-700 tabular-nums">
              {customers.length}
            </div>
            <div className="mt-1 text-xs text-neutral-500 font-body">
              Eligible for Buying Intent CRUD in 360 profile
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search buyer, corridor, project interest, or next best action..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm font-body border border-neutral-200 rounded-lg focus:outline-none focus:border-neutral-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-neutral-600">
              <Filter className="w-3.5 h-3.5" />
              <span>Priority:</span>
            </div>
            <select
              aria-label="Filter by action priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as any)}
              className="min-h-[40px] px-3 py-1.5 text-xs font-display font-semibold border border-neutral-200 rounded-lg bg-white text-neutral-800"
            >
              <option value="ALL">All Priorities</option>
              <option value="HIGH">High Priority</option>
              <option value="MEDIUM">Medium Priority</option>
              <option value="LOW">Low Priority</option>
            </select>

            <select
              aria-label="Filter by corridor"
              value={corridorFilter}
              onChange={(e) => setCorridorFilter(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 text-xs font-display font-semibold border border-neutral-200 rounded-lg bg-white text-neutral-800"
            >
              <option value="ALL">All Corridors</option>
              {availableCorridors.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <label className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-display font-semibold text-neutral-700 border border-neutral-200 rounded-lg cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyActiveInterests}
                onChange={(e) => setOnlyActiveInterests(e.target.checked)}
                className="rounded border-neutral-300"
              />
              <span>With Active Interests Only</span>
            </label>
          </div>
        </div>

        {/* Buying Intent & Next Best Action Table */}
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Prioritized Buying Intent Queue ({filteredBuyers.length})
            </h2>
            <span className="text-xs text-neutral-500 font-body">
              Select a customer to add, edit, or shortlist buying interests
            </span>
          </div>

          {filteredBuyers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Target className="w-7 h-7 text-neutral-300 mx-auto" />
              <p className="text-sm font-display font-semibold text-neutral-800">
                No matching buyers found
              </p>
              <p className="text-xs text-neutral-500 font-body">
                Try clearing one of the filters or open Customers 360 to record structured interests.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Top Buying Interest</th>
                    <th className="py-3 px-4">Next Best Action</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4 text-right">Signals</th>
                    <th className="py-3 px-4 text-right">Workspace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-sm font-body">
                  {filteredBuyers.map((buyer) => (
                    <tr key={buyer.id} className="hover:bg-neutral-50/70 transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <Link
                          href={`/admin/intelligence/customers/${encodeURIComponent(buyer.id)}?tab=intent`}
                          className="font-display font-semibold text-neutral-900 hover:text-[#E85D3F] block"
                        >
                          {buyer.name}
                        </Link>
                        <div className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5">
                          {buyer.phone || buyer.email}
                        </div>
                        {buyer.preferredLocations.length > 0 && (
                          <div className="text-xs text-neutral-500 mt-1">
                            {buyer.preferredLocations.slice(0, 3).join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        {buyer.topInterest ? (
                          <div>
                            <div className="font-display font-semibold text-neutral-900 text-xs">
                              {buyer.topInterest.title}
                            </div>
                            <div className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                              {buyer.topInterest.interestType} · {buyer.activeInterestsCount || 0} active
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">No explicit interest logged</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-md">
                        {buyer.nextBestAction ? (
                          <div>
                            <div className="font-display font-semibold text-neutral-900 text-xs">
                              {buyer.nextBestAction.title}
                            </div>
                            <div className="text-[11px] font-mono text-neutral-500 mt-0.5">
                              {buyer.nextBestAction.code.replace(/_/g, ' ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-display font-semibold ${priorityClass(
                            buyer.nextBestAction?.priority
                          )}`}
                        >
                          {buyer.nextBestAction?.priority || 'LOW'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right font-mono text-xs tabular-nums text-neutral-600 whitespace-nowrap">
                        <div>{buyer.enquiryCount} enq · {buyer.siteVisitCount} visits</div>
                        <div className="text-neutral-400">{buyer.savedCount} saved · {buyer.propertyViewCount} views</div>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <Link
                          href={`/admin/intelligence/customers/${encodeURIComponent(buyer.id)}?tab=intent`}
                          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-display font-semibold text-neutral-900 border border-neutral-300 rounded-lg hover:bg-neutral-900 hover:text-white hover:border-neutral-900 transition-colors"
                        >
                          Manage Intent
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalCustomers > BUYING_INTENT_PAGE_SIZE && (
            <div className="px-5 py-3 border-t border-neutral-200 flex items-center justify-between gap-3 text-xs font-body text-neutral-600">
              <span className="tabular-nums">
                Showing {page * BUYING_INTENT_PAGE_SIZE + 1}–
                {Math.min((page + 1) * BUYING_INTENT_PAGE_SIZE, totalCustomers)} of{' '}
                {totalCustomers} buyers (Page {page + 1} of {totalPages})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page === 0 || loading}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white font-display font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white font-display font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
