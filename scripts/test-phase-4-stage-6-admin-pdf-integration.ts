/**
 * Phase 4, Stage 6 — Admin Integration & UI/Integration Automated Test Suite
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  PortfolioDetailDto,
  PortfolioVersionSummaryDto,
} from '@/src/domain/portfolios/dto/portfolioDto';
import {
  PortfolioPdfClientError,
  downloadPortfolioVersionPdf,
  evaluatePortfolioPdfReadiness,
  extractDownloadFilenameFromHeader,
  findActiveGeneratingVersion,
  formatPdfFileSize,
  formatPdfFloorPlanOptionLabel,
  formatPdfFormatDisplayLabel,
  formatPdfPageCount,
  generateExistingVersionPdf,
  generatePortfolioPdf,
  isPdfVersionDownloadable,
  mapPortfolioPdfErrorMessage,
  resolvePdfFormatChoiceFromTemplateVersion,
  sortPortfolioVersionsReverseChronological,
} from '@/src/components/admin/portfolios/portfolioPdfClient';
import { PortfolioGeneratePdfModal } from '@/src/components/admin/portfolios/PortfolioGeneratePdfModal';
import { PortfolioPdfHistoryDrawer } from '@/src/components/admin/portfolios/PortfolioPdfHistoryDrawer';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err?.message || String(err) });
    console.error(`  FAIL  ${name}\n        ${err?.stack || err}`);
  }
}

function makeSyntheticPortfolio(overrides: Partial<PortfolioDetailDto> = {}): PortfolioDetailDto {
  const now = '2026-12-12T10:00:00.000Z';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    portfolioCode: 'PF-SYNTH-601',
    clientId: '22222222-2222-4222-8222-222222222222',
    clientName: 'Synthetic Client',
    title: 'East Pune Curated Shortlist',
    subtitle: '3 BHK Residences',
    status: 'DRAFT',
    ownerStaffId: '33333333-3333-4333-8333-333333333333',
    ownerStaffName: 'Synthetic Advisor',
    assignedStaffId: '33333333-3333-4333-8333-333333333333',
    assignedStaffName: 'Synthetic Advisor',
    itemCount: 3,
    latestVersionNumber: 0,
    showComparisonMatrix: true,
    defaultShareExpiryDays: 30,
    defaultBrochureExpiryDays: 30,
    lastGeneratedAt: null,
    lastSharedAt: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    advisorIntroNote: null,
    advisorNameOverride: null,
    advisorRoleOverride: null,
    advisorPhoneOverride: null,
    advisorWhatsappOverride: null,
    advisorEmailOverride: null,
    client: null,
    items: [],
    versions: [],
    ...overrides,
  };
}

function makeSyntheticVersion(
  overrides: Partial<PortfolioVersionSummaryDto> = {}
): PortfolioVersionSummaryDto {
  const now = '2026-12-12T10:30:00.000Z';
  return {
    id: '44444444-4444-4444-8444-444444444444',
    portfolioId: '11111111-1111-4111-8111-111111111111',
    versionNumber: 1,
    versionStatus: 'READY',
    itemCount: 3,
    shareExpiryDays: 30,
    brochureAccessExpiryDays: 30,
    includeFloorPlanPages: false,
    pdfFilename: 'GreatHomes-PF-SYNTH-601-v1-desktop.pdf',
    pdfFileSizeBytes: 214_500,
    pdfPageCount: 6,
    templateVersion: 'portfolio-editorial-desktop-a4-v1',
    generatorVersion: 'react-pdf-v4',
    failureReason: null,
    generationStartedAt: '2026-12-12T10:29:50.000Z',
    generationCompletedAt: now,
    supersededAt: null,
    generatedByStaffId: '33333333-3333-4333-8333-333333333333',
    generatedByStaffName: 'Synthetic Advisor',
    generatedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function main() {
  console.log('\n=== Phase 4, Stage 6: Admin PDF Integration Test Suite ===\n');

  await runTest('1. Format mapping resolves Desktop A4, Mobile 9:16, and null cleanly', () => {
    assert.equal(
      resolvePdfFormatChoiceFromTemplateVersion('portfolio-editorial-desktop-a4-v1'),
      'desktop'
    );
    assert.equal(
      resolvePdfFormatChoiceFromTemplateVersion('portfolio-editorial-mobile-9x16-v1'),
      'mobile'
    );
    assert.equal(formatPdfFormatDisplayLabel('portfolio-editorial-desktop-a4-v1'), 'Desktop A4');
    assert.equal(formatPdfFormatDisplayLabel('portfolio-editorial-mobile-9x16-v1'), 'Mobile 9:16');
    assert.equal(formatPdfFormatDisplayLabel('desktop'), 'Desktop A4');
    assert.equal(formatPdfFormatDisplayLabel('mobile'), 'Mobile 9:16');
    assert.equal(formatPdfFormatDisplayLabel(null), null);
    assert.equal(formatPdfFormatDisplayLabel('legacy-v0'), null);
  });

  await runTest('2. Metadata formatters format sizes/pages accurately and never invent missing values', () => {
    assert.equal(formatPdfFileSize(512), '512 B');
    assert.equal(formatPdfFileSize(214_500), '209.5 KB');
    assert.equal(formatPdfFileSize(2_621_440), '2.50 MB');
    assert.equal(formatPdfFileSize(null), '—');
    assert.equal(formatPdfFileSize(0), '—');
    assert.equal(formatPdfPageCount(1), '1 page');
    assert.equal(formatPdfPageCount(7), '7 pages');
    assert.equal(formatPdfPageCount(null), '—');
    assert.equal(formatPdfPageCount(0), '—');
  });

  await runTest('3. Readiness rules enforce RBAC, archived state, itemCount > 0, active generation, and unsaved edits', () => {
    const basePortfolio = makeSyntheticPortfolio({ status: 'DRAFT', itemCount: 2 });

    const unauthorized = evaluatePortfolioPdfReadiness({
      portfolio: basePortfolio,
      versions: [],
      canPublish: false,
    });
    assert.equal(unauthorized.canOpenDialog, false);
    assert.equal(unauthorized.canSubmit, false);

    const archived = evaluatePortfolioPdfReadiness({
      portfolio: makeSyntheticPortfolio({ status: 'ARCHIVED', itemCount: 2 }),
      versions: [],
      canPublish: true,
    });
    assert.equal(archived.canOpenDialog, false);
    assert.match(archived.disabledReason || '', /Archived/i);

    const empty = evaluatePortfolioPdfReadiness({
      portfolio: makeSyntheticPortfolio({ status: 'DRAFT', itemCount: 0 }),
      versions: [],
      canPublish: true,
    });
    assert.equal(empty.canOpenDialog, false);
    assert.match(empty.disabledReason || '', /at least one property/i);

    const activeGen = evaluatePortfolioPdfReadiness({
      portfolio: basePortfolio,
      versions: [makeSyntheticVersion({ versionNumber: 2, versionStatus: 'GENERATING' })],
      canPublish: true,
    });
    assert.equal(activeGen.canOpenDialog, true);
    assert.equal(activeGen.canSubmit, false);
    assert.equal(activeGen.activeGeneratingVersion?.versionNumber, 2);

    const unsaved = evaluatePortfolioPdfReadiness({
      portfolio: basePortfolio,
      versions: [],
      canPublish: true,
      hasUnsavedChanges: true,
    });
    assert.equal(unsaved.canOpenDialog, true);
    assert.equal(unsaved.canSubmit, false);
    assert.equal(unsaved.hasUnsavedChanges, true);

    const ready = evaluatePortfolioPdfReadiness({
      portfolio: basePortfolio,
      versions: [],
      canPublish: true,
      hasUnsavedChanges: false,
    });
    assert.equal(ready.canOpenDialog, true);
    assert.equal(ready.canSubmit, true);
    assert.equal(ready.disabledReason, null);
  });

  await runTest('4. Download eligibility strictly allows ONLY READY versions with valid PDF metadata and portfolio.read', () => {
    const readyVer = makeSyntheticVersion({ versionStatus: 'READY' });
    const generatingVer = makeSyntheticVersion({ versionStatus: 'GENERATING' });
    const failedVer = makeSyntheticVersion({ versionStatus: 'FAILED', failureReason: 'Render failed' });
    const supersededVer = makeSyntheticVersion({ versionStatus: 'SUPERSEDED' });
    const readyMissingMeta = makeSyntheticVersion({
      versionStatus: 'READY',
      pdfFilename: null,
      pdfFileSizeBytes: null,
    });

    assert.equal(isPdfVersionDownloadable(readyVer, true), true);
    assert.equal(isPdfVersionDownloadable(readyVer, false), false);
    assert.equal(isPdfVersionDownloadable(generatingVer, true), false);
    assert.equal(isPdfVersionDownloadable(failedVer, true), false);
    assert.equal(isPdfVersionDownloadable(supersededVer, true), false);
    assert.equal(isPdfVersionDownloadable(readyMissingMeta, true), false);
  });

  await runTest('5. Version list sorts in strict reverse chronological order and finds active GENERATING version', () => {
    const v1 = makeSyntheticVersion({ id: 'v1', versionNumber: 1, versionStatus: 'SUPERSEDED' });
    const v2 = makeSyntheticVersion({ id: 'v2', versionNumber: 2, versionStatus: 'FAILED' });
    const v3 = makeSyntheticVersion({ id: 'v3', versionNumber: 3, versionStatus: 'READY' });
    const v4 = makeSyntheticVersion({ id: 'v4', versionNumber: 4, versionStatus: 'GENERATING' });

    const sorted = sortPortfolioVersionsReverseChronological([v2, v4, v1, v3]);
    assert.deepEqual(
      sorted.map((v) => v.versionNumber),
      [4, 3, 2, 1]
    );
    assert.equal(findActiveGeneratingVersion([v1, v2, v3, v4])?.id, 'v4');
    assert.equal(findActiveGeneratingVersion([v1, v2, v3]), null);
  });

  await runTest('6. Generate Portfolio PDF dialog renders exact title, description, and unselected Desktop/Mobile choices', () => {
    const html = renderToStaticMarkup(
      React.createElement(PortfolioGeneratePdfModal, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        canPublish: true,
        canRead: true,
        hasUnsavedChanges: false,
        onClose: () => undefined,
        onGenerated: () => undefined,
        onRefreshStatus: () => undefined,
        onOpenHistory: () => undefined,
      })
    );

    assert.match(html, /Generate Portfolio PDF/);
    assert.match(html, /Create a client-ready PDF from the saved portfolio\./);
    assert.match(html, /Desktop A4/);
    assert.match(html, /A4 Portrait/);
    assert.match(html, /Mobile 9:16/);
    assert.match(html, /Phone-friendly portrait format/);
    const checkedMatches = html.match(/aria-checked="true"/g) || [];
    const uncheckedMatches = html.match(/aria-checked="false"/g) || [];
    assert.equal(checkedMatches.length, 0);
    assert.equal(uncheckedMatches.length, 2);
    assert.match(html, /Cancel/);
    assert.match(html, /data-testid="generate-pdf-submit-button"/);
  });

  await runTest('7. Generate Portfolio PDF dialog renders unsaved changes guard and active generation conflict cleanly', () => {
    const unsavedHtml = renderToStaticMarkup(
      React.createElement(PortfolioGeneratePdfModal, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        canPublish: true,
        canRead: true,
        hasUnsavedChanges: true,
        unsavedAreas: ['Overview & Settings'],
        onClose: () => undefined,
        onNavigateToUnsaved: () => undefined,
        onGenerated: () => undefined,
        onRefreshStatus: () => undefined,
        onOpenHistory: () => undefined,
      })
    );
    assert.match(unsavedHtml, /Unsaved changes detected/);
    assert.match(unsavedHtml, /Overview &amp; Settings/);
    assert.match(unsavedHtml, /Go Back &amp; Save Changes/);

    const conflictHtml = renderToStaticMarkup(
      React.createElement(PortfolioGeneratePdfModal, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [makeSyntheticVersion({ versionNumber: 3, versionStatus: 'GENERATING' })],
        canPublish: true,
        canRead: true,
        hasUnsavedChanges: false,
        onClose: () => undefined,
        onGenerated: () => undefined,
        onRefreshStatus: () => undefined,
        onOpenHistory: () => undefined,
      })
    );
    assert.match(conflictHtml, /Version v3 is currently generating/);
    assert.match(conflictHtml, /Refresh Status/);
  });

  await runTest('8. PDF History empty state renders exact approved copy and respects publish permission', () => {
    const authorizedEmptyHtml = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        loading: false,
        error: null,
        canPublish: true,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );
    assert.match(authorizedEmptyHtml, /No PDFs generated yet\./);
    assert.match(
      authorizedEmptyHtml,
      /Generate a Desktop or Mobile PDF to create the first client-ready portfolio document\./
    );
    assert.match(authorizedEmptyHtml, /Generate PDF/);

    const unauthorizedEmptyHtml = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        loading: false,
        error: null,
        canPublish: false,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );
    assert.match(unauthorizedEmptyHtml, /No PDFs generated yet\./);
    assert.doesNotMatch(unauthorizedEmptyHtml, />Generate PDF</);
  });

  await runTest('9. PDF History renders loading, error, reverse-chronological versions, and READY-only Download buttons', () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        loading: true,
        error: null,
        canPublish: true,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );
    assert.match(loadingHtml, /data-testid="pdf-history-loading"/);

    const errorHtml = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        loading: false,
        error: 'Unable to load portfolio history.',
        canPublish: true,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );
    assert.match(errorHtml, /Unable to load portfolio history\./);
    assert.match(errorHtml, /Retry/);

    const versions: PortfolioVersionSummaryDto[] = [
      makeSyntheticVersion({
        id: 'ver-1',
        versionNumber: 1,
        versionStatus: 'SUPERSEDED',
        templateVersion: 'portfolio-editorial-desktop-a4-v1',
        pdfFilename: 'GreatHomes-PF-SYNTH-601-v1-desktop.pdf',
      }),
      makeSyntheticVersion({
        id: 'ver-2',
        versionNumber: 2,
        versionStatus: 'FAILED',
        templateVersion: 'portfolio-editorial-mobile-9x16-v1',
        pdfFilename: null,
        pdfFileSizeBytes: null,
        pdfPageCount: null,
        failureReason: 'Render timed out safely.',
      }),
      makeSyntheticVersion({
        id: 'ver-3',
        versionNumber: 3,
        versionStatus: 'READY',
        templateVersion: 'portfolio-editorial-mobile-9x16-v1',
        pdfFilename: 'GreatHomes-PF-SYNTH-601-v3-mobile.pdf',
        pdfFileSizeBytes: 312_000,
        pdfPageCount: 8,
      }),
      makeSyntheticVersion({
        id: 'ver-4',
        versionNumber: 4,
        versionStatus: 'GENERATING',
        templateVersion: 'portfolio-editorial-desktop-a4-v1',
        pdfFilename: null,
        pdfFileSizeBytes: null,
        pdfPageCount: null,
      }),
    ];

    const listHtml = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio({ latestVersionNumber: 4 }),
        versions,
        loading: false,
        error: null,
        canPublish: true,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );

    const idx4 = listHtml.indexOf('data-testid="pdf-history-item-v4"');
    const idx3 = listHtml.indexOf('data-testid="pdf-history-item-v3"');
    const idx2 = listHtml.indexOf('data-testid="pdf-history-item-v2"');
    const idx1 = listHtml.indexOf('data-testid="pdf-history-item-v1"');
    assert.ok(idx4 > -1 && idx3 > idx4 && idx2 > idx3 && idx1 > idx2);

    assert.match(listHtml, /data-testid="pdf-history-download-v3"/);
    assert.doesNotMatch(listHtml, /data-testid="pdf-history-download-v4"/);
    assert.doesNotMatch(listHtml, /data-testid="pdf-history-download-v2"/);
    assert.doesNotMatch(listHtml, /data-testid="pdf-history-download-v1"/);

    assert.match(listHtml, /Desktop A4/);
    assert.match(listHtml, /Mobile 9:16/);
    assert.match(listHtml, /GreatHomes-PF-SYNTH-601-v3-mobile\.pdf/);
    assert.match(listHtml, /8 pages/);
    assert.match(listHtml, /304\.7 KB/);
    assert.match(listHtml, /Render timed out safely\./);
  });

  await runTest('10. Missing format selection is rejected client-side before making any network request', async () => {
    let called = false;
    const mockFetch: typeof fetch = async () => {
      called = true;
      return new Response('{}', { status: 200 });
    };

    await assert.rejects(
      () => generatePortfolioPdf('pf-1', null, { fetchImpl: mockFetch }),
      (err: any) =>
        err instanceof PortfolioPdfClientError &&
        err.status === 400 &&
        err.code === 'INVALID_PDF_FORMAT'
    );
    assert.equal(called, false);
  });

  await runTest('11. Desktop and Mobile generation send exact Stage 5 API payloads and return real metadata', async () => {
    const calls: Array<{ url: string; method?: string; body?: string; credentials?: RequestCredentials }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method: init?.method, body: bodyStr, credentials: init?.credentials });
      const parsed = bodyStr ? JSON.parse(bodyStr) : {};
      const isMobile = parsed.format === 'mobile';
      return new Response(
        JSON.stringify({
          data: {
            version: makeSyntheticVersion({
              versionNumber: isMobile ? 2 : 1,
              templateVersion: isMobile
                ? 'portfolio-editorial-mobile-9x16-v1'
                : 'portfolio-editorial-desktop-a4-v1',
              pdfFilename: isMobile ? 'portfolio-v2-mobile.pdf' : 'portfolio-v1-desktop.pdf',
              pdfFileSizeBytes: isMobile ? 280_000 : 210_000,
              pdfPageCount: isMobile ? 7 : 5,
            }),
            format: isMobile ? 'MOBILE_9_16' : 'DESKTOP_A4',
            formatLabel: isMobile ? 'mobile' : 'desktop',
            pdfFilename: isMobile ? 'portfolio-v2-mobile.pdf' : 'portfolio-v1-desktop.pdf',
            pdfFileSizeBytes: isMobile ? 280_000 : 210_000,
            pdfPageCount: isMobile ? 7 : 5,
            pdfChecksumSha256: 'a'.repeat(64),
            templateVersion: isMobile
              ? 'portfolio-editorial-mobile-9x16-v1'
              : 'portfolio-editorial-desktop-a4-v1',
            generatorVersion: 'react-pdf-v4',
            idempotent: false,
            renderDurationMs: 650,
            downloadPath: `/api/admin/portfolios/pf-1/versions/ver-1/download`,
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const desktopRes = await generatePortfolioPdf('pf-1', 'desktop', { fetchImpl: mockFetch });
    assert.equal(desktopRes.format, 'DESKTOP_A4');
    assert.equal(desktopRes.pdfFilename, 'portfolio-v1-desktop.pdf');
    assert.equal(desktopRes.pdfPageCount, 5);

    const mobileRes = await generatePortfolioPdf('pf-1', 'mobile', { fetchImpl: mockFetch });
    assert.equal(mobileRes.format, 'MOBILE_9_16');
    assert.equal(mobileRes.pdfFilename, 'portfolio-v2-mobile.pdf');
    assert.equal(mobileRes.pdfPageCount, 7);

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, '/api/admin/portfolios/pf-1/versions/generate');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].credentials, 'same-origin');
    assert.equal(calls[0].body, JSON.stringify({ format: 'desktop' }));
    assert.equal(calls[1].body, JSON.stringify({ format: 'mobile' }));
  });

  await runTest('12. Existing version idempotent generation calls the Stage 5 version endpoint', async () => {
    let seenUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      seenUrl = typeof input === 'string' ? input : input.toString();
      return new Response(
        JSON.stringify({
          data: {
            version: makeSyntheticVersion({ versionNumber: 1 }),
            format: 'DESKTOP_A4',
            formatLabel: 'desktop',
            pdfFilename: 'GreatHomes-PF-SYNTH-601-v1-desktop.pdf',
            pdfFileSizeBytes: 214_500,
            pdfPageCount: 6,
            pdfChecksumSha256: 'b'.repeat(64),
            templateVersion: 'portfolio-editorial-desktop-a4-v1',
            generatorVersion: 'react-pdf-v4',
            idempotent: true,
            renderDurationMs: null,
            downloadPath: '/api/admin/portfolios/pf-1/versions/ver-1/download',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await generateExistingVersionPdf('pf-1', 'ver-1', 'desktop', {
      fetchImpl: mockFetch,
    });
    assert.equal(seenUrl, '/api/admin/portfolios/pf-1/versions/ver-1/generate');
    assert.equal(res.idempotent, true);
  });

  await runTest('13. Authenticated PDF download streams from application endpoint, parses filename, and triggers Blob download', async () => {
    let seenUrl = '';
    let seenCredentials: RequestCredentials | undefined;
    let triggeredFilename = '';
    let triggeredSize = 0;

    const fakePdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = typeof input === 'string' ? input : input.toString();
      seenCredentials = init?.credentials;
      return new Response(fakePdfBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition':
            'attachment; filename="GreatHomes-PF-SYNTH-601-v1-desktop.pdf"; filename*=UTF-8\'\'GreatHomes-PF-SYNTH-601-v1-desktop.pdf',
          'X-Portfolio-Version': '1',
          'X-Portfolio-Pdf-Format': 'desktop',
        },
      });
    };

    const downloadResult = await downloadPortfolioVersionPdf(
      {
        portfolioId: 'pf-1',
        versionId: 'ver-1',
        fallbackFilename: 'fallback.pdf',
        format: 'desktop',
      },
      {
        fetchImpl: mockFetch,
        triggerBrowserDownload: (blob, filename) => {
          triggeredSize = blob.size;
          triggeredFilename = filename;
        },
      }
    );

    assert.equal(seenUrl, '/api/admin/portfolios/pf-1/versions/ver-1/download?format=desktop');
    assert.equal(seenCredentials, 'same-origin');
    assert.equal(triggeredFilename, 'GreatHomes-PF-SYNTH-601-v1-desktop.pdf');
    assert.equal(triggeredSize, fakePdfBytes.byteLength);
    assert.equal(downloadResult.versionHeader, '1');
    assert.equal(downloadResult.formatHeader, 'desktop');

    assert.equal(
      extractDownloadFilenameFromHeader('attachment; filename="../bad/name:test"', 'fallback.pdf'),
      '..-bad-name-test.pdf'
    );
  });

  await runTest('14. HTTP 401, 403, 409, 503, and 504 errors map to clean advisor-friendly messages', async () => {
    const cases: Array<{ status: number; code: string; expected: RegExp }> = [
      { status: 401, code: 'UNAUTHENTICATED', expected: /session has expired/i },
      { status: 403, code: 'FORBIDDEN', expected: /do not have permission/i },
      { status: 409, code: 'VERSION_GENERATION_IN_PROGRESS', expected: /already in progress/i },
      { status: 409, code: 'PDF_NOT_READY', expected: /Only Ready PDFs can be downloaded/i },
      { status: 503, code: 'PRIVATE_STORAGE_UNAVAILABLE', expected: /temporarily unavailable/i },
      { status: 504, code: 'PDF_RENDER_TIMEOUT', expected: /timed out/i },
    ];

    for (const c of cases) {
      const mockFetch: typeof fetch = async () =>
        new Response(JSON.stringify({ error: 'Server message', code: c.code }), {
          status: c.status,
          headers: { 'Content-Type': 'application/json' },
        });
      try {
        await generatePortfolioPdf('pf-1', 'desktop', { fetchImpl: mockFetch });
        assert.fail(`Expected HTTP ${c.status} to throw`);
      } catch (err) {
        const msg = mapPortfolioPdfErrorMessage(err);
        assert.match(msg, c.expected);
      }
    }
  });

  await runTest('15. Security & layout audit: zero R2 URLs, zero storage keys, zero window.alert/open, responsive classes present', () => {
    const filesToAudit = [
      'src/components/admin/portfolios/portfolioPdfClient.ts',
      'src/components/admin/portfolios/PortfolioGeneratePdfModal.tsx',
      'src/components/admin/portfolios/PortfolioPdfHistoryDrawer.tsx',
      'app/admin/portfolios/[id]/page.tsx',
    ];

    for (const relPath of filesToAudit) {
      const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
      assert.doesNotMatch(content, /r2\.cloudflarestorage\.com/i);
      assert.doesNotMatch(content, /R2_PRIVATE_/i);
      assert.doesNotMatch(content, /pdfStorageKey/i);
      assert.doesNotMatch(content, /window\.alert|window\.open/i);
    }

    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/portfolios/PortfolioGeneratePdfModal.tsx'),
      'utf8'
    );
    assert.match(modalSrc, /max-h-\[90vh\]/);
    assert.match(modalSrc, /overflow-y-auto/);
    assert.match(modalSrc, /min-h-\[44px\]/);
    assert.match(modalSrc, /grid-cols-1 sm:grid-cols-2/);

    const drawerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/portfolios/PortfolioPdfHistoryDrawer.tsx'),
      'utf8'
    );
    assert.match(drawerSrc, /w-full max-w-xl/);
    assert.match(drawerSrc, /overflow-y-auto/);
    assert.match(drawerSrc, /min-h-\[44px\]/);
  });

  await runTest('16. Generate Portfolio PDF modal renders Include Floor Plan Pages checkbox unchecked by default with exact helper copy', () => {
    const html = renderToStaticMarkup(
      React.createElement(PortfolioGeneratePdfModal, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio(),
        versions: [],
        canPublish: true,
        canRead: true,
        hasUnsavedChanges: false,
        onClose: () => undefined,
        onGenerated: () => undefined,
        onRefreshStatus: () => undefined,
        onOpenHistory: () => undefined,
      })
    );
    assert.match(html, /data-testid="pdf-include-floor-plans-checkbox"/);
    assert.match(html, /Include Floor Plan Pages/);
    assert.match(
      html,
      /Include detailed configuration information and available floor-plan images after the property profiles\./
    );
    const checkboxTag = html.match(/<input[^>]*data-testid="pdf-include-floor-plans-checkbox"[^>]*>/)?.[0] || '';
    assert.ok(checkboxTag.length > 0, 'Checkbox input must be present');
    assert.equal(/\bchecked\b/i.test(checkboxTag), false, 'Checkbox must be unchecked by default');

    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/portfolios/PortfolioGeneratePdfModal.tsx'),
      'utf8'
    );
    assert.match(modalSrc, /setIncludeFloorPlanPages\(false\)/);
    assert.match(modalSrc, /disabled=\{submitting\}/);
  });

  await runTest('17. Client API forwards includeFloorPlanPages boolean and maps 409 PDF_OPTIONS_MISMATCH cleanly', async () => {
    const payloads: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      payloads.push(bodyStr);
      const parsed = JSON.parse(bodyStr);
      return new Response(
        JSON.stringify({
          data: {
            version: makeSyntheticVersion({ includeFloorPlanPages: Boolean(parsed.includeFloorPlanPages) }),
            format: parsed.format === 'mobile' ? 'MOBILE_9_16' : 'DESKTOP_A4',
            formatLabel: parsed.format,
            includeFloorPlanPages: Boolean(parsed.includeFloorPlanPages),
            pdfFilename: 'portfolio.pdf',
            pdfFileSizeBytes: 180_000,
            pdfPageCount: parsed.includeFloorPlanPages ? 11 : 8,
            pdfChecksumSha256: 'c'.repeat(64),
            templateVersion: 'portfolio-editorial-desktop-a4-v1',
            generatorVersion: 'react-pdf-v4',
            idempotent: false,
            renderDurationMs: 420,
            downloadPath: '/api/admin/portfolios/pf-1/versions/ver-1/download',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const uncheckedRes = await generatePortfolioPdf('pf-1', 'desktop', {
      includeFloorPlanPages: false,
      fetchImpl: mockFetch,
    });
    assert.equal(uncheckedRes.includeFloorPlanPages, false);

    const checkedRes = await generatePortfolioPdf('pf-1', 'mobile', {
      includeFloorPlanPages: true,
      fetchImpl: mockFetch,
    });
    assert.equal(checkedRes.includeFloorPlanPages, true);
    assert.equal(payloads[0], JSON.stringify({ format: 'desktop', includeFloorPlanPages: false }));
    assert.equal(payloads[1], JSON.stringify({ format: 'mobile', includeFloorPlanPages: true }));

    assert.equal(formatPdfFloorPlanOptionLabel(true), 'Included');
    assert.equal(formatPdfFloorPlanOptionLabel(false), 'External Link Only');
    assert.equal(formatPdfFloorPlanOptionLabel(undefined), 'External Link Only');

    const mismatchErr = new PortfolioPdfClientError('Mismatch', 409, 'PDF_OPTIONS_MISMATCH');
    assert.match(mapPortfolioPdfErrorMessage(mismatchErr), /different PDF options/i);
  });

  await runTest('18. PDF History drawer displays Included vs External Link Only and defaults historical versions missing the field to External Link Only', () => {
    const legacyVersion = makeSyntheticVersion({
      id: 'ver-legacy',
      versionNumber: 1,
      versionStatus: 'SUPERSEDED',
    });
    delete (legacyVersion as any).includeFloorPlanPages;

    const checkedVersion = makeSyntheticVersion({
      id: 'ver-checked',
      versionNumber: 2,
      versionStatus: 'READY',
      includeFloorPlanPages: true,
    });

    const html = renderToStaticMarkup(
      React.createElement(PortfolioPdfHistoryDrawer, {
        isOpen: true,
        portfolio: makeSyntheticPortfolio({ latestVersionNumber: 2 }),
        versions: [legacyVersion, checkedVersion],
        loading: false,
        error: null,
        canPublish: true,
        canRead: true,
        onClose: () => undefined,
        onRefresh: () => undefined,
        onOpenGeneratePdf: () => undefined,
      })
    );

    assert.match(html, /data-testid="pdf-history-floor-plans-v2"[^>]*>Included</);
    assert.match(html, /data-testid="pdf-history-floor-plans-v1"[^>]*>External Link Only</);
  });

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nStage 6 Summary: ${passed} passed, ${failed} failed (total ${results.length})\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
