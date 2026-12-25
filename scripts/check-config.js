// Validates the environment (.env in development) and prints a REDACTED summary. Exit 1 on invalid configuration.
import { getEnv, describeEnv, configuredDependencies, EnvValidationError } from '../src/config/env.js';

try {
  const config = getEnv();
  console.log('Configuration is valid.\n');
  console.log(JSON.stringify(describeEnv(config), null, 2));
  const dep = configuredDependencies(config);
  const missing = Object.entries(dep)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  if (missing.length)
    console.log(
      `\nNot configured: ${missing.join(', ')} (readiness will report these${config.isProduction ? '; REQUIRED in production' : ''}).`,
    );
} catch (err) {
  console.error(err instanceof EnvValidationError ? err.message : 'Failed to load configuration');
  process.exit(1);
}
