import { jest } from '@jest/globals';
import {
  buildObjectKey,
  assertTenantKey,
  assertAllowedFile,
  sanitizeFilename,
  tenantPrefix,
  sanitizeMetadata,
} from '../../src/integrations/storage/objectKeys.js';
import { createStorage, MAX_PRESIGN_SECONDS } from '../../src/integrations/storage/storage.client.js';
import { createShutdown } from '../../src/lifecycle.js';
import { WS, WS2 } from '../fixtures/helpers.js';

describe('object keys', () => {
  test('keys are tenant-prefixed and filename-sanitized', () => {
    const key = buildObjectKey({ workspaceId: WS, category: 'knowledge', filename: '../../etc/pass wd.pdf' });
    expect(key.startsWith(`tenants/${WS}/knowledge/`)).toBe(true);
    expect(key).not.toMatch(/\.\.|\s/);
    expect(assertTenantKey(key, WS)).toBe(key);
    expect(tenantPrefix(WS)).toBe(`tenants/${WS}/`);
  });
  test('cross-tenant access is rejected', () => {
    const key = buildObjectKey({ workspaceId: WS, category: 'knowledge', filename: 'a.pdf' });
    expect(() => assertTenantKey(key, WS2)).toThrow(expect.objectContaining({ code: 'UNSAFE_OBJECT_KEY' }));
  });
  test.each([
    `tenants/${WS}/../${WS2}/knowledge/x.pdf`,
    `tenants/${WS}/knowledge/../../${WS2}/x`,
    `/tenants/${WS}/knowledge/x`,
    `tenants//${WS}/knowledge/x`,
    `tenants/${WS}/knowledge/%2e%2e/x`,
    `tenants/${WS}/knowledge/a\\b`,
    `tenants/${WS}/knowledge/a\u0000b`,
    `tenants/${WS}/secrets/x`,
    `other/${WS}/knowledge/x`,
    `tenants/${WS}/knowledge/./x`,
    '',
    `tenants/${WS}/knowledge/%2fx`,
  ])('rejects unsafe key %j', (key) => {
    expect(() => assertTenantKey(key, WS)).toThrow(expect.objectContaining({ code: 'UNSAFE_OBJECT_KEY' }));
  });
  test('filenames and metadata are sanitized; content types are allow-listed and must match the extension', () => {
    expect(sanitizeFilename('a/b\\c d.pdf')).not.toMatch(/[\\/ ]/);
    expect(() => assertAllowedFile({ contentType: 'application/x-msdownload', filename: 'a.exe' })).toThrow();
    expect(() => assertAllowedFile({ contentType: 'application/pdf', filename: 'a.exe' })).toThrow();
    expect(() => assertAllowedFile({ contentType: 'application/pdf', filename: 'a.pdf' })).not.toThrow();
    const meta = sanitizeMetadata({ 'Original Name': 'x\ny', ok: 'v' });
    expect(JSON.stringify(meta)).not.toMatch(/\n/);
  });
});

describe('storage client (mock S3)', () => {
  const mk = (extra = {}) => {
    const s3 = { send: jest.fn(async () => ({})) };
    const presign = jest.fn(
      async (_s3, cmd, opts) => `https://s3.test/${cmd.input.Key}?exp=${opts.expiresIn}`,
    );
    return {
      s3,
      presign,
      storage: createStorage({ s3, bucket: 'b', presign, maxUploadBytes: 1000, ...extra }),
    };
  };
  test('presigned upload generates a tenant-scoped key and enforces type, size and a bounded expiry', async () => {
    const { storage, presign } = mk();
    const r = await storage.presignUpload({
      workspaceId: WS,
      filename: '../../a.pdf',
      contentType: 'application/pdf',
      sizeBytes: 10,
      expiresInSeconds: 99999,
    });
    expect(r.key.startsWith(`tenants/${WS}/knowledge/`)).toBe(true);
    expect(r.key).not.toContain('..');
    expect(r.url).toContain(r.key);
    expect(r.expiresInSeconds).toBe(MAX_PRESIGN_SECONDS);
    expect(presign.mock.calls[0][2].expiresIn).toBe(MAX_PRESIGN_SECONDS);
    expect(() => assertTenantKey(r.key, WS2)).toThrow();
    await expect(
      storage.presignUpload({
        workspaceId: WS,
        filename: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: 5000,
      }),
    ).rejects.toBeDefined();
    await expect(
      storage.presignUpload({ workspaceId: WS, filename: 'a.pdf', contentType: 'text/x-evil', sizeBytes: 1 }),
    ).rejects.toBeDefined();
    await expect(
      storage.presignUpload({
        workspaceId: WS,
        filename: 'a.exe',
        contentType: 'application/pdf',
        sizeBytes: 1,
      }),
    ).rejects.toBeDefined();
    await expect(
      storage.presignUpload({
        workspaceId: WS,
        category: 'public',
        filename: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1,
      }),
    ).rejects.toBeDefined();
  });
  test('download/head/remove enforce tenant ownership before touching S3', async () => {
    const { storage, s3, presign } = mk();
    const key = buildObjectKey({ workspaceId: WS, category: 'exports', filename: 'a.csv' });
    await expect(storage.presignDownload({ workspaceId: WS2, key })).rejects.toMatchObject({
      code: 'UNSAFE_OBJECT_KEY',
    });
    await expect(storage.head({ workspaceId: WS2, key })).rejects.toBeDefined();
    await expect(storage.remove({ workspaceId: WS2, key })).rejects.toBeDefined();
    expect(s3.send).not.toHaveBeenCalled();
    expect(presign).not.toHaveBeenCalled();
    await storage.presignDownload({ workspaceId: WS, key });
    expect(presign).toHaveBeenCalledTimes(1);
  });
  test('health: not_configured without a client (never "up"), up/down with one', async () => {
    expect((await createStorage({ s3: null, bucket: null }).health()).status).toBe('not_configured');
    expect((await mk().storage.health()).status).toBe('up');
    const bad = createStorage({
      s3: {
        send: async () => {
          throw new Error('AccessDenied key=SECRET');
        },
      },
      bucket: 'b',
    });
    const h = await bad.health();
    expect(h.status).toBe('down');
    expect(JSON.stringify(h)).not.toContain('SECRET');
  });
});

describe('graceful shutdown', () => {
  test('closes the server then dependencies in order, exactly once, and exits 0', async () => {
    const order = [];
    const server = {
      listening: true,
      close: (cb) => {
        order.push('http');
        cb();
      },
      closeIdleConnections: () => {},
    };
    const exit = jest.fn();
    const shutdown = createShutdown({
      server,
      exit,
      closers: [
        { name: 'queues', close: async () => order.push('queues') },
        { name: 'redis', close: async () => order.push('redis') },
        { name: 'mongodb', close: async () => order.push('mongodb') },
      ],
    });
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(order).toEqual(['http', 'queues', 'redis', 'mongodb']);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });
  test('a failing closer does not stop the others and yields exit code 1', async () => {
    const order = [];
    const exit = jest.fn();
    const shutdown = createShutdown({
      server: { listening: false },
      exit,
      closers: [
        {
          name: 'a',
          close: async () => {
            throw new Error('boom');
          },
        },
        { name: 'b', close: async () => order.push('b') },
      ],
    });
    await shutdown('SIGTERM');
    expect(order).toEqual(['b']);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
