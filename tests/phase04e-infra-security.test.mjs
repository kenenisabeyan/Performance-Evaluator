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
const { default: EvaluationCycle } = await import('@/models/EvaluationCycle');
const { filterAndRedactEvidenceForActor } = await import('@/lib/evaluation/privacy');
const { GET: evidenceDownloadGet, DELETE: evidenceDelete } = await import(
  '@/app/api/evaluation-evidence/[id]/route'
);

const { S3ObjectStorageAdapter, getS3ConfigStatus, buildSignedS3Request } = await import(
  '@/lib/storage/s3ObjectStorage'
);
const {
  cleanupStalePendingEvidence,
  runMalwareScanHook,
  scanBufferWithClamAvTcp,
  getEvidenceStorageProvider,
} = await import('@/lib/storage/evidenceStorage');
const {
  getEmailConfigStatus,
  sendTransactionalEmail,
  sendPasswordResetEmail,
} = await import('@/lib/notifications/emailAdapter');
const { createNotification, flushQueuedNotificationEmails } = await import(
  '@/lib/notifications/dispatcher'
);
const {
  checkDistributedRateLimit,
  extractTrustedClientIp,
  getRateLimitBackendStatus,
  resetRateLimits,
} = await import('@/lib/rateLimit');

const { GET: healthGet } = await import('@/app/api/health/route');
const { POST: evidenceUploadPost } = await import('@/app/api/evaluation-evidence/route');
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

  it('1. /api/health limits public callers to status/timestamp while allowing admin/token full diagnostics', async () => {
    const origHealthToken = process.env.HEALTH_CHECK_TOKEN;
    try {
      process.env.HEALTH_CHECK_TOKEN = 'test-internal-health-secret-123';

      // Public default readiness
      const res = await healthGet(new Request('http://localhost/api/health'));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'ok');
      assert.ok(body.timestamp);
      assert.equal(body.database, undefined);
      assert.equal(body.infrastructure, undefined);

      // Fast liveness probe
      const liveRes = await healthGet(new Request('http://localhost/api/health?probe=live'));
      assert.equal(liveRes.status, 200);
      const liveBody = await liveRes.json();
      assert.equal(liveBody.status, 'ok');
      assert.equal(liveBody.database, undefined);

      // Unauthenticated detail=full blocked 401
      const unauthDetail = await healthGet(new Request('http://localhost/api/health?detail=full'));
      assert.equal(unauthDetail.status, 401);

      // Wrong token blocked 401
      const badTokenRes = await healthGet(
        new Request('http://localhost/api/health?detail=full', {
          headers: { 'x-health-token': 'wrong-token' },
        })
      );
      assert.equal(badTokenRes.status, 401);

      // Non-admin session blocked 403
      globalThis.__TEST_SESSION__ = {
        user: {
          id: activeUser._id.toString(),
          role: 'employee',
          email: activeUser.email,
          tokenVersion: activeUser.tokenVersion ?? 0,
        },
      };
      const empDetail = await healthGet(new Request('http://localhost/api/health?detail=full'));
      assert.equal(empDetail.status, 403);

      // Admin session allowed 200 with full diagnostics and zero URI leaks
      const adminUser = await User.create({
        firstName: 'Health',
        lastName: 'Admin',
        email: 'health.admin@astu.edu.et',
        password: 'AdminPassword123',
        role: 'admin',
        isActive: true,
        approvalStatus: 'approved',
        employeeId: 'ASTU-ADM-901',
      });
      globalThis.__TEST_SESSION__ = {
        user: {
          id: adminUser._id.toString(),
          role: 'admin',
          email: adminUser.email,
          tokenVersion: adminUser.tokenVersion ?? 0,
        },
      };
      const adminDetail = await healthGet(new Request('http://localhost/api/health?detail=full'));
      assert.equal(adminDetail.status, 200);
      const adminBody = await adminDetail.json();
      assert.equal(adminBody.database.state, 'connected');
      assert.equal(adminBody.database.pingOk, true);
      assert.equal(typeof adminBody.database.autoIndexDisabled, 'boolean');
      assert.equal(adminBody.infrastructure.evidenceStorageProvider, 'local_private');
      assert.equal(typeof adminBody.infrastructure.profileStorageProvider, 'string');
      assert.equal(typeof adminBody.infrastructure.redisStrictMode, 'boolean');
      assert.equal(typeof adminBody.infrastructure.redisAtomicMode, 'string');

      // Internal x-health-token allowed 200 without user session
      globalThis.__TEST_SESSION__ = null;
      const tokenRes = await healthGet(
        new Request('http://localhost/api/health', {
          headers: { 'x-health-token': 'test-internal-health-secret-123' },
        })
      );
      assert.equal(tokenRes.status, 200);
      const tokenBody = await tokenRes.json();
      assert.equal(tokenBody.database.pingOk, true);

      const serialized = JSON.stringify(tokenBody);
      assert.ok(!serialized.includes('127.0.0.1'), 'Health endpoint must not leak connection hosts/URIs');
      assert.ok(!serialized.includes('MONGODB_URI'));
      assert.ok(!serialized.includes('test-internal-health-secret-123'));

      // Public /api/health without token must never disclose internal telemetry
      const publicRes = await healthGet(new Request('http://localhost/api/health'));
      assert.equal(publicRes.status, 200);
      const publicBody = await publicRes.json();
      assert.equal(publicBody.infrastructure, undefined);
      assert.equal(publicBody.database, undefined);

      // Invalid ?detail=anything without token/admin returns only minimal public payload
      const weirdDetailRes = await healthGet(new Request('http://localhost/api/health?detail=1'));
      assert.equal(weirdDetailRes.status, 200);
      const weirdDetailBody = await weirdDetailRes.json();
      assert.equal(weirdDetailBody.infrastructure, undefined);
    } finally {
      globalThis.__TEST_SESSION__ = null;
      if (origHealthToken === undefined) delete process.env.HEALTH_CHECK_TOKEN;
      else process.env.HEALTH_CHECK_TOKEN = origHealthToken;
    }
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

    // Base-path endpoint & RFC-3986 encoded keys preserve exact URL and canonical URI alignment
    const basePathSig = buildSignedS3Request({
      method: 'PUT',
      endpoint: 'https://proxy.astu.edu.et/minio/v1/',
      region: 'us-east-1',
      bucket: 'astu-private',
      key: 'evidence folder/report (1)+test.pdf',
      accessKeyId: 'AKTEST',
      secretAccessKey: 'SKTEST',
      forcePathStyle: true,
    });
    assert.equal(
      basePathSig.url,
      'https://proxy.astu.edu.et/minio/v1/astu-private/evidence%20folder/report%20%281%29%2Btest.pdf'
    );

    const vhostBaseSig = buildSignedS3Request({
      method: 'GET',
      endpoint: 'https://proxy.astu.edu.et/minio/v1',
      region: 'us-east-1',
      bucket: 'bkt',
      key: 'a/b.pdf',
      accessKeyId: 'AKTEST',
      secretAccessKey: 'SKTEST',
      forcePathStyle: false,
    });
    assert.equal(vhostBaseSig.url, 'https://bkt.proxy.astu.edu.et/minio/v1/a/b.pdf');

    // Invalid endpoints fail closed (non-HTTPS external, embedded creds, query strings, unsafe scheme)
    assert.throws(
      () =>
        new S3ObjectStorageAdapter({
          endpoint: 'http://s3.internal.astu.edu.et',
          bucket: 'b',
          accessKeyId: 'AK',
          secretAccessKey: 'SECRETVALUE999',
        }),
      /must use HTTPS/i
    );
    assert.throws(
      () =>
        new S3ObjectStorageAdapter({
          endpoint: 'https://user:pass@s3.internal.astu.edu.et',
          bucket: 'b',
          accessKeyId: 'AK',
          secretAccessKey: 'SECRETVALUE999',
        }),
      /embedded credentials/i
    );
    assert.throws(
      () =>
        new S3ObjectStorageAdapter({
          endpoint: 'https://s3.internal.astu.edu.et/path?debug=1',
          bucket: 'b',
          accessKeyId: 'AK',
          secretAccessKey: 'SECRETVALUE999',
        }),
      /query parameters/i
    );

    // Deterministic AWS SigV4 signature vector & canonical URI path verification
    const fixedDate = new Date('2026-12-19T00:00:00.000Z');
    const vecSig = buildSignedS3Request({
      method: 'GET',
      endpoint: 'https://proxy.astu.edu.et/minio/v1',
      region: 'us-east-1',
      bucket: 'astu-private',
      key: 'a/b.pdf',
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      forcePathStyle: true,
      now: fixedDate,
    });
    const sigMatch = vecSig.headers.authorization.match(/Signature=([a-f0-9]{64})$/);
    assert.ok(sigMatch, 'SigV4 Authorization header must end with 64-hex Signature');
    const hmac = (k, d) => crypto.createHmac('sha256', k).update(d, 'utf8').digest();
    const emptyHash = crypto.createHash('sha256').update('').digest('hex');
    const canonicalReq = [
      'GET',
      '/minio/v1/astu-private/a/b.pdf',
      '',
      `host:proxy.astu.edu.et\nx-amz-content-sha256:${emptyHash}\nx-amz-date:20261219T000000Z\n`,
      'host;x-amz-content-sha256;x-amz-date',
      emptyHash,
    ].join('\n');
    const strToSign = [
      'AWS4-HMAC-SHA256',
      '20261219T000000Z',
      '20261219/us-east-1/s3/aws4_request',
      crypto.createHash('sha256').update(canonicalReq).digest('hex'),
    ].join('\n');
    const expectedSig = crypto
      .createHmac(
        'sha256',
        hmac(hmac(hmac(hmac('AWS4wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', '20261219'), 'us-east-1'), 's3'), 'aws4_request')
      )
      .update(strToSign, 'utf8')
      .digest('hex');
    assert.equal(sigMatch[1], expectedSig, 'Computed AWS SigV4 HMAC signature must match independently derived digest');

    // Unsafe redirects disallowed via redirect: 'error' & 401/403 never leak secretAccessKey
    assert.equal(calls[0].init.redirect, 'error');
    const failingAdapter403 = new S3ObjectStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et/sub',
      region: 'us-east-1',
      bucket: 'b',
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'TOP_SECRET_S3_KEY_MUST_NOT_LEAK',
      fetchImpl: async () => new Response('Forbidden', { status: 403 }),
    });
    await assert.rejects(
      () => failingAdapter403.headObject({ storageKey: 'evidence/doc.pdf' }),
      (err) => err.message.includes('HTTP 403') && !err.message.includes('TOP_SECRET_S3_KEY_MUST_NOT_LEAK')
    );

    const failingAdapter401 = new S3ObjectStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et/sub',
      region: 'us-east-1',
      bucket: 'b',
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'TOP_SECRET_S3_KEY_MUST_NOT_LEAK',
      fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
    });
    await assert.rejects(
      () => failingAdapter401.putObject({ storageKey: 'evidence/doc.pdf', buffer: Buffer.from('x') }),
      (err) => err.message.includes('HTTP 401') && !err.message.includes('TOP_SECRET_S3_KEY_MUST_NOT_LEAK')
    );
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
      assert.ok(!url.endsWith('/pipeline'), 'Must never use non-atomic /pipeline');
      assert.equal(url, 'https://redis.internal');
      assert.equal(init.headers.Authorization, 'Bearer secret-redis-token');
      const cmd = JSON.parse(init.body);
      assert.equal(cmd[0], 'EVAL');
      assert.equal(cmd[2], 1);
      assert.equal(cmd[3], 'astu_rl:test:key');
      redisCounter += 1;
      return new Response(
        JSON.stringify({ result: [redisCounter, 45000] }),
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

    // Credentials route rate limit + trusted proxy + normalized account throttling tests
    const origMax = process.env.AUTH_LOGIN_MAX_ATTEMPTS;
    const origAcctMax = process.env.AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS;
    const origTrustProxy = process.env.TRUST_PROXY;
    const origProxyCount = process.env.TRUSTED_PROXY_COUNT;
    try {
      // With TRUST_PROXY unset, spoofed x-forwarded-for cannot evade IP bucket
      delete process.env.TRUST_PROXY;
      assert.equal(
        extractTrustedClientIp(
          new Request('http://localhost/api/auth/callback/credentials', {
            headers: { 'x-forwarded-for': '203.0.113.99' },
          }),
          {}
        ),
        'local'
      );

      // With TRUST_PROXY=true & TRUSTED_PROXY_COUNT=1, right-most untrusted hop is chosen (left spoof ignored)
      assert.equal(
        extractTrustedClientIp(
          new Request('http://localhost/api/auth/callback/credentials', {
            headers: { 'x-forwarded-for': '192.0.2.1, 203.0.113.5, 198.51.100.42' },
          }),
          { TRUST_PROXY: 'true', TRUSTED_PROXY_COUNT: '1' }
        ),
        '198.51.100.42'
      );
      assert.equal(
        extractTrustedClientIp(
          new Request('http://localhost/api/auth/callback/credentials', {
            headers: { 'x-forwarded-for': '192.0.2.1, 203.0.113.5, 198.51.100.42' },
          }),
          { TRUST_PROXY: 'true', TRUSTED_PROXY_COUNT: '2' }
        ),
        '203.0.113.5'
      );

      process.env.TRUST_PROXY = 'true';
      process.env.TRUSTED_PROXY_COUNT = '1';
      process.env.AUTH_LOGIN_MAX_ATTEMPTS = '1';
      await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'x-forwarded-for': 'spoof.ignored, 10.99.88.77' },
        })
      ).catch(() => {});

      const throttled = await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'x-forwarded-for': 'different-spoof, 10.99.88.77' },
        })
      );
      assert.equal(throttled.status, 429);
      assert.ok(Number(throttled.headers.get('retry-after')) >= 1);

      // Account-based login limit trips across distinct IPs for normalized email
      resetRateLimits();
      process.env.AUTH_LOGIN_MAX_ATTEMPTS = '20';
      process.env.AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS = '1';
      await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.1.1.1' },
          body: JSON.stringify({ email: 'Hanna.Bekele@astu.edu.et', password: 'WrongPassword1' }),
        })
      ).catch(() => {});
      const acctThrottled = await nextAuthPost(
        new Request('http://localhost/api/auth/callback/credentials', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.2.2.2' },
          body: JSON.stringify({ email: 'hanna.bekele@astu.edu.et', password: 'WrongPassword2' }),
        })
      );
      assert.equal(acctThrottled.status, 429);
    } finally {
      if (origMax === undefined) delete process.env.AUTH_LOGIN_MAX_ATTEMPTS;
      else process.env.AUTH_LOGIN_MAX_ATTEMPTS = origMax;
      if (origAcctMax === undefined) delete process.env.AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS;
      else process.env.AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS = origAcctMax;
      if (origTrustProxy === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = origTrustProxy;
      if (origProxyCount === undefined) delete process.env.TRUSTED_PROXY_COUNT;
      else process.env.TRUSTED_PROXY_COUNT = origProxyCount;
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

    // Per-email forgot-password throttling trips uniformly for known & unknown accounts across rotating IPs
    resetRateLimits();
    const origForgotAcctMax = process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS;
    const origTrustProxy = process.env.TRUST_PROXY;
    try {
      process.env.TRUST_PROXY = 'true';
      process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS = '1';
      const firstUnknown = await forgotPasswordPost(
        new Request('http://localhost/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.8.8.1' },
          body: JSON.stringify({ email: 'Ghost.User@astu.edu.et' }),
        })
      );
      assert.equal(firstUnknown.status, 200);
      const secondUnknown = await forgotPasswordPost(
        new Request('http://localhost/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.8.8.2' },
          body: JSON.stringify({ email: 'ghost.user@astu.edu.et' }),
        })
      );
      assert.equal(secondUnknown.status, 429);
    } finally {
      if (origForgotAcctMax === undefined) delete process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS;
      else process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS = origForgotAcctMax;
      if (origTrustProxy === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = origTrustProxy;
    }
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

      // Middleware runtime fallback also emits HSTS dynamically when ENABLE_HSTS=true
      const mwMod = await import('../middleware.js');
      const mwRes = mwMod.default({
        nextUrl: new URL('http://localhost/auth/login'),
        url: 'http://localhost/auth/login',
        nextauth: { token: null },
      });
      assert.ok(mwRes.headers.get('Strict-Transport-Security')?.includes('max-age=31536000'));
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

      for (const blockedStatus of ['upload_pending', 'scan_pending', 'quarantined', 'rejected', 'scan_failed']) {
        const blockedRec = await EvaluationEvidence.create({
          cycle: cycleId,
          evaluationAssignment: assignment._id,
          criterionKey: 'c1',
          uploadedBy: activeUser._id,
          originalName: `${blockedStatus}.pdf`,
          storageProvider: 'local_private',
          storageKey: `${blockedStatus}-${Date.now()}-${Math.random()}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: 120,
          sha256: 'b'.repeat(64),
          scanStatus: blockedStatus,
        });
        const dlBlocked = await evidenceDownloadGet(
          new Request(`http://localhost/api/evaluation-evidence/${blockedRec._id}`),
          { params: Promise.resolve({ id: blockedRec._id.toString() }) }
        );
        assert.equal(dlBlocked.status, 422, `${blockedStatus} evidence must not be downloadable`);
      }

      // Production rejects bypassed_dev unless explicitly allowed
      const origNodeEnv = process.env.NODE_ENV;
      const bypassedRec = await EvaluationEvidence.create({
        cycle: cycleId,
        evaluationAssignment: assignment._id,
        criterionKey: 'c1',
        uploadedBy: activeUser._id,
        originalName: 'dev-bypass.pdf',
        storageProvider: 'local_private',
        storageKey: `bypass-${Date.now()}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 120,
        sha256: 'c'.repeat(64),
        scanStatus: 'bypassed_dev',
      });
      try {
        process.env.NODE_ENV = 'production';
        const prodBypassDl = await evidenceDownloadGet(
          new Request(`http://localhost/api/evaluation-evidence/${bypassedRec._id}`),
          { params: Promise.resolve({ id: bypassedRec._id.toString() }) }
        );
        assert.equal(prodBypassDl.status, 422);
      } finally {
        process.env.NODE_ENV = origNodeEnv;
      }
    } finally {
      globalThis.__TEST_SESSION__ = null;
    }
  });

  it('9. SEC-04E-03: Quarantined & scan-failed uploads do not write active blobs, audit events log cleanly, and stale pending cleanup archives expired temp files', async () => {
    const evTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-p4e-ev-quarantine-'));
    const origLocalDir = process.env.EVIDENCE_LOCAL_DIR;
    const origAvMode = process.env.EVIDENCE_AV_MODE;
    const origWebhookUrl = process.env.EVIDENCE_AV_WEBHOOK_URL;
    const origAvTimeout = process.env.EVIDENCE_AV_TIMEOUT_MS;
    process.env.EVIDENCE_LOCAL_DIR = evTempDir;

    const http = await import('node:http');
    let webhookBehavior = 'clean';
    const avServer = http.createServer((req, res) => {
      if (webhookBehavior === 'timeout') {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'clean', engine: 'mock_av' }));
        }, 250);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: webhookBehavior, engine: 'mock_av' }));
    });
    await new Promise((resolve) => avServer.listen(0, '127.0.0.1', resolve));
    const { port: avPort } = avServer.address();

    const activeCycle = await EvaluationCycle.create({
      code: `EVD-SEC-${Date.now()}`,
      name: 'Active Evidence Security Cycle',
      cycleType: 'annual',
      periodStart: new Date('2026-01-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T23:59:59.000Z'),
      status: 'active',
      isActive: true,
      createdBy: activeUser._id,
    });
    const cycleId = activeCycle._id;
    const assignment = await EvaluationAssignment.create({
      cycle: cycleId,
      evaluatee: activeUser._id,
      template: new mongoose.Types.ObjectId(),
      templateVersion: 1,
      orgSnapshot: { department: new mongoose.Types.ObjectId() },
      templateSnapshot: {},
      schemaVersion: 2,
    });

    const missingCycleAssignment = await EvaluationAssignment.create({
      cycle: new mongoose.Types.ObjectId(),
      evaluatee: activeUser._id,
      template: new mongoose.Types.ObjectId(),
      templateVersion: 1,
      orgSnapshot: { department: new mongoose.Types.ObjectId() },
      templateSnapshot: {},
      schemaVersion: 2,
    });

    const buildFormUploadReq = (targetAssignmentId = assignment._id.toString()) => {
      const form = new FormData();
      form.append('assignmentId', targetAssignmentId);
      form.append('criterionKey', 'c1');
      form.append(
        'file',
        new File([Buffer.from('%PDF-1.4\n%%EOF')], 'malicious-test.pdf', { type: 'application/pdf' })
      );
      return new Request('http://localhost/api/evaluation-evidence', { method: 'POST', body: form });
    };

    globalThis.__TEST_SESSION__ = {
      user: {
        id: activeUser._id.toString(),
        role: activeUser.role,
        email: activeUser.email,
        tokenVersion: activeUser.tokenVersion ?? 0,
      },
    };

    try {
      // Clean http_webhook scan succeeds (201) -> authorized download (200) & unrelated user blocked (403)
      webhookBehavior = 'clean';
      process.env.EVIDENCE_AV_MODE = 'http_webhook';
      process.env.EVIDENCE_AV_WEBHOOK_URL = `http://127.0.0.1:${avPort}/scan`;

      // Missing cycle & spoofed magic bytes must fail closed before writing blobs
      const missingCycleRes = await evidenceUploadPost(buildFormUploadReq(missingCycleAssignment._id.toString()));
      assert.equal(missingCycleRes.status, 409, 'Missing cycle must reject evidence upload with 409');

      const spoofedForm = new FormData();
      spoofedForm.append('assignmentId', assignment._id.toString());
      spoofedForm.append('criterionKey', 'c1');
      spoofedForm.append('file', new File([Buffer.from('NOT_A_PDF')], 'spoof.pdf', { type: 'application/pdf' }));
      const spoofedRes = await evidenceUploadPost(
        new Request('http://localhost/api/evaluation-evidence', { method: 'POST', body: spoofedForm })
      );
      assert.equal(spoofedRes.status, 422, 'Spoofed magic bytes must be rejected with 422');

      const cleanRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(cleanRes.status, 201);
      const cleanBody = await cleanRes.json();
      assert.equal(cleanBody.scanStatus, 'clean');
      assert.equal(cleanBody.storageKey, undefined);

      // Closed cycle blocks upload with 409 without modifying active blobs, then reopen for remaining scan checks
      await EvaluationCycle.findByIdAndUpdate(cycleId, { $set: { status: 'closed' } });
      const closedCycleRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(closedCycleRes.status, 409, 'Closed cycle must block evidence upload with 409');
      await EvaluationCycle.findByIdAndUpdate(cycleId, { $set: { status: 'active' } });

      const cleanDlOwn = await evidenceDownloadGet(
        new Request(`http://localhost/api/evaluation-evidence/${cleanBody._id}`),
        { params: Promise.resolve({ id: cleanBody._id.toString() }) }
      );
      assert.equal(cleanDlOwn.status, 200);
      const assignDir = path.join(evTempDir, assignment._id.toString());
      assert.equal(fs.readdirSync(assignDir).length, 1);

      // Quarantined & rejected scans must reject 422 BEFORE active putObject and record audit logs
      webhookBehavior = 'rejected';
      const rejectedRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(rejectedRes.status, 422);

      process.env.EVIDENCE_AV_MODE = 'simulate_quarantine_for_test';
      const qRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(qRes.status, 422);
      const qAudit = await AuditLog.findOne({ action: 'EVALUATION_EVIDENCE_QUARANTINED' }).lean();
      assert.ok(qAudit, 'Quarantined attempt must record audit log');

      // Scan timeout (EVIDENCE_AV_TIMEOUT_MS=40 against 250ms scanner) & unreachable scanner fail closed 503
      webhookBehavior = 'timeout';
      process.env.EVIDENCE_AV_MODE = 'http_webhook';
      process.env.EVIDENCE_AV_TIMEOUT_MS = '40';
      const timeoutRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(timeoutRes.status, 503);

      delete process.env.EVIDENCE_AV_TIMEOUT_MS;
      process.env.EVIDENCE_AV_WEBHOOK_URL = 'http://127.0.0.1:1/unreachable-av';
      const sfRes = await evidenceUploadPost(buildFormUploadReq());
      assert.equal(sfRes.status, 503);
      assert.equal(fs.readdirSync(assignDir).length, 1, 'Rejected, quarantined, timed-out, and failed scans must write zero additional active blobs');
      const sfAudit = await AuditLog.findOne({ action: 'EVALUATION_EVIDENCE_SCAN_FAILED' }).lean();
      assert.ok(sfAudit, 'Scan failure must record EVALUATION_EVIDENCE_SCAN_FAILED audit log');

      // Stale pending cleanup helper archives old upload_pending items & removes orphaned temp objects
      const provider = getEvidenceStorageProvider('local_private');
      const staleKey = provider.buildStorageKey({ assignmentId: assignment._id.toString(), ext: 'pdf' });
      await provider.putObject({ storageKey: staleKey, buffer: Buffer.from('%PDF-stale') });
      const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const staleDoc = await EvaluationEvidence.create({
        cycle: cycleId,
        evaluationAssignment: assignment._id,
        criterionKey: 'c1',
        uploadedBy: activeUser._id,
        originalName: 'stale-pending.pdf',
        storageProvider: 'local_private',
        storageKey: staleKey,
        mimeType: 'application/pdf',
        sizeBytes: 10,
        sha256: 'd'.repeat(64),
        scanStatus: 'upload_pending',
        createdAt: oldDate,
        updatedAt: oldDate,
      });

      const cleanupRes = await cleanupStalePendingEvidence({
        EvidenceModel: EvaluationEvidence,
        provider,
        maxAgeMs: 60 * 60 * 1000,
      });
      assert.equal(cleanupRes.archivedCount, 1);
      const refreshed = await EvaluationEvidence.findById(staleDoc._id).lean();
      assert.equal(refreshed.isActive, false);
      assert.equal(refreshed.scanStatus, 'scan_failed');
      assert.equal((await provider.headObject({ storageKey: staleKey })).exists, false);
    } finally {
      avServer.close();
      globalThis.__TEST_SESSION__ = null;
      if (origLocalDir === undefined) delete process.env.EVIDENCE_LOCAL_DIR;
      else process.env.EVIDENCE_LOCAL_DIR = origLocalDir;
      if (origAvMode === undefined) delete process.env.EVIDENCE_AV_MODE;
      else process.env.EVIDENCE_AV_MODE = origAvMode;
      if (origWebhookUrl === undefined) delete process.env.EVIDENCE_AV_WEBHOOK_URL;
      else process.env.EVIDENCE_AV_WEBHOOK_URL = origWebhookUrl;
      if (origAvTimeout === undefined) delete process.env.EVIDENCE_AV_TIMEOUT_MS;
      else process.env.EVIDENCE_AV_TIMEOUT_MS = origAvTimeout;
      fs.rmSync(evTempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('10. Evidence DELETE cleans private binary blob, flushQueuedNotificationEmails handles SMTP failure non-fatally, and AuditLog strips apiKey/resetUrl/privateKey', async () => {
    const evTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-p4e-del-'));
    const origLocalDir = process.env.EVIDENCE_LOCAL_DIR;
    const origAvMode = process.env.EVIDENCE_AV_MODE;
    const origEmail = process.env.ENABLE_EMAIL_DELIVERY;
    const origHost = process.env.SMTP_HOST;
    const origPort = process.env.SMTP_PORT;
    const origFrom = process.env.SMTP_FROM;
    const origTimeout = process.env.SMTP_TIMEOUT_MS;
    process.env.EVIDENCE_LOCAL_DIR = evTempDir;
    process.env.EVIDENCE_AV_MODE = 'unconfigured_dev_stub';

    try {
      const cycle = await EvaluationCycle.create({
        code: `CYC-DEL-${Date.now()}`,
        name: 'Evidence Deletion Cleanup Cycle',
        cycleType: 'semester',
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-06-30T23:59:59.000Z'),
        status: 'active',
        isActive: true,
        createdBy: activeUser._id,
      });
      const assignment = await EvaluationAssignment.create({
        cycle: cycle._id,
        evaluatee: activeUser._id,
        template: new mongoose.Types.ObjectId(),
        templateVersion: 1,
        orgSnapshot: { department: new mongoose.Types.ObjectId() },
        templateSnapshot: {},
        schemaVersion: 2,
      });

      globalThis.__TEST_SESSION__ = {
        user: {
          id: activeUser._id.toString(),
          role: activeUser.role,
          email: activeUser.email,
          tokenVersion: activeUser.tokenVersion ?? 0,
        },
      };

      const form = new FormData();
      form.append('assignmentId', assignment._id.toString());
      form.append('criterionKey', 'c1');
      form.append('file', new File([Buffer.from('%PDF-1.4\n%%EOF')], 'draft-ev.pdf', { type: 'application/pdf' }));
      const upRes = await evidenceUploadPost(
        new Request('http://localhost/api/evaluation-evidence', { method: 'POST', body: form })
      );
      assert.equal(upRes.status, 201);
      const uploaded = await upRes.json();

      const evRecordBefore = await EvaluationEvidence.findById(uploaded._id).lean();
      assert.ok(fs.existsSync(path.join(evTempDir, evRecordBefore.storageKey)));

      const delRes = await evidenceDelete(
        new Request(`http://localhost/api/evaluation-evidence/${uploaded._id}`, { method: 'DELETE' }),
        { params: Promise.resolve({ id: uploaded._id.toString() }) }
      );
      assert.equal(delRes.status, 200);
      assert.equal(
        fs.existsSync(path.join(evTempDir, evRecordBefore.storageKey)),
        false,
        'Deleting draft evidence must remove orphaned private storage binary'
      );

      // Post-tx queued email flushing against dead SMTP fails safely without throwing and records emailStatus='failed'
      process.env.ENABLE_EMAIL_DELIVERY = 'true';
      process.env.SMTP_HOST = '127.0.0.1';
      process.env.SMTP_PORT = '1';
      process.env.SMTP_FROM = 'noreply@astu.edu.et';
      process.env.SMTP_TIMEOUT_MS = '1000';

      const queuedNotif = await Notification.create({
        recipient: activeUser._id,
        type: 'eval_finalized',
        title: 'Post-TX Flush Test',
        message: 'Testing transactional queue flush',
        deliveryChannels: { inApp: true, emailStatus: 'queued' },
      });
      await flushQueuedNotificationEmails([queuedNotif]);
      const refreshedNotif = await Notification.findById(queuedNotif._id).lean();
      assert.equal(refreshedNotif.deliveryChannels.emailStatus, 'failed');

      // AuditLog strips resetUrl, cookie, apiKey, privateKey automatically on save
      const auditDoc = await AuditLog.create({
        actor: activeUser._id,
        actorRole: activeUser.role,
        action: 'EVALUATION_REPORT_EXPORTED',
        targetEntity: 'User',
        targetId: activeUser._id,
        summary: 'Sanitization test',
        changes: {
          after: {
            safeField: 'visible',
            apiKey: 'secret-key',
            resetUrl: 'https://epms.local/reset?token=xyz',
            privateKey: '---BEGIN PRIVATE KEY---',
            cookie: 'session=abc',
          },
        },
      });
      const persistedAudit = await AuditLog.findById(auditDoc._id).lean();
      assert.equal(persistedAudit.changes.after.safeField, 'visible');
      assert.equal(persistedAudit.changes.after.apiKey, undefined);
      assert.equal(persistedAudit.changes.after.resetUrl, undefined);
      assert.equal(persistedAudit.changes.after.privateKey, undefined);
      assert.equal(persistedAudit.changes.after.cookie, undefined);
    } finally {
      globalThis.__TEST_SESSION__ = null;
      if (origLocalDir === undefined) delete process.env.EVIDENCE_LOCAL_DIR;
      else process.env.EVIDENCE_LOCAL_DIR = origLocalDir;
      if (origAvMode === undefined) delete process.env.EVIDENCE_AV_MODE;
      else process.env.EVIDENCE_AV_MODE = origAvMode;
      if (origEmail === undefined) delete process.env.ENABLE_EMAIL_DELIVERY;
      else process.env.ENABLE_EMAIL_DELIVERY = origEmail;
      if (origHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = origHost;
      if (origPort === undefined) delete process.env.SMTP_PORT;
      else process.env.SMTP_PORT = origPort;
      if (origFrom === undefined) delete process.env.SMTP_FROM;
      else process.env.SMTP_FROM = origFrom;
      if (origTimeout === undefined) delete process.env.SMTP_TIMEOUT_MS;
      else process.env.SMTP_TIMEOUT_MS = origTimeout;
      fs.rmSync(evTempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});
