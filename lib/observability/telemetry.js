/**
 * Structured Server Observability & Secret-Safe Telemetry Registry (Order 03).
 *
 * Tracks operational counters and structured events without ever persisting or logging
 * secrets, bearer tokens, URIs, or employee PII.
 */

const SENSITIVE_KEY_RX =
  /password|passphrase|pass$|smtppass|secret|token|cookie|authorization|uri|email|phone|ssn|private_?key|access_?key|credential/i;

const counters = {
  dbDisconnects: 0,
  dbReconnects: 0,
  rateLimitBlocks: 0,
  rateLimitOutages: 0,
  avScanFailures: 0,
  storageFailures: 0,
  emailSent: 0,
  emailFailures: 0,
  auditFailures: 0,
  workflowFailures: 0,
  criticalSecurityEvents: 0,
};

let lastMediaSweep = null;
const recentEvents = [];
const MAX_RECENT_EVENTS = 50;

export function sanitizeTelemetryDetail(input, depth = 0) {
  if (input === null || input === undefined) return input;
  if (depth > 3) return '[Truncated]';
  if (typeof input === 'string') return input.slice(0, 240);
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    return input.slice(0, 10).map((item) => sanitizeTelemetryDetail(item, depth + 1));
  }
  if (typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input).slice(0, 20)) {
      if (SENSITIVE_KEY_RX.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeTelemetryDetail(v, depth + 1);
      }
    }
    return out;
  }
  return String(input).slice(0, 120);
}

export function incrementTelemetryCounter(name, delta = 1) {
  if (Object.prototype.hasOwnProperty.call(counters, name)) {
    counters[name] += Number.isFinite(delta) ? delta : 1;
  }
}

export function recordMediaSweepTelemetry(summary, ranAt = new Date()) {
  lastMediaSweep = {
    ranAt: ranAt instanceof Date ? ranAt.toISOString() : new Date(ranAt).toISOString(),
    summary: sanitizeTelemetryDetail(summary),
  };
}

export function logServerEvent({
  level = 'info',
  event,
  correlationId = null,
  detail = {},
} = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'astu-epms',
    event: String(event || 'server_event').slice(0, 80),
    ...(correlationId ? { correlationId: String(correlationId).slice(0, 100) } : {}),
    detail: sanitizeTelemetryDetail(detail),
  };

  recentEvents.push(entry);
  if (recentEvents.length > MAX_RECENT_EVENTS) {
    recentEvents.shift();
  }

  if (process.env.NODE_ENV !== 'test') {
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
  }
  return entry;
}

export function getObservabilitySnapshot() {
  return {
    uptimeSeconds: Math.floor(process.uptime()),
    counters: { ...counters },
    lastMediaSweep: lastMediaSweep ? { ...lastMediaSweep } : null,
  };
}

export function getRecentTelemetryEventsForTest() {
  return [...recentEvents];
}

export function resetTelemetryForTest() {
  for (const key of Object.keys(counters)) {
    counters[key] = 0;
  }
  lastMediaSweep = null;
  recentEvents.length = 0;
}
