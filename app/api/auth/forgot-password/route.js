import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import PasswordResetToken from '@/models/PasswordResetToken';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import {
  checkDistributedRateLimit,
  extractTrustedClientIp,
  getAccountRateLimitKey,
  getClientKey,
  resolveRateLimitMax,
} from '@/lib/rateLimit';
import { isValidEmail } from '@/lib/validation';
import { sendPasswordResetEmail } from '@/lib/notifications/emailAdapter';
import { logServerEvent } from '@/lib/observability/telemetry';

const RESET_TTL_MS = 15 * 60 * 1000;
const OPAQUE_RESPONSE = {
  ok: true,
  message:
    'If an active account matches that email address, password reset instructions have been issued.',
};

export async function POST(request) {
  try {
    const rl = await checkDistributedRateLimit(getClientKey(request, 'auth:forgot'), {
      windowMs: 15 * 60 * 1000,
      max: resolveRateLimitMax(
        process.env.AUTH_FORGOT_IP_MAX_ATTEMPTS ?? process.env.AUTH_FORGOT_MAX_ATTEMPTS,
        30
      ),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const email = String(body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    // Apply account-based throttling identically regardless of account existence (preserves anti-enumeration)
    const acctRl = await checkDistributedRateLimit(
      getAccountRateLimitKey('auth:forgot', email),
      {
        windowMs: 15 * 60 * 1000,
        max: resolveRateLimitMax(
          process.env.AUTH_FORGOT_ACCOUNT_MAX_ATTEMPTS ?? process.env.AUTH_FORGOT_MAX_ATTEMPTS,
          5
        ),
      }
    );
    if (!acctRl.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(acctRl.retryAfterSeconds) } }
      );
    }

    await connectDB();
    const user = await User.findOne({ email }).select('firstName lastName email role isActive').lean();

    if (user && user.isActive) {
      await PasswordResetToken.updateMany(
        { user: user._id, usedAt: null },
        { $set: { usedAt: new Date() } }
      );

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + RESET_TTL_MS);

      await PasswordResetToken.create({
        user: user._id,
        tokenHash,
        expiresAt,
        requestedIp: extractTrustedClientIp(request),
        requestedUserAgent: String(request.headers.get('user-agent') || '').slice(0, 300),
      });

      const baseUrl = String(process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/+$/, '');
      const resetUrl = `${baseUrl}/auth/reset-password?token=${encodeURIComponent(rawToken)}`;

      await sendPasswordResetEmail({
        to: user.email,
        recipientName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Employee',
        resetUrl,
        expiresMinutes: 15,
      });

      await recordAudit({
        actor: { _id: user._id, role: user.role },
        action: 'PASSWORD_RESET_REQUESTED',
        targetEntity: 'User',
        targetId: user._id,
        summary: 'Password reset token requested via self-service',
        correlationId: getCorrelationId(request),
      }).catch(() => {});
    }

    return NextResponse.json(OPAQUE_RESPONSE, { status: 200 });
  } catch (error) {
    logServerEvent({
      level: 'error',
      event: 'forgot_password_failed',
      detail: { errorName: error?.name || 'Error' },
    });
    return NextResponse.json({ error: 'Unable to process password reset request' }, { status: 500 });
  }
}
