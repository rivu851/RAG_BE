import { createQueue, QUEUE_NAMES } from './queueFactory.js';

// Phase 1 SCAFFOLD (agent): queue exists and accepts the foundation `ping` job only. Business jobs are added in later phases.
export const agentQueueName = QUEUE_NAMES.AGENT;
export const createAgentQueue = (deps) => createQueue(agentQueueName, deps);
