'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import {
  IntelligenceWorkspaceNav,
  type IntelligenceSectionId,
} from '@/src/components/admin/intelligence/IntelligenceWorkspaceNav';
import { useIntelligenceCache } from '@/src/components/admin/intelligence/IntelligenceCacheContext';
import { IntelligenceTableSkeleton } from '@/src/components/admin/intelligence/IntelligenceSkeletons';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import type {
  CustomerDirectoryItemDto,
  VisitorDetailDto,
  VisitorIntelligenceOverviewDto,
} from '@/src/domain/visitorIntelligence/entities';
import type {
  AdminLocationObservationDto,
  LocationConsentStatus,
} from '@/src/domain/locationIntelligence/entities';
import {
  Users,
  Eye,
  Search,
  Filter,
  Bookmark,
  MessageSquare,
  Calendar,
  ArrowUpRight,
  Smartphone,
  Monitor,
  Tablet,
  ShieldCheck,
  TrendingUp,
  MapPin,
  Building2,
  Activity,
  Clock,
  X,
  Lock,
} from 'lucide-react';

function formatIndianPrice(amount?: number | null): string {
  if (!amount || isNaN(amount)) return '—';
  if (amount >= 10_000_000) {
    return `₹${(amount / 10_000_000).toFixed(2).replace(/\.00$/, '')} Cr`;
  }
  if (amount >= 100_000) {
    return `₹${(amount / 100_000).toFixed(1).replace(/\.0$/, '')} L`;
  }
  return `₹${amount.toLocaleString('en-IN')}`;
}

const DIRECTORY_PAGE_SIZE = 25;

function parseTabParam(raw: string | null): 'OVERVIEW' | 'CUSTOMERS' | 'VISITORS' {
  const upper = raw?.toUpperCase();
  if (upper === 'VISITORS' || upper === 'CUSTOMERS' || upper === 'OVERVIEW') {
    return upper;
  }
  return 'CUSTOMERS';
}

function AdminVisitorCustomer360Content() {
  const searchParams = useSearchParams();
  const initialTab = parseTabParam(searchParams?.get('tab') ?? null);
  const initialLoc = searchParams?.get('preferredLocation')?.trim() || '';

  const {
    sharedCounts,
    isAnyFetching,
    getCachedCustomerOverview,
    getCachedCustomersList,
    getCachedVisitorsList,
    fetchCustomerOverview,
    fetchCustomersList,
    fetchVisitorsList,
  } = useIntelligenceCache();

  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'CUSTOMERS' | 'VISITORS'>(initialTab);

  // Customer directory filters (with 300ms debounce on text inputs to avoid per-keystroke query storms)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterHasEnquiry, setFilterHasEnquiry] = useState<string>('ALL');
  const [filterHasSiteVisit, setFilterHasSiteVisit] = useState<string>('ALL');
  const [filterHasSaved, setFilterHasSaved] = useState<string>('ALL');
  const [filterLocation, setFilterLocation] = useState(initialLoc);
  const [debouncedLocation, setDebouncedLocation] = useState(initialLoc);
  const [filterBhk, setFilterBhk] = useState('');
  const [debouncedBhk, setDebouncedBhk] = useState('');
  const [sortBy, setSortBy] = useState<string>('lastActiveAt');
  const [customerPage, setCustomerPage] = useState(0);

  // Visitor filters & pagination
  const [onlyAnonymous, setOnlyAnonymous] = useState(false);
  const [visitorPage, setVisitorPage] = useState(0);

  const customerQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
    if (filterHasEnquiry !== 'ALL') params.set('hasEnquiry', filterHasEnquiry);
    if (filterHasSiteVisit !== 'ALL') params.set('hasSiteVisit', filterHasSiteVisit);
    if (filterHasSaved !== 'ALL') params.set('hasSavedItems', filterHasSaved);
    if (debouncedLocation.trim()) params.set('preferredLocation', debouncedLocation.trim());
    if (debouncedBhk.trim()) params.set('preferredBhk', debouncedBhk.trim());
    params.set('sortBy', sortBy);
    params.set('limit', String(DIRECTORY_PAGE_SIZE));
    params.set('offset', String(customerPage * DIRECTORY_PAGE_SIZE));
    return params.toString();
  }, [
    debouncedSearch,
    filterHasEnquiry,
    filterHasSiteVisit,
    filterHasSaved,
    debouncedLocation,
    debouncedBhk,
    sortBy,
    customerPage,
  ]);

  const visitorQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (onlyAnonymous) params.set('onlyAnonymous', 'true');
    params.set('limit', String(DIRECTORY_PAGE_SIZE));
    params.set('offset', String(visitorPage * DIRECTORY_PAGE_SIZE));
    return params.toString();
  }, [onlyAnonymous, visitorPage]);

  const cachedOverview = getCachedCustomerOverview();
  const cachedCustomers = getCachedCustomersList(customerQueryString);
  const cachedVisitors = getCachedVisitorsList(visitorQueryString);

  const [overview, setOverview] = useState<VisitorIntelligenceOverviewDto | null>(
    cachedOverview?.data ?? null
  );
  const [customers, setCustomers] = useState<CustomerDirectoryItemDto[]>(
    cachedCustomers?.items ?? []
  );
  const [customerTotal, setCustomerTotal] = useState(
    cachedCustomers?.total ?? sharedCounts.customers ?? 0
  );
  const [visitors, setVisitors] = useState<any[]>(cachedVisitors?.items ?? []);
  const [visitorTotal, setVisitorTotal] = useState(
    cachedVisitors?.total ?? sharedCounts.visitors ?? 0
  );
  const [canViewPii, setCanViewPii] = useState(
    cachedCustomers?.canViewPii ?? cachedVisitors?.canViewPii ?? cachedOverview?.canViewPii ?? true
  );

  const [loading, setLoading] = useState(() => {
    if (initialTab === 'VISITORS') return !cachedVisitors;
    if (initialTab === 'OVERVIEW') return !cachedOverview;
    return !cachedCustomers;
  });
  const [error, setError] = useState<string | null>(null);

  // Sync tab & location filter smoothly when clicking Visitors 360 / Customers 360 links
  useEffect(() => {
    const nextTab = parseTabParam(searchParams?.get('tab') ?? null);
    const nextLoc = searchParams?.get('preferredLocation')?.trim() || '';
    setActiveTab(nextTab);
    if (nextLoc && nextLoc !== filterLocation) {
      setFilterLocation(nextLoc);
      setDebouncedLocation(nextLoc);
      setCustomerPage(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Visitor detail drawer
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
  const [visitorDetail, setVisitorDetail] = useState<VisitorDetailDto | null>(null);
  const [visitorLocationHistory, setVisitorLocationHistory] = useState<{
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
  const [loadingVisitorDetail, setLoadingVisitorDetail] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setDebouncedLocation(filterLocation);
      setDebouncedBhk(filterBhk);
      setCustomerPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, filterLocation, filterBhk]);

  useEffect(() => {
    setCustomerPage(0);
  }, [filterHasEnquiry, filterHasSiteVisit, filterHasSaved, sortBy]);

  useEffect(() => {
    setVisitorPage(0);
  }, [onlyAnonymous]);

  // Fetch ONLY the active section's dataset (zero wasted requests for inactive tabs!)
  const loadData = useCallback(
    async (force = false) => {
      try {
        setError(null);
        if (activeTab === 'VISITORS') {
          const cached = getCachedVisitorsList(visitorQueryString);
          if (cached && !force) {
            setVisitors(cached.items);
            setVisitorTotal(cached.total);
            setCanViewPii(cached.canViewPii);
            setLoading(false);
          } else {
            setLoading(true);
          }
          const res = await fetchVisitorsList(visitorQueryString, {
            force,
            onBackgroundUpdate: (fresh) => {
              setVisitors(fresh.items);
              setVisitorTotal(fresh.total);
              setCanViewPii(fresh.canViewPii);
            },
          });
          setVisitors(res.items || []);
          setVisitorTotal(res.total || 0);
          setCanViewPii(Boolean(res.canViewPii));
        } else if (activeTab === 'OVERVIEW') {
          const cached = getCachedCustomerOverview();
          if (cached && !force) {
            setOverview(cached.data);
            setCanViewPii(cached.canViewPii);
            setLoading(false);
          } else {
            setLoading(true);
          }
          const res = await fetchCustomerOverview({
            force,
            onBackgroundUpdate: (fresh) => {
              setOverview(fresh.data);
              setCanViewPii(fresh.canViewPii);
            },
          });
          setOverview(res.data || null);
          setCanViewPii(Boolean(res.canViewPii));
        } else {
          const cached = getCachedCustomersList(customerQueryString);
          if (cached && !force) {
            setCustomers(cached.items);
            setCustomerTotal(cached.total);
            setCanViewPii(cached.canViewPii);
            setLoading(false);
          } else {
            setLoading(true);
          }
          const res = await fetchCustomersList(customerQueryString, {
            force,
            onBackgroundUpdate: (fresh) => {
              setCustomers(fresh.items);
              setCustomerTotal(fresh.total);
              setCanViewPii(fresh.canViewPii);
            },
          });
          setCustomers(res.items || []);
          setCustomerTotal(res.total || 0);
          setCanViewPii(Boolean(res.canViewPii));
        }
      } catch (err: any) {
        setError(err?.message || 'Error loading Visitor & Customer 360');
      } finally {
        setLoading(false);
      }
    },
    [
      activeTab,
      customerQueryString,
      visitorQueryString,
      fetchCustomerOverview,
      fetchCustomersList,
      fetchVisitorsList,
      getCachedCustomerOverview,
      getCachedCustomersList,
      getCachedVisitorsList,
    ]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleInspectVisitor = async (visitorId: string) => {
    setSelectedVisitorId(visitorId);
    setLoadingVisitorDetail(true);
    setVisitorDetail(null);
    setVisitorLocationHistory(null);
    try {
      const headers = getAdminHeaders();
      const [detailRes, locRes] = await Promise.all([
        fetch(`/api/admin/customer-intelligence/visitors/${encodeURIComponent(visitorId)}`, {
          headers,
        }),
        fetch(`/api/admin/location-intelligence/visitors/${encodeURIComponent(visitorId)}`, {
          headers,
        }).catch(() => null),
      ]);
      if (detailRes.ok) {
        const json = await detailRes.json();
        setVisitorDetail(json.data);
      }
      if (locRes && locRes.ok) {
        const locJson = await locRes.json();
        if (locJson?.success && locJson.data) {
          setVisitorLocationHistory(locJson.data);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingVisitorDetail(false);
    }
  };

  const activeSection: IntelligenceSectionId =
    activeTab === 'VISITORS'
      ? 'visitors'
      : activeTab === 'OVERVIEW'
      ? 'overview'
      : 'customers';

  const headerTitle =
    activeTab === 'VISITORS'
      ? 'Visitors 360'
      : activeTab === 'OVERVIEW'
      ? 'Intelligence Overview'
      : 'Customers 360';

  const headerDescription =
    activeTab === 'VISITORS'
      ? 'First-party anonymous and linked visitor sessions, browsing journeys, and location capture history.'
      : activeTab === 'OVERVIEW'
      ? 'First-party anonymous visitor journeys, mobile OTP conversion, property discovery signals, and actionable CRM follow-up context.'
      : 'OTP-verified Customer 360 directory with structured buying interests, Next Best Actions, and deep profile drill-downs.';

  const customerTotalPages = Math.max(1, Math.ceil(customerTotal / DIRECTORY_PAGE_SIZE));
  const visitorTotalPages = Math.max(1, Math.ceil(visitorTotal / DIRECTORY_PAGE_SIZE));

  const isSectionEmpty =
    (activeTab === 'CUSTOMERS' && customers.length === 0) ||
    (activeTab === 'VISITORS' && visitors.length === 0) ||
    (activeTab === 'OVERVIEW' && !overview);

  return (
    <div className="space-y-6 pb-16">
      <div>
        <AdminPageHeader
          title={headerTitle}
          description={headerDescription}
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Intelligence', href: '/admin/intelligence' },
            { label: headerTitle },
          ]}
          primaryAction={{
            label: 'Refresh Intelligence',
            onClick: () => void loadData(true),
          }}
        />
        <IntelligenceWorkspaceNav
          activeSection={activeSection}
          isFetching={loading || isAnyFetching}
          counts={{
            visitors: visitorTotal || sharedCounts.visitors,
            customers: customerTotal || sharedCounts.customers,
          }}
        />
      </div>

      {!canViewPii && (
        <div className="mx-4 sm:mx-6 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-display font-medium">
          <Lock className="w-3.5 h-3.5" />
          PII Redacted for Role
        </div>
      )}

      {error && isSectionEmpty ? (
        <div className="px-4 sm:px-6">
          <AdminErrorState
            title="Intelligence Unavailable"
            error={error}
            onRetry={() => void loadData(true)}
          />
        </div>
      ) : loading && isSectionEmpty ? (
        <div className="px-4 sm:px-6">
          <IntelligenceTableSkeleton rows={6} />
        </div>
      ) : (
        <>

      {/* TAB 1: OVERVIEW & CONVERSION FUNNEL */}
      {activeTab === 'OVERVIEW' && overview && (
        <div className="space-y-6">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                Total Visitors
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-neutral-900">
                {overview.kpis.totalVisitors}
              </div>
              <div className="mt-1 text-xs text-neutral-500">
                {overview.kpis.anonymousVisitors} anon · {overview.kpis.authenticatedVisitors} linked
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                OTP Customers
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-emerald-700">
                {overview.kpis.totalCustomers}
              </div>
              <div className="mt-1 text-xs text-neutral-500">
                {overview.kpis.returningVisitors} returning visitors
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                Property Views
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-neutral-900">
                {overview.kpis.totalPropertyViews}
              </div>
              <div className="mt-1 text-xs text-neutral-500">
                Across {overview.kpis.totalSessions} sessions
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                Searches & Filters
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-neutral-900">
                {overview.kpis.totalSearches}
              </div>
              <div className="mt-1 text-xs text-neutral-500">
                {overview.kpis.totalComparisons} comparisons
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                Shortlisted / Saved
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-amber-700">
                {overview.kpis.totalShortlists}
              </div>
              <div className="mt-1 text-xs text-neutral-500">Saved homes & watches</div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
              <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                Enquiries & Visits
              </div>
              <div className="mt-1 text-2xl font-display font-bold text-emerald-700">
                {overview.kpis.customersWithEnquiries} / {overview.kpis.customersWithSiteVisits}
              </div>
              <div className="mt-1 text-xs text-neutral-500">Customers w/ Enquiry / Visit</div>
            </div>
          </div>

          {/* 7-Stage Discovery-to-Visit Funnel */}
          <div className="bg-white rounded-xl border border-neutral-200 p-6 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-display font-bold text-neutral-900">
                  Visitor-to-Customer Discovery & Conversion Funnel
                </h2>
                <p className="text-xs text-neutral-500">
                  Tracks anonymous property discovery through mobile OTP verification, enquiry submission, and site visit requests.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
              {overview.funnel.map((stage) => (
                <div
                  key={stage.stage}
                  className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 flex flex-col justify-between"
                >
                  <div className="text-[11px] font-display font-semibold text-neutral-600">
                    {stage.label}
                  </div>
                  <div className="my-2 text-2xl font-display font-bold text-neutral-900">
                    {stage.count}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-2 border-t border-neutral-200/80">
                    <span>Step: {stage.conversionRateFromPrevious}%</span>
                    <span className="font-semibold text-neutral-700">
                      Total: {stage.conversionRateFromTop}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Top Viewed Projects, Locations, Search Filters, and Traffic Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Most Viewed Projects */}
            <div className="bg-white rounded-xl border border-neutral-200 p-5 shadow-xs">
              <h3 className="text-sm font-display font-bold text-neutral-900 mb-3 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-neutral-600" />
                Most Viewed Residential Projects
              </h3>
              {overview.topViewedProjects.length === 0 ? (
                <p className="text-xs text-neutral-500 py-4">No project views recorded yet.</p>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {overview.topViewedProjects.map((proj) => (
                    <div
                      key={proj.entityId}
                      className="py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-display font-semibold text-neutral-900">
                          {proj.title}
                        </span>
                        {proj.slug && (
                          <Link
                            href={`/projects/${proj.slug}`}
                            target="_blank"
                            className="ml-2 text-neutral-400 hover:text-neutral-700 inline-flex items-center"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-neutral-600">
                        <span>{proj.views} views</span>
                        <span className="text-neutral-400">·</span>
                        <span>{proj.uniqueVisitors} visitors</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Most Explored Micro-Markets */}
            <div className="bg-white rounded-xl border border-neutral-200 p-5 shadow-xs">
              <h3 className="text-sm font-display font-bold text-neutral-900 mb-3 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-neutral-600" />
                Most Explored Kolkata Micro-Markets
              </h3>
              {overview.topLocations.length === 0 ? (
                <p className="text-xs text-neutral-500 py-4">No locality views recorded yet.</p>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {overview.topLocations.map((loc) => (
                    <div
                      key={loc.locationId}
                      className="py-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-display font-semibold text-neutral-900">
                        {loc.name}
                      </span>
                      <div className="flex items-center gap-3 text-neutral-600">
                        <span>{loc.views} interactions</span>
                        <span className="text-neutral-400">·</span>
                        <span>{loc.uniqueVisitors} visitors</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top Search & Filter Signals */}
            <div className="bg-white rounded-xl border border-neutral-200 p-5 shadow-xs">
              <h3 className="text-sm font-display font-bold text-neutral-900 mb-3 flex items-center gap-2">
                <Filter className="w-4 h-4 text-neutral-600" />
                Top Observed Search & Filter Criteria
              </h3>
              {overview.topSearchFilters.length === 0 ? (
                <p className="text-xs text-neutral-500 py-4">No search filters recorded yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {overview.topSearchFilters.map((f, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 text-neutral-800 text-xs font-body"
                    >
                      <span>{f.label}</span>
                      <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-display font-bold text-neutral-700">
                        {f.count}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Traffic Sources & Devices */}
            <div className="bg-white rounded-xl border border-neutral-200 p-5 shadow-xs">
              <h3 className="text-sm font-display font-bold text-neutral-900 mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4 text-neutral-600" />
                First-Touch Attribution & Device Split
              </h3>
              <div className="space-y-2 mb-4">
                {overview.trafficSources.map((src, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-neutral-100 last:border-0"
                  >
                    <span className="font-mono text-neutral-800">
                      {src.source} / {src.medium}
                    </span>
                    <div className="flex items-center gap-3 text-neutral-600">
                      <span>{src.visitors} visitors</span>
                      <span className="text-emerald-700 font-semibold">
                        {src.authenticatedCustomers} OTP verified
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-4 pt-3 border-t border-neutral-200 text-xs text-neutral-600">
                {overview.deviceBreakdown.map((d) => (
                  <span key={d.deviceClass} className="inline-flex items-center gap-1">
                    {d.deviceClass === 'MOBILE' ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : d.deviceClass === 'TABLET' ? (
                      <Tablet className="w-3.5 h-3.5" />
                    ) : (
                      <Monitor className="w-3.5 h-3.5" />
                    )}
                    <span className="font-display font-semibold">{d.deviceClass}:</span> {d.count} (
                    {d.percentage}%)
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMER 360 DIRECTORY */}
      {activeTab === 'CUSTOMERS' && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer name, mobile, email..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-200 rounded-lg focus:outline-hidden focus:border-neutral-900"
              />
            </div>

            <select
              value={filterHasEnquiry}
              onChange={(e) => setFilterHasEnquiry(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-200 rounded-lg bg-white"
            >
              <option value="ALL">Enquiries: All</option>
              <option value="true">Has Submitted Enquiry</option>
              <option value="false">No Enquiry Yet (Follow-Up Opportunity)</option>
            </select>

            <select
              value={filterHasSiteVisit}
              onChange={(e) => setFilterHasSiteVisit(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-200 rounded-lg bg-white"
            >
              <option value="ALL">Site Visits: All</option>
              <option value="true">Has Requested Site Visit</option>
              <option value="false">No Site Visit Yet</option>
            </select>

            <input
              type="text"
              value={filterLocation}
              onChange={(e) => setFilterLocation(e.target.value)}
              placeholder="Filter locality (e.g. Rajarhat)"
              className="px-3 py-2 text-xs border border-neutral-200 rounded-lg"
            />

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-3 py-2 text-xs border border-neutral-200 rounded-lg bg-white"
            >
              <option value="lastActiveAt">Sort: Recently Active</option>
              <option value="enquiryCount">Sort: Most Enquiries</option>
              <option value="propertyViewCount">Sort: Most Property Views</option>
              <option value="createdAt">Sort: Newest Registered</option>
            </select>
          </div>

          {/* Customers Table */}
          <div className="bg-white rounded-xl border border-neutral-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Discovery Activity</th>
                    <th className="py-3 px-4">Buying Intent & Preferences</th>
                    <th className="py-3 px-4">Next Best Action & Signals</th>
                    <th className="py-3 px-4">Enquiries / Visits</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 text-xs font-body">
                  {customers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-neutral-500">
                        No OTP-authenticated customers match the current filters.
                      </td>
                    </tr>
                  ) : (
                    customers.map((cust) => (
                      <tr key={cust.id} className="hover:bg-neutral-50/80 transition-colors align-top">
                        <td className="py-3.5 px-4">
                          <div className="font-display font-bold text-neutral-900">
                            {cust.name}
                          </div>
                          <div className="text-neutral-600 font-mono tabular-nums text-[11px] mt-0.5">
                            {cust.phone || 'No mobile'}
                          </div>
                          <div className="text-neutral-400 text-[11px]">{cust.email}</div>
                          {cust.firstTouchSource && (
                            <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-mono">
                              Source: {cust.firstTouchSource}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 tabular-nums">
                          <div className="space-y-1 text-neutral-700">
                            <div>
                              <span className="font-semibold">{cust.propertyViewCount}</span> property views ·{' '}
                              <span className="font-semibold">{cust.sessionCount}</span> sessions
                            </div>
                            <div className="text-neutral-500">
                              <span className="font-semibold text-neutral-800">{cust.savedCount}</span> saved ·{' '}
                              <span className="font-semibold text-neutral-800">
                                {cust.watchedProjectsCount + cust.watchedLocationsCount}
                              </span>{' '}
                              watched
                            </div>
                            <div className="text-[11px] text-neutral-400">
                              Last active: {new Date(cust.lastActiveAt).toLocaleDateString('en-IN')}
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="space-y-1.5">
                            {typeof cust.activeInterestsCount === 'number' && cust.activeInterestsCount > 0 ? (
                              <div className="space-y-0.5">
                                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-display font-semibold tabular-nums">
                                  {cust.activeInterestsCount} Active Interest{cust.activeInterestsCount === 1 ? '' : 's'}
                                </div>
                                {cust.topInterest && (
                                  <div className="text-[11px] font-display font-semibold text-neutral-900 leading-snug">
                                    {cust.topInterest.title}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-neutral-400">No tracked interest records</div>
                            )}
                            <div className="text-[11px] text-neutral-700">
                              {cust.preferredLocations.length > 0
                                ? cust.preferredLocations.slice(0, 3).join(', ')
                                : 'Any Kolkata locality'}
                              {' · '}
                              {cust.preferredBhk.length > 0
                                ? cust.preferredBhk.join(', ')
                                : 'All BHK'}
                            </div>
                            {(cust.budgetMin || cust.budgetMax) && (
                              <div className="text-[11px] font-mono tabular-nums text-emerald-700 font-semibold">
                                {formatIndianPrice(cust.budgetMin)} – {formatIndianPrice(cust.budgetMax)}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 max-w-xs space-y-2">
                          {cust.nextBestAction && (
                            <div className="p-2 rounded-lg border border-neutral-200 bg-neutral-50 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-display font-semibold border ${
                                    cust.nextBestAction.priority === 'HIGH'
                                      ? 'bg-[#FFF5EE] text-[#C84327] border-[rgba(232,93,63,0.3)]'
                                      : cust.nextBestAction.priority === 'MEDIUM'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-white text-neutral-700 border-neutral-200'
                                  }`}
                                >
                                  {cust.nextBestAction.priority}
                                </span>
                                <span className="font-display font-semibold text-[11px] text-neutral-900">
                                  {cust.nextBestAction.title}
                                </span>
                              </div>
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1">
                            {cust.evidenceIndicators.slice(0, 3).map((ind, idx) => (
                              <span
                                key={idx}
                                title={ind.detail}
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-display font-medium ${
                                  ind.tone === 'emerald'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : ind.tone === 'amber'
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                                }`}
                              >
                                {ind.label}
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 tabular-nums">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <MessageSquare className="w-3.5 h-3.5 text-neutral-500" />
                              <span className="font-semibold text-neutral-900">
                                {cust.enquiryCount}
                              </span>{' '}
                              enquir{cust.enquiryCount === 1 ? 'y' : 'ies'}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                              <span className="font-semibold text-neutral-900">
                                {cust.siteVisitCount}
                              </span>{' '}
                              site visit{cust.siteVisitCount === 1 ? '' : 's'}
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <Link
                            href={`/admin/intelligence/customers/${cust.id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-display font-semibold hover:bg-neutral-800 transition-colors whitespace-nowrap"
                          >
                            Customer 360
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {customerTotal > DIRECTORY_PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-neutral-200 flex items-center justify-between gap-3 text-xs font-body text-neutral-600">
                <span className="tabular-nums">
                  Showing {customerPage * DIRECTORY_PAGE_SIZE + 1}–
                  {Math.min((customerPage + 1) * DIRECTORY_PAGE_SIZE, customerTotal)} of{' '}
                  {customerTotal} customers (Page {customerPage + 1} of {customerTotalPages})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={customerPage === 0 || loading}
                    onClick={() => setCustomerPage((p) => Math.max(0, p - 1))}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white font-display font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={customerPage + 1 >= customerTotalPages || loading}
                    onClick={() => setCustomerPage((p) => Math.min(customerTotalPages - 1, p + 1))}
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

      {/* TAB 3: FIRST-PARTY VISITORS & SESSIONS */}
      {activeTab === 'VISITORS' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
            <div className="text-xs text-neutral-600">
              Showing first-party browser visitors (`gh_visitor_id`) and their discovery sessions.
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-display font-medium text-neutral-800 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyAnonymous}
                onChange={(e) => setOnlyAnonymous(e.target.checked)}
                className="rounded border-neutral-300"
              />
              Show Only Unauthenticated Anonymous Visitors
            </label>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                    <th className="py-3 px-4">Visitor ID</th>
                    <th className="py-3 px-4">Identity Status</th>
                    <th className="py-3 px-4">First-Touch Attribution</th>
                    <th className="py-3 px-4">Device & Browser</th>
                    <th className="py-3 px-4">Sessions & Activity</th>
                    <th className="py-3 px-4 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 text-xs">
                  {visitors.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-neutral-500">
                        No visitors recorded yet.
                      </td>
                    </tr>
                  ) : (
                    visitors.map((v) => (
                      <tr key={v.id} className="hover:bg-neutral-50/80">
                        <td className="py-3 px-4 font-mono text-[11px] text-neutral-800">
                          {v.id}
                        </td>
                        <td className="py-3 px-4">
                          {v.customerId ? (
                            <Link
                              href={`/admin/intelligence/customers/${v.customerId}`}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-display font-semibold hover:bg-emerald-100"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              Linked Customer ({v.customerId.slice(0, 8)}…)
                            </Link>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-neutral-100 text-neutral-700 text-[11px] font-display">
                              Anonymous Visitor
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-[11px] text-neutral-800">
                            {v.firstUtmSource || 'direct'} / {v.firstUtmMedium || 'none'}
                          </div>
                          <div className="text-neutral-400 text-[11px]">
                            Landing: {v.firstLandingPath || '/'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-medium text-neutral-800">{v.deviceClass}</span> ·{' '}
                          <span className="text-neutral-500">{v.browserFamily || 'Browser'}</span>
                        </td>
                        <td className="py-3 px-4">
                          <div>{v.sessionCount} session(s)</div>
                          <div className="text-neutral-400 text-[11px]">
                            Last seen: {new Date(v.lastSeenAt).toLocaleString('en-IN')}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleInspectVisitor(v.id)}
                            className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:border-neutral-900 text-xs font-display font-semibold text-neutral-800 cursor-pointer"
                          >
                            View Timeline
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {visitorTotal > DIRECTORY_PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-neutral-200 flex items-center justify-between gap-3 text-xs font-body text-neutral-600">
                <span className="tabular-nums">
                  Showing {visitorPage * DIRECTORY_PAGE_SIZE + 1}–
                  {Math.min((visitorPage + 1) * DIRECTORY_PAGE_SIZE, visitorTotal)} of{' '}
                  {visitorTotal} visitors (Page {visitorPage + 1} of {visitorTotalPages})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={visitorPage === 0 || loading}
                    onClick={() => setVisitorPage((p) => Math.max(0, p - 1))}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white font-display font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={visitorPage + 1 >= visitorTotalPages || loading}
                    onClick={() => setVisitorPage((p) => Math.min(visitorTotalPages - 1, p + 1))}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-neutral-300 bg-white font-display font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Visitor Detail Modal */}
          {selectedVisitorId && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-end">
              <div className="bg-white w-full max-w-2xl h-full overflow-y-auto p-6 shadow-2xl space-y-6">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
                  <div>
                    <h3 className="text-base font-display font-bold text-neutral-900">
                      Visitor Session & Event Timeline
                    </h3>
                    <p className="text-xs font-mono text-neutral-500">{selectedVisitorId}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVisitorId(null);
                      setVisitorDetail(null);
                      setVisitorLocationHistory(null);
                    }}
                    className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {loadingVisitorDetail || !visitorDetail ? (
                  <div className="py-12 text-center text-xs text-neutral-500">
                    Loading visitor sessions and events...
                  </div>
                ) : (
                  <div className="space-y-6">
                    {visitorDetail.linkedCustomer && (
                      <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                        <div>
                          <div className="text-xs font-display font-bold text-emerald-900">
                            OTP-Linked to Customer: {visitorDetail.linkedCustomer.name}
                          </div>
                          <div className="text-xs text-emerald-700 font-mono">
                            {visitorDetail.linkedCustomer.phoneMasked}
                          </div>
                        </div>
                        <Link
                          href={`/admin/intelligence/customers/${visitorDetail.linkedCustomer.id}`}
                          className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-display font-semibold"
                        >
                          Open Customer 360
                        </Link>
                      </div>
                    )}

                    {/* Permission-Safe Visitor Location Intelligence Summary */}
                    {visitorLocationHistory && (
                      <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#E85D3F]" />
                            Location Intelligence Summary
                          </h4>
                          <span className="text-[11px] font-display font-semibold px-2 py-0.5 rounded bg-white border border-neutral-200 text-neutral-700">
                            GPS Consent: {visitorLocationHistory.consent?.status || 'NOT_ASKED'}
                          </span>
                        </div>

                        {visitorLocationHistory.observations.length === 0 ? (
                          <p className="text-xs text-neutral-500">
                            No geographic origin or GPS observations recorded for this visitor.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <div className="text-[11px] text-neutral-500">Latest Observed Origin</div>
                              <div className="font-medium text-neutral-900">
                                {[
                                  visitorLocationHistory.observations[0].city,
                                  visitorLocationHistory.observations[0].regionName,
                                  visitorLocationHistory.observations[0].countryName,
                                ]
                                  .filter(Boolean)
                                  .join(', ') || 'Unavailable'}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-neutral-500">Nearest Kolkata Corridor</div>
                              <div className="font-medium text-neutral-900">
                                {visitorLocationHistory.observations[0].nearestLocationName
                                  ? `${visitorLocationHistory.observations[0].nearestLocationName}${
                                      visitorLocationHistory.observations[0].nearestDistanceKm !== null
                                        ? ` (${visitorLocationHistory.observations[0].nearestDistanceKm.toFixed(1)} km)`
                                        : ''
                                    }`
                                  : 'Not mapped'}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-neutral-500">Observations Recorded</div>
                              <div className="font-medium text-neutral-900 tabular-nums">
                                {visitorLocationHistory.observations.length} observation(s)
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-neutral-500">Precise GPS Access</div>
                              {visitorLocationHistory.canViewPreciseCoordinates ? (
                                <div className="font-mono text-[11px] text-neutral-800">
                                  {visitorLocationHistory.observations[0].preciseLatitude !== null &&
                                  visitorLocationHistory.observations[0].preciseLongitude !== null
                                    ? `${visitorLocationHistory.observations[0].preciseLatitude.toFixed(4)}, ${visitorLocationHistory.observations[0].preciseLongitude.toFixed(4)}`
                                    : 'No active precise GPS'}
                                </div>
                              ) : (
                                <div className="text-[11px] text-amber-700 font-medium inline-flex items-center gap-1">
                                  <Lock className="w-3 h-3" />
                                  Redacted for Role
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500 mb-2">
                        Recorded Sessions ({visitorDetail.sessions.length})
                      </h4>
                      <div className="space-y-2">
                        {visitorDetail.sessions.map((s) => (
                          <div
                            key={s.id}
                            className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs flex items-center justify-between"
                          >
                            <div>
                              <div className="font-mono font-semibold text-neutral-800">
                                {s.id}
                              </div>
                              <div className="text-neutral-500">
                                Entry: {s.entryPath || '/'} → Exit: {s.exitPath || '/'}
                              </div>
                            </div>
                            <div className="text-right text-neutral-600">
                              <div>
                                {s.pageViewCount} page views · {s.eventCount} events
                              </div>
                              <div className="text-[11px] text-neutral-400">
                                {new Date(s.startedAt).toLocaleString('en-IN')}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500 mb-2">
                        Chronological Behavioral Events ({visitorDetail.events.length})
                      </h4>
                      <div className="space-y-2.5">
                        {visitorDetail.events.map((ev) => (
                          <div
                            key={ev.id}
                            className="p-3 rounded-lg border border-neutral-200 text-xs flex items-start justify-between gap-4"
                          >
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded bg-neutral-100 font-mono text-[10px] font-semibold text-neutral-800">
                                {ev.eventType}
                              </span>
                              <div className="mt-1 font-medium text-neutral-900">
                                {ev.pageTitle || ev.entitySlug || ev.pagePath}
                              </div>
                              {ev.areaBasis && (
                                <div className="text-[11px] text-emerald-700 font-mono mt-0.5">
                                  Area Basis: {ev.areaBasis}
                                </div>
                              )}
                            </div>
                            <div className="text-right text-[11px] text-neutral-400 shrink-0">
                              {new Date(ev.occurredAt).toLocaleString('en-IN')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}

export default function AdminVisitorCustomer360Page() {
  return (
    <Suspense fallback={<AdminLoadingState message="Loading Intelligence Workspace..." />}>
      <AdminVisitorCustomer360Content />
    </Suspense>
  );
}
