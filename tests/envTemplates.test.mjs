import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const {
  parseEnvTemplateContent,
  validateEnvTemplateContent,
  validateTemplateFiles,
} = await import('@/lib/config/envTemplates');
const { validateDeploymentEnvironment } = await import('@/lib/config/deploymentEnv');

describe('Phase C/F/H: Environment Template Validation & Security Contract', () => {
  const rootDir = process.cwd();
  const stagingPath = path.join(rootDir, '.env.staging.example');
  const productionPath = path.join(rootDir, '.env.production.example');

  it('1. Validates .env.staging.example and .env.production.example cleanly without treating templates as deployment approval', async () => {
    const report = validateTemplateFiles({ stagingPath, productionPath });
    assert.equal(report.ok, true);
    assert.equal(report.crossErrors.length, 0);

    assert.equal(report.staging.ok, true);
    assert.equal(report.staging.rawPreflightBlocked, true);
    assert.equal(report.staging.contractPreflightPassed, true);

    assert.equal(report.production.ok, true);
    assert.equal(report.production.rawPreflightBlocked, true);
    assert.equal(report.production.contractPreflightPassed, true);

    // Raw template values MUST fail actual validateDeploymentEnvironment() directly
    const rawStaging = parseEnvTemplateContent(fs.readFileSync(stagingPath, 'utf8')).env;
    const rawProd = parseEnvTemplateContent(fs.readFileSync(productionPath, 'utf8')).env;
    assert.equal(validateDeploymentEnvironment(rawStaging, { target: 'staging' }).ok, false);
    assert.equal(validateDeploymentEnvironment(rawProd, { target: 'production' }).ok, false);

    // CLI script exits 0 and outputs sanitized summary
    const cliPath = path.join(rootDir, 'scripts', 'verify-env-templates.mjs');
    const cliRes = await execFileAsync(process.execPath, [cliPath], {
      env: { PATH: process.env.PATH },
    });
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.staging.rawPreflightBlocked, true);
    assert.equal(parsed.production.rawPreflightBlocked, true);
  });

  it('2. Detects missing variables, duplicates, literal secrets, pre-authorized flags, unsafe overrides, and cross-target contamination', () => {
    const validProd = fs.readFileSync(productionPath, 'utf8');

    // Duplicate key detection
    const dupRes = validateEnvTemplateContent({
      content: `${validProd}\nENABLE_HSTS=true\n`,
      target: 'production',
    });
    assert.equal(dupRes.ok, false);
    assert.ok(dupRes.errors.some((e) => e.code === 'ENV_TEMPLATE_DUPLICATE_KEY' && e.field === 'ENABLE_HSTS'));

    // Literal reusable secret instead of unmistakable placeholder
    const literalSecret = validProd.replace(
      /<SECOPS_REQUIRED_64_HEX_PROD_NEXTAUTH_SECRET>/,
      'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0'
    );
    const literalRes = validateEnvTemplateContent({ content: literalSecret, target: 'production' });
    assert.equal(literalRes.ok, false);
    assert.ok(
      literalRes.errors.some(
        (e) => e.code === 'ENV_TEMPLATE_NON_PLACEHOLDER_SECRET' && e.field === 'NEXTAUTH_SECRET'
      )
    );

    // Pre-authorized production flag prohibited
    const preAuth = validProd.replace(
      'PRODUCTION_DEPLOYMENT_AUTHORIZED=false',
      'PRODUCTION_DEPLOYMENT_AUTHORIZED=true'
    );
    const preAuthRes = validateEnvTemplateContent({ content: preAuth, target: 'production' });
    assert.equal(preAuthRes.ok, false);
    assert.ok(preAuthRes.errors.some((e) => e.code === 'ENV_TEMPLATE_PREAUTHORIZED_PROHIBITED'));

    // Missing required variable & unsafe override
    const broken = validProd
      .replace(/^HEALTH_CHECK_TOKEN=.*$/m, '')
      .replace('PRODUCTION_MIGRATION_SCOPE=additive_indexes_only', 'PRODUCTION_MIGRATION_SCOPE=drop_all')
      .concat('\nEVIDENCE_AV_ALLOW_BYPASS=true\n');
    const brokenRes = validateEnvTemplateContent({ content: broken, target: 'production' });
    assert.equal(brokenRes.ok, false);
    const codes = new Set(brokenRes.errors.map((e) => e.code));
    assert.ok(codes.has('ENV_TEMPLATE_MISSING_KEY'));
    assert.ok(codes.has('ENV_TEMPLATE_UNSAFE_OVERRIDE_ENABLED'));
    assert.ok(codes.has('ENV_TEMPLATE_INVALID_MIGRATION_SCOPE'));

    // Staging template containing Atlas URI or production keys fails cleanly
    const validStaging = fs.readFileSync(stagingPath, 'utf8');
    const badStaging = validStaging
      .replace(/STAGING_MONGODB_URI=.*/, 'STAGING_MONGODB_URI=mongodb+srv://u:p@cluster0.mongodb.net/epms')
      .concat('\nPRODUCTION_DEPLOYMENT_AUTHORIZED=false\nPRODUCTION_AUTHORIZATION_REF=<REUSED>\n');
    const badStgRes = validateEnvTemplateContent({ content: badStaging, target: 'staging' });
    assert.equal(badStgRes.ok, false);
    assert.ok(badStgRes.errors.some((e) => e.code === 'ENV_TEMPLATE_STAGING_ATLAS_URI'));
    assert.ok(badStgRes.errors.some((e) => e.code === 'ENV_TEMPLATE_CROSS_CONTAMINATION'));
  });
});
