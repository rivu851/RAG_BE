// Runs against a real MongoDB when TEST_MONGODB_URI is set (a throwaway database is created and dropped); else skipped.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Workspace } from '../../src/models/Workspace.js';
import { Membership } from '../../src/models/Membership.js';
import { Assistant } from '../../src/models/Assistant.js';
import { KnowledgeBase } from '../../src/models/KnowledgeBase.js';
import { testConfig, silentLogger, allUp, INTERNAL_TOKEN } from '../fixtures/helpers.js';

const URI = process.env.TEST_MONGODB_URI;
const suite = URI ? describe : describe.skip;
const PASSWORD = 'correct-horse-battery';

suite('Phase 2: identity, workspaces, assistants and AI callbacks', () => {
  const app = createApp({
    config: testConfig({ RATE_LIMIT_MAX_REQUESTS: '10000' }),
    logger: silentLogger(),
    checks: allUp(),
  });
  const api = () => request(app);
  const bearer = (t) => ({ Authorization: `Bearer ${t}` });
  const ws = (id, path = '') => `/api/v1/workspaces/${id}${path}`;

  async function signUp(email) {
    const res = await api().post('/api/v1/auth/register').send({ name: 'Person', email, password: PASSWORD });
    expect(res.status).toBe(201);
    return { token: res.body.data.accessToken, cookie: res.headers['set-cookie'], user: res.body.data.user };
  }
  async function newWorkspace(person, name) {
    const res = await api().post('/api/v1/workspaces').set(bearer(person.token)).send({ name });
    expect(res.status).toBe(201);
    return res.body.data.id;
  }
  const newAssistant = (person, workspaceId, body) =>
    api().post(ws(workspaceId, '/assistants')).set(bearer(person.token)).send(body);

  let alice, bob, wsA, wsB, asA, asB;
  beforeAll(async () => {
    await mongoose.connect(URI, { dbName: `ragbot_test_${process.pid}_${Date.now()}` });
    for (const m of [User, Workspace, Membership, Assistant, KnowledgeBase]) await m.init();
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');
    wsA = await newWorkspace(alice, 'A');
    wsB = await newWorkspace(bob, 'B');
    asA = (await newAssistant(alice, wsA, { name: 'Support', mode: 'RAG_ONLY' })).body.data;
    asB = (await newAssistant(bob, wsB, { name: 'Sales', mode: 'RAG_ONLY' })).body.data;
  }, 30000);
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('accounts and sessions', () => {
    test('passwords and token hashes are never returned or stored in clear', async () => {
      const me = await api().get('/api/v1/auth/me').set(bearer(alice.token));
      expect(me.body.data.user).toEqual({
        id: alice.user.id,
        name: 'Person',
        email: 'alice@example.com',
      });
      const stored = await User.findById(alice.user.id).lean();
      expect(stored.passwordHash).not.toContain(PASSWORD);
      expect(alice.cookie[0]).toMatch(/HttpOnly/);
      expect(alice.cookie[0]).toMatch(/SameSite=Strict/);
      expect(JSON.stringify(stored.refreshTokens)).not.toContain(alice.cookie[0].split(/[=;]/)[1]);
    });

    test('duplicate email, weak password, unknown keys and injection are refused', async () => {
      const post = (body) => api().post('/api/v1/auth/register').send(body);
      const ok = { name: 'X', email: 'x@example.com', password: PASSWORD };
      expect((await post({ ...ok, email: 'ALICE@example.com' })).status).toBe(409);
      expect((await post({ ...ok, password: 'short' })).status).toBe(422);
      expect((await post({ ...ok, serviceMode: 'AGENTIC_RAG' })).status).toBe(422);
      const inj = await api()
        .post('/api/v1/auth/login')
        .send({ email: { $ne: null }, password: 'x' });
      expect(inj.status).toBe(400);
    });

    test('wrong password and unknown email look the same', async () => {
      const login = (email) => api().post('/api/v1/auth/login').send({ email, password: 'not-the-password' });
      const a = await login('alice@example.com');
      const b = await login('nobody@example.com');
      expect([a.status, b.status]).toEqual([401, 401]);
      expect(a.body.message).toBe(b.body.message);
    });

    test('refresh rotates; replaying a used token signs out every session; logout ends one', async () => {
      const carol = await signUp('carol@example.com');
      const refresh = (cookie) => api().post('/api/v1/auth/refresh').set('Cookie', cookie);
      const first = await refresh(carol.cookie);
      expect(first.status).toBe(200);
      const rotated = first.headers['set-cookie'];
      expect((await refresh(carol.cookie)).status).toBe(401); // replay
      expect((await refresh(rotated)).status).toBe(401); // and the successor was revoked with it

      const login = await api()
        .post('/api/v1/auth/login')
        .send({ email: 'carol@example.com', password: PASSWORD });
      await api().post('/api/v1/auth/logout').set('Cookie', login.headers['set-cookie']).expect(200);
      expect((await refresh(login.headers['set-cookie'])).status).toBe(401);
    });

    test('an access token is required, and a refresh token is not one', async () => {
      expect((await api().get('/api/v1/workspaces')).status).toBe(401);
      expect((await api().get('/api/v1/workspaces').set(bearer('nonsense'))).status).toBe(401);
      const refreshToken = alice.cookie[0].split(/[=;]/)[1];
      expect((await api().get('/api/v1/workspaces').set(bearer(refreshToken))).status).toBe(401);
    });
  });

  describe('tenant isolation', () => {
    test('a user sees only their own workspaces', async () => {
      const res = await api().get('/api/v1/workspaces').set(bearer(alice.token));
      expect(res.body.data.items.map((w) => w.id)).toEqual([wsA]);
    });

    test.each([
      ['get', () => ws(wsB)],
      ['get', () => ws(wsB, '/assistants')],
      ['get', () => ws(wsB, `/assistants/${asB.id}`)],
      ['get', () => ws(wsB, '/members')],
      ['get', () => ws(wsB, '/knowledge-bases')],
      ['patch', () => ws(wsB)],
    ])("%s on someone else's workspace is 404 (%#)", async (method, path) => {
      const res = await api()[method](path()).set(bearer(alice.token)).send({ name: 'taken' });
      expect(res.status).toBe(404);
    });

    test('ids from another workspace do not work inside your own', async () => {
      const own = (path) => api().get(ws(wsA, path)).set(bearer(alice.token));
      expect((await own(`/assistants/${asB.id}`)).status).toBe(404);
      expect((await own(`/knowledge-bases/${asB.knowledgeBaseId}`)).status).toBe(404);
      const res = await newAssistant(alice, wsA, {
        name: 'Steal',
        mode: 'RAG_ONLY',
        knowledgeBaseId: asB.knowledgeBaseId,
      });
      expect(res.status).toBe(404);
    });

    test('assistants of the same workspace can share a knowledge base', async () => {
      const res = await newAssistant(alice, wsA, {
        name: 'Second',
        mode: 'RAG_ONLY',
        knowledgeBaseId: asA.knowledgeBaseId,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.knowledgeBaseId).toBe(asA.knowledgeBaseId);
    });
  });

  describe('roles', () => {
    let dan;
    beforeAll(async () => {
      dan = await signUp('dan@example.com');
      await api()
        .post(ws(wsA, '/members'))
        .set(bearer(alice.token))
        .send({ email: 'dan@example.com', role: 'VIEWER' })
        .expect(201);
    });
    const setDan = (role) =>
      api()
        .patch(ws(wsA, `/members/${dan.user.id}`))
        .set(bearer(alice.token))
        .send({ role });

    test('a viewer can read but not change or list members', async () => {
      expect((await api().get(ws(wsA, '/assistants')).set(bearer(dan.token))).status).toBe(200);
      expect((await newAssistant(dan, wsA, { name: 'No', mode: 'RAG_ONLY' })).status).toBe(403);
      expect((await api().get(ws(wsA, '/members')).set(bearer(dan.token))).status).toBe(403);
    });

    test('an admin cannot create or remove owners, and the last owner cannot leave', async () => {
      await setDan('ADMIN').expect(200);
      expect(
        (
          await api()
            .patch(ws(wsA, `/members/${dan.user.id}`))
            .set(bearer(dan.token))
            .send({ role: 'OWNER' })
        ).status,
      ).toBe(403);
      expect(
        (
          await api()
            .delete(ws(wsA, `/members/${alice.user.id}`))
            .set(bearer(dan.token))
        ).status,
      ).toBe(403);
      expect(
        (
          await api()
            .delete(ws(wsA, `/members/${alice.user.id}`))
            .set(bearer(alice.token))
        ).status,
      ).toBe(409);
      expect((await api().get(ws(wsA)).set(bearer(alice.token))).body.data.role).toBe('OWNER');
    });

    test('a removed member loses access at once', async () => {
      await api()
        .delete(ws(wsA, `/members/${dan.user.id}`))
        .set(bearer(alice.token))
        .expect(200);
      expect((await api().get(ws(wsA)).set(bearer(dan.token))).status).toBe(404);
    });
  });

  describe('AI callbacks', () => {
    const headers = (workspaceId, a) => ({
      'X-Internal-Service-Token': INTERNAL_TOKEN,
      'X-Workspace-Id': workspaceId,
      'X-Assistant-Id': a.id,
      'X-Knowledge-Base-Id': a.knowledgeBaseId,
    });
    const entitlements = (workspaceId, a) =>
      api().get(`/internal/ai/workspaces/${workspaceId}/entitlements`).set(headers(workspaceId, a));
    const version = (workspaceId, a) =>
      api()
        .get(`/internal/ai/knowledge-bases/${a.knowledgeBaseId}/active-version`)
        .set(headers(workspaceId, a));
    const publish = (workspaceId, a, knowledgeVersion) =>
      api()
        .post('/internal/ai/knowledge-published')
        .set(headers(workspaceId, a))
        .send({ event: 'ingested', sourceId: 's1', knowledgeVersion });

    test('AGENTIC_RAG needs an operator grant; it cannot be self-assigned', async () => {
      const refused = await newAssistant(alice, wsA, { name: 'Agent', mode: 'AGENTIC_RAG' });
      expect(refused.status).toBe(403);
      expect(
        (await api().patch(ws(wsA)).set(bearer(alice.token)).send({ serviceMode: 'AGENTIC_RAG' })).status,
      ).toBe(422);
      expect((await entitlements(wsA, asA)).body).toEqual({ serviceMode: 'RAG_ONLY', enabled: true });

      await Workspace.updateOne({ _id: wsA }, { $set: { serviceMode: 'AGENTIC_RAG' } });
      const agent = (await newAssistant(alice, wsA, { name: 'Agent', mode: 'AGENTIC_RAG' })).body.data;
      expect((await entitlements(wsA, agent)).body).toEqual({ serviceMode: 'AGENTIC_RAG', enabled: true });
      expect((await entitlements(wsA, asA)).body.serviceMode).toBe('RAG_ONLY'); // that assistant is not agentic

      await api()
        .patch(ws(wsA, `/assistants/${agent.id}`))
        .set(bearer(alice.token))
        .send({ status: 'DISABLED' })
        .expect(200);
      expect((await entitlements(wsA, agent)).body.enabled).toBe(false);
    });

    test('the active version only moves forward', async () => {
      expect((await version(wsA, asA)).body).toEqual({ activeVersion: 0 });
      expect((await publish(wsA, asA, 3)).body).toEqual({ ok: true });
      await publish(wsA, asA, 2).expect(200); // late or repeated event
      await publish(wsA, asA, null).expect(200); // deletion
      expect((await version(wsA, asA)).body).toEqual({ activeVersion: 3 });
      expect((await version(wsB, asB)).body).toEqual({ activeVersion: 0 });
    });

    test('tenant headers that do not belong together are refused and change nothing', async () => {
      const mixes = [
        [wsA, asB],
        [wsB, asA],
        [wsA, { id: asA.id, knowledgeBaseId: asB.knowledgeBaseId }],
      ];
      for (const [w, a] of mixes) {
        expect((await publish(w, a, 99)).status).toBe(404);
        expect((await version(w, a)).status).toBe(404);
        expect((await entitlements(w, a)).status).toBe(404);
      }
      expect((await version(wsB, asB)).body).toEqual({ activeVersion: 0 });
      // path id differing from the header id
      expect(
        (await api().get(`/internal/ai/workspaces/${wsB}/entitlements`).set(headers(wsA, asA))).status,
      ).toBe(404);
    });

    test('authenticated callbacks are not rate limited; everything else still is', async () => {
      const small = createApp({
        config: testConfig({ RATE_LIMIT_MAX_REQUESTS: '2' }),
        logger: silentLogger(),
        checks: allUp(),
      });
      for (let i = 0; i < 5; i++)
        await request(small)
          .get(`/internal/ai/knowledge-bases/${asA.knowledgeBaseId}/active-version`)
          .set(headers(wsA, asA))
          .expect(200);
      const guess = () => request(small).post('/internal/ai/escalations').send({});
      await guess().expect(401);
      await guess().expect(401);
      await guess().expect(429);
    });
  });
});
