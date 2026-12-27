import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve(process.cwd(), 'scripts', 'verify-release-readiness.mjs');

describe('Phase C / H: Local Release-Candidate Integrity & Readiness Gate', () => {
  it('1. Verifies tracked secret exclusion, upload placeholder hygiene, font assets, and 15/75 schema parity cleanly', async () => {
    const res = await execFileAsync(process.execPath, [CLI_PATH, '--allow-dirty'], {
      env: { PATH: process.env.PATH },
    });
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.match(parsed.releaseCommit, /^[0-9a-f]{40}$/);
    assert.equal(parsed.checks.noTrackedSecretEnvFiles, true);
    assert.equal(parsed.checks.noTrackedProfileUploadArtifacts, true);
    assert.equal(parsed.checks.gitignoreHardened, true);
    assert.equal(parsed.checks.pdfFontsPresent, true);
    assert.equal(parsed.checks.schemaInventoryComplete, true);
    assert.equal(parsed.details.totalModels, 15);
    assert.equal(parsed.details.totalDeclaredIndexes, 75);
  });
});
