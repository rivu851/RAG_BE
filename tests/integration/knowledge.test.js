// Knowledge sources and chat against a real MongoDB (TEST_MONGODB_URI), with the AI service and object storage faked.
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { createStorage } from '../../src/integrations/storage/storage.client.js';
import { createS3Client } from '../../src/config/storage.js';
import { AiError, AiUnavailableError } from '../../src/integrations/ai/ai.errors.js';
import { testConfig, silentLogger, allUp, INTERNAL_TOKEN } from '../fixtures/helpers.js';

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

suite('knowledge sources and chat', () => {
  const config = testConfig({
    RATE_LIMIT_MAX_REQUESTS: '10000',
    S3_BUCKET_NAME: 'bucket',
    S3_ACCESS_KEY: 'key',
    S3_SECRET_KEY: 'secret',
    S3_REGION: 'eu-west-1',
  });
  const uploaded = new Map();
  const s3 = createS3Client(config);
  s3.send = async (command) => {
    const { Key } = command.input;
    if (command.constructor.name === 'DeleteObjectCommand') return uploaded.delete(Key);
    if (!uploaded.has(Key)) throw Object.assign(new Error('missing'), { name: 'NotFound' });
    return { ContentLength: uploaded.get(Key) };
  };
  const ai = fakeAi();
  const app = createApp({
    config,
    logger: silentLogger(),
    checks: allUp(),
    aiClient: ai,
    storage: createStorage({ s3, bucket: 'bucket' }),
  });
  const api = () => request(app);

  async function setUp(email) {
    const reg = await api()
      .post('/api/v1/auth/register')
      .send({ name: 'P', email, password: 'correct-horse-battery' });
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    const ws = (await api().post('/api/v1/workspaces').set(auth).send({ name: 'W' })).body.data.id;
    const assistant = (
      await api().post(`/api/v1/workspaces/${ws}/assistants`).set(auth).send({ name: 'A', mode: 'RAG_ONLY' })
    ).body.data;
    return { auth, ws, assistant, base: `/api/v1/workspaces/${ws}/assistants/${assistant.id}` };
  }

  let a, b;
  beforeAll(async () => {
    await mongoose.connect(URI, { dbName: `ragbot_kn_${process.pid}_${Date.now()}` });
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    a = await setUp('a@example.com');
    b = await setUp('b@example.com');
  }, 30000);
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(() => {
    ai.fail = null;
    ai.calls.length = 0;
  });

  const add = (who, body) => api().post(`${who.base}/sources`).set(who.auth).send(body);
  const addText = (who) => add(who, { type: 'raw_text', name: 'Returns', text: 'Return within 45 days.' });
  const read = (who, id) => api().get(`${who.base}/sources/${id}`).set(who.auth);
  const report = (jobId, status, detail) =>
    api()
      .post(`/internal/ai/jobs/${jobId}/status`)
      .set('X-Internal-Service-Token', INTERNAL_TOKEN)
      .send({ status, detail });

  test('text is submitted with the trusted tenant ids and finishes through the job callback', async () => {
    const res = await addText(a);
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('QUEUED');
    const [call] = ai.of('ingestionJobCreate');
    expect(String(call.tenant.workspaceId)).toBe(a.ws);
    expect(String(call.tenant.assistantId)).toBe(a.assistant.id);
    expect(String(call.tenant.knowledgeBaseId)).toBe(a.assistant.knowledgeBaseId);
    expect(call.body.spec).toEqual({
      sourceType: 'raw_text',
      name: 'Returns',
      text: 'Return within 45 days.',
    });
    const [jobId] = [...ai.jobs.keys()].slice(-1);
    expect((await report(jobId, 'SUCCEEDED')).body).toEqual({ ok: true });
    expect((await read(a, res.body.data.id)).body.data.status).toBe('READY');
    expect((await report(hex(), 'SUCCEEDED')).status).toBe(404);
  });

  test('a missed callback is caught up when the source is read', async () => {
    const id = (await addText(a)).body.data.id;
    const job = [...ai.jobs.values()].pop();
    job.status = 'FAILED';
    job.error = 'No readable text';
    expect((await read(a, id)).body.data).toMatchObject({ status: 'FAILED', error: 'No readable text' });
    const retry = await api().post(`${a.base}/sources/${id}/sync`).set(a.auth);
    expect(retry.status).toBe(202);
    const call = ai.of('ingestionJobCreate').pop();
    expect(call.body).toMatchObject({ sourceId: job.sourceId, force: true });
  });

  test('a file gets an upload URL without a checksum, and is processed only after the upload', async () => {
    const file = { type: 'file', filename: 'p.pdf', contentType: 'application/pdf', sizeBytes: 100 };
    const res = await add(a, file);
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('PENDING_UPLOAD');
    expect(res.body.data.upload.url).not.toMatch(/checksum/i);
    expect(ai.of('ingestionJobCreate')).toHaveLength(0);
    const sync = () => api().post(`${a.base}/sources/${res.body.data.id}/sync`).set(a.auth);
    expect((await sync()).status).toBe(422);
    const key = decodeURIComponent(new URL(res.body.data.upload.url).pathname).replace(/^\/(bucket\/)?/, '');
    expect(key.startsWith(`tenants/${a.ws}/knowledge/`)).toBe(true);
    uploaded.set(key, 100);
    expect((await sync()).status).toBe(202);
    expect(ai.of('ingestionJobCreate')[0].body.spec.file.storageKey).toBe(key);
    expect((await sync()).status).toBe(409); // already queued
  });

  test('unsupported files and non-web URLs are refused', async () => {
    const csv = { type: 'file', filename: 'p.csv', contentType: 'text/csv', sizeBytes: 10 };
    expect((await add(a, csv)).status).toBe(422);
    expect((await add(a, { type: 'website_url', url: 'file:///etc/passwd' })).status).toBe(422);
  });

  test('delete waits for processing, then removes the indexed content before the record', async () => {
    const id = (await addText(a)).body.data.id;
    const remove = () => api().delete(`${a.base}/sources/${id}`).set(a.auth);
    expect((await remove()).status).toBe(409);
    const job = [...ai.jobs.values()].pop();
    await report(job.jobId, 'SUCCEEDED');
    ai.fail = new AiUnavailableError();
    expect((await remove()).status).toBe(503);
    expect((await read(a, id)).body.data.status).toBe('READY');
    ai.fail = new AiError(404, 'NOT_FOUND', 'gone', { upstreamStatus: 404 });
    expect((await remove()).status).toBe(200);
    expect((await read(a, id)).status).toBe(404);
  });

  test('a failed submission is recorded and reported', async () => {
    ai.fail = new AiUnavailableError();
    expect((await addText(a)).status).toBe(503);
    ai.fail = null;
    const list = await api().get(`${a.base}/sources`).set(a.auth);
    expect(list.body.data.items[0].status).toBe('FAILED');
  });

  test('chat answers, keeps history and hides server details', async () => {
    const ask = (body) => api().post(`${a.base}/conversations/messages`).set(a.auth).send(body);
    const first = await ask({ message: 'How long to return?' });
    expect(first.status).toBe(200);
    expect(first.body.data.answer).toBe('Within 45 days [1].');
    expect(first.body.data.model).toBeUndefined();
    const { conversationId } = first.body.data;
    expect((await ask({ message: 'And then?', conversationId })).status).toBe(200);
    expect(ai.of('ragQuery')[1].body.history).toEqual([
      { role: 'user', content: 'How long to return?' },
      { role: 'assistant', content: 'Within 45 days [1].' },
    ]);
    const saved = await api().get(`${a.base}/conversations/${conversationId}/messages`).set(a.auth);
    expect(saved.body.data.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  test('a failed question saves nothing', async () => {
    const count = () => mongoose.models.Message.countDocuments();
    const before = await count();
    ai.fail = new AiUnavailableError();
    const res = await api().post(`${a.base}/conversations/messages`).set(a.auth).send({ message: 'Hi' });
    expect(res.status).toBe(503);
    expect(await count()).toBe(before);
  });

  test('a streamed answer is relayed and saved', async () => {
    const res = await api()
      .post(`${a.base}/conversations/messages/stream`)
      .set(a.auth)
      .send({ message: 'Hi' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/event-stream/);
    expect(res.text).toMatch(/event: token/);
    const final = JSON.parse(res.text.split('event: final\ndata: ')[1].split('\n')[0]);
    expect(final.conversationId).toBeTruthy();
    const saved = await api().get(`${a.base}/conversations/${final.conversationId}/messages`).set(a.auth);
    expect(saved.body.data.messages).toHaveLength(2);
  });

  test('a conversation can be renamed and deleted with its messages', async () => {
    const ask = (message) => api().post(`${a.base}/conversations/messages`).set(a.auth).send({ message });
    const older = (await ask('First')).body.data.conversationId;
    const newer = (await ask('Second')).body.data.conversationId;
    const url = `${a.base}/conversations/${older}`;

    expect((await api().patch(url).set(a.auth).send({ title: '  ' })).status).toBe(422);
    const renamed = await api().patch(url).set(a.auth).send({ title: ' Returns ' });
    expect(renamed.body.data.title).toBe('Returns');
    const list = await api().get(`${a.base}/conversations`).set(a.auth);
    // renaming does not move it above the newer chat
    expect(list.body.data.items.map((c) => c.id).slice(0, 2)).toEqual([newer, older]);

    expect((await api().delete(url).set(a.auth)).status).toBe(200);
    expect((await api().get(`${url}/messages`).set(a.auth)).status).toBe(404);
    expect(await mongoose.models.Message.countDocuments({ conversationId: older })).toBe(0);
    expect(await mongoose.models.Message.countDocuments({ conversationId: newer })).toBe(2);
  });

  test("another workspace's assistant, sources and conversations are out of reach", async () => {
    const source = (await addText(a)).body.data.id;
    const chat = await api().post(`${a.base}/conversations/messages`).set(a.auth).send({ message: 'Hi' });
    const { conversationId } = chat.body.data;
    ai.calls.length = 0;
    // their ids inside my workspace, and their workspace itself
    const mine = `/api/v1/workspaces/${b.ws}/assistants/${a.assistant.id}`;
    for (const res of [
      await api().get(`${mine}/sources`).set(b.auth),
      await api().get(`${a.base}/sources`).set(b.auth),
      await api().get(`${b.base}/sources/${source}`).set(b.auth),
      await api().delete(`${b.base}/sources/${source}`).set(b.auth),
      await api().post(`${mine}/conversations/messages`).set(b.auth).send({ message: 'Hi' }),
      await api().get(`${b.base}/conversations/${conversationId}/messages`).set(b.auth),
      await api().post(`${b.base}/conversations/messages`).set(b.auth).send({ message: 'x', conversationId }),
      await api().patch(`${b.base}/conversations/${conversationId}`).set(b.auth).send({ title: 'x' }),
      await api().delete(`${b.base}/conversations/${conversationId}`).set(b.auth),
    ])
      expect(res.status).toBe(404);
    expect(ai.calls).toHaveLength(0);
  });
});
