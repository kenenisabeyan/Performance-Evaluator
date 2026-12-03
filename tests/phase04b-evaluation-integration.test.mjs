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
const { GET: listAssignmentsGet } = await import('@/app/api/evaluation-assignments/route');
const { GET: getAssignmentGet } = await import('@/app/api/evaluation-assignments/[id]/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { POST: saveDraftPost } = await import('@/app/api/evaluations/save-draft/route');
const { GET: listEvalsGet } = await import('@/app/api/evaluations/route');
const { GET: legacyEvalsGet } = await import('@/app/api/evaluations/legacy/route');
const { POST: approveEvalPost } = await import('@/app/api/evaluations/[id]/approve/route');
const { POST: generatePdfPost } = await import('@/app/api/reports/generate-pdf/route');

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

    // Legacy read endpoint sees both records, redacts peer evaluator identity for evaluatee
    setSessionFor(empA1);
    const legacyRes = await legacyEvalsGet(new Request('http://localhost/api/evaluations/legacy'));
    assert.equal(legacyRes.status, 200);
    const legacyBody = await legacyRes.json();
    assert.equal(legacyBody.items.length, 1); // submitted v1 doc hidden from evaluatee; approved shown
    assert.equal(legacyBody.items[0].evaluator, null); // peer evaluator identity redacted!
    assert.ok(legacyBody.legacyWarning);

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

  it('5. Hardened legacy endpoints block self-approval, redact peer identities & drafts, return 501 for binary PDF, and write AuditLogs', async () => {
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

    // EmpA1 requesting /api/reports/generate-pdf receives ONLY approved (not draft) and peer evaluator REDACTED
    setSessionFor(empA1);
    const pdf501Res = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: empA1._id.toString(),
        format: 'pdf',
      })
    );
    assert.equal(pdf501Res.status, 501);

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

    // Reject & supersede ev1 -> replacement succeeds cleanly (COR-10)
    setSessionFor(teamLeaderA);
    const rejectRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${ev1._id}/approve`, 'POST', {
        status: 'rejected',
        reviewComments: 'Incomplete rationale',
      }),
      { params: Promise.resolve({ id: ev1._id.toString() }) }
    );
    assert.equal(rejectRes.status, 200);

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
    assign.overallStatus = 'finalized';
    assign.finalScoreSummary = {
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
    await assign.save();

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
});
