import { jest } from '@jest/globals';
import {
  createSseParser,
  openSseStream,
  formatSseFrame,
  pipeSseToResponse,
} from '../../src/integrations/ai/ai.stream.js';
import { createAiClient } from '../../src/integrations/ai/ai.client.js';
import { createTenantContext } from '../../src/utils/tenantContext.js';
import { sseStream, INTERNAL_TOKEN, WS, ASSISTANT, KB } from '../fixtures/helpers.js';

const collect = async (gen) => {
  const out = [];
  for await (const e of gen) out.push(e);
  return out;
};

test('parser handles frames split across chunks, CRLF, comments and multi-line data', () => {
  const p = createSseParser();
  expect(p.push('event: run_started\ndata: {"seq":1,')).toEqual([]);
  expect(
    p.push('"runId":"r"}\n\n: keepalive\n\nevent: response_delta\r\ndata: {"text":"hi"}\r\n\r\n'),
  ).toEqual([
    { event: 'run_started', data: { seq: 1, runId: 'r' } },
    { event: 'response_delta', data: { text: 'hi' } },
  ]);
  expect(p.push('data: line1\ndata: line2\n\n')).toEqual([{ event: 'message', data: 'line1\nline2' }]);
});

test('openSseStream yields parsed AI events (RAG and agent formats)', async () => {
  const events = await collect(
    openSseStream(
      sseStream([
        'event: meta\ndata: {"knowledgeVersion":3}\n\nevent: tok',
        'en\ndata: {"text":"a"}\n\nevent: final\ndata: {"answer":"a"}\n\n',
      ]),
    ),
  );
  expect(events.map((e) => e.event)).toEqual(['meta', 'token', 'final']);
});

test('idle timeout surfaces as a normalized timeout error', async () => {
  const { Readable } = await import('node:stream');
  const hang = new Readable({ read() {} });
  await expect(collect(openSseStream(hang, { idleTimeoutMs: 20 }))).rejects.toMatchObject({
    statusCode: 504,
  });
});

test('client.stream sends SSE Accept + auth headers, passes the abort signal and never retries', async () => {
  const http = {
    request: jest.fn(async () => ({
      status: 200,
      data: sseStream(['event: run_started\ndata: {"runId":"r"}\n\n']),
    })),
  };
  const client = createAiClient({ baseUrl: 'http://ai.test', internalToken: INTERNAL_TOKEN, http });
  const tenant = createTenantContext({ workspaceId: WS, assistantId: ASSISTANT, knowledgeBaseId: KB });
  const ac = new AbortController();
  const { events } = await client.stream('agentsRunStream', {
    tenant,
    body: { conversationId: 'c', messages: [] },
    signal: ac.signal,
  });
  expect((await collect(events))[0].event).toBe('run_started');
  const cfg = http.request.mock.calls[0][0];
  expect(cfg).toMatchObject({ responseType: 'stream', signal: ac.signal });
  expect(cfg.headers).toMatchObject({
    Accept: 'text/event-stream',
    'X-Internal-Service-Token': INTERNAL_TOKEN,
  });
  expect(http.request).toHaveBeenCalledTimes(1);
});

test('stream errors before the first byte are normalized and the upstream body is not forwarded', async () => {
  const http = {
    request: jest.fn(async () => ({
      status: 403,
      data: sseStream(['{"error":{"code":"entitlement_required","message":"secret detail"}}']),
    })),
  };
  const client = createAiClient({ baseUrl: 'http://ai.test', internalToken: INTERNAL_TOKEN, http });
  const tenant = createTenantContext({ workspaceId: WS, assistantId: ASSISTANT, knowledgeBaseId: KB });
  const err = await client.stream('agentsRunStream', { tenant, body: {} }).catch((e) => e);
  expect(err.code).toBe('AI_ENTITLEMENT_REQUIRED');
  expect(JSON.stringify(err.details)).not.toContain('secret detail');
  await expect(client.stream('agentsRun', { tenant, body: {} })).rejects.toThrow(/does not stream/);
});

test('resume streams only when the body asks for it', async () => {
  const http = {
    request: jest.fn(async () => ({ status: 200, data: sseStream(['event: run_resumed\ndata: {}\n\n']) })),
  };
  const client = createAiClient({ baseUrl: 'http://ai.test', internalToken: INTERNAL_TOKEN, http });
  const tenant = createTenantContext({ workspaceId: WS, assistantId: ASSISTANT, knowledgeBaseId: KB });
  await expect(
    client.stream('agentsRunResume', {
      tenant,
      params: { runId: 'a'.repeat(24) },
      body: { approvalId: 'x' },
    }),
  ).rejects.toThrow(/does not stream/);
  const { events } = await client.stream('agentsRunResume', {
    tenant,
    params: { runId: 'a'.repeat(24) },
    body: { approvalId: 'x', stream: true },
  });
  expect(await collect(events)).toHaveLength(1);
});

test('pipeSseToResponse relays frames in the AI format (no JSON envelope) and aborts upstream on disconnect', async () => {
  const written = [];
  const handlers = {};
  const res = {
    writableEnded: false,
    destroyed: false,
    status() {
      return this;
    },
    set() {
      return this;
    },
    flushHeaders() {},
    on: (e, f) => {
      handlers[e] = f;
    },
    write: (s) => written.push(s),
    end() {
      this.writableEnded = true;
    },
  };
  const ac = new AbortController();
  await pipeSseToResponse(res, openSseStream(sseStream(['event: token\ndata: {"text":"x"}\n\n'])), {
    abortController: ac,
  });
  expect(written).toEqual([formatSseFrame({ event: 'token', data: { text: 'x' } })]);
  expect(written[0]).not.toContain('"success"');
  handlers.close();
  expect(ac.signal.aborted).toBe(true);
});
