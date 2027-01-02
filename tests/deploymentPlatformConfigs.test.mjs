import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

describe('Deployment Platform Prerequisites (Render & Vercel)', () => {
  it('1. render.yaml configures hardened Docker runtime without embedded secrets or unsafe bypasses', () => {
    const renderPath = path.join(ROOT, 'render.yaml');
    assert.equal(fs.existsSync(renderPath), true, 'render.yaml must exist');
    const raw = fs.readFileSync(renderPath, 'utf8');

    assert.match(raw, /runtime:\s*docker/);
    assert.match(raw, /dockerfilePath:\s*\.\/Dockerfile/);
    assert.match(raw, /healthCheckPath:\s*\/api\/health\?probe=live/);
    assert.match(raw, /key:\s*NODE_ENV\s+value:\s*production/);
    assert.match(raw, /key:\s*MONGOOSE_AUTO_INDEX\s+value:\s*"false"/);
    assert.match(raw, /key:\s*ENABLE_STUDENT_EVALUATION\s+value:\s*"false"/);
    assert.match(raw, /key:\s*REDIS_STRICT_MODE\s+value:\s*"true"/);
    assert.match(raw, /key:\s*EVIDENCE_STORAGE_PROVIDER\s+value:\s*object_storage/);
    assert.match(raw, /key:\s*PROFILE_STORAGE_PROVIDER\s+value:\s*object_storage/);

    // Must never hardcode authorization flags or secret values
    assert.doesNotMatch(raw, /key:\s*(STAGING|PRODUCTION)_DEPLOYMENT_AUTHORIZED\s+value:\s*"?true"?/i);
    assert.doesNotMatch(raw, /ALLOW_LOCAL_EVIDENCE_STORAGE_IN_PROD|ALLOW_LOCAL_PROFILE_STORAGE_IN_PROD|EVIDENCE_AV_ALLOW_BYPASS/);
    assert.doesNotMatch(raw, /mongodb(?:\+srv)?:\/\//i);
    assert.doesNotMatch(raw, /syncIndexes/i);
  });

  it('2. vercel.json configures Next.js build and valid existing API route function timeouts', () => {
    const vercelPath = path.join(ROOT, 'vercel.json');
    assert.equal(fs.existsSync(vercelPath), true, 'vercel.json must exist');
    const parsed = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

    assert.equal(parsed.framework, 'nextjs');
    assert.equal(parsed.buildCommand, 'npm run build');
    assert.equal(typeof parsed.functions, 'object');
    assert.equal(parsed.functions['app/api/reports/**/*.js']?.maxDuration, 60);
    assert.equal(parsed.functions['app/api/evaluation-evidence/**/*.js']?.maxDuration, 60);

    // Ensure matching route handlers exist in app/api/
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'reports', 'generate-pdf', 'route.js')), true);
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'evaluation-evidence', 'route.js')), true);
  });
});
