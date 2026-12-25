import { createAiClient } from '../integrations/ai/ai.client.js';

/** Builds the AI client from validated config. Returns null when the AI service is not configured (reported by readiness). */
export function createConfiguredAiClient(config, logger) {
  if (!config.ai.baseUrl || !config.ai.internalToken) return null;
  return createAiClient({
    baseUrl: config.ai.baseUrl,
    internalToken: config.ai.internalToken,
    timeoutMs: config.ai.timeoutMs,
    logger,
  });
}
