import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

const { default: User } = await import('@/models/User');
const { default: AuditLog } = await import('@/models/AuditLog');
const { default: PasswordResetToken } = await import('@/models/PasswordResetToken');

const {
  RATE_LIMIT_LUA_SCRIPT,
  checkDistributedRateLimit,
  getAccountRateLimitKey,
  getClientKey,
  getRateLimitBackendStatus,
  probeRedisRateLimitCapability,
  resetRateLimits,
  resolveRedisTimeoutMs,
} = await import('@/lib/rateLimit');

const { POST: registerPost } = await import('@/app/api/auth/register/route');
const { POST: changePasswordPost } = await import('@/app/api/auth/change-password/route');
const { POST: forgotPasswordPost } = await import('@/app/api/auth/forgot-password/route');
const { POST: resetPasswordPost } = await import('@/app/api/auth/reset-password/route');
const { POST: nextAuthPost } = await import('@/app/api/auth/[...nextauth]/route');

function makeJsonRequest(url, body, headers = {}) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function makeQuery(resultOrFn) {
  const state = { leanMode: false };
  const exec = async () => {
    const val = typeof resultOrFn === 'function' ? await resultOrFn(state) : resultOrFn;
    if (!val) return null;
    if (state.leanMode && typeof val.toObject === 'function') {
      return val.toObject();
    }
    return val;
  };
  return {
    select() {
      return this;
    },
    populate() {
      return this;
    },
    lean() {
      state.leanMode = true;
      return this;
    },
    then(onFulfilled, onRejected) {
      return exec().then(onFulfilled, onRejected);
    },
  };
}

/**
 * Ephemeral local HTTP mock simulating Redis REST semantics (Lua EVAL & Redis 7 /multi-exec)
 * for local automated integration testing. Not a substitute for live SBR-B7 / IAT-06 provider checks.
 */
function startSimulatedRedisServer() {
  const kv = new Map();
  const requests = [];
  const state = {
    mode: 'ok', // 'ok' | 'http_503' | 'cmd_error' | 'malformed' | 'hang' | 'redis_v6'
    hangMs: 600,
    token: 'test-redis-token',
  };

  function readKeyEntry(key) {
    const entry = kv.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      kv.delete(key);
      return null;
    }
    return entry;
  }

  function execCommand(cmd) {
    const name = String(cmd[0] || '').toUpperCase();
    if (name === 'PING') {
      return { result: 'PONG' };
    }
    if (name === 'EVAL') {
      const script = String(cmd[1] || '');
      if (script.includes("redis.call('PING')")) {
        return { result: 'PONG' };
      }
      const key = String(cmd[3]);
      const windowMs = Number(cmd[4]);
      let entry = readKeyEntry(key);
      if (!entry) {
        entry = { value: 0, expiresAt: null };
        kv.set(key, entry);
      }
      entry.value += 1;
      const pttl = entry.expiresAt === null ? -1 : entry.expiresAt - Date.now();
      if (entry.value === 1 || pttl < 0) {
        entry.expiresAt = Date.now() + windowMs;
      }
      return { result: [entry.value, Math.max(1, entry.expiresAt - Date.now())] };
    }
    if (name === 'SET') {
      const key = String(cmd[1]);
      const value = cmd[2];
      const hasPx = String(cmd[3] || '').toUpperCase() === 'PX';
      const px = hasPx ? Number(cmd[4]) : null;
      kv.set(key, { value, expiresAt: px ? Date.now() + px : null });
      return { result: 'OK' };
    }
    if (name === 'INCR') {
      const key = String(cmd[1]);
      let entry = readKeyEntry(key);
      if (!entry) {
        entry = { value: 0, expiresAt: null };
        kv.set(key, entry);
      }
      entry.value += 1;
      return { result: entry.value };
    }
    if (name === 'PEXPIRE') {
      const key = String(cmd[1]);
      const ms = Number(cmd[2]);
      const flag = cmd[3] ? String(cmd[3]).toUpperCase() : null;
      if (flag === 'NX' && state.mode === 'redis_v6') {
        return { error: "ERR wrong number of arguments for 'pexpire' command" };
      }
      const entry = readKeyEntry(key);
      if (!entry) return { result: 0 };
      if (flag === 'NX' && entry.expiresAt !== null) {
        return { result: 0 };
      }
      entry.expiresAt = Date.now() + ms;
      return { result: 1 };
    }
    if (name === 'PTTL') {
      const key = String(cmd[1]);
      const entry = readKeyEntry(key);
      if (!entry) return { result: -2 };
      if (entry.expiresAt === null) return { result: -1 };
      return { result: Math.max(1, entry.expiresAt - Date.now()) };
    }
    if (name === 'DEL') {
      const key = String(cmd[1]);
      return { result: kv.delete(key) ? 1 : 0 };
    }
    return { error: `ERR unknown command '${name}'` };
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      requests.push({ url: req.url, method: req.method, rawBody });

      if (req.headers.authorization !== `Bearer ${state.token}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      if (state.mode === 'hang') {
        setTimeout(() => {
          if (!res.destroyed) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ result: [1, 60000] }));
          }
        }, state.hangMs);
        return;
      }

      if (state.mode === 'http_503') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Service Unavailable' }));
        return;
      }

      if (state.mode === 'malformed') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>not-json</html>');
        return;
      }

      const parsed = JSON.parse(rawBody || 'null');

      if (req.url === '/multi-exec') {
        if (state.mode === 'cmd_error') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ result: 1 }, { error: 'ERR syntax error' }, { result: -1 }]));
          return;
        }
        const results = parsed.map((cmd) => execCommand(cmd));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(results));
        return;
      }

      if (state.mode === 'cmd_error') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'ERR Error running script' }));
        return;
      }

      const out = execCommand(parsed);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        kv,
        requests,
        state,
        reset() {
          kv.clear();
          requests.length = 0;
          state.mode = 'ok';
        },
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

describe('WS04-004: Distributed Atomic Rate Limiting Suite', () => {
  let simRedis;
  let storeUsers;
  let activeUser;
  let existingHash;
  let envSnapshot;

  const ENV_KEYS = [
    'REDIS_REST_URL',
    'REDIS_REST_TOKEN',
    'REDIS_STRICT_MODE',
    'REDIS_ATOMIC_MODE',
    'REDIS_TIMEOUT_MS',
    'TRUST_PROXY',
    'TRUSTED_PROXY_COUNT',
    'AUTH_REGISTER_IP_MAX_ATTEMPTS',
    'AUTH_REGISTER_ACCOUNT_MAX_ATTEMPTS',
    'AUTH_REGISTER_MAX_ATTEMPTS',
    'AUTH_CHGPW_IP_MAX_ATTEMPTS',
    'AUTH_CHGPW_ACCOUNT_MAX_ATTEMPTS',
    'AUTH_CHGPW_MAX_ATTEMPTS',
    'AUTH_LOGIN_IP_MAX_ATTEMPTS',
    'AUTH_LOGIN_ACCOUNT_MAX_ATTEMPTS',
    'AUTH_LOGIN_MAX_ATTEMPTS',
    'AUTH_FORGOT_IP_MAX_ATTEMPTS',
    'AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS',
    'AUTH_FORGOT_MAX_ATTEMPTS',
    'AUTH_RESET_IP_MAX_ATTEMPTS',
    'AUTH_RESET_MAX_ATTEMPTS',
  ];

  before(async () => {
    simRedis = await startSimulatedRedisServer();
    existingHash = await bcrypt.hash('CurrentPass1!', 10);
  });

  after(async () => {
    if (simRedis) await simRedis.close();
  });

  beforeEach(() => {
    envSnapshot = {};
    for (const k of ENV_KEYS) {
      envSnapshot[k] = process.env[k];
    }

    resetRateLimits();
    simRedis.reset();
    globalThis.__TEST_SESSION__ = null;

    process.env.REDIS_REST_URL = simRedis.url;
    process.env.REDIS_REST_TOKEN = simRedis.state.token;
    process.env.REDIS_STRICT_MODE = 'true';
    delete process.env.REDIS_ATOMIC_MODE;
    delete process.env.REDIS_TIMEOUT_MS;

    activeUser = new User({
      _id: new mongoose.Types.ObjectId(),
      firstName: 'Hanna',
      lastName: 'Bekele',
      email: 'hanna.bekele@astu.edu.et',
      password: existingHash,
      role: 'employee',
      employeeId: 'EMP001',
      isActive: true,
      approvalStatus: 'approved',
      tokenVersion: 0,
      permissions: ['evaluate_self'],
    });
    activeUser.isNew = false;
    activeUser.unmarkModified('password');
    storeUsers = [activeUser];

    mock.method(mongoose, 'connect', async () => mongoose);
    global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

    mock.method(User, 'findOne', (query = {}) =>
      makeQuery(() => {
        const found = storeUsers.find((u) => !query.email || u.email === query.email);
        if (!found) return null;
        return Object.assign(Object.create(Object.getPrototypeOf(found)), found);
      })
    );
    mock.method(User, 'findById', (id) =>
      makeQuery(() => {
        const found = storeUsers.find((u) => u._id.toString() === String(id));
        if (!found) return null;
        return Object.assign(Object.create(Object.getPrototypeOf(found)), found);
      })
    );
    mock.method(User, 'countDocuments', async () => storeUsers.length);
    mock.method(User, 'exists', async () => null);
    mock.method(User.prototype, 'save', async function () {
      const idx = storeUsers.findIndex((u) => u._id.toString() === this._id.toString());
      if (idx >= 0) storeUsers[idx] = this;
      else storeUsers.push(this);
      return this;
    });
    mock.method(AuditLog.prototype, 'save', async function () {
      return this;
    });
    mock.method(PasswordResetToken, 'updateMany', async () => ({ modifiedCount: 0 }));
    mock.method(PasswordResetToken, 'create', async (doc) => doc);
    mock.method(PasswordResetToken, 'findOneAndUpdate', () => makeQuery(null));
  });

  afterEach(() => {
    mock.restoreAll();
    globalThis.__TEST_SESSION__ = null;
    resetRateLimits();
    for (const k of ENV_KEYS) {
      if (envSnapshot[k] === undefined) delete process.env[k];
      else process.env[k] = envSnapshot[k];
    }
  });

  it('1. Registration rate limiting executes via Redis EVAL before duplicate lookup and preserves anti-enumeration', async () => {
    process.env.TRUST_PROXY = 'true';
    process.env.AUTH_REGISTER_IP_MAX_ATTEMPTS = '50';
    process.env.AUTH_REGISTER_ACCOUNT_MAX_ATTEMPTS = '2';

    const findOneMock = User.findOne;
    const targetExisting = 'Hanna.Bekele@astu.edu.et';
    const targetGhost = '  Ghost.Applicant@ASTU.EDU.ET ';

    // First 2 attempts for existing (409) & non-existing email (422 on weak pw, keeping ghost absent from DB) increment account counter
    for (let i = 0; i < 2; i += 1) {
      const rKnown = await registerPost(
        makeJsonRequest(
          'http://localhost/api/auth/register',
          { firstName: 'A', lastName: 'B', email: targetExisting, password: 'Password1!' },
          { 'x-forwarded-for': `10.10.1.${i + 1}` }
        )
      );
      assert.equal(rKnown.status, 409);

      const rUnknown = await registerPost(
        makeJsonRequest(
          'http://localhost/api/auth/register',
          { firstName: 'A', lastName: 'B', email: targetGhost, password: 'weak' },
          { 'x-forwarded-for': `10.10.2.${i + 1}` }
        )
      );
      assert.equal(rUnknown.status, 422);
    }

    const callsBeforeThrottle = findOneMock.mock.callCount();

    // Attempt 3 across rotating IPs is throttled BEFORE User.findOne runs; existing and unknown return identical 429
    const blockedKnown = await registerPost(
      makeJsonRequest(
        'http://localhost/api/auth/register',
        { firstName: 'A', lastName: 'B', email: 'hanna.bekele@astu.edu.et', password: 'Password1!' },
        { 'x-forwarded-for': '10.10.9.99' }
      )
    );
    const blockedUnknown = await registerPost(
      makeJsonRequest(
        'http://localhost/api/auth/register',
        { firstName: 'A', lastName: 'B', email: 'ghost.applicant@astu.edu.et', password: 'Password1!' },
        { 'x-forwarded-for': '10.10.9.100' }
      )
    );

    assert.equal(blockedKnown.status, 429);
    assert.equal(blockedUnknown.status, 429);
    assert.ok(Number(blockedKnown.headers.get('retry-after')) >= 1);
    assert.deepEqual(await blockedKnown.json(), await blockedUnknown.json());
    assert.equal(
      findOneMock.mock.callCount(),
      callsBeforeThrottle,
      'User.findOne must NOT execute once account rate limit trips'
    );

    // Ensure every Redis call used atomic EVAL (never /pipeline)
    assert.ok(simRedis.requests.length > 0);
    for (const r of simRedis.requests) {
      assert.equal(r.url, '/');
      const parsed = JSON.parse(r.rawBody);
      assert.equal(parsed[0], 'EVAL');
      assert.equal(parsed[1], RATE_LIMIT_LUA_SCRIPT);
    }
  });

  it('2. Password-change requires auth before throttling and blocks brute-force across rotating IPs', async () => {
    // Unauthenticated call returns 401 without touching Redis
    const unauthRes = await changePasswordPost(
      makeJsonRequest('http://localhost/api/auth/change-password', {
        currentPassword: 'CurrentPass1!',
        newPassword: 'NewPassword2!',
      })
    );
    assert.equal(unauthRes.status, 401);
    assert.equal(simRedis.requests.length, 0);

    // Authenticated user rotating IPs trips SHA-256 account throttle at max=2
    process.env.TRUST_PROXY = 'true';
    process.env.AUTH_CHGPW_IP_MAX_ATTEMPTS = '50';
    process.env.AUTH_CHGPW_ACCOUNT_MAX_ATTEMPTS = '2';

    globalThis.__TEST_SESSION__ = {
      user: { id: activeUser._id.toString(), role: 'employee', tokenVersion: 0 },
    };

    const r1 = await changePasswordPost(
      makeJsonRequest(
        'http://localhost/api/auth/change-password',
        { currentPassword: 'WrongPassword1!', newPassword: 'NewPassword2!' },
        { 'x-forwarded-for': '172.16.0.1' }
      )
    );
    const r2 = await changePasswordPost(
      makeJsonRequest(
        'http://localhost/api/auth/change-password',
        { currentPassword: 'WrongPassword2!', newPassword: 'NewPassword2!' },
        { 'x-forwarded-for': '172.16.0.2' }
      )
    );
    assert.equal(r1.status, 400);
    assert.equal(r2.status, 400);

    // Clear in-memory buckets to prove enforcement relies on distributed Redis state
    resetRateLimits();
    const r3 = await changePasswordPost(
      makeJsonRequest(
        'http://localhost/api/auth/change-password',
        { currentPassword: 'CurrentPass1!', newPassword: 'NewPassword2!' },
        { 'x-forwarded-for': '172.16.0.3' }
      )
    );
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  });

  it('3. Atomic concurrent requests at threshold allow exact max=5 and block excess', async () => {
    const burst = await Promise.all(
      Array.from({ length: 20 }, () =>
        checkDistributedRateLimit('burst:shared', { windowMs: 60000, max: 5 })
      )
    );
    const allowedCount = burst.filter((x) => x.allowed).length;
    const blockedCount = burst.filter((x) => !x.allowed).length;
    assert.equal(allowedCount, 5);
    assert.equal(blockedCount, 15);
    assert.equal(simRedis.kv.get('astu_rl:burst:shared').value, 20);
    assert.ok(simRedis.kv.get('astu_rl:burst:shared').expiresAt > Date.now());
  });

  it('4. Account-key normalization uses SHA-256 and never writes raw emails into Redis keys', async () => {
    const rawEmail = '  Abebe.Tesfaye@ASTU.EDU.ET  ';
    const expectedHash = crypto.createHash('sha256').update('abebe.tesfaye@astu.edu.et').digest('hex');

    const k1 = getAccountRateLimitKey('auth:register', rawEmail);
    const k2 = getAccountRateLimitKey('auth:register', 'abebe.tesfaye@astu.edu.et');
    assert.equal(k1, k2);
    assert.equal(k1, `auth:register:acct:${expectedHash}`);

    await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', {
        firstName: 'Abebe',
        lastName: 'Tesfaye',
        email: rawEmail,
        password: 'Password1!',
      })
    );

    const allRedisKeys = Array.from(simRedis.kv.keys());
    assert.ok(allRedisKeys.includes(`astu_rl:auth:register:acct:${expectedHash}`));
    for (const key of allRedisKeys) {
      assert.ok(!key.toLowerCase().includes('abebe.tesfaye'));
      assert.ok(!key.includes('@'));
    }
  });

  it('5. Shared campus NAT IP policy permits multiple distinct employees while throttling abuse', async () => {
    process.env.TRUST_PROXY = 'true';
    process.env.TRUSTED_PROXY_COUNT = '1';
    const natIpHeader = { 'x-forwarded-for': '203.0.113.44' };

    // Default IP caps (>=30) permit 12 distinct employees behind the same campus NAT IP to register
    for (let i = 0; i < 12; i += 1) {
      const res = await registerPost(
        makeJsonRequest(
          'http://localhost/api/auth/register',
          {
            firstName: 'Staff',
            lastName: `Member${i}`,
            email: `staff${i}@astu.edu.et`,
            password: 'Password1!',
          },
          natIpHeader
        )
      );
      assert.equal(res.status, 201);
    }

    // Spoofed left-side x-forwarded-for cannot evade NAT IP key
    const kA = getClientKey(
      new Request('http://localhost/api/auth/register', {
        headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.44' },
      }),
      'auth:register'
    );
    const kB = getClientKey(
      new Request('http://localhost/api/auth/register', {
        headers: { 'x-forwarded-for': '9.9.9.9, 203.0.113.44' },
      }),
      'auth:register'
    );
    assert.equal(kA, 'auth:register:203.0.113.44');
    assert.equal(kA, kB);
  });

  it('6. Strict mode fails closed when Redis is unconfigured or unavailable, whereas non-strict falls back cleanly', async () => {
    // Strict mode + unconfigured Redis fails closed even outside NODE_ENV=production
    const unconfiguredStrict = await checkDistributedRateLimit('strict:unconf', {
      windowMs: 60000,
      max: 5,
      env: { REDIS_STRICT_MODE: 'true' },
    });
    assert.equal(unconfiguredStrict.allowed, false);
    assert.equal(unconfiguredStrict.backend, 'redis_required_unconfigured');

    // Strict mode + HTTP 503 Redis outage fails closed and routes return 429
    simRedis.state.mode = 'http_503';
    const outageStrict = await checkDistributedRateLimit('strict:outage', {
      windowMs: 60000,
      max: 5,
    });
    assert.equal(outageStrict.allowed, false);
    assert.equal(outageStrict.backend, 'redis_unavailable');

    const regStrictOutage = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', {
        firstName: 'Test',
        lastName: 'User',
        email: 'outage@astu.edu.et',
        password: 'Password1!',
      })
    );
    assert.equal(regStrictOutage.status, 429);

    // Non-strict mode falls back safely to in-memory limiter when Redis returns HTTP 503
    const nonStrictOutage = await checkDistributedRateLimit('nonstrict:outage', {
      windowMs: 60000,
      max: 2,
      env: {
        REDIS_REST_URL: simRedis.url,
        REDIS_REST_TOKEN: simRedis.state.token,
        REDIS_STRICT_MODE: 'false',
      },
    });
    assert.equal(nonStrictOutage.allowed, true);
    assert.equal(nonStrictOutage.backend, 'in_memory');
  });

  it('7. HTTP 200 with embedded Redis command errors, timeout, malformed payloads, and no-retry guard behave safely', async () => {
    // (a) HTTP 200 command-level { error } fails closed in lua_eval
    simRedis.state.mode = 'cmd_error';
    const cmdErrLua = await checkDistributedRateLimit('err:lua', { windowMs: 60000, max: 5 });
    assert.equal(cmdErrLua.allowed, false);
    assert.equal(cmdErrLua.backend, 'redis_command_error');
    assert.equal(simRedis.requests.length, 1, 'Must never retry after command error');

    // (b) HTTP 200 subcommand { error } in multi_exec_v7 fails closed (no TTL=-1 silent allow)
    simRedis.reset();
    process.env.REDIS_ATOMIC_MODE = 'multi_exec_v7';
    const probeOk = await probeRedisRateLimitCapability();
    assert.equal(probeOk.ok, true);
    simRedis.state.mode = 'cmd_error';
    const reqsBeforeErr = simRedis.requests.length;
    const cmdErrMulti = await checkDistributedRateLimit('err:multi', { windowMs: 60000, max: 5 });
    assert.equal(cmdErrMulti.allowed, false);
    assert.equal(cmdErrMulti.backend, 'redis_command_error');
    assert.equal(simRedis.requests.length - reqsBeforeErr, 1, 'Must never retry non-idempotent INCR');

    // (c) Malformed HTML HTTP 200 payload fails closed
    simRedis.reset();
    delete process.env.REDIS_ATOMIC_MODE;
    simRedis.state.mode = 'malformed';
    const malformedRes = await checkDistributedRateLimit('err:html', { windowMs: 60000, max: 5 });
    assert.equal(malformedRes.allowed, false);
    assert.equal(malformedRes.backend, 'redis_malformed');

    // (d) Hung TCP response enforces timeout (<= 2000ms cap verified) without retrying INCR
    assert.equal(resolveRedisTimeoutMs({ REDIS_TIMEOUT_MS: '10000' }), 2000);
    assert.equal(resolveRedisTimeoutMs({}), 2000);

    simRedis.reset();
    simRedis.state.mode = 'hang';
    simRedis.state.hangMs = 800;
    const started = Date.now();
    const timeoutRes = await checkDistributedRateLimit('err:timeout', {
      windowMs: 60000,
      max: 5,
      timeoutMs: 120,
    });
    const elapsed = Date.now() - started;
    assert.equal(timeoutRes.allowed, false);
    assert.equal(timeoutRes.backend, 'redis_unavailable');
    assert.ok(elapsed < 500, `Expected fast timeout abort, took ${elapsed}ms`);
    assert.equal(simRedis.requests.length, 1, 'Timeout must NOT trigger INCR retry amplification');
  });

  it('8. Unsupported atomic modes (/pipeline) and unprobed Redis <7 /multi-exec are rejected safely', async () => {
    // Reject bare /pipeline strictly
    const pipelineEnv = {
      REDIS_REST_URL: simRedis.url,
      REDIS_REST_TOKEN: simRedis.state.token,
      REDIS_ATOMIC_MODE: 'pipeline',
      REDIS_STRICT_MODE: 'true',
    };
    assert.equal(getRateLimitBackendStatus(pipelineEnv).atomicSupported, false);
    const pipelineRes = await checkDistributedRateLimit('bad:pipeline', {
      windowMs: 60000,
      max: 5,
      env: pipelineEnv,
    });
    assert.equal(pipelineRes.allowed, false);
    assert.equal(pipelineRes.backend, 'redis_unsupported');
    assert.equal(simRedis.requests.length, 0, 'Must never call HTTP /pipeline');

    // Reject multi_exec_v7 when provider fails Redis 7 PEXPIRE ... NX probe (e.g. Redis 6)
    simRedis.state.mode = 'redis_v6';
    const v6Env = {
      REDIS_REST_URL: simRedis.url,
      REDIS_REST_TOKEN: simRedis.state.token,
      REDIS_ATOMIC_MODE: 'multi_exec_v7',
      REDIS_STRICT_MODE: 'true',
    };
    const v6Res = await checkDistributedRateLimit('bad:v6', {
      windowMs: 60000,
      max: 5,
      env: v6Env,
    });
    assert.equal(v6Res.allowed, false);
    assert.equal(v6Res.backend, 'redis_unsupported');
    assert.equal(simRedis.requests.length, 1, 'Only capability probe ran; INCR was blocked');
  });

  it('9. Login, forgot-password, and reset-password distributed rate limits remain functional via atomic Redis REST', async () => {
    process.env.AUTH_LOGIN_MAX_ATTEMPTS = '1';
    process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS = '1';
    process.env.AUTH_RESET_MAX_ATTEMPTS = '1';

    // Login
    await nextAuthPost(
      makeJsonRequest('http://localhost/api/auth/callback/credentials', {
        email: 'hanna.bekele@astu.edu.et',
        password: 'WrongPassword1!',
      })
    ).catch(() => {});
    const loginBlocked = await nextAuthPost(
      makeJsonRequest('http://localhost/api/auth/callback/credentials', {
        email: 'hanna.bekele@astu.edu.et',
        password: 'WrongPassword2!',
      })
    );
    assert.equal(loginBlocked.status, 429);

    // Forgot password
    const fp1 = await forgotPasswordPost(
      makeJsonRequest('http://localhost/api/auth/forgot-password', { email: 'nonexistent@astu.edu.et' })
    );
    assert.equal(fp1.status, 200);
    const fpBlocked = await forgotPasswordPost(
      makeJsonRequest('http://localhost/api/auth/forgot-password', { email: 'nonexistent@astu.edu.et' })
    );
    assert.equal(fpBlocked.status, 429);

    // Reset password
    const rp1 = await resetPasswordPost(
      makeJsonRequest('http://localhost/api/auth/reset-password', {
        token: 'a'.repeat(64),
        password: 'NewStrongPassword9!',
      })
    );
    assert.equal(rp1.status, 400);
    const rpBlocked = await resetPasswordPost(
      makeJsonRequest('http://localhost/api/auth/reset-password', {
        token: 'a'.repeat(64),
        password: 'NewStrongPassword9!',
      })
    );
    assert.equal(rpBlocked.status, 429);
  });
});
