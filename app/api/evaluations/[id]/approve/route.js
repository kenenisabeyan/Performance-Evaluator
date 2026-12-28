import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import User from '@/models/User';
import {
  apiError,
  assertTeamScope,
  checkOrgSnapshotManagementScope,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';

// POST approve/reject evaluation with strict separation of duties and audit logging
export async function POST(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid evaluation ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { status, reviewComments } = body || {};
    if (!['approved', 'rejected'].includes(status)) {
      return apiError(422, 'Invalid status; must be "approved" or "rejected"');
    }

    await connectDB();

    const evaluation = await Evaluation.findById(id);
    if (!evaluation || !evaluation.isActive) {
      return apiError(404, 'Evaluation not found');
    }

    if (evaluation.schemaVersion === 2 || evaluation.superseded) {
      return apiError(
        422,
        'Phase 04 v2 evaluations must be reviewed through /api/evaluations/[id]/review or /api/evaluation-assignments/[id]/approve-step'
      );
    }

    if (evaluation.status !== 'submitted') {
      return apiError(
        409,
        `Only submitted legacy evaluations can be approved or rejected (current status: "${evaluation.status}")`
      );
    }

    const actor = auth.user;
    const actorId = toIdString(actor._id);

    // Strict separation of duties: no actor (including admin or team-leader) can approve/reject their own submission or appraisal (AUD-11)
    if (
      toIdString(evaluation.evaluator) === actorId ||
      toIdString(evaluation.evaluatee) === actorId
    ) {
      return apiError(
        403,
        'Separation of duties violation: cannot approve or reject an evaluation you authored or are the subject of'
      );
    }

    if (actor.role !== 'admin') {
      if (evaluation.schemaVersion === 2 && evaluation.orgSnapshot) {
        const snapCheck = await checkOrgSnapshotManagementScope(actor, evaluation.orgSnapshot);
        if (!snapCheck.ok) return snapCheck.response;
      } else if (actor.role === 'team-leader') {
        const evaluatee = await User.findById(evaluation.evaluatee).select('team department');
        if (!evaluatee) {
          return apiError(404, 'Evaluatee not found');
        }
        const scope = assertTeamScope(actor, evaluatee.team);
        if (!scope.ok) return scope.response;
      } else {
        const orgScope = await resolveActorOrgScope(actor);
        if (orgScope.managedTreeDeptIds.length === 0 && orgScope.ledTeamIds.length === 0) {
          return apiError(403, 'Forbidden');
        }
        const evaluatee = await User.findById(evaluation.evaluatee).select('team department supervisor');
        if (!evaluatee) {
          return apiError(404, 'Evaluatee not found');
        }
        const delegatedCheck = await checkOrgSnapshotManagementScope(
          actor,
          {
            department: evaluatee.department,
            team: evaluatee.team,
            supervisor: evaluatee.supervisor,
          },
          { scopeData: orgScope }
        );
        if (!delegatedCheck.ok) return delegatedCheck.response;
      }
    }

    const previousStatus = evaluation.status;
    evaluation.status = status;
    evaluation.reviewedBy = actor._id;
    evaluation.reviewDate = new Date();
    evaluation.reviewComments = sanitizeString(reviewComments || '', 1000);
    if (evaluation.schemaVersion === 2 && status === 'rejected') {
      evaluation.superseded = true;
    }

    await evaluation.save();

    await recordAudit({
      actor,
      action: status === 'approved' ? 'EVALUATION_APPROVED' : 'EVALUATION_REJECTED',
      targetEntity: 'Evaluation',
      targetId: evaluation._id,
      summary: `${status === 'approved' ? 'Approved' : 'Rejected'} ${evaluation.evaluationType} evaluation`,
      changes: {
        orgContext: sanitizeAuditContext(evaluation.orgSnapshot, evaluation.cycle),
        before: { status: previousStatus },
        after: { status, schemaVersion: evaluation.schemaVersion || 1 },
      },
      correlationId: getCorrelationId(request),
    });

    const populatedEvaluation = await Evaluation.findById(evaluation._id)
      .populate('task', 'title description category')
      .populate('evaluator', 'firstName lastName email employeeId')
      .populate('evaluatee', 'firstName lastName email employeeId')
      .populate('reviewedBy', 'firstName lastName email');

    return NextResponse.json(populatedEvaluation);
  } catch (error) {
    return handleApiError(error);
  }
}
