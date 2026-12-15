import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Font } from '@react-pdf/renderer';
import {
  PORTFOLIO_PDF_FONTS,
  PORTFOLIO_PDF_FONT_WEIGHTS,
} from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import { PortfolioPdfDiagnosticError } from '@/src/domain/portfolios/errors/portfolioPdfErrors';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';

export interface PortfolioPdfFontAssetSpec {
  readonly family: string;
  readonly fontWeight: 400 | 500 | 600 | 700;
  readonly fontStyle: 'normal';
  readonly filename: string;
  readonly licenseFile: string;
}

/**
 * Manifest of all locally bundled SIL OFL 1.1 static TrueType font files
 * registered for offline server-side PDF generation.
 */
export const PORTFOLIO_PDF_FONT_MANIFEST: readonly PortfolioPdfFontAssetSpec[] = [
  {
    family: PORTFOLIO_PDF_FONTS.editorial,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontStyle: 'normal',
    filename: 'FjallaOne-Regular.ttf',
    licenseFile: 'OFL-FjallaOne.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.medium,
    fontStyle: 'normal',
    filename: 'PlusJakartaSans-Medium.ttf',
    licenseFile: 'OFL-PlusJakartaSans.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontStyle: 'normal',
    filename: 'PlusJakartaSans-SemiBold.ttf',
    licenseFile: 'OFL-PlusJakartaSans.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.bold,
    fontStyle: 'normal',
    filename: 'PlusJakartaSans-Bold.ttf',
    licenseFile: 'OFL-PlusJakartaSans.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontStyle: 'normal',
    filename: 'Inter-Regular.ttf',
    licenseFile: 'OFL-Inter.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.medium,
    fontStyle: 'normal',
    filename: 'Inter-Medium.ttf',
    licenseFile: 'OFL-Inter.txt',
  },
  {
    family: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontStyle: 'normal',
    filename: 'Inter-SemiBold.ttf',
    licenseFile: 'OFL-Inter.txt',
  },
] as const;

export const PORTFOLIO_PDF_BRAND_LOGO_FILENAME = 'gh-logo-print.png' as const;
export const PORTFOLIO_PDF_BRAND_LOGO_DIMENSIONS = {
  width: 1170,
  height: 158,
} as const;

let fontsRegistered = false;
let cachedBrandLogo: ResolvedPdfImage | null = null;

function assertServerOnlyRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Portfolio PDF font & asset loading is server-only and must never run in the browser.'
    );
  }
}

/**
 * Resolves the absolute directory containing the PDF module (`src/domain/portfolios/pdf`).
 * Checks `process.cwd()` first (standard Next.js & Vercel serverless layout) and falls back
 * to the module's own filesystem directory so standalone scripts work from any CWD.
 */
function resolvePdfModuleRootDir(): string {
  const cwdCandidate = path.resolve(process.cwd(), 'src/domain/portfolios/pdf');
  if (fs.existsSync(path.join(cwdCandidate, 'fonts'))) {
    return cwdCandidate;
  }

  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    if (fs.existsSync(path.join(moduleDir, 'fonts'))) {
      return moduleDir;
    }
  } catch {
    // Fallback below will report the exact missing path cleanly
  }

  return cwdCandidate;
}

export function resolvePortfolioPdfFontsDir(): string {
  assertServerOnlyRuntime();
  return path.join(resolvePdfModuleRootDir(), 'fonts');
}

export function resolvePortfolioPdfAssetsDir(): string {
  assertServerOnlyRuntime();
  return path.join(resolvePdfModuleRootDir(), 'assets');
}

export interface VerifiedFontAssetPath {
  readonly spec: PortfolioPdfFontAssetSpec;
  readonly absolutePath: string;
  readonly byteLength: number;
}

/**
 * Validates that every required static TTF font file exists on disk and is non-empty.
 * Fails loudly with an explicit list of missing assets rather than silently falling back
 * to remote fonts or built-in Helvetica (which lacks the Indian Rupee glyph ₹).
 */
export function verifyPortfolioPdfFontAssets(): VerifiedFontAssetPath[] {
  assertServerOnlyRuntime();
  const fontsDir = resolvePortfolioPdfFontsDir();
  const missing: string[] = [];
  const verified: VerifiedFontAssetPath[] = [];

  for (const spec of PORTFOLIO_PDF_FONT_MANIFEST) {
    const absolutePath = path.join(fontsDir, spec.filename);
    if (!fs.existsSync(absolutePath)) {
      missing.push(absolutePath);
      continue;
    }

    const stats = fs.statSync(absolutePath);
    if (!stats.isFile() || stats.size === 0) {
      missing.push(`${absolutePath} (empty or non-regular file)`);
      continue;
    }

    verified.push({
      spec,
      absolutePath,
      byteLength: stats.size,
    });
  }

  if (missing.length > 0) {
    throw new PortfolioPdfDiagnosticError(
      'FONT_ASSETS_MISSING',
      `Missing required local portfolio PDF font assets:\n${missing.map((m) => ` - ${m}`).join('\n')}`
    );
  }

  return verified;
}

/**
 * Registers all canonical Great Homes PDF fonts once per Node.js process.
 * Strictly uses local absolute filesystem paths — zero external network font requests.
 */
export function registerPortfolioPdfFonts(): void {
  assertServerOnlyRuntime();
  if (fontsRegistered) {
    return;
  }

  const verifiedAssets = verifyPortfolioPdfFontAssets();

  const groupedByFamily = new Map<
    string,
    Array<{ src: string; fontWeight: 400 | 500 | 600 | 700; fontStyle: 'normal' }>
  >();

  for (const asset of verifiedAssets) {
    const list = groupedByFamily.get(asset.spec.family) ?? [];
    list.push({
      src: asset.absolutePath,
      fontWeight: asset.spec.fontWeight,
      fontStyle: asset.spec.fontStyle,
    });
    groupedByFamily.set(asset.spec.family, list);
  }

  for (const [family, fonts] of groupedByFamily.entries()) {
    Font.register({
      family,
      fonts,
    });
  }

  // Prevent awkward hyphenation splits across Indian locality names, RERA IDs, and ₹ prices.
  Font.registerHyphenationCallback((word: string) => [word]);

  fontsRegistered = true;
}

export function arePortfolioPdfFontsRegistered(): boolean {
  return fontsRegistered;
}

export function resolvePortfolioPdfBrandLogoPath(): string {
  assertServerOnlyRuntime();
  return path.join(resolvePortfolioPdfAssetsDir(), PORTFOLIO_PDF_BRAND_LOGO_FILENAME);
}

/**
 * Loads the pre-rasterized transparent PNG Great Homes print logo from disk
 * and caches it in module memory for subsequent renders.
 */
export function loadPortfolioPdfBrandLogo(): ResolvedPdfImage {
  assertServerOnlyRuntime();
  if (cachedBrandLogo) {
    return cachedBrandLogo;
  }

  const logoPath = resolvePortfolioPdfBrandLogoPath();
  if (!fs.existsSync(logoPath)) {
    throw new PortfolioPdfDiagnosticError(
      'PDF_LOGO_ASSET_MISSING',
      `Missing required Great Homes PDF brand logo asset at: ${logoPath}`
    );
  }

  const buffer = fs.readFileSync(logoPath);
  if (buffer.byteLength < 8 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new PortfolioPdfDiagnosticError(
      'PDF_LOGO_ASSET_MISSING',
      `Invalid PNG signature in Great Homes PDF brand logo asset: ${logoPath}`
    );
  }

  cachedBrandLogo = {
    buffer,
    format: 'png',
    width: PORTFOLIO_PDF_BRAND_LOGO_DIMENSIONS.width,
    height: PORTFOLIO_PDF_BRAND_LOGO_DIMENSIONS.height,
    alt: 'Great Homes',
    caption: null,
    category: 'BRAND_LOGO',
    sourceMediaId: null,
  };

  return cachedBrandLogo;
}
