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
const { POST: createCyclePost } = await import('@/app/api/evaluation-cycles/route');
const { POST: launchCyclePost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { GET: getAssignmentGet } = await import('@/app/api/evaluation-assignments/[id]/route');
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
    await mongoose.disconnect();
    if (mongodProc && !mongodProc.killed) mongodProc.kill('SIGTERM');
    if (tempDbDir && fs.existsSync(tempDbDir)) fs.rmSync(tempDbDir, { recursive: true, force: true });
    if (tempEvidenceDir && fs.existsSync(tempEvidenceDir)) fs.rmSync(tempEvidenceDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    globalThis.__TEST_SESSION__ = null;
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      EvaluationTemplate.deleteMany({}),
      EvaluationCycle.deleteMany({}),
      EvaluationAssignment.deleteMany({}),
      Evaluation.deleteMany({}),
      Notification.deleteMany({}),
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
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id }],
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

  it('1. Enforces component submission completeness, custom goal locking, duplicate prevention, notifications, and review/superseded replacement', async () => {
    const { assignment } = await seedLaunchedCycle();

    // Employee adds & submits custom goal (40%), supervisor approves (SoD enforced)
    setSessionFor(empUser);
    const goalDraft = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: assignment.lockVersion,
        action: 'submit_for_approval',
        goals: [{ goalId: 'g1', componentKey: 'self', title: 'Publish Paper', weight: 40 }],
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    assert.equal(goalDraft.status, 200);
    const afterSub = await goalDraft.json();

    setSessionFor(supervisorUser);
    const goalApprove = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: afterSub.lockVersion,
        action: 'approve',
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    assert.equal(goalApprove.status, 200);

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
    setSessionFor(empUser);
    const g1 = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: assignment.lockVersion,
        action: 'submit_for_approval',
        goals: [{ goalId: 'g1', componentKey: 'self', title: 'Goal One', weight: 40 }],
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    const g1Json = await g1.json();
    setSessionFor(supervisorUser);
    await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: g1Json.lockVersion,
        action: 'approve',
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );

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

    // Finalize by Admin -> computes 82.5% composite, keeps performanceBand null (DEC-07), locks child evals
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

    // Override on active unfinalized assignment works with mandatory reason & audit
    const overRes = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${unconf.assignment._id}/override`, 'POST', {
        lockVersion: unconf.assignment.lockVersion,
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
    // Part A: Appeals disabled by default (DEC-09)
    const { assignment: aDisabled } = await seedLaunchedCycle({
      appealConfig: { enabled: false, windowDays: null, adjudicatorRule: null },
    });
    setSessionFor(empUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aDisabled._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_self', rawRating: 4 }],
      })
    );
    setSessionFor(supervisorUser);
    await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: aDisabled._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [{ criterionKey: 'c_sup', rawRating: 4 }],
      })
    );
    // Notice goal weight wasn't configured here -> add approved goal or submit failed without goal; wait seedLaunchedCycle had allowCustomGoals: true!
    // Let's submit goal cleanly on enabled cycle instead after verifying 422 appeal lock on finalized cycle.
    await EvaluationAssignment.findByIdAndUpdate(aDisabled._id, { $set: { overallStatus: 'finalized', lockVersion: 1 } });

    setSessionFor(empUser);
    const ackDisabled = await acknowledgePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/acknowledge`, 'POST', {
        lockVersion: 1,
        comments: 'Seen and acknowledged',
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(ackDisabled.status, 200);
    const acked = await ackDisabled.json();
    assert.equal(acked.evaluateeAcknowledgment.acknowledged, true);

    // Appeal rejected 422 because cycle appealConfig is disabled
    const blockedAppeal = await appealPost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aDisabled._id}/appeal`, 'POST', {
        lockVersion: acked.lockVersion,
        reason: 'Trying appeal on unconfigured policy',
      }),
      { params: Promise.resolve({ id: aDisabled._id.toString() }) }
    );
    assert.equal(blockedAppeal.status, 422);

    // Part B: Configured appeal cycle (windowDays: 7, adjudicatorRule: 'hr_admin')
    const { assignment: aEnabled } = await seedLaunchedCycle({
      appealConfig: { enabled: true, windowDays: 7, adjudicatorRule: 'hr_admin' },
    });
    setSessionFor(empUser);
    const gDraft = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aEnabled._id}/goals`, 'PUT', {
        lockVersion: aEnabled.lockVersion,
        action: 'submit_for_approval',
        goals: [{ goalId: 'g_app', componentKey: 'self', title: 'Teaching', weight: 40 }],
      }),
      { params: Promise.resolve({ id: aEnabled._id.toString() }) }
    );
    const gJson = await gDraft.json();
    setSessionFor(supervisorUser);
    await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${aEnabled._id}/goals`, 'PUT', {
        lockVersion: gJson.lockVersion,
        action: 'approve',
      }),
      { params: Promise.resolve({ id: aEnabled._id.toString() }) }
    );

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

    // Submit custom goal approval first
    setSessionFor(empUser);
    const gSub = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: assignment.lockVersion,
        action: 'submit_for_approval',
        goals: [{ goalId: 'g_ev', componentKey: 'self', title: 'Course Syllabus', weight: 40 }],
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    const gSubJson = await gSub.json();
    setSessionFor(supervisorUser);
    await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/goals`, 'PUT', {
        lockVersion: gSubJson.lockVersion,
        action: 'approve',
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );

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

    // 6. Notification inbox isolation (IDOR 403) + read transition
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
});
