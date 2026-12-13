import React from 'react';
import { Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';
import type { ResolvedPdfImage } from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import type {
  ProjectFloorPlanDestinationView,
  ProjectFloorPlanVariantView,
  TypologyAvailabilityTone,
} from '@/src/domain/portfolios/pdf/portfolioTypologySummary';
import {
  PortfolioPageFooter,
  PortfolioPageHeader,
  PortfolioPhotoFrame,
} from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfChrome';
import { PortfolioPdfIcon } from '@/src/domain/portfolios/pdf/templates/shared/PortfolioPdfIcons';

const { colors, fonts, page } = PORTFOLIO_PDF_THEME;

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
    paddingTop: 22,
    paddingRight: page.margin.right,
    paddingBottom: 42,
    paddingLeft: page.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  titleHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  titleHeaderLeft: {
    flex: 1,
  },
  returnLink: {
    textDecoration: 'none',
    marginTop: 4,
    flexShrink: 0,
  },
  returnChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.paperWarm,
    borderWidth: 0.65,
    borderColor: colors.borderWarm,
    borderRadius: 6,
    paddingVertical: 4.5,
    paddingHorizontal: 8,
  },
  returnChipText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7.2,
    color: colors.inkSecondary,
  },
  eyebrow: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.8,
    color: colors.brandAccent,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 2,
  },
  title: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 19,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.4,
    color: colors.inkSecondary,
    marginTop: 2,
  },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    paddingVertical: 7,
    paddingHorizontal: 9,
    marginBottom: 11,
  },
  summaryChip: {
    backgroundColor: colors.paperWhite,
    borderWidth: 0.6,
    borderColor: colors.borderWarm,
    borderRadius: 5,
    paddingVertical: 4.5,
    paddingHorizontal: 8,
    minWidth: 112,
  },
  summaryChipTitle: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.6,
    color: colors.inkPrimary,
  },
  summaryChipMeta: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  summaryChipPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.8,
    color: colors.brandAccent,
    marginTop: 1,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  variantCard: {
    width: '48.8%',
    backgroundColor: colors.paperWhite,
    borderWidth: 0.7,
    borderColor: colors.borderWarm,
    borderRadius: 7,
    padding: 8.5,
  },
  variantTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 5,
  },
  variantName: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9,
    color: colors.inkPrimary,
  },
  availPill: {
    paddingVertical: 1.8,
    paddingHorizontal: 5.5,
    borderRadius: 7,
  },
  availText: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 6.4,
  },
  planCaption: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.9,
    color: colors.inkMuted,
    marginTop: 4,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 6,
    paddingTop: 5.5,
    borderTopWidth: 0.55,
    borderTopColor: colors.borderWarm,
  },
  areaCol: {
    flex: 1,
  },
  metricLabel: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkMuted,
  },
  metricVal: {
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 8.2,
    color: colors.inkPrimary,
    marginTop: 1,
  },
  secondaryArea: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.6,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  priceCol: {
    alignItems: 'flex-end',
  },
  priceVal: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.2,
    color: colors.brandAccent,
  },
  priceBasis: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 6.4,
    color: colors.inkMuted,
    marginTop: 1,
  },
  /* Compact table layout when no floor-plan images exist */
  tableWrap: {
    borderWidth: 0.7,
    borderColor: colors.cardBlushBorder,
    borderRadius: 7,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: colors.cardBlush,
    borderBottomWidth: 0.8,
    borderBottomColor: colors.cardBlushBorder,
    paddingVertical: 7,
    paddingHorizontal: 9,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.6,
    borderBottomColor: colors.borderWarm,
    paddingVertical: 7.5,
    paddingHorizontal: 9,
    alignItems: 'center',
  },
  tableRowLast: {
    flexDirection: 'row',
    paddingVertical: 7.5,
    paddingHorizontal: 9,
    alignItems: 'center',
  },
  thText: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 7.5,
    color: colors.inkPrimary,
  },
  tdText: {
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 7.8,
    color: colors.inkPrimary,
  },
  tdMuted: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.2,
    color: colors.inkSecondary,
  },
  tdPrice: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 8.2,
    color: colors.brandAccent,
  },
  colConfig: { flex: 1.55, paddingRight: 6 },
  colCarpet: { flex: 1.05, paddingRight: 6 },
  colOtherArea: { flex: 1.05, paddingRight: 6 },
  colPrice: { flex: 1.15, paddingRight: 6 },
  colStatus: { flex: 0.75, alignItems: 'flex-end' },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 10,
  },
  footerNoteText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 7.1,
    color: colors.inkMuted,
    lineHeight: 1.32,
  },
});

function chunkList<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

const VARIANTS_WITH_IMAGES_PER_PAGE = 4;
const VARIANTS_TABLE_ONLY_PER_PAGE = 12;

type DesktopFloorPlanPageSpec =
  | { readonly mode: 'images'; readonly items: readonly ProjectFloorPlanVariantView[] }
  | { readonly mode: 'table'; readonly items: readonly ProjectFloorPlanVariantView[]; readonly sectionTitle?: string };

function buildDesktopFloorPlanPages(
  variants: readonly ProjectFloorPlanVariantView[]
): DesktopFloorPlanPageSpec[] {
  const withImages = variants.filter((v) => v.floorPlanImage !== null);
  const withoutImages = variants.filter((v) => v.floorPlanImage === null);

  const pages: DesktopFloorPlanPageSpec[] = [];
  for (const chunk of chunkList(withImages, VARIANTS_WITH_IMAGES_PER_PAGE)) {
    pages.push({ mode: 'images', items: chunk });
  }
  for (const chunk of chunkList(withoutImages, VARIANTS_TABLE_ONLY_PER_PAGE)) {
    pages.push({
      mode: 'table',
      items: chunk,
      sectionTitle: withImages.length > 0 ? 'Additional Configurations (Layout Plans on Request)' : undefined,
    });
  }
  return pages;
}

export interface DesktopFloorPlansPagesProps {
  readonly destinations: readonly ProjectFloorPlanDestinationView[];
  readonly brandLogo: ResolvedPdfImage | null;
  readonly portfolioCode: string | null;
  readonly versionLabel: string;
}

/**
 * Compact Typologies & Floor Plans destination section linked internally from
 * Project Profile "View Floor Plans" actions via `#floor-plans-p{seq}`.
 * Renders image cards strictly for configurations with actual floor-plan media,
 * and groups remaining configurations into a compact typology table (zero empty placeholder boxes).
 */
export function DesktopFloorPlansPages({
  destinations,
  brandLogo,
  portfolioCode,
  versionLabel,
}: DesktopFloorPlansPagesProps): React.ReactElement | null {
  if (!destinations.length) return null;

  return (
    <>
      {destinations.map((dest) => {
        const pageSpecs = buildDesktopFloorPlanPages(dest.variants);

        return pageSpecs.map((spec, pageIdx) => {
          const isFirstPage = pageIdx === 0;
          const isImagesPage = spec.mode === 'images';
          return (
            <Page
              key={`desktop-fp-${dest.anchorId}-${pageIdx}`}
              size={page.format}
              orientation={page.orientation}
              style={styles.page}
            >
              <PortfolioPageHeader
                brandLogo={brandLogo}
                sectionLabel="Typologies & Floor Plans"
                subtitle={[portfolioCode, versionLabel].filter(Boolean).join(' · ')}
                variant="desktop"
                compact
              />

              {/* Internal PDF anchor destination for `#floor-plans-p{seq}` */}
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
                    {!isFirstPage ? ` (Continued ${pageIdx + 1}/${pageSpecs.length})` : ''}
                  </Text>
                  {dest.locationLine ? (
                    <Text style={styles.subtitle}>{dest.locationLine}</Text>
                  ) : null}
                </View>

                <Link src={`#${dest.returnAnchorId}`} style={styles.returnLink}>
                  <View style={styles.returnChip}>
                    <Text style={styles.returnChipText}>Back to Project Profile</Text>
                  </View>
                </Link>
              </View>

              {isFirstPage && dest.typologyGroups.length > 0 ? (
                <View style={styles.summaryStrip} wrap={false}>
                  {dest.typologyGroups.slice(0, 6).map((group) => (
                    <View key={`sum-${group.groupKey}`} style={styles.summaryChip}>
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
                <View style={styles.cardsGrid}>
                  {spec.items.map((variant: ProjectFloorPlanVariantView, idx: number) => {
                    const availStyle = AVAILABILITY_STYLES[variant.availabilityTone];
                    const secondaryArea = variant.superBuiltUpAreaLabel
                      ? `Super Built-Up: ${variant.superBuiltUpAreaLabel}`
                      : variant.builtUpAreaLabel
                        ? `Built-Up: ${variant.builtUpAreaLabel}`
                        : null;
                    return (
                      <View
                        key={`fp-card-${variant.configId}-${idx}`}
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

                        <PortfolioPhotoFrame
                          image={variant.floorPlanImage}
                          height={152}
                          borderRadius={5}
                          objectFit="contain"
                        />

                        {variant.floorPlanCaption ? (
                          <Text style={styles.planCaption}>
                            {variant.floorPlanCaption}
                          </Text>
                        ) : null}

                        <View style={styles.metricsRow}>
                          <View style={styles.areaCol}>
                            <Text style={styles.metricLabel}>Carpet Area</Text>
                            <Text style={styles.metricVal}>
                              {variant.carpetAreaLabel ?? 'On request'}
                            </Text>
                            {secondaryArea ? (
                              <Text style={styles.secondaryArea}>{secondaryArea}</Text>
                            ) : null}
                          </View>
                          <View style={styles.priceCol}>
                            <Text style={styles.metricLabel}>Indicative Price</Text>
                            <Text style={styles.priceVal}>{variant.priceLabel}</Text>
                            {variant.priceBasisLabel ? (
                              <Text style={styles.priceBasis}>
                                {variant.priceBasisLabel}
                              </Text>
                            ) : null}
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
                        fontSize: 8.6,
                        color: colors.inkSecondary,
                        marginBottom: 6,
                      }}
                    >
                      {spec.sectionTitle}
                    </Text>
                  ) : null}
                  <View style={styles.tableWrap}>
                    <View style={styles.tableHeader} wrap={false}>
                      <View style={styles.colConfig}>
                        <Text style={styles.thText}>Configuration</Text>
                      </View>
                      <View style={styles.colCarpet}>
                        <Text style={styles.thText}>Carpet Area</Text>
                      </View>
                      <View style={styles.colOtherArea}>
                        <Text style={styles.thText}>Built-Up / SBUA</Text>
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
                      const otherArea =
                        variant.superBuiltUpAreaLabel ??
                        variant.builtUpAreaLabel ??
                        '—';
                      return (
                        <View
                          key={`fp-row-${variant.configId}-${idx}`}
                          style={isLast ? styles.tableRowLast : styles.tableRow}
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
                          <View style={styles.colOtherArea}>
                            <Text style={styles.tdMuted}>{otherArea}</Text>
                          </View>
                          <View style={styles.colPrice}>
                            <Text style={styles.tdPrice}>{variant.priceLabel}</Text>
                            {variant.priceBasisLabel ? (
                              <Text style={styles.priceBasis}>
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
                  size={11}
                  color={colors.brandAccent}
                  strokeWidth={1.6}
                />
                <Text style={styles.footerNoteText}>
                  Floor plans and typology figures are indicative and subject to final developer allotment and unit availability.
                </Text>
              </View>

              <PortfolioPageFooter
                portfolioCode={portfolioCode}
                versionLabel={versionLabel}
                variant="desktop"
              />
            </Page>
          );
        });
      })}
    </>
  );
}
