import crypto from 'node:crypto';
import AuditLog from '../models/AuditLog.js';
import { incrementTelemetryCounter, logServerEvent } from './observability/telemetry.js';

const CRITICAL_SECURITY_ACTIONS = new Set([
  'USER_ROLE_CHANGED',
  'USER_DEACTIVATED',
  'USER_DELETED',
  'LOGIN_LOCKED',
  'LOGIN_RATE_LIMITED',
  'EVALUATION_EVIDENCE_QUARANTINED',
  'EVALUATION_EVIDENCE_SCAN_FAILED',
  'EVALUATION_SCORE_OVERRIDDEN',
  'UNAUTHORIZED_ACCESS',
]);

export function getCorrelationId(request) {
  const headerId = request?.headers?.get?.('x-request-id') || request?.headers?.get?.('x-correlation-id');
  if (headerId && typeof headerId === 'string') {
    return headerId.trim().slice(0, 100);
  }
  return crypto.randomUUID();
}

export function recordSecurityEvent({
  action,
  targetEntity = 'Security',
  targetId = null,
  correlationId = null,
  detail = {},
} = {}) {
  incrementTelemetryCounter('criticalSecurityEvents');
  return logServerEvent({
    level: 'warn',
    event: 'critical_security_event',
    correlationId,
    detail: {
      action,
      targetEntity,
      ...(targetId ? { targetId: String(targetId) } : {}),
      ...detail,
    },
  });
}

export async function recordAudit({
  actor,
  action,
  targetEntity,
  targetId,
  summary,
  changes,
  correlationId,
  session = null,
}) {
  if (!actor?._id || !targetId) return null;

  const entry = new AuditLog({
    actor: actor._id,
    actorRole: actor.role || 'unknown',
    action,
    targetEntity,
    targetId,
    summary: String(summary || action).slice(0, 500),
    changes,
    correlationId,
  });

  try {
    const saved = session ? await entry.save({ session }) : await entry.save();
    if (CRITICAL_SECURITY_ACTIONS.has(action)) {
      recordSecurityEvent({ action, targetEntity, targetId, correlationId });
    }
    return saved;
  } catch (err) {
    incrementTelemetryCounter('auditFailures');
    logServerEvent({
      level: 'error',
      event: 'audit_write_failed',
      correlationId,
      detail: {
        action,
        targetEntity,
        inTransaction: Boolean(session),
        errorName: err?.name || 'Error',
      },
    });
    throw err;
  }
}
