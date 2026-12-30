import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27031;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04b_integration`;

let mongodProc = null;
let tempDbDir = null;

// Dedicated isolated test database URI (never production)
process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { default: EvaluationEvidence } = await import('@/models/EvaluationEvidence');
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: Task } = await import('@/models/Task');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: middleware } = await import('@/middleware');

const { GET: listTemplatesGet, POST: createTemplatePost } = await import(
  '@/app/api/evaluation-templates/route'
);
const { GET: getTemplateGet, PATCH: patchTemplatePatch } = await import(
  '@/app/api/evaluation-templates/[id]/route'
);
const { POST: publishTemplatePost } = await import(
  '@/app/api/evaluation-templates/[id]/publish/route'
);
const { POST: cloneTemplatePost } = await import(
  '@/app/api/evaluation-templates/[id]/clone/route'
);
const { GET: listCyclesGet, POST: createCyclePost } = await import(
  '@/app/api/evaluation-cycles/route'
);
const { PATCH: patchCyclePatch } = await import('@/app/api/evaluation-cycles/[id]/route');
const { POST: launchCyclePost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { handleApiError } = await import('@/lib/authz');
const { GET: listAssignmentsGet, POST: createAssignmentPost } = await import(
  '@/app/api/evaluation-assignments/route'
);
const { GET: getAssignmentGet } = await import('@/app/api/evaluation-assignments/[id]/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { POST: saveDraftPost } = await import('@/app/api/evaluations/save-draft/route');
const { GET: listEvalsGet } = await import('@/app/api/evaluations/route');
const { GET: legacyEvalsGet } = await import('@/app/api/evaluations/legacy/route');
const { POST: approveEvalPost } = await import('@/app/api/evaluations/[id]/approve/route');
const { POST: reviewEvalPost } = await import('@/app/api/evaluations/[id]/review/route');
const { POST: generatePdfPost } = await import('@/app/api/reports/generate-pdf/route');
const { POST: selfSubmitPost } = await import('@/app/api/self-evaluation/submit/route');
const { POST: peerSubmitPost } = await import('@/app/api/peer-evaluation/submit/route');
const { GET: empResultsGet } = await import('@/app/api/employee/evaluation-results/route');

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

function makeValidTemplateBody(overrides = {}) {
  return {
    templateKey: 'ASTU-GEN-V1',
    name: 'Configurable Evaluation Blueprint',
    applicableCategories: ['academic', 'administrative'],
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
        weight: 20,
        required: true,
        enabled: true,
        sections: [
          {
            sectionKey: 's1',
            title: 'Self Section',
            criteria: [{ criterionKey: 'c_self', title: 'Task Delivery', weight: 100 }],
          },
        ],
      },
      {
        componentKey: 'supervisor',
        evaluationType: 'supervisor',
        label: 'Supervisor',
        weight: 80,
        required: true,
        enabled: true,
        allowCustomGoals: true,
        maxCustomGoalWeight: 30,
        sections: [
          {
            sectionKey: 's2',
            title: 'Supervisor Section',
            criteria: [{ criterionKey: 'c_sup', title: 'Core Work', weight: 70 }],
          },
        ],
      },
    ],
    performanceBands: [],
    approvalChainTemplate: [],
    missingComponentPolicy: 'fail_completeness',
    ...overrides,
  };
}

describe('Phase 04B Isolated MongoDB 8.0 Core Engine & Security Integration Suite', () => {
  let adminUser;
  let deanUser; // role === 'employee' delegated as College Department.manager!
  let teamlessLeader; // role === 'team-leader' with team === null
  let teamLeaderA;
  let empA1;
  let empA2;
  let empOtherDept;
  let collegeUnit;
  let deptCSE;
  let deptOther;
  let teamAlpha;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu_phase04b_db_'));
    mongodProc = spawn(MONGOD_PATH, ['--dbpath', tempDbDir, '--port', String(TEST_PORT), '--bind_ip', '127.0.0.1'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForPort(mongodProc);

    global.mongoose = { conn: null, promise: null };
    await connectDB();
    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      EmploymentAssignment.syncIndexes(),
      EvaluationTemplate.syncIndexes(),
      EvaluationCycle.syncIndexes(),
      EvaluationAssignment.syncIndexes(),
      EvaluationEvidence.syncIndexes(),
      Evaluation.syncIndexes(),
      Task.syncIndexes(),
      AuditLog.syncIndexes(),
    ]);
  });

  after(async () => {
    await mongoose.disconnect().catch(() => {});
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 500));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    setSessionFor(null);
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      mongoose.connection.collection('employmentassignments').deleteMany({}),
      mongoose.connection.collection('evaluationtemplates').deleteMany({}),
      EvaluationCycle.deleteMany({}),
      mongoose.connection.collection('evaluationassignments').deleteMany({}),
      mongoose.connection.collection('evaluationevidences').deleteMany({}),
      mongoose.connection.collection('evaluations').deleteMany({}),
      Task.deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
    ]);

    adminUser = await User.create({
      firstName: 'System',
      lastName: 'Admin',
      email: 'admin@astu.test',
      password: 'Password123!',
      role: 'admin',
      employeeCategory: 'management',
      isActive: true,
      approvalStatus: 'approved',
    });

    deanUser = await User.create({
      firstName: 'College',
      lastName: 'Dean',
      email: 'dean@astu.test',
      password: 'Password123!',
      role: 'employee', // Strictly 3-role auth: employee appointed as Department.manager (DEC-01 / COR-04)
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });

    teamlessLeader = await User.create({
      firstName: 'Teamless',
      lastName: 'Leader',
      email: 'teamless@astu.test',
      password: 'Password123!',
      role: 'team-leader',
      employeeCategory: 'administrative',
      team: null,
      isActive: true,
      approvalStatus: 'approved',
    });

    collegeUnit = await Department.create({
      name: 'College of Electrical Engineering & Computing',
      code: 'COEEC',
      unitType: 'college',
      manager: deanUser._id,
    });

    deptCSE = await Department.create({
      name: 'Computer Science & Engineering',
      code: 'CSE',
      unitType: 'department',
      parentUnit: collegeUnit._id,
    });

    deptOther = await Department.create({
      name: 'Civil Engineering',
      code: 'CIVIL',
      unitType: 'department',
    });

    teamLeaderA = await User.create({
      firstName: 'Team',
      lastName: 'LeaderA',
      email: 'tla@astu.test',
      password: 'Password123!',
      role: 'team-leader',
      department: deptCSE._id,
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
    });

    teamAlpha = await Team.create({
      name: 'Software Research Group',
      code: 'SRG',
      department: deptCSE._id,
      leader: teamLeaderA._id,
    });
    teamLeaderA.team = teamAlpha._id;
    await teamLeaderA.save();

    empA1 = await User.create({
      firstName: 'Abebe',
      lastName: 'Bikila',
      email: 'emp1@astu.test',
      password: 'Password123!',
      role: 'employee',
      department: deptCSE._id,
      team: teamAlpha._id,
      supervisor: teamLeaderA._id,
      employeeCategory: 'academic',
      employmentType: 'full_time',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-1001',
    });

    empA2 = await User.create({
      firstName: 'Chaltu',
      lastName: 'Gemechu',
      email: 'emp2@astu.test',
      password: 'Password123!',
      role: 'employee',
      department: deptCSE._id,
      team: teamAlpha._id,
      supervisor: teamLeaderA._id,
      employeeCategory: 'academic',
      employmentType: 'full_time',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-1002',
    });

    empOtherDept = await User.create({
      firstName: 'Dawit',
      lastName: 'Tadesse',
      email: 'other@astu.test',
      password: 'Password123!',
      role: 'employee',
      department: deptOther._id,
      employeeCategory: 'academic',
      employmentType: 'full_time',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-2001',
    });
  });

  it('1. Preserves Version 1 Evaluation behavior and isolates legacy records ({ schemaVersion: { $ne: 2 } })', async () => {
    // Raw legacy document missing schemaVersion
    const legacyId = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('evaluations').insertOne({
      _id: legacyId,
      evaluator: empA2._id,
      evaluatee: empA1._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: new Date('2025-01-01'), endDate: new Date('2025-12-31') },
      criteria: [{ criterion: 'Collab', weight: 1, score: 3 }],
      overallScore: 3,
      status: 'approved',
      isActive: true,
      createdAt: new Date('2025-06-01'),
    });

    // Version 1 Mongoose save still runs v1 weighted hook
    const v1Doc = new Evaluation({
      evaluator: teamLeaderA._id,
      evaluatee: empA1._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: new Date('2025-01-01'), endDate: new Date('2025-12-31') },
      criteria: [{ criterion: 'Legacy', weight: 100, score: 85 }],
      status: 'submitted',
    });
    await v1Doc.save();
    assert.equal(v1Doc.overallScore, 85);
    assert.equal(v1Doc.schemaVersion, 1);

    // Private legacy draft authored by empA1 must stay hidden from admin & team-leader
    const v1Draft = new Evaluation({
      evaluator: empA1._id,
      evaluatee: empA1._id,
      evaluationType: 'self',
      evaluationPeriod: { startDate: new Date('2025-01-01'), endDate: new Date('2025-12-31') },
      criteria: [{ criterion: 'Private Draft', weight: 100, score: 70 }],
      status: 'draft',
    });
    await v1Draft.save();

    // Legacy read endpoint sees approved records, redacts peer evaluator identity for evaluatee
    setSessionFor(empA1);
    const legacyRes = await legacyEvalsGet(new Request('http://localhost/api/evaluations/legacy'));
    assert.equal(legacyRes.status, 200);
    const legacyBody = await legacyRes.json();
    const peerItems = legacyBody.items.filter((i) => i.evaluationType === 'peer');
    assert.equal(peerItems.length, 1); // submitted v1 doc hidden from evaluatee; approved shown
    assert.equal(peerItems[0].evaluator, null); // peer evaluator identity redacted!
    assert.ok(legacyBody.legacyWarning);

    // Admin and team-leader must not see empA1's private draft on legacy endpoint
    setSessionFor(adminUser);
    const adminLegacyRes = await legacyEvalsGet(new Request('http://localhost/api/evaluations/legacy'));
    assert.equal(adminLegacyRes.status, 200);
    const adminLegacyBody = await adminLegacyRes.json();
    assert.equal(adminLegacyBody.items.some((i) => String(i._id) === String(v1Draft._id)), false);

    setSessionFor(teamLeaderA);
    const leaderLegacyRes = await legacyEvalsGet(new Request('http://localhost/api/evaluations/legacy'));
    assert.equal(leaderLegacyRes.status, 200);
    const leaderLegacyBody = await leaderLegacyRes.json();
    assert.equal(leaderLegacyBody.items.some((i) => String(i._id) === String(v1Draft._id)), false);

    // Version 2 query sees zero legacy records
    setSessionFor(adminUser);
    const v2OnlyRes = await listEvalsGet(new Request('http://localhost/api/evaluations?schemaVersion=2'));
    assert.equal(v2OnlyRes.status, 200);
    const v2Only = await v2OnlyRes.json();
    assert.equal(v2Only.length, 0);
  });

  it('2. Template CRUD, unconfigured performanceBands publish, immutability, clone, and lockVersion concurrency', async () => {
    // Non-admin blocked from creating template
    setSessionFor(deanUser);
    const forbiddenCreate = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', makeValidTemplateBody())
    );
    assert.equal(forbiddenCreate.status, 403);

    // Admin creates draft with empty performanceBands ([])
    setSessionFor(adminUser);
    const createRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', makeValidTemplateBody())
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.status, 'draft');
    assert.equal(created.performanceBands.length, 0);

    // Concurrent stale lockVersion update rejected (409)
    const stalePatch = await patchTemplatePatch(
      makeJsonReq(`http://localhost/api/evaluation-templates/${created._id}`, 'PATCH', {
        lockVersion: 99,
        name: 'Stale Name',
      }),
      { params: Promise.resolve({ id: created._id.toString() }) }
    );
    assert.equal(stalePatch.status, 409);

    // Publish succeeds without requiring performanceBands (DEC-07 / COR-03)
    const pubRes = await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${created._id}/publish`, 'POST', {
        lockVersion: created.lockVersion,
      }),
      { params: Promise.resolve({ id: created._id.toString() }) }
    );
    assert.equal(pubRes.status, 200);
    const published = await pubRes.json();
    assert.equal(published.status, 'published');

    // Published template cannot be patched (409)
    const immutablePatch = await patchTemplatePatch(
      makeJsonReq(`http://localhost/api/evaluation-templates/${created._id}`, 'PATCH', {
        lockVersion: published.lockVersion,
        name: 'Mutate Published',
      }),
      { params: Promise.resolve({ id: created._id.toString() }) }
    );
    assert.equal(immutablePatch.status, 409);

    // Clone creates editable v2 draft
    const cloneRes = await cloneTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${created._id}/clone`, 'POST', {}),
      { params: Promise.resolve({ id: created._id.toString() }) }
    );
    assert.equal(cloneRes.status, 201);
    const cloned = await cloneRes.json();
    assert.equal(cloned.version, 2);
    assert.equal(cloned.status, 'draft');

    // Delegated unit manager (employee role + Department.manager) can read published template, cannot read draft
    setSessionFor(deanUser);
    const deanListRes = await listTemplatesGet(new Request('http://localhost/api/evaluation-templates'));
    assert.equal(deanListRes.status, 200);
    const deanList = await deanListRes.json();
    assert.equal(deanList.items.length, 1);
    assert.equal(deanList.items[0]._id.toString(), published._id.toString());

    const draftFetch = await getTemplateGet(new Request(`http://localhost/api/evaluation-templates/${cloned._id}`), {
      params: Promise.resolve({ id: cloned._id.toString() }),
    });
    assert.equal(draftFetch.status, 403);
  });

  it('3. Cycle policy gating (DEC-07/08/09), dryRun safety, bulk snapshot enrollment, and duplicate assignment prevention', async () => {
    setSessionFor(adminUser);
    const tRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', makeValidTemplateBody())
    );
    const tpl = await tRes.json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', {
        lockVersion: tpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id.toString() }) }
    );

    // DEC-08: Student evaluation blocked on create (422)
    const badStudentCycle = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'CYC-STU',
        name: 'Blocked Student',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-06-30',
        enableStudentEvaluation: true,
      })
    );
    assert.equal(badStudentCycle.status, 422);

    // DEC-09: Appeal enabled without windowDays rejected (422)
    const badAppealCycle = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'CYC-APP',
        name: 'Blocked Appeal',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-06-30',
        appealConfig: { enabled: true },
      })
    );
    assert.equal(badAppealCycle.status, 422);

    // COR-03: Cycle requiring unconfigured performanceBands rejected on launch (422)
    const cBandRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'CYC-BAND-REQ',
        name: 'Cycle Requiring Bands',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-06-30',
        requirePerformanceBands: true,
        templateBindings: [{ employeeCategory: 'academic', templateId: tpl._id, templateVersion: 1 }],
      })
    );
    const cBand = await cBandRes.json();
    const blockedLaunch = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cBand._id}/launch`, 'POST', {
        lockVersion: cBand.lockVersion,
      }),
      { params: Promise.resolve({ id: cBand._id.toString() }) }
    );
    assert.equal(blockedLaunch.status, 422);

    // Valid policy-compliant cycle launch: dryRun creates 0 assignments
    const cycleRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: '2026-SEM1',
        name: '2026 Semester I',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-06-30',
        eligibilityRules: { unitIds: [collegeUnit._id] },
      })
    );
    assert.equal(cycleRes.status, 201);
    const cycle = await cycleRes.json();

    const dryRes = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', {
        lockVersion: cycle.lockVersion,
        dryRun: true,
      }),
      { params: Promise.resolve({ id: cycle._id.toString() }) }
    );
    assert.equal(dryRes.status, 200);
    const dryBody = await dryRes.json();
    assert.equal(dryBody.dryRun, true);
    assert.ok(dryBody.eligibleCount >= 3);
    assert.equal(await EvaluationAssignment.countDocuments({}), 0);

    // Live launch creates snapshots including Department.ancestors
    const liveRes = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', {
        lockVersion: cycle.lockVersion,
        dryRun: false,
      }),
      { params: Promise.resolve({ id: cycle._id.toString() }) }
    );
    assert.equal(liveRes.status, 200);

    // Duplicate unique index prevents duplicate enrollment for same cycle + evaluatee (11000 -> 409)
    const dupAssign = new EvaluationAssignment({
      cycle: cycle._id,
      evaluatee: empA1._id,
      template: tpl._id,
      templateVersion: 1,
      orgSnapshot: { department: deptCSE._id, employeeCategory: 'academic' },
      templateSnapshot: {},
    });
    await assert.rejects(() => dupAssign.save(), /E11000|duplicate/i);
  });

  it('4. Version 2 draft creation (save-draft), custom goals locking, delegated unit auth (employee-role Dean), and historical snapshot immutability', async () => {
    setSessionFor(adminUser);
    const tpl = await (
      await createTemplatePost(
        makeJsonReq('http://localhost/api/evaluation-templates', 'POST', makeValidTemplateBody())
      )
    ).json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', {
        lockVersion: tpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id.toString() }) }
    );

    const cycle = await (
      await createCyclePost(
        makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
          code: '2026-V2',
          name: 'Cycle V2',
          cycleType: 'semester',
          periodStart: '2026-01-01',
          periodEnd: '2026-06-30',
          eligibilityRules: { unitIds: [collegeUnit._id] },
        })
      )
    ).json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', {
        lockVersion: cycle.lockVersion,
      }),
      { params: Promise.resolve({ id: cycle._id.toString() }) }
    );

    const empA1Assign = await EvaluationAssignment.findOne({ cycle: cycle._id, evaluatee: empA1._id });
    assert.ok(empA1Assign);
    assert.equal(String(empA1Assign.orgSnapshot.department), deptCSE._id.toString());
    assert.ok(
      empA1Assign.orgSnapshot.departmentAncestors.some((a) => a.toString() === collegeUnit._id.toString())
    );

    // Middleware allows authenticated employee-role Dean on /evaluations/** while blocking /admin/**
    const mwEvalAllowed = middleware({
      nextUrl: new URL('http://localhost/evaluations/manage'),
      url: 'http://localhost/evaluations/manage',
      nextauth: { token: { role: 'employee', invalidated: false } },
    });
    assert.equal(mwEvalAllowed.status, 200);
    const mwAdminBlocked = middleware({
      nextUrl: new URL('http://localhost/admin/dashboard'),
      url: 'http://localhost/admin/dashboard',
      nextauth: { token: { role: 'employee', invalidated: false } },
    });
    assert.equal(mwAdminBlocked.status, 307);

    // Employee A1 creates custom goals draft, cannot self-approve (403)
    setSessionFor(empA1);
    const selfGoalApprove = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empA1Assign._id}/goals`, 'PUT', {
        lockVersion: empA1Assign.lockVersion,
        componentKey: 'supervisor',
        action: 'approve',
        goals: [{ goalId: 'g1', title: 'Course Syllabus', weight: 30 }],
      }),
      { params: Promise.resolve({ id: empA1Assign._id.toString() }) }
    );
    assert.equal(selfGoalApprove.status, 403);

    // Delegated College Dean (role === 'employee', Department.manager of COEEC ancestor) CAN approve goals!
    setSessionFor(deanUser);
    const deanGoalApprove = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empA1Assign._id}/goals`, 'PUT', {
        lockVersion: empA1Assign.lockVersion,
        componentKey: 'supervisor',
        action: 'approve',
        goals: [{ goalId: 'g1', title: 'Course Syllabus', weight: 30 }],
      }),
      { params: Promise.resolve({ id: empA1Assign._id.toString() }) }
    );
    assert.equal(deanGoalApprove.status, 200);

    // Transfer empA1 to deptOther mid-cycle -> orgSnapshot remains in COEEC/CSE so Dean retains cycle access,
    // and teamlessLeader stays denied (403)
    await User.findByIdAndUpdate(empA1._id, { department: deptOther._id, team: null });
    const deanAssignRes = await getAssignmentGet(
      new Request(`http://localhost/api/evaluation-assignments/${empA1Assign._id}`),
      { params: Promise.resolve({ id: empA1Assign._id.toString() }) }
    );
    assert.equal(deanAssignRes.status, 200);

    setSessionFor(teamlessLeader);
    const teamlessAssignRes = await listAssignmentsGet(new Request('http://localhost/api/evaluation-assignments'));
    assert.equal(teamlessAssignRes.status, 200);
    const teamlessBody = await teamlessAssignRes.json();
    // Teamless leader without managed unit sees only own assignments (none here)
    assert.equal(teamlessBody.items.length, 0);

    const teamlessIdor = await getAssignmentGet(
      new Request(`http://localhost/api/evaluation-assignments/${empA1Assign._id}`),
      { params: Promise.resolve({ id: empA1Assign._id.toString() }) }
    );
    assert.equal(teamlessIdor.status, 403);

    // Employee saves partial v2 draft cleanly via save-draft without legacy Math.round interference
    setSessionFor(empA1);
    const draftRes = await saveDraftPost(
      makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
        assignmentId: empA1Assign._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c_self', rawRating: 3 }],
      })
    );
    assert.equal(draftRes.status, 200);
    const draftDoc = await draftRes.json();
    assert.equal(draftDoc.schemaVersion, 2);
    assert.equal(draftDoc.overallScore, 75);

    // TeamLeaderA tries to save a supervisor partial draft with 0 criteria rated (allowed on draft, score null)
    setSessionFor(teamLeaderA);
    const supDraftRes = await saveDraftPost(
      makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
        assignmentId: empA1Assign._id.toString(),
        componentKey: 'supervisor',
        criteriaResponses: [],
      })
    );
    assert.equal(supDraftRes.status, 200);
    const supDraft = await supDraftRes.json();
    assert.equal(supDraft.overallScore, undefined);
    assert.equal(supDraft.criteria[0].score, null);
  });

  it('5. Hardened legacy endpoints block self-approval, redact peer identities & drafts, stream real PDF, and write AuditLogs', async () => {
    const selfEval = await Evaluation.create({
      schemaVersion: 1,
      evaluator: teamLeaderA._id,
      evaluatee: empA1._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-30') },
      criteria: [{ criterion: 'Work', weight: 100, score: 90 }],
      status: 'submitted',
    });

    // Self-approval by evaluator teamLeaderA blocked (403)
    setSessionFor(teamLeaderA);
    const selfApproveRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${selfEval._id}/approve`, 'POST', {
        status: 'approved',
        reviewComments: 'Trying self approval',
      }),
      { params: Promise.resolve({ id: selfEval._id.toString() }) }
    );
    assert.equal(selfApproveRes.status, 403);

    // Peer evaluation submitted & draft evaluation created for empA1
    await Evaluation.create({
      schemaVersion: 1,
      evaluator: empA2._id,
      evaluatee: empA1._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-30') },
      criteria: [{ criterion: 'Teamwork', weight: 100, score: 80 }],
      status: 'approved',
    });
    await Evaluation.create({
      schemaVersion: 1,
      evaluator: teamLeaderA._id,
      evaluatee: empA1._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-30') },
      criteria: [{ criterion: 'Draft', weight: 100, score: 40 }],
      status: 'draft',
    });

    // EmpA1 requesting /api/reports/generate-pdf receives server-rendered PDF (Phase 04E replaced 501 stub)
    setSessionFor(empA1);
    const pdfRes = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: empA1._id.toString(),
        format: 'pdf',
      })
    );
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 5).toString('ascii'), '%PDF-');

    const jsonReportRes = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: empA1._id.toString(),
      })
    );
    assert.equal(jsonReportRes.status, 200);
    const reportBody = await jsonReportRes.json();
    assert.equal(reportBody.data.evaluations.length, 1);
    assert.equal(reportBody.data.evaluations[0].evaluator, null); // Peer identity stripped!

    // Employee-role College Dean CAN generate department_performance for subordinate deptCSE,
    // blocked from unrelated deptOther (403)
    setSessionFor(deanUser);
    const deanDeptOk = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'department_performance',
        department: deptCSE._id.toString(),
      })
    );
    assert.equal(deanDeptOk.status, 200);

    const deanOtherForbidden = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'department_performance',
        department: deptOther._id.toString(),
      })
    );
    assert.equal(deanOtherForbidden.status, 403);

    // Admin approves selfEval -> AuditLog persisted
    setSessionFor(adminUser);
    const admApproveRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${selfEval._id}/approve`, 'POST', {
        status: 'approved',
      }),
      { params: Promise.resolve({ id: selfEval._id.toString() }) }
    );
    assert.equal(admApproveRes.status, 200);

    const approveAuditCount = await AuditLog.countDocuments({
      targetEntity: 'Evaluation',
      targetId: selfEval._id,
      action: 'EVALUATION_APPROVED',
    });
    assert.equal(approveAuditCount, 1);

    const reportAuditCount = await AuditLog.countDocuments({
      action: 'EVALUATION_REPORT_EXPORTED',
    });
    assert.ok(reportAuditCount >= 2);
  });

  it('6. Enforces v2 duplicate unique index with superseded replacement, approved immutability, evidence delete guard, and blind/threshold redaction', async () => {
    setSessionFor(adminUser);
    const tplBody = makeValidTemplateBody({
      components: [
        {
          componentKey: 'self',
          evaluationType: 'self',
          label: 'Self',
          weight: 50,
          required: true,
          enabled: true,
          sections: [{ sectionKey: 's1', title: 'Self', criteria: [{ criterionKey: 'c1', title: 'T1', weight: 100 }] }],
        },
        {
          componentKey: 'peer',
          evaluationType: 'peer',
          label: 'Peer',
          weight: 50,
          required: true,
          enabled: true,
          sections: [{ sectionKey: 's2', title: 'Peer', criteria: [{ criterionKey: 'p1', title: 'P1', weight: 100 }] }],
        },
      ],
    });
    const tpl = await (
      await createTemplatePost(makeJsonReq('http://localhost/api/evaluation-templates', 'POST', tplBody))
    ).json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', {
        lockVersion: tpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id.toString() }) }
    );

    const cycle = await (
      await createCyclePost(
        makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
          code: '2026-SEC-PRIV',
          name: 'Privacy & Index Cycle',
          cycleType: 'semester',
          periodStart: '2026-01-01',
          periodEnd: '2026-06-30',
          eligibilityRules: { unitIds: [collegeUnit._id] },
          visibilityPolicy: {
            peerAnonymity: 'anonymous',
            minPeersForAggregate: 3,
            blindSupervisorUntilSelfSubmitted: true,
            releaseDetailsToEvaluateeOn: 'finalized',
          },
        })
      )
    ).json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', {
        lockVersion: cycle.lockVersion,
      }),
      { params: Promise.resolve({ id: cycle._id.toString() }) }
    );

    const assign = await EvaluationAssignment.findOne({ cycle: cycle._id, evaluatee: empA1._id });

    // Create v2 peer evaluation & verify duplicate index prevents second active non-superseded record
    const ev1 = await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: assign._id,
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'peer',
      evaluator: empA2._id,
      evaluatee: empA1._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'p1', criterion: 'P1', weight: 100, rawRating: 3, normalizedScore: 75, score: 75 }],
      overallScore: 75,
      status: 'submitted',
    });

    await assert.rejects(
      () =>
        Evaluation.create({
          schemaVersion: 2,
          cycle: cycle._id,
          evaluationAssignment: assign._id,
          template: tpl._id,
          templateVersion: 1,
          componentKey: 'peer',
          evaluator: empA2._id,
          evaluatee: empA1._id,
          evaluationType: 'peer',
          evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
          criteria: [{ criterionKey: 'p1', criterion: 'P1', weight: 100, rawRating: 4, normalizedScore: 100, score: 100 }],
          overallScore: 100,
          status: 'submitted',
        }),
      /E11000|duplicate/i
    );

    // Reject & supersede ev1 via v2 /review (legacy /approve must block v2 with 422, SoD blocks evaluatee/evaluator/out-of-scope)
    setSessionFor(teamLeaderA);
    const legacyBypassRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/approve`, 'POST', {
        status: 'rejected',
        reviewComments: 'Legacy endpoint bypass attempt',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(legacyBypassRes.status, 422, 'Legacy /approve must reject schemaVersion 2 evaluations');

    setSessionFor(empA1);
    const evaluateeReviewRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/review`, 'POST', {
        lockVersion: ev1.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(evaluateeReviewRes.status, 403, 'Evaluatee must not review own evaluation dossier');

    setSessionFor(empA2);
    const evaluatorReviewRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/review`, 'POST', {
        lockVersion: ev1.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(evaluatorReviewRes.status, 403, 'Evaluator must not review own submitted evaluation');

    setSessionFor(empOtherDept);
    const outOfScopeReviewRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/review`, 'POST', {
        lockVersion: ev1.lockVersion,
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(outOfScopeReviewRes.status, 403, 'Out-of-scope actor must not review evaluation');

    setSessionFor(teamLeaderA);
    const staleLockRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/review`, 'POST', {
        lockVersion: ev1.lockVersion + 99,
        decision: 'reject',
        comments: 'Stale lock check',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(staleLockRes.status, 409, 'Stale lockVersion must fail with 409');

    const rejectRes = await reviewEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/review`, 'POST', {
        lockVersion: ev1.lockVersion,
        decision: 'reject',
        comments: 'Incomplete rationale',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(rejectRes.status, 200);
    const rejectedEv1 = await Evaluation.findById(ev1._id).lean();
    assert.equal(rejectedEv1.status, 'rejected');
    assert.equal(rejectedEv1.superseded, true);

    const evReplacement = await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: assign._id,
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'peer',
      evaluator: empA2._id,
      evaluatee: empA1._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'p1', criterion: 'P1', weight: 100, rawRating: 4, normalizedScore: 100, score: 100 }],
      overallScore: 100,
      status: 'approved',
    });

    // Approved v2 evaluation resists score mutation (COR-02)
    evReplacement.overallScore = 50;
    await assert.rejects(() => evReplacement.save(), /immutable/i);

    // EvaluationEvidence validates fields & blocks physical deletion
    const evidence = await EvaluationEvidence.create({
      cycle: cycle._id,
      evaluationAssignment: assign._id,
      evaluation: evReplacement._id,
      criterionKey: 'p1',
      uploadedBy: empA2._id,
      originalName: 'peer-note.pdf',
      storageProvider: 'local_private',
      storageKey: `evidence/${cycle._id}/test-uuid.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      sha256: 'abc123',
    });
    await assert.rejects(
      () => EvaluationEvidence.deleteOne({ _id: evidence._id }),
      /cannot be physically deleted/i
    );

    // Blind supervisor check & peer threshold suppression (< minPeersForAggregate = 3)
    const freshAssign = await EvaluationAssignment.findById(assign._id);
    freshAssign.overallStatus = 'finalized';
    freshAssign.finalScoreSummary = {
      componentScores: [
        {
          componentKey: 'peer',
          rawAverage: 100,
          normalizedScore: 100,
          weight: 50,
          weightedContribution: 50,
          count: 1, // < 3 threshold!
          status: 'scored',
          includedEvaluationIds: [evReplacement._id],
        },
      ],
      compositeScore: 100,
      performanceBand: null,
    };
    await freshAssign.save();

    setSessionFor(empA1);
    const viewAssignRes = await getAssignmentGet(
      new Request(`http://localhost/api/evaluation-assignments/${assign._id}`),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    assert.equal(viewAssignRes.status, 200);
    const viewAssign = await viewAssignRes.json();
    assert.equal(viewAssign.finalScoreSummary.componentScores[0].status, 'suppressed_below_threshold');
    assert.equal(viewAssign.finalScoreSummary.componentScores[0].normalizedScore, null);
    assert.equal(viewAssign.finalScoreSummary.componentScores[0].includedEvaluationIds.length, 0);

    setSessionFor(teamLeaderA);
    const blindViewRes = await getAssignmentGet(
      new Request(`http://localhost/api/evaluation-assignments/${assign._id}`),
      { params: Promise.resolve({ id: assign._id.toString() }) }
    );
    const blindView = await blindViewRes.json();
    assert.equal(blindView.blindSelfEvaluationMasked, true);
  });

  it('7. Verifies schema/MongoDB index normalization (schemaVersion: 1), parallel concurrency & DB duplicate protection, and admin self-goal SoD', async () => {
    // 1) Verify schema & actual MongoDB collection index direction (schemaVersion: 1) + v2 partial unique index preserved
    const schemaIdxEntries = Evaluation.schema.indexes();
    const hasNormalizedV2Lookup = schemaIdxEntries.some(
      ([keys]) =>
        keys.evaluationAssignment === 1 && keys.componentKey === 1 && keys.schemaVersion === 1
    );
    assert.equal(hasNormalizedV2Lookup, true);

    const dbIndexes = await Evaluation.collection.indexes();
    const dbV2Lookup = dbIndexes.find(
      (idx) =>
        idx.key?.evaluationAssignment === 1 &&
        idx.key?.componentKey === 1 &&
        idx.key?.schemaVersion === 1
    );
    assert.ok(dbV2Lookup);

    const dbV2Unique = dbIndexes.find(
      (idx) =>
        idx.unique === true &&
        idx.partialFilterExpression?.schemaVersion === 2 &&
        idx.partialFilterExpression?.isActive === true &&
        idx.partialFilterExpression?.superseded === false
    );
    assert.ok(dbV2Unique);

    // Prepare published template & active cycle
    setSessionFor(adminUser);
    const tpl = await (
      await createTemplatePost(
        makeJsonReq('http://localhost/api/evaluation-templates', 'POST', makeValidTemplateBody())
      )
    ).json();
    await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', {
        lockVersion: tpl.lockVersion,
      }),
      { params: Promise.resolve({ id: tpl._id.toString() }) }
    );

    const cycle = await (
      await createCyclePost(
        makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
          code: '2026-CONCUR',
          name: 'Concurrency Cycle',
          cycleType: 'semester',
          periodStart: '2026-01-01',
          periodEnd: '2026-06-30',
          eligibilityRules: { unitIds: [deptOther._id] },
        })
      )
    ).json();
    await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', {
        lockVersion: cycle.lockVersion,
      }),
      { params: Promise.resolve({ id: cycle._id.toString() }) }
    );

    // 2) Parallel Promise.all assignment enrollment for same cycle + evaluatee -> exactly 1 active record!
    const parallelAssignReqs = [1, 2, 3].map(() =>
      createAssignmentPost(
        makeJsonReq('http://localhost/api/evaluation-assignments', 'POST', {
          cycleId: cycle._id.toString(),
          evaluateeId: empA1._id.toString(),
          templateId: tpl._id.toString(),
        })
      )
    );
    const assignResponses = await Promise.all(parallelAssignReqs);
    const assignStatuses = assignResponses.map((r) => r.status).sort();
    assert.deepEqual(assignStatuses, [201, 409, 409]);
    const activeAssignCount = await EvaluationAssignment.countDocuments({
      cycle: cycle._id,
      evaluatee: empA1._id,
      isActive: true,
    });
    assert.equal(activeAssignCount, 1);

    // Direct parallel Model.create proves MongoDB partial unique index itself enforces uniqueness (E11000)
    const directAssignResults = await Promise.allSettled([
      EvaluationAssignment.create({
        cycle: cycle._id,
        evaluatee: empA2._id,
        template: tpl._id,
        templateVersion: tpl.version,
        orgSnapshot: { department: deptCSE._id },
        templateSnapshot: { ratingScale: tpl.ratingScale, components: tpl.components },
      }),
      EvaluationAssignment.create({
        cycle: cycle._id,
        evaluatee: empA2._id,
        template: tpl._id,
        templateVersion: tpl.version,
        orgSnapshot: { department: deptCSE._id },
        templateSnapshot: { ratingScale: tpl.ratingScale, components: tpl.components },
      }),
    ]);
    assert.equal(directAssignResults.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(directAssignResults.filter((r) => r.status === 'rejected').length, 1);

    // 3) Admin cannot self-approve their own custom goals (strict SoD)
    const adminAssign = await (
      await createAssignmentPost(
        makeJsonReq('http://localhost/api/evaluation-assignments', 'POST', {
          cycleId: cycle._id.toString(),
          evaluateeId: adminUser._id.toString(),
          templateId: tpl._id.toString(),
        })
      )
    ).json();
    const adminSelfGoalRes = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${adminAssign._id}/goals`, 'PUT', {
        lockVersion: adminAssign.lockVersion,
        componentKey: 'supervisor',
        action: 'approve',
        goals: [{ goalId: 'g_adm', title: 'Own Goal', weight: 30 }],
      }),
      { params: Promise.resolve({ id: adminAssign._id.toString() }) }
    );
    assert.equal(adminSelfGoalRes.status, 403);

    // Concurrent lockVersion PATCH conflict on goals (with empA1 assignment)
    const empAssign = await EvaluationAssignment.findOne({ cycle: cycle._id, evaluatee: empA1._id });
    setSessionFor(deanUser);
    const [gRes1, gRes2] = await Promise.all([
      putGoals(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/goals`, 'PUT', {
          lockVersion: empAssign.lockVersion,
          componentKey: 'supervisor',
          action: 'approve',
          goals: [{ goalId: 'g1', title: 'Concurrent Goal 1', weight: 30 }],
        }),
        { params: Promise.resolve({ id: empAssign._id.toString() }) }
      ),
      putGoals(
        makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/goals`, 'PUT', {
          lockVersion: empAssign.lockVersion,
          componentKey: 'supervisor',
          action: 'approve',
          goals: [{ goalId: 'g2', title: 'Concurrent Goal 2', weight: 30 }],
        }),
        { params: Promise.resolve({ id: empAssign._id.toString() }) }
      ),
    ]);
    assert.deepEqual([gRes1.status, gRes2.status].sort(), [200, 409]);
    const winnerGoalTitle = gRes1.status === 200 ? 'Concurrent Goal 1' : 'Concurrent Goal 2';
    const persistedAssignAfterGoalRace = await EvaluationAssignment.findById(empAssign._id).lean();
    assert.equal(persistedAssignAfterGoalRace.lockVersion, empAssign.lockVersion + 1);
    assert.equal(persistedAssignAfterGoalRace.customGoals.length, 1);
    assert.equal(persistedAssignAfterGoalRace.customGoals[0].title, winnerGoalTitle);

    // Concurrent lockVersion PATCH conflict on template edits (both scalar and structural fields)
    setSessionFor(adminUser);
    const tplDraft = await (
      await createTemplatePost(
        makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
          ...makeValidTemplateBody({ templateKey: 'CONCUR-TPL', name: 'Initial Name' }),
        })
      )
    ).json();
    const [tPatch1, tPatch2] = await Promise.all([
      patchTemplatePatch(
        makeJsonReq(`http://localhost/api/evaluation-templates/${tplDraft._id}`, 'PATCH', {
          lockVersion: tplDraft.lockVersion,
          name: 'Concurrent Rename 1',
        }),
        { params: Promise.resolve({ id: tplDraft._id.toString() }) }
      ),
      patchTemplatePatch(
        makeJsonReq(`http://localhost/api/evaluation-templates/${tplDraft._id}`, 'PATCH', {
          lockVersion: tplDraft.lockVersion,
          name: 'Concurrent Rename 2',
        }),
        { params: Promise.resolve({ id: tplDraft._id.toString() }) }
      ),
    ]);
    assert.deepEqual([tPatch1.status, tPatch2.status].sort(), [200, 409]);
    const winnerTplName = tPatch1.status === 200 ? 'Concurrent Rename 1' : 'Concurrent Rename 2';
    const persistedTpl = await EvaluationTemplate.findById(tplDraft._id).lean();
    assert.equal(persistedTpl.name, winnerTplName);
    assert.equal(persistedTpl.lockVersion, tplDraft.lockVersion + 1);

    // Concurrent EvaluationCycle PATCH conflict with stale lockVersion
    const draftCycle = await (
      await createCyclePost(
        makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
          code: '2026-CYC-CONCUR',
          name: 'Cycle Initial Name',
          cycleType: 'semester',
          periodStart: '2026-07-01',
          periodEnd: '2026-12-31',
        })
      )
    ).json();
    const [cPatch1, cPatch2] = await Promise.all([
      patchCyclePatch(
        makeJsonReq(`http://localhost/api/evaluation-cycles/${draftCycle._id}`, 'PATCH', {
          lockVersion: draftCycle.lockVersion,
          name: 'Cycle Winner 1',
        }),
        { params: Promise.resolve({ id: draftCycle._id.toString() }) }
      ),
      patchCyclePatch(
        makeJsonReq(`http://localhost/api/evaluation-cycles/${draftCycle._id}`, 'PATCH', {
          lockVersion: draftCycle.lockVersion,
          name: 'Cycle Winner 2',
        }),
        { params: Promise.resolve({ id: draftCycle._id.toString() }) }
      ),
    ]);
    assert.deepEqual([cPatch1.status, cPatch2.status].sort(), [200, 409]);
    const winnerCycleName = cPatch1.status === 200 ? 'Cycle Winner 1' : 'Cycle Winner 2';
    const persistedCycle = await EvaluationCycle.findById(draftCycle._id).lean();
    assert.equal(persistedCycle.name, winnerCycleName);
    assert.equal(persistedCycle.lockVersion, draftCycle.lockVersion + 1);

    // 4) Simultaneous save-draft requests for same unique (assignment, componentKey, evaluator) -> single DB doc!
    setSessionFor(empA1);
    const draftResponses = await Promise.all([
      saveDraftPost(
        makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
          assignmentId: empAssign._id.toString(),
          componentKey: 'self',
          criteriaResponses: [{ criterionKey: 'c_self', rawRating: 3 }],
        })
      ),
      saveDraftPost(
        makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
          assignmentId: empAssign._id.toString(),
          componentKey: 'self',
          criteriaResponses: [{ criterionKey: 'c_self', rawRating: 4 }],
        })
      ),
    ]);
    assert.ok(draftResponses.every((r) => [200, 409].includes(r.status)));
    const draftDbCount = await Evaluation.countDocuments({
      schemaVersion: 2,
      evaluationAssignment: empAssign._id,
      evaluator: empA1._id,
      componentKey: 'self',
      isActive: true,
      superseded: false,
    });
    assert.equal(draftDbCount, 1);

    // Concurrent & stale updates on an existing v2 draft (Evaluation optimistic concurrency / lockVersion)
    const existingDraft = await Evaluation.findOne({
      schemaVersion: 2,
      evaluationAssignment: empAssign._id,
      evaluator: empA1._id,
      componentKey: 'self',
      isActive: true,
      superseded: false,
    });
    const staleLockVersion = existingDraft.lockVersion;
    const [dUpd1, dUpd2] = await Promise.all([
      saveDraftPost(
        makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
          assignmentId: empAssign._id.toString(),
          componentKey: 'self',
          lockVersion: staleLockVersion,
          criteriaResponses: [{ criterionKey: 'c_self', rawRating: 2 }],
        })
      ),
      saveDraftPost(
        makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
          assignmentId: empAssign._id.toString(),
          componentKey: 'self',
          lockVersion: staleLockVersion,
          criteriaResponses: [{ criterionKey: 'c_self', rawRating: 4 }],
        })
      ),
    ]);
    assert.deepEqual([dUpd1.status, dUpd2.status].sort(), [200, 409]);
    const winnerDraftScore = dUpd1.status === 200 ? 50 : 100;
    const staleDraftRetry = await saveDraftPost(
      makeJsonReq('http://localhost/api/evaluations/save-draft', 'POST', {
        assignmentId: empAssign._id.toString(),
        componentKey: 'self',
        lockVersion: staleLockVersion,
        criteriaResponses: [{ criterionKey: 'c_self', rawRating: 1 }],
      })
    );
    assert.equal(staleDraftRetry.status, 409);
    const persistedDraftAfterRace = await Evaluation.findById(existingDraft._id).lean();
    assert.equal(persistedDraftAfterRace.overallScore, winnerDraftScore);
    assert.equal(persistedDraftAfterRace.lockVersion, staleLockVersion + 1);

    // Direct two-reader Mongoose VersionError proof (optimisticConcurrency: true + handleApiError -> 409)
    const evalReaderA = await Evaluation.findById(existingDraft._id);
    const evalReaderB = await Evaluation.findById(existingDraft._id);
    evalReaderA.strengths = ['Winner Strength'];
    await evalReaderA.save();
    evalReaderB.strengths = ['Stale Strength'];
    let capturedVersionErr = null;
    try {
      await evalReaderB.save();
    } catch (err) {
      capturedVersionErr = err;
    }
    assert.equal(capturedVersionErr?.name, 'VersionError');
    assert.equal(handleApiError(capturedVersionErr).status, 409);
    const afterVersionRace = await Evaluation.findById(existingDraft._id).lean();
    assert.deepEqual(afterVersionRace.strengths, ['Winner Strength']);

    // Direct parallel Evaluation.create proves the MongoDB v2 partial unique index itself enforces uniqueness (E11000)
    const directEvalResults = await Promise.allSettled([
      Evaluation.create({
        schemaVersion: 2,
        cycle: cycle._id,
        evaluationAssignment: empAssign._id,
        template: tpl._id,
        templateVersion: tpl.version,
        componentKey: 'supervisor',
        evaluator: teamLeaderA._id,
        evaluatee: empA1._id,
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
        criteria: [{ criterionKey: 'c_sup', criterion: 'Core', weight: 70, rawRating: 4, normalizedScore: 100, score: 100 }],
        overallScore: 100,
        status: 'submitted',
      }),
      Evaluation.create({
        schemaVersion: 2,
        cycle: cycle._id,
        evaluationAssignment: empAssign._id,
        template: tpl._id,
        templateVersion: tpl.version,
        componentKey: 'supervisor',
        evaluator: teamLeaderA._id,
        evaluatee: empA1._id,
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
        criteria: [{ criterionKey: 'c_sup', criterion: 'Core', weight: 70, rawRating: 3, normalizedScore: 75, score: 75 }],
        overallScore: 75,
        status: 'submitted',
      }),
    ]);
    assert.equal(directEvalResults.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(directEvalResults.filter((r) => r.status === 'rejected').length, 1);
    assert.match(
      String(directEvalResults.find((r) => r.status === 'rejected')?.reason?.message || ''),
      /E11000|duplicate/i
    );

    // 5) GET /api/evaluations hides empA1's private draft from non-authors (teamLeaderA and admin)
    setSessionFor(adminUser);
    const adminEvalList = await (
      await listEvalsGet(new Request(`http://localhost/api/evaluations?assignmentId=${empAssign._id}`))
    ).json();
    assert.equal(adminEvalList.some((e) => e.status === 'draft'), false);
    assert.equal(adminEvalList.length, 1);
    assert.equal(adminEvalList[0].status, 'submitted');

    setSessionFor(teamLeaderA);
    const leaderEvalList = await (
      await listEvalsGet(new Request(`http://localhost/api/evaluations?assignmentId=${empAssign._id}`))
    ).json();
    assert.equal(leaderEvalList.some((e) => e.status === 'draft'), false);
  });

  it('8. Hardens legacy /self-evaluation/submit & /peer-evaluation/submit (AUD-03) and restricts /api/employee/evaluation-results to approved legacy records', async () => {
    // Authoritative Task in DB for self evaluation
    const selfTask = await Task.create({
      title: 'Deliver Research Report',
      description: 'Submit quarterly report',
      assignedTo: empA1._id,
      assignedBy: teamLeaderA._id,
      team: teamAlpha._id,
      department: deptCSE._id,
      category: 'self_evaluation',
      maxScore: 100,
    });

    setSessionFor(empA1);

    // 1) Self evaluation with 1-4 Likert rank=4 MUST normalize to 100%, NOT 4%
    const rankSelfRes = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        userId: empA1._id.toString(),
        year: 2026,
        tasks: [{ id: selfTask._id.toString(), name: selfTask.title, weight: 100, rank: 4 }],
      })
    );
    assert.equal(rankSelfRes.status, 201);
    const rankSelfBody = await rankSelfRes.json();
    assert.equal(rankSelfBody.overallScore, 100);
    const savedSelf = await Evaluation.findById(rankSelfBody.evaluationId);
    assert.equal(savedSelf.schemaVersion, 1);
    assert.equal(savedSelf.criteria[0].rawRating, 4);
    assert.equal(savedSelf.criteria[0].score, 100);

    // 2) Ad-hoc table form { no, task, score }: `no` serial numbers (1, 99) MUST NOT become weights!
    const tableSelfRes = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        tasks: [
          { no: 1, task: 'Item 1', score: 80 },
          { no: 99, task: 'Item 2', score: 100 },
        ],
      })
    );
    assert.equal(tableSelfRes.status, 201);
    const tableSelfBody = await tableSelfRes.json();
    assert.equal(tableSelfBody.overallScore, 90);
    const savedTableSelf = await Evaluation.findById(tableSelfBody.evaluationId);
    assert.equal(savedTableSelf.criteria[0].weight, 50);
    assert.equal(savedTableSelf.criteria[1].weight, 50);

    // 3) Malformed inputs, tampered weights, client overallScore overrides MUST reject (422)
    const badRankRes = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        tasks: [{ id: selfTask._id.toString(), name: selfTask.title, weight: 100, rank: 5 }],
      })
    );
    assert.equal(badRankRes.status, 422);

    const tamperedWeightRes = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        tasks: [{ id: selfTask._id.toString(), name: selfTask.title, weight: 5, rank: 4 }],
      })
    );
    assert.equal(tamperedWeightRes.status, 422);

    const clientScoreTamper = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        overallScore: 99,
        tasks: [{ no: 1, task: 'X', score: 50 }],
      })
    );
    assert.equal(clientScoreTamper.status, 422);

    // 4) Peer submit with authoritative peer_evaluation Task criterion + 1-4 normalization
    const peerTask = await Task.create({
      title: 'Peer Review Criteria',
      description: 'Teamwork',
      assignedTo: empA2._id,
      assignedBy: teamLeaderA._id,
      team: teamAlpha._id,
      department: deptCSE._id,
      category: 'peer_evaluation',
      evaluationCriteria: [
        { criterion: 'Communication', weight: 60 },
        { criterion: 'Reliability', weight: 40 },
      ],
    });

    const peerRankRes = await peerSubmitPost(
      makeJsonReq('http://localhost/api/peer-evaluation/submit', 'POST', {
        evaluateeId: empA2._id.toString(),
        year: 2026,
        tasks: [
          { id: `${peerTask._id}-0`, name: 'Communication', weight: 60, rank: 4 },
          { id: `${peerTask._id}-1`, name: 'Reliability', weight: 40, rank: 2 },
        ],
      })
    );
    assert.equal(peerRankRes.status, 201);
    const peerBody = await peerRankRes.json();
    assert.equal(peerBody.overallScore, 80); // 100*0.6 + 50*0.4 = 80
    const persistedPeer = await Evaluation.findById(peerBody.evaluationId).lean();
    assert.equal(persistedPeer.schemaVersion, 1);
    assert.equal(String(persistedPeer.evaluator), empA1._id.toString());
    assert.equal(String(persistedPeer.evaluatee), empA2._id.toString());
    assert.equal(persistedPeer.status, 'submitted');
    assert.equal(persistedPeer.criteria[0].weight, 60);
    assert.equal(persistedPeer.criteria[0].rawRating, 4);
    assert.equal(persistedPeer.criteria[0].score, 100);
    assert.equal(persistedPeer.criteria[1].weight, 40);
    assert.equal(persistedPeer.criteria[1].rawRating, 2);
    assert.equal(persistedPeer.criteria[1].score, 50);

    // Tampered criterion weight, empty criterion name, non-step rank, evaluator spoof, mixed score+rank reject cleanly
    const malformedCriterion = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        tasks: [{ task: '   ', score: 80 }],
      })
    );
    assert.equal(malformedCriterion.status, 422);

    const fractionalRank = await selfSubmitPost(
      makeJsonReq('http://localhost/api/self-evaluation/submit', 'POST', {
        year: 2026,
        tasks: [{ name: 'Bad Step', weight: 100, rank: 2.5 }],
      })
    );
    assert.equal(fractionalRank.status, 422);

    const spoofedPeerEvaluator = await peerSubmitPost(
      makeJsonReq('http://localhost/api/peer-evaluation/submit', 'POST', {
        evaluator: teamLeaderA._id.toString(),
        evaluateeId: empA2._id.toString(),
        year: 2026,
        tasks: [{ no: 1, task: 'Spoof', score: 90 }],
      })
    );
    assert.equal(spoofedPeerEvaluator.status, 403);

    // Tampered criterion weight against peerTask rejects (422) & malformed score rejects (422)
    const peerTamperedWeight = await peerSubmitPost(
      makeJsonReq('http://localhost/api/peer-evaluation/submit', 'POST', {
        evaluateeId: empA2._id.toString(),
        year: 2026,
        tasks: [{ id: `${peerTask._id}-0`, name: 'Communication', weight: 99, rank: 4 }],
      })
    );
    assert.equal(peerTamperedWeight.status, 422);

    const peerOutOfRangeScore = await peerSubmitPost(
      makeJsonReq('http://localhost/api/peer-evaluation/submit', 'POST', {
        evaluateeId: empA2._id.toString(),
        year: 2026,
        tasks: [{ no: 1, task: 'Bad Score', score: 140 }],
      })
    );
    assert.equal(peerOutOfRangeScore.status, 422);

    // Verify AuditLog written for legacy submit
    const submitAuditCount = await AuditLog.countDocuments({
      action: 'EVALUATION_SUBMITTED',
      targetEntity: 'Evaluation',
    });
    assert.ok(submitAuditCount >= 3);

    // 5) /api/employee/evaluation-results does NOT leak unreleased 'submitted' peer score to empA2!
    setSessionFor(empA2);
    const unreleasedRes = await (await empResultsGet()).json();
    assert.equal(unreleasedRes.evaluation, null);

    // Once approved, approved legacy result becomes visible cleanly
    await Evaluation.findByIdAndUpdate(peerBody.evaluationId, { status: 'approved' });
    const approvedRes = await (await empResultsGet()).json();
    assert.ok(approvedRes.evaluation);
    assert.equal(approvedRes.evaluation.peerMark, 80);
  });
});
