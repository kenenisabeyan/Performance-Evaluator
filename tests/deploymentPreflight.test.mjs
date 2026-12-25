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

function buildValidStagingEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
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
});
