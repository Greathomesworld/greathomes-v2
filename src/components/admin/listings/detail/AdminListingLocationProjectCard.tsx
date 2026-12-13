'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  Link2,
  MapPin,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import { isValidCoordinate } from '@/src/domain/projects/viewModels/projectLocationViewModel';
import {
  type AdminDetailListingData,
  formatEnumLabel,
  formatLinkedProjectConfig,
  MISSING_VALUE_LABEL,
} from '../listingDetailFormatters';
import { AdminListingReadOnlyMap } from './AdminListingReadOnlyMap';

interface AdminListingLocationProjectCardProps {
  listing: AdminDetailListingData;
  canUpdateLinkage: boolean;
  actionLoading: boolean;
  onOpenLinkProject: () => void;
  onUnlinkProject: () => void;
}

/**
 * Section G — Location & Project Information.
 * Respects project/location exclusivity for new records while faithfully
 * preserving protected legacy records that hold both. Never exposes private
 * street addresses or restricted submission data.
 */
export function AdminListingLocationProjectCard({
  listing,
  canUpdateLinkage,
  actionLoading,
  onOpenLinkProject,
  onUnlinkProject,
}: AdminListingLocationProjectCardProps) {
  const hasProject = Boolean(listing.project);
  const hasStandaloneLocationId = Boolean(listing.locationId);
  const isLegacyDualLinked = hasProject && hasStandaloneLocationId;

  const linkedProjectConfigText = formatLinkedProjectConfig(
    listing.projectConfiguration,
    listing.projectConfigurationId
  );

  const hasValidCoords =
    typeof listing.latitude === 'number' &&
    typeof listing.longitude === 'number' &&
    isValidCoordinate(listing.latitude, listing.longitude);

  const localityName =
    listing.location?.name ||
    listing.project?.location?.name ||
    listing.customLocalityDisplay ||
    null;

  return (
    <section
      aria-label="Location and Project Information"
      className="bg-white border border-neutral-200/90 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-accent shrink-0" />
          <h3 className="font-display text-sm font-bold text-neutral-900">
            Location &amp; Project
          </h3>
        </div>

        {canUpdateLinkage &&
          (hasProject ? (
            <button
              type="button"
              onClick={onUnlinkProject}
              disabled={actionLoading}
              className="inline-flex items-center gap-1 text-xs font-display font-medium text-neutral-500 hover:text-rose-600 cursor-pointer disabled:opacity-50"
            >
              <Unlink className="h-3.5 w-3.5" />
              <span>Unlink</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLinkProject}
              disabled={actionLoading}
              className="inline-flex items-center gap-1 text-xs font-display font-semibold text-neutral-900 hover:text-accent cursor-pointer disabled:opacity-50"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Link Project</span>
            </button>
          ))}
      </div>

      {/* Project Association */}
      {listing.project ? (
        <div className="space-y-3">
          <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-3.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/admin/projects/${listing.project.id}`}
                className="font-display text-sm font-bold text-neutral-900 hover:text-accent transition-colors"
              >
                {listing.project.name}
              </Link>
              {listing.project.reraVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-display font-semibold text-success shrink-0">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>RERA</span>
                </span>
              )}
            </div>

            <dl className="space-y-1.5 text-xs font-body text-neutral-600">
              {listing.project.developerName && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Developer</dt>
                  <dd className="font-medium text-neutral-800 text-right">
                    {listing.project.developerName}
                  </dd>
                </div>
              )}
              {listing.project.status && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-neutral-500">Project Status</dt>
                  <dd className="font-medium text-neutral-800 text-right">
                    {formatEnumLabel(listing.project.status)}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <dt className="text-neutral-500">Project Locality</dt>
                <dd className="font-medium text-neutral-800 text-right">
                  {listing.project.location?.name || MISSING_VALUE_LABEL}
                </dd>
              </div>
              {linkedProjectConfigText && (
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-neutral-200/60">
                  <dt className="text-neutral-500">Configuration</dt>
                  <dd className="font-display font-semibold text-neutral-900 text-right">
                    {linkedProjectConfigText}
                  </dd>
                </div>
              )}
            </dl>

            <div className="pt-1">
              <Link
                href={`/admin/projects/${listing.project.id}`}
                className="text-xs font-display font-semibold text-accent hover:underline"
              >
                View Master Project Details →
              </Link>
            </div>
          </div>

          {/* Protected legacy dual-link record notice */}
          {isLegacyDualLinked && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs font-body text-amber-900 space-y-1">
              <div className="flex items-center gap-1.5 font-display font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>Preserved Legacy Location Link</span>
              </div>
              <p className="text-amber-800">
                Standalone Location:{' '}
                <strong className="font-display">
                  {listing.location?.name || listing.locationId}
                </strong>
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-3.5 space-y-2 text-xs font-body">
          <p className="text-neutral-600">
            Standalone listing (not linked to a catalog project).
          </p>
          <dl className="space-y-1.5 pt-1 border-t border-neutral-200/60">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-neutral-500 flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-accent shrink-0" />
                <span>Locality</span>
              </dt>
              <dd className="font-display font-semibold text-neutral-900 text-right">
                {localityName || (
                  <span className="font-body italic font-normal text-neutral-400">
                    {MISSING_VALUE_LABEL}
                  </span>
                )}
              </dd>
            </div>

            {listing.location?.type && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-neutral-500">Location Type</dt>
                <dd className="text-neutral-700">{formatEnumLabel(listing.location.type)}</dd>
              </div>
            )}

            {listing.customLocalityDisplay && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-neutral-500">Custom Locality Label</dt>
                <dd className="font-medium text-neutral-800 text-right">
                  {listing.customLocalityDisplay}
                </dd>
              </div>
            )}

            {listing.customProjectDisplay && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-neutral-500">Building / Society Label</dt>
                <dd className="font-medium text-neutral-800 text-right">
                  {listing.customProjectDisplay}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* Map Preview: rendered ONLY when valid stored coordinates exist */}
      {hasValidCoords && listing.latitude != null && listing.longitude != null && (
        <div className="pt-2 border-t border-neutral-100 space-y-2">
          <h4 className="font-display text-xs font-semibold text-neutral-600">
            Stored Location Map Preview
          </h4>
          <AdminListingReadOnlyMap
            latitude={listing.latitude}
            longitude={listing.longitude}
            label={listing.project?.name || localityName || 'Listing Location'}
          />
        </div>
      )}
    </section>
  );
}
