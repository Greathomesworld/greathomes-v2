import React from 'react';
import { Document } from '@react-pdf/renderer';
import type { DocumentProps } from '@react-pdf/renderer';
import {
  GENERATOR_VERSION,
  PORTFOLIO_PDF_TEMPLATE_VERSIONS,
  type PortfolioPdfRenderModel,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import { preparePortfolioEditorialContent } from '@/src/domain/portfolios/pdf/preparePortfolioEditorialContent';
import { DesktopComparisonPages } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopComparisonPages';
import { DesktopCoverPage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopCoverPage';
import { DesktopFloorPlansPages } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopFloorPlansPages';
import { DesktopNextStepsPage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopNextStepsPage';
import { DesktopProjectProfilePages } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopProjectProfilePages';
import { DesktopRecommendationsPage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopRecommendationsPage';
import { DesktopRentalProfilePage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopRentalProfilePage';
import { DesktopRequirementsPage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopRequirementsPage';
import { DesktopResaleProfilePage } from '@/src/domain/portfolios/pdf/templates/desktop/DesktopResaleProfilePage';

export interface DesktopPortfolioDocumentProps {
  readonly model: PortfolioPdfRenderModel;
}

/**
 * Print-ready A4 Portrait Great Homes Property Portfolio PDF Document.
 * Uses the read-only prepared content model derived from frozen Stage 2 snapshots
 * and Stage 3 processed property photography.
 */
export function DesktopPortfolioDocument({
  model,
}: DesktopPortfolioDocumentProps): React.ReactElement<DocumentProps> {
  const prepared = preparePortfolioEditorialContent(model);

  return (
    <Document
      title={prepared.documentTitle}
      author="Great Homes Advisory"
      subject="Curated Property Portfolio (Desktop A4 Edition)"
      creator={model.generatorVersion || GENERATOR_VERSION}
      producer={PORTFOLIO_PDF_TEMPLATE_VERSIONS.DESKTOP_A4}
    >
      <DesktopCoverPage cover={prepared.cover} />

      <DesktopRequirementsPage
        requirements={prepared.requirements}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      {prepared.properties.map((property) => {
        if (property.itemType === 'PROJECT') {
          return (
            <DesktopProjectProfilePages
              key={`desktop-proj-${property.sequenceNumber}`}
              project={property}
              brandLogo={prepared.brandLogo}
              portfolioCode={prepared.portfolioCode}
              versionLabel={prepared.versionLabel}
            />
          );
        }
        if (property.itemType === 'RESALE_LISTING') {
          return (
            <DesktopResaleProfilePage
              key={`desktop-resale-${property.sequenceNumber}`}
              resale={property}
              brandLogo={prepared.brandLogo}
              portfolioCode={prepared.portfolioCode}
              versionLabel={prepared.versionLabel}
            />
          );
        }
        return (
          <DesktopRentalProfilePage
            key={`desktop-rental-${property.sequenceNumber}`}
            rental={property}
            brandLogo={prepared.brandLogo}
            portfolioCode={prepared.portfolioCode}
            versionLabel={prepared.versionLabel}
          />
        );
      })}

      {prepared.includeFloorPlanPages && prepared.floorPlanDestinations.length > 0 ? (
        <DesktopFloorPlansPages
          destinations={prepared.floorPlanDestinations}
          brandLogo={prepared.brandLogo}
          portfolioCode={prepared.portfolioCode}
          versionLabel={prepared.versionLabel}
        />
      ) : null}

      <DesktopComparisonPages
        comparison={prepared.comparison}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      <DesktopRecommendationsPage
        closing={prepared.closing}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />

      <DesktopNextStepsPage
        closing={prepared.closing}
        brandLogo={prepared.brandLogo}
        portfolioCode={prepared.portfolioCode}
        versionLabel={prepared.versionLabel}
      />
    </Document>
  );
}

export function buildDesktopPortfolioDocument(
  model: PortfolioPdfRenderModel
): React.ReactElement<DocumentProps> {
  return DesktopPortfolioDocument({ model });
}
