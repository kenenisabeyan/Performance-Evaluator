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
const {
  classifyAndAuthorizeRestoreTarget,
  redactSensitiveText,
  verifyRestoreIntegrity,
} = await import('@/lib/db/restoreVerification');

const CLI_PATH = path.resolve(process.cwd(), 'scripts', 'verify-restore-integrity.mjs');

function parseJsonFromStream(text) {
  const s = String(text || '');
  const idx = s.indexOf('{');
  if (idx === -1) {
    throw new Error(`No JSON object found in stream: ${s}`);
  }
  return JSON.parse(s.slice(idx));
}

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

describe('Phase F / G-05 / IAT-03: Hardened Backup Restore Integrity & Target Safety', () => {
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

  it('1. Rejects unauthorized production targets, generic RESTORE_VERIFY_ALLOW_ATLAS bypasses, staging auth reuse, collisions, and missing backup refs', async () => {
    const cleanEnv = { PATH: process.env.PATH };
    const prodUri = 'mongodb+srv://prodSecretUser:SuperSecretPass99@cluster0.prod.mongodb.net/astu_epms';

    // a) No fallback to MONGODB_URI when RESTORE_VERIFY_URI is absent
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [CLI_PATH, '--target=isolated_restore', '--backup-ref=SNAP-2026-01'], {
          env: { ...cleanEnv, MONGODB_URI: prodUri },
        }),
      (err) => err.code === 2 && parseJsonFromStream(err.stderr).error === 'RESTORE_URI_REQUIRED'
    );

    // b) Production target with NO authorization
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [CLI_PATH, '--target=production', '--backup-ref=AUDIT-2026-01'], {
          env: { ...cleanEnv, MONGODB_URI: prodUri },
        }),
      (err) => err.code === 2 && parseJsonFromStream(err.stderr).error === 'RESTORE_PROD_AUDIT_AUTH_REQUIRED'
    );

    // c) Production target with ONLY generic RESTORE_VERIFY_ALLOW_ATLAS=true must still block
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [CLI_PATH, '--target=production', '--backup-ref=AUDIT-2026-01'], {
          env: { ...cleanEnv, MONGODB_URI: prodUri, RESTORE_VERIFY_ALLOW_ATLAS: 'true' },
        }),
      (err) => err.code === 2 && parseJsonFromStream(err.stderr).error === 'RESTORE_PROD_AUDIT_AUTH_REQUIRED'
    );

    // d) Isolated Atlas restore with ONLY RESTORE_VERIFY_ALLOW_ATLAS=true must block
    const atlasIsolatedGate = classifyAndAuthorizeRestoreTarget({
      target: 'isolated_restore',
      backupRef: 'SNAP-ISO-2026-01',
      env: {
        RESTORE_VERIFY_URI: 'mongodb+srv://snap:SnapSecret@restore-cluster.example.mongodb.net/astu_restore_snap',
        RESTORE_VERIFY_ALLOW_ATLAS: 'true',
      },
    });
    assert.equal(atlasIsolatedGate.ok, false);
    assert.equal(atlasIsolatedGate.code, 'RESTORE_ATLAS_ISOLATED_AUTH_REQUIRED');

    // e) Staging authorization wrongly reused for production target
    const reusedForProd = classifyAndAuthorizeRestoreTarget({
      target: 'production',
      backupRef: 'AUDIT-2026-01',
      env: {
        MONGODB_URI: prodUri,
        STAGING_AUTHORIZATION_REF: 'AUTH-STAGING-001',
        PRODUCTION_READONLY_AUDIT_AUTHORIZED: 'true',
        PRODUCTION_READONLY_AUDIT_REF: 'AUTH-STAGING-001',
        PRODUCTION_DB_ACCESS_APPROVED: 'true',
      },
    });
    assert.equal(reusedForProd.ok, false);
    assert.equal(reusedForProd.code, 'RESTORE_STAGING_AUTH_CANNOT_AUTHORIZE_PROD');

    // f) Invalid/missing authorization ref & placeholder backup ref
    const badBackupRef = classifyAndAuthorizeRestoreTarget({
      target: 'isolated_restore',
      backupRef: 'TBD',
      env: { RESTORE_VERIFY_URI: RS_URI },
    });
    assert.equal(badBackupRef.ok, false);
    assert.equal(badBackupRef.code, 'RESTORE_BACKUP_REF_REQUIRED');

    // g) Unexpected non-restore database name (e.g., astu_prod) rejected
    const badDbName = classifyAndAuthorizeRestoreTarget({
      target: 'isolated_restore',
      backupRef: 'SNAP-2026-01',
      env: { RESTORE_VERIFY_URI: `mongodb://127.0.0.1:${RS_PORT}/astu_prod?replicaSet=rs0` },
    });
    assert.equal(badDbName.ok, false);
    assert.equal(badDbName.code, 'RESTORE_UNEXPECTED_DB_NAME');

    // h) Staging/Prod URI collision rejected
    const collisionGate = classifyAndAuthorizeRestoreTarget({
      target: 'isolated_restore',
      backupRef: 'SNAP-2026-01',
      env: {
        RESTORE_VERIFY_URI: RS_URI,
        STAGING_MONGODB_URI: RS_URI,
      },
    });
    assert.equal(collisionGate.ok, false);
    assert.equal(collisionGate.code, 'RESTORE_TARGET_COLLISION');

    // i) Invalid target classification rejected
    const invalidTarget = classifyAndAuthorizeRestoreTarget({
      target: 'prod-shortcut',
      backupRef: 'SNAP-2026-01',
      env: { RESTORE_VERIFY_URI: RS_URI },
    });
    assert.equal(invalidTarget.ok, false);
    assert.equal(invalidTarget.code, 'RESTORE_TARGET_INVALID');
  });

  it('2. Passes machine-readable recovery audit on healthy 75-index RS dataset with v1+v2 data, zero writes, and zero PII', async () => {
    const db = mongoose.connection.db;
    const indexRes = await deployDeclaredIndexesAdditively(db, { dryRun: false });
    assert.equal(indexRes.after.parityVerified, true);

    const empId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const cycleId = new mongoose.Types.ObjectId();
    const eaId = new mongoose.Types.ObjectId();

    await db.collection('users').insertOne({
      _id: empId,
      firstName: 'AbebeCanary',
      lastName: 'KebedeCanary',
      email: 'abebe.kebede.canary@astu.edu.et',
      role: 'employee',
      isActive: true,
    });
    await db.collection('departments').insertOne({
      _id: deptId,
      name: 'Computer Science Canary',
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

    const cliRes = await execFileAsync(
      process.execPath,
      [CLI_PATH, '--target=isolated_restore', '--backup-ref=SNAP-RS-2026-12-27'],
      { env: { PATH: process.env.PATH, RESTORE_VERIFY_URI: RS_URI } }
    );
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.backupRef, 'SNAP-RS-2026-12-27');
    assert.equal(parsed.targetClassification, 'isolated_restore');
    assert.equal(parsed.sanitizedTarget.dbName, 'astu_restore_verify_test');
    assert.ok(parsed.verifiedAt);
    assert.equal(parsed.topology.replicaSet, true);
    assert.equal(parsed.checks.requiredCollectionsPresent, true);
    assert.equal(parsed.checks.indexesVerified, true);
    assert.equal(parsed.checks.zeroOrphans, true);
    assert.equal(parsed.checks.uniqueCurrentAssignments, true);
    assert.equal(parsed.checks.schemaCompatibilityVerified, true);
    assert.equal(parsed.checks.criticalDataPresent, true);
    assert.equal(parsed.indexParity.totalPresent, 75);
    assert.equal(parsed.dataIntegrity.evaluationSchemaBreakdown.legacyV1, 1);
    assert.equal(parsed.dataIntegrity.evaluationSchemaBreakdown.modernV2, 1);
    assert.equal(parsed.summary.status, 'PASS');
    assert.equal(parsed.summary.piiRedacted, true);

    // Must never leak PII names, emails, or ObjectIds
    assert.ok(!cliRes.stdout.includes('AbebeCanary'));
    assert.ok(!cliRes.stdout.includes('abebe.kebede.canary@astu.edu.et'));
    assert.ok(!cliRes.stdout.includes(empId.toString()));
    assert.ok(!cliRes.stdout.includes('127.0.0.1'));
  });

  it('3. Detects missing collections, index option mismatches, orphans, duplicate active assignments, and bad schema versions', async () => {
    // a) Missing collections & indexes on clean untouched DB (and confirms 0 collections created!)
    const missingUri = `mongodb://127.0.0.1:${RS_PORT}/astu_restore_missing_cols?replicaSet=rs0`;
    await assert.rejects(
      () =>
        execFileAsync(
          process.execPath,
          [CLI_PATH, '--target=isolated_restore', '--backup-ref=SNAP-MISSING-01'],
          { env: { PATH: process.env.PATH, RESTORE_VERIFY_URI: missingUri } }
        ),
      (err) => {
        const parsed = JSON.parse(err.stdout);
        assert.equal(err.code, 1);
        assert.equal(parsed.ok, false);
        assert.equal(parsed.checks.requiredCollectionsPresent, false);
        assert.equal(parsed.checks.indexesVerified, false);
        assert.equal(parsed.indexParity.missingCollections.length, 15);
        return true;
      }
    );

    const missingConn = await mongoose.createConnection(missingUri, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    }).asPromise();
    const colsCreated = await missingConn.db.listCollections().toArray();
    assert.equal(colsCreated.length, 0, 'Verifier must remain strictly read-only');
    await missingConn.close();

    // b) Index option mismatches + orphans + duplicates + invalid schemaVersion + invalid role
    const mismatchUri = `mongodb://127.0.0.1:${RS_PORT}/astu_restore_mismatch?replicaSet=rs0`;
    const mConn = await mongoose.createConnection(mismatchUri, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    }).asPromise();
    try {
      // Wrong TTL & non-unique email before deploying declared indexes
      await mConn.db.collection('passwordresettokens').createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 999, name: 'wrong_ttl_idx' }
      );
      await mConn.db.collection('users').createIndex(
        { email: 1 },
        { unique: false, name: 'wrong_nonunique_email' }
      );
      await deployDeclaredIndexesAdditively(mConn.db, { dryRun: false }).catch(() => {});
      // Simulate corrupted snapshot lacking the partial unique constraint on employmentassignments
      await mConn.db
        .collection('employmentassignments')
        .dropIndex('uniq_current_assignment_per_employee')
        .catch(() => {});

      const missingUserId = new mongoose.Types.ObjectId();
      const missingDeptId = new mongoose.Types.ObjectId();
      const missingCycleId = new mongoose.Types.ObjectId();
      const dupEmpId = new mongoose.Types.ObjectId();

      await mConn.db.collection('users').insertOne({
        _id: dupEmpId,
        firstName: 'RoleBad',
        email: 'rolebad@astu.edu.et',
        role: 'super_root',
      });
      await mConn.db.collection('departments').insertOne({
        _id: new mongoose.Types.ObjectId(),
        name: 'Dept 1',
      });
      await mConn.db.collection('employmentassignments').insertMany([
        { _id: new mongoose.Types.ObjectId(), employee: missingUserId, department: missingDeptId, isCurrent: true },
        { _id: new mongoose.Types.ObjectId(), employee: dupEmpId, department: missingDeptId, isCurrent: true },
        { _id: new mongoose.Types.ObjectId(), employee: dupEmpId, department: missingDeptId, isCurrent: true },
      ]);
      await mConn.db.collection('evaluationassignments').insertOne({
        _id: new mongoose.Types.ObjectId(),
        cycle: missingCycleId,
        evaluatee: missingUserId,
        status: 'not_started',
      });
      await mConn.db.collection('evaluations').insertOne({
        _id: new mongoose.Types.ObjectId(),
        schemaVersion: 99,
        evaluationType: 'self',
      });

      const report = await verifyRestoreIntegrity(mConn.db, {
        backupRef: 'SNAP-CORRUPT-02',
        targetClassification: 'isolated_restore',
      });
      assert.equal(report.ok, false);
      assert.equal(report.checks.indexesVerified, false);
      assert.ok(report.indexParity.totalMismatched >= 2);
      assert.equal(report.checks.zeroOrphans, false);
      assert.equal(report.checks.uniqueCurrentAssignments, false);
      assert.equal(report.checks.schemaCompatibilityVerified, false);
      assert.equal(report.dataIntegrity.evaluationSchemaBreakdown.unexpectedSchemaVersions, 1);
      assert.equal(report.dataIntegrity.invalidUserRoles, 1);
      assert.equal(report.dataIntegrity.duplicateCurrentAssignments, 1);
    } finally {
      await mConn.close();
    }
  });

  it('4. Rejects standalone MongoDB, redacts credentials/URIs/PII in connection error paths, and authorizes staging checks cleanly', async () => {
    const stDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-restore-sa-'));
    const stProc = spawn(
      MONGOD_PATH,
      ['--port', String(STANDALONE_PORT), '--dbpath', stDir, '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );
    try {
      await waitForPort(stProc, STANDALONE_PORT);
      await assert.rejects(
        () =>
          execFileAsync(
            process.execPath,
            [CLI_PATH, '--target=isolated_restore', '--backup-ref=SNAP-SA-01'],
            {
              env: {
                PATH: process.env.PATH,
                RESTORE_VERIFY_URI: `mongodb://127.0.0.1:${STANDALONE_PORT}/astu_restore_sa`,
              },
            }
          ),
        (err) => {
          const parsed = JSON.parse(err.stdout);
          return (
            err.code === 1 &&
            parsed.ok === false &&
            parsed.topology.replicaSet === false &&
            parsed.checks.replicaSetVerified === false
          );
        }
      );

      // Connection failure against bad credentials/port must redact URIs and emails cleanly
      const redactedText = redactSensitiveText(
        'Failed connecting to mongodb+srv://adminUser:SuperSecret99@cluster0.internal.net/db for victim@astu.edu.et'
      );
      assert.ok(!redactedText.includes('SuperSecret99'));
      assert.ok(!redactedText.includes('adminUser'));
      assert.ok(!redactedText.includes('victim@astu.edu.et'));

      await assert.rejects(
        () =>
          execFileAsync(
            process.execPath,
            [CLI_PATH, '--target=isolated_restore', '--backup-ref=SNAP-FAIL-01'],
            {
              env: {
                PATH: process.env.PATH,
                RESTORE_VERIFY_URI:
                  'mongodb://canaryUser:CanarySecretPwd123@127.0.0.1:27098/astu_restore_unreachable?serverSelectionTimeoutMS=500',
              },
            }
          ),
        (err) => {
          assert.equal(err.code, 1);
          const combined = `${err.stdout || ''}\n${err.stderr || ''}`;
          assert.ok(!combined.includes('CanarySecretPwd123'));
          assert.ok(!combined.includes('canaryUser'));
          return true;
        }
      );

      // Authorized staging target verification works cleanly against isolated local RS
      const stgRes = await execFileAsync(
        process.execPath,
        [CLI_PATH, '--target=staging', '--backup-ref=STG-VER-2026-12'],
        {
          env: {
            PATH: process.env.PATH,
            STAGING_MONGODB_URI: RS_URI,
            STAGING_DEPLOYMENT_AUTHORIZED: 'true',
            STAGING_AUTHORIZATION_REF: 'AUTH-STAGING-SIGNED-01',
          },
        }
      );
      const stgJson = JSON.parse(stgRes.stdout);
      assert.equal(stgJson.ok, true);
      assert.equal(stgJson.targetClassification, 'staging');
      assert.equal(stgJson.backupRef, 'STG-VER-2026-12');
    } finally {
      stProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      fs.rmSync(stDir, { recursive: true, force: true });
    }
  });
});
