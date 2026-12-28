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
import { canEvaluateeViewEvaluationStatus, redactEvaluationForActor } from '@/lib/evaluation/privacy';
import { renderEvaluationPdfBuffer } from '@/lib/reports/pdfRenderer';
import { buildCsvString } from '@/lib/reports/csvExport';

// POST generate report payload or server-rendered PDF/CSV (Phase 04E REP-06 / REP-07)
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

        const targetUser = await User.findById(userId).select(
          '-password -tokenVersion -administrativeMetadata -emergencyContact -rejectionReason -rejectedBy -rejectedAt -approvedBy'
        );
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

        // COR-06: Exclude drafts and rejected evaluations; enforce release rules on self-requests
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
          .populate('cycle', 'visibilityPolicy')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const visibleEvaluations =
          isSelfRequest && auth.user.role !== 'admin'
            ? rawEvaluations.filter((ev) => {
                if (toIdString(ev.evaluator?._id || ev.evaluator) === actorId) return true;
                if (ev.schemaVersion === 2) {
                  return canEvaluateeViewEvaluationStatus(ev, ev.cycle?.visibilityPolicy || {});
                }
                return ev.status === 'approved';
              })
            : rawEvaluations;

        const userEvaluations = visibleEvaluations.map((ev) =>
          redactEvaluationForActor(ev, auth.user, {
            peerAnonymity: ev.cycle?.visibilityPolicy?.peerAnonymity || 'anonymous',
          })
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

        const teamMembers = await User.find({ ...userQuery, team }).select(
          '-password -tokenVersion -administrativeMetadata -emergencyContact -rejectionReason -rejectedBy -rejectedAt -approvedBy'
        );
        const teamMemberIds = teamMembers.map((m) => m._id);

        // Fix AUD-12: filter strictly by evaluatee unit membership and exclude draft/rejected
        const rawTeamEvaluations = await Evaluation.find({
          ...query,
          evaluatee: { $in: teamMemberIds },
          status: auth.user.role === 'admin' ? { $ne: 'draft' } : { $nin: ['draft', 'rejected'] },
        })
          .populate('task', 'title description category')
          .populate('cycle', 'visibilityPolicy')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const actorId = toIdString(auth.user._id);
        const teamEvaluations = rawTeamEvaluations
          .filter((ev) => {
            if (auth.user.role === 'admin') return true;
            const isSelfSubject = toIdString(ev.evaluatee?._id || ev.evaluatee) === actorId;
            const isAuthor = toIdString(ev.evaluator?._id || ev.evaluator) === actorId;
            if (isSelfSubject && !isAuthor) {
              return ev.schemaVersion === 2
                ? canEvaluateeViewEvaluationStatus(ev, ev.cycle?.visibilityPolicy || {})
                : ev.status === 'approved';
            }
            return true;
          })
          .map((ev) =>
            redactEvaluationForActor(ev, auth.user, {
              peerAnonymity: ev.cycle?.visibilityPolicy?.peerAnonymity || 'anonymous',
            })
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

        const deptUsers = await User.find({ ...userQuery, department }).select(
          '-password -tokenVersion -administrativeMetadata -emergencyContact -rejectionReason -rejectedBy -rejectedAt -approvedBy'
        );
        const deptUserIds = deptUsers.map((u) => u._id);

        const rawDeptEvaluations = await Evaluation.find({
          ...query,
          evaluatee: { $in: deptUserIds },
          status: auth.user.role === 'admin' ? { $ne: 'draft' } : { $nin: ['draft', 'rejected'] },
        })
          .populate('task', 'title description category')
          .populate('cycle', 'visibilityPolicy')
          .populate('evaluator', 'firstName lastName email')
          .populate('evaluatee', 'firstName lastName email employeeId')
          .sort({ createdAt: -1 });

        const actorId = toIdString(auth.user._id);
        const deptEvaluations = rawDeptEvaluations
          .filter((ev) => {
            if (auth.user.role === 'admin') return true;
            const isSelfSubject = toIdString(ev.evaluatee?._id || ev.evaluatee) === actorId;
            const isAuthor = toIdString(ev.evaluator?._id || ev.evaluator) === actorId;
            if (isSelfSubject && !isAuthor) {
              return ev.schemaVersion === 2
                ? canEvaluateeViewEvaluationStatus(ev, ev.cycle?.visibilityPolicy || {})
                : ev.status === 'approved';
            }
            return true;
          })
          .map((ev) =>
            redactEvaluationForActor(ev, auth.user, {
              peerAnonymity: ev.cycle?.visibilityPolicy?.peerAnonymity || 'anonymous',
            })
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

    const correlationId = getCorrelationId(request);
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
      summary: `Generated ${reportType} report (${format || 'json'})`,
      changes: { after: { reportType, format: format || 'json' } },
      correlationId,
    });

    const evals = Array.isArray(reportData.evaluations) ? reportData.evaluations : [];
    if (format === 'csv') {
      const csvText = buildCsvString({
        columns: [
          { header: 'Evaluatee', accessor: (e) => (e.evaluatee ? `${e.evaluatee.firstName || ''} ${e.evaluatee.lastName || ''}`.trim() : '') },
          { header: 'Employee ID', accessor: (e) => e.evaluatee?.employeeId || '' },
          { header: 'Type', key: 'evaluationType' },
          { header: 'Status', key: 'status' },
          { header: 'Overall Score (%)', key: 'overallScore' },
          { header: 'Schema Version', accessor: (e) => e.schemaVersion ?? 1 },
        ],
        rows: evals,
        includeBom: true,
      });

      return new NextResponse(csvText, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="astu-${reportType}-report.csv"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store, private',
        },
      });
    }

    if (format === 'pdf') {
      const subjectLabel =
        reportType === 'user_performance'
          ? `${reportData.user?.firstName || ''} ${reportData.user?.lastName || ''}`.trim()
          : reportType === 'team_performance'
          ? reportData.team?.name || 'Team'
          : reportData.department?.name || 'Department';

      const pdfBuffer = await renderEvaluationPdfBuffer({
        title: `ASTU ${reportType.replace(/_/g, ' ').toUpperCase()} / የአፈጻጸም ሪፖርት`,
        subtitle: `Subject: ${subjectLabel}`,
        metadataPairs: [
          { label: 'Report Type', value: reportType },
          { label: 'Subject / ክፍል', value: subjectLabel },
          { label: 'Date Range', value: startDate && endDate ? `${startDate} to ${endDate}` : 'All recorded dates' },
        ],
        summaryMetrics: [
          { label: 'Evaluations Included', value: String(reportData.summary?.totalEvaluations ?? 0) },
          { label: 'Tasks Reviewed', value: String(reportData.summary?.totalTasks ?? 0) },
          {
            label: 'Average Eval Score',
            value:
              reportData.summary?.totalEvaluations > 0
                ? `${Number(reportData.summary.averageScore).toFixed(2)}%`
                : 'N/A',
          },
        ],
        tables: [
          {
            sectionTitle: 'Redacted Evaluation Records',
            columns: [
              { header: 'Evaluatee', accessor: (e) => (e.evaluatee ? `${e.evaluatee.firstName || ''} ${e.evaluatee.lastName || ''}`.trim() : '—'), width: 150 },
              { header: 'Type', key: 'evaluationType', width: 90 },
              { header: 'Status', key: 'status', width: 95 },
              { header: 'Score', accessor: (e) => (e.overallScore !== null && e.overallScore !== undefined ? `${e.overallScore}%` : '—'), width: 85, align: 'right' },
              { header: 'Version', accessor: (e) => `v${e.schemaVersion ?? 1}`, width: 91, align: 'right' },
            ],
            rows: evals.slice(0, 100),
            emptyText: 'No released evaluations available in the selected scope.',
          },
        ],
        notes: [
          'Drafts and rejected evaluations are excluded; peer identities are redacted per DEC-03.',
        ],
        correlationId,
      });

      return new NextResponse(pdfBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="astu-${reportType}-report.pdf"`,
          'Content-Length': String(pdfBuffer.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store, private',
        },
      });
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
