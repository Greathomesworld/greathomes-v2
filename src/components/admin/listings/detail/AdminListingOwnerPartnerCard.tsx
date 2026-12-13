'use client';

import React from 'react';
import { Lock, Mail, Phone, ShieldAlert, User } from 'lucide-react';
import type { AdminDetailListingData, AdminDetailListingKind } from '../listingDetailFormatters';
import { formatDateTime, MISSING_VALUE_LABEL } from '../listingDetailFormatters';

interface AdminListingOwnerPartnerCardProps {
  listing: AdminDetailListingData;
  mode: AdminDetailListingKind;
  canViewPrivateContacts: boolean;
}

/**
 * Section H — Owner / Partner Information + Record Audit.
 * Respects both server-side DTO redaction (`contactAccessGranted`) and
 * client-side staff capability checks. Never renders private contacts or
 * internal staff notes to roles without permission.
 */
export function AdminListingOwnerPartnerCard({
  listing,
  mode,
  canViewPrivateContacts,
}: AdminListingOwnerPartnerCardProps) {
  const partyType = listing.listingPartyType || listing.listingParty?.type || 'OWNER';
  const isOwner = partyType === 'OWNER';
  const contactsAllowed =
    canViewPrivateContacts && listing.contactAccessGranted !== false;

  const primaryName = isOwner ? listing.ownerName : listing.brokerName;
  const primaryPhone = isOwner ? listing.ownerPhone : listing.brokerPhone;
  const primaryEmail = isOwner ? listing.ownerEmail : listing.brokerEmail;

  const showSecondaryPrivatePhone =
    contactsAllowed &&
    Boolean(listing.privatePhone) &&
    listing.privatePhone !== primaryPhone;
  const showSecondaryPrivateEmail =
    contactsAllowed &&
    Boolean(listing.privateEmail) &&
    listing.privateEmail !== primaryEmail;

  const partyHeading = isOwner
    ? mode === 'RENTAL'
      ? 'Owner / Landlord'
      : 'Property Owner'
    : 'Listing Partner';

  return (
    <div className="space-y-6">
      <section
        aria-label="Owner or Partner Information"
        className="bg-white border border-neutral-200/90 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-accent shrink-0" />
            <h3 className="font-display text-sm font-bold text-neutral-900">
              Owner / Partner Information
            </h3>
          </div>
          <span className="font-body text-[11px] text-neutral-500">
            {isOwner ? 'Owner Listed' : 'Partner Listed'}
          </span>
        </div>

        <dl className="space-y-3 text-xs">
          <div>
            <dt className="font-body text-neutral-500">Listing Party</dt>
            <dd className="mt-0.5 font-display text-sm font-semibold text-neutral-900">
              {partyHeading}
            </dd>
          </div>

          {listing.listingPartyDisplayName && (
            <div>
              <dt className="font-body text-neutral-500">Display Name</dt>
              <dd className="mt-0.5 font-body text-sm text-neutral-800">
                {listing.listingPartyDisplayName}
              </dd>
            </div>
          )}

          {!contactsAllowed ? (
            <div className="rounded-lg border border-neutral-200 bg-[#FAFAF8] p-3.5 flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 text-neutral-500 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-display text-xs font-semibold text-neutral-800">
                  Restricted Contact Information
                </p>
                <p className="font-body text-xs text-neutral-600 leading-relaxed">
                  Your staff role does not have permission to view private owner/partner contact details or internal CRM notes.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2.5 pt-2.5 border-t border-neutral-100">
                <div>
                  <dt className="font-body text-neutral-500">{partyHeading} Name</dt>
                  <dd className="mt-0.5 font-body text-sm text-neutral-900 flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                    {primaryName ? (
                      <span className="font-medium">{primaryName}</span>
                    ) : (
                      <span className="italic text-neutral-400 text-xs">{MISSING_VALUE_LABEL}</span>
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-body text-neutral-500">{partyHeading} Phone</dt>
                  <dd className="mt-0.5 font-mono text-xs text-neutral-900 tabular-nums flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                    {primaryPhone ? (
                      <span className="font-semibold">{primaryPhone}</span>
                    ) : (
                      <span className="font-body italic text-neutral-400">{MISSING_VALUE_LABEL}</span>
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-body text-neutral-500">{partyHeading} Email</dt>
                  <dd className="mt-0.5 font-body text-xs text-neutral-800 flex items-center gap-1.5 break-all">
                    <Mail className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                    {primaryEmail ? (
                      <span>{primaryEmail}</span>
                    ) : (
                      <span className="italic text-neutral-400">{MISSING_VALUE_LABEL}</span>
                    )}
                  </dd>
                </div>

                {showSecondaryPrivatePhone && (
                  <div>
                    <dt className="font-body text-neutral-500">Alternate Private Phone</dt>
                    <dd className="mt-0.5 font-mono text-xs font-semibold text-neutral-900 tabular-nums">
                      {listing.privatePhone}
                    </dd>
                  </div>
                )}

                {showSecondaryPrivateEmail && (
                  <div>
                    <dt className="font-body text-neutral-500">Alternate Private Email</dt>
                    <dd className="mt-0.5 font-body text-xs text-neutral-800 break-all">
                      {listing.privateEmail}
                    </dd>
                  </div>
                )}
              </div>

              {(listing.source || listing.crmId || listing.internalNotes) && (
                <div className="space-y-2 pt-3 border-t border-neutral-100">
                  {listing.source && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="font-body text-neutral-500">Lead Source</dt>
                      <dd className="font-display font-semibold text-neutral-800">
                        {listing.source}
                      </dd>
                    </div>
                  )}
                  {listing.crmId && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="font-body text-neutral-500">CRM Reference</dt>
                      <dd className="font-mono text-neutral-800">{listing.crmId}</dd>
                    </div>
                  )}
                  {listing.internalNotes && (
                    <div className="space-y-1">
                      <dt className="font-body text-neutral-500">Staff Operations Notes</dt>
                      <dd className="rounded-lg bg-[#FAFAF8] border border-neutral-200/80 p-2.5 font-body text-xs text-neutral-700 whitespace-pre-line">
                        {listing.internalNotes}
                      </dd>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </dl>
      </section>

      {/* Record Audit Metadata */}
      <section
        aria-label="Record Audit Metadata"
        className="bg-[#FAFAF8] border border-neutral-200/80 rounded-xl p-4 space-y-2 text-xs font-body text-neutral-600"
      >
        <h4 className="font-display text-xs font-semibold text-neutral-700">
          Record Audit
        </h4>
        <dl className="space-y-1.5">
          <div className="flex items-start justify-between gap-3">
            <dt className="text-neutral-500 shrink-0">Listing ID</dt>
            <dd className="font-mono text-[11px] text-neutral-800 text-right break-all select-all">
              {listing.id}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500 shrink-0">Created</dt>
            <dd className="font-mono text-[11px] text-neutral-800 tabular-nums text-right">
              {formatDateTime(listing.createdAt)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500 shrink-0">Last Updated</dt>
            <dd className="font-mono text-[11px] text-neutral-800 tabular-nums text-right">
              {formatDateTime(listing.updatedAt)}
            </dd>
          </div>
          {listing.verifiedBy && (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-500 shrink-0">Verified By</dt>
              <dd className="font-display font-semibold text-neutral-800 text-right">
                {listing.verifiedBy}
              </dd>
            </div>
          )}
        </dl>
      </section>
    </div>
  );
}
