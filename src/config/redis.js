import { Redis } from 'ioredis';

/**
 * ioredis manager. BullMQ needs `maxRetriesPerRequest: null` on the connections used by Workers/Queues, so those are created
 * separately from the general-purpose (health/cache) connection.
 */
export function createRedisManager(config, logger) {
  const connections = new Set();

  function make({ forBullMQ = false, name = 'general' } = {}) {
    if (!config.redis.url) return null;
    const client = new Redis(config.redis.url, {
      lazyConnect: true,
      connectTimeout: config.redis.connectTimeoutMs,
      maxRetriesPerRequest: forBullMQ ? null : 2,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 200, 3000),
      connectionName: `${config.appName}:${name}`,
    });
    client.on('error', (err) =>
      logger.error(
        { event: 'redis_error', connection: name, errorName: err?.name, errorCode: err?.code },
        'Redis error',
      ),
    );
    client.on('ready', () => logger.info({ event: 'redis_ready', connection: name }, 'Redis ready'));
    client.on('close', () =>
      logger.warn({ event: 'redis_closed', connection: name }, 'Redis connection closed'),
    );
    connections.add(client);
    return client;
  }

  let general = null;
  return {
    isConfigured: () => Boolean(config.redis.url),
    /** Shared general-purpose connection (connected on first use via connect()). */
    client() {
      if (!general) general = make({ name: 'general' });
      return general;
    },
    /** New dedicated connection for BullMQ (caller owns it only via manager.closeAll()). */
    createBullConnection(name) {
      return make({ forBullMQ: true, name });
    },
    async connect() {
      const c = this.client();
      if (!c) throw new Error('REDIS_URL is not configured');
      if (c.status === 'wait' || c.status === 'end') await c.connect();
      return c;
    },
    async health({ timeoutMs = 2000 } = {}) {
      if (!config.redis.url) return { status: 'not_configured' };
      try {
        const c = this.client();
        if (c.status === 'wait') await c.connect();
        const pong = await Promise.race([
          c.ping(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs).unref()),
        ]);
        return { status: pong === 'PONG' ? 'up' : 'down' };
      } catch {
        return { status: 'down' };
      }
    },
    async closeAll() {
      await Promise.allSettled(
        [...connections].map((c) =>
          c.status === 'end' ? Promise.resolve() : c.quit().catch(() => c.disconnect()),
        ),
      );
      connections.clear();
      general = null;
    },
  };
}
