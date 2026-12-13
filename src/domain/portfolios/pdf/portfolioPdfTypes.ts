import type {
  CuratedPropertySnapshotDto,
  FrozenPropertySnapshotDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import type {
  PortfolioComparisonMatrixRow,
  PortfolioHeaderSnapshot,
  PortfolioItemType,
  PortfolioRecommendationTier,
} from '@/src/domain/portfolios/entities/portfolioEntities';

/**
 * Canonical identifiers for the Phase 4 editorial PDF template and rendering engine.
 * Kept versioned so historical portfolio_versions records can always trace which
 * template & renderer produced a stored PDF.
 */
export const TEMPLATE_VERSION = 'portfolio-editorial-v1' as const;
export const GENERATOR_VERSION = 'react-pdf-4.9.2' as const;

export const PORTFOLIO_PDF_LAYOUT_FORMATS = ['DESKTOP_A4', 'MOBILE_9_16'] as const;
export type PortfolioPdfLayoutFormat = (typeof PORTFOLIO_PDF_LAYOUT_FORMATS)[number];

export const PORTFOLIO_PDF_TEMPLATE_VERSIONS: Readonly<Record<PortfolioPdfLayoutFormat, string>> = {
  DESKTOP_A4: 'portfolio-editorial-desktop-a4-v1',
  MOBILE_9_16: 'portfolio-editorial-mobile-9x16-v1',
} as const;

export interface PortfolioPdfRenderOptions {
  /** Target PDF layout format. Defaults to `DESKTOP_A4` for full backwards compatibility. */
  readonly format?: PortfolioPdfLayoutFormat;
}

export type PdfImageFormat = 'jpg' | 'png';

/**
 * A pre-processed, PDF-ready raster image buffer (JPEG or PNG).
 * Raw WebP/AVIF assets from storage must always be transcoded via Sharp before
 * being passed into the PDF renderer.
 */
export interface ResolvedPdfImage {
  readonly buffer: Buffer;
  readonly format: PdfImageFormat;
  readonly width: number;
  readonly height: number;
  readonly alt: string | null;
  readonly caption: string | null;
  readonly category: string | null;
  readonly sourceMediaId: string | null;
}

/**
 * Immutable curated property record paired with its pre-resolved print images
 * for PDF rendering.
 */
export interface PortfolioPdfRenderItem {
  readonly itemId: string;
  /** Original portfolio_property_items.id (used to match frozen comparisonMatrix rows reliably). */
  readonly portfolioItemId?: string | null;
  readonly itemType: PortfolioItemType;
  readonly sortOrder: number;
  readonly advisorRecommended: boolean;
  readonly recommendationTier: PortfolioRecommendationTier | null;
  readonly advisorNotes: string | null;
  readonly includeBrochureLink: boolean;
  /**
   * Runtime-only cryptographically signed, expiring brochure download URL.
   * Never persisted in frozen snapshots and never exposes direct R2/storage URLs.
   */
  readonly brochureDownloadUrl?: string | null;
  readonly displayedPriceLabel: string;
  readonly displayedPriceAmount: number | null;
  readonly isPriceOverride: boolean;
  readonly priceOverrideNote: string | null;
  readonly canonicalPublicUrl: string;
  readonly snapshotData: FrozenPropertySnapshotDto | CuratedPropertySnapshotDto;
  readonly images: readonly ResolvedPdfImage[];
  readonly floorPlanImagesByConfigId?: Readonly<Record<string, readonly ResolvedPdfImage[]>>;
}

/**
 * Complete, strictly zero-PII render contract passed into a PortfolioPdfRenderer.
 * All data originates from a frozen portfolio version snapshot — never from live tables.
 */
export interface PortfolioPdfRenderModel {
  readonly portfolioId: string;
  readonly portfolioCode: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly generatedAtIso: string;
  readonly templateVersion: string;
  readonly generatorVersion: string;
  readonly format?: PortfolioPdfLayoutFormat;
  readonly includeFloorPlanPages?: boolean;
  readonly header: PortfolioHeaderSnapshot;
  readonly showComparisonMatrix: boolean;
  readonly comparisonMatrix: readonly PortfolioComparisonMatrixRow[];
  readonly items: readonly PortfolioPdfRenderItem[];
  readonly brandLogo: ResolvedPdfImage | null;
}

/**
 * Validated binary PDF output returned by any PortfolioPdfRenderer implementation.
 */
export interface PortfolioPdfRenderResult {
  readonly buffer: Buffer;
  readonly byteLength: number;
  readonly checksumSha256: string;
  readonly pageCount: number;
  readonly format?: PortfolioPdfLayoutFormat;
  readonly templateVersion: string;
  readonly generatorVersion: string;
  readonly renderDurationMs: number;
}

/**
 * Minimal input contract used exclusively by the Stage 1 compatibility smoke test.
 */
export interface PortfolioPdfSmokeDocumentInput {
  readonly title?: string;
  readonly subtitle?: string;
  readonly samplePrices?: readonly string[];
  readonly generatedAtIso?: string;
}

/**
 * Engine-agnostic rendering contract.
 * Keeps `@react-pdf/renderer` cleanly replaceable (e.g. with `pdfkit`) without
 * touching portfolio domain services, snapshots, storage, or API routes.
 */
export interface PortfolioPdfRenderer {
  readonly generatorVersion: string;
  readonly templateVersion: string;
  render(
    model: PortfolioPdfRenderModel,
    options?: PortfolioPdfRenderOptions
  ): Promise<PortfolioPdfRenderResult>;
  renderDesktop?(model: PortfolioPdfRenderModel): Promise<PortfolioPdfRenderResult>;
  renderMobile?(model: PortfolioPdfRenderModel): Promise<PortfolioPdfRenderResult>;
  renderSmokeTest(input?: PortfolioPdfSmokeDocumentInput): Promise<PortfolioPdfRenderResult>;
}
