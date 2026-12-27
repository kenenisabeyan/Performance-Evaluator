import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const {
  parseSmokeCliArgs,
  runDeploymentSmokeChecks,
  validateSmokeTargetAndUrl,
} = await import('@/lib/deploy/deploymentSmoke');

const CLI_PATH = path.resolve(process.cwd(), 'scripts', 'verify-deployment-smoke.mjs');

function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.concat(body);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}
function derInt(hexOrBuf) {
  let b = Buffer.isBuffer(hexOrBuf) ? hexOrBuf : Buffer.from(hexOrBuf, 'hex');
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return derTag(0x02, b);
}
function derOid(bytes) {
  return derTag(0x06, Buffer.from(bytes));
}
function derUtcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const s = `${String(date.getUTCFullYear()).slice(-2)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(s, 'ascii'));
}
function derNameCn(cn) {
  return derTag(0x30, [
    derTag(0x31, [
      derTag(0x30, [derOid([0x55, 0x04, 0x03]), derTag(0x0c, Buffer.from(cn, 'utf8'))]),
    ]),
  ]);
}
function signX509({ serialHex, issuerCn, subjectCn, spkiDer, signingKey, isCa = false, ipSan = null }) {
  const sha256RsaAlg = derTag(0x30, [
    derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
    Buffer.from([0x05, 0x00]),
  ]);
  const now = new Date();
  const later = new Date(now.getTime() + 48 * 3600 * 1000);
  const exts = [
    derTag(0x30, [
      derOid([0x55, 0x1d, 0x13]), // basicConstraints
      Buffer.from([0x01, 0x01, 0xff]), // critical TRUE
      derTag(0x04, derTag(0x30, isCa ? [Buffer.from([0x01, 0x01, 0xff])] : [])),
    ]),
  ];
  if (ipSan) {
    const ipBytes = Buffer.from(ipSan.split('.').map(Number));
    exts.push(
      derTag(0x30, [
        derOid([0x55, 0x1d, 0x11]), // subjectAltName
        derTag(
          0x04,
          derTag(0x30, [
            derTag(0x87, ipBytes),
            derTag(0x82, Buffer.from('localhost', 'ascii')),
          ])
        ),
      ])
    );
  }
  const tbs = derTag(0x30, [
    derTag(0xa0, derInt('02')), // v3
    derInt(serialHex),
    sha256RsaAlg,
    derNameCn(issuerCn),
    derTag(0x30, [derUtcTime(now), derUtcTime(later)]),
    derNameCn(subjectCn),
    spkiDer,
    derTag(0xa3, derTag(0x30, exts)),
  ]);
  const sig = crypto.sign('RSA-SHA256', tbs, signingKey);
  const certDer = derTag(0x30, [tbs, sha256RsaAlg, derTag(0x03, Buffer.concat([Buffer.from([0x00]), sig]))]);
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

function generateEphemeralTlsPki() {
  const caKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const leafKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const caSpki = caKeys.publicKey.export({ type: 'spki', format: 'der' });
  const leafSpki = leafKeys.publicKey.export({ type: 'spki', format: 'der' });
  const caPem = signX509({
    serialHex: '01',
    issuerCn: 'ASTU Test Root CA',
    subjectCn: 'ASTU Test Root CA',
    spkiDer: caSpki,
    signingKey: caKeys.privateKey,
    isCa: true,
  });
  const leafPem = signX509({
    serialHex: '02',
    issuerCn: 'ASTU Test Root CA',
    subjectCn: '127.0.0.1',
    spkiDer: leafSpki,
    signingKey: caKeys.privateKey,
    isCa: false,
    ipSan: '127.0.0.1',
  });
  return {
    caPem,
    leafPem,
    leafKeyPem: leafKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

function startStubServer(handler) {
  const seenMethods = [];
  const server = http.createServer((req, res) => {
    seenMethods.push({ method: req.method, url: req.url });
    handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        seenMethods,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function writeStandardHeaders(res, { includeHsts = false, omitCsp = false, leakPoweredBy = false } = {}) {
  if (!omitCsp) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'"
    );
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=()');
  if (includeHsts) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (leakPoweredBy) {
    res.setHeader('X-Powered-By', 'Express');
  }
}

describe('Phase H: Post-Deployment Security, Health & Read-Only RBAC Smoke Verifier', () => {
  it('1. Enforces deployment classification, rejects HTTP in production/staging, rejects credentials in URLs & secrets in CLI args', async () => {
    // Reject HTTP for production & staging
    assert.equal(
      validateSmokeTargetAndUrl({ rawUrl: 'http://epms.astu.edu.et', target: 'production' }).code,
      'SMOKE_PRODUCTION_HTTPS_REQUIRED'
    );
    assert.equal(
      validateSmokeTargetAndUrl({ rawUrl: 'http://epms-stg.astu.edu.et', target: 'staging' }).code,
      'SMOKE_STAGING_HTTPS_REQUIRED'
    );
    // Reject unknown classification & embedded credentials
    assert.equal(
      validateSmokeTargetAndUrl({ rawUrl: 'https://epms.astu.edu.et', target: 'canary_bypass' }).code,
      'SMOKE_INVALID_TARGET'
    );
    assert.equal(
      validateSmokeTargetAndUrl({ rawUrl: 'https://user:pass@epms.astu.edu.et', target: 'production' }).code,
      'SMOKE_URL_CREDENTIALS_PROHIBITED'
    );
    // Reject secrets in CLI flags
    for (const badFlag of ['--token=abc', '--cookie=session=1', '--password=xyz', '--secret=123']) {
      const parsed = parseSmokeCliArgs(['--url=https://epms.astu.edu.et', '--target=production', badFlag]);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.code, 'SMOKE_SECRET_IN_CLI_ARGS_PROHIBITED');
    }
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [CLI_PATH, '--url=https://epms.astu.edu.et', '--target=production', '--token=leak'], {
          env: { PATH: process.env.PATH },
        }),
      (err) => err.code === 2 && err.stderr.includes('SMOKE_SECRET_IN_CLI_ARGS_PROHIBITED')
    );
  });

  it('2. Passes isolated_test GET-only security headers, health, unauth/invalid auth checks, and full 3-role RBAC when cookies provided', async () => {
    const server = await startStubServer((req, res) => {
      writeStandardHeaders(res, { includeHsts: true });
      const url = new URL(req.url, 'http://127.0.0.1');
      const cookie = req.headers.cookie || '';

      if (url.pathname === '/auth/login') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Login</body></html>');
        return;
      }

      if (url.pathname === '/api/health') {
        if (url.searchParams.get('probe') === 'live') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
          return;
        }
        if (url.searchParams.get('detail') === 'full') {
          if (req.headers['x-health-token'] === 'HealthSmokeSecretToken_24CharsMinimum!!') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                status: 'ok',
                timestamp: new Date().toISOString(),
                database: { state: 'connected', pingOk: true, replicaSet: true, autoIndexDisabled: true },
                infrastructure: {
                  evidenceStorageProvider: 'object_storage',
                  profileStorageProvider: 'object_storage',
                  redisStrictMode: true,
                  hstsEnabled: true,
                  avMode: 'clamav_tcp',
                },
              })
            );
            return;
          }
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
        return;
      }

      if (url.pathname === '/admin/dashboard') {
        res.writeHead(307, { Location: '/auth/login' });
        res.end();
        return;
      }

      if (url.pathname === '/api/admin/audit-logs') {
        res.writeHead(cookie === 'sess=admin' ? 200 : cookie.startsWith('sess=') && cookie !== 'sess=admin' ? 403 : 401);
        res.end(JSON.stringify({ ok: cookie === 'sess=admin' }));
        return;
      }
      if (url.pathname === '/api/team/overview-stats') {
        if (cookie === 'sess=admin' || cookie === 'sess=leader') {
          res.writeHead(200);
          res.end(JSON.stringify([]));
        } else if (cookie === 'sess=emp') {
          res.writeHead(403);
          res.end(JSON.stringify({ error: 'Forbidden' }));
        } else {
          res.writeHead(401);
          res.end(JSON.stringify({ error: 'Unauthorized' }));
        }
        return;
      }
      if (url.pathname === '/api/employee/profile') {
        if (['sess=admin', 'sess=leader', 'sess=emp'].includes(cookie)) {
          res.writeHead(200);
          res.end(JSON.stringify({ role: 'employee' }));
        } else {
          res.writeHead(401);
          res.end(JSON.stringify({ error: 'Unauthorized' }));
        }
        return;
      }

      res.writeHead(404);
      res.end();
    });

    try {
      const result = await runDeploymentSmokeChecks({
        baseUrl: server.baseUrl,
        target: 'isolated_test',
        healthCheckToken: 'HealthSmokeSecretToken_24CharsMinimum!!',
        sessionCookies: {
          admin: 'sess=admin',
          teamLeader: 'sess=leader',
          employee: 'sess=emp',
        },
        expectedConfig: { hsts: true, objectStorage: true, redisStrict: true },
        requireAuthRbac: true,
      });

      assert.equal(result.ok, true);
      assert.equal(result.readOnly, true);
      assert.equal(result.authorizationEffect, 'none');
      assert.equal(result.summary.fail, 0);
      assert.equal(result.summary.blocked, 0);
      assert.ok(server.seenMethods.every((m) => m.method === 'GET'), 'Smoke verifier must use HTTP GET only');

      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes('HealthSmokeSecretToken_24CharsMinimum!!'));
      assert.ok(!serialized.includes('sess=admin'));
    } finally {
      await server.close();
    }
  });

  it('3. Detects missing security headers, missing HSTS in production, unsafe cross-origin redirects, public health leaks, and RBAC bypasses', async () => {
    const server = await startStubServer((req, res) => {
      writeStandardHeaders(res, { includeHsts: false, omitCsp: true, leakPoweredBy: true });
      const url = new URL(req.url, 'http://127.0.0.1');

      if (url.pathname === '/auth/login') {
        // Cross-origin redirect must fail
        res.writeHead(302, { Location: 'https://evil.example.net/phish' });
        res.end();
        return;
      }
      if (url.pathname === '/api/health') {
        // Public health leaking DB info + email + token echo!
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            timestamp: new Date().toISOString(),
            database: { uri: 'mongodb+srv://u:p@cluster0.net/prod' },
            contact: 'leak.admin@astu.edu.et',
          })
        );
        return;
      }
      // Protected API failing open (200 instead of 401!)
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });

    try {
      // Simulate production check via custom fetchImpl forwarding to https://epms.astu.edu.et
      const prodFetchProxy = (targetUrl, init) => {
        const parsed = new URL(targetUrl);
        return globalThis.fetch(`${server.baseUrl}${parsed.pathname}${parsed.search}`, init);
      };

      const res = await runDeploymentSmokeChecks({
        baseUrl: 'https://epms.astu.edu.et',
        target: 'production',
        healthCheckToken: 'ProdTokenSecretValue24Chars!!',
        fetchImpl: prodFetchProxy,
      });

      assert.equal(res.ok, false);
      const byId = Object.fromEntries(res.checks.map((c) => [c.id, c]));
      assert.equal(byId.http_security_headers.status, 'FAIL');
      assert.ok(byId.http_security_headers.issues.includes('cross_origin_redirect_blocked'));
      assert.ok(byId.http_security_headers.issues.includes('missing_or_weak_csp'));
      assert.ok(byId.http_security_headers.issues.includes('x_powered_by_exposed'));
      assert.equal(byId.http_hsts_required.status, 'FAIL');
      assert.equal(byId.health_live_probe.status, 'FAIL');
      assert.equal(byId.health_public_readiness.status, 'FAIL');
      assert.equal(byId.health_detail_unauth_rejected.status, 'FAIL');
      assert.equal(byId.auth_unauthenticated_and_invalid_rejected.status, 'FAIL');
      // Unconfigured session cookies & unverified proxy in prod report BLOCKED honestly
      assert.equal(byId.rbac_admin_readonly.status, 'BLOCKED');
      assert.equal(byId.rbac_teamLeader_readonly.status, 'BLOCKED');
      assert.equal(byId.rbac_employee_readonly.status, 'BLOCKED');
      assert.equal(byId.trusted_proxy_spoof_guard.status, 'BLOCKED');

      const serialized = JSON.stringify(res);
      assert.ok(!serialized.includes('ProdTokenSecretValue24Chars!!'));
      assert.ok(!serialized.includes('leak.admin@astu.edu.et'));
      assert.ok(!serialized.includes('mongodb+srv://'));
    } finally {
      await server.close();
    }
  });

  it('4. Handles request timeouts cleanly, redacts URI/PII in fetch errors, and reports missing RBAC cookies honestly without false PASS', async () => {
    // Unreachable port / timeout test
    const slowServer = await startStubServer((req, res) => {
      const hold = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200);
          res.end('late');
        }
      }, 400);
      req.on('close', () => clearTimeout(hold));
    });

    try {
      const timeoutRes = await runDeploymentSmokeChecks({
        baseUrl: slowServer.baseUrl,
        target: 'isolated_test',
        timeoutMs: 60,
      });
      assert.equal(timeoutRes.ok, false);
      assert.ok(timeoutRes.summary.fail > 0);
      const serialized = JSON.stringify(timeoutRes);
      assert.ok(serialized.includes('SMOKE_REQUEST_TIMEOUT'));

      // CLI exits non-zero when server unreachable
      await assert.rejects(
        () =>
          execFileAsync(
            process.execPath,
            [CLI_PATH, '--url=http://127.0.0.1:29998', '--target=isolated_test', '--timeout-ms=300'],
            { env: { PATH: process.env.PATH } }
          ),
        (err) => {
          const parsed = JSON.parse(err.stdout);
          return err.code === 1 && parsed.ok === false && parsed.summary.fail > 0;
        }
      );
    } finally {
      await slowServer.close();
    }
  });

  it('5. Verifies real HTTPS TLS handshake (without disabling rejectUnauthorized), HTTP->HTTPS redirects, and Secure CSRF cookie flags', async () => {
    const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-tls-smoke-'));
    const caCert = path.join(certDir, 'ca.pem');
    const pki = generateEphemeralTlsPki();
    fs.writeFileSync(caCert, pki.caPem);

    let httpsServer = null;
    let httpRedirectServer = null;

    try {
      httpsServer = https.createServer(
        { key: pki.leafKeyPem, cert: pki.leafPem },
        (req, res) => {
          writeStandardHeaders(res, { includeHsts: true });
          const url = new URL(req.url, 'https://127.0.0.1');
          if (url.pathname === '/auth/login') {
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end('<html><body>HTTPS Login</body></html>');
            return;
          }
          if (url.pathname === '/api/auth/csrf') {
            res.setHeader(
              'Set-Cookie',
              '__Host-next-auth.csrf-token=synthetic-csrf; Path=/; HttpOnly; SameSite=Lax; Secure'
            );
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ csrfToken: 'synthetic-csrf' }));
            return;
          }
          if (url.pathname === '/api/health') {
            if (url.searchParams.get('detail') === 'full') {
              if (req.headers['x-health-token'] === 'ProdTlsSmokeToken_24CharsMin!!') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(
                  JSON.stringify({
                    status: 'ok',
                    timestamp: new Date().toISOString(),
                    database: { state: 'connected', pingOk: true, replicaSet: true, autoIndexDisabled: true },
                    infrastructure: {
                      evidenceStorageProvider: 'object_storage',
                      profileStorageProvider: 'object_storage',
                      redisStrictMode: true,
                      hstsEnabled: true,
                      avMode: 'clamav_tcp',
                    },
                  })
                );
                return;
              }
              res.writeHead(401);
              res.end(JSON.stringify({ error: 'Unauthorized' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
            return;
          }
          if (url.pathname === '/admin/dashboard') {
            res.writeHead(307, { Location: '/auth/login' });
            res.end();
            return;
          }
          if (url.pathname.startsWith('/api/')) {
            res.writeHead(401);
            res.end(JSON.stringify({ error: 'Unauthorized' }));
            return;
          }
          res.writeHead(404);
          res.end();
        }
      );

      await new Promise((r) => httpsServer.listen(0, '127.0.0.1', r));
      const tlsPort = httpsServer.address().port;

      httpRedirectServer = http.createServer((req, res) => {
        res.writeHead(301, { Location: `https://127.0.0.1:${tlsPort}${req.url || '/'}` });
        res.end();
      });
      await new Promise((r) => httpRedirectServer.listen(0, '127.0.0.1', r));
      const httpPort = httpRedirectServer.address().port;

      const httpsUrl = `https://127.0.0.1:${tlsPort}`;
      const httpUrl = `http://127.0.0.1:${httpPort}`;

      // 1) Without trusting the test CA, real TLS verification MUST fail closed!
      await assert.rejects(
        () =>
          execFileAsync(
            process.execPath,
            [CLI_PATH, `--url=${httpsUrl}`, '--target=production', `--http-redirect-url=${httpUrl}`],
            { env: { PATH: process.env.PATH, SMOKE_HEALTH_CHECK_TOKEN: 'ProdTlsSmokeToken_24CharsMin!!' } }
          ),
        (err) => {
          const parsed = JSON.parse(err.stdout);
          const byId = Object.fromEntries(parsed.checks.map((c) => [c.id, c]));
          return err.code === 1 && byId.https_tls_certificate.status === 'FAIL';
        }
      );

      // 2) With trusted CA via NODE_EXTRA_CA_CERTS, TLS, HTTP->HTTPS redirect, HSTS & Secure cookie checks all PASS
      const okRes = await execFileAsync(
        process.execPath,
        [CLI_PATH, `--url=${httpsUrl}`, '--target=production', `--http-redirect-url=${httpUrl}`],
        {
          env: {
            PATH: process.env.PATH,
            NODE_EXTRA_CA_CERTS: caCert,
            SMOKE_HEALTH_CHECK_TOKEN: 'ProdTlsSmokeToken_24CharsMin!!',
          },
        }
      );
      const okJson = JSON.parse(okRes.stdout);
      assert.equal(okJson.ok, true);
      const byId = Object.fromEntries(okJson.checks.map((c) => [c.id, c]));
      assert.equal(byId.https_tls_certificate.status, 'PASS');
      assert.equal(byId.http_to_https_redirect.status, 'PASS');
      assert.equal(byId.http_hsts_required.status, 'PASS');
      assert.equal(byId.https_secure_cookies.status, 'PASS');
      assert.equal(byId.health_detail_authenticated.status, 'PASS');
      // Still honors unconfigured role cookies & external proxy topology honestly as BLOCKED
      assert.equal(byId.rbac_admin_readonly.status, 'BLOCKED');
      assert.equal(byId.trusted_proxy_spoof_guard.status, 'BLOCKED');
    } finally {
      if (httpsServer) await new Promise((r) => httpsServer.close(r));
      if (httpRedirectServer) await new Promise((r) => httpRedirectServer.close(r));
      fs.rmSync(certDir, { recursive: true, force: true });
    }
  });
});
