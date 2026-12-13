import { StyleSheet } from '@react-pdf/renderer';
import { PORTFOLIO_PDF_THEME } from '@/src/domain/portfolios/pdf/portfolioPdfTheme';

const { colors, fonts, mobilePage } = PORTFOLIO_PDF_THEME;

export const MOBILE_PAGE_SIZE: [number, number] = [mobilePage.widthPt, mobilePage.heightPt];

export const mobilePdfStyles = StyleSheet.create({
  page: {
    backgroundColor: colors.paperWhite,
    paddingTop: mobilePage.margin.top,
    paddingRight: mobilePage.margin.right,
    paddingBottom: mobilePage.margin.bottom,
    paddingLeft: mobilePage.margin.left,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
  },
  coverPage: {
    backgroundColor: colors.paperWhite,
    paddingTop: 18,
    paddingRight: 18,
    paddingBottom: 16,
    paddingLeft: 18,
    fontFamily: fonts.body,
    color: colors.inkPrimary,
    position: 'relative',
  },
  pageTitle: {
    fontFamily: fonts.editorial,
    fontWeight: 400,
    fontSize: 18.5,
    color: colors.inkPrimary,
    lineHeight: 1.15,
  },
  pageSubtitle: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.4,
    color: colors.inkSecondary,
    marginTop: 3,
    lineHeight: 1.38,
  },
  sectionHeading: {
    fontFamily: fonts.display,
    fontWeight: 700,
    fontSize: 9.8,
    color: colors.inkPrimary,
    marginBottom: 6,
  },
  bodyText: {
    fontFamily: fonts.body,
    fontWeight: 400,
    fontSize: 8.3,
    color: colors.inkSecondary,
    lineHeight: 1.42,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 5,
  },
  badgeRowRight: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 4,
  },
  blushCard: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.65,
    borderColor: colors.cardBlushBorder,
    borderRadius: 6.5,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  specGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 7,
    columnGap: 10,
  },
  specItemHalf: {
    width: '47.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6.5,
  },
  specText: {
    flex: 1,
    fontFamily: fonts.body,
    fontWeight: 500,
    fontSize: 8.1,
    color: colors.inkPrimary,
    lineHeight: 1.28,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  chip: {
    backgroundColor: colors.cardBlush,
    borderWidth: 0.6,
    borderColor: colors.cardBlushBorder,
    borderRadius: 4,
    paddingVertical: 3.5,
    paddingHorizontal: 8,
    fontFamily: fonts.display,
    fontWeight: 600,
    fontSize: 7.5,
    color: colors.inkPrimary,
  },
});
