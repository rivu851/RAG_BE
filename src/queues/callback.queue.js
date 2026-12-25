import { createQueue, QUEUE_NAMES } from './queueFactory.js';

// Phase 1 SCAFFOLD (callback): queue exists and accepts the foundation `ping` job only. Business jobs are added in later phases.
export const callbackQueueName = QUEUE_NAMES.CALLBACK;
export const createCallbackQueue = (deps) => createQueue(callbackQueueName, deps);
