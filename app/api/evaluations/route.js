import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import Task from '@/models/Task';
import User from '@/models/User';
import { apiError, assertTeamScope, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';

// GET evaluations based on user role, team scope, and permissions
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const evaluationType = searchParams.get('evaluationType');
    const status = searchParams.get('status');
    const evaluatee = searchParams.get('evaluatee');
    const task = searchParams.get('task');
    const limitParam = parseInt(searchParams.get('limit') || '100', 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 100;

    const query = { isActive: true };

    if (evaluationType) {
      if (!['self', 'peer', 'supervisor'].includes(evaluationType)) {
        return apiError(400, 'Invalid evaluationType');
      }
      query.evaluationType = evaluationType;
    }
    if (status) {
      if (!['draft', 'submitted', 'reviewed', 'approved', 'rejected'].includes(status)) {
        return apiError(400, 'Invalid evaluation status');
      }
      query.status = status;
    }
    if (evaluatee) {
      if (!isValidObjectId(evaluatee)) return apiError(400, 'Invalid evaluatee ID');
      query.evaluatee = evaluatee;
    }
    if (task) {
      if (!isValidObjectId(task)) return apiError(400, 'Invalid task ID');
      query.task = task;
    }

    const actor = auth.user;
    if (actor.role === 'employee') {
      query.$or = [{ evaluator: actor._id }, { evaluatee: actor._id }];
    } else if (actor.role === 'team-leader') {
      const actorTeamId = toIdString(actor.team);
      if (!actorTeamId) {
        return apiError(403, 'Team leader has no assigned team');
      }
      const teamMembers = await User.find({ team: actorTeamId }).select('_id');
      const teamMemberIds = teamMembers.map((member) => member._id);
      if (evaluatee && !teamMemberIds.some((id) => id.toString() === String(evaluatee))) {
        return apiError(403, 'Access denied outside your team scope');
      }
      query.$or = [
        { evaluator: { $in: teamMemberIds } },
        { evaluatee: { $in: teamMemberIds } },
      ];
    }

    const evaluations = await Evaluation.find(query)
      .populate('task', 'title description category')
      .populate('evaluator', 'firstName lastName email employeeId')
      .populate('evaluatee', 'firstName lastName email employeeId')
      .populate('reviewedBy', 'firstName lastName email')
      .sort({ createdAt: -1 })
      .limit(limit);

    return NextResponse.json(evaluations);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new evaluation with strict role, ownership, and team-scope enforcement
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
      task,
      evaluatee,
      evaluationType,
      evaluationPeriod,
      criteria,
      strengths,
      areasForImprovement,
      recommendations,
    } = body || {};

    if (!evaluatee || !isValidObjectId(String(evaluatee))) {
      return apiError(400, 'Valid evaluatee ID is required');
    }

    if (!['self', 'peer', 'supervisor'].includes(evaluationType)) {
      return apiError(422, 'Invalid evaluationType');
    }

    if (!Array.isArray(criteria) || criteria.length === 0) {
      return apiError(422, 'Evaluation criteria array is required');
    }

    if (!evaluationPeriod?.startDate || !evaluationPeriod?.endDate) {
      return apiError(422, 'evaluationPeriod startDate and endDate are required');
    }

    await connectDB();

    if (task !== undefined && task !== null) {
      if (!isValidObjectId(String(task))) {
        return apiError(400, 'Invalid task ID');
      }
      const taskExists = await Task.findById(task).select('_id');
      if (!taskExists) {
        return apiError(404, 'Task not found');
      }
    }

    const evaluateeExists = await User.findById(evaluatee).select('_id team department isActive');
    if (!evaluateeExists) {
      return apiError(404, 'Evaluatee not found');
    }

    const actor = auth.user;
    const actorId = toIdString(actor._id);
    const evaluateeId = toIdString(evaluateeExists._id);

    // Role & scope enforcement per evaluation type
    if (evaluationType === 'supervisor') {
      if (!['admin', 'team-leader'].includes(actor.role)) {
        return apiError(403, 'Only administrators or team leaders may create supervisor evaluations');
      }
      if (actor.role === 'team-leader') {
        const teamScope = assertTeamScope(actor, evaluateeExists.team);
        if (!teamScope.ok) return teamScope.response;
      }
    } else if (evaluationType === 'self') {
      if (actorId !== evaluateeId) {
        return apiError(403, 'Can only evaluate yourself for self-evaluation');
      }
    } else if (evaluationType === 'peer') {
      if (actorId === evaluateeId) {
        return apiError(403, 'Cannot submit a peer evaluation for yourself');
      }
      const actorTeamId = toIdString(actor.team);
      const evaluateeTeamId = toIdString(evaluateeExists.team);
      if (!actorTeamId || !evaluateeTeamId || actorTeamId !== evaluateeTeamId) {
        return apiError(403, 'Can only evaluate peers in the same team');
      }
    }

    if (task) {
      const existingEvaluation = await Evaluation.findOne({
        task,
        evaluator: actor._id,
        evaluationType,
        isActive: true,
      }).select('_id');

      if (existingEvaluation) {
        return apiError(409, 'Evaluation already exists for this task');
      }
    }

    const evaluation = new Evaluation({
      task: task || undefined,
      evaluator: actor._id, // Derived strictly from authenticated session
      evaluatee: evaluateeExists._id,
      evaluationType,
      evaluationPeriod: {
        startDate: new Date(evaluationPeriod.startDate),
        endDate: new Date(evaluationPeriod.endDate),
      },
      criteria,
      strengths: Array.isArray(strengths) ? strengths : [],
      areasForImprovement: Array.isArray(areasForImprovement) ? areasForImprovement : [],
      recommendations: Array.isArray(recommendations) ? recommendations : [],
    });

    await evaluation.save();

    const populatedEvaluation = await Evaluation.findById(evaluation._id)
      .populate('task', 'title description category')
      .populate('evaluator', 'firstName lastName email employeeId')
      .populate('evaluatee', 'firstName lastName email employeeId');

    return NextResponse.json(populatedEvaluation, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
