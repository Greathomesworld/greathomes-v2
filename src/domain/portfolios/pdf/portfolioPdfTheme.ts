/**
 * Great Homes V2 — Canonical PDF Design System & Theme Foundation
 *
 * Strictly enforces the locked typography system from AGENTS.md:
 * - Fjalla One: major cover and editorial titles ONLY.
 * - Plus Jakarta Sans: headings, pricing, labels, badges, and table headers.
 * - Inter: body copy, specifications, captions, metadata, and footers.
 */

export const PORTFOLIO_PDF_PAGE = {
  /** Standard ISO 216 A4 portrait size in PDF typographic points (72 pt/in). */
  format: 'A4' as const,
  orientation: 'portrait' as const,
  widthPt: 595.28,
  heightPt: 841.89,
  widthMm: 210,
  heightMm: 297,
  margin: {
    top: 48,
    right: 38,
    bottom: 48,
    left: 38,
  },
  coverMargin: {
    top: 44,
    right: 40,
    bottom: 44,
    left: 40,
  },
  contentWidthPt: 595.28 - 38 * 2, // 519.28 pt
  contentHeightPt: 841.89 - 48 * 2, // 745.89 pt
} as const;

export const PORTFOLIO_PDF_MOBILE_PAGE = {
  /** Phone-first 9:16 portrait canvas (360 x 640 pt). */
  format: 'MOBILE_9_16' as const,
  orientation: 'portrait' as const,
  widthPt: 360,
  heightPt: 640,
  margin: {
    top: 18,
    right: 18,
    bottom: 24,
    left: 18,
  },
  contentWidthPt: 360 - 18 * 2, // 324 pt
  contentHeightPt: 640 - 18 - 24, // 598 pt
} as const;

export const PORTFOLIO_PDF_COLORS = {
  /** Warm editorial paper surface (established Great Homes brand token). */
  paperWarm: '#FAFAF8',
  /** Crisp white page canvas for high print legibility. */
  paperWhite: '#FFFFFF',
  /** Warm peach-blush card surface matching approved Desktop & Mobile references. */
  cardBlush: '#FDF5F1',
  /** Subtle warm blush hairline border for cards & panels. */
  cardBlushBorder: '#F3E3DB',
  /** Soft coral divider line under running headers. */
  accentRule: '#F0B6A4',
  /** Subtle warm coral skyline line-art stroke. */
  skylineStroke: '#F2B8A6',
  /** Primary editorial ink (established Great Homes brand token). */
  inkPrimary: '#111111',
  /** Supporting editorial body ink. */
  inkSecondary: '#3F3F46',
  /** Muted metadata, captions, running header/footer ink. */
  inkMuted: '#71717A',
  /** Great Homes signature vermilion accent (established brand token). */
  brandAccent: '#E85D3F',
  /** Soft vermilion wash for subtle accent callout panels. */
  brandAccentSoft: '#FDF1EE',
  /** Verified RERA / compliance emerald (established brand token). */
  verifiedGreen: '#218C5A',
  /** Soft emerald wash for RERA verification badges. */
  verifiedGreenSoft: '#ECFDF5',
  /** Project category informational blue badge. */
  infoBlue: '#1D4ED8',
  infoBlueSoft: '#EAF3FE',
  /** Secondary recommendation amber for Alternative badges. */
  alternativeAmber: '#B45309',
  alternativeAmberSoft: '#FEF3C7',
  /** Subtle warm architectural hairline border. */
  borderWarm: '#E7E5E0',
  /** Slightly stronger divider for tables and rule accents. */
  borderStrong: '#D6D3CD',
} as const;

export const PORTFOLIO_PDF_FONTS = {
  /** Editorial / cover display titles ONLY (weight 400). */
  editorial: 'Fjalla One',
  /** Headings, pricing figures & labels, badges, table headers (weights 500, 600, 700). */
  display: 'Plus Jakarta Sans',
  /** Body copy, descriptions, specs, captions, footers (weights 400, 500, 600). */
  body: 'Inter',
} as const;

export const PORTFOLIO_PDF_FONT_WEIGHTS = {
  regular: 400 as const,
  medium: 500 as const,
  semiBold: 600 as const,
  bold: 700 as const,
} as const;

export const PORTFOLIO_PDF_TYPOGRAPHY = {
  coverTitle: {
    fontFamily: PORTFOLIO_PDF_FONTS.editorial,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 32,
    lineHeight: 1.12,
  },
  sectionTitle: {
    fontFamily: PORTFOLIO_PDF_FONTS.editorial,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 22,
    lineHeight: 1.18,
  },
  propertyTitle: {
    fontFamily: PORTFOLIO_PDF_FONTS.editorial,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 20,
    lineHeight: 1.18,
  },
  heading: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.bold,
    fontSize: 13,
    lineHeight: 1.3,
  },
  subheading: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontSize: 10.5,
    lineHeight: 1.35,
  },
  priceHero: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.bold,
    fontSize: 18,
    lineHeight: 1.2,
  },
  priceCompact: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.bold,
    fontSize: 11,
    lineHeight: 1.25,
  },
  eyebrow: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontSize: 7.5,
    letterSpacing: 1.2,
    lineHeight: 1.2,
  },
  badge: {
    fontFamily: PORTFOLIO_PDF_FONTS.display,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontSize: 7.5,
    lineHeight: 1.2,
  },
  body: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 9.25,
    lineHeight: 1.48,
  },
  bodyMedium: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.medium,
    fontSize: 9.25,
    lineHeight: 1.45,
  },
  specLabel: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.medium,
    fontSize: 7.5,
    lineHeight: 1.3,
  },
  specValue: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.semiBold,
    fontSize: 9,
    lineHeight: 1.35,
  },
  caption: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 7.5,
    lineHeight: 1.35,
  },
  footer: {
    fontFamily: PORTFOLIO_PDF_FONTS.body,
    fontWeight: PORTFOLIO_PDF_FONT_WEIGHTS.regular,
    fontSize: 7.5,
    lineHeight: 1.3,
  },
} as const;

export const PORTFOLIO_PDF_SPACING = {
  xxs: 3,
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  sectionGap: 18,
  cardPadding: 14,
  borderRadiusSm: 3,
  borderRadiusMd: 6,
} as const;

export const PORTFOLIO_PDF_THEME = {
  page: PORTFOLIO_PDF_PAGE,
  mobilePage: PORTFOLIO_PDF_MOBILE_PAGE,
  colors: PORTFOLIO_PDF_COLORS,
  fonts: PORTFOLIO_PDF_FONTS,
  fontWeights: PORTFOLIO_PDF_FONT_WEIGHTS,
  typography: PORTFOLIO_PDF_TYPOGRAPHY,
  spacing: PORTFOLIO_PDF_SPACING,
} as const;

export type PortfolioPdfTheme = typeof PORTFOLIO_PDF_THEME;
