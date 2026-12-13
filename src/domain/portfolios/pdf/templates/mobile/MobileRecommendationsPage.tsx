import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialClosingViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  MOBILE_PAGE_SIZE,
  mobilePdfStyles,
} from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 11,
    paddingHorizontal: 11,
    marginTop: 12,
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 9,
  },
  recRowLast: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  recText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.4,
    color: colors.inkSecondary,
    lineHeight: 1.4,
  },
  recBold: {
    fontFamily: fonts.display,
    fontWeight: 700,
    color: colors.inkPrimary,
  },
  priorityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 8,
  },
  priorityTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.inkPrimary,
  },
  priorityItem: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8.5,
    color: colors.inkPrimary,
    marginBottom: 6,
    lineHeight: 1.35,
    paddingLeft: 4,
  },
  priorityMeta: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.5,
    color: colors.inkMuted,
  },
});

export interface MobileRecommendationsPageProps {
  readonly closing: EditorialClosingViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function MobileRecommendationsPage({
  closing,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileRecommendationsPageProps): React.ReactElement {
  const recommendationItems = [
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
    <Page size={MOBILE_PAGE_SIZE} style={mobilePdfStyles.page}>
      <PortfolioPageHeader brandLogo={brandLogo} sectionLabel="Recommendations" variant="mobile" />

      <Text style={mobilePdfStyles.pageTitle}>Executive Recommendations</Text>
      <Text style={mobilePdfStyles.pageSubtitle}>
        Our curated summary and guidance based on your requirements.
      </Text>

      {recommendationItems.length > 0 ? (
        <View style={styles.card}>
          {recommendationItems.map((item, idx) => {
            const isLast = idx === recommendationItems.length - 1;
            return (
              <View
                key={`mrec-${item.sequenceNumber}`}
                style={isLast ? styles.recRowLast : styles.recRow}
                wrap={false}
              >
                <View style={{ marginTop: 1 }}>
                  <PortfolioPdfIcon
                    name="checkCircle"
                    size={15}
                    color={colors.brandAccent}
                    strokeWidth={1.7}
                  />
                </View>
                <Text style={styles.recText}>
                  <Text style={styles.recBold}>{item.title}</Text>
                  {item.advisorNote ? ` — ${item.advisorNote}` : ''}
                  {!item.advisorNote && item.tierLabel ? ` — Highlighted as ${item.tierLabel}.` : ''}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {closing.priorityItems.length > 0 ? (
        <View style={styles.card} wrap={false}>
          <View style={styles.priorityHeader}>
            <PortfolioPdfIcon name="star" size={16} color={colors.brandAccent} />
            <Text style={styles.priorityTitle}>Priority Options</Text>
          </View>
          {closing.priorityItems.map((item, idx) => (
            <Text key={`mprio-${item.sequenceNumber}`} style={styles.priorityItem}>
              {idx + 1}. {item.title} ({shortCategory(item.categoryLabel)})
              {item.tierLabel ? (
                <Text style={styles.priorityMeta}> · {item.tierLabel}</Text>
              ) : null}
            </Text>
          ))}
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
