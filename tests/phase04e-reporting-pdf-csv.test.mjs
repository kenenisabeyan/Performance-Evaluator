import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27037;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04e_reports`;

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
const { default: Evaluation } = await import('@/models/Evaluation');
const { default: AuditLog } = await import('@/models/AuditLog');

const {
  resolveReportFontPaths,
  splitBilingualRuns,
  renderEvaluationPdfBuffer,
} = await import('@/lib/reports/pdfRenderer');
const {
  neutralizeFormulaCell,
  escapeCsvCell,
  buildCsvString,
  createCsvReadableStream,
} = await import('@/lib/reports/csvExport');

const { GET: orgSummaryGet } = await import('@/app/api/reports/evaluations/summary/route');
const { GET: empSummaryGet } = await import('@/app/api/reports/evaluations/employee/[id]/route');
const { GET: exportReportGet, POST: exportReportPost } = await import(
  '@/app/api/reports/evaluations/export/route'
);
const { POST: legacyGeneratePdfPost } = await import('@/app/api/reports/generate-pdf/route');
const { GET: adminReportsGet } = await import('@/app/api/admin/reports/route');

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
          name: `${user.firstName} ${user.lastName}`,
          tokenVersion: user.tokenVersion ?? 0,
        },
      }
    : null;
}

describe('Phase 04E: Multilingual PDFKit, Formula-Safe CSV & Analytics Governance', () => {
  let adminUser;
  let deptManagerUser;
  let unrelatedManagerUser;
  let employeeUser;
  let employeeTwo;
  let peerRaterUser;
  let deptA;
  let deptB;
  let teamA;
  let template;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-p4e-rep-'));
    mongodProc = spawn(MONGOD_PATH, [
      '--dbpath',
      tempDbDir,
      '--port',
      String(TEST_PORT),
      '--bind_ip',
      '127.0.0.1',
    ]);
    await waitForPort(mongodProc);
    await connectDB();
  });

  after(async () => {
    globalThis.__TEST_SESSION__ = null;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongodProc) {
      mongodProc.kill('SIGTERM');
      await new Promise((resolve) => {
        if (mongodProc.exitCode !== null) return resolve();
        mongodProc.once('exit', resolve);
        setTimeout(resolve, 2500);
      });
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();

    deptA = await Department.create({
      name: 'School of Electrical Engineering',
      code: 'SoEE',
      unitType: 'school',
      isActive: true,
    });
    deptB = await Department.create({
      name: 'School of Civil Engineering',
      code: 'SoCE',
      unitType: 'school',
      isActive: true,
    });
    teamA = await Team.create({
      name: 'Power Systems Chair',
      code: 'PSC',
      department: deptA._id,
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'System',
      lastName: 'Admin',
      email: 'admin.reports@astu.edu.et',
      password: 'Password123',
      role: 'admin',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-ADM-01',
    });

    deptManagerUser = await User.create({
      firstName: 'Abebe',
      lastName: 'Kebede',
      email: 'dean.soee@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptA._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-MGR-01',
    });

    deptA.manager = deptManagerUser._id;
    await deptA.save();

    unrelatedManagerUser = await User.create({
      firstName: 'Chaltu',
      lastName: 'Gemechu',
      email: 'dean.soce@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptB._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-MGR-02',
    });
    deptB.manager = unrelatedManagerUser._id;
    await deptB.save();

    employeeUser = await User.create({
      firstName: 'Dawit',
      lastName: 'Tadesse',
      email: 'dawit.emp@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      supervisor: deptManagerUser._id,
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-EMP-101',
    });

    employeeTwo = await User.create({
      firstName: 'Sara',
      lastName: 'Mohammed',
      email: 'sara.emp@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      supervisor: deptManagerUser._id,
      employeeCategory: 'academic',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-EMP-102',
    });

    peerRaterUser = await User.create({
      firstName: 'Beka',
      lastName: 'Tesfaye',
      email: 'beka.peer@astu.edu.et',
      password: 'Password123',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-EMP-103',
    });

    template = await EvaluationTemplate.create({
      templateKey: 'ASTU_ACAD_TPL',
      name: 'Academic Staff Evaluation',
      version: 1,
      status: 'published',
      applicableCategories: ['academic'],
      ratingScale: { scaleType: 'discrete_likert', min: 1, max: 5, normalizationMode: 'proportional_max' },
      components: [
        {
          componentKey: 'self',
          evaluationType: 'self',
          label: 'Self',
          weight: 20,
          enabled: true,
          sections: [{ sectionKey: 's1', title: 'Teaching', criteria: [{ criterionKey: 'c1', title: 'Lecture Delivery', weight: 100 }] }],
        },
        {
          componentKey: 'supervisor',
          evaluationType: 'supervisor',
          label: 'Supervisor',
          weight: 60,
          enabled: true,
          sections: [{ sectionKey: 's2', title: 'Teaching', criteria: [{ criterionKey: 'c2', title: 'Research & Advising', weight: 100 }] }],
        },
        {
          componentKey: 'peer',
          evaluationType: 'peer',
          label: 'Peer',
          weight: 20,
          enabled: true,
          sections: [{ sectionKey: 's3', title: 'Service', criteria: [{ criterionKey: 'c3', title: 'Colleague Collaboration', weight: 100 }] }],
        },
      ],
      performanceBands: [],
      createdBy: adminUser._id,
      schemaVersion: 2,
    });
  });

  it('1. PDFKit font resolution, bilingual run segmentation, Ethiopic script & multi-page pagination render valid PDF', async () => {
    const fonts = resolveReportFontPaths();
    assert.ok(fs.existsSync(fonts.latinRegular));
    assert.ok(fs.existsSync(fonts.latinBold));
    assert.ok(fs.existsSync(fonts.ethiopicRegular));
    assert.ok(fs.existsSync(fonts.ethiopicBold));

    const runs = splitBilingualRuns('Employee Transcript / የሰራተኛ የስራ አፈጻጸም ግምገማ (2026)');
    assert.ok(runs.some((r) => r.isEthiopic && r.text.includes('የሰራተኛ')));
    assert.ok(runs.some((r) => !r.isEthiopic && r.text.includes('Employee')));

    const countPdfPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
    const sampleCols = [
      { header: '#', key: 'idx', width: 35 },
      { header: 'Employee / ሰራተኛ', key: 'name', width: 170 },
      { header: 'Department / ክፍል', key: 'dept', width: 160 },
      { header: 'Status', key: 'status', width: 80 },
      { header: 'Score', key: 'score', width: 66, align: 'right' },
    ];
    const makeSampleRows = (n) =>
      Array.from({ length: n }, (_, i) => ({
        idx: i + 1,
        name: i % 2 === 0 ? `ዳዊት ታደሰ ${i + 1}` : `Employee ${i + 1}`,
        dept: 'SoEE / ኤሌክትሪካል',
        status: 'finalized',
        score: `${(80 + (i % 15)).toFixed(2)}%`,
      }));

    // 1A. One-page fixture -> exact 1 page
    const onePagePdf = await renderEvaluationPdfBuffer({
      title: 'ASTU 1-Page Report / የአፈጻጸም ሪፖርት',
      metadataPairs: [{ label: 'Employee / ስም', value: 'ዳዊት ታደሰ' }],
      tables: [{ sectionTitle: 'Summary', columns: sampleCols, rows: makeSampleRows(5) }],
    });
    assert.equal(onePagePdf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(countPdfPages(onePagePdf), 1);

    // 1B. Three-page fixture (DEF-04E-01 exact regression check -> must be 3, never 9!)
    const threePagePdf = await renderEvaluationPdfBuffer({
      title: 'ASTU 3-Page Bilingual Report / የአፈጻጸም ግምገማ ሪፖርት',
      subtitle: 'Adama Science and Technology University (አዳማ ሳይንስና ቴክኖሎጂ ዩኒቨርሲቲ)',
      metadataPairs: [{ label: 'Employee Name / ስም', value: 'ዳዊት ታደሰ (Dawit Tadesse)' }],
      summaryMetrics: [{ label: 'Count', value: '55' }],
      tables: [{ sectionTitle: 'Evaluation Records / ዝርዝር', columns: sampleCols, rows: makeSampleRows(55) }],
      compress: false,
    });
    const threePageTxt = threePagePdf.toString('latin1');
    assert.ok(threePageTxt.includes('NotoSans'), 'PDF should embed Noto Sans Latin font');
    assert.ok(threePageTxt.includes('NotoSansEthiopic'), 'PDF should embed Noto Sans Ethiopic font');
    assert.equal(countPdfPages(threePagePdf), 3);

    // 1C. Long multi-page report (120 rows) without footer overflow explosion
    const longPdf = await renderEvaluationPdfBuffer({
      title: 'ASTU Long Report / ረጅም ሪፖርት',
      tables: [{ sectionTitle: 'All Staff / ሰራተኞች', columns: sampleCols, rows: makeSampleRows(120) }],
      notes: ['Institutional policy note: Pending DEC-07 grading bands.'],
    });
    const longPages = countPdfPages(longPdf);
    assert.ok(longPages >= 4 && longPages <= 6, `Expected 4-6 pages for 120 rows, got ${longPages}`);

    // 1D. Ethiopic-heavy report with long multi-line wrapped footer does not overflow blank pages
    const longFooterPdf = await renderEvaluationPdfBuffer({
      title: 'የሰራተኞች የስራ አፈጻጸም ግምገማ ሪፖርት',
      tables: [{ sectionTitle: 'ውጤቶች', columns: sampleCols, rows: makeSampleRows(12) }],
      footerNote:
        'Adama Science and Technology University — Official Verification Footer Notice / አዳማ ሳይንስና ቴክኖሎጂ ዩኒቨርሲቲ ' +
        'Extended legal retention & confidentiality disclosure paragraph designed to wrap cleanly across multiple lines inside the reserved bottom margin.',
    });
    assert.equal(countPdfPages(longFooterPdf), 1);
  });

  it('2. Formula-safe CSV export neutralizes =, +, -, @, tab, CR injections, emits UTF-8 BOM, and streams 520+ rows', async () => {
    assert.equal(neutralizeFormulaCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
    assert.equal(neutralizeFormulaCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(neutralizeFormulaCell('-2+3'), "'-2+3");
    assert.equal(neutralizeFormulaCell('@IMPORTXML()'), "'@IMPORTXML()");
    assert.equal(neutralizeFormulaCell('\t=1+1'), "'\t=1+1");
    assert.equal(neutralizeFormulaCell('\r=1+1'), "'\r=1+1");
    assert.equal(escapeCsvCell('=1+1'), '"\'=1+1"');

    const csvStr = buildCsvString({
      columns: [
        { header: 'Employee', key: 'name' },
        { header: 'Note', key: 'note' },
      ],
      rows: [{ name: 'ዳዊት ታደሰ', note: '=HYPERLINK("http://evil")' }],
    });
    assert.ok(csvStr.startsWith('\uFEFF'), 'UTF-8 BOM required for Excel Amharic support');
    assert.ok(csvStr.includes('"\'=HYPERLINK(""http://evil"")"'));

    const stream = createCsvReadableStream({
      columns: [
        { header: 'Row', key: 'n' },
        { header: 'Text', key: 'txt' },
      ],
      rowChunksAsyncIterable: (async function* () {
        for (let batch = 0; batch < 13; batch++) {
          yield Array.from({ length: 40 }, (_, i) => ({
            n: batch * 40 + i + 1,
            txt: i === 0 ? '=EVIL()' : 'አማርኛ OK',
          }));
        }
      })(),
    });

    const textOut = await new Response(stream).text();
    const lines = textOut.replace(/^\uFEFF/, '').trim().split('\r\n');
    assert.equal(lines.length, 521); // header + 520 rows
    assert.ok(lines[1].includes('"\'=EVIL()"'));
  });

  it('3. Organizational analytics respect historical orgSnapshot, REQ-17 threshold suppression, zero vs null separation, and dept 403 isolation', async () => {
    const cycleNoThreshold = await EvaluationCycle.create({
      code: 'CYC-2026-REQ17',
      name: '2026 Policy Unconfigured Cycle',
      cycleType: 'annual',
      periodStart: new Date('2026-01-01'),
      periodEnd: new Date('2026-06-30'),
      status: 'active',
      visibilityPolicy: { peerAnonymity: 'anonymous', minGroupSizeForStats: null },
      createdBy: adminUser._id,
      schemaVersion: 2,
    });

    const cycleWithThreshold = await EvaluationCycle.create({
      code: 'CYC-2026-STATS3',
      name: '2026 Stats Threshold Cycle',
      cycleType: 'semester',
      periodStart: new Date('2026-07-01'),
      periodEnd: new Date('2026-12-31'),
      status: 'active',
      visibilityPolicy: { peerAnonymity: 'anonymous', minGroupSizeForStats: 3 },
      createdBy: adminUser._id,
      schemaVersion: 2,
    });

    // Transfer employeeUser CURRENT profile to deptB, while historical snapshot keeps deptA!
    employeeUser.department = deptB._id;
    await employeeUser.save();

    await EvaluationAssignment.create({
      cycle: cycleNoThreshold._id,
      evaluatee: employeeUser._id,
      template: template._id,
      templateVersion: 1,
      templateSnapshot: template.toObject(),
      orgSnapshot: {
        department: deptA._id,
        departmentName: 'School of Electrical Engineering',
        team: teamA._id,
        teamName: 'Power Systems Chair',
        supervisor: deptManagerUser._id,
        employeeCategory: 'academic',
        position: 'Lecturer',
      },
      overallStatus: 'finalized',
      finalScoreSummary: { compositeScore: 88, calculatedAt: new Date(), evaluationCount: 1 },
      schemaVersion: 2,
    });

    // Second employee with genuine compositeScore = 0 (not null!) and draft (unreleased = null)
    await EvaluationAssignment.create({
      cycle: cycleWithThreshold._id,
      evaluatee: employeeTwo._id,
      template: template._id,
      templateVersion: 1,
      templateSnapshot: template.toObject(),
      orgSnapshot: {
        department: deptA._id,
        departmentName: 'School of Electrical Engineering',
        team: teamA._id,
        teamName: 'Power Systems Chair',
        supervisor: deptManagerUser._id,
        employeeCategory: 'academic',
      },
      overallStatus: 'finalized',
      finalScoreSummary: { compositeScore: 0, calculatedAt: new Date(), evaluationCount: 1 },
      schemaVersion: 2,
    });

    // Unrelated manager in deptB gets 403 when querying deptA!
    setSessionFor(unrelatedManagerUser);
    const deniedRes = await orgSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/summary?departmentId=${deptA._id}`)
    );
    assert.equal(deniedRes.status, 403);

    // DeptA manager sees transferred employee's historical assignment under deptA, NOT deptB!
    setSessionFor(deptManagerUser);
    const res1 = await orgSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/summary?cycleId=${cycleNoThreshold._id}`)
    );
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.unitSummaries.length, 1);
    assert.equal(body1.unitSummaries[0].departmentName, 'School of Electrical Engineering');
    assert.equal(body1.unitSummaries[0].avgCompositeScore, null);
    assert.equal(body1.unitSummaries[0].statisticalStatus, 'policy_unconfigured_REQ_17');

    // Cycle with threshold=3 suppresses group of 1 (< 3 finalized)
    const res2 = await orgSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/summary?cycleId=${cycleWithThreshold._id}`)
    );
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.unitSummaries[0].avgCompositeScore, null);
    assert.equal(body2.unitSummaries[0].statisticalStatus, 'suppressed_below_threshold');
    assert.equal(body2.assignments[0].compositeScore, 0, 'Genuine score of 0 must be preserved, not coerced to null');
  });

  it('4. Employee summary & export never leak unreleased drafts or anonymous peer identities and log audit events', async () => {
    const cycle = await EvaluationCycle.create({
      code: 'CYC-PRIV-2026',
      name: 'Privacy Verification Cycle',
      cycleType: 'annual',
      periodStart: new Date('2026-01-01'),
      periodEnd: new Date('2026-12-31'),
      status: 'active',
      visibilityPolicy: { peerAnonymity: 'anonymous' },
      createdBy: adminUser._id,
      schemaVersion: 2,
    });

    // Unreleased draft assignment with pre-computed summary value that MUST stay withheld from self!
    const draftAssign = await EvaluationAssignment.create({
      cycle: cycle._id,
      evaluatee: employeeUser._id,
      template: template._id,
      templateVersion: 1,
      templateSnapshot: template.toObject(),
      orgSnapshot: {
        department: deptA._id,
        departmentName: 'School of Electrical Engineering',
        supervisor: deptManagerUser._id,
      },
      overallStatus: 'in_progress',
      finalScoreSummary: { compositeScore: 91, evaluationCount: 1 },
      schemaVersion: 2,
    });

    // Finalized assignment with anonymous peer evaluation
    const finalCycle = await EvaluationCycle.create({
      code: 'CYC-FIN-2026',
      name: 'Finalized Cycle',
      cycleType: 'semester',
      periodStart: new Date('2025-07-01'),
      periodEnd: new Date('2025-12-31'),
      status: 'closed',
      visibilityPolicy: { peerAnonymity: 'anonymous' },
      createdBy: adminUser._id,
      schemaVersion: 2,
    });

    const finalAssign = await EvaluationAssignment.create({
      cycle: finalCycle._id,
      evaluatee: employeeUser._id,
      template: template._id,
      templateVersion: 1,
      templateSnapshot: template.toObject(),
      orgSnapshot: {
        department: deptA._id,
        departmentName: 'School of Electrical Engineering',
        supervisor: deptManagerUser._id,
      },
      overallStatus: 'finalized',
      finalScoreSummary: { compositeScore: 84.5, calculatedAt: new Date(), evaluationCount: 1 },
      schemaVersion: 2,
    });

    await Evaluation.create({
      cycle: cycle._id,
      evaluationAssignment: draftAssign._id,
      evaluator: peerRaterUser._id,
      evaluatee: employeeUser._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') },
      status: 'draft',
      overallScore: 99,
      schemaVersion: 2,
      isActive: true,
      superseded: false,
    });

    await Evaluation.create({
      cycle: finalCycle._id,
      evaluationAssignment: finalAssign._id,
      evaluator: peerRaterUser._id,
      evaluatee: employeeUser._id,
      evaluationType: 'peer',
      evaluationPeriod: { startDate: new Date('2025-07-01'), endDate: new Date('2025-12-31') },
      status: 'finalized',
      overallScore: 84.5,
      schemaVersion: 2,
      isActive: true,
      superseded: false,
    });

    setSessionFor(employeeUser);
    const empRes = await empSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/employee/${employeeUser._id}`),
      { params: Promise.resolve({ id: employeeUser._id.toString() }) }
    );
    assert.equal(empRes.status, 200);
    const empBody = await empRes.json();

    const unreleasedRow = empBody.cycles.find((c) => c.assignmentId.toString() === draftAssign._id.toString());
    assert.equal(unreleasedRow.compositeScore, null, 'Draft/unreleased assignment score must be withheld (null)');
    assert.equal(unreleasedRow.componentEvaluations.length, 0, 'Draft peer evaluation must not appear to evaluatee');

    const finalizedRow = empBody.cycles.find((c) => c.assignmentId.toString() === finalAssign._id.toString());
    assert.equal(finalizedRow.compositeScore, 84.5);
    assert.equal(finalizedRow.componentEvaluations.length, 1);
    assert.equal(finalizedRow.componentEvaluations[0].evaluator, null, 'Anonymous peer identity must be masked');

    // Cross-user access denied
    const crossRes = await empSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/employee/${employeeTwo._id}`),
      { params: Promise.resolve({ id: employeeTwo._id.toString() }) }
    );
    assert.equal(crossRes.status, 403);

    // Export employee PDF + CSV & verify audit log
    const pdfExportRes = await exportReportGet(
      new Request(`http://localhost/api/reports/evaluations/export?format=pdf&scope=employee&userId=${employeeUser._id}`)
    );
    assert.equal(pdfExportRes.status, 200);
    assert.equal(pdfExportRes.headers.get('content-type'), 'application/pdf');
    const pdfArrBuf = await pdfExportRes.arrayBuffer();
    assert.equal(Buffer.from(pdfArrBuf).subarray(0, 5).toString('ascii'), '%PDF-');

    const csvExportRes = await exportReportPost(
      new Request('http://localhost/api/reports/evaluations/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'csv', scope: 'employee', userId: employeeUser._id.toString() }),
      })
    );
    assert.equal(csvExportRes.status, 200);
    assert.ok(csvExportRes.headers.get('content-type').includes('text/csv'));

    const auditLogs = await AuditLog.find({ action: 'EVALUATION_REPORT_EXPORTED', actor: employeeUser._id }).lean();
    assert.equal(auditLogs.length, 2);
  });

  it('5. Legacy generate-pdf replaces 501 stub with real PDF & CSV while preserving scope checks, and admin performance report uses live DB', async () => {
    setSessionFor(adminUser);

    const genPdfRes = await legacyGeneratePdfPost(
      new Request('http://localhost/api/reports/generate-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportType: 'department_performance',
          department: deptA._id.toString(),
          format: 'pdf',
        }),
      })
    );
    assert.equal(genPdfRes.status, 200);
    assert.equal(genPdfRes.headers.get('content-type'), 'application/pdf');
    const genPdfBytes = Buffer.from(await genPdfRes.arrayBuffer());
    assert.equal(genPdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    const genCsvRes = await legacyGeneratePdfPost(
      new Request('http://localhost/api/reports/generate-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportType: 'department_performance',
          department: deptA._id.toString(),
          format: 'csv',
        }),
      })
    );
    assert.equal(genCsvRes.status, 200);
    assert.ok(genCsvRes.headers.get('content-type').includes('text/csv'));

    // Unrelated dept employee blocked on generate-pdf department_performance
    setSessionFor(unrelatedManagerUser);
    const deniedGen = await legacyGeneratePdfPost(
      new Request('http://localhost/api/reports/generate-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportType: 'department_performance', department: deptA._id.toString(), format: 'pdf' }),
      })
    );
    assert.equal(deniedGen.status, 403);

    setSessionFor(adminUser);
    const admPerfRes = await adminReportsGet(new Request('http://localhost/api/admin/reports?type=performance'));
    assert.equal(admPerfRes.status, 200);
    const admBody = await admPerfRes.json();
    assert.ok(admBody.data.evaluationMetrics);
    assert.equal(typeof admBody.data.evaluationMetrics.totalAssignments, 'number');
  });

  it('6. Delegated team-leader sees led-team & managed-unit employee transcripts while unrelated staff stay 403', async () => {
    const teamLeader = await User.create({
      firstName: 'Hanna',
      lastName: 'Leader',
      email: 'hanna.tl.rep@astu.edu.et',
      password: 'Password123',
      role: 'team-leader',
      department: deptA._id,
      employeeId: 'ASTU-TL-91',
      isActive: true,
      approvalStatus: 'approved',
    });
    await Team.findByIdAndUpdate(teamA._id, { leader: teamLeader._id });

    setSessionFor(teamLeader);
    const scopedRes = await empSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/employee/${employeeUser._id}`),
      { params: Promise.resolve({ id: employeeUser._id.toString() }) }
    );
    assert.equal(scopedRes.status, 200);

    const unrelatedRes = await empSummaryGet(
      new Request(`http://localhost/api/reports/evaluations/employee/${unrelatedManagerUser._id}`),
      { params: Promise.resolve({ id: unrelatedManagerUser._id.toString() }) }
    );
    assert.equal(unrelatedRes.status, 403);
  });
});
