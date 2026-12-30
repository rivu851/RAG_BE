// The website widget against a real MongoDB (TEST_MONGODB_URI), with the AI service faked.
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { AiUnavailableError } from '../../src/integrations/ai/ai.errors.js';
import { testConfig, silentLogger, allUp } from '../fixtures/helpers.js';

const URI = process.env.TEST_MONGODB_URI;
const suite = URI ? describe : describe.skip;
const hex = () => new mongoose.Types.ObjectId().toString();

function fakeAi() {
  const calls = [];
  const jobs = new Map();
  const ai = {
    calls,
    jobs,
    fail: null,
    finalAnswer: {
      answer: 'Within 45 days [1].',
      status: 'answered',
      citations: [{ index: 1 }],
      knowledgeVersion: 1,
    },
    of: (key) => calls.filter((c) => c.key === key),
    async request(key, opts) {
      calls.push({ key, ...opts });
      if (ai.fail) throw ai.fail;
      if (key === 'ingestionJobCreate') {
        const job = { jobId: hex(), sourceId: opts.body.sourceId ?? hex(), status: 'QUEUED' };
        jobs.set(job.jobId, job);
        return { data: { ...job } };
      }
      if (key === 'ingestionJobGet') return { data: jobs.get(opts.params.jobId) };
      if (key === 'ragQuery') return { data: { ...ai.finalAnswer, latencyMs: 1, model: 'secret-model' } };
      return { data: {} };
    },
    async stream(key, opts) {
      calls.push({ key, ...opts });
      return {
        events: (async function* () {
          yield { event: 'token', data: { text: 'Within ' } };
          yield { event: 'final', data: ai.finalAnswer };
        })(),
      };
    },
  };
  return ai;
}

suite('website widget', () => {
  const config = testConfig({ RATE_LIMIT_MAX_REQUESTS: '10000' });
  const ai = fakeAi();
  ai.finalAnswer = {
    answer: 'Within 45 days [1].',
    status: 'answered',
    citations: [
      { index: 1, title: 'Returns', sourceUrl: 'https://shop.example/returns', snippet: 'private' },
    ],
    confidence: 0.9,
    knowledgeVersion: 1,
  };
  const build = (widgetLimits) =>
    createApp({ config, logger: silentLogger(), checks: allUp(), aiClient: ai, widgetLimits });
  const app = build();
  const api = () => request(app);
  const visitor = '1b671a64-40d5-491e-99b0-da01ff1f3341';
  const other = '6fa459ea-ee8a-4ca4-894e-db77e160355e';
  const settings = {
    enabled: true,
    domains: ['shop.example', 'https://shop.example/contact', 'http://localhost:4000'],
    title: 'Ask us',
    greeting: 'Hello',
    color: 'violet',
    contact: 'help@shop.example',
  };

  let owner;
  const save = (changes) =>
    api()
      .put(`${owner.base}/widget`)
      .set(owner.auth)
      .send({ ...settings, ...changes });
  const ask = (key, body, agent = api()) =>
    agent.post(`/api/v1/widget/${key}/messages`).send({ message: 'Hi', visitorId: visitor, ...body });
  const final = (res) => JSON.parse(res.text.split('event: final\ndata: ')[1].split('\n')[0]);

  beforeAll(async () => {
    await mongoose.connect(URI, { dbName: `ragbot_wg_${process.pid}_${Date.now()}` });
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    const reg = await api()
      .post('/api/v1/auth/register')
      .send({ name: 'P', email: 'w@example.com', password: 'correct-horse-battery' });
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    const ws = (await api().post('/api/v1/workspaces').set(auth).send({ name: 'W' })).body.data.id;
    const assistant = (
      await api().post(`/api/v1/workspaces/${ws}/assistants`).set(auth).send({ name: 'A', mode: 'RAG_ONLY' })
    ).body.data;
    owner = { auth, ws, assistant, base: `/api/v1/workspaces/${ws}/assistants/${assistant.id}` };
  }, 30000);
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(() => {
    ai.fail = null;
    ai.calls.length = 0;
  });

  test('settings start as defaults, and addresses are reduced to origins', async () => {
    const first = await api().get(`${owner.base}/widget`).set(owner.auth);
    expect(first.body.data).toMatchObject({ publicKey: null, enabled: false, title: 'A' });
    const saved = await save();
    expect(saved.body.data.domains).toEqual(['https://shop.example', 'http://localhost:4000']);
    expect(saved.body.data.publicKey).toMatch(/^[\w-]{22}$/);
    // the key stays the same, so the snippet on the business's site keeps working
    expect((await save()).body.data.publicKey).toBe(saved.body.data.publicKey);
  });

  test('addresses that could break the security header are refused', async () => {
    for (const domain of ['http://shop.example', 'a.example; script-src *', '*.example.com', 'javascript:x'])
      expect((await save({ domains: [domain] })).status).toBe(422);
    expect((await save({ contact: 'javascript:alert(1)' })).status).toBe(422);
  });

  test('a visitor gets answers without signing in and without the stored text', async () => {
    const key = (await save()).body.data.publicKey;
    const shown = await api().get(`/api/v1/widget/${key}`);
    expect(shown.body.data).toMatchObject({ title: 'Ask us', color: 'violet' });

    const res = await ask(key);
    expect(res.status).toBe(200);
    const answer = final(res);
    expect(answer.citations).toEqual([
      { index: 1, title: 'Returns', sourceUrl: 'https://shop.example/returns' },
    ]);
    expect(res.text).not.toMatch(/private|confidence/);

    const { conversationId } = answer;
    expect((await ask(key, { conversationId })).status).toBe(200);
    expect(ai.of('ragQueryStream')[1].body.history).toHaveLength(2);
    // another browser cannot continue it, and it is not listed among the test chats
    expect((await ask(key, { conversationId, visitorId: other })).status).toBe(404);
    const tests = await api().get(`${owner.base}/conversations`).set(owner.auth);
    expect(tests.body.data.items).toHaveLength(0);
  });

  test('a switched-off widget, assistant or unknown key answers nothing', async () => {
    const key = (await save()).body.data.publicKey;
    await save({ enabled: false });
    expect((await ask(key)).status).toBe(404);
    expect((await api().get(`/api/v1/widget/${key}`)).status).toBe(404);
    await save();
    const set = (status) =>
      api()
        .patch(`/api/v1/workspaces/${owner.ws}/assistants/${owner.assistant.id}`)
        .set(owner.auth)
        .send({ status });
    await set('DISABLED');
    expect((await ask(key)).status).toBe(404);
    await set('ACTIVE');
    expect((await ask('x'.repeat(22))).status).toBe(404);
    expect((await api().put(`${owner.base}/widget`).send(settings)).status).toBe(401);
    expect(ai.calls).toHaveLength(0);
  });

  test('questions are capped for one visitor', async () => {
    const key = (await save()).body.data.publicKey;
    const small = request(
      build({ visitor: { windowMs: 60000, max: 2 }, widget: { windowMs: 60000, max: 9 } }),
    );
    expect((await ask(key, {}, small)).status).toBe(200);
    expect((await ask(key, {}, small)).status).toBe(200);
    expect((await ask(key, {}, small)).status).toBe(429);
    expect(ai.of('ragQueryStream')).toHaveLength(2);
  });

  test('a failed question saves nothing', async () => {
    const key = (await save()).body.data.publicKey;
    const count = () => mongoose.models.Message.countDocuments();
    const before = await count();
    ai.fail = new AiUnavailableError();
    ai.stream = async () => {
      throw ai.fail;
    };
    expect((await ask(key)).status).toBe(503);
    expect(await count()).toBe(before);
  });
});
