import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialClosingViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { desktopPdfStyles } from '@/src/domain/portfolios/pdf/templates/desktop/desktopStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 13,
    paddingHorizontal: 15,
    marginTop: 14,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 9,
  },
  panelTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 11.5,
    color: colors.inkPrimary,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 7,
  },
  checkBody: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 9,
    color: colors.inkSecondary,
    lineHeight: 1.44,
  },
  boldLead: {
    fontFamily: fonts.display,
    fontWeight: 700,
    color: colors.inkPrimary,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 7,
  },
  priorityCircle: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: colors.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorityNum: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.5,
    color: colors.paperWhite,
  },
  priorityText: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 9.2,
    color: colors.inkPrimary,
    lineHeight: 1.35,
  },
  priorityMeta: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8,
    color: colors.inkMuted,
  },
  considerationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginBottom: 6,
  },
  considerationBullet: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9,
    color: colors.brandAccent,
    marginTop: 0.5,
  },
  considerationText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.8,
    color: colors.inkSecondary,
    lineHeight: 1.42,
  },
});

export interface DesktopRecommendationsPageProps {
  readonly closing: EditorialClosingViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function DesktopRecommendationsPage({
  closing,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopRecommendationsPageProps): React.ReactElement {
  const recommendationBullets = [
    ...closing.priorityItems,
    ...closing.additionalAdvisorNotes,
  ].filter((item) => Boolean(item.advisorNote || item.tierLabel));

  const shortCategory = (label: string): string => {
    const lower = label.toLowerCase();
    if (lower.includes('project')) return 'Project';
    if (lower.includes('resale')) return 'Resale';
    if (lower.includes('rental')) return 'Rental';
    return label;
  };

  return (
    <Page size={page.format} orientation={page.orientation} style={desktopPdfStyles.page}>
      <PortfolioPageHeader brandLogo={brandLogo} sectionLabel="Recommendations" variant="desktop" />

      <Text style={desktopPdfStyles.pageTitle}>Executive Recommendations</Text>
      <Text style={desktopPdfStyles.pageSubtitle}>
        Our curated summary and guidance based on your preferences.
      </Text>

      {recommendationBullets.length > 0 ? (
        <View style={styles.panel} wrap={false}>
          <View style={styles.panelHeader}>
            <PortfolioPdfIcon name="checkCircle" size={18} color={colors.brandAccent} />
            <Text style={styles.panelTitle}>Advisor&apos;s Recommendations</Text>
          </View>
          {recommendationBullets.map((item) => (
            <View key={`rec-${item.sequenceNumber}`} style={styles.checkRow}>
              <View style={{ marginTop: 1.5 }}>
                <PortfolioPdfIcon name="check" size={12} color={colors.brandAccent} strokeWidth={2.2} />
              </View>
              <Text style={styles.checkBody}>
                <Text style={styles.boldLead}>{item.title}</Text>
                {item.advisorNote ? ` — ${item.advisorNote}` : ''}
                {!item.advisorNote && item.tierLabel ? ` — Highlighted as ${item.tierLabel}.` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {closing.priorityItems.length > 0 ? (
        <View style={styles.panel} wrap={false}>
          <View style={styles.panelHeader}>
            <PortfolioPdfIcon name="star" size={18} color={colors.brandAccent} />
            <Text style={styles.panelTitle}>Priority Options</Text>
          </View>
          {closing.priorityItems.map((item, idx) => (
            <View key={`prio-${item.sequenceNumber}`} style={styles.priorityRow}>
              <View style={styles.priorityCircle}>
                <Text style={styles.priorityNum}>{idx + 1}</Text>
              </View>
              <Text style={styles.priorityText}>
                {item.title} ({shortCategory(item.categoryLabel)})
                {item.tierLabel ? (
                  <Text style={styles.priorityMeta}> · {item.tierLabel}</Text>
                ) : null}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {closing.considerations.length > 0 ? (
        <View style={styles.panel} wrap={false}>
          <View style={styles.panelHeader}>
            <PortfolioPdfIcon name="bulb" size={18} color={colors.brandAccent} />
            <Text style={styles.panelTitle}>Important Considerations</Text>
          </View>
          {closing.considerations.map((note, idx) => (
            <View key={`cons-${idx}`} style={styles.considerationRow}>
              <Text style={styles.considerationBullet}>+</Text>
              <Text style={styles.considerationText}>{note}</Text>
            </View>
          ))}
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
