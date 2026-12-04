import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

const ALLOWED_TRANSITIONS = {
  lock_review: { from: ['active'], to: 'review_locked' },
  reopen: { from: ['review_locked', 'closed'], to: 'active' },
  close: { from: ['active', 'review_locked'], to: 'closed' },
  archive: { from: ['closed'], to: 'archived' },
};

export async function POST(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid cycle ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { action, reason, lockVersion } = body || {};
    if (!ALLOWED_TRANSITIONS[action]) {
      return apiError(422, 'Invalid cycle transition action');
    }
    if (!Number.isInteger(lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }

    const cleanReason = sanitizeString(reason || '', 500);
    if (!cleanReason) {
      return apiError(400, 'A transition reason is required for auditability');
    }

    await connectDB();

    const cycle = await EvaluationCycle.findById(id);
    if (!cycle || !cycle.isActive) {
      return apiError(404, 'EvaluationCycle not found');
    }

    if (cycle.lockVersion !== lockVersion) {
      return apiError(409, 'Cycle lockVersion conflict; refresh and retry');
    }

    const rule = ALLOWED_TRANSITIONS[action];
    if (!rule.from.includes(cycle.status)) {
      return apiError(
        409,
        `Cannot perform "${action}" while cycle status is "${cycle.status}"`
      );
    }

    if (action === 'close') {
      const pendingAppeals = await EvaluationAssignment.countDocuments({
        cycle: cycle._id,
        isActive: true,
        overallStatus: 'appealed',
      });
      if (pendingAppeals > 0) {
        return apiError(
          409,
          `Cannot close cycle with ${pendingAppeals} unresolved appeal(s)`
        );
      }
    }

    const previousStatus = cycle.status;
    const nextLockVersion = cycle.lockVersion + 1;

    await withTransaction(async (session) => {
      cycle.status = rule.to;
      if (rule.to === 'closed') {
        cycle.closedBy = auth.user._id;
        cycle.closedAt = new Date();
      }
      cycle.lockVersion = nextLockVersion;
      await cycle.save(session ? { session } : undefined);

      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_CYCLE_STATE_CHANGED',
        targetEntity: 'EvaluationCycle',
        targetId: cycle._id,
        summary: `Transitioned cycle ${cycle.code}: ${previousStatus} -> ${rule.to}`,
        changes: {
          before: { status: previousStatus },
          after: { status: rule.to, reason: cleanReason, lockVersion: cycle.lockVersion },
        },
        correlationId: getCorrelationId(request),
        session,
      });
    });

    return NextResponse.json(cycle);
  } catch (error) {
    return handleApiError(error);
  }
}
