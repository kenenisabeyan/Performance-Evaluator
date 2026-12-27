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
const TEST_PORT = 27041;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_index_deploy_test?replicaSet=rs0`;

const {
  ALL_SCHEMA_MODELS,
  collectDeclaredSchemaIndexes,
  deployDeclaredIndexesAdditively,
  inspectDatabaseIndexes,
  isLikelyProductionAtlasUri,
} = await import('@/lib/db/indexDeployment');

function waitForPort(proc, port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for mongod')), timeoutMs);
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
      reject(new Error(`mongod exited prematurely with code ${code}`));
    });
    tryConnect();
  });
}

describe('Workstream 06 Pre-Staging: Additive 75-Index Deployment & Parity Verification', () => {
  let mongodProc = null;
  let tempDbDir = null;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-idx-deploy-'));
    mongodProc = spawn(
      MONGOD_PATH,
      ['--port', String(TEST_PORT), '--dbpath', tempDbDir, '--replSet', 'rs0', '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );
    await waitForPort(mongodProc, TEST_PORT);

    await mongoose.connect(`mongodb://127.0.0.1:${TEST_PORT}/admin?directConnection=true`, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
    });
    try {
      await mongoose.connection.db.admin().command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${TEST_PORT}` }] },
      });
    } catch {
      // Already initiated
    }

    for (let i = 0; i < 40; i += 1) {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await mongoose.disconnect();

    await mongoose.connect(TEST_URI, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
    });
  });

  after(async () => {
    await mongoose.disconnect().catch(() => {});
    if (mongodProc) {
      mongodProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
    }
    if (tempDbDir && fs.existsSync(tempDbDir)) {
      fs.rmSync(tempDbDir, { recursive: true, force: true });
    }
  });

  it('1. Collects all 75 declared indexes across 15 models and blocks Atlas URIs by default', () => {
    const schemaSummary = collectDeclaredSchemaIndexes();
    assert.equal(schemaSummary.totalModels, 15);
    assert.equal(schemaSummary.totalDeclaredIndexes, 75);

    assert.equal(isLikelyProductionAtlasUri('mongodb+srv://user:pass@cluster0.abcde.mongodb.net/epms'), true);
    assert.equal(isLikelyProductionAtlasUri('mongodb://127.0.0.1:27017/astu_staging'), false);
  });

  it('2. Dry-run reports 75 missing indexes without mutating DB, then additive apply reaches 75/75 parity while preserving extra legacy indexes', async () => {
    const db = mongoose.connection.db;

    // Seed a custom legacy index on evaluations to verify additive deployment NEVER drops legacy indexes
    await db.collection('evaluations').createIndex({ legacyCustomField: 1 }, { name: 'legacy_custom_idx' });

    const dryRunRes = await deployDeclaredIndexesAdditively(db, { dryRun: true });
    assert.equal(dryRunRes.dryRun, true);
    assert.equal(dryRunRes.createdCount, 0);
    assert.equal(dryRunRes.before.totalMissing, 75);
    assert.equal(dryRunRes.before.totalExtraLegacy, 1);
    assert.equal(dryRunRes.after.parityVerified, false);

    // Apply missing declared indexes additively
    const applyRes = await deployDeclaredIndexesAdditively(db, { dryRun: false });
    assert.equal(applyRes.createdCount, 75);
    assert.equal(applyRes.after.totalPresent, 75);
    assert.equal(applyRes.after.totalMissing, 0);
    assert.equal(applyRes.after.totalMismatched, 0);
    assert.equal(applyRes.after.totalExtraLegacy, 1);
    assert.equal(applyRes.after.parityVerified, true);

    // Re-running is cleanly idempotent (0 new indexes created) and legacy_custom_idx remains intact
    const secondRun = await deployDeclaredIndexesAdditively(db, { dryRun: false });
    assert.equal(secondRun.createdCount, 0);
    assert.equal(secondRun.after.parityVerified, true);

    const evalIndexes = await db.collection('evaluations').indexes();
    assert.ok(
      evalIndexes.some((idx) => idx.name === 'legacy_custom_idx'),
      'Additive index deployment must NEVER drop existing legacy indexes'
    );

    // Verify critical TTL, sparse, partial-unique, and named indexes actually exist in MongoDB
    const prtIndexes = await db.collection('passwordresettokens').indexes();
    assert.ok(prtIndexes.some((idx) => idx.key?.expiresAt === 1 && idx.expireAfterSeconds === 0));

    const userIndexes = await db.collection('users').indexes();
    assert.ok(userIndexes.some((idx) => idx.key?.profileImage === 1 && idx.sparse === true));

    const eaIndexes = await db.collection('employmentassignments').indexes();
    assert.ok(
      eaIndexes.some(
        (idx) =>
          idx.name === 'uniq_current_assignment_per_employee' &&
          idx.unique === true &&
          idx.partialFilterExpression?.isCurrent === true
      )
    );

    // Verify all 15 models accounted for
    const inspectAfter = await inspectDatabaseIndexes(db, ALL_SCHEMA_MODELS);
    assert.equal(inspectAfter.totalModels, 15);
    assert.equal(inspectAfter.totalPresent, 75);
  });

  it('3. Standalone ensure-staging-indexes CLI verifies parity, blocks Atlas, and requires confirmation for --apply', async () => {
    const cliPath = path.resolve(process.cwd(), 'scripts', 'ensure-staging-indexes.mjs');

    // Atlas URI is blocked cleanly (exit code 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [cliPath], {
          env: {
            ...process.env,
            STAGING_MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/epms',
          },
        }),
      (err) => err.code === 2 && /Production Atlas is excluded/i.test(err.stderr)
    );

    // --apply without STAGING_INDEX_DEPLOY_CONFIRMED=true is blocked cleanly (exit code 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [cliPath, '--apply'], {
          env: {
            ...process.env,
            STAGING_MONGODB_URI: TEST_URI,
            STAGING_INDEX_DEPLOY_CONFIRMED: 'false',
          },
        }),
      (err) => err.code === 2 && /STAGING_INDEX_DEPLOY_CONFIRMED=true/i.test(err.stderr)
    );

    // Dry-run and confirmed --apply against a fresh DB on the replica set reach 75/75 parity
    const freshUri = `mongodb://127.0.0.1:${TEST_PORT}/astu_cli_fresh_test?replicaSet=rs0`;
    const dryRes = await execFileAsync(process.execPath, [cliPath, '--dry-run'], {
      env: { ...process.env, STAGING_MONGODB_URI: freshUri },
    });
    const dryJson = JSON.parse(dryRes.stdout);
    assert.equal(dryJson.mode, 'dry_run');
    assert.equal(dryJson.totalDeclaredIndexes, 75);
    assert.equal(dryJson.totalMissing, 75);

    const applyRes = await execFileAsync(process.execPath, [cliPath, '--apply'], {
      env: {
        ...process.env,
        STAGING_MONGODB_URI: freshUri,
        STAGING_INDEX_DEPLOY_CONFIRMED: 'true',
      },
    });
    const applyJson = JSON.parse(applyRes.stdout);
    assert.equal(applyJson.mode, 'apply_additive');
    assert.equal(applyJson.createdCount, 75);
    assert.equal(applyJson.totalPresent, 75);
    assert.equal(applyJson.totalMissing, 0);
    assert.equal(applyJson.parityVerified, true);
  });

  it('4. Production ensure-production-indexes CLI enforces separate production auth, migration scope, RS topology, legacy index preservation, and idempotent 75/75 parity', async () => {
    const prodCliPath = path.resolve(process.cwd(), 'scripts', 'ensure-production-indexes.mjs');
    const prodTestUri = `mongodb://127.0.0.1:${TEST_PORT}/astu_prod_cli_test?replicaSet=rs0`;

    // Seed an existing legacy custom index to prove production CLI never drops legacy indexes
    const prodClient = await mongoose.createConnection(prodTestUri, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    }).asPromise();
    await prodClient.db.collection('evaluations').createIndex({ legacyProdNote: 1 }, { name: 'legacy_prod_idx' });

    // Dry-run executes zero writes and inspects parity cleanly
    const dryRes = await execFileAsync(process.execPath, [prodCliPath, '--dry-run'], {
      env: { ...process.env, MONGODB_URI: prodTestUri },
    });
    const dryJson = JSON.parse(dryRes.stdout);
    assert.equal(dryJson.mode, 'dry_run_production');
    assert.equal(dryJson.replicaSet, true);
    assert.equal(dryJson.isWritablePrimary, true);
    assert.equal(dryJson.totalMissing, 75);
    assert.equal(dryJson.totalExtraLegacy, 1);

    // --apply without full production authorizations fails closed (exit 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [prodCliPath, '--apply'], {
          env: {
            ...process.env,
            MONGODB_URI: prodTestUri,
            PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
            PRODUCTION_DEPLOYMENT_AUTHORIZED: 'false',
            PRODUCTION_DB_ACCESS_APPROVED: 'true',
            PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-AUTH-01',
            PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('PROD_INDEX_DEPLOY_NOT_AUTHORIZED')
    );

    // --apply reusing staging authorization ref fails closed (exit 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [prodCliPath, '--apply'], {
          env: {
            ...process.env,
            MONGODB_URI: prodTestUri,
            PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
            PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
            PRODUCTION_DB_ACCESS_APPROVED: 'true',
            STAGING_AUTHORIZATION_REF: 'SHARED-REF-1234',
            PRODUCTION_AUTHORIZATION_REF: 'SHARED-REF-1234',
            PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('PROD_INDEX_DEPLOY_NOT_AUTHORIZED')
    );

    // --apply with unauthorized migration scope ('destructive_sync' or 'no_migrations') fails closed (exit 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [prodCliPath, '--apply'], {
          env: {
            ...process.env,
            MONGODB_URI: prodTestUri,
            PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
            PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
            PRODUCTION_DB_ACCESS_APPROVED: 'true',
            STAGING_AUTHORIZATION_REF: 'ASTU-STG-REF-001',
            PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-REF-999',
            PRODUCTION_MIGRATION_SCOPE: 'destructive_sync',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('PROD_MIGRATION_SCOPE_NOT_AUTHORIZED')
    );

    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [prodCliPath, '--apply'], {
          env: {
            ...process.env,
            MONGODB_URI: prodTestUri,
            PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
            PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
            PRODUCTION_DB_ACCESS_APPROVED: 'true',
            STAGING_AUTHORIZATION_REF: 'ASTU-STG-REF-001',
            PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-REF-999',
            PRODUCTION_MIGRATION_SCOPE: 'no_migrations',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('PROD_MIGRATION_SCOPE_NOT_AUTHORIZED')
    );

    // --apply with staging/prod DB collision fails closed (exit 2)
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [prodCliPath, '--apply'], {
          env: {
            ...process.env,
            MONGODB_URI: prodTestUri,
            STAGING_MONGODB_URI: prodTestUri,
            PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
            PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
            PRODUCTION_DB_ACCESS_APPROVED: 'true',
            STAGING_AUTHORIZATION_REF: 'ASTU-STG-REF-001',
            PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-REF-999',
            PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
          },
        }),
      (err) => err.code === 2 && err.stderr.includes('PROD_STAGING_DB_COLLISION')
    );

    // --apply with distinct valid production auth reaches 75/75 additive parity cleanly & preserves legacy index
    const validProdCliEnv = {
      ...process.env,
      MONGODB_URI: prodTestUri,
      STAGING_MONGODB_URI: 'mongodb://127.0.0.1:27099/other_staging?replicaSet=rs0',
      PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true',
      PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
      PRODUCTION_DB_ACCESS_APPROVED: 'true',
      STAGING_AUTHORIZATION_REF: 'ASTU-STG-REF-001',
      PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-REF-999',
      PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
    };
    const applyRes = await execFileAsync(process.execPath, [prodCliPath, '--apply'], {
      env: validProdCliEnv,
    });
    const applyJson = JSON.parse(applyRes.stdout);
    assert.equal(applyJson.ok, true);
    assert.equal(applyJson.mode, 'apply_additive_production');
    assert.equal(applyJson.before.totalMissing, 75);
    assert.equal(applyJson.createdCount, 75);
    assert.equal(applyJson.totalPresent, 75);
    assert.equal(applyJson.totalMissing, 0);
    assert.equal(applyJson.totalExtraLegacy, 1);
    assert.equal(applyJson.parityVerified, true);
    assert.equal(applyJson.authorizationRef, 'ASTU-PROD-REF-999');

    // Re-running is idempotent (0 new creations, legacy index still preserved)
    const secondApply = await execFileAsync(process.execPath, [prodCliPath, '--apply'], {
      env: validProdCliEnv,
    });
    const secondJson = JSON.parse(secondApply.stdout);
    assert.equal(secondJson.ok, true);
    assert.equal(secondJson.createdCount, 0);
    assert.equal(secondJson.totalExtraLegacy, 1);

    const liveEvalIdx = await prodClient.db.collection('evaluations').indexes();
    assert.ok(liveEvalIdx.some((i) => i.name === 'legacy_prod_idx'));
    await prodClient.close();
  });
});
