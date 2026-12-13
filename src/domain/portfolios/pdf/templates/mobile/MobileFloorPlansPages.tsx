import React from 'react';
import { Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  ProjectFloorPlanDestinationView,
  ProjectFloorPlanVariantView,
  TypologyAvailabilityTone,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import { MOBILE_PAGE_SIZE } from '@/src/domain/portfolios/pdf/templates/mobile/mobileStyles';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
  PortfolioPhotoFrame,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, mobilePage } = PORTFOLIO_PDF_THEME;

const AVAILABILITY_STYLES: Record<
  TypologyAvailabilityTone,
  { bg: string; fg: string }
> = {
  available: { bg: colors.verifiedGreenSoft, fg: colors.verifiedGreen },
  limited: { bg: colors.alternativeAmberSoft, fg: colors.alternativeAmber },
  on_request: { bg: colors.paperWarm, fg: colors.inkSecondary },
  sold_out: { bg: '#F4F4F5', fg: colors.inkMuted },
  none: { bg: 'transparent', fg: 'transparent' },
};

const styles = StyleSheet.create({
  page: {
    backgroundColor: colors.paperWhite,
    paddingTop: 12,
    paddingRight: mobilePage.margin.right,
    paddingBottom: 22,
    paddingLeft: mobilePage.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  titleHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 7,
  },
  titleHeaderLeft: {
    flex: 1,
  },
  returnLink: {
    textDecoration: 'none',
    marginTop: 2,
    flexShrink: 0,
  },
  returnChip: {
    backgroundColor: colors.paperWarm,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 3,
    paddingHorizontal: 6,
  },
  returnChipText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 6.1,
    color: colors.inkSecondary,
  },
  eyebrow: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.8,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.85,
    marginBottom: 1.5,
  },
  title: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 15,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.2,
    color: colors.inkSecondary,
    marginTop: 1.5,
  },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6,
    paddingVertical: 5.5,
    paddingHorizontal: 6.5,
    marginBottom: 7.5,
  },
  summaryChip: {
    backgroundColor: colors.paperWhite,
    borderWidth: 0.55,
    borderColor: colors.borderWarm,
    borderRadius: 4.5,
    paddingVertical: 3.5,
    paddingHorizontal: 6,
    minWidth: 92,
  },
  summaryChipTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.4,
    color: colors.inkPrimary,
  },
  summaryChipMeta: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.1,
    color: colors.inkSecondary,
    marginTop: 0.5,
  },
  summaryChipPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.8,
    color: colors.brandAccent,
    marginTop: 0.5,
  },
  variantCard: {
    backgroundColor: colors.paperWhite,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 6.5,
    padding: 6.5,
    marginBottom: 6.5,
  },
  variantTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    marginBottom: 4.5,
  },
  variantName: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.1,
    color: colors.inkPrimary,
  },
  availPill: {
    paddingVertical: 1.4,
    paddingHorizontal: 4.5,
    borderRadius: 6,
  },
  availText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 5.6,
  },
  cardBodyRow: {
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
  },
  planThumbWrap: {
    width: 132,
    flexShrink: 0,
  },
  cardMetricsCol: {
    flex: 1,
    gap: 4,
  },
  metricLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 5.9,
    color: colors.inkMuted,
  },
  metricVal: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7.4,
    color: colors.inkPrimary,
    marginTop: 0.5,
  },
  priceVal: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.4,
    color: colors.brandAccent,
    marginTop: 0.5,
  },
  secondaryArea: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6,
    color: colors.inkSecondary,
  },
  compactListCard: {
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6.5,
    overflow: 'hidden',
  },
  listHeader: {
    flexDirection: 'row',
    backgroundColor: colors.cardBlush,
    borderBottomWidth: 0.7,
    borderBottomColor: colors.cardBlushBorder,
    paddingVertical: 5.5,
    paddingHorizontal: 7,
  },
  listRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.55,
    borderBottomColor: colors.borderWarm,
    paddingVertical: 6,
    paddingHorizontal: 7,
    alignItems: 'center',
  },
  listRowLast: {
    flexDirection: 'row',
    paddingVertical: 6,
    paddingHorizontal: 7,
    alignItems: 'center',
  },
  thText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 6.6,
    color: colors.inkPrimary,
  },
  tdText: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 6.9,
    color: colors.inkPrimary,
  },
  tdPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.2,
    color: colors.brandAccent,
  },
  tdMuted: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.1,
    color: colors.inkMuted,
  },
  colConfig: { flex: 1.45, paddingRight: 4 },
  colCarpet: { flex: 1.05, paddingRight: 4 },
  colPrice: { flex: 1.15, paddingRight: 4 },
  colStatus: { flex: 0.7, alignItems: 'flex-end' },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    marginTop: 7,
  },
  footerNoteText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.2,
    color: colors.inkMuted,
    lineHeight: 1.28,
  },
});

function chunkList<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

const MOBILE_IMAGE_VARIANTS_PER_PAGE = 3;
const MOBILE_TABLE_VARIANTS_PER_PAGE = 12;

type MobileFloorPlanPageSpec =
  | { readonly mode: 'images'; readonly items: readonly ProjectFloorPlanVariantView[] }
  | { readonly mode: 'table'; readonly items: readonly ProjectFloorPlanVariantView[]; readonly sectionTitle?: string };

function buildMobileFloorPlanPages(
  variants: readonly ProjectFloorPlanVariantView[]
): MobileFloorPlanPageSpec[] {
  const withImages = variants.filter((v) => v.floorPlanImage !== null);
  const withoutImages = variants.filter((v) => v.floorPlanImage === null);

  const pages: MobileFloorPlanPageSpec[] = [];
  for (const chunk of chunkList(withImages, MOBILE_IMAGE_VARIANTS_PER_PAGE)) {
    pages.push({ mode: 'images', items: chunk });
  }
  for (const chunk of chunkList(withoutImages, MOBILE_TABLE_VARIANTS_PER_PAGE)) {
    pages.push({
      mode: 'table',
      items: chunk,
      sectionTitle: withImages.length > 0 ? 'Additional Configurations (Layout Plans on Request)' : undefined,
    });
  }
  return pages;
}

export interface MobileFloorPlansPagesProps {
  readonly destinations: readonly ProjectFloorPlanDestinationView[];
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Compact Mobile 9:16 Typologies & Floor Plans destination pages linked from
 * Project Profile "View Floor Plans" actions via `#floor-plans-p{seq}`.
 */
export function MobileFloorPlansPages({
  destinations,
  brandLogo,
  portfolioCode,
  versionLabel,
}: MobileFloorPlansPagesProps): React.ReactElement | null {
  if (!destinations.length) return null;

  return (
    <>
      {destinations.map((dest) => {
        const pageSpecs = buildMobileFloorPlanPages(dest.variants);

        return pageSpecs.map((spec, pageIdx) => {
          const isFirstPage = pageIdx === 0;
          const isImagesPage = spec.mode === 'images';
          return (
            <Page
              key={`mobile-fp-${dest.anchorId}-${pageIdx}`}
              size={MOBILE_PAGE_SIZE}
              style={styles.page}
            >
              <PortfolioPageHeader
                brandLogo={brandLogo}
                sectionLabel="Floor Plans"
                subtitle={versionLabel}
                variant="mobile"
                compact
              />

              <View
                id={isFirstPage ? dest.anchorId : undefined}
                style={styles.titleHeader}
                wrap={false}
              >
                <View style={styles.titleHeaderLeft}>
                  <Text style={styles.eyebrow}>
                    {isImagesPage ? 'FLOOR PLANS & TYPOLOGIES' : 'TYPOLOGY BREAKDOWN'}
                  </Text>
                  <Text style={styles.title}>
                    {dest.projectTitle}
                    {!isFirstPage ? ` (${pageIdx + 1}/${pageSpecs.length})` : ''}
                  </Text>
                  {dest.locationLine ? (
                    <Text style={styles.subtitle}>{dest.locationLine}</Text>
                  ) : null}
                </View>

                <Link src={`#${dest.returnAnchorId}`} style={styles.returnLink}>
                  <View style={styles.returnChip}>
                    <Text style={styles.returnChipText}>Project Profile</Text>
                  </View>
                </Link>
              </View>

              {isFirstPage && dest.typologyGroups.length > 0 ? (
                <View style={styles.summaryStrip} wrap={false}>
                  {dest.typologyGroups.slice(0, 6).map((group) => (
                    <View key={`msum-${group.groupKey}`} style={styles.summaryChip}>
                      <Text style={styles.summaryChipTitle}>{group.label}</Text>
                      <Text style={styles.summaryChipMeta}>
                        {group.carpetAreaRangeLabel}
                      </Text>
                      <Text style={styles.summaryChipPrice}>
                        {group.priceRangeLabel}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {isImagesPage ? (
                <View>
                  {spec.items.map((variant: ProjectFloorPlanVariantView, idx: number) => {
                    const availStyle = AVAILABILITY_STYLES[variant.availabilityTone];
                    const secondaryArea = variant.superBuiltUpAreaLabel
                      ? `SBUA: ${variant.superBuiltUpAreaLabel}`
                      : variant.builtUpAreaLabel
                        ? `Built-Up: ${variant.builtUpAreaLabel}`
                        : null;
                    return (
                      <View
                        key={`mfp-card-${variant.configId}-${idx}`}
                        style={styles.variantCard}
                        wrap={false}
                      >
                        <View style={styles.variantTopRow}>
                          <Text style={styles.variantName}>{variant.variantLabel}</Text>
                          {variant.availabilityLabel ? (
                            <View
                              style={[
                                styles.availPill,
                                { backgroundColor: availStyle.bg },
                              ]}
                            >
                              <Text
                                style={[styles.availText, { color: availStyle.fg }]}
                              >
                                {variant.availabilityLabel}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.cardBodyRow}>
                          <View style={styles.planThumbWrap}>
                            <PortfolioPhotoFrame
                              image={variant.floorPlanImage}
                              height={92}
                              width={132}
                              borderRadius={4.5}
                              objectFit="contain"
                            />
                          </View>

                          <View style={styles.cardMetricsCol}>
                            <View>
                              <Text style={styles.metricLabel}>Carpet Area</Text>
                              <Text style={styles.metricVal}>
                                {variant.carpetAreaLabel ?? 'On request'}
                              </Text>
                              {secondaryArea ? (
                                <Text style={styles.secondaryArea}>{secondaryArea}</Text>
                              ) : null}
                            </View>
                            <View>
                              <Text style={styles.metricLabel}>Indicative Price</Text>
                              <Text style={styles.priceVal}>{variant.priceLabel}</Text>
                              {variant.priceBasisLabel ? (
                                <Text style={styles.secondaryArea}>
                                  {variant.priceBasisLabel}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View>
                  {spec.sectionTitle ? (
                    <Text
                      style={{
                        fontFamily: fonts.display,
                        fontWeight: 600,
                        fontSize: 7.4,
                        color: colors.inkSecondary,
                        marginBottom: 5,
                      }}
                    >
                      {spec.sectionTitle}
                    </Text>
                  ) : null}
                  <View style={styles.compactListCard}>
                    <View style={styles.listHeader} wrap={false}>
                      <View style={styles.colConfig}>
                        <Text style={styles.thText}>Configuration</Text>
                      </View>
                      <View style={styles.colCarpet}>
                        <Text style={styles.thText}>Carpet Area</Text>
                      </View>
                      <View style={styles.colPrice}>
                        <Text style={styles.thText}>Price</Text>
                      </View>
                      <View style={styles.colStatus}>
                        <Text style={styles.thText}>Status</Text>
                      </View>
                    </View>

                    {spec.items.map((variant, idx) => {
                      const isLast = idx === spec.items.length - 1;
                      const availStyle = AVAILABILITY_STYLES[variant.availabilityTone];
                      return (
                        <View
                          key={`mfp-row-${variant.configId}-${idx}`}
                          style={isLast ? styles.listRowLast : styles.listRow}
                          wrap={false}
                        >
                          <View style={styles.colConfig}>
                            <Text style={styles.tdText}>{variant.variantLabel}</Text>
                          </View>
                          <View style={styles.colCarpet}>
                            <Text style={styles.tdText}>
                              {variant.carpetAreaLabel ?? 'On request'}
                            </Text>
                          </View>
                          <View style={styles.colPrice}>
                            <Text style={styles.tdPrice}>{variant.priceLabel}</Text>
                            {variant.priceBasisLabel ? (
                              <Text style={styles.tdMuted}>
                                {variant.priceBasisLabel}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.colStatus}>
                            {variant.availabilityLabel ? (
                              <View
                                style={[
                                  styles.availPill,
                                  { backgroundColor: availStyle.bg },
                                ]}
                              >
                                <Text
                                  style={[styles.availText, { color: availStyle.fg }]}
                                >
                                  {variant.availabilityLabel}
                                </Text>
                              </View>
                            ) : (
                              <Text style={styles.tdMuted}>—</Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={styles.footerNote} wrap={false}>
                <PortfolioPdfIcon
                  name="info"
                  size={9.5}
                  color={colors.brandAccent}
                  strokeWidth={1.6}
                />
                <Text style={styles.footerNoteText}>
                  Floor plans and typology figures are indicative and subject to unit availability.
                </Text>
              </View>

              <PortfolioPageFooter
                portfolioCode={portfolioCode}
                versionLabel={versionLabel}
                variant="mobile"
              />
            </Page>
          );
        });
      })}
    </>
  );
}
