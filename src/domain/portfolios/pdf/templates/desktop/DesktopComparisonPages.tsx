import React from 'react';
import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  EditorialComparisonViewModel,
  EditorialPurchaseComparisonRow,
  EditorialRentalComparisonRow,
} from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { desktopPdfStyles } from '@/src/domain/portfolios/pdf/templates/desktop/desktopStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
  PortfolioPhotoFrame,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

const PROPERTIES_PER_COMPARISON_PAGE = 3;

const styles = StyleSheet.create({
  tableCard: {
    marginTop: 16,
    borderWidth: 0.8,
    borderColor: colors.cardBlushBorder,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.paperWhite,
  },
  headerRow: {
    flexDirection: 'row',
    backgroundColor: colors.paperWhite,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBlushBorder,
  },
  paramHeaderCell: {
    width: '26%',
    backgroundColor: colors.cardBlush,
    paddingVertical: 12,
    paddingHorizontal: 11,
    justifyContent: 'center',
    borderRightWidth: 0.8,
    borderRightColor: colors.cardBlushBorder,
  },
  paramHeaderText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.8,
    color: colors.inkPrimary,
  },
  propHeaderCell: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    borderRightWidth: 0.7,
    borderRightColor: colors.cardBlushBorder,
  },
  propHeaderTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9,
    color: colors.inkPrimary,
    textAlign: 'center',
    marginTop: 7,
    lineHeight: 1.25,
  },
  propHeaderSub: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.4,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: 1.5,
  },
  dataRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: colors.cardBlushBorder,
  },
  dataRowLast: {
    flexDirection: 'row',
  },
  paramCell: {
    width: '26%',
    backgroundColor: colors.cardBlush,
    paddingVertical: 10,
    paddingHorizontal: 11,
    justifyContent: 'center',
    borderRightWidth: 0.8,
    borderRightColor: colors.cardBlushBorder,
  },
  paramText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.4,
    color: colors.inkPrimary,
    lineHeight: 1.28,
  },
  valueCell: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 0.7,
    borderRightColor: colors.cardBlushBorder,
  },
  valueText: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.6,
    color: colors.inkPrimary,
    textAlign: 'center',
    lineHeight: 1.32,
  },
  valuePrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.8,
    color: colors.inkPrimary,
    textAlign: 'center',
    lineHeight: 1.25,
  },
  valueAccent: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.8,
    color: colors.brandAccent,
    textAlign: 'center',
    lineHeight: 1.25,
  },
  valueSub: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  noteWrap: {
    marginTop: 14,
  },
});

function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

interface ComparisonMatrixSpec<T> {
  readonly label: string;
  readonly renderValue: (row: T) => { primary: string; sub?: string | null; emphasis?: 'price' | 'accent' };
  readonly hasAnyValue: (rows: readonly T[]) => boolean;
}

export interface DesktopComparisonPagesProps {
  readonly comparison: EditorialComparisonViewModel;
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

export function DesktopComparisonPages({
  comparison,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopComparisonPagesProps): React.ReactElement | null {
  if (!comparison.shouldRender) return null;

  const purchaseChunks = chunkItems(comparison.purchase.rows, PROPERTIES_PER_COMPARISON_PAGE);
  const rentalChunks = chunkItems(comparison.rental.rows, PROPERTIES_PER_COMPARISON_PAGE);

  const purchaseAllCarpet = comparison.purchase.rows.every(
    (r) => r.area === '—' || r.areaBasisLabel === 'Carpet Area'
  );
  const rentalAllCarpet = comparison.rental.rows.every(
    (r) => r.area === '—' || r.areaBasisLabel === 'Carpet Area'
  );

  const purchaseSpecs: ComparisonMatrixSpec<EditorialPurchaseComparisonRow>[] = [
    {
      label: 'Property Type',
      renderValue: (r) => ({ primary: r.propertyTypeLabel }),
      hasAnyValue: () => true,
    },
    {
      label: 'Configuration',
      renderValue: (r) => ({ primary: r.configuration }),
      hasAnyValue: (rows) => rows.some((r) => r.configuration !== '—'),
    },
    {
      label: purchaseAllCarpet ? 'Carpet Area' : 'Area',
      renderValue: (r) => ({
        primary: r.area,
        sub: !purchaseAllCarpet && r.area !== '—' ? r.areaBasisLabel : null,
      }),
      hasAnyValue: (rows) => rows.some((r) => r.area !== '—'),
    },
    {
      label: 'Price',
      renderValue: (r) => ({
        primary: r.recordedPriceLabel,
        sub: r.sourcePriceBasis,
        emphasis: 'price',
      }),
      hasAnyValue: () => true,
    },
    ...(comparison.purchase.hasAnyOverride
      ? [
          {
            label: 'Indicative Estimate',
            renderValue: (r: EditorialPurchaseComparisonRow) => ({
              primary: r.indicativeOverrideLabel ?? '—',
              sub: r.indicativeOverrideLabel ? 'Advisor estimate' : null,
              emphasis: r.indicativeOverrideLabel ? ('accent' as const) : undefined,
            }),
            hasAnyValue: () => true,
          },
        ]
      : []),
    {
      label: 'Status',
      renderValue: (r) => ({ primary: r.statusLabel }),
      hasAnyValue: (rows) => rows.some((r) => r.statusLabel !== '—'),
    },
    {
      label: 'Possession',
      renderValue: (r) => ({ primary: r.possession }),
      hasAnyValue: (rows) => rows.some((r) => r.possession !== '—'),
    },
  ];

  const rentalSpecs: ComparisonMatrixSpec<EditorialRentalComparisonRow>[] = [
    {
      label: 'Configuration',
      renderValue: (r) => ({ primary: r.configuration }),
      hasAnyValue: (rows) => rows.some((r) => r.configuration !== '—'),
    },
    {
      label: rentalAllCarpet ? 'Carpet Area' : 'Area',
      renderValue: (r) => ({
        primary: r.area,
        sub: !rentalAllCarpet && r.area !== '—' ? r.areaBasisLabel : null,
      }),
      hasAnyValue: (rows) => rows.some((r) => r.area !== '—'),
    },
    {
      label: 'Monthly Rent',
      renderValue: (r) => ({ primary: r.monthlyRentLabel, emphasis: 'price' }),
      hasAnyValue: () => true,
    },
    ...(comparison.rental.hasAnyOverride
      ? [
          {
            label: 'Indicative Estimate',
            renderValue: (r: EditorialRentalComparisonRow) => ({
              primary: r.indicativeOverrideLabel ?? '—',
              sub: r.indicativeOverrideLabel ? 'Advisor estimate' : null,
              emphasis: r.indicativeOverrideLabel ? ('accent' as const) : undefined,
            }),
            hasAnyValue: () => true,
          },
        ]
      : []),
    {
      label: 'Maintenance',
      renderValue: (r) => ({ primary: r.maintenanceLabel }),
      hasAnyValue: () => true,
    },
    {
      label: 'Security Deposit',
      renderValue: (r) => ({ primary: r.securityDepositLabel }),
      hasAnyValue: () => true,
    },
    {
      label: 'Furnishing',
      renderValue: (r) => ({ primary: r.furnishing }),
      hasAnyValue: (rows) => rows.some((r) => r.furnishing !== '—'),
    },
    {
      label: 'Lease Tenure',
      renderValue: (r) => ({ primary: r.leaseTenure }),
      hasAnyValue: (rows) => rows.some((r) => r.leaseTenure !== '—'),
    },
  ];

  const visiblePurchaseSpecs = purchaseSpecs.filter((s) => s.hasAnyValue(comparison.purchase.rows));
  const visibleRentalSpecs = rentalSpecs.filter((s) => s.hasAnyValue(comparison.rental.rows));

  return (
    <>
      {purchaseChunks.map((chunk, pageIdx) => {
        const isContinuation = pageIdx > 0;
        return (
          <Page
            key={`desktop-cmp-purchase-${pageIdx}`}
            size={page.format}
            orientation={page.orientation}
            style={desktopPdfStyles.page}
          >
            <PortfolioPageHeader
              brandLogo={brandLogo}
              sectionLabel="Property Comparison (Purchase)"
              variant="desktop"
            />

            <Text style={desktopPdfStyles.pageTitle}>
              {isContinuation
                ? `Purchase Properties Comparison (Continued — ${pageIdx + 1} of ${purchaseChunks.length})`
                : 'Purchase Properties Comparison'}
            </Text>
            <Text style={desktopPdfStyles.pageSubtitle}>
              Side-by-side view of the shortlisted purchase options.
            </Text>

            <View style={styles.tableCard}>
              {/* Header row with thumbnails repeated on every continuation page */}
              <View style={styles.headerRow} wrap={false}>
                <View style={styles.paramHeaderCell}>
                  <Text style={styles.paramHeaderText}>Parameter</Text>
                </View>
                {chunk.map((row, cIdx) => (
                  <View
                    key={`ph-${row.sequenceNumber}`}
                    style={[
                      styles.propHeaderCell,
                      cIdx === chunk.length - 1 ? { borderRightWidth: 0 } : {},
                    ]}
                  >
                    <PortfolioPhotoFrame
                      image={row.heroImage}
                      height={66}
                      width={chunk.length === 1 ? 160 : '100%'}
                      borderRadius={6}
                      iconOnlyFallback
                    />
                    <Text style={styles.propHeaderTitle}>{row.title}</Text>
                    {row.location !== '—' ? (
                      <Text style={styles.propHeaderSub}>{row.location}</Text>
                    ) : null}
                  </View>
                ))}
              </View>

              {visiblePurchaseSpecs.map((spec, rIdx) => {
                const isLast = rIdx === visiblePurchaseSpecs.length - 1;
                return (
                  <View
                    key={`pr-${spec.label}`}
                    style={isLast ? styles.dataRowLast : styles.dataRow}
                    wrap={false}
                  >
                    <View style={styles.paramCell}>
                      <Text style={styles.paramText}>{spec.label}</Text>
                    </View>
                    {chunk.map((row, cIdx) => {
                      const val = spec.renderValue(row);
                      return (
                        <View
                          key={`pv-${row.sequenceNumber}-${spec.label}`}
                          style={[
                            styles.valueCell,
                            cIdx === chunk.length - 1 ? { borderRightWidth: 0 } : {},
                          ]}
                        >
                          <Text
                            style={
                              val.emphasis === 'price'
                                ? styles.valuePrice
                                : val.emphasis === 'accent'
                                  ? styles.valueAccent
                                  : styles.valueText
                            }
                          >
                            {val.primary}
                          </Text>
                          {val.sub ? <Text style={styles.valueSub}>{val.sub}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
            </View>

            <View style={styles.noteWrap} wrap={false}>
              <View style={desktopPdfStyles.noteBox}>
                <PortfolioPdfIcon name="info" size={14} color={colors.brandAccent} />
                <Text style={desktopPdfStyles.noteText}>
                  Note: Purchase properties are compared separately from rentals. Prices are
                  indicative and should be confirmed prior to transaction.
                </Text>
              </View>
            </View>

            <PortfolioPageFooter
              portfolioCode={portfolioCode}
              versionLabel={versionLabel}
              variant="desktop"
            />
          </Page>
        );
      })}

      {rentalChunks.map((chunk, pageIdx) => {
        const isContinuation = pageIdx > 0;
        return (
          <Page
            key={`desktop-cmp-rental-${pageIdx}`}
            size={page.format}
            orientation={page.orientation}
            style={desktopPdfStyles.page}
          >
            <PortfolioPageHeader
              brandLogo={brandLogo}
              sectionLabel="Property Comparison (Rental)"
              variant="desktop"
            />

            <Text style={desktopPdfStyles.pageTitle}>
              {isContinuation
                ? `Rental Properties Comparison (Continued — ${pageIdx + 1} of ${rentalChunks.length})`
                : 'Rental Properties Comparison'}
            </Text>
            <Text style={desktopPdfStyles.pageSubtitle}>
              Key details of the shortlisted rental {chunk.length === 1 ? 'option' : 'options'}.
            </Text>

            <View style={styles.tableCard}>
              <View style={styles.headerRow} wrap={false}>
                <View style={styles.paramHeaderCell}>
                  <Text style={styles.paramHeaderText}>Parameter</Text>
                </View>
                {chunk.map((row, cIdx) => (
                  <View
                    key={`rh-${row.sequenceNumber}`}
                    style={[
                      styles.propHeaderCell,
                      cIdx === chunk.length - 1 ? { borderRightWidth: 0 } : {},
                    ]}
                  >
                    <PortfolioPhotoFrame
                      image={row.heroImage}
                      height={66}
                      width={chunk.length === 1 ? 160 : '100%'}
                      borderRadius={6}
                      iconOnlyFallback
                    />
                    <Text style={styles.propHeaderTitle}>{row.title}</Text>
                    {row.location !== '—' ? (
                      <Text style={styles.propHeaderSub}>{row.location}</Text>
                    ) : null}
                  </View>
                ))}
              </View>

              {visibleRentalSpecs.map((spec, rIdx) => {
                const isLast = rIdx === visibleRentalSpecs.length - 1;
                return (
                  <View
                    key={`rr-${spec.label}`}
                    style={isLast ? styles.dataRowLast : styles.dataRow}
                    wrap={false}
                  >
                    <View style={styles.paramCell}>
                      <Text style={styles.paramText}>{spec.label}</Text>
                    </View>
                    {chunk.map((row, cIdx) => {
                      const val = spec.renderValue(row);
                      return (
                        <View
                          key={`rv-${row.sequenceNumber}-${spec.label}`}
                          style={[
                            styles.valueCell,
                            cIdx === chunk.length - 1 ? { borderRightWidth: 0 } : {},
                          ]}
                        >
                          <Text
                            style={
                              val.emphasis === 'price'
                                ? styles.valuePrice
                                : val.emphasis === 'accent'
                                  ? styles.valueAccent
                                  : styles.valueText
                            }
                          >
                            {val.primary}
                          </Text>
                          {val.sub ? <Text style={styles.valueSub}>{val.sub}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
            </View>

            <View style={styles.noteWrap} wrap={false}>
              <View style={desktopPdfStyles.noteBox}>
                <PortfolioPdfIcon name="info" size={14} color={colors.brandAccent} />
                <Text style={desktopPdfStyles.noteText}>
                  Note: Monthly rent, society maintenance, and refundable security deposit are
                  presented separately and are never combined into a purchase figure.
                </Text>
              </View>
            </View>

            <PortfolioPageFooter
              portfolioCode={portfolioCode}
              versionLabel={versionLabel}
              variant="desktop"
            />
          </Page>
        );
      })}
    </>
  );
}
