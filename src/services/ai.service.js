import { ApiError } from '../utils/ApiError.js';

/**
 * Phase 1: thin facade over the AI client (health + guard). RAG / Agent business calls are added in Phase 2 on top of
 * integrations/ai/ai.client.js using trusted tenant contexts.
 */
export function createAiService({ aiClient }) {
  const need = () => {
    if (!aiClient) throw ApiError.unavailable('The AI service is not configured');
    return aiClient;
  };
  return {
    isConfigured: () => Boolean(aiClient),
    client: need,
    async health(opts) {
      if (!aiClient) return { status: 'not_configured' };
      return aiClient.health('healthReady', opts);
    },
  };
}
