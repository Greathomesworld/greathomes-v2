import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialRequirementsViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { desktopPdfStyles } from '@/src/domain/portfolios/pdf/templates/desktop/desktopStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  CitySkylineVector,
  PortfolioPdfIcon,
  type PortfolioPdfIconName,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  cardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },
  reqCard: {
    width: '48.8%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  reqLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8,
    color: colors.inkMuted,
  },
  reqValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.inkPrimary,
    marginTop: 2,
    lineHeight: 1.3,
  },
  reqSubNote: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.2,
    color: colors.inkMuted,
    marginTop: 2,
  },
  sectionBlock: {
    marginTop: 18,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  sectionHeadingText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.inkPrimary,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 16,
  },
  summaryTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10,
    color: colors.inkPrimary,
    marginBottom: 4,
  },
  coverageSection: {
    marginTop: 20,
  },
  coverageRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  coverageCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 10,
  },
  coverageTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.5,
    color: colors.inkPrimary,
    marginTop: 7,
    textAlign: 'center',
  },
  coverageCount: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.5,
    color: colors.inkSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  skylineWrap: {
    position: 'absolute',
    right: 36,
    bottom: 40,
    opacity: 0.75,
  },
});

interface ReqCardItem {
  readonly icon: PortfolioPdfIconName;
  readonly label: string;
  readonly value: string;
  readonly subNote?: string | null;
}

export interface DesktopRequirementsPageProps {
  readonly requirements: EditorialRequirementsViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function DesktopRequirementsPage({
  requirements,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopRequirementsPageProps): React.ReactElement {
  const cards: ReqCardItem[] = [
    {
      icon: 'home',
      label: 'Transaction Intent',
      value: requirements.intentLabel,
    },
  ];

  if (requirements.budgetValueLabel) {
    cards.push({
      icon: requirements.intentKey === 'RENT' ? 'key' : 'coins',
      label: requirements.budgetBlockLabel,
      value: requirements.budgetValueLabel,
      subNote: requirements.budgetScopeNote,
    });
  }

  if (requirements.preferredBedroomsLabel) {
    cards.push({
      icon: 'building',
      label: 'Preferred Config.',
      value: requirements.preferredBedroomsLabel,
    });
  }

  if (requirements.preferredPropertyTypes.length > 0) {
    cards.push({
      icon: 'layers',
      label: 'Preferred Property Types',
      value: requirements.preferredPropertyTypes.join(', '),
    });
  } else if (requirements.cityLabel) {
    cards.push({
      icon: 'pin',
      label: 'Target City',
      value: requirements.cityLabel,
    });
  }

  const coverageIconFor = (label: string): PortfolioPdfIconName => {
    const lower = label.toLowerCase();
    if (lower.includes('project')) return 'building';
    if (lower.includes('rental')) return 'key';
    return 'home';
  };

  return (
    <Page size={page.format} orientation={page.orientation} style={desktopPdfStyles.page}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Client Requirements"
        variant="desktop"
      />

      <Text style={desktopPdfStyles.pageTitle}>Your Requirements</Text>
      <Text style={desktopPdfStyles.pageSubtitle}>
        {requirements.clientDisplayName
          ? `Curated around ${requirements.clientDisplayName}'s home search preferences.`
          : 'Your property preferences guiding this curated shortlist.'}
      </Text>

      <View style={styles.cardGrid}>
        {cards.map((card, idx) => (
          <View key={`${card.label}-${idx}`} style={styles.reqCard} wrap={false}>
            <PortfolioPdfIcon name={card.icon} size={20} color={colors.brandAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.reqLabel}>{card.label}</Text>
              <Text style={styles.reqValue}>{card.value}</Text>
              {card.subNote ? <Text style={styles.reqSubNote}>{card.subNote}</Text> : null}
            </View>
          </View>
        ))}
      </View>

      {requirements.preferredLocations.length > 0 ? (
        <View style={styles.sectionBlock} wrap={false}>
          <View style={styles.sectionHeadingRow}>
            <PortfolioPdfIcon name="pin" size={16} color={colors.brandAccent} />
            <Text style={styles.sectionHeadingText}>Preferred Localities</Text>
          </View>
          <View style={desktopPdfStyles.chipWrap}>
            {requirements.preferredLocations.map((loc, idx) => (
              <Text key={`${loc}-${idx}`} style={desktopPdfStyles.chip}>
                {loc}
              </Text>
            ))}
          </View>
        </View>
      ) : null}

      {requirements.requirementSummary ? (
        <View style={styles.summaryCard} wrap={false}>
          <PortfolioPdfIcon name="document" size={18} color={colors.brandAccent} />
          <View style={{ flex: 1 }}>
            <Text style={styles.summaryTitle}>Requirement Summary</Text>
            <Text style={desktopPdfStyles.bodyText}>{requirements.requirementSummary}</Text>
          </View>
        </View>
      ) : null}

      {requirements.categoryBreakdown.length > 0 ? (
        <View style={styles.coverageSection} wrap={false}>
          <Text style={desktopPdfStyles.sectionHeading}>Portfolio Coverage</Text>
          <View style={styles.coverageRow}>
            {requirements.categoryBreakdown.map((item, idx) => (
              <View key={`${item.label}-${idx}`} style={styles.coverageCard}>
                <PortfolioPdfIcon
                  name={coverageIconFor(item.label)}
                  size={22}
                  color={colors.brandAccent}
                />
                <Text style={styles.coverageTitle}>{item.label}</Text>
                <Text style={styles.coverageCount}>{item.value}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.skylineWrap}>
        <CitySkylineVector width={190} height={46} />
      </View>

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="desktop"
      />
    </Page>
  );
}
