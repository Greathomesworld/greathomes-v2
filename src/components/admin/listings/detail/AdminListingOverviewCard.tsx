'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  Building2,
  Calendar,
  Check,
  Eye,
  MapPin,
  PauseCircle,
  PlayCircle,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import {
  type AdminDetailListingData,
  type AdminDetailListingKind,
  formatBhkAndConfig,
  formatDateTime,
  formatExactDate,
  formatLegacyWarningLabel,
  formatLinkedProjectConfig,
  formatPropertyTypeLabel,
  formatTypologyLabel,
  MISSING_VALUE_LABEL,
  resolveListingDetailHeadline,
} from '../listingDetailFormatters';

interface AdminListingOverviewCardProps {
  listing: AdminDetailListingData;
  mode: AdminDetailListingKind;
  allowedTransitions: string[];
  actionLoading: boolean;
  canVerify: boolean;
  canTransition: boolean;
  canDelete: boolean;
  onVerificationToggle: () => void;
  onRequestTransition: (targetStatus: string) => void;
  onRequestDelete: () => void;
}

export function AdminListingOverviewCard({
  listing,
  mode,
  allowedTransitions,
  actionLoading,
  canVerify,
  canTransition,
  canDelete,
  onVerificationToggle,
  onRequestTransition,
  onRequestDelete,
}: AdminListingOverviewCardProps) {
  const { primaryHeadline, hasCustomHeadline, structuredTitle } = resolveListingDetailHeadline(
    listing,
    mode
  );
  const bhkInfo = formatBhkAndConfig(listing);
  const linkedProjectConfigText = formatLinkedProjectConfig(
    listing.projectConfiguration,
    listing.projectConfigurationId
  );

  const locationDisplay =
    listing.location?.name ||
    listing.project?.location?.name ||
    listing.customLocalityDisplay ||
    MISSING_VALUE_LABEL;

  const publicPath =
    mode === 'RESALE'
      ? `/resale/${listing.slug || listing.id}`
      : `/rent/${listing.slug || listing.id}`;

  const warnings = Array.isArray(listing.legacyWarnings) ? listing.legacyWarnings : [];

  return (
    <section
      aria-label="Listing Overview"
      className="bg-white border border-neutral-200/90 rounded-xl overflow-hidden"
    >
      {/* Top Status & Workflow Bar */}
      <div className="px-6 py-4 bg-[#FAFAF8] border-b border-neutral-200/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-xs font-semibold text-neutral-500">
              Status
            </span>
            <AdminBadge variant={listing.lifecycleStatus} size="md" />
          </div>

          <span className="text-neutral-300 hidden sm:inline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-2">
            <span className="font-display text-xs font-semibold text-neutral-500">
              Verification
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-display font-semibold border ${
                listing.verificationStatus === 'VERIFIED'
                  ? 'bg-success/10 text-success border-success/25'
                  : 'bg-amber-50 text-amber-800 border-amber-200/80'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{listing.verificationStatus === 'VERIFIED' ? 'Verified' : listing.verificationStatus.replace(/_/g, ' ')}</span>
            </span>
            {listing.verifiedAt && (
              <span className="text-xs text-neutral-500 font-mono tabular-nums">
                {formatExactDate(listing.verifiedAt)}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {listing.lifecycleStatus === 'PUBLISHED' && (
            <Link
              href={publicPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>View Public Page</span>
            </Link>
          )}

          {canVerify && (
            <button
              type="button"
              onClick={onVerificationToggle}
              disabled={actionLoading}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display transition-colors cursor-pointer border whitespace-nowrap shrink-0 disabled:opacity-50 ${
                listing.verificationStatus === 'VERIFIED'
                  ? 'border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100'
                  : 'border-success/40 text-success bg-success/10 hover:bg-success/15'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {listing.verificationStatus === 'VERIFIED' ? 'Mark Unverified' : 'Verify Listing'}
              </span>
            </button>
          )}

          {canTransition &&
            allowedTransitions.map((nextStatus) => (
              <button
                key={nextStatus}
                type="button"
                onClick={() => onRequestTransition(nextStatus)}
                disabled={actionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold font-display bg-neutral-900 text-white hover:bg-neutral-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {nextStatus === 'SUBMITTED' && <Send className="h-3.5 w-3.5" />}
                {nextStatus === 'UNDER_REVIEW' && <Eye className="h-3.5 w-3.5" />}
                {nextStatus === 'APPROVED' && <Check className="h-3.5 w-3.5" />}
                {nextStatus === 'PUBLISHED' && <PlayCircle className="h-3.5 w-3.5" />}
                {nextStatus === 'PAUSED' && <PauseCircle className="h-3.5 w-3.5" />}
                {nextStatus === 'ARCHIVED' && <Archive className="h-3.5 w-3.5" />}
                <span>Move to {nextStatus.replace(/_/g, ' ')}</span>
              </button>
            ))}

          {canDelete && (
            <button
              type="button"
              onClick={onRequestDelete}
              disabled={actionLoading}
              className="p-2 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              title="Delete Listing"
              aria-label="Delete Listing"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Overview Body */}
      <div className="p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-body text-neutral-500">
            <span className="font-display font-semibold text-accent">
              {mode === 'RESALE' ? 'Resale Listing' : 'Rental Listing'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-neutral-600 select-all">ID: {listing.id}</span>
            {listing.slug && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-neutral-500 truncate max-w-[260px]">
                  /{mode === 'RESALE' ? 'resale' : 'rent'}/{listing.slug}
                </span>
              </>
            )}
          </div>

          <h2 className="font-display text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight text-balance">
            {primaryHeadline}
          </h2>

          {hasCustomHeadline && (
            <p className="font-body text-sm text-neutral-600">{structuredTitle}</p>
          )}
        </div>

        {/* Structured Overview Facts */}
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-4 pt-4 border-t border-neutral-100">
          <div>
            <dt className="font-body text-xs text-neutral-500">Property Type</dt>
            <dd className="mt-1 font-display text-sm font-semibold text-neutral-900">
              {formatPropertyTypeLabel(listing.propertyType)}
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Typology</dt>
            <dd className="mt-1 font-display text-sm font-semibold text-neutral-900">
              {formatTypologyLabel(listing.typology)}
            </dd>
          </div>

          {bhkInfo.applicable && (
            <div>
              <dt className="font-body text-xs text-neutral-500">BHK / Configuration</dt>
              <dd className="mt-1 font-display text-sm font-semibold text-neutral-900 tabular-nums">
                {bhkInfo.combined}
              </dd>
            </div>
          )}

          <div>
            <dt className="font-body text-xs text-neutral-500">Location / Locality</dt>
            <dd className="mt-1 font-display text-sm font-semibold text-neutral-900 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-accent shrink-0" />
              <span className="truncate">{locationDisplay}</span>
            </dd>
          </div>

          {listing.project && (
            <div>
              <dt className="font-body text-xs text-neutral-500">Linked Project</dt>
              <dd className="mt-1 font-display text-sm font-semibold text-neutral-900">
                <Link
                  href={`/admin/projects/${listing.project.id}`}
                  className="inline-flex items-center gap-1.5 text-neutral-900 hover:text-accent transition-colors"
                >
                  <Building2 className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                  <span className="truncate">{listing.project.name}</span>
                </Link>
              </dd>
            </div>
          )}

          {linkedProjectConfigText && (
            <div>
              <dt className="font-body text-xs text-neutral-500">Project Configuration</dt>
              <dd className="mt-1 font-display text-sm font-semibold text-neutral-900">
                {linkedProjectConfigText}
              </dd>
            </div>
          )}

          <div>
            <dt className="font-body text-xs text-neutral-500">Created</dt>
            <dd className="mt-1 font-body text-xs font-medium text-neutral-700 tabular-nums flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
              <span>{formatDateTime(listing.createdAt)}</span>
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Last Updated</dt>
            <dd className="mt-1 font-body text-xs font-medium text-neutral-700 tabular-nums flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
              <span>{formatDateTime(listing.updatedAt)}</span>
            </dd>
          </div>
        </dl>

        {/* Legacy Data Integrity Notices (Read-Only) */}
        {warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 space-y-1">
            <div className="flex items-center gap-2 text-xs font-display font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Legacy Record Notice</span>
            </div>
            <ul className="pl-6 list-disc space-y-0.5 text-xs font-body text-amber-800">
              {warnings.map((code) => (
                <li key={code}>{formatLegacyWarningLabel(code)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
