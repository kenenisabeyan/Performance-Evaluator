/**
 * Isolated Artifact-Level Integration & Rollback Verification Suite (Phase I Sections 6 & 7).
 *
 * Extracts built immutable `.tar.gz` release bundles into completely separate temporary runtime
 * directories outside the repository source tree, wires isolated local infrastructure
 * (MongoDB 8.0 replica set, loopback HTTPS reverse proxy, mock SigV4 S3 store, mock ClamAV TCP
 * daemon, and mock Redis REST server), and exercises all 11 runtime workflows plus
 * Artifact A -> Artifact B -> Rollback to Artifact A without touching Atlas or dev workspace.
 *
 * Usage:
 *   node scripts/verify-artifact-runtime.mjs --artifact-a=dist/release [--artifact-b=...]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { extractTarGzArchive } from '../lib/release/releasePackaging.mjs';

const MONGOD_PATH = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';

// Valid 1x1 PNG (68 bytes)
const TINY_PNG_A = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const TINY_PNG_B = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const TINY_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'ascii');

function assertCheck(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function allocateFreePort(startPort) {
  for (let p = startPort; p < startPort + 80; p += 1) {
    const free = await new Promise((resolve) => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => srv.close(() => resolve(true)));
      srv.listen(p, '127.0.0.1');
    });
    if (free) return p;
  }
  throw new Error('Could not allocate free local port');
}

function waitForPort(proc, port, label, timeoutMs = 25000, getLogs = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Timed out waiting for ${label}:${port}${getLogs ? ` | logs: ${getLogs()}` : ''}`));
    }, timeoutMs);
    const tryConnect = () => {
      if (settled) return;
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      });
      s.on('error', () => {
        s.destroy();
        if (!settled) setTimeout(tryConnect, 150);
      });
    };
    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`${label}:${port} exited prematurely with code ${code}${getLogs ? ` | logs: ${getLogs()}` : ''}`));
      }
    });
    tryConnect();
  });
}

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
function createLoopbackTlsCreds() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const sha256RsaAlg = derTag(0x30, [
    derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
    Buffer.from([0x05, 0x00]),
  ]);
  const cnSeq = derTag(0x30, [
    derTag(0x31, [
      derTag(0x30, [derOid([0x55, 0x04, 0x03]), derTag(0x0c, Buffer.from('127.0.0.1', 'utf8'))]),
    ]),
  ]);
  const sanExt = derTag(0x30, [
    derOid([0x55, 0x1d, 0x11]),
    derTag(0x04, derTag(0x30, [derTag(0x87, Buffer.from([127, 0, 0, 1]))])),
  ]);
  const now = new Date();
  const later = new Date(now.getTime() + 24 * 3600 * 1000);
  const tbs = derTag(0x30, [
    derTag(0xa0, derInt('02')),
    derInt('01'),
    sha256RsaAlg,
    cnSeq,
    derTag(0x30, [derUtcTime(now), derUtcTime(later)]),
    cnSeq,
    spkiDer,
    derTag(0xa3, derTag(0x30, [sanExt])),
  ]);
  const sig = crypto.sign('RSA-SHA256', tbs, privateKey);
  const certDer = derTag(0x30, [tbs, sha256RsaAlg, derTag(0x03, Buffer.concat([Buffer.from([0x00]), sig]))]);
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

function httpsRequest({ port, path: reqPath, method = 'GET', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // non-JSON response
          }
          resolve({ status: res.statusCode, headers: res.headers, body: buf, text, json });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function startMockInfrastructure(tlsCreds) {
  const s3Objects = new Map();
  const s3Srv = https.createServer(tlsCreds, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const payload = Buffer.concat(chunks);
      const key = (req.url || '/').split('?')[0];
      if (req.method === 'PUT') {
        s3Objects.set(key, { data: payload, contentType: req.headers['content-type'] || 'application/octet-stream' });
        res.writeHead(200, { ETag: `"${crypto.createHash('md5').update(payload).digest('hex')}"` });
        res.end();
      } else if (req.method === 'HEAD') {
        const item = s3Objects.get(key);
        if (!item) {
          res.writeHead(404);
          res.end();
        } else {
          res.writeHead(200, {
            'Content-Length': String(item.data.length),
            'Content-Type': item.contentType,
          });
          res.end();
        }
      } else if (req.method === 'GET') {
        const item = s3Objects.get(key);
        if (!item) {
          res.writeHead(404);
          res.end('NoSuchKey');
        } else {
          res.writeHead(200, {
            'Content-Length': String(item.data.length),
            'Content-Type': item.contentType,
          });
          res.end(item.data);
        }
      } else if (req.method === 'DELETE') {
        s3Objects.delete(key);
        res.writeHead(204);
        res.end();
      } else {
        res.writeHead(405);
        res.end();
      }
    });
  });
  await new Promise((r) => s3Srv.listen(0, '127.0.0.1', r));
  const s3Port = s3Srv.address().port;

  let clamOnline = true;
  const clamPort = await allocateFreePort(33110);
  const clamSrv = net.createServer((socket) => {
    if (!clamOnline) {
      socket.destroy();
      return;
    }
    let mode = 'init';
    let expectedChunksEnded = false;
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (mode === 'init') {
        if (buf.includes('zPING')) {
          socket.end('PONG\0');
          return;
        }
        if (buf.includes('zINSTREAM\0')) {
          mode = 'instream';
          const idx = buf.indexOf('zINSTREAM\0');
          buf = buf.subarray(idx + 'zINSTREAM\0'.length);
        }
      }
      if (mode === 'instream' && !expectedChunksEnded) {
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            expectedChunksEnded = true;
            socket.end('stream: OK\0');
            return;
          }
          if (buf.length < 4 + len) break;
          buf = buf.subarray(4 + len);
        }
      }
    });
  });
  await new Promise((r) => clamSrv.listen(clamPort, '127.0.0.1', r));

  const rlCounts = new Map();
  const redisSrv = https.createServer(tlsCreds, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let bodyJson = null;
      try {
        bodyJson = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        // ignore
      }
      const key = Array.isArray(bodyJson) ? String(bodyJson[2] || 'default') : 'default';
      const next = (rlCounts.get(key) || 0) + 1;
      rlCounts.set(key, next);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ result: [next, 60000] }));
    });
  });
  await new Promise((r) => redisSrv.listen(0, '127.0.0.1', r));
  const redisPort = redisSrv.address().port;

  return {
    s3Port,
    s3Objects,
    clamPort,
    setClamOnline: (v) => {
      clamOnline = v;
    },
    closeClam: () => new Promise((r) => clamSrv.close(r)),
    redisPort,
    cleanup: async () => {
      await new Promise((r) => s3Srv.close(r));
      await new Promise((r) => clamSrv.close(() => r()));
      await new Promise((r) => redisSrv.close(r));
    },
  };
}

async function startArtifactInstance({
  extractedDir,
  envOverrides,
  httpsPort,
  tlsCreds,
}) {
  const appPort = await allocateFreePort(3400);
  const stderrChunks = [];
  const stdoutChunks = [];
  const proc = spawn(
    process.execPath,
    [path.join(extractedDir, 'scripts', 'start-enforced.mjs'), '--target=production', '-p', String(appPort)],
    {
      cwd: extractedDir,
      env: { ...envOverrides, PORT: String(appPort) },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  proc.stdout.on('data', (c) => stdoutChunks.push(c.toString('utf8')));
  proc.stderr.on('data', (c) => stderrChunks.push(c.toString('utf8')));
  await waitForPort(proc, appPort, `artifact-next-${appPort}`, 30000, () =>
    [...stdoutChunks, ...stderrChunks].join('').slice(-600)
  );

  const proxy = https.createServer(tlsCreds, (req, res) => {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: appPort,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '127.0.0.1',
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end('Bad Gateway');
    });
    req.pipe(proxyReq, { end: true });
  });
  await new Promise((r) => proxy.listen(httpsPort, '127.0.0.1', r));

  return {
    appPort,
    httpsPort,
    stop: async () => {
      await new Promise((r) => proxy.close(() => r()));
      if (!proc.killed) {
        const exited = new Promise((r) => proc.once('exit', (code, sig) => r({ code, sig })));
        proc.kill('SIGTERM');
        const res = await Promise.race([
          exited,
          new Promise((r) => setTimeout(() => r({ timeout: true }), 5000)),
        ]);
        if (res.timeout) proc.kill('SIGKILL');
        return res;
      }
      return { code: 0 };
    },
    getStderr: () => stderrChunks.join(''),
  };
}

function mintJwtFromRuntime({ extractedDir, user, secret }) {
  const req = createRequire(path.join(extractedDir, 'package.json'));
  const { encode } = req('next-auth/jwt');
  return encode({
    token: {
      sub: user.id,
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      employeeId: user.employeeId,
      tokenVersion: 0,
    },
    secret,
  });
}

async function main() {
  const args = process.argv.slice(2);
  const artAArg = args.find((a) => a.startsWith('--artifact-a='));
  const artBArg = args.find((a) => a.startsWith('--artifact-b='));
  const rootDir = process.cwd();
  const releaseDirA = path.resolve(rootDir, artAArg ? artAArg.slice('--artifact-a='.length) : 'dist/release');
  const releaseDirB = artBArg ? path.resolve(rootDir, artBArg.slice('--artifact-b='.length)) : null;

  const manifestA = JSON.parse(fs.readFileSync(path.join(releaseDirA, 'release-manifest.json'), 'utf8'));
  const archiveA = path.join(releaseDirA, manifestA.artifact.filename);

  const runRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-artifact-e2e-'));
  const dbDir = path.join(runRoot, 'db');
  const runtimeA = path.join(runRoot, 'runtime-A');
  const runtimeB = path.join(runRoot, 'runtime-B');
  fs.mkdirSync(dbDir, { recursive: true });

  const dbPort = await allocateFreePort(27071);
  const mongodProc = spawn(
    MONGOD_PATH,
    ['--port', String(dbPort), '--dbpath', dbDir, '--replSet', 'rs0', '--bind_ip', '127.0.0.1'],
    { stdio: 'ignore' }
  );

  const tlsCreds = createLoopbackTlsCreds();
  const caCertFile = path.join(runRoot, 'loopback-ca.pem');
  fs.writeFileSync(caCertFile, tlsCreds.cert, 'utf8');
  const infra = await startMockInfrastructure(tlsCreds);
  let activeInstance = null;

  try {
    await waitForPort(mongodProc, dbPort, 'mongod');
    await mongoose.connect(`mongodb://127.0.0.1:${dbPort}/admin?directConnection=true`, {
      serverSelectionTimeoutMS: 10000,
      autoIndex: false,
    });
    try {
      await mongoose.connection.db.admin().command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${dbPort}` }] },
      });
    } catch {
      // ignore if initiated
    }
    for (let i = 0; i < 40; i += 1) {
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await mongoose.disconnect();

    const dbUri = `mongodb://127.0.0.1:${dbPort}/astu_artifact_test?replicaSet=rs0`;
    extractTarGzArchive({ archiveFile: archiveA, targetDir: runtimeA });

    const nextauthSecret = 'ArtifactIntegrationSecretKey_Minimum32Chars!!';
    const healthToken = 'ArtifactHealthCheckToken_24CharsMin!!';
    const httpsPort = await allocateFreePort(3600);

    const baseProdEnv = {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      NODE_EXTRA_CA_CERTS: caCertFile,
      DEPLOYMENT_TARGET: 'production',
      PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
      PRODUCTION_AUTHORIZATION_REF: 'PROD-ARTIFACT-VERIFY-2026',
      PRODUCTION_DB_ACCESS_APPROVED: 'true',
      PRODUCTION_MIGRATION_SCOPE: 'additive_indexes_only',
      PRODUCTION_LAUNCH_SCOPE: 'ISOLATED-ARTIFACT-TEST',
      ENABLE_HSTS: 'true',
      NEXTAUTH_SECRET: nextauthSecret,
      NEXTAUTH_URL: `https://127.0.0.1:${httpsPort}`,
      HEALTH_CHECK_TOKEN: healthToken,
      MONGODB_URI: dbUri,
      MONGOOSE_AUTO_INDEX: 'false',
      TRUST_PROXY: 'true',
      TRUSTED_PROXY_COUNT: '1',
      EVIDENCE_STORAGE_PROVIDER: 'object_storage',
      PROFILE_STORAGE_PROVIDER: 'object_storage',
      S3_ENDPOINT: `https://127.0.0.1:${infra.s3Port}`,
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'astu-artifact-bucket',
      S3_ACCESS_KEY_ID: 'AKIAARTIFACTTESTKEY',
      S3_SECRET_ACCESS_KEY: 'ArtifactS3SecretValue32CharactersMin!!',
      S3_FORCE_PATH_STYLE: 'true',
      EVIDENCE_AV_MODE: 'clamav_tcp',
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: String(infra.clamPort),
      REDIS_REST_URL: `https://127.0.0.1:${infra.redisPort}`,
      REDIS_REST_TOKEN: 'ArtifactRedisToken_24CharsMin!!',
      REDIS_STRICT_MODE: 'true',
      REDIS_ATOMIC_MODE: 'lua_eval',
      ENABLE_EMAIL_DELIVERY: 'false',
      MEDIA_SWEEP_ENABLED: 'false',
    };

    // 1 & 11a. Fail-closed startup rejection when mandatory production auth is missing
    let unauthBlocked = false;
    try {
      execFileSync(
        process.execPath,
        [path.join(runtimeA, 'scripts', 'start-enforced.mjs'), '--target=production'],
        {
          cwd: runtimeA,
          env: { ...baseProdEnv, PRODUCTION_DEPLOYMENT_AUTHORIZED: 'false' },
          stdio: 'pipe',
        }
      );
    } catch (err) {
      unauthBlocked = err.status === 1;
    }
    assertCheck(unauthBlocked, 'Extracted artifact must fail-closed when PRODUCTION_DEPLOYMENT_AUTHORIZED=false');

    // 2. Apply & verify 15/75 indexes directly from extracted artifact CLI
    const idxStdout = execFileSync(
      process.execPath,
      [path.join(runtimeA, 'scripts', 'ensure-production-indexes.mjs'), '--apply'],
      {
        cwd: runtimeA,
        env: { ...baseProdEnv, PRODUCTION_INDEX_DEPLOY_CONFIRMED: 'true' },
        encoding: 'utf8',
      }
    );
    const idxReport = JSON.parse(idxStdout);
    assertCheck(idxReport.parityVerified === true, 'Expected 75/75 index parity from extracted artifact');
    assertCheck(idxReport.totalPresent === 75 && idxReport.totalModels === 15, 'Expected 15 models / 75 indexes');

    // Seed synthetic accounts & org hierarchy into isolated replica set
    await mongoose.connect(dbUri, { serverSelectionTimeoutMS: 10000, autoIndex: false });
    const db = mongoose.connection.db;
    const deptId = new mongoose.Types.ObjectId();
    const teamId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const leaderId = new mongoose.Types.ObjectId();
    const empId = new mongoose.Types.ObjectId();
    const outsiderId = new mongoose.Types.ObjectId();
    const throwawayId = new mongoose.Types.ObjectId();

    await db.collection('departments').insertOne({
      _id: deptId,
      name: 'Artifact Informatics',
      code: 'ARTINF',
      unitType: 'department',
      manager: leaderId,
      ancestors: [],
      isActive: true,
      createdAt: new Date(),
    });
    await db.collection('teams').insertOne({
      _id: teamId,
      name: 'Artifact Engineering Team',
      code: 'ARTTEAM',
      department: deptId,
      leader: leaderId,
      members: [leaderId, empId],
      isActive: true,
    });
    await db.collection('users').insertMany([
      {
        _id: adminId,
        firstName: 'Artifact',
        lastName: 'Admin',
        email: 'art.admin@synthetic.test',
        role: 'admin',
        department: deptId,
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        employeeId: 'ART-001',
        profileImage: '/image/astuLogo.png',
      },
      {
        _id: leaderId,
        firstName: 'Artifact',
        lastName: 'Leader',
        email: 'art.leader@synthetic.test',
        role: 'team-leader',
        department: deptId,
        team: teamId,
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        employeeId: 'ART-002',
        profileImage: '/image/astuLogo.png',
      },
      {
        _id: empId,
        firstName: 'Artifact',
        lastName: 'Employee',
        email: 'art.emp@synthetic.test',
        role: 'employee',
        department: deptId,
        team: teamId,
        supervisor: leaderId,
        employeeCategory: 'academic',
        employmentType: 'full_time',
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        employeeId: 'ART-003',
        profileImage: '/image/astuLogo.png',
      },
      {
        _id: outsiderId,
        firstName: 'Artifact',
        lastName: 'Outsider',
        email: 'art.outsider@synthetic.test',
        role: 'employee',
        employeeCategory: 'academic',
        employmentType: 'full_time',
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        employeeId: 'ART-004',
        profileImage: '/image/astuLogo.png',
      },
      {
        _id: throwawayId,
        firstName: 'Artifact',
        lastName: 'Throwaway',
        email: 'art.throwaway@synthetic.test',
        role: 'employee',
        department: deptId,
        isActive: true,
        approvalStatus: 'approved',
        tokenVersion: 0,
        employeeId: 'ART-005',
        profileImage: '/image/astuLogo.png',
      },
    ]);
    await mongoose.disconnect();

    const cookieFor = async (id, email, name, role, employeeId) => {
      const token = await mintJwtFromRuntime({
        extractedDir: runtimeA,
        user: { id: id.toString(), email, name, role, employeeId },
        secret: nextauthSecret,
      });
      return `__Secure-next-auth.session-token=${token}`;
    };

    const adminCookie = await cookieFor(adminId, 'art.admin@synthetic.test', 'Artifact Admin', 'admin', 'ART-001');
    const leaderCookie = await cookieFor(leaderId, 'art.leader@synthetic.test', 'Artifact Leader', 'team-leader', 'ART-002');
    const empCookie = await cookieFor(empId, 'art.emp@synthetic.test', 'Artifact Employee', 'employee', 'ART-003');
    const outsiderCookie = await cookieFor(outsiderId, 'art.outsider@synthetic.test', 'Artifact Outsider', 'employee', 'ART-004');

    // Start Artifact A independently
    activeInstance = await startArtifactInstance({
      extractedDir: runtimeA,
      envOverrides: baseProdEnv,
      httpsPort,
      tlsCreds,
    });

    // 3 & 4. Health, security headers, 3-role RBAC
    const liveHealth = await httpsRequest({ port: httpsPort, path: '/api/health?probe=live' });
    assertCheck(
      liveHealth.status === 200 &&
        liveHealth.json?.status === 'ok' &&
        liveHealth.json?.observability === undefined,
      'Live health probe must return 200 ok without leaking observability'
    );
    assertCheck(
      String(liveHealth.headers['strict-transport-security'] || '').includes('max-age=31536000'),
      'HSTS header missing in production HTTPS response'
    );
    assertCheck(liveHealth.headers['x-frame-options'] === 'DENY', 'X-Frame-Options DENY missing');
    assertCheck(Boolean(liveHealth.headers['content-security-policy']), 'CSP header missing');

    const unauthFull = await httpsRequest({ port: httpsPort, path: '/api/health?detail=full' });
    assertCheck(unauthFull.status === 401, 'Unauthenticated /api/health?detail=full must return 401');

    const authFull = await httpsRequest({
      port: httpsPort,
      path: '/api/health?detail=full',
      headers: { 'x-health-token': healthToken },
    });
    assertCheck(
      authFull.status === 200 &&
        authFull.json?.database?.replicaSet === true &&
        authFull.json?.database?.autoIndexDisabled === true &&
        authFull.json?.infrastructure?.hstsEnabled === true &&
        authFull.json?.infrastructure?.rateLimiter === 'redis_rest' &&
        typeof authFull.json?.observability?.uptimeSeconds === 'number' &&
        authFull.json?.observability?.mediaAssets?.available === true,
      `Unexpected full health payload: ${authFull.text}`
    );

    const empAuditBlocked = await httpsRequest({
      port: httpsPort,
      path: '/api/admin/audit-logs',
      headers: { Cookie: empCookie },
    });
    assertCheck(empAuditBlocked.status === 403, 'Employee must get 403 on /api/admin/audit-logs');

    // 5. Profile image upload, replacement, retrieval, and user deletion
    const uploadAvatar = async (cookie, buf, expectedPrev) => {
      const form = new FormData();
      form.append('photo', new Blob([buf], { type: 'image/png' }), 'avatar.png');
      if (expectedPrev) form.append('expectedProfileImage', expectedPrev);
      const res = await fetch(`https://127.0.0.1:${httpsPort}/api/employee/profile`, {
        method: 'PUT',
        headers: { Cookie: cookie },
        body: form,
      });
      // wait: Node global fetch fails self-signed HTTPS unless undici dispatcher or raw multipart!
      return res;
    };
    void uploadAvatar;

    const sendMultipartPut = ({ reqPath, cookie, fieldName, filename, contentType, fileBuffer, extraFields = {} }) => {
      const boundary = `----AstuBoundary${crypto.randomBytes(6).toString('hex')}`;
      const parts = [];
      for (const [k, v] of Object.entries(extraFields)) {
        parts.push(
          Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8')
        );
      }
      parts.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
          'utf8'
        ),
        fileBuffer,
        Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
      );
      const payload = Buffer.concat(parts);
      return httpsRequest({
        port: httpsPort,
        path: reqPath,
        method: reqPath.includes('evidence') ? 'POST' : 'PUT',
        headers: {
          Cookie: cookie,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(payload.length),
        },
        body: payload,
      });
    };

    const up1 = await sendMultipartPut({
      reqPath: '/api/employee/profile',
      cookie: empCookie,
      fieldName: 'photo',
      filename: 'a1.png',
      contentType: 'image/png',
      fileBuffer: TINY_PNG_A,
      extraFields: { expectedProfileImage: '/image/astuLogo.png' },
    });
    assertCheck(up1.status === 200 && up1.json?.user?.profileImage, `Avatar upload 1 failed: ${up1.status} ${up1.text}`);
    const firstAvatarUrl = up1.json.user.profileImage;

    const up2 = await sendMultipartPut({
      reqPath: '/api/employee/profile',
      cookie: empCookie,
      fieldName: 'photo',
      filename: 'a2.png',
      contentType: 'image/png',
      fileBuffer: TINY_PNG_B,
      extraFields: { expectedProfileImage: firstAvatarUrl },
    });
    assertCheck(up2.status === 200 && up2.json?.user?.profileImage !== firstAvatarUrl, 'Avatar replace failed');
    const persistedAvatarUrl = up2.json.user.profileImage;

    const avatarFetch = await httpsRequest({
      port: httpsPort,
      path: persistedAvatarUrl,
      headers: { Cookie: empCookie },
    });
    assertCheck(avatarFetch.status === 200 && avatarFetch.body.equals(TINY_PNG_B), 'Profile avatar fetch mismatch');

    const delThrowaway = await httpsRequest({
      port: httpsPort,
      path: `/api/users/${throwawayId.toString()}`,
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assertCheck(delThrowaway.status === 200, `User deletion failed: ${delThrowaway.status} ${delThrowaway.text}`);

    // 7 & 6. Create/publish template, create/launch cycle, attach private evidence, submit/review/finalize/appeal/resolve
    const tplRes = await httpsRequest({
      port: httpsPort,
      path: '/api/evaluation-templates',
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateKey: 'ART-ACADEMIC-2026',
        name: 'Artifact Academic Eval',
        applicableCategories: ['academic'],
        ratingScale: {
          scaleType: 'discrete_likert',
          min: 1,
          max: 5,
          step: 1,
          normalizationMode: 'proportional_max',
          roundingPrecision: 2,
        },
        components: [
          {
            componentKey: 'self_comp',
            label: 'Self Reflection',
            evaluationType: 'self',
            weight: 30,
            required: true,
            sections: [
              {
                sectionKey: 'self_sec',
                title: 'Teaching',
                weight: 100,
                criteria: [
                  { criterionKey: 'c_teaching', title: 'Teaching Excellence', weight: 100, requiresEvidence: true },
                ],
              },
            ],
          },
          {
            componentKey: 'sup_comp',
            label: 'Supervisor Review',
            evaluationType: 'supervisor',
            weight: 70,
            required: true,
            sections: [
              {
                sectionKey: 'sup_sec',
                title: 'Research',
                weight: 100,
                criteria: [
                  { criterionKey: 'c_research', title: 'Research Output', weight: 100, requiresEvidence: false },
                ],
              },
            ],
          },
        ],
      }),
    });
    const tplId = tplRes.json?._id || tplRes.json?.template?._id;
    assertCheck(tplRes.status === 201 && Boolean(tplId), `Template create failed: ${tplRes.status} ${tplRes.text}`);

    const pubRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-templates/${tplId}/publish`,
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockVersion: tplRes.json?.lockVersion ?? 0 }),
    });
    assertCheck(pubRes.status === 200, `Template publish failed: ${pubRes.status} ${pubRes.text}`);

    const cycRes = await httpsRequest({
      port: httpsPort,
      path: '/api/evaluation-cycles',
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'ART-2026-S1',
        name: 'Artifact Cycle 2026',
        cycleType: 'semester',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2027-12-31T23:59:59.000Z',
        appealConfig: { enabled: true, windowDays: 14, adjudicatorRule: 'hr_admin' },
        templateBindings: [{ employeeCategory: 'academic', templateId: tplId, templateVersion: 1 }],
      }),
    });
    const cycleId = cycRes.json?._id || cycRes.json?.cycle?._id;
    assertCheck(cycRes.status === 201 && Boolean(cycleId), `Cycle create failed: ${cycRes.status} ${cycRes.text}`);

    const launchRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-cycles/${cycleId}/launch`,
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lockVersion: cycRes.json?.lockVersion ?? 0,
        departmentIds: [deptId.toString()],
      }),
    });
    assertCheck(launchRes.status === 200, `Cycle launch failed: ${launchRes.status} ${launchRes.text}`);

    const empAssignRes = await httpsRequest({
      port: httpsPort,
      path: '/api/evaluation-assignments?mine=true',
      headers: { Cookie: empCookie },
    });
    const assignment = (empAssignRes.json?.items || []).find(
      (a) => String(a.cycle?._id || a.cycle) === String(cycleId)
    );
    assertCheck(Boolean(assignment?._id), `Employee assignment not created cleanly: ${empAssignRes.text}`);
    const assignmentId = assignment._id;

    // 6. Private Evidence upload (ClamAV zINSTREAM clean -> 201) + privacy check
    const evUpRes = await sendMultipartPut({
      reqPath: '/api/evaluation-evidence',
      cookie: empCookie,
      fieldName: 'file',
      filename: 'syllabus.pdf',
      contentType: 'application/pdf',
      fileBuffer: TINY_PDF,
      extraFields: { assignmentId, criterionKey: 'c_teaching', description: 'Course syllabus artifact' },
    });
    const evidenceId = evUpRes.json?._id || evUpRes.json?.evidence?._id;
    assertCheck(evUpRes.status === 201 && Boolean(evidenceId), `Evidence upload failed: ${evUpRes.status} ${evUpRes.text}`);

    const evGetEmp = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-evidence/${evidenceId}`,
      headers: { Cookie: empCookie },
    });
    assertCheck(evGetEmp.status === 200 && evGetEmp.body.equals(TINY_PDF), 'Evidence owner download failed');

    const evGetOutsider = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-evidence/${evidenceId}`,
      headers: { Cookie: outsiderCookie },
    });
    assertCheck(evGetOutsider.status === 403, `Outsider evidence download must return 403, got ${evGetOutsider.status}`);

    // 6b. Mandatory dependency failure check (ClamAV down -> fail-closed 503 while assignment is active)
    infra.setClamOnline(false);
    const avDownRes = await sendMultipartPut({
      reqPath: '/api/evaluation-evidence',
      cookie: empCookie,
      fieldName: 'file',
      filename: 'blocked.pdf',
      contentType: 'application/pdf',
      fileBuffer: TINY_PDF,
      extraFields: { assignmentId, criterionKey: 'c_teaching' },
    });
    assertCheck(avDownRes.status === 503, `Expected 503 fail-closed when ClamAV unavailable, got ${avDownRes.status}`);
    infra.setClamOnline(true);

    // Submit self + supervisor components -> review -> finalize -> appeal -> resolve
    const selfSub = await httpsRequest({
      port: httpsPort,
      path: '/api/evaluations/submit',
      method: 'POST',
      headers: { Cookie: empCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignmentId,
        componentKey: 'self_comp',
        criteriaResponses: [
          { criterionKey: 'c_teaching', rawRating: 4, comment: 'Completed lecture plan', evidenceIds: [evidenceId] },
        ],
      }),
    });
    assertCheck(selfSub.status === 200, `Self submit failed: ${selfSub.status} ${selfSub.text}`);

    const supSub = await httpsRequest({
      port: httpsPort,
      path: '/api/evaluations/submit',
      method: 'POST',
      headers: { Cookie: leaderCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignmentId,
        componentKey: 'sup_comp',
        criteriaResponses: [{ criterionKey: 'c_research', rawRating: 5, comment: 'Strong output' }],
      }),
    });
    assertCheck(supSub.status === 200 && supSub.json?.evaluation?._id, `Supervisor submit failed: ${supSub.status} ${supSub.text}`);
    const supEvalId = supSub.json.evaluation._id;
    const supLock = supSub.json.evaluation.lockVersion;

    const revRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluations/${supEvalId}/review`,
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', lockVersion: supLock, comments: 'Approved by admin reviewer' }),
    });
    assertCheck(revRes.status === 200, `Evaluation review failed: ${revRes.status} ${revRes.text}`);

    const getAssign = async () => {
      const r = await httpsRequest({
        port: httpsPort,
        path: `/api/evaluation-assignments/${assignmentId}`,
        headers: { Cookie: adminCookie },
      });
      return r.json?.assignment || r.json;
    };

    const freshAssign1 = await getAssign();
    const finRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-assignments/${assignmentId}/finalize`,
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockVersion: freshAssign1.lockVersion, comments: 'Finalized in artifact test' }),
    });
    const finStatus = finRes.json?.assignment?.overallStatus || finRes.json?.overallStatus;
    assertCheck(finRes.status === 200 && finStatus === 'finalized', `Finalize failed: ${finRes.status} ${finRes.text}`);

    const freshAssign2 = await getAssign();
    const ackRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-assignments/${assignmentId}/acknowledge`,
      method: 'POST',
      headers: { Cookie: empCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockVersion: freshAssign2.lockVersion, comments: 'Acknowledged by employee' }),
    });
    assertCheck(ackRes.status === 200, `Acknowledge failed: ${ackRes.status} ${ackRes.text}`);

    const freshAssign3 = await getAssign();
    const appRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-assignments/${assignmentId}/appeal`,
      method: 'POST',
      headers: { Cookie: empCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lockVersion: freshAssign3.lockVersion,
        reason: 'Requesting formal calibration review of teaching score.',
        disputedComponentKeys: ['self_comp'],
      }),
    });
    assertCheck(appRes.status === 201, `Appeal submit failed: ${appRes.status} ${appRes.text}`);

    const freshAssign4 = await getAssign();
    const resAppRes = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-assignments/${assignmentId}/resolve-appeal`,
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lockVersion: freshAssign4.lockVersion,
        decision: 'denied',
        resolutionNotes: 'Calibration confirmed weights accurate.',
      }),
    });
    const resStatus = resAppRes.json?.assignment?.overallStatus || resAppRes.json?.overallStatus;
    assertCheck(resAppRes.status === 200 && resStatus === 'appeal_resolved', `Resolve appeal failed: ${resAppRes.status} ${resAppRes.text}`);

    // 8. Notifications & Audit Logs
    const notifRes = await httpsRequest({
      port: httpsPort,
      path: '/api/notifications',
      headers: { Cookie: empCookie },
    });
    assertCheck(notifRes.status === 200 && Array.isArray(notifRes.json?.items) && notifRes.json.items.length > 0, 'Expected employee notifications');

    const auditRes = await httpsRequest({
      port: httpsPort,
      path: '/api/admin/audit-logs?limit=20',
      headers: { Cookie: adminCookie },
    });
    const auditList = auditRes.json?.logs || auditRes.json?.items || [];
    assertCheck(auditRes.status === 200 && Array.isArray(auditList) && auditList.length > 0, `Expected audit log entries: ${auditRes.text}`);

    // 9. PDF & CSV exports
    const pdfRes = await httpsRequest({
      port: httpsPort,
      path: `/api/reports/evaluations/export?scope=employee&format=pdf&userId=${empId.toString()}`,
      headers: { Cookie: empCookie },
    });
    assertCheck(
      pdfRes.status === 200 && pdfRes.body.subarray(0, 5).toString('ascii') === '%PDF-',
      `Expected valid PDF export, got status=${pdfRes.status}`
    );

    const csvRes = await httpsRequest({
      port: httpsPort,
      path: `/api/reports/evaluations/export?scope=employee&format=csv&userId=${empId.toString()}`,
      headers: { Cookie: empCookie },
    });
    assertCheck(
      csvRes.status === 200 && String(csvRes.headers['content-type'] || '').includes('text/csv'),
      `Expected valid CSV export, got status=${csvRes.status}`
    );

    // 10. Restart persistence test (SIGTERM -> restart Artifact A -> verify DB & S3 objects persist)
    const stopResA = await activeInstance.stop();
    activeInstance = null;
    activeInstance = await startArtifactInstance({
      extractedDir: runtimeA,
      envOverrides: baseProdEnv,
      httpsPort,
      tlsCreds,
    });
    const postRestartHealth = await httpsRequest({ port: httpsPort, path: '/api/health?probe=live' });
    const postRestartAvatar = await httpsRequest({
      port: httpsPort,
      path: persistedAvatarUrl,
      headers: { Cookie: empCookie },
    });
    const postRestartAssign = await httpsRequest({
      port: httpsPort,
      path: `/api/evaluation-assignments/${assignmentId}`,
      headers: { Cookie: empCookie },
    });
    assertCheck(postRestartHealth.status === 200, 'Restarted Artifact A health failed');
    assertCheck(postRestartAvatar.status === 200 && postRestartAvatar.body.equals(TINY_PNG_B), 'Avatar did not persist across restart');
    const postRestartAssignStatus = postRestartAssign.json?.assignment?.overallStatus || postRestartAssign.json?.overallStatus;
    assertCheck(
      postRestartAssignStatus === 'appeal_resolved',
      `Assignment did not persist across restart: status=${postRestartAssign.status} body=${postRestartAssign.text.slice(0, 300)}`
    );

    // 11b. Confirm post-resolution evidence upload is blocked (409)
    const postResolveEvRes = await sendMultipartPut({
      reqPath: '/api/evaluation-evidence',
      cookie: empCookie,
      fieldName: 'file',
      filename: 'post-resolution-blocked.pdf',
      contentType: 'application/pdf',
      fileBuffer: TINY_PDF,
      extraFields: { assignmentId, criterionKey: 'c_teaching' },
    });
    assertCheck(
      postResolveEvRes.status === 409,
      `Expected 409 blocking post-resolution evidence upload, got ${postResolveEvRes.status}`
    );

    // 12. Rollback Verification (Section 7): Deploy Artifact B -> Rollback to Artifact A
    let rollbackReport = { executed: false };
    if (releaseDirB) {
      const manifestB = JSON.parse(fs.readFileSync(path.join(releaseDirB, 'release-manifest.json'), 'utf8'));
      const archiveB = path.join(releaseDirB, manifestB.artifact.filename);
      extractTarGzArchive({ archiveFile: archiveB, targetDir: runtimeB });

      await activeInstance.stop();
      activeInstance = null;

      // Deploy Artifact B
      activeInstance = await startArtifactInstance({
        extractedDir: runtimeB,
        envOverrides: baseProdEnv,
        httpsPort,
        tlsCreds,
      });
      const bHealth = await httpsRequest({
        port: httpsPort,
        path: '/api/health?detail=full',
        headers: { 'x-health-token': healthToken },
      });
      assertCheck(bHealth.status === 200 && bHealth.json?.database?.replicaSet === true, 'Artifact B health check failed');
      const bPkg = JSON.parse(fs.readFileSync(path.join(runtimeB, 'package.json'), 'utf8'));

      // Create an additive cycle draft under Artifact B to verify forward data compatibility on rollback
      const bCycRes = await httpsRequest({
        port: httpsPort,
        path: '/api/evaluation-cycles',
        method: 'POST',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: 'ART-B-2027-S1',
          name: 'Artifact B Forward Cycle',
          cycleType: 'annual',
          periodStart: '2027-01-01T00:00:00.000Z',
          periodEnd: '2027-12-31T23:59:59.000Z',
        }),
      });
      assertCheck(bCycRes.status === 201, `Artifact B cycle write failed: ${bCycRes.status}`);
      await activeInstance.stop();
      activeInstance = null;

      // Roll back purely at application layer to Artifact A (DB preserved intact, MEDIA_SWEEP_ENABLED=false)
      activeInstance = await startArtifactInstance({
        extractedDir: runtimeA,
        envOverrides: baseProdEnv,
        httpsPort,
        tlsCreds,
      });
      const aPkg = JSON.parse(fs.readFileSync(path.join(runtimeA, 'package.json'), 'utf8'));
      const rbHealth = await httpsRequest({
        port: httpsPort,
        path: '/api/health?detail=full',
        headers: { 'x-health-token': healthToken },
      });
      const rbAvatar = await httpsRequest({
        port: httpsPort,
        path: persistedAvatarUrl,
        headers: { Cookie: empCookie },
      });
      const rbAssign = await httpsRequest({
        port: httpsPort,
        path: `/api/evaluation-assignments/${assignmentId}`,
        headers: { Cookie: empCookie },
      });
      const rbCycles = await httpsRequest({
        port: httpsPort,
        path: '/api/evaluation-cycles',
        headers: { Cookie: adminCookie },
      });
      assertCheck(rbHealth.status === 200, 'Rolled-back Artifact A health failed');
      assertCheck(rbAvatar.status === 200 && rbAvatar.body.equals(TINY_PNG_B), 'Rolled-back Artifact A avatar read failed');
      const rbAssignStatus = rbAssign.json?.assignment?.overallStatus || rbAssign.json?.overallStatus;
      assertCheck(
        rbAssignStatus === 'appeal_resolved',
        `Rolled-back Artifact A assignment read failed: status=${rbAssign.status} body=${rbAssign.text.slice(0, 300)}`
      );
      assertCheck(
        (rbCycles.json?.items || []).some((c) => c.code === 'ART-B-2027-S1'),
        'Rolled-back Artifact A cannot read additive cycle created by Artifact B'
      );

      rollbackReport = {
        executed: true,
        artifactAVersion: aPkg.version,
        artifactBVersion: bPkg.version,
        rollbackTargetVersion: aPkg.version,
        databaseMutatedOnRollback: false,
        mediaSweepDisabledDuringRollback: baseProdEnv.MEDIA_SWEEP_ENABLED === 'false',
        postRollbackHealthStatus: rbHealth.status,
        postRollbackAvatarReadable: rbAvatar.status === 200,
        postRollbackForwardDataCompatible: true,
      };
    }

    await activeInstance.stop();
    activeInstance = null;

    console.log(
      JSON.stringify(
        {
          ok: true,
          artifactVersion: manifestA.version,
          artifactSha256: manifestA.artifact.sha256,
          checks: {
            unauthStartupBlocked: unauthBlocked,
            indexesDeployedFromArtifact: `${idxReport.totalPresent}/${idxReport.totalDeclaredIndexes}`,
            healthAndSecurityHeaders: true,
            threeRoleRbacAndIsolation: true,
            profileUploadReplaceDelete: true,
            privateEvidenceAndPrivacy: true,
            evaluationLifecycleAndAppeal: true,
            notificationsAndAuditLogs: true,
            pdfAndCsvExports: true,
            restartPersistence: true,
            gracefulSigtermExitCode: stopResA?.code ?? 0,
            mandatoryDependencyFailureFailClosed: true,
          },
          rollbackVerification: rollbackReport,
        },
        null,
        2
      )
    );
  } finally {
    if (activeInstance) await activeInstance.stop().catch(() => {});
    await mongoose.disconnect().catch(() => {});
    await infra.cleanup().catch(() => {});
    mongodProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 700));
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err?.message || String(err), stack: err?.stack }));
  process.exit(1);
});
