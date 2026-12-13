import React from 'react';
import { Image as PdfImage, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type { EditorialClosingViewModel } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { desktopPdfStyles } from '@/src/domain/portfolios/pdf/templates/desktop/desktopStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import {
  CitySkylineVector,
  PortfolioPdfIcon,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const styles = StyleSheet.create({
  stepsList: {
    marginTop: 18,
    gap: 10,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 9,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepNum: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.paperWhite,
  },
  stepText: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 10,
    color: colors.inkPrimary,
    lineHeight: 1.38,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.cardBlushBorder,
    marginTop: 26,
    marginBottom: 20,
  },
  contactHeading: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 19,
    color: colors.inkPrimary,
    marginBottom: 12,
  },
  advisorBanner: {
    marginBottom: 12,
  },
  advisorName: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 11.5,
    color: colors.inkPrimary,
  },
  advisorRole: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.8,
    color: colors.inkMuted,
    marginTop: 2,
  },
  contactList: {
    gap: 9,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  contactValue: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 10,
    color: colors.inkPrimary,
  },
  brandClosing: {
    marginTop: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closingLogo: {
    width: 112,
    height: 15.1,
    objectFit: 'contain',
  },
  closingCaption: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8,
    color: colors.inkMuted,
    marginTop: 4,
  },
  skylineFooter: {
    position: 'absolute',
    left: 38,
    right: 38,
    bottom: 44,
    alignItems: 'center',
    opacity: 0.85,
  },
});

export interface DesktopNextStepsPageProps {
  readonly closing: EditorialClosingViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function DesktopNextStepsPage({
  closing,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopNextStepsPageProps): React.ReactElement {
  const { advisorContact } = closing;

  return (
    <Page size={page.format} orientation={page.orientation} style={desktopPdfStyles.page}>
      <PortfolioPageHeader brandLogo={brandLogo} sectionLabel="Next Steps" variant="desktop" />

      <Text style={desktopPdfStyles.pageTitle}>Next Steps</Text>
      <Text style={desktopPdfStyles.pageSubtitle}>
        Suggested next steps to move forward with your shortlisted options.
      </Text>

      <View style={styles.stepsList}>
        {closing.nextSteps.map((step, idx) => (
          <View key={`ns-${idx}`} style={styles.stepPill} wrap={false}>
            <View style={styles.stepCircle}>
              <Text style={styles.stepNum}>{idx + 1}</Text>
            </View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
      </View>

      <View style={styles.divider} />

      <View wrap={false}>
        <Text style={styles.contactHeading}>Get in Touch</Text>

        {advisorContact.name ? (
          <View style={styles.advisorBanner}>
            <Text style={styles.advisorName}>{advisorContact.name}</Text>
            {advisorContact.roleLabel ? (
              <Text style={styles.advisorRole}>{advisorContact.roleLabel}</Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.contactList}>
          {advisorContact.phone ? (
            <View style={styles.contactRow}>
              <PortfolioPdfIcon name="phone" size={16} color={colors.brandAccent} />
              <Text style={styles.contactValue}>{advisorContact.phone}</Text>
            </View>
          ) : null}

          {advisorContact.whatsapp && advisorContact.whatsapp !== advisorContact.phone ? (
            <View style={styles.contactRow}>
              <PortfolioPdfIcon name="phone" size={16} color={colors.brandAccent} />
              <Text style={styles.contactValue}>WhatsApp: {advisorContact.whatsapp}</Text>
            </View>
          ) : null}

          {advisorContact.email ? (
            <View style={styles.contactRow}>
              <PortfolioPdfIcon name="mail" size={16} color={colors.brandAccent} />
              <Text style={styles.contactValue}>{advisorContact.email}</Text>
            </View>
          ) : null}

          <View style={styles.contactRow}>
            <PortfolioPdfIcon name="globe" size={16} color={colors.brandAccent} />
            <Text style={styles.contactValue}>{closing.brandWebsite}</Text>
          </View>
        </View>

        <View style={styles.brandClosing}>
          <View>
            {brandLogo ? (
              <PdfImage
                src={{ data: brandLogo.buffer, format: brandLogo.format }}
                style={styles.closingLogo}
              />
            ) : null}
            <Text style={styles.closingCaption}>
              Prepared on {closing.preparedDateLabel}
              {closing.portfolioCode ? ` · Reference ${closing.portfolioCode}` : ''}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.skylineFooter}>
        <CitySkylineVector width={440} height={88} />
      </View>

      <PortfolioPageFooter
        portfolioCode={portfolioCode}
        versionLabel={versionLabel}
        variant="desktop"
      />
    </Page>
  );
}
