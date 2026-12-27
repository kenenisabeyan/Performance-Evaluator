/**
 * Automated `.env.staging.example` and `.env.production.example` parser & validator.
 *
 * - Parses dotenv templates strictly without mutating `process.env`.
 * - Detects missing required variables, duplicate variable keys, unsafe literal credentials,
 *   contradictory security settings, and pre-authorized boolean bypasses.
 * - Cross-validates raw templates (must FAIL `validateDeploymentEnvironment` so templates
 *   never grant deployment approval) and hydrated contract simulation (must PASS `validateDeploymentEnvironment`).
 */
import fs from 'node:fs';
import {
  isLikelyProductionAtlasUri,
  isValidProductionMigrationScope,
  validateDeploymentEnvironment,
} from './deploymentEnv.js';

function hasUnmistakablePlaceholder(val) {
  const s = String(val || '').trim();
  return /<[A-Z0-9_]{4,}>/.test(s);
}

const REQUIRED_COMMON_KEYS = [
  'NODE_ENV',
  'DEPLOYMENT_TARGET',
  'ENABLE_STUDENT_EVALUATION',
  'MONGOOSE_AUTO_INDEX',
  'NEXTAUTH_URL',
  'NEXTAUTH_SECRET',
  'TRUST_PROXY',
  'TRUSTED_PROXY_COUNT',
  'ENABLE_HSTS',
  'HEALTH_CHECK_TOKEN',
  'EVIDENCE_STORAGE_PROVIDER',
  'PROFILE_STORAGE_PROVIDER',
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'EVIDENCE_AV_MODE',
  'REDIS_REST_URL',
  'REDIS_REST_TOKEN',
  'REDIS_STRICT_MODE',
  'REDIS_ATOMIC_MODE',
  'ENABLE_EMAIL_DELIVERY',
];

const REQUIRED_STAGING_KEYS = [
  ...REQUIRED_COMMON_KEYS,
  'STAGING_DEPLOYMENT_AUTHORIZED',
  'STAGING_AUTHORIZATION_REF',
  'STAGING_MONGODB_URI',
  'STAGING_INDEX_DEPLOY_CONFIRMED',
];

const REQUIRED_PRODUCTION_KEYS = [
  ...REQUIRED_COMMON_KEYS,
  'PRODUCTION_DEPLOYMENT_AUTHORIZED',
  'PRODUCTION_AUTHORIZATION_REF',
  'PRODUCTION_DB_ACCESS_APPROVED',
  'PRODUCTION_MIGRATION_SCOPE',
  'PRODUCTION_LAUNCH_SCOPE',
  'MONGODB_URI',
  'PRODUCTION_INDEX_DEPLOY_CONFIRMED',
];

const SECRET_OR_CREDENTIAL_FIELDS = [
  'NEXTAUTH_SECRET',
  'HEALTH_CHECK_TOKEN',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'REDIS_REST_TOKEN',
  'SMTP_PASS',
  'EVIDENCE_AV_WEBHOOK_TOKEN',
];

export function parseEnvTemplateContent(content = '') {
  const env = {};
  const duplicates = [];
  const malformedLines = [];
  const lines = String(content || '').split(/\r?\n/);

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      malformedLines.push({ line: idx + 1, text: trimmed });
      return;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
      malformedLines.push({ line: idx + 1, text: trimmed });
      return;
    }
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (Object.prototype.hasOwnProperty.call(env, key)) {
      duplicates.push({ key, line: idx + 1 });
    }
    env[key] = val;
  });

  return { env, duplicates, malformedLines };
}

function hydrateTemplatePlaceholders(parsedEnv, target) {
  const out = { ...parsedEnv };

  if (target === 'staging') {
    out.STAGING_DEPLOYMENT_AUTHORIZED = 'true';
    out.STAGING_AUTHORIZATION_REF = 'SYNTHETIC-STAGING-CONTRACT-REF-01';
    out.STAGING_MONGODB_URI =
      'mongodb://stgSynthetic:StgPassSynthetic!@10.20.30.40:27017/astu_epms_staging?replicaSet=rs0';
    out.NEXTAUTH_URL = 'https://staging-contract.example.invalid';
    out.S3_ENDPOINT = 'https://s3-staging.example.invalid/minio/staging';
    out.CLAMAV_HOST = '10.20.30.50';
    out.REDIS_REST_URL = 'https://redis-staging.example.invalid';
    out.SMTP_HOST = 'smtp-staging.example.invalid';
    out.SMTP_USER = 'stg-smtp-synthetic';
    out.SMTP_FROM = 'noreply-staging@astu.edu.et';
  } else {
    out.PRODUCTION_DEPLOYMENT_AUTHORIZED = 'true';
    out.PRODUCTION_AUTHORIZATION_REF = 'SYNTHETIC-PROD-CONTRACT-REF-99';
    out.PRODUCTION_DB_ACCESS_APPROVED = 'true';
    out.PRODUCTION_LAUNCH_SCOPE = 'SYNTHETIC-PILOT-COHORT-01';
    out.MONGODB_URI =
      'mongodb+srv://prodSynthetic:ProdPassSynthetic!@cluster0.example.mongodb.net/astu_epms_prod?retryWrites=true&w=majority';
    out.NEXTAUTH_URL = 'https://prod-contract.example.invalid';
    out.S3_ENDPOINT = 'https://s3-prod.example.invalid/minio/prod';
    out.CLAMAV_HOST = '10.30.40.50';
    out.REDIS_REST_URL = 'https://redis-prod.example.invalid';
    out.SMTP_HOST = 'smtp-prod.example.invalid';
    out.SMTP_USER = 'prod-smtp-synthetic';
    out.SMTP_FROM = 'noreply@astu.edu.et';
  }

  out.NEXTAUTH_SECRET = `SyntheticContractNextAuthSecret_${target}_48CharsMin!!`;
  out.HEALTH_CHECK_TOKEN = `SyntheticHealthToken_${target}_32CharsMin!!`;
  out.S3_REGION = 'us-east-1';
  out.S3_BUCKET = `astu-epms-${target}-private`;
  out.S3_ACCESS_KEY_ID = `AKIASYNTHETIC${target.toUpperCase()}`;
  out.S3_SECRET_ACCESS_KEY = `SyntheticS3SecretKey_${target}_32CharsMinimum!!`;
  out.REDIS_REST_TOKEN = `SyntheticRedisToken_${target}_32CharsMin!!`;
  out.SMTP_PASS = `SyntheticSmtpPass_${target}_24Chars!!`;
  return out;
}

export function validateEnvTemplateContent({ content, target }) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  if (normalizedTarget !== 'staging' && normalizedTarget !== 'production') {
    return {
      ok: false,
      target: normalizedTarget,
      errors: [{ code: 'ENV_TEMPLATE_INVALID_TARGET', message: 'Target must be staging or production.' }],
    };
  }

  const parsed = parseEnvTemplateContent(content);
  const errors = [];

  for (const d of parsed.duplicates) {
    errors.push({
      code: 'ENV_TEMPLATE_DUPLICATE_KEY',
      field: d.key,
      message: `Duplicate key "${d.key}" at line ${d.line}.`,
    });
  }
  for (const m of parsed.malformedLines) {
    errors.push({
      code: 'ENV_TEMPLATE_MALFORMED_LINE',
      field: `line:${m.line}`,
      message: `Malformed line ${m.line} in env template.`,
    });
  }

  const env = parsed.env;
  const requiredKeys =
    normalizedTarget === 'staging' ? REQUIRED_STAGING_KEYS : REQUIRED_PRODUCTION_KEYS;

  for (const key of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(env, key) || String(env[key] || '').trim() === '') {
      errors.push({
        code: 'ENV_TEMPLATE_MISSING_KEY',
        field: key,
        message: `Missing required template variable: ${key}`,
      });
    }
  }

  // Conditionally required checks matching template AV & SMTP modes
  if (env.EVIDENCE_AV_MODE === 'clamav_tcp') {
    if (!env.CLAMAV_HOST || !env.CLAMAV_PORT) {
      errors.push({
        code: 'ENV_TEMPLATE_MISSING_CLAMAV',
        field: 'CLAMAV_HOST / CLAMAV_PORT',
        message: 'CLAMAV_HOST and CLAMAV_PORT are required when EVIDENCE_AV_MODE=clamav_tcp.',
      });
    }
  } else if (env.EVIDENCE_AV_MODE === 'http_webhook') {
    if (!env.EVIDENCE_AV_WEBHOOK_URL) {
      errors.push({
        code: 'ENV_TEMPLATE_MISSING_AV_WEBHOOK',
        field: 'EVIDENCE_AV_WEBHOOK_URL',
        message: 'EVIDENCE_AV_WEBHOOK_URL is required for http_webhook mode.',
      });
    }
  } else if (env.EVIDENCE_AV_MODE) {
    errors.push({
      code: 'ENV_TEMPLATE_INVALID_AV_MODE',
      field: 'EVIDENCE_AV_MODE',
      message: `Unsafe EVIDENCE_AV_MODE="${env.EVIDENCE_AV_MODE}" in template.`,
    });
  }

  if (String(env.ENABLE_EMAIL_DELIVERY || '').toLowerCase() === 'true') {
    for (const smtpKey of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM']) {
      if (!env[smtpKey]) {
        errors.push({
          code: 'ENV_TEMPLATE_MISSING_SMTP_KEY',
          field: smtpKey,
          message: `${smtpKey} is required when ENABLE_EMAIL_DELIVERY=true.`,
        });
      }
    }
  }

  // Safety checks: templates must NEVER carry real credentials or pre-authorize deployment
  if (env.NODE_ENV !== 'production') {
    errors.push({
      code: 'ENV_TEMPLATE_NODE_ENV_NOT_PRODUCTION',
      field: 'NODE_ENV',
      message: 'Template NODE_ENV must default to "production".',
    });
  }
  if (env.DEPLOYMENT_TARGET !== normalizedTarget) {
    errors.push({
      code: 'ENV_TEMPLATE_TARGET_MISMATCH',
      field: 'DEPLOYMENT_TARGET',
      message: `Template DEPLOYMENT_TARGET must equal "${normalizedTarget}".`,
    });
  }
  if (String(env.ENABLE_STUDENT_EVALUATION || '').toLowerCase() === 'true') {
    errors.push({
      code: 'ENV_TEMPLATE_DEC08_VIOLATION',
      field: 'ENABLE_STUDENT_EVALUATION',
      message: 'ENABLE_STUDENT_EVALUATION must default to "false" (DEC-08).',
    });
  }
  if (String(env.MONGOOSE_AUTO_INDEX || '').toLowerCase() !== 'false') {
    errors.push({
      code: 'ENV_TEMPLATE_AUTOINDEX_ENABLED',
      field: 'MONGOOSE_AUTO_INDEX',
      message: 'MONGOOSE_AUTO_INDEX must be "false".',
    });
  }
  if (
    String(env.ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD || '').toLowerCase() === 'true' ||
    String(env.ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD || '').toLowerCase() === 'true' ||
    String(env.S3_ALLOW_INSECURE_HTTP || '').toLowerCase() === 'true' ||
    String(env.EVIDENCE_AV_ALLOW_BYPASS || '').toLowerCase() === 'true'
  ) {
    errors.push({
      code: 'ENV_TEMPLATE_UNSAFE_OVERRIDE_ENABLED',
      field: 'ALLOW_LOCAL_* / S3_ALLOW_INSECURE_HTTP / EVIDENCE_AV_ALLOW_BYPASS',
      message: 'Unsafe dev/bypass overrides must never be enabled in deployment templates.',
    });
  }

  for (const flagKey of [
    'STAGING_DEPLOYMENT_AUTHORIZED',
    'STAGING_INDEX_DEPLOY_CONFIRMED',
    'PRODUCTION_DEPLOYMENT_AUTHORIZED',
    'PRODUCTION_DB_ACCESS_APPROVED',
    'PRODUCTION_INDEX_DEPLOY_CONFIRMED',
    'PRODUCTION_READONLY_AUDIT_AUTHORIZED',
    'ATLAS_INSPECT_CONFIRMED',
  ]) {
    if (String(env[flagKey] || '').toLowerCase() === 'true') {
      errors.push({
        code: 'ENV_TEMPLATE_PREAUTHORIZED_PROHIBITED',
        field: flagKey,
        message: `Template must never pre-authorize ${flagKey}=true.`,
      });
    }
  }

  for (const secretField of SECRET_OR_CREDENTIAL_FIELDS) {
    const val = env[secretField];
    if (val !== undefined && val !== '' && !hasUnmistakablePlaceholder(val)) {
      errors.push({
        code: 'ENV_TEMPLATE_NON_PLACEHOLDER_SECRET',
        field: secretField,
        message: `${secretField} must use an unmistakable <PLACEHOLDER> instead of a literal value.`,
      });
    }
  }

  // Host / DB safety invariants per target
  if (normalizedTarget === 'staging') {
    const stgUri = env.STAGING_MONGODB_URI || '';
    if (isLikelyProductionAtlasUri(stgUri)) {
      errors.push({
        code: 'ENV_TEMPLATE_STAGING_ATLAS_URI',
        field: 'STAGING_MONGODB_URI',
        message: 'Staging template DB URI must not target Atlas.',
      });
    }
    if (!stgUri.includes('replicaSet=')) {
      errors.push({
        code: 'ENV_TEMPLATE_MISSING_REPLICASET',
        field: 'STAGING_MONGODB_URI',
        message: 'Staging template DB URI must require ?replicaSet=...',
      });
    }
    if (env.PRODUCTION_DEPLOYMENT_AUTHORIZED || env.PRODUCTION_AUTHORIZATION_REF) {
      errors.push({
        code: 'ENV_TEMPLATE_CROSS_CONTAMINATION',
        field: 'PRODUCTION_*',
        message: 'Staging template must not include production authorization keys.',
      });
    }
    if (!hasUnmistakablePlaceholder(env.STAGING_AUTHORIZATION_REF)) {
      errors.push({
        code: 'ENV_TEMPLATE_NON_PLACEHOLDER_AUTH_REF',
        field: 'STAGING_AUTHORIZATION_REF',
        message: 'STAGING_AUTHORIZATION_REF must be an unmistakable placeholder.',
      });
    }
  } else {
    const prodUri = env.MONGODB_URI || '';
    if (!/^mongodb\+srv:\/\//i.test(prodUri) && !prodUri.includes('replicaSet=')) {
      errors.push({
        code: 'ENV_TEMPLATE_MISSING_REPLICASET',
        field: 'MONGODB_URI',
        message: 'Production template DB URI must require replica-set / SRV format.',
      });
    }
    if (!isValidProductionMigrationScope(env.PRODUCTION_MIGRATION_SCOPE)) {
      errors.push({
        code: 'ENV_TEMPLATE_INVALID_MIGRATION_SCOPE',
        field: 'PRODUCTION_MIGRATION_SCOPE',
        message: 'Production template must specify a valid safe migration scope.',
      });
    }
    if (
      !hasUnmistakablePlaceholder(env.PRODUCTION_AUTHORIZATION_REF) ||
      !hasUnmistakablePlaceholder(env.PRODUCTION_LAUNCH_SCOPE)
    ) {
      errors.push({
        code: 'ENV_TEMPLATE_NON_PLACEHOLDER_AUTH_REF',
        field: 'PRODUCTION_AUTHORIZATION_REF / PRODUCTION_LAUNCH_SCOPE',
        message: 'Production authorization/launch scope fields must use unmistakable placeholders.',
      });
    }
    if (env.STAGING_DEPLOYMENT_AUTHORIZED || env.STAGING_AUTHORIZATION_REF) {
      errors.push({
        code: 'ENV_TEMPLATE_CROSS_CONTAMINATION',
        field: 'STAGING_*',
        message: 'Production template must not contain staging authorization keys.',
      });
    }
  }

  // Raw template MUST fail actual validateDeploymentEnvironment() (never authorizes deployment)
  const rawValidation = validateDeploymentEnvironment(env, {
    target: normalizedTarget,
    requireSmtp: true,
  });
  if (rawValidation.ok) {
    errors.push({
      code: 'ENV_TEMPLATE_RAW_VALIDATED_UNEXPECTEDLY',
      field: normalizedTarget,
      message: 'Raw template unexpectedly passed deployment preflight!',
    });
  }

  // Hydrated template (with synthetic placeholders replaced) MUST satisfy actual validateDeploymentEnvironment()
  const hydrated = hydrateTemplatePlaceholders(env, normalizedTarget);
  const contractValidation = validateDeploymentEnvironment(hydrated, {
    target: normalizedTarget,
    requireSmtp: true,
  });
  if (!contractValidation.ok) {
    for (const err of contractValidation.errors) {
      errors.push({
        code: `ENV_TEMPLATE_CONTRACT_${err.code}`,
        field: err.field,
        message: `Hydrated template contract failed: ${err.message}`,
      });
    }
  }

  return {
    ok: errors.length === 0,
    target: normalizedTarget,
    keyCount: Object.keys(env).length,
    rawPreflightBlocked: rawValidation.ok === false,
    contractPreflightPassed: contractValidation.ok === true,
    errors,
  };
}

export function validateTemplateFiles({ stagingPath, productionPath }) {
  const stgContent = fs.readFileSync(stagingPath, 'utf8');
  const prodContent = fs.readFileSync(productionPath, 'utf8');

  const staging = validateEnvTemplateContent({ content: stgContent, target: 'staging' });
  const production = validateEnvTemplateContent({ content: prodContent, target: 'production' });

  // Cross-file check: staging and production auth ref placeholders must stay distinct
  const crossErrors = [];
  const stgEnv = parseEnvTemplateContent(stgContent).env;
  const prodEnv = parseEnvTemplateContent(prodContent).env;
  if (
    stgEnv.STAGING_AUTHORIZATION_REF &&
    prodEnv.PRODUCTION_AUTHORIZATION_REF &&
    stgEnv.STAGING_AUTHORIZATION_REF === prodEnv.PRODUCTION_AUTHORIZATION_REF
  ) {
    crossErrors.push({
      code: 'ENV_TEMPLATE_SHARED_AUTH_REF',
      field: 'STAGING_AUTHORIZATION_REF / PRODUCTION_AUTHORIZATION_REF',
      message: 'Staging and production authorization ref placeholders must be distinct.',
    });
  }

  const ok = staging.ok && production.ok && crossErrors.length === 0;
  return {
    ok,
    staging,
    production,
    crossErrors,
  };
}
