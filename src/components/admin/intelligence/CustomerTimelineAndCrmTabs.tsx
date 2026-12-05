'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  Calendar,
  Compass,
  Lock,
  MessageSquare,
} from 'lucide-react';
import type { Customer360ProfileDto } from '@/src/domain/visitorIntelligence/entities';
import {
  formatAreaBasisLabel,
  formatIndianPrice,
  formatSourceTypeLabel,
} from './CustomerWorkspaceShared';

const TIMELINE_CATEGORIES = [
  { id: 'ALL', label: 'All Activity' },
  { id: 'PROPERTY_VIEWS', label: 'Property Views' },
  { id: 'SEARCH_FILTERS', label: 'Search & Filters' },
  { id: 'SHORTLIST_COMPARE', label: 'Saved & Compare' },
  { id: 'ENQUIRIES_VISITS', label: 'Enquiries & Visits' },
  { id: 'LOCATION_GEO', label: 'Location & Geo' },
  { id: 'INTENT_MILESTONES', label: 'Intent Milestones' },
  { id: 'AUTH_SESSION', label: 'OTP & Account' },
] as const;

export function CustomerTimelineTab({
  profile,
  timelineCategory,
  onSelectCategory,
  onLoadMore,
  loadingMore,
}: {
  profile: Customer360ProfileDto;
  timelineCategory: string;
  onSelectCategory: (cat: string) => void;
  onLoadMore: () => void;
  loadingMore: boolean;
}) {
  return (
    <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-neutral-100 pb-4">
        <div>
          <h2 className="text-base font-display font-bold text-neutral-900">
            Unified Customer 360 Activity Timeline ({profile.timeline.length})
          </h2>
          <p className="text-xs font-body text-neutral-500 mt-0.5">
            Merges linked pre-auth anonymous browsing, authenticated discovery, location milestones, buying intent signals, enquiries, and site visits.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TIMELINE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-display font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                timelineCategory === cat.id
                  ? 'bg-neutral-900 text-white'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {profile.timeline.length === 0 ? (
        <p className="text-xs font-body text-neutral-500 py-8 text-center">
          No timeline events in this category.
        </p>
      ) : (
        <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
          {profile.timeline.map((item) => {
            const meta = item.metadata || {};
            const hasCoords =
              typeof meta.preciseLatitude === 'number' &&
              typeof meta.preciseLongitude === 'number';
            return (
              <div
                key={item.id}
                className="p-4 bg-white hover:bg-neutral-50/70 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-body text-neutral-500">
                    <span className="font-mono font-semibold text-neutral-800">
                      {item.eventType}
                    </span>
                    <span>· {item.category.replace(/_/g, ' ')}</span>
                    {item.isPreAuthAnonymous && (
                      <span className="text-amber-800 font-display font-semibold">
                        · Pre-Auth Anonymous Session (Linked on OTP)
                      </span>
                    )}
                    {item.areaBasis && (
                      <span className="text-emerald-800 font-display font-semibold">
                        · {formatAreaBasisLabel(item.areaBasis)}
                      </span>
                    )}
                    {hasCoords && (
                      <span className="font-mono tabular-nums text-neutral-700">
                        · {meta.preciseLatitude.toFixed(5)}, {meta.preciseLongitude.toFixed(5)}
                      </span>
                    )}
                    {!hasCoords && meta.preciseRedacted && (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-display font-medium">
                        · <Lock className="w-3 h-3" /> Precise GPS masked
                      </span>
                    )}
                  </div>
                  <div className="font-display font-bold text-neutral-900">{item.title}</div>
                  {item.subtitle && (
                    <div className="font-body text-neutral-600">{item.subtitle}</div>
                  )}
                </div>

                <div className="text-right text-[11px] text-neutral-500 shrink-0 font-mono tabular-nums">
                  {new Date(item.occurredAt).toLocaleString('en-IN')}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {profile.timelineHasMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            data-testid="load-older-timeline-btn"
            className="px-4 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-display font-semibold text-neutral-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? 'Loading Older Activity…' : 'Load Older Activity'}
          </button>
        </div>
      )}
    </div>
  );
}

export function CustomerEnquiriesTab({ profile }: { profile: Customer360ProfileDto }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-neutral-600" />
            Verified Enquiries ({profile.verifiedEnquiries.length})
          </h2>
        </div>

        {profile.verifiedEnquiries.length === 0 ? (
          <p className="text-xs font-body text-neutral-500 py-4">
            No verified enquiries submitted from this customer session yet.
          </p>
        ) : (
          <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
            {profile.verifiedEnquiries.map((enq) => (
              <div key={enq.id} className="p-4 space-y-2 text-xs bg-white">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-neutral-900">
                      {enq.referenceNumber}
                    </span>
                    <span className="text-[11px] font-display font-semibold text-emerald-800">
                      · {enq.statusLabel}
                    </span>
                    <span className="text-[11px] font-body text-neutral-500">
                      · {enq.priority}
                    </span>
                  </div>
                  <Link
                    href={`/admin/enquiries/${enq.id}`}
                    className="inline-flex items-center gap-1 text-neutral-900 font-display font-semibold hover:text-[#E85D3F] hover:underline whitespace-nowrap shrink-0"
                  >
                    Open CRM Enquiry
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="font-display font-semibold text-neutral-900">
                  {enq.propertyName}
                  {enq.configuration ? ` · ${enq.configuration}` : ''}
                  {enq.priceDisplay ? ` · ${enq.priceDisplay}` : ''}
                </div>

                <div className="text-[11px] font-body text-neutral-500 flex flex-wrap items-center justify-between gap-2">
                  <span>{enq.associationReason}</span>
                  <span className="font-mono tabular-nums">
                    {new Date(enq.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
                {enq.assignedToName && (
                  <div className="text-[11px] font-body text-neutral-600">
                    Assigned to: <strong>{enq.assignedToName}</strong>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {profile.phoneMatchedEnquiryCandidates.length > 0 && (
          <div className="pt-4 border-t border-neutral-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-display font-bold text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Phone-Matched Historical Enquiry Candidates (
              {profile.phoneMatchedEnquiryCandidates.length})
            </div>
            <p className="text-[11px] font-body text-neutral-600">
              These historical enquiries share the same mobile number but were submitted without an authenticated session or linked visitor cookie. Hidden from the customer’s self-service account until verified by staff.
            </p>
            <div className="space-y-2.5">
              {profile.phoneMatchedEnquiryCandidates.map((cand) => (
                <div
                  key={cand.id}
                  className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-amber-950">
                      {cand.referenceNumber} · {cand.propertyName}
                    </span>
                    <Link
                      href={`/admin/enquiries/${cand.id}`}
                      className="inline-flex items-center gap-1 text-amber-900 font-display font-semibold hover:underline whitespace-nowrap shrink-0"
                    >
                      Inspect Enquiry
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  <div className="text-[11px] font-body text-amber-800">
                    {cand.associationReason}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="border-b border-neutral-100 pb-3">
          <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-neutral-600" />
            Scheduled & Requested Site Visits ({profile.siteVisits.length})
          </h2>
        </div>

        {profile.siteVisits.length === 0 ? (
          <p className="text-xs font-body text-neutral-500 py-4">
            No site visits requested yet.
          </p>
        ) : (
          <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
            {profile.siteVisits.map((sv) => (
              <div key={sv.id} className="p-4 text-xs space-y-1.5 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-neutral-900">
                    {sv.projectName} ({sv.visitType.replace('_', ' ')})
                  </span>
                  <span className="text-[11px] font-display font-semibold text-emerald-800">
                    {sv.status}
                  </span>
                </div>
                <div className="font-body text-neutral-600 tabular-nums">
                  Preferred: {sv.preferredDate} ({sv.preferredTimeWindow})
                  {sv.confirmedDate ? ` · Confirmed: ${sv.confirmedDate}` : ''}
                </div>
                {sv.assignedStaffName && (
                  <div className="text-[11px] font-body text-neutral-500">
                    Advisor: {sv.assignedStaffName}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CustomerShortlistsTab({ profile }: { profile: Customer360ProfileDto }) {
  const prefs = profile.preferences || {};
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="border-b border-neutral-100 pb-3">
            <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-neutral-600" />
              Saved Homes ({profile.savedItems.length})
            </h2>
          </div>
          {profile.savedItems.length === 0 ? (
            <p className="text-xs font-body text-neutral-500">No saved homes yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100 text-xs">
              {profile.savedItems.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-display font-semibold text-neutral-900">
                      {s.resource?.title || s.resourceId}
                    </div>
                    <div className="text-[11px] font-body text-neutral-500">
                      {String(s.resourceType || '').replace(/_/g, ' ')}
                      {s.resource?.locationName ? ` · ${s.resource.locationName}` : ''}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-neutral-700 shrink-0">
                    {s.resource?.priceDisplay || ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="border-b border-neutral-100 pb-3">
            <h2 className="text-sm font-display font-bold text-neutral-900">
              Project & Micro-Market Watchlists ({profile.watchedProjects.length} projects ·{' '}
              {profile.watchedLocations.length} corridors)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="font-display font-semibold text-neutral-500 mb-1.5">
                Watched Projects
              </div>
              {profile.watchedProjects.length === 0 ? (
                <div className="font-body text-neutral-400">None</div>
              ) : (
                <ul className="space-y-1 font-body text-neutral-800">
                  {profile.watchedProjects.map((w: any) => (
                    <li key={w.id || w.projectId}>{w.project?.title || w.projectId}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="font-display font-semibold text-neutral-500 mb-1.5">
                Watched Corridors
              </div>
              {profile.watchedLocations.length === 0 ? (
                <div className="font-body text-neutral-400">None</div>
              ) : (
                <ul className="space-y-1 font-body text-neutral-800">
                  {profile.watchedLocations.map((w: any) => (
                    <li key={w.id || w.locationId}>{w.locationName || w.locationId}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-neutral-100 text-xs">
            <div className="font-display font-semibold text-neutral-500 mb-1.5">
              Account Discovery Preferences
            </div>
            <div className="grid grid-cols-2 gap-2 font-body text-neutral-700 tabular-nums">
              <div>Mode: {prefs.preferredMode || 'ALL'}</div>
              <div>
                Budget: {formatIndianPrice(prefs.budgetMin)} – {formatIndianPrice(prefs.budgetMax)}
              </div>
              <div>
                Email alerts: {prefs.emailAlertsEnabled ? 'Enabled' : 'Disabled'}
              </div>
              <div>
                New launches / drops: {prefs.newLaunchAlerts ? 'Launches' : 'Off'} /{' '}
                {prefs.priceDropAlerts ? 'Drops' : 'Off'}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="border-b border-neutral-100 pb-3">
          <h2 className="text-sm font-display font-bold text-neutral-900">
            Recently Viewed Properties ({profile.recentlyViewed.length})
          </h2>
        </div>
        {profile.recentlyViewed.length === 0 ? (
          <p className="text-xs font-body text-neutral-500">No recent property views.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="py-2.5 px-4">Property</th>
                  <th className="py-2.5 px-4">Type & Locality</th>
                  <th className="py-2.5 px-4 text-right">Views</th>
                  <th className="py-2.5 px-4 text-right">Last Viewed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 font-body">
                {profile.recentlyViewed.map((rv) => (
                  <tr key={rv.id}>
                    <td className="py-2.5 px-4 font-display font-semibold text-neutral-900">
                      {rv.resource?.title || rv.resourceId}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-600">
                      {String(rv.resourceType || '').replace(/_/g, ' ')}
                      {rv.resource?.locationName ? ` · ${rv.resource.locationName}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-800">
                      {rv.viewCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-500">
                      {rv.lastViewedAt
                        ? new Date(rv.lastViewedAt).toLocaleString('en-IN')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function CustomerLocationTab({ profile }: { profile: Customer360ProfileDto }) {
  const loc = profile.locationIntelligence;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-3">
          <div>
            <h2 className="text-sm font-display font-bold text-neutral-900 flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#E85D3F]" />
              Location Intelligence (Approximate IP Origin vs Explicit Browser GPS)
            </h2>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Raw IPs are never persisted. Precise GPS coordinates remain masked for non-Admin roles.
            </p>
          </div>
          <Link
            href="/admin/intelligence/locations"
            className="text-xs font-display font-semibold text-[#E85D3F] hover:underline whitespace-nowrap shrink-0"
          >
            Open Location Dashboard →
          </Link>
        </div>

        {!loc ? (
          <p className="text-xs font-body text-neutral-500 py-4">
            No location intelligence recorded for this customer yet.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-neutral-50 border border-neutral-200 space-y-1.5">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Approximate IP Origin
                </div>
                {loc.origin ? (
                  <>
                    <div className="font-display font-bold text-neutral-900">
                      {[loc.origin.city, loc.origin.regionName, loc.origin.countryCode]
                        .filter(Boolean)
                        .join(', ') || 'Unresolved'}
                    </div>
                    <div className="text-[11px] font-body text-neutral-500">
                      Source: {formatSourceTypeLabel(loc.origin.sourceType)}
                      {loc.origin.timezone ? ` · ${loc.origin.timezone}` : ''}
                    </div>
                  </>
                ) : (
                  <div className="font-body text-neutral-400">No IP origin captured yet</div>
                )}
              </div>

              <div className="p-4 rounded-lg bg-neutral-50 border border-neutral-200 space-y-1.5">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Browser GPS Consent & Proximity
                </div>
                <div className="font-display font-bold text-neutral-900">
                  Consent: {String(loc.gpsConsent.status).replace('_', ' ')}
                </div>
                {loc.latestGps ? (
                  <div className="space-y-1 text-[11px] font-body text-neutral-600 tabular-nums">
                    <div>
                      Nearest corridor:{' '}
                      <strong className="text-neutral-900">
                        {loc.latestGps.nearestLocationName || 'Outside Kolkata'}
                      </strong>
                      {loc.latestGps.nearestDistanceKm !== null
                        ? ` (${loc.latestGps.nearestDistanceKm.toFixed(1)} km)`
                        : ''}
                    </div>
                    {loc.latestGps.preciseLatitude !== null &&
                    loc.latestGps.preciseLongitude !== null ? (
                      <div className="font-mono text-neutral-800">
                        {loc.latestGps.preciseLatitude.toFixed(5)},{' '}
                        {loc.latestGps.preciseLongitude.toFixed(5)}
                        {loc.latestGps.accuracyMeters !== null
                          ? ` (±${loc.latestGps.accuracyMeters}m)`
                          : ''}
                      </div>
                    ) : loc.latestGps.preciseRedacted ? (
                      <div className="inline-flex items-center gap-1 text-amber-700 font-display font-medium">
                        <Lock className="w-3 h-3" />
                        City-level only (restricted to Admin)
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[11px] font-body text-neutral-400">
                    No active GPS coordinates stored
                  </div>
                )}
              </div>

              <div className="p-4 rounded-lg bg-neutral-50 border border-neutral-200 space-y-1.5">
                <div className="text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  Movement & Top Corridors
                </div>
                <div className="font-display font-bold text-neutral-900 tabular-nums">
                  {loc.movementSummary.totalGpsPoints} GPS fix(es) ·{' '}
                  {loc.movementSummary.significantMoves} shift(s)
                </div>
                <div className="text-[11px] font-body text-neutral-600 tabular-nums">
                  Max shift: {loc.movementSummary.maxMovementKm} km
                  {loc.movementSummary.topMicroMarkets.length > 0
                    ? ` · Top: ${loc.movementSummary.topMicroMarkets
                        .slice(0, 3)
                        .map((m: any) => m.name)
                        .join(', ')}`
                    : ''}
                </div>
              </div>
            </div>

            {Array.isArray(loc.recentObservations) && loc.recentObservations.length > 0 && (
              <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                      <th className="py-2.5 px-4">Observed At</th>
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4">City / Region</th>
                      <th className="py-2.5 px-4">Nearest Corridor</th>
                      <th className="py-2.5 px-4">Coordinates (RBAC)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 font-body">
                    {loc.recentObservations.map((obs: any) => (
                      <tr key={obs.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-neutral-600">
                          {new Date(obs.observedAt).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 font-display font-semibold text-neutral-800">
                          {formatSourceTypeLabel(obs.sourceType)}
                        </td>
                        <td className="py-2.5 px-4 text-neutral-700">
                          {[obs.city, obs.regionName, obs.countryCode].filter(Boolean).join(', ') ||
                            '—'}
                        </td>
                        <td className="py-2.5 px-4 text-neutral-700 tabular-nums">
                          {obs.nearestLocationName
                            ? `${obs.nearestLocationName}${
                                obs.nearestDistanceKm !== null
                                  ? ` (${obs.nearestDistanceKm.toFixed(1)} km)`
                                  : ''
                              }`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[11px]">
                          {obs.preciseLatitude !== null && obs.preciseLongitude !== null ? (
                            <span>
                              {obs.preciseLatitude.toFixed(5)}, {obs.preciseLongitude.toFixed(5)}
                            </span>
                          ) : obs.preciseRedacted ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-body">
                              <Lock className="w-3 h-3" /> City-level only
                            </span>
                          ) : (
                            <span className="text-neutral-400">None</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Linked Visitors & Sessions */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="border-b border-neutral-100 pb-3">
          <h2 className="text-sm font-display font-bold text-neutral-900">
            Linked Browser Identities ({profile.linkedVisitors.length}) & Sessions (
            {profile.sessions.length})
          </h2>
        </div>

        {profile.sessions.length === 0 ? (
          <p className="text-xs font-body text-neutral-500">No linked browser sessions.</p>
        ) : (
          <div className="overflow-x-auto border border-neutral-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-display font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="py-2.5 px-4">Started At</th>
                  <th className="py-2.5 px-4">Entry → Exit</th>
                  <th className="py-2.5 px-4">Source / Medium</th>
                  <th className="py-2.5 px-4">Device</th>
                  <th className="py-2.5 px-4 text-right">Page Views / Events</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 font-body">
                {profile.sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-neutral-600">
                      {new Date(s.startedAt).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-neutral-800">
                      {s.entryPath || '/'} → {s.exitPath || '/'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-neutral-700">
                      {s.utmSource || 'direct'} / {s.utmMedium || 'none'}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-700">
                      {s.deviceClass} · {s.browserFamily || 'Browser'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-800">
                      {s.pageViewCount} / {s.eventCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
