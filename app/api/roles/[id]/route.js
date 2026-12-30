import { NextResponse } from 'next/server';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { isValidObjectId, VALID_PERMISSIONS, VALID_ROLES } from '@/lib/validation';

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

    const { role, permissions, isActive } = body || {};

    const user = await User.findById(id).select('-password');
    if (!user) {
      return apiError(404, 'User not found');
    }

    if (role !== undefined) {
      if (!VALID_ROLES.includes(role)) {
        return apiError(422, 'Invalid role');
      }
      if (id === auth.user._id.toString() && role !== 'admin') {
        return apiError(400, 'Cannot demote your own admin account');
      }
    }

    if (permissions !== undefined) {
      if (!Array.isArray(permissions)) {
        return apiError(422, 'Permissions must be an array');
      }
      const invalidPermissions = permissions.filter((p) => !VALID_PERMISSIONS.includes(p));
      if (invalidPermissions.length > 0) {
        return apiError(422, `Invalid permissions: ${invalidPermissions.join(', ')}`);
      }
    }

    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return apiError(422, 'isActive must be a boolean');
      }
      if (id === auth.user._id.toString() && isActive === false) {
        return apiError(400, 'Cannot deactivate your own account');
      }
      if (isActive && ['terminated', 'retired', 'suspended'].includes(user.employmentStatus)) {
        return apiError(422, `Cannot activate login account while employmentStatus is "${user.employmentStatus}"`);
      }
    }

    const updateData = {};
    if (role !== undefined) updateData.role = role;
    if (permissions !== undefined) updateData.permissions = permissions;
    if (typeof isActive === 'boolean') {
      updateData.isActive = isActive;
      if (isActive && user.approvalStatus === 'pending') {
        updateData.approvalStatus = 'approved';
        updateData.approvedBy = auth.user._id;
        updateData.approvedAt = new Date();
      }
    }

    if (Object.keys(updateData).length > 0) {
      updateData.tokenVersion = (user.tokenVersion ?? 0) + 1;
    }

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    await recordAudit({
      actor: auth.user,
      action: role !== undefined && role !== user.role ? 'ROLE_CHANGED' : 'USER_UPDATED',
      targetEntity: 'User',
      targetId: updatedUser._id,
      summary: `Updated role/access for ${updatedUser.employeeId || updatedUser._id}`,
      changes: { before: { role: user.role, isActive: user.isActive }, after: updateData },
      correlationId: getCorrelationId(request),
    });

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

    const user = await User.findById(id).select('_id tokenVersion isActive employeeId');
    if (!user) {
      return apiError(404, 'User not found');
    }

    if (user._id.toString() === auth.user._id.toString()) {
      return apiError(400, 'Cannot delete your own account');
    }

    await User.findByIdAndUpdate(id, {
      $set: { isActive: false },
      $inc: { tokenVersion: 1 },
    });

    await recordAudit({
      actor: auth.user,
      action: 'USER_STATUS_CHANGED',
      targetEntity: 'User',
      targetId: user._id,
      summary: `Deactivated account ${user.employeeId || user._id}`,
      changes: { before: { isActive: user.isActive }, after: { isActive: false } },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'User deactivated successfully',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
