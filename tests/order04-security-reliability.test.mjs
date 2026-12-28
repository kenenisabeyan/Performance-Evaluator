import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';

let mongodProc = null;
let tempDbDir = null;
let tempEvidenceDir = null;

async function getFreePort(start = 27045) {
  for (let p = start; p < start + 60; p++) {
    const ok = await new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.once('listening', () => s.close(() => resolve(true)));
      s.listen(p, '127.0.0.1');
    });
    if (ok) return p;
  }
  throw new Error('No free ephemeral port available');
}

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
    ? {
        user: {
          id: user._id.toString(),
          role: user.role,
          email: user.email,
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

const port = await getFreePort(27045);
process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/astu_order04_security_test`;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: PasswordResetToken } = await import('@/models/PasswordResetToken');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: EvaluationTemplate } = await import('@/models/EvaluationTemplate');
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { default: EvaluationEvidence } = await import('@/models/EvaluationEvidence');
const { resetRateLimits } = await import('@/lib/rateLimit');
const { deployDeclaredIndexesAdditively } = await import('@/lib/db/indexDeployment');
const { verifyRestoreIntegrity } = await import('@/lib/db/restoreVerification');
const { probeS3BucketConnectivity } = await import('@/lib/config/liveDependencyProbes');

const { POST: approveEvalPost } = await import('@/app/api/evaluations/[id]/approve/route');
const { POST: evaluationsPost } = await import('@/app/api/evaluations/route');
const { POST: submitEvalPost } = await import('@/app/api/evaluations/submit/route');
const { POST: overridePost } = await import('@/app/api/evaluation-assignments/[id]/override/route');
const { POST: generatePdfPost } = await import('@/app/api/reports/generate-pdf/route');
const { POST: changePasswordPost } = await import('@/app/api/auth/change-password/route');
const { POST: forgotPasswordPost } = await import('@/app/api/auth/forgot-password/route');
const { POST: resetPasswordPost } = await import('@/app/api/auth/reset-password/route');
const { POST: uploadEvidencePost } = await import('@/app/api/evaluation-evidence/route');
const { GET: downloadEvidenceGet } = await import('@/app/api/evaluation-evidence/[id]/route');
const { POST: tasksPost } = await import('@/app/api/tasks/route');

describe('Order 04: Adversarial Security & Reliability Remediation Regression Suite', () => {
  let adminUser;
  let leaderA;
  let empA1;
  let empA2;
  let leaderB;
  let deptA;
  let teamA;
  let teamB;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-order04-db-'));
    tempEvidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-order04-ev-'));
    process.env.EVIDENCE_LOCAL_DIR = tempEvidenceDir;

    mongodProc = spawn(
      MONGOD_PATH,
      ['--dbpath', tempDbDir, '--port', String(port), '--bind_ip', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await waitForPort(mongodProc);
    global.mongoose = { conn: null, promise: null };
    await connectDB();
  });

  after(async () => {
    setSessionFor(null);
    resetRateLimits();
    delete process.env.EVIDENCE_LOCAL_DIR;
    await mongoose.disconnect().catch(() => {});
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    if (tempEvidenceDir && fs.existsSync(tempEvidenceDir)) {
      fs.rmSync(tempEvidenceDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  beforeEach(async () => {
    setSessionFor(null);
    resetRateLimits();
    await mongoose.connection.dropDatabase();

    deptA = await Department.create({
      name: 'Software Engineering',
      code: 'SE-O4',
      unitType: 'department',
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'O4',
      email: 'admin.o4@astu.edu.et',
      password: 'Password123!',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'O4-ADM-1',
    });

    teamA = await Team.create({ name: 'Team A', code: 'TA-O4', department: deptA._id, isActive: true });
    teamB = await Team.create({ name: 'Team B', code: 'TB-O4', department: deptA._id, isActive: true });

    leaderA = await User.create({
      firstName: 'Leader',
      lastName: 'Alpha',
      email: 'leadera.o4@astu.edu.et',
      password: 'Password123!',
      role: 'team-leader',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'O4-TLA-1',
      administrativeMetadata: { gender: 'male', dateOfBirth: new Date('1990-01-01'), country: 'Ethiopia', region: 'Oromia' },
      emergencyContact: { name: 'Private Kin', relation: 'Spouse', contact: '+251911000999' },
    });

    leaderB = await User.create({
      firstName: 'Leader',
      lastName: 'Beta',
      email: 'leaderb.o4@astu.edu.et',
      password: 'Password123!',
      role: 'team-leader',
      department: deptA._id,
      team: teamB._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'O4-TLB-1',
    });

    empA1 = await User.create({
      firstName: 'Abebe',
      lastName: 'O4',
      email: 'empa1.o4@astu.edu.et',
      password: 'Password123!',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      supervisor: leaderA._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'O4-EMP-1',
      administrativeMetadata: { gender: 'male', dateOfBirth: new Date('1994-05-12'), country: 'Ethiopia', region: 'Oromia' },
      emergencyContact: { name: 'Confidential Contact', relation: 'Parent', contact: '+251922000888' },
    });

    empA2 = await User.create({
      firstName: 'Chaltu',
      lastName: 'O4',
      email: 'empa2.o4@astu.edu.et',
      password: 'Password123!',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      supervisor: leaderA._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'O4-EMP-2',
    });

    await Team.updateOne({ _id: teamA._id }, { $set: { leader: leaderA._id, members: [leaderA._id, empA1._id, empA2._id] } });
    await Team.updateOne({ _id: teamB._id }, { $set: { leader: leaderB._id, members: [leaderB._id] } });
  });

  async function seedV2CycleAndAssignment({ closeOffsetMs = 86_400_000, appealEnabled = true } = {}) {
    const tpl = await EvaluationTemplate.create({
      templateKey: `TPL-O4-${Date.now()}`,
      version: 1,
      name: 'Order 04 Template',
      applicableCategories: ['academic'],
      status: 'published',
      createdBy: adminUser._id,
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
          weight: 50,
          required: true,
          enabled: true,
          sections: [{ sectionKey: 's1', title: 'Self', criteria: [{ criterionKey: 'c1', title: 'Quality', weight: 100 }] }],
        },
        {
          componentKey: 'supervisor',
          evaluationType: 'supervisor',
          label: 'Supervisor',
          weight: 50,
          required: true,
          enabled: true,
          sections: [{ sectionKey: 's2', title: 'Sup', criteria: [{ criterionKey: 'c2', title: 'Delivery', weight: 100 }] }],
        },
      ],
    });

    const closeDate = new Date(Date.now() + closeOffsetMs);
    const cycle = await EvaluationCycle.create({
      code: `CYC-O4-${Date.now()}`,
      name: 'Order 04 Cycle',
      cycleType: 'semester',
      periodStart: new Date(Date.now() - 10 * 86_400_000),
      periodEnd: new Date(Date.now() + 30 * 86_400_000),
      selfEvalWindow: { openAt: new Date(Date.now() - 5 * 86_400_000), closeAt: closeDate },
      status: 'active',
      createdBy: adminUser._id,
      appealConfig: appealEnabled
        ? { enabled: true, windowDays: 14, adjudicatorRule: 'hr_admin' }
        : { enabled: false, windowDays: null, adjudicatorRule: null },
      visibilityPolicy: {
        peerAnonymity: 'anonymous',
        blindSupervisorUntilSelfSubmitted: true,
        releaseDetailsToEvaluateeOn: 'finalized',
      },
    });

    const assignment = await EvaluationAssignment.create({
      cycle: cycle._id,
      evaluatee: empA1._id,
      template: tpl._id,
      templateVersion: 1,
      orgSnapshot: {
        department: deptA._id,
        departmentName: deptA.name,
        team: teamA._id,
        teamName: teamA.name,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        supervisor: leaderA._id,
      },
      templateSnapshot: {
        ratingScale: tpl.ratingScale,
        components: tpl.components,
        performanceBands: [],
        missingComponentPolicy: 'fail_completeness',
        approvalChainTemplate: [],
      },
      raters: [
        { componentKey: 'self', evaluator: empA1._id, evaluationType: 'self', status: 'pending', dueAt: closeDate },
        { componentKey: 'supervisor', evaluator: leaderA._id, evaluationType: 'supervisor', status: 'pending', dueAt: closeDate },
      ],
      overallStatus: 'pending',
    });

    return { tpl, cycle, assignment };
  }

  it('FIND-04-01: Blocks legacy /approve on drafts and v2 evaluations, and blocks self-created supervisor evaluations', async () => {
    // 1) Legacy draft cannot be force-approved via /api/evaluations/[id]/approve
    const legacyDraft = await Evaluation.create({
      schemaVersion: 1,
      evaluator: leaderA._id,
      evaluatee: empA1._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-30') },
      criteria: [{ criterion: 'Work', weight: 100, score: 80 }],
      status: 'draft',
    });

    setSessionFor(adminUser);
    const draftApproveRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${legacyDraft._id}/approve`, 'POST', { status: 'approved' }),
      { params: Promise.resolve({ id: legacyDraft._id.toString() }) }
    );
    assert.equal(draftApproveRes.status, 409);

    // 2) Phase 04 v2 submitted evaluation cannot bypass workflowService via legacy /approve
    const { cycle, assignment, tpl } = await seedV2CycleAndAssignment();
    const v2Submitted = await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: assignment._id,
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'self',
      evaluator: empA1._id,
      evaluatee: empA1._id,
      evaluationType: 'self',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'c1', criterion: 'Quality', weight: 100, rawRating: 4, normalizedScore: 100, score: 100 }],
      overallScore: 100,
      status: 'submitted',
    });

    const v2BypassRes = await approveEvalPost(
      makeJsonReq(`http://localhost/api/evaluations/${v2Submitted._id}/approve`, 'POST', { status: 'rejected' }),
      { params: Promise.resolve({ id: v2Submitted._id.toString() }) }
    );
    assert.equal(v2BypassRes.status, 422);

    // 3) Admin or team-leader cannot create a legacy supervisor evaluation for themselves
    setSessionFor(leaderA);
    const selfSupRes = await evaluationsPost(
      makeJsonReq('http://localhost/api/evaluations', 'POST', {
        evaluatee: leaderA._id.toString(),
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: '2026-01-01', endDate: '2026-06-30' },
        criteria: [{ criterion: 'Self Sup', weight: 100, score: 95 }],
      })
    );
    assert.equal(selfSupRes.status, 403);
  });

  it('FIND-04-02: /api/reports/generate-pdf redacts PII subdocuments and hides unreleased self-evaluations', async () => {
    const { cycle, assignment, tpl } = await seedV2CycleAndAssignment();

    // Unreleased 'approved' (not yet finalized) v2 evaluation for empA1 & unreleased 'submitted' eval about leaderA
    await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: assignment._id,
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'supervisor',
      evaluator: leaderA._id,
      evaluatee: empA1._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'c2', criterion: 'Delivery', weight: 100, rawRating: 3, normalizedScore: 75, score: 75 }],
      overallScore: 75,
      status: 'approved',
    });

    await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: new mongoose.Types.ObjectId(),
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'supervisor',
      evaluator: adminUser._id,
      evaluatee: leaderA._id,
      evaluationType: 'supervisor',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'c2', criterion: 'Delivery', weight: 100, rawRating: 2, normalizedScore: 50, score: 50 }],
      overallScore: 50,
      status: 'submitted',
    });

    // Evaluatee calling user_performance cannot see unreleased v2 'approved' eval and receives no PII subdocuments
    setSessionFor(empA1);
    const selfRpt = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: empA1._id.toString(),
      })
    );
    assert.equal(selfRpt.status, 200);
    const selfBody = await selfRpt.json();
    assert.equal(selfBody.data.evaluations.length, 0);
    assert.equal(selfBody.data.user.administrativeMetadata, undefined);
    assert.equal(selfBody.data.user.emergencyContact, undefined);
    assert.equal(selfBody.data.user.tokenVersion, undefined);

    // Team Leader generating team_performance must NOT see DOB/emergencyContact of members OR unreleased evals about themselves
    setSessionFor(leaderA);
    const teamRpt = await generatePdfPost(
      makeJsonReq('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'team_performance',
        team: teamA._id.toString(),
      })
    );
    assert.equal(teamRpt.status, 200);
    const teamBody = await teamRpt.json();
    for (const m of teamBody.data.members) {
      assert.equal(m.administrativeMetadata, undefined);
      assert.equal(m.emergencyContact, undefined);
      assert.equal(m.tokenVersion, undefined);
    }
    assert.equal(
      teamBody.data.evaluations.some((ev) => String(ev.evaluatee?._id || ev.evaluatee) === leaderA._id.toString()),
      false,
      'Team leader must not see unreleased supervisor evaluations about themselves via team_performance report'
    );
  });

  it('FIND-04-03: Password change invalidates unconsumed PasswordResetTokens & reset audit logs preserve real actorRole', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await PasswordResetToken.create({
      user: empA1._id,
      tokenHash,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });

    setSessionFor(empA1);
    const chgRes = await changePasswordPost(
      makeJsonReq('http://localhost/api/auth/change-password', 'POST', {
        currentPassword: 'Password123!',
        newPassword: 'RotatedPassword9!',
      })
    );
    assert.equal(chgRes.status, 200);

    // Pre-change reset token MUST now fail replay
    const staleReset = await resetPasswordPost(
      makeJsonReq('http://localhost/api/auth/reset-password', 'POST', {
        token: rawToken,
        password: 'HijackedPassword9!',
      })
    );
    assert.equal(staleReset.status, 400);

    // Forgot + reset password logs record accurate actorRole (not 'unknown')
    await forgotPasswordPost(
      makeJsonReq('http://localhost/api/auth/forgot-password', 'POST', {
        email: empA2.email,
      })
    );
    const rawToken2 = crypto.randomBytes(32).toString('hex');
    await PasswordResetToken.create({
      user: empA2._id,
      tokenHash: crypto.createHash('sha256').update(rawToken2).digest('hex'),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    const okReset = await resetPasswordPost(
      makeJsonReq('http://localhost/api/auth/reset-password', 'POST', {
        token: rawToken2,
        password: 'ResetPassword88!',
      })
    );
    assert.equal(okReset.status, 200);

    const logs = await AuditLog.find({ targetId: empA2._id }).lean();
    assert.equal(logs.length, 2);
    for (const log of logs) {
      assert.equal(log.actorRole, 'employee');
    }
  });

  it('FIND-04-04: next.config.mjs disables external wildcard image optimization SSRF', async () => {
    const cfg = (await import('../next.config.mjs')).default;
    assert.equal(cfg.images?.unoptimized, true);
    assert.equal(cfg.images?.remotePatterns, undefined);
  });

  it('FIND-04-05: Supports Ethiopic/Unicode evidence filenames safely & blocks post-finalization/closed-cycle evidence tampering', async () => {
    const { cycle, assignment } = await seedV2CycleAndAssignment();
    const pdfBytes = Buffer.from('%PDF-1.4\n%%EOF', 'utf8');

    const uploadWithFile = (user, name, targetAssign = assignment._id) => {
      setSessionFor(user);
      const fd = new FormData();
      fd.append('file', new File([pdfBytes], name, { type: 'application/pdf' }));
      fd.append('assignmentId', targetAssign.toString());
      fd.append('criterionKey', 'c1');
      return uploadEvidencePost(new Request('http://localhost/api/evaluation-evidence', { method: 'POST', body: fd }));
    };

    // Ethiopic filename uploads and downloads cleanly with RFC 5987 Content-Disposition
    const ethRes = await uploadWithFile(empA1, 'የሰራተኛ_ማስረጃ;test.pdf');
    assert.equal(ethRes.status, 201);
    const ethDoc = await ethRes.json();

    const dlRes = await downloadEvidenceGet(
      new Request(`http://localhost/api/evaluation-evidence/${ethDoc._id}`),
      { params: Promise.resolve({ id: ethDoc._id }) }
    );
    assert.equal(dlRes.status, 200);
    const cd = dlRes.headers.get('content-disposition') || '';
    assert.ok(cd.includes("filename*=UTF-8''"), `Expected RFC 5987 filename* header, got: ${cd}`);
    assert.equal(cd.includes(';test.pdf"'), false);

    // Finalized assignment: supervisor/rater CANNOT upload arbitrary post-finalization evidence (409),
    // while evaluatee CAN attach pre-appeal evidence when appealConfig.enabled === true
    await EvaluationAssignment.updateOne(
      { _id: assignment._id },
      { $set: { overallStatus: 'finalized', 'finalScoreSummary.calculatedAt': new Date() } }
    );
    const raterLateEv = await uploadWithFile(leaderA, 'post-final-rater.pdf');
    assert.equal(raterLateEv.status, 409);

    const appealPrepEv = await uploadWithFile(empA1, 'appeal-support.pdf');
    assert.equal(appealPrepEv.status, 201);

    // Closed cycle blocks all evidence uploads (409)
    await EvaluationCycle.updateOne({ _id: cycle._id }, { $set: { status: 'closed' } });
    const closedEv = await uploadWithFile(empA1, 'after-close.pdf');
    assert.equal(closedEv.status, 409);
  });

  it('FIND-04-06: Blocks cross-team/department task injection by team-leaders', async () => {
    setSessionFor(leaderA);
    const crossTeamTask = await tasksPost(
      makeJsonReq('http://localhost/api/tasks', 'POST', {
        title: 'Injected Task',
        description: 'Attempt injecting task into Team B board',
        assignedTo: empA1._id.toString(),
        team: teamB._id.toString(),
        category: 'other',
      })
    );
    assert.equal(crossTeamTask.status, 403);
  });

  it('FIND-04-07: Honors admin extend_deadline override on component submission even when cycle window closed', async () => {
    const { assignment } = await seedV2CycleAndAssignment({ closeOffsetMs: -60_000 });

    // Window already closed -> 422
    setSessionFor(empA1);
    const blockedSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c1', rawRating: 4 }],
      })
    );
    assert.equal(blockedSub.status, 422);

    // Admin grants extend_deadline for self component
    setSessionFor(adminUser);
    const extRes = await overridePost(
      makeJsonReq(`http://localhost/api/evaluation-assignments/${assignment._id}/override`, 'POST', {
        lockVersion: assignment.lockVersion,
        action: 'extend_deadline',
        componentKey: 'self',
        extendedDueAt: new Date(Date.now() + 86_400_000).toISOString(),
        reason: 'Medical leave approved extension',
      }),
      { params: Promise.resolve({ id: assignment._id.toString() }) }
    );
    assert.equal(extRes.status, 200);

    setSessionFor(empA1);
    const okSub = await submitEvalPost(
      makeJsonReq('http://localhost/api/evaluations/submit', 'POST', {
        assignmentId: assignment._id.toString(),
        componentKey: 'self',
        criteriaResponses: [{ criterionKey: 'c1', rawRating: 4 }],
      })
    );
    assert.equal(okSub.status, 200);
  });

  it('FIND-04-08: Backup restore verifier validates real Evaluation.cycle schema field', async () => {
    const db = mongoose.connection.db;
    await deployDeclaredIndexesAdditively(db, { dryRun: false });

    const { cycle, assignment, tpl } = await seedV2CycleAndAssignment();
    await Evaluation.create({
      schemaVersion: 2,
      cycle: cycle._id,
      evaluationAssignment: assignment._id,
      template: tpl._id,
      templateVersion: 1,
      componentKey: 'self',
      evaluator: empA1._id,
      evaluatee: empA1._id,
      evaluationType: 'self',
      evaluationPeriod: { startDate: cycle.periodStart, endDate: cycle.periodEnd },
      criteria: [{ criterionKey: 'c1', criterion: 'Quality', weight: 100, rawRating: 4, normalizedScore: 100, score: 100 }],
      overallScore: 100,
      status: 'submitted',
    });

    const report = await verifyRestoreIntegrity(db, {
      backupRef: 'SNAP-O4-CYCLE-VERIFY',
      targetClassification: 'isolated_restore',
    });
    assert.equal(report.checks.schemaCompatibilityVerified, true);
    assert.equal(report.checks.zeroOrphans, true);
    assert.equal(report.dataIntegrity.evaluationSchemaBreakdown.modernV2, 1);
  });

  it('FIND-04-09: CI workflow uses minimal permissions and live S3 probe honors S3_ALLOW_INSECURE_HTTP', async () => {
    const ci = fs.readFileSync(path.join(process.cwd(), '.github', 'workflows', 'release-ci.yml'), 'utf8');
    assert.equal(ci.includes('security-events: write'), false);
    assert.equal(ci.includes('contents: read'), true);

    const srv = http.createServer((req, res) => {
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    try {
      const s3Port = srv.address().port;
      const probeRes = await probeS3BucketConnectivity({
        env: {
          S3_ENDPOINT: `http://127.0.0.1:${s3Port}`,
          S3_REGION: 'us-east-1',
          S3_BUCKET: 'astu-probe-bucket',
          S3_ACCESS_KEY_ID: 'AKIATESTKEYID123',
          S3_SECRET_ACCESS_KEY: 'ProbeSecretKeyValue99!',
          S3_ALLOW_INSECURE_HTTP: 'true',
        },
      });
      assert.equal(probeRes.ok, true);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });
});
