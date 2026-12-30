import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { encode } from 'next-auth/jwt';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.cwd(), 'node_modules', 'playwright-core'));

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function allocateFreePort(startPort = 27060) {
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

function waitForPortOpen(proc, port, label, timeoutMs = 25000, getLogs = () => '') {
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
    const timer = setTimeout(
      () => finish(new Error(`Timed out waiting for ${label}:${port}. Logs: ${getLogs()}`)),
      timeoutMs
    );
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
    proc.once('exit', (code) => {
      finish(new Error(`${label} exited early with code ${code}. Logs: ${getLogs()}`));
    });
    probe();
  });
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
    derTag(0x04, derTag(0x30, [derTag(0x87, Buffer.from([127, 0, 0, 1])), derTag(0x82, Buffer.from('localhost', 'ascii'))])),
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

function makeJsonReq(url, method, body) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makePngFile(name = 'profile.png', seed = 9) {
  const buf = Buffer.alloc(96, seed);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return new File([buf], name, { type: 'image/png' });
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

const DB_PORT = await allocateFreePort(27060);
const DIRECT_URI = `mongodb://127.0.0.1:${DB_PORT}/admin?directConnection=true`;
const TEST_URI = `mongodb://127.0.0.1:${DB_PORT}/astu_qa_e2e?replicaSet=rs0`;

let mongodProc = null;
let tempDbDir = null;
let tempEvDir = null;
const origEvDir = process.env.EVIDENCE_LOCAL_DIR;
const origAvMode = process.env.EVIDENCE_AV_MODE;
const profileFilesCleanup = [];

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: EvaluationEvidence } = await import('@/models/EvaluationEvidence');
const { default: EvaluationAppeal } = await import('@/models/EvaluationAppeal');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: Notification } = await import('@/models/Notification');
const { default: MediaAsset } = await import('@/models/MediaAsset');
const { authOptions } = await import('@/lib/authOptions');
const { requireAuth } = await import('@/lib/authz');
const { renderEvaluationPdfBuffer } = await import('@/lib/reports/pdfRenderer');
const { createCsvReadableStream } = await import('@/lib/reports/csvExport');

const { POST: createDeptPost } = await import('@/app/api/admin/departments/route');
const { POST: createTeamPost } = await import('@/app/api/admin/teams/route');
const { POST: registerPost } = await import('@/app/api/auth/register/route');
const { POST: approveUserPost } = await import('@/app/api/admin/users/[id]/approve/route');
const { PUT: updateEmpPut } = await import('@/app/api/admin/employees/[id]/route');
const { POST: transferEmpPost } = await import('@/app/api/admin/employees/[id]/assignments/route');
const { GET: listEmpGet } = await import('@/app/api/admin/employees/route');
const { PUT: updateRolePut } = await import('@/app/api/roles/[id]/route');
const { PUT: empProfilePut } = await import('@/app/api/employee/profile/route');
const { GET: empResultGet } = await import('@/app/api/reports/evaluations/employee/[id]/route');
const { GET: orgSummaryGet } = await import('@/app/api/reports/evaluations/summary/route');
const { GET: exportGet } = await import('@/app/api/reports/evaluations/export/route');
const { GET: auditLogsGet } = await import('@/app/api/admin/audit-logs/route');
const { GET: teamMembersDetailGet } = await import('@/app/api/team/members/[id]/route');

const { POST: createTplPost } = await import('@/app/api/evaluation-templates/route');
const { POST: publishTplPost } = await import('@/app/api/evaluation-templates/[id]/publish/route');
const { POST: createCycPost } = await import('@/app/api/evaluation-cycles/route');
const { POST: launchCycPost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { POST: transCycPost } = await import('@/app/api/evaluation-cycles/[id]/transition/route');
const { POST: createAssignPost, GET: getAssignListGet } = await import('@/app/api/evaluation-assignments/route');
const { GET: getAssignGet } = await import('@/app/api/evaluation-assignments/[id]/route');
const { PUT: putRaters } = await import('@/app/api/evaluation-assignments/[id]/raters/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { POST: saveDraftPost } = await import('@/app/api/evaluations/save-draft/route');
const { POST: submitEvalPost } = await import('@/app/api/evaluations/submit/route');
const { POST: approveStepPost } = await import('@/app/api/evaluation-assignments/[id]/approve-step/route');
const { POST: finalizeAssignPost } = await import('@/app/api/evaluation-assignments/[id]/finalize/route');
const { POST: ackAssignPost } = await import('@/app/api/evaluation-assignments/[id]/acknowledge/route');
const { POST: appealAssignPost } = await import('@/app/api/evaluation-assignments/[id]/appeal/route');
const { POST: resolveAppealPost } = await import('@/app/api/evaluation-assignments/[id]/resolve-appeal/route');
const { POST: uploadEvidencePost } = await import('@/app/api/evaluation-evidence/route');
const { GET: downloadEvidenceGet } = await import('@/app/api/evaluation-evidence/[id]/route');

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

describe('Phase 3 Cross-Role End-to-End Scenarios, Adversarial Boundaries & NFR-02 Benchmarks', () => {
  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-qa-e2e-db-'));
    tempEvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-qa-e2e-ev-'));
    process.env.EVIDENCE_LOCAL_DIR = tempEvDir;
    process.env.EVIDENCE_AV_MODE = 'unconfigured_dev_stub';

    mongodProc = spawn(
      MONGOD_PATH,
      ['--replSet', 'rs0', '--dbpath', tempDbDir, '--port', String(DB_PORT), '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore', windowsHide: true }
    );
    await waitForPortOpen(mongodProc, DB_PORT, 'mongod-e2e');

    const { MongoClient } = mongoose.mongo;
    const client = await MongoClient.connect(DIRECT_URI);
    try {
      await client.db('admin').command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${DB_PORT}` }] },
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

    global.mongoose = { conn: null, promise: null };
    await connectDB();
    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      EvaluationTemplate.syncIndexes(),
      EvaluationCycle.syncIndexes(),
      EvaluationAssignment.syncIndexes(),
      Evaluation.syncIndexes(),
      EvaluationEvidence.syncIndexes(),
      EvaluationAppeal.syncIndexes(),
      EmploymentAssignment.syncIndexes(),
      AuditLog.syncIndexes(),
      Notification.syncIndexes(),
      MediaAsset.syncIndexes(),
    ]);
  });

  after(async () => {
    globalThis.__TEST_SESSION__ = null;
    for (const rel of profileFilesCleanup) {
      const full = path.join(process.cwd(), 'public', 'uploads', 'profiles', path.basename(rel));
      if (fs.existsSync(full)) fs.rmSync(full, { force: true });
    }
    if (origEvDir === undefined) delete process.env.EVIDENCE_LOCAL_DIR;
    else process.env.EVIDENCE_LOCAL_DIR = origEvDir;
    if (origAvMode === undefined) delete process.env.EVIDENCE_AV_MODE;
    else process.env.EVIDENCE_AV_MODE = origAvMode;

    await mongoose.disconnect().catch(() => {});
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
    if (tempEvDir && fs.existsSync(tempEvDir)) {
      fs.rmSync(tempEvDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
  });

  beforeEach(async () => {
    globalThis.__TEST_SESSION__ = null;
    await mongoose.connection.dropDatabase();
  });

  it('1. Executes full 15-step cross-role lifecycle across admin, team-leader, peer, and employee with verified exports & audits', async () => {
    const admin = await User.create({
      firstName: 'System',
      lastName: 'Admin',
      email: 'admin.e2e@astu.edu.et',
      password: 'Password1!',
      role: 'admin',
      employeeId: 'ADM-E2E-1',
      position: 'HR Director',
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
    });

    let teamLeader = await User.create({
      firstName: 'Beka',
      lastName: 'Lemma',
      email: 'leader.e2e@astu.edu.et',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'LDR-E2E-1',
      position: 'Research Lead',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
    });

    let peerUser = await User.create({
      firstName: 'Kalkidan',
      lastName: 'Tadesse',
      email: 'peer.e2e@astu.edu.et',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP-E2E-PEER',
      position: 'Lecturer',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
    });

    // Step 1: Admin creates College + Department, Team, and assigns Team Leader
    setSession(admin);
    const collegeRes = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'College of Computing',
        code: 'COC-E2E',
        unitType: 'college',
        manager: teamLeader._id.toString(),
      })
    );
    assert.equal(collegeRes.status, 201);
    const college = (await collegeRes.json()).department;

    const deptRes = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'Computer Science',
        code: 'CSE-E2E',
        unitType: 'department',
        parentUnit: college._id,
        manager: teamLeader._id.toString(),
      })
    );
    assert.equal(deptRes.status, 201);
    const dept = (await deptRes.json()).department;

    await User.updateMany(
      { _id: { $in: [teamLeader._id, peerUser._id] } },
      { $set: { department: dept._id } }
    );
    teamLeader.department = dept._id;
    peerUser.department = dept._id;

    const teamRes = await createTeamPost(
      makeJsonReq('http://localhost/api/admin/teams', 'POST', {
        name: 'Distributed Lab',
        code: 'DLAB',
        department: dept._id,
        leader: teamLeader._id.toString(),
        members: [peerUser._id.toString()],
      })
    );
    assert.equal(teamRes.status, 201);
    const team = (await teamRes.json()).team;
    teamLeader = await User.findById(teamLeader._id);
    peerUser = await User.findById(peerUser._id);

    // Step 2: Employee registers (escalation attempt rejected 403) -> valid employee registers -> Admin approves -> assigns to Dept & Team
    const blockedEscRes = await registerPost(
      makeJsonReq('http://localhost/api/auth/register', 'POST', {
        firstName: 'Esc',
        lastName: 'Attempt',
        email: 'esc.e2e@astu.edu.et',
        password: 'Password1!',
        role: 'admin',
      })
    );
    assert.equal(blockedEscRes.status, 403);

    const regRes = await registerPost(
      makeJsonReq('http://localhost/api/auth/register', 'POST', {
        firstName: 'Yohannes',
        lastName: 'Alemu',
        email: 'emp.e2e@astu.edu.et',
        password: 'Password1!',
      })
    );
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.user.role, 'employee');

    setSession(admin);
    const approveRes = await approveUserPost(
      makeJsonReq(`http://localhost/api/admin/users/${regJson.user.id}/approve`, 'POST', {
        decision: 'approve',
        reason: 'Verified faculty appointment',
      }),
      { params: Promise.resolve({ id: regJson.user.id }) }
    );
    assert.equal(approveRes.status, 200);

    await updateEmpPut(
      makeJsonReq(`http://localhost/api/admin/employees/${regJson.user.id}`, 'PUT', {
        employeeCategory: 'academic',
        position: 'Assistant Professor',
      }),
      { params: Promise.resolve({ id: regJson.user.id }) }
    );

    const assignOrgRes = await transferEmpPost(
      makeJsonReq(`http://localhost/api/admin/employees/${regJson.user.id}/assignments`, 'POST', {
        department: dept._id,
        team: team._id,
        supervisor: teamLeader._id.toString(),
        position: 'Assistant Professor',
        employeeCategory: 'academic',
        changeType: 'initial',
        reason: 'Faculty placement',
      }),
      { params: Promise.resolve({ id: regJson.user.id }) }
    );
    assert.equal(assignOrgRes.status, 201);
    const employee = await User.findById(regJson.user.id);

    // Step 3: Employee signs in & completes profile with avatar upload
    const authorize = authOptions.providers[0].options.authorize;
    const authEmp = await authorize({
      email: employee.email,
      password: 'Password1!',
      role: 'employee',
    });
    assert.ok(authEmp && authEmp.role === 'employee');

    setSession(employee);
    const profileFd = new FormData();
    profileFd.append('phone', '+251911223344');
    profileFd.append('specialization', 'Distributed Systems');
    profileFd.append('skills', JSON.stringify(['Go', 'MongoDB']));
    profileFd.append('photo', makePngFile('yohannes.png', 4));
    const profRes = await empProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: profileFd })
    );
    assert.equal(profRes.status, 200);
    const updatedProfile = (await profRes.json()).user;
    profileFilesCleanup.push(updatedProfile.profileImage);

    // Step 4 & 5: Admin creates & publishes Template, creates & launches Cycle -> Employee assigned
    setSession(admin);
    const tplRes = await createTplPost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: 'ASTU-E2E-2026',
        name: 'ASTU E2E Appraisal Template',
        applicableCategories: ['academic'],
        ratingScale: {
          scaleType: 'discrete_likert',
          min: 1,
          max: 4,
          step: 1,
          normalizationMode: 'proportional_max',
          roundingPrecision: 2,
        },
        components: [
          {
            componentKey: 'self',
            evaluationType: 'self',
            label: 'Self Evaluation',
            weight: 30,
            required: true,
            enabled: true,
            allowCustomGoals: true,
            maxCustomGoalWeight: 50,
            sections: [
              {
                sectionKey: 'core',
                title: 'Teaching',
                criteria: [{ criterionKey: 'c_teach', title: 'Teaching', weight: 50, requiresEvidence: true }],
              },
            ],
          },
          {
            componentKey: 'peer',
            evaluationType: 'peer',
            label: 'Peer Evaluation',
            weight: 20,
            required: true,
            enabled: true,
            sections: [
              {
                sectionKey: 'collab',
                title: 'Collaboration',
                criteria: [{ criterionKey: 'c_peer', title: 'Colleague Support', weight: 100 }],
              },
            ],
          },
          {
            componentKey: 'supervisor',
            evaluationType: 'supervisor',
            label: 'Supervisor Appraisal',
            weight: 50,
            required: true,
            enabled: true,
            sections: [
              {
                sectionKey: 'delivery',
                title: 'Delivery',
                criteria: [{ criterionKey: 'c_sup', title: 'Research Output', weight: 100 }],
              },
            ],
          },
        ],
        approvalChainTemplate: [
          { stepOrder: 1, approverRule: 'unit_manager' },
          { stepOrder: 2, approverRule: 'hr_admin' },
        ],
      })
    );
    assert.equal(tplRes.status, 201);
    const tpl = await tplRes.json();
    await publishTplPost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', { lockVersion: tpl.lockVersion }),
      { params: Promise.resolve({ id: tpl._id }) }
    );

    const cycRes = await createCycPost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'E2E-2026-S1',
        name: '2026 Semester 1 E2E',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        requireMultiStepApproval: true,
        appealConfig: { enabled: true, windowDays: 14, adjudicatorRule: 'hr_admin' },
        visibilityPolicy: {
          peerAnonymity: 'anonymous',
          blindSupervisorUntilSelfSubmitted: true,
          releaseDetailsToEvaluateeOn: 'finalized',
          minGroupSizeForStats: 1,
        },
        eligibilityRules: { unitIds: [dept._id.toString()] },
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: tpl.version }],
      })
    );
    assert.equal(cycRes.status, 201);
    const cyc = await cycRes.json();
    const launchRes = await launchCycPost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cyc._id}/launch`, 'POST', { lockVersion: cyc.lockVersion }),
      { params: Promise.resolve({ id: cyc._id }) }
    );
    assert.equal(launchRes.status, 200);

    let assign = await EvaluationAssignment.findOne({ cycle: cyc._id, evaluatee: employee._id }).lean();
    assert.ok(assign);

    // Assign peer rater by Team Leader
    setSession(teamLeader);
    const raterRes = await putRaters(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/raters`, 'PUT', {
        lockVersion: assign.lockVersion,
        componentKey: 'peer',
        evaluatorIds: [peerUser._id.toString()],
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(raterRes.status, 200);
    assign = await raterRes.json();

    // Custom Goal: Employee submits, Team Leader approves
    setSession(employee);
    const goalSubRes = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/goals`, 'PUT', {
        lockVersion: assign.lockVersion,
        componentKey: 'self',
        action: 'submit_for_approval',
        goals: [{ goalId: 'g_e2e', title: 'Publish Distributed Paper', weight: 50 }],
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(goalSubRes.status, 200);
    assign = await goalSubRes.json();

    setSession(teamLeader);
    const goalAppRes = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/goals`, 'PUT', {
        lockVersion: assign.lockVersion,
        componentKey: 'self',
        action: 'approve',
        goals: [{ goalId: 'g_e2e', title: 'Publish Distributed Paper', weight: 50 }],
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(goalAppRes.status, 200);

    // Step 6 & 7: Employee uploads evidence + saves draft + submits Self evaluation; Peer & Supervisor submit
    setSession(employee);
    const evFd = new FormData();
    evFd.append('file', new File([Buffer.from('%PDF-1.4\n%%EOF')], 'syllabus-አማርኛ.pdf', { type: 'application/pdf' }));
    evFd.append('assignmentId', assign._id.toString());
    evFd.append('criterionKey', 'c_teach');
    const upEvRes = await uploadEvidencePost(
      new Request('http://localhost/api/evaluation-evidence', { method: 'POST', body: evFd })
    );
    assert.equal(upEvRes.status, 201);
    const uploadedEv = await upEvRes.json();

    const draftRes = await saveDraftPost(
      makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
        assignmentId: assign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_teach', rawRating: 4, evidenceIds: [uploadedEv._id] }],
      })
    );
    assert.equal(draftRes.status, 200);

    const selfSubRes = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_teach', rawRating: 4, evidenceIds: [uploadedEv._id] },
          { criterionKey: 'g_e2e', rawRating: 3 },
        ],
      })
    );
    assert.equal(selfSubRes.status, 200); // (100*0.5 + 75*0.5) = 87.5

    setSession(peerUser);
    const peerSubRes = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assign._id.toString(),
        componentKey: 'peer',
        criteriaResponses: [{ criterionKey: 'c_peer', rawRating: 4 }],
      })
    );
    assert.equal(peerSubRes.status, 200); // 100

    setSession(teamLeader);
    const supSubRes = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assign._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 2 }],
      })
    );
    assert.equal(supSubRes.status, 200); // 50

    // Step 8 & 9: Admin (or delegated non-rater unit manager) cannot approve if component rater, so Admin (non-rater!) approves both steps & finalizes
    // Wait: teamLeader rated 'supervisor' so SoD blocks teamLeader from approving step 1 -> Admin steps in (authoritative org override/hr_admin).
    setSession(teamLeader);
    const sodBlockStep1 = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: (await peerSubRes.json()).lockVersion + 1,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(sodBlockStep1.status, 403);

    setSession(admin);
    const freshAfterSubmits = await EvaluationAssignment.findById(assign._id).lean();
    const s1Res = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: freshAfterSubmits.lockVersion,
        decision: 'approve',
        comments: 'Unit chair endorsement verified',
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(s1Res.status, 200);
    const s1Assign = await s1Res.json();

    const s2Res = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/approve-step`, 'POST', {
        stepOrder: 2,
        lockVersion: s1Assign.lockVersion,
        decision: 'approve',
        comments: 'HR final approval',
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(s2Res.status, 200);
    const s2Assign = await s2Res.json();

    const finRes = await finalizeAssignPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/finalize`, 'POST', {
        lockVersion: s2Assign.lockVersion,
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(finRes.status, 200);
    const finalized = await finRes.json();
    // Composite: 87.5*0.3 + 100*0.2 + 50*0.5 = 26.25 + 20 + 25 = 71.25
    assert.equal(finalized.finalScoreSummary.compositeScore, 71.25);

    // Step 10, 11, 12: Employee views finalized dossier, acknowledges, appeals -> Admin resolves appeal
    setSession(employee);
    const empDossier = await (
      await getAssignGet(new Request(`http://localhost/api/evaluation-assignments/${assign._id}`), {
        params: Promise.resolve({ id: assign._id.toString() }),
      })
    ).json();
    assert.equal(empDossier.finalScoreSummary.compositeScore, 71.25);
    assert.equal(
      empDossier.raters.find((r) => r.evaluationType === 'peer').evaluator,
      null,
      'Peer evaluator identity stays masked'
    );

    const ackRes = await ackAssignPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/acknowledge`, 'POST', {
        lockVersion: finalized.lockVersion,
        comments: 'Acknowledged with feedback noted',
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(ackRes.status, 200);
    const acked = await ackRes.json();

    const appRes = await appealAssignPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/appeal`, 'POST', {
        lockVersion: acked.lockVersion,
        reason: 'Journal indexing letter arrived post-submission for research score reconsideration.',
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(appRes.status, 201);
    const appealed = (await appRes.json()).assignment;

    setSession(admin);
    const resAppealRes = await resolveAppealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assign._id}/resolve-appeal`, 'POST', {
        lockVersion: appealed.lockVersion,
        decision: 'upheld',
        resolutionNotes: 'Accepted verified Scopus indexing documentation.',
        adjustedCompositeScore: 76.25,
      }),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(resAppealRes.status, 200);

    // Step 13, 14, 15: Reports accuracy, PDF/CSV export, and complete AuditLogs verification
    const empSummaryRes = await empResultGet(
      new Request(`http://localhost/api/reports/evaluations/employee/${employee._id}`),
      { params: Promise.resolve({ id: employee._id.toString() }) }
    );
    assert.equal(empSummaryRes.status, 200);
    const empSummary = await empSummaryRes.json();
    assert.equal(empSummary.cycles[0].compositeScore, 71.25);
    assert.equal(empSummary.cycles[0].appeal.adjustedCompositeScore, 76.25);

    const orgSummaryRes = await orgSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/summary?cycleId=${cyc._id}`)
    );
    assert.equal(orgSummaryRes.status, 200);
    const orgSummary = await orgSummaryRes.json();
    assert.equal(orgSummary.completionSummary.appeal_resolved, 1);

    const pdfRes = await exportGet(
      new Request(`http://localhost/api/reports/evaluations/export?format=pdf&scope=employee&userId=${employee._id}`)
    );
    assert.equal(pdfRes.status, 200);
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    const csvRes = await exportGet(
      new Request(`http://localhost/api/reports/evaluations/export?format=csv&scope=summary&cycleId=${cyc._id}`)
    );
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('71.25'));

    const auditsRes = await auditLogsGet(new Request('http://localhost/api/admin/audit-logs?limit=100'));
    assert.equal(auditsRes.status, 200);
    const auditActions = new Set((await auditsRes.json()).logs.map((l) => l.action));
    for (const expectedAction of [
      'DEPARTMENT_CREATED',
      'TEAM_CREATED',
      'USER_APPROVED',
      'EVALUATION_TEMPLATE_PUBLISHED',
      'EVALUATION_CYCLE_LAUNCHED',
      'EVALUATION_SUBMITTED',
      'EVALUATION_FINALIZED',
      'EVALUATION_ACKNOWLEDGED',
      'EVALUATION_APPEAL_SUBMITTED',
      'EVALUATION_APPEAL_RESOLVED',
      'EVALUATION_REPORT_EXPORTED',
    ]) {
      assert.ok(auditActions.has(expectedAction), `Expected audit action ${expectedAction}`);
    }
  });

  it('2. Blocks adversarial boundaries + live session deactivation AND measures NFR-02 local performance baselines', async (t) => {
    const deptA = await Department.create({ name: 'Dept Alpha', code: 'DA-E2E', unitType: 'department', isActive: true });
    const deptB = await Department.create({ name: 'Dept Beta', code: 'DB-E2E', unitType: 'department', isActive: true });
    const teamA = await Team.create({ name: 'Team A', code: 'TA-E2E', department: deptA._id, isActive: true });
    const teamB = await Team.create({ name: 'Team B', code: 'TB-E2E', department: deptB._id, isActive: true });

    const admin = await User.create({
      firstName: 'Admin',
      lastName: 'Bench',
      email: 'admin.bench@astu.edu.et',
      password: 'Password1!',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
    });
    const leaderA = await User.create({
      firstName: 'Leader',
      lastName: 'Alpha',
      email: 'leader.alpha@astu.edu.et',
      password: 'Password1!',
      role: 'team-leader',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
    });
    const empA = await User.create({
      firstName: 'Emp',
      lastName: 'Alpha',
      email: 'emp.alpha@astu.edu.et',
      password: 'Password1!',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      supervisor: leaderA._id,
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    const empB = await User.create({
      firstName: 'Emp',
      lastName: 'Beta',
      email: 'emp.beta@astu.edu.et',
      password: 'Password1!',
      role: 'employee',
      department: deptB._id,
      team: teamB._id,
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });

    // Cross-team & role escalation checks
    setSession(leaderA);
    assert.equal(
      (await teamMembersDetailGet(new Request(`http://localhost/api/team/members/${empB._id}`), { params: { id: empB._id.toString() } })).status,
      403
    );

    setSession(empA);
    assert.equal(
      (await empProfilePut(makeJsonReq('http://localhost/api/employee/profile', 'PUT', { role: 'admin' }))).status,
      403
    );
    assert.equal(
      (await createTplPost(makeJsonReq('http://localhost/api/evaluation-templates', 'POST', { templateKey: 'X', name: 'X' }))).status,
      403
    );

    // Account deactivation during active JWT session immediately fails requireAuth()!
    const activeTokenSession = {
      user: {
        id: empA._id.toString(),
        email: empA.email,
        role: empA.role,
        tokenVersion: empA.tokenVersion ?? 0,
      },
    };
    setSession(admin);
    const deactRes = await updateRolePut(
      makeJsonReq(`http://localhost/api/roles/${empA._id}`, 'PUT', { isActive: false }),
      { params: { id: empA._id.toString() } }
    );
    assert.equal(deactRes.status, 200);
    globalThis.__TEST_SESSION__ = activeTokenSession;
    const staleAuth = await requireAuth();
    assert.equal(staleAuth.ok, false);
    assert.equal(staleAuth.response.status, 401);

    // Re-activate empA for benchmark
    setSession(admin);
    await updateRolePut(
      makeJsonReq(`http://localhost/api/roles/${empA._id}`, 'PUT', { isActive: true }),
      { params: { id: empA._id.toString() } }
    );

    // Seed 100 synthetic users & 100 assignments for NFR-02 local latency baselines
    const bulkUsers = [];
    for (let i = 0; i < 100; i += 1) {
      bulkUsers.push({
        firstName: `Bench${i}`,
        lastName: 'Staff',
        email: `bench.${i}@astu.edu.et`,
        password: 'Password1!',
        role: 'employee',
        employeeId: `BNCH-${String(i).padStart(4, '0')}`,
        department: i % 2 === 0 ? deptA._id : deptB._id,
        team: i % 2 === 0 ? teamA._id : teamB._id,
        employeeCategory: 'academic',
        employmentStatus: 'active',
        isActive: true,
        approvalStatus: 'approved',
      });
    }
    const insertedUsers = await User.insertMany(bulkUsers);

    const tpl = await EvaluationTemplate.create({
      templateKey: 'BENCH-TPL',
      version: 1,
      name: 'Benchmark Template',
      status: 'published',
      applicableCategories: ['academic'],
      ratingScale: { scaleType: 'discrete_likert', min: 1, max: 4, step: 1, normalizationMode: 'proportional_max', roundingPrecision: 2 },
      components: [
        {
          componentKey: 'self',
          evaluationType: 'self',
          label: 'Self',
          weight: 100,
          required: true,
          enabled: true,
          sections: [{ sectionKey: 's1', title: 'S1', criteria: [{ criterionKey: 'c1', title: 'C1', weight: 100 }] }],
        },
      ],
      createdBy: admin._id,
    });
    const benchCyc = await EvaluationCycle.create({
      code: 'BENCH-2026',
      name: 'Benchmark Cycle',
      cycleType: 'annual',
      periodStart: new Date('2026-01-01'),
      periodEnd: new Date('2026-12-31'),
      status: 'draft',
      eligibilityRules: { categories: ['academic'] },
      templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: 1 }],
      createdBy: admin._id,
    });

    const rssBefore = process.memoryUsage().rss;
    const tLaunchStart = performance.now();
    const benchLaunchRes = await launchCycPost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${benchCyc._id}/launch`, 'POST', {
        lockVersion: benchCyc.lockVersion,
      }),
      { params: Promise.resolve({ id: benchCyc._id.toString() }) }
    );
    const launchMs = Number((performance.now() - tLaunchStart).toFixed(2));
    assert.equal(benchLaunchRes.status, 200);

    // Concurrent duplicate submission race check on one benchmark assignment
    const firstAssign = await EvaluationAssignment.findOne({ cycle: benchCyc._id, evaluatee: insertedUsers[0]._id }).lean();
    setSession(insertedUsers[0]);
    const tRaceStart = performance.now();
    const [race1, race2] = await Promise.all([
      submitEvalPost(
        makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
          assignmentId: firstAssign._id.toString(),
          componentKey: 'self',
          criteriaResponses: [{ criterionKey: 'c1', rawRating: 4 }],
        })
      ),
      submitEvalPost(
        makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
          assignmentId: firstAssign._id.toString(),
          componentKey: 'self',
          criteriaResponses: [{ criterionKey: 'c1', rawRating: 3 }],
        })
      ),
    ]);
    const concurrentSubMs = Number((performance.now() - tRaceStart).toFixed(2));
    assert.deepEqual([race1.status, race2.status].sort(), [200, 409]);

    // Directory search & org analytics p50/p95 across 10 iterations
    setSession(admin);
    const dirTimes = [];
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now();
      const r = await listEmpGet(new Request('http://localhost/api/admin/employees?search=Bench&limit=20'));
      assert.equal(r.status, 200);
      dirTimes.push(performance.now() - t0);
    }

    const repTimes = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.now();
      const r = await orgSummaryGet(new Request(`http://localhost/api/reports/evaluations/summary?cycleId=${benchCyc._id}`));
      assert.equal(r.status, 200);
      repTimes.push(performance.now() - t0);
    }

    // PDF & 500-row CSV timing
    const tPdf = performance.now();
    const pdfBuf = await renderEvaluationPdfBuffer({
      title: 'ASTU Performance Benchmark / የአፈጻጸም ሙከራ',
      subtitle: '100-staff benchmark verification',
      metadataPairs: [{ label: 'Scale', value: '100 Assignments' }],
      summaryMetrics: [{ label: 'Rows', value: '100' }],
      tables: [
        {
          sectionTitle: 'Sample Rows',
          columns: [
            { header: 'Employee / ሰራተኛ', key: 'name', width: 250 },
            { header: 'Score', key: 'score', width: 100, align: 'right' },
          ],
          rows: Array.from({ length: 50 }, (_, idx) => ({ name: `Staff ${idx} / ሰራተኛ ${idx}`, score: '85%' })),
        },
      ],
    });
    const pdfMs = Number((performance.now() - tPdf).toFixed(2));
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    const tCsv = performance.now();
    const csvStream = createCsvReadableStream({
      columns: [
        { header: 'ID', key: 'id' },
        { header: 'Name', key: 'name' },
        { header: 'Score', key: 'score' },
      ],
      rowChunksAsyncIterable: (async function* () {
        yield Array.from({ length: 500 }, (_, idx) => ({ id: idx, name: `=CMD|Staff-${idx}`, score: 90 }));
      })(),
    });
    const csvText = await new Response(csvStream).text();
    const csvMs = Number((performance.now() - tCsv).toFixed(2));
    assert.ok(csvText.includes("'=CMD"));

    const rssAfter = process.memoryUsage().rss;
    const metrics = {
      cycleLaunch100UsersMs: launchMs,
      concurrentSubmitRaceMs: concurrentSubMs,
      directorySearchP50Ms: percentile(dirTimes, 50),
      directorySearchP95Ms: percentile(dirTimes, 95),
      orgAnalyticsP50Ms: percentile(repTimes, 50),
      orgAnalyticsP95Ms: percentile(repTimes, 95),
      bilingualPdfMs: pdfMs,
      bilingualPdfBytes: pdfBuf.length,
      csvStream500RowsMs: csvMs,
      rssDeltaMb: Number(((rssAfter - rssBefore) / (1024 * 1024)).toFixed(2)),
    };
    t.diagnostic(`NFR02_BENCHMARK=${JSON.stringify(metrics)}`);
    assert.ok(metrics.directorySearchP95Ms < 3000);
    assert.ok(metrics.orgAnalyticsP95Ms < 3000);
    assert.ok(metrics.bilingualPdfMs < 5000);
    assert.ok(metrics.csvStream500RowsMs < 2000);
  });

  it(
    '3. Executes live Chrome browser UI E2E round-trip across login, profile, evaluation submission, review & role isolation',
    { timeout: 120000 },
    async (t) => {
      assert.equal(
        fs.existsSync(path.join(process.cwd(), '.next', 'BUILD_ID')),
        true,
        'Production build (.next) must exist before browser UI E2E check'
      );

      const dept = await Department.create({ name: 'Electrical Eng', code: 'EE-UI', unitType: 'department', isActive: true });
      const team = await Team.create({ name: 'Embedded UI Team', code: 'EUT', department: dept._id, isActive: true });
      const leader = await User.create({
        firstName: 'UI',
        lastName: 'Leader',
        email: 'leader.ui@astu.edu.et',
        password: 'Password1!',
        role: 'team-leader',
        department: dept._id,
        team: team._id,
        employeeId: 'UI-LDR-1',
        isActive: true,
        approvalStatus: 'approved',
      });
      const employee = await User.create({
        firstName: 'UI',
        lastName: 'Employee',
        email: 'emp.ui@astu.edu.et',
        password: 'Password1!',
        role: 'employee',
        department: dept._id,
        team: team._id,
        supervisor: leader._id,
        employeeCategory: 'academic',
        employeeId: 'UI-EMP-1',
        isActive: true,
        approvalStatus: 'approved',
      });
      const admin = await User.create({
        firstName: 'UI',
        lastName: 'Admin',
        email: 'admin.ui@astu.edu.et',
        password: 'Password1!',
        role: 'admin',
        employeeId: 'UI-ADM-1',
        isActive: true,
        approvalStatus: 'approved',
      });
      await Team.findByIdAndUpdate(team._id, { leader: leader._id, members: [leader._id, employee._id] });

      const tpl = await EvaluationTemplate.create({
        templateKey: 'UI-E2E-TPL',
        version: 1,
        name: 'UI E2E Template',
        status: 'published',
        applicableCategories: ['academic'],
        ratingScale: { scaleType: 'discrete_likert', min: 1, max: 4, step: 1, normalizationMode: 'proportional_max', roundingPrecision: 2 },
        components: [
          {
            componentKey: 'self',
            evaluationType: 'self',
            label: 'Self Component',
            weight: 100,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's1', title: 'S1', criteria: [{ criterionKey: 'c_ui', title: 'UI Teaching', weight: 100 }] }],
          },
        ],
        createdBy: admin._id,
      });

      const cyc = await EvaluationCycle.create({
        code: 'UI-2026',
        name: 'UI Browser E2E Cycle',
        cycleType: 'semester',
        periodStart: new Date('2026-01-01'),
        periodEnd: new Date('2026-12-31'),
        status: 'active',
        createdBy: admin._id,
      });

      const assign = await EvaluationAssignment.create({
        cycle: cyc._id,
        evaluatee: employee._id,
        template: tpl._id,
        templateVersion: 1,
        orgSnapshot: {
          department: dept._id,
          departmentName: dept.name,
          team: team._id,
          teamName: team.name,
          supervisor: leader._id,
          employeeCategory: 'academic',
        },
        templateSnapshot: {
          ratingScale: tpl.ratingScale,
          components: tpl.components,
          performanceBands: [],
          missingComponentPolicy: 'fail_completeness',
          approvalChainTemplate: [],
        },
        raters: [{ componentKey: 'self', evaluator: employee._id, evaluationType: 'self', status: 'pending' }],
        overallStatus: 'pending',
      });

      const appPort = await allocateFreePort(3460);
      const proxyPort = await allocateFreePort(3510);
      const redisPort = await allocateFreePort(3560);
      const tlsCreds = createEphemeralLoopbackCert();
      const caFile = path.join(tempEvDir, 'qa-local-ca.pem');
      fs.writeFileSync(caFile, tlsCreds.cert);

      // Ephemeral loopback Upstash-compatible HTTPS stub so Redis strict rate-limiting executes locally with zero network
      const redisStub = https.createServer(tlsCreds, (req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          let payload = null;
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            payload = null;
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          if (req.url?.includes('/pipeline') && Array.isArray(payload)) {
            res.end(JSON.stringify(payload.map(() => ({ result: 1 }))));
          } else {
            res.end(JSON.stringify({ result: [1, 1, 900] }));
          }
        });
      });
      await new Promise((resolve) => redisStub.listen(redisPort, '127.0.0.1', resolve));

      const proxyAgent = new http.Agent({ keepAlive: false });
      const httpsProxy = https.createServer(tlsCreds, (req, res) => {
        let aborted = false;
        req.on('aborted', () => {
          aborted = true;
          proxyReq.destroy();
        });
        const proxyReq = http.request(
          {
            hostname: '127.0.0.1',
            port: appPort,
            path: req.url,
            method: req.method,
            agent: proxyAgent,
            headers: {
              ...req.headers,
              host: `127.0.0.1:${proxyPort}`,
              'x-forwarded-proto': 'https',
              'x-forwarded-host': `127.0.0.1:${proxyPort}`,
              'x-forwarded-for': '127.0.0.1',
            },
          },
          (proxyRes) => {
            if (!aborted && !res.writableEnded) {
              res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
              proxyRes.pipe(res, { end: true });
            }
          }
        );
        proxyReq.on('error', () => {
          if (!aborted && !res.headersSent && !res.writableEnded) {
            res.writeHead(502);
            res.end('Bad Gateway');
          }
        });
        req.pipe(proxyReq, { end: true });
      });
      await new Promise((resolve) => httpsProxy.listen(proxyPort, '127.0.0.1', resolve));

      const nextSecret = 'QaE2eBrowserTestSecret_Minimum32Chars!!';
      const nextProc = spawn(
        process.execPath,
        [path.join(process.cwd(), 'scripts', 'start-enforced.mjs'), '--target=staging', '-p', String(appPort)],
        {
          cwd: process.cwd(),
          env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            NODE_EXTRA_CA_CERTS: caFile,
            STAGING_DEPLOYMENT_AUTHORIZED: 'true',
            STAGING_AUTHORIZATION_REF: 'AUTH-QA-E2E-LOCAL-2026',
            STAGING_MONGODB_URI: TEST_URI,
            MONGODB_URI: TEST_URI,
            NEXTAUTH_SECRET: nextSecret,
            NEXTAUTH_URL: `https://127.0.0.1:${proxyPort}`,
            HEALTH_CHECK_TOKEN: 'QaE2eHealthCheckToken_24CharsMin!!',
            TRUST_PROXY: 'true',
            TRUSTED_PROXY_COUNT: '1',
            ENABLE_HSTS: 'false',
            EVIDENCE_STORAGE_PROVIDER: 'object_storage',
            PROFILE_STORAGE_PROVIDER: 'object_storage',
            S3_ENDPOINT: 'https://s3.internal.astu.edu.et/minio/staging',
            S3_REGION: 'us-east-1',
            S3_BUCKET: 'astu-epms-staging-private',
            S3_ACCESS_KEY_ID: 'AKIAQAE2ESTAGING',
            S3_SECRET_ACCESS_KEY: 'SuperSecretQaE2eS3KeyValueMinimum!!',
            EVIDENCE_AV_MODE: 'clamav_tcp',
            CLAMAV_HOST: '10.20.30.50',
            CLAMAV_PORT: '3310',
            REDIS_REST_URL: `https://localhost:${redisPort}`,
            REDIS_REST_TOKEN: 'QaE2eRedisToken_24CharsMinimum!!',
            REDIS_STRICT_MODE: 'true',
            REDIS_ATOMIC_MODE: 'lua_eval',
            ENABLE_EMAIL_DELIVERY: 'false',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );
      let nextLogs = '';
      const appendLog = (chunk) => {
        nextLogs = (nextLogs + chunk.toString()).slice(-3000);
      };
      nextProc.stdout?.on('data', appendLog);
      nextProc.stderr?.on('data', appendLog);

      let browser = null;
      try {
        await waitForPortOpen(nextProc, appPort, 'next-ui-e2e', 30000, () => nextLogs);
        await new Promise((r) => setTimeout(r, 800));
        if (nextProc.exitCode !== null) {
          throw new Error(`next-ui-e2e exited immediately after listening with code ${nextProc.exitCode}. Logs:\n${nextLogs}`);
        }
        const baseUrl = `https://127.0.0.1:${proxyPort}`;

        browser = await chromium.launch({
          executablePath: CHROME_PATH,
          headless: true,
          args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
        });
        t.diagnostic(`CHROME_VERSION=${browser.version()}`);

        const pageErrors = [];
        const server5xx = [];
        const ctxEmp = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
        const page = await ctxEmp.newPage();
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
          if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
        });

        // 1) Employee authenticates via real UI login form
        const tLoginStart = performance.now();
        await page.goto(`${baseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: /Employee Portal/i }).click();
        await page.locator('#login-email').fill(employee.email);
        await page.locator('#login-password').fill('Password1!');
        await page.getByRole('button', { name: /Login to Employee Portal/i }).click();
        await page.waitForURL('**/employee/employee-dashboard', { timeout: 15000 });
        const loginUiMs = Number((performance.now() - tLoginStart).toFixed(2));

        // Unauthorized role check via UI navigation
        await page.goto(`${baseUrl}/admin/dashboard`, { waitUntil: 'domcontentloaded' });
        await page.waitForURL('**/unauthorized', { timeout: 15000 });
        assert.ok(page.url().includes('/unauthorized'), `Expected redirect to /unauthorized, got ${page.url()}`);

        // Employee dossier & submit via Chrome UI
        await page.goto(`${baseUrl}/evaluations/assignments/${assign._id}`, { waitUntil: 'domcontentloaded' });
        await page.locator('#crit-c_ui').waitFor({ timeout: 15000 });
        await page.locator('#crit-c_ui').fill('4');
        await page.getByRole('button', { name: /Submit Component Evaluation/i }).click();
        await page.getByText(/Evaluation submitted cleanly/i).waitFor({ timeout: 15000 });

        const dbAssignAfterUi = await EvaluationAssignment.findById(assign._id).lean();
        assert.equal(dbAssignAfterUi.overallStatus, 'ready_for_review');
        await page.waitForLoadState('load').catch(() => {});
        await ctxEmp.close();

        // 2) Admin Chrome session check across portals
        const adminCookie = await encode({
          token: {
            sub: admin._id.toString(),
            id: admin._id.toString(),
            email: admin.email,
            name: 'UI Admin',
            role: 'admin',
            employeeId: admin.employeeId,
            tokenVersion: 0,
          },
          secret: nextSecret,
        });
        const ctxAdm = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true });
        await ctxAdm.addCookies([
          {
            name: '__Secure-next-auth.session-token',
            value: adminCookie,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
          {
            name: 'next-auth.session-token',
            value: adminCookie,
            domain: '127.0.0.1',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        const admPage = await ctxAdm.newPage();
        admPage.on('pageerror', (err) => pageErrors.push(err.message));
        admPage.on('response', (res) => {
          if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
        });

        await admPage.goto(`${baseUrl}/evaluations/reports`, { waitUntil: 'domcontentloaded' });
        await admPage.getByRole('heading', { name: /Evaluation Transcripts & Analytics/i }).waitFor({ timeout: 15000 });
        await admPage.goto(`${baseUrl}/admin/audit-logs`, { waitUntil: 'domcontentloaded' });
        await admPage.getByText('EVALUATION_SUBMITTED').first().waitFor({ timeout: 15000 });
        await admPage.waitForLoadState('load').catch(() => {});
        await ctxAdm.close();

        t.diagnostic(`CHROME_LOGIN_DASHBOARD_MS=${loginUiMs}`);
        assert.deepEqual(pageErrors, [], `Unexpected browser pageerrors: ${pageErrors.join('; ')}`);
        assert.deepEqual(server5xx, [], `Unexpected HTTP 5xx responses: ${server5xx.join('; ')}`);
      } catch (err) {
        assert.fail(`${err?.message || err}\n[nextExitCode=${nextProc.exitCode}] [nextLogs]:\n${nextLogs}`);
      } finally {
        if (browser) await browser.close().catch(() => {});
        if (nextProc && !nextProc.killed) {
          nextProc.kill('SIGTERM');
          await new Promise((r) => setTimeout(r, 600));
        }
        await new Promise((resolve) => httpsProxy.close(resolve));
        await new Promise((resolve) => redisStub.close(resolve));
      }
    }
  );
});
