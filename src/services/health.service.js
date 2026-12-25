import { DEPENDENCIES } from '../config/env.js';

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((resolve) => setTimeout(() => resolve({ status: 'down' }), ms).unref())]);

/**
 * checks: { mongodb, redis, ai, storage } each `async () => ({status: 'up'|'down'|'not_configured'})`.
 * Readiness is false if any REQUIRED dependency is not 'up' (unconfigured required dependencies are NOT healthy).
 * Optional dependencies are reported but never fail readiness; 'not_configured' is never reported as 'up'.
 */
export function createHealthService({ checks, required, timeoutMs = 3000 }) {
  return {
    async readiness() {
      const entries = await Promise.all(
        DEPENDENCIES.map(async (name) => {
          const check = checks[name];
          let status = 'not_configured';
          if (check) {
            try {
              status = (await withTimeout(check(), timeoutMs)).status;
            } catch {
              status = 'down';
            }
          }
          return [name, { status, required: required.includes(name) }];
        }),
      );
      const dependencies = Object.fromEntries(entries);
      const ready = Object.values(dependencies).every((d) => !d.required || d.status === 'up');
      return { ready, dependencies };
    },
  };
}
