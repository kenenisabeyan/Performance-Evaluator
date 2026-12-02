import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';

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

    const actorId = toIdString(auth.user._id);
    const requestedOwner = body?.userId || body?.evaluateeId;
    if (requestedOwner && String(requestedOwner) !== actorId) {
      return apiError(403, 'Forbidden: cannot submit self-evaluation on behalf of another employee');
    }

    const yearNum = Number(body?.year || new Date().getFullYear());
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      return apiError(422, 'Invalid evaluation year');
    }

    const tasks = Array.isArray(body?.tasks) ? body.tasks : [];
    if (tasks.length === 0) {
      return apiError(400, 'At least one evaluation task is required');
    }

    await connectDB();

    const evaluation = new Evaluation({
      evaluator: auth.user._id,
      evaluatee: auth.user._id,
      evaluationType: 'self',
      evaluationPeriod: {
        startDate: new Date(`${yearNum}-01-01`),
        endDate: new Date(`${yearNum}-12-31`),
      },
      criteria: tasks.map((t) => ({
        criterion: String(t.task || t.name || 'Task').trim(),
        weight: Number(t.no ?? t.weight ?? 0),
        score: Number(t.score ?? t.rank ?? 0),
      })),
      status: 'submitted',
    });

    await evaluation.save();
    return NextResponse.json({ success: true, evaluationId: evaluation._id }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
