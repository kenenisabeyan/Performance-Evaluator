import { withTransaction } from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import EvaluationEvidence from '@/models/EvaluationEvidence';
import Department from '@/models/Department';
import { isEvidenceScanApproved } from '@/lib/storage/evidenceStorage';
import EvaluationAppeal from '@/models/EvaluationAppeal';
import User from '@/models/User';
import {
  SUPPORTED_APPROVAL_RELATIONSHIPS,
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
import {
  dispatchNotifications,
  flushQueuedNotificationEmails,
} from '@/lib/notifications/dispatcher';
import { incrementTelemetryCounter, logServerEvent } from '../observability/telemetry.js';

export class WorkflowConflictError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'WorkflowConflictError';
    this.status = status;
    this.details = details;
    incrementTelemetryCounter('workflowFailures');
    if (status === 403) {
      incrementTelemetryCounter('criticalSecurityEvents');
    }
    logServerEvent({
      level: status >= 500 ? 'error' : 'warn',
      event: 'workflow_conflict_or_denial',
      detail: { status },
    });
  }
}

export function getEffectiveSupervisorId(assignment) {
  return assignment?.supervisorOverride?.supervisor || assignment?.orgSnapshot?.supervisor || null;
}

function userUnitMatchesSnapshot(targetUser, orgSnapshot) {
  const userDeptId = toIdString(targetUser?.department);
  if (!userDeptId) return false;
  const snapDeptId = toIdString(orgSnapshot?.department);
  if (snapDeptId && userDeptId === snapDeptId) return true;
  const ancestors = (orgSnapshot?.departmentAncestors || []).map((a) => toIdString(a));
  return ancestors.includes(userDeptId);
}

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

function allRequiredComponentsCompletedFrom(templateSnapshot, raters = []) {
  const components = (templateSnapshot?.components || []).filter(
    (c) => c.enabled !== false && c.evaluationType !== 'external_import'
  );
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

function allRequiredComponentsCompleted(assignment) {
  return allRequiredComponentsCompletedFrom(assignment.templateSnapshot, assignment.raters || []);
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
    if (!isEvidenceScanApproved(ev.scanStatus)) {
      return { ok: false, response: apiError(422, 'Unscanned, failed, or quarantined evidence attachments cannot be submitted') };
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
  if (evalWindow && !cycle.allowLateWithOverride) {
    if (evalWindow.openAt && Date.now() < new Date(evalWindow.openAt).getTime()) {
      return { ok: false, response: apiError(422, 'Component submission window has not opened yet') };
    }
    if (evalWindow.closeAt) {
      const windowCloseMs = new Date(evalWindow.closeAt).getTime();
      const hasDeadlineExtension = (assignment.overrideHistory || []).some(
        (entry) =>
          entry?.action === 'extend_deadline' &&
          (!entry.componentKey || entry.componentKey === componentKey)
      );
      const extendedCloseMs =
        hasDeadlineExtension && assignedRater.dueAt ? new Date(assignedRater.dueAt).getTime() : NaN;
      const effectiveCloseMs = Number.isFinite(extendedCloseMs)
        ? Math.max(windowCloseMs, extendedCloseMs)
        : windowCloseMs;
      if (Date.now() > effectiveCloseMs) {
        return { ok: false, response: apiError(422, 'Component submission window has closed') };
      }
    }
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
  const expectedEvalLock = wasNew ? 0 : evaluationDoc.lockVersion;
  const expectedAssignLock = assignment.lockVersion;
  const correlationId = getCorrelationId(request);
  const now = new Date();

  const prevEvalSnapshot = wasNew
    ? null
    : {
        status: evaluationDoc.status,
        submittedAt: evaluationDoc.submittedAt || null,
        lockedAt: evaluationDoc.lockedAt || null,
        overallScore: evaluationDoc.overallScore,
        lockVersion: evaluationDoc.lockVersion,
      };
  const prevAssignSnapshot = {
    raters: assignment.raters.map((r) => (typeof r.toObject === 'function' ? r.toObject() : { ...r })),
    customGoals: (assignment.customGoals || []).map((g) =>
      typeof g.toObject === 'function' ? g.toObject() : { ...g }
    ),
    overallStatus: assignment.overallStatus,
    lockVersion: assignment.lockVersion,
  };

  let queuedNotifications = [];
  try {
    const result = await withTransaction(async (session) => {
      queuedNotifications = [];
      let savedEval = null;
      let evalPersisted = false;
      let assignUpdated = null;

      try {
        if (wasNew) {
          const freshEval = new Evaluation({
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
            criteria: scored.criteria,
            overallScore: scored.overallScore,
            configSnapshot: {
              ratingScale: scored.scaleUsed,
              componentWeight: scored.componentWeight,
              criterionDefinitions: scored.criterionDefinitions,
              engineVersion: scored.engineVersion,
            },
            strengths,
            areasForImprovement,
            recommendations,
            status: 'submitted',
            submittedAt: now,
            lockedAt: now,
            lockVersion: 0,
          });
          savedEval = await freshEval.save(session ? { session } : undefined);
          evalPersisted = true;
        } else {
          if (evaluationDoc.lockVersion !== expectedEvalLock) {
            throw new WorkflowConflictError(409, 'Evaluation lockVersion conflict; refresh and retry');
          }
          evaluationDoc.lockVersion = expectedEvalLock + 1;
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
          savedEval = await evaluationDoc.save(session ? { session } : undefined);
          evalPersisted = true;
        }

        const nextRaters = prevAssignSnapshot.raters.map((r) =>
          r.componentKey === componentKey && toIdString(r.evaluator) === actorId
            ? { ...r, status: 'submitted', evaluationId: savedEval._id }
            : r
        );
        const nextGoals = prevAssignSnapshot.customGoals.map((g) =>
          g.componentKey === componentKey && g.status === 'approved'
            ? { ...g, status: 'locked', lockedAt: now }
            : g
        );
        const nextOverallStatus = allRequiredComponentsCompletedFrom(
          assignment.templateSnapshot,
          nextRaters
        )
          ? 'ready_for_review'
          : 'in_progress';

        assignUpdated = await EvaluationAssignment.findOneAndUpdate(
          {
            _id: assignment._id,
            isActive: true,
            lockVersion: expectedAssignLock,
            overallStatus: {
              $nin: ['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'],
            },
          },
          {
            $set: {
              raters: nextRaters,
              customGoals: nextGoals,
              overallStatus: nextOverallStatus,
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!assignUpdated) {
          throw new WorkflowConflictError(
            409,
            'Assignment was modified concurrently during submission; refresh and retry'
          );
        }

        await recordAudit({
          actor,
          action: 'EVALUATION_SUBMITTED',
          targetEntity: 'Evaluation',
          targetId: savedEval._id,
          summary: `Submitted v2 ${componentKey} evaluation (${savedEval.evaluationType})`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: {
              assignmentId: assignment._id,
              componentKey,
              status: 'submitted',
              schemaVersion: 2,
              overallStatus: assignUpdated.overallStatus,
            },
          },
          correlationId,
          session,
        });

        const notificationsToSend = [];
        const activeSupId = getEffectiveSupervisorId(assignUpdated);
        if (activeSupId && toIdString(activeSupId) !== actorId) {
          notificationsToSend.push({
            recipient: activeSupId,
            type: 'eval_submitted',
            title: 'Component Evaluation Submitted',
            message: `A required evaluation component in cycle ${cycle.code || ''} is ready for oversight.`,
            link: `/evaluations/assignments/${assignUpdated._id}`,
            relatedEntity: 'EvaluationAssignment',
            relatedId: assignUpdated._id,
          });
        }
        if (
          assignUpdated.overallStatus === 'ready_for_review' &&
          Array.isArray(assignUpdated.approvalSteps) &&
          assignUpdated.approvalSteps[0]?.assignedApproverIds?.length > 0
        ) {
          for (const appId of assignUpdated.approvalSteps[0].assignedApproverIds) {
            if (toIdString(appId) !== toIdString(assignUpdated.evaluatee)) {
              notificationsToSend.push({
                recipient: appId,
                type: 'eval_submitted',
                title: 'Evaluation Ready for Review',
                message: `Assignment for cycle ${cycle.code || ''} has all required submissions completed.`,
                link: `/evaluations/review`,
                relatedEntity: 'EvaluationAssignment',
                relatedId: assignUpdated._id,
              });
            }
          }
        }

        queuedNotifications = await dispatchNotifications(notificationsToSend, { session });

        return {
          evaluation: savedEval,
          overallStatus: assignUpdated.overallStatus,
          lockVersion: assignUpdated.lockVersion,
        };
      } catch (innerErr) {
        // Non-transactional standalone compensation so failed multi-doc steps leave zero half-submitted state
        if (!session) {
          if (assignUpdated) {
            await EvaluationAssignment.updateOne(
              { _id: assignment._id },
              {
                $set: {
                  raters: prevAssignSnapshot.raters,
                  customGoals: prevAssignSnapshot.customGoals,
                  overallStatus: prevAssignSnapshot.overallStatus,
                  lockVersion: prevAssignSnapshot.lockVersion,
                },
              }
            ).catch(() => {});
          }
          if (evalPersisted && savedEval) {
            if (wasNew) {
              await Evaluation.deleteOne({ _id: savedEval._id }).catch(() => {});
            } else if (prevEvalSnapshot) {
              await Evaluation.updateOne(
                { _id: savedEval._id },
                {
                  $set: {
                    status: prevEvalSnapshot.status,
                    submittedAt: prevEvalSnapshot.submittedAt,
                    lockedAt: prevEvalSnapshot.lockedAt,
                    lockVersion: prevEvalSnapshot.lockVersion,
                  },
                }
              ).catch(() => {});
            }
          }
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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

  const orgCheck = await checkOrgSnapshotManagementScope(actor, assignment.orgSnapshot, {
    effectiveSupervisorId: getEffectiveSupervisorId(assignment),
  });
  if (!orgCheck.ok) return orgCheck;

  if (evaluation.status !== 'submitted') {
    return { ok: false, response: apiError(409, `Evaluation in status "${evaluation.status}" cannot be reviewed`) };
  }
  if (evaluation.lockVersion !== lockVersion) {
    return { ok: false, response: apiError(409, 'Evaluation lockVersion conflict; refresh and retry') };
  }

  const now = new Date();
  const correlationId = getCorrelationId(request);
  const prevEvalSnap = {
    status: evaluation.status,
    reviewedBy: evaluation.reviewedBy || null,
    reviewDate: evaluation.reviewDate || null,
    reviewComments: evaluation.reviewComments || '',
    superseded: evaluation.superseded,
    revisionHistory: (evaluation.revisionHistory || []).map((r) =>
      typeof r.toObject === 'function' ? r.toObject() : { ...r }
    ),
    lockVersion: evaluation.lockVersion,
  };
  const prevAssignSnap = {
    raters: (assignment.raters || []).map((r) => (typeof r.toObject === 'function' ? r.toObject() : { ...r })),
    rejectedEvaluationIds: [...(assignment.rejectedEvaluationIds || [])],
    overallStatus: assignment.overallStatus,
    lockVersion: assignment.lockVersion,
  };

  let auditAction = 'EVALUATION_APPROVED';
  let nextEvalStatus = 'approved';
  let nextSuperseded = evaluation.superseded;
  const nextRevisionHistory = [...prevEvalSnap.revisionHistory];
  const nextRaters = prevAssignSnap.raters.map((r) => ({ ...r }));
  const nextRejectedIds = [...prevAssignSnap.rejectedEvaluationIds];

  if (decision === 'request_revision') {
    auditAction = 'EVALUATION_REVISION_REQUESTED';
    nextEvalStatus = 'revision_requested';
    nextRevisionHistory.push({
      revisionNumber: nextRevisionHistory.length + 1,
      returnedBy: actor._id,
      reason: cleanComments,
      returnedAt: now,
      priorScore: evaluation.overallScore,
    });
    const raterEntry = nextRaters.find(
      (r) =>
        r.componentKey === evaluation.componentKey &&
        toIdString(r.evaluator) === toIdString(evaluation.evaluator)
    );
    if (raterEntry) raterEntry.status = 'in_progress';
  } else if (decision === 'reject') {
    auditAction = 'EVALUATION_REJECTED';
    nextEvalStatus = 'rejected';
    nextSuperseded = true;
    nextRejectedIds.push(evaluation._id);
    const raterEntry = nextRaters.find(
      (r) =>
        r.componentKey === evaluation.componentKey &&
        toIdString(r.evaluator) === toIdString(evaluation.evaluator)
    );
    if (raterEntry) {
      raterEntry.status = 'pending';
      raterEntry.evaluationId = null;
    }
  }

  let queuedNotifications = [];
  try {
    const result = await withTransaction(async (session) => {
      queuedNotifications = [];
      let updatedEval = null;
      let assignUpdated = null;

      try {
        updatedEval = await Evaluation.findOneAndUpdate(
          {
            _id: evaluation._id,
            isActive: true,
            superseded: false,
            status: 'submitted',
            lockVersion,
          },
          {
            $set: {
              reviewedBy: actor._id,
              reviewDate: now,
              reviewComments: cleanComments,
              status: nextEvalStatus,
              superseded: nextSuperseded,
              revisionHistory: nextRevisionHistory,
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );
        if (!updatedEval) {
          throw new WorkflowConflictError(
            409,
            'Evaluation was modified or reviewed concurrently; refresh and retry'
          );
        }

        if (decision !== 'approve') {
          assignUpdated = await EvaluationAssignment.findOneAndUpdate(
            {
              _id: assignment._id,
              isActive: true,
              lockVersion: assignment.lockVersion,
              overallStatus: {
                $nin: ['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'],
              },
            },
            {
              $set: {
                raters: nextRaters,
                rejectedEvaluationIds: nextRejectedIds,
                overallStatus: 'revision_requested',
              },
              $inc: { lockVersion: 1, __v: 1 },
            },
            { new: true, runValidators: true, ...(session ? { session } : {}) }
          );
          if (!assignUpdated) {
            throw new WorkflowConflictError(
              409,
              'Assignment was modified concurrently during review; refresh and retry'
            );
          }
        } else {
          assignUpdated = await EvaluationAssignment.findOneAndUpdate(
            {
              _id: assignment._id,
              isActive: true,
              lockVersion: assignment.lockVersion,
            },
            {
              $inc: { lockVersion: 1, __v: 1 },
            },
            { new: true, ...(session ? { session } : {}) }
          );
          if (!assignUpdated) {
            throw new WorkflowConflictError(
              409,
              'Assignment was modified concurrently during review; refresh and retry'
            );
          }
        }

        await recordAudit({
          actor,
          action: auditAction,
          targetEntity: 'Evaluation',
          targetId: updatedEval._id,
          summary: `Component evaluation ${decision}: ${updatedEval.componentKey}`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: { decision, status: updatedEval.status, superseded: updatedEval.superseded },
          },
          correlationId,
          session,
        });

        if (decision !== 'approve') {
          queuedNotifications = await dispatchNotifications(
            [
              {
                recipient: updatedEval.evaluator,
                type: 'revision_requested',
                title: 'Evaluation Revision Requested',
                message:
                  'An evaluation component you submitted has been returned for revision or resubmission.',
                link: `/evaluations/assignments/${assignment._id}`,
                relatedEntity: 'EvaluationAssignment',
                relatedId: assignment._id,
              },
            ],
            { session }
          );
        }

        return updatedEval;
      } catch (innerErr) {
        if (!session) {
          if (assignUpdated) {
            await EvaluationAssignment.updateOne(
              { _id: assignment._id },
              {
                $set: {
                  raters: prevAssignSnap.raters,
                  rejectedEvaluationIds: prevAssignSnap.rejectedEvaluationIds,
                  overallStatus: prevAssignSnap.overallStatus,
                  lockVersion: prevAssignSnap.lockVersion,
                },
              }
            ).catch(() => {});
          }
          if (updatedEval) {
            await Evaluation.updateOne(
              { _id: evaluation._id },
              { $set: prevEvalSnap }
            ).catch(() => {});
          }
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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

  if (!SUPPORTED_APPROVAL_RELATIONSHIPS.has(scopeCheck.relationship)) {
    return {
      ok: false,
      response: apiError(403, 'Unsupported organizational relationship for approval step'),
    };
  }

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

  // Enforce designated step authority using strictly emitted relationships from lib/authz.js (F-04D-04)
  const assignedList = (targetStep.assignedApproverIds || []).map((id) => toIdString(id));
  const isDelegated = targetStep.delegatedTo && toIdString(targetStep.delegatedTo) === actorId;
  if (targetStep.approverRule === 'hr_admin' && actor.role !== 'admin' && !isDelegated) {
    return { ok: false, response: apiError(403, 'This approval step requires HR administrator authority') };
  }
  if (
    assignedList.length > 0 &&
    !assignedList.includes(actorId) &&
    !isDelegated &&
    actor.role !== 'admin'
  ) {
    return { ok: false, response: apiError(403, 'You are not designated as an approver for this step') };
  }
  if (
    assignedList.length === 0 &&
    ['unit_manager', 'parent_unit_manager'].includes(targetStep.approverRule) &&
    !['admin', 'department_manager'].includes(scopeCheck.relationship) &&
    !isDelegated
  ) {
    return { ok: false, response: apiError(403, 'Unit manager authority is required for this approval step') };
  }

  const correlationId = getCorrelationId(request);
  const now = new Date();

  const evalsToUpdate = await Evaluation.find({
    schemaVersion: 2,
    evaluationAssignment: assignment._id,
    status: decision === 'approve' ? 'submitted' : { $in: ['submitted', 'approved'] },
    isActive: true,
    superseded: false,
  }).lean();

  const prevAssignSnap = {
    approvalSteps: (assignment.approvalSteps || []).map((s) =>
      typeof s.toObject === 'function' ? s.toObject() : { ...s }
    ),
    raters: (assignment.raters || []).map((r) => (typeof r.toObject === 'function' ? r.toObject() : { ...r })),
    rejectedEvaluationIds: [...(assignment.rejectedEvaluationIds || [])],
    overallStatus: assignment.overallStatus,
    lockVersion: assignment.lockVersion,
  };

  const nextSteps = prevAssignSnap.approvalSteps.map((s) =>
    s.stepOrder === stepOrder
      ? {
          ...s,
          decision: decision === 'approve' ? 'approved' : decision,
          actor: actor._id,
          comments: cleanComments,
          decidedAt: now,
        }
      : { ...s }
  );
  const nextRaters = prevAssignSnap.raters.map((r) => ({ ...r }));
  const nextRejectedIds = [...prevAssignSnap.rejectedEvaluationIds];
  const notificationsToSend = [];
  const returnSet = new Set(Array.isArray(returnComponentKeys) ? returnComponentKeys : []);
  const evalUpdatesToApply = [];

  let nextOverallStatus;
  if (decision === 'approve') {
    const allApproved = nextSteps.every((s) => s.decision === 'approved');
    nextOverallStatus = allApproved ? 'approved' : 'under_review';
    if (allApproved) {
      for (const ev of evalsToUpdate) {
        evalUpdatesToApply.push({
          ev,
          setFields: {
            status: 'approved',
            reviewedBy: actor._id,
            reviewDate: now,
          },
        });
      }
    } else {
      const nextStep = [...nextSteps]
        .sort((a, b) => a.stepOrder - b.stepOrder)
        .find((s) => s.decision === 'pending');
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
    nextOverallStatus = 'revision_requested';
    for (const ev of evalsToUpdate) {
      if (returnSet.size > 0 && !returnSet.has(ev.componentKey)) continue;
      if (decision === 'reject') {
        nextRejectedIds.push(ev._id);
        const rater = nextRaters.find(
          (r) =>
            r.componentKey === ev.componentKey &&
            toIdString(r.evaluator) === toIdString(ev.evaluator)
        );
        if (rater) {
          rater.status = 'pending';
          rater.evaluationId = null;
        }
        evalUpdatesToApply.push({
          ev,
          setFields: { status: 'rejected', superseded: true },
        });
      } else {
        const nextHistory = [
          ...(ev.revisionHistory || []),
          {
            revisionNumber: (ev.revisionHistory?.length || 0) + 1,
            returnedBy: actor._id,
            reason: cleanComments,
            returnedAt: now,
            priorScore: ev.overallScore,
          },
        ];
        const rater = nextRaters.find(
          (r) =>
            r.componentKey === ev.componentKey &&
            toIdString(r.evaluator) === toIdString(ev.evaluator)
        );
        if (rater) rater.status = 'in_progress';
        evalUpdatesToApply.push({
          ev,
          setFields: { status: 'revision_requested', revisionHistory: nextHistory },
        });
      }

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

  let queuedNotifications = [];
  try {
    const updated = await withTransaction(async (session) => {
      queuedNotifications = [];
      let updatedAssign = null;
      const updatedChildSnapshots = [];

      try {
        updatedAssign = await EvaluationAssignment.findOneAndUpdate(
          {
            _id: assignment._id,
            isActive: true,
            lockVersion,
            overallStatus: { $in: ['ready_for_review', 'under_review'] },
            approvalSteps: { $elemMatch: { stepOrder, decision: 'pending' } },
          },
          {
            $set: {
              approvalSteps: nextSteps,
              raters: nextRaters,
              rejectedEvaluationIds: nextRejectedIds,
              overallStatus: nextOverallStatus,
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!updatedAssign) {
          throw new WorkflowConflictError(
            409,
            'Assignment lockVersion conflict or step already decided concurrently; refresh and retry'
          );
        }

        for (const item of evalUpdatesToApply) {
          const evRes = await Evaluation.findOneAndUpdate(
            {
              _id: item.ev._id,
              isActive: true,
              superseded: false,
              status: item.ev.status,
              lockVersion: item.ev.lockVersion ?? 0,
            },
            {
              $set: item.setFields,
              $inc: { lockVersion: 1, __v: 1 },
            },
            { new: true, runValidators: true, ...(session ? { session } : {}) }
          );
          if (!evRes) {
            throw new WorkflowConflictError(
              409,
              `Concurrent modification detected on child evaluation "${item.ev.componentKey}"`
            );
          }
          updatedChildSnapshots.push(item.ev);
        }

        await recordAudit({
          actor,
          action: 'EVALUATION_APPROVAL_STEP_DECIDED',
          targetEntity: 'EvaluationAssignment',
          targetId: updatedAssign._id,
          summary: `Approval step ${stepOrder} decided: ${decision}`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: { stepOrder, decision, overallStatus: updatedAssign.overallStatus },
          },
          correlationId,
          session,
        });

        queuedNotifications = await dispatchNotifications(notificationsToSend, { session });
        return updatedAssign;
      } catch (innerErr) {
        if (!session) {
          for (const prevEv of updatedChildSnapshots) {
            await Evaluation.updateOne(
              { _id: prevEv._id },
              {
                $set: {
                  status: prevEv.status,
                  superseded: prevEv.superseded,
                  reviewedBy: prevEv.reviewedBy || null,
                  reviewDate: prevEv.reviewDate || null,
                  revisionHistory: prevEv.revisionHistory || [],
                  lockVersion: prevEv.lockVersion ?? 0,
                },
              }
            ).catch(() => {});
          }
          if (updatedAssign) {
            await EvaluationAssignment.updateOne(
              { _id: assignment._id },
              { $set: prevAssignSnap }
            ).catch(() => {});
          }
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: updated };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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

  if (!SUPPORTED_APPROVAL_RELATIONSHIPS.has(scopeCheck.relationship)) {
    return {
      ok: false,
      response: apiError(403, 'Unsupported organizational relationship for finalization'),
    };
  }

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

  const hasSteps = Array.isArray(assignment.approvalSteps) && assignment.approvalSteps.length > 0;
  if (hasSteps) {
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
  }).lean();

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

  const correlationId = getCorrelationId(request);
  const cleanComments = sanitizeString(String(comments || ''), 1500);
  const prevAssignSnap = {
    finalScoreSummary: assignment.finalScoreSummary
      ? typeof assignment.finalScoreSummary.toObject === 'function'
        ? assignment.finalScoreSummary.toObject()
        : { ...assignment.finalScoreSummary }
      : null,
    overallStatus: assignment.overallStatus,
    customGoals: (assignment.customGoals || []).map((g) =>
      typeof g.toObject === 'function' ? g.toObject() : { ...g }
    ),
    lockVersion: assignment.lockVersion,
  };
  const nextCustomGoals = prevAssignSnap.customGoals.map((g) =>
    g.status === 'approved' ? { ...g, status: 'locked', lockedAt: now } : g
  );

  let queuedNotifications = [];
  try {
    const finalized = await withTransaction(async (session) => {
      queuedNotifications = [];
      let assignUpdated = null;
      const finalizedChildPrevSnapshots = [];

      try {
        const assignFilter = {
          _id: assignment._id,
          isActive: true,
          lockVersion,
          overallStatus: { $in: ['ready_for_review', 'approved', 'under_review', 'in_progress'] },
        };
        if (hasSteps) {
          assignFilter.approvalSteps = { $not: { $elemMatch: { decision: { $ne: 'approved' } } } };
        }

        assignUpdated = await EvaluationAssignment.findOneAndUpdate(
          assignFilter,
          {
            $set: {
              finalScoreSummary: composite,
              overallStatus: 'finalized',
              customGoals: nextCustomGoals,
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!assignUpdated) {
          throw new WorkflowConflictError(
            409,
            'Assignment was already finalized or modified concurrently; refresh and retry'
          );
        }

        for (const ev of activeEvals) {
          if (['submitted', 'approved'].includes(ev.status)) {
            const setFields = {
              status: 'finalized',
              lockedAt: now,
              reviewedBy: ev.reviewedBy || actor._id,
              reviewDate: ev.reviewDate || now,
            };
            if (cleanComments) setFields.reviewComments = cleanComments;

            const updatedEv = await Evaluation.findOneAndUpdate(
              {
                _id: ev._id,
                isActive: true,
                superseded: false,
                status: ev.status,
                lockVersion: ev.lockVersion ?? 0,
              },
              {
                $set: setFields,
                $inc: { lockVersion: 1, __v: 1 },
              },
              { new: true, runValidators: true, ...(session ? { session } : {}) }
            );
            if (!updatedEv) {
              throw new WorkflowConflictError(
                409,
                `Concurrent modification on evaluation "${ev.componentKey}" during finalization`
              );
            }
            finalizedChildPrevSnapshots.push(ev);
          }
        }

        await recordAudit({
          actor,
          action: 'EVALUATION_FINALIZED',
          targetEntity: 'EvaluationAssignment',
          targetId: assignUpdated._id,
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

        queuedNotifications = await dispatchNotifications(
          [
            {
              recipient: assignUpdated.evaluatee,
              type: 'eval_finalized',
              title: 'Evaluation Finalized & Released',
              message:
                'Your evaluation for the active cycle has been finalized and is available for review and acknowledgment.',
              link: `/evaluations/assignments/${assignUpdated._id}`,
              relatedEntity: 'EvaluationAssignment',
              relatedId: assignUpdated._id,
            },
          ],
          { session }
        );

        return assignUpdated;
      } catch (innerErr) {
        if (!session) {
          for (const prevEv of finalizedChildPrevSnapshots) {
            await Evaluation.updateOne(
              { _id: prevEv._id },
              {
                $set: {
                  status: prevEv.status,
                  lockedAt: prevEv.lockedAt || null,
                  reviewedBy: prevEv.reviewedBy || null,
                  reviewDate: prevEv.reviewDate || null,
                  reviewComments: prevEv.reviewComments || '',
                  lockVersion: prevEv.lockVersion ?? 0,
                },
              }
            ).catch(() => {});
          }
          if (assignUpdated) {
            await EvaluationAssignment.updateOne(
              { _id: assignment._id },
              { $set: prevAssignSnap }
            ).catch(() => {});
          }
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: finalized };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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

  const prevEffectiveSupervisor = getEffectiveSupervisorId(assignment);
  const beforeState = {
    overallStatus: assignment.overallStatus,
    supervisor: toIdString(prevEffectiveSupervisor),
  };

  const now = new Date();
  const nextRaters = (assignment.raters || []).map((r) =>
    typeof r.toObject === 'function' ? r.toObject() : { ...r }
  );
  const nextSteps = (assignment.approvalSteps || []).map((s) =>
    typeof s.toObject === 'function' ? s.toObject() : { ...s }
  );
  let nextOverallStatus = assignment.overallStatus;
  let nextSupervisorOverride = assignment.supervisorOverride
    ? typeof assignment.supervisorOverride.toObject === 'function'
      ? assignment.supervisorOverride.toObject()
      : { ...assignment.supervisorOverride }
    : null;
  let previousTargetId = null;

  const notificationsToSend = [];
  if (action === 'exempt_assignment') {
    nextOverallStatus = 'exempt';
  } else if (action === 'exempt_component') {
    if (!componentKey) return { ok: false, response: apiError(400, 'componentKey is required') };
    const matched = nextRaters.filter((r) => r.componentKey === componentKey);
    if (matched.length === 0) return { ok: false, response: apiError(404, 'Component raters not found') };
    for (const r of matched) {
      r.status = 'exempt';
    }
    if (allRequiredComponentsCompletedFrom(assignment.templateSnapshot, nextRaters)) {
      nextOverallStatus = 'ready_for_review';
    }
  } else if (action === 'extend_deadline') {
    const due = new Date(extendedDueAt);
    if (!extendedDueAt || Number.isNaN(due.getTime())) {
      return { ok: false, response: apiError(422, 'Valid extendedDueAt date is required') };
    }
    for (const r of nextRaters) {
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
    const targetUser = await User.findById(targetUserId)
      .select('role department team isActive approvalStatus')
      .lean();
    if (!targetUser || !targetUser.isActive || targetUser.approvalStatus !== 'approved') {
      return { ok: false, response: apiError(422, 'Target user must be active and approved') };
    }

    const targetScope = await checkOrgSnapshotManagementScope(targetUser, assignment.orgSnapshot, {
      effectiveSupervisorId: prevEffectiveSupervisor,
    });

    if (action === 'reassign_supervisor') {
      const hasSupervisoryAuthority =
        targetUser.role === 'admin' ||
        targetScope.ok ||
        (targetUser.role === 'team-leader' && userUnitMatchesSnapshot(targetUser, assignment.orgSnapshot));

      if (!hasSupervisoryAuthority) {
        return {
          ok: false,
          response: apiError(
            422,
            'Target supervisor lacks current organizational authority for this assignment unit'
          ),
        };
      }

      previousTargetId = prevEffectiveSupervisor;
      // Preserve frozen orgSnapshot.supervisor immutably; track override in supervisorOverride (F-04D-04)
      nextSupervisorOverride = {
        supervisor: targetUserId,
        previousSupervisor: prevEffectiveSupervisor,
        overriddenBy: actor._id,
        overriddenAt: now,
        reason: cleanReason,
      };
      for (const r of nextRaters) {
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
      if (hasAnyComponentEvaluatorConflict(assignment, toIdString(targetUserId))) {
        return {
          ok: false,
          response: apiError(
            403,
            'Separation of duties: component evaluators cannot be reassigned as approvers on the same dossier'
          ),
        };
      }
      const step = nextSteps.find((s) => s.stepOrder === stepOrder);
      if (!step) return { ok: false, response: apiError(404, 'Target approval stepOrder not found') };
      if (step.decision !== 'pending') {
        return { ok: false, response: apiError(409, 'Completed approval step cannot be reassigned') };
      }

      if (step.approverRule === 'hr_admin' && targetUser.role !== 'admin') {
        return {
          ok: false,
          response: apiError(422, 'Target approver for hr_admin step must hold administrator authority'),
        };
      }
      if (
        ['unit_manager', 'parent_unit_manager', 'supervisor'].includes(step.approverRule) &&
        targetUser.role !== 'admin' &&
        !targetScope.ok
      ) {
        return {
          ok: false,
          response: apiError(
            422,
            'Target approver lacks organizational unit authority for this assignment'
          ),
        };
      }

      previousTargetId = step.delegatedTo || null;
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

  const correlationId = getCorrelationId(request);
  const historyEntry = {
    action,
    componentKey: componentKey || null,
    stepOrder: stepOrder || null,
    previousTargetId,
    newTargetId: targetUserId || null,
    reason: cleanReason,
    actor: actor._id,
    appliedAt: now,
  };

  let queuedNotifications = [];
  try {
    const saved = await withTransaction(async (session) => {
      queuedNotifications = [];
      const updatedAssign = await EvaluationAssignment.findOneAndUpdate(
        {
          _id: assignment._id,
          isActive: true,
          lockVersion,
          overallStatus: { $nin: ['finalized', 'appealed', 'appeal_resolved'] },
        },
        {
          $set: {
            overallStatus: nextOverallStatus,
            raters: nextRaters,
            approvalSteps: nextSteps,
            supervisorOverride: nextSupervisorOverride,
          },
          $push: { overrideHistory: historyEntry },
          $inc: { lockVersion: 1, __v: 1 },
        },
        { new: true, runValidators: true, ...(session ? { session } : {}) }
      );

      if (!updatedAssign) {
        throw new WorkflowConflictError(
          409,
          'Assignment was finalized or modified concurrently; refresh and retry'
        );
      }

      await recordAudit({
        actor,
        action: 'EVALUATION_OVERRIDE_APPLIED',
        targetEntity: 'EvaluationAssignment',
        targetId: updatedAssign._id,
        summary: `Administrative override applied: ${action}`,
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          before: beforeState,
          after: {
            action,
            componentKey: componentKey || null,
            stepOrder: stepOrder || null,
            targetUserId: targetUserId || null,
            overallStatus: updatedAssign.overallStatus,
            reason: cleanReason,
          },
        },
        correlationId,
        session,
      });

      queuedNotifications = await dispatchNotifications(notificationsToSend, { session });
      return updatedAssign;
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: saved };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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
  const correlationId = getCorrelationId(request);
  const activeSupId = getEffectiveSupervisorId(assignment);

  let queuedNotifications = [];
  try {
    const saved = await withTransaction(async (session) => {
      queuedNotifications = [];
      const updatedAssign = await EvaluationAssignment.findOneAndUpdate(
        {
          _id: assignment._id,
          isActive: true,
          lockVersion,
          overallStatus: { $in: ['finalized', 'appealed', 'appeal_resolved'] },
          'evaluateeAcknowledgment.acknowledged': { $ne: true },
        },
        {
          $set: {
            evaluateeAcknowledgment: {
              acknowledged: true,
              acknowledgedAt: now,
              comments: cleanComments,
            },
          },
          $inc: { lockVersion: 1, __v: 1 },
        },
        { new: true, runValidators: true, ...(session ? { session } : {}) }
      );

      if (!updatedAssign) {
        throw new WorkflowConflictError(
          409,
          'Evaluation has already been acknowledged or was modified concurrently'
        );
      }

      await recordAudit({
        actor,
        action: 'EVALUATION_ACKNOWLEDGED',
        targetEntity: 'EvaluationAssignment',
        targetId: updatedAssign._id,
        summary: 'Evaluatee acknowledged finalized evaluation',
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          after: { acknowledged: true, acknowledgedAt: now },
        },
        correlationId,
        session,
      });

      if (activeSupId) {
        queuedNotifications = await dispatchNotifications(
          [
            {
              recipient: activeSupId,
              type: 'eval_acknowledged',
              title: 'Evaluation Acknowledged',
              message: 'An employee has acknowledged their finalized evaluation result.',
              link: `/evaluations/assignments/${updatedAssign._id}`,
              relatedEntity: 'EvaluationAssignment',
              relatedId: updatedAssign._id,
            },
          ],
          { session }
        );
      }

      return updatedAssign;
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: saved };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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
          !isEvidenceScanApproved(d.scanStatus)
      )
    ) {
      return { ok: false, response: apiError(403, 'Invalid or unauthorized appeal supporting evidence') };
    }
  }

  const now = new Date();
  const originalComposite = assignment.finalScoreSummary?.compositeScore ?? null;
  const originalBand = assignment.finalScoreSummary?.performanceBand ?? null;
  const correlationId = getCorrelationId(request);
  const prevAppealSubdoc = assignment.appeal
    ? typeof assignment.appeal.toObject === 'function'
      ? assignment.appeal.toObject()
      : { ...assignment.appeal }
    : { status: 'none' };
  const prevAssignLock = assignment.lockVersion;

  const nextAppealSubdoc = {
    status: 'submitted',
    reason: cleanReason,
    disputedComponentKeys: cleanDisputedKeys,
    supportingEvidenceIds: evIds,
    submittedAt: now,
    originalCompositeScore: originalComposite,
  };

  let queuedNotifications = [];
  try {
    const saved = await withTransaction(async (session) => {
      queuedNotifications = [];
      let updatedAssign = null;
      let appealSaved = null;

      try {
        updatedAssign = await EvaluationAssignment.findOneAndUpdate(
          {
            _id: assignment._id,
            isActive: true,
            lockVersion,
            overallStatus: 'finalized',
            'appeal.status': { $in: ['none', null] },
          },
          {
            $set: {
              appeal: nextAppealSubdoc,
              overallStatus: 'appealed',
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!updatedAssign) {
          throw new WorkflowConflictError(
            409,
            'Appeal already exists or assignment was modified concurrently; refresh and retry'
          );
        }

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
        appealSaved = await appealDoc.save(session ? { session } : undefined);

        await recordAudit({
          actor,
          action: 'EVALUATION_APPEAL_SUBMITTED',
          targetEntity: 'EvaluationAppeal',
          targetId: appealSaved._id,
          summary: `Submitted post-finalization appeal for assignment`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: {
              assignmentId: updatedAssign._id,
              appealId: appealSaved._id,
              originalCompositeScore: originalComposite,
            },
          },
          correlationId,
          session,
        });

        const appealRecipients = new Set();
        const supId = getEffectiveSupervisorId(assignment);
        if (supId && toIdString(supId) !== toIdString(actor._id)) {
          appealRecipients.add(toIdString(supId));
        }
        if (cycle.appealConfig.adjudicatorRule === 'hr_admin') {
          const hrAdmins = await User.find({ role: 'admin', isActive: true, _id: { $ne: actor._id } })
            .select('_id')
            .lean();
          for (const adm of hrAdmins) appealRecipients.add(toIdString(adm._id));
        }
        if (appealRecipients.size > 0) {
          queuedNotifications = await dispatchNotifications(
            Array.from(appealRecipients).map((recipient) => ({
              recipient,
              type: 'appeal_submitted',
              title: 'Formal Evaluation Appeal Submitted',
              message: `A post-finalization appeal was filed for cycle ${cycle.code || ''}.`,
              link: `/evaluations/assignments/${updatedAssign._id}`,
              relatedEntity: 'EvaluationAppeal',
              relatedId: appealSaved._id,
            })),
            { session }
          );
        }

        return { assignment: updatedAssign, appeal: appealSaved };
      } catch (innerErr) {
        if (!session && updatedAssign) {
          await EvaluationAssignment.updateOne(
            { _id: assignment._id },
            {
              $set: {
                appeal: prevAppealSubdoc,
                overallStatus: 'finalized',
                lockVersion: prevAssignLock,
              },
            }
          ).catch(() => {});
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: saved };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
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

  const scopeCheck = await checkOrgSnapshotManagementScope(actor, assignment.orgSnapshot, {
    effectiveSupervisorId: getEffectiveSupervisorId(assignment),
  });
  if (!scopeCheck.ok) return scopeCheck;

  if (
    cycle.appealConfig.adjudicatorRule === 'unit_manager' &&
    !['admin', 'department_manager'].includes(scopeCheck.relationship)
  ) {
    return {
      ok: false,
      response: apiError(403, 'Appeal adjudication requires organizational unit manager or admin authority'),
    };
  }

  if (cycle.appealConfig.adjudicatorRule === 'parent_unit_manager' && actor.role !== 'admin') {
    const snapDept = toIdString(assignment.orgSnapshot?.department);
    const deptDoc = snapDept ? await Department.findById(snapDept).select('parentUnit').lean() : null;
    const parentId = toIdString(deptDoc?.parentUnit);
    const ancestors = (assignment.orgSnapshot?.departmentAncestors || []).map((id) => toIdString(id));
    const managedDepts = (scopeCheck.scope?.managedDepartmentIds || []).map((id) => toIdString(id));
    const isParentMgr = Boolean(
      (parentId && managedDepts.includes(parentId)) ||
        ancestors.some((ancId) => ancId !== snapDept && managedDepts.includes(ancId))
    );
    if (!isParentMgr) {
      return {
        ok: false,
        response: apiError(403, 'Appeal adjudication requires parent organizational unit manager or admin authority'),
      };
    }
  }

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
  }).lean();
  if (!appealDoc) {
    return { ok: false, response: apiError(404, 'EvaluationAppeal record not found') };
  }
  if (!['submitted', 'under_review'].includes(appealDoc.status)) {
    return { ok: false, response: apiError(409, 'EvaluationAppeal has already been resolved') };
  }

  const now = new Date();
  const correlationId = getCorrelationId(request);
  const prevAppealSubdoc = assignment.appeal
    ? typeof assignment.appeal.toObject === 'function'
      ? assignment.appeal.toObject()
      : { ...assignment.appeal }
    : { status: 'submitted' };
  const prevAssignLock = assignment.lockVersion;

  let queuedNotifications = [];
  try {
    const saved = await withTransaction(async (session) => {
      queuedNotifications = [];
      let updatedAssign = null;
      let updatedAppeal = null;

      try {
        updatedAssign = await EvaluationAssignment.findOneAndUpdate(
          {
            _id: assignment._id,
            isActive: true,
            overallStatus: 'appealed',
            lockVersion,
          },
          {
            $set: {
              'appeal.status': decision,
              'appeal.resolvedBy': actor._id,
              'appeal.resolutionNotes': cleanNotes,
              'appeal.adjustedCompositeScore': nextAdjScore,
              'appeal.resolvedAt': now,
              overallStatus: 'appeal_resolved',
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!updatedAssign) {
          throw new WorkflowConflictError(
            409,
            'Assignment appeal was resolved or modified concurrently; refresh and retry'
          );
        }

        updatedAppeal = await EvaluationAppeal.findOneAndUpdate(
          {
            _id: appealDoc._id,
            evaluationAssignment: assignment._id,
            isActive: true,
            status: { $in: ['submitted', 'under_review'] },
            lockVersion: appealDoc.lockVersion ?? 0,
          },
          {
            $set: {
              status: decision,
              resolvedBy: actor._id,
              resolutionNotes: cleanNotes,
              adjustedCompositeScore: nextAdjScore,
              adjustedPerformanceBand: nextAdjBand,
              resolvedAt: now,
            },
            $inc: { lockVersion: 1, __v: 1 },
          },
          { new: true, runValidators: true, ...(session ? { session } : {}) }
        );

        if (!updatedAppeal) {
          throw new WorkflowConflictError(
            409,
            'EvaluationAppeal lockVersion conflict or already resolved concurrently'
          );
        }

        await recordAudit({
          actor,
          action: 'EVALUATION_APPEAL_RESOLVED',
          targetEntity: 'EvaluationAppeal',
          targetId: updatedAppeal._id,
          summary: `Appeal resolved as ${decision}`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: {
              assignmentId: updatedAssign._id,
              decision,
              originalCompositeScore: updatedAppeal.originalCompositeScore,
              adjustedCompositeScore: nextAdjScore,
            },
          },
          correlationId,
          session,
        });

        queuedNotifications = await dispatchNotifications(
          [
            {
              recipient: updatedAssign.evaluatee,
              type: 'appeal_resolved',
              title: 'Evaluation Appeal Resolved',
              message: `Your evaluation appeal has been resolved (${decision}).`,
              link: `/evaluations/assignments/${updatedAssign._id}`,
              relatedEntity: 'EvaluationAssignment',
              relatedId: updatedAssign._id,
            },
          ],
          { session }
        );

        return { assignment: updatedAssign, appeal: updatedAppeal };
      } catch (innerErr) {
        if (!session && updatedAssign && !updatedAppeal) {
          await EvaluationAssignment.updateOne(
            { _id: assignment._id },
            {
              $set: {
                appeal: prevAppealSubdoc,
                overallStatus: 'appealed',
                lockVersion: prevAssignLock,
              },
            }
          ).catch(() => {});
        }
        throw innerErr;
      }
    });

    await flushQueuedNotificationEmails(queuedNotifications);
    return { ok: true, data: saved };
  } catch (err) {
    if (err instanceof WorkflowConflictError) {
      return { ok: false, response: apiError(err.status, err.message, err.details) };
    }
    throw err;
  }
}
