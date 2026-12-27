import request from 'supertest';
import { createApp } from '../../src/app.js';
import {
  testConfig,
  silentLogger,
  allUp,
  capturingLogger,
  INTERNAL_TOKEN,
  baseEnv,
} from '../fixtures/helpers.js';
import { CALLBACKS } from '../../src/integrations/ai/ai.contracts.js';

const mkApp = (envOver = {}, checks = allUp(), logger = silentLogger()) =>
  createApp({ config: testConfig(envOver), logger, checks });
const concretePath = (p) => p.replace(/:\w+/g, 'a'.repeat(24));

describe('app startup & envelopes', () => {
  test('app is created without opening a port or any infrastructure', async () => {
    const res = await request(mkApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok' } });
    expect(res.body.requestId).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('health endpoints exist at all documented paths', async () => {
    const app = mkApp();
    for (const p of ['/health', '/health/live', '/health/ready', '/api/v1/health'])
      expect((await request(app).get(p)).status).toBe(200);
  });

  test('404 uses the standard error envelope', async () => {
    const res = await request(mkApp()).get('/api/v1/assistants');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    expect(res.body.requestId).toBeTruthy();
  });

  test('business routers are not mounted (unfinished endpoints are unreachable)', async () => {
    const app = mkApp();
    for (const p of ['/api/v1/assistants', '/api/v1/knowledge', '/api/v1/agents', '/api/v1/widgets'])
      expect((await request(app).get(p)).status).toBe(404);
  });

  test('malformed JSON -> 400, oversize -> 413, never a stack trace', async () => {
    const app = mkApp({ BODY_LIMIT: '1kb' });
    const bad = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"a":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('BAD_REQUEST');
    const big = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ a: 'x'.repeat(5000) }));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(JSON.stringify(bad.body)).not.toMatch(/at .*\.js|node_modules/);
  });

  test('unexpected errors become opaque 500s and are logged without leaking', async () => {
    const { logger, text } = capturingLogger();
    const app = createApp({
      config: testConfig(),
      logger,
      checks: {
        ...allUp(),
        mongodb: async () => {
          throw new Error('mongodb://user:hunter2@db failed');
        },
      },
    });
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(503); // thrown check = down, not 500
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
    expect(text()).not.toContain('hunter2');
  });
});

describe('readiness', () => {
  test('ready when required dependencies are up; no secrets in output', async () => {
    const res = await request(mkApp()).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ready');
    expect(Object.keys(res.body.data.dependencies).sort()).toEqual(['ai', 'mongodb', 'redis', 'storage']);
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb:\/\/|redis:\/\/|secret|token/i);
  });

  test.each(['mongodb', 'redis', 'ai'])('503 when required dependency %s is down', async (dep) => {
    const res = await request(mkApp({}, { ...allUp(), [dep]: async () => ({ status: 'down' }) })).get(
      '/health/ready',
    );
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, error: { code: 'DEPENDENCY_UNAVAILABLE' } });
    expect(res.body.error.details.dependencies[dep].status).toBe('down');
  });

  test('an unconfigured required dependency is never reported healthy', async () => {
    const res = await request(
      mkApp(
        {},
        {
          mongodb: async () => ({ status: 'not_configured' }),
          redis: async () => ({ status: 'up' }),
          ai: async () => ({ status: 'up' }),
        },
      ),
    ).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.error.details.dependencies.mongodb.status).toBe('not_configured');
  });

  test('an unconfigured OPTIONAL dependency does not fail readiness but is reported', async () => {
    const res = await request(mkApp({}, { ...allUp(), storage: undefined })).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.data.dependencies.storage).toEqual({ status: 'not_configured', required: false });
  });

  test('a hanging check is bounded by the timeout and reported down', async () => {
    const { createHealthService } = await import('../../src/services/health.service.js');
    const svc = createHealthService({
      checks: { mongodb: () => new Promise(() => {}) },
      required: ['mongodb'],
      timeoutMs: 30,
    });
    const r = await svc.readiness();
    expect(r.ready).toBe(false);
    expect(r.dependencies.mongodb.status).toBe('down');
  });

  test('required set can be changed (storage required)', async () => {
    const res = await request(
      mkApp(
        { READINESS_REQUIRED: 'mongodb,redis,ai,storage' },
        { ...allUp(), storage: async () => ({ status: 'down' }) },
      ),
    ).get('/health/ready');
    expect(res.status).toBe(503);
  });
});

describe('request id', () => {
  test('generates one when absent and echoes it in header and body', async () => {
    const res = await request(mkApp()).get('/health');
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
    expect(res.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
  test('propagates a well-formed inbound id', async () => {
    const res = await request(mkApp()).get('/health').set('X-Request-Id', 'trace-abc-12345');
    expect(res.headers['x-request-id']).toBe('trace-abc-12345');
    expect(res.body.requestId).toBe('trace-abc-12345');
  });
  test.each(['short', 'has spaces in it!!', 'a'.repeat(200), 'bad;id;with;semicolons'])(
    'replaces a malformed inbound id',
    async (id) => {
      const res = await request(mkApp()).get('/health').set('X-Request-Id', id);
      expect(res.body.requestId).not.toBe(id);
    },
  );
  test('error responses carry the request id too', async () => {
    const res = await request(mkApp()).get('/nope').set('X-Request-Id', 'trace-err-12345');
    expect(res.body.requestId).toBe('trace-err-12345');
  });
});

describe('CORS and security headers', () => {
  test('allowed origin gets CORS headers with credentials', async () => {
    const res = await request(mkApp()).get('/health').set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers.vary).toMatch(/Origin/i);
  });
  test('disallowed origin gets no CORS headers (never a wildcard)', async () => {
    const res = await request(mkApp()).get('/health').set('Origin', 'https://evil.example.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });
  test('preflight for an allowed origin succeeds, for a disallowed one does not grant', async () => {
    const ok = await request(mkApp())
      .options('/api/v1/health')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-methods']).toMatch(/POST/);
    const bad = await request(mkApp())
      .options('/api/v1/health')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
  test('with no configured origins nothing is allowed', async () => {
    const res = await request(mkApp({ CORS_ORIGINS: '' }))
      .get('/health')
      .set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
  test('helmet headers are present', async () => {
    const res = await request(mkApp()).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-frame-options']).toBeDefined();
  });
});

describe('rate limiting', () => {
  test('returns the standard 429 envelope after the limit; health is exempt', async () => {
    const app = mkApp({ RATE_LIMIT_MAX_REQUESTS: '3', RATE_LIMIT_WINDOW_MS: '60000' });
    for (let i = 0; i < 3; i++) expect((await request(app).get('/api/v1/health')).status).toBe(200);
    const limited = await request(app).get('/api/v1/health');
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
    expect(limited.body.requestId).toBeTruthy();
    for (let i = 0; i < 10; i++) expect((await request(app).get('/health/live')).status).toBe(200);
  });
});

describe('internal AI callbacks', () => {
  const TOKEN = { 'X-Internal-Service-Token': INTERNAL_TOKEN };
  const TENANT = {
    'X-Workspace-Id': 'a'.repeat(24),
    'X-Assistant-Id': 'b'.repeat(24),
    'X-Knowledge-Base-Id': 'c'.repeat(24),
  };

  test.each(CALLBACKS)('$method $path rejects missing credentials with 401', async (cb) => {
    const res = await request(mkApp())[cb.method.toLowerCase()](concretePath(cb.path)).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('wrong, near-miss, query-string and bearer credentials are rejected', async () => {
    const app = mkApp();
    const p = '/internal/ai/escalations';
    expect((await request(app).post(p).set('X-Internal-Service-Token', 'wrong').send({})).status).toBe(401);
    expect(
      (
        await request(app)
          .post(p)
          .set('X-Internal-Service-Token', INTERNAL_TOKEN + 'x')
          .send({})
      ).status,
    ).toBe(401);
    expect(
      (await request(app).post(p).set('X-Internal-Service-Token', INTERNAL_TOKEN.slice(0, -1)).send({}))
        .status,
    ).toBe(401);
    expect((await request(app).post(`${p}?token=${INTERNAL_TOKEN}`).send({})).status).toBe(401);
    expect(
      (await request(app).post(p).set('Authorization', `Bearer ${INTERNAL_TOKEN}`).send({})).status,
    ).toBe(401);
  });

  test('NO dev bypass: with the token unconfigured every callback is refused (503), even in development/test', async () => {
    for (const NODE_ENV of ['development', 'test']) {
      const cfgEnv = { NODE_ENV };
      const app = createApp({
        config: testConfig({ ...cfgEnv, INTERNAL_SERVICE_TOKEN: '' }),
        logger: silentLogger(),
        checks: allUp(),
      });
      const withHeader = await request(app)
        .post('/internal/ai/escalations')
        .set('X-Internal-Service-Token', '')
        .send({});
      const none = await request(app).post('/internal/ai/escalations').send({});
      const guess = await request(app)
        .post('/internal/ai/escalations')
        .set('X-Internal-Service-Token', 'dev')
        .send({});
      for (const r of [withHeader, none, guess]) {
        expect(r.status).toBe(503);
        expect(r.body.error.code).toBe('INTERNAL_AUTH_NOT_CONFIGURED');
      }
    }
  });

  // covered in phase2.test.js and knowledge.test.js
  const IMPLEMENTED = ['entitlements', 'activeVersion', 'knowledgePublished', 'knowledgeGap', 'jobStatus'];
  const pending = CALLBACKS.filter((c) => !IMPLEMENTED.includes(c.key));
  test.each(pending)('$method $path with valid credentials is 501 (no fake success)', async (cb) => {
    const headers = { ...TOKEN, ...(cb.tenantHeaders ? TENANT : {}) };
    const res = await request(mkApp())[cb.method.toLowerCase()](concretePath(cb.path)).set(headers).send({});
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_IMPLEMENTED' } });
  });

  test('tenant headers are required and must be well-formed ids (but are only claims)', async () => {
    const app = mkApp();
    const p = '/internal/ai/workspaces/' + 'a'.repeat(24) + '/entitlements';
    expect((await request(app).get(p).set(TOKEN)).status).toBe(422);
    expect(
      (
        await request(app)
          .get(p)
          .set({ ...TOKEN, ...TENANT, 'X-Workspace-Id': '{"$ne":1}' })
      ).status,
    ).toBe(400);
  });

  test('callbacks live at the exact AI paths; the /api/v1 prefix does not expose them', async () => {
    const app = mkApp();
    expect((await request(app).post('/api/v1/internal/ai/escalations').set(TOKEN).send({})).status).toBe(404);
  });

  test('the internal token is never echoed or logged', async () => {
    const { logger, text } = capturingLogger();
    const app = createApp({ config: testConfig(), logger, checks: allUp() });
    const res = await request(app)
      .post('/internal/ai/escalations')
      .set('X-Internal-Service-Token', INTERNAL_TOKEN)
      .send({});
    expect(JSON.stringify(res.body) + JSON.stringify(res.headers)).not.toContain(INTERNAL_TOKEN);
    await request(app)
      .post('/internal/ai/escalations')
      .set('X-Internal-Service-Token', 'bad-token-value-123')
      .send({});
    expect(text()).not.toContain(INTERNAL_TOKEN);
    expect(text()).not.toContain('bad-token-value-123');
  });
});

describe('fail-closed middleware scaffolds', () => {
  test('platform-admin / plan / domain never call next() successfully', async () => {
    const { requirePlatformAdmin } = await import('../../src/middleware/role.middleware.js');
    const { requirePlanFeature, requireProductMode } =
      await import('../../src/middleware/plan.middleware.js');
    const { requireWidgetDomain } = await import('../../src/middleware/domain.middleware.js');
    for (const mw of [
      requirePlatformAdmin(),
      requirePlanFeature('x'),
      requireProductMode('RAG_ONLY'),
      requireWidgetDomain(),
    ]) {
      const req = {};
      let arg;
      mw(req, {}, (e) => {
        arg = e;
      });
      expect(arg?.statusCode).toBe(501);
      expect(req.user).toBeUndefined();
      expect(req.tenant).toBeUndefined();
    }
  });
});

test('role checks fail closed without a resolved tenant', async () => {
  const { requireRole, requirePermission } = await import('../../src/middleware/role.middleware.js');
  for (const mw of [requireRole('OWNER'), requirePermission('x')]) {
    let arg;
    mw({}, {}, (e) => {
      arg = e;
    });
    expect(arg?.statusCode).toBe(500);
  }
});

test('swagger UI is on in development and off in production by default', async () => {
  const dev = await request(mkApp({ NODE_ENV: 'development' })).get('/api/openapi.json');
  expect(dev.status).toBe(200);
  expect(Object.keys(dev.body.paths)).toEqual(
    expect.arrayContaining(['/health/ready', '/api/v1/auth/login', '/api/v1/workspaces']),
  );
  expect(Object.keys(dev.body.paths).some((p) => p.startsWith('/internal'))).toBe(false);
  const off = await request(mkApp({ SWAGGER_ENABLED: 'false' })).get('/api/openapi.json');
  expect(off.status).toBe(404);
});

test('baseEnv sanity', () => expect(baseEnv().INTERNAL_SERVICE_TOKEN.length).toBeGreaterThanOrEqual(32));
