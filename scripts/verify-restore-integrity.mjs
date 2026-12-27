/**
 * Read-only backup-restore integrity & parity verification CLI (Phase F / G-05 / IAT-03).
 *
 * - Runs zero writes (`autoIndex: false, autoCreate: false, readPreference: 'secondaryPreferred'`).
 * - Refuses production Atlas URIs unless `RESTORE_VERIFY_ALLOW_ATLAS=true` is explicitly set
 *   (intended exclusively for isolated restore verification targets, never live prod writes).
 * - Prints PII-free aggregate counts, 75/75 index parity, legacy v1/v2 breakdown, and orphan checks.
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { isLikelyProductionAtlasUri } from '../lib/config/deploymentEnv.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const uri = String(
  process.env.RESTORE_VERIFY_URI || process.env.STAGING_MONGODB_URI || process.env.MONGODB_URI || ''
).trim();

if (!uri) {
  console.error(
    JSON.stringify({
      ok: false,
      error: 'RESTORE_URI_MISSING',
      message: 'Missing RESTORE_VERIFY_URI, STAGING_MONGODB_URI, or MONGODB_URI.',
    })
  );
  process.exit(2);
}

if (isLikelyProductionAtlasUri(uri) && process.env.RESTORE_VERIFY_ALLOW_ATLAS !== 'true') {
  console.error(
    JSON.stringify({
      ok: false,
      error: 'RESTORE_ATLAS_BLOCKED',
      message:
        'BLOCKED: Target URI resembles Atlas. Set RESTORE_VERIFY_ALLOW_ATLAS=true only for isolated restored snapshots.',
    })
  );
  process.exit(2);
}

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

const { verifyRestoreIntegrity } = await import('../lib/db/restoreVerification.js');

try {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
    autoCreate: false,
    readPreference: 'secondaryPreferred',
  });

  const report = await verifyRestoreIntegrity(mongoose.connection.db);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exitCode = 1;
  }
} catch (err) {
  console.error(
    JSON.stringify({
      ok: false,
      error: 'RESTORE_VERIFY_FAILED',
      message: `${err?.name || 'Error'}: ${err?.message || 'Unknown error'}`,
    })
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
