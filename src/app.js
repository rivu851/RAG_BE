import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { requestId } from './middleware/requestId.middleware.js';
import { notFound } from './middleware/notFound.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';
import { globalRateLimiter } from './middleware/rateLimit.middleware.js';
import { rejectMongoInjection } from './middleware/validation.middleware.js';
import { createHealthController } from './controllers/health.controller.js';
import { createHealthService } from './services/health.service.js';
import { createApiRouter } from './routes/index.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { createInternalRoutes } from './routes/internal.routes.js';
import { mountSwagger } from './config/swagger.js';
import { createAiService } from './services/ai.service.js';
import { createStorage } from './integrations/storage/storage.client.js';

/**
 * Builds the Express app WITHOUT opening a port or connecting to anything (so Supertest can drive it).
 * deps: { config, logger, checks: { mongodb, redis, ai, storage }, aiClient, storage }  — each check is
 * `async () => ({status})` or absent; without aiClient/storage the routes that need them answer 503.
 */
export function createApp({ config, logger, checks = {}, aiClient = null, storage, widgetLimits }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy); // false | hop count | named range | CIDR list — never unconditional `true`
  app.set('etag', false);

  // 1. request id first so every log line / error carries it
  app.use(requestId());

  // 2. structured request logging (never logs bodies; headers are redacted by pino paths)
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      quietReqLogger: true,
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      customSuccessMessage: (req, res) => `${req.method} ${res.statusCode}`,
      serializers: {
        err: (e) => ({ type: e?.name, code: e?.code }), // no stacks/messages in access logs
        req: (req) => ({
          id: req.id,
          method: req.method,
          route: req.raw?.route?.path ?? undefined,
          url: String(req.url).split('?')[0],
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customProps: (req, res) => ({
        requestId: req.id,
        method: req.method,
        route: req.route?.path ?? req.originalUrl?.split('?')[0],
        statusCode: res.statusCode,
        errorCode: res.locals?.errorCode,
      }),
      autoLogging: { ignore: (req) => req.url === '/health/live' },
    }),
  );

  // 3. security headers + CORS allowlist
  app.use(
    helmet({
      contentSecurityPolicy: config.swaggerEnabled ? false : undefined,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  const allowed = new Set(config.corsOrigins);
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, false); // same-origin / non-browser clients: no CORS headers needed
        return cb(null, allowed.has(origin) ? origin : false); // not on the allowlist: no CORS headers (browser blocks it)
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
      maxAge: 600,
    }),
  );

  // 4. health endpoints (before the rate limiter body parsing so probes are cheap and never throttled)
  const healthController = createHealthController({
    config,
    healthService: createHealthService({ checks, required: config.readinessRequired }),
  });
  app.use('/health', createHealthRoutes(healthController));

  // 5. rate limiting + body parsing + injection guard
  app.use(globalRateLimiter(config));
  app.use(express.json({ limit: config.bodyLimit, strict: true }));
  app.use(express.urlencoded({ extended: false, limit: config.bodyLimit, parameterLimit: 100 }));
  app.use(cookieParser());
  app.use(rejectMongoInjection());

  // 6. internal AI callbacks (exact AI-contract paths, token-authenticated) and the public versioned API
  app.use(createInternalRoutes(config));
  app.use(
    '/api/v1',
    createApiRouter({
      config,
      healthController,
      deps: {
        ai: createAiService({ aiClient }),
        storage: storage ?? createStorage({ s3: null, bucket: null }),
        logger,
        widgetLimits, // undefined => the defaults in widget.routes.js
      },
    }),
  );

  mountSwagger(app, config);

  // 7. unknown routes and centralized errors
  app.use(notFound());
  app.use(errorHandler({ logger, isProduction: config.isProduction }));
  return app;
}
