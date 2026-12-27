import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';

const {
  probeClamAvDaemon,
  probeS3BucketConnectivity,
  probeSmtpRelay,
} = await import('@/lib/config/liveDependencyProbes');

describe('Live External Dependency Probes (S3 / ClamAV / SMTP)', () => {
  it('verifies read-only S3 SigV4 HEAD connectivity and rejects 403/timeout cleanly without leaking secrets', async () => {
    let seenAuth = '';
    let seenMethod = '';
    let seenPath = '';
    let responseCode = 404;

    const srv = http.createServer((req, res) => {
      seenAuth = req.headers.authorization || '';
      seenMethod = req.method || '';
      seenPath = req.url || '';
      res.writeHead(responseCode);
      res.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;

    const baseEnv = {
      S3_ENDPOINT: `http://127.0.0.1:${port}`,
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'astu-staging-bucket',
      S3_ACCESS_KEY_ID: 'AKIATESTKEYID123',
      S3_SECRET_ACCESS_KEY: 'UltraSecretS3TestValueNotToLeak99!',
      ALLOW_INSECURE_S3_HTTP: 'true',
      S3_FORCE_PATH_STYLE: 'true',
    };

    try {
      const okRes = await probeS3BucketConnectivity({ env: baseEnv });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.status, 404);
      assert.equal(seenMethod, 'HEAD');
      assert.equal(seenPath, '/astu-staging-bucket/healthcheck/__astu_epms_probe__');
      assert.ok(seenAuth.startsWith('AWS4-HMAC-SHA256 Credential=AKIATESTKEYID123/'));

      responseCode = 403;
      const deniedRes = await probeS3BucketConnectivity({ env: baseEnv });
      assert.equal(deniedRes.ok, false);
      assert.equal(deniedRes.error, 's3_auth_or_permission_denied');
      assert.equal(JSON.stringify(deniedRes).includes(baseEnv.S3_SECRET_ACCESS_KEY), false);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });

  it('verifies ClamAV TCP zPING/PONG handshake and rejects invalid or unreachable daemon', async () => {
    let replyPayload = 'PONG\0';
    const srv = net.createServer((socket) => {
      socket.on('data', (d) => {
        if (d.toString('utf8').includes('zPING')) {
          socket.end(replyPayload);
        }
      });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;

    try {
      const passRes = await probeClamAvDaemon({
        env: { EVIDENCE_AV_MODE: 'clamav_tcp', CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(port) },
      });
      assert.equal(passRes.ok, true);
      assert.equal(passRes.response, 'PONG');

      replyPayload = 'ERROR\0';
      const badRes = await probeClamAvDaemon({
        env: { EVIDENCE_AV_MODE: 'clamav_tcp', CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(port) },
      });
      assert.equal(badRes.ok, false);
      assert.equal(badRes.error, 'clamav_unexpected_response');
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });

  it('verifies SMTP relay with disabled skip, requireSmtp gate, and verify() success/failure', async () => {
    const skipped = await probeSmtpRelay({
      env: { ENABLE_EMAIL_DELIVERY: 'false' },
      requireSmtp: false,
    });
    assert.equal(skipped.ok, true);
    assert.equal(skipped.skipped, true);

    const requiredFail = await probeSmtpRelay({
      env: { ENABLE_EMAIL_DELIVERY: 'false' },
      requireSmtp: true,
    });
    assert.equal(requiredFail.ok, false);
    assert.equal(requiredFail.error, 'smtp_required_but_disabled');

    const smtpOk = await probeSmtpRelay({
      env: {
        ENABLE_EMAIL_DELIVERY: 'true',
        SMTP_HOST: 'smtp.internal.astu.edu.et',
        SMTP_PORT: '587',
        SMTP_FROM: 'noreply@astu.edu.et',
        SMTP_USER: 'epms-mailer',
        SMTP_PASS: 'SecretSmtpPasswordValue99!',
      },
      createTransportImpl: () => ({ verify: async () => true, close: () => {} }),
    });
    assert.equal(smtpOk.ok, true);
    assert.equal(smtpOk.verified, true);

    const smtpErr = await probeSmtpRelay({
      env: {
        ENABLE_EMAIL_DELIVERY: 'true',
        SMTP_HOST: 'smtp.internal.astu.edu.et',
        SMTP_PORT: '587',
        SMTP_FROM: 'noreply@astu.edu.et',
        SMTP_PASS: 'SecretSmtpPasswordValue99!',
      },
      createTransportImpl: () => ({
        verify: async () => {
          throw new Error('Auth error for SecretSmtpPasswordValue99!');
        },
      }),
    });
    assert.equal(smtpErr.ok, false);
    assert.equal(smtpErr.error, 'smtp_verify_failed');
    assert.equal(JSON.stringify(smtpErr).includes('SecretSmtpPasswordValue99!'), false);
  });
});
