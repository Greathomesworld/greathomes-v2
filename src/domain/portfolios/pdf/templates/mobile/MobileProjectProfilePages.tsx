import React from 'react';
import { Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  ProjectTypologyGroupSummary,
  TypologyAvailabilityTone,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import type { EditorialProjectProfileViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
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
    paddingTop: 11,
    paddingRight: mobilePage.margin.right,
    paddingBottom: 19,
    paddingLeft: mobilePage.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  configBox: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6.5,
    paddingVertical: 6,
    paddingHorizontal: 7.5,
    marginTop: 5.5,
  },
  configHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    marginBottom: 4.5,
  },
  configHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
  },
  configHeaderTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.inkPrimary,
  },
  configHeaderHint: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.9,
    color: colors.inkMuted,
  },
  typologyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4.5,
  },
  typologyCardFull: {
    width: '100%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 5,
    paddingHorizontal: 7,
  },
  typologyCardTwo: {
    width: '49%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 4.8,
    paddingHorizontal: 6.5,
  },
  typologyCardThree: {
    width: '32%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 4.5,
    paddingHorizontal: 5.5,
  },
  typologyCardSelected: {
    borderColor: colors.brandAccent,
    borderWidth: 0.85,
  },
  typologyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 3,
    marginBottom: 2.5,
  },
  typologyTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.4,
    color: colors.inkPrimary,
  },
  typologyTitleCompact: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.5,
    color: colors.inkPrimary,
  },
  availPill: {
    paddingVertical: 1.2,
    paddingHorizontal: 4,
    borderRadius: 5.5,
  },
  availPillText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 5.3,
  },
  typologyArea: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7,
    color: colors.inkPrimary,
    lineHeight: 1.18,
  },
  typologyAreaCompact: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 6.4,
    color: colors.inkPrimary,
    lineHeight: 1.16,
  },
  typologySubLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.5,
    color: colors.inkMuted,
    marginTop: 0.5,
  },
  typologyDivider: {
    borderTopWidth: 0.5,
    borderTopColor: colors.borderWarm,
    marginVertical: 3,
  },
  typologyPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.9,
    color: colors.brandAccent,
    lineHeight: 1.15,
  },
  typologyPriceCompact: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.brandAccent,
    lineHeight: 1.15,
  },
  typologyPriceMuted: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.inkSecondary,
    lineHeight: 1.15,
  },
  configDisclaimer: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.6,
    color: colors.inkMuted,
    marginTop: 4,
    lineHeight: 1.22,
  },

  /* Side-by-Side Phone-Friendly Action Cards */
  actionsRow: {
    flexDirection: 'row',
    gap: 5.5,
    marginTop: 5,
  },
  actionLink: {
    flex: 1,
    textDecoration: 'none',
  },
  actionCardBrochure: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.7,
    borderColor: '#F3D1C6',
    borderRadius: 6,
    paddingVertical: 5.5,
    paddingHorizontal: 7,
  },
  actionCardFloorPlan: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.7,
    borderColor: '#CBEBD9',
    borderRadius: 6,
    paddingVertical: 5.5,
    paddingHorizontal: 7,
  },
  actionLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5.5,
  },
  actionIconCoral: {
    width: 20,
    height: 20,
    borderRadius: 4.5,
    backgroundColor: colors.brandAccentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionIconGreen: {
    width: 20,
    height: 20,
    borderRadius: 4.5,
    backgroundColor: colors.verifiedGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.4,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  actionSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.8,
    color: colors.inkMuted,
    marginTop: 0.5,
  },

  /* Content Sections */
  sectionWrap: {
    marginTop: 4.5,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  sectionHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8,
    color: colors.inkPrimary,
  },
  overviewBody: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.7,
    color: colors.inkSecondary,
    lineHeight: 1.25,
  },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
    columnGap: 7,
  },
  factsGridCompact: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 2.8,
    columnGap: 7,
  },
  factCellHalf: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4.5,
  },
  factIconBox: {
    marginTop: 0.8,
    flexShrink: 0,
  },
  factTextCol: {
    flex: 1,
  },
  factLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.9,
    color: colors.inkMuted,
    lineHeight: 1.15,
  },
  factValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.inkPrimary,
    marginTop: 0.4,
    lineHeight: 1.18,
  },

  /* Compact RERA Verified Banner */
  reraStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.verifiedGreenSoft,
    borderWidth: 0.6,
    borderColor: '#C6EBD7',
    borderRadius: 5,
    paddingVertical: 4,
    paddingHorizontal: 7,
    marginTop: 5,
  },
  reraLead: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7,
    color: colors.verifiedGreen,
  },
  reraDetails: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.3,
    color: colors.inkSecondary,
  },

  /* Warm Amenities / Highlights Strip */
  amenitiesBox: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 4.5,
    paddingHorizontal: 6.5,
    marginTop: 5,
  },
  highlightsLine: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkSecondary,
    lineHeight: 1.28,
  },
});

function trimCleanSentence(text: string | null, maxLen: number): string | null {
  if (!text) return null;
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPeriod >= Math.floor(maxLen * 0.5)) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > 30 ? slice.slice(0, lastSpace).trimEnd() : slice.trimEnd();
  return trimmed.replace(/[,;:\-]+$/, '') + '.';
}

function renderMobileTypologyCard(
  group: ProjectTypologyGroupSummary,
  cardMode: 'full' | 'two' | 'three',
  idx: number
): React.ReactElement {
  const isCompact = cardMode === 'three';
  const availColors = AVAILABILITY_PILL_COLORS[group.availabilityTone];

  return (
    <View
      key={`mtyp-${group.groupKey}-${idx}`}
      style={[
        cardMode === 'full'
          ? styles.typologyCardFull
          : cardMode === 'three'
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

      <Text style={isCompact ? styles.typologyAreaCompact : styles.typologyArea}>
        {group.carpetAreaRangeLabel}
      </Text>
      <Text style={styles.typologySubLabel}>Carpet Area</Text>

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
      <Text style={styles.typologySubLabel}>
        {group.priceSubnote ?? 'Price Range'}
      </Text>
    </View>
  );
}

export interface MobileProjectProfilePagesProps {
  readonly project: EditorialProjectProfileViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Mobile 9:16 Portrait One-Page Project Profile (360 x 640 pt) — full parity with
 * Concept 2 Desktop A4 while independently optimised for phone viewing.
 */
export function MobileProjectProfilePages({
  project,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileProjectProfilePagesProps): React.ReactElement {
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
  const hasActions = hasBrochureAction || hasFloorPlanAction;

  const displayedGroups = project.typologyGroups.slice(0, 6);
  const cardMode: 'full' | 'two' | 'three' =
    displayedGroups.length <= 1
      ? 'full'
      : displayedGroups.length === 2 || displayedGroups.length === 4
        ? 'two'
        : 'three';
  const typologyRows =
    displayedGroups.length === 0
      ? 1
      : cardMode === 'three'
        ? Math.ceil(displayedGroups.length / 3)
        : cardMode === 'two'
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
    .join(' ');
  const hasAdvisorNote = Boolean(combinedAdvisorNote);
  const hasReraStrip = project.reraVerified;
  const hasAmenitiesOrHighlights =
    project.flatAmenities.length > 0 || project.highlights.length > 0;

  const hasExpandedFacts = project.keyFacts.length > 6;

  // Calibrated 9:16 photo heights so every Mobile Project Profile fits strictly on 1 page
  let primaryHeight = hasThumbStrip ? 80 : 106;
  let thumbHeight = 28;
  if (hasActions) {
    primaryHeight -= 8;
  }
  if (typologyRows >= 2) {
    primaryHeight -= 18;
    thumbHeight = 23;
  }
  if (hasExpandedFacts) {
    primaryHeight -= 10;
    thumbHeight = Math.min(thumbHeight, 23);
  }
  if (hasOverride) {
    primaryHeight -= 12;
    thumbHeight = Math.min(thumbHeight, 23);
  }
  if (hasAdvisorNote && hasReraStrip && hasAmenitiesOrHighlights) {
    primaryHeight -= 8;
  }
  primaryHeight = Math.max(primaryHeight, 48);

  // D5: Preserve fuller Project Overview narrative on mobile (clean sentence trim)
  const overviewBudget =
    typologyRows >= 2 || (hasOverride && hasAdvisorNote) ? 400 : 480;
  const overviewText = trimCleanSentence(
    project.overviewText ??
      project.subtitle ??
      (project.highlights.length > 0 ? project.highlights[0] : null),
    overviewBudget
  );

  const reraStripParts = [
    project.reraRegistrationNumber ?? null,
    project.possessionSummary ? `Possession: ${project.possessionSummary}` : null,
  ].filter(Boolean);

  return (
    <Page size={MOBILE_PAGE_SIZE} style={styles.profilePage}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Property Portfolio"
        subtitle={versionLabel}
        variant="mobile"
        compact
      />

      <View id={project.profileAnchorId}>
        <ProfileIdentityHeader
          eyebrow="PROJECT PROFILE"
          title={project.title}
          byline={bylineParts.length > 0 ? bylineParts.join(' · ') : null}
          badges={badges}
          variant="mobile"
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
        variant="mobile"
        fallbackTitle="Project Photography"
        fallbackNote="Visuals available via your Great Homes advisor."
      />

      {/* Available Configurations — BHK Typology Range Cards (or graceful fallback) */}
      <View style={styles.configBox} wrap={false}>
        <View style={styles.configHeaderRow}>
          <View style={styles.configHeaderLeft}>
            <PortfolioPdfIcon
              name="layers"
              size={11.5}
              color={colors.brandAccent}
              strokeWidth={1.65}
            />
            <Text style={styles.configHeaderTitle}>Available Configurations</Text>
          </View>
          {displayedGroups.length > 0 ? (
            <Text style={styles.configHeaderHint}>Carpet area & price range</Text>
          ) : null}
        </View>

        {displayedGroups.length > 0 ? (
          <View style={styles.typologyGrid}>
            {displayedGroups.map((group, idx) =>
              renderMobileTypologyCard(group, cardMode, idx)
            )}
          </View>
        ) : (
          <View style={styles.typologyGrid}>
            <View style={styles.typologyCardTwo}>
              <Text style={styles.typologySubLabel}>Project Pricing</Text>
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
                <Text style={styles.typologySubLabel}>
                  Basis: {project.sourcePriceBasisLabel}
                </Text>
              ) : null}
            </View>

            <View style={styles.typologyCardTwo}>
              <Text style={styles.typologySubLabel}>
                {project.selectedConfiguration ? 'Selected Configuration' : 'Configuration & Area'}
              </Text>
              <Text style={styles.typologyArea}>
                {project.selectedConfiguration?.name ??
                  project.configurationSummary ??
                  project.propertyTypeLabel}
              </Text>
              {project.selectedConfiguration ? (
                <Text style={styles.typologyPrice}>
                  {project.selectedConfiguration.priceLabel}
                </Text>
              ) : project.areaSummary ? (
                <Text style={styles.typologySubLabel}>{project.areaSummary}</Text>
              ) : null}
            </View>
          </View>
        )}

        <Text style={styles.configDisclaimer}>
          Prices are indicative and may vary by floor, tower and configuration.
        </Text>
      </View>

      {/* Clickable Action Cards Row: Download Brochure & View Floor Plans */}
      {hasActions ? (
        <View style={styles.actionsRow} wrap={false}>
          {hasBrochureAction && project.brochureDownloadUrl ? (
            <Link src={project.brochureDownloadUrl} style={styles.actionLink}>
              <View style={styles.actionCardBrochure}>
                <View style={styles.actionLeft}>
                  <View style={styles.actionIconCoral}>
                    <PortfolioPdfIcon
                      name="downloadDoc"
                      size={11.5}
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
                  size={10}
                  color={colors.inkMuted}
                  strokeWidth={1.7}
                />
              </View>
            </Link>
          ) : null}

          {hasFloorPlanAction && floorPlanLinkSrc ? (
            <Link src={floorPlanLinkSrc} style={styles.actionLink}>
              <View style={styles.actionCardFloorPlan}>
                <View style={styles.actionLeft}>
                  <View style={styles.actionIconGreen}>
                    <PortfolioPdfIcon
                      name="floorPlan"
                      size={11.5}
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
                  size={10}
                  color={colors.inkMuted}
                  strokeWidth={1.7}
                />
              </View>
            </Link>
          ) : null}
        </View>
      ) : null}

      {/* Separate POR / Indicative Estimate Attribution */}
      {project.indicativeOverride ? (
        <View style={{ marginTop: 4.5 }}>
          <IndicativeOverrideBanner
            override={project.indicativeOverride}
            variant="mobile"
            compact
          />
        </View>
      ) : null}

      {overviewText ? (
        <View style={styles.sectionWrap}>
          <View style={styles.sectionHeadingRow}>
            <PortfolioPdfIcon
              name="building"
              size={10.5}
              color={colors.brandAccent}
              strokeWidth={1.6}
            />
            <Text style={styles.sectionHeading}>Project Overview</Text>
          </View>
          <Text style={styles.overviewBody}>{overviewText}</Text>
        </View>
      ) : null}

      {project.keyFacts.length > 0 ? (
        <View style={styles.sectionWrap} wrap={false}>
          <View style={styles.sectionHeadingRow}>
            <PortfolioPdfIcon
              name="star"
              size={10.5}
              color={colors.brandAccent}
              strokeWidth={1.6}
            />
            <Text style={styles.sectionHeading}>Key Project Facts</Text>
          </View>
          <View style={hasExpandedFacts ? styles.factsGridCompact : styles.factsGrid}>
            {project.keyFacts.slice(0, 10).map((fact, idx) => (
              <View key={`mpf-${idx}`} style={styles.factCellHalf}>
                <View style={styles.factIconBox}>
                  <PortfolioPdfIcon
                    name={resolveSpecIconName(fact.label)}
                    size={11}
                    color={colors.inkPrimary}
                    strokeWidth={1.45}
                  />
                </View>
                <View style={styles.factTextCol}>
                  <Text style={styles.factLabel}>{fact.label}</Text>
                  <Text style={styles.factValue}>{fact.value}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {hasReraStrip ? (
        <View style={styles.reraStrip} wrap={false}>
          <PortfolioPdfIcon
            name="shield"
            size={11}
            color={colors.verifiedGreen}
            strokeWidth={1.7}
          />
          <Text style={styles.reraLead}>RERA Verified</Text>
          {reraStripParts.length > 0 ? (
            <Text style={styles.reraDetails}>· {reraStripParts.join(' · ')}</Text>
          ) : null}
        </View>
      ) : null}

      {hasAmenitiesOrHighlights ? (
        <View style={styles.amenitiesBox} wrap={false}>
          {project.flatAmenities.length > 0 ? (
            <AmenityIconStrip
              amenities={project.flatAmenities}
              maxTiles={5}
              variant="mobile"
            />
          ) : (
            <Text style={styles.highlightsLine}>
              {project.highlights.slice(0, 3).join(' · ')}
            </Text>
          )}
        </View>
      ) : null}

      {combinedAdvisorNote ? (
        <View style={styles.sectionWrap}>
          <AdvisorRecommendationBox
            note={combinedAdvisorNote}
            variant="mobile"
            compact
          />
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
