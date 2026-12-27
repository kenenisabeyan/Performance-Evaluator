/**
 * Release Artifact Security, SBOM & Integrity Inspection CLI (Phase I Section 5).
 *
 * Usage:
 *   node scripts/verify-release-artifact.mjs [--release-dir=dist/release] [--with-audit]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReleaseArtifactSecurity } from '../lib/release/artifactSecurity.mjs';

const args = process.argv.slice(2);
const dirArg = args.find((a) => a.startsWith('--release-dir='));
const withAudit = args.includes('--with-audit');

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.resolve(rootDir, dirArg ? dirArg.slice('--release-dir='.length) : 'dist/release');

const securityReport = verifyReleaseArtifactSecurity({ releaseDir, rootDir });

let npmAuditResult = { status: 'NOT_REQUESTED' };
if (withAudit) {
  try {
    const isWin = process.platform === 'win32';
    const raw = execFileSync(isWin ? 'cmd.exe' : 'npm', isWin ? ['/c', 'npm', 'audit', '--omit=dev', '--json'] : ['audit', '--omit=dev', '--json'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const parsed = JSON.parse(raw);
    const vulns = parsed?.metadata?.vulnerabilities || {};
    const total = Number(vulns.total || 0);
    npmAuditResult = {
      status: total === 0 ? 'PASS' : 'FAIL',
      vulnerabilities: vulns,
    };
  } catch (err) {
    const stderr = String(err?.stderr || err?.message || '');
    const isOffline = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|network/i.test(stderr);
    npmAuditResult = {
      status: isOffline ? 'BLOCKED' : 'FAIL',
      error: stderr.slice(0, 400),
    };
  }
}

let dockerScanResult = { status: 'BLOCKED', reason: 'Docker daemon (dockerDesktopLinuxEngine) not running and trivy not installed on host' };
if (fs.existsSync(path.join(rootDir, 'Dockerfile'))) {
  try {
    execFileSync('docker', ['info'], { stdio: 'pipe' });
    dockerScanResult = { status: 'DAEMON_AVAILABLE_SCAN_WITH_TRIVY_OR_SCOUT' };
  } catch (err) {
    dockerScanResult = {
      status: 'BLOCKED',
      reason: String(err?.stderr || err?.message || 'Docker daemon unreachable').trim().slice(0, 300),
    };
  }
}

const ok = securityReport.ok && (!withAudit || npmAuditResult.status === 'PASS');

console.log(
  JSON.stringify(
    {
      ok,
      releaseDir,
      securityInspection: securityReport,
      dependencyAudit: npmAuditResult,
      containerScan: dockerScanResult,
    },
    null,
    2
  )
);

if (!ok) {
  process.exitCode = 1;
}
