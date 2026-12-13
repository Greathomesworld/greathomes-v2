'use client';

import React from 'react';
import { Home } from 'lucide-react';
import {
  type AdminDetailListingData,
  buildPropertySpecificationsList,
  formatPropertyTypeLabel,
} from '../listingDetailFormatters';

interface AdminListingSpecificationsCardProps {
  listing: AdminDetailListingData;
}

export function AdminListingSpecificationsCard({
  listing,
}: AdminListingSpecificationsCardProps) {
  const specs = buildPropertySpecificationsList(listing);
  const isPlot = (listing.propertyType || '').toUpperCase() === 'PLOT';
  const description = typeof listing.description === 'string' ? listing.description.trim() : '';

  return (
    <section
      aria-label="Property Specifications"
      className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100">
        <div className="flex items-center gap-2.5">
          <Home className="h-5 w-5 text-accent shrink-0" />
          <h3 className="font-display text-base font-bold text-neutral-900">
            Property Specifications
          </h3>
        </div>
        <span className="font-body text-xs text-neutral-500">
          {formatPropertyTypeLabel(listing.propertyType)}
          {isPlot ? ' · Land attributes' : ' · Structural & spatial details'}
        </span>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-4">
        {specs.map((spec) => (
          <div
            key={spec.key}
            className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 px-3.5 py-3 flex flex-col justify-between"
          >
            <dt className="font-body text-xs text-neutral-500">{spec.label}</dt>
            <dd
              className={`mt-1.5 text-sm tabular-nums ${
                spec.isMissing
                  ? 'font-body italic text-neutral-400'
                  : 'font-display font-semibold text-neutral-900'
              }`}
            >
              {spec.value}
            </dd>
            {spec.helperText && (
              <span className="mt-1 font-body text-[11px] text-neutral-500">
                {spec.helperText}
              </span>
            )}
          </div>
        ))}
      </dl>

      {/* Editorial Description */}
      <div className="pt-4 border-t border-neutral-100 space-y-1.5">
        <h4 className="font-display text-xs font-semibold text-neutral-600">
          Property Description
        </h4>
        {description ? (
          <p className="font-body text-sm text-neutral-700 leading-relaxed whitespace-pre-line">
            {description}
          </p>
        ) : (
          <p className="font-body text-sm italic text-neutral-400">
            No property description recorded.
          </p>
        )}
      </div>
    </section>
  );
}
