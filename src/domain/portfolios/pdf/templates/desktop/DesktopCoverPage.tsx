import React from 'react';
import { Image as PdfImage, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { EditorialCoverViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { desktopPdfStyles } from '@/src/domain/portfolios/pdf/templates/desktop/desktopStyles';
import { PortfolioPhotoFrame } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  CoverAccentArc,
  PortfolioPdfIcon,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 24,
  },
  logo: {
    width: 126,
    height: 17,
    objectFit: 'contain',
  },
  brandFallback: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 15,
    color: colors.inkPrimary,
  },
  editionCol: {
    alignItems: 'flex-end',
  },
  codeText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.5,
    color: colors.inkPrimary,
  },
  versionText: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8,
    color: colors.inkMuted,
    marginTop: 2,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  eyebrow: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9,
    color: colors.brandAccent,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  eyebrowRule: {
    width: 24,
    height: 1.2,
    backgroundColor: colors.brandAccent,
  },
  coverTitle: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 33,
    color: colors.inkPrimary,
    lineHeight: 1.12,
    maxWidth: 420,
  },
  coverSubtitle: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 10.2,
    color: colors.inkSecondary,
    lineHeight: 1.5,
    marginTop: 12,
    maxWidth: 410,
  },
  accentArcWrap: {
    position: 'absolute',
    right: 0,
    top: 98,
  },
  heroContainer: {
    marginTop: 24,
    marginBottom: 22,
  },
  heroCaption: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.8,
    color: colors.inkMuted,
    marginTop: 6,
  },
  footerDivider: {
    borderTopWidth: 0.9,
    borderTopColor: colors.cardBlushBorder,
    paddingTop: 14,
    marginTop: 'auto',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 14,
  },
  metaCol: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  metaLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.5,
    color: colors.inkMuted,
    marginBottom: 2,
  },
  metaValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.2,
    color: colors.inkPrimary,
    lineHeight: 1.3,
  },
  metaSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.5,
    color: colors.inkSecondary,
    marginTop: 1.5,
  },
});

export interface DesktopCoverPageProps {
  readonly cover: EditorialCoverViewModel;
}

export function DesktopCoverPage({ cover }: DesktopCoverPageProps): React.ReactElement {
  const introCopy = cover.introNote || cover.portfolioSubtitle || cover.defaultIntroCopy;

  return (
    <Page size={page.format} orientation={page.orientation} style={desktopPdfStyles.coverPage}>
      <View style={styles.accentArcWrap}>
        <CoverAccentArc width={165} height={190} />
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
          height={355}
          borderRadius={9}
          fallbackTitle="Great Homes Curated Shortlist"
          fallbackNote={`${cover.propertyCount} ${cover.propertyCount === 1 ? 'Property' : 'Properties'} · ${cover.categorySummaryLabel}`}
        />
        {cover.heroCaption ? <Text style={styles.heroCaption}>{cover.heroCaption}</Text> : null}
      </View>

      <View style={styles.footerDivider}>
        <View style={styles.metaRow}>
          <View style={styles.metaCol}>
            <PortfolioPdfIcon name="user" size={15} color={colors.brandAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.metaLabel}>Prepared for</Text>
              <Text style={styles.metaValue}>
                {cover.preparedForName ?? cover.preparedForFallback}
              </Text>
            </View>
          </View>

          <View style={styles.metaCol}>
            <PortfolioPdfIcon name="user" size={15} color={colors.brandAccent} />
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

          <View style={[styles.metaCol, { flex: 0.85 }]}>
            <PortfolioPdfIcon name="calendar" size={15} color={colors.brandAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.metaLabel}>Prepared on</Text>
              <Text style={styles.metaValue}>{cover.preparedDateLabel}</Text>
            </View>
          </View>
        </View>
      </View>
    </Page>
  );
}
