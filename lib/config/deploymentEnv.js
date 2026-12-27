import { getEmailConfigStatus } from '../notifications/emailAdapter.js';
import { getRateLimitBackendStatus } from '../rateLimit.js';
import { getS3ConfigStatus, validateAndParseS3Endpoint } from '../storage/s3ObjectStorage.js';

export function isLikelyProductionAtlasUri(uri) {
  const raw = String(uri || '').trim().toLowerCase();
  if (!raw) return false;
  return raw.startsWith('mongodb+srv://') || raw.includes('.mongodb.net');
}

const WEAK_SECRET_PATTERNS = [
  /changeme/i,
  /dev-secret/i,
  /test-only/i,
  /example/i,
  /placeholder/i,
  /123456/,
];

export const ALLOWED_PRODUCTION_MIGRATION_SCOPES = new Set([
  'additive_indexes_only',
  'no_migrations',
  'phase02_additive_backfill',
]);

export function isValidAuthorizationRef(value) {
  const ref = String(value || '').trim();
  if (ref.length < 6) return false;
  if (WEAK_SECRET_PATTERNS.some((rx) => rx.test(ref))) return false;
  if (/\btbd\b|\bpending\b|replace[-_]?me|^none$|^n\/a$/i.test(ref)) return false;
  return true;
}

export function isValidProductionMigrationScope(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  const tokens = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every((tok) => ALLOWED_PRODUCTION_MIGRATION_SCOPES.has(tok));
}

export function isProductionIndexMigrationAuthorized(value) {
  if (!isValidProductionMigrationScope(value)) return false;
  const tokens = new Set(
    String(value || '')
      .trim()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return tokens.has('additive_indexes_only') || tokens.has('phase02_additive_backfill');
}

function isWeakSecret(val, minLength = 32) {
  const s = String(val || '').trim();
  if (s.length < minLength) return true;
  if (new Set(s).size < 8) return true;
  return WEAK_SECRET_PATTERNS.some((rx) => rx.test(s));
}

function resolveDeploymentTarget(env = process.env, explicitTarget = 'auto') {
  const normalized = String(explicitTarget || 'auto').trim().toLowerCase();
  if (normalized === 'staging' || normalized === 'production') {
    return normalized;
  }
  const fromEnv = String(env.DEPLOYMENT_TARGET || '').trim().toLowerCase();
  if (fromEnv === 'production') return 'production';
  return 'staging';
}

function hasReplicaSetParam(mongoUri) {
  const raw = String(mongoUri || '').trim();
  if (!raw) return false;
  if (/^mongodb\+srv:\/\//i.test(raw)) return true;
  const queryIdx = raw.indexOf('?');
  if (queryIdx === -1) return false;
  const params = new URLSearchParams(raw.slice(queryIdx + 1));
  return Boolean(String(params.get('replicaSet') || '').trim());
}

function validateHttpsUrl(rawUrl, { allowLocalhostHttp = false } = {}) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return { ok: false, reason: 'must_not_contain_credentials_or_query' };
    }
    const isLocal = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname.toLowerCase());
    if (parsed.protocol === 'https:') {
      return { ok: true, hostname: parsed.hostname, isHttps: true };
    }
    if (allowLocalhostHttp && parsed.protocol === 'http:' && isLocal) {
      return { ok: true, hostname: parsed.hostname, isHttps: false };
    }
    return { ok: false, reason: 'must_use_https' };
  } catch {
    return { ok: false, reason: 'invalid_url' };
  }
}

/**
 * Validates deployment environment variables fail-closed without ever exposing secret values.
 * Rejects unsafe local storage overrides, dev antivirus bypasses, unconfigured Redis strict mode,
 * non-atomic `/pipeline` rate limiting, weak secrets, insecure proxy settings, and Atlas URIs
 * when `target === 'staging'`.
 */
export function validateDeploymentEnvironment(
  env = process.env,
  {
    target: requestedTarget = 'auto', // 'auto' | 'staging' | 'production'
    requireSmtp = false,
  } = {}
) {
  const target = resolveDeploymentTarget(env, requestedTarget);
  const errors = [];
  const warnings = [];

  if (String(env.NODE_ENV || '').trim() !== 'production') {
    errors.push({
      code: 'ENV_NODE_ENV_NOT_PRODUCTION',
      field: 'NODE_ENV',
      message: 'NODE_ENV must be set to "production" for staging/production deployments (enforces autoIndex: false and fail-closed security).',
    });
  }

  // 0. Explicit staging or separate production authorization gate (Phase G)
  if (target === 'staging') {
    const authGranted =
      String(env.STAGING_DEPLOYMENT_AUTHORIZED || '').trim().toLowerCase() === 'true';
    const authRef = String(env.STAGING_AUTHORIZATION_REF || '').trim();
    if (!authGranted || !isValidAuthorizationRef(authRef)) {
      errors.push({
        code: 'ENV_STAGING_AUTHORIZATION_REQUIRED',
        field: 'STAGING_DEPLOYMENT_AUTHORIZED / STAGING_AUTHORIZATION_REF',
        message:
          'Staging startup is blocked until written Owner authorization is recorded (STAGING_DEPLOYMENT_AUTHORIZED=true and valid STAGING_AUTHORIZATION_REF).',
      });
    }
  } else if (target === 'production') {
    const prodAuthGranted =
      String(env.PRODUCTION_DEPLOYMENT_AUTHORIZED || '').trim().toLowerCase() === 'true';
    const prodAuthRef = String(env.PRODUCTION_AUTHORIZATION_REF || '').trim();
    const stagingAuthRef = String(env.STAGING_AUTHORIZATION_REF || '').trim();

    if (!prodAuthGranted || !isValidAuthorizationRef(prodAuthRef)) {
      errors.push({
        code: 'ENV_PRODUCTION_AUTHORIZATION_REQUIRED',
        field: 'PRODUCTION_DEPLOYMENT_AUTHORIZED / PRODUCTION_AUTHORIZATION_REF',
        message:
          'Production startup is blocked until separate written Owner authorization is recorded (PRODUCTION_DEPLOYMENT_AUTHORIZED=true and valid PRODUCTION_AUTHORIZATION_REF).',
      });
    } else if (stagingAuthRef && prodAuthRef.toLowerCase() === stagingAuthRef.toLowerCase()) {
      errors.push({
        code: 'ENV_STAGING_AUTH_CANNOT_AUTHORIZE_PROD',
        field: 'PRODUCTION_AUTHORIZATION_REF',
        message:
          'Staging authorization cannot be reused to authorize production deployment; provide a distinct production authorization reference.',
      });
    }

    const dbAccessApproved =
      String(env.PRODUCTION_DB_ACCESS_APPROVED || '').trim().toLowerCase() === 'true';
    if (!dbAccessApproved) {
      errors.push({
        code: 'ENV_PRODUCTION_DB_ACCESS_UNAPPROVED',
        field: 'PRODUCTION_DB_ACCESS_APPROVED',
        message:
          'Production startup requires explicit DEC-02 database access approval (PRODUCTION_DB_ACCESS_APPROVED=true).',
      });
    }

    if (
      !String(env.PRODUCTION_MIGRATION_SCOPE || '').trim() ||
      !isValidAuthorizationRef(env.PRODUCTION_LAUNCH_SCOPE)
    ) {
      errors.push({
        code: 'ENV_PRODUCTION_SCOPE_REQUIRED',
        field: 'PRODUCTION_MIGRATION_SCOPE / PRODUCTION_LAUNCH_SCOPE',
        message:
          'Production startup requires explicit non-placeholder PRODUCTION_MIGRATION_SCOPE and PRODUCTION_LAUNCH_SCOPE identifiers.',
      });
    } else if (!isValidProductionMigrationScope(env.PRODUCTION_MIGRATION_SCOPE)) {
      errors.push({
        code: 'ENV_PRODUCTION_MIGRATION_SCOPE_UNSUPPORTED',
        field: 'PRODUCTION_MIGRATION_SCOPE',
        message:
          'PRODUCTION_MIGRATION_SCOPE must contain only approved non-destructive scopes (additive_indexes_only, no_migrations, phase02_additive_backfill).',
      });
    }

    const rawProdUri = String(env.MONGODB_URI || '').trim();
    const rawStgUri = String(env.STAGING_MONGODB_URI || '').trim();
    if (rawProdUri && rawStgUri && rawProdUri === rawStgUri) {
      errors.push({
        code: 'ENV_PROD_STAGING_DB_COLLISION',
        field: 'MONGODB_URI / STAGING_MONGODB_URI',
        message: 'Production MONGODB_URI must not match STAGING_MONGODB_URI.',
      });
    }
  }

  // 1. Database & Replica Set isolation check
  const mongoUri = String(
    target === 'staging' ? env.STAGING_MONGODB_URI || env.MONGODB_URI || '' : env.MONGODB_URI || ''
  ).trim();
  if (!mongoUri) {
    errors.push({
      code: 'ENV_MONGODB_URI_MISSING',
      field: target === 'staging' ? 'STAGING_MONGODB_URI / MONGODB_URI' : 'MONGODB_URI',
      message: 'Database connection URI is required.',
    });
  } else {
    if (target === 'staging' && isLikelyProductionAtlasUri(mongoUri)) {
      errors.push({
        code: 'ENV_STAGING_ATLAS_PROHIBITED',
        field: 'MONGODB_URI',
        message: 'Staging deployment must not target MongoDB Atlas (DEC-02 / SBR-A1 production exclusion).',
      });
    }
    if (!hasReplicaSetParam(mongoUri)) {
      errors.push({
        code: 'ENV_MONGODB_REPLICASET_REQUIRED',
        field: target === 'staging' ? 'STAGING_MONGODB_URI / MONGODB_URI' : 'MONGODB_URI',
        message: 'Database connection URI must target a replica set (?replicaSet=...) for transaction-dependent workflows.',
      });
    }
  }

  // 2. Authentication secrets & HTTPS URL
  const nextAuthSecret = String(env.NEXTAUTH_SECRET || '').trim();
  if (isWeakSecret(nextAuthSecret, 32)) {
    errors.push({
      code: 'ENV_WEAK_NEXTAUTH_SECRET',
      field: 'NEXTAUTH_SECRET',
      message: 'NEXTAUTH_SECRET must be a strong non-placeholder secret of at least 32 characters.',
    });
  }

  const authUrlCheck = validateHttpsUrl(env.NEXTAUTH_URL, { allowLocalhostHttp: false });
  if (!authUrlCheck.ok) {
    errors.push({
      code: 'ENV_INSECURE_NEXTAUTH_URL',
      field: 'NEXTAUTH_URL',
      message: `NEXTAUTH_URL must be a valid HTTPS origin without credentials or query strings (${authUrlCheck.reason}).`,
    });
  }

  // 3. Health check monitoring token
  const healthToken = String(env.HEALTH_CHECK_TOKEN || '').trim();
  if (isWeakSecret(healthToken, 24)) {
    errors.push({
      code: 'ENV_WEAK_HEALTH_CHECK_TOKEN',
      field: 'HEALTH_CHECK_TOKEN',
      message: 'HEALTH_CHECK_TOKEN must be configured with at least 24 non-placeholder characters.',
    });
  }

  // 4. Reverse proxy & TLS headers
  const trustProxy = String(env.TRUST_PROXY || '').trim().toLowerCase() === 'true';
  const proxyCount = Number.parseInt(String(env.TRUSTED_PROXY_COUNT || '').trim(), 10);
  if (!trustProxy || !Number.isFinite(proxyCount) || proxyCount < 1) {
    errors.push({
      code: 'ENV_INSECURE_PROXY_CONFIG',
      field: 'TRUST_PROXY / TRUSTED_PROXY_COUNT',
      message: 'TRUST_PROXY=true and integer TRUSTED_PROXY_COUNT >= 1 are required behind the HTTPS reverse proxy.',
    });
  }

  if (String(env.ENABLE_HSTS || '').trim().toLowerCase() !== 'true') {
    if (target === 'production') {
      errors.push({
        code: 'ENV_HSTS_REQUIRED_IN_PROD',
        field: 'ENABLE_HSTS',
        message: 'ENABLE_HSTS=true is mandatory for production HTTPS deployments.',
      });
    } else {
      warnings.push({
        code: 'ENV_HSTS_DISABLED',
        field: 'ENABLE_HSTS',
        message: 'ENABLE_HSTS=true is recommended for HTTPS staging/production deployments.',
      });
    }
  }

  // 5. Evidence & profile storage guards (reject dev local fallbacks / unsafe overrides)
  if (String(env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD || '').trim().toLowerCase() === 'true') {
    errors.push({
      code: 'ENV_UNSAFE_LOCAL_EVIDENCE_OVERRIDE',
      field: 'ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD',
      message: 'ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD=true is prohibited in real staging/production deployments.',
    });
  }
  const evidenceProvider = String(env.EVIDENCE_STORAGE_PROVIDER || 'local_private').trim();
  if (evidenceProvider !== 'object_storage') {
    errors.push({
      code: 'ENV_EVIDENCE_STORAGE_NOT_OBJECT',
      field: 'EVIDENCE_STORAGE_PROVIDER',
      message: 'EVIDENCE_STORAGE_PROVIDER must be set to "object_storage".',
    });
  }

  if (String(env.ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD || '').trim().toLowerCase() === 'true') {
    errors.push({
      code: 'ENV_UNSAFE_LOCAL_PROFILE_OVERRIDE',
      field: 'ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD',
      message: 'ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD=true is prohibited when object_storage is required.',
    });
  }
  const profileProvider = String(env.PROFILE_STORAGE_PROVIDER || 'local_private').trim();
  if (profileProvider !== 'object_storage') {
    errors.push({
      code: 'ENV_PROFILE_STORAGE_NOT_PERSISTENT',
      field: 'PROFILE_STORAGE_PROVIDER',
      message: 'PROFILE_STORAGE_PROVIDER must be set to "object_storage" (local profile storage is rejected in staging/production).',
    });
  }

  // 6. S3 endpoint & credentials verification
  const s3Status = getS3ConfigStatus(env);
  if (!s3Status.configured) {
    errors.push({
      code: 'ENV_S3_INCOMPLETE',
      field: s3Status.missing.join(', '),
      message: `Incomplete S3 object storage configuration: missing ${s3Status.missing.join(', ')}.`,
    });
  } else {
    if (String(env.S3_ALLOW_INSECURE_HTTP || '').trim().toLowerCase() === 'true') {
      errors.push({
        code: 'ENV_S3_INSECURE_HTTP_ENABLED',
        field: 'S3_ALLOW_INSECURE_HTTP',
        message: 'S3_ALLOW_INSECURE_HTTP=true is prohibited in staging/production.',
      });
    }
    try {
      validateAndParseS3Endpoint(env.S3_ENDPOINT, { allowInsecureHttp: false });
    } catch (err) {
      errors.push({
        code: 'ENV_S3_ENDPOINT_INVALID',
        field: 'S3_ENDPOINT',
        message: err?.message || 'Invalid S3_ENDPOINT URL.',
      });
    }
  }

  // 7. Antivirus fail-closed checks
  if (String(env.EVIDENCE_AV_ALLOW_BYPASS || '').trim().toLowerCase() === 'true') {
    errors.push({
      code: 'ENV_AV_BYPASS_PROHIBITED',
      field: 'EVIDENCE_AV_ALLOW_BYPASS',
      message: 'EVIDENCE_AV_ALLOW_BYPASS=true is strictly prohibited in staging/production.',
    });
  }
  const avMode = String(env.EVIDENCE_AV_MODE || 'unconfigured_dev_stub').trim();
  if (!['clamav_tcp', 'http_webhook'].includes(avMode)) {
    errors.push({
      code: 'ENV_AV_MODE_INVALID',
      field: 'EVIDENCE_AV_MODE',
      message: 'EVIDENCE_AV_MODE must be "clamav_tcp" or "http_webhook" (dev stubs/simulators rejected).',
    });
  } else if (avMode === 'clamav_tcp') {
    const portNum = Number.parseInt(String(env.CLAMAV_PORT || '3310').trim(), 10);
    if (!String(env.CLAMAV_HOST || '').trim() || !Number.isFinite(portNum) || portNum < 1 || portNum > 65535) {
      errors.push({
        code: 'ENV_CLAMAV_INCOMPLETE',
        field: 'CLAMAV_HOST / CLAMAV_PORT',
        message: 'Valid CLAMAV_HOST and CLAMAV_PORT are required for clamav_tcp mode.',
      });
    }
  } else if (avMode === 'http_webhook') {
    const avUrlCheck = validateHttpsUrl(env.EVIDENCE_AV_WEBHOOK_URL, { allowLocalhostHttp: false });
    if (!avUrlCheck.ok) {
      errors.push({
        code: 'ENV_AV_WEBHOOK_INSECURE',
        field: 'EVIDENCE_AV_WEBHOOK_URL',
        message: `EVIDENCE_AV_WEBHOOK_URL must use HTTPS (${avUrlCheck.reason}).`,
      });
    }
  }

  // 8. Redis strict-mode & atomic execution checks
  const rlStatus = getRateLimitBackendStatus(env);
  if (!rlStatus.configured) {
    errors.push({
      code: 'ENV_REDIS_UNCONFIGURED',
      field: 'REDIS_REST_URL / REDIS_REST_TOKEN',
      message: 'REDIS_REST_URL and REDIS_REST_TOKEN are required.',
    });
  } else {
    const redisUrlCheck = validateHttpsUrl(env.REDIS_REST_URL, { allowLocalhostHttp: false });
    if (!redisUrlCheck.ok) {
      errors.push({
        code: 'ENV_REDIS_URL_INSECURE',
        field: 'REDIS_REST_URL',
        message: `REDIS_REST_URL must use HTTPS without embedded credentials (${redisUrlCheck.reason}).`,
      });
    }
  }
  if (!rlStatus.strictMode) {
    errors.push({
      code: 'ENV_REDIS_STRICT_MODE_REQUIRED',
      field: 'REDIS_STRICT_MODE',
      message: 'REDIS_STRICT_MODE must be set to "true" so rate limiting fails closed during outages.',
    });
  }
  if (!rlStatus.atomicSupported) {
    errors.push({
      code: 'ENV_REDIS_ATOMIC_MODE_UNSUPPORTED',
      field: 'REDIS_ATOMIC_MODE',
      message: `REDIS_ATOMIC_MODE="${rlStatus.atomicMode}" is unsupported; must be "lua_eval" or "multi_exec_v7".`,
    });
  }

  // 9. SMTP validation (required ONLY when ENABLE_EMAIL_DELIVERY=true or requireSmtp=true)
  const emailStatus = getEmailConfigStatus(env);
  if (emailStatus.enabled) {
    const smtpPortRaw = Number.parseInt(String(env.SMTP_PORT || '587').trim(), 10);
    const smtpFrom = String(env.SMTP_FROM || '').trim();
    if (
      !emailStatus.configured ||
      !Number.isFinite(smtpPortRaw) ||
      smtpPortRaw < 1 ||
      smtpPortRaw > 65535 ||
      !smtpFrom.includes('@')
    ) {
      errors.push({
        code: 'ENV_SMTP_INCOMPLETE',
        field: 'SMTP_HOST / SMTP_PORT / SMTP_FROM',
        message: 'ENABLE_EMAIL_DELIVERY=true requires valid SMTP_HOST, SMTP_PORT (1..65535), and SMTP_FROM email address.',
      });
    }
  } else if (!emailStatus.configured) {
    if (requireSmtp) {
      errors.push({
        code: 'ENV_SMTP_REQUIRED_DISABLED',
        field: 'ENABLE_EMAIL_DELIVERY',
        message: 'ENABLE_EMAIL_DELIVERY=true with valid SMTP_HOST and SMTP_FROM is required for this preflight target.',
      });
    } else {
      warnings.push({
        code: 'ENV_SMTP_DISABLED',
        field: 'ENABLE_EMAIL_DELIVERY',
        message: 'Email delivery is currently disabled/unconfigured; reset links will not send externally until IAT-07 SMTP is enabled.',
      });
    }
  }

  // 10. Pilot / HR policy lock sanity notice (DEC-08 student eval stays disabled)
  if (String(env.ENABLE_STUDENT_EVALUATION || '').trim().toLowerCase() === 'true') {
    errors.push({
      code: 'ENV_DEC08_STUDENT_EVAL_LOCKED',
      field: 'ENABLE_STUDENT_EVALUATION',
      message: 'Student evaluation remains disabled under DEC-08 without separate ASTU governance authorization.',
    });
  }

  return {
    ok: errors.length === 0,
    target,
    errors,
    warnings,
    summary: {
      nodeEnv: env.NODE_ENV || null,
      evidenceStorageProvider: evidenceProvider,
      profileStorageProvider: profileProvider,
      avMode,
      rateLimiterMode: rlStatus.mode,
      rateLimiterAtomicMode: rlStatus.atomicMode,
      redisStrictMode: rlStatus.strictMode,
      emailMode: emailStatus.mode,
      trustProxy,
      hstsEnabled: String(env.ENABLE_HSTS || '').trim().toLowerCase() === 'true',
    },
  };
}
