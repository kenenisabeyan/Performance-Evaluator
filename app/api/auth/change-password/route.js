import { NextResponse } from 'next/server';
import User from '@/models/User';
import PasswordResetToken from '@/models/PasswordResetToken';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { validatePasswordStrength } from '@/lib/validation';
import {
  checkDistributedRateLimit,
  getAccountRateLimitKey,
  getClientKey,
  resolveRateLimitMax,
} from '@/lib/rateLimit';

const CHANGE_PASSWORD_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const ipRate = await checkDistributedRateLimit(getClientKey(request, 'auth:chgpw'), {
      windowMs: CHANGE_PASSWORD_WINDOW_MS,
      max: resolveRateLimitMax(
        process.env.AUTH_CHGPW_IP_MAX_ATTEMPTS ?? process.env.AUTH_CHGPW_MAX_ATTEMPTS,
        30
      ),
    });
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: 'Too many password change attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(ipRate.retryAfterSeconds) } }
      );
    }

    const accountIdentifier = auth.user.email || String(auth.user._id);
    const accountRate = await checkDistributedRateLimit(
      getAccountRateLimitKey('auth:chgpw', accountIdentifier),
      {
        windowMs: CHANGE_PASSWORD_WINDOW_MS,
        max: resolveRateLimitMax(
          process.env.AUTH_CHGPW_ACCOUNT_MAX_ATTEMPTS ?? process.env.AUTH_CHGPW_MAX_ATTEMPTS,
          5
        ),
      }
    );
    if (!accountRate.allowed) {
      return NextResponse.json(
        { error: 'Too many password change attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(accountRate.retryAfterSeconds) } }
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

    await PasswordResetToken.updateMany(
      { user: user._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );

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
