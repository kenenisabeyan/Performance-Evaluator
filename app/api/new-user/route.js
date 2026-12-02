import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import {
  escapeRegex,
  getDefaultPermissionsForRole,
  isValidEmail,
  isValidObjectId,
  sanitizeString,
  VALID_ROLES,
  validatePasswordStrength,
} from '@/lib/validation';

async function generateUniqueEmployeeId() {
  const count = await User.countDocuments();
  const baseCandidate = `EMP${String(count + 1).padStart(3, '0')}`;
  const exists = await User.exists({ employeeId: baseCandidate });
  if (!exists) return baseCandidate;
  return `EMP${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const formData = await request.formData();

    const fullName = sanitizeString(formData.get('fullName'), 160);
    const email = sanitizeString(formData.get('email'), 160).toLowerCase();
    const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
    const phone = sanitizeString(formData.get('phone'), 40);
    const country = sanitizeString(formData.get('country'), 80);
    const region = sanitizeString(formData.get('region'), 80);
    const position = sanitizeString(formData.get('position'), 100);
    const role = sanitizeString(formData.get('role'), 40);
    const department = sanitizeString(formData.get('department'), 100);
    const team = sanitizeString(formData.get('team'), 100);
    const customEmployeeId = sanitizeString(formData.get('employeeId'), 40);

    if (!fullName || !email || !password || !role || !position) {
      return apiError(400, 'Missing required fields: fullName, email, password, role, position');
    }

    if (!isValidEmail(email)) {
      return apiError(422, 'Invalid email format');
    }

    if (!VALID_ROLES.includes(role)) {
      return apiError(422, 'Invalid role specified');
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError(422, pwCheck.message);
    }

    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const firstName = nameParts[0];
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'Staff';

    await connectDB();

    const existingUser = await User.findOne({ email }).select('_id');
    if (existingUser) {
      return apiError(409, 'User with this email already exists');
    }

    if (customEmployeeId) {
      const existingEmpId = await User.findOne({ employeeId: customEmployeeId }).select('_id');
      if (existingEmpId) {
        return apiError(409, 'Employee ID already exists');
      }
    }

    let resolvedDepartment = null;
    if (department) {
      const deptQuery = [
        { code: department.toUpperCase() },
        { name: new RegExp(`^${escapeRegex(department)}$`, 'i') },
      ];
      if (isValidObjectId(department)) {
        deptQuery.push({ _id: department });
      }
      resolvedDepartment = await Department.findOne({ $or: deptQuery });
    }

    let resolvedTeam = null;
    if (team) {
      const teamQuery = [
        { code: team.toUpperCase() },
        { name: new RegExp(`^${escapeRegex(team)}$`, 'i') },
      ];
      if (isValidObjectId(team)) {
        teamQuery.push({ _id: team });
      }
      resolvedTeam = await Team.findOne({ $or: teamQuery });
    }

    const isActiveFlag = formData.get('isActive') !== 'false';
    const permissions = getDefaultPermissionsForRole(role);

    let newUser = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const employeeId = customEmployeeId || (await generateUniqueEmployeeId());
      try {
        const candidate = new User({
          firstName,
          lastName,
          email,
          password, // Hashed exactly once by User pre('save') hook
          role,
          position,
          phone,
          address: `${country} ${region}`.trim(),
          employeeId,
          isActive: isActiveFlag,
          approvalStatus: isActiveFlag ? 'approved' : 'pending',
          approvedBy: isActiveFlag ? auth.user._id : undefined,
          approvedAt: isActiveFlag ? new Date() : undefined,
          permissions,
          department: resolvedDepartment?._id,
          team: resolvedTeam?._id,
        });
        newUser = await candidate.save();
        break;
      } catch (err) {
        if (err?.code === 11000 && !customEmployeeId && err?.keyPattern?.employeeId && attempt < 2) {
          continue;
        }
        if (err?.code === 11000) {
          return apiError(409, 'User with this email or employee ID already exists');
        }
        throw err;
      }
    }

    if (resolvedDepartment) {
      await Department.findByIdAndUpdate(resolvedDepartment._id, {
        $addToSet: { employees: newUser._id },
      });
    }

    if (resolvedTeam) {
      await Team.findByIdAndUpdate(resolvedTeam._id, {
        $addToSet: { members: newUser._id },
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: 'User registered successfully',
        user: {
          id: newUser._id.toString(),
          employeeId: newUser.employeeId,
          fullName: newUser.fullName,
          email: newUser.email,
          role: newUser.role,
          position: newUser.position,
          isActive: newUser.isActive,
          approvalStatus: newUser.approvalStatus,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
