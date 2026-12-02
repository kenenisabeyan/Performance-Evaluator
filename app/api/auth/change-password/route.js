import { NextResponse } from 'next/server';
import User from '@/models/User';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { validatePasswordStrength } from '@/lib/validation';
import { checkRateLimit, getClientKey } from '@/lib/rateLimit';

export async function POST(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(getClientKey(request, `chgpw:${auth.user._id}`), {
      windowMs: 60_000,
      max: 5,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many password change attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return apiError(400, 'Current password and new password are required');
    }

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      return apiError(422, pwCheck.message);
    }

    if (currentPassword === newPassword) {
      return apiError(422, 'New password must differ from current password');
    }

    const user = await User.findById(auth.user._id);
    if (!user) {
      return apiError(404, 'User not found');
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return apiError(400, 'Current password is incorrect');
    }

    user.password = newPassword; // Hashed once by User pre('save') hook
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();

    await recordAudit({
      actor: auth.user,
      action: 'PASSWORD_CHANGED',
      targetEntity: 'User',
      targetId: user._id,
      summary: `Password changed for ${user.employeeId || user._id}`,
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({
      success: true,
      message: 'Password updated successfully. Please sign in again.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
