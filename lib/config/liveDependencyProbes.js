import net from 'node:net';
import nodemailer from 'nodemailer';
import { buildSignedS3Request } from '../storage/s3ObjectStorage.js';
import { getEmailConfigStatus } from '../notifications/emailAdapter.js';

/**
 * Non-destructive, secret-safe live readiness probes for external infrastructure
 * dependencies (`S3`, `ClamAV`, `SMTP`) invoked by `staging-preflight.mjs --live-probes`.
 */

export async function probeS3BucketConnectivity({
  env = process.env,
  timeoutMs = 4000,
  fetchImpl = fetch,
} = {}) {
  const endpoint = String(env.S3_ENDPOINT || '').trim();
  const region = String(env.S3_REGION || '').trim();
  const bucket = String(env.S3_BUCKET || '').trim();
  const accessKeyId = String(env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.S3_SECRET_ACCESS_KEY || '').trim();

  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
    return { ok: false, error: 's3_configuration_incomplete' };
  }

  const forcePathStyle = String(env.S3_FORCE_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false';
  const allowInsecureHttp =
    String(env.S3_ALLOW_INSECURE_HTTP ?? env.ALLOW_INSECURE_S3_HTTP ?? '')
      .trim()
      .toLowerCase() === 'true';

  let signed;
  try {
    signed = buildSignedS3Request({
      method: 'HEAD',
      endpoint,
      region,
      bucket,
      key: 'healthcheck/__astu_epms_probe__',
      accessKeyId,
      secretAccessKey,
      forcePathStyle,
      allowInsecureHttp,
    });
  } catch {
    return { ok: false, error: 's3_invalid_endpoint_or_config' };
  }

  try {
    const res = await fetchImpl(signed.url, {
      method: 'HEAD',
      headers: signed.headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    // HEAD on a sentinel probe key returns 404 (NoSuchKey) or 200 when SigV4 credentials + bucket succeed.
    if (res.status === 200 || res.status === 404) {
      return { ok: true, status: res.status, bucket };
    }
    return {
      ok: false,
      status: res.status,
      error: res.status === 401 || res.status === 403 ? 's3_auth_or_permission_denied' : `s3_unexpected_http_${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'TimeoutError' ? 's3_probe_timeout' : 's3_network_unreachable',
    };
  }
}

export async function probeClamAvDaemon({
  env = process.env,
  timeoutMs = 4000,
  fetchImpl = fetch,
} = {}) {
  const mode = String(env.EVIDENCE_AV_MODE || '').trim().toLowerCase();

  if (mode === 'clamav_tcp') {
    const host = String(env.CLAMAV_HOST || '').trim();
    const port = Number.parseInt(String(env.CLAMAV_PORT || '3310').trim(), 10);
    if (!host || !Number.isFinite(port) || port <= 0) {
      return { ok: false, mode, error: 'clamav_host_or_port_invalid' };
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const socket = net.createConnection({ host, port });
      const chunks = [];
      socket.setTimeout(timeoutMs);

      socket.on('connect', () => {
        socket.write('zPING\0');
      });
      socket.on('data', (chunk) => {
        chunks.push(chunk);
        const text = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        if (text === 'PONG') {
          socket.end();
          done({ ok: true, mode, response: 'PONG' });
        }
      });
      socket.on('timeout', () => {
        socket.destroy();
        done({ ok: false, mode, error: 'clamav_probe_timeout' });
      });
      socket.on('error', () => {
        socket.destroy();
        done({ ok: false, mode, error: 'clamav_unreachable' });
      });
      socket.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        if (text === 'PONG') {
          done({ ok: true, mode, response: 'PONG' });
        } else {
          done({ ok: false, mode, error: 'clamav_unexpected_response' });
        }
      });
    });
  }

  if (mode === 'http_webhook') {
    const webhookUrl = String(env.EVIDENCE_AV_WEBHOOK_URL || '').trim();
    if (!webhookUrl) {
      return { ok: false, mode, error: 'av_webhook_url_missing' };
    }
    try {
      const headers = {};
      if (env.EVIDENCE_AV_WEBHOOK_TOKEN) {
        headers.Authorization = `Bearer ${env.EVIDENCE_AV_WEBHOOK_TOKEN}`;
      }
      const res = await fetchImpl(webhookUrl, {
        method: 'HEAD',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status < 500) {
        return { ok: true, mode, status: res.status };
      }
      return { ok: false, mode, error: `av_webhook_http_${res.status}` };
    } catch {
      return { ok: false, mode, error: 'av_webhook_unreachable' };
    }
  }

  return { ok: false, mode: mode || 'unconfigured', error: 'av_mode_not_supported_for_live_probe' };
}

export async function probeSmtpRelay({
  env = process.env,
  requireSmtp = false,
  timeoutMs = 5000,
  createTransportImpl = nodemailer.createTransport,
} = {}) {
  const status = getEmailConfigStatus(env);
  if (!status.enabled) {
    if (requireSmtp) {
      return { ok: false, enabled: false, error: 'smtp_required_but_disabled' };
    }
    return { ok: true, enabled: false, skipped: true, reason: 'email_delivery_disabled' };
  }
  if (!status.configured) {
    return { ok: false, enabled: true, error: 'smtp_configuration_incomplete' };
  }

  const transporter = createTransportImpl({
    host: String(env.SMTP_HOST).trim(),
    port: Number(env.SMTP_PORT || 587),
    secure: String(env.SMTP_SECURE || '').toLowerCase() === 'true',
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    auth:
      env.SMTP_USER && env.SMTP_PASS
        ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
        : undefined,
  });

  try {
    await transporter.verify();
    return { ok: true, enabled: true, verified: true };
  } catch {
    return { ok: false, enabled: true, error: 'smtp_verify_failed' };
  } finally {
    if (typeof transporter?.close === 'function') {
      try {
        transporter.close();
      } catch {
        // ignore close failure
      }
    }
  }
}
