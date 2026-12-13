import type { PrivateStorageEnvPrefix } from '@/src/domain/media/storage/privateStorageProvider';

const STRICT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PORTFOLIO_PDF_KEY_REGEX =
  /^(?:(prod|preview|dev)\/)?portfolios\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/v([1-9]\d{0,5})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.pdf$/;

export const MAX_PORTFOLIO_VERSION_NUMBER = 999_999 as const;

export interface PortfolioPdfObjectKeyParams {
  readonly portfolioId: string;
  readonly versionId: string;
  readonly versionNumber: number;
}

export interface ParsedPortfolioPdfObjectKey {
  readonly envPrefix: PrivateStorageEnvPrefix | null;
  readonly portfolioId: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly relativeKey: string;
}

export function isStrictPortfolioPdfUuid(value: unknown): value is string {
  return typeof value === 'string' && STRICT_UUID_REGEX.test(value.trim());
}

export function assertValidPortfolioPdfVersionNumber(versionNumber: unknown): number {
  if (
    typeof versionNumber !== 'number' ||
    !Number.isInteger(versionNumber) ||
    versionNumber < 1 ||
    versionNumber > MAX_PORTFOLIO_VERSION_NUMBER
  ) {
    throw new Error(
      `Invalid portfolio PDF versionNumber '${String(versionNumber)}'. Expected a positive integer between 1 and ${MAX_PORTFOLIO_VERSION_NUMBER}.`
    );
  }
  return versionNumber;
}

/**
 * Generates a strictly PII-free private object key matching:
 * `portfolios/{portfolioId}/v{versionNumber}-{versionId}.pdf`
 *
 * The active environment prefix (`prod/`, `preview/`, or `dev/`) is applied and
 * enforced automatically by `PrivateStorageProvider` (`normalizePrivateStorageKey`).
 */
export function buildPortfolioPdfRelativeObjectKey(params: PortfolioPdfObjectKeyParams): string {
  if (!isStrictPortfolioPdfUuid(params.portfolioId)) {
    throw new Error('Invalid portfolioId: expected a valid UUID for private PDF object key.');
  }
  if (!isStrictPortfolioPdfUuid(params.versionId)) {
    throw new Error('Invalid versionId: expected a valid UUID for private PDF object key.');
  }
  const versionNumber = assertValidPortfolioPdfVersionNumber(params.versionNumber);

  const normalizedPortfolioId = params.portfolioId.trim().toLowerCase();
  const normalizedVersionId = params.versionId.trim().toLowerCase();

  return `portfolios/${normalizedPortfolioId}/v${versionNumber}-${normalizedVersionId}.pdf`;
}

/**
 * Validates and parses a relative or environment-prefixed portfolio PDF object key.
 * Strictly rejects path traversal, arbitrary filenames, or non-UUID segments.
 */
export function parsePortfolioPdfObjectKey(rawKey: string): ParsedPortfolioPdfObjectKey {
  if (typeof rawKey !== 'string' || !rawKey.trim()) {
    throw new Error('Portfolio PDF storage key must be a non-empty string.');
  }
  const trimmed = rawKey.trim();
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new Error('Security violation: invalid characters or traversal in portfolio PDF object key.');
  }

  const match = PORTFOLIO_PDF_KEY_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(
      'Invalid portfolio PDF storage key format. Expected "[prod|preview|dev/]portfolios/{portfolioUuid}/v{versionNumber}-{versionUuid}.pdf".'
    );
  }

  const envPrefix = (match[1] as PrivateStorageEnvPrefix | undefined) ?? null;
  const portfolioId = match[2];
  const versionNumber = Number(match[3]);
  const versionId = match[4];

  assertValidPortfolioPdfVersionNumber(versionNumber);

  return {
    envPrefix,
    portfolioId,
    versionId,
    versionNumber,
    relativeKey: `portfolios/${portfolioId}/v${versionNumber}-${versionId}.pdf`,
  };
}

/**
 * Builds a clean, ASCII-safe, PII-free attachment filename for client download headers
 * (uses portfolio code + version number only — never embeds client contact info or raw user input).
 */
export function buildSafePortfolioPdfDownloadFilename(params: {
  readonly portfolioCode?: string | null;
  readonly versionNumber: number;
}): string {
  const versionNumber = assertValidPortfolioPdfVersionNumber(params.versionNumber);
  const rawCode = typeof params.portfolioCode === 'string' ? params.portfolioCode.trim() : '';
  const sanitizedCode = rawCode
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  if (sanitizedCode) {
    return `Great-Homes-Portfolio-${sanitizedCode}-v${versionNumber}.pdf`;
  }
  return `Great-Homes-Portfolio-v${versionNumber}.pdf`;
}

/**
 * Builds a header-injection-safe `Content-Disposition` attachment header value.
 */
export function buildPortfolioPdfContentDisposition(rawFilename: string): string {
  const cleaned = (rawFilename || '')
    .replace(/[\r\n\0"\\/;]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 120);

  const safeFilename = cleaned && cleaned.toLowerCase().endsWith('.pdf')
    ? cleaned
    : `${cleaned || 'Great-Homes-Portfolio'}.pdf`;

  return `attachment; filename="${safeFilename}"`;
}
