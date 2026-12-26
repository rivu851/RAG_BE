import { getEnv, describeEnv, configuredDependencies, EnvValidationError } from './src/config/env.js';
import { getLogger } from './src/config/logger.js';
import { createMongoManager } from './src/config/db.js';
import { createRedisManager } from './src/config/redis.js';
import { createS3Client } from './src/config/storage.js';
import { createConfiguredAiClient } from './src/config/ai.js';
import { createStorage } from './src/integrations/storage/storage.client.js';
import { createQueueRegistry } from './src/queues/index.js';
import { startWorkers } from './src/workers/index.js';
import { createApp } from './src/app.js';
import { createShutdown } from './src/lifecycle.js';

async function main() {
  let config;
  try {
    config = getEnv();
  } catch (err) {
    // EnvValidationError lists variable NAMES and rules only, never values
    console.error(err instanceof EnvValidationError ? err.message : 'Failed to load configuration');
    process.exit(1);
  }
  const logger = getLogger(config);
  logger.info({ event: 'config_loaded', config: describeEnv(config) }, 'Configuration loaded');

  const mongo = createMongoManager(config, logger);
  const redis = createRedisManager(config, logger);
  const aiClient = createConfiguredAiClient(config, logger);
  const storage = createStorage({
    s3: createS3Client(config),
    bucket: config.storage.bucket,
    maxUploadBytes: config.maxUploadBytes,
  });
  const queues = createQueueRegistry({ redisManager: redis, config });
  const configured = configuredDependencies(config);

  // Required infrastructure: production fails fast; development continues and readiness reports what is missing.
  try {
    if (configured.mongodb) await mongo.connect();
    if (configured.redis) await redis.connect();
  } catch (err) {
    if (config.isProduction) {
      logger.fatal(
        { event: 'startup_failed', errorName: err?.name, errorCode: err?.code },
        'Required infrastructure is unavailable',
      );
      process.exit(1);
    }
    logger.warn(
      { event: 'startup_dependency_unavailable', errorName: err?.name, errorCode: err?.code },
      'A dependency is unavailable; continuing in development (see /health/ready)',
    );
  }

  let workers = null;
  if (config.runWorkersInApi && configured.redis)
    workers = startWorkers({ config, logger, redisManager: redis });

  const app = createApp({
    config,
    logger,
    aiClient,
    storage,
    checks: {
      mongodb: () => mongo.health(),
      redis: () => redis.health(),
      ai: async () => (aiClient ? aiClient.health('healthReady') : { status: 'not_configured' }),
      storage: () => storage.health(),
    },
  });
  const server = app.listen(config.port, () =>
    logger.info({ event: 'server_listening', port: config.port }, 'HTTP server listening'),
  );
  server.on('error', (err) => {
    logger.fatal({ event: 'listen_failed', errorCode: err?.code }, 'HTTP server failed');
    process.exit(1);
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const shutdown = createShutdown({
    server,
    logger,
    closers: [
      { name: 'workers', close: async () => workers?.close() },
      { name: 'queues', close: () => queues.close() },
      { name: 'redis', close: () => redis.closeAll() },
      { name: 'mongodb', close: () => mongo.disconnect() },
    ],
  });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) =>
    logger.error({ event: 'unhandled_rejection', errorName: reason?.name }, 'Unhandled promise rejection'),
  );
  process.on('uncaughtException', (err) => {
    logger.fatal({ event: 'uncaught_exception', errorName: err?.name }, 'Uncaught exception');
    shutdown('uncaughtException');
  });
}

main();
