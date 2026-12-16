import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import Task from '@/models/Task';
import Evaluation from '@/models/Evaluation';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import EvaluationCycle from '@/models/EvaluationCycle';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';

export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();
    
    // Get query parameters
    const { searchParams } = new URL(request.url);
    const reportType = searchParams.get('type') || 'overview';
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    // Build date filter
    const dateFilter = {};
    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return apiError(400, 'Invalid date range');
      }
      dateFilter.createdAt = {
        $gte: start,
        $lte: end
      };
    }

    let reportData = {};

    switch (reportType) {
      case 'overview':
        reportData = await generateOverviewReport(dateFilter);
        break;
      case 'users':
        reportData = await generateUsersReport(dateFilter);
        break;
      case 'departments':
        reportData = await generateDepartmentsReport(dateFilter);
        break;
      case 'performance':
        reportData = await generatePerformanceReport(dateFilter);
        break;
      default:
        reportData = await generateOverviewReport(dateFilter);
    }

    return NextResponse.json({
      success: true,
      reportType,
      data: reportData,
      generatedAt: new Date().toISOString()
    });

  } catch (error) {
    return handleApiError(error);
  }
}

async function generateOverviewReport(dateFilter) {
  const [
    totalUsers,
    activeUsers,
    totalDepartments,
    totalTeams,
    recentUsers,
    roleDistribution
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    Department.countDocuments({ isActive: true }),
    Team.countDocuments({ isActive: true }),
    User.find(dateFilter).sort({ createdAt: -1 }).limit(5).select('firstName lastName email role createdAt'),
    User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ])
  ]);

  return {
    summary: {
      totalUsers,
      activeUsers,
      inactiveUsers: totalUsers - activeUsers,
      totalDepartments,
      totalTeams,
      userActivityRate: totalUsers > 0 ? ((activeUsers / totalUsers) * 100).toFixed(2) : 0
    },
    recentUsers,
    roleDistribution
  };
}

async function generateUsersReport(dateFilter) {
  const users = await User.find(dateFilter)
    .select('firstName lastName email role position isActive createdAt lastLogin')
    .populate('department', 'name')
    .populate('team', 'name')
    .sort({ createdAt: -1 });

  const roleStats = await User.aggregate([
    { $match: dateFilter },
    { $group: { 
      _id: '$role', 
      count: { $sum: 1 },
      activeCount: { $sum: { $cond: ['$isActive', 1, 0] } }
    }},
    { $sort: { count: -1 } }
  ]);

  return {
    users,
    roleStats,
    totalUsers: users.length
  };
}

async function generateDepartmentsReport(dateFilter) {
  const departments = await Department.find({ isActive: true })
    .populate('employees', 'firstName lastName email role position isActive')
    .sort({ name: 1 });

  const deptStats = departments.map(dept => ({
    id: dept._id,
    name: dept.name,
    code: dept.code,
    employeeCount: dept.employees.length,
    activeEmployees: dept.employees.filter(emp => emp.isActive).length,
    roleDistribution: dept.employees.reduce((acc, emp) => {
      acc[emp.role] = (acc[emp.role] || 0) + 1;
      return acc;
    }, {})
  }));

  return {
    departments: deptStats,
    totalDepartments: departments.length,
    totalEmployees: deptStats.reduce((sum, dept) => sum + dept.employeeCount, 0)
  };
}

async function generatePerformanceReport(dateFilter) {
  const [
    activeUsers,
    recentLogins,
    totalCycles,
    activeCycles,
    totalAssignments,
    finalizedAssignments,
    v2EvaluationsSubmitted,
  ] = await Promise.all([
    User.countDocuments({ ...dateFilter, isActive: true, lastLogin: { $exists: true, $ne: null } }),
    User.find({ ...dateFilter, lastLogin: { $exists: true, $ne: null } })
      .sort({ lastLogin: -1 })
      .limit(10)
      .select('firstName lastName email lastLogin role'),
    EvaluationCycle.countDocuments({ isActive: true }),
    EvaluationCycle.countDocuments({ isActive: true, status: 'active' }),
    EvaluationAssignment.countDocuments({ ...dateFilter, isActive: true }),
    EvaluationAssignment.countDocuments({
      ...dateFilter,
      isActive: true,
      overallStatus: { $in: ['finalized', 'appealed', 'appeal_resolved'] },
    }),
    Evaluation.countDocuments({
      ...dateFilter,
      schemaVersion: 2,
      isActive: true,
      superseded: false,
      status: { $in: ['submitted', 'approved', 'finalized'] },
    }),
  ]);

  return {
    activeUsers,
    recentLogins,
    evaluationMetrics: {
      totalCycles,
      activeCycles,
      totalAssignments,
      finalizedAssignments,
      v2EvaluationsSubmitted,
    },
    message:
      totalAssignments > 0
        ? `Live cycle metrics loaded (${finalizedAssignments}/${totalAssignments} finalized).`
        : 'No v2 evaluation assignments created yet; completion metrics will populate when cycles launch.',
  };
}
