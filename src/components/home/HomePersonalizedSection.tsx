'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { History, Bookmark, Sliders, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useCustomerAuth } from '../customer/CustomerAuthContext';
import { loadCustomerRecentlyViewed } from '../customer/customerDiscoveryCache';
import { RecentlyViewedDto, SavedItemDto } from '@/src/domain/customer/entities';
import { SkeletonBox, SkeletonRegion } from '../common/Skeleton';

export function HomePersonalizedSection() {
  const { customer, loading: authLoading, openAuthModal } = useCustomerAuth();
  const [recentItems, setRecentItems] = useState<RecentlyViewedDto[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItemDto[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [loadedCustomerId, setLoadedCustomerId] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) {
      setRecentItems([]);
      setSavedItems([]);
      setLoadedCustomerId(null);
      setDataLoading(false);
      return;
    }

    const activeCustomerId = customer.id;
    let isMounted = true;

    async function loadCustomerHistory() {
      try {
        setDataLoading(true);
        const [recentData, savedRes] = await Promise.all([
          loadCustomerRecentlyViewed(activeCustomerId),
          fetch('/api/customer/saved'),
        ]);

        if (isMounted) {
          setRecentItems(recentData || []);
        }
        if (savedRes.ok && isMounted) {
          const sData = await savedRes.json();
          setSavedItems(sData.items || []);
        }
      } catch {
        // Silently fallback
      } finally {
        if (isMounted) {
          setLoadedCustomerId(activeCustomerId);
          setDataLoading(false);
        }
      }
    }

    loadCustomerHistory();
    return () => {
      isMounted = false;
    };
  }, [customer]);

  // 1. Auth Resolution Loading State — matches compact banner geometry to avoid flashing anonymous login CTA
  if (authLoading) {
    return (
      <SkeletonRegion
        label="Checking personalization status"
        delayedFade
        className="py-12 bg-white border-b border-[rgba(17,17,17,0.08)]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-[#FAFAF8] border border-[rgba(17,17,17,0.06)] rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 w-full sm:w-auto">
              <SkeletonBox className="w-11 h-11 rounded-lg hidden sm:block shrink-0" />
              <div className="space-y-2 flex-1 sm:w-80">
                <SkeletonBox className="h-5 w-56 max-w-full rounded-md" />
                <SkeletonBox tone="subtle" className="h-4 w-72 max-w-full rounded-xs" />
              </div>
            </div>
            <SkeletonBox className="h-5 w-40 rounded-xs shrink-0" />
          </div>
        </div>
      </SkeletonRegion>
    );
  }

  const isFetchingCustomerData = Boolean(customer) && (dataLoading || loadedCustomerId !== customer?.id);

  // 2. Signed-in Customer Data Loading State — reserves 4-card grid geometry cleanly
  if (customer && isFetchingCustomerData) {
    return (
      <SkeletonRegion
        label="Loading your personalized homes"
        delayedFade
        className="py-16 sm:py-20 bg-white border-b border-[rgba(17,17,17,0.08)]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="space-y-2">
              <SkeletonBox className="h-3.5 w-36 rounded-xs" />
              <SkeletonBox className="h-8 w-64 rounded-lg" />
              <SkeletonBox tone="subtle" className="h-4 w-80 max-w-full rounded-md" />
            </div>
            <div className="flex items-center gap-4">
              <SkeletonBox tone="subtle" className="h-4 w-20 rounded-xs" />
              <SkeletonBox tone="subtle" className="h-4 w-16 rounded-xs" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="bg-[#FAFAF8] border border-[rgba(17,17,17,0.06)] rounded-lg p-5 flex flex-col justify-between min-h-[208px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <SkeletonBox tone="subtle" className="h-3 w-24 rounded-xs" />
                    <SkeletonBox tone="subtle" className="h-3.5 w-3.5 rounded-xs" />
                  </div>
                  <SkeletonBox className="h-5 w-4/5 rounded-md" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-1/2 mt-1.5 rounded-xs" />
                  <SkeletonBox className="h-5 w-28 mt-4 rounded-md" />
                </div>
                <div className="mt-5 pt-4 border-t border-slate-200/60">
                  <SkeletonBox tone="subtle" className="h-8 w-full rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </SkeletonRegion>
    );
  }

  // 3. Logged-in State with Activity (Recently Viewed or Saved Items)
  if (customer && (recentItems.length > 0 || savedItems.length > 0)) {
    const hasRecent = recentItems.length > 0;
    const displayCards = hasRecent
      ? recentItems.slice(0, 4).map((item) => ({
          id: item.id,
          badgeText: `Viewed ${item.viewCount} ${item.viewCount === 1 ? 'time' : 'times'}`,
          kind: 'RECENT' as const,
          resource: item.resource,
        }))
      : savedItems.slice(0, 4).map((item) => ({
          id: item.id,
          badgeText: 'Saved Home',
          kind: 'SAVED' as const,
          resource: item.resource,
        }));

    return (
      <section className="py-16 sm:py-20 bg-white border-b border-[rgba(17,17,17,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <span className="text-xs uppercase tracking-widest text-[#E85D3F] font-semibold font-display">
                Welcome Back, {customer.name.split(' ')[0]}
              </span>
              <h2 className="text-3xl font-display font-extrabold text-[#111111] tracking-tight mt-1">
                Continue Exploring
              </h2>
              <p className="text-sm text-slate-500 font-body mt-2">
                Pick up where you left off with your recently viewed properties and saved homes.
              </p>
            </div>

            <div className="flex items-center gap-4 font-display text-xs">
              <Link
                href="/account/saved"
                prefetch={false}
                className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#111111] font-semibold"
              >
                <Bookmark className="w-4 h-4 text-[#E85D3F]" />
                <span>Saved ({savedItems.length})</span>
              </Link>
              <span className="text-slate-300">·</span>
              <Link
                href="/account/recently-viewed"
                prefetch={false}
                className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#111111] font-semibold"
              >
                <History className="w-4 h-4 text-slate-400" />
                <span>History</span>
              </Link>
            </div>
          </div>

          {/* Grid of Recent/Saved */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {displayCards.map((card) => (
              <div
                key={card.id}
                className="bg-[#FAFAF8] border border-[rgba(17,17,17,0.06)] rounded-lg p-5 flex flex-col justify-between hover:shadow-md transition-shadow min-h-[208px]"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-display font-semibold mb-3 uppercase tracking-wider">
                    <span>{card.badgeText}</span>
                    {card.kind === 'SAVED' ? (
                      <Bookmark className="w-3.5 h-3.5 text-[#E85D3F]" />
                    ) : (
                      <History className="w-3.5 h-3.5" />
                    )}
                  </div>

                  <h3 className="text-base font-display font-bold text-[#111111] line-clamp-1">
                    {card.resource.title}
                  </h3>

                  <p className="text-xs text-slate-500 font-body mt-1">
                    {card.resource.locationName || 'Kolkata'}
                  </p>

                  <div className="mt-4 text-base font-display font-bold text-[#E85D3F]">
                    {card.resource.priceDisplay || 'Price on Request'}
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-200/60">
                  <Link
                    href={card.resource.url}
                    prefetch={false}
                    className="w-full py-2 px-3 bg-white hover:bg-slate-100 text-[#111111] border border-slate-200 text-xs font-semibold rounded font-display flex items-center justify-center gap-1 transition-colors"
                  >
                    <span>View Property</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // 4. Signed-in Empty State — routes directly to customer preferences (never triggers login modal)
  if (customer) {
    return (
      <section className="py-12 bg-white border-b border-[rgba(17,17,17,0.08)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-[#FAFAF8] border border-[rgba(17,17,17,0.06)] rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="bg-[#E85D3F]/10 p-3 rounded-lg text-[#E85D3F] hidden sm:block">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-display font-bold text-[#111111]">
                  Tailor your Kolkata discovery, {customer.name.split(' ')[0]}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 font-body mt-1">
                  Save your preferred budget and neighbourhoods to track projects and get relevant alerts.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-5 shrink-0">
              <Link
                href="/account/preferences"
                prefetch={false}
                className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider text-[#E85D3F] hover:text-[#D54D30]"
              >
                <span>Manage Preferences</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // 5. Anonymous: Subtle inline Preferences CTA
  return (
    <section className="py-12 bg-white border-b border-[rgba(17,17,17,0.08)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#FAFAF8] border border-[rgba(17,17,17,0.06)] rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="bg-[#E85D3F]/10 p-3 rounded-lg text-[#E85D3F] hidden sm:block">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-display font-bold text-[#111111]">
                Want personalized search results?
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 font-body mt-1">
                Set your budget and preferred Kolkata neighbourhoods to customize your discovery.
              </p>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider text-[#E85D3F] hover:text-[#D54D30] cursor-pointer"
            >
              <span>Set Your Preferences</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
