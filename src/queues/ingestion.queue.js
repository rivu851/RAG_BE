import { createQueue, QUEUE_NAMES } from './queueFactory.js';

// Phase 1 SCAFFOLD (ingestion): queue exists and accepts the foundation `ping` job only. Business jobs are added in later phases.
export const ingestionQueueName = QUEUE_NAMES.INGESTION;
export const createIngestionQueue = (deps) => createQueue(ingestionQueueName, deps);
