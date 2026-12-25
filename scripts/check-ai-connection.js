// Verifies connectivity + authentication against the AI service. Read-only: calls GET /health/ready and GET /internal/tools.
// /internal/tools needs tenant headers; pass real ids via CHECK_WORKSPACE_ID / CHECK_ASSISTANT_ID / CHECK_KB_ID (24-hex) to also test auth.
import { getEnv, EnvValidationError } from '../src/config/env.js';
import { getLogger } from '../src/config/logger.js';
import { createConfiguredAiClient } from '../src/config/ai.js';
import { createTenantContext } from '../src/utils/tenantContext.js';

let config;
try {
  config = getEnv();
} catch (err) {
  console.error(err instanceof EnvValidationError ? err.message : 'Failed to load configuration');
  process.exit(1);
}
const client = createConfiguredAiClient(config, getLogger({ ...config, logLevel: 'silent' }));
if (!client) {
  console.error('AI service is not configured: set AI_SERVICE_BASE_URL and INTERNAL_SERVICE_TOKEN.');
  process.exit(1);
}
console.log(`AI base URL: ${config.ai.baseUrl}`);
const ready = await client.health('healthReady');
console.log(`GET /health/ready  -> ${ready.status}`);
let exit = ready.status === 'up' ? 0 : 1;

const { CHECK_WORKSPACE_ID: w, CHECK_ASSISTANT_ID: a, CHECK_KB_ID: k } = process.env;
if (w && a && k) {
  try {
    const tenant = createTenantContext({ workspaceId: w, assistantId: a, knowledgeBaseId: k });
    const res = await client.request('toolsList', { tenant });
    console.log(
      `GET /internal/tools -> ${res.status} (token accepted; ${Array.isArray(res.data) ? res.data.length : '?'} tools)`,
    );
  } catch (err) {
    console.log(
      `GET /internal/tools -> FAILED (${err.code ?? err.name}${err.upstreamStatus ? `, upstream ${err.upstreamStatus}` : ''})`,
    );
    exit = 1;
  }
} else {
  console.log(
    'Authenticated check SKIPPED (set CHECK_WORKSPACE_ID, CHECK_ASSISTANT_ID, CHECK_KB_ID to test the internal token).',
  );
}
console.log(
  exit === 0
    ? 'RESULT: reachable'
    : 'RESULT: problems found (UNVERIFIED against a live AI service until this passes)',
);
process.exit(exit);
