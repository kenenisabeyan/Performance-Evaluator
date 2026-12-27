/**
 * Controlled, additive-only production schema index inspection & deployment CLI (Phases F/G/H).
 *
 * - Default mode (`--dry-run` or omitted `--apply`) connects with `autoIndex: false, autoCreate: false`,
 *   executes zero database writes, and prints sanitized index parity across all 15 models (75 indexes).
 * - Apply mode (`--apply`) fails closed unless ALL explicit production approvals are set:
 *   1. `PRODUCTION_INDEX_DEPLOY_CONFIRMED=true`
 *   2. `PRODUCTION_DEPLOYMENT_AUTHORIZED=true` with distinct valid `PRODUCTION_AUTHORIZATION_REF`
 *   3. `PRODUCTION_DB_ACCESS_APPROVED=true` (DEC-02 gate)
 *   4. Live MongoDB topology confirms writable replica-set primary (`hello.setName && hello.isWritablePrimary`)
 * - Creates ONLY missing declared indexes via `collection.createIndex()`.
 *   NEVER executes `syncIndexes()`, `dropIndex()`, or data mutations, and never prints credentials/URIs.
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { isValidAuthorizationRef } from '../lib/config/deploymentEnv.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const args = new Set(process.argv.slice(2));
const applyMode = args.has('--apply') && !args.has('--dry-run');

const uri = String(process.env.MONGODB_URI || '').trim();
if (!uri) {
  console.error(
    JSON.stringify({ ok: false, error: 'ENV_MONGODB_URI_MISSING', message: 'Missing MONGODB_URI.' })
  );
  process.exit(2);
}

if (applyMode) {
  const indexConfirmed =
    String(process.env.PRODUCTION_INDEX_DEPLOY_CONFIRMED || '').trim().toLowerCase() === 'true';
  const prodAuthGranted =
    String(process.env.PRODUCTION_DEPLOYMENT_AUTHORIZED || '').trim().toLowerCase() === 'true';
  const prodAuthRef = String(process.env.PRODUCTION_AUTHORIZATION_REF || '').trim();
  const stagingAuthRef = String(process.env.STAGING_AUTHORIZATION_REF || '').trim();
  const dbAccessApproved =
    String(process.env.PRODUCTION_DB_ACCESS_APPROVED || '').trim().toLowerCase() === 'true';

  if (
    !indexConfirmed ||
    !prodAuthGranted ||
    !isValidAuthorizationRef(prodAuthRef) ||
    !dbAccessApproved ||
    (stagingAuthRef && prodAuthRef.toLowerCase() === stagingAuthRef.toLowerCase())
  ) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'PROD_INDEX_DEPLOY_NOT_AUTHORIZED',
        message:
          'BLOCKED: --apply requires PRODUCTION_INDEX_DEPLOY_CONFIRMED=true, PRODUCTION_DEPLOYMENT_AUTHORIZED=true, distinct valid PRODUCTION_AUTHORIZATION_REF, and PRODUCTION_DB_ACCESS_APPROVED=true.',
      })
    );
    process.exit(2);
  }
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

const { deployDeclaredIndexesAdditively } = await import('../lib/db/indexDeployment.js');

try {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
    autoCreate: false,
  });

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const replicaSet = Boolean(hello?.setName);
  const isWritablePrimary = Boolean(hello?.isWritablePrimary);

  if (applyMode && (!replicaSet || !isWritablePrimary)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'PROD_REPLICA_SET_PRIMARY_REQUIRED',
        replicaSet,
        isWritablePrimary,
        message: 'BLOCKED: Additive production index creation requires a writable replica-set primary.',
      })
    );
    process.exitCode = 2;
  } else {
    const result = await deployDeclaredIndexesAdditively(mongoose.connection.db, {
      dryRun: !applyMode,
    });

    const summary = {
      ok:
        result.after.totalMismatched === 0 &&
        (!applyMode || (result.after.parityVerified && replicaSet && isWritablePrimary)),
      mode: applyMode ? 'apply_additive_production' : 'dry_run_production',
      replicaSet,
      isWritablePrimary,
      totalModels: result.after.totalModels,
      totalDeclaredIndexes: result.after.totalDeclaredIndexes,
      createdCount: result.createdCount,
      totalPresent: result.after.totalPresent,
      totalMissing: result.after.totalMissing,
      totalMismatched: result.after.totalMismatched,
      totalExtraLegacy: result.after.totalExtraLegacy,
      parityVerified: result.after.parityVerified,
      collections: result.after.collections.map((c) => ({
        collection: c.collectionName,
        declared: c.declaredCount,
        present: c.presentCount,
        missing: c.missingCount,
        mismatched: c.mismatchedCount,
        extraLegacy: c.extraLegacyCount,
      })),
    };

    console.log(JSON.stringify(summary, null, 2));
    if (!summary.ok) {
      process.exitCode = 1;
    }
  }
} catch (err) {
  console.error(
    JSON.stringify({
      ok: false,
      error: 'PROD_INDEX_TOOL_FAILED',
      message: `${err?.name || 'Error'}: ${err?.message || 'Unknown error'}`,
    })
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
