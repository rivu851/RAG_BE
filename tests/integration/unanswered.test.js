// Runs against a real MongoDB when TEST_MONGODB_URI is set (a throwaway database is created and dropped); else skipped.
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Membership } from '../../src/models/Membership.js';
import { UnansweredQuestion } from '../../src/models/UnansweredQuestion.js';
import { reopenIfResolved } from '../../src/services/unanswered.service.js';
import { createTenantContext } from '../../src/utils/tenantContext.js';
import { testConfig, silentLogger, allUp, INTERNAL_TOKEN } from '../fixtures/helpers.js';

const URI = process.env.TEST_MONGODB_URI;
const suite = URI ? describe : describe.skip;

suite('unanswered questions', () => {
  const app = createApp({
    config: testConfig({ RATE_LIMIT_MAX_REQUESTS: '10000' }),
    logger: silentLogger(),
    checks: allUp(),
  });
  const api = () => request(app);
  const bearer = (t) => ({ Authorization: `Bearer ${t}` });

  async function signUp(email) {
    const res = await api()
      .post('/api/v1/auth/register')
      .send({ name: 'Person', email, password: 'correct-horse-battery' });
    expect(res.status).toBe(201);
    return { token: res.body.data.accessToken, id: res.body.data.user.id };
  }
  async function setUp(person, name) {
    const ws = (await api().post('/api/v1/workspaces').set(bearer(person.token)).send({ name })).body.data.id;
    const assistant = (
      await api()
        .post(`/api/v1/workspaces/${ws}/assistants`)
        .set(bearer(person.token))
        .send({ name: 'Support', mode: 'RAG_ONLY' })
    ).body.data;
    return { ws, assistant, path: `/api/v1/workspaces/${ws}/assistants/${assistant.id}/unanswered` };
  }
  const report = (tenant, body) =>
    api()
      .post('/internal/ai/knowledge-gaps')
      .set({
        'X-Internal-Service-Token': INTERNAL_TOKEN,
        'X-Workspace-Id': tenant.ws,
        'X-Assistant-Id': tenant.assistant.id,
        'X-Knowledge-Base-Id': tenant.assistant.knowledgeBaseId,
      })
      .send({ eventType: 'KNOWLEDGE_GAP_DETECTED', reason: 'no_relevant_evidence', ...body });
  const gap = (n, extra = {}) => ({
    gapId: String(n).padStart(24, '0'),
    question: `Do you ship to Mars, ${n}?`,
    occurrences: 1,
    ...extra,
  });
  const list = (who, tenant, query = '') => api().get(`${tenant.path}${query}`).set(bearer(who.token));
  const mark = (who, tenant, id, status) =>
    api().patch(`${tenant.path}/${id}`).set(bearer(who.token)).send({ status });

  let alice, bob, viewer, a, b;
  beforeAll(async () => {
    await mongoose.connect(URI, { dbName: `ragbot_test_q_${process.pid}_${Date.now()}` });
    for (const m of [User, Membership, UnansweredQuestion]) await m.init();
    [alice, bob, viewer] = [
      await signUp('alice@example.com'),
      await signUp('bob@example.com'),
      await signUp('viewer@example.com'),
    ];
    a = await setUp(alice, 'A');
    b = await setUp(bob, 'B');
    await Membership.create({ workspaceId: a.ws, userId: viewer.id, role: 'VIEWER' });
  }, 30000);
  afterEach(() => UnansweredQuestion.deleteMany({}));
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  test('a report is listed once, however often the AI sends it, and the count only grows', async () => {
    const first = await report(a, gap(1));
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ ok: true });
    await report(a, gap(1, { occurrences: 10 }));
    await report(a, gap(1));
    const res = await list(alice, a);
    expect(res.body.data.items).toEqual([
      expect.objectContaining({ question: 'Do you ship to Mars, 1?', occurrences: 10, status: 'OPEN' }),
    ]);
    expect(res.body.data.pagination.total).toBe(1);
  });

  test('simultaneous first reports make one question', async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => report(a, gap(2))));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await UnansweredQuestion.countDocuments()).toBe(1);
  });

  test('a claim that does not belong together writes nothing', async () => {
    const forged = { ws: a.ws, assistant: b.assistant };
    expect((await report(forged, gap(3))).status).toBe(404);
    expect((await report(a, { question: 'no id', occurrences: 1 })).status).toBe(422);
    expect(await UnansweredQuestion.countDocuments()).toBe(0);
  });

  test('other tenants cannot read or change a question', async () => {
    await report(a, gap(4));
    const { id } = (await list(alice, a)).body.data.items[0];
    expect((await list(bob, a)).status).toBe(404);
    expect((await mark(bob, b, id, 'DISMISSED')).status).toBe(404);
    expect((await list(bob, b)).body.data.items).toEqual([]);
  });

  test('viewers read but cannot change', async () => {
    await report(a, gap(5));
    const res = await list(viewer, a);
    expect(res.status).toBe(200);
    expect((await mark(viewer, a, res.body.data.items[0].id, 'DISMISSED')).status).toBe(403);
  });

  test('resolved opens again when it is reported again, dismissed does not', async () => {
    await report(a, gap(6));
    await report(a, gap(7));
    const [seven, six] = (await list(alice, a)).body.data.items;
    expect((await mark(alice, a, six.id, 'RESOLVED')).body.data.status).toBe('RESOLVED');
    await mark(alice, a, seven.id, 'DISMISSED');
    expect((await list(alice, a)).body.data.items).toEqual([]);
    await report(a, gap(6, { occurrences: 10 }));
    await report(a, gap(7, { occurrences: 10 }));
    expect((await list(alice, a)).body.data.items.map((q) => q.id)).toEqual([six.id]);
    expect((await list(alice, a, '?status=DISMISSED')).body.data.items.map((q) => q.id)).toEqual([seven.id]);
  });

  test('a resolved question that still gets no answer in chat opens again', async () => {
    await report(a, gap(8, { question: 'Do you ship to Mars?' }));
    const { id } = (await list(alice, a)).body.data.items[0];
    await mark(alice, a, id, 'RESOLVED');
    const tenant = createTenantContext({ workspaceId: a.ws, userId: alice.id, role: 'OWNER' });
    await reopenIfResolved(tenant, a.assistant.id, 'do you ship to   mars');
    expect((await list(alice, a)).body.data.items).toHaveLength(1);
  });

  test('unknown status values are refused', async () => {
    expect((await list(alice, a, '?status=ALL')).status).toBe(422);
    expect((await mark(alice, a, '0'.repeat(24), 'DONE')).status).toBe(422);
  });
});
