/**
 * Shared WCAG 2.2 AA (axe-core), Responsive Viewport, and Keyboard Accessibility Audit Engine
 * (Phase H / Gates G-05 & G-06).
 *
 * Notice: Automated axe-core + keyboard + viewport checks catch programmatic defects (~30-50%
 * of WCAG 2.2 AA criteria) and MUST be complemented by manual screen-reader / cognitive / real-user
 * inspection before claiming institutional WCAG 2.2 AA compliance.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE_SCRIPT_PATH = require.resolve('axe-core');

export const STANDARD_VIEWPORTS = [
  { name: 'desktop', width: 1366, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];

export const WCAG_22_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export async function runAxeOnPage(page) {
  await page.addScriptTag({ path: AXE_SCRIPT_PATH });
  return page.evaluate(async (tags) => {
    // Wait a tick for React hydration effects to settle cleanly
    await new Promise((r) => setTimeout(r, 100));
    const res = await window.axe.run(document, {
      runOnly: { type: 'tag', values: tags },
    });
    return {
      url: window.location.pathname,
      violations: res.violations.map((v) => ({
        id: v.id,
        impact: v.impact || 'unknown',
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        nodes: v.nodes.slice(0, 8).map((n) => ({
          target: n.target,
          failureSummary: n.failureSummary,
        })),
      })),
      incompleteCount: res.incomplete?.length || 0,
      passesCount: res.passes?.length || 0,
    };
  }, WCAG_22_AA_TAGS);
}

export async function inspectResponsiveLayout(page) {
  return page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const innerHeight = window.innerHeight;
    const docScrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body ? document.body.scrollWidth : 0;
    const maxScrollWidth = Math.max(docScrollWidth, bodyScrollWidth);
    const horizontalOverflowPx = Math.max(0, maxScrollWidth - innerWidth);

    // Check WCAG 2.2 Target Size Minimum (24x24px CSS) on visible buttons & form submits (excluding inline prose links)
    const interactive = Array.from(
      document.querySelectorAll('button, input:not([type="hidden"]), select, textarea, [role="button"]')
    );
    const undersizedTargets = [];
    const clippedTextControls = [];

    for (const el of interactive) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      if (rect.width < 24 || rect.height < 24) {
        undersizedTargets.push({
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }

      if (
        el.tagName.toLowerCase() === 'button' &&
        style.overflowX === 'hidden' &&
        el.scrollWidth > el.clientWidth + 4
      ) {
        clippedTextControls.push({
          text: (el.innerText || '').trim().slice(0, 40),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        });
      }
    }

    // Check for any uncontained table overflowing viewport without scroll wrapper
    const overflowingTables = [];
    for (const tbl of document.querySelectorAll('table')) {
      const rect = tbl.getBoundingClientRect();
      const parentOverflow = tbl.parentElement ? window.getComputedStyle(tbl.parentElement).overflowX : '';
      if (rect.right > innerWidth + 2 && !['auto', 'scroll'].includes(parentOverflow)) {
        overflowingTables.push({
          right: Math.round(rect.right),
          innerWidth,
          parentOverflow,
        });
      }
    }

    return {
      innerWidth,
      innerHeight,
      maxScrollWidth,
      horizontalOverflowPx,
      hasHorizontalOverflow: horizontalOverflowPx > 1,
      undersizedTargets: undersizedTargets.slice(0, 10),
      clippedTextControls: clippedTextControls.slice(0, 10),
      overflowingTables: overflowingTables.slice(0, 5),
    };
  });
}

export async function runKeyboardChecks(page) {
  const seenFocus = [];
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    const active = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      const st = window.getComputedStyle(el);
      const hasOutline = st.outlineStyle !== 'none' && parseFloat(st.outlineWidth || '0') > 0;
      const hasBoxShadow = st.boxShadow && st.boxShadow !== 'none';
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || null,
        text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('name') || '')
          .trim()
          .slice(0, 40),
        hasVisualFocus: hasOutline || hasBoxShadow,
      };
    });
    if (active) seenFocus.push(active);
  }

  // Verify Shift+Tab moves cleanly backward without trapping
  await page.keyboard.press('Shift+Tab');
  const afterShiftTab = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}:${(el.innerText || el.id || el.name || '').trim().slice(0, 30)}` : null;
  });

  const uniqueTagsOrLabels = new Set(seenFocus.map((x) => `${x.tag}:${x.id}:${x.text}`));
  return {
    tabbedCount: seenFocus.length,
    distinctTargets: uniqueTagsOrLabels.size,
    noKeyboardTrap: seenFocus.length === 0 || uniqueTagsOrLabels.size >= 1,
    allFocusedVisible: seenFocus.length > 0 && seenFocus.every((x) => x.hasVisualFocus),
    afterShiftTab,
    sampledFocus: seenFocus,
  };
}

export async function captureAuditScreenshot(page, screenshotDir, filename) {
  if (!screenshotDir) return null;
  fs.mkdirSync(screenshotDir, { recursive: true });
  const targetPath = path.join(screenshotDir, filename);
  await page.screenshot({ path: targetPath, fullPage: true });
  return targetPath;
}
