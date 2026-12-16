/**
 * Hybrid Rate Limiter:
 * - Preserves synchronous `checkRateLimit` in-memory fallback for single-node dev/tests.
 * - Provides `checkDistributedRateLimit` backed by Redis HTTP REST (`REDIS_REST_URL` +
 *   `REDIS_REST_TOKEN`) for multi-instance production deployments, falling back safely
 *   to local in-memory buckets when Redis is unconfigured (unless REDIS_STRICT_MODE=true).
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

export function getClientKey(request, prefix = 'rl') {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : request.headers.get('x-real-ip') || 'local';
  return `${prefix}:${ip}`;
}

export function resetRateLimits() {
  buckets.clear();
}
