/**
 * Non-destructive post-deployment HTTP/HTTPS security, TLS, cookie, health, and read-only RBAC smoke verifier
 * (Phase D / Phase H Steps 11–14).
 *
 * Security Guarantees:
 * - Executes strictly HTTP/HTTPS GET requests with bounded timeouts (`AbortSignal.timeout`) and `redirect: 'manual'`.
 * - Enforces real TLS certificate verification (`rejectUnauthorized: true`, TLS 1.2+/1.3) for HTTPS targets.
 * - Verifies `Strict-Transport-Security`, `Secure`/`HttpOnly`/`SameSite` cookie attributes, and HTTP->HTTPS redirects.
 * - Never sends or accepts secrets/tokens/cookies via CLI arguments; reads optional auth material from env only.
 * - Never mutates records, creates users, submits forms, or authorizes deployments.
 */
import net from 'node:net';
import tls from 'node:tls';
import { redactSensitiveText } from '../security/redaction.js';

export const ALLOWED_SMOKE_TARGETS = new Set([
  'local_dev',
  'isolated_test',
  'staging',
  'production',
]);

const FORBIDDEN_SECRET_CLI_FLAGS = [
  '--token',
  '--health-token',
  '--cookie',
  '--password',
  '--secret',
  '--auth',
];

export function parseSmokeCliArgs(argv = []) {
  let url = '';
  let target = '';
  let timeoutMs = null;
  let expectHsts = null;
  let expectRedisStrict = null;
  let expectObjectStorage = null;
  let requireAuthRbac = false;
  let httpRedirectUrl = '';

  for (const arg of argv) {
    const lower = String(arg || '').toLowerCase();
    const flagName = lower.split('=')[0];
    if (FORBIDDEN_SECRET_CLI_FLAGS.includes(flagName)) {
      return {
        ok: false,
        code: 'SMOKE_SECRET_IN_CLI_ARGS_PROHIBITED',
        message: `Passing "${flagName}" on the command line is prohibited; supply tokens or session cookies via environment variables only.`,
      };
    }

    if (arg.startsWith('--url=')) {
      url = arg.slice('--url='.length).trim();
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length).trim().toLowerCase();
    } else if (arg.startsWith('--http-redirect-url=')) {
      httpRedirectUrl = arg.slice('--http-redirect-url='.length).trim();
    } else if (arg.startsWith('--timeout-ms=')) {
      const parsed = Number.parseInt(arg.slice('--timeout-ms='.length).trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 100 || parsed > 60000) {
        return {
          ok: false,
          code: 'SMOKE_INVALID_TIMEOUT',
          message: '--timeout-ms must be an integer between 100 and 60000.',
        };
      }
      timeoutMs = parsed;
    } else if (arg === '--expect-hsts') {
      expectHsts = true;
    } else if (arg === '--expect-redis-strict') {
      expectRedisStrict = true;
    } else if (arg === '--expect-object-storage') {
      expectObjectStorage = true;
    } else if (arg === '--require-authenticated-rbac') {
      requireAuthRbac = true;
    } else {
      return {
        ok: false,
        code: 'SMOKE_UNKNOWN_ARGUMENT',
        message: `Unsupported CLI argument "${redactSensitiveText(arg)}".`,
      };
    }
  }

  return {
    ok: true,
    url,
    target,
    timeoutMs,
    expectHsts,
    expectRedisStrict,
    expectObjectStorage,
    requireAuthRbac,
    httpRedirectUrl,
  };
}

export function validateSmokeTargetAndUrl({ rawUrl, target }) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  if (!ALLOWED_SMOKE_TARGETS.has(normalizedTarget)) {
    return {
      ok: false,
      code: 'SMOKE_INVALID_TARGET',
      message: `Invalid deployment classification "${redactSensitiveText(normalizedTarget)}". Expected one of: local_dev, isolated_test, staging, production.`,
    };
  }

  const trimmedUrl = String(rawUrl || '').trim();
  if (!trimmedUrl) {
    return {
      ok: false,
      code: 'SMOKE_URL_MISSING',
      message: 'Explicit deployment URL (--url=... or SMOKE_BASE_URL) is required.',
    };
  }

  let parsed;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    return {
      ok: false,
      code: 'SMOKE_URL_INVALID',
      message: 'Deployment URL is malformed.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: 'SMOKE_URL_CREDENTIALS_PROHIBITED',
      message: 'Deployment URL must not contain embedded username or password credentials.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'SMOKE_URL_SCHEME_INVALID',
      message: 'Deployment URL must use http: or https:.',
    };
  }

  if (normalizedTarget === 'production' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'SMOKE_PRODUCTION_HTTPS_REQUIRED',
      message: 'Production deployment smoke verification strictly requires HTTPS.',
    };
  }

  if (normalizedTarget === 'staging' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'SMOKE_STAGING_HTTPS_REQUIRED',
      message: 'Staging deployment smoke verification strictly requires HTTPS.',
    };
  }

  const isLocalHost = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
    parsed.hostname.toLowerCase()
  );
  if (
    (normalizedTarget === 'local_dev' || normalizedTarget === 'isolated_test') &&
    parsed.protocol === 'http:' &&
    !isLocalHost
  ) {
    return {
      ok: false,
      code: 'SMOKE_NON_LOCAL_HTTP_PROHIBITED',
      message: `Target classification "${normalizedTarget}" permits plaintext HTTP only on localhost/loopback addresses.`,
    };
  }

  return {
    ok: true,
    target: normalizedTarget,
    baseUrl: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`,
    origin: parsed.origin,
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || '',
    hostHeader: parsed.host,
  };
}

/**
 * Verifies live TLS handshake, certificate validity, SAN/hostname match, and TLS >= 1.2
 * WITHOUT ever disabling `rejectUnauthorized`. Supports `NODE_EXTRA_CA_CERTS` or explicit
 * test `ca` PEM strictly via options without weakening production verification.
 */
export function verifyHttpsTlsCertificate({ hostname, port = 443, timeoutMs = 5000 }) {
  return new Promise((resolve) => {
    const cleanHost = hostname.replace(/^\[|\]$/g, '');
    const numericPort = Number(port) || 443;
    const isIpHost = net.isIP(cleanHost) !== 0;

    const connectOpts = {
      host: cleanHost,
      port: numericPort,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      ...(isIpHost ? {} : { servername: cleanHost }),
    };

    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      resolve(payload);
    };

    const socket = tls.connect(connectOpts, () => {
      try {
        const authorized = socket.authorized;
        const authError = socket.authorizationError || null;
        const protocol = socket.getProtocol();
        const cert = socket.getPeerCertificate(false);
        const validToMs = cert?.valid_to ? Date.parse(cert.valid_to) : NaN;
        const notExpired = Number.isFinite(validToMs) && validToMs > Date.now();
        socket.end();

        if (!authorized || !notExpired) {
          finish({
            ok: false,
            code: authError || (notExpired ? 'TLS_UNAUTHORIZED' : 'TLS_CERT_EXPIRED'),
            protocol,
            authorized,
          });
          return;
        }
        finish({
          ok: true,
          protocol,
          authorized,
          validTo: cert?.valid_to || null,
        });
      } catch (err) {
        socket.destroy();
        finish({ ok: false, code: err?.code || 'TLS_INSPECT_FAILED', authorized: false });
      }
    });

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      finish({ ok: false, code: 'TLS_HANDSHAKE_TIMEOUT', authorized: false });
    });

    socket.on('error', (err) => {
      finish({
        ok: false,
        code: err?.code || 'TLS_ERROR',
        message: redactSensitiveText(err?.message || 'TLS handshake failed'),
        authorized: false,
      });
    });
  });
}

function findLeakIndicators(text, secretValues = []) {
  const s = String(text || '');
  const leaks = [];
  if (/mongodb(?:\+srv)?:\/\//i.test(s)) leaks.push('mongo_uri');
  if (/MONGODB_URI|NEXTAUTH_SECRET|REDIS_REST_TOKEN|S3_SECRET_ACCESS_KEY/i.test(s)) {
    leaks.push('env_secret_name');
  }
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(s)) leaks.push('email_pii');
  for (const secret of secretValues) {
    const val = String(secret || '').trim();
    if (val.length >= 6 && s.includes(val)) {
      leaks.push('provided_secret_echo');
    }
  }
  return Array.from(new Set(leaks));
}

function checkSameOriginRedirect(locationHeader, expectedOrigin) {
  if (!locationHeader) return { ok: true, targetPath: null };
  try {
    const resolved = new URL(locationHeader, expectedOrigin);
    if (resolved.origin !== expectedOrigin) {
      return { ok: false, reason: 'cross_origin_redirect_blocked' };
    }
    return { ok: true, targetPath: resolved.pathname };
  } catch {
    return { ok: false, reason: 'invalid_redirect_location' };
  }
}

function getSetCookieHeaders(headers) {
  if (typeof headers?.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const single = headers?.get?.('set-cookie');
  return single ? [single] : [];
}

async function safeGet({
  url,
  headers = {},
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.code = 'SMOKE_REQUEST_TIMEOUT';
    controller.abort(err);
  }, timeoutMs);

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: true, res, text, json };
  } catch (err) {
    const isAbort = err?.name === 'AbortError' || err?.code === 'SMOKE_REQUEST_TIMEOUT';
    return {
      ok: false,
      errorCode: isAbort ? 'SMOKE_REQUEST_TIMEOUT' : err?.code || 'SMOKE_FETCH_FAILED',
      errorMessage: redactSensitiveText(err?.message || 'Request failed'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runDeploymentSmokeChecks({
  baseUrl,
  target,
  timeoutMs = 5000,
  healthCheckToken = '',
  sessionCookies = {},
  expectedConfig = {},
  requireAuthRbac = false,
  httpRedirectUrl = '',
  fetchImpl = globalThis.fetch,
  tlsVerifyFn = verifyHttpsTlsCertificate,
} = {}) {
  const validation = validateSmokeTargetAndUrl({ rawUrl: baseUrl, target });
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.code,
      message: validation.message,
      targetClassification: target || null,
      checks: [],
      summary: { pass: 0, fail: 1, blocked: 0, skipped: 0 },
    };
  }

  const secretBag = [
    healthCheckToken,
    sessionCookies?.admin,
    sessionCookies?.teamLeader,
    sessionCookies?.employee,
  ].filter(Boolean);

  const origin = validation.origin;
  const normalizedBase = validation.baseUrl;
  const isProd = validation.target === 'production';
  const isHttps = validation.protocol === 'https:';
  const expectHsts = expectedConfig.hsts === true || isProd;
  const expectObjectStorage =
    expectedConfig.objectStorage === true || isProd || validation.target === 'staging';
  const expectRedisStrict =
    expectedConfig.redisStrict === true || isProd || validation.target === 'staging';

  const checks = [];
  const pushCheck = (id, category, status, detail, extra = {}) => {
    checks.push({
      id,
      category,
      status,
      detail: redactSensitiveText(detail),
      ...extra,
    });
  };

  // --- 0. HTTPS TLS Certificate & HTTP->HTTPS Redirect Verification ---
  if (!isHttps) {
    pushCheck(
      'https_tls_certificate',
      'http_security',
      'SKIPPED',
      `TLS certificate check skipped for plaintext ${validation.target} URL.`
    );
    pushCheck(
      'http_to_https_redirect',
      'http_security',
      'SKIPPED',
      `HTTP-to-HTTPS redirect check skipped for non-HTTPS ${validation.target} target.`
    );
  } else {
    if (fetchImpl !== globalThis.fetch && tlsVerifyFn === verifyHttpsTlsCertificate) {
      pushCheck(
        'https_tls_certificate',
        'http_security',
        'BLOCKED',
        'Custom fetch transport bypassed live TCP TLS inspection; run against real HTTPS listener in staging/production.'
      );
    } else {
      const tlsRes = await tlsVerifyFn({
        hostname: validation.hostname,
        port: validation.port || 443,
        timeoutMs,
      });
      pushCheck(
        'https_tls_certificate',
        'http_security',
        tlsRes.ok ? 'PASS' : 'FAIL',
        tlsRes.ok
          ? `Verified trusted TLS certificate (${tlsRes.protocol}) without disabling certificate verification.`
          : `TLS certificate verification failed (${tlsRes.code}): ${tlsRes.message || 'untrusted or expired certificate'}.`
      );
    }

    const explicitHttpUrl = String(httpRedirectUrl || '').trim();
    const derivedProdHttpUrl =
      !explicitHttpUrl && isProd && !validation.port ? `http://${validation.hostname}` : '';
    const httpProbeBase = explicitHttpUrl || derivedProdHttpUrl;

    if (!httpProbeBase) {
      pushCheck(
        'http_to_https_redirect',
        'http_security',
        'SKIPPED',
        'HTTP-to-HTTPS redirect URL not configured (--http-redirect-url); verify port 80->443 redirect in live staging/prod.'
      );
    } else {
      const httpProbe = await safeGet({
        url: `${httpProbeBase.replace(/\/+$/, '')}/auth/login`,
        timeoutMs,
        fetchImpl,
      });
      if (!httpProbe.ok) {
        pushCheck(
          'http_to_https_redirect',
          'http_security',
          'FAIL',
          `HTTP redirect probe failed (${httpProbe.errorCode}): ${httpProbe.errorMessage}`
        );
      } else {
        const loc = httpProbe.res.headers.get('location') || '';
        const status = httpProbe.res.status;
        let redirOk = false;
        if ([301, 302, 307, 308].includes(status) && loc) {
          try {
            const targetLoc = new URL(loc, httpProbeBase);
            redirOk =
              targetLoc.protocol === 'https:' &&
              targetLoc.hostname.toLowerCase() === validation.hostname.toLowerCase();
          } catch {
            redirOk = false;
          }
        }
        pushCheck(
          'http_to_https_redirect',
          'http_security',
          redirOk ? 'PASS' : 'FAIL',
          redirOk
            ? `HTTP listener cleanly redirects (${status}) to same-host HTTPS origin.`
            : `HTTP endpoint failed to enforce same-host HTTPS redirect (status=${status}).`,
          { httpStatus: status }
        );
      }
    }
  }

  // --- 1. HTTP Security Headers & Safe Redirect Check ---
  const loginRes = await safeGet({
    url: `${normalizedBase}/auth/login`,
    timeoutMs,
    fetchImpl,
  });

  if (!loginRes.ok) {
    pushCheck(
      'http_security_headers',
      'http_security',
      'FAIL',
      `Endpoint unreachable (${loginRes.errorCode}): ${loginRes.errorMessage}`
    );
  } else {
    const h = loginRes.res.headers;
    const status = loginRes.res.status;
    const headerIssues = [];

    if (status >= 500) {
      headerIssues.push(`unexpected_5xx_status_${status}`);
    }
    if (status >= 300 && status < 400) {
      const redir = checkSameOriginRedirect(h.get('location'), origin);
      if (!redir.ok) {
        headerIssues.push(redir.reason);
      }
    }

    const csp = h.get('content-security-policy') || '';
    if (
      !csp.includes("default-src 'self'") ||
      !csp.includes("object-src 'none'") ||
      !csp.includes("frame-ancestors 'none'")
    ) {
      headerIssues.push('missing_or_weak_csp');
    }
    if ((h.get('x-content-type-options') || '').toLowerCase() !== 'nosniff') {
      headerIssues.push('missing_nosniff');
    }
    if ((h.get('x-frame-options') || '').toUpperCase() !== 'DENY') {
      headerIssues.push('missing_x_frame_options_deny');
    }
    if (!h.get('referrer-policy')) {
      headerIssues.push('missing_referrer_policy');
    }
    if (h.get('x-powered-by')) {
      headerIssues.push('x_powered_by_exposed');
    }
    const leakers = findLeakIndicators(loginRes.text, secretBag);
    if (leakers.length > 0) {
      headerIssues.push(`body_leak:${leakers.join(',')}`);
    }

    pushCheck(
      'http_security_headers',
      'http_security',
      headerIssues.length === 0 ? 'PASS' : 'FAIL',
      headerIssues.length === 0
        ? 'Required CSP, nosniff, X-Frame-Options, Referrer-Policy verified; X-Powered-By absent.'
        : `Security header defects: ${headerIssues.join(', ')}`,
      { httpStatus: status, ...(headerIssues.length ? { issues: headerIssues } : {}) }
    );

    const hsts = h.get('strict-transport-security') || '';
    if (expectHsts) {
      if (/max-age=\d+/i.test(hsts)) {
        pushCheck(
          'http_hsts_required',
          'http_security',
          'PASS',
          isHttps
            ? 'Strict-Transport-Security verified over actual HTTPS response.'
            : 'Strict-Transport-Security verified over isolated HTTP test server (requires HTTPS verification in staging/prod).',
          { httpStatus: status }
        );
      } else {
        pushCheck(
          'http_hsts_required',
          'http_security',
          'FAIL',
          'Strict-Transport-Security header missing or invalid when HSTS is required.',
          { httpStatus: status }
        );
      }
    } else {
      pushCheck(
        'http_hsts_required',
        'http_security',
        hsts ? 'PASS' : 'SKIPPED',
        hsts
          ? 'Strict-Transport-Security header present.'
          : `HSTS not required for target classification "${validation.target}".`,
        { httpStatus: status }
      );
    }
  }

  // --- 1b. Secure Cookie Attributes Check on HTTPS Targets (`GET /api/auth/csrf`) ---
  if (!isHttps) {
    pushCheck(
      'https_secure_cookies',
      'http_security',
      'SKIPPED',
      `Secure cookie enforcement skipped for non-HTTPS ${validation.target} URL.`
    );
  } else {
    const csrfRes = await safeGet({
      url: `${normalizedBase}/api/auth/csrf`,
      timeoutMs,
      fetchImpl,
    });
    if (!csrfRes.ok) {
      pushCheck(
        'https_secure_cookies',
        'http_security',
        'FAIL',
        `CSRF cookie probe failed (${csrfRes.errorCode}): ${csrfRes.errorMessage}`
      );
    } else {
      const setCookies = getSetCookieHeaders(csrfRes.res.headers);
      if (setCookies.length === 0) {
        pushCheck(
          'https_secure_cookies',
          'http_security',
          'FAIL',
          'GET /api/auth/csrf returned no Set-Cookie headers to verify Secure/HttpOnly attributes.',
          { httpStatus: csrfRes.res.status }
        );
      } else {
        const cookieIssues = [];
        for (const sc of setCookies) {
          const lowerSc = sc.toLowerCase();
          if (!lowerSc.includes('; secure') && !lowerSc.includes('secure;')) {
            cookieIssues.push('missing_secure_flag');
          }
          if (!lowerSc.includes('httponly')) {
            cookieIssues.push('missing_httponly_flag');
          }
          if (!lowerSc.includes('samesite=')) {
            cookieIssues.push('missing_samesite_flag');
          }
        }
        pushCheck(
          'https_secure_cookies',
          'http_security',
          cookieIssues.length === 0 ? 'PASS' : 'FAIL',
          cookieIssues.length === 0
            ? 'Session/CSRF Set-Cookie attributes enforce Secure, HttpOnly, and SameSite over HTTPS.'
            : `Insecure HTTPS cookie attributes: ${Array.from(new Set(cookieIssues)).join(', ')}`,
          { httpStatus: csrfRes.res.status }
        );
      }
    }
  }

  // --- 2. Health Checks ---
  const liveRes = await safeGet({ url: `${normalizedBase}/api/health?probe=live`, timeoutMs, fetchImpl });
  if (!liveRes.ok) {
    pushCheck(
      'health_live_probe',
      'health',
      'FAIL',
      `Live probe failed (${liveRes.errorCode}): ${liveRes.errorMessage}`
    );
  } else {
    const leaks = findLeakIndicators(liveRes.text, secretBag);
    const validLive =
      liveRes.res.status === 200 &&
      liveRes.json?.status === 'ok' &&
      Boolean(liveRes.json?.timestamp) &&
      liveRes.json?.database === undefined &&
      liveRes.json?.infrastructure === undefined &&
      leaks.length === 0;
    pushCheck(
      'health_live_probe',
      'health',
      validLive ? 'PASS' : 'FAIL',
      validLive
        ? '/api/health?probe=live returned minimal 200 ok response.'
        : `Unexpected /api/health?probe=live response (status=${liveRes.res.status}).`,
      { httpStatus: liveRes.res.status }
    );
  }

  const pubHealthRes = await safeGet({ url: `${normalizedBase}/api/health`, timeoutMs, fetchImpl });
  if (!pubHealthRes.ok) {
    pushCheck(
      'health_public_readiness',
      'health',
      'FAIL',
      `Public health failed (${pubHealthRes.errorCode}): ${pubHealthRes.errorMessage}`
    );
  } else {
    const leaks = findLeakIndicators(pubHealthRes.text, secretBag);
    const validPub =
      pubHealthRes.res.status === 200 &&
      pubHealthRes.json?.status === 'ok' &&
      pubHealthRes.json?.database === undefined &&
      pubHealthRes.json?.infrastructure === undefined &&
      leaks.length === 0;
    pushCheck(
      'health_public_readiness',
      'health',
      validPub ? 'PASS' : 'FAIL',
      validPub
        ? '/api/health returned minimal 200 ok without internal diagnostics.'
        : `Unexpected /api/health response (status=${pubHealthRes.res.status}).`,
      { httpStatus: pubHealthRes.res.status }
    );
  }

  const unauthDetailRes = await safeGet({
    url: `${normalizedBase}/api/health?detail=full`,
    timeoutMs,
    fetchImpl,
  });
  const wrongTokenDetailRes = await safeGet({
    url: `${normalizedBase}/api/health?detail=full`,
    headers: { 'x-health-token': 'invalid-smoke-probe-token-0000' },
    timeoutMs,
    fetchImpl,
  });
  if (!unauthDetailRes.ok || !wrongTokenDetailRes.ok) {
    pushCheck(
      'health_detail_unauth_rejected',
      'health',
      'FAIL',
      'Health authorization check request failed.'
    );
  } else {
    const unauthBlocked =
      [401, 403].includes(unauthDetailRes.res.status) && !unauthDetailRes.json?.infrastructure;
    const wrongBlocked =
      [401, 403].includes(wrongTokenDetailRes.res.status) &&
      !wrongTokenDetailRes.json?.infrastructure;
    const ok = unauthBlocked && wrongBlocked;
    pushCheck(
      'health_detail_unauth_rejected',
      'health',
      ok ? 'PASS' : 'FAIL',
      ok
        ? 'Unauthenticated and invalid-token /api/health?detail=full requests rejected (401/403).'
        : `Diagnostic health endpoint failed rejection guard (unauth=${unauthDetailRes.res.status}, wrongToken=${wrongTokenDetailRes.res.status}).`,
      { httpStatus: unauthDetailRes.res.status }
    );
  }

  if (!String(healthCheckToken || '').trim()) {
    pushCheck(
      'health_detail_authenticated',
      'health',
      'BLOCKED',
      'SMOKE_HEALTH_CHECK_TOKEN / HEALTH_CHECK_TOKEN not configured; authenticated diagnostic verification blocked.'
    );
  } else {
    const authHealthRes = await safeGet({
      url: `${normalizedBase}/api/health?detail=full`,
      headers: { 'x-health-token': String(healthCheckToken).trim() },
      timeoutMs,
      fetchImpl,
    });
    if (!authHealthRes.ok) {
      pushCheck(
        'health_detail_authenticated',
        'health',
        'FAIL',
        `Authenticated health request failed (${authHealthRes.errorCode}).`
      );
    } else {
      const leaks = findLeakIndicators(authHealthRes.text, secretBag);
      const dbOk = authHealthRes.res.status === 200 && authHealthRes.json?.database?.pingOk === true;
      const infra = authHealthRes.json?.infrastructure || {};
      const cfgIssues = [];
      if (!dbOk) cfgIssues.push(`ping_failed_${authHealthRes.res.status}`);
      if (leaks.length > 0) cfgIssues.push(`leaks:${leaks.join(',')}`);
      if (isProd && authHealthRes.json?.database?.replicaSet !== true) cfgIssues.push('replica_set_false');
      if (isProd && authHealthRes.json?.database?.autoIndexDisabled !== true) cfgIssues.push('auto_index_enabled');
      if (expectObjectStorage && infra.evidenceStorageProvider !== 'object_storage') {
        cfgIssues.push('evidence_storage_not_object_storage');
      }
      if (expectObjectStorage && infra.profileStorageProvider !== 'object_storage') {
        cfgIssues.push('profile_storage_not_object_storage');
      }
      if (expectRedisStrict && infra.redisStrictMode !== true) {
        cfgIssues.push('redis_strict_mode_false');
      }
      if (isProd && infra.hstsEnabled !== true) {
        cfgIssues.push('hsts_not_enabled');
      }
      if (
        (isProd || validation.target === 'staging') &&
        !['clamav_tcp', 'http_webhook'].includes(String(infra.avMode || ''))
      ) {
        cfgIssues.push(`invalid_av_mode_${infra.avMode}`);
      }

      pushCheck(
        'health_detail_authenticated',
        'health',
        cfgIssues.length === 0 ? 'PASS' : 'FAIL',
        cfgIssues.length === 0
          ? 'Authenticated /api/health?detail=full diagnostics verified with zero secret/PII leakage.'
          : `Health diagnostics failed expectations: ${cfgIssues.join(', ')}`,
        { httpStatus: authHealthRes.res.status, issues: cfgIssues }
      );
    }
  }

  // --- 3. Unauthenticated & Invalid Auth Rejection ---
  const protectedGetPaths = [
    '/api/admin/audit-logs?limit=1',
    '/api/team/overview-stats',
    '/api/employee/profile',
  ];
  const unauthFailures = [];
  for (const routePath of protectedGetPaths) {
    const r = await safeGet({ url: `${normalizedBase}${routePath}`, timeoutMs, fetchImpl });
    if (!r.ok || r.res.status !== 401) {
      unauthFailures.push(`${routePath}=>${r.ok ? r.res.status : r.errorCode}`);
    }
  }
  const forgedCookieRes = await safeGet({
    url: `${normalizedBase}/api/admin/audit-logs?limit=1`,
    headers: {
      cookie:
        'next-auth.session-token=forged.invalid.jwt; __Secure-next-auth.session-token=forged.invalid.jwt',
    },
    timeoutMs,
    fetchImpl,
  });
  if (!forgedCookieRes.ok || forgedCookieRes.res.status !== 401) {
    unauthFailures.push(
      `forged_cookie=>${forgedCookieRes.ok ? forgedCookieRes.res.status : forgedCookieRes.errorCode}`
    );
  }
  const adminPageRes = await safeGet({ url: `${normalizedBase}/admin/dashboard`, timeoutMs, fetchImpl });
  if (!adminPageRes.ok) {
    unauthFailures.push(`/admin/dashboard=>${adminPageRes.errorCode}`);
  } else if (adminPageRes.res.status >= 300 && adminPageRes.res.status < 400) {
    const redir = checkSameOriginRedirect(adminPageRes.res.headers.get('location'), origin);
    if (!redir.ok || !String(redir.targetPath || '').includes('/auth/login')) {
      unauthFailures.push(`/admin/dashboard_bad_redirect=>${redir.reason || redir.targetPath}`);
    }
  } else if (adminPageRes.res.status !== 401) {
    unauthFailures.push(`/admin/dashboard=>${adminPageRes.res.status}`);
  }

  pushCheck(
    'auth_unauthenticated_and_invalid_rejected',
    'auth_rbac',
    unauthFailures.length === 0 ? 'PASS' : 'FAIL',
    unauthFailures.length === 0
      ? 'Unauthenticated protected APIs (401), forged session cookies (401), and admin UI login redirect verified.'
      : `Auth boundary failures: ${unauthFailures.join(', ')}`
  );

  // --- 4. Authenticated 3-Role Read-Only RBAC Probes ---
  const roleDefinitions = [
    {
      roleKey: 'admin',
      cookie: sessionCookies?.admin,
      probes: [
        { path: '/api/admin/audit-logs?limit=1', expectedStatuses: [200] },
        { path: '/api/employee/profile', expectedStatuses: [200] },
      ],
    },
    {
      roleKey: 'teamLeader',
      cookie: sessionCookies?.teamLeader,
      probes: [
        { path: '/api/admin/audit-logs?limit=1', expectedStatuses: [403] },
        { path: '/api/employee/profile', expectedStatuses: [200] },
        { path: '/api/team/overview-stats', expectedStatuses: [200, 403] },
      ],
    },
    {
      roleKey: 'employee',
      cookie: sessionCookies?.employee,
      probes: [
        { path: '/api/admin/audit-logs?limit=1', expectedStatuses: [403] },
        { path: '/api/team/overview-stats', expectedStatuses: [403] },
        { path: '/api/employee/profile', expectedStatuses: [200] },
      ],
    },
  ];

  for (const roleDef of roleDefinitions) {
    const checkId = `rbac_${roleDef.roleKey}_readonly`;
    if (!String(roleDef.cookie || '').trim()) {
      pushCheck(
        checkId,
        'auth_rbac',
        'BLOCKED',
        `No read-only session cookie configured in environment for ${roleDef.roleKey}; authenticated role check not executed.`
      );
      continue;
    }

    const roleIssues = [];
    for (const probe of roleDef.probes) {
      const r = await safeGet({
        url: `${normalizedBase}${probe.path}`,
        headers: { cookie: String(roleDef.cookie).trim() },
        timeoutMs,
        fetchImpl,
      });
      if (!r.ok) {
        roleIssues.push(`${probe.path}=>${r.errorCode}`);
      } else if (!probe.expectedStatuses.includes(r.res.status)) {
        roleIssues.push(
          `${probe.path}=>status_${r.res.status}_expected_${probe.expectedStatuses.join('/')}`
        );
      }
    }

    pushCheck(
      checkId,
      'auth_rbac',
      roleIssues.length === 0 ? 'PASS' : 'FAIL',
      roleIssues.length === 0
        ? `Read-only RBAC boundaries verified cleanly for ${roleDef.roleKey}.`
        : `RBAC violations for ${roleDef.roleKey}: ${roleIssues.join(', ')}`
    );
  }

  // --- 5. Trusted Proxy Header Limitation Disclosure ---
  if (expectedConfig.proxyTopologyVerified === true) {
    pushCheck(
      'trusted_proxy_spoof_guard',
      'trusted_proxy',
      'PASS',
      'Deployment topology confirmed edge proxy overwrite via external IAT-08 verification.'
    );
  } else {
    pushCheck(
      'trusted_proxy_spoof_guard',
      'trusted_proxy',
      validation.target === 'local_dev' || validation.target === 'isolated_test' ? 'SKIPPED' : 'BLOCKED',
      'Trusted proxy X-Forwarded-For spoofing cannot be reliably isolated via client-side GET smoke requests without edge proxy hop confirmation (execute server/proxy IAT-08 in staging).'
    );
  }

  const counts = checks.reduce(
    (acc, c) => {
      if (c.status === 'PASS') acc.pass += 1;
      else if (c.status === 'FAIL') acc.fail += 1;
      else if (c.status === 'BLOCKED') acc.blocked += 1;
      else if (c.status === 'SKIPPED') acc.skipped += 1;
      return acc;
    },
    { pass: 0, fail: 0, blocked: 0, skipped: 0 }
  );

  const ok = counts.fail === 0 && (!requireAuthRbac || counts.blocked === 0);

  return {
    ok,
    checkedAt: new Date().toISOString(),
    targetClassification: validation.target,
    sanitizedOrigin: validation.origin,
    readOnly: true,
    authorizationEffect: 'none',
    summary: counts,
    checks,
  };
}
