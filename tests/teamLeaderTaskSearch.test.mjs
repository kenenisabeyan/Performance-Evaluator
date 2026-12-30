import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { encode } from 'next-auth/jwt';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.cwd(), 'node_modules', 'playwright-core'));

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let mongodProc = null;
let tempDbDir = null;
let testUri = '';

async function allocateFreePort(startPort = 27140) {
  for (let p = startPort; p < startPort + 80; p += 1) {
    const free = await new Promise((resolve) => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => srv.close(() => resolve(true)));
      srv.listen(p, '127.0.0.1');
    });
    if (free) return p;
  }
  throw new Error('Failed to allocate free loopback port');
}

function waitForPortOpen(proc, port, label, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let pollTimer = null;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pollTimer) clearTimeout(pollTimer);
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error(`Timed out waiting for ${label}:${port}`)), timeoutMs);
    const probe = () => {
      if (settled) return;
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        finish();
      });
      s.on('error', () => {
        s.destroy();
        if (!settled) pollTimer = setTimeout(probe, 150);
      });
    };
    proc.once('exit', (code) => finish(new Error(`${label} exited prematurely with code ${code}`)));
    probe();
  });
}

function setSession(user) {
  globalThis.__TEST_SESSION__ = user
    ? {
        user: {
          id: String(user._id),
          email: user.email,
          role: user.role,
          department: user.department ? String(user.department) : null,
          team: user.team ? String(user.team) : null,
          tokenVersion: user.tokenVersion ?? 0,
        },
      }
    : null;
}

describe('Team Leader Task Search & Dashboard Isolation Regression Suite', () => {
  let connectDB;
  let User;
  let Department;
  let Team;
  let Task;
  let tasksGet;

  let deptA;
  let deptB;
  let teamA;
  let teamB;
  let teamEmpty;
  let leaderA;
  let leaderEmpty;
  let leaderUnassigned;
  let empA1;
  let empA2;
  let empB1;

  before(async () => {
    const dbPort = await allocateFreePort(27140);
    const directUri = `mongodb://127.0.0.1:${dbPort}/admin?directConnection=true`;
    testUri = `mongodb://127.0.0.1:${dbPort}/astu_tl_task_search_test?replicaSet=rs0`;
    process.env.MONGODB_URI = testUri;
    process.env.NEXTAUTH_SECRET = 'TeamLeaderSearchTestSecret_32CharsMinimum!';

    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu_tl_search_db_'));
    mongodProc = spawn(
      MONGOD_PATH,
      ['--replSet', 'rs0', '--dbpath', tempDbDir, '--port', String(dbPort), '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore', windowsHide: true }
    );
    await waitForPortOpen(mongodProc, dbPort, 'mongod-task-search');

    const { MongoClient } = mongoose.mongo;
    const client = await MongoClient.connect(directUri);
    try {
      await client.db('admin').command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${dbPort}` }] },
      });
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const st = await client.db('admin').command({ replSetGetStatus: 1 });
        if (st?.myState === 1) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    } finally {
      await client.close();
    }

    ({ default: connectDB } = await import('@/lib/mongodb'));
    ({ default: User } = await import('@/models/User'));
    ({ default: Department } = await import('@/models/Department'));
    ({ default: Team } = await import('@/models/Team'));
    ({ default: Task } = await import('@/models/Task'));
    ({ GET: tasksGet } = await import('@/app/api/tasks/route'));

    await connectDB();

    deptA = await Department.create({ name: 'Computer Science', code: 'CSE-SRCH', unitType: 'department', isActive: true });
    deptB = await Department.create({ name: 'Civil Engineering', code: 'CIV-SRCH', unitType: 'department', isActive: true });

    teamA = await Team.create({ name: 'Distributed Systems', code: 'DIST-A', department: deptA._id, isActive: true });
    teamB = await Team.create({ name: 'Structural Lab', code: 'STR-B', department: deptB._id, isActive: true });
    teamEmpty = await Team.create({ name: 'Fresh Robotics', code: 'ROB-C', department: deptA._id, isActive: true });

    leaderA = await User.create({
      firstName: 'Abebe',
      lastName: 'Kassa',
      email: 'abebe.leader@test.local',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'TL-SRCH-1',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
    });
    leaderEmpty = await User.create({
      firstName: 'Hana',
      lastName: 'EmptyTeam',
      email: 'hana.empty@test.local',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'TL-SRCH-2',
      department: deptA._id,
      team: teamEmpty._id,
      isActive: true,
      approvalStatus: 'approved',
    });
    leaderUnassigned = await User.create({
      firstName: 'Unassigned',
      lastName: 'Leader',
      email: 'unassigned.tl@test.local',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'TL-SRCH-3',
      department: deptA._id,
      team: null,
      isActive: true,
      approvalStatus: 'approved',
    });
    empA1 = await User.create({
      firstName: 'Dawit',
      lastName: 'Solomon',
      email: 'dawit.a1@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP-SRCH-A1',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
    });
    empA2 = await User.create({
      firstName: 'Meron',
      lastName: 'Tadesse',
      email: 'meron.a2@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP-SRCH-A2',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
    });
    empB1 = await User.create({
      firstName: 'Tariku',
      lastName: 'Bekele',
      email: 'tariku.b1@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP-SRCH-B1',
      department: deptB._id,
      team: teamB._id,
      isActive: true,
      approvalStatus: 'approved',
    });

    await Team.findByIdAndUpdate(teamA._id, { leader: leaderA._id, members: [leaderA._id, empA1._id, empA2._id] });
    await Team.findByIdAndUpdate(teamEmpty._id, { leader: leaderEmpty._id, members: [leaderEmpty._id] });

    await Task.create([
      {
        title: 'Quarterly Self Appraisal C++ Review',
        description: 'Document compiler optimization outcomes',
        assignedTo: empA1._id,
        assignedBy: leaderA._id,
        team: teamA._id,
        department: deptA._id,
        category: 'self_evaluation',
        priority: 'high',
        status: 'pending',
        evaluationCriteria: [{ criterion: 'Concurrency Correctness', weight: 50 }],
      },
      {
        title: 'Annual Peer Collaboration Check',
        description: 'Assess cross-module code review participation',
        assignedTo: empA2._id,
        assignedBy: leaderA._id,
        team: teamA._id,
        department: deptA._id,
        category: 'peer_evaluation',
        priority: 'medium',
        status: 'completed',
        evaluationCriteria: [{ criterion: 'Mentoring Depth', weight: 30 }],
      },
      {
        title: 'Secret TeamB Bridge Stress Audit',
        description: 'Confidential Team B quarterly concrete inspection',
        assignedTo: empB1._id,
        assignedBy: leaderA._id,
        team: teamB._id,
        department: deptB._id,
        category: 'other',
        priority: 'urgent',
        status: 'in_progress',
        evaluationCriteria: [{ criterion: 'Structural Load', weight: 100 }],
      },
    ]);
  });

  after(async () => {
    setSession(null);
    await mongoose.disconnect().catch(() => {});
    if (mongodProc) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true });
    }
  });

  it('1. Matches tasks by title, criteria, assignee, and regex-escaped terms with case-insensitivity and clearing', async () => {
    setSession(leaderA);

    // Baseline all scoped Team A tasks (excludes Team B)
    const allRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&limit=10'));
    assert.equal(allRes.status, 200);
    const allData = await allRes.json();
    assert.equal(allData.pagination.total, 2);
    assert.equal(allData.items.length, 2);

    // Case-insensitive search ("QUARTERLY" vs "quarterly") matches only Team A Quarterly task, never Team B
    const upperRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=QUARTERLY'));
    const lowerRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=quarterly'));
    assert.equal(upperRes.status, 200);
    assert.equal(lowerRes.status, 200);
    const upperData = await upperRes.json();
    const lowerData = await lowerRes.json();
    assert.equal(upperData.pagination.total, 1);
    assert.equal(lowerData.pagination.total, 1);
    assert.equal(upperData.items[0].title, 'Quarterly Self Appraisal C++ Review');

    // Escaped regex special characters ("c++") match safely without RegExp syntax error
    const regexRes = await tasksGet(new Request(`http://localhost/api/tasks?paginated=true&search=${encodeURIComponent('c++')}`));
    assert.equal(regexRes.status, 200);
    const regexData = await regexRes.json();
    assert.equal(regexData.items.length, 1);

    // Match by evaluationCriteria & assignee name ("Meron" / "Mentoring")
    const assigneeRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=meron'));
    const critRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=mentoring'));
    assert.equal((await assigneeRes.json()).items[0].title, 'Annual Peer Collaboration Check');
    assert.equal((await critRes.json()).items[0].title, 'Annual Peer Collaboration Check');

    // Combine status filter with search and clearing search restores full list
    const filteredRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&status=completed'));
    assert.equal((await filteredRes.json()).pagination.total, 1);

    const clearedRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search='));
    assert.equal((await clearedRes.json()).pagination.total, 2);
  });

  it('2. Handles no-matching-results and empty team collections cleanly', async () => {
    setSession(leaderA);
    const noneRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=NoMatchZebra999'));
    assert.equal(noneRes.status, 200);
    const noneData = await noneRes.json();
    assert.equal(noneData.items.length, 0);
    assert.equal(noneData.pagination.total, 0);

    // Team with zero tasks
    setSession(leaderEmpty);
    const emptyTeamRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true'));
    assert.equal(emptyTeamRes.status, 200);
    const emptyTeamData = await emptyTeamRes.json();
    assert.equal(emptyTeamData.items.length, 0);
    assert.equal(emptyTeamData.pagination.total, 0);
  });

  it('3. Enforces unauthenticated, unassigned-leader, cross-team, and employee isolation boundaries', async () => {
    // Unauthenticated
    setSession(null);
    const unauthRes = await tasksGet(new Request('http://localhost/api/tasks?search=Quarterly'));
    assert.equal(unauthRes.status, 401);

    // Team leader without assigned team -> 403
    setSession(leaderUnassigned);
    const unassignedRes = await tasksGet(new Request('http://localhost/api/tasks?search=Quarterly'));
    assert.equal(unassignedRes.status, 403);

    // Cross-team query parameter -> 403
    setSession(leaderA);
    const crossTeamRes = await tasksGet(new Request(`http://localhost/api/tasks?team=${teamB._id}`));
    assert.equal(crossTeamRes.status, 403);

    const crossDeptRes = await tasksGet(new Request(`http://localhost/api/tasks?department=${deptB._id}`));
    assert.equal(crossDeptRes.status, 403);

    // Searching keyword unique to Team B returns zero records
    const crossSearchRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=Bridge'));
    assert.equal(crossSearchRes.status, 200);
    assert.equal((await crossSearchRes.json()).pagination.total, 0);

    // Employee searching Team B or trying ?team=<teamB> is blocked/isolated
    setSession(empA1);
    const empCrossTeamRes = await tasksGet(new Request(`http://localhost/api/tasks?team=${teamB._id}&search=Bridge`));
    assert.equal(empCrossTeamRes.status, 403);

    // empA1 searching across Team A only sees tasks assigned to empA1 (never empA2's private task)
    const empSearchRes = await tasksGet(new Request('http://localhost/api/tasks?paginated=true&search=Annual'));
    assert.equal(empSearchRes.status, 200);
    assert.equal((await empSearchRes.json()).pagination.total, 0);
  });

  function derLen(len) {
    if (len < 128) return Buffer.from([len]);
    const bytes = [];
    let tmp = len;
    while (tmp > 0) {
      bytes.unshift(tmp & 0xff);
      tmp >>= 8;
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
  function createLoopbackTlsCert() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
    const sha256RsaAlg = derTag(0x30, [derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), Buffer.from([0x05, 0x00])]);
    const cnSeq = derTag(0x30, [derTag(0x31, [derTag(0x30, [derOid([0x55, 0x04, 0x03]), derTag(0x0c, Buffer.from('127.0.0.1', 'utf8'))])])]);
    const sanExt = derTag(0x30, [derOid([0x55, 0x1d, 0x11]), derTag(0x04, derTag(0x30, [derTag(0x87, Buffer.from([127, 0, 0, 1]))]))]);
    const now = new Date();
    const later = new Date(now.getTime() + 24 * 3600 * 1000);
    const tbs = derTag(0x30, [derTag(0xa0, derInt('02')), derInt('01'), sha256RsaAlg, cnSeq, derTag(0x30, [derUtcTime(now), derUtcTime(later)]), cnSeq, spkiDer, derTag(0xa3, derTag(0x30, [sanExt]))]);
    const sig = crypto.sign('RSA-SHA256', tbs, privateKey);
    const certDer = derTag(0x30, [tbs, sha256RsaAlg, derTag(0x03, Buffer.concat([Buffer.from([0x00]), sig]))]);
    const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
    return { cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  }

  it(
    '4. Verifies live Chromium UI task search, case-insensitivity, empty state, clear button, and mobile layout on /team-leader/dashboard',
    { timeout: 90000 },
    async (t) => {
      if (!fs.existsSync(path.join(process.cwd(), '.next', 'BUILD_ID'))) {
        t.skip('Skipping live Next.js browser UI test because .next build is absent');
        return;
      }

      const appPort = await allocateFreePort(3610);
      const proxyPort = await allocateFreePort(appPort + 40);
      const nextSecret = process.env.NEXTAUTH_SECRET;
      const nextLogs = [];
      const nextProc = spawn(
        process.execPath,
        [path.join(process.cwd(), 'scripts', 'start-enforced.mjs'), '--target=staging', '-p', String(appPort)],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            STAGING_DEPLOYMENT_AUTHORIZED: 'true',
            STAGING_AUTHORIZATION_REF: 'AUTH-TASKSEARCH-LOCAL-2026',
            STAGING_MONGODB_URI: testUri,
            MONGODB_URI: testUri,
            NEXTAUTH_SECRET: nextSecret,
            NEXTAUTH_URL: 'https://epms-staging.astu.edu.et',
            HEALTH_CHECK_TOKEN: 'TaskSearchHealthToken_24CharsMin!!',
            TRUST_PROXY: 'true',
            TRUSTED_PROXY_COUNT: '1',
            ENABLE_HSTS: 'false',
            EVIDENCE_STORAGE_PROVIDER: 'object_storage',
            PROFILE_STORAGE_PROVIDER: 'object_storage',
            S3_ENDPOINT: 'https://s3.internal.astu.edu.et/minio/staging',
            S3_REGION: 'us-east-1',
            S3_BUCKET: 'astu-epms-staging-private',
            S3_ACCESS_KEY_ID: 'AKIATESTLOCALKEY',
            S3_SECRET_ACCESS_KEY: 'SuperSecretTaskSearchS3KeyValueMin!!',
            EVIDENCE_AV_MODE: 'clamav_tcp',
            CLAMAV_HOST: '10.20.30.50',
            CLAMAV_PORT: '3310',
            REDIS_REST_URL: 'https://redis-staging.internal.astu.edu.et',
            REDIS_REST_TOKEN: 'TaskSearchRedisToken_24CharsMin!!',
            REDIS_STRICT_MODE: 'true',
            REDIS_ATOMIC_MODE: 'lua_eval',
            ENABLE_EMAIL_DELIVERY: 'false',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );
      nextProc.stdout?.on('data', (chunk) => nextLogs.push(String(chunk)));
      nextProc.stderr?.on('data', (chunk) => nextLogs.push(String(chunk)));

      const tlsCreds = createLoopbackTlsCert();
      const httpsProxy = https.createServer(tlsCreds, (req, res) => {
        const proxyReq = http.request(
          {
            hostname: '127.0.0.1',
            port: appPort,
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
      await new Promise((resolve) => httpsProxy.listen(proxyPort, '127.0.0.1', resolve));

      let browser = null;
      try {
        const deadline = Date.now() + 30000;
        let serverReady = false;
        while (Date.now() < deadline) {
          if (nextProc.exitCode !== null) {
            throw new Error(`Next.js exited early (${nextProc.exitCode}): ${nextLogs.join('')}`);
          }
          const status = await new Promise((resolve) => {
            const req = https.get(
              `https://127.0.0.1:${proxyPort}/api/health?probe=live`,
              { rejectUnauthorized: false },
              (res) => {
                res.resume();
                resolve(res.statusCode || 0);
              }
            );
            req.on('error', () => resolve(0));
            req.setTimeout(1500, () => {
              req.destroy();
              resolve(0);
            });
          });
          if (status === 200) {
            serverReady = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        if (!serverReady) {
          throw new Error(`Next.js did not become ready on port ${appPort}: ${nextLogs.join('')}`);
        }

        const leaderToken = await encode({
          token: {
            sub: String(leaderA._id),
            id: String(leaderA._id),
            name: `${leaderA.firstName} ${leaderA.lastName}`,
            email: leaderA.email,
            role: 'team-leader',
            departmentId: String(deptA._id),
            teamId: String(teamA._id),
            tokenVersion: 0,
            employeeId: leaderA.employeeId,
            firstName: leaderA.firstName,
            lastName: leaderA.lastName,
            fullName: `${leaderA.firstName} ${leaderA.lastName}`,
          },
          secret: nextSecret,
        });

        const emptyLeaderToken = await encode({
          token: {
            sub: String(leaderEmpty._id),
            id: String(leaderEmpty._id),
            name: `${leaderEmpty.firstName} ${leaderEmpty.lastName}`,
            email: leaderEmpty.email,
            role: 'team-leader',
            departmentId: String(deptA._id),
            teamId: String(teamEmpty._id),
            tokenVersion: 0,
            employeeId: leaderEmpty.employeeId,
            firstName: leaderEmpty.firstName,
            lastName: leaderEmpty.lastName,
            fullName: `${leaderEmpty.firstName} ${leaderEmpty.lastName}`,
          },
          secret: nextSecret,
        });

        browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

        // Leader A scenario: matching, case-insensitive, no-match, clear search, cross-team never rendered, mobile overflow 0
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true });
        await ctx.addCookies([
          {
            name: '__Secure-next-auth.session-token',
            value: leaderToken,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
          {
            name: 'next-auth.session-token',
            value: leaderToken,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        const page = await ctx.newPage();
        await page.goto(`https://127.0.0.1:${proxyPort}/team-leader/dashboard`, { waitUntil: 'networkidle' });

        await page.waitForSelector('[data-testid="team-leader-task-item"]');
        let visibleTitles = await page.locator('[data-testid="team-leader-task-item"] h3').allTextContents();
        assert.equal(visibleTitles.length, 2);
        assert.equal(visibleTitles.some((x) => x.includes('Bridge')), false);

        const searchBox = page.locator('#team-leader-task-search');
        await searchBox.focus();
        await searchBox.fill('ANNUAL');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="team-leader-task-item"]').length === 1);

        visibleTitles = await page.locator('[data-testid="team-leader-task-item"] h3').allTextContents();
        assert.deepEqual(visibleTitles, ['Annual Peer Collaboration Check']);

        // No match state
        await searchBox.fill('MissingTaskTokenXYZ');
        await page.keyboard.press('Enter');
        await page.getByText('No tasks matched "MissingTaskTokenXYZ".').waitFor({ state: 'visible' });

        // Clear search button restores full Team A list
        await page.getByRole('button', { name: 'Clear search & filters' }).click();
        await page.waitForFunction(() => document.querySelectorAll('[data-testid="team-leader-task-item"]').length === 2);

        // Mobile viewport overflow check
        await page.setViewportSize({ width: 390, height: 844 });
        const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.equal(overflowPx <= 0, true);
        await ctx.close();

        // Empty Team C scenario
        const emptyCtx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true });
        await emptyCtx.addCookies([
          {
            name: '__Secure-next-auth.session-token',
            value: emptyLeaderToken,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
          {
            name: 'next-auth.session-token',
            value: emptyLeaderToken,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        const emptyPage = await emptyCtx.newPage();
        await emptyPage.goto(`https://127.0.0.1:${proxyPort}/team-leader/dashboard`, { waitUntil: 'networkidle' });
        await emptyPage.getByText('No tasks have been created for your team yet.').waitFor({ state: 'visible' });
        await emptyCtx.close();
      } finally {
        if (browser) await browser.close().catch(() => {});
        await new Promise((resolve) => httpsProxy.close(resolve));
        nextProc.kill('SIGTERM');
      }
    }
  );
});
