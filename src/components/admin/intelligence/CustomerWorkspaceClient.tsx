'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { IntelligenceWorkspaceNav } from './IntelligenceWorkspaceNav';
import { useIntelligenceCache } from './IntelligenceCacheContext';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import type { Customer360ProfileDto } from '@/src/domain/visitorIntelligence/entities';
import {
  CUSTOMER_WORKSPACE_TABS,
  type CustomerWorkspaceTabId,
} from './CustomerWorkspaceShared';
import {
  CustomerIntentTab,
  CustomerOverviewTab,
} from './CustomerOverviewAndIntentTabs';
import {
  CustomerEnquiriesTab,
  CustomerLocationTab,
  CustomerShortlistsTab,
  CustomerTimelineTab,
} from './CustomerTimelineAndCrmTabs';

const VALID_TABS = new Set<CustomerWorkspaceTabId>(CUSTOMER_WORKSPACE_TABS.map((t) => t.id));

export function CustomerWorkspaceClient({ customerId }: { customerId: string }) {
  const { invalidateCustomerIntelligence, invalidateLocationIntelligence } = useIntelligenceCache();
  const [activeTab, setActiveTab] = useState<CustomerWorkspaceTabId>('overview');
  const [profile, setProfile] = useState<Customer360ProfileDto | null>(null);
  const [timelineCategory, setTimelineCategory] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadingMoreTimeline, setLoadingMoreTimeline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawTab = new URLSearchParams(window.location.search).get('tab');
    if (rawTab && VALID_TABS.has(rawTab as CustomerWorkspaceTabId)) {
      setActiveTab(rawTab as CustomerWorkspaceTabId);
    }
  }, []);

  const handleSelectTab = useCallback((tab: CustomerWorkspaceTabId) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(
        `/api/admin/customer-intelligence/customers/${encodeURIComponent(
          customerId
        )}?category=${encodeURIComponent(timelineCategory)}`,
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        }
      );

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Customer 360 profile not found');
      }

      const json = await res.json();
      setProfile(json.data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Customer 360 profile');
    } finally {
      setLoading(false);
    }
  }, [customerId, timelineCategory]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleLoadMoreTimeline = async () => {
    if (!profile?.timelineNextCursor || loadingMoreTimeline) return;
    setLoadingMoreTimeline(true);
    try {
      const res = await fetch(
        `/api/admin/customer-intelligence/customers/${encodeURIComponent(
          customerId
        )}?category=${encodeURIComponent(timelineCategory)}&timelineCursor=${encodeURIComponent(
          profile.timelineNextCursor
        )}`,
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const json = await res.json();
      const nextPage: Customer360ProfileDto | undefined = json?.data;
      if (!nextPage) return;

      setProfile((prev) => {
        if (!prev) return nextPage;
        const seenIds = new Set(prev.timeline.map((t) => t.id));
        const merged = [
          ...prev.timeline,
          ...(nextPage.timeline || []).filter((t) => !seenIds.has(t.id)),
        ];
        return {
          ...prev,
          timeline: merged,
          timelineNextCursor: nextPage.timelineNextCursor ?? null,
          timelineHasMore: Boolean(nextPage.timelineHasMore),
        };
      });
    } finally {
      setLoadingMoreTimeline(false);
    }
  };

  if (loading && !profile) {
    return <AdminLoadingState message="Loading Customer 360 Profile & Buying Intelligence..." />;
  }

  if (error || !profile) {
    return (
      <AdminErrorState
        title="Customer 360 Unavailable"
        error={error || 'Customer not found'}
        onRetry={loadProfile}
      />
    );
  }

  const { customer, summaryCounts, attribution } = profile;
  const activeInterestsCount =
    summaryCounts.activeInterests ??
    (profile.interests ? profile.interests.filter((i) => i.status === 'ACTIVE').length : 0);

  return (
    <div className="space-y-6 pb-20">
      <div>
        <AdminPageHeader
          title={customer.name}
          description={`OTP-Authenticated Customer 360 Workspace · ID: ${customer.id}`}
          breadcrumbs={[
            { label: 'Admin', href: '/admin' },
            { label: 'Intelligence', href: '/admin/intelligence' },
            { label: 'Customers 360', href: '/admin/intelligence/customers?tab=CUSTOMERS' },
            { label: customer.name },
          ]}
          secondaryActions={[
            {
              label: 'Back to Customers 360',
              href: '/admin/intelligence/customers?tab=CUSTOMERS',
              icon: <ArrowLeft className="w-3.5 h-3.5" />,
            },
          ]}
        />
        <IntelligenceWorkspaceNav activeSection="customers" />
      </div>

      {customer.piiRedacted && (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-display font-medium">
          <Lock className="w-3.5 h-3.5" />
          PII Redacted for Role
        </div>
      )}

      {/* Customer Identity & Summary KPI Strip */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-neutral-100 pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3 text-xs font-body text-neutral-700">
              <span className="inline-flex items-center gap-1 font-display font-semibold text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                OTP-Verified ({customer.status})
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-neutral-800">
                <Phone className="w-3.5 h-3.5 text-neutral-500" />
                {customer.phone || 'No mobile'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-neutral-800">
                <Mail className="w-3.5 h-3.5 text-neutral-500" />
                {customer.email}
              </span>
            </div>

            <div className="text-xs font-body text-neutral-500 flex flex-wrap items-center gap-2 tabular-nums">
              <span>
                First seen:{' '}
                <strong className="text-neutral-700 font-mono">
                  {new Date(attribution.firstTouch.firstSeenAt).toLocaleString('en-IN')}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Last active:{' '}
                <strong className="text-neutral-700 font-mono">
                  {new Date(customer.lastActiveAt).toLocaleString('en-IN')}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                First touch:{' '}
                <strong className="font-mono text-neutral-800">
                  {attribution.firstTouch.utmSource || 'direct'} /{' '}
                  {attribution.firstTouch.utmMedium || 'none'}
                </strong>
              </span>
            </div>
          </div>

          {profile.nextBestActions?.[0] && (
            <button
              type="button"
              onClick={() => handleSelectTab(profile.nextBestActions![0].targetTab)}
              className="px-3.5 py-2 rounded-lg bg-[#FFF5EE] border border-[rgba(232,93,63,0.3)] text-left cursor-pointer hover:bg-[#FFECE0] transition-colors shrink-0"
            >
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-[#C84327]">
                Top Recommended Action
              </div>
              <div className="text-xs font-display font-bold text-neutral-900 mt-0.5">
                {profile.nextBestActions[0].title}
              </div>
            </button>
          )}
        </div>

        {/* Tabular KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-3">
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Active Interests
            </div>
            <div className="text-lg font-display font-bold text-[#E85D3F] tabular-nums">
              {activeInterestsCount}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Sessions
            </div>
            <div className="text-lg font-display font-bold text-neutral-900 tabular-nums">
              {summaryCounts.sessions}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Property Views
            </div>
            <div className="text-lg font-display font-bold text-neutral-900 tabular-nums">
              {summaryCounts.propertyViews}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Searches
            </div>
            <div className="text-lg font-display font-bold text-neutral-900 tabular-nums">
              {summaryCounts.searchesAndFilters}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Comparisons
            </div>
            <div className="text-lg font-display font-bold text-neutral-900 tabular-nums">
              {summaryCounts.comparisons}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Saved Homes
            </div>
            <div className="text-lg font-display font-bold text-amber-700 tabular-nums">
              {summaryCounts.savedItems}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            <div className="text-[10px] font-display font-semibold uppercase text-neutral-500">
              Watched
            </div>
            <div className="text-lg font-display font-bold text-amber-700 tabular-nums">
              {summaryCounts.watchedProjects + summaryCounts.watchedLocations}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
            <div className="text-[10px] font-display font-semibold uppercase text-emerald-700">
              Verified Enquiries
            </div>
            <div className="text-lg font-display font-bold text-emerald-900 tabular-nums">
              {summaryCounts.verifiedEnquiries}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
            <div className="text-[10px] font-display font-semibold uppercase text-emerald-700">
              Site Visits
            </div>
            <div className="text-lg font-display font-bold text-emerald-900 tabular-nums">
              {summaryCounts.siteVisits}
            </div>
          </div>
        </div>
      </div>

      {/* Six-Tab Workspace Navigation */}
      <div
        role="tablist"
        aria-label="Customer 360 Sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-neutral-200"
      >
        {CUSTOMER_WORKSPACE_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          let countSuffix = '';
          if (tab.id === 'intent') countSuffix = ` (${profile.interests?.length ?? 0})`;
          else if (tab.id === 'timeline') countSuffix = ` (${profile.timeline.length})`;
          else if (tab.id === 'enquiries')
            countSuffix = ` (${profile.verifiedEnquiries.length + profile.siteVisits.length})`;
          else if (tab.id === 'shortlists')
            countSuffix = ` (${profile.savedItems.length + profile.watchedProjects.length + profile.watchedLocations.length})`;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`customer-tab-${tab.id}`}
              onClick={() => handleSelectTab(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-display font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#111111] text-white'
                  : 'bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900'
              }`}
            >
              {tab.label}
              {countSuffix}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'overview' && (
        <CustomerOverviewTab profile={profile} onJumpToTab={handleSelectTab} />
      )}
      {activeTab === 'intent' && (
        <CustomerIntentTab
          customerId={customerId}
          profile={profile}
          onMutated={async () => {
            invalidateCustomerIntelligence();
            invalidateLocationIntelligence();
            await loadProfile();
          }}
        />
      )}
      {activeTab === 'timeline' && (
        <CustomerTimelineTab
          profile={profile}
          timelineCategory={timelineCategory}
          onSelectCategory={setTimelineCategory}
          onLoadMore={handleLoadMoreTimeline}
          loadingMore={loadingMoreTimeline}
        />
      )}
      {activeTab === 'enquiries' && <CustomerEnquiriesTab profile={profile} />}
      {activeTab === 'shortlists' && <CustomerShortlistsTab profile={profile} />}
      {activeTab === 'location' && <CustomerLocationTab profile={profile} />}
    </div>
  );
}
