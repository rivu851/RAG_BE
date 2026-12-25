import axios from 'axios';
import {
  ENDPOINTS,
  TENANT_HEADERS,
  TOKEN_HEADER,
  REQUEST_ID_HEADER,
  BODY_TENANT_KEYS,
} from './ai.contracts.js';
import { AiContractError, fromNetworkError, fromUpstreamResponse, AiError } from './ai.errors.js';
import { isTenantContext } from '../../utils/tenantContext.js';
import { ApiError } from '../../utils/ApiError.js';
import { ERROR_CODES } from '../../constants/errorCodes.js';
import { openSseStream } from './ai.stream.js';

const SAFE_PARAM = /^[A-Za-z0-9_-]{1,64}$/;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Axios-based client for the AI service. Contract: RAG_AI@e7af2663 docs/BACKEND_INTEGRATION.md.
 *
 * Safety rules enforced here (not left to callers):
 *  - tenant ids come ONLY from a trusted TenantContext (never from request bodies/headers); body tenant echoes must match.
 *  - the internal token is attached here and never returned, logged or exposed.
 *  - only endpoints flagged `idempotent` are ever retried, boundedly; /agents/run is never retried.
 *  - AI error bodies are never forwarded; failures are normalized (see ai.errors.js).
 */
export function createAiClient({
  baseUrl,
  internalToken,
  timeoutMs = 120000,
  logger,
  http,
  maxRetries = 2,
  retryBaseDelayMs = 200,
  retrySleep = sleep,
}) {
  if (!baseUrl) throw new Error('AI base URL is required');
  const instance =
    http ??
    axios.create({
      baseURL: baseUrl,
      timeout: timeoutMs,
      maxRedirects: 0, // never follow a redirect with the token attached
      validateStatus: () => true, // we normalize statuses ourselves
      proxy: false,
      maxBodyLength: 5 * 1024 * 1024,
      maxContentLength: 20 * 1024 * 1024,
    });

  function resolvePath(endpoint, params = {}) {
    return endpoint.path.replace(/\{(\w+)\}/g, (_, name) => {
      const v = params[name];
      if (typeof v !== 'string' || !SAFE_PARAM.test(v))
        throw new ApiError(400, ERROR_CODES.INVALID_ID, `Invalid path parameter: ${name}`);
      return encodeURIComponent(v);
    });
  }

  function buildHeaders(endpoint, { tenant, requestId, extraHeaders }) {
    const headers = { Accept: endpoint.stream ? 'text/event-stream' : 'application/json', ...extraHeaders };
    if (requestId) headers[REQUEST_ID_HEADER] = String(requestId).slice(0, 128);
    if (endpoint.auth === false) return headers;
    headers[TOKEN_HEADER] = internalToken;
    if (endpoint.tenant) {
      if (!isTenantContext(tenant) || !tenant.workspaceId || !tenant.assistantId || !tenant.knowledgeBaseId) {
        throw new ApiError(
          500,
          ERROR_CODES.TENANT_VIOLATION,
          'AI calls require a trusted tenant context with workspace, assistant and knowledge base',
          { expose: false },
        );
      }
      for (const [k, h] of Object.entries(TENANT_HEADERS)) headers[h] = String(tenant[k]);
    }
    return headers;
  }

  function checkBody(body, tenant) {
    if (body === undefined || body === null) return body;
    for (const k of BODY_TENANT_KEYS) {
      if (k in body && String(body[k]) !== String(tenant?.[k])) {
        throw new ApiError(
          500,
          ERROR_CODES.TENANT_VIOLATION,
          'Request body tenant id does not match the trusted tenant context',
          { expose: false },
        );
      }
    }
    return body;
  }

  function prepare(key, opts) {
    const endpoint = ENDPOINTS[key];
    if (!endpoint) throw new Error(`Unknown AI endpoint: ${key}`);
    const path = resolvePath(endpoint, opts.params);
    const headers = buildHeaders(endpoint, opts);
    const body = endpoint.tenant ? checkBody(opts.body, opts.tenant) : opts.body;
    return { endpoint, path, headers, body };
  }

  async function request(key, opts = {}) {
    const { endpoint, path, headers, body } = prepare(key, opts);
    if (endpoint.stream) throw new Error(`Endpoint ${key} streams; use stream()`);
    const canRetry = endpoint.idempotent && opts.retry !== false;
    const attempts = canRetry ? maxRetries + 1 : 1;
    const started = Date.now();
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const res = await instance.request({
          method: endpoint.method,
          url: path,
          headers,
          data: body,
          params: opts.query,
          signal: opts.signal,
          timeout: opts.timeoutMs ?? timeoutMs,
          ...(opts.axios ?? {}),
        });
        if (res.status >= 400) throw fromUpstreamResponse(res.status, res.data);
        let data = res.data;
        if (endpoint.response) {
          const parsed = endpoint.response.safeParse(data);
          if (!parsed.success) throw new AiContractError({ upstreamStatus: res.status });
          data = parsed.data;
        }
        logger?.debug(
          {
            event: 'ai_request',
            endpoint: key,
            status: res.status,
            durationMs: Date.now() - started,
            attempt,
            requestId: opts.requestId,
          },
          'AI request',
        );
        return { status: res.status, data };
      } catch (err) {
        const normalized = err instanceof AiError || err instanceof ApiError ? err : fromNetworkError(err);
        lastError = normalized;
        const retryable =
          canRetry &&
          attempt < attempts &&
          !opts.signal?.aborted &&
          normalized instanceof AiError &&
          (RETRYABLE_STATUS.has(normalized.upstreamStatus) ||
            (normalized.retryable && normalized.upstreamStatus === undefined));
        logger?.warn(
          {
            event: 'ai_request_failed',
            endpoint: key,
            code: normalized.code,
            upstreamStatus: normalized.upstreamStatus,
            attempt,
            willRetry: retryable,
            requestId: opts.requestId,
          },
          'AI request failed',
        );
        if (!retryable) throw normalized;
        await retrySleep(retryBaseDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 50));
      }
    }
    throw lastError;
  }

  /** SSE: returns { status, events: AsyncGenerator<{event,data}> }. Never retried. Abort via opts.signal. */
  async function stream(key, opts = {}) {
    const { endpoint, path, headers, body } = prepare(key, opts);
    const streams = endpoint.stream || (key === 'agentsRunResume' && body?.stream === true);
    if (!streams) throw new Error(`Endpoint ${key} does not stream`);
    headers.Accept = 'text/event-stream';
    let res;
    try {
      res = await instance.request({
        method: endpoint.method,
        url: path,
        headers,
        data: body,
        params: opts.query,
        signal: opts.signal,
        responseType: 'stream',
        timeout: opts.timeoutMs ?? timeoutMs,
      });
    } catch (err) {
      throw err instanceof ApiError ? err : fromNetworkError(err);
    }
    if (res.status >= 400) {
      const errBody = await readSmallJson(res.data);
      throw fromUpstreamResponse(res.status, errBody);
    }
    return {
      status: res.status,
      events: openSseStream(res.data, {
        idleTimeoutMs: opts.idleTimeoutMs ?? timeoutMs,
        signal: opts.signal,
      }),
    };
  }

  async function health(kind = 'healthReady', { timeoutMs: t = 3000, requestId } = {}) {
    try {
      const { status } = await request(kind, { timeoutMs: t, requestId, retry: false });
      return { status: status === 200 ? 'up' : 'down' };
    } catch {
      return { status: 'down' };
    }
  }

  return { request, stream, health, baseUrl };
}

async function readSmallJson(readable, limit = 64 * 1024) {
  if (!readable || typeof readable.on !== 'function') return readable;
  const chunks = [];
  let size = 0;
  try {
    for await (const c of readable) {
      size += c.length;
      if (size > limit) break;
      chunks.push(Buffer.from(c));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  } finally {
    readable.destroy?.();
  }
}
