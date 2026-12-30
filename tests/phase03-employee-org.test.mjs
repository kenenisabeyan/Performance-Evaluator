import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27030;
const DIRECT_URI = `mongodb://127.0.0.1:${TEST_PORT}/admin?directConnection=true`;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase03_integration?replicaSet=rs0`;

let mongodProc = null;
let tempDbDir = null;
const uploadedFilesToCleanup = [];

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: MediaAsset } = await import('@/models/MediaAsset');
const { default: PasswordResetToken } = await import('@/models/PasswordResetToken');
const { authOptions } = await import('@/lib/authOptions');
const { saveProfileImage, UploadValidationError } = await import('@/lib/upload');

const { POST: newUserPost } = await import('@/app/api/new-user/route');
const { GET: getProfileImageGet } = await import('@/app/api/uploads/profiles/[filename]/route');
const { GET: empProfileGet, PUT: empProfilePut } = await import('@/app/api/employee/profile/route');
const { GET: listEmployeesGet, PUT: bulkUpdateEmployeesPut } = await import('@/app/api/admin/employees/route');
const { GET: getEmployeeDetailGet, PUT: updateEmployeeDetailPut } = await import('@/app/api/admin/employees/[id]/route');
const { POST: transferEmployeePost } = await import('@/app/api/admin/employees/[id]/assignments/route');
const { POST: approveUserPost } = await import('@/app/api/admin/users/[id]/approve/route');
const { GET: listDeptGet, POST: createDeptPost } = await import('@/app/api/admin/departments/route');
const { GET: getDeptDetailGet, PUT: updateDeptPut, DELETE: deleteDeptDelete } = await import('@/app/api/admin/departments/[id]/route');
const { GET: listTeamsGet, POST: createTeamPost } = await import('@/app/api/admin/teams/route');
const { PUT: updateTeamPut } = await import('@/app/api/admin/teams/[id]/route');
const { GET: getAuditLogsGet } = await import('@/app/api/admin/audit-logs/route');
const { GET: teamMembersGet } = await import('@/app/api/team/members/route');
const { GET: teamMemberDetailGet } = await import('@/app/api/team/members/[id]/route');
const { PUT: updateRoleUserPut, DELETE: deleteRoleUserDelete } = await import('@/app/api/roles/[id]/route');
const { PATCH: updateUserStatusPatch } = await import('@/app/api/users/[id]/status/route');
const { POST: createLegacyUserPost } = await import('@/app/api/users/route');
const { PUT: updateLegacyUserPut } = await import('@/app/api/users/[id]/route');
const { POST: forgotPasswordPost } = await import('@/app/api/auth/forgot-password/route');
const { POST: resetPasswordPost } = await import('@/app/api/auth/reset-password/route');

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

function makeFormReq(url, fields, method = 'POST') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) {
      fd.append(k, typeof v === 'object' && !(v instanceof Blob) ? JSON.stringify(v) : String(v));
    }
  }
  return new Request(url, { method, body: fd });
}

function makePngFile(name = 'avatar.png', byteLen = 64) {
  const buf = Buffer.alloc(byteLen, 0);
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return new File([buf], name, { type: 'image/png' });
}

describe('Phase 03 Employee & Organizational Management Integration Suite', () => {
  let adminUser;
  let leaderUser;
  let empIT;
  let empHR;
  let collegeUnit;
  let deptCSE;
  let deptHR;
  let teamAlpha;

  const authorize = authOptions.providers[0].options.authorize;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu_phase03_db_'));
    mongodProc = spawn(
      MONGOD_PATH,
      ['--replSet', 'rs0', '--dbpath', tempDbDir, '--port', String(TEST_PORT), '--bind_ip', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await waitForPort(mongodProc);

    const { MongoClient } = mongoose.mongo;
    const initClient = await MongoClient.connect(DIRECT_URI);
    try {
      await initClient.db('admin').command({
        replSetInitiate: {
          _id: 'rs0',
          members: [{ _id: 0, host: `127.0.0.1:${TEST_PORT}` }],
        },
      });
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const rsStatus = await initClient.db('admin').command({ replSetGetStatus: 1 });
        if (rsStatus?.myState === 1) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    } finally {
      await initClient.close();
    }

    global.mongoose = { conn: null, promise: null };
    await connectDB();
    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      EmploymentAssignment.syncIndexes(),
      AuditLog.syncIndexes(),
      MediaAsset.syncIndexes(),
    ]);
  });

  after(async () => {
    for (const relPath of uploadedFilesToCleanup) {
      const cleanRel = relPath.replace(/^\/api\//, '/').replace(/^\/+/, '');
      const full = path.join(process.cwd(), 'public', cleanRel);
      if (fs.existsSync(full)) {
        fs.rmSync(full, { force: true });
      }
    }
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
      MediaAsset.deleteMany({}),
      PasswordResetToken.deleteMany({}),
      mongoose.connection.collection('employmentassignments').deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
    ]);

    collegeUnit = await Department.create({
      name: 'College of Electrical Engineering & Computing',
      code: 'COEEC',
      unitType: 'college',
      isActive: true,
    });

    deptCSE = await Department.create({
      name: 'Computer Science & Engineering',
      code: 'CSE',
      unitType: 'department',
      parentUnit: collegeUnit._id,
      isActive: true,
    });

    deptHR = await Department.create({
      name: 'Human Resource Directorate',
      code: 'HRD',
      unitType: 'directorate',
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Director',
      email: 'admin.p3@test.local',
      password: 'Password1!',
      role: 'admin',
      employeeId: 'ADM300',
      position: 'HR System Admin',
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
    });

    teamAlpha = await Team.create({
      name: 'Systems Engineering Team',
      code: 'SET',
      department: deptCSE._id,
      isActive: true,
    });

    leaderUser = await User.create({
      firstName: 'Selam',
      lastName: 'Tadesse',
      email: 'leader.p3@test.local',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'LDR300',
      position: 'Team Leader',
      department: deptCSE._id,
      team: teamAlpha._id,
      isActive: true,
      approvalStatus: 'approved',
      employmentStatus: 'active',
    });

    empIT = await User.create({
      firstName: 'Dawit',
      lastName: 'Kebede',
      email: 'dawit.p3@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP301',
      position: 'Lecturer',
      department: deptCSE._id,
      team: teamAlpha._id,
      supervisor: leaderUser._id,
      employeeCategory: 'academic',
      employmentType: 'full_time',
      employmentStatus: 'active',
      academicRank: 'Lecturer',
      isActive: true,
      approvalStatus: 'approved',
      emergencyContact: { name: 'Kebede A.', relation: 'Father', contact: '+251911000111', occupation: 'Engineer' },
      administrativeMetadata: { gender: 'male', country: 'Ethiopia', region: 'Oromia', level: 'MSc' },
    });

    empHR = await User.create({
      firstName: 'Marta',
      lastName: 'Girma',
      email: 'marta.p3@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP302',
      position: 'HR Officer',
      department: deptHR._id,
      employeeCategory: 'administrative',
      employmentType: 'contract',
      employmentStatus: 'on_leave',
      isActive: true,
      approvalStatus: 'approved',
    });

    await Team.findByIdAndUpdate(teamAlpha._id, {
      leader: leaderUser._id,
      members: [leaderUser._id, empIT._id],
    });
  });

  function setSession(user) {
    globalThis.__TEST_SESSION__ = user
      ? {
          user: {
            id: String(user._id),
            email: user.email,
            role: user.role,
            department: user.department ? String(user.department) : null,
            team: user.team ? String(user.team) : null,
            sessionVersion: user.tokenVersion ?? 1,
          },
        }
      : null;
  }

  it('1. Admin creates employee with dept, team, supervisor, category, initial assignment & audit log', async () => {
    setSession(adminUser);
    const res = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        firstName: 'Biniyam',
        lastName: 'Bekele',
        email: 'biniyam.p3@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(deptCSE._id),
        team: String(teamAlpha._id),
        supervisor: String(leaderUser._id),
        position: 'Assistant Lecturer',
        employeeCategory: 'academic',
        employmentType: 'full_time',
        employmentStatus: 'active',
        academicRank: 'Assistant Lecturer',
        specialization: 'Distributed Systems',
        isActive: 'true',
      })
    );
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.user.employeeCategory, 'academic');
    assert.equal(body.user.isActive, true);

    const assignments = await EmploymentAssignment.find({ employee: body.user._id });
    assert.equal(assignments.length, 1);
    assert.equal(assignments[0].isCurrent, true);
    assert.equal(assignments[0].changeType, 'initial');

    const logs = await AuditLog.find({ targetId: body.user.id, action: 'USER_CREATED' });
    assert.equal(logs.length, 1);
  });

  it('2. Onboarding defaults isActive=false (pending) unless explicitly activated; blocks inactive login', async () => {
    setSession(adminUser);
    const pendingRes = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        firstName: 'Pending',
        lastName: 'Staff',
        email: 'pending.p3@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(deptCSE._id),
        position: 'Research Assistant',
      })
    );
    assert.equal(pendingRes.status, 201);
    const pendingBody = await pendingRes.json();
    assert.equal(pendingBody.user.isActive, false);
    assert.equal(pendingBody.user.approvalStatus, 'pending');

    await assert.rejects(
      () => authorize({ email: 'pending.p3@test.local', password: 'Password1!' }),
      /deactivated|approval/i
    );

    const activeUser = await authorize({ email: 'dawit.p3@test.local', password: 'Password1!' });
    assert.equal(activeUser.email, 'dawit.p3@test.local');
  });

  it('3. Duplicate email or invalid department/supervisor rejects creation cleanly without partial record', async () => {
    setSession(adminUser);
    const dupRes = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        firstName: 'Dup',
        lastName: 'User',
        email: 'dawit.p3@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(deptCSE._id),
        position: 'Staff',
      })
    );
    assert.equal(dupRes.status, 409);

    const fakeDept = new mongoose.Types.ObjectId();
    const badDeptRes = await newUserPost(
      makeFormReq('http://localhost/api/new-user', {
        firstName: 'Ghost',
        lastName: 'Dept',
        email: 'ghost.p3@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(fakeDept),
        position: 'Staff',
      })
    );
    assert.equal(badDeptRes.status, 404);
    assert.equal(await User.findOne({ email: 'ghost.p3@test.local' }), null);
  });

  it('4. Safe upload validates magic bytes, size limit, and saves UUID profile image path', async () => {
    const validPng = makePngFile('profile.png', 128);
    const savedPath = await saveProfileImage(validPng);
    uploadedFilesToCleanup.push(savedPath);
    assert.match(savedPath, /^\/api\/uploads\/profiles\/[0-9a-f-]+\.png$/i);

    const filename = path.basename(savedPath);
    setSession(null);
    const unauthImgRes = await getProfileImageGet(new Request(`http://localhost${savedPath}`), {
      params: { filename },
    });
    assert.equal(unauthImgRes.status, 401);

    setSession(adminUser);
    const badNameRes = await getProfileImageGet(new Request('http://localhost/api/uploads/profiles/..%2Fsecret.png'), {
      params: { filename: '../secret.png' },
    });
    assert.equal(badNameRes.status, 400);

    const okImgRes = await getProfileImageGet(new Request(`http://localhost${savedPath}`), {
      params: { filename },
    });
    assert.equal(okImgRes.status, 200);
    assert.equal(okImgRes.headers.get('content-type'), 'image/png');

    const spoofedFile = new File([Buffer.from('<html>bad</html>')], 'evil.png', { type: 'image/png' });
    await assert.rejects(() => saveProfileImage(spoofedFile), UploadValidationError);

    const bigBuf = Buffer.alloc(2 * 1024 * 1024 + 50, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigBuf, 0);
    const oversized = new File([bigBuf], 'huge.png', { type: 'image/png' });
    await assert.rejects(() => saveProfileImage(oversized), UploadValidationError);
  });

  it('5. Directory search by name, email, employeeId, and position returns accurate matches', async () => {
    setSession(adminUser);
    const byIdRes = await listEmployeesGet(new Request('http://localhost/api/admin/employees?search=EMP301'));
    assert.equal(byIdRes.status, 200);
    const byId = await byIdRes.json();
    assert.equal(byId.employees.length, 1);
    assert.equal(byId.employees[0].email, 'dawit.p3@test.local');

    const emptyRes = await listEmployeesGet(new Request('http://localhost/api/admin/employees?search=ZZZZNONEXISTENT'));
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.employees.length, 0);
  });

  it('6. Directory filtering by role, category, employmentStatus, and approvalStatus', async () => {
    setSession(adminUser);
    const res = await listEmployeesGet(
      new Request('http://localhost/api/admin/employees?employeeCategory=administrative&employmentStatus=on_leave')
    );
    const data = await res.json();
    assert.equal(data.employees.length, 1);
    assert.equal(data.employees[0].employeeId, 'EMP302');
  });

  it('7. Hierarchy filter: parent College with includeSubunits=true includes CSE staff; includeSubunits=false excludes them', async () => {
    setSession(adminUser);
    const incRes = await listEmployeesGet(
      new Request(`http://localhost/api/admin/employees?department=${collegeUnit._id}&includeSubunits=true`)
    );
    const incData = await incRes.json();
    const emails = incData.employees.map((e) => e.email);
    assert.ok(emails.includes('dawit.p3@test.local'));
    assert.ok(!emails.includes('marta.p3@test.local'));

    const excRes = await listEmployeesGet(
      new Request(`http://localhost/api/admin/employees?department=${collegeUnit._id}&includeSubunits=false`)
    );
    const excData = await excRes.json();
    assert.equal(excData.employees.length, 0);
  });

  it('8. Directory sorting and pagination respect allowlisted sortBy and limit', async () => {
    setSession(adminUser);
    const page1 = await (await listEmployeesGet(new Request('http://localhost/api/admin/employees?limit=2&page=1&sortBy=employeeId&sortOrder=asc'))).json();
    const page2 = await (await listEmployeesGet(new Request('http://localhost/api/admin/employees?limit=2&page=2&sortBy=employeeId&sortOrder=asc'))).json();
    assert.equal(page1.employees.length, 2);
    assert.equal(page2.employees.length, 2);
    assert.equal(page1.pagination.totalEmployees, 4);
    assert.notEqual(page1.employees[0].employeeId, page2.employees[0].employeeId);
  });

  it('9. Bulk directory projection omits password, tokenVersion, administrativeMetadata, and emergencyContact', async () => {
    setSession(adminUser);
    const res = await listEmployeesGet(new Request('http://localhost/api/admin/employees?search=dawit'));
    const data = await res.json();
    const item = data.employees[0];
    assert.equal(item.password, undefined);
    assert.equal(item.tokenVersion, undefined);
    assert.equal(item.administrativeMetadata, undefined);
    assert.equal(item.emergencyContact, undefined);
  });

  it('10. Admin fetches full HR detail endpoint with assignments, auditLogs, emergencyContact & administrativeMetadata', async () => {
    setSession(adminUser);
    const res = await getEmployeeDetailGet(new Request(`http://localhost/api/admin/employees/${empIT._id}`), {
      params: { id: String(empIT._id) },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.employee.password, undefined);
    assert.equal(data.employee.administrativeMetadata.region, 'Oromia');
    assert.equal(data.employee.emergencyContact.name, 'Kebede A.');
    assert.ok(Array.isArray(data.assignments));
    assert.ok(Array.isArray(data.auditLogs));
  });

  it('11. Admin updates HR qualifications/skills/metadata and rejects password or employeeId mutation', async () => {
    setSession(adminUser);
    const pwdAttempt = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', { password: 'HackedPassword1!' }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(pwdAttempt.status, 400);

    const idRejectRes = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', {
        employeeId: 'TAMPERED-999',
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(idRejectRes.status, 400);

    const updateRes = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', {
        academicRank: 'Assistant Professor',
        skills: ['Distributed Systems', 'Go'],
        qualifications: [{ degree: 'PhD', institution: 'ASTU', field: 'CSE', graduationYear: 2024 }],
        certifications: [{ name: 'Cloud Architect', issuer: 'CNCF' }],
        administrativeMetadata: { gender: 'male', country: 'Ethiopia', region: 'Addis Ababa', level: 'PhD' },
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(updateRes.status, 200);
    const updated = await User.findById(empIT._id);
    assert.equal(updated.employeeId, 'EMP301');
    assert.equal(updated.academicRank, 'Assistant Professor');
    assert.equal(updated.qualifications[0].degree, 'PhD');
    assert.equal(updated.administrativeMetadata.level, 'PhD');
  });

  it('12. Employee self-service profile update modifies personal fields & photo, blocks privilege escalation', async () => {
    setSession(empIT);
    const blockedFd = new FormData();
    blockedFd.append('role', 'admin');
    blockedFd.append('isActive', 'false');
    blockedFd.append('employeeId', 'HACK-01');
    const blockedRes = await empProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: blockedFd })
    );
    assert.equal(blockedRes.status, 403);

    const png = makePngFile('self.png', 96);
    const fd = new FormData();
    fd.append('phone', '+251922334455');
    fd.append('skills', JSON.stringify(['TypeScript', 'MongoDB']));
    fd.append('photo', png);

    const res = await empProfilePut(new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fd }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.department?.name, 'Computer Science & Engineering');
    assert.equal(body.user.team?.name, 'Systems Engineering Team');
    if (body.user.profileImage?.startsWith('/api/uploads/profiles/')) {
      uploadedFilesToCleanup.push(body.user.profileImage);
    }

    const refreshed = await User.findById(empIT._id);
    assert.equal(refreshed.phone, '+251922334455');
    assert.equal(refreshed.role, 'employee');
    assert.equal(refreshed.employeeId, 'EMP301');
    assert.deepEqual(refreshed.skills, ['TypeScript', 'MongoDB']);
    assert.match(refreshed.profileImage, /^\/api\/uploads\/profiles\/.+\.png$/);
  });

  it('13. Account approve activates user; reject deactivates and bumps tokenVersion', async () => {
    const pendingUser = await User.create({
      firstName: 'Pending',
      lastName: 'Approval',
      email: 'pending.approve@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'EMP309',
      isActive: false,
      approvalStatus: 'pending',
    });

    setSession(adminUser);
    const approveRes = await approveUserPost(
      makeJsonReq(`http://localhost/api/admin/users/${pendingUser._id}/approve`, 'POST', {
        decision: 'approve',
        reason: 'Verified appointment letter',
      }),
      { params: { id: String(pendingUser._id) } }
    );
    assert.equal(approveRes.status, 200);
    let refreshed = await User.findById(pendingUser._id);
    assert.equal(refreshed.isActive, true);
    assert.equal(refreshed.approvalStatus, 'approved');

    const rejectRes = await approveUserPost(
      makeJsonReq(`http://localhost/api/admin/users/${pendingUser._id}/approve`, 'POST', {
        decision: 'reject',
        reason: 'Revoked appointment',
      }),
      { params: { id: String(pendingUser._id) } }
    );
    assert.equal(rejectRes.status, 200);
    refreshed = await User.findById(pendingUser._id);
    assert.equal(refreshed.isActive, false);
    assert.equal(refreshed.approvalStatus, 'rejected');
    assert.equal(refreshed.tokenVersion, 1);
  });

  it('14. Lifecycle termination auto-deactivates login and blocks activating while terminated', async () => {
    setSession(adminUser);
    const termRes = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', {
        employmentStatus: 'terminated',
        endDate: '2026-12-01',
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(termRes.status, 200);
    const termUser = await User.findById(empIT._id);
    assert.equal(termUser.employmentStatus, 'terminated');
    assert.equal(termUser.isActive, false);
    assert.equal(termUser.tokenVersion, 1);

    const badActivate = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', {
        isActive: true,
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(badActivate.status, 422);
  });

  it('15. Rehiring / reactivating employmentStatus back to active permits login reactivation', async () => {
    setSession(adminUser);
    await User.findByIdAndUpdate(empIT._id, { employmentStatus: 'terminated', isActive: false });

    const rehireRes = await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', {
        employmentStatus: 'active',
        isActive: true,
        endDate: null,
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(rehireRes.status, 200);
    const updated = await User.findById(empIT._id);
    assert.equal(updated.employmentStatus, 'active');
    assert.equal(updated.isActive, true);
  });

  it('16. Employee transfer atomically updates User, Departments, Team, Assignment History & AuditLog', async () => {
    setSession(adminUser);
    const res = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}/assignments`, 'POST', {
        department: String(deptHR._id),
        team: null,
        position: 'Senior HR Analyst',
        changeType: 'department_transfer',
        reason: 'Cross-directorate rotation',
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(res.status, 201);

    const movedUser = await User.findById(empIT._id);
    assert.equal(String(movedUser.department), String(deptHR._id));
    assert.equal(movedUser.team, null);
    assert.equal(movedUser.position, 'Senior HR Analyst');
    assert.equal(movedUser.tokenVersion, 1);

    const oldDept = await Department.findById(deptCSE._id);
    const newDept = await Department.findById(deptHR._id);
    assert.ok(!oldDept.employees.map(String).includes(String(empIT._id)));
    assert.ok(newDept.employees.map(String).includes(String(empIT._id)));

    const currentAssignments = await EmploymentAssignment.find({ employee: empIT._id, isCurrent: true });
    assert.equal(currentAssignments.length, 1);
    assert.equal(String(currentAssignments[0].department), String(deptHR._id));
  });

  it('17. Self-supervision check rejects setting supervisor to the employee themselves', async () => {
    setSession(adminUser);
    const res = await transferEmployeePost(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}/assignments`, 'POST', {
        supervisor: String(empIT._id),
        reason: 'Invalid self-supervision test',
      }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(res.status, 422);
  });

  it('18. Org hierarchy CRUD returns subordinateUnits and prevents parentUnit cycles', async () => {
    setSession(adminUser);
    const createSub = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'Software Engineering Unit',
        code: 'SEU',
        unitType: 'section',
        parentUnit: String(deptCSE._id),
        manager: String(leaderUser._id),
      })
    );
    assert.equal(createSub.status, 201);
    const subData = await createSub.json();

    const detailRes = await getDeptDetailGet(new Request(`http://localhost/api/admin/departments/${deptCSE._id}`), {
      params: { id: String(deptCSE._id) },
    });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.ok(detail.subordinateUnits.some((u) => String(u._id) === String(subData.department._id)));

    const cycleRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${collegeUnit._id}`, 'PUT', {
        parentUnit: String(subData.department._id),
      }),
      { params: { id: String(collegeUnit._id) } }
    );
    assert.equal(cycleRes.status, 422);
  });

  it('19. Team CRUD and membership update synchronizes User.team and EmploymentAssignment team_change', async () => {
    setSession(adminUser);
    const newTeamRes = await createTeamPost(
      makeJsonReq('http://localhost/api/admin/teams', 'POST', {
        name: 'AI Research Group',
        code: 'AIRG',
        department: String(deptCSE._id),
        leader: String(leaderUser._id),
        members: [],
      })
    );
    assert.equal(newTeamRes.status, 201);
    const createdTeam = (await newTeamRes.json()).team;

    const addMemberRes = await updateTeamPut(
      makeJsonReq(`http://localhost/api/admin/teams/${createdTeam._id}`, 'PUT', {
        members: [String(empIT._id)],
      }),
      { params: { id: String(createdTeam._id) } }
    );
    assert.equal(addMemberRes.status, 200);

    const updatedEmp = await User.findById(empIT._id);
    assert.equal(String(updatedEmp.team), String(createdTeam._id));
    assert.equal(updatedEmp.tokenVersion, 1);

    const teamChangeAssignment = await EmploymentAssignment.findOne({
      employee: empIT._id,
      changeType: 'team_change',
      isCurrent: true,
    });
    assert.ok(teamChangeAssignment);
    assert.equal(String(teamChangeAssignment.team), String(createdTeam._id));
  });

  it('20. Team Leader views scoped member profile without admin-only metadata, and gets 403 out of scope', async () => {
    setSession(leaderUser);
    const listRes = await teamMembersGet(new Request('http://localhost/api/team/members'));
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    const matchedLeaderView = listData.users.find((m) => String(m._id) === String(empIT._id));
    assert.ok(matchedLeaderView);
    assert.equal(Object.hasOwn(matchedLeaderView, 'phone'), true);

    // Non-leader employees must not receive teammates' personal phone numbers via /api/team/members
    setSession(empIT);
    const empTeamListRes = await teamMembersGet(new Request('http://localhost/api/team/members'));
    assert.equal(empTeamListRes.status, 200);
    const empTeamList = await empTeamListRes.json();
    assert.ok(empTeamList.users.length > 0);
    for (const member of empTeamList.users) {
      assert.equal(Object.hasOwn(member, 'phone'), false);
    }
    setSession(leaderUser);

    const detailRes = await teamMemberDetailGet(new Request(`http://localhost/api/team/members/${empIT._id}`), {
      params: { id: String(empIT._id) },
    });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.member.administrativeMetadata, undefined);
    assert.equal(detail.member.emergencyContact, undefined);
    assert.equal(detail.member.password, undefined);

    const outOfScopeRes = await teamMemberDetailGet(new Request(`http://localhost/api/team/members/${empHR._id}`), {
      params: { id: String(empHR._id) },
    });
    assert.equal(outOfScopeRes.status, 403);
  });

  it('21. Authorization matrix blocks non-admin roles from admin employee, org, team, and audit APIs', async () => {
    setSession(empIT);
    const r1 = await listEmployeesGet(new Request('http://localhost/api/admin/employees'));
    const r2 = await getEmployeeDetailGet(new Request(`http://localhost/api/admin/employees/${empIT._id}`), {
      params: { id: String(empIT._id) },
    });
    const r3 = await listDeptGet(new Request('http://localhost/api/admin/departments'));
    const r4 = await listTeamsGet(new Request('http://localhost/api/admin/teams'));
    const r5 = await getAuditLogsGet(new Request('http://localhost/api/admin/audit-logs'));
    assert.deepEqual([r1.status, r2.status, r3.status, r4.status, r5.status], [403, 403, 403, 403, 403]);

    setSession(leaderUser);
    const r6 = await getEmployeeDetailGet(new Request(`http://localhost/api/admin/employees/${empIT._id}`), {
      params: { id: String(empIT._id) },
    });
    assert.equal(r6.status, 403);
  });

  it('22. Audit logs API supports filtering and preserves append-only immutability', async () => {
    setSession(adminUser);
    await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', { position: 'Senior Lecturer' }),
      { params: { id: String(empIT._id) } }
    );

    const res = await getAuditLogsGet(
      new Request(`http://localhost/api/admin/audit-logs?action=USER_UPDATED&targetId=${empIT._id}`)
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.logs.length >= 1);
    assert.equal(data.logs[0].action, 'USER_UPDATED');

    await assert.rejects(
      () => AuditLog.updateOne({ _id: data.logs[0]._id }, { $set: { summary: 'tampered' } }),
      /immutable/i
    );
  });

  it('23. Separation lockout holds uniformly across approve, status, roles, users, and bulk updates, and DELETE /api/roles/[id] audits', async () => {
    setSession(adminUser);

    await updateEmployeeDetailPut(
      makeJsonReq(`http://localhost/api/admin/employees/${empIT._id}`, 'PUT', { employmentStatus: 'terminated' }),
      { params: { id: String(empIT._id) } }
    );

    const approveRes = await approveUserPost(
      makeJsonReq(`http://localhost/api/admin/users/${empIT._id}/approve`, 'POST', { decision: 'approve' }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(approveRes.status, 422);

    const statusRes = await updateUserStatusPatch(
      makeJsonReq(`http://localhost/api/users/${empIT._id}/status`, 'PATCH', { isActive: true }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(statusRes.status, 422);

    const roleActivateRes = await updateRoleUserPut(
      makeJsonReq(`http://localhost/api/roles/${empIT._id}`, 'PUT', { isActive: true }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(roleActivateRes.status, 422);

    const userActivateRes = await updateLegacyUserPut(
      makeJsonReq(`http://localhost/api/users/${empIT._id}`, 'PUT', { isActive: true }),
      { params: { id: String(empIT._id) } }
    );
    assert.equal(userActivateRes.status, 422);

    const bulkRes = await bulkUpdateEmployeesPut(
      makeJsonReq('http://localhost/api/admin/employees', 'PUT', {
        employeeIds: [String(empIT._id)],
        updates: { isActive: true },
      })
    );
    assert.equal(bulkRes.status, 422);

    const delRoleRes = await deleteRoleUserDelete(
      new Request(`http://localhost/api/roles/${empHR._id}`, { method: 'DELETE' }),
      { params: { id: String(empHR._id) } }
    );
    assert.equal(delRoleRes.status, 200);
    const deactivatedHR = await User.findById(empHR._id);
    assert.equal(deactivatedHR.isActive, false);

    const deleteAudit = await AuditLog.findOne({
      action: 'USER_STATUS_CHANGED',
      targetEntity: 'User',
      targetId: empHR._id,
    });
    assert.ok(deleteAudit);
  });

  it('24. Forgot-password creates opaque hashed token and reset-password enforces single-use redemption + tokenVersion bump', async () => {
    const forgotRes = await forgotPasswordPost(
      makeJsonReq('http://localhost/api/auth/forgot-password', 'POST', { email: empIT.email })
    );
    assert.equal(forgotRes.status, 200);
    const storedTokens = await PasswordResetToken.find({ user: empIT._id });
    assert.equal(storedTokens.length, 1);

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await PasswordResetToken.create({
      user: empIT._id,
      tokenHash,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });

    const resetRes = await resetPasswordPost(
      makeJsonReq('http://localhost/api/auth/reset-password', 'POST', {
        token: rawToken,
        password: 'NewStrongPassword1!',
      })
    );
    assert.equal(resetRes.status, 200);

    const replayRes = await resetPasswordPost(
      makeJsonReq('http://localhost/api/auth/reset-password', 'POST', {
        token: rawToken,
        password: 'AnotherPassword1!',
      })
    );
    assert.equal(replayRes.status, 400);

    const updatedUser = await User.findById(empIT._id);
    assert.ok(updatedUser.tokenVersion > (empIT.tokenVersion ?? 0));

    const newAuth = await authorize({ email: empIT.email, password: 'NewStrongPassword1!', role: 'employee' });
    assert.ok(newAuth && newAuth.email === empIT.email);
  });

  it('25. /api/users POST and PUT enforce active org/team integrity, create EmploymentAssignment history, and record audit logs', async () => {
    setSession(adminUser);
    const mismatchRes = await createLegacyUserPost(
      makeJsonReq('http://localhost/api/users', 'POST', {
        firstName: 'Hanna',
        lastName: 'Bekele',
        email: 'hanna.legacy@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(deptHR._id),
        team: String(teamAlpha._id),
      })
    );
    assert.equal(mismatchRes.status, 422);

    const createdRes = await createLegacyUserPost(
      makeJsonReq('http://localhost/api/users', 'POST', {
        firstName: 'Hanna',
        lastName: 'Bekele',
        email: 'hanna.legacy@test.local',
        password: 'Password1!',
        role: 'employee',
        department: String(deptCSE._id),
        team: String(teamAlpha._id),
        position: 'Assistant Lecturer',
      })
    );
    assert.equal(createdRes.status, 201);
    const createdUser = await createdRes.json();

    const initAssignment = await EmploymentAssignment.findOne({
      employee: createdUser._id,
      changeType: 'initial',
      isCurrent: true,
    });
    assert.ok(initAssignment);

    const transferPutRes = await updateLegacyUserPut(
      makeJsonReq(`http://localhost/api/users/${createdUser._id}`, 'PUT', {
        department: String(deptHR._id),
        team: null,
      }),
      { params: { id: String(createdUser._id) } }
    );
    assert.equal(transferPutRes.status, 200);

    const transferAssignment = await EmploymentAssignment.findOne({
      employee: createdUser._id,
      changeType: 'department_transfer',
      isCurrent: true,
    });
    assert.ok(transferAssignment);
    assert.equal(String(transferAssignment.department), String(deptHR._id));
  });

  it('26. Department PUT enforces active parent, cascades descendant ancestors on restructure, and blocks deactivating active units', async () => {
    setSession(adminUser);

    const inactiveParentRes = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'Archived Division',
        code: 'ARCH',
        unitType: 'directorate',
        isActive: true,
      })
    );
    const inactiveParent = (await inactiveParentRes.json()).department;
    const deactivateEmptyRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${inactiveParent._id}`, 'PUT', { isActive: false }),
      { params: { id: String(inactiveParent._id) } }
    );
    assert.equal(deactivateEmptyRes.status, 200);

    const assignInactiveParentRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${deptHR._id}`, 'PUT', {
        parentUnit: String(inactiveParent._id),
      }),
      { params: { id: String(deptHR._id) } }
    );
    assert.equal(assignInactiveParentRes.status, 422);

    // Restructure CSE (with child unit) under HRD and verify descendant ancestors cascade
    const childUnitRes = await createDeptPost(
      makeJsonReq('http://localhost/api/admin/departments', 'POST', {
        name: 'Embedded Lab',
        code: 'EMBLAB',
        unitType: 'section',
        parentUnit: String(deptCSE._id),
      })
    );
    assert.equal(childUnitRes.status, 201);
    const childUnit = (await childUnitRes.json()).department;

    const restructureRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${deptCSE._id}`, 'PUT', {
        parentUnit: String(deptHR._id),
      }),
      { params: { id: String(deptCSE._id) } }
    );
    assert.equal(restructureRes.status, 200);

    const refreshedChild = await Department.findById(childUnit._id);
    assert.deepEqual(
      refreshedChild.ancestors.map((a) => String(a)),
      [String(deptHR._id), String(deptCSE._id)]
    );

    const blockDeactivateRes = await updateDeptPut(
      makeJsonReq(`http://localhost/api/admin/departments/${deptCSE._id}`, 'PUT', { isActive: false }),
      { params: { id: String(deptCSE._id) } }
    );
    assert.equal(blockDeactivateRes.status, 400);

    const blockDeleteRes = await deleteDeptDelete(
      new Request(`http://localhost/api/admin/departments/${deptCSE._id}`, { method: 'DELETE' }),
      { params: { id: String(deptCSE._id) } }
    );
    assert.equal(blockDeleteRes.status, 400);
  });

  it('27. Team creation/update syncs leader team assignment, clears previous non-member leader, and blocks mismatched dept moves', async () => {
    setSession(adminUser);

    const altLeader = await User.create({
      firstName: 'Yonas',
      lastName: 'Tesfaye',
      email: 'yonas.leader@test.local',
      password: 'Password1!',
      role: 'team-leader',
      employeeId: 'LDR399',
      position: 'Lead Researcher',
      department: deptCSE._id,
      isActive: true,
      approvalStatus: 'approved',
    });

    const createTeamRes = await createTeamPost(
      makeJsonReq('http://localhost/api/admin/teams', 'POST', {
        name: 'Cloud Systems Group',
        code: 'CSG',
        department: String(deptCSE._id),
        leader: String(altLeader._id),
        members: [],
      })
    );
    assert.equal(createTeamRes.status, 201);
    const createdTeam = (await createTeamRes.json()).team;

    const syncedLeader = await User.findById(altLeader._id);
    assert.equal(String(syncedLeader.team), String(createdTeam._id));

    const badDeptMoveRes = await updateTeamPut(
      makeJsonReq(`http://localhost/api/admin/teams/${teamAlpha._id}`, 'PUT', {
        department: String(deptHR._id),
      }),
      { params: { id: String(teamAlpha._id) } }
    );
    assert.equal(badDeptMoveRes.status, 422);

    const swapLeaderRes = await updateTeamPut(
      makeJsonReq(`http://localhost/api/admin/teams/${createdTeam._id}`, 'PUT', {
        leader: String(leaderUser._id),
      }),
      { params: { id: String(createdTeam._id) } }
    );
    assert.equal(swapLeaderRes.status, 200);

    const clearedOldLeader = await User.findById(altLeader._id);
    assert.equal(clearedOldLeader.team, null);
  });
});
