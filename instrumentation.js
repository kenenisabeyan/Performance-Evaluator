/**
 * Next.js Server Boot Guard (Workstream 07B).
 * Executes automatically on Node.js runtime startup (`next start`) so even direct
 * `next start` invocations cannot bypass staging/production environment validation.
 * Skipped during `next build` and `next dev` so local builds and development remain functional.
 */
export async function enforceStartupGate(env = process.env, { exitOnFailure = true } = {}) {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build') {
      const { validateDeploymentEnvironment } = await import('./lib/config/deploymentEnv.js');
      const report = validateDeploymentEnvironment(env, { target: 'auto' });
      if (!report.ok) {
        const summaryCodes = report.errors.map((e) => `${e.code} (${e.field})`).join(', ');
        const message = `[ASTU-EPMS Startup Gate] Blocked ${report.target} startup due to failed preflight: ${summaryCodes}`;
        console.error(message);
        if (exitOnFailure) {
          process.exit(1);
        }
        throw new Error(message);
      }
      return { ok: true, report };
    }
  }
  return { ok: true, skipped: true };
}

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.NEXT_PHASE !== 'phase-production-build'
    ) {
      await enforceStartupGate(process.env, { exitOnFailure: true });
    }
  }
}
