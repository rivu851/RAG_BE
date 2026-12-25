import mongoose from 'mongoose';

/**
 * Mongoose connection manager. One instance per process; created in server.js and passed down (no hidden globals in business code).
 * The URI is never logged. A missing URI is an explicit "not configured" state, not a silent success.
 */
export function createMongoManager(config, logger) {
  let connection = null;
  mongoose.set('strictQuery', true);
  mongoose.set('autoIndex', !config.isProduction); // production indexes are created by a migration/ops step (Phase 2), not at boot

  return {
    isConfigured: () => Boolean(config.mongo.uri),

    async connect() {
      if (!config.mongo.uri) throw new Error('MONGODB_URI is not configured');
      if (connection) return connection;
      mongoose.connection.on('connected', () =>
        logger.info({ event: 'mongo_connected', db: config.mongo.dbName }, 'MongoDB connected'),
      );
      mongoose.connection.on('disconnected', () =>
        logger.warn({ event: 'mongo_disconnected' }, 'MongoDB disconnected'),
      );
      mongoose.connection.on('error', (err) =>
        logger.error({ event: 'mongo_error', errorName: err?.name }, 'MongoDB connection error'),
      );
      try {
        await mongoose.connect(config.mongo.uri, {
          dbName: config.mongo.dbName,
          maxPoolSize: config.mongo.maxPoolSize,
          minPoolSize: config.mongo.minPoolSize,
          serverSelectionTimeoutMS: config.mongo.serverSelectionTimeoutMs,
          connectTimeoutMS: config.mongo.serverSelectionTimeoutMs,
          socketTimeoutMS: 45000,
          appName: config.appName,
        });
      } catch (err) {
        // do not forward err.message: driver errors can embed the connection string
        const wrapped = new Error(`MongoDB connection failed (${err?.name ?? 'Error'})`);
        wrapped.code = 'MONGO_CONNECT_FAILED';
        throw wrapped;
      }
      connection = mongoose.connection;
      return connection;
    },

    /** Resolves {status:'up'|'down'|'not_configured'}. Never throws. */
    async health({ timeoutMs = 2000 } = {}) {
      if (!config.mongo.uri) return { status: 'not_configured' };
      if (!connection || mongoose.connection.readyState !== 1) return { status: 'down' };
      try {
        await Promise.race([
          mongoose.connection.db.admin().ping(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref()),
        ]);
        return { status: 'up' };
      } catch {
        return { status: 'down' };
      }
    },

    async disconnect() {
      if (!connection) return;
      await mongoose.disconnect();
      connection = null;
    },
  };
}
