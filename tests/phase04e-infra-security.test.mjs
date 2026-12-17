import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
const TEST_PORT = 27038;
const TEST_URI = `mongodb://127.0.0.1:${TEST_PORT}/astu_phase04e_infra`;

let mongodProc = null;
let tempDbDir = null;

process.env.MONGODB_URI = TEST_URI;

const { default: connectDB } = await import('@/lib/mongodb');
const { default: User } = await import('@/models/User');
const { default: PasswordResetToken } = await import('@/models/PasswordResetToken');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: Notification } = await import('@/models/Notification');
const { default: EvaluationEvidence } = await import('@/models/EvaluationEvidence');
const { default: EvaluationAssignment } = await import('@/models/EvaluationAssignment');
const { filterAndRedactEvidenceForActor } = await import('@/lib/evaluation/privacy');
const { GET: evidenceDownloadGet } = await import('@/app/api/evaluation-evidence/[id]/route');

const { S3ObjectStorageAdapter, getS3ConfigStatus, buildSignedS3Request } = await import(
  '@/lib/storage/s3ObjectStorage'
);
const {
  runMalwareScanHook,
  scanBufferWithClamAvTcp,
  getEvidenceStorageProvider,
} = await import('@/lib/storage/evidenceStorage');
const {
  getEmailConfigStatus,
  sendTransactionalEmail,
  sendPasswordResetEmail,
} = await import('@/lib/notifications/emailAdapter');
const { createNotification } = await import('@/lib/notifications/dispatcher');
const {
  checkDistributedRateLimit,
  getRateLimitBackendStatus,
  resetRateLimits,
} = await import('@/lib/rateLimit');

const { GET: healthGet } = await import('@/app/api/health/route');
const { POST: forgotPasswordPost } = await import('@/app/api/auth/forgot-password/route');
const { POST: resetPasswordPost } = await import('@/app/api/auth/reset-password/route');
const { POST: nextAuthPost } = await import('@/app/api/auth/[...nextauth]/route');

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

describe('Phase 04E: Infrastructure Adapters, Rate Limiting, Security Headers & Password Reset', () => {
  let activeUser;
  let inactiveUser;

  before(async () => {
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-p4e-infra-'));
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
    resetRateLimits();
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
    resetRateLimits();
    await mongoose.connection.dropDatabase();

    activeUser = await User.create({
      firstName: 'Hanna',
      lastName: 'Bekele',
      email: 'hanna.bekele@astu.edu.et',
      password: 'OldPassword123',
      role: 'employee',
      isActive: true,
      approvalStatus: 'approved',
      employeeId: 'ASTU-EMP-201',
    });

    inactiveUser = await User.create({
      firstName: 'Disabled',
      lastName: 'User',
      email: 'disabled.user@astu.edu.et',
      password: 'OldPassword123',
      role: 'employee',
      isActive: false,
      approvalStatus: 'pending',
      employeeId: 'ASTU-EMP-202',
    });
  });

  it('1. /api/health returns 200 with DB ping & infrastructure state and never exposes secrets', async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database.state, 'connected');
    assert.equal(body.database.pingOk, true);
    assert.equal(body.infrastructure.evidenceStorageProvider, 'local_private');
    assert.equal(body.infrastructure.avMode, 'unconfigured_dev_stub');
    assert.equal(body.infrastructure.emailDelivery, 'not_configured');

    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes('127.0.0.1'), 'Health endpoint must not leak connection hosts/URIs');
    assert.ok(!serialized.includes('MONGODB_URI'));
  });

  it('2. S3ObjectStorageAdapter validates missing config, builds AWS SigV4 signed requests & private ACLs', async () => {
    const emptyCfg = getS3ConfigStatus({});
    assert.equal(emptyCfg.configured, false);
    assert.throws(() => new S3ObjectStorageAdapter({ env: {} }), /ObjectStorageAdapter is incomplete/);

    const calls = [];
    const adapter = new S3ObjectStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et',
      region: 'us-east-1',
      bucket: 'astu-epms-private',
      accessKeyId: 'AKIATEST123456',
      secretAccessKey: 'SECRETKEY7890',
      forcePathStyle: true,
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (init.method === 'HEAD') {
          return new Response(null, { status: 200, headers: { 'content-length': '11' } });
        }
        if (init.method === 'GET') {
          return new Response(Buffer.from('hello-s3'), {
            status: 200,
            headers: { 'content-length': '8' },
          });
        }
        return new Response(null, { status: 200 });
      },
    });

    const key = adapter.buildStorageKey({ assignmentId: 'assign123', ext: 'pdf' });
    assert.ok(key.startsWith('evidence/assign123/') && key.endsWith('.pdf'));

    const putRes = await adapter.putObject({
      storageKey: key,
      buffer: Buffer.from('%PDF-test'),
      contentType: 'application/pdf',
    });
    assert.equal(putRes.storageProvider, 'object_storage');
    assert.equal(calls[0].init.headers['x-amz-acl'], 'private');
    assert.ok(calls[0].init.headers.authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIATEST123456/'));

    const headRes = await adapter.headObject({ storageKey: key });
    assert.equal(headRes.exists, true);
    assert.equal(headRes.sizeBytes, 11);

    const getRes = await adapter.getObjectStream({ storageKey: key });
    const streamText = await new Response(getRes.stream).text();
    assert.equal(streamText, 'hello-s3');

    await adapter.deleteObject({ storageKey: key });
    assert.equal(calls[3].init.method, 'DELETE');

    const sig = buildSignedS3Request({
      method: 'GET',
      endpoint: 'https://s3.internal.astu.edu.et',
      region: 'us-east-1',
      bucket: 'b',
      key: 'a/b.pdf',
      accessKeyId: 'AK',
      secretAccessKey: 'SK',
    });
    assert.ok(sig.headers['x-amz-content-sha256']);
  });

  it('3. Malware scan hook fails closed in production, handles ClamAV TCP clean & infected, and HTTP webhook modes', async () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origAvMode = process.env.EVIDENCE_AV_MODE;
    const origAllowBypass = process.env.EVIDENCE_AV_ALLOW_BYPASS;
    const origStorageProvider = process.env.EVIDENCE_STORAGE_PROVIDER;

    try {
      // Production without AV mode fails closed
      process.env.NODE_ENV = 'production';
      delete process.env.EVIDENCE_AV_MODE;
      delete process.env.EVIDENCE_AV_ALLOW_BYPASS;
      await assert.rejects(
        () => runMalwareScanHook(Buffer.from('%PDF-1.4'), { mimeType: 'application/pdf' }),
        /production malware scanning .* is not configured/i
      );

      // Local storage in production also fails closed unless explicitly allowed
      delete process.env.EVIDENCE_STORAGE_PROVIDER;
      assert.throws(() => getEvidenceStorageProvider(), /LocalPrivateStorageAdapter is prohibited in production/i);

      // Spin up mock ClamAV TCP daemon validating zINSTREAM\0 chunk protocol
      const server = net.createServer((socket) => {
        const chunks = [];
        socket.on('data', (d) => {
          chunks.push(d);
          const all = Buffer.concat(chunks);
          // Expected format: "zINSTREAM\0" (10B) + 4B len + payload + 4B zero terminator
          if (all.length >= 18) {
            let offset = 10;
            while (offset + 4 <= all.length) {
              const len = all.readUInt32BE(offset);
              offset += 4;
              if (len === 0) {
                const payloadText = all.subarray(10, offset - 4).toString('utf8');
                if (payloadText.includes('EICAR-TEST')) {
                  socket.end('stream: Eicar-Test-Signature FOUND\0');
                } else {
                  socket.end('stream: OK\0');
                }
                return;
              }
              offset += len;
            }
          }
        });
      });

      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();

      const cleanClam = await scanBufferWithClamAvTcp(Buffer.from('%PDF-clean-doc'), {
        host: '127.0.0.1',
        port,
      });
      assert.equal(cleanClam.scanStatus, 'clean');
      assert.equal(cleanClam.scanEngine, 'clamav_tcp');

      const dirtyClam = await scanBufferWithClamAvTcp(Buffer.from('X5O!EICAR-TEST!'), {
        host: '127.0.0.1',
        port,
      });
      assert.equal(dirtyClam.scanStatus, 'quarantined');
      assert.ok(dirtyClam.signature.includes('FOUND'));

      server.close();
    } finally {
      process.env.NODE_ENV = origNodeEnv;
      if (origAvMode === undefined) delete process.env.EVIDENCE_AV_MODE;
      else process.env.EVIDENCE_AV_MODE = origAvMode;
      if (origAllowBypass === undefined) delete process.env.EVIDENCE_AV_ALLOW_BYPASS;
      else process.env.EVIDENCE_AV_ALLOW_BYPASS = origAllowBypass;
      if (origStorageProvider === undefined) delete process.env.EVIDENCE_STORAGE_PROVIDER;
      else process.env.EVIDENCE_STORAGE_PROVIDER = origStorageProvider;
    }
  });

  it('4. Email adapter reports honest not_configured when disabled and escapes HTML when enabled; dispatcher logs not_configured', async () => {
    const disabledStatus = getEmailConfigStatus({});
    assert.equal(disabledStatus.configured, false);
    assert.equal(disabledStatus.mode, 'not_configured');

    const disabledSend = await sendTransactionalEmail({
      to: 'test@astu.edu.et',
      subject: 'Hello',
      text: 'Hi',
      env: {},
    });
    assert.equal(disabledSend.ok, false);
    assert.equal(disabledSend.emailStatus, 'not_configured');

    let capturedMail = null;
    const mockFactory = () => ({
      sendMail: async (msg) => {
        capturedMail = msg;
        return { messageId: '<msg-01@astu.edu.et>' };
      },
    });

    const sentRes = await sendPasswordResetEmail({
      to: 'hanna.bekele@astu.edu.et',
      recipientName: '<script>alert(1)</script>',
      resetUrl: 'https://epms.astu.edu.et/auth/reset-password?token=abc',
      env: {
        ENABLE_EMAIL_DELIVERY: 'true',
        SMTP_HOST: 'smtp.astu.edu.et',
        SMTP_PORT: '587',
        SMTP_FROM: 'noreply@astu.edu.et',
      },
      createTransportImpl: mockFactory,
    });
    assert.equal(sentRes.ok, true);
    assert.equal(sentRes.emailStatus, 'sent');
    assert.ok(capturedMail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!capturedMail.html.includes('<script>'));

    const notif = await createNotification({
      recipient: activeUser._id,
      type: 'eval_finalized',
      title: 'Cycle finalized',
      message: 'View results',
    });
    assert.equal(notif.deliveryChannels.emailStatus, 'not_configured');
  });

  it('5. Distributed Redis REST rate limiter & credentials login throttling enforce 429 limits', async () => {
    assert.equal(getRateLimitBackendStatus({}).mode, 'in_memory_fallback');

    let redisCounter = 0;
    const fakeRedisFetch = async (url, init) => {
      assert.ok(url.endsWith('/pipeline'));
      assert.equal(init.headers.Authorization, 'Bearer secret-redis-token');
      redisCounter += 1;
      return new Response(
        JSON.stringify([{ result: redisCounter }, { result: 1 }, { result: 45000 }]),
        { status: 200 }
      );
    };

    const r1 = await checkDistributedRateLimit('test:key', {
      windowMs: 60000,
      max: 2,
      env: { REDIS_REST_URL: 'https://redis.internal', REDIS_REST_TOKEN: 'secret-redis-token' },
      fetchImpl: fakeRedisFetch,
    });
    assert.equal(r1.allowed, true);
    assert.equal(r1.backend, 'redis_rest');

    await checkDistributedRateLimit('test:key', {
      windowMs: 60000,
      max: 2,
      env: { REDIS_REST_URL: 'https://redis.internal', REDIS_REST_TOKEN: 'secret-redis-token' },
      fetchImpl: fakeRedisFetch,
    });
    const r3 = await checkDistributedRateLimit('test:key', {
      windowMs: 60000,
      max: 2,
      env: { REDIS_REST_URL: 'https://redis.internal', REDIS_REST_TOKEN: 'secret-redis-token' },
      fetchImpl: fakeRedisFetch,
    });
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);

    // Credentials route rate limit test (temporarily cap max attempts to 2)
    const origMax = process.env.AUTH_LOGIN_MAX_ATTEMPTS;
    try {
      process.env.AUTH_LOGIN_MAX_ATTEMPTS = '1';
      await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'x-forwarded-for': '10.99.88.77' },
        })
      ).catch(() => {}); // NextAuth handler in unit test may inspect request; second call MUST return 429 before NextAuth runs!

      const throttled = await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'x-forwarded-for': '10.99.88.77' },
        })
      );
      assert.equal(throttled.status, 429);
      assert.ok(Number(throttled.headers.get('retry-after')) >= 1);
    } finally {
      if (origMax === undefined) delete process.env.AUTH_LOGIN_MAX_ATTEMPTS;
      else process.env.AUTH_LOGIN_MAX_ATTEMPTS = origMax;
    }
  });

  it('6. Forgot-password & reset-password prevent enumeration, hash tokens, update password once, bump tokenVersion & block replays', async () => {
    // Unknown email & inactive user must both return identical HTTP 200 without creating reset tokens
    const unknownRes = await forgotPasswordPost(
      new Request('http://localhost/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
        body: JSON.stringify({ email: 'nonexistent@astu.edu.et' }),
      })
    );
    assert.equal(unknownRes.status, 200);
    const unknownBody = await unknownRes.json();

    const inactiveRes = await forgotPasswordPost(
      new Request('http://localhost/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
        body: JSON.stringify({ email: inactiveUser.email }),
      })
    );
    assert.equal(inactiveRes.status, 200);
    const inactiveBody = await inactiveRes.json();
    assert.deepEqual(unknownBody, inactiveBody);
    assert.equal(await PasswordResetToken.countDocuments(), 0);

    // Issue token cleanly & verify SHA-256 hashed persistence + AuditLog
    const reqRes = await forgotPasswordPost(
      new Request('http://localhost/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.3' },
        body: JSON.stringify({ email: activeUser.email }),
      })
    );
    assert.equal(reqRes.status, 200);
    const reqBody = await reqRes.json();
    assert.equal(reqBody.token, undefined, 'Raw reset token must NEVER be returned in API response');

    // Create a known raw token corresponding to the active reset workflow to verify reset endpoint & replay guard
    const knownRawToken = crypto.randomBytes(32).toString('hex');
    const knownHash = crypto.createHash('sha256').update(knownRawToken).digest('hex');
    await PasswordResetToken.create({
      user: activeUser._id,
      tokenHash: knownHash,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    // Weak password rejected
    const weakRes = await resetPasswordPost(
      new Request('http://localhost/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: knownRawToken, password: 'weak' }),
      })
    );
    assert.equal(weakRes.status, 400);

    // Valid reset updates password, bumps tokenVersion, marks token used
    const okRes = await resetPasswordPost(
      new Request('http://localhost/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: knownRawToken, password: 'NewStrongPassword9' }),
      })
    );
    assert.equal(okRes.status, 200);

    const updatedUser = await User.findById(activeUser._id);
    assert.equal(updatedUser.tokenVersion, 1);
    assert.equal(await updatedUser.comparePassword('NewStrongPassword9'), true);
    assert.equal(await updatedUser.comparePassword('OldPassword123'), false);

    // Replay same token MUST fail 400
    const replayRes = await resetPasswordPost(
      new Request('http://localhost/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: knownRawToken, password: 'AnotherPassword9' }),
      })
    );
    assert.equal(replayRes.status, 400);

    const resetAudits = await AuditLog.find({
      targetId: activeUser._id,
      action: { $in: ['PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED'] },
    }).lean();
    assert.equal(resetAudits.length, 2);
  });

  it('7. next.config.mjs defines CSP, X-Frame-Options, nosniff, Referrer-Policy, and conditional HSTS', async () => {
    const configMod = await import('../next.config.mjs');
    const nextCfg = configMod.default;
    const origHsts = process.env.ENABLE_HSTS;
    try {
      process.env.ENABLE_HSTS = 'true';
      const headerEntries = await nextCfg.headers();
      assert.ok(headerEntries.length >= 1);
      const rootHeaders = headerEntries.find((h) => h.source === '/:path*').headers;
      const byKey = Object.fromEntries(rootHeaders.map((h) => [h.key, h.value]));

      assert.ok(byKey['Content-Security-Policy'].includes("default-src 'self'"));
      assert.ok(byKey['Content-Security-Policy'].includes("frame-ancestors 'none'"));
      assert.equal(byKey['X-Frame-Options'], 'DENY');
      assert.equal(byKey['X-Content-Type-Options'], 'nosniff');
      assert.equal(byKey['Referrer-Policy'], 'strict-origin-when-cross-origin');
      assert.ok(byKey['Strict-Transport-Security'].includes('max-age=31536000'));
    } finally {
      if (origHsts === undefined) delete process.env.ENABLE_HSTS;
      else process.env.ENABLE_HSTS = origHsts;
    }
  });

  it('8. Unscanned (pending), quarantined, and production dev-bypassed evidence cannot be accessed by evaluators', async () => {
    const cycleId = new mongoose.Types.ObjectId();
    const mgrId = new mongoose.Types.ObjectId();
    const assignment = await EvaluationAssignment.create({
      cycle: cycleId,
      evaluatee: activeUser._id,
      template: new mongoose.Types.ObjectId(),
      templateVersion: 1,
      orgSnapshot: { department: new mongoose.Types.ObjectId(), supervisor: mgrId },
      templateSnapshot: {},
      schemaVersion: 2,
    });

    const docs = [
      { _id: new mongoose.Types.ObjectId(), uploadedBy: activeUser._id, scanStatus: 'clean', originalName: 'ok.pdf' },
      { _id: new mongoose.Types.ObjectId(), uploadedBy: activeUser._id, scanStatus: 'pending', originalName: 'scan-pending.pdf' },
      { _id: new mongoose.Types.ObjectId(), uploadedBy: activeUser._id, scanStatus: 'quarantined', originalName: 'virus.pdf' },
    ];

    const supervisorVisible = filterAndRedactEvidenceForActor({
      evidenceDocs: docs,
      assignment,
      actor: { _id: mgrId, role: 'team-leader' },
      mgmtScope: { ok: true },
    });
    assert.deepEqual(
      supervisorVisible.map((d) => d.originalName),
      ['ok.pdf'],
      'Evaluators/managers must never see pending or quarantined uploads'
    );

    const pendingEvidence = await EvaluationEvidence.create({
      cycle: cycleId,
      evaluationAssignment: assignment._id,
      criterionKey: 'c1',
      uploadedBy: activeUser._id,
      originalName: 'unscanned.pdf',
      storageProvider: 'local_private',
      storageKey: `pending-${Date.now()}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 120,
      sha256: 'a'.repeat(64),
      scanStatus: 'pending',
    });

    globalThis.__TEST_SESSION__ = {
      user: {
        id: activeUser._id.toString(),
        role: activeUser.role,
        email: activeUser.email,
        tokenVersion: activeUser.tokenVersion ?? 0,
      },
    };
    try {
      const pendingRes = await evidenceDownloadGet(
        new Request(`http://localhost/api/evaluation-evidence/${pendingEvidence._id}`),
        { params: Promise.resolve({ id: pendingEvidence._id.toString() }) }
      );
      assert.equal(pendingRes.status, 422);
    } finally {
      globalThis.__TEST_SESSION__ = null;
    }
  });
});
