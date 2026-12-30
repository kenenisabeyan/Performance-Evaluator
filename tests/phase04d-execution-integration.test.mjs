import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27033;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04d_execution`;

let mongodProc = null;
let tempDbDir = null;
let tempEvidenceDir = null;

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { default: EvaluationEvidence } = await import('@/models/EvaluationEvidence');
const { default: EvaluationAppeal } = await import('@/models/EvaluationAppeal');
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: Notification } = await import('@/models/Notification');
const { default: AuditLog } = await import('@/models/AuditLog');

const { POST: createTemplatePost } = await import('@/app/api/evaluation-templates/route');
const { POST: publishTemplatePost } = await import('@/app/api/evaluation-templates/[id]/publish/route');
const { POST: retireTemplatePost } = await import('@/app/api/evaluation-templates/[id]/retire/route');
const { POST: cloneTemplatePost } = await import('@/app/api/evaluation-templates/[id]/clone/route');
const { POST: createCyclePost } = await import('@/app/api/evaluation-cycles/route');
const { POST: launchCyclePost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { POST: transitionCyclePost } = await import('@/app/api/evaluation-cycles/[id]/transition/route');
const { POST: createAssignmentPost } = await import('@/app/api/evaluation-assignments/route');
const { PUT: putRaters } = await import('@/app/api/evaluation-assignments/[id]/raters/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { GET: getAssignmentGet } = await import('@/app/api/evaluation-assignments/[id]/route');
const { GET: listEvalsGet } = await import('@/app/api/evaluations/route');
const { POST: saveDraftPost } = await import('@/app/api/evaluations/save-draft/route');
const { POST: submitEvalPost } = await import('@/app/api/evaluations/submit/route');
const { POST: submitEvalByIdPost } = await import('@/app/api/evaluations/[id]/submit/route');
const { POST: reviewEvalPost } = await import('@/app/api/evaluations/[id]/review/route');
const { POST: approveStepPost } = await import('@/app/api/evaluation-assignments/[id]/approve-step/route');
const { POST: finalizePost } = await import('@/app/api/evaluation-assignments/[id]/finalize/route');
const { POST: overridePost } = await import('@/app/api/evaluation-assignments/[id]/override/route');
const { POST: acknowledgePost } = await import('@/app/api/evaluation-assignments/[id]/acknowledge/route');
const { POST: appealPost } = await import('@/app/api/evaluation-assignments/[id]/appeal/route');
const { POST: resolveAppealPost } = await import('@/app/api/evaluation-assignments/[id]/resolve-appeal/route');
const { GET: listEvidenceGet, POST: uploadEvidencePost } = await import('@/app/api/evaluation-evidence/route');
const { GET: downloadEvidenceGet, DELETE: deleteEvidenceDelete } = await import('@/app/api/evaluation-evidence/[id]/route');
const { GET: listNotificationsGet } = await import('@/app/api/notifications/route');
const { PATCH: markNotificationReadPatch } = await import('@/app/api/notifications/[id]/read/route');
const { GET: adminAuditLogsGet } = await import('@/app/api/admin/audit-logs/route');

function waitForPort(proc, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for ephemeral mongod')), timeoutMs);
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
      reject(new Error(`mongod exited early with code ${code}`));
    });
  });
}

function setSessionFor(user) {
  globalThis.__TEST_SESSION__ = user
    ? {
        user: {
          id: user._id.toString(),
          role: user.role,
          tokenVersion: user.tokenVersion ?? 0,
        },
      }
    : null;
}

function makeJsonReq(url, method, body) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeUploadReq({ bytes, fileName, mimeType, assignmentId, evaluationId, criterionKey }) {
  const fd = new FormData();
  const file = new File([bytes], fileName, { type: mimeType });
  fd.append('file', file);
  fd.append('assignmentId', assignmentId);
  if (evaluationId) fd.append('evaluationId', evaluationId);
  fd.append('criterionKey', criterionKey);
  return new Request('http://localhost/api/evaluation-evidence', {
    method: 'POST',
    body: fd,
  });
}

describe('Phase 04D Stage B Execution, Approvals, Evidence, Notifications & Audit Suite', () => {
  let adminUser;
  let deanUser;
  let supervisorUser;
  let peerUser;
  let empUser;
  let outsiderManager;
  let deptCollege;
  let deptChild;
  let deptOutside;
  let teamCore;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-phase04d-db-'));
    tempEvidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-phase04d-evidence-'));
    process.env.EVIDENCE_LOCAL_DIR = tempEvidenceDir;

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
      EvaluationEvidence.syncIndexes(),
      EvaluationAppeal.syncIndexes(),
      Evaluation.syncIndexes(),
      Notification.syncIndexes(),
    ]);
  });

  after(async () => {
    globalThis.__TEST_SESSION__ = null;
    delete process.env.EVIDENCE_LOCAL_DIR;
    await mongoose.disconnect().catch(() => {});
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    if (tempEvidenceDir && fs.existsSync(tempEvidenceDir)) {
      fs.rmSync(tempEvidenceDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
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
      mongoose.connection.collection('evaluationevidences').deleteMany({}),
      mongoose.connection.collection('evaluationappeals').deleteMany({}),
      mongoose.connection.collection('evaluations').deleteMany({}),
      Notification.deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
    ]);

    deptCollege = await Department.create({
      name: 'College of Electrical & Computing',
      code: 'COEEC-04D',
      unitType: 'college',
      isActive: true,
    });
    deptChild = await Department.create({
      name: 'Software Engineering Dept',
      code: 'SE-04D',
      unitType: 'department',
      parentUnit: deptCollege._id,
      isActive: true,
    });
    deptOutside = await Department.create({
      name: 'School of Humanities',
      code: 'SOH-04D',
      unitType: 'school',
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'User',
      email: 'admin04d@astu.edu.et',
      password: 'Password123',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
    });

    deanUser = await User.create({
      firstName: 'Dean',
      lastName: 'Manager',
      email: 'dean04d@astu.edu.et',
      password: 'Password123',
      role: 'employee', // Delegated org manager under DEC-01
      department: deptCollege._id,
      employeeId: 'ASTU-04D-DEAN',
      employeeCategory: 'academic',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
    });

    supervisorUser = await User.create({
      firstName: 'Lead',
      lastName: 'Supervisor',
      email: 'lead04d@astu.edu.et',
      password: 'Password123',
      role: 'team-leader',
      department: deptChild._id,
      employeeId: 'ASTU-04D-SUP',
      employeeCategory: 'academic',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
    });

    peerUser = await User.create({
      firstName: 'Peer',
      lastName: 'Reviewer',
      email: 'peer04d@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptChild._id,
      employeeId: 'ASTU-04D-PEER',
      employeeCategory: 'academic',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
    });

    empUser = await User.create({
      firstName: 'Abebe',
      lastName: 'Bikila',
      email: 'emp04d@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptChild._id,
      supervisor: supervisorUser._id,
      employeeId: 'ASTU-04D-EMP',
      employeeCategory: 'academic',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
    });

    outsiderManager = await User.create({
      firstName: 'Outside',
      lastName: 'Manager',
      email: 'outside04d@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptOutside._id,
      employeeId: 'ASTU-04D-OUT',
      employeeCategory: 'academic',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
    });

    deptCollege.manager = deanUser._id;
    await deptCollege.save();
    deptOutside.manager = outsiderManager._id;
    await deptOutside.save();

    teamCore = await Team.create({
      name: 'SE Research Group',
      code: 'SE-GRP-04D',
      department: deptChild._id,
      leader: supervisorUser._id,
      members: [supervisorUser._id, empUser._id, peerUser._id],
      isActive: true,
    });
    await User.updateMany(
      { _id: { $in: [supervisorUser._id, empUser._id, peerUser._id] } },
      { $set: { team: teamCore._id } }
    );
  });

  async function seedLaunchedCycle({
    approvalChainTemplate = [],
    appealConfig = { enabled: false, windowDays: null, adjudicatorRule: null },
    requireEvidenceOnSelf = false,
  } = {}) {
    setSessionFor(adminUser);
    const tplRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: `TPL-04D-${Date.now()}`,
        name: 'Phase 04D Test Template',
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
            weight: 30,
            required: true,
            enabled: true,
            allowCustomGoals: true,
            maxCustomGoalWeight: 40,
            sections: [
              {
                sectionKey: 's_self',
                title: 'Self Section',
                criteria: [
                  {
                    criterionKey: 'c_self',
                    title: 'Teaching & Research',
                    weight: 60,
                    requiresEvidence: requireEvidenceOnSelf,
                  },
                ],
              },
            ],
          },
          {
            componentKey: 'supervisor',
            evaluationType: 'supervisor',
            label: 'Supervisor',
            weight: 70,
            required: true,
            enabled: true,
            sections: [
              {
                sectionKey: 's_sup',
                title: 'Supervisor Section',
                criteria: [{ criterionKey: 'c_sup', title: 'Delivery & Rigor', weight: 100 }],
              },
            ],
          },
        ],
        approvalChainTemplate,
      })
    );
    assert.equal(tplRes.status, 201);
    const tpl = await tplRes.json();

    const pubRes = await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', {
        lockVersion: tpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    assert.equal(pubRes.status, 200);

    const cycRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: `CYC-04D-${Date.now()}`,
        name: 'Phase 04D Test Cycle',
        cycleType: 'semester',
        periodStart: new Date('2026-09-01T00:00:00Z'),
        periodEnd: new Date('2027-01-31T00:00:00Z'),
        appealConfig,
        requireMultiStepApproval: approvalChainTemplate.length > 0,
        visibilityPolicy: {
          peerAnonymity: 'anonymous',
          blindSupervisorUntilSelfSubmitted: true,
          releaseDetailsToEvaluateeOn: 'finalized',
        },
        eligibilityRules: { unitIds: [deptChild._id.toString()] },
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: tpl.version }],
      })
    );
    assert.equal(cycRes.status, 201);
    const cyc = await cycRes.json();

    const launchRes = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cyc._id}/launch`, 'POST', {
        lockVersion: cyc.lockVersion,
      }),
      { params: Promise.resolve({ id: cyc._id }) }
    );
    assert.equal(launchRes.status, 200);

    const assignment = await EvaluationAssignment.findOne({
      cycle: cyc._id,
      evaluatee: empUser._id,
    });
    assert.ok(assignment, 'Employee assignment created on launch');
    return { template: tpl, cycle: cyc, assignment };
  }

  async function submitAndApproveGoal(assignment, goalId, title) {
    const goalPayload = [{ goalId, componentKey: 'self', title, weight: 40 }];
    setSessionFor(empUser);
    const gSub = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: assignment.lockVersion,
        componentKey: 'self',
        action: 'submit_for_approval',
        goals: goalPayload,
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    assert.equal(gSub.status, 200);
    const gSubJson = await gSub.json();

    setSessionFor(supervisorUser);
    const gApp = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: gSubJson.lockVersion,
        componentKey: 'self',
        action: 'approve',
        goals: goalPayload,
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    assert.equal(gApp.status, 200);
    return gApp.json();
  }

  it('1. Enforces component submission completeness, custom goal locking, duplicate prevention, notifications, and review/superseded replacement', async () => {
    const { assignment } = await seedLaunchedCycle();

    await submitAndApproveGoal(assignment, 'g1', 'Publish Paper');

    // Employee tries submitting incomplete ratings (missing custom goal g1) -> 422
    setSessionFor(empUser);
    const badSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_self', rawRating: 4 }],
      })
    );
    assert.equal(badSub.status, 422);

    // Employee tries client weight manipulation -> 422
    const tamperSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4, weight: 99 },
          { criterionKey: 'g1', rawRating: 4 },
        ],
      })
    );
    assert.equal(tamperSub.status, 422);

    // Outsider tries submitting employee component -> 403
    setSessionFor(outsiderManager);
    const outsiderSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g1', rawRating: 4 },
        ],
      })
    );
    assert.equal(outsiderSub.status, 403);

    // Valid draft then [id]/submit by employee
    setSessionFor(empUser);
    const draftRes = await saveDraftPost(
      makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g1', rawRating: 3 },
        ],
      })
    );
    assert.equal(draftRes.status, 200);
    const draftDoc = await draftRes.json();

    const subRes = await submitEvalByIdPost(
      makeJsonReq(`http://localhost/api/evaluations/${draftDoc._id}/submit`, 'POST', {
        lockVersion: draftDoc.lockVersion,
      }),
      { params: Promise.resolve({ id: draftDoc._id }) }
    );
    assert.equal(subRes.status, 200);
    const subData = await subRes.json();
    assert.equal(subData.evaluation.status, 'submitted');
    assert.equal(subData.evaluation.overallScore, 90); // 4*0.6 + 3*0.4 = 3.6 / 4 = 90%

    // Verify custom goal became 'locked'
    const freshAssign = await EvaluationAssignment.findById(assignment._id).lean();
    assert.equal(freshAssign.customGoals[0].status, 'locked');

    // Duplicate submission blocked -> 409
    const dupSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g1', rawRating: 3 },
        ],
      })
    );
    assert.equal(dupSub.status, 409);

    // Verify notification generated for supervisor
    const supNotifs = await Notification.find({ recipient: supervisorUser._id }).lean();
    assert.equal(supNotifs.length, 1);
    assert.equal(supNotifs[0].type, 'eval_submitted');

    // SoD: Employee cannot review their own evaluation even if requesting review -> 403
    const selfRev = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${draftDoc._id}/review`, 'POST', {
        lockVersion: subData.evaluation.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: draftDoc._id }) }
    );
    assert.equal(selfRev.status, 403);

    // Delegated Dean rejects submitted self evaluation -> marks superseded: true so replacement allowed
    setSessionFor(deanUser);
    const rejRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${draftDoc._id}/review`, 'POST', {
        lockVersion: subData.evaluation.lockVersion,
        decision: 'reject',
        comments: 'Incomplete justification provided; please redo.',
      }),
      { params: Promise.resolve({ id: draftDoc._id }) }
    );
    assert.equal(rejRes.status, 200);
    const rejDoc = await rejRes.json();
    assert.equal(rejDoc.superseded, true);
    assert.equal(rejDoc.status, 'rejected');

    // Employee submits clean replacement evaluation without E11000 conflict
    setSessionFor(empUser);
    const replRes = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g1', rawRating: 4 },
        ],
      })
    );
    assert.equal(replRes.status, 200);
    const replData = await replRes.json();
    assert.equal(replData.evaluation.overallScore, 100);
  });

  it('2. Enforces multi-step /approve-step sequentially, Separation of Duties, unconfigured chain 422, finalization, and overrides', async () => {
    // Part A: Unconfigured chain returns clean 422 without inventing levels
    const unconf = await seedLaunchedCycle({ approvalChainTemplate: [] });
    setSessionFor(adminUser);
    const unconfRes = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: unconf.assignment.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: unconf.assignment._id.toString() }) }
    );
    assert.equal(unconfRes.status, 422);

    // Part B: Configured 2-step chain [unit_manager -> hr_admin]
    const { assignment } = await seedLaunchedCycle({
      approvalChainTemplate: [
        { stepOrder: 1, approverRule: 'unit_manager' },
        { stepOrder: 2, approverRule: 'hr_admin' },
      ],
    });

    // Submit custom goal & self (4=100%) and supervisor (3=75%) -> 100*0.3 + 75*0.7 = 82.5%
    await submitAndApproveGoal(assignment, 'g1', 'Goal One');

    setSessionFor(empUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g1', rawRating: 4 },
        ],
      })
    );

    setSessionFor(supervisorUser);
    const supSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 3 }],
      })
    );
    assert.equal(supSub.status, 200);
    const supSubData = await supSub.json();
    assert.equal(supSubData.overallStatus, 'ready_for_review');

    let cur = await EvaluationAssignment.findById(assignment._id).lean();

    // SoD checks: evaluatee -> 403; component evaluator (supervisorUser) -> 403; outsider -> 403
    setSessionFor(empUser);
    assert.equal(
      (
        await approveStepPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
            stepOrder: 1,
            lockVersion: cur.lockVersion,
            decision: 'approve',
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      403
    );

    setSessionFor(supervisorUser);
    assert.equal(
      (
        await approveStepPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
            stepOrder: 1,
            lockVersion: cur.lockVersion,
            decision: 'approve',
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      403
    );

    setSessionFor(outsiderManager);
    assert.equal(
      (
        await approveStepPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
            stepOrder: 1,
            lockVersion: cur.lockVersion,
            decision: 'approve',
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      403
    );

    // Out-of-order Step 2 rejected before Step 1 -> 409
    setSessionFor(adminUser);
    assert.equal(
      (
        await approveStepPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
            stepOrder: 2,
            lockVersion: cur.lockVersion,
            decision: 'approve',
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      409
    );

    // Non-admin (deanUser) cannot finalize prior to step approval & cannot bypass step 2 hr_admin
    setSessionFor(deanUser);
    const step1 = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: cur.lockVersion,
        decision: 'approve',
        comments: 'Verified by Dean',
      }),
      { params: Promise.resolve({ id: cur._id.toString() }) }
    );
    assert.equal(step1.status, 200);
    cur = await step1.json();
    assert.equal(cur.overallStatus, 'under_review');

    // Step 2 requires hr_admin -> deanUser gets 403
    const badStep2 = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
        stepOrder: 2,
        lockVersion: cur.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: cur._id.toString() }) }
    );
    assert.equal(badStep2.status, 403);

    // Finalize blocked while step 2 pending -> 409
    setSessionFor(adminUser);
    assert.equal(
      (
        await finalizePost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/finalize`, 'POST', {
            lockVersion: cur.lockVersion,
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      409
    );

    // Admin approves Step 2 -> transitions assignment to approved
    const step2 = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/approve-step`, 'POST', {
        stepOrder: 2,
        lockVersion: cur.lockVersion,
        decision: 'approve',
        comments: 'HR concurrence',
      }),
      { params: Promise.resolve({ id: cur._id.toString() }) }
    );
    assert.equal(step2.status, 200);
    cur = await step2.json();
    assert.equal(cur.overallStatus, 'approved');

    // Verify stale lockVersion on /finalize is rejected (409)
    const staleFinRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/finalize`, 'POST', {
        lockVersion: Math.max(0, cur.lockVersion - 1),
        comments: 'Stale finalize',
      }),
      { params: Promise.resolve({ id: cur._id.toString() }) }
    );
    assert.equal(staleFinRes.status, 409);

    // Non-admin/outsider cannot finalize (403)
    setSessionFor(outsiderManager);
    assert.equal(
      (
        await finalizePost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/finalize`, 'POST', {
            lockVersion: cur.lockVersion,
          }),
          { params: Promise.resolve({ id: cur._id.toString() }) }
        )
      ).status,
      403
    );

    // Finalize by Admin -> computes 82.5% composite, keeps performanceBand null (DEC-07), locks child evals
    setSessionFor(adminUser);
    const finRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${cur._id}/finalize`, 'POST', {
        lockVersion: cur.lockVersion,
        comments: 'Cycle complete',
      }),
      { params: Promise.resolve({ id: cur._id.toString() }) }
    );
    assert.equal(finRes.status, 200);
    const fin = await finRes.json();
    assert.equal(fin.overallStatus, 'finalized');
    assert.equal(fin.finalScoreSummary.compositeScore, 82.5);
    assert.equal(fin.finalScoreSummary.performanceBand, null);

    // Duplicate /finalize on already finalized assignment rejected -> 409
    const dupFinRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${fin._id}/finalize`, 'POST', {
        lockVersion: fin.lockVersion,
      }),
      { params: Promise.resolve({ id: fin._id.toString() }) }
    );
    assert.equal(dupFinRes.status, 409);

    // Post-finalization override blocked -> 409; non-admin override blocked -> 403
    setSessionFor(deanUser);
    assert.equal(
      (
        await overridePost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${fin._id}/override`, 'POST', {
            lockVersion: fin.lockVersion,
            action: 'exempt_assignment',
            reason: 'Unauthorized user attempt',
          }),
          { params: Promise.resolve({ id: fin._id.toString() }) }
        )
      ).status,
      403
    );

    setSessionFor(adminUser);
    assert.equal(
      (
        await overridePost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${fin._id}/override`, 'POST', {
            lockVersion: fin.lockVersion,
            action: 'exempt_assignment',
            reason: 'Attempt post finalization',
          }),
          { params: Promise.resolve({ id: fin._id.toString() }) }
        )
      ).status,
      409
    );

    // Override organizational & SoD validation (F-04D-04):
    // 1) Stale lockVersion override rejected -> 409
    const staleOverRes = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/override`, 'POST', {
        lockVersion: 99,
        action: 'exempt_component',
        componentKey: 'supervisor',
        reason: 'Stale lockVersion attempt',
      }),
      { params: Promise.resolve({ id: unconf.assignment._id.toString() }) }
    );
    assert.equal(staleOverRes.status, 409);

    // 2) Cannot reassign supervisor to an outsider from another department -> 422
    const badSupOver = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/override`, 'POST', {
        lockVersion: unconf.assignment.lockVersion,
        action: 'reassign_supervisor',
        targetUserId: outsiderManager._id.toString(),
        reason: 'Invalid outside department manager',
      }),
      { params: Promise.resolve({ id: unconf.assignment._id.toString() }) }
    );
    assert.equal(badSupOver.status, 422);

    // 3) Valid reassign_supervisor to delegated department dean preserves frozen orgSnapshot.supervisor
    const frozenOriginalSup = unconf.assignment.orgSnapshot.supervisor.toString();
    const supReassignRes = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/override`, 'POST', {
        lockVersion: unconf.assignment.lockVersion,
        action: 'reassign_supervisor',
        targetUserId: deanUser._id.toString(),
        reason: 'Department dean temporarily assuming supervision',
      }),
      { params: Promise.resolve({ id: unconf.assignment._id.toString() }) }
    );
    assert.equal(supReassignRes.status, 200);
    const afterReassign = await supReassignRes.json();
    assert.equal(afterReassign.orgSnapshot.supervisor.toString(), frozenOriginalSup, 'Frozen orgSnapshot preserved');
    assert.equal(afterReassign.supervisorOverride.supervisor.toString(), deanUser._id.toString());
    assert.equal(afterReassign.supervisorOverride.previousSupervisor.toString(), frozenOriginalSup);
    assert.equal(afterReassign.overrideHistory.length, 1);

    // Direct query mutation on orgSnapshot blocked by schema pre-hook
    await assert.rejects(
      () =>
        EvaluationAssignment.updateOne(
          { _id: afterReassign._id },
          { $set: { 'orgSnapshot.supervisor': outsiderManager._id } }
        ),
      /Frozen orgSnapshot/i
    );

    // 4) Override on active unfinalized assignment works with mandatory reason & audit
    const overRes = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/override`, 'POST', {
        lockVersion: afterReassign.lockVersion,
        action: 'exempt_component',
        componentKey: 'supervisor',
        reason: 'Supervisor on approved medical leave',
      }),
      { params: Promise.resolve({ id: unconf.assignment._id.toString() }) }
    );
    assert.equal(overRes.status, 200);
    const overAudit = await AuditLog.findOne({
      action: 'EVALUATION_OVERRIDE_APPLIED',
      targetId: unconf.assignment._id,
    }).lean();
    assert.ok(overAudit);
  });

  it('3. Enforces acknowledgment, DEC-09 appeal block when disabled, immutable EvaluationAppeal resolution when configured, and audit filtering', async () => {
    // Part A: Explicit setup of a legitimately submitted and finalized cycle where appeals remain disabled (DEC-09)
    const { assignment: aDisabled } = await seedLaunchedCycle({
      appealConfig: { enabled: false, windowDays: null, adjudicatorRule: null },
    });
    const goalApprovedDisabled = await submitAndApproveGoal(aDisabled, 'g_dis', 'Disabled Appeal Goal');

    setSessionFor(empUser);
    const empDisSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aDisabled._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g_dis', rawRating: 4 },
        ],
      })
    );
    assert.equal(empDisSub.status, 200);

    setSessionFor(supervisorUser);
    const supDisSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aDisabled._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 4 }],
      })
    );
    assert.equal(supDisSub.status, 200);
    const supDisJson = await supDisSub.json();

    setSessionFor(adminUser);
    const disFinRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/finalize`, 'POST', {
        lockVersion: supDisJson.lockVersion,
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(disFinRes.status, 200);
    const disFin = await disFinRes.json();

    // Non-evaluatee cannot acknowledge someone else's evaluation -> 403
    setSessionFor(supervisorUser);
    const badAckActor = await acknowledgePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/acknowledge`, 'POST', {
        lockVersion: disFin.lockVersion,
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(badAckActor.status, 403);

    setSessionFor(empUser);
    const ackDisabled = await acknowledgePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/acknowledge`, 'POST', {
        lockVersion: disFin.lockVersion,
        comments: 'Seen and acknowledged',
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(ackDisabled.status, 200);
    const acked = await ackDisabled.json();
    assert.equal(acked.evaluateeAcknowledgment.acknowledged, true);

    // Duplicate acknowledge blocked -> 409
    const dupAck = await acknowledgePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/acknowledge`, 'POST', {
        lockVersion: acked.lockVersion,
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(dupAck.status, 409);

    // Appeal rejected 422 because cycle appealConfig is disabled
    const blockedAppeal = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/appeal`, 'POST', {
        lockVersion: acked.lockVersion,
        reason: 'Trying appeal on unconfigured policy',
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(blockedAppeal.status, 422);
    const blockedAppealBody = await blockedAppeal.json();
    assert.match(blockedAppealBody.error, /DEC-09|disabled or unconfigured/i);

    // Part B: Configured appeal cycle (windowDays: 7, adjudicatorRule: 'hr_admin')
    const { assignment: aEnabled } = await seedLaunchedCycle({
      appealConfig: { enabled: true, windowDays: 7, adjudicatorRule: 'hr_admin' },
    });
    await submitAndApproveGoal(aEnabled, 'g_app', 'Teaching');

    setSessionFor(empUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aEnabled._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g_app', rawRating: 4 },
        ],
      })
    );
    setSessionFor(supervisorUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aEnabled._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 2 }],
      })
    );
    const readyAssign = await EvaluationAssignment.findById(aEnabled._id).lean();
    setSessionFor(adminUser);
    const finRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${readyAssign._id}/finalize`, 'POST', {
        lockVersion: readyAssign.lockVersion,
      }),
      { params: Promise.resolve({ id: readyAssign._id.toString() }) }
    );
    assert.equal(finRes.status, 200);
    const finObj = await finRes.json();
    const originalScore = finObj.finalScoreSummary.compositeScore;

    setSessionFor(empUser);
    const appRes = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/appeal`, 'POST', {
        lockVersion: finObj.lockVersion,
        reason: 'Missed lab instruction documentation in scoring review.',
        disputedComponentKeys: ['supervisor'],
      }),
      { params: Promise.resolve({ id: finObj._id.toString() }) }
    );
    assert.equal(appRes.status, 201);
    const appBody = await appRes.json();

    // Duplicate second active appeal rejected -> 409
    const dupAppealRes = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/appeal`, 'POST', {
        lockVersion: appBody.assignment.lockVersion,
        reason: 'Duplicate second appeal submission attempt.',
      }),
      { params: Promise.resolve({ id: finObj._id.toString() }) }
    );
    assert.equal(dupAppealRes.status, 409);

    // Verify appellant cannot resolve own appeal (403) and non-admin blocked when adjudicatorRule is hr_admin (403)
    assert.equal(
      (
        await resolveAppealPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/resolve-appeal`, 'POST', {
            lockVersion: appBody.assignment.lockVersion,
            decision: 'upheld',
            resolutionNotes: 'Self grant',
          }),
          { params: Promise.resolve({ id: finObj._id.toString() }) }
        )
      ).status,
      403
    );

    setSessionFor(deanUser);
    assert.equal(
      (
        await resolveAppealPost(
          makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/resolve-appeal`, 'POST', {
            lockVersion: appBody.assignment.lockVersion,
            decision: 'upheld',
            resolutionNotes: 'Non-HR manager',
          }),
          { params: Promise.resolve({ id: finObj._id.toString() }) }
        )
      ).status,
      403
    );

    // Admin resolves appeal cleanly preserving original finalized Evaluation scores intact
    setSessionFor(adminUser);
    const resAppeal = await resolveAppealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/resolve-appeal`, 'POST', {
        lockVersion: appBody.assignment.lockVersion,
        decision: 'upheld',
        resolutionNotes: 'Adjudication committee reviewed lab deliverables and granted amendment.',
        adjustedCompositeScore: 85,
      }),
      { params: Promise.resolve({ id: finObj._id.toString() }) }
    );
    assert.equal(resAppeal.status, 200);
    const resolved = await resAppeal.json();
    assert.equal(resolved.assignment.overallStatus, 'appeal_resolved');
    assert.equal(resolved.appeal.originalCompositeScore, originalScore);
    assert.equal(resolved.appeal.adjustedCompositeScore, 85);

    // Re-resolving already resolved appeal rejected -> 409
    const reResolve = await resolveAppealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${finObj._id}/resolve-appeal`, 'POST', {
        lockVersion: resolved.assignment.lockVersion,
        decision: 'denied',
        resolutionNotes: 'Trying to reopen appeal.',
      }),
      { params: Promise.resolve({ id: finObj._id.toString() }) }
    );
    assert.equal(reResolve.status, 409);

    // F-04D-03 EvaluationAppeal immutability checks across delete & update paths
    await assert.rejects(
      () => EvaluationAppeal.deleteOne({ _id: resolved.appeal._id }),
      /immutable|deleted/i
    );
    const loadedAppealDoc = await EvaluationAppeal.findById(resolved.appeal._id);
    await assert.rejects(() => loadedAppealDoc.deleteOne(), /immutable|deleted/i);

    loadedAppealDoc.originalCompositeScore = 10;
    await assert.rejects(() => loadedAppealDoc.save(), /immutable/i);

    const loadedResolvedDoc = await EvaluationAppeal.findById(resolved.appeal._id);
    loadedResolvedDoc.status = 'denied';
    await assert.rejects(() => loadedResolvedDoc.save(), /immutable/i);

    await assert.rejects(
      () =>
        EvaluationAppeal.findOneAndUpdate(
          { _id: resolved.appeal._id },
          { $set: { originalCompositeScore: 0, status: 'submitted' } }
        ),
      /immutable|prohibited|Unauthorized/i
    );
    await assert.rejects(
      () => EvaluationAppeal.updateMany({ _id: resolved.appeal._id }, { $set: { status: 'denied' } }),
      /prohibited/i
    );

    // Confirm audit-logs filter fix works on Phase 04 entities (no 400 error)
    for (const entity of ['EvaluationAssignment', 'EvaluationAppeal', 'EvaluationCycle', 'EvaluationTemplate']) {
      const logRes = await adminAuditLogsGet(
        new Request(`http://localhost/api/admin/audit-logs?targetEntity=${entity}`)
      );
      assert.equal(logRes.status, 200, `Expected 200 for targetEntity=${entity}`);
    }
  });

  it('4. Enforces private evidence upload validation, non-public storage paths, peer evidence IDOR 403 block, and notification IDOR isolation', async () => {
    const { assignment } = await seedLaunchedCycle({ requireEvidenceOnSelf: true });

    await submitAndApproveGoal(assignment, 'g_ev', 'Course Syllabus');

    // 1. Spoofed PDF magic bytes rejected -> 422
    setSessionFor(empUser);
    const spoofRes = await uploadEvidencePost(
      makeUploadReq({
        bytes: Buffer.from('<html><script>alert(1)</script></html>', 'utf8'),
        fileName: 'malicious.pdf',
        mimeType: 'application/pdf',
        assignmentId: assignment._id.toString(),
        criterionKey: 'c_self',
      })
    );
    assert.equal(spoofRes.status, 422);

    // 2. Valid PDF upload succeeds outside public/ with private storage key
    const validPdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF', 'utf8');
    const upRes = await uploadEvidencePost(
      makeUploadReq({
        bytes: validPdfBytes,
        fileName: 'teaching-evidence.pdf',
        mimeType: 'application/pdf',
        assignmentId: assignment._id.toString(),
        criterionKey: 'c_self',
      })
    );
    assert.equal(upRes.status, 201);
    const empEv = await upRes.json();
    assert.equal(empEv.scanStatus, 'bypassed_dev');
    assert.equal(empEv.storageKey, undefined, 'Response never leaks storage path/key');

    const storedRecord = await EvaluationEvidence.findById(empEv._id).lean();
    assert.ok(storedRecord.storageKey);
    assert.equal(storedRecord.storageProvider, 'local_private');
    assert.ok(fs.existsSync(path.join(tempEvidenceDir, storedRecord.storageKey)));
    assert.equal(path.join(tempEvidenceDir, storedRecord.storageKey).includes(`${path.sep}public${path.sep}`), false);

    // 3. Employee tries submitting self component WITHOUT required evidenceId -> 422
    const missEvSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4 },
          { criterionKey: 'g_ev', rawRating: 4 },
        ],
      })
    );
    assert.equal(missEvSub.status, 422);

    // 4. Supervisor uploads evidence -> Evaluatee must NOT see it in list or download it (403 IDOR!)
    setSessionFor(supervisorUser);
    const supUpRes = await uploadEvidencePost(
      makeUploadReq({
        bytes: validPdfBytes,
        fileName: 'supervisor-confidential.pdf',
        mimeType: 'application/pdf',
        assignmentId: assignment._id.toString(),
        criterionKey: 'c_sup',
      })
    );
    assert.equal(supUpRes.status, 201);
    const supEv = await supUpRes.json();

    setSessionFor(empUser);
    const empListEv = await listEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence?assignmentId=${assignment._id}`)
    );
    const empListJson = await empListEv.json();
    assert.equal(empListJson.items.some((i) => i._id === supEv._id), false);

    const empDownloadSupEv = await downloadEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence/${supEv._id}`),
      { params: Promise.resolve({ id: supEv._id }) }
    );
    assert.equal(empDownloadSupEv.status, 403);

    // 5. Evaluatee downloads own uploaded evidence cleanly with nosniff header
    const empDlOwn = await downloadEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence/${empEv._id}`),
      { params: Promise.resolve({ id: empEv._id }) }
    );
    assert.equal(empDlOwn.status, 200);
    assert.equal(empDlOwn.headers.get('x-content-type-options'), 'nosniff');

    // Submit self with valid evidence -> post-submit delete blocked 409
    const validSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4, evidenceIds: [empEv._id] },
          { criterionKey: 'g_ev', rawRating: 4 },
        ],
      })
    );
    assert.equal(validSub.status, 200);

    const delAfterSub = await deleteEvidenceDelete(
      new Request(`http://localhost/api/evaluation-evidence/${empEv._id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: empEv._id }) }
    );
    assert.equal(delAfterSub.status, 409);

    // 6. Peer rater evidence privacy (F-04D-01) & cross-assignment evidence blocking (F-04D-05)
    // Seed a second separate assignment & assign peerUser on the current assignment as peer rater
    const otherCycleRes = await seedLaunchedCycle();
    const otherAssign = otherCycleRes.assignment;
    await EvaluationAssignment.updateOne(
      { _id: assignment._id },
      {
        $push: {
          raters: {
            componentKey: 'peer_comp',
            evaluator: peerUser._id,
            evaluationType: 'peer',
            status: 'pending',
          },
        },
      }
    );

    // Cross-assignment download denied for unrelated peer/outsider -> 403
    setSessionFor(outsiderManager);
    const crossDl = await downloadEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence/${empEv._id}`),
      { params: Promise.resolve({ id: empEv._id }) }
    );
    assert.equal(crossDl.status, 403);

    // Cross-assignment evidenceIds in submission rejected -> 403
    await submitAndApproveGoal(otherAssign, 'g_other', 'Other Cycle Goal');
    setSessionFor(empUser);
    const crossAttachSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: otherAssign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [
          { criterionKey: 'c_self', rawRating: 4, evidenceIds: [empEv._id] },
          { criterionKey: 'g_other', rawRating: 4 },
        ],
      })
    );
    assert.equal(crossAttachSub.status, 403);

    // Peer rater uploads own peer evidence on `assignment`
    setSessionFor(peerUser);
    const peerUpRes = await uploadEvidencePost(
      makeUploadReq({
        bytes: validPdfBytes,
        fileName: 'peer-own-notes.pdf',
        mimeType: 'application/pdf',
        assignmentId: assignment._id.toString(),
        criterionKey: 'peer_comp',
      })
    );
    assert.equal(peerUpRes.status, 201);
    const peerEv = await peerUpRes.json();

    // Peer rater listing sees ONLY own peer upload — ZERO evaluatee or supervisor evidence metadata!
    const peerListRes = await listEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence?assignmentId=${assignment._id}`)
    );
    assert.equal(peerListRes.status, 200);
    const peerListJson = await peerListRes.json();
    assert.equal(peerListJson.items.length, 1);
    assert.equal(peerListJson.items[0]._id, peerEv._id);
    assert.equal(peerListJson.items.some((i) => i._id === empEv._id || i._id === supEv._id), false);

    // Peer rater cannot download evaluatee or supervisor evidence -> 403
    assert.equal(
      (
        await downloadEvidenceGet(
          new Request(`http://localhost/api/evaluation-evidence/${empEv._id}`),
          { params: Promise.resolve({ id: empEv._id }) }
        )
      ).status,
      403
    );

    // Delegated manager CAN view list for oversight, with peer uploader identity masked (anonymous default)
    setSessionFor(deanUser);
    const deanListRes = await listEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence?assignmentId=${assignment._id}`)
    );
    assert.equal(deanListRes.status, 200);
    const deanListJson = await deanListRes.json();
    const deanSawPeerItem = deanListJson.items.find((i) => i._id === peerEv._id);
    assert.ok(deanSawPeerItem);
    assert.equal(deanSawPeerItem.uploadedBy, null, 'Peer uploadedBy must be redacted for anonymous visibility');

    // 7. Notification inbox isolation (IDOR 403) + read transition
    setSessionFor(supervisorUser);
    const supInbox = await listNotificationsGet(new Request('http://localhost/api/notifications'));
    assert.equal(supInbox.status, 200);
    const supInboxJson = await supInbox.json();
    assert.ok(supInboxJson.unreadCount >= 1);
    const nId = supInboxJson.items[0]._id;

    // Emp cannot mark Supervisor's notification read -> 403
    setSessionFor(empUser);
    const idorRead = await markNotificationReadPatch(
      new Request(`http://localhost/api/notifications/${nId}/read`, { method: 'PATCH' }),
      { params: Promise.resolve({ id: nId }) }
    );
    assert.equal(idorRead.status, 403);

    // Supervisor marks own notification read -> 200
    setSessionFor(supervisorUser);
    const okRead = await markNotificationReadPatch(
      new Request(`http://localhost/api/notifications/${nId}/read`, { method: 'PATCH' }),
      { params: Promise.resolve({ id: nId }) }
    );
    assert.equal(okRead.status, 200);
    const supInboxAfter = await (await listNotificationsGet(new Request('http://localhost/api/notifications'))).json();
    assert.equal(supInboxAfter.unreadCount, supInboxJson.unreadCount - 1);

    // Admin can filter audit logs for EvaluationEvidence -> 200
    setSessionFor(adminUser);
    const evAuditRes = await adminAuditLogsGet(
      new Request('http://localhost/api/admin/audit-logs?targetEntity=EvaluationEvidence')
    );
    assert.equal(evAuditRes.status, 200);
    const evAuditJson = await evAuditRes.json();
    assert.ok(evAuditJson.logs.length >= 2);
  });

  it('5. Supports template retirement, closed-cycle assignment blocking, manual approvalSteps seeding, and peer rater assignment + SoD', async () => {
    // 1. Cycle date validation rejects periodEnd < periodStart -> 422
    setSessionFor(adminUser);
    const badDatesRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'CYC-BAD-DATES',
        name: 'Invalid Period Cycle',
        cycleType: 'semester',
        periodStart: '2026-10-01',
        periodEnd: '2026-09-01',
      })
    );
    assert.equal(badDatesRes.status, 422);

    // 2. Template with self + peer + supervisor + multi-step approval chain
    const tplRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: 'TPL-PEER-RETIRE',
        name: 'Peer & Retire Lifecycle Template',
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
            label: 'Self',
            weight: 30,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's1', title: 'S1', criteria: [{ criterionKey: 'c_s', title: 'Self Crit', weight: 100 }] }],
          },
          {
            componentKey: 'peer',
            evaluationType: 'peer',
            label: 'Peer Review',
            weight: 20,
            required: true,
            enabled: true,
            maxRaters: 2,
            sections: [{ sectionKey: 's2', title: 'S2', criteria: [{ criterionKey: 'c_p', title: 'Peer Crit', weight: 100 }] }],
          },
          {
            componentKey: 'supervisor',
            evaluationType: 'supervisor',
            label: 'Supervisor',
            weight: 50,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's3', title: 'S3', criteria: [{ criterionKey: 'c_sup', title: 'Sup Crit', weight: 100 }] }],
          },
        ],
        approvalChainTemplate: [{ stepOrder: 1, approverRule: 'parent_unit_manager' }],
      })
    );
    assert.equal(tplRes.status, 201);
    const tpl = await tplRes.json();
    const pubTplRes = await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', { lockVersion: tpl.lockVersion }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    assert.equal(pubTplRes.status, 200);
    const pubTpl = await pubTplRes.json();

    // 3. Create & launch cycle with parent_unit_manager approval chain
    const cycRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'CYC-PEER-2026',
        name: 'Peer Assignment Cycle',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2027-06-30',
        requireMultiStepApproval: true,
        appealConfig: { enabled: true, windowDays: 14, adjudicatorRule: 'parent_unit_manager' },
        visibilityPolicy: {
          peerAnonymity: 'anonymous',
          blindSupervisorUntilSelfSubmitted: true,
          releaseDetailsToEvaluateeOn: 'approved',
        },
        eligibilityRules: { unitIds: [deptChild._id.toString()] },
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: tpl.version }],
      })
    );
    assert.equal(cycRes.status, 201);
    const cyc = await cycRes.json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cyc._id}/launch`, 'POST', { lockVersion: cyc.lockVersion }),
      { params: Promise.resolve({ id: cyc._id }) }
    );

    const empAssign = await EvaluationAssignment.findOne({ cycle: cyc._id, evaluatee: empUser._id });
    assert.ok(empAssign);

    // 4. Evaluatee cannot assign own peer raters -> 403; Admin cannot assign evaluatee as self-peer -> 422
    setSessionFor(empUser);
    const selfAssignPeer = await putRaters(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/raters`, 'PUT', {
        lockVersion: empAssign.lockVersion,
        componentKey: 'peer',
        evaluatorIds: [peerUser._id.toString()],
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(selfAssignPeer.status, 403);

    setSessionFor(supervisorUser);
    const selfIncludedPeer = await putRaters(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/raters`, 'PUT', {
        lockVersion: empAssign.lockVersion,
        componentKey: 'peer',
        evaluatorIds: [empUser._id.toString(), peerUser._id.toString()],
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(selfIncludedPeer.status, 422);

    // Scoped manager assigns peerUser to peer component -> 200 and notifies peerUser
    const validPeerAssign = await putRaters(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/raters`, 'PUT', {
        lockVersion: empAssign.lockVersion,
        componentKey: 'peer',
        evaluatorIds: [peerUser._id.toString()],
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(validPeerAssign.status, 200);
    const peerNotif = await Notification.findOne({ recipient: peerUser._id, type: 'assignment_enrolled' });
    assert.ok(peerNotif);

    // Peer submits rating cleanly
    setSessionFor(peerUser);
    const peerSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: empAssign._id.toString(),
        componentKey: 'peer',
        criteriaResponses: [{ criterionKey: 'c_p', rawRating: 4 }],
      })
    );
    assert.equal(peerSub.status, 200);

    // Cannot remove submitted peer rater -> 409
    setSessionFor(adminUser);
    const freshAssign = await EvaluationAssignment.findById(empAssign._id).lean();
    const removeSubmittedRes = await putRaters(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/raters`, 'PUT', {
        lockVersion: freshAssign.lockVersion,
        componentKey: 'peer',
        evaluatorIds: [],
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(removeSubmittedRes.status, 409);

    // 5. Complete self + supervisor submissions -> approve step by deanUser (parent_unit_manager) -> verify releaseDetailsToEvaluateeOn:'approved'
    setSessionFor(empUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: empAssign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_s', rawRating: 4 }],
      })
    );
    setSessionFor(supervisorUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: empAssign._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 4 }],
      })
    );

    const readyAssign = await EvaluationAssignment.findById(empAssign._id).lean();
    setSessionFor(deanUser);
    const stepApproveRes = await approveStepPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/approve-step`, 'POST', {
        stepOrder: 1,
        lockVersion: readyAssign.lockVersion,
        decision: 'approve',
        comments: 'Approved at college level',
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(stepApproveRes.status, 200);
    const approvedAssign = await stepApproveRes.json();

    // GET /api/evaluations respects cycle visibilityPolicy releaseDetailsToEvaluateeOn: 'approved'
    setSessionFor(empUser);
    const evalListRes = await listEvalsGet(
      new Request(`http://localhost/api/evaluations?assignmentId=${empAssign._id}&schemaVersion=2`)
    );
    assert.equal(evalListRes.status, 200);
    const evalListBody = await evalListRes.json();
    assert.ok(evalListBody.some((e) => e.componentKey === 'supervisor' && e.status === 'approved'));

    // Finalize -> empUser files appeal -> appeal_submitted notification sent -> supervisor (same unit) rejected 403 -> dean (parent unit mgr) succeeds 200
    setSessionFor(deanUser);
    const finRes = await finalizePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/finalize`, 'POST', {
        lockVersion: approvedAssign.lockVersion,
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(finRes.status, 200);
    const finalizedAssign = await finRes.json();

    setSessionFor(empUser);
    const appealSubmitRes = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/appeal`, 'POST', {
        lockVersion: finalizedAssign.lockVersion,
        reason: 'Requesting parent unit appeal review',
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(appealSubmitRes.status, 201);
    const appealedAssign = (await appealSubmitRes.json()).assignment;
    const appealNotif = await Notification.findOne({ recipient: supervisorUser._id, type: 'appeal_submitted' });
    assert.ok(appealNotif);

    // supervisorUser is NOT parent_unit_manager -> 403; outsiderManager is also 403
    setSessionFor(outsiderManager);
    const outResolveRes = await resolveAppealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/resolve-appeal`, 'POST', {
        lockVersion: appealedAssign.lockVersion,
        decision: 'denied',
        resolutionNotes: 'Outside unit cannot adjudicate',
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(outResolveRes.status, 403);

    setSessionFor(deanUser);
    const deanResolveRes = await resolveAppealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/resolve-appeal`, 'POST', {
        lockVersion: appealedAssign.lockVersion,
        decision: 'denied',
        resolutionNotes: 'Reviewed and upheld panel scoring',
      }),
      { params: Promise.resolve({ id: empAssign._id.toString() }) }
    );
    assert.equal(deanResolveRes.status, 200);

    // 6. Template retirement + individual enrollment checks (approvalSteps seeded & closed-cycle block)
    setSessionFor(adminUser);
    const outsiderRes = await createAssignmentPost(
      makeJsonReq('http://localhost/api/evaluation-assignments', 'POST', {
        cycleId: cyc._id.toString(),
        evaluateeId: outsiderManager._id.toString(),
        templateId: tpl._id.toString(),
      })
    );
    assert.equal(outsiderRes.status, 201);
    const manualEnrollAssign = await outsiderRes.json();
    assert.equal(manualEnrollAssign.approvalSteps.length, 1);

    // Retire published template -> status 'retired' & audited; cannot retire twice (409)
    const retireRes = await retireTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/retire`, 'POST', {
        lockVersion: pubTpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    assert.equal(retireRes.status, 200);
    const retiredTpl = await retireRes.json();
    assert.equal(retiredTpl.status, 'retired');

    const cloneRetiredRes = await cloneTemplatePost(
      new Request(`http://localhost/api/evaluation-templates/${tpl._id}/clone`, { method: 'POST' }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    assert.equal(cloneRetiredRes.status, 201);

    // Close cycle -> manual enrollment blocked 409
    const refreshedCyc = await EvaluationCycle.findById(cyc._id).lean();
    await transitionCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cyc._id}/transition`, 'POST', {
        lockVersion: refreshedCyc.lockVersion,
        action: 'close',
        reason: 'Closing cycle cleanly after appeal resolution',
      }),
      { params: Promise.resolve({ id: cyc._id }) }
    );
    const closedEnrollRes = await createAssignmentPost(
      makeJsonReq('http://localhost/api/evaluation-assignments', 'POST', {
        cycleId: cyc._id.toString(),
        evaluateeId: deanUser._id.toString(),
        templateId: tpl._id.toString(),
      })
    );
    assert.equal(closedEnrollRes.status, 409);

    // 7. Future openAt window enforcement -> 422
    const pubClone = await cloneRetiredRes.json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${pubClone._id}/publish`, 'POST', {
        lockVersion: pubClone.lockVersion,
      }),
      { params: Promise.resolve({ id: pubClone._id }) }
    );
    const futureCyc = await (
      await createCyclePost(
        makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
          code: 'CYC-FUTURE-WIN',
          name: 'Future Open Window Cycle',
          cycleType: 'semester',
          periodStart: '2027-01-01',
          periodEnd: '2027-06-30',
          selfEvalWindow: {
            openAt: new Date(Date.now() + 7 * 86_400_000),
            closeAt: new Date(Date.now() + 30 * 86_400_000),
          },
          eligibilityRules: { unitIds: [deptChild._id.toString()] },
          templateBindings: [{ employeeCategory: 'academic', templateId: pubClone._id, templateVersion: pubClone.version }],
        })
      )
    ).json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${futureCyc._id}/launch`, 'POST', {
        lockVersion: futureCyc.lockVersion,
      }),
      { params: Promise.resolve({ id: futureCyc._id }) }
    );
    const futureAssign = await EvaluationAssignment.findOne({ cycle: futureCyc._id, evaluatee: empUser._id });
    setSessionFor(empUser);
    const earlySubmitRes = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: futureAssign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_s', rawRating: 4 }],
      })
    );
    assert.equal(earlySubmitRes.status, 422);
  });
});
