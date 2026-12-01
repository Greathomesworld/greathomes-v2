import React from 'react';
import { SkeletonBox, SkeletonRegion } from '@/src/components/common/Skeleton';

/**
 * Saved Homes filter bar + 6-card responsive grid matching app/account/saved/page.tsx.
 */
export function SavedHomesBodySkeleton({ cardCount = 6 }: { cardCount?: number }) {
  return (
    <div aria-hidden="true">
      {/* Filter Tabs & Count Row */}
      <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
        <div className="flex flex-wrap gap-2">
          {['w-28', 'w-24', 'w-20', 'w-22'].map((widthClass, idx) => (
            <SkeletonBox
              key={idx}
              tone={idx === 0 ? 'default' : 'subtle'}
              className={`h-8 ${widthClass} rounded-md ${
                idx > 0 ? 'border border-[#E6E2DC]' : ''
              }`}
            />
          ))}
        </div>
        <SkeletonBox tone="subtle" className="h-4 w-24 rounded-xs" />
      </div>

      {/* Saved Property Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {Array.from({ length: cardCount }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs flex flex-col justify-between"
          >
            <div>
              {/* 16:10 Thumbnail */}
              <div className="relative aspect-16/10 bg-[#F2EEE7] p-3 flex items-start justify-between">
                <SkeletonBox tone="default" className="h-6 w-24 rounded" />
                <SkeletonBox tone="default" className="h-7 w-7 rounded-md" />
              </div>

              {/* Card Body */}
              <div className="p-5 space-y-3">
                <div className="space-y-1.5">
                  <SkeletonBox tone="default" className="h-5 w-4/5 rounded-sm" />
                  <SkeletonBox tone="subtle" className="h-3.5 w-3/5 rounded-xs" />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <div className="space-y-1.5">
                    <SkeletonBox tone="subtle" className="h-3 w-10 rounded-xs" />
                    <SkeletonBox tone="default" className="h-5 w-24 rounded-sm" />
                  </div>
                  <SkeletonBox tone="subtle" className="h-3.5 w-20 rounded-xs" />
                </div>
              </div>
            </div>

            {/* Card Footer CTA */}
            <div className="px-5 pb-5 pt-0">
              <SkeletonBox tone="subtle" className="h-8 w-full rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SavedHomesSkeleton({ cardCount = 6 }: { cardCount?: number }) {
  return (
    <SkeletonRegion label="Loading saved homes" delayedFade>
      <SavedHomesBodySkeleton cardCount={cardCount} />
    </SkeletonRegion>
  );
}

/**
 * Recently Viewed rows container matching app/account/recently-viewed/page.tsx.
 */
export function RecentlyViewedListSkeleton({
  rowCount = 4,
  withRegion = false,
}: {
  rowCount?: number;
  withRegion?: boolean;
}) {
  const list = (
    <div
      aria-hidden="true"
      className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden shadow-xs"
    >
      {Array.from({ length: rowCount }).map((_, idx) => (
        <div
          key={idx}
          className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <SkeletonBox
              tone="default"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBox tone="subtle" className="h-3 w-36 rounded-xs" />
              <SkeletonBox tone="default" className="h-5 w-52 max-w-full rounded-sm" />
              <SkeletonBox tone="subtle" className="h-3.5 w-40 rounded-xs" />
              <SkeletonBox tone="default" className="h-4 w-24 rounded-xs pt-0.5" />
            </div>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-0 border-slate-100">
            <SkeletonBox tone="subtle" className="h-3.5 w-14 rounded-xs" />
            <SkeletonBox tone="default" className="h-7 w-18 rounded" />
          </div>
        </div>
      ))}
    </div>
  );

  if (!withRegion) return list;

  return (
    <SkeletonRegion label="Loading recently viewed properties" delayedFade>
      {list}
    </SkeletonRegion>
  );
}

export function RecentlyViewedPageBodySkeleton({ rowCount = 4 }: { rowCount?: number }) {
  return (
    <div aria-hidden="true">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="space-y-1.5">
          <SkeletonBox tone="default" className="h-7 w-56 sm:w-64 rounded-md" />
          <SkeletonBox tone="subtle" className="h-3.5 w-72 max-w-full rounded-xs" />
        </div>
        <SkeletonBox
          tone="subtle"
          className="h-8 w-28 rounded-md border border-slate-200 shrink-0"
        />
      </div>
      <RecentlyViewedListSkeleton rowCount={rowCount} />
    </div>
  );
}

export function RecentlyViewedPageSkeleton({ rowCount = 4 }: { rowCount?: number }) {
  return (
    <SkeletonRegion label="Loading recently viewed properties" delayedFade>
      <RecentlyViewedPageBodySkeleton rowCount={rowCount} />
    </SkeletonRegion>
  );
}

/**
 * Customer Enquiries list matching CustomerEnquiriesView.tsx.
 */
export function EnquiriesListSkeleton({
  rowCount = 3,
  withRegion = false,
}: {
  rowCount?: number;
  withRegion?: boolean;
}) {
  const list = (
    <div aria-hidden="true" className="space-y-4">
      {Array.from({ length: rowCount }).map((_, idx) => (
        <div
          key={idx}
          className="p-5 rounded-2xl bg-white border border-[var(--color-border)] shadow-2xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--color-border)]/60 pb-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <SkeletonBox tone="default" className="h-3 w-28 rounded-xs" />
                <SkeletonBox tone="subtle" className="h-3 w-20 rounded-xs" />
              </div>
              <SkeletonBox tone="default" className="h-5 w-52 sm:w-64 rounded-sm" />
            </div>
            <SkeletonBox tone="subtle" className="h-7 w-28 rounded-full shrink-0" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((col) => (
              <div key={col} className="space-y-1.5">
                <SkeletonBox tone="subtle" className="h-2.5 w-16 rounded-xs" />
                <SkeletonBox tone="default" className="h-4 w-24 rounded-xs" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  if (!withRegion) return list;

  return (
    <SkeletonRegion label="Loading your enquiries" delayedFade>
      {list}
    </SkeletonRegion>
  );
}

export function EnquiriesPageBodySkeleton({ rowCount = 3 }: { rowCount?: number }) {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div className="space-y-1.5">
          <SkeletonBox tone="default" className="h-8 w-40 rounded-md" />
          <SkeletonBox tone="subtle" className="h-3.5 w-72 max-w-full rounded-xs" />
        </div>
        <SkeletonBox
          tone="subtle"
          className="h-9 w-44 rounded-xl border border-[var(--color-border)] shrink-0"
        />
      </div>
      <EnquiriesListSkeleton rowCount={rowCount} />
    </div>
  );
}

export function EnquiriesPageSkeleton({ rowCount = 3 }: { rowCount?: number }) {
  return (
    <SkeletonRegion label="Loading your enquiries" delayedFade>
      <EnquiriesPageBodySkeleton rowCount={rowCount} />
    </SkeletonRegion>
  );
}

/**
 * Customer Site Visits list matching CustomerSiteVisitsView.tsx.
 */
export function SiteVisitsListSkeleton({
  rowCount = 3,
  withRegion = false,
}: {
  rowCount?: number;
  withRegion?: boolean;
}) {
  const list = (
    <div aria-hidden="true" className="space-y-4">
      {Array.from({ length: rowCount }).map((_, idx) => (
        <div
          key={idx}
          className="p-5 rounded-2xl bg-white border border-[var(--color-border)] shadow-2xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--color-border)]/60 pb-3">
            <div className="space-y-1.5">
              <SkeletonBox tone="default" className="h-3 w-28 rounded-xs" />
              <SkeletonBox tone="default" className="h-5 w-52 sm:w-64 rounded-sm" />
            </div>
            <SkeletonBox tone="subtle" className="h-7 w-28 rounded-full shrink-0" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[1, 2, 3].map((col) => (
              <div key={col} className="space-y-1.5">
                <SkeletonBox tone="subtle" className="h-2.5 w-20 rounded-xs" />
                <SkeletonBox tone="default" className="h-4 w-28 rounded-xs" />
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--color-border)]/60">
            <SkeletonBox tone="subtle" className="h-3.5 w-64 max-w-full rounded-xs" />
            <div className="flex items-center gap-2 shrink-0">
              <SkeletonBox
                tone="subtle"
                className="h-8 w-24 rounded-lg border border-[var(--color-border)]"
              />
              <SkeletonBox tone="subtle" className="h-8 w-20 rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!withRegion) return list;

  return (
    <SkeletonRegion label="Loading your site visits" delayedFade>
      {list}
    </SkeletonRegion>
  );
}

export function SiteVisitsPageBodySkeleton({ rowCount = 3 }: { rowCount?: number }) {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div className="space-y-1.5">
          <SkeletonBox tone="default" className="h-8 w-44 rounded-md" />
          <SkeletonBox tone="subtle" className="h-3.5 w-72 max-w-full rounded-xs" />
        </div>
        <SkeletonBox
          tone="subtle"
          className="h-9 w-36 rounded-xl border border-[var(--color-border)] shrink-0"
        />
      </div>
      <SiteVisitsListSkeleton rowCount={rowCount} />
    </div>
  );
}

export function SiteVisitsPageSkeleton({ rowCount = 3 }: { rowCount?: number }) {
  return (
    <SkeletonRegion label="Loading your site visits" delayedFade>
      <SiteVisitsPageBodySkeleton rowCount={rowCount} />
    </SkeletonRegion>
  );
}

/**
 * Search Preferences & Alerts form skeleton matching app/account/preferences/page.tsx.
 */
export function PreferencesPageBodySkeleton() {
  return (
    <div aria-hidden="true" className="max-w-3xl">
      <div className="mb-6 space-y-2">
        <SkeletonBox tone="default" className="h-7 w-72 max-w-full rounded-md" />
        <SkeletonBox tone="subtle" className="h-3.5 w-96 max-w-full rounded-xs" />
      </div>

      <div className="space-y-8 bg-white border border-slate-200 rounded-lg p-6 sm:p-8 shadow-xs">
        {/* Preferred Search Mode */}
        <div className="space-y-2.5">
          <SkeletonBox tone="subtle" className="h-3.5 w-44 rounded-xs" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[1, 2, 3, 4].map((item) => (
              <SkeletonBox
                key={item}
                tone={item === 1 ? 'default' : 'subtle'}
                className="h-9 w-full rounded-md border border-slate-200"
              />
            ))}
          </div>
        </div>

        {/* Preferred Neighborhoods */}
        <div className="space-y-2.5">
          <SkeletonBox tone="subtle" className="h-3.5 w-52 rounded-xs" />
          <div className="flex flex-wrap gap-2">
            {['w-20', 'w-22', 'w-24', 'w-18', 'w-24', 'w-28', 'w-26', 'w-16'].map(
              (widthClass, idx) => (
                <SkeletonBox
                  key={idx}
                  tone="subtle"
                  className={`h-8 ${widthClass} rounded-md border border-slate-200`}
                />
              )
            )}
          </div>
        </div>

        {/* Preferred BHK */}
        <div className="space-y-2.5">
          <SkeletonBox tone="subtle" className="h-3.5 w-48 rounded-xs" />
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((bhk) => (
              <SkeletonBox
                key={bhk}
                tone="subtle"
                className="w-12 h-10 rounded-md border border-slate-200"
              />
            ))}
          </div>
        </div>

        {/* Budget Range */}
        <div className="space-y-2.5">
          <SkeletonBox tone="subtle" className="h-3.5 w-44 rounded-xs" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
              <SkeletonBox tone="subtle" className="h-10 w-full rounded-md border border-slate-200" />
            </div>
            <div className="space-y-1.5">
              <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
              <SkeletonBox tone="subtle" className="h-10 w-full rounded-md border border-slate-200" />
            </div>
          </div>
        </div>

        {/* Alerts & Telemetry Sections */}
        <div className="pt-6 border-t border-slate-200 space-y-4">
          <SkeletonBox tone="default" className="h-4 w-56 rounded-xs" />
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex items-start gap-3">
              <SkeletonBox tone="subtle" className="w-4 h-4 rounded-xs mt-0.5 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <SkeletonBox tone="default" className="h-4 w-40 rounded-xs" />
                <SkeletonBox tone="subtle" className="h-3 w-72 max-w-full rounded-xs" />
              </div>
            </div>
          ))}
        </div>

        {/* Submit Button */}
        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <SkeletonBox tone="default" className="h-10 w-36 rounded-md" />
        </div>
      </div>
    </div>
  );
}

export function PreferencesPageSkeleton() {
  return (
    <SkeletonRegion label="Loading preferences and alerts" delayedFade>
      <PreferencesPageBodySkeleton />
    </SkeletonRegion>
  );
}

/**
 * Inline skeleton replacing plain text while agency partner details load in ProfilePage.
 */
export function PartnerVerificationDetailsSkeleton() {
  return (
    <SkeletonRegion
      label="Loading agency verification details"
      delayedFade
      className="pt-3 border-t border-slate-100"
    >
      <div aria-hidden="true" className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SkeletonBox tone="subtle" className="h-4 w-44 rounded-xs" />
          <SkeletonBox tone="subtle" className="h-4 w-40 rounded-xs" />
          <SkeletonBox tone="subtle" className="sm:col-span-2 h-4 w-72 max-w-full rounded-xs" />
        </div>
      </div>
    </SkeletonRegion>
  );
}

/**
 * Profile Settings skeleton matching app/account/profile/page.tsx.
 */
export function ProfilePageBodySkeleton() {
  return (
    <div aria-hidden="true" className="max-w-2xl space-y-8">
      <div className="space-y-2">
        <SkeletonBox tone="default" className="h-7 w-56 rounded-md" />
        <SkeletonBox tone="subtle" className="h-3.5 w-80 max-w-full rounded-xs" />
      </div>

      {/* Account Type Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <SkeletonBox tone="default" className="w-5 h-5 rounded shrink-0" />
            <div className="space-y-1.5">
              <SkeletonBox tone="default" className="h-4 w-48 rounded-xs" />
              <SkeletonBox tone="subtle" className="h-3 w-64 max-w-full rounded-xs" />
            </div>
          </div>
          <SkeletonBox tone="subtle" className="h-6 w-28 rounded" />
        </div>
      </div>

      {/* Standard Contact Form */}
      <div className="space-y-6 bg-white border border-slate-200 rounded-lg p-6 sm:p-8 shadow-xs">
        {[1, 2, 3].map((field) => (
          <div key={field} className="space-y-1.5">
            <SkeletonBox tone="subtle" className="h-3 w-36 rounded-xs" />
            <SkeletonBox tone="subtle" className="h-10 w-full rounded-md border border-slate-200" />
            {field > 1 && <SkeletonBox tone="subtle" className="h-3 w-64 max-w-full rounded-xs" />}
          </div>
        ))}

        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <SkeletonBox tone="default" className="h-10 w-32 rounded-md" />
        </div>
      </div>
    </div>
  );
}

export function ProfilePageSkeleton() {
  return (
    <SkeletonRegion label="Loading account profile" delayedFade>
      <ProfilePageBodySkeleton />
    </SkeletonRegion>
  );
}

/**
 * Full Account Shell Skeleton preserving AccountLayoutShell Hero Bar + Navigation Tabs
 * + route-matched body content while auth resolves.
 */
export function AccountShellSkeleton({ pathname }: { pathname?: string | null }) {
  const renderRouteBody = () => {
    if (pathname?.startsWith('/account/recently-viewed')) {
      return <RecentlyViewedPageBodySkeleton />;
    }
    if (pathname?.startsWith('/account/enquiries')) {
      return <EnquiriesPageBodySkeleton />;
    }
    if (pathname?.startsWith('/account/site-visits')) {
      return <SiteVisitsPageBodySkeleton />;
    }
    if (pathname?.startsWith('/account/preferences')) {
      return <PreferencesPageBodySkeleton />;
    }
    if (pathname?.startsWith('/account/profile')) {
      return <ProfilePageBodySkeleton />;
    }
    return <SavedHomesBodySkeleton />;
  };

  return (
    <SkeletonRegion
      label="Loading your Great Homes account"
      delayedFade
      className="min-h-screen bg-slate-50/50 pb-20"
    >
      {/* Account Hero Bar matching AccountLayoutShell */}
      <div className="border-b border-slate-200 bg-white">
        <div aria-hidden="true" className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <div className="space-y-2">
            <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />
            <SkeletonBox tone="default" className="h-9 sm:h-10 w-52 sm:w-64 rounded-md" />
            <SkeletonBox tone="subtle" className="h-4 w-60 max-w-full rounded-xs" />
          </div>

          {/* Horizontal Navigation Tabs */}
          <div className="flex gap-3 sm:gap-6 mt-8 overflow-x-auto no-scrollbar border-b border-slate-200 pb-3">
            {['w-28', 'w-40', 'w-32', 'w-36', 'w-20'].map((widthClass, idx) => (
              <SkeletonBox
                key={idx}
                tone={idx === 0 ? 'default' : 'subtle'}
                className={`h-5 ${widthClass} rounded-xs shrink-0`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Main Account Viewport */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8">{renderRouteBody()}</main>
    </SkeletonRegion>
  );
}
