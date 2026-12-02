import crypto from 'node:crypto';
import AuditLog from '@/models/AuditLog';

export function getCorrelationId(request) {
  const headerId = request?.headers?.get?.('x-request-id') || request?.headers?.get?.('x-correlation-id');
  if (headerId && typeof headerId === 'string') {
    return headerId.trim().slice(0, 100);
  }
  return crypto.randomUUID();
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

  if (session) {
    return entry.save({ session });
  }
  return entry.save();
}
