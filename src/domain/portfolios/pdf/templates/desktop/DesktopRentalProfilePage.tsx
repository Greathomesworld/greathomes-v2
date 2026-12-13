import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialRentalProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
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
  financialRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 9,
  },
  financialCard: {
    flex: 1,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 8.5,
    paddingHorizontal: 10.5,
  },
  financialLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.4,
    color: colors.inkMuted,
  },
  financialValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 13.5,
    color: colors.inkPrimary,
    marginTop: 2.5,
    lineHeight: 1.18,
  },
  financialSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkSecondary,
    marginTop: 2,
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

export interface DesktopRentalProfilePageProps {
  readonly rental: EditorialRentalProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Desktop A4 Portrait One-Page Rental Profile — aligned to the approved Kalyani Crest
 * one-page visual system with strictly separated Monthly Rent, Maintenance, and
 * Security Deposit cards and zero irrelevant project fields.
 */
export function DesktopRentalProfilePage({
  rental,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopRentalProfilePageProps): React.ReactElement {
  const subtitleParts = [rental.communityName, rental.locationLine].filter(Boolean);

  const badges: ProfileBadgeSpec[] = [
    { label: 'RENTAL HOME', tone: 'blue', showCheckIcon: true },
  ];
  if (rental.recommendationBadgeLabel) {
    badges.push({
      label: rental.recommendationBadgeLabel,
      tone: rental.recommendationTier === 'ALTERNATIVE' ? 'amber' : 'coral',
    });
  }

  const hasThumbStrip =
    rental.thumbnailImages.length > 0 ||
    (rental.primaryImages.length >= 2 && rental.morePhotosCount > 0);
  const hasOverride = Boolean(rental.indicativeOverride);
  const heroHeight = hasThumbStrip
    ? hasOverride
      ? 152
      : 170
    : hasOverride
      ? 192
      : 214;
  const thumbHeight = hasOverride ? 50 : 56;

  const hasFurnishingOrAmenities =
    rental.furnishingDetails.length > 0 || rental.flatAmenities.length > 0;
  const hasLocationOrHighlights = Boolean(
    rental.address || rental.locationLine || rental.highlights.length > 0
  );

  const combinedNote = [
    rental.advisorNotes,
    rental.indicativeOverride?.note ? `Pricing note: ${rental.indicativeOverride.note}` : null,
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
        eyebrow="RENTAL PROFILE"
        title={rental.title}
        byline={subtitleParts.length > 0 ? subtitleParts.join(' · ') : null}
        badges={badges}
        variant="desktop"
      />

      <ProfilePhotoCluster
        heroImage={rental.heroImage}
        galleryImages={rental.galleryImages}
        primaryImages={rental.primaryImages}
        thumbnailImages={rental.thumbnailImages}
        morePhotosCount={rental.morePhotosCount}
        heroHeight={heroHeight}
        thumbHeight={thumbHeight}
        variant="desktop"
        fallbackTitle="Rental Property Photography"
        fallbackNote="Photos available on request via your Great Homes advisor."
      />

      {/* Strictly 3 separated rental financial cards — never merged into purchase price or total */}
      <View style={styles.financialRow} wrap={false}>
        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Monthly Rent</Text>
          <Text style={styles.financialValue}>{rental.monthlyRentLabel}</Text>
          <Text style={styles.financialSub}>Monthly rental</Text>
        </View>

        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Maintenance</Text>
          <Text style={styles.financialValue}>{rental.maintenanceLabel ?? 'On Request'}</Text>
          <Text style={styles.financialSub}>
            {rental.maintenanceLabel ? 'Separate society charge' : 'Confirm with advisor'}
          </Text>
        </View>

        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Security Deposit</Text>
          <Text style={styles.financialValue}>{rental.securityDepositLabel ?? 'On Request'}</Text>
          <Text style={styles.financialSub}>
            {rental.securityDepositLabel ? 'Refundable deposit' : 'Confirm with advisor'}
          </Text>
        </View>
      </View>

      {rental.indicativeOverride ? (
        <View style={{ marginTop: 7 }}>
          <IndicativeOverrideBanner override={rental.indicativeOverride} variant="desktop" compact />
        </View>
      ) : null}

      {/* Compact 3-Column Icon Grid: Lease & Property Details */}
      {rental.keyFacts.length > 0 ? (
        <View style={styles.sectionWrap} wrap={false}>
          <Text style={styles.sectionHeading}>Lease & Property Details</Text>
          <View style={styles.specsGrid}>
            {rental.keyFacts.map((fact, idx) => (
              <View key={`drtf-${idx}`} style={styles.specCellThird}>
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

      {/* Lower Two-Column Cards: Furnishing Inclusions & Amenities + Location & Highlights */}
      {hasFurnishingOrAmenities || hasLocationOrHighlights ? (
        <View style={styles.lowerTwoCol} wrap={false}>
          {hasFurnishingOrAmenities ? (
            <View style={hasLocationOrHighlights ? styles.lowerCardLeft : styles.lowerCardFull}>
              <Text style={styles.sectionHeading}>
                {rental.furnishingDetails.length > 0
                  ? 'Furnishing Inclusions & Amenities'
                  : 'Amenities & Features'}
              </Text>
              {rental.flatAmenities.length > 0 ? (
                <AmenityIconStrip
                  amenities={rental.flatAmenities}
                  maxTiles={5}
                  variant="desktop"
                  trayStyle
                />
              ) : null}
              {rental.furnishingDetails.length > 0 ? (
                <Text style={styles.inclusionsLine}>
                  <Text style={styles.inclusionsLabel}>Inclusions: </Text>
                  {rental.furnishingDetails.join(' · ')}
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
              {rental.locationLine ? (
                <Text style={styles.locationPrimary}>{rental.locationLine}</Text>
              ) : null}
              {rental.address && rental.address !== rental.locationLine ? (
                <View style={styles.bulletRow}>
                  <Text style={styles.bulletDot}>•</Text>
                  <Text style={styles.bulletText}>{rental.address}</Text>
                </View>
              ) : null}
              {rental.highlights.map((hl, idx) => (
                <View key={`drthl-${idx}`} style={styles.bulletRow}>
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
