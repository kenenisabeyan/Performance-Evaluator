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

    const [memberCount, taskCount, evaluations] = await Promise.all([
      User.countDocuments({ team: teamId, isActive: true }),
      Task.countDocuments({ team: teamId }),
      Evaluation.aggregate([
        { $match: { isActive: true } },
        { $lookup: { from: 'users', localField: 'evaluatee', foreignField: '_id', as: 'evalUser' } },
        { $unwind: '$evalUser' },
        { $match: { 'evalUser.team': auth.user.team } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const evalCounts = evaluations.reduce((acc, e) => {
      acc[e._id] = e.count;
      return acc;
    }, {});

    const stats = [
      { icon: 'Users', title: 'Team Members', value: memberCount, color: 'bg-blue-100' },
      { icon: 'Tasks', title: 'Tasks', value: taskCount, color: 'bg-purple-100' },
      { icon: 'Evaluations', title: 'Submitted Evaluations', value: evalCounts.submitted || 0, color: 'bg-green-100' },
    ];

    return NextResponse.json(stats);
  } catch (error) {
    return handleApiError(error);
  }
}
