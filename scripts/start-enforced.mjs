/**
 * Enforced production/staging startup wrapper (Workstream 07B).
 * Validates deployment environment and authorization gates BEFORE spawning `next start`.
 * Preflight failures exit non-zero cleanly without leaking secrets or starting the HTTP server.
 */
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateDeploymentEnvironment } from '../lib/config/deploymentEnv.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const rawArgs = process.argv.slice(2);
let target = 'auto';
let requireSmtp = false;
const nextArgs = [];

for (const arg of rawArgs) {
  if (arg.startsWith('--target=')) {
    target = arg.split('=')[1] || 'auto';
  } else if (arg === '--require-smtp') {
    requireSmtp = true;
  } else {
    nextArgs.push(arg);
  }
}

const normalizedTarget = String(target || 'auto').trim().toLowerCase();
if (!['auto', 'staging', 'production'].includes(normalizedTarget)) {
  console.error(
    JSON.stringify(
      {
        status: 'STARTUP_BLOCKED_BY_PREFLIGHT',
        target: normalizedTarget,
        errors: [
          {
            code: 'ENV_DEPLOYMENT_TARGET_INVALID',
            field: '--target',
            message: 'Startup target must be "staging", "production", or "auto".',
          },
        ],
        warnings: [],
      },
      null,
      2
    )
  );
  process.exit(1);
}

const envTargetRaw = String(process.env.DEPLOYMENT_TARGET || '').trim().toLowerCase();
if (
  (normalizedTarget === 'staging' || normalizedTarget === 'production') &&
  envTargetRaw &&
  envTargetRaw !== normalizedTarget
) {
  console.error(
    JSON.stringify(
      {
        status: 'STARTUP_BLOCKED_BY_PREFLIGHT',
        target: normalizedTarget,
        errors: [
          {
            code: 'ENV_DEPLOYMENT_TARGET_MISMATCH',
            field: 'DEPLOYMENT_TARGET',
            message: `CLI --target=${normalizedTarget} conflicts with DEPLOYMENT_TARGET=${envTargetRaw}.`,
          },
        ],
        warnings: [],
      },
      null,
      2
    )
  );
  process.exit(1);
}

const envForStart = {
  ...process.env,
  NODE_ENV: process.env.NODE_ENV || 'production',
  ...(normalizedTarget === 'staging' || normalizedTarget === 'production'
    ? { DEPLOYMENT_TARGET: normalizedTarget }
    : {}),
};

const report = validateDeploymentEnvironment(envForStart, {
  target: normalizedTarget,
  requireSmtp,
});
if (!report.ok) {
  console.error(
    JSON.stringify(
      {
        status: 'STARTUP_BLOCKED_BY_PREFLIGHT',
        target: report.target,
        errors: report.errors,
        warnings: report.warnings,
      },
      null,
      2
    )
  );
  process.exit(1);
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nextBin = path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');

const child = spawn(process.execPath, [nextBin, 'start', ...nextArgs], {
  cwd: rootDir,
  stdio: 'inherit',
  env: envForStart,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}
