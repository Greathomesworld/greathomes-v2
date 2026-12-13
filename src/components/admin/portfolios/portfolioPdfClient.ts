import type {
  PortfolioDetailDto,
  PortfolioVersionSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';

export type PortfolioPdfFormatChoice = 'desktop' | 'mobile';

export interface PortfolioPdfGenerationResponseDto {
  version: PortfolioVersionSummaryDto;
  format: 'DESKTOP_A4' | 'MOBILE_9_16';
  formatLabel: PortfolioPdfFormatChoice;
  includeFloorPlanPages: boolean;
  pdfFilename: string;
  pdfFileSizeBytes: number;
  pdfPageCount: number;
  pdfChecksumSha256: string;
  templateVersion: string;
  generatorVersion: string;
  idempotent: boolean;
  renderDurationMs: number | null;
  downloadPath: string;
}

export class PortfolioPdfClientError extends Error {
  public readonly status: number;
  public readonly code: string | null;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string | null = null,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PortfolioPdfClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface PortfolioPdfReadiness {
  canOpenDialog: boolean;
  canSubmit: boolean;
  disabledReason: string | null;
  activeGeneratingVersion: PortfolioVersionSummaryDto | null;
  hasUnsavedChanges: boolean;
}

export interface DownloadTriggerResult {
  filename: string;
  byteLength: number;
  contentType: string;
  versionHeader: string | null;
  formatHeader: string | null;
}

export interface PortfolioPdfRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface PortfolioPdfGenerateOptions extends PortfolioPdfRequestOptions {
  includeFloorPlanPages?: boolean;
}

export interface PortfolioPdfDownloadOptions extends PortfolioPdfRequestOptions {
  triggerBrowserDownload?: (blob: Blob, filename: string) => void;
}

/**
 * Resolves the canonical client format choice (`desktop` | `mobile`)
 * from a persisted version's `templateVersion` or format string.
 */
export function resolvePdfFormatChoiceFromTemplateVersion(
  templateVersionOrFormat: string | null | undefined
): PortfolioPdfFormatChoice | null {
  const normalized = (templateVersionOrFormat || '').trim().toLowerCase();
  if (!normalized) return null;
  if (
    normalized === 'desktop' ||
    normalized === 'desktop_a4' ||
    normalized === 'desktop-a4' ||
    normalized.includes('desktop')
  ) {
    return 'desktop';
  }
  if (
    normalized === 'mobile' ||
    normalized === 'mobile_9_16' ||
    normalized === 'mobile-9-16' ||
    normalized.includes('mobile')
  ) {
    return 'mobile';
  }
  return null;
}

/**
 * Formats a persisted template version or format key into an unambiguous UI label.
 */
export function formatPdfFormatDisplayLabel(
  templateVersionOrFormat: string | null | undefined
): 'Desktop A4' | 'Mobile 9:16' | null {
  const choice = resolvePdfFormatChoiceFromTemplateVersion(templateVersionOrFormat);
  if (choice === 'desktop') return 'Desktop A4';
  if (choice === 'mobile') return 'Mobile 9:16';
  return null;
}

/**
 * Formats byte sizes cleanly for admin PDF metadata. Never invents metadata.
 */
export function formatPdfFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

/**
 * Formats PDF page counts cleanly for admin metadata. Never invents metadata.
 */
export function formatPdfPageCount(pages: number | null | undefined): string {
  if (typeof pages !== 'number' || !Number.isFinite(pages) || pages <= 0) {
    return '—';
  }
  const rounded = Math.round(pages);
  return rounded === 1 ? '1 page' : `${rounded} pages`;
}

/**
 * Formats the frozen `includeFloorPlanPages` option for admin summaries and PDF History.
 * Historical versions without the field always display as `External Link Only`.
 */
export function formatPdfFloorPlanOptionLabel(
  includeFloorPlanPages: boolean | null | undefined
): 'Included' | 'External Link Only' {
  return includeFloorPlanPages === true ? 'Included' : 'External Link Only';
}

/**
 * Orders version records in strict reverse chronological order:
 * highest versionNumber first, tie-breaking on newest generatedAt timestamp.
 */
export function sortPortfolioVersionsReverseChronological(
  versions: readonly PortfolioVersionSummaryDto[]
): PortfolioVersionSummaryDto[] {
  return [...versions].sort((a, b) => {
    if (b.versionNumber !== a.versionNumber) {
      return b.versionNumber - a.versionNumber;
    }
    const timeA = Date.parse(a.generationCompletedAt || a.generatedAt || a.createdAt || '') || 0;
    const timeB = Date.parse(b.generationCompletedAt || b.generatedAt || b.createdAt || '') || 0;
    return timeB - timeA;
  });
}

/**
 * Returns the active `GENERATING` version if one exists for the portfolio.
 */
export function findActiveGeneratingVersion(
  versions: readonly PortfolioVersionSummaryDto[]
): PortfolioVersionSummaryDto | null {
  const sorted = sortPortfolioVersionsReverseChronological(versions);
  return sorted.find((ver) => ver.versionStatus === 'GENERATING') ?? null;
}

/**
 * Enforces strict backend-aligned PDF download eligibility in the UI:
 * - Caller must have `portfolio.read` capability
 * - Version status MUST be `READY` (never `GENERATING`, `FAILED`, or `SUPERSEDED`)
 * - Valid stored PDF metadata (`pdfFilename` and positive `pdfFileSizeBytes`) must exist
 */
export function isPdfVersionDownloadable(
  version: PortfolioVersionSummaryDto,
  canRead: boolean
): boolean {
  if (!canRead) return false;
  if (version.versionStatus !== 'READY') return false;
  if (!version.pdfFilename || !version.pdfFilename.trim()) return false;
  if (
    typeof version.pdfFileSizeBytes !== 'number' ||
    !Number.isFinite(version.pdfFileSizeBytes) ||
    version.pdfFileSizeBytes <= 0
  ) {
    return false;
  }
  return true;
}

/**
 * Evaluates portfolio readiness for PDF generation strictly against existing backend rules.
 */
export function evaluatePortfolioPdfReadiness(input: {
  portfolio: Pick<PortfolioDetailDto, 'status' | 'itemCount'>;
  versions: readonly PortfolioVersionSummaryDto[];
  canPublish: boolean;
  hasUnsavedChanges?: boolean;
}): PortfolioPdfReadiness {
  const hasUnsavedChanges = Boolean(input.hasUnsavedChanges);
  const activeGeneratingVersion = findActiveGeneratingVersion(input.versions);

  if (!input.canPublish) {
    return {
      canOpenDialog: false,
      canSubmit: false,
      disabledReason: 'You do not have permission to generate portfolio PDFs.',
      activeGeneratingVersion,
      hasUnsavedChanges,
    };
  }

  if (input.portfolio.status === 'ARCHIVED') {
    return {
      canOpenDialog: false,
      canSubmit: false,
      disabledReason: 'Archived portfolios cannot generate PDFs. Restore the portfolio first.',
      activeGeneratingVersion,
      hasUnsavedChanges,
    };
  }

  if (input.portfolio.itemCount <= 0) {
    return {
      canOpenDialog: false,
      canSubmit: false,
      disabledReason: 'Add at least one property to the shortlist before generating a PDF.',
      activeGeneratingVersion,
      hasUnsavedChanges,
    };
  }

  if (activeGeneratingVersion) {
    return {
      canOpenDialog: true,
      canSubmit: false,
      disabledReason: `PDF generation for version v${activeGeneratingVersion.versionNumber} is already in progress.`,
      activeGeneratingVersion,
      hasUnsavedChanges,
    };
  }

  if (hasUnsavedChanges) {
    return {
      canOpenDialog: true,
      canSubmit: false,
      disabledReason: 'Save your unsaved portfolio edits before generating a PDF.',
      activeGeneratingVersion: null,
      hasUnsavedChanges: true,
    };
  }

  return {
    canOpenDialog: true,
    canSubmit: true,
    disabledReason: null,
    activeGeneratingVersion: null,
    hasUnsavedChanges: false,
  };
}

/**
 * Extracts a safe `.pdf` filename from an HTTP `Content-Disposition` header,
 * falling back cleanly to a sanitized version of `fallbackFilename`.
 */
export function extractDownloadFilenameFromHeader(
  contentDisposition: string | null | undefined,
  fallbackFilename: string
): string {
  const sanitize = (raw: string): string => {
    const cleaned = raw
      .replace(/[\r\n]/g, '')
      .replace(/[/\\:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return 'GreatHomes-Portfolio.pdf';
    return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
  };

  if (contentDisposition) {
    const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        return sanitize(decodeURIComponent(utf8Match[1].trim()));
      } catch {
        // Fall through to quoted filename parsing
      }
    }
    const quotedMatch = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i);
    if (quotedMatch?.[1]) {
      return sanitize(quotedMatch[1]);
    }
    const bareMatch = contentDisposition.match(/filename\s*=\s*([^;]+)/i);
    if (bareMatch?.[1]) {
      return sanitize(bareMatch[1]);
    }
  }

  return sanitize(fallbackFilename);
}

/**
 * Translates HTTP/API errors into clear, safe, advisor-friendly messages
 * without exposing internal stack traces, secrets, or private storage keys.
 */
export function mapPortfolioPdfErrorMessage(err: unknown): string {
  if (err instanceof PortfolioPdfClientError) {
    if (err.status === 401) {
      return 'Your admin session has expired. Please sign in again and retry.';
    }
    if (err.status === 403) {
      return 'You do not have permission to perform this PDF action for this portfolio.';
    }
    if (err.code === 'VERSION_GENERATION_IN_PROGRESS' || err.status === 409) {
      if (err.code === 'PDF_NOT_READY') {
        return 'This portfolio version is not available for download. Only Ready PDFs can be downloaded.';
      }
      if (err.code === 'PDF_OPTIONS_MISMATCH') {
        return 'This portfolio version was locked with different PDF options. Please generate a new version with the desired settings.';
      }
      if (err.code === 'VERSION_GENERATION_IN_PROGRESS') {
        return 'PDF generation is already in progress for this portfolio. Refresh status to check completion.';
      }
      return err.message || 'This portfolio state changed before the request completed. Refresh and try again.';
    }
    if (err.code === 'INVALID_PDF_FORMAT') {
      return 'Please select either Desktop A4 or Mobile 9:16 before generating.';
    }
    if (err.code === 'PDF_RENDER_TIMEOUT' || err.status === 504) {
      return 'PDF generation took longer than expected and timed out. Your portfolio is intact — please try again.';
    }
    if (err.code === 'PRIVATE_STORAGE_UNAVAILABLE' || err.status === 503) {
      return 'Secure PDF storage is temporarily unavailable. Your portfolio is intact — please try again shortly.';
    }
    if (err.code === 'STORED_PDF_MISSING' || err.code === 'STORED_PDF_CORRUPTED') {
      return 'The stored PDF file could not be verified. Please generate a new version.';
    }
    return err.message || 'Unable to complete the PDF request. Please try again.';
  }

  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return 'The PDF request timed out before completing. Refresh PDF History to check if the version finished.';
    }
    return err.message || 'An unexpected network error occurred while communicating with the server.';
  }

  return 'An unexpected error occurred. Please try again.';
}

async function parseErrorResponse(res: Response, fallbackMessage: string): Promise<PortfolioPdfClientError> {
  const json = await res.json().catch(() => null);
  const message =
    typeof json?.error === 'string' && json.error.trim()
      ? json.error.trim()
      : fallbackMessage;
  const code = typeof json?.code === 'string' && json.code.trim() ? json.code.trim() : null;
  const details =
    json?.details && typeof json.details === 'object'
      ? (json.details as Record<string, unknown>)
      : undefined;
  return new PortfolioPdfClientError(message, res.status, code, details);
}

/**
 * Initiates a new immutable portfolio version and generates its PDF in the
 * explicitly selected format (`desktop` or `mobile`).
 * Calls `POST /api/admin/portfolios/[id]/versions/generate`.
 */
export async function generatePortfolioPdf(
  portfolioId: string,
  format: PortfolioPdfFormatChoice | null | undefined,
  options: PortfolioPdfGenerateOptions = {}
): Promise<PortfolioPdfGenerationResponseDto> {
  if (format !== 'desktop' && format !== 'mobile') {
    throw new PortfolioPdfClientError(
      'Please select a PDF format (Desktop A4 or Mobile 9:16) before generating.',
      400,
      'INVALID_PDF_FORMAT'
    );
  }

  const payload: { format: PortfolioPdfFormatChoice; includeFloorPlanPages?: boolean } = {
    format,
  };
  if (typeof options.includeFloorPlanPages === 'boolean') {
    payload.includeFloorPlanPages = options.includeFloorPlanPages;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const res = await fetchFn(
    `/api/admin/portfolios/${encodeURIComponent(portfolioId)}/versions/generate`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to generate portfolio PDF.');
  }

  const json = await res.json().catch(() => null);
  if (!json?.data || !json.data.version) {
    throw new PortfolioPdfClientError(
      'Received an unexpected response after generating the PDF. Refresh PDF History to verify status.',
      502,
      'INVALID_RESPONSE'
    );
  }

  return json.data as PortfolioPdfGenerationResponseDto;
}

/**
 * Generates or idempotently confirms an existing portfolio version PDF via
 * `POST /api/admin/portfolios/[id]/versions/[versionId]/generate`.
 */
export async function generateExistingVersionPdf(
  portfolioId: string,
  versionId: string,
  format: PortfolioPdfFormatChoice | null | undefined,
  options: PortfolioPdfGenerateOptions = {}
): Promise<PortfolioPdfGenerationResponseDto> {
  if (format !== 'desktop' && format !== 'mobile') {
    throw new PortfolioPdfClientError(
      'Please select a PDF format (Desktop A4 or Mobile 9:16) before generating.',
      400,
      'INVALID_PDF_FORMAT'
    );
  }

  const payload: { format: PortfolioPdfFormatChoice; includeFloorPlanPages?: boolean } = {
    format,
  };
  if (typeof options.includeFloorPlanPages === 'boolean') {
    payload.includeFloorPlanPages = options.includeFloorPlanPages;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const res = await fetchFn(
    `/api/admin/portfolios/${encodeURIComponent(portfolioId)}/versions/${encodeURIComponent(versionId)}/generate`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to generate portfolio version PDF.');
  }

  const json = await res.json().catch(() => null);
  if (!json?.data || !json.data.version) {
    throw new PortfolioPdfClientError(
      'Received an unexpected response from the PDF generator.',
      502,
      'INVALID_RESPONSE'
    );
  }

  return json.data as PortfolioPdfGenerationResponseDto;
}

/**
 * Default browser Blob download helper that always cleans up the temporary object URL.
 */
function defaultTriggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors in constrained environments
      }
    }, 0);
  }
}

/**
 * Downloads an authenticated portfolio version PDF exclusively through the
 * application endpoint `GET /api/admin/portfolios/[id]/versions/[versionId]/download`.
 * Never uses public/signed R2 URLs or exposes storage keys.
 */
export async function downloadPortfolioVersionPdf(
  params: {
    portfolioId: string;
    versionId: string;
    fallbackFilename?: string | null;
    format?: PortfolioPdfFormatChoice | null;
  },
  options: PortfolioPdfDownloadOptions = {}
): Promise<DownloadTriggerResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const query = params.format ? `?format=${encodeURIComponent(params.format)}` : '';
  const url = `/api/admin/portfolios/${encodeURIComponent(params.portfolioId)}/versions/${encodeURIComponent(params.versionId)}/download${query}`;

  const res = await fetchFn(url, {
    method: 'GET',
    headers: {
      Accept: 'application/pdf',
    },
    credentials: 'same-origin',
    cache: 'no-store',
    signal: options.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to download portfolio PDF.');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/pdf')) {
    throw new PortfolioPdfClientError(
      'Server did not return a valid PDF document.',
      502,
      'INVALID_PDF_CONTENT_TYPE'
    );
  }

  const blob = await res.blob();
  if (!blob || blob.size <= 0) {
    throw new PortfolioPdfClientError(
      'Downloaded PDF document was empty.',
      502,
      'EMPTY_PDF_DOWNLOAD'
    );
  }

  const filename = extractDownloadFilenameFromHeader(
    res.headers.get('content-disposition'),
    params.fallbackFilename || 'GreatHomes-Portfolio.pdf'
  );

  const trigger = options.triggerBrowserDownload ?? defaultTriggerBrowserDownload;
  trigger(blob, filename);

  return {
    filename,
    byteLength: blob.size,
    contentType,
    versionHeader: res.headers.get('x-portfolio-version'),
    formatHeader: res.headers.get('x-portfolio-pdf-format'),
  };
}
