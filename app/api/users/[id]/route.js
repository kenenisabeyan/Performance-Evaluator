import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';
import { apiError, assertSelfOrRoles, handleApiError, requireAuth } from '@/lib/authz';
import { isValidObjectId, sanitizeString, VALID_PERMISSIONS, VALID_ROLES } from '@/lib/validation';

// GET user by ID (self or admin)
export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid user ID');
    }

    const ownership = assertSelfOrRoles(auth.user, id, ['admin']);
    if (!ownership.ok) return ownership.response;

    await connectDB();

    const user = await User.findById(id)
      .populate('department', 'name code')
      .populate('team', 'name code')
      .select('-password');

    if (!user) {
      return apiError(404, 'User not found');
    }

    return NextResponse.json(user);
  } catch (error) {
    return handleApiError(error);
  }
}

// PUT update user (admin only, strictly whitelisted fields, no direct password writes)
export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid user ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'Invalid request payload');
    }

    if (body.password !== undefined) {
      return apiError(400, 'Password cannot be updated through this endpoint');
    }

    const allowedKeys = new Set([
      'firstName',
      'lastName',
      'position',
      'phone',
      'address',
      'department',
      'team',
      'role',
      'isActive',
      'permissions',
    ]);

    const disallowedKeys = Object.keys(body).filter((key) => !allowedKeys.has(key));
    if (disallowedKeys.length > 0) {
      return apiError(400, `Disallowed or protected fields: ${disallowedKeys.join(', ')}`);
    }

    await connectDB();

    const targetUser = await User.findById(id).select('-password');
    if (!targetUser) {
      return apiError(404, 'User not found');
    }

    const updateData = {};
    let shouldBumpTokenVersion = false;

    if (body.firstName !== undefined) {
      const firstName = sanitizeString(body.firstName, 80);
      if (!firstName) return apiError(422, 'firstName cannot be empty');
      updateData.firstName = firstName;
    }
    if (body.lastName !== undefined) {
      const lastName = sanitizeString(body.lastName, 80);
      if (!lastName) return apiError(422, 'lastName cannot be empty');
      updateData.lastName = lastName;
    }
    if (body.position !== undefined) {
      updateData.position = sanitizeString(body.position, 100);
    }
    if (body.phone !== undefined) {
      updateData.phone = sanitizeString(body.phone, 40);
    }
    if (body.address !== undefined) {
      updateData.address = sanitizeString(body.address, 200);
    }

    if (body.department !== undefined) {
      if (body.department === null || body.department === '') {
        updateData.department = null;
      } else {
        if (!isValidObjectId(body.department)) return apiError(400, 'Invalid department ID');
        const deptExists = await Department.findById(body.department).select('_id');
        if (!deptExists) return apiError(404, 'Department not found');
        updateData.department = body.department;
      }
      shouldBumpTokenVersion = true;
    }

    if (body.team !== undefined) {
      if (body.team === null || body.team === '') {
        updateData.team = null;
      } else {
        if (!isValidObjectId(body.team)) return apiError(400, 'Invalid team ID');
        const teamExists = await Team.findById(body.team).select('_id');
        if (!teamExists) return apiError(404, 'Team not found');
        updateData.team = body.team;
      }
      shouldBumpTokenVersion = true;
    }

    if (body.role !== undefined) {
      if (!VALID_ROLES.includes(body.role)) {
        return apiError(422, 'Invalid role');
      }
      if (id === auth.user._id.toString() && body.role !== 'admin') {
        return apiError(400, 'Cannot demote your own admin account');
      }
      if (body.role !== targetUser.role) {
        shouldBumpTokenVersion = true;
      }
      updateData.role = body.role;
    }

    if (body.permissions !== undefined) {
      if (!Array.isArray(body.permissions)) {
        return apiError(422, 'Permissions must be an array');
      }
      const invalidPerms = body.permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalidPerms.length > 0) {
        return apiError(422, `Invalid permissions: ${invalidPerms.join(', ')}`);
      }
      updateData.permissions = body.permissions;
      shouldBumpTokenVersion = true;
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        return apiError(422, 'isActive must be a boolean');
      }
      if (id === auth.user._id.toString() && body.isActive === false) {
        return apiError(400, 'Cannot deactivate your own account');
      }
      updateData.isActive = body.isActive;
      if (body.isActive && targetUser.approvalStatus === 'pending') {
        updateData.approvalStatus = 'approved';
        updateData.approvedBy = auth.user._id;
        updateData.approvedAt = new Date();
      }
      if (!body.isActive) {
        shouldBumpTokenVersion = true;
      }
    }

    if (shouldBumpTokenVersion) {
      updateData.tokenVersion = (targetUser.tokenVersion ?? 0) + 1;
    }

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    return NextResponse.json({
      success: true,
      message: 'User updated successfully',
      user: updatedUser,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid user ID');
    }

    if (id === auth.user._id.toString()) {
      return apiError(400, 'Cannot delete your own account');
    }

    await connectDB();

    const deletedUser = await User.findByIdAndDelete(id);
    if (!deletedUser) {
      return apiError(404, 'User not found');
    }

    return NextResponse.json({
      success: true,
      message: 'User deleted successfully',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
