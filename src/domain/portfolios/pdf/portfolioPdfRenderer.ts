import crypto from 'node:crypto';
import React from 'react';
import {
  Document,
  Image as PdfImage,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from '@react-pdf/renderer';
import type { DocumentProps } from '@react-pdf/renderer';
import {
  classifyPortfolioPdfRenderFailure,
  PortfolioPdfDiagnosticError,
} from '@/src/domain/portfolios/errors/portfolioPdfErrors';
import {
  loadPortfolioPdfBrandLogo,
  registerPortfolioPdfFonts,
} from '@/src/domain/portfolios/pdf/portfolioPdfFonts';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import { buildPortfolioEditorialDocument } from '@/src/domain/portfolios/pdf/templates/PortfolioEditorialDocument';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
  TEMPLATE_VERSION,
  type PortfolioPdfLayoutFormat,
  type PortfolioPdfRenderModel,
  type PortfolioPdfRenderOptions,
  type PortfolioPdfRenderResult,
  type PortfolioPdfRenderer,
  type PortfolioPdfSmokeDocumentInput,
  type ResolvedPdfImage,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';

export type ReactPdfDocumentBuilder = (
  model: PortfolioPdfRenderModel,
  format?: PortfolioPdfLayoutFormat
) => React.ReactElement<DocumentProps>;

export interface PdfBinaryValidationSummary {
  readonly byteLength: number;
  readonly checksumSha256: string;
  readonly pageCount: number;
  readonly hasPdfHeader: boolean;
  readonly hasEofMarker: boolean;
}

const PDF_HEADER_PREFIX = '%PDF-';
const PDF_EOF_MARKER = '%%EOF';

/**
 * Tracks buffers freshly rendered and validated inside `ReactPdfPortfolioRenderer`
 * so downstream validation and upload steps do not re-scan multi-MB PDFs or
 * re-hash identical bytes. `validatePortfolioPdfBinary()` remains uncached for
 * direct standalone verification callers.
 */
const prevalidatedRenderBufferCache = new WeakMap<Buffer, PdfBinaryValidationSummary>();

function assertServerOnlyRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      'PortfolioPdfRenderer is server-only and must never be imported into client components.'
    );
  }
}

function assertPdfHeaderAndEof(buffer: Buffer): { hasPdfHeader: boolean; hasEofMarker: boolean } {
  const headerSlice = buffer.subarray(0, 8).toString('latin1');
  const hasPdfHeader = headerSlice.startsWith(PDF_HEADER_PREFIX);
  if (!hasPdfHeader) {
    throw new Error(
      `PDF binary validation failed: expected header starting with "${PDF_HEADER_PREFIX}", received "${headerSlice}".`
    );
  }

  const tailWindow = buffer
    .subarray(Math.max(0, buffer.byteLength - 1024))
    .toString('latin1');
  const hasEofMarker = tailWindow.includes(PDF_EOF_MARKER);
  if (!hasEofMarker) {
    throw new Error(
      `PDF binary validation failed: missing trailing "${PDF_EOF_MARKER}" marker.`
    );
  }

  return { hasPdfHeader, hasEofMarker };
}

/**
 * Validates that a rendered buffer is a structurally valid, non-empty PDF binary
 * starting with `%PDF-` and terminating with `%%EOF`, and extracts SHA-256 + page count.
 * Scans `/Type` byte offsets via `Buffer.indexOf` without allocating a full-buffer string copy.
 */
export function validatePortfolioPdfBinary(buffer: Buffer): PdfBinaryValidationSummary {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new Error('PDF binary validation failed: rendered buffer is empty.');
  }

  const { hasPdfHeader, hasEofMarker } = assertPdfHeaderAndEof(buffer);

  // Count leaf page objects (`/Type /Page` excluding `/Type /Pages`) without copying the full buffer.
  let pageCount = 0;
  let searchOffset = 0;
  const typeMarker = '/Type';
  while (searchOffset < buffer.byteLength) {
    const idx = buffer.indexOf(typeMarker, searchOffset);
    if (idx === -1) break;
    const windowSlice = buffer
      .subarray(idx, Math.min(buffer.byteLength, idx + 64))
      .toString('latin1');
    if (/^\/Type\s*\/Page\b(?!s)/.test(windowSlice)) {
      pageCount++;
    }
    searchOffset = idx + typeMarker.length;
  }

  if (pageCount < 1) {
    throw new Error('PDF binary validation failed: detected zero PDF pages.');
  }

  const checksumSha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    byteLength: buffer.byteLength,
    checksumSha256,
    pageCount,
    hasPdfHeader,
    hasEofMarker,
  };
}

/**
 * Validates a freshly rendered PDF buffer once and caches its summary in a `WeakMap`
 * keyed by the `Buffer` identity so downstream generation/storage checks run in O(1).
 */
export function validateAndRememberRenderedPdfBinary(
  buffer: Buffer
): PdfBinaryValidationSummary {
  const cached = prevalidatedRenderBufferCache.get(buffer);
  if (cached && cached.byteLength === buffer.byteLength) {
    assertPdfHeaderAndEof(buffer);
    return cached;
  }
  const summary = validatePortfolioPdfBinary(buffer);
  prevalidatedRenderBufferCache.set(buffer, summary);
  return summary;
}

/**
 * Resolves a pre-validated summary if the exact rendered `Buffer` was already validated
 * by `ReactPdfPortfolioRenderer`, otherwise executes `validatePortfolioPdfBinary(buffer)` once.
 */
export function resolvePortfolioPdfBinaryValidation(
  buffer: Buffer
): PdfBinaryValidationSummary {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new Error('PDF binary validation failed: rendered buffer is empty.');
  }
  const cached = prevalidatedRenderBufferCache.get(buffer);
  if (cached && cached.byteLength === buffer.byteLength) {
    assertPdfHeaderAndEof(buffer);
    return cached;
  }
  return validatePortfolioPdfBinary(buffer);
}

const smokeStyles = StyleSheet.create({
  page: {
    backgroundColor: PORTFOLIO_PDF_THEME.colors.paperWhite,
    paddingTop: PORTFOLIO_PDF_THEME.page.margin.top,
    paddingRight: PORTFOLIO_PDF_THEME.page.margin.right,
    paddingBottom: PORTFOLIO_PDF_THEME.page.margin.bottom,
    paddingLeft: PORTFOLIO_PDF_THEME.page.margin.left,
    fontFamily: PORTFOLIO_PDF_THEME.fonts.body,
    color: PORTFOLIO_PDF_THEME.colors.inkPrimary,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: PORTFOLIO_PDF_THEME.colors.borderWarm,
  },
  logo: {
    width: 132,
    height: 17.8,
  },
  eyebrow: {
    ...PORTFOLIO_PDF_THEME.typography.eyebrow,
    color: PORTFOLIO_PDF_THEME.colors.brandAccent,
    textTransform: 'uppercase',
  },
  heroBox: {
    marginTop: 22,
    padding: 18,
    backgroundColor: PORTFOLIO_PDF_THEME.colors.paperWarm,
    borderLeftWidth: 3,
    borderLeftColor: PORTFOLIO_PDF_THEME.colors.brandAccent,
    borderRadius: 4,
  },
  title: {
    ...PORTFOLIO_PDF_THEME.typography.coverTitle,
    color: PORTFOLIO_PDF_THEME.colors.inkPrimary,
  },
  subtitle: {
    ...PORTFOLIO_PDF_THEME.typography.body,
    color: PORTFOLIO_PDF_THEME.colors.inkSecondary,
    marginTop: 8,
  },
  sectionHeading: {
    ...PORTFOLIO_PDF_THEME.typography.heading,
    color: PORTFOLIO_PDF_THEME.colors.inkPrimary,
    marginTop: 20,
    marginBottom: 8,
  },
  priceGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  priceCard: {
    flex: 1,
    padding: 12,
    backgroundColor: PORTFOLIO_PDF_THEME.colors.paperWarm,
    borderWidth: 1,
    borderColor: PORTFOLIO_PDF_THEME.colors.borderWarm,
    borderRadius: 4,
  },
  priceLabel: {
    ...PORTFOLIO_PDF_THEME.typography.specLabel,
    color: PORTFOLIO_PDF_THEME.colors.inkMuted,
    textTransform: 'uppercase',
  },
  priceValue: {
    ...PORTFOLIO_PDF_THEME.typography.priceHero,
    color: PORTFOLIO_PDF_THEME.colors.inkPrimary,
    marginTop: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  badgeVerified: {
    backgroundColor: PORTFOLIO_PDF_THEME.colors.verifiedGreenSoft,
    color: PORTFOLIO_PDF_THEME.colors.verifiedGreen,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 3,
    ...PORTFOLIO_PDF_THEME.typography.badge,
  },
  badgeAccent: {
    backgroundColor: PORTFOLIO_PDF_THEME.colors.brandAccentSoft,
    color: PORTFOLIO_PDF_THEME.colors.brandAccent,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 3,
    ...PORTFOLIO_PDF_THEME.typography.badge,
  },
  bodyBlock: {
    ...PORTFOLIO_PDF_THEME.typography.body,
    color: PORTFOLIO_PDF_THEME.colors.inkSecondary,
    marginTop: 12,
  },
  footer: {
    position: 'absolute',
    left: PORTFOLIO_PDF_THEME.page.margin.left,
    right: PORTFOLIO_PDF_THEME.page.margin.right,
    bottom: 24,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: PORTFOLIO_PDF_THEME.colors.borderWarm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    ...PORTFOLIO_PDF_THEME.typography.footer,
    color: PORTFOLIO_PDF_THEME.colors.inkMuted,
  },
});

function buildStage1SmokeDocument(
  input: PortfolioPdfSmokeDocumentInput,
  brandLogo: ResolvedPdfImage | null
): React.ReactElement<DocumentProps> {
  const title = input.title || 'GREAT HOMES — PDF ENGINE FOUNDATION';
  const subtitle =
    input.subtitle ||
    'Stage 1 compatibility smoke test verifying A4 portrait output, local OFL typography, transparent PNG brand logo embedding, and Indian Rupee (₹) Unicode rendering.';
  const samplePrices = input.samplePrices?.length
    ? input.samplePrices
    : ['₹85.00 L', '₹1.45 Cr', '₹42,000 / mo'];
  const generatedAtIso = input.generatedAtIso || new Date().toISOString();

  return React.createElement(
    Document,
    {
      title: 'Great Homes PDF Engine Foundation Smoke Test',
      author: 'Great Homes Advisory',
      subject: 'Phase 4 Stage 1 Compatibility Verification',
      creator: GENERATOR_VERSION,
      producer: TEMPLATE_VERSION,
    },
    React.createElement(
      Page,
      {
        size: PORTFOLIO_PDF_THEME.page.format,
        orientation: PORTFOLIO_PDF_THEME.page.orientation,
        style: smokeStyles.page,
      },
      React.createElement(
        View,
        { style: smokeStyles.headerRow },
        brandLogo
          ? React.createElement(PdfImage, {
              src: { data: brandLogo.buffer, format: brandLogo.format },
              style: smokeStyles.logo,
            })
          : React.createElement(Text, { style: smokeStyles.sectionHeading }, 'Great Homes'),
        React.createElement(
          Text,
          { style: smokeStyles.eyebrow },
          'STAGE 1 FOUNDATION CHECK'
        )
      ),
      React.createElement(
        View,
        { style: smokeStyles.heroBox },
        React.createElement(Text, { style: smokeStyles.title }, title),
        React.createElement(Text, { style: smokeStyles.subtitle }, subtitle)
      ),
      React.createElement(
        Text,
        { style: smokeStyles.sectionHeading },
        'Indian Rupee (₹) Currency & Plus Jakarta Sans Verification'
      ),
      React.createElement(
        View,
        { style: smokeStyles.priceGrid },
        ...samplePrices.slice(0, 3).map((price, idx) =>
          React.createElement(
            View,
            { key: `price-${idx}`, style: smokeStyles.priceCard },
            React.createElement(
              Text,
              { style: smokeStyles.priceLabel },
              idx === 0 ? 'Resale Quote' : idx === 1 ? 'Project Starting' : 'Monthly Rent'
            ),
            React.createElement(Text, { style: smokeStyles.priceValue }, price)
          )
        )
      ),
      React.createElement(
        View,
        { style: smokeStyles.badgeRow },
        React.createElement(Text, { style: smokeStyles.badgeVerified }, 'RERA VERIFIED'),
        React.createElement(Text, { style: smokeStyles.badgeAccent }, 'BEST MATCH')
      ),
      React.createElement(
        Text,
        { style: smokeStyles.bodyBlock },
        `Body copy rendered in Inter Regular: Budget range ₹95.00 L – ₹1.85 Cr with monthly maintenance ₹4,500 and security deposit ₹1,26,000. All font weights are loaded strictly from local SIL Open Font License TTF files without remote network requests.`
      ),
      React.createElement(
        View,
        { style: smokeStyles.footer, fixed: true },
        React.createElement(Text, null, 'www.greathomes.co.in · Verified Residential Advisory'),
        React.createElement(Text, null, `${TEMPLATE_VERSION} · ${generatedAtIso.slice(0, 10)}`)
      )
    )
  );
}

/**
 * Primary server-side PortfolioPdfRenderer backed by `@react-pdf/renderer` v4.
 * Visual templates for Stage 4 are injected via `documentBuilder` so rendering
 * infrastructure remains strictly decoupled from presentation components.
 */
export class ReactPdfPortfolioRenderer implements PortfolioPdfRenderer {
  public readonly generatorVersion = GENERATOR_VERSION;
  public readonly templateVersion = TEMPLATE_VERSION;
  private readonly documentBuilder: ReactPdfDocumentBuilder;

  constructor(options?: { documentBuilder?: ReactPdfDocumentBuilder }) {
    assertServerOnlyRuntime();
    this.documentBuilder = options?.documentBuilder ?? buildPortfolioEditorialDocument;
  }

  public async render(
    model: PortfolioPdfRenderModel,
    options?: PortfolioPdfRenderOptions
  ): Promise<PortfolioPdfRenderResult> {
    assertServerOnlyRuntime();

    const format: PortfolioPdfLayoutFormat = options?.format ?? model.format ?? 'DESKTOP_A4';
    registerPortfolioPdfFonts();
    const startedAt = Date.now();

    let documentElement: ReturnType<ReactPdfDocumentBuilder>;
    try {
      documentElement = this.documentBuilder(model, format);
    } catch (err) {
      if (err instanceof PortfolioPdfDiagnosticError) throw err;
      throw new PortfolioPdfDiagnosticError(
        'PDF_LAYOUT_EXCEPTION',
        err instanceof Error
          ? `Failed to build portfolio PDF document layout: ${err.message}`
          : 'Failed to build portfolio PDF document layout.',
        { cause: err }
      );
    }

    let rawBuffer: Buffer | Uint8Array;
    try {
      rawBuffer = await renderToBuffer(documentElement);
    } catch (err) {
      if (err instanceof PortfolioPdfDiagnosticError) throw err;
      const detected = classifyPortfolioPdfRenderFailure(err);
      const category =
        detected === 'PDFKIT_STANDARD_FONT_MISSING' ||
        detected === 'FONT_ASSETS_MISSING' ||
        detected === 'PDF_LAYOUT_EXCEPTION'
          ? detected
          : 'PDF_RENDER_EXCEPTION';
      throw new PortfolioPdfDiagnosticError(
        category,
        err instanceof Error ? err.message : 'Unexpected React-PDF renderToBuffer failure.',
        { cause: err }
      );
    }

    const buffer = Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(rawBuffer);
    const validation = validateAndRememberRenderedPdfBinary(buffer);

    return {
      buffer,
      byteLength: validation.byteLength,
      checksumSha256: validation.checksumSha256,
      pageCount: validation.pageCount,
      format,
      templateVersion: PORTFOLIO_PDF_TEMPLATE_VERSIONS[format] ?? this.templateVersion,
      generatorVersion: this.generatorVersion,
      renderDurationMs: Date.now() - startedAt,
    };
  }

  public async renderDesktop(model: PortfolioPdfRenderModel): Promise<PortfolioPdfRenderResult> {
    return this.render(model, { format: 'DESKTOP_A4' });
  }

  public async renderMobile(model: PortfolioPdfRenderModel): Promise<PortfolioPdfRenderResult> {
    return this.render(model, { format: 'MOBILE_9_16' });
  }

  public async renderSmokeTest(
    input: PortfolioPdfSmokeDocumentInput = {}
  ): Promise<PortfolioPdfRenderResult> {
    assertServerOnlyRuntime();
    registerPortfolioPdfFonts();
    const brandLogo = loadPortfolioPdfBrandLogo();
    const startedAt = Date.now();
    const documentElement = buildStage1SmokeDocument(input, brandLogo);
    const rawBuffer = await renderToBuffer(documentElement);
    const buffer = Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(rawBuffer);
    const validation = validateAndRememberRenderedPdfBinary(buffer);

    return {
      buffer,
      byteLength: validation.byteLength,
      checksumSha256: validation.checksumSha256,
      pageCount: validation.pageCount,
      templateVersion: this.templateVersion,
      generatorVersion: this.generatorVersion,
      renderDurationMs: Date.now() - startedAt,
    };
  }
}

export function createPortfolioPdfRenderer(options?: {
  documentBuilder?: ReactPdfDocumentBuilder;
}): PortfolioPdfRenderer {
  return new ReactPdfPortfolioRenderer(options);
}
