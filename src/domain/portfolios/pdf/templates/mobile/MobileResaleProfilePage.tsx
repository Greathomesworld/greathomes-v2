import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialResaleProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { MOBILE_PAGE_SIZE } from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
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

const { colors, fonts, mobilePage } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  profilePage: {
    backgroundColor: colors.paperWhite,
    paddingTop: 12,
    paddingRight: mobilePage.margin.right,
    paddingBottom: 20,
    paddingLeft: mobilePage.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  pricingRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 5,
  },
  pricingCardLeft: {
    flex: 0.96,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 5,
    paddingHorizontal: 7,
  },
  pricingCardRight: {
    flex: 1.08,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 5,
    paddingHorizontal: 7,
  },
  pricingLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.3,
    color: colors.inkMuted,
  },
  pricingMain: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 12.2,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.14,
  },
  pricingConfig: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.3,
    color: colors.inkPrimary,
    marginTop: 1.5,
    lineHeight: 1.2,
  },
  pricingSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.2,
    color: colors.inkSecondary,
    marginTop: 1,
    lineHeight: 1.2,
  },
  sectionWrap: {
    marginTop: 5,
  },
  sectionHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.inkPrimary,
    marginBottom: 2.5,
  },
  specsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
    columnGap: 6,
  },
  specCellHalf: {
    width: '31.5%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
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
    fontSize: 6,
    color: colors.inkMuted,
    lineHeight: 1.15,
  },
  specValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.1,
    color: colors.inkPrimary,
    marginTop: 0.4,
    lineHeight: 1.18,
  },
  amenitiesBox: {
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5.5,
    paddingVertical: 4.5,
    paddingHorizontal: 6,
  },
  inclusionsLine: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.7,
    color: colors.inkSecondary,
    lineHeight: 1.26,
    marginTop: 3,
  },
  inclusionsBold: {
    fontFamily: fonts.display,
    fontWeight: 700,
    color: colors.inkPrimary,
  },
  locationStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4.5,
    backgroundColor: colors.paperWarm,
    borderWidth: 0.55,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  locationTextCol: {
    flex: 1,
  },
  locationLine: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.7,
    color: colors.inkSecondary,
    lineHeight: 1.26,
  },
});

export interface MobileResaleProfilePageProps {
  readonly resale: EditorialResaleProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Mobile 9:16 Portrait One-Page Resale Profile — matches the unified one-page
 * Great Homes visual system with immediate supporting photography, asking price,
 * specifications grid, furnishing/amenities, and advisor recommendation.
 */
export function MobileResaleProfilePage({
  resale,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileResaleProfilePageProps): React.ReactElement {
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
      : resale.areaSummary ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  const extraAreaSub =
    resale.areaBreakdown.length > 1
      ? resale.areaBreakdown.map((f) => `${f.label}: ${f.value}`).join(' · ')
      : resale.possessionSummary
        ? `Possession: ${resale.possessionSummary}`
        : null;

  const hasThumbStrip =
    resale.thumbnailImages.length > 0 ||
    (resale.primaryImages.length >= 2 && resale.morePhotosCount > 0);
  const hasOverride = Boolean(resale.indicativeOverride);
  const hasDenseSpecs = resale.keyFacts.length > 6;
  const heroHeight = hasThumbStrip
    ? hasOverride
      ? 78
      : hasDenseSpecs
        ? 90
        : 102
    : hasOverride
      ? 106
      : 126;
  const thumbHeight = hasOverride ? 28 : 34;

  const hasFurnishingOrAmenities =
    resale.furnishingDetails.length > 0 || resale.flatAmenities.length > 0;
  const hasLocationOrHighlights = Boolean(resale.address || resale.highlights.length > 0);

  const combinedNote = [
    resale.advisorNotes,
    resale.indicativeOverride?.note ? `Pricing note: ${resale.indicativeOverride.note}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Page size={MOBILE_PAGE_SIZE} style={styles.profilePage}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Property Portfolio"
        subtitle={versionLabel}
        variant="mobile"
        compact
      />

      <ProfileIdentityHeader
        eyebrow="RESALE PROFILE"
        title={resale.title}
        byline={subtitleParts.length > 0 ? subtitleParts.join(' · ') : null}
        badges={badges}
        variant="mobile"
      />

      <ProfilePhotoCluster
        heroImage={resale.heroImage}
        galleryImages={resale.galleryImages}
        primaryImages={resale.primaryImages}
        thumbnailImages={resale.thumbnailImages}
        morePhotosCount={resale.morePhotosCount}
        heroHeight={heroHeight}
        thumbHeight={thumbHeight}
        variant="mobile"
        fallbackTitle="Resale Property Photography"
        fallbackNote="Photos available on request via your Great Homes advisor."
      />

      {/* Resale Asking Price + Configuration & Area — zero project configuration pricing */}
      <View style={styles.pricingRow} wrap={false}>
        <View style={styles.pricingCardLeft}>
          <Text style={styles.pricingLabel}>Asking Price</Text>
          <Text style={styles.pricingMain}>{resale.askingPriceLabel}</Text>
          <Text style={styles.pricingSub}>Indicative asking price</Text>
        </View>
        <View style={styles.pricingCardRight}>
          <Text style={styles.pricingLabel}>Configuration & Area</Text>
          <Text style={styles.pricingConfig}>{configAreaSummary || resale.propertyTypeLabel}</Text>
          {extraAreaSub ? <Text style={styles.pricingSub}>{extraAreaSub}</Text> : null}
        </View>
      </View>

      {resale.indicativeOverride ? (
        <View style={{ marginTop: 5 }}>
          <IndicativeOverrideBanner override={resale.indicativeOverride} variant="mobile" compact />
        </View>
      ) : null}

      {resale.keyFacts.length > 0 ? (
        <View style={styles.sectionWrap} wrap={false}>
          <Text style={styles.sectionHeading}>Property Specifications</Text>
          <View style={styles.specsGrid}>
            {resale.keyFacts.map((fact, idx) => (
              <View key={`mrf-${idx}`} style={styles.specCellHalf}>
                <View style={styles.specIconBox}>
                  <PortfolioPdfIcon
                    name={resolveSpecIconName(fact.label)}
                    size={11.5}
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

      {hasFurnishingOrAmenities ? (
        <View style={styles.sectionWrap} wrap={false}>
          <View style={styles.amenitiesBox}>
            <Text style={styles.sectionHeading}>
              {resale.furnishingDetails.length > 0
                ? 'Furnishing & Amenities'
                : 'Amenities & Features'}
            </Text>
            {resale.flatAmenities.length > 0 ? (
              <AmenityIconStrip
                amenities={resale.flatAmenities}
                maxTiles={5}
                variant="mobile"
                trayStyle
              />
            ) : null}
            {resale.furnishingDetails.length > 0 ? (
              <Text style={styles.inclusionsLine}>
                <Text style={styles.inclusionsBold}>Inclusions: </Text>
                {resale.furnishingDetails.join(' · ')}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {hasLocationOrHighlights ? (
        <View style={styles.sectionWrap} wrap={false}>
          <View style={styles.locationStrip}>
            <PortfolioPdfIcon name="pin" size={11.5} color={colors.brandAccent} strokeWidth={1.65} />
            <View style={styles.locationTextCol}>
              <Text style={styles.locationLine}>
                <Text style={styles.inclusionsBold}>Location & Highlights: </Text>
                {[resale.address, ...resale.highlights].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {combinedNote ? (
        <View style={styles.sectionWrap}>
          <AdvisorRecommendationBox note={combinedNote} variant="mobile" compact />
        </View>
      ) : null}

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="mobile"
      />
    </Page>
  );
}
