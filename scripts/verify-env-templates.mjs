/**
 * Validates `.env.staging.example` and `.env.production.example` without activating or
 * authorizing any deployment. Fails non-zero on missing keys, duplicates, literal secrets,
 * pre-authorized flags, or mismatch against `validateDeploymentEnvironment()`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTemplateFiles } from '../lib/config/envTemplates.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const report = validateTemplateFiles({
  stagingPath: path.join(rootDir, '.env.staging.example'),
  productionPath: path.join(rootDir, '.env.production.example'),
});

console.log(
  JSON.stringify(
    {
      ok: report.ok,
      staging: {
        ok: report.staging.ok,
        keyCount: report.staging.keyCount,
        rawPreflightBlocked: report.staging.rawPreflightBlocked,
        contractPreflightPassed: report.staging.contractPreflightPassed,
        errors: report.staging.errors,
      },
      production: {
        ok: report.production.ok,
        keyCount: report.production.keyCount,
        rawPreflightBlocked: report.production.rawPreflightBlocked,
        contractPreflightPassed: report.production.contractPreflightPassed,
        errors: report.production.errors,
      },
      crossErrors: report.crossErrors,
    },
    null,
    2
  )
);

if (!report.ok) {
  process.exitCode = 1;
}
