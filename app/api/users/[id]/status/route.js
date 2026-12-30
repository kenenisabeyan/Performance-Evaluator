import { NextResponse } from 'next/server';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

export async function PATCH(request, { params }) {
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

    const { isActive, action, reason } = body || {};
    if (typeof isActive !== 'boolean') {
      return apiError(422, 'isActive must be a boolean');
    }

    if (id === auth.user._id.toString() && isActive === false) {
      return apiError(400, 'Cannot deactivate your own account');
    }

    const existing = await User.findById(id).select('-password');
    if (!existing) {
      return apiError(404, 'User not found');
    }

    if (isActive && ['terminated', 'retired', 'suspended'].includes(existing.employmentStatus)) {
      return apiError(422, `Cannot activate login account while employmentStatus is "${existing.employmentStatus}"`);
    }

    const updateData = {
      isActive,
    };

    if (isActive) {
      updateData.approvalStatus = 'approved';
      updateData.approvedBy = auth.user._id;
      updateData.approvedAt = new Date();
      updateData.rejectedBy = null;
      updateData.rejectedAt = null;
      updateData.rejectionReason = '';
    } else {
      updateData.tokenVersion = (existing.tokenVersion ?? 0) + 1;
      if (action === 'reject') {
        updateData.approvalStatus = 'rejected';
        updateData.rejectedBy = auth.user._id;
        updateData.rejectedAt = new Date();
        updateData.rejectionReason = sanitizeString(reason || 'Rejected by administrator', 300);
      }
    }

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    await recordAudit({
      actor: auth.user,
      action: 'USER_STATUS_CHANGED',
      targetEntity: 'User',
      targetId: updatedUser._id,
      summary: `Changed active status of ${updatedUser.employeeId || updatedUser._id} to ${isActive}`,
      changes: { before: { isActive: existing.isActive }, after: { isActive } },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'User status updated successfully',
      user: updatedUser,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
