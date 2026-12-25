import swaggerUi from 'swagger-ui-express';

const envelope = (dataSchema) => ({
  type: 'object',
  required: ['success', 'message', 'data', 'requestId'],
  properties: {
    success: { type: 'boolean', enum: [true] },
    message: { type: 'string' },
    data: dataSchema,
    requestId: { type: 'string' },
  },
});

/** OpenAPI document for IMPLEMENTED backend endpoints only (Phase 1: health). Internal AI callbacks are intentionally not part of it. */
export function buildOpenApiSpec(config) {
  const dep = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['up', 'down', 'not_configured'] },
      required: { type: 'boolean' },
    },
  };
  const err = (desc) => ({
    description: desc,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
  });
  return {
    openapi: '3.0.3',
    info: {
      title: `${config.appName} API`,
      version: '0.1.0',
      description:
        'RAGBOT backend (control plane / API gateway). Phase 1 foundation: only health endpoints are implemented. Public API prefix: /api/v1.',
    },
    servers: [{ url: '/' }],
    tags: [{ name: 'Health' }],
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Basic service information',
          responses: {
            200: {
              description: 'OK',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: {
                      service: { type: 'string' },
                      status: { type: 'string' },
                      apiVersion: { type: 'string' },
                    },
                  }),
                },
              },
            },
          },
        },
      },
      '/health/live': {
        get: {
          tags: ['Health'],
          summary: 'Liveness',
          responses: {
            200: {
              description: 'Process is alive',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: { status: { type: 'string' }, uptimeSeconds: { type: 'integer' } },
                  }),
                },
              },
            },
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness (MongoDB, Redis, AI service, object storage)',
          description:
            'Returns 503 when a REQUIRED dependency is not up. An unconfigured dependency is never reported as healthy. No connection details are exposed.',
          responses: {
            200: {
              description: 'All required dependencies are up',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: {
                      status: { type: 'string' },
                      dependencies: { type: 'object', additionalProperties: dep },
                    },
                  }),
                },
              },
            },
            503: err('A required dependency is unavailable'),
          },
        },
      },
      '/api/v1/health': {
        get: {
          tags: ['Health'],
          summary: 'Public API health',
          responses: {
            200: {
              description: 'OK',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: {
                      service: { type: 'string' },
                      status: { type: 'string' },
                      apiVersion: { type: 'string' },
                    },
                  }),
                },
              },
            },
            429: err('Rate limit exceeded'),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Planned (Phase 2): user access tokens. Not implemented yet; no implemented endpoint requires it.',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['success', 'message', 'error', 'requestId'],
          properties: {
            success: { type: 'boolean', enum: [false] },
            message: { type: 'string' },
            error: {
              type: 'object',
              required: ['code'],
              properties: { code: { type: 'string', example: 'VALIDATION_FAILED' }, details: {} },
            },
            requestId: { type: 'string' },
          },
        },
      },
      headers: {
        'X-Request-Id': {
          description:
            'Request identifier (accepted when well-formed, otherwise generated); echoed on every response.',
          schema: { type: 'string' },
        },
      },
    },
    'x-conventions': {
      versioning: 'Public endpoints live under /api/v1. Health is also available at the root.',
      errorStatuses: [400, 401, 403, 404, 409, 422, 429, 500, 501, 502, 503, 504],
      authentication:
        'Bearer JWT (planned, Phase 2). Internal AI callbacks (/internal/ai/*) use X-Internal-Service-Token and are not part of this public specification.',
    },
  };
}

/** Swagger UI is only mounted when config.swaggerEnabled (default: development only). */
export function mountSwagger(app, config) {
  if (!config.swaggerEnabled) return false;
  const spec = buildOpenApiSpec(config);
  app.get('/api/openapi.json', (_req, res) => res.json(spec));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(spec, { customSiteTitle: `${config.appName} API docs` }),
  );
  return true;
}
