'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { X, PlusCircle, Edit3, Briefcase, ExternalLink } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';
import { AdminBadge } from '../AdminBadge';
import {
  formatBudgetRange,
  formatPortfolioDate,
  formatPropertyTypeLabel,
} from './portfolioFormatters';
import type {
  PortfolioClientDto,
  PortfolioSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

interface PortfolioClientDetailDrawerProps {
  client: PortfolioClientDto | null;
  onClose: () => void;
  onEdit: (client: PortfolioClientDto) => void;
}

export function PortfolioClientDetailDrawer({
  client,
  onClose,
  onEdit,
}: PortfolioClientDetailDrawerProps) {
  const { hasCapability } = useAdminAuth();
  const canUpdate = hasCapability('portfolio.update');
  const canCreate = hasCapability('portfolio.create');

  const [portfolios, setPortfolios] = useState<PortfolioSummaryDto[]>([]);
  const [loadingPortfolios, setLoadingPortfolios] = useState(false);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    setLoadingPortfolios(true);
    fetch(`/api/admin/portfolios?clientId=${encodeURIComponent(client.id)}&limit=10`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => res.json().catch(() => null))
      .then((json) => {
        if (!cancelled) {
          setPortfolios(Array.isArray(json?.data) ? json.data : []);
        }
      })
      .catch(() => {
        if (!cancelled) setPortfolios([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPortfolios(false);
      });

    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    if (!client) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [client, onClose]);

  if (!client) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Client details for ${client.fullName}`}
    >
      <div
        className="w-full max-w-lg bg-white h-full border-l border-neutral-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-display font-bold text-neutral-900 truncate">
                {client.fullName}
              </h2>
              <AdminBadge variant={client.transactionIntent} size="sm" />
            </div>
            <p className="text-xs font-body text-neutral-500 mt-1">
              {[client.city || 'City unspecified', `Added ${formatPortfolioDate(client.createdAt)}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close client details"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Action Strip */}
          <div className="flex flex-wrap items-center gap-2.5">
            {canCreate && (
              <Link
                href={`/admin/portfolios/new?clientId=${encodeURIComponent(client.id)}`}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors"
              >
                <PlusCircle className="w-4 h-4" />
                Create Portfolio
              </Link>
            )}
            {canUpdate && (
              <button
                type="button"
                onClick={() => onEdit(client)}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                Edit Client
              </button>
            )}
          </div>

          {/* Contact & Ownership */}
          <section className="space-y-3 pt-2 border-t border-neutral-100">
            <h3 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
              Contact & Assignment
            </h3>
            <dl className="grid grid-cols-2 gap-3 text-xs font-body">
              <div>
                <dt className="text-neutral-500">Phone</dt>
                <dd className="text-neutral-900 font-medium mt-0.5">{client.phone || '—'}</dd>
              </div>
              <div>
                <dt className="text-neutral-500">WhatsApp</dt>
                <dd className="text-neutral-900 font-medium mt-0.5">
                  {client.whatsappNumber || '—'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-neutral-500">Email</dt>
                <dd className="text-neutral-900 font-medium mt-0.5 break-all">
                  {client.email || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Assigned Advisor</dt>
                <dd className="text-neutral-900 font-medium mt-0.5">
                  {client.assignedStaffName || 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Created By</dt>
                <dd className="text-neutral-900 font-medium mt-0.5">
                  {client.createdByStaffName || '—'}
                </dd>
              </div>
              {(client.customerId || client.sourceEnquiryId) && (
                <div className="col-span-2">
                  <dt className="text-neutral-500">CRM Reference Links</dt>
                  <dd className="text-neutral-700 mt-1 font-mono text-[11px] space-y-0.5">
                    {client.customerId && <div>Customer ID: {client.customerId}</div>}
                    {client.sourceEnquiryId && <div>Enquiry ID: {client.sourceEnquiryId}</div>}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Requirements */}
          <section className="space-y-3 pt-4 border-t border-neutral-100">
            <h3 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
              Property Requirements
            </h3>
            <dl className="space-y-3 text-xs font-body">
              <div>
                <dt className="text-neutral-500">Budget Range</dt>
                <dd className="text-sm font-display font-semibold text-neutral-900 mt-0.5 tabular-nums">
                  {formatBudgetRange(client.budgetMin, client.budgetMax)}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Preferred Bedrooms</dt>
                <dd className="text-neutral-900 mt-0.5">
                  {client.preferredBedrooms && client.preferredBedrooms.length > 0
                    ? client.preferredBedrooms.map((b) => `${b} BHK`).join(' · ')
                    : 'Flexible'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Preferred Property Types</dt>
                <dd className="text-neutral-900 mt-0.5">
                  {client.preferredPropertyTypes && client.preferredPropertyTypes.length > 0
                    ? client.preferredPropertyTypes.map(formatPropertyTypeLabel).join(' · ')
                    : 'Any'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Preferred Micro-Markets</dt>
                <dd className="text-neutral-900 mt-0.5">
                  {client.preferredLocations && client.preferredLocations.length > 0
                    ? client.preferredLocations.join(' · ')
                    : 'Unspecified'}
                </dd>
              </div>
              {client.requirementSummary && (
                <div>
                  <dt className="text-neutral-500">Requirement Summary</dt>
                  <dd className="text-neutral-800 mt-0.5 leading-relaxed whitespace-pre-line">
                    {client.requirementSummary}
                  </dd>
                </div>
              )}
              {client.notes && (
                <div>
                  <dt className="text-neutral-500">Internal Advisor Notes</dt>
                  <dd className="text-neutral-700 mt-0.5 leading-relaxed whitespace-pre-line bg-[#FAFAF8] p-3 rounded-lg border border-neutral-200">
                    {client.notes}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Client Portfolios */}
          <section className="space-y-3 pt-4 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                Client Portfolios ({client.portfolioCount ?? portfolios.length})
              </h3>
            </div>
            {loadingPortfolios ? (
              <div className="h-16 bg-neutral-100 rounded-lg animate-pulse" />
            ) : portfolios.length === 0 ? (
              <p className="text-xs font-body text-neutral-500 py-2">
                No portfolios created for this client yet.
              </p>
            ) : (
              <div className="space-y-2">
                {portfolios.map((pf) => (
                  <Link
                    key={pf.id}
                    href={`/admin/portfolios/${encodeURIComponent(pf.id)}`}
                    className="block p-3 rounded-lg border border-neutral-200 hover:border-neutral-400 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-neutral-500">
                        {pf.portfolioCode}
                      </span>
                      <AdminBadge variant={pf.status} size="sm" />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-sm font-display font-semibold text-neutral-900 truncate">
                        {pf.title}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </div>
                    <div className="mt-1 text-[11px] font-body text-neutral-500 tabular-nums flex items-center gap-2">
                      <Briefcase className="w-3 h-3" />
                      <span>{pf.itemCount} / 12 properties</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {pf.latestVersionNumber > 0
                          ? `v${pf.latestVersionNumber}`
                          : 'No versions'}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
