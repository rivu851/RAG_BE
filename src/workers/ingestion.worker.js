import { Worker } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queueFactory.js';
import { handleFoundationJob } from './foundation.js';

// Phase 1 SCAFFOLD (ingestion): only the `ping` job is handled; any other job fails loudly instead of being silently "completed".
export function createIngestionWorker({ connection, prefix, logger }) {
  const worker = new Worker(QUEUE_NAMES.INGESTION, (job) => handleFoundationJob(job, 'ingestion'), {
    connection,
    prefix,
    concurrency: 1,
  });
  worker.on('failed', (job, err) =>
    logger?.warn(
      { event: 'job_failed', queue: 'ingestion', jobName: job?.name, errorName: err?.name },
      'Job failed',
    ),
  );
  worker.on('error', (err) =>
    logger?.error({ event: 'worker_error', queue: 'ingestion', errorName: err?.name }, 'Worker error'),
  );
  return worker;
}
