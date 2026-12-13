'use client';

import React from 'react';
import { IndianRupee } from 'lucide-react';
import type { AdminResaleListingDto } from '@/src/domain/projects/dto/resaleDto';
import type { AdminRentalListingDto } from '@/src/domain/projects/dto/rentalDto';
import {
  formatExactDate,
  formatPossessionLabel,
  formatZeroAwareCurrency,
  MISSING_VALUE_LABEL,
} from '../listingDetailFormatters';

interface AdminListingPricingCardProps {
  mode: 'RESALE' | 'RENTAL';
  resaleListing?: AdminResaleListingDto;
  rentalListing?: AdminRentalListingDto;
}

export function AdminListingPricingCard({
  mode,
  resaleListing,
  rentalListing,
}: AdminListingPricingCardProps) {
  if (mode === 'RESALE' && resaleListing) {
    const asking = formatZeroAwareCurrency(resaleListing.askingPrice, { compact: true });
    const possessionLabel = formatPossessionLabel(resaleListing.possession);
    const possessionDate = formatExactDate(resaleListing.possessionDate);

    return (
      <section
        aria-label="Pricing and Commercial Details"
        className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2.5">
            <IndianRupee className="h-5 w-5 text-accent shrink-0" />
            <h3 className="font-display text-base font-bold text-neutral-900">
              Pricing &amp; Commercial Details
            </h3>
          </div>
          <span className="font-body text-xs text-neutral-500">Resale Sale Terms</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="sm:col-span-2 rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-4">
            <span className="font-body text-xs text-neutral-500 block">Expected Price</span>
            <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-neutral-900 tabular-nums">
              {asking.text}
            </p>
            {asking.exactText && (
              <p className="mt-0.5 font-mono text-xs text-neutral-500 tabular-nums">
                {asking.exactText} total asking price
              </p>
            )}
          </div>

          <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-4 flex flex-col justify-between">
            <div>
              <span className="font-body text-xs text-neutral-500 block">Price per sq.ft.</span>
              <p className="mt-1 font-body text-sm italic text-neutral-400">
                Not recorded
              </p>
            </div>
            <p className="mt-2 font-body text-[11px] text-neutral-500 leading-snug">
              Great Homes records total asking price only and does not fabricate derived per sq.ft. rates.
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-neutral-100">
          <div>
            <dt className="font-body text-xs text-neutral-500">Maintenance</dt>
            <dd className="mt-1 font-body text-sm italic text-neutral-400">
              Not recorded on resale schema
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Possession Status</dt>
            <dd className="mt-1 font-display text-sm font-semibold text-neutral-900">
              {possessionLabel}
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Possession Date</dt>
            <dd
              className={`mt-1 text-sm tabular-nums ${
                possessionDate === MISSING_VALUE_LABEL
                  ? 'font-body italic text-neutral-400'
                  : 'font-display font-semibold text-neutral-900'
              }`}
            >
              {possessionDate}
            </dd>
          </div>
        </dl>
      </section>
    );
  }

  if (mode === 'RENTAL' && rentalListing) {
    const monthlyRent = formatZeroAwareCurrency(rentalListing.monthlyRent, { suffix: '/ month' });
    const deposit = formatZeroAwareCurrency(rentalListing.securityDeposit);
    const maintenance = formatZeroAwareCurrency(rentalListing.maintenance, { suffix: '/ month' });
    const leaseDuration = rentalListing.leaseDuration?.trim() || null;
    const noticePeriod = rentalListing.noticePeriod?.trim() || null;
    const availableFrom = formatExactDate(rentalListing.availabilityDate);
    const possessionLabel = formatPossessionLabel(rentalListing.possession);

    return (
      <section
        aria-label="Pricing and Commercial Details"
        className="bg-white border border-neutral-200/90 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2.5">
            <IndianRupee className="h-5 w-5 text-accent shrink-0" />
            <h3 className="font-display text-base font-bold text-neutral-900">
              Pricing &amp; Rental Terms
            </h3>
          </div>
          <span className="font-body text-xs text-neutral-500">Monthly Lease Terms</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-4">
            <span className="font-body text-xs text-neutral-500 block">Monthly Rent</span>
            <p className="mt-1 font-display text-2xl font-extrabold text-neutral-900 tabular-nums">
              {monthlyRent.text}
            </p>
            <span className="mt-0.5 font-body text-[11px] text-neutral-500 block">
              Base recurring rent
            </span>
          </div>

          <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-4">
            <span className="font-body text-xs text-neutral-500 block">Security Deposit</span>
            <p
              className={`mt-1 text-xl tabular-nums ${
                deposit.isMissing
                  ? 'font-body italic text-neutral-400 text-sm pt-1.5'
                  : 'font-display font-bold text-neutral-900'
              }`}
            >
              {deposit.text}
            </p>
            <span className="mt-0.5 font-body text-[11px] text-neutral-500 block">
              {deposit.isZero ? 'Zero deposit specified' : 'Refundable deposit'}
            </span>
          </div>

          <div className="rounded-lg bg-[#FAFAF8] border border-neutral-200/70 p-4">
            <span className="font-body text-xs text-neutral-500 block">Maintenance</span>
            <p
              className={`mt-1 text-xl tabular-nums ${
                maintenance.isMissing
                  ? 'font-body italic text-neutral-400 text-sm pt-1.5'
                  : 'font-display font-bold text-neutral-900'
              }`}
            >
              {maintenance.text}
            </p>
            <span className="mt-0.5 font-body text-[11px] text-neutral-500 block">
              {maintenance.isZero ? 'Zero monthly maintenance recorded' : 'Society charges'}
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-neutral-100">
          <div>
            <dt className="font-body text-xs text-neutral-500">Lease Duration</dt>
            <dd
              className={`mt-1 text-sm ${
                leaseDuration
                  ? 'font-display font-semibold text-neutral-900'
                  : 'font-body italic text-neutral-400'
              }`}
            >
              {leaseDuration || MISSING_VALUE_LABEL}
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Available From</dt>
            <dd
              className={`mt-1 text-sm tabular-nums ${
                availableFrom === MISSING_VALUE_LABEL
                  ? 'font-body italic text-neutral-400'
                  : 'font-display font-semibold text-neutral-900'
              }`}
            >
              {availableFrom}
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Notice Period</dt>
            <dd
              className={`mt-1 text-sm ${
                noticePeriod
                  ? 'font-display font-semibold text-neutral-900'
                  : 'font-body italic text-neutral-400'
              }`}
            >
              {noticePeriod || MISSING_VALUE_LABEL}
            </dd>
          </div>

          <div>
            <dt className="font-body text-xs text-neutral-500">Possession</dt>
            <dd
              className={`mt-1 text-sm ${
                possessionLabel === MISSING_VALUE_LABEL
                  ? 'font-body italic text-neutral-400'
                  : 'font-display font-semibold text-neutral-900'
              }`}
            >
              {possessionLabel}
            </dd>
          </div>
        </dl>
      </section>
    );
  }

  return null;
}
