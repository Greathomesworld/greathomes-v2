import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  EditorialComparisonViewModel,
  EditorialPurchaseComparisonRow,
  EditorialRentalComparisonRow,
} from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import {
  MOBILE_PAGE_SIZE,
  mobilePdfStyles,
} from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
  PortfolioPhotoFrame,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts } = PORTFOLIO_PDF_THEME;

const MOBILE_COMPARISON_CARDS_PER_PAGE = 4;

const styles = StyleSheet.create({
  groupHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 10.5,
    color: colors.brandAccent,
    marginBottom: 8,
    marginTop: 4,
  },
  groupSpacer: {
    marginTop: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    padding: 7,
    marginBottom: 8,
  },
  thumbWrap: {
    width: 52,
    flexShrink: 0,
  },
  cardMain: {
    flex: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  titleCol: {
    flex: 1.25,
    paddingRight: 4,
  },
  cardTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.inkPrimary,
    lineHeight: 1.24,
  },
  cardCategory: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.8,
    color: colors.inkMuted,
    marginTop: 1.5,
  },
  metricsRow: {
    flex: 1.75,
    flexDirection: 'row',
    gap: 5,
  },
  metricCol: {
    flex: 1,
  },
  metricLabel: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.4,
    color: colors.inkMuted,
  },
  metricValue: {
    fontFamily: fonts.body,
    fontWeight: 600,
    fontSize: 7.4,
    color: colors.inkPrimary,
    marginTop: 2,
    lineHeight: 1.25,
  },
  metricPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8,
    color: colors.inkPrimary,
    marginTop: 2,
    lineHeight: 1.22,
  },
  subMetaBar: {
    marginTop: 4,
    paddingTop: 3.5,
    borderTopWidth: 0.5,
    borderTopColor: colors.cardBlushBorder,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  subMetaText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkSecondary,
  },
  overrideTag: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.6,
    color: colors.brandAccent,
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginTop: 10,
  },
  noteTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.4,
    color: colors.inkPrimary,
    marginBottom: 2,
  },
  noteText: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.4,
    color: colors.inkSecondary,
    lineHeight: 1.38,
  },
});

function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function formatCompactAreaBasisLabel(basis: string | null): string {
  if (!basis) return 'Area';
  if (basis === 'Carpet Area') return 'Carpet Area';
  if (basis === 'Super Built-Up Area') return 'SBUA';
  if (basis === 'Built-Up Area') return 'Built-Up';
  if (basis === 'Plot Area') return 'Plot Area';
  if (basis === 'Project Area') return 'Project Area';
  return 'Area';
}

function renderPurchaseCard(row: EditorialPurchaseComparisonRow): React.ReactElement {
  return (
    <View key={`mcmp-p-${row.sequenceNumber}`} style={styles.card} wrap={false}>
      <View style={styles.thumbWrap}>
        <PortfolioPhotoFrame
          image={row.heroImage}
          height={48}
          width={52}
          borderRadius={5}
          iconOnlyFallback
        />
      </View>
      <View style={styles.cardMain}>
        <View style={styles.cardTopRow}>
          <View style={styles.titleCol}>
            <Text style={styles.cardTitle}>{row.title}</Text>
            {row.location !== '—' ? (
              <Text style={styles.cardCategory}>{row.location}</Text>
            ) : null}
          </View>
          <View style={styles.metricsRow}>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Config.</Text>
              <Text style={styles.metricValue}>{row.configuration}</Text>
            </View>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>
                {formatCompactAreaBasisLabel(row.areaBasisLabel)}
              </Text>
              <Text style={styles.metricValue}>{row.area}</Text>
            </View>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Price</Text>
              <Text style={styles.metricPrice}>{row.recordedPriceLabel}</Text>
            </View>
          </View>
        </View>

        {row.statusLabel !== '—' ||
        row.possession !== '—' ||
        row.indicativeOverrideLabel ? (
          <View style={styles.subMetaBar}>
            <Text style={styles.subMetaText}>
              {[
                row.statusLabel !== '—' ? row.statusLabel : null,
                row.possession !== '—' ? `Possession: ${row.possession}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {row.indicativeOverrideLabel ? (
              <Text style={styles.overrideTag}>
                Indicative: {row.indicativeOverrideLabel}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function renderRentalCard(row: EditorialRentalComparisonRow): React.ReactElement {
  const areaLabelPart =
    row.area !== '—'
      ? `${formatCompactAreaBasisLabel(row.areaBasisLabel)}: ${row.area}`
      : null;

  return (
    <View key={`mcmp-r-${row.sequenceNumber}`} style={styles.card} wrap={false}>
      <View style={styles.thumbWrap}>
        <PortfolioPhotoFrame
          image={row.heroImage}
          height={48}
          width={52}
          borderRadius={5}
          iconOnlyFallback
        />
      </View>
      <View style={styles.cardMain}>
        <View style={styles.cardTopRow}>
          <View style={styles.titleCol}>
            <Text style={styles.cardTitle}>{row.title}</Text>
            {row.location !== '—' ? (
              <Text style={styles.cardCategory}>{row.location}</Text>
            ) : null}
          </View>
          <View style={styles.metricsRow}>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Config.</Text>
              <Text style={styles.metricValue}>{row.configuration}</Text>
            </View>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Rent</Text>
              <Text style={styles.metricPrice}>{row.monthlyRentLabel}</Text>
            </View>
            <View style={styles.metricCol}>
              <Text style={styles.metricLabel}>Maint.</Text>
              <Text style={styles.metricValue}>{row.maintenanceLabel}</Text>
            </View>
          </View>
        </View>

        <View style={styles.subMetaBar}>
          <Text style={styles.subMetaText}>
            {[
              areaLabelPart,
              row.securityDepositLabel !== '—'
                ? `Deposit: ${row.securityDepositLabel}`
                : null,
              row.furnishing !== '—' ? row.furnishing : null,
              row.leaseTenure !== '—' ? row.leaseTenure : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Monthly rent & maintenance shown separately'}
          </Text>
          {row.indicativeOverrideLabel ? (
            <Text style={styles.overrideTag}>
              Indicative: {row.indicativeOverrideLabel}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function renderComparisonNote(text: string): React.ReactElement {
  return (
    <View style={styles.noteCard} wrap={false}>
      <View style={{ marginTop: 1 }}>
        <PortfolioPdfIcon name="info" size={14} color={colors.brandAccent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.noteTitle}>Note</Text>
        <Text style={styles.noteText}>{text}</Text>
      </View>
    </View>
  );
}

export interface MobileComparisonPagesProps {
  readonly comparison: EditorialComparisonViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Mobile 9:16 Property Comparison — uses stacked horizontal cards with clean
 * chunked pagination, repeated section headers on continuation pages, truthful
 * area basis labels, and icon-only fallback frames (never literal "Photo" text).
 */
export function MobileComparisonPages({
  comparison,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileComparisonPagesProps): React.ReactElement | null {
  if (!comparison.shouldRender) return null;

  const purchaseRows = comparison.purchase.rows;
  const rentalRows = comparison.rental.rows;
  const hasPurchase = purchaseRows.length > 0;
  const hasRental = rentalRows.length > 0;

  // Compact single-page mixed view ONLY when 3 or fewer total properties fit cleanly together
  if (hasPurchase && hasRental && purchaseRows.length + rentalRows.length <= 3) {
    return (
      <Page size={MOBILE_PAGE_SIZE} style={mobilePdfStyles.page}>
        <PortfolioPageHeader
          brandLogo={brandLogo}
          sectionLabel="Property Comparison"
          variant="mobile"
        />

        <View>
          <Text style={styles.groupHeading} minPresenceAhead={70}>
            Purchase Properties Comparison
          </Text>
          {purchaseRows.map(renderPurchaseCard)}
        </View>

        <View style={styles.groupSpacer}>
          <Text style={styles.groupHeading} minPresenceAhead={70}>
            Rental Properties Comparison
          </Text>
          {rentalRows.map(renderRentalCard)}
        </View>

        {renderComparisonNote(
          'Purchase and rental properties are compared separately. Prices are indicative and should be confirmed prior to transaction.'
        )}

        <PortfolioPageFooter
          portfolioCode={portfolioCode}
          versionLabel={versionLabel}
          variant="mobile"
        />
      </Page>
    );
  }

  const purchaseChunks = chunkItems(purchaseRows, MOBILE_COMPARISON_CARDS_PER_PAGE);
  const rentalChunks = chunkItems(rentalRows, MOBILE_COMPARISON_CARDS_PER_PAGE);

  return (
    <>
      {purchaseChunks.map((chunk, pageIdx) => {
        const isContinuation = pageIdx > 0;
        return (
          <Page
            key={`mobile-cmp-purchase-${pageIdx}`}
            size={MOBILE_PAGE_SIZE}
            style={mobilePdfStyles.page}
          >
            <PortfolioPageHeader
              brandLogo={brandLogo}
              sectionLabel="Property Comparison (Purchase)"
              variant="mobile"
            />

            <Text style={styles.groupHeading} minPresenceAhead={70}>
              {isContinuation
                ? `Purchase Properties Comparison (Continued — ${pageIdx + 1} of ${purchaseChunks.length})`
                : 'Purchase Properties Comparison'}
            </Text>

            {chunk.map(renderPurchaseCard)}

            {renderComparisonNote(
              'Purchase properties are compared separately from rentals. Prices are indicative and should be confirmed prior to transaction.'
            )}

            <PortfolioPageFooter
              portfolioCode={portfolioCode}
              versionLabel={versionLabel}
              variant="mobile"
            />
          </Page>
        );
      })}

      {rentalChunks.map((chunk, pageIdx) => {
        const isContinuation = pageIdx > 0;
        return (
          <Page
            key={`mobile-cmp-rental-${pageIdx}`}
            size={MOBILE_PAGE_SIZE}
            style={mobilePdfStyles.page}
          >
            <PortfolioPageHeader
              brandLogo={brandLogo}
              sectionLabel="Property Comparison (Rental)"
              variant="mobile"
            />

            <Text style={styles.groupHeading} minPresenceAhead={70}>
              {isContinuation
                ? `Rental Properties Comparison (Continued — ${pageIdx + 1} of ${rentalChunks.length})`
                : 'Rental Properties Comparison'}
            </Text>

            {chunk.map(renderRentalCard)}

            {renderComparisonNote(
              'Monthly rent, society maintenance, and refundable security deposit are presented separately and are never combined into a purchase figure.'
            )}

            <PortfolioPageFooter
              portfolioCode={portfolioCode}
              versionLabel={versionLabel}
              variant="mobile"
            />
          </Page>
        );
      })}
    </>
  );
}
