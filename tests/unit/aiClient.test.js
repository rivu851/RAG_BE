import { jest } from '@jest/globals';
import { createAiClient } from '../../src/integrations/ai/ai.client.js';
import {
  AiError,
  AiTimeoutError,
  AiUnavailableError,
  AiContractError,
  AiCancelledError,
} from '../../src/integrations/ai/ai.errors.js';
import { ENDPOINTS, CALLBACKS } from '../../src/integrations/ai/ai.contracts.js';
import { createTenantContext } from '../../src/utils/tenantContext.js';
import { INTERNAL_TOKEN, WS, ASSISTANT, KB, WS2 } from '../fixtures/helpers.js';

const tenant = createTenantContext({ workspaceId: WS, assistantId: ASSISTANT, knowledgeBaseId: KB });
const mk = (impl, extra = {}) => {
  const http = { request: jest.fn(impl) };
  return {
    http,
    client: createAiClient({
      baseUrl: 'http://ai.test',
      internalToken: INTERNAL_TOKEN,
      http,
      retryBaseDelayMs: 0,
      retrySleep: async () => {},
      ...extra,
    }),
  };
};
const ok =
  (data, status = 200) =>
  async () => ({ status, data });
const RUN = { runId: 'a'.repeat(24), status: 'COMPLETED' };

describe('AI client headers and tenant handling', () => {
  test('attaches the internal token, the three trusted tenant headers and the request id', async () => {
    const { http, client } = mk(ok(RUN));
    await client.request('agentsRun', {
      tenant,
      requestId: 'req-12345678',
      body: { conversationId: 'c1', messages: [] },
    });
    const cfg = http.request.mock.calls[0][0];
    expect(cfg.url).toBe('/internal/agents/run');
    expect(cfg.method).toBe('POST');
    expect(cfg.headers).toMatchObject({
      'X-Internal-Service-Token': INTERNAL_TOKEN,
      'X-Workspace-Id': WS,
      'X-Assistant-Id': ASSISTANT,
      'X-Knowledge-Base-Id': KB,
      'X-Request-Id': 'req-12345678',
    });
  });

  test('refuses to call tenant endpoints without a trusted TenantContext', async () => {
    const { http, client } = mk(ok(RUN));
    await expect(client.request('agentsRun', { body: {} })).rejects.toMatchObject({
      code: 'TENANT_VIOLATION',
    });
    await expect(
      client.request('agentsRun', {
        tenant: { workspaceId: WS, assistantId: ASSISTANT, knowledgeBaseId: KB },
        body: {},
      }),
    ).rejects.toMatchObject({ code: 'TENANT_VIOLATION' });
    await expect(
      client.request('agentsRun', { tenant: createTenantContext({ workspaceId: WS }), body: {} }),
    ).rejects.toMatchObject({ code: 'TENANT_VIOLATION' });
    expect(http.request).not.toHaveBeenCalled();
  });

  test('a body naming a different tenant is rejected before any network call', async () => {
    const { http, client } = mk(ok(RUN));
    await expect(client.request('agentsRun', { tenant, body: { workspaceId: WS2 } })).rejects.toMatchObject({
      code: 'TENANT_VIOLATION',
    });
    await client.request('agentsRun', { tenant, body: { workspaceId: WS } }); // echoing the trusted id is fine
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  test('health endpoints are public: no token and no tenant headers', async () => {
    const { http, client } = mk(ok({ status: 'ok' }));
    await client.request('healthReady');
    const h = http.request.mock.calls[0][0].headers;
    expect(h['X-Internal-Service-Token']).toBeUndefined();
    expect(h['X-Workspace-Id']).toBeUndefined();
  });

  test('path parameters are validated and encoded', async () => {
    const { http, client } = mk(ok(RUN));
    await expect(
      client.request('agentsRunGet', { tenant, params: { runId: '../../etc/passwd' } }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
    await client.request('agentsRunGet', { tenant, params: { runId: 'a'.repeat(24) } });
    expect(http.request.mock.calls[0][0].url).toBe(`/internal/agents/runs/${'a'.repeat(24)}`);
  });
});

describe('error normalization', () => {
  const upstream = (status, body) => ok(body, status);
  test.each([
    [401, { error: { code: 'unauthenticated' } }, 502, 'AI_AUTH_FAILED'],
    [403, { error: { code: 'entitlement_required' } }, 403, 'AI_ENTITLEMENT_REQUIRED'],
    [404, { error: { code: 'not_found' } }, 404, 'NOT_FOUND'],
    [409, { error: { code: 'conflict' } }, 409, 'CONFLICT'],
    [422, { detail: 'x' }, 422, 'VALIDATION_FAILED'],
    [429, { error: { code: 'limit_exceeded' } }, 429, 'AI_LIMIT_EXCEEDED'],
    [500, { error: { code: 'internal_error' } }, 502, 'UPSTREAM_ERROR'],
    [503, { error: { code: 'service_unavailable' } }, 503, 'DEPENDENCY_UNAVAILABLE'],
  ])('AI %i -> %i %s', async (status, body, expectedStatus, code) => {
    const { client } = mk(upstream(status, body));
    const err = await client.request('agentsRun', { tenant, body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.statusCode).toBe(expectedStatus);
    expect(err.code).toBe(code);
  });

  test('upstream bodies and messages are never carried into the error', async () => {
    const { client } = mk(
      upstream(500, {
        error: { code: 'internal_error', message: 'mongodb://user:secret@host failed', requestId: 'x' },
        trace: 'STACK',
      }),
    );
    const err = await client.request('agentsRun', { tenant, body: {} }).catch((e) => e);
    const dump = JSON.stringify({ m: err.message, d: err.details, s: String(err.stack).split('\n')[0] });
    expect(dump).not.toMatch(/secret|mongodb|STACK/);
    expect(err.details).toEqual({ upstream: { status: 500, code: 'internal_error' } });
  });

  test('malformed upstream error codes are dropped', async () => {
    const { client } = mk(upstream(500, { error: { code: '<script>' } }));
    const err = await client.request('agentsRun', { tenant, body: {} }).catch((e) => e);
    expect(err.upstreamCode).toBeUndefined();
  });

  test('connection failures become 503, timeouts 504, aborts 499', async () => {
    const e1 = await mk(async () => {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:8000'), { code: 'ECONNREFUSED' });
    })
      .client.request('agentsRun', { tenant, body: {} })
      .catch((e) => e);
    expect(e1).toBeInstanceOf(AiUnavailableError);
    expect(e1.statusCode).toBe(503);
    expect(e1.message).not.toContain('10.0.0.1');
    const e2 = await mk(async () => {
      throw Object.assign(new Error('timeout of 120000ms exceeded'), { code: 'ECONNABORTED' });
    })
      .client.request('agentsRun', { tenant, body: {} })
      .catch((e) => e);
    expect(e2).toBeInstanceOf(AiTimeoutError);
    expect(e2.statusCode).toBe(504);
    const e3 = await mk(async () => {
      throw Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', name: 'CanceledError' });
    })
      .client.request('agentsRun', { tenant, body: {} })
      .catch((e) => e);
    expect(e3).toBeInstanceOf(AiCancelledError);
  });

  test('responses are validated against the contract (foundation)', async () => {
    const { client } = mk(ok({ unexpected: true }));
    await expect(client.request('agentsRun', { tenant, body: {} })).rejects.toBeInstanceOf(AiContractError);
    const bad = await mk(ok({ runId: 'x', status: 'WHATEVER' }))
      .client.request('agentsRun', { tenant, body: {} })
      .catch((e) => e);
    expect(bad.code).toBe('AI_CONTRACT_VIOLATION');
    expect(bad.statusCode).toBe(502);
  });
});

describe('timeouts, cancellation and retries', () => {
  test('per-request timeout and abort signal are forwarded to the transport', async () => {
    const { http, client } = mk(ok(RUN), { timeoutMs: 5000 });
    const ac = new AbortController();
    await client.request('agentsRun', { tenant, body: {}, signal: ac.signal, timeoutMs: 1234 });
    const cfg = http.request.mock.calls[0][0];
    expect(cfg.timeout).toBe(1234);
    expect(cfg.signal).toBe(ac.signal);
  });

  test('POST /agents/run is NEVER retried (no idempotency key), whatever the failure', async () => {
    for (const impl of [
      ok({}, 503),
      ok({}, 502),
      async () => {
        throw Object.assign(new Error('x'), { code: 'ECONNRESET' });
      },
      async () => {
        throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
      },
    ]) {
      const { http, client } = mk(impl);
      await client.request('agentsRun', { tenant, body: {} }).catch(() => {});
      expect(http.request).toHaveBeenCalledTimes(1);
    }
  });

  test('no side-effecting endpoint is ever retried', async () => {
    const sideEffecting = Object.entries(ENDPOINTS).filter(
      ([, e]) => !e.idempotent && !e.stream && e.method !== 'GET',
    );
    expect(sideEffecting.length).toBeGreaterThan(8);
    for (const [key] of sideEffecting) {
      const { http, client } = mk(ok({}, 503));
      await client
        .request(key, { tenant, params: { runId: 'a'.repeat(24), jobId: 'j1', sourceId: 's1' }, body: {} })
        .catch(() => {});
      expect(http.request).toHaveBeenCalledTimes(1);
    }
  });

  test('only the endpoints flagged idempotent are retryable, and the whitelist is exactly the read-only/pure set', () => {
    const idempotent = Object.entries(ENDPOINTS)
      .filter(([, e]) => e.idempotent)
      .map(([k]) => k)
      .sort();
    expect(idempotent).toEqual([
      'agentsBuild',
      'agentsPrepareDeployment',
      'agentsRunGet',
      'agentsValidate',
      'health',
      'healthLive',
      'healthReady',
      'ingestionJobGet',
      'ragRetrieve',
      'toolsList',
      'toolsValidate',
    ]);
    expect(ENDPOINTS.agentsRun.idempotent).toBe(false);
    expect(ENDPOINTS.agentsRunStream.idempotent).toBe(false);
  });

  test('idempotent reads retry a bounded number of times on 502/503/504/429 and then succeed', async () => {
    let n = 0;
    const { http, client } = mk(async () =>
      ++n < 3 ? { status: 503, data: {} } : { status: 200, data: RUN },
    );
    const res = await client.request('agentsRunGet', { tenant, params: { runId: 'a'.repeat(24) } });
    expect(res.data.runId).toBe(RUN.runId);
    expect(http.request).toHaveBeenCalledTimes(3);
  });

  test('retries are bounded (maxRetries) and never happen for 4xx', async () => {
    const a = mk(ok({}, 503));
    await a.client.request('agentsRunGet', { tenant, params: { runId: 'a'.repeat(24) } }).catch(() => {});
    expect(a.http.request).toHaveBeenCalledTimes(3); // 1 + 2 retries
    const b = mk(ok({}, 404));
    await b.client.request('agentsRunGet', { tenant, params: { runId: 'a'.repeat(24) } }).catch(() => {});
    expect(b.http.request).toHaveBeenCalledTimes(1);
  });

  test('an aborted caller does not trigger retries', async () => {
    const ac = new AbortController();
    const { http, client } = mk(async () => {
      ac.abort();
      return { status: 503, data: {} };
    });
    await client
      .request('agentsRunGet', { tenant, params: { runId: 'a'.repeat(24) }, signal: ac.signal })
      .catch(() => {});
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  test('health() maps failures to down and never throws', async () => {
    expect((await mk(ok({ status: 'ok' })).client.health()).status).toBe('up');
    expect((await mk(ok({}, 503)).client.health()).status).toBe('down');
    expect(
      (
        await mk(async () => {
          throw new Error('boom');
        }).client.health()
      ).status,
    ).toBe('down');
  });
});

test('callback table matches the AI contract exactly (no /api/v1 prefix)', () => {
  expect(CALLBACKS.map((c) => `${c.method} ${c.path}`).sort()).toEqual([
    'GET /internal/ai/approvals/:approvalId',
    'GET /internal/ai/knowledge-bases/:kbId/active-version',
    'GET /internal/ai/workspaces/:workspaceId/entitlements',
    'POST /internal/ai/agent-runs/:runId/status',
    'POST /internal/ai/approvals',
    'POST /internal/ai/approvals/:approvalId/revoke',
    'POST /internal/ai/escalations',
    'POST /internal/ai/jobs/:jobId/status',
    'POST /internal/ai/knowledge-gaps',
    'POST /internal/ai/knowledge-published',
  ]);
});
