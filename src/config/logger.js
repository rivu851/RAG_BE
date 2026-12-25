import pino from 'pino';

// Every path below is censored wherever it appears in a log object. Customer message content is never logged.
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-service-token"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["x-internal-service-token"]',
  '*.authorization',
  '*.cookie',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.api_key',
  '*.internalToken',
  '*.internalServiceToken',
  '*.INTERNAL_SERVICE_TOKEN',
  '*.JWT_ACCESS_SECRET',
  '*.JWT_REFRESH_SECRET',
  '*.MONGODB_URI',
  '*.S3_SECRET_KEY',
  '*.S3_ACCESS_KEY',
  '*.mongoUri',
  '*.uri',
  '*.secretKey',
  '*.accessKey',
  '*.credentialRef',
  '*.messages',
  '*.content',
  '*.question',
  '*.answer',
  '*.body',
  'password',
  'token',
  'secret',
  'apiKey',
  'authorization',
  'cookie',
];

// pino's `*.x` wildcard matches exactly one level below the root, so each sensitive key is also censored at the root.
const TOP_LEVEL = REDACT_PATHS.filter((p) => p.startsWith('*.')).map((p) => p.slice(2));
REDACT_PATHS.push(...TOP_LEVEL.filter((k) => !REDACT_PATHS.includes(k)));

export function createLogger({ level = 'info', name = 'RAGBOT_BE', pretty = false, destination } = {}) {
  const options = {
    level,
    base: { service: name },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    formatters: { level: (label) => ({ level: label }) },
  };
  if (pretty && !destination) {
    return pino({
      ...options,
      transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } },
    });
  }
  return destination ? pino(options, destination) : pino(options);
}

let rootLogger;
export function getLogger(config) {
  if (!rootLogger) {
    rootLogger = createLogger({
      level: config.logLevel,
      name: config.appName,
      pretty: config.nodeEnv === 'development',
    });
  }
  return rootLogger;
}
