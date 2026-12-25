import { QUEUE_NAMES } from './queueFactory.js';
import { createIngestionQueue } from './ingestion.queue.js';
import { createAgentQueue } from './agent.queue.js';
import { createCallbackQueue } from './callback.queue.js';
import { createAnalyticsQueue } from './analytics.queue.js';

/** Lazily builds all queues on one dedicated BullMQ Redis connection. Queues are null when Redis is not configured. */
export function createQueueRegistry({ redisManager, config }) {
  const deps = { connection: null, prefix: config.redis.bullPrefix };
  let queues = null;
  const ensure = () => {
    if (queues) return queues;
    deps.connection = redisManager.createBullConnection('queues');
    queues = {
      [QUEUE_NAMES.INGESTION]: createIngestionQueue(deps),
      [QUEUE_NAMES.AGENT]: createAgentQueue(deps),
      [QUEUE_NAMES.CALLBACK]: createCallbackQueue(deps),
      [QUEUE_NAMES.ANALYTICS]: createAnalyticsQueue(deps),
    };
    return queues;
  };
  return {
    get: (name) => ensure()[name],
    all: () => Object.values(ensure()).filter(Boolean),
    async close() {
      if (queues)
        await Promise.allSettled(
          Object.values(queues)
            .filter(Boolean)
            .map((q) => q.close()),
        );
      queues = null;
    },
  };
}
export { QUEUE_NAMES };
