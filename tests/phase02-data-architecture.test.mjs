import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27029;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase02_integration`;

let mongodProc = null;
let tempDbDir = null;

// Must configure test URI before importing lib/mongodb
process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: AuditLog } = await import('@/models/AuditLog');
const { authOptions } = await import('@/lib/authOptions');
const { runPhase02Migration } = await import('@/lib/migrations/phase02');

const { POST: newUserPost } = await import('@/app/api/new-user/route');
const { POST: createDeptPost, PUT: _unused, ..._rest } = await import('@/app/api/admin/departments/route');
const { PUT: updateDeptPut } = await import('@/app/api/admin/departments/[id]/route');
const { POST: createTeamPost } = await import('@/app/api/admin/teams/route');
const { GET: listEmployeesGet } = await import('@/app/api/admin/employees/route');
const { GET: getAssignmentsGet, POST: transferEmployeePost } = await import('@/app/api/admin/employees/[id]/assignments/route');
const { GET: getAuditLogsGet } = await import('@/app/api/admin/audit-logs/route');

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

function makeJsonReq(url, method, body) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeFormReq(url, fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  return new Request(url, { method: 'POST', body: fd });
}

describe('Phase 02 Real MongoDB 8.0 Data Architecture Integration Suite', () => {
  let adminUser;
  let normalEmployee;
  let rootUnit;
  let deptIT;
  let deptHR;
  let teamDev;

  const authorize = authOptions.providers[0].options.authorize;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu_phase02_db_'));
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
    globalThis.__TEST_SESSION__ = null;
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      mongoose.connection.collection('employmentassignments').deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
    ]);

    rootUnit = await Department.create({
      name: 'School of Electrical & Computing',
      code: 'SOEC',
      unitType: 'school',
      isActive: true,
    });

    deptIT = await Department.create({
      name: 'Information Technology',
      code: 'IT',
      unitType: 'department',
      parentUnit: rootUnit._id,
      isActive: true,
    });

    deptHR = await Department.create({
      name: 'Human Resources',
      code: 'HR',
      unitType: 'administrative_office',
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Tester',
      email: 'admin.p2@test.local',
      password: 'Password1!',
      role: 'admin',
      employeeId: 'ADM200',
      position: 'System Admin',
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
      permissions: ['manage_users', 'manage_departments', 'approve_results', 'view_reports'],
    });

    teamDev = await Team.create({
      name: 'Core Dev Team',
      code: 'DEV',
      department: deptIT._id,
      isActive: true,
    });

    normalEmployee = await User.create({
      firstName: 'Emp',
      lastName: 'Tester',
      email: 'emp.p2@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP200',
      position: 'Developer',
      department: deptIT._id,
      team: teamDev._id,
      employeeCategory: 'technical',
      employmentType: 'full_time',
      employmentStatus: 'active',
      isActive: true,
      approvalStatus: 'approved',
      permissions: ['evaluate_self', 'evaluate_peer'],
    });
  });

  function asUser(user) {
    globalThis.__TEST_SESSION__ = {
      user: { id: user._id.toString(), role: user.role, tokenVersion: user.tokenVersion ?? 0 },
    };
  }

  it('1. Employee creation with valid structured data persists user, initial assignment, and audit log', async () => {
    asUser(adminUser);
    const res = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        fullName: 'Abebe Kebede',
        email: 'abebe@test.local',
        password: 'Password1!',
        role: 'employee',
        position: 'Lecturer',
        department: deptIT._id.toString(),
        team: teamDev._id.toString(),
        employeeCategory: 'academic',
        employmentType: 'full_time',
        hireDate: '2026-01-15',
        academicRank: 'Lecturer',
        emgName: 'Kebede T',
        emgRelation: 'Parent',
        emgContact: '+251900000000',
      })
    );
    assert.equal(res.status, 201);
    const data = await res.json();

    const savedUser = await User.findById(data.user.id);
    assert.equal(savedUser.employeeCategory, 'academic');
    assert.equal(savedUser.academicRank, 'Lecturer');
    assert.equal(savedUser.emergencyContact.name, 'Kebede T');

    const assignments = await EmploymentAssignment.find({ employee: savedUser._id });
    assert.equal(assignments.length, 1);
    assert.equal(assignments[0].isCurrent, true);
    assert.equal(assignments[0].changeType, 'initial');

    const audit = await AuditLog.findOne({ targetId: savedUser._id, action: 'USER_CREATED' });
    assert.ok(audit);
  });

  it('2. Duplicate employee identifier rejection (409)', async () => {
    asUser(adminUser);
    const res = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        fullName: 'Dup EmpId',
        email: 'unique.email@test.local',
        password: 'Password1!',
        role: 'employee',
        position: 'Staff',
        employeeId: 'EMP200',
      })
    );
    assert.equal(res.status, 409);
  });

  it('3. Duplicate institutional email rejection (409)', async () => {
    asUser(adminUser);
    const res = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        fullName: 'Dup Email',
        email: 'emp.p2@test.local',
        password: 'Password1!',
        role: 'employee',
        position: 'Staff',
      })
    );
    assert.equal(res.status, 409);
  });

  it('4. Invalid organizational-unit references are rejected (400/404)', async () => {
    asUser(adminUser);
    const badIdRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: 'not-an-object-id',
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(badIdRes.status, 400);

    const missingId = new mongoose.Types.ObjectId().toString();
    const missingRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: missingId,
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(missingRes.status, 404);
  });

  it('5. Invalid supervisor assignments (self-supervisor or missing supervisor) are rejected', async () => {
    asUser(adminUser);
    const selfSupRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptIT._id.toString(),
        supervisor: normalEmployee._id.toString(),
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(selfSupRes.status, 422);

    const ghostSupRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptIT._id.toString(),
        supervisor: new mongoose.Types.ObjectId().toString(),
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(ghostSupRes.status, 404);
  });

  it('6. Circular organizational hierarchy prevention (both API and Mongoose schema)', async () => {
    asUser(adminUser);
    // Attempt to make rootUnit a child of its own child deptIT (rootUnit -> deptIT -> rootUnit)
    const circularApiRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${rootUnit._id}`, 'PUT', {
        parentUnit: deptIT._id.toString(),
      }),
      { params: Promise.resolve({ id: rootUnit._id.toString() }) }
    );
    assert.equal(circularApiRes.status, 422);

    // Direct schema-level check for self-parenting
    rootUnit.parentUnit = rootUnit._id;
    await assert.rejects(() => rootUnit.save(), /own parent/i);
  });

  it('7. Valid department transfers update User, sync arrays, and record AuditLog', async () => {
    asUser(adminUser);
    const res = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptHR._id.toString(),
        team: null,
        position: 'HR Analyst',
        changeType: 'department_transfer',
        reason: 'Cross-unit transfer',
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(res.status, 201);

    const updatedEmp = await User.findById(normalEmployee._id);
    assert.equal(updatedEmp.department.toString(), deptHR._id.toString());
    assert.equal(updatedEmp.team, null);
    assert.equal(updatedEmp.position, 'HR Analyst');

    const oldTeam = await Team.findById(teamDev._id);
    assert.equal(oldTeam.members.some((m) => m.toString() === normalEmployee._id.toString()), false);
    const newDept = await Department.findById(deptHR._id);
    assert.equal(newDept.employees.some((e) => e.toString() === normalEmployee._id.toString()), true);
  });

  it('8. Historical assignment preservation and immutability', async () => {
    asUser(adminUser);
    // Transfer 1 -> IT
    await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptIT._id.toString(),
        position: 'Junior Dev',
        changeType: 'initial',
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );

    // Transfer 2 -> HR
    await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptHR._id.toString(),
        team: null,
        position: 'HR Specialist',
        changeType: 'department_transfer',
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );

    const historyRes = await getAssignmentsGet(
      new Request(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(historyRes.status, 200);
    const { assignments } = await historyRes.json();
    assert.equal(assignments.length, 2);
    assert.equal(assignments.filter((a) => a.isCurrent).length, 1);
    assert.equal(assignments.filter((a) => !a.isCurrent).length, 1);

    // Deleting or rewriting historical assignment is rejected
    const historical = assignments.find((a) => !a.isCurrent);
    await assert.rejects(() => EmploymentAssignment.deleteOne({ _id: historical._id }), /cannot be deleted/i);
    await assert.rejects(
      () => EmploymentAssignment.findOneAndUpdate({ _id: historical._id }, { $set: { position: 'Tampered' } }),
      /immutable/i
    );
  });

  it('9. Invalid team membership rejection (cross-department or duplicate/missing members)', async () => {
    asUser(adminUser);
    // Employee in deptIT cannot be added to a team under deptHR
    const hrTeamRes = await createTeamPost(
      makeJsonReq('http://localhost/api/admin/teams', 'POST', {
        name: 'HR Ops',
        code: 'HROPS',
        department: deptHR._id.toString(),
        members: [normalEmployee._id.toString()],
      })
    );
    assert.equal(hrTeamRes.status, 422);

    // Assigning employee to a team in a different department via transfer fails
    const badTransfer = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptHR._id.toString(),
        team: teamDev._id.toString(), // belongs to deptIT!
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(badTransfer.status, 422);
  });

  it('10. Unauthorized organizational changes are blocked (403)', async () => {
    asUser(normalEmployee);
    const deptRes = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'Rogue Unit',
        code: 'ROGUE',
      })
    );
    assert.equal(deptRes.status, 403);

    const teamRes = await createTeamPost(
      makeJsonReq('http://localhost/api/admin/teams', 'POST', {
        name: 'Rogue Team',
        code: 'RTEAM',
        department: deptIT._id.toString(),
      })
    );
    assert.equal(teamRes.status, 403);

    const transferRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptHR._id.toString(),
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(transferRes.status, 403);
  });

  it('11. Audit record creation and sensitive-field stripping', async () => {
    asUser(adminUser);
    const created = await AuditLog.create({
      actor: adminUser._id,
      actorRole: 'admin',
      action: 'USER_UPDATED',
      targetEntity: 'User',
      targetId: normalEmployee._id,
      summary: 'Updated test record',
      changes: {
        position: 'Senior Dev',
        password: 'SecretShouldBeStripped',
        tokenVersion: 99,
      },
    });
    assert.equal(created.changes.position, 'Senior Dev');
    assert.equal(created.changes.password, undefined);
    assert.equal(created.changes.tokenVersion, undefined);

    const logsRes = await getAuditLogsGet(new Request('http://localhost/api/admin/audit-logs?action=USER_UPDATED'));
    assert.equal(logsRes.status, 200);
    const logsData = await logsRes.json();
    assert.equal(logsData.logs.length, 1);

    // Non-admins cannot read audit logs
    asUser(normalEmployee);
    const forbiddenLogs = await getAuditLogsGet(new Request('http://localhost/api/admin/audit-logs'));
    assert.equal(forbiddenLogs.status, 403);
  });

  it('12. Audit record modification and deletion protection', async () => {
    const log = await AuditLog.create({
      actor: adminUser._id,
      actorRole: 'admin',
      action: 'DEPARTMENT_CREATED',
      targetEntity: 'Department',
      targetId: deptIT._id,
      summary: 'Immutable check',
    });

    await assert.rejects(
      () => AuditLog.findOneAndUpdate({ _id: log._id }, { $set: { summary: 'Tampered' } }),
      /immutable/i
    );
    await assert.rejects(() => AuditLog.deleteOne({ _id: log._id }), /immutable/i);
    await assert.rejects(() => AuditLog.deleteMany({}), /immutable/i);
  });

  it('13. Pagination and filtering on /api/admin/employees', async () => {
    asUser(adminUser);
    const res = await listEmployeesGet(
      new Request(`http://localhost/api/admin/employees?department=${deptIT._id}&employeeCategory=technical&page=1&limit=1`)
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.employees.length, 1);
    assert.equal(data.employees[0].email, 'emp.p2@test.local');
    assert.equal(data.pagination.totalEmployees, 1);
  });

  it('14. Existing authentication compatibility after Phase 02 changes', async () => {
    const authRes = await authorize({
      email: 'emp.p2@test.local',
      password: 'Password1!',
      role: 'employee',
    });
    assert.equal(authRes.email, 'emp.p2@test.local');
    assert.equal(authRes.role, 'employee');
  });

  it('15. Legacy document compatibility (raw doc missing new fields authenticates and migrates cleanly)', async () => {
    const legacyId = new mongoose.Types.ObjectId();
    const bcrypt = (await import('bcryptjs')).default;
    const hash = await bcrypt.hash('LegacyPass1!', 10);

    // Insert raw legacy document bypassing Mongoose defaults
    await mongoose.connection.collection('users').insertOne({
      _id: legacyId,
      firstName: 'Legacy',
      lastName: 'User',
      email: 'legacy@test.local',
      password: hash,
      role: 'employee',
      department: deptIT._id,
      isActive: true,
      permissions: ['evaluate_self'],
    });

    // Existing legacy user can still log in before migration
    const authRes = await authorize({
      email: 'legacy@test.local',
      password: 'LegacyPass1!',
      role: 'employee',
    });
    assert.equal(authRes.email, 'legacy@test.local');

    // Run migration and confirm legacy password hash was preserved untouched
    const migReport = await runPhase02Migration({ dryRun: false });
    assert.ok(migReport.usersUpdated >= 1);
    const afterDoc = await User.findById(legacyId);
    assert.equal(afterDoc.password, hash);
    assert.equal(afterDoc.employmentStatus, 'active');
  });

  it('16. Migration dry-run behavior makes zero database writes', async () => {
    const dryReport = await runPhase02Migration({ dryRun: true });
    assert.equal(dryReport.dryRun, true);
    assert.ok(dryReport.assignmentsCreated >= 1);

    const assignmentsAfterDry = await EmploymentAssignment.countDocuments({});
    assert.equal(assignmentsAfterDry, 0);
  });

  it('17. Migration idempotency (repeated --apply runs produce zero duplicate assignments)', async () => {
    const first = await runPhase02Migration({ dryRun: false });
    assert.ok(first.assignmentsCreated >= 1);
    const countAfterFirst = await EmploymentAssignment.countDocuments({});

    const second = await runPhase02Migration({ dryRun: false });
    assert.equal(second.assignmentsCreated, 0);
    assert.equal(second.usersUpdated, 0);
    assert.equal(await EmploymentAssignment.countDocuments({}), countAfterFirst);
  });

  it('18. Data integrity after failed transfer operation (original User/Dept/History unchanged)', async () => {
    asUser(adminUser);
    const beforeAssignments = await EmploymentAssignment.countDocuments({ employee: normalEmployee._id });

    // Attempt transfer with invalid team (belongs to deptIT while transferring to deptHR)
    const failRes = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${normalEmployee._id}/assignments`, 'POST', {
        department: deptHR._id.toString(),
        team: teamDev._id.toString(),
      }),
      { params: Promise.resolve({ id: normalEmployee._id.toString() }) }
    );
    assert.equal(failRes.status, 422);

    const userAfter = await User.findById(normalEmployee._id);
    assert.equal(userAfter.department.toString(), deptIT._id.toString());
    assert.equal(userAfter.team.toString(), teamDev._id.toString());
    assert.equal(await EmploymentAssignment.countDocuments({ employee: normalEmployee._id }), beforeAssignments);
  });
});
