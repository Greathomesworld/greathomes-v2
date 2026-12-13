'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  CANONICAL_ATTESTATION_VERSION,
  CANONICAL_OWNER_DECLARATION_TEXT,
  CANONICAL_PARTNER_ATTESTATION_TEXT,
  type ListingSource,
} from '@/src/domain/propertySubmission/validation';

export interface AuthorityConsentStepProps {
  customerName?: string | null;
  customerPhone?: string | null;
  listingSource: ListingSource;
  ownerDeclarationAccepted: boolean;
  partnerAttestationAccepted: boolean;
  onOwnerDeclarationChange: (accepted: boolean) => void;
  onPartnerAttestationChange: (accepted: boolean) => void;
}

export const AuthorityConsentStep = React.memo(function AuthorityConsentStep({
  customerName,
  customerPhone,
  listingSource,
  ownerDeclarationAccepted,
  partnerAttestationAccepted,
  onOwnerDeclarationChange,
  onPartnerAttestationChange,
}: AuthorityConsentStepProps) {
  const isOwner = listingSource === 'OWNER';
  const isChecked = isOwner ? ownerDeclarationAccepted : partnerAttestationAccepted;

  return (
    <div className="mt-5 space-y-4">
      {/* Checklist-first Declaration Card matching Reference Bottom #4 */}
      {isOwner ? (
        <div
          className={`rounded-2xl border p-5 transition ${
            isChecked
              ? 'border-[#E85D3F] bg-[#FFF8F5]'
              : 'border-[#E6E0D7] bg-white'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#1A1918]">
              Property Owner Authority Declaration
            </h3>
          </div>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#555555] font-body">
            {CANONICAL_OWNER_DECLARATION_TEXT}
          </p>

          <label className="mt-4 flex min-h-[48px] items-start gap-3.5 rounded-xl border border-[#EEE7DE] bg-white px-4 py-3.5 cursor-pointer select-none hover:border-[#D9CFC2] transition">
            <input
              type="checkbox"
              checked={ownerDeclarationAccepted}
              onChange={(e) => onOwnerDeclarationChange(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#D9D5D0] accent-[#E85D3F] focus:ring-2 focus:ring-[#E85D3F]/30 cursor-pointer"
            />
            <span className="text-sm font-medium text-[#1A1918] font-body leading-relaxed">
              I confirm that I am the legal owner (or authorized representative) of this property
              and have the authority to submit it for verification by Great Homes.
            </span>
          </label>
        </div>
      ) : (
        <div
          className={`rounded-2xl border p-5 transition ${
            isChecked
              ? 'border-[#E85D3F] bg-[#FFF8F5]'
              : 'border-[#E6E0D7] bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#1A1918]">
              Authorized Partner Owner-Consent Attestation
            </h3>
            <span className="rounded-full bg-[#EDF8F2] px-2.5 py-0.5 text-xs font-semibold text-[#218C5A] font-display">
              Partner Identity Verified
            </span>
          </div>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#555555] font-body">
            {CANONICAL_PARTNER_ATTESTATION_TEXT}
          </p>

          <label className="mt-4 flex min-h-[48px] items-start gap-3.5 rounded-xl border border-[#EEE7DE] bg-white px-4 py-3.5 cursor-pointer select-none hover:border-[#D9CFC2] transition">
            <input
              type="checkbox"
              checked={partnerAttestationAccepted}
              onChange={(e) => onPartnerAttestationChange(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#D9D5D0] accent-[#E85D3F] focus:ring-2 focus:ring-[#E85D3F]/30 cursor-pointer"
            />
            <span className="text-sm font-medium text-[#1A1918] font-body leading-relaxed">
              I explicitly attest under my verified partner identity ({customerName}) that the
              property owner has authorized this submission on Great Homes.
            </span>
          </label>
        </div>
      )}

      {/* Privacy & Verification Reassurance Box matching Reference Bottom #4 */}
      <div className="flex items-start gap-3 rounded-xl border border-[#ECE4D8] bg-[#FCF8F3] p-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF2EE] text-[#C87A4B]">
          <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
        </span>
        <p className="text-xs sm:text-sm leading-relaxed text-[#5C554B] font-body">
          Your information is kept secure and will be used only for listing verification and genuine
          enquiries. No physical ownership deeds or PDF documents are collected in this step.
        </p>
      </div>

      {/* Compact Authenticated Submitter & Consent Version Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EEEAE2] bg-[#FCFAF7] px-4 py-3 text-xs text-[#6E6A65] font-body">
        <div>
          <span className="font-semibold text-[#1A1918]">
            {customerName} {customerPhone ? `(${customerPhone})` : ''}
          </span>
          <span className="mx-2 text-[#CFC8BE]">·</span>
          <span>
            Submission Source:{' '}
            <strong className="font-semibold text-[#1A1918]">{listingSource}</strong>
          </span>
        </div>
        <span className="font-display text-[11px] font-medium tabular-nums">
          Consent Version: {CANONICAL_ATTESTATION_VERSION}
        </span>
      </div>
    </div>
  );
});
