import React from 'react';
import { Image as PdfImage, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialIndicativeOverride } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  CitySkylineVector,
  PortfolioPdfIcon,
  resolveAmenityIconName,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

export type PdfChromeVariant = 'desktop' | 'mobile';

const chromeStyles = StyleSheet.create({
  /* Running Header */
  headerDesktop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.accentRule,
  },
  headerDesktopCompact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    marginBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.brandAccent,
  },
  headerMobile: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    marginBottom: 10,
    borderBottomWidth: 0.9,
    borderBottomColor: colors.accentRule,
  },
  headerMobileCompact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 4.5,
    marginBottom: 6.5,
    borderBottomWidth: 0.9,
    borderBottomColor: colors.brandAccent,
  },
  headerBrandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTaglineDivider: {
    width: 0.75,
    height: 11,
    backgroundColor: colors.borderStrong,
  },
  headerTaglineDesktop: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.4,
    color: colors.inkMuted,
  },
  logoDesktop: {
    width: 98,
    height: 13.2,
    objectFit: 'contain',
  },
  logoMobile: {
    width: 78,
    height: 10.5,
    objectFit: 'contain',
  },
  brandTextFallback: {
    fontFamily: fonts.display,
    fontWeight: 700,
    color: colors.inkPrimary,
  },
  headerRightStack: {
    alignItems: 'flex-end',
  },
  headerSectionDesktop: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 9,
    color: colors.inkPrimary,
  },
  headerSectionMobile: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8,
    color: colors.inkPrimary,
  },
  headerSubDesktop: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.2,
    color: colors.inkMuted,
    marginTop: 1,
  },
  headerSubMobile: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.4,
    color: colors.inkMuted,
    marginTop: 0.5,
  },

  /* Running Footer */
  footerDesktop: {
    position: 'absolute',
    left: PORTFOLIO_PDF_THEME.page.margin.left,
    right: PORTFOLIO_PDF_THEME.page.margin.right,
    bottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  footerMobile: {
    position: 'absolute',
    left: PORTFOLIO_PDF_THEME.mobilePage.margin.left,
    right: PORTFOLIO_PDF_THEME.mobilePage.margin.right,
    bottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerRightStack: {
    alignItems: 'flex-end',
  },
  footerSkylineWrap: {
    marginBottom: 2,
    opacity: 0.85,
  },
  footerMetaDesktop: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.4,
    color: colors.inkMuted,
  },
  footerPageDesktop: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7.8,
    color: colors.inkSecondary,
  },
  footerMetaMobile: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkMuted,
  },
  footerPageMobile: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 6.8,
    color: colors.inkSecondary,
  },

  /* Badges */
  badgePillDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    paddingVertical: 3,
    paddingHorizontal: 7.5,
    borderRadius: 10,
  },
  badgePillMobile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    paddingVertical: 2,
    paddingHorizontal: 5.5,
    borderRadius: 8,
  },
  badgeTextDesktop: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.8,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  badgeTextMobile: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },

  /* Unified One-Page Profile Identity Header */
  identityDesktopWrap: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  identityDesktopLeft: {
    flex: 1,
  },
  identityDesktopBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 5,
    maxWidth: 235,
    paddingTop: 10,
  },
  eyebrowDesktop: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.8,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.9,
    marginBottom: 2,
  },
  titleDesktop: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 20,
    color: colors.inkPrimary,
    lineHeight: 1.12,
  },
  bylineDesktop: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.6,
    color: colors.inkSecondary,
    marginTop: 2.5,
  },
  identityMobileWrap: {
    marginBottom: 6,
  },
  identityMobileTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 2.5,
  },
  identityMobileBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 3.5,
  },
  eyebrowMobile: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.8,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.75,
  },
  titleMobile: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 15.5,
    color: colors.inkPrimary,
    lineHeight: 1.14,
  },
  bylineMobile: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.4,
    color: colors.inkSecondary,
    marginTop: 1.5,
  },

  /* Photo Frames & Photo Cluster */
  photoFrame: {
    overflow: 'hidden',
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
  },
  photoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBlush,
    borderWidth: 0.8,
    borderColor: colors.cardBlushBorder,
    paddingHorizontal: 14,
  },
  photoFallbackEyebrow: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 4,
  },
  photoFallbackText: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.4,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  primaryRowDesktop: {
    flexDirection: 'row',
    gap: 7,
  },
  primaryRowMobile: {
    flexDirection: 'row',
    gap: 4.5,
  },
  primaryLeftDesktop: {
    flex: 1.38,
  },
  primaryRightDesktop: {
    flex: 1,
  },
  primaryHalfMobile: {
    flex: 1,
  },
  thumbStripDesktop: {
    flexDirection: 'row',
    gap: 6.5,
    marginTop: 6.5,
  },
  thumbStripMobile: {
    flexDirection: 'row',
    gap: 4.5,
    marginTop: 4.5,
  },
  thumbCol: {
    flex: 1,
  },
  morePhotosTile: {
    backgroundColor: colors.paperWarm,
    borderWidth: 0.75,
    borderColor: colors.cardBlushBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  morePhotosCountDesktop: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.5,
    color: colors.inkPrimary,
    marginTop: 2,
  },
  morePhotosLabelDesktop: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.7,
    color: colors.inkSecondary,
    marginTop: 0.5,
  },
  morePhotosCountMobile: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.inkPrimary,
    marginTop: 1.5,
  },
  morePhotosLabelMobile: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 5.8,
    color: colors.inkSecondary,
    marginTop: 0.5,
  },

  /* Indicative Override Banner (POR separation) */
  overrideBox: {
    backgroundColor: colors.brandAccentSoft,
    borderWidth: 0.75,
    borderColor: colors.accentRule,
    borderLeftWidth: 2.8,
    borderLeftColor: colors.brandAccent,
    borderRadius: 5,
    paddingVertical: 5.5,
    paddingHorizontal: 9,
  },
  overrideBoxCompact: {
    backgroundColor: colors.brandAccentSoft,
    borderWidth: 0.65,
    borderColor: colors.accentRule,
    borderLeftWidth: 2.5,
    borderLeftColor: colors.brandAccent,
    borderRadius: 4.5,
    paddingVertical: 4,
    paddingHorizontal: 7.5,
  },
  overrideHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  overrideLabel: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  overridePrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10,
    color: colors.inkPrimary,
  },
  overrideDisclaimer: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7,
    color: colors.inkSecondary,
    marginTop: 1.5,
    lineHeight: 1.28,
  },

  /* Advisor Recommendation Box */
  advisorCardDesktop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8.5,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  advisorCardDesktopCompact: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6.5,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  advisorCardMobile: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6,
    paddingVertical: 6.5,
    paddingHorizontal: 9,
  },
  advisorCardMobileCompact: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6.5,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  advisorIconWrap: {
    marginTop: 1,
    flexShrink: 0,
  },
  advisorTextWrap: {
    flex: 1,
  },
  advisorTitleDesktop: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9,
    color: colors.inkPrimary,
    marginBottom: 1.5,
  },
  advisorTitleMobile: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.8,
    color: colors.inkPrimary,
    marginBottom: 1,
  },
  advisorBodyDesktop: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.2,
    color: colors.inkSecondary,
    lineHeight: 1.36,
  },
  advisorBodyMobile: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.3,
    color: colors.inkSecondary,
    lineHeight: 1.32,
  },

  /* Amenity Icon Tiles */
  amenityTrayDesktop: {
    backgroundColor: colors.cardBlush,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 5,
  },
  amenityTrayMobile: {
    backgroundColor: colors.cardBlush,
    borderRadius: 5,
    paddingVertical: 4.5,
    paddingHorizontal: 3.5,
  },
  amenityRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    justifyContent: 'space-between',
    gap: 4,
  },
  amenityTileDesktop: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  amenityTileMobile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 2.5,
    paddingHorizontal: 1.5,
  },
  amenityLabelDesktop: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginTop: 3.5,
    lineHeight: 1.2,
  },
  amenityLabelMobile: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.3,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginTop: 2.5,
    lineHeight: 1.15,
  },
});

export function PortfolioPageHeader({
  brandLogo,
  sectionLabel,
  subtitle,
  variant = 'desktop',
  compact = false,
}: {
  readonly brandLogo: ResolvedPdfImage | null;
  readonly sectionLabel: string;
  readonly subtitle?: string | null;
  readonly variant?: PdfChromeVariant;
  readonly compact?: boolean;
}): React.ReactElement {
  const isMobile = variant === 'mobile';
  const containerStyle = isMobile
    ? compact
      ? chromeStyles.headerMobileCompact
      : chromeStyles.headerMobile
    : compact
      ? chromeStyles.headerDesktopCompact
      : chromeStyles.headerDesktop;

  return (
    <View style={containerStyle} fixed>
      <View style={chromeStyles.headerBrandLeft}>
        {brandLogo ? (
          <PdfImage
            src={{ data: brandLogo.buffer, format: brandLogo.format }}
            style={isMobile ? chromeStyles.logoMobile : chromeStyles.logoDesktop}
          />
        ) : (
          <Text style={[chromeStyles.brandTextFallback, { fontSize: isMobile ? 10 : 12 }]}>
            GreatHomes
          </Text>
        )}
        {!isMobile ? (
          <>
            <View style={chromeStyles.headerTaglineDivider} />
            <Text style={chromeStyles.headerTaglineDesktop}>Better Homes. Smarter Decisions.</Text>
          </>
        ) : null}
      </View>
      <View style={chromeStyles.headerRightStack}>
        <Text style={isMobile ? chromeStyles.headerSectionMobile : chromeStyles.headerSectionDesktop}>
          {sectionLabel}
        </Text>
        {subtitle ? (
          <Text style={isMobile ? chromeStyles.headerSubMobile : chromeStyles.headerSubDesktop}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function PortfolioPageFooter({
  portfolioCode,
  versionLabel,
  variant = 'desktop',
  showSkylineAccent = false,
}: {
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
  readonly variant?: PdfChromeVariant;
  readonly showSkylineAccent?: boolean;
}): React.ReactElement {
  const isMobile = variant === 'mobile';
  const leftText = [portfolioCode, versionLabel].filter(Boolean).join(' · ');
  return (
    <View style={isMobile ? chromeStyles.footerMobile : chromeStyles.footerDesktop} fixed>
      <Text style={isMobile ? chromeStyles.footerMetaMobile : chromeStyles.footerMetaDesktop}>
        {leftText || 'Great Homes Advisory'}
      </Text>
      <View style={chromeStyles.footerRightStack}>
        {showSkylineAccent && !isMobile ? (
          <View style={chromeStyles.footerSkylineWrap}>
            <CitySkylineVector width={104} height={24} />
          </View>
        ) : null}
        <Text
          style={isMobile ? chromeStyles.footerPageMobile : chromeStyles.footerPageDesktop}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </View>
    </View>
  );
}

export type BadgeTone = 'blue' | 'green' | 'coral' | 'amber' | 'neutral';

export interface ProfileBadgeSpec {
  readonly label: string;
  readonly tone: BadgeTone;
  readonly showCheckIcon?: boolean;
}

export function EditorialBadge({
  label,
  tone = 'coral',
  variant = 'desktop',
  showCheckIcon = false,
}: {
  readonly label: string;
  readonly tone?: BadgeTone;
  readonly variant?: PdfChromeVariant;
  readonly showCheckIcon?: boolean;
}): React.ReactElement {
  const palette: Record<BadgeTone, { bg: string; fg: string }> = {
    blue: { bg: colors.infoBlueSoft, fg: colors.infoBlue },
    green: { bg: colors.verifiedGreenSoft, fg: colors.verifiedGreen },
    coral: { bg: colors.brandAccentSoft, fg: colors.brandAccent },
    amber: { bg: colors.alternativeAmberSoft, fg: colors.alternativeAmber },
    neutral: { bg: colors.paperWarm, fg: colors.inkSecondary },
  };
  const { bg, fg } = palette[tone];
  const isMobile = variant === 'mobile';

  return (
    <View
      style={[
        isMobile ? chromeStyles.badgePillMobile : chromeStyles.badgePillDesktop,
        { backgroundColor: bg },
      ]}
    >
      {showCheckIcon ? (
        <PortfolioPdfIcon
          name="checkCircle"
          size={isMobile ? 7.5 : 8.8}
          color={fg}
          strokeWidth={1.8}
        />
      ) : null}
      <Text
        style={[
          isMobile ? chromeStyles.badgeTextMobile : chromeStyles.badgeTextDesktop,
          { color: fg },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/**
 * Unified one-page property profile identity header reproducing the approved
 * Kalyani Crest reference across Project, Resale, and Rental profiles.
 */
export function ProfileIdentityHeader({
  eyebrow,
  title,
  byline,
  badges,
  variant = 'desktop',
}: {
  readonly eyebrow: string;
  readonly title: string;
  readonly byline: string | null;
  readonly badges: readonly ProfileBadgeSpec[];
  readonly variant?: PdfChromeVariant;
}): React.ReactElement {
  if (variant === 'mobile') {
    return (
      <View style={chromeStyles.identityMobileWrap} wrap={false}>
        <View style={chromeStyles.identityMobileTopRow}>
          <Text style={chromeStyles.eyebrowMobile}>{eyebrow}</Text>
          {badges.length > 0 ? (
            <View style={chromeStyles.identityMobileBadges}>
              {badges.map((b, idx) => (
                <EditorialBadge
                  key={`${b.label}-${idx}`}
                  label={b.label}
                  tone={b.tone}
                  showCheckIcon={b.showCheckIcon}
                  variant="mobile"
                />
              ))}
            </View>
          ) : null}
        </View>
        <Text style={chromeStyles.titleMobile}>{title}</Text>
        {byline ? <Text style={chromeStyles.bylineMobile}>{byline}</Text> : null}
      </View>
    );
  }

  return (
    <View style={chromeStyles.identityDesktopWrap} wrap={false}>
      <View style={chromeStyles.identityDesktopLeft}>
        <Text style={chromeStyles.eyebrowDesktop}>{eyebrow}</Text>
        <Text style={chromeStyles.titleDesktop}>{title}</Text>
        {byline ? <Text style={chromeStyles.bylineDesktop}>{byline}</Text> : null}
      </View>
      {badges.length > 0 ? (
        <View style={chromeStyles.identityDesktopBadges}>
          {badges.map((b, idx) => (
            <EditorialBadge
              key={`${b.label}-${idx}`}
              label={b.label}
              tone={b.tone}
              showCheckIcon={b.showCheckIcon}
              variant="desktop"
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Concept 2 adaptive editorial gallery cluster:
 * - 0 photos: clean fallback frame.
 * - 1 photo: single balanced full-width primary photograph (no second empty placeholder).
 * - 2 photos: two balanced side-by-side primary photographs (no thumbnail strip unless overflow).
 * - 3–5 photos: two side-by-side primary photographs + non-duplicate thumbnail strip underneath
 *   (+ truthful `+N More Photos` tile when additional eligible photos exist).
 */
export function ProfilePhotoCluster({
  heroImage,
  galleryImages,
  primaryImages,
  thumbnailImages,
  morePhotosCount = 0,
  heroHeight,
  thumbHeight,
  variant = 'desktop',
  fallbackTitle,
  fallbackNote,
}: {
  readonly heroImage: ResolvedPdfImage | null;
  readonly galleryImages: readonly ResolvedPdfImage[];
  readonly primaryImages?: readonly ResolvedPdfImage[];
  readonly thumbnailImages?: readonly ResolvedPdfImage[];
  readonly morePhotosCount?: number;
  readonly heroHeight: number;
  readonly thumbHeight: number;
  readonly variant?: PdfChromeVariant;
  readonly fallbackTitle: string;
  readonly fallbackNote: string;
}): React.ReactElement {
  const isMobile = variant === 'mobile';
  const allCombined = [
    ...(heroImage ? [heroImage] : []),
    ...galleryImages,
  ].slice(0, 5);

  const resolvedPrimaries =
    primaryImages && primaryImages.length > 0 ? primaryImages.slice(0, 2) : allCombined.slice(0, 2);
  const resolvedThumbnails =
    thumbnailImages !== undefined ? thumbnailImages.slice(0, 3) : allCombined.slice(2, 5);

  const safeMoreCount =
    typeof morePhotosCount === 'number' && Number.isFinite(morePhotosCount) && morePhotosCount > 0
      ? Math.floor(morePhotosCount)
      : 0;
  const showThumbRow = resolvedThumbnails.length > 0 || (resolvedPrimaries.length >= 2 && safeMoreCount > 0);
  const primaryRadius = isMobile ? 6 : 7.5;
  const thumbRadius = isMobile ? 4.5 : 5.5;

  return (
    <View wrap={false}>
      {resolvedPrimaries.length === 0 ? (
        <PortfolioPhotoFrame
          image={null}
          height={heroHeight}
          borderRadius={primaryRadius}
          fallbackTitle={fallbackTitle}
          fallbackNote={fallbackNote}
        />
      ) : resolvedPrimaries.length === 1 ? (
        <PortfolioPhotoFrame
          image={resolvedPrimaries[0]}
          height={heroHeight}
          borderRadius={primaryRadius}
          fallbackTitle={fallbackTitle}
          fallbackNote={fallbackNote}
        />
      ) : (
        <View style={isMobile ? chromeStyles.primaryRowMobile : chromeStyles.primaryRowDesktop}>
          <View style={isMobile ? chromeStyles.primaryHalfMobile : chromeStyles.primaryLeftDesktop}>
            <PortfolioPhotoFrame
              image={resolvedPrimaries[0]}
              height={heroHeight}
              borderRadius={primaryRadius}
            />
          </View>
          <View style={isMobile ? chromeStyles.primaryHalfMobile : chromeStyles.primaryRightDesktop}>
            <PortfolioPhotoFrame
              image={resolvedPrimaries[1]}
              height={heroHeight}
              borderRadius={primaryRadius}
            />
          </View>
        </View>
      )}

      {showThumbRow ? (
        <View style={isMobile ? chromeStyles.thumbStripMobile : chromeStyles.thumbStripDesktop}>
          {resolvedThumbnails.map((img, idx) => (
            <View key={`thumb-${idx}`} style={chromeStyles.thumbCol}>
              <PortfolioPhotoFrame image={img} height={thumbHeight} borderRadius={thumbRadius} />
            </View>
          ))}
          {safeMoreCount > 0 ? (
            <View
              style={[
                chromeStyles.morePhotosTile,
                {
                  width: isMobile ? 62 : 84,
                  height: thumbHeight,
                  borderRadius: thumbRadius,
                },
              ]}
            >
              <PortfolioPdfIcon
                name="photoStack"
                size={isMobile ? 11.5 : 13.5}
                color={colors.inkSecondary}
                strokeWidth={1.5}
              />
              <Text
                style={
                  isMobile
                    ? chromeStyles.morePhotosCountMobile
                    : chromeStyles.morePhotosCountDesktop
                }
              >
                +{safeMoreCount}
              </Text>
              <Text
                style={
                  isMobile
                    ? chromeStyles.morePhotosLabelMobile
                    : chromeStyles.morePhotosLabelDesktop
                }
              >
                More Photos
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function PortfolioPhotoFrame({
  image,
  height,
  width,
  borderRadius = 7,
  fallbackTitle = 'Photography Coming Soon',
  fallbackNote = 'Visuals available upon request via your Great Homes advisor.',
  iconOnlyFallback = false,
  objectFit = 'cover',
}: {
  readonly image: ResolvedPdfImage | null;
  readonly height: number;
  readonly width?: number | string;
  readonly borderRadius?: number;
  readonly fallbackTitle?: string;
  readonly fallbackNote?: string;
  readonly iconOnlyFallback?: boolean;
  readonly objectFit?: 'cover' | 'contain';
}): React.ReactElement {
  const boxStyle = {
    height,
    ...(width !== undefined ? { width } : { width: '100%' as const }),
    borderRadius,
  };

  if (!image) {
    if (iconOnlyFallback) {
      return (
        <View style={[chromeStyles.photoFallback, boxStyle, { paddingHorizontal: 4 }]}>
          <PortfolioPdfIcon
            name="building"
            size={height >= 60 ? 18 : 15}
            color={colors.accentRule}
            strokeWidth={1.45}
          />
        </View>
      );
    }
    return (
      <View style={[chromeStyles.photoFallback, boxStyle]}>
        <PortfolioPdfIcon name="building" size={height >= 110 ? 20 : 14} color={colors.accentRule} />
        <Text style={chromeStyles.photoFallbackEyebrow}>{fallbackTitle}</Text>
        {height >= 85 ? <Text style={chromeStyles.photoFallbackText}>{fallbackNote}</Text> : null}
      </View>
    );
  }

  return (
    <View style={[chromeStyles.photoFrame, boxStyle]}>
      <PdfImage
        src={{ data: image.buffer, format: image.format }}
        style={{
          width: '100%',
          height: '100%',
          objectFit,
        }}
      />
    </View>
  );
}

export function IndicativeOverrideBanner({
  override,
  variant = 'desktop',
  compact = false,
}: {
  readonly override: EditorialIndicativeOverride;
  readonly variant?: PdfChromeVariant;
  readonly compact?: boolean;
}): React.ReactElement {
  const isMobile = variant === 'mobile';
  return (
    <View style={compact ? chromeStyles.overrideBoxCompact : chromeStyles.overrideBox} wrap={false}>
      <View style={chromeStyles.overrideHeaderRow}>
        <Text style={[chromeStyles.overrideLabel, isMobile ? { fontSize: 6.2 } : {}]}>
          Indicative Advisor Estimate
        </Text>
        <Text style={[chromeStyles.overridePrice, isMobile ? { fontSize: 8.8 } : {}]}>
          {override.label}
        </Text>
      </View>
      <Text style={[chromeStyles.overrideDisclaimer, isMobile ? { fontSize: 6.4 } : {}]}>
        {override.disclaimer}
        {override.note ? ` · ${override.note}` : ''}
      </Text>
    </View>
  );
}

export function AdvisorRecommendationBox({
  note,
  title = 'Advisor Recommendation',
  variant = 'desktop',
  compact = false,
}: {
  readonly note: string;
  readonly title?: string;
  readonly variant?: PdfChromeVariant;
  readonly compact?: boolean;
}): React.ReactElement {
  const isMobile = variant === 'mobile';
  const cardStyle = isMobile
    ? compact
      ? chromeStyles.advisorCardMobileCompact
      : chromeStyles.advisorCardMobile
    : compact
      ? chromeStyles.advisorCardDesktopCompact
      : chromeStyles.advisorCardDesktop;

  return (
    <View style={cardStyle} wrap={false}>
      <View style={chromeStyles.advisorIconWrap}>
        <PortfolioPdfIcon
          name="star"
          size={isMobile ? (compact ? 12.5 : 14) : compact ? 15 : 16.5}
          color={colors.brandAccent}
        />
      </View>
      <View style={chromeStyles.advisorTextWrap}>
        <Text style={isMobile ? chromeStyles.advisorTitleMobile : chromeStyles.advisorTitleDesktop}>
          {title}
        </Text>
        <Text style={isMobile ? chromeStyles.advisorBodyMobile : chromeStyles.advisorBodyDesktop}>
          {note}
        </Text>
      </View>
    </View>
  );
}

export function AmenityIconStrip({
  amenities,
  maxTiles = 5,
  variant = 'desktop',
  trayStyle = false,
}: {
  readonly amenities: readonly string[];
  readonly maxTiles?: number;
  readonly variant?: PdfChromeVariant;
  readonly trayStyle?: boolean;
}): React.ReactElement | null {
  if (!amenities.length) return null;
  const isMobile = variant === 'mobile';
  const featured = amenities.slice(0, maxTiles);
  const remaining = amenities.slice(maxTiles);

  const row = (
    <View style={chromeStyles.amenityRow}>
      {featured.map((name, idx) => (
        <View
          key={`${name}-${idx}`}
          style={isMobile ? chromeStyles.amenityTileMobile : chromeStyles.amenityTileDesktop}
        >
          <PortfolioPdfIcon
            name={resolveAmenityIconName(name)}
            size={isMobile ? 14.5 : 17}
            color={colors.inkPrimary}
            strokeWidth={1.45}
          />
          <Text style={isMobile ? chromeStyles.amenityLabelMobile : chromeStyles.amenityLabelDesktop}>
            {name}
          </Text>
        </View>
      ))}
    </View>
  );

  return (
    <View wrap={false}>
      {trayStyle ? (
        <View style={isMobile ? chromeStyles.amenityTrayMobile : chromeStyles.amenityTrayDesktop}>
          {row}
        </View>
      ) : (
        row
      )}
      {remaining.length > 0 ? (
        <Text
          style={{
            fontFamily: fonts.body,
            fontSize: isMobile ? 6.5 : 7.3,
            color: colors.inkMuted,
            marginTop: isMobile ? 3.5 : 4.5,
            lineHeight: 1.3,
          }}
        >
          More amenities: {remaining.join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}
