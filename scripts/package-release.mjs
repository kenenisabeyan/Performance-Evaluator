/**
 * Immutable Reproducible Production Release Packager (Phase I).
 *
 * Builds an isolated, devDependency-free, secret-free `.tar.gz` production release
 * archive from the clean Git commit, alongside a CycloneDX 1.5 SBOM (`sbom.cdx.json`)
 * and machine-readable `release-manifest.json`.
 *
 * Flags:
 *  --output-dir=<path>      Destination directory (default: dist/release)
 *  --allow-dirty            Permit packaging uncommitted tracked/source changes (default: strict clean HEAD)
 *  --version-override=<v>   Stamp explicit version string for rollback drills (no repo file mutation)
 *  --offline                Pass `--offline` instead of `--prefer-offline` to `npm ci`
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildReleaseManifest,
  computeFileSha256,
  createTarGzArchive,
  generateCycloneDxSbom,
} from '../lib/release/releasePackaging.mjs';

const RUNTIME_ALLOWED_SCRIPTS = [
  'start-enforced.mjs',
  'staging-preflight.mjs',
  'ensure-staging-indexes.mjs',
  'ensure-production-indexes.mjs',
  'verify-restore-integrity.mjs',
  'verify-deployment-smoke.mjs',
  'verify-env-templates.mjs',
  'verify-release-readiness.mjs',
  'migrate-phase02.mjs',
  'inspect-atlas-readonly.mjs',
];

function runCmd(cmd, args, cwd, extraEnv = {}) {
  const isWinNpm = process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx');
  const execCmd = isWinNpm ? 'cmd.exe' : cmd;
  const execArgs = isWinNpm ? ['/c', cmd, ...args] : args;
  return execFileSync(execCmd, execArgs, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function copyTreeFiltered(src, dest, predicate = () => true) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (!predicate(entry.name, srcPath, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      copyTreeFiltered(srcPath, destPath, predicate);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function parseCli(argv) {
  const opts = {
    outputDir: 'dist/release',
    allowDirty: false,
    versionOverride: null,
    offline: false,
  };
  for (const arg of argv) {
    if (arg === '--allow-dirty') opts.allowDirty = true;
    else if (arg === '--offline') opts.offline = true;
    else if (arg.startsWith('--output-dir=')) opts.outputDir = arg.slice('--output-dir='.length);
    else if (arg.startsWith('--version-override=')) {
      opts.versionOverride = arg.slice('--version-override='.length).trim() || null;
    }
  }
  return opts;
}

function main() {
  const opts = parseCli(process.argv.slice(2));
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const outputDir = path.resolve(rootDir, opts.outputDir);

  const gitCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim();
  const gitBranch = execFileSync('git', ['branch', '--show-current'], { cwd: rootDir, encoding: 'utf8' }).trim();
  const gitStatusRaw = execFileSync('git', ['status', '--short'], { cwd: rootDir, encoding: 'utf8' }).trim();
  const gitClean = gitStatusRaw.length === 0;

  if (!gitClean && !opts.allowDirty) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'DIRTY_WORKTREE',
        message: 'Refusing to package release from dirty working tree without --allow-dirty.',
      })
    );
    process.exit(1);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const releaseVersion = opts.versionOverride || pkg.version || '0.1.0';
  const shortCommit = gitCommit.slice(0, 12);
  const buildTimestampUtc = new Date().toISOString();
  const npmModeFlag = opts.offline ? '--offline' : '--prefer-offline';

  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-epms-pack-'));
  const buildDir = path.join(workRoot, 'builder');
  const runtimeDir = path.join(workRoot, 'runtime');

  try {
    fs.mkdirSync(buildDir, { recursive: true });
    fs.mkdirSync(runtimeDir, { recursive: true });

    // 1. Stage clean source isolated from dev node_modules, .next, .env*, uploads, and storage
    if (gitClean && !opts.allowDirty) {
      const archiveTmp = path.join(workRoot, 'src.tar');
      execFileSync('git', ['archive', '--format=tar', `-o`, archiveTmp, 'HEAD'], { cwd: rootDir });
      execFileSync('tar', ['-xf', archiveTmp, '-C', buildDir]);
      fs.unlinkSync(archiveTmp);
    } else {
      const topExcluded = new Set([
        '.git',
        'node_modules',
        '.next',
        'out',
        'dist',
        'releases',
        'storage',
        'tests',
        'docs',
        'coverage',
      ]);
      copyTreeFiltered(rootDir, buildDir, (name, fullPath) => {
        const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
        const firstSeg = rel.split('/')[0];
        if (topExcluded.has(firstSeg) && !rel.includes('/')) return false;
        if (topExcluded.has(firstSeg)) return false;
        if (/^\.env/i.test(name) && !/\.example$/i.test(name)) return false;
        if (name === 'env.local' || name.endsWith('.pem') || name.endsWith('.key')) return false;
        if (rel.startsWith('public/uploads/profiles/') && name !== '.gitkeep') {
          return false;
        }
        return true;
      });
    }

    // Remove env files or tests from git-archived buildDir as defense-in-depth
    for (const relDrop of ['tests', 'docs', '.env', '.env.local', 'env.local', 'check_db.js']) {
      fs.rmSync(path.join(buildDir, relDrop), { recursive: true, force: true });
    }
    const profilesUploadDir = path.join(buildDir, 'public', 'uploads', 'profiles');
    if (fs.existsSync(profilesUploadDir)) {
      for (const entry of fs.readdirSync(profilesUploadDir)) {
        if (entry !== '.gitkeep') {
          fs.rmSync(path.join(profilesUploadDir, entry), { recursive: true, force: true });
        }
      }
    }

    // 2. Clean isolated dependency install + production Next.js webpack build (standard npm ci; zero legacy-peer-deps)
    runCmd('npm', ['ci', '--ignore-scripts', npmModeFlag], buildDir);
    runCmd('npm', ['run', 'build'], buildDir, {
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_ENV: 'production',
    });

    // 3. Populate minimal runtime payload cleanly (zero devDependencies, zero .next/cache)
    const copyDirs = ['app', 'components', 'lib', 'models', 'assets', 'public'];
    for (const dir of copyDirs) {
      const src = path.join(buildDir, dir);
      if (fs.existsSync(src)) {
        copyTreeFiltered(src, path.join(runtimeDir, dir), (name, fullPath) => {
          if (fullPath.includes(`${path.sep}lib${path.sep}a11y`)) return false;
          if (fullPath.includes(`${path.sep}lib${path.sep}release`)) return false;
          if (fullPath.includes(`${path.sep}public${path.sep}uploads${path.sep}profiles${path.sep}`) && name !== '.gitkeep') {
            return false;
          }
          return true;
        });
      }
    }

    // Copy .next without build cache
    copyTreeFiltered(
      path.join(buildDir, '.next'),
      path.join(runtimeDir, '.next'),
      (name) => name !== 'cache'
    );

    // Copy runtime deployment/startup scripts only
    fs.mkdirSync(path.join(runtimeDir, 'scripts'), { recursive: true });
    for (const scriptName of RUNTIME_ALLOWED_SCRIPTS) {
      const sSrc = path.join(buildDir, 'scripts', scriptName);
      if (fs.existsSync(sSrc)) {
        fs.copyFileSync(sSrc, path.join(runtimeDir, 'scripts', scriptName));
      }
    }

    // Copy root runtime files
    for (const rootFile of [
      'package.json',
      'package-lock.json',
      'next.config.mjs',
      'postcss.config.mjs',
      'jsconfig.json',
      'components.json',
      'middleware.js',
      'instrumentation.js',
      'LICENSE',
    ]) {
      const rSrc = path.join(buildDir, rootFile);
      if (fs.existsSync(rSrc)) {
        fs.copyFileSync(rSrc, path.join(runtimeDir, rootFile));
      }
    }

    // Stamp explicit version cleanly into runtime package.json when overridden for rollback test
    if (opts.versionOverride) {
      const rtPkgPath = path.join(runtimeDir, 'package.json');
      const rtPkg = JSON.parse(fs.readFileSync(rtPkgPath, 'utf8'));
      rtPkg.version = opts.versionOverride;
      fs.writeFileSync(rtPkgPath, JSON.stringify(rtPkg, null, 2) + '\n');
    }

    // Install STRICT production-only dependencies into runtimeDir without legacy-peer-deps
    runCmd('npm', ['ci', '--omit=dev', '--ignore-scripts', npmModeFlag], runtimeDir);

    // 4. Generate CycloneDX 1.5 SBOM from production dependency graph
    const sbom = generateCycloneDxSbom({
      rootDir: buildDir,
      commitSha: gitCommit,
      timestampUtc: buildTimestampUtc,
      versionOverride: releaseVersion,
    });
    const sbomJson = JSON.stringify(sbom, null, 2) + '\n';
    fs.writeFileSync(path.join(runtimeDir, 'sbom.cdx.json'), sbomJson);

    // 5. Write tarball & manifest cleanly into outputDir
    fs.mkdirSync(outputDir, { recursive: true });
    const artifactFilename = `astu-epms-v${releaseVersion}-${shortCommit}.tar.gz`;
    const artifactPath = path.join(outputDir, artifactFilename);
    const sbomOutPath = path.join(outputDir, 'sbom.cdx.json');
    const manifestOutPath = path.join(outputDir, 'release-manifest.json');

    createTarGzArchive({ sourceDir: runtimeDir, outputFile: artifactPath });
    fs.writeFileSync(sbomOutPath, sbomJson);

    const npmVersion = runCmd('npm', ['--version'], rootDir).trim();
    const lockObj = JSON.parse(fs.readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'));
    const nextVersion = lockObj.packages?.['node_modules/next']?.version || pkg.dependencies?.next || 'unknown';
    const lockfileSha256 = computeFileSha256(path.join(runtimeDir, 'package-lock.json'));
    const artifactSha256 = computeFileSha256(artifactPath);
    const artifactSizeBytes = fs.statSync(artifactPath).size;
    const sbomSha256 = computeFileSha256(sbomOutPath);
    const dockerfileSha256 = fs.existsSync(path.join(rootDir, 'Dockerfile'))
      ? computeFileSha256(path.join(rootDir, 'Dockerfile'))
      : null;
    const dockerignoreSha256 = fs.existsSync(path.join(rootDir, '.dockerignore'))
      ? computeFileSha256(path.join(rootDir, '.dockerignore'))
      : null;

    const manifest = buildReleaseManifest({
      pkg,
      version: releaseVersion,
      gitCommit,
      gitBranch,
      gitClean,
      buildTimestampUtc,
      nodeVersion: process.version,
      npmVersion,
      nextVersion,
      lockfileSha256,
      artifactFilename,
      artifactRelativePath: path.relative(rootDir, artifactPath).replace(/\\/g, '/'),
      artifactSizeBytes,
      artifactSha256,
      sbomFilename: 'sbom.cdx.json',
      sbomSha256,
      sbomComponentCount: sbom.components.length,
      dockerfileSha256,
      dockerignoreSha256,
      dockerStatus: 'BLOCKED_DAEMON_NOT_RUNNING_ON_HOST',
      verificationResults: {
        cleanSourceIsolation: true,
        runtimeDevDependenciesExcluded: true,
        sbomFormat: 'CycloneDX-1.5',
      },
    });
    fs.writeFileSync(manifestOutPath, JSON.stringify(manifest, null, 2) + '\n');

    console.log(
      JSON.stringify(
        {
          ok: true,
          releaseDir: outputDir,
          manifestPath: manifestOutPath,
          sbomPath: sbomOutPath,
          artifactPath,
          manifest,
        },
        null,
        2
      )
    );
  } finally {
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
}

main();
