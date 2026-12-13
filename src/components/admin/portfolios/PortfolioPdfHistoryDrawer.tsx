'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  PortfolioDetailDto,
  PortfolioVersionSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import { AdminBadge } from '../AdminBadge';
import { formatPortfolioDateTime } from './portfolioFormatters';
import {
  downloadPortfolioVersionPdf,
  evaluatePortfolioPdfReadiness,
  findActiveGeneratingVersion,
  formatPdfFileSize,
  formatPdfFloorPlanOptionLabel,
  formatPdfFormatDisplayLabel,
  formatPdfPageCount,
  isPdfVersionDownloadable,
  mapPortfolioPdfErrorMessage,
  resolvePdfFormatChoiceFromTemplateVersion,
  sortPortfolioVersionsReverseChronological,
} from './portfolioPdfClient';

export interface PortfolioPdfHistoryDrawerProps {
  isOpen: boolean;
  portfolio: PortfolioDetailDto;
  versions: PortfolioVersionSummaryDto[];
  loading: boolean;
  error: string | null;
  canPublish: boolean;
  canRead: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
  onOpenGeneratePdf: () => void;
  onInspectVersion?: (portfolioId: string, versionId: string) => void;
}

const MAX_GENERATING_POLL_ATTEMPTS = 6;
const GENERATING_POLL_INTERVAL_MS = 5000;

export function PortfolioPdfHistoryDrawer({
  isOpen,
  portfolio,
  versions,
  loading,
  error,
  canPublish,
  canRead,
  onClose,
  onRefresh,
  onOpenGeneratePdf,
  onInspectVersion,
}: PortfolioPdfHistoryDrawerProps) {
  const [downloadingVersionId, setDownloadingVersionId] = useState<string | null>(null);
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);

  const pollCountRef = useRef(0);
  const sortedVersions = useMemo(
    () => sortPortfolioVersionsReverseChronological(versions),
    [versions]
  );
  const activeGenerating = useMemo(
    () => findActiveGeneratingVersion(sortedVersions),
    [sortedVersions]
  );

  const readiness = evaluatePortfolioPdfReadiness({
    portfolio,
    versions: sortedVersions,
    canPublish,
  });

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

  useEffect(() => {
    if (!isOpen || !activeGenerating) {
      pollCountRef.current = 0;
      return;
    }

    const timer = setInterval(() => {
      if (pollCountRef.current >= MAX_GENERATING_POLL_ATTEMPTS) {
        clearInterval(timer);
        return;
      }
      pollCountRef.current += 1;
      void onRefresh();
    }, GENERATING_POLL_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, [isOpen, activeGenerating, onRefresh]);

  if (!isOpen) return null;

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    pollCountRef.current = 0;
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleDownload = async (version: PortfolioVersionSummaryDto) => {
    if (!isPdfVersionDownloadable(version, canRead) || downloadingVersionId) {
      return;
    }

    setDownloadingVersionId(version.id);
    setDownloadErrors((prev) => {
      if (!(version.id in prev)) return prev;
      const next = { ...prev };
      delete next[version.id];
      return next;
    });

    try {
      const formatChoice = resolvePdfFormatChoiceFromTemplateVersion(version.templateVersion);
      await downloadPortfolioVersionPdf({
        portfolioId: portfolio.id,
        versionId: version.id,
        fallbackFilename: version.pdfFilename,
        format: formatChoice,
      });
    } catch (err) {
      setDownloadErrors((prev) => ({
        ...prev,
        [version.id]: mapPortfolioPdfErrorMessage(err),
      }));
    } finally {
      setDownloadingVersionId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-history-drawer-title"
    >
      <div
        className="w-full max-w-xl bg-white h-full border-l border-neutral-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        data-testid="portfolio-pdf-history-drawer"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#E85D3F] shrink-0" />
              <h2
                id="pdf-history-drawer-title"
                className="text-lg font-display font-bold text-neutral-900 truncate"
              >
                PDF History
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-[11px] font-mono font-semibold tabular-nums text-neutral-700">
                {sortedVersions.length}
              </span>
            </div>
            <p className="text-xs font-body text-neutral-500 mt-1 truncate">
              {portfolio.portfolioCode} · {portfolio.title}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void handleManualRefresh()}
              aria-label="Refresh PDF History"
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing || loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF History"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start justify-between gap-3 text-xs font-body text-rose-800"
              role="alert"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                className="px-2.5 py-1 text-xs font-display font-semibold text-rose-900 bg-white border border-rose-300 rounded-lg hover:bg-rose-100 shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loading && sortedVersions.length === 0 ? (
            <div className="space-y-3" data-testid="pdf-history-loading">
              <div className="h-28 rounded-xl border border-neutral-200 bg-neutral-50 animate-pulse" />
              <div className="h-28 rounded-xl border border-neutral-200 bg-neutral-50 animate-pulse" />
            </div>
          ) : sortedVersions.length === 0 ? (
            <div
              className="p-8 rounded-xl border border-dashed border-neutral-300 bg-[#FAFAF8] text-center space-y-3"
              data-testid="pdf-history-empty-state"
            >
              <div className="w-11 h-11 rounded-full bg-white border border-neutral-200 flex items-center justify-center mx-auto text-neutral-500">
                <FileText className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-display font-bold text-neutral-900">
                  No PDFs generated yet.
                </h3>
                <p className="text-xs font-body text-neutral-600 max-w-sm mx-auto leading-relaxed">
                  Generate a Desktop or Mobile PDF to create the first client-ready portfolio
                  document.
                </p>
              </div>
              {canPublish && (
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={!readiness.canOpenDialog}
                    title={readiness.disabledReason || undefined}
                    onClick={() => {
                      onClose();
                      onOpenGeneratePdf();
                    }}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileText className="w-4 h-4" />
                    Generate PDF
                  </button>
                  {!readiness.canOpenDialog && readiness.disabledReason && (
                    <p className="text-[11px] font-body text-neutral-500 mt-2">
                      {readiness.disabledReason}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="p-3 rounded-lg bg-[#FAFAF8] border border-neutral-200 text-[11px] font-body text-neutral-600 leading-relaxed">
                Each generated version is format-locked to Desktop A4 or Mobile 9:16. Only active{' '}
                <span className="font-semibold text-neutral-800">Ready</span> versions with stored
                PDF metadata can be downloaded.
              </div>

              <div className="space-y-3" data-testid="pdf-history-version-list">
                {sortedVersions.map((version) => {
                  const formatLabel = formatPdfFormatDisplayLabel(version.templateVersion);
                  const formatChoice = resolvePdfFormatChoiceFromTemplateVersion(
                    version.templateVersion
                  );
                  const downloadable = isPdfVersionDownloadable(version, canRead);
                  const isDownloadingThis = downloadingVersionId === version.id;
                  const versionError = downloadErrors[version.id];

                  return (
                    <article
                      key={version.id}
                      data-testid={`pdf-history-item-v${version.versionNumber}`}
                      className="p-4 rounded-xl border border-neutral-200 bg-white space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-mono font-bold text-neutral-900 tabular-nums">
                              v{version.versionNumber}
                            </span>
                            <AdminBadge variant={version.versionStatus} size="sm" />
                            {formatLabel && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neutral-100 border border-neutral-200 text-[11px] font-display font-semibold text-neutral-800">
                                {formatChoice === 'mobile' ? (
                                  <Smartphone className="w-3 h-3 text-neutral-600" />
                                ) : (
                                  <Monitor className="w-3 h-3 text-neutral-600" />
                                )}
                                {formatLabel}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-body text-neutral-500 tabular-nums">
                            {formatPortfolioDateTime(
                              version.generationCompletedAt || version.generatedAt
                            )}
                            {version.generatedByStaffName
                              ? ` · ${version.generatedByStaffName}`
                              : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {onInspectVersion && (
                            <button
                              type="button"
                              onClick={() => onInspectVersion(portfolio.id, version.id)}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Inspect
                            </button>
                          )}

                          {downloadable && (
                            <button
                              type="button"
                              disabled={Boolean(downloadingVersionId)}
                              onClick={() => void handleDownload(version)}
                              data-testid={`pdf-history-download-v${version.versionNumber}`}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50"
                            >
                              {isDownloadingThis ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Downloading...
                                </>
                              ) : (
                                <>
                                  <Download className="w-3.5 h-3.5" />
                                  Download
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2.5 border-t border-neutral-100 text-xs font-body">
                        <div className="col-span-2 sm:col-span-4 min-w-0">
                          <dt className="text-[11px] text-neutral-500">Filename</dt>
                          <dd
                            className="text-neutral-900 font-mono text-[11px] truncate mt-0.5"
                            title={version.pdfFilename || undefined}
                          >
                            {version.pdfFilename || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-neutral-500">Pages</dt>
                          <dd className="text-neutral-800 font-mono tabular-nums mt-0.5">
                            {formatPdfPageCount(version.pdfPageCount)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-neutral-500">File Size</dt>
                          <dd className="text-neutral-800 font-mono tabular-nums mt-0.5">
                            {formatPdfFileSize(version.pdfFileSizeBytes)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-neutral-500">Items</dt>
                          <dd className="text-neutral-800 font-mono tabular-nums mt-0.5">
                            {version.itemCount}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-neutral-500">Floor Plans</dt>
                          <dd
                            className="text-neutral-800 font-display font-medium mt-0.5"
                            data-testid={`pdf-history-floor-plans-v${version.versionNumber}`}
                          >
                            {formatPdfFloorPlanOptionLabel(version.includeFloorPlanPages)}
                          </dd>
                        </div>
                      </dl>

                      {version.versionStatus === 'GENERATING' && (
                        <div className="flex items-center gap-2 text-[11px] font-body text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Generation in progress. Status refreshes automatically.</span>
                        </div>
                      )}

                      {version.versionStatus === 'FAILED' && version.failureReason && (
                        <div className="text-[11px] font-body text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                          {version.failureReason}
                        </div>
                      )}

                      {version.versionStatus === 'SUPERSEDED' && (
                        <div className="text-[11px] font-body text-neutral-500">
                          Superseded by a newer ready PDF version
                          {version.supersededAt
                            ? ` on ${formatPortfolioDateTime(version.supersededAt)}`
                            : ''}
                          .
                        </div>
                      )}

                      {versionError && (
                        <div
                          className="text-[11px] font-body text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"
                          role="alert"
                        >
                          {versionError}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-200 bg-[#FAFAF8] flex flex-wrap items-center justify-between gap-2.5">
          {canPublish ? (
            <button
              type="button"
              disabled={!readiness.canOpenDialog}
              title={readiness.disabledReason || undefined}
              onClick={() => {
                onClose();
                onOpenGeneratePdf();
              }}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileText className="w-4 h-4" />
              Generate New PDF
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
