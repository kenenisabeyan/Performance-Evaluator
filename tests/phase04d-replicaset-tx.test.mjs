import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27036;
const DIRECT_URI = `mongodb://127.0.0.1:${TEST_PORT}/admin?directConnection=true`;
const RS_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04d_replicaset?replicaSet=rs0`;

let mongodProc = null;
let tempDbDir = null;

process.env.MONGODB_URI = RS_URI;

function waitForPort(proc, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for mongod')), timeoutMs);
    const onData = (chunk) => {
      if (chunk.toString().includes('Waiting for connections')) {
        clearTimeout(timer);
        resolve();
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`mongod exited early (${code})`));
    });
  });
}

async function initiateReplicaSet() {
  const { MongoClient } = mongoose.mongo;
  const client = await MongoClient.connect(DIRECT_URI);
  try {
    await client.db('admin').command({
      replSetInitiate: {
        _id: 'rs0',
        members: [{ _id: 0, host: `127.0.0.1:${TEST_PORT}` }],
      },
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const status = await client.db('admin').command({ replSetGetStatus: 1 });
      if (status?.myState === 1) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    await client.close();
  }
}

const { default: connectDB, withTransaction } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { default: EvaluationAppeal } = await import('@/models/EvaluationAppeal');
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: Notification } = await import('@/models/Notification');
const { default: AuditLog } = await import('@/models/AuditLog');

const { POST: createTemplatePost } = await import('@/app/api/evaluation-templates/route');
const { POST: publishTemplatePost } = await import('@/app/api/evaluation-templates/[id]/publish/route');
const { POST: createCyclePost } = await import('@/app/api/evaluation-cycles/route');
const { POST: launchCyclePost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { POST: submitEvalPost } = await import('@/app/api/evaluations/submit/route');
const { POST: finalizePost } = await import('@/app/api/evaluation-assignments/[id]/finalize/route');
const { POST: appealPost } = await import('@/app/api/evaluation-assignments/[id]/appeal/route');

function setSessionFor(user) {
  globalThis.__TEST_SESSION__ = user
    ? { user: { id: user._id.toString(), role: user.role, tokenVersion: user.tokenVersion ?? 0 } }
    : null;
}

function makeJsonReq(url, method, body) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Phase 04D Local MongoDB 8.0 Replica-Set ACID Transaction Suite', () => {
  let adminUser;
  let supUser;
  let empUser;
  let deptChild;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-04d-rs-'));
    mongodProc = spawn(
      MONGOD_PATH,
      ['--replSet', 'rs0', '--dbpath', tempDbDir, '--port', String(TEST_PORT), '--bind_ip', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await waitForPort(mongodProc);
    await initiateReplicaSet();
    await connectDB();

    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      EvaluationTemplate.syncIndexes(),
      EvaluationCycle.syncIndexes(),
      EvaluationAssignment.syncIndexes(),
      EvaluationAppeal.syncIndexes(),
      Evaluation.syncIndexes(),
      Notification.syncIndexes(),
      AuditLog.syncIndexes(),
    ]);
  });

  after(async () => {
    globalThis.__TEST_SESSION__ = null;
    await mongoose.disconnect().catch(() => {});
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  beforeEach(async () => {
    globalThis.__TEST_SESSION__ = null;
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      mongoose.connection.collection('evaluationtemplates').deleteMany({}),
      EvaluationCycle.deleteMany({}),
      mongoose.connection.collection('evaluationassignments').deleteMany({}),
      mongoose.connection.collection('evaluationappeals').deleteMany({}),
      mongoose.connection.collection('evaluations').deleteMany({}),
      Notification.deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
    ]);

    deptChild = await Department.create({ name: 'RS CSE', code: 'RS-CSE', unitType: 'department', isActive: true });
    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'RS',
      email: 'admin.rs@astu.edu.et',
      password: 'Password123',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
    });
    supUser = await User.create({
      firstName: 'Sup',
      lastName: 'RS',
      email: 'sup.rs@astu.edu.et',
      password: 'Password123',
      role: 'team-leader',
      department: deptChild._id,
      employeeId: 'RS-SUP',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    empUser = await User.create({
      firstName: 'Emp',
      lastName: 'RS',
      email: 'emp.rs@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptChild._id,
      supervisor: supUser._id,
      employeeId: 'RS-EMP',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    const team = await Team.create({
      name: 'RS Team',
      code: 'RS-TM',
      department: deptChild._id,
      leader: supUser._id,
      members: [supUser._id, empUser._id],
      isActive: true,
    });
    await User.updateMany({ _id: { $in: [supUser._id, empUser._id] } }, { $set: { team: team._id } });
  });

  it('1. Confirms active replica-set session & verifies atomic MongoDB ACID transaction abort leaves zero partial writes', async () => {
    let sawTxSession = false;
    await withTransaction(async (session, meta) => {
      sawTxSession = Boolean(session) && meta?.isTransactional === true;
    });
    assert.equal(sawTxSession, true, 'Replica set connection must open a real multi-doc transaction session');

    setSessionFor(adminUser);
    const tplRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: `TPL-RS-${Date.now()}`,
        name: 'Replica Set Template',
        applicableCategories: ['academic'],
        ratingScale: {
          scaleType: 'discrete_likert',
          min: 1,
          max: 4,
          step: 1,
          anchors: [
            { value: 1, label: '1' },
            { value: 2, label: '2' },
            { value: 3, label: '3' },
            { value: 4, label: '4' },
          ],
          normalizationMode: 'proportional_max',
          roundingPrecision: 2,
        },
        components: [
          {
            componentKey: 'self',
            evaluationType: 'self',
            label: 'Self',
            weight: 40,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's1', title: 'S1', criteria: [{ criterionKey: 'c1', title: 'C1', weight: 100 }] }],
          },
          {
            componentKey: 'supervisor',
            evaluationType: 'supervisor',
            label: 'Supervisor',
            weight: 60,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's2', title: 'S2', criteria: [{ criterionKey: 'c2', title: 'C2', weight: 100 }] }],
          },
        ],
      })
    );
    const tpl = await tplRes.json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', { lockVersion: tpl.lockVersion }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    const cycRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: `CYC-RS-${Date.now()}`,
        name: 'Replica Set Cycle',
        cycleType: 'semester',
        periodStart: new Date('2026-09-01T00:00:00Z'),
        periodEnd: new Date('2027-01-31T00:00:00Z'),
        appealConfig: { enabled: true, windowDays: 10, adjudicatorRule: 'hr_admin' },
        visibilityPolicy: { peerAnonymity: 'anonymous', releaseDetailsToEvaluateeOn: 'finalized' },
        eligibilityRules: { unitIds: [deptChild._id.toString()] },
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: tpl.version }],
      })
    );
    const cyc = await cycRes.json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cyc._id}/launch`, 'POST', { lockVersion: cyc.lockVersion }),
      { params: Promise.resolve({ id: cyc._id }) }
    );
    const assign = await EvaluationAssignment.findOne({ cycle: cyc._id, evaluatee: empUser._id }).lean();

    setSessionFor(empUser);
    assert.equal(
      (
        await submitEvalPost(
          makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
            assignmentId: assign._id.toString(),
            componentKey: 'self',
            criteriaResponses: [{ criterionKey: 'c1', rawRating: 4 }],
          })
        )
      ).status,
      200
    );
    setSessionFor(supUser);
    const supSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assign._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c2', rawRating: 3 }],
      })
    );
    assert.equal(supSub.status, 200);
    const readyAssign = await EvaluationAssignment.findById(assign._id).lean();
    const auditCountBefore = await AuditLog.countDocuments({});

    // Fault inject inside active ACID session midway through /finalize -> MongoDB must abort all changes!
    setSessionFor(adminUser);
    const origNotifSave = Notification.prototype.save;
    Notification.prototype.save = async function () {
      throw new Error('Simulated replica-set mid-transaction notification abort');
    };
    let abortedFinalizeRes;
    try {
      abortedFinalizeRes = await finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${readyAssign._id}/finalize`, 'POST', {
          lockVersion: readyAssign.lockVersion,
        }),
        { params: Promise.resolve({ id: readyAssign._id.toString() }) }
      );
    } finally {
      Notification.prototype.save = origNotifSave;
    }
    assert.equal(abortedFinalizeRes.status, 500);

    // Zero partial mutations committed across assignment, child evaluations, audit logs, or notifications
    const afterAbortAssign = await EvaluationAssignment.findById(readyAssign._id).lean();
    assert.equal(afterAbortAssign.overallStatus, readyAssign.overallStatus);
    assert.equal(afterAbortAssign.lockVersion, readyAssign.lockVersion);
    assert.equal(afterAbortAssign.finalScoreSummary?.compositeScore ?? null, null);
    assert.equal(await Evaluation.countDocuments({ evaluationAssignment: readyAssign._id, status: 'finalized' }), 0);
    assert.equal(await AuditLog.countDocuments({}), auditCountBefore);

    // Normal replica-set /finalize commits all docs atomically
    const [okFin1, okFin2] = await Promise.all([
      finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${readyAssign._id}/finalize`, 'POST', {
          lockVersion: readyAssign.lockVersion,
        }),
        { params: Promise.resolve({ id: readyAssign._id.toString() }) }
      ),
      finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${readyAssign._id}/finalize`, 'POST', {
          lockVersion: readyAssign.lockVersion,
        }),
        { params: Promise.resolve({ id: readyAssign._id.toString() }) }
      ),
    ]);
    assert.deepEqual([okFin1.status, okFin2.status].sort((a, b) => a - b), [200, 409]);

    const finalized = await EvaluationAssignment.findById(readyAssign._id).lean();
    assert.equal(finalized.overallStatus, 'finalized');

    // Also prove replica-set transaction aborts /appeal on downstream failure
    const origAuditSave = AuditLog.prototype.save;
    setSessionFor(empUser);
    AuditLog.prototype.save = async function () {
      throw new Error('Simulated replica-set appeal audit abort');
    };
    let abortedAppealRes;
    try {
      abortedAppealRes = await appealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/appeal`, 'POST', {
          lockVersion: finalized.lockVersion,
          reason: 'Testing replica set abort on appeal submission.',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      );
    } finally {
      AuditLog.prototype.save = origAuditSave;
    }
    assert.equal(abortedAppealRes.status, 500);
    const assignAfterAppealAbort = await EvaluationAssignment.findById(finalized._id).lean();
    assert.equal(assignAfterAppealAbort.overallStatus, 'finalized');
    assert.equal(await EvaluationAppeal.countDocuments({ evaluationAssignment: finalized._id }), 0);
  });
});
