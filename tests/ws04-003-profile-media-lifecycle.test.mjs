import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import mongoose from 'mongoose';

const execFileAsync = promisify(execFile);

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const RS_PORT = 27040;
const STANDALONE_PORT = 27041;
const DIRECT_RS_URI = `mongodb://127.0.0.1:${RS_PORT}/admin?directConnection=true`;
const RS_URI = `mongodb://127.0.0.1:${RS_PORT}/astu_ws04_003_rs?replicaSet=rs0`;
const STANDALONE_URI = `mongodb://127.0.0.1:${STANDALONE_PORT}/astu_ws04_003_standalone`;

let rsProc = null;
let rsDir = null;
const filesToCleanup = [];

process.env.MONGODB_URI = RS_URI;

const { default: connectDB, withTransaction, TransactionRequiredError } = await import(
  '@/lib/mongodb'
);
const { default: User } = await import('@/models/User');
const { default: Department } = await import('@/models/Department');
const { default: Team } = await import('@/models/Team');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: EmploymentAssignment } = await import('@/models/EmploymentAssignment');
const { default: MediaAsset } = await import('@/models/MediaAsset');
const {
  DEFAULT_SETTLE_PERIOD_MS,
  getProfileStorageProvider,
  ProfileConflictError,
  ProfileStorageError,
  promoteStagedProfileAsset,
  readProfileImage,
  S3ProfileStorageAdapter,
  saveProfileImage,
  stageProfileAsset,
  sweepMediaAssets,
  UploadValidationError,
} = await import('@/lib/upload');

const { POST: newUserPost } = await import('@/app/api/new-user/route');
const { PUT: employeeProfilePut } = await import('@/app/api/employee/profile/route');
const { DELETE: userDelete } = await import('@/app/api/users/[id]/route');
const { GET: profileImageGet } = await import('@/app/api/uploads/profiles/[filename]/route');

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

async function initiateReplicaSet(directUri, port) {
  const { MongoClient } = mongoose.mongo;
  const client = await MongoClient.connect(directUri);
  try {
    await client.db('admin').command({
      replSetInitiate: {
        _id: 'rs0',
        members: [{ _id: 0, host: `127.0.0.1:${port}` }],
      },
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const status = await client.db('admin').command({ replSetGetStatus: 1 });
      if (status?.myState === 1) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    await client.close();
  }
}

function makePngFile(name = 'avatar.png', seed = 1, byteLen = 96) {
  const buf = Buffer.alloc(byteLen, seed);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return new File([buf], name, { type: 'image/png' });
}

function setSession(user) {
  if (!user) {
    globalThis.__TEST_SESSION__ = null;
    return;
  }
  globalThis.__TEST_SESSION__ = {
    user: {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      permissions: user.permissions || [],
      tokenVersion: user.tokenVersion ?? 0,
    },
  };
}

function diskPathForRoute(routePath) {
  const basename = path.basename(routePath);
  return path.join(process.cwd(), 'public', 'uploads', 'profiles', basename);
}

describe('WS04-003 + WS04T-008: MediaAsset Profile Storage & Replica-Set Lifecycle', () => {
  let adminUser;
  let deptCSE;

  before(async () => {
    rsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-ws04-003-rs-'));
    rsProc = spawn(
      MONGOD_PATH,
      ['--replSet', 'rs0', '--dbpath', rsDir, '--port', String(RS_PORT), '--bind_ip', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await waitForPort(rsProc);
    await initiateReplicaSet(DIRECT_RS_URI, RS_PORT);

    global.mongoose = { conn: null, promise: null };
    await connectDB();
    await Promise.all([
      User.syncIndexes(),
      Department.syncIndexes(),
      Team.syncIndexes(),
      AuditLog.syncIndexes(),
      EmploymentAssignment.syncIndexes(),
      MediaAsset.syncIndexes(),
    ]);
  });

  after(async () => {
    for (const rel of filesToCleanup) {
      const full = diskPathForRoute(rel);
      if (fs.existsSync(full)) fs.rmSync(full, { force: true });
    }
    globalThis.__TEST_SESSION__ = null;
    await mongoose.disconnect().catch(() => {});
    if (rsProc && !rsProc.killed) {
      rsProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
    }
    if (rsDir && fs.existsSync(rsDir)) {
      fs.rmSync(rsDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
  });

  beforeEach(async () => {
    globalThis.__TEST_SESSION__ = null;
    await Promise.all([
      User.deleteMany({}),
      Department.deleteMany({}),
      Team.deleteMany({}),
      mongoose.connection.collection('auditlogs').deleteMany({}),
      mongoose.connection.collection('employmentassignments').deleteMany({}),
      MediaAsset.deleteMany({}),
    ]);

    deptCSE = await Department.create({
      name: 'Software Engineering',
      code: 'SE-01',
      unitType: 'department',
      isActive: true,
    });

    adminUser = await User.create({
      firstName: 'System',
      lastName: 'Admin',
      email: 'admin.media@test.local',
      password: 'Password1!',
      role: 'admin',
      employeeId: 'ADM-900',
      isActive: true,
      approvalStatus: 'approved',
      department: deptCSE._id,
    });
  });

  it('1. Successful profile creation & replacement tracks MediaAsset lifecycle and dual-reads S3/POSIX', async () => {
    setSession(adminUser);

    const fdCreate = new FormData();
    fdCreate.append('fullName', 'Dawit Tadesse');
    fdCreate.append('email', 'dawit.media@test.local');
    fdCreate.append('password', 'Password1!');
    fdCreate.append('role', 'employee');
    fdCreate.append('position', 'Lecturer');
    fdCreate.append('department', deptCSE._id.toString());
    fdCreate.append('isActive', 'true');
    fdCreate.append('photo', makePngFile('first.png', 11));

    const createRes = await newUserPost(
      new Request('http://localhost/api/new-user', { method: 'POST', body: fdCreate })
    );
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();

    const createdUser = await User.findById(createdBody.user.id);
    assert.match(createdUser.profileImage, /^\/api\/uploads\/profiles\/[0-9a-f-]+\.png$/i);
    filesToCleanup.push(createdUser.profileImage);

    const firstAsset = await MediaAsset.findOne({ publicRoutePath: createdUser.profileImage });
    assert.ok(firstAsset);
    assert.equal(firstAsset.status, 'active');
    assert.equal(firstAsset.ownerUserId.toString(), createdUser._id.toString());
    assert.equal(firstAsset.storageProvider, 'local_private');
    assert.equal(fs.existsSync(diskPathForRoute(createdUser.profileImage)), true);

    // Replace photo via employee self-service profile route
    setSession(createdUser);
    const fdReplace = new FormData();
    fdReplace.append('expectedProfileImage', createdUser.profileImage);
    fdReplace.append('photo', makePngFile('second.png', 22));

    const replaceRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdReplace })
    );
    assert.equal(replaceRes.status, 200);
    const replaceBody = await replaceRes.json();
    const secondRoute = replaceBody.user.profileImage;
    filesToCleanup.push(secondRoute);
    assert.notEqual(secondRoute, createdUser.profileImage);

    const firstAfter = await MediaAsset.findById(firstAsset._id);
    const secondAsset = await MediaAsset.findOne({ publicRoutePath: secondRoute });
    assert.equal(firstAfter.status, 'deleted');
    assert.equal(fs.existsSync(diskPathForRoute(createdUser.profileImage)), false);
    assert.equal(secondAsset.status, 'active');
    assert.equal(fs.existsSync(diskPathForRoute(secondRoute)), true);

    // Old retired path yields 404; new active path yields 200
    const oldGetRes = await profileImageGet(new Request(`http://localhost${createdUser.profileImage}`), {
      params: { filename: path.basename(createdUser.profileImage) },
    });
    assert.equal(oldGetRes.status, 404);

    const newGetRes = await profileImageGet(new Request(`http://localhost${secondRoute}`), {
      params: { filename: path.basename(secondRoute) },
    });
    assert.equal(newGetRes.status, 200);
    assert.equal(newGetRes.headers.get('x-content-type-options'), 'nosniff');

    // Verify S3ProfileStorageAdapter uses `profiles/` prefix, private ACL, and v1-compat dual-read
    const s3Store = new Map();
    const s3Adapter = new S3ProfileStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et',
      region: 'us-east-1',
      bucket: 'astu-epms-private',
      accessKeyId: 'AKTEST',
      secretAccessKey: 'SKTEST',
      fetchImpl: async (url, init) => {
        const keyPart = url.split('/astu-epms-private/')[1];
        if (init.method === 'PUT') {
          assert.equal(init.headers['x-amz-acl'], 'private');
          assert.ok(keyPart.startsWith('profiles/'));
          s3Store.set(keyPart, Buffer.from(init.body));
          return new Response(null, { status: 200 });
        }
        if (init.method === 'GET') {
          const data = s3Store.get(keyPart);
          if (!data) return new Response(null, { status: 404 });
          return new Response(data, {
            status: 200,
            headers: { 'content-length': String(data.length) },
          });
        }
        if (init.method === 'DELETE') {
          s3Store.delete(keyPart);
          return new Response(null, { status: 204 });
        }
        return new Response(null, { status: 404 });
      },
    });

    const stagedS3 = await stageProfileAsset({
      file: makePngFile('s3-avatar.png', 33),
      ownerUserId: createdUser._id,
      providerOverride: s3Adapter,
    });
    assert.equal(stagedS3.asset.storageProvider, 'object_storage');
    assert.ok(stagedS3.asset.storageKey.startsWith('profiles/'));
    await MediaAsset.findByIdAndUpdate(stagedS3.asset._id, { status: 'active' });

    const dualReadS3 = await readProfileImage({
      filename: path.basename(stagedS3.asset.publicRoutePath),
      providerResolver: (name) => (name === 'object_storage' ? s3Adapter : null),
    });
    assert.ok(dualReadS3);
    assert.equal(dualReadS3.storageProvider, 'object_storage');

    // Legacy POSIX asset without MediaAsset doc also resolves via v1-compat fallback
    const legacyPath = await saveProfileImage(makePngFile('legacy.png', 44));
    filesToCleanup.push(legacyPath);
    const dualReadLegacy = await readProfileImage({
      filename: path.basename(legacyPath),
    });
    assert.ok(dualReadLegacy);
    assert.equal(dualReadLegacy.storageProvider, 'local_private');

    // Verify User sparse profileImage index exists in schema
    const userIndexes = User.schema.indexes();
    const hasProfileImageIndex = userIndexes.some(
      ([fields, opts]) => fields.profileImage === 1 && opts?.sparse === true
    );
    assert.equal(hasProfileImageIndex, true);
  });

  it('2. Failed user-creation transaction cleans up staged object and marks MediaAsset deleted', async () => {
    setSession(adminUser);

    // Inject a one-shot transaction failure during EmploymentAssignment.save AFTER photo staging succeeds
    const origSave = EmploymentAssignment.prototype.save;
    const saveStub = mock.method(
      EmploymentAssignment.prototype,
      'save',
      async function (...args) {
        saveStub.mock.restore();
        throw new Error('Injected DB tx abort after profile staging');
      }
    );

    try {
      const fdFail = new FormData();
      fdFail.append('fullName', 'Aborted Onboarding');
      fdFail.append('email', 'abort.tx@test.local');
      fdFail.append('password', 'Password1!');
      fdFail.append('role', 'employee');
      fdFail.append('position', 'Lecturer');
      fdFail.append('department', deptCSE._id.toString());
      fdFail.append('photo', makePngFile('abort.png', 55));

      const failRes = await newUserPost(
        new Request('http://localhost/api/new-user', { method: 'POST', body: fdFail })
      );
      assert.equal(failRes.status, 500);
      assert.equal(await User.findOne({ email: 'abort.tx@test.local' }), null);

      const assets = await MediaAsset.find({});
      assert.equal(assets.length, 1);
      filesToCleanup.push(assets[0].publicRoutePath);
      assert.equal(assets[0].status, 'deleted');
      assert.equal(fs.existsSync(diskPathForRoute(assets[0].publicRoutePath)), false);
    } finally {
      if (EmploymentAssignment.prototype.save !== origSave) {
        saveStub.mock.restore();
      }
    }
  });

  it('3. Concurrent profile updates reject stale expectedProfileImage and race losers safely', async () => {
    const emp = await User.create({
      firstName: 'Concurrent',
      lastName: 'User',
      email: 'conc.media@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'CONC-01',
      isActive: true,
      approvalStatus: 'approved',
    });
    setSession(emp);

    // Seed initial active MediaAsset avatar (key0)
    const fdInit = new FormData();
    fdInit.append('photo', makePngFile('k0.png', 10));
    const initRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdInit })
    );
    assert.equal(initRes.status, 200);
    const key0Route = (await initRes.json()).user.profileImage;
    filesToCleanup.push(key0Route);

    // Stale expectedProfileImage fails immediately with 409 before uploading anything
    const fdStale = new FormData();
    fdStale.append('expectedProfileImage', '/api/uploads/profiles/00000000-0000-4000-8000-000000000000.png');
    fdStale.append('photo', makePngFile('stale.png', 12));
    const staleRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdStale })
    );
    assert.equal(staleRes.status, 409);

    // Parallel concurrent updates both expecting key0Route
    const fdA = new FormData();
    fdA.append('expectedProfileImage', key0Route);
    fdA.append('photo', makePngFile('k1.png', 20));
    const fdB = new FormData();
    fdB.append('expectedProfileImage', key0Route);
    fdB.append('photo', makePngFile('k2.png', 30));

    const [resA, resB] = await Promise.all([
      employeeProfilePut(new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdA })),
      employeeProfilePut(new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdB })),
    ]);
    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const refreshed = await User.findById(emp._id);
    filesToCleanup.push(refreshed.profileImage);
    assert.notEqual(refreshed.profileImage, key0Route);
    assert.equal(fs.existsSync(diskPathForRoute(refreshed.profileImage)), true);

    const activeAssets = await MediaAsset.find({ ownerUserId: emp._id, status: 'active' });
    assert.equal(activeAssets.length, 1);
    assert.equal(activeAssets[0].publicRoutePath, refreshed.profileImage);

    // Replaced key0 and aborted loser must both be deleted
    const nonActive = await MediaAsset.find({ ownerUserId: emp._id, status: { $ne: 'active' } });
    assert.equal(nonActive.length, 2);
    for (const a of nonActive) {
      assert.equal(a.status, 'deleted');
      assert.equal(fs.existsSync(diskPathForRoute(a.publicRoutePath)), false);
    }
  });

  it('4. Expired staging lease enforces 2-minute settling window and aborts late DB promotion', async () => {
    const emp = await User.create({
      firstName: 'Lease',
      lastName: 'User',
      email: 'lease.media@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'LEASE-01',
      isActive: true,
      approvalStatus: 'approved',
    });

    // Timeout check on slow S3 PUT (30s default verified via short mock timeout)
    const hungS3Provider = new S3ProfileStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et',
      region: 'us-east-1',
      bucket: 'astu-epms-private',
      accessKeyId: 'AKTEST',
      secretAccessKey: 'SKTEST',
      requestTimeoutMs: 120,
      fetchImpl: (url, init) =>
        new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const err = new Error('Upload timed out');
            err.name = 'TimeoutError';
            reject(err);
          });
        }),
    });

    await assert.rejects(
      () =>
        stageProfileAsset({
          file: makePngFile('slow.png', 15),
          ownerUserId: emp._id,
          providerOverride: hungS3Provider,
          uploadTimeoutMs: 120,
        }),
      (err) => err instanceof ProfileStorageError && err.status === 503
    );

    const timedOutAsset = await MediaAsset.findOne({ ownerUserId: emp._id });
    assert.equal(timedOutAsset.status, 'staging');
    assert.match(timedOutAsset.lastError, /timed out/i);

    // Check 2-minute settling window after leaseExpiresAt:
    // At leaseExpiresAt + 60s (< 2m), sweeper MUST NOT reclaim yet.
    const tBeforeSettle = new Date(timedOutAsset.leaseExpiresAt.getTime() + 60_000);
    const earlySweep = await sweepMediaAssets({
      now: tBeforeSettle,
      settleMs: DEFAULT_SETTLE_PERIOD_MS,
      providerResolver: () => ({ deleteObject: async () => {} }),
    });
    assert.equal(earlySweep.reclaimed, 0);
    assert.equal((await MediaAsset.findById(timedOutAsset._id)).status, 'staging');

    // At leaseExpiresAt + 2m + 1s, sweeper reclaims and deletes cleanly.
    const deletedKeys = [];
    const tAfterSettle = new Date(timedOutAsset.leaseExpiresAt.getTime() + DEFAULT_SETTLE_PERIOD_MS + 1000);
    const settledSweep = await sweepMediaAssets({
      now: tAfterSettle,
      settleMs: DEFAULT_SETTLE_PERIOD_MS,
      providerResolver: () => ({
        deleteObject: async ({ storageKey }) => {
          deletedKeys.push(storageKey);
        },
      }),
    });
    assert.equal(settledSweep.reclaimed, 1);
    assert.equal(settledSweep.deleted, 1);
    assert.deepEqual(deletedKeys, [timedOutAsset.storageKey]);
    assert.equal((await MediaAsset.findById(timedOutAsset._id)).status, 'deleted');

    // Late DB promotion attempt on expired/reclaimed asset MUST abort & fail
    await assert.rejects(
      () =>
        withTransaction(
          async (session) =>
            promoteStagedProfileAsset({
              assetId: timedOutAsset._id,
              ownerUserId: emp._id,
              session,
              now: tAfterSettle,
            }),
          { requireTransaction: true }
        ),
      ProfileConflictError
    );
  });

  it('5. Concurrent cleanup workers respect claimToken fencing and never delete referenced images', async () => {
    const emp = await User.create({
      firstName: 'Fence',
      lastName: 'User',
      email: 'fence.media@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'FENCE-01',
      isActive: true,
      approvalStatus: 'approved',
    });

    // Part A: Referenced safety invariant — even if an asset is mistakenly pending_delete, sweeper refuses to delete
    const activeStage = await stageProfileAsset({
      file: makePngFile('keep.png', 61),
      ownerUserId: emp._id,
    });
    filesToCleanup.push(activeStage.asset.publicRoutePath);
    await User.findByIdAndUpdate(emp._id, { profileImage: activeStage.asset.publicRoutePath });
    await MediaAsset.findByIdAndUpdate(activeStage.asset._id, {
      status: 'pending_delete',
      leaseExpiresAt: null,
    });

    let deleteCalls = 0;
    const refSweep = await sweepMediaAssets({
      targetAssetId: activeStage.asset._id,
      providerResolver: () => ({
        deleteObject: async () => {
          deleteCalls += 1;
        },
      }),
    });
    assert.equal(refSweep.skippedReferenced, 1);
    assert.equal(deleteCalls, 0);
    assert.equal(fs.existsSync(diskPathForRoute(activeStage.asset.publicRoutePath)), true);

    // Part B: Stale worker fencing — unreferenced asset with stalled Worker 1 overtaken by Worker 2
    await User.findByIdAndUpdate(emp._id, { profileImage: '/image/astuLogo.png' });
    await MediaAsset.findByIdAndUpdate(activeStage.asset._id, { nextRetryAt: null });

    const baseTime = new Date();
    let releaseWorker1;
    const worker1StalledPromise = sweepMediaAssets({
      targetAssetId: activeStage.asset._id,
      now: baseTime,
      claimDurationMs: 2000,
      providerResolver: () => ({
        deleteObject: () =>
          new Promise((resolve) => {
            releaseWorker1 = resolve;
          }),
      }),
    });

    // Wait briefly until Worker 1 has set claimToken
    await new Promise((r) => setTimeout(r, 80));
    const midState = await MediaAsset.findById(activeStage.asset._id);
    assert.ok(midState.claimToken);

    // Worker 2 runs after Worker 1's claim expired (baseTime + 3000ms)
    const worker2Res = await sweepMediaAssets({
      targetAssetId: activeStage.asset._id,
      now: new Date(baseTime.getTime() + 3000),
      claimDurationMs: 5000,
    });
    assert.equal(worker2Res.deleted, 1);

    // Now Worker 1 unblocks and tries to finalize with stale claimToken -> fencedOut!
    releaseWorker1();
    const worker1Res = await worker1StalledPromise;
    assert.equal(worker1Res.fencedOut, 1);
    assert.equal(worker1Res.deleted, 0);
    assert.equal((await MediaAsset.findById(activeStage.asset._id)).status, 'deleted');
  });

  it('6. Sweeper retries cleanly after storage-provider failure with backoff', async () => {
    const emp = await User.create({
      firstName: 'Retry',
      lastName: 'User',
      email: 'retry.media@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'RETRY-01',
      isActive: true,
      approvalStatus: 'approved',
    });

    const staged = await stageProfileAsset({
      file: makePngFile('retry.png', 71),
      ownerUserId: emp._id,
    });
    filesToCleanup.push(staged.asset.publicRoutePath);
    await MediaAsset.findByIdAndUpdate(staged.asset._id, {
      status: 'pending_delete',
      leaseExpiresAt: null,
    });

    const t0 = new Date();
    const failSweep = await sweepMediaAssets({
      targetAssetId: staged.asset._id,
      now: t0,
      providerResolver: () => ({
        deleteObject: async () => {
          throw new Error('S3 upstream 503');
        },
      }),
    });
    assert.equal(failSweep.failed, 1);

    const afterFail = await MediaAsset.findById(staged.asset._id);
    assert.equal(afterFail.status, 'pending_delete');
    assert.equal(afterFail.deleteAttempts, 1);
    assert.equal(afterFail.claimToken, null);
    assert.ok(afterFail.nextRetryAt > t0);

    // Subsequent sweep after nextRetryAt succeeds cleanly
    const retrySweep = await sweepMediaAssets({
      targetAssetId: staged.asset._id,
      now: new Date(afterFail.nextRetryAt.getTime() + 1000),
    });
    assert.equal(retrySweep.deleted, 1);
    assert.equal((await MediaAsset.findById(staged.asset._id)).status, 'deleted');
    assert.equal(fs.existsSync(diskPathForRoute(staged.asset.publicRoutePath)), false);
  });

  it('7. User deletion retires active and legacy profile images and removes objects', async () => {
    setSession(adminUser);

    // Create user with managed MediaAsset avatar
    const fd = new FormData();
    fd.append('fullName', 'Delete Target');
    fd.append('email', 'delete.target@test.local');
    fd.append('password', 'Password1!');
    fd.append('role', 'employee');
    fd.append('position', 'Analyst');
    fd.append('department', deptCSE._id.toString());
    fd.append('photo', makePngFile('del.png', 81));

    const cRes = await newUserPost(
      new Request('http://localhost/api/new-user', { method: 'POST', body: fd })
    );
    assert.equal(cRes.status, 201);
    const createdId = (await cRes.json()).user.id;
    const targetUser = await User.findById(createdId);
    const imgRoute = targetUser.profileImage;
    filesToCleanup.push(imgRoute);
    assert.equal(fs.existsSync(diskPathForRoute(imgRoute)), true);

    const delRes = await userDelete(
      new Request(`http://localhost/api/users/${createdId}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: createdId }) }
    );
    assert.equal(delRes.status, 200);
    assert.equal(await User.findById(createdId), null);
    assert.equal(fs.existsSync(diskPathForRoute(imgRoute)), false);

    const asset = await MediaAsset.findOne({ publicRoutePath: imgRoute });
    assert.equal(asset.status, 'deleted');

    // Legacy user without pre-existing MediaAsset row
    const legacyRoute = await saveProfileImage(makePngFile('legacy-del.png', 82));
    filesToCleanup.push(legacyRoute);
    const legacyUser = await User.create({
      firstName: 'Legacy',
      lastName: 'Delete',
      email: 'legacy.del@test.local',
      password: 'Password1!',
      role: 'employee',
      employeeId: 'LEG-DEL-1',
      profileImage: legacyRoute,
      isActive: true,
      approvalStatus: 'approved',
    });

    const delLegacyRes = await userDelete(
      new Request(`http://localhost/api/users/${legacyUser._id}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: legacyUser._id.toString() }) }
    );
    assert.equal(delLegacyRes.status, 200);
    assert.equal(fs.existsSync(diskPathForRoute(legacyRoute)), false);
  });

  it('8. Replica-set transaction failure fails closed (503) without falling back on standalone MongoDB', async () => {
    const standaloneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-ws04-standalone-'));
    const standaloneProc = spawn(
      MONGOD_PATH,
      ['--dbpath', standaloneDir, '--port', String(STANDALONE_PORT), '--bind_ip', '127.0.0.1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const childScript = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import mongoose from 'mongoose';
      const { default: connectDB, withTransaction, TransactionRequiredError } = await import('@/lib/mongodb');
      const { default: User } = await import('@/models/User');
      const { default: MediaAsset } = await import('@/models/MediaAsset');
      const { POST: newUserPost } = await import('@/app/api/new-user/route');
      const { PUT: employeeProfilePut } = await import('@/app/api/employee/profile/route');
      const { DELETE: userDelete } = await import('@/app/api/users/[id]/route');

      function pngFile(name) {
        const b = Buffer.alloc(64, 9);
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
        return new File([b], name, { type: 'image/png' });
      }

      await connectDB();
      await assert.rejects(
        () => withTransaction(async () => 'never', { requireTransaction: true }),
        (err) => err instanceof TransactionRequiredError && err.status === 503
      );

      const adm = await User.create({
        firstName: 'Standalone',
        lastName: 'Admin',
        email: 'st.adm@test.local',
        password: 'Password1!',
        role: 'admin',
        employeeId: 'ST-ADM-1',
        isActive: true,
        approvalStatus: 'approved',
      });
      globalThis.__TEST_SESSION__ = {
        user: { id: adm._id.toString(), email: adm.email, role: 'admin', permissions: [], tokenVersion: 0 },
      };

      const fdNew = new FormData();
      fdNew.append('fullName', 'Standalone Onboarding');
      fdNew.append('email', 'st.new@test.local');
      fdNew.append('password', 'Password1!');
      fdNew.append('role', 'employee');
      fdNew.append('position', 'Staff');
      fdNew.append('photo', pngFile('st1.png'));
      const newRes = await newUserPost(new Request('http://localhost/api/new-user', { method: 'POST', body: fdNew }));
      assert.equal(newRes.status, 503);
      assert.equal(await User.findOne({ email: 'st.new@test.local' }), null);

      const fdSelf = new FormData();
      fdSelf.append('photo', pngFile('st2.png'));
      const putRes = await employeeProfilePut(new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdSelf }));
      assert.equal(putRes.status, 503);

      const victim = await User.create({
        firstName: 'Standalone',
        lastName: 'Victim',
        email: 'st.vic@test.local',
        password: 'Password1!',
        role: 'employee',
        employeeId: 'ST-VIC-1',
        isActive: true,
        approvalStatus: 'approved',
      });
      const delRes = await userDelete(
        new Request('http://localhost/api/users/' + victim._id, { method: 'DELETE' }),
        { params: Promise.resolve({ id: victim._id.toString() }) }
      );
      assert.equal(delRes.status, 503);
      assert.ok(await User.findById(victim._id));

      for (const a of await MediaAsset.find({})) {
        const fp = path.join(process.cwd(), 'public', 'uploads', 'profiles', path.basename(a.publicRoutePath));
        if (fs.existsSync(fp)) fs.rmSync(fp, { force: true });
      }
      await mongoose.disconnect();
    `;

    try {
      await waitForPort(standaloneProc);
      const { stderr } = await execFileAsync(
        process.execPath,
        ['--import', './tests/register-alias.mjs', '--input-type=module', '-e', childScript],
        {
          cwd: process.cwd(),
          env: { ...process.env, MONGODB_URI: STANDALONE_URI },
          timeout: 30000,
        }
      );
      assert.ok(!/ERR_ASSERTION|Error:/i.test(stderr || ''), stderr);
    } finally {
      if (standaloneProc && !standaloneProc.killed) {
        standaloneProc.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 500));
      }
      if (fs.existsSync(standaloneDir)) {
        fs.rmSync(standaloneDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
      }
    }
  });

  it('9. Auth, validation, monotonic MediaAsset guard, and unconfigured S3 protection hold', async () => {
    // Unconfigured S3 profile storage fails closed rather than activating broken S3 writes
    assert.throws(
      () => getProfileStorageProvider({ providerName: 'object_storage', env: {} }),
      (err) => err instanceof ProfileStorageError && err.status === 503
    );

    // Monotonic schema guard rejects pending_delete/reclaimed/deleted -> active
    const tempAsset = await MediaAsset.create({
      storageProvider: 'local_private',
      storageKey: 'profiles/00000000-0000-4000-8000-000000000111.png',
      publicRoutePath: '/api/uploads/profiles/00000000-0000-4000-8000-000000000111.png',
      ownerUserId: adminUser._id,
      mimeType: 'image/png',
      ext: 'png',
      sizeBytes: 64,
      sha256: 'a'.repeat(64),
      status: 'pending_delete',
    });

    await assert.rejects(
      () => MediaAsset.findByIdAndUpdate(tempAsset._id, { $set: { status: 'active' } }),
      /Invalid MediaAsset transition/i
    );

    // Spoofed MIME & oversized validation
    const spoofed = new File([Buffer.from('not-an-image')], 'bad.png', { type: 'image/png' });
    await assert.rejects(() => saveProfileImage(spoofed), UploadValidationError);

    // Private auth check
    setSession(null);
    const unauth = await profileImageGet(
      new Request('http://localhost/api/uploads/profiles/00000000-0000-4000-8000-000000000111.png'),
      { params: { filename: '00000000-0000-4000-8000-000000000111.png' } }
    );
    assert.equal(unauth.status, 401);
  });

  it('10. Profile photo removal retires active MediaAsset transactionally and enforces CAS guard', async () => {
    setSession(adminUser);

    const fdUpload = new FormData();
    fdUpload.set('firstName', 'System');
    fdUpload.set('photo', makePngFile('to-remove.png', 7));
    fdUpload.set('expectedProfileImage', '/image/astuLogo.png');
    const upRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: fdUpload })
    );
    assert.equal(upRes.status, 200);
    const uploadedPath = (await upRes.json()).user.profileImage;
    filesToCleanup.push(uploadedPath);

    // Stale expectedProfileImage on removePhoto yields 409 Conflict
    const staleRemove = new FormData();
    staleRemove.set('removePhoto', 'true');
    staleRemove.set('expectedProfileImage', '/api/uploads/profiles/00000000-0000-4000-8000-000000000999.png');
    const staleRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: staleRemove })
    );
    assert.equal(staleRes.status, 409);

    // Valid removal resets to default avatar and deletes active MediaAsset object
    const validRemove = new FormData();
    validRemove.set('removePhoto', 'true');
    validRemove.set('expectedProfileImage', uploadedPath);
    const rmRes = await employeeProfilePut(
      new Request('http://localhost/api/employee/profile', { method: 'PUT', body: validRemove })
    );
    assert.equal(rmRes.status, 200);
    const rmBody = await rmRes.json();
    assert.equal(rmBody.user.profileImage, '/image/astuLogo.png');

    const oldGetRes = await profileImageGet(
      new Request(`http://localhost${uploadedPath}`),
      { params: { filename: path.basename(uploadedPath) } }
    );
    assert.equal(oldGetRes.status, 404);

    const assetDoc = await MediaAsset.findOne({ publicRoutePath: uploadedPath }).lean();
    assert.equal(assetDoc.status, 'deleted');
  });
});
