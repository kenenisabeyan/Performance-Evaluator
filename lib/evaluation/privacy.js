import mongoose from 'mongoose';
import { toIdString } from '@/lib/authz';
import { isEvidenceScanApproved } from '@/lib/storage/evidenceStorage';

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

/**
 * Unified private evidence visibility matrix (F-04D-01 / DEC-03 / THREAT-08):
 * 1. admin -> may list and download all active assignment evidence.
 * 2. evaluatee -> may ONLY list/download evidence uploaded by themselves (even if also assigned elsewhere).
 * 3. supervisor / delegated unit manager (mgmtScope.ok && !isEvaluatee) -> may list/download for oversight,
 *    with peer-uploaded `uploadedBy` masked to null whenever `peerAnonymity !== 'open'`.
 * 4. assigned rater without management scope -> may ONLY list/download evidence uploaded by themselves.
 * 5. all others -> denied (`403`).
 */
export function filterAndRedactEvidenceForActor({
  evidenceDocs = [],
  assignment,
  actor,
  mgmtScope = { ok: false },
  visibilityPolicy = {},
}) {
  const actorId = toIdString(actor?._id || actor?.id);
  const isAdmin = actor?.role === 'admin';
  const evaluateeId = toIdString(assignment?.evaluatee?._id || assignment?.evaluatee);
  const isEvaluatee = Boolean(actorId && evaluateeId && actorId === evaluateeId);
  const canManageUnit = Boolean(mgmtScope?.ok && !isEvaluatee);
  const peerAnonymity = visibilityPolicy?.peerAnonymity || 'anonymous';

  const peerEvaluatorIds = new Set(
    (assignment?.raters || [])
      .filter((r) => r.evaluationType === 'peer')
      .map((r) => toIdString(r.evaluator?._id || r.evaluator))
      .filter(Boolean)
  );

  let visibleDocs;
  if (isAdmin) {
    visibleDocs = evidenceDocs;
  } else if (isEvaluatee || !canManageUnit) {
    // Evaluatees and non-manager raters (including peer raters) only see their own uploads
    visibleDocs = evidenceDocs.filter((ev) => toIdString(ev.uploadedBy) === actorId);
  } else {
    // Prevent unscanned, scan_failed, quarantined, rejected, or prod dev-bypassed attachments
    // from surfacing to evaluators or managers
    visibleDocs = evidenceDocs.filter(
      (ev) => toIdString(ev.uploadedBy) === actorId || isEvidenceScanApproved(ev.scanStatus)
    );
  }

  return visibleDocs.map((ev) => {
    const uploaderId = toIdString(ev.uploadedBy);
    const shouldMaskPeerUploader =
      !isAdmin &&
      peerAnonymity !== 'open' &&
      uploaderId !== actorId &&
      peerEvaluatorIds.has(uploaderId);

    return {
      _id: ev._id,
      cycle: ev.cycle,
      evaluationAssignment: ev.evaluationAssignment,
      evaluation: ev.evaluation,
      criterionKey: ev.criterionKey,
      uploadedBy: shouldMaskPeerUploader ? null : ev.uploadedBy,
      originalName: ev.originalName,
      mimeType: ev.mimeType,
      sizeBytes: ev.sizeBytes,
      sha256: ev.sha256,
      scanStatus: ev.scanStatus,
      scanEngine: ev.scanEngine,
      createdAt: ev.createdAt,
    };
  });
}

export function canActorAccessEvidenceBinary({ evidence, actor, assignment, mgmtScope = { ok: false } }) {
  const actorId = toIdString(actor?._id || actor?.id);
  const isAdmin = actor?.role === 'admin';
  const isUploader = Boolean(actorId && toIdString(evidence?.uploadedBy) === actorId);
  const evaluateeId = toIdString(assignment?.evaluatee?._id || assignment?.evaluatee);
  const isEvaluatee = Boolean(actorId && evaluateeId && actorId === evaluateeId);

  if (isAdmin || isUploader) {
    return { allowed: true };
  }
  if (isEvaluatee) {
    return {
      allowed: false,
      reason: 'Evaluatees cannot access evidence uploaded by other raters',
    };
  }
  if (mgmtScope?.ok) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Access denied to this evaluation evidence attachment',
  };
}
