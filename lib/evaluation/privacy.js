import mongoose from 'mongoose';
import { toIdString } from '@/lib/authz';

/**
 * Shared server-side privacy and anonymity projection helpers (COR-07, COR-08, DEC-03).
 * Distinguishes Authorization, Confidentiality, Anonymity, and Threshold Suppression.
 */

const UNRELEASED_STATUSES = new Set([
  'draft',
  'submitted',
  'reviewed',
  'under_review',
  'revision_requested',
  'rejected',
]);

export function sanitizeAuditContext(orgSnapshot, cycleId = null) {
  if (!orgSnapshot) return { cycle: cycleId || null };
  return {
    cycle: cycleId || null,
    department: orgSnapshot.department || null,
    team: orgSnapshot.team || null,
    employeeCategory: orgSnapshot.employeeCategory || null,
  };
}

/**
 * Redacts a single Evaluation document (v1 or v2) for a non-admin requesting actor.
 */
export function redactEvaluationForActor(evaluationDoc, actor, visibilityPolicy = {}) {
  const obj =
    typeof evaluationDoc?.toObject === 'function'
      ? evaluationDoc.toObject()
      : { ...evaluationDoc };

  const actorId = toIdString(actor?._id || actor?.id);
  const evaluatorId = toIdString(obj.evaluator?._id || obj.evaluator);
  const evaluateeId = toIdString(obj.evaluatee?._id || obj.evaluatee);
  const isActorAdmin = actor?.role === 'admin';
  const isActorEvaluatee = Boolean(actorId && evaluateeId && actorId === evaluateeId);
  const isActorEvaluator = Boolean(actorId && evaluatorId && actorId === evaluatorId);

  if (isActorAdmin) {
    return obj;
  }

  // Evaluatee privacy & confidentiality controls (never expose drafts, rejected, or peer identity)
  if (isActorEvaluatee && !isActorEvaluator) {
    if (obj.evaluationType === 'peer') {
      const peerAnonymity = visibilityPolicy?.peerAnonymity || 'anonymous';
      if (peerAnonymity !== 'open') {
        obj.evaluator = null;
        // Prevent correlation via timestamps or peer-uploaded evidence metadata (COR-07)
        delete obj.submittedAt;
        delete obj.createdAt;
        delete obj.updatedAt;
        delete obj.lockedAt;
        if (Array.isArray(obj.criteria)) {
          obj.criteria = obj.criteria.map((c) => {
            const copy = { ...c };
            delete copy.evidenceIds;
            delete copy.evidence;
            return copy;
          });
        }
      }
    }
  }

  return obj;
}

/**
 * Redacts an EvaluationAssignment dossier according to caller relationship and cycle visibilityPolicy.
 */
export function redactAssignmentForActor(
  assignmentDoc,
  actor,
  visibilityPolicy = {},
  { callerSubmittedSupervisorEval = false } = {}
) {
  const obj =
    typeof assignmentDoc?.toObject === 'function'
      ? assignmentDoc.toObject()
      : { ...assignmentDoc };

  const actorId = toIdString(actor?._id || actor?.id);
  const evaluateeId = toIdString(obj.evaluatee?._id || obj.evaluatee);
  const isAdmin = actor?.role === 'admin';
  const isEvaluatee = Boolean(actorId && evaluateeId && actorId === evaluateeId);

  if (isAdmin) {
    return obj;
  }

  const peerAnonymity = visibilityPolicy?.peerAnonymity || 'anonymous';
  const releaseOn = visibilityPolicy?.releaseDetailsToEvaluateeOn || 'finalized';
  const minPeersForAggregate = visibilityPolicy?.minPeersForAggregate ?? null;
  const blindSupervisor = visibilityPolicy?.blindSupervisorUntilSelfSubmitted !== false;

  if (isEvaluatee) {
    const isReleased =
      releaseOn === 'approved'
        ? ['approved', 'finalized', 'appealed', 'appeal_resolved'].includes(obj.overallStatus)
        : ['finalized', 'appealed', 'appeal_resolved'].includes(obj.overallStatus);

    if (Array.isArray(obj.raters)) {
      obj.raters = obj.raters.map((r) => {
        if (r.evaluationType === 'peer' && peerAnonymity !== 'open') {
          return {
            componentKey: r.componentKey,
            evaluationType: r.evaluationType,
            status: r.status,
            evaluator: null,
            evaluationId: null,
          };
        }
        return r;
      });
    }

    if (!isReleased) {
      obj.finalScoreSummary = null;
      obj.approvalSteps = [];
    } else if (
      minPeersForAggregate !== null &&
      minPeersForAggregate > 0 &&
      obj.finalScoreSummary &&
      Array.isArray(obj.finalScoreSummary.componentScores)
    ) {
      obj.finalScoreSummary.componentScores = obj.finalScoreSummary.componentScores.map((cs) => {
        const compDef = (obj.templateSnapshot?.components || []).find(
          (c) => c.componentKey === cs.componentKey
        );
        if (compDef?.evaluationType === 'peer' && cs.count < minPeersForAggregate) {
          return {
            ...cs,
            rawAverage: null,
            normalizedScore: null,
            weightedContribution: null,
            includedEvaluationIds: [],
            status: 'suppressed_below_threshold',
          };
        }
        return { ...cs, includedEvaluationIds: [] };
      });
    } else if (obj.finalScoreSummary && Array.isArray(obj.finalScoreSummary.componentScores)) {
      obj.finalScoreSummary.componentScores = obj.finalScoreSummary.componentScores.map((cs) => ({
        ...cs,
        includedEvaluationIds: [],
      }));
    }
  } else {
    // Non-evaluatee viewer (e.g., supervisor / unit manager)
    if (peerAnonymity === 'anonymous' && Array.isArray(obj.raters)) {
      obj.raters = obj.raters.map((r) => {
        if (r.evaluationType === 'peer') {
          return {
            componentKey: r.componentKey,
            evaluationType: r.evaluationType,
            status: r.status,
            evaluator: null,
          };
        }
        return r;
      });
    }

    if (blindSupervisor && !callerSubmittedSupervisorEval) {
      obj.blindSelfEvaluationMasked = true;
    }
  }

  return obj;
}

export function canEvaluateeViewEvaluationStatus(evaluationDoc, visibilityPolicy = {}) {
  const releaseOn = visibilityPolicy?.releaseDetailsToEvaluateeOn || 'finalized';
  if (releaseOn === 'approved') {
    return ['approved', 'finalized'].includes(evaluationDoc.status);
  }
  return evaluationDoc.status === 'finalized';
}

export function isUnreleasedStatus(status) {
  return UNRELEASED_STATUSES.has(status);
}

export function buildPaginationMeta(page, limit, total) {
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
  };
}

export function parsePaginationParams(searchParams, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const rawPage = parseInt(searchParams.get('page') || '1', 10);
  const rawLimit = parseInt(searchParams.get('limit') || String(defaultLimit), 10);
  const page = Number.isFinite(rawPage) ? Math.max(rawPage, 1) : 1;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), maxLimit)
    : defaultLimit;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

export function isLiveDbConnected() {
  return mongoose.connection?.readyState === 1;
}
