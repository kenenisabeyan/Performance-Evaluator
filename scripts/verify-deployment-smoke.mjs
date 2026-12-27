/**
 * Non-destructive post-deployment HTTP security, health, and RBAC smoke CLI.
 *
 * Reads ONLY URL/target classification/timeout from CLI arguments; secrets and session cookies
 * MUST be supplied via environment variables (`SMOKE_HEALTH_CHECK_TOKEN` / `HEALTH_CHECK_TOKEN`,
 * `SMOKE_ADMIN_COOKIE`, `SMOKE_TEAM_LEADER_COOKIE`, `SMOKE_EMPLOYEE_COOKIE`).
 */
import dotenv from 'dotenv';
import {
  parseSmokeCliArgs,
  runDeploymentSmokeChecks,
  validateSmokeTargetAndUrl,
} from '../lib/deploy/deploymentSmoke.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const cli = parseSmokeCliArgs(process.argv.slice(2));
if (!cli.ok) {
  console.error(JSON.stringify({ ok: false, error: cli.code, message: cli.message }, null, 2));
  process.exit(2);
}

const rawUrl = cli.url || process.env.SMOKE_BASE_URL || '';
const target = cli.target || process.env.SMOKE_TARGET || '';
const timeoutMs =
  cli.timeoutMs ??
  (process.env.SMOKE_TIMEOUT_MS
    ? Number.parseInt(String(process.env.SMOKE_TIMEOUT_MS).trim(), 10)
    : 5000);

const urlValidation = validateSmokeTargetAndUrl({ rawUrl, target });
if (!urlValidation.ok) {
  console.error(
    JSON.stringify(
      { ok: false, error: urlValidation.code, message: urlValidation.message },
      null,
      2
    )
  );
  process.exit(2);
}

let envExpected = {};
if (process.env.SMOKE_EXPECTED_CONFIG_JSON) {
  try {
    envExpected = JSON.parse(process.env.SMOKE_EXPECTED_CONFIG_JSON);
  } catch {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'SMOKE_INVALID_EXPECTED_CONFIG_JSON',
        message: 'SMOKE_EXPECTED_CONFIG_JSON must be valid JSON.',
      })
    );
    process.exit(2);
  }
}

const expectedConfig = {
  ...envExpected,
  ...(cli.expectHsts !== null ? { hsts: cli.expectHsts } : {}),
  ...(cli.expectRedisStrict !== null ? { redisStrict: cli.expectRedisStrict } : {}),
  ...(cli.expectObjectStorage !== null ? { objectStorage: cli.expectObjectStorage } : {}),
};

const result = await runDeploymentSmokeChecks({
  baseUrl: rawUrl,
  target,
  timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 5000,
  httpRedirectUrl: cli.httpRedirectUrl || process.env.SMOKE_HTTP_REDIRECT_URL || '',
  healthCheckToken: process.env.SMOKE_HEALTH_CHECK_TOKEN || process.env.HEALTH_CHECK_TOKEN || '',
  sessionCookies: {
    admin: process.env.SMOKE_ADMIN_COOKIE || '',
    teamLeader: process.env.SMOKE_TEAM_LEADER_COOKIE || '',
    employee: process.env.SMOKE_EMPLOYEE_COOKIE || '',
  },
  expectedConfig,
  requireAuthRbac: cli.requireAuthRbac,
});

console.log(JSON.stringify(result, null, 2));
if (!result.ok) {
  process.exitCode = 1;
}
