import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Task from '@/models/Task';
import { handleApiError, requireAuth } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const tasks = await Task.find({
      assignedTo: auth.user._id,
      category: 'self_evaluation',
      status: { $in: ['pending', 'in_progress'] },
      isActive: true,
    })
      .populate('assignedBy', 'firstName lastName')
      .sort({ createdAt: -1 });

    const transformedTasks = tasks.map((task) => ({
      id: task._id,
      name: task.title,
      weight: task.maxScore || 100,
      description: task.description,
      dueDate: task.dueDate,
      assignedBy: task.assignedBy
        ? `${task.assignedBy.firstName} ${task.assignedBy.lastName}`
        : 'Team Leader',
      evaluationCriteria: task.evaluationCriteria || [],
    }));

    return NextResponse.json({ success: true, tasks: transformedTasks });
  } catch (error) {
    return handleApiError(error);
  }
}
