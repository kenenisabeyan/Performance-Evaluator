import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import connectDB, { withTransaction } from '@/lib/mongodb';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import Evaluation from '@/models/Evaluation';
import {
  apiError,
  assertEvaluationAssignmentScope,
  handleApiError,
  requireAuth,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import { roundHalfUp } from '@/lib/evaluation/scoringEngine';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';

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

    const { lockVersion, componentKey, goals = [], action = 'save_draft' } = body || {};
    if (!Number.isInteger(lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }
    if (!['save_draft', 'submit_for_approval', 'approve'].includes(action)) {
      return apiError(422, 'Invalid goal action');
    }
    if (!componentKey) {
      return apiError(400, 'componentKey is required');
    }
    if (!Array.isArray(goals)) {
      return apiError(422, 'goals must be an array');
    }

    await connectDB();

    const assignment = await EvaluationAssignment.findById(id);
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const scopeCheck = await assertEvaluationAssignmentScope(auth.user, assignment, 'manage_goals');
    if (!scopeCheck.ok) return scopeCheck.response;

    const actorId = toIdString(auth.user._id);
    const evaluateeId = toIdString(assignment.evaluatee);
    const isEvaluatee = actorId === evaluateeId;

    // Strict separation of duties: no user (including admin) can self-approve their own custom goals (COR-08)
    if (action === 'approve' && isEvaluatee) {
      return apiError(403, 'Employees cannot approve their own custom goals');
    }

    if (assignment.lockVersion !== lockVersion) {
      return apiError(409, 'Assignment lockVersion conflict; refresh and retry');
    }

    if (['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'].includes(assignment.overallStatus)) {
      return apiError(409, 'Cannot modify custom goals after assignment approval, finalization, or exemption');
    }

    const cycle = await EvaluationCycle.findById(assignment.cycle).select('status isActive').lean();
    if (!cycle || !cycle.isActive || cycle.status !== 'active') {
      return apiError(409, 'Cannot modify custom goals when the evaluation cycle is not active');
    }

    const compDef = (assignment.templateSnapshot?.components || []).find(
      (c) => c.componentKey === componentKey
    );
    if (!compDef) {
      return apiError(404, `Component "${componentKey}" not found in assignment templateSnapshot`);
    }
    if (!compDef.allowCustomGoals) {
      return apiError(422, `Component "${componentKey}" does not allow custom goals`);
    }

    // Lock goals once any non-draft evaluation exists for that component (COR-08)
    const submittedEvalExists = await Evaluation.exists({
      schemaVersion: 2,
      evaluationAssignment: assignment._id,
      componentKey,
      status: { $in: ['submitted', 'under_review', 'approved', 'finalized'] },
      isActive: true,
      superseded: false,
    });
    if (submittedEvalExists) {
      return apiError(409, 'Custom goals are locked after dependent evaluation submission');
    }

    const sanitizedGoals = [];
    let weightSum = 0;
    const seenIds = new Set();

    for (const g of goals) {
      const title = sanitizeString(g?.title || '', 250);
      const weight = Number(g?.weight);
      if (!title || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
        return apiError(422, 'Each custom goal requires non-empty title and weight in (0, 100]');
      }
      const goalId = sanitizeString(g?.goalId || g?.criterionKey || '', 100) || `goal_${crypto.randomUUID().slice(0, 8)}`;
      if (seenIds.has(goalId)) {
        return apiError(422, `Duplicate goalId "${goalId}"`);
      }
      seenIds.add(goalId);
      weightSum = roundHalfUp(weightSum + weight, 4);

      const nextStatus =
        action === 'approve'
          ? 'approved'
          : action === 'submit_for_approval'
          ? 'submitted'
          : 'draft';

      sanitizedGoals.push({
        goalId,
        componentKey,
        title,
        description: sanitizeString(g?.description || '', 1000),
        weight,
        status: nextStatus,
        createdBy: auth.user._id,
        approvedBy: action === 'approve' ? auth.user._id : null,
        approvedAt: action === 'approve' ? new Date() : null,
      });
    }

    if (action !== 'save_draft') {
      const expectedWeight = Number(compDef.maxCustomGoalWeight || 0);
      if (Math.abs(weightSum - expectedWeight) > 1e-4) {
        return apiError(
          422,
          `Custom goals weight sum (${weightSum}%) must equal component allowance (${expectedWeight}%)`
        );
      }
    }

    const otherComponentGoals = (assignment.customGoals || []).filter(
      (g) => g.componentKey !== componentKey
    );
    const beforeCount = (assignment.customGoals || []).filter(
      (g) => g.componentKey === componentKey
    ).length;

    const nextLockVersion = assignment.lockVersion + 1;

    await withTransaction(async (session) => {
      assignment.customGoals = [...otherComponentGoals, ...sanitizedGoals];
      assignment.lockVersion = nextLockVersion;
      await assignment.save(session ? { session } : undefined);

      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_GOALS_UPDATED',
        targetEntity: 'EvaluationAssignment',
        targetId: assignment._id,
        summary: `Updated custom goals (${action}) for component ${componentKey}`,
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          before: { goalCount: beforeCount },
          after: {
            componentKey,
            action,
            goalCount: sanitizedGoals.length,
            weightSum,
            lockVersion: assignment.lockVersion,
          },
        },
        correlationId: getCorrelationId(request),
        session,
      });
    });

    return NextResponse.json({
      _id: assignment._id,
      customGoals: assignment.customGoals,
      lockVersion: assignment.lockVersion,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
