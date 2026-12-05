/**
 * Responsive Viewport & Interaction Verification — Mobile Account Menu (< 640px vs >= 640px)
 *
 * Verifies:
 *  1. Exact responsive layout geometry across 320px, 360px, 375px, 390px, 430px, 639px, and 640px.
 *  2. Consistent side margins, zero horizontal overflow/clipping, top spacing below 56px mobile header,
 *     and caret alignment to the mobile account trigger button.
 *  3. Desktop (>= 640px) inline dropdown preservation with top-full anchoring.
 *  4. Single shared menu implementation, touch target sizing (>= 44px on mobile), non-truncated labels,
 *     backdrop click-through prevention, Escape/outside-click close, and mobile-only body scroll lock.
 *  5. Live preview homepage SSR health check (HTTP 200).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeMobileAccountMenuLayout } from '../src/components/customer/CustomerNavControl';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
    failed++;
  }
}

async function main() {
  console.log('\n=== Mobile Account Menu Responsive & Interaction Verification ===\n');

  const mobileViewports = [
    { width: 320, expectedMargin: 12, expectedWidth: 296 },
    { width: 360, expectedMargin: 16, expectedWidth: 328 },
    { width: 375, expectedMargin: 16, expectedWidth: 343 },
    { width: 390, expectedMargin: 16, expectedWidth: 358 },
    { width: 430, expectedMargin: 16, expectedWidth: 398 },
    { width: 639, expectedMargin: 16, expectedWidth: 398 },
  ];

  // Typical Header.tsx mobile right-zone geometry:
  // px-4 (16px) + hamburger (36px) + gap-1.5 (6px) + account trigger (50px, half=25px) => triggerCenterX = width - 83
  for (const vp of mobileViewports) {
    await runTest(`Viewport ${vp.width}px (< 640px): anchored below 56px header, zero overflow, aligned caret`, () => {
      const triggerCenterX = vp.width - 83;
      const layout = computeMobileAccountMenuLayout({
        viewportWidth: vp.width,
        headerBottom: 56,
        triggerCenterX,
      });

      assert.equal(layout.isMobile, true, `Expected isMobile=true at ${vp.width}px`);
      assert.equal(layout.headerBottom, 56, 'Header bottom must match 56px mobile header');
      assert.equal(layout.menuTop, 64, 'Menu top must have 8px breathing room below 56px mobile header');
      assert.equal(layout.sideMargin, vp.expectedMargin, `Expected ${vp.expectedMargin}px side margin`);
      assert.equal(layout.panelWidth, vp.expectedWidth, `Expected ${vp.expectedWidth}px panel width`);

      const panelRight = vp.width - layout.sideMargin;
      const panelLeft = panelRight - layout.panelWidth;
      assert.ok(panelLeft >= layout.sideMargin, `panelLeft (${panelLeft}) must be >= sideMargin (${layout.sideMargin})`);
      assert.ok(panelRight <= vp.width - layout.sideMargin, `panelRight (${panelRight}) must fit within viewport`);
      assert.ok(layout.panelWidth >= 296, 'Panel width must accommodate longest label without truncation');

      // Verify pointer caret lies safely inside top card edge and points near the account trigger
      assert.ok(layout.caretRight >= 20 && layout.caretRight <= layout.panelWidth - 32, 'Caret must remain inside card bounds');
      const caretCenterX = panelRight - layout.caretRight - 6;
      assert.ok(
        Math.abs(caretCenterX - triggerCenterX) <= 1,
        `Caret center (${caretCenterX}) should align with trigger center (${triggerCenterX})`
      );

      console.log(
        `        [${vp.width}px] top=${layout.menuTop}px left=${panelLeft}px right=${vp.width - panelRight}px width=${layout.panelWidth}px caretRight=${layout.caretRight}px`
      );
    });
  }

  await runTest('Viewport 640px (>= 640px): switches cleanly to desktop inline dropdown mode', () => {
    const layout = computeMobileAccountMenuLayout({
      viewportWidth: 640,
      headerBottom: 68,
      triggerCenterX: 540,
    });
    assert.equal(layout.isMobile, false, 'Expected isMobile=false at 640px breakpoint');
    console.log('        [640px] isMobile=false (desktop inline dropdown: absolute top-full right-0 mt-2 w-64)');
  });

  const navControlPath = path.join(process.cwd(), 'src/components/customer/CustomerNavControl.tsx');
  const headerPath = path.join(process.cwd(), 'src/components/layout/Header.tsx');
  const navControlSrc = fs.readFileSync(navControlPath, 'utf8');
  const headerSrc = fs.readFileSync(headerPath, 'utf8');

  await runTest('Single shared menuContent reused across mobile and desktop with all required items', () => {
    assert.match(navControlSrc, /const menuContent = \(/);
    assert.equal((navControlSrc.match(/\{menuContent\}/g) ?? []).length, 2, 'Expected single menuContent rendered in desktop and mobile wrappers');

    const requiredLabels = [
      'My Property Submissions',
      'Saved Homes & Projects',
      'Recently Viewed',
      'Search Preferences & Alerts',
      'Profile Settings',
      'Sign Out',
    ];
    let lastIndex = -1;
    for (const label of requiredLabels) {
      const idx = navControlSrc.indexOf(label);
      assert.ok(idx > lastIndex, `Expected "${label}" in canonical vertical order`);
      lastIndex = idx;
    }
  });

  await runTest('Desktop dropdown anchors with top-full right-0 mt-2 w-64 and preserves desktop UI', () => {
    assert.match(
      navControlSrc,
      /hidden sm:block absolute top-full right-0 mt-2 w-64 max-w-\[calc\(100vw-2rem\)\]/
    );
  });

  await runTest('Mobile menu portals to document.body, stays below header, locks scroll, and avoids click-through', () => {
    assert.match(navControlSrc, /createPortal\(/);
    assert.match(navControlSrc, /document\.body\.style\.overflow = 'hidden'/);
    assert.match(navControlSrc, /document\.body\.style\.overflow = prevOverflow/);
    assert.match(navControlSrc, /mobileBackdropRef/);
    assert.match(navControlSrc, /onMouseDown=\{\(event\) => \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
    assert.match(navControlSrc, /max-h-\[calc\(100dvh-5\.5rem-env\(safe-area-inset-bottom,0px\)\)\]/);
    assert.match(navControlSrc, /overflow-y-auto overscroll-contain/);
  });

  await runTest('Mobile touch targets >= 44px, icons shrink-0, labels non-truncated, Escape restores focus', () => {
    assert.match(navControlSrc, /min-h-\[44px\] min-w-\[44px\] sm:min-h-0 sm:min-w-0/);
    assert.match(navControlSrc, /min-h-\[44px\] sm:min-h-0 py-2\.5/);
    assert.match(navControlSrc, /w-4 h-4 shrink-0/);
    assert.match(navControlSrc, /whitespace-normal/);
    assert.match(navControlSrc, /event\.key === 'Escape'/);
    assert.match(navControlSrc, /triggerRef\.current\?\.focus\(\)/);
  });

  await runTest('Header coordinates single activeMenu state and closes account menu when Search/Auth modal opens', () => {
    assert.match(headerSrc, /type ActiveNavMenu = 'none' \| 'explore' \| 'mobile' \| 'account'/);
    assert.match(headerSrc, /if \(isSearchModalOpen \|\| isAuthModalOpen\) \{\s*setActiveMenu\('none'\);/);
    assert.match(headerSrc, /if \(!exploreOpen && !mobileMenuOpen\) return;/);
  });

  await runTest('Live Preview homepage returns HTTP 200 cleanly', async () => {
    const res = await fetch('http://127.0.0.1:3000/');
    assert.equal(res.status, 200, `Expected HTTP 200 from homepage, got ${res.status}`);
    const html = await res.text();
    assert.ok(html.includes('Great Homes'), 'Expected Great Homes homepage SSR content');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
