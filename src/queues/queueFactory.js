import { Queue } from 'bullmq';

/**
 * BullMQ belongs to THIS backend. Queues live under the `${BULLMQ_PREFIX}` Redis prefix (BullMQ `prefix` option) and are never
 * shared with the AI service's Celery queues; the services talk only through authenticated HTTP APIs and callbacks.
 */
export const QUEUE_NAMES = Object.freeze({
  INGESTION: 'ingestion',
  AGENT: 'agent',
  CALLBACK: 'callback',
  ANALYTICS: 'analytics',
});

export const DEFAULT_JOB_OPTIONS = Object.freeze({
  attempts: 1, // Phase 2 decides retry semantics per queue; side-effecting jobs must never be retried blindly
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 24 * 3600, count: 1000 },
});

export function createQueue(name, { connection, prefix }) {
  if (!connection) return null;
  return new Queue(name, { connection, prefix, defaultJobOptions: DEFAULT_JOB_OPTIONS });
}

/** Adds the foundation `ping` job used to verify queue plumbing when Redis is available. */
export async function enqueuePing(queue, payload = {}) {
  if (!queue) throw new Error('Queue unavailable (Redis not configured)');
  return queue.add(
    'ping',
    { sentAt: new Date().toISOString(), ...payload },
    { removeOnComplete: true, removeOnFail: true },
  );
}
