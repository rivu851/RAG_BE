import { Readable } from 'node:stream';
import { Writable } from 'node:stream';
import { loadEnv } from '../../src/config/env.js';
import { createLogger } from '../../src/config/logger.js';

export const STRONG_A = 'a'.repeat(16) + 'B'.repeat(16) + '1234567890';
export const STRONG_B = 'z'.repeat(16) + 'Y'.repeat(16) + '0987654321';
export const INTERNAL_TOKEN = 'internal-token-' + 'q'.repeat(24) + 'XYZ789';
export const WS = '65a000000000000000000001';
export const WS2 = '65a000000000000000000002';
export const ASSISTANT = '65a000000000000000000011';
export const KB = '65a000000000000000000021';

export const baseEnv = (overrides = {}) => ({
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: STRONG_A,
  JWT_REFRESH_SECRET: STRONG_B,
  INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  AI_SERVICE_BASE_URL: 'http://ai.test:8000',
  CORS_ORIGINS: 'http://localhost:3000',
  ...overrides,
});
export const testConfig = (overrides = {}) => loadEnv(baseEnv(overrides));

export const prodEnv = (overrides = {}) => ({
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb+srv://user:pw@cluster.example.mongodb.net/?retryWrites=true',
  REDIS_URL: 'rediss://redis.example.com:6380/0',
  JWT_ACCESS_SECRET: STRONG_A,
  JWT_REFRESH_SECRET: STRONG_B,
  INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
  AI_SERVICE_BASE_URL: 'https://ai.example.com',
  S3_BUCKET_NAME: 'b',
  S3_ACCESS_KEY: 'ak',
  S3_SECRET_KEY: 'sk',
  S3_REGION: 'eu-west-1',
  FRONTEND_URL: 'https://app.example.com',
  CORS_ORIGINS: 'https://app.example.com',
  ...overrides,
});

export const silentLogger = () => createLogger({ level: 'silent' });
/** Logger that captures every line as a string for leak assertions. */
export function capturingLogger(level = 'trace') {
  const lines = [];
  const dest = new Writable({
    write(chunk, _e, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { logger: createLogger({ level, destination: dest }), lines, text: () => lines.join('') };
}

export const up = () => ({ status: 'up' });
export const allUp = () => ({
  mongodb: async () => up(),
  redis: async () => up(),
  ai: async () => up(),
  storage: async () => up(),
});

/** Minimal in-memory mongoose-model double: enough matching logic to prove tenant filters actually isolate data. */
export function createFakeModel(initial = []) {
  const docs = initial.map((d) => ({ ...d }));
  const calls = [];
  const str = (v) =>
    v &&
    typeof v === 'object' &&
    typeof v.toString === 'function' &&
    !Array.isArray(v) &&
    v.constructor?.name === 'ObjectId'
      ? v.toString()
      : v;
  const eq = (a, b) => String(str(a)) === String(str(b));
  function matchValue(actual, cond) {
    if (
      cond &&
      typeof cond === 'object' &&
      !Array.isArray(cond) &&
      cond.constructor?.name !== 'ObjectId' &&
      Object.keys(cond).some((k) => k.startsWith('$'))
    ) {
      return Object.entries(cond).every(([op, v]) => {
        if (op === '$in') return v.some((x) => eq(x, actual));
        if (op === '$nin') return !v.some((x) => eq(x, actual));
        if (op === '$ne') return !eq(actual, v);
        if (op === '$eq') return eq(actual, v);
        if (op === '$exists') return (actual !== undefined) === v;
        if (op === '$gt') return actual > v;
        if (op === '$gte') return actual >= v;
        if (op === '$lt') return actual < v;
        if (op === '$lte') return actual <= v;
        throw new Error(`fake model: unsupported operator ${op}`);
      });
    }
    return eq(actual, cond);
  }
  function match(doc, filter) {
    return Object.entries(filter).every(([k, v]) => {
      if (k === '$and') return v.every((f) => match(doc, f));
      if (k === '$or') return v.some((f) => match(doc, f));
      if (k === '$nor') return !v.some((f) => match(doc, f));
      return matchValue(doc[k], v);
    });
  }
  const chain = (get) => {
    const q = {
      limit: () => q,
      skip: () => q,
      sort: () => q,
      select: () => q,
      lean: () => Promise.resolve(get()),
      then: (res, rej) => Promise.resolve(get()).then(res, rej),
    };
    return q;
  };
  const model = {
    docs,
    calls,
    find(filter) {
      calls.push(['find', filter]);
      return chain(() => docs.filter((d) => match(d, filter)));
    },
    findOne(filter) {
      calls.push(['findOne', filter]);
      return chain(() => docs.find((d) => match(d, filter)) ?? null);
    },
    countDocuments(filter) {
      calls.push(['count', filter]);
      return Promise.resolve(docs.filter((d) => match(d, filter)).length);
    },
    findOneAndUpdate(filter, update, opts) {
      calls.push(['findOneAndUpdate', filter, update, opts]);
      return chain(() => {
        const d = docs.find((x) => match(x, filter));
        if (!d) return null;
        Object.assign(d, update.$set ?? {});
        return d;
      });
    },
    async create(doc) {
      calls.push(['create', doc]);
      const d = { _id: `id${docs.length + 1}`, ...doc };
      docs.push(d);
      return { toObject: () => d };
    },
    async deleteOne(filter) {
      calls.push(['deleteOne', filter]);
      const i = docs.findIndex((d) => match(d, filter));
      if (i >= 0) docs.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
    aggregate(pipeline) {
      calls.push(['aggregate', pipeline]);
      return Promise.resolve(docs.filter((d) => match(d, pipeline[0].$match)));
    },
  };
  return model;
}

export const sseStream = (chunks) => Readable.from(chunks.map((c) => Buffer.from(c)));
