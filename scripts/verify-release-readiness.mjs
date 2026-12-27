/**
 * Non-destructive Release-Candidate Integrity & Readiness Gate CLI (Phase C / Phase H Steps 1–2).
 *
 * Verifies locally without network or production DB access:
 * - Git HEAD resolution and clean working tree (unless `--allow-dirty` is explicitly passed)
 * - `.gitignore` coverage for secret env files, keys, private evidence storage, and uploaded avatars
 * - Zero tracked `.env*` secrets or generated upload artifacts in `public/uploads/profiles/`
 * - Presence of required OFL 1.1 Noto Sans / Noto Sans Ethiopic font assets for server PDFs
 * - Schema index inventory parity (15 models, 75 declared indexes)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const args = new Set(process.argv.slice(2));
const allowDirty = args.has('--allow-dirty');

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

const { collectDeclaredSchemaIndexes } = await import('../lib/db/indexDeployment.js');

const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim();
const gitStatusRaw = execFileSync('git', ['status', '--short'], {
  cwd: rootDir,
  encoding: 'utf8',
}).trim();
const gitClean = gitStatusRaw.length === 0;

const trackedFilesRaw = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' });
const trackedFiles = trackedFilesRaw.split(/\r?\n/).filter(Boolean);

const trackedSecrets = trackedFiles.filter((f) => {
  const base = path.basename(f);
  return /^\.env(\.|$)/i.test(base) && !/\.example$/i.test(base);
});

const trackedGeneratedUploads = trackedFiles.filter(
  (f) => f.startsWith('public/uploads/profiles/') && path.basename(f) !== '.gitkeep'
);

const gitignoreText = fs.existsSync(path.join(rootDir, '.gitignore'))
  ? fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8')
  : '';
const requiredIgnorePatterns = [
  '.env',
  '.env.local',
  '.env.staging',
  '.env.production',
  '*.pem',
  '*.key',
  '/storage',
  '/public/uploads/profiles/*',
];
const missingIgnorePatterns = requiredIgnorePatterns.filter((p) => !gitignoreText.includes(p));

const requiredFonts = [
  'assets/fonts/NotoSans_400Regular.ttf',
  'assets/fonts/NotoSans_700Bold.ttf',
  'assets/fonts/NotoSansEthiopic_400Regular.ttf',
  'assets/fonts/NotoSansEthiopic_700Bold.ttf',
  'assets/fonts/OFL-1.1.txt',
];
const missingFonts = requiredFonts.filter((rel) => {
  const p = path.join(rootDir, rel);
  return !fs.existsSync(p) || fs.statSync(p).size === 0;
});

const schemaSummary = collectDeclaredSchemaIndexes();
const schemaValid =
  schemaSummary.totalModels === 15 && schemaSummary.totalDeclaredIndexes === 75;

const checks = {
  gitCleanOrAllowed: gitClean || allowDirty,
  noTrackedSecretEnvFiles: trackedSecrets.length === 0,
  noTrackedProfileUploadArtifacts: trackedGeneratedUploads.length === 0,
  gitignoreHardened: missingIgnorePatterns.length === 0,
  pdfFontsPresent: missingFonts.length === 0,
  schemaInventoryComplete: schemaValid,
};

const ok = Object.values(checks).every(Boolean);

console.log(
  JSON.stringify(
    {
      ok,
      verifiedAt: new Date().toISOString(),
      releaseCommit: gitHead,
      gitClean,
      allowDirty,
      checks,
      details: {
        trackedSecretsCount: trackedSecrets.length,
        trackedGeneratedUploadsCount: trackedGeneratedUploads.length,
        missingIgnorePatterns,
        missingFonts,
        totalModels: schemaSummary.totalModels,
        totalDeclaredIndexes: schemaSummary.totalDeclaredIndexes,
      },
    },
    null,
    2
  )
);

if (!ok) {
  process.exitCode = 1;
}
