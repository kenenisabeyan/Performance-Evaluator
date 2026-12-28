import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeFileSha256,
  extractTarGzArchive,
  validateCycloneDxSbom,
} from './releasePackaging.mjs';

/**
 * Automated security & integrity verification for immutable ASTU-EPMS release artifacts,
 * CycloneDX SBOMs, and OCI Dockerfile/dockerignore definitions.
 */

const FORBIDDEN_TOPLEVEL_DIRS = ['tests', 'docs', '.git', 'storage', 'dist', 'releases'];
const FORBIDDEN_ENV_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.staging',
  '.env.staging.local',
  '.env.production',
  '.env.production.local',
  '.env.development',
  '.env.development.local',
  '.env.test',
  '.env.test.local',
  'env.local',
]);

const SECRET_FILE_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx']);

const INLINE_SECRET_PATTERNS = [
  { name: 'private_key_block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{16,}/ },
  { name: 'atlas_credentials_uri', regex: /mongodb\+srv:\/\/(?!prodSynthetic:)[^<\s:@]+:[^<\s@]+@(?!cluster0\.example\.mongodb\.net)[^\s"'`]+/i },
  { name: 'aws_long_term_key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
];

export function inspectDockerfileSecurity(rootDir) {
  const dockerfilePath = path.join(rootDir, 'Dockerfile');
  const dockerignorePath = path.join(rootDir, '.dockerignore');
  const errors = [];

  if (!fs.existsSync(dockerfilePath)) {
    return { ok: false, errors: ['Dockerfile missing'] };
  }
  if (!fs.existsSync(dockerignorePath)) {
    return { ok: false, errors: ['.dockerignore missing'] };
  }

  const df = fs.readFileSync(dockerfilePath, 'utf8');
  const di = fs.readFileSync(dockerignorePath, 'utf8');

  if (!/FROM\s+(?:base|node:[^\s]+)\s+AS\s+prod-deps/i.test(df)) {
    errors.push('Dockerfile must isolate a prod-deps stage');
  }
  if (!/npm ci --omit=dev --ignore-scripts/i.test(df) || /--legacy-peer-deps/i.test(df)) {
    errors.push('Dockerfile must install production dependencies cleanly via `npm ci --omit=dev --ignore-scripts` without `--legacy-peer-deps`');
  }
  if (!/USER\s+1001:1001/i.test(df)) {
    errors.push('Dockerfile runtime stage must execute as non-root USER 1001:1001');
  }
  if (!/HEALTHCHECK\b/i.test(df)) {
    errors.push('Dockerfile must define a container HEALTHCHECK');
  }
  if (!/ENTRYPOINT\s+\["node",\s*"scripts\/start-enforced\.mjs"\]/i.test(df)) {
    errors.push('Dockerfile ENTRYPOINT must enforce scripts/start-enforced.mjs');
  }
  if (/(?:ENV|ARG)\s+(?:NEXTAUTH_SECRET|MONGODB_URI|S3_SECRET_ACCESS_KEY|REDIS_REST_TOKEN|SMTP_PASS|HEALTH_CHECK_TOKEN)=/i.test(df)) {
    errors.push('Dockerfile must never embed secret ENV or ARG values');
  }

  for (const requiredIgnore of ['.env', 'env.local', 'node_modules', '.next', 'storage', '*.pem', '*.key']) {
    if (!di.includes(requiredIgnore)) {
      errors.push(`.dockerignore missing required exclusion: ${requiredIgnore}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

function walkFiles(dir, baseDir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, out);
    } else {
      out.push({ full, rel, name: entry.name });
    }
  }
  return out;
}

/**
 * Unpacks and performs full security verification on a built release bundle:
 * 1. SHA-256 integrity of `.tar.gz`, `package-lock.json`, and `sbom.cdx.json`.
 * 2. CycloneDX v1.5 validation + zero `devDependencies` check in SBOM & `node_modules/`.
 * 3. Absence of `.env*` secrets, keys, upload artifacts, `.next/cache`, `tests/`, `docs/`.
 * 4. Content secret scan across packaged application code & manifest/SBOM files.
 */
export function verifyReleaseArtifactSecurity({
  releaseDir,
  rootDir = process.cwd(),
}) {
  const manifestPath = path.join(releaseDir, 'release-manifest.json');
  const sbomPath = path.join(releaseDir, 'sbom.cdx.json');
  const findings = [];

  if (!fs.existsSync(manifestPath)) {
    return { ok: false, findings: ['Missing release-manifest.json'] };
  }
  if (!fs.existsSync(sbomPath)) {
    return { ok: false, findings: ['Missing sbom.cdx.json'] };
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sbom = JSON.parse(fs.readFileSync(sbomPath, 'utf8'));
  const archivePath = path.join(releaseDir, manifest.artifact?.filename || '');

  if (!archivePath || !fs.existsSync(archivePath)) {
    return { ok: false, findings: [`Missing release archive: ${manifest.artifact?.filename}`] };
  }

  const actualArchiveSha = computeFileSha256(archivePath);
  const actualArchiveSize = fs.statSync(archivePath).size;
  if (actualArchiveSha !== manifest.artifact?.sha256) {
    findings.push(`Archive SHA-256 mismatch: expected ${manifest.artifact?.sha256}, got ${actualArchiveSha}`);
  }
  if (actualArchiveSize !== manifest.artifact?.sizeBytes) {
    findings.push(`Archive byte size mismatch: expected ${manifest.artifact?.sizeBytes}, got ${actualArchiveSize}`);
  }

  const actualSbomSha = computeFileSha256(sbomPath);
  if (actualSbomSha !== manifest.sbom?.sha256) {
    findings.push(`SBOM SHA-256 mismatch: expected ${manifest.sbom?.sha256}, got ${actualSbomSha}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const devDepNames = Object.keys(pkg.devDependencies || {});
  const sbomCheck = validateCycloneDxSbom(sbom, { devDependencyNames: devDepNames });
  if (!sbomCheck.ok) {
    findings.push(...sbomCheck.errors);
  }

  // Extract tarball to temporary directory for clean content & runtime dependency audit
  const inspectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-artifact-scan-'));
  let fileCount = 0;
  let installedDevDepsFound = [];
  let forbiddenFilesFound = [];
  let secretScanHits = [];

  try {
    extractTarGzArchive({ archiveFile: archivePath, targetDir: inspectDir });

    const packedPkg = JSON.parse(fs.readFileSync(path.join(inspectDir, 'package.json'), 'utf8'));
    const packedLockSha = computeFileSha256(path.join(inspectDir, 'package-lock.json'));
    if (packedLockSha !== manifest.lockfile?.sha256) {
      findings.push('Packed package-lock.json SHA-256 differs from release-manifest.json');
    }

    if (!fs.existsSync(path.join(inspectDir, '.next', 'BUILD_ID'))) {
      findings.push('Packed artifact is missing compiled .next/BUILD_ID');
    }
    if (fs.existsSync(path.join(inspectDir, '.next', 'cache'))) {
      findings.push('Packed artifact retains .next/cache build directory');
    }
    for (const forbiddenDir of FORBIDDEN_TOPLEVEL_DIRS) {
      if (fs.existsSync(path.join(inspectDir, forbiddenDir))) {
        findings.push(`Packed artifact contains forbidden directory: ${forbiddenDir}`);
      }
    }

    // Confirm no devDependencies exist inside packed node_modules
    for (const devPkg of devDepNames) {
      const candidatePath = path.join(inspectDir, 'node_modules', ...devPkg.split('/'));
      if (fs.existsSync(candidatePath)) {
        installedDevDepsFound.push(devPkg);
      }
    }
    if (installedDevDepsFound.length > 0) {
      findings.push(`Development dependencies installed in runtime node_modules: ${installedDevDepsFound.join(', ')}`);
    }

    // Verify required PDF fonts & enforced startup assets inside packed artifact
    for (const reqAsset of [
      'assets/fonts/NotoSans_400Regular.ttf',
      'assets/fonts/NotoSansEthiopic_400Regular.ttf',
      'scripts/start-enforced.mjs',
      'instrumentation.js',
      'middleware.js',
    ]) {
      if (!fs.existsSync(path.join(inspectDir, reqAsset))) {
        findings.push(`Missing required runtime file in artifact: ${reqAsset}`);
      }
    }

    const allFiles = walkFiles(inspectDir, inspectDir);
    fileCount = allFiles.length;

    for (const f of allFiles) {
      if (FORBIDDEN_ENV_BASENAMES.has(f.name) || SECRET_FILE_EXTENSIONS.has(path.extname(f.name).toLowerCase())) {
        forbiddenFilesFound.push(f.rel);
      }
      if (f.rel.startsWith('public/uploads/profiles/') && f.name !== '.gitkeep') {
        forbiddenFilesFound.push(f.rel);
      }
      // Scan non-node_modules source/config/manifest text files for embedded secrets
      if (
        !f.rel.startsWith('node_modules/') &&
        !f.rel.startsWith('.next/static/') &&
        /\.(?:js|mjs|jsx|json|txt)$/i.test(f.name)
      ) {
        const txt = fs.readFileSync(f.full, 'utf8');
        for (const pat of INLINE_SECRET_PATTERNS) {
          if (pat.regex.test(txt)) {
            secretScanHits.push({ file: f.rel, pattern: pat.name });
          }
        }
      }
    }

    if (forbiddenFilesFound.length > 0) {
      findings.push(`Forbidden env/key/upload files in artifact: ${forbiddenFilesFound.join(', ')}`);
    }
    if (secretScanHits.length > 0) {
      findings.push(`Embedded secret pattern hits: ${JSON.stringify(secretScanHits)}`);
    }

    // Also scan manifest + SBOM text themselves for leaked secrets
    const metaText = `${fs.readFileSync(manifestPath, 'utf8')}\n${fs.readFileSync(sbomPath, 'utf8')}`;
    for (const pat of INLINE_SECRET_PATTERNS) {
      if (pat.regex.test(metaText)) {
        findings.push(`Secret pattern detected in manifest/SBOM: ${pat.name}`);
      }
    }

    if (packedPkg.name !== manifest.name) {
      findings.push('Packed package.json name mismatch with manifest');
    }
  } finally {
    fs.rmSync(inspectDir, { recursive: true, force: true });
  }

  const dockerfileCheck = inspectDockerfileSecurity(rootDir);
  if (!dockerfileCheck.ok) {
    findings.push(...dockerfileCheck.errors);
  }

  return {
    ok: findings.length === 0,
    findings,
    archiveSha256: actualArchiveSha,
    archiveSizeBytes: actualArchiveSize,
    sbomSha256: actualSbomSha,
    sbomComponentCount: sbomCheck.componentCount,
    packedFileCount: fileCount,
    installedDevDepsFound,
    forbiddenFilesFound,
    secretScanHits,
    dockerfileCheck,
  };
}
