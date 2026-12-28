import nodemailer from 'nodemailer';
import { incrementTelemetryCounter, logServerEvent } from '../observability/telemetry.js';

const DEFAULT_SMTP_TIMEOUT_MS = 5000;
const MAX_SMTP_TIMEOUT_MS = 15000;

export function resolveSmtpTimeoutMs(env = process.env, overrideMs = undefined) {
  const candidate = overrideMs ?? env.SMTP_TIMEOUT_MS;
  if (candidate === undefined || candidate === null || String(candidate).trim() === '') {
    return DEFAULT_SMTP_TIMEOUT_MS;
  }
  const parsed = Number.parseInt(String(candidate).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1000) return DEFAULT_SMTP_TIMEOUT_MS;
  return Math.min(MAX_SMTP_TIMEOUT_MS, parsed);
}

function isTransientSmtpError(err) {
  const code = String(err?.code || '').toUpperCase();
  if (['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'EAI_AGAIN', 'ECONNREFUSED'].includes(code)) {
    return true;
  }
  const smtpCode = Number(err?.responseCode || 0);
  return smtpCode >= 400 && smtpCode < 500;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getEmailConfigStatus(env = process.env) {
  const enabled = String(env.ENABLE_EMAIL_DELIVERY || '').toLowerCase() === 'true';
  const host = String(env.SMTP_HOST || '').trim();
  const port = Number(env.SMTP_PORT || 587);
  const from = String(env.SMTP_FROM || '').trim();
  const configured = enabled && Boolean(host) && Boolean(from);

  return {
    enabled,
    configured,
    mode: configured ? 'smtp' : 'not_configured',
    hostPresent: Boolean(host),
    port,
    fromPresent: Boolean(from),
  };
}

export async function sendTransactionalEmail({
  to,
  subject,
  text,
  html,
  env = process.env,
  createTransportImpl = null,
  timeoutMs = undefined,
  retryDelayMs = 150,
} = {}) {
  const status = getEmailConfigStatus(env);
  if (!status.configured) {
    return {
      ok: false,
      emailStatus: 'not_configured',
      reason: 'External SMTP delivery is disabled or unconfigured (ENABLE_EMAIL_DELIVERY / SMTP_HOST / SMTP_FROM)',
    };
  }

  const boundedTimeoutMs = resolveSmtpTimeoutMs(env, timeoutMs);
  const factory = createTransportImpl || nodemailer.createTransport;
  const maxAttempts = 2;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let transporter = null;
    try {
      transporter = factory({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 587),
        secure: String(env.SMTP_SECURE || '').toLowerCase() === 'true',
        connectionTimeout: boundedTimeoutMs,
        greetingTimeout: boundedTimeoutMs,
        socketTimeout: boundedTimeoutMs,
        auth:
          env.SMTP_USER && env.SMTP_PASS
            ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
            : undefined,
      });

      const info = await transporter.sendMail({
        from: env.SMTP_FROM,
        to,
        subject,
        text,
        html,
      });

      incrementTelemetryCounter('emailSent');
      return {
        ok: true,
        emailStatus: 'sent',
        attempts: attempt,
        messageId: info?.messageId || null,
      };
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts && isTransientSmtpError(error)) {
        if (retryDelayMs > 0) {
          await new Promise((r) => setTimeout(r, retryDelayMs));
        }
        continue;
      }
      break;
    } finally {
      if (typeof transporter?.close === 'function') {
        try {
          transporter.close();
        } catch {
          // ignore transport close error
        }
      }
    }
  }

  incrementTelemetryCounter('emailFailures');
  logServerEvent({
    level: 'warn',
    event: 'smtp_delivery_failed',
    detail: {
      errorCode: lastError?.code || null,
      responseCode: lastError?.responseCode || null,
    },
  });
  return {
    ok: false,
    emailStatus: 'failed',
    reason: lastError?.message || 'SMTP send failed',
  };
}

export async function sendPasswordResetEmail({
  to,
  recipientName = 'Employee',
  resetUrl,
  expiresMinutes = 15,
  env = process.env,
  createTransportImpl = null,
}) {
  const safeName = escapeHtml(recipientName);
  const safeUrl = escapeHtml(resetUrl);
  const subject = 'ASTU-EPMS Password Reset Instructions';
  const text =
    `Hello ${recipientName},\n\n` +
    `A password reset was requested for your ASTU-EPMS account. ` +
    `Use the link below within ${expiresMinutes} minutes:\n${resetUrl}\n\n` +
    `If you did not request this reset, you can safely ignore this message.\n`;

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 560px;">
      <h2 style="color: #3b41c5;">ASTU-EPMS Password Reset</h2>
      <p>Hello ${safeName},</p>
      <p>A password reset was requested for your ASTU-EPMS account. This link expires in ${Number(expiresMinutes)} minutes:</p>
      <p><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#3b41c5;color:#ffffff;text-decoration:none;border-radius:6px;">Reset Password</a></p>
      <p style="font-size:12px;color:#64748b;">If you did not request this reset, please ignore this email.</p>
    </div>
  `;

  return sendTransactionalEmail({
    to,
    subject,
    text,
    html,
    env,
    createTransportImpl,
  });
}

export async function sendEvaluationNotificationEmail({
  to,
  recipientName = 'Employee',
  title,
  message,
  actionUrl,
  env = process.env,
  createTransportImpl = null,
}) {
  const safeName = escapeHtml(recipientName);
  const safeTitle = escapeHtml(title);
  const safeMsg = escapeHtml(message);
  const safeUrl = escapeHtml(actionUrl);

  const text = `Hello ${recipientName},\n\n${title}\n${message}\n\nOpen in ASTU-EPMS: ${actionUrl}\n`;
  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 560px;">
      <h3 style="color: #3b41c5;">ASTU-EPMS Notification</h3>
      <p>Hello ${safeName},</p>
      <p><strong>${safeTitle}</strong></p>
      <p>${safeMsg}</p>
      ${actionUrl ? `<p><a href="${safeUrl}">View in ASTU-EPMS</a></p>` : ''}
    </div>
  `;

  return sendTransactionalEmail({
    to,
    subject: `ASTU-EPMS: ${String(title || 'Notification').slice(0, 120)}`,
    text,
    html,
    env,
    createTransportImpl,
  });
}
