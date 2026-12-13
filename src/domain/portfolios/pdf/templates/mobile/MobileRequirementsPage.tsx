import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialRequirementsViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  MOBILE_PAGE_SIZE,
  mobilePdfStyles,
} from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  CitySkylineVector,
  PortfolioPdfIcon,
  type PortfolioPdfIconName,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  cardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  reqCard: {
    width: '48.6%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 10,
    paddingHorizontal: 9,
  },
  reqLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.2,
    color: colors.inkMuted,
  },
  reqValue: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.8,
    color: colors.inkPrimary,
    marginTop: 1.5,
    lineHeight: 1.25,
  },
  reqSubNote: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.5,
    color: colors.inkMuted,
    marginTop: 1.5,
  },
  sectionBlock: {
    marginTop: 14,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6.5,
    marginBottom: 7,
  },
  sectionHeadingText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.2,
    color: colors.inkPrimary,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginTop: 13,
  },
  coverageRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 6,
  },
  coverageMini: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 5,
  },
  coverageTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.6,
    color: colors.inkPrimary,
    marginTop: 4,
    textAlign: 'center',
  },
  coverageCount: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  skylineWrap: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    opacity: 0.8,
  },
});

interface MobileReqCard {
  readonly icon: PortfolioPdfIconName;
  readonly label: string;
  readonly value: string;
  readonly subNote?: string | null;
}

export interface MobileRequirementsPageProps {
  readonly requirements: EditorialRequirementsViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function MobileRequirementsPage({
  requirements,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileRequirementsPageProps): React.ReactElement {
  const cards: MobileReqCard[] = [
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
      label: 'Property Types',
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
    <Page size={MOBILE_PAGE_SIZE} style={mobilePdfStyles.page}>
      <PortfolioPageHeader
        brandLogo={brandLogo}
        sectionLabel="Client Requirements"
        variant="mobile"
      />

      <Text style={mobilePdfStyles.pageTitle}>Your Requirements</Text>
      <Text style={mobilePdfStyles.pageSubtitle}>
        {requirements.clientDisplayName
          ? `Curated around ${requirements.clientDisplayName}'s home search preferences.`
          : 'Your property preferences guiding this curated shortlist.'}
      </Text>

      <View style={styles.cardGrid}>
        {cards.map((card, idx) => (
          <View key={`mreq-${idx}`} style={styles.reqCard} wrap={false}>
            <PortfolioPdfIcon name={card.icon} size={16} color={colors.brandAccent} />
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
            <PortfolioPdfIcon name="pin" size={14} color={colors.brandAccent} />
            <Text style={styles.sectionHeadingText}>Preferred Localities</Text>
          </View>
          <View style={mobilePdfStyles.chipWrap}>
            {requirements.preferredLocations.map((loc, idx) => (
              <Text key={`mloc-${idx}`} style={mobilePdfStyles.chip}>
                {loc}
              </Text>
            ))}
          </View>
        </View>
      ) : null}

      {requirements.requirementSummary ? (
        <View style={styles.summaryCard} wrap={false}>
          <PortfolioPdfIcon name="document" size={15} color={colors.brandAccent} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.sectionHeadingText, { marginBottom: 3 }]}>Requirement Summary</Text>
            <Text style={mobilePdfStyles.bodyText}>{requirements.requirementSummary}</Text>
          </View>
        </View>
      ) : null}

      {requirements.categoryBreakdown.length > 0 ? (
        <View style={styles.sectionBlock} wrap={false}>
          <Text style={mobilePdfStyles.sectionHeading}>Portfolio Coverage</Text>
          <View style={styles.coverageRow}>
            {requirements.categoryBreakdown.map((item, idx) => (
              <View key={`mcov-${idx}`} style={styles.coverageMini}>
                <PortfolioPdfIcon
                  name={coverageIconFor(item.label)}
                  size={15}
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
        <CitySkylineVector width={145} height={36} />
      </View>

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="mobile"
      />
    </Page>
  );
}
