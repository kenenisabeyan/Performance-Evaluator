import { describe, it, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import Task from '@/models/Task';
import Evaluation from '@/models/Evaluation';
import AuditLog from '@/models/AuditLog';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import PasswordResetToken from '@/models/PasswordResetToken';
import { authOptions } from '@/lib/authOptions';
import { resetRateLimits } from '@/lib/rateLimit';

import { POST as registerPost } from '@/app/api/auth/register/route';
import { POST as newUserPost } from '@/app/api/new-user/route';
import { POST as changePasswordPost } from '@/app/api/auth/change-password/route';
import { PUT as updateUserPut } from '@/app/api/users/[id]/route';
import { PUT as updateEmployeeProfilePut } from '@/app/api/employee/profile/route';
import { POST as approveUserPost } from '@/app/api/admin/users/[id]/approve/route';
import { GET as evaluationsGet, POST as evaluationsPost } from '@/app/api/evaluations/route';
import { POST as peerSubmitPost } from '@/app/api/peer-evaluation/submit/route';
import { POST as approveEvalPost } from '@/app/api/evaluations/[id]/approve/route';
import { GET as tasksGet, POST as tasksPost } from '@/app/api/tasks/route';
import { POST as generateReportPost } from '@/app/api/reports/generate-pdf/route';
import middleware from '@/middleware.js';

// Chainable Mongoose query mock helper
function makeQuery(resultOrFn) {
  const state = { selectArg: null, populateFields: [] };
  const q = {
    select(arg) {
      state.selectArg = arg;
      return q;
    },
    populate(field) {
      state.populateFields.push(field);
      return q;
    },
    sort() {
      return q;
    },
    skip() {
      return q;
    },
    limit() {
      return q;
    },
    then(resolve, reject) {
      try {
        const val = typeof resultOrFn === 'function' ? resultOrFn(state) : resultOrFn;
        Promise.resolve(val).then(resolve, reject);
      } catch (err) {
        Promise.reject(err).then(resolve, reject);
      }
    },
  };
  return q;
}

function runPreSaveHook(doc) {
  return doc.schema.s.hooks.execPre('save', doc, []);
}

function runPreFindOneAndUpdateHook(id, update) {
  const queryCtx = new mongoose.Query({}, {}, User, User.collection);
  queryCtx.setQuery({ _id: id });
  queryCtx.setUpdate(update);
  return User.schema.s.hooks.execPre('findOneAndUpdate', queryCtx, []);
}

function makeJsonRequest(url, method, body, headers = {}) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeFormRequest(url, fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  return new Request(url, { method: 'POST', body: fd });
}

describe('Phase 01 Security & Authentication Test Suite', () => {
  const store = {
    users: [],
    departments: [],
    teams: [],
    tasks: [],
    evaluations: [],
    resetTokens: [],
  };

  let adminUser;
  let leaderUser;
  let employeeUser;
  let peerUser;
  let otherTeamUser;
  let inactiveUser;
  let deptA;
  let teamA;
  let teamB;
  let fixturePasswordHash;

  const authorize = authOptions.providers[0].options.authorize;

  before(async () => {
    fixturePasswordHash = await bcrypt.hash('Password1!', 10);
  });

  beforeEach(async () => {
    resetRateLimits();
    globalThis.__TEST_SESSION__ = null;

    deptA = new Department({ _id: new mongoose.Types.ObjectId(), name: 'Test Dept', code: 'TD', isActive: true });
    teamA = new Team({ _id: new mongoose.Types.ObjectId(), name: 'Team Alpha', code: 'TA', department: deptA._id, isActive: true });
    teamB = new Team({ _id: new mongoose.Types.ObjectId(), name: 'Team Beta', code: 'TB', department: deptA._id, isActive: true });

    const mkUser = (overrides) => {
      const u = new User({
        _id: new mongoose.Types.ObjectId(),
        firstName: 'Test',
        lastName: 'User',
        password: fixturePasswordHash,
        role: 'employee',
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        permissions: ['evaluate_self', 'evaluate_peer'],
        ...overrides,
      });
      u.isNew = false;
      u.unmarkModified('password');
      return u;
    };

    adminUser = mkUser({
      email: 'admin@test.local',
      role: 'admin',
      employeeId: 'ADM900',
      permissions: ['manage_users', 'manage_departments', 'approve_results', 'view_reports'],
    });
    leaderUser = mkUser({
      email: 'leader@test.local',
      role: 'team-leader',
      department: deptA._id,
      team: teamA._id,
      employeeId: 'TL900',
      permissions: ['create_task', 'edit_task', 'evaluate_peer', 'evaluate_self', 'view_reports'],
    });
    employeeUser = mkUser({
      email: 'emp1@test.local',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      employeeId: 'EMP901',
    });
    peerUser = mkUser({
      email: 'emp2@test.local',
      role: 'employee',
      department: deptA._id,
      team: teamA._id,
      employeeId: 'EMP902',
    });
    otherTeamUser = mkUser({
      email: 'emp3@test.local',
      role: 'employee',
      department: deptA._id,
      team: teamB._id,
      employeeId: 'EMP903',
    });
    inactiveUser = mkUser({
      email: 'inactive@test.local',
      role: 'employee',
      isActive: false,
      approvalStatus: 'pending',
      employeeId: 'EMP904',
    });

    store.departments = [deptA];
    store.teams = [teamA, teamB];
    store.users = [adminUser, leaderUser, employeeUser, peerUser, otherTeamUser, inactiveUser];
    store.resetTokens = [];
    store.tasks = [
      new Task({
        _id: new mongoose.Types.ObjectId(),
        title: 'Task Team A',
        description: 'Desc A',
        assignedTo: employeeUser._id,
        assignedBy: leaderUser._id,
        team: teamA._id,
        department: deptA._id,
        category: 'peer_evaluation',
      }),
      new Task({
        _id: new mongoose.Types.ObjectId(),
        title: 'Task Team B',
        description: 'Desc B',
        assignedTo: otherTeamUser._id,
        assignedBy: adminUser._id,
        team: teamB._id,
        department: deptA._id,
        category: 'peer_evaluation',
      }),
    ];
    store.evaluations = [
      new Evaluation({
        _id: new mongoose.Types.ObjectId(),
        evaluator: peerUser._id,
        evaluatee: employeeUser._id,
        evaluationType: 'peer',
        evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') },
        criteria: [{ criterion: 'Quality', weight: 100, score: 80 }],
        status: 'submitted',
      }),
      new Evaluation({
        _id: new mongoose.Types.ObjectId(),
        evaluator: adminUser._id,
        evaluatee: otherTeamUser._id,
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31') },
        criteria: [{ criterion: 'Delivery', weight: 100, score: 90 }],
        status: 'submitted',
      }),
    ];

    // Mock mongoose.connect so no external DB call happens
    mock.method(mongoose, 'connect', async () => mongoose);
    global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

    const cloneWithRefs = (doc, populateFields = []) => {
      if (!doc) return null;
      const obj = doc;
      if (populateFields.some((f) => String(f).includes('department')) && obj.department) {
        const d = store.departments.find((x) => x._id.toString() === obj.department.toString());
        if (d) obj.department = d;
      }
      if (populateFields.some((f) => String(f).includes('team')) && obj.team) {
        const t = store.teams.find((x) => x._id.toString() === obj.team.toString());
        if (t) obj.team = t;
      }
      return obj;
    };

    mock.method(User, 'findOne', (query = {}) =>
      makeQuery(({ populateFields }) => {
        const found = store.users.find((u) => {
          if (query.email && u.email !== query.email) return false;
          if (query.employeeId && u.employeeId !== query.employeeId) return false;
          return true;
        });
        if (!found) return null;
        // Shallow clone document wrapper preserving comparePassword/methods while allowing populate
        const cloned = Object.assign(Object.create(Object.getPrototypeOf(found)), found);
        return cloneWithRefs(cloned, populateFields);
      })
    );

    mock.method(User, 'findById', (id) =>
      makeQuery(({ populateFields }) => {
        const found = store.users.find((u) => u._id.toString() === String(id));
        if (!found) return null;
        const cloned = Object.assign(Object.create(Object.getPrototypeOf(found)), found);
        return cloneWithRefs(cloned, populateFields);
      })
    );

    mock.method(User, 'find', (query = {}) =>
      makeQuery(() =>
        store.users.filter((u) => {
          if (query.team && String(u.team?._id || u.team) !== String(query.team)) return false;
          if (query.department && String(u.department?._id || u.department) !== String(query.department)) return false;
          if (query.isActive !== undefined && u.isActive !== query.isActive) return false;
          return true;
        })
      )
    );

    mock.method(User, 'exists', async (query = {}) => {
      const found = store.users.find((u) => (query.employeeId ? u.employeeId === query.employeeId : false));
      return found ? { _id: found._id } : null;
    });

    mock.method(User, 'countDocuments', async () => store.users.length);

    mock.method(User, 'findByIdAndUpdate', (id, update = {}) =>
      makeQuery(async () => {
        await runPreFindOneAndUpdateHook(id, update);
        const user = store.users.find((u) => u._id.toString() === String(id));
        if (!user) return null;
        const setData = update.$set ? update.$set : update;
        for (const [k, v] of Object.entries(setData)) {
          if (k.startsWith('$')) continue;
          user[k] = v;
        }
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            user[k] = (user[k] || 0) + v;
          }
        }
        return user;
      })
    );

    mock.method(User.prototype, 'save', async function () {
      await this.validate();
      await runPreSaveHook(this);
      const idx = store.users.findIndex((u) => u._id.toString() === this._id.toString());
      if (idx >= 0) store.users[idx] = this;
      else store.users.push(this);
      return this;
    });

    mock.method(Department, 'findOne', () => makeQuery(null));
    mock.method(Department, 'findById', (id) =>
      makeQuery(() => store.departments.find((d) => d._id.toString() === String(id)) || null)
    );
    mock.method(Department, 'findByIdAndUpdate', async () => deptA);

    mock.method(Team, 'findOne', () => makeQuery(null));
    mock.method(Team, 'findById', (id) =>
      makeQuery(() => store.teams.find((t) => t._id.toString() === String(id)) || null)
    );
    mock.method(Team, 'findByIdAndUpdate', async () => teamA);

    mock.method(Task, 'findById', (id) =>
      makeQuery(() => store.tasks.find((t) => t._id.toString() === String(id)) || null)
    );
    mock.method(Task, 'find', (query = {}) =>
      makeQuery(() =>
        store.tasks.filter((t) => {
          if (query.team && String(t.team) !== String(query.team)) return false;
          if (query.assignedTo && String(t.assignedTo) !== String(query.assignedTo)) return false;
          return true;
        })
      )
    );
    mock.method(Task.prototype, 'save', async function () {
      store.tasks.push(this);
      return this;
    });

    mock.method(Evaluation, 'findOne', () => makeQuery(null));
    mock.method(Evaluation, 'findById', (id) =>
      makeQuery(() => store.evaluations.find((e) => e._id.toString() === String(id)) || null)
    );
    mock.method(Evaluation, 'find', (query = {}) =>
      makeQuery(() =>
        store.evaluations.filter((e) => {
          if (query.evaluatee && String(e.evaluatee) !== String(query.evaluatee)) return false;
          if (query.$or) {
            return query.$or.some((cond) => {
              if (cond.evaluator?.$in) {
                return cond.evaluator.$in.some((id) => id.toString() === e.evaluator.toString());
              }
              if (cond.evaluatee?.$in) {
                return cond.evaluatee.$in.some((id) => id.toString() === e.evaluatee.toString());
              }
              if (cond.evaluator) return e.evaluator.toString() === cond.evaluator.toString();
              if (cond.evaluatee) return e.evaluatee.toString() === cond.evaluatee.toString();
              return false;
            });
          }
          return true;
        })
      )
    );
    mock.method(Evaluation.prototype, 'save', async function () {
      const idx = store.evaluations.findIndex((e) => e._id.toString() === this._id.toString());
      if (idx >= 0) store.evaluations[idx] = this;
      else store.evaluations.push(this);
      return this;
    });

    mock.method(AuditLog.prototype, 'save', async function () {
      return this;
    });

    mock.method(EmploymentAssignment, 'findOneAndUpdate', () => makeQuery(null));
    mock.method(EmploymentAssignment.prototype, 'save', async function () {
      return this;
    });

    mock.method(PasswordResetToken, 'updateMany', async (filter = {}, update = {}) => {
      let modifiedCount = 0;
      let matchedCount = 0;
      const setData = update.$set || {};
      for (const tok of store.resetTokens) {
        if (filter.user !== undefined && String(tok.user) !== String(filter.user)) continue;
        if (Object.prototype.hasOwnProperty.call(filter, 'usedAt')) {
          if (filter.usedAt === null && tok.usedAt != null) continue;
          if (filter.usedAt !== null && tok.usedAt !== filter.usedAt) continue;
        }
        matchedCount += 1;
        for (const [k, v] of Object.entries(setData)) {
          tok[k] = v;
        }
        modifiedCount += 1;
      }
      return { acknowledged: true, matchedCount, modifiedCount };
    });
  });

  afterEach(() => {
    mock.restoreAll();
    globalThis.__TEST_SESSION__ = null;
  });

  function setSessionFor(user, overrides = {}) {
    globalThis.__TEST_SESSION__ = {
      user: {
        id: user._id.toString(),
        role: user.role,
        tokenVersion: user.tokenVersion ?? 0,
        ...overrides,
      },
    };
  }

  it('1. Successful admin login', async () => {
    const res = await authorize({ email: 'admin@test.local', password: 'Password1!', role: 'admin' });
    assert.equal(res.role, 'admin');
    assert.equal(res.email, 'admin@test.local');
  });

  it('2. Successful employee login', async () => {
    const res = await authorize({ email: 'emp1@test.local', password: 'Password1!', role: 'employee' });
    assert.equal(res.role, 'employee');
    assert.equal(res.email, 'emp1@test.local');
  });

  it('3. Successful team-leader login', async () => {
    const res = await authorize({ email: 'leader@test.local', password: 'Password1!', role: 'team-leader' });
    assert.equal(res.role, 'team-leader');
    assert.equal(res.teamId, teamA._id.toString());
  });

  it('4. Rejects incorrect passwords', async () => {
    await assert.rejects(
      () => authorize({ email: 'emp1@test.local', password: 'WrongPassword1!', role: 'employee' }),
      /Invalid email or password/
    );
  });

  it('5. Rejects inactive account login', async () => {
    inactiveUser.approvalStatus = 'approved';
    inactiveUser.isActive = false;
    await assert.rejects(
      () => authorize({ email: 'inactive@test.local', password: 'Password1!', role: 'employee' }),
      /pending admin approval or deactivated/i
    );
  });

  it('6. Public registration creates pending account that cannot log in, and blocks role escalation', async () => {
    const badRoleReq = makeJsonRequest('http://localhost/api/auth/register', 'POST', {
      firstName: 'New',
      lastName: 'User',
      email: 'escalate@test.local',
      password: 'Password1!',
      role: 'admin',
    });
    const badRoleRes = await registerPost(badRoleReq);
    assert.equal(badRoleRes.status, 403);

    const regReq = makeJsonRequest('http://localhost/api/auth/register', 'POST', {
      firstName: 'Pending',
      lastName: 'Applicant',
      email: 'pending@test.local',
      password: 'Password1!',
    });
    const regRes = await registerPost(regReq);
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.user.isActive, false);
    assert.equal(regData.user.approvalStatus, 'pending');

    await assert.rejects(
      () => authorize({ email: 'pending@test.local', password: 'Password1!', role: 'employee' }),
      /pending admin approval/i
    );
  });

  it('7. Password is hashed exactly once for both public registration and admin-created accounts', async () => {
    // Public registration
    const regRes = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        firstName: 'Once',
        lastName: 'Public',
        email: 'once-pub@test.local',
        password: 'Password1!',
      })
    );
    assert.equal(regRes.status, 201);
    const pubUser = store.users.find((u) => u.email === 'once-pub@test.local');
    assert.equal(await bcrypt.compare('Password1!', pubUser.password), true);

    // Admin onboarding
    setSessionFor(adminUser);
    const adminRes = await newUserPost(
      makeFormRequest('http://localhost/api/new-user', {
        fullName: 'Once Admin',
        email: 'once-adm@test.local',
        password: 'Password1!',
        role: 'employee',
        position: 'Analyst',
        isActive: 'true',
      })
    );
    assert.equal(adminRes.status, 201);
    const admCreated = store.users.find((u) => u.email === 'once-adm@test.local');
    assert.equal(await bcrypt.compare('Password1!', admCreated.password), true);

    const loggedIn = await authorize({ email: 'once-adm@test.local', password: 'Password1!', role: 'employee' });
    assert.equal(loggedIn.email, 'once-adm@test.local');
  });

  it('8. Password update hashes once, supports new login, invalidates old JWT, revokes reset tokens, and blocks direct findOneAndUpdate password writes', async () => {
    const empResetToken = {
      _id: new mongoose.Types.ObjectId(),
      user: employeeUser._id,
      tokenHash: 'emp-active-reset-token-hash',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      usedAt: null,
    };
    const otherResetToken = {
      _id: new mongoose.Types.ObjectId(),
      user: peerUser._id,
      tokenHash: 'peer-active-reset-token-hash',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      usedAt: null,
    };
    store.resetTokens.push(empResetToken, otherResetToken);

    setSessionFor(employeeUser);
    const chgRes = await changePasswordPost(
      makeJsonRequest('http://localhost/api/auth/change-password', 'POST', {
        currentPassword: 'Password1!',
        newPassword: 'NewPassword2!',
      })
    );
    assert.equal(chgRes.status, 200);
    assert.ok(empResetToken.usedAt instanceof Date, 'Active reset tokens for user must be revoked on password change');
    assert.equal(otherResetToken.usedAt, null, 'Reset tokens belonging to other users must remain untouched');

    await assert.rejects(
      () => authorize({ email: 'emp1@test.local', password: 'Password1!', role: 'employee' }),
      /Invalid email or password/
    );

    const loginRes = await authorize({ email: 'emp1@test.local', password: 'NewPassword2!', role: 'employee' });
    assert.equal(loginRes.tokenVersion, 1);

    // Direct findByIdAndUpdate password bypass must be rejected by User pre('findOneAndUpdate') hook
    await assert.rejects(
      async () => await User.findByIdAndUpdate(employeeUser._id, { password: 'PlaintextBypass1!' }),
      /prohibited/i
    );
  });

  it('9. Employee attempting to change their role or administrative fields is blocked (403)', async () => {
    setSessionFor(employeeUser);
    const profileRes = await updateEmployeeProfilePut(
      makeJsonRequest('http://localhost/api/employee/profile', 'PUT', {
        firstName: 'Hacked',
        role: 'admin',
        permissions: ['manage_users'],
      })
    );
    assert.equal(profileRes.status, 403);
    assert.equal(employeeUser.role, 'employee');

    const adminEndpointRes = await updateUserPut(
      makeJsonRequest(`http://localhost/api/users/${employeeUser._id}`, 'PUT', { role: 'admin' }),
      { params: Promise.resolve({ id: employeeUser._id.toString() }) }
    );
    assert.equal(adminEndpointRes.status, 403);

    // Admin cannot pass plaintext password to PUT /api/users/[id] either
    setSessionFor(adminUser);
    const pwRejectRes = await updateUserPut(
      makeJsonRequest(`http://localhost/api/users/${employeeUser._id}`, 'PUT', { password: 'Plaintext1!' }),
      { params: Promise.resolve({ id: employeeUser._id.toString() }) }
    );
    assert.equal(pwRejectRes.status, 400);
  });

  it('10. Employee attempting supervisor evaluation creation is blocked (403)', async () => {
    setSessionFor(employeeUser);
    const res = await evaluationsPost(
      makeJsonRequest('http://localhost/api/evaluations', 'POST', {
        evaluatee: peerUser._id.toString(),
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: '2026-01-01', endDate: '2026-12-31' },
        criteria: [{ criterion: 'Quality', weight: 100, score: 95 }],
      })
    );
    assert.equal(res.status, 403);
  });

  it('11. Employee attempting to evaluate themselves as a peer is blocked (403)', async () => {
    setSessionFor(employeeUser);
    const peerRes = await peerSubmitPost(
      makeJsonRequest('http://localhost/api/peer-evaluation/submit', 'POST', {
        evaluateeId: employeeUser._id.toString(),
        year: 2026,
        tasks: [{ name: 'Collab', weight: 100, rank: 4 }],
      })
    );
    assert.equal(peerRes.status, 403);

    const evalRes = await evaluationsPost(
      makeJsonRequest('http://localhost/api/evaluations', 'POST', {
        evaluatee: employeeUser._id.toString(),
        evaluationType: 'peer',
        evaluationPeriod: { startDate: '2026-01-01', endDate: '2026-12-31' },
        criteria: [{ criterion: 'Collab', weight: 100, score: 100 }],
      })
    );
    assert.equal(evalRes.status, 403);
  });

  it("12. Team leader cannot access another team's data or gain unrestricted access when missing a team", async () => {
    setSessionFor(leaderUser);

    // Cannot create supervisor eval for team B user
    const evalCreateRes = await evaluationsPost(
      makeJsonRequest('http://localhost/api/evaluations', 'POST', {
        evaluatee: otherTeamUser._id.toString(),
        evaluationType: 'supervisor',
        evaluationPeriod: { startDate: '2026-01-01', endDate: '2026-12-31' },
        criteria: [{ criterion: 'Work', weight: 100, score: 80 }],
      })
    );
    assert.equal(evalCreateRes.status, 403);

    // Cannot approve team B evaluation
    const teamBEval = store.evaluations[1];
    const approveRes = await approveEvalPost(
      makeJsonRequest(`http://localhost/api/evaluations/${teamBEval._id}/approve`, 'POST', {
        status: 'approved',
      }),
      { params: Promise.resolve({ id: teamBEval._id.toString() }) }
    );
    assert.equal(approveRes.status, 403);

    // Cannot assign task to team B user
    const taskRes = await tasksPost(
      makeJsonRequest('http://localhost/api/tasks', 'POST', {
        title: 'Cross-team task',
        description: 'Should fail',
        assignedTo: otherTeamUser._id.toString(),
        category: 'other',
      })
    );
    assert.equal(taskRes.status, 403);

    // Team leader without assigned team receives 403 (not unrestricted access)
    leaderUser.team = null;
    const unscopedEvalGet = await evaluationsGet(new Request('http://localhost/api/evaluations'));
    assert.equal(unscopedEvalGet.status, 403);

    const unscopedTaskGet = await tasksGet(new Request('http://localhost/api/tasks'));
    assert.equal(unscopedTaskGet.status, 403);
  });

  it('13. Unauthorized report generation is rejected (401/403)', async () => {
    // Unauthenticated
    const unauthRes = await generateReportPost(
      makeJsonRequest('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: employeeUser._id.toString(),
      })
    );
    assert.equal(unauthRes.status, 401);

    // Employee requesting another employee's report
    setSessionFor(employeeUser);
    const otherUserRes = await generateReportPost(
      makeJsonRequest('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'user_performance',
        userId: peerUser._id.toString(),
      })
    );
    assert.equal(otherUserRes.status, 403);

    // Employee requesting department report
    const deptRes = await generateReportPost(
      makeJsonRequest('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'department_performance',
        department: deptA._id.toString(),
      })
    );
    assert.equal(deptRes.status, 403);

    // Team leader requesting team B report
    setSessionFor(leaderUser);
    const otherTeamReport = await generateReportPost(
      makeJsonRequest('http://localhost/api/reports/generate-pdf', 'POST', {
        reportType: 'team_performance',
        team: teamB._id.toString(),
      })
    );
    assert.equal(otherTeamReport.status, 403);
  });

  it('14. Deactivated account with an existing session is invalidated across JWT callback, API authz, and middleware', async () => {
    // User starts with an active session token
    setSessionFor(employeeUser);
    const jwtBefore = await authOptions.callbacks.jwt({
      token: { sub: employeeUser._id.toString(), tokenVersion: 0 },
    });
    assert.equal(jwtBefore.invalidated, false);

    // Admin deactivates the user via API
    setSessionFor(adminUser);
    const deactivateRes = await approveUserPost(
      makeJsonRequest(`http://localhost/api/admin/users/${employeeUser._id}/approve`, 'POST', {
        decision: 'reject',
        reason: 'Offboarded',
      }),
      { params: Promise.resolve({ id: employeeUser._id.toString() }) }
    );
    assert.equal(deactivateRes.status, 200);

    // Old JWT is invalidated on next jwt/session refresh
    const jwtAfter = await authOptions.callbacks.jwt({
      token: { sub: employeeUser._id.toString(), tokenVersion: 0 },
    });
    assert.equal(jwtAfter.invalidated, true);
    const sessionAfter = await authOptions.callbacks.session({ session: { user: {} }, token: jwtAfter });
    assert.equal(sessionAfter, null);

    // Middleware blocks invalidated token on /api and redirects /employee to /auth/login
    const apiMwRes = middleware({
      nextUrl: new URL('http://localhost/api/tasks'),
      url: 'http://localhost/api/tasks',
      nextauth: { token: jwtAfter },
    });
    assert.equal(apiMwRes.status, 401);

    // Existing session held by deactivated user is rejected (401) by API requireAuth
    setSessionFor(employeeUser, { tokenVersion: 0 });
    const apiRes = await tasksGet(new Request('http://localhost/api/tasks'));
    assert.equal(apiRes.status, 401);
  });

  it('15. Administrator approval of a pending account activates it with audit fields and enables login', async () => {
    const regRes = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        firstName: 'Approve',
        lastName: 'Me',
        email: 'approveme@test.local',
        password: 'Password1!',
      })
    );
    assert.equal(regRes.status, 201);
    const { user: created } = await regRes.json();

    // Admin approves pending user
    setSessionFor(adminUser);
    const approveRes = await approveUserPost(
      makeJsonRequest(`http://localhost/api/admin/users/${created.id}/approve`, 'POST', {
        decision: 'approve',
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(approveRes.status, 200);
    const approvedBody = await approveRes.json();
    assert.equal(approvedBody.user.isActive, true);
    assert.equal(approvedBody.user.approvalStatus, 'approved');
    assert.equal(String(approvedBody.user.approvedBy), adminUser._id.toString());
    assert.ok(approvedBody.user.approvedAt);

    // User can now log in
    const loggedIn = await authorize({
      email: 'approveme@test.local',
      password: 'Password1!',
      role: 'employee',
    });
    assert.equal(loggedIn.email, 'approveme@test.local');
  });
});
