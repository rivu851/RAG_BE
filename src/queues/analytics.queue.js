import { createQueue, QUEUE_NAMES } from './queueFactory.js';

// Phase 1 SCAFFOLD (analytics): queue exists and accepts the foundation `ping` job only. Business jobs are added in later phases.
export const analyticsQueueName = QUEUE_NAMES.ANALYTICS;
export const createAnalyticsQueue = (deps) => createQueue(analyticsQueueName, deps);
