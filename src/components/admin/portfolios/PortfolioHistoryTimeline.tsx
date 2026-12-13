'use client';

import React from 'react';
import Link from 'next/link';
import { Clock, Eye } from 'lucide-react';
import { AdminBadge } from '../AdminBadge';
import { formatPortfolioDateTime } from './portfolioFormatters';
import type { PortfolioHistoryEventDto } from '@/src/domain/portfolios/dto/portfolioDto';

interface PortfolioHistoryTimelineProps {
  events: PortfolioHistoryEventDto[];
  emptyMessage?: string;
  showPortfolioLink?: boolean;
  onInspectVersion?: (portfolioId: string, versionId: string) => void;
}

export function PortfolioHistoryTimeline({
  events,
  emptyMessage = 'No portfolio history activity recorded yet.',
  showPortfolioLink = true,
  onInspectVersion,
}: PortfolioHistoryTimelineProps) {
  if (!events || events.length === 0) {
    return (
      <div className="bg-white border border-neutral-200 rounded-xl p-10 text-center space-y-2">
        <Clock className="w-6 h-6 text-neutral-400 mx-auto" />
        <p className="text-sm font-body text-neutral-600">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-neutral-200 rounded-xl divide-y divide-neutral-100">
      {events.map((event) => (
        <div
          key={event.id}
          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70 transition-colors"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <AdminBadge variant={event.category} size="sm" />
              <span className="text-sm font-display font-semibold text-neutral-900">
                {event.title}
              </span>
              {event.versionNumber !== null && event.versionNumber !== undefined && (
                <span className="text-xs font-mono text-neutral-500">
                  v{event.versionNumber}
                </span>
              )}
            </div>

            <p className="text-xs font-body text-neutral-700 leading-relaxed">
              {event.summary}
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-body text-neutral-500">
              {showPortfolioLink && event.portfolioId && (
                <>
                  <Link
                    href={`/admin/portfolios/${encodeURIComponent(event.portfolioId)}`}
                    className="font-mono text-neutral-800 hover:text-[#E85D3F] hover:underline"
                  >
                    {event.portfolioCode || event.portfolioTitle || 'View Portfolio'}
                  </Link>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {event.clientName && (
                <>
                  <span>{event.clientName}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>
                By {event.actorStaffName || event.actorRole?.replace(/_/g, ' ') || 'Staff'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatPortfolioDateTime(event.occurredAt)}</span>
            </div>
          </div>

          {event.portfolioId && event.versionId && onInspectVersion && (
            <button
              type="button"
              onClick={() => onInspectVersion(event.portfolioId!, event.versionId!)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              Inspect Snapshot
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
