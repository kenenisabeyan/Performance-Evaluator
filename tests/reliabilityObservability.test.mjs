import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import mongoose from 'mongoose';

const {
  getObservabilitySnapshot,
  getRecentTelemetryEventsForTest,
  logServerEvent,
  resetTelemetryForTest,
  sanitizeTelemetryDetail,
} = await import('../lib/observability/telemetry.js');

const {
  resolveSmtpTimeoutMs,
  sendTransactionalEmail,
} = await import('@/lib/notifications/emailAdapter');

const {
  checkDistributedRateLimit,
} = await import('@/lib/rateLimit');

const { recordAudit } = await import('@/lib/audit');
const { GET: getHealthRoute } = await import('@/app/api/health/route');
const { default: connectDB } = await import('@/lib/mongodb');

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';

async function getFreePort(start) {
  for (let p = start; p < start + 40; p++) {
    const free = await new Promise((resolve) => {
      const s = net.createServer();
      s.once('error', () => resolve(false));
      s.once('listening', () => s.close(() => resolve(true)));
      s.listen(p, '127.0.0.1');
    });
    if (free) return p;
  }
  throw new Error('No free local port');
}

describe('Order 03: Dependency Compatibility, Reliability & Observability Hardening', () => {
  it('1. Enforces peer dependency override without --legacy-peer-deps and hardened OCI CI workflow', () => {
    const root = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.equal(pkg.overrides?.['next-auth']?.nodemailer, '$nodemailer');
    assert.equal(pkg.dependencies?.nodemailer, '^10.6.7');

    const df = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
    assert.equal(df.includes('--legacy-peer-deps'), false);
    assert.equal(df.includes('USER 1001:1001'), true);

    const ciPath = path.join(root, '.github', 'workflows', 'release-ci.yml');
    assert.equal(fs.existsSync(ciPath), true);
    const ci = fs.readFileSync(ciPath, 'utf8');
    assert.equal(ci.includes('npm ci --ignore-scripts'), true);
    assert.equal(ci.includes('npm audit --omit=dev'), true);
    assert.equal(ci.includes('aquasecurity/trivy-action@v0.36.0'), true);
    assert.equal(/aquasecurity\/trivy-action@0\.\d+\.\d+/.test(ci), false);
    assert.equal(ci.includes('severity: CRITICAL,HIGH'), true);
  });

  it('2. Sanitizes structured server logs to prevent secret and PII leakage', () => {
    resetTelemetryForTest();
    const clean = sanitizeTelemetryDetail({
      password: 'SecretPassword123!',
      mongodb_uri: 'mongodb+srv://user:pass@cluster',
      email: 'staff@astu.edu.et',
      healthToken: 'secret-health-token',
      errorCode: 'ETIMEDOUT',
      count: 4,
    });
    assert.equal(clean.password, '[REDACTED]');
    assert.equal(clean.mongodb_uri, '[REDACTED]');
    assert.equal(clean.email, '[REDACTED]');
    assert.equal(clean.healthToken, '[REDACTED]');
    assert.equal(clean.errorCode, 'ETIMEDOUT');
    assert.equal(clean.count, 4);

    const evt = logServerEvent({
      level: 'warn',
      event: 'test_event',
      correlationId: 'corr-123',
      detail: { smtpPass: 'do-not-leak', reason: 'timeout' },
    });
    assert.equal(evt.detail.smtpPass, '[REDACTED]');
    assert.equal(evt.detail.reason, 'timeout');
  });

  it('3. Enforces bounded SMTP timeouts, retries once on transient error, and does not retry 5xx failures', async () => {
    resetTelemetryForTest();
    assert.equal(resolveSmtpTimeoutMs({ SMTP_TIMEOUT_MS: '60000' }), 15000);
    assert.equal(resolveSmtpTimeoutMs({ SMTP_TIMEOUT_MS: '100' }), 5000);

    const smtpEnv = {
      ENABLE_EMAIL_DELIVERY: 'true',
      SMTP_HOST: 'smtp.synthetic.test',
      SMTP_PORT: '587',
      SMTP_FROM: 'noreply@synthetic.test',
      SMTP_USER: 'mailer',
      SMTP_PASS: 'SecretSmtpPass_99!',
      SMTP_TIMEOUT_MS: '3500',
    };

    let transientCalls = 0;
    let closedCount = 0;
    const retryRes = await sendTransactionalEmail({
      to: 'recipient@synthetic.test',
      subject: 'Test Subject',
      text: 'Hello',
      html: '<p>Hello</p>',
      env: smtpEnv,
      retryDelayMs: 5,
      createTransportImpl: (cfg) => {
        assert.equal(cfg.connectionTimeout, 3500);
        assert.equal(cfg.greetingTimeout, 3500);
        assert.equal(cfg.socketTimeout, 3500);
        return {
          sendMail: async () => {
            transientCalls += 1;
            if (transientCalls === 1) {
              const e = new Error('Connection timed out');
              e.code = 'ETIMEDOUT';
              throw e;
            }
            return { messageId: 'msg-retry-ok' };
          },
          close: () => {
            closedCount += 1;
          },
        };
      },
    });
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.attempts, 2);
    assert.equal(closedCount, 2);

    let permanentCalls = 0;
    const permRes = await sendTransactionalEmail({
      to: 'recipient@synthetic.test',
      subject: 'Test Subject',
      text: 'Hello',
      html: '<p>Hello</p>',
      env: smtpEnv,
      retryDelayMs: 5,
      createTransportImpl: () => ({
        sendMail: async () => {
          permanentCalls += 1;
          const e = new Error('550 Mailbox unavailable');
          e.responseCode = 550;
          throw e;
        },
        close: () => {},
      }),
    });
    assert.equal(permRes.ok, false);
    assert.equal(permRes.emailStatus, 'failed');
    assert.equal(permanentCalls, 1);

    const snap = getObservabilitySnapshot();
    assert.equal(snap.counters.emailSent, 1);
    assert.equal(snap.counters.emailFailures, 1);
  });

  it('4. Tracks Redis outage fail-closed telemetry and burst blocks without leaking tokens', async () => {
    resetTelemetryForTest();
    const env = {
      REDIS_REST_URL: 'https://redis.synthetic.test',
      REDIS_REST_TOKEN: 'SuperSecretRedisToken_Minimum24Chars',
      REDIS_STRICT_MODE: 'true',
      REDIS_ATOMIC_MODE: 'lua_eval',
    };

    const failClosed = await checkDistributedRateLimit('login:ip:1.2.3.4', {
      windowMs: 60000,
      max: 5,
      env,
      fetchImpl: async () => {
        throw new Error('connect ETIMEDOUT');
      },
    });
    assert.equal(failClosed.allowed, false);
    assert.equal(failClosed.backend, 'redis_unavailable');

    const burstBlocked = await checkDistributedRateLimit('login:ip:1.2.3.4', {
      windowMs: 60000,
      max: 5,
      env,
      fetchImpl: async () =>
        new Response(JSON.stringify({ result: [6, 45000] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(burstBlocked.allowed, false);

    const snap = getObservabilitySnapshot();
    assert.equal(snap.counters.rateLimitOutages, 1);
    assert.equal(snap.counters.rateLimitBlocks, 1);
    assert.equal(snap.counters.criticalSecurityEvents, 1);
    const eventsJson = JSON.stringify(getRecentTelemetryEventsForTest());
    assert.equal(eventsJson.includes('SuperSecretRedisToken_Minimum24Chars'), false);
  });

  it('5. Recovers database connection cleanly after disconnect and exposes authorized-only health telemetry', async () => {
    resetTelemetryForTest();
    const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-rel-obs-db-'));
    const dbPort = await getFreePort(27091);
    const mongod = spawn(
      MONGOD_PATH,
      ['--port', String(dbPort), '--dbpath', dbDir, '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const poll = () => {
        const s = net.connect(dbPort, '127.0.0.1');
        s.on('connect', () => {
          s.destroy();
          resolve();
        });
        s.on('error', () => {
          s.destroy();
          if (Date.now() > deadline) reject(new Error('mongod timeout'));
          else setTimeout(poll, 120);
        });
      };
      poll();
    });

    const prevUri = process.env.MONGODB_URI;
    const prevHealthToken = process.env.HEALTH_CHECK_TOKEN;
    try {
      await mongoose.disconnect().catch(() => {});
      process.env.MONGODB_URI = `mongodb://127.0.0.1:${dbPort}/astu_obs_test`;
      process.env.HEALTH_CHECK_TOKEN = 'ObsHealthToken_Minimum24Chars!!';

      await connectDB();
      assert.equal(mongoose.connection.readyState, 1);

      // Simulate unexpected disconnection and verify automatic recovery via connectDB()
      await mongoose.disconnect();
      assert.equal(mongoose.connection.readyState, 0);
      await connectDB();
      assert.equal(mongoose.connection.readyState, 1);

      const snapBeforeAuditErr = getObservabilitySnapshot();
      assert.ok(snapBeforeAuditErr.counters.dbDisconnects >= 1);

      // Verify critical security audit telemetry and audit write-failure propagation
      const actorId = new mongoose.Types.ObjectId();
      const targetId = new mongoose.Types.ObjectId();
      await recordAudit({
        actor: { _id: actorId, role: 'admin' },
        action: 'USER_STATUS_CHANGED',
        targetEntity: 'User',
        targetId,
        summary: 'Synthetic status change check',
      });
      assert.equal(getObservabilitySnapshot().counters.criticalSecurityEvents >= 1, true);

      await assert.rejects(
        () =>
          recordAudit({
            actor: { _id: actorId, role: 'admin' },
            action: 'INVALID_AUDIT_ENUM_VALUE',
            targetEntity: 'User',
            targetId,
            summary: 'Must increment auditFailures and reject cleanly',
          }),
        /ValidationError/
      );
      assert.equal(getObservabilitySnapshot().counters.auditFailures >= 1, true);

      // Public probe must NEVER leak observability or counters
      const pubRes = await getHealthRoute(new Request('http://localhost/api/health?probe=live'));
      const pubBody = await pubRes.json();
      assert.equal(pubRes.status, 200);
      assert.equal(pubBody.observability, undefined);

      // Unauthenticated full detail must reject cleanly
      const unauthDetail = await getHealthRoute(new Request('http://localhost/api/health?detail=full'));
      assert.equal(unauthDetail.status, 401);

      // Authorized health token returns 200 with observability & mediaAssets queue health
      const authDetail = await getHealthRoute(
        new Request('http://localhost/api/health?detail=full', {
          headers: { 'x-health-token': process.env.HEALTH_CHECK_TOKEN },
        })
      );
      const authBody = await authDetail.json();
      assert.equal(authDetail.status, 200);
      assert.equal(typeof authBody.observability?.uptimeSeconds, 'number');
      assert.equal(typeof authBody.observability?.counters?.dbDisconnects, 'number');
      assert.equal(authBody.observability?.mediaAssets?.available, true);
      assert.equal(typeof authBody.observability?.mediaAssets?.pendingDeleteCount, 'number');
    } finally {
      await mongoose.disconnect().catch(() => {});
      if (prevUri !== undefined) process.env.MONGODB_URI = prevUri;
      else delete process.env.MONGODB_URI;
      if (prevHealthToken !== undefined) process.env.HEALTH_CHECK_TOKEN = prevHealthToken;
      else delete process.env.HEALTH_CHECK_TOKEN;
      mongod.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      fs.rmSync(dbDir, { recursive: true, force: true });
    }
  });
});
