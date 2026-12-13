'use client';

import React from 'react';
import { SlidersHorizontal, Info } from 'lucide-react';
import type { PropertyType } from '@/src/domain/projects/entities';
import {
  MIGRATION_0021_BOUNDS,
  isBuiltStructurePropertyType,
  isCornerPlotEligibleForDb,
} from '@/src/domain/properties/structuralSpecsValidation';
import type {
  ListingFormFieldErrors,
  StructuralSpecsFormState,
} from './listingFormTypes';

interface AdminListingStructuralSpecsSectionProps {
  propertyType: PropertyType;
  value: StructuralSpecsFormState;
  onChange: (next: StructuralSpecsFormState) => void;
  fieldErrors?: ListingFormFieldErrors;
  onClearFieldError?: (field: keyof ListingFormFieldErrors) => void;
  accent?: 'emerald' | 'blue';
}

export function AdminListingStructuralSpecsSection({
  propertyType,
  value,
  onChange,
  fieldErrors = {},
  onClearFieldError,
  accent = 'emerald',
}: AdminListingStructuralSpecsSectionProps) {
  const isBuilt = isBuiltStructurePropertyType(propertyType);
  const cornerPlotEligible = isCornerPlotEligibleForDb(propertyType);

  const focusClass =
    accent === 'blue'
      ? 'focus:border-blue-500 focus:ring-blue-500'
      : 'focus:border-emerald-500 focus:ring-emerald-500';
  const iconColor = accent === 'blue' ? 'text-blue-600' : 'text-emerald-600';

  const updateField = <K extends keyof StructuralSpecsFormState>(
    key: K,
    nextValue: StructuralSpecsFormState[K]
  ) => {
    onChange({ ...value, [key]: nextValue });
    if (onClearFieldError) {
      onClearFieldError(key);
    }
  };

  const trimmedHeadlineLen = value.headline.trim().length;
  const headlineExceeded = trimmedHeadlineLen > MIGRATION_0021_BOUNDS.headlineMaxLength;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
      <div className="border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className={`w-5 h-5 ${iconColor}`} />
          <h2 className="font-display text-lg font-bold text-slate-900">
            Structural Specifications &amp; Listing Headline
          </h2>
        </div>
        <p className="font-body text-xs text-slate-500 mt-1">
          Optional structural details aligned with Migration 0021. Leave any unknown field blank to store{' '}
          <span className="font-mono text-slate-600">null</span> (never enter 0 when unknown).
        </p>
      </div>

      {/* Headline — available for all property types including Plot */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600">
            Listing Headline
          </label>
          <span
            className={`font-body text-[11px] font-medium ${
              headlineExceeded ? 'text-rose-600 font-semibold' : 'text-slate-400'
            }`}
          >
            {trimmedHeadlineLen}/{MIGRATION_0021_BOUNDS.headlineMaxLength}
          </span>
        </div>
        <input
          type="text"
          maxLength={220}
          value={value.headline}
          onChange={(e) => updateField('headline', e.target.value)}
          placeholder="e.g. Sunlit South-East Facing Corner Unit Overlooking Central Park"
          className={`w-full rounded-xl border ${
            fieldErrors.headline || headlineExceeded ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
          } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
        />
        {fieldErrors.headline ? (
          <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.headline}</p>
        ) : (
          <p className="font-body text-[11px] text-slate-500 mt-1">
            Short editorial summary for internal admin review (max 200 characters). Whitespace-only input clears to empty.
          </p>
        )}
      </div>

      {!isBuilt ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-3">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="font-body text-xs text-amber-900 space-y-1">
            <p className="font-display font-semibold text-amber-950">
              Plot Listing Rules Active
            </p>
            <p>
              Built-structure fields (Bathroom Count, Balcony Count, Covered Parking, Open Parking,
              Property Age, and Total Floors) do not apply to Plot listings and are stored as empty
              (<span className="font-mono">null</span>).
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Bathroom Count */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Bathroom Count
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.bathroomCount.min}
              max={MIGRATION_0021_BOUNDS.bathroomCount.max}
              step={1}
              value={value.bathroomCount}
              onChange={(e) => updateField('bathroomCount', e.target.value)}
              placeholder="e.g. 2"
              className={`w-full rounded-xl border ${
                fieldErrors.bathroomCount ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.bathroomCount ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.bathroomCount}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">Whole number, 1–20</p>
            )}
          </div>

          {/* Balcony Count */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Balcony Count
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.balconyCount.min}
              max={MIGRATION_0021_BOUNDS.balconyCount.max}
              step={1}
              value={value.balconyCount}
              onChange={(e) => updateField('balconyCount', e.target.value)}
              placeholder="e.g. 1 (0 if none)"
              className={`w-full rounded-xl border ${
                fieldErrors.balconyCount ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.balconyCount ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.balconyCount}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">Whole number, 0–20</p>
            )}
          </div>

          {/* Covered Parking */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Covered Parking
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.coveredParking.min}
              max={MIGRATION_0021_BOUNDS.coveredParking.max}
              step={1}
              value={value.coveredParking}
              onChange={(e) => updateField('coveredParking', e.target.value)}
              placeholder="e.g. 1 (0 if none)"
              className={`w-full rounded-xl border ${
                fieldErrors.coveredParking ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.coveredParking ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.coveredParking}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">Whole number, 0–20</p>
            )}
          </div>

          {/* Open Parking */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Open Parking
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.openParking.min}
              max={MIGRATION_0021_BOUNDS.openParking.max}
              step={1}
              value={value.openParking}
              onChange={(e) => updateField('openParking', e.target.value)}
              placeholder="e.g. 0"
              className={`w-full rounded-xl border ${
                fieldErrors.openParking ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.openParking ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.openParking}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">Whole number, 0–20</p>
            )}
          </div>

          {/* Property Age (Years) */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Property Age (Years)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.propertyAgeYears.min}
              max={MIGRATION_0021_BOUNDS.propertyAgeYears.max}
              step={1}
              value={value.propertyAgeYears}
              onChange={(e) => updateField('propertyAgeYears', e.target.value)}
              placeholder="e.g. 0 for brand new"
              className={`w-full rounded-xl border ${
                fieldErrors.propertyAgeYears ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.propertyAgeYears ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.propertyAgeYears}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">
                Whole years, 0–200 (0 = new / &lt; 1 yr)
              </p>
            )}
          </div>

          {/* Total Floors */}
          <div>
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Total Floors in Building
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MIGRATION_0021_BOUNDS.totalFloors.min}
              max={MIGRATION_0021_BOUNDS.totalFloors.max}
              step={1}
              value={value.totalFloors}
              onChange={(e) => updateField('totalFloors', e.target.value)}
              placeholder="e.g. 12"
              className={`w-full rounded-xl border ${
                fieldErrors.totalFloors ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 ${focusClass}`}
            />
            {fieldErrors.totalFloors ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.totalFloors}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-400 mt-1">Whole number, 1–200</p>
            )}
          </div>
        </div>
      )}

      {/* Corner Plot — only applicable for Plot, Villa, and Independent House per Migration 0021 DB CHECK */}
      {cornerPlotEligible && (
        <div className="pt-2 border-t border-slate-100">
          <div className="max-w-sm">
            <label className="block font-display text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Corner Plot
            </label>
            <select
              value={value.isCornerPlot}
              onChange={(e) =>
                updateField('isCornerPlot', e.target.value as '' | 'true' | 'false')
              }
              className={`w-full rounded-xl border ${
                fieldErrors.isCornerPlot ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
              } px-4 py-2.5 font-body text-sm text-slate-900 bg-white ${focusClass}`}
            >
              <option value="">Not Specified (null)</option>
              <option value="true">Yes — Corner Plot</option>
              <option value="false">No — Standard Plot</option>
            </select>
            {fieldErrors.isCornerPlot ? (
              <p className="font-body text-xs text-rose-600 mt-1">{fieldErrors.isCornerPlot}</p>
            ) : (
              <p className="font-body text-[11px] text-slate-500 mt-1">
                Stored independently of Facing Direction. Applicable to Plot, Villa, and Independent House listings.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
