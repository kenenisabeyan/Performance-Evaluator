/**
 * Read-only backup-restore integrity, index parity, and recovery verification CLI
 * (Phase F / G-05 / IAT-03).
 *
 * Usage:
 *   node scripts/verify-restore-integrity.mjs --target=isolated_restore --backup-ref=<snapshot-id>
 *   node scripts/verify-restore-integrity.mjs --target=staging --backup-ref=<snapshot-id>
 *   node scripts/verify-restore-integrity.mjs --target=production --backup-ref=<audit-id>
 *
 * Security Guarantees:
 * - Zero implicit fallback to `MONGODB_URI` or `STAGING_MONGODB_URI` for isolated restore checks.
 * - Rejects generic boolean overrides (`RESTORE_VERIFY_ALLOW_ATLAS=true` alone cannot authorize Atlas/prod).
 * - Never writes documents, creates collections/indexes, runs migrations, or prints URIs/secrets/PII.
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import {
  classifyAndAuthorizeRestoreTarget,
  redactSensitiveText,
} from '../lib/db/restoreVerification.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const argv = process.argv.slice(2);
const targetArg = argv.find((a) => a.startsWith('--target='));
const backupArg = argv.find((a) => a.startsWith('--backup-ref='));
const allowEmptySchemaOnly = argv.includes('--allow-empty-data');

const requestedTarget = targetArg ? targetArg.slice('--target='.length) : 'isolated_restore';
const requestedBackupRef = backupArg ? backupArg.slice('--backup-ref='.length) : '';

const authGate = classifyAndAuthorizeRestoreTarget({
  target: requestedTarget,
  backupRef: requestedBackupRef,
  env: process.env,
});

if (!authGate.ok) {
  console.error(
    JSON.stringify({
      ok: false,
      error: authGate.code,
      message: redactSensitiveText(authGate.message),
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
  await mongoose.connect(authGate.uri, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: false,
    autoCreate: false,
    readPreference: 'secondaryPreferred',
  });

  const report = await verifyRestoreIntegrity(mongoose.connection.db, {
    backupRef: authGate.backupRef,
    targetClassification: authGate.targetClassification,
    sanitizedTarget: authGate.sanitizedTarget,
    authorizationRef: authGate.authorizationRef,
    requireCoreData: !allowEmptySchemaOnly,
  });

  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exitCode = 1;
  }
} catch (err) {
  console.error(
    JSON.stringify({
      ok: false,
      backupRef: authGate.backupRef,
      targetClassification: authGate.targetClassification,
      sanitizedTarget: authGate.sanitizedTarget,
      error: 'RESTORE_VERIFY_CONNECTION_OR_QUERY_FAILED',
      errorName: err?.name || 'Error',
      message: redactSensitiveText(err?.message || 'Database verification failed'),
    })
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
