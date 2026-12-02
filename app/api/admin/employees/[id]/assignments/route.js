import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import EmploymentAssignment, { ASSIGNMENT_CHANGE_TYPES } from '@/models/EmploymentAssignment';
import { apiError, assertSelfOrRoles, assertTeamScope, handleApiError, requireAuth } from '@/lib/authz';
import { applyEmployeeAssignmentChange, DomainError } from '@/lib/assignments';
import { getCorrelationId } from '@/lib/audit';
import { parsePagination } from '@/lib/pagination';
import {
  isValidObjectId,
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_TYPES,
} from '@/lib/validation';

// GET assignment history for an employee (admin, scoped team-leader, or self)
export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid employee ID');
    }

    await connectDB();

    const targetEmployee = await User.findById(id).select('_id team');
    if (!targetEmployee) {
      return apiError(404, 'Employee not found');
    }

    if (auth.user.role === 'team-leader') {
      const scope = assertTeamScope(auth.user, targetEmployee.team);
      if (!scope.ok) return scope.response;
    } else {
      const ownership = assertSelfOrRoles(auth.user, id, ['admin']);
      if (!ownership.ok) return ownership.response;
    }

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePagination(searchParams, { defaultLimit: 20, maxLimit: 100 });

    const [assignments, total] = await Promise.all([
      EmploymentAssignment.find({ employee: id })
        .populate('department', 'name code unitType')
        .populate('team', 'name code')
        .populate('supervisor', 'firstName lastName email employeeId')
        .populate('changedBy', 'firstName lastName email')
        .sort({ effectiveDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      EmploymentAssignment.countDocuments({ employee: id }),
    ]);

    return NextResponse.json({
      success: true,
      assignments,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

// POST transfer / reassign employee (admin only)
export async function POST(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid employee ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const {
      department,
      team,
      position,
      supervisor,
      employeeCategory,
      employmentType,
      changeType,
      effectiveDate,
      reason,
    } = body || {};

    if (changeType !== undefined && !ASSIGNMENT_CHANGE_TYPES.includes(changeType)) {
      return apiError(422, 'Invalid changeType');
    }
    if (employeeCategory !== undefined && !VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return apiError(422, 'Invalid employeeCategory');
    }
    if (employmentType !== undefined && !VALID_EMPLOYMENT_TYPES.includes(employmentType)) {
      return apiError(422, 'Invalid employmentType');
    }

    const result = await applyEmployeeAssignmentChange({
      employeeId: id,
      departmentId: department,
      teamId: team,
      position,
      supervisorId: supervisor,
      employeeCategory,
      employmentType,
      changeType,
      effectiveDate,
      reason,
      actor: auth.user,
      correlationId: getCorrelationId(request),
    });

    const populatedAssignment = await EmploymentAssignment.findById(result.assignment._id)
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email employeeId')
      .populate('changedBy', 'firstName lastName email');

    return NextResponse.json(
      {
        success: true,
        message: 'Employee assignment updated and history recorded',
        assignment: populatedAssignment,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof DomainError) {
      return apiError(error.status, error.message);
    }
    return handleApiError(error);
  }
}
