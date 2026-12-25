import dotenv from 'dotenv';
import { z } from 'zod';

/**
 * Centralized, validated configuration.
 *  - blank values are treated as unset
 *  - production fails startup when mandatory configuration is missing
 *  - development may start with unavailable external services (readiness reports them)
 *  - nothing here is ever logged; use `describeEnv()` for a redacted summary
 */

const blankToUndefined = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const str = () => z.preprocess(blankToUndefined, z.string().trim().optional());
const int = (def, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess(blankToUndefined, z.coerce.number().int().min(min).max(max).default(def));
const bool = () =>
  z.preprocess(
    blankToUndefined,
    z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  );

const SECRET_MIN = 32;
const KNOWN_PLACEHOLDERS = /^(changeme|change-me|secret|password|test|example|placeholder|xxx+)/i;

export const DEPENDENCIES = Object.freeze(['mongodb', 'redis', 'ai', 'storage']);

const trustProxy = z.preprocess(blankToUndefined, z.string().optional()).transform((raw, ctx) => {
  if (raw === undefined || raw === 'false') return false;
  if (raw === 'true') {
    ctx.addIssue({
      code: 'custom',
      message:
        'TRUST_PROXY=true trusts every hop and is not allowed; use a hop count, a named range or explicit CIDRs',
    });
    return z.NEVER;
  }
  if (/^\d+$/.test(raw)) return Number(raw); // number of proxy hops
  return raw.includes(',')
    ? raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : raw;
});

const origins = z.preprocess(blankToUndefined, z.string().optional()).transform((raw, ctx) => {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const o of list) {
    let u;
    try {
      u = new URL(o);
    } catch {
      ctx.addIssue({ code: 'custom', message: `CORS_ORIGINS entry is not a valid origin: ${o}` });
      return z.NEVER;
    }
    if (o === '*' || u.origin !== o.replace(/\/$/, '')) {
      ctx.addIssue({
        code: 'custom',
        message:
          'CORS_ORIGINS entries must be exact origins (scheme://host[:port]); wildcards are not allowed',
      });
      return z.NEVER;
    }
  }
  return list.map((o) => o.replace(/\/$/, ''));
});

const rawSchema = z.object({
  APP_NAME: z.preprocess(blankToUndefined, z.string().default('RAGBOT_BE')),
  NODE_ENV: z.preprocess(
    blankToUndefined,
    z.enum(['development', 'test', 'staging', 'production']).default('development'),
  ),
  PORT: int(5000, 1, 65535),

  MONGODB_URI: str(),
  MONGODB_DB_NAME: z.preprocess(blankToUndefined, z.string().default('ragbot')),
  MONGODB_MAX_POOL_SIZE: int(20, 1, 500),
  MONGODB_MIN_POOL_SIZE: int(2, 0, 500),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: int(5000, 100, 120000),

  REDIS_URL: str(),
  REDIS_CONNECT_TIMEOUT_MS: int(5000, 100, 60000),
  BULLMQ_PREFIX: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,40}$/)
      .default('ragbot-be'),
  ),

  JWT_ACCESS_SECRET: str(),
  JWT_REFRESH_SECRET: str(),
  JWT_ACCESS_EXPIRES_IN: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d+[smhd]$/)
      .default('15m'),
  ),
  JWT_REFRESH_EXPIRES_IN: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d+[smhd]$/)
      .default('7d'),
  ),

  AI_SERVICE_BASE_URL: str(),
  AI_SERVICE_TIMEOUT_MS: int(120000, 1000, 600000),
  INTERNAL_SERVICE_TOKEN: str(),

  S3_ENDPOINT_URL: str(),
  S3_BUCKET_NAME: str(),
  S3_ACCESS_KEY: str(),
  S3_SECRET_KEY: str(),
  S3_REGION: str(),

  FRONTEND_URL: str(),
  CORS_ORIGINS: origins,

  RATE_LIMIT_WINDOW_MS: int(900000, 1000),
  RATE_LIMIT_MAX_REQUESTS: int(100, 1),

  TRUST_PROXY: trustProxy,
  LOG_LEVEL: z.preprocess(
    blankToUndefined,
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ),

  BODY_LIMIT: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d+(b|kb|mb)$/i)
      .default('1mb'),
  ),
  MAX_UPLOAD_BYTES: int(20_000_000, 1, 200_000_000), // mirrors the AI service default MAX_FILE_BYTES
  SWAGGER_ENABLED: bool(),
  READINESS_REQUIRED: str(),
  RUN_WORKERS_IN_API: bool(),
});

function validateUrl(value, label, issues, protocols) {
  if (!value) return;
  try {
    const u = new URL(value);
    if (protocols && !protocols.includes(u.protocol))
      issues.push({ path: label, message: `${label} must use ${protocols.join(' or ')}` });
  } catch {
    issues.push({ path: label, message: `${label} is not a valid URL` });
  }
}

export class EnvValidationError extends Error {
  constructor(issues) {
    super(
      `Invalid environment configuration:\n${issues.map((i) => ` - ${i.path}: ${i.message}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
    this.issues = issues; // contains variable names and messages only, never values
  }
}

/** Pure: validates a source object (default process.env) and returns an immutable config. Throws EnvValidationError. */
export function loadEnv(source = process.env) {
  const parsed = rawSchema.safeParse(source);
  if (!parsed.success) {
    throw new EnvValidationError(
      parsed.error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message })),
    );
  }
  const e = parsed.data;
  const issues = [];
  const isProd = e.NODE_ENV === 'production' || e.NODE_ENV === 'staging';

  // secrets: if present they must be strong and distinct, in every environment
  for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'INTERNAL_SERVICE_TOKEN']) {
    if (e[k] !== undefined && (e[k].length < SECRET_MIN || KNOWN_PLACEHOLDERS.test(e[k]))) {
      issues.push({ path: k, message: `must be at least ${SECRET_MIN} characters and not a placeholder` });
    }
  }
  if (e.JWT_ACCESS_SECRET && e.JWT_ACCESS_SECRET === e.JWT_REFRESH_SECRET)
    issues.push({ path: 'JWT_REFRESH_SECRET', message: 'must differ from JWT_ACCESS_SECRET' });
  if (
    e.INTERNAL_SERVICE_TOKEN &&
    (e.INTERNAL_SERVICE_TOKEN === e.JWT_ACCESS_SECRET || e.INTERNAL_SERVICE_TOKEN === e.JWT_REFRESH_SECRET)
  ) {
    issues.push({ path: 'INTERNAL_SERVICE_TOKEN', message: 'must differ from the JWT secrets' });
  }
  validateUrl(e.MONGODB_URI, 'MONGODB_URI', issues, ['mongodb:', 'mongodb+srv:']);
  validateUrl(e.REDIS_URL, 'REDIS_URL', issues, ['redis:', 'rediss:']);
  validateUrl(e.AI_SERVICE_BASE_URL, 'AI_SERVICE_BASE_URL', issues, ['http:', 'https:']);
  validateUrl(e.S3_ENDPOINT_URL, 'S3_ENDPOINT_URL', issues, ['http:', 'https:']);
  validateUrl(e.FRONTEND_URL, 'FRONTEND_URL', issues, ['http:', 'https:']);
  if (e.MONGODB_MIN_POOL_SIZE > e.MONGODB_MAX_POOL_SIZE)
    issues.push({ path: 'MONGODB_MIN_POOL_SIZE', message: 'must not exceed MONGODB_MAX_POOL_SIZE' });

  const s3Vars = ['S3_BUCKET_NAME', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_REGION'];
  const s3Set = s3Vars.filter((k) => e[k] !== undefined);
  if (s3Set.length > 0 && s3Set.length < s3Vars.length) {
    issues.push({
      path: 'S3_*',
      message: `partially configured; also set: ${s3Vars.filter((k) => e[k] === undefined).join(', ')}`,
    });
  }

  if (isProd) {
    for (const k of [
      'MONGODB_URI',
      'REDIS_URL',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'INTERNAL_SERVICE_TOKEN',
      'AI_SERVICE_BASE_URL',
      'FRONTEND_URL',
      ...s3Vars,
    ]) {
      if (e[k] === undefined) issues.push({ path: k, message: `is required when NODE_ENV=${e.NODE_ENV}` });
    }
    if (e.CORS_ORIGINS.length === 0)
      issues.push({ path: 'CORS_ORIGINS', message: `is required when NODE_ENV=${e.NODE_ENV}` });
    if (
      e.AI_SERVICE_BASE_URL &&
      /^http:/i.test(e.AI_SERVICE_BASE_URL) &&
      !/\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+)(:\d+)?(\/|$)/i.test(e.AI_SERVICE_BASE_URL)
    ) {
      issues.push({
        path: 'AI_SERVICE_BASE_URL',
        message: 'must use https (or a private service hostname) in production',
      });
    }
    if (e.CORS_ORIGINS.some((o) => o.startsWith('http://') && !/localhost|127\.0\.0\.1/.test(o))) {
      issues.push({ path: 'CORS_ORIGINS', message: 'non-local origins must use https in production' });
    }
  }

  const required = (e.READINESS_REQUIRED ?? (isProd ? 'mongodb,redis,ai,storage' : 'mongodb,redis,ai'))
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const unknown = required.filter((d) => !DEPENDENCIES.includes(d));
  if (unknown.length)
    issues.push({ path: 'READINESS_REQUIRED', message: `unknown dependencies: ${unknown.join(', ')}` });

  if (issues.length) throw new EnvValidationError(issues);

  const cors = e.CORS_ORIGINS.length
    ? e.CORS_ORIGINS
    : e.FRONTEND_URL
      ? [new URL(e.FRONTEND_URL).origin]
      : [];
  const config = {
    appName: e.APP_NAME,
    nodeEnv: e.NODE_ENV,
    isProduction: isProd,
    isTest: e.NODE_ENV === 'test',
    port: e.PORT,
    mongo: {
      uri: e.MONGODB_URI,
      dbName: e.MONGODB_DB_NAME,
      maxPoolSize: e.MONGODB_MAX_POOL_SIZE,
      minPoolSize: e.MONGODB_MIN_POOL_SIZE,
      serverSelectionTimeoutMs: e.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    },
    redis: { url: e.REDIS_URL, connectTimeoutMs: e.REDIS_CONNECT_TIMEOUT_MS, bullPrefix: e.BULLMQ_PREFIX },
    jwt: {
      accessSecret: e.JWT_ACCESS_SECRET,
      refreshSecret: e.JWT_REFRESH_SECRET,
      accessExpiresIn: e.JWT_ACCESS_EXPIRES_IN,
      refreshExpiresIn: e.JWT_REFRESH_EXPIRES_IN,
    },
    ai: {
      baseUrl: e.AI_SERVICE_BASE_URL?.replace(/\/+$/, ''),
      timeoutMs: e.AI_SERVICE_TIMEOUT_MS,
      internalToken: e.INTERNAL_SERVICE_TOKEN,
    },
    storage: {
      endpoint: e.S3_ENDPOINT_URL,
      bucket: e.S3_BUCKET_NAME,
      accessKey: e.S3_ACCESS_KEY,
      secretKey: e.S3_SECRET_KEY,
      region: e.S3_REGION,
    },
    frontendUrl: e.FRONTEND_URL,
    corsOrigins: cors,
    rateLimit: { windowMs: e.RATE_LIMIT_WINDOW_MS, max: e.RATE_LIMIT_MAX_REQUESTS },
    trustProxy: e.TRUST_PROXY,
    logLevel: e.LOG_LEVEL,
    bodyLimit: e.BODY_LIMIT,
    maxUploadBytes: e.MAX_UPLOAD_BYTES,
    swaggerEnabled: e.SWAGGER_ENABLED ?? !isProd,
    readinessRequired: required,
    runWorkersInApi: e.RUN_WORKERS_IN_API ?? false,
  };
  return deepFreeze(config);
}

function deepFreeze(o) {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
  return Object.freeze(o);
}

/** Which optional/required integrations are configured (booleans only). */
export function configuredDependencies(config) {
  return {
    mongodb: Boolean(config.mongo.uri),
    redis: Boolean(config.redis.url),
    ai: Boolean(config.ai.baseUrl && config.ai.internalToken),
    storage: Boolean(
      config.storage.bucket && config.storage.accessKey && config.storage.secretKey && config.storage.region,
    ),
  };
}

/** Redacted description that is safe to print. */
export function describeEnv(config) {
  const mask = (v) => (v ? `set(${String(v).length} chars)` : 'unset');
  return {
    app: config.appName,
    env: config.nodeEnv,
    port: config.port,
    mongodb: mask(config.mongo.uri),
    redis: mask(config.redis.url),
    aiBaseUrl: config.ai.baseUrl ?? 'unset',
    internalToken: mask(config.ai.internalToken),
    jwtAccess: mask(config.jwt.accessSecret),
    jwtRefresh: mask(config.jwt.refreshSecret),
    storage: configuredDependencies(config).storage ? 'configured' : 'unset',
    corsOrigins: config.corsOrigins,
    trustProxy: config.trustProxy,
    readinessRequired: config.readinessRequired,
    swagger: config.swaggerEnabled,
  };
}

let cached;
/** Loads .env (development/test only convenience) once and validates. */
export function getEnv() {
  if (!cached) {
    if ((process.env.NODE_ENV ?? 'development') !== 'production') dotenv.config({ quiet: true });
    cached = loadEnv(process.env);
  }
  return cached;
}
export const resetEnvCache = () => {
  cached = undefined;
};
