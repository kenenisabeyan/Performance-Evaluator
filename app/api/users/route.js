import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import EmploymentAssignment from '@/models/EmploymentAssignment';
import { apiError, handleApiError, requireAuth, toIdString } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import {
  getDefaultPermissionsForRole,
  isValidEmail,
  isValidObjectId,
  sanitizeString,
  VALID_PERMISSIONS,
  VALID_ROLES,
  validatePasswordStrength,
} from '@/lib/validation';

// GET all users (admin only)
export async function GET(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const { searchParams } = new URL(request.url);
    const role = searchParams.get('role');
    const department = searchParams.get('department');
    const team = searchParams.get('team');
    const isActive = searchParams.get('isActive');
    const approvalStatus = searchParams.get('approvalStatus');

    const query = {};

    if (role) {
      if (!VALID_ROLES.includes(role)) return apiError(400, 'Invalid role filter');
      query.role = role;
    }
    if (department) {
      if (!isValidObjectId(department)) return apiError(400, 'Invalid department ID');
      query.department = department;
    }
    if (team) {
      if (!isValidObjectId(team)) return apiError(400, 'Invalid team ID');
      query.team = team;
    }
    if (isActive === 'true' || isActive === 'false') {
      query.isActive = isActive === 'true';
    }
    if (approvalStatus && ['pending', 'approved', 'rejected'].includes(approvalStatus)) {
      query.approvalStatus = approvalStatus;
    }

    const limitParam = parseInt(searchParams.get('limit') || '100', 10);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 100;

    const users = await User.find(query)
      .populate('department', 'name code')
      .populate('team', 'name code')
      .select('-password')
      .sort({ createdAt: -1 })
      .limit(limit);

    return NextResponse.json(users);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST create new user (admin only)
export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const firstName = sanitizeString(body?.firstName, 80);
    const lastName = sanitizeString(body?.lastName, 80);
    const email = sanitizeString(body?.email, 160).toLowerCase();
    const password = typeof body?.password === 'string' ? body.password : '';
    const role = sanitizeString(body?.role || 'employee', 40);
    const department = body?.department || undefined;
    const team = body?.team || undefined;
    const employeeId = sanitizeString(body?.employeeId, 40) || undefined;
    const position = sanitizeString(body?.position, 100);
    const phone = sanitizeString(body?.phone, 40);
    const address = sanitizeString(body?.address, 200);
    const permissions = Array.isArray(body?.permissions) ? body.permissions : undefined;

    if (!firstName || !lastName || !email || !password) {
      return apiError(400, 'Missing required fields: firstName, lastName, email, password');
    }
    if (!isValidEmail(email)) {
      return apiError(422, 'Invalid email format');
    }
    if (!VALID_ROLES.includes(role)) {
      return apiError(422, 'Invalid role');
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError(422, pwCheck.message);
    }

    if (permissions) {
      const invalidPerms = permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalidPerms.length > 0) {
        return apiError(422, `Invalid permissions: ${invalidPerms.join(', ')}`);
      }
    }

    await connectDB();

    const existingUser = await User.findOne({ email }).select('_id');
    if (existingUser) {
      return apiError(409, 'User with this email already exists');
    }

    if (employeeId) {
      const existingEmployeeId = await User.findOne({ employeeId }).select('_id');
      if (existingEmployeeId) {
        return apiError(409, 'Employee ID already exists');
      }
    }

    if (department) {
      if (!isValidObjectId(department)) return apiError(400, 'Invalid department ID');
      const deptExists = await Department.findById(department).select('_id isActive');
      if (!deptExists || !deptExists.isActive) return apiError(404, 'Department not found or inactive');
    }

    if (team) {
      if (!isValidObjectId(team)) return apiError(400, 'Invalid team ID');
      const teamExists = await Team.findById(team).select('_id isActive department');
      if (!teamExists || !teamExists.isActive) return apiError(404, 'Team not found or inactive');
      if (department && toIdString(teamExists.department) !== String(department)) {
        return apiError(422, 'Team does not belong to the specified department');
      }
    }

    const isActiveFlag = typeof body?.isActive === 'boolean' ? body.isActive : true;

    const user = new User({
      firstName,
      lastName,
      email,
      password, // Hashed once via User pre('save')
      role,
      department,
      team,
      employeeId,
      position,
      phone,
      address,
      isActive: isActiveFlag,
      approvalStatus: isActiveFlag ? 'approved' : 'pending',
      approvedBy: isActiveFlag ? auth.user._id : undefined,
      approvedAt: isActiveFlag ? new Date() : undefined,
      permissions: permissions || getDefaultPermissionsForRole(role),
    });

    await user.save();

    if (department) {
      await Department.findByIdAndUpdate(department, { $addToSet: { employees: user._id } });
      await EmploymentAssignment.create({
        employee: user._id,
        department,
        team: team || null,
        position: position || '',
        changeType: 'initial',
        effectiveDate: new Date(),
        isCurrent: true,
        reason: 'Initial user creation assignment',
        changedBy: auth.user._id,
      });
    }
    if (team) {
      await Team.findByIdAndUpdate(team, { $addToSet: { members: user._id } });
    }

    await recordAudit({
      actor: auth.user,
      action: 'USER_CREATED',
      targetEntity: 'User',
      targetId: user._id,
      summary: `Admin created user ${user.employeeId || user._id} (${user.role})`,
      changes: { employeeId: user.employeeId, role: user.role, department: department || null, team: team || null },
      correlationId: getCorrelationId(request),
    });

    const userResponse = user.toObject();
    delete userResponse.password;

    return NextResponse.json(userResponse, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
