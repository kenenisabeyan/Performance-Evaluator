import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.cwd(), 'node_modules', 'playwright-core'));

const {
  inspectResponsiveLayout,
  runAxeOnPage,
} = await import('../lib/a11y/accessibilityAudit.mjs');

const execFileAsync = promisify(execFile);
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CLI_PATH = path.resolve(process.cwd(), 'scripts', 'verify-accessibility.mjs');

describe('WCAG 2.2 AA Accessibility, Responsive & Keyboard Verification', () => {
  it('detects synthetic critical/serious axe violations and mobile horizontal overflow', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Synthetic Defect Fixture</title></head>
<body style="margin:0;background:#ffffff;">
  <main>
    <h1>Fixture</h1>
    <img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=">
    <input type="text" name="unlabeledField">
    <p style="color:#cccccc;background:#ffffff;">Low contrast text</p>
    <div style="width:620px;height:20px;">Wide uncontained element</div>
  </main>
</body>
</html>`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
      const axe = await runAxeOnPage(page);
      const layout = await inspectResponsiveLayout(page);

      const ids = new Set(axe.violations.map((v) => v.id));
      assert.equal(ids.has('image-alt'), true, 'Expected missing alt violation');
      assert.equal(ids.has('label'), true, 'Expected unlabeled input violation');
      assert.equal(ids.has('color-contrast'), true, 'Expected contrast violation');
      assert.equal(layout.hasHorizontalOverflow, true, 'Expected mobile 390px horizontal overflow');
      assert.ok(layout.horizontalOverflowPx >= 200, `Expected >=200px overflow, got ${layout.horizontalOverflowPx}`);
      await ctx.close();
    } finally {
      await browser.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reports BLOCKED (and exits non-zero) in live --url mode when authenticated role cookies are omitted', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Minimal Clean Public Page</title></head>
<body>
  <main>
    <h1>Public Endpoint</h1>
    <button type="button" style="min-height:40px;min-width:80px;" onclick="document.getElementById('lf').style.display='block'">Employee Portal</button>
    <button type="button" style="min-height:40px;min-width:80px;">Admin Portal</button>
    <a href="/auth/register">Register</a>
    <form id="lf" style="display:none" onsubmit="return false">
      <label for="em">Email</label>
      <input id="em" type="email" required />
      <button type="submit" style="min-height:40px;min-width:80px;">Sign In</button>
    </form>
  </main>
</body>
</html>`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    let report = null;
    let exitCode = 0;
    try {
      const { stdout } = await execFileAsync(
        process.execPath,
        [CLI_PATH, `--url=http://127.0.0.1:${port}`],
        {
          env: {
            PATH: process.env.PATH,
            A11Y_ADMIN_COOKIE: '',
            A11Y_TEAM_LEADER_COOKIE: '',
            A11Y_EMPLOYEE_COOKIE: '',
          },
          maxBuffer: 10 * 1024 * 1024,
        }
      );
      report = JSON.parse(stdout);
    } catch (err) {
      exitCode = err.code ?? 1;
      report = JSON.parse(err.stdout);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    assert.equal(exitCode, 1, 'Expected non-zero exit when role routes are BLOCKED');
    assert.equal(report.status, 'BLOCKED');
    assert.equal(report.ok, false);
    assert.equal(report.roleCoverage.public, true);
    assert.equal(report.roleCoverage.admin, false);
    assert.equal(report.roleCoverage.teamLeader, false);
    assert.equal(report.roleCoverage.employee, false);
    assert.ok(report.summary.blocked > 0, 'Expected protected role routes marked BLOCKED');
  });

  it(
    'passes self-contained WCAG 2.2 AA, responsive viewport, keyboard & 3-role audit against production build',
    { timeout: 240000 },
    async () => {
      assert.equal(
        fs.existsSync(path.join(process.cwd(), '.next', 'BUILD_ID')),
        true,
        'Production build (.next) must exist before running accessibility E2E suite'
      );

      const { stdout } = await execFileAsync(process.execPath, [CLI_PATH], {
        cwd: process.cwd(),
        maxBuffer: 25 * 1024 * 1024,
      });

      const report = JSON.parse(stdout);
      assert.equal(report.ok, true);
      assert.equal(report.status, 'PASS');
      assert.equal(report.summary.fail, 0, `Unexpected failing routes: ${JSON.stringify(report.routes.filter((r) => r.status === 'FAIL'))}`);
      assert.equal(report.summary.blocked, 0);
      assert.equal(report.summary.keyboardFail, 0);
      assert.equal(report.violationsByImpact.critical, 0);
      assert.equal(report.violationsByImpact.serious, 0);
      assert.deepEqual(report.roleCoverage, {
        public: true,
        admin: true,
        teamLeader: true,
        employee: true,
      });

      const loginKb = report.keyboardResults.find((k) => k.id === 'login_keyboard_and_feedback');
      const modalKb = report.keyboardResults.find((k) => k.id === 'department_modal_escape_focus');
      const cycleKb = report.keyboardResults.find((k) => k.id === 'cycles_create_keyboard_toggle');
      assert.equal(loginKb?.status, 'PASS');
      assert.equal(modalKb?.status, 'PASS');
      assert.equal(modalKb?.escapeClosed, true);
      assert.equal(modalKb?.focusRestoredToTrigger, true);
      assert.equal(cycleKb?.status, 'PASS');
    }
  );
});
