import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import User from '@/models/User';
import {
  apiError,
  assertEvaluationAssignmentScope,
  handleApiError,
  requireAuth,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
import { sanitizeAuditContext, redactAssignmentForActor } from '@/lib/evaluation/privacy';
import {
  dispatchNotifications,
  flushQueuedNotificationEmails,
} from '@/lib/notifications/dispatcher';

function computeOverallStatusFromRaters(templateSnapshot, raters = [], currentStatus = 'pending') {
  const components = (templateSnapshot?.components || []).filter(
    (c) => c.enabled !== false && c.evaluationType !== 'external_import'
  );
  let submittedCount = 0;
  let allComplete = true;

  for (const comp of components) {
    const compRaters = raters.filter((r) => r.componentKey === comp.componentKey);
    const pendingOrInProgress = compRaters.some((r) => ['pending', 'in_progress'].includes(r.status));
    const compSubmitted = compRaters.filter((r) => r.status === 'submitted').length;
    submittedCount += compSubmitted;
    if (comp.required !== false && pendingOrInProgress) {
      allComplete = false;
    }
    const minReq = comp.minRaters ?? (comp.required !== false ? 1 : 0);
    const nonExemptCount = compRaters.filter((r) => r.status !== 'exempt').length;
    if (comp.required !== false && nonExemptCount > 0 && compSubmitted < minReq) {
      allComplete = false;
    }
  }

  if (submittedCount > 0 && allComplete) return 'ready_for_review';
  if (submittedCount > 0) return 'in_progress';
  return currentStatus === 'revision_requested' ? 'revision_requested' : 'pending';
}

export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid assignment ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { lockVersion, componentKey, evaluatorIds } = body || {};
    if (!Number.isInteger(lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }
    if (!componentKey || !Array.isArray(evaluatorIds)) {
      return apiError(400, 'componentKey and evaluatorIds array are required');
    }

    await connectDB();

    const assignment = await EvaluationAssignment.findById(id);
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const scopeCheck = await assertEvaluationAssignmentScope(auth.user, assignment, 'manage_peers');
    if (!scopeCheck.ok) return scopeCheck.response;

    const actorId = toIdString(auth.user._id);
    const evaluateeId = toIdString(assignment.evaluatee);
    if (actorId === evaluateeId) {
      return apiError(403, 'Separation of duties prohibits managing raters on your own evaluation dossier');
    }

    if (assignment.lockVersion !== lockVersion) {
      return apiError(409, 'Assignment lockVersion conflict; refresh and retry');
    }

    if (['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'].includes(assignment.overallStatus)) {
      return apiError(409, `Assignment in status "${assignment.overallStatus}" cannot modify raters`);
    }

    const cycle = await EvaluationCycle.findById(assignment.cycle).lean();
    if (!cycle || !cycle.isActive || !['draft', 'scheduled', 'active'].includes(cycle.status)) {
      return apiError(409, 'Cannot modify raters while cycle is locked, closed, or archived');
    }

    const compDef = (assignment.templateSnapshot?.components || []).find(
      (c) => c.componentKey === componentKey
    );
    if (!compDef || compDef.enabled === false || compDef.evaluationType === 'external_import') {
      return apiError(404, `Enabled component "${componentKey}" not found in templateSnapshot`);
    }
    if (!['peer', 'committee'].includes(compDef.evaluationType)) {
      return apiError(
        422,
        'Only peer and committee component raters are managed via this endpoint (use override for supervisor)'
      );
    }

    const dedupedIds = [];
    const seen = new Set();
    for (const rawId of evaluatorIds) {
      const idStr = String(rawId || '');
      if (!isValidObjectId(idStr)) {
        return apiError(400, `Invalid evaluator ID: ${idStr}`);
      }
      if (idStr === evaluateeId) {
        return apiError(422, 'Separation of duties: evaluatee cannot be assigned as their own peer/committee rater');
      }
      if (!seen.has(idStr)) {
        seen.add(idStr);
        dedupedIds.push(idStr);
      }
    }

    if (compDef.maxRaters !== null && compDef.maxRaters !== undefined && dedupedIds.length > compDef.maxRaters) {
      return apiError(422, `Component "${componentKey}" allows at most ${compDef.maxRaters} raters`);
    }

    if (dedupedIds.length > 0) {
      const validUsers = await User.find({
        _id: { $in: dedupedIds },
        isActive: true,
        approvalStatus: 'approved',
      })
        .select('_id')
        .lean();
      if (validUsers.length !== dedupedIds.length) {
        return apiError(422, 'All assigned raters must be active and approved users');
      }
    }

    const currentCompRaters = (assignment.raters || []).filter((r) => r.componentKey === componentKey);
    const activeNonRemovable = currentCompRaters.filter(
      (r) => ['in_progress', 'submitted'].includes(r.status) && !seen.has(toIdString(r.evaluator))
    );
    if (activeNonRemovable.length > 0) {
      return apiError(409, 'Cannot remove raters who already started or submitted evaluations');
    }

    const existingByEvaluator = new Map(
      currentCompRaters.map((r) => [toIdString(r.evaluator), typeof r.toObject === 'function' ? r.toObject() : { ...r }])
    );

    const dueAt =
      compDef.evaluationType === 'peer'
        ? cycle.peerEvalWindow?.closeAt || cycle.periodEnd
        : cycle.supervisorEvalWindow?.closeAt || cycle.periodEnd;

    const updatedCompRaters = [];
    const addedEvaluatorIds = [];

    for (const evId of dedupedIds) {
      const existing = existingByEvaluator.get(evId);
      if (existing) {
        updatedCompRaters.push(existing);
      } else {
        addedEvaluatorIds.push(evId);
        updatedCompRaters.push({
          componentKey,
          evaluator: evId,
          evaluationType: compDef.evaluationType,
          status: 'pending',
          evaluationId: null,
          dueAt,
        });
      }
    }

    const otherRaters = (assignment.raters || [])
      .filter((r) => r.componentKey !== componentKey)
      .map((r) => (typeof r.toObject === 'function' ? r.toObject() : { ...r }));
    const nextRaters = [...otherRaters, ...updatedCompRaters];
    const nextOverallStatus = computeOverallStatusFromRaters(
      assignment.templateSnapshot,
      nextRaters,
      assignment.overallStatus
    );

    let queuedNotifications = [];
    const saved = await withTransaction(async (session) => {
      queuedNotifications = [];
      const updated = await EvaluationAssignment.findOneAndUpdate(
        {
          _id: assignment._id,
          isActive: true,
          lockVersion,
        },
        {
          $set: {
            raters: nextRaters,
            overallStatus: nextOverallStatus,
          },
          $inc: { lockVersion: 1, __v: 1 },
        },
        { new: true, runValidators: true, ...(session ? { session } : {}) }
      )
        .populate('cycle', 'code name visibilityPolicy')
        .populate('evaluatee', 'firstName lastName email employeeId position');

      if (!updated) {
        return null;
      }

      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_PEER_ASSIGNED',
        targetEntity: 'EvaluationAssignment',
        targetId: updated._id,
        summary: `Updated ${compDef.evaluationType} raters for component ${componentKey}`,
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          after: { componentKey, evaluatorCount: updatedCompRaters.length },
        },
        correlationId: getCorrelationId(request),
        session,
      });

      if (addedEvaluatorIds.length > 0) {
        queuedNotifications = await dispatchNotifications(
          addedEvaluatorIds.map((recipient) => ({
            recipient,
            type: 'assignment_enrolled',
            title: `Assigned as ${compDef.evaluationType === 'peer' ? 'Peer' : 'Committee'} Evaluator`,
            message: `You were assigned to complete "${compDef.label}" for cycle ${cycle.code || ''}.`,
            link: `/evaluations/assignments/${updated._id}`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: updated._id,
          })),
          { session }
        );
      }

      return updated;
    });

    if (!saved) {
      return apiError(409, 'Assignment lockVersion conflict; refresh and retry');
    }

    await flushQueuedNotificationEmails(queuedNotifications);
    return NextResponse.json(
      redactAssignmentForActor(saved, auth.user, saved.cycle?.visibilityPolicy || {})
    );
  } catch (error) {
    return handleApiError(error);
  }
}
