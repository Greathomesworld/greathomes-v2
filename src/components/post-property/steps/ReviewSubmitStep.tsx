'use client';

import React from 'react';
import { CheckCircle2, MapPin, Pencil, ShieldCheck } from 'lucide-react';
import {
  CANONICAL_ATTESTATION_VERSION,
  MAX_SUBMISSION_PHOTOS,
  MIN_SUBMISSION_PHOTOS,
  type PropertySubmissionPayload,
} from '@/src/domain/propertySubmission/validation';
import {
  formatCanonicalPropertyTypeLabel,
  formatCanonicalTypologyLabel,
} from '@/src/domain/properties/canonicalContract';
import type { InternalWizardStepNumber } from '../wizardStepMapping';

export interface ReviewStepActivityItem {
  id: string;
  label: string;
  description: string;
  previousStatus: string | null;
  newStatus: string;
  timestamp: string;
}

export interface ReviewStepAmenityItem {
  slug: string;
  name: string;
}

export interface ReviewSubmitStepProps {
  wizardState: PropertySubmissionPayload;
  customerName?: string | null;
  canEdit: boolean;
  amenitiesCatalog: ReviewStepAmenityItem[];
  inheritedProjectAmenities?: ReviewStepAmenityItem[];
  featuredPhoto: NonNullable<PropertySubmissionPayload['photos']>[number] | null;
  loadedActivityTimeline: ReviewStepActivityItem[];
  onJumpToStep: (step: InternalWizardStepNumber) => void;
}

function formatIndianCurrency(value?: number | null): string {
  if (!value || !Number.isFinite(value) || value <= 0) return '—';
  if (value >= 10_000_000) {
    return `₹${(value / 10_000_000).toFixed(2).replace(/\.00$/, '')} Crore`;
  }
  if (value >= 100_000) {
    return `₹${(value / 100_000).toFixed(2).replace(/\.00$/, '')} Lakh`;
  }
  return `₹${value.toLocaleString('en-IN')}`;
}

function formatPropertyTypeDisplay(propertyType: string): string {
  return formatCanonicalPropertyTypeLabel(propertyType);
}

function formatFurnishingStatusLabel(status?: string | null): string {
  const normalized = String(status || '').trim().toUpperCase();
  if (normalized === 'UNFURNISHED') return 'Unfurnished';
  if (normalized === 'FULLY_FURNISHED' || normalized === 'FURNISHED') return 'Fully Furnished';
  if (normalized === 'SEMI_FURNISHED') return 'Semi-Furnished';
  return '—';
}

export const ReviewSubmitStep = React.memo(function ReviewSubmitStep({
  wizardState,
  customerName,
  canEdit,
  amenitiesCatalog,
  inheritedProjectAmenities = [],
  featuredPhoto,
  loadedActivityTimeline,
  onJumpToStep,
}: ReviewSubmitStepProps) {
  const propertyLabel = formatPropertyTypeDisplay(wizardState.propertyType);
  const bhkHeadline =
    wizardState.propertyType === 'PLOT'
      ? wizardState.details?.plotArea
        ? `${wizardState.details.plotArea} sq. ft. Plot`
        : 'Residential Plot'
      : wizardState.details?.typology === 'STUDIO'
        ? 'Studio'
        : wizardState.details?.bedroomCount
          ? `${wizardState.details.bedroomCount} BHK`
          : null;

  const spotlightHeadline = bhkHeadline ? `${propertyLabel} · ${bhkHeadline}` : propertyLabel;
  const localityDisplay = `${wizardState.location?.locality || 'Kolkata'}, ${
    wizardState.location?.city || 'Kolkata'
  }`;

  const consentConfirmed =
    (wizardState.listingSource === 'OWNER' &&
      wizardState.consent?.ownerDeclarationAccepted) ||
    (wizardState.listingSource === 'PARTNER' &&
      wizardState.consent?.partnerAttestationAccepted);

  return (
    <div className="mt-5 space-y-5">
      {/* Top Spotlight Header Card matching Reference Bottom #5 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECE4D8] bg-[#FCFAF7] p-3.5 sm:p-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={featuredPhoto?.url || '/assets/aistudio/kolkata_apartment_preview.jpg'}
            alt={featuredPhoto?.caption || spotlightHeadline}
            referrerPolicy="no-referrer"
            className="h-14 w-20 rounded-lg object-cover border border-[#E6E0D7] shrink-0"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate font-display text-sm sm:text-base font-bold text-[#1A1918]">
                {spotlightHeadline}
              </p>
              <span className="rounded-full bg-[#FFF0EB] px-2.5 py-0.5 text-[11px] font-semibold text-[#C84B31] font-display">
                {wizardState.listingType === 'RENTAL' ? 'Rent' : 'Sell'}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-[#6E6A65] font-body truncate">
              <MapPin className="h-3.5 w-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
              <span className="truncate">{localityDisplay}</span>
            </p>
          </div>
        </div>

        <span className="rounded-lg border border-[#E6E0D7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5C554B] font-display">
          {wizardState.listingSource === 'PARTNER'
            ? 'Approved Listing Partner'
            : 'Property Owner'}
        </span>
      </div>

      {/* Main Clean Divider Summary Card matching Reference Bottom #5 */}
      <div className="rounded-xl border border-[#E6E0D7] bg-white divide-y divide-[#EEEAE2]">
        {/* Key Price & Area Facts */}
        <div className="flex items-center justify-between gap-4 px-4 py-3 text-xs sm:text-sm font-body">
          <span className="text-[#6E6A65]">
            {wizardState.listingType === 'RESALE' ? 'Price' : 'Monthly Rent'}
          </span>
          <span className="font-display font-bold text-[#E85D3F] tabular-nums">
            {wizardState.listingType === 'RESALE'
              ? formatIndianCurrency(wizardState.details?.askingPrice)
              : `${formatIndianCurrency(wizardState.details?.monthlyRent)} / month`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 px-4 py-3 text-xs sm:text-sm font-body">
          <span className="text-[#6E6A65]">
            {wizardState.propertyType === 'PLOT' ? 'Plot Area' : 'Carpet Area'}
          </span>
          <span className="font-semibold text-[#1A1918] tabular-nums">
            {wizardState.propertyType === 'PLOT'
              ? wizardState.details?.plotArea
                ? `${wizardState.details.plotArea} sq. ft.`
                : '—'
              : wizardState.details?.carpetArea
                ? `${wizardState.details.carpetArea} sq. ft.`
                : '—'}
          </span>
        </div>

        {wizardState.propertyType !== 'PLOT' && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-xs sm:text-sm font-body">
            <span className="text-[#6E6A65]">Configuration &amp; Parking</span>
            <span className="font-semibold text-[#1A1918] text-right tabular-nums">
              {wizardState.details?.typology === 'STUDIO'
                ? 'Studio'
                : wizardState.details?.bedroomCount
                  ? `${wizardState.details.bedroomCount} BHK`
                  : '—'}
              {wizardState.details?.typology && wizardState.details.typology !== 'STUDIO'
                ? ` · ${formatCanonicalTypologyLabel(wizardState.details.typology)}`
                : ''}
              {wizardState.details?.bathroomCount
                ? ` · ${wizardState.details.bathroomCount} Bath`
                : ''}
              {typeof wizardState.details?.balconies === 'number'
                ? ` · ${wizardState.details.balconies} Balc`
                : ''}
              {typeof wizardState.details?.coveredParking === 'number' ||
              typeof wizardState.details?.openParking === 'number'
                ? ` · ${wizardState.details?.coveredParking ?? 0} Cov / ${
                    wizardState.details?.openParking ?? 0
                  } Open`
                : ''}
            </span>
          </div>
        )}

        {wizardState.propertyType !== 'PLOT' && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-xs sm:text-sm font-body">
            <span className="text-[#6E6A65]">Furnishing</span>
            <span className="font-semibold text-[#1A1918] text-right tabular-nums">
              {formatFurnishingStatusLabel(wizardState.details?.furnishing)}
              {wizardState.details?.furnishing !== 'UNFURNISHED' &&
              Array.isArray(wizardState.details?.furnishings) &&
              wizardState.details.furnishings.length > 0
                ? ` (${wizardState.details.furnishings.length} items)`
                : ''}
            </span>
          </div>
        )}

        {wizardState.propertyType !== 'PLOT' &&
          wizardState.details?.furnishing !== 'UNFURNISHED' &&
          Array.isArray(wizardState.details?.furnishings) &&
          wizardState.details.furnishings.length > 0 && (
            <div className="px-4 py-3 text-xs sm:text-sm font-body">
              <div className="text-[#6E6A65]">
                In-Unit Furnishing Inventory ({wizardState.details.furnishings.length})
              </div>
              <div className="mt-1 font-medium text-[#1A1918]">
                {wizardState.details.furnishings
                  .map((item) => {
                    const label = item.name || item.slug || 'Furnishing item';
                    const qty = item.quantity && item.quantity > 1 ? ` × ${item.quantity}` : '';
                    const spec = item.specification ? ` (${item.specification})` : '';
                    return `${label}${qty}${spec}`;
                  })
                  .join(', ')}
              </div>
            </div>
          )}

        {wizardState.listingType === 'RESALE' && wizardState.details?.possessionDate && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 text-xs sm:text-sm font-body">
            <span className="text-[#6E6A65]">Possession Date</span>
            <span className="font-semibold text-[#1A1918] tabular-nums">
              {wizardState.details.possessionDate}
            </span>
          </div>
        )}

        {wizardState.listingType === 'RENTAL' &&
          (wizardState.details?.leaseDuration ||
            wizardState.details?.noticePeriod ||
            wizardState.details?.availabilityDate) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs sm:text-sm font-body">
              <span className="text-[#6E6A65]">Lease Terms &amp; Availability</span>
              <span className="font-semibold text-[#1A1918] text-right">
                {[
                  wizardState.details?.leaseDuration
                    ? `Lease: ${wizardState.details.leaseDuration}`
                    : null,
                  wizardState.details?.noticePeriod
                    ? `Notice: ${wizardState.details.noticePeriod}`
                    : null,
                  wizardState.details?.availabilityDate
                    ? `Available: ${wizardState.details.availabilityDate}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}

        {/* Strict Project-Inherited vs Standalone Amenities Branch */}
        {wizardState.location?.projectId && inheritedProjectAmenities.length > 0 && (
          <div className="px-4 py-3 text-xs sm:text-sm font-body">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6A65]">
                Project Amenities (Inherited from {wizardState.location?.projectName || 'Project'})
              </span>
              <span className="font-semibold text-[#1A1918] tabular-nums">
                {inheritedProjectAmenities.length} included
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#1A1918]">
              {inheritedProjectAmenities.map((a) => a.name).join(', ')}
            </p>
          </div>
        )}

        {!wizardState.location?.projectId &&
          Array.isArray(wizardState.details?.amenities) &&
          wizardState.details.amenities.length > 0 && (
            <div className="px-4 py-3 text-xs sm:text-sm font-body">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6E6A65]">
                  Selected Amenities ({wizardState.details.amenities.length})
                </span>
                <span className="font-semibold text-[#1A1918] tabular-nums">
                  {wizardState.details.amenities.length} selected
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-[#1A1918]">
                {wizardState.details.amenities
                  .map((slug) => amenitiesCatalog.find((a) => a.slug === slug)?.name || slug)
                  .join(', ')}
              </p>
            </div>
          )}

        {/* Location & Address Row */}
        <div className="px-4 py-3 text-xs sm:text-sm font-body">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6E6A65]">Location &amp; Project</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onJumpToStep(2)}
                className="text-xs font-semibold text-[#E85D3F] hover:underline font-display cursor-pointer"
              >
                Edit Step 1
              </button>
            )}
          </div>
          <p className="mt-1 font-semibold text-[#1A1918]">
            {wizardState.location?.projectName || 'Standalone Residential Property'} ·{' '}
            {localityDisplay}
          </p>
          <p className="mt-0.5 text-xs text-[#555555]">
            Address: {wizardState.location?.address || '—'}
          </p>
        </div>

        {/* Photographs Row */}
        <div className="px-4 py-3 text-xs sm:text-sm font-body">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6E6A65]">
              Photos ({wizardState.photos?.length || 0} of {MAX_SUBMISSION_PHOTOS} uploaded)
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onJumpToStep(4)}
                className="text-xs font-semibold text-[#E85D3F] hover:underline font-display cursor-pointer"
              >
                Edit Step 3
              </button>
            )}
          </div>
          {featuredPhoto ? (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {wizardState.photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className={`relative h-12 w-16 overflow-hidden rounded-lg border ${
                    photo.isFeatured ? 'border-[#E85D3F] ring-1 ring-[#E85D3F]/30' : 'border-[#DDD7CF]'
                  }`}
                >
                  <img
                    src={photo.url}
                    alt={photo.caption || `Photograph ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-black/75 px-1 text-[10px] font-semibold text-white font-display tabular-nums">
                    #{idx + 1}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[#E85D3F] font-body">
              Minimum {MIN_SUBMISSION_PHOTOS} photographs are required before submission.
            </p>
          )}
        </div>

        {/* Authority & Consent Row */}
        <div className="px-4 py-3 text-xs sm:text-sm font-body">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6E6A65]">
              {wizardState.listingSource === 'OWNER'
                ? 'Owner Authority Declaration'
                : 'Partner Consent Attestation'}
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onJumpToStep(5)}
                className="text-xs font-semibold text-[#E85D3F] hover:underline font-display cursor-pointer"
              >
                Edit Step 4
              </button>
            )}
          </div>
          <p className="mt-1">
            {consentConfirmed ? (
              <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[#218C5A] font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Confirmed by {customerName} (Version {CANONICAL_ATTESTATION_VERSION})
              </span>
            ) : (
              <span className="text-xs sm:text-sm text-[#E85D3F] font-medium">
                Declaration confirmation required in Step 4.
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Edit Details CTA Button matching Reference Bottom #5 */}
      {canEdit && (
        <button
          type="button"
          onClick={() => onJumpToStep(3)}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#DDD7CF] bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#1A1918] hover:bg-[#FAF7F2] font-display transition cursor-pointer"
        >
          <Pencil className="h-3.5 w-3.5 text-[#555555]" aria-hidden="true" />
          <span>Edit Details</span>
        </button>
      )}

      {/* Verification & Publication Governance Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-[#ECE4D8] bg-[#FCF8F3] p-4 text-xs text-[#5C554B] font-body">
        <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#E85D3F]" aria-hidden="true" />
        <div>
          <p className="font-display font-bold text-[#1A1918]">
            Verification &amp; Publication Governance
          </p>
          <p className="mt-0.5 leading-relaxed">
            Submitting this property places it in the Great Homes verification queue (Status:{' '}
            <span className="font-semibold text-[#1A1918]">SUBMITTED</span>). It will not become
            publicly visible until our property moderation team verifies and publishes the listing.
          </p>
        </div>
      </div>

      {/* Submission Activity & Verification History */}
      {loadedActivityTimeline.length > 0 && (
        <div className="rounded-xl border border-[#E6E0D7] bg-[#FCFAF7] p-4 sm:p-5">
          <h3 className="font-display text-sm font-bold text-[#1A1918]">
            Submission Activity &amp; Verification History
          </h3>
          <ol className="mt-3 space-y-2.5">
            {loadedActivityTimeline.map((act) => (
              <li
                key={act.id}
                className="rounded-lg border border-[#E6E0D7] bg-white p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display font-bold text-[#1A1918]">{act.label}</span>
                  <span className="text-[#6E6A65] font-body tabular-nums">
                    {new Date(act.timestamp).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Kolkata',
                    })}
                  </span>
                </div>
                <p className="mt-1 text-[#4A4743] font-body">{act.description}</p>
                {act.previousStatus && (
                  <p className="mt-1 text-[11px] text-[#6E6A65] font-display">
                    Transition: {act.previousStatus} → {act.newStatus}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
});
