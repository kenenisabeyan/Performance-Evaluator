const buckets = new Map();

/**
 * Lightweight sliding-window in-memory rate limiter for auth endpoints.
 */
export function checkRateLimit(key, { windowMs = 60_000, max = 10 } = {}) {
  const now = Date.now();
  const windowStart = now - windowMs;
  const entries = (buckets.get(key) || []).filter((ts) => ts > windowStart);

  if (entries.length >= max) {
    buckets.set(key, entries);
    const retryAfterSeconds = Math.max(1, Math.ceil((entries[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  entries.push(now);
  buckets.set(key, entries);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function getClientKey(request, prefix) {
  const forwarded = request?.headers?.get?.('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local';
  return `${prefix}:${ip}`;
}

export function resetRateLimits() {
  buckets.clear();
}
