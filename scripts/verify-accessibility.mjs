/**
 * Automated WCAG 2.2 AA (axe-core), Responsive Viewport (1366x900, 768x1024, 390x844),
 * Keyboard Interaction, and Role-Coverage Accessibility Verifier CLI (Gates G-05 & G-06).
 *
 * Modes:
 *  - Default (`--url=...` provided): Audits live target using optional `A11Y_ADMIN_COOKIE`,
 *    `A11Y_TEAM_LEADER_COOKIE`, `A11Y_EMPLOYEE_COOKIE`. Missing role cookies mark role routes `BLOCKED`.
 *  - Self-contained local mode (when `--url` is omitted or `--self-contained` passed):
 *    Spins up ephemeral local `mongod` `--replSet rs0` + production `next start` with synthetic
 *    Admin, Team Leader, and Employee accounts ONLY in isolated temp storage, audits all routes
 *    across Desktop/Tablet/Mobile, tests login keyboard errors + Radix dialog Escape/focus-restore,
 *    and tears everything down cleanly.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { encode } from 'next-auth/jwt';
import {
  captureAuditScreenshot,
  inspectResponsiveLayout,
  runAxeOnPage,
  runKeyboardChecks,
  STANDARD_VIEWPORTS,
} from '../lib/a11y/accessibilityAudit.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.cwd(), 'node_modules', 'playwright-core'));

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';

export const AUDIT_ROUTE_PLAN = [
  { route: '/auth/login', role: 'public', label: 'Login Page' },
  { route: '/auth/register', role: 'public', label: 'Registration Page' },
  { route: '/auth/forgot-password', role: 'public', label: 'Forgot Password Page' },
  { route: '/admin/dashboard', role: 'admin', label: 'Admin Dashboard' },
  { route: '/admin/employee_list', role: 'admin', label: 'Admin Employee Directory' },
  { route: '/admin/department', role: 'admin', label: 'Admin Departments' },
  { route: '/admin/teams', role: 'admin', label: 'Admin Teams' },
  { route: '/admin/audit-logs', role: 'admin', label: 'Admin Audit Logs' },
  { route: '/evaluations/admin/templates', role: 'admin', label: 'Evaluation Templates' },
  { route: '/evaluations/admin/cycles', role: 'admin', label: 'Evaluation Cycles' },
  { route: '/evaluations/reports', role: 'admin', label: 'Evaluation Reports' },
  { route: '/team-leader/overview', role: 'team-leader', label: 'Team Leader Overview' },
  { route: '/team-leader/teams', role: 'team-leader', label: 'Team Leader Teams' },
  { route: '/evaluations/manage', role: 'team-leader', label: 'Manage Team & Evaluations' },
  { route: '/evaluations/review', role: 'team-leader', label: 'Evaluation Review Queue' },
  { route: '/employee/employee-dashboard', role: 'employee', label: 'Employee Dashboard' },
  { route: '/employee/profile', role: 'employee', label: 'Employee Profile' },
  { route: '/evaluations', role: 'employee', label: 'Employee Evaluation Hub' },
  { route: '/evaluations/inbox', role: 'employee', label: 'Evaluation Inbox' },
];

function waitForPort(proc, port, label, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}:${port}`)), timeoutMs);
    const tryConnect = () => {
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        clearTimeout(timer);
        resolve();
      });
      s.on('error', () => {
        s.destroy();
        setTimeout(tryConnect, 150);
      });
    };
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${label}:${port} exited prematurely with code ${code}`));
    });
    tryConnect();
  });
}

async function allocateFreePort(startPort) {
  for (let p = startPort; p < startPort + 40; p += 1) {
    const free = await new Promise((resolve) => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => srv.close(() => resolve(true)));
      srv.listen(p, '127.0.0.1');
    });
    if (free) return p;
  }
  throw new Error('Could not allocate free local port');
}

function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.concat(body);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}
function derInt(hexOrBuf) {
  let b = Buffer.isBuffer(hexOrBuf) ? hexOrBuf : Buffer.from(hexOrBuf, 'hex');
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return derTag(0x02, b);
}
function derOid(bytes) {
  return derTag(0x06, Buffer.from(bytes));
}
function derUtcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const s = `${String(date.getUTCFullYear()).slice(-2)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(s, 'ascii'));
}
function createEphemeralLoopbackCert() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const sha256RsaAlg = derTag(0x30, [
    derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
    Buffer.from([0x05, 0x00]),
  ]);
  const cnSeq = derTag(0x30, [
    derTag(0x31, [
      derTag(0x30, [derOid([0x55, 0x04, 0x03]), derTag(0x0c, Buffer.from('127.0.0.1', 'utf8'))]),
    ]),
  ]);
  const sanExt = derTag(0x30, [
    derOid([0x55, 0x1d, 0x11]),
    derTag(0x04, derTag(0x30, [derTag(0x87, Buffer.from([127, 0, 0, 1]))])),
  ]);
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 3600 * 1000);
  const tbs = derTag(0x30, [
    derTag(0xa0, derInt('02')),
    derInt('01'),
    sha256RsaAlg,
    cnSeq,
    derTag(0x30, [derUtcTime(now), derUtcTime(later)]),
    cnSeq,
    spkiDer,
    derTag(0xa3, derTag(0x30, [sanExt])),
  ]);
  const sig = crypto.sign('RSA-SHA256', tbs, privateKey);
  const certDer = derTag(0x30, [tbs, sha256RsaAlg, derTag(0x03, Buffer.concat([Buffer.from([0x00]), sig]))]);
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

async function startHttpsReverseProxy(targetPort) {
  const proxyPort = await allocateFreePort(targetPort + 50);
  const tlsCreds = createEphemeralLoopbackCert();
  const server = https.createServer(tlsCreds, (req, res) => {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '127.0.0.1',
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end('Bad Gateway');
    });
    req.pipe(proxyReq, { end: true });
  });
  await new Promise((resolve) => server.listen(proxyPort, '127.0.0.1', resolve));
  return { proxyPort, server };
}

async function bootstrapSelfContainedServer() {
  if (!fs.existsSync(path.join(process.cwd(), '.next', 'BUILD_ID'))) {
    throw new Error('Production build (.next) missing; run `npm run build` before self-contained accessibility verification.');
  }
  const dbPort = await allocateFreePort(27051);
  const appPort = await allocateFreePort(3230);
  const dbUri = `mongodb://127.0.0.1:${dbPort}/astu_a11y_test?replicaSet=rs0`;
  const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-a11y-db-'));

  const mongodProc = spawn(
    MONGOD_PATH,
    ['--port', String(dbPort), '--dbpath', tempDbDir, '--replSet', 'rs0', '--bind_ip', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  await waitForPort(mongodProc, dbPort, 'mongod');

  await mongoose.connect(`mongodb://127.0.0.1:${dbPort}/admin?directConnection=true`, {
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
  });
  try {
    await mongoose.connection.db.admin().command({
      replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${dbPort}` }] },
    });
  } catch {
    // already initiated
  }
  for (let i = 0; i < 40; i += 1) {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (hello.isWritablePrimary) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await mongoose.disconnect();

  await mongoose.connect(dbUri, { serverSelectionTimeoutMS: 10000, autoIndex: false });
  const db = mongoose.connection.db;

  const deptId = new mongoose.Types.ObjectId();
  const teamId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const leaderId = new mongoose.Types.ObjectId();
  const empId = new mongoose.Types.ObjectId();
  const tplId = new mongoose.Types.ObjectId();
  const cycleId = new mongoose.Types.ObjectId();
  const assignId = new mongoose.Types.ObjectId();

  await db.collection('departments').insertOne({
    _id: deptId,
    name: 'Synthetic Informatics A11y',
    code: 'SYNA11Y',
    unitType: 'department',
    ancestors: [],
    isActive: true,
    createdAt: new Date(),
  });
  await db.collection('teams').insertOne({
    _id: teamId,
    name: 'Accessibility Test Team',
    code: 'ATT',
    department: deptId,
    leader: leaderId,
    members: [leaderId, empId],
    isActive: true,
  });
  await db.collection('users').insertMany([
    {
      _id: adminId,
      firstName: 'Test',
      lastName: 'Admin',
      email: 'a11y.admin@synthetic.test',
      role: 'admin',
      department: deptId,
      isActive: true,
      approvalStatus: 'approved',
      tokenVersion: 0,
      employeeId: 'A11Y-001',
    },
    {
      _id: leaderId,
      firstName: 'Test',
      lastName: 'Leader',
      email: 'a11y.leader@synthetic.test',
      role: 'team-leader',
      department: deptId,
      team: teamId,
      isActive: true,
      approvalStatus: 'approved',
      tokenVersion: 0,
      employeeId: 'A11Y-002',
    },
    {
      _id: empId,
      firstName: 'Test',
      lastName: 'Employee',
      email: 'a11y.employee@synthetic.test',
      role: 'employee',
      department: deptId,
      team: teamId,
      supervisor: leaderId,
      isActive: true,
      approvalStatus: 'approved',
      tokenVersion: 0,
      employeeId: 'A11Y-003',
    },
  ]);
  await db.collection('evaluationtemplates').insertOne({
    _id: tplId,
    name: 'Synthetic Evaluation Template',
    code: 'SYN-TPL-1',
    status: 'published',
    version: 1,
    staffCategory: 'academic',
    componentWeights: { self: 20, peer: 30, supervisor: 50, student: 0 },
    ratingScale: { min: 1, max: 5, normalizationMethod: 'proportional_max', decimalPlaces: 2 },
    performanceBands: [],
    createdBy: adminId,
    schemaVersion: 2,
  });
  await db.collection('evaluationcycles').insertOne({
    _id: cycleId,
    name: 'Synthetic Cycle 2026',
    code: 'SYN-CYC-2026',
    status: 'active',
    evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') },
    defaultTemplate: tplId,
    createdBy: adminId,
    schemaVersion: 2,
  });
  await db.collection('evaluationassignments').insertOne({
    _id: assignId,
    cycle: cycleId,
    evaluatee: empId,
    template: tplId,
    templateVersion: 1,
    templateSnapshot: { name: 'Synthetic Evaluation Template', componentWeights: { self: 20, peer: 30, supervisor: 50 } },
    orgSnapshot: {
      department: deptId,
      departmentName: 'Synthetic Informatics A11y',
      team: teamId,
      teamName: 'Accessibility Test Team',
      supervisor: leaderId,
    },
    overallStatus: 'in_progress',
    schemaVersion: 2,
  });
  await mongoose.disconnect();

  const nextauthSecret = 'AccessibilityAuditTestSecretKey_32CharsMinimum!!';
  const nextEnv = {
    PATH: process.env.PATH,
    NODE_ENV: 'production',
    STAGING_DEPLOYMENT_AUTHORIZED: 'true',
    STAGING_AUTHORIZATION_REF: 'AUTH-A11Y-LOCAL-TEST-2026',
    STAGING_MONGODB_URI: dbUri,
    MONGODB_URI: dbUri,
    NEXTAUTH_SECRET: nextauthSecret,
    NEXTAUTH_URL: 'https://epms-staging.astu.edu.et',
    HEALTH_CHECK_TOKEN: 'AccessibilityHealthToken_24CharsMin!!',
    TRUST_PROXY: 'true',
    TRUSTED_PROXY_COUNT: '1',
    ENABLE_HSTS: 'false',
    EVIDENCE_STORAGE_PROVIDER: 'object_storage',
    PROFILE_STORAGE_PROVIDER: 'object_storage',
    S3_ENDPOINT: 'https://s3.internal.astu.edu.et/minio/staging',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'astu-epms-staging-private',
    S3_ACCESS_KEY_ID: 'AKIAA11YTEST',
    S3_SECRET_ACCESS_KEY: 'SuperSecretA11yS3KeyValueMinimum!!',
    EVIDENCE_AV_MODE: 'clamav_tcp',
    CLAMAV_HOST: '10.20.30.50',
    CLAMAV_PORT: '3310',
    REDIS_REST_URL: 'https://redis-staging.internal.astu.edu.et',
    REDIS_REST_TOKEN: 'A11yRedisToken_24CharsMinimum!!',
    REDIS_STRICT_MODE: 'true',
    REDIS_ATOMIC_MODE: 'lua_eval',
    ENABLE_EMAIL_DELIVERY: 'false',
  };

  const nextProc = spawn(
    process.execPath,
    [path.join(process.cwd(), 'scripts', 'start-enforced.mjs'), '--target=staging', '-p', String(appPort)],
    { cwd: process.cwd(), env: nextEnv, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  await waitForPort(nextProc, appPort, 'next-start');
  const { proxyPort, server: httpsProxy } = await startHttpsReverseProxy(appPort);

  const mintCookieValue = async (u) => {
    const jwt = await encode({
      token: {
        sub: u.id,
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        employeeId: u.employeeId,
        tokenVersion: 0,
      },
      secret: nextauthSecret,
    });
    return jwt;
  };

  const cookiesByRole = {
    admin: await mintCookieValue({ id: adminId.toString(), email: 'a11y.admin@synthetic.test', name: 'Test Admin', role: 'admin', employeeId: 'A11Y-001' }),
    'team-leader': await mintCookieValue({ id: leaderId.toString(), email: 'a11y.leader@synthetic.test', name: 'Test Leader', role: 'team-leader', employeeId: 'A11Y-002' }),
    employee: await mintCookieValue({ id: empId.toString(), email: 'a11y.employee@synthetic.test', name: 'Test Employee', role: 'employee', employeeId: 'A11Y-003' }),
  };

  return {
    baseUrl: `https://127.0.0.1:${proxyPort}`,
    cookiesByRole,
    assignmentId: assignId.toString(),
    cleanup: async () => {
      await new Promise((resolve) => httpsProxy.close(resolve));
      nextProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      fs.rmSync(tempDbDir, { recursive: true, force: true });
    },
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const urlArg = argv.find((a) => a.startsWith('--url='));
  const maxImpactArg = argv.find((a) => a.startsWith('--fail-on-impact='));
  const failImpacts = new Set(
    (maxImpactArg ? maxImpactArg.slice('--fail-on-impact='.length) : 'critical,serious')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const screenshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-a11y-shots-'));

  let serverHandle = null;
  let baseUrl = urlArg ? urlArg.slice('--url='.length).trim().replace(/\/+$/, '') : '';
  let cookiesByRole = {
    admin: process.env.A11Y_ADMIN_COOKIE || '',
    'team-leader': process.env.A11Y_TEAM_LEADER_COOKIE || '',
    employee: process.env.A11Y_EMPLOYEE_COOKIE || '',
  };

  if (!baseUrl) {
    serverHandle = await bootstrapSelfContainedServer();
    baseUrl = serverHandle.baseUrl;
    cookiesByRole = serverHandle.cookiesByRole;
  }

  let browser = null;
  try {
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const browserVersion = browser.version();
    const parsedBase = new URL(baseUrl);

    const routes = [
      ...AUDIT_ROUTE_PLAN,
      ...(serverHandle?.assignmentId
        ? [{ route: `/evaluations/assignments/${serverHandle.assignmentId}`, role: 'employee', label: 'Employee Evaluation Dossier' }]
        : []),
    ];

    const routeResults = [];
    const keyboardResults = [];
    const violationTotals = { critical: 0, serious: 0, moderate: 0, minor: 0, unknown: 0 };

    const contextCache = new Map();
    const isHttpsOrigin = parsedBase.protocol === 'https:';
    const getContextFor = async (role, viewport) => {
      const key = `${role}:${viewport.name}`;
      if (contextCache.has(key)) return contextCache.get(key);
      const ctx = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        ignoreHTTPSErrors: true,
      });
      if (role !== 'public' && cookiesByRole[role]) {
        const tokenVal = cookiesByRole[role].replace(/^__Secure-next-auth\.session-token=|^next-auth\.session-token=/, '');
        const cookies = isHttpsOrigin
          ? [
              {
                name: '__Secure-next-auth.session-token',
                value: tokenVal,
                domain: parsedBase.hostname,
                path: '/',
                secure: true,
                httpOnly: true,
                sameSite: 'Lax',
              },
              {
                name: 'next-auth.session-token',
                value: tokenVal,
                domain: parsedBase.hostname,
                path: '/',
                secure: true,
                httpOnly: true,
                sameSite: 'Lax',
              },
            ]
          : [
              {
                name: 'next-auth.session-token',
                value: tokenVal,
                domain: parsedBase.hostname,
                path: '/',
                secure: false,
                httpOnly: true,
                sameSite: 'Lax',
              },
            ];
        await ctx.addCookies(cookies);
      }
      contextCache.set(key, ctx);
      return ctx;
    };

    for (const item of routes) {
      if (item.role !== 'public' && !cookiesByRole[item.role]) {
        routeResults.push({
          route: item.route,
          role: item.role,
          label: item.label,
          status: 'BLOCKED',
          reason: `No authenticated session cookie provided for role "${item.role}"`,
          viewports: [],
        });
        continue;
      }

      const viewportReports = [];
      let routeStatus = 'PASS';

      for (const vp of STANDARD_VIEWPORTS) {
        const ctx = await getContextFor(item.role, vp);
        const page = await ctx.newPage();
        const pageErrors = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        try {
          const resp = await page.goto(`${baseUrl}${item.route}`, {
            waitUntil: 'networkidle',
            timeout: 20000,
          });
          const httpStatus = resp ? resp.status() : 0;
          const finalPath = new URL(page.url()).pathname;

          // If protected route bounced back to /auth/login cleanly, mark BLOCKED/FAIL
          if (item.role !== 'public' && finalPath.startsWith('/auth/login')) {
            routeStatus = 'FAIL';
            viewportReports.push({
              viewport: vp.name,
              dimensions: `${vp.width}x${vp.height}`,
              status: 'FAIL',
              reason: `Authenticated route unexpectedly redirected to ${finalPath}`,
              httpStatus,
            });
            continue;
          }

          const axe = vp.name === 'desktop' || vp.name === 'mobile' ? await runAxeOnPage(page) : { violations: [] };
          const responsive = await inspectResponsiveLayout(page);

          for (const v of axe.violations) {
            const imp = violationTotals[v.impact] !== undefined ? v.impact : 'unknown';
            violationTotals[imp] += 1;
          }

          const blockingViolations = axe.violations.filter((v) => failImpacts.has(v.impact));
          const vpFailed =
            httpStatus >= 500 ||
            pageErrors.length > 0 ||
            blockingViolations.length > 0 ||
            responsive.hasHorizontalOverflow;

          if (vpFailed) {
            routeStatus = 'FAIL';
            await captureAuditScreenshot(
              page,
              screenshotDir,
              `fail_${item.role}_${vp.name}_${item.route.replace(/[^a-z0-9]/gi, '_')}.png`
            );
          }

          viewportReports.push({
            viewport: vp.name,
            dimensions: `${vp.width}x${vp.height}`,
            httpStatus,
            status: vpFailed ? 'FAIL' : 'PASS',
            pageErrors,
            axeViolations: axe.violations,
            responsive,
          });
        } finally {
          await page.close();
        }
      }

      routeResults.push({
        route: item.route,
        role: item.role,
        label: item.label,
        status: routeStatus,
        viewports: viewportReports,
      });
    }

    // Dedicated Keyboard & Dialog Interaction Tests
    // 1) Public /auth/login keyboard Tab, Shift+Tab, Enter portal switch & form axe/feedback check
    {
      const ctx = await getContextFor('public', STANDARD_VIEWPORTS[0]);
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/auth/login`, { waitUntil: 'networkidle' });
        const kbPortal = await runKeyboardChecks(page);
        const empPortalBtn = page.locator('button:has-text("Employee Portal")').first();
        if ((await empPortalBtn.count()) > 0) {
          await empPortalBtn.focus();
          await page.keyboard.press('Enter');
        }
        await page.waitForSelector('button[type="submit"]', { timeout: 5000 });
        const formAxe = await runAxeOnPage(page);
        for (const v of formAxe.violations) {
          const imp = violationTotals[v.impact] !== undefined ? v.impact : 'unknown';
          violationTotals[imp] += 1;
        }
        const formBlocking = formAxe.violations.filter((v) => failImpacts.has(v.impact));
        const kbForm = await runKeyboardChecks(page);
        await page.focus('button[type="submit"]');
        await page.keyboard.press('Enter');
        const stayedOnLogin = new URL(page.url()).pathname === '/auth/login';
        keyboardResults.push({
          id: 'login_keyboard_and_feedback',
          route: '/auth/login',
          status:
            kbPortal.noKeyboardTrap &&
            kbPortal.distinctTargets >= 3 &&
            kbForm.noKeyboardTrap &&
            formBlocking.length === 0 &&
            stayedOnLogin
              ? 'PASS'
              : 'FAIL',
          portalCheck: kbPortal,
          formCheck: kbForm,
          formAxeViolations: formAxe.violations,
        });
      } catch (err) {
        keyboardResults.push({
          id: 'login_keyboard_and_feedback',
          route: '/auth/login',
          status: 'FAIL',
          error: err?.message || String(err),
        });
      } finally {
        await page.close();
      }
    }

    // 2) Interactive Modal Dialog Keyboard Test on /admin/department (Enter opens, Escape closes & restores focus)
    if (cookiesByRole.admin) {
      const ctx = await getContextFor('admin', STANDARD_VIEWPORTS[0]);
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/admin/department`, { waitUntil: 'networkidle' });
        const triggerBtn = page.locator('button:has-text("New Organizational Unit")').first();
        await triggerBtn.waitFor({ state: 'visible', timeout: 8000 });
        await triggerBtn.focus();
        await page.keyboard.press('Enter');
        const dialogVisible = await page.locator('[role="dialog"]').first().isVisible().catch(() => false);
        const dialogAxe = dialogVisible ? await runAxeOnPage(page) : { violations: [] };
        for (const v of dialogAxe.violations) {
          const imp = violationTotals[v.impact] !== undefined ? v.impact : 'unknown';
          violationTotals[imp] += 1;
        }
        const dialogBlocking = dialogAxe.violations.filter((v) => failImpacts.has(v.impact));
        let escapeClosed = false;
        let focusRestoredToTrigger = false;
        if (dialogVisible) {
          await page.keyboard.press('Tab');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(250);
          escapeClosed = !(await page.locator('[role="dialog"]').first().isVisible().catch(() => false));
          focusRestoredToTrigger = await page.evaluate(() => {
            const el = document.activeElement;
            return Boolean(el && (el.innerText || '').includes('New Organizational Unit'));
          });
        }
        keyboardResults.push({
          id: 'department_modal_escape_focus',
          route: '/admin/department',
          status:
            dialogVisible && escapeClosed && focusRestoredToTrigger && dialogBlocking.length === 0
              ? 'PASS'
              : 'FAIL',
          dialogOpened: dialogVisible,
          escapeClosed,
          focusRestoredToTrigger,
          dialogAxeViolations: dialogAxe.violations,
        });
      } catch (err) {
        keyboardResults.push({
          id: 'department_modal_escape_focus',
          route: '/admin/department',
          status: 'FAIL',
          error: err?.message || String(err),
        });
      } finally {
        await page.close();
      }
    }

    // 3) Interactive Cycle Panel Keyboard Test on /evaluations/admin/cycles
    if (cookiesByRole.admin) {
      const ctx = await getContextFor('admin', STANDARD_VIEWPORTS[0]);
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/evaluations/admin/cycles`, { waitUntil: 'networkidle' });
        const newCycleBtn = page.locator('button:has-text("New Cycle")').first();
        await newCycleBtn.waitFor({ state: 'visible', timeout: 8000 });
        await newCycleBtn.focus();
        await page.keyboard.press('Enter');
        const panelOpened = await page.locator('text=Create Draft Evaluation Cycle').first().isVisible().catch(() => false);
        const kbAfterToggle = await runKeyboardChecks(page);
        keyboardResults.push({
          id: 'cycles_create_keyboard_toggle',
          route: '/evaluations/admin/cycles',
          status: panelOpened && kbAfterToggle.noKeyboardTrap ? 'PASS' : 'FAIL',
          panelOpened,
          noKeyboardTrap: kbAfterToggle.noKeyboardTrap,
        });
      } catch (err) {
        keyboardResults.push({
          id: 'cycles_create_keyboard_toggle',
          route: '/evaluations/admin/cycles',
          status: 'FAIL',
          error: err?.message || String(err),
        });
      } finally {
        await page.close();
      }
    }

    for (const ctx of contextCache.values()) {
      await ctx.close();
    }

    const summary = {
      pass: routeResults.filter((r) => r.status === 'PASS').length,
      fail: routeResults.filter((r) => r.status === 'FAIL').length,
      blocked: routeResults.filter((r) => r.status === 'BLOCKED').length,
      keyboardFail: keyboardResults.filter((k) => k.status === 'FAIL').length,
    };
    const overallStatus =
      summary.fail > 0 || summary.keyboardFail > 0
        ? 'FAIL'
        : summary.blocked > 0
          ? 'BLOCKED'
          : 'PASS';

    const report = {
      status: overallStatus,
      ok: overallStatus === 'PASS',
      commit,
      browser: `chromium/${browserVersion}`,
      testedRoutesCount: routeResults.length,
      viewports: STANDARD_VIEWPORTS,
      roleCoverage: {
        public: routeResults.some((r) => r.role === 'public' && r.status !== 'BLOCKED'),
        admin: routeResults.some((r) => r.role === 'admin' && r.status !== 'BLOCKED'),
        teamLeader: routeResults.some((r) => r.role === 'team-leader' && r.status !== 'BLOCKED'),
        employee: routeResults.some((r) => r.role === 'employee' && r.status !== 'BLOCKED'),
      },
      violationsByImpact: violationTotals,
      keyboardResults,
      routes: routeResults,
      summary,
      screenshotDir,
      manualVerificationNote:
        'Automated axe-core and keyboard/viewport checks verify programmatic WCAG 2.2 AA rules only; manual screen-reader (NVDA/VoiceOver), cognitive readability, and assistive-tech UAT remain required prior to institutional accessibility sign-off.',
    };

    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serverHandle) await serverHandle.cleanup().catch(() => {});
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ status: 'FAIL', ok: false, error: err?.message || String(err) }));
  process.exit(1);
});
