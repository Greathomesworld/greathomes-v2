import React from 'react';
import { Image as PdfImage, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { EditorialCoverViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  MOBILE_PAGE_SIZE,
  mobilePdfStyles,
} from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
import { PortfolioPhotoFrame } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  CoverAccentArc,
  PortfolioPdfIcon,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  logo: {
    width: 102,
    height: 13.8,
    objectFit: 'contain',
  },
  brandFallback: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 13,
    color: colors.inkPrimary,
  },
  editionCol: {
    alignItems: 'flex-end',
  },
  codeText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.6,
    color: colors.inkPrimary,
  },
  versionText: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.2,
    color: colors.inkMuted,
    marginTop: 1.5,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 7,
  },
  eyebrow: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8,
    color: colors.brandAccent,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  eyebrowRule: {
    width: 18,
    height: 1.1,
    backgroundColor: colors.brandAccent,
  },
  coverTitle: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 25,
    color: colors.inkPrimary,
    lineHeight: 1.12,
    maxWidth: 255,
  },
  coverSubtitle: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.8,
    color: colors.inkSecondary,
    lineHeight: 1.44,
    marginTop: 8,
    maxWidth: 265,
  },
  accentArcWrap: {
    position: 'absolute',
    right: 0,
    top: 62,
  },
  heroContainer: {
    marginTop: 14,
    marginBottom: 12,
  },
  metaFooter: {
    marginTop: 'auto',
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 10,
    paddingHorizontal: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
  },
  metaLeftCol: {
    flex: 1.25,
    gap: 8,
  },
  metaRowItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6.5,
  },
  metaLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.8,
    color: colors.inkMuted,
  },
  metaValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.inkPrimary,
    marginTop: 1,
    lineHeight: 1.25,
  },
  metaSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.8,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5.5,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 5.5,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
});

export interface MobileCoverPageProps {
  readonly cover: EditorialCoverViewModel;
}

export function MobileCoverPage({ cover }: MobileCoverPageProps): React.ReactElement {
  const introCopy = cover.introNote || cover.portfolioSubtitle || cover.defaultIntroCopy;

  return (
    <Page size={MOBILE_PAGE_SIZE} style={mobilePdfStyles.coverPage}>
      <View style={styles.accentArcWrap}>
        <CoverAccentArc width={115} height={135} />
      </View>

      <View style={styles.topBar}>
        {cover.brandLogo ? (
          <PdfImage
            src={{ data: cover.brandLogo.buffer, format: cover.brandLogo.format }}
            style={styles.logo}
          />
        ) : (
          <Text style={styles.brandFallback}>GreatHomes</Text>
        )}
        <View style={styles.editionCol}>
          {cover.portfolioCode ? <Text style={styles.codeText}>{cover.portfolioCode}</Text> : null}
          <Text style={styles.versionText}>{cover.versionLabel}</Text>
        </View>
      </View>

      <View style={styles.eyebrowRow}>
        <Text style={styles.eyebrow}>{cover.documentTitle}</Text>
        <View style={styles.eyebrowRule} />
      </View>

      <Text style={styles.coverTitle}>{cover.portfolioTitle}</Text>
      <Text style={styles.coverSubtitle}>{introCopy}</Text>

      <View style={styles.heroContainer}>
        <PortfolioPhotoFrame
          image={cover.heroImage}
          height={230}
          borderRadius={8}
          fallbackTitle="Great Homes Curated Shortlist"
          fallbackNote={`${cover.propertyCount} ${cover.propertyCount === 1 ? 'Property' : 'Properties'} · ${cover.categorySummaryLabel}`}
        />
      </View>

      <View style={styles.metaFooter} wrap={false}>
        <View style={styles.metaLeftCol}>
          <View style={styles.metaRowItem}>
            <PortfolioPdfIcon name="user" size={12.5} color={colors.brandAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.metaLabel}>Prepared for</Text>
              <Text style={styles.metaValue}>
                {cover.preparedForName ?? cover.preparedForFallback}
              </Text>
            </View>
          </View>

          <View style={styles.metaRowItem}>
            <PortfolioPdfIcon name="user" size={12.5} color={colors.brandAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.metaLabel}>Prepared by</Text>
              <Text style={styles.metaValue}>
                {cover.advisorName ?? cover.advisorAttributionFallback}
              </Text>
              {cover.advisorRoleLabel ? (
                <Text style={styles.metaSub}>{cover.advisorRoleLabel}</Text>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.datePill}>
          <PortfolioPdfIcon name="calendar" size={12.5} color={colors.brandAccent} />
          <View>
            <Text style={styles.metaLabel}>Prepared on</Text>
            <Text style={styles.metaValue}>{cover.preparedDateLabel}</Text>
          </View>
        </View>
      </View>
    </Page>
  );
}
