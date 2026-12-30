import { NextResponse } from 'next/server';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';

/**
 * POST /api/admin/users/[id]/approve
 * Approve or reject a pending user registration with full admin audit attribution.
 */
export async function POST(request, { params }) {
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

    const decision = body?.decision;
    const reason = sanitizeString(body?.reason, 300);

    if (!['approve', 'reject'].includes(decision)) {
      return apiError(422, 'Decision must be "approve" or "reject"');
    }

    if (id === auth.user._id.toString() && decision === 'reject') {
      return apiError(400, 'Cannot reject your own account');
    }

    const target = await User.findById(id).select('-password');
    if (!target) {
      return apiError(404, 'User not found');
    }

    if (decision === 'approve' && ['terminated', 'retired', 'suspended'].includes(target.employmentStatus)) {
      return apiError(422, `Cannot approve or activate login account while employmentStatus is "${target.employmentStatus}"`);
    }

    const updateData =
      decision === 'approve'
        ? {
            isActive: true,
            approvalStatus: 'approved',
            approvedBy: auth.user._id,
            approvedAt: new Date(),
            rejectedBy: null,
            rejectedAt: null,
            rejectionReason: '',
          }
        : {
            isActive: false,
            approvalStatus: 'rejected',
            rejectedBy: auth.user._id,
            rejectedAt: new Date(),
            rejectionReason: reason || 'Registration rejected by administrator',
            tokenVersion: (target.tokenVersion ?? 0) + 1,
          };

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select('-password');

    await recordAudit({
      actor: auth.user,
      action: decision === 'approve' ? 'USER_APPROVED' : 'USER_REJECTED',
      targetEntity: 'User',
      targetId: updatedUser._id,
      summary: `Admin ${decision}d account ${updatedUser.employeeId || updatedUser._id}`,
      changes: { decision, isActive: updatedUser.isActive, approvalStatus: updatedUser.approvalStatus },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: decision === 'approve' ? 'Account approved successfully' : 'Account rejected',
      user: updatedUser,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
