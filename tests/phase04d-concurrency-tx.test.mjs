import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27035;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04d_concurrency`;

let mongodProc = null;
let tempDbDir = null;

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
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
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { POST: submitEvalPost } = await import('@/app/api/evaluations/submit/route');
const { POST: approveStepPost } = await import('@/app/api/evaluation-assignments/[id]/approve-step/route');
const { POST: finalizePost } = await import('@/app/api/evaluation-assignments/[id]/finalize/route');
const { POST: overridePost } = await import('@/app/api/evaluation-assignments/[id]/override/route');
const { POST: acknowledgePost } = await import('@/app/api/evaluation-assignments/[id]/acknowledge/route');
const { POST: appealPost } = await import('@/app/api/evaluation-assignments/[id]/appeal/route');
const { POST: resolveAppealPost } = await import('@/app/api/evaluation-assignments/[id]/resolve-appeal/route');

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

describe('Phase 04D Concurrency, Compare-And-Swap & Standalone Failure Rollback Suite', () => {
  let adminUser;
  let deanUser;
  let supUser;
  let empUser;
  let deptCollege;
  let deptChild;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-04d-conc-'));
    mongodProc = spawn(MONGOD_PATH, ['--dbpath', tempDbDir, '--port', String(TEST_PORT), '--bind_ip', '127.0.0.1'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForPort(mongodProc);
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

    deptCollege = await Department.create({ name: 'COEEC Conc', code: 'COEEC-C', unitType: 'college', isActive: true });
    deptChild = await Department.create({
      name: 'SE Conc',
      code: 'SE-C',
      unitType: 'department',
      parentUnit: deptCollege._id,
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Conc',
      email: 'admin.conc@astu.edu.et',
      password: 'Password123',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
    });
    deanUser = await User.create({
      firstName: 'Dean',
      lastName: 'Conc',
      email: 'dean.conc@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptCollege._id,
      employeeId: 'CONC-DEAN',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    supUser = await User.create({
      firstName: 'Sup',
      lastName: 'Conc',
      email: 'sup.conc@astu.edu.et',
      password: 'Password123',
      role: 'team-leader',
      department: deptChild._id,
      employeeId: 'CONC-SUP',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    empUser = await User.create({
      firstName: 'Emp',
      lastName: 'Conc',
      email: 'emp.conc@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptChild._id,
      supervisor: supUser._id,
      employeeId: 'CONC-EMP',
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });
    deptCollege.manager = deanUser._id;
    await deptCollege.save();
    const team = await Team.create({
      name: 'Conc Team',
      code: 'CONC-TM',
      department: deptChild._id,
      leader: supUser._id,
      members: [supUser._id, empUser._id],
      isActive: true,
    });
    await User.updateMany({ _id: { $in: [supUser._id, empUser._id] } }, { $set: { team: team._id } });
  });

  async function seedReadyAssignment({
    approvalChainTemplate = [{ stepOrder: 1, approverRule: 'unit_manager' }],
    appealConfig = { enabled: true, windowDays: 10, adjudicatorRule: 'hr_admin' },
  } = {}) {
    setSessionFor(adminUser);
    const tplRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: `TPL-CONC-${Date.now()}`,
        name: 'Concurrency Test Template',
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
        approvalChainTemplate,
      })
    );
    const tpl = await tplRes.json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', { lockVersion: tpl.lockVersion }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    const cycRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: `CYC-CONC-${Date.now()}`,
        name: 'Concurrency Cycle',
        cycleType: 'semester',
        periodStart: new Date('2026-09-01T00:00:00Z'),
        periodEnd: new Date('2027-01-31T00:00:00Z'),
        appealConfig,
        requireMultiStepApproval: approvalChainTemplate.length > 0,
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
    const assignment = await EvaluationAssignment.findOne({ cycle: cyc._id, evaluatee: empUser._id }).lean();

    setSessionFor(empUser);
    assert.equal(
      (
        await submitEvalPost(
          makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
            assignmentId: assignment._id.toString(),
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
        assignmentId: assignment._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c2', rawRating: 3 }],
      })
    );
    assert.equal(supSub.status, 200);
    return EvaluationAssignment.findById(assignment._id).lean();
  }

  it('1. Enforces atomic CAS on concurrent /approve-step, concurrent /finalize, concurrent override vs approve, and reassign_approver SoD', async () => {
    const ready = await seedReadyAssignment();

    // Test reassign_approver rejecting component evaluator (supUser) -> 403 SoD
    setSessionFor(adminUser);
    const badReassignApprover = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/override`, 'POST', {
        lockVersion: ready.lockVersion,
        action: 'reassign_approver',
        stepOrder: 1,
        targetUserId: supUser._id.toString(),
        reason: 'Trying to delegate approval to component rater',
      }),
      { params: Promise.resolve({ id: ready._id.toString() }) }
    );
    assert.equal(badReassignApprover.status, 403);

    // Concurrent override vs Step 1 approval race -> exactly 1 succeeds (200), 1 fails (409)
    const [ovRace, appRace] = await Promise.all([
      overridePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/override`, 'POST', {
          lockVersion: ready.lockVersion,
          action: 'extend_deadline',
          extendedDueAt: new Date('2027-02-15T00:00:00Z').toISOString(),
          reason: 'Concurrent extension race test',
        }),
        { params: Promise.resolve({ id: ready._id.toString() }) }
      ),
      approveStepPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/approve-step`, 'POST', {
          stepOrder: 1,
          lockVersion: ready.lockVersion,
          decision: 'approve',
          comments: 'Concurrent step 1 approval',
        }),
        { params: Promise.resolve({ id: ready._id.toString() }) }
      ),
    ]);
    assert.deepEqual([ovRace.status, appRace.status].sort((a, b) => a - b), [200, 409]);

    // Seed clean 2nd assignment for pure two-concurrent-approvals test
    const ready2 = await seedReadyAssignment();
    setSessionFor(deanUser);
    const [a1, a2] = await Promise.all([
      approveStepPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${ready2._id}/approve-step`, 'POST', {
          stepOrder: 1,
          lockVersion: ready2.lockVersion,
          decision: 'approve',
          comments: 'Race A',
        }),
        { params: Promise.resolve({ id: ready2._id.toString() }) }
      ),
      approveStepPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${ready2._id}/approve-step`, 'POST', {
          stepOrder: 1,
          lockVersion: ready2.lockVersion,
          decision: 'approve',
          comments: 'Race B',
        }),
        { params: Promise.resolve({ id: ready2._id.toString() }) }
      ),
    ]);
    assert.deepEqual([a1.status, a2.status].sort((a, b) => a - b), [200, 409]);

    const afterStep1 = await EvaluationAssignment.findById(ready2._id).lean();
    assert.equal(afterStep1.lockVersion, ready2.lockVersion + 1);
    assert.equal(afterStep1.overallStatus, 'approved');

    // Stale lockVersion on /approve-step rejected -> 409
    const staleApprove = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${ready2._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: ready2.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: ready2._id.toString() }) }
    );
    assert.equal(staleApprove.status, 409);

    // Two concurrent /finalize requests -> exactly 1 succeeds (200), 1 rejected (409)
    setSessionFor(adminUser);
    const [f1, f2] = await Promise.all([
      finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${afterStep1._id}/finalize`, 'POST', {
          lockVersion: afterStep1.lockVersion,
        }),
        { params: Promise.resolve({ id: afterStep1._id.toString() }) }
      ),
      finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${afterStep1._id}/finalize`, 'POST', {
          lockVersion: afterStep1.lockVersion,
        }),
        { params: Promise.resolve({ id: afterStep1._id.toString() }) }
      ),
    ]);
    assert.deepEqual([f1.status, f2.status].sort((a, b) => a - b), [200, 409]);

    const finalized = await EvaluationAssignment.findById(ready2._id).lean();
    assert.equal(finalized.lockVersion, afterStep1.lockVersion + 1);
    assert.equal(finalized.overallStatus, 'finalized');
  });

  it('2. Enforces concurrent /acknowledge, concurrent /appeal, concurrent /resolve-appeal, and stale lockVersions', async () => {
    const ready = await seedReadyAssignment({ approvalChainTemplate: [] });
    setSessionFor(adminUser);
    const finRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/finalize`, 'POST', {
        lockVersion: ready.lockVersion,
      }),
      { params: Promise.resolve({ id: ready._id.toString() }) }
    );
    const finalized = await finRes.json();

    // Two concurrent acknowledgments -> 200 & 409
    setSessionFor(empUser);
    const [ack1, ack2] = await Promise.all([
      acknowledgePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/acknowledge`, 'POST', {
          lockVersion: finalized.lockVersion,
          comments: 'Ack 1',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
      acknowledgePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/acknowledge`, 'POST', {
          lockVersion: finalized.lockVersion,
          comments: 'Ack 2',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
    ]);
    assert.deepEqual([ack1.status, ack2.status].sort((a, b) => a - b), [200, 409]);

    const afterAck = await EvaluationAssignment.findById(finalized._id).lean();
    // Stale lockVersion on /appeal -> 409
    const staleAppeal = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/appeal`, 'POST', {
        lockVersion: finalized.lockVersion,
        reason: 'Appeal with stale lockVersion fails cleanly',
      }),
      { params: Promise.resolve({ id: finalized._id.toString() }) }
    );
    assert.equal(staleAppeal.status, 409);

    // Concurrent /appeal submissions -> exactly 1 creates EvaluationAppeal (201), 1 fails (409)
    const [ap1, ap2] = await Promise.all([
      appealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/appeal`, 'POST', {
          lockVersion: afterAck.lockVersion,
          reason: 'Concurrent appeal request one with detailed explanation.',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
      appealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/appeal`, 'POST', {
          lockVersion: afterAck.lockVersion,
          reason: 'Concurrent appeal request two with detailed explanation.',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
    ]);
    assert.deepEqual([ap1.status, ap2.status].sort((a, b) => a - b), [201, 409]);
    assert.equal(await EvaluationAppeal.countDocuments({ evaluationAssignment: finalized._id, isActive: true }), 1);

    const afterAppeal = await EvaluationAssignment.findById(finalized._id).lean();
    setSessionFor(adminUser);

    // Stale lockVersion on /resolve-appeal -> 409
    assert.equal(
      (
        await resolveAppealPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/resolve-appeal`, 'POST', {
            lockVersion: afterAck.lockVersion,
            decision: 'denied',
            resolutionNotes: 'Stale lock check',
          }),
          { params: Promise.resolve({ id: finalized._id.toString() }) }
        )
      ).status,
      409
    );

    // Concurrent /resolve-appeal -> 200 & 409
    const [ra1, ra2] = await Promise.all([
      resolveAppealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/resolve-appeal`, 'POST', {
          lockVersion: afterAppeal.lockVersion,
          decision: 'upheld',
          resolutionNotes: 'Concurrent resolve one',
          adjustedCompositeScore: 88,
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
      resolveAppealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/resolve-appeal`, 'POST', {
          lockVersion: afterAppeal.lockVersion,
          decision: 'denied',
          resolutionNotes: 'Concurrent resolve two',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      ),
    ]);
    assert.deepEqual([ra1.status, ra2.status].sort((a, b) => a - b), [200, 409]);
  });

  it('3. Compensating rollback on standalone mid-operation failure leaves zero partial finalized or appealed workflow state', async () => {
    const ready = await seedReadyAssignment({ approvalChainTemplate: [] });
    const origAuditSave = AuditLog.prototype.save;

    // Simulate failure midway through /finalize AFTER assignment/eval updates occur on standalone mongod
    setSessionFor(adminUser);
    AuditLog.prototype.save = async function () {
      throw new Error('Simulated standalone mid-operation failure during finalization');
    };
    let finFailRes;
    try {
      finFailRes = await finalizePost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/finalize`, 'POST', {
          lockVersion: ready.lockVersion,
        }),
        { params: Promise.resolve({ id: ready._id.toString() }) }
      );
    } finally {
      AuditLog.prototype.save = origAuditSave;
    }
    assert.equal(finFailRes.status, 500);

    // Compensating logic MUST restore both parent assignment & child evaluations cleanly!
    const afterFailedFin = await EvaluationAssignment.findById(ready._id).lean();
    assert.equal(afterFailedFin.overallStatus, ready.overallStatus);
    assert.equal(afterFailedFin.lockVersion, ready.lockVersion);
    assert.equal(afterFailedFin.finalScoreSummary?.compositeScore ?? null, null);
    const childEvalsAfterFail = await Evaluation.find({ evaluationAssignment: ready._id }).lean();
    assert.equal(childEvalsAfterFail.some((e) => e.status === 'finalized'), false);

    // Retry finalize cleanly now that failure resolved -> succeeds!
    const retryFin = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${ready._id}/finalize`, 'POST', {
        lockVersion: afterFailedFin.lockVersion,
      }),
      { params: Promise.resolve({ id: ready._id.toString() }) }
    );
    assert.equal(retryFin.status, 200);
    const finalized = await retryFin.json();

    // Simulate mid-operation failure during /appeal -> zero orphaned EvaluationAppeal and assignment stays 'finalized'
    const origAppealSave = EvaluationAppeal.prototype.save;
    setSessionFor(empUser);
    EvaluationAppeal.prototype.save = async function () {
      throw new Error('Simulated appeal persistence failure');
    };
    let appealFailRes;
    try {
      appealFailRes = await appealPost(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${finalized._id}/appeal`, 'POST', {
          lockVersion: finalized.lockVersion,
          reason: 'Should roll back cleanly without leaving appealed state.',
        }),
        { params: Promise.resolve({ id: finalized._id.toString() }) }
      );
    } finally {
      EvaluationAppeal.prototype.save = origAppealSave;
    }
    assert.equal(appealFailRes.status, 500);

    const assignAfterFailedAppeal = await EvaluationAssignment.findById(finalized._id).lean();
    assert.equal(assignAfterFailedAppeal.overallStatus, 'finalized');
    assert.equal(assignAfterFailedAppeal.appeal?.status, 'none');
    assert.equal(await EvaluationAppeal.countDocuments({ evaluationAssignment: finalized._id }), 0);
  });
});
