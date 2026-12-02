import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import User from '@/models/User';
import { apiError, assertTeamScope, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

// POST approve/reject evaluation
export async function POST(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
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
    if (!evaluation) {
      return apiError(404, 'Evaluation not found');
    }

    if (evaluation.status === 'approved') {
      return apiError(409, 'Approved evaluations cannot be modified');
    }

    if (auth.user.role === 'team-leader') {
      const evaluatee = await User.findById(evaluation.evaluatee).select('team');
      if (!evaluatee) {
        return apiError(404, 'Evaluatee not found');
      }
      const scope = assertTeamScope(auth.user, evaluatee.team);
      if (!scope.ok) return scope.response;
    }

    evaluation.status = status;
    evaluation.reviewedBy = auth.user._id;
    evaluation.reviewDate = new Date();
    evaluation.reviewComments = sanitizeString(reviewComments || '', 1000);

    await evaluation.save();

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
