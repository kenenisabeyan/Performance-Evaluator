import crypto from 'node:crypto';

/**
 * Hybrid Rate Limiter:
 * - Preserves synchronous `checkRateLimit` in-memory fallback for single-node dev/tests.
 * - Provides `checkDistributedRateLimit` backed by Redis HTTP REST (`REDIS_REST_URL` +
 *   `REDIS_REST_TOKEN`) for multi-instance production deployments, falling back safely
 *   to local in-memory buckets when Redis is unconfigured (unless REDIS_STRICT_MODE=true).
 * - Extracts client IP strictly according to `TRUST_PROXY` and `TRUSTED_PROXY_COUNT`
 *   so untrusted clients cannot spoof `X-Forwarded-For` headers (SEC-04E-02).
 */

const buckets = new Map();
const MAX_BUCKETS = 10000;

export function getRateLimitBackendStatus(env = process.env) {
  const url = String(env.REDIS_REST_URL || '').trim();
  const token = String(env.REDIS_REST_TOKEN || '').trim();
  const configured = Boolean(url && token);
  return {
    mode: configured ? 'redis_rest' : 'in_memory_fallback',
    configured,
    strictMode: String(env.REDIS_STRICT_MODE || '').toLowerCase() === 'true',
  };
}

export function checkRateLimit(key, { windowMs = 60_000, max = 10 } = {}) {
  const now = Date.now();

  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      if (now >= b.resetAt) buckets.delete(k);
    }
  }

  let entry = buckets.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }

  entry.count += 1;

  const remaining = Math.max(0, max - entry.count);
  const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

  if (entry.count > max) {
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
  { windowMs = 60_000, max = 10, env = process.env, fetchImpl = globalThis.fetch } = {}
) {
  const status = getRateLimitBackendStatus(env);
  if (!status.configured) {
    if (status.strictMode && process.env.NODE_ENV === 'production') {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(windowMs / 1000),
        backend: 'redis_required_unconfigured',
      };
    }
    return checkRateLimit(key, { windowMs, max });
  }

  try {
    const baseUrl = String(env.REDIS_REST_URL).replace(/\/+$/, '');
    const redisKey = `astu_rl:${key}`;
    const res = await fetchImpl(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PEXPIRE', redisKey, String(windowMs), 'NX'],
        ['PTTL', redisKey],
      ]),
    });

    if (!res.ok) {
      throw new Error(`Redis REST HTTP ${res.status}`);
    }

    const results = await res.json();
    const count = Number(results?.[0]?.result ?? 1);
    const pttl = Number(results?.[2]?.result ?? windowMs);
    const retryAfterSeconds = Math.max(1, Math.ceil((pttl > 0 ? pttl : windowMs) / 1000));

    if (count > max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        backend: 'redis_rest',
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, max - count),
      retryAfterSeconds,
      backend: 'redis_rest',
    };
  } catch {
    if (status.strictMode && process.env.NODE_ENV === 'production') {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(windowMs / 1000),
        backend: 'redis_unavailable',
      };
    }
    return checkRateLimit(key, { windowMs, max });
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
}
