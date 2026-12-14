import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27032;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04c_ui_contracts`;

let mongodProc = null;
let tempDbDir = null;

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import(
  '@/models/EvaluationAssignment'
);
const OVERALL_ASSIGNMENT_STATUSES =
  EvaluationAssignment.schema.path('overallStatus').enumValues;
const { default: Evaluation } = await import('@/models/Evaluation');

const { GET: listTemplatesGet, POST: createTemplatePost } = await import(
  '@/app/api/evaluation-templates/route'
);
const { POST: publishTemplatePost } = await import(
  '@/app/api/evaluation-templates/[id]/publish/route'
);
const { POST: createCyclePost } = await import('@/app/api/evaluation-cycles/route');
const { GET: getCycleGet } = await import('@/app/api/evaluation-cycles/[id]/route');
const { POST: launchCyclePost } = await import('@/app/api/evaluation-cycles/[id]/launch/route');
const { GET: listAssignmentsGet } = await import('@/app/api/evaluation-assignments/route');
const { GET: getAssignmentGet } = await import('@/app/api/evaluation-assignments/[id]/route');
const { PUT: putGoals } = await import('@/app/api/evaluation-assignments/[id]/goals/route');
const { GET: legacyEvalsGet } = await import('@/app/api/evaluations/legacy/route');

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

describe('Phase 04C Evaluation Workspace UI Contracts & Regression Suite', () => {
  let adminUser;
  let deanUser;
  let leaderUser;
  let empUser;
  let outsiderEmp;
  let deptCollege;
  let deptChild;
  let deptOutside;
  let teamCore;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-phase04c-contracts-'));
    mongodProc = spawn(MONGOD_PATH, ['--dbpath', tempDbDir, '--port', String(TEST_PORT), '--bind_ip', '127.0.0.1'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForPort(mongodProc);
    await connectDB();
    await mongoose.connection.dropDatabase();
    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      EmploymentAssignment.syncIndexes(),
      EvaluationTemplate.syncIndexes(),
      EvaluationCycle.syncIndexes(),
      EvaluationAssignment.syncIndexes(),
    ]);
  });

  after(async () => {
    setSessionFor(null);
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
    setSessionFor(null);
    const colls = await mongoose.connection.db.collections();
    await Promise.all(colls.map((c) => c.deleteMany({})));

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'User',
      email: 'admin@p4c.test',
      password: 'Password123!',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'P4C-ADM-1',
    });

    deptCollege = await Department.create({ name: 'College of Computing', code: 'COC', unitType: 'college', status: 'active' });
    deptChild = await Department.create({
      name: 'Department of Software Engineering',
      code: 'DSE',
      unitType: 'department',
      parentDepartment: deptCollege._id,
      ancestors: [deptCollege._id],
      status: 'active',
    });
    deptOutside = await Department.create({ name: 'School of Humanities', code: 'SOH', unitType: 'college', status: 'active' });

    deanUser = await User.create({
      firstName: 'Tadesse',
      lastName: 'Dean',
      email: 'dean@p4c.test',
      password: 'Password123!',
      role: 'employee',
      employeeCategory: 'academic',
      employmentType: 'full_time',
      employmentStatus: 'active',
      department: deptCollege._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'P4C-DEAN-1',
    });

    deptCollege.manager = deanUser._id;
    await deptCollege.save();

    leaderUser = await User.create({
      firstName: 'Lensa',
      lastName: 'Lead',
      email: 'leader@p4c.test',
      password: 'Password123!',
      role: 'team-leader',
      employeeCategory: 'academic',
      employmentType: 'full_time',
      employmentStatus: 'active',
      department: deptChild._id,
      supervisor: deanUser._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'P4C-TL-1',
    });

    empUser = await User.create({
      firstName: 'Dawit',
      lastName: 'Academic',
      email: 'emp@p4c.test',
      password: 'Password123!',
      role: 'employee',
      employeeCategory: 'academic',
      employmentType: 'full_time',
      employmentStatus: 'active',
      department: deptChild._id,
      supervisor: leaderUser._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'P4C-EMP-1',
    });

    outsiderEmp = await User.create({
      firstName: 'Hanna',
      lastName: 'Outsider',
      email: 'outsider@p4c.test',
      password: 'Password123!',
      role: 'employee',
      employeeCategory: 'academic',
      employmentType: 'full_time',
      employmentStatus: 'active',
      department: deptOutside._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'P4C-OUT-1',
    });

    teamCore = await Team.create({
      name: 'Systems Engineering',
      code: 'SYS-1',
      department: deptChild._id,
      leader: leaderUser._id,
      members: [empUser._id],
    });
    await User.updateMany({ _id: { $in: [leaderUser._id, empUser._id] } }, { $set: { team: teamCore._id } });

    await EmploymentAssignment.insertMany([
      {
        employee: deanUser._id,
        department: deptCollege._id,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        changeType: 'initial',
        effectiveDate: new Date('2025-01-01'),
        isCurrent: true,
        changedBy: adminUser._id,
      },
      {
        employee: leaderUser._id,
        department: deptChild._id,
        team: teamCore._id,
        supervisor: deanUser._id,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        changeType: 'initial',
        effectiveDate: new Date('2025-01-01'),
        isCurrent: true,
        changedBy: adminUser._id,
      },
      {
        employee: empUser._id,
        department: deptChild._id,
        team: teamCore._id,
        supervisor: leaderUser._id,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        changeType: 'initial',
        effectiveDate: new Date('2025-01-01'),
        isCurrent: true,
        changedBy: adminUser._id,
      },
      {
        employee: outsiderEmp._id,
        department: deptOutside._id,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        changeType: 'initial',
        effectiveDate: new Date('2025-01-01'),
        isCurrent: true,
        changedBy: adminUser._id,
      },
    ]);
  });

  it('1. Admin assignments filter accepts every model overallStatus enum value cleanly', async () => {
    setSessionFor(adminUser);
    for (const status of OVERALL_ASSIGNMENT_STATUSES) {
      const res = await listAssignmentsGet(
        new Request(`http://localhost/api/evaluation-assignments?overallStatus=${status}&limit=10`)
      );
      assert.equal(res.status, 200, `overallStatus=${status} must return 200`);
    }
    const invalidRes = await listAssignmentsGet(
      new Request('http://localhost/api/evaluation-assignments?overallStatus=not_a_real_status')
    );
    assert.equal(invalidRes.status, 400);
  });

  it('2. Delegated employee-role Department.manager passes UI unit probe & sees subordinate dept only', async () => {
    setSessionFor(adminUser);
    const tplRes = await createTemplatePost(
      makeJsonReq('http://localhost/api/evaluation-templates', 'POST', {
        templateKey: 'P4C-UI-V1',
        name: 'UI Contract Template',
        applicableCategories: ['academic'],
        ratingScale: { scaleType: 'discrete_likert', min: 1, max: 4, step: 1, anchors: [{ value: 1, label: '1' }, { value: 4, label: '4' }], normalizationMode: 'proportional_max', roundingPrecision: 2 },
        components: [
          {
            componentKey: 'self',
            evaluationType: 'self',
            label: 'Self',
            weight: 30,
            required: true,
            enabled: true,
            allowCustomGoals: true,
            maxCustomGoalWeight: 20,
            sections: [{ sectionKey: 's1', title: 'S1', criteria: [{ criterionKey: 'c1', title: 'C1', weight: 80 }] }],
          },
          {
            componentKey: 'supervisor',
            evaluationType: 'supervisor',
            label: 'Supervisor',
            weight: 70,
            required: true,
            enabled: true,
            sections: [{ sectionKey: 's2', title: 'S2', criteria: [{ criterionKey: 'c2', title: 'C2', weight: 100 }] }],
          },
        ],
        performanceBands: [],
        approvalChainTemplate: [],
      })
    );
    const tpl = await tplRes.json();
    assert.equal(tplRes.status, 201);

    const pubRes = await publishTemplatePost(
      makeJsonReq(`http://localhost/api/evaluation-templates/${tpl._id}/publish`, 'POST', { lockVersion: tpl.lockVersion }),
      { params: Promise.resolve({ id: tpl._id }) }
    );
    assert.equal(pubRes.status, 200);

    const cycRes = await createCyclePost(
      makeJsonReq('http://localhost/api/evaluation-cycles', 'POST', {
        code: 'P4C-CYC-1',
        name: 'Phase 04C UI Contract Cycle',
        cycleType: 'semester',
        periodStart: '2026-01-01',
        periodEnd: '2026-06-30',
        eligibilityRules: { categories: ['academic'] },
        templateBindings: [{ templateId: tpl._id, templateVersion: 1, employeeCategory: 'academic' }],
        visibilityPolicy: { peerAnonymity: 'anonymous', blindSupervisorUntilSelfSubmitted: true, releaseDetailsToEvaluateeOn: 'finalized' },
      })
    );
    const cycle = await cycRes.json();
    assert.equal(cycRes.status, 201);

    // Dry run returns eligible cohort count without mutating DB
    const dryRes = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', { dryRun: true, lockVersion: cycle.lockVersion }),
      { params: Promise.resolve({ id: cycle._id }) }
    );
    const dryData = await dryRes.json();
    assert.equal(dryRes.status, 200);
    assert.equal(dryData.eligibleCount, 4);

    // Launch creates frozen assignments
    const launchRes = await launchCyclePost(
      makeJsonReq(`http://localhost/api/evaluation-cycles/${cycle._id}/launch`, 'POST', { dryRun: false, lockVersion: cycle.lockVersion }),
      { params: Promise.resolve({ id: cycle._id }) }
    );
    assert.equal(launchRes.status, 200);

    const cycDetail = await (await getCycleGet(new Request(`http://localhost/api/evaluation-cycles/${cycle._id}`), { params: Promise.resolve({ id: cycle._id }) })).json();
    assert.equal(cycDetail.completionSummary.pending, 4);

    // Non-manager regular employee gets 403 on templates probe
    setSessionFor(empUser);
    const empProbe = await listTemplatesGet(new Request('http://localhost/api/evaluation-templates?limit=1'));
    assert.equal(empProbe.status, 403);

    // Delegated employee-role Dean passes probe (published only) & sees subordinate DSE/COC only, never outsider SOH
    setSessionFor(deanUser);
    const deanProbe = await listTemplatesGet(new Request('http://localhost/api/evaluation-templates?limit=1'));
    assert.equal(deanProbe.status, 200);
    const deanManaged = await (await listAssignmentsGet(new Request('http://localhost/api/evaluation-assignments?scope=managed&limit=50'))).json();
    const managedEmails = deanManaged.items.map((a) => a.evaluatee?.email);
    assert.ok(managedEmails.includes('emp@p4c.test'));
    assert.ok(!managedEmails.includes('outsider@p4c.test'));

    // Goal drafting + SoD + delegated approval workflow
    const empAssign = deanManaged.items.find((a) => a.evaluatee?.email === 'emp@p4c.test');
    setSessionFor(empUser);
    const draftGoalRes = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/goals`, 'PUT', {
        lockVersion: empAssign.lockVersion,
        componentKey: 'self',
        action: 'save_draft',
        goals: [{ goalId: 'g1', title: 'Publish Curriculum Guide', weight: 20 }],
      }),
      { params: Promise.resolve({ id: empAssign._id }) }
    );
    const draftGoal = await draftGoalRes.json();
    assert.equal(draftGoalRes.status, 200);

    const selfAppRes = await putGoals(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${empAssign._id}/goals`, 'PUT', {
        lockVersion: draftGoal.lockVersion,
        componentKey: 'self',
        action: 'approve',
        goals: draftGoal.customGoals,
      }),
      { params: Promise.resolve({ id: empAssign._id }) }
    );
    assert.equal(selfAppRes.status, 403);

    setSessionFor(deanUser);
    const deanDossier = await (await getAssignmentGet(new Request(`http://localhost/api/evaluation-assignments/${empAssign._id}`), { params: Promise.resolve({ id: empAssign._id }) })).json();
    assert.equal(deanDossier.blindSelfEvaluationMasked, true);
  });

  it('3. Legacy Archive read-only route & Phase 04C UI repository hygiene checks hold', async () => {
    await Evaluation.create({
      evaluatee: empUser._id,
      evaluator: empUser._id,
      evaluationType: 'self',
      evaluationPeriod: { startDate: new Date('2025-01-01'), endDate: new Date('2025-06-30') },
      criteria: [{ criterion: 'Historical Self Metric', weight: 100, score: 88 }],
      overallScore: 88,
      status: 'approved',
    });

    setSessionFor(empUser);
    const ownLeg = await legacyEvalsGet(new Request('http://localhost/api/evaluations/legacy?limit=10'));
    assert.equal(ownLeg.status, 200);
    const legBody = await ownLeg.json();
    assert.equal((legBody.items || legBody.evaluations || []).length, 1);

    setSessionFor(outsiderEmp);
    const idorLeg = await legacyEvalsGet(
      new Request(`http://localhost/api/evaluations/legacy?employeeId=${empUser._id}&limit=10`)
    );
    assert.equal(idorLeg.status, 200);
    const idorBody = await idorLeg.json();
    assert.equal((idorBody.items || idorBody.evaluations || []).length, 0);

    // Static hygiene verification on Phase 04C deliverables
    assert.equal(fs.existsSync(path.join(process.cwd(), 'components/forms/ SelfEvaluationForm.jsx')), false);
    assert.equal(fs.existsSync(path.join(process.cwd(), 'components/forms/SelfEvaluationForm.jsx')), true);

    const tlOverview = fs.readFileSync(path.join(process.cwd(), 'app/team-leader/overview/page.jsx'), 'utf8');
    assert.equal(tlOverview.includes('/employee/evaluations'), false);
    assert.equal(tlOverview.includes('/evaluations/manage'), true);
  });
});
