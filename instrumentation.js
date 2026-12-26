/**
 * Next.js Server Boot Guard (Workstream 07B).
 * Executes automatically on Node.js runtime startup (`next start`) so even direct
 * `next start` invocations cannot bypass staging/production environment validation.
 * Skipped during `next build` and `next dev` so local builds and development remain functional.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.NEXT_PHASE !== 'phase-production-build'
    ) {
      const { validateDeploymentEnvironment } = await import('./lib/config/deploymentEnv.js');
      const report = validateDeploymentEnvironment(process.env, { target: 'auto' });
      if (!report.ok) {
        const summaryCodes = report.errors.map((e) => `${e.code} (${e.field})`).join(', ');
        throw new Error(
          `[ASTU-EPMS Startup Gate] Blocked ${report.target} startup due to failed preflight: ${summaryCodes}`
        );
      }
    }
  }
}
