import request from 'supertest';
import { createApp } from '../../src/app.js';
import {
  testConfig,
  capturingLogger,
  allUp,
  INTERNAL_TOKEN,
  STRONG_A,
  STRONG_B,
} from '../fixtures/helpers.js';
import { createLogger, REDACT_PATHS } from '../../src/config/logger.js';
import { Writable } from 'node:stream';

describe('HTTP-level injection guard', () => {
  const app = () => createApp({ config: testConfig(), logger: capturingLogger().logger, checks: allUp() });
  test('operator keys in JSON bodies are rejected with 400', async () => {
    for (const body of [{ email: { $ne: null } }, { 'a.b': 1 }, { x: [{ $where: '1' }] }]) {
      const res = await request(app()).post('/api/v1/health').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INJECTION_REJECTED');
    }
  });
  test('__proto__ in a JSON body is rejected', async () => {
    const res = await request(app())
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"__proto__":{"admin":true}}');
    expect(res.status).toBe(400);
    expect({}.admin).toBeUndefined();
  });
  test('operator keys in the query string are rejected', async () => {
    const res = await request(app()).get('/api/v1/health?email[$ne]=x');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INJECTION_REJECTED');
  });
});

describe('secret redaction', () => {
  const run = (obj, msg = 'm') => {
    const lines = [];
    const dest = new Writable({
      write(c, _e, cb) {
        lines.push(c.toString());
        cb();
      },
    });
    createLogger({ level: 'info', destination: dest }).info(obj, msg);
    return lines.join('');
  };
  test('redacts auth headers, cookies, internal tokens, passwords, keys and customer content', () => {
    const out = run({
      req: {
        headers: {
          authorization: 'Bearer SECRETJWT',
          cookie: 'sid=SECRETCOOKIE',
          'x-internal-service-token': 'SECRETINTERNAL',
        },
      },
      password: 'SECRETPW',
      token: 'SECRETTOKEN',
      apiKey: 'SECRETKEY',
      secret: 'SECRETSEC',
      body: { messages: [{ content: 'CUSTOMERTEXT' }], question: 'CUSTOMERQ', answer: 'CUSTOMERA' },
      MONGODB_URI: 'mongodb://u:SECRETDBPW@h/db',
    });
    for (const s of [
      'SECRETJWT',
      'SECRETCOOKIE',
      'SECRETINTERNAL',
      'SECRETPW',
      'SECRETTOKEN',
      'SECRETKEY',
      'SECRETSEC',
      'CUSTOMERTEXT',
      'CUSTOMERQ',
      'CUSTOMERA',
      'SECRETDBPW',
    ])
      expect(out).not.toContain(s);
    expect(out).toContain('[REDACTED]');
    expect(REDACT_PATHS.length).toBeGreaterThan(15);
  });
  test('request logging never contains tokens, cookies or bodies', async () => {
    const { logger, text } = capturingLogger();
    const a = createApp({ config: testConfig(), logger, checks: allUp() });
    await request(a)
      .post('/api/v1/health')
      .set('Authorization', 'Bearer SECRETJWT')
      .set('Cookie', 'sid=SECRETCOOKIE')
      .set('X-Internal-Service-Token', INTERNAL_TOKEN)
      .send({ question: 'CUSTOMERQ' });
    await request(a).get('/health/ready').set('Authorization', 'Bearer SECRETJWT');
    const out = text();
    expect(out.length).toBeGreaterThan(0);
    for (const s of ['SECRETJWT', 'SECRETCOOKIE', INTERNAL_TOKEN, 'CUSTOMERQ', STRONG_A, STRONG_B])
      expect(out).not.toContain(s);
  });
  test('log lines carry requestId, method, status and error code', async () => {
    const { logger, lines } = capturingLogger();
    await request(createApp({ config: testConfig(), logger, checks: allUp() }))
      .get('/nope')
      .set('X-Request-Id', 'trace-log-12345');
    const entry = lines
      .map((l) => JSON.parse(l))
      .find((l) => l.requestId === 'trace-log-12345' && l.method === 'GET' && l.statusCode === 404);
    expect(entry).toBeDefined();
    expect(entry.errorCode).toBe('NOT_FOUND');
  });
});
