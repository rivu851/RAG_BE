// Keep the real process environment out of tests: nothing is loaded from .env, no real secrets are present.
for (const k of Object.keys(process.env)) {
  if (
    /^(MONGODB|REDIS|JWT|AI_SERVICE|INTERNAL_SERVICE|S3_|CORS|FRONTEND|RATE_LIMIT|TRUST_PROXY|LOG_LEVEL|NODE_ENV|PORT|BULLMQ|SWAGGER|READINESS|BODY_LIMIT|MAX_UPLOAD|RUN_WORKERS|APP_NAME)/.test(
      k,
    )
  )
    delete process.env[k];
}
process.env.NODE_ENV = 'test';
process.env.DOTENV_CONFIG_QUIET = 'true';
