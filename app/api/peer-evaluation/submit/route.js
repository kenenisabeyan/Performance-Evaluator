import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';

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

    const yearNum = Number(body?.year || new Date().getFullYear());
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      return apiError(422, 'Invalid evaluation year');
    }

    let evaluateeId = body?.evaluateeId;
    let criteria = [];

    if (Array.isArray(body?.tasks) && body.tasks.length && body.tasks[0]?.task !== undefined) {
      criteria = body.tasks.map((t) => ({
        criterion: String(t.task || 'Task').trim(),
        weight: Number(t.no || 0),
        score: Number(t.score || 0),
      }));
      evaluateeId = evaluateeId || body.employeeId;
    } else if (Array.isArray(body?.tasks) && body.tasks.length) {
      criteria = body.tasks.map((t) => ({
        criterion: String(t.name || 'Task').trim(),
        weight: Number(t.weight || 0),
        score: Number(t.rank || 0),
      }));
      evaluateeId = evaluateeId || body.employee?._id || body.employee?.id;
    } else {
      return apiError(400, 'No tasks provided');
    }

    if (!evaluateeId || !isValidObjectId(String(evaluateeId))) {
      return apiError(400, 'Valid evaluateeId is required for peer evaluation');
    }

    const actor = auth.user;
    const actorId = toIdString(actor._id);
    if (String(evaluateeId) === actorId) {
      return apiError(403, 'Cannot submit a peer evaluation for yourself');
    }

    await connectDB();

    const evaluatee = await User.findById(evaluateeId).select('_id team isActive');
    if (!evaluatee) {
      return apiError(404, 'Evaluatee not found');
    }

    const actorTeamId = toIdString(actor.team);
    const evaluateeTeamId = toIdString(evaluatee.team);
    if (!actorTeamId || !evaluateeTeamId || actorTeamId !== evaluateeTeamId) {
      return apiError(403, 'Can only evaluate peers in the same team');
    }

    const evaluation = new Evaluation({
      evaluator: actor._id, // Derived strictly from authenticated session
      evaluatee: evaluatee._id,
      evaluationType: 'peer',
      evaluationPeriod: {
        startDate: new Date(`${yearNum}-01-01`),
        endDate: new Date(`${yearNum}-12-31`),
      },
      criteria,
      strengths: [],
      areasForImprovement: [],
      recommendations: [],
      status: 'submitted',
    });

    await evaluation.save();
    return NextResponse.json({ success: true, evaluationId: evaluation._id }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
