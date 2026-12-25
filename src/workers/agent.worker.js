import { Worker } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queueFactory.js';
import { handleFoundationJob } from './foundation.js';

// Phase 1 SCAFFOLD (agent): only the `ping` job is handled; any other job fails loudly instead of being silently "completed".
export function createAgentWorker({ connection, prefix, logger }) {
  const worker = new Worker(QUEUE_NAMES.AGENT, (job) => handleFoundationJob(job, 'agent'), {
    connection,
    prefix,
    concurrency: 1,
  });
  worker.on('failed', (job, err) =>
    logger?.warn(
      { event: 'job_failed', queue: 'agent', jobName: job?.name, errorName: err?.name },
      'Job failed',
    ),
  );
  worker.on('error', (err) =>
    logger?.error({ event: 'worker_error', queue: 'agent', errorName: err?.name }, 'Worker error'),
  );
  return worker;
}
