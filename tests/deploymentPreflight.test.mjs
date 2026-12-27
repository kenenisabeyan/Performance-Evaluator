import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const { validateDeploymentEnvironment } = await import('@/lib/config/deploymentEnv');
const { getEvidenceStorageProvider, EvidenceValidationError } = await import('@/lib/storage/evidenceStorage');
const { S3ObjectStorageAdapter } = await import('@/lib/storage/s3ObjectStorage');
const { getEmailConfigStatus, sendTransactionalEmail } = await import('@/lib/notifications/emailAdapter');
const { probeRedisRateLimitCapability } = await import('@/lib/rateLimit');
const { enforceStartupGate } = await import('@/instrumentation');

function buildValidStagingEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    STAGING_DEPLOYMENT_AUTHORIZED: 'true',
    STAGING_AUTHORIZATION_REF: 'AUTH-04S-SIGNED-2026-12',
    STAGING_MONGODB_URI: 'mongodb://stgUser:stgPass@10.20.30.40:27017/astu_staging?replicaSet=rs0',
    NEXTAUTH_SECRET: 'StagingSuperRandomSecretValue32CharsMinimum!!',
    NEXTAUTH_URL: 'https://epms-staging.astu.edu.et',
    HEALTH_CHECK_TOKEN: 'HealthToken24CharsMinimum!!',
    TRUST_PROXY: 'true',
    TRUSTED_PROXY_COUNT: '1',
    ENABLE_HSTS: 'true',
    EVIDENCE_STORAGE_PROVIDER: 'object_storage',
    PROFILE_STORAGE_PROVIDER: 'object_storage',
    S3_ENDPOINT: 'https://s3.internal.astu.edu.et/minio/staging',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'astu-epms-staging-private',
    S3_ACCESS_KEY_ID: 'AKIATESTSTAGING',
    S3_SECRET_ACCESS_KEY: 'SuperSecretStagingS3CredentialKey!!',
    EVIDENCE_AV_MODE: 'clamav_tcp',
    CLAMAV_HOST: '10.20.30.50',
    CLAMAV_PORT: '3310',
    REDIS_REST_URL: 'https://redis-staging.internal.astu.edu.et',
    REDIS_REST_TOKEN: 'StagingRedisRestToken!!',
    REDIS_STRICT_MODE: 'true',
    REDIS_ATOMIC_MODE: 'lua_eval',
    ENABLE_EMAIL_DELIVERY: 'true',
    SMTP_HOST: 'smtp-staging.astu.edu.et',
    SMTP_PORT: '587',
    SMTP_FROM: 'noreply-staging@astu.edu.et',
    ...overrides,
  };
}

describe('Workstream 07A: Deployment Preflight & Fail-Closed Production Guards', () => {
  it('1. Accepts a complete, hardened staging environment and never echoes secret values', () => {
    const env = buildValidStagingEnv();
    const res = validateDeploymentEnvironment(env, { target: 'staging', requireSmtp: true });
    assert.equal(res.ok, true, `Unexpected preflight errors: ${JSON.stringify(res.errors)}`);
    assert.equal(res.errors.length, 0);
    const serialized = JSON.stringify(res);
    assert.ok(!serialized.includes(env.NEXTAUTH_SECRET));
    assert.ok(!serialized.includes(env.S3_SECRET_ACCESS_KEY));
    assert.ok(!serialized.includes(env.REDIS_REST_TOKEN));
    assert.ok(!serialized.includes(env.HEALTH_CHECK_TOKEN));
  });

  it('2. Rejects unsafe local storage, dev AV bypasses, weak secrets, insecure proxy settings, non-atomic Redis, and staging Atlas URIs', () => {
    const unsafe = buildValidStagingEnv({
      NODE_ENV: 'development',
      STAGING_MONGODB_URI: 'mongodb+srv://user:pass@cluster0.abcde.mongodb.net/prod',
      NEXTAUTH_SECRET: 'dev-secret',
      NEXTAUTH_URL: 'http://epms-staging.astu.edu.et',
      HEALTH_CHECK_TOKEN: 'short',
      TRUST_PROXY: 'false',
      ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD: 'true',
      EVIDENCE_STORAGE_PROVIDER: 'local_private',
      PROFILE_STORAGE_PROVIDER: 'local_private',
      S3_ENDPOINT: 'https://s3.internal.astu.edu.et/bad%ZZ',
      S3_ALLOW_INSECURE_HTTP: 'true',
      EVIDENCE_AV_ALLOW_BYPASS: 'true',
      EVIDENCE_AV_MODE: 'unconfigured_dev_stub',
      REDIS_STRICT_MODE: 'false',
      REDIS_ATOMIC_MODE: 'pipeline',
      ENABLE_STUDENT_EVALUATION: 'true',
    });

    const res = validateDeploymentEnvironment(unsafe, { target: 'staging', requireSmtp: true });
    assert.equal(res.ok, false);
    const codes = new Set(res.errors.map((e) => e.code));

    for (const expectedCode of [
      'ENV_NODE_ENV_NOT_PRODUCTION',
      'ENV_STAGING_ATLAS_PROHIBITED',
      'ENV_WEAK_NEXTAUTH_SECRET',
      'ENV_INSECURE_NEXTAUTH_URL',
      'ENV_WEAK_HEALTH_CHECK_TOKEN',
      'ENV_INSECURE_PROXY_CONFIG',
      'ENV_UNSAFE_LOCAL_EVIDENCE_OVERRIDE',
      'ENV_EVIDENCE_STORAGE_NOT_OBJECT',
      'ENV_PROFILE_STORAGE_NOT_PERSISTENT',
      'ENV_S3_INSECURE_HTTP_ENABLED',
      'ENV_S3_ENDPOINT_INVALID',
      'ENV_AV_BYPASS_PROHIBITED',
      'ENV_AV_MODE_INVALID',
      'ENV_REDIS_STRICT_MODE_REQUIRED',
      'ENV_REDIS_ATOMIC_MODE_UNSUPPORTED',
      'ENV_DEC08_STUDENT_EVAL_LOCKED',
    ]) {
      assert.ok(codes.has(expectedCode), `Expected preflight error code ${expectedCode}`);
    }
  });

  it('3. Evidence storage fails closed with HTTP 503 EvidenceValidationError in production when local_private is unapproved', () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origProvider = process.env.EVIDENCE_STORAGE_PROVIDER;
    const origAllow = process.env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD;
    try {
      process.env.NODE_ENV = 'production';
      process.env.EVIDENCE_STORAGE_PROVIDER = 'local_private';
      delete process.env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD;

      assert.throws(
        () => getEvidenceStorageProvider(),
        (err) => err instanceof EvidenceValidationError && err.status === 503
      );
    } finally {
      if (origNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origNodeEnv;
      if (origProvider === undefined) delete process.env.EVIDENCE_STORAGE_PROVIDER;
      else process.env.EVIDENCE_STORAGE_PROVIDER = origProvider;
      if (origAllow === undefined) delete process.env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD;
      else process.env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD = origAllow;
    }
  });

  it('4. S3 headObject and getObjectStream enforce request timeouts via AbortSignal', async () => {
    let seenHeadSignal = false;
    let seenGetSignal = false;
    const adapter = new S3ObjectStorageAdapter({
      endpoint: 'https://s3.internal.astu.edu.et/minio/staging',
      region: 'us-east-1',
      bucket: 'astu-epms-staging-private',
      accessKeyId: 'AKTEST',
      secretAccessKey: 'SKTEST',
      requestTimeoutMs: 120,
      fetchImpl: async (_url, init) => {
        if (init.method === 'HEAD') seenHeadSignal = Boolean(init.signal);
        if (init.method === 'GET') seenGetSignal = Boolean(init.signal);
        return new Response('ok', { status: 200, headers: { 'content-length': '2' } });
      },
    });

    await adapter.headObject({ storageKey: 'profiles/a.png' });
    await adapter.getObjectStream({ storageKey: 'profiles/a.png' });
    assert.equal(seenHeadSignal, true);
    assert.equal(seenGetSignal, true);
  });

  it('5. SMTP disabled reports honest not_configured and SMTP enabled invokes transport cleanly', async () => {
    assert.equal(getEmailConfigStatus({}).mode, 'not_configured');
    const disabledRes = await sendTransactionalEmail({
      to: 'staff@astu.edu.et',
      subject: 'Test',
      text: 'Hello',
      html: '<p>Hello</p>',
      env: {},
    });
    assert.equal(disabledRes.ok, false);
    assert.equal(disabledRes.emailStatus, 'not_configured');

    let sentPayload = null;
    const enabledRes = await sendTransactionalEmail({
      to: 'staff@astu.edu.et',
      subject: 'Staging Smoke',
      text: 'Body',
      html: '<p>Body</p>',
      env: buildValidStagingEnv(),
      createTransportImpl: () => ({
        sendMail: async (mail) => {
          sentPayload = mail;
          return { messageId: 'msg-07a-1' };
        },
      }),
    });
    assert.equal(enabledRes.ok, true);
    assert.equal(enabledRes.emailStatus, 'sent');
    assert.equal(sentPayload.to, 'staff@astu.edu.et');
  });

  it('6. .gitignore excludes staging/prod secrets and staging-preflight CLI exits non-zero when unconfigured', async () => {
    const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
    for (const pattern of ['.env', '.env.local', '.env.staging', '.env.production', '*.key', '*.pem']) {
      assert.ok(gitignore.includes(pattern), `.gitignore must ignore ${pattern}`);
    }

    const cliPath = path.resolve(process.cwd(), 'scripts', 'staging-preflight.mjs');
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [cliPath, '--target=staging'], {
          env: { PATH: process.env.PATH, NODE_ENV: 'development' },
        }),
      (err) => err.code === 1 && JSON.parse(err.stdout).ok === false
    );
  });

  it('7. Enforces written staging authorization, replica-set URI, low-entropy secrets, profile/AV/Redis HTTPS rules, and optional-vs-enabled SMTP', () => {
    // Missing written staging authorization
    const unauth = validateDeploymentEnvironment(
      buildValidStagingEnv({
        STAGING_DEPLOYMENT_AUTHORIZED: 'false',
        STAGING_AUTHORIZATION_REF: '',
      }),
      { target: 'staging' }
    );
    assert.equal(unauth.ok, false);
    assert.ok(unauth.errors.some((e) => e.code === 'ENV_STAGING_AUTHORIZATION_REQUIRED'));

    // Placeholder authorization ref also rejected
    const placeholderAuth = validateDeploymentEnvironment(
      buildValidStagingEnv({
        STAGING_DEPLOYMENT_AUTHORIZED: 'true',
        STAGING_AUTHORIZATION_REF: 'TBD-replace-me',
      }),
      { target: 'staging' }
    );
    assert.equal(placeholderAuth.ok, false);
    assert.ok(placeholderAuth.errors.some((e) => e.code === 'ENV_STAGING_AUTHORIZATION_REQUIRED'));

    // Missing replicaSet= in non-SRV URI, repeated-char secrets, insecure Redis/AV webhook, ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD
    const badSecurity = validateDeploymentEnvironment(
      buildValidStagingEnv({
        STAGING_MONGODB_URI: 'mongodb://stgUser:stgPass@10.20.30.40:27017/astu_staging',
        NEXTAUTH_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        HEALTH_CHECK_TOKEN: 'bbbbbbbbbbbbbbbbbbbbbbbb',
        ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD: 'true',
        REDIS_REST_URL: 'http://redis-staging.internal.astu.edu.et',
        EVIDENCE_AV_MODE: 'http_webhook',
        EVIDENCE_AV_WEBHOOK_URL: 'http://av.internal.astu.edu.et/scan',
      }),
      { target: 'staging' }
    );
    assert.equal(badSecurity.ok, false);
    const badCodes = new Set(badSecurity.errors.map((e) => e.code));
    assert.ok(badCodes.has('ENV_MONGODB_REPLICASET_REQUIRED'));
    assert.ok(badCodes.has('ENV_WEAK_NEXTAUTH_SECRET'));
    assert.ok(badCodes.has('ENV_WEAK_HEALTH_CHECK_TOKEN'));
    assert.ok(badCodes.has('ENV_REDIS_URL_INSECURE'));
    assert.ok(badCodes.has('ENV_AV_WEBHOOK_INSECURE'));
    assert.ok(badCodes.has('ENV_UNSAFE_LOCAL_PROFILE_OVERRIDE'));

    // SMTP disabled passes with warning when requireSmtp is false, fails when requireSmtp is true
    const smtpDisabled = validateDeploymentEnvironment(
      buildValidStagingEnv({
        ENABLE_EMAIL_DELIVERY: 'false',
        SMTP_HOST: '',
        SMTP_PORT: '',
        SMTP_FROM: '',
      }),
      { target: 'staging', requireSmtp: false }
    );
    assert.equal(smtpDisabled.ok, true);
    assert.ok(smtpDisabled.warnings.some((w) => w.code === 'ENV_SMTP_DISABLED'));

    const smtpRequired = validateDeploymentEnvironment(
      buildValidStagingEnv({
        ENABLE_EMAIL_DELIVERY: 'false',
        SMTP_HOST: '',
        SMTP_PORT: '',
        SMTP_FROM: '',
      }),
      { target: 'staging', requireSmtp: true }
    );
    assert.equal(smtpRequired.ok, false);

    // SMTP enabled with invalid port/from fails
    const smtpBadConfig = validateDeploymentEnvironment(
      buildValidStagingEnv({
        ENABLE_EMAIL_DELIVERY: 'true',
        SMTP_PORT: 'not-a-port',
        SMTP_FROM: 'invalid-address',
      }),
      { target: 'staging' }
    );
    assert.equal(smtpBadConfig.ok, false);
    assert.ok(smtpBadConfig.errors.some((e) => e.code === 'ENV_SMTP_INCOMPLETE'));
  });

  it('8. Enforces startup gate via scripts/start-enforced.mjs and instrumentation.js without blocking builds or leaking secrets', async () => {
    const startScriptPath = path.resolve(process.cwd(), 'scripts', 'start-enforced.mjs');
    const badEnv = buildValidStagingEnv({
      STAGING_DEPLOYMENT_AUTHORIZED: 'false',
      NEXTAUTH_SECRET: 'SuperSecretLeakCanaryValueNeverPrint12345!',
    });

    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [startScriptPath, '--target=staging'], {
          env: { PATH: process.env.PATH, ...badEnv },
        }),
      (err) => {
        assert.equal(err.code, 1);
        const combined = `${err.stdout || ''}\n${err.stderr || ''}`;
        assert.ok(combined.includes('ENV_STAGING_AUTHORIZATION_REQUIRED'));
        assert.ok(!combined.includes('SuperSecretLeakCanaryValueNeverPrint12345!'));
        assert.ok(!combined.includes(badEnv.S3_SECRET_ACCESS_KEY));
        assert.ok(!combined.includes(badEnv.REDIS_REST_TOKEN));
        return true;
      }
    );

    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [startScriptPath, '--target=production'], {
          env: {
            PATH: process.env.PATH,
            ...buildValidStagingEnv({ DEPLOYMENT_TARGET: 'staging' }),
          },
        }),
      (err) => err.code === 1 && err.stderr.includes('ENV_DEPLOYMENT_TARGET_MISMATCH')
    );

    // Direct Next.js boot bypass (NODE_ENV=production without start-enforced.mjs) must fail in instrumentation.js
    const savedEnv = { ...process.env };
    try {
      for (const key of Object.keys(process.env)) {
        if (key !== 'PATH') delete process.env[key];
      }

      // 1) next build phase must stay allowed without staging credentials
      process.env.NEXT_RUNTIME = 'nodejs';
      process.env.NODE_ENV = 'production';
      process.env.NEXT_PHASE = 'phase-production-build';
      await enforceStartupGate(process.env, { exitOnFailure: false });

      // 2) development runtime must stay allowed
      process.env.NEXT_PHASE = '';
      process.env.NODE_ENV = 'development';
      await enforceStartupGate(process.env, { exitOnFailure: false });

      // 3) production runtime missing authorization/config must fail closed without secret values
      process.env.NODE_ENV = 'production';
      Object.assign(process.env, badEnv);
      await assert.rejects(
        () => enforceStartupGate(process.env, { exitOnFailure: false }),
        (err) => {
          assert.ok(err.message.includes('[ASTU-EPMS Startup Gate]'));
          assert.ok(err.message.includes('ENV_STAGING_AUTHORIZATION_REQUIRED'));
          assert.ok(!err.message.includes('SuperSecretLeakCanaryValueNeverPrint12345!'));
          return true;
        }
      );

      // 4) authorized valid production/staging runtime passes cleanly
      Object.assign(process.env, buildValidStagingEnv());
      await enforceStartupGate(process.env, { exitOnFailure: false });
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in savedEnv)) delete process.env[key];
      }
      Object.assign(process.env, savedEnv);
    }
  });

  it('9. Redis capability probe fails closed on HTTP 200 subcommand errors and request timeouts', async () => {
    const cmdErrorRes = await probeRedisRateLimitCapability({
      env: buildValidStagingEnv({ REDIS_ATOMIC_MODE: 'lua_eval' }),
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'ERR unknown command EVAL' }), { status: 200 }),
      timeoutMs: 500,
    });
    assert.equal(cmdErrorRes.ok, false);
    assert.equal(cmdErrorRes.reason, 'lua_eval_command_error');

    const multiExecErrRes = await probeRedisRateLimitCapability({
      env: buildValidStagingEnv({ REDIS_ATOMIC_MODE: 'multi_exec_v7' }),
      fetchImpl: async () =>
        new Response(
          JSON.stringify([{ result: 'OK' }, { error: 'ERR syntax error' }, { result: 5000 }, { result: 1 }]),
          { status: 200 }
        ),
      timeoutMs: 500,
    });
    assert.equal(multiExecErrRes.ok, false);
    assert.equal(multiExecErrRes.reason, 'multi_exec_command_error');

    const http = await import('node:http');
    const server = http.createServer((_req, res) => {
      // Intentionally delay longer than timeoutMs, cleaned up cleanly once aborted or timed out
      const hold = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: 'PONG' }));
        }
      }, 300);
      _req.on('close', () => clearTimeout(hold));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      const timeoutRes = await probeRedisRateLimitCapability({
        env: buildValidStagingEnv({
          REDIS_REST_URL: `http://127.0.0.1:${addr.port}`,
          REDIS_ATOMIC_MODE: 'lua_eval',
        }),
        timeoutMs: 50,
      });
      assert.equal(timeoutRes.ok, false);
      assert.equal(timeoutRes.reason, 'REDIS_TIMEOUT');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('10. Standalone MongoDB rejects requireTransaction and read-only preflight probe creates zero indexes', async (t) => {
    const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
    if (!fs.existsSync(MONGOD_PATH)) {
      t.skip('Local mongod binary unavailable');
      return;
    }

    const net = await import('node:net');
    const os = await import('node:os');
    const { spawn } = await import('node:child_process');
    const mongoose = (await import('mongoose')).default;
    const { inspectDatabaseIndexes } = await import('@/lib/db/indexDeployment');

    const port = 27044;
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-preflight-standalone-'));
    const proc = spawn(
      MONGOD_PATH,
      ['--port', String(port), '--dbpath', tempDir, '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );

    const savedUri = process.env.MONGODB_URI;
    const savedStagingUri = process.env.STAGING_MONGODB_URI;
    const savedNodeEnv = process.env.NODE_ENV;
    try {
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('mongod timeout')), 12000);
        const tryConn = () => {
          const s = net.connect(port, '127.0.0.1');
          s.on('connect', () => {
            s.destroy();
            clearTimeout(deadline);
            resolve();
          });
          s.on('error', () => {
            s.destroy();
            setTimeout(tryConn, 150);
          });
        };
        tryConn();
      });

      await mongoose.disconnect().catch(() => {});
      delete globalThis.mongoose;

      const standaloneUri = `mongodb://127.0.0.1:${port}/astu_standalone_probe`;
      process.env.NODE_ENV = 'production';
      process.env.MONGODB_URI = standaloneUri;
      process.env.STAGING_MONGODB_URI = standaloneUri;

      // Fresh import after setting MONGODB_URI so lib/mongodb.js binds to standaloneUri
      const mongoModUrl = new URL(`../lib/mongodb.js?standalonePort=${port}`, import.meta.url).href;
      const { withTransaction, TransactionRequiredError } = await import(mongoModUrl);

      await assert.rejects(
        () => withTransaction(async () => 'never', { requireTransaction: true }),
        (err) => err instanceof TransactionRequiredError && err.status === 503
      );

      // Verify inspectDatabaseIndexes (and staging-preflight autoIndex:false, autoCreate:false) is strictly read-only
      await mongoose.disconnect().catch(() => {});
      delete globalThis.mongoose;
      const readonlyUri = `mongodb://127.0.0.1:${port}/astu_readonly_probe`;
      const roConn = await mongoose.connect(readonlyUri, {
        serverSelectionTimeoutMS: 5000,
        autoIndex: false,
        autoCreate: false,
      });
      const report = await inspectDatabaseIndexes(roConn.connection.db);
      assert.equal(report.parityVerified, false);
      assert.equal(report.totalMissing, 75);
      const cols = await roConn.connection.db.listCollections().toArray();
      assert.equal(cols.length, 0, 'Read-only probe must not create collections or indexes');

      // Verify staging-preflight CLI --live-probes fails safely even if standalone URI spoofs ?replicaSet=rs0
      const cliPath = path.resolve(process.cwd(), 'scripts', 'staging-preflight.mjs');
      const spoofedEnv = buildValidStagingEnv({
        STAGING_MONGODB_URI: `mongodb://127.0.0.1:${port}/astu_readonly_probe?replicaSet=rs0`,
        MONGODB_URI: `mongodb://127.0.0.1:${port}/astu_readonly_probe?replicaSet=rs0`,
      });
      await assert.rejects(
        () =>
          execFileAsync(process.execPath, [cliPath, '--target=staging', '--live-probes'], {
            env: { PATH: process.env.PATH, ...spoofedEnv },
            timeout: 20000,
          }),
        (err) => {
          const parsed = JSON.parse(err.stdout);
          return err.code === 1 && parsed.ok === false && parsed.liveProbes?.mongodb?.ok === false;
        }
      );
      const colsAfterCli = await roConn.connection.db.listCollections().toArray();
      assert.equal(colsAfterCli.length, 0, 'CLI live probe must not mutate DB');
    } finally {
      await mongoose.disconnect().catch(() => {});
      delete globalThis.mongoose;
      if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = savedNodeEnv;
      if (savedUri === undefined) delete process.env.MONGODB_URI;
      else process.env.MONGODB_URI = savedUri;
      if (savedStagingUri === undefined) delete process.env.STAGING_MONGODB_URI;
      else process.env.STAGING_MONGODB_URI = savedStagingUri;
      proc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 600));
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('11. Phase G enforces separate production authorization, rejects reused staging approval, requires DB access & scopes, and enforces HSTS', () => {
    const validProdEnv = buildValidStagingEnv({
      STAGING_MONGODB_URI: '',
      STAGING_DEPLOYMENT_AUTHORIZED: '',
      STAGING_AUTHORIZATION_REF: '',
      MONGODB_URI: 'mongodb+srv://prodApp:ProdPassWordSecret12@cluster0.example.mongodb.net/astu_prod?retryWrites=true&w=majority',
      NEXTAUTH_URL: 'https://epms.astu.edu.et',
      PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
      PRODUCTION_AUTHORIZATION_REF: 'ASTU-PROD-AUTH-2027-01',
      PRODUCTION_DB_ACCESS_APPROVED: 'true',
      PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
      PRODUCTION_LAUNCH_SCOPE: 'pilot_cohort_v1',
      ENABLE_HSTS: 'true',
    });

    const prodPass = validateDeploymentEnvironment(validProdEnv, { target: 'production', requireSmtp: true });
    assert.equal(prodPass.ok, true);
    assert.equal(prodPass.target, 'production');
    assert.equal(prodPass.errors.length, 0);

    // Missing separate prod auth, missing DB approval, missing scopes, and HSTS disabled must fail closed
    const prodBlocked = validateDeploymentEnvironment(
      {
        ...validProdEnv,
        PRODUCTION_DEPLOYMENT_AUTHORIZED: 'false',
        PRODUCTION_AUTHORIZATION_REF: 'TBD-prod',
        PRODUCTION_DB_ACCESS_APPROVED: 'false',
        PRODUCTION_MIGRATION_SCOPE: '',
        PRODUCTION_LAUNCH_SCOPE: '',
        ENABLE_HSTS: 'false',
      },
      { target: 'production' }
    );
    assert.equal(prodBlocked.ok, false);
    const prodErrCodes = new Set(prodBlocked.errors.map((e) => e.code));
    assert.ok(prodErrCodes.has('ENV_PRODUCTION_AUTHORIZATION_REQUIRED'));
    assert.ok(prodErrCodes.has('ENV_PRODUCTION_DB_ACCESS_UNAPPROVED'));
    assert.ok(prodErrCodes.has('ENV_PRODUCTION_SCOPE_REQUIRED'));
    assert.ok(prodErrCodes.has('ENV_HSTS_REQUIRED_IN_PROD'));

    // Reusing staging authorization ref must never authorize production
    const reusedStagingAuth = validateDeploymentEnvironment(
      {
        ...validProdEnv,
        STAGING_DEPLOYMENT_AUTHORIZED: 'true',
        STAGING_AUTHORIZATION_REF: 'AUTH-SHARED-REF-01',
        PRODUCTION_AUTHORIZATION_REF: 'AUTH-SHARED-REF-01',
      },
      { target: 'production' }
    );
    assert.equal(reusedStagingAuth.ok, false);
    assert.ok(
      reusedStagingAuth.errors.some((e) => e.code === 'ENV_STAGING_AUTH_CANNOT_AUTHORIZE_PROD')
    );

    // Unsupported destructive migration scope, staging/prod DB URI collision, and staging-only auth inheritance blocked
    const unsupportedScope = validateDeploymentEnvironment(
      {
        ...validProdEnv,
        PRODUCTION_MIGRATION_SCOPE: 'destructive_sync',
        STAGING_MONGODB_URI: validProdEnv.MONGODB_URI,
      },
      { target: 'production' }
    );
    assert.equal(unsupportedScope.ok, false);
    const scopeCodes = new Set(unsupportedScope.errors.map((e) => e.code));
    assert.ok(scopeCodes.has('ENV_PRODUCTION_MIGRATION_SCOPE_UNSUPPORTED'));
    assert.ok(scopeCodes.has('ENV_PROD_STAGING_DB_COLLISION'));

    // Staging authorization alone must never unlock production target
    const stagingOnlyForProd = validateDeploymentEnvironment(
      {
        ...validProdEnv,
        STAGING_DEPLOYMENT_AUTHORIZED: 'true',
        STAGING_AUTHORIZATION_REF: 'AUTH-STAGING-ONLY-01',
        PRODUCTION_DEPLOYMENT_AUTHORIZED: '',
        PRODUCTION_AUTHORIZATION_REF: '',
        PRODUCTION_DB_ACCESS_APPROVED: '',
      },
      { target: 'production' }
    );
    assert.equal(stagingOnlyForProd.ok, false);
    assert.ok(
      stagingOnlyForProd.errors.some((e) => e.code === 'ENV_PRODUCTION_AUTHORIZATION_REQUIRED')
    );
  });
});
