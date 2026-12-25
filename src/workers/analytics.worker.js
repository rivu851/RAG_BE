import { Worker } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queueFactory.js';
import { handleFoundationJob } from './foundation.js';

// Phase 1 SCAFFOLD (analytics): only the `ping` job is handled; any other job fails loudly instead of being silently "completed".
export function createAnalyticsWorker({ connection, prefix, logger }) {
  const worker = new Worker(QUEUE_NAMES.ANALYTICS, (job) => handleFoundationJob(job, 'analytics'), {
    connection,
    prefix,
    concurrency: 1,
  });
  worker.on('failed', (job, err) =>
    logger?.warn(
      { event: 'job_failed', queue: 'analytics', jobName: job?.name, errorName: err?.name },
      'Job failed',
    ),
  );
  worker.on('error', (err) =>
    logger?.error({ event: 'worker_error', queue: 'analytics', errorName: err?.name }, 'Worker error'),
  );
  return worker;
}
