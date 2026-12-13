'use client';

import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Home,
  KeyRound,
  Loader2,
  Lock,
} from 'lucide-react';
import type { ListingType, SubmissionPropertyType } from '@/src/domain/propertySubmission/validation';
import type { PostPropertyLocationOption } from '@/src/domain/locations/locationOptions';
import { LocationAutocomplete } from './LocationAutocomplete';
import { PropertyTypeDropdown } from './PropertyTypeDropdown';

export type { PostPropertyLocationOption };

interface QuickPostHeroFormProps {
  locations: PostPropertyLocationOption[];
  listingType: ListingType;
  onListingTypeChange: (value: ListingType) => void;
  propertyType: SubmissionPropertyType | '';
  onPropertyTypeChange: (value: SubmissionPropertyType | '') => void;
  selectedLocationKey: string;
  onLocationChange: (value: string) => void;
  onSubmit: () => void;
  errors: {
    propertyType?: string;
    location?: string;
  };
  isSubmitting?: boolean;
  ctaLabel?: string;
  isAccountVerified?: boolean;
}

export function QuickPostHeroForm({
  locations,
  listingType,
  onListingTypeChange,
  propertyType,
  onPropertyTypeChange,
  selectedLocationKey,
  onLocationChange,
  onSubmit,
  errors,
  isSubmitting = false,
  ctaLabel = 'Continue to List Property',
  isAccountVerified = false,
}: QuickPostHeroFormProps) {
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <div
      id="quick-post-form"
      className="rounded-2xl border border-[#E6E0D7] bg-white p-5 sm:p-7 shadow-[0_18px_48px_rgba(20,16,12,0.08)]"
    >
      <h2 className="font-display text-xl sm:text-[22px] font-bold tracking-tight text-[#1A1918] text-center">
        Start Posting Your Property
      </h2>

      {/* 3-Step Horizontal Mini-Timeline matching Reference */}
      <div className="relative mt-4 mb-5 px-2">
        <div
          aria-hidden="true"
          className="absolute left-[18%] right-[18%] top-4 h-px bg-[#E5DFD7]"
        />
        <ol className="relative grid grid-cols-3 gap-2 text-center">
          <li className="flex flex-col items-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E85D3F] bg-[#FFF5F2] text-[#E85D3F]">
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="mt-1.5 font-display text-[11px] font-bold text-[#1A1918] leading-tight">
              Property Details
            </span>
            <span className="font-body text-[10.5px] text-[#78736C] leading-tight">
              (5 steps)
            </span>
          </li>

          <li className="flex flex-col items-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#DDD7CF] bg-white font-display text-xs font-semibold text-[#4E4A44] tabular-nums">
              2
            </span>
            <span className="mt-1.5 font-display text-[11px] font-semibold text-[#3C3935] leading-tight">
              Our Review
            </span>
            <span className="font-body text-[10.5px] text-[#78736C] leading-tight">
              (1–2 days)
            </span>
          </li>

          <li className="flex flex-col items-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#DDD7CF] bg-white font-display text-xs font-semibold text-[#4E4A44] tabular-nums">
              3
            </span>
            <span className="mt-1.5 font-display text-[11px] font-semibold text-[#3C3935] leading-tight">
              Go Live
            </span>
            <span className="font-body text-[10.5px] text-[#78736C] leading-tight">
              on Great Homes
            </span>
          </li>
        </ol>
      </div>

      <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
        {/* Segmented Listing Purpose Control (Sell / Rent) */}
        <div>
          <span id="quick-post-purpose-label" className="sr-only">
            I want to
          </span>
          <div
            role="radiogroup"
            aria-labelledby="quick-post-purpose-label"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5DFD7] bg-[#FAF8F5] p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={listingType === 'RESALE'}
              onClick={() => onListingTypeChange('RESALE')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-[10px] border px-3 py-2 text-sm font-display font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]/50 ${
                listingType === 'RESALE'
                  ? 'border-[#E85D3F] bg-[#FFF5F2] text-[#1A1918] shadow-[0_1px_4px_rgba(232,93,63,0.14)]'
                  : 'border-transparent bg-transparent text-[#5C5852] hover:bg-white/70 hover:text-[#1A1918]'
              }`}
            >
              <Home
                className={`h-4 w-4 shrink-0 ${
                  listingType === 'RESALE' ? 'text-[#E85D3F]' : 'text-[#78736C]'
                }`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">Sell</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={listingType === 'RENTAL'}
              onClick={() => onListingTypeChange('RENTAL')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-[10px] border px-3 py-2 text-sm font-display font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]/50 ${
                listingType === 'RENTAL'
                  ? 'border-[#E85D3F] bg-[#FFF5F2] text-[#1A1918] shadow-[0_1px_4px_rgba(232,93,63,0.14)]'
                  : 'border-transparent bg-transparent text-[#5C5852] hover:bg-white/70 hover:text-[#1A1918]'
              }`}
            >
              <KeyRound
                className={`h-4 w-4 shrink-0 ${
                  listingType === 'RENTAL' ? 'text-[#E85D3F]' : 'text-[#78736C]'
                }`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">Rent</span>
            </button>
          </div>
        </div>

        {/* Property Type Select (All 7 Canonical Residential Property Types) */}
        <div>
          <label
            htmlFor="quick-post-property-type"
            className="block font-display text-xs font-semibold text-[#1A1918]"
          >
            Property Type <span className="text-[#E85D3F]">*</span>
          </label>
          <div className="relative mt-1.5">
            <PropertyTypeDropdown
              id="quick-post-property-type"
              variant="hero"
              value={propertyType}
              onChange={(nextValue) => onPropertyTypeChange(nextValue)}
              placeholder="Select property type"
              hasError={Boolean(errors.propertyType)}
              ariaDescribedBy={errors.propertyType ? 'quick-post-property-type-error' : undefined}
              ariaLabel="Property type"
            />
          </div>
          {errors.propertyType && (
            <p
              id="quick-post-property-type-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#DC2626] font-body"
            >
              {errors.propertyType}
            </p>
          )}
        </div>

        {/* Kolkata Locality Searchable Canonical Autocomplete */}
        <div>
          <label
            htmlFor="quick-post-location"
            className="block font-display text-xs font-semibold text-[#1A1918]"
          >
            Location <span className="text-[#E85D3F]">*</span>
          </label>
          <div className="mt-1.5">
            <LocationAutocomplete
              id="quick-post-location"
              variant="hero"
              valueId={selectedLocationKey && selectedLocationKey !== 'custom' ? selectedLocationKey : null}
              isCustomSelected={selectedLocationKey === 'custom'}
              initialLocations={locations}
              onSelectLocation={(loc) => onLocationChange(loc.id)}
              onSelectCustom={() => onLocationChange('custom')}
              onClear={() => onLocationChange('')}
              customOptionLabel="Other Locality (Enter manually in Wizard)"
              placeholder="Search locality (e.g. New Town, Salt Lake, Ballygunge)"
              hasError={Boolean(errors.location)}
              ariaDescribedBy={errors.location ? 'quick-post-location-error' : undefined}
              ariaLabel="Search property location"
            />
          </div>
          {errors.location && (
            <p
              id="quick-post-location-error"
              role="alert"
              className="mt-1.5 text-xs font-medium text-[#DC2626] font-body"
            >
              {errors.location}
            </p>
          )}
        </div>

        {/* Primary CTA */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-1 w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#E85D3F] px-5 py-3 text-[15px] font-semibold text-white shadow-[0_8px_20px_rgba(232,93,63,0.24)] transition hover:bg-[#D44E32] disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F] focus-visible:ring-offset-2 font-display cursor-pointer whitespace-nowrap"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
              <span>Checking Status...</span>
            </>
          ) : (
            <>
              <span>{ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </>
          )}
        </button>

        {/* Bottom Verification / Privacy Bar matching Reference */}
        {isAccountVerified ? (
          <div className="flex items-center justify-center gap-2.5 pt-1 text-xs font-body">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#1A1918]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#218C5A]" aria-hidden="true" />
              <span>Account verified</span>
            </span>
            <span aria-hidden="true" className="h-3.5 w-px bg-[#DDD7CF]" />
            <span className="font-display font-semibold text-[#1A1918]">Ready to submit</span>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-1.5 pt-1 text-xs text-[#6E6A65] font-body">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#6E6A65]" aria-hidden="true" />
            <span>Your details are secure and never shared publicly.</span>
          </div>
        )}
      </form>
    </div>
  );
}
