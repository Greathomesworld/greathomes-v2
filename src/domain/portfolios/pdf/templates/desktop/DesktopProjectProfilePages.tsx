import React from 'react';
import { Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  ProjectTypologyGroupSummary,
  TypologyAvailabilityTone,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import type { EditorialProjectProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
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

const AVAILABILITY_PILL_COLORS: Record<
  TypologyAvailabilityTone,
  { bg: string; fg: string }
> = {
  available: { bg: colors.verifiedGreenSoft, fg: colors.verifiedGreen },
  limited: { bg: colors.alternativeAmberSoft, fg: colors.alternativeAmber },
  on_request: { bg: colors.paperWarm, fg: colors.inkSecondary },
  sold_out: { bg: '#F4F4F5', fg: colors.inkMuted },
  none: { bg: 'transparent', fg: 'transparent' },
};

const styles = StyleSheet.create({
  profilePage: {
    backgroundColor: colors.paperWhite,
    paddingTop: 20,
    paddingRight: page.margin.right,
    paddingBottom: 38,
    paddingLeft: page.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },

  /* Configurations + Actions Split Row (Concept 2) */
  configActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 9,
    alignItems: 'stretch',
  },
  configPanelWithActions: {
    flex: 1.56,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 10.5,
    justifyContent: 'space-between',
  },
  configPanelFull: {
    flex: 1,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  configHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 7,
  },
  configHeaderTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.6,
    color: colors.inkPrimary,
    lineHeight: 1.18,
  },
  configHeaderSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkMuted,
    marginTop: 1,
  },
  typologyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  typologyCardTwo: {
    width: '48.6%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 6.5,
    paddingVertical: 7,
    paddingHorizontal: 8.5,
  },
  typologyCardThree: {
    width: '31.7%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 6.5,
    paddingVertical: 6.5,
    paddingHorizontal: 7.5,
  },
  typologyCardFull: {
    width: '100%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 6.5,
    paddingVertical: 7.5,
    paddingHorizontal: 9.5,
  },
  typologyCardSelected: {
    borderColor: colors.brandAccent,
    borderWidth: 0.9,
  },
  typologyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: 4,
  },
  typologyTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.6,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  typologyTitleCompact: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.4,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  availPill: {
    paddingVertical: 1.8,
    paddingHorizontal: 5.5,
    borderRadius: 7,
  },
  availPillText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 6.3,
    lineHeight: 1.1,
  },
  typologyMetricVal: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8.5,
    color: colors.inkPrimary,
    lineHeight: 1.2,
  },
  typologyMetricValCompact: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7.9,
    color: colors.inkPrimary,
    lineHeight: 1.2,
  },
  typologyMetricLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkMuted,
    marginTop: 1,
  },
  typologyDivider: {
    borderTopWidth: 0.55,
    borderTopColor: colors.borderWarm,
    marginVertical: 4.5,
  },
  typologyPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.8,
    color: colors.brandAccent,
    lineHeight: 1.18,
  },
  typologyPriceCompact: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.7,
    color: colors.brandAccent,
    lineHeight: 1.18,
  },
  typologyPriceMuted: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.6,
    color: colors.inkSecondary,
    lineHeight: 1.2,
  },
  configDisclaimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    marginTop: 6.5,
  },
  configDisclaimerText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkMuted,
    lineHeight: 1.25,
  },

  /* Right Action Cards Column (Download Brochure & View Floor Plans) */
  actionsCol: {
    flex: 0.88,
    gap: 7.5,
    justifyContent: 'space-between',
  },
  actionsColCompact: {
    flex: 0.88,
    gap: 7.5,
    justifyContent: 'flex-start',
  },
  actionLink: {
    textDecoration: 'none',
    flex: 1,
  },
  actionLinkCompact: {
    textDecoration: 'none',
  },
  actionCardBrochure: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.75,
    borderColor: '#F3D1C6',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 10.5,
  },
  actionCardBrochureCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.75,
    borderColor: '#F3D1C6',
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 10.5,
    minHeight: 56,
  },
  actionCardFloorPlan: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.75,
    borderColor: '#CBEBD9',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 10.5,
  },
  actionCardFloorPlanCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.75,
    borderColor: '#CBEBD9',
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 10.5,
    minHeight: 56,
  },
  actionLeftGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8.5,
  },
  actionIconBoxCoral: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: colors.brandAccentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionIconBoxGreen: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: colors.verifiedGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.2,
    color: colors.inkPrimary,
    lineHeight: 1.2,
  },
  actionSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkMuted,
    marginTop: 1.5,
  },

  /* Mid 2-Column Row: Project Overview + Key Project Facts */
  midTwoCol: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 9.5,
  },
  midLeftCol: {
    flex: 0.98,
    paddingRight: 11,
    borderRightWidth: 0.65,
    borderRightColor: colors.borderWarm,
  },
  midRightCol: {
    flex: 1.02,
  },
  midFullCol: {
    flex: 1,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5.5,
    marginBottom: 5.5,
  },
  sectionHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.8,
    color: colors.inkPrimary,
  },
  overviewBody: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.15,
    color: colors.inkSecondary,
    lineHeight: 1.44,
  },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 7,
    columnGap: 10,
  },
  factsGridCompact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4.5,
    columnGap: 10,
  },
  factCellHalf: {
    width: '47.4%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  factIconBox: {
    marginTop: 1,
    flexShrink: 0,
  },
  factTextCol: {
    flex: 1,
    minWidth: 0,
  },
  factLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7,
    color: colors.inkMuted,
    lineHeight: 1.2,
  },
  factValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.1,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.24,
  },
  factValueCompact: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.05,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.24,
  },

  /* RERA Verification Banner Strip (Concept 2) */
  reraStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.verifiedGreenSoft,
    borderWidth: 0.7,
    borderColor: '#C6EBD7',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginTop: 8.5,
  },
  reraLead: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.verifiedGreen,
  },
  reraDivider: {
    width: 0.7,
    height: 10,
    backgroundColor: '#A7DFC1',
  },
  reraDetails: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.5,
    color: colors.inkSecondary,
  },

  /* Warm Highlights / Amenities Bottom Band */
  amenitiesBand: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginTop: 8,
  },
  bandHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  bandHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.6,
    color: colors.inkPrimary,
  },
  bandLocationTag: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.2,
    color: colors.inkMuted,
  },
  highlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  highlightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    width: '48.2%',
  },
  highlightDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.brandAccent,
    flexShrink: 0,
  },
  highlightText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.4,
    color: colors.inkSecondary,
    lineHeight: 1.3,
  },
  recommendationWrap: {
    marginTop: 7.5,
  },
});

export interface DesktopProjectProfilePagesProps {
  readonly project: EditorialProjectProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

function renderTypologyCard(
  group: ProjectTypologyGroupSummary,
  cardStyle: 'full' | 'two' | 'three',
  idx: number
): React.ReactElement {
  const isCompact = cardStyle === 'three';
  const availColors = AVAILABILITY_PILL_COLORS[group.availabilityTone];

  return (
    <View
      key={`typ-${group.groupKey}-${idx}`}
      style={[
        cardStyle === 'full'
          ? styles.typologyCardFull
          : cardStyle === 'three'
            ? styles.typologyCardThree
            : styles.typologyCardTwo,
        group.isSelectedHighlight ? styles.typologyCardSelected : {},
      ]}
      wrap={false}
    >
      <View style={styles.typologyTopRow}>
        <Text style={isCompact ? styles.typologyTitleCompact : styles.typologyTitle}>
          {group.label}
        </Text>
        {group.availabilityLabel ? (
          <View style={[styles.availPill, { backgroundColor: availColors.bg }]}>
            <Text style={[styles.availPillText, { color: availColors.fg }]}>
              {group.availabilityLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <Text style={isCompact ? styles.typologyMetricValCompact : styles.typologyMetricVal}>
        {group.carpetAreaRangeLabel}
      </Text>
      <Text style={styles.typologyMetricLabel}>Carpet Area</Text>

      <View style={styles.typologyDivider} />

      <Text
        style={
          group.isAllPriceOnRequest
            ? styles.typologyPriceMuted
            : isCompact
              ? styles.typologyPriceCompact
              : styles.typologyPrice
        }
      >
        {group.priceRangeLabel}
      </Text>
      <Text style={styles.typologyMetricLabel}>
        {group.priceSubnote ?? 'Price Range'}
      </Text>
    </View>
  );
}

/**
 * Desktop A4 Portrait One-Page Project Profile — refined to Concept 2 editorial
 * presentation with two-photo primary gallery, BHK typology ranges, clickable
 * Brochure & Floor Plan actions, clean prose overview, and RERA verification strip.
 */
export function DesktopProjectProfilePages({
  project,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopProjectProfilePagesProps): React.ReactElement {
  const bylineParts = [
    project.developerName ? `By ${project.developerName}` : null,
    project.locationLine,
  ].filter(Boolean);

  const badges: ProfileBadgeSpec[] = [];
  if (project.reraVerified) {
    badges.push({ label: 'RERA VERIFIED', tone: 'green', showCheckIcon: true });
  }
  badges.push({ label: 'NEW PROJECT', tone: 'green', showCheckIcon: true });
  if (project.recommendationBadgeLabel) {
    badges.push({
      label: project.recommendationBadgeLabel,
      tone: project.recommendationTier === 'ALTERNATIVE' ? 'amber' : 'coral',
    });
  }

  const hasBrochureAction = Boolean(project.brochureDownloadUrl);
  const floorPlanLinkSrc =
    project.floorPlansNavigationMode === 'internal' && project.floorPlanAnchorId
      ? `#${project.floorPlanAnchorId}`
      : project.floorPlansNavigationMode === 'external' && project.floorPlansUrl
        ? project.floorPlansUrl
        : null;
  const floorPlanSubtitle =
    project.floorPlansNavigationMode === 'internal'
      ? 'View layouts & typologies'
      : 'Explore configurations online';
  const hasFloorPlanAction = Boolean(floorPlanLinkSrc);
  const actionCount = (hasBrochureAction ? 1 : 0) + (hasFloorPlanAction ? 1 : 0);
  const hasActionColumn = actionCount > 0;

  // Cap displayed typology cards cleanly to 6 groups so page height remains balanced
  const displayedGroups = project.typologyGroups.slice(0, 6);
  const useThreeColGrid =
    displayedGroups.length === 3 ||
    displayedGroups.length === 5 ||
    displayedGroups.length >= 6 ||
    (!hasActionColumn && displayedGroups.length >= 3);
  const cardLayoutMode: 'full' | 'two' | 'three' =
    displayedGroups.length <= 1 ? 'full' : useThreeColGrid ? 'three' : 'two';
  const typologyRows =
    displayedGroups.length === 0
      ? 1
      : cardLayoutMode === 'three'
        ? Math.ceil(displayedGroups.length / 3)
        : cardLayoutMode === 'two'
          ? Math.ceil(displayedGroups.length / 2)
          : 1;

  const hasThumbStrip =
    project.thumbnailImages.length > 0 ||
    (project.primaryImages.length >= 2 && project.morePhotosCount > 0);
  const hasOverride = Boolean(project.indicativeOverride);
  const combinedAdvisorNote = [
    project.advisorNotes,
    project.indicativeOverride?.note ? `Pricing note: ${project.indicativeOverride.note}` : null,
  ]
    .filter(Boolean)
    .join('\n');
  const hasAdvisorNote = Boolean(combinedAdvisorNote);
  const hasReraStrip = project.reraVerified;
  const hasAmenitiesOrHighlights =
    project.flatAmenities.length > 0 || project.highlights.length > 0;

  const useCompactActionCard = actionCount === 1 || typologyRows >= 2;
  const hasExpandedFacts = project.keyFacts.length > 6;

  // Calibrated vertical budget so every Project Profile fits cleanly on 1 A4 page
  let primaryHeight = hasThumbStrip ? 156 : 196;
  let thumbHeight = 50;
  if (typologyRows >= 2) {
    primaryHeight -= 32;
    thumbHeight = 42;
  }
  if (hasExpandedFacts) {
    primaryHeight -= 18;
    thumbHeight = Math.min(thumbHeight, 44);
  }
  if (hasOverride) {
    primaryHeight -= 24;
    thumbHeight = Math.min(thumbHeight, 44);
  }
  if (hasAdvisorNote && hasReraStrip && hasAmenitiesOrHighlights) {
    primaryHeight -= 18;
    thumbHeight = Math.min(thumbHeight, 44);
  }
  primaryHeight = Math.max(primaryHeight, 100);

  const overviewParagraph =
    project.overviewText ??
    project.subtitle ??
    (project.highlights.length > 0 ? project.highlights[0] : null);

  const reraStripParts = [
    project.reraRegistrationNumber ?? null,
    project.possessionSummary ? `Possession: ${project.possessionSummary}` : null,
    project.configurationSummary ? `Configurations: ${project.configurationSummary}` : null,
  ].filter(Boolean);

  const fallbackConfigTitle =
    project.selectedConfiguration?.name ??
    project.configurationSummary ??
    project.propertyTypeLabel;
  const fallbackAreaText =
    project.selectedConfiguration?.areaBreakdown[0]
      ? `${project.selectedConfiguration.areaBreakdown[0].value} (${project.selectedConfiguration.areaBreakdown[0].label})`
      : project.carpetAreaLabel
        ? `${project.carpetAreaLabel} (Carpet Area)`
        : project.areaSummary
          ? `${project.areaSummary}${project.areaBasisLabel ? ` (${project.areaBasisLabel})` : ''}`
          : null;

  return (
    <Page size={page.format} orientation={page.orientation} style={styles.profilePage}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Property Portfolio"
        subtitle={[portfolioCode, versionLabel].filter(Boolean).join(' · ')}
        variant="desktop"
        compact
      />

      <View id={project.profileAnchorId}>
        <ProfileIdentityHeader
          eyebrow="PROJECT PROFILE"
          title={project.title}
          byline={bylineParts.length > 0 ? bylineParts.join(' · ') : null}
          badges={badges}
          variant="desktop"
        />
      </View>

      <ProfilePhotoCluster
        heroImage={project.heroImage}
        galleryImages={project.galleryImages}
        primaryImages={project.primaryImages}
        thumbnailImages={project.thumbnailImages}
        morePhotosCount={project.morePhotosCount}
        heroHeight={primaryHeight}
        thumbHeight={thumbHeight}
        variant="desktop"
        fallbackTitle="Project Photography"
        fallbackNote="Project images available on request via your Great Homes advisor."
      />

      {/* Available Configurations + Clickable Action Cards Row */}
      <View style={styles.configActionRow} wrap={false}>
        <View
          style={
            hasActionColumn ? styles.configPanelWithActions : styles.configPanelFull
          }
        >
          <View>
            <View style={styles.configHeaderRow}>
              <PortfolioPdfIcon
                name="layers"
                size={15}
                color={colors.brandAccent}
                strokeWidth={1.65}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.configHeaderTitle}>Available Configurations</Text>
                <Text style={styles.configHeaderSub}>
                  {displayedGroups.length > 0
                    ? 'Carpet area and indicative price ranges by typology'
                    : 'Configuration & indicative pricing overview'}
                </Text>
              </View>
            </View>

            {displayedGroups.length > 0 ? (
              <View style={styles.typologyGrid}>
                {displayedGroups.map((group, idx) =>
                  renderTypologyCard(group, cardLayoutMode, idx)
                )}
              </View>
            ) : (
              /* Graceful customer-facing fallback for legacy snapshots without projectConfigurations */
              <View style={styles.typologyGrid}>
                <View style={styles.typologyCardTwo}>
                  <Text style={styles.typologyMetricLabel}>Project Pricing</Text>
                  <Text
                    style={
                      project.sourcePriceOnRequest
                        ? styles.typologyPriceMuted
                        : styles.typologyPrice
                    }
                  >
                    {project.sourcePriceLabel}
                  </Text>
                  {project.sourcePriceBasisLabel ? (
                    <Text style={styles.typologyMetricLabel}>
                      Basis: {project.sourcePriceBasisLabel}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.typologyCardTwo}>
                  <Text style={styles.typologyMetricLabel}>
                    {project.selectedConfiguration ? 'Selected Configuration' : 'Configuration & Area'}
                  </Text>
                  <Text style={styles.typologyMetricVal}>{fallbackConfigTitle}</Text>
                  {project.selectedConfiguration ? (
                    <Text style={styles.typologyPrice}>
                      {project.selectedConfiguration.priceLabel}
                    </Text>
                  ) : null}
                  {fallbackAreaText ? (
                    <Text style={styles.typologyMetricLabel}>{fallbackAreaText}</Text>
                  ) : null}
                </View>
              </View>
            )}
          </View>

          <View style={styles.configDisclaimerRow}>
            <PortfolioPdfIcon
              name="info"
              size={9.5}
              color={colors.inkMuted}
              strokeWidth={1.5}
            />
            <Text style={styles.configDisclaimerText}>
              All prices are indicative and may vary based on floor, tower and configuration.
            </Text>
          </View>
        </View>

        {hasActionColumn ? (
          <View style={useCompactActionCard ? styles.actionsColCompact : styles.actionsCol}>
            {hasBrochureAction && project.brochureDownloadUrl ? (
              <Link
                src={project.brochureDownloadUrl}
                style={useCompactActionCard ? styles.actionLinkCompact : styles.actionLink}
              >
                <View
                  style={
                    useCompactActionCard
                      ? styles.actionCardBrochureCompact
                      : styles.actionCardBrochure
                  }
                >
                  <View style={styles.actionLeftGroup}>
                    <View style={styles.actionIconBoxCoral}>
                      <PortfolioPdfIcon
                        name="downloadDoc"
                        size={15.5}
                        color={colors.brandAccent}
                        strokeWidth={1.65}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.actionTitle}>Download Brochure</Text>
                      <Text style={styles.actionSub}>Official project PDF</Text>
                    </View>
                  </View>
                  <PortfolioPdfIcon
                    name="chevronRight"
                    size={13}
                    color={colors.inkMuted}
                    strokeWidth={1.7}
                  />
                </View>
              </Link>
            ) : null}

            {hasFloorPlanAction && floorPlanLinkSrc ? (
              <Link
                src={floorPlanLinkSrc}
                style={useCompactActionCard ? styles.actionLinkCompact : styles.actionLink}
              >
                <View
                  style={
                    useCompactActionCard
                      ? styles.actionCardFloorPlanCompact
                      : styles.actionCardFloorPlan
                  }
                >
                  <View style={styles.actionLeftGroup}>
                    <View style={styles.actionIconBoxGreen}>
                      <PortfolioPdfIcon
                        name="floorPlan"
                        size={15.5}
                        color={colors.verifiedGreen}
                        strokeWidth={1.65}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.actionTitle}>View Floor Plans</Text>
                      <Text style={styles.actionSub}>{floorPlanSubtitle}</Text>
                    </View>
                  </View>
                  <PortfolioPdfIcon
                    name="chevronRight"
                    size={13}
                    color={colors.inkMuted}
                    strokeWidth={1.7}
                  />
                </View>
              </Link>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Separate Advisor POR / Indicative Estimate Attribution */}
      {project.indicativeOverride ? (
        <View style={{ marginTop: 7 }}>
          <IndicativeOverrideBanner
            override={project.indicativeOverride}
            variant="desktop"
            compact
          />
        </View>
      ) : null}

      {/* Mid Two-Column Section: Project Overview (Left) + Key Project Facts (Right) */}
      {overviewParagraph || project.keyFacts.length > 0 ? (
        <View style={styles.midTwoCol} wrap={false}>
          {overviewParagraph ? (
            <View
              style={
                project.keyFacts.length > 0 ? styles.midLeftCol : styles.midFullCol
              }
            >
              <View style={styles.sectionHeadingRow}>
                <PortfolioPdfIcon
                  name="building"
                  size={13}
                  color={colors.brandAccent}
                  strokeWidth={1.6}
                />
                <Text style={styles.sectionHeading}>Project Overview</Text>
              </View>
              <Text style={styles.overviewBody}>{overviewParagraph}</Text>
            </View>
          ) : null}

          {project.keyFacts.length > 0 ? (
            <View
              style={overviewParagraph ? styles.midRightCol : styles.midFullCol}
            >
              <View style={styles.sectionHeadingRow}>
                <PortfolioPdfIcon
                  name="star"
                  size={13}
                  color={colors.brandAccent}
                  strokeWidth={1.6}
                />
                <Text style={styles.sectionHeading}>Key Project Facts</Text>
              </View>
              <View style={hasExpandedFacts ? styles.factsGridCompact : styles.factsGrid}>
                {project.keyFacts.slice(0, 10).map((fact, idx) => (
                  <View key={`dpf-${idx}`} style={styles.factCellHalf}>
                    <View style={styles.factIconBox}>
                      <PortfolioPdfIcon
                        name={resolveSpecIconName(fact.label)}
                        size={13.5}
                        color={colors.inkPrimary}
                        strokeWidth={1.45}
                      />
                    </View>
                    <View style={styles.factTextCol}>
                      <Text style={styles.factLabel}>{fact.label}</Text>
                      <Text
                        style={
                          fact.value.length > 18
                            ? styles.factValueCompact
                            : styles.factValue
                        }
                      >
                        {fact.value}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* RERA Verified Full-Width Banner Strip */}
      {hasReraStrip ? (
        <View style={styles.reraStrip} wrap={false}>
          <PortfolioPdfIcon
            name="shield"
            size={13.5}
            color={colors.verifiedGreen}
            strokeWidth={1.7}
          />
          <Text style={styles.reraLead}>RERA Verified</Text>
          {reraStripParts.length > 0 ? (
            <>
              <View style={styles.reraDivider} />
              <Text style={styles.reraDetails}>{reraStripParts.join('  ·  ')}</Text>
            </>
          ) : null}
        </View>
      ) : null}

      {/* Warm Amenities & Highlights Strip */}
      {hasAmenitiesOrHighlights ? (
        <View style={styles.amenitiesBand} wrap={false}>
          <View style={styles.bandHeaderRow}>
            <Text style={styles.bandHeading}>
              {project.flatAmenities.length > 0
                ? 'Lifestyle Amenities & Features'
                : 'Key Project Highlights'}
            </Text>
            {project.locationLine ? (
              <Text style={styles.bandLocationTag}>{project.locationLine}</Text>
            ) : null}
          </View>
          {project.flatAmenities.length > 0 ? (
            <AmenityIconStrip
              amenities={project.flatAmenities}
              maxTiles={5}
              variant="desktop"
            />
          ) : (
            <View style={styles.highlightsRow}>
              {project.highlights.slice(0, 4).map((hl, idx) => (
                <View key={`dhl-${idx}`} style={styles.highlightPill}>
                  <View style={styles.highlightDot} />
                  <Text style={styles.highlightText}>{hl}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {/* Advisor Recommendation (shown once, only if present) */}
      {combinedAdvisorNote ? (
        <View style={styles.recommendationWrap}>
          <AdvisorRecommendationBox
            note={combinedAdvisorNote}
            variant="desktop"
            compact
          />
        </View>
      ) : null}

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="desktop"
      />
    </Page>
  );
}
