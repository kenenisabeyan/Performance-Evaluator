import { withTransaction } from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationEvidence from '@/models/EvaluationEvidence';
import EvaluationAppeal from '@/models/EvaluationAppeal';
import User from '@/models/User';
import {
  apiError,
  assertEvaluationAssignmentScope,
  checkOrgSnapshotManagementScope,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import {
  scoreComponentSubmission,
  computeCompositeScore,
  resolvePerformanceBand,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';
import { dispatchNotifications } from '@/lib/notifications/dispatcher';

function cleanStrings(arr) {
  return Array.isArray(arr)
    ? arr.map((s) => sanitizeString(String(s), 500)).filter(Boolean)
    : [];
}

function getWindowForEvaluationType(cycle, evaluationType) {
  if (evaluationType === 'self') return cycle.selfEvalWindow;
  if (evaluationType === 'peer') return cycle.peerEvalWindow;
  if (evaluationType === 'supervisor' || evaluationType === 'committee') {
    return cycle.supervisorEvalWindow;
  }
  return null;
}

function hasAnyComponentEvaluatorConflict(assignment, actorId) {
  return (assignment.raters || []).some(
    (r) => toIdString(r.evaluator) === actorId && r.status !== 'exempt'
  );
}

function allRequiredComponentsCompleted(assignment) {
  const components = (assignment.templateSnapshot?.components || []).filter(
    (c) => c.enabled !== false && c.evaluationType !== 'external_import'
  );
  const raters = assignment.raters || [];
  let submittedCount = 0;

  for (const comp of components) {
    const compRaters = raters.filter((r) => r.componentKey === comp.componentKey);
    const pendingOrInProgress = compRaters.some((r) =>
      ['pending', 'in_progress'].includes(r.status)
    );
    const compSubmitted = compRaters.filter((r) => r.status === 'submitted').length;
    submittedCount += compSubmitted;

    if (comp.required !== false && pendingOrInProgress) {
      return false;
    }
    const minReq = comp.minRaters ?? (comp.required !== false ? 1 : 0);
    const nonExemptCount = compRaters.filter((r) => r.status !== 'exempt').length;
    if (comp.required !== false && nonExemptCount > 0 && compSubmitted < minReq) {
      return false;
    }
  }

  return submittedCount > 0;
}

async function validateOwnedEvidenceIds({
  criteriaResponses,
  assignmentId,
  actorId,
  isEvaluatee,
}) {
  const allEvidenceIds = [];
  for (const r of criteriaResponses || []) {
    if (Array.isArray(r?.evidenceIds)) {
      for (const eid of r.evidenceIds) {
        if (!isValidObjectId(String(eid))) {
          return { ok: false, response: apiError(400, 'Invalid evidenceId format') };
        }
        allEvidenceIds.push(String(eid));
      }
    }
  }

  if (allEvidenceIds.length === 0) {
    return { ok: true };
  }

  const docs = await EvaluationEvidence.find({
    _id: { $in: allEvidenceIds },
    isActive: true,
  })
    .select('evaluationAssignment uploadedBy scanStatus')
    .lean();

  if (docs.length !== new Set(allEvidenceIds).size) {
    return { ok: false, response: apiError(422, 'One or more referenced evidence records do not exist or are inactive') };
  }

  for (const ev of docs) {
    if (toIdString(ev.evaluationAssignment) !== toIdString(assignmentId)) {
      return { ok: false, response: apiError(403, 'Evidence record belongs to a different assignment') };
    }
    if (ev.scanStatus === 'quarantined') {
      return { ok: false, response: apiError(422, 'Quarantined evidence attachments cannot be submitted') };
    }
    if (toIdString(ev.uploadedBy) !== actorId && !isEvaluatee) {
      return { ok: false, response: apiError(403, 'You may only attach evidence uploaded by yourself') };
    }
  }

  return { ok: true };
}

/**
 * Shared component submission handler supporting both /api/evaluations/submit
 * and /api/evaluations/[id]/submit cleanly without logic duplication.
 */
export async function executeComponentSubmit({ actor, request, body, evaluationIdFromParam = null }) {
  const payload = body || {};
  let evaluationDoc = null;
  let assignmentId = payload.assignmentId;
  let componentKey = payload.componentKey;

  if (evaluationIdFromParam) {
    if (!isValidObjectId(evaluationIdFromParam)) {
      return { ok: false, response: apiError(400, 'Invalid evaluation ID') };
    }
    evaluationDoc = await Evaluation.findById(evaluationIdFromParam);
    if (!evaluationDoc || !evaluationDoc.isActive || evaluationDoc.schemaVersion !== 2) {
      return { ok: false, response: apiError(404, 'Version 2 Evaluation not found') };
    }
    assignmentId = evaluationDoc.evaluationAssignment;
    componentKey = evaluationDoc.componentKey;
  }

  if (!isValidObjectId(String(assignmentId || '')) || !componentKey) {
    return { ok: false, response: apiError(400, 'Valid assignmentId and componentKey are required') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }

  const cycle = await EvaluationCycle.findById(assignment.cycle).lean();
  if (!cycle || !cycle.isActive || cycle.status !== 'active') {
    return { ok: false, response: apiError(409, 'EvaluationCycle is not active for submission') };
  }

  const actorId = toIdString(actor._id);
  const assignedRater = (assignment.raters || []).find(
    (r) =>
      r.componentKey === componentKey &&
      toIdString(r.evaluator) === actorId &&
      r.status !== 'exempt'
  );
  if (!assignedRater) {
    return { ok: false, response: apiError(403, 'You are not an assigned active rater for this component') };
  }

  const evalWindow = getWindowForEvaluationType(cycle, assignedRater.evaluationType);
  if (evalWindow?.closeAt && !cycle.allowLateWithOverride && new Date() > new Date(evalWindow.closeAt)) {
    return { ok: false, response: apiError(422, 'Component submission window has closed') };
  }

  if (['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'].includes(assignment.overallStatus)) {
    return { ok: false, response: apiError(409, 'Assignment is locked and cannot accept submissions') };
  }

  if (!evaluationDoc) {
    evaluationDoc = await Evaluation.findOne({
      schemaVersion: 2,
      cycle: assignment.cycle,
      evaluationAssignment: assignment._id,
      evaluator: actor._id,
      componentKey,
      isActive: true,
      superseded: false,
    });
  }

  if (evaluationDoc) {
    if (!['draft', 'revision_requested'].includes(evaluationDoc.status)) {
      return { ok: false, response: apiError(409, `Evaluation in status "${evaluationDoc.status}" was already submitted`) };
    }
    if (
      (evaluationIdFromParam && !Number.isInteger(payload.lockVersion)) ||
      (payload.lockVersion !== undefined && evaluationDoc.lockVersion !== payload.lockVersion)
    ) {
      return { ok: false, response: apiError(409, 'Evaluation lockVersion conflict; refresh and retry') };
    }
  }

  let criteriaResponses = payload.criteriaResponses;
  if (!Array.isArray(criteriaResponses)) {
    if (evaluationDoc && Array.isArray(evaluationDoc.criteria) && evaluationDoc.criteria.length > 0) {
      criteriaResponses = evaluationDoc.criteria.map((c) => ({
        criterionKey: c.criterionKey,
        rawRating: c.rawRating,
        comment: c.comment || '',
        evidenceIds: c.evidenceIds || [],
      }));
    } else {
      return { ok: false, response: apiError(422, 'criteriaResponses array is required for submission') };
    }
  }

  const evidenceCheck = await validateOwnedEvidenceIds({
    criteriaResponses,
    assignmentId: assignment._id,
    actorId,
    isEvaluatee: toIdString(assignment.evaluatee) === actorId,
  });
  if (!evidenceCheck.ok) return evidenceCheck;

  let scored;
  try {
    scored = scoreComponentSubmission({
      templateSnapshot: assignment.templateSnapshot,
      componentKey,
      customGoals: assignment.customGoals || [],
      responses: criteriaResponses,
      allowPartialDraft: false,
    });
  } catch (err) {
    if (err instanceof ScoringValidationError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }

  const strengths =
    payload.strengths !== undefined
      ? cleanStrings(payload.strengths)
      : evaluationDoc?.strengths || [];
  const areasForImprovement =
    payload.areasForImprovement !== undefined
      ? cleanStrings(payload.areasForImprovement)
      : evaluationDoc?.areasForImprovement || [];
  const recommendations =
    payload.recommendations !== undefined
      ? cleanStrings(payload.recommendations)
      : evaluationDoc?.recommendations || [];

  const wasNew = !evaluationDoc;
  const nextEvalLockVersion = wasNew ? 0 : evaluationDoc.lockVersion + 1;
  const nextAssignLockVersion = assignment.lockVersion + 1;
  const correlationId = getCorrelationId(request);
  const now = new Date();

  const saved = await withTransaction(async (session) => {
    if (wasNew) {
      evaluationDoc = new Evaluation({
        schemaVersion: 2,
        cycle: assignment.cycle,
        evaluationAssignment: assignment._id,
        template: assignment.template,
        templateVersion: assignment.templateVersion,
        componentKey,
        evaluator: actor._id,
        evaluatee: assignment.evaluatee,
        evaluationType: ['self', 'peer', 'supervisor'].includes(assignedRater.evaluationType)
          ? assignedRater.evaluationType
          : 'supervisor',
        evaluationPeriod: {
          startDate: cycle.periodStart,
          endDate: cycle.periodEnd,
        },
        orgSnapshot: assignment.orgSnapshot,
        lockVersion: 0,
      });
    } else {
      evaluationDoc.lockVersion = nextEvalLockVersion;
    }

    evaluationDoc.criteria = scored.criteria;
    evaluationDoc.overallScore = scored.overallScore;
    evaluationDoc.configSnapshot = {
      ratingScale: scored.scaleUsed,
      componentWeight: scored.componentWeight,
      criterionDefinitions: scored.criterionDefinitions,
      engineVersion: scored.engineVersion,
    };
    evaluationDoc.strengths = strengths;
    evaluationDoc.areasForImprovement = areasForImprovement;
    evaluationDoc.recommendations = recommendations;
    evaluationDoc.status = 'submitted';
    evaluationDoc.submittedAt = now;
    evaluationDoc.lockedAt = now;

    await evaluationDoc.save(session ? { session } : undefined);

    const raterEntry = assignment.raters.find(
      (r) => r.componentKey === componentKey && toIdString(r.evaluator) === actorId
    );
    if (raterEntry) {
      raterEntry.status = 'submitted';
      raterEntry.evaluationId = evaluationDoc._id;
    }

    for (const goal of assignment.customGoals || []) {
      if (goal.componentKey === componentKey && goal.status === 'approved') {
        goal.status = 'locked';
        goal.lockedAt = now;
      }
    }

    assignment.overallStatus = allRequiredComponentsCompleted(assignment)
      ? 'ready_for_review'
      : 'in_progress';
    assignment.lockVersion = nextAssignLockVersion;
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_SUBMITTED',
      targetEntity: 'Evaluation',
      targetId: evaluationDoc._id,
      summary: `Submitted v2 ${componentKey} evaluation (${evaluationDoc.evaluationType})`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: {
          assignmentId: assignment._id,
          componentKey,
          status: 'submitted',
          schemaVersion: 2,
          overallStatus: assignment.overallStatus,
        },
      },
      correlationId,
      session,
    });

    const notificationsToSend = [];
    if (
      assignment.orgSnapshot?.supervisor &&
      toIdString(assignment.orgSnapshot.supervisor) !== actorId
    ) {
      notificationsToSend.push({
        recipient: assignment.orgSnapshot.supervisor,
        type: 'eval_submitted',
        title: 'Component Evaluation Submitted',
        message: `A required evaluation component in cycle ${cycle.code || ''} is ready for oversight.`,
        link: `/evaluations/assignments/${assignment._id}`,
        relatedEntity: 'EvaluationAssignment',
        relatedId: assignment._id,
      });
    }
    if (
      assignment.overallStatus === 'ready_for_review' &&
      Array.isArray(assignment.approvalSteps) &&
      assignment.approvalSteps[0]?.assignedApproverIds?.length > 0
    ) {
      for (const appId of assignment.approvalSteps[0].assignedApproverIds) {
        if (toIdString(appId) !== toIdString(assignment.evaluatee)) {
          notificationsToSend.push({
            recipient: appId,
            type: 'eval_submitted',
            title: 'Evaluation Ready for Review',
            message: `Assignment for cycle ${cycle.code || ''} has all required submissions completed.`,
            link: `/evaluations/review`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: assignment._id,
          });
        }
      }
    }

    await dispatchNotifications(notificationsToSend, { session });

    return evaluationDoc;
  });

  return { ok: true, data: { evaluation: saved, overallStatus: assignment.overallStatus, lockVersion: assignment.lockVersion } };
}

export async function executeReviewComponent({ actor, request, evaluationId, body }) {
  if (!isValidObjectId(evaluationId)) {
    return { ok: false, response: apiError(400, 'Invalid evaluation ID') };
  }

  const { lockVersion, decision, comments, reason } = body || {};
  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }
  if (!['approve', 'request_revision', 'reject'].includes(decision)) {
    return { ok: false, response: apiError(422, 'decision must be approve, request_revision, or reject') };
  }
  const cleanComments = sanitizeString(String(comments || reason || ''), 1500);
  if (decision !== 'approve' && cleanComments.length < 3) {
    return { ok: false, response: apiError(422, 'Comments/reason are required for revision or rejection') };
  }

  const evaluation = await Evaluation.findById(evaluationId);
  if (!evaluation || !evaluation.isActive || evaluation.schemaVersion !== 2 || evaluation.superseded) {
    return { ok: false, response: apiError(404, 'Active v2 Evaluation not found') };
  }

  const actorId = toIdString(actor._id);
  if (toIdString(evaluation.evaluatee) === actorId || toIdString(evaluation.evaluator) === actorId) {
    return { ok: false, response: apiError(403, 'Separation of duties prohibits reviewing your own evaluation or dossier') };
  }

  const assignment = await EvaluationAssignment.findById(evaluation.evaluationAssignment);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'Parent EvaluationAssignment not found') };
  }

  const orgCheck = await checkOrgSnapshotManagementScope(actor, assignment.orgSnapshot);
  if (!orgCheck.ok) return orgCheck;

  if (evaluation.status !== 'submitted') {
    return { ok: false, response: apiError(409, `Evaluation in status "${evaluation.status}" cannot be reviewed`) };
  }
  if (evaluation.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Evaluation lockVersion conflict; refresh and retry') };
  }

  const now = new Date();
  const nextEvalLock = evaluation.lockVersion + 1;
  const nextAssignLock = assignment.lockVersion + 1;
  const correlationId = getCorrelationId(request);

  const result = await withTransaction(async (session) => {
    evaluation.lockVersion = nextEvalLock;
    evaluation.reviewedBy = actor._id;
    evaluation.reviewDate = now;
    evaluation.reviewComments = cleanComments;

    let auditAction = 'EVALUATION_APPROVED';
    if (decision === 'approve') {
      evaluation.status = 'approved';
    } else if (decision === 'request_revision') {
      auditAction = 'EVALUATION_REVISION_REQUESTED';
      evaluation.status = 'revision_requested';
      evaluation.revisionHistory.push({
        revisionNumber: (evaluation.revisionHistory?.length || 0) + 1,
        returnedBy: actor._id,
        reason: cleanComments,
        returnedAt: now,
        priorScore: evaluation.overallScore,
      });
      const raterEntry = assignment.raters.find(
        (r) =>
          r.componentKey === evaluation.componentKey &&
          toIdString(r.evaluator) === toIdString(evaluation.evaluator)
      );
      if (raterEntry) raterEntry.status = 'in_progress';
      assignment.overallStatus = 'revision_requested';
    } else {
      auditAction = 'EVALUATION_REJECTED';
      evaluation.status = 'rejected';
      evaluation.superseded = true;
      assignment.rejectedEvaluationIds.push(evaluation._id);
      const raterEntry = assignment.raters.find(
        (r) =>
          r.componentKey === evaluation.componentKey &&
          toIdString(r.evaluator) === toIdString(evaluation.evaluator)
      );
      if (raterEntry) {
        raterEntry.status = 'pending';
        raterEntry.evaluationId = null;
      }
      assignment.overallStatus = 'revision_requested';
    }

    await evaluation.save(session ? { session } : undefined);
    assignment.lockVersion = nextAssignLock;
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: auditAction,
      targetEntity: 'Evaluation',
      targetId: evaluation._id,
      summary: `Component evaluation ${decision}: ${evaluation.componentKey}`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: { decision, status: evaluation.status, superseded: evaluation.superseded },
      },
      correlationId,
      session,
    });

    if (decision !== 'approve') {
      await dispatchNotifications(
        [
          {
            recipient: evaluation.evaluator,
            type: 'revision_requested',
            title: 'Evaluation Revision Requested',
            message: 'An evaluation component you submitted has been returned for revision or resubmission.',
            link: `/evaluations/assignments/${assignment._id}`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: assignment._id,
          },
        ],
        { session }
      );
    }

    return evaluation;
  });

  return { ok: true, data: result };
}

export async function executeApproveStep({ actor, request, assignmentId, body }) {
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }

  const { stepOrder, lockVersion, decision, comments = '', returnComponentKeys = [] } = body || {};
  if (!Number.isInteger(lockVersion) || !Number.isInteger(stepOrder) || stepOrder < 1) {
    return { ok: false, response: apiError(400, 'Integer lockVersion and stepOrder >= 1 are required') };
  }
  if (!['approve', 'request_revision', 'reject'].includes(decision)) {
    return { ok: false, response: apiError(422, 'decision must be approve, request_revision, or reject') };
  }
  const cleanComments = sanitizeString(String(comments || ''), 1500);
  if (decision !== 'approve' && cleanComments.length < 3) {
    return { ok: false, response: apiError(422, 'Comments are required when requesting revision or rejecting') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }

  if ((assignment.approvalSteps || []).length === 0) {
    return {
      ok: false,
      response: apiError(
        422,
        'Multi-step approval chain is unconfigured for this assignment; finalize directly via authorized oversight'
      ),
    };
  }

  const scopeCheck = await assertEvaluationAssignmentScope(actor, assignment, 'approve_step');
  if (!scopeCheck.ok) return scopeCheck;

  const actorId = toIdString(actor._id);
  // COR-09 / DEC-01 Separation of Duties: component evaluators on the dossier cannot self-approve steps
  if (hasAnyComponentEvaluatorConflict(assignment, actorId)) {
    return {
      ok: false,
      response: apiError(
        403,
        'Separation of duties: component evaluators cannot approve workflow steps on the same assignment'
      ),
    };
  }

  if (!['ready_for_review', 'under_review'].includes(assignment.overallStatus)) {
    return {
      ok: false,
      response: apiError(409, `Assignment in status "${assignment.overallStatus}" cannot accept approval step decisions`),
    };
  }

  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }

  const sortedSteps = [...assignment.approvalSteps].sort((a, b) => a.stepOrder - b.stepOrder);
  const targetStep = sortedSteps.find((s) => s.stepOrder === stepOrder);
  if (!targetStep) {
    return { ok: false, response: apiError(404, `Approval stepOrder ${stepOrder} not found`) };
  }
  if (targetStep.decision !== 'pending') {
    return { ok: false, response: apiError(409, `Approval step ${stepOrder} has already been decided`) };
  }
  const priorUnapproved = sortedSteps.some((s) => s.stepOrder < stepOrder && s.decision !== 'approved');
  if (priorUnapproved) {
    return { ok: false, response: apiError(409, 'Prior approval steps must be approved sequentially first') };
  }

  // Enforce designated step authority (hr_admin -> admin; explicit assigned/delegated approvers -> exact match or admin)
  const assignedList = (targetStep.assignedApproverIds || []).map((id) => toIdString(id));
  const isDelegated = targetStep.delegatedTo && toIdString(targetStep.delegatedTo) === actorId;
  if (targetStep.approverRule === 'hr_admin' && actor.role !== 'admin' && !isDelegated) {
    return { ok: false, response: apiError(403, 'This approval step requires HR administrator authority') };
  }
  if (
    assignedList.length > 0 &&
    !assignedList.includes(actorId) &&
    !isDelegated &&
    actor.role !== 'admin' &&
    !['unit_manager', 'parent_unit_manager'].includes(scopeCheck.relationship)
  ) {
    return { ok: false, response: apiError(403, 'You are not authorized for this approval step') };
  }

  const nextLock = assignment.lockVersion + 1;
  const correlationId = getCorrelationId(request);
  const now = new Date();

  const evalsToUpdate = await Evaluation.find({
    schemaVersion: 2,
    evaluationAssignment: assignment._id,
    status: decision === 'approve' ? 'submitted' : { $in: ['submitted', 'approved'] },
    isActive: true,
    superseded: false,
  });
  const evalLockMap = new Map(evalsToUpdate.map((ev) => [toIdString(ev._id), (ev.lockVersion || 0) + 1]));

  const updated = await withTransaction(async (session) => {
    targetStep.decision = decision === 'approve' ? 'approved' : decision;
    targetStep.actor = actor._id;
    targetStep.comments = cleanComments;
    targetStep.decidedAt = now;

    const notificationsToSend = [];
    if (decision === 'approve') {
      const allApproved = sortedSteps.every((s) => s.decision === 'approved');
      assignment.overallStatus = allApproved ? 'approved' : 'under_review';
      if (allApproved) {
        for (const ev of evalsToUpdate) {
          ev.status = 'approved';
          ev.reviewedBy = actor._id;
          ev.reviewDate = now;
          ev.lockVersion = evalLockMap.get(toIdString(ev._id));
          await ev.save(session ? { session } : undefined);
        }
      } else {
        const nextStep = sortedSteps.find((s) => s.decision === 'pending');
        for (const nextId of nextStep?.assignedApproverIds || []) {
          notificationsToSend.push({
            recipient: nextId,
            type: 'approval_step_decided',
            title: 'Approval Step Awaiting Your Review',
            message: `Step ${nextStep.stepOrder} is ready for approval review.`,
            link: `/evaluations/review`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: assignment._id,
          });
        }
      }
    } else {
      assignment.overallStatus = 'revision_requested';
      const returnSet = new Set(Array.isArray(returnComponentKeys) ? returnComponentKeys : []);

      for (const ev of evalsToUpdate) {
        if (returnSet.size > 0 && !returnSet.has(ev.componentKey)) continue;
        ev.lockVersion = evalLockMap.get(toIdString(ev._id));
        if (decision === 'reject') {
          ev.status = 'rejected';
          ev.superseded = true;
          assignment.rejectedEvaluationIds.push(ev._id);
          const rater = assignment.raters.find(
            (r) => r.componentKey === ev.componentKey && toIdString(r.evaluator) === toIdString(ev.evaluator)
          );
          if (rater) {
            rater.status = 'pending';
            rater.evaluationId = null;
          }
        } else {
          ev.status = 'revision_requested';
          ev.revisionHistory.push({
            revisionNumber: (ev.revisionHistory?.length || 0) + 1,
            returnedBy: actor._id,
            reason: cleanComments,
            returnedAt: now,
            priorScore: ev.overallScore,
          });
          const rater = assignment.raters.find(
            (r) => r.componentKey === ev.componentKey && toIdString(r.evaluator) === toIdString(ev.evaluator)
          );
          if (rater) rater.status = 'in_progress';
        }
        await ev.save(session ? { session } : undefined);

        notificationsToSend.push({
          recipient: ev.evaluator,
          type: 'revision_requested',
          title: 'Evaluation Returned From Approval Step',
          message: `Approval step ${stepOrder} returned your ${ev.componentKey} evaluation.`,
          link: `/evaluations/assignments/${assignment._id}`,
          relatedEntity: 'EvaluationAssignment',
          relatedId: assignment._id,
        });
      }
    }

    assignment.lockVersion = nextLock;
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_APPROVAL_STEP_DECIDED',
      targetEntity: 'EvaluationAssignment',
      targetId: assignment._id,
      summary: `Approval step ${stepOrder} decided: ${decision}`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: { stepOrder, decision, overallStatus: assignment.overallStatus },
      },
      correlationId,
      session,
    });

    await dispatchNotifications(notificationsToSend, { session });
    return assignment;
  });

  return { ok: true, data: updated };
}

export async function executeFinalizeAssignment({ actor, request, assignmentId, body }) {
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }

  const { lockVersion, comments = '' } = body || {};
  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }

  const scopeCheck = await assertEvaluationAssignmentScope(actor, assignment, 'approve_step');
  if (!scopeCheck.ok) return scopeCheck;

  const actorId = toIdString(actor._id);
  if (hasAnyComponentEvaluatorConflict(assignment, actorId)) {
    return {
      ok: false,
      response: apiError(
        403,
        'Separation of duties: component evaluators cannot finalize their own rated assignment'
      ),
    };
  }

  if (['finalized', 'appealed', 'appeal_resolved', 'exempt'].includes(assignment.overallStatus)) {
    return { ok: false, response: apiError(409, `Assignment is already in status "${assignment.overallStatus}"`) };
  }
  if (!['ready_for_review', 'approved', 'under_review', 'in_progress'].includes(assignment.overallStatus)) {
    return { ok: false, response: apiError(409, `Assignment in status "${assignment.overallStatus}" cannot be finalized`) };
  }
  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }

  if (Array.isArray(assignment.approvalSteps) && assignment.approvalSteps.length > 0) {
    const pendingSteps = assignment.approvalSteps.filter((s) => s.decision !== 'approved');
    if (pendingSteps.length > 0) {
      return { ok: false, response: apiError(409, 'All configured approval steps must be approved before finalization') };
    }
  }

  const activeEvals = await Evaluation.find({
    schemaVersion: 2,
    evaluationAssignment: assignment._id,
    isActive: true,
    superseded: false,
  });

  const unreadyEval = activeEvals.find((ev) => ['draft', 'revision_requested'].includes(ev.status));
  if (unreadyEval) {
    return {
      ok: false,
      response: apiError(
        422,
        `Cannot finalize while component "${unreadyEval.componentKey}" has unsubmitted "${unreadyEval.status}" evaluation`
      ),
    };
  }

  const exemptComponentKeys = [];
  for (const comp of assignment.templateSnapshot?.components || []) {
    const compRaters = (assignment.raters || []).filter((r) => r.componentKey === comp.componentKey);
    if (compRaters.length > 0 && compRaters.every((r) => r.status === 'exempt')) {
      exemptComponentKeys.push(comp.componentKey);
    }
  }

  const now = new Date();
  const promotedForCompute = activeEvals.map((ev) => ({
    _id: ev._id,
    componentKey: ev.componentKey,
    overallScore: ev.overallScore,
    status: ev.status === 'submitted' ? 'approved' : ev.status,
    isActive: ev.isActive,
    superseded: ev.superseded,
  }));

  let composite;
  try {
    composite = computeCompositeScore({
      templateSnapshot: assignment.templateSnapshot,
      evaluations: promotedForCompute,
      exemptComponentKeys,
    });
  } catch (err) {
    if (err instanceof ScoringValidationError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }

  const nextAssignLock = assignment.lockVersion + 1;
  const evalNextLocks = new Map(activeEvals.map((ev) => [toIdString(ev._id), (ev.lockVersion || 0) + 1]));
  const correlationId = getCorrelationId(request);
  const cleanComments = sanitizeString(String(comments || ''), 1500);

  const finalized = await withTransaction(async (session) => {
    for (const ev of activeEvals) {
      if (['submitted', 'approved'].includes(ev.status)) {
        ev.status = 'finalized';
        ev.lockedAt = now;
        ev.reviewedBy = ev.reviewedBy || actor._id;
        ev.reviewDate = ev.reviewDate || now;
        if (cleanComments) ev.reviewComments = cleanComments;
        ev.lockVersion = evalNextLocks.get(toIdString(ev._id));
        await ev.save(session ? { session } : undefined);
      }
    }

    for (const goal of assignment.customGoals || []) {
      if (goal.status === 'approved') {
        goal.status = 'locked';
        goal.lockedAt = now;
      }
    }

    assignment.finalScoreSummary = composite;
    assignment.overallStatus = 'finalized';
    assignment.lockVersion = nextAssignLock;
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_FINALIZED',
      targetEntity: 'EvaluationAssignment',
      targetId: assignment._id,
      summary: `Finalized assignment composite evaluation`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: {
          overallStatus: 'finalized',
          compositeScore: composite.compositeScore,
          performanceBand: composite.performanceBand,
        },
      },
      correlationId,
      session,
    });

    await dispatchNotifications(
      [
        {
          recipient: assignment.evaluatee,
          type: 'eval_finalized',
          title: 'Evaluation Finalized & Released',
          message: 'Your evaluation for the active cycle has been finalized and is available for review and acknowledgment.',
          link: `/evaluations/assignments/${assignment._id}`,
          relatedEntity: 'EvaluationAssignment',
          relatedId: assignment._id,
        },
      ],
      { session }
    );

    return assignment;
  });

  return { ok: true, data: finalized };
}

export async function executeOverrideAssignment({ actor, request, assignmentId, body }) {
  if (actor.role !== 'admin') {
    return { ok: false, response: apiError(403, 'Only administrators may apply administrative overrides') };
  }
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }

  const {
    lockVersion,
    action,
    componentKey,
    stepOrder,
    targetUserId,
    extendedDueAt,
    reason,
  } = body || {};

  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }
  const cleanReason = sanitizeString(String(reason || ''), 500);
  if (cleanReason.length < 5) {
    return { ok: false, response: apiError(422, 'Mandatory override reason (>= 5 characters) is required') };
  }
  const validActions = [
    'exempt_component',
    'exempt_assignment',
    'extend_deadline',
    'reassign_supervisor',
    'reassign_approver',
  ];
  if (!validActions.includes(action)) {
    return { ok: false, response: apiError(422, `Invalid override action; allowed: ${validActions.join(', ')}`) };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }
  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }
  if (['finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus)) {
    return {
      ok: false,
      response: apiError(409, 'Finalized assignments cannot be altered via pre-finalization override'),
    };
  }

  const beforeState = {
    overallStatus: assignment.overallStatus,
    supervisor: toIdString(assignment.orgSnapshot?.supervisor),
  };

  const notificationsToSend = [];
  if (action === 'exempt_assignment') {
    assignment.overallStatus = 'exempt';
  } else if (action === 'exempt_component') {
    if (!componentKey) return { ok: false, response: apiError(400, 'componentKey is required') };
    const matched = assignment.raters.filter((r) => r.componentKey === componentKey);
    if (matched.length === 0) return { ok: false, response: apiError(404, 'Component raters not found') };
    for (const r of matched) {
      r.status = 'exempt';
    }
    if (allRequiredComponentsCompleted(assignment)) {
      assignment.overallStatus = 'ready_for_review';
    }
  } else if (action === 'extend_deadline') {
    const due = new Date(extendedDueAt);
    if (!extendedDueAt || Number.isNaN(due.getTime())) {
      return { ok: false, response: apiError(422, 'Valid extendedDueAt date is required') };
    }
    for (const r of assignment.raters) {
      if (!componentKey || r.componentKey === componentKey) {
        r.dueAt = due;
      }
    }
  } else if (action === 'reassign_supervisor' || action === 'reassign_approver') {
    if (!isValidObjectId(String(targetUserId || ''))) {
      return { ok: false, response: apiError(400, 'Valid targetUserId is required') };
    }
    if (toIdString(targetUserId) === toIdString(assignment.evaluatee)) {
      return { ok: false, response: apiError(422, 'Evaluatee cannot be assigned as own supervisor or approver') };
    }
    const targetUser = await User.findById(targetUserId).select('isActive approvalStatus').lean();
    if (!targetUser || !targetUser.isActive || targetUser.approvalStatus === 'rejected') {
      return { ok: false, response: apiError(422, 'Target user must be active and approved') };
    }

    if (action === 'reassign_supervisor') {
      assignment.orgSnapshot.supervisor = targetUserId;
      for (const r of assignment.raters) {
        if (r.evaluationType === 'supervisor' && r.status !== 'submitted') {
          r.evaluator = targetUserId;
        }
      }
      notificationsToSend.push({
        recipient: targetUserId,
        type: 'override_applied',
        title: 'Supervisor Evaluation Reassigned',
        message: 'You have been assigned supervisor evaluation oversight by administrative override.',
        link: `/evaluations/assignments/${assignment._id}`,
        relatedEntity: 'EvaluationAssignment',
        relatedId: assignment._id,
      });
    } else {
      const step = (assignment.approvalSteps || []).find((s) => s.stepOrder === stepOrder);
      if (!step) return { ok: false, response: apiError(404, 'Target approval stepOrder not found') };
      if (step.decision !== 'pending') {
        return { ok: false, response: apiError(409, 'Completed approval step cannot be reassigned') };
      }
      step.delegatedTo = targetUserId;
      notificationsToSend.push({
        recipient: targetUserId,
        type: 'override_applied',
        title: 'Approval Step Delegated',
        message: `You have been delegated approval step ${step.stepOrder} by administrative override.`,
        link: `/evaluations/review`,
        relatedEntity: 'EvaluationAssignment',
        relatedId: assignment._id,
      });
    }
  }

  assignment.lockVersion += 1;
  const correlationId = getCorrelationId(request);

  const saved = await withTransaction(async (session) => {
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_OVERRIDE_APPLIED',
      targetEntity: 'EvaluationAssignment',
      targetId: assignment._id,
      summary: `Administrative override applied: ${action}`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        before: beforeState,
        after: {
          action,
          componentKey: componentKey || null,
          stepOrder: stepOrder || null,
          targetUserId: targetUserId || null,
          overallStatus: assignment.overallStatus,
          reason: cleanReason,
        },
      },
      correlationId,
      session,
    });

    await dispatchNotifications(notificationsToSend, { session });
    return assignment;
  });

  return { ok: true, data: saved };
}

export async function executeAcknowledgeAssignment({ actor, request, assignmentId, body }) {
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }
  const { lockVersion, comments = '' } = body || {};
  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }
  if (toIdString(assignment.evaluatee) !== toIdString(actor._id)) {
    return { ok: false, response: apiError(403, 'Only the evaluated employee can acknowledge receipt') };
  }
  if (!['finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus)) {
    return { ok: false, response: apiError(409, 'Only finalized evaluations can be acknowledged') };
  }
  if (assignment.evaluateeAcknowledgment?.acknowledged) {
    return { ok: false, response: apiError(409, 'Evaluation has already been acknowledged') };
  }
  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }

  const cleanComments = sanitizeString(String(comments || ''), 1000);
  const now = new Date();
  assignment.evaluateeAcknowledgment = {
    acknowledged: true,
    acknowledgedAt: now,
    comments: cleanComments,
  };
  assignment.lockVersion += 1;
  const correlationId = getCorrelationId(request);

  const saved = await withTransaction(async (session) => {
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_ACKNOWLEDGED',
      targetEntity: 'EvaluationAssignment',
      targetId: assignment._id,
      summary: 'Evaluatee acknowledged finalized evaluation',
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: { acknowledged: true, acknowledgedAt: now },
      },
      correlationId,
      session,
    });

    if (assignment.orgSnapshot?.supervisor) {
      await dispatchNotifications(
        [
          {
            recipient: assignment.orgSnapshot.supervisor,
            type: 'eval_acknowledged',
            title: 'Evaluation Acknowledged',
            message: 'An employee has acknowledged their finalized evaluation result.',
            link: `/evaluations/assignments/${assignment._id}`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: assignment._id,
          },
        ],
        { session }
      );
    }

    return assignment;
  });

  return { ok: true, data: saved };
}

export async function executeSubmitAppeal({ actor, request, assignmentId, body }) {
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }
  const { lockVersion, reason, disputedComponentKeys = [], supportingEvidenceIds = [] } = body || {};
  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }
  const cleanReason = sanitizeString(String(reason || ''), 2000);
  if (cleanReason.length < 10) {
    return { ok: false, response: apiError(422, 'Appeal reason (>= 10 characters) is required') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }
  if (toIdString(assignment.evaluatee) !== toIdString(actor._id)) {
    return { ok: false, response: apiError(403, 'Only the evaluated employee can submit an appeal') };
  }

  const cycle = await EvaluationCycle.findById(assignment.cycle).lean();
  if (
    !cycle?.appealConfig?.enabled ||
    !Number.isInteger(cycle.appealConfig.windowDays) ||
    !cycle.appealConfig.adjudicatorRule
  ) {
    return {
      ok: false,
      response: apiError(
        422,
        'Appeals are disabled or unconfigured pending ASTU institutional policy confirmation (DEC-09)'
      ),
    };
  }

  if (assignment.overallStatus !== 'finalized') {
    return { ok: false, response: apiError(409, 'Appeals may only be filed on finalized assignments') };
  }
  if (assignment.appeal?.status && assignment.appeal.status !== 'none') {
    return { ok: false, response: apiError(409, 'An appeal already exists for this assignment') };
  }
  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }

  const finalizedAt = assignment.finalScoreSummary?.calculatedAt
    ? new Date(assignment.finalScoreSummary.calculatedAt)
    : null;
  if (finalizedAt) {
    const deadlineMs = finalizedAt.getTime() + cycle.appealConfig.windowDays * 24 * 60 * 60 * 1000;
    if (Date.now() > deadlineMs) {
      return { ok: false, response: apiError(422, 'The configured appeal submission window has expired') };
    }
  }

  const cleanDisputedKeys = Array.isArray(disputedComponentKeys)
    ? disputedComponentKeys.map((k) => sanitizeString(String(k), 100)).filter(Boolean)
    : [];

  const evIds = [];
  if (Array.isArray(supportingEvidenceIds) && supportingEvidenceIds.length > 0) {
    for (const eid of supportingEvidenceIds) {
      if (!isValidObjectId(String(eid))) {
        return { ok: false, response: apiError(400, 'Invalid supportingEvidenceId format') };
      }
      evIds.push(String(eid));
    }
    const evDocs = await EvaluationEvidence.find({ _id: { $in: evIds }, isActive: true }).lean();
    if (
      evDocs.length !== new Set(evIds).size ||
      evDocs.some(
        (d) =>
          toIdString(d.evaluationAssignment) !== toIdString(assignment._id) ||
          toIdString(d.uploadedBy) !== toIdString(actor._id) ||
          d.scanStatus === 'quarantined'
      )
    ) {
      return { ok: false, response: apiError(403, 'Invalid or unauthorized appeal supporting evidence') };
    }
  }

  const now = new Date();
  const originalComposite = assignment.finalScoreSummary?.compositeScore ?? null;
  const originalBand = assignment.finalScoreSummary?.performanceBand ?? null;
  const correlationId = getCorrelationId(request);

  const saved = await withTransaction(async (session) => {
    const appealDoc = new EvaluationAppeal({
      cycle: assignment.cycle,
      evaluationAssignment: assignment._id,
      appellant: actor._id,
      reason: cleanReason,
      disputedComponentKeys: cleanDisputedKeys,
      supportingEvidenceIds: evIds,
      originalCompositeScore: originalComposite,
      originalPerformanceBand: originalBand,
      status: 'submitted',
      submittedAt: now,
    });
    await appealDoc.save(session ? { session } : undefined);

    assignment.appeal = {
      status: 'submitted',
      reason: cleanReason,
      disputedComponentKeys: cleanDisputedKeys,
      supportingEvidenceIds: evIds,
      submittedAt: now,
      originalCompositeScore: originalComposite,
    };
    assignment.overallStatus = 'appealed';
    assignment.lockVersion += 1;
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_APPEAL_SUBMITTED',
      targetEntity: 'EvaluationAppeal',
      targetId: appealDoc._id,
      summary: `Submitted post-finalization appeal for assignment`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: {
          assignmentId: assignment._id,
          appealId: appealDoc._id,
          originalCompositeScore: originalComposite,
        },
      },
      correlationId,
      session,
    });

    return { assignment, appeal: appealDoc };
  });

  return { ok: true, data: saved };
}

export async function executeResolveAppeal({ actor, request, assignmentId, body }) {
  if (!isValidObjectId(assignmentId)) {
    return { ok: false, response: apiError(400, 'Invalid assignment ID') };
  }
  const { lockVersion, decision, resolutionNotes, adjustedCompositeScore } = body || {};
  if (!Number.isInteger(lockVersion)) {
    return { ok: false, response: apiError(400, 'Integer lockVersion is required') };
  }
  if (!['upheld', 'denied'].includes(decision)) {
    return { ok: false, response: apiError(422, 'Appeal resolution decision must be upheld or denied') };
  }
  const cleanNotes = sanitizeString(String(resolutionNotes || ''), 2000);
  if (cleanNotes.length < 5) {
    return { ok: false, response: apiError(422, 'resolutionNotes (>= 5 characters) are required') };
  }

  const assignment = await EvaluationAssignment.findById(assignmentId);
  if (!assignment || !assignment.isActive) {
    return { ok: false, response: apiError(404, 'EvaluationAssignment not found') };
  }
  const cycle = await EvaluationCycle.findById(assignment.cycle).lean();
  if (!cycle?.appealConfig?.enabled) {
    return { ok: false, response: apiError(422, 'Appeals are disabled or unconfigured (DEC-09)') };
  }
  if (cycle.appealConfig.adjudicatorRule === 'hr_admin' && actor.role !== 'admin') {
    return { ok: false, response: apiError(403, 'Appeal adjudication requires HR administrator authority') };
  }

  const actorId = toIdString(actor._id);
  if (toIdString(assignment.evaluatee) === actorId || hasAnyComponentEvaluatorConflict(assignment, actorId)) {
    return {
      ok: false,
      response: apiError(403, 'Separation of duties prohibits appellants or component evaluators from resolving appeals'),
    };
  }

  const scopeCheck = await checkOrgSnapshotManagementScope(actor, assignment.orgSnapshot);
  if (!scopeCheck.ok) return scopeCheck;

  if (assignment.overallStatus !== 'appealed') {
    return { ok: false, response: apiError(409, 'Assignment is not currently in appealed status') };
  }
  if (assignment.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Assignment lockVersion conflict; refresh and retry') };
  }

  let nextAdjScore = null;
  let nextAdjBand = null;
  if (decision === 'upheld' && adjustedCompositeScore !== undefined && adjustedCompositeScore !== null) {
    const numScore = Number(adjustedCompositeScore);
    if (!Number.isFinite(numScore) || numScore < 0 || numScore > 100) {
      return { ok: false, response: apiError(422, 'adjustedCompositeScore must be within [0, 100]') };
    }
    nextAdjScore = numScore;
    nextAdjBand = resolvePerformanceBand(
      numScore,
      assignment.templateSnapshot?.performanceBands || []
    );
  }

  const appealDoc = await EvaluationAppeal.findOne({
    evaluationAssignment: assignment._id,
    isActive: true,
  });
  if (!appealDoc) {
    return { ok: false, response: apiError(404, 'EvaluationAppeal record not found') };
  }

  const now = new Date();
  const correlationId = getCorrelationId(request);
  const nextAppealLock = (appealDoc.lockVersion || 0) + 1;
  const nextAssignLock = assignment.lockVersion + 1;

  const saved = await withTransaction(async (session) => {
    appealDoc.status = decision;
    appealDoc.resolvedBy = actor._id;
    appealDoc.resolutionNotes = cleanNotes;
    appealDoc.adjustedCompositeScore = nextAdjScore;
    appealDoc.adjustedPerformanceBand = nextAdjBand;
    appealDoc.resolvedAt = now;
    appealDoc.lockVersion = nextAppealLock;
    await appealDoc.save(session ? { session } : undefined);

    assignment.appeal.status = decision;
    assignment.appeal.resolvedBy = actor._id;
    assignment.appeal.resolutionNotes = cleanNotes;
    assignment.appeal.adjustedCompositeScore = nextAdjScore;
    assignment.appeal.resolvedAt = now;
    assignment.overallStatus = 'appeal_resolved';
    assignment.lockVersion = nextAssignLock;
    // Note: original finalized Evaluation records & assignment.appeal.originalCompositeScore remain unmodified!
    await assignment.save(session ? { session } : undefined);

    await recordAudit({
      actor,
      action: 'EVALUATION_APPEAL_RESOLVED',
      targetEntity: 'EvaluationAppeal',
      targetId: appealDoc._id,
      summary: `Appeal resolved as ${decision}`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: {
          assignmentId: assignment._id,
          decision,
          originalCompositeScore: appealDoc.originalCompositeScore,
          adjustedCompositeScore: nextAdjScore,
        },
      },
      correlationId,
      session,
    });

    await dispatchNotifications(
      [
        {
          recipient: assignment.evaluatee,
          type: 'appeal_resolved',
          title: 'Evaluation Appeal Resolved',
          message: `Your evaluation appeal has been resolved (${decision}).`,
          link: `/evaluations/assignments/${assignment._id}`,
          relatedEntity: 'EvaluationAssignment',
          relatedId: assignment._id,
        },
      ],
      { session }
    );

    return { assignment, appeal: appealDoc };
  });

  return { ok: true, data: saved };
}
