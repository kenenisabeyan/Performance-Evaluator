import crypto from 'node:crypto';
import { incrementTelemetryCounter, logServerEvent } from './observability/telemetry.js';

/**
 * Distributed Hybrid Rate Limiter (`WS04-004`):
 * - Uses atomic Redis HTTP REST execution when configured (`REDIS_REST_URL` +
 *   `REDIS_REST_TOKEN`), defaulting to single-round-trip Lua `EVAL` (`lua_eval`,
 *   compatible with Redis 5.x/6.x/7.x+ & Upstash REST).
 * - Optionally accepts `REDIS_ATOMIC_MODE=multi_exec_v7` ONLY when the configured
 *   provider passes a live atomic `/multi-exec` + `PEXPIRE ... NX` capability probe
 *   (requiring Redis >= 7.0). Bare `/pipeline` is NEVER treated as atomic.
 * - Enforces a strict max 2,000ms Redis HTTP request timeout (`REDIS_TIMEOUT_MS`,
 *   clamped to `<= 2000ms`) with zero automatic retries so non-idempotent `INCR`
 *   calls cannot double-count requests.
 * - Inspects both HTTP status and Redis command-level `{ error }` / `PTTL <= 0`
 *   responses so HTTP 200 subcommand errors never create permanent `TTL=-1` locks.
 * - When `REDIS_STRICT_MODE=true`, fails closed (`allowed: false`, HTTP 429) if Redis
 *   is unconfigured, unavailable, timed out, malformed, or unsupported.
 * - Extracts client IP strictly according to `TRUST_PROXY` and `TRUSTED_PROXY_COUNT`
 *   so untrusted clients cannot spoof `X-Forwarded-For` headers (SEC-04E-02).
 * - Account keys use SHA-256 of trimmed lowercase identifiers (`trim().toLowerCase()`),
 *   never storing raw email addresses in Redis keys.
 */

const buckets = new Map();
const MAX_BUCKETS = 10000;
const DEFAULT_REDIS_TIMEOUT_MS = 2000;
const MAX_REDIS_TIMEOUT_MS = 2000;
const verifiedMultiExecCache = new Set();

export const RATE_LIMIT_LUA_SCRIPT = [
  "local c = redis.call('INCR', KEYS[1])",
  "if c == 1 or redis.call('PTTL', KEYS[1]) < 0 then",
  "  redis.call('PEXPIRE', KEYS[1], ARGV[1])",
  'end',
  "return {c, redis.call('PTTL', KEYS[1])}",
].join('\n');

export function resolveRedisTimeoutMs(env = process.env, overrideMs = undefined) {
  const candidate = overrideMs !== undefined && overrideMs !== null ? overrideMs : env.REDIS_TIMEOUT_MS;
  if (candidate === undefined || candidate === null || String(candidate).trim() === '') {
    return DEFAULT_REDIS_TIMEOUT_MS;
  }
  const parsed = Number.parseInt(String(candidate).trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_REDIS_TIMEOUT_MS;
  }
  return Math.min(MAX_REDIS_TIMEOUT_MS, parsed);
}

export function resolveRedisAtomicMode(env = process.env) {
  const raw = String(env.REDIS_ATOMIC_MODE || '').trim().toLowerCase();
  if (!raw || raw === 'lua_eval') {
    return { mode: 'lua_eval', supported: true };
  }
  if (raw === 'multi_exec_v7') {
    return { mode: 'multi_exec_v7', supported: true };
  }
  return { mode: raw, supported: false };
}

export function resolveRateLimitMax(rawValue, fallback) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(String(rawValue).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

export function getRateLimitBackendStatus(env = process.env) {
  const url = String(env.REDIS_REST_URL || '').trim();
  const token = String(env.REDIS_REST_TOKEN || '').trim();
  const configured = Boolean(url && token);
  const atomic = resolveRedisAtomicMode(env);
  return {
    mode: configured ? 'redis_rest' : 'in_memory_fallback',
    configured,
    strictMode: String(env.REDIS_STRICT_MODE || '').trim().toLowerCase() === 'true',
    atomicMode: atomic.mode,
    atomicSupported: atomic.supported,
    timeoutMs: resolveRedisTimeoutMs(env),
  };
}

function getCacheKey(baseUrl, token, atomicMode) {
  const tokenDigest = crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 16);
  return `${atomicMode}|${baseUrl}|${tokenDigest}`;
}

function validateRedisRestUrl(rawUrl) {
  const baseUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Redis REST URL must use HTTP or HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Redis REST URL must not contain embedded credentials');
  }
  return baseUrl;
}

async function fetchRedisRestOnce(url, token, bodyPayload, timeoutMs, fetchImpl) {
  const controller = new AbortController();
  let timerId = null;
  let timedOut = false;

  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      timedOut = true;
      const err = new Error(`Redis REST request timed out after ${timeoutMs}ms`);
      err.code = 'REDIS_TIMEOUT';
      controller.abort(err);
      reject(err);
    }, timeoutMs);
    if (typeof timerId?.unref === 'function') {
      timerId.unref();
    }
  });

  try {
    const fetchPromise = fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });

    const response = await Promise.race([fetchPromise, timeoutPromise]);
    if (!response || !response.ok) {
      const err = new Error(`Redis REST HTTP ${response?.status ?? 'error'}`);
      err.code = 'REDIS_HTTP_ERROR';
      throw err;
    }

    let parsed;
    try {
      parsed = await response.json();
    } catch {
      const err = new Error('Malformed JSON response from Redis REST');
      err.code = 'REDIS_MALFORMED';
      throw err;
    }
    return parsed;
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(`Redis REST request timed out after ${timeoutMs}ms`);
      timeoutErr.code = 'REDIS_TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

function makeCapabilityError(message, code = 'REDIS_UNSUPPORTED') {
  const err = new Error(message);
  err.code = code;
  return err;
}

export async function probeRedisRateLimitCapability({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs: timeoutOverride = undefined,
} = {}) {
  const status = getRateLimitBackendStatus(env);
  if (!status.configured) {
    return { ok: false, mode: status.atomicMode, reason: 'redis_not_configured' };
  }
  if (!status.atomicSupported) {
    return { ok: false, mode: status.atomicMode, reason: 'unsupported_atomic_mode' };
  }

  let baseUrl;
  try {
    baseUrl = validateRedisRestUrl(env.REDIS_REST_URL);
  } catch {
    return { ok: false, mode: status.atomicMode, reason: 'invalid_redis_url' };
  }

  const token = String(env.REDIS_REST_TOKEN).trim();
  const timeoutMs = resolveRedisTimeoutMs(env, timeoutOverride);

  try {
    if (status.atomicMode === 'lua_eval') {
      const parsed = await fetchRedisRestOnce(
        baseUrl,
        token,
        ['EVAL', "return redis.call('PING')", 0],
        timeoutMs,
        fetchImpl
      );
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.error) {
        return { ok: false, mode: 'lua_eval', reason: 'lua_eval_command_error' };
      }
      if (parsed.result !== 'PONG') {
        return { ok: false, mode: 'lua_eval', reason: 'lua_eval_unexpected_result' };
      }
      return { ok: true, mode: 'lua_eval' };
    }

    // Verify genuine atomic MULTI/EXEC + Redis >= 7.0 `PEXPIRE ... NX` semantics
    const probeKey = `astu_rl:probe:${crypto.randomUUID()}`;
    const parsed = await fetchRedisRestOnce(
      `${baseUrl}/multi-exec`,
      token,
      [
        ['SET', probeKey, '1', 'PX', '5000'],
        ['PEXPIRE', probeKey, '5000', 'NX'],
        ['PTTL', probeKey],
        ['DEL', probeKey],
      ],
      timeoutMs,
      fetchImpl
    );

    if (!Array.isArray(parsed) || parsed.length !== 4) {
      return { ok: false, mode: 'multi_exec_v7', reason: 'multi_exec_malformed_response' };
    }
    if (parsed.some((entry) => !entry || typeof entry !== 'object' || entry.error)) {
      return { ok: false, mode: 'multi_exec_v7', reason: 'multi_exec_command_error' };
    }
    const setOk = parsed[0]?.result === 'OK';
    const nxSkipped = Number(parsed[1]?.result) === 0;
    const probeTtl = Number(parsed[2]?.result);
    const deleted = Number(parsed[3]?.result) === 1;
    if (!setOk || !nxSkipped || !Number.isFinite(probeTtl) || probeTtl <= 0 || !deleted) {
      return { ok: false, mode: 'multi_exec_v7', reason: 'multi_exec_nx_semantics_unsupported' };
    }

    verifiedMultiExecCache.add(getCacheKey(baseUrl, token, 'multi_exec_v7'));
    return { ok: true, mode: 'multi_exec_v7' };
  } catch (err) {
    return {
      ok: false,
      mode: status.atomicMode,
      reason: err?.code || 'probe_failed',
    };
  }
}

export function checkRateLimit(key, { windowMs = 60_000, max = 10 } = {}) {
  const now = Date.now();
  const safeWindowMs = Math.max(1000, Math.floor(Number(windowMs) || 60_000));
  const safeMax = Math.max(1, Math.floor(Number(max) || 10));

  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      if (now >= b.resetAt) buckets.delete(k);
    }
  }

  let entry = buckets.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + safeWindowMs };
    buckets.set(key, entry);
  }

  entry.count += 1;

  const remaining = Math.max(0, safeMax - entry.count);
  const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

  if (entry.count > safeMax) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, resetSeconds),
      backend: 'in_memory',
    };
  }

  return {
    allowed: true,
    remaining,
    retryAfterSeconds: Math.max(1, resetSeconds),
    backend: 'in_memory',
  };
}

export async function checkDistributedRateLimit(
  key,
  {
    windowMs = 60_000,
    max = 10,
    env = process.env,
    fetchImpl = globalThis.fetch,
    timeoutMs: timeoutOverride = undefined,
  } = {}
) {
  const safeWindowMs = Math.max(1000, Math.floor(Number(windowMs) || 60_000));
  const safeMax = Math.max(1, Math.floor(Number(max) || 10));
  const defaultRetrySeconds = Math.max(1, Math.ceil(safeWindowMs / 1000));
  const status = getRateLimitBackendStatus(env);

  if (!status.configured) {
    if (status.strictMode) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: defaultRetrySeconds,
        backend: 'redis_required_unconfigured',
      };
    }
    return checkRateLimit(key, { windowMs: safeWindowMs, max: safeMax });
  }

  if (!status.atomicSupported) {
    if (status.strictMode) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: defaultRetrySeconds,
        backend: 'redis_unsupported',
      };
    }
    return checkRateLimit(key, { windowMs: safeWindowMs, max: safeMax });
  }

  const timeoutMs = resolveRedisTimeoutMs(env, timeoutOverride);
  const token = String(env.REDIS_REST_TOKEN).trim();

  try {
    const baseUrl = validateRedisRestUrl(env.REDIS_REST_URL);
    const redisKey = `astu_rl:${key}`;

    let count;
    let pttl;

    if (status.atomicMode === 'lua_eval') {
      const parsed = await fetchRedisRestOnce(
        baseUrl,
        token,
        ['EVAL', RATE_LIMIT_LUA_SCRIPT, 1, redisKey, String(safeWindowMs)],
        timeoutMs,
        fetchImpl
      );

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw makeCapabilityError('Malformed Redis EVAL JSON payload', 'REDIS_MALFORMED');
      }
      if (parsed.error) {
        throw makeCapabilityError(`Redis EVAL command error: ${parsed.error}`, 'REDIS_COMMAND_ERROR');
      }
      if (!Array.isArray(parsed.result) || parsed.result.length < 2) {
        throw makeCapabilityError('Malformed Redis EVAL result tuple', 'REDIS_MALFORMED');
      }

      count = Number(parsed.result[0]);
      pttl = Number(parsed.result[1]);
    } else {
      const cacheKey = getCacheKey(baseUrl, token, 'multi_exec_v7');
      if (!verifiedMultiExecCache.has(cacheKey)) {
        const probe = await probeRedisRateLimitCapability({ env, fetchImpl, timeoutMs });
        if (!probe.ok) {
          throw makeCapabilityError(
            `Redis multi_exec_v7 capability probe failed: ${probe.reason}`,
            'REDIS_UNSUPPORTED'
          );
        }
      }

      const parsed = await fetchRedisRestOnce(
        `${baseUrl}/multi-exec`,
        token,
        [
          ['INCR', redisKey],
          ['PEXPIRE', redisKey, String(safeWindowMs), 'NX'],
          ['PTTL', redisKey],
        ],
        timeoutMs,
        fetchImpl
      );

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.error) {
        verifiedMultiExecCache.delete(cacheKey);
        throw makeCapabilityError(`Redis multi-exec error: ${parsed.error}`, 'REDIS_COMMAND_ERROR');
      }
      if (!Array.isArray(parsed) || parsed.length < 3) {
        verifiedMultiExecCache.delete(cacheKey);
        throw makeCapabilityError('Malformed Redis multi-exec response', 'REDIS_MALFORMED');
      }
      if (parsed.some((entry) => !entry || typeof entry !== 'object' || entry.error)) {
        verifiedMultiExecCache.delete(cacheKey);
        throw makeCapabilityError('Redis multi-exec subcommand failed', 'REDIS_COMMAND_ERROR');
      }

      count = Number(parsed[0]?.result);
      pttl = Number(parsed[2]?.result);
    }

    if (!Number.isInteger(count) || count < 1 || !Number.isFinite(pttl) || pttl <= 0) {
      throw makeCapabilityError('Invalid Redis rate-limit counter or non-expiring TTL', 'REDIS_MALFORMED');
    }

    const retryAfterSeconds = Math.max(1, Math.ceil(pttl / 1000));

    if (count > safeMax) {
      incrementTelemetryCounter('rateLimitBlocks');
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        backend: 'redis_rest',
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, safeMax - count),
      retryAfterSeconds,
      backend: 'redis_rest',
    };
  } catch (err) {
    if (status.strictMode) {
      incrementTelemetryCounter('rateLimitOutages');
      incrementTelemetryCounter('criticalSecurityEvents');
      const backend =
        err?.code === 'REDIS_UNSUPPORTED'
          ? 'redis_unsupported'
          : err?.code === 'REDIS_COMMAND_ERROR'
            ? 'redis_command_error'
            : err?.code === 'REDIS_MALFORMED'
              ? 'redis_malformed'
              : 'redis_unavailable';
      logServerEvent({
        level: 'warn',
        event: 'rate_limit_fail_closed',
        detail: { backend, errorCode: err?.code || null },
      });
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: defaultRetrySeconds,
        backend,
      };
    }
    return checkRateLimit(key, { windowMs: safeWindowMs, max: safeMax });
  }
}

function normalizeIpToken(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^::ffff:/i, '');
  if (!cleaned || cleaned.length > 64) return null;
  if (!/^[a-fA-F0-9:.]+$/.test(cleaned)) return null;
  return cleaned.toLowerCase();
}

/**
 * Extracts a trusted client IP address for security throttling & audit logging.
 * By default (`TRUST_PROXY !== 'true'`), spoofable `x-forwarded-for` and `x-real-ip`
 * headers are ignored. When `TRUST_PROXY === 'true'`, the right-most untrusted
 * hop is selected using `TRUSTED_PROXY_COUNT` (default 1) so left-side client-injected
 * entries cannot bypass rate limits.
 */
export function extractTrustedClientIp(request, env = process.env) {
  const trustProxy = String(env.TRUST_PROXY || '').toLowerCase() === 'true';
  if (trustProxy && request?.headers?.get) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      const hops = forwarded
        .split(',')
        .map((part) => normalizeIpToken(part))
        .filter(Boolean);
      if (hops.length > 0) {
        const parsedCount = Number.parseInt(String(env.TRUSTED_PROXY_COUNT || '1'), 10);
        const trustedProxyCount = Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 1;
        const targetIndex = Math.max(0, hops.length - trustedProxyCount);
        return hops[targetIndex];
      }
    }

    const realIp = normalizeIpToken(request.headers.get('x-real-ip'));
    if (realIp) return realIp;
  }

  const directIp = normalizeIpToken(request?.ip || request?.socket?.remoteAddress);
  return directIp || 'local';
}

export function getClientKey(request, prefix = 'rl', env = process.env) {
  const ip = extractTrustedClientIp(request, env);
  return `${prefix}:${ip}`;
}

export function getAccountRateLimitKey(prefix = 'rl', identifier = '') {
  const normalized = String(identifier || '').trim().toLowerCase();
  const digest = crypto.createHash('sha256').update(normalized).digest('hex');
  return `${prefix}:acct:${digest}`;
}

export function resetRateLimits() {
  buckets.clear();
  verifiedMultiExecCache.clear();
}
