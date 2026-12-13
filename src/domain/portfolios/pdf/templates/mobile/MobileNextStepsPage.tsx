import React from 'react';
import { Image as PdfImage, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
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
import {
  CitySkylineVector,
  PortfolioPdfIcon,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  sectionTitle: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 15,
    color: colors.inkPrimary,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 7,
    paddingLeft: 4,
  },
  diamond: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.5,
    color: colors.brandAccent,
    marginTop: 0.5,
  },
  bulletText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.4,
    color: colors.inkSecondary,
    lineHeight: 1.4,
  },
  sectionSpacer: {
    marginTop: 14,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.accentRule,
    marginTop: 18,
    marginBottom: 14,
  },
  closingLogo: {
    width: 100,
    height: 13.5,
    objectFit: 'contain',
    marginBottom: 10,
  },
  advisorLine: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.2,
    color: colors.inkPrimary,
    marginBottom: 2,
  },
  advisorSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.5,
    color: colors.inkMuted,
    marginBottom: 8,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6.5,
  },
  contactValue: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8.5,
    color: colors.inkPrimary,
  },
  skylineWrap: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    opacity: 0.8,
  },
});

export interface MobileNextStepsPageProps {
  readonly closing: EditorialClosingViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function MobileNextStepsPage({
  closing,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileNextStepsPageProps): React.ReactElement {
  const { advisorContact } = closing;

  return (
    <Page size={MOBILE_PAGE_SIZE} style={mobilePdfStyles.page}>
      <PortfolioPageHeader brandLogo={brandLogo} sectionLabel="Next Steps" variant="mobile" />

      <View wrap={false}>
        <View style={styles.sectionHeaderRow}>
          <PortfolioPdfIcon name="calendar" size={16} color={colors.brandAccent} />
          <Text style={styles.sectionTitle}>Next Steps</Text>
        </View>
        {closing.nextSteps.map((step, idx) => (
          <View key={`mns-${idx}`} style={styles.bulletRow}>
            <Text style={styles.diamond}>◆</Text>
            <Text style={styles.bulletText}>{step}</Text>
          </View>
        ))}
      </View>

      {closing.considerations.length > 0 ? (
        <View style={styles.sectionSpacer} wrap={false}>
          <View style={styles.sectionHeaderRow}>
            <PortfolioPdfIcon name="info" size={16} color={colors.brandAccent} />
            <Text style={styles.sectionTitle}>Important Considerations</Text>
          </View>
          {closing.considerations.map((note, idx) => (
            <View key={`mcons-${idx}`} style={styles.bulletRow}>
              <Text style={styles.diamond}>◆</Text>
              <Text style={styles.bulletText}>{note}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.divider} />

      <View wrap={false}>
        {brandLogo ? (
          <PdfImage
            src={{ data: brandLogo.buffer, format: brandLogo.format }}
            style={styles.closingLogo}
          />
        ) : (
          <Text style={[styles.advisorLine, { fontSize: 12, marginBottom: 8 }]}>GreatHomes</Text>
        )}

        {advisorContact.name ? (
          <>
            <Text style={styles.advisorLine}>{advisorContact.name}</Text>
            {advisorContact.roleLabel ? (
              <Text style={styles.advisorSub}>{advisorContact.roleLabel}</Text>
            ) : null}
          </>
        ) : null}

        {advisorContact.phone ? (
          <View style={styles.contactRow}>
            <PortfolioPdfIcon name="phone" size={13} color={colors.brandAccent} />
            <Text style={styles.contactValue}>{advisorContact.phone}</Text>
          </View>
        ) : null}

        {advisorContact.whatsapp && advisorContact.whatsapp !== advisorContact.phone ? (
          <View style={styles.contactRow}>
            <PortfolioPdfIcon name="phone" size={13} color={colors.brandAccent} />
            <Text style={styles.contactValue}>WhatsApp: {advisorContact.whatsapp}</Text>
          </View>
        ) : null}

        {advisorContact.email ? (
          <View style={styles.contactRow}>
            <PortfolioPdfIcon name="mail" size={13} color={colors.brandAccent} />
            <Text style={styles.contactValue}>{advisorContact.email}</Text>
          </View>
        ) : null}

        <View style={styles.contactRow}>
          <PortfolioPdfIcon name="globe" size={13} color={colors.brandAccent} />
          <Text style={styles.contactValue}>{closing.brandWebsite}</Text>
        </View>
      </View>

      <View style={styles.skylineWrap}>
        <CitySkylineVector width={140} height={35} />
      </View>

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="mobile"
      />
    </Page>
  );
}
