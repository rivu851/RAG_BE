import { loadEnv, EnvValidationError, describeEnv, configuredDependencies } from '../../src/config/env.js';
import { baseEnv, prodEnv, STRONG_A, STRONG_B, INTERNAL_TOKEN } from '../fixtures/helpers.js';

const issuesOf = (src) => {
  try {
    loadEnv(src);
    return [];
  } catch (e) {
    return e.issues.map((i) => i.path);
  }
};

describe('environment validation', () => {
  test('development starts with nothing configured; blank values are unset', () => {
    const c = loadEnv({
      NODE_ENV: 'development',
      MONGODB_URI: '',
      REDIS_URL: '   ',
      S3_BUCKET_NAME: '',
      PORT: '',
    });
    expect(c.mongo.uri).toBeUndefined();
    expect(c.redis.url).toBeUndefined();
    expect(c.port).toBe(5000);
    expect(configuredDependencies(c)).toEqual({ mongodb: false, redis: false, ai: false, storage: false });
  });

  test('defaults are applied and the config is immutable', () => {
    const c = loadEnv({});
    expect(c.nodeEnv).toBe('development');
    expect(c.readinessRequired).toEqual(['mongodb', 'redis', 'ai']);
    expect(c.swaggerEnabled).toBe(true);
    expect(() => {
      c.port = 1;
    }).toThrow();
  });

  test('production requires every mandatory setting and lists them by NAME only', () => {
    let err;
    try {
      loadEnv({ NODE_ENV: 'production' });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(EnvValidationError);
    const paths = err.issues.map((i) => i.path);
    for (const k of [
      'MONGODB_URI',
      'REDIS_URL',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'INTERNAL_SERVICE_TOKEN',
      'AI_SERVICE_BASE_URL',
      'S3_BUCKET_NAME',
      'CORS_ORIGINS',
    ])
      expect(paths).toContain(k);
  });

  test('a complete production configuration is valid, requires storage readiness and disables swagger', () => {
    const c = loadEnv(prodEnv());
    expect(c.isProduction).toBe(true);
    expect(c.readinessRequired).toContain('storage');
    expect(c.swaggerEnabled).toBe(false);
    expect(loadEnv(prodEnv({ SWAGGER_ENABLED: 'true' })).swaggerEnabled).toBe(true);
  });

  test('secrets must be strong, non-placeholder and distinct', () => {
    expect(issuesOf(baseEnv({ JWT_ACCESS_SECRET: 'short' }))).toContain('JWT_ACCESS_SECRET');
    expect(issuesOf(baseEnv({ JWT_ACCESS_SECRET: 'changeme'.padEnd(40, 'x') }))).toContain(
      'JWT_ACCESS_SECRET',
    );
    expect(issuesOf(baseEnv({ JWT_REFRESH_SECRET: STRONG_A }))).toContain('JWT_REFRESH_SECRET');
    expect(issuesOf(baseEnv({ INTERNAL_SERVICE_TOKEN: 'x'.repeat(31) }))).toContain('INTERNAL_SERVICE_TOKEN');
    expect(issuesOf(baseEnv({ INTERNAL_SERVICE_TOKEN: STRONG_B }))).toContain('INTERNAL_SERVICE_TOKEN');
    expect(issuesOf(baseEnv({ INTERNAL_SERVICE_TOKEN: 'k'.repeat(16) + 'Q'.repeat(16) + 'ok9' }))).toEqual(
      [],
    );
  });

  test('TRUST_PROXY=true is rejected; hop counts, ranges and CIDR lists are accepted', () => {
    expect(issuesOf(baseEnv({ TRUST_PROXY: 'true' }))).toContain('TRUST_PROXY');
    expect(loadEnv(baseEnv({ TRUST_PROXY: '2' })).trustProxy).toBe(2);
    expect(loadEnv(baseEnv({ TRUST_PROXY: 'loopback' })).trustProxy).toBe('loopback');
    expect(loadEnv(baseEnv({ TRUST_PROXY: '10.0.0.0/8, 172.16.0.0/12' })).trustProxy).toEqual([
      '10.0.0.0/8',
      '172.16.0.0/12',
    ]);
    expect(loadEnv(baseEnv({ TRUST_PROXY: 'false' })).trustProxy).toBe(false);
  });

  test('CORS origins must be exact origins; wildcards and paths are rejected', () => {
    expect(issuesOf(baseEnv({ CORS_ORIGINS: '*' }))).toContain('CORS_ORIGINS');
    expect(issuesOf(baseEnv({ CORS_ORIGINS: 'http://a.com/path' }))).toContain('CORS_ORIGINS');
    expect(loadEnv(baseEnv({ CORS_ORIGINS: 'http://a.com, https://b.com/' })).corsOrigins).toEqual([
      'http://a.com',
      'https://b.com',
    ]);
    expect(issuesOf(prodEnv({ CORS_ORIGINS: 'http://evil.example.com' }))).toContain('CORS_ORIGINS');
  });

  test('partial S3 configuration and malformed URLs are rejected', () => {
    expect(issuesOf(baseEnv({ S3_BUCKET_NAME: 'b' }))).toContain('S3_*');
    expect(issuesOf(baseEnv({ MONGODB_URI: 'http://not-mongo' }))).toContain('MONGODB_URI');
    expect(issuesOf(baseEnv({ REDIS_URL: 'mongodb://x' }))).toContain('REDIS_URL');
    expect(issuesOf(baseEnv({ READINESS_REQUIRED: 'mongodb,kafka' }))).toContain('READINESS_REQUIRED');
  });

  test('describeEnv never contains secret values', () => {
    const text = JSON.stringify(describeEnv(loadEnv(prodEnv())));
    for (const secret of [STRONG_A, STRONG_B, INTERNAL_TOKEN, 'user:pw', 'sk'])
      expect(text).not.toContain(secret);
  });

  test('validation errors do not echo offending values', () => {
    let err;
    try {
      loadEnv(baseEnv({ JWT_ACCESS_SECRET: 'super-secret-short' }));
    } catch (e) {
      err = e;
    }
    expect(err.message).not.toContain('super-secret-short');
  });
});
