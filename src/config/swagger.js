import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { authSchemas } from '../validators/auth.validator.js';
import { workspaceSchemas } from '../validators/workspace.validator.js';
import { assistantSchemas } from '../validators/assistant.validator.js';
import { knowledgeSchemas } from '../validators/knowledge.validator.js';
import { knowledgeSourceSchemas } from '../validators/knowledgeSource.validator.js';
import { conversationSchemas } from '../validators/conversation.validator.js';
import { widgetSchemas } from '../validators/widget.validator.js';
import { unansweredSchemas } from '../validators/unanswered.validator.js';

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
  const json = (schema) => ({ content: { 'application/json': { schema } } });
  // [method, path, summary, request schema, success status]
  const op = ([method, path, summary, body, status = 200], paths) => {
    const open = /\/auth\/(register|login|refresh|logout)$/.test(path);
    const params = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    paths[path] ??= {};
    paths[path][method] = {
      tags: [path.includes('/auth') ? 'Auth' : 'Workspaces'],
      summary,
      ...(params.length ? { parameters: params } : {}),
      ...(body
        ? {
            requestBody: {
              required: true,
              ...json(z.toJSONSchema(body, { io: 'input', target: 'openapi-3.0' })),
            },
          }
        : {}),
      ...(open ? {} : { security: [{ bearerAuth: [] }] }),
      responses: {
        [status]: { description: 'OK', ...json(envelope({ type: 'object' })) },
        ...(open ? {} : { 401: err('Not signed in'), 404: err('Not found, or not yours') }),
        ...(body ? { 422: err('Validation failed') } : {}),
      },
    };
  };
  const W = '/api/v1/workspaces/{workspaceId}';
  const A = `${W}/assistants/{assistantId}`;
  const business = {};
  for (const row of [
    ['post', '/api/v1/auth/register', 'Create an account', authSchemas.register, 201],
    ['post', '/api/v1/auth/login', 'Sign in', authSchemas.login],
    ['post', '/api/v1/auth/refresh', 'Rotate the refresh cookie and get a new access token'],
    ['post', '/api/v1/auth/logout', 'Sign out this session'],
    ['get', '/api/v1/auth/me', 'The signed-in user'],
    ['get', '/api/v1/workspaces', 'My workspaces'],
    ['post', '/api/v1/workspaces', 'Create a workspace', workspaceSchemas.create, 201],
    ['get', W, 'One workspace'],
    ['patch', W, 'Rename or set domains (OWNER, ADMIN)', workspaceSchemas.update],
    ['get', `${W}/members`, 'Members (OWNER, ADMIN)'],
    ['post', `${W}/members`, 'Add an existing account', workspaceSchemas.addMember, 201],
    ['patch', `${W}/members/{userId}`, 'Change a role', workspaceSchemas.updateMember],
    ['delete', `${W}/members/{userId}`, 'Remove a member'],
    ['get', `${W}/assistants`, 'Assistants'],
    ['post', `${W}/assistants`, 'Create an assistant', assistantSchemas.create, 201],
    ['get', `${W}/assistants/{id}`, 'One assistant'],
    ['patch', `${W}/assistants/{id}`, 'Change or disable an assistant', assistantSchemas.update],
    ['get', `${W}/knowledge-bases`, 'Knowledge bases'],
    ['post', `${W}/knowledge-bases`, 'Create a knowledge base', knowledgeSchemas.create, 201],
    ['get', `${W}/knowledge-bases/{id}`, 'One knowledge base'],
    ['patch', `${W}/knowledge-bases/{id}`, 'Rename a knowledge base', knowledgeSchemas.update],
    ['get', `${A}/sources`, 'Knowledge sources'],
    ['post', `${A}/sources`, 'Add text, a web page or a file', knowledgeSourceSchemas.create, 201],
    ['get', `${A}/sources/{id}`, 'One source and its processing status'],
    ['post', `${A}/sources/{id}/sync`, 'Process an uploaded file, retry or re-index', undefined, 202],
    ['delete', `${A}/sources/{id}`, 'Delete a source and its indexed content'],
    ['get', `${A}/unanswered`, 'Questions the assistant could not answer (?status=OPEN|RESOLVED|DISMISSED)'],
    [
      'patch',
      `${A}/unanswered/{id}`,
      'Mark a question resolved, dismissed or open',
      unansweredSchemas.update,
    ],
    ['get', `${A}/conversations`, 'Test conversations'],
    ['get', `${A}/conversations/{id}/messages`, 'Messages of one conversation'],
    ['post', `${A}/conversations/messages`, 'Ask the assistant', conversationSchemas.send],
    [
      'post',
      `${A}/conversations/messages/stream`,
      'Ask and stream the answer (SSE)',
      conversationSchemas.send,
    ],
    ['patch', `${A}/conversations/{id}`, 'Rename your own conversation', conversationSchemas.rename],
    ['delete', `${A}/conversations/{id}`, 'Delete your own conversation and its messages'],
    ['get', `${A}/widget`, 'Website widget settings'],
    ['put', `${A}/widget`, 'Publish or change the website widget', widgetSchemas.save],
  ])
    op(row, business);
  return {
    openapi: '3.0.3',
    info: {
      title: `${config.appName} API`,
      version: '0.1.0',
      description:
        'RAGBOT backend (control plane / API gateway): health, accounts, workspaces, members, assistants, knowledge bases, knowledge sources, test chat and unanswered questions. Public API prefix: /api/v1.',
    },
    servers: [{ url: '/' }],
    tags: [{ name: 'Health' }, { name: 'Auth' }, { name: 'Workspaces' }],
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
      ...business,
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Access token returned by register, login and refresh.',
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
        'Bearer JWT access token; refresh token in an httpOnly cookie. Internal AI callbacks (/internal/ai/*) use X-Internal-Service-Token and are not part of this public specification.',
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
