import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getDefaultPermissionsForRole, VALID_PERMISSIONS, VALID_ROLES } from '@/lib/validation';

export async function GET() {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    await connectDB();

    const users = await User.find({}, 'firstName lastName email role position permissions isActive employeeId')
      .populate('department', 'name')
      .populate('team', 'name');

    const rolesData = {
      admin: { role: 'admin', description: getRoleDescription('admin'), permissions: getDefaultPermissionsForRole('admin'), users: [] },
      'team-leader': { role: 'team-leader', description: getRoleDescription('team-leader'), permissions: getDefaultPermissionsForRole('team-leader'), users: [] },
      employee: { role: 'employee', description: getRoleDescription('employee'), permissions: getDefaultPermissionsForRole('employee'), users: [] },
    };

    for (const user of users) {
      const role = user.role;
      if (!rolesData[role]) {
        rolesData[role] = {
          role,
          description: getRoleDescription(role),
          permissions: getDefaultPermissionsForRole(role),
          users: [],
        };
      }
      rolesData[role].users.push({
        id: user._id,
        name: user.fullName,
        email: user.email,
        position: user.position,
        isActive: user.isActive,
        employeeId: user.employeeId,
        department: user.department?.name || 'Not Assigned',
        team: user.team?.name || 'Not Assigned',
      });
    }

    return NextResponse.json({
      success: true,
      roles: Object.values(rolesData),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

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

    const { role, permissions } = body || {};

    if (!role || !Array.isArray(permissions)) {
      return apiError(400, 'Role and permissions array are required');
    }

    if (!VALID_ROLES.includes(role)) {
      return apiError(422, 'Invalid role');
    }

    const invalidPermissions = permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
    if (invalidPermissions.length > 0) {
      return apiError(422, `Invalid permissions: ${invalidPermissions.join(', ')}`);
    }

    return NextResponse.json({
      success: true,
      message: 'Role configuration validated. Note: Roles are predefined in the system.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}

function getRoleDescription(role) {
  const descriptions = {
    admin: 'Full system access with user management capabilities',
    'team-leader': 'Team management with task creation and evaluation rights',
    employee: 'Basic employee with self and peer evaluation rights',
  };
  return descriptions[role] || 'Custom role';
}
