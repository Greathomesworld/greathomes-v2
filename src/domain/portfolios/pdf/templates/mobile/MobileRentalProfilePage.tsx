import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialRentalProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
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
  financialRow: {
    flexDirection: 'row',
    gap: 4.5,
    marginTop: 5,
  },
  financialCard: {
    flex: 1,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  financialLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.1,
    color: colors.inkMuted,
  },
  financialValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.8,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.16,
  },
  financialSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.9,
    color: colors.inkSecondary,
    marginTop: 0.8,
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

export interface MobileRentalProfilePageProps {
  readonly rental: EditorialRentalProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Mobile 9:16 Portrait One-Page Rental Profile — matches the unified one-page
 * Great Homes visual system while keeping Monthly Rent, Maintenance, and
 * Security Deposit strictly separated.
 */
export function MobileRentalProfilePage({
  rental,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileRentalProfilePageProps): React.ReactElement {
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
  const hasDenseSpecs = rental.keyFacts.length > 6;
  const heroHeight = hasThumbStrip
    ? hasOverride
      ? 78
      : hasDenseSpecs
        ? 88
        : 100
    : hasOverride
      ? 104
      : 124;
  const thumbHeight = hasOverride ? 28 : 34;

  const hasFurnishingOrAmenities =
    rental.furnishingDetails.length > 0 || rental.flatAmenities.length > 0;
  const hasLocationOrHighlights = Boolean(rental.address || rental.highlights.length > 0);

  const combinedNote = [
    rental.advisorNotes,
    rental.indicativeOverride?.note ? `Pricing note: ${rental.indicativeOverride.note}` : null,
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
        eyebrow="RENTAL PROFILE"
        title={rental.title}
        byline={subtitleParts.length > 0 ? subtitleParts.join(' · ') : null}
        badges={badges}
        variant="mobile"
      />

      <ProfilePhotoCluster
        heroImage={rental.heroImage}
        galleryImages={rental.galleryImages}
        primaryImages={rental.primaryImages}
        thumbnailImages={rental.thumbnailImages}
        morePhotosCount={rental.morePhotosCount}
        heroHeight={heroHeight}
        thumbHeight={thumbHeight}
        variant="mobile"
        fallbackTitle="Rental Property Photography"
        fallbackNote="Photos available on request via your Great Homes advisor."
      />

      {/* Strictly 3 separated rental cost cards — never combined into purchase price or total */}
      <View style={styles.financialRow} wrap={false}>
        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Monthly Rent</Text>
          <Text style={styles.financialValue}>{rental.monthlyRentLabel}</Text>
          <Text style={styles.financialSub}>Monthly</Text>
        </View>

        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Maintenance</Text>
          <Text style={styles.financialValue}>{rental.maintenanceLabel ?? 'On Request'}</Text>
          <Text style={styles.financialSub}>
            {rental.maintenanceLabel ? 'Separate charge' : 'Confirm'}
          </Text>
        </View>

        <View style={styles.financialCard}>
          <Text style={styles.financialLabel}>Security Deposit</Text>
          <Text style={styles.financialValue}>{rental.securityDepositLabel ?? 'On Request'}</Text>
          <Text style={styles.financialSub}>
            {rental.securityDepositLabel ? 'Refundable' : 'Confirm'}
          </Text>
        </View>
      </View>

      {rental.indicativeOverride ? (
        <View style={{ marginTop: 5 }}>
          <IndicativeOverrideBanner override={rental.indicativeOverride} variant="mobile" compact />
        </View>
      ) : null}

      {rental.keyFacts.length > 0 ? (
        <View style={styles.sectionWrap} wrap={false}>
          <Text style={styles.sectionHeading}>Lease & Property Details</Text>
          <View style={styles.specsGrid}>
            {rental.keyFacts.map((fact, idx) => (
              <View key={`mrt-${idx}`} style={styles.specCellHalf}>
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
              {rental.furnishingDetails.length > 0
                ? 'Furnishing Inclusions & Amenities'
                : 'Amenities & Features'}
            </Text>
            {rental.flatAmenities.length > 0 ? (
              <AmenityIconStrip
                amenities={rental.flatAmenities}
                maxTiles={5}
                variant="mobile"
                trayStyle
              />
            ) : null}
            {rental.furnishingDetails.length > 0 ? (
              <Text style={styles.inclusionsLine}>
                <Text style={styles.inclusionsBold}>Inclusions: </Text>
                {rental.furnishingDetails.join(' · ')}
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
                {[rental.address, ...rental.highlights].filter(Boolean).join(' · ')}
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
