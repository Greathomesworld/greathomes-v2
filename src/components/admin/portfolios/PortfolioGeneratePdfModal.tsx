'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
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
  PortfolioPdfClientError,
  type PortfolioPdfFormatChoice,
  type PortfolioPdfGenerationResponseDto,
  downloadPortfolioVersionPdf,
  evaluatePortfolioPdfReadiness,
  formatPdfFileSize,
  formatPdfFloorPlanOptionLabel,
  formatPdfFormatDisplayLabel,
  formatPdfPageCount,
  generatePortfolioPdf,
  mapPortfolioPdfErrorMessage,
} from './portfolioPdfClient';

export interface PortfolioGeneratePdfModalProps {
  isOpen: boolean;
  portfolio: PortfolioDetailDto;
  versions: PortfolioVersionSummaryDto[];
  canPublish: boolean;
  canRead: boolean;
  hasUnsavedChanges: boolean;
  unsavedAreas?: string[];
  onClose: () => void;
  onNavigateToUnsaved?: () => void;
  onGenerated: (result: PortfolioPdfGenerationResponseDto) => Promise<void> | void;
  onRefreshStatus: () => Promise<void> | void;
  onOpenHistory: () => void;
}

interface FormatOptionMeta {
  value: PortfolioPdfFormatChoice;
  title: string;
  subtitle: string;
  detail: string;
  icon: React.ReactNode;
}

const FORMAT_OPTIONS: readonly FormatOptionMeta[] = [
  {
    value: 'desktop',
    title: 'Desktop A4',
    subtitle: 'A4 Portrait · Print-friendly layout',
    detail: 'Structured for laptops, desktops, boardroom screens, and high-resolution printing.',
    icon: <Monitor className="w-5 h-5" />,
  },
  {
    value: 'mobile',
    title: 'Mobile 9:16',
    subtitle: 'Phone-friendly portrait format',
    detail: 'Sized for vertical mobile viewing and direct client review on smartphones.',
    icon: <Smartphone className="w-5 h-5" />,
  },
];

export function PortfolioGeneratePdfModal({
  isOpen,
  portfolio,
  versions,
  canPublish,
  canRead,
  hasUnsavedChanges,
  unsavedAreas = [],
  onClose,
  onNavigateToUnsaved,
  onGenerated,
  onRefreshStatus,
  onOpenHistory,
}: PortfolioGeneratePdfModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<PortfolioPdfFormatChoice | null>(null);
  const [includeFloorPlanPages, setIncludeFloorPlanPages] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictActive, setConflictActive] = useState(false);
  const [result, setResult] = useState<PortfolioPdfGenerationResponseDto | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedFormat(null);
    setIncludeFloorPlanPages(false);
    setSelectionError(null);
    setSubmitting(false);
    submittingRef.current = false;
    setErrorMessage(null);
    setConflictActive(false);
    setResult(null);
    setDownloading(false);
    setDownloadError(null);
    setRefreshingStatus(false);
  }, [isOpen, portfolio.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submittingRef.current) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const readiness = evaluatePortfolioPdfReadiness({
    portfolio,
    versions,
    canPublish,
    hasUnsavedChanges,
  });

  const activeGenerating = readiness.activeGeneratingVersion;

  const handleSelectFormat = (choice: PortfolioPdfFormatChoice) => {
    if (submitting) return;
    setSelectedFormat(choice);
    setSelectionError(null);
    setErrorMessage(null);
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) {
      return;
    }

    if (!selectedFormat) {
      setSelectionError('Please choose either Desktop A4 or Mobile 9:16 before generating.');
      return;
    }

    if (!readiness.canSubmit) {
      setErrorMessage(
        readiness.disabledReason || 'Portfolio is not currently eligible for PDF generation.'
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSelectionError(null);
    setErrorMessage(null);
    setConflictActive(false);
    setDownloadError(null);

    try {
      const generated = await generatePortfolioPdf(portfolio.id, selectedFormat, {
        includeFloorPlanPages,
      });
      setResult(generated);
      await onGenerated(generated);
    } catch (err) {
      if (
        err instanceof PortfolioPdfClientError &&
        (err.code === 'VERSION_GENERATION_IN_PROGRESS' || err.status === 409)
      ) {
        setConflictActive(true);
      }
      setErrorMessage(mapPortfolioPdfErrorMessage(err));
      try {
        await onRefreshStatus();
      } catch {
        // Never mask the primary generation error if background status refresh fails
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRefreshStatus = async () => {
    if (refreshingStatus) return;
    setRefreshingStatus(true);
    setErrorMessage(null);
    try {
      await onRefreshStatus();
      setConflictActive(false);
    } catch (err) {
      setErrorMessage(mapPortfolioPdfErrorMessage(err));
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleDownloadGenerated = async () => {
    if (!result || !canRead || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadPortfolioVersionPdf({
        portfolioId: portfolio.id,
        versionId: result.version.id,
        fallbackFilename: result.pdfFilename,
        format: result.formatLabel,
      });
    } catch (err) {
      setDownloadError(mapPortfolioPdfErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const handleGenerateAnother = () => {
    setResult(null);
    setSelectedFormat(null);
    setIncludeFloorPlanPages(false);
    setSelectionError(null);
    setErrorMessage(null);
    setDownloadError(null);
    setConflictActive(false);
  };

  const selectedFormatLabel = formatPdfFormatDisplayLabel(selectedFormat);
  const generatedFormatLabel = result
    ? formatPdfFormatDisplayLabel(result.formatLabel || result.templateVersion) || 'PDF'
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="generate-pdf-modal-title"
      aria-describedby="generate-pdf-modal-description"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="bg-white border border-neutral-200 rounded-xl shadow-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        data-testid="generate-portfolio-pdf-dialog"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E85D3F] shrink-0" />
              <h2
                id="generate-pdf-modal-title"
                className="text-base font-display font-bold text-neutral-900"
              >
                Generate Portfolio PDF
              </h2>
            </div>
            <p
              id="generate-pdf-modal-description"
              className="text-xs font-body text-neutral-500 mt-1"
            >
              Create a client-ready PDF from the saved portfolio.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close Generate Portfolio PDF dialog"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Context summary strip */}
          <div className="p-3.5 rounded-xl bg-[#FAFAF8] border border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs font-body">
            <div className="min-w-0">
              <div className="font-display font-semibold text-neutral-900 truncate">
                {portfolio.title}
              </div>
              <div className="text-neutral-500 font-mono tabular-nums mt-0.5">
                {portfolio.portfolioCode} · {portfolio.itemCount}{' '}
                {portfolio.itemCount === 1 ? 'property' : 'properties'}
              </div>
            </div>
            <AdminBadge variant={portfolio.status} size="sm" />
          </div>

          {/* Unsaved Changes Guard */}
          {!result && hasUnsavedChanges && (
            <div
              className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3"
              role="alert"
              data-testid="generate-pdf-unsaved-warning"
            >
              <div className="flex items-start gap-2.5 text-xs font-body text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-display font-semibold text-amber-950">
                    Unsaved changes detected
                  </p>
                  <p className="leading-relaxed">
                    PDFs are generated strictly from the saved portfolio snapshot. Please save your
                    pending edits in{' '}
                    <span className="font-semibold">
                      {unsavedAreas.length > 0 ? unsavedAreas.join(' and ') : 'this workspace'}
                    </span>{' '}
                    before generating a new PDF.
                  </p>
                </div>
              </div>
              {onNavigateToUnsaved && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToUnsaved();
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-display font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100"
                  >
                    Go Back &amp; Save Changes
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Active Generation In Progress Conflict Banner */}
          {!result && (activeGenerating || conflictActive) && (
            <div
              className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3"
              role="status"
              data-testid="generate-pdf-active-conflict"
            >
              <div className="flex items-start gap-2.5 text-xs font-body text-amber-900">
                <Loader2 className="w-4 h-4 text-amber-700 animate-spin shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-display font-semibold text-amber-950">
                    {activeGenerating
                      ? `Version v${activeGenerating.versionNumber} is currently generating`
                      : 'Another PDF generation is already in progress'}
                  </p>
                  <p className="leading-relaxed">
                    Wait for the active generation to finish before starting another version. You
                    can refresh status below or view PDF History.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={refreshingStatus}
                  onClick={() => void handleRefreshStatus()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-display font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                  {refreshingStatus ? 'Refreshing...' : 'Refresh Status'}
                </button>
              </div>
            </div>
          )}

          {/* Success State */}
          {result ? (
            <div className="space-y-4" data-testid="generate-pdf-success-panel">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-display font-bold text-emerald-950">
                      PDF Ready for Download
                    </h3>
                    <AdminBadge variant={result.version.versionStatus} size="sm" />
                  </div>
                  <p className="text-xs font-body text-emerald-900 leading-relaxed">
                    Version <span className="font-mono font-semibold">v{result.version.versionNumber}</span>{' '}
                    ({generatedFormatLabel}) has been generated from the frozen snapshot and stored
                    securely.
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl border border-neutral-200 bg-white text-xs font-body">
                <div>
                  <dt className="text-neutral-500">Format</dt>
                  <dd className="text-neutral-900 font-display font-semibold mt-0.5">
                    {generatedFormatLabel}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Version</dt>
                  <dd className="text-neutral-900 font-mono font-bold tabular-nums mt-0.5">
                    v{result.version.versionNumber}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-neutral-500">Filename</dt>
                  <dd
                    className="text-neutral-900 font-mono text-[11px] break-all mt-0.5"
                    data-testid="generate-pdf-success-filename"
                  >
                    {result.pdfFilename}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Pages</dt>
                  <dd className="text-neutral-900 font-mono tabular-nums mt-0.5">
                    {formatPdfPageCount(result.pdfPageCount)}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">File Size</dt>
                  <dd className="text-neutral-900 font-mono tabular-nums mt-0.5">
                    {formatPdfFileSize(result.pdfFileSizeBytes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Floor Plan Pages</dt>
                  <dd
                    className="text-neutral-900 font-display font-semibold mt-0.5"
                    data-testid="generate-pdf-success-floor-plans"
                  >
                    {formatPdfFloorPlanOptionLabel(
                      result.includeFloorPlanPages ?? result.version.includeFloorPlanPages
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Generated</dt>
                  <dd className="text-neutral-900 tabular-nums mt-0.5">
                    {formatPortfolioDateTime(
                      result.version.generationCompletedAt || result.version.generatedAt
                    )}
                  </dd>
                </div>
              </dl>

              {downloadError && (
                <div
                  className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-body text-rose-700"
                  role="alert"
                >
                  {downloadError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenHistory();
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-neutral-800 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                >
                  <History className="w-4 h-4" />
                  View PDF History
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleGenerateAnother}
                    className="min-h-[44px] px-4 py-2 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50"
                  >
                    Generate Another Format
                  </button>
                  {canRead && (
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={() => void handleDownloadGenerated()}
                      data-testid="generate-pdf-success-download"
                      className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50"
                    >
                      {downloading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Downloading...
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          Download PDF
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : submitting ? (
            <div
              className="py-8 px-4 text-center space-y-3 rounded-xl border border-neutral-200 bg-[#FAFAF8]"
              role="status"
              aria-live="polite"
              data-testid="generate-pdf-loading-panel"
            >
              <Loader2 className="w-8 h-8 text-[#E85D3F] animate-spin mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-display font-bold text-neutral-900">
                  Generating {selectedFormatLabel || 'Portfolio'} PDF...
                </p>
                <p className="text-xs font-body text-neutral-600 max-w-md mx-auto leading-relaxed">
                  Freezing the saved portfolio snapshot, rendering the document, and storing it
                  securely. Please keep this window open until completion.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-display font-semibold uppercase tracking-wider text-neutral-600">
                  Select PDF Format *
                </p>
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  role="radiogroup"
                  aria-label="PDF format options"
                >
                  {FORMAT_OPTIONS.map((option) => {
                    const isSelected = selectedFormat === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-testid={`pdf-format-option-${option.value}`}
                        disabled={submitting}
                        onClick={() => handleSelectFormat(option.value)}
                        className={`text-left p-4 rounded-xl border transition-all min-h-[116px] flex flex-col justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/30 ${
                          isSelected
                            ? 'border-[#E85D3F] bg-[#E85D3F]/5 ring-1 ring-[#E85D3F]'
                            : 'border-neutral-200 bg-white hover:border-neutral-300 hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-[#E85D3F] text-white'
                                : 'bg-neutral-100 text-neutral-700'
                            }`}
                          >
                            {option.icon}
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                              isSelected
                                ? 'border-[#E85D3F] bg-[#E85D3F]'
                                : 'border-neutral-300 bg-white'
                            }`}
                            aria-hidden="true"
                          >
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </div>
                        <div className="space-y-0.5">
                          <div className="text-sm font-display font-bold text-neutral-900">
                            {option.title}
                          </div>
                          <div className="text-xs font-display font-medium text-[#C94429]">
                            {option.subtitle}
                          </div>
                          <p className="text-[11px] font-body text-neutral-500 leading-relaxed pt-0.5">
                            {option.detail}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Floor Plan Pages Toggle */}
              <div className="rounded-xl border border-neutral-200 bg-[#FAFAF8] p-3.5">
                <label
                  htmlFor="generate-pdf-include-floor-plans"
                  className={`flex items-start gap-3 min-h-[44px] ${
                    submitting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    id="generate-pdf-include-floor-plans"
                    type="checkbox"
                    checked={includeFloorPlanPages}
                    disabled={submitting}
                    onChange={(e) => setIncludeFloorPlanPages(e.target.checked)}
                    data-testid="pdf-include-floor-plans-checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-[#E85D3F] accent-[#E85D3F] focus:ring-[#E85D3F]/30 shrink-0"
                  />
                  <div className="space-y-0.5">
                    <span className="block text-xs font-display font-semibold text-neutral-900">
                      Include Floor Plan Pages
                    </span>
                    <span className="block text-[11px] font-body text-neutral-600 leading-relaxed">
                      Include detailed configuration information and available floor-plan images
                      after the property profiles.
                    </span>
                  </div>
                </label>
              </div>

              {selectionError && (
                <p
                  className="text-xs font-body text-rose-700"
                  role="alert"
                  data-testid="generate-pdf-selection-error"
                >
                  {selectionError}
                </p>
              )}

              {errorMessage && (
                <div
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2"
                  role="alert"
                  data-testid="generate-pdf-error-banner"
                >
                  <p className="text-xs font-body text-rose-800 leading-relaxed">{errorMessage}</p>
                  {!conflictActive && !activeGenerating && (
                    <p className="text-[11px] font-body text-rose-700">
                      Your portfolio remains intact. You can safely retry generating the PDF below.
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] font-body text-neutral-500 leading-relaxed">
                Each generation creates a new format-locked portfolio version from the saved
                snapshot. Previous versions remain recorded in PDF History.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="px-6 py-4 border-t border-neutral-200 bg-[#FAFAF8] flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-display font-semibold text-neutral-700 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || !readiness.canSubmit || conflictActive}
              onClick={() => void handleSubmit()}
              data-testid="generate-pdf-submit-button"
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-display font-semibold text-white bg-[#E85D3F] rounded-lg hover:bg-[#D14D31] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating...
                </>
              ) : errorMessage ? (
                <>
                  <RefreshCw className="w-4 h-4" />
                  Try Again
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4" />
                  Generate PDF
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
