import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialResaleProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  AdvisorRecommendationBox,
  AmenityIconStrip,
  IndicativeOverrideBanner,
  PortfolioPageFooter,
  PortfolioPageHeader,
  ProfileIdentityHeader,
  ProfilePhotoCluster,
  type ProfileBadgeSpec,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  PortfolioPdfIcon,
  resolveSpecIconName,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  profilePage: {
    backgroundColor: colors.paperWhite,
    paddingTop: 22,
    paddingRight: page.margin.right,
    paddingBottom: 42,
    paddingLeft: page.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  pricingRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 9,
  },
  pricingCard: {
    flex: 1,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10.5,
  },
  pricingCardWide: {
    flex: 1.12,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10.5,
  },
  pricingLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.4,
    color: colors.inkMuted,
  },
  pricingMain: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 15,
    color: colors.inkPrimary,
    marginTop: 2.5,
    lineHeight: 1.15,
  },
  pricingConfig: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.inkPrimary,
    marginTop: 3,
    lineHeight: 1.24,
  },
  pricingSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.2,
    color: colors.inkSecondary,
    marginTop: 2,
    lineHeight: 1.28,
  },
  readinessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5.5,
  },
  readinessValue: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.4,
    color: colors.inkPrimary,
    lineHeight: 1.24,
  },
  sectionWrap: {
    marginTop: 10.5,
  },
  sectionHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10,
    color: colors.inkPrimary,
    marginBottom: 6,
  },
  specsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 7.5,
    columnGap: 10,
  },
  specCellThird: {
    width: '31.5%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6.5,
  },
  specIconBox: {
    marginTop: 1,
    flexShrink: 0,
  },
  specTextCol: {
    flex: 1,
  },
  specLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkMuted,
    lineHeight: 1.2,
  },
  specValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.3,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.24,
  },
  lowerTwoCol: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10.5,
  },
  lowerCardLeft: {
    flex: 1.15,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10,
  },
  lowerCardRight: {
    flex: 0.88,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10,
  },
  lowerCardFull: {
    flex: 1,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10,
  },
  inclusionsLine: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.6,
    color: colors.inkSecondary,
    lineHeight: 1.36,
    marginTop: 5,
  },
  inclusionsLabel: {
    fontFamily: fonts.display,
    fontWeight: 700,
    color: colors.inkPrimary,
  },
  locationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  locationHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.6,
    color: colors.inkPrimary,
  },
  locationPrimary: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8.1,
    color: colors.inkPrimary,
    lineHeight: 1.32,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4.5,
    marginTop: 3.5,
  },
  bulletDot: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8,
    color: colors.brandAccent,
    marginTop: 0.2,
  },
  bulletText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.5,
    color: colors.inkSecondary,
    lineHeight: 1.34,
  },
  recommendationWrap: {
    marginTop: 9,
  },
});

export interface DesktopResaleProfilePageProps {
  readonly resale: EditorialResaleProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Desktop A4 Portrait One-Page Resale Profile — aligned to the approved Kalyani Crest
 * one-page visual system while keeping resale asking price, specifications, and
 * inclusions strictly free of project-only configuration pricing.
 */
export function DesktopResaleProfilePage({
  resale,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopResaleProfilePageProps): React.ReactElement {
  const subtitleParts = [resale.communityName, resale.locationLine].filter(Boolean);

  const badges: ProfileBadgeSpec[] = [
    { label: 'RESALE HOME', tone: 'coral', showCheckIcon: true },
  ];
  if (resale.recommendationBadgeLabel) {
    badges.push({
      label: resale.recommendationBadgeLabel,
      tone: resale.recommendationTier === 'ALTERNATIVE' ? 'amber' : 'green',
    });
  }

  const configAreaSummary = [
    resale.configurationLabel,
    resale.carpetAreaLabel
      ? `${resale.carpetAreaLabel} Carpet`
      : resale.areaSummary
        ? `${resale.areaSummary}${resale.areaBasisLabel ? ` (${resale.areaBasisLabel})` : ''}`
        : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const extraAreaSub =
    resale.areaBreakdown.length > 1
      ? resale.areaBreakdown.map((f) => `${f.label}: ${f.value}`).join(' · ')
      : null;

  const hasThumbStrip =
    resale.thumbnailImages.length > 0 ||
    (resale.primaryImages.length >= 2 && resale.morePhotosCount > 0);
  const hasOverride = Boolean(resale.indicativeOverride);
  const heroHeight = hasThumbStrip
    ? hasOverride
      ? 152
      : 170
    : hasOverride
      ? 192
      : 214;
  const thumbHeight = hasOverride ? 50 : 56;

  const readinessPrimary =
    resale.possessionSummary ?? resale.furnishingLabel ?? resale.propertyTypeLabel;
  const readinessSecondary = [
    resale.possessionSummary && resale.furnishingLabel ? resale.furnishingLabel : null,
    resale.floorSummary ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  const hasFurnishingOrAmenities =
    resale.furnishingDetails.length > 0 || resale.flatAmenities.length > 0;
  const hasLocationOrHighlights = Boolean(
    resale.address || resale.locationLine || resale.highlights.length > 0
  );

  const combinedNote = [
    resale.advisorNotes,
    resale.indicativeOverride?.note ? `Pricing note: ${resale.indicativeOverride.note}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <Page size={page.format} orientation={page.orientation} style={styles.profilePage}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Property Portfolio"
        subtitle={[portfolioCode, versionLabel].filter(Boolean).join(' · ')}
        variant="desktop"
        compact
      />

      <ProfileIdentityHeader
        eyebrow="RESALE PROFILE"
        title={resale.title}
        byline={subtitleParts.length > 0 ? subtitleParts.join(' · ') : null}
        badges={badges}
        variant="desktop"
      />

      <ProfilePhotoCluster
        heroImage={resale.heroImage}
        galleryImages={resale.galleryImages}
        primaryImages={resale.primaryImages}
        thumbnailImages={resale.thumbnailImages}
        morePhotosCount={resale.morePhotosCount}
        heroHeight={heroHeight}
        thumbHeight={thumbHeight}
        variant="desktop"
        fallbackTitle="Resale Property Photography"
        fallbackNote="Photos available on request via your Great Homes advisor."
      />

      {/* Resale Pricing Strip — Strictly Asking Price + Configuration/Area + Readiness (Zero project config pricing) */}
      <View style={styles.pricingRow} wrap={false}>
        <View style={styles.pricingCardWide}>
          <Text style={styles.pricingLabel}>Asking Price</Text>
          <Text style={styles.pricingMain}>{resale.askingPriceLabel}</Text>
          <Text style={styles.pricingSub}>Indicative asking price</Text>
        </View>

        <View style={styles.pricingCardWide}>
          <Text style={styles.pricingLabel}>Configuration & Area</Text>
          <Text style={styles.pricingConfig}>{configAreaSummary || resale.propertyTypeLabel}</Text>
          {extraAreaSub ? <Text style={styles.pricingSub}>{extraAreaSub}</Text> : null}
        </View>

        <View style={styles.pricingCard}>
          <Text style={styles.pricingLabel}>
            {resale.possessionSummary ? 'Possession & Status' : 'Property Overview'}
          </Text>
          <View style={styles.readinessRow}>
            <PortfolioPdfIcon name="home" size={14} color={colors.inkPrimary} strokeWidth={1.45} />
            <Text style={styles.readinessValue}>{readinessPrimary}</Text>
          </View>
          {readinessSecondary ? <Text style={styles.pricingSub}>{readinessSecondary}</Text> : null}
        </View>
      </View>

      {resale.indicativeOverride ? (
        <View style={{ marginTop: 7 }}>
          <IndicativeOverrideBanner override={resale.indicativeOverride} variant="desktop" compact />
        </View>
      ) : null}

      {/* Compact 3-Column Icon Specifications Grid */}
      {resale.keyFacts.length > 0 ? (
        <View style={styles.sectionWrap} wrap={false}>
          <Text style={styles.sectionHeading}>Property Specifications</Text>
          <View style={styles.specsGrid}>
            {resale.keyFacts.map((fact, idx) => (
              <View key={`drf-${idx}`} style={styles.specCellThird}>
                <View style={styles.specIconBox}>
                  <PortfolioPdfIcon
                    name={resolveSpecIconName(fact.label)}
                    size={14}
                    color={colors.inkPrimary}
                    strokeWidth={1.45}
                  />
                </View>
                <View style={styles.specTextCol}>
                  <Text style={styles.specLabel}>{fact.label}</Text>
                  <Text style={styles.specValue}>{fact.value}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Lower Two-Column Cards: Furnishing & Amenities + Location & Highlights */}
      {hasFurnishingOrAmenities || hasLocationOrHighlights ? (
        <View style={styles.lowerTwoCol} wrap={false}>
          {hasFurnishingOrAmenities ? (
            <View style={hasLocationOrHighlights ? styles.lowerCardLeft : styles.lowerCardFull}>
              <Text style={styles.sectionHeading}>
                {resale.furnishingDetails.length > 0
                  ? 'Furnishing & Amenities'
                  : 'Amenities & Features'}
              </Text>
              {resale.flatAmenities.length > 0 ? (
                <AmenityIconStrip
                  amenities={resale.flatAmenities}
                  maxTiles={5}
                  variant="desktop"
                  trayStyle
                />
              ) : null}
              {resale.furnishingDetails.length > 0 ? (
                <Text style={styles.inclusionsLine}>
                  <Text style={styles.inclusionsLabel}>Inclusions: </Text>
                  {resale.furnishingDetails.join(' · ')}
                </Text>
              ) : null}
            </View>
          ) : null}

          {hasLocationOrHighlights ? (
            <View style={hasFurnishingOrAmenities ? styles.lowerCardRight : styles.lowerCardFull}>
              <View style={styles.locationHeaderRow}>
                <PortfolioPdfIcon name="pin" size={13.5} color={colors.brandAccent} strokeWidth={1.7} />
                <Text style={styles.locationHeading}>Location & Highlights</Text>
              </View>
              {resale.locationLine ? (
                <Text style={styles.locationPrimary}>{resale.locationLine}</Text>
              ) : null}
              {resale.address && resale.address !== resale.locationLine ? (
                <View style={styles.bulletRow}>
                  <Text style={styles.bulletDot}>•</Text>
                  <Text style={styles.bulletText}>{resale.address}</Text>
                </View>
              ) : null}
              {resale.highlights.map((hl, idx) => (
                <View key={`drhl-${idx}`} style={styles.bulletRow}>
                  <Text style={styles.bulletDot}>•</Text>
                  <Text style={styles.bulletText}>{hl}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {combinedNote ? (
        <View style={styles.recommendationWrap}>
          <AdvisorRecommendationBox note={combinedNote} variant="desktop" compact />
        </View>
      ) : null}

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="desktop"
        showSkylineAccent
      />
    </Page>
  );
}
