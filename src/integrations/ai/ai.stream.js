/**
 * SSE transport foundation. The AI service frames events as:
 *     event: <type>\ndata: <json>\n\n          (see docs/BACKEND_INTEGRATION.md §3; RAG streams use meta/token/final/error)
 * `parseSseChunks` is an incremental parser (handles frames split across chunks, CRLF, multi-line data, comments).
 * `pipeSseToResponse` relays events to the browser in the SAME frame format (not wrapped in the JSON envelope).
 */
export function createSseParser() {
  let buffer = '';
  return {
    push(chunk) {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      buffer = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const events = [];
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const ev = parseFrame(frame);
        if (ev) events.push(ev);
      }
      if (buffer.length > 1024 * 1024) throw new Error('SSE frame too large');
      return events;
    },
  };
}

function parseFrame(frame) {
  let event = 'message';
  const data = [];
  for (const line of frame.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const i = line.indexOf(':');
    const field = i === -1 ? line : line.slice(0, i);
    const value = i === -1 ? '' : line.slice(i + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  if (!data.length) return null;
  const raw = data.join('\n');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = raw;
  }
  return { event, data: parsed };
}

export async function* openSseStream(readable, { idleTimeoutMs = 120000, signal } = {}) {
  const parser = createSseParser();
  let timer;
  const iterator = readable[Symbol.asyncIterator]();
  const onAbort = () => readable.destroy?.();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      const next = iterator.next();
      const idle = new Promise((_, rej) => {
        timer = setTimeout(
          () => rej(Object.assign(new Error('SSE idle timeout'), { code: 'ETIMEDOUT' })),
          idleTimeoutMs,
        );
        timer.unref?.();
      });
      const { value, done } = await Promise.race([next, idle]).finally(() => clearTimeout(timer));
      if (done) break;
      for (const ev of parser.push(value)) yield ev;
    }
  } catch (err) {
    if (signal?.aborted) return;
    const { fromNetworkError } = await import('./ai.errors.js');
    throw fromNetworkError(err);
  } finally {
    signal?.removeEventListener('abort', onAbort);
    readable.destroy?.();
  }
}

export const formatSseFrame = ({ event, data }) =>
  `event: ${String(event).replace(/[\r\n]/g, '')}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`;

/** Relays events to an Express response. Aborts the upstream request if the browser disconnects. */
export async function pipeSseToResponse(res, events, { abortController, requestId } = {}) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...(requestId ? { 'X-Request-Id': requestId } : {}),
  });
  res.flushHeaders?.();
  res.on('close', () => abortController?.abort());
  try {
    for await (const ev of events) {
      if (res.writableEnded || res.destroyed) break;
      res.write(formatSseFrame(ev));
    }
  } catch (err) {
    if (!res.writableEnded)
      res.write(
        formatSseFrame({
          event: 'error',
          data: { code: err?.code ?? 'UPSTREAM_ERROR', message: 'The AI stream failed' },
        }),
      );
  } finally {
    if (!res.writableEnded) res.end();
  }
}
