import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import {
  escapeRegex,
  isValidObjectId,
  VALID_EMPLOYEE_CATEGORIES,
  VALID_EMPLOYMENT_STATUSES,
  VALID_PERMISSIONS,
  VALID_ROLES,
} from '@/lib/validation';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { parsePagination } from '@/lib/pagination';

const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'firstName', 'lastName', 'employeeId', 'hireDate']);

export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePagination(searchParams, { defaultLimit: 20, maxLimit: 100 });

    const role = searchParams.get('role');
    const department = searchParams.get('department');
    const includeSubunits = searchParams.get('includeSubunits') === 'true';
    const team = searchParams.get('team');
    const isActive = searchParams.get('isActive');
    const approvalStatus = searchParams.get('approvalStatus');
    const employeeCategory = searchParams.get('employeeCategory');
    const employmentStatus = searchParams.get('employmentStatus');
    const search = searchParams.get('search');
    const sortByRaw = searchParams.get('sortBy') || 'createdAt';
    const sortOrderRaw = searchParams.get('sortOrder') || 'desc';

    const sortBy = ALLOWED_SORT_FIELDS.has(sortByRaw) ? sortByRaw : 'createdAt';
    const sortOrder = sortOrderRaw === 'asc' ? 1 : -1;

    const filter = {};

    if (role) {
      if (!VALID_ROLES.includes(role)) return apiError(400, 'Invalid role filter');
      filter.role = role;
    }

    if (department) {
      let targetDeptId = null;
      if (isValidObjectId(department)) {
        targetDeptId = department;
      } else {
        const dept = await Department.findOne({
          $or: [
            { code: department.toUpperCase() },
            { name: new RegExp(`^${escapeRegex(department)}$`, 'i') },
          ],
        }).select('_id');
        if (!dept) {
          return NextResponse.json({
            success: true,
            employees: [],
            pagination: { page, limit, totalEmployees: 0, totalPages: 0, hasNext: false, hasPrev: false },
            statistics: { roles: [], departments: [], total: 0 },
          });
        }
        targetDeptId = dept._id;
      }

      if (includeSubunits) {
        const unitTree = await Department.find({
          $or: [{ _id: targetDeptId }, { ancestors: targetDeptId }],
        }).select('_id');
        filter.department = { $in: unitTree.map((u) => u._id) };
      } else {
        filter.department = targetDeptId;
      }
    }

    if (team) {
      if (team === 'none') {
        filter.team = null;
      } else {
        if (!isValidObjectId(team)) return apiError(400, 'Invalid team filter');
        filter.team = team;
      }
    }

    if (isActive === 'true' || isActive === 'false') {
      filter.isActive = isActive === 'true';
    }

    if (approvalStatus && ['pending', 'approved', 'rejected'].includes(approvalStatus)) {
      filter.approvalStatus = approvalStatus;
    }

    if (employeeCategory) {
      if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
        return apiError(400, 'Invalid employeeCategory filter');
      }
      filter.employeeCategory = employeeCategory;
    }

    if (employmentStatus) {
      if (!VALID_EMPLOYMENT_STATUSES.includes(employmentStatus)) {
        return apiError(400, 'Invalid employmentStatus filter');
      }
      filter.employmentStatus = employmentStatus;
    }

    if (search && search.trim()) {
      const safeSearch = escapeRegex(search.trim().slice(0, 80));
      filter.$or = [
        { firstName: { $regex: safeSearch, $options: 'i' } },
        { lastName: { $regex: safeSearch, $options: 'i' } },
        { email: { $regex: safeSearch, $options: 'i' } },
        { employeeId: { $regex: safeSearch, $options: 'i' } },
        { position: { $regex: safeSearch, $options: 'i' } },
      ];
    }

    const totalEmployees = await User.countDocuments(filter);
    const totalPages = Math.ceil(totalEmployees / limit);

    // Exclude private personal subdocuments (DOB, emergency contact) and credentials from directory list
    const employees = await User.find(filter)
      .select('-password -tokenVersion -administrativeMetadata -emergencyContact')
      .populate('department', 'name code unitType')
      .populate('team', 'name code')
      .populate('supervisor', 'firstName lastName email employeeId')
      .sort({ [sortBy]: sortOrder })
      .skip(skip)
      .limit(limit);

    const stats = await User.aggregate([
      {
        $group: {
          _id: '$role',
          count: { $sum: 1 },
          activeCount: { $sum: { $cond: ['$isActive', 1, 0] } },
        },
      },
      { $sort: { count: -1 } },
    ]);

    const deptStats = await User.aggregate([
      {
        $lookup: {
          from: 'departments',
          localField: 'department',
          foreignField: '_id',
          as: 'deptInfo',
        },
      },
      { $unwind: '$deptInfo' },
      {
        $group: {
          _id: '$deptInfo.name',
          count: { $sum: 1 },
          activeCount: { $sum: { $cond: ['$isActive', 1, 0] } },
        },
      },
      { $sort: { count: -1 } },
    ]);

    return NextResponse.json({
      success: true,
      employees,
      pagination: {
        page,
        limit,
        totalEmployees,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      statistics: {
        roles: stats,
        departments: deptStats,
        total: totalEmployees,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { employeeIds, updates } = body || {};

    if (!Array.isArray(employeeIds) || employeeIds.length === 0 || !updates || typeof updates !== 'object') {
      return apiError(400, 'Employee IDs array and updates object are required');
    }

    if (employeeIds.length > 100) {
      return apiError(400, 'Cannot update more than 100 employees at once');
    }

    if (!employeeIds.every((id) => isValidObjectId(id))) {
      return apiError(400, 'All employeeIds must be valid identifiers');
    }

    const allowedUpdates = ['role', 'permissions', 'isActive', 'department', 'team'];
    const updateKeys = Object.keys(updates);
    if (updateKeys.length === 0) {
      return apiError(400, 'No update fields provided');
    }

    const invalidUpdates = updateKeys.filter((key) => !allowedUpdates.includes(key));
    if (invalidUpdates.length > 0) {
      return apiError(400, `Invalid update fields: ${invalidUpdates.join(', ')}`);
    }

    const sanitizedUpdates = {};

    if (updates.role !== undefined) {
      if (!VALID_ROLES.includes(updates.role)) return apiError(422, 'Invalid role');
      if (employeeIds.includes(auth.user._id.toString()) && updates.role !== 'admin') {
        return apiError(400, 'Cannot demote your own admin account');
      }
      sanitizedUpdates.role = updates.role;
    }

    if (updates.permissions !== undefined) {
      if (!Array.isArray(updates.permissions)) return apiError(422, 'Permissions must be an array');
      const invalidPerms = updates.permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalidPerms.length > 0) {
        return apiError(422, `Invalid permissions: ${invalidPerms.join(', ')}`);
      }
      sanitizedUpdates.permissions = updates.permissions;
    }

    if (updates.isActive !== undefined) {
      if (typeof updates.isActive !== 'boolean') return apiError(422, 'isActive must be boolean');
      if (employeeIds.includes(auth.user._id.toString()) && updates.isActive === false) {
        return apiError(400, 'Cannot deactivate your own account');
      }
      sanitizedUpdates.isActive = updates.isActive;
      if (updates.isActive) {
        sanitizedUpdates.approvalStatus = 'approved';
        sanitizedUpdates.approvedBy = auth.user._id;
        sanitizedUpdates.approvedAt = new Date();
      }
    }

    await connectDB();

    if (updates.isActive === true) {
      const blockedSeparated = await User.find({
        _id: { $in: employeeIds },
        employmentStatus: { $in: ['terminated', 'retired', 'suspended'] },
      }).select('employeeId employmentStatus');
      if (blockedSeparated.length > 0) {
        return apiError(
          422,
          `Cannot activate login account for separated employee(s): ${blockedSeparated.map((u) => u.employeeId || u._id).join(', ')}`
        );
      }
    }

    if (updates.department !== undefined) {
      if (updates.department === null) {
        sanitizedUpdates.department = null;
      } else {
        if (!isValidObjectId(updates.department)) return apiError(400, 'Invalid department ID');
        const deptExists = await Department.findById(updates.department).select('_id isActive');
        if (!deptExists || !deptExists.isActive) return apiError(404, 'Department not found or inactive');
        sanitizedUpdates.department = updates.department;
      }
    }

    if (updates.team !== undefined) {
      if (updates.team === null) {
        sanitizedUpdates.team = null;
      } else {
        if (!isValidObjectId(updates.team)) return apiError(400, 'Invalid team ID');
        const teamExists = await Team.findById(updates.team).select('_id isActive department');
        if (!teamExists || !teamExists.isActive) return apiError(404, 'Team not found or inactive');
        if (updates.department && toIdString(teamExists.department) !== String(updates.department)) {
          return apiError(422, 'Team does not belong to the specified department');
        }
        sanitizedUpdates.team = updates.team;
      }
    }

    const result = await User.updateMany(
      { _id: { $in: employeeIds } },
      { $set: sanitizedUpdates, $inc: { tokenVersion: 1 } }
    );

    await recordAudit({
      actor: auth.user,
      action: 'USER_UPDATED',
      targetEntity: 'User',
      targetId: auth.user._id,
      summary: `Bulk updated ${result.modifiedCount} employee(s)`,
      changes: { employeeIds, updates: sanitizedUpdates },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: `Updated ${result.modifiedCount} employee(s) successfully`,
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
