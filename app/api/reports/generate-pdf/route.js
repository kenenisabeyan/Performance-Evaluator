import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import Task from '@/models/Task';
import User from '@/models/User';
import Team from '@/models/Team';
import Department from '@/models/Department';
import {
  apiError,
  assertHierarchyDepartmentScope,
  assertSelfOrRoles,
  assertTeamScope,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
import { redactEvaluationForActor } from '@/lib/evaluation/privacy';

// POST generate report payload with Phase 04B immediate security, status, and peer-privacy hardening (COR-06)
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

    const { reportType, userId, startDate, endDate, department, team, format } = body || {};

    // COR-06: Safe explicit failure if caller demands binary PDF prior to Phase 04E server renderer
    if (format === 'pdf') {
      return apiError(
        501,
        'Server-side binary PDF export will be delivered in /api/reports/evaluations/export (Phase 04E)'
      );
    }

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

        const actorId = toIdString(auth.user._id);
        const targetId = toIdString(targetUser._id);
        const isSelfRequest = actorId === targetId;

        if (auth.user.role === 'team-leader') {
          const teamScope = assertTeamScope(auth.user, targetUser.team);
          if (!teamScope.ok) return teamScope.response;
        } else if (auth.user.role !== 'admin') {
          if (!isSelfRequest) {
            const deptScope = await assertHierarchyDepartmentScope(auth.user, targetUser.department);
            if (!deptScope.ok) {
              const selfOrAdmin = assertSelfOrRoles(auth.user, userId, ['admin']);
              if (!selfOrAdmin.ok) return selfOrAdmin.response;
            }
          }
        }

        // COR-06: Exclude drafts and rejected evaluations; employees only see approved/finalized
        const evalQuery = {
          ...query,
          evaluatee: userId,
          status:
            isSelfRequest && auth.user.role !== 'admin'
              ? { $in: ['approved', 'finalized'] }
              : { $nin: ['draft', 'rejected'] },
        };

        const rawEvaluations = await Evaluation.find(evalQuery)
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const userEvaluations = rawEvaluations.map((ev) =>
          redactEvaluationForActor(ev, auth.user, { peerAnonymity: 'anonymous' })
        );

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

        const teamDoc = await Team.findById(team).populate('leader', 'firstName lastName email');
        if (!teamDoc) {
          return apiError(404, 'Team not found');
        }

        if (auth.user.role !== 'admin') {
          if (auth.user.role === 'team-leader') {
            const teamScope = assertTeamScope(auth.user, team);
            if (!teamScope.ok) return teamScope.response;
          } else {
            const orgScope = await resolveActorOrgScope(auth.user);
            const isLed = orgScope.ledTeamIds.includes(String(team));
            const deptScope = isLed
              ? { ok: true }
              : await assertHierarchyDepartmentScope(auth.user, teamDoc.department);
            if (!deptScope.ok) return apiError(403, 'Forbidden');
          }
        }

        const teamMembers = await User.find({ ...userQuery, team }).select('-password');
        const teamMemberIds = teamMembers.map((m) => m._id);

        // Fix AUD-12: filter strictly by evaluatee unit membership and exclude draft/rejected
        const rawTeamEvaluations = await Evaluation.find({
          ...query,
          evaluatee: { $in: teamMemberIds },
          status: auth.user.role === 'admin' ? { $ne: 'draft' } : { $nin: ['draft', 'rejected'] },
        })
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const teamEvaluations = rawTeamEvaluations.map((ev) =>
          redactEvaluationForActor(ev, auth.user, { peerAnonymity: 'anonymous' })
        );

        const teamTasks = await Task.find({
          ...query,
          team,
        })
          .populate('assignedTo', 'firstName lastName email employeeId')
          .populate('assignedBy', 'firstName lastName email')
          .sort({ createdAt: -1 });

        reportData = {
          team: teamDoc,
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
        if (!department || !isValidObjectId(String(department))) {
          return apiError(400, 'Valid department ID is required for department performance report');
        }

        const deptDoc = await Department.findById(department).populate(
          'manager',
          'firstName lastName email'
        );
        if (!deptDoc) {
          return apiError(404, 'Department not found');
        }

        if (auth.user.role !== 'admin') {
          if (auth.user.role === 'team-leader' || auth.user.role === 'employee') {
            const deptScope = await assertHierarchyDepartmentScope(
              auth.user,
              deptDoc._id,
              deptDoc.ancestors || []
            );
            if (!deptScope.ok) {
              return apiError(403, 'Only administrators or delegated department managers may generate department reports');
            }
          } else {
            return apiError(403, 'Forbidden');
          }
        }

        const deptUsers = await User.find({ ...userQuery, department }).select('-password');
        const deptUserIds = deptUsers.map((u) => u._id);

        const rawDeptEvaluations = await Evaluation.find({
          ...query,
          evaluatee: { $in: deptUserIds },
          status: auth.user.role === 'admin' ? { $ne: 'draft' } : { $nin: ['draft', 'rejected'] },
        })
          .populate('task', 'title description category')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const deptEvaluations = rawDeptEvaluations.map((ev) =>
          redactEvaluationForActor(ev, auth.user, { peerAnonymity: 'anonymous' })
        );

        const deptTasks = await Task.find({
          ...query,
          department,
        })
          .populate('assignedTo', 'firstName lastName email employeeId')
          .populate('assignedBy', 'firstName lastName email')
          .sort({ createdAt: -1 });

        reportData = {
          department: deptDoc,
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

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_REPORT_EXPORTED',
      targetEntity:
        reportType === 'user_performance'
          ? 'User'
          : reportType === 'team_performance'
          ? 'Team'
          : 'Department',
      targetId:
        reportType === 'user_performance'
          ? userId
          : reportType === 'team_performance'
          ? team
          : department,
      summary: `Generated ${reportType} report payload`,
      changes: { after: { reportType } },
      correlationId: getCorrelationId(request),
    });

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
