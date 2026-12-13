import React from 'react';
import { Document } from '@react-pdf/renderer';
import type { DocumentProps } from '@react-pdf/renderer';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
  type PortfolioPdfRenderModel,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import { preparePortfolioEditorialContent } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { MobileComparisonPages } from '@/src/domain/portfolios/pdf/templates/mobile/MobileComparisonPages';
import { MobileCoverPage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileCoverPage';
import { MobileFloorPlansPages } from '@/src/domain/portfolios/pdf/templates/mobile/MobileFloorPlansPages';
import { MobileNextStepsPage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileNextStepsPage';
import { MobileProjectProfilePages } from '@/src/domain/portfolios/pdf/templates/mobile/MobileProjectProfilePages';
import { MobileRecommendationsPage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileRecommendationsPage';
import { MobileRentalProfilePage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileRentalProfilePage';
import { MobileRequirementsPage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileRequirementsPage';
import { MobileResaleProfilePage } from '@/src/domain/portfolios/pdf/templates/mobile/MobileResaleProfilePage';

export interface MobilePortfolioDocumentProps {
  readonly model: PortfolioPdfRenderModel;
}

/**
 * Phone-first 9:16 Portrait Great Homes Property Portfolio PDF Document (360 x 640 pt).
 * Independently laid out from the Desktop A4 edition while consuming the exact same
 * frozen Stage 2 snapshot and Stage 3 processed property images.
 */
export function MobilePortfolioDocument({
  model,
}: MobilePortfolioDocumentProps): React.ReactElement<DocumentProps> {
  const prepared = preparePortfolioEditorialContent(model);

  return (
    <Document
      title={`${prepared.documentTitle} (Mobile)`}
      author="Great Homes Advisory"
      subject="Curated Property Portfolio (Mobile 9:16 Edition)"
      creator={model.generatorVersion || GENERATOR_VERSION}
      producer={PORTFOLIO_PDF_TEMPLATE_VERSIONS.MOBILE_9_16}
    >
      <MobileCoverPage cover={prepared.cover} />

      <MobileRequirementsPage
        requirements={prepared.requirements}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      {prepared.properties.map((property) => {
        if (property.itemType === 'PROJECT') {
          return (
            <MobileProjectProfilePages
              key={`mobile-proj-${property.sequenceNumber}`}
              project={property}
              brandLogo={prepared.brandLogo}
              portfolioCode={prepared.portfolioCode}
              versionLabel={prepared.versionLabel}
            />
          );
        }
        if (property.itemType === 'RESALE_LISTING') {
          return (
            <MobileResaleProfilePage
              key={`mobile-resale-${property.sequenceNumber}`}
              resale={property}
              brandLogo={prepared.brandLogo}
              portfolioCode={prepared.portfolioCode}
              versionLabel={prepared.versionLabel}
            />
          );
        }
        return (
          <MobileRentalProfilePage
            key={`mobile-rental-${property.sequenceNumber}`}
            rental={property}
            brandLogo={prepared.brandLogo}
            portfolioCode={prepared.portfolioCode}
            versionLabel={prepared.versionLabel}
          />
        );
      })}

      {prepared.includeFloorPlanPages && prepared.floorPlanDestinations.length > 0 ? (
        <MobileFloorPlansPages
          destinations={prepared.floorPlanDestinations}
          brandLogo={prepared.brandLogo}
          portfolioCode={prepared.portfolioCode}
          versionLabel={prepared.versionLabel}
        />
      ) : null}

      <MobileComparisonPages
        comparison={prepared.comparison}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      <MobileRecommendationsPage
        closing={prepared.closing}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      <MobileNextStepsPage
        closing={prepared.closing}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />
    </Document>
  );
}

export function buildMobilePortfolioDocument(
  model: PortfolioPdfRenderModel
): React.ReactElement<DocumentProps> {
  return MobilePortfolioDocument({ model });
}
