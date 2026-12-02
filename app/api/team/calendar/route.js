import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Task from '@/models/Task';
import Evaluation from '@/models/Evaluation';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth({ roles: ['admin', 'team-leader'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const teamId = toIdString(auth.user.team);
    if (!teamId) {
      if (auth.user.role === 'team-leader') {
        return apiError(403, 'Team leader has no assigned team');
      }
      return NextResponse.json([]);
    }

    const tasks = await Task.find({ team: teamId, dueDate: { $ne: null } })
      .select('title dueDate assignedTo')
      .populate('assignedTo', 'firstName lastName');

    const teamMembers = await User.find({ team: teamId }).select('_id firstName lastName');
    const memberIds = teamMembers.map((m) => m._id);
    const evals = await Evaluation.find({ evaluatee: { $in: memberIds }, isActive: true }).select(
      'evaluationType createdAt reviewDate'
    );

    const events = [
      ...tasks.map((t) => ({
        id: `task-${t._id}`,
        name: t.title,
        date: (t.dueDate instanceof Date ? t.dueDate : new Date(t.dueDate)).toISOString().slice(0, 10),
        type: 'Task',
      })),
      ...evals.map((e) => ({
        id: `eval-${e._id}`,
        name: `${e.evaluationType?.toUpperCase()} Evaluation`,
        date: ((e.reviewDate || e.createdAt) instanceof Date
          ? e.reviewDate || e.createdAt
          : new Date(e.reviewDate || e.createdAt)
        )
          .toISOString()
          .slice(0, 10),
        type: 'Evaluation',
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    return NextResponse.json(events);
  } catch (error) {
    return handleApiError(error);
  }
}
