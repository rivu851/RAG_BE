// Worker process entry point:  npm run worker   (separate from the API process; see the docker-compose `worker` service)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from '../config/env.js';
import { getLogger } from '../config/logger.js';
import { createRedisManager } from '../config/redis.js';
import { createIngestionWorker } from './ingestion.worker.js';
import { createAgentWorker } from './agent.worker.js';
import { createCallbackWorker } from './callback.worker.js';
import { createAnalyticsWorker } from './analytics.worker.js';

export function startWorkers({ config, logger, redisManager }) {
  if (!redisManager.isConfigured()) throw new Error('REDIS_URL is not configured; workers cannot start');
  const connection = redisManager.createBullConnection('workers');
  const deps = { connection, prefix: config.redis.bullPrefix, logger };
  const workers = [
    createIngestionWorker(deps),
    createAgentWorker(deps),
    createCallbackWorker(deps),
    createAnalyticsWorker(deps),
  ];
  return {
    workers,
    async close() {
      await Promise.allSettled(workers.map((w) => w.close()));
    },
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const config = getEnv();
  const logger = getLogger(config);
  const redisManager = createRedisManager(config, logger);
  try {
    const running = startWorkers({ config, logger, redisManager });
    logger.info({ event: 'workers_started', count: running.workers.length }, 'Workers started');
    let closing = false;
    const shutdown = async (signal) => {
      if (closing) return;
      closing = true;
      logger.info({ event: 'workers_shutdown', signal }, 'Shutting down workers');
      await running.close();
      await redisManager.closeAll();
      process.exit(0);
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    logger.fatal({ event: 'workers_start_failed', errorName: err?.name }, 'Workers failed to start');
    process.exit(1);
  }
}
