import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import mongoose from 'mongoose';

const execFileAsync = promisify(execFile);

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const RS_PORT = 27046;
const STANDALONE_PORT = 27047;
const RS_URI = `mongodb://127.0.0.1:${RS_PORT}/astu_restore_verify_test?replicaSet=rs0`;

const { deployDeclaredIndexesAdditively } = await import('@/lib/db/indexDeployment');
const { verifyRestoreIntegrity } = await import('@/lib/db/restoreVerification');

function waitForPort(proc, port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for mongod:${port}`)), timeoutMs);
    const tryConnect = () => {
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        clearTimeout(timer);
        resolve();
      });
      s.on('error', () => {
        s.destroy();
        setTimeout(tryConnect, 150);
      });
    };
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`mongod:${port} exited prematurely with code ${code}`));
    });
    tryConnect();
  });
}

describe('Phase F / G-05 / IAT-03: Backup Restore Integrity & Parity Verification', () => {
  let rsProc = null;
  let rsDir = null;

  before(async () => {
    rsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-restore-rs-'));
    rsProc = spawn(
      MONGOD_PATH,
      ['--port', String(RS_PORT), '--dbpath', rsDir, '--replSet', 'rs0', '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );
    await waitForPort(rsProc, RS_PORT);

    await mongoose.connect(`mongodb://127.0.0.1:${RS_PORT}/admin?directConnection=true`, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
    });
    try {
      await mongoose.connection.db.admin().command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${RS_PORT}` }] },
      });
    } catch {
      // already initiated
    }
    for (let i = 0; i < 40; i += 1) {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await mongoose.disconnect();

    await mongoose.connect(RS_URI, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
    });
  });

  after(async () => {
    await mongoose.disconnect().catch(() => {});
    if (rsProc) {
      rsProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
    }
    if (rsDir && fs.existsSync(rsDir)) {
      fs.rmSync(rsDir, { recursive: true, force: true });
    }
  });

  it('1. Passes read-only restore verification on healthy 75-index RS dataset with v1+v2 isolation and zero PII output', async () => {
    const db = mongoose.connection.db;
    const indexRes = await deployDeclaredIndexesAdditively(db, { dryRun: false });
    assert.equal(indexRes.after.parityVerified, true);

    const empId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const cycleId = new mongoose.Types.ObjectId();
    const eaId = new mongoose.Types.ObjectId();

    await db.collection('users').insertOne({
      _id: empId,
      firstName: 'Abebe',
      lastName: 'Kebede',
      email: 'abebe.kebede.canary@astu.edu.et',
      role: 'employee',
      isActive: true,
    });
    await db.collection('departments').insertOne({
      _id: deptId,
      name: 'Computer Science',
      code: 'CSE',
    });
    await db.collection('employmentassignments').insertOne({
      _id: new mongoose.Types.ObjectId(),
      employee: empId,
      department: deptId,
      isCurrent: true,
    });
    await db.collection('evaluationcycles').insertOne({
      _id: cycleId,
      name: '2026 Synthetic Restored Cycle',
      status: 'active',
    });
    await db.collection('evaluationassignments').insertOne({
      _id: eaId,
      cycle: cycleId,
      evaluatee: empId,
      status: 'not_started',
    });
    await db.collection('evaluations').insertMany([
      { _id: new mongoose.Types.ObjectId(), status: 'approved', evaluationType: 'self' }, // legacy v1
      {
        _id: new mongoose.Types.ObjectId(),
        schemaVersion: 2,
        evaluationCycle: cycleId,
        evaluationAssignment: eaId,
        evaluationType: 'self',
        status: 'draft',
      },
    ]);

    const cliPath = path.resolve(process.cwd(), 'scripts', 'verify-restore-integrity.mjs');
    const cliRes = await execFileAsync(process.execPath, [cliPath], {
      env: { ...process.env, RESTORE_VERIFY_URI: RS_URI },
    });
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.checks.replicaSetVerified, true);
    assert.equal(parsed.checks.indexesVerified, true);
    assert.equal(parsed.checks.zeroOrphans, true);
    assert.equal(parsed.checks.uniqueCurrentAssignments, true);
    assert.equal(parsed.indexParity.totalPresent, 75);
    assert.equal(parsed.evaluationSchemaBreakdown.legacyV1, 1);
    assert.equal(parsed.evaluationSchemaBreakdown.modernV2, 1);
    assert.equal(parsed.totalOrphans, 0);
    assert.equal(parsed.duplicateCurrentAssignments, 0);

    // Must never echo PII strings
    assert.ok(!cliRes.stdout.includes('Abebe'));
    assert.ok(!cliRes.stdout.includes('abebe.kebede.canary@astu.edu.et'));
  });

  it('2. Detects orphans, duplicate active EmploymentAssignments, and missing indexes in corrupted restore', async () => {
    const corruptUri = `mongodb://127.0.0.1:${RS_PORT}/astu_restore_corrupt?replicaSet=rs0`;
    const conn = await mongoose.createConnection(corruptUri, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    }).asPromise();

    try {
      const missingUserId = new mongoose.Types.ObjectId();
      const missingDeptId = new mongoose.Types.ObjectId();
      const missingCycleId = new mongoose.Types.ObjectId();
      const dupEmpId = new mongoose.Types.ObjectId();

      // Seed orphan EmploymentAssignment + duplicate isCurrent: true + orphan EvaluationAssignment
      await conn.db.collection('employmentassignments').insertMany([
        { _id: new mongoose.Types.ObjectId(), employee: missingUserId, department: missingDeptId, isCurrent: true },
        { _id: new mongoose.Types.ObjectId(), employee: dupEmpId, department: missingDeptId, isCurrent: true },
        { _id: new mongoose.Types.ObjectId(), employee: dupEmpId, department: missingDeptId, isCurrent: true },
      ]);
      await conn.db.collection('evaluationassignments').insertOne({
        _id: new mongoose.Types.ObjectId(),
        cycle: missingCycleId,
        evaluatee: missingUserId,
        status: 'not_started',
      });

      const report = await verifyRestoreIntegrity(conn.db);
      assert.equal(report.ok, false);
      assert.equal(report.checks.indexesVerified, false);
      assert.equal(report.checks.zeroOrphans, false);
      assert.equal(report.checks.uniqueCurrentAssignments, false);
      assert.ok(report.totalOrphans >= 4);
      assert.equal(report.duplicateCurrentAssignments, 1);

      const cliPath = path.resolve(process.cwd(), 'scripts', 'verify-restore-integrity.mjs');
      await assert.rejects(
        () =>
          execFileAsync(process.execPath, [cliPath], {
            env: { ...process.env, RESTORE_VERIFY_URI: corruptUri },
          }),
        (err) => err.code === 1 && JSON.parse(err.stdout).ok === false
      );
    } finally {
      await conn.close();
    }
  });

  it('3. Blocks Atlas restore URIs by default and rejects standalone non-RS restore targets', async () => {
    const cliPath = path.resolve(process.cwd(), 'scripts', 'verify-restore-integrity.mjs');
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [cliPath], {
          env: {
            ...process.env,
            RESTORE_VERIFY_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/epms',
            RESTORE_VERIFY_ALLOW_ATLAS: 'false',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('RESTORE_ATLAS_BLOCKED')
    );

    const stDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-restore-standalone-'));
    const stProc = spawn(
      MONGOD_PATH,
      ['--port', String(STANDALONE_PORT), '--dbpath', stDir, '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );
    try {
      await waitForPort(stProc, STANDALONE_PORT);
      await assert.rejects(
        () =>
          execFileAsync(process.execPath, [cliPath], {
            env: {
              ...process.env,
              RESTORE_VERIFY_URI: `mongodb://127.0.0.1:${STANDALONE_PORT}/astu_restore_sa`,
            },
          }),
        (err) => {
          const parsed = JSON.parse(err.stdout);
          return err.code === 1 && parsed.ok === false && parsed.checks.replicaSetVerified === false;
        }
      );

      // Standalone topology must also block ensure-production-indexes.mjs --apply
      const prodIdxPath = path.resolve(process.cwd(), 'scripts', 'ensure-production-indexes.mjs');
      await assert.rejects(
        () =>
          execFileAsync(process.execPath, [prodIdxPath, '--apply'], {
            env: {
              ...process.env,
              MONGODB_URI: `mongodb://127.0.0.1:${STANDALONE_PORT}/astu_prod_sa`,
              PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
              PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
              PRODUCTION_DB_ACCESS_APPROVED: 'true',
              PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-REF-SA-01',
              PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
            },
          }),
        (err) => err.code === 2 && err.stderr.includes('PROD_REPLICA_SET_PRIMARY_REQUIRED')
      );
    } finally {
      stProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      fs.rmSync(stDir, { recursive: true, force: true });
    }
  });
});
