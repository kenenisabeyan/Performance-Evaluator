/**
 * Additive, non-destructive schema index inspection and deployment CLI for staging.
 *
 * - Default mode (`--dry-run` or omitted `--apply`) performs zero writes and prints
 *   per-collection index parity across all 15 Mongoose models (75 declared indexes).
 * - Apply mode (`--apply`) requires `STAGING_INDEX_DEPLOY_CONFIRMED=true` and creates
 *   ONLY missing declared indexes via `collection.createIndex()`. It NEVER calls
 *   `syncIndexes()` or `dropIndex()`, preserving all existing/legacy indexes.
 * - Refuses `mongodb+srv://` / `.mongodb.net` URIs unless `STAGING_INDEX_ALLOW_ATLAS=true`
 *   is also explicitly set.
 */
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

function isLikelyAtlas(uriValue) {
  const raw = String(uriValue || '').trim().toLowerCase();
  if (!raw) return false;
  return raw.startsWith('mongodb+srv://') || raw.includes('.mongodb.net');
}

const args = new Set(process.argv.slice(2));
const applyMode = args.has('--apply') && !args.has('--dry-run');

const uri = String(process.env.STAGING_MONGODB_URI || process.env.MONGODB_URI || '').trim();
if (!uri) {
  console.error('Missing STAGING_MONGODB_URI or MONGODB_URI.');
  process.exit(2);
}

if (isLikelyAtlas(uri) && process.env.STAGING_INDEX_ALLOW_ATLAS !== 'true') {
  console.error(
    'BLOCKED: Target URI resembles a MongoDB Atlas cluster. Production Atlas is excluded from staging index deployment.'
  );
  process.exit(2);
}

if (applyMode && process.env.STAGING_INDEX_DEPLOY_CONFIRMED !== 'true') {
  console.error(
    'BLOCKED: Set STAGING_INDEX_DEPLOY_CONFIRMED=true to run additive index creation (--apply).'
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

const { deployDeclaredIndexesAdditively } = await import('../lib/db/indexDeployment.js');

try {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: false,
  });

  const result = await deployDeclaredIndexesAdditively(mongoose.connection.db, {
    dryRun: !applyMode,
  });

  const summary = {
    mode: applyMode ? 'apply_additive' : 'dry_run',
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
  if (result.after.totalMismatched > 0 || (applyMode && !result.after.parityVerified)) {
    process.exitCode = 1;
  }
} catch (err) {
  console.error('STAGING_INDEX_TOOL_FAILED:', err?.name || 'Error', err?.message || err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
