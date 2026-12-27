/**
 * Staging/Production Configuration Preflight CLI (Workstream 07A).
 *
 * - Validates fail-fast staging/production environment invariants without logging secrets.
 * - Optional flags:
 *   - `--target=staging` (default) or `--target=production`
 *   - `--require-smtp` (fails if SMTP email delivery is disabled/unconfigured)
 *   - `--live-probes` (executes live Redis atomic capability probe + MongoDB RS ping & index parity check)
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const args = process.argv.slice(2);
const targetArg = args.find((a) => a.startsWith('--target='));
const target = targetArg ? targetArg.split('=')[1] : 'staging';
const requireSmtp = args.includes('--require-smtp');
const liveProbes = args.includes('--live-probes');

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootHref = pathToFileURL(rootDir + path.sep).href;
const aliasHookSource = `
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const rootHref = ${JSON.stringify(rootHref)};
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const base = fileURLToPath(new URL(specifier.slice(2), rootHref));
    for (const c of [base, base + '.js', base + '.mjs']) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) {
        return { shortCircuit: true, url: pathToFileURL(c).href };
      }
    }
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(aliasHookSource)}`);

const { validateDeploymentEnvironment } = await import('../lib/config/deploymentEnv.js');
const { probeRedisRateLimitCapability } = await import('../lib/rateLimit.js');
const { inspectDatabaseIndexes } = await import('../lib/db/indexDeployment.js');
const {
  probeClamAvDaemon,
  probeS3BucketConnectivity,
  probeSmtpRelay,
} = await import('../lib/config/liveDependencyProbes.js');

const report = validateDeploymentEnvironment(process.env, { target, requireSmtp });
const output = {
  target,
  ok: report.ok,
  summary: report.summary,
  errors: report.errors,
  warnings: report.warnings,
};

if (liveProbes && report.ok) {
  const probeResults = {};
  const uri = String(
    target === 'staging' ? process.env.STAGING_MONGODB_URI || process.env.MONGODB_URI : process.env.MONGODB_URI
  ).trim();
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
      autoIndex: false,
      autoCreate: false,
    });
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    const idxParity = await inspectDatabaseIndexes(mongoose.connection.db);
    const hasReplicaSet = Boolean(hello?.setName);
    const isWritablePrimary = Boolean(hello?.isWritablePrimary);
    probeResults.mongodb = {
      ok: hasReplicaSet && isWritablePrimary && idxParity.parityVerified,
      replicaSet: hasReplicaSet,
      isWritablePrimary,
      totalPresentIndexes: idxParity.totalPresent,
      totalMissingIndexes: idxParity.totalMissing,
      totalMismatchedIndexes: idxParity.totalMismatched,
      totalExtraLegacyIndexes: idxParity.totalExtraLegacy,
      parityVerified: idxParity.parityVerified,
    };
    if (!probeResults.mongodb.ok) {
      output.ok = false;
    }
  } catch (err) {
    probeResults.mongodb = { ok: false, error: err?.name || 'MongoError' };
    output.ok = false;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }

  probeResults.redis = await probeRedisRateLimitCapability({ env: process.env });
  if (!probeResults.redis.ok) {
    output.ok = false;
  }

  const [s3Probe, clamavProbe, smtpProbe] = await Promise.all([
    probeS3BucketConnectivity({ env: process.env }),
    probeClamAvDaemon({ env: process.env }),
    probeSmtpRelay({ env: process.env, requireSmtp }),
  ]);
  probeResults.s3 = s3Probe;
  probeResults.clamav = clamavProbe;
  probeResults.smtp = smtpProbe;
  if (!s3Probe.ok || !clamavProbe.ok || !smtpProbe.ok) {
    output.ok = false;
  }
  output.liveProbes = probeResults;
}

console.log(JSON.stringify(output, null, 2));
if (!output.ok) {
  process.exitCode = 1;
}
