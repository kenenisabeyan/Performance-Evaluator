import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const {
  buildReleaseManifest,
  computeFileSha256,
  createTarGzArchive,
  generateCycloneDxSbom,
  validateCycloneDxSbom,
} = await import('../lib/release/releasePackaging.mjs');

const {
  inspectDockerfileSecurity,
  verifyReleaseArtifactSecurity,
} = await import('../lib/release/artifactSecurity.mjs');

describe('Phase I: Immutable Release Packaging, CycloneDX SBOM & Artifact Security', () => {
  it('generates valid CycloneDX 1.5 production SBOM excluding all devDependencies', () => {
    const rootDir = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const devDepNames = Object.keys(pkg.devDependencies || {});
    const sbom = generateCycloneDxSbom({
      rootDir,
      commitSha: '1e2cbd240e3ed5f02c4e9556150583f43bacc16e',
      timestampUtc: '2026-12-27T15:00:00.000Z',
    });

    const validation = validateCycloneDxSbom(sbom, { devDependencyNames: devDepNames });
    assert.equal(validation.ok, true, `SBOM validation failed: ${validation.errors.join('; ')}`);
    assert.ok(sbom.components.length >= 26);

    const names = new Set(sbom.components.map((c) => c.name));
    assert.equal(names.has('next'), true);
    assert.equal(names.has('mongoose'), true);
    assert.equal(names.has('nodemailer'), true);
    for (const devPkg of devDepNames) {
      assert.equal(names.has(devPkg), false, `Dev dependency leaked into production SBOM: ${devPkg}`);
    }

    const tampered = {
      ...sbom,
      components: [...sbom.components, { type: 'library', name: 'playwright-core', version: '1.66.0', purl: 'pkg:npm/playwright-core@1.66.0' }],
    };
    const tamperedValidation = validateCycloneDxSbom(tampered, { devDependencyNames: devDepNames });
    assert.equal(tamperedValidation.ok, false);
  });

  it('verifies hardened Dockerfile and .dockerignore controls', () => {
    const check = inspectDockerfileSecurity(process.cwd());
    assert.equal(check.ok, true, `Dockerfile security check failed: ${check.errors.join('; ')}`);
  });

  it('verifies clean tar.gz release artifact integrity and flags secret, env, or devDependency leaks', () => {
    const rootDir = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'astu-rel-unit-'));

    try {
      const stageDir = path.join(tempRoot, 'stage');
      const releaseDir = path.join(tempRoot, 'out');
      fs.mkdirSync(path.join(stageDir, '.next'), { recursive: true });
      fs.mkdirSync(path.join(stageDir, 'assets', 'fonts'), { recursive: true });
      fs.mkdirSync(path.join(stageDir, 'scripts'), { recursive: true });
      fs.mkdirSync(path.join(stageDir, 'node_modules', 'next'), { recursive: true });

      fs.copyFileSync(path.join(rootDir, 'package.json'), path.join(stageDir, 'package.json'));
      fs.copyFileSync(path.join(rootDir, 'package-lock.json'), path.join(stageDir, 'package-lock.json'));
      fs.writeFileSync(path.join(stageDir, '.next', 'BUILD_ID'), 'synthetic-build-id');
      fs.writeFileSync(path.join(stageDir, 'assets', 'fonts', 'NotoSans_400Regular.ttf'), 'font');
      fs.writeFileSync(path.join(stageDir, 'assets', 'fonts', 'NotoSansEthiopic_400Regular.ttf'), 'font');
      fs.writeFileSync(path.join(stageDir, 'scripts', 'start-enforced.mjs'), '// stub');
      fs.writeFileSync(path.join(stageDir, 'instrumentation.js'), '// stub');
      fs.writeFileSync(path.join(stageDir, 'middleware.js'), '// stub');

      const archiveFile = path.join(releaseDir, 'astu-epms-v0.1.0-test.tar.gz');
      createTarGzArchive({ sourceDir: stageDir, outputFile: archiveFile });

      const sbom = generateCycloneDxSbom({ rootDir, commitSha: '1e2cbd240e3ed5f02c4e9556150583f43bacc16e' });
      const sbomFile = path.join(releaseDir, 'sbom.cdx.json');
      fs.mkdirSync(releaseDir, { recursive: true });
      fs.writeFileSync(sbomFile, JSON.stringify(sbom, null, 2));

      const manifest = buildReleaseManifest({
        pkg,
        version: '0.1.0',
        gitCommit: '1e2cbd240e3ed5f02c4e9556150583f43bacc16e',
        gitBranch: 'main',
        gitClean: true,
        buildTimestampUtc: new Date().toISOString(),
        nodeVersion: process.version,
        npmVersion: '10.9.3',
        nextVersion: '16.5.3',
        lockfileSha256: computeFileSha256(path.join(stageDir, 'package-lock.json')),
        artifactFilename: 'astu-epms-v0.1.0-test.tar.gz',
        artifactRelativePath: 'dist/release/astu-epms-v0.1.0-test.tar.gz',
        artifactSizeBytes: fs.statSync(archiveFile).size,
        artifactSha256: computeFileSha256(archiveFile),
        sbomFilename: 'sbom.cdx.json',
        sbomSha256: computeFileSha256(sbomFile),
        sbomComponentCount: sbom.components.length,
        dockerfileSha256: computeFileSha256(path.join(rootDir, 'Dockerfile')),
        dockerignoreSha256: computeFileSha256(path.join(rootDir, '.dockerignore')),
        dockerStatus: 'BLOCKED_DAEMON_NOT_RUNNING_ON_HOST',
      });
      fs.writeFileSync(path.join(releaseDir, 'release-manifest.json'), JSON.stringify(manifest, null, 2));

      const cleanResult = verifyReleaseArtifactSecurity({ releaseDir, rootDir });
      assert.equal(cleanResult.ok, true, `Clean synthetic artifact failed: ${cleanResult.findings.join('; ')}`);

      // Inject secret .env + devDep eslint into archive & verify security scanner catches both
      fs.writeFileSync(path.join(stageDir, '.env.production'), 'NEXTAUTH_SECRET=leaked');
      fs.mkdirSync(path.join(stageDir, 'node_modules', 'eslint'), { recursive: true });
      createTarGzArchive({ sourceDir: stageDir, outputFile: archiveFile });
      manifest.artifact.sha256 = computeFileSha256(archiveFile);
      manifest.artifact.sizeBytes = fs.statSync(archiveFile).size;
      fs.writeFileSync(path.join(releaseDir, 'release-manifest.json'), JSON.stringify(manifest, null, 2));

      const dirtyResult = verifyReleaseArtifactSecurity({ releaseDir, rootDir });
      assert.equal(dirtyResult.ok, false);
      assert.equal(dirtyResult.forbiddenFilesFound.includes('.env.production'), true);
      assert.equal(dirtyResult.installedDevDepsFound.includes('eslint'), true);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
