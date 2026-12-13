'use client';

import React, { useEffect, useState } from 'react';
import { X, Star, FileCheck2, ExternalLink } from 'lucide-react';
import { AdminBadge } from '../AdminBadge';
import {
  formatBudgetRange,
  formatPortfolioDateTime,
} from './portfolioFormatters';
import type { PortfolioVersionDetailDto } from '@/src/domain/portfolios/dto/portfolioDto';

interface PortfolioVersionInspectorModalProps {
  portfolioId: string | null;
  versionId: string | null;
  onClose: () => void;
}

export function PortfolioVersionInspectorModal({
  portfolioId,
  versionId,
  onClose,
}: PortfolioVersionInspectorModalProps) {
  const isOpen = Boolean(portfolioId && versionId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<PortfolioVersionDetailDto | null>(null);

  useEffect(() => {
    if (!portfolioId || !versionId) {
      setVersion(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(
      `/api/admin/portfolios/${encodeURIComponent(portfolioId)}/versions/${encodeURIComponent(versionId)}`,
      { credentials: 'same-origin', cache: 'no-store' }
    )
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.data) {
          throw new Error(json?.error || 'Unable to load version snapshot');
        }
        return json.data as PortfolioVersionDetailDto;
      })
      .then((data) => {
        if (!cancelled) setVersion(data);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Unable to load version snapshot');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [portfolioId, versionId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const header = version?.portfolioHeaderSnapshot;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Read-only Portfolio Version Snapshot Inspector"
    >
      <div
        className="bg-white border border-neutral-200 rounded-xl shadow-xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-display font-bold text-neutral-900">
                {version ? `Version v${version.versionNumber} Snapshot` : 'Version Snapshot Inspector'}
              </h3>
              {version && <AdminBadge variant={version.versionStatus} size="sm" />}
            </div>
            <p className="text-xs font-body text-neutral-500 mt-0.5">
              Immutable read-only snapshot record. PDF generation and sharing remain scoped to later phases.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshot inspector"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="space-y-3">
              <div className="h-24 bg-neutral-100 rounded-xl animate-pulse" />
              <div className="h-40 bg-neutral-100 rounded-xl animate-pulse" />
            </div>
          ) : error ? (
            <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700">
              {error}
            </div>
          ) : version && header ? (
            <>
              {/* Header Snapshot */}
              <section className="p-4 rounded-xl bg-[#FAFAF8] border border-neutral-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono text-neutral-500">
                      {header.portfolioCode}
                    </span>
                    <h4 className="text-base font-display font-bold text-neutral-900">
                      {header.title}
                    </h4>
                    {header.subtitle && (
                      <p className="text-xs font-body text-neutral-600 mt-0.5">
                        {header.subtitle}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-xs font-body text-neutral-500 tabular-nums">
                    <div>Prepared {formatPortfolioDateTime(version.generatedAt)}</div>
                    {version.generatedByStaffName && (
                      <div>By {version.generatedByStaffName}</div>
                    )}
                  </div>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-neutral-200 text-xs font-body">
                  <div>
                    <dt className="text-neutral-500">Client Brief</dt>
                    <dd className="text-neutral-900 font-semibold mt-0.5">
                      {header.clientName} ({header.clientTransactionIntent})
                    </dd>
                    <dd className="text-neutral-600 tabular-nums">
                      {formatBudgetRange(header.clientBudgetMin, header.clientBudgetMax)}
                      {header.clientCity ? ` · ${header.clientCity}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Advisor Signature</dt>
                    <dd className="text-neutral-900 font-semibold mt-0.5">
                      {header.advisorName || '—'}
                    </dd>
                    <dd className="text-neutral-600">
                      {[header.advisorRole, header.advisorEmail].filter(Boolean).join(' · ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-neutral-500">Snapshot Policy</dt>
                    <dd className="text-neutral-900 mt-0.5 tabular-nums">
                      Share expiry: {version.shareExpiryDays}d · Brochure: {version.brochureAccessExpiryDays}d
                    </dd>
                    <dd className="text-neutral-600">
                      Comparison matrix: {header.showComparisonMatrix ? 'Included' : 'Hidden'}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Snapshotted Items */}
              <section className="space-y-3">
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-neutral-500">
                  Snapshotted Properties ({version.items.length})
                </h4>
                {version.items.length === 0 ? (
                  <p className="text-xs font-body text-neutral-500">
                    No snapshotted property items stored on this version.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {version.items.map((item) => (
                      <div
                        key={item.id}
                        className="p-4 rounded-xl border border-neutral-200 bg-white space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-mono text-neutral-500">
                                #{item.sortOrder + 1}
                              </span>
                              <span className="text-sm font-display font-bold text-neutral-900">
                                {item.snapshotData?.title || 'Curated Property'}
                              </span>
                              <AdminBadge variant="DEFAULT" label={item.itemType.replace('_', ' ')} size="sm" />
                              {item.recommendationTier === 'BEST_MATCH' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E85D3F]/10 border border-[#E85D3F]/25 text-[11px] font-display font-semibold text-[#C94429]">
                                  <Star className="w-3 h-3 fill-[#E85D3F] text-[#E85D3F]" />
                                  Best Match
                                </span>
                              )}
                              {item.recommendationTier === 'ALTERNATIVE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[11px] font-display font-semibold text-sky-800">
                                  Alternative
                                </span>
                              )}
                              {!item.recommendationTier && item.advisorRecommended && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-display font-semibold text-amber-800">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                  Recommended
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-body text-neutral-600 mt-0.5">
                              {[
                                item.snapshotData?.localityName,
                                item.snapshotData?.cityName,
                                item.snapshotData?.configurationSummary,
                                item.snapshotData?.areaSummary,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-sm font-display font-bold text-neutral-900 tabular-nums">
                              {item.displayedPriceLabel}
                            </div>
                            {item.isPriceOverride && (
                              <span className="text-[11px] font-body text-[#C94429]">
                                Indicative override
                              </span>
                            )}
                          </div>
                        </div>

                        {item.advisorNotes && (
                          <p className="text-xs font-body text-neutral-700 bg-[#FAFAF8] p-2.5 rounded-lg border border-neutral-100">
                            {item.advisorNotes}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-body text-neutral-500">
                          <div className="flex items-center gap-3">
                            {item.snapshotData?.reraVerified && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <FileCheck2 className="w-3.5 h-3.5" />
                                RERA Verified
                              </span>
                            )}
                            {item.includeBrochureLink && (
                              <span>Brochure link included</span>
                            )}
                          </div>
                          {item.canonicalPublicUrl && (
                            <span className="inline-flex items-center gap-1 font-mono text-neutral-500">
                              <ExternalLink className="w-3 h-3" />
                              {item.canonicalPublicUrl}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
