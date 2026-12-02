import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import Task from '@/models/Task';
import User from '@/models/User';
import Team from '@/models/Team';
import Department from '@/models/Department';
import { apiError, assertSelfOrRoles, assertTeamScope, handleApiError, requireAuth } from '@/lib/authz';
import { isValidObjectId } from '@/lib/validation';

// POST generate report payload with strict role & scope enforcement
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

    const { reportType, userId, startDate, endDate, department, team } = body || {};

    await connectDB();

    const query = { isActive: true };
    const userQuery = { isActive: true };

    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return apiError(400, 'Invalid startDate or endDate');
      }
      query.createdAt = { $gte: start, $lte: end };
    }

    if (department) {
      if (!isValidObjectId(String(department))) return apiError(400, 'Invalid department ID');
      userQuery.department = department;
    }

    if (team) {
      if (!isValidObjectId(String(team))) return apiError(400, 'Invalid team ID');
      userQuery.team = team;
    }

    let reportData = {};

    switch (reportType) {
      case 'user_performance': {
        if (!userId || !isValidObjectId(String(userId))) {
          return apiError(400, 'Valid userId is required for user performance report');
        }

        const targetUser = await User.findById(userId).select('-password');
        if (!targetUser) {
          return apiError(404, 'User not found');
        }

        if (auth.user.role === 'team-leader') {
          const teamScope = assertTeamScope(auth.user, targetUser.team);
          if (!teamScope.ok) return teamScope.response;
        } else {
          const selfOrAdmin = assertSelfOrRoles(auth.user, userId, ['admin']);
          if (!selfOrAdmin.ok) return selfOrAdmin.response;
        }

        const userEvaluations = await Evaluation.find({
          ...query,
          evaluatee: userId,
        })
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const userTasks = await Task.find({
          ...query,
          assignedTo: userId,
        })
          .populate('assignedBy', 'firstName lastName email')
          .sort({ createdAt: -1 });

        reportData = {
          user: targetUser,
          evaluations: userEvaluations,
          tasks: userTasks,
          summary: {
            totalEvaluations: userEvaluations.length,
            totalTasks: userTasks.length,
            averageScore:
              userEvaluations.length > 0
                ? userEvaluations.reduce((sum, ev) => sum + (ev.overallScore || 0), 0) /
                  userEvaluations.length
                : 0,
            completedTasks: userTasks.filter((t) => t.status === 'completed').length,
          },
        };
        break;
      }

      case 'team_performance': {
        if (!team || !isValidObjectId(String(team))) {
          return apiError(400, 'Valid team ID is required for team performance report');
        }

        if (!['admin', 'team-leader'].includes(auth.user.role)) {
          return apiError(403, 'Forbidden');
        }

        if (auth.user.role === 'team-leader') {
          const teamScope = assertTeamScope(auth.user, team);
          if (!teamScope.ok) return teamScope.response;
        }

        const teamMembers = await User.find({ ...userQuery, team }).select('-password');
        const teamMemberIds = teamMembers.map((m) => m._id);

        const teamEvaluations = await Evaluation.find({
          ...query,
          $or: [
            { evaluator: { $in: teamMemberIds } },
            { evaluatee: { $in: teamMemberIds } },
          ],
        })
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const teamTasks = await Task.find({
          ...query,
          team,
        })
          .populate('assignedTo', 'firstName lastName email employeeId')
          .populate('assignedBy', 'firstName lastName email')
          .sort({ createdAt: -1 });

        reportData = {
          team: await Team.findById(team).populate('leader', 'firstName lastName email'),
          members: teamMembers,
          evaluations: teamEvaluations,
          tasks: teamTasks,
          summary: {
            totalMembers: teamMembers.length,
            totalEvaluations: teamEvaluations.length,
            totalTasks: teamTasks.length,
            averageScore:
              teamEvaluations.length > 0
                ? teamEvaluations.reduce((sum, ev) => sum + (ev.overallScore || 0), 0) /
                  teamEvaluations.length
                : 0,
            completedTasks: teamTasks.filter((t) => t.status === 'completed').length,
          },
        };
        break;
      }

      case 'department_performance': {
        if (auth.user.role !== 'admin') {
          return apiError(403, 'Only administrators may generate department reports');
        }

        if (!department || !isValidObjectId(String(department))) {
          return apiError(400, 'Valid department ID is required for department performance report');
        }

        const deptUsers = await User.find({ ...userQuery, department }).select('-password');
        const deptUserIds = deptUsers.map((u) => u._id);

        const deptEvaluations = await Evaluation.find({
          ...query,
          $or: [
            { evaluator: { $in: deptUserIds } },
            { evaluatee: { $in: deptUserIds } },
          ],
        })
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const deptTasks = await Task.find({
          ...query,
          department,
        })
          .populate('assignedTo', 'firstName lastName email employeeId')
          .populate('assignedBy', 'firstName lastName email')
          .sort({ createdAt: -1 });

        reportData = {
          department: await Department.findById(department).populate('manager', 'firstName lastName email'),
          users: deptUsers,
          evaluations: deptEvaluations,
          tasks: deptTasks,
          summary: {
            totalUsers: deptUsers.length,
            totalEvaluations: deptEvaluations.length,
            totalTasks: deptTasks.length,
            averageScore:
              deptEvaluations.length > 0
                ? deptEvaluations.reduce((sum, ev) => sum + (ev.overallScore || 0), 0) /
                  deptEvaluations.length
                : 0,
            completedTasks: deptTasks.filter((t) => t.status === 'completed').length,
          },
        };
        break;
      }

      default:
        return apiError(400, 'Invalid report type');
    }

    return NextResponse.json({
      message: 'Report data generated successfully',
      reportType,
      data: reportData,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
