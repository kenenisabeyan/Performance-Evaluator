import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import Evaluation from '@/models/Evaluation';
import '@/models/EvaluationCycle';
import '@/models/User';
import {
  apiError,
  assertEvaluationAssignmentScope,
  handleApiError,
  requireAuth,
} from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';
import { redactAssignmentForActor } from '@/lib/evaluation/privacy';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid assignment ID');
    }

    await connectDB();

    const assignment = await EvaluationAssignment.findById(id)
      .populate('cycle', 'code name cycleType periodStart periodEnd status visibilityPolicy appealConfig')
      .populate('evaluatee', 'firstName lastName email employeeId position');

    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const scopeCheck = await assertEvaluationAssignmentScope(auth.user, assignment, 'view');
    if (!scopeCheck.ok) return scopeCheck.response;

    const visibilityPolicy = assignment.cycle?.visibilityPolicy || {};
    let callerSubmittedSupervisorEval = false;

    if (
      visibilityPolicy.blindSupervisorUntilSelfSubmitted !== false &&
      scopeCheck.relationship !== 'admin' &&
      scopeCheck.relationship !== 'evaluatee'
    ) {
      const supEval = await Evaluation.findOne({
        schemaVersion: 2,
        evaluationAssignment: assignment._id,
        evaluator: auth.user._id,
        evaluationType: 'supervisor',
        status: { $in: ['submitted', 'under_review', 'approved', 'finalized'] },
        isActive: true,
        superseded: false,
      })
        .select('_id')
        .lean();
      callerSubmittedSupervisorEval = Boolean(supEval);
    }

    const redacted = redactAssignmentForActor(assignment, auth.user, visibilityPolicy, {
      callerSubmittedSupervisorEval,
    });

    return NextResponse.json(redacted);
  } catch (error) {
    return handleApiError(error);
  }
}
