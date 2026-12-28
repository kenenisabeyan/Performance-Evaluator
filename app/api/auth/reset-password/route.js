import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import PasswordResetToken from '@/models/PasswordResetToken';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { checkDistributedRateLimit, getClientKey, resolveRateLimitMax } from '@/lib/rateLimit';
import { validatePasswordStrength } from '@/lib/validation';
import { logServerEvent } from '@/lib/observability/telemetry';

export async function POST(request) {
  try {
    const rl = await checkDistributedRateLimit(getClientKey(request, 'auth:reset'), {
      windowMs: 15 * 60 * 1000,
      max: resolveRateLimitMax(
        process.env.AUTH_RESET_IP_MAX_ATTEMPTS ?? process.env.AUTH_RESET_MAX_ATTEMPTS,
        30
      ),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawToken = String(body?.token || '').trim();
    const newPassword = String(body?.password || '');

    if (!rawToken || !/^[a-f0-9]{64}$/i.test(rawToken)) {
      return NextResponse.json(
        { error: 'Invalid or malformed password reset token.' },
        { status: 400 }
      );
    }

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      return NextResponse.json({ error: pwCheck.message }, { status: 400 });
    }

    await connectDB();
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    // Atomically claim the single-use token so concurrent replays cannot reuse it
    const claimedToken = await PasswordResetToken.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { usedAt: new Date() } },
      { new: true }
    );

    if (!claimedToken) {
      return NextResponse.json(
        { error: 'Password reset token is invalid or has expired.' },
        { status: 400 }
      );
    }

    const user = await User.findById(claimedToken.user);
    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: 'Account is inactive or unavailable for password reset.' },
        { status: 403 }
      );
    }

    // Set plaintext password so UserSchema pre('save') hashes once cleanly, and bump tokenVersion
    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await PasswordResetToken.updateMany(
      { user: user._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );

    await recordAudit({
      actor: { _id: user._id, role: user.role },
      action: 'PASSWORD_RESET_COMPLETED',
      targetEntity: 'User',
      targetId: user._id,
      summary: 'Password reset completed; active sessions revoked via tokenVersion increment',
      changes: { after: { tokenVersion: user.tokenVersion } },
      correlationId: getCorrelationId(request),
    }).catch(() => {});

    return NextResponse.json(
      { ok: true, message: 'Password updated successfully. You may now sign in with your new password.' },
      { status: 200 }
    );
  } catch (error) {
    logServerEvent({
      level: 'error',
      event: 'reset_password_failed',
      detail: { errorName: error?.name || 'Error' },
    });
    return NextResponse.json({ error: 'Unable to reset password' }, { status: 500 });
  }
}
