import React from 'react';
import type { DocumentProps } from '@react-pdf/renderer';
import type {
  PortfolioPdfLayoutFormat,
  PortfolioPdfRenderModel,
} from '@/src/domain/portfolios/pdf/portfolioPdfTypes';
import {
  DesktopPortfolioDocument,
  buildDesktopPortfolioDocument,
} from '@/src/domain/portfolios/pdf/templates/desktop/DesktopPortfolioDocument';
import {
  MobilePortfolioDocument,
  buildMobilePortfolioDocument,
} from '@/src/domain/portfolios/pdf/templates/mobile/MobilePortfolioDocument';

export interface PortfolioEditorialDocumentProps {
  readonly model: PortfolioPdfRenderModel;
  readonly format?: PortfolioPdfLayoutFormat;
}

/**
 * Dual-format Great Homes Property Portfolio PDF Document dispatcher.
 * Renders two independently optimised visual layouts from the exact same frozen
 * Stage 2 portfolio snapshot and Stage 3 processed property images:
 *
 * - `DESKTOP_A4`: Print-ready A4 Portrait editorial layout (210 x 297 mm).
 * - `MOBILE_9_16`: Phone-first 9:16 portrait layout (360 x 640 pt).
 */
export function PortfolioEditorialDocument({
  model,
  format = 'DESKTOP_A4',
}: PortfolioEditorialDocumentProps): React.ReactElement<DocumentProps> {
  if (format === 'MOBILE_9_16') {
    return <MobilePortfolioDocument model={model} />;
  }
  return <DesktopPortfolioDocument model={model} />;
}

export function buildPortfolioEditorialDocument(
  model: PortfolioPdfRenderModel,
  format: PortfolioPdfLayoutFormat = 'DESKTOP_A4'
): React.ReactElement<DocumentProps> {
  return format === 'MOBILE_9_16'
    ? buildMobilePortfolioDocument(model)
    : buildDesktopPortfolioDocument(model);
}

export {
  DesktopPortfolioDocument,
  MobilePortfolioDocument,
  buildDesktopPortfolioDocument,
  buildMobilePortfolioDocument,
};
