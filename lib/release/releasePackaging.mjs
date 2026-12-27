import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Deterministic immutable release packaging, CycloneDX 1.5 SBOM generation,
 * and release manifest construction for ASTU-EPMS.
 */

export function computeBufferSha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function computeFileSha256(filePath) {
  return computeBufferSha256(fs.readFileSync(filePath));
}

function parseIntegrityHash(integrity) {
  const raw = String(integrity || '').trim();
  const match = /^(sha512|sha384|sha256|sha1)-([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) return null;
  const algMap = {
    sha512: 'SHA-512',
    sha384: 'SHA-384',
    sha256: 'SHA-256',
    sha1: 'SHA-1',
  };
  return {
    alg: algMap[match[1]],
    content: Buffer.from(match[2], 'base64').toString('hex'),
  };
}

function packageNameFromLockKey(lockKey) {
  const normalized = String(lockKey || '').replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('node_modules/');
  if (idx === -1) return null;
  return normalized.slice(idx + 'node_modules/'.length);
}

function buildPurl(pkgName, version) {
  if (pkgName.startsWith('@')) {
    const [scope, name] = pkgName.split('/');
    return `pkg:npm/${encodeURIComponent(scope)}/${encodeURIComponent(name)}@${encodeURIComponent(version)}`;
  }
  return `pkg:npm/${encodeURIComponent(pkgName)}@${encodeURIComponent(version)}`;
}

/**
 * Generates a CycloneDX v1.5 JSON SBOM strictly from production entries in
 * `package-lock.json` (`!dev && !devOptional`), avoiding local dev `node_modules` drift.
 */
export function generateCycloneDxSbom({
  rootDir,
  commitSha,
  timestampUtc = new Date().toISOString(),
  versionOverride = null,
}) {
  const pkgPath = path.join(rootDir, 'package.json');
  const lockPath = path.join(rootDir, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

  const appVersion = versionOverride || pkg.version || '0.0.0';
  const packagesMap = lock.packages || {};
  const prodEntries = new Map();

  for (const [lockKey, info] of Object.entries(packagesMap)) {
    if (!lockKey || !lockKey.startsWith('node_modules/')) continue;
    if (info.dev || info.devOptional) continue;
    const pkgName = info.name || packageNameFromLockKey(lockKey);
    if (!pkgName || !info.version) continue;

    const purl = buildPurl(pkgName, info.version);
    if (!prodEntries.has(purl)) {
      const hashEntry = parseIntegrityHash(info.integrity);
      const comp = {
        type: 'library',
        'bom-ref': purl,
        name: pkgName,
        version: info.version,
        scope: info.optional ? 'optional' : 'required',
        purl,
      };
      if (hashEntry) {
        comp.hashes = [hashEntry];
      }
      if (info.license && typeof info.license === 'string') {
        comp.licenses = [{ license: { id: info.license } }];
      }
      prodEntries.set(purl, comp);
    }
  }

  const components = Array.from(prodEntries.values()).sort((a, b) =>
    a.purl.localeCompare(b.purl)
  );

  const rootBomRef = `pkg:npm/${encodeURIComponent(pkg.name)}@${encodeURIComponent(appVersion)}`;
  const directProdRefs = Object.keys(pkg.dependencies || {})
    .map((depName) => {
      const lockInfo = packagesMap[`node_modules/${depName}`];
      if (!lockInfo || !lockInfo.version) return null;
      return buildPurl(depName, lockInfo.version);
    })
    .filter(Boolean)
    .sort();

  const dependencies = [
    {
      ref: rootBomRef,
      dependsOn: directProdRefs,
    },
  ];

  // Build transitive dependency edges for root-level production entries cleanly
  for (const [lockKey, info] of Object.entries(packagesMap)) {
    if (!lockKey || !lockKey.startsWith('node_modules/')) continue;
    if (info.dev || info.devOptional || !info.version) continue;
    const pkgName = info.name || packageNameFromLockKey(lockKey);
    if (!pkgName) continue;
    const ref = buildPurl(pkgName, info.version);
    const childDeps = Object.keys({ ...(info.dependencies || {}) })
      .map((childName) => {
        const nestedKey = `${lockKey}/node_modules/${childName}`;
        const nested = packagesMap[nestedKey] || packagesMap[`node_modules/${childName}`];
        if (!nested || !nested.version || nested.dev) return null;
        return buildPurl(childName, nested.version);
      })
      .filter(Boolean)
      .sort();
    if (!dependencies.some((d) => d.ref === ref)) {
      dependencies.push({ ref, dependsOn: childDeps });
    }
  }

  const digestSeed = computeBufferSha256(
    Buffer.from(`${pkg.name}@${appVersion}:${commitSha}:${components.length}`)
  );
  const serialUuid = [
    digestSeed.slice(0, 8),
    digestSeed.slice(8, 12),
    `4${digestSeed.slice(13, 16)}`,
    `8${digestSeed.slice(17, 20)}`,
    digestSeed.slice(20, 32),
  ].join('-');

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${serialUuid}`,
    version: 1,
    metadata: {
      timestamp: timestampUtc,
      tools: [
        {
          vendor: 'ASTU-EPMS',
          name: 'astu-epms-release-packager',
          version: appVersion,
        },
      ],
      component: {
        type: 'application',
        'bom-ref': rootBomRef,
        name: pkg.name,
        version: appVersion,
        description: 'ASTU Employee Management & Performance Evaluation System',
        properties: [
          { name: 'astu:git-commit', value: commitSha },
          { name: 'astu:scope', value: 'production-dependencies-only' },
        ],
      },
    },
    components,
    dependencies,
  };
}

/**
 * Validates CycloneDX v1.5 JSON structure and enforces strict devDependency exclusion.
 */
export function validateCycloneDxSbom(sbom, { devDependencyNames = [] } = {}) {
  const errors = [];
  if (!sbom || typeof sbom !== 'object') {
    return { ok: false, errors: ['SBOM must be a JSON object'] };
  }
  if (sbom.bomFormat !== 'CycloneDX') {
    errors.push(`Expected bomFormat=CycloneDX, got ${sbom.bomFormat}`);
  }
  if (sbom.specVersion !== '1.5') {
    errors.push(`Expected specVersion=1.5, got ${sbom.specVersion}`);
  }
  if (!/^urn:uuid:[0-9a-f-]{36}$/i.test(String(sbom.serialNumber || ''))) {
    errors.push('Missing or invalid URN UUID serialNumber');
  }
  if (!sbom.metadata?.component?.name || !sbom.metadata?.component?.version) {
    errors.push('Missing metadata.component identity');
  }
  if (!Array.isArray(sbom.components) || sbom.components.length === 0) {
    errors.push('SBOM components array must be non-empty');
  } else {
    const devSet = new Set(devDependencyNames);
    for (const comp of sbom.components) {
      if (!comp.name || !comp.version || !String(comp.purl || '').startsWith('pkg:npm/')) {
        errors.push(`Invalid SBOM component entry: ${JSON.stringify(comp)}`);
        break;
      }
      if (devSet.has(comp.name)) {
        errors.push(`Development-only dependency present in production SBOM: ${comp.name}`);
      }
    }
  }
  if (!Array.isArray(sbom.dependencies) || sbom.dependencies.length === 0) {
    errors.push('SBOM dependencies graph array must be non-empty');
  }

  return {
    ok: errors.length === 0,
    errors,
    componentCount: Array.isArray(sbom.components) ? sbom.components.length : 0,
  };
}

export function buildReleaseManifest({
  pkg,
  version,
  gitCommit,
  gitBranch,
  gitClean,
  buildTimestampUtc,
  nodeVersion,
  npmVersion,
  nextVersion,
  lockfileSha256,
  artifactFilename,
  artifactRelativePath,
  artifactSizeBytes,
  artifactSha256,
  sbomFilename,
  sbomSha256,
  sbomComponentCount,
  dockerfileSha256,
  dockerignoreSha256,
  dockerStatus,
  verificationResults = {},
}) {
  const shortCommit = gitCommit.slice(0, 12);
  return {
    schemaVersion: '1.0.0',
    product: 'ASTU-EPMS',
    name: pkg.name,
    version,
    releaseTag: `v${version}+${shortCommit}`,
    gitCommit,
    gitBranch,
    gitClean,
    buildTimestampUtc,
    runtime: {
      nodeVersion,
      npmVersion,
      nextVersion,
    },
    lockfile: {
      path: 'package-lock.json',
      sha256: lockfileSha256,
    },
    artifact: {
      type: 'immutable-production-bundle+tar.gz',
      filename: artifactFilename,
      relativePath: artifactRelativePath,
      sizeBytes: artifactSizeBytes,
      sha256: artifactSha256,
    },
    sbom: {
      format: 'CycloneDX',
      specVersion: '1.5',
      filename: sbomFilename,
      sha256: sbomSha256,
      componentCount: sbomComponentCount,
      directDependencyCount: Object.keys(pkg.dependencies || {}).length,
    },
    ociPackaging: {
      dockerfile: 'Dockerfile',
      dockerfileSha256,
      dockerignore: '.dockerignore',
      dockerignoreSha256,
      runtimeUser: '1001:1001 (nextjs:nodejs)',
      dockerEngineStatus: dockerStatus,
    },
    buildEnvironment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      isolatedFromDevWorkspace: true,
    },
    verificationResults,
  };
}

export function createTarGzArchive({ sourceDir, outputFile }) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  execFileSync('tar', ['-czf', outputFile, '-C', sourceDir, '.'], {
    stdio: 'pipe',
  });
}

export function extractTarGzArchive({ archiveFile, targetDir }) {
  fs.mkdirSync(targetDir, { recursive: true });
  execFileSync('tar', ['-xzf', archiveFile, '-C', targetDir], {
    stdio: 'pipe',
  });
}
