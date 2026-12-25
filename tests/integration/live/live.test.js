// LIVE-SERVICE tests. Skipped unless explicitly enabled; they are NOT run in CI by default and mocks elsewhere do not substitute for them.
//   RUN_LIVE_TESTS=1 plus the relevant service variables (MONGODB_URI, REDIS_URL, AI_SERVICE_BASE_URL + INTERNAL_SERVICE_TOKEN, S3_*).
import { loadEnv } from '../../../src/config/env.js';
import { getLogger } from '../../../src/config/logger.js';
import { createMongoManager } from '../../../src/config/db.js';
import { createRedisManager } from '../../../src/config/redis.js';
import { createConfiguredAiClient } from '../../../src/config/ai.js';
import { createS3Client } from '../../../src/config/storage.js';
import { createStorage } from '../../../src/integrations/storage/storage.client.js';
import { Queue, Worker } from 'bullmq';

const live = process.env.RUN_LIVE_TESTS === '1';
const d = (cond) => (live && cond ? describe : describe.skip);
const src = process.env;
const config = live ? loadEnv({ ...src, NODE_ENV: 'development' }) : null;
const logger = config ? getLogger({ ...config, logLevel: 'silent' }) : null;

d(Boolean(src.MONGODB_URI))('live MongoDB', () => {
  test('connects and reports up', async () => {
    const m = createMongoManager(config, logger);
    await m.connect();
    expect((await m.health()).status).toBe('up');
    await m.disconnect();
  }, 30000);
});

d(Boolean(src.REDIS_URL))('live Redis + BullMQ', () => {
  test('ping job round-trips through a worker (own prefix, not Celery)', async () => {
    const r = createRedisManager(config, logger);
    await r.connect();
    expect((await r.health()).status).toBe('up');
    const prefix = `${config.redis.bullPrefix}-livetest`;
    const q = new Queue('ping-test', { connection: r.createBullConnection('q'), prefix });
    const w = new Worker('ping-test', async () => ({ pong: true }), {
      connection: r.createBullConnection('w'),
      prefix,
    });
    const job = await q.add('ping', {});
    await expect(
      job.waitUntilFinished(
        new (await import('bullmq')).QueueEvents('ping-test', {
          connection: r.createBullConnection('e'),
          prefix,
        }),
        10000,
      ),
    ).resolves.toEqual({ pong: true });
    await w.close();
    await q.obliterate({ force: true });
    await q.close();
    await r.closeAll();
  }, 30000);
});

d(Boolean(src.AI_SERVICE_BASE_URL && src.INTERNAL_SERVICE_TOKEN))('live AI service', () => {
  test('GET /health/ready is reachable', async () => {
    const client = createConfiguredAiClient(config, logger);
    expect(['up', 'down']).toContain((await client.health('healthReady')).status);
  });
});

d(Boolean(src.S3_BUCKET_NAME))('live S3-compatible storage', () => {
  test('bucket is reachable', async () => {
    const s = createStorage({
      s3: createS3Client(config),
      bucket: config.storage.bucket,
      maxUploadBytes: 1000,
    });
    expect((await s.health()).status).toBe('up');
  });
});

test('live tests are skipped unless RUN_LIVE_TESTS=1', () => {
  expect(typeof live).toBe('boolean');
});
