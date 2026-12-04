import { NextResponse } from 'next/server';
import connectDB, { withTransaction } from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import {
  scoreComponentSubmission,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';

/**
 * Idempotent Version 2 draft upsert endpoint (Phase 04B COR-02, COR-10).
 * Bypasses legacy pre('save') math and stores scored preview via scoringEngine.
 */
export async function POST(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const {
      assignmentId,
      componentKey,
      lockVersion,
      criteriaResponses = [],
      strengths = [],
      areasForImprovement = [],
      recommendations = [],
    } = body || {};

    if (!isValidObjectId(String(assignmentId || '')) || !componentKey) {
      return apiError(400, 'Valid assignmentId and componentKey are required');
    }
    if (!Array.isArray(criteriaResponses)) {
      return apiError(422, 'criteriaResponses must be an array');
    }

    await connectDB();

    const assignment = await EvaluationAssignment.findById(assignmentId);
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const cycle = await EvaluationCycle.findById(assignment.cycle).lean();
    if (!cycle || !cycle.isActive || cycle.status !== 'active') {
      return apiError(409, 'EvaluationCycle is not active for draft edits');
    }

    const actorId = toIdString(auth.user._id);
    const assignedRater = (assignment.raters || []).find(
      (r) =>
        r.componentKey === componentKey &&
        toIdString(r.evaluator) === actorId &&
        r.status !== 'exempt'
    );

    if (!assignedRater) {
      return apiError(403, 'You are not an assigned active rater for this component');
    }

    if (['approved', 'finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus)) {
      return apiError(409, 'Assignment is locked and cannot accept evaluation drafts');
    }

    let existing = await Evaluation.findOne({
      schemaVersion: 2,
      cycle: assignment.cycle,
      evaluationAssignment: assignment._id,
      evaluator: auth.user._id,
      componentKey,
      isActive: true,
      superseded: false,
    });

    if (existing && !['draft', 'revision_requested'].includes(existing.status)) {
      return apiError(409, `Evaluation in status "${existing.status}" cannot be modified via save-draft`);
    }

    if (existing && lockVersion !== undefined && existing.lockVersion !== lockVersion) {
      return apiError(409, 'Evaluation draft lockVersion conflict; refresh and retry');
    }

    let scored;
    try {
      scored = scoreComponentSubmission({
        templateSnapshot: assignment.templateSnapshot,
        componentKey,
        customGoals: assignment.customGoals || [],
        responses: criteriaResponses,
        allowPartialDraft: true,
      });
    } catch (err) {
      if (err instanceof ScoringValidationError) {
        return apiError(err.status, err.message, err.details);
      }
      throw err;
    }

    const cleanStrings = (arr) =>
      Array.isArray(arr)
        ? arr.map((s) => sanitizeString(String(s), 500)).filter(Boolean)
        : [];

    const wasNew = !existing;
    const nextEvalLockVersion = wasNew ? 0 : existing.lockVersion + 1;
    const nextAssignLockVersion = assignment.lockVersion + 1;

    const saved = await withTransaction(async (session) => {
      if (wasNew) {
        existing = new Evaluation({
          schemaVersion: 2,
          cycle: assignment.cycle,
          evaluationAssignment: assignment._id,
          template: assignment.template,
          templateVersion: assignment.templateVersion,
          componentKey,
          evaluator: auth.user._id,
          evaluatee: assignment.evaluatee,
          evaluationType: ['self', 'peer', 'supervisor'].includes(assignedRater.evaluationType)
            ? assignedRater.evaluationType
            : 'supervisor',
          evaluationPeriod: {
            startDate: cycle.periodStart,
            endDate: cycle.periodEnd,
          },
          orgSnapshot: assignment.orgSnapshot,
          status: 'draft',
          lockVersion: 0,
        });
      } else {
        existing.lockVersion = nextEvalLockVersion;
      }

      existing.criteria = scored.criteria;
      existing.overallScore = scored.overallScore ?? undefined;
      existing.configSnapshot = {
        ratingScale: scored.scaleUsed,
        componentWeight: scored.componentWeight,
        criterionDefinitions: scored.criterionDefinitions,
        engineVersion: scored.engineVersion,
      };
      existing.strengths = cleanStrings(strengths);
      existing.areasForImprovement = cleanStrings(areasForImprovement);
      existing.recommendations = cleanStrings(recommendations);

      await existing.save(session ? { session } : undefined);

      // Sync assignment rater status & reference
      const raterEntry = assignment.raters.find(
        (r) => r.componentKey === componentKey && toIdString(r.evaluator) === actorId
      );
      if (raterEntry) {
        raterEntry.status = 'in_progress';
        raterEntry.evaluationId = existing._id;
      }
      if (assignment.overallStatus === 'pending') {
        assignment.overallStatus = 'in_progress';
      }
      assignment.lockVersion = nextAssignLockVersion;
      await assignment.save(session ? { session } : undefined);

      if (wasNew) {
        await recordAudit({
          actor: auth.user,
          action: 'EVALUATION_DRAFT_CREATED',
          targetEntity: 'Evaluation',
          targetId: existing._id,
          summary: `Created v2 ${componentKey} evaluation draft`,
          changes: {
            orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
            after: {
              assignmentId: assignment._id,
              componentKey,
              schemaVersion: 2,
            },
          },
          correlationId: getCorrelationId(request),
          session,
        });
      }

      return existing;
    });

    return NextResponse.json(saved, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
